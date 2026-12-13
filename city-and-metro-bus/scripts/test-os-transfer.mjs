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
const { CM } = scope, M = CM.Metro;
CM.useMap('os');
const g = CM.Game.create({ mode: 'free', seed: 20100401 });
const net = g.net;
const lines = Object.values(net.lines);
assert.equal(lines.length, 98, '京阪神既有线 98 条');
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
  sanyo: '山阳电铁', jrwest: 'JR 西日本', shintetsu: '神户电铁', hankai: '阪堺电气轨道', senboku: '泉北高速铁道',
  osakamono: '大阪单轨', kobeshin: '神户新交通', hokushin: '北大阪急行' }[key]; return coOf(k); };
const min = (a, b) => CM.Companies.agreementMin(g, co(a), co(b));

// 同站：大阪难波 阪神/近铁共用一座（直通运转）
const namba = byName('大阪难波');
assert.equal(namba.length, 1, '大阪难波只有一座车站');
const nambaCos = cosAt(namba[0].id);
assert.deepEqual([...nambaCos].sort(), [co('hanshin'), co('kintetsu')].sort(), '大阪难波 阪神/近铁共站');
assert.equal(min('hanshin', 'kintetsu'), 0, '阪神—近铁 直通运转');

// 同站：京都 JR 京都线/奈良线、近铁京都线、地铁乌丸线
const kyoto = byName('京都');
assert.equal(kyoto.length, 1, '京都只有一座车站');
const kyotoCos = cosAt(kyoto[0].id);
assert.deepEqual([...kyotoCos].sort((a, b) => a - b), [co('kyotocity'), co('kintetsu'), co('jrwest')].sort((a, b) => a - b), '京都 三家共站（JR、近铁、京都市营）');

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

console.log('ok：98 条线 /', Object.keys(net.stations).length, '座车站 /', g.companies.length, '家公司 /',
  D.eras.length, '阶段 /', D.histTasks.length + D.dynTasks.length, '任务');
