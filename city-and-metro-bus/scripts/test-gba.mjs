import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const loadFiles = [
  'js/util.js', 'js/config.js', 'js/geo.js', 'js/geo_gba.js', 'js/fleet.js',
  'js/data_gba_lines.js', 'js/data_gba_urban.js', 'js/data_gba.js', 'js/data_gba2027.js', 'js/data_gba2035.js',
  'js/customs.js', 'js/companies.js', 'js/metro.js', 'js/private.js',
];

const ctx = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, RegExp, Date, Error,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  WeakMap, WeakSet, Promise, performance: { now: () => 0 },
  document: { getElementById: () => null, createElement: () => ({ getContext: () => null, style: {}, appendChild: () => {}, setAttribute: () => {} }), querySelectorAll: () => [], addEventListener: () => {}, body: { appendChild: () => {} } },
  addEventListener: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  navigator: { userAgent: 'node' }, location: { search: '', href: 'http://localhost/' }, matchMedia: () => ({ matches: false, addEventListener: () => {} }), setInterval: () => 0, setTimeout: () => 0, clearInterval: () => {}, clearTimeout: () => {},
};
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
ctx.CM = { UI: function () {}, Renderer: function () {}, GEOS: {}, MAP_LIST: [], DATA: {} };
vm.createContext(ctx);
for (const s of loadFiles) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), ctx, { filename: s });
}
const CM = ctx.CM;
const gba = CM.MAP_LIST.find(m => m.id === 'gba');
const gba27 = CM.MAP_LIST.find(m => m.id === 'gba2027');
if (!gba || !gba27) throw Error('gba / gba2027 missing');

const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('PASS:', msg); };

// 1. 图幅、山脉风景区、全可开放行政区与几何越界审计
assert(gba.cfg.W === 432 && gba.cfg.H === 348, 'new BBOX grid 432×348');
assert(!gba.data.defaultRegion.empty && gba.data.defaultRegion.open === 2030, 'defaultRegion is openable (2030, no empty lock)');
const hillsRg = gba.data.regions.find(r => r.id === 'gba_hills');
assert(hillsRg && hillsRg.scenic === true && hillsRg.woodMin > 0, 'gba_hills scenic mountain region configured');
const openableRegs = gba.data.regions.filter(r => !r.scenic);
assert(openableRegs.length === 20 && openableRegs.every(r => !r.empty && r.open >= 2010 && r.open <= 2030), 'all 20 admin regions are openable (2010-2030)');
const geoAdminNames = new Set(CM.GEOS.gba.admin.map(r => CM.GEOS.gba.names[r[1]]));
const missingAdmin = openableRegs.flatMap(r => r.admin || []).filter(n => !geoAdminNames.has(n));
assert(missingAdmin.length === 0, 'all region admin names exist in geo_gba.js (' + missingAdmin.join(',') + ')');
const moParishes = ['花地玛堂区', '花王堂区', '大堂区', '望德堂区', '风顺堂区', '嘉模堂区', '路氹填海区', '圣方济各堂区'];
assert(moParishes.every(nm => geoAdminNames.has(nm)), 'all 8 Macau parishes exist as separate lv6 admins in geo_gba.js');
assert(!geoAdminNames.has('澳门'), 'merged overlapping 澳门 admin entry removed');
assert(!hillsRg.account, 'gba_hills scenic region does not hardcode account:gd');
assert((CM.GEOS.gba.woods.length + CM.GEOS.gba.reserves.length) >= 100, 'geo_gba.js has OSM mountains/woods/reserves (' + CM.GEOS.gba.woods.length + '+' + CM.GEOS.gba.reserves.length + ')');
assert(Array.isArray(gba.data.cityBoundary) && gba.data.cityBoundary.length === 4, 'cityBoundary defines gd/sz/hk/mo borders');
assert(Array.isArray(gba.data.districtLabels) && gba.data.districtLabels.length >= 45, 'districtLabels covers 11 cities + satellites (' + gba.data.districtLabels.length + ')');
// geo_gba.js 顶点越界检查（含 woods & reserves）
{
  const G = CM.GEOS.gba, W = G.w, H = G.h;
  const dec = (s) => {
    const out = []; let i = 0, x = 0, y = 0;
    const get = () => {
      let sh = 0, r = 0, b;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      return (r & 1) ? ~(r >> 1) : (r >> 1);
    };
    while (i < s.length) { x += get(); y += get(); out.push(x / 64, y / 64); }
    return out;
  };
  let oob = 0;
  const chk = (s) => { const f = dec(s); for (let i = 0; i + 1 < f.length; i += 2) if (f[i] < -0.05 || f[i] > W + 0.05 || f[i + 1] < -0.05 || f[i + 1] > H + 0.05) oob++; };
  for (const r of G.water) { if (typeof r[1] === 'number') chk(r[2]); else for (let k = 1; k < r.length; k++) chk(r[k].slice(1)); }
  for (const r of G.roads) chk(r[3]);
  for (const r of G.reserves) for (let k = 1; k < r.length; k++) chk(r[k].slice(1));
  for (const r of G.woods) for (let k = 1; k < r.length; k++) chk(r[k].slice(1));
  for (const r of G.admin) for (let k = 2; k < r.length; k++) chk(r[k].slice(1));
  for (const p of G.places) if (p[1] < 0 || p[1] > W || p[2] < 0 || p[2] > H) oob++;
  assert(oob === 0, 'geo_gba.js zero out-of-bounds vertices (oob=' + oob + ')');
}

