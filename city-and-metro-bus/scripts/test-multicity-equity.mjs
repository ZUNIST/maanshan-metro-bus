// v5.69 回归：多城地图股权投资花费合并多城财政账户支付（余额按原占比分回各城）
// 用法：node scripts/test-multicity-equity.mjs
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
for (const f of [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1])) { await load(f); if (f === 'js/save.js') break; }
const C = c.CM, P = C.Private, M = C.Metro;
const ok = (v, m) => { if (!v) throw new Error('FAIL ' + m); console.log('  ok  ' + m); };

C.useMap('msnj');
const g = C.Game.create({ mode: 'challenge', seed: 20300101 });
const E = g.econ, A = E.cityAccounts;
if (!A || !A.cash.nj || !A.cash.ms) throw new Error('msnj 应有双城账户');
const near = (a, b) => Math.abs(a - b) < 0.05;

// 1) 直接股权投资：active 城市（马鞍山）钱不够，但南京有钱 → 合并账户支付后按原比例分回
const org = P.org(g);
P.ensure(g);
const eq0 = C.Companies.ensureEquity(org);
eq0.govPct = 0; eq0.invested = 0;
for (const id of C.Guangfo.ids) { A.cash[id] = 0; A.capital[id] = 0; }
A.cash.nj = 1000000; A.cash.ms = 100; A.active = 'ms';
E.funds = C.Guangfo.ids.reduce((s, id) => s + A.cash[id], 0); E.capex = 0;
const q = P.equityQuote(g, org.id, 10, { injectCash: true });
ok(q && q.cost > A.cash.ms, '10% 增资报价 ' + Math.round(q.cost) + ' 万 > 当前城市（马鞍山）一般资金 100 万');
const rInv = P.investEquity(g, org.id, 10, { injectCash: true });
ok(rInv && rInv.ok && rInv.govPct === 10, '多城合并账户支付股权投资成功（持股 10%）');
const totalAfter = 1000100 - q.cost;
near(C.Guangfo.ids.reduce((s, id) => s + A.cash[id], 0), totalAfter) && ok(true, '双城现金合计 = 付款前合计 − 出资额');
near(A.cash.ms / A.cash.nj, 100 / 1000000) && ok(true, '剩余各城现金保持付款前比例（马鞍山:南京 = 100:1000000）');
near(E.funds, totalAfter) && ok(true, '总资金 e.funds 与双城现金合计一致');
ok(C.Guangfo.ids.every(id => A.cash[id] >= 0), '各城余额均为正，未出现负财政');

// 2) 新建私铁线的股权投资补差：马鞍山为负、南京充足 → 新规按多城合并账户允许修建，并从合并账户扣款
const org2 = P.org(g);
org2.fin.cash = 100;
for (const id of C.Guangfo.ids) { A.cash[id] = 0; A.capital[id] = 0; }
A.cash.nj = 5000000; A.cash.ms = -2000; A.active = 'nj';
E.funds = C.Guangfo.ids.reduce((s, id) => s + A.cash[id], 0); E.capex = 0;
P.enterPlan(g, org2.id);
const msPts = [];
for (let y = 10; y < g.city.H - 10 && msPts.length < 2; y += 6) {
  for (let x = 10; x < g.city.W - 10 && msPts.length < 2; x += 6) {
    const rg = g.city.regionAt(x + 0.5, y + 0.5);
    if (rg && rg.account === 'ms' && !rg.foreign && !rg.empty && !rg.passOnly && !g.city.cellLocked(y * g.city.W + x)) {
      if (!msPts.length || Math.hypot(x + 0.5 - msPts[0].x, y + 0.5 - msPts[0].y) >= 4) msPts.push({ x: x + 0.5, y: y + 0.5 });
    }
  }
}
ok(msPts.length >= 2, '找到马鞍山境内可建站点');
g.edit(n => {
  const s1 = M.addStation(n, msPts[0].x, msPts[0].y, { type: 'underground', size: 'M' }, g.city);
  const s2 = M.addStation(n, msPts[1].x, msPts[1].y, { type: 'underground', size: 'M' }, g.city);
  const lid = M.newLine(n, P.autoLineName(g, n, org2, 'metro'), 'metro');
  M.addSegment(n, lid, s1, s2, [], 'underground');
});
P.setPlanCoPay(g, 'equity');
const pv = P.evaluateDraft(g, g.draftEval(), g.draft.net, org2);
ok(pv.ok && pv.afford && pv.coPayMode === 'equity' && pv.govUpfront > 0, '股权投资补差在多城合并账户下可负担（需 ' + Math.round(pv.govUpfront) + ' 万）');
const before = { nj: A.cash.nj, ms: A.cash.ms, funds: E.funds, pct: C.Companies.ensureEquity(org2).govPct };
const cf = g.canConfirm();
if (cf.ok) g.confirmDraft();
ok(cf.ok, '确认建设成功（多城合并账户支付股权投资补差）');
near(E.funds, before.funds - pv.govUpfront) && ok(true, '总资金扣除股权投资补差 ' + Math.round(pv.govUpfront) + ' 万');
near(C.Guangfo.ids.reduce((s, id) => s + A.cash[id], 0), E.funds) && ok(true, '各城现金合计与总资金一致');
near(A.cash.nj, before.nj - pv.govUpfront) && ok(true, '由正余额城市（南京）按原比例承担补差，负余额城市不恶化');
const eq2 = C.Companies.ensureEquity(org2);
ok(eq2.govPct > before.pct, '股权投资新线后持股比例上升（' + before.pct + '% → ' + eq2.govPct + '%）');

console.log('PASS multicity equity: 多城财政合并支付股权投资 / 剩余按原比例分回 / 新线股权投资补差同口径');
