// 京阪神：既有铁路的站序、跨公司同站换乘与四档协议回归。
// 重点：真实同站换乘（大阪难波 阪神/近铁、京都 JR/近铁/地铁、天神桥筋六丁目 地铁/阪急）必须是同一座车站，
// 现实里要出闸走一段的（梅田/大阪梅田、三宫/三之宫、难波/难波）必须是两座车站；协议分钟按公司对逐对取。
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
scope.MutationObserver = MO;
scope.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
scope.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
scope.document.createTreeWalker = () => ({ nextNode: () => null });
scope.window = scope; vm.createContext(scope);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(src, root), 'utf8'), scope, { filename: src });
  if (src === 'js/save.js') break;
}
scope.CM.UI = scope.CM.UI || function () {};
vm.runInContext(await readFile(new URL('js/fleet.js', root), 'utf8'), scope, { filename: 'js/fleet.js' });
const { CM } = scope, M = CM.Metro;
CM.useMap('os');
const gen = CM.Game.createGen({ mode: 'free', seed: 20100401, deferSolve: true });
let step; while (!(step = gen.next()).done) {}
const g = step.value;
const net = g.net;
const lines = Object.values(net.lines);
assert.equal(lines.length, 99, '京阪神既有线 99 条');
assert.equal(g.companies.length, 21, '21 家运营主体');

// 车站 → 服务它的线路（反向查每段的端点站）
const stLines = new Map();
for (const seg of Object.values(net.segments)) for (const sid of [seg.a, seg.b]) {
  if (!stLines.has(sid)) stLines.set(sid, new Set());
  stLines.get(sid).add(seg.line);
}
const byName = (n) => Object.values(net.stations).filter(s => s.name === n);
const cosAt = (sid) => new Set([...(stLines.get(sid) || [])].map(lid => net.lines[lid].coId));
const coOf = (n) => g.companies.find(c => c.name === n).id;
const co = (key) => { const k = { osakametro: '大阪市交通局', kobecity: '神户市交通局', kyotocity: '京都市交通局',
  hankyu: '阪急电铁', hanshin: '阪神电铁', keihan: '京阪电铁', kintetsu: '近畿日本铁道', nankai: '南海电铁',
  sanyo: '山阳电铁', jrwest: 'JR 西日本', shintetsu: '神户电铁', hankai: '阪堺电气轨道', keifuku: '京福电铁',
  senboku: '泉北高速铁道', osakamono: '大阪单轨', kobeshin: '神户新交通', hokushin: '北大阪急行' }[key]; return coOf(k); };
const min = (a, b) => CM.Companies.agreementMin(g, co(a), co(b));

// 同站：大阪难波 阪神/近铁共用一座（直通运转）
const namba = byName('大阪难波');
assert.equal(namba.length, 1, '大阪难波只有一座车站');
const nambaCos = cosAt(namba[0].id);
assert.deepEqual([...nambaCos].sort(), [co('hanshin'), co('kintetsu')].sort(), '大阪难波 阪神/近铁共站');
assert.equal(min('hanshin', 'kintetsu'), 0, '阪神—近铁 直通运转');

// 京都站：JR、近铁、京都市营三家独立站体按 <=150m 规则分开（不拉歪乌丸线/JR 干线），均在换乘通道或步行范围内
const kyoto = byName('京都');
assert.ok(kyoto.length >= 2 && kyoto.length <= 4, '京都拆分为独立站体（不强行拉歪主线）');
const kyotoCos = new Set();
for (const s of kyoto) for (const c of cosAt(s.id)) kyotoCos.add(c);
assert.deepEqual([...kyotoCos].sort((a, b) => a - b), [co('kyotocity'), co('kintetsu'), co('jrwest')].sort((a, b) => a - b), '京都 覆盖三家（JR、近铁、京都市营）');
for (let i = 0; i < kyoto.length; i++) for (let j = i + 1; j < kyoto.length; j++) {
  assert.ok(CM.U.dist(kyoto[i].x, kyoto[i].y, kyoto[j].x, kyoto[j].y) < 1.5, '京都各站体均在步行换乘范围内');
}