// 2. 建成区格数
assert(gba.data.centers.length >= 12000, '2010 urban centers >= 12000 (' + gba.data.centers.length + ')');
assert(gba27.data.centers.length >= 20000, '2027 urban centers >= 20000 (' + gba27.data.centers.length + ')');

// 3. 线网去重、防倒序与命名
const L27 = CM.GBA_LINES_2027;
const names27 = new Set(L27.map(l => l.name));
assert(!names27.has('佛莞城际'), 'duplicate 佛莞城际 removed');
assert(!names27.has('广佛南环城际'), 'duplicate 广佛南环城际 removed');
assert(!names27.has('广九线'), 'duplicate 广九线 removed');
const gzIC = L27.find(l => l.name === '广肇城际');
assert(gzIC && gzIC.stations[0][0] === '肇庆' && gzIC.stations[gzIC.stations.length - 1][0] === '番禺', '广肇城际 continuous 肇庆→番禺');
const gs = L27.find(l => l.name === '广深城际');
assert(gs && gs.stations[0][0] === '广州' && gs.stations[gs.stations.length - 1][0] === '深圳' && !gs.stations.some(s => s[0] === '天河东'), '广深城际 clean 广州→深圳');
const zj = L27.find(l => l.name === '珠机城际');
assert(zj && zj.stations[0][0] === '珠海' && zj.stations[zj.stations.length - 1][0] === '珠海机场', '珠机城际 ordered 珠海→珠海机场');
assert(L27.some(l => l.name === '广州地铁1号线') && L27.some(l => l.name === '深圳地铁1号线'), 'metro names use XX地铁X号线');
assert(L27.filter(l => l.co === 'mtr_sz').map(l => l.name).sort().join(',') === '深圳地铁13号线,深圳地铁4号线', 'MTR(SZ) operates Line 4 & Line 13');
{
  const sz2 = L27.find(l => l.name === '深圳地铁2号线');
  const sz8 = L27.find(l => l.name === '深圳地铁8号线');
  const s2 = new Set((sz2 ? sz2.stations : []).map(x => x[0]));
  const ov = (sz8 ? sz8.stations : []).filter(x => s2.has(x[0])).map(x => x[0]);
  assert(sz2 && sz8 && ov.length <= 1, 'SZ Line 2 & 8 split cleanly (overlap=' + ov.join(',') + ')');
}

// 4. 现实公司名、简称与交叉持股/控股子公司
const cos = gba27.data.initialNetwork.companies;
const mtrSzSpec = cos.find(c => c.key === 'mtr_sz');
assert(mtrSzSpec && mtrSzSpec.name === '香港铁路有限公司（深圳）' && mtrSzSpec.short === '港铁深圳', 'MTR(SZ) renamed to 香港铁路有限公司（深圳）');
assert(mtrSzSpec && mtrSzSpec.holders && mtrSzSpec.holders[0].key === 'hk_mtr' && mtrSzSpec.holders[0].pct === 100, 'HK MTR holds 100% of MTR(SZ)');

