'use strict';
// 回归测试：图缘接驳重复显示修复 + 建设草案「按线路融资」（公营 fiscal/bond/ppp/rnp/spv & 私铁混搭）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 静态检查 render.js 已去掉 s.portal && 前置守卫
const renderSrc = fs.readFileSync(path.join(APP, 'js', 'render.js'), 'utf8');
assert(!renderSrc.includes('if (s.portal && serviced && portalA > 0.5 && CM.Fac && CM.Fac.isPortalStation(s)) continue;'),
  'render.js 站点圆绘制仍残留 s.portal && 前置守卫');
assert(!renderSrc.includes('if (s.portal && CM.Fac && CM.Fac.isPortalStation(s)) continue;'),
  'render.js 站名标签仍残留 s.portal && 前置守卫');
console.log('[OK] render.js 图缘接驳口去重守卫检查通过');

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
const M = CM.Metro, DF = CM.DraftFinance;
assert(DF && typeof DF.evaluatePublic === 'function', 'CM.DraftFinance 未挂载');

CM.useMap('msnj2027');
const g = CM.Game.create({ mode: 'challenge', seed: 20270101 });
assert(g.econ && !g.econ.isFree(), '应处于经营挑战模式');

// 3. 验证既有线网图缘站（如合肥·宁合接驳）被 Fac.isPortalStation 准确识别
const portalSt = Object.values(g.net.stations).find(s => /合肥.*接驳/.test(s.name));
assert(portalSt, 'msnj2027 应存在合肥接驳站');
assert.equal(CM.Fac.isPortalStation(portalSt), true, '合肥接驳站应被识别为图缘接驳口车站');
console.log(`[OK] 既有图缘站识别通过: ${portalSt.name} (portal=${!!portalSt.portal}, isPortalStation=true)`);

// 4. 在草案中新建两条公交/地铁测试线，测试公营逐线混搭：A=ppp, B=bond(special)
g.ensureDraft();
const d = g.draft;
const mkNewLine = (name, x0, y0, x1, y1, sys) => {
  const s0 = M.addStation(d.net, x0, y0, { name: name + '甲', size: 'M', type: 'surface', sys }, g.city);
  const s1 = M.addStation(d.net, x1, y1, { name: name + '乙', size: 'M', type: 'surface', sys }, g.city);
  const lid = M.newLine(d.net, name, sys, 0);
  d.net.lines[lid].color = '#e11d48';
  d.net.lines[lid].grade = sys === 'bus' ? 'B3' : 'M1';
  M.addSegment(d.net, lid, s0, s1, [], 'surface');
  d.ver++;
  return lid;
};
const lidA = mkNewLine('测试A线', 260, 300, 268, 300, 'metro');
const lidB = mkNewLine('测试B线', 280, 300, 288, 300, 'metro');

// 设 A=ppp, B=bond(special)
DF.set(g, lidA, { mode: 'ppp' });
DF.set(g, lidB, { mode: 'bond', bondKind: 'special' });

// 确保测试资金充足（或仅够少量财政）
const ev = g.draftEval();
const plan = DF.evaluatePublic(g, ev, d.net);
assert(plan.ok, `评估应通过: ${plan.reason}`);
assert(plan.hasNonFiscal, '应识别存在非财政融资');
const rowA = plan.lines.find(r => r.key === lidA);
const rowB = plan.lines.find(r => r.key === lidB);
assert(rowA && rowA.mode === 'ppp' && rowA.pppApM > 0 && rowA.fiscalPay === 0, 'A线应为 PPP 前期 0 财政');
assert(rowB && rowB.mode === 'bond' && rowB.bondAmt > 0, 'B线应为发债融资');
console.log(`[OK] 公营双线混搭评估通过: A=PPP(月付${Math.round(rowA.pppApM)}), B=专项债(${Math.round(rowB.bondAmt)}, 补差${Math.round(rowB.fiscalPay)})`);

// 5. 测试 R+P 与 SPV 评估
DF.set(g, lidA, { mode: 'rnp' });
DF.set(g, lidB, { mode: 'spv' });
const planRS = DF.evaluatePublic(g, ev, d.net);
const rowR = planRS.lines.find(r => r.key === lidA);
const rowS = planRS.lines.find(r => r.key === lidB);
assert(rowR && rowR.rnpAmt > 0 && rowR.fiscalPay < rowR.cost, '以地补铁应抵扣部分造价');
assert(rowS && rowS.spvCap > 0 && rowS.spvDebt > 0, 'SPV 应拆分 20% 资本金 + 80% 贴息债');
console.log(`[OK] R+P 与 SPV 评估通过: R+P抵扣${Math.round(rowR.rnpAmt)}, SPV资本金${Math.round(rowS.spvCap)}+债${Math.round(rowS.spvDebt)}`);

// 6. 切回 A=ppp, B=bond 执行原子落账 confirmDraft
DF.set(g, lidA, { mode: 'ppp' });
DF.set(g, lidB, { mode: 'bond', bondKind: 'special' });
const bondsBefore = g.econ.bonds.length;
const pppBefore = (g.ppp && g.ppp.contracts ? g.ppp.contracts.length : 0);
const can = g.canConfirm();
assert(can.ok, `确认前校验应通过: ${can.reason}`);
const res = g.confirmDraft();
assert(res && res.ok, `确认建设应成功: ${res && res.reason}`);
assert.equal(g.econ.bonds.length, bondsBefore + 1, '应新增 1 笔专项债');
assert.equal(g.ppp.contracts.length, pppBefore + 1, '应新增 1 份 PPP 合同');
assert.equal(g.net.lines[lidA].funded, 'ppp', 'A线应标记 funded=ppp');
assert(g.net.lines[lidA].owner > 0, 'A线应归属承接私铁/项目公司');
console.log('[OK] 公营双线混搭原子落账验证通过 (PPP合同 + 专项债)');

// 7. 测试私铁模式双线混搭评估
const privOrg = g.companies.find(c => c && c.kind === 'private');
assert(privOrg, 'msnj2027 应存在私铁公司');
CM.Private.enterPlan(g, privOrg.id);
g.ensureDraft();
const d2 = g.draft;
const mkP = (name, x0, y0, x1, y1) => {
  const s0 = M.addStation(d2.net, x0, y0, { name: name + '甲', size: 'M', type: 'surface', sys: 'bus', grade: 'B3' }, g.city);
  const s1 = M.addStation(d2.net, x1, y1, { name: name + '乙', size: 'M', type: 'surface', sys: 'bus', grade: 'B3' }, g.city);
  const lid = M.newLine(d2.net, name, 'bus', privOrg.id);
  d2.net.lines[lid].grade = 'B3';
  M.addSegment(d2.net, lid, s0, s1, [], 'surface');
  d2.ver++;
  return lid;
};
const pl1 = mkP('私铁A线', 260, 310, 268, 310);
const pl2 = mkP('私铁B线', 280, 310, 288, 310);
DF.set(g, pl1, { mode: 'ppp' });
DF.set(g, pl2, { mode: 'loan' });
const pv = DF.evaluatePrivate(g, g.draftEval(), d2.net, privOrg);
assert(pv && Array.isArray(pv.linePlan) && pv.linePlan.length === 2, '私铁草案应生成 2 条逐线补差方案');
console.log('[OK] 私铁双线混搭评估通过');
console.log('ALL DRAFT FINANCE TESTS PASSED');
