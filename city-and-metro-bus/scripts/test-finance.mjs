// v5.69 回归：统一融资层（公营债券 + 私铁贷款）与私铁融资重置
// 用法：node scripts/test-finance.mjs
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
for (const f of [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1])) { await load(f); if (f === 'js/save.js') break; }
const C = c.CM, P = C.Private, F = C.Finance;
const ok = (v, m) => { if (!v) throw new Error('FAIL ' + m); console.log('  ok  ' + m); };
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

C.useMap('msnj2027');
const g = C.Game.create({ mode: 'challenge', seed: 20270101 });
const E = g.econ;
ok(F && C.Companies, '统一融资层 CM.Finance 已随游戏加载');

// 1) 公营主体：评级/额度 + 发债 + 台账 + 提前还款
const pub = F.entity(g, 'gov');
const pc = F.credit(g, 'gov');
ok(pc.limit > 0 && pc.room > 0 && pc.grade, '公营主网信用评级 ' + pc.grade + '，额度 ' + Math.round(pc.limit) + ' 万，可用 ' + Math.round(pc.room));
const b0 = E.bonds.length, capex0 = E.capex;
const amt = Math.min(5000, Math.max(1000, Math.floor(pc.room * 0.1)));
const rb = F.borrow(g, 'gov', 'local', amt, { term: 3 });
ok(rb.ok && E.bonds.length === b0 + 1, '公营主网经统一接口发行地方一般债 ' + amt + ' 万');
ok(near(E.capex, capex0 + amt) && near(F.debtTotal(g, 'gov'), rb.bond.amount), '募集进入建设专项资金并计入统一债务台账');
const plist = F.list(g, 'gov');
ok(plist.some(x => x.id === rb.bond.id && x.system === 'public' && x.remaining === amt), 'F.list 返回规范化的公营债券台账');
const rp = F.repay(g, 'gov', rb.bond.id, Math.min(100, amt));
ok(rp.ok && near(rb.bond.remaining, amt - rp.paid), '经统一接口提前偿还公营债券 ' + rp.paid + ' 万');
ok(Array.isArray(F.forecast(g, 'gov', 10)) && F.forecast(g, 'gov', 10).length === 10, '公营 10 年偿债预测可用');

// 2) 私铁主体：显式借款、报价与评级一致、台账、提前还款、展期
const org = P.org(g);
P.ensure(g);
org.fin.loans = []; org.fin.loanSeq = 1; org.fin.cash = 10000;
const ent = 'co:' + org.id;
const cr0 = F.credit(g, ent);
ok(cr0.limit > 0 && cr0.room > 0 && cr0.grade, '私铁信用评级 ' + cr0.grade + '，授信 ' + Math.round(cr0.limit) + ' 万，可用 ' + Math.round(cr0.room));
const q = F.quote(g, ent, 'working');
ok(q.ok && q.rate > 0 && q.termMonths === 36, '私铁贷款利率报价 ' + (q.rate * 100).toFixed(2) + '% / ' + q.termMonths + ' 个月');
const lamt = Math.min(20000, Math.floor(cr0.room * 0.2));
const cash0 = org.fin.cash;
const lb = F.borrow(g, ent, 'working', lamt, {});
ok(lb.ok && near(lb.loan.rate, q.rate) && near(org.fin.cash, cash0 + lamt), '显式借入流动周转贷 ' + lamt + ' 万（利率与报价一致，现金到账）');
const llist = F.list(g, ent).filter(x => !x.done);
ok(llist.length === 1 && llist[0].system === 'private' && near(llist[0].monthly, P.loanMonthly(lb.loan).total), 'F.list 返回规范化的私铁贷款台账');

// 3) 月度还本付息：按合同扣息与本金；现金充裕不会自动提前还款
org.fin.cash = 9999999;
const rem0 = lb.loan.remaining, pm0 = lb.loan.paidMonths;
const plan0 = P.loanMonthly(lb.loan);
P.serviceLoans(g, org);
ok(lb.loan.paidMonths === pm0 + 1 && near(lb.loan.remaining, rem0 - plan0.principal), '月度按合同偿还本金（流动周转贷无宽限期）');
ok(near(org.fin.cash, 9999999 - plan0.total), '现金充裕时不再自动提前还款（仅扣当月合同应还本息）');

// 3b) 银团建设贷宽限期（12 个月）内只付息、本金不变
org.fin.loans = []; org.fin.loanSeq = 1; org.fin.cash = 50000;
const lg = F.borrow(g, ent, 'rail', Math.min(50000, Math.floor(F.credit(g, ent).room * 0.2)), {});
org.fin.cash = 9999999;
const lgRem = lg.loan.remaining;
P.serviceLoans(g, org);
ok(lg.ok && lg.loan.paidMonths === 1 && near(lg.loan.remaining, lgRem), '银团建设贷 12 个月宽限期内只付息、本金不变');