const mockG = {
  companies: cos.map((c, i) => ({
    id: i, name: c.name, short: c.short, color: c.color, kind: c.kind,
    fin: { cash: c.cash || 100000, built: 1, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, divRecv: 0, divRecvMonth: 0 },
    equity: { govPct: c.govPct || 0, invested: 0, divTotal: 0, l2Unlocked: false, l1Boost: 0, holders: (c.holders || []).map(h => ({ coId: cos.findIndex(x => x.key === h.key), pct: h.pct })) },
  })),
  coRule: { xfer: 1, pairs: {} },
  net: { lines: {}, stations: {}, segments: {} },
  clock: { y: 2027, m: 1, d: 1 },
  ym: () => 2027 * 12,
  econ: { isFree: () => true },
};
CM.Companies.ensure(mockG);
const hkId = mockG.companies.find(c => c.name === '香港铁路有限公司').id;
const mtrSzId = mockG.companies.find(c => c.name === '香港铁路有限公司（深圳）').id;
assert(CM.Companies.subsOf(mockG, hkId).some(s => s.coId === mtrSzId && s.pct === 100), 'Companies.subsOf returns MTR(SZ)');
assert(CM.Private.autoLineName(mockG, mockG.net, mockG.companies[mtrSzId], 'metro') === '港铁深圳1号线', 'Private.autoLineName uses company short');
assert(CM.Metro.autoLineName(mockG.net, 'metro', mockG) === '广东轨交1号线', 'Metro.autoLineName uses public company short');
const ci = CM.Private.crossInvest(mockG, mockG.companies.find(c => c.short === '深圳地铁').id, mockG.companies.find(c => c.short === '澳门轻轨').id, 10);
assert(ci.ok && ci.pct === 10, 'crossInvest succeeds (+10%)');
const ciBlocked = CM.Private.crossInvest(mockG, hkId, mockG.companies.find(c => c.short === '澳门轻轨').id, 10);
assert(!ciBlocked.ok && /51%/.test(ciBlocked.why), 'crossInvest blocked when player holds <51% of buyer');

assert(gba.cfg.systems.list.join(',') === 'metro,hsr,tram,bus', 'systems merged to metro,hsr,tram,bus');
const hsrSys = ctx.CM.CFG.systems.hsr;
assert(hsrSys && hsrSys.name === '高铁' && hsrSys.grades.length === 2, 'hsr system has 2 grades');
assert(hsrSys.gradeSpeeds.IC.join(',') === '200,250', 'IC grade speeds are 200,250 only');
assert(hsrSys.gradeSpeeds.HSR.join(',') === '300,350', 'HSR grade speeds are 300,350 only');
assert(L27.filter(l => l.grade === 'IC' && l.speed < 200).length === 0, 'all IC lines have speed >= 200');
const hsrModels = (CM.Fleet && CM.Fleet.MODELS || []).filter(m => m.sys === 'hsr');
const icModels = hsrModels.filter(m => m.grades && m.grades.includes('IC'));
const srModels = hsrModels.filter(m => m.grades && m.grades.includes('HSR'));
assert(hsrModels.length >= 12 && icModels.length >= 5 && srModels.length >= 7, '>=12 HSR models incl. early compat (got ' + hsrModels.length + ')');
assert(icModels.some(m => m.from <= 2010 && m.kmh >= 200) && icModels.some(m => m.from <= 2010 && m.kmh >= 250), '2010 start has IC 200 & 250 models');
assert(srModels.some(m => m.from <= 2010 && m.kmh >= 300) && srModels.some(m => m.from <= 2010 && m.kmh >= 350), '2010 start has HSR 300 & 350 models');
assert(L27.filter(l => l.sys === 'intercity').length === 0, 'no legacy intercity sys left in data_gba_lines');
const gsh = L27.find(l => l.name === '广深港高铁');
assert(gsh && gsh.sys === 'hsr' && gsh.grade === 'HSR', '广深港高铁 is sys:hsr grade:HSR');
assert(gsh.stations.find(s => s[0] === '福田')[5] === 'underground' && gsh.stations.find(s => s[0] === '香港西九龙')[5] === 'underground', '广深港 福田/香港西九龙 are underground');
assert(gs.sys === 'hsr' && gs.grade === 'IC' && gs.stations.every(s => s[5] === 'surface'), '广深城际 is IC & all surface');
const allTypes = L27.flatMap(l => l.stations.map(s => s[5]));
assert(allTypes.includes('underground') && allTypes.includes('elevated') && allTypes.includes('surface'), 'all 3 track types present');

