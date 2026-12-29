'use strict';
// 回归测试：全局三频×三距需求细分、国铁图缘长途接驳扩大覆盖、离路直达 50% 衰减覆盖、OdPool Worker 字段同步。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 静态检查 OdPool Worker 序列化表完整性
const simSrc = fs.readFileSync(path.join(APP, 'js', 'sim.js'), 'utf8');
for (const key of ['segS']) {
  const m = simSrc.match(/const OD_OUT = \[([^\]]+)\]/);
  assert(m && m[1].includes(`'${key}'`), `OD_OUT 缺少 ${key}`);
}
for (const key of ['hubLong', 'facExt', 'hubAscLong', 'hubFeedLong', 'distShortMax', 'distMidMax']) {
  const m = simSrc.match(/const OD_INPUT = \[([^\]]+)\]/);
  assert(m && m[1].includes(`'${key}'`), `OD_INPUT 缺少 ${key}`);
}
assert(simSrc.includes('zFeedLongS: K.acc.zFeedLongS'), 'OdPool.pump 缺少 zFeedLongS');
assert(simSrc.includes('zFeedLongD: K.acc.zFeedLongD'), 'OdPool.pump 缺少 zFeedLongD');
assert(simSrc.includes('CH_K=6'), 'OdPool Worker 前缀缺少 CH_K=6');
console.log('[OK] OdPool Worker 序列化字段与 CH_K 完整');

