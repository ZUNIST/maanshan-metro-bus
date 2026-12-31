'use strict';
// 城市：地形、区域、土地利用、人口与就业、道路网络（格网顶点 + 边）及城市发展
(function (CM) {
  const U = CM.U, CFG = CM.CFG, D = CM.DATA;
  const LU = { RURAL: 0, RES: 1, COM: 2, IND: 3, MIX: 4, PARK: 5, INST: 6, WATER: 7, HILL: 8, AIRPORT: 9, LANDMARK: 10 };
  CM.LU = LU;
  CM.LU_NAME = ['农村/待开发', '住宅', '商业办公', '工业仓储', '混合功能', '公园绿地', '学校与机构', '水域', '山地风景区', '机场', '历史地标'];
  const PLAN_KEYS = { RES: LU.RES, COM: LU.COM, IND: LU.IND, MIX: LU.MIX, INST: LU.INST };
  // 每格面积（km²）：随地图格网边长走（v4.17）。大范围地图（滁州 198×155 km）用 500 m 格网，
  // 小范围城市仍 250 m；密度与人口换算都从这里取，不能写死 0.0625。
  const cellKm2 = function () { const m = CFG.CELL_M || 250; return (m / 1000) * (m / 1000); };
  CM.cellKm2 = cellKm2;

  let CITY_SEQ = 0;
  function City() {
    this.uid = ++CITY_SEQ;   // 城市实例编号：几何等缓存按实例区分（不同地图、不同进度不会互相复用）
    this.mapId = CM.mapId;   // 所属地图：切换地图后旧城市的迟到调用不能混用新地图的数据（见 Fac.list）
    this.terrainVer = 0;     // 地形阶段（填海后递增）
    this.W = CFG.W; this.H = CFG.H; this.N = this.W * this.H;
    this.VW = this.W + 1; this.VH = this.H + 1; this.V = this.VW * this.VH;
    this.version = 0; this.roadVersion = 0;
    this.lockVer = 0;        // 区域开放状态（可建设范围缓存，见 lockState）
    this.geoVer = 0;         // 线路几何依赖的城市数据（水面、铁路、地标、机场）：月度增长不变，线路几何不必每月重算
    this.dirty = new Set();
  }
  CM.City = City;

  City.prototype.idx = function (i, j) { return j * this.W + i; };
  City.prototype.cellAt = function (x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= this.W || j >= this.H) return -1;
    return j * this.W + i;
  };
  City.prototype.zoneOf = function (c) {
    const Z = CFG.ZONE;
    const i = c % this.W, j = (c / this.W) | 0;
    return ((j / Z) | 0) * (this.W / Z) + ((i / Z) | 0);
  };

  // ---------------- 生成 ----------------
  const FS = 4;   // 水域、绿地栅格：每格 4×4 子像素（约 62 m）
  const BS = 8;   // 建筑避让栅格：每格 8×8 子像素（约 31 m）
  // opts.densityScale：人口中心密度（按开局年标定）放大的倍数，只影响「是否已城市化」的判断（地图扩展迁移按存档年份生成新增范围时使用）
  // 生成与恢复城市分步执行（v2.6）：载入界面的动画和进度不再被几秒钟的同步计算卡住；结果与一次算完相同
  City.prototype.generate = function (seed, startYear, opts) { const it = this.generateGen(seed, startYear, opts); let r = it.next(); while (!r.done) r = it.next(); };
  City.prototype.generateGen = function* (seed, startYear, opts) {
    const W = this.W, H = this.H, N = this.N, ds = (opts && opts.densityScale) || 1;
    this.seed = seed;
    // 各局独立持有随年代变化的片区规划（v2.9.6：修复跨局串数据）
    this.regions = D.regions.concat([D.defaultRegion]).map(r => ({ ...r }));
    this.regionOpen = new Uint8Array(this.regions.length);
    this.regionOpenDate = this.regions.map(function () { return null; });
    for (let k = 0; k < this.regions.length; k++) {
      const rg = this.regions[k];
      if (rg.open != null && rg.open <= startYear) { this.regionOpen[k] = 1; this.regionOpenDate[k] = [startYear, 1]; }
    }
    this.lu = new Uint8Array(N);
    this.plan = new Uint8Array(N);
    this.pop = new Float32Array(N);
    this.jobs = new Float32Array(N);
    this.landPrice = new Float32Array(N);
    this.landPriceVer = 0;
    this.bh = new Float32Array(N);
    this.street = new Uint8Array(N);
    this.protectedId = new Int16Array(N);
    this.taken = new Float32Array(N);
    this.urbanYear = new Uint16Array(N);
    this.isPark = new Uint8Array(N);
    this.landmarkOn = new Uint8Array(D.landmarks.length);
    this.terrainYear = startYear;   // 历史海岸线：此年份之后才形成的填海土地仍按水域处理
    // v4.28：把「生成城市」这一段按子步骤报进度（地形/用地/人口/路网/图），载入进度条不再在一个数目上停三秒。
    // 外面 game.js 把这一段映射到 6%–70%，与真实耗时大致成正比。
    const cp = function (f) { if (CM.loadProgress) CM.loadProgress(0.06 + 0.64 * (f < 0 ? 0 : f > 1 ? 1 : f), '生成城市与道路'); };
    cp(0.02);
    this.buildTerrain();
    yield;
    cp(0.22);

    // 规划用地
    const airportK = this.regions.findIndex(function (r) { return r.id === 'airport'; });
    for (let c = 0; c < N; c++) {
      if (this.waterD[c] < 0 && this.landFrac[c] < 0.5) { this.plan[c] = LU.WATER; this.lu[c] = LU.WATER; continue; }
      if (this.regions[this.region[c]].scenic) { this.plan[c] = LU.HILL; this.lu[c] = LU.HILL; continue; }
      this.plan[c] = this.planFor(c);
      this.lu[c] = LU.RURAL;
      // 公园，或整体保留为绿地的区域（如湿地公园）
      if (D.airport && D.airport.runwayExt && this.region[c] === airportK && startYear < D.airport.closeYear) this.lu[c] = LU.AIRPORT;
      else if (this.parkCov[c] >= 0.45 || this.regions[this.region[c]].park) { this.plan[c] = LU.PARK; this.lu[c] = LU.PARK; this.isPark[c] = 1; }
      else if (D.airport && this.region[c] === airportK && startYear < D.airport.closeYear) this.lu[c] = LU.AIRPORT;
    }
    this.activateLandmarks(startYear);
    yield;
    cp(0.30);

    // 开局人口与就业（估算）：按发展中心反向累加到有效半径内的格子，避免 N×centers 全量扫描
    const hills = this.hillLimits();
    let sumP = 0, sumJ = 0;
    const pAcc = new Float64Array(N), jAcc = new Float64Array(N);
    const centers = D.centers || [], denseCenters = centers.length > 700;
    for (let qi = 0; qi < centers.length; qi++) {
      const ct = centers[qi], s0 = ct.r * 4;
      if (!(s0 > 0)) continue;
      // 可按片区 / 账户放大发展中心的影响半径（D.urbanR：建成区随现实城区范围扩大；不影响单元格的密度口径）
      let kR = 1;
      if (D.urbanR) {
        const cc = Math.max(0, Math.min(N - 1, Math.floor(ct.y) * W + Math.floor(ct.x)));
        const rg = this.regions[this.region[cc]];
        kR = (D.urbanR.regions && rg && D.urbanR.regions[rg.id]) || (rg && D.urbanR[rg.account]) || D.urbanR.def || 1;
      }
      const s = s0 * kR;
      const invS2 = 1 / (s * s);
      const cut2 = (denseCenters && ct.r <= 0.4) ? 9 : 16;
      const R = (cut2 === 9 ? 3 : 4) * s;
      const i0 = Math.max(0, Math.floor(ct.x - R)), i1 = Math.min(W - 1, Math.ceil(ct.x + R));
      const j0 = Math.max(0, Math.floor(ct.y - R)), j1 = Math.min(H - 1, Math.ceil(ct.y + R));
      const pop = ct.pop, jobs = ct.jobs, cx0 = ct.x, cy0 = ct.y;
      for (let j = j0; j <= j1; j++) {
        const dy = j + 0.5 - cy0, dy2 = dy * dy;
        if (dy2 * invS2 >= cut2) continue;
        const row = j * W;
        for (let i = i0; i <= i1; i++) {
          const dx = i + 0.5 - cx0, k = (dx * dx + dy2) * invS2;
          if (k < cut2) {
            const w = Math.exp(-k), c = row + i;
            pAcc[c] += pop * w; jAcc[c] += jobs * w;
          }
        }
      }
    }
    for (let c = 0; c < N; c++) {
      if ((c & 4095) === 4095) { cp(0.31 + 0.27 * c / N); yield; }
      const L = this.lu[c];
      if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT) continue;
      if (this.regions[this.region[c]].empty) continue;   // empty（v2.8）：境外土地和不开放的管制用地，没有人口和岗位，也不吸引出行
      const i = c % W, j = (c / W) | 0, cx = i + 0.5, cy = j + 0.5;
      let p = D.rural.pop, jb = D.rural.jobs;
      // 扩图的新增范围可以单独压低乡村底数（v2.9）
      const rOut = D.rural.out;
      if (rOut && (i < rOut.box[0] || j < rOut.box[1] || i >= rOut.box[0] + rOut.box[2] || j >= rOut.box[1] + rOut.box[3])) { p *= rOut.k; jb *= rOut.k; }
      p += pAcc[c]; jb += jAcc[c];
      p *= 0.7 + 0.6 * U.fbm(cx * 0.3, cy * 0.3, seed + 3);
      jb *= 0.65 + 0.7 * U.hash2(i, j, seed + 5);
      // 林地与未开放区域人口较少
      p *= 1 - 0.6 * this.wood[c]; jb *= 1 - 0.6 * this.wood[c];
      p *= hills.homes[c]; jb *= hills.jobs[c];
      const urban = (p + jb) * ds > 2600;
      if (urban && L !== LU.LANDMARK) {
        this.lu[c] = this.plan[c];
        const f = luSplit(this.lu[c]);
        p *= f[0]; jb *= f[1];
        this.street[c] = 1; this.urbanYear[c] = startYear;
      }
      if (L === LU.LANDMARK) { const lm = D.landmarks[this.protectedId[c] - 1]; if (lm && lm.kind === 'campus') { p *= 0.5; } else { p = 0; jb *= 0.3; } this.street[c] = 1; }
      const lf = this.landFrac[c];
      this.pop[c] = p * cellKm2() * lf; this.jobs[c] = jb * cellKm2() * lf;
      sumP += this.pop[c]; sumJ += this.jobs[c];
    }
    const tP = U.interp(CFG.growth.popCurve, startYear), tJ = tP * U.interp(CFG.growth.jobsRatio, startYear);
    for (let c = 0; c < N; c++) { this.pop[c] *= tP / sumP; this.jobs[c] *= tJ / sumJ; }
    // 区县级人口/岗位比例锚定校准（供多城大图按现实普查校准各区县人口，避免农村底噪吞没主城人口）
    if (D.districtPopTargets && typeof D.districtPopTargets === 'object') {
      const dOf = D.districtOf || {};
      const tgt = D.districtPopTargets;
      const dKeys = Object.keys(tgt);
      const dIdx = new Map();
      dKeys.forEach((k, i) => dIdx.set(k, i));
      const dPop = new Float64Array(dKeys.length), dJobs = new Float64Array(dKeys.length);
      const regToD = new Int16Array(this.regions.length).fill(-1);
      for (let rk = 0; rk < this.regions.length; rk++) {
        const rg = this.regions[rk];
        if (!rg || rg.empty) continue;
        const nm = dOf[rg.id] || dOf[rg.name] || '';
        if (nm && dIdx.has(nm)) regToD[rk] = dIdx.get(nm);
      }
      for (let c = 0; c < N; c++) {
        const di = regToD[this.region[c]];
        if (di < 0) continue;
        dPop[di] += this.pop[c]; dJobs[di] += this.jobs[c];
      }
      const dTgtSumP = dKeys.reduce((s, k) => s + (Array.isArray(tgt[k]) ? tgt[k][0] : tgt[k]), 0) || 1;
      const dTgtSumJ = dKeys.reduce((s, k) => s + (Array.isArray(tgt[k]) ? tgt[k][1] : tgt[k]), 0) || 1;
      const mulP = new Float64Array(dKeys.length).fill(1), mulJ = new Float64Array(dKeys.length).fill(1);
      for (let i = 0; i < dKeys.length; i++) {
        const tv = tgt[dKeys[i]];
        const tp = (Array.isArray(tv) ? tv[0] : tv) / dTgtSumP * tP;
        const tj = (Array.isArray(tv) ? tv[1] : tv) / dTgtSumJ * tJ;
        if (dPop[i] > 1) mulP[i] = U.clamp(tp / dPop[i], 0.3, 4.0);
        if (dJobs[i] > 1) mulJ[i] = U.clamp(tj / dJobs[i], 0.3, 4.0);
      }
      let sP2 = 0, sJ2 = 0;
      for (let c = 0; c < N; c++) {
        const di = regToD[this.region[c]];
        if (di >= 0) { this.pop[c] *= mulP[di]; this.jobs[c] *= mulJ[di]; }
        sP2 += this.pop[c]; sJ2 += this.jobs[c];
      }
      if (sP2 > 1 && sJ2 > 1) {
        for (let c = 0; c < N; c++) { this.pop[c] *= tP / sP2; this.jobs[c] *= tJ / sJ2; }
      }
    }
    for (let c = 0; c < N; c++) this.bh[c] = this.heightFor(c, startYear);
    yield;
    cp(0.60);

    // 道路格网顶点（规则方格；真实道路在其上近似通行，绘制使用真实线形）
    this.vx = new Float32Array(this.V); this.vy = new Float32Array(this.V);
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) { const v = j * this.VW + i; this.vx[v] = i; this.vy[v] = j; }

    // 道路格网
    const nH = (H + 1) * W, nV = H * (W + 1), nD = H * W;
    this.nE = [nH, nV, nD, nD];
    this.eOff = [0, nH, nH + nV, nH + nV + nD];
    const nTot = nH + nV + 2 * nD;
    this.eArt = new Uint8Array(nTot);   // 规划道路等级
    this.eName = new Uint16Array(nTot);
    this.eCls = new Uint8Array(nTot);   // 最终等级
    this.eBlock = new Uint8Array(nTot); // 跨水
    for (let e = 0; e < nTot; e++) { this.eBlock[e] = this.edgeBlock(e); if ((e & 16383) === 16383) { cp(0.60 + 0.10 * e / nTot); yield; } }
    this.buildRoadGroups();
    yield;
    cp(0.72);
    yield* this.applyRoadsGen(startYear);
    cp(0.88);
    this.updateStreets();
    yield;
    if(!opts||!opts.deferGraphs)yield* this.buildGraphsGen();
    cp(1);
    this.version++; this.geoVer++;
  };

  function luSplit(L) {
    switch (L) {
      case LU.RES: return [1.25, 0.35];
      case LU.COM: return [0.35, 1.6];
      case LU.IND: return [0.25, 1.35];
      case LU.INST: return [0.55, 0.9];
      default: return [1, 1];
    }
  }

  // 规划用地：按所在区域的用地配方随机选取，并用低频噪声让同类用地成片（确定性，填海后的新土地复用）
  // 历史城区（v2.6，机制见 traits.js）：区域的 heritage 标记（1，只能走地下、造价更高）与地标周围的地下保护范围（D.heritage.guards，2，更贵）。
  // 只由地图数据决定，不进存档。
  // 水面过半的格：整片水面（四邻连通）都在历史城区区域内的湖泊算历史城区（如北京旧城的什刹海、北海、中南海，现实中同属旧城保护范围，
  // 以前排除在外，选址时湖面成了一块块虚线方框的“漏洞”）；流出历史城区的江河不算（如泰晤士河，可以架桥跨越）
  City.prototype.buildHeritage = function () {
    this.heritage = null; const H = D.heritage; if (!H) return;
    const W = this.W, HH = this.H, a = new Uint8Array(this.N), R = this.regions, lm = this.landMax;
    for (let c = 0; c < this.N; c++) if (R[this.region[c]].heritage && lm[c] >= 0.5) a[c] = 1;
    const seen = new Uint8Array(this.N);
    for (let s = 0; s < this.N; s++) {
      if (seen[s] || lm[s] >= 0.5 || !R[this.region[s]].heritage) continue;
      const comp = [s], st = [s]; let inside = true; seen[s] = 1;
      while (st.length) {
        const q = st.pop(), x = q % W, y = (q / W) | 0;
        if (!R[this.region[q]].heritage) inside = false;
        if (x > 0 && !seen[q - 1] && lm[q - 1] < 0.5) { seen[q - 1] = 1; st.push(q - 1); comp.push(q - 1); }
        if (x + 1 < W && !seen[q + 1] && lm[q + 1] < 0.5) { seen[q + 1] = 1; st.push(q + 1); comp.push(q + 1); }
        if (y > 0 && !seen[q - W] && lm[q - W] < 0.5) { seen[q - W] = 1; st.push(q - W); comp.push(q - W); }
        if (y + 1 < HH && !seen[q + W] && lm[q + W] < 0.5) { seen[q + W] = 1; st.push(q + W); comp.push(q + W); }
      }
      if (inside) for (const q of comp) a[q] = 1;
    }
    this.heritageGuards = [];
    const a2 = function (q) { a[q] = 2; };
    for (const g of H.guards || []) {
      if (g.wall) {   // 城墙：线位两侧 r 格内（陆地）
        const w = (D.walls || []).find(function (x) { return x.id === g.wall; }); if (!w) continue;
        this.heritageGuards.push({ lines: w.lines, r: g.r, name: g.name || w.name });
        for (const L of w.lines) for (let k = 0; k + 1 < L.length; k++) {
          const a = L[k], b = L[k + 1], i0 = Math.floor(Math.min(a[0], b[0]) - g.r - 1), i1 = Math.ceil(Math.max(a[0], b[0]) + g.r + 1), j0 = Math.floor(Math.min(a[1], b[1]) - g.r - 1), j1 = Math.ceil(Math.max(a[1], b[1]) + g.r + 1);
          for (let j = Math.max(0, j0); j <= Math.min(HH - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W - 1, i1); i++) if (U.distToSeg(i + 0.5, j + 0.5, a[0], a[1], b[0], b[1]) <= g.r && this.landMax[j * W + i] >= 0.5) a2(j * W + i);
        }
        continue;
      }
      const lm = D.landmarks.find(function (l) { return l.id === g.lm; }); if (!lm) continue;
      this.heritageGuards.push({ x: lm.x, y: lm.y, r: g.r, name: g.name || lm.name });
      const r = Math.ceil(g.r + 1), i0 = Math.floor(lm.x), j0 = Math.floor(lm.y);
      for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) { if (i < 0 || j < 0 || i >= W || j >= this.H) continue; if (U.dist(i + 0.5, j + 0.5, lm.x, lm.y) <= g.r && this.landMax[j * W + i] >= 0.5) a[j * W + i] = 2; }
    }
    this.heritage = a;
  };
  City.prototype.heritageName = function (c) {
    const x = c % this.W + 0.5, y = ((c / this.W) | 0) + 0.5;
    const g = (this.heritageGuards || []).find(function (q) { return q.lines ? q.lines.some(function (L) { for (let k = 0; k + 1 < L.length; k++) if (U.distToSeg(x, y, L[k][0], L[k][1], L[k + 1][0], L[k + 1][1]) <= q.r) return true; return false; }) : U.dist(x, y, q.x, q.y) <= q.r; });
    return g && this.heritage[c] === 2 ? g.name : String(this.regions[this.region[c]].name).replace(/（.*）/, '');
  };
  // 片区规划随年代改变（v2.6，码头关闭后改作商务区，D.replan）：之后这里长出的是办公楼。keepLu 为读档时（用地已从存档恢复）只改规划名称
  City.prototype.applyReplan = function (year, keepLu) {
    const list = D.replan; if (!list) return [];
    const done = this._replan || (this._replan = {}), out = [];
    list.forEach(function (e, i) {
      if (done[i] || year < e.year) return;
      done[i] = 1;
      const k = this.regions.findIndex(function (r) { return r.id === e.region; }); if (k < 0) return;
      const rg = this.regions[k];
      rg.plan = e.plan; if (e.maxHeight) rg.maxHeight = e.maxHeight;
      out.push(e);
      if (keepLu) return;
      for (let c = 0; c < this.N; c++) {
        if (this.region[c] !== k || this.plan[c] === LU.WATER || this.plan[c] === LU.PARK || this.plan[c] === LU.HILL || this.plan[c] === LU.AIRPORT) continue;
        const p = this.planFor(c); this.plan[c] = p;
        if (this.lu[c] === LU.IND) { this.lu[c] = p; this.dirty.add(c); }
      }
    }, this);
    return out;
  };
  City.prototype.planFor = function (c) {
    const W = this.W, i = c % W, j = (c / W) | 0, rg = this.regions[this.region[c]];
    const planName = rg.plan || 'res', dist = D.plans[planName] || D.plans.res;
    const r = U.hash2(i, j, this.seed + 7);
    let acc = 0, pick = LU.RES;
    for (const key in dist) { acc += dist[key]; if (r <= acc) { pick = PLAN_KEYS[key]; break; } }
    const nz = U.noise2((i + 0.5) * 0.22, (j + 0.5) * 0.22, this.seed + 11);
    if (planName !== 'cbd' && nz > 0.72 && dist.COM) pick = LU.COM;
    else if (nz < 0.18 && dist.IND) pick = LU.IND;
    return pick;
  };
  // 历史海岸线：D.reclaim 为后来形成的填海土地（多边形，格坐标）。year 大于当前地形年份的仍按水域处理
  City.prototype.reclaimFeats = function (pendingOnly) {
    const out = [], self = this;
    (D.reclaim || []).forEach(function (r, k) {
      if (pendingOnly && r.year <= self.terrainYear) return;
      // holes（v2.8）：填海范围里本来就有的小岛，一开局就是陆地
      if (!r._f) { const p = new Float32Array([].concat.apply([], r.poly)); r._f = { name: r.name, rings: [{ outer: true, p: p }].concat((r.holes || []).map(function (h) { return { outer: false, p: new Float32Array([].concat.apply([], h)) }; })), bbox: CM.Geo.bbox(p), k: k }; }
      out.push(r._f);
    });
    return out;
  };
  // 填海范围的实际水面（v2.1）：数据中的填海多边形是手绘的近似范围，整片画成水面会盖住本来就是陆地的山林与旧街区。
  // 只保留多边形内「现代为陆地、不是旧陆地上的林地、离现代水面不超过约 2.5 km、且与现代水面连通」的部分，再平滑边缘。
  // 结果按子像素栅格缓存（确定性，只依赖地图数据）：
  //   mask：Uint16Array(FW*FH)，填海土地像素为 60001+k（全部填海项，不论是否已成陆）
  //   parts[k]：{ k, bbox, fill: [Float32Array 多边形…]（格坐标，含相邻的现代水面，便于无缝衔接）, edge: Float32Array 岸线线段 [x0,y0,x1,y1,…] }
  City.prototype.reclaimGeom = function () {
    if (this._rcg) return this._rcg;
    const Geo = CM.Geo, FW = this.FW, FH = this.FH, S = FS, list = D.reclaim || [];
    const mask = new Uint16Array(FW * FH), parts = [];
    this._rcg = { mask: mask, parts: parts };
    if (!list.length) return this._rcg;
    const w0 = new Uint8Array(FW * FH);
    Geo.fill(w0, FW, FH, S, Geo.water);
    Geo.waterLines.forEach(function (l) { Geo.stroke(w0, FW, FH, S, l.p, Math.max(l.w / 2, 0.025), 1); });
    const wd = new Uint8Array(FW * FH);
    Geo.fill(wd, FW, FH, S, Geo.woods); Geo.fill(wd, FW, FH, S, Geo.reserves);
    const sdf = Geo.sdf(w0, FW, FH), DMAX = 10 * S, loc = new Uint8Array(FW * FH);
    const self = this, fields = [];
    list.forEach(function (r, k) {
      const f = self.reclaimFeats(false)[k];
      const bb = f.bbox, x0 = Math.max(0, Math.floor(bb[0] * S) - 16), y0 = Math.max(0, Math.floor(bb[1] * S) - 16);
      const x1 = Math.min(FW - 1, Math.ceil(bb[2] * S) + 16), y1 = Math.min(FH - 1, Math.ceil(bb[3] * S) + 16);
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      Geo.fill(loc.fill(0), FW, FH, S, [f]);   // 多边形栅格（全图尺寸的扫描线填充，只读局部）
      // 旧陆地上的林地：与多边形外的林地连成一片的（如香港的山体）；完全在多边形内的林地是填海土地上的公园（如东京葛西临海公园），仍按填海处理
      const old = new Uint8Array(bw * bh), ost = [];
      // 只沿陆地上的林地连通（自然保护区的范围常延伸到海面，如葛西的湿地，不能借此把海中小岛连成旧陆地）
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = (y + y0) * FW + x + x0; if (wd[i] && !w0[i] && !loc[i]) { old[y * bw + x] = 1; ost.push(y * bw + x); } }
      while (ost.length) {
        const q = ost.pop(), x = q % bw, y = (q / bw) | 0;
        const nb = [x > 0 ? q - 1 : -1, x < bw - 1 ? q + 1 : -1, y > 0 ? q - bw : -1, y < bh - 1 ? q + bw : -1];
        for (const n of nb) { if (n < 0 || old[n]) continue; const gi = ((n / bw) | 0) * FW + y0 * FW + (n % bw) + x0; if (wd[gi] && !w0[gi]) { old[n] = 1; ost.push(n); } }
      }
      const keep = new Uint8Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const i = (y + y0) * FW + x + x0;
        if (loc[i] && !w0[i] && !old[y * bw + x] && sdf[i] <= DMAX) keep[y * bw + x] = 1;
      }
      // 与现代水面连通（从紧邻水面的保留像素出发泛洪）
      const seen = new Uint8Array(bw * bh), st = [];
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const q = y * bw + x; if (!keep[q]) continue;
        const gx = x + x0, gy = y + y0;
        if ((gx > 0 && w0[gy * FW + gx - 1]) || (gx < FW - 1 && w0[gy * FW + gx + 1]) || (gy > 0 && w0[(gy - 1) * FW + gx]) || (gy < FH - 1 && w0[(gy + 1) * FW + gx])) { seen[q] = 1; st.push(q); }
      }
      while (st.length) {
        const q = st.pop(), x = q % bw, y = (q / bw) | 0;
        const nb = [x > 0 ? q - 1 : -1, x < bw - 1 ? q + 1 : -1, y > 0 ? q - bw : -1, y < bh - 1 ? q + bw : -1];
        for (const n of nb) if (n >= 0 && keep[n] && !seen[n]) { seen[n] = 1; st.push(n); }
      }
      // 平滑场：保留像素为 1，紧邻保留像素（6 像素内）的现代水面也为 1（岸线只出现在旧海岸一侧）
      let v = new Float32Array(bw * bh);
      for (let q = 0; q < bw * bh; q++) if (seen[q]) v[q] = 1;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const q = y * bw + x; if (v[q] || !w0[(y + y0) * FW + x + x0]) continue;
        let near = false;
        for (let dy = -6; dy <= 6 && !near; dy++) for (let dx = -6; dx <= 6; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && seen[yy * bw + xx]) { near = true; break; } }
        if (near) v[q] = 1;
      }
      // 手绘多边形的直边与尖角：多次平均磨圆，再叠加低频噪声，让旧海岸线有自然的曲折（只在过渡带内起作用）
      for (let pass = 0; pass < 6; pass++) {
        const o = new Float32Array(bw * bh);
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
          let s = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) { n++; continue; } s += v[yy * bw + xx]; n++; }
          o[y * bw + x] = s / n;
        }
        v = o;
      }
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const q = y * bw + x, a = v[q];
        if (a <= 0.02 || a >= 0.98 || w0[(y + y0) * FW + x + x0]) continue;
        const gx = x + x0, gy = y + y0;
        const nz = U.noise2(gx * 0.07, gy * 0.07, 7 + k) * 0.65 + U.noise2(gx * 0.2, gy * 0.2, 19 + k) * 0.35 - 0.5;
        v[q] = a + nz * 1.1 * 4 * a * (1 - a);
      }
      // 平滑不能把水面推出多边形或推上林地（如启德跑道这样紧贴填海区的窄条陆地）
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const i = (y + y0) * FW + x + x0;
        if (!w0[i] && (!loc[i] || old[y * bw + x])) v[y * bw + x] = Math.min(v[y * bw + x], 0.45);
      }
      let any = false;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const i = (y + y0) * FW + x + x0;
        if (v[y * bw + x] >= 0.5 && !w0[i]) { mask[i] = 60001 + k; any = true; }
      }
      fields[k] = any ? { v: v, x0: x0, y0: y0, bw: bw, bh: bh } : null;
    });
    // 并入某填海项：该像素成为填海土地；它与周围 2 像素内的现代水面都并入水面场，不在海中留下岸线
    const absorb = function (q, id) {
      const F = fields[id - 60001]; if (!F) return false;
      const x = q % FW - F.x0, y = ((q / FW) | 0) - F.y0;
      if (x < 0 || y < 0 || x >= F.bw || y >= F.bh) return false;
      mask[q] = id;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= F.bw || yy >= F.bh) continue;
        if ((dx || dy) && !w0[(yy + F.y0) * FW + xx + F.x0]) continue;
        F.v[yy * F.bw + xx] = 1;
      }
      return true;
    };
    // 伸入填海前水面的细长陆地（防波堤、河口导堤、码头栈桥）：9×9 邻域内七成以上是水、一成五以上是尚未成陆的填海水面，
    // 一并归入其中最多的填海项。宽度在 6 像素（约 350 m）以上的陆地（如启德的旧跑道）不受影响
    // 只处理与大片陆地相连的部分（小岛按下面的碎片规则处理，主要临外海的小岛如旧台场炮台保持原状）
    const lab = new Int32Array(FW * FH), sizes = [0];
    for (let i0 = 0, stk = []; i0 < FW * FH; i0++) {
      if (w0[i0] || mask[i0] || lab[i0]) continue;
      const L = sizes.length; let n = 0; stk.push(i0); lab[i0] = L;
      while (stk.length) {
        const q = stk.pop(); n++;
        const x = q % FW;
        if (x > 0 && !lab[q - 1] && !w0[q - 1] && !mask[q - 1]) { lab[q - 1] = L; stk.push(q - 1); }
        if (x < FW - 1 && !lab[q + 1] && !w0[q + 1] && !mask[q + 1]) { lab[q + 1] = L; stk.push(q + 1); }
        if (q >= FW && !lab[q - FW] && !w0[q - FW] && !mask[q - FW]) { lab[q - FW] = L; stk.push(q - FW); }
        if (q < FW * (FH - 1) && !lab[q + FW] && !w0[q + FW] && !mask[q + FW]) { lab[q + FW] = L; stk.push(q + FW); }
      }
      sizes.push(n);
    }
    for (let pass = 0; pass < 2; pass++) {
      const add = [];
      fields.forEach(function (F) {
        if (!F) return;
        for (let y = 0; y < F.bh; y++) for (let x = 0; x < F.bw; x++) {
          const gx = x + F.x0, gy = y + F.y0, i = gy * FW + gx;
          if (w0[i] || mask[i] || sizes[lab[i]] <= 200 || gx < 4 || gy < 4 || gx >= FW - 4 || gy >= FH - 4) continue;
          let wet = 0, pend = 0, id = 0, cnt = null;
          for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const j = i + dy * FW + dx, m = mask[j];
            if (m) { wet++; pend++; if (!cnt) cnt = new Map(); cnt.set(m, (cnt.get(m) || 0) + 1); } else if (w0[j]) wet++;
          }
          if (wet < 57 || pend < 12) continue;
          let best = -1; cnt.forEach(function (c, m) { if (c > best) { best = c; id = m; } });
          add.push(i, id);
        }
      });
      if (!add.length) break;
      for (let a = 0; a < add.length; a += 2) if (!mask[add[a]]) absorb(add[a], add[a + 1]);
    }
    // 海上的陆地碎片：填海范围旁边的小块现代陆地（之后修的码头、防波堤、人工海滩，或相邻两个填海范围之间的缝隙），
    // 一并归入相邻的填海项，成陆前同样是海面。主要与外海相接的小岛（如东京的旧台场炮台）不受影响
    const seen = new Uint8Array(FW * FH), comp = [], st = [];
    for (let i0 = 0; i0 < FW * FH; i0++) {
      if (w0[i0] || mask[i0] || seen[i0]) continue;
      comp.length = 0; st.length = 0; st.push(i0); seen[i0] = 1;
      let big = false, edge = false, tR = 0, tM = 0;
      const touch = new Map();
      while (st.length) {
        const q = st.pop(); comp.push(q);
        if (comp.length > 200) big = true;
        const x = q % FW, y = (q / FW) | 0;
        if (x === 0 || y === 0 || x === FW - 1 || y === FH - 1) edge = true;
        const nb = [x > 0 ? q - 1 : -1, x < FW - 1 ? q + 1 : -1, y > 0 ? q - FW : -1, y < FH - 1 ? q + FW : -1];
        for (const n of nb) {
          if (n < 0) continue;
          if (mask[n]) { tR++; touch.set(mask[n], (touch.get(mask[n]) || 0) + 1); }
          else if (w0[n]) tM++;
          else if (!seen[n]) { seen[n] = 1; st.push(n); }
        }
      }
      if (big || edge || !tR || tR < 0.25 * (tR + tM)) continue;
      let id = 0, best = -1;
      touch.forEach(function (c, m) { if (c > best) { best = c; id = m; } });
      for (const q of comp) absorb(q, id);
    }
    // 旧跑道不是后来才形成的码头碎片：现代绿地与平滑吸收不能把历史上已有的跑道误算为待填海水面。
    const ap = D.airport, rw = ap && ap.runway, oldEnd = ap && ap.runwayExt && ap.runwayExt.end;
    if (rw && oldEnd) {
      const a = rw[0], b = oldEnd, dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
      for (let y = Math.max(0, Math.floor((Math.min(a[1], b[1]) - 0.5) * S)); y < Math.min(FH, Math.ceil((Math.max(a[1], b[1]) + 0.5) * S)); y++) {
        for (let x = Math.max(0, Math.floor((Math.min(a[0], b[0]) - 0.5) * S)); x < Math.min(FW, Math.ceil((Math.max(a[0], b[0]) + 0.5) * S)); x++) {
          const i = y * FW + x, px = (x + 0.5) / S, py = (y + 0.5) / S, t = ((px - a[0]) * dx + (py - a[1]) * dy) / len2;
          if (w0[i] || t < 0 || t > 1 || U.distToSeg(px, py, a[0], a[1], b[0], b[1]) > 0.5) continue;
          mask[i] = 0;
          for (const F of fields) if (F && x >= F.x0 && y >= F.y0 && x < F.x0 + F.bw && y < F.y0 + F.bh) {
            const q = (y - F.y0) * F.bw + x - F.x0; F.v[q] = Math.min(F.v[q], 0.45);
          }
        }
      }
    }
    list.forEach(function (r, k) {
      const F = fields[k];
      if (!F) { parts[k] = null; return; }
      parts[k] = Object.assign({ k: k }, contour(F.v, F.bw, F.bh, F.x0, F.y0, S, function (x, y) { return w0[(y + F.y0) * FW + x + F.x0]; }));
    });
    return this._rcg;
  };
  // 插值等值线（阈值 0.5）：采样点为子像素中心。填充为逐行合并的整格矩形加边界格多边形，岸线为线段；
  // 四角都是现代水面的格不出岸线（平滑场在水中的过渡只影响同色填充，不能画出海中的岸线）
  function contour(v, bw, bh, x0, y0, S, wet) {
    const fill = [], edge = [], T = 0.5;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    const X = function (x) { return (x0 + x + 0.5) / S; }, Y = function (y) { return (y0 + y + 0.5) / S; };
    for (let y = 0; y + 1 < bh; y++) {
      let run = -1;
      for (let x = 0; x + 1 <= bw; x++) {
        const full = x + 1 < bw && v[y * bw + x] >= T && v[y * bw + x + 1] >= T && v[(y + 1) * bw + x] >= T && v[(y + 1) * bw + x + 1] >= T;
        if (full) { if (run < 0) run = x; continue; }
        if (run >= 0) { fill.push(new Float32Array([X(run), Y(y), X(x), Y(y), X(x), Y(y + 1), X(run), Y(y + 1)])); run = -1; }
        if (x + 1 >= bw) break;
        const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]], val = c.map(function (p) { return v[p[1] * bw + p[0]]; });
        if (val.every(function (a) { return a < T; })) continue;
        const pts = [], cross = [];
        for (let e = 0; e < 4; e++) {
          const a = c[e], b = c[(e + 1) % 4], va = val[e], vb = val[(e + 1) % 4];
          if (va >= T) pts.push(X(a[0]), Y(a[1]));
          if ((va >= T) !== (vb >= T)) {
            const t = (T - va) / (vb - va), px = X(a[0] + (b[0] - a[0]) * t), py = Y(a[1] + (b[1] - a[1]) * t);
            pts.push(px, py); cross.push(px, py);
          }
        }
        if (pts.length >= 6) fill.push(new Float32Array(pts));
        if (!(wet(x, y) && wet(x + 1, y) && wet(x, y + 1) && wet(x + 1, y + 1))) for (let q = 0; q + 3 < cross.length; q += 4) edge.push(cross[q], cross[q + 1], cross[q + 2], cross[q + 3]);
      }
    }
    for (const p of fill) for (let q = 0; q < p.length; q += 2) { if (p[q] < bx0) bx0 = p[q]; if (p[q] > bx1) bx1 = p[q]; if (p[q + 1] < by0) by0 = p[q + 1]; if (p[q + 1] > by1) by1 = p[q + 1]; }
    return { fill: fill, edge: new Float32Array(edge), bbox: [bx0, by0, bx1, by1] };
  }
  // 尚未成陆的填海范围（平滑后的实际水面，供绘制与线路图使用）：要素格式同 Geo.water（rings 为多边形），另带岸线 edge
  City.prototype.reclaimWater = function () {
    if (!D.reclaim || !D.reclaim.length) return [];
    if (this._reclaimWater && this._reclaimWater.year === this.terrainYear) return this._reclaimWater.features;
    const g = this.reclaimGeom(), out = [], self = this;
    (D.reclaim || []).forEach(function (r, k) {
      if (r.year <= self.terrainYear) return;
      const p = g.parts[k]; if (!p) return;
      if (!p.feat) p.feat = { rings: p.fill.map(function (a) { return { outer: true, p: a }; }), bbox: p.bbox, edge: p.edge, k: k };
      out.push(p.feat);
    });
    this._reclaimWater = { year: this.terrainYear, features: out };
    return out;
  };
  // 水域栅格（值为水体序号：面 1…，线 30001…，尚未填海的海域 60001…）、有符号距离场与每格陆地比例
  City.prototype.buildWater = function () {
    const Geo = CM.Geo, W = this.W, H = this.H, N = this.N, FW = this.FW, FH = this.FH;
    const wm = new Uint16Array(FW * FH);
    Geo.fill(wm, FW, FH, FS, Geo.water, function (f, i) { return i + 1; });
    Geo.waterLines.forEach(function (l, i) { Geo.stroke(wm, FW, FH, FS, l.p, Math.max(l.w / 2, 0.025), 30001 + i); });
    if (!this.landMax) { const cov0 = Geo.coverage(wm, FW, FS, W, H); this.landMax = new Float32Array(N); for (let c = 0; c < N; c++) this.landMax[c] = 1 - cov0[c]; }   // 现代陆地（含全部填海）
    // 尚未成陆的填海范围按平滑后的实际水面（reclaimGeom）计入
    if ((D.reclaim || []).some((r) => r.year > this.terrainYear)) {
      const rm = this.reclaimGeom().mask, rc = D.reclaim;
      for (let i = 0; i < rm.length; i++) if (rm[i] && !wm[i] && rc[rm[i] - 60001].year > this.terrainYear) wm[i] = rm[i];
    }
    this.wmask = wm;
    this.wsdf = Geo.sdf(wm, FW, FH);
    const wcov = Geo.coverage(wm, FW, FS, W, H);
    this.landFrac = new Float32Array(N); this.waterD = new Float32Array(N);
    for (let c = 0; c < N; c++) { this.landFrac[c] = 1 - wcov[c]; this.waterD[c] = this.waterDistAt(c % W + 0.5, ((c / W) | 0) + 0.5); }
    // v4.18 大图加载优化：跨水标记（edgeBlock）的快速通路。
    // 图幅里的格子边有约 4·W·H 条（滁州 794×620 = 197 万条），以前每条边都要在 4 倍超采样的水域栅格上采样十几次，
    // 大图上仅这一步就要 3.6 秒、占「生成城市与道路」的一半。这里先把「本格有水」的格子按 2 格半径膨胀一遍，
    // 边的两端都不在膨胀范围里就直接判为陆地——采样点全都落在这两个格的邻域内，结论与逐点采样完全一致，
    // 只是绝大多数陆地边省掉了十几次水域查询。填海（applyReclaim → buildWater）时随水面一起重算。
    const near = this.wNear || (this.wNear = new Uint8Array(N)), tmp = this._wNearTmp || (this._wNearTmp = new Uint8Array(N));
    for (let c = 0; c < N; c++) near[c] = wcov[c] > 0 ? 1 : 0;
    const R = 2;
    for (let j = 0; j < H; j++) {   // 横向膨胀
      const b = j * W; let cnt = 0;
      for (let i = 0; i <= R && i < W; i++) cnt += near[b + i];
      for (let i = 0; i < W; i++) {
        tmp[b + i] = cnt ? 1 : 0;
        if (i + R + 1 < W) cnt += near[b + i + R + 1];
        if (i - R >= 0) cnt -= near[b + i - R];
      }
    }
    for (let i = 0; i < W; i++) {   // 纵向膨胀
      let cnt = 0;
      for (let j = 0; j <= R && j < H; j++) cnt += tmp[j * W + i];
      for (let j = 0; j < H; j++) {
        near[j * W + i] = cnt ? 1 : 0;
        if (j + R + 1 < H) cnt += tmp[(j + R + 1) * W + i];
        if (j - R >= 0) cnt -= tmp[(j - R) * W + i];
      }
    }
  };
  // 运营中的机场范围（数据中的 airport 区域，关闭前）
  City.prototype.isAirportCell = function (c, year) {
    if (!D.airport || year > D.airport.closeYear) return false;   // 关闭当年由 game.js 按月份统一转为普通用地
    const rg = this.regions[this.region[c]];
    return !!rg && rg.id === 'airport';
  };
  // 系统填海：到达年份的填海土地成陆。更新水域、陆地比例、建筑避让、道路跨水标记与新土地的用地；
  // keepLu 为读档恢复时使用（用地等已从存档恢复，只重建地形）。返回本次成陆的填海项
  City.prototype.applyReclaim = function (year, keepLu) {
    const list = (D.reclaim || []).filter((r) => r.year > this.terrainYear && r.year <= year);
    if (year > this.terrainYear) this.terrainYear = year;
    if (!list.length) return list;
    const N = this.N, FW = this.FW, BW = this.BW, BH = this.BH, Geo = CM.Geo, old = this.landFrac;
    this._lkPrevMask = this._lk ? this._lk.mask : null;
    this.buildWater();
    this.terrainVer++;
    const fresh = new Set();
    for (let c = 0; c < N; c++) {
      if (old[c] === this.landFrac[c]) continue;
      this.dirty.add(c);
      if (this.landFrac[c] < 0.5) continue;
      // 风景区内成陆的格与开局时一样作为山林保护（不能留作“陆地上的水域”）
      if (this.regions[this.region[c]].scenic) { if (this.lu[c] === LU.WATER) { this.plan[c] = LU.HILL; this.lu[c] = LU.HILL; fresh.add(c); } continue; }
      // 整体保留为绿地 / 乐园的区域（如竹篙湾迪士尼乐园，v2.2）：成陆后为公园用地，不分配普通住宅与就业
      if (this.regions[this.region[c]].park) { this.plan[c] = LU.PARK; if (this.lu[c] === LU.WATER) { this.lu[c] = LU.PARK; this.isPark[c] = 1; fresh.add(c); } continue; }
      if (this.plan[c] === LU.WATER) this.plan[c] = this.planFor(c);
      // 读档时（keepLu）用地已恢复，通常不会再有“陆地上的水域用地”；若填海年份在新版数据中提前，这里同样补成陆地
      if (this.lu[c] === LU.WATER) { this.lu[c] = this.isAirportCell(c, year) ? LU.AIRPORT : LU.RURAL; fresh.add(c); }   // 机场范围内的填海（如启德跑道延长）成为机场用地
    }
    // 已落成地标场地内刚成陆的格同样受保护（不会变成普通农田再被开发）
    if (fresh.size) for (let k = 0; k < D.landmarks.length; k++) if (this.landmarkOn[k]) this.protectLandmark(k, fresh);
    // 建筑避让：已成陆处去掉水域标记，补上街道
    const wm = this.wmask, bm = this.bmask;
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) { const i = y * BW + x; if (bm[i] === 3 && !wm[((y >> 1) * FW) + (x >> 1)]) bm[i] = 0; }
    const free = function (v) { return v === 0; };
    for (const r of list) for (const k of Geo.query(Geo.streetBk, r._f.bbox[0], r._f.bbox[1], r._f.bbox[2], r._f.bbox[3])) Geo.stroke(bm, BW, BH, BS, Geo.streets[k].p, 0.035, 1, free);
    // 道路格网的跨水标记：只重算本次填海范围附近的边（v2.9 性能）。跨水标记只取决于边两端附近的水面，
    // 填海只改变范围内的水面，范围外 3 格以上的边结果不变；以前每次填海都重算全图十几万条边
    const bx = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of list) { const b = r._f && r._f.bbox; if (!b) { bx[0] = -Infinity; bx[1] = -Infinity; bx[2] = Infinity; bx[3] = Infinity; break; } bx[0] = Math.min(bx[0], b[0]); bx[1] = Math.min(bx[1], b[1]); bx[2] = Math.max(bx[2], b[2]); bx[3] = Math.max(bx[3], b[3]); }
    const VW = this.VW, x0 = bx[0] - 3, y0 = bx[1] - 3, x1 = bx[2] + 3, y1 = bx[3] + 3;
    for (let e = 0; e < this.eBlock.length; e++) {
      const uv = this.edgeVerts(e), ax = uv[0] % VW, ay = (uv[0] / VW) | 0;
      if (ax < x0 || ax > x1 || ay < y0 || ay > y1) continue;
      this.eBlock[e] = this.edgeBlock(e);
    }
    // 新土地可能把隔开的片区连起来（v2.2 可建设范围按格计算）：范围有变化的格重画
    const prevLock = this._lkPrevMask;
    if (prevLock) { const now = this.lockState().mask; for (let c = 0; c < N; c++) if (prevLock[c] !== now[c]) this.dirty.add(c); }
    this.version++; this.geoVer++;
    return list;
  };
  // 格网边的跨水标记：0 陆地；1 跨越现代水面（快速路、主干道可作为桥梁通行）；
  // 2 位于尚未填海成陆的海面（v2.1）：任何道路都不通行，车辆与行人不会出现在填海前的海上
  City.prototype.edgeBlock = function (e) {
    // 顶点下标直接算，不再走 edgeVerts（它每次返回一个新数组，大图上 200 万条边就是 200 万次分配）
    const W = this.W, VW = this.VW;
    let ax, ay, bx, by;
    if (e < this.eOff[1]) { const j = (e / W) | 0, i = e % W; ax = i; ay = j; bx = i + 1; by = j; }
    else if (e < this.eOff[2]) { const k = e - this.eOff[1], j = (k / VW) | 0, i = k % VW; ax = i; ay = j; bx = i; by = j + 1; }
    else if (e < this.eOff[3]) { const k = e - this.eOff[2], j = (k / W) | 0, i = k % W; ax = i; ay = j; bx = i + 1; by = j + 1; }
    else { const k = e - this.eOff[3], j = (k / W) | 0, i = k % W; ax = i + 1; ay = j; bx = i; by = j + 1; }
    const near = this.wNear;
    if (near) {   // 两端格都不在「有水」的 2 格邻域里：这条边一定在陆地内部
      const H = this.H;
      const c1 = (ay < H ? ay : H - 1) * W + (ax < W ? ax : W - 1), c2 = (by < H ? by : H - 1) * W + (bx < W ? bx : W - 1);
      if (!near[c1] && !near[c2]) return 0;
    }
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (this.waterAt(mx, my) > 60000) return 2;
    return this.waterDistAt(mx, my) < 0.08 || this.crossesRiver(ax, ay, bx, by) ? 1 : 0;
  };

  // 真实地理：水域、绿地、林地、区域（确定性，不随存档保存）
  City.prototype.buildTerrain = function () {
    const Geo = CM.Geo.init(), W = this.W, H = this.H, N = this.N;
    const FW = W * FS, FH = H * FS;
    this.FS = FS; this.FW = FW; this.FH = FH;
    this.buildWater();
    const wm = this.wmask;    // 公园与林地覆盖率
    const pm = new Uint8Array(FW * FH);
    Geo.fill(pm, FW, FH, FS, Geo.parks);
    this.parkCov = Geo.coverage(pm, FW, FS, W, H);
    const wd = new Uint8Array(FW * FH);
    Geo.fill(wd, FW, FH, FS, Geo.woods);
    Geo.fill(wd, FW, FH, FS, Geo.reserves);
    this.wood = Geo.coverage(wd, FW, FS, W, H);
    // 区域：风景区（真实保护区/公园范围）→ 街道 → 所属区 → 外围
    const self = this, regions = this.regions, NONE = 255;
    const rr = new Uint8Array(N).fill(NONE);
    const fillCells = function (feats, k) {
      if (!feats.length) return;
      const tmp = new Uint8Array(N);
      Geo.fill(tmp, W, H, 1, feats);
      for (let c = 0; c < N; c++) if (tmp[c] && rr[c] === NONE) rr[c] = k;
    };
    const polyFeats = function (poly) {
      const polys = typeof poly[0][0] === 'number' ? [poly] : poly;
      return polys.map(function (pl) { const p = new Float32Array([].concat.apply([], pl)); return { rings: [{ outer: true, p: p }], bbox: Geo.bbox(p) }; });
    };
    const fillPoly = function (poly, k) { fillCells(polyFeats(poly), k); };
    const nameOf = function (name) { return (name || '').normalize('NFC'); };
    const hasName = function (f, name) { return nameOf(f.name) === nameOf(name); };
    const streetOf = new Map(), distOf = new Map(), withinK = [];
    regions.forEach(function (rg, k) {
      if (rg.geo) {
        // 风景区 / 公园范围，或按行政界线整体划定（geo.admin：嵌在区里的风景区、开发区等，按区域顺序优先于街道与区）
        const list = rg.geo.reserve ? Geo.reserves.filter(function (f) { return hasName(f, rg.geo.reserve); }) : rg.geo.admin ? Geo.admin.filter(function (f) { return hasName(f, rg.geo.admin); }) : rg.geo.wood ? Geo.woods.filter(function (f) { return hasName(f, rg.geo.wood); }) : Geo.parks.filter(function (f) { return hasName(f, rg.geo.park); });
        fillCells(list, k);
      }
      // 山地风景区按林地覆盖率划定（如香港郊野公园、重庆平行岭谷的山体），woodMin 为最低林地覆盖率
      if (rg.woodMin) {
        let inn = null, pin = null;
        if (rg.woodIn) { inn = new Uint8Array(N); Geo.fill(inn, W, H, 1, Geo.admin.filter(function (f) { return (f.level === 6 || f.level === 7) && rg.woodIn.some(function (nm) { return hasName(f, nm); }); })); }
        if (rg.woodPoly) { pin = new Uint8Array(N); Geo.fill(pin, W, H, 1, polyFeats(rg.woodPoly)); }
        for (let c = 0; c < N; c++) if (rr[c] === NONE && (!inn || inn[c]) && (!pin || pin[c]) && self.wood[c] >= rg.woodMin && self.landMax[c] >= 0.5) rr[c] = k;
      }
      // 显式多边形（格坐标），可为多个：[[x, y], …] 或 [[[x, y], …], …]；late 的多边形放到街道与区之后
      if (rg.poly && !rg.late) fillPoly(rg.poly, k);
      if (rg.within) { withinK.push(k); return; }
      for (const s of rg.streets || []) if (!streetOf.has(nameOf(s))) streetOf.set(nameOf(s), k);
      for (const s of rg.district || []) if (!distOf.has(nameOf(s))) distOf.set(nameOf(s), k);
    });
    for (const k of withinK) {
      const rg = regions[k], streets = new Set((rg.streets || []).map(nameOf)), districts = new Set((rg.district || []).map(nameOf));
      const windowMask = new Uint8Array(N), adminMask = new Uint8Array(N);
      Geo.fill(windowMask, W, H, 1, polyFeats(rg.within));
      Geo.fill(adminMask, W, H, 1, Geo.admin.filter(function (f) { return f.level === 8 ? streets.has(nameOf(f.name)) : (f.level === 6 || f.level === 7) && districts.has(nameOf(f.name)); }));
      for (let c = 0; c < N; c++) if (rr[c] === NONE && windowMask[c] && adminMask[c]) rr[c] = k;
    }
    for (const f of Geo.admin) if (f.level === 8 && streetOf.has(nameOf(f.name))) fillCells([f], streetOf.get(nameOf(f.name)));
    for (const f of Geo.admin) if ((f.level === 6 || f.level === 7) && distOf.has(nameOf(f.name))) fillCells([f], distOf.get(nameOf(f.name)));   // 区（东京特别区为 7 级）
    regions.forEach(function (rg, k) { if (rg.poly && rg.late) fillPoly(rg.poly, k); });
    // 种子划片（v3.0）：数据没有区一级边界的城市（开罗只有省界），其余未划定的格归最近的种子片区（seed 格坐标，seedW 放大或缩小范围）；
    // 写了 seedIn 的种子只认这几个一级行政区里的格，尼罗河两岸分属两省时不会越河划片
    const seeds = [];
    regions.forEach(function (rg, k) { if (rg.seed) seeds.push({ k: k, x: rg.seed[0], y: rg.seed[1], w: rg.seedW || 1, inn: rg.seedIn || null }); });
    if (seeds.length) {
      const adm = new Int16Array(N).fill(-1), anames = [];
      Geo.admin.filter(function (f) { return f.level === 6 || f.level === 7; }).forEach(function (f) {
        let a = anames.indexOf(f.name); if (a < 0) { a = anames.length; anames.push(f.name); }
        const tmp = new Uint8Array(N); Geo.fill(tmp, W, H, 1, [f]);
        for (let c = 0; c < N; c++) if (tmp[c] && adm[c] < 0) adm[c] = a;
      });
      for (const s of seeds) s.ai = s.inn ? s.inn.map(function (n) { return anames.indexOf(n); }) : null;
      for (let c = 0; c < N; c++) {
        if (rr[c] !== NONE) continue;
        const x = c % W + 0.5, y = ((c / W) | 0) + 0.5; let best = Infinity, bk = -1;
        for (const s of seeds) { if (s.ai && s.ai.indexOf(adm[c]) < 0) continue; const d = ((x - s.x) * (x - s.x) + (y - s.y) * (y - s.y)) / (s.w * s.w); if (d < best) { best = d; bk = s.k; } }
        if (bk >= 0) rr[c] = bk;
      }
    }
    const def = regions.length - 1;
    this.region = new Uint8Array(N);
    for (let c = 0; c < N; c++) this.region[c] = rr[c] === NONE ? def : rr[c];
    this.mergeRegionFragments();
    this.twinOutside();
    this.buildHeritage();
    // 区域中心（标注与定位用）与范围
    const sx = new Float64Array(regions.length), sy = new Float64Array(regions.length), sn = new Float64Array(regions.length);
    const bb = regions.map(function () { return [1e9, 1e9, -1e9, -1e9]; });
    const LM = this.landMax;   // 区域范围与标注按现代陆地（含之后的填海）计算
    for (let c = 0; c < N; c++) {
      if (LM[c] < 0.5) continue;
      const k = this.region[c], i = c % W, j = (c / W) | 0;
      sx[k] += i + 0.5; sy[k] += j + 0.5; sn[k]++;
      const b = bb[k]; if (i < b[0]) b[0] = i; if (j < b[1]) b[1] = j; if (i + 1 > b[2]) b[2] = i + 1; if (j + 1 > b[3]) b[3] = j + 1;
    }
    const rcX = new Float64Array(regions.length), rcY = new Float64Array(regions.length);
    const bestD = new Float64Array(regions.length).fill(Infinity);
    const bxArr = new Float64Array(regions.length), byArr = new Float64Array(regions.length);
    for (let k = 0; k < regions.length; k++) {
      rcX[k] = sn[k] ? sx[k] / sn[k] : W / 2;
      rcY[k] = sn[k] ? sy[k] / sn[k] : H / 2;
      bxArr[k] = rcX[k]; byArr[k] = rcY[k];
    }
    for (let c = 0; c < N; c++) {
      if (LM[c] < 0.5) continue;
      const k = self.region[c], px = c % W + 0.5, py = ((c / W) | 0) + 0.5;
      const dx = px - rcX[k], dy = py - rcY[k], d2 = dx * dx + dy * dy;
      if (d2 < bestD[k]) { bestD[k] = d2; bxArr[k] = px; byArr[k] = py; }
    }
    regions.forEach(function (rg, k) {
      // 标注点取离质心最近的本区域格，避免落在别的区域上
      rg.cx = bxArr[k]; rg.cy = byArr[k]; rg.bbox = bb[k]; rg.cells = sn[k];
    });
    const ak = regions.findIndex(function (r) { return r.id === 'airport'; });
    this.airportBox = D.airport && ak >= 0 && sn[ak] ? regions[ak].bbox : null;
    // 区名标注位置：所列街道的质心
    // 区名标注位置（v3.3）：[名称, [街道/镇名...]] 取所列范围的质心；
    // [名称, [x, y]] 直接给格坐标——乡镇的范围多边形往往狭长，质心会落在镇域中间而不是镇区上
    this.districtLabels = (D.districtLabels || []).map(function (dl) {
      if (Array.isArray(dl[1]) && dl[1].length === 2 && typeof dl[1][0] === 'number') return [dl[0], dl[1][0], dl[1][1]];
      const feats = Geo.admin.filter(function (f) { return dl[1].indexOf(f.name) >= 0; });
      if (!feats.length) return null;
      const tmp = new Uint8Array(N); Geo.fill(tmp, W, H, 1, feats);
      let x = 0, y = 0, n = 0;
      for (let c = 0; c < N; c++) if (tmp[c] && self.landFrac[c] >= 0.5) { x += c % W + 0.5; y += ((c / W) | 0) + 0.5; n++; }
      return n ? [dl[0], x / n, y / n] : null;
    }).filter(Boolean);
    // 建筑避让栅格：水域、道路、铁路处不放建筑（1 支路，2 干道/铁路，3 水域）
    const BW = W * BS, BH = H * BS;
    this.BS = BS; this.BW = BW; this.BH = BH;
    const bm = new Uint8Array(BW * BH);
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) if (wm[((y >> 1) * FW) + (x >> 1)]) bm[y * BW + x] = 3;
    const free = function (v) { return v === 0; }, notWater = function (v) { return v < 2; };
    for (const s of Geo.streets) Geo.stroke(bm, BW, BH, BS, s.p, 0.035, 1, free);
    for (const r of Geo.rail) if (!(r.flags & 2)) Geo.stroke(bm, BW, BH, BS, r.p, 0.07, 2, notWater);
    this.bmask = bm;
  };

  // 有符号水域距离（格）：陆地为正，水面为负
  City.prototype.waterDistAt = function (x, y) {
    const S = this.FS, FW = this.FW, FH = this.FH, d = this.wsdf;
    let fx = x * S - 0.5, fy = y * S - 0.5;
    if (fx < 0) fx = 0; if (fy < 0) fy = 0; if (fx > FW - 1.001) fx = FW - 1.001; if (fy > FH - 1.001) fy = FH - 1.001;
    const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * FW + i;
    const a = d[k] * (1 - u) + d[k + 1] * u, b = d[k + FW] * (1 - u) + d[k + FW + 1] * u;
    return (a * (1 - v) + b * v) / S;
  };
  City.prototype.waterAt = function (x, y) {
    const i = Math.floor(x * this.FS), j = Math.floor(y * this.FS);
    if (i < 0 || j < 0 || i >= this.FW || j >= this.FH) return 0;
    return this.wmask[j * this.FW + i];
  };
  // 窄河道（v2.7 玩家反馈）：只画成线的溪流、水渠、小河（约 12–22 m 宽），附近约 75 m 内没有湖面、河面和海。
  // 水域栅格比这些线粗，紧挨河道的陆地也会被当成水面；地下车站可以从下面过、高架车站可以跨过去
  City.prototype.narrowWaterAt = function (x, y) {
    let line = false;
    for (let r = 0; r <= 0.3001; r += 0.1) for (let a = 0; a < (r ? 12 : 1); a++) {
      const t = a / 12 * Math.PI * 2, id = this.waterAt(x + Math.cos(t) * r, y + Math.sin(t) * r);
      if (!id) continue;
      if (id <= 30000 || id > 60000) return false;
      line = true;
    }
    return line;
  };
  City.prototype.crossesRiver = function (ax, ay, bx, by) {
    const L = U.dist(ax, ay, bx, by), n = Math.max(1, Math.ceil(L * this.FS));
    for (let k = 0; k <= n; k++) { const t = k / n; if (this.waterAt(ax + (bx - ax) * t, ay + (by - ay) * t)) return true; }
    return false;
  };
  // seaZones（v2.8）：同一片海面在不同水域有不同的名字
  function seaZone(x, y) {
    for (const z of D.seaZones || []) { let ins = false; for (let i = 0, j = z.poly.length - 1; i < z.poly.length; j = i++) { const a = z.poly[i], b = z.poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } if (ins) return z.name; }
    return null;
  }
  // 某处水体的名称：没有名字的水面算作本城主要河流；没有名字的小河道（只画成线）先找附近有名字的水体，找不到就叫「河道」
  //（v2.7 玩家反馈：北京什刹海旁的无名小河被说成「永定河」）
  City.prototype.riverNameAt = function (x, y) {
    const Geo = CM.Geo;
    let line = false;
    for (let r = 0; r <= 8; r++) {
      for (let a = 0; a < (r ? 16 : 1); a++) {
        const t = a / 16 * Math.PI * 2, id = this.waterAt(x + Math.cos(t) * r / this.FS, y + Math.sin(t) * r / this.FS);
        if (!id) continue;
        if (id > 60000) { const rc = (D.reclaim || [])[id - 60001]; return (rc && rc.sea) || D.seaName || D.riverName || '海'; }
        const f = id > 30000 ? Geo.waterLines[id - 30001] : Geo.water[id - 1];
        if (f && f.name && f.name === D.seaName) { const z = seaZone(x, y); if (z) return z; }
        if (f && f.name) return f.name;
        if (f && id > 30000) { line = true; continue; }
        if (f) return D.riverName || '珠江';
      }
    }
    return line ? '河道' : (D.riverName || '珠江');
  };
  // 水体序号（水域栅格的值）本身的名称，没有名字时为空串；尚未填海的海域取填海项的海名或本城海名
  City.prototype.waterName = function (id, x, y) {
    if (id > 60000) { const rc = (D.reclaim || [])[id - 60001]; return (rc && rc.sea) || D.seaName || D.riverName || '海'; }
    const f = id > 30000 ? CM.Geo.waterLines[id - 30001] : CM.Geo.water[id - 1];
    if (!f || !f.name) return '';
    return (f.name === D.seaName && seaZone(x, y)) || f.name;
  };
  // 无名水面里最长的有名河道中心线（OSM 常把河名只标在河道中心线上，河面本身没有名字，如广州前航道、武汉长江）；按水体缓存
  const CENTER_NAME = new WeakMap();
  City.prototype.waterCenterName = function (id) {
    const Geo = CM.Geo, f = Geo.water[id - 1];
    if (!f || !f.bbox) return '';
    if (CENTER_NAME.has(f)) return CENTER_NAME.get(f);
    const bb = f.bbox, len = new Map();
    const inside = function (x, y) {
      let ins = false;
      for (const r of f.rings) { const p = r.p; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) ins = !ins; }
      return ins;
    };
    for (const l of Geo.waterLines) {
      if (!l.name || l.bbox[2] < bb[0] || l.bbox[0] > bb[2] || l.bbox[3] < bb[1] || l.bbox[1] > bb[3]) continue;
      const p = l.p;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const mx = (p[q] + p[q + 2]) / 2, my = (p[q + 1] + p[q + 3]) / 2;
        if (mx < bb[0] || mx > bb[2] || my < bb[1] || my > bb[3] || !inside(mx, my)) continue;
        len.set(l.name, (len.get(l.name) || 0) + Math.hypot(p[q + 2] - p[q], p[q + 3] - p[q + 1]));
      }
    }
    let best = '', bv = 0;
    len.forEach(function (v, nm) { if (v > bv) { bv = v; best = nm; } });
    CENTER_NAME.set(f, best);
    return best;
  };
  // 一段线位跨过的水体（v3.1）：沿线位约每 12 m 取一次水域栅格，连续的水面算一处跨越，返回 [{ name, m }]（m 为跨水长度，米）。
  // 名称只取这处实际经过的有名水体，按经过的长度取最多的一个：有名字的水面、海面与河道照名字计；无名水面被一条有名河道的中心线
  // 从中间穿过时算作该河道，否则算作这片水面里最长的有名河道中心线；都没有（鱼塘、明渠、无名河段）时名称为空，不当成本城主要水体
  //（v3.1：香港接管东铁红磡—罗湖后曾报「地铁首次跨越维多利亚港」，实际跨的是吐露港沿岸的无名水面和大埔河）
  City.prototype.waterCrossings = function (pts) {
    const Geo = CM.Geo, self = this, out = [], STEP = 0.05;
    let run = null;
    const close = function () {
      if (!run) return;
      const cnt = run.names;
      if (run.unnamed.size) {
        // 这处跨越穿过的有名河道中心线（几何相交；中心线在栅格里只有零星几格），多条时取栅格上经过最多的
        const P = run.p, bb = [1e9, 1e9, -1e9, -1e9];
        for (let q = 0; q < P.length; q += 2) { bb[0] = Math.min(bb[0], P[q]); bb[1] = Math.min(bb[1], P[q + 1]); bb[2] = Math.max(bb[2], P[q]); bb[3] = Math.max(bb[3], P[q + 1]); }
        let cl = '', cv = -1;
        for (const l of Geo.waterLines) {
          if (!l.name || l.bbox[2] < bb[0] || l.bbox[0] > bb[2] || l.bbox[3] < bb[1] || l.bbox[1] > bb[3] || (cnt.get(l.name) || 0) <= cv) continue;
          const p = l.p;
          let hit = false;
          for (let q = 0; q + 3 < p.length && !hit; q += 2) for (let r = 0; r + 3 < P.length; r += 2) if (segT(p[q], p[q + 1], p[q + 2], p[q + 3], P[r], P[r + 1], P[r + 2], P[r + 3]) >= 0) { hit = true; break; }
          if (hit) { cl = l.name; cv = cnt.get(l.name) || 0; }
        }
        run.unnamed.forEach(function (length, id) {
          const name = cl || self.waterCenterName(id);
          if (name) cnt.set(name, (cnt.get(name) || 0) + length);
        });
      }
      let best = '', bv = 0;
      cnt.forEach(function (v, nm) { if (!best || v > bv + 1e-9 || (Math.abs(v - bv) <= 1e-9 && nm < best)) { bv = v; best = nm; } });
      out.push({ name: best, m: run.len * CFG.CELL_M });
      run = null;
    };
    for (let i = 0; i + 1 < pts.length; i++) {
      const ax = pts[i][0], ay = pts[i][1], dx = pts[i + 1][0] - ax, dy = pts[i + 1][1] - ay, L = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(L / STEP));
      if (!L) continue;
      const length = L / n;
      for (let k = 0; k < n; k++) {
        const x = ax + dx * (k + 0.5) / n, y = ay + dy * (k + 0.5) / n, id = this.waterAt(x, y);
        if (!id) { close(); continue; }
        if (!run) run = { len: 0, names: new Map(), unnamed: new Map(), p: [] };
        run.len += length; run.p.push(x, y);
        const name = this.waterName(id, x, y);
        if (name) run.names.set(name, (run.names.get(name) || 0) + length);
        else if (id <= 30000) run.unnamed.set(id, (run.unnamed.get(id) || 0) + length);
      }
    }
    close();
    return out;
  };

  // 车站详情指向步行图里的最近路段。只有该路段有已记录的道路名时才显示名称。
  City.prototype.nearestWalk = function (x, y, maxCells) {
    const walk = this.walk; if (!walk) return null;
    const VW = this.VW, x0 = Math.max(0, Math.floor(x - maxCells)), x1 = Math.min(this.W, Math.ceil(x + maxCells));
    const y0 = Math.max(0, Math.floor(y - maxCells)), y1 = Math.min(this.H, Math.ceil(y + maxCells));
    let best = null, bd = maxCells;
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const v = j * VW + i;
        for (let k = walk.start[v]; k < walk.start[v + 1]; k++) {
          const w = walk.to[k]; if (w <= v) continue;
          const px = this.vx[w], py = this.vy[w];
          const d = U.distToSeg(x, y, this.vx[v], this.vy[v], px, py);
          if (d > bd) continue;
          const edge = this.edgeBetween(i, j, w % VW, Math.floor(w / VW));
          const name = this.roadNames[this.eName[edge]] || null;
          if (d === bd && best && (best.name || !name)) continue;
          const t = U._t;
          bd = d;
          best = { x: this.vx[v] + (px - this.vx[v]) * t, y: this.vy[v] + (py - this.vy[v]) * t, m: d * CFG.CELL_M, name: name };
        }
      }
    }
    return best;
  };
  // r 格内离某点最近的道路（ok 筛选道路组），返回贴到线形上的点、路名与等级
  City.prototype.roadNear = function (x, y, r, ok) {
    let best = null, bd = r;
    for (const gr of this.roadGroups || []) {
      const b = gr.bbox; if (!b || x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r || (ok && !ok(gr))) continue;
      for (const p of gr.ways) for (let k = 0; k + 3 < p.length; k += 2) {
        const d = U.distToSeg(x, y, p[k], p[k + 1], p[k + 2], p[k + 3]);
        if (d < bd) { const t = U._t; bd = d; best = { x: p[k] + (p[k + 2] - p[k]) * t, y: p[k + 1] + (p[k + 3] - p[k + 1]) * t, name: gr.name || null, cls: gr.cls, d: d }; }
      }
    }
    return best;
  };

  // 地标场地：旋转矩形（米）内的格
  City.prototype.landmarkCells = function (lm) {
    const out = [], hw = lm.w / 2 / CFG.CELL_M, hd = lm.d / 2 / CFG.CELL_M, a = (lm.rot || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const R = Math.hypot(hw, hd) + 1;
    for (let j = Math.floor(lm.y - R); j <= Math.ceil(lm.y + R); j++) for (let i = Math.floor(lm.x - R); i <= Math.ceil(lm.x + R); i++) {
      if (i < 0 || j < 0 || i >= this.W || j >= this.H) continue;
      const dx = i + 0.5 - lm.x, dy = j + 0.5 - lm.y, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
      if (Math.abs(u) <= hw + 0.15 && Math.abs(v) <= hd + 0.15) out.push(j * this.W + i);
    }
    const c0 = this.cellAt(lm.x, lm.y);
    if (c0 >= 0 && out.indexOf(c0) < 0) out.push(c0);
    return out;
  };
  // 点是否在地标的真实场地范围内（不含格的粗略误差）
  City.prototype.inLandmarkSite = function (k, x, y) {
    const lm = D.landmarks[k]; if (!lm) return false;
    const a = (lm.rot || 0) * Math.PI / 180, dx = x - lm.x, dy = y - lm.y;
    const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(u) <= lm.w / 2 / CFG.CELL_M && Math.abs(v) <= lm.d / 2 / CFG.CELL_M;
  };
  // 地标按落成年份出现；建在填海土地上的地标要等场地成陆（中心所在格为陆地）后才出现
  // 可建设范围（v2.2）：未开放区域连成一整块，不出现飞地，也不在已开放城区里夹着未开放的小块——
  //  · 区域开放（regionOpen）决定城市开发；可以建设地铁的范围按格计算。自由建造开启「解锁全图」时，境外等永不开放的区域以外都算开放；
  //  · 从开局城区（开局即开放的区域里最大的一片）出发，与之连成一片的格可以建设；隔着 2.5 km 以内的江面、海湾算相连；
  //  · 风景区随所在区域，运营中的机场（交通枢纽）随连片范围；与连片城区隔开的已开放区域（远处的新市镇等）暂不能建设，连通后即可建设；
  //  · 被可建设范围完全包围的未开放小块（未迁走的水厂、运营中的旧机场等规划用地）可以建设，城市开发仍按参考年份进行。
  // 结果按区域开放状态缓存：mask 为 1 的陆地格不能建设；year 为按参考年份推演的预计开放年份（0 为不开放）
  const LOCK_BRIDGE = 10;
  City.prototype.lockMaskFor = function (open, scratch) {
    const W = this.W, H = this.H, N = this.N, reg = this.region, R = this.regions, LF = this.landFrac, host = this.scenicHost, y0 = CFG.START.y;
    const air = !!(D.airport && D.airport.buildable);
    const sc = scratch || {
      el: new Uint8Array(N), seed: new Uint8Array(N), vis: new Uint8Array(N),
      comp: new Int32Array(N), out: new Uint8Array(N), q: new Int32Array(N),
      wrGen: new Uint16Array(N), wrDist: new Uint8Array(N), gen: 0, lockReg: null
    };
    const el = sc.el, seed = sc.seed, vis = sc.vis, comp = sc.comp, out = sc.out, q = sc.q, wrGen = sc.wrGen, wrDist = sc.wrDist;
    let lockReg = sc.lockReg;
    if (!lockReg) {
      lockReg = sc.lockReg = new Uint8Array(N);
      for (let c = 0; c < N; c++) { const k0 = reg[c]; lockReg[c] = R[k0].scenic && host && host[c] !== 255 ? host[c] : k0; }
    }
    el.fill(0); seed.fill(0); vis.fill(0); comp.fill(-1); out.fill(0);
    for (let c = 0; c < N; c++) {
      if (LF[c] < 0.5) continue;
      const k0 = reg[c], k = lockReg[c], rg = R[k];
      if (rg.scenic) continue;
      const hub = rg.hub || (air && rg.id === 'airport');
      if (open[k] || hub) el[c] = 1;
      if (!R[k0].scenic && !hub && rg.open != null && rg.open <= y0) seed[c] = 1;
    }
    // 广度优先：陆地格按 pass 通行，水面最多连续跨越 LOCK_BRIDGE 格（wrGen + wrDist 记当前遍历的最短跨越格数，免除每次清空全图）
    const bfsEl = function (s0) {
      let gen = ++sc.gen;
      if (gen >= 65535) { wrGen.fill(0); gen = sc.gen = 1; }
      let head = 0, tail = 1;
      q[0] = s0; vis[s0] = 1;
      while (head < tail) {
        const c = q[head++], i = c % W, r = LF[c] >= 0.5 ? 0 : (wrGen[c] === gen ? wrDist[c] : 0);
        if (i > 0) {
          const v = c - 1;
          if (LF[v] >= 0.5) { if (!vis[v] && el[v]) { vis[v] = 1; q[tail++] = v; } }
          else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
        }
        if (i + 1 < W) {
          const v = c + 1;
          if (LF[v] >= 0.5) { if (!vis[v] && el[v]) { vis[v] = 1; q[tail++] = v; } }
          else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
        }
        if (c >= W) {
          const v = c - W;
          if (LF[v] >= 0.5) { if (!vis[v] && el[v]) { vis[v] = 1; q[tail++] = v; } }
          else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
        }
        if (c + W < N) {
          const v = c + W;
          if (LF[v] >= 0.5) { if (!vis[v] && el[v]) { vis[v] = 1; q[tail++] = v; } }
          else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
        }
      }
      return tail;
    };
    // 连片：从开局城区里种子格最多的一片出发（双城/多城模式各城市各自保留自身最大的开局连片）
    const multi = (D.multiCity && Array.isArray(D.multiCity.ids) && D.multiCity.ids.length > 1) ? D.multiCity
      : (D.dualCity && Array.isArray(D.dualCity.ids) && D.dualCity.ids.length > 1 ? D.dualCity : null);
    const dualIds = multi ? multi.ids : null;
    const bestByAcc = dualIds ? {} : null;
    let best = -1, bestN = 0, id = 0;
    for (let passIdx = 0; passIdx < 2; passIdx++) {
      const useSeed = passIdx === 0;
      for (let s = 0; s < N; s++) {
        if (!el[s] || vis[s] || (useSeed && !seed[s])) continue;
        const tail = bfsEl(s);
        let ns = 0; const accCnt = bestByAcc ? {} : null;
        for (let hi = 0; hi < tail; hi++) {
          const c = q[hi];
          if (LF[c] >= 0.5) {
            comp[c] = id;
            if (!useSeed || seed[c]) {
              ns++;
              if (accCnt) { const a = R[reg[c]].account || dualIds[0]; accCnt[a] = (accCnt[a] || 0) + 1; }
            }
          }
        }
        if (ns > bestN) { bestN = ns; best = id; }
        if (bestByAcc) {
          for (const a in accCnt) {
            if (!bestByAcc[a] || accCnt[a] > bestByAcc[a].n) bestByAcc[a] = { id: id, n: accCnt[a] };
          }
        }
        id++;
      }
      if (best >= 0) break;
    }
    // 旧存档兼容：已有车站所在的连片同样可以建设（见 keepLegacyOpen）
    const keepList = [];
    if (best >= 0) keepList.push(best);
    if (bestByAcc) for (const a in bestByAcc) keepList.push(bestByAcc[a].id);
    for (const c of this.legacySeeds || []) {
      if (el[c] && comp[c] < 0) {
        const tail = bfsEl(c);
        for (let hi = 0; hi < tail; hi++) { const v = q[hi]; if (LF[v] >= 0.5) comp[v] = id; }
        id++;
      }
      if (comp[c] >= 0) keepList.push(comp[c]);
    }
    // island（v2.9）：离城区较远的离岛片区，开放后自成一片可以建设（要修过海隧道才能接上线网）
    for (let c = 0; c < N; c++) {
      if (!el[c] || !R[reg[c]].island) continue;
      if (comp[c] < 0) {
        const tail = bfsEl(c);
        for (let hi = 0; hi < tail; hi++) { const v = q[hi]; if (LF[v] >= 0.5) comp[v] = id; }
        id++;
      }
      if (comp[c] >= 0) keepList.push(comp[c]);
    }
    const keepArr = new Uint8Array(Math.max(1, id));
    for (let i = 0; i < keepList.length; i++) if (keepList[i] >= 0) keepArr[keepList[i]] = 1;
    // 从地图边缘出发、不经过可建设范围能到达的未开放格属于外围的一整块；到达不了的是被包围的小块（可以建设）
    let gen = ++sc.gen;
    if (gen >= 65535) { wrGen.fill(0); gen = sc.gen = 1; }
    let head = 0, tail = 0;
    for (let c = 0; c < N; c++) {
      const i = c % W, j = (c / W) | 0; if (i && j && i < W - 1 && j < H - 1) continue;
      if (LF[c] >= 0.5) { const cp = comp[c]; if (cp < 0 || !keepArr[cp]) { out[c] = 1; q[tail++] = c; } }
      else { wrGen[c] = gen; wrDist[c] = 1; q[tail++] = c; }
    }
    while (head < tail) {
      const c = q[head++], i = c % W, r = LF[c] >= 0.5 ? 0 : (wrGen[c] === gen ? wrDist[c] : 0);
      if (i > 0) {
        const v = c - 1;
        if (LF[v] >= 0.5) { if (!out[v] && (comp[v] < 0 || !keepArr[comp[v]])) { out[v] = 1; q[tail++] = v; } }
        else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
      }
      if (i + 1 < W) {
        const v = c + 1;
        if (LF[v] >= 0.5) { if (!out[v] && (comp[v] < 0 || !keepArr[comp[v]])) { out[v] = 1; q[tail++] = v; } }
        else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
      }
      if (c >= W) {
        const v = c - W;
        if (LF[v] >= 0.5) { if (!out[v] && (comp[v] < 0 || !keepArr[comp[v]])) { out[v] = 1; q[tail++] = v; } }
        else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
      }
      if (c + W < N) {
        const v = c + W;
        if (LF[v] >= 0.5) { if (!out[v] && (comp[v] < 0 || !keepArr[comp[v]])) { out[v] = 1; q[tail++] = v; } }
        else if (r + 1 <= LOCK_BRIDGE && (wrGen[v] !== gen || r + 1 < wrDist[v])) { wrGen[v] = gen; wrDist[v] = r + 1; q[tail++] = v; }
      }
    }
    const mask = new Uint8Array(N);
    // 岛屿地图不豁免被包围的未开放片区。empty 表示开局空置：尚未开放的空置地也不享受豁免，按期开放或作为枢纽连通后可建设。
    for (let c = 0; c < N; c++) if (LF[c] >= 0.5 && (comp[c] < 0 || !keepArr[comp[c]]) && (out[c] || D.lockEnclaves || R[reg[c]].empty)) mask[c] = 1;
    return mask;
  };
  City.prototype.lockState = function () {
    const u = !!this.unlockAll, lk = this._lk;
    if (lk && lk.v === this.lockVer && lk.t === this.terrainVer && lk.u === u && lk.reg === this.region) return lk;
    const R = this.regions, n = R.length, N = this.N, open = new Uint8Array(n);
    for (let k = 0; k < n; k++) open[k] = this.regionOpen[k] || (u && R[k].open != null && !R[k].lockNote && !R[k].scenic) ? 1 : 0;
    const scratch = {
      el: new Uint8Array(N), seed: new Uint8Array(N), vis: new Uint8Array(N),
      comp: new Int32Array(N), out: new Uint8Array(N), q: new Int32Array(N),
      wrGen: new Uint16Array(N), wrDist: new Uint8Array(N), gen: 0, lockReg: null
    };
    const mask = this.lockMaskFor(open, scratch), year = new Uint16Array(N);
    // 预计开放年份：按尚未开放区域的参考年份依次推演（开放只会让可建设范围变大）
    const ys = Array.from(new Set(R.filter(function (rg, k) { return !open[k] && rg.open != null; }).map(function (rg) { return rg.open; }))).sort(function (a, b) { return a - b; });
    const sim = open.slice();
    for (const Y of ys) {
      for (let k = 0; k < n; k++) if (!sim[k] && R[k].open != null && R[k].open <= Y) sim[k] = 1;
      const m = this.lockMaskFor(sim, scratch);
      for (let c = 0; c < N; c++) if (mask[c] && !year[c] && !m[c]) year[c] = Y;
    }
    // 各区域的未开放部分：格数、可建设格数、标注点（离未开放部分质心最近的格）与最常见的预计开放年份
    const info = R.map(function () { return { n: 0, b: 0, sx: 0, sy: 0, years: new Map(), x: null, y: null, year: 0, bd: Infinity }; });
    const W = this.W, LF = this.landFrac, rk = scratch.lockReg;
    for (let c = 0; c < N; c++) {
      if (LF[c] < 0.5) continue;
      const f = info[rk[c]];
      if (!mask[c]) { f.b++; continue; }
      f.n++; f.sx += c % W + 0.5; f.sy += ((c / W) | 0) + 0.5; f.years.set(year[c], (f.years.get(year[c]) || 0) + 1);
    }
    for (const f of info) {
      if (!f.n) continue;
      let bn = 0; f.years.forEach(function (v, y) { if (v > bn) { bn = v; f.year = y; } });
      f.cx = f.sx / f.n; f.cy = f.sy / f.n;
    }
    // 标注点：一次遍历，各区域取离未开放部分质心最近的未开放格
    for (let c = 0; c < N; c++) {
      if (!mask[c]) continue;
      const f = info[rk[c]], x = c % W + 0.5, y = ((c / W) | 0) + 0.5, d = (x - f.cx) * (x - f.cx) + (y - f.cy) * (y - f.cy);
      if (d < f.bd) { f.bd = d; f.x = x; f.y = y; }
    }
    this._lk = { v: this.lockVer, t: this.terrainVer, u: u, reg: this.region, mask: mask, year: year, info: info };
    return this._lk;
  };
  // 旧存档兼容（v2.2）：区域开放年份调整、区域拆分或可建设范围改为按格计算后，旧存档里已有的车站与进行中任务的锚点
  // 不会落在未开放区域——所在区域随之开放，所在的连片保持可以建设。只处理落在不能建设的格上的车站与锚点
  // （规划用地、交通枢纽上的车站本就可以建设，重新载入不提前开放其区域）。任务锚点只在旧存档（没有 lockRule 标记）
  // 首次载入时处理并记下 legacy，之后每次载入沿用，不随重新载入变化。返回因此开放的区域
  City.prototype.keepLegacyOpen = function (net, tasks, y, m) {
    const self = this, seeds = [], opened = [], mask = this.lockState().mask;
    const openAt = function (x, y0) {
      const c = self.cellAt(x, y0); if (c < 0 || !mask[c]) return -1;
      const k = self.lockRegion(c), rg = self.regions[k];
      if (!self.regionOpen[k] && rg.open != null && !rg.scenic && !rg.lockNote) { self.regionOpen[k] = 1; self.regionOpenDate[k] = [y, m]; opened.push(k); }
      return c;
    };
    for (const id in net.stations) { const s = net.stations[id]; if (s.v) continue; const c = openAt(s.x, s.y); if (c >= 0) seeds.push(c); }
    for (const t of (tasks && tasks.active) || []) for (const a of t.anchors || []) {
      if (!a.legacy && !this.lockRuleOld) continue;
      const c = openAt(a.x, a.y); if (c >= 0) { a.legacy = 1; seeds.push(c); }
    }
    this.lockRuleOld = false;
    this.legacySeeds = seeds.length ? seeds : null;
    if (seeds.length || opened.length) this.lockVer++;
    return opened;
  };
  // 风景区按所在区域计（提示与标注用）
  City.prototype.lockRegion = function (c) { const k = this.region[c]; return this.regions[k].scenic && this.scenicHost && this.scenicHost[c] !== 255 ? this.scenicHost[c] : k; };
  City.prototype.cellLocked = function (c) { return c >= 0 && this.lockState().mask[c] === 1; };
  City.prototype.lockText = function (c) {
    const lk = this.lockState(), y = lk.year[c], k = this.lockRegion(c), rg = this.regions[k];
    if (this.regionOpen[k]) return y ? '尚未与已开放城区连成一片，参考 ' + y + ' 年连通' : '尚未与已开放城区连成一片';
    return y ? '参考 ' + y + ' 年开放' : (rg.lockNote || '不开放');
  };
  // 区域开放提示的补充（v2.2）：开放后仍与城区隔开的，说明连通后才能建设；连带连通的其他区域一并列出
  City.prototype.openNote = function (k) {
    const f = this.lockState().info[k], R = this.regions, linked = (this.lastLinked || []).filter(function (j) { return !R[j].scenic; });
    let s = f.n && !f.b ? '。尚未与已开放城区连成一片，连通后即可建设地铁' : '';
    if (linked.length) s += '。同时与城区连通：' + linked.map(function (j) { return R[j].name; }).join('、');
    return s;
  };
  // 行政区划演变（v4.14）：片区所属行政区随年份变化。
  // D.regime 是一串「调整」（[{y, title, note, set:{片区id: 行政区名}}]），按年份依次叠加：
  // 只改名称与归属，边界沿用现行 OSM 界线（没有逐年的历史界线数据，也不重切片区）。
  // 返回这一次新应用的调整，交给 game 记事件；同一调整只应用一次。
  City.prototype.applyRegionHistory = function (y) {
    const D = CM.DATA || {}, list = D.regime;
    if (!list || !list.length) return [];
    // 基准：data 里的 admin 是 2000 年的归属，第一次调用时记到 admin0（存档检查点是浅拷贝，回退不会弄丢基准）
    for (const rg of this.regions) if (rg.admin0 === undefined) rg.admin0 = rg.admin || null;
    // 目标归属 = 基准叠加所有不晚于 y 的调整；每次都从基准重算，所以反复调用、回退年份都不会出错
    const target = {}, applied = [];
    for (const ch of list) {
      if (ch.y > y) break;
      applied.push(ch);
      for (const id in ch.set) target[id] = ch.set[id];
    }
    for (const rg of this.regions) {
      const want = target[rg.id] !== undefined ? target[rg.id] : rg.admin0;
      if (want != null) rg.admin = want;
    }
    // 只把「这次新跨过」的调整交上去记事件
    const done = this.regimeDone || 0;
    const fresh = applied.filter(function (ch) { return ch.y > done; });
    this.regimeDone = applied.length ? Math.max(done, applied[applied.length - 1].y) : done;
    return fresh;
  };
  // 区域状态（界面文字）：整片可以建设 / 部分可以建设 / 尚未开放；未开放但被城区包围的规划用地可以建设，开发按参考年份
  City.prototype.regionLockText = function (k) {
    const f = this.lockState().info[k], rg = this.regions[k];
    // 市外区域（passOnly，v3.59）：整片都不能建设，但线路可以穿过——提示直接说清楚，不写成「尚未开放」
    if (rg.passOnly) return this.regionOpen[k] ? '已开放' : '线路可以穿过，不能设站';
    if (!f.n) return this.regionOpen[k] || rg.open == null ? '已开放' : '可以建设（规划用地，参考 ' + rg.open + ' 年起开发）';
    // 已开放、但与连片城区隔开（不能建设的部分只因尚未连通）
    if (this.regionOpen[k]) {
      const t = f.year ? '尚未与已开放城区连成一片，参考 ' + f.year + ' 年连通' : '尚未与已开放城区连成一片';
      return f.b ? '部分开放（其余' + t + '）' : t;
    }
    const yr = f.year ? '参考 ' + f.year + ' 年开放' : (rg.lockNote || '不开放');
    return f.b ? '部分开放（其余' + yr + '）' : '尚未开放（' + yr + '）';
  };
  // 区域连片（v2.2）：行政界线栅格化后零星的飞地（不是该区域最大连片且少于 12 格；山地林地划出的风景区少于 4 格）
  // 并入四周占多数的非风景区区域；随后为风景区的每一格记下最近的非风景区区域（scenicHost），开放状态随它
  City.prototype.mergeRegionFragments = function () {
    const W = this.W, N = this.N, reg = this.region, regions = this.regions, LM = this.landMax;
    // 只按陆地格连片：隔着湖面、江面与本区域相连的岸边小块同样算飞地；四周都是水的岛屿保留
    const comp = new Int32Array(N).fill(-1), comps = [], largest = new Int32Array(regions.length);
    for (let c = 0; c < N; c++) if (LM[c] < 0.5) comp[c] = -2;
    for (let s = 0; s < N; s++) {
      if (comp[s] !== -1) continue;
      const k = reg[s], id = comps.length, cells = [s]; comp[s] = id;
      for (let q = 0; q < cells.length; q++) {
        const c = cells[q], i = c % W;
        if (i > 0 && reg[c - 1] === k && comp[c - 1] === -1) { comp[c - 1] = id; cells.push(c - 1); }
        if (i < W - 1 && reg[c + 1] === k && comp[c + 1] === -1) { comp[c + 1] = id; cells.push(c + 1); }
        if (c >= W && reg[c - W] === k && comp[c - W] === -1) { comp[c - W] = id; cells.push(c - W); }
        if (c + W < N && reg[c + W] === k && comp[c + W] === -1) { comp[c + W] = id; cells.push(c + W); }
      }
      comps.push({ k: k, cells: cells });
      if (cells.length > largest[k]) largest[k] = cells.length;
    }
    const twRaw = CM.curMap && CM.curMap()?.twin?.region;
    const twRegions = twRaw ? new Set([].concat(twRaw)) : null;
    for (const p of comps) {
      const n = p.cells.length, rg = regions[p.k];
      if (n >= largest[p.k] || (rg.scenic ? n >= 4 || !rg.woodMin : n >= 12) || (twRegions && twRegions.has(rg.id))) continue;
      const cnt = new Map(), alt = new Map();   // alt：四周只有风景区时并入风景区
      for (const c of p.cells) {
        const i = c % W;
        for (const nb of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) {
          if (nb < 0 || nb >= N || comp[nb] === -2) continue;
          const k2 = reg[nb]; if (k2 === p.k || (twRegions && twRegions.has(regions[k2].id))) continue;
          const m = regions[k2].scenic ? alt : cnt; m.set(k2, (m.get(k2) || 0) + 1);
        }
      }
      let best = -1, bn = 0; (cnt.size ? cnt : alt).forEach(function (v, k2) { if (v > bn) { bn = v; best = k2; } });
      if (best >= 0) for (const c of p.cells) reg[c] = best;
    }
    // 风景区每格的「所在区域」：多源广度优先，取最近的非风景区格的区域
    const host = new Uint8Array(N).fill(255), q = [];
    for (let c = 0; c < N; c++) if (!regions[reg[c]].scenic) { host[c] = reg[c]; q.push(c); }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % W;
      for (const nb of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) if (nb >= 0 && nb < N && host[nb] === 255) { host[nb] = host[c]; q.push(nb); }
    }
    // host（v2.8）：离岛风景区指定开放状态随哪个片区（host: 片区 id），或不随任何片区、始终按风景区自己算（host: null）；不写时取最近的格
    regions.forEach(function (rg, k) {
      if (!rg.scenic || rg.host === undefined) return;
      const h = rg.host ? regions.findIndex(function (r) { return r.id === rg.host; }) : -1;
      for (let c = 0; c < N; c++) if (reg[c] === k) host[c] = h < 0 ? 255 : h;
    });
    this.scenicHost = host;
  };
  // 双城（twin.js）：本图里代表对方城市的片区，落在对方地图范围以外的格对方模拟不到，就近并入相邻本城片区
  City.prototype.twinOutside = function () {
    const mp = CM.curMap && CM.curMap(), tw = mp && mp.twin, P = tw && CM.MAPS && CM.MAPS[tw.map];
    if (!tw || !tw.region || !P || !P.cfg || !P.cfg.W) return;
    const R = this.regions, twSet = new Set([].concat(tw.region));
    const isTw = R.map(function (r) { return twSet.has(r.id); });
    if (!isTw.some(Boolean)) return;
    const W = this.W, H = this.H, N = this.N, reg = this.region, PW = P.cfg.W, PH = P.cfg.H, out = new Uint8Array(N);
    let any = 0;
    for (let c = 0; c < N; c++) {
      if (!isTw[reg[c]]) continue;
      const px = c % W - tw.ox, py = ((c / W) | 0) - tw.oy;
      if (px < 0 || py < 0 || px >= PW || py >= PH) { out[c] = 1; any++; }
    }
    if (!any) return;
    this.twinOut = out.slice();
    const ok = R.map(function (r, k) { return !isTw[k] && !r.empty && !r.passOnly && !r.scenic && !r.mapBackground ? 1 : 0; }), q = new Int32Array(N);
    let h = 0, t = 0;
    for (let c = 0; c < N; c++) if (ok[reg[c]]) q[t++] = c;
    while (h < t) {
      const c = q[h++], i = c % W, j = (c / W) | 0, k = reg[c];
      for (let d = 0; d < 4; d++) {
        const ii = i + (d === 0 ? 1 : d === 1 ? -1 : 0), jj = j + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
        const n = jj * W + ii; if (!out[n]) continue;
        out[n] = 0; reg[n] = k; q[t++] = n;
      }
    }
  };
  City.prototype.activateLandmarks = function (year) {
    let changed = false;
    for (let k = 0; k < D.landmarks.length; k++) {
      const lm = D.landmarks[k];
      if (this.landmarkOn[k] || lm.year > year) continue;
      const c0 = this.cellAt(lm.x, lm.y);
      if (c0 >= 0 && this.landFrac[c0] < 0.5 && !lm.shore) continue;   // shore（v2.8）：紧贴水边的地标，所在格按面积算是水面，也要立在真实位置
      this.landmarkOn[k] = 1; changed = true;
      this.protectLandmark(k, null);
    }
    return changed;
  };
  // 地标场地内的陆地格设为受保护（cells 为 null 时处理全部场地格，否则只处理其中的格，如刚成陆的格）
  City.prototype.protectLandmark = function (k, cells) {
    this.geoVer++;
    const lm = D.landmarks[k];
    for (const c of this.landmarkCells(lm)) {
      if (cells && !cells.has(c)) continue;
      if (this.lu[c] === LU.WATER) continue;
      this.protectedId[c] = k + 1;
      // 校园：保留为学校与机构用地（照常生成校舍与人口），只受保护
      if (lm.kind === 'campus') { this.lu[c] = LU.INST; this.plan[c] = LU.INST; this.street[c] = 1; this.dirty.add(c); continue; }
      this.lu[c] = LU.LANDMARK;
      this.pop[c] = 0; this.jobs[c] = Math.min(this.jobs[c], 300);
      this.street[c] = 1;
      this.dirty.add(c);
    }
  };

  // ---------------- 道路 ----------------
  City.prototype.edgeVerts = function (e) {
    const W = this.W, VW = this.VW;
    if (e < this.eOff[1]) { const j = (e / W) | 0, i = e % W; return [j * VW + i, j * VW + i + 1]; }
    if (e < this.eOff[2]) { const k = e - this.eOff[1]; const j = (k / VW) | 0, i = k % VW; return [j * VW + i, (j + 1) * VW + i]; }
    if (e < this.eOff[3]) { const k = e - this.eOff[2]; const j = (k / W) | 0, i = k % W; return [j * VW + i, (j + 1) * VW + i + 1]; }
    const k = e - this.eOff[3]; const j = (k / W) | 0, i = k % W; return [j * VW + i + 1, (j + 1) * VW + i];
  };
  // 两相邻顶点之间的边编号
  City.prototype.edgeBetween = function (i, j, ni, nj) {
    const W = this.W, VW = this.VW;
    if (nj === j) return this.eOff[0] + j * W + Math.min(i, ni);
    if (ni === i) return this.eOff[1] + Math.min(j, nj) * VW + i;
    const ci = Math.min(i, ni), cj = Math.min(j, nj);
    if ((ni - i) * (nj - j) > 0) return this.eOff[2] + cj * W + ci;
    return this.eOff[3] + cj * W + ci;
  };
  // 真实道路分组：同名同级道路为一组（桥梁、隧道单独成组），并确定通车年份
  City.prototype.buildRoadGroups = function () {
    const Geo = CM.Geo, self = this;
    const groups = [], byKey = new Map();
    // 只有马鞍山剧本带 roadYearShots；其他地图（含开始界面背景用的广州）没有这张表，
    // 直接读会抛 TypeError 并中断建城，所以三张年份表统一兜底为空对象
    const RY = D.roadYears || {}, BY = D.bridgeYears || {}, SY = D.roadYearShots || {};
    const ERA = D.roadEra || null, eraOutside = !!(ERA && ERA.legacyOutside);
    // roadYears：考据年份，全部生效。
    // roadYearShots：由 OSM 2013 / 2018 快照分档得到的大致年代（v3.4）。早期 OSM 对县乡公路几乎没有
    // 名称记录，按快照分档会把早就有路的县城道路判成 2021 年通车（和县到乌江的 S206、历阳东路这些），
    // 所以只用于快速路与高速（cls 4）；其余道路落在片区开放年份上，不会凭空消失
    const shotYear = function (name) {
      if (SY[name] != null) return SY[name];
      let best = null, bl = 0;
      for (const k in SY) if (k.length > bl && name.indexOf(k) === 0) { best = SY[k]; bl = k.length; }
      return best;
    };
    const yearOfName = function (name, flags, cls) {
      if (!name) return null;
      if (RY[name] != null) return RY[name];
      if (flags & 3) for (const k in BY) if (name.indexOf(k) >= 0) return BY[k];
      let best = null, bl = 0;
      for (const k in RY) if (k.length > bl && name.indexOf(k) === 0) { best = RY[k]; bl = k.length; }
      if (best != null) return best;
      return cls >= 4 ? shotYear(name) : null;
    };
    // 道路位置年代场（v3.77）：按到城镇中心的距离推断道路出现年份（数据见 data_ms.js 的 roadYearField）。
    // 只在没有名称、或名称没有考据年份时使用：原来的兜底是「整片随片区开放年份一起出现」，
    // 结果 2000 年开局就铺满 2026 年的支路网（实测 94% 的里程可见）。有了这张场，
    // 城区核心按 1995/2002 分档，外围逐档推到 2010/2016/2022。
    const FY = D.roadYearField || null;
    const fieldYear = function (x, y) {
      if (!FY || !FY.data) return null;
      if (!isFinite(x) || !isFinite(y)) return null;
      // 越界取最靠边的一格：地图边缘的道路本来就在最外档，返回 null 会被当成「随片区开放」而提前出现
      const bx = Math.min(FY.w - 1, Math.max(0, Math.floor(x / FY.b)));
      const by = Math.min(FY.h - 1, Math.max(0, Math.floor(y / FY.b)));
      const k = FY.data.charCodeAt(by * FY.w + bx) - 48;
      return FY.years[k] != null ? FY.years[k] : null;
    };
    // 桥段拆分（v3.42）：有些跨江大桥在 OSM 里并进了整条高速的名字（马鞍山长江大桥并进了「沪武高速」），
    // 若按整条高速的通车年份走，桥会晚十几年才出现。数据里用 bridgeSplits 指定：把该道路上位于指定点附近
    // 的路段单独拆成一个以桥名命名的道路组，再由 bridgeYears 给桥单独立年（见 data_ms.js）。
    const SPLITS = D.bridgeSplits || [];
    const splitOf = function (r) {
      if (!SPLITS.length || !r.name) return null;
      for (const sp of SPLITS) {
        if (sp.road && sp.road !== r.name) continue;
        const p = r.p, rr = sp.r || 8, ax = sp.at[0], ay = sp.at[1];
        for (let k = 0; k + 1 < p.length; k += 2) if (U.dist(p[k], p[k + 1], ax, ay) <= rr) return sp;
      }
      return null;
    };
    Geo.roads.forEach(function (r) {
      const link = (r.flags & 4) !== 0;
      const sp = splitOf(r);
      const key = sp ? '§' + sp.name + '|' + r.cls + '|' + (r.flags & 3)
        : (r.name && !link ? r.name + '|' + r.cls + '|' + (r.flags & 3) : null);
      let g = key ? byKey.get(key) : null;
      if (!g) {
        g = { name: sp ? sp.name : r.name, cls: r.cls, flags: r.flags & 7, ways: [], bbox: [1e9, 1e9, -1e9, -1e9], year: null, notable: false };
        groups.push(g); if (key) byKey.set(key, g);
      }
      g.ways.push(r.p);
      const b = g.bbox; b[0] = Math.min(b[0], r.bbox[0]); b[1] = Math.min(b[1], r.bbox[1]); b[2] = Math.max(b[2], r.bbox[2]); b[3] = Math.max(b[3], r.bbox[3]);
    });
    for (const sr of D.simRoads || []) {
      const p = new Float32Array([].concat.apply([], sr.p));
      groups.push({ name: sr.n, cls: sr.c, flags: 0, ways: [p], bbox: [Math.min.apply(null, sr.p.map(function (q) { return q[0]; })), Math.min.apply(null, sr.p.map(function (q) { return q[1]; })), Math.max.apply(null, sr.p.map(function (q) { return q[0]; })), Math.max.apply(null, sr.p.map(function (q) { return q[1]; }))], year: sr.y, notable: true, sim: true });
    }
    // 年份：名称表 → 跨江桥梁默认 → 所在区域开放年份
    for (const g of groups) {
      if (g.sim) continue;
      // roadEra.legacyOutside：图内邻市（OSM bbox 溢出）道路不参与本市史实演化，
      // 否则南京快照里的路名会把通车年份带进马鞍山的年表
      if (eraOutside) {
        const q = g.ways[0], c0 = self.cellAt(q[0], q[1]);
        const rg0 = c0 >= 0 ? self.regions[self.region[c0]] : null;
        if (rg0 && rg0.empty) { g.year = CFG.START.y; continue; }
      }
      const y = yearOfName(g.name, g.flags, g.cls);
      // 只为名称与年份表完全一致的道路/桥梁播报通车（匝道、辅路、出入口不单独播报；已有历史事件的不重复）
      if (y != null) { g.year = y; g.notable = y > CFG.START.y && !(g.flags & 4) && (RY[g.name] != null || BY[g.name] != null) && !D.events.some(function (e) { return e.title.indexOf(g.name) >= 0; }); continue; }
      let water = 0;
      if (g.flags & 3) for (const p of g.ways) for (let k = 0; k + 3 < p.length; k += 2) if (self.crossesRiver(p[k], p[k + 1], p[k + 2], p[k + 3])) water++;
      if (water >= 2 && (g.flags & 3)) { g.year = D.bridgeDefaultYear; continue; }
      const p = g.ways[0], m = (p.length / 4 | 0) * 2;
      const c = self.cellAt(p[m], p[m + 1]);
      const rg = c >= 0 ? self.regions[self.region[c]] : D.defaultRegion;
      // roadsAtStart（v2.9）：开局时已经建成的城市，既有道路一开始就在，片区开放只决定能不能建设
      const openY = rg.scenic || rg.open == null || D.roadsAtStart ? CFG.START.y : Math.max(CFG.START.y, rg.open);
      // roadEra（v3.7）：新区设立后支路分三批铺开，避免整片路网在同一年一夜出现。
      const era = ERA, batches = era && era.batches || null;
      const legacy = era && era.legacyRegions && era.legacyRegions.indexOf(rg.id) >= 0;
      if (legacy) {
        g.year = CFG.START.y;
      } else if (batches && openY > CFG.START.y && g.cls <= (era.maxCls || 2)) {
        const seed = Math.abs(Math.floor(g.bbox[0] * 7 + g.bbox[1] * 13 + g.bbox[2] * 3)) % batches.length;
        g.year = openY + batches[seed];
      } else {
        let fy = fieldYear((g.bbox[0] + g.bbox[2]) / 2, (g.bbox[1] + g.bbox[3]) / 2);
        // 场只按「块」定年，而一个成熟街区块里塞着上百条巷道。2000 年前的城区只有街区的骨干路，
        // 短支路与巷弄要到 2002 年以后才逐步硬化，否则老城一开局就是 2026 年的路网密度。
        if (fy != null && fy <= 2000 && g.cls <= 2) {
          let L = 0;
          for (const p of g.ways) for (let k = 2; k + 1 < p.length; k += 2) L += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
          if (L * ((CFG.CELL_M || 250) / 1000) < 0.6) fy = 2002;
        }
        g.year = fy == null ? openY : Math.max(openY, fy);
        if (fy != null) g.fromField = true;   // 场已经按位置分过年，不要再被 roadEra.bands 重置
      }    }
    // linkRoadYears（v2.8）：没有名称的快速路匝道跟随相连的晚通车道路，快速路还没修时匝道不先出现（连续匝道逐轮传递）
    if (D.linkRoadYears) {
      const touch = function (x, y, g) { const b = g.bbox; if (x < b[0] - 0.3 || x > b[2] + 0.3 || y < b[1] - 0.3 || y > b[3] + 0.3) return false; for (const p of g.ways) for (let k = 0; k + 3 < p.length; k += 2) if (U.distToSeg(x, y, p[k], p[k + 1], p[k + 2], p[k + 3]) < 0.15) return true; return false; };
      const links = groups.filter(function (g) { return !g.sim && !g.name && g.cls === 4; });
      for (let round = 0; round < 4; round++) {
        const later = groups.filter(function (g) { return !g.sim && g.year > CFG.START.y && g.cls >= 3 && (g.name || round > 0); });
        let moved = 0;
        for (const g of links) for (const p of g.ways) for (const e of [0, p.length - 2]) for (const m of later) if (m !== g && m.year > g.year && touch(p[e], p[e + 1], m)) { g.year = m.year; moved++; }
        if (!moved) break;
      }
    }
    // 填海土地上的道路：不早于该处填海成陆的年份（道路有三成以上的点在填海范围内，或桥梁接到填海土地上）
    // 按平滑后的实际填海范围（reclaimGeom）判断，旧陆地上的道路不受多边形近似范围的影响
    const rf = this.reclaimFeats(false), rgm = rf.length ? this.reclaimGeom().mask : null, FW = this.FW, FH = this.FH;
    const inRc = function (x, y, k) { const i = Math.floor(x * FS), j = Math.floor(y * FS); return i >= 0 && j >= 0 && i < FW && j < FH && rgm[j * FW + i] === 60001 + k; };
    if (rf.length) for (const g of groups) {
      for (const f of rf) {
        const a = g.bbox, b = f.bbox;
        if (a[0] > b[2] || a[2] < b[0] || a[1] > b[3] || a[3] < b[1]) continue;
        let n = 0, inside = 0;
        for (const p of g.ways) for (let k = 0; k + 1 < p.length; k += 2) { n++; if (inRc(p[k], p[k + 1], f.k)) inside++; }
        if (inside && (inside >= 0.3 * n || (g.flags & 3))) g.year = Math.max(g.year, D.reclaim[f.k].year);
      }
    }
    // roadEra.bands（v3.7）：老片区内部的园区、站区路网按史实事件年份出现。
    // 只作用于「没有考据年份且是支路」的组；主干道、区外老路、已有晚年份的组都不动。
    if (ERA && ERA.bands) {
      const bl = ERA.batches || [0, 0, 0];
      for (const g of groups) {
        if (g.sim || g.fromField || g.year > CFG.START.y || g.cls > (ERA.maxCls || 2)) continue;
        const cx = (g.bbox[0] + g.bbox[2]) / 2, cy = (g.bbox[1] + g.bbox[3]) / 2;
        for (const b of ERA.bands) {
          const dx = cx - b.c[0], dy = cy - b.c[1];
          if (dx * dx + dy * dy <= b.r * b.r) {
            const h = Math.abs(Math.floor(cx * 13 + cy * 7)) % bl.length;
            g.year = b.y + bl[h];
            break;
          }
        }
      }
    }
    this.roadGroups = groups;
    this.roadWays = [];
    groups.forEach(function (g, gi) { for (const p of g.ways) self.roadWays.push({ g: gi, p: p, bbox: CM.Geo.bbox(p) }); });
    this.roadWayBk = CM.Geo.buckets(this.roadWays, 4, this.W, this.H);
    this.roadNames = [''].concat(groups.map(function (g) { return g.name; }));
    this.roadsBuilt = new Uint8Array(groups.length);
  };
  City.prototype.applyRoads = function (year) { const it = this.applyRoadsGen(year); let r = it.next(); while (!r.done) r = it.next(); return r.value; };
  City.prototype.applyRoadsGen = function* (year) {
    let changed = this.updateRail(year);
    const groups = this.roadGroups, BW = this.BW, BH = this.BH, bm = this.bmask;
    const notWater = function (v) { return v < 3; };
    for (let k = 0; k < groups.length; k++) {
      const g = groups[k];
      if (this.roadsBuilt[k] || g.year > year) continue;
      if ((k & 127) === 127) yield;
      this.roadsBuilt[k] = 1; changed = true;
      // 建筑避让
      const hw = g.cls === 4 ? 0.1 : (g.cls === 3 ? 0.075 : 0.05);
      if (!(g.flags & 2)) for (const p of g.ways) Geo2().stroke(bm, BW, BH, BS, p, (g.flags & 4) ? 0.04 : hw, 2, notWater);
      // 车行格网：快速路与主干道（匝道除外）
      if (g.cls >= 3 && !(g.flags & 4)) {
        for (const p of g.ways) {
          for (let q = 0; q + 3 < p.length; q += 2) {
            let i = U.clamp(Math.round(p[q]), 0, this.W), j = U.clamp(Math.round(p[q + 1]), 0, this.H);
            const i1 = U.clamp(Math.round(p[q + 2]), 0, this.W), j1 = U.clamp(Math.round(p[q + 3]), 0, this.H);
            const dx = Math.abs(i1 - i), dy = Math.abs(j1 - j), sx = i < i1 ? 1 : -1, sy = j < j1 ? 1 : -1;
            let err = dx - dy, guard = 0;
            while ((i !== i1 || j !== j1) && guard++ < 1000) {
              const e2 = 2 * err; let ni = i, nj = j;
              if (e2 > -dy) { err -= dy; ni += sx; }
              if (e2 < dx) { err += dx; nj += sy; }
              const e = this.edgeBetween(i, j, ni, nj);
              if (g.cls > this.eArt[e] || (g.cls === this.eArt[e] && g.name && !this.eName[e])) { this.eArt[e] = g.cls; this.eName[e] = k + 1; }
              i = ni; j = nj;
            }
          }
        }
      }
      // 道路沿线的格重新绘制
      const b = g.bbox;
      if (year > CFG.START.y || this.version > 0) for (let jj = Math.max(0, Math.floor(b[1])); jj <= Math.min(this.H - 1, Math.floor(b[3])); jj++) for (let ii = Math.max(0, Math.floor(b[0])); ii <= Math.min(this.W - 1, Math.floor(b[2])); ii++) this.dirty.add(jj * this.W + ii);
    }
    if (changed) { this.version++; this.geoVer++; }
    return changed;
  };
  function Geo2() { return CM.Geo; }
  // ---------------- 地面铁路（v1.9） ----------------
  // 普通铁路不参与乘客出行模拟，但地面铁路（非高架、非隧道）是城市空间的阻隔：在没有道口、地道或天桥的地方阻断步行与支路、次干道。
  // 合法通道 = 真实道路（已通车）或街道（所在街区已开发）跨越铁路的位置；格网边在通道附近（RAIL_R 以内）越过铁路时绕行到通道通过，
  // 否则阻断。主干道与快速路按真实道路处理（立交或道口），不受影响。高架铁路下方可以通行，隧道不构成阻隔。
  // 几何按地图缓存（与年份无关）；铁路是否运营按开通年份（未标年份的高铁按地图的高铁年份）每月判断。
  const RAIL_CACHE = new WeakMap(), RAIL_R = 0.7;
  function segT(ax, ay, bx, by, cx, cy, dx, dy) {
    const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy, den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) return -1;
    const qx = cx - ax, qy = cy - ay, t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
    return t < 0 || t > 1 || u < 0 || u > 1 ? -1 : t;
  }
  City.prototype.railGeom = function () {
    const Geo = CM.Geo, W = this.W, H = this.H;
    const hit = RAIL_CACHE.get(Geo.rail);
    if (hit && hit.W === W && hit.H === H && hit.nWays === this.roadWays.length) return hit;
    // 铁路线段：kind 0 地面（含路堤），1 高架；隧道不计
    const ax = [], ay = [], bx = [], by = [], fk = [], kind = [];
    Geo.rail.forEach(function (r, k) {
      if (r.flags & 2) return;
      const p = r.p, kd = (r.flags & 1) ? 1 : 0;
      for (let q = 0; q + 3 < p.length; q += 2) { ax.push(p[q]); ay.push(p[q + 1]); bx.push(p[q + 2]); by.push(p[q + 3]); fk.push(k); kind.push(kd); }
    });
    const n = fk.length, bk = new Array(W * H);
    for (let i = 0; i < n; i++) {
      const i0 = U.clamp(Math.floor(Math.min(ax[i], bx[i])), 0, W - 1), i1 = U.clamp(Math.floor(Math.max(ax[i], bx[i])), 0, W - 1);
      const j0 = U.clamp(Math.floor(Math.min(ay[i], by[i])), 0, H - 1), j1 = U.clamp(Math.floor(Math.max(ay[i], by[i])), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) { const t = j * W + ii; (bk[t] || (bk[t] = [])).push(i); }
    }
    const R = { W: W, H: H, nWays: this.roadWays.length, n: n, ax: Float32Array.from(ax), ay: Float32Array.from(ay), bx: Float32Array.from(bx), by: Float32Array.from(by), fk: Int32Array.from(fk), kind: Uint8Array.from(kind), bk: bk };
    const surfCellMask = new Uint8Array(W * H), surfCells = [];
    let rx0 = 1e9, ry0 = 1e9, rx1 = -1e9, ry1 = -1e9;
    for (let i = 0; i < n; i++) {
      if (R.kind[i]) continue;
      const x0 = R.ax[i], y0 = R.ay[i], x1 = R.bx[i], y1 = R.by[i];
      const lx0 = x0 < x1 ? x0 : x1, lx1 = x0 > x1 ? x0 : x1;
      const ly0 = y0 < y1 ? y0 : y1, ly1 = y0 > y1 ? y0 : y1;
      if (lx0 < rx0) rx0 = lx0; if (lx1 > rx1) rx1 = lx1;
      if (ly0 < ry0) ry0 = ly0; if (ly1 > ry1) ry1 = ly1;
      const i0 = U.clamp(Math.floor(lx0), 0, W - 1), i1 = U.clamp(Math.floor(lx1), 0, W - 1);
      const j0 = U.clamp(Math.floor(ly0), 0, H - 1), j1 = U.clamp(Math.floor(ly1), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const t = j * W + ii;
        if (!surfCellMask[t]) { surfCellMask[t] = 1; surfCells.push(t); }
      }
    }
    // 线段 (x0,y0)-(x1,y1) 与地面铁路的交点
    const surfHits = function (x0, y0, x1, y1, cb) {
      if (surfCells.length === 0) return;
      const lx0 = x0 < x1 ? x0 : x1, lx1 = x0 > x1 ? x0 : x1;
      const ly0 = y0 < y1 ? y0 : y1, ly1 = y0 > y1 ? y0 : y1;
      if (lx1 < rx0 || lx0 > rx1 || ly1 < ry0 || ly0 > ry1) return;
      const i0 = U.clamp(Math.floor(lx0), 0, W - 1), i1 = U.clamp(Math.floor(lx1), 0, W - 1);
      const j0 = U.clamp(Math.floor(ly0), 0, H - 1), j1 = U.clamp(Math.floor(ly1), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const list = bk[j * W + ii]; if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const s = list[li];
          if (R.kind[s]) continue;
          const t = segT(x0, y0, x1, y1, R.ax[s], R.ay[s], R.bx[s], R.by[s]);
          if (t >= 0) cb(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s);
        }
      }
    };
    R.surfHits = surfHits;
    // 合法通道：真实道路（g ≥ 0 为道路组）与街道（g = −1）跨越地面铁路的位置
    const cx = [], cy = [], cg = [];
    if (surfCells.length > 0) {
      const scanPoly = function (p, g, bb) {
        if (bb && (bb[2] < rx0 || bb[0] > rx1 || bb[3] < ry0 || bb[1] > ry1)) return;
        for (let q = 0; q + 3 < p.length; q += 2) {
          const x0 = p[q], y0 = p[q + 1], x1 = p[q + 2], y1 = p[q + 3];
          const lx0 = x0 < x1 ? x0 : x1, lx1 = x0 > x1 ? x0 : x1;
          const ly0 = y0 < y1 ? y0 : y1, ly1 = y0 > y1 ? y0 : y1;
          if (lx1 < rx0 || lx0 > rx1 || ly1 < ry0 || ly0 > ry1) continue;
          const i0 = U.clamp(Math.floor(lx0), 0, W - 1), i1 = U.clamp(Math.floor(lx1), 0, W - 1);
          const j0 = U.clamp(Math.floor(ly0), 0, H - 1), j1 = U.clamp(Math.floor(ly1), 0, H - 1);
          for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
            const list = bk[j * W + ii]; if (!list) continue;
            for (let li = 0; li < list.length; li++) {
              const s = list[li];
              if (R.kind[s]) continue;
              const t = segT(x0, y0, x1, y1, R.ax[s], R.ay[s], R.bx[s], R.by[s]);
              if (t >= 0) { cx.push(x0 + (x1 - x0) * t); cy.push(y0 + (y1 - y0) * t); cg.push(g); }
            }
          }
        }
      };
      for (let wi = 0; wi < this.roadWays.length; wi++) { const w = this.roadWays[wi]; scanPoly(w.p, w.g, w.bbox); }
      for (let si = 0; si < Geo.streets.length; si++) { const s = Geo.streets[si]; scanPoly(s.p, -1, s.bbox); }
    }
    const cbk = new Array(W * H);
    for (let i = 0; i < cx.length; i++) { const t = U.clamp(Math.floor(cy[i]), 0, H - 1) * W + U.clamp(Math.floor(cx[i]), 0, W - 1); (cbk[t] || (cbk[t] = [])).push(i); }
    R.cross = { x: Float32Array.from(cx), y: Float32Array.from(cy), g: Int32Array.from(cg), bk: cbk };
    // 格网边越过地面铁路的位置（仅检查有地面铁路穿过或紧邻的格的 6 条边，避免全图百万条边全扫）
    const edgeHits = [];
    const nTot = this.eCls.length, VW = this.VW, eOff = this.eOff;
    if (surfCells.length > 0) {
      const tested = new Uint8Array(nTot);
      const checkEdge = function (e, x0, y0, x1, y1) {
        if (tested[e]) return;
        tested[e] = 1;
        const lx0 = x0 < x1 ? x0 : x1, lx1 = x0 > x1 ? x0 : x1;
        const ly0 = y0 < y1 ? y0 : y1, ly1 = y0 > y1 ? y0 : y1;
        const i0 = U.clamp(Math.floor(lx0), 0, W - 1), i1 = U.clamp(Math.floor(lx1), 0, W - 1);
        const j0 = U.clamp(Math.floor(ly0), 0, H - 1), j1 = U.clamp(Math.floor(ly1), 0, H - 1);
        let lastK = -1;
        for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
          const list = bk[j * W + ii]; if (!list) continue;
          for (let li = 0; li < list.length; li++) {
            const s = list[li];
            if (R.kind[s]) continue;
            const t = segT(x0, y0, x1, y1, R.ax[s], R.ay[s], R.bx[s], R.by[s]);
            if (t >= 0) {
              const k = R.fk[s];
              if (k === lastK) continue;
              lastK = k;
              edgeHits.push({ e: e, x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, k: k });
            }
          }
        }
      };
      for (let sci = 0; sci < surfCells.length; sci++) {
        const cell = surfCells[sci], i = cell % W, j = (cell / W) | 0;
        checkEdge(eOff[0] + j * W + i, i, j, i + 1, j);
        checkEdge(eOff[0] + (j + 1) * W + i, i, j + 1, i + 1, j + 1);
        checkEdge(eOff[1] + j * VW + i, i, j, i, j + 1);
        checkEdge(eOff[1] + j * VW + i + 1, i + 1, j, i + 1, j + 1);
        checkEdge(eOff[2] + j * W + i, i, j, i + 1, j + 1);
        checkEdge(eOff[3] + j * W + i, i + 1, j, i, j + 1);
      }
      edgeHits.sort(function (a, b) { return a.e - b.e; });
    }
    const ee = new Int32Array(edgeHits.length), ex = new Float32Array(edgeHits.length), ey = new Float32Array(edgeHits.length), ek = new Int32Array(edgeHits.length);
    for (let i = 0; i < edgeHits.length; i++) { ee[i] = edgeHits[i].e; ex[i] = edgeHits[i].x; ey[i] = edgeHits[i].y; ek[i] = edgeHits[i].k; }
    R.edge = { e: ee, x: ex, y: ey, k: ek };
    RAIL_CACHE.set(Geo.rail, R);
    return R;
  };
  City.railActiveAt = function (r, year) { return year >= CM.Geo.railOpenYear(r) && !(r.close && year >= r.close); };
  // 按年份更新运营中的铁路；返回是否有变化（新线开通时需要重建步行与道路网络）
  City.prototype.updateRail = function (year) {
    const rail = CM.Geo.rail || [];
    // 没有名称和年份的铁路（开局很早、大量线路当时还没修的地图，D.railByRegion）：随所在片区开放出现
    if (D.railByRegion && !rail._byRegion) {
      rail._byRegion = true;
      for (const r of rail) { if (r.name || r.year) continue; const m = (r.p.length >> 2) * 2, k = this.cellAt(r.p[m], r.p[m + 1]); if (k < 0) continue; const o = this.regions[this.region[k]].open; if (o != null && o > CFG.START.y) r.year = o; }
      CM.Geo.resetRailJoins();
    }
    const on = new Uint8Array(rail.length);
    let changed = !this.railOn || this.railOn.length !== on.length;
    for (let k = 0; k < rail.length; k++) { on[k] = City.railActiveAt(rail[k], year) ? 1 : 0; if (!changed && on[k] !== this.railOn[k]) changed = true; }
    this.railOn = on; this.railYear = year; if (changed) this.geoVer++;
    return changed && this.version > 0;
  };
  // 每条格网边的铁路状态：eRail 0 无、1 绕行到附近通道（eRailDet 为附加米数）、2 阻断
  City.prototype.computeRailBlock = function () {
    const nTot = this.eCls.length;
    if (!this.eRail || this.eRail.length !== nTot) { this.eRail = new Uint8Array(nTot); this.eRailDet = new Float32Array(nTot); }
    const eR = this.eRail, eD = this.eRailDet;
    eR.fill(0); eD.fill(0);
    if (!this.railOn || !this.railOn.some(function (v) { return v; })) return;
    const R = this.railGeom(), W = this.W, H = this.H, C = R.cross, E = R.edge, st = this.street, built = this.roadsBuilt;
    const legal = (i) => {
      const g = C.g[i];
      if (g >= 0) return !!built[g];
      const ci = Math.floor(C.x[i]), cj = Math.floor(C.y[i]);
      for (let j = cj - 1; j <= cj + 1; j++) for (let ii = ci - 1; ii <= ci + 1; ii++) if (ii >= 0 && j >= 0 && ii < W && j < H && st[j * W + ii]) return true;
      return false;
    };
    for (let q = 0; q < E.e.length; q++) {
      const e = E.e[q];
      if (!this.railOn[E.k[q]] || eR[e] === 2) continue;
      const x = E.x[q], y = E.y[q];
      let best = Infinity;
      for (let j = Math.max(0, Math.floor(y - RAIL_R)); j <= Math.min(H - 1, Math.floor(y + RAIL_R)); j++) for (let i = Math.max(0, Math.floor(x - RAIL_R)); i <= Math.min(W - 1, Math.floor(x + RAIL_R)); i++) {
        const list = C.bk[j * W + i]; if (!list) continue;
        for (const c of list) { const d = U.dist(x, y, C.x[c], C.y[c]); if (d < best && d <= RAIL_R && legal(c)) best = d; }
      }
      if (best === Infinity) { eR[e] = 2; eD[e] = 0; }
      else { eR[e] = 1; eD[e] = Math.max(eD[e], 2 * Math.max(0, best - 0.15) * CFG.CELL_M); }
    }
  };
  // 折线与运营中铁路的交叉：surf 地面铁路、via 高架铁路；同一走廊的多股轨道（相距不足约 150 m）计为一处
  City.prototype.railCross = function (pts) {
    const out = { surf: [], via: [] };
    if (!this.railOn || !CM.Geo.rail.length) return out;
    const R = this.railGeom(), W = this.W, H = this.H, on = this.railOn;
    // v5.57：与铁路走向近平行（夹角不足 25°）的接触是沿铁路走廊并行/重叠，不是平交。
    // 既有铁路线加站、改线时轨道本来就铺在背景铁路走廊上，以前会把沿线每个采样交点都算成「与铁路平面交叉」；
    // 沿铁路并行的地面地铁/有轨电车也不应被收跨越费或报冲突。
    const MIN_SIN = Math.sin(25 * Math.PI / 180);
    for (let q = 0; q + 1 < pts.length; q++) {
      const x0 = pts[q][0], y0 = pts[q][1], x1 = pts[q + 1][0], y1 = pts[q + 1][1];
      const tx = x1 - x0, ty = y1 - y0, tl = Math.hypot(tx, ty); if (tl < 1e-9) continue;
      const i0 = U.clamp(Math.floor(Math.min(x0, x1)), 0, W - 1), i1 = U.clamp(Math.floor(Math.max(x0, x1)), 0, W - 1);
      const j0 = U.clamp(Math.floor(Math.min(y0, y1)), 0, H - 1), j1 = U.clamp(Math.floor(Math.max(y0, y1)), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const list = R.bk[j * W + i]; if (!list) continue;
        for (const s of list) {
          if (!on[R.fk[s]]) continue;
          const rx = R.bx[s] - R.ax[s], ry = R.by[s] - R.ay[s], rl = Math.hypot(rx, ry); if (rl < 1e-9) continue;
          if (Math.abs(tx * ry - ty * rx) < MIN_SIN * tl * rl) continue;
          const t = segT(x0, y0, x1, y1, R.ax[s], R.ay[s], R.bx[s], R.by[s]); if (t < 0) continue;
          const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, arr = R.kind[s] ? out.via : out.surf;
          if (!arr.some(function (p) { return U.dist(p[0], p[1], x, y) < 0.6; })) arr.push([x, y, R.fk[s]]);
        }
      }
    }
    return out;
  };
  // 到最近的运营中地面铁路的距离（格，只查 1.5 格以内）
  City.prototype.railDist = function (x, y) {
    if (!this.railOn || !CM.Geo.rail.length) return Infinity;
    const R = this.railGeom(), W = this.W, H = this.H;
    let best = Infinity;
    for (let j = Math.max(0, Math.floor(y - 1.5)); j <= Math.min(H - 1, Math.floor(y + 1.5)); j++) for (let i = Math.max(0, Math.floor(x - 1.5)); i <= Math.min(W - 1, Math.floor(x + 1.5)); i++) {
      const list = R.bk[j * W + i]; if (!list) continue;
      for (const s of list) { if (R.kind[s] || !this.railOn[R.fk[s]]) continue; const d = segDist(x, y, R.ax[s], R.ay[s], R.bx[s], R.by[s]); if (d < best) best = d; }
    }
    return best;
  };
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let t = L > 0 ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return Math.hypot(ax + dx * t - px, ay + dy * t - py);
  }
  // 到最近的已建成道路的距离（米）。有轨电车用它区分「沿路借道 / 穿街区 / 独立路基」（v3.23）。
  // 道路是格网边（顶点间距 1 格 = 250 m），所以按边到点的距离算，比按格中心近似准得多
  City.prototype.roadDistM = function (x, y) {
    const W = this.W, H = this.H, cls = this.eCls, VW = this.VW, vx = this.vx, vy = this.vy;
    const i0 = Math.max(0, Math.floor(x - 1.5)), i1 = Math.min(W, Math.ceil(x + 1.5));
    const j0 = Math.max(0, Math.floor(y - 1.5)), j1 = Math.min(H, Math.ceil(y + 1.5));
    let best = Infinity;
    const edgeDist = function (e) {
      const verts = this.edgeVerts(e), a = verts[0], b = verts[1];
      const d = segDist(x, y, vx[a], vy[a], vx[b], vy[b]);
      if (d < best) best = d;
    }.bind(this);
    // 横向边 (i,j)-(i+1,j)
    for (let j = j0; j <= j1; j++) for (let i = i0; i < i1; i++) { const e = this.eOff[0] + j * W + i; if (cls[e]) edgeDist(e); }
    // 纵向边 (i,j)-(i,j+1)
    for (let j = j0; j < j1; j++) for (let i = i0; i <= i1; i++) { const e = this.eOff[1] + j * VW + i; if (cls[e]) edgeDist(e); }
    return best === Infinity ? Infinity : best * CFG.CELL_M;
  };

  // 根据街区开发情况生成支路与次干道（系统建设）
  City.prototype.updateStreets = function () {
    // 次干道间距（v4.27）：默认与交通小区边长一致，但大地图（滁州 2 km 小区）可以用 cfg.streetZone 单独给 1 km，
    // 免得「小区划大了」把主城的支路网也变粗——小区边长是为了求解速度，街道肌理不该跟着变。
    const W = this.W, H = this.H, Z = Math.min(CFG.streetZone || CFG.ZONE, CFG.ZONE), st = this.street;
    const cls = this.eCls;
    cls.set(this.eArt);
    const hasSt = function (i, j) { return i >= 0 && j >= 0 && i < W && j < H && st[j * W + i] === 1; };
    // 横向边 (i,j)-(i+1,j)：相邻格 (i,j-1) 与 (i,j)
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i < W; i++) {
        const e = this.eOff[0] + j * W + i;
        if (this.eBlock[e]) continue;
        if (hasSt(i, j - 1) || hasSt(i, j)) {
          const want = (j % Z === 0) ? 2 : 1;
          if (cls[e] < want) cls[e] = want;
        }
      }
    }
    for (let j = 0; j < H; j++) {
      for (let i = 0; i <= W; i++) {
        const e = this.eOff[1] + j * this.VW + i;
        if (this.eBlock[e]) continue;
        if (hasSt(i - 1, j) || hasSt(i, j)) {
          const want = (i % Z === 0) ? 2 : 1;
          if (cls[e] < want) cls[e] = want;
        }
      }
    }
  };

  // 构建步行图（CSR）与汽车图（收缩后的路段 + 小区连接线）
  // 分步执行（v2.5 性能）：月结时每步之间让出主线程；结果与一次算完相同
  City.prototype.buildGraphs = function () { const it = this.buildGraphsGen(); while (!it.next().done); };
  City.prototype.buildGraphsGen = function* () {
    const V = this.V, VW = this.VW, nTot = this.eCls.length;
    const vx = this.vx, vy = this.vy, CM_ = CFG.CELL_M;
    // 地面铁路：没有通道处阻断支路与次干道（含步行），有通道时绕行（v1.9）
    this.computeRailBlock();
    yield;
    const eRail = this.eRail, eDet = this.eRailDet;
    const GW = this.W, eO1 = this.eOff[1], eO2 = this.eOff[2], eO3 = this.eOff[3];
    // ---- 步行 ----
    const wDeg = new Int32Array(V + 1);
    const walkable = new Uint8Array(nTot);
    for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e];
      if (c < 1 || c === 4) continue;
      if ((this.eBlock[e] && c < 3) || this.eBlock[e] === 2) continue;
      if (eRail[e] === 2 && c < 3) continue;
      walkable[e] = 1;
      let a, b;
      if (e < eO1) { const j = (e / GW) | 0, i = e - j * GW; a = j * VW + i; b = a + 1; }
      else if (e < eO2) { const k = e - eO1, j = (k / VW) | 0, i = k - j * VW; a = j * VW + i; b = a + VW; }
      else if (e < eO3) { const k = e - eO2, j = (k / GW) | 0, i = k - j * GW; a = j * VW + i; b = a + VW + 1; }
      else { const k = e - eO3, j = (k / GW) | 0, i = k - j * GW; a = j * VW + i + 1; b = (j + 1) * VW + i; }
      wDeg[a]++; wDeg[b]++;
    }
    const wStart = new Int32Array(V + 1);
    for (let v = 0; v < V; v++) wStart[v + 1] = wStart[v] + wDeg[v];
    const wTo = new Int32Array(wStart[V]), wLen = new Float32Array(wStart[V]);
    const fill = new Int32Array(V);
    for (let e = 0; e < nTot; e++) {
      if (!walkable[e]) continue;
      let a, b;
      if (e < eO1) { const j = (e / GW) | 0, i = e - j * GW; a = j * VW + i; b = a + 1; }
      else if (e < eO2) { const k = e - eO1, j = (k / VW) | 0, i = k - j * VW; a = j * VW + i; b = a + VW; }
      else if (e < eO3) { const k = e - eO2, j = (k / GW) | 0, i = k - j * GW; a = j * VW + i; b = a + VW + 1; }
      else { const k = e - eO3, j = (k / GW) | 0, i = k - j * GW; a = j * VW + i + 1; b = (j + 1) * VW + i; }
      const L = U.dist(vx[a], vy[a], vx[b], vy[b]) * CM_ + (this.eCls[e] < 3 ? eDet[e] : 0);
      wTo[wStart[a] + fill[a]] = b; wLen[wStart[a] + fill[a]] = L; fill[a]++;
      wTo[wStart[b] + fill[b]] = a; wLen[wStart[b] + fill[b]] = L; fill[b]++;
    }
    this.walk = { start: wStart, to: wTo, len: wLen, deg: wDeg };

    yield;
    // ---- 汽车 ----
    // New pedestrian streets often leave the car graph exactly unchanged. Compare
    // all effective inputs instead of rebuilding contraction, snapping and OD links.
    const prior = this._carInputs;
    const rules = CFG.CELL_M + '|' + CFG.ZONE + '|' + CFG.road.speed.join(',') + '|' + CFG.road.cap.join(',');
    let same = !!(this.car && prior && prior.rules === rules && prior.ways === this.roadWays && prior.cls.length === nTot && prior.vx.length === V);
    if (same) for (let v = 0; v < V; v++) if (prior.vx[v] !== vx[v] || prior.vy[v] !== vy[v]) { same = false; break; }
    // 双城性能：对方领土（twin.region）与第三方背景片区的内部道路不进入本城汽车最短路图（画面仍照常绘制）
    const twR = CM.curMap && CM.curMap()?.twin?.region;
    const twSet = twR ? new Set([].concat(twR)) : null;
    const offR = this.regions.map(function (r) { return !!(twSet && (twSet.has(r.id) || r.foreign || r.mapBackground)); });
    let offV = null;
    if (offR.some(Boolean)) {
      const W = this.W, H = this.H;
      offV = new Uint8Array(V);
      const offCell = function (i, j) { if (i < 0 || j < 0 || i >= W || j >= H) return true; const c = j * W + i; return offR[this.region[c]] && this.landFrac[c] >= 0.5; }.bind(this);
      for (let v = 0; v < V; v++) { const i = v % VW, j = (v / VW) | 0; offV[v] = offCell(i - 1, j - 1) && offCell(i, j - 1) && offCell(i - 1, j) && offCell(i, j) ? 1 : 0; }
    }
    const edgeA = function (e) {
      if (e < eO1) { const j = (e / GW) | 0; return j * VW + (e - j * GW); }
      if (e < eO2) { const k = e - eO1, j = (k / VW) | 0; return j * VW + (k - j * VW); }
      if (e < eO3) { const k = e - eO2, j = (k / GW) | 0; return j * VW + (k - j * GW); }
      const k = e - eO3, j = (k / GW) | 0; return j * VW + (k - j * GW) + 1;
    };
    const edgeB = function (e, a) {
      if (e < eO1) return a + 1;
      if (e < eO2) return a + VW;
      if (e < eO3) return a + VW + 1;
      return a + VW - 1;
    };
    const carOn = function (e, c) {
      if (!(c >= 2 && this.eBlock[e] !== 2 && !(c < 3 && (this.eBlock[e] || eRail[e] === 2)))) return false;
      if (offV) { const a = edgeA(e), b = edgeB(e, a); if (offV[a] && offV[b]) return false; }
      return true;
    }.bind(this);
    const detOf = function (e, c) { return c < 3 ? eDet[e] : 0; };
    if (same && !prior.det) same = false;
    if (same) for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e], active = carOn(e, c);
      if (prior.cls[e] !== (active ? c : 0) || prior.name[e] !== (active ? this.eName[e] : 0) || prior.block[e] !== (active ? this.eBlock[e] : 0) || prior.det[e] !== (active ? Math.fround(detOf(e, c)) : 0)) { same = false; break; }
    }
    if (same) { this.roadVersion++; return; }
    const cDeg = new Int32Array(V);
    const carE = [];
    for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e];
      if (!carOn(e, c)) continue;
      carE.push(e);
      const a = edgeA(e), b = edgeB(e, a); cDeg[a]++; cDeg[b]++;
    }
    const cStart = new Int32Array(V + 1);
    for (let v = 0; v < V; v++) cStart[v + 1] = cStart[v] + cDeg[v];
    const cEdge = new Int32Array(cStart[V]);
    const cf = new Int32Array(V);
    for (let ci = 0; ci < carE.length; ci++) {
      const e = carE[ci], a = edgeA(e), b = edgeB(e, a);
      cEdge[cStart[a] + cf[a]++] = e;
      cEdge[cStart[b] + cf[b]++] = e;
    }
    const forced = new Uint8Array(V);
    for (let v = 0; v < V; v++) {
      const d = cDeg[v];
      if (d === 0) continue;
      if (d !== 2) { forced[v] = 1; continue; }
      const e1 = cEdge[cStart[v]], e2 = cEdge[cStart[v] + 1];
      if (this.eCls[e1] !== this.eCls[e2] || this.eName[e1] !== this.eName[e2]) forced[v] = 1;
    }
    yield;
    // 小区连接点
    const Z = CFG.ZONE, ZW = this.W / Z, ZH = this.H / Z;
    const zoneCand = [];
    for (let zj = 0; zj < ZH; zj++) {
      for (let zi = 0; zi < ZW; zi++) {
        const cx = zi * Z + Z / 2, cy = zj * Z + Z / 2;
        const cand = [];
        for (let rad = 1, prevRad = -1; rad <= 9 && cand.length === 0; prevRad = rad, rad += (rad < 3 ? 2 : 3)) {
          const j0 = Math.max(0, zj * Z - rad), j1 = Math.min(this.H, zj * Z + Z + rad);
          const i0 = Math.max(0, zi * Z - rad), i1 = Math.min(this.W, zi * Z + Z + rad);
          const pj0 = zj * Z - prevRad, pj1 = zj * Z + Z + prevRad;
          const pi0 = zi * Z - prevRad, pi1 = zi * Z + Z + prevRad;
          for (let j = j0; j <= j1; j++) {
            const insideY = prevRad >= 0 && j >= pj0 && j <= pj1;
            const row = j * VW;
            for (let i = i0; i <= i1; i++) {
              if (insideY && i >= pi0 && i <= pi1) continue;
              const v = row + i;
              if (cDeg[v] > 0) cand.push([v, U.dist(vx[v], vy[v], cx, cy)]);
            }
          }
        }
        cand.sort(function (a, b) { return a[1] - b[1]; });
        const pick = [];
        for (const cnd of cand) {
          if (pick.length >= 3) break;
          let ok = true;
          for (const p of pick) if (U.dist(vx[p[0]], vy[p[0]], vx[cnd[0]], vy[cnd[0]]) < 1.6) ok = false;
          if (ok) pick.push(cnd);
        }
        for (const p of pick) forced[p[0]] = 1;
        zoneCand.push(pick);
      }
    }
    yield;
    // 收缩路段
    const visited = new Uint8Array(nTot);
    const links = [];
    const self = this;
    function walkChain(s, e0) {
      const verts = [s];
      let cur = s, e = e0, lenM = 0, bridge = 0, guard = 0;
      for (;;) {
        visited[e] = 1;
        const uv = self.edgeVerts(e);
        const nxt = uv[0] === cur ? uv[1] : uv[0];
        lenM += U.dist(vx[cur], vy[cur], vx[nxt], vy[nxt]) * CM_ + detOf(e, self.eCls[e]);
        if (self.eBlock[e]) bridge = 1;
        verts.push(nxt);
        if (forced[nxt] || guard++ > 5000) break;
        let ne = -1;
        for (let k = cStart[nxt]; k < cStart[nxt + 1]; k++) if (cEdge[k] !== e) { ne = cEdge[k]; break; }
        if (ne < 0 || visited[ne]) break;
        cur = nxt; e = ne;
      }
      links.push({ verts: verts, lenM: lenM, cls: self.eCls[e0], name: self.eName[e0], bridge: bridge });
    }
    for (let v = 0; v < V; v++) {
      if (!forced[v]) continue;
      for (let k = cStart[v]; k < cStart[v + 1]; k++) if (!visited[cEdge[k]]) walkChain(v, cEdge[k]);
    }
    for (const e of carE) if (!visited[e]) { const uv = this.edgeVerts(e); forced[uv[0]] = 1; walkChain(uv[0], e); }

    // 节点编号
    const vertNode = new Int32Array(V).fill(-1);
    const nodeVert = [];
    const nodeOf = function (v) { if (vertNode[v] < 0) { vertNode[v] = nodeVert.length; nodeVert.push(v); } return vertNode[v]; };
    for (const L of links) { L.a = nodeOf(L.verts[0]); L.b = nodeOf(L.verts[L.verts.length - 1]); }
    const nN = nodeVert.length, nA = links.length * 2;
    const arcFrom = new Int32Array(nA), arcTo = new Int32Array(nA), arcLen = new Float32Array(nA), arcCap = new Float32Array(nA), arcT0 = new Float32Array(nA);
    const outDeg = new Int32Array(nN + 1);
    for (let k = 0; k < links.length; k++) {
      const L = links[k];
      L.id = k;
      L.key = Math.min(L.verts[0], L.verts[L.verts.length - 1]) + '_' + Math.max(L.verts[0], L.verts[L.verts.length - 1]) + '_' + L.verts.length;
      const cap = CFG.road.cap[L.cls] * (L.bridge ? 0.75 : 1);
      const t0 = L.lenM / (CFG.road.speed[L.cls] * 1000 / 60);
      arcFrom[2 * k] = L.a; arcTo[2 * k] = L.b; arcFrom[2 * k + 1] = L.b; arcTo[2 * k + 1] = L.a;
      arcLen[2 * k] = arcLen[2 * k + 1] = L.lenM;
      arcCap[2 * k] = arcCap[2 * k + 1] = cap;
      arcT0[2 * k] = arcT0[2 * k + 1] = Math.max(0.05, t0);
      outDeg[L.a]++; outDeg[L.b]++;
      // 几何
      let pts = L.verts.map(function (v) { return [vx[v], vy[v]]; });
      // 贴合真实道路线形（车辆沿真实道路行驶）；无法贴合的格网连接线只参与模拟、不显示车辆
      const real = L.name ? this.snapToRoad(L.name, pts) : null;
      if (real) { pts = real; L.real = true; }
      else if (L.cls >= 3 && pts.length > 2) pts = U.chaikin(pts, 2);
      L.pts = pts; L.cum = U.cumLen(pts);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      L.bbox = [x0, y0, x1, y1];
    }
    const outStart = new Int32Array(nN + 1);
    for (let n = 0; n < nN; n++) outStart[n + 1] = outStart[n] + outDeg[n];
    const outArc = new Int32Array(nA);
    const of = new Int32Array(nN);
    for (let a = 0; a < nA; a++) { const f = arcFrom[a]; outArc[outStart[f] + of[f]++] = a; }
    const zoneConn = zoneCand.map(function (pick) {
      return pick.map(function (p) {
        const m = p[1] * CM_;
        return { node: vertNode[p[0]], t: m / (CFG.CELL_M || 250) + 1.0, km: m / 1000 };
      }).filter(function (c) { return c.node >= 0; });
    });
    this.car = { nN: nN, nA: nA, nodeVert: nodeVert, vertNode: vertNode, arcFrom: arcFrom, arcTo: arcTo, arcLen: arcLen, arcCap: arcCap, arcT0: arcT0, outStart: outStart, outArc: outArc, links: links, zoneConn: zoneConn };

    // 主干道旁的格（用于新区沿路开发）
    this.nearArt = new Uint8Array(this.N);
    for (let e = 0; e < nTot; e++) {
      if (this.eCls[e] < 3) continue;
      const a = edgeA(e), b = edgeB(e, a);
      for (let t = 0; t < 2; t++) {
        const v = t === 0 ? a : b, i = v % VW, j = (v / VW) | 0;
        for (let dj = -1; dj <= 0; dj++) for (let di = -1; di <= 0; di++) {
          const ci = i + di, cj = j + dj;
          if (ci >= 0 && cj >= 0 && ci < this.W && cj < this.H) this.nearArt[cj * this.W + ci] = 1;
        }
      }
    }
    const inputs = { rules: rules, ways: this.roadWays, vx: Float64Array.from(vx), vy: Float64Array.from(vy), cls: new Uint8Array(nTot), name: new Int32Array(nTot), block: new Uint8Array(nTot), det: new Float32Array(nTot) };
    for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e];
      if (!carOn(e, c)) continue;
      inputs.cls[e] = c; inputs.name[e] = this.eName[e]; inputs.block[e] = this.eBlock[e]; inputs.det[e] = detOf(e, c);
    }
    this._carInputs = inputs;
    this.roadVersion++;
  };

  // 把格网路段投影到所属真实道路上，取两端投影点之间的真实折线
  function projPoly(p, x, y) {
    let best = { d: 1e9, k: 0, t: 0, s: 0 }, acc = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], ay = p[k + 1], dx = p[k + 2] - ax, dy = p[k + 3] - ay, L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
      let t = L2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / L2 : 0; t = t < 0 ? 0 : (t > 1 ? 1 : t);
      const qx = ax + dx * t - x, qy = ay + dy * t - y, d = Math.sqrt(qx * qx + qy * qy);
      if (d < best.d) best = { d: d, k: k / 2, t: t, s: acc + L * t, x: ax + dx * t, y: ay + dy * t };
      acc += L;
    }
    return best;
  }
  City.prototype.snapToRoad = function (name, pts) {
    const g = this.roadGroups[name - 1]; if (!g) return null;
    const a = pts[0], b = pts[pts.length - 1];
    let latLen = 0; for (let k = 1; k < pts.length; k++) latLen += U.dist(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]);
    let best = null, bd = 1.5;
    for (const p of g.ways) {
      const A = projPoly(p, a[0], a[1]); if (A.d > 0.8) continue;
      const B = projPoly(p, b[0], b[1]); if (B.d > 0.8) continue;
      const len = Math.abs(B.s - A.s);
      if (len < latLen * 0.35 || len > latLen * 2.5 + 0.5) continue;
      if (A.d + B.d < bd) { bd = A.d + B.d; best = [p, A, B]; }
    }
    if (!best) return null;
    const p = best[0], A = best[1], B = best[2], out = [[A.x, A.y]];
    if (A.s <= B.s) { for (let k = A.k + 1; k <= B.k; k++) out.push([p[2 * k], p[2 * k + 1]]); }
    else { for (let k = A.k; k > B.k; k--) out.push([p[2 * k], p[2 * k + 1]]); }
    out.push([B.x, B.y]);
    return out.length >= 2 ? out : null;
  };

  // 用山地格的累积和，按 5×5 和 7×7 邻域限制住宅及岗位。填海或读档换用新地形时重算。
  City.prototype.hillLimits = function () {
    const lu = this.lu, cached = this._hillLimits;
    if (cached && cached.lu === lu && cached.version === this.terrainVer) return cached;
    const W = this.W, H = this.H, stride = W + 1, sums = new Uint32Array(stride * (H + 1));
    const homes = new Float32Array(this.N).fill(1), jobs = new Float32Array(this.N).fill(1);
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += lu[y * W + x] === LU.HILL ? 1 : 0;
        sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
      }
    }
    const fraction = function (x, y, r) {
      const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r);
      const x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
      const n = (x1 - x0) * (y1 - y0) - 1;
      const count = sums[y1 * stride + x1] - sums[y1 * stride + x0] - sums[y0 * stride + x1] + sums[y0 * stride + x0];
      return n ? (count - (lu[y * W + x] === LU.HILL ? 1 : 0)) / n : 0;
    };
    for (let c = 0; c < this.N; c++) {
      const x = c % W, y = Math.floor(c / W);
      homes[c] = U.clamp(1 - (fraction(x, y, 2) - 0.4) / 0.2, 0.05, 1);
      jobs[c] = U.clamp(1 - (fraction(x, y, 3) - 0.25) / 0.15, 0.05, homes[c]);
    }
    return (this._hillLimits = { lu, version: this.terrainVer, homes, jobs });
  };

  // ---------------- 建筑高度 ----------------
  function hillHeightCap(land, homes, jobs) {
    const homeCap = homes < 1 ? 10 + 30 * homes : Infinity;
    return jobs < 1 && (land === LU.COM || land === LU.MIX || land === LU.INST)
      ? Math.min(homeCap, 15 + 60 * jobs) : homeCap;
  }
  City.prototype.heightFor = function (c, year) {
    const L = this.lu[c];
    const pd = this.pop[c] / cellKm2(), jd = this.jobs[c] / cellKm2();
    const hsh = U.hash2(c, 7, this.seed);
    let h = 0, cap = 400;
    const era = year < 1995 ? 0 : (year < 2005 ? 1 : 2);
    switch (L) {
      case LU.RES: h = 6 + 0.0011 * pd + 0.0004 * jd; cap = [21, 75, 150][era]; break;
      case LU.MIX: h = 8 + 0.0009 * (pd + jd); cap = [25, 90, 170][era]; break;
      case LU.COM: h = 10 + 0.0016 * jd + 0.0005 * pd; cap = [48, 180, 380][era]; break;
      case LU.IND: h = 7 + 0.00025 * jd; cap = 26; break;
      case LU.INST: h = 10 + 0.0003 * (pd + jd); cap = 45; break;
      case LU.RURAL: h = (pd + jd) > 300 ? 5 : 0; cap = 8; break;
      default: return 0;
    }
    // 历史限高（可选）：区域的 maxHeight 优先，其次地图的 maxHeight（如巴黎 1950 年代以前约 20 m 檐口 + 屋顶、1977 年起市内限高）
    const rg = this.regions[this.region[c]], mh = (rg && rg.maxHeight) || D.maxHeight;
    if (mh) cap = Math.min(cap, U.interp(mh, year));
    const hills = this.hillLimits();
    return Math.min(hillHeightCap(L, hills.homes[c], hills.jobs[c]), Math.min(cap, h) * (0.8 + 0.4 * hsh));
  };

  // ---------------- 区域 ----------------
  City.prototype.regionAt = function (x, y) { const c = this.cellAt(x, y); return c < 0 ? null : this.regions[this.region[c]]; };
  City.prototype.openRegion = function (k, y, m) {
    if (this.regionOpen[k]) return false;
    this.regionOpen[k] = 1; this.regionOpenDate[k] = [y, m];
    // 可建设范围可能连带变化（连通的已开放片区、被包围的规划用地），这些格也要重画；
    // lastLinked：因此由「整片不能建设」变为可以建设的其他区域（开放提示用）
    const prev = this._lk, before = prev && prev.mask;
    this.lockVer++;
    const now = this.lockState(), after = now.mask;
    for (let c = 0; c < this.N; c++) if (this.region[c] === k || (before && before[c] !== after[c])) this.dirty.add(c);
    this.lastLinked = prev ? this.regions.map(function (r, j) { return j; }).filter(function (j) { return j !== k && !prev.info[j].b && prev.info[j].n && now.info[j].b; }) : [];
    this.version++;
    return true;
  };
  City.prototype.closeAirport = function () {
    let n = 0;
    for (let c = 0; c < this.N; c++) {
      if (this.lu[c] === LU.AIRPORT) { this.lu[c] = LU.RURAL; this.dirty.add(c); n++; }
    }
    if (n) { this.version++; this.geoVer++; }
  };

  City.prototype.totals = function () {
    if (this._totCache && this._totCache.ver === this.version && this._totCache.n === this.N) {
      return { pop: this._totCache.pop, jobs: this._totCache.jobs };
    }
    let p = 0, j = 0;
    for (let c = 0; c < this.N; c++) { p += this.pop[c]; j += this.jobs[c]; }
    this._totCache = { ver: this.version, n: this.N, pop: p, jobs: j };
    return { pop: p, jobs: j };
  };

  // ---------------- 城市发展（每月） ----------------
  // ctx: { year, monthIndex, zoneAccess (Float32Array 0..1), cellWalk (Float32Array m), coverage, econ, pull }
  // pull（v2.3 地铁带动发展，可空）：{ field 每格的车站吸引, M 线网成熟度 0–1, w 车站吸引的权重 }，见 Game.metroPull
  // econ（城市经济，可空）：popGrowth 人口增速系数、jobs 就业水平系数、com 商业发展系数。只调整增速与就业水平，
  // 长期人口仍回到本城的人口曲线；地铁覆盖对人口的吸引（boost）不经过经济系数，避免重复计算
  City.prototype.growMonthGen = function* (ctx) {
    const N = this.N, W = this.W, year = ctx.year;
    let sliceT = (typeof performance !== 'undefined' ? performance.now() : 0);
    // 城区外扩强度（v3.2）：默认沿用原逻辑（0 = 关闭）。数据里声明 expand 后，
    // 紧贴建成区边缘的空地获得更高的增长权重与更低的上街门槛，城区会真正向四周长出去
    const EXP = D.expand || 0;
    const tot = this.totals();
    const E = ctx.econ || null, egp = E ? E.popGrowth : 1, ejf = E ? E.jobs : 1, ecom = E ? E.com : 1;
    const boost = 1 + CFG.growth.metroBoostMax * U.clamp((ctx.coverage || 0) / 0.5, 0, 1);
    const target = U.interp(CFG.growth.popCurve, year + 1 / 12) * boost;
    const targetNow = U.interp(CFG.growth.popCurve, year) * boost;
    let dP = (target - targetNow) * egp + 0.04 * (targetNow - tot.pop);
    dP = Math.max(dP, -0.002 * tot.pop);
    const tJ = target * U.interp(CFG.growth.jobsRatio, year + 1 / 12) * ejf;
    let dJ = (tJ - tot.jobs) * 0.12 + Math.max(0, dP) * U.interp(CFG.growth.jobsRatio, year) * 0.3;
    dJ = Math.max(dJ, -0.002 * tot.jobs);
    const eraMul = year < 2000 ? 0.8 : (year < 2010 ? 0.8 + 0.2 * (year - 2000) / 10 : Math.min(1.15, 1 + 0.15 * (year - 2010) / 20));
    // 历史发展阶段（v2.2，eras.js）：片区增长权重与疏解。疏解把成熟片区的一小部分岗位 / 人口放回本月的分配量，
    // 总量不变（就业中心迁移、旧城疏解），再按增长权重分配到其他地方
    const EF = CM.Eras && CM.Eras.enabled() ? CM.Eras.regionFactors(this, year) : null;
    if (EF) {
      let mJ = 0, mP = 0;
      for (let c = 0; c < N; c++) {
        const k = this.region[c], rj = EF.relocJ[k], rp = EF.relocP[k];
        if (rj > 0 && this.jobs[c] > 0) { const v = this.jobs[c] * rj; this.jobs[c] -= v; mJ += v; }
        if (rp > 0 && this.pop[c] > 0) { const v = this.pop[c] * rp; this.pop[c] -= v; mP += v; }
      }
      dJ += mJ; dP += mP;
    }
    // 地铁带动发展（v2.3）：线网越成熟，增长越多地跟着车站与枢纽走（吸引权重 pw），历史阶段预设的片区权重越弱（flat）；
    // 车站周边可容纳的人口与岗位随之提高。只改变增长落在哪里，全城总量仍按人口曲线
    const PL = ctx.pull || null, GL = CFG.metroLed, pw = PL ? PL.w : 0, flat = PL ? 1 - GL.flatten * PL.M : 1;
    // 增长倍率（v2.9，地图数据）：growOut = { box: [x, y, 宽, 高]（扩图前的原范围）, pop, jobs }（数或 [[年, 倍率]…]）作用在原范围以外，
    // 让扩图新增的郊区按史实长起来；片区的 growK = [人口, 岗位] 是该片区固定的增长倍率。只改变增长落在哪里，全城总量仍按人口曲线
    const GO = D.growOut, gb = GO && GO.box, curveAt = function (v) { return v == null ? 1 : (typeof v === 'number' ? v : U.interp(v, year)); };
    const goP = GO ? curveAt(GO.pop) : 1, goJ = GO ? (GO.jobs == null ? goP : curveAt(GO.jobs)) : 1;
    let gbBuf = this._growBuf;
    if (!gbBuf || gbBuf.N !== N) {
      gbBuf = this._growBuf = { N: N, wR: new Float32Array(N), wJ: new Float32Array(N), capR: new Float32Array(N), capJ: new Float32Array(N) };
    } else {
      gbBuf.wR.fill(0); gbBuf.wJ.fill(0); gbBuf.capR.fill(0); gbBuf.capJ.fill(0);
    }
    const wR = gbBuf.wR, wJ = gbBuf.wJ, capR = gbBuf.capR, capJ = gbBuf.capJ;
    const rn = this.regions.length;
    const regKR = new Float64Array(rn), regKJ = new Float64Array(rn);
    for (let rk = 0; rk < rn; rk++) {
      let rR = EF ? Math.pow(EF.pop[rk], flat) : 1, rJ = EF ? Math.pow(EF.jobs[rk], flat) : 1;
      const rgk = this.regions[rk].growK;
      if (rgk) { rR *= rgk[0]; rJ *= rgk[1] != null ? rgk[1] : rgk[0]; }
      regKR[rk] = rR; regKJ[rk] = rJ;
    }
    let sR = 0, sJ = 0;
    const mi = ctx.monthIndex, hills = this.hillLimits();
    const ug = ctx.urbanGrowth || null;
    const um = ug && ug.unitMul ? ug.unitMul : null;   // v5 开发单元容量倍率
    const ugPlan = ug && ug.planSeed ? ug.planSeed : null;   // v5.1 五年片区（1 = 在片区内的格子）
    const ugPlanK = ug && ug.planK ? ug.planK : null;        // 片区内每格的引力倍率（核附近高，向外衰减）
    const ugPlanGate = ug && ug.planGate ? ug.planGate : null;   // 片区内每格的铺街门槛（整备会压低）
    const ugPlanOpen = ug && ug.planOpen ? ug.planOpen : null;   // 1 = 本月允许在这格开新街区
    const ugInd = ug && ug.indRing ? ug.indRing : null;      // 工业单元外圈：低密度蔓延圈
    for (let c = 0; c < N; c++) {
      if (c > 0 && (c & 4095) === 4095 && typeof performance !== 'undefined' && performance.now() - sliceT >= 4) { yield; sliceT = performance.now(); }
      const L = this.lu[c];
      if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
      const rk = this.region[c];
      if (!this.regionOpen[rk]) continue;
      const lf = this.landFrac[c] * (1 - this.taken[c]);
      if (lf <= 0.05) continue;
      // 片区自然生长：不在本月开放前沿里的空地先不落人（否则全市新增会一次性灌满整片）
      if (!this.street[c] && ugPlanOpen && ugPlan && ugPlan[c] === 1 && ugPlanOpen[c] !== 1) continue;
      const P = L === LU.RURAL ? this.plan[c] : L;
      const pf = PL ? PL.field[c] : 0;
      const ugCap = ug && ug.regionCapMul ? (ug.regionCapMul[rk] || 1) : 1;
      const zCode = ug && ug.zoning ? (ug.zoning[c] | 0) : 0;
      if (zCode === 4 && (!this.street[c] || this.pop[c] + this.jobs[c] < 180)) continue;   // 捂地留白：冻结自然低密度蔓延
      const hubCap = (ug && ug.hubCapMap && ug.hubCapMap.get(c)) || 1;
      // v5：格子落在开发单元内时，容量倍率由单元「用途 × 容积率」给出（单元倍率本身已含用途差异）；
      // 不在单元内的格子仍按控规编码的旧倍率，保证旧存档与未划单元的地方行为不变。
      const umR = um ? um.capR[c] : 0, umJ = um ? um.capJ[c] : 0;
      const zCapR = umR > 0 ? umR : (zCode === 1 ? 1.25 : (zCode === 3 ? 1.18 : (zCode === 5 ? 0.45 : 1)));
      const zCapJ = umJ > 0 ? umJ : (zCode === 2 ? 1.35 : (zCode === 3 ? 1.18 : (zCode === 5 ? 1.48 : 1)));
      const cr = resCap(P) * eraMul * lf * hills.homes[c] * ugCap * hubCap * zCapR * (1 + GL.capR * pw * Math.min(1.5, pf));
      const cj = jobCap(P, this.regions[rk].plan) * eraMul * lf * hills.jobs[c] * ugCap * hubCap * zCapJ * (1 + GL.capJ * pw * Math.min(2, pf));
      capR[c] = cr; capJ[c] = cj;
      const i = c % W, j = (c / W) | 0;
      let nb = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < W && jj < this.H && this.street[jj * W + ii]) nb++;
      }
      nb /= 8;
      const walk = ctx.cellWalk ? ctx.cellWalk[c] : Infinity;
      const st = walk < 500 ? 1 : (walk < 850 ? 0.55 : (walk < 1125 ? 0.22 : 0));
      const acc = ctx.zoneAccess ? ctx.zoneAccess[this.zoneOf(c)] : 0.3;
      let seed = 1;
      let fringe = 0;
      if (!this.street[c]) {
        // 五年片区（v5.1）：片区内的空地由政府先铺基础设施，允许从零起势——
        // 没有街区邻居、也没有轨道可达也照样可以开发；否则"画了片区却什么都不长"。
        const planned = ugPlan ? ugPlan[c] === 1 : false;
        // 工业区外圈：厂房、仓库、宿舍往外铺，同样允许从零起势，但起点比片区低（低密度、慢一些）
        const indZone = !planned && ugInd ? ugInd[c] === 1 : false;
        if (nb < 0.2 && st === 0 && !this.nearArt[c] && !planned && !indZone) continue;
        seed = (planned ? 0.9 : (indZone ? 0.72 : 0.35)) + (this.nearArt[c] ? 0.3 : 0);
        // 边缘空地：有街区邻居（或地铁步行可达）才算可开发，扩张时权重更高
        fringe = nb >= 0.2 ? 1 : 0.5;
        if (EXP && fringe) seed = Math.min(1, seed + 0.45 * EXP);
      }
      const rnd = 0.6 + 0.8 * U.hash2(c, mi, this.seed + 31);
      const remR = cr - this.pop[c], remJ = cj - this.jobs[c];
      let kR = regKR[rk], kJ = regKJ[rk];
      if (ug) {
        // 片区内的空地给一点"引力"：政府推动的新城，增长会优先考虑这里（仍受全城总量约束）。
        // 倍率来自 ug.planK（基础 3，片区整备每级 +2），所以「投了整备费，增长真的往这边来」。
        if (ugPlan && ugPlan[c] === 1) {
          const pm = ugPlanK ? (ugPlanK[c] > 0 ? ugPlanK[c] : 1) : 1;
          kR *= pm; kJ *= pm;
        } else if (ugInd && ugInd[c] === 1) {
          // 工业外圈：岗位引力更强（厂子招工、宿舍跟着建），人口略弱
          kR *= 1.9; kJ *= 2.4;
        }
        if (ug.regionMulPop) kR *= (ug.regionMulPop[rk] || 1);
        if (ug.regionMulJobs) kJ *= (ug.regionMulJobs[rk] || 1);
        if (ug.feederCells && ug.feederCells.has(c)) kR *= 1.6;
        if (ug.hubCells && ug.hubCells.has(c)) kJ *= 2.0;
        if (zCode === 1) kR *= 1.85;
        else if (zCode === 2) kJ *= 2.1;
        else if (zCode === 3) { kR *= 1.45; kJ *= 1.45; }
        else if (zCode === 5) { kR *= 0.25; kJ *= 2.35; }
      }
      if (gb && (i < gb[0] || j < gb[1] || i >= gb[0] + gb[2] || j >= gb[1] + gb[3])) { kR *= goP; kJ *= goJ; }
      const fg = 1 + (EXP && fringe ? 1.6 * EXP * fringe : 0);
      if (remR > 0) { wR[c] = remR * (0.25 + acc) * (1 + 1.6 * st) * (0.3 + nb) * rnd * seed * kR * (1 + GL.res * pw * pf) * fg; sR += wR[c]; }      if (remJ > 0) {
        const comBoost = (P === LU.COM || P === LU.MIX) ? 2.0 * ecom : 1;
        wJ[c] = remJ * (0.2 + acc * 1.2) * (1 + 1.6 * st * comBoost) * (0.3 + nb) * rnd * seed * kJ * (1 + GL.jobs * pw * pf * (comBoost > 1 ? 1.3 : 1)) * fg; sJ += wJ[c];
      }
    }
    const changed = [];
    let hillChanged = false;
    const add = (arr, cap, w, s, d) => {
      if (d > 0 && s > 0) {
        let left = d;
        for (let pass = 0; pass < 2 && left > 1; pass++) {
          const k = left / s; let used = 0, s2 = 0;
          for (let c = 0; c < N; c++) {
            if (w[c] <= 0) continue;
            const room = cap[c] - arr[c];
            const inc = Math.min(room, w[c] * k, Math.max(60, cap[c] * 0.05));
            if (inc > 0) { arr[c] += inc; used += inc; changed.push(c); }
            if (cap[c] - arr[c] > 1) s2 += w[c]; else w[c] = 0;
          }
          left -= used; s = s2;
          if (s <= 0) break;
        }
        return left;
      } else if (d < 0) {
        let tot2 = 0; for (let c = 0; c < N; c++) tot2 += arr[c];
        const f = 1 + d / Math.max(1, tot2);
        for (let c = 0; c < N; c++) arr[c] *= f;
        return 0;
      }
      return d;
    };
    // 每月约 4% 的超容量人口和岗位迁往其他街区。没有接收容量时保留尚未迁出的人口和岗位。
    const distribute = (arr, cap, w, sum, growth, limits) => {
      const moves = []; let moved = 0;
      for (let c = 0; c < N; c++) {
        if (limits[c] >= 1 || cap[c] <= 0 || arr[c] <= cap[c] + 1) continue;
        const amount = Math.min(arr[c] - cap[c], (arr[c] - cap[c]) * 0.04 + 1);
        const before = arr[c]; arr[c] -= amount;
        const actual = before - arr[c];
        if (actual > 0) { moves.push([c, actual]); moved += actual; }
      }
      const left = add(arr, cap, w, sum, growth + moved);
      const restore = moved ? U.clamp((left - Math.max(0, growth)) / moved, 0, 1) : 0;
      for (const [c, amount] of moves) {
        arr[c] += restore * amount;
        if (restore < 1) { this.dirty.add(c); hillChanged = true; }
      }
    };
    // 城市发展项目落地（v3.86）：把划定的地块真正填进城市。
    // 之前只移植了 development.js 的账本，growMonth 根本没读 ctx.development，
    // 于是投资之后图上什么都不变——建成区不扩、人口不迁入。
    // 这里按「开发区先把地整平、七通一平，再按工期逐月进人进厂」来做：
    // 改用地性质、铺上街区、按本月预算注入居民或岗位。
    const project = ctx.development;
    let projUrban = 0;
    if (project && project.cells && project.cells.length) {
      const cells = project.cells, nCell = cells.length;
      const planned = project.type === 'housing' ? LU.RES : project.type === 'jobs' ? LU.IND : LU.MIX;
      const reserve = (arr, cap, budget, residential) => {
        let remaining = Math.max(0, budget || 0), added = 0;
        for (let i = 0; i < nCell && remaining > 0.001; i++) {
          const c = cells[i];
          const rural = this.lu[c] === LU.RURAL;
          const fraction = Math.max(0.05, this.landFrac[c] * (1 - this.taken[c]));
          // 片区更新把既有住宅/商业改成混合用地；新区按项目类型落用地
          const updated = project.renewal ? LU.MIX : planned;
          const updateCap = residential ? resCap(updated) : jobCap(updated, this.regions[this.region[c]].plan);
          // 生地（农田）与更新地块先按规划用地算出真实容量，再填人
          const capacity = (rural || updated !== this.lu[c]) ? Math.max(cap[c], updateCap * eraMul * fraction) : cap[c];
          // 预算在可用地块之间均摊，进度自然、不会把预算全砸在头几块地上
          const inc = Math.min(capacity - arr[c], remaining / (nCell - i), 240);
          if (inc <= 0.001) continue;
          arr[c] += inc;
          added += inc;
          remaining -= inc;
          this.dirty.add(c);
          changed.push(c);
          // 进驻到一定规模才落用地性质、铺街区：前期是工地（仍然是生地），
          // 半期之后连片成形，建成区随投资一片片长出来。
          // 门槛按格错开（32–80），否则所有地块同一月达标，会看到「整片一夜变城区」。
          const gate = 32 + 48 * U.hash2(c, 7, this.seed);
          if (arr[c] >= gate && (rural || updated !== this.lu[c] || !this.street[c])) {
            if (rural || updated !== this.lu[c]) this.lu[c] = this.plan[c] = updated;
            if (!this.street[c]) { this.street[c] = 1; this.urbanYear[c] = Math.floor(year); projUrban++; }
          }
        }
        return added;
      };
      // 居民：新迁入人口直接进地块；就业项目（工业区）不带常住人口，只落岗位
      project.addedPop = reserve(this.pop, capR, project.popRate, true);
      if (project.jobsRate > 0.001) {
        project.addedJobs = reserve(this.jobs, capJ, project.jobsRate, false);
        project.regularJobs = project.addedJobs;
        project.netJobs = project.addedJobs;
      }
    }
    // 轨交沿线拍地释放 & 自持 TOD & 私铁沿线造城人口岗位注入（v4.12 控规地块精准注入）
    if (ug && ug.injections && ug.injections.length) {
      for (const inj of ug.injections) {
        let cells = [];
        if (Array.isArray(inj.cells) && inj.cells.length) {
          for (let idx = 0; idx < inj.cells.length; idx++) {
            const c = inj.cells[idx];
            if (c < 0 || c >= N) continue;
            const L = this.lu[c];
            if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
            if (!this.regionOpen[this.region[c]] || this.landFrac[c] < 0.35) continue;
            cells.push(c);
          }
        } else {
          const cx = Math.round(inj.x), cy = Math.round(inj.y);
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dy * dy > 5) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= this.H) continue;
            const c = ny * W + nx;
            const L = this.lu[c];
            if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
            if (!this.regionOpen[this.region[c]] || this.cellLocked(c) || this.landFrac[c] < 0.4) continue;
            cells.push(c);
          }
        }
        if (!cells.length) continue;
        const targetLu = inj.type === 'housing' ? LU.RES : (inj.type === 'industrial' ? LU.IND : (inj.type === 'jobs' ? LU.COM : LU.MIX));
        const addEachP = (inj.popInc || 0) / cells.length;
        const addEachJ = (inj.jobsInc || 0) / cells.length;
        for (const c of cells) {
          const lf = Math.max(0.1, this.landFrac[c] * (1 - this.taken[c]));
          const maxP = Math.max(capR[c], resCap(targetLu) * eraMul * lf);
          const maxJ = Math.max(capJ[c], jobCap(targetLu, this.regions[this.region[c]].plan) * eraMul * lf);
          const dPopC = Math.min(Math.max(0, maxP - this.pop[c]), addEachP * 1.4);
          const dJobC = Math.min(Math.max(0, maxJ - this.jobs[c]), addEachJ * 1.4);
          if (dPopC > 0 || dJobC > 0) {
            this.pop[c] += dPopC;
            this.jobs[c] += dJobC;
            this.dirty.add(c);
            changed.push(c);
            const inGate = inj.gate || 40;
            // 注入只负责进人进岗，铺不铺街区由片区「每月名额」统一决定（inj.noStreet）
            if (!inj.noStreet && (this.pop[c] + this.jobs[c] >= inGate) && (this.lu[c] === LU.RURAL || !this.street[c])) {
              if (this.lu[c] === LU.RURAL) this.lu[c] = this.plan[c] = targetLu;
              if (!this.street[c]) { this.street[c] = 1; this.urbanYear[c] = Math.floor(year); projUrban++; }
            }
          }
        }
      }
    }
    // 不把项目新增从自然增长里扣掉：市政投资是「额外创造」的增长（新区吸引外来人口与投资），
    // 扣掉会让全城总量原地踏步，投资效果被抵消——这正是之前「投了钱却看不出变化」的另一半原因。
    distribute(this.pop, capR, wR, sR, dP, hills.homes);
    distribute(this.jobs, capJ, wJ, sJ, dJ, hills.jobs);
    for (let c = 0; c < N; c++) {
      if (hills.jobs[c] >= 1 || capR[c] <= 0) continue;
      if (this.bh[c] > hillHeightCap(this.lu[c], hills.homes[c], hills.jobs[c]) + 0.001) {
        this.bh[c] = this.heightFor(c, year); this.dirty.add(c); hillChanged = true;
      }
    }
    let newUrban = projUrban, streetsChanged = projUrban > 0;
    const seen = new Set();
    // 工地（只用于画面上的塔吊，不参与模拟、不存档）：新城市化或明显加高的街区，记录开工月份
    const sites = this.sites || (this.sites = new Map());
    for (const [c, m0] of sites) if (mi - m0 > 24) sites.delete(c);
    for (const c of changed) {
      if (seen.has(c)) continue; seen.add(c);
      // 片区内的新街区门槛更低（政府先铺道路与管网，允许低密度起步），否则人口只会往老城加高
      // 片区内的铺街门槛：基础 45（政府先铺路、地已整平，比自然蔓延的 160 低得多），
      // 整备每级再降 6——投了钱，管线与场平都做了，形成街区更快。
      const stGate = (ugPlan && ugPlan[c] === 1)
        ? (ugPlanGate ? (ugPlanGate[c] || 45) : 45)
        : (ugInd && ugInd[c] === 1 ? 80 : (EXP ? 100 : 160));
      // 片区自然生长：未在本月开放前沿里的空地，即使人口被注入到门槛之上也先不铺街区
      if (ugPlanOpen && ugPlan && ugPlan[c] === 1 && ugPlanOpen[c] !== 1) continue;
      if (!this.street[c] && this.pop[c] + this.jobs[c] > stGate) {
        this.street[c] = 1; this.urbanYear[c] = Math.floor(year);
        if (this.lu[c] === LU.RURAL) this.lu[c] = this.plan[c] === LU.PARK ? LU.RES : this.plan[c];
        newUrban++; streetsChanged = true; this.dirty.add(c); sites.set(c, mi);
      }
      const nh = this.heightFor(c, year);
      if (nh > this.bh[c] * 1.12 + 1) { if (nh - this.bh[c] >= 6) sites.set(c, mi); this.bh[c] = nh; this.dirty.add(c); }
    }
    if (streetsChanged) { this.updateStreets(); }
    if (changed.length || hillChanged) this.version++;
    return { dPop: dP, dJobs: dJ, newUrban: newUrban, streetsChanged: streetsChanged };
  };
  City.prototype.growMonth = function (ctx) {
    const it = this.growMonthGen(ctx);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };
  function resCap(L) {
    switch (L) { case LU.RES: return 3000; case LU.MIX: return 2200; case LU.COM: return 600; case LU.IND: return 160; case LU.INST: return 700; default: return 300; }
  }
  function jobCap(L, plan) {
    switch (L) {
      case LU.COM: return plan === 'cbd' ? 12500 : 8000;
      case LU.MIX: return 3500; case LU.IND: return 1900; case LU.INST: return 1600; case LU.RES: return 450; default: return 150;
    }
  }

  // 地铁设施拆迁：按比例减少用地
  City.prototype.demolish = function (c, frac) {
    if (c < 0 || frac <= 0) return;
    const f = U.clamp(frac, 0, 1 - this.taken[c]);
    if (f <= 0) return;
    const keep = 1 - f / Math.max(0.05, 1 - this.taken[c]);
    this.pop[c] *= keep; this.jobs[c] *= keep;
    this.taken[c] += f;
    this.dirty.add(c);
    this.version++;
  };

  // ---------------- 存档 ----------------
  // 月结内原地更新的数组需要保留副本，路网和水域等整块替换的数据只保留旧引用。
  City.prototype.monthCheckpointGen = function* (year) {
    const state = { ...this, dirty: new Set(this.dirty), sites: this.sites && new Map(this.sites),
      regions: this.regions.map(r => ({ ...r })), _replan: this._replan && { ...this._replan } };
    const fields = ['pop', 'jobs', 'bh', 'lu', 'plan', 'street', 'urbanYear', 'regionOpen', 'regionOpenDate',
      'protectedId', 'landmarkOn', 'eCls', 'eRail', 'eRailDet'];
    const reclaim = (D.reclaim || []).some(r => r.year > this.terrainYear && r.year <= year);
    if (reclaim || this.roadGroups.some((r, i) => !this.roadsBuilt[i] && r.year <= year)) {
      fields.push('bmask', 'roadsBuilt', 'eArt', 'eName');
    }
    if (reclaim) fields.push('eBlock', 'isPark');
    let sliceT = (typeof performance !== 'undefined' ? performance.now() : 0), n = 0;
    for (const key of fields) {
      if (this[key]) state[key] = this[key].slice();
      n++;
      if ((n % 3 === 0 || (typeof performance !== 'undefined' && performance.now() - sliceT >= 4)) && n < fields.length) {
        yield;
        sliceT = (typeof performance !== 'undefined' ? performance.now() : 0);
      }
    }
    return state;
  };
  City.prototype.monthCheckpoint = function (year) {
    const it = this.monthCheckpointGen(year);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };

  City.prototype.serialize = function () {
    const out = {
      seed: this.seed,
      pop: U.packTyped(this.pop, 'f32'), jobs: U.packTyped(this.jobs, 'f32'), bh: U.packTyped(this.bh, 'f32'),
      taken: U.packTyped(this.taken, 'f32'), lu: U.packTyped(this.lu, 'u8'), street: U.packTyped(this.street, 'u8'),
      urbanYear: U.packTyped(this.urbanYear, 'u16'),
      regionOpen: Array.from(this.regionOpen), regionOpenDate: this.regionOpenDate,
      landmarkOn: Array.from(this.landmarkOn),
      // 稳定标识（v2.1 起）：区域与地标按 id 对应，地图版本增删区域或地标后旧存档仍能正确恢复
      regionIds: this.regions.map(function (r) { return r.id; }), landmarkIds: D.landmarks.map(function (l) { return l.id; }),
    };
    if (D.terrainRevision) out.terrainRevision = D.terrainRevision;
    if (D.displayRevision) out.displayRevision = D.displayRevision;
    out.lockRule = 2;
    return out;
  };
  // 按 id 把存档中的区域 / 地标状态对应到当前数据；没有 id 的旧存档按数组位置对应
  function byIds(savedIds, curIds, vals) {
    if (!savedIds) return curIds.map(function (id, k) { return vals[k]; });
    const at = new Map(); savedIds.forEach(function (id, k) { at.set(id, k); });
    return curIds.map(function (id) { return at.has(id) ? vals[at.get(id)] : undefined; });
  }
  City.byIds = byIds;
  // 地图扩展：mask 为 1 的格（新增范围）取「按 year 年生成的城市」的状态；人口按该年人口曲线在全图分配后的份额，
  // 城市化判断按人口增长放大密度。只在迁移后的首次载入执行一次，之后随存档保存
  City.prototype.fillNewCells = function (mask, year, t) {
    const T = new City(), at = t ?? year;
    const p0 = U.interp(CFG.growth.popCurve, CFG.START.y), p1 = U.interp(CFG.growth.popCurve, at);
    T.generate(this.seed, year, { densityScale: Math.max(1, p1 / Math.max(1, p0)) });
    const keys = ['pop', 'jobs', 'bh', 'taken', 'lu', 'street', 'urbanYear'];
    let n = 0, oldP = 0, oldJ = 0, newP = 0, newJ = 0;
    for (let c = 0; c < this.N; c++) {
      if (!mask[c]) { oldP += this.pop[c]; oldJ += this.jobs[c]; continue; }
      for (const k of keys) this[k][c] = T[k][c];
      newP += this.pop[c]; newJ += this.jobs[c];
      n++;
    }
    const tJ = p1 * U.interp(CFG.growth.jobsRatio, at);
    const fP = newP > 0 ? U.clamp((p1 - oldP) / newP, 0.9, 3) : 1, fJ = newJ > 0 ? U.clamp((tJ - oldJ) / newJ, 1, 3) : 1;
    for (let c = 0; c < this.N; c++) if (mask[c]) { this.pop[c] *= fP; this.jobs[c] *= fJ; }
    this.filled = { year: year, cells: n, fP: +fP.toFixed(3), fJ: +fJ.toFixed(3) };
    return n;
  };
  City.prototype.restore = function (s, year) { const it = this.restoreGen(s, year); let r = it.next(); while (!r.done) r = it.next(); };
  City.prototype.restoreGen = function* (s, year) {
    this.lockRuleOld = (s.lockRule || 1) < 2; this.lockVer++; this._lk = null;
    const N = this.N;
    const chk = function (a, n) { if (a.length !== n) throw new Error('城市数据尺寸不符'); return a; };
    this.pop = chk(U.unpackTyped(s.pop), N); this.jobs = chk(U.unpackTyped(s.jobs), N); this.bh = chk(U.unpackTyped(s.bh), N);
    this.taken = chk(U.unpackTyped(s.taken), N); this.lu = chk(U.unpackTyped(s.lu), N); this.street = chk(U.unpackTyped(s.street), N);
    this.urbanYear = chk(U.unpackTyped(s.urbanYear), N);
    // 地图扩展迁移：新增范围的格按存档年份重新生成（见 maps.js CM.extentMigration），原有范围保持存档状态
    const fill = s.fillNew ? chk(U.unpackTyped(s.fillNew), N) : null;
    if (fill) this.fillNewCells(fill, s.fillYear || year, s.fillT);
    // 区域开放状态按 id 恢复；本版本新增、存档中没有的区域按存档年份判断是否已开放
    const rIds = this.regions.map(function (r) { return r.id; });
    const ro = byIds(s.regionIds, rIds, s.regionOpen || []), rd = byIds(s.regionIds, rIds, s.regionOpenDate || []);
    const fy = s.fillYear || year;
    this.regionOpen = new Uint8Array(this.regions.length); this.regionOpenDate = this.regions.map(function () { return null; });
    for (let k = 0; k < this.regions.length; k++) {
      if (ro[k] !== undefined) { this.regionOpen[k] = ro[k] ? 1 : 0; this.regionOpenDate[k] = rd[k] || null; }
      else { const rg = this.regions[k]; if (rg.open != null && rg.open <= fy && (rg.id !== 'airport' || !D.airport)) { this.regionOpen[k] = 1; this.regionOpenDate[k] = [rg.open, 1]; } }
      // 同一网页版格网内的展示修订；不接受独立版扩图数据，也不平移玩家线网。
      const rg = this.regions[k];
      if (D.displayRevision && (s.displayRevision || 1) < D.displayRevision && ((CM.mapId === 'hz' && rg.id === 'jianqiao') || (!D.airport && rg.id === 'airport')) && rg.open != null && rg.open <= year && !this.regionOpen[k]) {
        this.regionOpen[k] = 1; this.regionOpenDate[k] = [rg.open, 1];
      }
    }
    this.landmarkOn = new Uint8Array(D.landmarks.length);
    this.protectedId.fill(0);
    const lIds = D.landmarks.map(function (l) { return l.id; });
    // 本版本新增的地标：位于新增范围（已按存档年份生成）且已落成的直接启用；其余由下一次月度更新按年份启用
    const self = this;
    const on = byIds(s.landmarkIds, lIds, s.landmarkOn || []).map(function (v, k) {
      if (v !== undefined) return v;
      const lm = D.landmarks[k], c = self.cellAt(lm.x, lm.y);
      return fill && c >= 0 && fill[c] && lm.year <= fy ? 1 : 0;
    });
    // sited：场地内至少有一格在存档里是地标用地（与相邻地标共用的格也算，如星海音乐厅与广东美术馆共用一格，
    // 共用格的编号归表中靠后的地标，靠前的一个不能因此被当成「已迁址」熄灭）
    const sited = new Uint8Array(D.landmarks.length);
    for (let k = 0; k < D.landmarks.length; k++) {
      if (!on[k]) continue;
      this.landmarkOn[k] = 1;
      for (const c of this.landmarkCells(D.landmarks[k])) if (this.lu[c] === LU.LANDMARK || (D.landmarks[k].kind === 'campus' && this.lu[c] !== LU.WATER)) { this.protectedId[c] = k + 1; sited[k] = 1; }
    }
    // v2.3 位置校正后，旧存档里地标原址留下的场地格不再属于任何地标：恢复为规划用地，之后照常开发；
    // 地标新址的格在下一次月度更新时按年份启用并受保护
    for (let c = 0; c < N; c++) if (this.lu[c] === LU.LANDMARK && !this.protectedId[c]) this.lu[c] = this.plan[c] === LU.LANDMARK ? LU.RES : this.plan[c];
    for (let k = 0; k < D.landmarks.length; k++) if (this.landmarkOn[k] && !D.landmarks[k].shore && !sited[k]) this.landmarkOn[k] = 0;
    this.applyReclaim(year, true);   // 历史海岸线恢复到存档年份（用地已从存档恢复）
    this.applyReplan(year, true);
    // 同范围地形修订：填海 / 机场边界校正及武汉河渠异常宽度修复，按当前地理重新核验旧档用地。
    // 旧存档的用地与新地形不一致的格就地修正：陆地上的水域格补成陆地，仍是海面的格改回水域，机场用地按新范围
    if ((s.terrainRevision || 1) < (D.terrainRevision || 1)) {
      const airportOpen = D.airport && year <= D.airport.closeYear && this.lu.indexOf(LU.AIRPORT) >= 0;
      for (let c = 0; c < N; c++) {
        const wet = this.waterD[c] < 0 && this.landFrac[c] < 0.5;
        if (wet) {
          if (this.lu[c] !== LU.WATER) { this.lu[c] = LU.WATER; this.plan[c] = LU.WATER; this.pop[c] = 0; this.jobs[c] = 0; this.bh[c] = 0; }
          continue;
        }
        if (this.lu[c] === LU.WATER && this.landFrac[c] >= 0.5) {
          if (this.regions[this.region[c]].scenic) { this.lu[c] = LU.HILL; if (this.plan[c] === LU.WATER) this.plan[c] = LU.HILL; continue; }
          if (this.plan[c] === LU.WATER) this.plan[c] = this.planFor(c);
          this.lu[c] = airportOpen && this.isAirportCell(c, year) ? LU.AIRPORT : LU.RURAL;
          continue;
        }
        if (!airportOpen) continue;
        const inAp = this.isAirportCell(c, year);
        if (inAp && this.lu[c] !== LU.AIRPORT && this.lu[c] !== LU.HILL && (D.airport.runwayExt || this.lu[c] !== LU.PARK)) { this.lu[c] = LU.AIRPORT; this.pop[c] = 0; this.jobs[c] = 0; this.bh[c] = 0; }
        else if (!inAp && this.lu[c] === LU.AIRPORT) { this.lu[c] = LU.RURAL; if (this.plan[c] === LU.WATER) this.plan[c] = this.planFor(c); }
      }
    }
    if (D.displayRevision && (s.displayRevision || 1) < D.displayRevision && !D.airport) {
      for (let c = 0; c < N; c++) if (this.lu[c] === LU.AIRPORT) {
        this.lu[c] = LU.RURAL; this.plan[c] = this.planFor(c); this.bh[c] = 0;
      }
    }
    // Newly defined park / protected areas retain their intended land use after upgrade.
    for (let c = 0; c < N; c++) if (this.regions[this.region[c]].park && this.landFrac[c] >= 0.5 && this.lu[c] === LU.RURAL) { this.lu[c] = this.plan[c] = LU.PARK; this.isPark[c] = 1; }
    this.eArt.fill(0); this.eName.fill(0); this.roadsBuilt.fill(0);
    yield;
    yield* this.applyRoadsGen(year);
    this.updateStreets();
    yield;
    yield* this.buildGraphsGen();
    this.version++; this.geoVer++;
    for (let c = 0; c < N; c++) this.dirty.add(c);
  };
})(window.CM);
