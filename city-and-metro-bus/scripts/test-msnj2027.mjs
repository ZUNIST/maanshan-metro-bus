// 宁马双城 2027 既有线网回归：真实站序、5 家运营主体、7 条国铁/城际、宁芜归宁马、换乘站统一、线路颜色、滁州可建设。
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
assert.equal(lines.length, 27, '27 条既有线');
assert.equal(g.companies.length, 5, '5 家运营主体');
const coNames = g.companies.map(c => c.name).sort().join(',');
assert.equal(coNames, ['南京地铁集团', '宁马城际轨道公司', '滁州轨道交通公司', '南京公交集团', '中国铁路上海局集团有限公司'].sort().join(','), '五家公司名称');

// 公司归属：南京地铁 14 / 南京公交 2 / 宁马城际轨道 2 / 滁州轨道 1 / 中国铁路上海局集团有限公司 8
const coName = (id) => g.companies[id] && g.companies[id].name;
const byCo = {};
for (const l of lines) byCo[coName(l.coId)] = (byCo[coName(l.coId)] || 0) + 1;
assert.equal(byCo['南京地铁集团'], 14, '南京地铁集团 14 线');
assert.equal(byCo['南京公交集团'], 2, '南京公交集团 2 条有轨电车');
assert.equal(byCo['宁马城际轨道公司'], 2, '宁马城际轨道公司 2 线（宁马线 + 宁芜铁路）');
assert.equal(byCo['滁州轨道交通公司'], 1, '滁州轨道交通公司 1 线');
assert.equal(byCo['中国铁路上海局集团有限公司'], 8, '中国铁路上海局集团有限公司 8 线');

// 制式：18 metro + 7 hsr + 2 tram（河西/麒麟有轨电车）
const sys = {};
for (const l of lines) { const s = M.systemId(l); sys[s] = (sys[s] || 0) + 1; }
assert.deepEqual(sys, { metro: 18, hsr: 7, tram: 2 }, '制式 metro 18 / hsr 7 / tram 2');
const ql = lines.find(l => l.name === '麒麟有轨电车'), hx = lines.find(l => l.name === '河西有轨电车');
assert.equal(M.sysOf(ql), 'tram'); assert.equal(M.sysOf(hx), 'tram');
assert.equal(coName(ql.coId), '南京公交集团'); assert.equal(coName(hx.coId), '南京公交集团');

