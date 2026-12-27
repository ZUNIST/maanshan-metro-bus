import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const ROOT = path.resolve('C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/city-and-metro-bus');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const loadFiles = [
  'js/util.js', 'js/config.js', 'js/geo.js', 'js/geo_gba.js', 'js/fleet.js',
  'js/data_gba_lines.js', 'js/data_gba_urban.js', 'js/data_gba.js', 'js/data_gba2027.js',
  'js/companies.js', 'js/metro.js', 'js/private.js',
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
const gs = L27.find(l => l.name === '广深线');
assert(gs && gs.stations[0][0] === '广州' && gs.stations[gs.stations.length - 1][0] === '深圳' && !gs.stations.some(s => s[0] === '天河东'), '广深线 clean 广州→深圳');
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

assert(gba.cfg.systems.list.join(',') === 'metro,hsr,tram,bus', 'systems merged to metro,hsr,tram,bus');
const hsrSys = ctx.CM.CFG.systems.hsr;
assert(hsrSys && hsrSys.name === '高铁' && hsrSys.grades.length === 2, 'hsr system has 2 grades');
assert(hsrSys.gradeSpeeds.IC.join(',') === '200,250', 'IC grade speeds are 200,250 only');
assert(hsrSys.gradeSpeeds.HSR.join(',') === '300,350', 'HSR grade speeds are 300,350 only');
assert(L27.filter(l => l.grade === 'IC' && l.speed < 200).length === 0, 'all IC lines have speed >= 200');
const hsrModels = (CM.Fleet && CM.Fleet.MODELS || []).filter(m => m.sys === 'hsr');
const icModels = hsrModels.filter(m => m.grades && m.grades.includes('IC'));
const srModels = hsrModels.filter(m => m.grades && m.grades.includes('HSR'));
assert(hsrModels.length === 10 && icModels.length === 4 && srModels.length === 6, '10 realistic HSR models (4 IC + 6 HSR, got ' + hsrModels.length + ')');
assert(icModels.some(m => m.from <= 2010 && m.kmh >= 200) && icModels.some(m => m.from <= 2010 && m.kmh >= 250), '2010 start has IC 200 & 250 models');
assert(srModels.some(m => m.from <= 2010 && m.kmh >= 300) && srModels.some(m => m.from <= 2010 && m.kmh >= 350), '2010 start has HSR 300 & 350 models');
assert(L27.filter(l => l.sys === 'intercity').length === 0, 'no legacy intercity sys left in data_gba_lines');
const gsh = L27.find(l => l.name === '广深港高铁');
assert(gsh && gsh.sys === 'hsr' && gsh.grade === 'HSR', '广深港高铁 is sys:hsr grade:HSR');
assert(gsh.stations.find(s => s[0] === '福田')[5] === 'underground' && gsh.stations.find(s => s[0] === '香港西九龙')[5] === 'underground', '广深港 福田/香港西九龙 are underground');
assert(gs.sys === 'hsr' && gs.grade === 'IC' && gs.stations.every(s => s[5] === 'surface'), '广深线 is IC & all surface');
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
  for (const s of ['js/util.js', 'js/config.js', 'js/geo.js', 'js/geo_gba.js', 'js/data_gba_lines.js', 'js/data_gba_urban.js', 'js/data_gba.js', 'js/data_gba2027.js']) {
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
console.log('TEST-GBA DONE');
