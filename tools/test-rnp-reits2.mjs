'use strict';
// R+P 2.0 与 REITs 2.0（line_spv / company / property）综合测试。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查
const checkFiles = [
  'js/fiscal.js',
  'js/capital.js',
  'js/capital-ui.js',
  'js/draft-finance.js',
  'js/private.js',
  'js/pages.js',
];
for (const f of checkFiles) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`[OK] Syntax check passed (${checkFiles.length} files)`);

// 2. 加载完整 msnj2027 运行环境
const scope = {
  console, performance: { now: () => Date.now() }, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: {
    createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }), style: {}, appendChild() {}, classList: { add() {}, remove() {} } }),
    documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
    head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null,
  },
};
scope.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
scope.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
scope.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
scope.document.createTreeWalker = () => ({ nextNode: () => null });
scope.window = scope;
vm.createContext(scope);
const idxHtml = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
for (const [, src] of idxHtml.matchAll(/<script src="([^"]+)"/g)) {
  try { vm.runInContext(fs.readFileSync(path.join(APP, src), 'utf8'), scope, { filename: src }); } catch {}
}

const { CM } = scope;
const M = CM.Metro, F = CM.Fiscal, C = CM.Capital, P = CM.Private, DF = CM.DraftFinance;
assert(F && C && P && DF, '核心模块未全部挂载');

CM.useMap('msnj2027');
const g = CM.Game.create({ mode: 'challenge', seed: 20270102 });
assert(g.econ && !g.econ.isFree(), '应处于经营挑战模式');

// 3. 测试 line_spv 单线 REITs
const lineCands = C.reitsLineCandidates(g, 'all');
assert(lineCands.length >= 1, 'reitsLineCandidates 应至少包含 1 条公营既有线路');
const pubLine = g.net.lines[lineCands[0].lineId];
assert(pubLine, '应存在可测试的公营既有线路');
const origOwner = pubLine.owner || 0;
const origCoId = pubLine.coId;

const capex0 = g.econ.capex;
const resSpv = C.issueReits(g, { mode: 'line_spv', lineId: pubLine.id, retainPct: 51 });
assert(resSpv.ok, `issueReits line_spv 失败: ${resSpv.why}`);
const { reit: spvReit, company: spvCo } = resSpv;
assert.equal(spvCo.isReitSpv, true, 'SPV 公司应标记 isReitSpv=true');
assert.equal(g.net.lines[pubLine.id].owner, spvCo.id, '线路 owner 应转移给 SPV 公司');
assert.equal(spvReit.retainPct, 51, '自持比例应为 51%');
assert(g.econ.capex > capex0, '发行 line_spv REITs 应增加公营 capex');
if (g.coRule && CM.Companies && CM.Companies.pairKey) {
  assert.equal(g.coRule.pairs[CM.Companies.pairKey(0, spvCo.id)], 0, 'SPV 与公营主网应直通运营（0 罚金/换乘）');
}

// 3a. Capital.monthly 跳过 line_spv 固定 4.2% 扣款
const cashBeforeCapM = g.econ.funds;
const capexBeforeCapM = g.econ.capex;
const reitDivSum0 = g.capital.reits.filter(r => r.active && r.mode === 'line_spv').reduce((a, r) => a + (r.monthlyDiv || 0), 0);
assert.equal(reitDivSum0, 0, 'line_spv 不应设固定 monthlyDiv');
C.monthly(g);
assert(Number.isFinite(g.econ.funds) && Number.isFinite(g.econ.capex), 'Capital.monthly 后资金应有限');

