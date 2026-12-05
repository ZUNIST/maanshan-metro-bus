// 广佛原版双图切换（twin.js）完整验证：
// 1. 独立广州为 Starry 单城版（无 twin），独立佛山已移除，广佛双城由 gf ↔ gffs 组成且选图仅显 gf
// 2. 邻城初始化（nb / 市界虚线 / 领土掩膜 / 镜头并集范围）
// 3. 往返切换交接 + 闲置期补算（城市推进、账本结算、任务期限顺延）
// 4. 跨市绘线（xc 接口）、联合确认（jointCheck / preparePartner / commitPartner）与跨市客流（xcSolve / lineInfo）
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

// 按需载入广佛双图地理数据（模拟浏览器 CM.loadGeo）
const loadGeoFor = async (id, file) => {
  const stub = C.MAPS[id].geo;
  await load(file);
  const full = C.GEOS[id];
  C.GEOS[id] = stub;
  for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) stub[k] = full[k];
};

ok(!!T, 'CM.Twin 已加载');
ok(!C.MAPS.fs, '独立佛山地图 fs 已移除');
ok(!T.info('gz'), '独立广州地图 gz 为 Starry 单城版（无 twin）');
ok(C.MAPS.gz.cfg.W === 320 && C.MAPS.gz.cfg.H === 368, '独立广州保留 Starry 外围扩图尺寸（320×368）');
ok(!!T.info('gf') && T.info('gf').map === 'gffs' && T.info('gf').ox === -16 && T.info('gf').oy === 0, 'gf 声明了原版 twin → gffs（ox=-16, oy=0）');
ok(!!T.info('gffs') && T.info('gffs').map === 'gf' && T.info('gffs').ox === 16 && T.info('gffs').oy === 0, 'gffs 反向声明 twin → gf（ox=16, oy=0）');
ok(C.MAP_LIST.includes('gf') && !C.MAP_LIST.includes('gffs'), '选图列表只保留「广州–佛山」主入口 gf，隐藏搭档 gffs');
ok(C.mapSelectionId('gffs') === 'gf', 'mapSelectionId(gffs) 归并到 gf');

await loadGeoFor('gf', 'js/geo_gf.js');
await loadGeoFor('gffs', 'js/geo_gffs.js');
ok(C.geoReady('gf') && C.geoReady('gffs'), 'gf 与 gffs 地理数据均已就绪');

// 1. 开局 gf（广州侧），自动附挂佛山邻城（attachGen）
C.useMap('gf');
const g = C.Game.create({ mode: 'challenge', seed: 19900101 });
ok(T.on(g) && T.ready(g), 'gf 开局即完成邻城 attachGen（g.twin.state 与 g.twin.nb 就绪）');
ok(g.twin.map === 'gffs' && g.twin.nb.W === 188 && g.twin.nb.H === 304, '邻城 nb 尺寸为 188×304');
ok(g.twin.nb.bounds && g.twin.nb.bounds.length > 20, '已生成广佛市界虚线段（' + (g.twin.nb.bounds?.length || 0) + ' 段）');
const bounds = T.camBounds(g);
ok(bounds && bounds[0] === -16 && bounds[2] === 244 && bounds[3] === 304, '双城镜头并集范围 [-16, 0, 244, 304]');
const snap0 = g.serialize();
ok(!!snap0.twin && snap0.twin.map === 'gffs' && snap0.twin.state?.meta?.map === 'gffs' && snap0.twin.state.twin == null, '序列化通过 save.js 双城校验口径');

// 2. 跨市绘线与联合确认：直接取真实地名坐标（广州 公园前 → 芳村 → 越界 → 佛山 桂城 → 祖庙）
const placeOf = (places, name) => { const p = (places || []).find(q => q[0] === name); return p ? { x: p[1], y: p[2] } : null; };
const gzSt1 = placeOf(C.MAPS.gf.data.places, '公园前') || { x: 116, y: 150 };
const gzSt2 = placeOf(C.MAPS.gf.data.places, '芳村') || { x: 104, y: 162 };
const fsP1 = placeOf(C.MAPS.gffs.data.places, '桂城') || { x: 82, y: 176 };
const fsP2 = placeOf(C.MAPS.gffs.data.places, '祖庙') || { x: 70, y: 178 };
const fsSt1 = { x: fsP1.x + g.twin.nb.ox, y: fsP1.y + g.twin.nb.oy };
const fsSt2 = { x: fsP2.x + g.twin.nb.ox, y: fsP2.y + g.twin.nb.oy };
ok(!T.at(g, gzSt1.x, gzSt1.y) && !T.at(g, gzSt2.x, gzSt2.y) && T.at(g, fsSt1.x, fsSt1.y) && T.at(g, fsSt2.x, fsSt2.y),
  'Twin.at 准确区分广州侧与佛山侧领土（' + [T.at(g, gzSt1.x, gzSt1.y), T.at(g, gzSt2.x, gzSt2.y), T.at(g, fsSt1.x, fsSt1.y), T.at(g, fsSt2.x, fsSt2.y)].join(',') + '）');
