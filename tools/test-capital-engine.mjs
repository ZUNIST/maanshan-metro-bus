import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查
const files = [
  'js/capital.js', 'js/capital-ui.js', 'js/economy.js',
  'js/private.js', 'js/game.js', 'js/pages.js', 'js/ui.js',
];
for (const f of files) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`PASS: Syntax check OK (${files.length} files)`);

// 2. 加载核心模块
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)]
  .map(m => m[1])
  .filter(s => s.startsWith('js/') && !s.includes('three'));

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

const skipRe = /view3d|groundgl|metro3d|actors3d|render|ui\.js|main\.js|audio|i18n|accessibility|guide|tutorial|onboarding|fest|models3d|sites3d|scenery|gamegpu|flights|eventfx|tools\.js|mobility-ui|station-ui|fleet-ui|private-ui|rail-ui|urban-ui|line-ui|debug|perf|screens|sketch|pages|voices|opsapp|serve-hb|sound|stats|capital-ui|companies-ui/;
for (const s of scripts) {
  if (skipRe.test(s)) continue;
  try { vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), ctx, { filename: s }); } catch (_) {}
}
for (const f of ['js/geo_msnj.js', 'js/data_msnj.js', 'js/data_msnj_urban.js', 'js/data_nj_lines.js', 'js/data_msnj2027.js']) {
  vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
}

const CM = ctxObj.CM;
CM.useMap('msnj2027');

// 3. 构造最小多城游戏状态
const econ = new CM.Economy('challenge', { y: 2027, m: 1, d: 1 });
econ.funds = 2000000;
econ.capex = 300000;
CM.Guangfo.seed(econ, {
  cash: { nj: 1400000, ms: 350000, cz: 250000 },
  capital: { nj: 200000, ms: 60000, cz: 40000 },
  active: 'nj',
});
const net = CM.Metro.empty();
// 放几座成熟车站用于测试 REITs
for (let i = 0; i < 6; i++) {
  const sid = 's' + (i + 1);
  net.stations[sid] = { id: sid, name: '枢纽' + i, x: 300 + i * 2, y: 300, size: 'L', type: 'underground', tod: i < 2 ? 1 : 0 };
}
const g = {
  clock: { y: 2027, m: 1, d: 1 },
  ym() { return this.clock.y * 12 + this.clock.m - 1; },
  touch() {},
  econ,
  net,
  city: {
    W: 540, H: 630, N: 540 * 630,
    totals: () => ({ pop: 14220000, jobs: 7000000 }),
    regionAt: () => ({ account: 'nj' }),
  },
  companies: [
    { id: 'pub', name: '公营主网', kind: 'public' },
    {
      id: 'nm', name: '宁马城际轨道', kind: 'private', color: '#e11d48',
      fin: { cash: 30000, built: 120000, lossStreak: 0, distress: false, subsidyReserve: 5000, fare: 8000, ops: 6000, commerce: 1000, centralMonth: 2000, loans: [] },
      equity: { govPct: 15, invested: 10000, divTotal: 0, l2Unlocked: false, l1Boost: 0 },
    },
  ],
  popFlow: {
    lastMonth: {
      cityPop: { nj: 10350000, ms: 2190000, cz: 1680000 },
      cityNet: { nj: -4000, ms: 2200, cz: 1800 },
    },
  },
};
econ._gameRef = g;

// 4. 测试跨城内部委贷（严格守恒）
const totBefore = econ.funds;
const rIL = CM.Capital.issueInterLoan(g, 'nj', 'ms', 50000, 36);
if (!rIL.ok) throw new Error('issueInterLoan failed: ' + rIL.why);
if (Math.abs(econ.funds - totBefore) > 0.1) throw new Error(`InterLoan not conserved: ${totBefore} -> ${econ.funds}`);
const msBefore = econ.cityAccounts.cash.ms;
CM.Capital.monthly(g);
if (econ.cityAccounts.cash.ms < msBefore && rIL.loan.paidMonths === 1 && rIL.loan.remaining < 50000) {
  console.log('PASS: InterLoan conserved & monthly serviced (paidMonths=1, rem=' + Math.round(rIL.loan.remaining) + ')');
} else {
  throw new Error('InterLoan monthly check failed: msBefore=' + msBefore + ' msAfter=' + econ.cityAccounts.cash.ms + ' paid=' + rIL.loan.paidMonths);
}