// 2. 加载引擎环境
function makeSandbox() {
  const sandbox = {
    console, Math, Date, JSON, Object, Array, Map, Set, WeakMap, WeakSet,
    Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer,
    Number, String, Boolean, RegExp, Error, RangeError, TypeError, Promise,
    isFinite, isNaN, parseInt, parseFloat, performance: { now: () => Date.now() },
    setTimeout, clearTimeout,
    document: { createElement: () => ({ getContext: () => null, style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, setAttribute() {} }), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: { dataset: {} } },
    addEventListener() {}, removeEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.CM = sandbox.CM || {};
  vm.createContext(sandbox);
  return sandbox;
}

function load(sandbox, rel) {
  const code = fs.readFileSync(path.join(APP, rel), 'utf8');
  vm.runInContext(code, sandbox, { filename: rel });
}

// 3. 合成测试：验证离路直达覆盖 = 有路格 50% 衰减，且水面阻断
{
  const sb = makeSandbox();
  for (const f of ['js/util.js', 'js/config.js', 'js/metro.js', 'js/sim.js']) load(sb, f);
  const { CM } = sb;
  CM.CFG.W = 20; CM.CFG.H = 20; CM.CFG.CELL_M = 250; CM.CFG.ZONE = 4;
  CM.CFG.walk.maxAccessM = 1125;

  const W = 20, H = 20, N = W * H, VW = W + 1, VH = H + 1, V = VW * VH;
  const pop = new Float32Array(N);
  const jobs = new Float32Array(N);
  const landFrac = new Float32Array(N).fill(1);
  // 站 A (2.5, 2.5) 无道路；站 B (10.5, 2.5) 旁边建河道隔离
  pop[2 * W + 2] = 1000;
  pop[2 * W + 3] = 1000;
  // 站 A 南侧隔一条河 (y=4..5)
  const waterRow = new Uint8Array(N);
  for (let i = 0; i < 8; i++) { waterRow[4 * W + i] = 1; landFrac[4 * W + i] = 0; }
  pop[5 * W + 2] = 1000; // 隔水

  const city = {
    W, H, N, VW, VH, V, version: 1, roadVersion: 1,
    pop, jobs, landFrac,
    lu: new Uint8Array(N),
    region: new Int16Array(N),
    regions: [{ id: 'r0', name: 'R0', empty: false }],
    vx: Float32Array.from({ length: V }, (_, v) => v % VW),
    vy: Float32Array.from({ length: V }, (_, v) => (v / VW) | 0),
    walk: { deg: new Uint8Array(V), start: new Int32Array(V + 1), to: new Int32Array(0), len: new Float32Array(0) },
    car: { nA: 0, arcCap: new Float32Array(0), arcT0: new Float32Array(0), outStart: new Int32Array(V + 1), outArc: new Int32Array(0), arcTo: new Int32Array(0), arcLen: new Float32Array(0), arcKm: new Float32Array(0), arcSpeed: new Float32Array(0), zoneConn: Array.from({ length: 25 }, () => []), links: [] },
    cellAt(x, y) { const i = Math.floor(x), j = Math.floor(y); if (i < 0 || i >= W || j < 0 || j >= H) return -1; return j * W + i; },
    zoneOf(c) { const i = c % W, j = (c / W) | 0; return Math.floor(j / 4) * 5 + Math.floor(i / 4); },
    waterDistAt(x, y) { const i = Math.floor(x), j = Math.floor(y); if (i < 0 || i >= W || j < 0 || j >= H) return -1; return waterRow[j * W + i] ? -1 : 2; },
  };
  const m = new CM.Model(city, { deferDemand: true });
  m.fn = { F: 0, list: [], hostZ: new Int32Array(m.Z), cellFac: new Map(), ringFac: new Map(), cells: [], inner: [], reach: [], key: 'empty', nx: new Float32Array(m.Z), ny: new Float32Array(m.Z) };
  for (let z = 0; z < m.Z; z++) { m.fn.hostZ[z] = z; m.zCx[z] = (z % 5) * 4 + 2; m.zCy[z] = Math.floor(z / 5) * 4 + 2; }
  const C = {
    stations: [{ id: 's0', name: '无路站', x: 2.5, y: 2.5, size: 'M' }],
    routes: [], stationLines: [new Set()], serviced: new Uint8Array([1]), accM: new Float32Array([1125]),
  };
  const acc = m.computeAccess(C);
  const cSame = 2 * W + 2, cNear = 2 * W + 3, cAcross = 5 * W + 2;
  assert.equal(acc.cellOffRoad[cSame], 1, '无道路站所在格应被离路覆盖标记');
  assert.equal(acc.cellOffRoad[cNear], 1, '无道路邻格应被离路覆盖标记');
  assert.equal(acc.cellWalk[cAcross], Infinity, '隔水面地块不可被离路直达覆盖');
  const z0 = city.zoneOf(cSame);
  assert(Math.abs(acc.zCov[z0] - 0.5) < 1e-4, `无道路小区覆盖率应约为 0.50，实测 ${acc.zCov[z0]}`);
  console.log(`[OK] 离路直达覆盖验证通过: zCov=${acc.zCov[z0].toFixed(3)}, 跨水阻断正常`);
}

// 4. 宁马滁 2027 实图验证：9 个上铁图缘接驳口 hubEligible=1 & hubLong=1，三频×三距守恒
{
  const scope = {
    console, performance: { now: () => Date.now() }, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }), style: {}, appendChild() {}, classList: { add() {}, remove() {} } }),
      documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
      head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
      querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null,
    },
  };
  scope.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
  scope.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
  scope.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  scope.document.createTreeWalker = () => ({ nextNode: () => null });
  scope.window = scope;
  vm.createContext(scope);
  const idxHtml = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  for (const [, src] of idxHtml.matchAll(/<script src="([^"]+)"/g)) {
    try { vm.runInContext(fs.readFileSync(path.join(APP, src), 'utf8'), scope, { filename: src }); } catch {}
  }
  const { CM } = scope;
  CM.useMap('msnj2027');
  const g = CM.Game.create({ mode: 'free', seed: 20270101 });
  const m = g.model;
  const portals = m.fn.list.filter(f => f.ext && f.t === 'rail');
  assert(portals.length >= 9, `宁马滁应有至少 9 个国铁图缘接驳口，实测 ${portals.length}`);
  const hubEligible = portals.filter(f => f.T && f.T.hub && (!f.ext || !f.ext.gate || f.t === 'rail' || f.t === 'air'));
  assert.equal(hubEligible.length, portals.length, '所有国铁图缘接驳口均应为 hubEligible');

  // 同步求解 1 轮并验证三频×三距守恒
  m.solveNow(1, ['wd']);
  const d = m.aggregate(m.ctxs.wd.per, m.net);
  assert(d.trips > 0, '日均出行应 > 0');
  const fSum = d.fHi + d.fMid + d.fLo;
  const dSum = d.dSh + d.dMd + d.dLg;
  const mfSum = d.mfHi + d.mfMid + d.mfLo;
  const mdSum = d.mdSh + d.mdMd + d.mdLg;
  assert(Math.abs(fSum - d.trips) / d.trips < 1e-5, `频次总量不守恒: ${fSum} vs ${d.trips}`);
  assert(Math.abs(dSum - d.trips) / d.trips < 1e-5, `距离总量不守恒: ${dSum} vs ${d.trips}`);
  assert(Math.abs(mfSum - d.metro) / Math.max(1, d.metro) < 1e-5, `轨交频次总量不守恒: ${mfSum} vs ${d.metro}`);
  assert(Math.abs(mdSum - d.metro) / Math.max(1, d.metro) < 1e-5, `轨交距离总量不守恒: ${mdSum} vs ${d.metro}`);
  assert(d.mdLg > 0, `宁马滁长途轨交客流应 > 0，实测 ${d.mdLg}`);
  const pct = (v, t) => t > 0 ? (v / t * 100).toFixed(1) + '%' : '0%';
  console.log(`[OK] msnj2027 全量验证通过 (${portals.length} 个上铁图缘接驳口, coverage=${pct(d.coverage, 1)})`);
  console.log(`     全方式: ${Math.round(d.trips)} | 频次 高${pct(d.fHi, d.trips)} / 中${pct(d.fMid, d.trips)} / 低${pct(d.fLo, d.trips)}`);
  console.log(`     全方式距离: 短${pct(d.dSh, d.trips)} / 中${pct(d.dMd, d.trips)} / 长${pct(d.dLg, d.trips)}`);
  console.log(`     轨交: ${Math.round(d.metro)} | 频次 高${pct(d.mfHi, d.metro)} / 中${pct(d.mfMid, d.metro)} / 低${pct(d.mfLo, d.metro)}`);
  console.log(`     轨交距离: 短${pct(d.mdSh, d.metro)} / 中${pct(d.mdMd, d.metro)} / 长${pct(d.mdLg, d.metro)}`);

  // 5. 乌江 BRT1 路实测回归：验证大区多站防饿死 + BRT 等级吸引半径 600 m
  const M = CM.Metro, net = g.net;
  const gjc = Object.values(net.stations).find(s => s.name === '高家冲');
  assert(gjc, 'msnj2027 应存在高家冲站');
  const sGjcW = M.addStation(net, gjc.x - 0.8, gjc.y + 0.5, { name: '高家冲西', size: 'M', type: 'surface', sys: 'bus', grade: 'B3' }, g.city);
  const sJw = M.addStation(net, 238.5, 329.3, { name: '江湾新城', size: 'M', type: 'surface', sys: 'bus', grade: 'B3' }, g.city);
  const sWx = M.addStation(net, 232.9, 334.9, { name: '乌香路', size: 'M', type: 'surface', sys: 'bus', grade: 'B3' }, g.city);
  const sWj = M.addStation(net, 233.6, 339.4, { name: '乌江镇', size: 'M', type: 'surface', sys: 'bus', grade: 'B3' }, g.city);
  const lid = M.newLine(net, 'BRT1路', 'bus', 0);
  net.lines[lid].grade = 'B3';
  net.lines[lid].color = '#e67e22';
  net.lines[lid].speed = 55;
  M.addSegment(net, lid, sGjcW, sJw, [], 'surface');
  M.addSegment(net, lid, sJw, sWx, [], 'surface');
  M.addSegment(net, lid, sWx, sWj, [], 'surface');
  if (M.syncRoutes) M.syncRoutes(net);
  const C2 = M.compile(net, g.city);
  const idxOf = (sid) => C2.stations.findIndex(s => s.id === sid);
  const iJw = idxOf(sJw), iWx = idxOf(sWx), iWj = idxOf(sWj);
  assert(iJw >= 0 && iWx >= 0 && iWj >= 0, 'BRT1 路三站应已编译');
  assert.equal(C2.accM[iWx], 600, `BRT 中型站吸引半径应为 600 m，实测 ${C2.accM[iWx]}`);
  m.setNetwork(C2, false);
  const mn2 = m.net;
  m.solveNow(2, ['wd', 'we']);
  const sdW = m.stationDaily(m.ctxs.wd.per, mn2);
  const sdE = m.stationDaily(m.ctxs.we.per, mn2);
  const flowOf = (i) => ({
    inAvg: sdW.inn[i] * (5 / 7) + sdE.inn[i] * (2 / 7),
    outAvg: sdW.out[i] * (5 / 7) + sdE.out[i] * (2 / 7),
  });
  const fJw = flowOf(iJw), fWx = flowOf(iWx), fWj = flowOf(iWj);
  const z807 = g.city.zoneOf(g.city.cellAt(232.9, 334.9));
  const zl807 = mn2.acc.zl[z807] || [];
  const exOf = (i) => (zl807.find(e => e.s === i) || {}).excl ?? -1;
  const ratio = fJw.inAvg / Math.max(1, fWx.inAvg);
  console.log(`[OK] 乌江 BRT1 路实测 (z${z807}, routes=${C2.routes.filter(r => r.lineId === lid).length}, accM=${C2.accM[iWx]}m):`);
  console.log(`     江湾新城: 进${Math.round(fJw.inAvg)} / 出${Math.round(fJw.outAvg)} (excl=${exOf(iJw).toFixed(2)})`);
  console.log(`     乌香路:   进${Math.round(fWx.inAvg)} / 出${Math.round(fWx.outAvg)} (excl=${exOf(iWx).toFixed(2)})`);
  console.log(`     乌江镇:   进${Math.round(fWj.inAvg)} / 出${Math.round(fWj.outAvg)} (excl=${exOf(iWj).toFixed(2)})`);
  console.log(`     江湾新城 / 乌香路 进站比值 = ${ratio.toFixed(2)}× (修复前 12.3×)`);
  assert(exOf(iJw) > 0.5 && exOf(iWx) > 0.5 && exOf(iWj) > 0.5, '乌江三站独立覆盖比例 excl 应均 > 0.5');
  assert(fWx.inAvg >= 300, `乌香路日均进站应 ≥ 300，实测 ${fWx.inAvg}`);
  assert(ratio <= 3.0, `江湾新城 / 乌香路 比值应 ≤ 3.0，实测 ${ratio.toFixed(2)}`);
}
