import assert from 'assert';
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查全部新增与改动文件
const checkFiles = [
  'js/fiscal.js',
  'js/economy.js',
  'js/capital.js',
  'js/capital-ui.js',
  'js/draft-finance.js',
  'js/game.js',
  'js/pages.js',
  'js/ui.js',
];
for (const f of checkFiles) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`PASS: Syntax check OK (${checkFiles.length} files)`);

// 2. 构建无头 VM 环境并加载宁马滁 2027
function makeCtx() {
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
  return ctxObj;
}

const ctxObj = makeCtx();
const CM = ctxObj.CM;
assert(CM.Fiscal, 'CM.Fiscal must be registered');
vm.runInContext(fs.readFileSync(path.join(APP, 'js/geo_msnj.js'), 'utf8'), vm.createContext ? ctxObj : null);
for (const f of ['js/data_msnj.js', 'js/data_msnj_urban.js', 'js/data_nj_lines.js', 'js/data_msnj2027.js']) {
  vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctxObj, { filename: f });
}
CM.useMap('msnj2027');

const econ = new CM.Economy('challenge', { y: 2027, m: 1, d: 1 });
econ.funds = 1200000;
econ.capex = 200000;
econ.cur.fare = 2400;
econ.cur.ops = 3200;
econ.cur.commerce = 600;
CM.Guangfo.seed(econ, {
  cash: { nj: 800000, ms: 220000, cz: 180000 },
  capital: { nj: 140000, ms: 40000, cz: 20000 },
  active: 'nj',
});

const net = CM.Metro.empty();
net.stations.s1 = { id: 's1', name: '新街口', x: 300, y: 300, size: 'XL', type: 'underground', tod: 2 };
net.stations.s2 = { id: 's2', name: '百家湖', x: 310, y: 315, size: 'L', type: 'underground', tod: 1 };
net.lines.l1 = { id: 'l1', name: '1号线', color: '#2f6fa8', sys: 'metro' };

const g = {
  clock: { y: 2027, m: 1, d: 1 },
  ym() { return this.clock.y * 12 + this.clock.m - 1; },
  touch() {},
  econ,
  net,
  city: {
    W: 540, H: 630, N: 100,
    totals: () => ({ pop: 14220000, jobs: 7000000 }),
    regions: [
      { id: 1, name: '鼓楼区', cx: 300, cy: 300, account: 'nj', pop: 900000, jobs: 650000 },
      { id: 2, name: '雨山区', cx: 200, cy: 420, account: 'ms', pop: 320000, jobs: 150000 },
      { id: 3, name: '琅琊区', cx: 180, cy: 200, account: 'cz', pop: 280000, jobs: 120000 },
    ],
  },
  model: {
    dailyStale: false,
    daily: { avgFare: 3.5 },
    pHours: [3, 4, 3, 5],
    live: { per: [
      { freq: [12], freqDir: [12, 12] },
      { freq: [8], freqDir: [8, 8] },
      { freq: [12], freqDir: [12, 12] },
      { freq: [5], freqDir: [5, 5] },
    ] },
    stDaily: { inn: [30000, 18000], out: [28000, 17000], xfer: [12000, 4000], routeBoard: [52000] },
    net: {
      R: 1,
      C: {
        stations: [net.stations.s1, net.stations.s2],
        stationLines: [new Set(['l1']), new Set(['l1'])],
        routes: [{ lineId: 'l1', lenM: 12500, stIdx: [0, 1], cars: 6 }],
      },
    },
    fleetOf: () => null,
  },
  capital: {
    v: 1, seq: 1, interLoans: [], convBonds: [],
    reits: [{ id: 'R1', active: true, account: 'nj', raised: 30000, yieldRate: 0.042, monthlyDiv: 105 }],
    spvs: [{ id: 'S1', active: true, debt: 40000, netRate: 0.0255, members: [{ cityId: 'nj', pct: 60 }, { cityId: 'ms', pct: 40 }] }],
    cityMetrics: {},
  },
  ppp: {
    contracts: [{ id: 'p1', state: 'run', apM: 200, years: 15, start: 2027 * 12 }],
  },
  urbanGrowth: { landFund: 120000, stats: { landRevenue: 180000, privateBidTotal: 45000 } },
};
CM.game = g;

