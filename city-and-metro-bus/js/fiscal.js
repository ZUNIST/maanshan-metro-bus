'use strict';
// 公营财政内核（Phase 1）：
//   1. 70% 内生税基（产业/企业税 + 居民/消费税）+ 30% 上级转移支付/历史基数保底
//   2. 公营「三本预算」统一口径（一般公共 / 政府性基金 / 国有资本经营）
//   3. 广义债务统一审计与信用评级（显性债 + 跨城 SPV 份额 + PPP 未来付费折现 + 委贷净借入；REITs 不计负债率但计 DSCR）
//   4. 4 联公营政策档位（公服投入 / 轨交划拨率 / 票价补贴 / 土地供给）
//   5. 单线公营全口径回报（Social-Fiscal ROI）& 建设草案落地后财政体检预览
//   6. 严格向后兼容：默认政策与初始城市规模下，月度入账平滑衔接原经济平衡，旧存档无 g.fiscal 自动初始化。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const F = CM.Fiscal = {};
  F.VERSION = 1;

  F.POLICIES = {
    service: {
      label: '公共服务投入',
      options: {
        low:  { id: 'low',  label: '紧缩', costMul: 0.84, grantAdj: +0.06, sat: -4.0, desc: '压缩市政公服，释放 +6% 轨交财力，满意度 −4' },
        std:  { id: 'std',  label: '标准', costMul: 1.00, grantAdj:  0.00, sat:  0.0, desc: '维持常规教育医疗与市政保障水平' },
        high: { id: 'high', label: '优质', costMul: 1.18, grantAdj: -0.06, sat: +4.0, desc: '提升公服品质，满意度 +4，轨交财力 −6%' },
      },
    },
    alloc: {
      label: '轨交资本划拨率',
      options: {
        low:  { id: 'low',  label: '15% 保守', pct: 0.15, capexShare: 0.00, desc: '一般资金全额留存，优先保障运营与偿债' },
        mid:  { id: 'mid',  label: '22% 均衡', pct: 0.22, capexShare: 0.06, desc: '常规划拨 6% 入建设专项，兼顾建设与现金流' },
        high: { id: 'high', label: '30% 激进', pct: 0.30, capexShare: 0.14, desc: '加大专项划拨至 14% 加速建设，一般资金更紧' },
      },
    },
    fare: {
      label: '票价公益补贴',
      options: {
        sub: { id: 'sub', label: '惠民低价', opsSubDelta: +0.15, sat: +2.5, desc: '运营补贴力度 +15%，满意度 +2.5' },
        bal: { id: 'bal', label: '成本平衡', opsSubDelta:  0.00, sat:  0.0, desc: '按基础补贴率动态平衡，财政可控' },
        biz: { id: 'biz', label: '商业定价', opsSubDelta: -0.15, sat: -2.5, desc: '运营补贴力度 −15%，减轻一般预算负担' },
      },
    },
    land: {
      label: '土地供给节奏',
      options: {
        tight: { id: 'tight', label: '控量保价', priceMul: 1.08, supplyMul: 0.85, desc: '稳地价溢价 +8%，供地数量 −15%' },
        bal:   { id: 'bal',   label: '均衡供地', priceMul: 1.00, supplyMul: 1.00, desc: '按轨交建设节奏温和供应土地' },
        open:  { id: 'open',  label: '放量筹资', priceMul: 0.94, supplyMul: 1.22, desc: '供地量 +22% 加速筹资，溢价 −6%' },
      },
    },
  };

  function defaultPolicy() {
    return { service: 'std', alloc: 'mid', fare: 'bal', land: 'bal' };
  }
  function defaultCoop() {
    return { taxShareRate: 0, fundOn: false, fundBalance: 0, lastTransfer: null };
  }

  function isMultiCity(g) {
    return !!(g && g.econ && g.econ.cityAccounts && CM.Guangfo && CM.Guangfo.ids && CM.Guangfo.ids.length >= 2);
  }

  function cityIds(g) {
    return isMultiCity(g) ? CM.Guangfo.ids.slice() : ['main'];
  }

  function cityName(g, cid) {
    if (cid === 'all') return isMultiCity(g) ? (CM.Guangfo.tabLabel ? CM.Guangfo.tabLabel().replace('账户', '') + '都市圈' : '合并都市圈') : ((CM.DATA && CM.DATA.city) || '本城');
    if (isMultiCity(g)) return (CM.Guangfo.names && CM.Guangfo.names[cid]) || cid;
    return (CM.DATA && CM.DATA.city) || '本城';
  }

  function activeCid(g) {
    return isMultiCity(g) ? g.econ.cityAccounts.active : 'main';
  }

  F.ensure = function (g) {
    if (!g) return { v: F.VERSION, policy: defaultPolicy(), coop: defaultCoop(), prevLevel: {}, lastMonth: null };
    if (!g.fiscal || typeof g.fiscal !== 'object') {
      g.fiscal = { v: F.VERSION, policy: defaultPolicy(), coop: defaultCoop(), prevLevel: {}, lastMonth: null };
    }
    const s = g.fiscal;
    if (!s.policy || typeof s.policy !== 'object') s.policy = defaultPolicy();
    for (const k of Object.keys(F.POLICIES)) {
      if (!F.POLICIES[k].options[s.policy[k]]) s.policy[k] = defaultPolicy()[k];
    }
    if (!s.coop || typeof s.coop !== 'object') s.coop = defaultCoop();
    if (!Number.isFinite(s.coop.taxShareRate)) s.coop.taxShareRate = 0;
    if (!Number.isFinite(s.coop.fundBalance)) s.coop.fundBalance = 0;
    s.coop.fundOn = !!s.coop.fundOn;
    if (!s.prevLevel || typeof s.prevLevel !== 'object') s.prevLevel = {};
    if (!Array.isArray(s.projectLoans)) s.projectLoans = [];
    if (!Number.isInteger(s.loanSeq) || s.loanSeq < 1) s.loanSeq = 1;
    if (!Array.isArray(s.rnpProjects)) s.rnpProjects = [];
    if (!Number.isInteger(s.rnpSeq) || s.rnpSeq < 1) s.rnpSeq = 1;
    if (s.v == null) s.v = F.VERSION;
    if (s._ver == null) s._ver = 0;
    return s;
  };

  function fiscalStateKey(g, extra) {
    const E = g && g.econ, s = g && g.fiscal;
    const cur = E && E.cur;
    return [
      g ? (g.rev || 0) : 0,
      g && g.clock ? g.clock.y : 0,
      g && g.clock ? g.clock.m : 0,
      g && g.city ? (g.city.version || 0) : 0,
      g ? (g.netVersion || 0) : 0,
      g && g.model ? (g.model.version || 0) : 0,
      E ? Math.round(E.funds || 0) : 0,
      E ? Math.round(E.capex || 0) : 0,
      E ? Math.round(E.overdue || 0) : 0,
      E ? (E.overdueMonths || 0) : 0,
      E && Array.isArray(E.bonds) ? E.bonds.length : 0,
      cur ? Math.round((cur.grant || 0) + (cur.fare || 0) + (cur.commerce || 0) + (cur.ops || 0)) : 0,
      g && g.ppp && Array.isArray(g.ppp.contracts) ? g.ppp.contracts.length : 0,
      g && g.capital && Array.isArray(g.capital.spvs) ? g.capital.spvs.length : 0,
      g && g.capital && Array.isArray(g.capital.reits) ? g.capital.reits.length : 0,
      g && g.capital && Array.isArray(g.capital.interLoans) ? g.capital.interLoans.length : 0,
      s ? (s._ver || 0) : 0,
      extra || '',
    ].join('|');
  }

  F.policyOf = function (g) {
    return F.ensure(g).policy;
  };

  F.setPolicy = function (g, key, val) {
    if (!F.POLICIES[key] || !F.POLICIES[key].options[val]) {
      return { ok: false, why: '未知的政策档位' };
    }
    const s = F.ensure(g);
    s.policy[key] = val;
    s._ver = (s._ver || 0) + 1;
    if (g && g.touch) g.touch();
    return { ok: true, policy: Object.assign({}, s.policy), def: F.POLICIES[key].options[val] };
  };

  F.landPolicyMul = function (g) {
    const p = F.policyOf(g).land;
    return F.POLICIES.land.options[p] || F.POLICIES.land.options.bal;
  };

  F.satDelta = function (g) {
    const p = F.policyOf(g);
    const sv = F.POLICIES.service.options[p.service];
    const fr = F.POLICIES.fare.options[p.fare];
    return (sv ? sv.sat : 0) + (fr ? fr.sat : 0);
  };

  F.opsSubDelta = function (g) {
    const p = F.policyOf(g);
    const fr = F.POLICIES.fare.options[p.fare];
    return fr ? fr.opsSubDelta : 0;
  };

  F.snapshot = function (g) {
    if (!g || !g.fiscal) return undefined;
    try { return JSON.parse(JSON.stringify(g.fiscal)); } catch (_) { return undefined; }
  };

  F.restore = function (g, data) {
    if (!g) return;
    if (data && typeof data === 'object') {
      try { g.fiscal = JSON.parse(JSON.stringify(data)); } catch (_) { g.fiscal = null; }
    }
    F.ensure(g);
  };

  // ---------------- 分城人口与岗位统计（按月缓存，避免重复全图扫描） ----------------
  F.cityPopJobs = function (g) {
    const city = g && g.city;
    if (!city) return { total: { pop: 1, jobs: 1 }, byCity: { main: { pop: 1, jobs: 1 } } };
    const key = (g.clock ? (g.clock.y + '-' + g.clock.m) : '0') + '|' + (city.geoVer || 0) + '|' + (isMultiCity(g) ? 'm' : 's');
    const s = F.ensure(g);
    if (s._pjCache && s._pjCache.key === key) return s._pjCache;

    const multi = isMultiCity(g);
    const byCity = {};
    for (const cid of cityIds(g)) byCity[cid] = { pop: 0, jobs: 0 };
    const tot = city.totals ? city.totals() : { pop: 0, jobs: 0 };

    if (!multi || !city.regions || !CM.Guangfo || !CM.Guangfo.cityAt) {
      const defId = cityIds(g)[0];
      byCity[defId] = { pop: Math.max(1, tot.pop || 0), jobs: Math.max(1, tot.jobs || 0) };
    } else if (city.pop && city.jobs && city.region && city.region.length === city.N) {
      // 按 region 中心点快速归类（O(R) 极快，无需逐格扫 N）
      const regCity = new Array(city.regions.length);
      for (let r = 0; r < city.regions.length; r++) {
        const rg = city.regions[r];
        if (!rg || rg.empty) continue;
        if (rg.account && byCity[rg.account]) { regCity[r] = rg.account; continue; }
        const cx = rg.cx != null ? rg.cx : (rg.x != null ? rg.x : city.W / 2);
        const cy = rg.cy != null ? rg.cy : (rg.y != null ? rg.y : city.H / 2);
        regCity[r] = CM.Guangfo.cityAt(city, cx, cy) || cityIds(g)[0];
      }
      const step = city.N > 250000 ? 2 : 1;
      for (let i = 0; i < city.N; i += step) {
        const cid = regCity[city.region[i]];
        if (!cid || !byCity[cid]) continue;
        byCity[cid].pop += (city.pop[i] || 0) * step;
        byCity[cid].jobs += (city.jobs[i] || 0) * step;
      }
    }
    if (multi) {
      const sumP = Object.values(byCity).reduce((a, x) => a + x.pop, 0);
      if (!(sumP > 0)) {
        const w = CM.Guangfo.grantWeights ? CM.Guangfo.grantWeights(g.clock ? g.clock.y : 2027) : null;
        const sw = w ? (CM.Guangfo.sum(w) || 1) : cityIds(g).length;
        for (const cid of cityIds(g)) {
          const frac = w ? (w[cid] || 0) / sw : (1 / cityIds(g).length);
          byCity[cid] = { pop: Math.max(1, (tot.pop || 0) * frac), jobs: Math.max(1, (tot.jobs || 0) * frac) };
        }
      } else {
        // 若某个子城网格暂时为空，按权重兜底补齐，防止 basePJ 记成 1 导致 ratio 失真
        for (const cid of cityIds(g)) {
          if (byCity[cid].pop <= 0 || byCity[cid].jobs <= 0) {
            const w = CM.Guangfo.grantWeights ? CM.Guangfo.grantWeights(g.clock ? g.clock.y : 2027) : null;
            const sw = w ? (CM.Guangfo.sum(w) || 1) : cityIds(g).length;
            const frac = w ? (w[cid] || 0) / sw : (1 / cityIds(g).length);
            if (byCity[cid].pop <= 0) byCity[cid].pop = Math.max(1, (tot.pop || 0) * frac);
            if (byCity[cid].jobs <= 0) byCity[cid].jobs = Math.max(1, (tot.jobs || 0) * frac);
          }
        }
      }
    }

    const res = { key: key, total: { pop: Math.max(1, tot.pop || 0), jobs: Math.max(1, tot.jobs || 0) }, byCity: byCity };
    s._pjCache = res;
    // 初始化基准人口与岗位（首次记录，供后续计算相对增长）
    if (!s.basePJ || typeof s.basePJ !== 'object') {
      s.basePJ = { total: { pop: res.total.pop, jobs: res.total.jobs }, byCity: {} };
      for (const cid in byCity) s.basePJ.byCity[cid] = { pop: Math.max(1, byCity[cid].pop), jobs: Math.max(1, byCity[cid].jobs) };
    }
    return res;
  };

  // ---------------- 70% 内生税基 + 30% 上级保底转移支付 ----------------
  function macroFactorsOf(g) {
    if (!g || !g.macro || !CM.Macro) {
      return { taxMul: 1, landMul: 1, comMul: 1, teMul: 1, envLabel: '平稳', envCls: 'info', spreadBp: 0, dev: 0 };
    }
    const mv = CM.Macro.fastFactors ? CM.Macro.fastFactors(g) : (CM.Macro.view ? CM.Macro.view(g) : null);
    const dev = mv ? (mv.dev || 0) : 0;
    const te = mv && mv.te ? (mv.te.playerIdx || mv.te.eff || 1) : 1;
    const teLift = 1 + (te - 1) * 0.55;
    const taxMul = U.clamp(1 + dev * 1.15, 0.78, 1.25);
    const landMul = U.clamp((1 + dev * 2.20) * teLift, 0.60, 1.55);
    const comMul = U.clamp((1 + dev * 1.60) * teLift, 0.68, 1.45);
    const teMul = U.clamp(te, 0.78, 1.32);
    const spreadBp = Math.round(U.clamp(-dev * 480, -40, 85));
    return {
      taxMul: taxMul, landMul: landMul, comMul: comMul, teMul: teMul,
      envLabel: mv && mv.env ? mv.env.label : '平稳',
      envCls: mv && mv.env ? mv.env.cls : 'info',
      spreadBp: spreadBp, dev: dev,
    };
  }
  F.macroFactors = macroFactorsOf;

  F.grantBreakdown = function (g, y, m, cityId) {
    const E = g && g.econ;
    if (!E) return null;
    y = y || (g.clock ? g.clock.y : 2027);
    m = m || (g.clock ? g.clock.m : 1);
    const s = F.ensure(g);
    const brKey = fiscalStateKey(g, y + ':' + m + ':' + (cityId || ''));
    if (s._brCache && s._brCache.key === brKey) return s._brCache.val;
    const multi = isMultiCity(g);
    const baseTotal = E.baseGrantFor ? E.baseGrantFor(y, m) : 0;
    const parts = multi && CM.Guangfo ? CM.Guangfo.grants(E, y, m, baseTotal) : null;
    const pj = F.cityPopJobs(g);
    const pol = F.policyOf(g);
    const svOpt = F.POLICIES.service.options[pol.service] || F.POLICIES.service.options.std;
    const alOpt = F.POLICIES.alloc.options[pol.alloc] || F.POLICIES.alloc.options.mid;
    const mf = macroFactorsOf(g);

    const calcOne = function (cid, base) {
      const bp = (s.basePJ && s.basePJ.byCity && s.basePJ.byCity[cid]) || (pj.byCity[cid] || { pop: 1, jobs: 1 });
      const cur = pj.byCity[cid] || { pop: 1, jobs: 1 };
      const popRatio = U.clamp(cur.pop / Math.max(1, bp.pop), 0.75, 1.65);
      const jobsRatio = U.clamp(cur.jobs / Math.max(1, bp.jobs), 0.70, 1.80);
      const cm = g.capital && g.capital.cityMetrics && g.capital.cityMetrics[cid];
      const flowBonus = cm && isFinite(cm.taxBonus) ? U.clamp(cm.taxBonus, -0.02, 0.06) : 0;

      const transfer = base * 0.30;
      const corpTax = base * 0.48 * U.clamp(jobsRatio * mf.taxMul * mf.teMul, 0.68, 1.85);
      const resTax = base * 0.22 * U.clamp(popRatio * (1 + flowBonus), 0.72, 1.65);
      const endo = corpTax + resTax;
      const rawSum = transfer + endo;
      const transitTotal = Math.max(0, rawSum * (1 + svOpt.grantAdj));
      const toCapex = transitTotal * alOpt.capexShare;
      const toGeneral = Math.max(0, transitTotal - toCapex);

      // 展示用：全市一般公共预算大盘（按轨交划拨占比反推，不直接扣除玩家现金以免破坏既有平衡）
      const scale = 1 / Math.max(0.15, alOpt.pct);
      const cityCorpTax = corpTax * scale;
      const cityResTax = resTax * scale;
      const cityTransfer = transfer * scale;
      const cityPubSvc = Math.max(0, (cityCorpTax + cityResTax + cityTransfer) * 0.62 * svOpt.costMul * (popRatio / Math.max(0.5, jobsRatio * 0.55 + popRatio * 0.45)));

      return {
        cityId: cid, base: base,
        corpTax: corpTax, resTax: resTax, transfer: transfer, endogenous: endo,
        rawSum: rawSum, transitTotal: transitTotal, toGeneral: toGeneral, toCapex: toCapex,
        endogenousPct: rawSum > 0 ? endo / rawSum : 0.70,
        cityCorpTax: cityCorpTax, cityResTax: cityResTax, cityTransfer: cityTransfer, cityPubSvc: cityPubSvc,
        popRatio: popRatio, jobsRatio: jobsRatio, flowBonus: flowBonus,
      };
    };

    if (cityId === 'all' || (!cityId && multi)) {
      const ids = cityIds(g);
      const byCity = {};
      const tot = {
        cityId: 'all', base: 0, corpTax: 0, resTax: 0, transfer: 0, endogenous: 0,
        rawSum: 0, transitTotal: 0, toGeneral: 0, toCapex: 0,
        cityCorpTax: 0, cityResTax: 0, cityTransfer: 0, cityPubSvc: 0,
      };
      for (const cid of ids) {
        const b = parts ? (parts[cid] || 0) : baseTotal;
        const one = calcOne(cid, b);
        byCity[cid] = one;
        for (const k of ['base', 'corpTax', 'resTax', 'transfer', 'endogenous', 'rawSum', 'transitTotal', 'toGeneral', 'toCapex', 'cityCorpTax', 'cityResTax', 'cityTransfer', 'cityPubSvc']) {
          tot[k] += one[k];
        }
      }
      tot.endogenousPct = tot.rawSum > 0 ? tot.endogenous / tot.rawSum : 0.70;
      tot.byCity = byCity;
      s._brCache = { key: brKey, val: tot };
      return tot;
    }

    const cid = cityId || activeCid(g);
    const b = parts ? (parts[cid] || 0) : baseTotal;
    const out = calcOne(cid, b);
    s._brCache = { key: brKey, val: out };
    return out;
  };

  // 由 economy.js payGrant 在实时对局中调用，按 70% 内生税基 + 30% 保底入账
  F.applyMonthlyFiscal = function (g, y, m) {
    const E = g && g.econ;
    if (!E || E.isFree()) return null;
    const multi = isMultiCity(g);
    const br = F.grantBreakdown(g, y, m, multi ? 'all' : 'main');
    if (!br) return null;

    if (multi && br.byCity && CM.Guangfo) {
      const genParts = {};
      for (const cid of cityIds(g)) {
        const one = br.byCity[cid];
        genParts[cid] = one ? one.toGeneral : 0;
        if (one && one.toCapex > 0) {
          CM.Guangfo.align(E);
          E.cityAccounts.capital[cid] = (E.cityAccounts.capital[cid] || 0) + one.toCapex;
          E.capex = (E.capex || 0) + one.toCapex;
        }
      }
      const sumGen = CM.Guangfo.sum(genParts);
      E.income('grant', sumGen, genParts);
      E.log('grant', sumGen, 'gen', '财政拨入（内生税 ' + Math.round(br.endogenousPct * 100) + '% + 保底）', { y: y, m: m, d: 1 });
      if (br.toCapex > 0.5) {
        E.log('grant', br.toCapex, 'capex', '按划拨率转入建设专项（' + F.POLICIES.alloc.options[F.policyOf(g).alloc].label + '）', { y: y, m: m, d: 1 });
      }
    } else {
      E.income('grant', br.toGeneral, null);
      if (br.toCapex > 0) E.capex = (E.capex || 0) + br.toCapex;
      E.log('grant', br.toGeneral, 'gen', '财政拨入（内生税 ' + Math.round(br.endogenousPct * 100) + '% + 保底）', { y: y, m: m, d: 1 });
      if (br.toCapex > 0.5) {
        E.log('grant', br.toCapex, 'capex', '按划拨率转入建设专项（' + F.POLICIES.alloc.options[F.policyOf(g).alloc].label + '）', { y: y, m: m, d: 1 });
      }
    }

    if (E.cur) {
      E.cur.taxCorp = (E.cur.taxCorp || 0) + br.corpTax;
      E.cur.taxRes = (E.cur.taxRes || 0) + br.resTax;
      E.cur.transfer = (E.cur.transfer || 0) + br.transfer;
      E.cur.allocCapex = (E.cur.allocCapex || 0) + br.toCapex;
    }

    // 运营补贴仍沿用原有机制，保证后期线网稳定
    const subsidy = multi && CM.Guangfo ? CM.Guangfo.subsidy(E) : null;
    const sub = subsidy ? CM.Guangfo.sum(subsidy) : E.opsSubsidy();
    if (sub > 0) {
      E.income('grant', sub, subsidy);
      E.cur.opsSub = sub;
      E.log('grant', sub, 'gen', '运营补贴（上月运营缺口的 ' + U.fmtPct(CM.Economy.opsSubRate(g), 0) + '）', { y: y, m: m, d: 1 });
    }
    F.ensure(g)._ver = (F.ensure(g)._ver || 0) + 1;
    return br;
  };

  // ---------------- 公营项目贷（按月等额本息 · 类 PPP 财承制） ----------------
  F.LOAN_CAP_SHARE = 0.42;      // 月度项目贷财承上限 = 该城月基础财力 × 42%
  F.LOAN_TERM_MONTHS = 240;     // 默认 20 年（240 期）

  F.calcMonthlyPay = function (principal, annualRate, termMonths) {
    principal = Math.max(0, Number(principal) || 0);
    termMonths = Math.max(1, Math.round(Number(termMonths) || F.LOAN_TERM_MONTHS));
    const r = Math.max(0, Number(annualRate) || 0) / 12;
    if (principal <= 0) return 0;
    if (r <= 1e-9) return Math.round(principal / termMonths);
    const pow = Math.pow(1 + r, termMonths);
    return Math.round(principal * (r * pow) / (pow - 1));
  };

  F.projectLoanRate = function (g, cityId) {
    const E = g && g.econ;
    const y = (g && g.clock) ? g.clock.y : 2027;
    let base = 0.032;
    if (E && E.bondCfg && E.bondCfg() && E.bondCfg().local && E.bondCfg().local.rate) {
      base = U.interp(E.bondCfg().local.rate, y);
    }
    const aud = F.audit ? F.audit(g, cityId) : null;
    const spread = aud ? (aud.spread || 0) : 0;
    // 项目贷享政策性长贷优惠 -30bp，钳制在合理区间 2.2%–5.8%
    return +U.clamp(base + spread - 0.003, 0.022, 0.058).toFixed(4);
  };

  F.loanCapMonth = function (g, cityId) {
    const E = g && g.econ;
    if (!E || (E.isFree && E.isFree())) return 0;
    const y = (g && g.clock) ? g.clock.y : 2027;
    const baseM = E.baseGrant ? E.baseGrant(y) : 1000;
    if (isMultiCity(g) && cityId !== 'all' && CM.Guangfo && CM.Guangfo.grantWeights) {
      const id = cityId || activeCid(g);
      const w = CM.Guangfo.grantWeights(y), sumW = CM.Guangfo.sum(w) || 1;
      const frac = Math.max(0.24, (w[id] || 0) / sumW); // 中小城享都市圈联合增信保底 24%
      return Math.max(0, baseM * frac * F.LOAN_CAP_SHARE);
    }
    return Math.max(0, baseM * F.LOAN_CAP_SHARE);
  };

  F.loanCommitted = function (g, cityId) {
    const list = F.ensure(g).projectLoans;
    const multi = isMultiCity(g);
    const isAll = !multi || !cityId || cityId === 'all';
    let sum = 0;
    for (const l of list) {
      if (!l || l.done || !(l.remaining > 0.5)) continue;
      if (!isAll && l.cityId !== cityId) continue;
      sum += l.monthlyPay || 0;
    }
    return sum;
  };

  F.loanHeadroom = function (g, cityId) {
    return Math.max(0, F.loanCapMonth(g, cityId) - F.loanCommitted(g, cityId));
  };

  F.loanDebt = function (g, cityId) {
    const list = F.ensure(g).projectLoans;
    const multi = isMultiCity(g);
    const isAll = !multi || !cityId || cityId === 'all';
    let sum = 0;
    for (const l of list) {
      if (!l || l.done || !(l.remaining > 0.5)) continue;
      if (!isAll && l.cityId !== cityId) continue;
      sum += l.remaining || 0;
    }
    return sum;
  };

  F.createProjectLoan = function (g, opts) {
    opts = opts || {};
    const s = F.ensure(g), E = g && g.econ;
    const principal = Math.round(Number(opts.principal) || 0);
    if (!(principal > 0)) return { ok: false, why: '贷款金额必须大于 0' };
    const multi = isMultiCity(g);
    const cid = multi ? (opts.cityId || activeCid(g)) : 'main';
    const termMonths = Math.max(12, Math.round(Number(opts.termMonths) || F.LOAN_TERM_MONTHS));
    const rate = opts.rate != null ? Number(opts.rate) : F.projectLoanRate(g, cid);
    const monthlyPay = F.calcMonthlyPay(principal, rate, termMonths);
    const loan = {
      id: 'PL-' + (g.clock ? g.clock.y : 2027) + '-' + String(s.loanSeq++).padStart(2, '0'),
      lineId: opts.lineId || '',
      lineName: opts.lineName || '轨道建设工程',
      cityId: cid,
      principal: principal,
      remaining: principal,
      rate: rate,
      termMonths: termMonths,
      paidMonths: 0,
      monthlyPay: monthlyPay,
      startedYm: g.ym ? g.ym() : (g.clock ? g.clock.y * 12 + g.clock.m - 1 : 0),
      done: false,
    };
    s.projectLoans.push(loan);
    s._ver = (s._ver || 0) + 1;
    if (E && E.log) {
      E.log('bond', principal, 'capex', '项目贷立项：' + loan.lineName + '（' + Math.round(termMonths / 12) + '年 · ' + (rate * 100).toFixed(2) + '% · 月供 ' + U.fmtMoney(monthlyPay) + '）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    }
    if (g && g.touch) g.touch();
    return { ok: true, loan: loan };
  };

  F.prepayProjectLoan = function (g, loanId) {
    const s = F.ensure(g), E = g && g.econ;
    const l = s.projectLoans.find(x => x && !x.done && x.id === loanId);
    if (!l) return { ok: false, why: '未找到该笔在途项目贷' };
    const rem = Math.round(l.remaining || 0);
    if (E && !E.isFree()) {
      const multi = isMultiCity(g);
      const cid = multi ? (l.cityId || activeCid(g)) : 'main';
      if (multi && CM.Guangfo) CM.Guangfo.align(E);
      const capAvail = Math.max(0, multi ? (E.cityAccounts.capital[cid] || 0) : (E.capex || 0));
      const cashAvail = Math.max(0, multi ? (E.cityAccounts.cash[cid] || 0) : (E.funds || 0));
      if (capAvail + cashAvail < rem) {
        return { ok: false, why: '可用资金不足以结清（需 ' + U.fmtMoney(rem) + '）' };
      }
      const fromCap = Math.min(capAvail, rem);
      const fromCash = rem - fromCap;
      if (fromCap > 0) {
        E.capex = Math.max(0, (E.capex || 0) - fromCap);
        if (multi && CM.Guangfo) E.cityAccounts.capital[cid] = Math.max(0, (E.cityAccounts.capital[cid] || 0) - fromCap);
      }
      if (fromCash > 0) {
        E.funds -= fromCash;
        if (multi && CM.Guangfo) CM.Guangfo.booking(E, 'debt', fromCash, false, cid);
      }
      if (E.cur) E.cur.principal = (E.cur.principal || 0) + rem;
      E.log('principal', -rem, fromCash > 0 ? 'gen' : 'capex', '提前结清项目贷：' + l.lineName + '（' + l.id + '）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    }
    l.remaining = 0;
    l.done = true;
    s._ver = (s._ver || 0) + 1;
    if (g && g.touch) g.touch();
    return { ok: true, loan: l, paid: rem };
  };

  F.settleProjectLoans = function (g) {
    if (!g || !g.econ || g.econ.isFree()) return { paid: 0, count: 0 };
    const s = F.ensure(g), E = g.econ;
    const multi = isMultiCity(g);
    let totalPaid = 0, count = 0;
    for (const l of s.projectLoans) {
      if (!l || l.done || !(l.remaining > 0.5)) continue;
      const mi = l.remaining * (l.rate || 0.032) / 12;
      const mp = Math.min(l.remaining, Math.max(0, (l.monthlyPay || 0) - mi));
      const pay = mi + mp;
      if (multi && CM.Guangfo) {
        CM.Guangfo.align(E);
        const cid = l.cityId || activeCid(g);
        E.cityAccounts.cash[cid] = (E.cityAccounts.cash[cid] || 0) - pay;
        E.funds -= pay;
        if (E.cityAccounts.cur && E.cityAccounts.cur[cid]) {
          E.cityAccounts.cur[cid].debt = (E.cityAccounts.cur[cid].debt || 0) + pay;
        }
      } else {
        E.funds -= pay;
      }
      if (E.cur) {
        E.cur.interest = (E.cur.interest || 0) + mi;
        E.cur.principal = (E.cur.principal || 0) + mp;
      }
      l.remaining = Math.max(0, l.remaining - mp);
      l.paidMonths = (l.paidMonths || 0) + 1;
      totalPaid += pay;
      count++;
      if (l.remaining <= 0.5 || l.paidMonths >= l.termMonths) {
        l.remaining = 0;
        l.done = true;
      }
    }
    if (count > 0) s._ver = (s._ver || 0) + 1;
    return { paid: Math.round(totalPaid), count: count };
  };

  // ---------------- 以地补铁 R+P 2.0（真实地价动态授信 + 24 月造城收租 + 可接力发 REITs） ----------------
  F.RNP_MAX_SHARE = 0.65;
  F.RNP_DEV_MONTHS = 24;

  F.rnpEval = function (g, grp) {
    const cost = Math.max(0, Math.round((grp && grp.cost) || 0));
    const stCount = Math.max(0, (grp && grp.stCount) || 0);
    if (cost <= 0 || stCount < 1) return { cap: 0, pct: 0, avgLandK: 1, stations: [] };
    const E = g && g.econ;
    const ci = (E && E.costIndex) ? E.costIndex(g.clock ? g.clock.y : 2027) : 1;
    const mf = macroFactorsOf(g);
    const lpPol = F.landPolicyMul(g);
    const city = g && g.city;
    const lpArr = city && city.landPrice;
    const meanLp = (city && city.landPriceStats && city.landPriceStats.mean > 0) ? city.landPriceStats.mean : 1;
    const net = (g && g.draft && g.draft.net) || (g && g.net);
    let rawCredit = 0, sumK = 0;
    const stList = [];
    if (grp.stSet && net && net.stations) {
      for (const sid of grp.stSet) {
        const s = net.stations[sid];
        if (!s || s.v) continue;
        let k = 1.0;
        if (lpArr && city.cellAt) {
          const c = city.cellAt(s.x, s.y);
          if (c >= 0 && lpArr[c] > 0) k = U.clamp(lpArr[c] / meanLp, 0.55, 2.05);
        }
        const szK = s.size === 'XL' ? 1.45 : (s.size === 'L' ? 1.20 : (s.size === 'M' ? 1.0 : 0.78));
        const unitCredit = 26000 * ci * k * szK * mf.landMul * lpPol.priceMul; // 单站最高约 3.2~4.5 亿
        rawCredit += unitCredit;
        sumK += k;
        stList.push({ id: sid, x: s.x, y: s.y, k: +k.toFixed(2) });
      }
    }
    if (!stList.length) {
      rawCredit = stCount * 28000 * ci * mf.landMul * lpPol.priceMul;
      sumK = stCount;
    }
    const maxCap = Math.round(cost * F.RNP_MAX_SHARE);
    const cap = Math.min(maxCap, Math.round(rawCredit));
    return {
      cap: cap,
      pct: cost > 0 ? Math.round((cap / cost) * 100) : 0,
      avgLandK: +(sumK / Math.max(1, stList.length || stCount)).toFixed(2),
      stations: stList,
    };
  };

  F.createRnpProject = function (g, opts) {
    opts = opts || {};
    const s = F.ensure(g);
    const credit = Math.round(Number(opts.credit) || 0);
    if (credit <= 0) return null;
    const multi = isMultiCity(g);
    const cid = multi ? (opts.cityId || activeCid(g)) : 'main';
    const stations = Array.isArray(opts.stations) ? opts.stations : [];
    const stCount = Math.max(1, stations.length || opts.stCount || 1);
    const rentMature = Math.max(80, Math.round(credit * 0.0068)); // 成熟后约 8.2%/年综合站城租金
    const proj = {
      id: 'RNP-' + (g.clock ? g.clock.y : 2027) + '-' + String(s.rnpSeq++).padStart(2, '0'),
      lineId: opts.lineId || '',
      lineName: opts.lineName || '站城开发项目',
      cityId: cid,
      credit: credit,
      stCount: stCount,
      stations: stations.slice(0, 16),
      devMonths: F.RNP_DEV_MONTHS,
      elapsed: 0,
      popTarget: Math.round(credit * 0.16),
      jobsTarget: Math.round(credit * 0.10),
      rentMature: rentMature,
      reitId: null, // 若装入物业 REITs 则记录 id，租金按自持比例留存
      reitRetainPct: 100,
    };
    s.rnpProjects.push(proj);
    s._ver = (s._ver || 0) + 1;
    // 自动激活沿线新建站 TOD 等级，立即体现站城联合开发
    if (g && g.net && g.net.stations) {
      for (const stInfo of stations) {
        const st = g.net.stations[stInfo.id];
        if (st && !st.v && (!st.tod || st.tod < 1)) {
          st.tod = (st.size === 'XL' || st.size === 'L') ? 2 : 1;
        }
      }
    }
    if (g && g.touch) g.touch();
    return proj;
  };

  F.rnpMonthlyRent = function (g, cityId) {
    const list = F.ensure(g).rnpProjects;
    const multi = isMultiCity(g);
    const isAll = !multi || !cityId || cityId === 'all';
    const mf = macroFactorsOf(g);
    let total = 0;
    for (const p of list) {
      if (!p) continue;
      if (!isAll && p.cityId !== cityId) continue;
      const prog = Math.min(1, 0.25 + 0.75 * ((p.elapsed || 0) / Math.max(1, p.devMonths || F.RNP_DEV_MONTHS)));
      const retain = (p.reitId && p.reitRetainPct != null) ? (p.reitRetainPct / 100) : 1.0;
      total += (p.rentMature || 0) * prog * mf.comMul * retain;
    }
    return Math.round(total);
  };

  F.settleRnpProjects = function (g) {
    if (!g || !g.econ) return { rent: 0, pubPaid: 0, count: 0 };
    const s = F.ensure(g), E = g.econ, city = g.city;
    const mf = macroFactorsOf(g);
    const multi = isMultiCity(g);
    let rentTotal = 0, pubDivTotal = 0, count = 0;
    for (const p of s.rnpProjects) {
      if (!p) continue;
      count++;
      // 1) 24 个月持续向站点周边网格注入人口与岗位
      if ((p.elapsed || 0) < (p.devMonths || F.RNP_DEV_MONTHS)) {
        p.elapsed = (p.elapsed || 0) + 1;
        if (city && city.pop && city.jobs && city.cellAt && p.stations && p.stations.length) {
          const perStPop = (p.popTarget || 0) / (p.devMonths || 24) / p.stations.length;
          const perStJob = (p.jobsTarget || 0) / (p.devMonths || 24) / p.stations.length;
          for (const st of p.stations) {
            const c = city.cellAt(st.x, st.y);
            if (c >= 0 && c < city.N) {
              city.pop[c] = (city.pop[c] || 0) + perStPop;
              city.jobs[c] = (city.jobs[c] || 0) + perStJob;
            }
          }
          city.version = (city.version || 0) + 1;
        }
      }
      // 2) 月度上盖物业租金结算（若已装入物业 REITs 则按自持比例归公营）
      const prog = Math.min(1, 0.25 + 0.75 * ((p.elapsed || 0) / Math.max(1, p.devMonths || F.RNP_DEV_MONTHS)));
      const grossRent = Math.round((p.rentMature || 0) * prog * mf.comMul);
      if (grossRent > 0 && !E.isFree()) {
        const retainFrac = (p.reitId && p.reitRetainPct != null) ? (p.reitRetainPct / 100) : 1.0;
        const govShare = Math.round(grossRent * retainFrac);
        const pubShare = Math.max(0, grossRent - govShare);
        if (govShare > 0) {
          const acct = multi && CM.Guangfo ? { [p.cityId]: govShare } : null;
          E.income('commerce', govShare, acct);
        }
        rentTotal += govShare;
        pubDivTotal += pubShare;
      }
    }
    if (count > 0) s._ver = (s._ver || 0) + 1;
    return { rent: rentTotal, pubPaid: pubDivTotal, count: count };
  };

  // ---------------- 广义债务统一审计与评级 ----------------
  F.pppLiability = function (g, cityId) {
    const contracts = (g && g.ppp && Array.isArray(g.ppp.contracts)) ? g.ppp.contracts : [];
    const ym = g && g.ym ? g.ym() : (g && g.clock ? g.clock.y * 12 + g.clock.m - 1 : 0);
    const multi = isMultiCity(g);
    const ids = cityIds(g);
    const w = multi && CM.Guangfo && CM.Guangfo.grantWeights ? CM.Guangfo.grantWeights(g.clock ? g.clock.y : 2027) : null;
    const sumW = w ? (CM.Guangfo.sum(w) || 1) : ids.length;
    const frac = (!multi || cityId === 'all') ? 1 : (w ? (w[cityId] || 0) / sumW : (1 / ids.length));

    let apM = 0, pv = 0;
    for (const c of contracts) {
      if (!c || c.state === 'ended' || !(c.apM > 0)) continue;
      const totM = Math.max(1, (c.years || 15) * 12);
      const passed = Math.max(0, ym - (c.start || ym));
      const remM = Math.max(12, Math.min(60, totM - passed));
      apM += c.apM * frac;
      pv += c.apM * remM * 0.85 * frac;
    }
    return { apM: apM, pv: pv };
  };

  F.spvLiability = function (g, cityId) {
    const spvs = (g && g.capital && Array.isArray(g.capital.spvs)) ? g.capital.spvs : [];
    const multi = isMultiCity(g);
    let debt = 0, intM = 0;
    for (const sp of spvs) {
      if (!sp || !sp.active || !(sp.debt > 0)) continue;
      let share = 1;
      if (multi && cityId !== 'all') {
        const mem = (sp.members || []).find(m => m.cityId === cityId);
        share = mem ? (mem.pct / 100) : 0;
      }
      if (share > 0) {
        debt += sp.debt * share;
        intM += sp.debt * share * (sp.netRate || 0.0255) / 12;
      }
    }
    return { debt: debt, intM: intM };
  };

  F.interLoanLiability = function (g, cityId) {
    const list = (g && g.capital && Array.isArray(g.capital.interLoans)) ? g.capital.interLoans : [];
    if (!isMultiCity(g) || cityId === 'all') return { netDebt: 0, payM: 0 };
    let netDebt = 0, payM = 0;
    for (const l of list) {
      if (!l || l.done || !(l.remaining > 0.5)) continue;
      if (l.to === cityId) {
        const leftM = Math.max(1, (l.termMonths || 36) - (l.paidMonths || 0));
        netDebt += l.remaining;
        payM += (l.remaining / leftM) + (l.remaining * (l.rate || 0.025)) / 12;
      } else if (l.from === cityId) {
        netDebt -= l.remaining * 0.5;
      }
    }
    return { netDebt: Math.max(0, netDebt), payM: payM };
  };

  F.reitsExposure = function (g, cityId) {
    const list = (g && g.capital && Array.isArray(g.capital.reits)) ? g.capital.reits : [];
    const multi = isMultiCity(g);
    let raised = 0, divM = 0;
    for (const r of list) {
      if (!r || !r.active) continue;
      if (multi && cityId !== 'all' && r.account !== cityId) continue;
      raised += r.raised || 0;
      divM += r.monthlyDiv || Math.round((r.raised || 0) * (r.yieldRate || 0.042) / 12);
    }
    return { raised: raised, divM: divM };
  };

  let _inAudit = false;
  F.audit = function (g, cityId) {
    const E = g && g.econ;
    if (!E || _inAudit) return null;
    const multi = isMultiCity(g);
    const cid = cityId || (multi ? activeCid(g) : 'main');
    const s = F.ensure(g);
    const audKey = fiscalStateKey(g, cid);
    if (s._audCache && s._audCache.key === audKey) return s._audCache.val;
    _inAudit = true;
    try {
    const isAll = cid === 'all';
    const y = g.clock ? g.clock.y : 2027;
    const defId = cityIds(g)[0];

    let explicitDebt = 0, od = 0, odM = E.overdueMonths || 0;
    let annualBase = Math.max(1, (E.baseGrant ? E.baseGrant(y) : 1000) * 12);
    if (multi && !isAll && CM.Guangfo) {
      const w = CM.Guangfo.grantWeights(y), sumW = CM.Guangfo.sum(w) || 1;
      const frac = Math.max(0.01, (w[cid] || 0) / sumW);
      annualBase = Math.max(1, annualBase * frac);
      explicitDebt = (E.bonds || []).reduce((s, b) => s + ((b.account || defId) === cid && !b.done ? E.bondRem(b) : 0), 0);
      od = CM.Guangfo.overdue(E, cid) || 0;
      explicitDebt += od;
      if (od <= 1e-6) odM = 0;
    } else {
      explicitDebt = E.debtTotal ? E.debtTotal() : 0;
      od = E.overdue || 0;
    }

    const spv = F.spvLiability(g, isAll ? 'all' : cid);
    const ppp = F.pppLiability(g, isAll ? 'all' : cid);
    const il = F.interLoanLiability(g, isAll ? 'all' : cid);
    const reits = F.reitsExposure(g, isAll ? 'all' : cid);
    const projLoanDebt = F.loanDebt(g, isAll ? 'all' : cid);
    const projLoanM = F.loanCommitted(g, isAll ? 'all' : cid);
    explicitDebt += projLoanDebt;
    const broadDebt = explicitDebt + spv.debt * 0.75 + ppp.pv * 0.60 + il.netDebt;
    const broadRatio = broadDebt / Math.max(1, annualBase);
    // 标准化百分比：broadRatio = 9.0（9 倍年拨款）对应 100% 广义警戒基线，贴合轨交重资产长周期特征
    const broadPct = broadRatio / 9.0;

    // 统一 DSCR：月度一般结余（收入 − 轨交运营） ÷ （显性本息 + SPV 息 + PPP 月付 + 委贷本息 + REITs 派息）
    const br = F.grantBreakdown(g, y, g.clock ? g.clock.m : 1, isAll ? 'all' : cid);
    const curRow = (multi && !isAll) ? ((E.cityAccounts && E.cityAccounts.cur && E.cityAccounts.cur[cid]) || {}) : (E.cur || {});
    const inflow = (br ? br.toGeneral : (curRow.grant || 0)) + (curRow.fare || 0) + (curRow.commerce || 0) + (curRow.divIn || 0);
    const outflow = (curRow.ops || 0) + (curRow.todCost || 0) + (curRow.railOut || 0);
    const fc = CM.Finance && CM.Finance.forecast ? CM.Finance.forecast(g, 'gov', 1) : [];
    let expSvcM = fc && fc[0] ? ((fc[0].interest || 0) + (fc[0].principal || 0)) / 12 : 0;
    if (multi && !isAll && CM.Guangfo) {
      const w = CM.Guangfo.grantWeights(y), sumW = CM.Guangfo.sum(w) || 1;
      expSvcM *= Math.max(0.05, (w[cid] || 0) / sumW);
    }
    const totalSvcM = expSvcM + projLoanM + spv.intM + ppp.apM + il.payM + reits.divM;
    const dscr = totalSvcM < 0.5 ? 3.50 : U.clamp((inflow - outflow) / totalSvcM, -1.0, 3.50);

    let grade = 'AAA', level = 'ok', label = '绿色稳健', spread = -0.0025;
    if (odM >= 3 || broadPct >= 1.10 || dscr < 0.95) { grade = 'BBB'; level = 'red'; label = '红线冻结'; spread = 0.015; }
    else if (odM >= 1 || broadPct >= 0.85 || dscr < 1.15) { grade = 'A'; level = 'orange'; label = '橙色预警'; spread = 0.0085; }
    else if (broadPct >= 0.65 || dscr < 1.35) { grade = 'AA'; level = 'warn'; label = '偏高关注'; spread = 0.0035; }
    else if (broadPct >= 0.40) { grade = 'AA+'; level = 'ok'; label = '良好稳健'; spread = 0; }

    const res = {
      cityId: cid,
      cityName: cityName(g, cid),
      annualBase: annualBase,
      explicitDebt: explicitDebt,
      spvDebt: spv.debt,
      pppPv: ppp.pv,
      interLoanNet: il.netDebt,
      broadDebt: broadDebt,
      broadRatio: broadRatio,
      broadPct: broadPct,
      reitsRaised: reits.raised,
      reitsMonthlyDiv: reits.divM,
      reitsDivShare: inflow > 0 ? (reits.divM / inflow) : 0,
      projLoanDebt: projLoanDebt,
      projLoanM: projLoanM,
      expSvcM: expSvcM + projLoanM,
      spvIntM: spv.intM,
      pppApM: ppp.apM,
      interLoanPayM: il.payM,
      totalSvcM: totalSvcM,
      dscr: +dscr.toFixed(2),
      grade: grade,
      level: level,
      label: label,
      spread: spread,
      overdue: od,
      overdueMonths: odM,
      ctBlocked: level === 'orange' || level === 'red' || od > 1e-6,
    };
    s._audCache = { key: audKey, val: res };
    return res;
    } finally {
      _inAudit = false;
    }
  };

  // ---------------- 三本预算月度快照 ----------------
  F.threeBudgets = function (g, cityId) {
    const E = g && g.econ;
    if (!E) return null;
    const multi = isMultiCity(g);
    const cid = cityId || (multi ? activeCid(g) : 'main');
    const isAll = cid === 'all';
    const y = g.clock ? g.clock.y : 2027, m = g.clock ? g.clock.m : 1;
    const br = F.grantBreakdown(g, y, m, isAll ? 'all' : cid);
    const aud = F.audit(g, isAll ? 'all' : cid);
    const row = (multi && !isAll) ? ((E.cityAccounts && E.cityAccounts.cur && E.cityAccounts.cur[cid]) || {}) : (E.cur || {});
    const ug = g.urbanGrowth || {};
    const landFundBal = ug.landFund || 0;
    const landRevM = (ug.stats && ug.stats.landRevenue) ? (ug.stats.landRevenue / Math.max(12, ((E.ledger ? E.ledger.length : 0) + 1))) : (br.base * 0.22);
    const rnpRevM = (ug.stats && ug.stats.privateBidTotal) ? (ug.stats.privateBidTotal / Math.max(12, ((E.ledger ? E.ledger.length : 0) + 1))) : 0;

    const fare = row.fare || 0;
    const todRev = row.commerce || 0;
    const divIn = row.divIn || 0;
    const ops = row.ops || 0;
    const todCost = row.todCost || 0;
    const soeNet = fare + todRev + divIn - ops - todCost;
    const railSub = Math.max(0, -(fare + todRev - ops - todCost));
    const genDebtSvc = aud.expSvcM + aud.reitsMonthlyDiv;
    const fundDebtSvc = aud.spvIntM + aud.pppApM;

    const genIn = br.corpTax + br.resTax + br.transfer;
    const genOut = railSub + genDebtSvc + br.toCapex;
    return {
      cityId: cid,
      cityName: cityName(g, cid),
      general: {
        corpTax: br.corpTax, resTax: br.resTax, transfer: br.transfer,
        cityCorpTax: br.cityCorpTax, cityResTax: br.cityResTax, cityTransfer: br.cityTransfer, cityPubSvc: br.cityPubSvc,
        totalIn: genIn, railSub: railSub, debtSvc: genDebtSvc, railAlloc: br.toCapex,
        net: genIn - genOut, endogenousPct: br.endogenousPct,
      },
      fund: {
        landRev: landRevM, rnpRev: rnpRevM, landFundBal: landFundBal,
        specialDebtSvc: fundDebtSvc, net: landRevM + rnpRevM - fundDebtSvc,
      },
      soe: {
        fare: fare, todRev: todRev, divIn: divIn, ops: ops, todCost: todCost,
        net: soeNet,
      },
    };
  };

  // ---------------- 8 年广义偿债峰值预测 ----------------
  F.broadForecast = function (g, cityId, years) {
    years = years || 8;
    const E = g && g.econ;
    if (!E) return [];
    const aud = F.audit(g, cityId);
    const multi = isMultiCity(g);
    const isAll = !cityId || cityId === 'all';
    const y0 = g.clock ? g.clock.y : 2027;
    const fc = CM.Finance && CM.Finance.forecast ? CM.Finance.forecast(g, 'gov', years) : [];
    let frac = 1;
    if (multi && !isAll && CM.Guangfo) {
      const w = CM.Guangfo.grantWeights(y0), sumW = CM.Guangfo.sum(w) || 1;
      frac = Math.max(0.05, (w[cityId] || 0) / sumW);
    }
    const projAnnual = (F.loanCommitted ? F.loanCommitted(g, isAll ? 'all' : cityId) : 0) * 12;
    const out = [];
    for (let i = 0; i < years; i++) {
      const yr = y0 + i;
      const r = fc && fc[i];
      const exp = (r ? ((r.interest || 0) + (r.principal || 0)) * frac : 0) + projAnnual;
      const spv = (aud ? aud.spvIntM : 0) * 12;
      const ppp = (aud ? aud.pppApM : 0) * 12 * (i < 5 ? 1 : 0.85);
      const reits = (aud ? aud.reitsMonthlyDiv : 0) * 12;
      out.push({ y: yr, explicit: exp, spv: spv, ppp: ppp, reits: reits, total: exp + spv + ppp + reits });
    }
    return out;
  };

  // ---------------- 片区税收贡献 Top 排行 ----------------
  F.districtTaxTop = function (g, cityId, limit) {
    limit = limit || 6;
    const city = g && g.city;
    if (!city || !Array.isArray(city.regions)) return [];
    const multi = isMultiCity(g);
    const cid = cityId || (multi ? activeCid(g) : 'main');
    const isAll = cid === 'all';
    const br = F.grantBreakdown(g, g.clock ? g.clock.y : 2027, g.clock ? g.clock.m : 1, isAll ? 'all' : cid);
    const totalTaxPool = br ? Math.max(100, br.cityCorpTax + br.cityResTax) : 10000;
    const pj = F.cityPopJobs(g);
    const totJobs = Math.max(1, pj.total.jobs);

    // 汇总每个 region 的估算岗位/人口权重
    const regStats = [];
    for (let r = 0; r < city.regions.length; r++) {
      const rg = city.regions[r];
      if (!rg || rg.empty) continue;
      const rCid = multi ? (rg.account || (CM.Guangfo && CM.Guangfo.cityAt ? CM.Guangfo.cityAt(city, rg.cx || city.W / 2, rg.cy || city.H / 2) : null)) : 'main';
      if (multi && !isAll && rCid !== cid) continue;
      regStats.push({
        idx: r,
        id: rg.id || r,
        name: rg.name || ('片区 ' + (r + 1)),
        x: rg.cx != null ? rg.cx : city.W / 2,
        y: rg.cy != null ? rg.cy : city.H / 2,
        pop: rg.pop || 0,
        jobs: rg.jobs || 0,
        weight: 0,
      });
    }
    // 如果 region 本身未带 pop/jobs，从网格粗采样补全
    let hasDirect = regStats.some(x => x.jobs > 0 || x.pop > 0);
    if (!hasDirect && city.region && city.jobs && city.pop) {
      const byIdx = new Map();
      regStats.forEach(x => byIdx.set(x.idx, x));
      const step = city.N > 250000 ? 4 : 2;
      for (let i = 0; i < city.N; i += step) {
        const st = byIdx.get(city.region[i]);
        if (!st) continue;
        st.pop += (city.pop[i] || 0) * step;
        st.jobs += (city.jobs[i] || 0) * step;
      }
    }
    let sumW = 0;
    for (const st of regStats) {
      st.weight = st.jobs * 0.72 + st.pop * 0.28;
      sumW += st.weight;
    }
    if (!(sumW > 0)) return [];
    const mf = macroFactorsOf(g);
    for (const st of regStats) {
      st.taxM = totalTaxPool * (st.weight / sumW);
      st.growth = (st.jobs / totJobs > 0.08 ? 0.065 : 0.038) * mf.taxMul;
    }
    regStats.sort((a, b) => b.taxM - a.taxM);
    return regStats.slice(0, limit);
  };

  // ---------------- 单线公营全口径回报（Social-Fiscal ROI） ----------------
  F.lineRoi = function (g, lineId) {
    if (!g || !g.net || !g.net.lines || !g.net.lines[lineId] || !g.model || !g.model.net) return null;
    const L = g.net.lines[lineId];
    const mnet = g.model.net, C = mnet.C;
    if (!C || !C.routes) return null;
    const routes = [];
    for (let i = 0; i < C.routes.length; i++) if (C.routes[i].lineId === lineId) routes.push([C.routes[i], i]);
    if (!routes.length) return null;

    const E = g.econ;
    const y = g.clock ? g.clock.y : 2027;
    const oi = E && E.opsIndex ? E.opsIndex(y) : 1;
    const ci = E && E.costIndex ? E.costIndex(y) : 1;
    const sd = (!g.model.dailyStale && g.model.stDaily) ? g.model.stDaily : null;
    const plan = g.model.fleetOf ? g.model.fleetOf(mnet) : null;
    const sys = (CM.Metro && CM.Metro.sysOf) ? CM.Metro.sysOf(L) : 'metro';

    let boardD = 0, ckwD = 0, lenKm = 0;
    const stSeen = new Set();
    for (const [r, ri] of routes) {
      if (sd && sd.routeBoard && sd.routeBoard[ri] != null) boardD += sd.routeBoard[ri];
      lenKm += (r.lenM || 0) / 1000;
      for (const si of (r.stIdx || [])) stSeen.add(si);
      for (let p = 0; p < 4; p++) {
        const P = g.model.live && g.model.live.per ? g.model.live.per[p] : null;
        if (!P) continue;
        const fp = plan && plan[ri];
        const fd = P.freqDir && P.freqDir.length === 2 * mnet.R ? (P.freqDir[2 * ri] + P.freqDir[2 * ri + 1]) : 2 * (P.freq[ri] || 0);
        ckwD += fd * ((r.lenM || 0) / 1000) * (fp ? fp.cars : (r.cars || 4)) * (p === 3 ? 5 : (g.model.pHours ? g.model.pHours[p] : 4)) * (fp ? fp.opsF : 1);
      }
    }
    const DAYS = 30.4;
    const avgFare = (g.model.daily && g.model.daily.avgFare > 0) ? g.model.daily.avgFare : ((CFG.fareDefault && CFG.fareDefault.flat) || 3.0);
    const fareM = boardD * avgFare * DAYS / 10000;

    // 车站维度：按站线数去重分摊 TOD 收益、车站运维与沿线税收/土地外溢
    let todRevD = 0, todCostD = 0, stOpsD = 0, hubCount = 0;
    const todSys = CM.TOD;
    for (const si of stSeen) {
      const stMeta = C.stations[si];
      if (!stMeta) continue;
      const st = g.net.stations[stMeta.id];
      if (!st) continue;
      const share = 1 / Math.max(1, (C.stationLines && C.stationLines[si] ? C.stationLines[si].size : 1));
      const hub = C.stationLines && C.stationLines[si] ? C.stationLines[si].size >= 2 : false;
      if (hub) hubCount++;
      const stBase = (CFG.ops && CFG.ops.stationDaily && CFG.ops.stationDaily[st.size]) || 1.2;
      const sysK = sys === 'bus' ? 0.12 : (sys === 'tram' ? 0.30 : (st.type === 'elevated' ? 0.65 : st.type === 'surface' ? 0.58 : 1.0));
      stOpsD += stBase * sysK * share;
      if (todSys && st.tod > 0 && sd && sd.inn && si < sd.inn.length) {
        const fl = (sd.inn[si] || 0) + (sd.out[si] || 0) + (sd.xfer[si] || 0);
        todRevD += todSys.stationDaily(st.tod, fl, hub, y, g) * share;
        todCostD += todSys.stationCost(st.tod, y, st.size, hub) * share;
      }
    }
    const todM = (todRevD - todCostD) * DAYS;
    const opsM = (ckwD * ((CFG.ops && CFG.ops.carKmCost) || 0.0025) + stOpsD) * oi * DAYS;
    // 估算 30 年建设折旧摊销（避免虚高，按制式给保守单公里基准）
    const kmCost = sys === 'bus' ? 1800 : (sys === 'tram' ? 9500 : (sys === 'hsr' ? 22000 : 48000));
    const amortM = lenKm * kmCost * ci / (30 * 12) * 0.45;
    const boxNet = fareM + todM - opsM - amortM;

    // 城市外溢账（与客流、枢纽等级、城市宏观乘数挂钩）
    const mf = macroFactorsOf(g);
    const attrTaxM = Math.max(0, boardD * 0.00145 * mf.taxMul * ci * (1 + hubCount * 0.03)); // 人均日客流撬动周边产业/消费税收月化（万元）
    const landGainM = Math.max(0, (lenKm * 180 + hubCount * 220) * mf.landMul * ci * Math.min(1.8, Math.max(0.25, boardD / 35000)));
    const congSaveM = Math.max(0, boardD * 0.00052 * ci);
    const spillover = attrTaxM + landGainM + congSaveM;
    const fullNet = boxNet + spillover;

    let verdict = '外溢反哺盈利', verdictCls = 'info';
    let note = '账面票箱需要适度财政补贴，但沿线税收、土地增值与减堵外溢大幅超过补贴，属于高价值战略公营线。';
    if (boxNet >= 0) {
      verdict = '票箱自盈'; verdictCls = 'good';
      note = '客流与站商 TOD 已覆盖运营及折旧摊销，形成稳定现金牛反哺新线建设。';
    } else if (fullNet < 0) {
      verdict = '综合亏损预警'; verdictCls = 'bad';
      note = '账面与城市外溢合计仍为负；建议配合控规开发提升沿线密度、优化接驳或调整编组降本。';
    }

    return {
      lineId: lineId,
      lineName: L.name,
      ridership: Math.round(boardD),
      lenKm: +lenKm.toFixed(1),
      fareM: fareM, todM: todM, opsM: opsM, amortM: amortM, boxNet: boxNet,
      attrTaxM: attrTaxM, landGainM: landGainM, congSaveM: congSaveM, spillover: spillover, fullNet: fullNet,
      verdict: verdict, verdictCls: verdictCls, note: note,
    };
  };

  // ---------------- 建设草案落地后财政体检预览 ----------------
  F.previewDraft = function (g, plan) {
    if (!g || !g.econ || !plan || !Array.isArray(plan.lines)) return null;
    const cid = isMultiCity(g) ? activeCid(g) : 'main';
    const before = F.audit(g, cid);
    if (!before) return null;

    let addExp = 0, addSpv = 0, addPppPv = 0, addApM = 0, addLoanM = 0, addCash = 0, ctUsed = false;
    for (const row of plan.lines) {
      if (!row) continue;
      if (row.mode === 'bond') {
        addExp += row.bondAmt || 0;
        if (row.bondKind === 'ct') ctUsed = true;
      } else if (row.mode === 'loan') {
        addExp += row.loanAmt || 0;
        addLoanM += row.loanMonthly || 0;
        addCash += row.fiscalPay || 0;
      } else if (row.mode === 'rnp') {
        addExp += row.loanAmt || 0;
        addLoanM += row.loanMonthly || 0;
        addCash += row.fiscalPay || 0;
      } else if (row.mode === 'spv') {
        let share = 1;
        if (isMultiCity(g) && Array.isArray(row.spvMembers)) {
          const m = row.spvMembers.find(x => x.cityId === cid);
          share = m ? (m.pct / 100) : 0;
        }
        addSpv += (row.spvDebt || 0) * share;
        addCash += (row.spvCap || 0) * share;
      } else if (row.mode === 'ppp') {
        const ap = row.pppApM || 0;
        addApM += ap;
        addPppPv += ap * 60 * 0.85;
      } else if (row.mode === 'fiscal' || row.mode === 'rnp') {
        addCash += row.cashOut || 0;
      }
    }

    const addDebt = addExp + addSpv * 0.75 + addPppPv * 0.60;
    const afterBroad = before.broadDebt + addDebt;
    const afterRatio = afterBroad / Math.max(1, before.annualBase);
    const afterPct = afterRatio / 9.0;
    const addSvcM = addLoanM + (Math.max(0, addExp - (plan.totals && plan.totals.loan ? plan.totals.loan : 0)) * 0.0055) + (addSpv * 0.0255 / 12) + addApM;
    const afterDscr = U.clamp(before.dscr * (before.totalSvcM > 0.5 ? (before.totalSvcM / (before.totalSvcM + addSvcM)) : 0.88), -1.0, 3.50);

    let grade = 'AAA', level = 'ok', label = '绿色稳健';
    if (before.overdueMonths >= 3 || afterPct >= 1.10 || afterDscr < 0.95) { grade = 'BBB'; level = 'red'; label = '红线冻结'; }
    else if (before.overdueMonths >= 1 || afterPct >= 0.85 || afterDscr < 1.15) { grade = 'A'; level = 'orange'; label = '橙色预警'; }
    else if (afterPct >= 0.65 || afterDscr < 1.35) { grade = 'AA'; level = 'warn'; label = '偏高关注'; }
    else if (afterPct >= 0.40) { grade = 'AA+'; level = 'ok'; label = '良好稳健'; }

    let warnText = '';
    if (ctUsed && before.ctBlocked) warnText = '当前城市已触及信用警戒线，建议避免新增城投债，改用专项债 / PPP / 以地补铁。';
    else if (level === 'red') warnText = '落地后广义负债率逼近或突破红线，建议先发 REITs 盘活资产或改为 R+P 以地补铁。';
    else if (level === 'orange') warnText = '落地后进入橙色预警区，新增融资利差将明显上升。';

    return {
      cityId: cid,
      cityName: cityName(g, cid),
      before: before,
      after: { broadDebt: afterBroad, broadPct: afterPct, dscr: +afterDscr.toFixed(2), grade: grade, level: level, label: label },
      addCash: addCash, addExp: addExp, addSpv: addSpv, addPppPv: addPppPv, addDebt: addDebt,
      ctUsed: ctUsed, warnText: warnText,
    };
  };

  // ---------------- Phase 3：多城都市圈财政协同协议 ----------------
  F.setCoop = function (g, patch) {
    const s = F.ensure(g);
    if (patch && patch.taxShareRate != null) {
      const allowed = [0, 0.10, 0.20, 0.25];
      const v = Number(patch.taxShareRate);
      if (allowed.indexOf(v) < 0) return { ok: false, why: '返还比例须为 0% / 10% / 20% / 25%' };
      s.coop.taxShareRate = v;
    }
    if (patch && typeof patch.fundOn === 'boolean') s.coop.fundOn = patch.fundOn;
    s._ver = (s._ver || 0) + 1;
    if (g && g.touch) g.touch();
    return { ok: true, coop: Object.assign({}, s.coop) };
  };

  F.coopPreview = function (g) {
    const multi = isMultiCity(g);
    const s = F.ensure(g);
    const byCity = {};
    const ids = cityIds(g);
    for (const cid of ids) byCity[cid] = { taxDelta: 0, fundContrib: 0, role: '职住均衡', popShare: 0, jobsShare: 0 };
    if (!multi) return { multi: false, rate: 0, fundOn: false, fundBalance: 0, pool: 0, fundMonthly: 0, byCity: byCity };

    const pj = F.cityPopJobs(g);
    const br = F.grantBreakdown(g, g.clock ? g.clock.y : 2027, g.clock ? g.clock.m : 1, 'all');
    const rate = s.coop.taxShareRate || 0;
    let surplusSum = 0, deficitSum = 0, fundMonthly = 0;
    const pTot = Math.max(1, pj.total.pop), jTot = Math.max(1, pj.total.jobs);

    for (const cid of ids) {
      const pS = (pj.byCity[cid] ? pj.byCity[cid].pop : 0) / pTot;
      const jS = (pj.byCity[cid] ? pj.byCity[cid].jobs : 0) / jTot;
      const diff = jS - pS;
      const one = br && br.byCity && br.byCity[cid];
      const corp = one ? one.corpTax : 0;
      const info = byCity[cid];
      info.popShare = pS;
      info.jobsShare = jS;
      info.role = diff >= 0.04 ? '核心吸税城' : (diff <= -0.04 ? '睡城公服承压' : '职住均衡');
      if (diff > 0.01) {
        info._give = corp * Math.min(0.45, diff * 1.8) * rate;
        surplusSum += info._give;
      } else if (diff < -0.01) {
        info._need = Math.abs(diff);
        deficitSum += info._need;
      }
      if (s.coop.fundOn && corp > 0) {
        info.fundContrib = Math.round(corp * 0.035);
        fundMonthly += info.fundContrib;
      }
    }

    if (surplusSum > 0 && deficitSum > 0) {
      let sent = 0;
      for (const cid of ids) {
        if (byCity[cid]._give > 0) {
          const amt = Math.round(byCity[cid]._give);
          byCity[cid].taxDelta = -amt;
          sent += amt;
        }
      }
      let rem = sent;
      const receivers = ids.filter(cid => byCity[cid]._need > 0);
      receivers.forEach((cid, i) => {
        const amt = i === receivers.length - 1 ? rem : Math.round(sent * (byCity[cid]._need / deficitSum));
        byCity[cid].taxDelta = amt;
        rem -= amt;
      });
    }
    for (const cid of ids) { delete byCity[cid]._give; delete byCity[cid]._need; }
    return { multi: true, rate: rate, fundOn: s.coop.fundOn, fundBalance: Math.round(s.coop.fundBalance || 0), pool: Math.round(surplusSum), fundMonthly: Math.round(fundMonthly), byCity: byCity };
  };

  F.settleCoop = function (g) {
    if (!g || !g.econ || g.econ.isFree() || !isMultiCity(g) || !CM.Guangfo) return null;
    const E = g.econ, s = F.ensure(g), prev = F.coopPreview(g);
    if (!prev.multi) return null;
    CM.Guangfo.align(E);
    const A = E.cityAccounts;
    let movedTax = 0, collected = 0;

    if (prev.rate > 0) {
      for (const cid of cityIds(g)) {
        const d = prev.byCity[cid].taxDelta || 0;
        if (!d) continue;
        A.cash[cid] = (A.cash[cid] || 0) + d;
        if (d > 0) movedTax += d;
      }
      // E.funds 总和严格不变（sum(taxDelta) === 0）
    }
    if (prev.fundOn && prev.fundMonthly > 0) {
      for (const cid of cityIds(g)) {
        const cAmt = prev.byCity[cid].fundContrib || 0;
        if (!(cAmt > 0) || (A.cash[cid] || 0) < cAmt) continue;
        A.cash[cid] -= cAmt;
        E.funds -= cAmt;
        s.coop.fundBalance += cAmt;
        collected += cAmt;
      }
    }
    s.coop.lastTransfer = { y: g.clock.y, m: g.clock.m, movedTax: Math.round(movedTax), collected: Math.round(collected) };
    s._ver = (s._ver || 0) + 1;
    return s.coop.lastTransfer;
  };

  F.grantCoopFund = function (g, targetCityId, amount) {
    if (!g || !g.econ || !isMultiCity(g) || !CM.Guangfo) return { ok: false, why: '仅多城都市圈地图可用' };
    const s = F.ensure(g), E = g.econ;
    const bal = Math.floor(s.coop.fundBalance || 0);
    if (bal < 100) return { ok: false, why: '协同基建基金余额不足（需 ≥ 100 万）' };
    const amt = Math.min(bal, Math.round(amount || bal));
    const ids = cityIds(g);
    const cid = ids.indexOf(targetCityId) >= 0 ? targetCityId : ids[0];
    CM.Guangfo.align(E);
    s.coop.fundBalance = Math.max(0, s.coop.fundBalance - amt);
    E.cityAccounts.capital[cid] = (E.cityAccounts.capital[cid] || 0) + amt;
    E.capex = (E.capex || 0) + amt;
    E.log('grant', amt, 'capex', '都市圈协同基金拨付：' + cityName(g, cid) + '专项户 ' + U.fmtMoney(amt), { y: g.clock.y, m: g.clock.m, d: 1 });
    s._ver = (s._ver || 0) + 1;
    if (g.touch) g.touch();
    return { ok: true, cityId: cid, amount: amt, remaining: Math.round(s.coop.fundBalance) };
  };

  // ---------------- 月度轻量刷新 + 信用跃迁提醒 ----------------
  F.monthly = function (g) {
    if (!g || !g.econ) return null;
    const s = F.ensure(g);
    s._pjCache = null; // 下月重算一次分城人口岗位
    s._ver = (s._ver || 0) + 1;
    const coopRes = F.settleCoop(g);
    const loanRes = F.settleProjectLoans(g);
    const rnpRes = F.settleRnpProjects(g);
    const multi = isMultiCity(g);
    for (const cid of cityIds(g)) {
      const a = F.audit(g, cid);
      if (!a) continue;
      const oldLv = s.prevLevel[cid];
      if (oldLv && oldLv !== a.level && g.logEvent) {
        if (a.level === 'red' || a.level === 'orange') {
          g.logEvent({ tag: '财经', title: a.cityName + '信用评级下调至 ' + a.grade, desc: '广义负债率 ' + Math.round(a.broadPct * 100) + '%、DSCR ' + a.dscr.toFixed(2) + '×，城投债将受限，建议先用 REITs 盘活或开启跨城协同。' });
        } else if ((oldLv === 'red' || oldLv === 'orange') && (a.level === 'ok' || a.level === 'warn')) {
          g.logEvent({ tag: '财经', title: a.cityName + '信用修复至 ' + a.grade, desc: '财政压力缓解，融资利差已回归正常区间。' });
        }
      }
      s.prevLevel[cid] = a.level;
    }
    const aud = F.audit(g, multi ? 'all' : 'main');
    s.lastMonth = { y: g.clock ? g.clock.y : 2027, m: g.clock ? g.clock.m : 1, grade: aud ? aud.grade : 'AAA', broadPct: aud ? aud.broadPct : 0, dscr: aud ? aud.dscr : 3.5, coop: coopRes, loans: loanRes, rnp: rnpRes };
    return s.lastMonth;
  };
})(window.CM);
