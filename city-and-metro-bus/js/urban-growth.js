'use strict';
// 城市发展 2.0（方案 C + D 融合）：
//   C. 地图「控规画笔」 + 季度土地拍卖市场（含私铁举牌竞拍、政府自持 TOD、流拍捂地）
//   D. 枢纽能级晋升（Lv.1 社区站 -> Lv.2 片区中心 -> Lv.3 城市副中心 -> Lv.4 超级枢纽）与都市圈多中心演进
// 同时完全兼容旧版五年规划、轨交先导提前造城、旧版 landBank / privDev 存档与私铁月度收租钩子。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const UG = CM.UrbanGrowth = {};

  UG.PLAN_MONTHS = 60;
  UG.HOLD_MIN_MONTHS = 6;
  UG.MAX_HELD_PARCELS = 12;
  UG.AUCTION_PERIOD = 3;
  UG.DEV_MONTHS = 18;
  UG.PRIV_DEV_MONTHS = 15;
  UG.PRIV_AUTO_COOLDOWN = 4;
  UG.PRIV_SELF_DEV_BONUS = { growthMul: 1.30, rentMul: 1.25, label: '私铁自主开发 +30% 产城 / +25% 租金' };

  // 控规画笔枚举：0=未控规, 1=居住, 2=商业CBD, 3=产城混合, 4=捂地留白, 5=工业园区
  UG.ZONING_MODES = {
    0: { id: 0, name: '未控规', short: '擦除', color: '#94a3b8', useMul: 0.72, type: 'mixed' },
    1: { id: 1, name: '居住用地', short: '居住', color: '#3b82f6', useMul: 1.00, type: 'housing' },
    2: { id: 2, name: '商业CBD', short: '商业CBD', color: '#ef4444', useMul: 1.48, type: 'jobs' },
    3: { id: 3, name: '产城混合', short: '产城混合', color: '#8b5cf6', useMul: 1.24, type: 'mixed' },
    4: { id: 4, name: '捂地留白', short: '捂地留白', color: '#64748b', useMul: 0.85, type: 'hold' },
    5: { id: 5, name: '工业园区', short: '工业', color: '#f59e0b', useMul: 0.85, type: 'industrial' },
  };

  // 枢纽四级能级定义
  UG.HUB_TIERS = {
    1: { lv: 1, name: '社区站', radius: 0, landMul: 1.00, capMul: 1.00, comMul: 1.00, earlyYears: 0, upgradeCost: 0, color: '#64748b' },
    2: { lv: 2, name: '片区中心', radius: 5, landMul: 1.25, capMul: 1.15, comMul: 1.20, earlyYears: 3, upgradeCost: 0, color: '#0ea5e9' },
    3: { lv: 3, name: '城市副中心', radius: 8, landMul: 1.60, capMul: 1.35, comMul: 1.50, earlyYears: 5, upgradeCost: 16000, color: '#d97706' },
    4: { lv: 4, name: '超级枢纽', radius: 11, landMul: 2.10, capMul: 1.60, comMul: 2.00, earlyYears: 6, upgradeCost: 36000, color: '#b45309' },
  };

  // 都市圈多中心演进阶段
  UG.METRO_STAGES = [
    { id: 0, name: '单核老城', desc: '客流与开发集中在传统主城，尚未形成多级枢纽。', growthMul: 1.00, grant: 0 },
    { id: 1, name: '轴带外拓', desc: '建成 ≥2 座 Lv.2 片区中心，轨道廊道开始带动外围升值。', growthMul: 1.05, grant: 8000 },
    { id: 2, name: '多中心成型', desc: '建成 ≥1 座 Lv.3 城市副中心，城市由单核转向多中心组团。', growthMul: 1.10, grant: 18000 },
    { id: 3, name: '现代都市圈', desc: '拥有 ≥2 座 Lv.3 副中心或 ≥1 座 Lv.4 超级枢纽，形成高能级都市圈。', growthMul: 1.16, grant: 35000 },
  ];

  // 兼容旧版：五年规划战略与私铁直建项目定义
  UG.STRATEGIES = [
    { id: 'tod_expand', name: '轨交造城 · 新区突破', tag: '提前开放', desc: '重点片区增长 ×1.85、容量 +15%，轨交先导提前开放窗口扩至 5 年。' },
    { id: 'job_balance', name: '产城融合 · 缓解潮汐', tag: '职住平衡', desc: '自动识别重点片区短板（睡城补岗位 / 园区补人口），短板侧增长权重 ×2.2。' },
    { id: 'hub_upgrade', name: '枢纽兴城 · 副中心演化', tag: '枢纽增值', desc: '全城 2 线及以上换乘枢纽周边就业岗位增长 ×2.0，地价估值额外 +15%。' },
    { id: 'renewal', name: '老城提质 · 加密接驳', tag: '接驳提质', desc: '重点成熟片区容量 +12%，公交与电车车站周边居住吸引 ×1.6。' },
  ];

  UG.PRIV_PROJECTS = {
    commuter_town: { id: 'commuter_town', name: '沿线住宅新城', tag: '拉升进城客流', costScale: 0.45, popTotal: 9500, jobsTotal: 1400, rentRateM: 0.0085, type: 'housing', desc: '24 个月持续导入沿线居住人口，稳定贡献社区物业租金。' },
    terminal_mall: { id: 'terminal_mall', name: '枢纽百货综合体', tag: '站商高收益', costScale: 0.72, popTotal: 1500, jobsTotal: 7500, rentRateM: 0.0115, type: 'jobs', desc: '适合换乘站与终点站，注入商业办公岗位并随客流放大站商收益。' },
    leisure_park: { id: 'leisure_park', name: '郊区文旅 / 奥莱', tag: '拉平潮汐', costScale: 0.55, popTotal: 2200, jobsTotal: 5200, rentRateM: 0.0098, type: 'mixed', desc: '适合外围末端站，创造反向出城吸引并带来稳定文旅物业分红。' },
  };

  UG.enabled = function (g) {
    return !!(g && !g.tutorial && !g.preview && g.city && g.econ);
  };

  function ensureZoning(g, s) {
    const N = g && g.city ? g.city.N : 0;
    if (!N) return null;
    if (!(s.zoning instanceof Uint8Array) || s.zoning.length !== N) {
      s.zoning = new Uint8Array(N);
      s.zoningVer = (s.zoningVer || 0) + 1;
    }
    return s.zoning;
  }

  UG.ensure = function (g) {
    if (!g) return null;
    if (!g.urbanGrowth || typeof g.urbanGrowth !== 'object') g.urbanGrowth = {};
    const s = g.urbanGrowth;
    if (s.nextId == null) s.nextId = 1;
    // v5 开发单元：unitMeta 只存玩家改过的字段（用途、容积率、实施方式），单元本体由线网派生、不入存档
    if (s.v == null) s.v = 5;
    if (!s.unitMeta || typeof s.unitMeta !== 'object') s.unitMeta = {};
    if (!Array.isArray(s.standalone)) s.standalone = [];     // B 类独立单元（不依附车站，格表要入档）
    if (!s.indic || typeof s.indic !== 'object') s.indic = { year: -1, quota: 0, used: 0 };
    if (!s.unitState || typeof s.unitState !== 'object') s.unitState = {};   // 单元状态（vacant/listed/building/built/stalled）
    if (s.landFund == null) s.landFund = 0;                                 // 土地基金：出让金的 70%，只能转建设资金
    // v5 规划层：五年案 / 三年案（比旧 s.plan 更重的城市级规划，两者并存但不再互相结算）
    if (!s.plans || typeof s.plans !== 'object') s.plans = { big: null, small: null, hist: [] };
    if (!Array.isArray(s.plans.hist)) s.plans.hist = [];
    if (s.plans.big === undefined) s.plans.big = null;
    // v5.1 五年大方案（多片区 + 重点片区）：惰性从旧 s.plans.big 迁移，旧档读得出来
    if (s.planV2 === undefined) s.planV2 = null;
    if (s.plans.small === undefined) s.plans.small = null;
    if (s.planVer == null) s.planVer = 1;
    if (s.zoningVer == null) s.zoningVer = 1;
    if (s.hubVer == null) s.hubVer = 1;
    if (!s.hubs || typeof s.hubs !== 'object') s.hubs = {};
    if (!Array.isArray(s.hubList)) s.hubList = [];
    if (!s.hubUpgrades || typeof s.hubUpgrades !== 'object') s.hubUpgrades = {};
    if (!s.stages || typeof s.stages !== 'object') s.stages = {};
    if (!s.stageRewards || typeof s.stageRewards !== 'object') s.stageRewards = {};
    if (!Array.isArray(s.auctions)) s.auctions = [];
    if (s.lastAuctionYm == null) s.lastAuctionYm = -999;
    if (!Array.isArray(s.projects)) s.projects = [];
    if (!Array.isArray(s.todHoldings)) s.todHoldings = [];
    if (!s.stats || typeof s.stats !== 'object') s.stats = {};
    if (s.stats.landRevenue == null) s.stats.landRevenue = s.landProfitTotal || 0;
    if (s.stats.todRentTotal == null) s.stats.todRentTotal = s.todRentTotal || 0;
    if (s.stats.hubInvestTotal == null) s.stats.hubInvestTotal = 0;
    if (s.stats.privateBidTotal == null) s.stats.privateBidTotal = 0;
    if (s.stats.earlyUnlocks == null) s.stats.earlyUnlocks = s.earlyUnlocks || 0;
    // 兼容旧字段
    if (s.plan === undefined) s.plan = null;
    if (!Array.isArray(s.planHist)) s.planHist = [];
    if (!Array.isArray(s.landBank)) s.landBank = [];
    if (!Array.isArray(s.privDev)) s.privDev = [];
    if (s.earlyUnlocks == null) s.earlyUnlocks = 0;
    if (s.landProfitTotal == null) s.landProfitTotal = 0;
    if (s.todRentTotal == null) s.todRentTotal = 0;
    if (!s.privAutoLastYm || typeof s.privAutoLastYm !== 'object') s.privAutoLastYm = {};
    ensureZoning(g, s);
    return s;
  };

  function encodeZoning(arr) {
    if (!arr || !arr.length) return [];
    const rle = [];
    let cur = arr[0], cnt = 1;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] === cur) cnt++;
      else { rle.push(cur, cnt); cur = arr[i]; cnt = 1; }
    }
    rle.push(cur, cnt);
    return rle;
  }

  function decodeZoning(rle, N) {
    const out = new Uint8Array(N);
    if (!Array.isArray(rle) || !N) return out;
    let idx = 0;
    for (let i = 0; i + 1 < rle.length && idx < N; i += 2) {
      const val = rle[i] | 0;
      const cnt = Math.max(0, rle[i + 1] | 0);
      const end = Math.min(N, idx + cnt);
      if (val) out.fill(val, idx, end);
      idx = end;
    }
    return out;
  }

  UG.serialize = function (g) {
    if (!g || !g.urbanGrowth) return undefined;
    try {
      const s = g.urbanGrowth;
      const copy = {};
      for (const k in s) {
        if (k === 'zoning' || k === 'hubs' || k === 'hubList' || k === '_stCache' || k === '_unitCache' || k === '_unitMulCache' || k === '_planMask' || k === '_regionMask') continue;
        copy[k] = s[k];
      }
      const out = JSON.parse(JSON.stringify(copy));
      if (s.zoning instanceof Uint8Array) out.zoningRle = encodeZoning(s.zoning);
      return out;
    } catch (e) {
      return undefined;
    }
  };

  UG.restore = function (g, data) {
    if (!g) return;
    if (!data || typeof data !== 'object') { g.urbanGrowth = null; return; }
    const parsed = JSON.parse(JSON.stringify(data));
    const rle = parsed.zoningRle;
    delete parsed.zoningRle;
    g.urbanGrowth = parsed;
    const s = UG.ensure(g);
    if (Array.isArray(rle) && g.city && g.city.N) {
      s.zoning = decodeZoning(rle, g.city.N);
      s.zoningVer = (s.zoningVer || 0) + 1;
    }
    const sts = g.net && g.net.stations ? g.net.stations : {};
    s.landBank = s.landBank.filter(function (p) { return p && (p.status === 'sold' || !!sts[p.stationId]); });
    s.privDev = s.privDev.filter(function (p) { return p && !!sts[p.stationId]; });
    UG.refreshHubs(g);
    UG.updateLandPrices(g);
  };

  // ---------------- 辅助：站线映射、客流、双城账户与严格非负财政 ----------------
  const netKm = function (g) {
    return (CM.Milestones && CM.Milestones.netInfo) ? CM.Milestones.netInfo(g).km : 0;
  };

  // O(E) 汇总每个非国铁车站连接的非国铁线路列表
  const buildStationLineMap = function (g) {
    const map = new Map();
    if (!g || !g.net || !g.net.lines) return map;
    const lines = g.net.lines;
    const C = g.compiled;
    if (C && C.stations && C.stationLines && C.stations.length === C.stationLines.length) {
      for (let i = 0; i < C.stations.length; i++) {
        const st = C.stations[i], set = C.stationLines[i];
        if (!st || !set || !set.size) continue;
        const arr = [];
        for (const lid of set) {
          const L = lines[lid];
          if (L && !L.rail) arr.push(lid);
        }
        if (arr.length) map.set(st.id, arr);
      }
      return map;
    }
    const segs = g.net.segments || {};
    const add = function (sid, lid) {
      let arr = map.get(sid);
      if (!arr) { arr = []; map.set(sid, arr); }
      if (arr.indexOf(lid) < 0) arr.push(lid);
    };
    for (const sgId in segs) {
      const sg = segs[sgId];
      if (!sg || !sg.line) continue;
      const L = lines[sg.line];
      if (!L || L.rail) continue;
      if (sg.a) add(sg.a, sg.line);
      if (sg.b) add(sg.b, sg.line);
    }
    return map;
  };

  const stationLineCount = function (g, stId) {
    if (!g || !g.net || !CM.Metro || !CM.Metro.stationLines) return 1;
    return Math.max(1, CM.Metro.stationLines(g.net, stId).length);
  };

  const stationPrivOwner = function (g, stId) {
    if (!g || !g.net || !CM.Metro || !CM.Metro.stationLines || !CM.Private || !CM.Private.isPrivate) return null;
    const lids = CM.Metro.stationLines(g.net, stId) || [];
    if (!lids.length) return null;
    let privId = null;
    for (let i = 0; i < lids.length; i++) {
      const L = g.net.lines[lids[i]];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : (CM.Companies ? CM.Companies.lineCo(L) : 0);
      if (!CM.Private.isPrivate(g, ow)) return null; // 有公营线共站时保持公营优先
      if (privId == null) privId = ow;
    }
    if (privId == null) return null;
    return (CM.Companies && CM.Companies.get) ? CM.Companies.get(g, privId) : null;
  };

  const stationMaxSpeed = function (g, stId) {
    if (!g || !g.net || !CM.Metro || !CM.Metro.stationLines) return 80;
    let mx = 0;
    for (const lid of CM.Metro.stationLines(g.net, stId)) {
      const L = g.net.lines[lid];
      if (!L) continue;
      const spd = (CM.Metro.lineKmh ? CM.Metro.lineKmh(L) : 0) || L.kmh || (L.sys === 'bus' ? 20 : (L.sys === 'tram' ? 40 : 80));
      if (spd > mx) mx = spd;
    }
    return mx || 80;
  };

  UG.stationFlowMap = function (g) {
    const flowMap = new Map();
    const m = g && g.model;
    if (!m) return flowMap;
    const sd = m.stDailyWk || m.stDaily;
    const sts = (m.net && m.net.C && m.net.C.stations) || (g.compiled && g.compiled.stations);
    if (sd && sd.inn && sts) {
      for (let i = 0; i < sts.length && i < sd.inn.length; i++) {
        const st = sts[i];
        if (!st || !st.id) continue;
        const fl = (sd.inn[i] || 0) + ((sd.out && sd.out[i]) || 0) + ((sd.xfer && sd.xfer[i]) || 0);
        if (fl > 0) flowMap.set(st.id, fl);
      }
    }
    const d = m.daily;
    if (d && d.ready && g.compiled && g.compiled.stations) {
      const csts = g.compiled.stations;
      for (let i = 0; i < csts.length; i++) {
        const st = csts[i];
        if (!st || !st.id) continue;
        const fl = ((d.stBoard && d.stBoard[i]) || 0) + ((d.stAlight && d.stAlight[i]) || 0);
        if (fl > (flowMap.get(st.id) || 0)) flowMap.set(st.id, fl);
      }
    }
    return flowMap;
  };

  const stationDailyFlow = function (g, stId) {
    const fm = UG.stationFlowMap(g);
    return fm.get(stId) || 0;
  };

  const cityAccountOf = function (g, x, y) {
    if (!g || !g.econ || !g.econ.cityAccounts || !CM.Guangfo) return null;
    return CM.Guangfo.cityAt(g.city, x, y);
  };

  const cityNameOf = function (g, cid) {
    if (!cid || cid === 'main') return '本市';
    if (CM.Guangfo && CM.Guangfo.names && CM.Guangfo.names[cid]) return CM.Guangfo.names[cid];
    return cid;
  };

  const cityKeysOf = function (g) {
    if (g && g.econ && g.econ.cityAccounts && CM.Guangfo && CM.Guangfo.cityKeys) {
      return CM.Guangfo.cityKeys(g);
    }
    return ['main'];
  };

  const checkNegCash = function (g, cost, cid) {
    const E = g && g.econ;
    if (!E || (E.isFree && E.isFree())) return { ok: true, cityId: cid || null };
    if (E.cityAccounts && CM.Guangfo) {
      CM.Guangfo.align(E);
      const A = E.cityAccounts;
      const targetId = cid || A.active;
      const cash = A.cash[targetId] || 0;
      const nm = cityNameOf(g, targetId);
      if (cash < -0.01 || cash - cost < -0.01) {
        return { ok: false, why: nm + '一般资金不足（禁止负财政操作，需 ' + U.fmtMoney(cost) + '，当前 ' + U.fmtMoney(cash) + '）' };
      }
      return { ok: true, cityId: targetId };
    }
    const funds = E.funds || 0;
    if (funds < -0.01 || funds - cost < -0.01) {
      return { ok: false, why: '本市一般资金不足（禁止负财政操作，需 ' + U.fmtMoney(cost) + '，当前 ' + U.fmtMoney(funds) + '）' };
    }
    return { ok: true, cityId: null };
  };

  function cellPaintable(city, c) {
    if (!city || c < 0 || c >= city.N) return { ok: false, reason: '超出城市边界' };
    const lu = city.lu ? city.lu[c] : 0;
    if (lu === 7) return { ok: false, reason: '水域不可控规' };
    if (lu === 5 || lu === 8 || lu === 9 || lu === 10) return { ok: false, reason: '山地/公园/机场/地标不可控规' };
    if (city.landFrac && city.landFrac[c] < 0.35) return { ok: false, reason: '可用陆地面积不足' };
    const rk = city.region ? city.region[c] : -1;
    if (rk >= 0 && city.regionOpen && !city.regionOpen[rk]) return { ok: false, reason: '片区尚未开放' };
    return { ok: true };
  }

  // ---------------- C1. 控规画笔 ----------------
  UG.paintZoning = function (g, cx, cy, radius, mode) {
    if (!g || !g.city) return { changed: 0, skipped: 0 };
    const s = UG.ensure(g);
    // v5 定案：项目层不再用画笔。这里只为旧存档留一个可用的控规改写入口，
    // 不再限制「只能涂单元内」——用途与容积率的执行层操作全在开发单元卡片上。
    const zArr = ensureZoning(g, s);
    if (!zArr) return { changed: 0, skipped: 0 };
    const city = g.city, W = city.W, H = city.H;
    const gx0 = Math.round(cx), gy0 = Math.round(cy);
    const r = U.clamp(radius | 0, 0, 4);
    const val = U.clamp(mode | 0, 0, 5);
    let changed = 0, skipped = 0;

    for (let dy = -r; dy <= r; dy++) {
      const ny = gy0 + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx0 + dx;
        if (nx < 0 || nx >= W) continue;
        const c = ny * W + nx;
        const chk = cellPaintable(city, c);
        if (!chk.ok) { skipped++; continue; }
        if (zArr[c] !== val) {
          zArr[c] = val;
          changed++;
        }
      }
    }
    if (changed > 0) {
      s.zoningVer = (s.zoningVer || 0) + 1;
      if (city.landPrice && city.landPriceVer > 0) {
        const prevMul = function (oldV, newV) {
          const a = (UG.ZONING_MODES[oldV] || UG.ZONING_MODES[0]).useMul;
          const b = (UG.ZONING_MODES[newV] || UG.ZONING_MODES[0]).useMul;
          return b / Math.max(0.1, a);
        };
        // 快速重算全图地价缓存版本号或逐格更新，保持 100% 一致
        UG.updateLandPrices(g);
      }
    }
    return { changed: changed, skipped: skipped };
  };

  // 一键在轨道站周边可开发空地涂抹推荐控规，方便快速开局土拍（默认跳过纯私铁车站，由私铁自主开发）
  UG.autoZoneAroundRail = function (g, opt) {
    if (!UG.enabled(g) || !g.net || !g.net.stations) return { changed: 0, auctions: 0, skippedPrivate: 0 };
    const s = UG.ensure(g);
    const zArr = ensureZoning(g, s);
    const city = g.city, W = city.W, H = city.H;
    const stLines = buildStationLineMap(g);
    const includePrivate = !!(opt && opt.includePrivate);
    let changed = 0, skippedPrivate = 0;

    for (const [sid, lids] of stLines) {
      const st = g.net.stations[sid];
      if (!st || (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st))) continue;
      if (!includePrivate && CM.Private && CM.Private.isPrivate) {
        let hasPublic = false;
        for (let i = 0; i < lids.length; i++) {
          const L = g.net.lines[lids[i]];
          if (!L) continue;
          const ow = L.owner != null ? L.owner : (CM.Companies ? CM.Companies.lineCo(L) : 0);
          if (!CM.Private.isPrivate(g, ow)) { hasPublic = true; break; }
        }
        if (!hasPublic) { skippedPrivate++; continue; }
      }
      const cx = Math.round(st.x), cy = Math.round(st.y);
      const isHub = lids.length >= 2;
      for (let dy = -4; dy <= 4; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -4; dx <= 4; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= W) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 > 18) continue;
          const c = ny * W + nx;
          if (!cellPaintable(city, c).ok) continue;
          if (zArr[c] !== 0) continue;
          if ((city.pop[c] || 0) + (city.jobs[c] || 0) > 700) continue;
          zArr[c] = d2 <= 4 ? (isHub ? 2 : 3) : (d2 <= 10 ? 3 : 1);
          changed++;
        }
      }
    }
    if (changed > 0) s.zoningVer = (s.zoningVer || 0) + 1;
    // v5：自动控规只改用地色块，不再聚合出旧版挂牌（新挂牌走开发单元）
    return { changed: changed, auctions: 0, skippedPrivate: skippedPrivate };
  };

  // ---------------- D1. 枢纽能级晋升 & 都市圈演进 ----------------
  UG.refreshHubs = function (g) {
    if (!g || !g.city || !g.net) return [];
    const s = UG.ensure(g);
    const stLines = buildStationLineMap(g);
    const isVirt = CM.Metro && CM.Metro.isVirt;
    const sysOf = CM.Metro && CM.Metro.sysOf;
    const tot = g.city.totals ? g.city.totals() : { pop: 500000 };
    const basePop = Math.max(200000, tot.pop || 500000);
    const lv2Flow = U.clamp(Math.round(basePop * 0.004), 3000, 18000);
    const lv3Flow = U.clamp(Math.round(basePop * 0.010), 10000, 50000);
    const lv4Flow = U.clamp(Math.round(basePop * 0.020), 22000, 100000);

    // O(S) 建立站流量索引（读取真实求解器输出的 stDailyWk / stDaily）
    const flowMap = UG.stationFlowMap(g);

    const nextHubs = {};
    const list = [];
    const stCache = [];

    for (const [sid, lids] of stLines) {
      const st = g.net.stations[sid];
      if (!st || (isVirt && isVirt(st))) continue;
      let hasRail = false;
      for (let i = 0; i < lids.length; i++) {
        const L = g.net.lines[lids[i]];
        if (!L) continue;
        const sys = sysOf ? sysOf(L) : (L.sys || 'metro');
        if (sys === 'metro' || sys === 'rapid' || sys === 'mono' || sys === 'monorail' || sys === 'lrt' || !L.sys) hasRail = true;
      }
      const lineN = lids.length;
      const flow = flowMap.get(sid) || 0;
      stCache.push({ id: sid, x: st.x, y: st.y, name: st.name });

      let autoLv = 1;
      if (lineN >= 2 || flow >= lv2Flow) autoLv = 2;

      const manualLv = s.hubUpgrades[sid] || 1;
      let lv = Math.max(autoLv, manualLv);
      if (lv > 4) lv = 4;

      let eligibleNext = 0;
      let nextNeed = '';
      if (lv === 2) {
        if (hasRail && lineN >= 2 && flow >= lv3Flow) eligibleNext = 3;
        else nextNeed = '需地铁/快轨 ≥2 线且日客流 ≥ ' + U.fmtPeople(lv3Flow);
      } else if (lv === 3) {
        if (hasRail && lineN >= 3 && flow >= lv4Flow) eligibleNext = 4;
        else nextNeed = '需地铁/快轨 ≥3 线且日客流 ≥ ' + U.fmtPeople(lv4Flow);
      } else if (lv === 1) {
        nextNeed = '接入 ≥2 条线路或日客流 ≥ ' + U.fmtPeople(lv2Flow) + ' 自动升 Lv.2';
      }

      const tier = UG.HUB_TIERS[lv] || UG.HUB_TIERS[1];
      const cityId = cityAccountOf(g, st.x, st.y) || 'main';
      const info = {
        id: sid,
        name: st.name,
        x: st.x,
        y: st.y,
        cityId: cityId,
        lv: lv,
        tierName: tier.name,
        radius: tier.radius,
        landMul: tier.landMul,
        capMul: tier.capMul,
        comMul: tier.comMul,
        earlyYears: tier.earlyYears,
        lineN: lineN,
        hasRail: hasRail,
        flow: Math.round(flow),
        eligibleNext: eligibleNext,
        nextNeed: nextNeed,
      };
      nextHubs[sid] = info;
      list.push(info);
    }

    // 清理已拆除车站的升级记录
    for (const sid in s.hubUpgrades) {
      if (!g.net.stations[sid]) delete s.hubUpgrades[sid];
    }

    list.sort(function (a, b) {
      const ea = a.eligibleNext ? 1 : 0, eb = b.eligibleNext ? 1 : 0;
      return (eb - ea) || (b.lv - a.lv) || (b.flow - a.flow) || (b.lineN - a.lineN);
    });
    s.hubs = nextHubs;
    s.hubList = list;
    s._majorHubs = list.filter(function (h) { return h && h.lv >= 2 && h.radius > 0; });
    s._stCache = stCache;
    s.hubVer = (s.hubVer || 0) + 1;

    // 更新都市圈多中心演进阶段（单城 / 双城分开判定）
    for (const ck of cityKeysOf(g)) {
      const sub = list.filter(function (h) { return h.cityId === ck || ck === 'main'; });
      let c2 = 0, c3 = 0, c4 = 0;
      for (const h of sub) {
        if (h.lv >= 2) c2++;
        if (h.lv >= 3) c3++;
        if (h.lv >= 4) c4++;
      }
      let stg = 0;
      if (c3 >= 2 || c4 >= 1) stg = 3;
      else if (c3 >= 1) stg = 2;
      else if (c2 >= 2) stg = 1;

      const prev = s.stages[ck] || 0;
      if (stg > prev) {
        s.stages[ck] = stg;
        const meta = UG.METRO_STAGES[stg];
        if (meta && meta.grant > 0 && !s.stageRewards[ck + ':' + stg]) {
          s.stageRewards[ck + ':' + stg] = 1;
          if (g.econ && !g.econ.isFree()) {
            g.econ.income('reward', meta.grant, ck === 'main' ? null : ck);
            g.econ.log('reward', meta.grant, 'gen', cityNameOf(g, ck) + '都市圈演进奖励：' + meta.name, { y: g.clock.y, m: g.clock.m, d: 1 });
          }
          if (g.logEvent) {
            g.logEvent({
              tag: '规划',
              title: cityNameOf(g, ck) + '跃升「' + meta.name + '」阶段',
              desc: meta.desc + (meta.grant ? (' 获都市圈演进专项补贴 ' + U.fmtMoney(meta.grant) + '。') : ''),
            });
          }
          if (g.emit) g.emit('toast', { kind: 'good', text: cityNameOf(g, ck) + '迈入「' + meta.name + '」' });
        }
      }
    }
    return list;
  };

  UG.upgradeHub = function (g, sid) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用枢纽晋升' };
    const s = UG.ensure(g);
    UG.refreshHubs(g);
    const info = s.hubs[sid];
    if (!info) return { ok: false, why: '未找到该车站或暂未接入运营线路' };
    if (!info.eligibleNext) {
      return { ok: false, why: info.nextNeed || '当前暂未达到下一级晋升门槛' };
    }
    const nextLv = info.eligibleNext;
    const tier = UG.HUB_TIERS[nextLv];
    const ci = (g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;
    const cost = Math.round(tier.upgradeCost * ci);
    const cid = info.cityId === 'main' ? null : info.cityId;
    const chk = checkNegCash(g, cost, cid);
    if (!chk.ok) return chk;
    if (g.econ && !g.econ.isFree()) {
      g.econ.payFromFunds('todCost', cost, '枢纽能级晋升（' + tier.name + '）：' + info.name, g.clock, false, chk.cityId);
    }
    s.hubUpgrades[sid] = nextLv;
    s.stats.hubInvestTotal = (s.stats.hubInvestTotal || 0) + cost;
    UG.refreshHubs(g);
    UG.updateLandPrices(g);
    if (g.logEvent) {
      g.logEvent({
        tag: '规划',
        title: '枢纽晋升 Lv.' + nextLv + ' ' + tier.name + '：' + info.name,
        desc: '出资 ' + U.fmtMoney(cost) + ' 升级站域空间与立体接驳，辐射半径扩至 ' + Math.round(tier.radius * (CFG.CELL_M || 160)) + ' m，地价系数 ×' + tier.landMul.toFixed(2) + '。',
      });
    }
    return { ok: true, lv: nextLv, cost: cost, info: s.hubs[sid] };
  };

  UG.stageInfo = function (g, cityKey) {
    const s = UG.ensure(g);
    const ck = cityKey || cityKeysOf(g)[0] || 'main';
    const lv = s.stages[ck] || 0;
    const meta = UG.METRO_STAGES[lv] || UG.METRO_STAGES[0];
    return {
      cityId: ck,
      cityName: cityNameOf(g, ck),
      stage: lv,
      meta: meta,
      nextMeta: UG.METRO_STAGES[lv + 1] || null,
    };
  };

  // 查询坐标 (x, y) 命中的最高枢纽光环
  UG.hubBonusAt = function (g, x, y) {
    const s = g && g.urbanGrowth;
    const hubs = s && (s._majorHubs || s.hubList);
    if (!Array.isArray(hubs) || !hubs.length) return { lv: 1, landMul: 1, capMul: 1, name: '' };
    let best = null;
    for (let i = 0; i < hubs.length; i++) {
      const h = hubs[i];
      if (!h || h.lv < 2 || h.radius <= 0) continue;
      const dx = x - h.x, dy = y - h.y;
      if (dx * dx + dy * dy <= h.radius * h.radius) {
        if (!best || h.lv > best.lv || (h.lv === best.lv && h.landMul > best.landMul)) best = h;
      }
    }
    return best
      ? { lv: best.lv, landMul: best.landMul, capMul: best.capMul, name: best.name }
      : { lv: 1, landMul: 1, capMul: 1, name: '' };
  };

  // ---------------- C2. 全图实时地价引擎与季度土地拍卖 ----------------
  // O(N) 刷新全城逐格地价属性 city.landPrice[c]（单位：万元/格），供地价图层、控规悬停与土拍估值统一复用
  // 分片生成器版本供月结调用（单步 <= 4ms），同步版本直接 drain
  UG.updateLandPricesGen = function* (g) {
    if (!g || !g.city) return null;
    const city = g.city, W = city.W, H = city.H, N = city.N;
    if (!(city.landPrice instanceof Float32Array) || city.landPrice.length !== N) {
      city.landPrice = new Float32Array(N);
    }
    const lp = city.landPrice;
    const s = UG.ensure(g);
    const zArr = s ? s.zoning : null;

    // 1) 局部写入枢纽光环倍数（避免 O(N × H)）
    let hubMulBuf = null;
    if (s && Array.isArray(s.hubList) && s.hubList.length) {
      hubMulBuf = new Float32Array(N);
      hubMulBuf.fill(1);
      for (let i = 0; i < s.hubList.length; i++) {
        const hb = s.hubList[i];
        if (!hb || hb.lv < 2 || hb.radius <= 0) continue;
        const r = hb.radius, r2 = r * r, m = hb.landMul || 1;
        const x0 = Math.max(0, Math.floor(hb.x - r)), x1 = Math.min(W - 1, Math.ceil(hb.x + r));
        const y0 = Math.max(0, Math.floor(hb.y - r)), y1 = Math.min(H - 1, Math.ceil(hb.y + r));
        for (let gy = y0; gy <= y1; gy++) {
          for (let gx = x0; gx <= x1; gx++) {
            const dx = gx + 0.5 - hb.x, dy = gy + 0.5 - hb.y;
            if (dx * dx + dy * dy <= r2) {
              const c = gy * W + gx;
              if (m > hubMulBuf[c]) hubMulBuf[c] = m;
            }
          }
        }
      }
    }

    // 2) 若当前模型尚未生成 cellWalk，按站点局部半径 9 格预写入最近距离（严禁 O(N × S)）
    const cellWalk = (g.model && g.model.net && g.model.net.acc && g.model.net.acc.cellWalk) ? g.model.net.acc.cellWalk : null;
    let stDistBuf = null;
    if (!cellWalk && s && Array.isArray(s._stCache) && s._stCache.length) {
      stDistBuf = new Float32Array(N);
      stDistBuf.fill(1e6);
      const cellM = CFG.CELL_M || 160;
      const rad = 9;
      for (let i = 0; i < s._stCache.length; i++) {
        const st = s._stCache[i];
        const x0 = Math.max(0, Math.floor(st.x - rad)), x1 = Math.min(W - 1, Math.ceil(st.x + rad));
        const y0 = Math.max(0, Math.floor(st.y - rad)), y1 = Math.min(H - 1, Math.ceil(st.y + rad));
        for (let gy = y0; gy <= y1; gy++) {
          for (let gx = x0; gx <= x1; gx++) {
            const dM = Math.hypot(st.x - (gx + 0.5), st.y - (gy + 0.5)) * cellM;
            const c = gy * W + gx;
            if (dM < stDistBuf[c]) stDistBuf[c] = dM;
          }
        }
      }
    }

    const ci = (g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;
    const macro = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;
    const baseConst = 420 * ci * macro;
    const luTab = [0.72, 1.00, 1.25, 0.82, 1.10, 0, 0.90, 0, 0, 0, 0];
    const modeTab = [1.00, 1.00, 1.48, 1.24, 0.85, 0.85];
    const luArr = city.lu, popArr = city.pop, jobArr = city.jobs, lfArr = city.landFrac, regArr = city.region, regOpen = city.regionOpen;

    let min = Infinity, max = 0, sum = 0, cnt = 0;
    const BINS = 64;
    const hist = new Int32Array(BINS);
    let sliceT = (typeof performance !== 'undefined' ? performance.now() : 0);

    for (let gy = 0, c = 0; gy < H; gy++) {
      if (gy > 0 && (gy & 15) === 0 && typeof performance !== 'undefined' && performance.now() - sliceT >= 4) {
        yield;
        sliceT = performance.now();
      }
      for (let gx = 0; gx < W; gx++, c++) {
        const lu = luArr[c];
        if (lu === 5 || lu === 7 || lu === 8 || lu === 9 || lu === 10 || (lfArr && lfArr[c] < 0.35)) {
          lp[c] = 0;
          continue;
        }
        const densBonus = 1 + Math.min(0.80, ((popArr[c] || 0) + (jobArr[c] || 0)) / 2200);
        const luF = luTab[lu] || 0.90;
        let envBonus = 1;
        if ((gx > 0 && (luArr[c - 1] === 5 || luArr[c - 1] === 7)) ||
            (gx + 1 < W && (luArr[c + 1] === 5 || luArr[c + 1] === 7)) ||
            (gy > 0 && (luArr[c - W] === 5 || luArr[c - W] === 7)) ||
            (gy + 1 < H && (luArr[c + W] === 5 || luArr[c + W] === 7))) {
          envBonus = 1.10;
        }
        const walk = cellWalk ? cellWalk[c] : (stDistBuf ? stDistBuf[c] : Infinity);
        const railMul = walk <= 500 ? 1.95 : (walk <= 950 ? 1.38 : (walk <= 1350 ? 1.05 : 0.42));
        const hubMul = hubMulBuf ? hubMulBuf[c] : 1;
        const m = zArr ? (zArr[c] | 0) : 0;
        const useMul = modeTab[m] || 1.0;
        const rk = regArr ? regArr[c] : -1;
        const openF = (rk >= 0 && regOpen && !regOpen[rk]) ? 0.35 : 1.0;

        const v = Math.max(80, Math.round(baseConst * densBonus * luF * envBonus * railMul * hubMul * useMul * openF));
        lp[c] = v;
        if (openF >= 1) {
          if (v < min) min = v;
          if (v > max) max = v;
          sum += v; cnt++;
          const bi = Math.min(BINS - 1, (v / 100) | 0);
          hist[bi]++;
        }
      }
    }

    let p50 = 0, p95 = 0;
    if (cnt > 0) {
      let acc = 0;
      const t50 = cnt * 0.5, t95 = cnt * 0.95;
      for (let b = 0; b < BINS; b++) {
        acc += hist[b];
        if (!p50 && acc >= t50) p50 = (b + 1) * 100;
        if (!p95 && acc >= t95) { p95 = (b + 1) * 100; break; }
      }
    }
    const stats = {
      min: cnt ? min : 0,
      max: cnt ? max : 0,
      avg: cnt ? Math.round(sum / cnt) : 0,
      p50: p50 || (cnt ? Math.round(sum / cnt) : 0),
      p95: p95 || max,
    };
    city.landPriceStats = stats;
    city.landPriceVer = (city.landPriceVer || 0) + 1;
    return stats;
  };
  UG.updateLandPrices = function (g) {
    const it = UG.updateLandPricesGen(g);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };

  UG.cellLandPrice = function (g, gx, gy) {
    if (!g || !g.city) return { valid: false, price: 0, mode: 0 };
    const city = g.city, x = gx | 0, y = gy | 0;
    if (x < 0 || y < 0 || x >= city.W || y >= city.H) return { valid: false, reason: '超出边界', price: 0, mode: 0 };
    if (!city.landPriceVer || !(city.landPrice instanceof Float32Array)) UG.updateLandPrices(g);
    const c = y * city.W + x;
    const s = UG.ensure(g);
    const mode = s.zoning ? (s.zoning[c] | 0) : 0;
    const chk = cellPaintable(city, c);
    const rk = city.region ? city.region[c] : -1;
    const locked = rk >= 0 && city.regionOpen && !city.regionOpen[rk];

    let walk = (g.model && g.model.net && g.model.net.acc && g.model.net.acc.cellWalk) ? g.model.net.acc.cellWalk[c] : Infinity;
    if (!isFinite(walk) && s._stCache && s._stCache.length) {
      let minD = Infinity;
      const cx = x + 0.5, cy = y + 0.5;
      for (let i = 0; i < s._stCache.length; i++) {
        const st = s._stCache[i];
        const d = Math.hypot(st.x - cx, st.y - cy);
        if (d < minD) minD = d;
      }
      if (isFinite(minD)) walk = minD * (CFG.CELL_M || 160);
    }
    const railMul = walk <= 500 ? 1.95 : (walk <= 950 ? 1.38 : (walk <= 1350 ? 1.05 : 0.42));
    const hub = UG.hubBonusAt(g, x + 0.5, y + 0.5);
    const useMeta = UG.ZONING_MODES[mode] || UG.ZONING_MODES[0];
    const price = chk.ok ? Math.round(city.landPrice[c] || 0) : 0;

    return {
      valid: chk.ok,
      locked: locked,
      reason: chk.reason || '',
      c: c,
      mode: mode,
      modeName: useMeta.name,
      price: price,
      railMul: railMul,
      hubMul: hub.landMul,
      hubLv: hub.lv,
      hubName: hub.name,
      useMul: useMeta.useMul,
      walkM: isFinite(walk) ? Math.round(walk) : null,
    };
  };

  function collectOccupiedCells(s) {
    const occ = new Set();
    for (const a of s.auctions) for (const c of a.cells) occ.add(c);
    for (const p of s.projects) if (p.monthsLeft > 0) for (const c of p.cells) occ.add(c);
    for (const t of s.todHoldings) for (const c of t.cells) occ.add(c);
    return occ;
  }

  function findPrivateBidder(g, cx, cy, basePrice) {
    const orgs = (CM.Private && CM.Private.orgs) ? CM.Private.orgs(g) : [];
    if (!orgs.length || !g.net || !g.net.stations) return null;

    const pol = UG.macroPolicyOf(g);
    const privPolicy = !!(pol && pol.id === 'private');
    const maxR = privPolicy ? 11.0 : 6.5;

    // 找出距离地块质心 maxR 格内运营中且非财务危机的私铁公司
    const activeOrgMap = new Map();
    for (const o of orgs) {
      if (!o.fin || o.fin.distress) continue;
      const cash = (o.fin.cash || 0) + (o.fin.rnpCredit || 0);
      if (cash >= basePrice * 1.15) activeOrgMap.set(o.id, o);
    }
    if (!activeOrgMap.size) return null;

    let bestOrg = null, bestDist = Infinity, bestSt = null;
    const isVirt = CM.Metro && CM.Metro.isVirt;
    const lineOrg = new Map();
    for (const lid in g.net.lines) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : (CM.Companies ? CM.Companies.lineCo(L) : 0);
      const org = activeOrgMap.get(ow);
      if (org) lineOrg.set(lid, org);
    }
    if (!lineOrg.size) return null;
    const seenSt = new Set();
    const maxR2 = maxR * maxR;
    for (const sgId in g.net.segments) {
      const sg = g.net.segments[sgId];
      if (!sg) continue;
      const org = lineOrg.get(sg.line);
      if (!org) continue;
      for (let e = 0; e < 2; e++) {
        const sid = e === 0 ? sg.a : sg.b;
        const sk = org.id + ':' + sid;
        if (seenSt.has(sk)) continue;
        seenSt.add(sk);
        const st = g.net.stations[sid];
        if (!st || (isVirt && isVirt(st))) continue;
        const dx = st.x - cx, dy = st.y - cy, d2 = dx * dx + dy * dy;
        if (d2 > maxR2) continue;
        const d = Math.sqrt(d2);
        if (!bestOrg || org.fin.cash > bestOrg.fin.cash || (org.fin.cash === bestOrg.fin.cash && d < bestDist)) {
          bestOrg = org;
          bestDist = d;
          bestSt = st;
        }
      }
    }
    if (!bestOrg) return null;
    const basePrem = 12 + (privPolicy ? 10 : 0);
    const maxPrem = privPolicy ? 35 : 25;
    const cashRoom = (bestOrg.fin.cash || 0) - basePrice;
    const premiumPct = Math.min(maxPrem, Math.max(basePrem, Math.round(basePrem + Math.min(13, Math.max(0, cashRoom) / Math.max(1, basePrice) * 6))));
    const finalPrice = Math.round(basePrice * (1 + premiumPct / 100));
    if (((bestOrg.fin.cash || 0) + (bestOrg.fin.rnpCredit || 0)) < finalPrice) return null;
    return {
      bidderType: 'private',
      bidderOrgId: bestOrg.id,
      bidderName: bestOrg.name,
      bidderColor: bestOrg.color || '#d97706',
      nearStationName: bestSt ? bestSt.name : '',
      premiumPct: premiumPct,
      finalPrice: finalPrice,
    };
  }
  UG.previewUnitBidder = function (g, u, askOpt) {
    if (!u) return null;
    return findPrivateBidder(g, u.x, u.y, askOpt || UG.unitPrice(g, u));
  };

  // 季度聚合挂牌：每 3 个月（或手动刷新）将已控规的居住/商业/混合用地聚合成 2~4 宗热门地块
  UG.refreshAuctions = function (g, force) {
    if (!UG.enabled(g) || !g.city) return { added: 0 };
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (!force && ym - (s.lastAuctionYm || -999) < UG.AUCTION_PERIOD) {
      return { added: 0 };
    }
    s.lastAuctionYm = ym;
    // 过期清理：超过 2 季未处理的自动下架以便腾出新控规地块
    s.auctions = s.auctions.filter(function (a) { return ym - a.listedYm < 6; });
    if (s.auctions.length >= 4) return { added: 0 };

    const city = g.city, W = city.W, H = city.H;
    const zArr = ensureZoning(g, s);
    const occ = collectOccupiedCells(s);
    const buckets = new Map();

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const c = y * W + x;
        const m = zArr[c];
        if (m !== 1 && m !== 2 && m !== 3 && m !== 5) continue;
        if (occ.has(c)) continue;
        if (!cellPaintable(city, c).ok) continue;
        // 按 6×6 网格聚合成宗地
        const bx = (x / 6) | 0, by = (y / 6) | 0;
        const key = bx + ':' + by;
        let b = buckets.get(key);
        if (!b) { b = { cells: [], counts: [0, 0, 0, 0, 0, 0], sumX: 0, sumY: 0, sumPrice: 0, maxHubLv: 1, maxHubName: '', railSum: 0 }; buckets.set(key, b); }
        const info = UG.cellLandPrice(g, x, y);
        b.cells.push(c);
        b.counts[m]++;
        b.sumX += x + 0.5;
        b.sumY += y + 0.5;
        b.sumPrice += info.price;
        b.railSum += info.railMul;
        if (info.hubLv > b.maxHubLv) { b.maxHubLv = info.hubLv; b.maxHubName = info.hubName; }
      }
    }

    const candidates = [];
    for (const [, b] of buckets) {
      if (b.cells.length < 3) continue;
      // 最多每宗取 30 格
      const cells = b.cells.slice(0, 30);
      const n = cells.length;
      const cx = b.sumX / b.cells.length, cy = b.sumY / b.cells.length;
      let domMode = 3;
      if (b.counts[2] >= b.counts[1] && b.counts[2] >= b.counts[3] && b.counts[2] >= b.counts[5]) domMode = 2;
      else if (b.counts[5] >= b.counts[1] && b.counts[5] >= b.counts[3]) domMode = 5;
      else if (b.counts[1] >= b.counts[2] && b.counts[1] >= b.counts[3] && b.counts[1] >= b.counts[5]) domMode = 1;
      const avgPrice = b.sumPrice / b.cells.length;
      const basePrice = Math.max(800, Math.round(avgPrice * n));
      const cMid = Math.round(cy) * W + Math.round(cx);
      const rk = city.region && cMid >= 0 && cMid < city.N ? city.region[cMid] : -1;
      const regName = (rk >= 0 && city.regions[rk]) ? city.regions[rk].name : '中心城区';
      const modeName = UG.ZONING_MODES[domMode].name;
      const cityId = cityAccountOf(g, cx, cy);
      candidates.push({
        cells: cells,
        cx: cx,
        cy: cy,
        domMode: domMode,
        modeName: modeName,
        regName: regName,
        cityId: cityId,
        basePrice: basePrice,
        avgRailMul: b.railSum / b.cells.length,
        hubLv: b.maxHubLv,
        hubName: b.maxHubName,
      });
    }

    candidates.sort(function (a, b) { return b.basePrice - a.basePrice; });
    const lpPol = (CM.Fiscal && CM.Fiscal.landPolicyMul) ? CM.Fiscal.landPolicyMul(g) : { priceMul: 1, supplyMul: 1 };
    const mf = (CM.Fiscal && CM.Fiscal.macroFactors) ? CM.Fiscal.macroFactors(g) : { landMul: 1 };
    const targetCap = Math.max(2, Math.min(6, Math.round(4 * (lpPol.supplyMul || 1))));
    const need = Math.max(0, targetCap - s.auctions.length);
    let added = 0, coldCount = 0;
    for (let i = 0; i < candidates.length && added < need; i++) {
      const cd = candidates[i];
      const aud = (CM.Fiscal && CM.Fiscal.audit) ? CM.Fiscal.audit(g, cd.cityId || 'main') : null;
      const creditK = aud ? (aud.level === 'red' ? 0.86 : (aud.level === 'orange' ? 0.93 : (aud.level === 'ok' ? 1.04 : 1.0))) : 1.0;
      const mktMul = U.clamp((mf.landMul || 1) * (lpPol.priceMul || 1) * creditK, 0.78, 1.35);
      const priv = findPrivateBidder(g, cd.cx, cd.cy, cd.basePrice);
      const mktPremPct = Math.round((mktMul - 1) * 100);
      const isCold = !priv && mktPremPct < -4;
      if (isCold) coldCount++;
      const finalPrem = priv ? priv.premiumPct : mktPremPct;
      const finalPrice = priv ? Math.round(priv.finalPrice * U.clamp(lpPol.priceMul || 1, 0.92, 1.12)) : Math.max(100, Math.round(cd.basePrice * mktMul));
      const id = 'au' + (s.nextId++);
      const item = {
        id: id,
        name: cd.regName + '·' + cd.modeName + '宗地 #' + id.slice(2),
        cells: cd.cells,
        cellCount: cd.cells.length,
        cx: cd.cx,
        cy: cd.cy,
        domMode: cd.domMode,
        modeName: cd.modeName,
        regName: cd.regName,
        cityId: cd.cityId,
        listedYm: ym,
        basePrice: cd.basePrice,
        avgRailMul: Math.round(cd.avgRailMul * 100) / 100,
        hubLv: cd.hubLv,
        hubName: cd.hubName,
        bidderType: priv ? 'private' : 'market',
        bidderOrgId: priv ? priv.bidderOrgId : 0,
        bidderName: priv ? priv.bidderName : (isCold ? '冷拍折价承接' : '社会开发商联合体'),
        bidderColor: priv ? priv.bidderColor : (isCold ? '#64748b' : '#3b82f6'),
        premiumPct: finalPrem,
        finalPrice: finalPrice,
        coldMarket: isCold,
      };
      s.auctions.push(item);
      added++;
    }
    if (coldCount > 0 && g.logEvent && ym - (s._coldWarnYm || -999) >= 6) {
      s._coldWarnYm = ym;
      g.logEvent({ tag: '土地', title: '土拍市场转冷（' + coldCount + ' 宗折价挂牌）', desc: '受宏观周期或城市信用评级影响，社会开发商出价趋紧；可适当控量保价或先通过 REITs/减债修复信用。' });
    }
    return { added: added, cold: coldCount };
  };

  function calcInjectionTotals(domMode, cellCount, hubLv) {
    const scale = Math.max(1, cellCount) * (1 + Math.max(0, hubLv - 1) * 0.28);
    if (domMode === 1) return { popTotal: Math.round(scale * 920), jobsTotal: Math.round(scale * 160), type: 'housing' };
    if (domMode === 2) return { popTotal: Math.round(scale * 180), jobsTotal: Math.round(scale * 980), type: 'jobs' };
    if (domMode === 5) return { popTotal: Math.round(scale * 70), jobsTotal: Math.round(scale * 1180), type: 'industrial' };
    return { popTotal: Math.round(scale * 560), jobsTotal: Math.round(scale * 560), type: 'mixed' };
  }

  // 动作 1：落槌出让（私铁竞得则真扣私铁现金并入账城市，同时开启 18 个月注入与私铁物业月租）
  UG.acceptAuction = function (g, auctionId) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用土地拍卖' };
    const s = UG.ensure(g);
    const idx = s.auctions.findIndex(function (a) { return a.id === auctionId; });
    if (idx < 0) return { ok: false, why: '拍卖宗地不存在或已成交' };
    const a = s.auctions[idx];
    const ym = typeof g.ym === 'function' ? g.ym() : 0;

    let isPriv = a.bidderType === 'private' && a.bidderOrgId;
    let org = isPriv && CM.Companies && CM.Companies.get ? CM.Companies.get(g, a.bidderOrgId) : null;
    if (isPriv && (!org || !org.fin || org.fin.cash < a.finalPrice)) {
      // 私铁资金不足时自动回落至市场底价成交，不卡死玩家
      isPriv = false;
      org = null;
    }
    const price = isPriv ? a.finalPrice : a.basePrice;
    if (isPriv && org) {
      org.fin.cash -= price;
      org.fin.devSpent = (org.fin.devSpent || 0) + price;
      s.stats.privateBidTotal = (s.stats.privateBidTotal || 0) + price;
      if (CM.Private && CM.Private.note) {
        CM.Private.note(g, org, ym, '竞得「' + a.name + '」（' + a.cellCount + ' 格），斥资 ' + U.fmtMoney(price) + ' 开展沿线开发。');
      }
    }
    if (g.econ && !g.econ.isFree()) {
      g.econ.income('commerce', price, a.cityId);
      g.econ.log('commerce', price, 'gen', (isPriv ? (org.name + '竞拍') : '土拍出让') + '：' + a.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d });
    }
    s.stats.landRevenue = (s.stats.landRevenue || 0) + price;
    s.landProfitTotal = (s.landProfitTotal || 0) + price;

    const inj = calcInjectionTotals(a.domMode, a.cellCount, a.hubLv);
    const proj = {
      id: 'pj' + (s.nextId++),
      name: a.name,
      cells: a.cells.slice(),
      cellCount: a.cellCount,
      cx: a.cx,
      cy: a.cy,
      domMode: a.domMode,
      type: inj.type,
      cityId: a.cityId,
      ownerType: isPriv ? 'private' : 'market',
      orgId: isPriv ? org.id : 0,
      orgName: isPriv ? org.name : '市场开发商',
      price: price,
      startYm: ym,
      monthsLeft: UG.DEV_MONTHS,
      popPerM: Math.round(inj.popTotal / UG.DEV_MONTHS),
      jobsPerM: Math.round(inj.jobsTotal / UG.DEV_MONTHS),
      baseRentM: isPriv ? Math.max(40, Math.round(price * 0.0085)) : 0,
      rentTotal: 0,
      lastRent: 0,
    };
    s.projects.push(proj);
    s.auctions.splice(idx, 1);

    if (g.logEvent) {
      g.logEvent({
        tag: '规划',
        title: (isPriv ? org.name + '竞得地块：' : '土拍出让成交：') + a.name,
        desc: '成交价 ' + U.fmtMoney(price) + (isPriv ? ('（溢价 +' + a.premiumPct + '%）') : '') + ' 入账财政，未来 ' + UG.DEV_MONTHS + ' 个月将分期导入约 ' + U.fmtPeople(inj.popTotal) + ' 人口与 ' + U.fmtPeople(inj.jobsTotal) + ' 岗位。',
      });
    }
    return { ok: true, price: price, isPrivate: isPriv, project: proj };
  };

  // 动作 2：转政府自持 TOD（严格非负财政检查）
  UG.convertAuctionToTod = function (g, auctionId) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用 TOD 自持' };
    const s = UG.ensure(g);
    const idx = s.auctions.findIndex(function (a) { return a.id === auctionId; });
    if (idx < 0) return { ok: false, why: '拍卖宗地不存在' };
    const a = s.auctions[idx];
    const cost = Math.max(400, Math.round(a.basePrice * 0.35));
    const chk = checkNegCash(g, cost, a.cityId);
    if (!chk.ok) return chk;
    if (g.econ && !g.econ.isFree()) {
      g.econ.payFromFunds('todCost', cost, '政府自持 TOD 开发：' + a.name, g.clock, false, chk.cityId);
    }
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const inj = calcInjectionTotals(3, a.cellCount, Math.max(2, a.hubLv));
    const tod = {
      id: 'td' + (s.nextId++),
      name: a.name + '（自持 TOD）',
      cells: a.cells.slice(),
      cellCount: a.cellCount,
      cx: a.cx,
      cy: a.cy,
      cityId: chk.cityId,
      cost: cost,
      basePrice: a.basePrice,
      hubLv: a.hubLv,
      startYm: ym,
      monthsLeft: UG.DEV_MONTHS,
      popPerM: Math.round(inj.popTotal * 0.85 / UG.DEV_MONTHS),
      jobsPerM: Math.round(inj.jobsTotal * 1.15 / UG.DEV_MONTHS),
      baseRentM: Math.max(30, Math.round(a.basePrice * 0.011)),
      rentTotal: 0,
      lastRent: 0,
    };
    s.todHoldings.push(tod);
    s.auctions.splice(idx, 1);
    if (g.logEvent) {
      g.logEvent({
        tag: '规划',
        title: '转为政府自持 TOD：' + a.name,
        desc: '政府投入 ' + U.fmtMoney(cost) + ' 自主开发，分 ' + UG.DEV_MONTHS + ' 个月注入高密度产城人流并持续收获商业租金。',
      });
    }
    return { ok: true, cost: cost, tod: tod };
  };

  // 动作 3：流拍捂地（把该宗单元格全转为 4 捂地留白）
  UG.holdAuction = function (g, auctionId) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用' };
    const s = UG.ensure(g);
    const idx = s.auctions.findIndex(function (a) { return a.id === auctionId; });
    if (idx < 0) return { ok: false, why: '拍卖宗地不存在' };
    const a = s.auctions[idx];
    const zArr = ensureZoning(g, s);
    if (zArr) {
      for (const c of a.cells) if (c >= 0 && c < zArr.length) zArr[c] = 4;
      s.zoningVer = (s.zoningVer || 0) + 1;
    }
    s.auctions.splice(idx, 1);
    return { ok: true };
  };

  UG.acceptAllAuctions = function (g) {
    const s = UG.ensure(g);
    const ids = s.auctions.map(function (a) { return a.id; });
    let count = 0, total = 0;
    for (const id of ids) {
      const r = UG.acceptAuction(g, id);
      if (r.ok) { count++; total += r.price; }
    }
    return { ok: count > 0, count: count, total: total };
  };

  // ---------------- 兼容旧接口：片区统计、五年规划、旧土地收储 ----------------
  UG.regionStats = function (g) {
    const city = g && g.city;
    if (!city || !city.regions) return [];
    const R = city.regions.length;
    const pop = new Float64Array(R), jobs = new Float64Array(R), cells = new Int32Array(R), zoned = new Int32Array(R);
    const s = UG.ensure(g);
    const zArr = s && s.zoning;
    for (let c = 0; c < city.N; c++) {
      const k = city.region[c];
      if (k < 0 || k >= R) continue;
      pop[k] += city.pop[c] || 0;
      jobs[k] += city.jobs[c] || 0;
      if (city.landFrac[c] >= 0.5) cells[k]++;
      if (zArr && zArr[c] > 0) zoned[k]++;
    }
    const sts = Object.values((g.net && g.net.stations) || {}).filter(function (st) {
      if (!st) return false;
      if (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st)) return false;
      const lines = CM.Metro && CM.Metro.stationLines ? CM.Metro.stationLines(g.net, st.id) : [];
      return lines.some(function (lid) { return g.net.lines[lid] && !g.net.lines[lid].rail; });
    });

    const out = [];
    for (let k = 0; k < R; k++) {
      const rg = city.regions[k];
      if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.passOnly || rg.scenic) continue;
      const p = Math.round(pop[k]), j = Math.round(jobs[k]);
      const ratio = j > 100 ? (p / j) : (p > 500 ? 9.9 : 1.0);
      let balanceTag = '职住均衡';
      if (p + j >= 5000) {
        if (ratio >= 1.9) balanceTag = '纯睡城（缺岗位）';
        else if (ratio <= 0.52) balanceTag = '就业过密核（缺居住）';
      }
      let nearestSt = null, nearestDist = Infinity, hitFast = false;
      if (!city.regionOpen[k] && typeof rg.open === 'number' && sts.length) {
        for (let c = 0; c < city.N; c++) {
          if (city.region[c] !== k || city.landFrac[c] < 0.5) continue;
          const gx = (c % city.W) + 0.5, gy = ((c / city.W) | 0) + 0.5;
          for (const st of sts) {
            const d = Math.hypot(st.x - gx, st.y - gy);
            if (d < nearestDist) {
              nearestDist = d;
              nearestSt = st;
              hitFast = stationMaxSpeed(g, st.id) >= 100;
            }
          }
        }
      }
      out.push({
        idx: k,
        id: rg.id,
        name: rg.name,
        open: !!city.regionOpen[k],
        openYear: rg.open,
        pop: p,
        jobs: j,
        cells: cells[k],
        zonedCells: zoned[k],
        ratio: ratio,
        balanceTag: balanceTag,
        nearestSt: nearestSt,
        nearestDist: nearestDist,
        hitFast: hitFast,
      });
    }
    return out;
  };

  UG.startPlan = function (g, strategyId, focusIds) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用五年规划' };
    const s = UG.ensure(g);
    const strat = UG.STRATEGIES.find(function (x) { return x.id === strategyId; }) || UG.STRATEGIES[0];
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (s.plan && ym < s.plan.endYm) {
      return { ok: false, why: '当前五年规划尚余 ' + (s.plan.endYm - ym) + ' 个月' };
    }
    const fIds = Array.isArray(focusIds) ? focusIds.slice(0, 2) : [];
    const tot = g.city.totals();
    s.plan = {
      id: s.nextId++,
      strategy: strat.id,
      name: strat.name,
      focusIds: fIds,
      startYm: ym,
      endYm: ym + UG.PLAN_MONTHS,
      startYear: g.clock.y,
      basePop: Math.round(tot.pop),
      baseJobs: Math.round(tot.jobs),
      baseKm: Math.round(netKm(g) * 10) / 10,
    };
    return { ok: true, plan: s.plan };
  };

  // O(E + S + N) 轨交先导提前造城（受 Lv.2 / Lv.3 / Lv.4 枢纽能级加成提前 3~6 年）
  UG.checkRailUnlock = function (g) {
    if (!UG.enabled(g) || !g.net || !g.net.stations || !g.city) return false;
    const s = UG.ensure(g);
    const city = g.city;
    const plan = s.plan;
    const focusSet = new Set((plan && plan.focusIds) || []);
    const y = g.clock.y, m = g.clock.m;
    const yr = y + (m - 1) / 12;
    const baseWin = (plan && plan.strategy === 'tod_expand') ? 5 : 3;
    const maxHubWin = Math.max(baseWin, 6);

    const cand = new Set();
    const regWin = new Map();
    for (let k = 0; k < city.regions.length; k++) {
      const rg = city.regions[k];
      if (city.regionOpen[k] || !rg || typeof rg.open !== 'number' || rg.foreign || rg.mapBackground || rg.empty || rg.passOnly) continue;
      if (rg.id === 'airport' && CM.DATA && CM.DATA.airport && CM.DATA.airport.closeYear < 9999 && yr < CM.DATA.airport.closeYear + 7 / 12) continue;
      const fExtra = focusSet.has(rg.id) ? 1 : 0;
      if (y >= rg.open - (maxHubWin + fExtra)) {
        cand.add(k);
        regWin.set(k, baseWin + fExtra);
      }
    }
    if (!cand.size) return false;

    const stLines = buildStationLineMap(g);
    if (!stLines.size) return false;
    const hitBy = new Map();
    const isVirt = CM.Metro && CM.Metro.isVirt;
    const lineKmh = CM.Metro && CM.Metro.lineKmh;

    for (const [sid, lids] of stLines) {
      if (!cand.size) break;
      const st = g.net.stations[sid];
      if (!st || (isVirt && isVirt(st))) continue;
      let mx = 0;
      for (let i = 0; i < lids.length; i++) {
        const L = g.net.lines[lids[i]];
        if (!L) continue;
        const spd = (lineKmh ? lineKmh(L) : 0) || L.kmh || (L.sys === 'bus' ? 35 : (L.sys === 'tram' ? 50 : 80));
        if (spd > mx) mx = spd;
      }
      const hubInfo = s.hubs ? s.hubs[sid] : null;
      const polExp = UG.macroPolicyOf(g);
      const expandEarly = (polExp && polExp.id === 'expand') ? 2 : 0;
      const hubEarly = (hubInfo ? (hubInfo.earlyYears || 0) : 0) + expandEarly;
      const reach = Math.max((mx || 80) >= 100 ? 5.0 : 4.0, hubInfo ? (hubInfo.radius || 0) : 0);
      const r2 = reach * reach;
      const x0 = Math.max(0, Math.floor(st.x - reach)), x1 = Math.min(city.W - 1, Math.ceil(st.x + reach));
      const y0 = Math.max(0, Math.floor(st.y - reach)), y1 = Math.min(city.H - 1, Math.ceil(st.y + reach));
      for (let gy = y0; gy <= y1 && cand.size; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const c = gy * city.W + gx;
          const rk = city.region[c];
          if (!cand.has(rk) || city.landFrac[c] < 0.5) continue;
          const rg = city.regions[rk];
          const win = Math.max(regWin.get(rk) || baseWin, hubEarly + (focusSet.has(rg.id) ? 1 : 0));
          if (y < rg.open - win) continue;
          const dx = gx + 0.5 - st.x, dy = gy + 0.5 - st.y;
          if (dx * dx + dy * dy <= r2) {
            hitBy.set(rk, st);
            cand.delete(rk);
            if (!cand.size) break;
          }
        }
      }
    }

    if (!hitBy.size) return false;
    let any = false;
    for (let k = 0; k < city.regions.length; k++) {
      const touchedBy = hitBy.get(k);
      if (!touchedBy) continue;
      const rg = city.regions[k];
      if (city.openRegion(k, y, m)) {
        any = true;
        s.earlyUnlocks = (s.earlyUnlocks || 0) + 1;
        s.stats.earlyUnlocks = (s.stats.earlyUnlocks || 0) + 1;
        const ahead = Math.max(1, rg.open - y);
        if (g.logEvent) g.logEvent({
          tag: '规划',
          title: '轨交先导造城：' + rg.name + ' 提前开放',
          desc: '依托「' + touchedBy.name + '」站辐射，' + rg.name + ' 较原定（' + rg.open + ' 年）提前 ' + ahead + ' 年开放。',
        });
        if (g.emit) g.emit('toast', { kind: 'good', text: '轨交先导造城：「' + rg.name + '」提前 ' + ahead + ' 年开放' });
      }
    }
    return any;
  };

  // 生成供 city.growMonth 使用的控规网格 + 枢纽容积加成 + 拍卖/TOD 注入上下文
  UG.monthGrowthCtx = function (g) {
    if (!UG.enabled(g)) return null;
    const s = UG.ensure(g);
    const city = g.city, R = city.regions.length;
    const mulPop = new Float32Array(R), mulJobs = new Float32Array(R), capMul = new Float32Array(R);
    mulPop.fill(1); mulJobs.fill(1); capMul.fill(1);

    // 都市圈演进阶段整体成长加成
    const stg = UG.stageInfo(g);
    const stgMul = stg && stg.meta ? stg.meta.growthMul : 1.0;
    if (stgMul !== 1) {
      for (let k = 0; k < R; k++) { mulPop[k] = stgMul; mulJobs[k] = stgMul; }
    }

    const plan = s.plan;
    let hubCells = null, feederCells = null;
    if (plan) {
      const focusSet = new Set(plan.focusIds || []);
      if (plan.strategy === 'tod_expand') {
        for (let k = 0; k < R; k++) if (focusSet.has(city.regions[k].id)) { mulPop[k] *= 1.85; mulJobs[k] *= 1.85; capMul[k] *= 1.15; }
      } else if (plan.strategy === 'job_balance') {
        for (const st of UG.regionStats(g)) {
          if (!focusSet.size || focusSet.has(st.id)) {
            const boost = focusSet.has(st.id) ? 2.2 : 1.45;
            if (st.ratio >= 1.8) mulJobs[st.idx] *= boost;
            else if (st.ratio <= 0.55) mulPop[st.idx] *= boost;
          }
        }
      } else if (plan.strategy === 'hub_upgrade') {
        hubCells = new Set();
        for (const h of s.hubList || []) {
          if (h.lv < 2) continue;
          const cx = Math.round(h.x), cy = Math.round(h.y);
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const nx = cx + dx, ny = cy + dy;
            if (nx >= 0 && ny >= 0 && nx < city.W && ny < city.H) hubCells.add(ny * city.W + nx);
          }
        }
        for (let k = 0; k < R; k++) if (focusSet.has(city.regions[k].id)) mulJobs[k] *= 1.55;
      } else if (plan.strategy === 'renewal') {
        feederCells = new Set();
        const stLines = buildStationLineMap(g);
        for (const [sid, lids] of stLines) {
          const st = g.net.stations[sid];
          if (!st) continue;
          const hasFeeder = lids.some(function (lid) {
            const L = g.net.lines[lid];
            const sys = L && CM.Metro.sysOf ? CM.Metro.sysOf(L) : 'metro';
            return sys === 'bus' || sys === 'tram';
          });
          if (!hasFeeder) continue;
          const cx = Math.round(st.x), cy = Math.round(st.y);
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dy * dy > 5) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx >= 0 && ny >= 0 && nx < city.W && ny < city.H) feederCells.add(ny * city.W + nx);
          }
        }
        for (let k = 0; k < R; k++) if (focusSet.has(city.regions[k].id)) capMul[k] *= 1.12;
      }
    }

    // 枢纽 Lv.3 / Lv.4 容积加成图（仅写入受高能级枢纽覆盖的格）
    let hubCapMap = null;
    for (const h of s.hubList || []) {
      if (h.lv < 3 || h.capMul <= 1) continue;
      if (!hubCapMap) hubCapMap = new Map();
      const r = h.radius, r2 = r * r;
      const x0 = Math.max(0, Math.floor(h.x - r)), x1 = Math.min(city.W - 1, Math.ceil(h.x + r));
      const y0 = Math.max(0, Math.floor(h.y - r)), y1 = Math.min(city.H - 1, Math.ceil(h.y + r));
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const dx = gx + 0.5 - h.x, dy = gy + 0.5 - h.y;
          if (dx * dx + dy * dy <= r2) {
            const c = gy * city.W + gx;
            const cur = hubCapMap.get(c) || 1;
            if (h.capMul > cur) hubCapMap.set(c, h.capMul);
          }
        }
      }
    }

    // 注入列表：含精确 cells 的新版土拍项目 / 自持 TOD，及兼容旧版的坐标项目
    const injections = [];
    for (const p of s.projects) {
      if ((p.monthsLeft || 0) > 0) {
        injections.push({ cells: p.cells, popInc: p.popPerM || 0, jobsInc: p.jobsPerM || 0, type: p.type || 'mixed' });
      }
    }
    for (const t of s.todHoldings) {
      if ((t.monthsLeft || 0) > 0) {
        injections.push({ cells: t.cells, popInc: t.popPerM || 0, jobsInc: t.jobsPerM || 0, type: 'mixed' });
      }
    }
    for (const p of s.landBank) {
      if (p.status === 'sold' && (p.releaseMonths || 0) > 0) {
        injections.push({ x: p.x, y: p.y, popInc: p.popPerM || 180, jobsInc: p.jobsPerM || 140, type: 'mixed' });
      } else if (p.status === 'tod') {
        injections.push({ x: p.x, y: p.y, popInc: 35, jobsInc: 110, type: 'jobs' });
      }
    }
    for (const d of s.privDev) {
      if ((d.monthsLeft || 0) > 0) {
        injections.push({ x: d.x, y: d.y, popInc: d.popPerM || 0, jobsInc: d.jobsPerM || 0, type: d.type || 'mixed' });
      }
    }

    // 五年大方案（多片区）：片区内空地允许从零起势 + 增长引力；片区所在的行政片区整体抬容量。
    // 没有片区时这些字段为空，city.growMonth 完全走原逻辑。
    const rm = UG.regionMask(g);
    const pvI = UG.planV2(g, false);
    let planK = null, planGate = null, planOpen = null, indRing = null;
    if (rm) {
      // 片区内每格的引力倍率（浮点）：核附近高、边缘回落到基础值。
      // 以前整片都是同一个倍率（3.0，整备再 +2/级），结果是一投钱整片同时起势、几个月填满。
      // 现在按「到最近增长核的距离」做指数衰减，新区从几个中心一圈圈往外推。
      planK = new Float32Array(city.N);
      planGate = new Uint16Array(city.N);
      planOpen = new Uint8Array(city.N);   // 1 = 本月允许在这格开新街区（自然生长的前沿）
      const dist = new Float32Array(city.N);
      const W2 = city.W, H2 = city.H;
      // 一次扫描整理出每个片区的格与站点（后面每个片区都要用）
      const cellsByReg = new Map(), stByReg = new Map();
      for (let c = 0; c < city.N; c++) {
        if (!rm.big[c]) continue;
        const rid = rm.rid[c]; if (rid < 0) continue;
        let arr = cellsByReg.get(rid); if (!arr) cellsByReg.set(rid, arr = []);
        arr.push(c);
        const rk = city.region[c];
        if (rk >= 0) {
          const mul2 = rm.key[c] ? UG.REGION_CAP_MUL.key : UG.REGION_CAP_MUL.main;
          if (mul2 > (capMul[rk] || 1)) capMul[rk] = mul2;
        }
      }
      for (const sid in g.net.stations) {
        const st = g.net.stations[sid];
        if (!st || st.x == null) continue;
        if (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st)) continue;
        const cx = Math.max(0, Math.min(W2 - 1, Math.round(st.x))), cy = Math.max(0, Math.min(H2 - 1, Math.round(st.y)));
        const rid = rm.rid[cy * W2 + cx];
        if (rid < 0) continue;
        let arr = stByReg.get(rid); if (!arr) stByReg.set(rid, arr = []);
        arr.push([st.x, st.y]);
      }
      for (const [rid, cells] of cellsByReg) {
        const reg = pvI && pvI.regions ? pvI.regions[rid] : null;
        const inv = reg ? UG.invOf(g, reg) : null;
        const lv = inv ? (inv.lv | 0) : 0;
        // 增长核：车站优先，其次已有建成区（抽样几处），都没有就以形心为核
        const cores = [];
        const ss = stByReg.get(rid);
        if (ss) for (let i = 0; i < ss.length && cores.length < UG.REGION_CORE_MAX; i++) cores.push(ss[i]);
        let sx = 0, sy = 0;
        for (const c of cells) { sx += (c % W2) + 0.5; sy += ((c / W2) | 0) + 0.5; }
        sx /= cells.length; sy /= cells.length;
        let built = 0;
        for (const c of cells) if (city.street[c]) built++;
        if (cores.length < UG.REGION_CORE_MAX && built) {
          // 已有建成区：抽几处沿边界当核——新区是从老城边缘长出去的
          const step = Math.max(1, Math.floor(built / UG.REGION_CORE_MAX));
          let k2 = 0;
          for (const c of cells) {
            if (!city.street[c]) continue;
            if (k2++ % step || cores.length >= UG.REGION_CORE_MAX) continue;
            cores.push([(c % W2) + 0.5, ((c / W2) | 0) + 0.5]);
          }
        }
        // 没有车站、也没什么建成区的成片空地：沿最长轴分三条带，取每带的形心当核。
        // 这样新区是「几个组团各自长成一片、再连起来」，而不是从一个点摊大饼。
        if (cores.length < UG.REGION_CORE_MIN && cells.length >= 60) {
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (const c of cells) {
            const x = (c % W2) + 0.5, y = ((c / W2) | 0) + 0.5;
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          const alongX = (x1 - x0) >= (y1 - y0);
          const span = Math.max(1, alongX ? (x1 - x0) : (y1 - y0));
          const K2 = UG.REGION_CORE_MIN;
          const acc = [];
          for (let i = 0; i < K2; i++) acc.push([0, 0, 0]);
          for (const c of cells) {
            const x = (c % W2) + 0.5, y = ((c / W2) | 0) + 0.5;
            const t = ((alongX ? x - x0 : y - y0)) / span;
            const gi = Math.max(0, Math.min(K2 - 1, Math.floor(t * K2)));
            acc[gi][0] += x; acc[gi][1] += y; acc[gi][2]++;
          }
          for (const a of acc) if (a[2] >= 4) cores.push([a[0] / a[2], a[1] / a[2]]);
        }
        if (!cores.length) cores.push([sx, sy]);
        const R = UG.REGION_CORE_R;
        const peak = UG.REGION_CORE_PEAK + 0.55 * lv;    // 整备让核更大更强
        const base = UG.REGION_BASE_K;
        const g0 = UG.REGION_GATE_BASE - lv * UG.INV_GATE;
        const ridge = [];                                 // 核附近（整备注入只在这里）
        for (const c of cells) {
          const x = (c % W2) + 0.5, y = ((c / W2) | 0) + 0.5;
          let d2 = 1e9;
          for (let i = 0; i < cores.length; i++) {
            const dx = x - cores[i][0], dy = y - cores[i][1], dd = dx * dx + dy * dy;
            if (dd < d2) d2 = dd;
          }
          const f = Math.exp(-d2 / (R * R)), d = Math.sqrt(d2);
          dist[c] = d;
          planK[c] = base + peak * f;
          // 门槛随「离核的距离」抬升：越往外越难成为街区，这就是「从几个中心一圈圈往外长」。
          // 没有这一项时，片区里所有格的门槛都一样，全市新增会一次性灌满整片（实测 12 个月 50%）。
          planGate[c] = Math.max(24, Math.min(220, Math.round(g0 + UG.REGION_GATE_SLOPE * d)));
          if (f > 0.30) ridge.push(c);
        }
        // ---- 自然生长：每月只开一小片前沿 ----
        // 以前片区里「有容量就能盖」，全市新增会一次性灌满整片（实测 12 个月 94%）。
        // 现在每月每个片区只开放 quota 格，且必须紧邻已建成区（片区还空着时从核附近起势），
        // 按离核的距离从近到远开放——新区是一圈圈往外推的，不是一次填满。
        // 整备等级越高每月名额越多（Lv1 ×1.3、Lv3 ×1.9），这就是「投钱让城长快些」。
        // 已建成比例越高，每月新开的前沿越少（剩下的地越来越零散、拆迁成本越高），
        // 到片区基本成形就停下——不会出现「整片 100% 填满」。
        let builtN = 0;
        for (const c of cells) if (city.street[c]) builtN++;
        const sat = builtN / Math.max(1, cells.length);
        const push = Math.max(0, Math.min(1, (UG.REGION_COVER_CAP - sat) / 0.20));
        const quota = sat >= UG.REGION_COVER_CAP ? 0
          : Math.max(2, Math.round(cells.length / 32 * (1 + 0.2 * lv) * push * (1 - 0.35 * sat)));
        const fr = [];
        for (const c of cells) {
          if (city.street[c]) continue;
          const lu2 = city.lu[c];
          if (lu2 === 5 || lu2 === 7 || lu2 === 8 || lu2 === 9 || lu2 === 10) continue;   // 水域/山/公园/机场/地标
          if (city.landFrac[c] < 0.35) continue;
          const x = c % W2, y = (c / W2) | 0;
          let adj = false;
          for (let dy = -1; dy <= 1 && !adj; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dy) continue;
              const xx = x + dx, yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
              if (city.street[yy * W2 + xx]) { adj = true; break; }
            }
          }
          if (!adj && dist[c] > 2.4) continue;      // 片区还空着时，只从核附近起势
          fr.push(c);
        }
        fr.sort(function (a, b) { return dist[a] - dist[b]; });
        for (let i = 0; i < fr.length && i < quota; i++) {
          const c = fr[i];
          planOpen[c] = 1;
          planK[c] *= 2.8;        // 当月的前沿格优先吸人：新区是从核往外一圈圈推，不是遍地开花
        }
        // 整备投资：本月平场、招商的名额给了这批前沿格——注入只进这些格，
        // 不直接铺街区（铺街区统一由 city.growMonth 按门槛判定），所以不会一夜之间把整片抬过门槛。
        if (inv) {
          const near = ridge.filter(function (c) { return planOpen[c] === 1; });
          const tgt = near.length ? near : ridge.filter(function (c) { return !city.street[c]; }).slice(0, quota);
          if (tgt.length) {
            injections.push({
              cells: tgt, type: 'mixed', noStreet: true, gate: Math.max(24, Math.round(g0)),
              popInc: tgt.length * UG.INV_POP * lv,
              jobsInc: tgt.length * UG.INV_JOBS * lv
            });
          }
        }
      }
    }
    // 工业单元外圈（3 格）：低密度蔓延圈。工业区不是靠容积率长高，是靠厂房、仓库、宿舍往外铺，
    // 所以这里给的是「允许从零起势 + 中等引力」，而不是片区那种高强度。不依附片区，独立生效。
    {
      const listI = UG.unitsOf(g);
      let hasInd = false;
      for (let i = 0; i < listI.length && !hasInd; i++) if (listI[i].use === 'industrial') hasInd = true;
      if (hasInd) {
        indRing = new Uint8Array(city.N);
        const R = UG.IND_RING;
        for (let i = 0; i < listI.length; i++) {
          const u = listI[i];
          if (u.use !== 'industrial') continue;
          for (let k = 0; k < u.cells.length; k++) {
            const x0 = u.cells[k] % city.W, y0 = (u.cells[k] / city.W) | 0;
            for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
              if (dx * dx + dy * dy > R * R) continue;
              const xx = x0 + dx, yy = y0 + dy;
              if (xx < 0 || yy < 0 || xx >= city.W || yy >= city.H) continue;
              const c2 = yy * city.W + xx;
              if (!indRing[c2]) indRing[c2] = 1;
            }
          }
        }
      }
    }
    return {
      zoning: s.zoning,
      planSeed: rm ? rm.big : null,
      planKey: rm ? rm.key : null,
      planK: planK,
      planGate: planGate,
      planOpen: planOpen,
      indRing: indRing,
      // v5：开发单元的容量倍率查表（0 = 不在单元内）。city.growMonth 优先用它，
      // 没有单元才退回控规编码的旧倍率，未迁移的老存档行为不变。
      unitMul: UG.unitMul(g),
      hubCapMap: hubCapMap,
      regionMulPop: mulPop,
      regionMulJobs: mulJobs,
      regionCapMul: capMul,
      hubCells: hubCells,
      feederCells: feederCells,
      injections: injections,
    };
  };

  // 兼容旧版：政府收储估值 / 拍地 / 自持 / 私铁直建
  UG.landValueAt = function (g, stId) {
    const st = g && g.net && g.net.stations && g.net.stations[stId];
    if (!st) return { value: 0, base: 0, mul: 1 };
    const info = UG.cellLandPrice(g, Math.round(st.x), Math.round(st.y));
    const lineN = stationLineCount(g, stId);
    const flow = stationDailyFlow(g, stId);
    const value = Math.max(3500, Math.round((info.price || 420) * 14));
    return { value: value, base: info.price, hubMul: info.hubMul, sysMul: info.railMul, flowMul: 1, flow: flow, lineN: lineN };
  };

  UG.acquireLand = function (g, stId) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用土地收储' };
    const st = g.net && g.net.stations && g.net.stations[stId];
    if (!st) return { ok: false, why: '车站不存在' };
    const c = g.city.cellAt(st.x, st.y);
    if (c < 0 || g.city.cellLocked(c)) return { ok: false, why: '车站所在片区尚未开放，不可收储' };
    const s = UG.ensure(g);
    const val = UG.landValueAt(g, stId);
    const cost = Math.max(2000, Math.round(val.value * 0.72));
    const cid = cityAccountOf(g, st.x, st.y);
    const chk = checkNegCash(g, cost, cid);
    if (!chk.ok) return chk;
    if (g.econ && !g.econ.isFree()) g.econ.payFromFunds('todCost', cost, '轨交沿线土地收储：' + st.name, g.clock, false, chk.cityId);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const item = { id: 'lb' + (s.nextId++), stationId: stId, stationName: st.name, x: st.x, y: st.y, cityId: chk.cityId, buyCost: cost, curValue: val.value, buyYm: ym, status: 'held', rentTotal: 0, lastRent: 0 };
    s.landBank.push(item);
    return { ok: true, parcel: item };
  };

  UG.sellLand = function (g, parcelId) {
    if (!UG.enabled(g)) return { ok: false, why: '未启用' };
    const s = UG.ensure(g);
    const item = s.landBank.find(function (p) { return p.id === parcelId; });
    if (!item || item.status !== 'held') return { ok: false, why: '仅持有中的储备地块可以出让' };
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (ym - item.buyYm < UG.HOLD_MIN_MONTHS) return { ok: false, why: '需持有满 ' + UG.HOLD_MIN_MONTHS + ' 个月' };
    const cur = UG.landValueAt(g, item.stationId).value || item.curValue || item.buyCost;
    const netProceeds = Math.round(cur * 0.92);
    if (g.econ && !g.econ.isFree()) {
      g.econ.income('commerce', netProceeds, item.cityId);
      g.econ.log('commerce', netProceeds, 'gen', '拍地变现回笼资金：' + item.stationName, { y: g.clock.y, m: g.clock.m, d: g.clock.d });
    }
    item.status = 'sold'; item.soldYm = ym; item.soldPrice = netProceeds; item.releaseMonths = 12; item.popPerM = 220; item.jobsPerM = 160;
    s.landProfitTotal = (s.landProfitTotal || 0) + (netProceeds - item.buyCost);
    s.stats.landRevenue = (s.stats.landRevenue || 0) + netProceeds;
    return { ok: true, proceeds: netProceeds, profit: netProceeds - item.buyCost };
  };

  UG.convertLandToTod = function (g, parcelId) {
    if (!UG.enabled(g)) return { ok: false, why: '未启用' };
    const s = UG.ensure(g);
    const item = s.landBank.find(function (p) { return p.id === parcelId; });
    if (!item || item.status !== 'held') return { ok: false, why: '仅持有中的储备地块可转自持 TOD' };
    const devCost = Math.max(1500, Math.round(item.buyCost * 0.45));
    const chk = checkNegCash(g, devCost, item.cityId);
    if (!chk.ok) return chk;
    if (g.econ && !g.econ.isFree()) g.econ.payFromFunds('todCost', devCost, '自持 TOD 开发：' + item.stationName, g.clock, false, item.cityId);
    item.status = 'tod'; item.devCost = devCost; item.todYm = typeof g.ym === 'function' ? g.ym() : 0;
    return { ok: true, devCost: devCost };
  };

  UG.privProjectCost = function (g, stId, kind) {
    const def = UG.PRIV_PROJECTS[kind] || UG.PRIV_PROJECTS.commuter_town;
    const val = UG.landValueAt(g, stId).value || 5000;
    return Math.max(2500, Math.round(val * def.costScale));
  };

  UG.startPrivProject = function (g, orgId, stId, kind) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用沿线造城' };
    const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, orgId) : null;
    if (!org || org.kind !== 'private') return { ok: false, why: '未找到有效的私营公司' };
    if (org.fin && org.fin.distress) return { ok: false, why: org.name + ' 处于财务危机中' };
    const st = g.net && g.net.stations && g.net.stations[stId];
    if (!st) return { ok: false, why: '车站不存在' };
    const def = UG.PRIV_PROJECTS[kind];
    if (!def) return { ok: false, why: '无效项目类型' };
    const cost = UG.privProjectCost(g, stId, kind);
    const cash = (org.fin && org.fin.cash) || 0;
    if (cash < cost) return { ok: false, why: org.name + ' 自有现金不足' };
    org.fin.cash = cash - cost;
    const s = UG.ensure(g);
    const item = { id: 'pd' + (s.nextId++), orgId: org.id, orgName: org.name, stationId: stId, stationName: st.name, x: st.x, y: st.y, kind: def.id, name: def.name, type: def.type, cost: cost, startYm: typeof g.ym === 'function' ? g.ym() : 0, monthsLeft: 24, popPerM: Math.round(def.popTotal / 24), jobsPerM: Math.round(def.jobsTotal / 24), baseRentM: Math.round(cost * def.rentRateM), rentTotal: 0 };
    s.privDev.push(item);
    return { ok: true, project: item };
  };

  // 私铁月度物业/开发租金合并入口（含新版 v5 单元 + selfDev/旧土拍 + 旧版 privDev）
  UG.privPropertyIncome = function (g, orgId, opts) {
    if (!g || !g.urbanGrowth) return 0;
    const ro = !!(opts && opts.readonly);
    const s = g.urbanGrowth;
    let sum = 0;
    const cyc = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;
    const polRent = UG.macroPolicyOf ? UG.macroPolicyOf(g) : null;
    const rentMul = (polRent && polRent.id === 'renewal') ? 1.20 : 1.00;
    const unitProjIds = new Set();
    if (s.unitState) {
      for (const uid in s.unitState) {
        const st = s.unitState[uid];
        if (!st || st.status !== 'built' || !st.projectId) continue;
        unitProjIds.add(st.projectId);
      }
    }
    if (Array.isArray(s.projects)) {
      for (const p of s.projects) {
        if (p.ownerType !== 'private' || p.orgId !== orgId) continue;
        if (p.baseRentM) {
          const totalM = p.devMonths || UG.DEV_MONTHS;
          const mat = 0.45 + 0.55 * (1 - Math.max(0, p.monthsLeft || 0) / totalM);
          const hubMul = UG.hubBonusAt(g, p.cx, p.cy).landMul || 1;
          const inc = Math.round(p.baseRentM * mat * (0.85 + 0.25 * hubMul) * cyc * rentMul);
          if (!ro) { p.lastRent = inc; p.rentTotal = (p.rentTotal || 0) + inc; }
          sum += inc;
        } else if (unitProjIds.has(p.id)) {
          const inc = p.lastRent || Math.round((p.price || 0) * (UG.UNIT_RENT || 0.008) * 1.25 * cyc * rentMul);
          if (!ro) { p.lastRent = inc; }
          sum += inc;
        }
      }
    }
    if (Array.isArray(s.privDev)) {
      for (const d of s.privDev) {
        if (d.orgId !== orgId) continue;
        const mat = 0.45 + 0.55 * (1 - Math.max(0, d.monthsLeft || 0) / 24);
        const flow = stationDailyFlow(g, d.stationId);
        const flowMul = 0.75 + Math.min(0.95, flow / 22000);
        const inc = Math.round((d.baseRentM || 0) * mat * flowMul * cyc * rentMul);
        if (!ro) { d.lastRent = inc; d.rentTotal = (d.rentTotal || 0) + inc; }
        sum += inc;
      }
    }
    return sum;
  };
  UG.privateMonthlyIncome = UG.privPropertyIncome;

  // ---------------- 私铁自动沿线开发（带自主开发产城与租金额外加成） ----------------
  UG.autoDevelopPrivate = function (g, opt) {
    if (!UG.enabled(g) || !g.city || !g.net || !g.net.stations) return { started: 0, projects: [] };
    if (!CM.Private || !CM.Private.orgs) return { started: 0, projects: [] };
    const orgs = CM.Private.orgs(g);
    if (!orgs.length) return { started: 0, projects: [] };
    const s = UG.ensure(g);
    const zArr = ensureZoning(g, s);
    const city = g.city, W = city.W, H = city.H;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const force = !!(opt && opt.force);
    const targetOrgId = opt && opt.orgId != null ? opt.orgId : null;
    const occ = collectOccupiedCells(s);
    if (!city.landPriceVer || !(city.landPrice instanceof Float32Array)) UG.updateLandPrices(g);
    const lpArr = city.landPrice;
    const selfDevSt = new Set();
    for (const p of s.projects) if (p.selfDev && p.stationId) selfDevSt.add(p.stationId);

    // 统计每家私铁旗下运营线路与沿线车站
    const orgLines = new Map();
    const orgStations = new Map();
    for (const sgId in (g.net.segments || {})) {
      const sg = g.net.segments[sgId];
      if (!sg || !sg.line) continue;
      const L = g.net.lines && g.net.lines[sg.line];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : (CM.Companies ? CM.Companies.lineCo(L) : 0);
      if (!CM.Private.isPrivate(g, ow)) continue;
      let ls = orgLines.get(ow);
      if (!ls) { ls = new Set(); orgLines.set(ow, ls); }
      ls.add(sg.line);
      let ss = orgStations.get(ow);
      if (!ss) { ss = new Set(); orgStations.set(ow, ss); }
      if (sg.a) ss.add(sg.a);
      if (sg.b) ss.add(sg.b);
    }

    const startedProjects = [];
    for (const org of orgs) {
      if (targetOrgId != null && org.id !== targetOrgId) continue;
      if (!org.fin || org.fin.distress) continue;
      const stSet = orgStations.get(org.id);
      if (!stSet || !stSet.size) continue;
      const lastYm = s.privAutoLastYm[org.id] != null ? s.privAutoLastYm[org.id] : -999;
      if (!force && ym - lastYm < UG.PRIV_AUTO_COOLDOWN) continue;

      let activeSelf = 0, totalSelf = 0;
      for (const p of s.projects) {
        if (p.ownerType === 'private' && p.orgId === org.id && p.selfDev) {
          totalSelf++;
          if ((p.monthsLeft || 0) > 0) activeSelf++;
        }
      }
      const lineCnt = orgLines.get(org.id) ? orgLines.get(org.id).size : 1;
      const maxTotal = Math.min(8, Math.max(2, lineCnt * 2));
      if (activeSelf >= 2 || totalSelf >= maxTotal) continue;

      let best = null;
      for (const sid of stSet) {
        const st = g.net.stations[sid];
        if (!st || (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st))) continue;
        // 避免同一车站重复扎堆自建
        if (selfDevSt.has(sid)) continue;
        const cx = Math.round(st.x), cy = Math.round(st.y);
        const cells = [];
        let sumPrice = 0, popSum = 0, jobSum = 0;
        for (let dy = -3; dy <= 3; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= H) continue;
          for (let dx = -3; dx <= 3; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= W) continue;
            if (dx * dx + dy * dy > 10) continue;
            const c = ny * W + nx;
            if (!cellPaintable(city, c).ok) continue;
            if (zArr[c] !== 0 || occ.has(c)) continue;
            const pj = (city.pop[c] || 0) + (city.jobs[c] || 0);
            if (pj > 3600) continue;
            const lp = (lpArr && lpArr[c] > 0) ? Math.round(lpArr[c]) : 300;
            cells.push({ c: c, lp: lp, d2: dx * dx + dy * dy });
          }
        }
        if (cells.length < 4) continue;
        cells.sort(function (a, b) { return a.d2 - b.d2 || b.lp - a.lp; });
        const picked = cells.slice(0, 12);
        const cellIds = [];
        for (const it of picked) {
          cellIds.push(it.c);
          sumPrice += it.lp;
          popSum += city.pop[it.c] || 0;
          jobSum += city.jobs[it.c] || 0;
        }
        const hub = UG.hubBonusAt(g, st.x, st.y);
        const devCost = Math.max(1200, Math.round(sumPrice * 0.55));
        if ((org.fin.cash || 0) < devCost * 1.35) continue;
        const score = (picked.length * 100 + sumPrice * 0.1) * (hub.lv >= 2 ? 1.25 : 1.0);
        if (!best || score > best.score) {
          best = { st: st, cells: cellIds, sumPrice: sumPrice, devCost: devCost, popSum: popSum, jobSum: jobSum, hubLv: hub.lv, score: score };
        }
      }
      if (!best) continue;

      let domMode = 3;
      if (best.hubLv >= 2 || best.popSum > best.jobSum * 1.6) domMode = 2;
      else if (best.popSum + best.jobSum < 900) domMode = 1;

      for (const c of best.cells) {
        zArr[c] = domMode;
        occ.add(c);
      }
      selfDevSt.add(best.st.id);
      s.zoningVer = (s.zoningVer || 0) + 1;

      org.fin.cash -= best.devCost;
      org.fin.devSpent = (org.fin.devSpent || 0) + best.devCost;
      const inj = calcInjectionTotals(domMode, best.cells.length, best.hubLv);
      const avgDensity = best.cells.length ? (best.popSum + best.jobSum) / best.cells.length : 0;
      const isRenewal = avgDensity > 900;
      const months = isRenewal ? 18 : UG.PRIV_DEV_MONTHS;
      const popTotal = Math.round(inj.popTotal * UG.PRIV_SELF_DEV_BONUS.growthMul);
      const jobsTotal = Math.round(inj.jobsTotal * UG.PRIV_SELF_DEV_BONUS.growthMul);
      const baseRentM = Math.max(45, Math.round(best.devCost * (isRenewal ? 0.0135 : 0.0115) * UG.PRIV_SELF_DEV_BONUS.rentMul));
      const modeName = isRenewal ? '旧改商办' : (UG.ZONING_MODES[domMode] || UG.ZONING_MODES[3]).name;
      const proj = {
        id: 'pj' + (s.nextId++),
        name: best.st.name + '·私铁' + (isRenewal ? modeName : ('自建' + modeName)),
        cells: best.cells.slice(),
        cellCount: best.cells.length,
        cx: best.st.x,
        cy: best.st.y,
        domMode: domMode,
        type: inj.type,
        cityId: cityAccountOf(g, best.st.x, best.st.y),
        ownerType: 'private',
        selfDev: true,
        renewal: isRenewal,
        bonusPct: Math.round((UG.PRIV_SELF_DEV_BONUS.growthMul - 1) * 100),
        rentBonusPct: Math.round((UG.PRIV_SELF_DEV_BONUS.rentMul - 1) * 100),
        devMonths: months,
        stationId: best.st.id,
        stationName: best.st.name,
        orgId: org.id,
        orgName: org.name,
        price: best.devCost,
        startYm: ym,
        monthsLeft: months,
        popPerM: Math.round(popTotal / months),
        jobsPerM: Math.round(jobsTotal / months),
        baseRentM: baseRentM,
        rentTotal: 0,
        lastRent: 0,
      };
      s.projects.push(proj);
      s.privAutoLastYm[org.id] = ym;
      startedProjects.push(proj);

      if (CM.Private.note) {
        CM.Private.note(g, org, ym, '自主沿线开发「' + best.st.name + '」周边 ' + best.cells.length + ' 格（额外加成 +30% 产城 / +25% 租金）。');
      }
      if (g.logEvent) {
        g.logEvent({
          tag: '规划',
          title: org.name + '自主沿线开发：' + best.st.name,
          desc: '私铁自主出资 ' + U.fmtMoney(best.devCost) + ' 开发站周 ' + best.cells.length + ' 格（享自主加成 +30% 人口岗位与 +25% 物业租金，预计导入 ' + U.fmtPeople(popTotal) + ' 人口 / ' + U.fmtPeople(jobsTotal) + ' 岗位）。',
        });
      }
    }
    if (startedProjects.length > 0) UG.updateLandPrices(g);
    return { started: startedProjects.length, projects: startedProjects };
  };

  // v5 旧档兼容策略（有意不做强制迁移）：旧 s.auctions / s.projects / todHoldings /
  // landBank / privDev 继续按 legacy 规则结算到自然结清；新挂牌一律走开发单元状态机。
  // 强迁移会打断旧合同、造成两套价格与工期并行，反而损伤旧档；这些存量已在「土地市场 → 存量合同」集中展示。
  // ---------------- 月度总结算（分片生成器，单步 <= 4ms） ----------------
  UG.monthlyGen = function* (g) {
    if (!UG.enabled(g)) return;
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const cyc = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;

    // 1) 刷新枢纽能级与都市圈阶段，并分片同步全图实时地价
    UG.refreshHubs(g);
    yield;
    yield* UG.updateLandPricesGen(g);
    yield;

    // 2) 推进土拍在建项目
    for (const p of s.projects) {
      if ((p.monthsLeft || 0) > 0) p.monthsLeft--;
    }
    // 2b) 开发单元（v5）：每季结算挂牌（私铁优先 → 市场概率），再推进建设进度
    if (ym - (s.lastUnitAuctYm == null ? -999 : s.lastUnitAuctYm) >= 3) {
      s.lastUnitAuctYm = ym;
      UG.settleUnitAuctions(g);
    }
    UG.advanceUnits(g);
    UG.refreshTodLevels(g);
    UG.planMonthly(g);            // 规划到期入历史（加成本身按月衰减，不在这里删）
    UG.regionMonthly(g);          // 五年片区：30 月评审，不取消就自动续期（加成 ×0.92）
    yield;

    // 3) 推进政府自持 TOD 并结算商业租金
    for (const t of s.todHoldings) {
      if ((t.monthsLeft || 0) > 0) t.monthsLeft--;
      const mat = 0.55 + 0.45 * (1 - Math.max(0, t.monthsLeft || 0) / UG.DEV_MONTHS);
      const hub = UG.hubBonusAt(g, t.cx, t.cy);
      const rent = Math.max(25, Math.round((t.baseRentM || 40) * mat * hub.landMul * cyc));
      t.lastRent = rent;
      t.rentTotal = (t.rentTotal || 0) + rent;
      s.todRentTotal = (s.todRentTotal || 0) + rent;
      s.stats.todRentTotal = (s.stats.todRentTotal || 0) + rent;
      if (g.econ && !g.econ.isFree()) {
        g.econ.income('commerce', rent, t.cityId);
        g.econ.log('commerce', rent, 'gen', '自持 TOD 商业租金：' + t.name, { y: g.clock.y, m: g.clock.m, d: 1 });
      }
    }

    // 4) 兼容旧版 landBank / privDev
    for (const p of s.landBank) {
      if (p.status === 'tod') {
        const flow = stationDailyFlow(g, p.stationId);
        const flowMul = 0.75 + Math.min(1.0, flow / 26000);
        const rent = Math.max(20, Math.round(((p.buyCost || 0) + (p.devCost || 0)) * 0.0085 * flowMul * cyc));
        p.lastRent = rent; p.rentTotal = (p.rentTotal || 0) + rent;
        s.todRentTotal = (s.todRentTotal || 0) + rent; s.stats.todRentTotal = (s.stats.todRentTotal || 0) + rent;
        if (g.econ && !g.econ.isFree()) {
          g.econ.income('commerce', rent, p.cityId);
          g.econ.log('commerce', rent, 'gen', '自持 TOD 物业租金：' + p.stationName, { y: g.clock.y, m: g.clock.m, d: 1 });
        }
      } else if (p.status === 'sold' && (p.releaseMonths || 0) > 0) {
        p.releaseMonths--;
      }
    }
    for (const d of s.privDev) if ((d.monthsLeft || 0) > 0) d.monthsLeft--;

    // 4.5) 私铁自主建站体 TOD + 沿线开发/旧改（享产城与租金额外加成）
    yield;
    UG.tickPrivateStationTod(g);
    UG.autoDevelopPrivate(g);
    UG.tickPrivateUnits(g);
    yield;

    // 5) 旧版季度挂牌停止新增（v5 定案）：新挂牌一律走开发单元状态机；
    //    s.auctions 只保留旧档存量，继续落槌/捂地到自然结清。
    //    不再调用 refreshAuctions，避免「控规散涂聚合」与「单元挂牌」两套价格并行。

    // 6) 兼容旧五年规划期满结项
    if (s.plan && ym >= s.plan.endYm) {
      const pl = s.plan, tot = g.city.totals();
      const dPop = Math.round(tot.pop - pl.basePop), dJobs = Math.round(tot.jobs - pl.baseJobs);
      const dKm = Math.round((netKm(g) - pl.baseKm) * 10) / 10;
      const grantBase = (g.econ && g.econ.grantFor) ? g.econ.grantFor(g.clock.y, g.clock.m) : 5000;
      const reward = (dKm >= 3 || dPop > 50000) ? Math.max(3000, Math.round(grantBase * 1.5)) : 0;
      if (reward > 0 && g.econ && !g.econ.isFree()) {
        g.econ.income('reward', reward);
        g.econ.log('reward', reward, 'gen', '五年规划达标考核奖励：' + pl.name, { y: g.clock.y, m: g.clock.m, d: 1 });
      }
      s.planHist.unshift({ name: pl.name, startYear: pl.startYear, endYear: g.clock.y, dPop: dPop, dJobs: dJobs, dKm: dKm, reward: reward });
      if (s.planHist.length > 8) s.planHist.pop();
      s.plan = null;
    }
  };
  UG.monthly = function (g) {
    const it = UG.monthlyGen(g);
    while (!it.next().done) { /* sync drain */ }
  };

  // ================== 开发单元（v5，P0：数据骨架 + 只读面板） ==================
  // 一件事：把「能不能开发」从「玩家随手涂格」改成「有依据的单元」。
  // A 类（站点单元）由车站自动划定，800 m 环带内切核心/外围两环；B 类（独立单元）P2 再接圈选。
  // P0 只生成与展示，不碰人口、账目与车站商业，所以可以随时回退、也不会影响存档。
  UG.UNIT_R = 3.2;              // 800 m 环带（格）
  UG.UNIT_R_PLAN = 4.4;         // 片区内：政府整备过，单元可以往外铺（约 1.1 km）
  UG.UNIT_R_KEY = 4.8;          // 重点片区：容积率上限更高，单元也更大
  UG.UNIT_CORE = 1.6;           // 400 m 核心环
  UG.UNIT_MAX = 96;             // 单个单元格数默认上限（实际随城市规模动态放大）
  UG.unitMaxCells = function (g) {
    const city = g && g.city;
    if (!city || !UG.CITY_TIER_OF) return UG.UNIT_MAX;
    const T = UG.CITY_TIER_OF(city);
    return (T && T.unitMax) || UG.UNIT_MAX;
  };
  UG.unitMaxSide = function (g) {
    return Math.max(12, Math.ceil(Math.sqrt(UG.unitMaxCells(g) * 1.5)));
  };
  UG.UNIT_FAR0 = 1.5;           // 默认容积率
  UG.UNIT_FAR_CAP = { 1: 2.5, 2: 3.0, 3: 3.6, 4: 4.2 };   // 按枢纽能级封顶
  const UNIT_BAD = [5, 7, 8, 9, 10];      // 公园、水域、山地、机场、地标：不可开发
  const UNIT_SZ = { S: 0, M: 1, L: 2, XL: 3 };
  // 每格满容（人 / 岗位）：与 city.js 的 resCap / jobCap 同源，用于面板上的「规划容量」
  // 每格满容（人 / 岗位）。工业与就业是两件事，别做成「弱化版商业」：
  //   就业（商业办公）——容积率高、岗位密度大、工资高，靠塔楼长高；
  //   工业仓储——容积率低、铺得开、岗位总量大但工资低，靠厂房与仓库往外摊，工期也最短。
  const UNIT_CAP = {
    housing: { pop: 3000, jobs: 450 },
    jobs: { pop: 600, jobs: 8000 },
    mixed: { pop: 2200, jobs: 3500 },
    industrial: { pop: 120, jobs: 3200 }
  };

  const unitCellOK = function (city, c) {
    if (!(c >= 0 && c < city.N)) return false;
    const L = city.lu[c];
    for (let i = 0; i < UNIT_BAD.length; i++) if (L === UNIT_BAD[i]) return false;
    if (city.landFrac && city.landFrac[c] < 0.35) return false;
    const rk = city.region ? city.region[c] : -1;
    if (rk >= 0 && city.regionOpen && !city.regionOpen[rk]) return false;
    if (city.cellLocked && city.cellLocked(c)) return false;
    return true;
  };

  // 默认用途取单元内现有用地的多数派：工业占四成以上算工业，商业/机构占四成算就业，住宅占四成算居住，其余混合
  const unitUseOf = function (city, cells) {
    let r = 0, j = 0, n = 0, m = 0;
    for (let i = 0; i < cells.length; i++) {
      const L = city.lu[cells[i]];
      if (L === 1) r++; else if (L === 2 || L === 6) j++; else if (L === 3) n++; else m++;
    }
    const tot = cells.length || 1;
    if (n / tot > 0.45) return 'industrial';
    if (j / tot > 0.40) return 'jobs';
    if (r / tot > 0.40) return 'housing';
    return 'mixed';
  };

  // 容积率 → 容量倍率：直接对应 city.growMonth 里 zCapR / zCapJ 的口径，P1 接进去即可生效
  UG.farMul = function (use, far) {
    const f = Math.max(1, Math.min(4, far || 1));
    const r = 1 + 0.40 * (f - 1), j = 1 + 0.45 * (f - 1);
    if (use === 'housing') return { r: r, j: r * 0.85 };
    if (use === 'jobs') return { r: j * 0.80, j: j };
    if (use === 'industrial') return { r: j * 0.30, j: j };   // 工业：岗位为主，常住人口很少（低密度厂房）
    return { r: r * 0.95, j: j * 0.95 };
  };

  // 贴路判定：自身或 8 邻有街道，就算「已经有开发条件」。
  // 这是真实约束——没有路网的飞地开发商进不去；游戏里体现为片区外只优先吃贴路格。
  const nearStreet = function (city, c) {
    if (city.street && city.street[c]) return true;
    const W = city.W, H = city.H, x = c % W, y = (c / W) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        if (city.street[yy * W + xx]) return true;
      }
    }
    return false;
  };

  // 边界微调：玩家用画笔在自动划定的单元上加减格（P4）。
  // 只存增量（add / del），不存整张格表，这样线网或地形一变，自动划定的部分仍然跟着更新。
  const applyAdjust = function (city, id, cells, owner, maxCells) {
    const s = city && city._ugAdjust;
    const a = s && s[id];
    if (!a) return cells;
    const lim = maxCells || UG.UNIT_MAX;
    let out = cells;
    if (a.del && a.del.length) {
      const d = new Set(a.del);
      out = out.filter(function (c) { return !d.has(c); });
    }
    if (a.add && a.add.length) {
      out = out.slice();
      for (let i = 0; i < a.add.length && out.length < lim; i++) {
        const c = a.add[i];
        if (owner && owner.has(c)) continue;          // 已被别的单元占了
        if (out.indexOf(c) >= 0) continue;
        if (!unitCellOK(city, c)) continue;
        out.push(c);
      }
    }
    return out;
  };

  // 生成 A 类单元。大站优先占地，避免小站先把核心区吃光。
  // 形状由「轨道站 + 现状路网 + 是否在片区里」共同决定：片区外的单元只沿已有街区铺开，
  // 片区内的地政府整备过，半径放宽（普通 4.4 格、重点 4.8 格），单元更完整。
  UG.buildUnits = function (g, blocked) {
    const city = g && g.city;
    if (!city || !g.net || !g.net.stations) return [];
    const s = UG.ensure(g) || { unitMeta: {} };
    const W = city.W, H = city.H, RC = UG.UNIT_CORE;
    const unitMax = UG.unitMaxCells(g);
    const rAdd = (UG.CITY_TIER_OF(city).unitRAdd || 0);
    const rm = UG.regionMask ? UG.regionMask(g) : null;
    city._ugAdjust = s.unitAdjust || null;
    const stLines = buildStationLineMap(g);
    const hasPriv = !!(CM.Private && CM.Private.isPrivate);
    const getCo = CM.Companies && CM.Companies.get;
    const lineCo = CM.Companies && CM.Companies.lineCo;
    const privOwnerOf = function (sid) {
      if (!hasPriv) return null;
      const lids = stLines.get(sid);
      if (!lids || !lids.length) return null;
      let privId = null;
      for (let i = 0; i < lids.length; i++) {
        const L = g.net.lines[lids[i]];
        if (!L || L.rail) continue;
        const ow = L.owner != null ? L.owner : (lineCo ? lineCo(L) : 0);
        if (!CM.Private.isPrivate(g, ow)) return null;
        if (privId == null) privId = ow;
      }
      return privId != null && getCo ? getCo(g, privId) : null;
    };
    const sts = [];
    const lineCntMap = new Map();
    for (const id in g.net.stations) {
      const st = g.net.stations[id];
      if (!st || st.x == null || st.y == null) continue;
      if (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st)) continue;
      if (st.rail) continue;                       // 国铁车站暂不划单元（P3 再接接管逻辑）
      const ls = stLines.get(id);
      lineCntMap.set(id, ls ? Math.max(1, ls.length) : 1);
      sts.push(st);
    }
    sts.sort(function (a, b) {
      const la = lineCntMap.get(a.id) || 1, lb = lineCntMap.get(b.id) || 1;
      return (lb - la) || ((UNIT_SZ[b.size] || 1) - (UNIT_SZ[a.size] || 1)) || (a.y - b.y) || (a.x - b.x);
    });
    const owner = new Map();
    const units = [];
    for (const st of sts) {
      const cx = Math.floor(st.x), cy = Math.floor(st.y);
      const c0 = (cx >= 0 && cy >= 0 && cx < W && cy < H) ? cy * W + cx : -1;
      const inRegion = !!(rm && c0 >= 0 && rm.big[c0]);
      const inKey = !!(rm && c0 >= 0 && rm.key[c0]);
      const R = inRegion ? ((inKey ? UG.UNIT_R_KEY : UG.UNIT_R_PLAN) + rAdd) : UG.UNIT_R;
      const noRoadPen = inRegion ? 2.0 : 6.0;     // 无路格的排序罚分：片区外更重
      const core = [], outer = [];
      const x0 = Math.max(0, Math.floor(st.x - R)), x1 = Math.min(W - 1, Math.ceil(st.x + R));
      const y0 = Math.max(0, Math.floor(st.y - R)), y1 = Math.min(H - 1, Math.ceil(st.y + R));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - st.x, dy = y + 0.5 - st.y, d2 = dx * dx + dy * dy;
          if (d2 > R * R) continue;
          const c = y * W + x;
          if (owner.has(c) || (blocked && blocked.has(c)) || !unitCellOK(city, c)) continue;
          const sc = d2 + (nearStreet(city, c) ? 0 : noRoadPen);
          (d2 <= RC * RC ? core : outer).push({ c: c, d2: d2, sc: sc });
        }
      }
      const rings = [['core', core], ['outer', outer]];
      for (const [ring, list] of rings) {
        if (list.length < 4) continue;
        list.sort(function (a, b) { return a.sc - b.sc; });
        const cut = Math.max(0, list.length - unitMax);
        const picked = list.slice(0, unitMax);
        const id = 'u' + st.id + (ring === 'core' ? '.c' : '.o');
        let cells = picked.map(function (it) { return it.c; });
        cells = applyAdjust(city, id, cells, owner, unitMax);
        if (cells.length < 4) continue;
        for (let i = 0; i < cells.length; i++) owner.set(cells[i], 1);
        const mv = s.unitMeta[id] || null;
        const use = mv && UNIT_CAP[mv.use] ? mv.use : unitUseOf(city, cells);
        const far0 = mv && mv.far ? Math.max(1, Math.min(4, mv.far)) : UG.UNIT_FAR0;
        const stt = s.unitState[id] || null;
        const privOrg = privOwnerOf(st.id);
        units.push({
          id: id,
          kind: 'station', station: st.id, stationName: st.name,
          x: st.x, y: st.y, ring: ring, cells: cells, cellCount: cells.length, cut: cut,
          use: use, far: far0,
          status: stt ? stt.status : 'vacant', project: stt ? stt.projectId : null,
          built: stt ? (stt.built || 0) : 0, todGap: 0,
          inRegion: inRegion, regionId: inRegion && rm ? rm.rid[c0] : -1,
          privOrgId: privOrg ? privOrg.id : null,
          privOrgName: privOrg ? privOrg.name : ''
        });
      }
    }
    return units;
  };

  // 片区储备单元（P4）：片区内的成片可开发空地会自动聚成候选单元。
  // 这是「规划 → 建成区变大」的关键一环：以前片区只有站点周边有单元，片区里的大片空地
  // 没有容量，city.growMonth 会直接跳过，规划再好也长不出城区。现在片区里的地都有单元。
  // 形状仍按路网与地形切开（每块 ≤96 格），玩家可用画笔微调边界。
  const regionUnits = function (g, blocked) {
    const city = g && g.city;
    const s = g && g.urbanGrowth;
    if (!city || !s) return [];
    const pv = UG.planV2(g, false);
    if (!pv || !pv.regions || !pv.regions.length) return [];
    const rm = UG.regionMask(g);
    if (!rm) return [];
    const W = city.W, H = city.H, N = city.N, MAX = UG.unitMaxCells(g);
    city._ugAdjust = s.unitAdjust || null;
    const out = [];
    // 每块的种子：片区质心（BFS 由中心向外填，块才成型）
    for (let ri = 0; ri < pv.regions.length; ri++) {
      const reg = pv.regions[ri];
      let sx = 0, sy = 0, cnt = 0;
      for (let c = 0; c < N; c++) if (rm.big[c] && rm.rid[c] === ri) { sx += c % W; sy += (c / W) | 0; cnt++; }
      if (!cnt) continue;
      const mx = sx / cnt, my = sy / cnt;
      const pend = [];
      for (let c = 0; c < N; c++) {
        if (!rm.big[c] || rm.rid[c] !== ri) continue;
        if (blocked && blocked.has(c)) continue;
        if (!unitCellOK(city, c) || !planCellOk(city, c)) continue;
        pend.push(c);
      }
      // 按距片区中心由近及远切块：每块从剩余里最近中心的格开始做 4 邻生长
      pend.sort(function (a, b) {
        const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
        return (Math.hypot(ax - mx, ay - my) - Math.hypot(bx - mx, by - my));
      });
      const avail = new Set(pend);
      let seq = 0;
      while (avail.size) {
        const seed = avail.values().next().value;
        const cells = [];
        const q = [seed], seenQ = new Set([seed]);
        while (q.length && cells.length < MAX) {
          const c = q.shift();
          cells.push(c);
          const x = c % W, y = (c / W) | 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dy) continue;
              const xx = x + dx, yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
              const nc = yy * W + xx;
              if (!avail.has(nc) || seenQ.has(nc)) continue;
              seenQ.add(nc); q.push(nc);
            }
          }
        }
        // 只有真正落进本块的格才从 avail 摘掉：预算到顶时队列里剩下的要留给下一块，
        // 否则「切块」会悄悄吞掉边界格（片区里落下 20% 的空地永远拿不到容量）。
        for (let i = 0; i < cells.length; i++) avail.delete(cells[i]);
        if (cells.length < 4) continue;
        const id = 'p' + reg.id + '.' + (++seq);
        const adj = applyAdjust(city, id, cells, blocked, MAX);
        if (adj.length < 4) continue;
        let ax = 0, ay = 0;
        for (let i = 0; i < adj.length; i++) { ax += (adj[i] % W) + 0.5; ay += (((adj[i] / W) | 0) + 0.5); }
        const mv = (s.unitMeta || {})[id] || null;
        const use0 = mv && UNIT_CAP[mv.use] ? mv.use : unitUseOf(city, adj);
        const dir0 = UG.planDirOf(reg.dir);
        // 空地按片区方向默认用途（玩家可改）：产业强市的片区默认按就业批地，增长极默认居住
        const uUse = (use0 === 'mixed' && dir0.favUse) ? dir0.favUse : use0;
        const far0 = mv && mv.far ? Math.max(1, Math.min(4, mv.far)) : UG.UNIT_FAR0;
        const stt = (s.unitState || {})[id] || null;
        out.push({
          id: id, kind: 'plan', station: null,
          stationName: (reg.name || '片区') + ' · 储备地块',
          x: ax / adj.length, y: ay / adj.length, ring: null,
          cells: adj, cellCount: adj.length, cut: 0,
          use: uUse, far: far0,
          status: stt ? stt.status : 'vacant', project: stt ? stt.projectId : null,
          built: stt ? (stt.built || 0) : 0, todGap: 0,
          inRegion: true, regionId: ri
        });
      }
    }
    return out;
  };

  // B 类独立单元：不依附车站，格表随存档走。坐标取质心，用于定位与枢纽溢价判定。
  // 每次读取都按当前用地重新过滤（水域、已封地、未开放片区），被工程占掉的格子自动退出。
  const standaloneList = function (g) {
    const s = UG.ensure(g);
    const city = g && g.city;
    if (!s || !city || !s.standalone || !s.standalone.length) return [];
    const meta = s.unitMeta, out = [];
    for (let i = 0; i < s.standalone.length; i++) {
      const it = s.standalone[i];
      if (!it || !Array.isArray(it.cells)) continue;
      const cells = [];
      let sx = 0, sy = 0;
      for (let k = 0; k < it.cells.length; k++) {
        const c = it.cells[k];
        if (!(c >= 0 && c < city.N) || !unitCellOK(city, c)) continue;
        cells.push(c);
        const x = c % city.W;
        sx += x + 0.5; sy += ((c - x) / city.W) + 0.5;
      }
      if (cells.length < 9) continue;
      // 独立地块也支持边界微调（P4）：玩家圈完地还想补两格时不用重新圈。
      city._ugAdjust = s.unitAdjust || null;
      const adj = applyAdjust(city, it.id, cells, null, UG.unitMaxCells(g));
      if (adj.length < 9) continue;
      let ax = 0, ay = 0;
      for (let k = 0; k < adj.length; k++) { const x2 = adj[k] % city.W; ax += x2 + 0.5; ay += ((adj[k] - x2) / city.W) + 0.5; }
      const mv = meta[it.id] || null;
      const use = mv && UNIT_CAP[mv.use] ? mv.use : (UNIT_CAP[it.use] ? it.use : 'mixed');
      const far = mv && mv.far ? Math.max(1, Math.min(4, mv.far)) : (it.far || UG.UNIT_FAR0);
      out.push({
        id: it.id, kind: 'standalone', station: null, stationName: it.name || '独立地块',
        x: ax / adj.length, y: ay / adj.length, ring: null,
        cells: adj, cellCount: adj.length, cut: 0,
        use: use, far: far,
        status: (s.unitState[it.id] || {}).status || 'vacant',
        project: (s.unitState[it.id] || {}).projectId || null,
        built: (s.unitState[it.id] || {}).built || 0, todGap: 0,
        inRegion: false, regionId: -1
      });
    }
    return out;
  };

  // 年度新增建设用地指标：按城市人口给额度（每 8 万人 1 点，2–24 点），每年 1 月重置。
  // A 类站点单元不占指标——集约用地/TOD 优先是政策导向，不靠限制玩家表达。
  UG.indicInfo = function (g) {
    const s = UG.ensure(g);
    const city = g && g.city;
    if (!s || !city) return { year: 0, quota: 0, used: 0, left: 0 };
    const y = g.clock.y;
    const pv = s.planVer || 0;
    const bonus = UG.planIndicBonus(g);
    // 规划编制会追加指标包，所以除了年份，planVer 与包大小变了也要重算（used 保留，不退还已用指标）
    if (!s.indic || s.indic.year !== y || s.indic.planVer !== pv || s.indic.bonus !== bonus) {
      const pop = city.totals ? city.totals().pop : 0;
      const used = (s.indic && s.indic.year === y) ? (s.indic.used || 0) : 0;
      const base = Math.max(2, Math.min(24, Math.round(pop / 80000)));
      s.indic = { year: y, quota: base + bonus, used: used, planVer: pv, bonus: bonus };
    }
    return { year: s.indic.year, quota: s.indic.quota, used: s.indic.used, left: Math.max(0, s.indic.quota - s.indic.used), bonus: s.indic.bonus || 0 };
  };

  // 到最近车站的距离（格）：独立地块「有没有轨道支撑」全靠它判定。
  UG.STANDALONE_MAX_DIST = 6;      // 1.5 km：规划区外圈地必须落在这个范围内
  UG.STANDALONE_OUT_MUL = 0.85;    // 规划区外开发：配套与通勤成本更高，人口与岗位容量打八五折
  const nearestStationDist = function (g, x, y) {
    let best = Infinity;
    if (!g || !g.net || !g.net.stations) return best;
    for (const id in g.net.stations) {
      const st = g.net.stations[id];
      if (!st || st.x == null || st.y == null) continue;
      if (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st)) continue;
      const d = Math.hypot(st.x - x, st.y - y);
      if (d < best) best = d;
    }
    return best;
  };
  UG.nearestStationDist = nearestStationDist;

  // 圈地生成 B 类单元：每 12 格耗 1 点指标，至少 9 格，面积与边长上限随城市规模动态放宽（复用 Development.parcel 的可用地判定）
  UG.addStandalone = function (g, bounds) {
    const s = UG.ensure(g);
    const city = g && g.city;
    if (!s || !city) return { ok: false, why: '城市数据未就绪' };
    if (!CM.Development || !CM.Development.parcel) return { ok: false, why: '地块判定不可用' };
    const maxArea = UG.unitMaxCells(g), maxSide = UG.unitMaxSide(g);
    const raw = CM.Development.parcel(city, bounds, { maxSide: maxSide, maxArea: maxArea }) || [];
    if (raw.length < 9) return { ok: false, why: '至少需要 9 格可用用地（每边最多 ' + maxSide + ' 格、总计最多 ' + maxArea + ' 格）' };
    const used = new Set();
    const all = UG.unitsOf(g);
    for (let i = 0; i < all.length; i++) for (let k = 0; k < all[i].cells.length; k++) used.add(all[i].cells[k]);
    const cells = raw.filter(function (c) { return !used.has(c); });
    if (cells.length < 9) return { ok: false, why: '与已有单元重叠过多，换一块地试试' };
    const ind = UG.indicInfo(g);
    // 重点规划地区内圈地指标打六折：这是「规划」对项目层最直接的抓手，规划圈了地才落得下去
    let sx = 0, sy = 0;
    for (let i = 0; i < cells.length; i++) { sx += cells[i] % city.W; sy += (cells[i] / city.W) | 0; }
    const cx = sx / cells.length, cy = sy / cells.length;
    const pb = UG.planBonusAt(g, cx, cy);
    // 规划区外不许「凭空造城」：必须有 1.5 km 内的车站撑着，否则通勤无从谈起。
    // 这也是片区（规划）真正的价值——只有划过片区，才谈得上在轨道之外整片开发。
    if (!pb) {
      const d = nearestStationDist(g, cx + 0.5, cy + 0.5);
      if (d > UG.STANDALONE_MAX_DIST) {
        return { ok: false, why: '规划区外圈地必须距车站 1.5 km 内（这里最近车站 ' + (d === Infinity ? '无' : d.toFixed(1) + ' 格') + '）；想整片开发就先划定片区' };
      }
    }
    const cost = Math.max(1, Math.ceil(cells.length / 12 * (pb ? (pb.indicMul != null ? pb.indicMul : UG.PLAN_STANDALONE_COST) : 1)));
    if (ind.left < cost) return { ok: false, why: '年度新增建设用地指标不足：需 ' + cost + ' 点，还剩 ' + ind.left + ' 点' };
    s.indic.used = ind.used + cost;
    const id = 's' + (s.nextId++);
    s.standalone.push({ id: id, cells: cells, use: 'mixed', far: UG.UNIT_FAR0, name: '', since: g.ym(), status: 'vacant' });
    s.unitVer = (s.unitVer || 0) + 1;
    s._unitCache = null; s._unitMulCache = null;
    return { ok: true, id: id, cells: cells.length, cost: cost, left: ind.left - cost, inPlan: !!pb };
  };

  // 惰性构建 + 缓存：线网、城市地形、控规任一变化就重算（一次几十毫秒，只在线网变动时发生）
  UG.unitsOf = function (g) {
    if (!g || !g.city) return [];
    const s = UG.ensure(g);
    if (!s) return [];
    const pv = UG.planV2(g, false);
    const key = (g.netVersion || 0) + '|' + (g.city.geoVer || 0) + '|' + (s.zoningVer || 0) + '|' + (s.unitVer || 0) + '|' +
      (s.standalone ? s.standalone.length : 0) + '|' + (g.city.N || 0) + '|' +
      (pv ? ('rv' + (pv.ver || 1) + ':' + pv.regions.length) : '-') + '|' + (s.unitAdjust ? 1 : 0);
    if (s._unitCache && s._unitCache.key === key) return s._unitCache.list;
    const stands = standaloneList(g);
    const blockStands = new Set();
    for (let i = 0; i < stands.length; i++) for (let k = 0; k < stands[i].cells.length; k++) blockStands.add(stands[i].cells[k]);
    const stationUnits = UG.buildUnits(g, blockStands);
    // 站点单元占掉的格不再给储备单元；独立地块优先于储备单元（玩家圈的地不能被自动吃掉）
    const blockRest = new Set(blockStands);
    for (let i = 0; i < stationUnits.length; i++) for (let k = 0; k < stationUnits[i].cells.length; k++) blockRest.add(stationUnits[i].cells[k]);
    const list = stationUnits.concat(regionUnits(g, blockRest), stands);
    // 顺带缓存「哪些格属于单元」：控规画笔要用它把涂改限制在单元内，避免新旧两套并行
    const cellSet = new Set();
    for (let i = 0; i < list.length; i++) for (let k = 0; k < list[i].cells.length; k++) cellSet.add(list[i].cells[k]);
    s._unitCache = { key: key, list: list, cells: cellSet };
    return list;
  };

  UG.unitSummary = function (g, list) {
    const units = list || UG.unitsOf(g);
    const city = g && g.city;
    let cells = 0, core = 0, cut = 0;
    const byUse = { housing: 0, jobs: 0, mixed: 0, industrial: 0 };
    for (const u of units) {
      cells += u.cellCount; cut += u.cut || 0; byUse[u.use] = (byUse[u.use] || 0) + u.cellCount;
      if (u.ring === 'core') core++;
    }
    // 覆盖率口径用「已建成区」（urbanYear > 0）而不是全图：滁州这类图幅有 3 万平方公里，
    // 拿全图当分母永远显示 0.1%，玩家看不出这套单元到底覆盖了多少城市。
    let open = 0;
    if (city && city.urbanYear) {
      for (let c = 0; c < city.N; c++) if (city.urbanYear[c] > 0) open++;
    }
    return {
      units: units.length,
      stations: new Set(units.map(function (u) { return u.station; }).filter(function (x) { return x; })).size,
      standalone: units.filter(function (u) { return u.kind === 'standalone'; }).length,
      planUnits: units.filter(function (u) { return u.kind === 'plan'; }).length,
      cells: cells, core: core, cut: cut, byUse: byUse, open: open,
      share: open ? cells / open : 0
    };
  };

  // 单元容量倍率查表：给 city.growMonth 逐格用。0 表示该格不在任何单元内（回退旧控规逻辑）。
  // 表按线网/地形/单元版本缓存，命中时 O(1)。
  UG.unitMul = function (g) {
    const city = g && g.city;
    if (!city) return null;
    const s = UG.ensure(g);
    if (!s) return null;
    const N = city.N;
    const key = (g.netVersion || 0) + '|' + (city.geoVer || 0) + '|' + (s.unitVer || 0) + '|' + N + '|' + (s.planVer || 0);
    const old = s._unitMulCache;
    if (old && old.key === key) return old;
    const capR = old && old.capR && old.capR.length === N ? old.capR : new Float32Array(N);
    const capJ = old && old.capJ && old.capJ.length === N ? old.capJ : new Float32Array(N);
    capR.fill(0); capJ.fill(0);
    const list = UG.unitsOf(g);
    // 独立地块建成三年仍没有 1.5 km 内车站时，岗位容量打八折（通勤成本是真实存在的）
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    for (let i = 0; i < list.length; i++) {
      const u = list[i], m = UG.farMul(u.use, u.far), cells = u.cells;
      // 规划即释放一半容量（规划本身会引导开发），建成后补齐：避免「改了容积率但没开工就毫无反应」
      const eff = 0.5 + 0.5 * (u.built || 0);
      let r = 1 + (m.r - 1) * eff;
      let j = 1 + (m.j - 1) * eff;
      // 规划地区：容量向重点地区倾斜（人口总量不变，增长更愿意落在有余量的地方）
      const pb = UG.planBonusAt(g, u.x, u.y);
      if (u.kind === 'standalone') {
        // 规划区外自己圈的地：没有政府整备与配套，人口岗位容量都打八五折。
        // 这条与「距站 1.5 km」是同一政策的两面——城区要有规划，不能靠玩家零散圈地摊大饼。
        if (!pb) { r *= UG.STANDALONE_OUT_MUL; j *= UG.STANDALONE_OUT_MUL; }
        if ((u.built || 0) > 0.99) {
          const st = s.unitState[u.id];
          if (st && st.builtYm != null && ym - st.builtYm >= 36 && nearestStationDist(g, u.x, u.y) > 6.0) {
            j *= UG.STANDALONE_NO_STATION;
          }
        }
      }
      if (pb) {
        const fav = (pb.favUse && pb.favUse === u.use) ? 1.03 : 1;
        r *= pb.popMul * fav;
        j *= pb.jobMul * fav;
      }
      for (let k = 0; k < cells.length; k++) { capR[cells[k]] = r; capJ[cells[k]] = j; }
    }
    s._unitMulCache = { key: key, capR: capR, capJ: capJ };
    return s._unitMulCache;
  };

  // 边界微调（P4）：玩家用画笔在自动划定的单元上加减格。
  // 只记增量（add / del），线网、地形、片区一变，自动划定的主体仍会自己更新，玩家只保留自己的修正。
  // 约束：已进入实施的单元不能改（地已出让/已开工）；单元不能小于 4 格、不能超过 96 格；不能吃别单元的地。
  const adjustOf = function (s, id, create) {
    if (!s.unitAdjust) { if (!create) return null; s.unitAdjust = {}; }
    let a = s.unitAdjust[id];
    if (!a) {
      if (!create) return null;
      a = s.unitAdjust[id] = { add: [], del: [] };
    }
    if (!a.add) a.add = [];
    if (!a.del) a.del = [];
    return a;
  };
  UG.unitAdjustOf = function (g, id) { return adjustOf(UG.ensure(g), id, false); };

  UG.paintUnitEdge = function (g, id, cells, add) {
    const s = UG.ensure(g);
    const city = g && g.city;
    if (!s || !city || !cells || !cells.length) return { ok: true, changed: 0, count: 0 };
    const list = UG.unitsOf(g);
    let u = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === id) { u = list[i]; break; }
    if (!u) return { ok: false, why: '单元不存在', changed: 0 };
    const st = s.unitState[id] || {};
    if (st.status === 'listed' || st.status === 'building' || st.status === 'built') {
      return { ok: false, why: '单元已挂牌或已进入建设，边界不能再改', changed: 0 };
    }
    const others = new Set();
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) continue;
      for (let k = 0; k < list[i].cells.length; k++) others.add(list[i].cells[k]);
    }
    const a = adjustOf(s, id, true);
    const cur = new Set(u.cells);
    let changed = 0, full = false;
    const maxCells = UG.unitMaxCells(g);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (add) {
        if (cur.has(c)) continue;
        if (others.has(c)) continue;                       // 已被别的单元占了
        if (cur.size >= maxCells) { full = true; continue; }
        if (!unitCellOK(city, c)) continue;
        const di = a.del.indexOf(c); if (di >= 0) a.del.splice(di, 1);
        if (a.add.indexOf(c) < 0) a.add.push(c);
        cur.add(c); changed++;
      } else {
        if (!cur.has(c)) continue;
        if (cur.size <= 4) break;                          // 再删就不成单元了
        const ai = a.add.indexOf(c); if (ai >= 0) a.add.splice(ai, 1);
        if (a.del.indexOf(c) < 0) a.del.push(c);
        cur.delete(c); changed++;
      }
    }
    if (!changed) return { ok: true, changed: 0, count: cur.size, full: full };
    s.unitVer = (s.unitVer || 0) + 1;
    s._unitCache = null; s._unitMulCache = null;
    return { ok: true, changed: changed, count: cur.size, full: full };
  };

  // 规划条件：改用途与容积率。容积率上限由枢纽能级决定（Lv1 2.5 → Lv4 4.2）。
  // P1 先允许自由调整（便于验证），P2 再接「每年一次免费、超出付编制费」。
  UG.planUnit = function (g, unitId, patch) {
    const s = UG.ensure(g);
    if (!s) return { ok: false, why: '城市发展未启用' };
    const list = UG.unitsOf(g);
    let u = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === unitId) { u = list[i]; break; }
    if (!u) return { ok: false, why: '单元不存在' };
    const use = patch && patch.use ? patch.use : u.use;
    if (!UNIT_CAP[use]) return { ok: false, why: '用途无效' };
    const cap = UG.unitFarCap(g, u);      // 枢纽能级 + 规划地区的容积率加成
    const raw = patch && patch.far != null ? +patch.far : u.far;
    const far = Math.round(Math.max(1, Math.min(cap, isFinite(raw) ? raw : 1)) * 10) / 10;
    s.unitMeta[unitId] = { use: use, far: far };
    u.use = use; u.far = far;
    s.unitVer = (s.unitVer || 0) + 1;
    if (s._unitCache) {
      const pv2 = UG.planV2(g, false);
      s._unitCache.key = (g.netVersion || 0) + '|' + (g.city.geoVer || 0) + '|' + (s.zoningVer || 0) + '|' + (s.unitVer || 0) + '|' +
        (s.standalone ? s.standalone.length : 0) + '|' + (g.city.N || 0) + '|' +
        (pv2 ? ('rv' + (pv2.ver || 1) + ':' + pv2.regions.length) : '-') + '|' + (s.unitAdjust ? 1 : 0);
    }
    s._unitMulCache = null;
    return { ok: true, use: use, far: far, cap: cap };
  };

  // ---------- 实施：招拍挂 / 政府自持 / 私铁自建 ----------
  UG.UNIT_DEV_BASE = 36;      // 基础建设期（月）：FAR 每 +1 加 12 个月，工业 -6、商业 +6
  UG.UNIT_STATE_COST = 0.9;   // 政府自持按地价的九折出资（省掉招拍挂的溢价）
  UG.UNIT_IND_SPEED = 0.62;   // 工业单元工期系数：快，是工业区能把建成区迅速摊开的原因
  UG.UNIT_RENT = 0.007;       // 政府自持建成后的月租金率（占投入，约 8.4%/年）
  UG.LAND_SHARE = 0.3;
  UG.UNIT_CONTINUE_RATE = 0.004;   // 私铁每月续建费（占拿地价）
  UG.STANDALONE_NO_STATION = 0.8;  // 独立地块建成 3 年仍无 1.5 km 内车站，岗位容量打折        // 出让金里给地铁公司的轨道溢价分成；其余进土地基金

  UG.unitStateOf = function (g, id) {
    const s = UG.ensure(g);
    if (!s) return { status: 'vacant', projectId: null, built: 0 };
    return s.unitState[id] || { status: 'vacant', projectId: null, built: 0 };
  };

  UG.unitPrice = function (g, u) {
    const info = UG.cellLandPrice(g, u.x, u.y) || { price: 400, railMul: 1 };
    const scale = 0.7 + 0.3 * Math.max(1, u.far);          // 容积率越高，地价越高
    const rail = u.kind === 'station' ? (info.railMul || 1) : 0.7;   // 独立地块没有轨道溢价
    const pb = UG.planBonusAt(g, u.x, u.y);
    const planMul = pb ? pb.landMul : 1;                    // 重点规划地区地价更高（也是卖点）
    const pol = UG.macroPolicyOf(g);
    const todMul = (pol && pol.id === 'tod' && u.kind === 'station') ? 1.15 : 1.00;
    return Math.max(900, Math.round((info.price || 400) * u.cellCount * scale * rail * planMul * todMul));
  };

  UG.unitMonths = function (g, u) {
    let m = UG.UNIT_DEV_BASE + 12 * (Math.max(1, u.far) - 1);
    // 工业：钢构厂房、仓库，四个月就能出地面，整个工期比商业办公快得多——建成区扩张也主要靠它
    if (u.use === 'industrial') m = Math.round(m * UG.UNIT_IND_SPEED);
    if (u.use === 'jobs') m += 6;
    const pb = g ? UG.planBonusAt(g, u.x, u.y) : null;
    if (pb) m -= pb.speed;                                  // 重点地区审批与配套跟着规划走，工期更短
    return Math.max(12, Math.round(m));
  };

  const unitProject = function (g, s, u, mode, price, cityId, org) {
    // 政府自持走内部划拨与统筹，前期手续省 6 个月（FAR1.5 约 36 月建成，原 42 偏长）
    const months = UG.unitMonths(g, u) - (mode === 'state' ? 6 : 0);
    const proj = {
      id: 'pj' + (s.nextId++), v5: true, unit: u.id,
      name: u.stationName + (u.kind !== 'station' ? '' : (u.ring === 'core' ? '·核心环' : (u.ring === 'outer' ? '·外围环' : ''))),
      cells: u.cells.slice(), cellCount: u.cellCount, use: u.use, far: u.far,
      totalMonths: months, monthsLeft: months, built: 0, acc: 0,
      ownerType: mode, orgId: org ? org.id : 0, orgName: org ? org.name : (mode === 'state' ? '政府自持' : '市场开发商'),
      price: price, startYm: typeof g.ym === 'function' ? g.ym() : 0, cityId: cityId,
      popPerM: 0, jobsPerM: 0, baseRentM: 0, rentTotal: 0, lastRent: 0
    };
    s.projects.push(proj);
    s.unitState[u.id] = { status: 'building', projectId: proj.id, built: 0 };
    u.status = 'building'; u.project = proj.id; u.built = 0;
    s.unitVer = (s.unitVer || 0) + 1;
    if (s._unitCache) {
      const pv2 = UG.planV2(g, false);
      s._unitCache.key = (g.netVersion || 0) + '|' + (g.city.geoVer || 0) + '|' + (s.zoningVer || 0) + '|' + (s.unitVer || 0) + '|' +
        (s.standalone ? s.standalone.length : 0) + '|' + (g.city.N || 0) + '|' +
        (pv2 ? ('rv' + (pv2.ver || 1) + ':' + pv2.regions.length) : '-') + '|' + (s.unitAdjust ? 1 : 0);
    }
    s._unitMulCache = null;
    return proj;
  };

  // mode: 'state' 政府自持（玩家出资，建成收租）｜'auction' 招拍挂（进挂牌池等竞价）｜'private' 私铁自建
  UG.startUnit = function (g, unitId, mode) {
    const s = UG.ensure(g);
    if (!s) return { ok: false, why: '城市发展未启用' };
    const list = UG.unitsOf(g);
    let u = null;
    for (let i = 0; i < list.length; i++) if (list[i].id === unitId) { u = list[i]; break; }
    if (!u) return { ok: false, why: '单元不存在' };
    const st = UG.unitStateOf(g, unitId);
    if (st.status === 'building') return { ok: false, why: '这个单元正在建设' };
    if (st.status === 'built') return { ok: false, why: '这个单元已经建成' };
    if (st.status === 'listed') return { ok: false, why: '这个单元已在挂牌' };
    const price = UG.unitPrice(g, u);
    const cityId = cityAccountOf(g, u.x, u.y);

    if (mode === 'auction') {
      s.unitState[unitId] = { status: 'listed', projectId: null, built: 0, drops: 0, ask: price, since: g.ym() };
      s.unitVer = (s.unitVer || 0) + 1; s._unitCache = null; s._unitMulCache = null;
      return { ok: true, mode: 'auction', price: price };
    }
    if (mode === 'state') {
      const polR = UG.macroPolicyOf(g);
      const disc = (polR && polR.id === 'renewal') ? 0.90 : 1.00;
      const cost = Math.round(price * UG.UNIT_STATE_COST * disc);
      if (g.econ && !g.econ.isFree()) {
        const chk = checkNegCash(g, cost, cityId);
        if (!chk.ok) return chk;
        g.econ.payFromFunds('todCost', cost, '政府自持开发：' + u.stationName, g.clock, false, chk.cityId);
      }
      const proj = unitProject(g, s, u, 'state', cost, cityId, null);
      if (g.logEvent) g.logEvent({ tag: '规划', title: '政府自持开发：' + u.stationName, desc: '投入 ' + U.fmtMoney(cost) + '，建设期约 ' + proj.totalMonths + ' 个月。' });
      return { ok: true, mode: 'state', price: cost, months: proj.totalMonths };
    }
    if (mode === 'private') {
      let bid = null;
      if (u.privOrgId) {
        const ownOrg = CM.Companies && CM.Companies.get ? CM.Companies.get(g, u.privOrgId) : null;
        if (ownOrg && ownOrg.fin && !ownOrg.fin.distress) {
          const fp = Math.round(price * 1.15);
          if (((ownOrg.fin.cash || 0) + (ownOrg.fin.rnpCredit || 0)) >= fp) {
            bid = { bidderType: 'private', bidderOrgId: ownOrg.id, bidderName: ownOrg.name, premiumPct: 15, finalPrice: fp };
          }
        }
      }
      if (!bid) bid = findPrivateBidder(g, u.x, u.y, price);
      // 兜底：findPrivateBidder 只认「在本片区已有线路」的私铁。新入场或还没开线的公司
      // 也应该能接单元（这正是它们进入新区域的方式），所以没有本地私铁时，按资金规模找一家愿意开的。
      if (!bid || !bid.bidderOrgId) {
        const pool = (CM.Private && CM.Private.orgs ? CM.Private.orgs(g) : [])
          .filter(function (o) { return o && o.fin && !o.fin.distress && ((o.fin.cash || 0) + (o.fin.rnpCredit || 0)) >= price * 1.4; })
          .sort(function (a, b) { return ((b.fin.cash || 0) + (b.fin.rnpCredit || 0)) - ((a.fin.cash || 0) + (a.fin.rnpCredit || 0)); });
        if (pool.length) {
          const o = pool[0];
          bid = { bidderType: 'private', bidderOrgId: o.id, bidderName: o.name, premiumPct: 10, finalPrice: Math.round(price * 1.1) };
        }
      }
      if (!bid || !bid.bidderOrgId) return { ok: false, why: '没有资金充足的私铁愿意接手（需要现金 ≥ 地价 1.4 倍）' };
      const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, bid.bidderOrgId) : null;
      if (!org || !org.fin) return { ok: false, why: '私铁资金状态异常' };
      const rnpAvail = Math.max(0, org.fin.rnpCredit || 0);
      const rnpUsed = Math.min(rnpAvail, bid.finalPrice);
      const cashPay = Math.max(0, bid.finalPrice - rnpUsed);
      if ((org.fin.cash || 0) < cashPay) return { ok: false, why: org.name + ' 可用现金不足' };
      if (rnpUsed > 0) org.fin.rnpCredit = Math.max(0, rnpAvail - rnpUsed);
      org.fin.cash -= cashPay;
      org.fin.devSpent = (org.fin.devSpent || 0) + cashPay;
      if (cashPay > 0) {
        const toCo = Math.round(cashPay * UG.LAND_SHARE);
        s.landFund = (s.landFund || 0) + (cashPay - toCo);
        s.stats.landRevenue = (s.stats.landRevenue || 0) + cashPay;
        s.stats.privateBidTotal = (s.stats.privateBidTotal || 0) + cashPay;
        if (g.econ && !g.econ.isFree()) {
          g.econ.income('commerce', toCo, cityId);
          g.econ.log('commerce', toCo, 'gen', '私铁拿地分成：' + u.stationName, { y: g.clock.y, m: g.clock.m, d: 1 });
        }
      }
      const proj = unitProject(g, s, u, 'private', bid.finalPrice, cityId, org);
      proj.rnpUsed = rnpUsed;
      proj.totalMonths = Math.max(10, Math.round(proj.totalMonths * 0.8));
      proj.monthsLeft = proj.totalMonths;
      if (CM.Private && CM.Private.note) CM.Private.note(g, org, g.ym(), '取得「' + u.stationName + '」开发单元（' + u.cellCount + ' 格），实付 ' + U.fmtMoney(cashPay) + (rnpUsed > 0 ? ('，抵扣 R+P 额度 ' + U.fmtMoney(rnpUsed)) : '') + '。');
      if (g.logEvent) g.logEvent({ tag: '规划', title: org.name + '取得开发单元：' + u.stationName, desc: '溢价 +' + bid.premiumPct + '%，实付 ' + U.fmtMoney(cashPay) + (rnpUsed > 0 ? ('（R+P 抵扣 ' + U.fmtMoney(rnpUsed) + '）') : '') + '。' });
      return { ok: true, mode: 'private', price: cashPay, rnpUsed: rnpUsed, org: org.name, months: proj.totalMonths };
    }
    return { ok: false, why: '未知的实施方式' };
  };

  // 季度竞价：挂牌的单元先问私铁（6.5 格内、资金充足），没人接就按市场概率成交；
  // 流拍三次退回未实施（保住规划条件）。出让金三成给地铁公司作轨道溢价分成，七成进土地基金。
  UG.settleUnitAuctions = function (g) {
    const s = UG.ensure(g);
    if (!s) return { sold: 0, passed: 0 };
    const cyc = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;
    const list = UG.unitsOf(g);
    const byId = new Map();
    for (let i = 0; i < list.length; i++) byId.set(list[i].id, list[i]);
    let sold = 0, passed = 0, changed = false;
    for (const id in s.unitState) {
      const st = s.unitState[id];
      if (!st || st.status !== 'listed') continue;
      const u = byId.get(id);
      if (!u) { delete s.unitState[id]; changed = true; continue; }
      const ask = st.ask || UG.unitPrice(g, u);
      const cityId = cityAccountOf(g, u.x, u.y);
      let org = null, price = ask;
      const bid = findPrivateBidder(g, u.x, u.y, ask);
      if (bid && bid.bidderOrgId) {
        const o = CM.Companies && CM.Companies.get ? CM.Companies.get(g, bid.bidderOrgId) : null;
        if (o && o.fin && (o.fin.cash || 0) >= bid.finalPrice) { org = o; price = bid.finalPrice; }
      }
      if (!org) {
        // 市场开发商：轨道支撑强的单元更好卖
        const polA = UG.macroPolicyOf(g);
        const marketBonus = (polA && polA.id === 'private') ? 0.15 : 0;
        const rail = u.kind === 'station' ? 1.15 : 0.85;
        const p = Math.max(0.1, Math.min(0.92, 0.42 + 0.4 * (cyc - 1) + 0.2 * (rail - 1) + marketBonus));
        if (Math.random() >= p) {
          st.ask = Math.round(ask * 0.85);
          st.drops = (st.drops || 0) + 1;
          passed++;
          changed = true;
          if (st.drops >= 3) { delete s.unitState[id]; }
          continue;
        }
        price = ask;
      }
      if (org) {
        const rnpAvail = Math.max(0, org.fin.rnpCredit || 0);
        const rnpUsed = Math.min(rnpAvail, price);
        const cashPay = Math.max(0, price - rnpUsed);
        if (rnpUsed > 0) org.fin.rnpCredit = Math.max(0, rnpAvail - rnpUsed);
        org.fin.cash -= cashPay;
        org.fin.devSpent = (org.fin.devSpent || 0) + cashPay;
        s.stats.privateBidTotal = (s.stats.privateBidTotal || 0) + cashPay;
        price = cashPay;
        if (CM.Private && CM.Private.note) CM.Private.note(g, org, g.ym(), '优先竞得开发单元「' + u.stationName + '」（' + u.cellCount + ' 格），实付 ' + U.fmtMoney(cashPay) + (rnpUsed > 0 ? ('，抵扣 R+P ' + U.fmtMoney(rnpUsed)) : '') + '。');
      }
      const toCo = Math.round(price * UG.LAND_SHARE);
      s.landFund = (s.landFund || 0) + (price - toCo);
      if (g.econ && !g.econ.isFree()) {
        g.econ.income('commerce', toCo, cityId);
        g.econ.log('commerce', toCo, 'gen', '土地出让分成：' + u.stationName, { y: g.clock.y, m: g.clock.m, d: 1 });
      }
      unitProject(g, s, u, org ? 'private' : 'market', price, cityId, org);
      sold++;
      changed = true;
      if (g.logEvent) g.logEvent({ tag: '规划', title: (org ? org.name + '竞得' : '土地出让成交') + '：' + u.stationName, desc: '成交 ' + U.fmtMoney(price) + '，其中 ' + U.fmtMoney(toCo) + ' 为轨道溢价分成，' + U.fmtMoney(price - toCo) + ' 进土地基金。' });
    }
    if (changed) { s.unitVer = (s.unitVer || 0) + 1; s._unitCache = null; s._unitMulCache = null; }
    return { sold: sold, passed: passed };
  };

  // 月度推进：建设进度受城市景气影响，建成后政府自持开始收租
  UG.advanceUnits = function (g) {
    const s = UG.ensure(g);
    if (!s || !s.unitState) return;
    const cyc = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;
    const step = cyc < 0.9 ? 0.7 : (cyc > 1.1 ? 1.15 : 1);
    let changed = false;
    for (const id in s.unitState) {
      const st = s.unitState[id];
      if (!st || st.status !== 'building') continue;
      let p = null;
      for (let i = 0; i < s.projects.length; i++) if (s.projects[i].id === st.projectId) { p = s.projects[i]; break; }
      if (!p) { st.status = 'built'; st.built = 1; changed = true; continue; }
      // 私铁项目每月要付续建费；资金链断了就停工（烂尾），政府可纾困接管或收回
      if (p.ownerType === 'private' && (p.monthsLeft || 0) > 0) {
        const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, p.orgId) : null;
        const need = Math.round((p.price || 0) * UG.UNIT_CONTINUE_RATE);
        if (!org || !org.fin || (org.fin.cash || 0) < need) {
          st.status = 'stalled'; st.stallReason = org ? '资金链断裂' : '公司已不存在';
          p.stallReason = st.stallReason;
          changed = true;
          if (g.logEvent) g.logEvent({ tag: '规划', title: '开发停工：' + (p.name || id), desc: (org ? org.name : '开发方') + ' 无力支付续建费，工地停摆。可政府纾困接管或收回重挂。' });
          continue;
        }
        org.fin.cash -= need;
        org.fin.devSpent = (org.fin.devSpent || 0) + need;
      }
      if ((p.monthsLeft || 0) > 0) {
        p.acc = (p.acc || 0) + step;
        while (p.acc >= 1 && p.monthsLeft > 0) { p.acc -= 1; p.monthsLeft--; }
      }
      p.built = 1 - Math.max(0, p.monthsLeft || 0) / Math.max(1, p.totalMonths);
      st.built = p.built;
      changed = true;
      if ((p.monthsLeft || 0) <= 0) {
        st.status = 'built'; st.built = 1; p.built = 1; st.builtYm = typeof g.ym === 'function' ? g.ym() : 0;
        if (g.logEvent) g.logEvent({ tag: '规划', title: '开发单元建成：' + (p.name || id), desc: p.cellCount + ' 格 · ' + p.use + ' · 容积率 ' + p.far.toFixed(1) + '，容量开始释放。' });
      }
    }
    const polRent = UG.macroPolicyOf(g);
    const rentMul = (polRent && polRent.id === 'renewal') ? 1.20 : 1.00;
    for (const id in s.unitState) {
      const st = s.unitState[id];
      if (!st || st.status !== 'built') continue;
      let p = null;
      for (let i = 0; i < s.projects.length; i++) if (s.projects[i].id === st.projectId) { p = s.projects[i]; break; }
      if (!p) continue;
      if (p.ownerType === 'state') {
        const rent = Math.round((p.price || 0) * UG.UNIT_RENT * cyc * rentMul);
        p.lastRent = rent; p.rentTotal = (p.rentTotal || 0) + rent;
        s.stats.todRentTotal = (s.stats.todRentTotal || 0) + rent;
        if (g.econ && !g.econ.isFree()) g.econ.income('commerce', rent, p.cityId);
      } else if (p.ownerType === 'private' && p.orgId != null) {
        const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, p.orgId) : null;
        if (org && org.fin) {
          const rent = Math.round((p.price || 0) * UG.UNIT_RENT * 1.25 * cyc * rentMul);
          p.lastRent = rent; p.rentTotal = (p.rentTotal || 0) + rent;
          org.fin.devRentTotal = (org.fin.devRentTotal || 0) + rent;
          org.fin.lastDevRent = rent;
        }
      }
    }
    if (changed) { s.unitVer = (s.unitVer || 0) + 1; s._unitMulCache = null; }
  };

  // 私铁站域自动开发（v5.39）：私铁周边站的 vacant 单元默认由该私铁自主分批启动开发（享工期/租金加成，若有 R+P 额度优先抵扣）
  UG.tickPrivateUnits = function (g) {
    const s = UG.ensure(g);
    if (!s || !CM.Private || !CM.Private.enabled || !CM.Private.enabled(g)) return 0;
    const orgs = CM.Private.orgs ? CM.Private.orgs(g) : [];
    if (!orgs.length) return 0;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const pol = UG.macroPolicyOf(g);
    const gapMonths = (pol && pol.id === 'private') ? 2 : 3;
    const list = UG.unitsOf(g);
    const pv = UG.planV2(g, false);
    let started = 0;
    for (const org of orgs) {
      if (!org || !org.fin || org.fin.distress) continue;
      const last = s.privAutoLastYm['u:' + org.id] == null ? -999 : s.privAutoLastYm['u:' + org.id];
      if (ym - last < gapMonths) continue;
      // 仅挑选归属该私铁站域、且尚未开发的单元
      const cand = list.filter(function (u) {
        return u && u.privOrgId === org.id && u.status === 'vacant';
      });
      if (!cand.length) continue;
      // 优先片区内与核心环
      cand.sort(function (a, b) {
        return ((b.inRegion ? 1 : 0) - (a.inRegion ? 1 : 0)) || ((b.ring === 'core' ? 1 : 0) - (a.ring === 'core' ? 1 : 0)) || (b.cellCount - a.cellCount);
      });
      const u = cand[0];
      const price = UG.unitPrice(g, u);
      const rnp = Math.max(0, org.fin.rnpCredit || 0);
      const cashNeed = Math.max(0, Math.round(price * 1.15) - rnp);
      // 留足现金安全垫（至少保留 25% 或 3000 万）
      if ((org.fin.cash || 0) - cashNeed < Math.max(3000, (org.fin.cash || 0) * 0.25)) continue;
      // 若在玩家划定的片区内，自动遵循该片区的新城类型默认用途
      if (u.inRegion && pv && pv.regions && pv.regions[u.regionId]) {
        const dirObj = UG.planDirOf(pv.regions[u.regionId].dir);
        if (dirObj && dirObj.favUse) UG.planUnit(g, u.id, { use: dirObj.favUse });
      }
      const r = UG.startUnit(g, u.id, 'private');
      if (r && r.ok) {
        s.privAutoLastYm['u:' + org.id] = ym;
        started++;
      }
    }
    return started;
  };

  // 私铁站体 TOD 自主升级与玩家代控股私铁建 TOD
  UG.privStationTodOwner = function (g, sid) {
    if (!g || !g.net || !g.net.stations || !g.net.stations[sid] || !CM.Companies || !CM.Metro) return null;
    const ls = CM.Metro.stationLines(g.net, sid) || [];
    const seen = new Set();
    let best = null;
    for (const lid of ls) {
      const L = g.net.lines[lid];
      if (!L || L.rail || CM.Metro.isBus(L)) continue;
      const cid = L.owner != null ? L.owner : CM.Companies.lineCo(L);
      if (seen.has(cid)) continue;
      seen.add(cid);
      const co = CM.Companies.get(g, cid);
      if (!co || (co.kind !== 'private' && co.kind !== 'state_rail')) continue;
      const eq = CM.Companies.ensureEquity ? CM.Companies.ensureEquity(co) : (co.equity || { govPct: 0 });
      const govPct = eq.govPct || 0;
      const controlled = govPct >= 51;
      if (!best || (controlled && !best.controlled) || (controlled === best.controlled && govPct > best.govPct)) {
        best = { org: co, govPct: govPct, held: govPct > 0, controlled: controlled };
      }
    }
    return best;
  };

  UG.privStationTodCost = function (g, sid, nextLv) {
    const st = g && g.net && g.net.stations && g.net.stations[sid];
    if (!st || !CM.TOD || !CM.Metro) return 0;
    const curLv = st.tod || 0;
    const hub = (CM.Metro.stationLines(g.net, sid) || []).length >= 2;
    const y = (g.clock && g.clock.y) || 2020;
    return Math.round(Math.max(0, CM.TOD.cost(nextLv, y, st.size, hub) - CM.TOD.cost(curLv, y, st.size, hub)) * 0.85);
  };

  UG.tickPrivateStationTod = function (g, onlyOrgId) {
    if (!g || !g.net || !g.net.stations || !CM.Private || !CM.Private.orgs || !CM.TOD || !CM.Metro) return 0;
    const s = UG.ensure(g);
    const orgs = CM.Private.orgs(g);
    if (!orgs.length) return 0;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const y = (g.clock && g.clock.y) || 2020;
    const pol = UG.macroPolicyOf ? UG.macroPolicyOf(g) : null;
    const gapMonths = (pol && pol.id === 'private') ? 2 : 3;
    const privMul = (CM.Clearing && CM.Clearing.PRIV_TOD_MUL) || 1.45;
    let upgraded = 0;

    // 预建 O(S) 站线表、客流表与按公司分桶的候选站点，避免 O(Orgs × Stations × Segments)
    const stLines = buildStationLineMap(g);
    const flowMap = UG.stationFlowMap(g);
    const lineCo = CM.Companies && CM.Companies.lineCo;
    const orgSts = new Map(), orgSug = new Map();
    for (const sid in g.net.stations) {
      const st = g.net.stations[sid];
      if (!st) continue;
      if ((st.tod || 0) >= 3) { if (st.todSuggest) delete st.todSuggest; continue; }
      if (st.rail || CM.Metro.isVirt(st)) continue;
      const ls = stLines.get(sid);
      if (!ls || !ls.length) continue;
      let hasNonBus = false;
      const seenCo = new Set();
      for (let i = 0; i < ls.length; i++) {
        const L = g.net.lines[ls[i]];
        if (!L || L.rail || CM.Metro.isBus(L)) continue;
        hasNonBus = true;
        const ow = L.owner != null ? L.owner : (lineCo ? lineCo(L) : 0);
        if (seenCo.has(ow)) continue;
        seenCo.add(ow);
        let arr = orgSts.get(ow);
        if (!arr) { arr = []; orgSts.set(ow, arr); }
        arr.push(sid);
      }
      if (!hasNonBus) continue;
      if (st.todSuggest && st.todSuggest.orgId != null) {
        let ss = orgSug.get(st.todSuggest.orgId);
        if (!ss) { ss = new Set(); orgSug.set(st.todSuggest.orgId, ss); }
        ss.add(sid);
      }
    }

    for (const org of orgs) {
      if (!org || !org.fin || org.fin.distress) continue;
      if (onlyOrgId != null && org.id !== onlyOrgId) continue;
      const last = s.privAutoLastYm['tod:' + org.id] == null ? -999 : s.privAutoLastYm['tod:' + org.id];
      const suggested = orgSug.get(org.id);
      const hasSug = !!(suggested && suggested.size);
      if (onlyOrgId != null) {
        if (!hasSug) continue;
      } else if (!hasSug && ym - last < gapMonths) continue;
      const candSids = (onlyOrgId != null || ym - last < gapMonths) ? Array.from(suggested) : (orgSts.get(org.id) || []);
      let best = null;
      for (let ci = 0; ci < candSids.length; ci++) {
        const sid = candSids[ci];
        const st = g.net.stations[sid];
        if (!st || st.rail) continue;
        const curLv = st.tod || 0;
        if (curLv >= 3) continue;
        const ls = stLines.get(sid);
        if (!ls || !ls.length) continue;
        const nextLv = curLv === 0 ? 1 : curLv + 1;
        const hub = ls.length >= 2;
        const flow = flowMap.get(sid) || 0;
        const netOf = function (lv) {
          return CM.TOD.stationDaily(lv, flow, hub, y, g) * 30.4 * privMul - CM.TOD.stationCost(lv, y, st.size, hub) * 30.4;
        };
        const gainM = netOf(nextLv) - (curLv ? netOf(curLv) : 0);
        if (!(gainM > 0)) continue;
        const cost = Math.round(Math.max(0, CM.TOD.cost(nextLv, y, st.size, hub) - CM.TOD.cost(curLv, y, st.size, hub)) * 0.85);
        if (!(cost > 0)) continue;
        const paybackYears = cost / (gainM * 12);
        if (paybackYears > (hub ? 16 : 12)) continue;
        const cash = org.fin.cash || 0;
        const downPay = Math.round(cost * 0.30);
        const loanNeed = Math.max(0, cost - downPay);
        const canCash = (cash - cost >= Math.max(2000, cash * 0.25));
        const canLoan = !canCash && CM.Private && CM.Private.creditRoom && CM.Private.creditRoom(g, org) >= loanNeed && (cash - downPay >= 1500);
        if (!canCash && !canLoan) continue;
        const roi = gainM / cost;
        if (!best || roi > best.roi) best = { sid: sid, st: st, nextLv: nextLv, cost: cost, gainM: gainM, roi: roi, useLoan: canLoan, downPay: downPay, loanNeed: loanNeed };
      }
      if (!best) continue;
      if (best.useLoan && CM.Private && CM.Private.borrow) {
        const br = CM.Private.borrow(g, org, 'tod', best.loanNeed, { name: 'TOD 物业开发贷：' + best.st.name });
        if (!br || !br.ok) continue;
      }
      org.fin.cash = (org.fin.cash || 0) - best.cost;
      org.fin.todSpent = (org.fin.todSpent || 0) + best.cost;
      org.fin.todBuilt = (org.fin.todBuilt || 0) + 1;
      best.st.tod = best.nextLv;
      best.st.privTodOrg = org.id;
      delete best.st.todSuggest;
      s.privAutoLastYm['tod:' + org.id] = ym;
      g.rev = (g.rev || 0) + 1;
      upgraded++;
      const lvName = (CM.TOD.LEVELS[best.nextLv] && CM.TOD.LEVELS[best.nextLv].name) || (best.nextLv + ' 级');
      const finDesc = best.useLoan ? ('（首付 ' + U.fmtMoney(best.downPay) + ' + TOD 开发贷 ' + U.fmtMoney(best.loanNeed) + '）') : ('，投入 ' + U.fmtMoney(best.cost));
      if (CM.Private.note) CM.Private.note(g, org, ym, '自主建设站体 TOD「' + best.st.name + '」升至 ' + lvName + finDesc + '。');
      if (g.logEvent) g.logEvent({
        tag: '规划',
        title: org.name + ' 自主建设站体 TOD：' + best.st.name,
        desc: '将车站商业升级至「' + lvName + '」' + finDesc + '，预计月增净收益约 ' + U.fmtMoney(best.gainM) + '。',
      });
    }
    return upgraded;
  };

  // 站体 TOD：任意持股可向运营公司「建议」（由公司 AI 按自身资金与回报决定）；持股 ≥51% 可「强制」直接指令
  UG.buildPrivStationTod = function (g, sid, opts) {
    const st = g && g.net && g.net.stations && g.net.stations[sid];
    if (!st || !CM.TOD || !CM.Metro) return { ok: false, why: '车站不存在' };
    if (CM.Metro.isVirt(st) || CM.Metro.isBusStation(g.net, sid, st)) return { ok: false, why: '公交站/虚拟节点不支持站体 TOD' };
    const ls = CM.Metro.stationLines(g.net, sid) || [];
    if (!ls.length) return { ok: false, why: '车站尚未接入运营线路' };
    const curLv = st.tod || 0;
    if (curLv >= 3) return { ok: false, why: '已达最高级站城一体开发' };
    const info = UG.privStationTodOwner(g, sid);
    if (!info || !(info.govPct > 0)) return { ok: false, why: '需持有运营该站的私铁/国铁股份：任意持股可向公司建议，持股 ≥51% 可强制指令' };
    const mode = (opts && opts.mode === 'suggest') ? 'suggest' : (info.controlled ? 'force' : 'suggest');
    if (mode === 'suggest') {
      if (info.controlled && opts && opts.mode === 'suggest') {
        // 控股时也可选择先建议；直接按强制流程更快，这里仍走公司 AI 评估
      }
      st.todSuggest = { orgId: info.org.id, ym: (typeof g.ym === 'function' ? g.ym() : 0) };
      let built = false;
      try { built = UG.tickPrivateStationTod(g, info.org.id) > 0 && (st.tod || 0) > curLv; } catch (e) { console.error(e); }
      if ((st.tod || 0) > curLv) {
        return { ok: true, suggested: true, built: true, level: st.tod, org: info.org };
      }
      return { ok: true, suggested: true, built: false, level: curLv, org: info.org,
        why: '已向【' + info.org.name + '】建议建设 TOD，公司会按自身资金与回报自行评估（私铁 AI 仍会自主开发绝大多数站点）' };
    }
    if (!info.controlled) return { ok: false, why: '需持股 ≥51% 才能强制指令建 TOD；当前持股 ' + info.govPct + '% 可先向公司建议' };
    const nextLv = curLv === 0 ? 1 : curLv + 1;
    const cost = UG.privStationTodCost(g, sid, nextLv);
    const payer = (opts && opts.payer === 'gov') ? 'gov' : 'org';
    const org = info.org;
    if (payer === 'org') {
      org.fin = org.fin || { cash: 0 };
      if ((org.fin.cash || 0) < cost) return { ok: false, why: org.name + ' 现金不足：需要 ' + U.fmtMoney(cost) };
      org.fin.cash -= cost;
      org.fin.todSpent = (org.fin.todSpent || 0) + cost;
    } else {
      if (g.econ && !g.econ.isFree()) {
        if (!g.econ.canAfford(cost)) return { ok: false, why: '公营一般资金不足：需要 ' + U.fmtMoney(cost) };
        g.econ.spend('todCost', cost);
        g.econ.log('todCost', -cost, 'gen', '代控股私铁建 TOD：' + st.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
      }
    }
    st.tod = nextLv;
    st.privTodOrg = org.id;
    org.fin = org.fin || { cash: 0 };
    org.fin.todBuilt = (org.fin.todBuilt || 0) + 1;
    g.rev = (g.rev || 0) + 1;
    const lvName = (CM.TOD.LEVELS[nextLv] && CM.TOD.LEVELS[nextLv].name) || (nextLv + ' 级');
    if (g.logEvent) g.logEvent({
      tag: '规划',
      title: (payer === 'gov' ? '代控股公司建站体 TOD：' : ('指令 ' + org.name + ' 建站体 TOD：')) + st.name,
      desc: (payer === 'gov' ? '公营出资 ' : (org.name + ' 出资 ')) + U.fmtMoney(cost) + '，升至「' + lvName + '」。',
    });
    return { ok: true, level: nextLv, cost: cost, org: org, payer: payer };
  };

  // 烂尾处置：政府纾困接管（付剩余续建费的 1.2 倍），或收回重挂（单元退回未实施）
  UG.rescueUnit = function (g, unitId) {
    const s = UG.ensure(g);
    if (!s) return { ok: false, why: '城市发展未启用' };
    const st = s.unitState[unitId];
    if (!st || st.status !== 'stalled') return { ok: false, why: '这个单元没有停工' };
    let p = null;
    for (let i = 0; i < s.projects.length; i++) if (s.projects[i].id === st.projectId) { p = s.projects[i]; break; }
    if (!p) return { ok: false, why: '找不到在建项目' };
    const left = Math.max(0, p.monthsLeft || 0);
    const cost = Math.round((p.price || 0) * UG.UNIT_CONTINUE_RATE * left * 1.2);
    if (g.econ && !g.econ.isFree()) {
      const chk = checkNegCash(g, cost, p.cityId);
      if (!chk.ok) return chk;
      g.econ.payFromFunds('todCost', cost, '烂尾纾困：' + (p.name || unitId), g.clock, false, chk.cityId);
    }
    p.ownerType = 'state';
    p.orgName = '政府接管';
    p.orgId = 0;
    delete p.stallReason;
    st.status = 'building';
    delete st.stallReason;
    s.unitVer = (s.unitVer || 0) + 1; s._unitCache = null; s._unitMulCache = null;
    if (g.logEvent) g.logEvent({ tag: '规划', title: '政府纾困接管：' + (p.name || unitId), desc: '支付 ' + U.fmtMoney(cost) + ' 续建，剩余 ' + left + ' 个月。' });
    return { ok: true, cost: cost, monthsLeft: left };
  };

  UG.abandonUnit = function (g, unitId) {
    const s = UG.ensure(g);
    if (!s) return { ok: false, why: '城市发展未启用' };
    const st = s.unitState[unitId];
    if (!st) return { ok: false, why: '单元没有实施记录' };
    if (st.status === 'built') return { ok: false, why: '已建成的单元不能收回' };
    const pid = st.projectId;
    if (pid) s.projects = s.projects.filter(function (x) { return x.id !== pid; });
    delete s.unitState[unitId];
    s.unitVer = (s.unitVer || 0) + 1; s._unitCache = null; s._unitMulCache = null;
    if (g.logEvent) g.logEvent({ tag: '规划', title: '收回开发单元：' + unitId, desc: '项目终止，地块退回未实施（此前投入不予退还）。' });
    return { ok: true };
  };

  // ---------- 车站商业等级：由周边单元建成度自动决定 ----------
  // 运营车站自带站内商业（1 级：广告与便利店）；周边开发单元建成后升到商业街、站城一体。
  // 玩家不再逐站点击投资——投入已经体现在土地开发里，这里只读结果。
  UG.TOD_BASE = 1;
  UG.TOD_L2 = 12;      // 二级门槛：单元「格数 × 容积率 × 已建成 × 用途权重」合计
  UG.TOD_L3 = 45;      // 实测 35 太松（两环全建成 + FAR4 就到顶），提到 45：三级要真正的大站城一体
  UG.TOD_W = { jobs: 1.3, mixed: 1.15, housing: 1, industrial: 0.85 };

  UG.todPotential = function (g, sid) {
    const list = UG.unitsOf(g);
    let pot = 0, hasWork = false;
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      if (u.station !== sid) continue;
      pot += u.cellCount * u.far * (u.built || 0) * (UG.TOD_W[u.use] || 1);
      if (u.use === 'jobs' || u.use === 'mixed') hasWork = true;
    }
    return { pot: pot, hasWork: hasWork };
  };

  UG.todLevelFor = function (g, sid) {
    const p = UG.todPotential(g, sid);
    if (p.pot >= UG.TOD_L3 && p.hasWork) return 3;
    if (p.pot >= UG.TOD_L2) return 2;
    return UG.TOD_BASE;
  };

  // 每月调用：只升不降、且每月最多升一级（商业空间建成后不会凭空消失，衰退留给后续评估）
  UG.refreshTodLevels = function (g) {
    if (!g || !g.net || !g.net.stations) return 0;
    let n = 0;
    for (const id in g.net.stations) {
      const st = g.net.stations[id];
      if (!st || st.rail) continue;
      const target = UG.todLevelFor(g, id), cur = st.tod || 0;
      if (target > cur) { st.tod = Math.min(target, cur + 1); n++; }
      else if (!cur) { st.tod = UG.TOD_BASE; n++; }
    }
    return n;
  };

  // ================== 规划层（v5）：五年案定方向 / 三年案做延伸 ==================
  // 城市开发分两层：
  //   规划层 —— 唯一使用框选与画笔的地方。五年案（60 月）定方向并圈出重点地区；
  //             三年案（36 月）只能落在五年地区内做延伸。两者都是硬锁：到期才能重编。
  //   项目层 —— 开发单元与实施，全部走列表/卡片，不再画图。
  // 规划只改「容量分布与土地条件」，全市人口总量仍按曲线走，与旧控规口径一致。
  UG.PLAN_BIG_MONTHS = 60;
  UG.PLAN_SMALL_MONTHS = 36;
  UG.PLAN_BIG_SHARE = 0.10;        // 五年地区上限：已建成区的 10%（按既定方案）
  UG.PLAN_BIG_MAX = 400;           // 绝对上限（小图防圈穿）
  UG.PLAN_MIN_CELLS = 16;          // 太小不叫「重点地区」
  UG.PLAN_SMALL_SHARE = 0.40;      // 三年地区上限：五年地区的 40%
  UG.PLAN_DECAY_BIG = 0.02;        // 五年案过期未续编：每月 −2%，最低保留 50%
  UG.PLAN_DECAY_SMALL = 0.04;      // 三年案过期未续编：每月 −4%，直到归零
  UG.PLAN_STANDALONE_COST = 0.6;   // 重点地区内圈独立地块，指标打六折

  UG.MACRO_POLICIES = [
    { id: 'tod', name: 'TOD 紧凑集约', tag: '容积率 +0.5 · 地价 +15%', desc: '站域开发单元容积率上限 +0.5、站域地价 ×1.15，鼓励沿轨交建设高密都市核。' },
    { id: 'expand', name: '产城新区外扩', tag: '整备 −20% · 解锁 +2 年', desc: '片区整备费 −20%，轨交提前解锁新区窗口 +2 年，本轮片区总规模上限 ×1.20。' },
    { id: 'private', name: '民营资本招商', tag: '竞拍半径 1.8km · 溢价 +10%', desc: '私铁优先竞拍半径扩至 11 格、溢价 +10%、自主开发提速，市场土拍成交率 +15%。' },
    { id: 'renewal', name: '老城有机更新', tag: '租金 +20% · 自持 −10%', desc: '已建成自持/TOD 物业月租 +20%，政府自持开发建造成本 −10%。' },
  ];
  UG.MACRO_POLICY_COOLDOWN = 36;
  UG.macroPolicyOf = function (g) {
    const s = g && g.urbanGrowth;
    const id = s && s.macroPolicy && s.macroPolicy.id;
    return UG.MACRO_POLICIES.find(function (p) { return p.id === id; }) || null;
  };
  UG.setMacroPolicy = function (g, policyId) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用城市发展' };
    const meta = UG.MACRO_POLICIES.find(function (p) { return p.id === policyId; });
    if (!meta) return { ok: false, why: '未知的宏观战略' };
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const cur = s.macroPolicy;
    if (cur && cur.id === policyId) return { ok: false, why: '当前已启用「' + meta.name + '」' };
    if (cur && cur.sinceYm != null && (ym - cur.sinceYm) < UG.MACRO_POLICY_COOLDOWN) {
      const left = UG.MACRO_POLICY_COOLDOWN - (ym - cur.sinceYm);
      return { ok: false, why: '战略切换冷却中，还需 ' + left + ' 个月' };
    }
    s.macroPolicy = { id: policyId, sinceYm: ym };
    s.unitVer = (s.unitVer || 0) + 1;
    s._unitMulCache = null;
    UG.updateLandPrices(g);
    if (g.logEvent) g.logEvent({ tag: '规划', title: '切换城市战略：' + meta.name, desc: meta.desc });
    return { ok: true, policy: meta };
  };

  UG.PLAN_DIR_KEYS = ['residential', 'cbd', 'industrial', 'mixed'];
  UG.PLAN_DIRS = {
    residential: { name: '居住新城', tag: '住宅导向', popMul: 1.08, jobMul: 1.00, landMul: 1.04, favUse: 'housing', color: '#2563eb' },
    cbd:         { name: '商务金融区', tag: '高地价商办', popMul: 1.00, jobMul: 1.08, landMul: 1.12, favUse: 'jobs', color: '#d97706' },
    industrial:  { name: '产业经开区', tag: '研发制造', popMul: 1.00, jobMul: 1.07, landMul: 1.02, favUse: 'industrial', color: '#475569' },
    mixed:       { name: '产城综合区', tag: '职住均衡', popMul: 1.04, jobMul: 1.04, landMul: 1.06, favUse: 'mixed', color: '#0f7f5c' },
  };
  // 旧存档方向别名平滑映射，确保已有存档与回归脚本 100% 兼容
  UG.PLAN_DIRS.growth = UG.PLAN_DIRS.residential;
  UG.PLAN_DIRS.industry = UG.PLAN_DIRS.industrial;
  UG.PLAN_DIRS.transit = UG.PLAN_DIRS.cbd;
  UG.PLAN_DIRS.renewal = UG.PLAN_DIRS.mixed;
  UG.PLAN_DIRS.green = UG.PLAN_DIRS.mixed;
  UG.planDirOf = function (dir) { return UG.PLAN_DIRS[dir] || UG.PLAN_DIRS.mixed; };
  UG.PLAN_TIERS = {
    // 年度指标包按既定方案：五年 +6/+14、三年 +3/+5；强度档对应一次性财政投入倍率。
    big: [{ farAdd: 0.3, indic: 6, investMul: 1 }, { farAdd: 0.6, indic: 14, investMul: 2 }],
    small: [{ farAdd: 0.2, indic: 3, investMul: 0.8 }, { farAdd: 0.2, indic: 5, investMul: 1.2 }]
  };
  UG.PLAN_INVEST_PER_CELL = 20;    // 编制一次性财政投入：万元/格（乘档位倍率与成本指数）

  // ================= 五年大方案 v2（多片区 / 重点片区 / 30 月评审） =================
  // 设计原则（用户强调）：一切要能看见「建成区变大」。片区加成最终必须落到
  // city.growMonth 的容量（capR/capJ）上，人口岗位才会往片区里落、street/urbanYear 才会长。
  // 分档口径取国务院城市规模分类（城区常住人口）；本作用全图人口近似，编制时锁档，周期内不漂移。
  UG.CITY_TIERS = [
    { id: 'small',  name: '小城市',     pop: 0,        regions: 1, key: 1, regionShare: 0.22, totalShare: 0.25, regionBase: 220,  regionMax: 600,  unitMax: 120, unitRAdd: 0 },
    { id: 'mid',    name: '中等城市',   pop: 500000,   regions: 2, key: 1, regionShare: 0.20, totalShare: 0.36, regionBase: 320,  regionMax: 900,  unitMax: 144, unitRAdd: 0.3 },
    { id: 'large2', name: 'Ⅱ型大城市', pop: 1000000,  regions: 3, key: 2, regionShare: 0.18, totalShare: 0.42, regionBase: 480,  regionMax: 1400, unitMax: 180, unitRAdd: 0.6 },
    { id: 'large1', name: 'Ⅰ型大城市', pop: 3000000,  regions: 4, key: 2, regionShare: 0.16, totalShare: 0.46, regionBase: 680,  regionMax: 2000, unitMax: 220, unitRAdd: 0.9 },
    { id: 'mega',   name: '特大城市',   pop: 5000000,  regions: 5, key: 3, regionShare: 0.15, totalShare: 0.50, regionBase: 920,  regionMax: 2800, unitMax: 260, unitRAdd: 1.2 },
    { id: 'super',  name: '超大城市',   pop: 10000000, regions: 6, key: 4, regionShare: 0.14, totalShare: 0.54, regionBase: 1250, regionMax: 3600, unitMax: 320, unitRAdd: 1.5 }
  ];
  UG.REGION_MIN_CELLS = 16;        // 小于 16 格不算一个片区
  UG.REGION_REVIEW_MONTHS = 30;    // 重点片区 2.5 年评审一次，不手动取消就默认续
  UG.REGION_RENEW_MUL = 0.92;      // 每次续期加成 ×0.92，保底 0.40
  UG.REGION_RENEW_FLOOR = 0.40;
  UG.REGION_CAP_MUL = { main: 1.10, key: 1.20 };   // 片区整体容量倍率（保证不划单元也往片区长）
  UG.REGION_INDIC = { main: 4, key: 8 };           // 片区每年带来的新增建设用地指标点
  UG.CITY_TIER_OF = function (city) {
    const pop = city && city.totals ? city.totals().pop : 0;
    let t = UG.CITY_TIERS[0];
    for (const x of UG.CITY_TIERS) if (pop >= x.pop) t = x;
    return {
      id: t.id, name: t.name, pop: Math.round(pop), regions: t.regions, key: t.key,
      regionShare: t.regionShare, totalShare: t.totalShare,
      regionBase: t.regionBase, regionMax: t.regionMax,
      unitMax: t.unitMax, unitRAdd: t.unitRAdd
    };
  };
  // 建成区格数（street=1 的格子）：片区规模上限与达标验收都以它为基数
  UG.builtCells = function (city) {
    if (!city || !city.street) return 0;
    let n = 0;
    for (let c = 0; c < city.N; c++) if (city.street[c]) n++;
    return n;
  };
  // 可用陆地格数（非山地/水域/公园/机场/地标且陆地占比 >= 0.35），国内外城市均按同一尺度折算
  UG.usableLandCells = function (city) {
    if (!city || !city.N) return 0;
    const key = city.N + ':' + (city.geoVer || 0);
    if (city._ugLandCells && city._ugLandCells.key === key) return city._ugLandCells.n;
    let n = 0;
    const luArr = city.lu, lfArr = city.landFrac;
    for (let c = 0; c < city.N; c++) {
      if (lfArr && lfArr[c] < 0.35) continue;
      const lu = luArr ? luArr[c] : 0;
      if (lu === 5 || lu === 7 || lu === 8 || lu === 9 || lu === 10) continue;
      n++;
    }
    city._ugLandCells = { key: key, n: n };
    return n;
  };
  UG.regionCapCells = function (g, tier) {
    const city = g && g.city; if (!city) return 0;
    const T = tier || UG.CITY_TIER_OF(city);
    const built = Math.max(200, UG.builtCells(city));
    const land = Math.max(built, UG.usableLandCells(city));
    const raw = Math.min(T.regionMax || 1500, Math.max(T.regionBase || 220, Math.round(built * T.regionShare)));
    const landCap = Math.max(UG.REGION_MIN_CELLS * 2, Math.round(land * 0.18));
    return Math.max(UG.REGION_MIN_CELLS * 2, Math.min(raw, landCap));
  };
  UG.planTotalCapCells = function (g, tier) {
    const city = g && g.city; if (!city) return 0;
    const T = tier || UG.CITY_TIER_OF(city);
    const regCap = UG.regionCapCells(g, T);
    const built = Math.max(200, UG.builtCells(city));
    const land = Math.max(built, UG.usableLandCells(city));
    const raw = Math.max(Math.round(regCap * Math.max(1.5, T.regions * 0.65)), Math.round(built * T.totalShare));
    const hardMax = Math.min(regCap * Math.max(1, T.regions), Math.max(regCap, Math.round(land * 0.45)));
    return Math.max(regCap, Math.min(raw, hardMax));
  };
  // 五年大方案（s.planV2）：惰性创建；旧档的 s.plans.big 折成一个片区，保证老存档读得出来
  UG.planV2 = function (g, create) {
    const s = UG.ensure(g); if (!s) return null;
    if (s.planV2 && Array.isArray(s.planV2.regions)) return s.planV2;
    if (create === false) return null;
    const city = g && g.city;
    const tier = city ? UG.CITY_TIER_OF(city) : { id: 'small', name: '小城市', regions: 1, key: 1, regionShare: 0.18, totalShare: 0.18 };
    const ym = g && g.ym ? g.ym() : 0;
    const pv = {
      ver: 1, cycle: 1, startYm: ym, tierId: tier.id, tierName: tier.name, popAtCompile: tier.pop || 0,
      quota: { total: tier.regions, key: tier.key }, regions: [], hist: [], base: null
    };
    const old = s.plans && s.plans.big;
    if (old && old.cells && old.cells.length) {
      pv.regions.push({
        id: 'r1', name: '', dir: old.dir || 'growth', key: true, legacy: true,
        cells: old.cells, cellCount: old.cellCount || 0,
        startYm: old.startYm || ym, nextReviewYm: old.endYm || (ym + UG.REGION_REVIEW_MONTHS),
        boost: 1, farAdd: old.farAdd || 0, indic: old.indic || 0
      });
    }
    s.planV2 = pv;
    return pv;
  };
  UG.regionQuota = function (g) {
    const pv = UG.planV2(g);
    const city = g && g.city;
    if (!pv || !city) return { tier: null, total: 0, key: 0, used: 0, usedKey: 0, left: 0, leftKey: 0, cells: 0, cellCap: 0 };
    const savedTier = UG.CITY_TIERS.find(function (t) { return t.id === pv.tierId; }) || UG.CITY_TIER_OF(city);
    const curTier = UG.CITY_TIER_OF(city);
    const tier = (curTier.pop >= (savedTier.pop || 0) && UG.CITY_TIERS.findIndex(function (t) { return t.id === curTier.id; }) > UG.CITY_TIERS.findIndex(function (t) { return t.id === savedTier.id; })) ? curTier : savedTier;
    if (tier.id !== pv.tierId) {
      pv.tierId = tier.id; pv.tierName = tier.name; pv.popAtCompile = curTier.pop || 0;
      pv.quota = { total: tier.regions, key: tier.key };
    }
    const W = city.W, N = city.N;
    let used = 0, usedKey = 0, cells = 0;
    for (const r of pv.regions) {
      used++; if (r.key) usedKey++;
      cells += r.cellCount || (r.cells ? UG.unpackCells(r.cells, W, N).length : 0);
    }
    // 本轮的片区数上限按「轮次」递减 1（最低 1），都市圈演进阶段 2/3 解锁额外片区/重点名额
    const stg = UG.stageInfo(g).stage || 0;
    const stgRegBonus = stg >= 3 ? 1 : 0;
    const stgKeyBonus = stg >= 3 ? 2 : (stg >= 2 ? 1 : 0);
    const total = Math.max(1, tier.regions - (pv.cycle - 1)) + stgRegBonus;
    const keyTotal = Math.max(0, tier.key - Math.max(0, pv.cycle - 2)) + stgKeyBonus;
    const pol = UG.macroPolicyOf(g);
    const capMul = (pol && pol.id === 'expand') ? 1.20 : 1.00;
    return {
      tier: tier, total: total, key: keyTotal, used: used, usedKey: usedKey,
      left: Math.max(0, total - used), leftKey: Math.max(0, keyTotal - usedKey),
      cells: cells, cellCap: Math.round(UG.planTotalCapCells(g, tier) * capMul),
      regionCap: UG.regionCapCells(g, tier),
      stgRegBonus: stgRegBonus, stgKeyBonus: stgKeyBonus
    };
  };
  // 新增片区（P0 只做数据层，界面在 P1 接）：取消即释放名额，所以这里只看「当前在册片区数」
  UG.addRegion = function (g, opt) {
    const pv = UG.planV2(g), city = g && g.city;
    if (!pv || !city) return { ok: false, why: '城市发展未启用' };
    const q = UG.regionQuota(g);
    if (q.left <= 0) return { ok: false, why: '本轮片区名额已用完（' + q.used + ' / ' + q.total + '）；取消一个片区可以腾出名额' };
    const cells = (opt && opt.cells) || [];
    if (cells.length < UG.REGION_MIN_CELLS) return { ok: false, why: '片区至少 ' + UG.REGION_MIN_CELLS + ' 格' };
    if (cells.length > q.regionCap) return { ok: false, why: '单个片区最多 ' + q.regionCap + ' 格' };
    if (q.cells + cells.length > q.cellCap) return { ok: false, why: '本轮片区总规模已达上限 ' + q.cellCap + ' 格' };
    const wantKey = !!(opt && opt.key);
    if (wantKey && q.leftKey <= 0) return { ok: false, why: '重点片区名额已用完（' + q.usedKey + ' / ' + q.key + '）' };
    const ym = g.ym ? g.ym() : 0;
    const id = 'r' + ((pv.regions.reduce(function (m, r) { return Math.max(m, parseInt(String(r.id).slice(1), 10) || 0); }, 0)) + 1);
    const dirId = (opt && opt.dir) || 'growth';
    const reg = {
      id: id, name: (opt && opt.name) || '', dir: dirId, renewal: dirId === 'renewal',
      key: wantKey, cells: UG.packCells(cells, city.W), cellCount: cells.length,
      startYm: ym, nextReviewYm: ym + UG.REGION_REVIEW_MONTHS, boost: 1,
      farAdd: (opt && opt.farAdd) || 0,
      indic: (opt && opt.indic) || (wantKey ? UG.REGION_INDIC.key : UG.REGION_INDIC.main)
    };
    pv.regions.push(reg); pv.ver = (pv.ver || 1) + 1;
    return { ok: true, region: reg, quota: UG.regionQuota(g) };
  };
  UG.cancelRegion = function (g, id) {
    const pv = UG.planV2(g); if (!pv) return { ok: false, why: '未编制' };
    const i = pv.regions.findIndex(function (r) { return r.id === id; });
    if (i < 0) return { ok: false, why: '找不到该片区' };
    const reg = pv.regions.splice(i, 1)[0];   // 取消即释放名额；已建单元不动，只是不再吃加成
    pv.hist.unshift({ id: reg.id, name: reg.name, dir: reg.dir, key: reg.key, cells: reg.cellCount,
      startYm: reg.startYm, endYm: g.ym ? g.ym() : 0, action: 'cancel' });
    if (pv.hist.length > 24) pv.hist.pop();
    pv.ver = (pv.ver || 1) + 1;
    return { ok: true, quota: UG.regionQuota(g) };
  };
  UG.renameRegion = function (g, id, name) {
    const pv = UG.planV2(g); if (!pv) return { ok: false, why: '未编制' };
    const reg = pv.regions.find(function (r) { return r.id === id; });
    if (!reg) return { ok: false, why: '找不到该片区' };
    reg.name = String(name || '').trim().slice(0, 12);
    pv.ver = (pv.ver || 1) + 1;
    return { ok: true, name: reg.name };
  };
  UG.setRegionKey = function (g, id, on) {
    const pv = UG.planV2(g); if (!pv) return { ok: false, why: '未编制' };
    const reg = pv.regions.find(function (r) { return r.id === id; });
    if (!reg) return { ok: false, why: '找不到该片区' };
    if (!!on === !!reg.key) return { ok: true, region: reg };
    if (on) {
      const q = UG.regionQuota(g);
      if (q.leftKey <= 0) return { ok: false, why: '重点片区名额已用完（' + q.usedKey + ' / ' + q.key + '）' };
      reg.key = true;
    } else reg.key = false;
    pv.ver = (pv.ver || 1) + 1;
    return { ok: true, region: reg, quota: UG.regionQuota(g) };
  };
  UG.renewRegion = function (g, id, opt) {
    const pv = UG.planV2(g); if (!pv) return { ok: false, why: '未编制' };
    const reg = pv.regions.find(function (r) { return r.id === id; });
    if (!reg) return { ok: false, why: '找不到该片区' };
    const ym = g.ym ? g.ym() : 0;
    reg.boost = Math.max(UG.REGION_RENEW_FLOOR, (reg.boost || 1) * UG.REGION_RENEW_MUL);
    reg.nextReviewYm = ym + UG.REGION_REVIEW_MONTHS;
    if (opt && opt.name != null) reg.name = opt.name;
    pv.hist.unshift({ id: reg.id, name: reg.name, dir: reg.dir, key: reg.key, cells: reg.cellCount,
      startYm: reg.startYm, endYm: ym, action: 'renew', boost: reg.boost });
    if (pv.hist.length > 24) pv.hist.pop();
    pv.ver = (pv.ver || 1) + 1;
    return { ok: true, region: reg, boost: reg.boost };
  };
  // 月度：片区到点自动续期（默认延续，玩家只在想改/想撤时动手）。
  // 只改 boost 与下次评审月，不删片区；衰减让「画一次吃一辈子」不成立。
  UG.regionMonthly = function (g) {
    const pv = UG.planV2(g, false);
    if (!pv || !pv.regions || !pv.regions.length) return 0;
    const ym = g.ym ? g.ym() : 0;
    let n = 0;
    for (const r of pv.regions) {
      if (ym < (r.nextReviewYm || 0)) continue;
      UG.renewRegion(g, r.id, { auto: true });
      n++;
      if (g.emit) g.emit('toast', { kind: 'info', text: (r.name || '片区') + '到期评审：已自动续期，加成 ' + Math.round(r.boost * 100) + '%' });
    }
    return n;
  };
  // 30 月评审：到点默认自动续（不靠玩家点），加成 ×0.92 累乘
  UG.regionReviewDue = function (g) {
    const pv = UG.planV2(g); if (!pv) return [];
    const ym = g.ym ? g.ym() : 0;
    return pv.regions.filter(function (r) { return ym >= (r.nextReviewYm || 0); });
  };
  // 建成区统计（验收用）：全市 / 各片区 的 street 格数与 urbanYear 最早年份
  UG.builtStats = function (g) {
    const city = g && g.city; if (!city) return null;
    const W = city.W, N = city.N;
    const pv = UG.planV2(g, false);
    const out = {
      ym: g.ym ? g.ym() : 0, total: 0,
      regions: [], inRegion: 0, keyCells: 0, inKey: 0
    };
    for (let c = 0; c < N; c++) if (city.street[c]) out.total++;
    if (!pv) return out;
    for (const r of pv.regions) {
      const cells = r.cells ? UG.unpackCells(r.cells, W, N) : [];
      let built = 0;
      for (const c of cells) if (city.street[c]) built++;
      out.regions.push({ id: r.id, name: r.name || '', key: !!r.key, cells: cells.length, built: built });
      out.inRegion += built;
      if (r.key) { out.keyCells += cells.length; out.inKey += built; }
    }
    return out;
  };


  const ymOf = function (g) {
    if (g && typeof g.ym === 'function') return g.ym();
    if (g && g.clock) return (g.clock.y || 0) * 12 + (g.clock.m || 0);
    return 0;
  };

  // 规划地区选格：水域/山地/公园/机场/地标圈了也建不了，直接排除；
  // 未开放片区允许圈（这正是「轨交先导提前造城」的入口）。
  const planCellOk = function (city, c) {
    if (!city || c < 0 || c >= city.N) return false;
    const lu = city.lu ? city.lu[c] : 0;
    if (lu === 7 || lu === 5 || lu === 8 || lu === 9 || lu === 10) return false;
    if (city.landFrac && city.landFrac[c] < 0.35) return false;
    return true;
  };
  UG.planCellOk = planCellOk;

  // 地区格表压成「行区间」入档：框选与画笔出来的格子大多行内连续，压缩后几百格只占几 KB。
  UG.packCells = function (cells, W) {
    if (!cells || !cells.length || !W) return [];
    const rows = new Map();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i] | 0, y = (c / W) | 0, x = c - y * W;
      let arr = rows.get(y);
      if (!arr) { arr = []; rows.set(y, arr); }
      arr.push(x);
    }
    const ys = Array.from(rows.keys()).sort(function (a, b) { return a - b; });
    const out = [];
    for (let i = 0; i < ys.length; i++) {
      const xs = rows.get(ys[i]).sort(function (a, b) { return a - b; });
      let st = xs[0], prev = xs[0];
      for (let k = 1; k < xs.length; k++) {
        if (xs[k] === prev + 1) { prev = xs[k]; continue; }
        out.push(ys[i], st, prev); st = prev = xs[k];
      }
      out.push(ys[i], st, prev);
    }
    return out;
  };

  UG.unpackCells = function (packed, W, N) {
    const out = [];
    if (!Array.isArray(packed) || !W) return out;
    for (let i = 0; i + 2 < packed.length; i += 3) {
      const y = packed[i] | 0, x0 = packed[i + 1] | 0, x1 = packed[i + 2] | 0;
      for (let x = x0; x <= x1; x++) {
        const c = y * W + x;
        if (c >= 0 && (!N || c < N)) out.push(c);
      }
    }
    return out;
  };

  UG.planState = function (g) {
    const s = UG.ensure(g);
    if (!s) return null;
    if (!s.plans || typeof s.plans !== 'object') s.plans = { big: null, small: null, hist: [] };
    const p = s.plans;
    if (!Array.isArray(p.hist)) p.hist = [];
    if (p.big === undefined) p.big = null;
    if (p.small === undefined) p.small = null;
    return p;
  };

  // 地区掩膜（派生态，不入档）：按 planVer 缓存，逐格查询是 O(1)。
  UG.planMask = function (g) {
    const city = g && g.city;
    const s = UG.ensure(g);
    if (!city || !s) return { big: null, small: null, W: 0 };
    const W = CFG.W, N = city.N;
    const key = (s.planVer || 0) + '|' + N + '|' + W;
    if (s._planMask && s._planMask.key === key) return s._planMask;
    const big = new Uint8Array(N), small = new Uint8Array(N);
    const pl = s.plans || {};
    const fill = function (arr, plan) {
      if (!plan) return;
      const cells = UG.unpackCells(plan.cells, W, N);
      for (let i = 0; i < cells.length; i++) arr[cells[i]] = 1;
    };
    fill(big, pl.big);
    fill(small, pl.small);
    s._planMask = { key: key, big: big, small: small, W: W };
    return s._planMask;
  };

  const planDecayOf = function (plan, ym) {
    if (!plan) return 0;
    if (ym <= plan.endYm) return 1;
    const over = ym - plan.endYm;
    if (plan.kind === 'big') return Math.max(0.5, 1 - over * UG.PLAN_DECAY_BIG);
    return Math.max(0, 1 - over * UG.PLAN_DECAY_SMALL);
  };

  // 编制窗口：硬锁，到期才能重编。三年案必须挂在一个未过期的五年案下。
  UG.compileInfo = function (g) {
    const p = UG.planState(g);
    const ym = ymOf(g);
    if (!p) return null;
    const big = p.big, small = p.small;
    const bigActive = !!big && ym < big.endYm;
    const smallActive = !!small && ym < small.endYm;
    return {
      ym: ym,
      big: {
        plan: big, active: bigActive, decay: planDecayOf(big, ym),
        canCompile: !big || ym >= big.endYm,
        opensIn: big ? Math.max(0, big.endYm - ym) : 0
      },
      small: {
        plan: small, active: smallActive, decay: planDecayOf(small, ym),
        canCompile: bigActive && (!small || ym >= small.endYm),
        opensIn: small ? Math.max(0, small.endYm - ym) : 0,
        needBig: !bigActive
      }
    };
  };

  UG.planCapCells = function (g, kind) {
    const city = g && g.city;
    if (!city) return 0;
    if (kind === 'region') {
      const q = UG.regionQuota(g);
      return Math.max(UG.REGION_MIN_CELLS, Math.min(q.regionCap, Math.max(0, q.cellCap - q.cells)));
    }
    const W = CFG.W;
    let open = 0;
    if (city.urbanYear) {
      for (let c = 0; c < city.N; c++) if (city.urbanYear[c] > 0) open++;
    }
    if (!open) open = Math.round(city.N * 0.25);
    if (kind === 'big') {
      return Math.max(UG.PLAN_MIN_CELLS * 2, Math.min(UG.PLAN_BIG_MAX, Math.round(open * UG.PLAN_BIG_SHARE)));
    }
    const p = UG.planState(g);
    const bigCells = (p && p.big) ? (UG.unpackCells(p.big.cells, W, city.N).length) : 0;
    return Math.max(UG.PLAN_MIN_CELLS, Math.round(bigCells * UG.PLAN_SMALL_SHARE));
  };

  // opt: { dir, farAdd, cells（格索引数组）, sub }
  UG.compilePlan = function (g, kind, opt) {
    const s = UG.ensure(g);
    const p = UG.planState(g);
    const city = g && g.city;
    if (!s || !p || !city) return { ok: false, why: '城市数据未就绪' };
    if (kind !== 'big' && kind !== 'small') return { ok: false, why: '未知的规划类型' };
    const info = UG.compileInfo(g);
    const st = info[kind];
    if (!st.canCompile) {
      if (kind === 'small' && st.needBig) return { ok: false, why: '需要先有一个未到期的五年案，三年案只能在五年方向内延伸' };
      return { ok: false, why: (kind === 'big' ? '五年案' : '三年案') + '还在有效期内，还有 ' + st.opensIn + ' 个月' };
    }
    const dir = UG.PLAN_DIRS[(opt && opt.dir) || 'growth'];
    if (!dir) return { ok: false, why: '方向无效' };
    const tiers = UG.PLAN_TIERS[kind];
    let tier = null;
    // 三年案两档 FAR 相同、靠指标包区分：先按 farAdd + indic 精确匹配，再退回只按 farAdd
    for (let i = 0; i < tiers.length; i++) {
      if (Math.abs(tiers[i].farAdd - (opt && opt.farAdd)) < 1e-6 && (opt == null || opt.indic == null || tiers[i].indic === opt.indic)) { tier = tiers[i]; break; }
    }
    if (!tier) for (let i = 0; i < tiers.length; i++) if (Math.abs(tiers[i].farAdd - (opt && opt.farAdd)) < 1e-6) { tier = tiers[i]; break; }
    if (!tier) tier = tiers[0];

    const W = CFG.W;
    const raw = (opt && opt.cells) || [];
    const seen = new Set();
    const cells = [];
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i] | 0;
      if (seen.has(c)) continue;
      if (!planCellOk(city, c)) continue;
      seen.add(c); cells.push(c);
    }
    if (cells.length < UG.PLAN_MIN_CELLS) {
      return { ok: false, why: '重点地区至少 ' + UG.PLAN_MIN_CELLS + ' 格（当前 ' + cells.length + ' 格可用）' };
    }
    const cap = UG.planCapCells(g, kind);
    if (cells.length > cap) return { ok: false, why: '超出规模上限：本档最多 ' + cap + ' 格（当前 ' + cells.length + ' 格）' };

    if (kind === 'small') {
      const mask = UG.planMask(g);
      let outside = 0;
      for (let i = 0; i < cells.length; i++) if (!mask.big[cells[i]]) outside++;
      if (outside) return { ok: false, why: '有 ' + outside + ' 格落在五年地区之外，三年案只能在既定的五年方向内延伸' };
    }

    const ym = ymOf(g);
    const months = kind === 'big' ? UG.PLAN_BIG_MONTHS : UG.PLAN_SMALL_MONTHS;
    // 一次性财政投入：编制规划不是免费的，强度越高、范围越大，前期财政投入越大。
    const ci = (g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;
    const invest = Math.round(cells.length * UG.PLAN_INVEST_PER_CELL * (tier.investMul || 1) * ci);
    if (g.econ && !g.econ.isFree() && invest > 0) {
      const chk = checkNegCash(g, invest, null);
      if (!chk.ok) return { ok: false, why: '编制规划需一次性投入 ' + U.fmtMoney(invest) + '：' + chk.why };
      g.econ.payFromFunds('planCost', invest, '编制' + (kind === 'big' ? '五年案' : '三年案') + '（' + cells.length + ' 格）', g.clock, false, chk.cityId);
    }
    // 结算基线：编制时的地区人口/岗位快照，到期结算时对比出「规划期内的增量」。
    let basePop = 0, baseJobs = 0;
    for (let i = 0; i < cells.length; i++) {
      basePop += city.pop[cells[i]] || 0;
      baseJobs += city.jobs[cells[i]] || 0;
    }
    const plan = {
      kind: kind, dir: (opt && opt.dir) || 'growth', sub: (opt && opt.sub) || '',
      farAdd: tier.farAdd, indic: tier.indic,
      cells: UG.packCells(cells, W), cellCount: cells.length,
      basePop: Math.round(basePop), baseJobs: Math.round(baseJobs), invest: invest,
      startYm: ym, endYm: ym + months, settled: false
    };
    p[kind] = plan;
    if (kind === 'big') s.planV2 = null;   // 旧的单一五年案 → 下次读取时重新折成片区（P1 会整体切到 planV2）
    s.planVer = (s.planVer || 0) + 1;
    s._planMask = null;
    s._unitMulCache = null;
    return { ok: true, kind: kind, plan: plan, months: months, cells: cells.length, tier: tier };
  };

  // 五年大方案 v2 的逐格掩膜：big=任意片区、key=重点片区、rid=所属片区下标（0 起，-1 无）
  // 缓存按 pv.ver 失效，只在地图或片区变动时重建。
  UG.regionMask = function (g) {
    const s = g && g.urbanGrowth, city = g && g.city;
    const pv = UG.planV2(g, false);
    if (!s || !city || !pv || !pv.regions.length) return null;
    const W = city.W, N = city.N, key = (pv.ver || 1) + ':' + W + ':' + N;
    if (s._regionMask && s._regionMask.key === key) return s._regionMask;
    const big = new Uint8Array(N), isKey = new Uint8Array(N), rid = new Int16Array(N).fill(-1);
    for (let i = 0; i < pv.regions.length; i++) {
      const r = pv.regions[i], cells = r.cells ? UG.unpackCells(r.cells, W, N) : [];
      for (const c of cells) { big[c] = 1; rid[c] = i; if (r.key) isKey[c] = 1; }
    }
    s._regionMask = { key: key, big: big, key: isKey, rid: rid, W: W };
    return s._regionMask;
  };
  // 片区加成（P1）：主片区 / 重点片区两档，乘方向倍率与续期衰减 boost
  UG.REGION_BONUS = {
    main: { farAdd: 0.3, landMul: 1.15, popMul: 1.05, jobMul: 1.05, speed: 3, indicMul: 0.8 },
    key: { farAdd: 0.6, landMul: 1.35, popMul: 1.10, jobMul: 1.10, speed: 6, indicMul: 0.6 }
  };
  // ---------------- 片区整备投资（v5.1） ----------------
  // 规划画完只是「允许开发」，整备投资才是「真的开始平场、铺路、通水」。
  // 以前只靠片区加成抬引力——但全市人口总量是按曲线走的，引力再高也只是空间再分配，
  // 玩家投了钱也看不出城区变大。所以整备投资直接向片区导入人口与岗位（相当于外来投资带来的新增人口），
  // 每月每格几个人，几个月就跨过铺街门槛，建成区一片片长出来——这才是玩家看得到的反馈。
  UG.INV_MONTHS = 36;              // 一次投资的有效期（可续投、可叠加到 Lv3）
  UG.INV_MAX_LV = 3;
  UG.INV_COST_PER_CELL = 20;       // 万元/格 × 目标等级 × 成本指数
  UG.INV_POP = 5;                  // 每级每月每格导入常住人口（只作用在当月的增长前沿，不是全片区均摊）
  UG.INV_JOBS = 2;                 // 每级每月每格导入岗位
  UG.INV_GATE = 6;                 // 每级把片区内的铺街门槛压低 6（基准 45）
  // 片区不是整片同时起势，而是从几个「增长核」向外长——车站、已有建成区、形心兜底。
  // 核附近引力高、门槛低，离开核引力迅速回落到基础值，于是新区是一圈圈往外推的。
  UG.REGION_GATE_BASE = 45;        // 片区内核附近的铺街门槛（自然蔓延是 160）
  UG.REGION_GATE_SLOPE = 5;        // 离核每远 1 格，门槛 +5（越往外越难成形）
  UG.REGION_CORE_R = 9;            // 增长核影响半径（格，约 2 km）
  UG.REGION_CORE_MAX = 5;          // 每个片区最多几个核
  UG.REGION_CORE_MIN = 3;          // 大片空地（无车站无建成区）至少分几个组团中心
  UG.REGION_COVER_CAP = 0.86;      // 片区建到多少比例就停：剩下的地零散、拆迁难，不会被填满
  UG.REGION_BASE_K = 1.6;          // 核外的片区基础引力（只比全市平均略高）
  UG.REGION_CORE_PEAK = 2.6;       // 核附近的额外引力（每级整备再 +0.55）
  UG.INV_FAR = 0.1;                // 每级容积率上限
  UG.INV_SPEED = 2;                // 每级单元工期 −2 月
  UG.IND_RING = 3;                 // 工业单元外圈半径（格）：低密度蔓延圈
  UG.invOf = function (g, reg) {
    const inv = reg && reg.inv;
    if (!inv || !(inv.lv > 0)) return null;
    const ym = ymOf(g);
    if (inv.untilYm != null && ym >= inv.untilYm) return null;
    return inv;
  };
  UG.invCost = function (g, reg, lv) {
    const n = Math.max(1, (reg && (reg.cellCount || (reg.cells ? 0 : 1))) || 1);
    const ci = (g && g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;
    const pol = UG.macroPolicyOf(g);
    const disc = (pol && pol.id === 'expand') ? 0.80 : 1.00;
    return Math.round(n * UG.INV_COST_PER_CELL * Math.max(1, lv) * ci * disc);
  };
  UG.investRegion = function (g, id) {
    const pv = UG.planV2(g, false);
    if (!pv) return { ok: false, why: '还没有片区' };
    const reg = pv.regions.find(function (r) { return r.id === id; });
    if (!reg) return { ok: false, why: '找不到该片区' };
    const cur = UG.invOf(g, reg);
    const lv0 = cur ? (cur.lv | 0) : 0;
    if (lv0 >= UG.INV_MAX_LV) return { ok: false, why: '整备等级已到 Lv' + UG.INV_MAX_LV + '，等这一期到期再续投' };
    const lv = lv0 + 1;
    const cost = UG.invCost(g, reg, lv);
    if (g.econ && !g.econ.isFree()) {
      const chk = checkNegCash(g, cost, null);
      if (!chk.ok) return { ok: false, why: '整备投资需 ' + U.fmtMoney(cost) + '：' + chk.why };
      g.econ.payFromFunds('planCost', cost, '片区整备投资：' + (reg.name || '未命名片区') + ' Lv' + lv, g.clock, false, chk.cityId);
    }
    const ym = ymOf(g);
    reg.inv = { lv: lv, untilYm: ym + UG.INV_MONTHS, cost: (cur ? (cur.cost || 0) : 0) + cost };
    pv.ver = (pv.ver || 1) + 1;
    // 引力与工期变了，单元缓存要失效（farAdd / speed 走 planBonusAt，但单元列表缓存里带的是版本号）
    const s2 = UG.ensure(g);
    if (s2) { s2.unitVer = (s2.unitVer || 0) + 1; s2._unitCache = null; s2._unitMulCache = null; s2._unitMulCache = null; }
    if (g.logEvent) {
      g.logEvent({ tag: '规划', title: '片区整备投资：' + (reg.name || '未命名片区') + ' Lv' + lv,
        desc: '投入 ' + U.fmtMoney(cost) + '，' + UG.INV_MONTHS + ' 个月内片区增长引力 ×' + (1 + 0.5 * lv).toFixed(1) +
          '，每月向片区导入人口与岗位，建成区会明显往外扩。' });
    }
    return { ok: true, lv: lv, cost: cost, untilYm: reg.inv.untilYm, cap: UG.INV_MAX_LV };
  };

  UG.regionBonusAt = function (g, x, y) {
    const city = g && g.city, pv = UG.planV2(g, false);
    if (!city || !pv || !pv.regions.length) return null;
    const m = UG.regionMask(g);
    if (!m) return null;
    const gx = Math.floor(x), gy = Math.floor(y);
    if (gx < 0 || gy < 0 || gx >= m.W) return null;
    const c = gy * m.W + gx;
    if (c < 0 || c >= city.N || !m.big[c]) return null;
    const reg = pv.regions[m.rid[c]];
    if (!reg) return null;
    const B = m.key[c] ? UG.REGION_BONUS.key : UG.REGION_BONUS.main;
    const dir = UG.PLAN_DIRS[reg.dir] || UG.PLAN_DIRS.growth;
    const bk = Math.max(UG.REGION_RENEW_FLOOR, reg.boost || 1);
    const half = reg.renewal ? 0.5 : 1;   // 老城更新方向：加成减半
    // 整备投资：每级再抬容积率上限、缩短工期、抬容量（钱花在平场与管网上，审批也跟着快）
    const inv = UG.invOf(g, reg), ilv = inv ? (inv.lv | 0) : 0;
    return {
      tier: m.key[c] ? 'key' : 'main',
      farAdd: Math.round((B.farAdd * bk * half + UG.INV_FAR * ilv) * 100) / 100,   // 保留两位，续期衰减（×0.92）才看得出来
      landMul: 1 + ((B.landMul - 1) * bk * half) * (dir.landMul || 1),
      popMul: (1 + ((B.popMul - 1) * bk * half) + ((dir.popMul || 1) - 1)) * (1 + 0.10 * ilv),
      jobMul: (1 + ((B.jobMul - 1) * bk * half) + ((dir.jobMul || 1) - 1)) * (1 + 0.10 * ilv),
      speed: Math.round(B.speed * bk * half) + UG.INV_SPEED * ilv,
      invLv: ilv,
      indicMul: B.indicMul, decay: bk, dir: dir, favUse: dir.favUse,
      region: reg, regionId: reg.id
    };
  };

  // 逐格查询规划加成：unitFarCap / unitPrice / unitMul / unitMonths 都走这里。
  UG.planBonusAt = function (g, x, y) {
    // P1 起以五年大方案（多片区）为准；没有片区时回退旧的单一五年/三年案
    const pv = UG.planV2(g, false);
    if (pv && pv.regions && pv.regions.length) return UG.regionBonusAt(g, x, y);
    const city = g && g.city;
    const s = g && g.urbanGrowth;
    if (!city || !s || !s.plans) return null;
    const pm = UG.planMask(g);
    if (!pm.big || !pm.W) return null;
    const gx = Math.floor(x), gy = Math.floor(y);
    if (gx < 0 || gy < 0 || gx >= pm.W) return null;
    const c = gy * pm.W + gx;
    if (c < 0 || c >= city.N) return null;
    const inBig = pm.big[c], inSmall = pm.small[c];
    if (!inBig && !inSmall) return null;
    const pl = s.plans;
    const ym = ymOf(g);
    const dB = inBig ? planDecayOf(pl.big, ym) : 0;
    const dS = inSmall ? planDecayOf(pl.small, ym) : 0;
    if (dB <= 0 && dS <= 0) return null;
    const dirB = (pl.big && UG.PLAN_DIRS[pl.big.dir]) || UG.PLAN_DIRS.growth;
    const dirS = (pl.small && UG.PLAN_DIRS[pl.small.dir]) || null;
    const farAdd = Math.round(((inBig ? (pl.big.farAdd || 0) : 0) * dB + (inSmall ? (pl.small.farAdd || 0) : 0) * dS) * 10) / 10;
    const landMul = 1 + (dirB.landMul - 1) * dB + (dirS ? (dirS.landMul - 1) * dS : 0);
    const popMul = 1 + Math.max((dirB.popMul - 1) * dB, dirS ? (dirS.popMul - 1) * dS : 0);
    const jobMul = 1 + Math.max((dirB.jobMul - 1) * dB, dirS ? (dirS.jobMul - 1) * dS : 0);
    return {
      farAdd: farAdd, landMul: landMul, popMul: popMul, jobMul: jobMul,
      speed: inSmall ? 3 : 2, decay: Math.max(dB, dS),
      dir: dirB, favUse: dirB.favUse
    };
  };

  // 年度指标包：只在有效期内发（过期衰减不带指标，避免「画一次吃十年」）。
  UG.planIndicBonus = function (g) {
    // 五年大方案（多片区）：每个片区每年给一份指标包（重点更多）
    const pv = UG.planV2(g, false);
    if (pv && pv.regions && pv.regions.length) {
      let n = 0;
      for (const r of pv.regions) n += r.indic || 0;
      return n;
    }
    const p = UG.planState(g);
    if (!p) return 0;
    const ym = ymOf(g);
    let n = 0;
    if (p.big && ym < p.big.endYm) n += p.big.indic || 0;
    if (p.small && ym < p.small.endYm) n += p.small.indic || 0;
    return n;
  };

  UG.planSummary = function (g) {
    const p = UG.planState(g);
    if (!p) return null;
    const info = UG.compileInfo(g);
    const ym = info.ym;
    const W = CFG.W;
    const brief = function (plan, st) {
      if (!plan) return null;
      const dir = UG.PLAN_DIRS[plan.dir] || UG.PLAN_DIRS.growth;
      return {
        plan: plan, dir: dir, decay: st.decay, active: st.active,
        cells: plan.cellCount, left: Math.max(0, plan.endYm - ym),
        startYear: Math.floor(plan.startYm / 12), endYear: Math.floor(plan.endYm / 12),
        farAdd: plan.farAdd, indic: plan.indic, sub: plan.sub || ''
      };
    };
    return {
      big: brief(p.big, info.big), small: brief(p.small, info.small),
      cells: (p.big ? p.big.cellCount : 0) + (p.small ? p.small.cellCount : 0),
      indic: UG.planIndicBonus(g),
      decay: Math.max(info.big.decay || 0, info.small.decay || 0)
    };
  };

  // 到期结算：按「规划期内地区新增人口/岗位 + 建成单元」评级，给财政奖励与满意度。
  // 评的是相对量（增量占全市人口比例），大图小图同一把尺。
  UG.PLAN_REWARD_PER_STAR = 20000;   // 万元：1 星 2 亿 … 5 星 10 亿
  UG.settlePlan = function (g, plan, ym) {
    const s = UG.ensure(g);
    const city = g && g.city;
    if (!plan || !s || !city) return { stars: 0, reward: 0, popDelta: 0, jobDelta: 0, built: 0, flow: 0 };
    const W = CFG.W;
    const cells = UG.unpackCells(plan.cells, W, city.N);
    let nowPop = 0, nowJobs = 0;
    for (let i = 0; i < cells.length; i++) {
      nowPop += city.pop[cells[i]] || 0;
      nowJobs += city.jobs[cells[i]] || 0;
    }
    const popDelta = Math.round(nowPop - (plan.basePop || 0));
    const jobDelta = Math.round(nowJobs - (plan.baseJobs || 0));
    // 规划期内落地的开发项目（政府/市场/私铁都算），数「已建成」的
    let built = 0;
    const mask = UG.planMask(g);
    const inPlan = mask && (plan.kind === 'big' ? mask.big : mask.small);
    if (inPlan && s.projects) {
      for (let i = 0; i < s.projects.length; i++) {
        const p = s.projects[i];
        if (!p.v5 || !p.cells || !p.cells.length || !(p.built >= 1)) continue;
        if (inPlan[p.cells[0]] === 1) built++;
      }
    }
    // 地区内车站的当期日均客流（上下车合计）：规划把人带进来，也要看轨道真的用起来没有。
    let flow = 0;
    const fmask = UG.planMask(g), fm = fmask && (plan.kind === 'big' ? fmask.big : fmask.small);
    if (fm && g.net && g.net.stations) {
      for (const sid in g.net.stations) {
        const st = g.net.stations[sid];
        const c = Math.floor(st.y) * W + Math.floor(st.x);
        if (c >= 0 && c < city.N && fm[c]) flow += stationDailyFlow(g, sid);
      }
    }
    flow = Math.round(flow);
    const tot = (city.totals && city.totals().pop) || 0;
    const equiv = popDelta + jobDelta * 1.5 + flow * 0.02;   // 每 5 万人次日均客流 ≈ 1000 人当量
    const ratio = tot > 0 ? equiv / tot : 0;
    let stars = 0;
    if (ratio >= 0.035) stars = 5;
    else if (ratio >= 0.022) stars = 4;
    else if (ratio >= 0.012) stars = 3;
    else if (ratio >= 0.005) stars = 2;
    else if (ratio > 0) stars = 1;
    if (built >= 3) stars = Math.min(5, stars + 1);
    else if (built === 0 && stars > 0) stars = stars - 1;   // 画了地一块没建，降一星
    const reward = stars > 0 ? stars * UG.PLAN_REWARD_PER_STAR : 0;
    const D = UG.PLAN_DIRS[plan.dir] || UG.PLAN_DIRS.growth;
    const econ = g.econ;
    if (econ && reward > 0) {
      econ.income('reward', reward);
      if (econ.log) econ.log('reward', reward, 'gen',
        '规划结算（' + (plan.kind === 'big' ? '五年案' : '三年案') + '·' + D.name + '，' + stars + ' 星）',
        { y: Math.floor(ym / 12), m: (ym % 12) + 1, d: 1 });
    }
    if (econ && econ.mods && stars !== 2) {
      econ.mods.push({
        kind: 'sat', delta: stars - 2, until: ym + 23,
        reason: '规划结算「' + D.name + '」获 ' + stars + ' 星'
      });
    }
    return { stars: stars, reward: reward, popDelta: popDelta, jobDelta: jobDelta, built: built, flow: flow };
  };

  // 到期检查：先结算再入历史；plan 对象保留（加成要按月衰减），只标记一次。
  UG.planMonthly = function (g) {
    const p = UG.planState(g);
    if (!p) return;
    const ym = ymOf(g);
    const close = function (plan) {
      if (!plan || plan.settled || ym < plan.endYm) return;
      const res = UG.settlePlan(g, plan, ym);
      plan.settled = true;
      p.hist.unshift({
        kind: plan.kind, dir: plan.dir, sub: plan.sub || '',
        startYm: plan.startYm, endYm: plan.endYm,
        cells: plan.cellCount, farAdd: plan.farAdd, indic: plan.indic,
        stars: res.stars, reward: res.reward,
        popDelta: res.popDelta, jobDelta: res.jobDelta, built: res.built, flow: res.flow
      });
      if (p.hist.length > 12) p.hist.pop();
    };
    close(p.big);
    close(p.small);
  };

  UG.unitFarCap = function (g, u) {
    const hub = UG.hubBonusAt(g, u.x, u.y) || { lv: 1 };
    const base = UG.UNIT_FAR_CAP[hub.lv] || UG.UNIT_FAR_CAP[1];
    const pl = UG.planBonusAt(g, u.x, u.y);
    const pol = UG.macroPolicyOf(g);
    const todAdd = (pol && pol.id === 'tod' && u && u.kind === 'station') ? 0.5 : 0;
    return Math.round((base + (pl ? pl.farAdd : 0) + todAdd) * 10) / 10;
  };


  // ---------------- UI 渲染 ----------------
  // 地图显示开关（P4）：开发单元页 / 规划页共用。片区范围与单元边界是两套叠图，
  // 玩家经常只想看其中一套（比如只看单元边界确认自己改的边界），所以给一个页内开关。
  const devShowBar = function (ui, h) {
    const v = ui._devShow || (ui._devShow = { region: true, unit: 'in', hubs: true });
    // 兼容旧状态：unit 曾经是布尔（true/false），现在默认仅显示片区内单元；hubs 默认开启
    if (v.unit === false) v.unit = 'off';
    else if (v.unit === true || v.unit == null) v.unit = 'in';
    if (v.hubs == null) v.hubs = true;
    const mk = function (k, label, title) {
      return h('button', {
        class: 'btn xs' + (v[k] !== false ? ' primary' : ' ghost'), 'data-silent': '1', title: title,
        onclick: function () { v[k] = v[k] === false; ui.rerenderPage(); }
      }, label);
    };
    const seg = h('div', { class: 'seg-ctl sm' });
    const opt = function (val, label, title) {
      return h('button', {
        class: v.unit === val ? 'on' : '', 'data-silent': '1', title: title,
        onclick: function () { v.unit = val; ui.rerenderPage(); }
      }, label);
    };
    seg.appendChild(opt('in', '仅片区', '只画片区内的单元边界：片区外单元默认隐藏，地图更清爽'));
    seg.appendChild(opt('all', '全部', '显示所有开发单元的边界（包含片区外车站周边与独立地块）'));
    seg.appendChild(opt('off', '关闭', '不显示单元边界'));
    return h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '6px' } },
      h('span', { class: 'tiny muted' }, '地图显示'),
      mk('region', '片区范围', '在地图上显示五年片区 / 重点片区范围'),
      mk('hubs', 'Lv.3/4枢纽', '在地图上标注 Lv.3 副中心与 Lv.4 超级枢纽'),
      h('span', { class: 'tiny muted', style: { marginLeft: '4px' } }, '单元边界'),
      seg);
  };
  // 规划页（v5）：五年案定方向、三年案做延伸。这一页是城市开发的主体，
  // 也是唯一能启动「框选 / 画笔」的地方；开发单元与土地市场都是执行层，不再画图。
  // 规划页（v5.1）：五年大方案 = 多个片区 + 重点片区，30 月评审默认续期。
  // 画笔只服务这里；开发单元与土地市场都是执行层，不再画图。
  UG.renderPlanTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用城市发展功能。'));
      return wrap;
    }
    const city = g.city;
    const pv = UG.planV2(g);
    const q = UG.regionQuota(g);
    const ind = UG.indicInfo(g);
    const ym = g.ym();
    const built = UG.builtCells(city);
    const sel = ui._planSel || (ui._planSel = { dir: 'growth', key: false, name: '' });
    if (!UG.PLAN_DIRS[sel.dir]) sel.dir = 'growth';

    const hero = h('div', { class: 'ug-hero' },
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
        h('b', null, '五年大方案'),
        h('span', { class: 'ug-tag' }, q.tier ? q.tier.name : '—')),
      h('div', { class: 'pv-stat-grid ug-stat3' },
        h('div', { class: 'pv-stat' }, h('small', null, '片区'), h('b', null, q.used + ' / ' + q.total)),
        h('div', { class: 'pv-stat' }, h('small', null, '其中重点'), h('b', null, q.usedKey + ' / ' + q.key)),
        h('div', { class: 'pv-stat' }, h('small', null, '片区总规模'), h('b', null, q.cells + ' / ' + q.cellCap + ' 格'))),
      h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
        '按城区人口分档（' + (q.tier ? q.tier.name : '—') + '，' + U.fmtPeople(q.tier ? q.tier.pop : 0) + '）：本轮可设 ' + q.total +
        ' 个片区、其中重点 ' + q.key + ' 个；单片区上限 ' + Math.round((q.tier ? q.tier.regionShare : 0) * 100) + '% 建成区（约 ' + q.regionCap + ' 格）。' +
        '重点片区每 30 个月评审一次，不取消就自动续期，加成逐次 ×' + UG.REGION_RENEW_MUL + '（保底 ' + Math.round(UG.REGION_RENEW_FLOOR * 100) + '%）。取消片区会腾出名额。'),
      h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '新区不是一次铺满：每个片区只有几个增长核（车站、已有街区、组团中心），每月只开一小片紧邻已建成的前沿，' +
        '从核往外一圈圈长，两年左右成一片；建到 ' + Math.round(UG.REGION_COVER_CAP * 100) + '% 左右就停下（剩下的地零散、拆迁难）。' +
        '整备投资的作用是每月多开几格前沿，而不是把整片一夜抬成城区。'),
      devShowBar(ui, h));
    wrap.appendChild(hero);

    // 新建片区：方向 + 是否重点 + 圈范围
    const mk = function () {
      const box = h('div', { class: 'ug-card' });
      box.appendChild(h('div', { class: 'row between' },
        h('b', null, '划定新片区'),
        h('span', { class: 'ug-tag ' + (q.left > 0 ? 'good' : 'warn') }, q.left > 0 ? ('还可设 ' + q.left + ' 个') : '名额已满')));
      const dirRow = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '6px' } });
      for (const k of UG.PLAN_DIR_KEYS) {
        const D = UG.PLAN_DIRS[k];
        dirRow.appendChild(h('button', {
          class: 'btn xs' + (sel.dir === k ? ' primary' : ' ghost'), 'data-silent': '1',
          title: D.tag + ' · 地价 ×' + D.landMul.toFixed(2) + (k === 'renewal' ? ' · 老城更新：加成减半' : ''),
          onclick: function () { sel.dir = k; ui.rerenderPage(); }
        }, D.name));
      }
      box.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '8px' } }, '方向'));
      box.appendChild(dirRow);
      box.appendChild(h('div', { class: 'row', style: { gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn xs' + (sel.key ? ' primary' : ' ghost'), 'data-silent': '1',
          disabled: q.leftKey <= 0 ? true : null,
          title: '重点片区：容积率上限 +0.6、地价 ×1.35、工期 −6 月',
          onclick: function () { sel.key = !sel.key; ui.rerenderPage(); }
        }, (sel.key ? '✓ ' : '') + '设为重点片区（还剩 ' + q.leftKey + '）'),
        h('span', { class: 'ug-tag' }, sel.dir === 'renewal' ? '老城更新 · 加成减半' : '新城建设')));
      const start = function (mode) {
        if (q.left <= 0) { ui.toast('本轮片区名额已满，先取消一个片区才能新增', 'warn'); return; }
        ui.closePanel();
        const pp = ui.tools.startPlanPick({ kind: 'region', dir: sel.dir, key: sel.key });
        pp.mode = mode;
        ui.toast(mode === 'rect' ? '点两个角框出片区（可重复框选累加），完成后点底部「提交」'
          : '按住拖动补格子，完成后点底部「提交」', 'info');
      };
      box.appendChild(h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
        h('button', { class: 'btn xs primary', onclick: function () { start('rect'); } }, '框选范围'),
        h('button', { class: 'btn xs', onclick: function () { start('brush'); } }, '画笔补充')));
      return box;
    };
    wrap.appendChild(mk());

    // 已有片区
    const listCard = h('div', { class: 'ug-card' });
    listCard.appendChild(h('div', { class: 'row between' },
      h('b', null, '片区'),
      h('span', { class: 'ug-tag' }, pv.regions.length ? (pv.regions.length + ' 个 · 建成区 ' + built + ' 格') : '尚未划定')));
    if (!pv.regions.length) {
      listCard.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '还没有片区。框一块地作为新城重点开发区：片区内的单元容积率上限更高、地价更高、工期更短，圈地指标也打折；片区内的空地会被政府先整备，城区会朝这里长。'));
    }
    for (const r of pv.regions) {
      const D = UG.PLAN_DIRS[r.dir] || UG.PLAN_DIRS.growth;
      const left = Math.max(0, (r.nextReviewYm || 0) - ym);
      const boost = Math.round(Math.max(UG.REGION_RENEW_FLOOR, r.boost || 1) * 100);
      const renaming = ui._regionRename === r.id;
      const head = h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
        h('div', { class: 'row', style: { gap: '5px' } },
          h('span', { class: 'ug-dot', style: { background: r.key ? '#b45309' : (D.color || '#1d4ed8') } }),
          h('b', { class: 'tiny' }, r.name || h('span', { class: 'muted' }, '未命名片区')),
          r.key ? h('span', { class: 'ug-tag good' }, '重点') : null,
          h('span', { class: 'ug-tag' }, D.name)),
        h('span', { class: 'ug-tag ' + (left > 0 ? '' : 'warn') }, left > 0 ? ('评审 ' + left + ' 月后') : '待评审'));
      listCard.appendChild(head);
      listCard.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '3px' } },
        (r.cellCount || 0) + ' 格 · 加成 ' + boost + '% · ' + (r.key ? '容积率 +0.6 · 地价 ×1.35' : '容积率 +0.3 · 地价 ×1.15') +
        (r.renewal || r.dir === 'renewal' ? ' · 老城更新减半' : '')));
      if (renaming) {
        const inp = h('input', { type: 'text', maxlength: '12', value: r.name || '', placeholder: '给片区起个名（留空则不显示名称）',
          style: { width: '100%', marginTop: '6px', padding: '4px 6px', fontSize: '12px' } });
        listCard.appendChild(inp);
        listCard.appendChild(h('div', { class: 'row', style: { gap: '4px', marginTop: '4px' } },
          h('button', { class: 'btn xs primary', onclick: function () {
            const v = String(inp.value || '').trim().slice(0, 12);
            const res = UG.renameRegion(g, r.id, v);
            if (!res.ok) return ui.toast(res.why, 'warn');
            ui._regionRename = null; g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
          } }, '保存'),
          h('button', { class: 'btn xs ghost', onclick: function () { ui._regionRename = null; ui.rerenderPage(); } }, '取消')));
      } else {
        const btns = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '5px' } },
          h('button', { class: 'btn xs ghost', onclick: function () { ui._regionRename = r.id; ui.rerenderPage(); } }, '命名'),
          h('button', { class: 'btn xs ghost', title: '在地图定位该片区', onclick: function () {
            const m = UG.regionMask(g), W = m ? m.W : city.W, N = city.N;
            const cells = r.cells ? UG.unpackCells(r.cells, W, N) : [];
            let x = 0, y = 0;
            for (const c of cells) { x += c % W; y += (c / W) | 0; }
            const n = cells.length || 1;
            ui.flyTo(x / n, y / n, Math.max((ui.R.cam && ui.R.cam.zoom) || 12, 15));
          } }, '定位'),
          r.key ? h('button', { class: 'btn xs ghost', onclick: function () {
            const res = UG.setRegionKey(g, r.id, false);
            if (!res.ok) return ui.toast(res.why, 'warn');
            g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
          } }, '取消重点') : h('button', { class: 'btn xs ghost', disabled: q.leftKey <= 0 ? true : null, onclick: function () {
            const res = UG.setRegionKey(g, r.id, true);
            if (!res.ok) return ui.toast(res.why, 'warn');
            g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
          } }, '设为重点'),
          h('button', { class: 'btn xs ghost', onclick: function () {
            const res = UG.cancelRegion(g, r.id);
            if (!res.ok) return ui.toast(res.why, 'warn');
            g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
            ui.toast('已取消片区（腾出名额，已建单元保留）', 'info');
          } }, '取消片区'));
        listCard.appendChild(btns);
      }
    }
    wrap.appendChild(listCard);

    // 指标
    wrap.appendChild(h('div', { class: 'ug-card' },
      h('div', { class: 'row between' },
        h('b', null, '年度新增建设用地指标'),
        h('span', { class: 'ug-tag' }, ind.used + ' / ' + ind.quota + ' 点')),
      h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '基础额度按人口（每 8 万人 1 点）；片区内的独立地块按主片区 ×0.8、重点片区 ×0.6 计。')));

    if (pv.hist && pv.hist.length) {
      const hc = h('div', { class: 'ug-card' });
      hc.appendChild(h('b', null, '片区历史'));
      for (const it of pv.hist.slice(0, 8)) {
        const D2 = UG.PLAN_DIRS[it.dir] || UG.PLAN_DIRS.growth;
        const act = it.action === 'cancel' ? '取消' : '续期';
        hc.appendChild(h('div', { class: 'ug-row' },
          h('div', null,
            h('b', { class: 'tiny' }, (it.name || '未命名片区') + ' · ' + D2.name),
            h('div', { class: 'tiny muted' }, Math.floor(it.startYm / 12) + '–' + Math.floor(it.endYm / 12) + ' · ' + it.cells + ' 格' + (it.key ? ' · 重点' : ''))),
          h('span', { class: 'ug-tag' }, act + (it.boost ? ' ' + Math.round(it.boost * 100) + '%' : ''))));
      }
      wrap.appendChild(hc);
    }
    return wrap;
  };

  // 开发单元面板：按线路分组列出站点单元，可改用途与容积率（P1）。
  // 调整只改容量上限与增长权重，人口总量仍走全市曲线，不额外加人。
  // 单个单元卡片（用途 / 容积率 / 三种实施 / 进度）。开发单元页与合页后的城市开发页共用：
  // 返回一个块，由外层决定放在哪张卡里，「片区卡内嵌单元」与「其他单元分组」只差一层容器。
  UG.unitCard = function (ui, g, u) {
    const h = U.h;
    const USE = { housing: '居', jobs: '商', mixed: '混', industrial: '工' };
    const box = h('div', { class: 'ug-unit', style: { padding: '6px 0', borderTop: '1px solid var(--line)' } });
    const cap = UG.unitFarCap(g, u);
    const price = UG.unitPrice(g, u);
    const apply = function (patch) {
      const r = UG.planUnit(g, u.id, patch);
      if (!r.ok) { ui.toast(r.why, 'warn'); return; }
      if (patch.far != null && Math.abs(r.far - patch.far) > 1e-6) ui.toast('容积率上限 ' + r.cap.toFixed(1), 'info');
      g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
    };
    const done = function (r, okTxt) {
      if (!r.ok) { ui.toast(r.why, 'warn'); return; }
      ui.toast(okTxt, 'good');
      g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
    };
    const statusBadge = u.status === 'vacant' ? (u.privOrgName ? ('私铁域·' + u.privOrgName.slice(0, 4)) : '待开发')
      : (u.status === 'listed' ? '挂牌中' : (u.status === 'building' ? ('在建 ' + Math.round((u.built || 0) * 100) + '%') : (u.status === 'stalled' ? '停工' : '已建成')));
    box.appendChild(h('div', { class: 'row between', style: { gap: '4px', flexWrap: 'wrap' } },
      h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } },
        h('b', { class: 'tiny' }, u.stationName + (u.ring === 'core' ? '·核心' : (u.ring === 'outer' ? '·外围' : ''))),
        h('span', { class: 'tiny muted' }, u.cellCount + '格 · ' + U.fmtMoney(price)),
        h('span', { class: 'ug-tag' + (u.status === 'built' ? ' good' : (u.status === 'stalled' ? ' warn' : '')) }, statusBadge)),
      h('div', { class: 'row', style: { gap: '3px' } },
        h('button', { class: 'btn xs ghost', onclick: function () { ui.flyTo(u.x, u.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 18, 20)); } }, '定位'))));
    const ctrlRow = h('div', { class: 'row between', style: { gap: '4px', flexWrap: 'wrap', marginTop: '4px' } },
      h('div', { class: 'row', style: { gap: '3px' } },
        Object.keys(USE).map(function (k) {
          return h('button', { class: 'btn xs' + (u.use === k ? ' primary' : ' ghost'), onclick: function () { apply({ use: k }); } }, USE[k]);
        }),
        h('span', { class: 'tiny muted', style: { marginLeft: '4px' } }, '容'),
        h('button', { class: 'btn xs ghost', onclick: function () { apply({ far: u.far - 0.5 }); } }, '−'),
        h('b', { class: 'tiny' }, u.far.toFixed(1)),
        h('button', { class: 'btn xs ghost', onclick: function () { apply({ far: u.far + 0.5 }); } }, '+'),
        h('span', { class: 'tiny muted' }, '/' + cap.toFixed(1))));
    if (u.status === 'vacant') {
      ctrlRow.appendChild(h('div', { class: 'row', style: { gap: '3px' } },
        h('button', { class: 'btn xs primary', onclick: function () { done(UG.startUnit(g, u.id, 'auction'), '已挂牌'); } }, '挂牌'),
        h('button', { class: 'btn xs', onclick: function () { done(UG.startUnit(g, u.id, 'state'), '政府自持开工'); } }, '自持'),
        h('button', { class: 'btn xs ghost', onclick: function () { const r = UG.startUnit(g, u.id, 'private'); done(r, r.org ? (r.org + ' 接手') : '私铁已接手'); } }, '私铁')));
    } else if (u.status === 'stalled') {
      ctrlRow.appendChild(h('div', { class: 'row', style: { gap: '3px' } },
        h('button', { class: 'btn xs primary', onclick: function () { done(UG.rescueUnit(g, u.id), '已政府接管'); } }, '纾困'),
        h('button', { class: 'btn xs ghost', onclick: function () { done(UG.abandonUnit(g, u.id), '已收回'); } }, '收回')));
    }
    box.appendChild(ctrlRow);
    return box;
  };

  // ================== 城市开发（v5.39 紧凑片区主轴版） ==================
  UG.renderDevTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用城市发展功能。'));
      return wrap;
    }
    const city = g.city;
    const pv = UG.planV2(g);
    const q = UG.regionQuota(g);
    const ym = g.ym();
    const list = UG.unitsOf(g);
    const s = UG.ensure(g);
    const sel = ui._planSel || (ui._planSel = { dir: 'residential', key: false });
    if (UG.PLAN_DIR_KEYS.indexOf(sel.dir) < 0) sel.dir = 'residential';
    const pol = UG.macroPolicyOf(g);

    wrap.appendChild(h('div', { class: 'ug-hero' },
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
        h('b', null, '城市开发'),
        h('div', { class: 'row', style: { gap: '4px' } },
          pol ? h('span', { class: 'ug-tag good' }, pol.name) : null,
          h('span', { class: 'ug-tag' }, (q.tier ? q.tier.name : '—') + ' · 第' + (pv.cycle || 1) + '轮'))),
      h('div', { class: 'pv-stat-grid ug-stat3' },
        h('div', { class: 'pv-stat' }, h('small', null, '片区'), h('b', null, q.used + ' / ' + q.total)),
        h('div', { class: 'pv-stat' }, h('small', null, '重点'), h('b', null, q.usedKey + ' / ' + q.key)),
        h('div', { class: 'pv-stat' }, h('small', null, '片区规模'), h('b', null, q.cells + ' / ' + q.cellCap + ' 格')),
        h('div', { class: 'pv-stat' }, h('small', null, '土地基金'), h('b', null, U.fmtMoney(s.landFund || 0)))),
      devShowBar(ui, h)));

    const startPick = function (mode) {
      if (q.left <= 0) { ui.toast('本轮片区名额已满，请先取消或等待下轮', 'warn'); return; }
      ui.closePanel();
      const pp = ui.tools.startPlanPick({ kind: 'region', dir: sel.dir, key: sel.key });
      pp.mode = mode;
      ui.toast(mode === 'rect' ? '点两个角框出片区（可累加），点底部「提交」' : '按住拖动涂抹格子，点底部「提交」', 'info');
    };
    const newCard = h('div', { class: 'ug-card' },
      h('div', { class: 'row between' },
        h('b', null, '划定新片区'),
        h('span', { class: 'ug-tag ' + (q.left > 0 ? 'good' : 'warn') }, q.left > 0 ? ('余 ' + q.left + ' 席（单片≤' + q.regionCap + '格）') : '名额已满')),
      h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '6px' } },
        UG.PLAN_DIR_KEYS.map(function (k) {
          const D = UG.PLAN_DIRS[k];
          return h('button', {
            class: 'btn xs' + (sel.dir === k ? ' primary' : ' ghost'), 'data-silent': '1',
            title: D.tag + ' · 地价 ×' + D.landMul.toFixed(2),
            onclick: function () { sel.dir = k; ui.rerenderPage(); }
          }, D.name);
        })),
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap', marginTop: '6px' } },
        h('button', {
          class: 'btn xs' + (sel.key ? ' primary' : ' ghost'), 'data-silent': '1',
          disabled: q.leftKey <= 0 ? true : null,
          onclick: function () { sel.key = !sel.key; ui.rerenderPage(); }
        }, (sel.key ? '✓ ' : '') + '重点片区（余 ' + q.leftKey + '）'),
        h('div', { class: 'row', style: { gap: '4px' } },
          h('button', { class: 'btn xs primary', onclick: function () { startPick('rect'); } }, '框选'),
          h('button', { class: 'btn xs', onclick: function () { startPick('brush'); } }, '画笔'))));
    wrap.appendChild(newCard);

    const regOpen = ui._regUnitsOpen || (ui._regUnitsOpen = {});
    const regF = ui._regUnitFilter || (ui._regUnitFilter = {});
    for (let ri = 0; ri < pv.regions.length; ri++) {
      const r = pv.regions[ri];
      const D = UG.planDirOf(r.dir);
      const left = Math.max(0, (r.nextReviewYm || 0) - ym);
      const regCells = r.cells ? UG.unpackCells(r.cells, city.W, city.N) : [];
      let streetIn = 0;
      for (let k = 0; k < regCells.length; k++) if (city.street[regCells[k]]) streetIn++;
      const builtPct = r.cellCount ? Math.round(streetIn / r.cellCount * 100) : 0;

      const mine = [];
      for (let k = 0; k < list.length; k++) if (list[k].inRegion && list[k].regionId === ri) mine.push(list[k]);
      const pubVacant = mine.filter(function (u) { return u.status === 'vacant' && !u.privOrgId; });
      const privVacant = mine.filter(function (u) { return u.status === 'vacant' && !!u.privOrgId; });
      const activeN = mine.filter(function (u) { return u.status === 'building' || u.status === 'built' || u.status === 'listed'; }).length;

      const inv = UG.invOf(g, r);
      const ilv = inv ? (inv.lv | 0) : 0;
      const nextLv = Math.min(UG.INV_MAX_LV, ilv + 1);
      const invCost = UG.invCost(g, r, nextLv);

      const card = h('div', { class: 'ug-card' });
      card.appendChild(h('div', { class: 'row between', style: { gap: '4px', flexWrap: 'wrap' } },
        h('div', { class: 'row', style: { gap: '5px' } },
          h('span', { class: 'ug-dot', style: { background: r.key ? '#b45309' : (D.color || '#2563eb') } }),
          h('b', null, r.name || '未命名片区'),
          h('span', { class: 'ug-tag' }, D.name),
          r.key ? h('span', { class: 'ug-tag good' }, '重点') : null),
        h('span', { class: 'tiny muted' }, r.cellCount + '格 · 建成' + builtPct + '% · ' + (left > 0 ? (left + '月评审') : '待评审'))));

      if (ui._regionRename === r.id) {
        const inp = h('input', { type: 'text', maxlength: '12', value: r.name || '', placeholder: '片区名称', style: { width: '100%', marginTop: '6px', padding: '4px 6px', fontSize: '12px' } });
        card.appendChild(inp);
        card.appendChild(h('div', { class: 'row', style: { gap: '4px', marginTop: '4px' } },
          h('button', { class: 'btn xs primary', onclick: function () {
            const res = UG.renameRegion(g, r.id, String(inp.value || '').trim().slice(0, 12));
            if (!res.ok) return ui.toast(res.why, 'warn');
            ui._regionRename = null; g.touch(); ui.markUnsaved(); ui.rerenderPage();
          } }, '保存'),
          h('button', { class: 'btn xs ghost', onclick: function () { ui._regionRename = null; ui.rerenderPage(); } }, '取消')));
      } else {
        const runBatch = function (targets, mode) {
          let okN = 0, totalAmt = 0, lastWhy = '';
          for (const u of targets) {
            const res = UG.startUnit(g, u.id, mode);
            if (res && res.ok) { okN++; totalAmt += (res.cost || res.price || 0); }
            else if (res && res.why && !lastWhy) lastWhy = res.why;
          }
          if (okN > 0) {
            g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
            const lb = mode === 'auction' ? '挂牌' : (mode === 'state' ? '自持开工' : '私铁开发');
            ui.toast('已批量' + lb + ' ' + okN + ' 个单元' + (totalAmt ? ('（' + U.fmtMoney(totalAmt) + '）') : ''), 'good');
          } else ui.toast(lastWhy || '暂无可处理单元', 'warn');
        };
        card.appendChild(h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '6px' } },
          ilv < UG.INV_MAX_LV ? h('button', { class: 'btn xs primary', onclick: function () {
            const res = UG.investRegion(g, r.id);
            if (!res.ok) return ui.toast(res.why, 'warn');
            g.touch(); ui.markUnsaved(); ui.scheduleAutosave(); ui.rerenderPage();
            ui.toast('整备 Lv' + res.lv + ' 已投入 ' + U.fmtMoney(res.cost), 'good');
          } }, '整备Lv' + nextLv + ' · ' + U.fmtMoney(invCost)) : h('span', { class: 'ug-tag good' }, '整备满级'),
          pubVacant.length ? h('button', { class: 'btn xs', title: '仅挂牌公营/储备单元（私铁站域默认保留给私铁）', onclick: function () { runBatch(pubVacant, 'auction'); } }, '全挂牌(' + pubVacant.length + ')') : null,
          pubVacant.length ? h('button', { class: 'btn xs', title: '政府自持开发公营/储备单元', onclick: function () { runBatch(pubVacant, 'state'); } }, '全自持(' + pubVacant.length + ')') : null,
          (privVacant.length && CM.Private && CM.Private.enabled && CM.Private.enabled(g)) ? h('button', { class: 'btn xs ghost', title: '立即触发私铁站域开发', onclick: function () { runBatch(privVacant, 'private'); } }, '私铁开发(' + privVacant.length + ')') : null,
          (pubVacant.length + privVacant.length) ? h('button', { class: 'btn xs ghost', onclick: function () {
            let n = 0;
            for (const u of pubVacant.concat(privVacant)) if (UG.planUnit(g, u.id, { far: UG.unitFarCap(g, u) }).ok) n++;
            if (n) { g.touch(); ui.markUnsaved(); ui.rerenderPage(); ui.toast('已拉满 ' + n + ' 个单元容积率', 'info'); }
          } }, '容积率满') : null,
          h('button', { class: 'btn xs ghost', onclick: function () {
            let x = 0, y = 0; for (const c of regCells) { x += c % city.W; y += (c / city.W) | 0; }
            const n = regCells.length || 1; ui.flyTo(x / n, y / n, Math.max((ui.R.cam && ui.R.cam.zoom) || 12, 15));
          } }, '定位'),
          h('button', { class: 'btn xs ghost', onclick: function () { ui._regionRename = r.id; ui.rerenderPage(); } }, '改名'),
          r.key ? h('button', { class: 'btn xs ghost', onclick: function () { UG.setRegionKey(g, r.id, false); g.touch(); ui.rerenderPage(); } }, '消重点')
            : (q.leftKey > 0 ? h('button', { class: 'btn xs ghost', onclick: function () { const res = UG.setRegionKey(g, r.id, true); if (!res.ok) return ui.toast(res.why, 'warn'); g.touch(); ui.rerenderPage(); } }, '重点') : null),
          h('button', { class: 'btn xs ghost', onclick: function () { UG.cancelRegion(g, r.id); g.touch(); ui.rerenderPage(); ui.toast('已取消片区', 'info'); } }, '取消')));
      }

      if (mine.length) {
        const isOpen = !!regOpen[r.id];
        card.appendChild(h('div', { class: 'row between', style: { marginTop: '6px', paddingTop: '5px', borderTop: '1px dashed var(--line)' } },
          h('span', { class: 'tiny muted' }, '单元 ' + mine.length + ' 个（公域待开发 ' + pubVacant.length + ' · 私铁域 ' + privVacant.length + ' · 进行/建成 ' + activeN + '）'),
          h('button', { class: 'btn xs ghost', onclick: function () { regOpen[r.id] = !isOpen; ui.rerenderPage(); } }, isOpen ? '收起 ▴' : '展开明细 ▾')));
        if (isOpen) {
          const curF = regF[r.id] || ((pubVacant.length + privVacant.length) ? 'vacant' : 'all');
          card.appendChild(h('div', { class: 'seg-ctl sm', style: { margin: '4px 0' } },
            h('button', { class: curF === 'vacant' ? 'on' : '', onclick: function () { regF[r.id] = 'vacant'; ui.rerenderPage(); } }, '待开发'),
            h('button', { class: curF === 'all' ? 'on' : '', onclick: function () { regF[r.id] = 'all'; ui.rerenderPage(); } }, '全部'),
            h('button', { class: curF === 'active' ? 'on' : '', onclick: function () { regF[r.id] = 'active'; ui.rerenderPage(); } }, '进行·建成')));
          const filtered = curF === 'vacant' ? mine.filter(function (u) { return u.status === 'vacant'; })
            : (curF === 'active' ? mine.filter(function (u) { return u.status !== 'vacant'; }) : mine);
          for (const u of filtered.slice(0, 16)) card.appendChild(UG.unitCard(ui, g, u));
        }
      }
      wrap.appendChild(card);
    }
    if (!pv.regions.length) {
      wrap.appendChild(h('div', { class: 'ug-card' },
        h('b', null, '还没有开发片区'),
        h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '上方选好新城类型后点「框选」划出片区，即可一键整备和批量出让/自持开发。')));
    }

    const rest = [];
    for (let k = 0; k < list.length; k++) if (!(list[k].inRegion && pv.regions[list[k].regionId])) rest.push(list[k]);
    if (rest.length) {
      const open = ui._unitsRestOpen === true;
      const rc = h('div', { class: 'ug-card' });
      rc.appendChild(h('div', { class: 'row between' },
        h('span', { class: 'tiny muted' }, '片区外站点单元 · ' + rest.length + ' 个（含私铁沿线默认自建单元）'),
        h('button', { class: 'btn xs ghost', onclick: function () { ui._unitsRestOpen = !open; ui.rerenderPage(); } }, open ? '收起' : '展开')));
      if (open) for (const u of rest.slice(0, 16)) rc.appendChild(UG.unitCard(ui, g, u));
      wrap.appendChild(rc);
    }

    // ---------- 片区历史 ----------
    if (pv.hist && pv.hist.length) {
      const hc = h('div', { class: 'ug-card' });
      hc.appendChild(h('b', null, '片区历史'));
      for (const it of pv.hist.slice(0, 8)) {
        const D2 = UG.PLAN_DIRS[it.dir] || UG.PLAN_DIRS.growth;
        hc.appendChild(h('div', { class: 'ug-row' },
          h('div', null,
            h('b', { class: 'tiny' }, (it.name || '未命名片区') + ' · ' + D2.name),
            h('div', { class: 'tiny muted' }, Math.floor(it.startYm / 12) + '–' + Math.floor(it.endYm / 12) + ' · ' + it.cells + ' 格' + (it.key ? ' · 重点' : ''))),
          h('span', { class: 'ug-tag' }, (it.action === 'cancel' ? '取消' : '续期') + (it.boost ? ' ' + Math.round(it.boost * 100) + '%' : ''))));
      }
      wrap.appendChild(hc);
    }
    return wrap;
  };

  UG.renderUnitsTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用城市发展功能。'));
      return wrap;
    }
    const list = UG.unitsOf(g);
    const sum = UG.unitSummary(g, list);
    const ind = UG.indicInfo(g);
    const USE = { housing: '居住', jobs: '就业', mixed: '混合', industrial: '工业' };
    const unitMax = UG.unitMaxCells(g), unitSide = UG.unitMaxSide(g);
    wrap.appendChild(h('div', { class: 'ug-hero' },
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
        h('b', null, '开发单元'),
        h('span', { class: 'ug-tag' }, sum.units + ' 个单元 · ' + sum.cells + ' 格')),
      h('div', { class: 'pv-stat-grid' },
        h('div', { class: 'pv-stat' }, h('small', null, '覆盖车站'), h('b', null, sum.stations + ' 座')),
        h('div', { class: 'pv-stat' }, h('small', null, '覆盖建成区'), h('b', null, (sum.share * 100).toFixed(1) + '%')),
        h('div', { class: 'pv-stat' }, h('small', null, '独立 / 储备地块'), h('b', null, sum.standalone + ' / ' + (sum.planUnits || 0)))),
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
        h('span', { class: 'ug-tag' }, '今年新增建设用地 ' + ind.used + ' / ' + ind.quota + ' 点'),
        h('span', { class: 'ug-tag' }, '土地基金 ' + U.fmtMoney(UG.ensure(g).landFund || 0)),
        h('button', { class: 'btn xs', onclick: function () { ui.openPage('development', 'plan', { root: true }); } }, '编制规划'),
        h('button', { class: 'btn xs primary', disabled: ind.left <= 0 ? true : null, onclick: function () {
          if (ind.left <= 0) { ui.toast('今年新增建设用地指标已用完，明年 1 月重置', 'warn'); return; }
          ui.closePanel();
          ui.tools.setTool('select');
          ui.tools.developmentPick = { game: g, first: null, mode: 'unit' };
          ui.toast('点击第一个角，再点对角完成圈地（至少 9 格、每边最多 ' + unitSide + ' 格、上限 ' + unitMax + ' 格；每 12 格耗 1 点指标，重点规划地区内六折）', 'info');
        } }, '圈地新建单元')),
      devShowBar(ui, h),
      h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
        '每个已运营车站在 800 米内自动划定开发单元（400 米内为核心环，其余为外围环），用途按现有用地判定；' +
        '片区内的成片空地会自动聚成「储备地块」（按当前城市规模每块不超过 ' + unitMax + ' 格），所以片区里没有车站的地方也长得出城区。' +
        '单元形状按现状路网与地形切分，不满意可以点「微调边界」用画笔增减格子。' +
        '调整用途与容积率会改变这片地能容纳的人口与岗位；全市人口总量仍按曲线增长，只是增长更愿意落在容量还有余量的地方。' +
        '容积率上限随枢纽能级提高（社区站 2.5 → 超级枢纽 4.2），所在规划地区还会再加 0.3–0.8；' +
        '重点地区内的单元地价更高、工期更短，圈独立地块的指标也打六折；片区外圈地必须距车站 1.5 km 内，且人口岗位容量打八五折。')));
    const lm = buildStationLineMap(g);
    const pvU = UG.planV2(g, false);
    const groups = new Map();
    for (const u of list) {
      const lids = lm.get(u.station) || [];
      // 储备地块按所属片区单独成组，别和玩家自己圈的独立地块混在一起
      const key = lids.length ? lids[0] : (u.kind === 'plan' ? ('P' + (u.regionId | 0)) : '');
      let grp = groups.get(key);
      if (!grp) { grp = { lid: key, units: [] }; groups.set(key, grp); }
      grp.units.push(u);
    }
    const grpTitle = function (grp) {
      if (grp.lid && grp.lid.charAt(0) === 'P' && typeof grp.lid === 'string' && /^P\d+$/.test(grp.lid)) {
        const reg = pvU && pvU.regions ? pvU.regions[parseInt(grp.lid.slice(1), 10)] : null;
        return (reg && reg.name ? reg.name : '片区') + ' · 储备地块';
      }
      const L = g.net.lines[grp.lid];
      return L ? L.name : '独立地块';
    };
    const order = Array.from(groups.values()).sort(function (a, b) { return b.units.length - a.units.length; });
    const showAll = ui._unitsShowAll === true;      // 每组默认 5 个，点开看全部（面板太长不好翻）
    for (const grp of order) {
      const card = h('div', { class: 'ug-card' });
      card.appendChild(h('div', { class: 'row between' },
        h('b', null, grpTitle(grp) + ' · ' + grp.units.length + ' 个单元'),
        grp.units.length > 5 ? h('button', { class: 'btn xs ghost', onclick: function () {
          ui._unitsShowAll = !showAll; ui.rerenderPage();
        } }, showAll ? '收起' : ('显示全部 ' + grp.units.length)) : null));
      for (const u of grp.units.slice(0, showAll ? 999 : 5)) card.appendChild(UG.unitCard(ui, g, u));
    }
    if (!list.length) {
      wrap.appendChild(h('div', { class: 'ug-card' },
        h('b', null, '还没有开发单元'),
        h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '先建车站并接入运营线路，车站周边会自动划定开发单元。')));
    }
    return wrap;
  };

  // 存量（旧版）季度挂牌卡片：旧存档的 s.auctions 仍按 legacy 规则落槌/自持/捂地。
  // 旧拍卖页与「土地市场」页共用，不让旧档玩家失去落槌入口。
  UG.legacyAuctionCards = function (ui, g, s, wrap) {
    const h = U.h;
    if (s.auctions.length) {
      for (const a of s.auctions) {
        const isPriv = a.bidderType === 'private';
        const todCost = Math.max(400, Math.round(a.basePrice * 0.35));
        const modeCol = (UG.ZONING_MODES[a.domMode] || UG.ZONING_MODES[3]).color;
        const card = h('div', { class: 'ug-card ug-auction-card' },
          h('div', { class: 'row between', style: { gap: '6px' } },
            h('div', { class: 'row', style: { gap: '6px' } },
              h('span', { class: 'ug-dot', style: { background: modeCol } }),
              h('b', null, a.name)),
            h('button', { class: 'btn xs ghost', title: '在地图定位该宗地', onclick: function () {
              ui.flyTo(a.cx, a.cy, Math.max((ui.R.cam && ui.R.cam.zoom) || 18, 20));
            } }, '定位')),
          h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
            '面积 ' + a.cellCount + ' 格 · 轨道溢价 ×' + a.avgRailMul.toFixed(2) + (a.hubLv >= 2 ? (' · 依托 Lv.' + a.hubLv + ' 枢纽「' + a.hubName + '」') : ' · 无高能级枢纽加成')),
          h('div', { class: 'row between', style: { marginTop: '6px', padding: '6px 8px', borderRadius: '6px', background: isPriv ? 'rgba(217,119,6,0.10)' : 'rgba(59,130,246,0.08)' } },
            h('div', null,
              h('div', { class: 'tiny', style: { fontWeight: 600, color: isPriv ? '#b45309' : 'var(--text)' } },
                isPriv ? ('私铁举牌：' + a.bidderName + '（溢价 +' + a.premiumPct + '%）') : ('市场竞价：' + a.bidderName)),
              h('div', { class: 'tiny muted' }, '底价 ' + U.fmtMoney(a.basePrice))),
            h('b', { style: { fontSize: '15px', color: '#0f7f5c' } }, U.fmtMoney(a.finalPrice))),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
            h('button', { class: 'btn xs primary', onclick: function () {
              const r = UG.acceptAuction(g, a.id);
              if (!r.ok) return ui.toast(r.why, 'bad');
              g.touch(); ui.markUnsaved(); ui.rerenderPage();
              ui.toast('成交入账 ' + U.fmtMoney(r.price), 'good');
            } }, '落槌出让 +' + U.fmtMoney(a.finalPrice)),
            h('button', { class: 'btn xs', onclick: function () {
              const r = UG.convertAuctionToTod(g, a.id);
              if (!r.ok) return ui.toast(r.why, 'bad');
              g.touch(); ui.markUnsaved(); ui.rerenderPage();
              ui.toast('已转政府自持 TOD', 'good');
            } }, '自持 TOD · ' + U.fmtMoney(todCost)),
            h('button', { class: 'btn xs ghost', onclick: function () {
              UG.holdAuction(g, a.id);
              g.touch(); ui.markUnsaved(); ui.rerenderPage();
              ui.toast('已转入「捂地留白」，等待轨交落地再拍', 'info');
            } }, '流拍捂地')));
        wrap.appendChild(card);
      }
    } else {
      wrap.appendChild(h('div', { class: 'ug-card' },
        h('b', null, '当前暂无挂牌地块'),
        h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
          '新挂牌统一在「开发单元」页发起（选「挂牌出让」）；这里只结算旧存档遗留的季度挂牌。')));
    }
  };

  UG.renderAuctionTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用土地拍卖市场。'));
      return wrap;
    }
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const nextQ = Math.max(0, UG.AUCTION_PERIOD - (ym - (s.lastAuctionYm || ym)));

    // 1) 顶栏总览与快捷工具入口
    const hero = h('div', { class: 'ug-hero' },
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
        h('b', null, '季度土地拍卖市场'),
        h('span', { class: 'ug-tag' }, s.auctions.length ? ('本季挂牌 ' + s.auctions.length + ' 宗') : ('距下季挂牌 ' + nextQ + ' 月'))),
      h('div', { class: 'pv-stat-grid' },
        h('div', { class: 'pv-stat' }, h('small', null, '累计出让收入'), h('b', { style: { color: '#0f7f5c' } }, U.fmtMoney(s.stats.landRevenue || 0))),
        h('div', { class: 'pv-stat' }, h('small', null, '自持 TOD 月租累计'), h('b', { style: { color: '#1d4ed8' } }, U.fmtMoney(s.stats.todRentTotal || 0)))),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
        h('button', { class: 'btn xs primary', onclick: function () { ui.openPage('development', 'plan', { root: true }); } }, CM.icon('map', 14), '去编制规划'),
        h('button', { class: 'btn xs', title: '仅对公营线路车站周边自动控规，默认跳过私铁线路（由私铁自主开发）', onclick: function () {
          const r = UG.autoZoneAroundRail(g);
          g.touch(); ui.markUnsaved(); ui.rerenderPage();
          const skipTxt = r.skippedPrivate ? ('，已默认跳过 ' + r.skippedPrivate + ' 座私铁车站') : '';
          ui.toast(r.changed ? ('已在公营轨交周边自动控规 ' + r.changed + ' 格，新增挂牌 ' + r.auctions + ' 宗' + skipTxt) : ('公营轨交周边已控规完成' + skipTxt), 'info');
        } }, '轨道周边自动控规'),
        s.auctions.length > 1 ? h('button', { class: 'btn xs good', onclick: function () {
          const r = UG.acceptAllAuctions(g);
          if (r.ok) { g.touch(); ui.markUnsaved(); ui.rerenderPage(); ui.toast('已全部落槌成交 ' + r.count + ' 宗，入账 ' + U.fmtMoney(r.total), 'good'); }
        } }, '全部成交') : null));
    wrap.appendChild(hero);

    // 2) 当季待拍地块卡片（存量旧挂牌）
    UG.legacyAuctionCards(ui, g, s, wrap);

    // 3) 开发中项目 & 自持 TOD 台账
    const activeProj = s.projects.filter(function (p) { return p.monthsLeft > 0 || p.ownerType === 'private'; });
    if (activeProj.length || s.todHoldings.length) {
      const ledger = h('div', { class: 'ug-card' });
      ledger.appendChild(h('b', null, '开发进度与自持 TOD 收益'));
      for (const p of activeProj.slice(-8).reverse()) {
        const totalM = p.devMonths || UG.DEV_MONTHS;
        const pct = Math.min(100, Math.round((1 - Math.max(0, p.monthsLeft) / totalM) * 100));
        const tagTxt = p.selfDev ? (' · 私铁自建 +' + (p.bonusPct || 30) + '%产城/+' + (p.rentBonusPct || 25) + '%租') : '';
        ledger.appendChild(h('div', { class: 'ug-row' },
          h('div', null,
            h('b', { class: 'tiny' }, p.name + ' · ' + p.orgName),
            h('div', { class: 'tiny muted' }, (p.monthsLeft > 0 ? ('开发导入中 ' + pct + '%（剩 ' + p.monthsLeft + ' 月）') : ('已建成 · 累计物业 ' + U.fmtMoney(p.rentTotal || 0))) + tagTxt)),
          h('span', { class: 'ug-tag good' }, p.ownerType === 'private' ? ('+' + U.fmtMoney(p.lastRent || p.baseRentM) + '/月') : (pct + '%'))));
      }
      for (const t of s.todHoldings.slice(-8).reverse()) {
        ledger.appendChild(h('div', { class: 'ug-row' },
          h('div', null,
            h('b', { class: 'tiny' }, t.name),
            h('div', { class: 'tiny muted' }, '累计收租 ' + U.fmtMoney(t.rentTotal || 0) + (t.monthsLeft > 0 ? (' · 导入剩 ' + t.monthsLeft + ' 月') : ' · 成熟收租'))),
          h('span', { class: 'ug-tag good' }, '+' + U.fmtMoney(t.lastRent || t.baseRentM) + '/月')));
      }
      wrap.appendChild(ledger);
    }

    // 4) 兼容旧存档提示（若有未结清的旧版发展/物业合同）
    const hasLegacyDev = !!(g.development && g.development.active);
    const legacyProps = Array.isArray(g.propertyContracts) ? g.propertyContracts.length : 0;
    if (hasLegacyDev || legacyProps > 0) {
      wrap.appendChild(h('div', { class: 'note tiny' },
        '旧存档兼容：另有 ' + (hasLegacyDev ? '1 个旧版片区发展项目' : '') + (hasLegacyDev && legacyProps ? '与 ' : '') + (legacyProps ? (legacyProps + ' 份旧版站城物业合同') : '') + ' 仍在后台按月正常结算中。'));
    }

    return wrap;
  };

  UG.renderHubsTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用枢纽与都市圈演进。'));
      return wrap;
    }
    const s = UG.ensure(g);
    UG.refreshHubs(g);
    const ci = (g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;

    // 1) 都市圈演进阶段（含配额加成）
    for (const ck of cityKeysOf(g)) {
      const stg = UG.stageInfo(g, ck);
      const pct = Math.round((stg.stage / 3) * 100);
      const bonusTxt = stg.stage >= 3 ? '常规片区 +1 · 重点片区 +2' : (stg.stage >= 2 ? '重点片区 +1' : '暂无配额加成');
      wrap.appendChild(h('div', { class: 'ug-hero' },
        h('div', { class: 'row between' },
          h('b', null, (ck === 'main' ? '都市圈演进阶段' : (stg.cityName + ' · 都市圈演进')) + '：' + stg.meta.name),
          h('span', { class: 'ug-tag good' }, '增长 ×' + stg.meta.growthMul.toFixed(2))),
        h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, stg.meta.desc + ' · ' + bonusTxt),
        h('div', { class: 'pv-bar' }, h('div', { style: { width: Math.max(8, pct) + '%', background: '#d97706' } })),
        stg.nextMeta ? h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '下一阶段「' + stg.nextMeta.name + '」：' + stg.nextMeta.desc) : h('div', { class: 'tiny', style: { marginTop: '4px', color: '#0f7f5c' } }, '已达最高都市圈能级')));
    }

    // 2) 全市宏观战略（36 个月冷却）
    const activePol = UG.macroPolicyOf(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const sincePol = s.macroPolicy && s.macroPolicy.sinceYm != null ? (ym - s.macroPolicy.sinceYm) : UG.MACRO_POLICY_COOLDOWN;
    const polLeft = Math.max(0, UG.MACRO_POLICY_COOLDOWN - sincePol);
    const polCard = h('div', { class: 'ug-card' });
    polCard.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
      h('b', null, '全市宏观战略'),
      h('span', { class: 'ug-tag ' + (activePol ? 'good' : '') },
        activePol ? (activePol.name + (polLeft > 0 ? (' · 冷却 ' + polLeft + ' 月') : ' · 可切换')) : '未设定（可随时启用）')));
    const polGrid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px', marginTop: '6px' } });
    for (const pol of UG.MACRO_POLICIES) {
      const isAct = activePol && activePol.id === pol.id;
      polGrid.appendChild(h('button', {
        class: 'ug-row',
        style: {
          flexDirection: 'column', alignItems: 'flex-start', gap: '2px', padding: '7px 8px', textAlign: 'left', cursor: 'pointer',
          border: isAct ? '1.5px solid #0f7f5c' : '1px solid var(--border, rgba(15,23,42,.12))',
          background: isAct ? 'rgba(15,127,92,.08)' : 'transparent', borderRadius: '8px'
        },
        title: pol.desc,
        onclick: function () {
          const r = UG.setMacroPolicy(g, pol.id);
          if (!r.ok) return ui.toast(r.why, 'bad');
          g.touch(); ui.markUnsaved(); ui.rerenderPage();
          ui.toast('已启用全市战略：' + pol.name, 'good');
        }
      },
        h('div', { class: 'row between', style: { width: '100%', gap: '4px' } },
          h('b', { class: 'tiny' }, pol.name),
          isAct ? h('span', { class: 'ug-tag good' }, '生效中') : null),
        h('div', { class: 'tiny', style: { color: '#b45309' } }, pol.tag),
        h('div', { class: 'tiny muted', style: { lineHeight: '1.35' } }, pol.desc)));
    }
    polCard.appendChild(polGrid);
    wrap.appendChild(polCard);

    // 3) 高能级枢纽晋升台（默认隐藏普通 Lv.1，提供 Lv.3/4 地图显示开关）
    const hubs = s.hubList || [];
    const show = ui._devShow || (ui._devShow = { regions: true, units: true, outside: false, hubs: true });
    const showHubsOnMap = show.hubs !== false;
    const showLv1 = !!ui._showLv1Hubs;
    const hiHubs = hubs.filter(function (hb) { return hb.lv >= 2 || hb.eligibleNext; });
    const lv1Count = Math.max(0, hubs.length - hiHubs.length);
    const shownHubs = showLv1 ? hubs.slice(0, 24) : (hiHubs.length ? hiHubs.slice(0, 20) : hubs.slice(0, 6));
    const readyCount = hubs.filter(function (hb) { return !!hb.eligibleNext; }).length;

    const card = h('div', { class: 'ug-card' });
    card.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
      h('b', null, '高能级枢纽晋升台'),
      h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } },
        readyCount > 0 ? h('span', { class: 'ug-tag good' }, '可晋升 ' + readyCount + ' 座') : null,
        h('button', {
          class: 'btn xs ' + (showHubsOnMap ? 'primary' : 'ghost'),
          title: '在 2D 地图上显示/隐藏 Lv.3 与 Lv.4 枢纽徽章',
          onclick: function () {
            show.hubs = !showHubsOnMap;
            if (ui.R && ui.R.dirty) ui.R.dirty();
            ui.rerenderPage();
          }
        }, 'Lv.3/4枢纽 ' + (showHubsOnMap ? '开' : '关')),
        lv1Count > 0 ? h('button', {
          class: 'btn xs ghost',
          onclick: function () { ui._showLv1Hubs = !showLv1; ui.rerenderPage(); }
        }, showLv1 ? '收起 Lv.1' : ('Lv.1 (' + lv1Count + ')')) : null)));

    if (!hubs.length) {
      card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, '尚无运营车站，开通线路并聚客后即可形成分级枢纽。'));
    } else {
      for (const hb of shownHubs) {
        const tier = UG.HUB_TIERS[hb.lv] || UG.HUB_TIERS[1];
        const nextTier = hb.eligibleNext ? UG.HUB_TIERS[hb.eligibleNext] : null;
        const upCost = nextTier ? Math.round(nextTier.upgradeCost * ci) : 0;
        card.appendChild(h('div', { class: 'ug-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '4px' } },
          h('div', { class: 'row between' },
            h('div', { class: 'row', style: { gap: '6px' } },
              h('span', { class: 'ug-lv-badge', style: { background: tier.color } }, 'Lv.' + hb.lv),
              h('b', { class: 'tiny' }, hb.name),
              h('span', { class: 'tiny muted' }, tier.name)),
            h('button', { class: 'btn xs ghost', title: '在地图定位该枢纽', onclick: function () {
              ui.flyTo(hb.x, hb.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 18, 22));
            } }, '定位')),
          h('div', { class: 'tiny muted' },
            hb.lineN + ' 线接驳 · 日客流 ' + U.fmtPeople(hb.flow) + (hb.lv >= 2 ? (' · 地价 ×' + hb.landMul.toFixed(2) + ' · 提前开放 ' + hb.earlyYears + ' 年') : '')),
          nextTier ? h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: 'tiny', style: { color: '#b45309' } },
              '晋升收益：地价 ×' + nextTier.landMul.toFixed(2) + ' · 辐射 ' + (nextTier.radius * (CFG.CELL_M || 160) / 1000).toFixed(1) + ' km'),
            h('button', { class: 'btn xs primary', onclick: function () {
              const r = UG.upgradeHub(g, hb.id);
              if (!r.ok) return ui.toast(r.why, 'bad');
              g.touch(); ui.markUnsaved(); ui.rerenderPage();
              ui.toast(hb.name + ' 已晋升 Lv.' + r.lv + ' ' + UG.HUB_TIERS[r.lv].name, 'good');
            } }, '晋升 Lv.' + nextTier.lv + ' · ' + U.fmtMoney(upCost)))
            : (hb.lv < 4 ? h('div', { class: 'tiny muted' }, hb.nextNeed) : h('div', { class: 'tiny', style: { color: '#0f7f5c' } }, '已达最高枢纽能级 Lv.4'))));
      }
    }
    wrap.appendChild(card);
    return wrap;
  };

  UG.renderZonesTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用片区控规。'));
      return wrap;
    }
    const s = UG.ensure(g);
    const stats = UG.regionStats(g);
    const openRegs = stats.filter(function (r) { return r.open; }).sort(function (a, b) {
      const aw = a.balanceTag !== '职住均衡' ? 1 : 0;
      const bw = b.balanceTag !== '职住均衡' ? 1 : 0;
      if (aw !== bw) return bw - aw;
      return (b.pop + b.jobs) - (a.pop + a.jobs);
    });
    const lockedRegs = stats.filter(function (r) { return !r.open && r.openYear != null; }).sort(function (a, b) { return a.openYear - b.openYear; });

    function regionAnchor(rg) {
      const raw = g.city && g.city.regions && g.city.regions[rg.idx];
      if (raw && raw.cx != null && raw.cy != null) return { x: raw.cx, y: raw.cy };
      if (rg.nearestSt) return { x: rg.nearestSt.x, y: rg.nearestSt.y };
      const city = g.city;
      if (!city) return null;
      let sx = 0, sy = 0, cnt = 0;
      for (let c = 0; c < city.N; c++) {
        if (city.region[c] === rg.idx && city.landFrac[c] >= 0.5) {
          sx += (c % city.W) + 0.5; sy += ((c / city.W) | 0) + 0.5; cnt++;
        }
      }
      return cnt ? { x: sx / cnt, y: sy / cnt } : null;
    }

    // 1) 职住失衡与轨交走廊建议
    const diagCard = h('div', { class: 'ug-card' });
    const warnCount = openRegs.filter(function (r) { return r.balanceTag !== '职住均衡'; }).length;
    diagCard.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
      h('b', null, '职住失衡与走廊建议'),
      h('span', { class: 'ug-tag ' + (warnCount ? 'warn' : 'good') }, warnCount ? ('失衡 ' + warnCount + ' 区') : '全域职住均衡')));
    for (const rg of openRegs.slice(0, 10)) {
      const warn = rg.balanceTag !== '职住均衡';
      const advice = rg.balanceTag.indexOf('缺岗位') >= 0 ? '建议划定商务/产业区补岗位' : (rg.balanceTag.indexOf('缺居住') >= 0 ? '建议划定居住新城补住宅' : '可按客流重点提升 TOD 容积率');
      diagCard.appendChild(h('div', { class: 'ug-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '4px' } },
        h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
          h('div', { class: 'row', style: { gap: '6px' } },
            h('b', { class: 'tiny' }, rg.name),
            h('span', { class: 'ug-tag ' + (warn ? 'warn' : 'good') }, rg.balanceTag)),
          h('div', { class: 'row', style: { gap: '4px' } },
            h('button', { class: 'btn xs ghost', onclick: function () {
              const pt = regionAnchor(rg);
              if (!pt) return ui.toast('未找到该区坐标', 'bad');
              ui.flyTo(pt.x, pt.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 16, 18));
            } }, '定位'),
            warn ? h('button', { class: 'btn xs primary', onclick: function () {
              const pt = regionAnchor(rg);
              if (pt) ui.flyTo(pt.x, pt.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 16, 18));
              ui.openPage('development', 'dev', { root: true });
              ui.toast('已定位「' + rg.name + '」：' + advice, 'good');
            } }, '去此划片区') : null)),
        h('div', { class: 'tiny muted' }, '人口 ' + U.fmtPeople(rg.pop) + ' · 岗位 ' + U.fmtPeople(rg.jobs) + ' · ' + advice)));
    }
    wrap.appendChild(diagCard);

    // 2) 未开放新区解锁倒计时
    if (lockedRegs.length) {
      const lockCard = h('div', { class: 'ug-card' });
      lockCard.appendChild(h('div', { class: 'row between' },
        h('b', null, '待开放新区解锁倒计时'),
        h('span', { class: 'ug-tag' }, '已提前开放 ' + (s.stats.earlyUnlocks || s.earlyUnlocks || 0) + ' 个')));
      const curY = (g.clock && g.clock.y) || 2020;
      for (const rg of lockedRegs.slice(0, 8)) {
        const leftY = Math.max(0, rg.openYear - curY);
        const distTxt = rg.nearestSt ? ('距「' + rg.nearestSt.name + '」' + (rg.nearestDist * (CFG.CELL_M || 160) / 1000).toFixed(1) + ' km') : '未接通轨交';
        lockCard.appendChild(h('div', { class: 'ug-row' },
          h('div', null,
            h('b', { class: 'tiny' }, rg.name),
            h('div', { class: 'tiny muted' }, '原定 ' + rg.openYear + ' 年（约 ' + leftY + ' 年后） · ' + distTxt)),
          h('div', { class: 'row', style: { gap: '4px' } },
            h('span', { class: 'ug-tag' }, rg.nearestSt ? '已触达待窗口' : '待通车'),
            h('button', { class: 'btn xs ghost', onclick: function () {
              const pt = regionAnchor(rg);
              if (pt) ui.flyTo(pt.x, pt.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 16, 18));
            } }, '定位'))));
      }
      wrap.appendChild(lockCard);
    }

    return wrap;
  };

  // 城市大势：都市圈阶段 + 全市宏观战略 + 高能级枢纽晋升 + 职住走廊建议 + 新区解锁倒计时。
  UG.renderCityTab = function (ui, g) {
    const wrap = U.h('div', { class: 'ug-wrap' });
    const hubEl = UG.renderHubsTab(ui, g);
    while (hubEl.firstChild) wrap.appendChild(hubEl.firstChild);
    const diagEl = UG.renderZonesTab(ui, g);
    while (diagEl.firstChild) wrap.appendChild(diagEl.firstChild);
    return wrap;
  };

  // 车站页提示：周边还有没有可圈的建设用地（用 B 类单元的最小框 9×9 判定）。
  // 让玩家明白「为什么这站商业等级上不去」，而不是只看到建成度数字。
  UG.stationLandHint = function (g, sid) {
    if (!g || !g.city || !g.net || !CM.Development || !CM.Development.parcel) return null;
    const st = g.net.stations[sid];
    if (!st) return null;
    const city = g.city, W = city.W, x = Math.floor(st.x), y = Math.floor(st.y);
    if (x < 5 || y < 5 || x >= W - 5 || y >= city.H - 5) return '本站靠近地图边缘，周边可用建设用地有限，商业等级提升空间较小。';
    const raw = CM.Development.parcel(city, [x - 4, y - 4, x + 4, y + 4]) || [];
    if (raw.length >= 9) return null;
    const units = UG.unitsOf(g);
    let near = 0;
    for (let i = 0; i < units.length; i++) if (units[i].kind === 'station' && units[i].station === sid) near += units[i].cellCount;
    if (near > 0) return '车站周边的单元已基本划完，商业等级只能靠现有单元提高容积率与建成度：到「城市发展 → 开发单元」调整。';
    return '车站周边约 1 km 内没有可圈的建设用地（水域/山地/公园、片区未开放或土地已占满），暂时无法靠新开发提升商业等级。';
  };

  // 土地资产（v5）：4 KPI + 地价榜单 + 私铁土地循环台账 + 可筛选交易/项目台账
  UG.UNIT_USE_NAME = { housing: '居住', jobs: '商业办公', mixed: '产城混合', industrial: '工业' };
  UG.renderMarketTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用土地资产账本。'));
      return wrap;
    }
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const since = ym - (s.lastUnitAuctYm == null ? ym : s.lastUnitAuctYm);
    const toAuct = Math.max(1, UG.AUCTION_PERIOD - since);
    const list = UG.unitsOf(g);
    const byId = new Map();
    for (let i = 0; i < list.length; i++) byId.set(list[i].id, list[i]);
    const listed = [];
    for (const id in s.unitState) {
      const st = s.unitState[id];
      if (st && st.status === 'listed' && byId.get(id)) listed.push({ u: byId.get(id), st: st });
    }
    const v5 = s.projects.filter(function (p) { return p.v5; });
    const legacyProjects = s.projects.length - v5.length;
    const legacyHold = s.todHoldings ? s.todHoldings.length : 0;

    // 1) 4 项核心 KPI + 地价图层快捷开关
    const landLayerOn = ui.R && ui.R.layer === 'land';
    wrap.appendChild(h('div', { class: 'ug-hero' },
      h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
        h('b', null, '土地与资产账本'),
        h('div', { class: 'row', style: { gap: '4px' } },
          h('span', { class: 'ug-tag' }, listed.length ? ('挂牌 ' + listed.length + ' 宗') : ('距竞价 ' + toAuct + ' 月')),
          h('button', {
            class: 'btn xs ' + (landLayerOn ? 'primary' : 'ghost'),
            onclick: function () {
              if (ui.setLayer) ui.setLayer(landLayerOn ? 'none' : 'land');
              ui.rerenderPage();
            }
          }, landLayerOn ? '关闭地价图层' : '地价图层'))),
      h('div', { class: 'pv-stat-grid' },
        h('div', { class: 'pv-stat' }, h('small', null, '土地基金'), h('b', { style: { color: '#0f7f5c' } }, U.fmtMoney(s.landFund || 0))),
        h('div', { class: 'pv-stat' }, h('small', null, '累计出让收入'), h('b', null, U.fmtMoney((s.stats && s.stats.landRevenue) || 0))),
        h('div', { class: 'pv-stat' }, h('small', null, '自持物业租金'), h('b', { style: { color: '#1d4ed8' } }, U.fmtMoney((s.stats && s.stats.todRentTotal) || 0))),
        h('div', { class: 'pv-stat' }, h('small', null, '私铁竞地投入'), h('b', { style: { color: '#b45309' } }, U.fmtMoney((s.stats && s.stats.privateBidTotal) || 0)))),
      h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
        '出让金 ' + Math.round(UG.LAND_SHARE * 100) + '% 归地铁公司，' + Math.round((1 - UG.LAND_SHARE) * 100) + '% 进土地基金；私铁可优先竞地并使用「以地补铁」额度。')));

    // 2) 高价值站域单元 Top 5（地价/评估价榜单）
    if (list.length) {
      const topUnits = list.slice().sort(function (a, b) { return UG.unitPrice(g, b) - UG.unitPrice(g, a); }).slice(0, 5);
      const topCard = h('div', { class: 'ug-card' });
      topCard.appendChild(h('div', { class: 'row between' }, h('b', null, '高地价核心单元 Top 5'), h('span', { class: 'ug-tag' }, '估价排序')));
      for (const u of topUnits) {
        const st = s.unitState[u.id];
        const statusTxt = !st || st.status === 'idle' ? '未实施' : (st.status === 'listed' ? '挂牌中' : (st.status === 'building' ? '在建' : (st.status === 'built' ? '收租中' : '停工')));
        topCard.appendChild(h('div', { class: 'ug-row' },
          h('div', null,
            h('b', { class: 'tiny' }, u.stationName + (u.privOrgName ? (' · ' + u.privOrgName) : '')),
            h('div', { class: 'tiny muted' }, u.cellCount + ' 格 · 容积率 ' + u.far + ' · ' + statusTxt)),
          h('div', { class: 'row', style: { gap: '4px' } },
            h('b', { class: 'tiny', style: { color: '#0f7f5c' } }, U.fmtMoney(UG.unitPrice(g, u))),
            h('button', { class: 'btn xs ghost', onclick: function () {
              ui.flyTo(u.x, u.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 18, 20));
            } }, '定位'))));
      }
      wrap.appendChild(topCard);
    }

    // 3) 私铁土地循环台账
    const orgs = (g.priv && Array.isArray(g.priv.orgs)) ? g.priv.orgs : [];
    if (orgs.length) {
      const privCard = h('div', { class: 'ug-card' });
      privCard.appendChild(h('div', { class: 'row between' },
        h('b', null, '私铁土地循环台账'),
        h('span', { class: 'ug-tag' }, orgs.length + ' 家公司')));
      for (const org of orgs.slice(0, 12)) {
        const fin = org.fin || {};
        const actCount = v5.filter(function (p) { return p.ownerType === 'private' && p.orgId === org.id; }).length;
        privCard.appendChild(h('div', { class: 'ug-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '3px' } },
          h('div', { class: 'row between' },
            h('b', { class: 'tiny' }, org.name || org.id),
            h('span', { class: 'ug-tag' }, '项目 ' + actCount + ' 个')),
          h('div', { class: 'tiny muted' },
            '现金 ' + U.fmtMoney(fin.cash || 0) +
            ' · 补铁额度 ' + U.fmtMoney(fin.rnpCredit || 0) +
            ' · 累计购地 ' + U.fmtMoney(fin.devSpent || 0) +
            ' · 物业反哺 ' + U.fmtMoney(fin.devRentTotal || 0))));
      }
      wrap.appendChild(privCard);
    }

    // 4) 交易与项目台账（支持筛选 + 竞拍前瞻 + 停工一键处置）
    const filter = ui._marketFilter || 'all';
    const ledger = h('div', { class: 'ug-card' });
    const fBtns = [
      ['all', '全部'],
      ['listed', '挂牌中'],
      ['building', '在建'],
      ['built', '收租'],
      ['stalled', '停工'],
    ].map(function (it) {
      return h('button', {
        class: 'btn xs ' + (filter === it[0] ? 'primary' : 'ghost'),
        onclick: function () { ui._marketFilter = it[0]; ui.rerenderPage(); }
      }, it[1]);
    });
    ledger.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
      h('b', null, '交易与项目台账'),
      h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } }, ...fBtns)));

    let shown = 0;
    if (filter === 'all' || filter === 'listed') {
      for (const it of listed) {
        shown++;
        const u = it.u, st = it.st;
        const ask = st.ask || UG.unitPrice(g, u);
        const pre = UG.previewUnitBidder ? UG.previewUnitBidder(g, u, ask) : null;
        const bidTxt = pre ? ('拟竞买：' + pre.orgName + '（出价 ' + U.fmtMoney(pre.bid) + '）') : '暂无私铁竞买，将走市场出让';
        ledger.appendChild(h('div', { class: 'ug-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '3px' } },
          h('div', { class: 'row between' },
            h('b', { class: 'tiny' }, '[挂牌] ' + u.stationName),
            h('div', { class: 'row', style: { gap: '4px' } },
              h('b', { class: 'tiny', style: { color: '#0f7f5c' } }, U.fmtMoney(ask)),
              h('button', { class: 'btn xs ghost', onclick: function () {
                ui.flyTo(u.x, u.y, Math.max((ui.R.cam && ui.R.cam.zoom) || 18, 20));
              } }, '定位'))),
          h('div', { class: 'tiny muted' },
            u.cellCount + ' 格 · ' + (UG.UNIT_USE_NAME[u.use] || u.use) + ' · 容积率 ' + u.far + (st.drops ? (' · 流拍 ' + st.drops + '/3') : '') + ' · ' + bidTxt)));
      }
    }
    const filteredProj = v5.slice().reverse().filter(function (p) {
      const st = p.unit ? s.unitState[p.unit] : null;
      const isStalled = !!(st && st.status === 'stalled');
      if (filter === 'listed') return false;
      if (filter === 'stalled') return isStalled;
      if (filter === 'building') return !isStalled && (p.monthsLeft || 0) > 0;
      if (filter === 'built') return !isStalled && (p.monthsLeft || 0) <= 0;
      return true;
    }).slice(0, 20);

    for (const p of filteredProj) {
      shown++;
      const st = p.unit ? s.unitState[p.unit] : null;
      const stalled = !!(st && st.status === 'stalled');
      const pct = Math.round(Math.min(1, p.built || 0) * 100);
      const owner = p.ownerType === 'state' ? '政府自持' : (p.ownerType === 'private' ? (p.orgName || '私铁') : '市场开发商');
      let right, sub, color = '';
      if (stalled) { right = '停工'; sub = (st.stallReason || '资金链断裂'); color = '#b91c1c'; }
      else if ((p.monthsLeft || 0) > 0) { right = pct + '%'; sub = '在建 · 剩 ' + p.monthsLeft + ' 月 · 成交 ' + U.fmtMoney(p.price || 0); }
      else { right = '+' + U.fmtMoney(p.lastRent || p.baseRentM || 0) + '/月'; sub = '收租中 · 累计 ' + U.fmtMoney(p.rentTotal || 0); color = '#0f7f5c'; }
      ledger.appendChild(h('div', { class: 'ug-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '4px' } },
        h('div', { class: 'row between' },
          h('b', { class: 'tiny' }, p.name + ' · ' + owner),
          h('span', { class: 'ug-tag', style: color ? { color: color } : null }, right)),
        h('div', { class: 'tiny muted' }, sub),
        h('div', { class: 'pv-bar' }, h('div', { style: { width: Math.max(6, pct) + '%', background: stalled ? '#b91c1c' : '#0f7f5c' } })),
        stalled && p.unit ? h('div', { class: 'row', style: { gap: '4px', marginTop: '2px' } },
          h('button', { class: 'btn xs primary', onclick: function () {
            const r = UG.rescueUnit(g, p.unit, 'gov');
            if (!r.ok) return ui.toast(r.why, 'bad');
            g.touch(); ui.markUnsaved(); ui.rerenderPage();
            ui.toast('已出资纾困「' + p.name + '」复工', 'good');
          } }, '政府注资复工'),
          h('button', { class: 'btn xs ghost', onclick: function () {
            const r = UG.rescueUnit(g, p.unit, 'reclaim');
            if (!r.ok) return ui.toast(r.why, 'bad');
            g.touch(); ui.markUnsaved(); ui.rerenderPage();
            ui.toast('已收回「' + p.name + '」地块', 'good');
          } }, '收回重整')) : null));
    }
    if (!shown) {
      ledger.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, '当前筛选条件下暂无记录，可前往「城市开发」划定片区并启动开发。'));
    }
    wrap.appendChild(ledger);

    // 4) 存量合同（旧版）：旧存档遗留的季度挂牌与开发/物业合同，仍按原规则结算
    if (s.auctions.length || legacyProjects || legacyHold) {
      wrap.appendChild(h('div', { class: 'ug-card' },
        h('b', null, '存量合同（旧版）'),
        h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
          '旧存档遗留：' + (s.auctions.length ? (s.auctions.length + ' 宗待落槌挂牌') : '') +
          (s.auctions.length && (legacyProjects || legacyHold) ? '、' : '') +
          (legacyProjects ? (legacyProjects + ' 个旧开发项目') : '') +
          (legacyProjects && legacyHold ? '、' : '') +
          (legacyHold ? (legacyHold + ' 份自持物业合同') : '') + '。仍按原规则结算，新挂牌不再走这里。')));
      if (s.auctions.length) UG.legacyAuctionCards(ui, g, s, wrap);
    }
    const hasLegacyDev = !!(g.development && g.development.active);
    const legacyProps = Array.isArray(g.propertyContracts) ? g.propertyContracts.length : 0;
    if (hasLegacyDev || legacyProps > 0) {
      wrap.appendChild(h('div', { class: 'note tiny' },
        '旧存档兼容：另有 ' + (hasLegacyDev ? '1 个旧版片区发展项目' : '') + (hasLegacyDev && legacyProps ? '与 ' : '') + (legacyProps ? (legacyProps + ' 份旧版站城物业合同') : '') + ' 仍在后台按月正常结算中。'));
    }
    return wrap;
  };

  // 兼容旧页面调用（重定向到新版渲染器）
  UG.renderLandTab = UG.renderAuctionTab;
})(window.CM);