// 3. 测试 70% 内生税基 + 30% 保底拆解守恒
const br0 = CM.Fiscal.grantBreakdown(g, 2027, 1, 'all');
assert(Math.abs(br0.endogenous + br0.transfer - br0.rawSum) < 1e-6, 'tax + transfer == rawSum');
assert(Math.abs(br0.endogenousPct - 0.70) < 0.02, `expected ~70% endogenous, got ${br0.endogenousPct}`);
assert(br0.toCapex > 0 && br0.toGeneral > 0, 'mid alloc splits general/capex');
console.log(`PASS: 70/30 grantBreakdown OK (endo=${(br0.endogenousPct * 100).toFixed(1)}%, capex=${Math.round(br0.toCapex)})`);

// 4. 测试 4 项政策切换 + snapshot/restore 往返无损
assert(CM.Fiscal.setPolicy(g, 'service', 'high').ok);
assert(CM.Fiscal.setPolicy(g, 'alloc', 'high').ok);
assert(CM.Fiscal.setPolicy(g, 'fare', 'sub').ok);
assert(CM.Fiscal.setPolicy(g, 'land', 'tight').ok);
assert(CM.Fiscal.satDelta(g) > 0, 'high service + sub fare boosts satisfaction');
assert(CM.Fiscal.opsSubDelta(g) > 0, 'sub fare boosts ops subsidy');
assert(CM.Fiscal.landPolicyMul(g).priceMul > 1, 'tight land raises price multiplier');
const snap = CM.Fiscal.snapshot(g);
g.fiscal = null;
CM.Fiscal.restore(g, snap);
assert.strictEqual(CM.Fiscal.policyOf(g).service, 'high');
assert.strictEqual(CM.Fiscal.policyOf(g).alloc, 'high');
console.log('PASS: Policies + snapshot/restore roundtrip OK');

// 5. 测试广义债务并表（SPV + PPP 计入 broadDebt，REITs 不计 broadDebt 但计入 DSCR 分母）
const aud = CM.Fiscal.audit(g, 'nj');
assert(aud.spvDebt === 24000, `expected nj SPV share 24000, got ${aud.spvDebt}`);
assert(aud.pppPv > 0, 'PPP PV must be included');
assert(Math.abs(aud.broadDebt - (aud.explicitDebt + aud.spvDebt * 0.75 + aud.pppPv * 0.60 + aud.interLoanNet)) < 1e-6, 'broadDebt weighted formula exact');
assert(aud.reitsRaised === 30000 && aud.reitsMonthlyDiv === 105, 'REITs tracked separately');
assert(Number.isFinite(aud.dscr), 'DSCR must be finite');
const audAll = CM.Fiscal.audit(g, 'all');
assert(audAll.spvDebt === 40000, 'all SPV debt == 40000');
const fc = CM.Fiscal.broadForecast(g, 'all', 8);
assert.strictEqual(fc.length, 8);
assert(fc[0].spv > 0 && fc[0].ppp > 0 && fc[0].reits > 0, 'broadForecast includes all debt-like items');
console.log(`PASS: Broad debt audit OK (nj broad=${Math.round(aud.broadDebt)}, grade=${aud.grade}, dscr=${aud.dscr})`);

// 6. 测试三本预算与片区税收排行
const tb = CM.Fiscal.threeBudgets(g, 'all');
assert(tb.general.totalIn > 0 && tb.fund.landFundBal === 120000 && tb.soe.fare === 2400, 'threeBudgets OK');
const top = CM.Fiscal.districtTaxTop(g, 'all', 6);
assert(top.length === 3 && top[0].name === '鼓楼区', 'districtTaxTop ranks Gulou #1');
console.log(`PASS: threeBudgets & districtTaxTop OK (#1=${top[0].name})`);

