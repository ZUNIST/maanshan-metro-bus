'use strict';
// 验证「和州自治共和国」双剧本（hezhou 1985 / hezhou26 2026）与南北双口径海关系统。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查
for (const f of ['js/customs.js', 'js/data_hezhou.js', 'js/data_hezhou2026.js']) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log('[OK] Syntax check passed (customs, data_hezhou, data_hezhou2026)');

// 2. 构建运行时并加载 maps + traits + customs
const scope = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, WeakMap, WeakSet,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  Date, RegExp, Error, TypeError, RangeError, Symbol, Promise, parseInt, parseFloat, isNaN, isFinite,
  performance: { now: () => Date.now() }, atob, btoa, TextEncoder, TextDecoder,
  setTimeout: () => 0, clearTimeout() {},
  navigator: { userAgent: '' }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: {
    createElement: () => ({ getContext: () => null, style: {}, appendChild() {}, classList: { add() {}, remove() {} } }),
    documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} } },
    head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null,
  },
};
scope.window = scope; scope.self = scope; scope.globalThis = scope;
vm.createContext(scope);

const idxHtml = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...idxHtml.matchAll(/<script\s+src="([^"]+)"[^>]*>\s*<\/script>/g)].map(m => m[1]);
const loadRe = /^js\/(?:util|config|news|legal|community-geography|outer-maps|geo(?:_\w+|-index)?|data_\w+|traits|maps|customs)\.js$/;
for (const s of scripts) {
  if (!loadRe.test(s)) continue;
  if (idxHtml.includes('<script src="' + s + '" type="application/city-metro-geo">')) continue;
  vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), scope, { filename: s });
}

const { CM } = scope;
assert.ok(CM.MAPS.hezhou, 'hezhou map must be registered');
assert.ok(CM.MAPS.hezhou26, 'hezhou26 map must be registered');
assert.ok(CM.GEOS.hz && CM.GEOS.hz.file === 'js/geo_hz.js', 'Hangzhou hz geo must remain untouched');

// 3. 校验两套剧本的 traits / 一市四县 18 镇 / 人口 / 货币 / 初始线网
const expectedTowns = [
  '历阳镇', '西埠镇',
  '乌江镇', '香泉镇', '石杨镇', '善厚镇',
  '姥桥镇', '白桥镇', '功桥镇', '沈巷镇',
  '环峰镇', '昭关镇', '仙踪镇', '清溪镇',
  '林头镇', '铜闸镇', '运漕镇', '陶厂镇',
];
for (const id of ['hezhou', 'hezhou26']) {
  const m = CM.MAPS[id];
  const errs = CM.Traits.validate(m);
  assert.equal(errs.length, 0, `${id} traits invalid: ${errs.join('; ')}`);
  assert.equal(m.cfg.W, 272);
  assert.equal(m.cfg.H, 320);
  assert.equal(m.cfg.money.code, 'HZD');
  assert.equal(m.cfg.money.unit, '和州元');
  const hzRegs = m.data.regions.filter(r => ['hz_ly', 'hz_tm', 'hz_wj', 'hz_xx', 'hz_yx'].includes(r.id));
  assert.equal(hzRegs.length, 5, `${id} should have 5 admin divisions (1 city + 4 counties)`);
  const towns = hzRegs.flatMap(r => r.streets || []);
  for (const t of expectedTowns) assert.ok(towns.includes(t), `${id} missing town ${t}`);
  assert.ok(m.data.regions.some(r => r.id === 'ext_roc' && r.passOnly));
  assert.ok(m.data.regions.some(r => r.id === 'ext_north' && r.passOnly));
  assert.ok(m.data.initialNetwork.lines.length >= (id === 'hezhou' ? 1 : 4));
  // 校验所有站点都在图幅范围内
  for (const ln of m.data.initialNetwork.lines) {
    for (const st of ln.stations) {
      assert.ok(st[1] >= 1 && st[1] <= 271 && st[2] >= 1 && st[2] <= 319, `${id} station out of bounds: ${st[0]} (${st[1]},${st[2]})`);
    }
  }
}

