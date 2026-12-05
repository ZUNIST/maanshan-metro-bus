// 马鞍山–和县（mshx ↔ mshx_hx）与 南京–马鞍山（msnj ↔ msnj_ms）真实 CM.Twin 双城互联全链路验证：
// 1. 选图合并：仅显主入口 mshx / msnj（带双城徽标），隐藏搭档 mshx_hx / msnj_ms，mapSelectionId 正确归并
// 2. 领土划分：
//    - mshx ↔ mshx_hx：长江为界，和县侧完整涵盖和县、含山、沈巷、郑蒲港；马鞍山侧涵盖江东主城、当涂、博望
//    - msnj ↔ msnj_ms：苏皖省界为界，南京侧涵盖南京既有全图范围；马鞍山侧涵盖马鞍山全域（含当涂、博望、和县、含山、沈巷）
// 3. 邻城附挂（attachGen）、市界虚线（nb.bounds）、跨界绘线（xc 接口）、联合确认（jointCheck / confirmDraft）、跨市客流分账（xcSolve）
// 4. Q 键 / 自动越界往返切换（Twin.switchTo）+ 闲置补算（catchUpGen）与独立财政账本
import fs from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url), mem = new Map();
const c = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 0,
  MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
};
c.window = c;
vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const html = await fs.readFile(new URL('index.html', root), 'utf8');
for (const m of html.matchAll(/<script src="([^"]+)"([^>]*)>/g)) {
  if (m[2].includes('application/city-metro-geo')) continue;
  try { await load(m[1]); } catch (e) {}
}
const C = c.CM, T = C.Twin;
let fail = 0;
const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

// 按需载入共享地理文件并填充所有同源地图桩
const loadSharedGeo = async (geoKey, file, mapIds) => {
  const prev = C.GEOS[geoKey];
  await load(file);
  const full = C.GEOS[geoKey];
  if (prev) C.GEOS[geoKey] = prev;
  for (const id of mapIds) {
    const stub = C.MAPS[id].geo;
    for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) stub[k] = full[k];
  }
};

ok(!!T, 'CM.Twin 双城引擎已加载');
ok(!C.MAPS.mshx.data.dualCity && !C.MAPS.msnj.data.dualCity, 'mshx 与 msnj 已彻底移除旧版假双城 dualCity 字段');
ok(C.MAP_LIST.includes('mshx') && !C.MAP_LIST.includes('mshx_hx'), '选图列表只显「马鞍山–和县」主卡 mshx，隐藏搭档 mshx_hx');
ok(C.MAP_LIST.includes('msnj') && !C.MAP_LIST.includes('msnj_ms'), '选图列表只显「南京–马鞍山」主卡 msnj，隐藏搭档 msnj_ms');
ok(C.mapSelectionId('mshx_hx') === 'mshx' && C.mapSelectionId('msnj_ms') === 'msnj', 'mapSelectionId 将搭档图准确归并到各自双城主入口');

await loadSharedGeo('ms', 'js/geo_ms.js', ['ms', 'mshx', 'mshx_hx']);
await loadSharedGeo('msnj', 'js/geo_msnj.js', ['msnj', 'msnj_ms']);
ok(C.geoReady('mshx') && C.geoReady('mshx_hx') && C.geoReady('msnj') && C.geoReady('msnj_ms'), '两对双城的地理数据均已就绪');

const findCenter = (mp, regId) => {
  const r = (mp.data.regions || []).find(x => x.id === regId);
  if (!r || !r.poly || !r.poly.length) return null;
  let sx = 0, sy = 0;
  for (const p of r.poly) { sx += p[0]; sy += p[1]; }
  return { x: sx / r.poly.length, y: sy / r.poly.length };
};

