import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const ROOT = path.resolve('C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/city-and-metro-bus');
const loadFiles = [
  'js/util.js', 'js/config.js', 'js/geo.js', 'js/geo_gba.js',
  'js/data_gba_lines.js', 'js/data_gba_urban.js', 'js/data_gba.js', 'js/data_gba2027.js',
  'js/economy.js', 'js/guangfo.js', 'js/multicity.js', 'js/companies.js', 'js/metro.js',
  'js/clearing.js', 'js/private.js', 'js/ppp.js', 'js/finance.js',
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
for (const s of loadFiles) vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), ctx, { filename: s });
const CM = ctx.CM;

let fail = 0;
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); fail++; } else console.log('PASS:', msg); };

// Set single-city DATA first for single-city tests
CM.DATA = { multiCity: null };
const E = new CM.Economy('challenge', 2027, 1);
E.funds = 50000;
E.capex = 80000;

// 1. 单城 equityPool 不得计入 capex
const ep = E.equityPool(60000);
assert(!ep.ok && ep.total === 50000, 'single-city equityPool excludes capex (' + ep.total + ')');
const epOk = E.equityPool(40000);
assert(epOk.ok && epOk.total === 50000, 'single-city equityPool allows within funds');

// 2. summarizeAdvance 计入 equityOut
E.cur.equityOut = 12345;
const adv = E.summarizeAdvance([2027, 1], [2027, 1], null);
assert(adv.contractOut >= 12345, 'summarizeAdvance includes equityOut (' + adv.contractOut + ')');

// 3. _privSet 包含 state_rail，Economy.day 不双重计入国铁
const gMock = {
  companies: [
    { id: 0, name: '公营主网', kind: 'existing', color: '#111' },
    { id: 1, name: '私铁A', kind: 'private', color: '#d00', fin: { cash: 100000, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, subsidyReserve: 0, divRecv: 0, divRecvMonth: 0, loans: [] }, equity: { govPct: 0, invested: 0, divTotal: 0, l2Unlocked: false, l1Boost: 0, holders: [] } },
    { id: 2, name: '国铁B', kind: 'state_rail', color: '#753', fin: { cash: 200000, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, subsidyReserve: 0, divRecv: 0, divRecvMonth: 0, loans: [] }, equity: { govPct: 0, invested: 0, divTotal: 0, l2Unlocked: false, l1Boost: 0, holders: [] } },
    { id: 3, name: '私铁C', kind: 'private', color: '#07c', fin: { cash: 150000, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, subsidyReserve: 0, divRecv: 0, divRecvMonth: 0, loans: [] }, equity: { govPct: 0, invested: 0, divTotal: 0, l2Unlocked: false, l1Boost: 0, holders: [] } },
  ],
  econ: E,
  net: { lines: {}, stations: {}, segments: {} },
  coRule: { xfer: 1, pairs: {} },
  ppp: { props: [], contracts: [], nextId: 1, cdUntil: 0 },
  clock: { y: 2027, m: 1, d: 1 },
  ym: () => 2027 * 12,
  logEvent: () => {},
  refreshOperations: () => {},
};
CM.Companies.ensure(gMock);
const ps = CM.Economy._privSet(gMock, null);
assert(ps && ps.has(1) && ps.has(2) && !ps.has(0), '_privSet includes private and state_rail');

const E2 = new CM.Economy('challenge', 2027, 1);
E2.day({ ready: true, fare: 1000000, byCo: { 0: 200000, 1: 300000, 2: 500000 }, carKmW: 0 }, { net: { lines: {} }, stations: [], stationLines: [] }, 2027, 'wd', 0, null, gMock);
assert(Math.abs(E2.cur.fare - 20) < 0.01, 'Economy.day excludes state_rail & private fares (got ' + E2.cur.fare + ' wan)');

// 4. 私铁授信上限无无限举债漏洞
const coA = gMock.companies[1];
const lim0 = CM.Private.creditLimit(gMock, coA);
const room0 = CM.Private.creditRoom(gMock, coA);
const br = CM.Private.borrow(gMock, coA, 'rail', Math.round(room0 * 0.5));
assert(br.ok, 'Private.borrow succeeds');
const lim1 = CM.Private.creditLimit(gMock, coA);
const room1 = CM.Private.creditRoom(gMock, coA);
assert(lim1 <= lim0 + 1, 'creditLimit does not grow on borrowing (' + lim0 + ' -> ' + lim1 + ')');
assert(room1 < room0 - br.amount * 0.9, 'creditRoom strictly decreases (' + room0 + ' -> ' + room1 + ')');

