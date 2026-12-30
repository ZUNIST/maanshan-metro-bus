import assert from 'assert';
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法校验全部改动文件
const files = [
  'js/pop-flow.js', 'js/fiscal.js', 'js/urban-growth.js',
  'js/capital-ui.js', 'js/ui.js', 'js/pages.js', 'js/economy.js',
];
for (const f of files) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`PASS: Syntax check OK (${files.length} files)`);

// 2. 加载 VM
const ctxObj = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, WeakMap, WeakSet,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  Date, RegExp, Error, TypeError, RangeError, Symbol, Promise, parseInt, parseFloat, isNaN, isFinite,
  setTimeout: () => 0, clearTimeout() {},
  MutationObserver: class { observe() {} disconnect() {} },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  addEventListener() {}, removeEventListener() {},
  location: { search: '', href: 'http://localhost/', hash: '' },
  document: {
    createElement: () => ({ getContext: () => null, style: {}, addEventListener() {}, appendChild() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} } }),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
    documentElement: { style: { setProperty() {} } },
  },
  performance: { now: () => Date.now() },
  navigator: { userAgent: '' },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  requestAnimationFrame: () => 0, cancelAnimationFrame() {},
};
ctxObj.window = ctxObj; ctxObj.self = ctxObj; ctxObj.globalThis = ctxObj;
const ctx = vm.createContext(ctxObj);
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)]
  .map(m => m[1])
  .filter(s => s.startsWith('js/') && !s.includes('three'));
const skipRe = /view3d|groundgl|metro3d|actors3d|render|ui\.js|main\.js|audio|i18n|accessibility|guide|tutorial|onboarding|fest|models3d|sites3d|scenery|gamegpu|flights|eventfx|tools\.js|mobility-ui|station-ui|fleet-ui|private-ui|rail-ui|urban-ui|line-ui|debug|perf|screens|sketch|pages|voices|opsapp|serve-hb|sound|stats|capital-ui|companies-ui/;
for (const s of scripts) {
  if (skipRe.test(s)) continue;
  try { vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), ctx, { filename: s }); } catch (_) {}
}
const CM = ctxObj.CM;

// 3. 测试 PopFlow 2.0 在无手工节点的通用单城图上自动激活与守恒
CM.DATA.popFlowNodes = null;
const W = 40, H = 40, N = W * H;
const region = new Uint8Array(N);
const lu = new Uint8Array(N).fill(1);
const street = new Uint8Array(N).fill(1);
const pop = new Float32Array(N);
const jobs = new Float32Array(N);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const c = y * W + x;
    const rk = x < 20 ? 0 : 1;
    region[c] = rk;
    pop[c] = rk === 0 ? 400 : 600;
    jobs[c] = rk === 0 ? 750 : 180;
  }
}
const gSingle = {
  clock: { y: 2027, m: 1, d: 1 },
  touch() {},
  city: {
    uid: 99, geoVer: 1, W, H, N, version: 1,
    region, lu, street, pop, jobs,
    regions: [
      { id: 'core', name: '中心城区', cx: 10, cy: 20 },
      { id: 'sub', name: '卫星新城', cx: 30, cy: 20 },
    ],
    cellAt: (x, y) => Math.floor(y) * W + Math.floor(x),
    totals: () => ({ pop: pop.reduce((a, b) => a + b, 0), jobs: jobs.reduce((a, b) => a + b, 0) }),
  },
  compiled: { stations: [], routes: [] },
  model: {},
};
assert(CM.PopFlow.active(gSingle), 'PopFlow 2.0 should auto-activate without popFlowNodes');
const popBefore = pop.reduce((a, b) => a + b, 0);
const pfRes = CM.PopFlow.monthly(gSingle);
assert(pfRes && pfRes.isAuto === true && pfRes.nodes.length === 2, 'auto nodes generated');
assert(pfRes.avgFactors && Number.isFinite(pfRes.avgFactors.jobs) && Number.isFinite(pfRes.avgFactors.svc), 'five factors present');
const popAfter = pop.reduce((a, b) => a + b, 0);
assert(Math.abs(popAfter - popBefore) < 10, `population conserved: ${popBefore} -> ${popAfter}`);
console.log(`PASS: PopFlow 2.0 auto-activation OK (moved=${pfRes.movedTotal}, popDiff=${(popAfter - popBefore).toFixed(2)})`);

