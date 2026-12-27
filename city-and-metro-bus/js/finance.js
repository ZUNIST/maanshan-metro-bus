'use strict';
// 统一融资适配层（v5.69 · 方案 B′）
// 将公营主网的债券（g.econ.bonds，4 类工具）与私营铁路的贷款（c.fin.loans，3 类工具）
// 规范成同一套「主体 → 工具 → 额度/评级 → 借/还/展期 → 偿债预测」接口，供「融资中心」与管理动作统一调用；
// 底层仍保留两套原有的结算与存档结构，不搬家、不破坏旧档与已有测试。
(function (CM) {
  const U = CM.U;
  const F = CM.Finance = {};
  F.VERSION = 2;

  F.isPublic = function (ent) { return !!(ent && (ent.kind === 'public' || ent.id === 'gov')); };

  // 融资主体：公营主网/城市财政（'gov'）+ 每家私营铁路/国铁公司（'co:<id>'）
  F.entities = function (g) {
    if (!g) return [];
    const out = [{ id: 'gov', kind: 'public', name: (g.companies && g.companies[0] && g.companies[0].name) || '公营主网', color: '#2b7ea8', company: null }];
    for (const c of (g.companies || [])) {
      if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) continue;
      out.push({ id: 'co:' + c.id, kind: 'company', name: c.name, color: c.color || '#d4537e', company: c });
    }
    return out;
  };
  F.entity = function (g, ent) {
    if (ent && typeof ent === 'object') return ent;
    const id = String(ent == null ? 'gov' : ent);
    const list = F.entities(g);
    return list.find(function (x) { return x.id === id; })
      || list.find(function (x) { return x.company && String(x.company.id) === id; })
      || list.find(function (x) { return x.company && x.company.name === id; })
      || list[0];
  };
  F.company = function (g, ent) {
    const e = F.entity(g, ent);
    if (!e || !e.company) return null;
    return e.company;
  };

  // 统一信用评级：公营看债务/年基础拨款与逾期；私铁看已用授信/授信上限与经营危机
  F.credit = function (g, ent) {
    const e = F.entity(g, ent), E = g && g.econ;
    if (!e || !E) return { grade: '—', spread: 0, color: '#64748b', ratio: 0, limit: 0, used: 0, room: 0, quotaMul: 1, system: 'none' };
    if (F.isPublic(e)) {
      const y = g.clock.y, cr = E.creditProfile(y);
      let limit = 0, room = 0, used = E.debtTotal();
      let account = null;
      if (E.cityAccounts && CM.Guangfo && E.bondView) {
        account = E.cityAccounts.active;
        used = 0;
        for (const k of (CM.Economy.BOND_ORDER || ['local', 'special', 'policy', 'ct'])) {
          const v = E.bondView(k, y, account);
          limit += Math.max(0, v.cap);
          room += Math.max(0, v.room);
          used += Math.max(0, v.out);
        }
        used += CM.Guangfo.overdue(E, account);
      } else {
        for (const k of (CM.Economy.BOND_ORDER || ['local', 'special', 'policy', 'ct'])) {
          limit += Math.max(0, E.bondCap(k, y));
          room += Math.max(0, E.bondRoom(k, y));
        }
      }
      return { grade: cr.grade, spread: cr.spread, color: cr.color, ratio: cr.ratio, quotaMul: cr.quotaMul,
        limit: limit, used: used, room: room, system: 'public', account: account,
        accountName: account && CM.Guangfo ? (CM.Guangfo.names[account] || account) : null,
        overdueMonths: E.overdueMonths || 0, block: E.canBorrow() ? null : '当前模式不可融资' };
    }
    const c = e.company;
    if (!c || c.kind !== 'private') {
      return { grade: '—', spread: 0, color: '#64748b', ratio: 0, limit: 0, used: 0, room: 0, quotaMul: 0, system: 'none', block: '国铁不参与商业融资' };
    }
    const p = CM.Private && CM.Private.creditProfile ? CM.Private.creditProfile(g, c)
      : { grade: 'A', spread: 0.01, color: '#c0461a', ratio: 0, limit: 0, used: 0, room: 0, quotaMul: 0.6, distress: false };
    return Object.assign({ system: 'private' }, p);
  };

  // 工具定义（供界面与工具提示）
  F.publicKinds = function () {
    const E = CM.Economy, D = E && E.BOND_DEF || {};
    return (E && E.BOND_ORDER || Object.keys(D)).map(function (k) {
      const d = D[k]; return d ? { id: k, name: d.name, desc: d.desc, terms: d.terms, amort: d.amort, grace: d.grace || 0 } : null;
    }).filter(Boolean);
  };
  F.privateKinds = function () {
    const P = CM.Private, D = P && P.LOAN_DEF || {};
    return Object.keys(D).map(function (k) {
      const d = D[k];
      return { id: k, name: d.name, desc: d.desc || '', termMonths: d.termMonths, graceMonths: d.graceMonths || 0, rate: d.rate };
    });
  };

  // 统一利率报价：公营按年期限，私铁按月期限（当前各品种仅一档默认期限）
  F.quote = function (g, ent, kind, opts) {
    const e = F.entity(g, ent);
    if (!e || !g) return null;
    opts = opts || {};
    if (F.isPublic(e)) {
      const E = g.econ, y = g.clock.y, D = CM.Economy.BOND_DEF;
      const k = D && D[kind] ? kind : 'local';
      const term = (opts.term || (D[k].terms && D[k].terms[0]) || 3);
      if (E.bondBlock && E.bondBlock(k)) return { ok: false, error: E.bondBlock(k), kind: k };
      const q = E.bondQuote(k, y, term);
      return { ok: true, kind: k, name: D[k].name, rate: q.rate, parts: q.parts, credit: q.credit,
        term: term, termUnit: '年', amount: Math.max(0, E.bondRoom(k, y)), maxAmount: Math.max(0, E.bondRoom(k, y)),
        amort: D[k].amort, grace: D[k].grace || 0 };
    }
    const c = e.company;
    if (!c || c.kind !== 'private') return { ok: false, error: '国铁不参与商业融资', kind: kind };
    const P = CM.Private, D = P.LOAN_DEF;
    const k = D && D[kind] ? kind : 'rail';
    const def = D[k], cr = P.creditProfile(g, c);
    const rate = P.loanRate(g, c, k);
    const parts = [{ k: 'base', label: def.name + '基准利率', v: def.rate }];
    if (cr.spread !== 0) parts.push({ k: 'credit', label: '信用评级 ' + cr.grade, v: cr.spread });
    return { ok: true, kind: k, name: def.name, rate: rate, parts: parts, credit: cr,
      termMonths: (opts.termMonths > 0 ? Math.round(opts.termMonths) : def.termMonths), termUnit: '月',
      graceMonths: def.graceMonths || 0, amount: cr.room, maxAmount: cr.room };
  };

  // 规范化债务台账：统一返回 { id, system, kind, name, principal, remaining, rate, term, termUnit, grace, paid, monthly, done, overdue, raw }
  F.list = function (g, ent) {
    const e = F.entity(g, ent);
    if (!e || !g) return [];
    if (F.isPublic(e)) {
      const E = g.econ, D = CM.Economy.BOND_DEF;
      return (E.bonds || []).map(function (b) {
        const def = D[b.kind] || D.local || {};
        return { id: b.id, system: 'public', kind: b.kind, name: (def.name || '债券') + ' ' + b.id,
          principal: b.amount || 0, remaining: E.bondRem(b), rate: b.rate || 0,
          term: b.term || 0, termUnit: '年', grace: b.grace || 0, paid: b.paidYears || 0,
          amort: b.amort || def.amort || 'bullet', started: b.issued || null, done: !!b.done,
          overdue: (b.interestArrears || 0) + (b.principalArrears || 0), monthly: 0, raw: b };
      });
    }
    const c = e.company;
    if (!c || c.kind !== 'private' || !CM.Private) return [];
    const P = CM.Private;
    return P.ensureLoans(c).map(function (l) {
      const plan = P.loanMonthly(l);
      return { id: l.id, system: 'private', kind: l.kind, name: l.name || (P.LOAN_DEF[l.kind] || {}).name || '贷款',
        principal: l.amount || 0, remaining: l.remaining || 0, rate: l.rate || 0,
        term: l.termMonths || 0, termUnit: '月', grace: l.graceMonths || 0, paid: l.paidMonths || 0,
        amort: 'equal', startedYm: l.startedYm || 0, done: !!l.done, overdue: 0,
        monthly: plan.total || 0, monthlyInterest: plan.interest || 0, monthlyPrincipal: plan.principal || 0, raw: l };
    });
  };
  F.debtTotal = function (g, ent) {
    const e = F.entity(g, ent);
    if (!e || !g) return 0;
    if (F.isPublic(e)) return g.econ && g.econ.debtTotal ? g.econ.debtTotal() : 0;
    return (e.company && e.company.kind === 'private' && CM.Private) ? CM.Private.debtTotal(e.company) : 0;
  };

  F.borrow = function (g, ent, kind, amount, opts) {
    const e = F.entity(g, ent);
    if (!e || !g) return { ok: false, why: '未找到融资主体' };
    amount = Math.round(amount || 0);
    if (!(amount > 0)) return { ok: false, why: '融资/借款金额必须大于 0' };
    opts = opts || {};
    if (F.isPublic(e)) {
      const E = g.econ, D = CM.Economy.BOND_DEF, k = D[kind] ? kind : 'local';
      const term = opts.term || D[k].terms[0];
      const r = E.issueBond(k, term, amount, { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
      return r && r.ok ? { ok: true, system: 'public', bond: r.bond, amount: amount, rate: r.bond.rate } : { ok: false, why: (r && r.error) || '发行失败' };
    }
    const c = e.company;
    if (!c || c.kind !== 'private') return { ok: false, why: '国铁不参与商业融资' };
    return CM.Private.borrow(g, c, kind, amount, opts);
  };

  F.repay = function (g, ent, id, amount, opts) {
    const e = F.entity(g, ent);
    if (!e || !g) return { ok: false, why: '未找到融资主体' };
    opts = opts || {};
    if (F.isPublic(e)) {
      const r = g.econ.prepayBond(id, amount, { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 }, opts.useCapex);
      return r && r.ok ? { ok: true, paid: r.paid, system: 'public' } : { ok: false, why: (r && r.error) || '还款失败' };
    }
    const c = e.company;
    if (!c || c.kind !== 'private') return { ok: false, why: '国铁不参与商业融资' };
    const r = CM.Private.repayLoan(g, c, id, amount);
    return r && r.ok ? { ok: true, paid: r.paid, system: 'private', loan: r.loan } : { ok: false, why: (r && r.why) || '还款失败' };
  };

  F.refinance = function (g, ent, id, opts) {
    const e = F.entity(g, ent);
    if (!e || !g) return { ok: false, why: '未找到融资主体' };
    opts = opts || {};
    const when = { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 };
    if (F.isPublic(e)) {
      const r = g.econ.refinanceBond(id, opts.term || 10, when, !!opts.toEqual);
      return r && r.ok ? { ok: true, fee: r.fee, system: 'public', bond: r.bond } : { ok: false, why: (r && r.error) || '展期失败' };
    }
    const c = e.company;
    if (!c || c.kind !== 'private') return { ok: false, why: '国铁不参与商业融资' };
    const r = CM.Private.refinanceLoan(g, c, id, opts);
    return r && r.ok ? { ok: true, fee: r.fee, system: 'private', loan: r.loan, rate: r.rate } : { ok: false, why: (r && r.why) || '展期失败' };
  };

  // 未来偿债预测：按年汇总 { y, interest, principal }（不含尚未发生的逾期费用）
  F.forecast = function (g, ent, years) {
    const e = F.entity(g, ent);
    const span = years || 10, y0 = g.clock.y, m0 = g.clock.m, rows = [];
    for (let k = 0; k < span; k++) rows.push({ y: y0 + k, interest: 0, principal: 0 });
    if (!e || !g) return rows;
    if (F.isPublic(e)) {
      if (g.econ && g.econ.debtForecast) return g.econ.debtForecast(y0, m0, span);
      return rows;
    }
    const c = e.company;
    if (!c || c.kind !== 'private' || !CM.Private) return rows;
    const P = CM.Private, startYm = U.ymIndex(y0, m0);
    for (const l of P.ensureLoans(c)) {
      if (!l || l.done || !(l.remaining > 0.5)) continue;
      let left = l.remaining, paid = l.paidMonths || 0;
      const term = Math.max(1, l.termMonths || 12), grace = l.graceMonths || 0, rate = l.rate || 0;
      const monthsLeft = Math.max(0, term - paid);
      for (let step = 1; step <= monthsLeft && left > 0.5; step++) {
        const mi = left * rate / 12;
        let mp = 0;
        if (paid + 1 > grace) {
          const leftM = Math.max(1, term - paid);
          mp = (paid + 1) >= term ? left : left / leftM;
        }
        const idx = Math.floor((startYm + step) / 12) - y0;
        if (idx >= 0 && idx < span) { rows[idx].interest += mi; rows[idx].principal += mp; }
        left = Math.max(0, left - mp);
        paid++;
        if (left <= 0.5) break;
      }
    }
    return rows;
  };

  F.totals = function (g) {
    let pub = 0, priv = 0, loans = 0, bonds = 0;
    for (const ent of F.entities(g)) {
      const cr = F.credit(g, ent);
      if (F.isPublic(ent)) { pub += cr.used || 0; bonds += F.list(g, ent).filter(function (x) { return !x.done; }).length; }
      else if (ent.company && ent.company.kind === 'private') { priv += cr.used || 0; loans += F.list(g, ent).filter(function (x) { return !x.done; }).length; }
    }
    return { publicDebt: pub, privateDebt: priv, total: pub + priv, bonds: bonds, loans: loans };
  };

  // 旧存档迁移（幂等）：补齐私铁贷款缺失字段、重算债务合计；不改变任何既有余额、现金、股权与还款进度
  F.migrate = function (g) {
    if (!g) return;
    if (CM.Companies && CM.Companies.ensure) CM.Companies.ensure(g);
    if (CM.Private && CM.Private.ensureLoans) {
      for (const c of (g.companies || [])) {
        if (!c || c.kind !== 'private') continue;
        if (!c.fin || typeof c.fin !== 'object') continue;
        CM.Private.ensureLoans(c);
        if (c.fin.autoLoan != null) delete c.fin.autoLoan;
        if (c.fin.autoBorrow != null) delete c.fin.autoBorrow;
        if (c.fin.autoRepay != null) delete c.fin.autoRepay;
        c.fin.autoLoans = false;
        if (c.fin.subsidyReserve == null) c.fin.subsidyReserve = Math.min(Math.max(0, c.fin.cash || 0), Math.round((c.fin.centralMonth || 0) * 6));
        if (c.fin.loanOverdue == null) c.fin.loanOverdue = 0;
        if (c.fin.loanOverdueMonths == null) c.fin.loanOverdueMonths = 0;
        if (c.fin.divRecvMonth == null) c.fin.divRecvMonth = 0;
        c.fin.debtTotal = CM.Private.debtTotal(c);
        c.fin.loanVer = F.VERSION;
      }
    }
    // 清理旧存档中已归入公司股权的 funded==='equity' 合同残留的二次分红比例
    if (g.ppp && Array.isArray(g.ppp.contracts)) {
      for (const ct of g.ppp.contracts) {
        if (!ct || ct.funded !== 'equity' || !(ct.equityShare > 0)) continue;
        const org = (g.companies || []).find(function (x) { return x && x.id === ct.orgId; });
        if (org && org.equity && org.equity.govPct > 0) ct.equityShare = 0;
      }
    }
    if (g.econ) {
      if (!Array.isArray(g.econ.bonds)) g.econ.bonds = [];
      if (!g.econ.bondIssued || typeof g.econ.bondIssued !== 'object') g.econ.bondIssued = {};
      g.econ._finVer = F.VERSION;
    }
  };
})(window.CM);
