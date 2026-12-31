'use strict';
// 测试「历史基线 + 玩家建设与财政博弈修正」双层动态 GDP 引擎。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查
const checkFiles = ['js/macro.js', 'js/fiscal.js', 'js/pages.js', 'js/capital-ui.js'];
for (const f of checkFiles) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`[OK] Syntax check passed (${checkFiles.length} files)`);

// 2. 构建完整运行时环境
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
const loadRe = /^js\/(?:util|config|news|legal|community-geography|outer-maps|geo(?:_\w+|-index)?|data_\w+|traits|maps|economy|capital|fiscal|macro)\.js$/;
for (const s of scripts) {
  if (!loadRe.test(s)) continue;
  if (s !== 'js/geo_msnj.js' && idxHtml.includes('<script src="' + s + '" type="application/city-metro-geo">')) continue;
  vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), scope, { filename: s });
}

const { CM } = scope;
CM.useMap('msnj2027');

function makeGame(daily, opts = {}) {
  const y0 = 2027;
  const econ = new CM.Economy('challenge', { y: y0, m: 1, d: 1 });
  econ.funds = 500000;
  econ.sat = opts.sat != null ? opts.sat : 60;
  econ.overdue = opts.overdue || 0;
  econ.overdueMonths = opts.overdueMonths || 0;
  const net = { stations: opts.stations || {}, lines: opts.lines || {}, segments: {} };
  const g = {
    mapId: 'msnj2027',
    seed: 12345,
    clock: { y: y0, m: 1, d: 1 },
    econ,
    net,
    fiscal: { rnpProjects: opts.rnpProjects || [] },
    city: { totals: () => ({ pop: 14220000, jobs: 8000000 }) },
    model: { dailyWk: Object.assign({ ready: true, trips: 1000000 }, daily) },
  };
  CM.game = g;
  CM.Macro.create(g);
  return g;
}

// 3. 验证开局零跳变
const baseDaily = { coverage: 0.25, metroShare: 0.14, commute: 36, cong: 1.25 };
const g0 = makeGame(baseDaily, { sat: 60 });
const mv0 = CM.Macro.view(g0);
assert(Math.abs(mv0.te.now - 1) < 1e-9, `开局 te.now 应精确为 1，实际 ${mv0.te.now}`);
assert(Math.abs(mv0.te.playerIdx - 1) < 1e-9, `开局 playerIdx 应精确为 1，实际 ${mv0.te.playerIdx}`);
assert(Math.abs(mv0.fc.nom - 275000000) / 275000000 < 0.03, `开局预测 GDP 应贴合 27500 亿，实际 ${(mv0.fc.nom / 1e4).toFixed(0)}亿`);
console.log(`[OK] 开局零跳变校验通过 (te.now=${mv0.te.now.toFixed(4)}, fc.nom=${(mv0.fc.nom / 1e4).toFixed(0)}亿)`);

// 4. 正向博弈场景：连续结算 5 年
const gPos = makeGame(baseDaily, { sat: 60 });
// 注入高水平建设表现：高覆盖、高分担、通勤缩短、治堵、大量 TOD 与 R+P、枢纽接入、高满意度稳健财政
gPos.model.dailyWk = { ready: true, trips: 2000000, coverage: 0.62, metroShare: 0.46, commute: 25, cong: 1.02 };
gPos.econ.sat = 85;
for (let i = 0; i < 40; i++) gPos.net.stations['s' + i] = { id: 's' + i, x: 350, y: 260, tod: 3 };
for (let i = 0; i < 8; i++) gPos.fiscal.rnpProjects.push({ id: 'RNP' + i });
// 把开局设施覆盖到
const facs = CM.DATA.facilities || [];
facs.slice(0, 12).forEach((f, i) => {
  if (f && Array.isArray(f.at)) gPos.net.stations['hf' + i] = { id: 'hf' + i, x: f.at[0], y: f.at[1], tod: 1 };
});
for (let y = 2027; y <= 2031; y++) {
  gPos.clock.y = y;
  for (let m = 1; m <= 12; m++) { gPos.clock.m = m; CM.Macro.sample(gPos); }
  gPos.clock.y = y + 1; gPos.clock.m = 1;
  CM.Macro.month(gPos, y + 1, 1);
}
const mvPos = CM.Macro.view(gPos);
const mfPos = CM.Fiscal.macroFactors(gPos);
const cfPos = CM.Macro.cityFactors(gPos);
assert(mvPos.te.eff > 1.08, `正向 te.eff 应 > 1.08，实际 ${mvPos.te.eff.toFixed(4)}`);
assert(mvPos.te.playCum > 1.05, `正向 playCum 应 > 1.05，实际 ${mvPos.te.playCum.toFixed(4)}`);
assert(mvPos.te.playerIdx > 1.15, `正向 playerIdx 应 > 1.15，实际 ${mvPos.te.playerIdx.toFixed(4)}`);
assert(mvPos.fc.gdpDeltaNom > 0, '正向 gdpDeltaNom 应 > 0');
assert(mfPos.teMul > 1.10, `正向 teMul 应 > 1.10，实际 ${mfPos.teMul.toFixed(4)}`);
assert(cfPos.popGrowth > 1.05, `正向 popGrowth 应 > 1.05，实际 ${cfPos.popGrowth.toFixed(4)}`);
const lastPos = mvPos.last;
const cProd = (1 + lastPos.c.jobs) * (1 + lastPos.c.prod) * (1 + lastPos.c.te) * (1 + lastPos.c.cyc) * (1 + lastPos.c.shock) - 1;
assert(Math.abs(cProd - lastPos.growth) < 1e-6, `增长来源相乘应闭合: ${cProd.toFixed(6)} vs ${lastPos.growth.toFixed(6)}`);
console.log(`[OK] 正向博弈 5 年校验通过 (teEff=${mvPos.te.eff.toFixed(3)}, playCum=${mvPos.te.playCum.toFixed(3)}, playerIdx=${mvPos.te.playerIdx.toFixed(3)}, teMul=${mfPos.teMul.toFixed(3)}, popGrowth=${cfPos.popGrowth.toFixed(3)})`);