// 4. 校验南北双口径海关 & 粤港澳大湾区兼容性
CM.Companies = { enabled: () => true };
const gHz = {
  data: CM.MAPS.hezhou.data,
  companies: [
    { id: 0, key: 'hz_hmrt', name: '和州自治捷运局' },
    { id: 1, key: 'roc_rail', name: '中华民国铁路局和州支局' },
    { id: 2, key: 'hz_tmport', name: '天门自由港铁道有限公司' },
    { id: 3, key: 'north_rail', name: '北方国铁' },
  ],
};
assert.equal(CM.Customs.extra(gHz, 0, 2), 0, 'hz-hz must be 0 min');
assert.equal(CM.Customs.extra(gHz, 0, 1), 3, 'hz-roc must be 3 min');
assert.equal(CM.Customs.extra(gHz, 0, 3), 10, 'hz-north must be 10 min');
assert.equal(CM.Customs.extra(gHz, 1, 3), 15, 'roc-north must be 15 min');

const gGba = {
  data: CM.MAPS.gba.data,
  companies: [
    { id: 0, key: 'hk_mtr', name: '香港铁路有限公司' },
    { id: 1, key: 'sz_metro', name: '深圳市地铁集团有限公司' },
    { id: 2, key: 'mtr_sz', name: '香港铁路有限公司（深圳）' },
  ],
};
assert.equal(CM.Customs.extra(gGba, 0, 1), 25, 'GBA hk-sz must stay 25 min');
assert.equal(CM.Customs.extra(gGba, 1, 2), 0, 'GBA sz-mtr_sz must stay 0 min');

// 5. 校验货币格式化
CM.CFG = CM.MAPS.hezhou.cfg;
assert.ok(CM.U.fmtMoney(12000).includes('和州元'), 'fmtMoney should display 和州元');

// 6. 防回归：确认 geo_hezhou 非 admin 名称、places 以及双剧本站点/设施无建国后政治地名残留
const geoScope = { window: { CM: {} } };
vm.createContext(geoScope);
vm.runInContext(fs.readFileSync(path.join(APP, 'js/geo_hezhou.js'), 'utf8'), geoScope);
const GH = geoScope.window.CM.GEOS.hezhou;
const adminNameIdx = new Set((GH.admin || []).map(a => a[1]));
const badRe = /红旗|解放|人民|跃进|团结|向阳|红星|红光|五一|五星|村委会|社区|经开区|保税|综保|马鞍山/;
const badGeoNames = GH.names.filter((n, i) => !adminNameIdx.has(i) && badRe.test(n));
const badPlaces = GH.places.filter(p => badRe.test(String(p[0]))).map(p => p[0]);
assert.equal(badGeoNames.length, 0, `Remaining PRC road/geo names: ${badGeoNames.join(', ')}`);
assert.equal(badPlaces.length, 0, `Remaining PRC places: ${badPlaces.slice(0, 10).join(', ')}`);
for (const id of ['hezhou', 'hezhou26']) {
  const m = CM.MAPS[id];
  for (const ln of m.data.initialNetwork.lines) {
    for (const st of ln.stations) assert.ok(!badRe.test(st[0]), `${id} station has PRC name: ${st[0]}`);
  }
  for (const f of m.data.facilities) assert.ok(!badRe.test(f.n), `${id} facility has PRC name: ${f.n}`);
  // 校验纯架空文案，不残留现实线名或生硬术语
  const textBlob = JSON.stringify({
    desc: m.desc, intro: m.intro, stages: m.data.stages, stageLast: m.data.stageLast,
    eras: m.data.eras, events: m.data.events, histTasks: m.data.histTasks,
    briefing: m.data.briefing, dataNote: m.data.dataNote, note: m.data.initialNetwork.note,
  });
  const badLore = /现实宁和|现实马郑|现实巢马|高密盲区|同源 OSM|复用现实/;
  assert.ok(!badLore.test(textBlob), `${id} lore text contains immersion-breaking term: ${(textBlob.match(badLore) || [])[0]}`);
  assert.ok(m.data.centers.length >= 250, `${id} should have dense urban centers, got ${m.data.centers.length}`);
  assert.ok(m.data.centers.some(c => c.pop >= 20000), `${id} centers should use realistic density scale (>=20000)`);
}

console.log('[OK] Hezhou 1985/2026 scenarios, 18 towns, customs dual-tier, GBA compat, HZD currency, antiquified names, and pure alt-history lore passed');