// 私铁 kind=private，既有铁路 kind=existing
const njjt = g.companies.find(c => c.name === '南京地铁集团');
assert.equal(njjt.kind, 'existing');
for (const nm of ['宁马城际轨道公司', '滁州轨道交通公司', '南京公交集团']) {
  const c = g.companies.find(x => x.name === nm);
  assert.equal(c.kind, 'private', nm + ' private');
  assert.ok(c.legacy, nm + ' legacy');
}
{
  const c = g.companies.find(x => x.name === '中国铁路上海局集团有限公司');
  assert.equal(c.kind, 'state_rail', '中国铁路上海局集团有限公司 state_rail');
  assert.equal(c.short, '上铁', '上铁简称');
  assert.ok(c.legacy, '中国铁路上海局集团有限公司 legacy');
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
// 宁滁线 10 站全线（含西端滁州高铁站与东端汊河）
const nccNames = new Set(stationsOf(lines.find(l => l.name === '宁滁线').id).map(sid => net.stations[sid].name));
assert.ok(nccNames.has('滁州高铁站') && nccNames.has('琅琊山') && nccNames.has('花博园') && nccNames.has('汊河') && nccNames.size === 10, '宁滁线 10 站');
// 巢马城际：延长到巢湖东，且马鞍山东与宁安城际同站换乘（共用一座站）
const cmLine = lines.find(l => l.name === '巢马城际');
const cmSeg = Object.values(net.segments).filter(s => s.line === cmLine.id);
const cmSids = new Set(cmSeg.flatMap(s => [s.a, s.b]));
const cmNames = new Set([...cmSids].map(sid => net.stations[sid].name));
assert.ok(cmNames.has('合肥·巢马接驳') && cmNames.has('巢湖东') && cmNames.has('含山') && cmNames.has('郑蒲港') && cmNames.has('马鞍山南') && cmNames.has('马鞍山东'), '巢马 6 站（含合肥·巢马接驳与巢湖东）');
const masList = Object.values(net.stations).filter(s => s.name === '马鞍山东');
assert.equal(masList.length, 1, '马鞍山东合并为一座换乘站');
const mas = masList[0];
assert.ok(Math.abs(mas.x - 265) < 2 && Math.abs(mas.y - 411) < 3, '马鞍山东站在真实站址附近');
const naLine = lines.find(l => l.name === '宁安城际');
const naSids = new Set(Object.values(net.segments).filter(s => s.line === naLine.id).flatMap(s => [s.a, s.b]));
const naMas = [...naSids].map(sid => net.stations[sid]).find(s => s.name === '马鞍山东');
assert.ok(naMas && naMas.id === mas.id, '巢马与宁安在同一座马鞍山东站换乘');

// 用户选定的 6 条国铁/城际（均已延至图缘长途接驳点；宁淮城际因 OSM 无走线形状数据放弃）
const lineBy = (nm) => lines.find(l => l.name === nm);
const stNames = (nm) => { const l = lineBy(nm); assert.ok(l, nm + ' 存在'); const arr = Object.values(net.segments).filter(s => s.line === l.id).flatMap(s => [s.a, s.b]).map(sid => net.stations[sid].name); return arr.filter((x, i) => i === 0 || arr[i - 1] !== x); };
assert.ok(!lineBy('宁淮城际铁路'), '宁淮城际铁路未加入（无走形数据）');
assert.deepEqual(stNames('沪宁城际铁路'), ['南京', '仙林', '宝华山', '镇江·上海接驳（沪宁）'], '沪宁城际 4 站');
assert.deepEqual(stNames('沪宁沿江高速铁路'), ['南京南', '句容', '金坛·上海接驳（沿江）'], '沪宁沿江 3 站');
assert.ok(['江宁', '句容西', '溧水', '宜兴·杭州接驳（宁杭）'].every(n => stNames('宁杭高速铁路').includes(n)) && stNames('宁杭高速铁路').length === 5, '宁杭高铁 5 站');
assert.deepEqual(stNames('宁启铁路'), ['南京', '林场', '六合', '仪征', '扬州·南通接驳（宁启）'], '宁启 5 站（延至图缘）');
assert.deepEqual(stNames('京沪铁路'), ['蚌埠·北京接驳（京沪）', '三界', '张八岭', '沙河集', '滁州北', '担子', '东葛', '永宁镇', '高里', '林场', '南京', '兴卫村', '南京东', '龙潭', '下蜀', '镇江·上海接驳（京沪）'], '京沪铁路 16 站');
assert.ok(['全椒', '黄庵', '合肥·宁合接驳'].every(n => stNames('宁合铁路').includes(n)) && stNames('宁合铁路').length === 4, '宁合 4 站');
for (const nm of ['宁安城际', '巢马城际', '沪宁城际铁路', '沪宁沿江高速铁路', '宁杭高速铁路', '宁启铁路', '宁合铁路', '京沪铁路']) assert.equal(coName(lineBy(nm).coId), '中国铁路上海局集团有限公司', nm + ' 归上铁');

// 9 处对外长途接驳点全部开局即接通
const extIds = ['msnj_ext_ningan', 'msnj_ext_chaoma', 'msnj_ext_huning', 'msnj_ext_yanjiang', 'msnj_ext_ninghang', 'msnj_ext_ningqi', 'msnj_ext_ninghe', 'msnj_ext_jinghu_n', 'msnj_ext_jinghu_e'];
for (const eid of extIds) {
  const f = CM.Fac.byId(eid);
  assert.ok(f && f.ext && f.ext.gate, eid + ' 接驳设施存在');
  const lk = CM.Fac.extLink(f, g);
  assert.ok(lk && lk.st, eid + ' 接驳口开局即接通');
}

// 地铁按现实区分地下/地面/高架（重点校验 2 号线与 1 号线）
const lineStType = (nm) => {
  const l = lineBy(nm);
  const sids = new Set(Object.values(net.segments).filter(s => s.line === l.id).flatMap(s => [s.a, s.b]));
  const map = {};
  for (const sid of sids) map[net.stations[sid].name] = net.stations[sid].type;
  return map;
};
const l2 = lineStType('南京地铁2号线');
assert.equal(l2['新街口'], 'underground', '2号线新街口地下');
assert.equal(l2['油坊桥'], 'surface', '2号线油坊桥地面');
assert.equal(l2['金马路'], 'surface', '2号线金马路地面');
assert.equal(l2['马群'], 'elevated', '2号线马群高架');
assert.equal(l2['经天路'], 'elevated', '2号线经天路高架');
const l2Cnt = { underground: 0, surface: 0, elevated: 0 };
for (const t of Object.values(l2)) l2Cnt[t]++;
assert.deepEqual(l2Cnt, { underground: 21, surface: 2, elevated: 7 }, '2号线 21地下/2地面/7高架');
const l1 = lineStType('南京地铁1号线');
const l1Cnt = { underground: 0, surface: 0, elevated: 0 };
for (const t of Object.values(l1)) l1Cnt[t]++;
assert.deepEqual(l1Cnt, { underground: 21, surface: 0, elevated: 11 }, '1号线 21地下/11高架');
const lS3 = lineStType('南京地铁S3号线');
assert.equal(lS3['高家冲'], 'surface', 'S3高家冲地面');
assert.equal(lS3['马骡圩'], 'elevated', 'S3马骡圩高架');
assert.equal(lS3['景明佳园'], 'underground', 'S3景明佳园地下');
const lNM = lineStType('宁马线');
assert.equal(lNM['铜井'], 'surface', '宁马线铜井地面');
assert.equal(lNM['西善桥'], 'underground', '宁马线西善桥地下');
assert.equal(lNM['太白'], 'elevated', '宁马线太白高架');
// 南京 / 林场：同制式 HSR（沪宁城际/宁启）合并同站；普铁京沪（metro 制式）按引擎规则独立设站并自动建换乘通道
const njStation = Object.values(net.stations).filter(s => s.name === '南京');
const lcStation = Object.values(net.stations).filter(s => s.name === '林场' && Math.abs(s.x - 322) < 3);
assert.equal(njStation.length, 2, '南京站按制式分为 HSR（沪宁城际/宁启）与普铁（京沪）两座同址站');
assert.ok(Math.hypot(njStation[0].x - njStation[1].x, njStation[0].y - njStation[1].y) < 0.6, '两座南京站同址换乘');
assert.equal(lcStation.length, 2, '林场站按制式分为 HSR（宁启）与普铁（京沪）两座同址站');
assert.ok(Math.hypot(lcStation[0].x - lcStation[1].x, lcStation[0].y - lcStation[1].y) < 0.6, '两座林场站同址换乘');
// 宁芜铁路 紫金山—塔桥独立成线，归宁马城际轨道公司
const nw = lineBy('宁芜铁路'); assert.ok(nw, '宁芜铁路独立成线');
assert.equal(coName(nw.coId), '宁马城际轨道公司', '宁芜铁路归宁马城际轨道公司');
const nwNames = stNames('宁芜铁路');
assert.equal(nwNames[0], '紫金山', '宁芜北端紫金山'); assert.equal(nwNames[nwNames.length - 1], '塔桥', '宁芜南端塔桥');
assert.equal(nwNames.length, 16, '宁芜 16 站');
assert.ok(['沧波门', '光华门', '中华门', '马鞍山', '当涂'].every(n => nwNames.includes(n)), '宁芜主要站');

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

// 建成区（按贴路网/卫星图逐格掩膜校准）：统计 street 格
{
  const W2 = g.city.W, H2 = g.city.H, cells = {};
  for (let c = 0; c < W2 * H2; c++) if (g.city.street[c]) { const rg = g.city.regions[g.city.region[c]]; const a = rg && rg.account || 'nj'; cells[a] = (cells[a] || 0) + 1; }
  const km = n => (n || 0) * 0.0625;
  assert.ok(km(cells.cz) > 120 && km(cells.cz) < 200, '滁州 2027 建成区约 150 km²（实测 ' + km(cells.cz).toFixed(0) + '）');
  let jurong = 0; for (let c = 0; c < W2 * H2; c++) if (g.city.street[c]) { const rg = g.city.regions[g.city.region[c]]; if (rg && (rg.id === 'jurong_core' || rg.id === 'jurong_outer')) jurong++; }
  const njKm = km(cells.nj) - km(jurong);
  assert.ok(njKm > 680 && njKm < 850, '南京 2027 建成区约 760 km²（实测 ' + njKm.toFixed(0) + '）');
  assert.ok(km(cells.ms) > 170 && km(cells.ms) < 260, '马鞍山 2027 建成区约 205 km²（源自 ms27 剧本，实测 ' + km(cells.ms).toFixed(0) + ' km²）');
}

// 市界：宁马、宁滁（与宁马同款）都能算出边界
assert.ok(CM.DualCity && CM.DualCity.boundary(g.city, 'nj', 'ms', 'pair').length > 200, '宁马市界线段');
assert.ok(CM.DualCity.boundary(g.city, 'nj', 'cz', 'pair').length > 200, '宁滁市界线段');

console.log('PASS test-msnj2027: 27线/5公司/8国铁/京沪/宁启到南京站/宁芜归宁马/巢马到巢湖东并同站马鞍山东/tram/官方色/竹山路/S9/宁滁10站/滁州可建/三城财政/贴路网建成区/宁滁市界');

// ---------- 2000 剧本：同样三城财政、三对市界、现实尺度建成区（含河西）与改名 ----------
CM.useMap('msnj');
const g0 = CM.Game.create({ mode: 'free', seed: 20000101 });
assert.equal(g0.clock.y, 2000, '2000 开局');
assert.equal(CM.MAPS.msnj.name, '南京-马鞍山-滁州', '2000 地图名含滁州');
assert.equal(CM.MAPS.msnj.title, '南京-马鞍山-滁州 · 2000', '2000 标题');
assert.equal(CM.MAPS.msnj2027.name, '南京-马鞍山-滁州', '2027 地图名含滁州');
assert.deepEqual(Array.from(CM.MultiCity.idsFor ? CM.MultiCity.idsFor(CM.MAPS.msnj) : CM.MultiCity.ids), ['nj', 'ms', 'cz'], '2000 三城账户');
const d0 = CM.MAPS.msnj.data;
assert.ok(d0.multiCity && d0.multiCity.ids.join(',') === 'nj,ms,cz' && d0.multiCity.funds.cz > 0 && d0.multiCity.grants.cz.length >= 4, '2000 滁州独立资金/拨款');
assert.equal(CM.MAPS.msnj.cfg.economy.startFunds, d0.multiCity.funds.nj + d0.multiCity.funds.ms + d0.multiCity.funds.cz, '2000 开局资金 = 三城之和');
for (const id of ['cz_ly', 'cz_nq', 'cz_la', 'cz_qj', 'cz_tc', 'cz_mg']) {
  const rg = g0.city.regions.find(r => r.id === id);
  assert.ok(rg && rg.account === 'cz', '2000 ' + id + ' 归滁州账户');
}
assert.ok(!g0.city.regions.find(r => r.id === 'border_cz'), '2000 无 border_cz 禁建片区');
for (const p of [[180, 142], [190, 160]]) assert.ok(M.checkSite(g0.city, p[0], p[1], 'underground', 'metro').ok, '2000 滁州可建站 ' + p.join(','));
for (const pr of [['nj', 'ms'], ['nj', 'cz'], ['ms', 'cz']]) assert.ok(CM.DualCity.boundary(g0.city, pr[0], pr[1], 'pair').length > 200, '2000 市界 ' + pr.join('-'));
{
  const W0 = g0.city.W, H0 = g0.city.H, cells = {}, hexi = {};
  for (let c = 0; c < W0 * H0; c++) if (g0.city.street[c]) {
    const rg = g0.city.regions[g0.city.region[c]]; const a = (rg && rg.account) || 'nj';
    cells[a] = (cells[a] || 0) + 1;
    if (rg && /^hexi/.test(rg.id)) hexi[rg.id] = (hexi[rg.id] || 0) + 1;
  }
  const km = n => (n || 0) * 0.0625;
  assert.ok(km(cells.cz) > 45 && km(cells.cz) < 85, '2000 滁州建成区约 65 km²（实测 ' + km(cells.cz).toFixed(0) + '）');
  const hexiKm = km((hexi.hexi || 0) + (hexi.hexi_cbd || 0) + (hexi.hexi_n || 0));
  assert.ok(hexiKm > 18, '2000 河西建成区合理（实测 ' + hexiKm.toFixed(0) + ' km²）');
}
