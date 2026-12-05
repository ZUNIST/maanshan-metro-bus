'use strict';
// 私营铁路公司 2.0（v4.04）
// ---------------------------------------------------------------------------
// 独立法人主体 + 严格公私分账：
//   1) 支持多私企并存（最多 3 家，各有干线/郊区高架/加密接驳定位与回报率），支持 PPP 多方竞标；
//   2) 公私严格分账：私铁票款、站商与运营成本不再重复计入政府主账，政府只支付真实的 PPP 可用性付费、
//      私铁运营补贴（独立比例，可调 0%/35%/70%）与定向购车补贴；
//   3) 融资梯度：全款自建（可经政府规划审批） → VGF 自筹共担（35%–100% 造价，大幅降低月付） → 全额 PPP；
//   4) 财务闭环：持续亏损且现金跌破底线触发经营危机（可选择财政纾困降费 / 折价国有化 / 放任缩编），
//      健康私铁线路也支持随时溢价收购国有化与定向提频补贴。
(function (CM) {
  const U = CM.U;
  const P = CM.Private = {};

  P.REVIEW_MONTHS = 6;     // 每 6 个月评估一次
  P.SEED_YEARS = 0.45;     // 初始自有资金 ≈ 本级年度财政额度 × 0.45
  P.SEED_MIN = 20000;      // 万元
  P.SEED_MAX = 4000000;
  P.MAX_SELF = 6;          // 单家私企自建线路上限
  P.MAX_PRIVATE = 3;       // 单城最多私营铁路公司数
  P.PROP_TTL = 12;         // 提案未批复超过 12 个月自动撤回
  P.VGF_MIN_SHARE = 0.35;  // 自有资金达到造价 35% 时优先提出 VGF 联合投资而非全额 PPP

  // 公司定位画像：影响选线距离、高架/地下倾向、期望回报率与涂装色
  P.STYLES = [
    { id: 'trunk',  name: '干线综合型', color: '#d4537e', irr: 0.080, desc: '主攻高密度干线走廊，资金实力较强' },
    { id: 'suburb', name: '郊区快线型', color: '#c46b1a', irr: 0.074, desc: '擅长外围高架快线，造价低、竞标积极' },
    { id: 'feeder', name: '加密接驳型', color: '#7f56d9', irr: 0.086, desc: '偏好中短程加密与既有站无缝换乘' },
  ];

  // 马鞍山、和县及其双城剧本的首家私营主体固定叫「宁马轨道交通」（现实投资主体）
  const MS_HX = { ms: 1, ms27: 1, ms30: 1, hx: 1, hx27: 1, mshx: 1, mshx_hx: 1, msnj: 1, msnj_ms: 1 };
  const MS_EXTRA = ['雨山', '当涂', '和州', '花山', '博望', '江宁'];
  // 主要城市本地字号；其余城市从地图 regions 中提取
  const LOCAL = {
    bj: ['京华', '燕山', '西山', '通惠'], sh: ['申城', '黄浦', '吴淞', '沪西'],
    gz: ['岭南', '珠江', '五羊', '白云'], gf: ['广佛', '岭南', '珠江', '禅城'],
    gffs: ['佛山', '禅城', '南海', '顺德'], sz: ['鹏城', '深南', '南山', '梧桐'],
    nj: ['金陵', '秦淮', '江宁', '钟山'], hz: ['钱塘', '西湖', '之江', '运河'],
    wh: ['江城', '汉阳', '楚天', '东湖'], hk: ['香江', '九龙', '维港', '新界'],
    cq: ['巴渝', '嘉陵', '两江', '山城'], tj: ['津门', '海河', '滨海', '沽上'],
    cd: ['锦城', '蓉城', '天府', '岷江'], qd: ['琴岛', '胶州', '崂山', '浮山'],
    xa: ['长安', '关中', '曲江', '渭水'], su: ['姑苏', '吴中', '太湖', '金鸡'],
    nb: ['甬城', '三江', '东钱', '明州'],
    tk: ['武藏野', '多摩川', '城西', '京滨'], ny: ['曼哈顿', '布鲁克林', '哈德逊', '皇后'],
    ny1900: ['曼哈顿', '布鲁克林', '哈德逊', '皇后'], pa: ['塞纳', '蒙马特', '左岸'],
    ld: ['泰晤士', '格林尼治', '伦敦城'], mi: ['比斯坎', '珊瑚', '迈阿密'],
    sg: ['狮城', '海峡', '裕廊'], sg1980: ['狮城', '海峡', '裕廊'],
    tp: ['淡水', '艋舺', '大稻埕'], sy: ['悉尼', '帕拉马塔', '港湾'],
  };
  const SUFFIX = ['轨道交通', '铁道', '快轨'];

  P.mapId = function (g) {
    return (g && g.mapId) || CM.mapId || '';
  };

  P.styleOf = function (c) {
    const id = (c && c.style) || 'trunk';
    return P.STYLES.find(function (x) { return x.id === id; }) || P.STYLES[0];
  };

  // 私营主体的名字：宁马系地图首家固定，第 2/3 家及外地按本地地名生成且避免重名
  P.nameFor = function (g, seq) {
    const id = P.mapId(g);
    const nSeq = Math.abs(seq | 0);
    if (MS_HX[id] && nSeq === 0) return '宁马轨道交通';
    const pool = (MS_HX[id] ? MS_EXTRA : (LOCAL[id] || [])).slice();
    const m = CM.MAPS && CM.MAPS[id];
    const regs = m && m.data && m.data.regions;
    if (regs) for (const r of regs) {
      if (!r || r.passOnly) continue;
      const n = String(r.name || '').replace(/(新区|区|县|市|镇|街道|乡)$/, '');
      if (n.length >= 2 && n.length <= 3 && pool.indexOf(n) < 0) pool.push(n);
    }
    if (!pool.length) { const nm = (m && m.name) || '城市'; pool.push(nm.slice(0, 2)); }
    const used = new Set((g && g.companies || []).map(function (x) { return x.name; }));
    for (let k = 0; k < pool.length * SUFFIX.length; k++) {
      const idx = (nSeq + k) % pool.length;
      const cand = pool[idx] + SUFFIX[(nSeq + k) % SUFFIX.length];
      if (!used.has(cand)) return cand;
    }
    return pool[nSeq % pool.length] + SUFFIX[nSeq % SUFFIX.length] + (nSeq + 1);
  };

  P.enabled = function (g) {
    if (!g || !g.econ) return false;
    if (g.econ.isFree && g.econ.isFree()) return false;
    if (P.mapId(g) === 'tutorial') return false;
    return !!(CM.Companies && CM.AIRoute && CM.PPP);
  };

  P.ensure = function (g) {
    if (!g) return null;
    if (!g.priv || typeof g.priv !== 'object') g.priv = {};
    if (g.priv.base == null) g.priv.base = (typeof g.ym === 'function' ? g.ym() : 0);
    if (g.priv.seq == null) g.priv.seq = 0;
    return g.priv;
  };

  // 初始自有资金：按本级年度财政额度折算（第 2/3 家规模略小，形成梯队）
  P.seed = function (g, rank) {
    const E = g && g.econ;
    if (!E || !E.grantFor || !g.clock) return P.SEED_MIN;
    const year = E.grantFor(g.clock.y, g.clock.m) * 12;
    const scale = rank ? Math.max(0.55, 1 - rank * 0.2) : 1;
    return U.clamp(year * P.SEED_YEARS * scale, P.SEED_MIN, P.SEED_MAX);
  };

  // 全部私营铁路公司列表
  P.orgs = function (g) {
    if (!g || !Array.isArray(g.companies)) return [];
    return g.companies.filter(function (x) { return x && x.kind === 'private'; });
  };

  // 首家私营公司（不存在时自动创建，兼容旧调用）
  P.org = function (g) {
    const R = CM.Companies;
    if (!R) return null;
    R.ensure(g);
    let c = (g.companies || []).find(function (x) { return x.kind === 'private'; });
    if (c) {
      if (!c.fin) c.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 };
      if (!c.style) c.style = 'trunk';
      return c;
    }
    const s = P.ensure(g);
    const nm = P.nameFor(g, s.seq);
    const legacy = (g.companies || []).find(function (x) { return !x.kind && x.name === nm; });
    if (legacy) {
      legacy.kind = 'private';
      legacy.style = 'trunk';
      legacy.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 };
      return legacy;
    }
    return P.addPrivate(g, 'trunk', true);
  };

  // 新增一家私营铁路公司（最多 MAX_PRIVATE 家，带定位画像与独立资本金）
  P.addPrivate = function (g, styleId, quiet) {
    const R = CM.Companies;
    if (!R || !P.enabled(g)) return null;
    R.ensure(g);
    const cur = P.orgs(g);
    if (cur.length >= P.MAX_PRIVATE) return null;
    const s = P.ensure(g);
    const st = P.STYLES.find(function (x) { return x.id === styleId; }) || P.STYLES[cur.length % P.STYLES.length];
    const nm = P.nameFor(g, s.seq);
    const id = R.add(g, nm);
    if (id < 0) return null;
    const c = R.get(g, id);
    c.kind = 'private';
    c.style = st.id;
    c.color = st.color;
    c.fin = { cash: P.seed(g, cur.length), built: 0, lossStreak: 0, distress: false };
    s.seq++;
    if (g.logEvent && !quiet) g.logEvent({
      tag: '经营', title: '新私营铁道公司进驻',
      desc: c.name + '（' + st.name + '）成立，注册资本 ' + U.fmtMoney(c.fin.cash) + '，可与现有私铁共同参与走廊建设与 PPP 竞标。',
    }); else if (g.logEvent && cur.length === 0) g.logEvent({
      tag: '经营', title: '私营铁路公司成立',
      desc: c.name + '（' + st.name + '）成立，注册资本 ' + U.fmtMoney(c.fin.cash) + '；它每 ' + P.REVIEW_MONTHS + ' 个月评估一次线路投资，支持全款自建、VGF 联合投资与 PPP 竞标。',
    });
    return c;
  };

  P.isPrivate = function (g, id) {
    const c = g && g.companies && g.companies.find(function (x) { return x.id === id; });
    return !!(c && c.kind === 'private');
  };

  P.hasPrivateLines = function (g) {
    if (!g || !g.net || !g.net.lines) return false;
    for (const lid in g.net.lines) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      if (P.isPrivate(g, L.coId != null ? L.coId : 0)) return true;
    }
    return false;
  };

  // ---------------- 月度：严格分账记账 + 补贴实付 + 自主维保 + 危机检测 ----------------
  P.settle = function (g, c) {
    const fin = c.fin || (c.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 });
    const pnl = (CM.Clearing && CM.Clearing.pnl) ? CM.Clearing.pnl(g) : null;
    const p = pnl && pnl[c.id];
    const fare = p ? (p.fare || 0) : 0;
    const commerce = p ? (p.commerce || 0) : 0;
    const sub = p ? (p.sub || 0) : 0;
    const ops = p ? (p.cost || 0) : 0;
    // 政府实际从公账拨付给私铁的运营补贴（公私分账下不再虚记）
    const E = g && g.econ;
    if (sub > 0.01 && E && !E.isFree()) {
      E.spend('pppOut', sub);
      E.log('pppOut', -sub, 'ppp', '私营铁道运营补贴：' + c.name, { y: g.clock.y, m: g.clock.m, d: 1 });
    }
    // 本月实际收到的 PPP 可用性付费（已在 CM.PPP.monthly 扣除超额分成与拥挤考核）
    let ap = 0;
    if (fin._apPaid != null) {
      ap = fin._apPaid;
      fin._apPaid = null;
    } else {
      const s = CM.PPP && CM.PPP.ensure(g);
      if (s) for (const k of s.contracts) {
        if (k.orgId === c.id && k.state === 'run' && k.funded !== 'self') ap += (k.apM || 0);
      }
    }
    const net = fare + commerce + sub + ap - ops;
    fin.cash = (fin.cash || 0) + net;
    fin.ym = typeof g.ym === 'function' ? g.ym() : null;
    fin.fare = fare; fin.commerce = commerce; fin.sub = sub; fin.ops = ops; fin.ap = ap; fin.net = net;

    // 亏损计数与财务危机判定
    if (fin.cash < 0 && net < -1) fin.lossStreak = (fin.lossStreak || 0) + 1;
    else if (fin.cash >= 0) fin.lossStreak = 0;
    const floor = -Math.max(15000, P.seed(g, 0) * 0.25);
    const wasDistress = !!fin.distress;
    if (fin.cash < floor || (fin.cash < 0 && (fin.lossStreak || 0) >= 12)) {
      fin.distress = true;
      if (!wasDistress && g.logEvent) g.logEvent({
        tag: '经营', title: '私营铁道陷入财务危机：' + c.name,
        desc: c.name + ' 资金跌至 ' + U.fmtMoney(fin.cash) + '，已暂停扩张。可在「多公司运营」面板选择注资纾困（换取 PPP 永久降价 20%）、折价国有化接管或放任缩编。',
      });
    } else if (fin.cash >= 0) {
      fin.distress = false;
    }

    // 自主车队维保：资金充裕且拥挤时自动用自有资金增购列车
    if (CM.Fleet && CM.Fleet.maintainPrivate) {
      const fm = CM.Fleet.maintainPrivate(g, c);
      if (fm && fm.bought > 0 && g.logEvent) g.logEvent({
        tag: '运营', title: c.name + ' 自主增购列车',
        desc: c.name + ' 动用自有资金 ' + U.fmtMoney(fm.cost) + ' 为高负荷线路增配 ' + fm.bought + ' 列列车。',
      });
    }
    return net;
  };

  // ---------------- 每月推进：结算全私企 + 自然引入竞争对手 + 定期评估 ----------------
  P.monthly = function (g) {
    if (!P.enabled(g)) return;
    const s = P.ensure(g);
    P.org(g);   // 确保至少有 1 家私铁
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    // 城市规模扩大且开局满 3 年后，自动引入第 2 家「郊区快线型」私铁形成竞争（玩家也可手动提前引入）
    const stCount = g.net && g.net.stations ? Object.keys(g.net.stations).length : 0;
    if (P.orgs(g).length < 2 && ym - s.base >= 36 && stCount >= 14) {
      P.addPrivate(g, 'suburb');
    }
    const list = P.orgs(g);
    for (const c of list) P.settle(g, c);
    if (CM.PPP && CM.PPP.expire) CM.PPP.expire(g, ym);
    if (ym <= s.base) return;
    if ((ym - s.base) % P.REVIEW_MONTHS !== 0) return;
    // 轮流由各家非危机私铁评估投资机会（同一月最多产生 1 份新提案，避免弹窗刷屏）
    const turn = Math.floor((ym - s.base) / P.REVIEW_MONTHS);
    for (let k = 0; k < list.length; k++) {
      const c = list[(turn + k) % list.length];
      if (!c || (c.fin && c.fin.distress)) continue;
      const r = P.review(g, c, ym);
      if (r && r.ok) break;
    }
  };

  // ---------------- 投资决策：全款自建 / VGF 联合投资 / 全额 PPP 竞标 ----------------
  P.review = function (g, c, ym) {
    const s = CM.PPP && CM.PPP.ensure(g);
    if (!s || !c) return null;
    if (c.fin && c.fin.distress) {
      P.note(g, c, ym, '处于财务危机中，暂停新线投资。');
      return null;
    }
    if (s.contracts.some(function (k) { return k.orgId === c.id && k.state === 'build'; })) return null;
    if (s.props.some(function (p) { return p.orgId === c.id; })) return null;
    const A = CM.AIRoute;
    if (!A || !A.choose) return null;
    const st = P.styleOf(c);
    const pick = A.choose(g, c.id, { tryN: 8, style: st.id });
    if (!pick || !pick.ok) {
      P.note(g, c, ym, '本次未发现达标走廊（密度、覆盖或区域开放限制），半年后再看。');
      return null;
    }
    const capex = pick.est.cost || 0;
    const cash = c.fin ? (c.fin.cash || 0) : 0;
    const selfCount = P.selfLines(g, c) + P.selfBuilding(g, c);

    // 1) 自有资金充足且未超自建上限：走自建（受「规划审批」开关控制）
    if (cash >= capex && selfCount < P.MAX_SELF) {
      const needApproval = !!(g.coRule && g.coRule.selfApproval);
      if (needApproval && CM.PPP && CM.PPP.proposeSelf) {
        const r = CM.PPP.proposeSelf(g, c.id, pick);
        if (r && r.ok) {
          P.note(g, c, ym, '自有资金充足（' + U.fmtMoney(cash) + '），已提交 ' + pick.route.km.toFixed(1) + ' km 自建规划许可申请，等待政府审批。');
          return r;
        }
      }
      return P.startSelf(g, c, pick, ym);
    }

    // 2) 自有资金达到造价 35%+：走 VGF 混合融资（私企先掏一笔资本金，显著降低政府月付）
    if (cash >= capex * P.VGF_MIN_SHARE && capex > 0) {
      const selfEq = Math.min(cash * 0.80, capex * 0.70);
      P.note(g, c, ym, '自有资金 ' + U.fmtMoney(cash) + ' 不足全款，愿自筹 ' + U.fmtMoney(selfEq) + '（' + Math.round(selfEq / capex * 100) + '%）与政府做 VGF 联合投资。');
      const r = CM.PPP.propose(g, c.id, pick, { kind: 'vgf', selfEquity: selfEq, irr: st.irr });
      if (!r.ok && r.why) P.note(g, c, ym, (c.fin.lastNote || '') + '（' + r.why + '）');
      return r;
    }

    // 3) 资金不足：转为全额 PPP（存在多家私企时自动触发竞标）
    if (cash >= capex) {
      P.note(g, c, ym, '自有线路已达 ' + selfCount + '/' + P.MAX_SELF + ' 条上限，这条改为申请 PPP。');
    } else {
      P.note(g, c, ym, '自有资金 ' + U.fmtMoney(cash) + ' 不足造价 ' + U.fmtMoney(capex) + '，转为申请 PPP。');
    }
    const r = CM.PPP.propose(g, c.id, pick, { irr: st.irr });
    if (!r.ok && r.why) P.note(g, c, ym, (c.fin.lastNote || '') + '（' + r.why + '）');
    return r;
  };

  // 自有资金自建的已通车线路（严格排除活跃 PPP/VGF 合同线路，消除双重计数）
  P.selfLines = function (g, c) {
    const s = g && g.ppp;
    const pppLineIds = new Set();
    if (s && Array.isArray(s.contracts)) {
      for (const k of s.contracts) {
        if (k.orgId === c.id && k.funded !== 'self' && k.lineId != null && k.state !== 'ended') pppLineIds.add(k.lineId);
      }
    }
    let n = 0;
    for (const lid in (g.net && g.net.lines)) {
      const L = g.net.lines[lid];
      if (L && !L.rail && L.owner === c.id && !pppLineIds.has(lid) && L.funded !== 'ppp' && L.funded !== 'vgf') n++;
    }
    return n;
  };

  // 在建中的自建合同数（只计 state === 'build'，不重复计入已通车合同）
  P.selfBuilding = function (g, c) {
    const s = g && g.ppp;
    if (!s || !Array.isArray(s.contracts)) return 0;
    return s.contracts.filter(function (k) { return k.orgId === c.id && k.funded === 'self' && k.state === 'build'; }).length;
  };

  // 自建开工（自建不锁政府 PPP 冷却期 s.cdUntil）
  P.startSelf = function (g, c, pick, ym) {
    const s = CM.PPP.ensure(g);
    const route = pick.route, est = pick.est;
    const capex = est.cost || 0;
    const km = route.km || 0;
    const months = Math.round(U.clamp(km * 4, 24, 60));
    c.fin.cash = (c.fin.cash || 0) - capex;
    const key = 's' + (s.nextId++);
    s.contracts.push({
      id: key, title: c.name + ' · ' + km.toFixed(1) + ' km', orgId: c.id,
      apM: 0, ask: 0, years: 0, funded: 'self',
      route: { pts: route.pts, stations: route.stations, km: km, type: route.type || 'underground', size: route.size || 'M' },
      km: km, equity: capex, start: ym, buildMonths: months, state: 'build', lineId: null, paid: 0,
    });
    c.fin.built = (c.fin.built || 0) + 1;
    const tName = (CM.CFG && CM.CFG.metro && CM.CFG.metro.typeName && CM.CFG.metro.typeName[route.type || 'underground']) || '地下';
    P.note(g, c, ym, '自有资金 ' + U.fmtMoney(capex) + ' 自建 ' + km.toFixed(1) + ' km（' + tName + '·' + (route.size || 'M') + '型站），不申请政府付费。');
    if (g.logEvent) g.logEvent({
      tag: '建设', title: '私营铁路自建开工',
      desc: c.name + ' 自筹 ' + U.fmtMoney(capex) + ' 建设 ' + km.toFixed(1) + ' km、' + route.stations.length + ' 站（' + tName + '），工期 ' + months + ' 个月。建成后线路与票款均归其所有，政府不付建设费。',
    });
    return { ok: true, self: true };
  };

  // ---------------- 危机处置与资产收购（国有化） ----------------
  // 1) 财政纾困：政府出资补平私铁负现金，换取其名下所有在营/在建 PPP 合同可用性付费永久降价 20%
  P.bailout = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'private' || !c.fin) return { ok: false, why: '不是私营公司' };
    const need = Math.max(10000, Math.round(Math.max(0, -(c.fin.cash || 0)) * 1.15));
    const E = g.econ;
    if (E && !E.isFree() && !E.canAffordBuild(need)) return { ok: false, why: '财政资金不足：需要 ' + U.fmtMoney(need) };
    if (E && !E.isFree()) {
      E.spend('pppOut', need);
      E.log('pppOut', -need, 'ppp', '私营铁道纾困注资：' + c.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d });
    }
    c.fin.cash = (c.fin.cash || 0) + need;
    c.fin.distress = false;
    c.fin.lossStreak = 0;
    let cutN = 0;
    const s = CM.PPP && CM.PPP.ensure(g);
    if (s) for (const k of s.contracts) {
      if (k.orgId === orgId && k.state !== 'ended' && k.funded !== 'self' && k.apM > 0) {
        k.apM *= 0.80; k.ask = (k.ask || 0) * 0.80; cutN++;
      }
    }
    P.note(g, c, g.ym(), '获政府注资纾困 ' + U.fmtMoney(need) + (cutN ? '，' + cutN + ' 份 PPP 合同月付永久下调 20%。' : '，现金流恢复正常。'));
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '政府纾困注资：' + c.name,
      desc: '财政注资 ' + U.fmtMoney(need) + ' 化解 ' + c.name + ' 资金链危机' + (cutN ? '，换取其 ' + cutN + ' 份 PPP 合同可用性付费永久降低 20%' : '') + '。',
    });
    return { ok: true, cost: need, cutContracts: cutN };
  };

  // 2) 单条私营线路收购估值（万元）
  P.buyoutValue = function (g, lid) {
    const L = g && g.net && g.net.lines && g.net.lines[lid];
    if (!L || !P.isPrivate(g, L.owner != null ? L.owner : (L.coId || 0))) return 0;
    const s = g.ppp;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const ct = s && s.contracts && s.contracts.find(function (k) { return k.lineId === lid && k.state !== 'ended'; });
    const owner = CM.Companies && CM.Companies.get(g, L.owner != null ? L.owner : L.coId);
    const distressMul = (owner && owner.fin && owner.fin.distress) ? 0.55 : 1.0;
    let val = 0;
    if (ct && ct.funded !== 'self' && ct.apM > 0) {
      const remY = Math.max(1, ((ct.years || 25) * 12 - Math.max(0, ym - ct.start - (ct.buildMonths || 0))) / 12);
      const pv = CM.AIRoute && CM.AIRoute.pvFactor ? CM.AIRoute.pvFactor(0.05, remY) : remY * 0.7;
      val = ct.apM * 12 * pv * 0.82;
    } else {
      const eq = (ct && ct.equity) || 0;
      let km = (ct && ct.km) || 0;
      if (!km && g.compiled && g.compiled.routes) {
        for (const rt of g.compiled.routes) if (rt.lineId === lid) { km = (rt.lenM || 0) / 1000; break; }
      }
      const ci = g.econ && g.econ.costIndex ? g.econ.costIndex(g.clock.y) : 1;
      const base = eq > 0 ? eq : Math.max(15000, km * 35000 * ci);
      val = base * 0.72;
    }
    return Math.max(5000, Math.round(val * distressMul));
  };

  // 3) 溢价/折价收购单条私营线路国有化
  P.buyoutLine = function (g, lid) {
    const R = CM.Companies;
    const L = g && g.net && g.net.lines && g.net.lines[lid];
    if (!L) return { ok: false, why: '线路不存在' };
    const orgId = L.owner != null ? L.owner : R.lineCo(L);
    if (!P.isPrivate(g, orgId)) return { ok: false, why: '不是私营资产' };
    const price = P.buyoutValue(g, lid);
    const E = g.econ;
    if (E && !E.isFree() && !E.canAffordBuild(price)) return { ok: false, why: '建设资金不足：需要 ' + U.fmtMoney(price) };
    if (E && !E.isFree()) {
      E.spendBuild({ construction: price }, '收购私营线路：' + L.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d }, true);
    }
    const seller = R.get(g, orgId);
    if (seller && seller.fin) seller.fin.cash = (seller.fin.cash || 0) + price;
    // 移交产权、公司归属与列车所有权
    L.owner = 0;
    delete L.funded;
    R.assign(g, lid, 0);
    if (CM.Fleet && CM.Fleet.transferLineTrainsToPublic) CM.Fleet.transferLineTrainsToPublic(g, lid);
    const s = CM.PPP && CM.PPP.ensure(g);
    if (s) for (const k of s.contracts) if (k.lineId === lid && k.state !== 'ended') k.state = 'ended';
    g.netVersion = (g.netVersion || 0) + 1;
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '收购私营线路国有化：' + L.name,
      desc: '政府出资 ' + U.fmtMoney(price) + ' 从 ' + (seller ? seller.name : '私营公司') + ' 买断 ' + L.name + '，已转入公营线网并解锁编辑权限。',
    });
    return { ok: true, price: price };
  };

  // 4) 整体接管/国有化陷入危机的私营公司
  P.nationalizeCompany = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'private') return { ok: false, why: '不是私营公司' };
    const lids = [];
    for (const lid in (g.net && g.net.lines)) {
      const L = g.net.lines[lid];
      if (L && !L.rail && (L.owner === orgId || R.lineCo(L) === orgId)) lids.push(lid);
    }
    let total = 0;
    for (const lid of lids) total += P.buyoutValue(g, lid);
    if (!lids.length) total = 0;
    const E = g.econ;
    if (total > 0 && E && !E.isFree() && !E.canAffordBuild(total)) {
      return { ok: false, why: '资金不足：整体接管需要 ' + U.fmtMoney(total) };
    }
    if (total > 0 && E && !E.isFree()) {
      E.spendBuild({ construction: total }, '国有化接管：' + c.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d }, true);
    }
    for (const lid of lids) {
      const L = g.net.lines[lid];
      if (!L) continue;
      L.owner = 0;
      delete L.funded;
      R.assign(g, lid, 0);
      if (CM.Fleet && CM.Fleet.transferLineTrainsToPublic) CM.Fleet.transferLineTrainsToPublic(g, lid);
    }
    const s = CM.PPP && CM.PPP.ensure(g);
    if (s) {
      for (const k of s.contracts) if (k.orgId === orgId && k.state !== 'ended') k.state = 'ended';
      s.props = s.props.filter(function (p) { return p.orgId !== orgId; });
    }
    const nm = c.name;
    R.remove(g, orgId);
    g.netVersion = (g.netVersion || 0) + 1;
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '国有化接管：' + nm,
      desc: '政府出资 ' + U.fmtMoney(total) + ' 接管 ' + nm + ' 全部 ' + lids.length + ' 条线路并终止其 PPP 付费义务，资产已归入公营线网。',
    });
    return { ok: true, cost: total, lines: lids.length };
  };

  P.note = function (g, c, ym, text) {
    if (!c.fin) c.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 };
    c.fin.lastNote = text;
    c.fin.lastReview = ym;
  };

  // 下次评估还有几个月（面板显示用）
  P.nextReview = function (g, c) {
    const s = P.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (ym <= s.base) return s.base + P.REVIEW_MONTHS - ym;
    const k = Math.ceil((ym - s.base) / P.REVIEW_MONTHS);
    return s.base + k * P.REVIEW_MONTHS - ym;
  };
})(window.CM);
