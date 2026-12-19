// 宁马双城 2027 既有线网回归：真实站序、5 家运营主体、私铁公司制、换乘站统一、线路颜色、滁州可建设、线路筛选。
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
  try { vm.runInContext(await readFile(new URL(src, root), 'utf8'), scope, { filename: src }); } catch {}
}

const { CM } = scope, M = CM.Metro;
assert.ok(CM.MAP_ORDER.includes('msnj2027'), 'msnj2027 在选图列表');
CM.useMap('msnj2027');
const g = CM.Game.create({ mode: 'free', seed: 20270101 });
const net = g.net, lines = Object.values(net.lines);
assert.equal(g.clock.y, 2027, '开局 2027 年');
assert.equal(lines.length, 20, '20 条既有线');
assert.equal(g.companies.length, 5, '5 家运营主体');
const coNames = g.companies.map(c => c.name).sort().join(',');
assert.equal(coNames, ['南京地铁集团', '宁马城际轨道公司', '滁州轨道交通公司', '南京公交集团', '国铁城际铁道'].sort().join(','), '五家公司名称');

// 公司归属：南京地铁 14 / 南京公交 2 / 宁马城际轨道 1 / 滁州轨道 1 / 国铁城际 2
const coName = (id) => g.companies[id] && g.companies[id].name;
const byCo = {};
for (const l of lines) byCo[coName(l.coId)] = (byCo[coName(l.coId)] || 0) + 1;
assert.equal(byCo['南京地铁集团'], 14, '南京地铁集团 14 线');
assert.equal(byCo['南京公交集团'], 2, '南京公交集团 2 条有轨电车');
assert.equal(byCo['宁马城际轨道公司'], 1, '宁马城际轨道公司 1 线');
assert.equal(byCo['滁州轨道交通公司'], 1, '滁州轨道交通公司 1 线');
assert.equal(byCo['国铁城际铁道'], 2, '国铁城际铁道 2 线');

// 制式：18 metro + 2 tram（河西/麒麟有轨电车）
const sys = { metro: 0, tram: 0 };
for (const l of lines) sys[M.sysOf(l)] = (sys[M.sysOf(l)] || 0) + 1;
assert.deepEqual(sys, { metro: 18, tram: 2 }, '制式 metro 18 / tram 2');
const ql = lines.find(l => l.name === '麒麟有轨电车'), hx = lines.find(l => l.name === '河西有轨电车');
assert.equal(M.sysOf(ql), 'tram'); assert.equal(M.sysOf(hx), 'tram');
assert.equal(coName(ql.coId), '南京公交集团'); assert.equal(coName(hx.coId), '南京公交集团');

// 私铁 kind=private，既有铁路 kind=existing
const njjt = g.companies.find(c => c.name === '南京地铁集团');
assert.equal(njjt.kind, 'existing');
for (const nm of ['宁马城际轨道公司', '滁州轨道交通公司', '南京公交集团', '国铁城际铁道']) {
  const c = g.companies.find(x => x.name === nm);
  assert.equal(c.kind, 'private', nm + ' private');
  assert.ok(c.legacy, nm + ' legacy');
}

// 线路颜色按现实官方标识色（不 tint）
const colorOf = (nm) => lines.find(l => l.name === nm).color.toUpperCase();
assert.equal(colorOf('南京地铁1号线'), '#009ACE');
assert.equal(colorOf('南京地铁2号线'), '#A6093D');
assert.equal(colorOf('南京地铁3号线'), '#009A44');
assert.equal(colorOf('南京地铁4号线'), '#7D55C7');
assert.equal(colorOf('南京地铁5号线'), '#FDDA24');
assert.equal(colorOf('南京地铁S9号线'), '#FFC600');
assert.equal(colorOf('宁马线'), '#93272C');
assert.equal(colorOf('宁滁线'), '#FF631B');
assert.equal(colorOf('麒麟有轨电车'), '#57C45B');
assert.equal(colorOf('河西有轨电车'), '#46F0FF');

// 真实站序与线形修整
const stationsOf = (lid) => Object.values(net.segments).filter(s => s.line === lid).flatMap(s => [s.a, s.b]);
const namesAt1 = new Set(stationsOf(lines.find(l => l.name === '南京地铁1号线').id).map(sid => net.stations[sid].name));
assert.ok(namesAt1.has('八卦洲大桥南') && namesAt1.has('中国药科大学'), '1号线真实起讫站');
const nmSt = new Set(stationsOf(lines.find(l => l.name === '宁马线').id).map(sid => net.stations[sid].name));
assert.ok(nmSt.has('慈湖高新区') && nmSt.has('太白'), '宁马线真实站点');
// S9 补上翔宇路南（换乘 S1 往禄口机场）
const s9Names = new Set(stationsOf(lines.find(l => l.name === '南京地铁S9号线').id).map(sid => net.stations[sid].name));
assert.ok(s9Names.has('翔宇路南') && s9Names.has('高淳'), 'S9 含翔宇路南与高淳');
// 宁滁线 8 站（补回琅琊山、花博园）
const nccNames = new Set(stationsOf(lines.find(l => l.name === '宁滁线').id).map(sid => net.stations[sid].name));
assert.ok(nccNames.has('琅琊山') && nccNames.has('花博园') && nccNames.size === 8, '宁滁线 8 站');
// 巢马城际：马鞍山东应落在真实站址（约 265,411），不在马鞍山南旁边
const cmSeg = Object.values(net.segments).filter(s => s.line === lines.find(l => l.name === '巢马城际').id);
const cmNames = new Set(cmSeg.flatMap(s => [s.a, s.b]).map(sid => net.stations[sid].name));
assert.ok(cmNames.has('马鞍山东') && cmNames.has('含山') && cmNames.has('郑蒲港') && cmNames.has('马鞍山南'), '巢马 4 站');
const mas = Object.values(net.stations).find(s => s.name === '马鞍山东' && Math.abs(s.x - 265) < 2);
assert.ok(mas && Math.abs(mas.y - 411) < 3, '马鞍山东站在真实站址附近');