// 5. 私铁贷款逾期对称风控
coA.fin.cash = 0;
CM.Private.serviceLoans(gMock, coA);
assert(coA.fin.loanOverdue > 0 && coA.fin.loanOverdueMonths === 1, 'loan shortfall records loanOverdue & months=1');
assert(CM.Private.creditProfile(gMock, coA).grade === 'A', '1m overdue caps credit at A');
CM.Private.serviceLoans(gMock, coA);
CM.Private.serviceLoans(gMock, coA);
assert(coA.fin.loanOverdueMonths === 3 && CM.Private.creditProfile(gMock, coA).grade === 'BBB', '3m overdue downgrades to BBB');
assert(!CM.Private.borrow(gMock, coA, 'working', 1000).ok, '3m overdue blocks new borrowing');
coA.fin.cash = 1000000;
const cleared = CM.Private.repayLoan(gMock, coA, '__overdue__', 999999);
assert(cleared.ok && cleared.overdueCleared && coA.fin.loanOverdueMonths === 0, 'repaying overdue clears flag');
// 还原 coA
coA.fin.loans = []; coA.fin.debtTotal = 0; coA.fin.loanOverdue = 0; coA.fin.loanOverdueMonths = 0; coA.fin.distress = false; coA.fin.cash = 200000;

// 6. rnpCap 封顶
const rCap = CM.Private.rnpCap(gMock, 2, 200000);
assert(rCap <= 200000 * 0.45 && rCap > 0, 'rnpCap caps grant at <=45% capex / per-station (' + rCap + ')');

// 7. subsidyReserve 估值时间错配修复
coA.fin.centralTotal = 9999999; // 历史累计花掉的补贴
coA.fin.subsidyReserve = 5000;  // 账上只剩 5000 未消耗
coA.fin.cash = 100000;
const valA = CM.Private.companyValue(gMock, coA.id);
assert(valA.commercialCash === 95000, 'companyValue uses subsidyReserve, not lifetime centralTotal (' + valA.commercialCash + ')');

// 8. 增资入股等比摊薄全部企业股东
const coC = gMock.companies[3];
coC.equity.govPct = 0; coC.equity.holders = [{ coId: coA.id, pct: 40 }];
E.funds = 500000;
const invRes = CM.Private.investEquity(gMock, coC.id, 20, { injectCash: true });
assert(invRes.ok, 'investEquity injectCash succeeds');
assert(Math.abs(coC.equity.holders[0].pct - 32) < 0.05, 'existing holder diluted proportionally 40% -> 32% (got ' + coC.equity.holders[0].pct + '%)');

// 9. 循环持股拦截
assert(!CM.Private.crossInvest(gMock, coC.id, coA.id, 10).ok, 'cyclic crossInvest A->C, C->A is blocked');

// 10. 资本运作闭环：减持 / 特别分红 / 全资注资 / 交叉减持
const cdv = CM.Private.crossDivest(gMock, coA.id, coC.id, 10);
assert(cdv.ok && cdv.proceeds > 0 && Math.abs(coC.equity.holders[0].pct - 22) < 0.05, 'crossDivest succeeds');
const dv = CM.Private.divestEquity(gMock, coC.id, 10);
assert(dv.ok && dv.govPct === 10 && dv.proceeds > 0, 'divestEquity succeeds');
coC.equity.govPct = 100; coC.equity.holders = []; coC.fin.cash = 100000; coC.fin.ops = 5000;
const sdv = CM.Private.specialDividend(gMock, coC.id, 0.5);
assert(sdv.ok && sdv.govDiv > 0, 'specialDividend extracts excess cash');
const inj = CM.Private.injectCapital(gMock, coC.id, 10000);
assert(inj.ok && inj.amount === 10000, 'injectCapital adds cash to 100% sub');

// 11. 多城模式：bondView 同口径 + transfer 守恒 + 科目齐全
const gba = CM.MAP_LIST.find(m => m.id === 'gba');
CM.DATA = gba.data;
CM.CFG.economy.startFunds = gba.cfg.economy.startFunds;
CM.CFG.economy.grantBase = gba.cfg.economy.grantBase;
CM.CFG.economy.debtLimit = gba.cfg.economy.debtLimit;
const EM = new CM.Economy('challenge', 2027, 1);
CM.Guangfo.seed(EM, null, 'gd');
const gm = { econ: EM, clock: { y: 2027, m: 1, d: 1 }, city: null, net: { lines: {}, segments: {}, stations: {} } };
const f0 = EM.funds;
const tr = CM.Guangfo.transfer(gm, 'gd', 'mo', 10000);
assert(tr.ok && Math.abs(EM.funds - f0) < 0.01, 'MultiCity.transfer preserves total funds');
assert(Object.hasOwn(EM.cityAccounts.cur.gd, 'divIn') && Object.hasOwn(EM.cityAccounts.cur.gd, 'equityOut'), 'MultiCity sub-ledger has divIn/equityOut');
const bv = EM.bondView('local', 2027, 'mo');
assert(bv.account === 'mo' && bv.room <= bv.cap - bv.out + 0.01 && bv.room <= bv.quota - bv.used + 0.01, 'bondView consistent for mo');
const fc = CM.Finance.credit(gm, 'gov');
assert(fc.account === EM.cityAccounts.active && fc.limit > 0 && fc.room >= 0, 'Finance.credit matches active multi-city account');

if (fail > 0) { console.error('TEST-FINANCE FAILED:', fail); process.exit(1); }
console.log('TEST-FINANCE ALL PASS');
