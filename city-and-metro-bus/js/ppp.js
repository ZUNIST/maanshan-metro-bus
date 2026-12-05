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

  P.CAP_SHARE = 0.10;       // 可用性付费总额 ≤ 年度财政额度的 10%
  P.CD_MONTHS = 30;         // PPP 签约后的冷静期
  P.MAX_BUILDING = 2;       // 同时在建上限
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
    const s = P.ensure(g);
    if (!pick || !pick.route) return { ok: false, why: '无有效走廊' };
    if (s.props.some(function (p) { return p.orgId === orgId; })) return { ok: false, why: '该公司已有待批申请' };
    const route = pick.route, est = pick.est;
    const prop = {
      id: s.nextId++, orgId: orgId, ym: g.ym(), kind: 'self',
      route: { pts: route.pts, stations: route.stations, km: route.km, type: route.type || 'underground', size: route.size || 'M' },
      bid: {
        capex: est.cost, selfEquity: est.cost, opexY: est.yearOps, fareY: est.yearFare,
        gap: Math.max(0, est.yearOps - est.yearFare), ask: 0, years: 0,
        cover: est.cover, density: est.density, km: route.km, nst: route.stations.length,
        type: route.type || 'underground', size: route.size || 'M',
      },
      apM: 0, years: 0,
      buildMonths: Math.round(U.clamp(route.km * 4, 24, 60)),
      haggle: 0, afford: true,
    };
    s.props.push(prop);
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '收到私铁自建规划申请',
      desc: R.name(g, orgId) + ' 申请全额自筹 ' + U.fmtMoney(est.cost) + ' 修建 ' + route.km.toFixed(1) + ' km 新线，可在多公司面板地图预览并核发规划许可。',
    });
    return { ok: true, prop: prop, permit: true };
  };

  // ---------------- 提议：PPP / VGF（含多私企竞标） ----------------
  P.propose = function (g, orgId, pick, opt) {
    const A = CM.AIRoute, PV = CM.Private;
    const o = opt || {};
    if (!A || !A.choose || !A.bid) return { ok: false, why: '线路生成器不可用' };
    const s = P.ensure(g);
    if (s.props.some(function (p) { return p.kind !== 'self'; })) return { ok: false, why: '已有待批 PPP/联合投资项目' };
    if (g.ym() < s.cdUntil) return { ok: false, why: '冷静期还有 ' + (s.cdUntil - g.ym()) + ' 个月' };
    const building = s.contracts.filter(function (c) { return c.state === 'build' && c.funded !== 'self'; }).length;
    if (building >= P.MAX_BUILDING) return { ok: false, why: 'PPP 在建项目已达 ' + P.MAX_BUILDING + ' 条上限' };
    const leadOrg = R.get(g, orgId);
    const st = PV && PV.styleOf ? PV.styleOf(leadOrg) : { id: 'trunk', irr: 0.08 };
    const pick2 = pick || A.choose(g, orgId, { tryN: 8, style: st.id });
    if (!pick2 || !pick2.route) return { ok: false, why: '没有值得修的走廊（密度不足或已被覆盖）' };

    const route = pick2.route;
    const kind = o.kind === 'vgf' ? 'vgf' : 'ppp';
    const leadBid = A.bid(g, route, { privateIrr: o.irr != null ? o.irr : st.irr, selfEquity: o.selfEquity || 0 });

    // 多私企竞标：其他健康且未在建的私铁可对同一走廊提交竞标报价
    const bids = [{
      orgId: orgId, name: R.name(g, orgId), color: R.color(g, orgId),
      style: st.name || '干线综合型', irr: leadBid.irr, selfEquity: leadBid.selfEquity || 0,
      bid: leadBid, apM: leadBid.ask / 12,
    }];
    if (PV && PV.orgs) {
      for (const rival of PV.orgs(g)) {
        if (rival.id === orgId || (rival.fin && rival.fin.distress)) continue;
        if (s.contracts.some(function (k) { return k.orgId === rival.id && k.state === 'build'; })) continue;
        const rst = PV.styleOf(rival);
        // 郊区高架型在非地下走廊报价更有优势，干线型在地下走廊更有优势
        let irrAdj = rst.irr;
        if (rst.id === 'suburb' && route.type !== 'underground') irrAdj -= 0.006;
        if (rst.id === 'trunk' && route.type === 'underground') irrAdj -= 0.004;
        const rCash = rival.fin ? (rival.fin.cash || 0) : 0;
        const rEq = (rCash >= leadBid.capex * PV.VGF_MIN_SHARE) ? Math.min(rCash * 0.70, leadBid.capex * 0.55) : 0;
        const rb = A.bid(g, route, { privateIrr: irrAdj, selfEquity: rEq });
        bids.push({
          orgId: rival.id, name: rival.name, color: rival.color,
          style: rst.name, irr: irrAdj, selfEquity: rEq,
          bid: rb, apM: rb.ask / 12,
        });
      }
      bids.sort(function (a, b) { return a.apM - b.apM; });
    }

    const win = bids[0];
    const prop = {
      id: s.nextId++, orgId: win.orgId, ym: g.ym(),
      kind: (win.selfEquity > 0 ? 'vgf' : kind),
      route: { pts: route.pts, stations: route.stations, km: route.km, type: route.type || 'underground', size: route.size || 'M' },
      bid: win.bid, apM: win.apM, years: win.bid.years,
      buildMonths: Math.round(U.clamp(win.bid.km * 4, 30, 72)),
      haggle: 0, bids: bids.length > 1 ? bids : null, bidIdx: 0,
    };
    prop.afford = prop.apM <= P.headroom(g) + 1e-6;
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
    prop.apM = b.apM;
    prop.kind = b.selfEquity > 0 ? 'vgf' : 'ppp';
    prop.haggle = 0;
    prop.afford = prop.apM <= P.headroom(g) + 1e-6;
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
        return { ok: false, switched: true, why: lostName + ' 拒绝继续降价并退出竞标，已自动转由次优方 ' + R.name(g, prop.orgId) + ' 接标（' + U.fmtMoney(prop.apM) + '/月）' };
      }
      s.props.splice(i, 1);
      return { ok: false, withdrawn: true, why: '谈判破裂：对方撤回提议（撤回风险 ' + Math.round(risk * 100) + '%）' };
    }
    prop.haggle += 1;
    prop.apM = prop.apM * (1 - P.HAGGLE);
    prop.bid.ask = prop.bid.ask * (1 - P.HAGGLE);
    if (prop.bids && prop.bids[prop.bidIdx || 0]) prop.bids[prop.bidIdx || 0].apM = prop.apM;
    prop.afford = prop.apM <= P.headroom(g) + 1e-6;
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

    // 自建规划审批通过 → 直接转私铁自建开工
    if (prop.kind === 'self') {
      if (!orgObj || !orgObj.fin || (orgObj.fin.cash || 0) < (prop.bid.capex || 0)) {
        return { ok: false, why: '该私铁当前自有资金已不足以全款自建，请否决后重新评估' };
      }
      s.props.splice(i, 1);
      const r = CM.Private.startSelf(g, orgObj, { route: prop.route, est: { cost: prop.bid.capex } }, ym);
      return { ok: true, self: true, result: r };
    }

    if (prop.apM > P.headroom(g) + 1e-6) return { ok: false, why: '超出财政承受能力（剩余 ' + U.fmtMoney(P.headroom(g)) + '/月）' };

    // VGF 联合投资：签约时扣除私企承诺的自筹资本金
    const selfEq = (prop.bid && prop.bid.selfEquity) || 0;
    if (selfEq > 0 && orgObj && orgObj.fin) {
      orgObj.fin.cash = (orgObj.fin.cash || 0) - selfEq;
    }

    const funded = selfEq > 0 ? 'vgf' : 'ppp';
    const c = {
      id: 'p' + prop.id, title: R.name(g, orgId) + ' · ' + prop.route.km.toFixed(1) + ' km',
      orgId: orgId, apM: prop.apM, ask: prop.bid.ask, years: prop.years, funded: funded,
      route: prop.route, km: prop.route.km, equity: prop.bid.capex, selfEquity: selfEq,
      start: ym, buildMonths: prop.buildMonths, state: 'build',
      lineId: null, paid: 0, clawbackTotal: 0, kpiDedTotal: 0, haggle: prop.haggle,
    };
    s.props.splice(i, 1);
    s.contracts.push(c);
    s.cdUntil = ym + P.CD_MONTHS;
    if (g.logEvent) g.logEvent({
      tag: '建设', title: funded === 'vgf' ? '签约 VGF 联合投资项目' : '签约 PPP 特许经营项目',
      desc: c.title + ' 正式开工（工期 ' + c.buildMonths + ' 个月），月可用性付费 ' + U.fmtMoney(c.apM) +
        (selfEq > 0 ? '（私企已自筹 ' + U.fmtMoney(selfEq) + ' 降低财政负担）' : '') + '。',
    });
    return { ok: true, contract: c };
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
        if (c.funded === 'self') continue;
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
          if (netPay > 0.01) {
            E.spend('pppOut', netPay);
            const note = (claw > 0.5 || kpiDed > 0.5)
              ? '（抵扣分成 ' + U.fmtMoney(claw) + (kpiDed > 0.5 ? ' / 拥挤考核 ' + U.fmtMoney(kpiDed) : '') + '）' : '';
            E.log('pppOut', -netPay, 'ppp', '可用性付费：' + c.title + note, { y: g.clock.y, m: g.clock.m, d: 1 });
            c.paid = (c.paid || 0) + netPay;
          } else if (netPay < -0.01) {
            const ret = -netPay;
            E.income('ppp', ret);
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
    const color = R.color(g, c.orgId);
    let seq = 1;
    for (const lid in g.net.lines) { const L = g.net.lines[lid]; if (L && !L.rail && L.owner === c.orgId) seq++; }
    const nm = R.name(g, c.orgId) + ' ' + seq + ' 号线';
    const r = A.apply(g, {
      ok: true, pts: c.route.pts, stations: c.route.stations, km: c.route.km,
      type: c.route.type || 'underground', size: c.route.size || 'M',
    }, { name: nm, color: color, owner: c.orgId, coId: c.orgId, type: c.route.type, size: c.route.size });
    if (!r || !r.ok) return false;
    const L = g.net.lines[r.lineId];
    if (L) L.funded = c.funded || 'ppp';
    c.lineId = r.lineId;
    c.lineName = nm;
    // 私铁线路自带初配车辆（随工程造价打包，不花玩家一分购车费）
    const orgObj = R.get(g, c.orgId);
    if (CM.Fleet && CM.Fleet.provisionPrivate) {
      CM.Fleet.provisionPrivate(g, r.lineId, orgObj, { km: c.route.km, charge: false });
    }
    g.netVersion = (g.netVersion || 0) + 1;
    g._pppDirty = true;
    const modeTag = c.funded === 'self' ? '自建' : (c.funded === 'vgf' ? 'VGF 联合投资' : 'PPP');
    if (g.logEvent) g.logEvent({
      tag: '建设', title: '私营铁路通车（' + modeTag + '）',
      desc: c.title + ' 建成通车（' + c.route.km.toFixed(1) + ' km，已配属私铁初始列车）' +
        (c.funded === 'self' ? '，线路归 ' + R.name(g, c.orgId) + ' 所有。'
          : '，特许经营 ' + c.years + ' 年，基准可用性付费 ' + U.fmtMoney(c.apM) + '/月（含超额盈利分成与拥挤考核）。'),
    });
    return true;
  };

  // ---------------- 面板渲染（含地图预览、竞标选标、规划审批与多私企治理） ----------------
  P.render = function (self, body) {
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

    // 1) 财承上限卡片 + 自建审批策略开关
    const cap = P.capMonth(g), used = P.committed(g), left = P.headroom(g);
    const box = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
    box.appendChild(h('div', { class: 'row between' },
      h('b', null, '政府与社会资本合作（PPP / VGF）'),
      h('span', { class: 'tiny', style: { whiteSpace: 'nowrap', flexShrink: '0', color: left > 0 ? '#0f7f5c' : '#b42318' } },
        '剩余 ' + U.fmtMoney(left))));
    box.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
      '财承上限为年度财政额度的 ' + Math.round(P.CAP_SHARE * 100) + '%。已承诺 ' + U.fmtMoney(used) + '/月 · 上限 ' + U.fmtMoney(cap) + '/月。PPP 线路盈利时 50% 超额收益返还抵扣，满载超 125% 扣 15% 考核费。'));
    const bar = h('div', { style: { height: '4px', background: 'var(--color-background-tertiary)', borderRadius: '2px', marginTop: '6px', overflow: 'hidden' } });
    bar.appendChild(h('div', { style: { height: '100%', width: Math.min(100, cap > 0 ? used / cap * 100 : 0).toFixed(1) + '%', background: cap > 0 && used / cap > 0.9 ? '#c0392b' : '#2b7ea8' } }));
    box.appendChild(bar);
    // 自建规划审批策略切换
    const needPermit = !!(g.coRule && g.coRule.selfApproval);
    const permRow = h('div', { class: 'row between', style: { marginTop: '8px', paddingTop: '6px', borderTop: '1px solid rgba(128,128,128,.16)' } },
      h('span', { class: 'tiny muted' }, '私铁全款自建规则'),
      h('div', { class: 'seg-ctl sm' },
        h('button', { class: needPermit ? 'on' : '', onclick: function () { g.coRule.selfApproval = true; g.touch(); self.markUnsaved(); rerender(); self.toast('私铁自建需先提交规划许可由你审批', 'good'); } }, '需规划审批'),
        h('button', { class: !needPermit ? 'on' : '', onclick: function () { g.coRule.selfApproval = false; g.touch(); self.markUnsaved(); rerender(); self.toast('私铁自有资金充足时可自主报建开工', 'info'); } }, '自由报建')));
    box.appendChild(permRow);
    body.appendChild(box);

    // 2) 私营铁路公司概览（支持 1–3 家竞争 + 财务危机处置）
    if (PV && PV.enabled(g)) {
      PV.org(g);
      const privList = PV.orgs(g);
      const headRow = h('div', { class: 'row between', style: { margin: '10px 0 4px' } },
        h('b', { class: 'tiny' }, '市场化私营铁道主体（' + privList.length + '/' + PV.MAX_PRIVATE + ' 家）'),
        privList.length < PV.MAX_PRIVATE ? h('button', { class: 'btn xs', onclick: function () {
          const added = PV.addPrivate(g);
          if (!added) return self.toast('无法继续引入（公司数或私企数已达上限）', 'bad');
          g.touch(); self.markUnsaved(); rerender();
          self.toast('已引入「' + added.name + '」，后续 PPP 将产生多方竞标', 'good');
        } }, '+ 引入竞争私企') : null);
      body.appendChild(headRow);

      for (const org of privList) {
        const fin = org.fin || (org.fin = { cash: 0 });
        const st = PV.styleOf(org);
        const sb = h('div', { class: 'tk-card', style: { margin: '6px 0', borderLeft: '3px solid ' + (org.color || '#d4537e') } });
        sb.appendChild(h('div', { class: 'row between' },
          h('div', { class: 'row' },
            h('b', null, org.name),
            h('span', { class: 'badge b-violet', style: { marginLeft: '6px' } }, st.name),
            fin.distress ? h('span', { class: 'badge b-red', style: { marginLeft: '6px' } }, '财务危机') : null),
          h('span', { class: 'tiny', style: { whiteSpace: 'nowrap', color: (fin.cash || 0) >= 0 ? '#0f7f5c' : '#b42318' } },
            '自有资金 ' + U.fmtMoney(fin.cash || 0))));
        sb.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px', lineHeight: '1.65' } },
          st.desc + ' · 自有线路 ' + PV.selfLines(g, org) + '/' + PV.MAX_SELF + ' 条 · 下次评估 ' + PV.nextReview(g, org) + ' 个月后。'));
        if (fin.net != null) sb.appendChild(h('div', { class: 'tiny muted' },
          '上月独立账：票款 ' + U.fmtMoney(fin.fare || 0) +
          (fin.commerce > 0.5 ? ' · 站商 ' + U.fmtMoney(fin.commerce) : '') +
          ' · 政府补贴 ' + U.fmtMoney(fin.sub || 0) +
          ' · 运营 ' + U.fmtMoney(fin.ops || 0) +
          (fin.ap ? ' · PPP 净付费 ' + U.fmtMoney(fin.ap) : '') +
          ' → 净 ' + U.fmtMoney(fin.net || 0)));
        if (fin.lastNote) sb.appendChild(h('div', { class: 'tiny', style: { marginTop: '3px', color: '#854f0b' } },
          '上次决策：' + fin.lastNote));
        // 财务危机处置条
        if (fin.distress) {
          const bailCost = Math.max(10000, Math.round(Math.max(0, -(fin.cash || 0)) * 1.15));
          const natBox = h('div', { class: 'row', style: { marginTop: '6px', gap: '8px', flexWrap: 'wrap' } },
            h('button', { class: 'btn sm primary', onclick: function () {
              const r = PV.bailout(g, org.id);
              if (!r.ok) return self.toast(r.why, 'bad');
              g.touch(); self.markUnsaved(); rerender();
              self.toast('已注资纾困 ' + U.fmtMoney(r.cost) + '，PPP 付费永久降 20%', 'good');
            } }, '注资纾困 · ' + U.fmtMoney(bailCost) + '（PPP 降 20%）'),
            h('button', { class: 'btn sm', onclick: function () {
              const r = PV.nationalizeCompany(g, org.id);
              if (!r.ok) return self.toast(r.why, 'bad');
              g.touch(); self.markUnsaved(); rerender();
              self.toast('已折价国有化接管 ' + r.lines + ' 条线路', 'good');
            } }, '55折接管国有化'));
          sb.appendChild(natBox);
        }
        body.appendChild(sb);
      }
    }

    // 3) 待批项目（支持地图预览、自建规划审批、VGF 联合投资、多方竞标切标、风险提示还价）
    if (s.props.length) {
      for (const prop of s.props.slice()) {
        const b = prop.bid || {};
        const isSelf = prop.kind === 'self';
        const isVgf = prop.kind === 'vgf';
        const orgColor = R.color(g, prop.orgId);
        const typeLabel = (CM.CFG && CM.CFG.metro && CM.CFG.metro.typeName && CM.CFG.metro.typeName[b.type || prop.route.type || 'underground']) || '地下';
        const kindBadge = isSelf ? { cls: 'b-blue', txt: '自建规划审批 · 0付费' }
          : (isVgf ? { cls: prop.afford ? 'b-green' : 'b-red', txt: 'VGF 联合投资' }
            : { cls: prop.afford ? 'b-green' : 'b-red', txt: prop.afford ? 'PPP 财承内' : '超出财承' });

        const card = h('div', { class: 'tk-card', style: { margin: '8px 0', borderLeft: '3px solid ' + orgColor } });
        card.appendChild(h('div', { class: 'row between' },
          h('b', null, '待批：' + R.name(g, prop.orgId) + ' · ' + (prop.route.km || 0).toFixed(1) + ' km'),
          h('span', { class: 'badge ' + kindBadge.cls }, kindBadge.txt)));
        card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px', lineHeight: '1.7' } },
          (prop.route.stations || []).length + ' 站（' + typeLabel + ' · ' + (b.size || prop.route.size || 'M') + '型站）· 总造价 ' + U.fmtMoney(b.capex || 0) +
          (b.selfEquity > 0 ? '（私企自筹 ' + U.fmtMoney(b.selfEquity) + '）' : '') +
          ' · 工期 ' + prop.buildMonths + ' 个月' + (prop.years ? ' · 特许 ' + prop.years + ' 年' : ' · 永久自营')));
        card.appendChild(h('div', { class: 'tiny', style: { marginTop: '4px', display: 'flex', gap: '12px', flexWrap: 'wrap' } },
          h('span', null, '年票款 ' + U.fmtMoney(b.fareY || 0)),
          h('span', null, '年运营 ' + U.fmtMoney(b.opexY || 0)),
          h('span', { style: { color: '#b42318' } }, '年缺口 ' + U.fmtMoney(b.gap || 0)),
          h('span', null, '覆盖 ' + Math.round((b.cover || 0) * 100) + '% · ' + Math.round(b.density || 0) + ' 人/km·日')));

        // 多私企竞标对比条
        if (prop.bids && prop.bids.length > 1) {
          const bidBar = h('div', { style: { marginTop: '6px', paddingTop: '6px', borderTop: '1px solid rgba(128,128,128,.16)' } });
          bidBar.appendChild(h('div', { class: 'tiny muted', style: { marginBottom: '4px' } }, '共有 ' + prop.bids.length + ' 家私铁参与本走廊竞标，可切换中标方：'));
          const seg = h('div', { class: 'seg-ctl sm' });
          prop.bids.forEach(function (it, idx) {
            seg.appendChild(h('button', {
              class: idx === (prop.bidIdx || 0) ? 'on' : '',
              onclick: function () { P.selectBidder(g, prop, idx); rerender(); previewRoute(prop.route, it.name + ' 报价 · ' + prop.route.km.toFixed(1) + ' km', it.color); },
            }, it.name.slice(0, 6) + ' · ' + U.fmtMoney(it.apM) + '/月'));
          });
          bidBar.appendChild(seg);
          card.appendChild(bidBar);
        }

        const actions = [
          h('button', { class: 'btn sm', onclick: function () {
            previewRoute(prop.route, R.name(g, prop.orgId) + ' 拟建 · ' + (prop.route.km || 0).toFixed(1) + ' km · ' + (prop.route.stations || []).length + ' 站', orgColor);
          } }, '地图预览'),
          h('button', { class: 'btn sm primary', onclick: function () {
            const r = P.sign(g, prop);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); rerender();
            self.toast(isSelf ? '已核发规划许可，私铁全款开工建设' : ('已签约：' + U.fmtMoney(prop.apM) + '/月，' + prop.buildMonths + ' 个月后通车'), 'good');
          } }, isSelf ? '核发规划许可' : ((isVgf ? '批准联合投资 · ' : '批准 · ') + U.fmtMoney(prop.apM) + '/月')),
        ];
        if (!isSelf) {
          const riskPct = Math.round(P.haggleWalkRisk(prop) * 100);
          actions.push(h('button', { class: 'btn sm', title: '当前谈崩风险约 ' + riskPct + '%' + (prop.bids && prop.bids.length > 1 ? '（谈崩将转次优竞标方）' : ''), onclick: function () {
            const r = P.haggle(g, prop);
            g.touch(); self.markUnsaved(); rerender();
            self.toast(r.ok ? '压价成功，现为 ' + U.fmtMoney(prop.apM) + '/月' : r.why, r.ok ? 'good' : (r.switched ? 'info' : 'bad'));
          } }, '压价 10%（风险 ' + riskPct + '%）'));
        }
        actions.push(h('button', { class: 'btn sm', onclick: function () {
          P.reject(g, prop); g.touch(); self.markUnsaved(); rerender();
          self.toast('已否决，走廊已为你保留', 'info');
        } }, '否决'));
        card.appendChild(h('div', { class: 'row', style: { marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap' } }, ...actions));
        body.appendChild(card);
      }
    } else {
      const ym = g.ym();
      const cooling = ym < s.cdUntil;
      const building = s.contracts.filter(function (c) { return c.state === 'build' && c.funded !== 'self'; }).length;
      const btnBox = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
      btnBox.appendChild(h('div', { class: 'row between' },
        h('b', null, '征询私营公司意向 / 公开招标'),
        h('span', { class: 'tiny muted' }, cooling ? ('冷静期 ' + (s.cdUntil - ym) + ' 个月') : ('PPP 在建 ' + building + '/' + P.MAX_BUILDING))));
      btnBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '由私铁寻找待开发走廊并提交报价；若城内有多家私铁，将自动展开同走廊竞标比价。'));
      btnBox.appendChild(h('div', { style: { marginTop: '6px' } },
        h('button', { class: 'btn sm', disabled: cooling || building >= P.MAX_BUILDING ? '' : null, onclick: function () {
          const org = P.aiOrg(g);
          if (org < 0) return self.toast('公司数量已满', 'bad');
          const r = P.propose(g, org);
          if (!r.ok) return self.toast(r.why, 'bad');
          g.touch(); self.markUnsaved(); rerender();
          if (r.prop && r.prop.route) previewRoute(r.prop.route, R.name(g, r.prop.orgId) + ' 拟建 · ' + r.prop.route.km.toFixed(1) + ' km', R.color(g, r.prop.orgId));
          self.toast('收到新的项目申请（已在地图高亮走廊）', 'good');
        } }, cooling ? '冷静期中' : '公开征询招标')));
      body.appendChild(btnBox);
    }

    // 4) 合同列表（支持预览在建走廊、展示超额分成抵扣）
    const live = s.contracts.filter(function (c) { return c.state !== 'ended'; });
    if (live.length) {
      const list = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
      list.appendChild(h('b', null, '在建与特许经营合同 ' + live.length));
      const ym = g.ym();
      for (const c of live) {
        const el = Math.max(0, ym - c.start);
        const build = c.state === 'build';
        const isSelf = c.funded === 'self';
        const isVgf = c.funded === 'vgf';
        const prog = build ? Math.min(1, el / Math.max(1, c.buildMonths)) : 1;
        const tagTxt = isSelf ? '（自建）' : (isVgf ? '（VGF 联合）' : '（PPP）');
        list.appendChild(h('div', { class: 'tiny', style: { marginTop: '6px', paddingTop: '6px', borderTop: '0.5px solid var(--color-border-tertiary)' } },
          h('div', { class: 'row between' },
            h('span', null, c.title + tagTxt),
            h('div', { class: 'row', style: { gap: '6px' } },
              build && c.route ? h('button', { class: 'btn xs ghost', onclick: function () {
                previewRoute(c.route, c.title + '（在建 ' + Math.round(prog * 100) + '%）', R.color(g, c.orgId));
              } }, '定位') : null,
              h('span', { style: { color: build ? '#854f0b' : '#0f7f5c' } }, build ? ('施工 ' + Math.round(prog * 100) + '%') : (isSelf ? '运营中 · 自营' : ('已付 ' + U.fmtMoney(c.paid || 0)))))),
          h('div', { class: 'tiny muted' }, isSelf
            ? (build ? ('剩 ' + Math.max(0, c.buildMonths - el) + ' 个月通车 · 政府 0 付费') : '永久经营 · 政府不付可用性付费')
            : (U.fmtMoney(c.apM) + '/月 · ' + c.years + ' 年 · ' +
              (build ? ('剩 ' + Math.max(0, c.buildMonths - el) + ' 个月通车') : ('特许期剩 ' + Math.max(0, c.years * 12 - (el - c.buildMonths)) + ' 个月')) +
              ((c.clawbackTotal || 0) > 1 ? ' · 累计盈利抵扣 ' + U.fmtMoney(c.clawbackTotal) : '') +
              ((c.kpiDedTotal || 0) > 1 ? ' · 拥挤扣罚 ' + U.fmtMoney(c.kpiDedTotal) : '')))));
      }
      body.appendChild(list);
    }
  };
})(window.CM || (window.CM = {}));