// 换乘站坐标统一：1号线与5号线的竹山路是同一座站（不再错位折角）
const zsl = Object.values(net.stations).filter(s => s.name === '竹山路');
assert.equal(zsl.length, 1, '竹山路合并为一座换乘站');
const l1id = lines.find(l => l.name === '南京地铁1号线').id, l5id = lines.find(l => l.name === '南京地铁5号线').id;
const zsl1 = stationsOf(l1id).includes(Object.keys(net.stations).find(k => net.stations[k].name === '竹山路'));
const zsl5 = stationsOf(l5id).includes(Object.keys(net.stations).find(k => net.stations[k].name === '竹山路'));
assert.ok(zsl1 && zsl5, '1/5号线都经过竹山路站');

// 所有既有段/站都带 inherited 标记（可被延长、收购后自由编辑）
const segs = Object.values(net.segments);
assert.ok(segs.every(s => s.inherited), '既有段 inherited');

// 滁州 6 区县可建设（原 border_cz passOnly）
const rgs = g.city.regions.map(r => r.id);
assert.ok(rgs.includes('cz_ly') && rgs.includes('cz_nq') && rgs.includes('cz_la') && rgs.includes('cz_qj') && rgs.includes('cz_tc') && rgs.includes('cz_mg'), '滁州 6 片区');
assert.ok(!rgs.includes('border_cz'), 'border_cz 已移除');
for (const p of [[180, 142], [190, 160], [150, 150]]) {
  const r = M.checkSite(g.city, p[0], p[1], 'underground', 'metro');
  assert.ok(r.ok, '滁州可建站 ' + p.join(',') + '：' + JSON.stringify(r));
}

// 三城财政：宁马滁账户，滁州 6 区县独立核算
assert.deepEqual(Array.from(CM.Guangfo.ids), ['nj', 'ms', 'cz'], '三城账户 nj/ms/cz');
assert.equal(CM.Guangfo.tabLabel(), '宁马滁账户', '财政标签');
const accCash = g.econ && g.econ.cityAccounts && g.econ.cityAccounts.cash;
assert.ok(accCash && 'nj' in accCash && 'ms' in accCash && 'cz' in accCash, '三城各有独立现金账户');
for (const id of ['cz_ly', 'cz_nq', 'cz_la', 'cz_qj', 'cz_tc', 'cz_mg']) {
  const rg = g.city.regions.find(r => r.id === id);
  assert.equal(rg.account, 'cz', id + ' 归滁州账户');
}
const mc27 = CM.MAPS.msnj2027.data.multiCity;
assert.equal(CM.MAPS.msnj2027.cfg.economy.startFunds, mc27.funds.nj + mc27.funds.ms + mc27.funds.cz, '开局资金 = 三城之和');
assert.ok(mc27.funds.cz > 0 && mc27.grants.cz.length >= 4 && mc27.debtLimit.cz < 0, '滁州独立资金/拨款/负债上限');

// 建成区放大（按现实规模）：统计 street 格
{
  const W2 = g.city.W, H2 = g.city.H, cells = {};
  for (let c = 0; c < W2 * H2; c++) if (g.city.street[c]) { const rg = g.city.regions[g.city.region[c]]; const a = rg && rg.account || 'nj'; cells[a] = (cells[a] || 0) + 1; }
  const km = n => (n || 0) * 0.0625;
  assert.ok(km(cells.cz) > 260 && km(cells.cz) < 360, '滁州建成区约 300 km²（实测 ' + km(cells.cz).toFixed(0) + '）');
  let jurong = 0; for (let c = 0; c < W2 * H2; c++) if (g.city.street[c]) { const rg = g.city.regions[g.city.region[c]]; if (rg && (rg.id === 'jurong_core' || rg.id === 'jurong_outer')) jurong++; }
  const njKm = km(cells.nj) - km(jurong);
  assert.ok(njKm > 850 && njKm < 980, '南京建成区约 900 km²（实测 ' + njKm.toFixed(0) + '）');
  assert.ok(km(cells.ms) > 130, '马鞍山建成区放大（实测 ' + km(cells.ms).toFixed(0) + ' km²）');
}

// 市界：宁马、宁滁（与宁马同款）都能算出边界
assert.ok(CM.DualCity && CM.DualCity.boundary(g.city, 'nj', 'ms', 'pair').length > 200, '宁马市界线段');
assert.ok(CM.DualCity.boundary(g.city, 'nj', 'cz', 'pair').length > 200, '宁滁市界线段');

console.log('PASS test-msnj2027: 20线/5公司/tram/官方色/竹山路/S9/宁滁8站/巢马/滁州可建/三城财政/建成区/宁滁市界');