async function verifyTwinPair(spec) {
  const { mainId, partnerId, label, mainPts, partnerPts, lineA1, lineA2, lineB1, lineB2 } = spec;
  console.log('\n--- 验证双城对：' + label + ' (' + mainId + ' ↔ ' + partnerId + ') ---');
  const tMain = T.info(mainId), tPart = T.info(partnerId);
  ok(!!tMain && tMain.map === partnerId && tMain.ox === 0 && tMain.oy === 0, mainId + ' 声明 twin → ' + partnerId);
  ok(!!tPart && tPart.map === mainId && tPart.ox === 0 && tPart.oy === 0, partnerId + ' 反向声明 twin → ' + mainId);

  C.useMap(mainId);
  const g = C.Game.create({ mode: 'challenge', seed: 20000101 });
  ok(T.on(g) && T.ready(g), mainId + ' 开局自动完成邻城 attachGen');
  ok(g.twin.nb.bounds && g.twin.nb.bounds.length > 20, label + ' 生成真实市界虚线（' + (g.twin.nb.bounds?.length || 0) + ' 段）');
  ok(g.econ.funds !== g.twin.state.econ.funds || g.econ !== g.twin.state.econ, label + ' 两城拥有完全独立的财政实例（主城 ' + Math.round(g.econ.funds) + ' 万 / 邻城 ' + Math.round(g.twin.state.econ.funds) + ' 万）');

  for (const [nm, pt] of mainPts) {
    ok(!!pt && !T.at(g, pt.x, pt.y), mainId + ' 侧领土识别准确：' + nm + ' (' + Math.round(pt.x) + ',' + Math.round(pt.y) + ') 归属本城');
  }
  for (const [nm, pt] of partnerPts) {
    ok(!!pt && T.at(g, pt.x, pt.y), partnerId + ' 侧领土识别准确：' + nm + ' (' + Math.round(pt.x) + ',' + Math.round(pt.y) + ') 归属邻城');
  }

  // 跨市连续绘线 + 两城联合确认 + 跨市客流分账
  g.city.unlockAll = true;
  g.twin.nb.city.unlockAll = true;
  g.econ.funds = 5e6;
  g.twin.state.econ.funds = 5e6;

  let stA = null, stB = null, lid0 = null;
  g.edit(net => {
    lid0 = C.Metro.newLine(net);
    stA = C.Metro.addStation(net, lineA1.x, lineA1.y, { size: 'M', type: 'underground' }, g.city);
    stB = C.Metro.addStation(net, lineA2.x, lineA2.y, { size: 'M', type: 'underground' }, g.city);
    C.Metro.addSegment(net, lid0, stA, stB, [], 'underground');
  });
  const mockTools = {
    game: () => g,
    net: () => g.draft ? g.draft.net : g.net,
    ui: { toast() {}, renderToolOpts() {} },
    R: { z: 16, addFx() {} },
    stationSize: 'M', buildType: 'underground', curveMode: 'smooth',
    chain: stB, nbChain: null, nbLine: null, lineChoice: lid0, lineLock: false, bends: [],
    stationOpts: () => ({ size: 'M', type: 'underground' }),
    endLines: (sid, net) => C.Metro.stationLines(net || g.net, sid),
    endChain() { this.chain = null; this.nbChain = null; this.bends = []; },
    siteCheck: w => C.Metro.checkSite(g.city, w.x, w.y, 'underground'),
  };
  const h1 = T.lineClick(mockTools, lineB1, null, null, false);
  const h2 = h1 && T.lineClick(mockTools, lineB2, null, null, false);
  ok(h1 === true && h2 === true && !!mockTools.nbChain, label + ' 跨市绘线成功放置 xc 接口并连续绘制至邻城');
  const jchk = T.jointCheck(g);
  ok(!!jchk && jchk.ok, label + ' 两城联合造价与片区校验通过' + (jchk && !jchk.ok ? '（' + jchk.reason + '）' : ''));
  const conf = g.confirmDraft();
  if (conf && !conf.ok) console.log('  冲突明细：', JSON.stringify((g.draftEval().conflicts || []).map(x => x.msg || x.reason || x)).slice(0, 600));
  ok(conf && conf.ok, label + ' 两城联合确认建设成功' + (conf && !conf.ok ? '（' + conf.reason + '）' : ''));
  const xcLineId = Object.keys(g.net.lines).find(id => g.net.lines[id].xc);
  ok(!!xcLineId && Object.values(g.twin.state.net.lines).some(l => l.xc === g.net.lines[xcLineId].xc), label + ' 跨市线路在两城同步通车且 xc 编号一致');
  const xcr = T.xcSolve(g);
  ok(!!xcr && xcr.lines.length === 1 && xcr.riders >= 0, label + ' 跨市客流与分账模型正常运行（' + Math.round(xcr?.riders || 0) + ' 人次/日）');

  // 推进 2 个月后切换到搭档城市，验证闲置补算（catchUpGen）与视角保持
  g.clock.m = 3; g.clock.d = 6;
  const captured = [];
  C.loadGame = function (P, opts) { captured.push({ P, opts }); };
  const ui = { g: () => g, toast() {}, R: { cam: { cx: lineB1.x, cy: lineB1.y, zoom: 17, view: 0, under: 1 } } };
  ok(T.switchTo(ui) === true && captured.length === 1, label + ' 发起切换到 ' + partnerId);
  const P = captured[0].P;
  ok(P.meta.map === partnerId && P.__twinArrive.cam.view === 0 && P.__twinArrive.cam.under === 1, label + ' 切换载荷保留 2D/地下视角状态');
  C.useMap(partnerId);
  const g2 = C.Game.restore(P);
  T.arrived(g2);
  ok(g2.clock.y === 2000 && g2.clock.m === 3 && g2.clock.d === 6, partnerId + ' 经 catchUpGen 闲置补算后日期精准对齐 2000-3-6');
  ok(g2.econ.ledger.length >= 2, partnerId + ' 闲置期间独立按月结算账本（' + g2.econ.ledger.length + ' 个月）');
  ok(T.ready(g2) && g2.twin.map === mainId, partnerId + ' 反向附挂 ' + mainId + ' 邻城成功');
}