// 同站：天神桥筋六丁目 地铁谷町线/堺筋线 + 阪急千里线（直通）
const tenjin = byName('天神桥筋六丁目');
assert.equal(tenjin.length, 1, '天神桥筋六丁目只有一座车站');
assert.equal(min('hankyu', 'osakametro'), 0, '阪急千里线—堺筋线 直通运转');

// 不同站：梅田（地铁）与大阪梅田（阪急/阪神）是两座车站，靠步行换乘
const umeda = byName('梅田'), osakaUmeda = byName('大阪梅田');
assert.equal(umeda.length, 1, '地铁梅田一座');
assert.ok(osakaUmeda.length >= 1, '私铁大阪梅田存在');
assert.ok(osakaUmeda.every(s => s.id !== umeda[0].id), '梅田与大阪梅田不共站');
assert.ok(CM.U.dist(umeda[0].x, umeda[0].y, osakaUmeda[0].x, osakaUmeda[0].y) < 3, '梅田—大阪梅田在步行范围内');

// 不同站：三宫（地铁）与三之宫（JR）/神户三宫（私铁）
const sannomiya = byName('三宫'), sanNo = byName('三之宫'), kobeSan = byName('神户三宫');
assert.ok(sannomiya.length >= 1 && sanNo.length >= 1 && kobeSan.length >= 1);
assert.ok(sannomiya[0].id !== sanNo[0].id && sannomiya[0].id !== kobeSan[0].id, '三宫与三之宫/神户三宫不共站');

// 四档：默认出站 8 分钟，JR 与私铁/地铁都是出站，直通对为 0
assert.equal(min('jrwest', 'osakametro'), 8, 'JR—地铁 出站换乘');
assert.equal(min('hankyu', 'hanshin'), 8, '阪急—阪神 出站换乘');
assert.equal(min('nankai', 'osakametro'), 8, '南海—地铁 出站换乘');
assert.equal(min('sanyo', 'hanshin'), 0, '阪神—山阳 直通运转');
assert.equal(min('shintetsu', 'hankyu'), 8, '神户电铁—阪急 出站换乘');
assert.equal(min('osakamono', 'osakametro'), 8, '单轨—地铁 出站换乘');
assert.equal(min('senboku', 'nankai'), 8, '泉北—南海 出站换乘');
assert.equal(min('kintetsu', 'kyotocity'), 0, '近铁—京都市营 直通运转');
assert.equal(min('osakametro', 'osakametro'), 0, '同公司无壁垒');

// 站名必须是中文（不留假名与日文异体字）
const kana = /[\u3040-\u30ff]/, jp = /[戸姫蔵豊鉄駅橋園島鶴宮沢浜稲駒竜難陽総摂蔵]/;
for (const s of Object.values(net.stations)) {
  assert.ok(!kana.test(s.name), '站名不能含假名：' + s.name);
  assert.ok(!jp.test(s.name), '站名要用中文：' + s.name);
}
// 剧本：阶段、事件、任务链与锚点
const D = CM.DATA;
assert.equal(D.eras.length, 4, '四个历史阶段');
assert.ok(D.histTasks.length >= 10 && D.dynTasks.length >= 3, '历史任务与动态任务已补齐');
assert.ok(D.stages && D.stageLast && D.briefing && D.dataNote, '阶段说明、简报与数据说明齐全');
const regionIds = new Set((D.regions || []).concat([D.defaultRegion]).map(r => r && r.id));
for (const e of D.eras) for (const id of Object.keys((e.grow && e.grow.pop) || {}).concat(Object.keys((e.grow && e.grow.jobs) || {}))) {
  assert.ok(regionIds.has(id), '阶段 ' + e.id + ' 的增长片区存在：' + id);
}
for (const e of D.events) {
  if (!e.fx || !e.fx.grow) continue;
  assert.ok(regionIds.has(e.fx.grow.region), '事件 ' + e.title + ' 的增长片区存在：' + e.fx.grow.region);
  if (e.task) assert.equal(e.task.type, 'facShare', '事件任务类型正确');
}
for (const t of D.histTasks.concat(D.dynTasks)) {
  assert.ok(typeof t.reward === 'number' && t.reward > 0, t.id + ' 有奖励');
  for (const a of t.anchors || []) {
    assert.ok(a.x >= 0 && a.x < CM.CFG.W && a.y >= 0 && a.y < CM.CFG.H, t.id + ' 锚点在图内：' + a.name);
    assert.ok(a.name && !kana.test(a.name), '锚点名为中文：' + a.name);
  }
}
for (const s of D.scenarios) for (const a of s.anchors || []) assert.ok(regionIds.size > 0 && a[0], '策略挑战锚点存在');
// 经济：2010 年关西的票价与时间价值要用日元口径，默认人民币口径会把 180 日元票折成 8 小时
const OS = CM.MAPS.os;
assert.equal(OS.cfg.fareDefault.flat, 180, '起步票价 180 日元');
assert.ok(OS.cfg.choice.vot.some(v => v[0] === 2010 && v[1] >= 2000), '时间价值按日元标定');
assert.equal(OS.cfg.ops.carKmCost, 0.0012, '既有线规模下车公里成本已重新标定');
assert.equal(OS.cfg.economy.grantBase[0][1], 320000, '年度拨款按五城规模标定');
assert.equal(g.coRule.subRate, 0.2, '运营补贴补缺口的两成');
assert.equal(M.costIndex(2010), 1, '2010 开局造价指数为 1');

