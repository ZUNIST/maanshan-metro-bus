'use strict';
// 融合资本引擎（B 金控集团股债联动 + C 都市圈人口财政协同 + A 轨交 REITs 证券化）
// 挂在 g.capital 上，所有操作严格守恒（内部委贷全图总现金不变、REITs 不计负债率、补贴不计债转股估值）。
(function (CM) {
  const U = CM.U;
  const C = CM.Capital = {};
  C.VERSION = 1;

  // 使用 WeakMap 绑定 econ -> game，避免在 g.econ 上挂载 _gameRef 形成循环引用导致月末检查点 JSON.stringify 崩溃
  const _econGame = new WeakMap();
  function bindGame(g) {
    if (g && g.econ) {
      _econGame.set(g.econ, g);
      if (Object.prototype.hasOwnProperty.call(g.econ, '_gameRef')) delete g.econ._gameRef;
    }
  }

  C.DIV_POLICIES = {
    growth:   { id: 'growth',   label: '留存扩线', pct: 0.20, desc: '20% 分红，留存资金供子公司建 TOD 与扩线' },
    balanced: { id: 'balanced', label: '均衡派息', pct: 0.45, desc: '45% 分红，兼顾扩线与母体现金流' },
    cashcow:  { id: 'cashcow',  label: '反哺现金', pct: 0.75, desc: '75% 分红，最大化反哺母体还债与跨城建设' },
  };

  function emptyState() {
    return {
      v: C.VERSION,
      seq: 1,
      interLoans: [],
      convBonds: [],
      reits: [],
      spvs: [],
      cityMetrics: {},
      lastMonth: null,
    };
  }

  C.ensure = function (g) {
    if (!g) return emptyState();
    bindGame(g);
    if (!g.capital || typeof g.capital !== 'object') g.capital = emptyState();
    const s = g.capital;
    if (!Array.isArray(s.interLoans)) s.interLoans = [];
    if (!Array.isArray(s.convBonds)) s.convBonds = [];
    if (!Array.isArray(s.reits)) s.reits = [];
    if (!Array.isArray(s.spvs)) s.spvs = [];
    if (!s.cityMetrics || typeof s.cityMetrics !== 'object') s.cityMetrics = {};
    if (!Number.isInteger(s.seq) || s.seq < 1) s.seq = 1;
    return s;
  };

  function nextId(g, prefix) {
    const s = C.ensure(g);
    const id = prefix + '-' + g.clock.y + '-' + String(s.seq++).padStart(2, '0');
    return id;
  }

  function isMultiCity(g) {
    return !!(g && g.econ && g.econ.cityAccounts && CM.Guangfo && CM.Guangfo.ids && CM.Guangfo.ids.length >= 2);
  }

  function cityIdsOf(g) {
    if (isMultiCity(g)) return CM.Guangfo.ids.slice();
    return ['main'];
  }

  function cityNameOf(g, id) {
    if (isMultiCity(g)) return (CM.Guangfo.names && CM.Guangfo.names[id]) || id;
    return (CM.DATA && CM.DATA.city) || '本城';
  }

  function cashOfCity(g, cid) {
    const E = g.econ;
    if (E.isFree()) return 1e9;
    if (isMultiCity(g)) {
      CM.Guangfo.align(E);
      return E.cityAccounts.cash[cid] || 0;
    }
    return E.funds || 0;
  }

  function addCashCity(g, cid, delta) {
    const E = g.econ;
    if (E.isFree()) return;
    if (isMultiCity(g)) {
      CM.Guangfo.align(E);
      const A = E.cityAccounts;
      if (A.cash[cid] == null) A.cash[cid] = 0;
      A.cash[cid] += delta;
      E.funds += delta;
      // 同步记录 active 之外的变动以防下次 align 被吞掉（保持全城总和与各城现金严格一致）
      const activeId = A.active;
      if (cid !== activeId) {
        // E.funds 已增减 delta，A.cash[cid] 已增减 delta，A.cash[activeId] 不变，对齐差额为 0
      }
    } else {
      E.funds += delta;
    }
  }

  function addCapexCity(g, cid, delta) {
    const E = g.econ;
    if (E.isFree()) return;
    if (isMultiCity(g)) {
      CM.Guangfo.align(E);
      E.cityAccounts.capital[cid] = Math.max(0, (E.cityAccounts.capital[cid] || 0) + delta);
      E.capex = Math.max(0, (E.capex || 0) + delta);
    } else {
      E.capex = Math.max(0, (E.capex || 0) + delta);
    }
  }

  // ---------------- 1. DSCR（偿债覆盖率）与人口信用修正 ----------------
  C.dscr = function (g, entId) {
    if (!g || !g.econ) return 9.99;
    const E = g.econ, s = C.ensure(g);
    const id = String(entId || 'gov');

    // 私铁公司 DSCR
    if (id.startsWith('co:')) {
      const cid = id.slice(3);
      const co = (g.companies || []).find(x => x && String(x.id) === cid);
      if (!co || !co.fin) return 9.99;
      const inCash = Math.max(0, (co.fin.fare || 0) + (co.fin.commerce || 0) + (co.fin.centralMonth || 0) + (co.fin.divRecvMonth || 0));
      const ops = Math.max(0, co.fin.ops || 0);
      let debtSvc = 0;
      if (CM.Private && CM.Private.ensureLoans && CM.Private.loanMonthly) {
        for (const l of CM.Private.ensureLoans(co)) if (!l.done) debtSvc += CM.Private.loanMonthly(l).total || 0;
      }
      for (const cb of s.convBonds) {
        if (cb.status === 'active' && String(cb.coId) === cid) debtSvc += (cb.remaining * cb.rate) / 12;
      }
      if (debtSvc < 0.5) return 9.99;
      return +U.clamp((inCash - ops) / debtSvc, -2, 9.99).toFixed(2);
    }

    // 公营城市账户 DSCR
    const multi = isMultiCity(g);
    const cid = id.startsWith('city:') ? id.slice(5) : (multi ? E.cityAccounts.active : 'main');
    const row = multi ? (E.cityAccounts.cur[cid] || {}) : (E.cur || {});
    const inflow = (row.grant || 0) + (row.fare || 0) + (row.commerce || 0) + (row.divIn || 0) + (row.reward || 0);
    const outflow = (row.ops || 0) + (row.todCost || 0) + (row.railOut || 0);
    const fc = CM.Finance && CM.Finance.forecast ? CM.Finance.forecast(g, 'gov', 1) : [];
    let debtM = (fc && fc[0] ? ((fc[0].interest || 0) + (fc[0].principal || 0)) / 12 : 0);
    if (multi && cid !== 'main') {
      const w = CM.Guangfo.grantWeights ? CM.Guangfo.grantWeights(g.clock.y) : null;
      const sumW = w ? (CM.Guangfo.sum(w) || 1) : 1;
      debtM *= w ? Math.max(0.05, (w[cid] || 0) / sumW) : (1 / CM.Guangfo.ids.length);
    }
    // 加上委贷应付、REITs 派息与 SPV 利息
    for (const l of s.interLoans) {
      if (l.done || l.to !== cid) continue;
      const mP = l.remaining / Math.max(1, l.termMonths - l.paidMonths);
      debtM += mP + (l.remaining * l.rate) / 12;
    }
    for (const r of s.reits) {
      if (r.active && (r.account === cid || (!multi && cid === 'main'))) debtM += r.monthlyDiv || 0;
    }
    for (const sp of s.spvs) {
      if (!sp.active) continue;
      const mem = (sp.members || []).find(m => m.cityId === cid);
      if (mem) debtM += (sp.debt * (mem.pct / 100) * (sp.netRate || 0.0255)) / 12;
    }
    if (CM.Fiscal && CM.Fiscal.pppLiability) {
      debtM += CM.Fiscal.pppLiability(g, multi ? cid : 'all').apM || 0;
    }
    if (CM.Fiscal && CM.Fiscal.loanCommitted) {
      debtM += CM.Fiscal.loanCommitted(g, multi ? cid : 'all') || 0;
    }
    if (debtM < 0.5) return 9.99;
    return +U.clamp((inflow - outflow) / debtM, -2, 9.99).toFixed(2);
  };

  // 母公司（公营主网）是否可为控股私铁提供信用增信担保（DSCR >= 1.35 且持股 >= 51%）
  C.hasParentGuarantee = function (g, co) {
    if (!g || !co || co.kind !== 'private') return false;
    const pct = (co.equity && co.equity.govPct) || 0;
    if (pct < 51) return false;
    const d = C.dscr(g, isMultiCity(g) ? ('city:' + g.econ.cityAccounts.active) : 'gov');
    return d >= 1.35;
  };

  // 由 PopFlow 驱动的城市信用利差修正（正值=更优，降低发债利差）
  C.ratingBonus = function (econ, accountId) {
    const g = (econ && _econGame.get(econ)) || (CM.game && CM.game.econ === econ ? CM.game : null);
    const s = g && g.capital;
    if (!s || !s.cityMetrics) return 0;
    const cid = accountId || (econ.cityAccounts ? econ.cityAccounts.active : 'main');
    const m = s.cityMetrics[cid];
    if (!m || !m.ratingDelta) return 0;
    return m.ratingDelta > 0 ? -0.0025 : 0.0025;
  };

  // ---------------- 2. 跨城内部委贷（总额严格守恒） ----------------
  C.issueInterLoan = function (g, fromId, toId, amount, termMonths) {
    if (!isMultiCity(g)) return { ok: false, why: '仅多城账户地图支持跨城内部委贷' };
    const E = g.econ;
    if (E.isFree()) return { ok: false, why: '自由建造模式无需委贷' };
    if (!fromId || !toId || fromId === toId) return { ok: false, why: '请选择不同的转出与转入城市' };
    amount = Math.round(amount || 0);
    termMonths = termMonths === 60 ? 60 : 36;
    if (!(amount > 0)) return { ok: false, why: '委贷金额必须大于 0' };
    const avail = cashOfCity(g, fromId);
    const maxAmt = Math.floor(Math.max(0, avail) * 0.8);
    if (amount > maxAmt) return { ok: false, why: '超出可用上限（需保留转出城 20% 流动性，上限 ' + U.fmtMoney(maxAmt) + '）' };

    const rate = termMonths > 36 ? 0.0265 : 0.0245;
    addCashCity(g, fromId, -amount);
    addCashCity(g, toId, amount);

    const loan = {
      id: nextId(g, 'IL'),
      from: fromId,
      to: toId,
      principal: amount,
      remaining: amount,
      rate: rate,
      termMonths: termMonths,
      paidMonths: 0,
      startedYm: g.ym ? g.ym() : g.clock.y * 12 + g.clock.m - 1,
      done: false,
    };
    C.ensure(g).interLoans.push(loan);
    E.log('equityOut', 0, 'gen', '跨城内部委贷：' + cityNameOf(g, fromId) + ' → ' + cityNameOf(g, toId) + ' ' + U.fmtMoney(amount) + '（' + (rate * 100).toFixed(2) + '%）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    if (g.touch) g.touch();
    return { ok: true, loan: loan };
  };

  C.repayInterLoan = function (g, loanId) {
    const s = C.ensure(g), E = g.econ;
    const l = s.interLoans.find(x => x && !x.done && x.id === loanId);
    if (!l) return { ok: false, why: '未找到该笔在途委贷' };
    const rem = Math.round(l.remaining);
    if (!E.isFree() && cashOfCity(g, l.to) < rem) return { ok: false, why: cityNameOf(g, l.to) + ' 一般资金不足以提前结清（需 ' + U.fmtMoney(rem) + '）' };
    addCashCity(g, l.to, -rem);
    addCashCity(g, l.from, rem);
    l.remaining = 0; l.done = true;
    if (g.touch) g.touch();
    return { ok: true, paid: rem, loan: l };
  };

  // ---------------- 3. 私铁定向可转债与 8 折自动债转股 ----------------
  C.issueConvBond = function (g, coId, amount, termMonths) {
    const E = g.econ;
    const co = (g.companies || []).find(x => x && String(x.id) === String(coId));
    if (!co || co.kind !== 'private') return { ok: false, why: '仅私铁运营公司支持发行定向可转债' };
    amount = Math.round(amount || 0);
    termMonths = termMonths === 60 ? 60 : 36;
    if (!(amount > 0)) return { ok: false, why: '可转债金额必须大于 0' };
    const cid = isMultiCity(g) ? E.cityAccounts.active : 'main';
    if (!E.isFree() && cashOfCity(g, cid) < amount) return { ok: false, why: '当前账户一般资金不足（需 ' + U.fmtMoney(amount) + '）' };

    addCashCity(g, cid, -amount);
    if (!E.isFree() && E.cur) E.cur.equityOut = (E.cur.equityOut || 0) + amount;
    co.fin = co.fin || { cash: 0, built: 0, lossStreak: 0, distress: false };
    co.fin.cash = (co.fin.cash || 0) + amount;

    const cb = {
      id: nextId(g, 'CB'),
      coId: co.id,
      coName: co.name,
      account: cid,
      principal: amount,
      remaining: amount,
      rate: 0.022,
      termMonths: termMonths,
      paidMonths: 0,
      lossTrigger: 4,
      startedYm: g.ym ? g.ym() : g.clock.y * 12 + g.clock.m - 1,
      status: 'active',
      convertedPct: 0,
    };
    C.ensure(g).convBonds.push(cb);
    E.log('equityOut', -amount, 'gen', '认购定向可转债：' + co.name + ' ' + U.fmtMoney(amount) + '（2.20%，亏损可 8 折转股）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    if (g.touch) g.touch();
    return { ok: true, bond: cb };
  };

  C.convertBond = function (g, cbId) {
    const s = C.ensure(g);
    const cb = s.convBonds.find(x => x && x.status === 'active' && x.id === cbId);
    if (!cb) return { ok: false, why: '未找到该笔在途可转债' };
    const co = (g.companies || []).find(x => x && String(x.id) === String(cb.coId));
    if (!co) return { ok: false, why: '目标公司不存在' };
    co.equity = co.equity || { govPct: 0, invested: 0, divTotal: 0, l2Unlocked: false, l1Boost: 0 };

    // 按剔除国家补贴后的净估值 × 0.80 折价计算转股比例
    let baseVal = 0;
    if (CM.Private && CM.Private.equityQuote) {
      const q = CM.Private.equityQuote(g, co.id, 10, { injectCash: false });
      if (q && q.baseVal > 0) baseVal = q.baseVal;
      else if (q && q.cost > 0) baseVal = q.cost / 0.10;
    }
    if (!(baseVal > 1000)) {
      const netCash = Math.max(0, (co.fin && co.fin.cash || 0) - (co.fin && co.fin.subsidyReserve || 0));
      baseVal = Math.max(20000, netCash * 1.2 + Math.max(0, (co.fin && co.fin.built) || 0) * 0.6);
    }
    const strikeVal = baseVal * 0.80;
    const rawPct = Math.max(1, Math.round((cb.remaining / strikeVal) * 100));
    const room = Math.max(0, 100 - (co.equity.govPct || 0));
    const deltaPct = Math.min(room, rawPct);

    co.equity.govPct = Math.min(100, (co.equity.govPct || 0) + deltaPct);
    co.equity.invested = (co.equity.invested || 0) + cb.remaining;
    if (co.equity.govPct >= 25) co.equity.l2Unlocked = true;

    cb.status = 'converted';
    cb.convertedPct = deltaPct;
    cb.remaining = 0;
    if (g.econ && g.econ.log) {
      g.econ.log('equityOut', 0, 'gen', '定向可转债 8 折转股：' + co.name + '（+' + deltaPct + '% → 持股 ' + co.equity.govPct + '%）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    }
    if (g.touch) g.touch();
    return { ok: true, bond: cb, deltaPct: deltaPct, govPct: co.equity.govPct };
  };

  // ---------------- 4. 控股分红策略投票权（≥51%） ----------------
  C.setDivPolicy = function (g, coId, policy) {
    if (!C.DIV_POLICIES[policy]) return { ok: false, why: '未知的分红策略' };
    const co = (g.companies || []).find(x => x && String(x.id) === String(coId));
    if (!co || (co.kind !== 'private' && co.kind !== 'state_rail')) return { ok: false, why: '未找到目标公司' };
    const pct = (co.equity && co.equity.govPct) || 0;
    if (pct < 51) return { ok: false, why: '需绝对控股（≥51%）后才可决定分红策略（当前 ' + pct + '%）' };
    co.equity.divPolicy = policy;
    if (g.touch) g.touch();
    return { ok: true, policy: policy, def: C.DIV_POLICIES[policy] };
  };

  // ---------------- 5. REITs 2.0（单线项目公司 / 存量公司 / 站城物业 三位一体，兼容旧 station_pool） ----------------
  C.reitsLineCandidates = function (g, accountId) {
    const net = g && g.net, city = g && g.city;
    if (!net || !net.lines) return [];
    const multi = isMultiCity(g);
    const cid = accountId || (multi ? g.econ.cityAccounts.active : 'main');
    const out = [];
    const lines = net.lines;
    const F = CM.Fiscal;
    const activeReitLines = new Set(C.ensure(g).reits.filter(r => r.active && r.lineId).map(r => r.lineId));
    for (const lid in lines) {
      const L = lines[lid];
      if (!L || L.rail) continue;
      const coId = L.owner != null ? L.owner : (L.coId != null ? L.coId : 0);
      if (coId !== 0) continue;
      if (activeReitLines.has(lid)) continue;
      const roi = (F && F.lineRoi) ? F.lineRoi(g, lid) : null;
      if (!roi || roi.lenKm < 0.5) continue;
      if (multi && cid !== 'all' && city && CM.Guangfo && CM.Guangfo.cityAt && net.segments) {
        let hit = false;
        for (const sgId in net.segments) {
          const sg = net.segments[sgId];
          if (sg && sg.line === lid && net.stations[sg.a]) {
            const st = net.stations[sg.a];
            hit = (CM.Guangfo.cityAt(city, st.x, st.y) === cid);
            break;
          }
        }
        if (!hit) continue;
      }
      const sysK = (CM.Metro && CM.Metro.sysOf && CM.Metro.sysOf(L) === 'bus') ? 0.25 : 1.0;
      const baseVal = Math.max(12000, Math.round(roi.lenKm * 6500 * sysK));
      const cfAnnual = Math.max(0, (roi.fareM + Math.max(0, roi.todM) + roi.attrTaxM * 0.22) * 12);
      const val = Math.round(baseVal + cfAnnual * 6.5);
      out.push({
        lineId: lid,
        name: L.name,
        color: L.color || '#2f6fa8',
        ridership: roi.ridership,
        lenKm: roi.lenKm,
        boxNet: roi.boxNet,
        fullNet: roi.fullNet,
        valuation: val,
        maxRaise34: Math.round(val * 0.66),
        maxRaise51: Math.round(val * 0.49),
        estMonthlyDiv: Math.max(50, Math.round((roi.fareM + Math.max(0, roi.todM) - roi.opsM * 0.65) * 0.90)),
      });
    }
    out.sort((a, b) => b.valuation - a.valuation);
    return out;
  };

  C.reitsCompanyCandidates = function (g) {
    const out = [];
    for (const co of (g && g.companies) || []) {
      if (!co || (co.kind !== 'private' && co.kind !== 'state_rail') || co.isReitSpv) continue;
      const eq = co.equity || { govPct: 0 };
      const govPct = eq.govPct || 0;
      if (govPct < 25) continue;
      let val = Math.max(20000, Math.round(((co.fin && co.fin.cash) || 0) * 0.9 + ((co.fin && co.fin.built) || 1) * 35000));
      if (CM.Private && CM.Private.companyValue) {
        try {
          const cv = CM.Private.companyValue(g, co.id);
          if (cv && cv.total > 1000) val = Math.round(cv.total);
        } catch (_) {}
      }
      out.push({
        coId: co.id,
        name: co.name,
        kind: co.kind,
        color: co.color || '#d4537e',
        govPct: govPct,
        valuation: val,
        maxFloatPct: Math.min(49, Math.max(10, Math.floor(govPct - 25))),
      });
    }
    return out;
  };

  C.reitsPropertyEligible = function (g, accountId) {
    const multi = isMultiCity(g);
    const cid = accountId || (multi ? g.econ.cityAccounts.active : 'main');
    const rnpList = (g && g.fiscal && Array.isArray(g.fiscal.rnpProjects)) ? g.fiscal.rnpProjects : [];
    const freeRnp = rnpList.filter(p => p && !p.reitId && (!multi || cid === 'all' || p.cityId === cid));
    const net = g && g.net, city = g && g.city;
    let todCount = 0, todVal = 0;
    if (net && net.stations) {
      for (const sid in net.stations) {
        const st = net.stations[sid];
        if (!st || st.v || !(st.tod >= 2)) continue;
        if (multi && cid !== 'all' && city && CM.Guangfo && CM.Guangfo.cityAt(city, st.x, st.y) !== cid) continue;
        todCount++;
        todVal += st.tod >= 3 ? 28000 : 16000;
      }
    }
    const rnpVal = freeRnp.reduce((s, p) => s + Math.round((p.credit || 0) * 1.15 + (p.rentMature || 0) * 18), 0);
    const totalVal = Math.round(rnpVal + todVal);
    return {
      rnpCount: freeRnp.length,
      rnpIds: freeRnp.map(p => p.id),
      todCount: todCount,
      totalVal: totalVal,
      maxRaise34: Math.round(totalVal * 0.66),
      maxRaise51: Math.round(totalVal * 0.49),
    };
  };

  C.reitsEligible = function (g, accountId) {
    const city = g && g.city, net = g && g.net;
    if (!city || !net || !net.stations) return { assetCount: 0, totalVal: 0, usedVal: 0, availableVal: 0, maxRaise: 0 };
    const multi = isMultiCity(g);
    const cid = accountId || (multi ? g.econ.cityAccounts.active : 'main');
    let count = 0, val = 0;
    for (const sid in net.stations) {
      const st = net.stations[sid];
      if (!st || st.v) continue;
      if (multi && CM.Guangfo.cityAt(city, st.x, st.y) !== cid) continue;
      const todBonus = st.tod ? 18000 : 0;
      const szBase = st.size === 'XL' ? 16000 : (st.size === 'L' ? 11000 : (st.size === 'M' ? 7500 : 4500));
      count++;
      val += szBase + todBonus;
    }
    const usedVal = C.ensure(g).reits
      .filter(r => r.active && r.mode !== 'line_spv' && r.mode !== 'company' && (r.account === cid || !multi))
      .reduce((sum, r) => sum + (r.valuation || 0), 0);
    const avail = Math.max(0, Math.round(val - usedVal));
    return { assetCount: count, totalVal: Math.round(val), usedVal: Math.round(usedVal), availableVal: avail, maxRaise: Math.round(avail * 0.70) };
  };

  C.issueReits = function (g, opts) {
    opts = opts || {};
    const E = g.econ, s = C.ensure(g);
    const multi = isMultiCity(g);
    const cid = opts.account || (multi ? E.cityAccounts.active : 'main');
    const mode = opts.mode || 'station_pool';
    const ym = g.ym ? g.ym() : (g.clock ? g.clock.y * 12 + g.clock.m - 1 : 0);

    if (mode === 'line_spv') {
      const cands = C.reitsLineCandidates(g, multi ? 'all' : 'main');
      const cand = cands.find(x => x.lineId === opts.lineId);
      if (!cand) return { ok: false, why: '该线路暂不可分拆为单线 REITs（须为已运营公营线且未上市）' };
      const retainPct = (opts.retainPct === 34 || opts.retainPct === 51) ? opts.retainPct : 51;
      const floatPct = 100 - retainPct;
      const raiseAmt = Math.round(cand.valuation * (floatPct / 100));
      const reitId = nextId(g, 'REIT');

      let coId = 1;
      if (CM.Companies && CM.Companies.add) {
        coId = CM.Companies.add(g, cand.name + '·REITs');
        if (coId < 0) return { ok: false, why: '公司数量已达上限' };
      } else {
        coId = (g.companies || []).reduce((m, c) => Math.max(m, (c && c.id) || 0), 0) + 1;
        g.companies.push({ id: coId, name: cand.name + '·REITs', color: cand.color });
      }
      const spvCo = (g.companies || []).find(c => c && c.id === coId);
      if (spvCo) {
        spvCo.kind = 'private';
        spvCo.isReitSpv = true;
        spvCo.reitId = reitId;
        spvCo.color = cand.color || '#2a9d8f';
        spvCo.fin = { cash: Math.round(cand.valuation * 0.05), built: 1, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, loans: [] };
        spvCo.equity = { govPct: retainPct, invested: 0, divTotal: 0, divPolicy: 'cashcow', l2Unlocked: true, holders: [] };
      }
      if (g.coRule && CM.Companies && CM.Companies.pairKey) {
        g.coRule.pairs = g.coRule.pairs || {};
        g.coRule.pairs[CM.Companies.pairKey(0, coId)] = 0;
      }
      if (CM.Companies && CM.Companies.assign) {
        CM.Companies.assign(g, cand.lineId, coId);
      } else if (g.net && g.net.lines && g.net.lines[cand.lineId]) {
        g.net.lines[cand.lineId].coId = coId;
        g.net.lines[cand.lineId].owner = coId;
      }
      addCapexCity(g, cid, raiseAmt);
      const reit = {
        id: reitId,
        mode: 'line_spv',
        name: opts.name || (cand.name + ' REITs'),
        account: cid,
        lineId: cand.lineId,
        lineName: cand.name,
        coId: coId,
        retainPct: retainPct,
        floatPct: floatPct,
        valuation: cand.valuation,
        raised: raiseAmt,
        yieldRate: 0,
        monthlyDiv: 0,
        issuedYm: ym,
        active: true,
      };
      s.reits.push(reit);
      E.log('grant', raiseAmt, 'capex', '发行单线 REITs：' + reit.name + '（自持 ' + retainPct + '% · 募资 ' + U.fmtMoney(raiseAmt) + ' · 直通运营）', { y: g.clock.y, m: g.clock.m, d: 1 });
      if (g.touch) g.touch();
      return { ok: true, reit: reit, company: spvCo };
    }

    if (mode === 'company') {
      const cands = C.reitsCompanyCandidates(g);
      const cand = cands.find(x => String(x.coId) === String(opts.coId));
      if (!cand) return { ok: false, why: '该公司暂不可发行 REITs（须持股 ≥25% 且非已有单线 SPV）' };
      const sellPct = Math.min(cand.maxFloatPct, Math.max(10, Math.round(Number(opts.floatPct) || 20)));
      const raiseAmt = Math.round(cand.valuation * (sellPct / 100));
      const co = (g.companies || []).find(x => x && x.id === cand.coId);
      const toCo = opts.target === 'co';
      if (toCo && co && co.fin) {
        co.fin.cash = (co.fin.cash || 0) + raiseAmt;
      } else {
        addCapexCity(g, cid, raiseAmt);
        if (co && co.equity) co.equity.govPct = Math.max(10, Math.round((co.equity.govPct - sellPct) * 100) / 100);
      }
      const reit = {
        id: nextId(g, 'REIT'),
        mode: 'company',
        name: opts.name || (cand.name + ' 组合 REITs'),
        account: cid,
        coId: cand.coId,
        target: toCo ? 'co' : 'gov',
        retainPct: co && co.equity ? co.equity.govPct : cand.govPct,
        floatPct: sellPct,
        valuation: cand.valuation,
        raised: raiseAmt,
        yieldRate: 0,
        monthlyDiv: 0,
        issuedYm: ym,
        active: true,
      };
      s.reits.push(reit);
      E.log('grant', raiseAmt, toCo ? 'gen' : 'capex', '发行公司 REITs：' + reit.name + '（流通 ' + sellPct + '% · ' + (toCo ? '资金注入公司扩线' : '回笼至公营专项') + '）', { y: g.clock.y, m: g.clock.m, d: 1 });
      if (g.touch) g.touch();
      return { ok: true, reit: reit };
    }

    if (mode === 'property') {
      const el = C.reitsPropertyEligible(g, cid);
      if (el.totalVal < 2000) return { ok: false, why: '暂无足够可打包的 R+P 站城项目或 Lv.2+ TOD 物业' };
      const retainPct = (opts.retainPct === 34 || opts.retainPct === 51) ? opts.retainPct : 51;
      const floatPct = 100 - retainPct;
      const raiseAmt = Math.round(el.totalVal * (floatPct / 100));
      const reitId = nextId(g, 'REIT');
      if (g.fiscal && Array.isArray(g.fiscal.rnpProjects)) {
        for (const p of g.fiscal.rnpProjects) {
          if (p && el.rnpIds.indexOf(p.id) >= 0) {
            p.reitId = reitId;
            p.reitRetainPct = retainPct;
          }
        }
      }
      addCapexCity(g, cid, raiseAmt);
      const reit = {
        id: reitId,
        mode: 'property',
        name: opts.name || (cityNameOf(g, cid) + '站城物业 REITs'),
        account: cid,
        rnpIds: el.rnpIds.slice(),
        todCount: el.todCount,
        retainPct: retainPct,
        floatPct: floatPct,
        valuation: el.totalVal,
        raised: raiseAmt,
        yieldRate: 0,
        monthlyDiv: 0,
        issuedYm: ym,
        active: true,
      };
      s.reits.push(reit);
      E.log('grant', raiseAmt, 'capex', '发行站城物业 REITs：' + reit.name + '（含 ' + el.rnpIds.length + ' 项 R+P / ' + el.todCount + ' 座成熟 TOD）', { y: g.clock.y, m: g.clock.m, d: 1 });
      if (g.touch) g.touch();
      return { ok: true, reit: reit };
    }

    const el = C.reitsEligible(g, cid);
    if (el.maxRaise < 1000) return { ok: false, why: '可打包的成熟车站/TOD 资产估值不足（至少需可融 1,000 万元）' };
    const wantRaise = opts.amount ? Math.min(el.maxRaise, Math.round(opts.amount)) : el.maxRaise;
    const packVal = Math.round(wantRaise / 0.70);
    const yieldRate = 0.042;
    const monthlyDiv = Math.round(wantRaise * yieldRate / 12);

    addCapexCity(g, cid, wantRaise);
    const reit = {
      id: nextId(g, 'REIT'),
      mode: 'station_pool',
      name: opts.name || (cityNameOf(g, cid) + '轨交枢纽 REITs'),
      account: cid,
      assetCount: el.assetCount,
      valuation: packVal,
      raised: wantRaise,
      yieldRate: yieldRate,
      monthlyDiv: monthlyDiv,
      issuedYm: g.ym ? g.ym() : g.clock.y * 12 + g.clock.m - 1,
      active: true,
    };
    C.ensure(g).reits.push(reit);
    E.log('grant', wantRaise, 'gen', '发行轨交 REITs 盘活资产：' + reit.name + '（入专项户，不计负债率，年化派息 4.2%）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    if (g.touch) g.touch();
    return { ok: true, reit: reit };
  };

  C.redeemReits = function (g, reitId) {
    const s = C.ensure(g), E = g.econ;
    const r = s.reits.find(x => x && x.active && x.id === reitId);
    if (!r) return { ok: false, why: '未找到该在途 REITs 产品' };
    const cost = Math.round(r.raised * 1.02);
    if (!E.isFree() && cashOfCity(g, r.account) < cost) return { ok: false, why: '一般资金不足以赎回（需 ' + U.fmtMoney(cost) + '）' };
    addCashCity(g, r.account, -cost);
    if (r.mode === 'line_spv' && r.lineId) {
      if (CM.Companies && CM.Companies.assign) CM.Companies.assign(g, r.lineId, 0);
      else if (g.net && g.net.lines && g.net.lines[r.lineId]) { g.net.lines[r.lineId].coId = 0; g.net.lines[r.lineId].owner = 0; }
      if (r.coId != null && CM.Companies && CM.Companies.remove) CM.Companies.remove(g, r.coId);
    } else if (r.mode === 'company' && r.coId != null && r.target !== 'co') {
      const co = (g.companies || []).find(x => x && x.id === r.coId);
      if (co && co.equity) co.equity.govPct = Math.min(100, Math.round((co.equity.govPct + (r.floatPct || 0)) * 100) / 100);
    } else if (r.mode === 'property' && g.fiscal && Array.isArray(g.fiscal.rnpProjects)) {
      for (const p of g.fiscal.rnpProjects) {
        if (p && p.reitId === r.id) { p.reitId = null; p.reitRetainPct = 100; }
      }
    }
    r.active = false;
    E.log('equityOut', -cost, 'gen', '赎回轨交 REITs：' + r.name + '（终止月度派息）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    if (g.touch) g.touch();
    return { ok: true, reit: r, cost: cost };
  };

  // ---------------- 6. 跨城联合体 SPV（享受 25% 都市圈协同贴息） ----------------
  C.createSpv = function (g, opts) {
    if (!isMultiCity(g)) return { ok: false, why: '仅多城账户地图支持设立跨城联合体 SPV' };
    const E = g.econ;
    opts = opts || {};
    const ids = CM.Guangfo.ids;
    const members = Array.isArray(opts.members) && opts.members.length >= 2
      ? opts.members
      : ids.map((cid, i) => ({ cityId: cid, pct: i === 0 ? (100 - (ids.length - 1) * Math.floor(100 / ids.length)) : Math.floor(100 / ids.length) }));
    const capital = Math.round(opts.capital || 20000);
    const debt = Math.round(opts.debt || capital * 2);
    if (!(capital > 0 && debt >= 0)) return { ok: false, why: 'SPV 资本金必须大于 0' };

    // 检查各参与城市一般资金是否足够
    for (const m of members) {
      const share = Math.round(capital * (m.pct / 100));
      if (!E.isFree() && cashOfCity(g, m.cityId) < share) {
        return { ok: false, why: cityNameOf(g, m.cityId) + ' 一般资金不足支付 SPV 资本金（需 ' + U.fmtMoney(share) + '）' };
      }
    }
    for (const m of members) {
      const shareCap = Math.round(capital * (m.pct / 100));
      const shareDebt = Math.round(debt * (m.pct / 100));
      addCashCity(g, m.cityId, -shareCap);
      addCapexCity(g, m.cityId, shareCap + shareDebt);
    }

    const baseRate = 0.034, subsidyRate = 0.25, netRate = +(baseRate * (1 - subsidyRate)).toFixed(4);
    const spv = {
      id: nextId(g, 'SPV'),
      name: opts.name || (CM.Guangfo.tabLabel().replace('账户', '') + '跨城联合体 SPV'),
      members: members,
      capital: capital,
      debt: debt,
      subsidyRate: subsidyRate,
      netRate: netRate,
      issuedYm: g.ym ? g.ym() : g.clock.y * 12 + g.clock.m - 1,
      active: true,
    };
    C.ensure(g).spvs.push(spv);
    E.log('grant', debt, 'gen', '设立跨城联合体 SPV：' + spv.name + '（享 25% 都市圈贴息，净年息 ' + (netRate * 100).toFixed(2) + '%）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    if (g.touch) g.touch();
    return { ok: true, spv: spv };
  };

  // ---------------- 7. 月度结算：人口税基传导 + 委贷/可转债/REITs/SPV ----------------
  C.monthly = function (g) {
    if (!g || !g.econ) return null;
    const s = C.ensure(g), E = g.econ;
    bindGame(g);
    const multi = isMultiCity(g);
    const ids = cityIdsOf(g);

    // A. 更新 PopFlow 人口流动 → 税基红利与信用评级修正
    const pf = g.popFlow && g.popFlow.lastMonth ? g.popFlow.lastMonth : null;
    for (const cid of ids) {
      const prev = s.cityMetrics[cid] || { popCumNet: 0, taxBonus: 0, ratingDelta: 0, dscr: 9.99, monthlyTaxGrant: 0 };
      const popNetM = (pf && pf.cityNet && Number.isFinite(pf.cityNet[cid])) ? pf.cityNet[cid] : 0;
      const popCum = (prev.popCumNet || 0) + popNetM;
      const popBase = (pf && pf.cityPop && pf.cityPop[cid] > 0) ? pf.cityPop[cid] : Math.max(100000, g.city ? g.city.totals().pop : 1000000);
      const flowPct = popCum / popBase; // 累计净流入占城市人口比例
      const taxBonus = +U.clamp(flowPct * 12, -0.02, 0.06).toFixed(4); // -2% ~ +6%
      const ratingDelta = flowPct >= 0.004 ? 1 : (flowPct <= -0.008 ? -1 : 0);

      // 人口净流入带来的温和额外税基红利（封顶保护经济平衡）
      let taxGrant = 0;
      if (popNetM > 0 && !E.isFree()) {
        taxGrant = Math.min(2500, Math.round(popNetM * 0.12)); // 每净流入 1 万人 ≈ +1200 万/月税基活力
        if (taxGrant > 0) {
          addCashCity(g, cid, taxGrant);
          if (E.cur) E.cur.grant = (E.cur.grant || 0) + taxGrant;
        }
      }
      s.cityMetrics[cid] = {
        popNetMonth: Math.round(popNetM),
        popCumNet: Math.round(popCum),
        taxBonus: taxBonus,
        ratingDelta: ratingDelta,
        dscr: C.dscr(g, multi ? ('city:' + cid) : 'gov'),
        monthlyTaxGrant: taxGrant,
      };
    }

    // B. 跨城内部委贷月度还本付息（借入城 -> 借出城，严格守恒）
    let ilPaid = 0;
    for (const l of s.interLoans) {
      if (l.done || !(l.remaining > 0.5)) continue;
      const leftM = Math.max(1, l.termMonths - l.paidMonths);
      const mp = Math.min(l.remaining, l.remaining / leftM);
      const mi = (l.remaining * l.rate) / 12;
      const tot = mp + mi;
      if (!E.isFree()) {
        addCashCity(g, l.to, -tot);
        addCashCity(g, l.from, tot);
      }
      l.remaining = Math.max(0, l.remaining - mp);
      l.paidMonths++;
      ilPaid += tot;
      if (l.remaining <= 0.5 || l.paidMonths >= l.termMonths) { l.remaining = 0; l.done = true; }
    }

    // C. 私铁定向可转债月息 & 亏损触发自动 8 折转股
    let cbInt = 0, cbAuto = 0;
    for (const cb of s.convBonds) {
      if (cb.status !== 'active') continue;
      const co = (g.companies || []).find(x => x && String(x.id) === String(cb.coId));
      if (!co || !co.fin) continue;
      const mi = (cb.remaining * cb.rate) / 12;
      if ((co.fin.cash || 0) >= mi) {
        co.fin.cash -= mi;
        addCashCity(g, cb.account || (multi ? E.cityAccounts.active : 'main'), mi);
        cbInt += mi;
      }
      cb.paidMonths++;
      const trigger = (co.fin.lossStreak || 0) >= (cb.lossTrigger || 4) || cb.paidMonths >= cb.termMonths;
      if (trigger) {
        const res = C.convertBond(g, cb.id);
        if (res && res.ok) cbAuto++;
      }
    }

    // D. 轨交 REITs 月度派息（仅旧版 station_pool 从一般财政扣固定息；单线/公司/物业均由底层现金流真实分红）
    let reitDiv = 0;
    for (const r of s.reits) {
      if (!r.active) continue;
      if (r.mode === 'line_spv' || r.mode === 'company' || r.mode === 'property') continue;
      const d = r.monthlyDiv || Math.round(r.raised * r.yieldRate / 12);
      if (!E.isFree() && d > 0) {
        addCashCity(g, r.account, -d);
        if (E.cur) E.cur.interest = (E.cur.interest || 0) + d;
      }
      reitDiv += d;
    }

    // E. 跨城联合体 SPV 月度贴息后利息
    let spvInt = 0;
    for (const sp of s.spvs) {
      if (!sp.active || !(sp.debt > 0)) continue;
      const totI = (sp.debt * (sp.netRate || 0.0255)) / 12;
      if (!E.isFree() && totI > 0) {
        for (const m of (sp.members || [])) {
          const part = totI * (m.pct / 100);
          addCashCity(g, m.cityId, -part);
          if (E.cur) E.cur.interest = (E.cur.interest || 0) + part;
        }
      }
      spvInt += totI;
    }

    s.lastMonth = { y: g.clock.y, m: g.clock.m, ilPaid: Math.round(ilPaid), cbInt: Math.round(cbInt), cbAuto: cbAuto, reitDiv: Math.round(reitDiv), spvInt: Math.round(spvInt) };
    return s.lastMonth;
  };

  C.summary = function (g) {
    const s = C.ensure(g);
    const activeReits = s.reits.filter(r => r.active);
    const activeIL = s.interLoans.filter(l => !l.done);
    const activeCB = s.convBonds.filter(b => b.status === 'active');
    const activeSpv = s.spvs.filter(x => x.active);
    return {
      reitsRaised: activeReits.reduce((sum, r) => sum + (r.raised || 0), 0),
      reitsCount: activeReits.length,
      interLoanBal: activeIL.reduce((sum, l) => sum + (l.remaining || 0), 0),
      interLoanCount: activeIL.length,
      convBondBal: activeCB.reduce((sum, b) => sum + (b.remaining || 0), 0),
      convBondCount: activeCB.length,
      spvDebt: activeSpv.reduce((sum, x) => sum + (x.debt || 0), 0),
      spvCount: activeSpv.length,
    };
  };

  C.snapshot = function (g) {
    if (!g || !g.capital) return undefined;
    return JSON.parse(JSON.stringify(g.capital));
  };

  C.restore = function (g, data) {
    if (!g || !data) return;
    g.capital = JSON.parse(JSON.stringify(data));
    C.ensure(g);
    bindGame(g);
  };
})(window.CM);