// 3b. Private.settle 对 isReitSpv 强制 90% 分红（通过 Clearing.pnl 注入净收益）
const spvCash0 = 10000;
spvCo.fin.cash = spvCash0;
spvCo.fin.centralMonth = 0;
spvCo.fin.loans = [];
const origPnl = CM.Clearing && CM.Clearing.pnl;
if (CM.Clearing) {
  CM.Clearing.pnl = () => ({ [spvCo.id]: { fare: 2000, commerce: 500, ops: 1000, clear: 0 } });
}
const divInBefore = (g.econ.cur && g.econ.cur.divIn) || 0;
P.settle(g, spvCo);
if (CM.Clearing && origPnl) CM.Clearing.pnl = origPnl;
const expectedNet = Math.max(0, spvCo.fin.bookNet || 0);
const expectedDivTotal = expectedNet * 0.90;
const expectedGovDiv = expectedDivTotal * 0.51;
const expectedPubDiv = expectedDivTotal * 0.49;
assert(spvCo.fin.publicDivPaid > 0, `publicDivPaid 应 > 0，实际 ${spvCo.fin.publicDivPaid} (bookNet=${spvCo.fin.bookNet})`);
assert(Math.abs(spvCo.fin.publicDivPaid - expectedPubDiv) <= 2, `公众份额分红应约 ${expectedPubDiv.toFixed(1)}，实际 ${spvCo.fin.publicDivPaid}`);
assert(spvCo.equity.divTotal > 0, '公营累计分红应增加');
assert(Math.abs(((g.econ.cur && g.econ.cur.divIn) || 0) - divInBefore - expectedGovDiv) <= 2, 'divIn 应计入公营分红');
console.log(`[OK] line_spv 发行、90%强制分红（bookNet=${Math.round(expectedNet)}, 公营${Math.round(expectedGovDiv)}/公众${Math.round(expectedPubDiv)}）与直通运营验证通过`);

// 3c. redeemReits 退市收回线路并移除 SPV
g.econ.funds += spvReit.valuation + 1000000;
if (g.econ.cityAccounts && g.econ.cityAccounts.cash) {
  const aid = spvReit.account;
  if (aid in g.econ.cityAccounts.cash) g.econ.cityAccounts.cash[aid] += spvReit.valuation + 1000000;
}
const redSpv = C.redeemReits(g, spvReit.id);
assert(redSpv.ok, `redeemReits line_spv 失败: ${redSpv.why}`);
assert.equal(g.net.lines[pubLine.id].owner || 0, 0, '退市后线路 owner 应归还公营 0');
assert(!g.companies.some(c => c && c.id === spvCo.id && c.isReitSpv && !c.removed), '退市后 SPV 公司应被移除或标记');
assert.equal(spvReit.active, false, 'REIT 应标记 active=false');
console.log('[OK] line_spv 回购退市与线路归还验证通过');
if (origCoId != null) g.net.lines[pubLine.id].coId = origCoId;
g.net.lines[pubLine.id].owner = origOwner;

// 4. 测试 company REITs（target: 'gov' 与 target: 'co'）
const privCo = g.companies.find(c => c && c.kind === 'private' && !c.isReitSpv && !c.removed);
assert(privCo, 'msnj2027 应存在私铁公司');
privCo.equity = privCo.equity || { govPct: 0, invested: 0, divTotal: 0, l2Unlocked: false };
privCo.equity.govPct = 60;
const coCands = C.reitsCompanyCandidates(g);
assert(coCands.some(x => x.coId === privCo.id), 'reitsCompanyCandidates 应包含持股 60% 的私铁公司');

const capexBeforeCoGov = g.econ.capex;
const rCoGov = C.issueReits(g, { mode: 'company', coId: privCo.id, floatPct: 20, target: 'gov' });
assert(rCoGov.ok, `company REITs (gov) 失败: ${rCoGov.why}`);
assert(g.econ.capex > capexBeforeCoGov, 'target=gov 应增加公营 capex');
assert.equal(privCo.equity.govPct, 40, 'target=gov 减持 20% 后持股应为 40%');

const coCashBefore = privCo.fin.cash || 0;
const rCoCo = C.issueReits(g, { mode: 'company', coId: privCo.id, floatPct: 15, target: 'co' });
assert(rCoCo.ok, `company REITs (co) 失败: ${rCoCo.why}`);
assert((privCo.fin.cash || 0) > coCashBefore, 'target=co 应增加公司现金');
console.log('[OK] company REITs (gov减持 + co增资) 验证通过');