// 线形几何回归：御堂筋线、乌丸线、东西线、京津线控制点最大折角 <= 80°
const maxCtrlTurn = (seg) => {
  const ctrl = M.segControl(net, seg);
  let mx = 0;
  for (let i = 1; i + 1 < ctrl.length; i++) {
    const ax = ctrl[i][0] - ctrl[i - 1][0], ay = ctrl[i][1] - ctrl[i - 1][1];
    const bx = ctrl[i + 1][0] - ctrl[i][0], by = ctrl[i + 1][1] - ctrl[i][1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la > 1e-6 && lb > 1e-6) mx = Math.max(mx, Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)))) * 180 / Math.PI);
  }
  return mx;
};
M.withSegIndex([net], () => {
  for (const [coKey, nm] of [['osakametro', '御堂筋线'], ['kyotocity', '乌丸线'], ['kyotocity', '东西线'], ['keihan', '京津线']]) {
    const segs = Object.values(net.segments).filter(s => net.lines[s.line].name === nm && net.lines[s.line].coId === co(coKey));
    assert.ok(segs.length > 0, nm + ' 存在区段');
    for (const s of segs) assert.ok(maxCtrlTurn(s) <= 80, nm + ' 控制点折角 <= 80°');
  }
});

// 挑战模式五城开局均可在本地新建车站并确认建设
const genC = CM.Game.createGen({ mode: 'challenge', seed: 20100401, deferSolve: true });
let stepC; while (!(stepC = genC.next()).done) {}
const gc = stepC.value;
for (const [label, x, y, type, size] of [
  ['大阪', 202.5, 198.5, 'underground', 'M'],
  ['京都', 298.5, 65.5, 'underground', 'M'],
  ['神户', 87.0, 206.0, 'underground', 'M'],
  ['奈良', 316.0, 206.0, 'underground', 'M'],
  ['和歌山', 90.0, 408.0, 'elevated', 'S'],
]) {
  gc.draft = null;
  gc.edit(n => M.addStation(n, x, y, { size, type }, gc.city));
  const can = gc.canConfirm();
  assert.ok(can.ok, label + '开局应可确认新建车站：' + (can.reason || ''));
}

// 制式分类与配车校验
const lineBy = (coKey, nm) => lines.find(l => l.coId === co(coKey) && l.name === nm);
for (const [coKey, nm, expSys] of [
  ['hankai', '阪堺线', 'tram'], ['hankai', '上町线', 'tram'],
  ['keifuku', '岚山本线', 'tram'], ['keifuku', '北野线', 'tram'],
  ['keihan', '京津线', 'tram'], ['keihan', '石山坂本线', 'tram'],
  ['osakamono', '本线', 'mono'], ['osakamono', '彩都线', 'mono'],
  ['osakametro', '南港港城线', 'lrt'], ['kobeshin', '港岛线', 'lrt'], ['kobeshin', '六甲岛线', 'lrt'],
]) {
  const L = lineBy(coKey, nm);
  assert.ok(L, coKey + ' ' + nm + ' 存在');
  assert.equal(M.systemId(L), expSys, nm + ' 制式应为 ' + expSys);
  const rec = CM.Fleet.recommend('os', 2010, L.speed || 60, expSys);
  assert.ok(rec && CM.Fleet.sysOfModel(rec) === expSys, nm + ' 应能推荐同制式车型：' + (rec && rec.id));
}

