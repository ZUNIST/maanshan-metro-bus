// v5.57 回归：既有铁路线（宁马滁 2027 国铁/城际/宁芜、嘉定 1980/2000 南北铁路）加站、改线保持原线形时不报「地面轨道与铁路平面交叉」；
// 沿背景铁路走廊并行不再被算作平交/跨越；真正横穿其他铁路的地面地铁仍报冲突。
// 用法：node scripts/test-rail-edit.mjs
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const scope = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }), style: {}, appendChild() {}, classList: { add() {}, remove() {} } }),
    documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
    head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null } };
class MO { observe() {} disconnect() {} takeRecords() { return []; } }
scope.MutationObserver = MO; scope.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 }; scope.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
scope.document.createTreeWalker = () => ({ nextNode: () => null });
scope.window = scope; vm.createContext(scope);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  try { await vm.runInContext(await readFile(new URL(src, root), 'utf8'), scope, { filename: src }); } catch (e) { }
}
const { CM } = scope, M = CM.Metro, U = CM.U;

function splitMid(g, seg) {
  const gm = M.segGeom(g.net, seg, g.city);
  const mid = gm.pts[Math.floor(gm.pts.length / 2)];
  const r = g.edit(n => M.splitSegment(n, seg.id, mid[0], mid[1], { size: 'M', type: 'surface' }, g.city));
  assert.ok(r && r.station, '插站应成功：' + JSON.stringify(r));
  return { mid, sid: r.station };
}

// ---------- 1. 宁马滁 2027：既有国铁/城际/宁芜铁路 ----------
CM.useMap('msnj2027');
let g = CM.Game.create({ mode: 'free', seed: 20270101 });
assert.equal(Object.values(g.net.lines).filter(l => l.railway).length, 9, '9 条既有铁路线带 railway 标记（8 国铁 + 宁芜铁路）');
for (const nm of ['京沪铁路', '宁安城际', '巢马城际', '宁启铁路', '宁合铁路', '宁芜铁路']) {
  const L = Object.values(g.net.lines).find(l => l.name === nm);
  assert.ok(L && L.railway, nm + ' 标记为既有铁路线');
  const segs = Object.values(g.net.segments).filter(s => s.line === L.id && s.type === 'surface');
  assert.ok(segs.length >= 1, nm + ' 有地面区间');
  // 在首、中、末三段的中点插站（覆盖不同位置）
  for (const seg of Array.from(new Set([segs[0], segs[Math.floor(segs.length / 2)], segs[segs.length - 1]]))) {
    const na = g.net.stations[seg.a].name, nb = g.net.stations[seg.b].name;
    const orig = M.segGeom(g.net, seg, g.city);
    const { mid } = splitMid(g, seg);
    const ev = g.draftEval();
    const rc = ev.conflicts.filter(c => c.type === 'rail');
    assert.equal(rc.length, 0, nm + ' 在 ' + na + '—' + nb + ' 插站后不应报平交：' + rc.map(c => c.msg).join('; '));
    const sc = ev.conflicts.filter(c => c.type === 'site' && c.msg.includes('不能建在铁路上'));
    assert.equal(sc.length, 0, nm + ' 在 ' + na + '—' + nb + ' 插地面站不应报「不能建在铁路上」：' + sc.map(c => c.msg).join('; '));
    const radc = ev.conflicts.filter(c => c.type === 'radius');
    assert.equal(radc.length, 0, nm + ' 在 ' + na + '—' + nb + ' 插地面站不应报弯道硬冲突：' + radc.map(c => c.msg).join('; '));
    // 新站落在原线位上，线形基本不变
    assert.ok(U.distToPoly(mid[0], mid[1], orig.pts) <= 0.01, nm + ' 插站位置在原线位上');
  }
  console.log('  ok  ' + nm + ' 加站后无平交冲突，线形不变');
}