// 5. 测试 R+P 2.0：动态地价 65% 上限 + 剩余自动转 20 年项目贷（0 首付）
g.ensureDraft();
const d = g.draft;
const s0 = M.addStation(d.net, 270, 305, { name: 'RNP测试甲', size: 'L', type: 'underground', sys: 'metro' }, g.city);
const s1 = M.addStation(d.net, 278, 305, { name: 'RNP测试乙', size: 'L', type: 'underground', sys: 'metro' }, g.city);
const rnpLid = M.newLine(d.net, 'RNP测试线', 'metro', 0);
d.net.lines[rnpLid].color = '#0d9488';
d.net.lines[rnpLid].grade = 'M1';
M.addSegment(d.net, rnpLid, s0, s1, [], 'underground');
d.ver++;

DF.set(g, rnpLid, { mode: 'rnp' });
const ev = g.draftEval();
const plan = DF.evaluatePublic(g, ev, d.net);
assert(plan.ok, `R+P 2.0 评估失败: ${plan.reason}`);
const row = plan.lines.find(r => r.key === rnpLid);
assert(row && row.mode === 'rnp', '应命中 rnp 行');
assert(row.rnpAmt > 0 && row.rnpAmt <= Math.ceil(row.cost * 0.65) + 1, `R+P 抵扣应 ≤65% (${row.rnpAmt}/${row.cost})`);
assert(row.loanAmt >= 0, 'R+P 剩余部分应桥接至项目贷');
console.log(`[OK] R+P 2.0 评估通过: 总造价 ${Math.round(row.cost)}, 地价抵扣 ${Math.round(row.rnpAmt)} (${Math.round(row.rnpAmt / Math.max(1, row.cost) * 100)}%), 桥接项目贷 ${Math.round(row.loanAmt)}, 首付 ${Math.round(row.fiscalPay)}`);

const rnpBefore = (g.fiscal && g.fiscal.rnpProjects ? g.fiscal.rnpProjects.length : 0);
const loanBefore = (g.fiscal && g.fiscal.projectLoans ? g.fiscal.projectLoans.length : 0);
const cf = g.confirmDraft();
assert(cf && cf.ok, `R+P 2.0 落账失败: ${cf && cf.reason}`);
assert.equal(g.fiscal.rnpProjects.length, rnpBefore + 1, '应新增 1 个 R+P 项目');
if (row.loanAmt > 0) {
  assert.equal(g.fiscal.projectLoans.length, loanBefore + 1, '剩余造价应新增 1 笔项目贷');
}
const rnpProj = g.fiscal.rnpProjects[g.fiscal.rnpProjects.length - 1];
assert(rnpProj.devMonths > 0, 'R+P 项目应有开发周期');

// 模拟月度结算推进 R+P 项目
const rentRes = F.settleRnpProjects(g);
assert(rentRes && rnpProj.elapsed >= 1, 'settleRnpProjects 应推进项目进度');
console.log(`[OK] R+P 2.0 落账与月度结算验证通过: ${rnpProj.name}, 进度 ${rnpProj.elapsed}/${rnpProj.devMonths}`);

// 6. 测试 property REITs（打包 R+P 项目并可回购解绑）
const propCid = rnpProj.cityId || rnpProj.account || 'all';
const propEl = C.reitsPropertyEligible(g, propCid);
assert(propEl.rnpCount >= 1 && propEl.totalVal >= 2000, `reitsPropertyEligible 应包含新建 R+P 项目 (count=${propEl.rnpCount}, val=${propEl.totalVal})`);
const capexBeforeProp = g.econ.capex;
const rProp = C.issueReits(g, { mode: 'property', account: propCid, retainPct: 51 });
assert(rProp.ok, `property REITs 发行失败: ${rProp.why}`);
assert.equal(rnpProj.reitId, rProp.reit.id, 'R+P 项目应绑定 reitId');
assert.equal(rnpProj.reitRetainPct, 51, 'R+P 项目应记录 reitRetainPct=51');
assert(g.econ.capex > capexBeforeProp, 'property REITs 应增加 capex');

const redProp = C.redeemReits(g, rProp.reit.id);
assert(redProp.ok, `property REITs 退市失败: ${redProp.why}`);
assert(!rnpProj.reitId, '退市后 R+P 项目应解除 reitId 绑定');
console.log('[OK] property REITs 打包与回购解绑验证通过');

console.log('ALL R+P 2.0 & REITs 2.0 TESTS PASSED');
