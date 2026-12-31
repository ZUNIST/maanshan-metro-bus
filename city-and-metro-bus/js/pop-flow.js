'use strict';
// 人口流动与迁移引擎 2.0（PopFlow 2.0，全局自适应启用）：
//   1. 有 D.popFlowNodes 的精细图（宁马滁等）优先使用手工节点表；其余所有非教程地图自动按 city.regions 聚类生成节点。
//   2. 动态城市键（支持单城 'main' 与任意多城地图，不再硬编码 nj/ms/cz）。
//   3. 五因子迁移模型：职住引力 + 轨交减时 + 公服水平（Policy: service） - 地价挤出（Policy: land） - 票价负担（Policy: fare）。
//   4. 输出每个节点的 factors（-100~+100）供图层图例与「人口与大势」卡片展示；严格总量守恒（sum(deltaPop) == 0），单月限幅 ±0.6%。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const MAX_HIST = 36;
  const MAX_LINKS = 24;
  const MAX_AUTO_NODES = 28;
  const FLOW_CAP_FRAC = 0.006; // 单节点单月最大净迁移比例 0.6%
  const JOB_FOLLOW = 0.25;     // 人口迁入带动的配套服务业岗位系数

  const active = function (g) {
    if (!g || g.tutorial || g.preview || !g.city) return false;
    const D = CM.DATA;
    if (D && Array.isArray(D.popFlowNodes) && D.popFlowNodes.length >= 2) return true;
    return !!(Array.isArray(g.city.regions) && g.city.regions.length >= 2);
  };

  function resolveDefs(g) {
    const D = CM.DATA;
    if (D && Array.isArray(D.popFlowNodes) && D.popFlowNodes.length >= 2) return D.popFlowNodes;
    const city = g && g.city;
    if (!city || !Array.isArray(city.regions) || !city.regions.length) return [];
    const cacheKey = (city.uid || 0) + '|' + city.regions.length + '|' + (city.geoVer || 0);
    if (city._pfAutoDefs && city._pfAutoDefs.key === cacheKey) return city._pfAutoDefs.defs;

    const multi = !!(g.econ && g.econ.cityAccounts && CM.Guangfo && CM.Guangfo.ids && CM.Guangfo.ids.length >= 2);
    const regions = city.regions;
    const rPop = new Float64Array(regions.length);
    const rJobs = new Float64Array(regions.length);
    if (city.region && city.pop && city.jobs && city.region.length === city.N) {
      const step = city.N > 250000 ? 3 : (city.N > 100000 ? 2 : 1);
      for (let c = 0; c < city.N; c += step) {
        const rk = city.region[c];
        if (rk >= 0 && rk < regions.length) {
          rPop[rk] += (city.pop[c] || 0) * step;
          rJobs[rk] += (city.jobs[c] || 0) * step;
        }
      }
    }

    const cands = [];
    for (let rk = 0; rk < regions.length; rk++) {
      const rg = regions[rk];
      if (!rg || rg.empty || rg.id === 'outer') continue;
      const cx = rg.cx != null ? rg.cx : (rg.x != null ? rg.x : city.W / 2);
      const cy = rg.cy != null ? rg.cy : (rg.y != null ? rg.y : city.H / 2);
      if (!isFinite(cx) || !isFinite(cy)) continue;
      const pop = rPop[rk] || rg.pop || 0;
      const jobs = rJobs[rk] || rg.jobs || 0;
      const score = pop + jobs * 1.4;
      cands.push({ rk, rg, cx, cy, pop, jobs, score });
    }
    cands.sort((a, b) => b.score - a.score);
    const pick = cands.slice(0, MAX_AUTO_NODES);
    const maxJobs = pick.length ? Math.max(1, ...pick.map(x => x.jobs)) : 1;
    const defs = pick.map((it, idx) => {
      const cid = multi && CM.Guangfo && CM.Guangfo.cityAt
        ? (it.rg.account || CM.Guangfo.cityAt(city, it.cx, it.cy) || CM.Guangfo.ids[0])
        : 'main';
      const jr = it.pop > 0 ? it.jobs / it.pop : 0.5;
      const kind = (idx === 0 || it.jobs >= maxJobs * 0.65) ? 'core'
        : (it.jobs >= maxJobs * 0.30 ? 'subcenter' : (jr < 0.42 ? 'satellite' : 'county'));
      return {
        id: 'auto_' + (it.rg.id != null ? it.rg.id : it.rk),
        name: it.rg.name || ('片区' + (it.rk + 1)),
        city: cid,
        district: (D && D.districtOf && (D.districtOf[it.rg.id] || D.districtOf[it.rg.name])) || it.rg.name || '',
        kind,
        x: it.cx,
        y: it.cy,
        radiusKm: kind === 'core' ? 6.5 : 5.0,
        _autoRk: it.rk,
        _auto: true,
      };
    });
    city._pfAutoDefs = { key: cacheKey, defs };
    return defs;
  }

  function cityKeysOf(defs) {
    const set = new Set();
    for (const d of defs) if (d && d.city) set.add(d.city);
    return Array.from(set);
  }

  function emptyMatrix(keys) {
    const m = {};
    for (const a of keys) {
      m[a] = {};
      for (const b of keys) m[a][b] = 0;
    }
    return m;
  }

  function cityLabelOf(g, cid) {
    if (cid === 'main') return (CM.DATA && CM.DATA.city) || '本城';
    if (CM.Guangfo && CM.Guangfo.names && CM.Guangfo.names[cid]) return CM.Guangfo.names[cid];
    return cid;
  }

  // 构建（或复用）格子到节点的映射缓存，挂在 city 上不进存档
  function ensureIndex(g) {
    const city = g.city, D = CM.DATA || {}, defs = resolveDefs(g);
    if (!defs || defs.length < 2) return null;
    const isAuto = !!defs[0]._auto;
    const key = (city.uid || 0) + '|' + defs.length + '|' + (city.geoVer || 0) + '|' + (isAuto ? 'a' : 'm');
    if (city._pfIdx && city._pfIdx.key === key) return city._pfIdx;

    const W = city.W, H = city.H, N = city.N, K = defs.length;
    const cellM = CFG.CELL_M || 250;
    const kmToCell = 1000 / cellM;
    const dOf = D.districtOf || {};
    const LU = CM.LU || {};

    const cellNode = new Int16Array(N).fill(-1);
    const nodeCells = Array.from({ length: K }, () => []);
    const nodeRegs = Array.from({ length: K }, () => new Set());
    const regNodeCnt = Array.from({ length: city.regions.length }, () => new Map());

    if (isAuto) {
      const rkToK = new Int16Array(city.regions.length).fill(-1);
      for (let k = 0; k < K; k++) if (defs[k]._autoRk != null) rkToK[defs[k]._autoRk] = k;
      for (let c = 0; c < N; c++) {
        const L = city.lu[c];
        if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT) continue;
        const rk = city.region[c];
        if (rk < 0 || rk >= city.regions.length) continue;
        let best = rkToK[rk];
        if (best < 0) {
          const rg = city.regions[rk];
          if (!rg || rg.empty || rg.id === 'outer') continue;
          const x = (c % W) + 0.5, y = ((c / W) | 0) + 0.5;
          let d2Min = Infinity;
          for (let k = 0; k < K; k++) {
            const dx = x - defs[k].x, dy = y - defs[k].y, d2 = dx * dx + dy * dy;
            if (d2 < d2Min) { d2Min = d2; best = k; }
          }
        }
        if (best < 0) continue;
        cellNode[c] = best;
        nodeCells[best].push(c);
        nodeRegs[best].add(rk);
        const rm = regNodeCnt[rk];
        rm.set(best, (rm.get(best) || 0) + 1);
      }
    } else {
      // 建立 district -> 主节点索引（优先 core/subcenter/county，避免卫星城吞并全区）
      const distMain = new Map();
      const distPriority = { core: 4, subcenter: 3, county: 2, satellite: 1 };
      for (let k = 0; k < K; k++) {
        const nd = defs[k], d = nd.district || '';
        if (!d) continue;
        const cur = distMain.get(d);
        const pr = distPriority[nd.kind] || 1;
        const curPr = cur != null ? (distPriority[defs[cur].kind] || 1) : -1;
        if (pr > curPr || (pr === curPr && (nd.basePop2027 || 0) > (defs[cur].basePop2027 || 0))) {
          distMain.set(d, k);
        }
      }
      const regToMain = new Int16Array(city.regions.length).fill(-1);
      for (let rk = 0; rk < city.regions.length; rk++) {
        const rg = city.regions[rk];
        if (!rg || rg.empty) continue;
        const dn = dOf[rg.id] || dOf[rg.name] || '';
        if (dn && distMain.has(dn)) regToMain[rk] = distMain.get(dn);
      }
      const mainSet = new Set(distMain.values());
      const satOrder = [];
      for (let k = 0; k < K; k++) if (!mainSet.has(k)) satOrder.push(k);
      satOrder.sort((a, b) => (defs[a].radiusKm || 5) - (defs[b].radiusKm || 5));
      const satR2 = satOrder.map(k => Math.pow((defs[k].radiusKm || 4.5) * kmToCell, 2));

      for (let c = 0; c < N; c++) {
        const L = city.lu[c];
        if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT) continue;
        const rk = city.region[c];
        const rg = city.regions[rk];
        if (!rg || rg.empty) continue;
        const x = (c % W) + 0.5, y = ((c / W) | 0) + 0.5;
        const dName = dOf[rg.id] || dOf[rg.name] || '';

        let best = -1;
        for (let s = 0; s < satOrder.length; s++) {
          const k = satOrder[s], nd = defs[k];
          if (!nd.crossDistrict && nd.district && dName && nd.district !== dName) continue;
          const dx = x - nd.x, dy = y - nd.y;
          if (dx * dx + dy * dy <= satR2[s]) { best = k; break; }
        }
        if (best < 0) best = regToMain[rk];
        if (best < 0) continue;
        cellNode[c] = best;
        nodeCells[best].push(c);
        nodeRegs[best].add(rk);
        const rm = regNodeCnt[rk];
        rm.set(best, (rm.get(best) || 0) + 1);
      }
    }

    const regMainNode = new Int16Array(city.regions.length).fill(-1);
    for (let rk = 0; rk < city.regions.length; rk++) {
      let bk = -1, bv = -1;
      regNodeCnt[rk].forEach((v, k) => { if (v > bv) { bv = v; bk = k; } });
      regMainNode[rk] = bk;
    }

    const distKm = new Float32Array(K * K);
    const sameCity = new Uint8Array(K * K);
    for (let i = 0; i < K; i++) {
      for (let j = 0; j < K; j++) {
        distKm[i * K + j] = Math.hypot(defs[i].x - defs[j].x, defs[i].y - defs[j].y) * cellM / 1000;
        sameCity[i * K + j] = defs[i].city === defs[j].city ? 1 : 0;
      }
    }

    const cityKeys = cityKeysOf(defs);
    const idx = { key, K, defs, isAuto, cityKeys, cellNode, nodeCells, nodeRegs, regMainNode, distKm, sameCity, idToK: new Map() };
    defs.forEach((d, k) => idx.idToK.set(d.id, k));
    city._pfIdx = idx;
    return idx;
  }

  // 根据当前线网编译结果，快速计算任意两节点间的轨交连通与估算乘车时间（分钟）
  function buildRailMatrix(g, idx) {
    const K = idx.K, defs = idx.defs;
    const railMin = new Float32Array(K * K).fill(Infinity);
    const railName = new Array(K * K).fill('');
    const C = g.compiled;
    if (!C || !C.stations || !C.stations.length || !C.routes || !C.routes.length) {
      return { railMin, railName, nodeSt: new Int16Array(K).fill(-1) };
    }

    const stNode = new Int16Array(C.stations.length).fill(-1);
    const nodeHasSt = new Uint8Array(K);
    const nodeWalkBest = new Float32Array(K).fill(Infinity);
    const nodeSt = new Int16Array(K).fill(-1);
    const cellM = CFG.CELL_M || 250;
    const maxSnapCells = 12000 / cellM;

    for (let si = 0; si < C.stations.length; si++) {
      if (C.serviced && !C.serviced[si]) continue;
      const s = C.stations[si];
      if (!s || s.v) continue;
      const c = g.city.cellAt(s.x, s.y);
      let nk = c >= 0 ? idx.cellNode[c] : -1;
      let dBest = Infinity;
      if (nk < 0) {
        for (let k = 0; k < K; k++) {
          const d = Math.hypot(s.x - defs[k].x, s.y - defs[k].y);
          if (d < dBest && d < maxSnapCells) { dBest = d; nk = k; }
        }
      } else {
        dBest = Math.hypot(s.x - defs[nk].x, s.y - defs[nk].y);
      }
      if (nk >= 0) {
        stNode[si] = nk;
        nodeHasSt[nk] = 1;
        if (dBest < nodeWalkBest[nk]) { nodeWalkBest[nk] = dBest; nodeSt[nk] = si; }
      }
    }

    for (let i = 0; i < K; i++) railMin[i * K + i] = 0;
    for (const rt of C.routes) {
      if (!rt || !rt.stIdx || rt.stIdx.length < 2) continue;
      const lName = (rt.line && rt.line.name) || rt.label || '';
      const stopT = new Float32Array(rt.stIdx.length);
      for (let m = 0; m + 1 < rt.stIdx.length; m++) {
        const leg = (rt.legSec && rt.legSec[m]) || 120;
        const dw = (rt.dw && rt.dw[m]) || 30;
        stopT[m + 1] = stopT[m] + (leg + dw) / 60;
      }
      const touched = new Map();
      for (let m = 0; m < rt.stIdx.length; m++) {
        const nk = stNode[rt.stIdx[m]];
        if (nk < 0) continue;
        const cur = touched.get(nk);
        if (!cur) touched.set(nk, { min: stopT[m], max: stopT[m] });
        else { if (stopT[m] < cur.min) cur.min = stopT[m]; if (stopT[m] > cur.max) cur.max = stopT[m]; }
      }
      const list = Array.from(touched.entries());
      for (let a = 0; a < list.length; a++) {
        for (let b = a + 1; b < list.length; b++) {
          const i = list[a][0], j = list[b][0];
          const ta = list[a][1], tb = list[b][1];
          const dt = Math.max(3, Math.min(Math.abs(ta.min - tb.min), Math.abs(ta.max - tb.max), Math.abs(ta.min - tb.max), Math.abs(ta.max - tb.min))) + 6;
          if (dt < railMin[i * K + j]) {
            railMin[i * K + j] = railMin[j * K + i] = dt;
            railName[i * K + j] = railName[j * K + i] = lName;
          }
        }
      }
    }
    for (let m = 0; m < K; m++) {
      if (!nodeHasSt[m]) continue;
      for (let i = 0; i < K; i++) {
        const im = railMin[i * K + m];
        if (!isFinite(im)) continue;
        for (let j = i + 1; j < K; j++) {
          const mj = railMin[m * K + j];
          if (!isFinite(mj)) continue;
          const via = im + mj + 5;
          if (via < railMin[i * K + j]) {
            railMin[i * K + j] = railMin[j * K + i] = via;
            if (!railName[i * K + j]) railName[i * K + j] = railName[i * K + m] || railName[m * K + j] || '换乘';
          }
        }
      }
    }
    return { railMin, railName, nodeSt };
  }

  function ensureState(g, idx) {
    if (!g.popFlow || !g.popFlow.cumNet || g.popFlow.cumNet.length !== idx.K) {
      g.popFlow = {
        cumNet: new Array(idx.K).fill(0),
        lastMonth: null,
        cityMatrix: emptyMatrix(idx.cityKeys),
        history: [],
        corrBoost: null,
        lastMs: 0,
      };
    }
    return g.popFlow;
  }

  function policyModsOf(g) {
    const pol = (CM.Fiscal && CM.Fiscal.policyOf) ? CM.Fiscal.policyOf(g) : null;
    const svc = !pol ? 1.0 : (pol.service === 'high' ? 1.12 : (pol.service === 'low' ? 0.88 : 1.0));
    const fare = !pol ? 1.0 : (pol.fare === 'sub' ? 0.86 : (pol.fare === 'biz' ? 1.16 : 1.0));
    const land = !pol ? 1.0 : (pol.land === 'tight' ? 1.10 : (pol.land === 'open' ? 0.92 : 1.0));
    return { svc, fare, land };
  }

  // 每月计算与温和搬迁人口
  function monthly(g) {
    if (!active(g)) return null;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const idx = ensureIndex(g);
    if (!idx) return null;
    const pf = ensureState(g, idx);
    const city = g.city, K = idx.K, defs = idx.defs, cellNode = idx.cellNode;
    const acc = g.model && g.model.net ? g.model.net.acc : null;
    const cellWalk = acc && acc.cellWalk ? acc.cellWalk : null;
    const lpArr = city.landPrice || null;
    const pMod = policyModsOf(g);

    const nPop = new Float64Array(K);
    const nJobs = new Float64Array(K);
    const nWalkPop = new Float64Array(K);
    const nPriceSum = new Float64Array(K);
    const nStCells = new Float64Array(K);
    const nTotalCells = new Float64Array(K);

    let sumPrice = 0, cntPrice = 0;
    for (let c = 0; c < city.N; c++) {
      const k = cellNode[c];
      if (k < 0) continue;
      const p = city.pop[c] || 0, j = city.jobs[c] || 0;
      nPop[k] += p; nJobs[k] += j; nTotalCells[k]++;
      if (city.street[c]) nStCells[k]++;
      if (cellWalk && cellWalk[c] <= 800) nWalkPop[k] += p;
      if (lpArr && lpArr[c] > 0) { nPriceSum[k] += lpArr[c]; sumPrice += lpArr[c]; cntPrice++; }
    }
    const meanPrice = cntPrice > 0 ? sumPrice / cntPrice : 1;

    const nPrice = new Float64Array(K);
    const nWalkCov = new Float64Array(K);
    const nDensity = new Float64Array(K);
    const cellKm2 = Math.pow((CFG.CELL_M || 250) / 1000, 2);
    const KIND_PRICE = { core: 1.55, subcenter: 1.15, satellite: 0.85, county: 0.68 };
    const mainKey = idx.cityKeys[0] || 'main';
    for (let k = 0; k < K; k++) {
      const area = Math.max(0.25, (nStCells[k] || Math.min(20, nTotalCells[k])) * cellKm2);
      nDensity[k] = nPop[k] / area;
      nWalkCov[k] = nPop[k] > 10 ? nWalkPop[k] / nPop[k] : 0;
      const cityMul = defs[k].city === mainKey ? 1.12 : 0.78;
      const bp = (KIND_PRICE[defs[k].kind] || 0.78) * cityMul;
      const mod = nTotalCells[k] > 0 && cntPrice > 0
        ? U.clamp((nPriceSum[k] / nTotalCells[k]) / meanPrice, 0.75, 1.25)
        : U.clamp(0.85 + 0.15 * (nDensity[k] / 12000), 0.75, 1.25);
      nPrice[k] = bp * mod * pMod.land;
    }

    const rail = buildRailMatrix(g, idx);
    const flows = [];
    const deltaP = new Float64Array(K);
    const cityDelta = {};
    const cityPop = {};
    for (const ck of idx.cityKeys) { cityDelta[ck] = 0; cityPop[ck] = 0; }
    for (let k = 0; k < K; k++) cityPop[defs[k].city] = (cityPop[defs[k].city] || 0) + nPop[k];

    const corrPairs = [];
    const cityMat = emptyMatrix(idx.cityKeys);
    const yr = g.clock ? g.clock.y : 2027;

    for (let i = 0; i < K; i++) {
      if (nPop[i] < 1000) continue;
      const jrI = nJobs[i] / Math.max(1000, nPop[i]);
      const costI = nPrice[i];
      for (let j = 0; j < K; j++) {
        if (i === j || nPop[j] < 1000) continue;
        const dk = idx.distKm[i * K + j];
        if (dk > 95) continue;

        const roadSpd = dk < 12 ? 26 : (dk < 35 ? 42 : 58);
        const roadMin = dk * 1.28 / roadSpd * 60 + (idx.sameCity[i * K + j] ? 0 : 8);
        const rMin = rail.railMin[i * K + j];
        const hasRail = isFinite(rMin) && rMin < roadMin * 1.15;
        const effMin = hasRail ? Math.min(roadMin, rMin) : roadMin;
        // 票价政策影响广义通勤阻力衰减尺度
        const effScale = 42 / pMod.fare;
        const Gij = Math.exp(-Math.pow(effMin / effScale, 1.55));
        if (Gij < 0.04) continue;

        const jrJ = nJobs[j] / Math.max(1000, nPop[j]);
        const costJ = nPrice[j];
        const satBonus = (defs[j].kind === 'satellite' || defs[j].kind === 'subcenter') ? 1.18 : 1.0;

        // 五因子合成：职住引力 + 公服加权 + 轨交覆盖 - 地价挤出 - 票价阻尼
        const jobScale = 0.6 + 0.35 * Math.log10(nJobs[j] / 4000 + 1);
        const jobPull = Math.max(0, jrJ - jrI - 0.02) * 1.65 * jobScale;
        const spillReach = hasRail ? 1.55 : (idx.sameCity[i * K + j] && dk <= 18 ? 0.55 : 0.12);
        const spillPush = Math.max(0, costI - costJ * 1.08) * spillReach * satBonus;
        const crossBoost = idx.sameCity[i * K + j] ? 1.0 : (hasRail ? 1.45 : 0.45);

        const netDrive = (jobPull + spillPush) * pMod.svc;
        if (netDrive <= 0.02) continue;
        let amt = nPop[i] * 0.00055 * Gij * netDrive * crossBoost * (0.85 + 0.35 * nWalkCov[j]);
        if (yr < 2010) amt *= 0.72;
        if (amt < 15) continue;

        deltaP[i] -= amt;
        deltaP[j] += amt;
        cityMat[defs[i].city][defs[j].city] += amt;
        if (amt >= 40) {
          flows.push({
            from: i, to: j,
            fromId: defs[i].id, toId: defs[j].id,
            fromName: defs[i].name, toName: defs[j].name,
            fromCity: defs[i].city, toCity: defs[j].city,
            count: Math.round(amt),
            effMin: Math.round(effMin),
            hasRail: hasRail,
            railLine: hasRail ? (rail.railName[i * K + j] || '轨道') : '',
            kind: idx.sameCity[i * K + j] ? 'intra' : 'inter',
          });
        }
        if (hasRail && dk >= 6 && amt >= 45) {
          const boost = U.clamp(1 + amt / 1200 * 0.45, 1.0, 1.75);
          corrPairs.push([i, j, boost]);
        }
      }
    }

    // 限幅 + 严格守恒（sum(deltaP) === 0）
    let posSum = 0, negSum = 0;
    for (let k = 0; k < K; k++) {
      const cap = nPop[k] * FLOW_CAP_FRAC;
      deltaP[k] = U.clamp(deltaP[k], -cap, cap);
      if (deltaP[k] > 0) posSum += deltaP[k];
      else negSum += -deltaP[k];
    }
    const bal = Math.min(posSum, negSum);
    if (bal > 0) {
      for (let k = 0; k < K; k++) {
        if (deltaP[k] > 0) deltaP[k] *= bal / posSum;
        else if (deltaP[k] < 0) deltaP[k] *= bal / negSum;
      }
    } else {
      deltaP.fill(0);
    }

    // 温和落地到格子
    const LU = CM.LU || {};
    let movedTotal = 0;
    for (let k = 0; k < K; k++) {
      const d = deltaP[k];
      if (Math.abs(d) < 5) continue;
      const cells = idx.nodeCells[k];
      if (!cells.length) continue;
      if (d < 0 && nPop[k] > 1) {
        const keep = Math.max(0.95, 1 + d / nPop[k]);
        for (let m = 0; m < cells.length; m++) {
          const c = cells[m];
          if (city.pop[c] > 0) city.pop[c] *= keep;
        }
        movedTotal += -d;
      } else if (d > 0) {
        let wSum = 0;
        for (let m = 0; m < cells.length; m++) {
          const c = cells[m], L = city.lu[c];
          if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
          const base = city.street[c] ? (L === LU.RES || L === LU.MIX ? 2.2 : 0.8) : 0.35;
          const tr = cellWalk && cellWalk[c] <= 800 ? 1.8 : (cellWalk && cellWalk[c] <= 1200 ? 1.25 : 1.0);
          wSum += base * tr;
        }
        if (wSum > 0) {
          const inv = d / wSum;
          for (let m = 0; m < cells.length; m++) {
            const c = cells[m], L = city.lu[c];
            if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
            const base = city.street[c] ? (L === LU.RES || L === LU.MIX ? 2.2 : 0.8) : 0.35;
            const tr = cellWalk && cellWalk[c] <= 800 ? 1.8 : (cellWalk && cellWalk[c] <= 1200 ? 1.25 : 1.0);
            const inc = base * tr * inv;
            city.pop[c] += inc;
            if (city.street[c]) city.jobs[c] += inc * JOB_FOLLOW;
          }
        }
      }
      pf.cumNet[k] = (pf.cumNet[k] || 0) + d;
      cityDelta[defs[k].city] = (cityDelta[defs[k].city] || 0) + d;
    }

    // 整理输出节点 + 五因子吸引力拆解（供图层与「人口与大势」卡片展示）
    flows.sort((a, b) => b.count - a.count);
    const nodesOut = [];
    const avgFactors = { jobs: 0, rail: 0, svc: 0, landCost: 0, fareBurden: 0 };
    const svcScore = Math.round(U.clamp(60 + (pMod.svc - 1) * 140, 25, 95));
    const fareScore = -Math.round(U.clamp(24 * pMod.fare, 10, 55));

    for (let k = 0; k < K; k++) {
      const jr = nJobs[k] / Math.max(1000, nPop[k]);
      const fJobs = Math.round(U.clamp(jr * 95, 10, 98));
      const fRail = Math.round(U.clamp(nWalkCov[k] * 115 + (rail.nodeSt[k] >= 0 ? 18 : 0), 8, 98));
      const fLand = -Math.round(U.clamp(nPrice[k] * 32, 8, 88));
      const factors = { jobs: fJobs, rail: fRail, svc: svcScore, landCost: fLand, fareBurden: fareScore };
      avgFactors.jobs += fJobs;
      avgFactors.rail += fRail;
      avgFactors.svc += svcScore;
      avgFactors.landCost += fLand;
      avgFactors.fareBurden += fareScore;

      nodesOut.push({
        id: defs[k].id, name: defs[k].name, city: defs[k].city, district: defs[k].district,
        kind: defs[k].kind, x: defs[k].x, y: defs[k].y,
        pop: Math.round(nPop[k] + deltaP[k]),
        jobs: Math.round(nJobs[k]),
        net: Math.round(deltaP[k]),
        cumNet: Math.round(pf.cumNet[k] || 0),
        walkCov: +nWalkCov[k].toFixed(3),
        priceIdx: +nPrice[k].toFixed(2),
        factors,
      });
    }
    if (K > 0) {
      for (const fk of Object.keys(avgFactors)) avgFactors[fk] = Math.round(avgFactors[fk] / K);
    }

    const corrBoost = [];
    for (const [i, j, boost] of corrPairs) {
      if (boost <= 1.02) continue;
      let ri = -1, rj = -1;
      for (const rk of idx.nodeRegs[i]) { if (ri < 0) { ri = rk; break; } }
      for (const rk of idx.nodeRegs[j]) { if (rj < 0) { rj = rk; break; } }
      if (ri >= 0 && rj >= 0 && ri !== rj) {
        corrBoost.push({ a: city.regions[ri].id, b: city.regions[rj].id, f: +boost.toFixed(3) });
      }
    }
    pf.corrBoost = corrBoost.slice(0, 60);
    if (g.model) g.model._popFlowCorr = pf.corrBoost;
    pf.cityMatrix = cityMat;

    const cityPopOut = {}, cityNetOut = {};
    for (const ck of idx.cityKeys) {
      cityPopOut[ck] = Math.round(cityPop[ck] || 0);
      cityNetOut[ck] = Math.round(cityDelta[ck] || 0);
    }
    pf.lastMonth = {
      y: g.clock.y, m: g.clock.m,
      isAuto: idx.isAuto,
      cityKeys: idx.cityKeys.slice(),
      movedTotal: Math.round(movedTotal),
      cityPop: cityPopOut,
      cityNet: cityNetOut,
      avgFactors,
      nodes: nodesOut,
      topFlows: flows.slice(0, MAX_LINKS),
    };
    const histRec = { y: g.clock.y, m: g.clock.m, moved: Math.round(movedTotal) };
    for (const ck of idx.cityKeys) histRec[ck + 'Net'] = Math.round(cityDelta[ck] || 0);
    pf.history.push(histRec);
    if (pf.history.length > MAX_HIST) pf.history.shift();
    pf.lastMs = +(typeof performance !== 'undefined' ? performance.now() - t0 : 0).toFixed(2);
    if (movedTotal > 0) city.version++;
    return pf.lastMonth;
  }

  function snapshot(g) {
    if (!active(g) || !g.popFlow) return null;
    const pf = g.popFlow;
    return {
      cumNet: pf.cumNet ? pf.cumNet.map(v => Math.round(v)) : [],
      lastMonth: pf.lastMonth || null,
      cityMatrix: pf.cityMatrix || null,
      history: (pf.history || []).slice(-MAX_HIST),
      corrBoost: (pf.corrBoost || []).slice(0, 60),
    };
  }

  function restore(g, data) {
    if (!data || !active(g)) return;
    const defs = resolveDefs(g);
    const keys = cityKeysOf(defs);
    g.popFlow = {
      cumNet: Array.isArray(data.cumNet) ? data.cumNet.slice() : new Array(defs.length).fill(0),
      lastMonth: data.lastMonth || null,
      cityMatrix: data.cityMatrix || emptyMatrix(keys),
      history: Array.isArray(data.history) ? data.history.slice(-MAX_HIST) : [],
      corrBoost: Array.isArray(data.corrBoost) ? data.corrBoost.slice(0, 60) : null,
      lastMs: 0,
    };
    if (g.model && g.popFlow.corrBoost) g.model._popFlowCorr = g.popFlow.corrBoost;
  }

  const _tmpA = { x: 0, y: 0 }, _tmpB = { x: 0, y: 0 };

  // 在「出行方向 → 人口迁移」图层中绘制节点气泡与跨区/跨城迁移弧线
  function drawOverlay(ctx, R, g) {
    if (!active(g)) return;
    if (!g.popFlow || (!g.popFlow.lastMonth && !g.popFlow._initTried)) {
      if (!g.popFlow) g.popFlow = {};
      g.popFlow._initTried = true;
      monthly(g);
    }
    const lm = g.popFlow && g.popFlow.lastMonth;
    if (!lm || !lm.nodes) return;

    const AX = CM.Accessibility;
    const cIn = AX && AX.color ? AX.color('#0f9d6e') : '#0f9d6e';
    const cOut = AX && AX.color ? AX.color('#d64545') : '#d64545';
    const cRail = AX && AX.color ? AX.color('#2563eb') : '#2563eb';
    const cRoad = AX && AX.color ? AX.color('#d97706') : '#d97706';
    const motion = !(CM.Settings && CM.Settings.reducedMotion && CM.Settings.reducedMotion());

    // 仅在月度数据更新时构建一次索引与排序缓存，避免每帧分配数组与 Map
    if (!lm._renderCache) {
      const byId = new Map();
      let maxNet = 100;
      for (const nd of lm.nodes) {
        byId.set(nd.id, nd);
        maxNet = Math.max(maxNet, Math.abs(nd.net));
      }
      const sorted = lm.nodes.slice().sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
      for (const nd of sorted) {
        const sgn = nd.net >= 0 ? '+' : '';
        nd._lbl = nd.name + ' ' + sgn + U.fmtNum(nd.net);
      }
      lm._renderCache = {
        byId,
        maxNet,
        sorted,
        flows: (lm.topFlows || []).slice(0, 15),
      };
    }
    const rc = lm._renderCache;
    const flows = rc.flows;
    const maxF = flows.length ? Math.max(1, flows[0].count) : 1;
    const byId = rc.byId;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (let fi = 0; fi < flows.length; fi++) {
      const fl = flows[fi];
      const na = byId.get(fl.fromId), nb = byId.get(fl.toId);
      if (!na || !nb) continue;
      const a = R.P(na.x, na.y, 0, _tmpA), b = R.P(nb.x, nb.y, 0, _tmpB);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (!(len > 14 && len < 1e5)) continue;
      const bend = Math.min(72, len * 0.19) / len;
      const mx = (a.x + b.x) * 0.5 + dy * bend, my = (a.y + b.y) * 0.5 - dx * bend;
      if (Math.max(a.x, b.x, mx) < -20 || Math.min(a.x, b.x, mx) > R.w + 20 || Math.max(a.y, b.y, my) < -20 || Math.min(a.y, b.y, my) > R.h + 20) continue;
      const w = 1.4 + 4.2 * Math.sqrt(fl.count / maxF);
      const hue = fl.hasRail ? cRail : cRoad;
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.lineWidth = w + 2.2; ctx.strokeStyle = 'rgba(255,255,255,0.78)'; ctx.stroke();
      ctx.lineWidth = w; ctx.strokeStyle = hue;
      if (!fl.hasRail) ctx.setLineDash([7, 5]); else ctx.setLineDash([]);
      ctx.stroke();
      ctx.setLineDash([]);

      const t = motion ? 0.16 + 0.68 * ((R.time * 0.28 + fi * 0.19) % 1) : 0.62;
      const s = 1 - t;
      const ux = s * s * a.x + 2 * t * s * mx + t * t * b.x;
      const uy = s * s * a.y + 2 * t * s * my + t * t * b.y;
      ctx.save();
      ctx.translate(ux, uy);
      ctx.rotate(Math.atan2(s * (my - a.y) + t * (b.y - my), s * (mx - a.x) + t * (b.x - mx)));
      ctx.beginPath(); ctx.moveTo(6.5, 0); ctx.lineTo(-5, -5); ctx.lineTo(-3, 0); ctx.lineTo(-5, 5); ctx.closePath();
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = hue; ctx.fill();
      ctx.restore();
    }

    const maxNet = rc.maxNet;
    const placed = [];
    const sorted = rc.sorted;
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    for (let ni = 0; ni < sorted.length; ni++) {
      const nd = sorted[ni];
      const p = R.P(nd.x, nd.y, 0, _tmpA);
      if (p.x < -30 || p.x > R.w + 30 || p.y < -30 || p.y > R.h + 30) continue;
      const r = 6 + 13 * Math.sqrt(Math.abs(nd.net) / maxNet);
      const col = nd.net >= 0 ? cIn : cOut;
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = col; ctx.fill();

      const lx = p.x, ly = p.y - r - 9;
      let hit = false;
      for (let bi = 0; bi < placed.length; bi += 2) {
        if (Math.abs(lx - placed[bi]) < 68 && Math.abs(ly - placed[bi + 1]) < 22) { hit = true; break; }
      }
      if (!hit || R.cam.zoom >= 10) {
        placed.push(lx, ly);
        const txt = nd._lbl;
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(txt, lx, ly);
        ctx.fillStyle = nd.net >= 0 ? '#065f46' : '#991b1b';
        ctx.fillText(txt, lx, ly);
      }
    }
    ctx.restore();
  }

  CM.PopFlow = { active, resolveDefs, ensureIndex, monthly, snapshot, restore, drawOverlay, cityLabelOf };
})(window.CM);
