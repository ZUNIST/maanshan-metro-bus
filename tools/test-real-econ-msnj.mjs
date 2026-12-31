'use strict';
// 校验宁马滁、南京、马鞍山、和县、滁州全部 14 个剧本的真实经济、人口、分段通胀与跨年份一致性。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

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

// 按 index.html 顺序加载全部地图登记脚本（跳过按需加载的大体积 geo 文件）
const idxHtml = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...idxHtml.matchAll(/<script\s+src="([^"]+)"[^>]*>\s*<\/script>/g)].map(m => m[1]);
const loadRe = /^js\/(?:util|config|news|legal|community-geography|outer-maps|geo(?:_\w+|-index)?|data_\w+|traits|maps|economy|macro)\.js$/;
for (const s of scripts) {
  if (!loadRe.test(s)) continue;
  if (idxHtml.includes('<script src="' + s + '" type="application/city-metro-geo">')) continue;
  vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), scope, { filename: s });
}

const { CM } = scope;
const U = CM.U;
assert(CM.REAL_CN, 'CM.REAL_CN 未挂载');

// 1. 校验中国真实 CPI 序列（2021–2025）
const cnInfl = CM.Macro.SERIES.cn.infl;
const inflMap = new Map(cnInfl);
assert.equal(inflMap.get(2021), 0.009, '2021 CPI 应为 0.009');
assert.equal(inflMap.get(2022), 0.020, '2022 CPI 应为 0.020');
assert.equal(inflMap.get(2023), 0.002, '2023 CPI 应为 0.002');
assert.equal(inflMap.get(2024), 0.002, '2024 CPI 应为 0.002');
assert.equal(inflMap.get(2025), 0.001, '2025 CPI 应为 0.001');
console.log('[OK] Macro.SERIES.cn.infl 2021–2025 真实 CPI 校验通过');

// 2. 校验 14 个目标剧本
const targets = ['nj', 'njall', 'ms', 'ms27', 'ms30', 'mshx', 'hx', 'hx27', 'cz', 'cz27', 'czc', 'czc27', 'msnj', 'msnj2027'];
for (const id of targets) {
  const m = CM.MAPS[id];
  assert(m, `缺少地图: ${id}`);
  const c = m.cfg;
  const y0 = c.START.y;
  assert.equal(c.econBase, y0, `${id}: econBase (${c.econBase}) !== START.y (${y0})`);
  assert.equal(U.priceIndex(y0, c.cost.inflation, c.econBase), 1, `${id}: 开局 costIndex 应为 1`);
  assert.equal(U.priceIndex(y0, c.ops.inflation, c.econBase), 1, `${id}: 开局 opsIndex 应为 1`);
  assert(c.cost.demolishFactor && c.cost.demolishFactor.station, `${id}: cost.demolishFactor 缺失`);
  assert(c.cost.railCrossKm && c.cost.stationFoot, `${id}: cost 结构字段缺失`);
  assert(Array.isArray(c.cost.inflation), `${id}: cost.inflation 应为分段数组`);
  assert(Array.isArray(c.ops.inflation), `${id}: ops.inflation 应为分段数组`);
  assert(c.economy.bonds && c.economy.bonds.local && Array.isArray(c.economy.bonds.local.rate), `${id}: 应配置真实地方债利率`);
  assert.equal(c.macro.longRun.infl, 0.016, `${id}: longRun.infl 应为 0.016`);
  console.log(`  [OK] ${id} (${y0}): pop0=${(U.interp(c.growth.popCurve, y0) / 1e4).toFixed(0)}万, gdp0=${(c.macro.gdp0 / 1e4).toFixed(0)}亿, ug=${c.cost.trackPerKm.underground}, el=${c.cost.trackPerKm.elevated}, stM=${c.cost.station.underground.M}, carKm=${c.ops.carKmCost}, grant0=${U.interp(c.economy.grantBase, y0)}`);
}

// 3. 校验跨年份一致性（2000 剧本通胀到目标年 vs 目标年剧本开局）
const pairs = [
  ['ms', 'ms27', 2027],
  ['ms', 'ms30', 2030],
  ['cz', 'cz27', 2027],
  ['czc', 'czc27', 2027],
  ['hx', 'hx27', 2030],
  ['msnj', 'msnj2027', 2027],
];
for (const [idA, idB, y] of pairs) {
  const A = CM.MAPS[idA].cfg, B = CM.MAPS[idB].cfg;
  const ci = U.priceIndex(y, A.cost.inflation, A.econBase);
  const oi = U.priceIndex(y, A.ops.inflation, A.econBase);
  const ugA = A.cost.trackPerKm.underground * ci;
  const ugB = B.cost.trackPerKm.underground;
  const stA = A.cost.station.underground.M * ci;
  const stB = B.cost.station.underground.M;
  const ckA = A.ops.carKmCost * oi;
  const ckB = B.ops.carKmCost;
  assert(Math.abs(ugA - ugB) / ugB < 0.02, `${idA}→${idB}(${y}) underground 偏差过大: ${ugA.toFixed(0)} vs ${ugB}`);
  assert(Math.abs(stA - stB) / stB < 0.02, `${idA}→${idB}(${y}) station.M 偏差过大: ${stA.toFixed(0)} vs ${stB}`);
  assert(Math.abs(ckA - ckB) / ckB < 0.02, `${idA}→${idB}(${y}) carKmCost 偏差过大: ${ckA.toFixed(5)} vs ${ckB}`);
}
console.log('[OK] 6 组跨年份造价/运维连续性校验全部 < 2%');

// 4. 校验 msnj2027 关键真实量级
const m27 = CM.MAPS.msnj2027;
assert.equal(m27.cfg.macro.gdp0, 275000000, 'msnj2027 gdp0 应为 275000000（27,500 亿元）');
const gRatio = m27.data.multiCity.grants.nj[0][1] / m27.data.multiCity.grants.ms[0][1];
assert(gRatio >= 6.5 && gRatio <= 7.5, `msnj2027 宁马拨款比异常: ${gRatio.toFixed(2)}`);
assert(m27.cfg.cost.trackPerKm.underground >= 40000 && m27.cfg.cost.trackPerKm.underground <= 44000, 'msnj2027 地下每公里单价不在真实区间');
console.log(`[OK] msnj2027 关键量级校验通过 (gdp0=27500亿, nj/ms拨款比=${gRatio.toFixed(2)}, ug=${m27.cfg.cost.trackPerKm.underground})`);

// 5. 校验非目标地图 gz 未受影响
const gz = CM.MAPS.gz;
assert.equal(gz.cfg.econBase, 1990, 'gz econBase 不应被修改');
assert.equal(gz.cfg.cost.inflation, 0.035, 'gz cost.inflation 不应被修改');
console.log('[OK] 非目标地图 gz 隔离校验通过');

console.log('ALL REAL ECON MSNJ CHECKS PASSED!');