// 关键支线/干线共站接续校验
const lineStations = (coKey, nm) => {
  const L = lineBy(coKey, nm);
  assert.ok(L, coKey + ' ' + nm + ' 存在');
  const sids = new Set();
  for (const seg of Object.values(net.segments)) if (seg.line === L.id) { sids.add(seg.a); sids.add(seg.b); }
  return sids;
};
const shareStation = (a, b, stName) => {
  const sa = lineStations(a[0], a[1]), sb = lineStations(b[0], b[1]);
  return [...sa].some(id => sb.has(id) && net.stations[id] && net.stations[id].name === stName);
};
for (const [a, b, stName] of [
  [['keihan', '交野线'], ['keihan', '本线'], '枚方市'],
  [['keihan', '中之岛线'], ['keihan', '本线'], '天满桥'],
  [['kintetsu', '长野线'], ['kintetsu', '南大阪线'], '古市'],
  [['kintetsu', '橿原线'], ['kintetsu', '南大阪线'], '橿原神宫前'],
  [['kintetsu', '橿原线'], ['kintetsu', '吉野线'], '橿原神宫前'],
  [['kintetsu', '难波线'], ['kintetsu', '大阪线'], '大阪上本町'],
  [['jrwest', 'JR 嵯峨野线'], ['jrwest', 'JR 京都线'], '京都'],
  [['jrwest', 'JR 和歌山线'], ['jrwest', 'JR 阪和线'], '和歌山'],
  [['jrwest', 'JR 纪势线'], ['jrwest', 'JR 阪和线'], '和歌山'],
  [['nankai', '汐见桥线'], ['nankai', '本线'], '岸里玉出'],
  [['hanshin', '本线'], ['hanshin', '神户高速线'], '元町'],
  [['hanshin', '神户高速线'], ['sanyo', '本线'], '西代'],
  [['hankyu', '今津线'], ['hankyu', '宝塚线'], '宝冢'],
  [['hankyu', '今津线'], ['hankyu', '神户线'], '西宫北口'],
]) {
  assert.ok(shareStation(a, b, stName), `${a[1]} ↔ ${b[1]} 应在「${stName}」共站接续`);
}
assert.ok(shareStation(['jrwest', 'JR 纪势线'], ['nankai', '本线'], '和歌山市'), 'JR 纪势线与南海本线在「和歌山市」共站接续');
assert.ok([...lineStations('jrwest', 'JR 纪势线')].some(id => net.stations[id].name === '和歌山市'), 'JR 纪势线包含和歌山市');
assert.ok([...lineStations('kintetsu', '田原本线')].some(id => net.stations[id].name === '西田原本'), '近铁田原本线包含西田原本');
assert.ok([...lineStations('hankai', '上町线')].some(id => net.stations[id].name === '天王寺站前'), '阪堺上町线包含天王寺站前');
assert.ok([...lineStations('keihan', '宇治线')].some(id => net.stations[id].name === '宇治'), '京阪宇治线包含宇治');
assert.ok([...lineStations('shintetsu', '公园都市线')].some(id => net.stations[id].name === '伍迪镇中央'), '神户电铁公园都市线包含伍迪镇中央');

// 全网无 tramShare 冲突（通过 M.evaluate 检查）
const vres = M.evaluate(net, net, g.city, 2010);
const issues = [...(vres.conflicts || []), ...(vres.warnings || [])];
assert.equal(issues.filter(x => x.type === 'tramShare').length, 0, '不应存在电车与地铁共站(tramShare)冲突');

console.log('ok：99 条线 /', Object.keys(net.stations).length, '座车站 /', g.companies.length, '家公司 /',
  D.eras.length, '阶段 /', D.histTasks.length + D.dynTasks.length, '任务');
