'use strict';
// 政府与社会资本合作（PPP / VGF / 竞标 / 规划审批 / 绩效考核，v4.04）
// ---------------------------------------------------------------------------
// 支持三类私铁项目提案：
//   1) kind === 'self'：私企全款自建规划许可（零政府付费，地图预览后可批准或否决保留走廊）
//   2) kind === 'vgf' ：联合投资 / 缺口补助（私企先自筹 35%–70% 资本金，显著压低政府可用性付费）
//   3) kind === 'ppp' ：传统 PPP 特许经营（存在多家私企时自动多方竞标，玩家可对比选标）
//
// 合同运行期加入两项绩效挂钩机制：
//   - 超额盈利分成（Clawback）：当 PPP 线路票款+站商超过运营成本时，50% 超额收益抵扣可用性付费甚至返还财政；
//   - 拥挤服务考核（KPI）：若高峰满载率持续超过 125%，当月可用性付费扣减 15% 违约金。
// 特许期满移交政府时同步清空 L.owner 与列车私营标记，彻底解锁公营编辑权限。
(function (CM) {
  const U = CM.U, R = CM.Companies;
  const P = CM.PPP = {};

  P.CAP_SHARE = 0.12;       // 长期 PPP 可用性付费总额 ≤ 年度财政额度的 12%
  P.CD_MONTHS = 6;          // 公开招标 / 征询冷静期（6 个月）
  P.MAX_BUILDING = 99;      // 不再限制在建条数，仅靠冷静期调控节奏
  P.HAGGLE = 0.10;          // 每次还价降幅 10%
  P.MAX_HAGGLE = 3;         // 最多还价 3 轮
  P.CLAWBACK_SHARE = 0.50;  // PPP 线路盈利时 50% 超额收益归政府抵扣/返还
  P.CROWD_KPI_LF = 1.25;    // 高峰满载率超 125% 触发服务考核扣费
  P.CROWD_KPI_DED = 0.15;   // 拥挤违约扣减 15% 月付

  P.ensure = function (g) {
    if (!g) return null;
    if (!g.ppp) g.ppp = {};
    const s = g.ppp;
    if (!Array.isArray(s.props)) s.props = [];
    if (!Array.isArray(s.contracts)) s.contracts = [];
    if (s.nextId == null) s.nextId = 1;
    if (s.cdUntil == null) s.cdUntil = 0;
    return s;
  };

  // ---------------- 财承 ----------------
  P.capYear = function (g) {
    const E = g && g.econ;
    if (!E || !E.grantFor || (E.isFree && E.isFree())) return 0;
    const q = E.grantFor(g.clock.y, g.clock.m) * 12;
    return Math.max(0, q) * P.CAP_SHARE;
  };
  P.capMonth = function (g) { return P.capYear(g) / 12; };
  P.committed = function (g) {
    const s = P.ensure(g);
    let v = 0;
    for (const c of s.contracts) if (c.state !== 'ended') v += c.apM || 0;
    return v;
  };
  P.headroom = function (g) { return Math.max(0, P.capMonth(g) - P.committed(g)); };
  P.usage = function (g) { const cap = P.capMonth(g); return cap > 0 ? P.committed(g) / cap : 0; };

  P.aiOrg = function (g) {
    return (CM.Private && CM.Private.org) ? (function () { const c = CM.Private.org(g); return c ? c.id : -1; })() : -1;
  };

  // ---------------- 提议：自建规划许可 ----------------
  P.proposeSelf = function (g, orgId, pick) {
    const s = P.ensure(g), PV = CM.Private;
    if (!pick || !pick.route) return { ok: false, why: '无有效走廊' };
    if (s.props.some(function (p) { return p.orgId === orgId; })) return { ok: false, why: '该公司已有待批申请' };
    const route = pick.route, est = pick.est;
    const sys = route.sys || 'metro';
    const centralGrant = Math.round((est.cost || 0) * (PV && PV.centralMatchRate ? PV.centralMatchRate(g) : 0.25));
    const selfEquity = Math.max(0, (est.cost || 0) - centralGrant);
    const buildMonths = (PV && PV.buildMonthsFor) ? PV.buildMonthsFor(g, sys, route.km) : 0;
    const prop = {
      id: s.nextId++, orgId: orgId, ym: g.ym(), kind: 'self',
      route: { pts: route.pts, stations: route.stations, km: route.km, sys: sys, grade: route.grade, type: route.type || 'underground', size: route.size || 'M' },
      bid: {
        capex: est.cost, rawCost: est.rawCost || est.cost, roadDiscount: est.roadDiscount || 0, roadSaved: est.roadSaved || 0,
        onRoad: est.onRoad != null ? est.onRoad : (route.onRoad || 0),
        centralGrant: centralGrant, selfEquity: selfEquity, opexY: est.yearOps, fareY: est.yearFare,
        gap: Math.max(0, est.yearOps - est.yearFare), ask: 0, years: 0,
        cover: est.cover, density: est.density, km: route.km, nst: route.stations.length,
        sys: sys, type: route.type || 'underground', size: route.size || 'M',
      },
      upfront: 0, equityShare: 0, apM: 0, years: 0,
      buildMonths: 0,
      haggle: 0, afford: true,
    };
    s.props.push(prop);
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '收到私营交通自建规划申请',
      desc: R.name(g, orgId) + ' 申请自筹 ' + U.fmtMoney(selfEquity) + '（中央配套 ' + U.fmtMoney(centralGrant) + '）建设 ' + route.km.toFixed(1) + ' km 新线，可在多公司面板预览并核发规划许可。',
    });
    return { ok: true, prop: prop, permit: true };
  };

  // 在提案中切换合作方式（equity 一次性股权投资 / grant 单次建设拨款 / ppp 特许经营 / rnp 以地补铁）
  P.setKind = function (g, prop, kind) {
    if (!prop || prop.kind === 'self') return false;
    const b = prop.bid || {};
    const k = (kind === 'grant' || kind === 'ppp' || kind === 'vgf' || kind === 'rnp') ? kind : 'equity';
    prop.kind = k;
    const E = g && g.econ;
    const freeMode = !E || (E.isFree && E.isFree());
    const activeCash = function () {
      if (freeMode) return Infinity;
      if (E.cityAccounts && CM.Guangfo) { CM.Guangfo.align(E); return E.cityAccounts.cash[E.cityAccounts.active] || 0; }
      return E.funds || 0;
    };
    if (k === 'equity') {
      prop.upfront = prop._equityUpfront != null ? prop._equityUpfront : (b.equityUpfront || 0);
      prop.equityShare = b.equityShare || 0.35;
      prop.apM = 0;
      prop.years = 0;
      prop.afford = freeMode || (activeCash() >= 0 && E.canAffordBuild(prop.upfront));
    } else if (k === 'grant') {
      prop.upfront = prop._grantUpfront != null ? prop._grantUpfront : (b.grantUpfront || 0);
      prop.equityShare = 0;
      prop.apM = 0;
      prop.years = 0;
      prop.afford = freeMode || (activeCash() >= 0 && E.canAffordBuild(prop.upfront));
    } else if (k === 'rnp') {
      const stCnt = (prop.route && prop.route.stations) ? prop.route.stations.length : 0;
      const rawRnp = Math.max(0, Math.round(prop._rnpGrant != null ? prop._rnpGrant : (b.grantUpfront || b.equityUpfront || 0)));
      const capRnp = (CM.Private && CM.Private.rnpCap) ? CM.Private.rnpCap(g, stCnt, b.capex || 0) : rawRnp;
      prop.rnpGrant = Math.min(rawRnp, capRnp);
      prop.upfront = Math.max(0, rawRnp - prop.rnpGrant);
      prop.equityShare = 0;
      prop.apM = 0;
      prop.years = 0;
      prop.afford = stCnt >= 1 && (prop.upfront <= 0 || freeMode || (activeCash() >= 0 && E.canAffordBuild(prop.upfront)));
    } else {
      prop.upfront = 0;
      prop.equityShare = 0;
      prop.apM = prop._pppApM != null ? prop._pppApM : ((b.ask || 0) / 12);
      prop.years = b.years || 25;
      prop.afford = (freeMode || activeCash() >= 0) && prop.apM <= P.headroom(g) + 1e-6;
    }
    return true;
  };

  // ---------------- 提议：公开招标 / 合作项目（仅受冷静期限制，支持三模式切换） ----------------
  P.propose = function (g, orgId, pick, opt) {
    const A = CM.AIRoute, PV = CM.Private;
    const o = opt || {};
    if (!A || !A.choose || !A.bid) return { ok: false, why: '线路生成器不可用' };
    const s = P.ensure(g);
    if (s.props.some(function (p) { return p.kind !== 'self'; })) return { ok: false, why: '已有待批合作/招标项目' };
    if (g.ym() < s.cdUntil) return { ok: false, why: '招标冷静期还有 ' + (s.cdUntil - g.ym()) + ' 个月' };
    const leadOrg = R.get(g, orgId);
    const st = PV && PV.styleOf ? PV.styleOf(leadOrg) : { id: 'trunk', irr: 0.052, sys: 'metro' };
    const wantSys = o.sys || (st.sys && st.sys !== 'auto' ? st.sys : undefined);
    const pick2 = pick || A.choose(g, orgId, { tryN: 8, style: st.id, sys: wantSys });
    if (!pick2 || !pick2.route) return { ok: false, why: '没有值得修的走廊（密度不足或已被覆盖）' };

    const route = pick2.route;
    const rSys = route.sys || 'metro';
    const leadBid = A.bid(g, route, { privateIrr: o.irr != null ? o.irr : st.irr, selfEquity: o.selfEquity || 0 });

    // 多私企竞标：最多取 4 家健康且同制式/综合定位的私企同走廊比价
    const bids = [{
      orgId: orgId, name: R.name(g, orgId), color: R.color(g, orgId),
      style: st.name || '干线地铁', irr: leadBid.irr, selfEquity: leadBid.selfEquity || 0,
      bid: leadBid, apM: leadBid.ask / 12,
      equityUpfront: leadBid.equityUpfront, grantUpfront: leadBid.grantUpfront,
    }];
    if (PV && PV.orgs) {
      for (const rival of PV.orgs(g)) {
        if (bids.length >= 4) break;
        if (rival.id === orgId || (rival.fin && rival.fin.distress)) continue;
        const rst = PV.styleOf(rival);
        if (rst.sys && rst.sys !== 'auto' && rst.sys !== rSys && bids.length >= 2) continue;
        let irrAdj = rst.irr;
        if (rst.id === 'suburb' && route.type !== 'underground') irrAdj -= 0.004;
        if (rst.id === 'trunk' && route.type === 'underground') irrAdj -= 0.003;
        const rCash = rival.fin ? (rival.fin.cash || 0) : 0;
        const rEq = (rCash >= leadBid.netCapex * 0.35) ? Math.min(rCash * 0.50, leadBid.netCapex * 0.45) : 0;
        const rb = A.bid(g, route, { privateIrr: irrAdj, selfEquity: rEq });
        bids.push({
          orgId: rival.id, name: rival.name, color: rival.color,
          style: rst.name, irr: irrAdj, selfEquity: rEq,
          bid: rb, apM: rb.ask / 12,
          equityUpfront: rb.equityUpfront, grantUpfront: rb.grantUpfront,
        });
      }
      bids.sort(function (a, b) { return a.apM - b.apM; });
    }

    const win = bids[0];
    const defKind = (o.kind === 'ppp' || o.kind === 'vgf' || o.kind === 'grant') ? o.kind : 'equity';
    const prop = {
      id: s.nextId++, orgId: win.orgId, ym: g.ym(),
      kind: defKind,
      route: { pts: route.pts, stations: route.stations, km: route.km, sys: rSys, grade: route.grade, type: route.type || 'underground', size: route.size || 'M' },
      bid: win.bid, apM: win.apM, years: win.bid.years,
      buildMonths: 0,
      haggle: 0, bids: bids.length > 1 ? bids : null, bidIdx: 0,
    };
    P.setKind(g, prop, defKind);
    s.props.push(prop);
    return { ok: true, prop: prop };
  };

  // 在竞标提案中切换拟中标方
  P.selectBidder = function (g, prop, idx) {
    if (!prop || !Array.isArray(prop.bids) || idx < 0 || idx >= prop.bids.length) return false;
    const b = prop.bids[idx];
    prop.bidIdx = idx;
    prop.orgId = b.orgId;
    prop.bid = b.bid;
    prop._equityUpfront = null;
    prop._grantUpfront = null;
    prop._pppApM = null;
    prop.haggle = 0;
    P.setKind(g, prop, prop.kind);
    return true;
  };

  P.expire = function (g, ym) {
    const s = P.ensure(g);
    if (!s.props.length) return 0;
    const ttl = (CM.Private && CM.Private.PROP_TTL) || 12;
    const keep = [];
    let gone = 0;
    for (const p of s.props) {
      if (p.ym != null && ym - p.ym >= ttl) {
        gone++;
        if (g.logEvent) g.logEvent({ tag: '经营', title: '私铁撤回项目申请', desc: R.name(g, p.orgId) + ' 的 ' + (p.route.km || 0).toFixed(1) + ' km 提案 ' + ttl + ' 个月未获批，已撤回并转投别处。' });
      } else keep.push(p);
    }
    if (gone) s.props = keep;
    return gone;
  };

  // ---------------- 动态博弈还价（替代旧版确定性漏洞） ----------------
  // 撤回风险随票款覆盖率、已压价轮次升高；存在多家竞标对手时政府筹码更足，风险下降 15%
  P.haggleWalkRisk = function (prop) {
    const cover = (prop && prop.bid && prop.bid.cover) || 0;
    const rounds = (prop && prop.haggle) || 0;
    const hasComp = !!(prop && prop.bids && prop.bids.length > 1);
    return U.clamp((cover - 0.12) * 1.15 + rounds * 0.28 + (hasComp ? -0.15 : 0), 0.08, 0.88);
  };

  P.haggle = function (g, prop) {
    const s = P.ensure(g);
    const i = s.props.indexOf(prop);
    if (i < 0) return { ok: false, why: '项目不存在' };
    if (prop.kind === 'self') return { ok: false, why: '自建项目政府不付费，无需压价' };
    if (prop.haggle >= P.MAX_HAGGLE) return { ok: false, why: '已经压价 ' + P.MAX_HAGGLE + ' 轮，对方达到底线不再让步' };
    const risk = P.haggleWalkRisk(prop);
    // 确定性混合随机：兼顾可复现性与真实谈判不确定性
    const seed = ((prop.id * 2654435761 + (prop.haggle + 1) * 1013904223 + (g.ym ? g.ym() : 0) * 1664525) >>> 0) / 4294967296;
    if (seed < risk) {
      // 若有竞标对手，流标当前方后自动退给次优投标人而非整个项目黄掉！
      if (prop.bids && prop.bids.length > 1) {
        const lostName = R.name(g, prop.orgId);
        prop.bids.splice(prop.bidIdx || 0, 1);
        P.selectBidder(g, prop, 0);
        return { ok: false, switched: true, why: lostName + ' 拒绝继续降价并退出竞标，已自动转由次优方 ' + R.name(g, prop.orgId) + ' 接标' };
      }
      s.props.splice(i, 1);
      return { ok: false, withdrawn: true, why: '谈判破裂：对方撤回提议（撤回风险 ' + Math.round(risk * 100) + '%）' };
    }
    prop.haggle += 1;
    if (prop.kind === 'rnp') {
      prop.rnpGrant = Math.round((prop.rnpGrant || 0) * (1 - P.HAGGLE));
      prop._rnpGrant = prop.rnpGrant;
      prop.afford = (prop.route && prop.route.stations ? prop.route.stations.length : 0) >= 1;
    } else if (prop.kind === 'equity' || prop.kind === 'grant') {
      prop.upfront = Math.round(prop.upfront * (1 - P.HAGGLE));
      if (prop.kind === 'equity') prop._equityUpfront = prop.upfront;
      else prop._grantUpfront = prop.upfront;
      const E = g && g.econ;
      prop.afford = !E || E.isFree() || E.canAffordBuild(prop.upfront);
    } else {
      prop.apM = prop.apM * (1 - P.HAGGLE);
      prop._pppApM = prop.apM;
      prop.bid.ask = prop.bid.ask * (1 - P.HAGGLE);
      if (prop.bids && prop.bids[prop.bidIdx || 0]) prop.bids[prop.bidIdx || 0].apM = prop.apM;
      prop.afford = prop.apM <= P.headroom(g) + 1e-6;
    }
    return { ok: true, prop: prop, risk: risk };
  };

  P.reject = function (g, prop) {
    const s = P.ensure(g);
    const i = s.props.indexOf(prop);
    if (i < 0) return false;
    s.props.splice(i, 1);
    return true;
  };

  // ---------------- 签约 / 核发自建许可 ----------------
  P.sign = function (g, prop) {
    const s = P.ensure(g);
    const i = s.props.indexOf(prop);
    if (i < 0) return { ok: false, why: '项目不存在' };
    const ym = g.ym(), orgId = prop.orgId;
    const orgObj = R.get(g, orgId);
    const E = g.econ;
    const bid = prop.bid || {};

    // 1) 自建规划审批通过 → 直接转私企自建开工
    if (prop.kind === 'self') {
      const needSelf = bid.selfEquity != null ? bid.selfEquity : (bid.capex || 0);
      if (!orgObj || !orgObj.fin || (orgObj.fin.cash || 0) < needSelf) {
        return { ok: false, why: '该私企当前自有资金已不足以自建，请否决后重新评估' };
      }
      s.props.splice(i, 1);
      const r = CM.Private.startSelf(g, orgObj, { route: prop.route, est: { cost: bid.capex } }, ym);
      return { ok: true, self: true, instant: !!(r && r.instant), result: r };
    }

    // 2) 一次性股权投资 / 单次建设拨款（无长期月付）
    const activeCashNow = (function () {
      if (!E || (E.isFree && E.isFree())) return Infinity;
      if (E.cityAccounts && CM.Guangfo) { CM.Guangfo.align(E); return E.cityAccounts.cash[E.cityAccounts.active] || 0; }
      return E.funds || 0;
    })();
    if (prop.kind === 'equity' || prop.kind === 'grant') {
      const upfront = Math.max(0, Math.round(prop.upfront || 0));
      const pooledEq = prop.kind === 'equity' && E && !E.isFree() && E.equityPool && E.cityAccounts && CM.Guangfo;
      if (E && !E.isFree() && (pooledEq ? !E.equityPool(upfront).ok : (activeCashNow < 0 || !E.canAffordBuild(upfront)))) {
        return { ok: false, why: '建设资金不足（禁止负财政出资）：需一次性出资 ' + U.fmtMoney(upfront) };
      }
      if (upfront > 0 && E && !E.isFree()) {
        if (pooledEq && E.spendEquityPooled) {
          const paid = E.spendEquityPooled('equityOut', upfront);
          if (paid && paid.ok === false) return { ok: false, why: paid.why || '可用资金不足' };
          E.log('equityOut', -upfront, 'gen', '私企股权投资：' + R.name(g, orgId), { y: g.clock.y, m: g.clock.m, d: g.clock.d });
        } else {
          E.spendBuild({ construction: upfront }, (prop.kind === 'equity' ? '私企股权投资：' : '私企单次建设拨款：') + R.name(g, orgId), { y: g.clock.y, m: g.clock.m, d: g.clock.d }, true);
        }
      }
      // 股权模式统一折算入公司持股 eq.govPct（由 Private.settle 统一分红，不再在合同层二次分红）
      if (prop.kind === 'equity' && upfront > 0 && orgObj && R.ensureEquity && CM.Private && CM.Private.companyValue) {
        const eq = R.ensureEquity(orgObj);
        const val = CM.Private.companyValue(g, orgObj.id).total || 50000;
        const cur = eq.govPct || 0;
        const postPct = (val * cur / 100 + upfront) / Math.max(1, val + upfront) * 100;
        eq.govPct = U.clamp(Math.round(Math.min(100, postPct) * 100) / 100, 0, 100);
        eq.invested = (eq.invested || 0) + upfront;
        if (orgObj.kind === 'state_rail' && eq.govPct > 25) eq.l2Unlocked = true;
      }
      const cGrant = Math.max(0, Math.round(bid.centralGrant || 0));
      const orgShare = orgObj && orgObj.fin ? Math.min(Math.max(0, orgObj.fin.cash || 0) * 0.40, Math.max(0, (bid.netCapex || bid.capex || 0) - upfront)) : 0;
      if (orgObj && orgObj.fin) {
        orgObj.fin.cash = (orgObj.fin.cash || 0) - orgShare;
        orgObj.fin.centralTotal = (orgObj.fin.centralTotal || 0) + cGrant;
      }
      if (CM.Private && CM.Private.ensure) CM.Private.ensure(g).centralTotal += cGrant;
      const c = {
        id: 'p' + prop.id, title: R.name(g, orgId) + ' · ' + prop.route.km.toFixed(1) + ' km',
        orgId: orgId, apM: 0, ask: 0, years: 0, funded: prop.kind,
        upfront: upfront, equityShare: 0,
        centralGrant: cGrant, sys: prop.route.sys || 'metro',
        route: prop.route, km: prop.route.km, equity: bid.capex || 0, selfEquity: orgShare,
        start: ym, buildMonths: prop.buildMonths, state: 'build',
        lineId: null, paid: upfront, dividendTotal: 0, haggle: prop.haggle,
      };
      s.props.splice(i, 1);
      s.contracts.push(c);
      s.cdUntil = ym + P.CD_MONTHS;
      let instant = false;
      if (c.buildMonths === 0 && P.finish(g, c)) {
        c.state = 'run';
        instant = true;
        if (typeof g.refreshOperations === 'function') g.refreshOperations();
      }
      if (g.logEvent) g.logEvent({
        tag: '建设',
        title: (prop.kind === 'equity' ? '签约股权投资项目' : '批复单次建设拨款') + (instant ? '（立即通车）' : ''),
        desc: c.title + ' 一次性出资 ' + U.fmtMoney(upfront) + '（中央配套 ' + U.fmtMoney(cGrant) + '），0 长期月付；' +
          (instant ? '已立即通车运营。' : ('预计 ' + c.buildMonths + ' 个月后通车。')),
      });
      return { ok: true, instant: instant, contract: c };
    }

    // 2.5) 以地补铁 R+P（授信按站域额度封顶，超出上限的差额仍需财政补足）
    if (prop.kind === 'rnp') {
      const stCnt = (prop.route && prop.route.stations) ? prop.route.stations.length : 0;
      if (stCnt < 1) return { ok: false, why: '「以地补铁」需至少包含 1 座车站用于站域土地授信' };
      const rawRnp = Math.max(0, Math.round(prop.rnpGrant != null ? prop.rnpGrant : (bid.grantUpfront || bid.equityUpfront || 0)));
      const capRnp = (CM.Private && CM.Private.rnpCap) ? CM.Private.rnpCap(g, stCnt, bid.capex || 0) : rawRnp;
      const rnpGrant = Math.min(rawRnp, capRnp);
      const rnpGap = Math.max(0, Math.round(prop.upfront || (rawRnp - rnpGrant)));
      if (rnpGap > 0 && E && !E.isFree()) {
        if (activeCashNow < 0 || !E.canAffordBuild(rnpGap)) {
          return { ok: false, why: '超出以地补铁授信上限，需财政补差 ' + U.fmtMoney(rnpGap) + '，当前资金不足' };
        }
        E.spendBuild({ construction: rnpGap }, '以地补铁超额财政补差：' + R.name(g, orgId), { y: g.clock.y, m: g.clock.m, d: g.clock.d }, true);
      }
      const cGrant = Math.max(0, Math.round(bid.centralGrant || 0));
      const orgShare = orgObj && orgObj.fin ? Math.min(Math.max(0, orgObj.fin.cash || 0) * 0.40, Math.max(0, (bid.netCapex || bid.capex || 0) - rnpGrant - rnpGap)) : 0;
      if (orgObj && orgObj.fin) {
        orgObj.fin.cash = (orgObj.fin.cash || 0) - orgShare;
        orgObj.fin.centralTotal = (orgObj.fin.centralTotal || 0) + cGrant;
        orgObj.fin.rnpCredit = (orgObj.fin.rnpCredit || 0) + rnpGrant;
      }
      if (CM.Private && CM.Private.ensure) CM.Private.ensure(g).centralTotal += cGrant;
      const c = {
        id: 'p' + prop.id, title: R.name(g, orgId) + ' · ' + prop.route.km.toFixed(1) + ' km',
        orgId: orgId, apM: 0, ask: 0, years: 0, funded: 'rnp',
        upfront: rnpGap, equityShare: 0, rnpGrant: rnpGrant,
        centralGrant: cGrant, sys: prop.route.sys || 'metro',
        route: prop.route, km: prop.route.km, equity: bid.capex || 0, selfEquity: orgShare,
        start: ym, buildMonths: prop.buildMonths, state: 'build',
        lineId: null, paid: rnpGap, dividendTotal: 0, haggle: prop.haggle,
      };
      s.props.splice(i, 1);
      s.contracts.push(c);
      s.cdUntil = ym + P.CD_MONTHS;
      let instant = false;
      if (c.buildMonths === 0 && P.finish(g, c)) {
        c.state = 'run';
        instant = true;
        if (typeof g.refreshOperations === 'function') g.refreshOperations();
      }
      if (g.logEvent) g.logEvent({
        tag: '建设',
        title: '批复以地补铁 R+P' + (instant ? '（立即通车）' : ''),
        desc: c.title + ' 本市 0 财政出资，授予私铁站域地价授信 ' + U.fmtMoney(rnpGrant) + '（中央配套 ' + U.fmtMoney(cGrant) + '）。',
      });
      return { ok: true, instant: instant, contract: c };
    }

    // 3) 轻量化 PPP / VGF
    if (E && !E.isFree() && activeCashNow < 0) return { ok: false, why: '当前财政为负，禁止新增 PPP 长期支出' };
    if (prop.apM > P.headroom(g) + 1e-6) return { ok: false, why: '超出财政承受能力（剩余 ' + U.fmtMoney(P.headroom(g)) + '/月）' };
    const selfEq = bid.selfEquity || 0;
    if (selfEq > 0 && orgObj && orgObj.fin) orgObj.fin.cash = (orgObj.fin.cash || 0) - selfEq;
    const cGrant = Math.max(0, Math.round(bid.centralGrant || 0));
    if (orgObj && orgObj.fin) orgObj.fin.centralTotal = (orgObj.fin.centralTotal || 0) + cGrant;
    if (CM.Private && CM.Private.ensure && cGrant > 0) CM.Private.ensure(g).centralTotal += cGrant;

    const funded = selfEq > 0 ? 'vgf' : 'ppp';
    const c = {
      id: 'p' + prop.id, title: R.name(g, orgId) + ' · ' + prop.route.km.toFixed(1) + ' km',
      orgId: orgId, apM: prop.apM, ask: bid.ask, years: prop.years, funded: funded,
      centralGrant: cGrant, sys: prop.route.sys || 'metro',
      route: prop.route, km: prop.route.km, equity: bid.capex, selfEquity: selfEq,
      start: ym, buildMonths: prop.buildMonths, state: 'build',
      lineId: null, paid: 0, clawbackTotal: 0, kpiDedTotal: 0, haggle: prop.haggle,
    };
    s.props.splice(i, 1);
    s.contracts.push(c);
    s.cdUntil = ym + P.CD_MONTHS;
    let instant = false;
    if (c.buildMonths === 0 && P.finish(g, c)) {
      c.state = 'run';
      instant = true;
      if (typeof g.refreshOperations === 'function') g.refreshOperations();
    }
    if (g.logEvent) g.logEvent({
      tag: '建设', title: (funded === 'vgf' ? '签约 VGF 联合投资项目' : '签约轻量化 PPP 项目') + (instant ? '（立即通车）' : ''),
      desc: c.title + '（' + (instant ? '已立即通车' : ('工期 ' + c.buildMonths + ' 个月')) + '），月可用性付费 ' + U.fmtMoney(c.apM) + '。',
    });
    return { ok: true, instant: instant, contract: c };
  };

  // ---------------- 月度：施工完工 + 特许期满移交 + KPI/超额分成结算 ----------------
  P.monthly = function (g) {
    const s = P.ensure(g);
    const ym = g.ym();
    const E = g.econ;
    const F = (CM.Finance && CM.Finance.compute) ? CM.Finance.compute(g) : null;
    const linePnl = new Map();
    if (F && F.ready && F.lines) for (const row of F.lines) linePnl.set(row.lid, row);

    // 清零本月各私企收到的 PPP 实付累计（供 CM.Private.settle 精确入账）
    if (CM.Private && CM.Private.orgs) {
      for (const co of CM.Private.orgs(g)) if (co.fin) co.fin._apPaid = 0;
    }

    for (const c of s.contracts) {
      if (c.state === 'build') {
        if (ym - c.start < c.buildMonths) continue;
        const done = P.finish(g, c);
        if (done) c.state = 'run';
        continue;
      }
      if (c.state === 'run') {
        if (c.funded === 'self' || c.funded === 'grant' || c.funded === 'rnp') continue;
        if (c.funded === 'equity') {
          // 股权分红统一由 Private.settle 按公司 eq.govPct 发放；仅当旧合同无公司持股时才保留兜底
          const orgObjEq = R.get(g, c.orgId);
          if (orgObjEq && orgObjEq.equity && orgObjEq.equity.govPct > 0) continue;
          const lr = c.lineId != null ? linePnl.get(c.lineId) : null;
          if (lr && lr.net > 0.5 && c.equityShare > 0) {
            const div = lr.net * c.equityShare;
            c.dividendTotal = (c.dividendTotal || 0) + div;
            if (orgObjEq && orgObjEq.fin) orgObjEq.fin._apPaid = (orgObjEq.fin._apPaid || 0) - div;
            if (E && !E.isFree()) {
              const coW = (CM.Guangfo && CM.Guangfo.companyWeights) ? CM.Guangfo.companyWeights(g, c.orgId) : null;
              E.income('ppp', div, coW);
              E.log('ppp', div, 'ppp', '股权投资分红：' + c.title, { y: g.clock.y, m: g.clock.m, d: 1 });
            }
          }
          continue;
        }
        if (c.years > 0 && ym - c.start >= c.buildMonths + c.years * 12) {
          c.state = 'ended';
          const L = c.lineId != null && g.net && g.net.lines ? g.net.lines[c.lineId] : null;
          if (L) {
            // 修复旧 Bug：移交政府时同步清空 L.owner 与列车私营标记，彻底解锁编辑权限
            L.owner = 0;
            delete L.funded;
            if (R.lineCo(L) === c.orgId) R.assign(g, c.lineId, 0);
            if (CM.Fleet && CM.Fleet.transferLineTrainsToPublic) CM.Fleet.transferLineTrainsToPublic(g, c.lineId);
          }
          if (g.logEvent) g.logEvent({ tag: '经营', title: '特许经营期满移交', desc: c.title + ' 移交政府，已转入公营线网并解锁编辑与调车权限。' });
          continue;
        }
        // 绩效考核与超额收益分成
        let claw = 0, kpiDed = 0;
        const lr = c.lineId != null ? linePnl.get(c.lineId) : null;
        if (lr && lr.net > 0) claw = lr.net * P.CLAWBACK_SHARE;
        if (c.lineId != null && CM.Fleet && CM.Fleet.lineInfo) {
          const infos = CM.Fleet.lineInfo(g, c.lineId) || [];
          let maxLf = 0;
          for (const inf of infos) for (const pp of (inf.per || [])) if (pp && pp.lf > maxLf) maxLf = pp.lf;
          if (maxLf > P.CROWD_KPI_LF) kpiDed = (c.apM || 0) * P.CROWD_KPI_DED;
        }
        const netPay = (c.apM || 0) - claw - kpiDed;
        c.lastClaw = claw; c.lastKpiDed = kpiDed;
        c.clawbackTotal = (c.clawbackTotal || 0) + claw;
        c.kpiDedTotal = (c.kpiDedTotal || 0) + kpiDed;

        const orgObj = R.get(g, c.orgId);
        if (orgObj && orgObj.fin) orgObj.fin._apPaid = (orgObj.fin._apPaid || 0) + netPay;

        if (E && !E.isFree()) {
          const coW = (CM.Guangfo && CM.Guangfo.companyWeights) ? CM.Guangfo.companyWeights(g, c.orgId) : null;
          if (netPay > 0.01) {
            E.spend('pppOut', netPay, coW);
            const note = (claw > 0.5 || kpiDed > 0.5)
              ? '（抵扣分成 ' + U.fmtMoney(claw) + (kpiDed > 0.5 ? ' / 拥挤考核 ' + U.fmtMoney(kpiDed) : '') + '）' : '';
            E.log('pppOut', -netPay, 'ppp', '可用性付费：' + c.title + note, { y: g.clock.y, m: g.clock.m, d: 1 });
            c.paid = (c.paid || 0) + netPay;
          } else if (netPay < -0.01) {
            const ret = -netPay;
            E.income('ppp', ret, coW);
            E.log('ppp', ret, 'ppp', 'PPP 超额盈利分成返还：' + c.title, { y: g.clock.y, m: g.clock.m, d: 1 });
          }
        }
      }
    }
  };

  // ---------------- 施工完成：写入线网 + 私铁自购初始车队 ----------------
  P.finish = function (g, c) {
    const A = CM.AIRoute;
    if (!A || !A.apply || !c.route) return false;
    const sys = c.route.sys || c.sys || 'metro';
    const baseCol = R.color(g, c.orgId);
    const color = (CM.Metro && CM.Metro.pickSimilarColor) ? CM.Metro.pickSimilarColor(g.net, baseCol, null, c.orgId) : baseCol;
    const orgObj = R.get(g, c.orgId);
    const nm = (CM.Private && CM.Private.autoLineName)
      ? CM.Private.autoLineName(g, g.net, orgObj || { name: R.name(g, c.orgId) }, sys)
      : (sys === 'bus' ? (R.name(g, c.orgId) + ' 1 路') : (sys === 'tram' ? (R.name(g, c.orgId) + ' 有轨 1 号线') : (R.name(g, c.orgId) + ' 1 号线')));
    const r = A.apply(g, {
      ok: true, pts: c.route.pts, stations: c.route.stations, km: c.route.km,
      sys: sys, grade: c.route.grade,
      type: c.route.type || 'underground', size: c.route.size || 'M',
    }, { name: nm, color: color, owner: c.orgId, coId: c.orgId, sys: sys, grade: c.route.grade, type: c.route.type, size: c.route.size });
    if (!r || !r.ok) return false;
    const L = g.net.lines[r.lineId];
    if (L) L.funded = c.funded || 'ppp';
    c.lineId = r.lineId;
    c.lineName = nm;
    // 私营线路自带初配车辆（随工程造价打包，不花玩家一分购车费）
    if (CM.Fleet && CM.Fleet.provisionPrivate) {
      CM.Fleet.provisionPrivate(g, r.lineId, orgObj, { km: c.route.km, charge: false });
    }
    g.netVersion = (g.netVersion || 0) + 1;
    g._pppDirty = true;
    const modeTag = { self: '自建', equity: '股权投资', grant: '单次拨款', vgf: 'VGF 联合', ppp: 'PPP' }[c.funded] || 'PPP';
    if (g.logEvent) g.logEvent({
      tag: '建设', title: '私营交通通车（' + modeTag + '）',
      desc: c.title + ' 建成通车（' + c.route.km.toFixed(1) + ' km，已自动配属初配运力）。',
    });
    return true;
  };

  // ---------------- 面板渲染（仪表盘 / 三模式招标审批 / 10家私企卡片 / 合同进度） ----------------
  P.render = function (self, body, opts) {
    opts = opts || {};
    const g = self.g(), h = U.h;
    R.ensure(g);
    const s = P.ensure(g);
    const PV = CM.Private;
    const rerender = function () { self.renderPage(false); };
    const previewRoute = function (route, title, color) {
      if (!route || !route.pts) return;
      if (typeof self.focusCorridor === 'function') {
        self.focusCorridor(route, title, color);
      } else if (self.R && self.R.setHighlight) {
        self.R.setHighlight({ kind: 'corridor', pts: route.pts, stations: route.stations || [], color: color || '#d4537e', label: title, dur: 15 });
      }
    };
    const sysTag = function (sys) {
      return sys === 'bus' ? { txt: '公共汽车', cls: 'pv-c-bus' }
        : (sys === 'tram' ? { txt: '有轨电车', cls: 'pv-c-tram' } : { txt: '地铁', cls: 'pv-c-trunk' });
    };
    const styleCls = function (id) {
      return ({ trunk: 'pv-c-trunk', suburb: 'pv-c-suburb', tram: 'pv-c-tram', bus: 'pv-c-bus', feeder: 'pv-c-feeder' })[id] || 'pv-c-trunk';
    };

    const cap = P.capMonth(g), used = P.committed(g), left = P.headroom(g);
    const ym = g.ym();
    const cooling = ym < s.cdUntil;
    const privOn = !!(PV && PV.enabled(g));
    if (privOn) PV.org(g);
    const privList = privOn ? PV.orgs(g) : [];
    const ps = privOn ? PV.ensure(g) : { centralTotal: 0 };

    // 统计私营线路分布
    let pMetro = 0, pTram = 0, pBus = 0;
    for (const lid in (g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (!L || L.rail || !privOn || !PV.isPrivate(g, L.owner != null ? L.owner : R.lineCo(L))) continue;
      const ls = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(L) : 'metro';
      if (ls === 'bus') pBus++;
      else if (ls === 'tram') pTram++;
      else pMetro++;
    }

    // 1) 顶部生态总览仪表盘
    const hero = h('div', { class: 'pv-hero' });
    hero.appendChild(h('div', { class: 'row between' },
      h('div', { class: 'row', style: { gap: '6px' } },
        h('b', null, '政企合作与私营交通生态'),
        CM.AIRoute && CM.AIRoute.isSmallCity && CM.AIRoute.isSmallCity(g)
          ? h('span', { class: 'pv-chip pv-c-bus' }, '中小城 · 优先公交/电车') : null),
      h('span', { class: 'pv-chip ' + (cooling ? 'pv-c-warn' : 'pv-c-good') },
        cooling ? ('招标冷静期 ' + (s.cdUntil - ym) + ' 月') : '可随时公开招标')));

    hero.appendChild(h('div', { class: 'pv-stat-grid' },
      h('div', { class: 'pv-stat' },
        h('small', null, '市场化私营主体'),
        h('b', null, privList.length + ' / ' + (PV ? (PV.maxPrivate ? PV.maxPrivate(g) : PV.MAX_PRIVATE) : 10) + ' 家')),
      h('div', { class: 'pv-stat' },
        h('small', null, '私营运营线路'),
        h('b', null, (pMetro + pTram + pBus) + ' 条'),
        h('small', null, '铁' + pMetro + ' · 电' + pTram + ' · 巴' + pBus)),
      h('div', { class: 'pv-stat' },
        h('small', null, '中央财政累计支援'),
        h('b', { style: { color: '#1d4ed8' } }, U.fmtMoney(ps.centralTotal || 0)),
        h('small', null, '不扣本市财政')),
      h('div', { class: 'pv-stat' },
        h('small', null, '长期 PPP 财承余量'),
        h('b', { style: { color: left > 0 ? '#0f7f5c' : '#b42318' } }, U.fmtMoney(left) + '/月'))));

    // 财承条
    const bar = h('div', { class: 'pv-bar' });
    bar.appendChild(h('div', { style: { width: Math.min(100, cap > 0 ? used / cap * 100 : 0).toFixed(1) + '%', background: cap > 0 && used / cap > 0.9 ? '#c0392b' : '#2b7ea8' } }));
    hero.appendChild(bar);
    hero.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
      '注：推荐使用「一次性股权投资」或「单次建设拨款」合作，0 长期月付且不占 PPP 财承；长期 PPP 上限为年度财政 ' + Math.round(P.CAP_SHARE * 100) + '%（' + U.fmtMoney(cap) + '/月）。'));

    // 调控开关：规划模式（手动为主 / 可选后台自动提案） + 自建审批
    const needPermit = !!(g.coRule && g.coRule.selfApproval);
    const autoProp = !!(PV && PV.ensure(g).autoPropose);
    hero.appendChild(h('div', { class: 'pv-ctl-bar' },
      h('span', { class: 'tiny muted' }, '私铁规划模式'),
      h('div', { class: 'seg-ctl sm' },
        h('button', { class: !autoProp ? 'on' : '', onclick: function () { if (PV) PV.ensure(g).autoPropose = false; g.touch(); self.markUnsaved(); rerender(); self.toast('已切换为纯手动规划（后台不再随机发提案）', 'good'); } }, '纯手动规划'),
        h('button', { class: autoProp ? 'on' : '', onclick: function () { if (PV) PV.ensure(g).autoPropose = true; g.touch(); self.markUnsaved(); rerender(); self.toast('已开启后台定期 AI 自动提案', 'info'); } }, '允许后台提案'))));
    hero.appendChild(h('div', { class: 'pv-ctl-bar' },
      h('span', { class: 'tiny muted' }, '私企自建规则'),
      h('div', { class: 'seg-ctl sm' },
        h('button', { class: needPermit ? 'on' : '', onclick: function () { g.coRule.selfApproval = true; g.touch(); self.markUnsaved(); rerender(); self.toast('私企自建需提交规划许可由你审批', 'good'); } }, '需规划审批'),
        h('button', { class: !needPermit ? 'on' : '', onclick: function () { g.coRule.selfApproval = false; g.touch(); self.markUnsaved(); rerender(); self.toast('私企自有资金充足时可自主报建', 'info'); } }, '自由报建'))));
    if (!opts.skipHero) {
      body.appendChild(hero);
    }

    // 2) 待批项目 & 公开征询招标区（置顶高优先级）
    if (s.props.length) {
      for (const prop of s.props.slice()) {
        const b = prop.bid || {};
        const isSelf = prop.kind === 'self';
        const orgColor = R.color(g, prop.orgId);
        const rSys = prop.route.sys || b.sys || 'metro';
        const stg = sysTag(rSys);
        const typeLabel = rSys === 'bus' ? '地面公交走廊' : (rSys === 'tram' ? '地面/专用道电车' : ((CM.CFG && CM.CFG.metro && CM.CFG.metro.typeName && CM.CFG.metro.typeName[b.type || prop.route.type || 'underground']) || '地下'));

        const card = h('div', { class: 'pv-prop-card', style: { borderColor: orgColor } });
        card.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('b', null, R.name(g, prop.orgId) + ' · ' + (prop.route.km || 0).toFixed(1) + ' km'),
            h('span', { class: 'pv-chip ' + stg.cls }, stg.txt),
            h('span', { class: 'pv-chip pv-c-good' }, '⚡ 核准即通车'),
            (b.roadDiscount > 0.01 && b.roadSaved > 0)
              ? h('span', { class: 'pv-chip pv-c-good' }, '🛣 沿路减免 ' + Math.round(b.roadDiscount * 100) + '%（省 ' + U.fmtMoney(b.roadSaved) + '）')
              : null),
          h('span', { class: 'pv-chip ' + (isSelf ? 'pv-c-central' : (prop.afford ? 'pv-c-good' : 'pv-c-bad')) },
            isSelf ? '自建规划审批' : (prop.kind === 'equity' ? '一次性股权投资' : (prop.kind === 'grant' ? '单次建设拨款' : (prop.kind === 'rnp' ? '以地补铁 R+P' : '特许经营 PPP'))))));

        card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '5px' } },
          (prop.route.stations || []).length + ' 站 · ' + typeLabel + ' · ' + (b.size || prop.route.size || 'M') + '型站 · 覆盖 ' + Math.round((b.cover || 0) * 100) + '% · 日密度 ' + Math.round(b.density || 0) + ' 人/km'));

        // 4 种合作方式一键切换（非自建项目）
        if (!isSelf) {
          const eqCost = prop._equityUpfront != null ? prop._equityUpfront : (b.equityUpfront || 0);
          const grCost = prop._grantUpfront != null ? prop._grantUpfront : (b.grantUpfront || 0);
          const pppM = prop._pppApM != null ? prop._pppApM : ((b.ask || 0) / 12);
          const rnpVal = prop._rnpGrant != null ? prop._rnpGrant : (b.grantUpfront || b.equityUpfront || 0);
          card.appendChild(h('div', { class: 'pv-mode-tabs' },
            h('button', { class: 'pv-mode-tab' + (prop.kind === 'equity' ? ' on' : ''), onclick: function () { P.setKind(g, prop, 'equity'); rerender(); } },
              h('b', null, '一次性股权投资'),
              h('small', null, U.fmtMoney(eqCost) + ' · 0月付 · 享' + Math.round((b.equityShare || 0.35) * 100) + '%分红')),
            h('button', { class: 'pv-mode-tab' + (prop.kind === 'grant' ? ' on' : ''), onclick: function () { P.setKind(g, prop, 'grant'); rerender(); } },
              h('b', null, '单次建设拨款'),
              h('small', null, U.fmtMoney(grCost) + ' · 0月付 · 买断不管')),
            h('button', { class: 'pv-mode-tab' + (prop.kind === 'ppp' || prop.kind === 'vgf' ? ' on' : ''), onclick: function () { P.setKind(g, prop, 'ppp'); rerender(); } },
              h('b', null, '轻量化 PPP'),
              h('small', null, '0首付 · ' + U.fmtMoney(pppM) + '/月')),
            h('button', { class: 'pv-mode-tab' + (prop.kind === 'rnp' ? ' on' : ''), onclick: function () { P.setKind(g, prop, 'rnp'); rerender(); } },
              h('b', null, '以地补铁 R+P'),
              h('small', null, '0财政 · 授信 ' + U.fmtMoney(rnpVal)))));
        }

        // 4 格财务对照
        const myCostTxt = isSelf ? '0（私企自筹）'
          : (prop.kind === 'rnp' ? ('0（授信 ' + U.fmtMoney(prop.rnpGrant || 0) + '）')
            : ((prop.kind === 'equity' || prop.kind === 'grant') ? ('一次 ' + U.fmtMoney(prop.upfront || 0)) : (U.fmtMoney(prop.apM || 0) + '/月')));
        card.appendChild(h('div', { class: 'pv-kpi-grid' },
          h('div', { class: 'pv-kpi' }, h('small', null, '工程总造价'), h('b', null, U.fmtMoney(b.capex || 0))),
          h('div', { class: 'pv-kpi' }, h('small', null, '中央财政配套（不扣本市）'), h('b', { style: { color: '#1d4ed8' } }, U.fmtMoney(b.centralGrant || 0))),
          h('div', { class: 'pv-kpi' }, h('small', null, '本市本次出资 / 月付'), h('b', { style: { color: prop.afford ? '#0f7f5c' : '#b42318' } }, myCostTxt)),
          h('div', { class: 'pv-kpi' }, h('small', null, '预估年票款 / 年运营'), h('b', null, U.fmtMoney(b.fareY || 0) + ' / ' + U.fmtMoney(b.opexY || 0)))));

        // 多私企竞标对比网格
        if (prop.bids && prop.bids.length > 1) {
          card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '8px' } }, '共有 ' + prop.bids.length + ' 家私企同走廊竞标（点击切换中标方）：'));
          const grid = h('div', { class: 'pv-bid-grid' });
          prop.bids.forEach(function (it, idx) {
            const on = idx === (prop.bidIdx || 0);
            const priceTxt = prop.kind === 'equity' ? ('股权 ' + U.fmtMoney(it.equityUpfront))
              : (prop.kind === 'grant' ? ('拨款 ' + U.fmtMoney(it.grantUpfront))
                : (prop.kind === 'rnp' ? ('授信 ' + U.fmtMoney(it.grantUpfront || it.equityUpfront || 0))
                  : (U.fmtMoney(it.apM) + '/月')));
            grid.appendChild(h('button', {
              class: 'pv-bid-item' + (on ? ' on' : ''),
              onclick: function () { P.selectBidder(g, prop, idx); rerender(); previewRoute(prop.route, it.name + ' 报价 · ' + prop.route.km.toFixed(1) + ' km', it.color); },
            },
            h('div', { class: 'row between' }, h('b', { class: 'tiny' }, it.name.slice(0, 8)), idx === 0 ? h('span', { class: 'pv-chip pv-c-good' }, '推荐') : null),
            h('div', { class: 'tiny muted', style: { marginTop: '2px' } }, it.style + ' · ' + priceTxt)));
          });
          card.appendChild(grid);
        }

        const approveTxt = isSelf ? (prop.buildMonths === 0 ? '核发许可并立即通车' : '核发规划许可')
          : (prop.kind === 'equity' ? ('出资 ' + U.fmtMoney(prop.upfront || 0) + ' 参股' + (prop.buildMonths === 0 ? '并通车' : ''))
            : (prop.kind === 'grant' ? ('拨款 ' + U.fmtMoney(prop.upfront || 0) + (prop.buildMonths === 0 ? ' 并立即通车' : ' 建设'))
              : (prop.kind === 'rnp' ? ('批准以地补铁（授信 ' + U.fmtMoney(prop.rnpGrant || 0) + '）')
                : ('批准 PPP · ' + U.fmtMoney(prop.apM || 0) + '/月'))));
        const actions = [
          h('button', { class: 'btn sm', onclick: function () {
            previewRoute(prop.route, R.name(g, prop.orgId) + ' 拟建 · ' + (prop.route.km || 0).toFixed(1) + ' km · ' + (prop.route.stations || []).length + ' 站', orgColor);
          } }, '地图预览'),
          h('button', { class: 'btn sm primary', onclick: function () {
            const r = P.sign(g, prop);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); rerender();
            self.toast(r.instant ? '已核准并立即建成通车！' : ('已核准开工，预计 ' + prop.buildMonths + ' 个月后通车'), 'good');
          } }, approveTxt),
        ];
        if (!isSelf) {
          const riskPct = Math.round(P.haggleWalkRisk(prop) * 100);
          actions.push(h('button', { class: 'btn sm', title: '当前谈崩风险约 ' + riskPct + '%', onclick: function () {
            const r = P.haggle(g, prop);
            g.touch(); self.markUnsaved(); rerender();
            const nowStr = prop.kind === 'rnp' ? ('授信 ' + U.fmtMoney(prop.rnpGrant || 0))
              : ((prop.kind === 'equity' || prop.kind === 'grant') ? U.fmtMoney(prop.upfront || 0) : (U.fmtMoney(prop.apM || 0) + '/月'));
            self.toast(r.ok ? '压价成功，现为 ' + nowStr : r.why, r.ok ? 'good' : (r.switched ? 'info' : 'bad'));
          } }, '压价 10%（风险 ' + riskPct + '%）'));
        }
        actions.push(h('button', { class: 'btn sm', onclick: function () {
          P.reject(g, prop); g.touch(); self.markUnsaved(); rerender();
          self.toast('已否决，走廊已为你保留', 'info');
        } }, '否决'));
        card.appendChild(h('div', { class: 'row', style: { marginTop: '8px', display: 'flex', gap: '6px', flexWrap: 'wrap' } }, ...actions));
        body.appendChild(card);
      }
    } else {
      const btnBox = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
      btnBox.appendChild(h('div', { class: 'row between' },
        h('b', null, 'AI 辅助生成走廊提案（可选）'),
        h('span', { class: 'pv-chip ' + (cooling ? 'pv-c-warn' : 'pv-c-good') },
          cooling ? ('冷静期剩 ' + (s.cdUntil - ym) + ' 月') : '可随时生成')));
      btnBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '推荐点击下方私营公司卡片的「进入该公司规划线路」手动划线设站；如需 AI 辅助生成走廊，可点击下方按钮。'));
      const tenderBtns = [
        ['', '自动推荐走廊'],
        ['metro', '招地铁线'],
        ['tram', '招有轨电车'],
        ['bus', '招骨干公交'],
      ].map(function (it) {
        return h('button', {
          class: 'btn sm' + (it[0] === '' ? ' primary' : ''),
          disabled: cooling ? '' : null,
          onclick: function () {
            const org = P.aiOrg(g);
            if (org < 0) return self.toast('公司数量已满', 'bad');
            const r = P.propose(g, org, null, it[0] ? { sys: it[0] } : null);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); rerender();
            if (r.prop && r.prop.route) previewRoute(r.prop.route, R.name(g, r.prop.orgId) + ' 拟建 · ' + r.prop.route.km.toFixed(1) + ' km', R.color(g, r.prop.orgId));
            self.toast('收到新的招标报价（已在地图高亮走廊）', 'good');
          },
        }, cooling ? '冷静期' : it[1]);
      });
      btnBox.appendChild(h('div', { class: 'row', style: { marginTop: '7px', gap: '6px', flexWrap: 'wrap' } }, ...tenderBtns));
      body.appendChild(btnBox);
    }

    // 3) 市场化私营交通主体卡片区（最多 10 家，含快速按类型引入）
    if (privOn && !opts.skipOrgCards) {
      const addStyle = s._addStyle || '';
      const maxPriv = PV.maxPrivate ? PV.maxPrivate(g) : PV.MAX_PRIVATE;
      const headRow = h('div', { class: 'pv-hero', style: { padding: '9px 11px' } },
        h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
          h('b', { class: 'tiny' }, '市场化私营交通主体（' + privList.length + ' / ' + maxPriv + ' 家）'),
          privList.length < maxPriv ? h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('select', { 'aria-label': '新私企定位', style: { fontSize: '11.5px', padding: '2px 6px' }, onchange: function (e) { s._addStyle = e.target.value; } },
              h('option', { value: '', selected: !addStyle ? 'selected' : null }, '智能匹配定位'),
              ...PV.STYLES.map(function (st) { return h('option', { value: st.id, selected: addStyle === st.id ? 'selected' : null }, st.name); })),
            h('button', { class: 'btn xs primary', onclick: function () {
              const added = PV.addPrivate(g, s._addStyle || undefined);
              if (!added) return self.toast('已达到最多 ' + maxPriv + ' 家私企上限', 'bad');
              g.touch(); self.markUnsaved(); rerender();
              self.toast('已引入「' + added.name + '」（' + PV.styleOf(added).name + '）', 'good');
            } }, '+ 引入私企')) : h('span', { class: 'pv-chip pv-c-good' }, '已满 ' + maxPriv + ' 家')));
      body.appendChild(headRow);

      for (const org of privList) {
        const fin = org.fin || (org.fin = { cash: 0 });
        const st = PV.styleOf(org);
        const sb = h('div', { class: 'pv-org-card', style: { borderLeft: '4px solid ' + (org.color || '#d4537e') } });
        const lineCnt = PV.selfLines(g, org) + (function () {
          let k = 0; for (const ct of s.contracts) if (ct.orgId === org.id && ct.state === 'run' && ct.funded !== 'self') k++; return k;
        })();
        sb.appendChild(h('div', { class: 'pv-org-top' },
          h('div', { class: 'pv-org-id' },
            h('span', { class: 'pv-avatar', style: { background: org.color || '#d4537e' } }, st.short || '私'),
            h('div', { style: { minWidth: 0 } },
              h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
                h('b', null, org.name),
                h('span', { class: 'pv-chip ' + styleCls(st.id) }, st.name),
                fin.distress ? h('span', { class: 'pv-chip pv-c-bad' }, '财务危机')
                  : ((fin.centralMonth || 0) > 0 ? h('span', { class: 'pv-chip pv-c-central' }, '中央扶持中') : null)),
              h('div', { class: 'tiny muted', style: { marginTop: '2px' } }, st.desc))),
          h('span', { class: 'tiny', style: { whiteSpace: 'nowrap', fontWeight: '600', color: (fin.cash || 0) >= 0 ? '#0f7f5c' : '#b42318' } },
            '现金 ' + U.fmtMoney(fin.cash || 0))));

        sb.appendChild(h('div', { class: 'pv-kpi-grid' },
          h('div', { class: 'pv-kpi' }, h('small', null, '运营线路 / 下次评估'), h('b', null, lineCnt + ' 条 · ' + PV.nextReview(g, org) + ' 月后')),
          h('div', { class: 'pv-kpi' }, h('small', null, '中央月度 / 累计支援'), h('b', { style: { color: '#1d4ed8' } }, '+' + U.fmtMoney(fin.centralMonth || 0) + ' / ' + U.fmtMoney(fin.centralTotal || 0))),
          h('div', { class: 'pv-kpi' }, h('small', null, '上月自营净收支'), h('b', { style: { color: (fin.net || 0) >= 0 ? '#0f7f5c' : '#b42318' } },
            fin.net != null ? (U.fmtMoney(fin.fare || 0) + ' 票 - ' + U.fmtMoney(fin.ops || 0) + ' 运') : '待首月结算')),
          h('div', { class: 'pv-kpi' }, h('small', null, '政府实付补贴 / PPP'), h('b', null, U.fmtMoney((fin.sub || 0) + (fin.ap || 0))))));

        if (fin.lastNote) sb.appendChild(h('div', { class: 'pv-note' }, '上次决策：' + fin.lastNote));
        const ug = CM.UrbanGrowth && CM.UrbanGrowth.enabled(g) ? CM.UrbanGrowth.ensure(g) : null;
        const ugCount = ug
          ? (ug.privDev.filter(function (d) { return d.orgId === org.id; }).length +
             ug.projects.filter(function (p) { return p.ownerType === 'private' && p.orgId === org.id; }).length)
          : 0;
        if (ugCount > 0 || (fin.devIncome || 0) > 0) {
          sb.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
            '沿线造城项目 ' + ugCount + ' 处 · 月物业收益 +' + U.fmtMoney(fin.devIncome || 0)));
        }
        const activePlanOrg = PV.planOrg ? PV.planOrg(g) : null;
        const isPlanning = !!(activePlanOrg && activePlanOrg.id === org.id);
        if (!fin.distress) {
          sb.appendChild(h('div', { class: 'row', style: { marginTop: '7px', gap: '8px', flexWrap: 'wrap' } },
            h('button', {
              class: 'btn sm ' + (isPlanning ? '' : 'primary'),
              onclick: function () {
                if (isPlanning) { if (self.exitPrivPlan) self.exitPrivPlan(); rerender(); }
                else if (self.enterPrivPlan && self.enterPrivPlan(org.id)) { rerender(); }
              },
            }, isPlanning ? '正在规划中（点击退出）' : '进入该公司规划线路'),
            ug ? h('button', {
              class: 'btn sm',
              onclick: function () {
                ug._uiPrivOrg = org.id;
                self.openPage('development', 'land', { root: true });
              },
            }, '沿线造城') : null));
        }
        if (fin.distress) {
          const bailCost = Math.max(10000, Math.round(Math.max(0, -(fin.cash || 0)) * 1.15));
          sb.appendChild(h('div', { class: 'row', style: { marginTop: '7px', gap: '8px', flexWrap: 'wrap' } },
            h('button', { class: 'btn sm primary', onclick: function () {
              const r = PV.bailout(g, org.id);
              if (!r.ok) return self.toast(r.why, 'bad');
              g.touch(); self.markUnsaved(); rerender();
              self.toast('已注资纾困 ' + U.fmtMoney(r.cost) + '，PPP 付费永久降 20%', 'good');
            } }, '注资纾困 · ' + U.fmtMoney(bailCost)),
            h('button', { class: 'btn sm', onclick: function () {
              const r = PV.nationalizeCompany(g, org.id);
              if (!r.ok) return self.toast(r.why, 'bad');
              g.touch(); self.markUnsaved(); rerender();
              self.toast('已折价国有化接管 ' + r.lines + ' 条线路', 'good');
            } }, '55折接管国有化')));
        }
        body.appendChild(sb);
      }
    }

    // 4) 合同进度与分红列表
    const live = s.contracts.filter(function (c) { return c.state !== 'ended'; });
    if (live.length) {
      const list = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
      list.appendChild(h('div', { class: 'row between' }, h('b', null, '在建与合作运营项目'), h('span', { class: 'pv-chip' }, live.length + ' 项')));
      for (const c of live) {
        const el = Math.max(0, ym - c.start);
        const build = c.state === 'build';
        const isSelf = c.funded === 'self', isEq = c.funded === 'equity', isGr = c.funded === 'grant', isVgf = c.funded === 'vgf';
        const prog = build ? Math.min(1, el / Math.max(1, c.buildMonths)) : 1;
        const badge = isSelf ? { txt: '自建', cls: 'pv-c-central' }
          : (isEq ? { txt: '股权投资', cls: 'pv-c-good' }
            : (isGr ? { txt: '单次拨款', cls: 'pv-c-bus' }
              : (isVgf ? { txt: 'VGF联合', cls: 'pv-c-suburb' } : { txt: 'PPP', cls: 'pv-c-warn' })));
        const stTxt = build ? ('施工 ' + Math.round(prog * 100) + '% · 剩 ' + Math.max(0, c.buildMonths - el) + ' 月')
          : (isEq ? ('运营中 · 累计分红 ' + U.fmtMoney(c.dividendTotal || 0))
            : (isSelf || isGr ? '运营中 · 0月付' : ('已付 ' + U.fmtMoney(c.paid || 0))));
        const item = h('div', { class: 'tiny', style: { marginTop: '7px', paddingTop: '7px', borderTop: '1px solid rgba(128,128,128,.14)' } },
          h('div', { class: 'row between', style: { gap: '6px' } },
            h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
              h('span', null, c.title),
              h('span', { class: 'pv-chip ' + badge.cls }, badge.txt)),
            h('div', { class: 'row', style: { gap: '6px' } },
              build && c.route ? h('button', { class: 'btn xs ghost', onclick: function () {
                previewRoute(c.route, c.title + '（在建 ' + Math.round(prog * 100) + '%）', R.color(g, c.orgId));
              } }, '定位') : null,
              h('span', { style: { color: build ? '#854f0b' : '#0f7f5c', fontWeight: '600' } }, stTxt))));
        if (build) {
          const pb = h('div', { class: 'pv-bar' });
          pb.appendChild(h('div', { style: { width: Math.round(prog * 100) + '%', background: R.color(g, c.orgId) } }));
          item.appendChild(pb);
        }
        list.appendChild(item);
      }
      body.appendChild(list);
    }
  };
})(window.CM || (window.CM = {}));