// 5. 测试定向可转债 + 连续亏损 4 月触发 8 折自动债转股
const coCash0 = g.companies[1].fin.cash;
const rCB = CM.Capital.issueConvBond(g, 'nm', 20000, 36);
if (!rCB.ok) throw new Error('issueConvBond failed: ' + rCB.why);
if (g.companies[1].fin.cash !== coCash0 + 20000) throw new Error('ConvBond did not inject cash into private co');
g.companies[1].fin.lossStreak = 4;
const mRes = CM.Capital.monthly(g);
if (rCB.bond.status !== 'converted' || !(g.companies[1].equity.govPct > 15)) {
  throw new Error('ConvBond did not auto-convert on lossStreak>=4');
}
console.log(`PASS: ConvBond auto-converted (+${rCB.bond.convertedPct}% -> govPct=${g.companies[1].equity.govPct}%, autoCount=${mRes.cbAuto})`);

// 6. 测试控股 >=51% 分红策略投票权
g.companies[1].equity.govPct = 60;
const rPol1 = CM.Capital.setDivPolicy(g, 'nm', 'growth');
const rPol2 = CM.Capital.setDivPolicy(g, 'nm', 'cashcow');
if (!rPol1.ok || !rPol2.ok || g.companies[1].equity.divPolicy !== 'cashcow') throw new Error('setDivPolicy failed');
console.log('PASS: DivPolicy toggle OK (growth 20% / cashcow 75%)');

// 7. 测试轨交 REITs 证券化（不计负债率 + 派息 + 赎回）
const debt0 = econ.debtTotal();
const capex0 = econ.capex;
const rReit = CM.Capital.issueReits(g, { account: 'nj', amount: 30000 });
if (!rReit.ok) throw new Error('issueReits failed: ' + rReit.why);
if (econ.debtTotal() !== debt0) throw new Error('REITs must NOT increase debtTotal()');
if (econ.capex !== capex0 + 30000) throw new Error('REITs did not add to capex');
const rRed = CM.Capital.redeemReits(g, rReit.reit.id);
if (!rRed.ok || rReit.reit.active) throw new Error('redeemReits failed');
console.log(`PASS: REITs issue (+30000 capex, debt unchanged=${debt0}) & redeem OK`);

// 8. 测试跨城联合体 SPV
const rSpv = CM.Capital.createSpv(g, { capital: 30000 });
if (!rSpv.ok) throw new Error('createSpv failed: ' + rSpv.why);
console.log(`PASS: Cross-city SPV created (debt=${rSpv.spv.debt}, netRate=${(rSpv.spv.netRate * 100).toFixed(2)}%)`);

// 9. 测试 DSCR 与存档快照恢复
const dscrNj = CM.Capital.dscr(g, 'city:nj');
const dscrNm = CM.Capital.dscr(g, 'co:nm');
if (!Number.isFinite(dscrNj) || !Number.isFinite(dscrNm)) throw new Error('DSCR returned NaN');
const snap = CM.Capital.snapshot(g);
const g2 = { clock: g.clock, econ: g.econ, companies: g.companies };
CM.Capital.restore(g2, snap);
if (!g2.capital || g2.capital.spvs.length !== 1 || g2.capital.reits.length !== 1) throw new Error('Capital restore failed');

// 10. 回归测试：g.econ 不得挂载 _gameRef 循环引用，JSON.stringify 必须正常通过且 ratingBonus 仍通过 WeakMap 生效
if (Object.prototype.hasOwnProperty.call(g.econ, '_gameRef')) throw new Error('g.econ must NOT contain _gameRef after monthly/restore');
const serializedEcon = JSON.stringify(g.econ);
if (!serializedEcon || serializedEcon.length < 10) throw new Error('g.econ JSON serialization failed');
g2.capital.cityMetrics.nj = Object.assign({}, g2.capital.cityMetrics.nj || {}, { ratingDelta: 1 });
const bonusNj = CM.Capital.ratingBonus(g2.econ, 'nj');
if (bonusNj !== -0.0025) throw new Error('Expected ratingBonus -0.0025 via WeakMap, got ' + bonusNj);
console.log('PASS: No circular _gameRef on g.econ; JSON.stringify OK & WeakMap ratingBonus OK');

console.log(`PASS: DSCR (nj=${dscrNj}, nm=${dscrNm}) & snapshot/restore OK (${JSON.stringify(snap).length} bytes)`);
console.log('ALL CAPITAL ENGINE TESTS PASSED');
process.exit(0);