// 5. 负向博弈场景：连续结算 5 年
const gNeg = makeGame(baseDaily, { sat: 60 });
gNeg.model.dailyWk = { ready: true, trips: 1000000, coverage: 0.12, metroShare: 0.05, commute: 48, cong: 1.58 };
gNeg.econ.sat = 28;
gNeg.econ.overdue = 50000;
gNeg.econ.overdueMonths = 6;
for (let y = 2027; y <= 2031; y++) {
  gNeg.clock.y = y;
  for (let m = 1; m <= 12; m++) { gNeg.clock.m = m; CM.Macro.sample(gNeg); }
  gNeg.clock.y = y + 1; gNeg.clock.m = 1;
  CM.Macro.month(gNeg, y + 1, 1);
}
const mvNeg = CM.Macro.view(gNeg);
const mfNeg = CM.Fiscal.macroFactors(gNeg);
assert(mvNeg.te.eff < 0.92, `负向 te.eff 应 < 0.92，实际 ${mvNeg.te.eff.toFixed(4)}`);
assert(mvNeg.te.playCum < 0.95, `负向 playCum 应 < 0.95，实际 ${mvNeg.te.playCum.toFixed(4)}`);
assert(mvNeg.te.playerIdx < 0.88, `负向 playerIdx 应 < 0.88，实际 ${mvNeg.te.playerIdx.toFixed(4)}`);
assert(mvNeg.fc.gdpDeltaNom < 0, '负向 gdpDeltaNom 应 < 0');
assert(mfNeg.teMul < 0.92, `负向 teMul 应 < 0.92，实际 ${mfNeg.teMul.toFixed(4)}`);
console.log(`[OK] 负向博弈 5 年校验通过 (teEff=${mvNeg.te.eff.toFixed(3)}, playCum=${mvNeg.te.playCum.toFixed(3)}, playerIdx=${mvNeg.te.playerIdx.toFixed(3)}, teMul=${mfNeg.teMul.toFixed(3)})`);

// 6. 旧存档兼容（不含 playCum）
const saved = JSON.parse(JSON.stringify(CM.Macro.serialize(g0.macro)));
delete saved.playCum;
const gLegacy = { mapId: 'msnj2027', seed: 1, clock: { y: 2027, m: 1, d: 1 }, econ: new CM.Economy('challenge', { y: 2027, m: 1, d: 1 }), net: { stations: {}, lines: {} }, city: { totals: () => ({ pop: 14220000, jobs: 8000000 }) }, model: { dailyWk: Object.assign({ ready: true, trips: 1000000 }, baseDaily) } };
CM.Macro.attach(gLegacy, saved);
assert.equal(gLegacy.macro.playCum, 1, '旧存档缺 playCum 时应自动补齐为 1');
console.log('[OK] 旧存档兼容校验通过 (playCum=1)');

console.log('ALL GDP GAMEPLAY TESTS PASSED!');
