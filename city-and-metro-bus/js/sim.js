'use strict';
// 交通模拟：小区与重要设施的分目的出行需求（重力模型）→ 步行接驳与地铁路径 → 汽车/地铁方式选择（Logit）→ 道路分配与拥堵（BPR + 成本线搜索）
// 地铁运力按客流自动调整；所有计算分时段进行，并以时间切片方式运行，保证画面流畅。
// v1.9：出行分为通勤、上学、购物、医疗、旅游休闲与交通枢纽接驳六类；重要设施作为独立的目的地节点（自有位置与步行接驳），
// 普通设施按小区用地汇总；工作日与周末分别求解（两套各 4 个时段），实时交通按当天类型显示，日均指标按 5:2 加权。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const NP = 4;
  const INF = 1e30;
  // 分段计时钩子（默认不启用）：探针在页面上设 CM.__mark = name => {...} 后，各段耗时会累加到 CM.__perf，
  // 用来定位「某张图开局慢」到底慢在需求表、地铁最短路径、方式选择还是客流加载。没有设钩子时只是几次空判断。
  function pmark(name) { if (CM.__mark) CM.__mark(name); }
  CM.pmark = pmark;
  const PK = ['hw', 'sc', 'sh', 'md', 'lz', 'hb'], NPK = 6;
  const CH_K = 6;   // 每条有向 OD 最多缓存 6 组进出站组合（与 ACC_MAX 对齐，防止大区多站饿死）
  const HW = 0, SH = 2, LZ = 4;
  const skimKeys = new WeakMap(); let skimSerial = 0;
  const DT = ['wd', 'we'];
  // 地铁相关的统计量：夜间时段只运营到 24 时（按 0.9 折算）
  const METRO_KEYS = new Set(['metro', 'fare', 'metroPkm', 'metroTime', 'mHW', 'mSC', 'mSH', 'mMD', 'mLZ', 'mHB', 'indM', 'mfHi', 'mfMid', 'mfLo', 'mdSh', 'mdMd', 'mdLg']);
  const TKEY = ['tHW', 'tSC', 'tSH', 'tMD', 'tLZ', 'tHB'], MKEY = ['mHW', 'mSC', 'mSH', 'mMD', 'mLZ', 'mHB'];
  CM.TRIP_KEYS = PK;

  // ---------------- 汽车分配：并行最短路（v2.1） ----------------
  // 每个起点小区一棵道路最短路树：写出到各小区的汽车行程时间 / 里程（行程时间表的一行），并把该起点的汽车需求沿树回溯到路段。
  // 起点按「本次需要计算的起点列表」固定分成 CAR_BLOCKS 块：每块的路段流量在块内按起点顺序累加，各块再按块顺序合计。
  // 分块与工作线程数量无关，因此多线程与单线程（不支持 Worker、同步求解或工作线程出错时）结果逐位相同；
  // 与 v2.0 的逐起点累加相比只有浮点舍入级别的差异，最短路、需求与分配规则不变。
  // 下面三个函数会原样复制到工作线程中执行（不能引用外部变量，INF 在两边都定义为 1e30）
  const CAR_BLOCKS = 32;
  // 求解生成器在等待工作线程时让出的值：外层循环（实时求解、跳月、预测）见到它就不再空转，让工作线程的结果消息先进来
  const WAIT = CM.SIM_WAIT = Object.freeze({ wait: true });
  // 工作线程超时保护（v2.9.6）：只对没有完成任何分块的等待计时，超时则判定失败回退主线程。
  function* waitForWorker(pool, req, remaining) {
    let left = remaining(), lastProgress = performance.now();
    while (left > 0 && !req.failed) {
      yield WAIT;
      const now = performance.now(), current = remaining();
      if (current !== left) lastProgress = now;
      // 首次请求：线程池可能根本没起来（脚本错误、策略拦截、blob 编译失败）。
      // 这时候干等 30 秒会把开局卡在 5%，所以首次只用 6 秒判定，失败后立刻回退主线程。
      else if (!req.failed && now - lastProgress >= (pool.tight ? 3000 : 30000)) {
        pool.fail(pool.tight ? '工作线程首次未返回结果，改由主线程计算' : '工作线程长时间未返回结果');
      }
      left = current;
    }
  }
  // 同时交错执行的时段数（v2.1）：一个时段等汽车分配时，主线程先算其他时段的地铁路径与方式选择。
  // v2.3：12 个逻辑核心以上交错 4 个时段（方式选择线程随之增至 4 个），跳月 / 跳年少等工作线程；各时段互不依赖，结果与宽度无关
  const PIPE_W = 2;
  function carTree(G, time, origin, W, need, stamp) {
    const dist = W.dist, dkm = W.dkm, pred = W.pred, order = W.order, keys = W.heapK, values = W.heapV, mark = W.mark;
    const start = G.start, node = G.nodes, initial = G.times, km = G.km;
    const outStart = G.outStart, outArc = G.outArc, arcTo = G.arcTo, arcKm = G.arcKm;
    dist.fill(INF);
    let count = 0;
    for (let k = start[origin]; k < start[origin + 1]; k++) {
      const v = node[k], t = initial[k];
      if (t < dist[v]) {
        dist[v] = t; dkm[v] = km[k]; pred[v] = -1;
        let i = count++;
        while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= t) break; keys[i] = keys[p]; values[i] = values[p]; i = p; }
        keys[i] = t; values[i] = v;
      }
    }
    let no = 0;
    while (count) {
      const u = values[0], du = keys[0], n = --count;
      if (n > 0) {
        const key = keys[n], val = values[n];
        let i = 0;
        for (;;) {
          const left = i * 2 + 1; if (left >= n) break;
          const right = left + 1, child = right < n && keys[right] < keys[left] ? right : left;
          if (keys[child] >= key) break;
          keys[i] = keys[child]; values[i] = values[child]; i = child;
        }
        keys[i] = key; values[i] = val;
      }
      if (du > dist[u]) continue;
      order[no++] = u;
      if (need > 0 && mark[u] === stamp && --need === 0) break;
      for (let k = outStart[u]; k < outStart[u + 1]; k++) {
        const a = outArc[k], v = arcTo[a], nd = du + time[a];
        if (nd < dist[v]) {
          dist[v] = nd; dkm[v] = dkm[u] + arcKm[a]; pred[v] = a;
          let i = count++;
          while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= nd) break; keys[i] = keys[p]; values[i] = values[p]; i = p; }
          keys[i] = nd; values[i] = v;
        }
      }
    }
    return no;
  }
  // 起点 o：行程时间与里程写入 outT / outK 的 off 起一行（不可达的小区不写，保留原值；工作线程的行预先填 NaN 表示「未写」），
  // 流量累加到本块的 auxP；不可达条目保留原值。
  // v2.7.1 行程表只存用得到的小区对：dests[q0..q1) 为起点 o 需要的终点小区（升序），dem[q] 为对应的汽车需求，
  // 结果写入 outT / outK[q - shift]（不可达的不写，保持调用方填好的 NaN）。终点按小区编号升序处理，
  // 需求只出现在这些小区对上，所以路段流量的累加顺序与逐个小区遍历完全相同，结果逐位一致
  function carOriginRow(G, time, o, dests, q0, q1, dem, W, outT, outK, shift, auxP) {
    const dist = W.dist, dkm = W.dkm, pred = W.pred, order = W.order, accN = W.accN, arcFrom = G.arcFrom;
    const connStart = G.start, connNode = G.nodes, connTime = G.times, connKm = G.km;
    // 终点小区的接入节点都标出来，搜索到它们全部定下来为止（v2.7.1，见 carTree）；没有要算的终点就不搜
    const mark = W.mark;
    if (W.stamp >= 2147480000) { mark.fill(0); W.stamp = 0; }
    const stamp = ++W.stamp;
    let need = 0;
    for (let q = q0; q < q1; q++) {
      const d = dests[q];
      if (d === o) continue;
      for (let k = connStart[d]; k < connStart[d + 1]; k++) { const nd = connNode[k]; if (mark[nd] !== stamp) { mark[nd] = stamp; need++; } }
    }
    const no = need > 0 ? carTree(G, time, o, W, need, stamp) : 0;
    for (let q = q0; q < q1; q++) {
      const d = dests[q];
      if (d === o) continue;
      let best = INF, bk = 0, bn = -1;
      for (let k = connStart[d]; k < connStart[d + 1]; k++) { const nd = connNode[k], v = dist[nd] + connTime[k]; if (v < best) { best = v; bk = dkm[nd] + connKm[k]; bn = nd; } }
      if (bn < 0 || best >= INF) continue;
      outT[q - shift] = best; outK[q - shift] = bk;
      const x = dem[q];
      if (x > 0) accN[bn] += x;
    }
    for (let q = no - 1; q >= 0; q--) {
      const n = order[q], a = accN[n];
      if (a > 0) { const e = pred[n]; if (e >= 0) { auxP[e] += a; accN[arcFrom[e]] += a; } accN[n] = 0; }
    }
  }
  function carWork(G) {
    return { dist: new Float64Array(G.nN), dkm: new Float32Array(G.nN), pred: new Int32Array(G.nN), order: new Int32Array(G.nN), accN: new Float64Array(G.nN), heapK: new Float64Array(G.nA + 4), heapV: new Int32Array(G.nA + 4), mark: new Int32Array(G.nN), stamp: 0 };
  }
  // 工作线程入口：收到道路图（每次路网变化一次）与计算块，逐起点计算并回传（缓冲区转移，不复制）。
  // 稀疏块用 JavaScript 提前结束，稠密块仍可由现有 WASM 内核计算。
  function carWorkerMain() {
    let G = null, W = null, kernel = null, module = null;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'graph') { G = m.G; W = null; kernel = null; module = m.kernel; return; }
      if (m.type !== 'block') return;
      if (!G || G.id !== m.gid) { postMessage({ req: m.req, b: m.b, stale: true }); return; }
      // 本块各起点需要的终点：tDest[tStart[i]..tStart[i+1])，需求 dem 与之对齐；结果也只回传这些终点（v2.7.1）
      const n = m.origins.length, tStart = m.tStart, tDest = m.tDest, nt = tDest.length;
      const rowsT = new Float32Array(nt).fill(NaN), rowsK = new Float32Array(nt).fill(NaN);
      if (module && nt >= n * G.Z * 0.75) {
        try {
          if (!kernel) kernel = roadKernelWorker(module, G);
          const dense = new Float32Array(n * G.Z);
          for (let i = 0; i < n; i++) for (let q = tStart[i]; q < tStart[i + 1]; q++) dense[i * G.Z + tDest[q]] = m.dem[q];
          const result = kernel.solve({ origins: m.origins, dem: dense, time: m.time });
          for (let i = 0; i < n; i++) for (let q = tStart[i]; q < tStart[i + 1]; q++) {
            const k = i * G.Z + tDest[q]; rowsT[q] = result.rowsT[k]; rowsK[q] = result.rowsK[k];
          }
          postMessage({ req: m.req, b: m.b, rowsT, rowsK, aux: result.aux, kernel: true }, [rowsT.buffer, rowsK.buffer, result.aux.buffer]);
          return;
        } catch (e) { module = kernel = null; }
      }
      if (!W) W = carWork(G);
      const aux = new Float32Array(G.nA);
      for (let i = 0; i < n; i++) carOriginRow(G, m.time, m.origins[i], tDest, tStart[i], tStart[i + 1], m.dem, W, rowsT, rowsK, 0, aux);
      postMessage({ req: m.req, b: m.b, rowsT: rowsT, rowsK: rowsK, aux: aux }, [rowsT.buffer, rowsK.buffer, aux.buffer]);
    };
  }
  // 道路图（随 roadData 一起缓存）：工作线程与主线程使用同一份紧凑数组
  function carGraph(model) {
    const rd = model.roadData, road = model.road;
    if (rd.G) return rd.G;
    rd.G = { id: ++CarPool.gseq, Z: model.Z, nN: road.nN, nA: road.nA, outStart: road.outStart, outArc: road.outArc, arcTo: road.arcTo, arcFrom: road.arcFrom,
      start: rd.start, nodes: rd.nodes, times: rd.times, km: rd.km, zones: rd.zones, arcKm: rd.arcKm };
    return rd.G;
  }
  // 工作线程池：页面内用 Blob 创建（桌面 CSP 已允许 blob: 工作线程）；无法创建或出错时整体退回主线程计算。
  // 道路线程按可用逻辑核心分配，最多 24 个，为方式选择、界面与 GPU 驱动保留至少四分之一；分块数固定，线程数不改变结果。每个线程同时排队两块，
  // 算完一块马上开始下一块，不必等主线程转发。onReq 在一次分配全部完成（或改为主线程计算）时调用，供跳月 / 跳年立即继续
  function workerPlan() {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const cores = Math.max(1, Number(nav.hardwareConcurrency) || 2), memory = Number(nav.deviceMemory) || 8;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const cap = memory <= 2 ? 1 : memory <= 4 || touch ? 4 : 8;
    const total = Math.max(1, Math.min(cap, cores - (cores >= 4 ? 2 : 1)));
    const mode = total >= 6 ? 2 : total >= 3 ? 1 : 0;
    const metro = total >= 6 ? 2 : total >= 4 ? 1 : 0;
    // 桌面快进期间地图降频，可临时借用更多线程；触屏及低内存设备仍用原来的总上限（#15）
    const fastCap = !touch && memory >= 8 && cores >= 12 ? 16 : cap;
    const fastTotal = Math.max(total, Math.min(fastCap, cores - (cores >= 8 ? 2 : 1)));
    return { road: total - mode - metro, mode: mode, metro: metro, fastTotal: fastTotal, fastPeriods: fastCap > cap ? 4 : PIPE_W };
  }
  const CAR_DEPTH = 2;
  const CarPool = {
    gseq: 0, rseq: 0, list: null, off: false, queue: [], reqs: new Map(), onReq: null, stats: {wasm:0,js:0},
    size: function () { return workerPlan().road; },
    ready: function () {
      if (this.off) return false;
      const plan = workerPlan(), game = CM.game;
      const fast = game && game.jumping && !this.extraUnavailable;
      const metro = game && game.model && game.model.net && game.model.net.N < 48 ? 0 : plan.metro;
      const size = (fast ? Math.max(plan.road, plan.fastTotal - plan.mode - metro) : plan.road) + (this.extra || 0);
      if (!(game && game.jumping)) while (this.list && this.list.length > size) {
        const slot = this.list[this.list.length - 1];
        if (!slot.fastOnly || slot.n) break;
        this.list.pop().w.terminate();
      }
      if (this.list && this.list.length >= size) return true;
      let url;
      try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) throw new Error('Worker 不可用');
        const kernel = CM.RoadKernel;
        const src = '"use strict";\nconst INF = 1e30;\n' + (kernel ? kernel.worker.toString() : 'function roadKernelWorker(){return null;}') + '\n' + [carTree, carOriginRow, carWork, carWorkerMain].map(function (f) { return f.toString(); }).join('\n') + '\ncarWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const self = this;
        if (!this.list) this.list = [];
        for (let i = this.list.length; i < size; i++) {
          const w = new Worker(url), slot = { w: w, n: 0, gid: 0, fastOnly: i >= plan.road };
          w.onmessage = function (e) { self.done(slot, e.data); };
          w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); self.fail('工作线程出错：' + ((e && e.message) || '未知错误')); };
          w.onmessageerror = function () { self.fail('工作线程消息无法读取'); };
          this.list.push(slot);
        }
        return true;
      } catch (e) {
        if (this.list && this.list.length >= plan.road) { this.extraUnavailable = true; return true; }
        this.fail(String(e && e.message || e)); return false;
      } finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true; this.why = why;
      if (this.list) for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null;
      for (const r of this.reqs.values()) r.failed = true;   // 未完成的块由主线程补算
      this.reqs.clear(); this.queue = [];
      if (typeof console !== 'undefined') console.warn('交通求解改为主线程计算：' + why);
      this.notify();
    },
    release: function () {
      if (!this.list) return true;
      if (this.reqs.size || this.queue.length || this.list.some(function (s) { return s.n > 0; })) return false;
      for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; return true;
    },
    notify: function () {
      if (!this.onReq || this.notifying) return;
      this.notifying = true;
      const self = this;
      // 创建工作线程失败时也会通知；在当前生成器让出后恢复，避免同步重入 gen.next()。
      Promise.resolve().then(function () {
        self.notifying = false;
        if (self.onReq) { try { self.onReq(); } catch (e) { if (typeof console !== 'undefined') console.error(e); } }
      });
    },
    // 提交一次分配：blocks 为 [{ origins, dem }]；alive() 为假时（求解已被放弃）尚未发出的块直接丢弃
    submit: function (G, time, blocks, alive) {
      const req = { id: ++this.rseq, G: G, time: Float32Array.from(time), res: new Array(blocks.length), remaining: 0, failed: false, alive: alive };
      blocks.forEach(function (b, i) { if (b.origins.length) { req.remaining++; this.queue.push({ req: req, b: i, origins: b.origins, tStart: b.tStart, tDest: b.tDest, dem: b.dem }); } else req.res[i] = null; }, this);
      if (req.remaining) this.reqs.set(req.id, req);
      this.pump();
      return req;
    },
    pump: function () {
      if (!this.list) return;
      // 先让每个线程都有一块，再补第二块（排队深度 CAR_DEPTH）。实时求解给渲染留出核心，载入和快进使用全部可用道路线程（#15）
      const game = CM.game, n = this.list.length;
      const share = CM.R && CM.R.interacting ? 0.5 : 0.75;
      const firstExtra = game && game.jumping ? -1 : this.list.findIndex(function (slot) { return slot.fastOnly; });
      const normal = firstExtra < 0 ? n : firstExtra;
      const slots = (game && game.jumping) || !game || (CM.isLoading && CM.isLoading()) ? normal : Math.max(1, Math.ceil(normal * share));
      for (let depth = 1; depth <= CAR_DEPTH; depth++) for (let si = 0; si < slots; si++) {
        const s = this.list[si];
        if (s.n >= depth) continue;
        let t = null;
        while (this.queue.length) {
          const c = this.queue.shift();
          if (c.req.alive()) { t = c; break; }
          c.req.abandoned = true;
          if (--c.req.remaining <= 0) this.reqs.delete(c.req.id);
        }
        if (!t) return;
        try {
          if (s.gid !== t.req.G.id) { const msg = { type: 'graph', G: t.req.G, kernel: CM.RoadKernel && CM.RoadKernel.module }; try { s.w.postMessage(msg); } catch (e) { msg.kernel = null; s.w.postMessage(msg); } s.gid = t.req.G.id; }
          s.n++;
          s.w.postMessage({ type: 'block', req: t.req.id, b: t.b, gid: t.req.G.id, time: t.req.time, origins: t.origins, tStart: t.tStart, tDest: t.tDest, dem: t.dem }, [t.tStart.buffer, t.tDest.buffer, t.dem.buffer]);
        } catch (e) { this.fail('工作线程消息发送失败：' + (e && e.message || e)); return; }
      }
    },
    done: function (slot, m) {
      if (!m.stale) this.stats[m.kernel ? 'wasm' : 'js']++;
      slot.n = Math.max(0, slot.n - 1);
      const req = this.reqs.get(m.req);
      let fin = false;
      if (req) {
        if (m.stale) req.failed = true;
        else req.res[m.b] = { rowsT: m.rowsT, rowsK: m.rowsK, aux: m.aux };
        if (--req.remaining <= 0) { this.reqs.delete(req.id); fin = true; }
        else if (req.failed) fin = true;
      }
      this.pump();
      if (fin) this.notify();
    },
  };
  CM.CarPool = CarPool;
  // 方式选择是大线网中最重的主线程任务。每次迭代仍按原起点、去返程与统计累加顺序
  // 完整执行，只把计算搬到独立线程；不拆分求和，不降低精度。需求和接驳表按版本缓存，
  // 变化的行程表与结果缓冲区往返转移并复用，避免每帧复制整份需求或保留旧城市。
  // 地铁最短路与客流回溯的固定分段数：只影响计算顺序，线程数不影响结果
  const SKIM_BLOCKS = 16;
  const OD_OUT = ['carDem', 'hasCar', 'S', 'pT', 'pM', 'segS', 'zTrips', 'zMetro', 'zAccess', 'zCW', 'zCT', 'desTot', 'desMetro',
    'zDest', 'zDestM', 'fIn', 'fInM', 'fOut', 'fOutM', 'fP', 'fPM', 'DS', 'choices', 'chW', 'zBgR', 'zBgF', 'bgDS', 'bgS'];
  const OD_FIXED = ['Z', 'NZ', 'B', 'odStart', 'odDest', 't0', 't1', 't2', 't3', 't4', 't5', 'hostZ', 'nx', 'ny', 'kmPerCell', 'blocks', 'pkO', 'pkR', 'ckR', 'coN', 'coOf'];
  const OD_MOVE = { gtS: 1, tmS: 1, kmS: 1, trS: 1, brS: 1, coIdS: 1, coKmS: 1 };
  const OD_INPUT = ['N', 'co', 'cr', 'facW', 'facWe', 'odOk', 'skT', 'skK', 'zJ', 'cpk', 'park', 'vot', 'carAccess',
    'walkW', 'occ', 'theta', 'fareFlat', 'fareKm0', 'fareStep', 'fareInc', 'fareCap', 'fareTab', 'fareFlatT', 'fareKm0T', 'fareStepT', 'fareIncT', 'fareCapT', 'fareTabT', 'fareFlatB', 'fareKm0B', 'fareStepB', 'fareIncB', 'fareCapB', 'fareTabB', 'bgShare', 'bgSpeed', 'bgWait', 'bgFare', 'roadKeep', 'bgRoad', 'bgSlow', 'accOk', 'gtS', 'tmS', 'kmS', 'trS', 'brS', 'coIdS', 'coKmS', 'perMin', 'capSh', 'capLz', 'habit', 'habAsc', 'habLite', 'hubAsc', 'hubAscLong', 'hubFeed', 'hubFeedLong', 'hubEligible', 'hubLong', 'facExt', 'distShortMax', 'distMidMax',
    'bgNB', 'bgG', 'bgA', 'bgF', 'bgKM', 'bgZs', 'bgZg', 'bgZt', 'bgMax', 'stTheta', 'stGap'];  function odWorkerMain() {
    let basis = null, id = 0, work = {};
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'basis') { basis = m.data; id = m.id; return; }
      if (m.type === 'recycle') { work = m.data; return; }
      if (m.type !== 'solve') return;
      if (!basis || id !== m.id) { postMessage({ req: m.req, stale: true }); return; }
      const K = Object.assign({}, basis, m.input), out = {}, transfer = [];
      for (const spec of m.output) {
        const key = spec[0];
        if (!spec[1]) { K[key] = out[key] = null; continue; }
        let a = work[key];
        if (!a || a.constructor.name !== spec[1] || a.length !== spec[2]) a = new globalThis[spec[1]](spec[2]);
        a.fill(key === 'choices' ? -2 : 0);
        K[key] = out[key] = a; transfer.push(a.buffer);
      }
      K.cO = new Float64Array(6); K.cR = new Float64Array(6);
      for (let i = 0; i < K.Z; i++) odOrigin(K, i);
      for (const key in m.input) if (ArrayBuffer.isView(m.input[key])) transfer.push(m.input[key].buffer);
      work = {};
      postMessage({ req: m.req, out: out, input: m.input }, transfer);
    };
  }
  const OdPool = {
    list: null, off: false, seq: 0, keySeq: 0, queue: [],
    ready: function () {
      if (this.off || !workerPlan().mode) return false;
      if (this.list) return true;
      let url;
      try {
        const src = '"use strict";\nconst INF=1e30,HW=0,SH=2,LZ=4,NPK=6,CH_K=6;\nconst U={dist:' + U.dist.toString() + '};\n' +
          odOrigin.toString() + '\n' + odWorkerMain.toString() + '\nodWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        this.list = [];
        const count = workerPlan().mode;
        for (let i = 0; i < count; i++) {
          const w = new Worker(url), slot = { w: w, key: 0, req: null, buffers: {} };
          w.onmessage = e => this.done(slot, e.data);
          w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); this.fail((e && e.message) || '工作线程出错'); };
          w.onmessageerror = () => this.fail('工作线程消息无法读取');
          this.list.push(slot);
        }
        return true;
      } catch (e) { this.fail(String(e && e.message || e)); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true; this.why = why;
      for (const s of this.list || []) {
        if (s.req) { s.req.failed = true; s.req.K = null; }
        try { s.w.terminate(); } catch (e) { /* 已结束 */ }
      }
      for (const r of this.queue) { r.failed = true; r.K = null; }
      this.list = null; this.queue = [];
      if (typeof console !== 'undefined') console.warn('方式选择改为主线程计算：' + why);
      CarPool.notify();
    },
    release: function () {
      if (!this.list) return true;
      if (this.queue.length || this.list.some(s => s.req)) return false;
      for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; return true;
    },
    submit: function (model, K, od, fn, alive) {
      let version = model._odWorkerVersion;
      if (!version || version.od !== od || version.fn !== fn || version.acc !== K.acc) {
        version = model._odWorkerVersion = { id: ++this.keySeq, od: od, fn: fn, acc: K.acc };
      }
      const r = { id: ++this.seq, key: version.id, K: K, alive: alive, done: false, failed: false };
      this.queue.push(r); this.pump(); return r;
    },
    pump: function () {
      // 及时释放已取消、换图或过时的请求，不让排队的闭包长期持有旧模型。
      this.queue = this.queue.filter(r => { if (r.alive()) return true; r.failed = true; r.done = true; r.K = null; return false; });
      for (const s of this.list || []) {
        if (s.req || !this.queue.length) continue;
        const r = this.queue.shift(), K = r.K;
        s.req = r;
        try {
          if (s.key !== r.key) {
            const data = {}, transfer = [];
            for (const key of OD_FIXED) {
              const v = K[key]; data[key] = ArrayBuffer.isView(v) ? v.slice() : v;
              if (ArrayBuffer.isView(data[key])) transfer.push(data[key].buffer);
            }
            data.acc = K.acc ? { zCov: K.acc.zCov, zl: K.acc.zl, zFeedS: K.acc.zFeedS, zFeedD: K.acc.zFeedD, zFeedLongS: K.acc.zFeedLongS, zFeedLongD: K.acc.zFeedLongD } : null;
            s.w.postMessage({ type: 'basis', id: r.key, data: data }, transfer); s.key = r.key;
          }
          const input = {}, transfer = [];
          for (const key of OD_INPUT) {
            const v = K[key];
            if (ArrayBuffer.isView(v) && OD_MOVE[key]) { input[key] = v; transfer.push(v.buffer); }
            else if (ArrayBuffer.isView(v)) {
              let a = s.buffers[key];
              if (!a || a.constructor !== v.constructor || a.length !== v.length) a = new v.constructor(v.length);
              a.set(v); input[key] = a; transfer.push(a.buffer);
            } else input[key] = v;
          }
          s.buffers = {};
          const output = OD_OUT.map(key => [key, K[key] ? K[key].constructor.name : null, K[key] ? K[key].length : 0]);
          s.w.postMessage({ type: 'solve', id: r.key, req: r.id, input: input, output: output }, transfer);
        } catch (e) { this.fail(String(e && e.message || e)); return; }
      }
    },
    done: function (s, m) {
      const r = s.req;
      if (!r || r.id !== m.req) { this.fail('方式选择请求不匹配'); return; }
      try {
        if (m.stale) r.failed = true;
        else {
          if (!r.alive()) r.failed = true;
          else for (const key of OD_OUT) if (m.out[key]) r.K[key].set(m.out[key]);
          const sk = r.K.skimStore;
          if (sk) {
            sk.gt = m.input.gtS; sk.tm = m.input.tmS; sk.km = m.input.kmS; sk.tr = m.input.trS; sk.br = m.input.brS;
            if (m.input.coIdS) sk.coId = m.input.coIdS;
            if (m.input.coKmS) sk.coKm = m.input.coKmS;
          }
          delete m.input.gtS; delete m.input.tmS; delete m.input.kmS; delete m.input.trS; delete m.input.brS;
          delete m.input.coIdS; delete m.input.coKmS;
          s.buffers = m.input;
          const transfer = OD_OUT.filter(key => m.out[key]).map(key => m.out[key].buffer);
          s.w.postMessage({ type: 'recycle', data: m.out }, transfer);
        }
        r.done = true; r.K = null; s.req = null;
        this.pump(); CarPool.notify();
      } catch (e) { this.fail(String(e && e.message || e)); }
    },
  };
  CM.OdPool = OdPool;
  // 地铁最短路（广义成本）也放到工作线程（v2.3 高密度线网）：每次迭代要为每座车站算一棵最短路树，
  // 六百多座车站时主线程上要算一两秒、按帧切片后改线等待很久。各线程分摊一段起点，算完把这些起点的行转移回来、
  // 拷入同一套数组；算法与主线程完全相同（同一个 metroTree），结果逐位一致。工作线程不可用时照旧在主线程计算
  function skimWorkerMain() {
    let net = null, id = 0, heap = null, work = null;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'net') {
        net = m.net; id = m.id; heap = new Heap(1024);
        const coN = net.coN | 0;
        work = { dist: new Float64Array(net.nNodes), dtm: new Float32Array(net.nNodes), dkm: new Float32Array(net.nNodes), dtr: new Float32Array(net.nNodes), dbr: new Float32Array(net.nNodes), tw: loadTemp(net.nNodes, net.nE),
          predU: coN > 1 ? new Int32Array(net.nNodes) : null, predE: coN > 1 ? new Int32Array(net.nNodes) : null,
          dcoId: coN > 1 ? new Uint8Array(net.nNodes * 4) : null, dcoKm: coN > 1 ? new Float32Array(net.nNodes * 4) : null };
        return;
      }
      if (!net || id !== m.id) { postMessage({ req: m.req, part: m.part, stale: true }); return; }
      const N = net.N, nn = net.nNodes, n = m.s1 - m.s0;
      if (m.type === 'load') {
        // 客流按快慢分摊（Dial）：只用本段的路径表，结果与路径表一起交还
        const out = { load: new Float32Array(net.nE), stIn: new Float32Array(N), stOut: new Float32Array(N) };
        metroLoadBlock(N, nn, net, m.cost, m.D, m.s0, m.dq, m.order, m.nOrd, m.s0, m.s0, m.s1, out, work.tw, m.th, m.gap);
        postMessage({ req: m.req, part: m.part, s0: m.s0, s1: m.s1, load: out.load, stIn: out.stIn, stOut: out.stOut, dq: m.dq, order: m.order, nOrd: m.nOrd, D: m.D }, [out.load.buffer, out.stIn.buffer, out.stOut.buffer, m.dq.buffer, m.order.buffer, m.nOrd.buffer, m.D.buffer]);
        return;
      }
      if (m.type !== 'skim') return;
      // 上一轮的路径表还回来继续用：每轮不再重新申请上百 MB 内存
      const old = m.reuse, fit = old && old.dq && old.dq.length === n * nn, P16 = nn < 65535 && net.nE < 65535 ? Uint16Array : Int32Array;
      const coN = net.coN | 0;
      const store = { gt: new Float32Array(n * N), tm: new Float32Array(n * N), km: new Float32Array(n * N), tr: new Float32Array(n * N), br: new Float32Array(n * N),
        coId: coN > 1 ? new Uint8Array(n * N * 4) : null, coKm: coN > 1 ? new Float32Array(n * N * 4) : null,
        dq: fit ? old.dq : new P16(n * nn), order: fit ? old.order : new P16(n * nn), nOrd: fit ? old.nOrd : new Int32Array(n) };
      for (let s = m.s0; s < m.s1; s++) metroTree(net, m.cost, m.tAct, s, work, store, heap, m.tpen, m.s0);
      const tr = [store.gt.buffer, store.tm.buffer, store.km.buffer, store.tr.buffer, store.br.buffer, store.dq.buffer, store.order.buffer, store.nOrd.buffer];
      if (store.coId) tr.push(store.coId.buffer, store.coKm.buffer);
      postMessage({ req: m.req, part: m.part, s0: m.s0, s1: m.s1, store: store }, tr);
    };
  }
  const SkimPool = {
    list: null, off: false, seq: 0, netSeq: 0, queue: [], keys: new WeakMap(),
    size: function () { return workerPlan().metro; },
    ready: function () {
      if (this.off || !this.size()) return false;
      if (this.list) return true;
      let url;
      try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) throw new Error('Worker 不可用');
        const H = U.Heap, hp = H.prototype;
        const src = '"use strict";\nconst INF=' + INF + ';\n' + H.toString() + '\nHeap.prototype.clear=' + hp.clear.toString() + '\nHeap.prototype.push=' + hp.push.toString() + '\nHeap.prototype.pop=' + hp.pop.toString() + ';\n' +
          metroTree.toString() + '\n' + metroLoadBlock.toString() + '\n' + loadTemp.toString() + '\n' + skimWorkerMain.toString() + '\nskimWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        this.list = [];
        for (let i = 0; i < this.size(); i++) {
          const w = new Worker(url), slot = { w: w, netId: 0, job: null };
          w.onmessage = e => this.done(slot, e.data);
          w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); this.fail((e && e.message) || '工作线程出错'); };
          w.onmessageerror = () => this.fail('地铁最短路消息无法读取');
          this.list.push(slot);
        }
        return true;
      } catch (e) { this.fail(String(e && e.message || e)); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true;
      for (const s of this.list || []) { if (s.job) s.job.req.failed = true; try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      for (const j of this.queue) j.req.failed = true;
      this.list = null; this.queue = [];
      if (typeof console !== 'undefined') console.warn('地铁最短路改为主线程计算：' + why);
      CarPool.notify();
    },
    release: function () {
      if (!this.list) return true;
      if (this.queue.length || this.list.some(s => s.job)) return false;
      for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; return true;
    },
    // 提交一次全网最短路：起点固定分成 SKIM_BLOCKS 段（与线程数无关，结果逐位一致）；req.done 后 req.parts 为各段结果。
    // reuse：上一轮这份存储的各段缓冲区，交给线程继续用
    submit: function (net, cost, tAct, tpen, reuse) {
      let nid = this.keys.get(net); if (!nid) { nid = ++this.netSeq; this.keys.set(net, nid); }
      const N = net.N, k = Math.min(N, SKIM_BLOCKS), req = { id: ++this.seq, net: net, nid: nid, parts: [], left: 0, done: false, failed: false };
      for (let i = 0; i < k; i++) {
        const s0 = Math.floor(N * i / k), s1 = Math.floor(N * (i + 1) / k); if (s1 <= s0) continue;
        const old = reuse && reuse[req.parts.length];
        req.left++; this.queue.push({ type: 'skim', req: req, part: req.parts.length, s0: s0, s1: s1, cost: cost, tAct: tAct, tpen: tpen, reuse: old && old.s0 === s0 && old.s1 === s1 ? old.store : null });
        req.parts.push(null);
      }
      if (!req.left) req.done = true;
      this.pump(); return req;
    },
    // 提交客流分摊：路径表与本轮边费用交给线程，算完连同各段的区间客流一起交还
    submitLoad: function (net, parts, D, N, cost, th, gap) {
      let nid = this.keys.get(net); if (!nid) { nid = ++this.netSeq; this.keys.set(net, nid); }
      const req = { id: ++this.seq, net: net, nid: nid, parts: [], left: 0, done: false, failed: false };
      parts.forEach(function (p, i) {
        req.left++; req.parts.push(null);
        this.queue.push({ type: 'load', req: req, part: i, s0: p.s0, s1: p.s1, D: D.slice(p.s0 * N, p.s1 * N), dq: p.store.dq, order: p.store.order, nOrd: p.store.nOrd, cost: cost.slice(), th: th, gap: gap });
      }, this);
      if (!req.left) req.done = true;
      this.pump(); return req;
    },
    pump: function () {
      for (const s of this.list || []) {
        if (s.job || !this.queue.length) continue;
        const j = this.queue.shift(); s.job = j;
        try {
          if (s.netId !== j.req.nid) {
            const n = j.req.net;
            s.w.postMessage({ type: 'net', id: j.req.nid, net: { N: n.N, nNodes: n.nNodes, nE: n.nE, outStart: n.outStart, outEdge: n.outEdge, inStart: n.inStart, inEdge: n.inEdge, eTo: n.eTo, eKm: n.eKm, eFrom: n.eFrom, eTram: n.eTram, eBus: n.eBus, eCo: n.eCo, coN: n.coN | 0, exits: n.exits } });
            s.netId = j.req.nid;
          }
          if (j.type === 'load') { s.w.postMessage({ type: 'load', id: j.req.nid, req: j.req.id, part: j.part, s0: j.s0, s1: j.s1, D: j.D, dq: j.dq, order: j.order, nOrd: j.nOrd, cost: j.cost, th: j.th, gap: j.gap }, [j.D.buffer, j.dq.buffer, j.order.buffer, j.nOrd.buffer, j.cost.buffer]); j.D = j.dq = j.order = j.nOrd = j.cost = null; }
          else {
            const u = j.reuse, tr = u && u.dq ? [u.dq.buffer, u.order.buffer, u.nOrd.buffer] : [];
            s.w.postMessage({ type: 'skim', id: j.req.nid, req: j.req.id, part: j.part, s0: j.s0, s1: j.s1, cost: j.cost, tAct: j.tAct, tpen: j.tpen, reuse: u }, tr); j.reuse = null;
          }
        } catch (e) { this.fail(String(e && e.message || e)); return; }
      }
    },
    done: function (s, m) {
      const j = s.job; s.job = null;
      if (!j || j.req.id !== m.req) { if (j) j.req.failed = true; this.fail('地铁最短路请求不匹配'); return; }
      if (m.stale) j.req.failed = true;
      else { j.req.parts[m.part] = m; if (--j.req.left <= 0) j.req.done = true; }
      this.pump();
      if (j.req.done || j.req.failed) CarPool.notify();
    },
  };
  CM.SkimPool = SkimPool;
  // 单个起点的方式选择与统计：对起点 i 的每条需求记录，先算去程（i → j）再算返程（j → i）。
  // 汽车广义成本、最优接驳车站对（同一迭代内缓存胜出的组合）、Logit 地铁选择、新增购物 / 休闲出行（有上限），
  // 并按顺序累加全网统计（S、分目的 pT / pM）、小区与设施的吸引统计、期望线与汽车需求。
  // 需要的数组一次性读入局部变量；运算与累加顺序固定，结果与逐次调用完全相同
  function odOrigin(K, i) {
    const Z = K.Z, NZ = K.NZ, N = K.N, B = K.B;
    const odStart = K.odStart, odDest = K.odDest, t0 = K.t0, t1 = K.t1, t2 = K.t2, t3 = K.t3, t4 = K.t4, t5 = K.t5;
    const co = K.co, cr = K.cr, cO = K.cO, cR = K.cR, facW = K.facW, facWe = K.facWe, odOk = K.odOk;
    const hostZ = K.hostZ, nx = K.nx, ny = K.ny, skT = K.skT, skK = K.skK, kmPerCell = K.kmPerCell;
    const cpk = K.cpk, park = K.park, vot = K.vot, carAccess = K.carAccess, walkW = K.walkW, occ = K.occ, theta = K.theta, fareFlat = K.fareFlat;
    const fareKm0 = K.fareKm0, fareStep = K.fareStep, fareInc = K.fareInc, fareCap = K.fareCap, fareTab = K.fareTab, fareTabN = fareTab.length - 1;
    // 轻轨类票制（v3.23 电车 / v-bus 公交）：与地铁各算各的，换乘时各段相加；
    // 没有任何轻轨线时这些字段为空，走原来的地铁单一票制（结果与旧版逐位一致）
    const fareFlatT = K.fareFlatT, fareKm0T = K.fareKm0T, fareStepT = K.fareStepT, fareIncT = K.fareIncT, fareCapT = K.fareCapT, fareTabT = K.fareTabT, fareTabTN = fareTabT ? fareTabT.length - 1 : 0, trS = K.trS;
    const fareFlatB = K.fareFlatB, fareKm0B = K.fareKm0B, fareStepB = K.fareStepB, fareIncB = K.fareIncB, fareCapB = K.fareCapB, fareTabB = K.fareTabB, fareTabBN = fareTabB ? fareTabB.length - 1 : 0, brS = K.brS;
    // 单段票价：按该段里程与对应票制算钱，并折成 faresTab 的分钟惩罚索引
    function legFare(m, flat, km0, step, inc, cap, tab, tabN) {
      let f = flat, n = 0;
      if (inc > 0 && m > km0) { n = Math.ceil((m - km0) / step - 1e-9); f += n * inc; if (cap > 0 && f > cap) f = cap; }
      return { fare: f, tab: tab[n > tabN ? tabN : n] };
    }
    // 各公司分开计价（v3.89）：地铁里程按公司拆开，各自按本公司的票制计费后相加。
    // 采用每 OD 最多 4 家的紧凑扁平槽（coIdS/coKmS）+ 稀疏脏槽清理，避免每 OD 扫描全部公司。
    const CO_N = K.coN | 0, CO_ID = K.coIdS, CO_KM = K.coKmS;
    const coHitId = CO_N > 1 && CO_ID && CO_KM ? new Int32Array(4) : null;
    const coHitFare = coHitId ? new Float64Array(4) : null;
    const coAccum = coHitId ? new Float64Array(CO_N) : null;
    const coDirty = coHitId ? new Int32Array(CO_N) : null;
    const coSeen = coHitId ? new Uint8Array(CO_N) : null;
    let coHitN = 0, coDirtyN = 0;
    const metroLeg = function (m, ob) {
      coHitN = 0;
      if (!coHitId) return legFare(m, fareFlat, fareKm0, fareStep, fareInc, fareCap, fareTab, fareTabN);
      const base4 = ob * 4;
      let total = 0, tab = 0;
      for (let slot = 0; slot < 4; slot++) {
        const c = CO_ID[base4 + slot];
        if (c === 255) break;
        const kc = CO_KM[base4 + slot];
        if (kc > 0.0005 && c < CO_N) {
          const g = legFare(kc, fareFlat, fareKm0, fareStep, fareInc, fareCap, fareTab, fareTabN);
          coHitId[coHitN] = c; coHitFare[coHitN] = g.fare; coHitN++;
          total += g.fare; tab += g.tab;
        }
      }
      if (!coHitN) return legFare(m, fareFlat, fareKm0, fareStep, fareInc, fareCap, fareTab, fareTabN);
      return { fare: total, tab: tab };
    };
    const bgShare = K.bgShare || 0, bgSpeed = K.bgSpeed, bgWait = K.bgWait, bgFare = K.bgFare, roadKeep = K.roadKeep || 0, bgRoad = K.bgRoad != null ? K.bgRoad : -1, bgSlow = K.bgSlow || 1;
    const acc = K.acc, accOk = K.accOk, zCov = acc ? acc.zCov : null, zl = acc ? acc.zl : null, choices = K.choices, chW = K.chW;
    // 选站分摊（#14，v5.82 升级）：每个有向小区对最多保留 CH_K=6 对进出站，并对「独立覆盖片区」车站防饿死与对称衰减
    const stTh = K.stTheta || 0.2, stGap = K.stGap || 12, chA = new Int32Array(CH_K), chB = new Int32Array(CH_K), chP = new Float64Array(CH_K);
    const cminA = new Float64Array(8), cminB = new Float64Array(8), bestBA = new Int8Array(8), bestAB = new Int8Array(8);
    const pairCode = new Int8Array(64), pairW = new Float64Array(64), pairUsed = new Uint8Array(64);
    const selCode = new Int8Array(CH_K), selW = new Float64Array(CH_K);
    const pkO = K.pkO, pkR = K.pkR, ckR = K.ckR;
    const gtS = K.gtS, tmS = K.tmS, kmS = K.kmS, DS = K.DS, perMin = K.perMin, capSh = K.capSh, capLz = K.capLz;
    const carDem = K.carDem, hasCar = K.hasCar, S = K.S, pT = K.pT, pM = K.pM;
    const habit = K.habit, habAsc = K.habAsc || 0, habLite = K.habLite || 0;
    const hubAsc = K.hubAsc || 0, hubAscLong = K.hubAscLong || hubAsc;   // 枢纽接驳（v2.9）：往返火车站、机场与图外长途接驳口的轨交倾向（分钟）
    const HF = K.hubFeed, zFeedS = acc && HF ? acc.zFeedS : null, zFeedD = acc && HF ? acc.zFeedD : null;   // 枢纽旅客打车 / 坐公交到附近车站（见 CFG.choice.hubFeed）
    const HFL = K.hubFeedLong, zFeedLongS = acc && HFL ? acc.zFeedLongS : null, zFeedLongD = acc && HFL ? acc.zFeedLongD : null;
    const hubLong = K.hubLong, facExt = K.facExt, segS = K.segS, dShMax = K.distShortMax || 10, dMdMax = K.distMidMax || 35;
    // 背景交通线路（v2.9）：站到站广义时间 bgG、实际时间 bgA、渡轮比例 bgF、里程 bgKM；各小区最近的 3 个车站 bgZs 与接驳时间 bgZg / bgZt
    const bgNB = K.bgNB || 0, bgG = K.bgG, bgA = K.bgA, bgF = K.bgF, bgKM = K.bgKM, bgZs = K.bgZs, bgZg = K.bgZg, bgZt = K.bgZt, bgMax = K.bgMax || 0;
    const zBgR = K.zBgR, zBgF = K.zBgF, bgDS = K.bgDS, bgS = K.bgS;
    const zCW = K.zCW, zCT = K.zCT, zTrips = K.zTrips, zMetro = K.zMetro, zAccess = K.zAccess, zJ = K.zJ, blocks = K.blocks, desTot = K.desTot, desMetro = K.desMetro;
    const zDest = K.zDest, zDestM = K.zDestM, fIn = K.fIn, fInM = K.fInM, fOut = K.fOut, fOutM = K.fOutM, fP = K.fP, fPM = K.fPM;
    for (let k = odStart[i]; k < odStart[i + 1]; k++) {
      const j = odDest[k];
      if (j >= Z && !odOk) continue;
      const fw = j >= Z && facW ? facWe[j - Z] : 1;
      let F1 = 0, F2 = 0, v;
      v = t0[k]; if (v) { const a = v * co[0] * fw, b = v * cr[0] * fw; cO[0] = a; cR[0] = b; F1 += a; F2 += b; } else { cO[0] = 0; cR[0] = 0; }
      v = t1[k]; if (v) { const a = v * co[1] * fw, b = v * cr[1] * fw; cO[1] = a; cR[1] = b; F1 += a; F2 += b; } else { cO[1] = 0; cR[1] = 0; }
      v = t2[k]; if (v) { const a = v * co[2] * fw, b = v * cr[2] * fw; cO[2] = a; cR[2] = b; F1 += a; F2 += b; } else { cO[2] = 0; cR[2] = 0; }
      v = t3[k]; if (v) { const a = v * co[3] * fw, b = v * cr[3] * fw; cO[3] = a; cR[3] = b; F1 += a; F2 += b; } else { cO[3] = 0; cR[3] = 0; }
      v = t4[k]; if (v) { const a = v * co[4] * fw, b = v * cr[4] * fw; cO[4] = a; cR[4] = b; F1 += a; F2 += b; } else { cO[4] = 0; cR[4] = 0; }
      v = t5[k]; if (v) { const a = v * co[5] * fw, b = v * cr[5] * fw; cO[5] = a; cR[5] = b; F1 += a; F2 += b; } else { cO[5] = 0; cR[5] = 0; }
      for (let dir = 0; dir < 2; dir++) {
        const isOut = dir === 0, o = isOut ? i : j, d = isOut ? j : i, F0 = isOut ? F1 : F2, comp = isOut ? cO : cR;
        // 逐公司票款是跨 OD / 跨方向复用的临时量：每个方向开头清零，否则本次没走到 metroLeg
        // 时会沿用上一次的 coHit/coScratch，把票款重复计到公司账上（分项合计 > 总票款）。
        if (coAccum && coDirtyN) {
          for (let qd = 0; qd < coDirtyN; qd++) { const c = coDirty[qd]; coAccum[c] = 0; coSeen[c] = 0; }
          coDirtyN = 0;
        }
        coHitN = 0;
        if (F0 <= 0) continue;
        const ho = hostZ[o], hd = hostZ[d], pi = isOut ? pkO[k] : pkR[k];
        let ct = Math.abs(skT[pi]), ck = Math.abs(skK[pi]);
        if (!(ct > 0) || ct >= INF) { const straight = U.dist(nx[o], ny[o], nx[d], ny[d]) * kmPerCell * 1.3; ct = straight / 16 * 60 + 3; ck = straight; }
        const carMoney = ck * cpk + park;
        let gtCar = ct + carAccess + carMoney / vot * 60, roadF = 1, tBg = 0;
        // 背景交通（v2.2）：非地铁出行中有 bgShare 比例乘坐电车、普通铁路、渡轮或步行，不占用道路；广义成本按比例混合
        // 路面公交（v3.0，bgRoad ≥ 0）：公交与小巴走道路，行程按拥堵后的汽车时间 × bgSlow 加候车；每位乘客占用的路面为小汽车乘客的 bgRoad 倍
        if (bgShare > 0) {
          if (bgRoad >= 0) { tBg = ct * bgSlow + bgWait; roadF = 1 - bgShare * (1 - bgRoad); }
          else { const dk = U.dist(nx[o], ny[o], nx[d], ny[d]) * kmPerCell * 1.25; tBg = dk / bgSpeed * 60 + bgWait; roadF = 1 - bgShare; }
          gtCar = (1 - bgShare) * gtCar + bgShare * (tBg + bgFare / vot * 60);
        }
        // 背景交通线路（v2.9）：两端各取最近的 3 个车站，选广义时间最短的一对；与开车按 Logit 分担，最多 bgMax
        let sB = 0, tBgL = 0, bgPair = -1, bgFf = 0, bgKm = 0;
        if (bgNB > 0) {
          const bo = ho * 3, bd2 = hd * 3;
          let best = INF;
          for (let a = 0; a < 3; a++) {
            const sa = bgZs[bo + a]; if (sa < 0) break;
            for (let b = 0; b < 3; b++) {
              const sb = bgZs[bd2 + b]; if (sb < 0) break;
              if (sa === sb) continue;
              const v = bgG[sa * bgNB + sb]; if (v >= INF) continue;
              const w = v + bgZg[bo + a] + bgZg[bd2 + b];
              if (w < best) { best = w; bgPair = sa * bgNB + sb; tBgL = bgA[bgPair] + bgZt[bo + a] + bgZt[bd2 + b]; }
            }
          }
          if (bgPair >= 0) {
            sB = bgMax / (1 + Math.exp(theta * (best - gtCar)));
            if (sB > 0.002) { gtCar = (1 - sB) * gtCar + sB * best; roadF *= 1 - sB; bgFf = bgF[bgPair]; bgKm = bgKM[bgPair]; }
            else { sB = 0; bgPair = -1; }
          }
        }
        // 地铁出行习惯（v2.3）：两端车站周边的成熟度（0–1）；偏好只加在地铁与开车的比较上，并有一部分非地铁出行不再上路
        const hb = habit ? (habit[ho] + habit[hd]) * 0.5 : 0;
        if (hb > 0) roadF *= 1 - habLite * hb;
        let mTime = 0, fare = 0, mKm = 0, bs = -1, nCh = 0, q = 0, pMc = 0, qH = 0, fM = 0, fS = -1, fT = -1, fTime = 0, fFare = 0, fKm = 0;
        const hubT = j >= Z && K.hubEligible[j - Z] ? comp[5] : 0;
        const isLongHub = hubT > 0 && hubLong ? !!hubLong[j - Z] : false;
        const hAsc = isLongHub ? hubAscLong : hubAsc;
        let gtBest = gtCar, ind = 0, indSh = 0, indLz = 0;
        if (acc && (accOk || (o < Z && d < Z))) {
          const fo = zCov[o] || 0, fd = zCov[d] || 0;
          const lo = zl[o], ld = zl[d];
          if (fo > 0 && fd > 0 && lo && ld) {
            // 选站分摊（#14，v5.82）：保护大交通小区内互相不重叠的「独立覆盖片区」车站（excl > 0），避免近中心站抢光客流；
            // 当 exclA = exclB = 0（高密度重叠城区）时，严格退化为原式 exp(-stTh * (cost - cmin))
            const pair = isOut ? k : ckR[k], cb = pair * CH_K;
            if (choices[cb] === -2) {
              const nLo = lo.length, nLd = ld.length;
              let cmin = INF;
              for (let a = 0; a < nLo; a++) { cminA[a] = INF; bestBA[a] = -1; }
              for (let b = 0; b < nLd; b++) { cminB[b] = INF; bestAB[b] = -1; }
              for (let a = 0; a < nLo; a++) {
                const A = lo[a], row = A.s * N;
                for (let b = 0; b < nLd; b++) {
                  const Bq = ld[b]; if (A.s === Bq.s) continue;
                  const g = gtS[row + Bq.s]; if (g >= INF) continue;
                  const w = walkW * (A.w + Bq.w) + g;
                  if (w < cmin) cmin = w;
                  if (w < cminA[a]) { cminA[a] = w; bestBA[a] = b; }
                  if (w < cminB[b]) { cminB[b] = w; bestAB[b] = a; }
                }
              }
              let nP = 0;
              if (cmin < INF) for (let a = 0; a < nLo; a++) {
                const A = lo[a], row = A.s * N, pa = A.p != null ? A.p : 1;
                const exclA = A.excl || 0, freeA = 1 - exclA, dOrig = cminA[a] - cmin;
                for (let b = 0; b < nLd; b++) {
                  const Bq = ld[b]; if (A.s === Bq.s) continue;
                  const g = gtS[row + Bq.s]; if (g >= INF) continue;
                  const cost = walkW * (A.w + Bq.w) + g;
                  const exclB = Bq.excl || 0, freeB = 1 - exclB, dDest = cminB[b] - cmin;
                  const dPair = Math.max(0, (cost - cmin) - dOrig - dDest);
                  const dcComp = freeA * dOrig + freeB * dDest + dPair;
                  if (dcComp > stGap) continue;
                  const pen = dOrig * (freeA * stTh + exclA * theta * 0.55) + dDest * (freeB * stTh + exclB * theta * 0.55) + dPair * stTh;
                  const w = pa * (Bq.p != null ? Bq.p : 1) * Math.exp(-pen);
                  if (w > 0) { pairCode[nP] = (a << 3) | b; pairW[nP] = w; pairUsed[nP] = 0; nP++; }
                }
              }
              let nSel = 0;
              if (nP <= CH_K) {
                for (let p = 0; p < nP; p++) { selCode[nSel] = pairCode[p]; selW[nSel] = pairW[p]; nSel++; }
              } else {
                // 两阶段防饿死：先对称轮流给每个 excl > 0.25 的起点站与终点站保留 1 组最优组合，再用高权重组合补满
                const lim = Math.max(nLo, nLd);
                for (let qIdx = 0; qIdx < lim && nSel < CH_K; qIdx++) {
                  if (qIdx < nLo && (lo[qIdx].excl || 0) > 0.25 && bestBA[qIdx] >= 0) {
                    const code = (qIdx << 3) | bestBA[qIdx];
                    for (let p = 0; p < nP; p++) if (!pairUsed[p] && pairCode[p] === code) { pairUsed[p] = 1; selCode[nSel] = code; selW[nSel] = pairW[p]; nSel++; break; }
                  }
                  if (nSel >= CH_K) break;
                  if (qIdx < nLd && (ld[qIdx].excl || 0) > 0.25 && bestAB[qIdx] >= 0) {
                    const code = (bestAB[qIdx] << 3) | qIdx;
                    for (let p = 0; p < nP; p++) if (!pairUsed[p] && pairCode[p] === code) { pairUsed[p] = 1; selCode[nSel] = code; selW[nSel] = pairW[p]; nSel++; break; }
                  }
                }
                while (nSel < CH_K) {
                  let bp = -1, bw = -1;
                  for (let p = 0; p < nP; p++) if (!pairUsed[p] && pairW[p] > bw) { bw = pairW[p]; bp = p; }
                  if (bp < 0) break;
                  pairUsed[bp] = 1; selCode[nSel] = pairCode[bp]; selW[nSel] = bw; nSel++;
                }
              }
              let sw = 0;
              for (let qq = 0; qq < nSel; qq++) sw += selW[qq];
              if (nSel > 0 && sw > 0) {
                for (let qq = 0; qq < nSel; qq++) { choices[cb + qq] = selCode[qq]; chW[cb + qq] = selW[qq] / sw; }
                for (let qq = nSel; qq < CH_K; qq++) { choices[cb + qq] = -1; chW[cb + qq] = 0; }
              } else {
                for (let qq = 0; qq < CH_K; qq++) { choices[cb + qq] = -1; chW[cb + qq] = 0; }
              }
            }
            let gtM = 0, sumP = 0;
            for (let qq = 0; qq < CH_K; qq++) {
              const code = choices[cb + qq]; if (code < 0) break;
              const A = lo[code >> 3], Bq = ld[code & 7], w = chW[cb + qq], ix = A.s * N + Bq.s, km = kmS[ix];
              const mTr = trS ? trS[ix] : 0, mBus = brS ? brS[ix] : 0;
              let fr, tabMin;
              if ((mTr > 0.001 && fareFlatT != null) || (mBus > 0.001 && fareFlatB != null)) {
                // 一次出行跨制式：地铁 / 电车 / 公交各段按自己的票制累进，票款与各段折合分钟相加
                let mMet = km - mTr - mBus; if (mMet < 0) mMet = 0;
                let totalFare = 0, totalMin = 0;
                if (mMet > 0.001) { const g = metroLeg(mMet, ix); totalFare += g.fare; totalMin += g.tab; }
                else { coHitN = 0; }
                if (mTr > 0.001 && fareFlatT != null) { const g = legFare(mTr, fareFlatT, fareKm0T, fareStepT, fareIncT, fareCapT, fareTabT, fareTabTN); totalFare += g.fare; totalMin += g.tab; }
                if (mBus > 0.001 && fareFlatB != null) { const g = legFare(mBus, fareFlatB, fareKm0B, fareStepB, fareIncB, fareCapB, fareTabB, fareTabBN); totalFare += g.fare; totalMin += g.tab; }
                if (mMet <= 0.001 && mTr <= 0.001 && mBus <= 0.001) { totalFare = fareFlat; totalMin = fareTab[0]; }
                fr = totalFare; tabMin = totalMin;
              } else {
                const g = metroLeg(km, ix);
                fr = g.fare; tabMin = g.tab;
              }
              if (coAccum && coHitN) {
                for (let h = 0; h < coHitN; h++) {
                  const c = coHitId[h], fv = coHitFare[h];
                  if (fv > 0) {
                    if (!coSeen[c]) { coSeen[c] = 1; coDirty[coDirtyN++] = c; }
                    coAccum[c] += w * fv;
                  }
                }
              }
              gtM += w * (walkW * (A.w + Bq.w) + gtS[ix] + tabMin);
              mKm += w * km; fare += w * fr; mTime += w * (A.w + Bq.w + tmS[ix]);
              chA[nCh] = A.s; chB[nCh] = Bq.s; chP[nCh] = w; nCh++; sumP += w;
            }
            if (nCh) {
              bs = chA[0];
              if (sumP > 0 && Math.abs(sumP - 1) > 1e-9) {
                gtM /= sumP; mKm /= sumP; fare /= sumP; mTime /= sumP;
                for (let qq = 0; qq < nCh; qq++) chP[qq] /= sumP;
                if (coAccum && coDirtyN) for (let qd = 0; qd < coDirtyN; qd++) coAccum[coDirty[qd]] /= sumP;
              }
              pMc = 1 / (1 + Math.exp(theta * (gtM - gtCar - habAsc * hb)));
              q = fo * fd * pMc;
              // 旅客带着行李、不开自家车，打车还要排队：同样的地铁条件下比一般出行更愿意乘地铁
              qH = hubT > 0 && hAsc > 0 ? fo * fd / (1 + Math.exp(theta * (gtM - gtCar - habAsc * hb - hAsc))) : q;
              if (gtM < gtBest) gtBest = gtM;
              // 地铁改善可达性带来的新增购物、休闲出行（Logit 组合效用的改善，按覆盖比例折算；有上限）
              if (comp[SH] > 0 || comp[LZ] > 0) {
                const x = theta * (gtCar - gtM);
                const gain = fo * fd * (x > 30 ? x : Math.log1p(Math.exp(x))) / theta;
                const r = gain * perMin;
                indSh = comp[SH] * Math.min(capSh, r); indLz = comp[LZ] * Math.min(capLz, r); ind = indSh + indLz;
              }
            }
          }
          // 枢纽旅客的接驳（v2.9 玩家反馈：火车站、机场客流太少；v5.81 扩展图外长途国铁接驳半径至 hubFeedLong.km）
          const useLongFeed = isLongHub && HFL && zFeedLongS;
          const hFeedCfg = useLongFeed ? HFL : HF, hFeedS = useLongFeed ? zFeedLongS : zFeedS, hFeedD = useLongFeed ? zFeedLongD : zFeedD;
          if (hubT > 0 && hFeedS) {
            const zc = isOut ? o : d, zh = isOut ? d : o, fc = zCov[zc] || 0, fh = zCov[zh] || 0, Lh = zl[zh], sF = zc < Z ? hFeedS[zc] : -1;
            if (fc < 1 && fh > 0 && Lh && sF >= 0) {
              const dk = hFeedD[zc], feed = hFeedCfg.k * Math.min(1, Math.max(0, (hFeedCfg.km - dk) / Math.max(1, hFeedCfg.km - 1)));
              let bh = -1, bestH = INF, bwH = 0;
              if (feed > 0) for (let b = 0; b < Lh.length; b++) {
                const Bq = Lh[b]; if (Bq.s === sF) continue;
                const g2 = isOut ? gtS[sF * N + Bq.s] : gtS[Bq.s * N + sF];
                if (g2 >= INF) continue;
                const w = walkW * Bq.w + g2; if (w < bestH) { bestH = w; bh = Bq.s; bwH = Bq.w; }
              }
              if (bh >= 0) {
                const a2 = isOut ? sF : bh, b2 = isOut ? bh : sF, fMin = hFeedCfg.min + hFeedCfg.perKm * dk;
                fKm = kmS[a2 * N + b2]; fFare = fareFlat; let fN = 0;
                if (fareInc > 0 && fKm > fareKm0) { fN = Math.ceil((fKm - fareKm0) / fareStep - 1e-9); fFare += fN * fareInc; if (fareCap > 0 && fFare > fareCap) fFare = fareCap; }
                const gtF = bestH + fMin + fareTab[fN > fareTabN ? fareTabN : fN];
                const pF = 1 / (1 + Math.exp(theta * (gtF - gtCar - habAsc * hb - hAsc)));
                fM = hubT * (1 - fc) * feed * fh * pF; fS = a2; fT = b2; fTime = bwH + fMin + tmS[a2 * N + b2];
                if (gtF < gtBest) gtBest = gtF;
              }
            }
          }
        }
        const metroB = F0 * q + (hubT > 0 ? hubT * (qH - q) : 0), indM = ind * pMc;
        const F = F0 + ind, metro = metroB + indM + fM;
        if (bs >= 0 && metro - fM > 0) { const mw = metro - fM; for (let qq = 0; qq < nCh; qq++) DS[chA[qq] * N + chB[qq]] += mw * chP[qq]; }
        if (fM > 0) DS[fS * N + fT] += fM;
        const car = F - metro;
        // roadKeep（v2.6，伦敦）：改乘地铁的人空出的路面，有这样一部分又被别的车辆占满（公交与电车竞争、被压抑的小汽车出行），道路不会同比变空
        const onRoad = car + metro * roadKeep;
        if (onRoad > 0) { carDem[pi] += onRoad / occ * roadF; hasCar[ho] = 1; }
        S[0] += F; S[1] += metro; S[2] += car;
        let tCar = bgShare > 0 ? (1 - bgShare) * (ct + carAccess * 0.5) + bgShare * tBg : ct + carAccess * 0.5;
        if (sB > 0) {
          tCar = (1 - sB) * tCar + sB * tBgL;
          const nb = car * sB;   // 非地铁出行中乘铁路、渡轮的部分
          zBgR[ho] += nb * (1 - bgFf); zBgF[ho] += nb * bgFf; bgDS[bgPair] += nb;
          bgS[0] += nb; bgS[1] += nb * bgFf; bgS[2] += nb * bgKm;
        }
        const mW = metro - fM;   // 步行进站的地铁出行（其余为打车 / 公交接驳的枢纽旅客）
        S[3] += car * tCar + mW * mTime + fM * fTime;
        S[4] += car * tCar; S[5] += mW * mTime + fM * fTime;
        S[6] += mW * fare + fM * fFare; S[7] += mW * mKm + fM * fKm; S[8] += car * ck; S[9] += onRoad / occ * ck * roadF;
        // 各公司自收票款（分开计价）：每家公司按本公司的乘车里程单独计费，不做全网分摊
        if (coAccum) {
          if (coDirtyN) {
            for (let qd = 0; qd < coDirtyN; qd++) {
              const c = coDirty[qd], av = coAccum[c];
              if (av > 0) S[14 + c] += mW * av;
              coAccum[c] = 0; coSeen[c] = 0;
            }
            coDirtyN = 0;
          }
          if (fM > 0) S[14] += fM * fFare;   // 枢纽接驳的票款归第一家公司（量很小）
        }
        const cw = comp[HW] / F0;
        if (cw > 0) { const mb = F0 * q, tc = ((F0 - mb) * tCar + mb * mTime) * cw; S[10] += comp[HW]; S[11] += tc; zCW[ho] += comp[HW]; zCT[ho] += tc; }
        for (let p = 0; p < NPK; p++) { const c = comp[p]; if (c) { pT[p] += c; pM[p] += c * (p === 5 ? qH : q) + (p === 5 ? fM : 0); } }
        if (ind > 0) { pT[SH] += indSh; pT[LZ] += indLz; pM[SH] += indSh * pMc; pM[LZ] += indLz * pMc; S[12] += ind; S[13] += indM; }
        if (segS) {
          const fHiT = comp[0] + comp[1], fHiM = fHiT * q;
          const fMidT = comp[2] + comp[3] + indSh, fMidM = (comp[2] + comp[3]) * q + indSh * pMc;
          const fLoT = comp[4] + comp[5] + indLz, fLoM = comp[4] * q + comp[5] * qH + fM + indLz * pMc;
          segS[0] += fHiT; segS[1] += fMidT; segS[2] += fLoT;
          segS[3] += fHiM; segS[4] += fMidM; segS[5] += fLoM;
          const isExtTrip = j >= Z && facExt && facExt[j - Z];
          const dIdx = (isExtTrip || ck >= dMdMax) ? 2 : (ck >= dShMax ? 1 : 0);
          segS[6 + dIdx] += F; segS[9 + dIdx] += metro;
        }
        zTrips[ho] += F; zMetro[ho] += metro;
        if (o < Z && d < Z) zAccess[o] += zJ[d] * Math.exp(-gtBest / 30);
        const key = blocks[ho] * B + blocks[hd];
        desTot[key] += F; desMetro[key] += metro;
        // 吸引统计：去程按目的地计（小区按目的，重要设施单独计）；设施的返程（离开设施）单独计
        if (isOut) {
          if (d < Z) {
            for (let p = 0; p < NPK; p++) { const c = comp[p]; if (c) { zDest[p * Z + d] += c; zDestM[p * Z + d] += c * (p === 5 ? qH : q) + (p === 5 ? fM : 0); } }
            if (ind > 0) { zDest[SH * Z + d] += indSh; zDest[LZ * Z + d] += indLz; zDestM[SH * Z + d] += indSh * pMc; zDestM[LZ * Z + d] += indLz * pMc; }
          } else {
            const f = d - Z;
            fIn[f] += F; fInM[f] += metro;
            for (let p = 0; p < NPK; p++) if (comp[p]) { fP[f * NPK + p] += comp[p]; fPM[f * NPK + p] += comp[p] * (p === 5 ? qH : q) + (p === 5 ? fM : 0); }
            if (ind > 0) { fP[f * NPK + SH] += indSh; fP[f * NPK + LZ] += indLz; fPM[f * NPK + SH] += indSh * pMc; fPM[f * NPK + LZ] += indLz * pMc; }
          }
        } else if (o >= Z) { const f = o - Z; fOut[f] += F; fOutM[f] += metro; }
      }
    }
  }

  // 地铁网络中从车站 s 出发的最短路树（广义成本），记录到各站的广义时间、实际时间与乘车里程（及电车/公交/分公司里程），以及 Dial 客流分摊用的节点费用 dq 与访问顺序。
  // r0：store 只存从 r0 开始的若干行（工作线程分段计算时用），主线程为 0
  function metroTree(net, cost, tAct, s, work, store, heap, tpen, r0) {
    const N = net.N, nn = net.nNodes, outStart = net.outStart, outEdge = net.outEdge, eTo = net.eTo, eKm = net.eKm;
    const gt = store.gt, tm = store.tm, km = store.km, tr = store.tr, br = store.br, dq = store.dq, order = store.order, nOrd = store.nOrd, eTram = net.eTram, eBus = net.eBus;
    const dist = work.dist, dtm = work.dtm, dkm = work.dkm, dtr = work.dtr, dbr = work.dbr, row = s - (r0 || 0);
    // 各公司分开计价（v3.89）：Dijkstra 松弛时只记前驱边，结束后按拓扑序合并到紧凑 4 槽公司表（每 OD 最多 4 家公司），
    // 消除内层 O(coN) 向量拷贝并支持多线程 Transfer。
    const coN = net.coN | 0, eCo = net.eCo, predU = coN > 1 ? work.predU : null, predE = coN > 1 ? work.predE : null;
    const dcoId = coN > 1 ? work.dcoId : null, dcoKm = coN > 1 ? work.dcoKm : null;
    const coStoreId = store.coId || null, coStoreKm = store.coKm || null;
    dist.fill(INF);
    heap.clear();
    dist[s] = 0; dtm[s] = 0; dkm[s] = 0; dtr[s] = 0; dbr[s] = 0;
    if (predU) { predU[s] = -1; predE[s] = -1; }
    const pb = row * nn;
    heap.push(0, s);
    let no = 0;
    while (heap.n) {
      const u = heap.pop(), du = heap.lastKey;
      if (du > dist[u]) continue;
      order[pb + no++] = u;
      const x = Math.round(du * 100); dq[pb + u] = x > 65535 ? 65535 : x;
      for (let k = outStart[u]; k < outStart[u + 1]; k++) {
        const e = outEdge[k], v = eTo[e], nd = du + cost[e];
        if (nd < dist[v]) {
          dist[v] = nd; dtm[v] = dtm[u] + tAct[e]; dkm[v] = dkm[u] + eKm[e]; dtr[v] = dtr[u] + (eTram[e] ? eKm[e] : 0); dbr[v] = dbr[u] + (eBus && eBus[e] ? eKm[e] : 0);
          if (predU) { predU[v] = u; predE[v] = e; }
          heap.push(nd, v);
        }
      }
    }
    nOrd[row] = no;
    if (coStoreId && coStoreKm && dcoId && dcoKm && predU) {
      const s4 = s * 4;
      dcoId[s4] = 255; dcoId[s4 + 1] = 255; dcoId[s4 + 2] = 255; dcoId[s4 + 3] = 255;
      dcoKm[s4] = 0; dcoKm[s4 + 1] = 0; dcoKm[s4 + 2] = 0; dcoKm[s4 + 3] = 0;
      for (let q = 1; q < no; q++) {
        const v = order[pb + q], u = predU[v], e = predE[v];
        const u4 = u * 4, v4 = v * 4;
        dcoId[v4] = dcoId[u4]; dcoId[v4 + 1] = dcoId[u4 + 1]; dcoId[v4 + 2] = dcoId[u4 + 2]; dcoId[v4 + 3] = dcoId[u4 + 3];
        dcoKm[v4] = dcoKm[u4]; dcoKm[v4 + 1] = dcoKm[u4 + 1]; dcoKm[v4 + 2] = dcoKm[u4 + 2]; dcoKm[v4 + 3] = dcoKm[u4 + 3];
        const l = eKm[e];
        if (l > 0) {
          const c = eCo[e];
          if (c >= 0 && c < 255) {
            if (dcoId[v4] === c || dcoId[v4] === 255) { dcoId[v4] = c; dcoKm[v4] += l; }
            else if (dcoId[v4 + 1] === c || dcoId[v4 + 1] === 255) { dcoId[v4 + 1] = c; dcoKm[v4 + 1] += l; }
            else if (dcoId[v4 + 2] === c || dcoId[v4 + 2] === 255) { dcoId[v4 + 2] = c; dcoKm[v4 + 2] += l; }
            else { if (dcoId[v4 + 3] === 255) dcoId[v4 + 3] = c; dcoKm[v4 + 3] += l; }
          }
        }
      }
    }
    const ob = row * N;
    for (let t = 0; t < N; t++) {
      const exit = net.exits[t];
      // 至少包含一段实际乘车（乘车里程 > 0）；只靠站外步行连通的路径不算地铁行程
      if (dist[exit] >= INF || t === s || !(dkm[exit] > 0)) {
        gt[ob + t] = INF; tm[ob + t] = 0; km[ob + t] = 0; tr[ob + t] = 0; br[ob + t] = 0;
        if (coStoreId) { const ob4 = (ob + t) * 4; coStoreId[ob4] = 255; coStoreId[ob4 + 1] = 255; coStoreId[ob4 + 2] = 255; coStoreId[ob4 + 3] = 255; coStoreKm[ob4] = 0; coStoreKm[ob4 + 1] = 0; coStoreKm[ob4 + 2] = 0; coStoreKm[ob4 + 3] = 0; }
        continue;
      }
      gt[ob + t] = dist[exit] - tpen; tm[ob + t] = dtm[exit]; km[ob + t] = dkm[exit]; tr[ob + t] = dtr[exit]; br[ob + t] = dbr[exit];
      if (coStoreId) {
        const eb4 = exit * 4, ob4 = (ob + t) * 4;
        coStoreId[ob4] = dcoId[eb4]; coStoreId[ob4 + 1] = dcoId[eb4 + 1]; coStoreId[ob4 + 2] = dcoId[eb4 + 2]; coStoreId[ob4 + 3] = dcoId[eb4 + 3];
        coStoreKm[ob4] = dcoKm[eb4]; coStoreKm[ob4 + 1] = dcoKm[eb4 + 1]; coStoreKm[ob4 + 2] = dcoKm[eb4 + 2]; coStoreKm[ob4 + 3] = dcoKm[eb4 + 3];
      }
    }
  }
  // 车站 s0..s1 出发的客流按快慢分摊到各区间（Dial 随机分配，#14）：沿越走越远的边按 exp(th * (dq[v]-dq[u]-cost)) 正向累计权重，再反向按入边权重分摊客流。
  function metroLoadBlock(N, nn, G, cost, D, dBase, dq, order, nOrd, r0, s0, s1, out, tw, th, gap) {
    const load = out.load, stIn = out.stIn, stOut = out.stOut, eFrom = G.eFrom, eTo = G.eTo, exits = G.exits, oS = G.outStart, oE = G.outEdge, iS = G.inStart, iE = G.inEdge;
    const pos = tw.pos, W = tw.W, We = tw.We, x = tw.x;
    for (let s = s0; s < s1; s++) {
      const row = (s - dBase) * N;
      let any = false;
      for (let tt = 0; tt < N; tt++) { const v = D[row + tt]; if (v > 0) { stIn[s] += v; stOut[tt] += v; any = true; } }
      if (!any) continue;
      const pb = (s - r0) * nn, no = nOrd[s - r0];
      for (let q = 0; q < no; q++) pos[order[pb + q]] = q;
      W[order[pb]] = 1;
      for (let q = 0; q < no; q++) {
        const u = order[pb + q], wu = W[u];
        if (!(wu > 0)) continue;
        const du = dq[pb + u];
        for (let k = oS[u]; k < oS[u + 1]; k++) {
          const e = oE[k], v = eTo[e];
          if (pos[v] <= q) continue;
          const c = cost[e]; if (c >= 1e29) continue;
          const g = (dq[pb + v] - du) * 0.01 - c;
          if (g < -gap) continue;
          const w = wu * (g >= 0 ? 1 : Math.exp(th * g));
          We[e] = w; W[v] += w;
        }
      }
      for (let tt = 0; tt < N; tt++) { const v = D[row + tt]; if (v > 0) x[exits[tt]] += v; }
      for (let q = no - 1; q > 0; q--) {
        const v = order[pb + q], xv = x[v];
        if (!(xv > 0)) continue;
        const tot = W[v];
        if (tot > 0) for (let k = iS[v]; k < iS[v + 1]; k++) { const e = iE[k], w = We[e]; if (w > 0) { const f = xv * w / tot; load[e] += f; x[eFrom[e]] += f; } }
        x[v] = 0;
      }
      for (let q = 0; q < no; q++) { const u = order[pb + q]; pos[u] = -1; W[u] = 0; x[u] = 0; for (let k = oS[u]; k < oS[u + 1]; k++) We[oE[k]] = 0; }
    }
  }
  function loadTemp(nn, nE) { return { pos: new Int32Array(nn).fill(-1), W: new Float64Array(nn), We: new Float64Array(nE), x: new Float64Array(nn) }; }
  // 需求表的输出缓冲区：目的地编号与六个目的的往返次数
  function odBuffer(cap, FloatType) { const F = FloatType || Float32Array; return { cap: cap, dest: new Int32Array(cap), t: [0, 1, 2, 3, 4, 5].map(function () { return new F(cap); }) }; }
  function odGrow(b, n, cap) {
    const nb = odBuffer(cap, b.t[0].constructor);
    nb.dest.set(b.dest.subarray(0, n)); for (let q = 0; q < 6; q++) nb.t[q].set(b.t[q].subarray(0, n));
    return nb;
  }
  // 出行需求多线程工作池（#15）：按起点分块独立计算，合并时按原顺序累加
  function demandWorkerMain() {
    let basis, req;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'ping') { postMessage({ type: 'pong' }); return; }
      if (m.type === 'basis') { basis = m.data; req = m.req; return; }
      if (m.type === 'clear') { basis = null; req = null; return; }
      if (!basis || req !== m.req) throw new Error('需求表输入不匹配');
      const per = m.per, rows = m.end - m.begin, start = new Int32Array(rows + 1);
      const D = demandWork(basis, odBuffer(Math.max(per, rows * 120), Float64Array));
      for (let i = m.begin; i < m.end; i++) {
        if (D.out.cap - D.n < per) D.out = odGrow(D.out, D.n, Math.max(D.out.cap * 2, D.n + per * 64));
        demandOrigin(D, i);
        start[i - m.begin + 1] = D.n;
      }
      const dest = D.out.dest.subarray(0, D.n), t = D.out.t.map(a => a.subarray(0, D.n));
      postMessage({ req, part: m.part, start, dest, t }, [start.buffer, dest.buffer, ...t.map(a => a.buffer)]);
    };
  }
  const DEMAND_IDLE_MS = 15000;
  const DemandPool = {
    list: null, off: false, seq: 0, queue: [], requests: new Map(), idleTimer: 0,
    tight: true, probed: false, probeTimer: 0,
    ready: function () {
      const plan = workerPlan();
      // v4.31：默认只起 3 个需求线程。原来按 fastTotal 起 8 个，月度刷新时和渲染抢核，
      // 帧率会掉到个位数（玩家反馈「玩着的时候更新交通数据非常卡」）。3 个线程算需求约 1.2 s，够用且不扰民。
      const count = Math.min(this.cap || 3, (CM.game && CM.game.jumping) || (CM.isLoading && CM.isLoading()) ? plan.fastTotal : plan.road + plan.mode + plan.metro);
      if (this.off || count < 2 || typeof Worker === 'undefined' || typeof structuredClone !== 'function') return false;
      this.cancelInactive();
      if (this.list) return true;
      let url;
      try {
        const source = [odBuffer, odGrow, demandWork, demandOrigin, demandWorkerMain].map(String).join('\n');
        url = URL.createObjectURL(new Blob(['"use strict";\n', source, '\ndemandWorkerMain();'], { type: 'text/javascript' }));
        this.list = [];
        for (let i = 0; i < count; i++) {
          const worker = new Worker(url), slot = { worker, job: null, basis: 0 };
          worker.onmessage = e => this.done(slot, e.data);
          worker.onerror = e => { if (e && e.preventDefault) e.preventDefault(); this.fail((e && e.message) || '工作线程出错'); };
          worker.onmessageerror = () => this.fail('工作线程消息无法读取');
          this.list.push(slot);
        }
        this.idleTimer = setTimeout(() => this.release(), DEMAND_IDLE_MS);
        // 启动探测：3 秒内没有 pong 就说明线程没能正常工作，直接回退主线程（否则要等满 30 秒）
        clearTimeout(this.probeTimer); this.probed = false;
        this.probeTimer = setTimeout(() => { if (!this.probed && !this.off) this.fail('工作线程启动超时'); }, this.probeMs || 3000);
        try { this.list[0].worker.postMessage({ type: 'ping' }); } catch (e) { this.fail('工作线程无法接收消息'); }
        return true;
      } catch (e) { this.fail(e && e.message || String(e)); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    close: function () {
      clearTimeout(this.idleTimer); clearTimeout(this.probeTimer);
      for (const slot of this.list || []) {
        slot.worker.onmessage = slot.worker.onerror = slot.worker.onmessageerror = null;
        slot.worker.terminate();
      }
      this.list = null;
    },
    cancelInactive: function () {
      for (const req of this.requests.values()) if (!req.active()) this.cancel(req);
    },
    release: function () {
      this.cancelInactive();
      if (this.queue.length || (this.list && this.list.some(slot => slot.job))) return false;
      this.close();
      return true;
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true;
      this.close();
      for (const req of this.requests.values()) { req.failed = true; req.data = null; }
      this.requests.clear();
      this.queue = [];
      if (typeof console !== 'undefined') console.warn('需求表改为主线程计算：' + why);
      CarPool.notify();
    },
    submit: function (data, per, active) {
      clearTimeout(this.idleTimer);
      const req = { id: ++this.seq, data, per, active, results: [], remaining: 0, failed: false };
      const weight = p => p >= 20 ? 20 : 1;
      const step = data.zPop.reduce((n, p) => n + weight(p), 0) / (this.list.length * 4);
      let begin = 0, n = 0;
      for (let i = 0; i < data.Z; i++) {
        n += weight(data.zPop[i]);
        if (n < step * (req.results.length + 1) && i + 1 < data.Z) continue;
        this.queue.push({ req, part: req.results.length, begin, end: i + 1 });
        req.results.push(null);
        begin = i + 1;
      }
      req.remaining = req.results.length;
      this.requests.set(req.id, req);
      this.pump();
      return req;
    },
    cancel: function (req) {
      if (!this.requests.delete(req.id)) return;
      req.failed = true;
      req.data = null;
      this.queue = this.queue.filter(job => job.req !== req);
      if (!this.requests.size) this.close();
      else this.pump();
    },
    pump: function () {
      for (const slot of this.list || []) {
        if (slot.job || !this.queue.length) continue;
        const job = slot.job = this.queue.shift(), { req, part, begin, end } = job;
        try {
          if (slot.basis !== req.id) {
            slot.worker.postMessage({ type: 'basis', req: req.id, data: req.data });
            slot.basis = req.id;
          }
          slot.worker.postMessage({ type: 'block', req: req.id, per: req.per, part, begin, end });
        } catch (e) { this.fail(e && e.message || String(e)); return; }
      }
      if (this.list && !this.requests.size && !this.list.some(slot => slot.job)) {
        try {
          for (const slot of this.list) {
            if (slot.basis) slot.worker.postMessage({ type: 'clear' });
            slot.basis = 0;
          }
        } catch (e) { this.fail(e && e.message || String(e)); return; }
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.release(), DEMAND_IDLE_MS);
      }
    },
    done: function (slot, m) {
      if (m && m.type === 'pong') { this.probed = true; clearTimeout(this.probeTimer); return; }
      if (this.tight) this.tight = false;   // 已经有结果了，之后按正常超时判定
      const job = slot.job;
      if (!job || !m || job.req.id !== m.req || job.part !== m.part) { this.fail('需求表请求不匹配'); return; }
      slot.job = null;
      const req = job.req;
      if (!req.failed && !req.active()) { this.cancel(req); return; }
      if (!req.failed) {
        req.results[job.part] = m;
        if (--req.remaining === 0) { req.data = null; this.requests.delete(req.id); CarPool.notify(); }
      }
      this.pump();
    },
  };
  CM.DemandPool = DemandPool;
  function demandWork(basis, out) {
    const Z = basis.Z, F = basis.F;
    return Object.assign({}, basis, {
      w: [new Float64Array(Z), new Float64Array(Z), new Float64Array(Z), new Float64Array(Z), new Float64Array(Z)],
      wf: [null, new Float64Array(F), new Float64Array(F), new Float64Array(F), new Float64Array(F)],
      scores: new Float64Array(Z), s: new Float64Array(5), kk: new Float64Array(5),
      cand: new Int32Array(Z), candF: new Int32Array(Math.max(1, F)), out: out, n: 0, tot: new Float64Array(6),
    });
  }
  // 单个起点的分目的出行分布（生产约束重力模型）：小区按各目的的吸引与距离衰减，重要设施作为独立目的地；
  // 候选目的地取综合份额最高的 240 个小区与份额足够的设施，各目的在候选中按比例分配；最后加上枢纽接驳
  function demandOrigin(D, i) {
    const Z = D.Z, F = D.F, A = D.A, Ls = D.Ls, fA = D.fA, fL = D.fL, rate = D.rate, rw = D.rw, act = D.act;
    const zCx = D.zCx, zCy = D.zCy, nx = D.nx, ny = D.ny, hostZ = D.hostZ, kmPerCell = D.kmPerCell;
    const w = D.w, wf = D.wf, scores = D.scores, s = D.s, kk = D.kk, cand = D.cand, candF = D.candF, tot = D.tot, o = D.out;
    const dest = o.dest, c0 = o.t[0], c1 = o.t[1], c2 = o.t[2], c3 = o.t[3], c4 = o.t[4], c5 = o.t[5];
    const w0 = w[0], w1 = w[1], w2 = w[2], w3 = w[3], w4 = w[4], A0 = A[0], A1 = A[1], A2 = A[2], A3 = A[3], A4 = A[4];
    const L0 = Ls[0], L1 = Ls[1], L2 = Ls[2], L3 = Ls[3], L4 = Ls[4];
    let n = D.n;
    const P = D.zPop[i];
    if (P >= 20) {
      s.fill(0);
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
      const xi = zCx[i], yi = zCy[i], corr = D.corr, RN = D.RN, zReg = D.zReg, cRow = corr ? zReg[i] * RN : 0;
      const X = D.lut, inv = X.inv, nT = X.n, T0 = X.t[0], T1 = X.t[1], T2 = X.t[2], T3 = X.t[3], T4 = X.t[4];
      w0[i] = w1[i] = w2[i] = w3[i] = w4[i] = 0;
      for (const j of act) {
        if (j === i) continue;
        const dx = xi - zCx[j], dy = yi - zCy[j], d = Math.sqrt(dx * dx + dy * dy) * kmPerCell;
        let v, e0, e1, e2, e3, e4;
        const u = d * inv, k = u | 0;
        if (k < nT) { const f = u - k; e0 = T0[k] + (T0[k + 1] - T0[k]) * f; e1 = T1[k] + (T1[k + 1] - T1[k]) * f; e2 = T2[k] + (T2[k + 1] - T2[k]) * f; e3 = T3[k] + (T3[k + 1] - T3[k]) * f; e4 = T4[k] + (T4[k + 1] - T4[k]) * f; }
        else { e0 = Math.exp(-d / L0); e1 = Math.exp(-d / L1); e2 = Math.exp(-d / L2); e3 = Math.exp(-d / L3); e4 = Math.exp(-d / L4); }
        const cf = corr ? corr[cRow + zReg[j]] : 1;
        v = A0[j] > 0 ? A0[j] * e0 * cf : 0; w0[j] = v; s0 += v;
        v = A1[j] > 0 ? A1[j] * e1 : 0; w1[j] = v; s1 += v;
        v = A2[j] > 0 ? A2[j] * e2 * cf : 0; w2[j] = v; s2 += v;
        v = A3[j] > 0 ? A3[j] * e3 : 0; w3[j] = v; s3 += v;
        v = A4[j] > 0 ? A4[j] * e4 : 0; w4[j] = v; s4 += v;
      }
      s[0] = s0; s[1] = s1; s[2] = s2; s[3] = s3; s[4] = s4;
      for (let k = 0; k < F; k++) {
        if (!fL[k] || hostZ[Z + k] === i) { for (let p = 1; p < 5; p++) wf[p][k] = 0; continue; }
        const dx = xi - nx[Z + k], dy = yi - ny[Z + k], d = Math.sqrt(dx * dx + dy * dy) * kmPerCell, e = Math.exp(-d / fL[k]);
        for (let p = 1; p < 5; p++) { const v = fA[p][k] * e; wf[p][k] = v; s[p] += v; }
      }
      let nc = 0, nf = 0;
      const q0 = s[0] > 0 ? rw[0] / s[0] : 0, q1 = s[1] > 0 ? rw[1] / s[1] : 0, q2 = s[2] > 0 ? rw[2] / s[2] : 0, q3 = s[3] > 0 ? rw[3] / s[3] : 0, q4 = s[4] > 0 ? rw[4] / s[4] : 0;
      for (const j of act) {
        const sh = q0 * w0[j] + q1 * w1[j] + q2 * w2[j] + q3 * w3[j] + q4 * w4[j];
        if (sh > 0.0015) { scores[j] = sh; cand[nc++] = j; }
      }
      const cs = cand.subarray(0, nc);
      cs.sort(function (a, b) { return scores[b] - scores[a]; });
      if (nc > 240) nc = 240;
      for (let k = 0; k < F; k++) {
        let sh = 0; for (let p = 1; p < 5; p++) if (s[p] > 0) sh += rw[p] * wf[p][k] / s[p];
        if (sh > 0.0003) candF[nf++] = k;
      }
      kk.fill(0);
      for (let q = 0; q < nc; q++) { const j = cand[q]; kk[0] += w0[j]; kk[1] += w1[j]; kk[2] += w2[j]; kk[3] += w3[j]; kk[4] += w4[j]; }
      for (let q = 0; q < nf; q++) { const k = candF[q]; for (let p = 1; p < 5; p++) kk[p] += wf[p][k]; }
      const r0 = P * rate[0], r1 = P * rate[1], r2 = P * rate[2], r3 = P * rate[3], r4 = P * rate[4];
      for (let q = 0; q < nc; q++) {
        const j = cand[q];
        dest[n] = j;
        let v;
        v = kk[0] > 0 ? r0 * w0[j] / kk[0] : 0; c0[n] = v; tot[0] += v;
        v = kk[1] > 0 ? r1 * w1[j] / kk[1] : 0; c1[n] = v; tot[1] += v;
        v = kk[2] > 0 ? r2 * w2[j] / kk[2] : 0; c2[n] = v; tot[2] += v;
        v = kk[3] > 0 ? r3 * w3[j] / kk[3] : 0; c3[n] = v; tot[3] += v;
        v = kk[4] > 0 ? r4 * w4[j] / kk[4] : 0; c4[n] = v; tot[4] += v;
        c5[n] = 0; n++;
      }
      for (let q = 0; q < nf; q++) {
        const k = candF[q];
        dest[n] = Z + k; c0[n] = 0;
        let v;
        v = kk[1] > 0 ? r1 * wf[1][k] / kk[1] : 0; c1[n] = v; tot[1] += v;
        v = kk[2] > 0 ? r2 * wf[2][k] / kk[2] : 0; c2[n] = v; tot[2] += v;
        v = kk[3] > 0 ? r3 * wf[3][k] / kk[3] : 0; c3[n] = v; tot[3] += v;
        v = kk[4] > 0 ? r4 * wf[4][k] / kk[4] : 0; c4[n] = v; tot[4] += v;
        c5[n] = 0; n++;
      }
    }
    // 枢纽接驳：城市（小区 i）↔ 车站 / 机场
    for (let h = 0; h < D.hubs.length; h++) {
      const v = D.hubTours[h][i]; if (!(v > 0)) continue;
      dest[n] = Z + D.hubs[h]; c0[n] = 0; c1[n] = 0; c2[n] = 0; c3[n] = 0; c4[n] = 0; c5[n] = v; tot[5] += v; n++;
    }
    D.n = n;
  }

  // 每个出发小区一段、到达小区升序（与原来整张表逐行的顺序相同）；pkO / pkR 为每条需求去程、返程在其中的位置。
  // 接驳组合缓存的位置：去程用需求序号 k；返程（j → i）如果正好是小区 j 的某条需求 k' 的去程就共用 k'，否则另编号，
  // 与原来按「出发节点 × 到达节点」缓存的命中完全相同。fp 为排列的指纹（交通缓存核对用）
  function* skimLayoutGen(Z, odStart, odDest, hostZ, n) {
    const rs = new Int32Array(Z + 1);
    for (let i = 0; i < Z; i++) {
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { rs[i + 1]++; rs[hostZ[odDest[k]] + 1]++; }
      if ((i & 255) === 255) yield;
    }
    for (let z = 0; z < Z; z++) rs[z + 1] += rs[z];
    const raw = new Int32Array(rs[Z]), cur = rs.slice(0, Z);
    for (let i = 0; i < Z; i++) {
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { const b = hostZ[odDest[k]]; raw[cur[i]++] = b; raw[cur[b]++] = i; }
      if ((i & 255) === 255) yield;
    }
    // 逐段排序、去重，原地压紧（写入位置不超过读取位置）
    const ps = new Int32Array(Z + 1); let w = 0;
    for (let a = 0; a < Z; a++) {
      const seg = raw.subarray(rs[a], rs[a + 1]); seg.sort();
      ps[a] = w; let last = -1;
      for (let q = 0; q < seg.length; q++) { const v = seg[q]; if (v !== last) { raw[w++] = v; last = v; } }
      if ((a & 255) === 255) yield;
    }
    ps[Z] = w;
    const dest = raw.slice(0, w);
    const find = function (a, b) { let lo = ps[a], hi = ps[a + 1] - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = dest[m]; if (v < b) lo = m + 1; else if (v > b) hi = m - 1; else return m; } return -1; };
    const pkO = new Int32Array(n), pkR = new Int32Array(n);
    for (let i = 0; i < Z; i++) {
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { const b = hostZ[odDest[k]]; pkO[k] = find(i, b); pkR[k] = find(b, i); }
      if ((i & 255) === 255) yield;
    }
    const outK = new Int32Array(w).fill(-1);
    for (let i = 0; i < Z; i++) for (let k = odStart[i]; k < odStart[i + 1]; k++) if (odDest[k] < Z) outK[pkO[k]] = k;
    const ckR = new Int32Array(n); let nCk = n;
    for (let i = 0; i < Z; i++) for (let k = odStart[i]; k < odStart[i + 1]; k++) { const c = odDest[k] < Z ? outK[pkR[k]] : -1; ckR[k] = c >= 0 ? c : nCk++; }
    let h = 2166136261;
    h = Math.imul(h ^ Z, 16777619) >>> 0;
    for (let q = 0; q <= Z; q++) h = Math.imul(h ^ ps[q], 16777619) >>> 0;
    for (let q = 0; q < w; q++) h = Math.imul(h ^ dest[q], 16777619) >>> 0;
    return { Z: Z, n: w, start: ps, dest: dest, pkO: pkO, pkR: pkR, ckR: ckR, nCk: nCk, fp: h.toString(16) };
  }

  // 日期 → 日类型（周六、周日为周末；节假日不单独模拟）
  Model.dayType = function (y, m, d) { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 || w === 6 ? 'we' : 'wd'; };
  Model.DT_NAME = { wd: '工作日', we: '周末', avg: '周平均' };

  function Model(city, opts) {
    this.city = city;
    // 交通小区网格（v4.16）：图幅宽高不必被 ZONE 整除（滁州 794×620，794/4=198.5）。
    // 以前直接用除法，ZW 是小数 → Z 变成 30767.5，`new Array(Z + F)` 抛 RangeError，整张图算不出客流。
    // 这里改为向上取整，边缘小区只收落在图幅内的格子。
    this.ZW = Math.ceil(CFG.W / CFG.ZONE); this.ZH = Math.ceil(CFG.H / CFG.ZONE); this.Z = this.ZW * this.ZH;
    // v4.19 内存/卡顿修复：期望线（desTot/desMetro）按「块对」存 OD 汇总，原来每块跨 2 个小区（500 m），
    // 大图上 B 能达到 7800，B² = 6084 万格 × 4 字节 = 243 MB **每个时段、每张表**，16 个时段再复制一份，
    // 单局常驻接近 8 GB。期望线只是给渲染用的粗粒度可视化（只被 render.js 的 flow 图层读取），
    // 这里按图幅自适应把块放大到约 1000 块以内：B² ≤ 100 万，内存与日汇总拷贝都降 1~2 个数量级，
    // 需求、OD、客流与线路结果一律不变。
    this.desZ = Math.max(2, Math.min(12, Math.ceil(Math.sqrt(this.Z / 1000))));  // 每块跨几个小区
    this.BW = Math.ceil(this.ZW / this.desZ); this.BH = Math.ceil(this.ZH / this.desZ); this.B = this.BW * this.BH;
    const norm = function (prof) { const s = prof.reduce(function (a, b) { return a + b; }, 0); return prof.map(function (v) { return v / s; }); };
    this.profiles = { wd: norm(CFG.hourProfile.slice()), we: norm((CFG.hourProfileWe || CFG.hourProfile).slice()) };
    this.hourPeriod = new Int8Array(24);
    this.pHours = []; this.pMeans = { wd: [], we: [] };
    const self = this;
    CFG.periods.forEach(function (pd, p) {
      pd.hours.forEach(function (h) { self.hourPeriod[h] = p; });
      self.pHours.push(pd.hours.length);
      for (const dt of DT) self.pMeans[dt].push(pd.hours.reduce(function (a, h) { return a + self.profiles[dt][h]; }, 0) / pd.hours.length);
    });
    this.dayType = 'wd'; this.profile = this.profiles.wd; this.pMean = this.pMeans.wd;
    this.year = CFG.START.y;
    this.fare = Object.assign({}, CFG.fareDefault);
    this.fareTram = Object.assign({}, CFG.tram.fareDefault);   // 有轨电车票价（v3.23），与地铁独立
    this.fareBus = Object.assign({}, CFG.bus.fareDefault);     // 公共汽车票价（v-bus），三制式各自独立
    this.heap = new U.Heap(8192);
    this.zoneCells = [];
    const Z = CFG.ZONE;
    for (let z = 0; z < this.Z; z++) {
      const zi = z % this.ZW, zj = (z / this.ZW) | 0, arr = [];
      const jEnd = Math.min(zj * Z + Z, CFG.H), iEnd = Math.min(zi * Z + Z, CFG.W);
      for (let j = zj * Z; j < jEnd; j++) for (let i = zi * Z; i < iEnd; i++) arr.push(j * CFG.W + i);
      this.zoneCells.push(Int32Array.from(arr));
    }
    this.zPop = new Float32Array(this.Z); this.zJobs = new Float32Array(this.Z); this.zAttr = new Float32Array(this.Z);
    this.zA = new Float32Array(4 * this.Z); this.zHub = new Float32Array(this.Z); this.zReg = new Int16Array(this.Z);
    this.zCx = new Float32Array(this.Z); this.zCy = new Float32Array(this.Z);
    this.road = city.car; this.roadVer = city.roadVersion;
    // 公交占路（v-bus）：沿路借道的公交线段会占用道路、折减走廊通行能力。
    // busLaneMul 是每条道路弧段的容量系数（1 = 不影响），由当前线网+道路按需计算，见 ensureBusLane。
    this.busLaneMul = null; this.busLaneDirty = true; this._laneBk = null;
    this.prepareRoad();
    this.arcZone = null; this.computeArcZones();
    this.fn = null;
    if(!opts||!opts.deferDemand){this.buildZones(); this.buildDemand();}
    this.net = null;
    this.ctxs = { wd: this.newCtx(NP, 'wd'), we: this.newCtx(NP, 'we') };
    this.live = this.ctxs.wd;
    this.gen = null; this.predJob = null;
    this.liveBuf = {}; this.predBuf = {};
    this.cycles = 0; this.version = 0;
    this.daily = null;
  }
  CM.Model = Model;

  // epoch：求解流程被放弃（重新开始）时递增，工作线程队列中属于旧流程的计算块不再发出
  Model.prototype.wake = function (cycles) {
    // 基础票价或物价变化后，附加费折合分钟也会变化；更新已有口岸入口，不重跑步行寻路。
    const acc = this.net && this.net.acc, fn = this.fn;
    if (acc && fn && this.crossFee) for (const id of Object.keys(this.crossFee)) {
      const k = fn.ids.indexOf(id), f = fn.list[k], entries = acc.zl[this.Z + k];
      if (!f || !f.ext || !f.ext.gate || !entries) continue;
      const minutes = 1 + this.crossMin(f);
      for (const e of entries) if (e.w !== minutes && CM.Fac.isPortalStation(this.net.C.stations[e.s], f)) {
        e.w = minutes;
        this._odWorkerVersion = null;
      }
    }
    this.solveLimit = cycles || 2; this.settled = false; this.gen = null; this.epoch = (this.epoch || 0) + 1;
  };
  Model.prototype.setYear = function (y) { if (this.year !== y) { this.year = y; this.wake(1); } this.capF = U.interp(CFG.road.capGrowth, y); };
  // 当天的日类型：实时画面（车流、客流、拥堵）与当天的票款使用对应的求解结果；两套结果都在后台保持收敛
  Model.prototype.setDayType = function (dt) {
    dt = dt === 'we' ? 'we' : 'wd';
    if (dt === this.dayType) return;
    this.dayType = dt; this.live = this.resultsFor(dt); this.profile = this.profiles[dt]; this.pMean = this.pMeans[dt];
    this.dailyNow = dt === 'we' ? this.dailyWe : this.dailyWk;
    this.version++;
  };
  Model.prototype.dailyFor = function (dt) { return dt === 'we' ? this.dailyWe : (dt === 'wd' ? this.dailyWk : this.daily); };
  // 当前通行能力（含系统道路改造增长 + 公交占路折减）
  // 显示层可能在求解前调用，这里顺手确保占路系数已按当前线网刷新（未置脏时是 O(1) 直接返回）。
  Model.prototype.cap = function (a) {
    if (this.busLaneDirty) this.ensureBusLane();
    return this.road.arcCap[a] * (this.capF || 1) * (this.busLaneMul ? this.busLaneMul[a] : 1);
  };

  // ---- 公交占路：把「沿路借道」的公交线段折减到具体道路弧段（v-bus）----
  // 现实依据：公交专用道/彩色路面/信号优先会占用一条社会车道，走廊通行能力下降（B2/B3 明显，B1 混行几乎不占）。
  // 只有 segMode==='along' 的段才占路；独立路基（own）与穿街区（cross）段不占用现有道路。
  // 做法：对每条公交线路的每段几何按 ~60 m 采样，用道路 link 的空间桶找到最近的 link，
  // 距离在路宽阈值内的 link 取其等级 laneTake 系数（多条线重叠取更小值 = 折减更强），写到两条方向的弧段。
  // 结果缓存在 this.busLaneMul（Float32Array(nA)，默认 1）；线网或道路变化时置脏重算，求解签名已含 net/road。
  Model.prototype.ensureBusLane = function () {
    if (!this.busLaneDirty && this.busLaneMul && this.busLaneMul.length === this.road.nA) return;
    const road = this.road, nA = road.nA, net = this.net, city = this.city, M = CM.Metro, Geo = CM.Geo;
    const mul = new Float32Array(nA).fill(1);
    if (net && M && Geo && CFG.bus) {
      // 道路 link 的空间桶（随道路版本缓存，避免每次重算都重建）
      if (!this._laneBk || this._laneBkVer !== this.roadVer || this._laneBkRef !== road) {
        this._laneBk = Geo.buckets(road.links, 8, city.W, city.H);
        this._laneBkVer = this.roadVer; this._laneBkRef = road;
      }
      const bk = this._laneBk, seen = new Set();
      // 匹配半径：segMode 已确保这段贴着格网道路（≤roadNearM），但道路 link 由真实路网生成、
      // 未必与格网边完全重合，所以放宽到约一格（250 m）去找最近的走廊道路；仍只算局部道路，
      // 不会误伤平行的一条街。跨街区的 own/cross 段已被 segMode 排除。
      const matchM = CFG.CELL_M * 1.05;
      const step = 60 / CFG.CELL_M, match = matchM / CFG.CELL_M;
      const routes = net.C ? net.C.routes : [];
      const takeOf = function (line) {
        const gd = M.sysGrade(line);
        return gd && gd.laneTake ? gd.laneTake : (CFG.bus.laneTake || 1);
      };
      for (const r of routes) {
        if (!r.bus || !r.line) continue;
        const take = takeOf(r.line);
        if (!(take < 1)) continue;
        const segs = r.legSegs || [];
        for (const seg of segs) {
          // legSegs 每项形如 [{id,rev}]（区间车/支线可能多个），取其中的区段引用
          const ref = Array.isArray(seg) ? seg[0] : seg;
          const cs = net.C.segs && net.C.segs.get(ref && ref.id);
          if (!cs || !cs.g || !cs.g.pts || cs.g.pts.length < 2) continue;
          if (M.segMode(cs.g, city, r.line) !== 'along') continue;   // 只有沿路借道段占路
          const pts = cs.g.pts;
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i], L = U.dist(a[0], a[1], b[0], b[1]);
            const n = Math.max(1, Math.ceil(L / step));
            for (let k = 0; k < n; k++) {
              const t = (k + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
              seen.clear();
              const ids = Geo.query(bk, x - match, y - match, x + match, y + match, seen);
              let best = match, bi = -1;
              for (const li of ids) {
                const Lk = road.links[li];
                if (!Lk || !Lk.pts || Lk.cls < 2) continue;   // 支路以下不计（公交不占小区内部路）
                const d = U.distToPoly(x, y, Lk.pts);
                if (d < best) { best = d; bi = li; }
              }
              if (bi >= 0) { const arc = 2 * bi; if (mul[arc] > take) { mul[arc] = take; mul[arc + 1] = take; } }
            }
          }
        }
      }
    }
    this.busLaneMul = mul; this.busLaneDirty = false;
  };
  // 线网或道路变化后置脏；置脏时唤醒求解以便按新的占路系数重新分配车流
  Model.prototype.invalidateBusLane = function () { this.busLaneDirty = true; this.wake(1); };
  Model.prototype.params = function () {
    const c = CFG.choice, y = this.year;
    return {
      vot: U.interp(c.vot, y), cpk: U.interp(c.carCostPerKm, y), park: U.interp(c.parking, y), occ: U.interp(c.occupancy, y),
      theta: c.theta, walkW: c.walkW, waitW: c.waitW, tpen: c.transferPen, xpen: c.xferBase != null ? c.xferBase : c.transferPen, opn: c.outTransferPen, carAccess: c.carAccess,
    };
  };
  // 票价（v2.1 第二轮）：统一票价（flat）或按里程计费（dist：起步价 flat 含 km0 公里，之后每 step 公里加 inc，最高 cap，0 为不封顶）。
  // 里程取所选进出站之间的地铁乘车距离，换乘不另收费；统一票价时 inc 为 0，与原来的计算逐位相同
  Model.prototype.fareFor = function () { return this.fare.flat; };
  Model.fareParams = function (f) {
    const d = f && f.mode === 'dist';
    return { km0: d ? f.km0 : 0, step: d ? f.step : 1, inc: d ? f.inc : 0, cap: d ? f.cap : 0 };
  };
  Model.fareAt = function (f, km) {
    let v = f.flat;
    if (f.mode === 'dist' && f.inc > 0 && km > f.km0) { v += Math.ceil((km - f.km0) / f.step - 1e-9) * f.inc; if (f.cap > 0 && v > f.cap) v = f.cap; }
    return v;
  };
  // 物价参考票价（v2.6.1）：开局票价按本图造价指数折算到当年
  Model.fareRef = function (y) { const f0 = CFG.fareDefault.flat, inf = CFG.cost.inflation, b = CFG.econBase || 1990; return f0 * U.priceIndex(y, inf, b) / U.priceIndex(CFG.START.y, inf, b); };
  // 票价折合多少分钟（v2.6.1 玩家反馈）。原来直接按「票价 ÷ 时间价值」：早期时间价值很低，票价 2 元相当于 48 分钟，涨 25% 客流掉三成多、票款反而减少；
  // 后期相当于 3 分钟，涨一倍也几乎没影响。现在以物价参考票价为锚：跟着物价涨不会被额外惩罚，超过参考票价越多越难接受，各年代的涨价反应接近
  Model.fareMinutes = function (fare, ref, vot) {
    if (!(fare > 0)) return 0;
    const c = CFG.choice, mRef = ref / vot * 60, r = fare / ref, L = Math.log(r), S = c.fareSens || 0;
    if (!S) return fare / vot * 60;
    if (r >= 1) return mRef + S * L + (c.fareOver || 0) * L * L;
    return Math.max(mRef + S * L, mRef * r);
  };
  // 跨境附加费（v2.7）折合的步行分钟：按票价折合分钟的差额，除以步行时间权重后加到接驳口的进站步行上
  Model.prototype.crossMin = function (f) {
    const fee = this.crossFee && this.crossFee[f.id]; if (!(fee > 0)) return 0;
    const vot = U.interp(CFG.choice.vot, this.year), ref = Model.fareRef(this.year), base = this.fare ? this.fare.flat : ref;
    return Math.max(0, Model.fareMinutes(base + fee, ref, vot) - Model.fareMinutes(base, ref, vot)) / (CFG.choice.walkW || 1);
  };
  // 某乘距的票价折合分钟：长途的参考票价按开局的里程阶梯放大（统一票价的地图不放大）
  Model.fareMinAt = function (f, km, y, vot) {
    const D = CFG.fareDist; let k = 1;
    if (CFG.fareDefault.dist !== false && D && km > D.km0) k = Math.min(1 + Math.ceil((km - D.km0) / D.step - 1e-9) * D.inc, D.cap);
    return Model.fareMinutes(Model.fareAt(f, km), Model.fareRef(y) * k, vot);
  };
  // 方式选择用的查表（逐 OD 不做对数运算）：下标为起步里程之外的计费段数
  Model.fareTab = function (f, y, vot) {
    const fp = Model.fareParams(f), out = [], nMax = fp.inc > 0 ? Math.min(63, fp.cap > 0 ? Math.max(1, Math.ceil((fp.cap - f.flat) / fp.inc)) : 63) : 0;
    for (let n = 0; n <= nMax; n++) out.push(Model.fareMinAt(f, n ? fp.km0 + (n - 0.5) * fp.step : Math.min(fp.km0, CFG.fareDist ? CFG.fareDist.km0 : 0), y, vot));
    return out;
  };
  // 输入签名用的票价键：统一票价仍是数值本身（与旧版缓存、签名一致），按里程时为参数串
  Model.fareKey = function (f) { return f.mode === 'dist' ? 'd' + [f.flat, f.km0, f.step, f.inc, f.cap].join(',') : f.flat; };
  // 两种票制一起参与缓存签名（v3.23）：只用电铁那张票会漏掉「改了电车票价但不重算」的情况
  Model.fareKeyAll = function (m) { return Model.fareKey(m.fare) + '|' + Model.fareKey(m.fareTram || CFG.tram.fareDefault) + '|' + Model.fareKey(m.fareBus || CFG.bus.fareDefault); };

  // ---------------- 重要设施节点 ----------------
  // 运营中的重要设施作为独立的目的地节点（编号 Z + k）：位置、场地格与步行接驳单独计算；道路行程按所在小区计算
  Model.prototype.buildFacNodes = function () {
    const city = this.city, Z = this.Z, Fac = CM.Fac;
    const all = Fac ? Fac.list(city) : [];
    const list = all.filter(function (f) { return Fac.active(f, this.year, city); }, this);
    const F = list.length, NZ = Z + F;
    const hostZ = new Int32Array(NZ), nx = new Float32Array(NZ), ny = new Float32Array(NZ), reach = new Float32Array(F);
    for (let z = 0; z < Z; z++) hostZ[z] = z;
    const cells = [], cellFac = new Map(), ringFac = new Map(), inner = new Float32Array(F), excl = new Uint8Array(city.N), we = new Float32Array(F);
    const walk = city.walk, VW = city.VW;
    const onRoad = function (cc) { if (!walk) return true; const v = ((cc / city.W) | 0) * VW + cc % city.W; return walk.deg[v] > 0 || walk.deg[v + 1] > 0 || walk.deg[v + VW] > 0 || walk.deg[v + VW + 1] > 0; };
    list.forEach(function (f, k) {
      const c0 = city.cellAt(f.x, f.y);
      hostZ[Z + k] = c0 >= 0 ? city.zoneOf(c0) : 0; nx[Z + k] = f.x; ny[Z + k] = f.y;
      const cs = Fac.siteCells(f, city); cells.push(Int32Array.from(cs));
      for (const c of cs) { let a = cellFac.get(c); if (!a) { a = []; cellFac.set(c, a); } a.push(k); if (f.lmK >= 0) excl[c] = 1; }
      // 出入口（v2.2 修正）：场地格及其外围一圈的陆地格。公园、宫苑、填海地等场地内部没有可步行的街道时，
      // 车站只要能步行到达场地边缘即可服务整个设施（另计场内步行时间），不再因场内不可步行而永远无法接驳
      const seen = new Set();
      let linked = false;
      const addRing = function (cc) { let a = ringFac.get(cc); if (!a) { a = []; ringFac.set(cc, a); } a.push(k); if (onRoad(cc)) linked = true; };
      for (const c of cs) { const i = c % city.W, j = (c / city.W) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= city.W || jj >= city.H) continue;
          const cc = jj * city.W + ii; if (seen.has(cc) || city.landFrac[cc] < 0.3) continue; seen.add(cc);
          addRing(cc);
        } }
      // 场地周围没有路（v2.6.1）：入口向外延伸到最近的路（最多约 1 km、不跨水面），这段路程计入场内步行
      if (!linked && walk && !f.ext) {
        let x0 = city.W, x1 = 0, y0 = city.H, y1 = 0;
        seen.forEach(function (c) { const i = c % city.W, j = (c / city.W) | 0; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; });
        for (let r = 1; r <= 4 && !linked; r++) {
          for (let jj = y0 - r; jj <= y1 + r; jj++) for (let ii = x0 - r; ii <= x1 + r; ii++) {
            if ((jj !== y0 - r && jj !== y1 + r && ii !== x0 - r && ii !== x1 + r) || ii < 0 || jj < 0 || ii >= city.W || jj >= city.H) continue;
            const cc = jj * city.W + ii; if (seen.has(cc) || city.landFrac[cc] < 0.3 || !onRoad(cc)) continue;
            let wet = false;
            for (let t = 0.1; t < 0.95 && !wet; t += 0.1) if (city.waterDistAt(f.x + (ii + 0.5 - f.x) * t, f.y + (jj + 0.5 - f.y) * t) < 0) wet = true;
            if (wet) continue;
            seen.add(cc); addRing(cc); reach[k] = r * CFG.CELL_M;
          }
        }
      }
      inner[k] = Math.min(600, Math.sqrt(cs.length) * CFG.CELL_M * 0.4);   // 场内步行（米），大型公园与会展场馆约数分钟
      we[k] = f.we || f.T.we || 1;   // 单个设施可覆盖周末倍数（如主题乐园，v2.2）
    });
    const key = list.map(function (f) { return f.id; }).join(',');
    if (this.fn && this.fn.key !== key) this.facDaily = null;
    this.fn = { F: F, NZ: NZ, list: list, ids: list.map(function (f) { return f.id; }), key: key, hostZ: hostZ, nx: nx, ny: ny, cells: cells, cellFac: cellFac, ringFac: ringFac, inner: inner, reach: reach, excl: excl, we: we };
    return this.fn;
  };
  Model.prototype.facIndex = function (id) { return this.fn ? this.fn.ids.indexOf(id) : -1; };

  // ---------------- 小区与需求 ----------------
  // 小区汇总：人口、岗位；普通设施的分目的吸引量（上学、购物、医疗、休闲，按用地与人口估算）；枢纽接驳的城市端权重。
  // 地标类重要设施的场地格不计入小区吸引（由设施节点单独吸引），避免重复计算
  Model.prototype.buildZones = function () {
    const city = this.city, LU = CM.LU, Z = this.Z;
    const fn = this.buildFacNodes(), excl = fn.excl;
    const A = this.zA, hub = this.zHub;
    for (let z = 0; z < Z; z++) {
      let p = 0, j = 0, a = 0, sx = 0, sy = 0, sw = 0, aSc = 0, aSh = 0, aMd = 0, aLz = 0, h = 0, bw = -1, bc = this.zoneCells[z][0];
      for (const c of this.zoneCells[z]) {
        const pc = city.pop[c], jc = city.jobs[c];
        p += pc; j += jc;
        const L = city.lu[c], com = L === LU.COM || L === LU.MIX;
        a += jc * (com ? 1.0 : (L === LU.INST ? 0.8 : 0.35)) + pc * 0.22;
        h += pc + jc * (com ? 0.6 : 0.2);
        if (!excl[c]) {
          aSc += pc * 0.25 + (L === LU.INST ? jc * 1.2 : 0);
          aSh += jc * (com ? 1 : (L === LU.RES ? 0.5 : (L === LU.IND ? 0.1 : 0.3))) + pc * 0.05;
          aMd += (L === LU.INST ? jc * 0.5 : 0) + (com ? jc * 0.05 : 0) + pc * 0.03;
          aLz += (city.isPark[c] || L === LU.PARK ? 400 * city.landFrac[c] : 0) + (L === LU.HILL ? 60 * city.landFrac[c] : 0) + (com ? jc * 0.25 : 0) + pc * 0.12 + (L === LU.LANDMARK ? 200 : 0);
        }
        const w = pc + jc;
        if (w > bw) { bw = w; bc = c; }
        sx += w * ((c % CFG.W) + 0.5); sy += w * (((c / CFG.W) | 0) + 0.5); sw += w;
      }
      this.zPop[z] = p; this.zJobs[z] = j; this.zAttr[z] = a; this.zReg[z] = city.region[bc];   // 小区所属片区：人口与岗位最多的格所在片区（历史阶段的出行走廊用）
      A[z] = aSc; A[Z + z] = aSh; A[2 * Z + z] = aMd; A[3 * Z + z] = aLz; hub[z] = h;
      const zi = z % this.ZW, zj = (z / this.ZW) | 0;
      this.zCx[z] = sw > 1 ? sx / sw : zi * CFG.ZONE + CFG.ZONE / 2;
      this.zCy[z] = sw > 1 ? sy / sw : zj * CFG.ZONE + CFG.ZONE / 2;
      fn.nx[z] = this.zCx[z]; fn.ny[z] = this.zCy[z];
    }
  };
  Model.prototype.buildDemand = function () {
    const g = this.buildDemandGen();
    while (!g.next().done) { /* run */ }
  };
  // 每人每日的出行率（来回各一次计为一次往返）：通勤、上学、购物、医疗、休闲
  Model.prototype.tripRates = function (y) {
    const c = CFG.choice, ps = c.purposeShare;
    const wr = U.interp(c.workerRate, y), hr = U.interp(c.hoRate, y);
    const sc = U.interp(ps.sc, y), md = U.interp(ps.md, y), lz = U.interp(ps.lz, y), sh = Math.max(0.05, 1 - sc - md - lz);
    return [wr, hr * sc, hr * sh, hr * md, hr * lz];
  };
  // 周末各目的出行相对工作日的倍数：双休日制度下取 CFG.trips.weekend；周六仍上班、上课的年代（CFG.workWeek）
  // 周六的通勤约为工作日的 95%、上学约 90%，周日不变，周末两天平均
  Model.prototype.weekendMult = function (y) {
    const T = CFG.trips.weekend, ww = CFG.workWeek || {};
    const sat = ww.sat ? U.clamp(U.interp(ww.sat, y), 0, 1) : 0, sch = ww.school ? U.clamp(U.interp(ww.school, y), 0, 1) : 0;
    const out = PK.map(function (k) { return T[k]; });
    out[HW] = T.hw + (0.95 - T.hw) * sat * 0.5;
    out[1] = T.sc + (0.9 - T.sc) * sch * 0.5;
    return out;
  };
  // 时间切片版本：每 16 个起点让出一次；结果在最后一次性替换 this.od
  // 生产约束的重力模型：各目的的出行总量只由居住人口与出行率决定，设施只改变去向（不凭空增加出行）；
  // 枢纽接驳由设施给定（外生的铁路与航空旅客），按人口与岗位分布到全市
  Model.prototype.buildDemandGen = function* () {
    const Z = this.Z, y = this.year, c = CFG.choice, T = CFG.trips, Fac = CM.Fac;
    const fn = this.fn, F = fn.F, NZ = fn.NZ;
    pmark('demand:prep');
    // 历史发展阶段（v2.2，eras.js）：各目的出行强度、通勤与生活出行的距离、枢纽接驳与区域间走廊随年代平滑变化
    const ED = CM.Eras && CM.Eras.enabled() ? CM.Eras.demand(y) : null;
    const L1 = U.interp(c.distDecayHW, y) * (ED ? ED.decayHW : 1), L2 = U.interp(c.distDecayHO, y) * (ED ? ED.decayHO : 1);
    const rate = this.tripRates(y);
    if (ED) for (let p = 0; p < 5; p++) rate[p] *= ED.rate[p];
    // 走廊：片区对之间的去向倍数（对称），作用于通勤与购物；叠加人口流动引擎输出的跨区/跨城轨交增幅
    let corr = null, RN = 0;
    const pfCorr = (this.city && this.city._pfIdx && this._popFlowCorr) ? this._popFlowCorr : null;
    if ((ED && ED.corr.length) || (pfCorr && pfCorr.length)) {
      const regs = this.city.regions, at = new Map(); regs.forEach(function (r, k) { at.set(r.id, k); });
      RN = regs.length; corr = new Float32Array(RN * RN).fill(1);
      if (ED && ED.corr.length) {
        for (const cr of ED.corr) { if (!at.has(cr.a) || !at.has(cr.b)) continue; const a = at.get(cr.a), b = at.get(cr.b); corr[a * RN + b] = cr.f; corr[b * RN + a] = cr.f; }
      }
      if (pfCorr && pfCorr.length) {
        for (const cr of pfCorr) { if (!at.has(cr.a) || !at.has(cr.b)) continue; const a = at.get(cr.a), b = at.get(cr.b); corr[a * RN + b] = Math.max(corr[a * RN + b], cr.f); corr[b * RN + a] = Math.max(corr[b * RN + a], cr.f); }
      }
    }
    const Ls = [L1, L2 * T.decay.sc, L2 * T.decay.sh, L2 * T.decay.md, L2 * T.decay.lz];
    const kmPerCell = CFG.CELL_M / 1000 * 1.2;
    // 各目的的小区吸引（工作 = 岗位）；重要设施按参考比例取得吸引量，并从所在小区扣除（地标类设施的场地已在 buildZones 中排除）
    const A = [this.zJobs, new Float64Array(Z), new Float64Array(Z), new Float64Array(Z), new Float64Array(Z)];
    const sumA = [0, 0, 0, 0, 0];
    for (let p = 1; p < 5; p++) for (let z = 0; z < Z; z++) { A[p][z] = this.zA[(p - 1) * Z + z]; sumA[p] += A[p][z]; }
    const fA = [null, new Float64Array(F), new Float64Array(F), new Float64Array(F), new Float64Array(F)];
    const fL = new Float64Array(F), hubs = [];
    // 各目的的设施吸引合计不超过 trips.facCap（放大设施吸引后，避免设施占去该目的的大部分出行）
    const fSum = [0, 0, 0, 0, 0], capK = [1, 1, 1, 1, 1], FCAP = T.facCap || 1;
    for (let k = 0; k < F; k++) { const f = fn.list[k]; if (f.T.hub) continue; const s = Fac.share(f, y); for (let p = 1; p < 5; p++) fSum[p] += s * (f.p[PK[p]] || 0); }
    for (let p = 1; p < 5; p++) if (fSum[p] > FCAP) capK[p] = FCAP / fSum[p];
    for (let k = 0; k < F; k++) {
      const f = fn.list[k];
      if (f.T.hub) { hubs.push(k); continue; }
      fL[k] = L2 * f.T.L;
      const s = Fac.share(f, y);
      for (let p = 1; p < 5; p++) {
        const fr = f.p[PK[p]] || 0; if (!fr) continue;
        const a = s * fr * capK[p] * sumA[p];
        fA[p][k] = a;
        if (f.lmK < 0) { const hz = fn.hostZ[Z + k]; A[p][hz] = Math.max(A[p][hz] * 0.3, A[p][hz] - a); }
      }
    }
    // 枢纽接驳：城市一端按人口与岗位（含商务、酒店）分布；图外长途国铁/航空口赋予极缓衰减覆盖全城，市内枢纽适度扩宽
    const Lh = L1 * T.decay.hub, hubTours = hubs.map(function (k) {
      const f = fn.list[k], out = new Float64Array(Z), tot = Fac.pax(f, y) / 2 * (ED ? ED.hub : 1);
      const isExtRail = !!(f.ext && (f.t === 'rail' || f.t === 'air'));
      const LhF = isExtRail ? Math.max(85, L1 * 9) : (f.ext ? Math.max(45, L1 * 4.5) : Math.max(30, Lh, L1 * 3.2));
      let s = 0;
      for (let z = 0; z < Z; z++) {
        if (this.zHub[z] <= 0 || z === fn.hostZ[Z + k]) continue;
        const d = U.dist(f.x, f.y, this.zCx[z], this.zCy[z]) * kmPerCell;
        out[z] = this.zHub[z] * Math.exp(-d / LhF); s += out[z];
      }
      if (s > 0) for (let z = 0; z < Z; z++) out[z] *= tot / s;
      return out;
    }, this);
    const rsum = rate[0] + rate[1] + rate[2] + rate[3] + rate[4];
    const zAsum = new Float64Array(Z);
    for (let z = 0; z < Z; z++) zAsum[z] = A[1][z] + A[2][z] + A[3][z] + A[4][z];
    const act = [];
    for (let z = 0; z < Z; z++) if (!(this.zJobs[z] < 5 && zAsum[z] < 5)) act.push(z);
    // 输出写入复用的类型数组（两套交替使用：新的需求表算完前，旧表保持不变）
    this._odBufs = this._odBufs || [null, null];
    const cur = this.od && this.od.dest ? this.od.dest.buffer : null;
    this._odFlip = this._odBufs[0] && this._odBufs[0].dest.buffer === cur ? 1 : 0;   // 用当前需求表没有引用的那一套
    let ob = this._odBufs[this._odFlip];
    const per = 240 + F + hubs.length;
    if (!ob || ob.cap < Z * 120) ob = this._odBufs[this._odFlip] = odBuffer(Z * 160);
    // 距离衰减表（见 demandOrigin）：覆盖整张地图的对角距离，步长 5 m，按目的采用混合短/中/长途衰减核
    const LH = 0.005, nT = Math.ceil(Math.hypot(CFG.W, CFG.H) * kmPerCell / LH) + 1;
    const mixSpec = [
      [0.82, 1.0, 0.18, 2.4], // hw 高频通勤：近中程为主 + 跨区/跨城通勤长尾
      [1.00, 1.0, 0.00, 1.0], // sc 高频上学：短途主导
      [0.72, 1.0, 0.28, 4.2], // sh 中频购物/商务：短途 + 中途跨区/城际
      [0.68, 1.0, 0.32, 4.8], // md 中频医疗：本地 + 区域医疗中心中途
      [0.55, 1.0, 0.45, 7.2], // lz 低频休闲旅游：中途 + 城际长途周末游
    ];
    const lut = {
      inv: 1 / LH, n: nT,
      t: Ls.map(function (Lk, p) {
        const t = new Float64Array(nT + 1), ms = mixSpec[p] || [1, 1, 0, 1];
        const w1 = ms[0], k1 = ms[1], w2 = ms[2], k2 = ms[3];
        for (let k = 0; k <= nT; k++) {
          const d = k * LH;
          t[k] = w1 * Math.exp(-d / (Lk * k1)) + (w2 > 0 ? w2 * Math.exp(-d / (Lk * k2)) : 0);
        }
        return t;
      })
    };
    const basis = { Z: Z, F: F, A: A, Ls: Ls, lut: lut, act: act, corr: corr, RN: RN, zReg: this.zReg, fA: fA, fL: fL, rate: rate, rw: rate.map(function (r) { return r / rsum; }),
      zPop: this.zPop, zCx: this.zCx, zCy: this.zCy, nx: fn.nx, ny: fn.ny, hostZ: fn.hostZ, kmPerCell: kmPerCell, hubs: hubs, hubTours: hubTours };
    const D = demandWork(basis, ob), start = new Int32Array(Z + 1);
    const buildMs = CM.__gentle ? 4 : (CFG.perf && CFG.perf.trafficBuildMs) || 12;
    let sliceAt = performance.now(), pooled = false;
    // v4.05：开局/读档期间不走线程池——主线程已经算好了这份需求表，池只会再算一遍还占着进度条。
    // v4.28：改成「确认线程活着才用」。载入一开始就预热了池（main.js runLoad），城市生成那三秒同步做完了
    // 3 秒的 ping 探测；probed 为真说明 worker 真的回了 pong，这时并行算需求是纯赚（cz27 3.0 s → 0.5 s）。
    // 探测没通过（脚本错误 / blob 被拦）就照旧走主线程，绝不会出现「等超时卡在 5%」那种反复。
    const loadingNow = !!(CM.isLoading && CM.isLoading());
    // CM.__quietSolve：进图后的后台补算（main.js beginSolveJob）。这里只借两个核（cap=2），
    // 而且必须先等到 ping 回来（probed）才提交——否则失败要白等一个探测超时，反而更慢。
    const needProbe = loadingNow || !!CM.__quietSolve;
    if (!this.syncSolve && act.length >= 64 && (!needProbe || DemandPool.probed) && DemandPool.ready()) {
      const epoch = this.epoch;
      const req = DemandPool.submit(structuredClone(basis), per, () => !this.retired && this.epoch === epoch);
      try {
        yield* waitForWorker(DemandPool, req, () => req.remaining);
        if (!req.failed) {
          const total = req.results.reduce((n, r) => n + r.dest.length, 0);
          if (D.out.cap < total) D.out = this._odBufs[this._odFlip] = odBuffer(total);
          const dest = D.out.dest, t = D.out.t;
          let origin = 0;
          sliceAt = performance.now();
          for (const part of req.results) {
            const len = part.dest.length;
            dest.set(part.dest, D.n);
            for (let p = 0; p < NPK; p++) {
              const v = part.t[p];
              t[p].set(v, D.n);
              let sum = D.tot[p];
              for (let k = 0; k < len; k++) sum += v[k];
              D.tot[p] = sum;
            }
            for (let k = 1; k < part.start.length; k++) start[++origin] = D.n + part.start[k];
            D.n += len;
            if (performance.now() - sliceAt >= buildMs) { yield; sliceAt = performance.now(); }
          }
          pooled = true;
        }
      } finally { DemandPool.cancel(req); }
    }
    if (!pooled) for (let i = 0; i < Z; i++) {
      if (i > 0 && (i & 1) === 0 && performance.now() - sliceAt >= buildMs) { yield; sliceAt = performance.now(); }
      if (D.out.cap - D.n < per) D.out = this._odBufs[this._odFlip] = odGrow(D.out, D.n, Math.max(D.out.cap * 2, D.n + per * 64));
      demandOrigin(D, i);
      start[i + 1] = D.n;
    }
    pmark('demand:loop');
    // 柏林分治期限制跨界出行，同侧出行仍按本地人口、岗位和设施分布
    if (CFG.systems && CFG.systems.berlinProfiles && CM.Berlin) CM.Berlin.demand(this, D, start);
    const n = D.n, o = D.out;
    const skim = yield* skimLayoutGen(Z, start, o.dest, fn.hostZ, n);
    pmark('demand:skim');
    this.od = { skim: skim, start: start, dest: o.dest.subarray(0, n), t: o.t.map(function (a) { return a.subarray(0, n); }), tot: D.tot, F: F, NZ: NZ, key: fn.key };
    let popSum = 0; for (let z = 0; z < Z; z++) popSum += this.zPop[z] || 0;
    this._demandPop = popSum;
    this._demandFacKey = fn.key;
    this.version++;
  };
  // 分步版本（月度处理中使用，避免单帧长时间停顿）。支持按需跳过未发生显著变化的全城 OD 与步行树重建。
  Model.prototype.refreshCityGen = function* (C, opts) {
    opts = opts || {};
    this.refreshing = true;
    this.cancelPredict();
    const wasGentle = CM.__gentle;
    CM.__gentle = true;
    try {
      const tot = this.city && this.city.totals ? this.city.totals() : null;
      const curPop = tot ? (tot.pop || 0) : 0;
      const popShift = (this._demandPop > 0 && curPop > 0) ? Math.abs(curPop - this._demandPop) / this._demandPop : 1;
      const curFacKey = this.fn ? this.fn.key : '';
      const needDemand = !!(
        opts.forceDemand || !this.od || this.demandDirty ||
        this.city.roadVersion !== this.roadVer ||
        (this._demandFacKey != null && curFacKey !== this._demandFacKey) ||
        popShift >= 0.02 ||
        (opts.ym != null && this._demandYm != null && opts.ym - this._demandYm >= 6)
      );
      if (needDemand) {
        this.demandDirty = false;
        this.buildZones();
        yield;
        yield* this.buildDemandGen();
        if (opts.ym != null) this._demandYm = opts.ym;
      }
      if (this.city.roadVersion !== this.roadVer) { this.syncRoad(); yield; }
      const NC = C || (this.net && this.net.C);
      const sameNet = !!(this.net && NC === this.net.C && this.city.roadVersion === this.roadVer && this.net.acc && this.net.acc.facKey === (this.fn ? this.fn.key : '') && !opts.forceAccess && !needDemand);
      if (NC && !sameNet) {
        const acc = yield* this.computeAccessGen(NC);
        yield* this.setNetworkGen(NC, true, acc);
      } else if (NC && sameNet) {
        this.wake(1);
      }
      this.gen = null;
    } finally {
      this.refreshing = false;
      CM.__gentle = wasGentle;
    }
  };

  // ---------------- 道路网络同步 ----------------
  Model.prototype.computeArcZones = function () {
    const road = this.road, city = this.city;
    const az = new Int16Array(road.nA);
    for (const L of road.links) {
      const m = L.pts[Math.floor(L.pts.length / 2)];
      const c = city.cellAt(m[0], m[1]);
      const z = c < 0 ? 0 : city.zoneOf(c);
      az[2 * L.id] = z; az[2 * L.id + 1] = z;
    }
    this.arcZone = az;
  };
  // Immutable road topology in a compact layout; keep connection order and Float64 costs.
  Model.prototype.prepareRoad = function () {
    const road = this.road, start = new Int32Array(this.Z + 1), zones = [], nodes = [], times = [], km = [];
    for (let z = 0; z < this.Z; z++) {
      const list = road.zoneConn[z] || [];
      if (list.length) zones.push(z);
      for (const c of list) { nodes.push(c.node); times.push(c.t); km.push(c.km); }
      start[z + 1] = nodes.length;
    }
    this.roadData = { start: start, zones: Int32Array.from(zones), nodes: Int32Array.from(nodes), times: Float64Array.from(times), km: Float64Array.from(km), arcKm: Float64Array.from(road.arcLen, function (v) { return v / 1000; }), uniqueKeys: new Set(road.links.map(function (L) { return L.key; })).size === road.links.length };
  };
  Model.prototype.syncRoad = function () {
    this.wake();
    this.results=null;
    const old = this.road, nw = this.city.car;
    // Preserve legacy state remapping even for identical graphs with duplicate link keys.
    if (old === nw && this.roadData.uniqueKeys) { this.roadVer = this.city.roadVersion; this.version++; return; }
    const map = new Map();
    old.links.forEach(function (L) { map.set(L.key, L); });
    const remap = function (arr, fillFn) {
      const out = new Float32Array(nw.nA);
      for (const L of nw.links) {
        const o = map.get(L.key);
        for (let d = 0; d < 2; d++) {
          const a = 2 * L.id + d;
          if (o) {
            const sameDir = o.verts[0] === L.verts[0];
            out[a] = arr[2 * o.id + (sameDir ? d : 1 - d)];
          } else out[a] = fillFn(a);
        }
      }
      return out;
    };
    for (const dt of DT) {
      for (const P of this.ctxs[dt].per) {
        if (!P) continue;
        P.arcVol = remap(P.arcVol, function () { return 0; });
        P.arcTime = remap(P.arcTime, function (a) { return nw.arcT0[a]; });
      }
    }
    this.road = nw; this.roadVer = this.city.roadVersion;
    this.prepareRoad();
    this.computeArcZones();
    this.busLaneDirty = true;   // 道路变了，占路系数要重新匹配到新的 link 编号
    this.version++;
  };

  // ---------------- 地铁网络与步行接驳 ----------------
  // 建设提示只查询现有步行图，不运行客流预测，也不占用求解器的堆和工作数组。
  Model.prototype.walkTransferPreview = function (from, stations) {
    const city=this.city,walk=city.walk,limit=CFG.walk.transferMaxM,scale=CFG.CELL_M,rules=limit+':'+scale;
    if(this._hintWalk!==walk||this._hintRules!==rules){this._hintWalk=walk;this._hintRules=rules;this._hintTrees=new Map();}
    const c=city.cellAt(from.x,from.y);if(c<0||!walk)return [];
    const targets=stations.filter(s=>s.id!==from.id&&U.dist(from.x,from.y,s.x,s.y)*scale<=limit+150);if(!targets.length)return [];
    const key=from.x+':'+from.y;let tree=this._hintTrees.get(key);
    const corners=c=>{const i=c%city.W,j=(c/city.W)|0,v=j*city.VW+i;return [v,v+1,v+city.VW,v+city.VW+1];};
    if(!tree){const dist=new Map(),pred=new Map(),heap=new U.Heap(64);
      for(const v of corners(c)){if(!walk.deg[v])continue;const d=U.dist(from.x,from.y,city.vx[v],city.vy[v])*scale;if(d<=limit&&d<(dist.get(v)??Infinity)){dist.set(v,d);pred.set(v,-1);heap.push(d,v);}}
      while(heap.n){const u=heap.pop(),du=heap.lastKey;if(du>dist.get(u))continue;for(let e=walk.start[u];e<walk.start[u+1];e++){const v=walk.to[e],nd=du+walk.len[e];if(nd<=limit&&nd<(dist.get(v)??Infinity)){dist.set(v,nd);pred.set(v,u);heap.push(nd,v);}}}
      tree={dist,pred};if(this._hintTrees.size>=64)this._hintTrees.delete(this._hintTrees.keys().next().value);this._hintTrees.set(key,tree);
    }
    const directLimit = Math.min(250, limit);
    const links=[];for(const s of targets){const c2=city.cellAt(s.x,s.y);if(c2<0)continue;let best=Infinity,end=-1;
      for(const v of corners(c2)){const d=(tree.dist.get(v)??Infinity)+U.dist(s.x,s.y,city.vx[v],city.vy[v])*scale;if(d<best){best=d;end=v;}}
      if(best<=limit){const path=[];let v=end,guard=0;while(v>=0&&guard++<city.V){path.push([city.vx[v],city.vy[v]]);v=tree.pred.get(v)??-1;}path.reverse();path.unshift([from.x,from.y]);path.push([s.x,s.y]);links.push({station:s.id,metres:best,path});continue;}
      const dm=U.dist(from.x,from.y,s.x,s.y)*scale;
      if(dm<=directLimit){let dry=true;for(let q=0.25;q<1;q+=0.25)if(city.waterDistAt(from.x+(s.x-from.x)*q,from.y+(s.y-from.y)*q)<0){dry=false;break;}if(dry&&dm*1.25<=limit)links.push({station:s.id,metres:dm*1.25,path:[[from.x,from.y],[s.x,s.y]]});}
    }return links;
  };
  // 小区与重要设施节点的接驳表：可步行到达的车站（最多 ACC_MAX 个，v2.9 由 4 个增至 6 个）、覆盖比例与平均步行时间
  const ACC_MAX = 6;   // 接驳组合缓存按每端 3 位编码（a << 3 | b），不能超过 8
  // 分步执行（v2.5 性能）：月结时每处理一批车站让出主线程；结果与一次算完相同
  Model.prototype.computeAccess = function (C) { const it = this.computeAccessGen(C); let r = it.next(); while (!r.done) r = it.next(); return r.value; };
  Model.prototype.computeAccessGen = function* (C) {
    const city = this.city, walk = city.walk, VW = city.VW, N = C.stations.length;
    const maxM = CFG.walk.maxAccessM, xferM = CFG.walk.transferMaxM, extra = CFG.walk.cellExtraM, mpm = CFG.walk.mPerMin;
    const accM = C.accM;
    let maxAccAll = maxM;
    if (accM) for (let i = 0; i < accM.length; i++) if (accM[i] > maxAccAll) maxAccAll = accM[i];
    const nC = city.N, Z = this.Z, fn = this.fn, F = fn ? fn.F : 0, NZ = Z + F;
    const cellWalk = new Float32Array(nC).fill(Infinity), cellStation = new Int32Array(nC).fill(-1);
    // 每个格子的接驳上限取「服务它的那座车站」的半径（电车站更小，城际/高铁站更大），没有车站时为 0（v3.26）
    const cellMax = new Float32Array(nC);
    // 无道路地区离路直达兜底标记与衰减参数（v5.81）：0 = 沿道路可达（权重 1.0），1 = 无道路直达兜底（权重 offRoadDecay）
    const cellOffRoad = new Uint8Array(nC);
    // 统计每格被多少座已服务车站覆盖，用于识别大交通小区内互相不重叠的「独立覆盖片区」车站（v5.82）
    const cellCovN = new Uint8Array(nC);
    const offDetour = CFG.walk.offRoadDetour || 1.65;
    const offExtra = CFG.walk.offRoadExtraM || 120;
    const offDecay = CFG.walk.offRoadDecay != null ? CFG.walk.offRoadDecay : 0.50;
    const cellM = CFG.CELL_M || 250;
    const isDryRay = function (x0, y0, x1, y1) {
      for (let q = 0.2; q < 0.9; q += 0.2) {
        if (city.waterDistAt(x0 + (x1 - x0) * q, y0 + (y1 - y0) * q) < 0) return false;
      }
      return true;
    };
    const dist = this._wdist || (this._wdist = new Float64Array(city.V).fill(INF));
    if (dist.length !== city.V) { this._wdist = new Float64Array(city.V).fill(INF); }
    const D_ = this._wdist;
    const pred = this._wpred || (this._wpred = new Int32Array(city.V));
    const touched = [];
    const heap = this.heap;
    const zMap = new Map(), fMap = new Map(), eMap = new Map();
    const cellFac = fn ? fn.cellFac : null, ringFac = fn ? fn.ringFac : null;
    const trees = [], accessible = new Uint8Array(N), catchPop = new Float32Array(N), transfers = [];
    const limit = Math.max(maxAccAll, xferM) + 200;
    const treeRules = maxAccAll + ':' + xferM + ':' + CFG.CELL_M;
    if (this._treeWalk !== walk || this._treeRules !== treeRules) { this._treeWalk = walk; this._treeRules = treeRules; this._walkTrees = new Map(); }
    const treeCache = this._walkTrees;
    // 站外换乘空间桶索引：把 O(N²) 全部站对扫描降为 O(N) 邻桶查询（1103 站从 ~121 万次降到几千次）
    const bkStep = Math.max(1, Math.ceil((xferM + 150) / CFG.CELL_M));
    const stBk = new Map();
    for (let m2 = 0; m2 < N; m2++) {
      if (C.serviced && !C.serviced[m2]) continue;
      const s2 = C.stations[m2];
      const bx = Math.floor(s2.x / bkStep), by = Math.floor(s2.y / bkStep);
      const bkKey = bx * 4096 + by;
      let arr = stBk.get(bkKey);
      if (!arr) stBk.set(bkKey, arr = []);
      arr.push(m2);
    }
    const yieldMs = CM.__gentle ? 4 : 5;
    let sliceT = performance.now();
    for (let k = 0; k < N; k++) {
      if (k > 0 && performance.now() - sliceT >= yieldMs) { yield; sliceT = performance.now(); }
      const st = C.stations[k];
      const myMax = accM && accM[k] ? accM[k] : maxM;   // 这座车站的步行接驳半径
      trees.push(null);
      const c0 = city.cellAt(st.x, st.y);
      if (c0 < 0) continue;
      const ci = c0 % city.W, cj = (c0 / city.W) | 0;
      heap.clear(); touched.length = 0;
      const treeKey = st.x + ':' + st.y;
      const cachedTree = treeCache.get(treeKey);
      let hasWalkTree = false;
      if (cachedTree) {
        trees[k] = cachedTree.tree; accessible[k] = 1; hasWalkTree = true;
        for (let q = 0; q < cachedTree.tree.verts.length; q++) { const v = cachedTree.tree.verts[q]; touched.push(v); D_[v] = cachedTree.exact[q]; }
      } else {
        const corners = [cj * VW + ci, cj * VW + ci + 1, (cj + 1) * VW + ci, (cj + 1) * VW + ci + 1];
        for (const v of corners) {
          if (walk.deg[v] === 0) continue;
          const d0 = U.dist(st.x, st.y, city.vx[v], city.vy[v]) * CFG.CELL_M;
          if (d0 < D_[v]) { if (D_[v] >= INF) touched.push(v); D_[v] = d0; pred[v] = -1; heap.push(d0, v); }
        }
        // 车站所在格四角都不通步行（四周是快速路、没有街道的地块）：出入口接到 2 格内最近的步行路口，路程按直线 × 1.3（v2.9 玩家反馈：
        // 车站明明在运营，进站人数却是 0）
        if (!heap.n) for (let j = Math.max(0, cj - 2); j <= Math.min(city.H, cj + 3); j++) for (let i = Math.max(0, ci - 2); i <= Math.min(city.W, ci + 3); i++) {
          const v = j * VW + i; if (walk.deg[v] === 0) continue;
          const x = city.vx[v], y = city.vy[v], distance = U.dist(st.x, st.y, x, y);
          const d0 = distance * CFG.CELL_M * 1.3;
          if (distance > 2 || d0 > maxM * 0.5 || d0 >= D_[v]) continue;
          // 不用直线接驳跨过水面，跨河步行继续走实际步行网。
          let dry = true;
          for (let q = 0.25; q < 1; q += 0.25) if (city.waterDistAt(st.x + (x - st.x) * q, st.y + (y - st.y) * q) < 0) { dry = false; break; }
          if (dry) { if (D_[v] >= INF) touched.push(v); D_[v] = d0; pred[v] = -1; heap.push(d0, v); }
        }
        if (heap.n) {
          hasWalkTree = true;
          accessible[k] = 1;
          while (heap.n) {
            const u = heap.pop(), du = heap.lastKey;
            if (du > D_[u]) continue;
            for (let e = walk.start[u]; e < walk.start[u + 1]; e++) {
              const v = walk.to[e], nd = du + walk.len[e];
              if (nd < D_[v] && nd <= limit) {
                if (D_[v] >= INF) touched.push(v);
                D_[v] = nd; pred[v] = u; heap.push(nd, v);
              }
            }
          }
          // 行人路径树（未通车站也保留，用于详情中的“接入线路后的潜在覆盖”）
          const tv = Int32Array.from(touched), td = new Float32Array(tv.length), tp = new Int32Array(tv.length);
          for (let q = 0; q < tv.length; q++) { td[q] = D_[tv[q]]; tp[q] = pred[tv[q]]; }
          trees[k] = { verts: tv, dist: td, pred: tp };
          const exact = new Float64Array(tv.length);
          for (let q = 0; q < tv.length; q++) exact[q] = D_[tv[q]];
          // 上限须高于大型线网的车站数（v2.3）：原先 512，六百多座车站时每次改线都清空重算全部步行树
          if (treeCache.size >= Math.max(2048, N * 2)) treeCache.clear();
          treeCache.set(treeKey, { tree: trees[k], exact: exact });
        }
      }
      // 只有接入运营线路的车站提供服务：未通车站不计覆盖、不参与接驳与站外换乘
      if (C.serviced && !C.serviced[k]) { for (const v of touched) D_[v] = INF; continue; }
      // 覆盖格（仅当附近存在步行路网时计算）
      if (hasWalkTree) {
        const span = Math.max(6, Math.ceil(myMax / (CFG.CELL_M || 250)));
        for (let j = Math.max(0, cj - span); j <= Math.min(city.H - 1, cj + span); j++) {
          for (let i = Math.max(0, ci - span); i <= Math.min(city.W - 1, ci + span); i++) {
            const v0 = j * VW + i;
            const cd = Math.min(D_[v0], D_[v0 + 1], D_[v0 + VW], D_[v0 + VW + 1]) + extra;
            if (cd > myMax) continue;
            const c = j * city.W + i;
            if (cellOffRoad[c] || cd < cellWalk[c]) { cellWalk[c] = cd; cellStation[c] = k; cellMax[c] = myMax; cellOffRoad[c] = 0; }
            if (cellCovN[c] < 255) cellCovN[c]++;
            // 重要设施的场地格：按格计（设施本身可能没有居住人口）
            const fl = cellFac && cellFac.get(c);
            if (fl) for (const f of fl) { let m = fMap.get(f); if (!m) { m = new Map(); fMap.set(f, m); } const e = m.get(k) || [0, 0]; e[0] += 1; e[1] += cd; m.set(k, e); }
            const rl = ringFac && ringFac.get(c);
            if (rl) for (const f of rl) { let m = eMap.get(f); if (!m) { m = new Map(); eMap.set(f, m); } const d0 = m.get(k); if (d0 === undefined || cd < d0) m.set(k, cd); }
            const w = city.pop[c] + city.jobs[c];
            if (w <= 0) continue;
            if (cd <= Math.min(750, myMax)) catchPop[k] += city.pop[c] + city.jobs[c];          const z = city.zoneOf(c);
            let m = zMap.get(z); if (!m) { m = new Map(); zMap.set(z, m); }
            const e = m.get(k) || [0, 0]; e[0] += w; e[1] += w * cd; m.set(k, e);
          }
        }
      }
      // 无道路地区离路直达兜底（v5.81）：陆地格若无道路步程可达且直线不跨水面，按 offDetour 绕行 + offExtra 附加距离覆盖，
      // 但覆盖与吸引权重施加 offRoadDecay（默认 0.50，有路区的一半）；已有真实道路覆盖的格子优先保持权重 1.0
      if (myMax > offExtra) {
        const spanOff = Math.max(2, Math.ceil((myMax - offExtra) / Math.max(1, cellM * offDetour)));
        for (let j = Math.max(0, cj - spanOff); j <= Math.min(city.H - 1, cj + spanOff); j++) {
          for (let i = Math.max(0, ci - spanOff); i <= Math.min(city.W - 1, ci + spanOff); i++) {
            const c = j * city.W + i;
            if (city.landFrac && city.landFrac[c] < 0.3) continue;
            if (hasWalkTree) {
              const v0 = j * VW + i;
              if (Math.min(D_[v0], D_[v0 + 1], D_[v0 + VW], D_[v0 + VW + 1]) + extra <= myMax) continue;
            }
            const cx = i + 0.5, cy = j + 0.5;
            const offCd = Math.hypot(st.x - cx, st.y - cy) * cellM * offDetour + offExtra;
            if (offCd > myMax) continue;
            if (!isDryRay(st.x, st.y, cx, cy)) continue;
            accessible[k] = 1;
            const curLim = cellMax[c] || maxM;
            if (cellWalk[c] > curLim || (cellOffRoad[c] === 1 && offCd < cellWalk[c])) {
              cellWalk[c] = offCd; cellStation[c] = k; cellMax[c] = myMax; cellOffRoad[c] = 1;
            }
            if (cellCovN[c] < 255) cellCovN[c]++;
            const fl = cellFac && cellFac.get(c);
            if (fl) for (const f of fl) { let m = fMap.get(f); if (!m) { m = new Map(); fMap.set(f, m); } if (!m.has(k)) m.set(k, [offDecay, offCd * offDecay]); }
            const rl = ringFac && ringFac.get(c);
            if (rl) for (const f of rl) { let m = eMap.get(f); if (!m) { m = new Map(); eMap.set(f, m); } const d0 = m.get(k); if (d0 === undefined || offCd < d0) m.set(k, offCd); }
            const wRaw = city.pop[c] + city.jobs[c];
            if (wRaw <= 0) continue;
            const w = wRaw * offDecay;
            if (offCd <= Math.min(750, myMax)) catchPop[k] += w;
            const z = city.zoneOf(c);
            let m = zMap.get(z); if (!m) { m = new Map(); zMap.set(z, m); }
            const e = m.get(k) || [0, 0]; e[0] += w; e[1] += w * offCd; m.set(k, e);
          }
        }
      }
      // 站外换乘：仅查询 3×3 邻桶内的已服务车站，并按站号升序写入 transfers；
      // 若郊区/非建成区步行路网未覆盖到近邻车站（≤250 m 且无水面阻隔），按直线 × 1.25 兜底，避免巴士/单轨无法换乘
      const sxB = Math.floor(st.x / bkStep), syB = Math.floor(st.y / bkStep);
      const xferCand = [];
      const directMax = Math.min(250, xferM);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const arr = stBk.get((sxB + dx) * 4096 + (syB + dy));
        if (!arr) continue;
        for (let ai = 0; ai < arr.length; ai++) {
          const m2 = arr[ai];
          if (m2 === k) continue;
          const s2 = C.stations[m2];
          const dm = U.dist(st.x, st.y, s2.x, s2.y) * CFG.CELL_M;
          if (dm > xferM + 150) continue;
          const c2 = city.cellAt(s2.x, s2.y); if (c2 < 0) continue;
          const i2 = c2 % city.W, j2 = (c2 / city.W) | 0;
          let best = INF;
          if (heap.n || cachedTree) {
            for (const v of [j2 * VW + i2, j2 * VW + i2 + 1, (j2 + 1) * VW + i2, (j2 + 1) * VW + i2 + 1]) {
              if (D_[v] >= INF) continue;
              const dd = D_[v] + U.dist(s2.x, s2.y, city.vx[v], city.vy[v]) * CFG.CELL_M;
              if (dd < best) best = dd;
            }
          }
          if (best > xferM && dm <= directMax) {
            let dry = true;
            for (let q = 0.25; q < 1; q += 0.25) {
              if (city.waterDistAt(st.x + (s2.x - st.x) * q, st.y + (s2.y - st.y) * q) < 0) { dry = false; break; }
            }
            if (dry) best = dm * 1.25;
          }
          if (C.beBlocked && CM.Berlin && CM.Berlin.east(st) !== CM.Berlin.east(s2)) continue;
          if (best <= xferM) xferCand.push({ a: k, b: m2, m: best });
        }
      }
      if (xferCand.length > 1) xferCand.sort(function (a, b) { return a.b - b.b; });
      for (let qi = 0; qi < xferCand.length; qi++) transfers.push(xferCand[qi]);
      for (const v of touched) D_[v] = INF;
    }
    if (C.stJ && CM.Juris && CM.Juris.portLinks) for (const t of CM.Juris.portLinks(C, C.stJ, this.year, C.serviced)) transfers.push(t);
    yield;
    // 背景交通接驳（v2.9）：车站旁有运营中的铁路站或码头时吸引力更高，感知步行时间缩短，更多人来这里坐地铁（见 BgNet.links）
    const bgLinks = CM.BgNet ? CM.BgNet.links(this.year, C, city) : null, wOf = function (w, s) { return bgLinks ? Math.max(0.2, w - bgLinks.bonus[s]) : w; };
    // 小区接驳表（下标 0…Z−1 为小区，Z…Z+F−1 为重要设施）
    const zl = new Array(NZ).fill(null), zCov = new Float32Array(NZ), zWalk = new Float32Array(NZ), zTot = new Float64Array(Z);
    // 按住处选站（#14）：小区里每一格记到步行最近的车站 own，以 own + stPrior × share 作为分摊底数
    const stPrior = CFG.choice.stPrior != null ? CFG.choice.stPrior : 0.3, ownW = new Map(), exclW = new Map();
    for (let z = 0; z < Z; z++) {
      let tot = 0, cov = 0, wsum = 0;
      ownW.clear(); exclW.clear();
      for (const c of this.zoneCells[z]) {
        const w = city.pop[c] + city.jobs[c];
        tot += w;
        if (cellWalk[c] <= (cellMax[c] || maxM)) {
          const effW = cellOffRoad[c] ? w * offDecay : w;
          cov += effW; wsum += effW * cellWalk[c];
          if (effW > 0) {
            const s = cellStation[c];
            ownW.set(s, (ownW.get(s) || 0) + effW);
            if (cellCovN[c] <= 1) exclW.set(s, (exclW.get(s) || 0) + effW);
          }
        }
      }
      zCov[z] = tot > 0 ? cov / tot : 0; zTot[z] = tot;
      zWalk[z] = cov > 0 ? wsum / cov / mpm : 0;
      const m = zMap.get(z);
      if (m && zCov[z] > 0) {
        const arr = [];
        m.forEach(function (e, s) {
          const ow = ownW.get(s) || 0, own = cov > 0 ? ow / cov : 0, share = e[0] / Math.max(1, tot);
          const excl = ow > 0 ? Math.min(1, (exclW.get(s) || 0) / ow) : 0;
          const avgD = e[1] / e[0];
          // 超过 1 km 的进站接驳（如城际/高铁站）按公交/驾车接驳折算时间，避免徒步罚时过大
          const accMin = avgD > 1000 ? (1000 / mpm + (avgD - 1000) / 280 + 3) : (avgD / mpm);
          arr.push({ s: s, w: wOf(accMin, s), share: share, own: own, excl: excl, p: own + stPrior * share });
        });
        arr.sort(function (a, b) { return a.w - b.w; });
        let pick = arr;
        if (arr.length > ACC_MAX) {
          const mine = arr.filter(function (a) { return a.own > 0; }).sort(function (a, b) { return b.own - a.own; }).slice(0, ACC_MAX), keep = new Set(mine);
          for (const a of arr) { if (keep.size >= ACC_MAX) break; keep.add(a); }
          pick = arr.filter(function (a) { return keep.has(a); });
        }
        zl[z] = pick;
      }
    }
    // 每个运营车站至少出现在一个小区的接驳表里（v2.9 玩家反馈：车站进站人数莫名变成 0）：线网很密时，附近小区各自更近的
    // 车站已占满接驳表，这座站就一个乘客也没有。这样的站补进它覆盖人口最多的小区，替换该小区表里最远的一座
    {
      const cnt = new Uint16Array(N), best = new Array(N).fill(null);
      for (let z = 0; z < Z; z++) if (zl[z]) for (const e of zl[z]) cnt[e.s]++;
      zMap.forEach(function (m, z) { if (z >= Z || !zl[z]) return; m.forEach(function (e, s) { if (!cnt[s] && (!best[s] || e[0] > best[s].w)) best[s] = { z: z, w: e[0], d: e[1] / e[0] }; }); });
      for (let s2 = 0; s2 < N; s2++) {
        const b = best[s2]; if (!b || cnt[s2] || (C.serviced && !C.serviced[s2])) continue;
        const L = zl[b.z]; let j = L.length;
        if (j >= ACC_MAX) { j = -1; for (let q = L.length - 1; q >= 0; q--) if (!L[q].own && cnt[L[q].s] > 1) { j = q; break; } }
        if (j < 0 && L.length >= ACC_MAX) { for (let q = L.length - 1; q >= 0; q--) if (cnt[L[q].s] > 1) { j = q; break; } }
        if (j < 0) continue;
        if (j < L.length) cnt[L[j].s]--;
        const share = b.w / Math.max(1, zTot[b.z]);
        L[j] = { s: s2, w: wOf(b.d / mpm, s2), share: share, own: 0, excl: 0, p: stPrior * share };
        L.sort(function (x, y) { return x.w - y.w; });
        cnt[s2] = 1;
      }
    }
    for (let k = 0; k < F; k++) {
      const cs = fn.cells[k], n = Math.max(1, cs.length);
      let cov = 0, wsum = 0;
      for (const c of cs) if (cellWalk[c] <= (cellMax[c] || maxM)) { cov++; wsum += cellWalk[c]; }
      zCov[Z + k] = cov / n; zWalk[Z + k] = cov > 0 ? wsum / cov / mpm : 0;
      const m = fMap.get(k);
      if (m && cov > 0) {
        const arr = [];
        m.forEach(function (e, s) { arr.push({ s: s, w: wOf(e[1] / e[0] / mpm, s), share: e[0] / n }); });
        arr.sort(function (a, b) { return a.w - b.w; });
        zl[Z + k] = arr.slice(0, ACC_MAX);
      }
      // 按出入口（场地边缘）计：能步行到达边缘的车站服务全部到访者，步行时间 = 到边缘 + 场内步行
      let em = eMap.get(k);
      // 地图外设施的接驳点、接驳口附近的车站：与 Fac.extLink 同一口径，周围没有路也能接驳，路程按直线 × 1.35 计
      const fExt = fn.list[k];
      if (fExt.ext && !fExt.ext.gate) for (let s = 0; s < N; s++) {
        if ((C.serviced && !C.serviced[s]) || (em && em.has(s))) continue;
        const dc = CM.Fac.extNear(fExt, C.stations[s]);
        if (dc < 0) continue;
        if (!em) { em = new Map(); eMap.set(k, em); }
        em.set(s, Math.max(60, dc * CFG.CELL_M * 1.35));
      }
      // 步行网络没有通到场地（填海地、无街道的园区）时：直线距离 × 1.35 的绕行系数，不跨越水面，且在步行上限的八成以内。
      // 车站自己周围没有路时同样按这条算（玩家反馈：新站就在设施旁边，却因为附近没有人行道接不上；别的车站能走到时也不例外）
      if (!fExt.ext) {
        const f = fExt, none = !em || !em.size;
        for (let s = 0; s < N; s++) {
          if ((C.serviced && !C.serviced[s]) || (em && em.has(s)) || (!none && accessible[s])) continue;
          const st = C.stations[s], d = U.dist(st.x, st.y, f.x, f.y) * CFG.CELL_M * 1.35 - Math.sqrt(fn.cells[k].length) * CFG.CELL_M * 0.5;
          if (d > maxM * 0.8) continue;
          // 水面只判断到场地最近的一格：公园中央有湖、景点挨着水边时，从岸上进场不算跨水
          let ex = f.x, ey = f.y, en = Infinity;
          for (const c of fn.cells[k]) { const cx = c % city.W + 0.5, cy = ((c / city.W) | 0) + 0.5, q = U.dist(st.x, st.y, cx, cy); if (q < en) { en = q; ex = cx; ey = cy; } }
          let wet = false;
          for (let t = 0.1; t < 0.95 && !wet; t += 0.1) if (city.waterDistAt(st.x + (ex - st.x) * t, st.y + (ey - st.y) * t) < 0) wet = true;
          if (wet) continue;
          if (!em) { em = new Map(); eMap.set(k, em); }
          em.set(s, Math.max(60, d));
        }
      }
      if (em && em.size) {
        const arr = [], inn = fn.inner[k] + fn.reach[k];
        em.forEach(function (d, s) { arr.push({ s: s, w: wOf((d + inn) / mpm, s), share: 1 }); });
        arr.sort(function (a, b) { return a.w - b.w; });
        zl[Z + k] = arr.slice(0, ACC_MAX); zCov[Z + k] = 1; zWalk[Z + k] = arr[0].w;
      }
    }
    // 地图外设施的接驳口（v2.1）：在地图边缘接驳口建成并接入线路的车站，直接服务该设施的全部接驳出行（步行约 1 分钟）
    if (fn && CM.Fac) for (let k = 0; k < F; k++) {
      const f = fn.list[k]; if (!f.ext) continue;
      if (f.ext.gate) {
        const entries = CM.Fac.gateStations(f, C).slice(0, ACC_MAX), walk = 1 + this.crossMin(f);        zCov[Z + k] = entries.length ? 1 : 0;
        zWalk[Z + k] = entries.length ? 1 : 0;
        zl[Z + k] = entries.length ? entries.map(function (e) { return { s: e.i, w: walk, share: 1 }; }) : null;
        continue;
      }
      const link = CM.Fac.extLink(f, { compiled: C });
      if (link && link.portal) {
        zCov[Z + k] = 1; zWalk[Z + k] = 1; zl[Z + k] = [{ s: link.i, w: 1 + this.crossMin(f), share: 1 }];
      }
    }
    // 枢纽旅客的接驳车站（v2.9）：各小区中心直线 hubFeed.km（或长途枢纽 hubFeedLong.km）以内最近的运营车站
    const HF = CFG.choice.hubFeed, HFL = CFG.choice.hubFeedLong;
    const zFeedS = new Int32Array(Z).fill(-1), zFeedD = new Float32Array(Z);
    const zFeedLongS = new Int32Array(Z).fill(-1), zFeedLongD = new Float32Array(Z);
    if ((HF || HFL) && this.zCx) {
      const kmC = CFG.CELL_M / 1000, lim = HF ? HF.km / kmC : 0, limL = HFL ? HFL.km / kmC : 0, sv = [];
      for (let s = 0; s < N; s++) if (!C.serviced || C.serviced[s]) sv.push(s);
      for (let z = 0; z < Z; z++) {
        const x = this.zCx[z], y = this.zCy[z];
        let bd = lim, bs2 = -1, bdL = limL, bsL = -1;
        for (const s of sv) {
          const st = C.stations[s], dx = st.x - x;
          if (limL > 0 && (dx > bdL || -dx > bdL)) continue;
          const d = Math.hypot(dx, st.y - y);
          if (lim > 0 && d < bd) { bd = d; bs2 = s; }
          if (limL > 0 && d < bdL) { bdL = d; bsL = s; }
        }
        if (bs2 >= 0) { zFeedS[z] = bs2; zFeedD[z] = bd * kmC; }
        if (bsL >= 0) { zFeedLongS[z] = bsL; zFeedLongD[z] = bdL * kmC; }
      }
    }
    // 人口覆盖率（无道路直达兜底格按 offDecay 折算）
    yield;
    let pc = 0, pt = 0;
    for (let c = 0; c < nC; c++) { pt += city.pop[c]; if (cellWalk[c] <= (cellMax[c] || maxM)) pc += city.pop[c] * (cellOffRoad[c] ? offDecay : 1); }
    return { cellWalk: cellWalk, cellStation: cellStation, cellMax: cellMax, cellOffRoad: cellOffRoad, zl: zl, zCov: zCov, zWalk: zWalk, trees: trees, accessible: accessible, catchPop: catchPop, transfers: transfers, coverage: pt > 0 ? pc / pt : 0, zFeedS: zFeedS, zFeedD: zFeedD, zFeedLongS: zFeedLongS, zFeedLongD: zFeedLongD, NZ: NZ, facKey: fn ? fn.key : '', bgLinks: bgLinks };  };

  Model.prototype.buildMetro = function (C, acc0) {
    const N = C.stations.length, R = C.routes.length, mc = CFG.metro;
    const acc = acc0 || this.computeAccess(C);
    const platBase = new Int32Array(R);
    let nNodes = N;
    for (let r = 0; r < R; r++) { platBase[r] = nNodes; nNodes += C.routes[r].stIdx.length; }
    // 换乘站分开车站入口、出口和各交路的候车点，进出站不经过站内换乘通道。
    const transfers = C.stationLines.map(function (lines) { return lines.size > 1 ? [] : null; });
    const exits = Int32Array.from(transfers, function (list, s) { return list ? nNodes++ : s; });
    // bus 与 tram 平行：各自标记 ride 边，skim 分别累计电车/公交里程，拆段计费按三制式各算一段
    const E = { from: [], to: [], type: [], route: [], leg: [], dir: [], st: [], km: [], t0: [], wm: [], tram: [], bus: [], congSens: [], dwellMin: [] };
    const push = function (f, t, ty, r, leg, dir, st, km, t0, wm, tram, bus, csens, dwMin) {
      E.from.push(f); E.to.push(t); E.type.push(ty); E.route.push(r); E.leg.push(leg); E.dir.push(dir); E.st.push(st); E.km.push(km); E.t0.push(t0); E.wm.push(wm); E.tram.push(tram ? 1 : 0); E.bus.push(bus ? 1 : 0); E.congSens.push(csens || 0); E.dwellMin.push(dwMin || 0); return E.from.length - 1;
    };
    // 为地面敏感边建立与附近城市道路弧段的映射，使早晚高峰局部堵车直接拖慢地面混行公交/电车
    const road = this.road, Geo = CM.Geo, city = this.city;
    let laneBk = null;
    if (road && road.links && road.links.length && Geo && city) {
      if (!this._laneBk || this._laneBkVer !== this.roadVer || this._laneBkRef !== road) {
        this._laneBk = Geo.buckets(road.links, 8, city.W, city.H);
        this._laneBkVer = this.roadVer; this._laneBkRef = road;
        this._segRoadLinks = new Map();
      }
      if (!this._segRoadLinks) this._segRoadLinks = new Map();
      laneBk = this._laneBk;
    }
    const eRoadArcs = new Map();
    const matchStep = 180 / CFG.CELL_M, matchRad = CFG.CELL_M * 1.05 / CFG.CELL_M;
    const segLinksOf = function (cs) {
      if (!laneBk || !cs || !cs.seg || cs.seg.type !== 'surface' || !cs.g || !cs.g.pts || cs.g.pts.length < 2) return null;
      const cacheKey = cs.seg.id + '|' + Math.round(cs.g.lenM || 0) + '|' + cs.g.pts.length;
      if (this._segRoadLinks && this._segRoadLinks.has(cacheKey)) return this._segRoadLinks.get(cacheKey);
      const pts = cs.g.pts, seenLk = new Set(), links = [], seenQuery = new Set();
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], L = U.dist(a[0], a[1], b[0], b[1]);
        const nStep = Math.min(5, Math.max(1, Math.ceil(L / matchStep)));
        for (let k = 0; k < nStep; k++) {
          const t = (k + 0.5) / nStep, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
          seenQuery.clear();
          const ids = Geo.query(laneBk, x - matchRad, y - matchRad, x + matchRad, y + matchRad, seenQuery);
          let best = matchRad, bi = -1;
          for (const li of ids) {
            const Lk = road.links[li];
            if (!Lk || !Lk.pts || Lk.cls < 2) continue;
            const d = U.distToPoly(x, y, Lk.pts);
            if (d < best) { best = d; bi = li; }
          }
          if (bi >= 0 && !seenLk.has(bi)) { seenLk.add(bi); links.push(bi); }
        }
      }
      const res = links.length ? Int32Array.from(links) : null;
      if (this._segRoadLinks) {
        if (this._segRoadLinks.size > 4096) this._segRoadLinks.clear();
        this._segRoadLinks.set(cacheKey, res);
      }
      return res;
    }.bind(this);
    const findLegArcsPair = function (segRefs) {
      if (!laneBk || !C.segs || !segRefs) return null;
      const list = Array.isArray(segRefs) ? segRefs : [segRefs];
      const out0 = [], out1 = [], seen = new Set();
      for (const ref of list) {
        const cs = ref && C.segs.get(ref.id);
        const lks = segLinksOf(cs);
        if (!lks) continue;
        for (let i = 0; i < lks.length; i++) {
          const bi = lks[i];
          if (!seen.has(bi)) { seen.add(bi); out0.push(2 * bi); out1.push(2 * bi + 1); }
        }
      }
      return out0.length ? [Int32Array.from(out0), Int32Array.from(out1)] : null;
    };
    const rideEdge = [], boardEdge = [];
    for (let r = 0; r < R; r++) {
      const rt = C.routes[r], n = rt.stIdx.length;
      const be = new Int32Array(n);
      for (let k = 0; k < n; k++) {
        const s = rt.stIdx[k], plat = platBase[r] + k, list = transfers[s];
        const lv = rt.lvPen && rt.lvPen[k] ? mc.levelXferMin : 0;
        const queue = list ? nNodes++ : s;
        if (list) {
          list.push({ route: r, line: rt.lineId, plat: plat, queue: queue });
          push(s, queue, 4, r, k, 0, s, 0, lv, 0);
        }
        be[k] = push(queue, plat, 0, r, k, 0, s, 0, list ? 0 : lv, 0);
        push(plat, exits[s], 1, r, k, 0, s, 0, lv, 0);
      }
      const nLegs = rt.legSec.length;
      const re = new Int32Array(nLegs * 2);
      const dwSec = rt.tram ? CFG.tram.dwell : (rt.bus ? CFG.bus.dwell : mc.dwell);
      const dwMin = dwSec / 60;
      for (let k = 0; k < nLegs; k++) {
        const a = platBase[r] + k, b = platBase[r] + ((k + 1) % n);
        const t0 = rt.legSec[k] / 60 + dwMin, km = rt.legLenM[k] / 1000;
        const sens = rt.legCongSens ? (rt.legCongSens[k] || 0) : 0;
        const e0 = push(a, b, 2, r, k, 0, -1, km, t0, 0, rt.tram, rt.bus, sens, dwMin);
        const e1 = push(b, a, 2, r, k, 1, -1, km, t0, 0, rt.tram, rt.bus, sens, dwMin);
        re[2 * k] = e0; re[2 * k + 1] = e1;
        if (sens > 0 && rt.legSegs) {
          const pair = findLegArcsPair(rt.legSegs[k]);
          if (pair) { eRoadArcs.set(e0, pair[0]); eRoadArcs.set(e1, pair[1]); }
        }
      }
      rideEdge.push(re); boardEdge.push(be);
    }
    transfers.forEach(function (list, s) {
      if (!list) return;
      for (const a of list) for (const b of list) {
        if (a.route === b.route) continue;
        const kind = a.line === b.line ? null : CM.Metro.xferKind(C, s, a.line, b.line);
        let walk = !kind ? 0 : kind.kind === 'level' ? 2 * mc.levelXferMin : 2 * kind.off;
        // 多公司运营（v3.90）：跨公司换乘按「公司对协议矩阵」逐对取时间代价，
        // 与同站台/跨节点惩罚叠加。四档：直通 0 / 一票 2.5 / 出站 8 / 不互通 18 分钟。
        // 同公司、单公司为 0；未逐对设定的公司对回退全局 xfer 档（兼容旧档）。
        if (CM.Companies && C.net && C.net.companies && C.net.companies.length > 1) {
          const A = C.net.lines[a.line], B = C.net.lines[b.line];
          if (A && B && A.coId != null && B.coId != null && A.coId !== B.coId) {
            walk += CM.Companies.agreementMin({ coRule: C.net.coRule, companies: C.net.companies }, A.coId, B.coId);
          }
        }
        push(a.plat, b.queue, 4, b.route, -1, 0, s, 0, walk, 0);
      }
    });
    const walkEnds = new Set();
    // 付费区换乘通道（v3.94）：两站之间修了通道就走通道（不出闸机），时间按通道规格算；
    // 通道还能把本来超出步行换乘距离（500 m）的两站连起来，最远 800 m。
    const linkMap = new Map(), linkSeen = new Set();
    if (C.net && C.net.links) for (const id in C.net.links) {
      const l = C.net.links[id]; if (!l || !C.net.stations[l.a] || !C.net.stations[l.b]) continue;
      linkMap.set(CM.Metro.linkKey(l.a, l.b), l);
    }
    const linkTime = function (l) { return CM.Metro.transferSpec(C.net, l); };
    for (const tr of acc.transfers) {
      const lk = linkMap.get(CM.Metro.linkKey(tr.a, tr.b));
      let time = tr.m / CFG.walk.mPerMin, metres = tr.m;
      if (lk) { const sp = linkTime(lk); time = sp.time; metres = sp.metres; linkSeen.add(CM.Metro.linkKey(tr.a, tr.b)); }
      // 修了通道就是站内换乘（类型 6）：不再收「出站—再进站」的惩罚
      const ty = lk ? 6 : 3;
      push(tr.a, tr.b, ty, -1, -1, 0, tr.b, 0, time, metres);
      if (exits[tr.a] !== tr.a) push(exits[tr.a], tr.b, ty, -1, -1, 0, tr.b, 0, time, metres);
      if (exits[tr.b] !== tr.b) walkEnds.add(tr.b);
    }
    // 只在通道里成立的两站（彼此超出站外步行换乘距离）：直接补一条双向换乘边
    if (linkMap.size) {
      const sIx = new Map();
      for (let i = 0; i < C.stations.length; i++) sIx.set(C.stations[i].id, i);
      for (const [key, lk] of linkMap) {
        if (linkSeen.has(key)) continue;
        const ia = sIx.get(lk.a), ib = sIx.get(lk.b);
        if (ia == null || ib == null || ia === ib) continue;
        const sp = linkTime(lk), time = sp.time, metres = sp.metres;
        for (const [x, y] of [[ia, ib], [ib, ia]]) {
          if (C.serviced && (!C.serviced[x] || !C.serviced[y])) continue;
          push(x, y, 6, -1, -1, 0, y, 0, time, metres);
          if (exits[x] !== x) push(exits[x], y, 6, -1, -1, 0, y, 0, time, metres);
          if (exits[y] !== y) walkEnds.add(y);
        }
      }
    }
    for (const s of walkEnds) push(s, exits[s], 5, -1, -1, 0, s, 0, 0, 0);
    const nE = E.from.length;
    // 各公司分开计价（v3.89）：每条乘车边属于哪家公司，用紧凑索引（0..coN-1），
    // 好在最短路上按公司累计里程。只有一家公司时 coN=1，下面的逻辑全部跳过，行为与旧版完全一致。
    const coOf = [], coIdx = new Map();
    for (let r = 0; r < R; r++) {
      const L = C.net && C.net.lines ? C.net.lines[C.routes[r].lineId] : null;
      const id = L && L.coId != null ? L.coId : 0;
      if (!coIdx.has(id)) { coIdx.set(id, coOf.length); coOf.push(id); }
    }
    if (!coOf.length) { coIdx.set(0, 0); coOf.push(0); }
    const eCo = new Uint8Array(nE);
    for (let e = 0; e < nE; e++) {
      const r = E.route[e];
      if (r < 0) continue;
      const L = C.net && C.net.lines ? C.net.lines[C.routes[r].lineId] : null;
      eCo[e] = coIdx.get(L && L.coId != null ? L.coId : 0) || 0;
    }
    const net = {
      C: C, N: N, R: R, nNodes: nNodes, nE: nE, platBase: platBase, exits: exits, acc: acc, rideEdge: rideEdge, boardEdge: boardEdge,
      eFrom: Int32Array.from(E.from), eTo: Int32Array.from(E.to), eType: Uint8Array.from(E.type), eRoute: Int32Array.from(E.route),
      eLeg: Int32Array.from(E.leg), eDir: Uint8Array.from(E.dir), eSt: Int32Array.from(E.st), eKm: Float32Array.from(E.km), eT0: Float32Array.from(E.t0), eWm: Float32Array.from(E.wm), eTram: Uint8Array.from(E.tram), eBus: Uint8Array.from(E.bus),
      eCo: eCo, coN: coOf.length, coOf: coOf,
      eCongSens: Float32Array.from(E.congSens), eDwellMin: Float32Array.from(E.dwellMin), eRoadArcs: eRoadArcs,
      routeKey: C.routes.map(function (r) { return r.lineId + ':' + (r.svc || '') + ':' + r.stIds.join(','); }), isSvc: Uint8Array.from(C.routes, function (r) { return r.svc ? 1 : 0; }),
      boardShare: null,
    };
    // 同一线路的交路在同一站有相同的前一站或后一站时，这一段上乘客先来先上：候车按合计频率（区间车在客流大的一段加密）
    if (C.routes.some(function (r) { return r.svc; })) {
      const share = new Map();
      for (let r = 0; r < R; r++) {
        const rt = C.routes[r], n = rt.stIds.length;
        for (let k = 0; k < n; k++) {
          const next = k + 1 < n ? rt.stIds[k + 1] : (rt.loop ? rt.stIds[0] : null), prev = k > 0 ? rt.stIds[k - 1] : (rt.loop ? rt.stIds[n - 1] : null), list = [];
          for (let o = 0; o < R; o++) {
            const ro = C.routes[o]; if (o === r || ro.lineId !== rt.lineId) continue;
            const j = ro.stIds.indexOf(rt.stIds[k]); if (j < 0) continue;
            const m = ro.stIds.length, onext = j + 1 < m ? ro.stIds[j + 1] : (ro.loop ? ro.stIds[0] : null), oprev = j > 0 ? ro.stIds[j - 1] : (ro.loop ? ro.stIds[m - 1] : null);
            if ((next && next === onext) || (prev && prev === oprev)) list.push(o);
          }
          if (list.length) share.set(boardEdge[r][k], list);
        }
      }
      net.boardShare = share;
    }
    // 共用区间（v3.0 玩家反馈：大小交路、支线的满载率不一致）：同一线路、同一方向、前后两站相同的区间，各交路（含支线在主干上的部分）
    // 合成一个区间。装载后合计客流按各交路的运力分摊，同一区间的满载率一致；智能调度按合计断面配车，差额加给小交路（见 shareSections）
    {
      const byKey = new Map();
      for (let r = 0; r < R; r++) {
        const rt = C.routes[r], n = rt.stIdx.length, re = rideEdge[r];
        for (let k = 0; k < rt.legSec.length; k++) for (let d = 0; d < 2; d++) {
          const a = rt.stIdx[k], b = rt.stIdx[(k + 1) % n], key = rt.lineId + '|' + (d ? b + '>' + a : a + '>' + b);
          let L = byKey.get(key); if (!L) byKey.set(key, L = []);
          L.push({ r: r, e: re[2 * k + d], d: d });
        }
      }
      const sec = []; byKey.forEach(function (L) { if (L.length > 1 && new Set(L.map(function (x) { return x.r; })).size > 1) sec.push(L); });
      net.sharedSec = sec.length ? sec : null;
      if (net.sharedSec) { const own = new Uint8Array(nE); for (const L of sec) for (const x of L) own[x.e] = 1; net.sharedEdge = own; }
    }
    const deg = new Int32Array(nNodes + 1), inDeg = new Int32Array(nNodes + 1);
    for (let e = 0; e < nE; e++) { deg[net.eFrom[e]]++; inDeg[net.eTo[e]]++; }
    const os = new Int32Array(nNodes + 1), is = new Int32Array(nNodes + 1);
    for (let n = 0; n < nNodes; n++) { os[n + 1] = os[n] + deg[n]; is[n + 1] = is[n] + inDeg[n]; }
    const oe = new Int32Array(nE), ie = new Int32Array(nE), f = new Int32Array(nNodes), fi = new Int32Array(nNodes);
    for (let e = 0; e < nE; e++) { const a = net.eFrom[e], b = net.eTo[e]; oe[os[a] + f[a]++] = e; ie[is[b] + fi[b]++] = e; }
    net.outStart = os; net.outEdge = oe; net.inStart = is; net.inEdge = ie;
    return net;
  };

  // 共用区间（v3.0）：① 同一区间各交路的合计客流按运力（频率 × 载客量）分摊，满载率一致；
  // ② 智能调度的所需频率：先按各交路独有的区间配车，共用区间按合计断面补足差额，差额加给其中最短的交路（小交路；等长的支线平分）。返回各路线的所需频率（环线不参与，为 null）
  // 共用轨道合计频率封顶（v3.95）：net.sharedSec 里每段轨道列出共用它的交路与方向，
  // 合计超过 CFG.metro.fMax（最小间隔 2 分钟）就按比例压缩，并把环路两侧同步。
  Model.prototype.capSharedFreq = function (net, P) {
    const sec = net.sharedSec; if (!sec) return;
    const mc = CFG.metro, C = net.C;
    for (const L of sec) {
      const seen = [], idx = [];
      let sum = 0;
      for (const x of L) {
        const i = 2 * x.r + (C.routes[x.r].loop ? x.d : 0);
        if (idx.indexOf(i) >= 0) continue;
        idx.push(i); seen.push(x);
        sum += Math.max(0, P.freqDir[i] || 0);
      }
      if (sum <= mc.fMax + 1e-6) continue;
      const k = mc.fMax / sum;
      for (let t = 0; t < idx.length; t++) {
        const i = idx[t];
        P.freqDir[i] *= k;
        const rt = C.routes[seen[t].r];
        if (!rt.loop) P.freqDir[i ^ 1] = P.freqDir[i];
        const nd = rt.loop ? 2 : 1;
        P.freq[seen[t].r] = nd === 2 ? (P.freqDir[2 * seen[t].r] + P.freqDir[2 * seen[t].r + 1]) / 2 : P.freqDir[2 * seen[t].r];
      }
    }
  };
  Model.prototype.shareSections = function (net, P, plan, p) {
    const C = net.C, mc = CFG.metro, R = net.R, sec = net.sharedSec, tLF = mc.targetLF;
    const capOf = function (r) { const fp = plan && plan[r]; return fp ? fp.cap : C.routes[r].cap; };
    const fOf = function (x) { return Math.max(0, P.freqDir[2 * x.r + (C.routes[x.r].loop ? x.d : 0)] || 0); };   // 没有开车的交路不分客流
    for (const L of sec) {
      let tot = 0, w = 0; for (const x of L) { tot += P.load[x.e]; w += fOf(x) * capOf(x.r); }
      if (w > 0) for (const x of L) P.load[x.e] = tot * fOf(x) * capOf(x.r) / w;
    }
    const need = new Array(R).fill(null), inv = new Uint8Array(R);
    for (const L of sec) for (const x of L) inv[x.r] = 1;
    for (let r = 0; r < R; r++) {
      if (!inv[r] || C.routes[r].loop) continue;
      const re = net.rideEdge[r], cap = capOf(r); let mx = 0;
      for (let q = 0; q < re.length; q++) { const e = re[q]; if (!net.sharedEdge[e] && P.load[e] > mx) mx = P.load[e]; }
      need[r] = Math.max(mx / (cap * tLF), Model.serviceFloor(C.routes[r], p));
    }
    const req = sec.map(function (L) { let t = 0; for (const x of L) t += P.load[x.e]; return t / tLF; });
    const ord = sec.map(function (_, i) { return i; }).sort(function (a, b) { return req[b] - req[a]; });
    for (const i of ord) {
      const rs = []; let have = 0;
      for (const x of sec[i]) if (need[x.r] != null && rs.indexOf(x.r) < 0) { rs.push(x.r); have += need[x.r] * capOf(x.r); }
      const def = req[i] - have; if (!rs.length || def <= 0) continue;
      let minL = Infinity; for (const r of rs) minL = Math.min(minL, C.routes[r].lenM);
      const pick = rs.filter(function (r) { return C.routes[r].lenM <= minL * 1.02; });
      for (const r of pick) need[r] += def / pick.length / capOf(r);
    }
    return need;
  };
  // ---------------- 运算上下文 ----------------
  Model.prototype.newCtx = function (nPer, dt) {
    const ctx = { per: [], nPer: nPer, dt: dt || 'wd' };
    for (let p = 0; p < nPer; p++) { const P = this.makePer(this.net); P.dt = ctx.dt; ctx.per.push(P); }
    return ctx;
  };
  // 分目的、设施与小区吸引的统计数组（设施数量变化时重新分配）
  Model.prototype.allocStatArrays = function (P) {
    const Z = this.Z, F = this.fn ? this.fn.F : 0;
    if (!P.zDest || P.zDest.length !== NPK * Z) { P.zDest = new Float32Array(NPK * Z); P.zDestM = new Float32Array(NPK * Z); }
    if (!P.zCW || P.zCW.length !== Z) { P.zCW = new Float32Array(Z); P.zCT = new Float32Array(Z); }
    if (!P.fIn || P.fIn.length !== F) { P.fIn = new Float32Array(F); P.fInM = new Float32Array(F); P.fOut = new Float32Array(F); P.fOutM = new Float32Array(F); P.fP = new Float32Array(NPK * F); P.fPM = new Float32Array(NPK * F); }
    // 背景交通线路（v2.9）：各小区出发的铁路 / 渡轮出行与站到站需求（没有线路数据的地图不分配）
    const nb = CM.BgNet ? CM.BgNet.size() : 0;
    if (nb) { if (!P.zBgR || P.zBgR.length !== Z) { P.zBgR = new Float32Array(Z); P.zBgF = new Float32Array(Z); } if (!P.bgDS || P.bgDS.length !== nb * nb) P.bgDS = new Float32Array(nb * nb); }
    else { P.zBgR = P.zBgF = P.bgDS = null; }
  };
  Model.prototype.makePer = function (net) {
    const Z = this.Z, nA = this.road.nA, lay = this.od && this.od.skim;
    const P = {
      arcVol: new Float32Array(nA), arcTime: Float32Array.from(this.road.arcT0),
      skimT: new Float32Array(lay ? lay.n : 0), skimK: new Float32Array(lay ? lay.n : 0), skimLay: lay || null,
      desTot: new Float32Array(this.B * this.B), desMetro: new Float32Array(this.B * this.B),
      zTrips: new Float32Array(Z), zMetro: new Float32Array(Z), zAccess: new Float32Array(Z),
      stats: null, iters: 0,
    };
    this.allocStatArrays(P);
    this.initMetroPer(P, net, -1);
    return P;
  };
  Model.prototype.initMetroPer = function (P, net, p, old, oldNet) {
    const N = net ? net.N : 0, R = net ? net.R : 0, nE = net ? net.nE : 0;
    // freqDir：两个方向各自的发车频率（v2.5 车队，环线两个方向可以不同；其余线路两个方向相同）；needDir：不受车数限制时按客流与最低服务水平所需的频率
    P.freq = new Float32Array(R); P.freqDir = new Float32Array(2 * R); P.needDir = new Float32Array(2 * R); P.crowd = new Float32Array(nE).fill(1); P.load = new Float32Array(nE);
    P.stDelay = new Float32Array(N); P.stIn = new Float32Array(N); P.stOut = new Float32Array(N); P.stXfer = new Float32Array(N); P.stBoard = new Float32Array(N);
    for (let r = 0; r < R; r++) { P.freq[r] = net.isSvc[r] ? 0 : (Model.railFrequency(net.C.routes[r], p < 0 ? 1 : p) ?? Model.serviceFloor(net.C.routes[r], p < 0 ? 1 : p)); P.freqDir[2 * r] = P.freqDir[2 * r + 1] = P.needDir[2 * r] = P.needDir[2 * r + 1] = P.freq[r]; }   // 加开的交路从停运开始，有配属列车时在求解中升到实际频率
    if (old && oldNet && net) {
      const keyIdx = new Map(); oldNet.routeKey.forEach(function (k, i) { keyIdx.set(k, i); });
      for (let r = 0; r < R; r++) {
        const o = keyIdx.get(net.routeKey[r]);
        if (o === undefined) continue;
        P.freq[r] = old.freq[o];
        for (let d = 0; d < 2; d++) { P.freqDir[2 * r + d] = old.freqDir ? old.freqDir[2 * o + d] : old.freq[o]; P.needDir[2 * r + d] = old.needDir ? old.needDir[2 * o + d] : old.freq[o]; }
        const re = net.rideEdge[r], ore = oldNet.rideEdge[o];
        for (let q = 0; q < re.length && q < ore.length; q++) { P.load[re[q]] = old.load[ore[q]]; P.crowd[re[q]] = old.crowd[ore[q]]; }
        const be = net.boardEdge[r], obe = oldNet.boardEdge[o];
        for (let q = 0; q < be.length && q < obe.length; q++) P.load[be[q]] = old.load[obe[q]];
      }
      const sIdx = new Map(); oldNet.C.stations.forEach(function (s, i) { sIdx.set(s.id, i); });
      net.C.stations.forEach(function (s, i) {
        const o = sIdx.get(s.id); if (o === undefined) return;
        P.stIn[i] = old.stIn[o]; P.stOut[i] = old.stOut[o]; P.stXfer[i] = old.stXfer[o]; P.stBoard[i] = old.stBoard[o]; P.stDelay[i] = old.stDelay[o];
      });
    }
  };
  // 设置正式运营网络：车站位置/服务/接驳半径未变化时复用既有步行接驳表 acc，显著降低调线改速落地延迟
  Model.prototype.setNetworkGen = function* (C, keepState, acc0) {
    this.wake(keepState ? 1 : 4);
    const oldNet = this.net;
    const accKey = [
      this.roadVer || 0, this.year || 0, this.fn ? this.fn.key : '', this.demolishVer || 0,
      CFG.walk.maxAccessM, CFG.walk.transferMaxM, CFG.CELL_M, C.stations.length,
      C.stations.map(function (s, i) {
        return s.id + '@' + s.x + ',' + s.y + ':' + (C.serviced && C.serviced[i] ? 1 : 0) + ':' + (C.accM ? (C.accM[i] || 0) : 0);
      }).join(';')
    ].join('|');
    if (!acc0 && oldNet && oldNet.acc && oldNet._accKey === accKey) acc0 = oldNet.acc;
    yield;
    const net = this.buildMetro(C, acc0);
    net._accKey = accKey;
    yield;
    if(!oldNet||oldNet.N!==net.N||oldNet.R!==net.R||oldNet.nE!==net.nE)this.results=null;
    if (oldNet && (oldNet.N !== net.N || oldNet.nE !== net.nE || oldNet.nNodes !== net.nNodes)) { this.liveBuf = {}; this.predBuf = {}; this.pipeBufs = null; this.predBufs = null; }
    for (const dt of DT) for (let p = 0; p < this.ctxs[dt].per.length; p++) {
      const P = this.ctxs[dt].per[p], old = { freq: P.freq, freqDir: P.freqDir, needDir: P.needDir, load: P.load, crowd: P.crowd, stIn: P.stIn, stOut: P.stOut, stXfer: P.stXfer, stBoard: P.stBoard, stDelay: P.stDelay };
      this.initMetroPer(P, net, p, old, oldNet);
    }
    this.net = net;
    this.busLaneDirty = true;   // 线路变了，公交占路折减要按新线网重算
    if (this.habitAge) this.setHabit(this.habitAge);
    this.live=this.resultsFor(this.dayType);
    this.gen = null;
    if (!keepState || !this.stDaily || this.stDaily.inn.length !== net.N) this.dailyStale = true;
    this.version++;
  };
  Model.prototype.setNetwork = function (C, keepState, acc0) {
    this.wake(keepState ? 1 : 4);
    const oldNet = this.net;
    const accKey = [
      this.roadVer || 0, this.year || 0, this.fn ? this.fn.key : '', this.demolishVer || 0,
      CFG.walk.maxAccessM, CFG.walk.transferMaxM, CFG.CELL_M, C.stations.length,
      C.stations.map(function (s, i) {
        return s.id + '@' + s.x + ',' + s.y + ':' + (C.serviced && C.serviced[i] ? 1 : 0) + ':' + (C.accM ? (C.accM[i] || 0) : 0);
      }).join(';')
    ].join('|');
    if (!acc0 && oldNet && oldNet.acc && oldNet._accKey === accKey) acc0 = oldNet.acc;
    const net = this.buildMetro(C, acc0);
    net._accKey = accKey;
    if(!oldNet||oldNet.N!==net.N||oldNet.R!==net.R||oldNet.nE!==net.nE)this.results=null;
    if (oldNet && (oldNet.N !== net.N || oldNet.nE !== net.nE || oldNet.nNodes !== net.nNodes)) { this.liveBuf = {}; this.predBuf = {}; this.pipeBufs = null; this.predBufs = null; }
    for (const dt of DT) for (let p = 0; p < this.ctxs[dt].per.length; p++) {
      const P = this.ctxs[dt].per[p], old = { freq: P.freq, freqDir: P.freqDir, needDir: P.needDir, load: P.load, crowd: P.crowd, stIn: P.stIn, stOut: P.stOut, stXfer: P.stXfer, stBoard: P.stBoard, stDelay: P.stDelay };
      this.initMetroPer(P, net, p, old, oldNet);
    }
    this.net = net;
    this.busLaneDirty = true;   // 线路变了，公交占路折减要按新线网重算
    if (this.habitAge) this.setHabit(this.habitAge);
    this.live=this.resultsFor(this.dayType);
    this.gen = null;
    // 车站日客流（stDaily）按旧网络统计，到下一次 computeDaily 前与新网络的车站编号不对应
    if (!keepState || !this.stDaily || this.stDaily.inn.length !== net.N) this.dailyStale = true;
    this.version++;
  };

  // 地铁出行习惯（v2.3）：每个小区取步行可达车站里开通最久的一座，按开通年数算成熟度（约 years 年达到满值，先快后慢），
  // 乘以小区的步行覆盖比例。ageOf(C, s) 返回编译线网 C 中车站 s 已开通的年数（游戏按开通月份与当前日期计算）。
  // 网络重建（建设、每月的城市刷新、读档）时更新；数值没有变化时不改版本，不触发重新求解
  Model.prototype.setHabit = function (ageOf) {
    const Z = this.Z, net = this.net, acc = net && net.acc, H = CFG.habit, out = new Float32Array(Z);
    if (acc && H && acc.zl && acc.zCov) for (let z = 0; z < Z; z++) {
      const L = acc.zl[z], cov = acc.zCov[z] || 0;
      if (!L || !L.length || cov <= 0) continue;
      let age = 0; for (const a of L) { const v = ageOf(net.C, a.s); if (v > age) age = v; }
      const x = U.clamp(age / H.years, 0, 1); out[z] = Math.min(1, cov) * (1 - (1 - x) * (1 - x));
    }
    let same = !!this.habit && this.habit.length === Z;
    for (let z = 0; same && z < Z; z++) if (Math.abs(this.habit[z] - out[z]) > 1e-4) same = false;
    if (!same) { this.habit = out; this.habitVer = (this.habitVer || 0) + 1; }
    return this.habit;
  };
  // 全城平均成熟度（按小区人口加权；图层与说明用）
  Model.prototype.habitMean = function () {
    const H = this.habit; if (!H) return 0; let s = 0, w = 0;
    for (let z = 0; z < this.Z; z++) { const p = this.zPop[z] || 0; s += H[z] * p; w += p; }
    return w > 0 ? s / w : 0;
  };

  // ---------------- 单时段迭代 ----------------
  Model.prototype.metroSkim = function* (net, P, p, prm, store) {
    const N = net.N, nn = net.nNodes, nE = net.nE;
    let key=skimKeys.get(net);if(key===undefined){key=++skimSerial;skimKeys.set(net,key);}
    let work = store.work;
    if (!work || work.cost.length !== nE || work.dist.length !== nn || work.open.length !== N) { store.valid=false; work = store.work = { cost: new Float32Array(nE), tAct: new Float32Array(nE), dist: new Float64Array(nn), dtm: new Float32Array(nn), dkm: new Float32Array(nn), dtr: new Float32Array(nn), dbr: new Float32Array(nn), predU: null, predE: null, dcoId: null, dcoKm: null, open: new Uint8Array(N) }; }
    // 多公司：紧凑 4 槽公司表用的拓扑序合并缓冲（coN <= 1 时为空）
    if ((net.coN | 0) > 1) {
      if (!work.predU || work.predU.length !== nn) {
        work.predU = new Int32Array(nn); work.predE = new Int32Array(nn);
        work.dcoId = new Uint8Array(nn * 4); work.dcoKm = new Float32Array(nn * 4);
      }
    } else { work.predU = work.predE = work.dcoId = work.dcoKm = null; }
    const cost = work.cost, tAct = work.tAct, open = work.open;
    // 本时段没有列车的路线不能乘坐（代价 INF，最短路走不通，不是长时间候车）：按各方向的频率判断。环线只停一个方向时，停的方向不能乘车，另一个方向照常；
    // 没有任何路线开行的车站这一时段关站，不能进出，也不能借站外换乘穿过
    open.fill(0);
    for (let r = 0; r < net.R; r++) if (Model.boardFreq(P, net, r) > 0) for (const s of net.C.routes[r].stIdx) open[s] = 1;
    // 快车追不上：站站停列车占着区间时，快车在某段省下的时间超过可用间隔就只能干等（v3.95，越行线可解除）
    const follow = net.C.routes.some(function (rt) { return rt.skipped; })
      ? net.C.routes.map(function (rt) { return CM.Metro.following(net.C, rt, P.freq[rt.baseId] || 0); }) : null;
    let same=store.valid&&store.skimKey===key&&store.transferPen===prm.xpen;store.valid=false;
    const cityCong = (P.stats && P.stats.congDen > 0) ? U.clamp(P.stats.congNum / P.stats.congDen, 1, 3.5) : 1;
    const arcT0 = this.road && this.road.arcT0;
    const hasArcT = !!(P.arcTime && arcT0 && P.arcTime.length === arcT0.length);
    for (let e = 0; e < nE; e++) {
      const before=cost[e],beforeT=tAct[e];cost[e]=0;tAct[e]=0;
      const ty = net.eType[e], r = net.eRoute[e];
      if (ty === 0) {
        let fr = Model.boardFreq(P, net, r);
        if (fr > 0) {
          const shareL = net.boardShare ? net.boardShare.get(e) : null;
          if (shareL) for (const o of shareL) fr += Model.boardFreq(P, net, o);
          const f = Math.max(0.5, fr);
          const w = 60 / (2 * f);
          cost[e] = prm.waitW * w + prm.xpen + P.stDelay[net.eSt[e]];
          tAct[e] = w + P.stDelay[net.eSt[e]] * 0.5;
          if (net.eT0[e] > 0) { cost[e] += prm.walkW * net.eT0[e]; tAct[e] += net.eT0[e]; }   // 天地换乘的垂直通道
          const rt0 = net.C && net.C.routes && net.C.routes[r];
          if (rt0 && rt0.fareAdd > 0 && prm.vot > 0) cost[e] += (rt0.fareAdd / prm.vot) * 60;
          const sp = CM.StationPolicy, secPol = sp && sp.security ? sp.security(this.city && this.city.stationPolicy) : null;
          if (secPol && net.eFrom[e] < N && net.eLeg[e] >= 0 && sp.applies && sp.applies(secPol, net.C, net.eFrom[e], this.city)) {
            const extra = secPol.sec / 60 + (P.securityQueue ? (P.securityQueue[net.eFrom[e]] || 0) : 0);
            cost[e] += prm.waitW * extra; tAct[e] += extra;
          }
        } else cost[e] = INF;
      } else if (ty === 1) {
        if (!(Model.boardFreq(P, net, r) > 0)) cost[e] = INF;
        else if (net.eT0[e] > 0) { cost[e] = prm.walkW * net.eT0[e]; tAct[e] = net.eT0[e]; }
      } else if (ty === 2) {
        const fd = follow && follow[r], dl = fd ? (fd[net.eLeg[e]] || 0) / 60 : 0;
        if (Model.dirFreq(P, net, r, net.eDir[e]) > 0) {
          let runT = net.eT0[e];
          const sens = net.eCongSens ? net.eCongSens[e] : 0;
          if (sens > 0) {
            let rc = cityCong;
            const arcs = net.eRoadArcs && net.eRoadArcs.get(e);
            if (arcs && arcs.length && hasArcT) {
              let s = 0, cnt = 0;
              for (let i = 0; i < arcs.length; i++) {
                const a = arcs[i], t0a = arcT0[a];
                if (t0a > 0) { s += U.clamp(P.arcTime[a] / t0a, 1, 3.5); cnt++; }
              }
              if (cnt > 0) rc = s / cnt;
            }
            const dw = net.eDwellMin ? net.eDwellMin[e] : 0;
            const moveT = Math.max(0, net.eT0[e] - dw);
            runT = dw + moveT * (1 + Math.max(0, rc - 1) * sens);
          }
          cost[e] = (runT + dl) * P.crowd[e]; tAct[e] = runT + dl;
        }
        else cost[e] = INF;
      } else if (ty === 3) {
        const from = net.eFrom[e];
        if ((from >= N || open[from]) && open[net.eTo[e]]) { cost[e] = prm.walkW * net.eT0[e] + prm.opn + (prm.tpen - prm.xpen); tAct[e] = net.eT0[e]; }   // 站外换乘沿用原来的总惩罚
        else cost[e] = INF;
      } else if (ty === 4) {
        if (Model.boardFreq(P, net, r) > 0) { cost[e] = prm.walkW * net.eT0[e]; tAct[e] = net.eT0[e]; }
        else cost[e] = INF;
      } else if (ty === 6) {
        // 付费区换乘通道（v3.94）：站内通行，只算通道步行，不收出站—再进站的惩罚
        const from = net.eFrom[e];
        if ((from >= N || open[from]) && open[net.eTo[e]]) { cost[e] = prm.walkW * net.eT0[e]; tAct[e] = net.eT0[e]; }
        else cost[e] = INF;
      }
      if(before!==cost[e]||beforeT!==tAct[e])same=false;
    }
    if(same){store.valid=true;return;}
    // 中途取消的生成器不能把只完成一部分的最短路当成有效缓存。
    store.valid=false;
    // 工作线程分段计算（大线网，v2.3）：费用数组各段各拷一份交给线程，结果按行拷回
    // 多公司分开计价要逐 OD 记录各公司里程，工作线程的存储不参与这套累加，多公司时改走主线程
    if (!this.syncSolve && N >= 48 && SkimPool.ready()) {
      const reuse = store.parts; store.parts = null;
      const req = SkimPool.submit(net, cost.slice(), tAct.slice(), prm.xpen, reuse);
      yield* waitForWorker(SkimPool, req, () => req.left);
      if (!req.failed) {
        for (const r of req.parts) {
          const a = r.store, s0 = r.s0;
          store.gt.set(a.gt, s0 * N); store.tm.set(a.tm, s0 * N); store.km.set(a.km, s0 * N); store.tr.set(a.tr, s0 * N); store.br.set(a.br, s0 * N);
          if (a.coId && store.coId) { store.coId.set(a.coId, s0 * N * 4); store.coKm.set(a.coKm, s0 * N * 4); a.coId = a.coKm = null; }
          a.gt = a.tm = a.km = a.tr = a.br = null;   // 已拷入整表，不再占内存
          if ((r.part & 3) === 3) yield;
        }
        store.parts = req.parts; store.dq = store.order = store.nOrd = null;
        store.skimKey=key;store.transferPen=prm.xpen;store.valid=true;
        return;
      }
    }
    // 没有工作线程（或线程出错）：在主线程计算，路径表放在这份存储里
    store.parts = null;
    if (!store.dq) { store.dq = new Uint16Array(N * nn); store.order = new Int32Array(N * nn); store.nOrd = new Int32Array(N); }
    const yieldMs = CM.__gentle ? 4 : 5;
    let sliceT = performance.now();
    for (let s = 0; s < N; s++) {
      metroTree(net, cost, tAct, s, work, store, this.heap, prm.xpen);
      if (s + 1 < N && performance.now() - sliceT >= yieldMs) { yield; sliceT = performance.now(); }
    }
    store.skimKey=key;store.transferPen=prm.xpen;store.valid=true;
  };

  // 把某时段的汽车行程表搬到需求表 od 的小区对排列上（v2.7.1）。原有的小区对保留原值；新出现的小区对按该出发小区已算出的
  // 小区对的平均车速（时间、里程与直线距离之比）估一个值，存成负数，下一次汽车分配算到后换成实算值（见 iterate 的 merge）。
  // 已算出的小区对少于 3 个时不估，与从未算到时一样留 0（方式选择按直线距离估）。同一排列直接返回，不复制
  Model.prototype.alignSkims = function (P, od) {
    const lay = od.skim;
    if (P.skimLay === lay && P.skimT && P.skimK && P.skimT.length === lay.n && P.skimK.length === lay.n) return lay;
    const T = new Float32Array(lay.n), K = new Float32Array(lay.n), old = P.skimLay, oT = P.skimT, oK = P.skimK;
    if (old && oT && oK && oT.length === old.n && oK.length === old.n && old.Z === lay.Z) {
      const Z = lay.Z, s0 = old.start, d0 = old.dest, s1 = lay.start, d1 = lay.dest, cx = this.zCx, cy = this.zCy, kmc = CFG.CELL_M / 1000;
      for (let a = 0; a < Z; a++) {
        const q0 = s1[a], q1 = s1[a + 1];
        if (q0 === q1) continue;
        let p = s0[a], sT = 0, sK = 0, sD = 0, nOk = 0, nNew = 0;
        const pe = s0[a + 1];
        for (let q = q0; q < q1; q++) {
          const b = d1[q];
          while (p < pe && d0[p] < b) p++;
          if (p < pe && d0[p] === b) {
            const t = oT[p], k = oK[p];
            T[q] = t; K[q] = k;
            if (t > 0 && b !== a) { sT += t; sK += k; sD += U.dist(cx[a], cy[a], cx[b], cy[b]) * kmc; nOk++; }
          } else if (b !== a) { T[q] = NaN; nNew++; }
        }
        if (!nNew) continue;
        const ok = nOk >= 3 && sD > 0, rT = ok ? sT / sD : 0, rK = ok ? sK / sD : 0;
        for (let q = q0; q < q1; q++) {
          if (T[q] === T[q]) continue;
          const b = d1[q], dd = U.dist(cx[a], cy[a], cx[b], cy[b]) * kmc;
          if (ok && dd > 0) { T[q] = -dd * rT; K[q] = -dd * rK; } else { T[q] = 0; K[q] = 0; }
        }
      }
    }
    P.skimT = T; P.skimK = K; P.skimLay = lay;
    return lay;
  };
  // 汽车行程时间（分钟）：小区 a → b，取某时段（默认工作日早高峰）的行程表；没有这个小区对或尚未算到时为 0
  Model.prototype.carSkim = function (a, b, P) {
    P = P || this.ctxs.wd.per[0];
    const L = P.skimLay, T = P.skimT;
    if (!L || !T || T.length !== L.n || a < 0 || a >= L.Z) return 0;
    let lo = L.start[a], hi = L.start[a + 1] - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, v = L.dest[m]; if (v < b) lo = m + 1; else if (v > b) hi = m - 1; else return Math.abs(T[m]); }
    return 0;
  };
  Model.prototype.allocSkimStore = function (net, buf) {
    const N = net.N, nn = net.nNodes, coN = net.coN | 0;
    const st = buf.skim;
    // 多公司分开计价（v3.89）：每个 OD 最多保留 4 家公司的扁平紧凑数组（coId/coKm），
    // 比 coN×N×N 省约 76% 内存并支持 OdPool 零拷贝 Transfer。
    const allocCo = function (s) {
      if (coN > 1) {
        const need4 = N * N * 4;
        if (!s.coId || s.coId.length !== need4) { s.coId = new Uint8Array(need4).fill(255); s.valid = false; }
        if (!s.coKm || s.coKm.length !== need4) { s.coKm = new Float32Array(need4); s.valid = false; }
      } else { s.coId = null; s.coKm = null; }
    };
    if (st && st.N === N && st.nn === nn) {
      if (st.gt.length !== N * N || !st.br) { st.gt = new Float32Array(N * N); st.tm = new Float32Array(N * N); st.km = new Float32Array(N * N); st.tr = new Float32Array(N * N); st.br = new Float32Array(N * N); st.valid = false; }   // 上次在方式选择线程手里被放弃
      allocCo(st);
      return st;
    }
    // tr：最短路里的有轨电车里程；br：公交里程（v-bus）。km - tr - br 是地铁里程，三者各用各自票制计费
    buf.skim = { N: N, nn: nn, gt: new Float32Array(N * N), tm: new Float32Array(N * N), km: new Float32Array(N * N), tr: new Float32Array(N * N), br: new Float32Array(N * N), coId: null, coKm: null, dq: null, order: null, nOrd: null, parts: null, D: new Float32Array(N * N) };
    allocCo(buf.skim);
    return buf.skim;
  };

  // 地面重轨轨道横穿道路带来的绕行延误与通行能力折减（#13，Starry 1.6）：
  // 公交与有轨电车本身沿街/平交运营（已有 busLaneMul 与平交规则），此处显式跳过。
  Model.prototype.surfaceRoadImpact = function (net) {
    if (!net) return { links: new Map() };
    const road = this.road, cached = net.surfaceRoad;
    if (cached && cached.road === road) return cached;
    const links = new Map(), buckets = new Map(), tracks = new Set(), size = 4;
    let minBx = 1e9, minBy = 1e9, maxBx = -1e9, maxBy = -1e9;
    const keyOf = (x, y) => (x + 1024) * 4096 + (y + 1024);
    const M = CM.Metro, lines = net.C && net.C.net && net.C.net.lines;
    for (const { seg, g } of net.C.segs.values()) {
      const L = lines && lines[seg.line];
      if (L && (M.isBus(L) || M.isTram(L))) continue;
      const track = M.trackKey(seg);
      if (tracks.has(track)) continue;
      tracks.add(track);
      for (const part of g.parts || [{ type: seg.type, g }]) {
        if (part.type !== 'surface') continue;
        const pts = part.g.pts;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i], piece = { a, b, track };
          const x0 = Math.floor(Math.min(a[0], b[0]) / size), x1 = Math.floor(Math.max(a[0], b[0]) / size);
          const y0 = Math.floor(Math.min(a[1], b[1]) / size), y1 = Math.floor(Math.max(a[1], b[1]) / size);
          if (x0 < minBx) minBx = x0; if (x1 > maxBx) maxBx = x1;
          if (y0 < minBy) minBy = y0; if (y1 > maxBy) maxBy = y1;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const key = keyOf(x, y);
            let arr = buckets.get(key);
            if (!arr) buckets.set(key, arr = []);
            arr.push(piece);
          }
        }
      }
    }
    const hits = new Set();
    for (const link of buckets.size ? road.links : []) {
      const group = this.city.roadGroups && this.city.roadGroups[link.name - 1];
      if (link.cls >= 4 || link.bridge || (group && (group.flags & 3))) continue;
      const bb = link.bbox;
      if (bb) {
        if (Math.floor(bb[2] / size) < minBx || Math.floor(bb[0] / size) > maxBx || Math.floor(bb[3] / size) < minBy || Math.floor(bb[1] / size) > maxBy) continue;
      }
      hits.clear();
      for (let i = 1; i < link.pts.length; i++) {
        const a = link.pts[i - 1], b = link.pts[i], dx = b[0] - a[0], dy = b[1] - a[1];
        const x0 = Math.floor(Math.min(a[0], b[0]) / size), x1 = Math.floor(Math.max(a[0], b[0]) / size);
        const y0 = Math.floor(Math.min(a[1], b[1]) / size), y1 = Math.floor(Math.max(a[1], b[1]) / size);
        if (x1 < minBx || x0 > maxBx || y1 < minBy || y0 > maxBy) continue;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const arr = buckets.get(keyOf(x, y));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const t = arr[k];
            if (hits.has(t.track)) continue;
            const ex = t.b[0] - t.a[0], ey = t.b[1] - t.a[1];
            const det = dx * ey - dy * ex;
            if (Math.abs(det) < 1e-9) continue;
            const px = t.a[0] - a[0], py = t.a[1] - a[1];
            const r = (px * ey - py * ex) / det, q = (px * dy - py * dx) / det;
            if (r >= 0 && r <= 1 && q >= 0 && q <= 1) hits.add(t.track);
          }
        }
      }
      if (hits.size) links.set(link.id, {
        delay: (link.cls >= 3 ? 0.25 : 3) * Math.min(3, hits.size),
        capacity: link.cls >= 3 ? 0.85 : 0.4,
      });
    }
    let delays = null, capacities = null;
    if (links.size) {
      delays = new Float32Array(road.links.length);
      capacities = new Float32Array(road.links.length).fill(1);
      for (const [id, hit] of links) { delays[id] = hit.delay; capacities[id] = hit.capacity; }
    }
    return net.surfaceRoad = { road, links, delays, capacities };
  };

  // 一个时段的一次完整迭代（buf 为该求解流程独占的临时缓冲区）。P.dt 为日类型（工作日 / 周末）
  Model.prototype.iterate = function* (net, P, p, opts) {
    opts = opts || {};
    const buf = opts.buf || this.liveBuf;
    const prm = this.params();
    const signature=P.solveSignature;
    if(!signature||signature.net!==net||signature.od!==this.od||signature.year!==this.year||signature.fare!==Model.fareKeyAll(this)||signature.road!==this.roadVer||signature.habit!==(this.habitVer||0)){
      P.solveSignature={net,od:this.od,year:this.year,fare:Model.fareKeyAll(this),road:this.roadVer,habit:this.habitVer||0};P.solveSteps=0;P.quiet=0;P.stable=false;P.reviewLimit=0;
    }
    const Z = this.Z, od = this.od, fn = this.fn, F = fn.F, NZ = fn.NZ;
    const hostZ = fn.hostZ, nx = fn.nx, ny = fn.ny, facWe = fn.we;
    const N = net ? net.N : 0;
    const T = CFG.trips, dt = P.dt === 'we' ? 'we' : 'wd', SPL = T.split[dt], hrs = this.pHours[p];
    // 各目的本时段的系数：日类型倍数 × 时段占比 ÷ 小时数（去程 co、返程 cr）
    const co = new Float64Array(NPK), cr = new Float64Array(NPK), WM = dt === 'we' ? this.weekendMult(this.year) : null;
    for (let q = 0; q < NPK; q++) { const m = WM ? WM[q] : 1; co[q] = m * SPL[PK[q]].o[p] / hrs; cr[q] = m * SPL[PK[q]].r[p] / hrs; }
    const facW = dt === 'we';
    const IND = T.induced;
    pmark('iter:prep');
    this.allocStatArrays(P);
    pmark('iter:alloc');
    let store = null;
    const hasMetro = net && net.R > 0;
    if (hasMetro) { store = this.allocSkimStore(net, buf); yield* this.metroSkim(net, P, p, prm, store); store.D.fill(0); }
    pmark('iter:skim');
    // ---- 方式选择 ----
    const lay = this.alignSkims(P, od);
    pmark('iter:align');
    if (!buf.carDem || buf.carDem.length !== lay.n) buf.carDem = new Float32Array(lay.n);
    if (!buf.hasCar || buf.hasCar.length !== Z) buf.hasCar = new Uint8Array(Z);
    const carDem = buf.carDem, hasCar = buf.hasCar;
    carDem.fill(0);
    hasCar.fill(0);
    pmark('iter:fills');
    const st = { trips: 0, metro: 0, car: 0, timeSum: 0, commTrips: 0, commTime: 0, fare: 0, metroPkm: 0, vkt: 0, carPkm: 0, congNum: 0, congDen: 0, crowdPkm: 0, metroTime: 0, carTime: 0,
      tHW: 0, tSC: 0, tSH: 0, tMD: 0, tLZ: 0, tHB: 0, mHW: 0, mSC: 0, mSH: 0, mMD: 0, mLZ: 0, mHB: 0, ind: 0, indM: 0 };
    const pT = new Float64Array(NPK), pM = new Float64Array(NPK), segS = new Float64Array(12);
    const skT = P.skimT, skK = P.skimK;
    const acc = hasMetro ? net.acc : null;
    const accOk = acc && acc.NZ === NZ && acc.facKey === fn.key;   // 接驳表与设施节点一致（城市刷新与网络同步之间的过渡状态下只用小区部分）
    const kmPerCell = CFG.CELL_M / 1000;
    P.desTot.fill(0); P.desMetro.fill(0); P.zTrips.fill(0); P.zMetro.fill(0); P.zAccess.fill(0); P.zCW.fill(0); P.zCT.fill(0);
    P.zDest.fill(0); P.zDestM.fill(0); P.fIn.fill(0); P.fInM.fill(0); P.fOut.fill(0); P.fOutM.fill(0); P.fP.fill(0); P.fPM.fill(0);
    const bgn = P.bgDS && CM.BgNet ? CM.BgNet.forModel(this, prm) : null, bgS = new Float64Array(4);
    if (P.bgDS) { P.zBgR.fill(0); P.zBgF.fill(0); P.bgDS.fill(0); }
    const BW = this.BW, ZW = this.ZW;
    if (!this.zoneBlock) { const dZ = this.desZ; this.zoneBlock = Int32Array.from({ length: Z }, function (_, z) { return Math.floor(((z / ZW) | 0) / dZ) * BW + Math.floor((z % ZW) / dZ); }); }
    const blocks = this.zoneBlock;
    // The same directed OD can appear in several purpose flows. Cache top-3 access pairs
    // and weights within this iteration (#14).
    if (hasMetro && (!buf.choice || buf.choice.length !== lay.nCk * CH_K)) { buf.choice = new Int8Array(lay.nCk * CH_K); buf.chW = new Float32Array(lay.nCk * CH_K); }
    const choices = hasMetro ? buf.choice : null, chW = hasMetro ? buf.chW : null;
    if (choices) { choices.fill(-2); chW.fill(0); }
    const t = od.t;
    // 方式选择的输入与统计数组（每次迭代一次性组装，见 odOrigin）
    // S[0..13] 为原有统计；S[14+c] 记录第 c 家公司自己收到的票款（多公司分开计价，v3.89）
    const S = new Float64Array(14 + Math.max(16, net ? (net.coN | 0) : 0)), fp = Model.fareParams(this.fare), fpT = Model.fareParams(this.fareTram || CFG.tram.fareDefault), fpB = Model.fareParams(this.fareBus || CFG.bus.fareDefault), bg = CM.Eras ? CM.Eras.bg(this.year) : null;
    const K = { Z: Z, NZ: NZ, N: N, B: this.B, odStart: od.start, odDest: od.dest, t0: t[0], t1: t[1], t2: t[2], t3: t[3], t4: t[4], t5: t[5],
      co: co, cr: cr, cO: new Float64Array(NPK), cR: new Float64Array(NPK), facW: facW, facWe: facWe, odOk: od.F === F && od.key === fn.key,
      hostZ: hostZ, nx: nx, ny: ny, skT: skT, skK: skK, kmPerCell: kmPerCell, pkO: lay.pkO, pkR: lay.pkR, ckR: lay.ckR,
      cpk: prm.cpk, park: prm.park, vot: prm.vot, carAccess: prm.carAccess, walkW: prm.walkW, occ: prm.occ, theta: prm.theta, fareFlat: this.fareFor(0),
      fareKm0: fp.km0, fareStep: fp.step, fareInc: fp.inc, fareCap: fp.cap, fareTab: Model.fareTab(this.fare, this.year, prm.vot),
      fareFlatT: (this.fareTram ? this.fareTram.flat : 0), fareKm0T: fpT.km0, fareStepT: fpT.step, fareIncT: fpT.inc, fareCapT: fpT.cap, fareTabT: Model.fareTab(this.fareTram || CFG.tram.fareDefault, this.year, prm.vot),
      fareFlatB: (this.fareBus ? this.fareBus.flat : 0), fareKm0B: fpB.km0, fareStepB: fpB.step, fareIncB: fpB.inc, fareCapB: fpB.cap, fareTabB: Model.fareTab(this.fareBus || CFG.bus.fareDefault, this.year, prm.vot),
      bgShare: bg ? bg.share * (1 - (net && CM.Takeover ? CM.Takeover.bgCut(net.C.net, this.year) : 0)) : 0, bgSpeed: bg ? bg.speed : 1, bgWait: bg ? bg.wait : 0, bgFare: bg ? bg.fare : 0, roadKeep: bg ? bg.keep : 0, bgRoad: bg && bg.road != null ? bg.road : -1, bgSlow: bg ? bg.slow || 1 : 1,
      acc: acc, accOk: !!accOk, choices: choices, chW: chW, stTheta: CFG.choice.stTheta || 0.2, stGap: CFG.choice.stGap || 12, skimStore: store, gtS: store ? store.gt : null, tmS: store ? store.tm : null, kmS: store ? store.km : null, trS: store ? store.tr : null, brS: store ? store.br : null, DS: store ? store.D : null, perMin: IND.perMin, capSh: IND.cap.sh, capLz: IND.cap.lz,
      // 多公司分开计价（v3.89）：各 OD 上各公司的乘车里程，coN=1 时为 null
      coN: net.coN | 0, coIdS: store && store.coId ? store.coId : null, coKmS: store && store.coKm ? store.coKm : null, coOf: net.coOf || [0],
      habit: this.habit && this.habit.length === Z ? this.habit : null, habAsc: CFG.habit ? CFG.habit.asc : 0, habLite: CFG.habit ? CFG.habit.carLite : 0, hubAsc: CFG.choice.hubAsc || 0, hubAscLong: CFG.choice.hubAscLong || CFG.choice.hubAsc || 0, hubFeed: CFG.choice.hubFeed || null, hubFeedLong: CFG.choice.hubFeedLong || null,
      hubEligible: Uint8Array.from(fn.list, f => (f.T && f.T.hub && (!f.ext || !f.ext.gate || f.t === 'rail' || f.t === 'air')) ? 1 : 0),
      hubLong: Uint8Array.from(fn.list, f => (f.ext && (f.t === 'rail' || f.t === 'air')) ? 1 : 0),
      facExt: Uint8Array.from(fn.list, f => f.ext ? 1 : 0),
      distShortMax: (CFG.trips.distanceBands && CFG.trips.distanceBands.shortMaxKm) || 10,
      distMidMax: (CFG.trips.distanceBands && CFG.trips.distanceBands.midMaxKm) || 35,
      carDem: carDem, hasCar: hasCar, S: S, pT: pT, pM: pM, segS: segS, zTrips: P.zTrips, zMetro: P.zMetro, zAccess: P.zAccess, zCW: P.zCW, zCT: P.zCT, zJ: this.zJobs, blocks: blocks, desTot: P.desTot, desMetro: P.desMetro,
      zDest: P.zDest, zDestM: P.zDestM, fIn: P.fIn, fInM: P.fInM, fOut: P.fOut, fOutM: P.fOutM, fP: P.fP, fPM: P.fPM,
      bgNB: bgn ? bgn.NB : 0, bgG: bgn ? bgn.G : null, bgA: bgn ? bgn.A : null, bgF: bgn ? bgn.F : null, bgKM: bgn ? bgn.KM : null, bgZs: bgn ? bgn.zs : null, bgZg: bgn ? bgn.zg : null, bgZt: bgn ? bgn.zt : null, bgMax: bgn ? bgn.max : 0,
      zBgR: bgn ? P.zBgR : null, zBgF: bgn ? P.zBgF : null, bgDS: bgn ? P.bgDS : null, bgS: bgn ? bgS : null };
    pmark('iter:K');
    let odDone = false;
    pmark('iter:odsubmit');
    if (!this.syncSolve && OdPool.ready()) {
      const self = this, isPred = !!opts.pred || buf === this.predBuf, ep = isPred ? this.predEpoch : this.epoch;
      const req = OdPool.submit(this, K, od, fn, function () { return !self.retired && (isPred ? self.predEpoch === ep : self.epoch === ep); });
      yield* waitForWorker(OdPool, req, () => req.done ? 0 : 1);
      odDone = !req.failed;
      // 行程时间表在线程手里时出了错：重新算一遍，再在主线程做方式选择
      if (!odDone && store && !(store.gt.length === N * N)) {
        store.gt = new Float32Array(N * N); store.tm = new Float32Array(N * N); store.km = new Float32Array(N * N); store.tr = new Float32Array(N * N); store.br = new Float32Array(N * N); store.valid = false; store.parts = null;
        if ((net.coN | 0) > 1) { store.coId = new Uint8Array(N * N * 4).fill(255); store.coKm = new Float32Array(N * N * 4); }
        yield* this.metroSkim(net, P, p, prm, store);
        K.gtS = store.gt; K.tmS = store.tm; K.kmS = store.km; K.trS = store.tr; K.brS = store.br;
        K.coIdS = store.coId; K.coKmS = store.coKm;
      }
    }
    pmark(odDone ? 'iter:odpool' : 'iter:odmain');
    if (!odDone) {
      const yieldMs = CM.__gentle ? 4 : 5;
      let sliceT = performance.now();
      for (let i = 0; i < Z; i++) {
        odOrigin(K, i);
        if ((i & 1) === 1 && performance.now() - sliceT >= yieldMs) { yield; sliceT = performance.now(); }
      }
    }
    pmark('iter:choice');
    st.trips = S[0]; st.metro = S[1]; st.car = S[2]; st.timeSum = S[3]; st.carTime = S[4]; st.metroTime = S[5]; st.fare = S[6]; st.metroPkm = S[7]; st.carPkm = S[8]; st.vkt = S[9];
    // 各公司自收票款（v3.89）：键是公司 id，值为该时段该公司的票款（元）
    if ((K.coN | 0) > 1) { const byCo = {}; for (let c = 0; c < K.coN; c++) byCo[K.coOf[c]] = S[14 + c]; st.byCo = byCo; } else st.byCo = null;
    st.commTrips = S[10]; st.commTime = S[11]; st.ind = S[12]; st.indM = S[13];
    st.fHi = segS[0]; st.fMid = segS[1]; st.fLo = segS[2];
    st.mfHi = segS[3]; st.mfMid = segS[4]; st.mfLo = segS[5];
    st.dSh = segS[6]; st.dMd = segS[7]; st.dLg = segS[8];
    st.mdSh = segS[9]; st.mdMd = segS[10]; st.mdLg = segS[11];
    if (bgn) { st.bg = bgS[0]; st.bgFerry = bgS[1]; st.bgPkm = bgS[2]; }
    for (let k = 0; k < NPK; k++) { st[TKEY[k]] = pT[k]; st[MKEY[k]] = pM[k]; }
    // ---- 地铁客流加载与自动运营 ----
    if (hasMetro) {
      const nn = net.nNodes, nE = net.nE;
      let work = buf.metroLoad;
      if (!work || work.load.length !== nE || !work.tw || work.tw.pos.length !== nn || work.stIn.length !== N) work = buf.metroLoad = { load: new Float32Array(nE), tw: loadTemp(nn, nE), stIn: new Float32Array(N), stOut: new Float32Array(N), stBoard: new Float32Array(N), walkIn: new Float32Array(N) };
      const load = work.load, stIn = work.stIn, stOut = work.stOut;
      load.fill(0); stIn.fill(0); stOut.fill(0);
      pmark('iter:ml0');
      // 客流分摊（Dial，#14）：有线程时在线程上按段计算，主线程只合计；否则按同样的分段在主线程算
      const rtTh = CFG.choice.rtTheta || 0.3, rtGap = CFG.choice.rtGap || 12;
      let loaded = false;
      if (store.parts && !this.syncSolve && SkimPool.ready()) {
        const parts = store.parts; store.parts = null; store.valid = false;
        const req = SkimPool.submitLoad(net, parts, store.D, N, store.work.cost, rtTh, rtGap);
        yield* waitForWorker(SkimPool, req, () => req.left);
        if (!req.failed) {
          for (let b = 0; b < req.parts.length; b++) {
            const r = req.parts[b], pl = r.load, a = r.stIn, c = r.stOut;
            for (let e = 0; e < nE; e++) load[e] += pl[e];
            for (let q = 0; q < N; q++) { stIn[q] += a[q]; stOut[q] += c[q]; }
            parts[b].store.dq = r.dq; parts[b].store.order = r.order; parts[b].store.nOrd = r.nOrd;
          }
          store.parts = parts; store.valid = true;
          loaded = true;
        } else { store.valid = false; yield* this.metroSkim(net, P, p, prm, store); }
      }
      if (!loaded) {
        if (!store.dq) { store.valid = false; yield* this.metroSkim(net, P, p, prm, store); }
        if (store.dq) {
          const k = Math.min(N, SKIM_BLOCKS), out = { load: new Float32Array(nE), stIn: new Float32Array(N), stOut: new Float32Array(N) };
          for (let b = 0; b < k; b++) {
            const s0 = Math.floor(N * b / k), s1 = Math.floor(N * (b + 1) / k); if (s1 <= s0) continue;
            out.load.fill(0); out.stIn.fill(0); out.stOut.fill(0);
            metroLoadBlock(N, nn, net, store.work.cost, store.D, 0, store.dq, store.order, store.nOrd, 0, s0, s1, out, work.tw, rtTh, rtGap);
            for (let e = 0; e < nE; e++) load[e] += out.load[e];
            for (let q = 0; q < N; q++) { stIn[q] += out.stIn[q]; stOut[q] += out.stOut[q]; }
            yield;
          }
        }
      }
      pmark('iter:ml1');
      const lam = opts.metroLam || 0.5;
      // 没有列车的路线和关闭的车站本轮起就没有客流：不参与平滑，否则旧客流逐轮减半，稳定后每月只迭代一轮，要好几个月才清零
      const blocked = store.work.cost, open = store.work.open;
      for (let e = 0; e < nE; e++) if (blocked[e] >= INF) P.load[e] = 0;
      for (let s = 0; s < N; s++) if (!open[s]) P.stIn[s] = P.stOut[s] = 0;
      // 平滑只用来稳定客流在各站、各区间的分布，总量取本轮结果；否则车站与断面客流总比实际地铁出行偏低（开通时约 6%，之后每月只迭代一轮，客流增长时一直追不上）
      let rawIn = 0, oldIn = 0;
      for (let s = 0; s < N; s++) { rawIn += stIn[s]; oldIn += P.stIn[s]; }
      const smoothIn = oldIn * (1 - lam) + rawIn * lam, total = smoothIn > 0 ? rawIn / smoothIn : 1;
      for (let e = 0; e < nE; e++) { const old = P.load[e]; P.load[e] = (old * (1 - lam) + load[e] * lam) * total; }
      pmark('iter:ml2');
      const stBoard = work.stBoard, walkIn = work.walkIn;
      stBoard.fill(0); walkIn.fill(0);
      for (let e = 0; e < nE; e++) {
        const ty = net.eType[e];
        if (ty === 0) stBoard[net.eSt[e]] += P.load[e];
        else if (ty === 3) walkIn[net.eSt[e]] += P.load[e];
      }
      const mc = CFG.metro;
      const sp = CM.StationPolicy, secPol = sp && sp.security ? sp.security(this.city && this.city.stationPolicy) : null;
      if (secPol && (!P.securityQueue || P.securityQueue.length !== N)) P.securityQueue = new Float32Array(N);
      if (!secPol) P.securityQueue = null;
      for (let s = 0; s < N; s++) {

        P.stIn[s] = (P.stIn[s] * (1 - lam) + stIn[s] * lam) * total;
        P.stOut[s] = (P.stOut[s] * (1 - lam) + stOut[s] * lam) * total;
        P.stBoard[s] = stBoard[s];
        P.stXfer[s] = Math.max(0, stBoard[s] - P.stIn[s] - walkIn[s]);
        // v3.30：站台拥挤按该站实际制式的能力（compile 时算好 C.stCap），不再一律套地铁站台口径；如有建设标准闸机配置则取其上限
        const rawSt = net.C.net && net.C.net.stations && net.C.net.stations[net.C.stations[s].id];
        const eqCap = rawSt && rawSt.equipment && sp && sp.stats ? sp.stats(rawSt).gateCap : Infinity;
        const cap = Math.min((net.C.stCap && net.C.stCap[s]) || mc.stationCap[net.C.stations[s].size], eqCap);
        const ratio = (P.stIn[s] + P.stOut[s] + P.stXfer[s]) / Math.max(1, cap);
        const dl = U.clamp((ratio - 0.8) * 10, 0, 12);
        P.stDelay[s] = P.stDelay[s] * 0.5 + dl * 0.5;
        if (secPol && sp.applies && sp.applies(secPol, net.C, s, this.city)) {
          const loadIn = P.stIn[s] / Math.max(1, cap);
          const qPen = Math.max(0, U.clamp((loadIn / Math.max(0.2, 1 - secPol.loss) - 0.8) * 10, 0, 12) - U.clamp((loadIn - 0.8) * 10, 0, 12));
          P.securityQueue[s] = P.securityQueue[s] * 0.5 + qPen * 0.5;
        }
      }
      // 发车频率。所需频率取「线路最低服务水平」（按站数、站距）与「最大断面客流所需」中的较大者；
      // v2.5 车队：有车队计划的线路（fleetOf）只能用投入的列车——智能调度在已有列车范围内取所需频率，手动按玩家设定的本时段列车数；
      // 列车不够时低运力运行（满载、拥挤与候车随之增加）。环线两个方向分别计算。没有车队计划的（开始界面背景等）照旧自动配车
      const plan = this.fleetOf(net);
      if (!P.freqDir || P.freqDir.length !== 2 * net.R) { P.freqDir = new Float32Array(2 * net.R); P.needDir = new Float32Array(2 * net.R); for (let r = 0; r < net.R; r++) P.freqDir[2 * r] = P.freqDir[2 * r + 1] = P.needDir[2 * r] = P.needDir[2 * r + 1] = P.freq[r]; }
      const shareNeed = net.sharedSec ? this.shareSections(net, P, plan, p) : null;   // 共用区间：合计客流按运力分摊，所需频率按合计断面（小交路补足中段）
      for (let r = 0; r < net.R; r++) {
        const rt = net.C.routes[r], re = net.rideEdge[r], fp = plan && plan[r], cap = fp ? fp.cap : rt.cap, floor = Model.serviceFloor(rt, p), nd = rt.loop ? 2 : 1;
        const rFMax = rt.fMax || mc.fMax;
        for (let d = 0; d < nd; d++) {
          let mx = 0;
          for (let q = 0; q < re.length; q++) if ((nd === 1 || (q & 1) === d) && P.load[re[q]] > mx) mx = P.load[re[q]];
          const need = shareNeed && shareNeed[r] != null ? U.clamp(Math.max(shareNeed[r], floor), 1, rFMax) : U.clamp(Math.max(mx / (cap * mc.targetLF), floor), 1, rFMax), k = 2 * r + d;
          P.needDir[k] = need;
          let f = P.freqDir[k] * 0.55 + need * 0.45;
          if (fp) { const per = 3600 / Math.max(60, rt.cycleSec); f = fp.manual ? Math.min(rFMax, Math.min(fp.manual[d][p], fp.avail[d]) * per) : Math.min(f, rFMax, fp.avail[d] * per); }
          if (rt.railFreq != null) f = Model.railFrequency(rt, p);   // 国铁运营权：固定班次，不受配车影响
          P.freqDir[k] = f; if (nd === 1) { P.freqDir[k + 1] = f; P.needDir[k + 1] = need; }
        }
        P.freq[r] = nd === 2 ? (P.freqDir[2 * r] + P.freqDir[2 * r + 1]) / 2 : P.freqDir[2 * r];

      }
      // 共用轨道合计频率封顶（v3.95）：同一段轨道上各交路（含支线、大小交路）的合计不能超过 fMax；
      // 超出时按比例压到可用余量——小交路与支线会让主干上的实际间隔变短，压不下去就只能少开。
      if (net.sharedSec) this.capSharedFreq(net, P);
      // 满载与拥挤放到封顶之后再算，共用区间的拥挤才反映实际开行密度
      for (let r = 0; r < net.R; r++) {
        const rt = net.C.routes[r], re2 = net.rideEdge[r], fp2 = plan && plan[r], cap2 = fp2 ? fp2.cap : rt.cap, nd2 = rt.loop ? 2 : 1;
        for (let q = 0; q < re2.length; q++) {
          const e = re2[q];
          const LF = P.load[e] / Math.max(1, P.freqDir[2 * r + (nd2 === 2 ? (q & 1) : 0)] * cap2);
          let cf = 1;
          if (LF > 0.6) cf = 1 + 0.25 * Math.min(1, (LF - 0.6) / 0.4);
          if (LF > 1) cf = 1.25 + 1.6 * (LF - 1);
          const oldCrowd = P.crowd[e]; P.crowd[e] = Math.min(3.5, oldCrowd * 0.5 + cf * 0.5);
          if (LF > 1) st.crowdPkm += P.load[e] * net.eKm[e];
        }
      }
    }
    // ---- 汽车分配（起点分块并行，见 carOriginRow；工作线程不可用或同步求解时在主线程逐起点计算，结果相同） ----
    this.ensureBusLane();   // 按当前公交线网刷新占路折减（脏时才重算）
    const road = this.road, nA = road.nA, G = carGraph(this);
    let work = buf.roadWork;
    if (!work || work.G !== G) { work = buf.roadWork = carWork(G); work.G = G; work.aux = new Float32Array(nA); work.auxB = new Float32Array(nA); }
    const aux = work.aux;
    aux.fill(0); work.accN.fill(0);
    const connStart = this.roadData.start;
    const zPop = this.zPop, fullSkim = !!opts.fullSkim, iters = P.iters, time = P.arcTime;
    const runList = [];
    for (let o = 0; o < Z; o++) {
      if (connStart[o] === connStart[o + 1] || lay.start[o] === lay.start[o + 1]) continue;
      if (!hasCar[o] && !(fullSkim && zPop[o] > 0) && iters > 0) continue;
      runList.push(o);
    }
    pmark('car:list');
    const nRun = runList.length, bounds = [];
    for (let b = 0; b <= CAR_BLOCKS; b++) bounds.push(Math.floor(b * nRun / CAR_BLOCKS));
    // 每个起点只算行程表里有的终点（lay.dest[lay.start[o]..lay.start[o+1])，升序），需求 carDem 与之对齐
    const pS = lay.start, pD = lay.dest;
    let res = null;
    if (nRun && !this.syncSolve && CarPool.ready()) {
      const self = this, isPred = !!opts.pred || buf === this.predBuf, ep = isPred ? this.predEpoch : this.epoch, blocks = [];
      for (let b = 0; b < CAR_BLOCKS; b++) {
        const os = Int32Array.from(runList.slice(bounds[b], bounds[b + 1])), tStart = new Int32Array(os.length + 1);
        for (let i = 0; i < os.length; i++) tStart[i + 1] = tStart[i] + (pS[os[i] + 1] - pS[os[i]]);
        const tDest = new Int32Array(tStart[os.length]), dem = new Float32Array(tStart[os.length]);
        for (let i = 0; i < os.length; i++) { const a = pS[os[i]], e = pS[os[i] + 1]; tDest.set(pD.subarray(a, e), tStart[i]); dem.set(carDem.subarray(a, e), tStart[i]); }
        blocks.push({ origins: os, tStart: tStart, tDest: tDest, dem: dem });
      }
      const req = CarPool.submit(G, time, blocks, function () { return !self.retired && (isPred ? self.predEpoch === ep : self.epoch === ep); });
      yield* waitForWorker(CarPool, req, () => req.remaining);
      res = req.res;
    }
    pmark('car:pool');
    // 按块顺序合并：行程时间表逐个小区对写回，路段流量逐块相加；缺少的块（工作线程失败）在主线程补算。
    // 算到的值覆盖；不可达的保留原值，但新小区对的估算值（负数）改回 0（与从未算到时一样，用直线距离估）
    const merge = function (a0, len, rT, rK, off) {
      for (let q = 0; q < len; q++) {
        const v = rT[off + q], at = a0 + q;
        if (v === v) { skT[at] = v; skK[at] = rK[off + q]; }
        else if (skT[at] < 0) { skT[at] = 0; skK[at] = 0; }
      }
    };
    let rowT = work.rowT, rowK = work.rowK;
    for (let b = 0; b < CAR_BLOCKS; b++) {
      const i0 = bounds[b], i1 = bounds[b + 1];
      if (i0 === i1) continue;
      const r = res && res[b];
      let auxB;
      if (r) {
        let off = 0;
        for (let i = i0; i < i1; i++) { const o = runList[i], a0 = pS[o], len = pS[o + 1] - a0; merge(a0, len, r.rowsT, r.rowsK, off); off += len; }
        auxB = r.aux;
      } else {
        auxB = work.auxB; auxB.fill(0);
        const yieldMs = CM.__gentle ? 4 : 5;
        let sliceT = performance.now();
        for (let i = i0; i < i1; i++) {
          const o = runList[i], a0 = pS[o], a1 = pS[o + 1], len = a1 - a0;
          if (!rowT || rowT.length < len) { rowT = work.rowT = new Float32Array(Math.max(len, 256)); rowK = work.rowK = new Float32Array(rowT.length); }
          rowT.fill(NaN, 0, len); rowK.fill(NaN, 0, len);
          carOriginRow(G, time, o, pD, a0, a1, carDem, work, rowT, rowK, a0, auxB);
          merge(a0, len, rowT, rowK, 0);
          if (performance.now() - sliceT >= yieldMs) { yield; sliceT = performance.now(); }
        }
      }
      for (let a = 0; a < nA; a++) aux[a] += auxB[a];
      yield; // 分块合并也遵守主线程时间切片，避免一次吞掉所有工作线程的结果。
    }
    pmark('car:merge');
    if (!net.surfaceRoad || net.surfaceRoad.road !== this.road) yield;
    const A = CFG.road.bprA, capF = this.capF || 1, laneMul = this.busLaneMul, surface = this.surfaceRoadImpact(net);
    pmark('car:surface');
    // 公交占路与地面重轨平交折减后的有效容量（未占路且无地面重轨交叉时等价于原式）
    const effCap = a => road.arcCap[a] * capF * (laneMul ? laneMul[a] : 1) * (surface.capacities ? surface.capacities[a >> 1] : 1);
    // 弹性需求先按总量投影，再对实际 BPR 成本做线搜索。固定 0.4 混合会使近似等价道路反复抢走整股客流。
    let demand=0;for(let k=0;k<carDem.length;k++)demand+=carDem[k];
    const scale=P.demandTotal>1e-6?demand/P.demandTotal:1;
    const travel=(a,v)=>{const x=v/effCap(a);return road.arcT0[a]*Math.min(8,1+A*x*x*x*x)+(surface.delays?surface.delays[a>>1]:0);};
    let lam=1;
    if(P.iters>0&&demand>0){
      let line=buf.lineSearch;if(!line||line.base.length!==nA)line=buf.lineSearch={base:new Float64Array(nA),delta:new Float64Array(nA),active:new Int32Array(nA)};
      let count=0;for(let a=0;a<nA;a++){const base=P.arcVol[a]*scale,delta=aux[a]-base;line.base[a]=base;line.delta[a]=delta;if(delta!==0||!(effCap(a)>0)||!Number.isFinite(road.arcT0[a]))line.active[count++]=a;}
      const derivative=t=>{let v=0;for(let i=0;i<count;i++){const a=line.active[i],base=line.base[a],delta=line.delta[a];v+=delta*travel(a,base+delta*t);}return v;};
      const first=derivative(0);
      yield;   // 线搜索每次都遍历全部路段，大城市分多帧做（v2.3，结果不变）
      if(first>=0){
        // 改变 OD 分布后的旧流场不一定可行，不能因成本方向为正就永久停在旧流量上。
        let total=0;for(let a=0;a<nA;a++)total+=P.arcVol[a]*P.arcTime[a];
        lam=first>Math.max(1,total)*.001?Math.min(.2,1/(P.solveSteps+1)):0;
      }
      else if(derivative(1)>0){let lo=0,hi=1,sliceT=performance.now();const yieldMs=CM.__gentle?4:5;for(let k=0;k<20;k++){const mid=(lo+hi)/2;if(derivative(mid)>0)hi=mid;else lo=mid;if(performance.now()-sliceT>=yieldMs){yield;sliceT=performance.now();}}lam=(lo+hi)/2;}
      yield;
    }
    let timeError=0,timeWeight=0,cost=0,gap=0;
    const previousMetro=P.stats?P.stats.metro:0;
    for (let a = 0; a < nA; a++) {
      const oldVol = P.arcVol[a], oldTime = P.arcTime[a];
      const v = oldVol * scale * (1 - lam) + aux[a] * lam;
      P.arcVol[a] = v;
      P.arcTime[a] = travel(a, v);

      st.congNum += v * road.arcLen[a] * (P.arcTime[a] / road.arcT0[a]);
      st.congDen += v * road.arcLen[a];
      if(Math.max(v,oldVol)>5){const w=Math.max(v,oldVol)*road.arcLen[a],e=(P.arcTime[a]-oldTime)/Math.max(road.arcT0[a],oldTime);timeError+=w*e*e;timeWeight+=w;}
      cost+=oldVol*scale*oldTime;gap+=(oldVol*scale-aux[a])*oldTime;
    }
    pmark('car:ls');
    P.demandTotal=demand;P.solveSteps=(P.solveSteps||0)+1;
    P.error={time:Math.sqrt(timeError/Math.max(1,timeWeight)),gap:Math.abs(gap)/Math.max(1,cost),metro:Math.abs(st.metro-previousMetro)/Math.max(100,st.metro),demand:Math.abs(scale-1)};
    const e=P.error,good=P.solveSteps>=6&&e.time<.015&&e.gap<.005&&e.metro<.003&&e.demand<.002;
    P.quiet=good?(P.quiet||0)+1:0;
    P.iters++;
    // 统计平滑（显示更平稳）
    if (P.stats && !opts.noSmooth) {
      const o = P.stats;
      for (const k in st) if (o[k] !== undefined) st[k] = o[k] * 0.4 + st[k] * 0.6;
    }
    P.stats = st;
    P.facKey = fn.key;   // 数组下标只属于本次迭代使用的设施表，不能按新的设施顺序解读。
    P.stable=P.quiet>=3;
    pmark('iter:end');
  };

  // ---------------- 时段流水线（v2.1） ----------------
  // 同一轮里各时段（工作日 / 周末 × 4）的迭代互不依赖：每个时段只读写自己的状态与独占的缓冲区，共享的城市、需求与路网只读。
  // 有工作线程时最多 PIPE_W 个时段交错执行，结果与逐个执行逐位相同；同步求解或没有工作线程时逐个执行（只用一套缓冲区）。
  // start(job, buf) 返回该任务的生成器，onDone(job, 返回值) 在任务完成时调用（按完成顺序）。所有任务都在等工作线程时让出 WAIT
  Model.prototype.pipeline = function* (jobs, start, onDone, pred) {
    if(!jobs.length)return;
    const fast = !pred && CM.game && CM.game.model === this && CM.game.jumping && (!this.net || this.net.N <= 250);
    const limit = fast ? workerPlan().fastPeriods : PIPE_W;
    const width = this.syncSolve || !CarPool.ready() ? 1 : Math.min(limit, jobs.length);
    const bufs = pred ? (this.predBufs || (this.predBufs = [this.predBuf])) : (this.pipeBufs || (this.pipeBufs = [this.liveBuf]));
    const mark = pred ? '_predAt' : '_liveAt';
    const act = [], free = [];
    for (let s = width - 1; s >= 0; s--) free.push(s);
    let next = 0;
    for (;;) {
      this[mark] = performance.now();
      while (act.length < width && next < jobs.length) {
        const slot = free.pop(), buf = bufs[slot] || (bufs[slot] = {});
        act.push({ job: jobs[next], slot: slot, gen: start(jobs[next], buf) });
        next++;
      }
      if (!act.length) return;
      let waiting = 0;
      for (let i = 0; i < act.length; i++) {
        const a = act[i], r = a.gen.next();
        if (r.done) { act.splice(i--, 1); free.push(a.slot); if (onDone) onDone(a.job, r.value); }
        else if (r.value === WAIT) waiting++;
        else yield; // 一次只推进一个时段的计算片段，避免 PIPE_W 倍的预算超支。
      }
      if (act.length || next < jobs.length) yield act.length && waiting === act.length ? WAIT : undefined;
    }
  };

  // Lightweight updates: fixed, deterministic round budgets. Strict stability remains
  // a separate property for threshold-sensitive tasks; it never blocks ordinary months.
  Model.prototype.periodCurrent=function(P){const s=P.solveSignature;return !!s&&s.net===this.net&&s.od===this.od&&s.year===this.year&&s.fare===Model.fareKeyAll(this)&&s.road===this.roadVer&&s.habit===(this.habitVer||0);};
  Model.prototype.periodUsable=function(P){return this.periodCurrent(P)&&P.solveSteps>=1&&!!P.stats&&P.facKey===this.fn.key;};
  Model.prototype.needsWork=function(P,limit){return !this.periodCurrent(P)||(!P.stable&&(P.solveSteps||0)<limit);};
  Model.prototype.trafficReady = function (reuseWeekend) {
    return !this.refreshing && !this.solving && !!this.results && DT.every(dt => this.ctxs[dt].per.every(P =>
      this.periodUsable(P) || (reuseWeekend && dt === 'we' && P.solveSteps >= 1 && !!P.stats && P.facKey === this.fn.key)));
  };
  Model.prototype.basisPeriods=function(basis){
    const days=basis==='wdAM'||basis==='wdPeak'||basis==='wd'?['wd']:basis==='we'?['we']:DT;
    return days.flatMap(dt=>this.ctxs[dt].per.filter((P,p)=>basis!=='wdAM'||p===0));
  };
  Model.prototype.trafficVerified=function(basis){return this.trafficReady()&&this.basisPeriods(basis).every(P=>P.stable);};
  // 任务复核（v2.6）：同一输入最多再算 REVIEW_ROUNDS 轮（原 12 轮，后期一次复核要十几秒）；结论已经明确时提前结束（见 reviewEnough）
  const REVIEW_ROUNDS = 4;
  Model.REVIEW_ROUNDS = REVIEW_ROUNDS;
  Model.prototype.clearReviews=function(){for(const dt of DT)for(const P of this.ctxs[dt].per)P.reviewLimit=0;};
  Model.prototype.reviewComplete=function(basis){return this.trafficReady()&&this.basisPeriods(basis).every(P=>P.stable||(P.reviewLimit===REVIEW_ROUNDS&&P.solveSteps>=REVIEW_ROUNDS));};
  Model.prototype.requestReview=function(basis){
    let queued=false;for(const P of this.basisPeriods(basis))if(!P.stable&&P.reviewLimit!==REVIEW_ROUNDS){P.reviewLimit=REVIEW_ROUNDS;queued=true;}
    if(queued)this.wake(this.solveLimit||2);return queued;
  };
  Model.prototype.hasReviewWork=function(){return DT.some(dt=>this.ctxs[dt].per.some(P=>P.reviewLimit&&this.needsWork(P,P.reviewLimit)));};
  Model.prototype.finishTraffic=function(){
    this.computeDaily();this.gen=null;this.settled=true;
    this.settledAt={year:this.year,fare:Model.fareKeyAll(this),city:this.city.version,road:this.city.roadVersion,net:this.net,od:this.od};
  };
  Model.prototype.finishTrafficGen=function*(){
    yield* this.computeDailyGen();this.gen=null;this.settled=true;
    this.settledAt={year:this.year,fare:Model.fareKeyAll(this),city:this.city.version,road:this.city.roadVersion,net:this.net,od:this.od};
  };
  Model.prototype.liveLoop = function* () {
    const self=this;
    for(;;){
      if (this.demandDirty) {
        this.demandDirty = false;
        pmark('solve:zones');
        this.buildZones();
        yield;
        yield* this.buildDemandGen();
        pmark('solve:demand');
      }
      const order=this.dayType==='we'?['we','wd']:['wd','we'],jobs=[];
      for(const dt of order)for(let p=0;p<NP;p++){const P=this.ctxs[dt].per[p],limit=Math.max(this.solveLimit||2,this.periodCurrent(P)?P.reviewLimit||0:0);if(this.needsWork(P,limit))jobs.push([dt,p]);}
      if(!jobs.length){yield* this.finishTrafficGen();return;}
      yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{fullSkim:!self.periodCurrent(self.ctxs[j[0]].per[j[1]]),noSmooth:true,buf}));
      this.cycles++;yield* this.computeDailyGen();if(this.reviewObserver)this.reviewObserver();if(this.reviewEnough&&this.reviewEnough())this.clearReviews();yield;
    }
  };
  // 空闲时释放多余的求解缓冲（v2.7.1 性能）：时段流水线每个并行槽位约有 4 个「车站数²」的浮点矩阵（八百站的线网每槽约 19 MB）。
  // 交通结果已收敛、TRIM_MS 内没再用到时只留实时求解的一套；建设前预测结束后同样时长内没有新的预测就全部释放。
  // 缓冲区只是临时工作区，用到时按原样重建，计算结果不变
  const TRIM_MS = 15000;
  Model.prototype.trimIdle = function (now) {
    if (this.predBufs && !this.predJob && now - (this._predAt || 0) > TRIM_MS) { this.predBufs = null; this.predBuf = {}; }
    if (this.pipeBufs && this.pipeBufs.length > 1 && this.settled && !this.gen && now - (this._liveAt || 0) > TRIM_MS) this.pipeBufs = [this.liveBuf];
  };
  Model.prototype.step = function (budget) {
    if (this.refreshing || this.solving) return;
    const t0 = performance.now();
    this.trimIdle(t0);
    if (this.predJob) {
      const pj = this.predJob;
      while (performance.now() - t0 < budget * 1.2) {
        const r = pj.gen.next();
        if (r.done) { this.predJob = null; pj.done(r.value); break; }
        if (r.value === WAIT) break;
      }
      return;
    }
    if (this.settled) {
      const at = this.settledAt;
      if (at.year === this.year && at.fare === Model.fareKeyAll(this) && at.city === this.city.version && at.road === this.city.roadVersion && at.net === this.net && at.od === this.od) return;
      this.wake();
    }
    if (!this.gen) this.gen = this.liveLoop();
    while (!this.settled && performance.now() - t0 < budget) { if (this.gen.next().value === WAIT) break; }
  };
  Model.prototype.solveNow = function (cycles, dts) {
    const g = this.solveGen(cycles, dts);this.syncSolve=true;
    try { for(let r=g.next();!r.done;r=g.next()){ /* Drain synchronously; workers are disabled here. */ } }finally{this.syncSolve=false;}
  };
  Model.prototype.solveGen=function* (cycles,dts){
    cycles=Math.max(1,Math.min(12,cycles||2));this.wake(cycles);dts=dts||DT;
    const self=this;this.solving=(this.solving||0)+1;
    try{
      if (this.demandDirty) {
        this.demandDirty = false;
        this.buildZones();
        yield;
        yield* this.buildDemandGen();
      }
      for(let c=0;c<cycles;c++){
        const jobs=[];for(const dt of dts)for(let p=0;p<NP;p++)if(this.needsWork(this.ctxs[dt].per[p],cycles))jobs.push([dt,p]);
        if(!jobs.length)break;
        pmark('solve:pipe-in');
        yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{fullSkim:c===0,buf,noSmooth:true}));
        pmark('solve:pipe');
        this.cycles++;
        pmark('solve:prog0');
        if(this.onSolveProgress)this.onSolveProgress((c+1)/cycles);   // 载入界面的进度（每完成一轮）
        pmark('solve:prog1');
      }
      if(DT.every(dt=>this.ctxs[dt].per.every(P=>this.periodUsable(P))))yield* this.finishTrafficGen();else{yield* this.computeDailyGen();this.gen=null;}
    }finally{this.solving--;}
  };
  Model.prototype.solveReviewsGen=function*(){
    const self=this;this.solving=(this.solving||0)+1;
    try{
      for(let c=0;c<REVIEW_ROUNDS;c++){
        const jobs=[];for(const dt of DT)for(let p=0;p<NP;p++){const P=this.ctxs[dt].per[p];if(P.reviewLimit&&this.needsWork(P,P.reviewLimit))jobs.push([dt,p]);}
        if(!jobs.length)break;
        yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{buf,noSmooth:true}));this.cycles++;if(this.reviewObserver){yield* this.computeDailyGen();this.reviewObserver();}
        if(this.reviewEnough&&this.reviewEnough()){this.clearReviews();break;}
      }
      yield* this.finishTrafficGen();
    }finally{this.solving--;}
  };
  Model.prototype.resultsFor=function(dt){return this.results&&this.results[dt==='we'?'we':'wd']||this.ctxs[dt==='we'?'we':'wd'];};

  // ---------------- 汇总指标 ----------------
  Model.prototype.aggregate = function (perList, net) {
    // carKm：车厢公里；carKmW：按车型运营成本系数加权的车厢公里（v2.5 车队：编组取投入的列车，老旧车型更费钱）
    const D = { trips: 0, metro: 0, car: 0, timeSum: 0, commTrips: 0, commTime: 0, fare: 0, metroPkm: 0, vkt: 0, carPkm: 0, congNum: 0, congDen: 0, crowdPkm: 0, carKm: 0, carKmW: 0, privCarKm: 0, privCarKmW: 0, metroTime: 0, carTime: 0 };
    let ok = true;
    const plan = net && net.R ? this.fleetOf(net) : null;
    const cos = net && net.C && net.C.net && net.C.net.companies;
    let privSet = null;
    if (Array.isArray(cos)) {
      for (const c of cos) if (c && c.kind === 'private') (privSet || (privSet = new Set())).add(c.id);
    }
    for (let p = 0; p < NP; p++) {
      const P = perList[p];
      if (!P || !P.stats) { ok = false; continue; }
      const h = this.pHours[p], s = P.stats;
      const mf = p === 3 ? 0.9 : 1;
      for (const k in s) { if (k === 'byCo') continue; if (typeof s[k] !== 'number') continue; D[k] = (D[k] || 0) + s[k] * h * (METRO_KEYS.has(k) ? mf : 1); }
      if (s.byCo) { D.byCo = D.byCo || {}; for (const k in s.byCo) D.byCo[k] = (D.byCo[k] || 0) + s.byCo[k] * h * mf; }   // 各公司自收票款（v3.89）
      if (net && net.R) {
        for (let r = 0; r < net.R; r++) {
          const rt = net.C.routes[r], fp = plan && plan[r];
          if (rt.line.rail && !rt.line.railOwned) continue;   // 国铁未接管：列车不由玩家承担，不计车厢公里成本
          const svcH = p === 3 ? 5 : h, fd = P.freqDir && P.freqDir.length === 2 * net.R ? P.freqDir[2 * r] + P.freqDir[2 * r + 1] : 2 * P.freq[r];
          const ck = fd * (rt.lenM / 1000) * (fp ? fp.cars : rt.cars) * svcH;
          const sigOps = (rt.line && CM.Metro && CM.Metro.signalGrade) ? CM.Metro.signalGrade(rt.line).opsK : 1;
          const bizOps = (rt.line && CM.Metro && CM.Metro.bizOpsK) ? CM.Metro.bizOpsK(fp ? fp.cars : rt.cars, rt.bizCars) : 1;
          const ckw = ck * (fp ? fp.opsF : 1) * sigOps * bizOps;
          D.carKm += ck; D.carKmW += ckw;
          if (privSet && rt.line && privSet.has(rt.line.coId != null ? rt.line.coId : 0)) {
            D.privCarKm += ck; D.privCarKmW += ckw;
          }
        }
      }
    }
    // 分线附加票价与商务座溢价收入（仅统计已运营交路，按公司分账记入 D.byCo）
    if (net && net.C && net.C.routes && net.C.routes.some(rt => (rt.fareAdd > 0 || rt.bizCars > 0) && (!rt.line.rail || rt.line.railOwned))) {
      const boards = this.stationDaily(perList, net).routeBoard;
      const baseFare = this.fare ? Math.max(0.5, Model.fareAt(this.fare, 8)) : 3;
      for (let r = 0; r < net.C.routes.length; r++) {
        const rt = net.C.routes[r], b = boards[r] || 0;
        if (b <= 0 || (rt.line.rail && !rt.line.railOwned)) continue;
        let extra = 0;
        if (rt.fareAdd > 0) extra += b * rt.fareAdd;
        if (rt.bizCars > 0 && CM.Metro && CM.Metro.bizSeatShare) {
          const cars = (plan && plan[r] ? plan[r].cars : rt.cars) || 4;
          const seatShare = CM.Metro.bizSeatShare(cars, rt.bizCars);
          const mult = rt.bizMult || 2;
          if (seatShare > 0 && mult > 1) extra += b * seatShare * 0.65 * (baseFare + (rt.fareAdd || 0)) * (mult - 1);
        }
        if (extra > 0) {
          D.fare += extra;
          if (D.byCo) { const cid = rt.line.coId != null ? rt.line.coId : 0; D.byCo[cid] = (D.byCo[cid] || 0) + extra; }
        }
      }
    }
    // 国铁运营权（v3.17）：把乘客在国铁交路上的上车量拆成 owned（已接管，票款归玩家）与 external（外部竞争，票款扣除）。
    // 已接管的国铁票款按 owned 占比计入 D.railFare，由 economy 结算；未接管的国铁乘客票款从 D.fare 中剔除。
    if (net?.C.routes.some(rt => rt.line.rail)) {
      const boards = this.stationDaily(perList, net).routeBoard;
      let owned = 0, external = 0;
      net.C.routes.forEach((rt, i) => { if (rt.line.rail) { if (rt.line.railOwned) owned += boards[i] || 0; else external += boards[i] || 0; } });
      const total = D.metro || 0;
      D.railFare = total > 0 ? D.fare * owned / total : 0;
      if (total > 0) {
        const cut = D.fare * external / total;
        D.fare -= cut;
        // 国铁线的 coId 默认是 0，票款被算进了第一家公司（见 eCo 构造）。
        // 剔除外部国铁票款时必须同步扣公司账，否则 ΣbyCo > 总票款。
        if (D.byCo) { const c0 = net && net.coOf ? net.coOf[0] : 0; D.byCo[c0] = Math.max(0, (D.byCo[c0] || 0) - cut); }
      }
    }
    D.ready = ok;
    return this.finishDaily(D, perList[0] && perList[0].stats, net);
  };
  Model.prototype.finishDaily = function (D, am, net) {
    D.metroShare = D.trips > 0 ? D.metro / D.trips : 0;
    D.avgTime = D.trips > 0 ? D.timeSum / D.trips : 0;
    D.commute = D.commTrips > 0 ? D.commTime / D.commTrips : 0;
    D.cong = D.congDen > 0 ? D.congNum / D.congDen : 1;
    if (am !== undefined) D.congAM = am && am.congDen > 0 ? am.congNum / am.congDen : D.cong;
    D.crowdShare = D.metroPkm > 0 ? D.crowdPkm / D.metroPkm : 0;
    D.avgFare = D.metro > 0 ? D.fare / D.metro : 0;
    D.coverage = net ? net.acc.coverage : 0;
    D.freqMix = {
      all: [D.fHi || 0, D.fMid || 0, D.fLo || 0],
      metro: [D.mfHi || 0, D.mfMid || 0, D.mfLo || 0],
    };
    D.distMix = {
      all: [D.dSh || 0, D.dMd || 0, D.dLg || 0],
      metro: [D.mdSh || 0, D.mdMd || 0, D.mdLg || 0],
    };
    return D;
  };
  // 周平均日：5 个工作日 + 2 个周末日加权（可加总的量按权重相加，比例重新计算）
  Model.prototype.weekAvg = function (a, b, net) {
    const W = CFG.trips.weekWeights, D = {};
    for (const k in a) if (typeof a[k] === 'number' && typeof b[k] === 'number') D[k] = a[k] * W.wd + b[k] * W.we;
    if (a.byCo || b.byCo) { D.byCo = {}; const A = a.byCo || {}, B = b.byCo || {}; for (const k in A) D.byCo[k] = (A[k] || 0) * W.wd + (B[k] || 0) * W.we; for (const k in B) if (!(k in D.byCo)) D.byCo[k] = B[k] * W.we; }
    this.finishDaily(D, undefined, net);
    D.congAM = a.congAM;   // 早高峰拥堵：工作日
    D.ready = !!(a.ready && b.ready);
    D.dt = 'avg';
    return D;
  };
  // 按车站汇总日客流
  Model.prototype.stationDaily = function (per, net) {
    const N = net.N;
    const sIn = new Float32Array(N), sOut = new Float32Array(N), sX = new Float32Array(N), peak = new Float32Array(N), gate = new Float32Array(N);
    const rBoard = new Float32Array(net.R);
    for (let p = 0; p < NP; p++) {
      const P = per[p], h = this.pHours[p] * (p === 3 ? 0.9 : 1);
      if (!P.stIn || P.stIn.length !== N) continue;
      for (let s = 0; s < N; s++) {
        sIn[s] += P.stIn[s] * h; sOut[s] += P.stOut[s] * h; sX[s] += P.stXfer[s] * h;
        const gFlow = P.stIn[s] + P.stOut[s];
        if (gFlow > gate[s]) gate[s] = gFlow;
        const f = gFlow + P.stXfer[s];
        if (f > peak[s]) peak[s] = f;
      }
      for (let r = 0; r < net.R; r++) { const be = net.boardEdge[r]; for (let q = 0; q < be.length; q++) rBoard[r] += P.load[be[q]] * h; }
    }
    return { inn: sIn, out: sOut, xfer: sX, peak: peak, gate: gate, routeBoard: rBoard };
  };
  // 车站高峰能力利用率（兼容原作者 v3.7 口径）：日汇总带分项 ratio 时直接取用；
  // 本地日汇总没有分项能力字段，按高峰客流 ÷ 车站能力（与 v5.55 及「地铁服务缺口」图例同一口径）
  Model.stRatio = function (sd, i, C) {
    if (!sd || !(i >= 0)) return 0;
    if (sd.ratio && i < sd.ratio.length) return sd.ratio[i];
    const s = C && C.stations && C.stations[i];
    const cap = s ? ((CM.Metro && CM.Metro.stationCapOf ? CM.Metro.stationCapOf(C.net, s) : 0) || (C.stCap && C.stCap[i]) || (CFG.metro.stationCap && CFG.metro.stationCap[s.size]) || 0) : 0;
    return cap > 0 ? (sd.peak[i] || 0) / cap : 0;
  };
  // 重要设施与小区吸引的日汇总（设施：到达 inn / 离开 out 及其中乘地铁的部分、分目的到达；小区：分目的吸引与地铁部分、出发总量）
  Model.prototype.attractDaily = function (per) {
    const Z = this.Z, F = this.fn.F;
    const o = { inn: new Float32Array(F), innM: new Float32Array(F), out: new Float32Array(F), outM: new Float32Array(F), purp: new Float32Array(NPK * F), purpM: new Float32Array(NPK * F),
      dest: new Float32Array(NPK * Z), destM: new Float32Array(NPK * Z), trips: new Float32Array(Z), metro: new Float32Array(Z), F: F, key: this.fn.key, ready: true };
    for (let p = 0; p < NP; p++) {
      const P = per[p], h = this.pHours[p], hm = h * (p === 3 ? 0.9 : 1);
      if (!P.stats || !P.fIn || P.fIn.length !== F || P.facKey !== o.key) { o.ready = false; continue; }
      for (let k = 0; k < F; k++) { o.inn[k] += P.fIn[k] * h; o.innM[k] += P.fInM[k] * hm; o.out[k] += P.fOut[k] * h; o.outM[k] += P.fOutM[k] * hm; }
      for (let k = 0; k < NPK * F; k++) { o.purp[k] += P.fP[k] * h; o.purpM[k] += P.fPM[k] * hm; }
      for (let k = 0; k < NPK * Z; k++) { o.dest[k] += P.zDest[k] * h; o.destM[k] += P.zDestM[k] * hm; }
      for (let z = 0; z < Z; z++) { o.trips[z] += P.zTrips[z] * h; o.metro[z] += P.zMetro[z] * hm; }
    }
    return o;
  };
  const COPY_KEYS = ['arcVol','arcTime','freq','freqDir','needDir','load','stIn','stOut','stXfer','stDelay','stBoard','zTrips','zMetro','zCW','zCT','desTot','desMetro'];
  function copyPeriodInto(src, dst) {
    if (!dst) dst = {};
    for (let i = 0; i < COPY_KEYS.length; i++) {
      const k = COPY_KEYS[i], s = src[k];
      if (!s) { dst[k] = undefined; continue; }
      pmark('copy:' + k);
      const d = dst[k];
      if (d && d.length === s.length && d.constructor === s.constructor) d.set(s);
      else dst[k] = s.slice();
    }
    dst.stats = src.stats;
    dst.stable = src.stable;
    return dst;
  }
  Model.prototype.computeDailyGen = function* () {
    pmark('daily:begin');
    const net = this.net;
    const dW = this.aggregate(this.ctxs.wd.per, net), dE = this.aggregate(this.ctxs.we.per, net);
    pmark('daily:aggregate');
    dW.dt = 'wd'; dE.dt = 'we';
    this.dailyWk = dW; this.dailyWe = dE;
    this.daily = this.weekAvg(dW, dE, net);
    this.dailyNow = this.dayType === 'we' ? dE : dW;
    yield;
    if (net) {
      const a = this.stationDaily(this.ctxs.wd.per, net), b = this.stationDaily(this.ctxs.we.per, net), W = CFG.trips.weekWeights;
      const mix = function (x, y) { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] * W.wd + y[i] * W.we; return o; };
      const peak = new Float32Array(net.N); for (let i = 0; i < net.N; i++) peak[i] = Math.max(a.peak[i], b.peak[i]);
      this.stDailyWk = a; this.stDailyWe = b;
      this.stDaily = { inn: mix(a.inn, b.inn), out: mix(a.out, b.out), xfer: mix(a.xfer, b.xfer), peak: peak, routeBoard: mix(a.routeBoard, b.routeBoard) };
      this.dailyStale = false;
    }
    pmark('daily:station');
    yield;
    this.facDaily = { wd: this.attractDaily(this.ctxs.wd.per), we: this.attractDaily(this.ctxs.we.per) };
    this.bgDaily = CM.BgNet && CM.BgNet.lines() ? CM.BgNet.daily(this) : null;   // 背景交通线路的日客流（v2.9）
    pmark('daily:fac');
    // 小区可达性（用于城市发展）：工作日早高峰
    const za = this.ctxs.wd.per[0].zAccess;
    let mx = 0; for (let z = 0; z < this.Z; z++) if (za[z] > mx) mx = za[z];
    this.zoneAccessNorm = new Float32Array(this.Z);
    if (mx > 0) for (let z = 0; z < this.Z; z++) this.zoneAccessNorm[z] = Math.sqrt(za[z] / mx);
    pmark('daily:access');
    yield;
    if (!this._resPool) { this._resPool = [null, null]; this._resFlip = 0; }
    const nextFlip = this._resFlip ^ 1;
    let nextRes = this._resPool[nextFlip];
    if (!nextRes) nextRes = this._resPool[nextFlip] = { wd: { per: [] }, we: { per: [] } };
    const wdSrc = this.ctxs.wd.per, weSrc = this.ctxs.we.per;
    let sliceT = performance.now(), copied = 0;
    for (let p = 0; p < wdSrc.length; p++) {
      nextRes.wd.per[p] = copyPeriodInto(wdSrc[p], nextRes.wd.per[p]);
      copied++;
      if ((copied & 1) === 0 || performance.now() - sliceT >= 4) { yield; sliceT = performance.now(); }
    }
    nextRes.wd.per.length = wdSrc.length;
    for (let p = 0; p < weSrc.length; p++) {
      nextRes.we.per[p] = copyPeriodInto(weSrc[p], nextRes.we.per[p]);
      copied++;
      if ((copied & 1) === 0 && p + 1 < weSrc.length || (performance.now() - sliceT >= 4 && p + 1 < weSrc.length)) { yield; sliceT = performance.now(); }
    }
    nextRes.we.per.length = weSrc.length;
    this._resFlip = nextFlip;
    this.results = nextRes;
    this.live = this.resultsFor(this.dayType);
    this.version++;
    pmark('daily:copy');
  };
  Model.prototype.computeDaily = function () {
    const it = this.computeDailyGen();
    while (!it.next().done) { /* sync drain */ }
  };
  // 设施启停期间只提供与当前设施表对应且四时段均已完成的数据。
  Model.prototype.facData = function (dt) {
    const o = this.facDaily && this.facDaily[dt === 'we' ? 'we' : 'wd'];
    return o && o.ready && o.key === this.fn.key ? o : null;
  };
  // 重要设施的日统计（dt：wd / we / avg）
  Model.prototype.facStats = function (id, dt) {
    const k = this.facIndex(id); if (k < 0 || !this.facDaily) return null;
    const one = function (o) {
      if (!o || o.F <= k) return null;
      const purp = {}, purpM = {}; for (let q = 0; q < NPK; q++) { purp[PK[q]] = o.purp[k * NPK + q]; purpM[PK[q]] = o.purpM[k * NPK + q]; }
      return { inn: o.inn[k], innM: o.innM[k], out: o.out[k], outM: o.outM[k], purp: purp, purpM: purpM };
    };
    if (dt === 'wd' || dt === 'we') return one(this.facData(dt));
    const a = one(this.facData('wd')), b = one(this.facData('we')), W = CFG.trips.weekWeights;
    if (!a || !b) return null;
    const purp = {}, purpM = {}; for (const q of PK) { purp[q] = a.purp[q] * W.wd + b.purp[q] * W.we; purpM[q] = a.purpM[q] * W.wd + b.purpM[q] * W.we; }
    return { inn: a.inn * W.wd + b.inn * W.we, innM: a.innM * W.wd + b.innM * W.we, out: a.out * W.wd + b.out * W.we, outM: a.outM * W.wd + b.outM * W.we, purp: purp, purpM: purpM };
  };

  // ---------------- 画面用：时刻插值 ----------------
  Model.prototype.profileAt = function (minute) {
    const h = minute / 60 - 0.5;
    const h0 = Math.floor(h), t = h - h0;
    const a = this.profile[(h0 + 24) % 24], b = this.profile[(h0 + 25) % 24];
    return a + (b - a) * t;
  };
  Model.prototype.weights = function (minute) {
    const m = ((minute % 1440) + 1440) % 1440;
    const hr = Math.floor(m / 60);
    const p0 = this.hourPeriod[hr];
    const frac = (m % 60) / 60;
    let p1 = p0, w1 = 0;
    if (frac > 0.75) { const pn = this.hourPeriod[(hr + 1) % 24]; if (pn !== p0) { p1 = pn; w1 = (frac - 0.75) / 0.5; } }
    else if (frac < 0.25) { const pp = this.hourPeriod[(hr + 23) % 24]; if (pp !== p0) { p1 = pp; w1 = (0.25 - frac) / 0.5; } }
    const prof = this.profileAt(m);
    const w0 = 1 - w1;
    return { p0: p0, w0: w0, s0: prof / this.pMean[p0], p1: p1, w1: w1, s1: prof / this.pMean[p1], svc: (m >= 360 || m < 5) ? 1 : 0, prof: prof };
  };
  Model.prototype.arcVolAt = function (a, W) {
    const live=this.resultsFor(this.dayType),P0=live.per[W.p0],P1=live.per[W.p1];
    return P0.arcVol[a] * W.w0 * W.s0 + P1.arcVol[a] * W.w1 * W.s1;
  };
  Model.prototype.arcRatioAt = function (a, W) {
    const v = this.arcVolAt(a, W), x = v / this.cap(a);
    return Math.min(8, 1 + CFG.road.bprA * x * x * x * x);
  };
  Model.prototype.cityCongAt = function (W) {
    const road = this.road; let num = 0, den = 0;
    this.ensureBusLane();
    for (let a = 0; a < road.nA; a++) {
      const v = this.arcVolAt(a, W); if (v <= 0) continue;
      const x = v / this.cap(a);
      num += v * road.arcLen[a] * Math.min(8, 1 + CFG.road.bprA * x * x * x * x); den += v * road.arcLen[a];
    }
    return den > 0 ? num / den : 1;
  };
  // 国铁运营权的固定班次（列/小时/方向）：有 railFreq 的交路不受配车与客流影响，按合同班次运行。
  Model.railFrequency = (rt, p) => rt && rt.railFreq != null ? rt.railFreq : undefined;
  // 线路最低服务水平（列/小时）：车站越多、站距越小的城区线越密，站距大的郊区线较疏；非环线保证至少 2 列车在线运行
  Model.serviceFloor = function (rt, p) {
    const mc = CFG.metro;
    if (!rt) return mc.fMin[p];
    const ns = rt.stIdx.length, sp = rt.lenM / 1000 / Math.max(1, rt.loop ? ns : ns - 1);
    const fs = U.clamp(1.5 - 0.35 * sp, 0.7, 1.3);          // 平均站距 1 km → 1.15；2.3 km 以上 → 0.7
    const fn = U.clamp(0.82 + ns / 45, 0.85, 1.3);          // 8 站 → 1.0；22 站以上 → 1.3
    let f = mc.fMin[p] * fs * fn;
    if (!rt.loop && rt.cycleSec > 0) f = Math.max(f, 2 * 3600 / rt.cycleSec);
    return Math.min(f, mc.fMax);
  };
  // dir：环线的方向（0 / 1，v2.5 两个方向的列车数可以不同）；不传时为两个方向的平均
  Model.prototype.freqAt = function (r, W, dir) {
    if (!this.net || !W.svc) return 0;
    const a = this.live.per[W.p0], b = this.live.per[W.p1];
    if (dir != null && a.freqDir && b.freqDir && a.freqDir.length === 2 * this.net.R) return a.freqDir[2 * r + dir] * W.w0 + b.freqDir[2 * r + dir] * W.w1;
    return a.freq[r] * W.w0 + b.freq[r] * W.w1;
  };
  // ---------------- 车队（v2.5，fleet.js） ----------------
  // fleetSource(net) 返回该线网各路线的车队计划（投入的列车、平均定员与编组、运营成本系数、手动设定），没有则按自动配车
  Model.prototype.fleetOf = function (net) { return this.fleetSource && net && net.C ? this.fleetSource(net) : null; };
  // 路线每列车的平均定员（有车队时按配属列车，否则按编组上限 × 默认定员）
  Model.prototype.capOf = function (r, net) { net = net || this.net; const pl = this.fleetOf(net), fp = pl && pl[r]; return fp ? fp.cap : (net && net.C.routes[r] ? net.C.routes[r].cap : 1); };
  // 区间 q（rideEdge 下标：偶数正向、奇数反向）的发车频率
  Model.dirFreq = function (P, net, r, q) { const rt = net.C.routes[r]; return P.freqDir && P.freqDir.length === 2 * net.R ? P.freqDir[2 * r + (rt.loop ? (q & 1) : 0)] : P.freq[r]; };
  // 路线的候车频率（0 表示本时段没有列车）。环线两个方向共用一个上车环节，P.freq 是两向平均；只开一个方向时按在跑的方向算，不被停运方向拉低一半
  Model.boardFreq = function (P, net, r) {
    if (!net.C.routes[r].loop || !P.freqDir || P.freqDir.length !== 2 * net.R) return P.freq[r];
    const a = P.freqDir[2 * r], b = P.freqDir[2 * r + 1];
    return a > 0 && b > 0 ? P.freq[r] : Math.max(a, b);
  };
  // 区间满载率（画面用）：没有列车运行的区间没有运力，不算满载
  Model.sectionLF = function (load, f, cap) { const c = f * cap; return c >= 1 ? (load || 0) / c : 0; };
  // 车队变化（购买、调拨、出售、手动设定）后立即按新的列车数重算各时段频率与运营费用，不等下个月的交通求解；
  // 所需频率（needDir）沿用上次求解结果，客流分配在下次求解时随之调整
  Model.prototype.applyFleet = function () {
    const net = this.net; if (!net || !net.R) return;
    const plan = this.fleetOf(net), mc = CFG.metro; if (!plan) return;
    const sets = [this.ctxs.wd.per, this.ctxs.we.per]; if (this.results) sets.push(this.results.wd.per, this.results.we.per);
    for (const per of sets) for (let p = 0; p < per.length; p++) {
      const P = per[p]; if (!P || !P.freq || P.freq.length !== net.R || !P.freqDir || P.freqDir.length !== 2 * net.R) continue;
      let flipped = false;
      for (let r = 0; r < net.R; r++) {
        const rt = net.C.routes[r], fp = plan[r]; if (!fp) continue;
        const per1 = 3600 / Math.max(60, rt.cycleSec), nd = rt.loop ? 2 : 1;
        for (let d = 0; d < nd; d++) {
          const k = 2 * r + d, f = fp.manual ? Math.min(mc.fMax, Math.min(fp.manual[d][p], fp.avail[d]) * per1) : Math.min(P.needDir[k] || P.freqDir[k] || Model.serviceFloor(rt, p), mc.fMax, fp.avail[d] * per1);
          if ((P.freqDir[k] > 0) !== (f > 0)) flipped = true;
          P.freqDir[k] = f; if (nd === 1) P.freqDir[k + 1] = f;
        }
        P.freq[r] = nd === 2 ? (P.freqDir[2 * r] + P.freqDir[2 * r + 1]) / 2 : P.freqDir[2 * r];
      }
      // 有路线在这一时段开行或停运：可走的线网变了，旧的收敛状态作废，下面的后台求解要重新分配这一时段的客流（只调整列车数时不重算）
      if (flipped && P.solveSignature) { P.solveSteps = 0; P.quiet = 0; P.stable = false; }
    }
    if (!this.solving && !this.refreshing && this.ctxs.wd.per.every(function (P) { return P.stats; })) this.computeDaily();
    this.version++;
    if (this.settled) this.wake(1);   // 后台求解一轮（只处理上面作废了收敛状态的时段），让客流离开停运的路线或回到恢复开行的路线
  };
  Model.prototype.stFlowAt = function (s, W, kind) {
    const P0 = this.live.per[W.p0], P1 = this.live.per[W.p1];
    const k = kind || 'stIn';
    return (P0[k][s] * W.w0 * W.s0 + P1[k][s] * W.w1 * W.s1) * W.svc;
  };
  Model.prototype.edgeLoadAt = function (e, W) {
    const P0 = this.live.per[W.p0], P1 = this.live.per[W.p1];
    return (P0.load[e] * W.w0 * W.s0 + P1.load[e] * W.w1 * W.s1) * W.svc;
  };

  // 任务、开通效果和图层共用同一批已发布结果。
  Model.prototype.zoneTraffic=function(z){
    const P=this.resultsFor('wd').per[0],trips=P.zTrips[z]||0,metro=P.zMetro[z]||0;
    return{trips,metro,car:Math.max(0,trips-metro),carShare:trips>0?1-metro/trips:1};
  };
  Model.prototype.zoneOpportunity=function(z){
    const net=this.net,acc=net&&net.acc,od=this.od;if(!acc||!od||!this.trafficReady())return 0;
    // 只承诺现有可步行接入且已连通的地铁网络能服务的那部分需求，不把过境车流全算成本地可替代出行。
    if(!this._opportunity||this._opportunity.net!==net){
      const roots=Array.from({length:net.N},(_,i)=>i),find=i=>{while(roots[i]!==i)i=roots[i];return i;};
      for(const r of net.C.routes)for(const st of r.stIdx)roots[find(st)]=find(r.stIdx[0]);
      for(const tr of acc.transfers)roots[find(tr.a)]=find(tr.b);
      this._opportunity={net,roots:roots.map(find)};
    }
    const lo=acc.zl[z];if(!lo)return 0;const connected=new Set(lo.map(a=>this._opportunity.roots[a.s]));let eligible=0;
    for(let k=od.start[z];k<od.start[z+1];k++){
      const d=od.dest[k],ld=acc.zl[d];if(!ld||!ld.some(a=>connected.has(this._opportunity.roots[a.s])))continue;
      let flow=0;for(let p=0;p<NPK;p++)flow+=(od.t[p][k]||0)*CFG.trips.split.wd[PK[p]].o[0]/this.pHours[0];
      eligible+=flow*(acc.zCov[z]||0)*(acc.zCov[d]||0);
    }
    return Math.max(0,eligible-this.zoneTraffic(z).metro);
  };
  Model.congestionLevel=function(r){return r<1.15?0:r<1.35?1:r<1.6?2:3;};
  Model.congestionNames=['畅通','缓行','拥堵','严重拥堵'];

  // ---------------- 建设前预测 ----------------
  // 基于同一城市状态与票价，比较当前网络与草案网络（均从当前运行状态热启动，迭代次数相同）；工作日与周末分别计算
  Model.prototype.predict = function (draftC, affectedLineIds, done, comparisonC) {
    const self = this;
    const gen = (function* () {
      const result = { conditions: { year: self.year, fare: Object.assign({}, self.fare) }, progress: 0 };
      self.predState = result;
      const baseNet = comparisonC?self.buildMetro(comparisonC):self.net;
      if (comparisonC) yield;   // 两次建网分在两帧（v2.3：大型线网每次约百毫秒，合在一帧是明显的长帧）
      const draftNet = self.buildMetro(draftC);
      yield;
      // 一个时段的预测（各时段互不依赖，交给时段流水线交错执行；进度按完成的迭代次数计）
      const ITS = [6, 4, 6, 3], nets = { base: baseNet, draft: draftNet }, out = { base: { wd: [], we: [] }, draft: { wd: [], we: [] } };
      let itDone = 0;
      const runOne = function* (job, buf) {
        const net = nets[job[0]], dt = job[1], p = job[2];
        const L = self.ctxs[dt].per[p];
        const P = {
          arcVol: Float32Array.from(L.arcVol), arcTime: Float32Array.from(L.arcTime), skimT: Float32Array.from(L.skimT), skimK: Float32Array.from(L.skimK), skimLay: L.skimLay,
          desTot: new Float32Array(self.B * self.B), desMetro: new Float32Array(self.B * self.B), zTrips: new Float32Array(self.Z), zMetro: new Float32Array(self.Z), zAccess: new Float32Array(self.Z),
          stats: null, demandTotal:L.demandTotal, iters: Math.max(1, L.iters), dt: dt,
        };
        self.allocStatArrays(P);
        self.initMetroPer(P, net, p, L, self.net);
        for (let it = 0; it < ITS[p]; it++) {
          yield* self.iterate(net, P, p, { noSmooth: true, metroLam: it === 0 ? 0.7 : 0.6, buf: buf, pred: true });
          result.progress = ++itDone / itTotal;
          if(P.stable){itDone+=ITS[p]-it-1;result.progress=itDone/itTotal;break;}
        }
        // 仅保留结果所需
        return { stable:P.stable, stats: P.stats, freq: P.freq, freqDir: P.freqDir, load: P.load, stIn: P.stIn, stOut: P.stOut, stXfer: P.stXfer, arcVol: p === 0 ? P.arcVol : null, arcTime: p === 0 ? P.arcTime : null,
          fIn: P.fIn, fInM: P.fInM, fOut: P.fOut, fOutM: P.fOutM, fP: P.fP, zDest: P.zDest, zDestM: P.zDestM, zTrips: P.zTrips, zMetro: P.zMetro };
      };
      const jobs = [];
      for (const k of baseNet ? ['base', 'draft'] : ['draft']) for (const dt of DT) for (let p = 0; p < NP; p++) jobs.push([k, dt, p]);
      const itTotal = jobs.reduce(function (s, j) { return s + ITS[j[2]]; }, 0);
      result.progress = 0;
      yield* self.pipeline(jobs, runOne, function (j, per) { out[j[0]][j[1]][j[2]] = per; }, true);
      result.stable=Object.values(out).every(group=>DT.every(dt=>group[dt].every(P=>P.stable)));
      const base = baseNet ? out.base : null;
      const draft = out.draft;
      const empty = function () { return self.aggregate([0, 1, 2, 3].map(function () { return null; }), null); };
      const B = base ? { wd: self.aggregate(base.wd, baseNet), we: self.aggregate(base.we, baseNet) } : { wd: empty(), we: empty() };
      const Dr = { wd: self.aggregate(draft.wd, draftNet), we: self.aggregate(draft.we, draftNet) };
      result.base = self.weekAvg(B.wd, B.we, baseNet); result.draft = self.weekAvg(Dr.wd, Dr.we, draftNet);
      // Starry 社区版：建设前后的沿线噪声暴露人数（隔音屏、改地下都会反映在这里）
      if (CM.Noise) result.noise = {
        before: base ? CM.Noise.assess(self, baseNet.C, base.wd, base.we).people : 0,
        after: CM.Noise.assess(self, draftNet.C, draft.wd, draft.we).people,
      };
      result.wk = { base: B.wd, draft: Dr.wd }; result.we = { base: B.we, draft: Dr.we };
      // 出行目的：地铁出行（人次/日），工作日与周末
      result.purpose = PK.map(function (k, q) { return { key: k, wd0: B.wd[MKEY[q]] || 0, wd1: Dr.wd[MKEY[q]] || 0, we0: B.we[MKEY[q]] || 0, we1: Dr.we[MKEY[q]] || 0, tot: Dr.wd[TKEY[q]] || 0 }; });
      result.induced = { wd: Dr.wd.indM || 0, we: Dr.we.indM || 0, wd0: B.wd.indM || 0, we0: B.we.indM || 0 };
      // 重要设施：乘地铁到达与离开（人次/日）的变化
      const facM = function (per) {
        const F = self.fn.F, out = new Float32Array(F), all = new Float32Array(F);
        if (!per) return { m: out, all: all };
        for (let p = 0; p < NP; p++) { const P = per[p], h = self.pHours[p], hm = h * (p === 3 ? 0.9 : 1); if (!P.fIn || P.fIn.length !== F) continue; for (let k = 0; k < F; k++) { out[k] += (P.fInM[k] + P.fOutM[k]) * hm; all[k] += (P.fIn[k] + P.fOut[k]) * h; } }
        return { m: out, all: all };
      };
      const fb = { wd: facM(base && base.wd), we: facM(base && base.we) }, fd = { wd: facM(draft.wd), we: facM(draft.we) };
      result.fac = [];
      self.fn.list.forEach(function (f, k) {
        const dw = fd.wd.m[k] - fb.wd.m[k], de = fd.we.m[k] - fb.we.m[k];
        if (Math.abs(dw) < 50 && Math.abs(de) < 50) return;
        result.fac.push({ id: f.id, name: f.name, t: f.t, wd0: fb.wd.m[k], wd1: fd.wd.m[k], we0: fb.we.m[k], we1: fd.we.m[k], allWd: fd.wd.all[k], allWe: fd.we.all[k] });
      });
      result.fac.sort(function (a, b) { return Math.max(Math.abs(b.wd1 - b.wd0), Math.abs(b.we1 - b.we0)) - Math.max(Math.abs(a.wd1 - a.wd0), Math.abs(a.we1 - a.we0)); });
      // 新线客流：受影响线路的日上车人次（周平均）
      const W = CFG.trips.weekWeights;
      const lineBoard = function (perSet, net) {
        const m = new Map();
        if (!perSet || !net) return m;
        for (const dt of DT) {
          const per = perSet[dt], wt = W[dt];
          for (let p = 0; p < NP; p++) {
            const h = self.pHours[p] * (p === 3 ? 0.9 : 1);
            for (let r = 0; r < net.R; r++) {
              const lid = net.C.routes[r].lineId;
              let s = 0; const be = net.boardEdge[r];
              for (let q = 0; q < be.length; q++) s += per[p].load[be[q]];
              m.set(lid, (m.get(lid) || 0) + s * h * wt);
            }
          }
        }
        return m;
      };
      const lb0 = lineBoard(base, baseNet), lb1 = lineBoard(draft, draftNet);
      result.lines = [];
      for (const lid of affectedLineIds) {
        const ln = draftC.net.lines[lid];
        result.lines.push({ id: lid, name: ln ? ln.name : '（已拆除）', color: ln ? ln.color : '#999', before: lb0.get(lid) || 0, after: lb1.get(lid) || 0 });
      }
      // 既有线的分流：草案未改动但客流受明显影响的既有线（变化超过 max(200, 2%)），减少最多的排前
      const affSet = new Set(affectedLineIds), others = [];
      new Set(Array.from(lb0.keys()).concat(Array.from(lb1.keys()))).forEach(function (lid) {
        if (affSet.has(lid)) return;
        const b = lb0.get(lid) || 0, a = lb1.get(lid) || 0;
        if (Math.abs(a - b) < Math.max(200, b * 0.02)) return;
        const ln = draftC.net.lines[lid] || (baseNet && baseNet.C && baseNet.C.net && baseNet.C.net.lines[lid]);
        others.push({ id: lid, name: ln ? ln.name : '（已拆除）', color: ln ? ln.color : '#999', before: b, after: a, other: true });
      });
      others.sort(function (x, y) { return (x.after - x.before) - (y.after - y.before); });
      result.existingLines = others.slice(0, 8);
      // 建设效果归因（v2.3，impact.js）：受影响线路各站的日客流（周平均，进出站 + 换乘）与工作日早高峰最大满载率
      const stFlow = function (perSet, net) {
        if (!perSet || !net) return null;
        const a = self.stationDaily(perSet.wd, net), b = self.stationDaily(perSet.we, net), out = new Float32Array(net.N);
        for (let s = 0; s < net.N; s++) out[s] = (a.inn[s] + a.out[s] + a.xfer[s]) * W.wd + (b.inn[s] + b.out[s] + b.xfer[s]) * W.we;
        return out;
      };
      const sf1 = stFlow(draft, draftNet), sf0 = stFlow(base, baseNet), seenSt = new Set();
      result.stations = []; result.lineLF = [];
      for (const lid of affectedLineIds) {
        const tp = draftC.topo && draftC.topo.get(lid); if (!tp || !tp.routes.length) continue;
        for (const rt of tp.routes) for (const sid of rt.st) {
          if (seenSt.has(sid)) continue; seenSt.add(sid);
          const k1 = draftC.sIndex.get(sid), k0 = baseNet ? baseNet.C.sIndex.get(sid) : undefined, s = draftC.net.stations[sid];
          if (k1 === undefined || !s) continue;
          result.stations.push({ id: sid, line: lid, name: s.name, x: s.x, y: s.y, size: s.size, flow: sf1[k1] || 0, flow0: k0 !== undefined && sf0 ? sf0[k0] || 0 : 0, end: tp.adj.get(sid).length === 1 });
        }
      }
      if (draftNet.R) {
        const am = draft.wd[0];
        for (let r = 0; r < draftNet.R; r++) {
          const rt = draftNet.C.routes[r]; if (affectedLineIds.indexOf(rt.lineId) < 0) continue;
          const re = draftNet.rideEdge[r]; let mx = 0;
          for (let q = 0; q < re.length; q++) if (am.load[re[q]] > mx) mx = am.load[re[q]];
          result.lineLF.push({ id: rt.lineId, label: rt.label, lf: mx / Math.max(1, am.freq[r] * self.capOf(r, draftNet)), km: rt.lenM / 1000 });
        }
      }
      const aCross = self.surfaceRoadImpact(baseNet).links, bCross = self.surfaceRoadImpact(draftNet).links;
      result.surfaceCrossings = { added: 0, removed: 0 };
      for (const [id, hit] of bCross) if (hit.delay > ((aCross.get(id) && aCross.get(id).delay) || 0)) result.surfaceCrossings.added++;
      for (const [id, hit] of aCross) if (hit.delay > ((bCross.get(id) && bCross.get(id).delay) || 0)) result.surfaceCrossings.removed++;
      // 道路变化：工作日早高峰按道路名汇总
      if (base) {
        const road = self.road, byName = new Map();
        const v0 = base.wd[0].arcVol, v1 = draft.wd[0].arcVol;
        for (const L of road.links) {
          if (!L.name || L.cls < 3) continue;
          for (let d = 0; d < 2; d++) {
            const a = 2 * L.id + d;
            const e = byName.get(L.name) || { n0: 0, n1: 0, d0: 0, d1: 0, vkt0: 0, top: -1, pt: null };
            const x0 = base.wd[0].arcTime[a] / road.arcT0[a], x1 = draft.wd[0].arcTime[a] / road.arcT0[a];
            e.n0 += v0[a] * L.lenM * x0; e.d0 += v0[a] * L.lenM; e.n1 += v1[a] * L.lenM * x1; e.d1 += v1[a] * L.lenM; e.vkt0 += v0[a] * L.lenM;
            // 最拥堵路段的位置（归因：拥堵道路离新线多远）
            const hot = v0[a] * L.lenM * Math.max(0, x0 - 1); if (hot > e.top) { e.top = hot; e.pt = L.pts[Math.floor(L.pts.length / 2)]; }
            byName.set(L.name, e);
          }
        }
        const roads = [];
        byName.forEach(function (e, nid) {
          if (e.d0 <= 0 || !self.city.roadNames[nid]) return;
          const vc0 = e.n0 / e.d0, vc1 = e.d1 > 0 ? e.n1 / e.d1 : 0;
          roads.push({ name: self.city.roadNames[nid], vc0: vc0, vc1: vc1, delta: vc1 - vc0, w: e.vkt0, x: e.pt ? +e.pt[0].toFixed(2) : null, y: e.pt ? +e.pt[1].toFixed(2) : null });
        });
        // 早高峰最拥堵的主要道路（按拥堵车公里排序），供建设效果归因判断新线是否分流到拥堵走廊
        result.hot = roads.filter(function (r) { return r.vc0 >= 1.25 && r.x != null; }).sort(function (a, b) { return b.w * (b.vc0 - 1) - a.w * (a.vc0 - 1); }).slice(0, 4)
          .map(function (r) { return { name: r.name, vc0: r.vc0, vc1: r.vc1, x: r.x, y: r.y }; });
        roads.sort(function (a, b) { return a.delta - b.delta; });
        result.roads = roads.filter(function (r) { return r.delta < -0.004; }).slice(0, 5);
        result.roadsWorse = roads.filter(function (r) { return r.delta > 0.004; }).sort(function (a, b) { return b.delta - a.delta; }).slice(0, 3);
      } else { result.roads = []; result.roadsWorse = []; result.hot = []; }
      // 有效性
      result.valid = draftNet.R > 0 && result.draft.metro > 1;
      if (!result.valid) {
        if (draftNet.R === 0) result.reason = '草案中没有形成可运营的线路（至少需要两座车站和一段轨道）。';
        else {
          let acc = 0; for (let s = 0; s < draftNet.N; s++) acc += draftNet.acc.accessible[s];
          result.reason = acc === 0 ? '车站周边暂无可步行到达的道路，无法形成有效地铁行程。' : '车站覆盖范围内的出行需求很少，暂未形成有效地铁行程。';
        }
      }
      result.progress = 1;
      return result;
    })();
    this.predEpoch = (this.predEpoch || 0) + 1;   // 新的预测开始：之前预测尚未发出的计算块作废
    this.predJob = { gen: gen, done: done };
    return gen;
  };
  Model.prototype.cancelPredict = function () { this.predJob = null; this.predEpoch = (this.predEpoch || 0) + 1; };
})(window.CM);
