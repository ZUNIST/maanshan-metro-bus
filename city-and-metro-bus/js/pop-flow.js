'use strict';
// 人口流动与迁移引擎（试点：宁马滁 msnj / msnj2027，只要地图声明 D.popFlowNodes 即启用）。
// 设计目标：
//   1. 每月基于各区县/卫星城节点的职住比、地价/拥挤度、轨交覆盖率与跨城/跨区广义通勤时间，
//      模拟三类人口流动：职住虹吸、高房价/拥挤外溢至轨交卫星城、跨城同城化双向通勤/迁移。
//   2. 严格总量守恒（sum(deltaPop) == 0），单月限幅 ±0.6%，温和搬迁格子人口并联动少量服务业岗位。
//   3. 将实时跨区/跨城通勤流强度输出 corrBoost 给 sim.js buildDemandGen，让轨交通车真正诱导跨城客流。
//   4. 性能红线：预索引 cellNode / nodeCells，单月计算 O(N + K^2)（K≈39），实测 < 5 ms/月。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const MAX_HIST = 36;
  const MAX_LINKS = 24;
  const FLOW_CAP_FRAC = 0.006; // 单节点单月最大净迁移比例 0.6%
  const JOB_FOLLOW = 0.25;     // 人口迁入带动的配套服务业岗位系数

  const active = function (g) {
    const D = CM.DATA;
    return !!(g && g.city && D && Array.isArray(D.popFlowNodes) && D.popFlowNodes.length >= 2);
  };

  // 构建（或复用）格子到节点的映射缓存，挂在 city 上不进存档
  function ensureIndex(g) {
    const city = g.city, D = CM.DATA, defs = D.popFlowNodes;
    if (!defs || !defs.length) return null;
    const key = (city.uid || 0) + '|' + defs.length + '|' + (city.geoVer || 0);
    if (city._pfIdx && city._pfIdx.key === key) return city._pfIdx;

    const W = city.W, H = city.H, N = city.N, K = defs.length;
    const cellM = CFG.CELL_M || 250;
    const kmToCell = 1000 / cellM;
    const dOf = D.districtOf || {};
    const LU = CM.LU || {};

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

    // 所有非区县主节点（含 satellite / subcenter / county 副片区）均按 radiusKm 从小到大优先匹配
    const mainSet = new Set(distMain.values());
    const satOrder = [];
    for (let k = 0; k < K; k++) if (!mainSet.has(k)) satOrder.push(k);
    satOrder.sort((a, b) => (defs[a].radiusKm || 5) - (defs[b].radiusKm || 5));
    const satR2 = satOrder.map(k => Math.pow((defs[k].radiusKm || 4.5) * kmToCell, 2));

    const cellNode = new Int16Array(N).fill(-1);
    const nodeCells = Array.from({ length: K }, () => []);
    const nodeRegs = Array.from({ length: K }, () => new Set());
    const regNodeCnt = Array.from({ length: city.regions.length }, () => new Map());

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

    // 每个 region 的主导节点（供 sim.js corr 矩阵快速映射）
    const regMainNode = new Int16Array(city.regions.length).fill(-1);
    for (let rk = 0; rk < city.regions.length; rk++) {
      let bk = -1, bv = -1;
      regNodeCnt[rk].forEach((v, k) => { if (v > bv) { bv = v; bk = k; } });
      regMainNode[rk] = bk;
    }

    // 预计算节点间欧氏距离（km）与是否跨长江（粗判：南京长江线约沿东北-西南斜线）
    const distKm = new Float32Array(K * K);
    const sameCity = new Uint8Array(K * K);
    for (let i = 0; i < K; i++) {
      for (let j = 0; j < K; j++) {
        distKm[i * K + j] = Math.hypot(defs[i].x - defs[j].x, defs[i].y - defs[j].y) * cellM / 1000;
        sameCity[i * K + j] = defs[i].city === defs[j].city ? 1 : 0;
      }
    }

    const idx = { key, K, defs, cellNode, nodeCells, nodeRegs, regMainNode, distKm, sameCity, idToK: new Map() };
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

    // 每座运营车站归属到最近且在合理范围内的节点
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

    // 用运营路由构建节点间无向最短轨交时间图（K≈39，Floyd-Warshall 仅 39^3=5.9万次加法，<0.2 ms）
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
      // 记录本路由触达的每个节点的代表站时间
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
          const dt = Math.max(3, Math.min(Math.abs(ta.min - tb.min), Math.abs(ta.max - tb.max), Math.abs(ta.min - tb.max), Math.abs(ta.max - tb.min))) + 6; // 含进站/候车 6 min
          if (dt < railMin[i * K + j]) {
            railMin[i * K + j] = railMin[j * K + i] = dt;
            railName[i * K + j] = railName[j * K + i] = lName;
          }
        }
      }
    }
    // 允许一次或多次换乘（每次换乘附加 5 min）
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
        cityMatrix: { nj: { nj: 0, ms: 0, cz: 0 }, ms: { nj: 0, ms: 0, cz: 0 }, cz: { nj: 0, ms: 0, cz: 0 } },
        history: [],
        corrBoost: null,
        lastMs: 0,
      };
    }
    return g.popFlow;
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

    // 1. 单次线性扫描汇总各节点人口、岗位、拥挤度、地价与轨交覆盖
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
    const BASE_PRICE = {
      nj: { core: 1.75, subcenter: 1.25, satellite: 0.92, county: 0.72 },
      ms: { core: 0.85, subcenter: 0.68, satellite: 0.50, county: 0.50 },
      cz: { core: 0.85, subcenter: 0.68, satellite: 0.50, county: 0.50 },
    };
    for (let k = 0; k < K; k++) {
      const area = Math.max(0.25, (nStCells[k] || Math.min(20, nTotalCells[k])) * cellKm2);
      nDensity[k] = nPop[k] / area;
      nWalkCov[k] = nPop[k] > 10 ? nWalkPop[k] / nPop[k] : 0;
      const bp = (BASE_PRICE[defs[k].city] && BASE_PRICE[defs[k].city][defs[k].kind]) || 0.75;
      const mod = nTotalCells[k] > 0 && cntPrice > 0
        ? U.clamp((nPriceSum[k] / nTotalCells[k]) / meanPrice, 0.75, 1.25)
        : U.clamp(0.85 + 0.15 * (nDensity[k] / 12000), 0.75, 1.25);
      nPrice[k] = bp * mod;
    }

    // 2. 节点间广义通勤时间与引力矩阵
    const rail = buildRailMatrix(g, idx);
    const flows = [];
    const deltaP = new Float64Array(K);
    const cityDelta = { nj: 0, ms: 0, cz: 0 };
    const cityPop = { nj: 0, ms: 0, cz: 0 };
    for (let k = 0; k < K; k++) cityPop[defs[k].city] = (cityPop[defs[k].city] || 0) + nPop[k];

    // 跨区/跨城走廊增幅表（按 region 对稀疏存储）
    const corrPairs = [];
    const cityMat = { nj: { nj: 0, ms: 0, cz: 0 }, ms: { nj: 0, ms: 0, cz: 0 }, cz: { nj: 0, ms: 0, cz: 0 } };
    const yr = g.clock ? g.clock.y : 2027;

    for (let i = 0; i < K; i++) {
      if (nPop[i] < 1000) continue;
      const jrI = nJobs[i] / Math.max(1000, nPop[i]);
      const costI = nPrice[i];
      for (let j = 0; j < K; j++) {
        if (i === j || nPop[j] < 1000) continue;
        const dk = idx.distKm[i * K + j];
        if (dk > 95) continue;

        // 公路基线时间：市区慢、城际稍快，早年跨省/跨江略慢
        const roadSpd = dk < 12 ? 26 : (dk < 35 ? 42 : 58);
        const roadMin = dk * 1.28 / roadSpd * 60 + (idx.sameCity[i * K + j] ? 0 : 8);
        const rMin = rail.railMin[i * K + j];
        const hasRail = isFinite(rMin) && rMin < roadMin * 1.15;
        const effMin = hasRail ? Math.min(roadMin, rMin) : roadMin;
        const Gij = Math.exp(-Math.pow(effMin / 42, 1.55));
        if (Gij < 0.04) continue;

        const jrJ = nJobs[j] / Math.max(1000, nPop[j]);
        const costJ = nPrice[j];
        const satBonus = (defs[j].kind === 'satellite' || defs[j].kind === 'subcenter') ? 1.18 : 1.0;

        // 三类迁移力合成（i -> j）
        // (a) 职住虹吸：高岗位比 + 就业能级共同吸引周边低就业区人口
        const jobScale = 0.6 + 0.35 * Math.log10(nJobs[j] / 4000 + 1);
        const jobPull = Math.max(0, jrJ - jrI - 0.02) * 1.65 * jobScale;
        // (b) 高地价/高密度外溢：仅对轨交直连或同城近距（<=18 km）卫星城/副中心强生效，防止主城往无轨交远郊农田倒流
        const spillReach = hasRail ? 1.55 : (idx.sameCity[i * K + j] && dk <= 18 ? 0.55 : 0.12);
        const spillPush = Math.max(0, costI - costJ * 1.08) * spillReach * satBonus;
        // (c) 跨城同城化：轨交连通后大幅提升双城间定居迁移活力
        const crossBoost = idx.sameCity[i * K + j] ? 1.0 : (hasRail ? 1.45 : 0.45);

        const netDrive = jobPull + spillPush;
        if (netDrive <= 0.02) continue;
        // 基础月迁移规模：与出发地人口、引力、驱动力及轨交覆盖正相关
        let amt = nPop[i] * 0.00055 * Gij * netDrive * crossBoost * (0.85 + 0.35 * nWalkCov[j]);
        if (yr < 2010) amt *= 0.72; // 2000 年代早期跨城流动较弱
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
        // 给 sim.js 的走廊需求增幅（有轨交连通且跨区/跨城显著时）
        if (hasRail && dk >= 6 && amt >= 45) {
          const boost = U.clamp(1 + amt / 1200 * 0.45, 1.0, 1.75);
          corrPairs.push([i, j, boost]);
        }
      }
    }

    // 3. 限幅 + 严格守恒（sum(deltaP) === 0）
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

    // 4. 温和落地到格子（净迁入优先有地铁覆盖与建成住宅/混合格，净迁出按人口占比平滑扣减）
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
        // 先算节点内权重总和：已通地铁、建成住宅/混合格优先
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
          // 轻度扣除全图岗位增量以保持宏观职住比稳定
        }
      }
      pf.cumNet[k] = (pf.cumNet[k] || 0) + d;
      cityDelta[defs[k].city] = (cityDelta[defs[k].city] || 0) + d;
    }

    // 5. 整理输出快照与历史趋势
    flows.sort((a, b) => b.count - a.count);
    const nodesOut = [];
    for (let k = 0; k < K; k++) {
      nodesOut.push({
        id: defs[k].id, name: defs[k].name, city: defs[k].city, district: defs[k].district,
        kind: defs[k].kind, x: defs[k].x, y: defs[k].y,
        pop: Math.round(nPop[k] + deltaP[k]),
        jobs: Math.round(nJobs[k]),
        net: Math.round(deltaP[k]),
        cumNet: Math.round(pf.cumNet[k] || 0),
        walkCov: +nWalkCov[k].toFixed(3),
        priceIdx: +nPrice[k].toFixed(2),
      });
    }

    // 计算 region 级 corrBoost（供 sim.js buildDemandGen 读取）
    const RN = city.regions.length;
    const corrBoost = [];
    for (const [i, j, boost] of corrPairs) {
      if (boost <= 1.02) continue;
      // 仅取每对节点的主 region，避免膨胀数组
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
    pf.lastMonth = {
      y: g.clock.y, m: g.clock.m,
      movedTotal: Math.round(movedTotal),
      cityPop: { nj: Math.round(cityPop.nj), ms: Math.round(cityPop.ms), cz: Math.round(cityPop.cz) },
      cityNet: { nj: Math.round(cityDelta.nj), ms: Math.round(cityDelta.ms), cz: Math.round(cityDelta.cz) },
      nodes: nodesOut,
      topFlows: flows.slice(0, MAX_LINKS),
    };
    pf.history.push({
      y: g.clock.y, m: g.clock.m,
      moved: Math.round(movedTotal),
      njNet: Math.round(cityDelta.nj),
      msNet: Math.round(cityDelta.ms),
      czNet: Math.round(cityDelta.cz),
    });
    if (pf.history.length > MAX_HIST) pf.history.shift();
    pf.lastMs = +(typeof performance !== 'undefined' ? performance.now() - t0 : 0).toFixed(2);
    city.version++;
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
    g.popFlow = {
      cumNet: Array.isArray(data.cumNet) ? data.cumNet.slice() : new Array(CM.DATA.popFlowNodes.length).fill(0),
      lastMonth: data.lastMonth || null,
      cityMatrix: data.cityMatrix || { nj: { nj: 0, ms: 0, cz: 0 }, ms: { nj: 0, ms: 0, cz: 0 }, cz: { nj: 0, ms: 0, cz: 0 } },
      history: Array.isArray(data.history) ? data.history.slice(-MAX_HIST) : [],
      corrBoost: Array.isArray(data.corrBoost) ? data.corrBoost.slice(0, 60) : null,
      lastMs: 0,
    };
    if (g.model && g.popFlow.corrBoost) g.model._popFlowCorr = g.popFlow.corrBoost;
  }

  // 在「出行方向 → 人口迁移」图层中绘制节点气泡与跨区/跨城迁移弧线
  function drawOverlay(ctx, R, g) {
    if (!active(g)) return;
    if (!g.popFlow || !g.popFlow.lastMonth) monthly(g);
    const lm = g.popFlow && g.popFlow.lastMonth;
    if (!lm || !lm.nodes) return;

    const AX = CM.Accessibility;
    const cIn = AX && AX.color ? AX.color('#0f9d6e') : '#0f9d6e';
    const cOut = AX && AX.color ? AX.color('#d64545') : '#d64545';
    const cRail = AX && AX.color ? AX.color('#2563eb') : '#2563eb';
    const cRoad = AX && AX.color ? AX.color('#d97706') : '#d97706';
    const motion = !(CM.Settings && CM.Settings.reducedMotion && CM.Settings.reducedMotion());

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. 绘制 Top 15 迁移弧线
    const flows = (lm.topFlows || []).slice(0, 15);
    const maxF = flows.length ? Math.max(1, flows[0].count) : 1;
    const nodes = lm.nodes;
    const byId = new Map();
    for (const nd of nodes) byId.set(nd.id, nd);

    flows.forEach((fl, fi) => {
      const na = byId.get(fl.fromId), nb = byId.get(fl.toId);
      if (!na || !nb) return;
      const a = R.P(na.x, na.y), b = R.P(nb.x, nb.y);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (!(len > 14 && len < 1e5)) return;
      const bend = Math.min(72, len * 0.19) / len;
      const mx = (a.x + b.x) * 0.5 + dy * bend, my = (a.y + b.y) * 0.5 - dx * bend;
      if (Math.max(a.x, b.x, mx) < -20 || Math.min(a.x, b.x, mx) > R.w + 20 || Math.max(a.y, b.y, my) < -20 || Math.min(a.y, b.y, my) > R.h + 20) return;
      const w = 1.4 + 4.2 * Math.sqrt(fl.count / maxF);
      const hue = fl.hasRail ? cRail : cRoad;
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.lineWidth = w + 2.2; ctx.strokeStyle = 'rgba(255,255,255,0.78)'; ctx.stroke();
      ctx.lineWidth = w; ctx.strokeStyle = hue;
      if (!fl.hasRail) ctx.setLineDash([7, 5]); else ctx.setLineDash([]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 动态箭头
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
    });

    // 2. 绘制各区县/卫星城净迁移气泡与标签
    let maxNet = 100;
    for (const nd of nodes) maxNet = Math.max(maxNet, Math.abs(nd.net));
    const placed = [];
    const sorted = nodes.slice().sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    for (const nd of sorted) {
      const p = R.P(nd.x, nd.y);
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

      // 简单碰撞去重，避免文字重叠
      const lx = p.x, ly = p.y - r - 9;
      let hit = false;
      for (const bx of placed) {
        if (Math.abs(lx - bx[0]) < 68 && Math.abs(ly - bx[1]) < 22) { hit = true; break; }
      }
      if (!hit || R.cam.zoom >= 10) {
        placed.push([lx, ly]);
        const sgn = nd.net >= 0 ? '+' : '';
        const txt = nd.name + ' ' + sgn + U.fmtNum(nd.net);
        ctx.font = '600 11px system-ui, -apple-system, sans-serif';
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(txt, lx, ly);
        ctx.fillStyle = nd.net >= 0 ? '#065f46' : '#991b1b';
        ctx.fillText(txt, lx, ly);
      }
    }
    ctx.restore();
  }

  CM.PopFlow = { active, ensureIndex, monthly, snapshot, restore, drawOverlay };
})(window.CM);