const mockTools = {
  game: () => g,
  net: () => g.draft ? g.draft.net : g.net,
  ui: { toast() {}, renderToolOpts() {} },
  R: { z: 16, addFx() {} },
  stationSize: 'M', buildType: 'underground', curveMode: 'smooth',
  chain: null, nbChain: null, nbLine: null, lineChoice: 'new', lineLock: false, bends: [],
  stationOpts: () => ({ size: 'M', type: 'underground' }),
  endLines: (sid, net) => C.Metro.stationLines(net || g.net, sid),
  endChain() { this.chain = null; this.nbChain = null; this.bends = []; },
  siteCheck: (w) => C.Metro.checkSite(g.city, w.x, w.y, 'underground'),
};
// 先在广州画一段（公园前 → 西塱），再越过广佛市界画进佛山（桂城 → 祖庙）
let stA = null, stB = null, lid0 = null;
g.edit(net => {
  lid0 = C.Metro.newLine(net);
  stA = C.Metro.addStation(net, gzSt1.x, gzSt1.y, { size: 'M', type: 'underground' }, g.city);
  stB = C.Metro.addStation(net, gzSt2.x, gzSt2.y, { size: 'M', type: 'underground' }, g.city);
  C.Metro.addSegment(net, lid0, stA, stB, [], 'underground');
});
mockTools.chain = stB; mockTools.lineChoice = lid0;
const h1 = T.lineClick(mockTools, fsSt1, null, null, false);
const h2 = h1 && T.lineClick(mockTools, fsSt2, null, null, false);
ok(h1 === true && h2 === true && !!mockTools.nbChain && !!g.draft?.net?.__twin, '跨市绘线成功在两城放置 xc 市界接口并连续绘制佛山段');
const pev = T.partnerEval(g);
ok(!!pev && pev.changed && pev.total > 0, '邻城草案计价正常（佛山侧费用 ' + Math.round(pev?.total || 0) + ' 万）');
// 给两城测试账户充足资金：先验证佛山未开放片区冲突能被 jointCheck 准确拦下，再解锁片区验证完整联合通车与跨市客流
g.econ.funds = 2e6; g.twin.state.econ.funds = 2e6;
const lockedChk = T.jointCheck(g);
ok(lockedChk && !lockedChk.ok && /尚未开放/.test(lockedChk.reason || ''), '联合校验正确拦截佛山侧未开放片区冲突');
g.twin.nb.city.unlockAll = true; g.draft.ver++;
const jchk = T.jointCheck(g);
ok(!!jchk && jchk.ok, '解锁后两城联合校验通过' + (jchk && !jchk.ok ? '（' + jchk.reason + '）' : ''));
const conf = g.confirmDraft();
ok(conf && conf.ok, '两城联合确认建设成功' + (conf && !conf.ok ? '（' + conf.reason + '）' : ''));
const xcLineId = Object.keys(g.net.lines).find(id => g.net.lines[id].xc);
ok(!!xcLineId && Object.values(g.twin.state.net.lines).some(l => l.xc === g.net.lines[xcLineId].xc), '跨市线路在两城同步通车且 xc 编号一致');
const xcr = T.xcSolve(g);
ok(!!xcr && xcr.lines.length === 1 && xcr.riders > 0, '跨市客流模型算得客流（' + Math.round(xcr?.riders || 0) + ' 人次/日）');
const linfo = T.lineInfo(g, xcLineId);
ok(typeof linfo === 'string' && linfo.includes('跨市线路'), '线路页跨市说明可用');

// 3. 推进广州 3 个月后切换到佛山，验证闲置补算（catchUpGen）与时钟/任务期限同步
g.clock.m = 4; g.clock.d = 10;
const partnerTaskBefore = g.twin.state.tasks?.active?.find(t => t.deadline);
const dlBefore = partnerTaskBefore ? partnerTaskBefore.deadline.slice() : null;
const captured = [];
C.loadGame = function (P, opts) { captured.push({ P, opts }); };
const ui = { g: () => g, toast() {}, R: { cam: { cx: 122, cy: 137, zoom: 18, view: 1, under: 0 } } };
ok(T.switchTo(ui) === true, '发起从广州切换到佛山');
ok(captured.length === 1 && captured[0].opts?.quiet, '切换使用轻量顶部加载模式（quiet）');
const P = captured[0].P;
ok(P.meta.map === 'gffs' && P.twin.map === 'gf' && P.__twinArrive.clock.m === 4 && P.__twinArrive.clock.d === 10, '交接载荷携带目标日期与广州完整状态');
C.useMap('gffs');
const fsGame = C.Game.restore(P);
T.arrived(fsGame);
ok(fsGame.clock.y === 1990 && fsGame.clock.m === 4 && fsGame.clock.d === 10, '佛山经 catchUpGen 闲置补算后日期精准对齐 1990-4-10');
ok(fsGame.econ.ledger.length >= 3, '佛山闲置期间已按月结算账本（' + fsGame.econ.ledger.length + ' 个月）');
if (dlBefore && fsGame.tasks.active.length) {
  const after = fsGame.tasks.active.find(t => t.id === partnerTaskBefore.id);
  const diff = after ? (after.deadline[0] * 12 + after.deadline[1]) - (dlBefore[0] * 12 + dlBefore[1]) : 0;
  ok(diff === 3, '佛山闲置期间任务期限顺延 3 个月');
}
ok(T.ready(fsGame) && fsGame.twin.map === 'gf', '佛山侧反向接上广州邻城');

// 4. 从佛山切回广州，验证原线网与跨市线路保留
captured.length = 0;
const ui2 = { g: () => fsGame, toast() {}, R: { cam: { cx: 72, cy: 179, zoom: 16, view: 1, under: 0 } } };
ok(T.switchTo(ui2) === true && captured.length === 1, '从佛山切回广州成功');
const Q = captured[0].P;
ok(Q.meta.map === 'gf' && !!Q.net.lines[xcLineId], '切回广州后跨市线路与既有线网完整保留');

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
