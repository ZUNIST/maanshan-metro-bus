'use strict';
// 建设草案「按线路融资」引擎（v5.82）
// ---------------------------------------------------------------------------
// 1. 公营草案：每条变动线路可独立选择资金来源：
//    - fiscal：财政直出（专项资金 → 一般资金，默认）
//    - bond  ：定向发债（special / local / policy / ct），确认时同步发行债券入专项户抵扣
//    - ppp   ：PPP 特许经营（15 年，前期 0 财政，月付受 12% 财承上限约束）
//    - rnp   ：以地补铁 R+P（按变动车站授信抵扣，上限造价 45%）
//    - spv   ：跨城联合体 SPV（仅多城剧本：20% 资本金 + 80% 贴息 SPV 债）
// 2. 私铁草案：每条线路可独立选择补差方式（loan / equity / grant / ppp / rnp），
//    缺省继承私铁规划栏的全局 coPayMode。
(function (CM) {
  const U = CM.U;
  const DF = CM.DraftFinance = {};

  DF.PUB_MODES = [
    { id: 'fiscal', label: '财政' },
    { id: 'loan',   label: '项目贷' },
    { id: 'bond',   label: '发债' },
    { id: 'ppp',    label: 'PPP' },
    { id: 'rnp',    label: '以地补铁' },
    { id: 'spv',    label: '跨城SPV' },
  ];
  DF.PRIV_MODES = [
    { id: 'loan',   label: '银行贷' },
    { id: 'equity', label: '股权' },
    { id: 'grant',  label: '拨款' },
    { id: 'ppp',    label: 'PPP' },
    { id: 'rnp',    label: '以地补铁' },
  ];
  DF.BOND_KINDS = [
    { id: 'special', label: '专项债' },
    { id: 'local',   label: '地方债' },
    { id: 'policy',  label: '政策性贷' },
    { id: 'ct',      label: '城投债' },
  ];

  const SHARED_KEY = '__shared__';
  DF.SHARED_KEY = SHARED_KEY;

  function isMultiCity(g) {
    return !!(g && g.econ && g.econ.cityAccounts && CM.Guangfo && CM.Guangfo.ids && CM.Guangfo.ids.length >= 2);
  }
  function activeCity(g) {
    if (isMultiCity(g)) return CM.Guangfo.activeCity(g);
    return null;
  }
  function cityName(g, cid) {
    if (cid && CM.Guangfo && CM.Guangfo.names) return CM.Guangfo.names[cid] || cid;
    return (CM.DATA && CM.DATA.city) || '本市';
  }
  function privateOrgs(g) {
    return (g && Array.isArray(g.companies)) ? g.companies.filter(function (c) { return c && c.kind === 'private'; }) : [];
  }
  function pickOrg(g, orgId) {
    const list = privateOrgs(g);
    if (!list.length) return null;
    if (orgId != null) {
      const hit = list.find(function (c) { return String(c.id) === String(orgId); });
      if (hit) return hit;
    }
    return list[0];
  }

  DF.ensure = function (draft) {
    if (!draft) return {};
    if (!draft.lineFunding || typeof draft.lineFunding !== 'object') draft.lineFunding = {};
    return draft.lineFunding;
  };

  DF.get = function (draft, key, isPriv, defaultMode) {
    const map = DF.ensure(draft);
    const raw = map[key];
    const defMode = defaultMode || (isPriv ? 'equity' : 'fiscal');
    if (raw && typeof raw === 'object') {
      return {
        mode: raw.mode || defMode,
        bondKind: raw.bondKind || 'special',
        bondTerm: raw.bondTerm || null,
        orgId: raw.orgId != null ? raw.orgId : null,
      };
    }
    return { mode: defMode, bondKind: 'special', bondTerm: null, orgId: null };
  };

  DF.set = function (g, key, patch) {
    if (!g || !g.draft) return false;
    const map = DF.ensure(g.draft);
    const cur = map[key] && typeof map[key] === 'object' ? Object.assign({}, map[key]) : {};
    Object.assign(cur, patch);
    map[key] = cur;
    g.draft.ver = (g.draft.ver || 0) + 1;
    if (g.emit) g.emit('draft');
    return true;
  };

  DF.setAll = function (g, mode) {
    if (!g || !g.draft) return false;
    const pvOrg = CM.Private && CM.Private.planOrg ? CM.Private.planOrg(g) : null;
    const ev = g.draftEval();
    const groups = DF.extractLineCosts(g, ev, g.draft.net);
    const map = DF.ensure(g.draft);
    for (const grp of groups) {
      if (grp.key === SHARED_KEY && (mode === 'ppp' || mode === 'spv')) continue;
      const cur = map[grp.key] && typeof map[grp.key] === 'object' ? Object.assign({}, map[grp.key]) : {};
      cur.mode = mode;
      if (mode === 'bond' && !cur.bondKind) cur.bondKind = 'special';
      map[grp.key] = cur;
    }
    if (pvOrg && CM.Private && CM.Private.setPlanCoPay) {
      const privValid = ['loan', 'equity', 'grant', 'ppp', 'rnp'];
      if (privValid.indexOf(mode) >= 0) CM.Private.setPlanCoPay(g, mode);
    }
    g.draft.ver = (g.draft.ver || 0) + 1;
    if (g.emit) g.emit('draft');
    return true;
  };

  DF.signature = function (g, draft) {
    if (!draft || !draft.lineFunding) return '';
    const keys = Object.keys(draft.lineFunding).sort();
    if (!keys.length) return '';
    return keys.map(function (k) {
      const v = draft.lineFunding[k] || {};
      return k + ':' + (v.mode || '') + ':' + (v.bondKind || '') + ':' + (v.bondTerm || '') + ':' + (v.orgId == null ? '' : v.orgId);
    }).join(';');
  };

  // ---------------- 按线路归集工程净造价 ----------------
  DF.extractLineCosts = function (g, ev, targetNet) {
    const M = CM.Metro;
    const baseNet = (g && g.net) || { lines: {}, stations: {}, segments: {} };
    const net = targetNet || (g && g.draft && g.draft.net) || baseNet;
    const multi = isMultiCity(g);
    const actCid = activeCity(g);
    const groups = new Map();

    const getGroup = function (key) {
      if (!groups.has(key)) {
        const L = key === SHARED_KEY ? null : ((net.lines && net.lines[key]) || (baseNet.lines && baseNet.lines[key]) || null);
        const sys = (L && M && M.sysOf) ? M.sysOf(L) : 'metro';
        groups.set(key, {
          key: key,
          name: key === SHARED_KEY ? '公共 / 独立站点与通道' : ((L && L.name) || key),
          color: key === SHARED_KEY ? '#64748b' : ((L && L.color) || '#2f6fb6'),
          sys: sys,
          isNew: key !== SHARED_KEY && !(baseNet.lines && baseNet.lines[key]),
          rawCost: 0,
          refund: 0,
          cost: 0,
          stSet: new Set(),
          stCount: 0,
          km: 0,
          byKind: {},
          cityRaw: {},
          citySplit: {},
          leadCity: actCid,
        });
      }
      return groups.get(key);
    };

    // 预扫描本次涉及的变动线路集合（用来合理分摊多线换乘站造价）
    const touchedLines = new Set();
    const items = (ev && Array.isArray(ev.items)) ? ev.items : [];
    for (const it of items) {
      if (!it || it.kind === 'fleet') continue;
      const ref = it.ref;
      if (!ref) continue;
      const seg = (net.segments && net.segments[ref]) || (baseNet.segments && baseNet.segments[ref]);
      if (seg && seg.line) touchedLines.add(seg.line);
      else if ((net.lines && net.lines[ref]) || (baseNet.lines && baseNet.lines[ref])) touchedLines.add(ref);
    }

    const linesOfStation = function (sid) {
      const sSet = new Set();
      for (const s of Object.values(net.segments || {})) {
        if (s && s.line && (s.a === sid || s.b === sid)) sSet.add(s.line);
      }
      if (!sSet.size) {
        for (const s of Object.values(baseNet.segments || {})) {
          if (s && s.line && (s.a === sid || s.b === sid)) sSet.add(s.line);
        }
      }
      const arr = Array.from(sSet);
      const tArr = arr.filter(function (lid) { return touchedLines.has(lid); });
      return tArr.length ? tArr : arr;
    };

    const cityOfCoord = function (x, y) {
      if (!multi) return null;
      if (x != null && y != null && g.city && CM.Guangfo && CM.Guangfo.cityAt) {
        return CM.Guangfo.cityAt(g.city, x, y);
      }
      return actCid;
    };

    const addItem = function (key, amt, kind, cid, stId, segKm) {
      const grp = getGroup(key);
      grp.rawCost += amt;
      if (kind) grp.byKind[kind] = (grp.byKind[kind] || 0) + amt;
      if (cid) grp.cityRaw[cid] = (grp.cityRaw[cid] || 0) + amt;
      if (stId) grp.stSet.add(stId);
      if (segKm > 0) grp.km += segKm;
    };

    for (const it of items) {
      if (!it || !(it.amount > 0) || it.kind === 'fleet') continue;
      const ref = it.ref;
      const kind = it.kind || 'construction';
      const seg = ref ? ((net.segments && net.segments[ref]) || (baseNet.segments && baseNet.segments[ref])) : null;
      if (seg && seg.line) {
        const sa = (net.stations && net.stations[seg.a]) || (baseNet.stations && baseNet.stations[seg.a]);
        const sb = (net.stations && net.stations[seg.b]) || (baseNet.stations && baseNet.stations[seg.b]);
        const cx = sa && sb ? (sa.x + sb.x) / 2 : (it.x != null ? it.x : null);
        const cy = sa && sb ? (sa.y + sb.y) / 2 : (it.y != null ? it.y : null);
        const segKm = seg.lenM ? (seg.lenM / 1000) : (sa && sb ? U.dist(sa.x, sa.y, sb.x, sb.y) * ((CM.CFG && CM.CFG.CELL_M) || 250) / 1000 : 0);
        addItem(seg.line, it.amount, kind, cityOfCoord(cx, cy), null, segKm);
        continue;
      }
      if (ref && ((net.lines && net.lines[ref]) || (baseNet.lines && baseNet.lines[ref]))) {
        addItem(ref, it.amount, kind, cityOfCoord(it.x, it.y), null, 0);
        continue;
      }
      const st = ref ? ((net.stations && net.stations[ref]) || (baseNet.stations && baseNet.stations[ref])) : null;
      if (st) {
        const ls = linesOfStation(ref);
        const cid = cityOfCoord(st.x, st.y);
        if (!ls.length) {
          addItem(SHARED_KEY, it.amount, kind, cid, ref, 0);
        } else {
          const share = it.amount / ls.length;
          for (const lid of ls) addItem(lid, share, kind, cid, ref, 0);
        }
        continue;
      }
      addItem(SHARED_KEY, it.amount, kind, cityOfCoord(it.x, it.y), null, 0);
    }

    // 抵扣公交改线/撤站回款
    const refItems = (ev && Array.isArray(ev.refundItems)) ? ev.refundItems : [];
    for (const ri of refItems) {
      if (!ri || !(ri.amount > 0)) continue;
      let targetKey = SHARED_KEY;
      if (ri.line && groups.has(ri.line)) targetKey = ri.line;
      else if (ri.ref) {
        const seg = (baseNet.segments && baseNet.segments[ri.ref]) || (net.segments && net.segments[ri.ref]);
        if (seg && seg.line && groups.has(seg.line)) targetKey = seg.line;
        else {
          const ls = linesOfStation(ri.ref);
          const hit = ls.find(function (lid) { return groups.has(lid); });
          if (hit) targetKey = hit;
        }
      }
      const grp = getGroup(targetKey);
      grp.refund += ri.amount;
    }

    // 若未计入 km，从 targetNet 估算新增/涉及区段里程与车站
    const out = [];
    for (const grp of groups.values()) {
      grp.cost = Math.max(0, Math.round(grp.rawCost - grp.refund));
      grp.rawCost = Math.round(grp.rawCost);
      grp.refund = Math.round(grp.refund);
      grp.stCount = grp.stSet.size;
      if (grp.key !== SHARED_KEY && grp.stCount === 0) {
        // 如果线路只有新区间但车站已存在，按其在线路上涉及到的两端站数估算（至少 0）
        for (const s of Object.values(net.segments || {})) {
          if (s && s.line === grp.key && !(baseNet.segments && baseNet.segments[s.id])) {
            if (s.a) grp.stSet.add(s.a);
            if (s.b) grp.stSet.add(s.b);
          }
        }
        grp.stCount = grp.stSet.size;
      }
      let topCid = actCid, topVal = -1;
      for (const cid in grp.cityRaw) {
        if (grp.cityRaw[cid] > topVal) { topVal = grp.cityRaw[cid]; topCid = cid; }
      }
      grp.leadCity = topCid;
      if (multi) {
        let sumC = 0;
        for (const cid in grp.cityRaw) sumC += Math.max(0, grp.cityRaw[cid] || 0);
        if (sumC > 0) {
          for (const cid in grp.cityRaw) grp.citySplit[cid] = grp.cityRaw[cid] / sumC;
        } else if (actCid) {
          grp.citySplit[actCid] = 1;
        }
      }
      if (grp.cost > 0 || grp.rawCost > 0) out.push(grp);
    }

    out.sort(function (a, b) {
      if (a.key === SHARED_KEY) return 1;
      if (b.key === SHARED_KEY) return -1;
      return b.cost - a.cost;
    });
    return out;
  };

  // ---------------- 公营草案逐线融资测算 ----------------
  DF.evaluatePublic = function (g, ev, targetNet) {
    const E = g && g.econ;
    const free = !!(E && E.isFree && E.isFree());
    const multi = isMultiCity(g);
    const actCid = activeCity(g);
    const y = g.clock.y;
    const draft = g.draft;
    const groups = DF.extractLineCosts(g, ev, targetNet);

    // 跨线共享额度池
    const bondRoomLeft = {};
    const getBondRoom = function (cid, kind) {
      const ck = cid || '_single';
      if (!bondRoomLeft[ck]) bondRoomLeft[ck] = {};
      if (bondRoomLeft[ck][kind] == null) {
        if (free || !E || !E.bondView) bondRoomLeft[ck][kind] = 0;
        else bondRoomLeft[ck][kind] = Math.max(0, E.bondView(kind, y, multi ? cid : null).room || 0);
      }
      return bondRoomLeft[ck][kind];
    };
    const loanRoomLeft = {};
    const getLoanRoom = function (cid) {
      const ck = cid || '_single';
      if (loanRoomLeft[ck] == null) {
        loanRoomLeft[ck] = (!free && CM.Fiscal && CM.Fiscal.loanHeadroom) ? CM.Fiscal.loanHeadroom(g, multi ? cid : 'main') : (free ? 1e12 : 0);
      }
      return loanRoomLeft[ck];
    };
    let pppRoomLeft = (CM.PPP && CM.PPP.headroom && !free) ? CM.PPP.headroom(g) : (free ? 1e12 : 0);

    const byCityFiscal = {};
    const addCityFiscal = function (cid, amt) {
      if (!(amt > 0)) return;
      const ck = cid || '_single';
      byCityFiscal[ck] = (byCityFiscal[ck] || 0) + amt;
    };

    const lines = [];
    let ok = true, reason = '', hasNonFiscal = false;
    let totalCost = 0, totalFiscal = 0, totalLoan = 0, totalBond = 0, totalPpp = 0, totalRnp = 0, totalSpvDebt = 0, totalMonthly = 0;
    const fiscalByKind = {};
    const fiscalAccounts = multi ? {} : null;
    if (multi && CM.Guangfo) {
      for (const cid of CM.Guangfo.ids) fiscalAccounts[cid] = {};
    }

    for (const grp of groups) {
      const cfg = DF.get(draft, grp.key, false, 'fiscal');
      const mode = free ? 'fiscal' : (cfg.mode || 'fiscal');
      const row = {
        key: grp.key, name: grp.name, color: grp.color, sys: grp.sys,
        cost: grp.cost, stCount: grp.stCount, km: grp.km, isNew: grp.isNew,
        leadCity: grp.leadCity, citySplit: grp.citySplit,
        mode: mode, bondKind: cfg.bondKind || 'special', bondTerm: cfg.bondTerm, orgId: cfg.orgId,
        ok: true, msg: '',
        fiscalPay: 0, loanAmt: 0, loanMonthly: 0, loanRate: 0, bondAmt: 0, pppAmt: 0, pppApM: 0, rnpAmt: 0, spvCap: 0, spvDebt: 0, monthlyCost: 0,
        bondRate: 0, bondTermUsed: 0, bondRoomAfter: 0, spvMembers: null, pppOrg: null,
      };
      totalCost += grp.cost;

      if (mode !== 'fiscal') hasNonFiscal = true;

      if (mode === 'fiscal' || grp.cost <= 0) {
        row.fiscalPay = grp.cost;
        row.msg = multi && grp.leadCity ? ('由' + cityName(g, grp.leadCity) + '等财政直付') : '财政专项 → 一般资金直付';
        if (grp.cost > 0) {
          addCityFiscal(grp.leadCity, grp.cost);
          for (const k in grp.byKind) fiscalByKind[k] = (fiscalByKind[k] || 0) + grp.byKind[k];
          if (multi) {
            for (const cid in grp.citySplit) {
              const ca = Math.round(grp.cost * grp.citySplit[cid]);
              if (ca > 0) fiscalAccounts[cid].construction = (fiscalAccounts[cid].construction || 0) + ca;
            }
          }
        }
      } else if (mode === 'loan') {
        const F = CM.Fiscal;
        if (!F || !F.calcMonthlyPay) {
          row.ok = false; row.msg = '项目贷模块未加载';
        } else {
          const cid = multi ? (grp.leadCity || CM.Guangfo.activeCity(g)) : 'main';
          const rate = F.projectLoanRate ? F.projectLoanRate(g, cid) : 0.032;
          const termM = F.LOAN_TERM_MONTHS || 240;
          const needM = F.calcMonthlyPay(grp.cost, rate, termM);
          const room = getLoanRoom(cid);
          if (room < 10) {
            row.ok = false;
            row.msg = '项目贷月供财承已满（剩 ' + U.fmtMoney(Math.max(0, room)) + '/月），可先提前结清旧贷或改用 PPP / 以地补铁';
          } else {
            const frac = needM <= room ? 1 : (room / needM);
            const loanAmt = frac >= 0.999 ? grp.cost : Math.floor(grp.cost * frac);
            const payM = frac >= 0.999 ? needM : Math.floor(room);
            row.loanAmt = loanAmt;
            row.loanRate = rate;
            row.loanMonthly = payM;
            row.monthlyCost = payM;
            row.fiscalPay = Math.max(0, grp.cost - loanAmt);
            loanRoomLeft[cid || '_single'] = Math.max(0, room - payM);
            totalLoan += loanAmt;
            totalMonthly += payM;
            if (row.fiscalPay > 0) addCityFiscal(grp.leadCity, row.fiscalPay);
            row.msg = '20年等额本息 ' + (rate * 100).toFixed(2) + '% · 月供 ' + U.fmtMoney(payM) +
              (row.fiscalPay > 0 ? (' · 首付补差 ' + U.fmtMoney(row.fiscalPay)) : ' · 0 首付');
          }
        }
      } else if (mode === 'bond') {
        const bDef = (CM.Economy && CM.Economy.BOND_DEF) ? CM.Economy.BOND_DEF[row.bondKind] : null;
        if (!E || !E.canBorrow || !E.canBorrow()) {
          row.ok = false; row.msg = '当前模式不支持发债';
        } else if (!bDef) {
          row.ok = false; row.msg = '债券品种无效';
        } else {
          const blk = E.bondBlock ? E.bondBlock(row.bondKind) : null;
          if (blk) {
            row.ok = false; row.msg = blk;
          } else {
            // 先使用玩家选定的债种，额度不足时自动按低息顺序顺延补足（special → policy → local → ct）
            const orderAll = ['special', 'policy', 'local', 'ct'];
            const seq = [row.bondKind].concat(orderAll.filter(function (k) { return k !== row.bondKind; }));
            let remNeed = grp.cost;
            let sumBond = 0, sumMonthly = 0;
            const split = [];
            const ck = grp.leadCity || '_single';
            for (const kd of seq) {
              if (remNeed <= 0) break;
              const d = CM.Economy.BOND_DEF[kd];
              if (!d) continue;
              if (E.bondBlock && E.bondBlock(kd)) continue;
              const room = getBondRoom(grp.leadCity, kd);
              if (room < 1) continue;
              const take = Math.min(remNeed, Math.floor(room));
              if (take <= 0) continue;
              const tUse = (kd === row.bondKind && row.bondTerm && d.terms.indexOf(row.bondTerm) >= 0) ? row.bondTerm : (d.terms.indexOf(20) >= 0 ? 20 : d.terms[0]);
              const q = E.bondQuote(kd, y, tUse);
              split.push({ kind: kd, name: d.name, term: tUse, amount: take, rate: q.rate });
              bondRoomLeft[ck][kd] = Math.max(0, room - take);
              sumBond += take;
              sumMonthly += Math.round((take * q.rate) / 12 + (d.amort === 'equal' ? take / (tUse * 12) : 0));
              remNeed -= take;
            }
            if (sumBond <= 0) {
              row.ok = false;
              row.msg = (multi ? cityName(g, grp.leadCity) : '') + '全部公营债种可用额度为 0';
            } else {
              row.bondSplit = split;
              row.bondAmt = sumBond;
              row.bondTermUsed = split[0].term;
              row.bondRate = split[0].rate;
              row.fiscalPay = grp.cost - sumBond;
              row.monthlyCost = sumMonthly;
              row.bondRoomAfter = bondRoomLeft[ck][split[0].kind];
              row.msg = split.map(function (s) { return s.name + ' ' + U.fmtMoney(s.amount) + '(' + s.term + '年)'; }).join(' + ') +
                (row.fiscalPay > 0 ? (' · 财政补差 ' + U.fmtMoney(row.fiscalPay)) : ' · 全额债融');
              totalBond += sumBond;
              totalMonthly += sumMonthly;
              // 注意：发债资金会先注入 capex，再由 spendBuild 从 capex 扣除本线全额造价
              if (row.fiscalPay > 0) addCityFiscal(grp.leadCity, row.fiscalPay);
              for (const k in grp.byKind) fiscalByKind[k] = (fiscalByKind[k] || 0) + grp.byKind[k];
              if (multi) {
                for (const cid in grp.citySplit) {
                  const ca = Math.round(grp.cost * grp.citySplit[cid]);
                  if (ca > 0) fiscalAccounts[cid].construction = (fiscalAccounts[cid].construction || 0) + ca;
                }
              }
            }
          }
        }
      } else if (mode === 'ppp') {
        if (grp.key === SHARED_KEY) {
          row.ok = false; row.msg = '独立公共项不支持单独设 PPP，请选择具体线路';
        } else {
          const apM = Math.max(1, Math.round(grp.cost * 0.0085));
          row.pppAmt = grp.cost;
          row.pppApM = apM;
          row.monthlyCost = apM;
          const org = pickOrg(g, row.orgId);
          row.pppOrg = org;
          if (apM > pppRoomLeft + 0.5) {
            row.ok = false;
            row.msg = 'PPP 财承余量不足（需 ' + U.fmtMoney(apM) + '/月，剩 ' + U.fmtMoney(Math.max(0, pppRoomLeft)) + '/月）';
          } else {
            pppRoomLeft = Math.max(0, pppRoomLeft - apM);
            totalPpp += grp.cost;
            totalMonthly += apM;
            row.msg = '15年特许 · 前期 0 财政 · 月付 ' + U.fmtMoney(apM) + (org ? (' · ' + org.name) : ' · 自动设立项目公司');
          }
        }
      } else if (mode === 'rnp') {
        if (grp.stCount < 1) {
          row.ok = false; row.msg = '「以地补铁」需至少包含 1 座新建或改造车站';
        } else {
          const F = CM.Fiscal;
          const evR = (F && F.rnpEval) ? F.rnpEval(g, grp) : { cap: (CM.Private && CM.Private.rnpCap) ? CM.Private.rnpCap(g, grp.stCount, grp.cost) : Math.round(grp.cost * 0.65), pct: 65, avgLandK: 1, stations: [] };
          const rAmt = Math.min(grp.cost, Math.max(0, Math.round(evR.cap)));
          const remCost = Math.max(0, grp.cost - rAmt);
          row.rnpAmt = rAmt;
          row.rnpStations = evR.stations || [];
          row.rnpLandK = evR.avgLandK || 1;
          totalRnp += rAmt;
          // 余款自动优先衔接「公营项目贷」，实现以地补铁 0 首付且月供减半！
          let loanAmt = 0, payM = 0, loanRate = 0.032, fiscalPay = remCost;
          if (remCost > 0 && F && F.calcMonthlyPay) {
            const cid = multi ? (grp.leadCity || CM.Guangfo.activeCity(g)) : 'main';
            loanRate = F.projectLoanRate ? F.projectLoanRate(g, cid) : 0.032;
            const termM = F.LOAN_TERM_MONTHS || 240;
            const needM = F.calcMonthlyPay(remCost, loanRate, termM);
            const room = getLoanRoom(cid);
            if (room >= 10) {
              const frac = needM <= room ? 1 : (room / needM);
              loanAmt = frac >= 0.999 ? remCost : Math.floor(remCost * frac);
              payM = frac >= 0.999 ? needM : Math.floor(room);
              fiscalPay = Math.max(0, remCost - loanAmt);
              loanRoomLeft[cid || '_single'] = Math.max(0, room - payM);
            }
          }
          row.loanAmt = loanAmt;
          row.loanRate = loanRate;
          row.loanMonthly = payM;
          row.monthlyCost = payM;
          row.fiscalPay = fiscalPay;
          totalLoan += loanAmt;
          totalMonthly += payM;
          row.msg = 'R+P抵扣 ' + U.fmtMoney(rAmt) + '（' + evR.pct + '%·地价×' + row.rnpLandK + '）' +
            (loanAmt > 0 ? (' + 项目贷月供 ' + U.fmtMoney(payM)) : '') +
            (fiscalPay > 0 ? (' · 首付 ' + U.fmtMoney(fiscalPay)) : ' · 0 首付');
          if (fiscalPay > 0) {
            addCityFiscal(grp.leadCity, fiscalPay);
            const ratio = grp.cost > 0 ? (fiscalPay / grp.cost) : 0;
            for (const k in grp.byKind) {
              const v = Math.round(grp.byKind[k] * ratio);
              if (v > 0) fiscalByKind[k] = (fiscalByKind[k] || 0) + v;
            }
            if (multi) {
              for (const cid in grp.citySplit) {
                const ca = Math.round(fiscalPay * grp.citySplit[cid]);
                if (ca > 0) fiscalAccounts[cid].construction = (fiscalAccounts[cid].construction || 0) + ca;
              }
            }
          }
        }
      } else if (mode === 'spv') {
        if (!multi || !CM.Capital || !CM.Capital.createSpv) {
          row.ok = false; row.msg = '跨城联合体 SPV 仅在多城剧本可用';
        } else if (grp.key === SHARED_KEY) {
          row.ok = false; row.msg = '独立公共项不支持设 SPV，请选择具体线路';
        } else {
          const spvCap = Math.max(1, Math.round(grp.cost * 0.20));
          const spvDebt = Math.max(0, grp.cost - spvCap);
          // 构造至少 2 个成员城市
          const cids = CM.Guangfo.ids.slice();
          const sortedC = cids.slice().sort(function (a, b) { return (grp.citySplit[b] || 0) - (grp.citySplit[a] || 0); });
          const members = [];
          const activeRaw = sortedC.filter(function (c) { return (grp.citySplit[c] || 0) > 0.01; });
          if (activeRaw.length >= 2) {
            let sumS = 0;
            for (const c of activeRaw) sumS += grp.citySplit[c];
            for (const c of activeRaw) members.push({ id: c, share: grp.citySplit[c] / sumS });
          } else {
            const c0 = sortedC[0], c1 = sortedC[1] || c0;
            members.push({ id: c0, share: 0.75 });
            if (c1 !== c0) members.push({ id: c1, share: 0.25 });
          }
          row.spvCap = spvCap;
          row.spvDebt = spvDebt;
          row.spvMembers = members;
          row.fiscalPay = spvCap;
          row.monthlyCost = Math.round((spvDebt * 0.0255) / 12);
          totalSpvDebt += spvDebt;
          totalMonthly += row.monthlyCost;
          for (const mb of members) addCityFiscal(mb.id, Math.round(spvCap * mb.share));
          row.msg = '资本金 ' + U.fmtMoney(spvCap) + '（20%）+ 贴息债 ' + U.fmtMoney(spvDebt) + '（净年息 2.55%）';
        }
      }

      totalFiscal += row.fiscalPay;
      if (!row.ok) {
        ok = false;
        if (!reason) reason = grp.name + '：' + row.msg;
      }
      lines.push(row);
    }

    // 最终校验各城/主账可用资金（一般资金 + 建设专项资金）
    let afford = ok;
    if (afford && !free && E) {
      if (multi && CM.Guangfo) {
        CM.Guangfo.align(E);
        const A = E.cityAccounts;
        for (const cid of CM.Guangfo.ids) {
          const need = byCityFiscal[cid] || 0;
          if (!(need > 0.5)) continue;
          const avail = Math.max(0, A.cash[cid] || 0) + (A.capital[cid] || 0);
          if (need > avail + 0.5) {
            afford = false;
            reason = cityName(g, cid) + '可用资金不足：需财政现付 ' + U.fmtMoney(need) + '，可用 ' + U.fmtMoney(avail);
            break;
          }
        }
      } else {
        const need = totalFiscal;
        const avail = Math.max(0, E.funds || 0) + Math.max(0, E.capex || 0);
        if (need > avail + 0.5) {
          afford = false;
          reason = '资金不足：需财政现付 ' + U.fmtMoney(need) + '，可用 ' + U.fmtMoney(avail) + '（可为部分线路改选发债 / PPP / 以地补铁）';
        }
      }
    }

    const planRes = {
      ok: ok,
      afford: afford,
      reason: reason,
      isPrivate: false,
      hasNonFiscal: hasNonFiscal,
      lines: lines,
      fiscalByKind: fiscalByKind,
      fiscalAccounts: fiscalAccounts,
      totals: {
        cost: totalCost,
        fiscal: totalFiscal,
        loan: totalLoan,
        bond: totalBond,
        ppp: totalPpp,
        rnp: totalRnp,
        spvDebt: totalSpvDebt,
        leveraged: totalLoan + totalBond + totalPpp + totalRnp + totalSpvDebt,
        monthly: totalMonthly,
      },
    };
    if (CM.Fiscal && CM.Fiscal.previewDraft) {
      try { planRes.fiscalPreview = CM.Fiscal.previewDraft(g, planRes); } catch (_) { planRes.fiscalPreview = null; }
    }
    return planRes;
  };

  // ---------------- 公营草案原子落账 ----------------
  DF.commitPublic = function (g, plan, ev, targetNet, beforeNet) {
    const E = g.econ, when = { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 };
    const multi = isMultiCity(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;

    // 1) 公交改线/撤站回款先于扣费入账
    if (ev && ev.refund > 0.5) {
      let refundAcct = null;
      if (multi && CM.Guangfo) {
        refundAcct = CM.Guangfo.pair(0, 0);
        for (const it of ev.refundItems || []) {
          const cid = (it.x != null && it.y != null) ? CM.Guangfo.cityAt(g.city, it.x, it.y) : CM.Guangfo.activeCity(g);
          refundAcct[cid] = (refundAcct[cid] || 0) + (it.amount || 0);
        }
      }
      E.income('refund', ev.refund, refundAcct);
      E.log('refund', ev.refund, 'gen', '公交改线/撤站回款', when);
    }

    // 2) 逐线落地融资工具
    let spendTotal = 0;
    const spendByKind = {};
    const spendAccts = multi ? {} : null;
    if (multi && CM.Guangfo) for (const cid of CM.Guangfo.ids) spendAccts[cid] = {};
    const notes = [];

    const addSpend = function (row, amt) {
      if (!(amt > 0)) return;
      spendTotal += amt;
      if (multi && row.citySplit) {
        let sum = 0;
        let topCid = row.leadCity || CM.Guangfo.activeCity(g), topV = -1;
        for (const cid in row.citySplit) {
          const v = Math.round(amt * row.citySplit[cid]);
          if (v > 0) {
            spendAccts[cid].construction = (spendAccts[cid].construction || 0) + v;
            sum += v;
          }
          if (row.citySplit[cid] > topV) { topV = row.citySplit[cid]; topCid = cid; }
        }
        if (sum !== amt) spendAccts[topCid].construction = Math.max(0, (spendAccts[topCid].construction || 0) + (amt - sum));
      }
    };

    const ensurePppOrg = function (prefOrg) {
      if (prefOrg) return prefOrg;
      const exist = privateOrgs(g)[0];
      if (exist) return exist;
      if (CM.Private && CM.Private.spawn) {
        const sp = CM.Private.spawn(g, { silent: true });
        if (sp && sp.org) return sp.org;
        if (sp && sp.id != null) return sp;
      }
      // 兜底创建社会资本项目公司
      const nextId = (g.companies || []).reduce(function (m, c) { return Math.max(m, (c && c.id) || 0); }, 0) + 1;
      const org = {
        id: nextId, name: '社会资本联合体', short: '联建', kind: 'private', color: '#d4537e',
        fin: { cash: 0, loans: [], built: 0 },
        equity: { govPct: 0, invested: 0 },
      };
      g.companies.push(org);
      return org;
    };

    for (const row of (plan.lines || [])) {
      if (row.cost <= 0) continue;
      if (row.mode === 'fiscal') {
        addSpend(row, row.cost);
      } else if (row.mode === 'loan') {
        if (row.loanAmt > 0 && CM.Fiscal && CM.Fiscal.createProjectLoan) {
          const lr = CM.Fiscal.createProjectLoan(g, {
            lineId: row.key,
            lineName: row.name,
            cityId: row.leadCity,
            principal: row.loanAmt,
            rate: row.loanRate,
            termMonths: CM.Fiscal.LOAN_TERM_MONTHS || 240,
          });
          if (lr && lr.ok) notes.push(row.name + '项目贷' + U.fmtMoney(row.loanAmt) + '(月供' + U.fmtMoney(lr.loan.monthlyPay) + ')');
        }
        if (row.fiscalPay > 0) addSpend(row, row.fiscalPay);
      } else if (row.mode === 'bond') {
        if (row.bondAmt > 0) {
          const prevAct = multi ? E.cityAccounts.active : null;
          try {
            if (multi && row.leadCity && prevAct !== row.leadCity) {
              CM.Guangfo.align(E);
              E.cityAccounts.active = row.leadCity;
              E.funds = E.cityAccounts.cash[row.leadCity] || 0;
              E.capex = E.cityAccounts.capital[row.leadCity] || 0;
            }
            const list = (Array.isArray(row.bondSplit) && row.bondSplit.length)
              ? row.bondSplit
              : [{ kind: row.bondKind, term: row.bondTermUsed, amount: row.bondAmt }];
            for (const sp of list) {
              if (!(sp.amount > 0)) continue;
              const res = E.issueBond(sp.kind, sp.term, sp.amount, when);
              if (res && res.ok) notes.push(row.name + (sp.name || '发债') + U.fmtMoney(sp.amount));
            }
          } finally {
            if (multi && prevAct && E.cityAccounts.active !== prevAct) {
              CM.Guangfo.align(E);
              E.cityAccounts.active = prevAct;
              E.funds = E.cityAccounts.cash[prevAct] || 0;
              E.capex = E.cityAccounts.capital[prevAct] || 0;
            }
          }
        }
        // 发债金额已进入 capex，仍需由 spendBuild 扣除本线全额造价（优先抵扣 capex，余款扣一般资金）
        addSpend(row, row.cost);
      } else if (row.mode === 'ppp') {
        const org = ensurePppOrg(row.pppOrg);
        const L = targetNet.lines && targetNet.lines[row.key];
        if (L) {
          L.owner = org.id;
          L.coId = org.id;
          L.funded = 'ppp';
          if (!Array.isArray(L.coHist)) L.coHist = [[ym, org.id]];
        }
        const ps = CM.PPP && CM.PPP.ensure ? CM.PPP.ensure(g) : null;
        if (ps) {
          ps.contracts.push({
            id: 'df' + (ps.nextId++),
            title: row.name + ' · PPP 特许经营（' + org.name + '）',
            orgId: org.id,
            apM: row.pppApM,
            ask: row.pppApM * 12,
            years: 15,
            funded: 'ppp',
            sys: row.sys,
            km: row.km || 0,
            equity: row.cost,
            upfront: 0,
            equityShare: 0,
            centralGrant: 0,
            start: ym,
            buildMonths: 0,
            state: 'run',
            lineId: row.key,
            lineName: row.name,
            paid: 0,
          });
        }
        E.log('grant', 0, 'gen', '线路【' + row.name + '】以 PPP 特许经营落地（' + org.name + '，月付 ' + U.fmtMoney(row.pppApM) + '）', when);
        notes.push(row.name + 'PPP' + U.fmtMoney(row.cost));
      } else if (row.mode === 'rnp') {
        if (row.rnpAmt > 0) {
          if (CM.Fiscal && CM.Fiscal.createRnpProject) {
            CM.Fiscal.createRnpProject(g, {
              lineId: row.key,
              lineName: row.name,
              cityId: row.leadCity,
              credit: row.rnpAmt,
              stCount: row.stCount,
              stations: row.rnpStations || [],
            });
          }
          E.log('grant', row.rnpAmt, 'gen', '线路【' + row.name + '】以地补铁授信抵扣 ' + U.fmtMoney(row.rnpAmt) + '（含 24 个月站城造城与收租）', when);
          notes.push(row.name + '以地补铁' + U.fmtMoney(row.rnpAmt));
        }
        if (row.loanAmt > 0 && CM.Fiscal && CM.Fiscal.createProjectLoan) {
          const lr = CM.Fiscal.createProjectLoan(g, {
            lineId: row.key,
            lineName: row.name + '（R+P余款）',
            cityId: row.leadCity,
            principal: row.loanAmt,
            rate: row.loanRate,
            termMonths: CM.Fiscal.LOAN_TERM_MONTHS || 240,
          });
          if (lr && lr.ok) notes.push('余款项目贷' + U.fmtMoney(row.loanAmt));
        }
        addSpend(row, row.fiscalPay);
      } else if (row.mode === 'spv') {
        if (CM.Capital && CM.Capital.createSpv) {
          const spvRes = CM.Capital.createSpv(g, {
            name: row.name + '联合体 SPV',
            members: row.spvMembers,
            capital: row.spvCap,
            debt: row.spvDebt,
          });
          if (spvRes && spvRes.ok) notes.push(row.name + 'SPV债' + U.fmtMoney(row.spvDebt));
        }
        // createSpv 已直接扣减成员城市 capital（20%），此处不再加入 spendBuild 避免重复扣费
      }
    }

    // 3) 扣除仍需财政现付/债款直付的部分
    if (spendTotal > 0) {
      spendByKind.construction = spendTotal;
      E.spendBuild(spendByKind, '建设草案落地（按线融资）', when, false, multi ? spendAccts : null);
    }
    return { summary: notes.length ? (' · ' + notes.join('，')) : '' };
  };

  // ---------------- 私铁草案逐线补差测算 ----------------
  DF.evaluatePrivate = function (g, ev, targetNet, pvOrg) {
    if (!CM.Private || !CM.Private.evaluateDraft) return null;
    const basePv = CM.Private.evaluateDraft(g, ev, targetNet, pvOrg);
    if (!basePv || !basePv.ok) return basePv;
    const groups = DF.extractLineCosts(g, ev, targetNet);
    const hasCustom = !!(g.draft && g.draft.lineFunding && Object.keys(g.draft.lineFunding).length);
    if (!hasCustom && groups.length <= 1) return basePv;

    const draft = g.draft;
    const P = CM.Private;
    const totalCost = groups.reduce(function (s, x) { return s + x.cost; }, 0);
    const defMode = basePv.coPayMode || 'equity';
    let loanLeft = pvOrg.kind === 'private' ? P.creditRoom(g, pvOrg) : 0;
    let pppLeft = (CM.PPP && CM.PPP.headroom) ? CM.PPP.headroom(g) : 0;
    let sumLoan = 0, sumEquity = 0, sumGrant = 0, sumRnp = 0, sumApM = 0, sumEqShare = 0;
    const linePlan = [];
    let ok = true, reason = '';

    for (const grp of groups) {
      const cfg = DF.get(draft, grp.key, true, defMode);
      const mode = cfg.mode || defMode;
      const ratio = totalCost > 0 ? (grp.cost / totalCost) : (1 / Math.max(1, groups.length));
      const lineGap = Math.round((basePv.gap || 0) * ratio);
      const row = {
        key: grp.key, name: grp.name, color: grp.color, sys: grp.sys,
        cost: grp.cost, gap: lineGap, stCount: grp.stCount, km: grp.km, mode: mode,
        privLoan: 0, govUpfront: 0, govApM: 0, rnpGrant: 0, equityShare: 0, ok: true, msg: '',
      };
      if (lineGap <= 0) {
        row.msg = '自筹全覆盖（本市 0 元）';
      } else if (mode === 'loan') {
        const maxL = Math.min(loanLeft, Math.round(grp.cost * 0.65));
        row.privLoan = Math.min(lineGap, maxL);
        row.govUpfront = Math.max(0, lineGap - row.privLoan);
        loanLeft = Math.max(0, loanLeft - row.privLoan);
        sumLoan += row.privLoan;
        sumGrant += row.govUpfront;
        row.msg = '银行贷 ' + U.fmtMoney(row.privLoan) + (row.govUpfront > 0 ? (' · 需本市 ' + U.fmtMoney(row.govUpfront)) : '');
      } else if (mode === 'grant') {
        row.govUpfront = Math.round(lineGap * 0.88);
        sumGrant += row.govUpfront;
        row.msg = '单次拨款 ' + U.fmtMoney(row.govUpfront);
      } else if (mode === 'ppp') {
        row.govApM = Math.max(1, Math.round(lineGap * 0.0085));
        if (row.govApM > pppLeft + 0.5) {
          row.ok = false; ok = false;
          row.msg = 'PPP 财承不足（需 ' + U.fmtMoney(row.govApM) + '/月）';
          if (!reason) reason = grp.name + '：' + row.msg;
        } else {
          pppLeft = Math.max(0, pppLeft - row.govApM);
          sumApM += row.govApM;
          row.msg = 'PPP 月付 ' + U.fmtMoney(row.govApM);
        }
      } else if (mode === 'rnp') {
        if (grp.stCount < 1) {
          row.ok = false; ok = false;
          row.msg = '需至少 1 座车站才能使用以地补铁';
          if (!reason) reason = grp.name + '：' + row.msg;
        } else {
          const cap = P.rnpCap ? P.rnpCap(g, grp.stCount, grp.cost) : Math.round(grp.cost * 0.45);
          row.rnpGrant = Math.min(lineGap, cap);
          row.govUpfront = Math.max(0, lineGap - row.rnpGrant);
          sumRnp += row.rnpGrant;
          sumGrant += row.govUpfront;
          row.msg = '以地补铁 ' + U.fmtMoney(row.rnpGrant) + (row.govUpfront > 0 ? (' · 补差 ' + U.fmtMoney(row.govUpfront)) : '');
        }
      } else {
        row.govUpfront = lineGap;
        row.equityShare = U.clamp(grp.cost > 0 ? (lineGap / grp.cost) * 0.6 : 0.35, 0.20, 0.45);
        sumEquity += row.govUpfront;
        sumEqShare = Math.max(sumEqShare, row.equityShare);
        row.msg = '股权出资 ' + U.fmtMoney(row.govUpfront);
      }
      linePlan.push(row);
    }

    const totalUpfront = sumEquity + sumGrant;
    let afford = ok;
    const free = !!(g.econ && g.econ.isFree && g.econ.isFree());
    if (afford && !free && totalUpfront > 0 && g.econ) {
      const avail = g.econ.cityAccounts && CM.Guangfo && g.econ.canAffordBuildPooled
        ? g.econ.canAffordBuildPooled(totalUpfront)
        : (Math.max(0, g.econ.funds || 0) + Math.max(0, g.econ.capex || 0) >= totalUpfront);
      if (!avail) {
        afford = false;
        reason = '财政可用资金不足：需补差 ' + U.fmtMoney(totalUpfront);
      }
    }

    return Object.assign({}, basePv, {
      ok: ok,
      afford: afford,
      reason: reason || basePv.reason,
      privLoan: sumLoan,
      govUpfront: totalUpfront,
      equityUpfront: sumEquity,
      grantUpfront: sumGrant,
      govApM: sumApM,
      rnpGrant: sumRnp,
      equityShare: sumEqShare,
      linePlan: linePlan,
      hasCustomLineFunding: true,
    });
  };

  // ---------------- 私铁逐线补差落账 ----------------
  DF.commitPrivate = function (g, pv, targetNet, beforeNet, ev) {
    if (!pv.hasCustomLineFunding || !Array.isArray(pv.linePlan)) {
      return CM.Private.commitManualDraft(g, pv, targetNet, beforeNet, ev);
    }
    const org = pv.org, P = CM.Private;
    const ps = P.ensure(g);
    const s = CM.PPP && CM.PPP.ensure ? CM.PPP.ensure(g) : null;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const when = { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 };

    if (org.fin) {
      if (pv.privLoan > 0 && P.borrow) {
        const br = P.borrow(g, org, 'rail', pv.privLoan, { name: '银团轨道建设贷', note: '按线融资 ' + U.fmtMoney(pv.privLoan) });
        if (br && br.ok) org.fin.cash -= pv.privLoan;
      }
      org.fin.cash = (org.fin.cash || 0) - (pv.privPay || 0);
      org.fin.centralTotal = (org.fin.centralTotal || 0) + (pv.centralGrant || 0);
      if (pv.rnpGrant > 0) org.fin.rnpCredit = (org.fin.rnpCredit || 0) + pv.rnpGrant;
    }
    ps.centralTotal = (ps.centralTotal || 0) + (pv.centralGrant || 0);

    if (pv.govUpfront > 0 && g.econ && !g.econ.isFree()) {
      const byKind = { construction: pv.govUpfront };
      if (g.econ.cityAccounts && CM.Guangfo && g.econ.spendBuildPooled) {
        g.econ.spendBuildPooled(byKind, '私铁按线补差（' + org.name + '）', when);
      } else {
        g.econ.spendBuild(byKind, '私铁按线补差（' + org.name + '）', when, false, null);
      }
      if ((pv.equityUpfront || 0) > 0 && CM.Companies && CM.Companies.ensureEquity) {
        const eq = CM.Companies.ensureEquity(org);
        const val = P.companyValue ? P.companyValue(g, org.id).total : 50000;
        const cur = eq.govPct || 0;
        const postPct = (val * cur / 100 + pv.equityUpfront) / Math.max(1, val + pv.equityUpfront) * 100;
        eq.govPct = U.clamp(Math.round(Math.min(100, postPct) * 100) / 100, 0, 100);
        eq.invested = (eq.invested || 0) + pv.equityUpfront;
        if (org.kind === 'state_rail' && eq.govPct > 25) eq.l2Unlocked = true;
      }
    }

    const modeByLine = {};
    for (const lp of pv.linePlan) modeByLine[lp.key] = lp;
    const newLineIds = [];
    for (const lid in (targetNet.lines || {})) {
      if (!beforeNet.lines || !beforeNet.lines[lid]) {
        const L = targetNet.lines[lid];
        const lSys = (CM.Metro && CM.Metro.sysOf) ? CM.Metro.sysOf(L) : 'metro';
        if (!L.name || /^\d+\s*号线$|^公交\d+路$|^有轨\d+号线$/.test(L.name)) {
          L.name = P.autoLineName(g, targetNet, org, lSys);
        }
        const lp = modeByLine[lid];
        L.owner = org.id;
        L.coId = org.id;
        L.coHist = [[ym, org.id]];
        L.funded = (lp && lp.gap > 0) ? lp.mode : 'self';
        newLineIds.push(lid);
      }
    }

    if (s) {
      for (const lp of pv.linePlan) {
        if (lp.key === SHARED_KEY || !(lp.gap > 0)) continue;
        s.contracts.push({
          id: 'dfp' + (s.nextId++),
          title: org.name + ' · ' + lp.name,
          orgId: org.id,
          apM: lp.govApM || 0,
          ask: (lp.govApM || 0) * 12,
          years: lp.mode === 'ppp' ? 15 : 0,
          funded: lp.mode,
          sys: lp.sys,
          km: lp.km || 0,
          equity: lp.cost,
          upfront: lp.govUpfront || 0,
          equityShare: 0,
          centralGrant: 0,
          start: ym,
          buildMonths: 0,
          state: 'run',
          lineId: lp.key,
          lineName: lp.name,
          paid: 0,
        });
      }
    }
    if (org.fin) org.fin.built = (org.fin.built || 0) + newLineIds.length;
    return { org: org, newLineIds: newLineIds, pv: pv };
  };
})(window.CM);