// 7. 测试单线公营全口径回报 lineRoi
const roi = CM.Fiscal.lineRoi(g, 'l1');
assert(roi && Number.isFinite(roi.boxNet) && Number.isFinite(roi.fullNet) && roi.verdict, 'lineRoi valid');
console.log(`PASS: lineRoi OK (${roi.lineName}: box=${Math.round(roi.boxNet)}, full=${Math.round(roi.fullNet)}, verdict=${roi.verdict})`);

// 8. 测试建设草案财政体检预览 previewDraft
const pLow = CM.Fiscal.previewDraft(g, { lines: [{ mode: 'rnp', cashOut: 10000 }] });
const pHigh = CM.Fiscal.previewDraft(g, { lines: [{ mode: 'bond', bondKind: 'ct', bondAmt: 120000 }] });
assert(pHigh.after.broadPct > pLow.after.broadPct, 'debt-heavy draft raises broadPct');
assert(pHigh.after.dscr <= pLow.after.dscr, 'debt-heavy draft lowers DSCR');
console.log(`PASS: previewDraft OK (rnp=${Math.round(pLow.after.broadPct * 100)}% vs ct=${Math.round(pHigh.after.broadPct * 100)}%)`);

// 9. 测试公营项目贷（按月等额本息 · 类 PPP 财承制）
const capM = CM.Fiscal.loanCapMonth(g, 'ms');
assert(capM > 0, 'loanCapMonth > 0');
const created = CM.Fiscal.createProjectLoan(g, { lineId: 'l2', lineName: '马鞍山2号线', cityId: 'ms', principal: 200000, termMonths: 240 });
assert(created.ok && created.loan.monthlyPay > 0, 'projectLoan created');
const audWithLoan = CM.Fiscal.audit(g, 'ms');
assert(audWithLoan.projLoanDebt === 200000 && audWithLoan.projLoanM === created.loan.monthlyPay, 'projectLoan audited');
const msCashBefore = econ.cityAccounts.cash.ms;
const settled = CM.Fiscal.settleProjectLoans(g);
assert(settled.count === 1 && settled.paid > 0, 'projectLoan settled monthly');
assert(Math.abs((msCashBefore - econ.cityAccounts.cash.ms) - created.loan.monthlyPay) < 1, 'ms cash deducted exact monthlyPay');
const snapL = CM.Fiscal.snapshot(g);
g.fiscal = null; CM.Fiscal.restore(g, snapL);
assert(g.fiscal.projectLoans.length === 1 && g.fiscal.projectLoans[0].paidMonths === 1, 'projectLoans snapshot/restore OK');
const preRes = CM.Fiscal.prepayProjectLoan(g, created.loan.id);
assert(preRes.ok && CM.Fiscal.loanCommitted(g, 'ms') === 0, 'prepayProjectLoan clears headroom');
console.log(`PASS: Project loan OK (monthlyPay=${created.loan.monthlyPay}, capM=${Math.round(capM)})`);

// 10. 测试单城图兼容
CM.Fiscal.setPolicy(g, 'service', 'std');
CM.Fiscal.setPolicy(g, 'alloc', 'mid');
CM.Fiscal.setPolicy(g, 'fare', 'bal');
CM.Fiscal.setPolicy(g, 'land', 'bal');
econ.cityAccounts = null;
const brSingle = CM.Fiscal.grantBreakdown(g, 2027, 1, 'main');
assert(brSingle && Number.isFinite(brSingle.toGeneral) && brSingle.toGeneral > 0, 'single-city grantBreakdown OK');
const audSingle = CM.Fiscal.audit(g, 'main');
assert(audSingle && Number.isFinite(audSingle.broadPct), 'single-city audit OK');
console.log('PASS: Single-city compatibility OK');
console.log('ALL FISCAL PHASE 1 CHECKS PASSED!');
