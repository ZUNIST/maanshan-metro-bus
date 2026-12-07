'use strict';
// 城市发展扩展（v4.11）：五年规划 & 轨交提前造城 + 政府土地收储 & 私铁沿线造城
// ---------------------------------------------------------------------------
// 核心定位：紧扣「轨道交通驱动城市发展」
//   1) 五年规划：4 大轨交导向战略（轨交造城 / 产城融合 / 枢纽兴城 / 老城提质）+ 最多 2 个重点片区；
//   2) 轨交先导提前造城：修通车站（快轨享更大辐射半径）至未开放新区，可提前 3~6 年激活片区开放；
//   3) 政府土地收储：车站周边低价收储 → 随客流/换乘升值 → 拍地回笼建设资金（12个月释放人口岗位）或转自持 TOD 持续收租；
//   4) 私铁沿线造城：私企动用自有资金在自有车站周边建住宅新城/枢纽百货/文旅奥莱，改善潮汐客流并赚取物业租金。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const UG = CM.UrbanGrowth = {};

  UG.PLAN_MONTHS = 60;
  UG.HOLD_MIN_MONTHS = 6;
  UG.MAX_HELD_PARCELS = 12;

  UG.STRATEGIES = [
    {
      id: 'tod_expand',
      name: '轨交造城 · 新区突破',
      tag: '提前开放',
      desc: '重点片区增长 ×1.85、容量 +15%，轨交先导提前开放窗口扩至 5 年（普通为 3 年）。',
    },
    {
      id: 'job_balance',
      name: '产城融合 · 缓解潮汐',
      tag: '职住平衡',
      desc: '自动识别重点片区短板（睡城补岗位 / 纯园区补人口），短板侧增长权重 ×2.2。',
    },
    {
      id: 'hub_upgrade',
      name: '枢纽兴城 · 副中心演化',
      tag: '枢纽增值',
      desc: '全城 2 线及以上换乘枢纽周边就业岗位增长 ×2.0，车站收储地价估值额外 +15%。',
    },
    {
      id: 'renewal',
      name: '老城提质 · 加密接驳',
      tag: '接驳提质',
      desc: '重点成熟片区容量 +12%，公交与有轨电车车站周边居住增长吸引 ×1.6。',
    },
  ];

  UG.PRIV_PROJECTS = {
    commuter_town: {
      id: 'commuter_town',
      name: '沿线住宅新城',
      tag: '拉升进城客流',
      costScale: 0.45,
      popTotal: 9500,
      jobsTotal: 1400,
      rentRateM: 0.0085,
      type: 'housing',
      desc: '24 个月持续导入沿线居住人口，稳定贡献社区物业租金。',
    },
    terminal_mall: {
      id: 'terminal_mall',
      name: '枢纽百货综合体',
      tag: '站商高收益',
      costScale: 0.72,
      popTotal: 1500,
      jobsTotal: 7500,
      rentRateM: 0.0115,
      type: 'jobs',
      desc: '适合换乘站与终点站，注入商业办公岗位并随客流放大站商收益。',
    },
    leisure_park: {
      id: 'leisure_park',
      name: '郊区文旅 / 奥莱',
      tag: '拉平潮汐',
      costScale: 0.55,
      popTotal: 2200,
      jobsTotal: 5200,
      rentRateM: 0.0098,
      type: 'mixed',
      desc: '适合外围末端站，创造反向出城吸引并带来稳定文旅物业分红。',
    },
  };

  UG.enabled = function (g) {
    return !!(g && !g.tutorial && !g.preview && g.city && g.econ);
  };

  UG.ensure = function (g) {
    if (!g) return null;
    if (!g.urbanGrowth || typeof g.urbanGrowth !== 'object') g.urbanGrowth = {};
    const s = g.urbanGrowth;
    if (s.nextId == null) s.nextId = 1;
    if (s.plan === undefined) s.plan = null;
    if (!Array.isArray(s.planHist)) s.planHist = [];
    if (!Array.isArray(s.landBank)) s.landBank = [];
    if (!Array.isArray(s.privDev)) s.privDev = [];
    if (s.earlyUnlocks == null) s.earlyUnlocks = 0;
    if (s.landProfitTotal == null) s.landProfitTotal = 0;
    if (s.todRentTotal == null) s.todRentTotal = 0;
    return s;
  };

  UG.serialize = function (g) {
    if (!g || !g.urbanGrowth) return undefined;
    try {
      return JSON.parse(JSON.stringify(g.urbanGrowth));
    } catch (e) {
      return undefined;
    }
  };

  UG.restore = function (g, data) {
    if (!g) return;
    if (!data || typeof data !== 'object') { g.urbanGrowth = null; return; }
    g.urbanGrowth = JSON.parse(JSON.stringify(data));
    const s = UG.ensure(g);
    const sts = g.net && g.net.stations ? g.net.stations : {};
    s.landBank = s.landBank.filter(function (p) {
      return p && (p.status === 'sold' || !!sts[p.stationId]);
    });
    s.privDev = s.privDev.filter(function (p) {
      return p && !!sts[p.stationId];
    });
  };

  // ---------------- 辅助：片区统计、站点客流、双城账户校验 ----------------
  const netKm = function (g) {
    return (CM.Milestones && CM.Milestones.netInfo) ? CM.Milestones.netInfo(g).km : 0;
  };

  // O(E) 汇总每个车站连接的非国铁线路列表，优先复用 g.compiled.stationLines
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

  const stationDailyFlow = function (g, stId) {
    const d = g && g.model && g.model.daily;
    if (!d || !d.ready || !g.compiled || !g.compiled.stations) return 0;
    const idx = g.compiled.stations.findIndex(function (s) { return s.id === stId; });
    if (idx < 0) return 0;
    const b = (d.stBoard && d.stBoard[idx]) || 0;
    const a = (d.stAlight && d.stAlight[idx]) || 0;
    return Math.max(0, b + a);
  };

  const cityAccountOf = function (g, x, y) {
    if (!g || !g.econ || !g.econ.cityAccounts || !CM.Guangfo) return null;
    return CM.Guangfo.cityAt(g.city, x, y);
  };

  const checkNegCash = function (g, cost, cid) {
    const E = g && g.econ;
    if (!E || (E.isFree && E.isFree())) return { ok: true };
    if (E.cityAccounts && CM.Guangfo) {
      CM.Guangfo.align(E);
      const A = E.cityAccounts;
      const targetId = cid || A.active;
      const cash = A.cash[targetId] || 0;
      const nm = (CM.Guangfo.names && CM.Guangfo.names[targetId]) || targetId;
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

  // 统计每个片区的人口、岗位、职住比与未开放片区触达距离
  UG.regionStats = function (g) {
    const city = g && g.city;
    if (!city || !city.regions) return [];
    const R = city.regions.length;
    const pop = new Float64Array(R), jobs = new Float64Array(R), cells = new Int32Array(R);
    for (let c = 0; c < city.N; c++) {
      const k = city.region[c];
      if (k < 0 || k >= R) continue;
      pop[k] += city.pop[c] || 0;
      jobs[k] += city.jobs[c] || 0;
      if (city.landFrac[c] >= 0.5) cells[k]++;
    }
    const sts = Object.values((g.net && g.net.stations) || {}).filter(function (s) {
      if (!s) return false;
      if (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(s)) return false;
      const lines = CM.Metro && CM.Metro.stationLines ? CM.Metro.stationLines(g.net, s.id) : [];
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
        if (ratio >= 1.9) balanceTag = '睡城（缺岗位）';
        else if (ratio <= 0.52) balanceTag = '园区（缺居住）';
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
        ratio: ratio,
        balanceTag: balanceTag,
        nearestSt: nearestSt,
        nearestDist: nearestDist,
        hitFast: hitFast,
      });
    }
    return out;
  };

  // ---------------- 方向一：五年规划 + 轨交先导提前造城 ----------------
  UG.startPlan = function (g, strategyId, focusIds) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用五年规划' };
    const s = UG.ensure(g);
    const strat = UG.STRATEGIES.find(function (x) { return x.id === strategyId; }) || UG.STRATEGIES[0];
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (s.plan && ym < s.plan.endYm) {
      return { ok: false, why: '当前五年规划尚余 ' + (s.plan.endYm - ym) + ' 个月，期满后再开启下一期' };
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
    if (g.logEvent) {
      const fnm = fIds.map(function (id) {
        const rg = g.city.regions.find(function (r) { return r && r.id === id; });
        return rg ? rg.name : id;
      }).join('、') || '全域统筹';
      g.logEvent({
        tag: '规划',
        title: '启动新一期五年规划：' + strat.name,
        desc: '重点片区：' + fnm + '（周期 5 年）。' + strat.desc,
      });
    }
    return { ok: true, plan: s.plan };
  };

  // 轨交先导提前造城：车站通车触达未开放片区 -> 提前 3~6 年激活开放（O(N) 一次遍历）
  UG.checkRailUnlock = function (g) {
    if (!UG.enabled(g) || !g.net || !g.net.stations || !g.city) return false;
    const s = UG.ensure(g);
    const city = g.city;
    const plan = s.plan;
    const focusSet = new Set((plan && plan.focusIds) || []);
    const y = g.clock.y, m = g.clock.m;
    const yr = y + (m - 1) / 12;
    const baseWin = (plan && plan.strategy === 'tod_expand') ? 5 : 3;

    // 1) 先筛选当前已进入提前开放时间窗的未开放片区；无候选时毫秒级直接返回
    const cand = new Set();
    for (let k = 0; k < city.regions.length; k++) {
      const rg = city.regions[k];
      if (city.regionOpen[k] || !rg || typeof rg.open !== 'number' || rg.foreign || rg.mapBackground || rg.empty || rg.passOnly) continue;
      if (rg.id === 'airport' && CM.DATA && CM.DATA.airport && CM.DATA.airport.closeYear < 9999 && yr < CM.DATA.airport.closeYear + 7 / 12) continue;
      const win = baseWin + (focusSet.has(rg.id) ? 1 : 0);
      if (y >= rg.open - win) cand.add(k);
    }
    if (!cand.size) return false;

    // 2) O(N) 一次性收集已接入非国铁线路的实体车站及最高线路速度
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
      const reach = (mx || 80) >= 100 ? 5.0 : 4.0;
      const r2 = reach * reach;
      const x0 = Math.max(0, Math.floor(st.x - reach)), x1 = Math.min(city.W - 1, Math.ceil(st.x + reach));
      const y0 = Math.max(0, Math.floor(st.y - reach)), y1 = Math.min(city.H - 1, Math.ceil(st.y + reach));
      for (let gy = y0; gy <= y1 && cand.size; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const c = gy * city.W + gx;
          const rk = city.region[c];
          if (!cand.has(rk) || city.landFrac[c] < 0.5) continue;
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
        const ahead = Math.max(1, rg.open - y);
        if (g.logEvent) g.logEvent({
          tag: '规划',
          title: '轨交先导造城：' + rg.name + ' 提前开放',
          desc: '依托「' + touchedBy.name + '」站轨道通达，' + rg.name + ' 较原计划（' + rg.open + ' 年）提前 ' + ahead + ' 年激活开发。',
        });
        if (g.emit) g.emit('toast', { kind: 'good', text: '轨交先导造城：「' + rg.name + '」提前 ' + ahead + ' 年开放' });
      }
    }
    return any;
  };

  // 生成供 city.growMonth 使用的五年规划权重与造城注入上下文
  UG.monthGrowthCtx = function (g) {
    if (!UG.enabled(g)) return null;
    const s = UG.ensure(g);
    const city = g.city, R = city.regions.length;
    const mulPop = new Float32Array(R), mulJobs = new Float32Array(R), capMul = new Float32Array(R);
    mulPop.fill(1); mulJobs.fill(1); capMul.fill(1);

    const plan = s.plan;
    let hubCells = null, feederCells = null;

    if (plan) {
      const focusSet = new Set(plan.focusIds || []);
      if (plan.strategy === 'tod_expand') {
        for (let k = 0; k < R; k++) {
          if (focusSet.has(city.regions[k].id)) { mulPop[k] = 1.85; mulJobs[k] = 1.85; capMul[k] = 1.15; }
        }
      } else if (plan.strategy === 'job_balance') {
        const stats = UG.regionStats(g);
        for (const st of stats) {
          if (!focusSet.size || focusSet.has(st.id)) {
            const boost = focusSet.has(st.id) ? 2.2 : 1.45;
            if (st.ratio >= 1.8) mulJobs[st.idx] = boost;
            else if (st.ratio <= 0.55) mulPop[st.idx] = boost;
          }
        }
      } else if (plan.strategy === 'hub_upgrade') {
        hubCells = new Set();
        const stLines = buildStationLineMap(g);
        for (const [sid, lids] of stLines) {
          if (lids.length < 2) continue;
          const st = g.net.stations[sid];
          if (!st) continue;
          const cx = Math.round(st.x), cy = Math.round(st.y);
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dy * dy > 5) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx >= 0 && ny >= 0 && nx < city.W && ny < city.H) hubCells.add(ny * city.W + nx);
          }
        }
        for (let k = 0; k < R; k++) {
          if (focusSet.has(city.regions[k].id)) mulJobs[k] = 1.55;
        }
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
        for (let k = 0; k < R; k++) {
          if (focusSet.has(city.regions[k].id)) capMul[k] = 1.12;
        }
      }
    }

    const injections = [];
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

    return {
      regionMulPop: mulPop,
      regionMulJobs: mulJobs,
      regionCapMul: capMul,
      hubCells: hubCells,
      feederCells: feederCells,
      injections: injections,
    };
  };

  // ---------------- 方向二 A：政府车站土地收储 / 拍地 / 自持 TOD ----------------
  UG.landValueAt = function (g, stId) {
    const st = g && g.net && g.net.stations && g.net.stations[stId];
    if (!st) return { value: 0, base: 0, mul: 1 };
    const city = g.city;
    const ci = (g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;
    let density = 0;
    const cx = Math.round(st.x), cy = Math.round(st.y);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (dx * dx + dy * dy > 10) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= city.W || ny >= city.H) continue;
      const c = ny * city.W + nx;
      density += (city.pop[c] || 0) + (city.jobs[c] || 0);
    }
    const lineN = stationLineCount(g, stId);
    const hubMul = lineN >= 3 ? 1.85 : (lineN === 2 ? 1.45 : 1.0);
    const maxSpd = stationMaxSpeed(g, stId);
    const sysMul = maxSpd >= 100 ? 1.38 : (maxSpd >= 55 ? 1.22 : (maxSpd >= 35 ? 1.10 : 1.0));
    const flow = stationDailyFlow(g, stId);
    const flowMul = 1 + Math.min(0.85, flow / 38000);
    const s = UG.ensure(g);
    const planMul = (s && s.plan && s.plan.strategy === 'hub_upgrade') ? 1.15 : 1.0;

    // 基准地块价格（随年代物价与城级规模，约 4,000 ~ 40,000 万元级）
    const base = Math.max(3500, Math.round((4500 + Math.min(28000, density * 0.14)) * ci));
    const value = Math.round(base * hubMul * sysMul * flowMul * planMul);
    return { value: value, base: base, hubMul: hubMul, sysMul: sysMul, flowMul: flowMul, flow: flow, lineN: lineN };
  };

  UG.acquireLand = function (g, stId) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用土地收储' };
    const st = g.net && g.net.stations && g.net.stations[stId];
    if (!st) return { ok: false, why: '车站不存在' };
    const c = g.city.cellAt(st.x, st.y);
    if (c < 0 || g.city.cellLocked(c)) return { ok: false, why: '车站所在片区尚未开放，不可收储' };
    const s = UG.ensure(g);
    const activeParcels = s.landBank.filter(function (p) { return p.status !== 'sold'; });
    if (activeParcels.length >= UG.MAX_HELD_PARCELS) {
      return { ok: false, why: '同时持有储备地块已达上限（' + UG.MAX_HELD_PARCELS + ' 宗），请先出让或转 TOD' };
    }
    if (activeParcels.some(function (p) { return p.stationId === stId; })) {
      return { ok: false, why: '「' + st.name + '」周边已收储地块' };
    }
    const val = UG.landValueAt(g, stId);
    const cost = Math.max(2000, Math.round(val.value * 0.72));
    const cid = cityAccountOf(g, st.x, st.y);
    const chk = checkNegCash(g, cost, cid);
    if (!chk.ok) return chk;
    if (g.econ && !g.econ.isFree()) {
      g.econ.payFromFunds('todCost', cost, '轨交沿线土地收储：' + st.name, g.clock, false, chk.cityId);
    }
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const item = {
      id: 'lb' + (s.nextId++),
      stationId: stId,
      stationName: st.name,
      x: st.x,
      y: st.y,
      cityId: chk.cityId,
      buyCost: cost,
      curValue: val.value,
      buyYm: ym,
      status: 'held',
      rentTotal: 0,
      lastRent: 0,
    };
    s.landBank.push(item);
    if (g.logEvent) g.logEvent({
      tag: '规划',
      title: '收储轨交站点用地：' + st.name,
      desc: '出资 ' + U.fmtMoney(cost) + ' 收储周边储备地块（当前市场估值 ' + U.fmtMoney(val.value) + '）。通车聚客升值后可拍地变现或转自持 TOD。',
    });
    return { ok: true, parcel: item };
  };

  UG.sellLand = function (g, parcelId) {
    if (!UG.enabled(g)) return { ok: false, why: '未启用土地收储' };
    const s = UG.ensure(g);
    const item = s.landBank.find(function (p) { return p.id === parcelId; });
    if (!item || item.status !== 'held') return { ok: false, why: '仅持有中的储备地块可以出让' };
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (ym - item.buyYm < UG.HOLD_MIN_MONTHS) {
      return { ok: false, why: '需持有满 ' + UG.HOLD_MIN_MONTHS + ' 个月整理土地后再出让（还需 ' + (UG.HOLD_MIN_MONTHS - (ym - item.buyYm)) + ' 月）' };
    }
    const cur = UG.landValueAt(g, item.stationId).value || item.curValue || item.buyCost;
    const netProceeds = Math.round(cur * 0.92);
    if (g.econ && !g.econ.isFree()) {
      g.econ.income('commerce', netProceeds, item.cityId);
      g.econ.log('commerce', netProceeds, 'gen', '拍地变现回笼资金：' + item.stationName, { y: g.clock.y, m: g.clock.m, d: g.clock.d });
    }
    item.status = 'sold';
    item.soldYm = ym;
    item.soldPrice = netProceeds;
    item.releaseMonths = 12;
    item.popPerM = 220;
    item.jobsPerM = 160;
    s.landProfitTotal = (s.landProfitTotal || 0) + (netProceeds - item.buyCost);
    if (g.logEvent) g.logEvent({
      tag: '规划',
      title: '拍地回笼建设资金：' + item.stationName,
      desc: '出让储备地块回笼 ' + U.fmtMoney(netProceeds) + '（净增值 ' + U.fmtMoney(netProceeds - item.buyCost) + '），未来 12 个月将逐步释放新增常住人口与商业岗位。',
    });
    return { ok: true, proceeds: netProceeds, profit: netProceeds - item.buyCost };
  };

  UG.convertLandToTod = function (g, parcelId) {
    if (!UG.enabled(g)) return { ok: false, why: '未启用土地收储' };
    const s = UG.ensure(g);
    const item = s.landBank.find(function (p) { return p.id === parcelId; });
    if (!item || item.status !== 'held') return { ok: false, why: '仅持有中的储备地块可转建自持 TOD' };
    const devCost = Math.max(1500, Math.round(item.buyCost * 0.45));
    const chk = checkNegCash(g, devCost, item.cityId);
    if (!chk.ok) return chk;
    if (g.econ && !g.econ.isFree()) {
      g.econ.payFromFunds('todCost', devCost, '自持 TOD 综合体开发：' + item.stationName, g.clock, false, item.cityId);
    }
    item.status = 'tod';
    item.devCost = devCost;
    item.todYm = typeof g.ym === 'function' ? g.ym() : 0;
    if (g.logEvent) g.logEvent({
      tag: '规划',
      title: '自持 TOD 综合体落成：' + item.stationName,
      desc: '追加开发 ' + U.fmtMoney(devCost) + '，以后每月按客流与地价向本市持续贡献商业租金收益。',
    });
    return { ok: true, devCost: devCost };
  };

  // ---------------- 方向二 B：私铁沿线造城（与私铁 3.0 深度联动） ----------------
  UG.privProjectCost = function (g, stId, kind) {
    const def = UG.PRIV_PROJECTS[kind] || UG.PRIV_PROJECTS.commuter_town;
    const val = UG.landValueAt(g, stId).value || 5000;
    return Math.max(2500, Math.round(val * def.costScale));
  };

  UG.startPrivProject = function (g, orgId, stId, kind) {
    if (!UG.enabled(g)) return { ok: false, why: '当前模式未启用沿线造城' };
    const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, orgId) : null;
    if (!org || org.kind !== 'private') return { ok: false, why: '未找到有效的私营交通公司' };
    if (org.fin && org.fin.distress) return { ok: false, why: org.name + ' 处于财务危机中，请先纾困' };
    const st = g.net && g.net.stations && g.net.stations[stId];
    if (!st) return { ok: false, why: '车站不存在' };
    const lines = CM.Metro && CM.Metro.stationLines ? CM.Metro.stationLines(g.net, stId) : [];
    const belongs = lines.some(function (lid) {
      const L = g.net.lines[lid];
      if (!L || L.rail) return false;
      const ow = L.owner != null ? L.owner : (CM.Companies ? CM.Companies.lineCo(L) : 0);
      return ow === org.id;
    });
    if (!belongs) return { ok: false, why: '「' + st.name + '」不在【' + org.name + '】所属线路上' };

    const def = UG.PRIV_PROJECTS[kind];
    if (!def) return { ok: false, why: '无效的沿线造城项目类型' };
    const s = UG.ensure(g);
    if (s.privDev.some(function (d) { return d.orgId === org.id && d.stationId === stId && d.kind === kind; })) {
      return { ok: false, why: '该站点已开发过「' + def.name + '」' };
    }
    const cost = UG.privProjectCost(g, stId, kind);
    const cash = (org.fin && org.fin.cash) || 0;
    if (cash < cost) {
      return { ok: false, why: org.name + ' 自有现金不足（需要 ' + U.fmtMoney(cost) + '，当前 ' + U.fmtMoney(cash) + '）' };
    }
    org.fin.cash = cash - cost;
    const item = {
      id: 'pd' + (s.nextId++),
      orgId: org.id,
      orgName: org.name,
      stationId: stId,
      stationName: st.name,
      x: st.x,
      y: st.y,
      kind: def.id,
      name: def.name,
      type: def.type,
      cost: cost,
      startYm: typeof g.ym === 'function' ? g.ym() : 0,
      monthsLeft: 24,
      popPerM: Math.round(def.popTotal / 24),
      jobsPerM: Math.round(def.jobsTotal / 24),
      baseRentM: Math.round(cost * def.rentRateM),
      rentTotal: 0,
    };
    s.privDev.push(item);
    if (CM.Private && CM.Private.note) {
      CM.Private.note(g, org, item.startYm, '在「' + st.name + '」投资 ' + U.fmtMoney(cost) + ' 建设' + def.name + '（拉动双向客流）。');
    }
    if (g.logEvent) g.logEvent({
      tag: '建设',
      title: org.name + ' · 沿线造城开工（' + def.name + '）',
      desc: org.name + ' 动用自有资金 ' + U.fmtMoney(cost) + ' 在「' + st.name + '」开发' + def.name + '（不扣本市财政），未来 24 个月持续导入客流并创收。',
    });
    return { ok: true, project: item };
  };

  UG.privPropertyIncome = function (g, orgId) {
    if (!g || !g.urbanGrowth || !Array.isArray(g.urbanGrowth.privDev)) return 0;
    let sum = 0;
    const cyc = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;
    for (const d of g.urbanGrowth.privDev) {
      if (d.orgId !== orgId) continue;
      const mat = 0.45 + 0.55 * (1 - Math.max(0, d.monthsLeft || 0) / 24);
      const flow = stationDailyFlow(g, d.stationId);
      const flowMul = 0.75 + Math.min(0.95, flow / 22000);
      const inc = Math.round((d.baseRentM || 0) * mat * flowMul * cyc);
      d.lastRent = inc;
      d.rentTotal = (d.rentTotal || 0) + inc;
      sum += inc;
    }
    return sum;
  };

  // ---------------- 月度推进：更新地价、TOD 收租、五年规划到期考核 ----------------
  UG.monthly = function (g) {
    if (!UG.enabled(g)) return;
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const cyc = (g.macro && CM.Macro && CM.Macro.factors) ? (CM.Macro.factors(g).com || 1) : 1;

    for (const p of s.landBank) {
      if (p.status === 'held') {
        p.curValue = UG.landValueAt(g, p.stationId).value || p.curValue;
      } else if (p.status === 'tod') {
        p.curValue = UG.landValueAt(g, p.stationId).value || p.curValue;
        const flow = stationDailyFlow(g, p.stationId);
        const flowMul = 0.75 + Math.min(1.0, flow / 26000);
        const totalIn = (p.buyCost || 0) + (p.devCost || 0);
        const rent = Math.max(20, Math.round(totalIn * 0.0085 * flowMul * cyc));
        p.lastRent = rent;
        p.rentTotal = (p.rentTotal || 0) + rent;
        s.todRentTotal = (s.todRentTotal || 0) + rent;
        if (g.econ && !g.econ.isFree()) {
          g.econ.income('commerce', rent, p.cityId);
          g.econ.log('commerce', rent, 'gen', '自持 TOD 物业租金：' + p.stationName, { y: g.clock.y, m: g.clock.m, d: 1 });
        }
      } else if (p.status === 'sold' && (p.releaseMonths || 0) > 0) {
        p.releaseMonths--;
      }
    }

    for (const d of s.privDev) {
      if ((d.monthsLeft || 0) > 0) d.monthsLeft--;
    }

    if (s.plan && ym >= s.plan.endYm) {
      const pl = s.plan;
      const tot = g.city.totals();
      const dPop = Math.round(tot.pop - pl.basePop);
      const dJobs = Math.round(tot.jobs - pl.baseJobs);
      const dKm = Math.round((netKm(g) - pl.baseKm) * 10) / 10;
      const grantBase = (g.econ && g.econ.grantFor) ? g.econ.grantFor(g.clock.y, g.clock.m) : 5000;
      const reward = (dKm >= 3 || dPop > 50000) ? Math.max(3000, Math.round(grantBase * 1.5)) : 0;
      if (reward > 0 && g.econ && !g.econ.isFree()) {
        g.econ.income('reward', reward);
        g.econ.log('reward', reward, 'gen', '五年规划达标考核奖励：' + pl.name, { y: g.clock.y, m: g.clock.m, d: 1 });
      }
      s.planHist.unshift({
        name: pl.name,
        startYear: pl.startYear,
        endYear: g.clock.y,
        dPop: dPop,
        dJobs: dJobs,
        dKm: dKm,
        reward: reward,
      });
      if (s.planHist.length > 8) s.planHist.pop();
      s.plan = null;
      if (g.logEvent) g.logEvent({
        tag: '规划',
        title: '五年规划期满结项：' + pl.name,
        desc: '5 年线网新增 ' + dKm + ' km，人口变化 ' + U.fmtPeople(dPop) + '，岗位变化 ' + U.fmtPeople(dJobs) + (reward > 0 ? ('，获专项绩效奖励 ' + U.fmtMoney(reward)) : '') + '。可立即开启下一期规划。',
      });
    }
  };

  // ---------------- UI 渲染：五年规划页签 & 土地收储/私铁造城页签 ----------------
  UG.renderPlanTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用五年规划。'));
      return wrap;
    }
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const stats = UG.regionStats(g);
    const openRegs = stats.filter(function (r) { return r.open; });
    const lockedRegs = stats.filter(function (r) { return !r.open && r.openYear != null; })
      .sort(function (a, b) { return a.openYear - b.openYear; });

    // 1) 当前五年规划仪表盘或发起区
    const hero = h('div', { class: 'ug-hero' });
    if (s.plan) {
      const rem = Math.max(0, s.plan.endYm - ym);
      const pct = Math.min(100, Math.round(((UG.PLAN_MONTHS - rem) / UG.PLAN_MONTHS) * 100));
      const fnm = (s.plan.focusIds || []).map(function (id) {
        const r = g.city.regions.find(function (x) { return x && x.id === id; });
        return r ? r.name : id;
      }).join('、') || '全域统筹';
      hero.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
        h('b', null, '当前五年规划：' + s.plan.name),
        h('span', { class: 'ug-tag good' }, '进行中 · 剩 ' + rem + ' 月')));
      hero.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '重点片区：' + fnm + ' · 轨交先导提前开放已激活 ' + (s.earlyUnlocks || 0) + ' 个片区'));
      const bar = h('div', { class: 'pv-bar' }, h('div', { style: { width: pct + '%', background: '#2563eb' } }));
      hero.appendChild(bar);
    } else {
      const selStrat = s._uiStrat || 'tod_expand';
      const selFocus = Array.isArray(s._uiFocus) ? s._uiFocus : [];
      hero.appendChild(h('div', { class: 'row between' },
        h('b', null, '制定新一期五年规划（60 个月）'),
        h('span', { class: 'ug-tag' }, '未启动')));
      hero.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '选择轨交发展主战略，并可点选最多 2 个重点片区倾斜生长权重与提前开放窗口：'));

      const grid = h('div', { class: 'ug-strat-grid' });
      for (const st of UG.STRATEGIES) {
        const on = selStrat === st.id;
        grid.appendChild(h('button', {
          class: 'ug-strat-btn' + (on ? ' on' : ''),
          onclick: function () { s._uiStrat = st.id; ui.rerenderPage(); },
        },
        h('div', { class: 'row between' }, h('b', null, st.name), h('span', { class: 'ug-tag' }, st.tag)),
        h('div', { class: 'tiny muted', style: { marginTop: '3px', textAlign: 'left' } }, st.desc)));
      }
      hero.appendChild(grid);

      const focusPool = stats.slice().sort(function (a, b) { return (b.pop + b.jobs) - (a.pop + a.jobs); }).slice(0, 14);
      const chips = h('div', { class: 'row', style: { gap: '5px', flexWrap: 'wrap', marginTop: '8px' } });
      for (const rg of focusPool) {
        const picked = selFocus.indexOf(rg.id) >= 0;
        chips.appendChild(h('button', {
          class: 'btn xs' + (picked ? ' primary' : ' ghost'),
          onclick: function () {
            const arr = (s._uiFocus || []).slice();
            const idx = arr.indexOf(rg.id);
            if (idx >= 0) arr.splice(idx, 1);
            else if (arr.length < 2) arr.push(rg.id);
            else { arr.shift(); arr.push(rg.id); }
            s._uiFocus = arr;
            ui.rerenderPage();
          },
        }, rg.name + (rg.open ? '' : '（' + rg.openYear + '）')));
      }
      hero.appendChild(chips);
      hero.appendChild(h('div', { class: 'row between', style: { marginTop: '10px' } },
        h('span', { class: 'tiny muted' }, '已选重点片区：' + (selFocus.length ? selFocus.length + ' / 2' : '0（可选）')),
        h('button', { class: 'btn sm primary', onclick: function () {
          const r = UG.startPlan(g, selStrat, selFocus);
          if (!r.ok) return ui.toast(r.why, 'bad');
          g.touch(); ui.markUnsaved(); ui.rerenderPage();
          ui.toast('已启动五年规划：' + r.plan.name, 'good');
        } }, '拍板启动五年规划')));
    }
    wrap.appendChild(hero);

    // 2) 轨交先导提前造城（待开放新区清单）
    if (lockedRegs.length) {
      const card = h('div', { class: 'ug-card' });
      card.appendChild(h('div', { class: 'row between' },
        h('b', null, '轨交先导提前造城（待开放片区）'),
        h('span', { class: 'ug-tag' }, '已提前开放 ' + (s.earlyUnlocks || 0) + ' 个')));
      card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '3px' } },
        '将地铁/快轨站修到片区边缘 4~5 格内即可触发提前开放（比纯等年份早 3~6 年）。'));
      for (const rg of lockedRegs.slice(0, 8)) {
        const distTxt = rg.nearestSt ? ('距「' + rg.nearestSt.name + '」' + (rg.nearestDist * 0.25).toFixed(1) + ' km') : '暂无邻近车站';
        card.appendChild(h('div', { class: 'ug-row' },
          h('div', null, h('b', { class: 'tiny' }, rg.name), h('div', { class: 'tiny muted' }, '原定 ' + rg.openYear + ' 年开放 · ' + distTxt)),
          h('span', { class: 'ug-tag ' + (rg.nearestSt && rg.nearestDist <= (rg.hitFast ? 5 : 4) ? 'good' : '') },
            rg.nearestSt && rg.nearestDist <= (rg.hitFast ? 5 : 4) ? '已触达待窗口' : '待接通轨交')));
      }
      wrap.appendChild(card);
    }

    // 3) 职住失衡诊断榜单
    const skew = openRegs.filter(function (r) { return r.balanceTag !== '职住均衡'; })
      .sort(function (a, b) { return (b.pop + b.jobs) - (a.pop + a.jobs); }).slice(0, 6);
    if (skew.length) {
      const card = h('div', { class: 'ug-card' });
      card.appendChild(h('b', null, '职住失衡诊断（适合「产城融合」规划）'));
      for (const rg of skew) {
        card.appendChild(h('div', { class: 'ug-row' },
          h('span', { class: 'tiny' }, rg.name),
          h('span', { class: 'tiny muted' }, '人 ' + U.fmtPeople(rg.pop) + ' · 岗 ' + U.fmtPeople(rg.jobs)),
          h('span', { class: 'ug-tag warn' }, rg.balanceTag)));
      }
      wrap.appendChild(card);
    }

    return wrap;
  };

  UG.renderLandTab = function (ui, g) {
    const h = U.h;
    const wrap = h('div', { class: 'ug-wrap' });
    if (!UG.enabled(g)) {
      wrap.appendChild(h('div', { class: 'note' }, '当前模式未启用土地收储与造城。'));
      return wrap;
    }
    const s = UG.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const sts = Object.values((g.net && g.net.stations) || {}).filter(function (st) {
      if (!st) return false;
      if (CM.Metro && CM.Metro.isVirt && CM.Metro.isVirt(st)) return false;
      const lines = CM.Metro && CM.Metro.stationLines ? CM.Metro.stationLines(g.net, st.id) : [];
      return lines.some(function (lid) { return g.net.lines[lid] && !g.net.lines[lid].rail; });
    });

    // 1) 总览
    const heldN = s.landBank.filter(function (p) { return p.status === 'held'; }).length;
    const todN = s.landBank.filter(function (p) { return p.status === 'tod'; }).length;
    const hero = h('div', { class: 'ug-hero' },
      h('div', { class: 'row between' }, h('b', null, '轨交沿线土地收储 & 私铁造城'), h('span', { class: 'ug-tag' }, '持有 ' + (heldN + todN) + ' / ' + UG.MAX_HELD_PARCELS)),
      h('div', { class: 'pv-stat-grid' },
        h('div', { class: 'pv-stat' }, h('small', null, '累计拍地净收益'), h('b', { style: { color: '#0f7f5c' } }, U.fmtMoney(s.landProfitTotal || 0))),
        h('div', { class: 'pv-stat' }, h('small', null, '自持 TOD 累计收租'), h('b', { style: { color: '#1d4ed8' } }, U.fmtMoney(s.todRentTotal || 0)))));
    wrap.appendChild(hero);

    // 2) 政府收储选站与已有地块管理
    const gCard = h('div', { class: 'ug-card' });
    gCard.appendChild(h('b', null, '政府车站土地收储（严禁负财政）'));
    const openPubSts = sts.filter(function (st) {
      const c = g.city.cellAt(st.x, st.y);
      return c >= 0 && !g.city.cellLocked(c);
    }).slice(0, 40);
    if (openPubSts.length) {
      const selStId = s._uiLandSt && g.net.stations[s._uiLandSt] ? s._uiLandSt : openPubSts[0].id;
      const selEl = h('select', {
        style: { flex: 1, minWidth: '140px' },
        onchange: function (e) { s._uiLandSt = e.target.value; ui.rerenderPage(); },
      }, ...openPubSts.map(function (st) {
        return h('option', { value: st.id, selected: st.id === selStId ? 'selected' : null }, st.name);
      }));
      const val = UG.landValueAt(g, selStId);
      const buyCost = Math.max(2000, Math.round(val.value * 0.72));
      gCard.appendChild(h('div', { class: 'row', style: { gap: '6px', marginTop: '6px' } },
        selEl,
        h('button', { class: 'btn sm primary', onclick: function () {
          const r = UG.acquireLand(g, selEl.value);
          if (!r.ok) return ui.toast(r.why, 'bad');
          g.touch(); ui.markUnsaved(); ui.rerenderPage();
          ui.toast('已收储「' + r.parcel.stationName + '」周边用地', 'good');
        } }, '收储 · ' + U.fmtMoney(buyCost))));
      gCard.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '当前估值 ' + U.fmtMoney(val.value) + '（' + val.lineN + '线 · 日客流 ' + Math.round(val.flow) + '）'));
    } else {
      gCard.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '请先开通至少一座位于已开放片区的车站。'));
    }

    for (const p of s.landBank.filter(function (x) { return x.status !== 'sold'; })) {
      const curV = UG.landValueAt(g, p.stationId).value || p.curValue || p.buyCost;
      const sellNet = Math.round(curV * 0.92);
      const devCost = Math.max(1500, Math.round(p.buyCost * 0.45));
      const canSell = p.status === 'held' && ym - p.buyYm >= UG.HOLD_MIN_MONTHS;
      const row = h('div', { class: 'ug-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '4px' } },
        h('div', { class: 'row between' },
          h('b', { class: 'tiny' }, p.stationName),
          h('span', { class: 'ug-tag ' + (p.status === 'tod' ? 'good' : '') }, p.status === 'tod' ? ('自持 TOD · ' + U.fmtMoney(p.lastRent || 0) + '/月') : ('估值 ' + U.fmtMoney(curV)))),
        h('div', { class: 'tiny muted' }, '拿地成本 ' + U.fmtMoney(p.buyCost) + (p.status === 'tod' ? (' · 累计收租 ' + U.fmtMoney(p.rentTotal || 0)) : (' · 拟拍净收 ' + U.fmtMoney(sellNet)))),
        p.status === 'held' ? h('div', { class: 'row', style: { gap: '6px' } },
          h('button', { class: 'btn xs' + (canSell ? ' primary' : ''), disabled: canSell ? null : 'disabled', onclick: function () {
            const r = UG.sellLand(g, p.id);
            if (!r.ok) return ui.toast(r.why, 'bad');
            g.touch(); ui.markUnsaved(); ui.rerenderPage();
            ui.toast('拍地回笼 ' + U.fmtMoney(r.proceeds), 'good');
          } }, canSell ? ('拍地变现 +' + U.fmtMoney(sellNet)) : ('整理中(' + (UG.HOLD_MIN_MONTHS - (ym - p.buyYm)) + '月)')),
          h('button', { class: 'btn xs', onclick: function () {
            const r = UG.convertLandToTod(g, p.id);
            if (!r.ok) return ui.toast(r.why, 'bad');
            g.touch(); ui.markUnsaved(); ui.rerenderPage();
            ui.toast('已转自持 TOD 综合体', 'good');
          } }, '转自持 TOD · ' + U.fmtMoney(devCost))) : null);
      gCard.appendChild(row);
    }
    wrap.appendChild(gCard);

    // 3) 私铁沿线造城（与私铁 3.0 联动）
    const orgs = (CM.Private && CM.Private.orgs) ? CM.Private.orgs(g) : [];
    if (orgs.length) {
      const pCard = h('div', { class: 'ug-card' });
      pCard.appendChild(h('b', null, '私铁沿线造城（日本私铁模式 · 不扣本市资金）'));
      const selOrgId = s._uiPrivOrg != null && orgs.some(function (o) { return o.id === s._uiPrivOrg; }) ? s._uiPrivOrg : orgs[0].id;
      const orgObj = orgs.find(function (o) { return o.id === selOrgId; }) || orgs[0];
      const orgSts = sts.filter(function (st) {
        const lines = CM.Metro && CM.Metro.stationLines ? CM.Metro.stationLines(g.net, st.id) : [];
        return lines.some(function (lid) {
          const L = g.net.lines[lid];
          const ow = L && !L.rail ? (L.owner != null ? L.owner : (CM.Companies ? CM.Companies.lineCo(L) : 0)) : 0;
          return ow === orgObj.id;
        });
      });
      pCard.appendChild(h('div', { class: 'row', style: { gap: '6px', marginTop: '6px' } },
        h('select', {
          onchange: function (e) { s._uiPrivOrg = +e.target.value; ui.rerenderPage(); },
        }, ...orgs.map(function (o) {
          return h('option', { value: String(o.id), selected: o.id === orgObj.id ? 'selected' : null }, o.name + '（' + U.fmtMoney((o.fin && o.fin.cash) || 0) + '）');
        })),
        orgSts.length ? h('select', {
          style: { flex: 1 },
          onchange: function (e) { s._uiPrivSt = e.target.value; ui.rerenderPage(); },
        }, ...orgSts.map(function (st) {
          const curSt = (s._uiPrivSt && orgSts.some(function (x) { return x.id === s._uiPrivSt; })) ? s._uiPrivSt : orgSts[0].id;
          return h('option', { value: st.id, selected: st.id === curSt ? 'selected' : null }, st.name);
        })) : h('span', { class: 'tiny muted' }, '该公司暂无运营车站')));

      if (orgSts.length) {
        const stPick = (s._uiPrivSt && orgSts.some(function (x) { return x.id === s._uiPrivSt; })) ? s._uiPrivSt : orgSts[0].id;
        const btns = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '6px' } });
        for (const k of ['commuter_town', 'terminal_mall', 'leisure_park']) {
          const def = UG.PRIV_PROJECTS[k];
          const cost = UG.privProjectCost(g, stPick, k);
          btns.appendChild(h('button', {
            class: 'btn xs',
            title: def.desc,
            onclick: function () {
              const r = UG.startPrivProject(g, orgObj.id, stPick, k);
              if (!r.ok) return ui.toast(r.why, 'bad');
              g.touch(); ui.markUnsaved(); ui.rerenderPage();
              ui.toast(orgObj.name + ' 已开工「' + def.name + '」', 'good');
            },
          }, def.name + ' · ' + U.fmtMoney(cost)));
        }
        pCard.appendChild(btns);
      }

      for (const d of s.privDev) {
        pCard.appendChild(h('div', { class: 'ug-row' },
          h('div', null, h('b', { class: 'tiny' }, d.orgName + ' · ' + d.stationName + '（' + d.name + '）'),
            h('div', { class: 'tiny muted' }, (d.monthsLeft > 0 ? ('导入中剩 ' + d.monthsLeft + ' 月') : '已成熟运营') + ' · 累计物业 ' + U.fmtMoney(d.rentTotal || 0))),
          h('span', { class: 'ug-tag good' }, '+' + U.fmtMoney(d.lastRent || d.baseRentM || 0) + '/月')));
      }
      wrap.appendChild(pCard);
    }

    return wrap;
  };
})(window.CM);