// 沿背景铁路走廊的地面折线不再算交叉（京沪铁路 高里—林场 原段 railS 应为 0）
{
  const L = Object.values(g.net.lines).find(l => l.name === '京沪铁路');
  const seg = Object.values(g.net.segments).find(s => s.line === L.id && s.type === 'surface' && s.a && s.b && [g.net.stations[s.a]?.name, g.net.stations[s.b]?.name].sort().join('|') === '林场|高里');
  assert.ok(seg, '存在 高里—林场 地面区间');
  const gm = M.segGeom(g.net, seg, g.city);
  assert.equal((gm.railSurf || []).length, 0, '沿铁路走廊并行的区段不计作平交（实际 ' + gm.railSurf.length + '）');
  console.log('  ok  沿铁路走廊并行区段不计平交');
}

// 真正横穿地面铁路的新建地铁地面段仍报冲突
{
  const city = g.city, R = city.railGeom();
  let made = null;
  for (let tries = 0; tries < 600 && !made; tries++) {
    const s = Math.floor((tries * 7919) % R.n);
    if (R.kind[s] || !city.railOn[R.fk[s]]) continue;
    const mx = (R.ax[s] + R.bx[s]) / 2, my = (R.ay[s] + R.by[s]) / 2;
    const rx = R.bx[s] - R.ax[s], ry = R.by[s] - R.ay[s], rl = Math.hypot(rx, ry); if (rl < 0.5) continue;
    const px = -ry / rl, py = rx / rl;   // 垂直方向
    const a = [mx + px * 2.2, my + py * 2.2], b = [mx - px * 2.2, my - py * 2.2];
    if (M.checkSite(city, a[0], a[1], 'surface', 'metro').ok && M.checkSite(city, b[0], b[1], 'surface', 'metro').ok) made = { a, b };
  }
  assert.ok(made, '找到可横穿地面铁路的地点');
  const d = M.empty();
  const L = M.newLine(d, '横穿测试线', 'metro');
  const a = M.addStation(d, made.a[0], made.a[1], { size: 'M', type: 'surface' }, city);
  const b = M.addStation(d, made.b[0], made.b[1], { size: 'M', type: 'surface' }, city);
  const r = M.addSegment(d, L, a, b, [], 'surface');
  assert.ok(r && r.id, '新建横穿区间');
  const ev = M.evaluate(d, g.net, city, g.clock.y);
  const rc = ev.conflicts.filter(c => c.type === 'rail');
  assert.ok(rc.length >= 1, '地面地铁垂直横穿地面铁路仍报平交冲突');
  console.log('  ok  新建地铁地面段横穿铁路仍报冲突（' + rc.length + ' 处）');
}

// ---------- 2. 嘉定 1980 / 2000：南北铁路 ----------
for (const mapId of ['jd', 'jd2000']) {
  CM.useMap(mapId);
  g = CM.Game.create({ mode: 'free', seed: mapId === 'jd' ? 19800101 : 20000101 });
  const L = Object.values(g.net.lines).find(l => l.name === '南北铁路');
  assert.ok(L && L.railway, mapId + ' 南北铁路带 railway 标记');
  const segs = Object.values(g.net.segments).filter(s => s.line === L.id && s.type === 'surface');
  for (const seg of [segs[0], segs[Math.floor(segs.length / 2)], segs[segs.length - 1]]) {
    const orig = M.segGeom(g.net, seg, g.city);
    const { mid } = splitMid(g, seg);
    const ev = g.draftEval();
    const rc = ev.conflicts.filter(c => c.type === 'rail');
    assert.equal(rc.length, 0, mapId + ' 南北铁路插站后不应报平交：' + rc.map(c => c.msg).join('; '));
    assert.ok(U.distToPoly(mid[0], mid[1], orig.pts) <= 0.01, mapId + ' 插站位置在原线位上');
  }
  console.log('  ok  ' + mapId + ' 南北铁路加站后无平交冲突，线形不变');
}

console.log('PASS rail edit: 既有铁路线加站/改线不报平交；并行不计交叉；真正横穿仍拦截');