// 5. 实际构造 gba2027 City 校验澳门辖区、centerOf 落点与四地人口分布
{
  const cCtx = {
    console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, RegExp, Date, Error,
    Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
    WeakMap, WeakSet, Promise, performance: { now: () => 0 },
  };
  cCtx.window = cCtx; cCtx.self = cCtx; cCtx.globalThis = cCtx;
  cCtx.CM = { UI: function () {}, Renderer: function () {}, GEOS: {}, MAP_LIST: [], DATA: { plans: { cbd: { RES: 0.3, COM: 0.35, IND: 0.05, INST: 0.3 }, res: { RES: 0.65, COM: 0.15, IND: 0.1, INST: 0.1 } } } };
  vm.createContext(cCtx);
  for (const s of ['js/util.js', 'js/config.js', 'js/geo.js', 'js/geo_gba.js', 'js/data_gba_lines.js', 'js/data_gba_urban.js', 'js/data_gba.js', 'js/data_gba2027.js', 'js/data_gba2035.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), cCtx, { filename: s });
  }
  const mp27 = cCtx.CM.MAP_LIST.find(m => m.id === 'gba2027');
  Object.assign(cCtx.CM.CFG, mp27.cfg);
  Object.assign(cCtx.CM.DATA, mp27.data);
  cCtx.CM.GEO = mp27.geo;
  for (const s of ['js/city.js', 'js/guangfo.js', 'js/multicity.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), cCtx, { filename: s });
  }
  const city = new cCtx.CM.City();
  city.generate(2027);
  const moK = city.regions.findIndex(r => r.id === 'gba_mo');
  let moLand = 0;
  for (let i = 0; i < city.N; i++) if (city.region[i] === moK && city.landFrac[i] >= 0.5) moLand++;
  assert(moLand >= 80, 'gba_mo land cells >= 80 (' + moLand + ')');
  const moCen = cCtx.CM.Guangfo.centerOf({ city }, 'mo');
  assert(moCen && cCtx.CM.Guangfo.cityAt(city, moCen.x, moCen.y) === 'mo', 'centerOf(mo) lands inside mo (' + (moCen ? moCen.x.toFixed(1) + ',' + moCen.y.toFixed(1) : 'null') + ')');
  const pb = cCtx.CM.Guangfo.popByCity({ city });
  const sum = Object.values(pb.by).reduce((a, b) => a + b, 0);
  const tot = city.totals().pop;
  assert(Math.abs(sum - tot) < 1 && Object.values(pb.by).every(v => v > 0), 'popByCity sums to total pop with all 4 cities > 0');
  const moPopScaled = pb.by.mo * 42e6 / pb.total;
  assert(moPopScaled >= 250000, 'Macau scaled population >= 250k (' + Math.round(moPopScaled) + ')');
}

// ===== 新增：地铁缺线补齐、APM 制式、跨关区海关、2035 规划落地与桥梁 =====
{
  const gz4 = L27.find(l => l.name === '广州地铁4号线'), gz13 = L27.find(l => l.name === '广州地铁13号线');
  const gz12 = L27.find(l => l.name === '广州地铁12号线'), gz18 = L27.find(l => l.name === '广州地铁18号线');
  assert(gz4 && gz4.co === 'gz_metro' && gz4.stations.length === 23 && gz4.stations[0][0] === '南沙客运港', '广州地铁4号线补齐 23 站');
  assert(gz13 && gz13.co === 'gz_metro' && gz13.stations.length === 15, '广州地铁13号线补齐 15 站');
  assert(gz12 && gz12.stations.length === 26 && gz12.stations[0][0] === '浔峰岗' && gz12.stations[gz12.stations.length - 1][0] === '大学城南', '广州地铁12号线补齐中段 26 站');
  assert(gz18 && gz18.stations.length === 8 && gz18.stations[7][0] === '万顷沙', '广州地铁18号线完整 8 站（含横沥/万顷沙）');
  const sz6b = L27.find(l => l.name === '深圳地铁6号线支线');
  assert(sz6b && sz6b.co === 'sz_metro' && sz6b.stations.length >= 6, '深圳地铁6号线支线独立成线');
  const ael = L27.find(l => l.name === '港铁机场快线');
  assert(ael && ael.stations.length === 5 && ael.stations[0][0] === '博览馆' && ael.stations[4][0] === '香港', '港铁机场快线补齐 5 站（博览馆-机场-青衣-九龙-香港）');
  const tcl = L27.find(l => l.name === '港铁东涌线');
  const aelHk = ael.stations[4], tclHk = tcl.stations[tcl.stations.length - 1];
  assert(Math.hypot(aelHk[1] - tclHk[1], aelHk[2] - tclHk[2]) < 0.3, '港铁机场快线香港站与东涌线香港站同址换乘（不再断头）');
  const apm = L27.find(l => l.name === '广州APM线');
  assert(apm && apm.sys === 'tram', '广州APM线改为有轨电车制式（sys=tram）');
  const gdIC = L27.filter(l => l.co === 'gd_ic').map(l => l.name).sort();
  assert(gdIC.join(',') === ['广佛东环（新白广段）', '广佛环线', '广肇城际', '广惠城际', '广清城际', '穗深城际', '琶莲城际'].sort().join(','), '广东城际 5 线（含拆分后的广佛东环新白广段与琶莲）');
  const cr2027 = L27.filter(l => l.co === 'cr_gz').map(l => l.name);
  for (const nm of ['广深城际', '京广高铁', '广珠城际', '广深港高铁', '杭深铁路', '南广铁路', '贵广高铁', '广肇城际', '广惠城际', '深湛铁路', '穗深城际', '珠机城际', '广佛环线', '广清城际', '赣深高铁', '甬广高铁', '广湛高铁']) {
    if (nm === '广肇城际' || nm === '广惠城际' || nm === '穗深城际' || nm === '广佛环线' || nm === '广清城际') continue;
    assert(cr2027.includes(nm), '广铁运营线路已落地：' + nm);
  }
  const g35 = CM.MAP_LIST.find(m => m.id === 'gba2035');
  assert(g35 && g35.data.initialNetwork.lines === CM.GBA_LINES_2035, 'gba2035 登记并载入 GBA_LINES_2035');
  const L35 = CM.GBA_LINES_2035;
  assert(L35.length === 116, '2035 全网 116 条线（' + L35.length + '，含拆分新白广段）');
  const n35 = new Set(L35.map(l => l.name));
  for (const nm of ['深惠城际', '深大城际', '南中城际', '芳白城际', '广花城际', '佛穗莞城际', '深汕高铁', '深南高铁', '珠肇高铁', '广河高铁', '广深第二高铁', '广珠澳高铁']) assert(n35.has(nm), '2035 规划落地：' + nm);
  // 跨境换乘档位与海关
  const c27 = gba27.data.initialNetwork.coTier;
  const tier = (a, b) => { const p = c27.find(x => (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a)); return p ? p[2] : null; };
  // 注意：初始网络 companies 的 key 顺序与 coTier 中为 key 名；这里以 key 检查
  assert(tier('sz_metro', 'mtr_sz') === 0, '港铁（深圳）与深铁 tier 0 完全无障碍换乘');
  assert(tier('mtr_sz', 'hk_mtr') === 2 && tier('sz_metro', 'hk_mtr') === 2, '港铁（深圳）/深铁 ↔ 香港港铁保持过关障碍（tier 2）');
  const gCustoms = { companies: [{ id: 0, name: '深圳地铁集团有限公司' }, { id: 1, name: '香港铁路有限公司（深圳）' }, { id: 2, name: '香港铁路有限公司' }, { id: 3, name: '澳门轻轨股份有限公司' }, { id: 4, name: '中国铁路广州局集团有限公司' }], data: gba.data, coRule: { xfer: 1, pairs: {} } };
  assert(CM.Customs.extra(gCustoms, 0, 1) === 0, '深铁 ↔ 港铁（深圳）不另加通关时间');
  assert(CM.Customs.extra(gCustoms, 0, 2) > 0 && CM.Customs.extra(gCustoms, 1, 2) > 0, '香港 ↔ 深圳/港铁深圳 换乘附加口岸通关时间');
  assert(CM.Customs.extra(gCustoms, 3, 4) > 0 && CM.Customs.extra(gCustoms, 2, 4) > 0, '澳门/香港 ↔ 广东国铁 换乘附加口岸通关时间');
  assert(CM.Customs.gates(gba.data, 2027).length >= 5, '海关口岸清单已配置（罗湖/福田/深圳湾/港珠澳大桥/拱北/横琴/青茂）');
  // 港珠澳大桥桥梁与隧道标记
  const G = CM.GEOS.gba;
  const hz = G.roads.filter(r => /港珠澳/.test(G.names[r[0]] || ''));
  assert(hz.some(r => r[2] & 1) && hz.filter(r => r[2] & 1).length >= 40, '港珠澳大桥桥梁（含 viaduct 引桥）已打桥标：' + hz.filter(r => r[2] & 1).length + ' 段');
  assert(hz.some(r => r[2] & 2), '港珠澳大桥海底隧道已打隧道标');
}

// ===== 2027 国铁线路走线与站点重校（v5.76 hotfix）=====
{
  const bendsOf = (l) => l.stations.slice(1).map(s => (s[6] || []).length);
  const sz = L27.find(l => l.name === '深湛铁路');
  assert(sz && sz.stations.map(s => s[0]).join('→') === '江门→双水镇→台山→开平南', '深湛铁路站序：江门→双水镇→台山→开平南（移除假占位站）');
  assert(bendsOf(sz).every(n => n > 0), '深湛铁路各区段沿真实轨道走廊有折点');
  const jmBranch = L27.find(l => l.name === '广珠城际江门支线');
  assert(jmBranch && jmBranch.stations.map(s => s[0]).join('→') === '江门→江门东→江海→古镇→小榄', '广珠城际江门支线接入江门，深湛铁路两端均非孤岛断头');
  const gzIntercity = L27.find(l => l.name === '广珠城际');
  assert(Math.hypot(jmBranch.stations[4][1] - gzIntercity.stations.find(s => s[0] === '小榄')[1], jmBranch.stations[4][2] - gzIntercity.stations.find(s => s[0] === '小榄')[2]) < 0.3, '江门支线小榄站与广珠城际同址换乘');
  const hzs = L27.find(l => l.name === '杭深铁路');
  assert(hzs && hzs.stations.map(s => s[0]).join('→') === '深圳北→深圳坪山→惠阳', '杭深铁路站序：深圳北→深圳坪山→惠阳（不含广汕惠州南）');
  assert(bendsOf(hzs).every(n => n > 0), '杭深铁路沿真实轨道走廊有折点');
  const zj2 = L27.find(l => l.name === '珠机城际');
  assert(zj2 && zj2.stations.map(s => s[0]).join('→') === '珠海→湾仔北→湾仔→十字门→横琴北→横琴→珠海长隆→井湾→三灶东→珠海机场', '珠机城际 10 站含横琴北');
  assert(bendsOf(zj2).every(n => n > 0), '珠机城际各区段沿真实轨道走廊有折点');
  const gz = L27.find(l => l.name === '广湛高铁');
  assert(gz && gz.stations.map(s => s[0]).join('→') === '广州白云→佛山→佛肇', '广湛高铁站序：广州白云→佛山→佛肇');
  const gzB = gz.stations[1][6] || [];
  assert(gzB.some(p => Math.hypot(p[0] - 171.2, p[1] - 90.9) < 1.2), '广湛高铁广州白云—佛山经广州站接入正线');
  assert(gz.stations[1][6].length > 4 && gz.stations[2][6].length > 4, '广湛高铁沿真实轨道走廊有折点');
  const ng = L27.find(l => l.name === '南广铁路'), gg = L27.find(l => l.name === '贵广高铁');
  assert(ng && ng.stations.map(s => s[0]).join('→') === '广州南→佛山西→三水南→肇庆东', '南广铁路站序正确');
  assert(gg && gg.stations.map(s => s[0]).join('→') === '广州南→佛山西→三水南→肇庆东', '贵广高铁站序正确');
  assert(bendsOf(ng).every(n => n > 0) && bendsOf(gg).every(n => n > 0), '南广/贵广高铁沿真实轨道走廊有折点');
  assert(JSON.stringify(ng.stations[1][6]) !== JSON.stringify(gg.stations[1][6]), '南广与贵广走线不重合');
  const gs2 = L27.find(l => l.name === '赣深高铁');
  assert(gs2 && gs2.stations.map(s => s[0]).join('→') === '深圳北→光明城→东莞南→仲恺→惠州北', '赣深高铁站序：深圳北→光明城→东莞南→仲恺→惠州北');
  assert(bendsOf(gs2).every(n => n > 0), '赣深高铁各区段沿真实轨道走廊有折点');
  // 精致视觉分档：高铁（细外框+白实芯）、城际（白虚线芯）、地铁（纯色薄线）
  const savedSys = CM.CFG.systems;
  CM.CFG.systems = Object.assign({}, savedSys, gba.cfg.systems, { list: gba.cfg.systems.list.slice(), def: gba.cfg.systems.def });
  const mlook = CM.Metro.sysLook({ sys: 'metro', grade: 'M1' });
  const iclook = CM.Metro.sysLook({ sys: 'hsr', grade: 'IC' });
  const hlook = CM.Metro.sysLook({ sys: 'hsr', grade: 'HSR' });
  CM.CFG.systems = savedSys;
  assert(mlook && mlook.kind === 'thin' && Math.abs(mlook.k - 0.72) < 1e-6, '地铁制式线型为 thin，线宽 0.72');
  assert(iclook && iclook.kind === 'ic' && Math.abs(iclook.k - 0.78) < 1e-6, '城际制式线型为 ic（白虚线中线），线宽 0.78');
  assert(hlook && hlook.kind === 'hsr' && Math.abs(hlook.k - 0.84) < 1e-6, '高铁制式线型为 hsr（细外框+白实芯），线宽 0.84');
}

// ===== 2035 全规划（地铁/中运量/延伸）与边界 =====
{
  assert(L27.length === 82, '2027 既有全网 82 条（含拆分新白广段）');
  const trams27 = L27.filter(l => l.sys === 'tram').map(l => l.name);
  for (const nm of ['海珠有轨电车1号线', '黄埔有轨电车1号线', '黄埔有轨电车2号线', '南海有轨电车1号线', '深圳有轨电车（清湖—新澜）', '坪山云巴1号线', '广州APM线']) assert(trams27.includes(nm), '2027 中运量：' + nm);
  const L35m = CM.GBA_LINES_2035;
  for (const nm of ['深圳地铁15号线', '深圳地铁17号线', '深圳地铁18号线', '深圳地铁19号线', '深圳地铁22号线', '深圳地铁25号线', '深圳地铁27号线', '深圳地铁29号线', '深圳地铁32号线', '广州地铁8号线北延段', '广州地铁24号线', '广州地铁19号线', '广州地铁26号线', '佛山地铁4号线', '佛山地铁11号线', '东莞地铁3号线', '中山轨道交通1号线', '港铁北环线', '港铁北环线支线', '澳门轻轨东线', '南海有轨电车2号线']) assert(L35m.some(l => l.name === nm), '2035 规划落地：' + nm);
  const n35 = (nm) => L35m.find(l => l.name === nm).stations.map(s => s[0]);
  assert(n35('深圳地铁15号线').length === 21 && n35('深圳地铁22号线').length === 21, '深圳 15/22 号线站数正确');
  assert(n35('港铁北环线').join('→') === '锦上路→凹头→牛潭尾→新田→古洞', '港铁北环线主线站点正确');
  assert(n35('港铁北环线支线').join('→') === '新田→洲头→河套→皇岗口岸', '港铁北环线支线站点正确');
  assert(n35('广州地铁12号线').length === 26 && n35('广州地铁12号线').includes('建设六马路'), '广州 12 号线补齐中段 26 站');
  assert(n35('深圳地铁20号线').length === 16 && n35('深圳地铁20号线')[0] === '会展城' && n35('深圳地铁20号线')[15] === '白石洲', '深圳 20 号线延伸至白石洲');
  assert(n35('深圳地铁10号线').length === 28 && n35('深圳地铁10号线')[0] === '金琥道' && n35('深圳地铁10号线')[27] === '龙城西', '深圳 10 号线南延/东延');
  assert(n35('东莞地铁2号线').length === 24 && n35('东莞地铁2号线')[23] === '交椅湾', '东莞 2 号线三期至交椅湾');
  const eal = n35('港铁东铁线'); assert(eal.includes('古洞') && eal.indexOf('古洞') === eal.indexOf('落马洲') + 1, '东铁线增设古洞站');
  const tcl = n35('港铁东涌线'); assert(tcl.length === 11 && tcl.includes('东涌西') && tcl.includes('东涌东') && tcl.includes('小蚝湾'), '东涌线延线站点');
  const tml = n35('港铁屯马线'); assert(tml.includes('洪水桥') && tml.length === 28, '屯马线增设洪水桥站');
  assert(n35('黄埔有轨电车2号线').length === 20, '黄埔有轨电车 2 号线延伸至南岗 20 站');
  // 新线路不得有越界坐标、自相交、>115° 尖刺折点、同名换乘偏差 >750m 或深圳线路越界香港
  let oob = 0; for (const l of L35m) for (const s of l.stations) if (!(s[1] >= 0 && s[2] >= 0 && s[1] <= 432 && s[2] <= 348)) oob++;
  assert(oob === 0, '2035 全线网站点坐标均在图幅内');
  const ss2035 = L35m.find(l => l.name === '深汕高铁');
  assert(ss2035 && ss2035.stations.map(s => s[0]).join('→') === '西丽→罗湖北→深圳坪山→惠阳', '深汕高铁按南线走向：西丽→罗湖北→深圳坪山→惠阳');
  const gs2_35 = L35m.find(l => l.name === '广深第二高铁');
  assert(gs2_35 && gs2_35.stations.map(s => s[0]).join('→') === '广州白云→黄埔→东莞中心→深圳机场东→西丽', '广深第二高铁经东莞中心');
  const sd_35 = L35m.find(l => l.name === '深大城际');
  assert(sd_35 && sd_35.stations[sd_35.stations.length - 1][0] === '聚龙', '深大城际止于深圳聚龙');
  const ang3 = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    return (lu < 1e-4 || lv < 1e-4) ? 0 : Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180 / Math.PI;
  };
  const segX = (a, b, c, d) => {
    const ccw = (p1, p2, p3) => (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);
    return (ccw(a, c, d) !== ccw(b, c, d)) && (ccw(a, b, c) !== ccw(a, b, d));
  };
  const map27 = new Map(L27.map(l => [l.name, l]));
  let selfX35 = 0, sharp35 = 0;
  for (const l of L35m) {
    const o = map27.get(l.name);
    if (o && o.stations.length === l.stations.length) continue;
    const pts = [];
    for (let i = 0; i < l.stations.length; i++) {
      const s = l.stations[i];
      if (i > 0) for (const b of (s[6] || [])) pts.push([b[0], b[1]]);
      pts.push([s[1], s[2]]);
    }
    for (let i = 2; i < pts.length; i++) if (ang3(pts[i - 2], pts[i - 1], pts[i]) > 115) sharp35++;
    for (let i = 0; i + 1 < pts.length; i++) for (let j = i + 2; j + 1 < pts.length; j++) if (segX(pts[i], pts[i + 1], pts[j], pts[j + 1])) selfX35++;
  }
  assert(selfX35 === 0, '2035 新增与延线 0 自相交');
  assert(sharp35 === 0, '2035 新增与延线 0 尖刺折点 (>115°)');
  const byNm = new Map();
  for (const l of L35m) for (const s of l.stations) {
    if (!byNm.has(s[0])) byNm.set(s[0], []);
    byNm.get(s[0]).push({ x: s[1], y: s[2], isNew: !map27.has(l.name) });
  }
  let mis35 = 0;
  for (const [, arr] of byNm) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
    const d = Math.hypot(arr[i].x - arr[j].x, arr[i].y - arr[j].y);
    if (d > 1.5 && d < 60 && (arr[i].isNew || arr[j].isNew)) mis35++;
  }
  assert(mis35 === 0, '2035 同名换乘站坐标偏差 <= 750m');
}

console.log('TEST-GBA DONE');