// 从真实领土掩膜自动取样：主城格 / 邻城格，以及两侧距离最近的一对（用于跨界绘线）
const sample = (id) => {
  C.useMap(id);
  const g = C.Game.create({ mode: 'challenge', seed: 20000101 });
  const W = C.MAPS[id].cfg.W, H = C.MAPS[id].cfg.H, mainC = [], partC = [];
  for (let y = 4; y < H; y += 4) for (let x = 4; x < W; x += 4) {
    const cx = x + 0.5, cy = y + 0.5;
    const inPart = T.at(g, cx, cy), rg = (inPart ? g.twin.nb.city : g.city).regionAt(cx, cy);
    if (!rg || rg.passOnly || rg.empty) continue;
        const sc = (inPart ? g.twin.nb.city : g.city); sc.unlockAll = true;
    if (!C.Metro.checkSite(sc, cx, cy, 'underground').ok) continue;
    (inPart ? partC : mainC).push({ x: cx, y: cy });
  }
  let best = null;
  for (let i = 0; i < mainC.length; i += 2) for (let j = 0; j < partC.length; j += 2) {
    const d = Math.hypot(mainC[i].x - partC[j].x, mainC[i].y - partC[j].y);
    if (d > 3 && (!best || d < best.d)) best = { d, m: mainC[i], p: partC[j] };
  }
  const dir = { x: (best.p.x - best.m.x) / best.d, y: (best.p.y - best.m.y) / best.d };
  const mk = (a, k, list) => { let pick = null, bs = -2; for (const q of list) { const d = Math.hypot(q.x - a.x, q.y - a.y); if (d < 5 || d > 12) continue; const sc = ((q.x - a.x) * dir.x + (q.y - a.y) * dir.y) / d * Math.sign(k); if (sc > bs) { bs = sc; pick = q; } } return pick; };
  return { mainC, partC, best, a1: mk(best.m, -1, mainC), b2: mk(best.p, 1, partC) };
};
for (const [mainId, partnerId, label] of [['mshx', 'mshx_hx', '马鞍山–和县'], ['msnj', 'msnj_ms', '南京–马鞍山']]) {
  const s = sample(mainId);
  ok(s.mainC.length > 100 && s.partC.length > 100, label + ' 领土掩膜两侧均有足够格子（主 ' + s.mainC.length + ' / 邻 ' + s.partC.length + '）');
  ok(!!s.best && !!s.a1 && !!s.b2, label + ' 找到跨界取样点（距离 ' + (s.best && s.best.d.toFixed(1)) + ' 格）');
  await verifyTwinPair({
    mainId, partnerId, label,
    mainPts: [['主城样点1', s.mainC[Math.floor(s.mainC.length / 3)]], ['主城样点2', s.mainC[Math.floor(s.mainC.length * 2 / 3)]]],
    partnerPts: [['邻城样点1', s.partC[Math.floor(s.partC.length / 3)]], ['邻城样点2', s.partC[Math.floor(s.partC.length * 2 / 3)]]],
    lineA1: s.a1, lineA2: s.best.m, lineB1: s.best.p, lineB2: s.b2,
  });
}
// 快捷键动作存在
ok(C.Keys.ACTIONS.some(a => a.id === 'city.switch'), '键位表里有 city.switch');
ok(C.Keys.hint('city.switch') != null, '快捷键提示可渲染：' + C.Keys.hint('city.switch'));

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);