// 4. 测试 Phase 3 都市圈税收返还 & 协同基金严格守恒
for (const f of ['js/geo_msnj.js', 'js/data_msnj.js', 'js/data_msnj_urban.js', 'js/data_nj_lines.js', 'js/data_msnj2027.js']) {
  vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
}
CM.useMap('msnj2027');
const econ = new CM.Economy('challenge', { y: 2027, m: 1, d: 1 });
econ.funds = 1000000;
econ.capex = 100000;
CM.Guangfo.seed(econ, {
  cash: { nj: 700000, ms: 180000, cz: 120000 },
  capital: { nj: 60000, ms: 20000, cz: 20000 },
  active: 'nj',
});
const gMulti = {
  clock: { y: 2027, m: 1, d: 1 },
  ym() { return this.clock.y * 12 + this.clock.m - 1; },
  touch() {},
  econ,
  city: {
    W: 540, H: 630, N: 10,
    totals: () => ({ pop: 14220000, jobs: 7000000 }),
    regions: [
      { id: 1, name: '鼓楼', cx: 300, cy: 300, account: 'nj', pop: 9000000, jobs: 5800000 },
      { id: 2, name: '雨山', cx: 200, cy: 420, account: 'ms', pop: 2600000, jobs: 650000 },
      { id: 3, name: '琅琊', cx: 180, cy: 200, account: 'cz', pop: 2620000, jobs: 550000 },
    ],
  },
  capital: { v: 1, seq: 1, interLoans: [], convBonds: [], reits: [], spvs: [], cityMetrics: {} },
  ppp: { contracts: [] },
};
// 人工构造明显的 core vs 睡城人口岗位差异（模拟 city.pop/jobs）
gMulti.fiscal = { v: 1, policy: { service: 'std', alloc: 'mid', fare: 'bal', land: 'bal' }, coop: { taxShareRate: 0, fundOn: false, fundBalance: 0 }, prevLevel: {} };
gMulti.fiscal._pjCache = {
  key: '2027-1|0|m',
  total: { pop: 14220000, jobs: 7000000 },
  byCity: {
    nj: { pop: 9000000, jobs: 5800000 },
    ms: { pop: 2600000, jobs: 650000 },
    cz: { pop: 2620000, jobs: 550000 },
  },
};

assert(CM.Fiscal.setCoop(gMulti, { taxShareRate: 0.20, fundOn: true }).ok);
const preSum = econ.cityAccounts.cash.nj + econ.cityAccounts.cash.ms + econ.cityAccounts.cash.cz;
const prev = CM.Fiscal.coopPreview(gMulti);
assert(prev.byCity.nj.taxDelta < 0 && prev.byCity.ms.taxDelta > 0 && prev.byCity.cz.taxDelta > 0, 'NJ transfers tax to MS/CZ');
const resSettle = CM.Fiscal.settleCoop(gMulti);
const postSum = econ.cityAccounts.cash.nj + econ.cityAccounts.cash.ms + econ.cityAccounts.cash.cz;
const fundBal = gMulti.fiscal.coop.fundBalance;
assert(Math.abs((preSum - postSum) - fundBal) < 1e-4, `coop transfer + fund conserved: pre=${preSum}, post=${postSum}, fund=${fundBal}`);
assert(resSettle.movedTax > 0 && resSettle.collected > 0, 'coop moved tax and collected fund');

// 定向拨付协同基金至 ms 专项户
const msCapBefore = econ.cityAccounts.capital.ms;
const gRes = CM.Fiscal.grantCoopFund(gMulti, 'ms', fundBal);
assert(gRes.ok && Math.abs((econ.cityAccounts.capital.ms - msCapBefore) - gRes.amount) < 1e-4, 'coop fund grant conserved');
assert(gMulti.fiscal.coop.fundBalance < 1, 'fund drained');
console.log(`PASS: Phase 3 Coop tax-share & fund OK (movedTax=${resSettle.movedTax}, fundCollected=${resSettle.collected}, grantedMs=${gRes.amount})`);
console.log('ALL FISCAL PHASE 2+3 CHECKS PASSED!');