// 4) 亏损/现金为负不会自动兜底借「流动周转贷」
org.fin.loans = []; org.fin.cash = -50000;
P.serviceLoans(g, org);
ok(org.fin.loans.length === 0 && !org.fin.loans.some(x => /自动/.test(x.name || '')), '现金为负时不再自动借周转贷（无兜底贷款）');

// 5) 展期置换：0.5% 手续费、按当前评级重定价、期限重置
org.fin.loans = []; org.fin.loanSeq = 1; org.fin.cash = 50000;
const lb2 = F.borrow(g, ent, 'rail', Math.min(50000, Math.floor(F.credit(g, ent).room * 0.3)), {});
ok(lb2.ok, '借入银团建设贷');
const l2 = lb2.loan; l2.paidMonths = 5;
const cashBefore = org.fin.cash;
const rf = F.refinance(g, ent, l2.id, { termMonths: 60 });
ok(rf.ok && l2.termMonths === 60 && l2.paidMonths === 0 && near(rf.rate, P.loanRate(g, org, 'rail')), '展期置换成功（期限 60 个月、重定价 ' + (rf.rate * 100).toFixed(2) + '%）');
ok(near(org.fin.cash, cashBefore - rf.fee) && near(rf.fee, Math.round(l2.remaining * 0.005)), '展期收取 0.5% 手续费 ' + rf.fee + ' 万');

// 6) 显式部分还款
const beforeRepay = { rem: l2.remaining, cash: org.fin.cash };
const rr = F.repay(g, ent, l2.id, 1000);
ok(rr.ok && near(l2.remaining, beforeRepay.rem - rr.paid) && near(org.fin.cash, beforeRepay.cash - rr.paid), '显式部分还款 ' + rr.paid + ' 万');
org.fin.cash = l2.remaining + 10;
const rp2 = F.repay(g, ent, l2.id, l2.remaining);
ok(rp2.ok && l2.done && l2.remaining === 0, '显式还清贷款后标记完成');

// 7) 预测：私铁贷款剩余本金在预测年度内基本回收
org.fin.loans = []; org.fin.loanSeq = 1; org.fin.cash = 50000;
const lb3 = F.borrow(g, ent, 'tod', Math.min(30000, Math.floor(F.credit(g, ent).room * 0.2)), {});
const fc = F.forecast(g, ent, 10);
const fcPrin = fc.reduce((s, r) => s + r.principal, 0);
ok(lb3.ok && fc.length === 10 && fcPrin > 0 && Math.abs(fcPrin - lb3.loan.remaining) <= Math.max(1, lb3.loan.remaining * 0.06), '私铁 10 年偿债预测覆盖剩余本金（' + Math.round(fcPrin) + ' / ' + Math.round(lb3.loan.remaining) + ' 万）');

// 8) 旧存档迁移（幂等）：补齐旧贷款缺失字段，不改变余额、现金与股权
const eqBefore = JSON.parse(JSON.stringify(C.Companies.ensureEquity(org)));
const cashKeep = org.fin.cash, remKeep = lb3.loan.remaining;
org.fin.loans = [{ amount: 8000, remaining: 5000, done: false }];
F.migrate(g);
const mig = org.fin.loans[0];
ok(mig.id && mig.kind === 'rail' && mig.rate > 0 && mig.termMonths === 120 && mig.graceMonths === 12 && near(mig.remaining, 5000), '旧贷款缺字段自动补齐且余额不变');
ok(near(org.fin.cash, cashKeep) && JSON.stringify(C.Companies.ensureEquity(org)) === JSON.stringify(eqBefore), '迁移不改变现金与股权');
F.migrate(g);
ok(org.fin.loans[0].id === mig.id && near(org.fin.loans[0].remaining, 5000), '迁移幂等（重复执行结果一致）');

// 9) 统一主体清单包含公营与可融资私铁
const ents = F.entities(g).map(x => x.id);
ok(ents.includes('gov') && ents.includes(ent), '统一主体清单包含公营主网与私铁公司');
const tot = F.totals(g);
ok(tot.total >= 0 && tot.bonds >= 0 && tot.loans >= 0, '全网未偿债务汇总可用：' + Math.round(tot.total) + ' 万');

console.log('PASS finance: 统一融资层 / 私铁显式借还 / 无自动兜底 / 展期置换 / 旧档迁移');
