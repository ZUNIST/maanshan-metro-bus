'use strict';
// 游戏状态与流程：时钟、日/月结算、跳月/跳年、建设草案、预测与存档序列化
(function (CM) {
  const U = CM.U, CFG = CM.CFG, D = CM.DATA, M = CM.Metro;

  function Game() {
    U.Emitter.call(this);
    this.speed = 0;
    this.pending = null;
    this.jumping = null;
    this.draft = null;
    this.drafts = {};
    this.railConcession = null;   // 国铁运营权合同（v3.17）：{chaoma:{local,express}, ningan:{...}} 或 null
    this.companies = null;        // 多公司运营（玩家总揽）：[{id,name,color}]，默认单公司
    this.coRule = null;           // 跨公司规则：{xfer:0/1/2, fareShare:0/1}
    this.priv = null;             // 私营铁路公司（v3.91）：{base, seq}，公司本身挂在 companies 里（kind:'private'）
    this.events = [];
    this.history = [];
    this.netVersion = 0;
    this.rev = 0;            // 持久状态版本：日结算、建设、票价等变化时递增（时钟另行比较）
    this.favs = { stations: [], lines: [] };
  }
  Game.prototype = Object.create(U.Emitter.prototype);
  CM.Game = Game;
  Game.prototype.touch = function () { this.rev++; };
  // v2.9.6：结算期间的界面事件先缓存，只有完整提交后才发布（失败回滚不会让界面多播一次事件）。
  Game.prototype.emit = function (event, data) {
    if (this._settlementEvents) { this._settlementEvents.push([event, data]); return; }
    // 界面监听器失败不影响模拟或同一事件的其他监听器。
    for (const fn of (this._h[event] || []).slice()) {
      try { fn(data); } catch (error) { console.error('游戏事件处理失败：' + event, error); }
    }
  };

  // 开局与无有效缓存的读档完成四轮交通求解：createGen / restoreGen 交给工作线程流水线（等待时让出 CM.SIM_WAIT），
  // 由载入界面驱动、不阻塞页面；create / restore 为同步版本（主线程求解，结果逐位相同）
  function drain(gen) { for (;;) { const r = gen.next(); if (r.done) return r.value; } }
  const lp = function (p, label) { if (CM.loadProgress) CM.loadProgress(p, label); };
  Game.create = function (opts) { return drain(Game.createGen(opts, true)); };
  Game.restore = function (s) { return drain(Game.restoreGen(s, true)); };
  Game.createGen = function* (opts, sync) {
    const g = new Game();
    let complete=false;
    try {
      g.id = U.uid('g');
      g.mapId = CM.mapId || 'gz';   // 当前地图（CM.useMap 已切换好数据）
      const twin = !opts.tutorial && CM.Twin && CM.Twin.info(g.mapId);
      // v3.49：地图可用 saveName 指定存档默认名（和县 → 「和县」，不再拼年份）
      g.name = opts.name || (D.saveName ? D.saveName : (((twin && twin.title) || D.city || '广州') + ' ' + CFG.START.y));
      g.mode = opts.mode;
      g.seed = opts.seed || (CFG.START.y * 10000 + 101);
      if (opts.tutorial) g.tutorial = { step: 0, done: [], started: Date.now() };
      g.createdAt = Date.now();
      if (CM.Traits) CM.Traits.Arch.attach(g);   // 考古发现（v3.0）：新局没有发现，清掉同一地图上一局的展示加成
      g.clock = Object.assign({}, CFG.START);
      if (CM.applyMoneyEra) CM.applyMoneyEra(g.clock.y, g.clock.m);   // 货币时期（巴黎）：显示货币随日期
      g.city = new CM.City(); CM.StationPolicy?.init(g);
      const mayAdvance = !opts.tutorial && (opts.mode === 'free' || opts.twinPartner);
      const pre = mayAdvance && opts.startYear && Math.round(opts.startYear) > CFG.START.y;
      lp(0.06, '准备地图');
      yield* g.city.generateGen(g.seed, g.clock.y);
      lp(0.70, '生成城市与道路');
      lp(0.72, '准备交通模型');
      // v4.28：模型构造里原本同步跑一遍需求表（cz27 实测 3.45 s，手机上是这个数的两三倍）——
      // 它是「客流」不是「画面」，所以先跳过（deferDemand），交给进城后的后台作业分片补（solveGen 见 demandDirty 会自己重建）。
      // 只有下过交通缓存（__trafficState）的局例外：缓存恢复要用到设施表与 OD，这两样必须先有。
      const deferIntent = !sync && !pre && !opts.twinPartner && !twin && !!opts.deferSolve;
      g.model = new CM.Model(g.city, deferIntent ? { deferDemand: true } : undefined);
      if (deferIntent) {
        g.model.buildZones();
        if (opts.__trafficState) g.model.buildDemand(); else g.model.demandDirty = true;
      }
      g.model.habitAge = Game.habitAge(g);
      g.model.setYear(g.clock.y);
      g.model.setDayType(CM.Model.dayType(g.clock.y, g.clock.m, g.clock.d));
      g.traffic = { v: CFG.TRAFFIC_MODEL };
      g.net = M.empty();
      if (CM.Companies) CM.Companies.ensure(g);
      g.mapInit = buildInitialNetwork(g);   // 开局既有地铁（东京 1950 年等），只在新建时生成一次，随存档保存
      if (CM.RailConcessions && CM.RailConcessions.syncHistorical) CM.RailConcessions.syncHistorical(g, true);
      g.compiled = CM.RailConcessions.compile(g.net, g);
      g.model.setNetwork(g.compiled);
      lp(0.74, '建立交通模型');
      g.econ = new CM.Economy(g.mode, g.clock.y, g.clock.m);
      g.econ.stationPolicy = g.stationPolicy;
      if (CM.Guangfo) CM.Guangfo.seed(g.econ);
      if (CM.Finance && CM.Finance.migrate) CM.Finance.migrate(g);
      g.model.fare = g.econ.fare; g.model.crossFee = g.econ.cross;
      g.model.fareTram = g.econ.fareTram;
      g.model.fareBus = g.econ.fareBus;
      g.tasks = new CM.Tasks();
      const solveRounds = opts.twinPartner ? 1 : 4;
      const cacheHit = !sync && !pre && !opts.twinPartner && opts.__trafficState && CM.TrafficCache && CM.TrafficCache.restore(g, opts.__trafficState);
      // v4.26：大地图（滁州全域 49 万格这类）开局只做一轮求解，其余交给后台补（wake(4)，已排在下一批）。
      // 一轮已经把各时段的路线选择算出来，第二轮只是收敛得更平滑；实测 cz27 进图时主线程为等这次求解
      // 空转约 22 秒（2273 次 10 ms 轮询），砍掉一轮直接省一半进图时间，客流在开局后几秒内补齐。
      const bigMap = g.city.N >= 250000;
      // v4.28：把「出图」和「算账」拆开。求解居民出行是进图最贵的一段（大图三秒上下），但它产出的
      // 只是客流统计，不是画面 —— 先让玩家看到城市与既有线网（可以立刻拖动、量距离、规划线路），
      // 求解交给载入结束后的后台作业补完再挂上（见 main.js beginSolveJob）。这样进图时间只与几何相关，
      // 不再押在「线程池这一版起不起得来」上，也就不会出现好了又差。
      const deferSolve = !sync && !pre && !cacheHit && !opts.twinPartner && !twin && !!opts.deferSolve;
      if (!cacheHit && !deferSolve) {
        g.model.onSolveProgress = function (f) { lp(0.74 + (pre ? 0.08 : 0.22) * f, '计算居民出行'); };
        try {
          if (sync) g.model.solveNow(solveRounds);
          else if (!pre && !opts.twinPartner) { yield* g.model.solveGen(bigMap ? 1 : 2); g.model.wake(4); }
          else yield* g.model.solveGen(solveRounds);
        } finally { g.model.onSolveProgress = null; }
      }
      if (deferSolve) { g.simPending = { rounds: bigMap ? 1 : 2, wake: 4, key: opts.__trafficKey || null }; lp(0.96, '先交出画面，客流后台推算'); }
      if (!sync && !pre && !cacheHit && !deferSolve && opts.__trafficKey && CM.TrafficCache) CM.TrafficCache.track(g, opts.__trafficKey);
      g.econ.startMonth(g.clock.y, g.clock.m);
      const e0 = D.events && D.events[0];
      if (e0) g.logEvent({ tag: e0.tag || '史实', title: e0.title, desc: e0.desc });
      g.firedEvents = { 0: 1 };
      g.tasks.monthly(g).forEach(function (o) { g.logTask(o); });
      // 城市经济：真实城市开局即接入（教程不启用）；开局当月已发生的经济事件一并记录
      if (CM.Macro) for (const x of CM.Macro.create(g) || []) g.logMacroEvent(x);
      g.recordHistory();
      if (CM.Eras) { const er = CM.Eras.month(g); if (er) g.logEra(er, false); }
      // 自由建造选项（v2.2）：解锁全图（未开放区域也可建设，城市仍按历史开放与发展）；自定义起始年份（先按默认开局年份生成，
      // 再逐月快速推演到所选年份的 1 月，见 prehistoryGen）
      g.unlockAll = opts.mode === 'free' && !opts.tutorial && !!opts.unlockAll; g.city.unlockAll = g.unlockAll;
      const sy = mayAdvance && opts.startYear ? U.clamp(Math.round(opts.startYear), CFG.START.y, CFG.growth.histEnd || 2020) : 0;
      if (sy > CFG.START.y) yield* g.prehistoryGen(sy, sync, opts.onProgress);
      if (CM.BgNet) CM.BgNet.noteBase(g);
      if (CM.Eras) CM.Eras.ensureBases(g);   // 城市发展对比基准：本局开始规划时（v2.2 阶段可视化）
      if (CM.Milestones) CM.Milestones.onStart(g);
      CM.Urban?.init?.(g);
      if (twin && !opts.twinPartner && CM.Twin) yield* CM.Twin.attachGen(g, sync);
      complete=true;
      return g;
    } finally {
      if(!complete&&g.model){
        g.model.retired=true;
        g.model.cancelPredict();
        if(CM.CarPool)CM.CarPool.pump();
        if(CM.OdPool)CM.OdPool.pump();
      }
    }
  };

  // 开局时已运营的真实地铁：直接属于玩家，不收取历史建设费；之后正常产生运营费用与票款，可改造、扩建或拆除
  function buildInitialNetwork(g) {
    const IN = D.initialNetwork; if (!IN) return null;
    const net = g.net, city = g.city, desc = [], byName = {};
    // 多公司（v5.2，京阪神）：剧本声明若干运营主体，线路用 co 键归属。真实同站换乘靠「同名 + 同址」共用一座车站，
    // 跨公司换乘的时间代价由公司对四档协议决定（直通 0 / 一票 2.5 / 出站 8 / 不通 18 分钟，见 companies.js）。
    const coId = {};
    if (IN.companies && IN.companies.length && CM.Companies) {
      g.companies = IN.companies.map(function (c, i) { return { id: i, name: c.name, short: c.short || '', color: c.color, kind: c.kind }; });
      IN.companies.forEach(function (c, i) { coId[c.key] = i; });
      // v5.30：私铁是真正的私营运营主体（有自有资本金、参与月度分账、可被收购国有化）；
      // JR 与三家市营地下铁是「既有铁路」，不参与私营财务循环。开局按线路规模给私铁备一笔资本金，
      // 免得老牌私铁刚开局就因为首月折旧显示资不抵债。
      const lineN = {};
      for (const L of IN.lines) { const coK = L.co != null ? L.co : L.coKey; if (coK != null) lineN[coK] = (lineN[coK] || 0) + 1; }
      for (const c of g.companies) {
        if (c.kind !== 'private' && c.kind !== 'state_rail') continue;
        const spec = IN.companies[c.id] || {};
        const n = lineN[spec.key] || 1;
        c.style = spec.style || c.style || 'trunk';
        c.legacy = true;      // 剧本自带的既有私铁/国铁：老牌运营主体，不领中央财政交通专项支援
        const initCash = Number.isFinite(spec.cash) ? spec.cash : (60000 + 28000 * n);
        c.fin = { cash: initCash, built: n, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, divRecv: 0, divRecvMonth: 0 };
        const pct = Number.isFinite(spec.govPct) ? U.clamp(Math.round(spec.govPct * 100) / 100, 0, 100) : 0;
        const holders = [];
        if (Array.isArray(spec.holders)) {
          for (const h of spec.holders) {
            if (h && h.key != null && coId[h.key] != null && coId[h.key] !== c.id && h.pct > 0) {
              holders.push({ coId: coId[h.key], pct: Math.round(h.pct * 100) / 100 });
            }
          }
        }
        if (Number.isFinite(spec.govPct) || holders.length) {
          c.equity = { govPct: pct, invested: 0, divTotal: 0, l2Unlocked: c.kind === 'state_rail' ? pct > 25 : false, l1Boost: 0, holders: holders };
        }
      }
      if (!g.coRule) g.coRule = { xfer: 1, fareShare: 0, boardWeight: 0.3 };
      if (IN.coRule) Object.assign(g.coRule, IN.coRule);
      if (IN.coTier) {
        g.coRule.pairs = {};
        for (const t of IN.coTier) {
          const a = coId[t[0]], b = coId[t[1]];
          if (a != null && b != null) g.coRule.pairs[CM.Companies.pairKey(a, b)] = t[2];
        }
      }
      CM.Companies.ensure(g);
    }
    for (const L of IN.lines) {
      const lid = M.newLine(net, L.name || undefined, L.sys || undefined);
      if (L.color) net.lines[lid].color = L.color;
      if (L.name) net.lines[lid].name = L.name;
      if (L.speed) net.lines[lid].speed = L.speed;
      if (L.grade) net.lines[lid].grade = L.grade;
      if (L.model) net.lines[lid].model0 = L.model;   // 开局列车的车型
      if (L.railway) net.lines[lid].railway = true;   // 既有国铁/城际干线（v5.57）：沿背景铁路走廊铺设，不按地铁平交规则校验
      // 剧本里既有线的运营主体可写 co（公司 key，如 data_jd/data_sl），也可写 coKey（和州剧本）；
      // 两者都必须映射到公司索引，否则会静默落到首个公司（和州通江铁路曾因此被算作和州捷运而非国铁）。
      const coRef = L.co != null ? L.co : L.coKey;
      if (coRef != null && coId[coRef] != null) {       // 归属到现实里的运营主体（私铁 / 市营 / JR）
        net.lines[lid].coId = coId[coRef];
        net.lines[lid].coHist = [[0, coId[coRef]]];
      }
      let prev = null, prevRaw = null, first = null, count = 0;
      const lineCo = net.lines[lid].coId != null ? net.lines[lid].coId : 0;
      const isThruCo = function (a, b) {
        if (a === b) return true;
        if (!g.companies || !CM.Companies || !CM.Companies.agreementTier) return false;
        return CM.Companies.agreementTier(g, a, b) === 0;
      };
      // st[5]：这一站与到这一站的区间的建设方式
      // 同名且同址才合并为同一座车站：同公司或直通运转 <= 0.60 格（150m），非直通跨公司 <= 0.56 格（140m）。
      // 超过约 150m 的独立站体（如京都站 JR/乌丸、长居 JR/御堂筋、本町 御堂筋/中央等）保留为两座车站，
      // 不把主干线强行拉歪；同公司近邻拆分站自动补建既有换乘通道，跨公司则走站外步行换乘。
      const sameSite = function (sid, x, y) {
        const s = net.stations[sid];
        if (!s) return false;
        const lineLight = M.isLight(net.lines[lid]);
        const lineSys = M.systemId(net.lines[lid]);
        const scaleK = 250 / (CFG.CELL_M || 250);
        // 剧本可选：同一枢纽（如和州通江铁路与捷运共用的天门港站）允许跨制式共用同一座车站，
        // 仅限几乎完全重合（≤0.15 格）的同名站，避免把相邻但不同的地铁站与国铁站误并。
        const shareCrossSys = !!IN.shareSameSiteAcrossSystems && U.dist(s.x, s.y, x, y) <= 0.15;
        let maxD = 0.56 * scaleK;
        if (!g.companies) {
          for (const lid0 of M.stationLines(net, sid)) {
            const L0 = net.lines[lid0];
            if (!L0) continue;
            if (M.isLight(L0) !== lineLight || M.systemId(L0) !== lineSys) { if (shareCrossSys) continue; return false; }
          }
          maxD = 0.60 * scaleK;
        } else {
          for (const lid0 of M.stationLines(net, sid)) {
            const L0 = net.lines[lid0];
            if (!L0) continue;
            if (M.isLight(L0) !== lineLight || M.systemId(L0) !== lineSys) { if (shareCrossSys) continue; return false; }
            const c0 = L0.coId != null ? L0.coId : 0;
            if (isThruCo(c0, lineCo)) maxD = 0.60 * scaleK;
          }
        }
        return U.dist(s.x, s.y, x, y) <= Math.max(0.28, maxD);
      };
      const stationOf = function (st) {
        let sid = 0;
        const list = byName[st[0]];
        if (list) for (const id of list) if (sameSite(id, st[1], st[2])) { sid = id; break; }
        if (!sid) {
          sid = M.addStation(net, st[1], st[2], { size: st[3] || L.size || 'M', type: st[5] || L.type || 'underground' }, city);
          const s = net.stations[sid]; s.name = st[0]; s.built = [st[4] || L.year || CFG.START.y, 1]; s.site = [s.x, s.y]; s.inherited = true;
          if (list) list.push(sid); else byName[st[0]] = [sid];
          count++;
        }
        return sid;
      };
      const cleanInitSegPts = function (sidA, rawA, sidB, rawB, rawPts) {
        if (!rawPts || !rawPts.length) return [];
        const A = net.stations[sidA], B = net.stations[sidB];
        const chord = U.dist(A.x, A.y, B.x, B.y);
        const shiftA = rawA ? U.dist(A.x, A.y, rawA[0], rawA[1]) : 0;
        const shiftB = rawB ? U.dist(B.x, B.y, rawB[0], rawB[1]) : 0;
        const padA = Math.min(chord * 0.35, Math.max(0.42, shiftA + 0.35));
        const padB = Math.min(chord * 0.35, Math.max(0.42, shiftB + 0.35));
        const pts = rawPts.map(function (p) { return [p[0], p[1]]; });
        while (pts.length && U.dist(A.x, A.y, pts[0][0], pts[0][1]) < padA) pts.shift();
        while (pts.length && U.dist(B.x, B.y, pts[pts.length - 1][0], pts[pts.length - 1][1]) < padB) pts.pop();
        const turnDeg = function (p0, p1, p2) {
          const ax = p1[0] - p0[0], ay = p1[1] - p0[1], bx = p2[0] - p1[0], by = p2[1] - p1[1];
          const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
          if (la < 1e-6 || lb < 1e-6) return 180;
          return Math.acos(U.clamp((ax * bx + ay * by) / (la * lb), -1, 1)) * 180 / Math.PI;
        };
        while (pts.length) {
          const nextA = pts.length > 1 ? pts[1] : [B.x, B.y];
          if (turnDeg([A.x, A.y], pts[0], nextA) > 85) { pts.shift(); continue; }
          const prevB = pts.length > 1 ? pts[pts.length - 2] : [A.x, A.y];
          if (turnDeg(prevB, pts[pts.length - 1], [B.x, B.y]) > 85) { pts.pop(); continue; }
          break;
        }
        return pts;
      };
      for (const st of L.stations) {
        const sid = stationOf(st);
        const curRaw = [st[1], st[2]];
        // st[6]：可选折点（游戏格坐标）。接管线路需要保持真实线形但不在沿途每个地名设站时使用
        // st[7]：可选，这一站到上一站的区间单独指定建设方式（不给则同本站的 st[5]）。
        //        v3.34 加入：马郑线在马鞍山南站进出站要走地下以避开站房保护范围，而江心洲站本身仍是高架站。
        if (prev) M.addSegment(net, lid, prev, sid, cleanInitSegPts(prev, prevRaw, sid, curRaw, st[6]), st[7] || st[5] || L.type || 'underground');
        if (!first) first = sid;
        prev = sid; prevRaw = curRaw;
      }
      if (L.loop && prev && first && prev !== first) M.addSegment(net, lid, prev, first, [], L.type || 'underground');   // 环线：首尾相连
      // 支线（v2.6）：从本线的某座车站分出去
      for (const b of L.branches || []) {
        const pl0 = byName[b.from]; let p = pl0 && pl0[0];
        for (const st of b.stations) { const sid = stationOf(st); if (p) M.addSegment(net, lid, p, sid, [], st[5] || L.type || 'underground'); p = sid; }
      }
      const nSt = L.stations.length + (L.branches || []).reduce(function (s, b) { return s + b.stations.length; }, 0);
      desc.push(net.lines[lid].name + (L.loop ? '（环线，' : ' ' + L.stations[0][0] + '—' + L.stations[L.stations.length - 1][0] + '（') + nSt + ' 站）');
    }
    M.normalizeLines(net);
    // 为拆分后的同名近邻站（同公司且 <= 1.25 格）自动建立既有换乘通道，避免玩家手动补挖
    if (M.addTransferLink) {
      for (const nm in byName) {
        const ids = byName[nm];
        if (!ids || ids.length < 2) continue;
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
          const sa = net.stations[ids[i]], sb = net.stations[ids[j]];
          if (!sa || !sb || U.dist(sa.x, sa.y, sb.x, sb.y) > 1.25) continue;
          const res = M.addTransferLink(g, net, ids[i], ids[j], 'wide');
          if (res && res.ok && res.link) { res.link.built = [IN.year || CFG.START.y, 1]; res.link.inherited = true; }
        }
      }
    }
    // 站台切线护栏：合并或站间距较近时若控制点仍与站台切线产生 > 80° 尖刺，裁剪端头冲突折点让曲线顺直进出站
    M.withSegIndex([net], function () {
      const maxTurnAtEnds = function (ctrl) {
        let maxDeg = 0, nearStart = true;
        for (let i = 1; i + 1 < ctrl.length; i++) {
          const ax = ctrl[i][0] - ctrl[i - 1][0], ay = ctrl[i][1] - ctrl[i - 1][1];
          const bx = ctrl[i + 1][0] - ctrl[i][0], by = ctrl[i + 1][1] - ctrl[i][1];
          const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
          if (la < 1e-6 || lb < 1e-6) continue;
          const deg = Math.acos(U.clamp((ax * bx + ay * by) / (la * lb), -1, 1)) * 180 / Math.PI;
          if (deg > maxDeg) { maxDeg = deg; nearStart = i <= ctrl.length / 2; }
        }
        return { maxDeg: maxDeg, nearStart: nearStart };
      };
      for (const id in net.segments) {
        const seg = net.segments[id];
        while (seg.pts && seg.pts.length) {
          const ctrl = M.segControl(net, seg);
          const info = maxTurnAtEnds(ctrl);
          if (info.maxDeg <= 80) break;
          if (info.nearStart) seg.pts.shift(); else seg.pts.pop();
        }
      }
    });
    for (const id in net.segments) { net.segments[id].built = [IN.year || CFG.START.y, 1]; net.segments[id].inherited = true; }
    // 大线网（京阪神 42 条）不在开局弹窗里逐条列名，改由剧本给一句摘要，线路面板里可以看到全部线路
    if (IN.compact) desc.length = 0, desc.push(IN.compactNote || ('既有铁路 ' + IN.lines.length + ' 条线'));
    return { metro: (IN.note ? IN.note + '：' : '') + desc.join('；'), year: CFG.START.y };
  }

  // 自定义起始年份的开局推演（v2.2，仅自由建造）：从默认开局逐月推进到 toYear 年 1 月，按与每月结算相同的规则处理历史事件、
  // 城市经济、机场关闭、填海、道路、地标、区域开放与人口就业增长；不逐月计算交通（每 5 年刷新一次道路可达性），不弹出提示。
  // 开局前的事件与经济变化记入城市纪事；推演结束后按所选年份重新开账，发布当年的任务，统计从所选年份开始
  Game.prototype.prehistoryGen = function* (toYear, sync, onProgress) {
    const city = this.city, model = this.model, y0 = this.clock.y;
    let n = 0;
    while (U.ymIndex(this.clock.y, this.clock.m) < U.ymIndex(toYear, 1)) {
      let y = this.clock.y, m = this.clock.m + 1; if (m > 12) { m = 1; y++; }
      this.clock = Object.assign({}, this.clock, { y: y, m: m, d: 1 });
      const yr = y + (m - 1) / 12;
      if (m === 1 && onProgress) onProgress(y, toYear);
      if (m === 1) lp(0.38 + 0.45 * (y - y0) / Math.max(1, toYear - y0), '推演城市发展 · ' + y + ' 年');
      city.applyReplan(yr);
      if (CM.applyMoneyEra) CM.applyMoneyEra(y, m);
      model.setYear(yr);
      D.events.forEach((e, k) => { if (!this.firedEvents[k] && U.ymIndex(e.y, e.m) <= U.ymIndex(y, m)) { this.firedEvents[k] = 1; if (CM.Eras) CM.Eras.applyStrike(this, e); this.logEvent({ tag: e.tag, title: e.title, desc: e.desc + (CM.Eras ? CM.Eras.fxNote(e) : "") }); } });
      if (this.macro && CM.Macro) for (const x of CM.Macro.month(this, y, m)) this.logMacroEvent(x);
      const ef = this.macro && CM.Macro ? CM.Macro.cityFactors(this) : null;
      if (D.airport && yr >= D.airport.closeYear + 7 / 12 && city.lu.some(function (v) { return v === CM.LU.AIRPORT; })) city.closeAirport();
      let roads = false;
      for (const r of city.applyReclaim(y)) { roads = true; this.logEvent({ tag: r.tag || '史实', title: '填海成陆：' + r.name, desc: r.desc || '' }); }
      if (city.applyRoads(y)) roads = true;
      city.activateLandmarks(y);
      const tot = city.totals();
      for (let k = 0; k < city.regions.length; k++) {
        const rg = city.regions[k];
        if (city.regionOpen[k] || rg.open == null) continue;
        if (rg.id === 'airport' && D.airport && D.airport.closeYear < 9999 && yr < D.airport.closeYear + 7 / 12) continue;
        const byYear = y >= rg.open, early = rg.pop && tot.pop >= rg.pop * (ef && ef.dev < -0.03 ? 1.03 : 1) && y >= rg.open - (ef && ef.dev > 0.02 ? 4 : 3);
        if (byYear || early) { city.openRegion(k, y, m); this.logEvent({ tag: byYear ? '史实' : '模拟', title: '新区域开放：' + rg.name, desc: (byYear ? '参考 ' + rg.open + ' 年开放' : '城市人口增长，提前开放（参考 ' + rg.open + ' 年）') + (rg.note ? '。' + rg.note : '') + city.openNote(k) }); roads = true; }
      }
      const econF = this.macro && CM.Macro ? CM.Macro.applyFactors(this) : null;
      city.growMonth({ year: yr, monthIndex: this.ym(), zoneAccess: model.zoneAccessNorm, cellWalk: null, coverage: 0, econ: econF });
      if (roads) city.updateStreets();
      if (this.macro && CM.Macro) CM.Macro.sample(this);
      if (CM.Eras) { const er = CM.Eras.month(this); if (er) this.logEra(er, false); }
      // 每 5 年刷新一次道路网络与可达性（新区、道路与人口分布改变了出行条件）
      // 推演中途只算工作日（v2.9 性能）：城市发展只用工作日早高峰的小区可达性与工作日的通勤、拥堵（macro.js），
      // 周末各时段与工作日各自独立迭代，不算它们推演出的城市逐格相同；周末留到推演结束时与工作日一起完整求解
      if (m === 1 && (y - y0) % 5 === 0) {
        city.buildGraphs(); const C = CM.RailConcessions.compile(this.net, this);
        yield* model.refreshCityGen(C);
        this.compiled = C; if (sync) model.solveNow(1, ['wd']); else yield* model.solveGen(1, ['wd']);
      }
      if ((++n & 3) === 0) yield;
    }
    city.updateStreets(); city.buildGraphs();
    const C = CM.RailConcessions.compile(this.net, this);
    yield* model.refreshCityGen(C);
    this.compiled = C;
    model.setYear(this.clock.y); model.setDayType(CM.Model.dayType(this.clock.y, this.clock.m, this.clock.d));
    model.onSolveProgress = function (f) { lp(0.84 + 0.12 * f, '计算居民出行'); };
    try { if (sync) model.solveNow(4); else { yield* model.solveGen(2); model.wake(4); } } finally { model.onSolveProgress = null; }
    // 按所选年份重新开账：票价、拨款口径与任务从这一年开始；开局前的任务与统计不保留
    this.econ = new CM.Economy(this.mode, this.clock.y, this.clock.m);
    this.econ.stationPolicy = this.stationPolicy;
    if (CM.Guangfo) CM.Guangfo.seed(this.econ);
    model.fare = this.econ.fare; model.fareTram = this.econ.fareTram; model.fareBus = this.econ.fareBus; model.crossFee = this.econ.cross;
    if (this.macro && CM.Macro) CM.Macro.sync(this);
    this.startYear = this.clock.y;
    this.applyRegimeChange(this.clock.y, true);   // 起点年份的行政区划（v4.14）
    this.tasks = new CM.Tasks();
    this.events = this.events.filter(function (e) { return e.tag !== '任务'; });
    this.econ.startMonth(this.clock.y, this.clock.m);
    this.tasks.monthly(this).forEach((o) => this.logTask(o));
    this.history = [];
    this.recordHistory();
    this.name = this.name.replace(/\d{4}$/, String(this.clock.y));
    this.logEvent({ tag: '自由建造', title: '从 ' + this.clock.y + ' 年开始规划', desc: CFG.START.y + '–' + (this.clock.y - 1) + ' 年的城市发展按历史资料与发展规则推演，开局时' + (this.mapInit && this.mapInit.metro ? '只有既有地铁' : '尚无地铁') + '。' });
  };

  Game.prototype.year = function () { return this.clock.y + (this.clock.m - 1) / 12 + (this.clock.d - 1) / 365; };
  Game.prototype.ym = function () { return U.ymIndex(this.clock.y, this.clock.m); };
  Game.prototype.logEvent = function (e) {
    e.y = e.y || this.clock.y; e.m = e.m || this.clock.m;
    this.events.push(e);
    if (this.events.length > 400) this.events.shift();
    this.emit('event', e);
  };
  // 经济事件：记入城市纪事的事件列表（史实 / 模拟），说明本城受影响的程度
  Game.prototype.logEra = function (er, toast) {
    const E = CM.Eras, e = er.era, to = E.endOf(E.list().indexOf(e));
    if (er.prev && er.prev.text) {
      const pe = E.byId(er.prev.id);
      this.logEvent({ tag: '阶段总结', title: '阶段总结：' + (pe ? pe.name : er.prev.id), desc: er.prev.text });
      if (CM.Milestones) CM.Milestones.onEra(this, pe, er.prev, 'end');
    }
    this.logEvent({ tag: e.tag || '史实', title: '进入发展阶段：' + e.name + '（' + e.from + (to ? '–' + to : ' 年起') + '）', desc: e.summary || '' });
    if (CM.Milestones) CM.Milestones.onEra(this, e, null, 'start');
    if (toast) this.emit('era', er);   // 阶段横幅（界面显示；跳月期间待结束后显示）
  };

  Game.prototype.logMacroEvent = function (x) {
    const ev = x.ev, f = x.f, k = f.k, neg = Math.min.apply(null, ev.lv) < 0;
    const peak = ev.lv.reduce(function (a, v) { return Math.abs(v) > Math.abs(a) ? v : a; }, 0) * k;
    const lvl = Math.abs(peak) < 0.005 ? '较小' : (Math.abs(peak) < 0.02 ? '中等' : (Math.abs(peak) < 0.045 ? '较大' : '严重'));
    const sim = ev.tag === '模拟', name = ev.title.replace(/^模拟：/, '');
    this.logEvent({ tag: ev.tag || '史实', kind: 'econ', econId: ev.id, title: (sim ? '经济（模拟）：' : '经济：') + name, desc: ev.desc + (neg ? ' 对本城经济的影响：' + lvl + '。' : ' 对本城经济的带动：' + lvl + '。') + (CM.Eras ? CM.Eras.macroNote(ev.id) : '') });
    this.emit('histEvent', { y: ev.y || this.clock.y, m: ev.m || this.clock.m, tag: ev.tag || '史实', title: name, desc: ev.desc, econ: true, neg: neg, lvl: lvl, fx: CM.Eras ? CM.Eras.macroFx(ev.id) : null });
    this.emit('macroEvent', x);
  };
  Game.prototype.logTask = function (o) {
    const t = o.task;
    if (o.type === 'issued') { this.logEvent({ tag: '任务', title: '新任务：' + t.title, desc: t.desc }); this.emit('toast', { kind: 'info', text: '新任务：' + t.title }); }
    else if (o.type === 'done' && t.partial) { this.logEvent({ tag: '任务', title: '任务部分完成：' + t.title, desc: (t.desc ? t.desc + ' ' : '') + (this.econ.mode === 'challenge' ? '主体目标已达成，获得奖励拨款 ' + U.fmtMoney(t.reward) + '，拨款不受影响。' : '') }); this.emit('toast', { kind: 'good', text: '任务部分完成：' + t.title + '（任务 → 已完成 可查看详情）' }); }
    else if (o.type === 'done') { this.logEvent({ tag: '任务', title: '任务完成：' + t.title, desc: (t.desc ? t.desc + ' ' : '') + (this.econ.mode === 'challenge' ? '获得奖励拨款 ' + U.fmtMoney(t.reward) + '。' : '') }); this.emit('toast', { kind: 'good', text: '任务完成：' + t.title + '（任务 → 已完成 可查看详情）' }); }
    else if (o.type === 'failed') { this.logEvent({ tag: '任务', title: '任务未完成：' + t.title, desc: (t.fareWhy ? t.fareWhy + '。' : '') + (this.econ.mode !== 'challenge' ? '自由建造模式下无后果' : (t.kind === 'opt' ? '可选挑战：未来 6 个月满意度 −2，拨款不受影响' : (function () { const P = CM.Tasks.failPenalty(t); return '后果：未来 ' + P.months + ' 个月（含本月）拨款 ×' + P.factor + '，满意度 ' + P.sat; })())) }); this.emit('toast', { kind: 'bad', text: '任务未完成：' + t.title }); }
    else if (o.type === 'lapsed') { this.logEvent({ tag: '任务', title: '可选任务到期：' + t.title, desc: '这项任务要把地铁修进风景区，是可选的，未完成没有惩罚。' }); this.emit('toast', { kind: 'info', text: '可选任务到期：' + t.title }); }
    else if (o.type === 'withdrawn') { this.logEvent({ tag: '任务', title: '任务撤销：' + t.title, desc: '这处设施已经停用，任务取消，没有奖惩。' }); this.emit('toast', { kind: 'info', text: '任务撤销：' + t.title }); }
    // 可选挑战（v2.3）：只提示，玩家在任务面板中决定是否接受
    else if (o.type === 'offer') { this.logEvent({ tag: '任务', title: '可选挑战：' + t.title, desc: (t.theme ? t.theme + '。' : '') + t.desc }); this.emit('toast', { kind: 'info', text: '新的可选挑战：' + t.title, offer: t.id }); }
  };

  // 非核心月结模块的后台容错记录：隔离异常，不阻塞日期推进，并保留排查日志
  Game.prototype.recordSoftError = function (module, item, action, err) {
    const msg = err ? String(err.message || err) : '未知异常';
    const mapName = (CM.MAPS && CM.MAPS[this.mapId] && CM.MAPS[this.mapId].name) || this.mapId;
    const entry = {
      map: this.mapId, city: mapName, date: [this.clock.y, this.clock.m, this.clock.d],
      module: module, item: item || '', error: msg,
      stack: err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : '',
      action: action || '已跳过，日期继续推进', at: Date.now(),
    };
    if (!Array.isArray(this.softErrors)) this.softErrors = [];
    this.softErrors.push(entry);
    if (this.softErrors.length > 100) this.softErrors.shift();
    console.warn('[月结容错] ' + mapName + ' ' + this.clock.y + '年' + this.clock.m + '月 | 模块：' + module + (item ? ' | 项目：' + item : '') + ' | 异常：' + msg + ' | 处理：' + entry.action, err);
    const toastKey = this.ym() + ':' + module;
    if (this._softToastKey !== toastKey) {
      this._softToastKey = toastKey;
      this.emit('toast', { kind: 'warn', text: module + '出现异常（' + (item ? item + '，' : '') + entry.action + '），日期继续推进' });
    }
    return entry;
  };
  Game.prototype.safeStep = function (module, item, action, fn) {
    try { return fn(); }
    catch (err) { this.recordSoftError(module, item, action, err); return null; }
  };

  // ---------------- 时钟 ----------------
  Game.prototype.setSpeed = function (s) {
    // v4.28：后台还在推算客流时不让时钟走起来（模型没有 OD，结算会算成空月）。
    // 玩家这时点的 ▶ 先记下，后台求解完成后自动补上（见 main.js beginSolveJob 的 finish）。
    if (s > 0 && this.simPending) { this.speedWanted = s; s = 0; if (CM.solveHint) CM.solveHint('正在推算客流与班次…'); }
    else if (s > 0) this.speedWanted = 0;
    this.speed = this.settlementError ? 0 : s; this.emit('speed', this.speed);
  };
  // 重试保留快进的原目标与收支报告起点，避免从中途又多跳一整段。
  Game.prototype.failSettlement = function (error) {
    const jump = this.jumping;
    if (jump) {
      clearTimeout(jump.waitTimer);
      if (CM.CarPool && CM.CarPool.onReq === jump.resume) CM.CarPool.onReq = null;
    }
    this.settlementRetry = { jump: jump, speed: this.speed };
    this.jumping = this.pending = null;
    this.settlementError = error;
    this.setSpeed(0);
    console.error(error);
    this.emit('settlementError', error);
  };
  Game.prototype.retrySettlement = function () {
    const retry = this.settlementRetry;
    this.settlementError = this.settlementRetry = null;
    if (!retry) return;
    const jump = retry.jump;
    if (!jump) { this.setSpeed(retry.speed || 1); return; }
    this.jumping = { ...jump, waiting: false, next: false, resume: null,
      gen: this.jumpGen(...jump.target, jump.total) };
    this.emit('jump', this.jumping);
  };

  // 行政区划演变（v4.14）：到调整年份就改片区所属行政区，并记一条「史实」事件（quiet 用于开局/读档时静默对齐）
  Game.prototype.applyRegimeChange = function (y, quiet) {
    if (!this.city || !this.city.applyRegionHistory) return [];
    const list = this.city.applyRegionHistory(y);
    if (!list.length || quiet) return list;
    for (const ch of list) {
      this.logEvent({ tag: '史实', title: '区划调整：' + (ch.title || ''), desc: ch.note });
      this.emit && this.emit('toast', { kind: 'info', text: '区划调整：' + (ch.title || '') });
    }
    return list;
  };
  Game.prototype.settlementCheckpointGen = function* (monthEnd) {
    const { clock, econ, rev } = this;
    const lastDay = { clock: { ...clock }, rev, speed: this.speed, cur: { ...econ.cur }, funds: econ.funds, lastDay: econ.lastDay,
      cityAccounts: econ.cityAccounts && { ...econ.cityAccounts, cash: { ...econ.cityAccounts.cash }, capital: { ...econ.cityAccounts.capital }, cur: M.clone(econ.cityAccounts.cur) } };
    if (!monthEnd) return lastDay;

    const { ledger, flow, _gameRef, ...accounts } = econ;
    if (this.stationPolicy?.auto) lastDay.kits = Object.values(this.net.stations).filter(x => x.equipment).map(x => [x, x.equipment]);
    lastDay.accounts = { ...accounts, ...M.clone(accounts), revIdx: econ.revIdx, ledger: ledger.slice(), flow: flow.slice() };
    yield;
    lastDay.city = this.city.monthCheckpointGen
      ? (yield* this.city.monthCheckpointGen(clock.y + (clock.m === 12 ? 1 : 0)))
      : this.city.monthCheckpoint(clock.y + (clock.m === 12 ? 1 : 0));
    lastDay.trafficYear = this.model.year;
    if (this.jumping) lastDay.jumpTraffic = { lastRefresh: this.jumping.lastRefresh, deferred: this.jumping.deferred };
    const state = lastDay.state = {
      compiled: this.compiled, events: this.events.slice(), history: this.history.slice(),
      congRef: this.congRef && { ...this.congRef }, eraBase: this.eraBase, xlNoted: this.xlNoted,
      _graphsDirty: this._graphsDirty, _compKey: this._compKey, _demandRef: this._demandRef,
      _seenNet: this._seenNet, _seenFare: this._seenFare, _seenFleet: this._seenFleet,
      trafficChangedYm: this.trafficChangedYm, taskRecheckYM: this.taskRecheckYM,
    };
    state.tasks = Object.assign(new CM.Tasks(), this.tasks, M.clone(this.tasks));
    for (const key of ['firedEvents', 'foresight', 'macro', 'corp', 'fleet', 'milestones', 'bgBase', 'eraLog', 'capital']) {
      state[key] = this[key] && M.clone(this[key]);
    }
    if (this.twin && this.twin.state) {
      lastDay.partnerFinance = this.twin.state.twinFinance ? this.twin.state.twinFinance.slice() : undefined;
      lastDay.partnerXc = this.twin.state.twinXc;
      state.twinXc = this.twinXc;
    }
    return lastDay;
  };
  Game.prototype.settlementCheckpoint = function (monthEnd) {
    const it = this.settlementCheckpointGen(monthEnd);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };
  Game.prototype.restoreSettlementCheckpoint = function* (lastDay) {
    this.clock = lastDay.clock;
    this.rev = lastDay.rev;
    this.speed = lastDay.speed;
    if (!lastDay.city) {
      Object.assign(this.econ, { cur: lastDay.cur, funds: lastDay.funds, lastDay: lastDay.lastDay });
      if (lastDay.cityAccounts) this.econ.cityAccounts = lastDay.cityAccounts;
      this.model.setDayType(this.dayType());
      return;
    }
    Object.assign(this, lastDay.state);
    if (this.twin && this.twin.state) {
      this.twin.state.twinFinance = lastDay.partnerFinance;
      this.twin.state.twinXc = lastDay.partnerXc;
    }
    if (this.jumping && lastDay.jumpTraffic) Object.assign(this.jumping, lastDay.jumpTraffic, { weekendModel: null });
    for (const [target, state] of [[this.econ, lastDay.accounts], [this.city, lastDay.city]]) {
      for (const key of Object.keys(target)) if (!Object.hasOwn(state, key)) delete target[key];
      Object.assign(target, state);
    }
    if (lastDay.kits) for (const [st, kit] of lastDay.kits) st.equipment = kit;
    this.city.stationPolicy = this.econ.stationPolicy = this.stationPolicy;
    this.city.foresight = this.foresight;
    if (CM.Macro && this.macro) CM.Macro.sync(this);
    if (CM.applyMoneyEra) CM.applyMoneyEra(this.clock.y, this.clock.m);
    yield* this.rebuildSettlementTraffic(lastDay.trafficYear);
  };
  Game.prototype.rebuildSettlementTraffic = function* (year) {
    // 从当前城市和正式线网重建，全部时段可用后才替换半途中断的交通模型。
    const previous = this.model;
    if (this.jumping) this.jumping.weekendModel = null;
    this._settlementTrafficNeedsRebuild = true;
    previous.cancelPredict();
    previous.epoch = (previous.epoch || 0) + 1;
    this._trafficCacheTarget = null;
    const model = new CM.Model(this.city, { deferDemand: true });
    model.habitAge = Game.habitAge(this);
    model.fare = this.econ.fare;
    model.crossFee = this.econ.cross;
    if (this.fleet && CM.Fleet) model.fleetSource = net => CM.Fleet.plan(this, net);
    model.setYear(year);
    model.setDayType(this.dayType());
    model.syncSolve = true;
    try {
      yield* model.refreshCityGen(this.compiled);
      yield* model.solveGen(1);
      if (!model.trafficReady()) throw new Error('客流数据未准备好，无法结算票款和运营费用。');
    } finally { model.syncSolve = false; }
    previous.retired = true;
    this.model = model;
    this._settlementTrafficNeedsRebuild = false;
    if (this.draft) {
      this.draft.compVer = this.draft.evalVer = -1;
      this.invalidatePrediction();
    }
    this.emit('settlementRollback');
  };
  // 普通时钟与快进共用同一提交点。仅在完整的一天和必要的月初结算成功后发布事件。
  Game.prototype.settleDay = function* (resetMinute) {
    for (let attempt = 0; ; attempt++) {
      const { y, m, d } = this.clock;
      const monthEnd = d === U.daysInMonth(y, m);
      const lastDay = yield* this.settlementCheckpointGen(monthEnd);
      const notices = this._settlementEvents = [];
      const model = this.model, previousSync = model.syncSolve;
      if (attempt) model.syncSolve = true;
      let committed = false, error;
      try {
        if (resetMinute) this.clock.minute = 0;
        const crossed = this.endDay();
        if (crossed !== monthEnd) throw new Error('日结日期未正确推进');
        if (crossed) {
          if (!(yield* this.monthGen())) throw new Error('月度账目未完成');
          const cur = this.econ.cur, previous = this.econ.ledger[this.econ.ledger.length - 1];
          if (cur.y !== this.clock.y || cur.m !== this.clock.m || cur.closed || !previous?.closed ||
              previous.y !== y || previous.m !== m) throw new Error('月度账目未完成');
        }
        if (!Number.isFinite(this.econ.funds) || !Number.isFinite(this.econ.capex)) throw new Error('结算余额无效');
        committed = true;
      } catch (e) { error = e; }
      finally {
        this._settlementEvents = null;
        model.syncSolve = previousSync;
      }

      if (committed) {
        if (monthEnd && CM.Folks && this === CM.game) {
          try { CM.Folks.monthly(this); } catch (error) { console.warn('市民故事更新失败', error); }
        }
        for (const [event, value] of notices) this.emit(event, value);
        return;
      }
      yield* this.restoreSettlementCheckpoint(lastDay);
      if (attempt) throw error || new Error('时间推进失败');
      console.warn('重新结算当前日期', error);
    }
  };
  Game.validImpact = function (r) {
    return !!r && r.status === 'done' && Array.isArray(r.at) && r.at.length === 2 && r.at.every(Number.isFinite) &&
      ['base', 'draft'].every(k => r[k] && ['car', 'commute', 'cong'].every(v => Number.isFinite(r[k][v]))) &&
      ['roads', 'roadsWorse'].every(k => Array.isArray(r[k]) && r[k].length <= 5 && r[k].every(v => typeof v.name === 'string' && ['vc0', 'vc1', 'delta'].every(n => Number.isFinite(v[n]))));
  };
  Game.prototype.updateTrafficImpact = function () {
    const plan = this._impactPlan, m = this.model;
    if (!plan || this.draft || this.pending || this.jumping || m.predJob || !m.trafficReady() || m.hasReviewWork()) return;
    if (plan.version !== this.netVersion) { this._impactPlan = null; return; }
    const cityVersion = this.city.version, roadVersion = this.city.roadVersion, year = m.year, fare = CM.Model.fareKeyAll(m);
    this.impactReport = { status: 'calculating', at: [this.clock.y, this.clock.m] };
    const beforeC = CM.RailConcessions.compile(plan.before, this);
    m.predict(this.compiled, plan.lines, res => {
      if (this._impactPlan !== plan || m.retired) return;
      if (this.netVersion !== plan.version || this.city.version !== cityVersion || this.city.roadVersion !== roadVersion || m.year !== year || CM.Model.fareKeyAll(m) !== fare) {
        this.impactReport = { status: 'waiting', at: [this.clock.y, this.clock.m] }; return;
      }
      this._impactPlan = null;

      this.impactReport = { status: 'done', at: [this.clock.y, this.clock.m], stable: !!res.stable,
        base: res.base, draft: res.draft, roads: res.roads || [], roadsWorse: res.roadsWorse || [], lines: res.lines || [], existingLines: res.existingLines || [], stations: res.stations || [], lineLF: res.lineLF || [], hot: res.hot || [], induced: res.induced || null, surfaceCrossings: res.surfaceCrossings || null, cost: plan.cost || 0, summary: plan.summary || "", ops: CM.Impact ? CM.Impact.opsInputs(this, beforeC, this.compiled) : null };
      this.touch(); this.emit('trafficImpact');
    }, beforeC);
  };
  Game.prototype.update = function (dt) {
    if (this.settlementError) return;
    // 交通求解的每帧预算（v2.3 高密度线网）：上一帧除求解外的主线程耗时较少时，把余量让给求解（最多 solverBudgetMaxMs），
    // 大线网改线后更快收敛；画面吃紧时回到基础预算，不降低帧率
    // 镜头移动、拖动时（v2.5 性能）优先保证画面与输入：求解和月结只拿最低预算。只改调度，计算轮次与结果不变
    const P = CFG.perf, moving = !!(CM.R && CM.R.interacting), other = Math.max(0, ((CM.R && CM.R.lastFrameMs) || 0) - (this._solveMs || 0));
    const budget = moving ? P.solverInputMs : U.clamp((P.frameTargetMs || 13) - other, P.solverBudgetMs, P.solverBudgetMaxMs || P.solverBudgetMs);
    if (this.jumping) { this.stepJump(); return; }
    if (this.pending) {
      const t0 = performance.now(), slice = moving ? 3 : 5;
      while (this.pending && performance.now() - t0 < slice) {
        let r;
        try { r = this.pending.next(); }
        catch (error) { this.failSettlement(error); return; }
        if (r.done) this.pending = null;
        else if (r.value === CM.SIM_WAIT) break;
      }
      this._solveMs = performance.now() - t0;
      return;
    }
    if (this._settlementTrafficNeedsRebuild) {
      if (this.speed > 0) this.pending = this.ensureSettlementTraffic();
      return;
    }
    if (this.speed > 0 && !this.econ.failed && !this.draft?.liveSnap && this.model.trafficReady()) {
      try { this.advanceClock(dt); }
      catch (error) { this.failSettlement(error); return; }
      if (this.pending) return;
    }
    const ts = performance.now();
    try { this.model.step(budget); }
    catch (error) {
      console.warn('恢复交通计算', error);
      if (this.model.predJob) {
        this.model.cancelPredict();
        this.invalidatePrediction();
      } else this.pending = this.rebuildSettlementTraffic(this.model.year);
      return;
    }
    this._solveMs = performance.now() - ts;
    if(CM.TrafficCache)CM.TrafficCache.tick(this);
    if(this.model.trafficReady()&&this.tasks.active.some(t=>t.type==='zoneCong'&&!t.metric))this.tasks.rebaseCongestion(this);
    if(this.model.trafficReady()&&!this.model.hasReviewWork()&&this.taskRecheckYM===this.ym()){
      this.taskRecheckYM=null;this.tasks.monthly(this).forEach(o=>this.logTask(o));this.touch();this.emit('tasksUpdated');
    }
    this.updateTrafficImpact();
  };
  // 日终：按当天的日类型（工作日 / 周末）结算票款与运营费用，推进日期；返回是否跨月
  Game.prototype.dayType = function () { return CM.Model.dayType(this.clock.y, this.clock.m, this.clock.d); };
  Game.prototype.endDay = function () {
    const dt = this.dayType();
    this.econ.day(this.model.dailyFor(dt), this.compiled, this.clock.y, dt, CM.CityLink.dayIncome(this, dt), this.econ.cityAccounts && CM.Guangfo ? CM.Guangfo.trafficWeights(this, dt) : null, this);
    // 车站商业开发（TOD，v2.3）：广告与商铺租金，按当天客流逐日计入非票务收入；v2.5 起逐日扣除开发后的运营与维护成本
    if (CM.TOD) { const v = CM.TOD.daily(this, dt); if (v.rev > 0) this.econ.income('commerce', v.rev, v.revBy); if (v.cost > 0) this.econ.spend('todCost', v.cost, v.costBy); }
    this.clock.d++;
    this.rev++;
    if (this.clock.d > U.daysInMonth(this.clock.y, this.clock.m)) {
      this.clock.d = 1;
      this.econ.closeMonth();
      const f = this.econ.checkFailure(this.clock.y, this.inTransition(U.ymIndex(this.clock.y, this.clock.m) + 1));
      this.clock.m++;
      if (this.clock.m > 12) { this.clock.m = 1; this.clock.y++; }
      this.model.setDayType(this.dayType());
      if (f) this.onFailure(f);
      return true;
    }
    this.model.setDayType(this.dayType());
    this.emit('day');
    return false;
  };
  // 交通模型升级过渡期（旧存档升级当月，至该月月末结算）：满意度不因统计口径变化而下降，任务不判失败、连续进度不清零
  Game.prototype.inTransition = function (ym) { const t = this.traffic; return !!(t && t.until != null && ym <= t.until); };
  Game.prototype.onFailure = function (f) {
    this.setSpeed(0);
    this.logEvent({ tag: '经营', title: '经营挑战失败', desc: f.reasons.join('；') });
    this.emit('failed', f);
  };

  // 月度处理（分步执行，避免画面卡顿）
  // 交通刷新节奏（v2.6）：全部时段的出行要算几千个起点的最短路，后期一个月要好几秒，而网络不变时城市每月的变化很小。
  // 网络、票价或车队变动后的半年每月刷新（客流还在调整），之后每 3 个月，稳定两年后每 6 个月。
  // 道路通车、区域开放、大片新城区、重要设施变化、事件引起的出行变化、有任务当月到期时，都立即刷新。
  // 规则只看日期与局面，普通推进与快进走同一条路，结果相同；没有算完的交通（如刚改票价）也算到期
  const DEMAND_SHIFT = 0.03, DEMAND_SHIFT_LONG = 0.1;
  Game.prototype.trafficDue = function (yr, bigChange) {
    const model = this.model, ym = this.ym();
    if (this._twinCatchUp) return ym > this._twinCatchUp.from && (ym - this._twinCatchUp.from) % 24 === 0;
    if (bigChange || !model.trafficReady()) return true;
    // 网络、票价与车队的变动：记下月份，存档保存
    const fareKey = CM.Model.fareKeyAll(model), fleetVer = this.fleet ? this.fleet.ver : 0;
    if (this._seenNet !== this.netVersion || this._seenFare !== fareKey || this._seenFleet !== fleetVer) {
      if (this._seenNet !== undefined) this.trafficChangedYm = ym;
      this._seenNet = this.netVersion; this._seenFare = fareKey; this._seenFleet = fleetVer;
    }
    if (this.trafficChangedYm == null) this.trafficChangedYm = ym;
    // 线网刚变化时客流还在爬升，勤算；越稳定越省。半年以上的长跳看不到每月的变化，节奏再放宽（v2.6）
    const long = this.jumping && this.jumping.months >= 6;
    const age = ym - this.trafficChangedYm, every = long ? (age < 6 ? 6 : 12) : (age < 2 ? 1 : age < 18 ? 3 : 6);
    if (ym % every === 0) return true;
    // 重要设施开放或停用：设施表一变，客流去向就变
    if (CM.Fac && model.fn) { const city = this.city, key = CM.Fac.list(city).filter(function (f) { return CM.Fac.active(f, yr, city); }).map(function (f) { return f.id; }).join(','); if (key !== model.fn.key) return true; }
    // 事件与阶段引起的出行强度变化（大型活动、战争、疫情）
    if (CM.Eras && this._demandRef) {
      const now = CM.Eras.demand(yr), ref = this._demandRef;
      const shift = long ? DEMAND_SHIFT_LONG : DEMAND_SHIFT;
      if (Math.abs(now.hub / ref.hub - 1) > shift || now.rate.some(function (v, i) { return Math.abs(v / ref.rate[i] - 1) > shift; })) return true;
    }
    // 当月到期的任务要用新结果判定
    return this.tasks.active.some(function (t) { return t.deadline && U.ymIndex(t.deadline[0], t.deadline[1]) <= ym; });
  };
  Game.prototype.monthGen = function* () {
    const y = this.clock.y, m = this.clock.m, city = this.city;
    let model = this.model;
    // 上月已封账。历史事件、提前布局和本月任务的收支都记入新月。
    this.econ.openMonth(y, m);
    // 城市更新前停止旧预测，避免分步刷新后恢复到旧需求或旧路网的计算中。
    if (this.draft) this.invalidatePrediction('城市正在更新，请在结算完成后重新计算预测');
    model.cancelPredict();
    const oldFacKey = model.fn.key;
    const yr = y + (m - 1) / 12;
    if (CM.applyMoneyEra && CM.applyMoneyEra(y, m)) this.emit('money');   // 货币改革（巴黎 1960、2002）：只改变显示货币，内部记账单位不变
    // 超大型站（v2.7）：进入最后一个历史阶段时解锁并提示一次
    if (!this.xlNoted && !this.tutorial && M.xlUnlocked(y)) {
      this.xlNoted = true;
      this.logEvent({ tag: '建设', title: '超大型车站已解锁', desc: '车站容量是大型站的 2 倍，造价和运营费也更高。新建车站时可选，既有大型站可以在车站页升级。' });
      this.emit('toast', { kind: 'good', text: '超大型车站已解锁：容量是大型站的 2 倍，可在建站时选择或在车站页升级' });
    }
    // 票价随物价（v2.6.1）：1 月自动调价或提醒
    if (m === 1) {
      const fy = this.econ.fareYearly(y, m);
      if (fy.changed) { model.fare = this.econ.fare; model.crossFee = this.econ.cross; model.wake(2); this.logEvent({ tag: '经营', title: '票价随物价调整', desc: CM.UI.fareText(this.econ.fare, true) }); }
      else if (fy.remind) {
        this.logEvent({ tag: '经营', title: '票价实际水平只有开局时的 ' + Math.round(fy.real * 100) + '%', desc: '物价上涨后，票价一直没有调整。可以在地铁芯的「票价管理」调价，或开启随物价自动调价。' });
        this.emit('toast', { kind: 'info', text: '票价实际水平只有开局时的 ' + Math.round(fy.real * 100) + '%，运营成本却一直在涨', fare: true });
      }
    }
    // 历史事件
    D.events.forEach((e, k) => {
      if (this.firedEvents[k]) return;
      const late = U.ymIndex(y, m) - U.ymIndex(e.y, e.m);
      if (late > 1) { this.firedEvents[k] = 1; return; }   // 新版本补充的较早事件（旧存档已过其日期）：只标记，不在当前日期补记
      if (late >= 0) { this.firedEvents[k] = 1; if (CM.Eras) CM.Eras.applyStrike(this, e); const dmg = CM.Traits && CM.Traits.Damage ? CM.Traits.Damage.apply(this, e) : null; this.logEvent({ tag: e.tag, title: e.title, desc: e.desc + (CM.Eras ? CM.Eras.fxNote(e) : '') + (dmg ? CM.Traits.Damage.note(dmg) : '') }); this.emit('histEvent', { y: e.y, m: e.m, tag: e.tag, title: e.title, desc: e.desc, fx: e.fx || null }); if (CM.Milestones) CM.Milestones.onEvent(this, e, k); }
    });
    // 提前布局的回报（v2.6）与片区规划变化（码头关闭后改作商务区）
    if (CM.Eras) for (const x of CM.Eras.foresightMonth(this, y, m)) {
      const desc = x.hit ? x.f.hit.replace('{st}', x.hit.name) + (x.reward > 0 ? ' 开发商出资 ' + U.fmtMoney(x.reward) + '。' : '') : x.f.miss;
      this.logEvent({ tag: '模拟', title: x.f.title, desc: desc });
      this.emit('histEvent', { y: y, m: m, tag: '模拟', title: x.f.title, desc: desc, fx: null });
    }
    city.applyReplan(yr);
    // 城市经济：1 月结算上一年 GDP 与地方财政、确定本年预算与经济周期；触发到期的经济事件（每个事件只生效一次）
    if (this.macro && CM.Macro) for (const x of CM.Macro.month(this, y, m)) this.logMacroEvent(x);
    const ef = this.macro && CM.Macro ? CM.Macro.cityFactors(this) : null;
    if (D.airport && yr >= D.airport.closeYear + 7 / 12) {
      if (city.lu.some(function (v) { return v === CM.LU.AIRPORT; })) city.closeAirport();
    }
    let roadsChanged = false;
    // 系统填海：到达年份的填海土地成陆（之后可开发与建设）
    for (const r of city.applyReclaim(y)) {
      roadsChanged = true;
      this.logEvent({ tag: r.tag || '史实', title: '填海成陆：' + r.name, desc: r.desc || '新土地将逐步开发，之后可以在此建站与铺轨。' });
      this.emit('toast', { kind: 'info', text: '填海成陆：' + r.name });
      if (CM.Milestones) CM.Milestones.onReclaim(this, r);
    }
    const before = city.roadsBuilt.slice();
    if (city.applyRoads(y)) {
      roadsChanged = true;
      const told = new Set();
      city.roadGroups.forEach((r, k) => {
        if (before[k] || !city.roadsBuilt[k] || !r.notable || !r.name || told.has(r.name) || r.cls < 2) return;
        told.add(r.name);
        this.logEvent({ tag: r.sim ? '模拟' : '史实', title: r.name + (r.sim ? '建成（模拟规划）' : '通车（参考）'), desc: '' });
      });
    }
    const lmBefore = city.landmarkOn.slice();
    city.activateLandmarks(y);
    if (CM.Milestones) CM.Milestones.onLandmarks(this, lmBefore);
    // 区域开放
    let regionOpened = false;
    const tot = city.totals();
    for (let k = 0; k < city.regions.length; k++) {
      const rg = city.regions[k];
      if (city.regionOpen[k] || rg.open == null) continue;
      if (rg.id === 'airport' && D.airport && D.airport.closeYear < 9999 && yr < D.airport.closeYear + 7 / 12) continue;
      const byYear = y >= rg.open;
      // 人口提前达到门槛时可提前开放；经济繁荣时提前窗口放宽一年，衰退时门槛略为提高
      const early = rg.pop && tot.pop >= rg.pop * (ef && ef.dev < -0.03 ? 1.03 : 1) && y >= rg.open - (ef && ef.dev > 0.02 ? 4 : 3);
      if (byYear || early) {
        city.openRegion(k, y, m); regionOpened = true;
        const why = byYear ? '参考 ' + rg.open + ' 年开放' : '城市人口增长，提前开放（参考 ' + rg.open + ' 年）';
        this.logEvent({ tag: byYear && !rg.sim ? '史实' : '模拟', title: '新区域开放：' + rg.name, desc: why + (rg.note ? '。' + rg.note : '') + city.openNote(k) });   // sim（v2.9）：开放年份为模拟的片区
        this.emit('toast', { kind: 'info', text: '新区域开放：' + rg.name });
      }
    }
    if (CM.UrbanGrowth && CM.UrbanGrowth.checkRailUnlock && CM.UrbanGrowth.checkRailUnlock(this)) regionOpened = true;
    yield;
    // 城市发展
    const acc = model.net ? model.net.acc : null;
    const econF = this.macro && CM.Macro ? CM.Macro.applyFactors(this) : null;
    // 城市发展（Starry 社区版）：本月片区分期开发计划随增长一起结算
    const development = CM.Development ? CM.Development.monthPlan(this) : null;
    const urbanGrowth = CM.UrbanGrowth ? CM.UrbanGrowth.monthGrowthCtx(this) : null;
    const gr = city.growMonthGen
      ? (yield* city.growMonthGen({ year: yr, monthIndex: this.ym(), zoneAccess: model.zoneAccessNorm, cellWalk: acc ? acc.cellWalk : null, coverage: acc ? acc.coverage : 0, econ: econF, pull: this.metroPull(), development: development, urbanGrowth: urbanGrowth }))
      : city.growMonth({ year: yr, monthIndex: this.ym(), zoneAccess: model.zoneAccessNorm, cellWalk: acc ? acc.cellWalk : null, coverage: acc ? acc.coverage : 0, econ: econF, pull: this.metroPull(), development: development, urbanGrowth: urbanGrowth });
    if (CM.Development) CM.Development.record(this, development);
    yield;
    // 交通刷新节奏（v2.6）：见 trafficDue。不刷新的月份沿用上次的出行结果（模型年份也不变，结果仍算有效），城市发展与经营照常按月结算
    this._graphsDirty = this._graphsDirty || gr.streetsChanged;
    // 国铁运营权：开通当年或分阶段站点开放年份到达时，同步实体线并强制重编线网
    const railRCs = CM.RailConcessions.definitions(this);
    const railSyncChg = (CM.RailConcessions && CM.RailConcessions.syncHistorical) ? !!CM.RailConcessions.syncHistorical(this, false) : false;
    const railChanged = railSyncChg || railRCs.some(d => (y === d.from && m === (d.month || 1)) || (m === 1 && CM.RailConcessions.phaseDates[d.id]?.includes(y)));
    // 背景交通线路开通或停运（v2.9）：当月就重算出行
    const bgChanged = !!(CM.BgNet && CM.BgNet.lines() && CM.BgNet.keyAt(yr) !== CM.BgNet.keyAt(model.year));
    // 长跳（半年以上）时新城区只随节奏刷新，不再单独触发求解（v2.9 性能）
    const longJump = this.jumping && this.jumping.months >= 6;
    const bigChange = roadsChanged || regionOpened || railChanged || bgChanged || (!longJump && gr.newUrban >= Math.max(32, Math.ceil(city.N * .005)));
    // 快进仍逐日结算（保留公司/私铁/PPP/开发按月推进）。连续的小幅客流刷新可合并，重要变化与任务到期月保留完整求解（#15）。
    const jump = this.jumping && this.jumping.months >= 3 ? this.jumping : null, ym = this.ym();
    const structural = roadsChanged || regionOpened || railChanged || bgChanged;
    const deadline = this.tasks.active.some(t => t.deadline && U.ymIndex(...t.deadline) <= ym);
    const last = jump && ym >= U.ymIndex(jump.target[0], jump.target[1]);
    const activeContract = this.corp && this.corp.contracts && this.corp.contracts.some(c => c.status === 'active');
    const ready = model.trafficReady(jump && jump.weekendModel === model);
    let due = this.trafficDue(yr, bigChange);
    if (jump) {
      const gap = longJump ? 3 : 2;
      const urgent = structural || deadline || last || !ready || this._settlementTrafficNeedsRebuild || this._pppDirty;
      if (due && !urgent && !activeContract && jump.lastRefresh != null && ym - jump.lastRefresh < gap) {
        jump.deferred = true;
        due = false;
      } else if (urgent || (jump.deferred && ym - jump.lastRefresh >= gap)) due = true;
    }
    if (due) {
      const previousRoad = model.road, previousCompiled = this.compiled;
      model.setYear(yr);
      this.applyRegimeChange(yr);   // 区划演变：跨过调整年份时改归属并记事件（v4.14）
      if (this._graphsDirty || roadsChanged) { if (roadsChanged) city.updateStreets(); yield* city.buildGraphsGen(); this._graphsDirty = false; yield; }
      // 编译与模型刷新分多步执行；this.compiled 与模型网络在同一步内一起替换
      // 线网与线路几何没变时沿用上次的编译结果（只取决于线网和城市几何，与日期无关）：省去几十毫秒的同步编译，以及随之重建的三维轨道网格与线网缓存图（v2.6）
      const compKey = this.netVersion + ':' + (railRCs.some(d => CM.RailConcessions.available(this, d)) ? y : 0) + ':' + city.geoVer + ':' + city.terrainVer;
      const C = this._compKey === compKey && this.compiled ? this.compiled : CM.RailConcessions.compile(this.net, this);
      this._compKey = compKey;
      yield;
      const majorTrafficChange = bigChange || model.fn.key !== oldFacKey;
      yield* model.refreshCityGen(C, { forceDemand: structural || model.fn.key !== oldFacKey || !model.od, forceAccess: structural || C !== previousCompiled, ym: ym });
      this.compiled = C;
      // 平稳月只算工作日一轮并复用周末，周末由后台 liveLoop 渐进补算，避免阻塞月初日历
      const reuseWeekend = !!(ready && !bigChange && !structural && !deadline && !last &&
        previousRoad === model.road && previousCompiled === C && model.fn.key === oldFacKey);
      if (jump) jump.weekendModel = reuseWeekend ? model : null;
      yield* model.solveGen(reuseWeekend ? 1 : majorTrafficChange ? 2 : 1, reuseWeekend ? ['wd'] : undefined);
      yield* this.ensureSettlementTraffic();
      if (jump) { jump.lastRefresh = ym; jump.deferred = false; }
      model = this.model;   // 交通重建会换掉模型，后续按新模型记录背景交通基准
      this._demandRef = CM.Eras ? CM.Eras.demand(yr) : null;
    }
    if (CM.BgNet && model.bgDaily) CM.BgNet.noteBase(this);   // 背景交通线路的对比基准（v2.9）
    this.tasks.prepareTrafficReviews(this);
    if (model.hasReviewWork()) yield* model.solveReviewsGen();
    if (this.macro && CM.Macro) CM.Macro.sample(this);   // 本月的岗位与交通效率（年度 GDP 取全年平均）
    yield;
    // 经营与任务：最后按本月任务结果发放拨款
    // 满意度按周平均日（5 个工作日 + 2 个周末日）计算，通勤时间按工作日；升级过渡期内不因统计口径变化而下降
    this.econ.updateSatisfaction(model.daily, model, y, m, { protect: this.inTransition(this.ym()) });
    if (model.trafficReady()) this.tasks.rebaseCongestion(this);
    this.tasks.monthly(this).forEach((o) => this.logTask(o));
    if(model.hasReviewWork()){yield* model.solveReviewsGen();this.tasks.monthly(this).forEach(o=>this.logTask(o));}
    yield;
    if (railRCs.length) CM.RailConcessions.monthly(this);   // 国铁运营权：按合同支付月费（各线分别计费）
    if (CM.Corp && !this._twinCatchUp) this.safeStep('政府合同', null, '月度考核', () => CM.Corp.monthly(this));   // 政府合同（v2.5）：评标、履约考核与付费、招标；履约信誉影响本月拨款
    if (CM.PPP && !this._twinCatchUp) this.safeStep('PPP 合同', null, '月度结算', () => CM.PPP.monthly(this));   // 政府与社会资本合作（v3.88）：可用性付费、施工进度、特许期满移交
    if (CM.Private && !this._twinCatchUp) this.safeStep('私铁公司', null, '月度结算', () => CM.Private.monthly(this));   // 私营铁路公司（v3.91）：自有资金记账、每 6 个月自主投资决策
    if (CM.Fleet && this.fleet) this.safeStep('车队运营', null, '月度检查', () => CM.Fleet.monthly(this));   // 车队（v2.5）：高峰运力不足、列车超龄提示
    if (CM.Development) this.safeStep('站城物业', null, '月度收租', () => CM.Development.settleProperty(this));   // Starry 社区版：站城物业按成交与入驻收租，记入本月账本
    yield;
    if (CM.UrbanGrowth && !this._twinCatchUp) {
      if (CM.UrbanGrowth.monthlyGen) yield* CM.UrbanGrowth.monthlyGen(this);
      else CM.UrbanGrowth.monthly(this);
    }
    if (CM.PopFlow && CM.PopFlow.active(this) && !this._twinCatchUp) {
      this.safeStep('人口流动', null, '月度迁移', () => CM.PopFlow.monthly(this));
    }
    if (CM.Capital && !this._twinCatchUp) {
      this.safeStep('财经资本', null, '月度结算', () => CM.Capital.monthly(this));
    }
    if (CM.Fiscal && !this._twinCatchUp) {
      this.safeStep('公营财政', null, '月度审计', () => CM.Fiscal.monthly(this));
    }
    if (CM.Twin && !this._twinCatchUp) CM.Twin.monthly(this);   // 双城跨市客流与按里程票款分账
    this.econ.payGrant(y, m);
    this.econ.serviceDebt(y, m);   // 债券：到期利息与本金、逾期处理（每月一次，不会重复结算）
    this.recordHistory();
    yield;
    // 拥堵变化的年度基准：每年 1 月记一次（保留上一年的一份）；还没有时先记下当前月份
    if (m === 1 || !(this.congRef && this.congRef.year)) { const sn = this.congSnapshot(); if (sn) { const R = this.congRef || (this.congRef = {}); if (R.year && R.year.ym < sn.ym) R.yearPrev = R.year; R.year = sn; } }
    if (CM.StationPolicy) this.safeStep('车站管理', null, '闸机扩容', () => CM.StationPolicy.review(this));
    if (CM.Urban && typeof CM.Urban.step === 'function') this.safeStep('地铁带动', null, '月度统计', () => CM.Urban.step(this));
    if (CM.Eras) this.safeStep('发展阶段', null, '阶段记录', () => { const er = CM.Eras.month(this); if (er) this.logEra(er, true); });   // 历史发展阶段的开始、结束与总结（v2.2）
    if (CM.Milestones) this.safeStep('里程碑', null, '月度判定', () => CM.Milestones.onMonth(this));
    if (this.drafts) {
      for (const k in this.drafts) {
        const dk = this.drafts[k];
        if (!dk) continue;
        dk.evalVer = -1; dk.compVer = -1; dk.phaseQuote = null; dk.segmentPrices = null;
      }
    }
    if (this.draft) {
      if (!this.draft.liveSnap && this.draft.baseVer != null && this.draft.baseVer !== this.netVersion && this.draft._rebaseFailedVer !== this.netVersion && this.rebaseDraft) {
        const rb = this.rebaseDraft(this.draft);
        if (!rb || !rb.ok) this.draft._rebaseFailedVer = this.netVersion;
      }
      this.draft.evalVer = -1; this.draft.compVer = -1;
      this.invalidatePrediction('城市状态已更新（' + y + '年' + m + '月），请重新计算预测');
    }
    // 私营铁路通车（v3.88）：线网在月结算中段被改写，此刻再换网才安全（recordHistory 已用过旧模型）
    if (this._pppDirty) { this._pppDirty = false; this.refreshOperations(); }
    this.emit('month', { y: y, m: m });
    return true;   // v2.9.6：settleDay 据此确认月度账目已完整提交
  };

  // ---------------- 债券融资（经营挑战） ----------------
  Game.prototype.issueBond = function (kind, term, amount) {
    if (this.jumping || this.pending) return { ok: false, error: '正在结算，请稍候再发行债券' };
    const r = this.econ.issueBond(kind, term, amount, { y: this.clock.y, m: this.clock.m, d: this.clock.d });
    if (!r.ok) return r;
    const b = r.bond, D0 = CM.Economy.BOND_DEF[kind];
    this.rev++;
    this.logEvent({ tag: '经营', title: '发行' + D0.name + ' ' + U.fmtMoney(b.amount), desc: term + ' 年期，年利率 ' + (b.rate * 100).toFixed(2) + '%，' + (b.amort === 'equal' ? ('宽限 ' + (b.grace || 0) + ' 年后等额还本') : '每年付息、到期一次还本') + '；资金进入建设专项资金。' });
    this.emit('finance');
    return r;
  };
  Game.prototype.prepayBond = function (bondId, amount, useCapex) {
    if (this.jumping || this.pending) return { ok: false, error: '正在结算，请稍候再操作' };
    const r = this.econ.prepayBond(bondId, amount, { y: this.clock.y, m: this.clock.m, d: this.clock.d }, useCapex);
    if (!r.ok) return r;
    this.rev++;
    this.logEvent({ tag: '经营', title: '提前偿还债务 ' + r.bond.id, desc: '提前还本 ' + U.fmtMoney(r.paid) + (r.fromCapex > 0 ? ('（其中专项资金 ' + U.fmtMoney(r.fromCapex) + '）') : '') + '，无罚息。' });
    this.emit('finance');
    return r;
  };
  Game.prototype.refinanceBond = function (bondId, newTerm, toEqual) {
    if (this.jumping || this.pending) return { ok: false, error: '正在结算，请稍候再操作' };
    const r = this.econ.refinanceBond(bondId, newTerm, { y: this.clock.y, m: this.clock.m, d: this.clock.d }, toEqual);
    if (!r.ok) return r;
    this.rev++;
    this.logEvent({ tag: '经营', title: '债务展期置换 ' + r.bond.id, desc: '置换为 ' + r.bond.term + ' 年期 ' + (r.bond.rate * 100).toFixed(2) + '%（' + (r.bond.amort === 'equal' ? '等额还本' : '到期还本') + '），手续费 ' + U.fmtMoney(r.fee) + '。' });
    this.emit('finance');
    return r;
  };
  // 月度历史：客流、分担率与拥堵为周平均日（v1.9 起，tm: 2）；此前的记录为典型工作日口径（不重算）
  Game.prototype.recordHistory = function () {
    const d = this.model.daily || {}, dw = this.model.dailyWk || {}, de = this.model.dailyWe || {};
    const tot = this.city.totals();
    const last = this.econ.ledger[this.econ.ledger.length - 1];
    this.history.push({
      y: this.clock.y, m: this.clock.m, pop: tot.pop, jobs: tot.jobs, share: d.metroShare || 0, cong: d.cong || 1, commute: dw.commute || d.commute || 0,
      riders: d.metro || 0, sat: this.econ.sat, funds: this.econ.isFree() ? null : this.econ.funds, coverage: d.coverage || 0,
      debt: this.econ.isFree() ? null : this.econ.debtTotal(), capex: this.econ.isFree() ? null : this.econ.capex,
      fare: last ? last.fare : 0, ops: last ? last.ops : 0, grant: last ? last.grant : 0, stations: this.compiled.stations.length,
      trips: d.trips || 0, crowd: d.crowdShare || 0, ridersWk: dw.metro || 0, ridersWe: de.metro || 0, tm: CFG.TRAFFIC_MODEL,
    });
    if (this.history.length > 1200) this.history.shift();
  };

  // ---------------- 跳月 / 跳年 ----------------
  Game.prototype.startJump = function (months) {
    if (!Number.isInteger(months) || months <= 0 || this.settlementError || this.jumping || this.pending || this.draft?.liveSnap) return false;
    if (this.draft) this.invalidatePrediction();
    const t = U.ymIndex(this.clock.y, this.clock.m) + months;
    const ty = Math.floor(t / 12), tm = t % 12 + 1;
    const td = Math.min(this.clock.d, U.daysInMonth(ty, tm));
    const snap = this.snapshotMetrics();
    const total = Math.max(1, months * 30);
    this.jumping = { months: months, target: [ty, tm, td], from: [this.clock.y, this.clock.m, this.clock.d], snap: snap,
      ledgerStart: this.econ.isFree() ? null : Object.assign({}, this.econ.cur), progress: 0, total: total, gen: this.jumpGen(ty, tm, td, total) };
    this.prevSpeed = this.speed;
    this.speed = 0;
    this.emit('jump', this.jumping);
    return true;
  };
  Game.prototype.jumpGen = function* (ty, tm, td, total) {
    let n = Math.max(0, Math.round(this.jumping.progress * total));
    const tgt = U.ymIndex(ty, tm) * 32 + td;
    while (U.ymIndex(this.clock.y, this.clock.m) * 32 + this.clock.d < tgt && !this.econ.failed) {
      // 建设、调价或配车刚变更时，先算本线网的客流，再开始结算。
      yield* this.ensureSettlementTraffic();
      yield* this.settleDay(false);
      this.jumping.progress = Math.min(0.98, ++n / total);
      if ((n & 7) === 0) yield;
    }
    this.jumping.weekendModel = null;
    if (!this.econ.failed) yield* this.ensureSettlementTraffic();
  };
  Game.prototype.ensureSettlementTraffic = function* () {
    const model = this.model;
    if (!this._settlementTrafficNeedsRebuild) {
      try {
        if (model.trafficReady(this.jumping && this.jumping.weekendModel === model)) return;
        if (this.jumping) this.jumping.weekendModel = null;
        yield* model.solveGen(1);
        if (model.trafficReady()) return;
      } catch (error) { console.warn('客流计算异常，正在重建交通', error); }
    }
    yield* this.rebuildSettlementTraffic(model.year);
  };
  // 跳转时求解在等工作线程（v2.1）：本次先返回、不空转，分配一完成（CarPool.onReq）就立即继续，不必等下一帧
  // 时间推进卡片覆盖地图期间（v2.3）：地图降频重绘（见 main.js），只改调度、不改结算结果
  // 细粒度时间片（v2.5 性能）：每片约 10 ms，片与片之间让出主线程（输入与卡片动画照常），不等下一帧就接着算，总耗时不增加
  const nextTask = (function () {
    if (typeof MessageChannel === 'undefined') return function (f) { setTimeout(f, 0); };
    const ch = new MessageChannel(); let fn = null;
    ch.port1.onmessage = function () { const f = fn; fn = null; if (f) f(); };
    return function (f) { fn = f; ch.port2.postMessage(0); };
  })();
  Game.prototype.stepJump = function () {
    const j = this.jumping, t0 = performance.now();
    if (!j || this.model.retired) return;
    clearTimeout(j.waitTimer);
    j.waiting = false;
    while (performance.now() - t0 < CFG.perf.jumpSliceMs) {
      let r;
      try { r = j.gen.next(); }
      catch (error) { this.failSettlement(error); return; }
      if (!r.done && r.value === CM.SIM_WAIT) {
        j.waiting = true;
        const self = this;
        if (!j.resume) j.resume = function () { if (self.jumping === j && j.waiting && !self.model.retired) self.stepJump(); };
        if (CM.CarPool) CM.CarPool.onReq = j.resume;
        break;
      }
      if (r.done) {
        const [y, m, d] = j.target;
        if (!this.econ.failed && (this.clock.y !== y || this.clock.m !== m || this.clock.d !== d)) {
          this.failSettlement(new Error('时间推进未到达目标日期'));
          return;
        }
        if (CM.CarPool && CM.CarPool.onReq === j.resume) CM.CarPool.onReq = null;
        this.jumping = null;
        this.speed = 0;
        const to = [this.clock.y, this.clock.m, this.clock.d];
        const finance = j.ledgerStart ? this.econ.summarizeAdvance(j.from, to, j.ledgerStart) : null;
        const money = finance ? CM.moneyAt(CM.MAPS[this.mapId], to[0], to[1]) : null;
        const res = { from: j.from, to: to, before: j.snap, after: this.snapshotMetrics(), finance: finance, money: money, failed: this.econ.failed };
        this.emit('jumpDone', res);
        return;
      }
    }
    const now = performance.now();
    if (now - (j.shownAt || 0) > 33) { j.shownAt = now; this.emit('jumpProgress', j.progress); }
    if (!j.waiting && !j.next) {
      const self = this; j.next = true;
      nextTask(function () { j.next = false; if (self.jumping === j && !j.waiting && !self.model.retired) self.stepJump(); });
    }
  };
  Game.prototype.snapshotMetrics = function () {
    const d = this.model.daily || {};
    const tot = this.city.totals();
    let open = 0; for (let k = 0; k < this.city.regions.length; k++) open += this.city.regionOpen[k];
    const dw = this.model.dailyWk || {}, de = this.model.dailyWe || {};
    return { pop: tot.pop, jobs: tot.jobs, funds: this.econ.funds, capex: this.econ.capex, debt: this.econ.debtTotal(), share: d.metroShare || 0, cong: d.cong || 1, commute: dw.commute || d.commute || 0, riders: d.metro || 0, sat: this.econ.sat, regions: open, events: this.events.length, tasksDone: this.tasks.done.length, tasksFailed: this.tasks.failed.length,
      coverage: d.coverage || 0, stations: this.compiled.stations.length, fiscF: this.econ.fiscalFactor(), macroRecs: this.macro ? this.macro.rec.length : 0, ridersWk: dw.metro || 0, ridersWe: de.metro || 0 };
  };

  // ---------------- 建设草案（多公司独立槽位 + 安全 rebase） ----------------
  Game.prototype.draftKey = function (orgId) {
    return (orgId == null || orgId === 0) ? 'pub' : ('org:' + orgId);
  };
  Game.prototype.activeDraftKey = function () {
    const st = (CM.Private && CM.Private.planState) ? CM.Private.planState(this) : null;
    return (st && st.orgId != null) ? ('org:' + st.orgId) : 'pub';
  };
  Game.prototype.draftSlotInfo = function (key) {
    if (!key || key === 'pub') {
      return { key: 'pub', orgId: 0, name: '公营主网', shortName: '公营', color: '#2f6fb6', valid: true };
    }
    const id = Number(String(key).slice(4));
    const org = (CM.Companies && CM.Companies.get) ? CM.Companies.get(this, id) : (Array.isArray(this.companies) ? this.companies.find(function (c) { return c && c.id === id; }) : null);
    if (!org || (org.kind !== 'private' && org.kind !== 'state_rail')) {
      return { key: key, orgId: id, name: '已停用公司', shortName: '已停用', color: '#64748b', valid: false };
    }
    const sn = (CM.Private && CM.Private.shortName) ? CM.Private.shortName(org) : String(org.name || '私铁').slice(0, 4);
    return { key: key, orgId: org.id, name: org.name || sn, shortName: sn, color: org.color || '#be123c', kind: org.kind, valid: true };
  };
  Game.prototype.ensureDraft = function () {
    if (!this.drafts) this.drafts = {};
    const key = this.activeDraftKey();
    if (!this.draft || (this.draft.ownerKey && this.draft.ownerKey !== key)) {
      let existing = this.drafts[key] || null;
      if (existing && existing.baseVer != null && existing.baseVer !== this.netVersion) {
        const rb = this.rebaseDraft(existing);
        if (!rb.ok) existing = null;
      }
      if (existing) {
        this.draft = existing;
      } else {
        this.draft = {
          ownerKey: key,
          orgId: key === 'pub' ? 0 : Number(key.slice(4)),
          baseNet: M.clone(this.net),
          baseVer: this.netVersion,
          net: M.clone(this.net),
          undo: [], redo: [], ver: 1, evalVer: -1, eval: null,
          compiled: null, compVer: -1, pred: { state: 'idle' },
          _parkedCount: 0, _parkedTotal: 0,
        };
        this.drafts[key] = this.draft;
      }
      this.emit('draft');
    } else if (!this.draft.ownerKey) {
      this.draft.ownerKey = key;
      this.draft.orgId = key === 'pub' ? 0 : Number(key.slice(4));
      if (!this.draft.baseNet) this.draft.baseNet = M.clone(this.net);
      if (this.draft.baseVer == null) this.draft.baseVer = this.netVersion;
      this.drafts[key] = this.draft;
    }
    return this.draft;
  };
  Game.prototype.parkActiveDraft = function () {
    if (!this.drafts) this.drafts = {};
    const d = this.draft;
    if (!d) return null;
    if (d.liveSnap) this.endLive(false);
    if (this.model && this.model.cancelPredict) this.model.cancelPredict();
    const key = d.ownerKey || this.activeDraftKey();
    let changed = false, count = 0, total = 0;
    try {
      const ev = this.draftEval();
      changed = !!(ev && ev.changed);
      if (ev) {
        count = (ev.changes.add.length + ev.changes.mod.length + ev.changes.del.length);
        total = ev.total || 0;
      }
    } catch (e) { /* 保留 */ }
    if (!changed) {
      delete this.drafts[key];
      this.draft = null;
      return null;
    }
    d.ownerKey = key;
    d._parkedCount = count;
    d._parkedTotal = total;
    this.drafts[key] = d;
    this.draft = null;
    return d;
  };
  Game.prototype.activateDraftSlot = function (opts) {
    if (!this.drafts) this.drafts = {};
    const targetKey = this.activeDraftKey();
    if (opts && opts.adoptFromKey && opts.adoptFromKey !== targetKey && this.drafts[opts.adoptFromKey]) {
      if (!this.drafts[targetKey]) {
        const adopted = this.drafts[opts.adoptFromKey];
        delete this.drafts[opts.adoptFromKey];
        adopted.ownerKey = targetKey;
        adopted.orgId = targetKey === 'pub' ? 0 : Number(targetKey.slice(4));
        this.drafts[targetKey] = adopted;
      }
    }
    let d = this.drafts[targetKey] || null;
    let rebased = false;
    if (d && d.baseVer != null && d.baseVer !== this.netVersion) {
      const rb = this.rebaseDraft(d);
      if (rb.ok) {
        rebased = !!rb.rebased;
        if (d._parkedCount === 0) { delete this.drafts[targetKey]; d = null; }
      } else {
        delete this.drafts[targetKey];
        d = null;
      }
    }
    this.draft = d;
    return { draft: d, rebased: rebased, count: d ? (d._parkedCount || 0) : 0 };
  };
  // 把暂存草案 d 相对 d.baseNet 的增量变动安全重放（rebase）到最新 this.net 上，自动重映射新增对象 ID 防止撞车
  Game.prototype.rebaseDraft = function (d) {
    if (!d || !d.net) return { ok: false, error: '无效草案' };
    const base = d.baseNet || this.net;
    const plan = d.net;
    const cur = M.clone(this.net);
    cur.nextId = Math.max(cur.nextId || 1, plan.nextId || 1);
    const lineMap = {}, stMap = {}, segMap = {}, linkMap = {};
    const mL = function (id) { return (id != null && lineMap[id]) || id; };
    const mS = function (id) { return (id != null && stMap[id]) || id; };
    const mG = function (id) { return (id != null && segMap[id]) || id; };
    const mK = function (id) { return (id != null && linkMap[id]) || id; };
    const jsonEq = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
    const mapIdDict = function (obj, fn) {
      if (!obj || typeof obj !== 'object') return undefined;
      const out = {};
      for (const k in obj) out[fn(k)] = M.clone(obj[k]);
      return out;
    };
    const remapSvcList = function (arr) {
      if (!Array.isArray(arr)) return arr;
      return arr.map(function (sv) {
        if (!sv || typeof sv !== 'object') return sv;
        const cp = M.clone(sv);
        if (cp.from) cp.from = mS(cp.from);
        if (cp.to) cp.to = mS(cp.to);
        if (Array.isArray(cp.stops)) cp.stops = cp.stops.map(mS);
        if (Array.isArray(cp.skip)) cp.skip = cp.skip.map(mS);
        return cp;
      });
    };
    // 1) 为新增对象分配无冲突 ID
    for (const id in plan.lines) {
      if (!base.lines[id] && cur.lines[id]) lineMap[id] = M.newId(cur, 'l');
    }
    for (const id in plan.stations) {
      if (!base.stations[id] && cur.stations[id]) stMap[id] = M.newId(cur, 's');
    }
    for (const id in plan.segments) {
      if (!base.segments[id] && cur.segments[id]) segMap[id] = M.newId(cur, 'g');
    }
    if (plan.links) {
      if (!cur.links) cur.links = {};
      for (const id in plan.links) {
        if (!(base.links && base.links[id]) && cur.links[id]) linkMap[id] = M.newId(cur, 'k');
      }
    }
    // 2) 应用删除（仅删 base 中存在而 plan 中删除的对象）
    if (base.links) {
      for (const id in base.links) {
        if (!(plan.links && plan.links[id]) && cur.links && cur.links[id]) delete cur.links[id];
      }
    }
    for (const id in base.segments) {
      if (!plan.segments[id] && cur.segments[id]) delete cur.segments[id];
    }
    for (const id in base.lines) {
      if (!plan.lines[id] && cur.lines[id]) delete cur.lines[id];
    }
    // 3) 应用新增与修改的线路
    for (const id in plan.lines) {
      const L = plan.lines[id], B = base.lines[id];
      if (!B) {
        const nl = M.clone(L), nid = mL(id);
        nl.id = nid;
        if (nl.root) nl.root = mS(nl.root);
        if (Array.isArray(nl.main)) nl.main = nl.main.map(mS);
        if (nl.svcs) nl.svcs = remapSvcList(nl.svcs);
        cur.lines[nid] = nl;
      } else if (cur.lines[id]) {
        for (const k in L) {
          if (k === 'id') continue;
          if (!jsonEq(L[k], B[k])) {
            if (k === 'root') cur.lines[id].root = mS(L[k]);
            else if (k === 'main' && Array.isArray(L[k])) cur.lines[id].main = L[k].map(mS);
            else if (k === 'svcs') cur.lines[id].svcs = remapSvcList(L[k]);
            else cur.lines[id][k] = M.clone(L[k]);
          }
        }
      }
    }
    // 4) 应用新增与修改的车站（lv/pd/passing 做键级合并，避免覆盖他司新增换乘站层）
    for (const id in plan.stations) {
      const S = plan.stations[id], B = base.stations[id];
      if (!B) {
        const ns = M.clone(S), nid = mS(id);
        ns.id = nid;
        if (ns.lv) ns.lv = mapIdDict(ns.lv, mL);
        if (ns.pd) ns.pd = mapIdDict(ns.pd, mL);
        if (ns.passing) ns.passing = mapIdDict(ns.passing, mL);
        cur.stations[nid] = ns;
      } else if (cur.stations[id]) {
        const cs = cur.stations[id];
        for (const k in S) {
          if (k === 'id' || k === 'lv' || k === 'pd' || k === 'passing') continue;
          if (!jsonEq(S[k], B[k])) cs[k] = M.clone(S[k]);
        }
        for (const dictKey of ['lv', 'pd', 'passing']) {
          const pd = S[dictKey] || {}, bd = B[dictKey] || {};
          const keys = new Set(Object.keys(pd).concat(Object.keys(bd)));
          for (const lk of keys) {
            if (jsonEq(pd[lk], bd[lk])) continue;
            const mlk = mL(lk);
            if (pd[lk] === undefined) { if (cs[dictKey]) delete cs[dictKey][mlk]; }
            else { if (!cs[dictKey]) cs[dictKey] = {}; cs[dictKey][mlk] = M.clone(pd[lk]); }
          }
          if (cs[dictKey] && !Object.keys(cs[dictKey]).length) delete cs[dictKey];
        }
      }
    }
    // 5) 应用新增与修改的区段
    for (const id in plan.segments) {
      const G = plan.segments[id], B = base.segments[id];
      if (!B) {
        const ng = M.clone(G), nid = mG(id);
        ng.id = nid;
        ng.line = mL(ng.line);
        ng.a = mS(ng.a);
        ng.b = mS(ng.b);
        if (Array.isArray(ng.base)) ng.base = ng.base.map(mG);
        if (cur.lines[ng.line] && cur.stations[ng.a] && cur.stations[ng.b]) {
          cur.segments[nid] = ng;
        }
      } else if (cur.segments[id]) {
        const cg = cur.segments[id];
        for (const k in G) {
          if (k === 'id') continue;
          if (!jsonEq(G[k], B[k])) {
            if (k === 'line') cg.line = mL(G[k]);
            else if (k === 'a') cg.a = mS(G[k]);
            else if (k === 'b') cg.b = mS(G[k]);
            else if (k === 'base' && Array.isArray(G[k])) cg.base = G[k].map(mG);
            else cg[k] = M.clone(G[k]);
          }
        }
      }
    }
    // 6) 删除已无人引用的被删车站（保护其他公司新接入该站的区段）
    for (const id in base.stations) {
      if (plan.stations[id] || !cur.stations[id]) continue;
      let used = false;
      for (const gid in cur.segments) {
        const sg = cur.segments[gid];
        if (sg && (sg.a === id || sg.b === id)) { used = true; break; }
      }
      if (!used) delete cur.stations[id];
    }
    // 7) 应用新增/修改换乘通道
    if (plan.links) {
      if (!cur.links) cur.links = {};
      for (const id in plan.links) {
        const L = plan.links[id], B = base.links && base.links[id];
        if (!B) {
          const nk = M.clone(L), nid = mK(id);
          nk.id = nid; nk.a = mS(nk.a); nk.b = mS(nk.b);
          if (cur.stations[nk.a] && cur.stations[nk.b]) cur.links[nid] = nk;
        } else if (cur.links[id] && !jsonEq(L, B)) {
          const nk = M.clone(L);
          nk.a = mS(nk.a); nk.b = mS(nk.b);
          if (cur.stations[nk.a] && cur.stations[nk.b]) cur.links[id] = nk;
        }
      }
    }
    M.normalizeLevels(cur);
    M.normalizeLines(cur);
    const bad = M.validate(cur);
    if (bad) return { ok: false, error: bad };
    d.net = cur;
    d.baseNet = M.clone(this.net);
    d.baseVer = this.netVersion;
    delete d._rebaseFailedVer;
    d.undo = [];
    d.redo = [];
    d.ver++;
    d.evalVer = -1;
    d.compVer = -1;
    d.phaseQuote = null;
    d.segmentPrices = null;
    if (Array.isArray(d.phaseIds) && d.phaseIds.length) {
      d.phaseIds = d.phaseIds.map(function (id) {
        return segMap[id] || stMap[id] || id;
      }).filter(function (id) {
        return !!(cur.segments[id] || cur.stations[id]);
      });
    }
    try {
      const ev = M.evaluate(d.net, this.net, this.city, this.clock.y, this);
      d._parkedCount = ev.changed ? (ev.changes.add.length + ev.changes.mod.length + ev.changes.del.length) : 0;
      d._parkedTotal = ev.total || 0;
    } catch (e) { /* ignore */ }
    return { ok: true, rebased: true };
  };
  Game.prototype.draftSummaries = function () {
    if (!this.drafts) this.drafts = {};
    const activeKey = this.activeDraftKey();
    const out = [];
    for (const key of Object.keys(this.drafts)) {
      const d = this.drafts[key];
      if (!d) { delete this.drafts[key]; continue; }
      const info = this.draftSlotInfo(key);
      if (!info.valid) { delete this.drafts[key]; continue; }
      let count = d._parkedCount || 0, total = d._parkedTotal || 0;
      if (key === activeKey && this.draft === d) {
        try {
          const ev = this.draftEval();
          count = ev ? (ev.changes.add.length + ev.changes.mod.length + ev.changes.del.length) : 0;
          total = ev ? (ev.total || 0) : 0;
          d._parkedCount = count;
          d._parkedTotal = total;
        } catch (e) { /* ignore */ }
      }
      if (count <= 0 && key !== activeKey) { delete this.drafts[key]; continue; }
      if (count <= 0 && !this.draft) continue;
      out.push({
        key: key,
        orgId: info.orgId,
        name: info.name,
        shortName: info.shortName,
        color: info.color,
        kind: info.kind || 'public',
        count: count,
        total: total,
        active: key === activeKey && this.draft === d,
      });
    }
    out.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      if (a.key === 'pub') return -1;
      if (b.key === 'pub') return 1;
      return a.orgId - b.orgId;
    });
    return out;
  };
  // 草案编辑：出错、抛出异常或产生不完整网络时整体回滚，不留下失效轨道
  Game.prototype.edit = function (fn) {
    const d = this.ensureDraft();
    const snap = JSON.stringify(d.net);
    let r;
    try { r = fn(d.net); } catch (e) { console.error(e); r = { error: '操作未能完成，已撤回（' + e.message + '）' }; }
    if (!(r && r.error)) { const bad = M.validate(d.net); if (bad) r = { error: '操作已撤回：' + bad }; }
    if (r && r.error) {
      d.net = JSON.parse(snap); d.ver++;
      // 编译和运行中的预测可能仍引用编辑期间被改过的对象，回滚数据后一起作废。
      this.invalidatePrediction(); this.emit('draft');
      return r;
    }
    d.undo.push(snap); if (d.undo.length > 120) d.undo.shift();
    d.redo = [];
    d.ver++;
    CM.StationPolicy?.fill(this, d.net);
    this.invalidatePrediction();
    this.emit('draft');
    return r || {};
  };
  // 拖动等连续编辑：开始时记一次撤销点
  Game.prototype.beginLive = function () { const d = this.ensureDraft(); d.liveSnap = JSON.stringify(d.net); };
  Game.prototype.liveEdit = function (fn) { const d = this.ensureDraft(); fn(d.net); d.ver++; this.invalidatePrediction(); this.emit('draftLive'); };
  Game.prototype.endLive = function (changed) {
    const d = this.draft; if (!d || !d.liveSnap) return;
    if (changed) { d.undo.push(d.liveSnap); if (d.undo.length > 120) d.undo.shift(); d.redo = []; }
    else d.net = JSON.parse(d.liveSnap);
    d.liveSnap = null; d.ver++; this.invalidatePrediction(); this.emit('draft');
  };
  Game.prototype.undo = function () {
    const d = this.draft; if (!d || !d.undo.length) return false;
    d.redo.push(JSON.stringify(d.net)); d.net = JSON.parse(d.undo.pop()); d.ver++;
    this.invalidatePrediction(); this.emit('draft'); return true;
  };
  Game.prototype.redo = function () {
    const d = this.draft; if (!d || !d.redo.length) return false;
    d.undo.push(JSON.stringify(d.net)); d.net = JSON.parse(d.redo.pop()); d.ver++;
    this.invalidatePrediction(); this.emit('draft'); return true;
  };
  Game.prototype.cancelDraft = function (slotKey) {
    if (!this.drafts) this.drafts = {};
    const activeKey = this.activeDraftKey();
    const key = slotKey || activeKey;
    if (key === activeKey) {
      if (!this.draft && !this.drafts[key]) return;
      if (this.model && this.model.cancelPredict) this.model.cancelPredict();
      this.draft = null;
      delete this.drafts[key];
    } else {
      if (!this.drafts[key]) return;
      delete this.drafts[key];
    }
    this.emit('draft');
  };
  Game.prototype.draftEval = function () {
    const d = this.draft; if (!d) return null;
    if (!d.liveSnap && d.baseVer != null && d.baseVer !== this.netVersion && d._rebaseFailedVer !== this.netVersion && this.rebaseDraft) {
      const rb = this.rebaseDraft(d);
      if (!rb || !rb.ok) d._rebaseFailedVer = this.netVersion;
    }
    const fleetVer = this.fleet && this.fleet.ver;
    if (d.evalVer !== d.ver || d.evalFleetVer !== fleetVer || d.evalYear !== this.clock.y) {
      d.eval = M.evaluate(d.net, this.net, this.city, this.clock.y, this);
      if (CM.Fleet && this.fleet) CM.Fleet.draftExtra(this, d.eval);   // 随线配车（v2.5）：新线与延长后补足最低服务所需列车，费用计入建设
      d.evalVer = d.ver;
      d.evalFleetVer = fleetVer;
      d.evalYear = this.clock.y;
    }
    return d.eval;
  };
  Game.prototype.draftCompiled = function () {
    const d = this.draft; if (!d) return null;
    if (d.compVer !== d.ver) { d.compiled = CM.RailConcessions.compile(d.net, this); d.compVer = d.ver; }
    return d.compiled;
  };
  // 草案分期建设（#12）：支持勾选部分区段与车站改造分批确认，其余规划留在草案中
  Game.prototype.draftStationEdits = function (id) {
    const before = this.net.stations[id], after = this.draft && this.draft.net.stations[id];
    if (!before || !after) return [];
    const edits = [];
    if (JSON.stringify(before.passing || {}) !== JSON.stringify(after.passing || {})) edits.push('越行线');
    if (before.size !== after.size) edits.push('规模');
    if (before.pl !== after.pl) edits.push('站台长度');
    if (before.pf !== after.pf) edits.push('站台形式');
    if (before.x !== after.x || before.y !== after.y) edits.push('位置');
    if (before.type !== after.type || before.elev !== after.elev) edits.push('标高');
    if (M.platDirsChanged && M.platDirsChanged(this.net, this.draft.net, id)) edits.push('站台方向');
    if (M.stationLines(this.net, id).some(function (lid) { return this.draft.net.lines[lid] && M.platType(before, lid) !== M.platType(after, lid); }, this)) edits.push('站台层');
    return edits;
  };
  Game.prototype.draftTrackSelectable = function (s) {
    if (!s) return false;
    const before = this.net.segments[s.id];
    if (!before) return true;
    if (before.a !== s.a || before.b !== s.b || before.line !== s.line) return false;
    return ['type', 'transition', 'tunnel', 'pts', 'curve', 'speed', 'noiseBarrier'].some(function (key) { return JSON.stringify(before[key]) !== JSON.stringify(s[key]); });
  };
  // 穿过虚拟节点（v:1）找同线「真实车站 ↔ 真实车站」之间的全部原子区段组
  Game.prototype.draftVirtualGroup = function (segId) {
    const d = this.draft, plan = d && d.net;
    if (!plan || !plan.segments[segId]) return { segIds: [], a: null, b: null, hasVirt: false };
    const start = plan.segments[segId], lid = start.line;
    const adj = new Map();
    for (const id in plan.segments) {
      const s = plan.segments[id];
      if (!s || s.line !== lid) continue;
      if (!adj.has(s.a)) adj.set(s.a, []);
      if (!adj.has(s.b)) adj.set(s.b, []);
      adj.get(s.a).push(s); adj.get(s.b).push(s);
    }
    const segIds = [], seenSeg = new Set([segId]), queue = [], seenVirt = new Set(), realEnds = [];
    const visitEnd = function (sid) {
      const st = plan.stations[sid];
      if (st && M.isVirt(st)) {
        if (!seenVirt.has(sid)) { seenVirt.add(sid); queue.push(sid); }
      } else if (realEnds.indexOf(sid) < 0) {
        realEnds.push(sid);
      }
    };
    segIds.push(segId);
    visitEnd(start.a); visitEnd(start.b);
    while (queue.length) {
      const vid = queue.shift();
      for (const s of (adj.get(vid) || [])) {
        if (seenSeg.has(s.id)) continue;
        seenSeg.add(s.id);
        segIds.push(s.id);
        visitEnd(s.a); visitEnd(s.b);
      }
    }
    return {
      segIds: segIds,
      a: realEnds[0] || start.a,
      b: realEnds[1] || realEnds[0] || start.b,
      hasVirt: seenVirt.size > 0,
    };
  };
  Game.prototype.draftLineOrder = function (lid) {
    const d = this.draft;
    if (!d || !d.net || !d.net.segments) return [];
    const segs = Object.values(d.net.segments).filter(function (s) {
      return s && s.line === lid && this.draftTrackSelectable(s);
    }, this);
    if (segs.length <= 1) return segs;
    const adj = new Map();
    const deg = new Map();
    for (const s of segs) {
      if (!adj.has(s.a)) adj.set(s.a, []);
      if (!adj.has(s.b)) adj.set(s.b, []);
      adj.get(s.a).push(s); adj.get(s.b).push(s);
      deg.set(s.a, (deg.get(s.a) || 0) + 1);
      deg.set(s.b, (deg.get(s.b) || 0) + 1);
    }
    const nodes = Array.from(adj.keys());
    const isReal = function (sid) { const st = d.net.stations[sid]; return !!(st && !M.isVirt(st)); };
    const offHas = function (sid) { return !!this.net.stations[sid] && M.stationLines(this.net, sid).indexOf(lid) >= 0; }.bind(this);
    const start = nodes.find(function (sid) { return isReal(sid) && offHas(sid) && deg.get(sid) === 1; })
      || nodes.find(function (sid) { return isReal(sid) && offHas(sid); })
      || nodes.find(function (sid) { return isReal(sid) && deg.get(sid) === 1; })
      || nodes.find(function (sid) { return deg.get(sid) === 1; })
      || nodes[0];
    const out = [], seen = new Set(), q = [start];
    while (q.length) {
      const u = q.shift();
      for (const s of (adj.get(u) || [])) {
        if (seen.has(s.id)) continue;
        seen.add(s.id); out.push(s);
        q.push(s.a === u ? s.b : s.a);
      }
    }
    for (const s of segs) if (!seen.has(s.id)) out.push(s);
    return out;
  };
  // 按真实车站折叠的原子跨度列表（避免虚拟节点把一跨拆成两半导致误选阻断）
  Game.prototype.draftLineSpans = function (lid) {
    const d = this.draft, plan = d && d.net;
    if (!plan) return [];
    const ord = this.draftLineOrder(lid);
    const spans = [], seenSeg = new Set();
    for (const s of ord) {
      if (seenSeg.has(s.id)) continue;
      const grp = this.draftVirtualGroup(s.id);
      const selectable = grp.segIds.filter(function (id) { return this.draftTrackSelectable(plan.segments[id]); }, this);
      for (const id of grp.segIds) seenSeg.add(id);
      if (!selectable.length) continue;
      const isRebuild = selectable.some(function (id) { return !!this.net.segments[id]; }, this);
      const isSplit = selectable.some(function (id) {
        const sg = plan.segments[id];
        return sg && sg.base && sg.base.some(function (bid) { return !!this.net.segments[bid]; }, this);
      }, this);
      spans.push({
        key: selectable.slice().sort().join('+'),
        segIds: selectable,
        a: grp.a,
        b: grp.b,
        hasVirt: grp.hasVirt,
        isRebuild: isRebuild,
        isSplit: isSplit,
      });
    }
    return spans;
  };
  // 一键补齐同线不连通的中间缺失可选区段（含虚拟节点链）
  Game.prototype.draftPhaseFillBridge = function (ids) {
    const d = this.draft, plan = d && d.net;
    if (!d || !plan) return { ids: ids || [], added: 0 };
    const set = new Set(ids || []);
    const byLine = new Map();
    for (const id of set) {
      const s = plan.segments[id];
      if (!s) continue;
      if (!byLine.has(s.line)) byLine.set(s.line, []);
      byLine.get(s.line).push(s);
    }
    let added = 0;
    const addWithVirt = function (sid) {
      const grp = this.draftVirtualGroup(sid);
      for (const x of grp.segIds) {
        if (!set.has(x) && this.draftTrackSelectable(plan.segments[x])) { set.add(x); added++; }
      }
    }.bind(this);
    for (const [lid, pickedSegs] of byLine) {
      const all = Object.values(plan.segments).filter(function (s) { return s && s.line === lid; });
      const adj = new Map();
      for (const s of all) {
        if (!adj.has(s.a)) adj.set(s.a, []);
        if (!adj.has(s.b)) adj.set(s.b, []);
        adj.get(s.a).push({ sid: s.b, seg: s });
        adj.get(s.b).push({ sid: s.a, seg: s });
      }
      const seeds = new Set();
      for (const sid in this.net.segments) {
        const s = this.net.segments[sid];
        if (s && s.line === lid) { seeds.add(s.a); seeds.add(s.b); }
      }
      if (!seeds.size && pickedSegs.length) { seeds.add(pickedSegs[0].a); seeds.add(pickedSegs[0].b); }
      // 反复从已连通节点向未连通的选中段做 BFS 桥接
      for (let round = 0; round < 16; round++) {
        const reach = new Set(seeds);
        let grew = true;
        while (grew) {
          grew = false;
          for (const id of set) {
            const s = plan.segments[id];
            if (!s || s.line !== lid) continue;
            if (reach.has(s.a) && !reach.has(s.b)) { reach.add(s.b); grew = true; }
            else if (reach.has(s.b) && !reach.has(s.a)) { reach.add(s.a); grew = true; }
          }
        }
        const targets = new Set();
        for (const s of pickedSegs) {
          if (!reach.has(s.a)) targets.add(s.a);
          if (!reach.has(s.b)) targets.add(s.b);
        }
        if (!targets.size) break;
        const prev = new Map(), q = Array.from(reach), seen = new Set(q);
        let hit = null;
        while (q.length && !hit) {
          const u = q.shift();
          for (const e of (adj.get(u) || [])) {
            if (seen.has(e.sid)) continue;
            seen.add(e.sid);
            prev.set(e.sid, { from: u, seg: e.seg });
            if (targets.has(e.sid)) { hit = e.sid; break; }
            q.push(e.sid);
          }
        }
        if (!hit) break;
        let cur = hit;
        while (prev.has(cur)) {
          const st = prev.get(cur);
          addWithVirt(st.seg.id);
          cur = st.from;
        }
      }
    }
    const nextIds = Array.from(set);
    d.phaseIds = nextIds;
    return { ids: nextIds, added: added };
  };
  Game.prototype.draftSegRange = function (segA, segB) {
    const d = this.draft;
    if (!d || !d.net) return [];
    const sA = d.net.segments[segA], sB = d.net.segments[segB];
    if (!sA || !sB || sA.line !== sB.line) return sB && this.draftTrackSelectable(sB) ? [segB] : [];
    if (segA === segB) return [segA];
    const lid = sA.line;
    const all = Object.values(d.net.segments).filter(function (s) { return s && s.line === lid; });
    const adj = new Map();
    for (const s of all) {
      if (!adj.has(s.a)) adj.set(s.a, []);
      if (!adj.has(s.b)) adj.set(s.b, []);
      adj.get(s.a).push({ sid: s.b, seg: s });
      adj.get(s.b).push({ sid: s.a, seg: s });
    }
    const prev = new Map(), q = [sA.a, sA.b], seen = new Set(q);
    let endNode = null;
    while (q.length && !endNode) {
      const u = q.shift();
      if (u === sB.a || u === sB.b) { endNode = u; break; }
      for (const e of (adj.get(u) || [])) {
        if (e.seg.id === sA.id || seen.has(e.sid)) continue;
        seen.add(e.sid);
        prev.set(e.sid, { from: u, seg: e.seg });
        q.push(e.sid);
      }
    }
    const ids = new Set([segA, segB]);
    let cur = endNode;
    while (cur && prev.has(cur)) {
      const step = prev.get(cur);
      if (this.draftTrackSelectable(step.seg)) ids.add(step.seg.id);
      cur = step.from;
    }
    return Array.from(ids);
  };
  Game.prototype.draftAvailableBudget = function () {
    if (this.econ.isFree()) return Infinity;
    const pvOrg = CM.Private && CM.Private.planOrg ? CM.Private.planOrg(this) : null;
    if (pvOrg) {
      const rate = (CM.Private && CM.Private.centralMatchRate) ? CM.Private.centralMatchRate(this) : 0;
      return Math.max(0, (pvOrg.fin && pvOrg.fin.cash) || 0) / Math.max(0.2, 1 - rate);
    }
    if (this.econ.cityAccounts && CM.Guangfo) {
      CM.Guangfo.align(this.econ);
      let sum = 0;
      for (const id of CM.Guangfo.ids) sum += Math.max(0, this.econ.cityAccounts.cash[id] || 0) + (this.econ.cityAccounts.capital[id] || 0);
      return sum;
    }
    return Math.max(0, this.econ.funds) + Math.max(0, this.econ.capex);
  };
  Game.prototype.draftPhaseByBudget = function (ratio) {
    const d = this.draft;
    if (!d) return { ids: [], phase: null, budget: 0 };
    const r = ratio > 0 ? ratio : 1;
    const budget = this.draftAvailableBudget() * r;
    const dual = !this.econ.isFree() && !!(this.econ.cityAccounts && CM.Guangfo);
    const availBy = dual ? (function (self) {
      CM.Guangfo.align(self.econ);
      const m = {};
      for (const id of CM.Guangfo.ids) {
        m[id] = (Math.max(0, self.econ.cityAccounts.cash[id] || 0) + (self.econ.cityAccounts.capital[id] || 0)) * r;
      }
      return m;
    })(this) : null;
    const lineIds = Array.from(new Set(Object.values(d.net.segments).filter(function (s) { return this.draftTrackSelectable(s); }, this).map(function (s) { return s.line; })));
    lineIds.sort((a, b) => (this.net.lines[b] ? 1 : 0) - (this.net.lines[a] ? 1 : 0));
    const picked = [];
    const pickedSet = new Set();
    const fitPhase = function (self, ph) {
      if (!ph || ph.reason || !ph.ev) return false;
      const can = self.canConfirm(ph);
      if (!can.ok) return false;
      const netCost = Math.max(0, (ph.ev.total || 0) - (ph.ev.refund || 0));
      if (availBy && CM.Guangfo && CM.Guangfo.building) {
        const accounts = CM.Guangfo.building(self, ph.ev, ph.net);
        const refBy = {};
        for (const it of (ph.ev.refundItems || [])) {
          const cid = (it.x != null && it.y != null) ? CM.Guangfo.cityAt(self.city, it.x, it.y) : CM.Guangfo.activeCity(self);
          refBy[cid] = (refBy[cid] || 0) + (it.amount || 0);
        }
        for (const cid of CM.Guangfo.ids) {
          let cc = 0;
          for (const k in (accounts[cid] || {})) cc += accounts[cid][k] || 0;
          if (Math.max(0, cc - (refBy[cid] || 0)) > (availBy[cid] || 0) + 0.5) return false;
        }
        return true;
      }
      return netCost <= budget + 0.5;
    };
    for (const lid of lineIds) {
      const spans = this.draftLineSpans(lid);
      for (const sp of spans) {
        const addIds = sp.segIds.filter(function (id) { return !pickedSet.has(id); });
        if (!addIds.length) continue;
        const trial = picked.concat(addIds);
        const ph = this.draftPhase(trial);
        if (fitPhase(this, ph)) {
          for (const id of addIds) { picked.push(id); pickedSet.add(id); }
        } else {
          // 若当前线已有选中段，遇到超预算则不再跳选更远的断段
          if (picked.some(function (id) { return d.net.segments[id] && d.net.segments[id].line === lid; })) break;
        }
      }
    }
    // 再尝试带入独立车站改造
    for (const sid of Object.keys(d.net.stations)) {
      if (pickedSet.has(sid)) continue;
      const isNewLonely = !this.net.stations[sid] && !M.stationLines(d.net, sid).length;
      const isEdit = !!this.net.stations[sid] && this.draftStationEdits(sid).length > 0;
      if (!isNewLonely && !isEdit) continue;
      const trial = picked.concat([sid]);
      const ph = this.draftPhase(trial);
      if (fitPhase(this, ph)) {
        picked.push(sid); pickedSet.add(sid);
      }
    }
    d.phaseIds = picked;
    const phase = picked.length ? this.draftPhaseQuote(picked, true) : null;
    return { ids: picked, phase: phase, budget: budget };
  };
  Game.prototype.draftPhase = function (ids) {
    const d = this.draft;
    if (!d || d.liveSnap || !ids || !ids.length) return { reason: '请选择要建设的区段或车站改造' };
    const net = M.clone(this.net), plan = d.net;
    net.nextId = plan.nextId;
    const selected = new Set(ids), stations = new Set(), lines = new Set(), tracks = [], renovations = new Set();
    const autoBundled = [];
    const applyStEdit = function (sid) {
      if (renovations.has(sid) || !net.stations[sid] || !plan.stations[sid]) return;
      const s = plan.stations[sid];
      Object.assign(net.stations[sid], { size: s.size, pl: s.pl, pf: s.pf, x: s.x, y: s.y, type: s.type, elev: s.elev, passing: s.passing ? Object.assign({}, s.passing) : undefined });
      const station = net.stations[sid];
      const lv = {};
      for (const lid of M.stationLines(this.net, sid)) {
        const pt = M.platType(plan.lines[lid] ? s : this.net.stations[sid], lid);
        if (pt !== station.type) lv[lid] = pt;
      }
      station.lv = Object.keys(lv).length ? lv : undefined;
      station.pd = s.pd ? Object.assign({}, s.pd) : undefined;
      renovations.add(sid);
    }.bind(this);

    for (const id of Array.from(selected)) {
      if (!this.draftStationEdits(id).length) continue;
      applyStEdit(id);
    }
    // 展开既有线插站拆分出的同组兄弟区段，以及跨虚拟节点的原子区段组，防止只建一半
    const expandedSegs = new Set();
    const removedBases = new Set();
    const queueIds = Array.from(selected);
    while (queueIds.length) {
      const id = queueIds.shift();
      if (renovations.has(id) || expandedSegs.has(id)) continue;
      const s = plan.segments[id];
      if (!s) continue;
      expandedSegs.add(id);
      // 1) 自动补齐同线跨虚拟节点的伙伴区段
      const vg = this.draftVirtualGroup(id);
      if (vg.segIds.length > 1) {
        for (const vid of vg.segIds) {
          if (!expandedSegs.has(vid)) {
            queueIds.push(vid);
            const nmA = plan.stations[vg.a]?.name || '', nmB = plan.stations[vg.b]?.name || '';
            const lbl = '跨虚拟节点连段 ' + nmA + '—' + nmB;
            if (autoBundled.indexOf(lbl) < 0) autoBundled.push(lbl);
          }
        }
      }
      // 2) 仅对真实存在于正式网中的 base 段做同组插站兄弟段展开
      const offBases = (s.base || []).filter(bid => !!this.net.segments[bid]);
      if (offBases.length) {
        const bKey = offBases.slice().sort().join(',');
        for (const bid of offBases) removedBases.add(bid);
        for (const sid2 in plan.segments) {
          const s2 = plan.segments[sid2];
          if (!s2 || expandedSegs.has(sid2)) continue;
          const ob2 = (s2.base || []).filter(bid => !!this.net.segments[bid]);
          if (ob2.length && ob2.slice().sort().join(',') === bKey) {
            queueIds.push(sid2);
            autoBundled.push('同组插站区段 ' + (plan.stations[s2.a]?.name || '') + '—' + (plan.stations[s2.b]?.name || ''));
          }
        }
      }
    }
    for (const bid of removedBases) delete net.segments[bid];

    for (const id of selected) {
      if (renovations.has(id) || expandedSegs.has(id)) continue;
      const s = plan.segments[id];
      if (!s && plan.stations[id] && !net.stations[id]) {
        net.stations[id] = M.clone(plan.stations[id]); stations.add(id); continue;
      }
      if (!s || !this.draftTrackSelectable(s)) return { reason: '所选项目涉及线路拆分或重接，请一并确认整份草案' };
    }
    for (const id of expandedSegs) {
      const s = plan.segments[id];
      if (!s || !this.draftTrackSelectable(s)) return { reason: '所选项目涉及线路拆分或重接，请一并确认整份草案' };
      net.segments[id] = M.clone(s);
      tracks.push(id);
      lines.add(s.line); stations.add(s.a); stations.add(s.b);
    }
    for (const id of stations) {
      if (!net.stations[id]) net.stations[id] = M.clone(plan.stations[id]);
      else if (U.dist(net.stations[id].x, net.stations[id].y, plan.stations[id].x, plan.stations[id].y) > 0.0001) {
        if (this.draftStationEdits(id).length) {
          applyStEdit(id);
          autoBundled.push('依赖移站/改建「' + plan.stations[id].name + '」');
        } else {
          return { reason: '所选区段依赖草案中的移站，请同时勾选对应车站改造' };
        }
      }
    }
    for (const lid of lines) {
      const hasNew = tracks.some(function (id) {
        const ps = plan.segments[id];
        const hasOffBase = ps && ps.base && ps.base.some(bid => !!this.net.segments[bid]);
        return !this.net.segments[id] && !hasOffBase && ps.line === lid;
      }, this);
      if (hasNew && Object.values(this.net.segments).some(function (s) {
        if (s.line !== lid || removedBases.has(s.id)) return false;
        if (plan.segments[s.id] && plan.segments[s.id].line === lid) return false;
        // 若旧段只是被草案原地拆分（插站/插虚拟点），不勾选拆分时正式网原段完好，不阻断单独建延长段
        const splitInPlan = Object.values(plan.segments).some(ps => ps && ps.line === lid && ps.base && ps.base.indexOf(s.id) >= 0);
        return !splitInPlan;
      })) {
        return { reason: '所选线路含拆除或改属，需与重建区段一起确认' };
      }
      const segs = Object.values(net.segments).filter(function (s) { return s.line === lid; });
      if (!segs.length) continue;
      const reached = new Set([segs[0].a]);
      for (let size = 0; size !== reached.size;) {
        size = reached.size;
        for (const s of segs) if (reached.has(s.a) || reached.has(s.b)) { reached.add(s.a); reached.add(s.b); }
      }
      if (!net.lines[lid]) {
        const l = plan.lines[lid];
        net.lines[lid] = Object.assign({}, M.clone(l), { root: reached.has(l.root) ? l.root : segs[0].a });
      }
      if (segs.some(function (s) { return !reached.has(s.a); })) net.lines[lid].phased = true;
    }
    const candidate = M.clone(net);
    for (const id of tracks) {
      const s = candidate.segments[id];
      for (const sid of [s.a, s.b]) {
        const station = candidate.stations[sid];
        if (!station.lv) station.lv = {};
        station.lv[s.line] = M.platType(plan.stations[sid], s.line);
      }
    }
    // 自动捆绑两端车站均已在本期/正式网中落地的草案新增换乘通道
    if (plan.links) {
      if (!candidate.links) candidate.links = {};
      for (const id in plan.links) {
        if (this.net.links && this.net.links[id]) continue;
        const lk = plan.links[id];
        if (!lk || !candidate.stations[lk.a] || !candidate.stations[lk.b]) continue;
        candidate.links[id] = M.clone(lk);
        autoBundled.push('换乘通道 ' + candidate.stations[lk.a].name + '–' + candidate.stations[lk.b].name);
      }
    }
    M.normalizeLevels(candidate);
    const ev = M.evaluate(candidate, this.net, this.city, this.clock.y, this);
    if (CM.Fleet && this.fleet) CM.Fleet.draftExtra(this, ev, CM.RailConcessions.compile(candidate, this));
    return { net: candidate, ev: ev, selected: selected, stations: stations, tracks: tracks, renovations: renovations, autoBundled: autoBundled };
  };
  Game.prototype.draftPriceKey = function () {
    return [this.draft.ver, this.netVersion, this.clock.y, this.city.geoVer, this.city.lockVer, (this.fleet && this.fleet.ver) || 0].join('|');
  };
  Game.prototype.draftPhaseQuote = function (ids, refresh) {
    const d = this.draft;
    if (!d || d.liveSnap || !ids || !ids.length) return this.draftPhase(ids);
    const key = this.draftPriceKey() + '|' + ids.slice().sort().join(',');
    if (refresh || !d.phaseQuote || d.phaseQuote.key !== key) d.phaseQuote = { key: key, phase: this.draftPhase(ids) };
    return d.phaseQuote.phase;
  };
  Game.prototype.draftSegmentPrices = function () {
    const d = this.draft, key = this.draftPriceKey();
    if (!d.segmentPrices || d.segmentPrices.key !== key) {
      const ev = this.draftEval(), rows = new Map(), stations = new Map(), lines = new Map(), renovations = new Map();
      for (const id of Object.keys(this.net.stations)) if (this.draftStationEdits(id).length) renovations.set(id, 0);
      for (const s of Object.values(d.net.stations)) if (!this.net.stations[s.id] && !M.stationLines(d.net, s.id).length) renovations.set(s.id, 0);
      const add = function (map, id, row) { if (!map.has(id)) map.set(id, []); map.get(id).push(row); };
      for (const s of Object.values(d.net.segments)) {
        if (!this.draftTrackSelectable(s)) continue;
        const row = { track: 0, station: 0, fleet: 0 };
        rows.set(s.id, row);
        if (!this.net.segments[s.id]) { add(stations, s.a, row); add(stations, s.b, row); }
        add(lines, s.line, row);
      }
      let other = 0;
      for (const it of ev.items) {
        const row = rows.get(it.ref), stops = stations.get(it.ref), route = lines.get(it.ref);
        if (row) row.track += it.amount;
        else if (renovations.has(it.ref)) renovations.set(it.ref, renovations.get(it.ref) + it.amount);
        else if (stops) for (const share of stops) share.station += it.amount / stops.length;
        else if (route) for (const share of route) share.fleet += it.amount / route.length;
        else other += it.amount;
      }
      d.segmentPrices = { key: key, rows: rows, renovations: renovations, other: other, total: ev.total };
    }
    return d.segmentPrices;
  };
  Game.recordNetworkHistory = function (state, targetNet, at) {
    const off = state.net, gone = state.netGone || { stations: {}, segments: {}, lines: {} }, merges = targetNet.stationMerges;
    let any = false;
    const keepLine = function (lid) { const L = off.lines[lid]; if (L) gone.lines[lid] = { id: lid, name: L.name, color: L.color }; };
    for (const id in off.segments) {
      const o = off.segments[id], s = targetNet.segments[id];
      const rewired = s && merges && (merges[o.a] === s.a || merges[o.b] === s.b);
      if (s && !rewired) {
        if (o.line !== s.line) { s.lh = (o.lh || []).concat([[at[0], at[1], o.line]]); keepLine(o.line); any = true; }
        continue;
      }
      const key = rewired ? id + '@' + at.join('-') : id;
      if (!gone.segments[key]) {
        gone.segments[key] = { id: key, line: o.line, a: o.a, b: o.b, type: o.type, pts: o.pts || undefined,
          curve: o.curve || undefined, built: o.built || null, replayFrom: o.replayFrom, lh: o.lh || undefined, gone: at };
        keepLine(o.line); any = true;
      }
      if (rewired) { s.replayFrom = at; delete s.lh; }
    }
    for (const id in off.stations) {
      const s = off.stations[id], next = targetNet.stations[id];
      if (!next || (!M.isVirt(s) && M.isVirt(next))) { gone.stations[id] = Object.assign(M.clone(s), { built: s.built || null, gone: at }); any = true; }
    }
    for (const id in off.lines) if (!targetNet.lines[id]) { keepLine(id); any = true; }
    if (off.links) for (const id in off.links) {
      const o = off.links[id];
      if (!o) continue;
      if (!targetNet.links || !targetNet.links[id]) {
        gone.links = gone.links || {};
        gone.links[id] = Object.assign(M.clone(o), { built: o.built || null, gone: at });
        any = true;
      }
    }
    if (any) state.netGone = gone;
  };
  Game.prototype.canConfirm = function (phase) {
    if (phase && phase.reason) return { ok: false, reason: phase.reason };
    const ev = phase ? phase.ev : this.draftEval();
    if (!ev) return { ok: false, reason: '没有草案' };
    if (this.draft && this.draft.liveSnap) return { ok: false, reason: '请先松开鼠标或结束当前拖动，再确认建设' };
    const partnerChg = !phase && CM.Twin && CM.Twin.partnerChanged(this);
    if (!ev.changed && !partnerChg) return { ok: false, reason: '草案没有变化' };
    if (ev.conflicts.length) return { ok: false, reason: phase ? ('本期所选存在冲突：' + ev.conflicts[0].msg) : ('存在 ' + ev.conflicts.length + ' 处冲突，需先解决') };
    const targetNet = phase ? phase.net : this.draft.net;
    let pvRes = null, dfPlan = null;
    const pvPlan = CM.Private && CM.Private.planOrg ? CM.Private.planOrg(this) : null;
    if (pvPlan && CM.Private.evaluateDraft) {
      pvRes = (CM.DraftFinance && CM.DraftFinance.evaluatePrivate)
        ? CM.DraftFinance.evaluatePrivate(this, ev, targetNet, pvPlan)
        : CM.Private.evaluateDraft(this, ev, targetNet, pvPlan);
      if (!pvRes || !pvRes.ok) return { ok: false, reason: (pvRes && pvRes.reason) || '私铁规划校验未通过' };
      if (!pvRes.afford) return { ok: false, reason: pvRes.reason || '资金或财承不足', priv: pvRes };
    } else {
      if (CM.Private && CM.Private.checkOwnershipGuard) {
        const guard = CM.Private.checkOwnershipGuard(this, ev, targetNet, null);
        if (guard && !guard.ok) return guard;
      }
      if (CM.DraftFinance && CM.DraftFinance.evaluatePublic) {
        dfPlan = CM.DraftFinance.evaluatePublic(this, ev, targetNet);
        if (!dfPlan.ok || !dfPlan.afford) return { ok: false, reason: dfPlan.reason || '资金或融资额度不足', dfPlan: dfPlan };
      } else {
        const accounts = this.econ.cityAccounts && CM.Guangfo ? CM.Guangfo.building(this, ev, targetNet) : null;
        const refAmt = ev.refund || 0;
        const refBy = (this.econ.cityAccounts && CM.Guangfo && refAmt > 0.5 && ev.refundItems && ev.refundItems.length) ? (function () {
          const map = CM.Guangfo.pair(0, 0);
          for (const it of ev.refundItems) {
            const cid = (it.x != null && it.y != null) ? CM.Guangfo.cityAt(this.city, it.x, it.y) : CM.Guangfo.activeCity(this);
            map[cid] = (map[cid] || 0) + (it.amount || 0);
          }
          return map;
        }).call(this) : null;
        let short = null;
        if (accounts && CM.Guangfo && !this.econ.isFree()) {
          const A = this.econ.cityAccounts; CM.Guangfo.align(this.econ);
          short = CM.Guangfo.ids.find(function (id) {
            let cost = 0;
            for (const k in (accounts[id] || {})) cost += accounts[id][k] || 0;
            const avail = Math.max(0, A.cash[id] || 0) + (A.capital[id] || 0) + (refBy ? (refBy[id] || 0) : 0);
            return cost > 0.5 && cost > avail + 0.5;
          }) || null;
        } else {
          short = this.econ.shortBuildAccount ? this.econ.shortBuildAccount(Math.max(0, ev.total - refAmt), accounts) : null;
        }
        if (short) return { ok: false, reason: CM.Guangfo.names[short] + '账户资金不足，无法共同确认这份草案' };
        const netCost = Math.max(0, ev.total - refAmt);
        if (!accounts && !this.econ.canAffordBuild(netCost, null)) return { ok: false, reason: '资金不足：需要 ' + U.fmtMoney(netCost) + (refAmt > 0.5 ? '（已抵扣回款 ' + U.fmtMoney(refAmt) + '）' : '') + '，当前一般资金 ' + U.fmtMoney(this.econ.funds) + (this.econ.capex > 0.5 ? ' + 建设专项资金 ' + U.fmtMoney(this.econ.capex) : '') };
      }
    }
    if (this.jumping || this.pending) return { ok: false, reason: '正在结算，请稍候' };
    if (!phase && CM.Twin) { const joint = CM.Twin.jointCheck(this); if (joint && !joint.ok) return joint; }
    return pvRes ? { ok: true, priv: pvRes } : (dfPlan ? { ok: true, dfPlan: dfPlan } : { ok: true });
  };
  Game.prototype.confirmDraft = function (phaseIds) {
    const partial = Array.isArray(phaseIds) && phaseIds.length > 0;
    const phase = partial ? this.draftPhaseQuote(phaseIds, true) : null;
    const can = this.canConfirm(phase);
    if (!can.ok) return can;
    const d = this.draft, ev = partial ? phase.ev : this.draftEval(), targetNet = partial ? phase.net : d.net, beforeNet = M.clone(this.net);
    const pendingTwin = !partial && CM.Twin ? CM.Twin.pendingFor(this) : null;
    const neighborNet = !partial ? d.net.__twin : null;
    const evaluation = neighborNet && CM.Twin ? CM.Twin.partnerEval(this) : null;
    const usePending = !(evaluation && evaluation.changed) && !!pendingTwin;
    const neighborEval = usePending ? pendingTwin.eval : evaluation;
    let neighborPlan = null;
    if (!partial && CM.Twin && (usePending || (neighborEval && neighborEval.changed))) {
      try { neighborPlan = CM.Twin.preparePartner(this, usePending ? pendingTwin.net : neighborNet, neighborEval); }
      catch (error) { return { ok: false, reason: '邻城草案未能确认：' + error.message }; }
    }
    if (!partial) delete d.net.__twin;
    // 扣费（按类别记入当月收支）；私铁规划模式走私企自筹 + 中央配套 + 本市补差
    const pvPlan = CM.Private && CM.Private.planOrg ? CM.Private.planOrg(this) : null;
    let pvCommit = null, dfCommit = null;
    if (pvPlan && CM.Private.evaluateDraft && CM.Private.commitManualDraft) {
      const pv = can.priv || ((CM.DraftFinance && CM.DraftFinance.evaluatePrivate) ? CM.DraftFinance.evaluatePrivate(this, ev, targetNet, pvPlan) : CM.Private.evaluateDraft(this, ev, targetNet, pvPlan));
      if (!pv || !pv.ok || !pv.afford) return { ok: false, reason: (pv && pv.reason) || '私铁董事会审查未通过' };
      if (ev.refund > 0.5 && pvPlan.fin) pvPlan.fin.cash = (pvPlan.fin.cash || 0) + ev.refund;
      pvCommit = (CM.DraftFinance && CM.DraftFinance.commitPrivate && pv.hasCustomLineFunding)
        ? CM.DraftFinance.commitPrivate(this, pv, targetNet, beforeNet, ev)
        : CM.Private.commitManualDraft(this, pv, targetNet, beforeNet, ev);
    } else if (can.dfPlan && can.dfPlan.hasNonFiscal && CM.DraftFinance && CM.DraftFinance.commitPublic) {
      dfCommit = CM.DraftFinance.commitPublic(this, can.dfPlan, ev, targetNet, beforeNet);
    } else {
      // 非 BRT 公交改线/撤站回款先于扣费入账
      if (ev.refund > 0.5) {
        let refundAcct = null;
        if (this.econ.cityAccounts && CM.Guangfo) {
          refundAcct = CM.Guangfo.pair(0, 0);
          for (const it of ev.refundItems || []) {
            const cid = (it.x != null && it.y != null) ? CM.Guangfo.cityAt(this.city, it.x, it.y) : CM.Guangfo.activeCity(this);
            refundAcct[cid] = (refundAcct[cid] || 0) + (it.amount || 0);
          }
        }
        this.econ.income('refund', ev.refund, refundAcct);
        this.econ.log('refund', ev.refund, 'gen', '公交改线/撤站回款', { y: this.clock.y, m: this.clock.m, d: this.clock.d });
      }
      // 建设费用先从建设专项资金（债券募集）支付，不足部分用一般资金
      const accounts = this.econ.cityAccounts && CM.Guangfo ? CM.Guangfo.building(this, ev, targetNet) : null;
      this.econ.spendBuild(ev.byKind, '地铁建设（' + ev.changes.add.length + ' 项新建、' + ev.changes.mod.length + ' 项修改）', { y: this.clock.y, m: this.clock.m, d: this.clock.d }, false, accounts);
    }
    // 跨私铁/国铁换乘通道附加费（0.25×）：直接打入对应私铁/国铁公司现金账户
    if (ev.linkPrivPayouts && ev.linkPrivPayouts.length && Array.isArray(this.companies)) {
      for (const p of ev.linkPrivPayouts) {
        if (!(p.amount > 0) || !p.cos || !p.cos.length) continue;
        const share = p.amount / p.cos.length;
        for (const cid of p.cos) {
          const co = (CM.Companies && CM.Companies.get) ? CM.Companies.get(this, cid) : this.companies.find(function (c) { return c && c.id === cid; });
          if (!co) continue;
          if (!co.fin) co.fin = { cash: 0 };
          co.fin.cash = (co.fin.cash || 0) + share;
          co.fin.linkFeeTotal = (co.fin.linkFeeTotal || 0) + share;
        }
      }
    }
    // 建设凭证随车站与轨道保存（上游 v3.0）：编号标识同一笔费用，共线区段只计一次
    this.buildSeq = (this.buildSeq || 0) + 1;
    M.recordBuildPayments(targetNet, ev.items || [], this.buildSeq);
    // 考古发现（v3.0）：保护区内的地下工点在这里判定一次（草案和原线网都还在），发现后另付调查与保护费，工期不变
    const arch = CM.Traits && CM.Traits.Arch.on() ? CM.Traits.Arch.judge(this, ev) : null;
    for (const dm of ev.demolitions) this.city.demolish(dm.c, dm.frac);
    for (const id in targetNet.stations) if (!this.net.stations[id]) targetNet.stations[id].built = [this.clock.y, this.clock.m];
    // 新建、改建与搬迁后的位置成为新的“付费选址”，之后的免费微调以此为基准
    for (const id in targetNet.stations) { const s = targetNet.stations[id], o = this.net.stations[id]; if (o && !s.site) s.site = [o.x, o.y]; }
    for (const id of ev.siteReset || []) { const s = targetNet.stations[id]; if (s) s.site = [s.x, s.y]; }
    for (const id in targetNet.segments) {
      const s = targetNet.segments[id];
      if (!this.net.segments[id] && !(s.tk && s.built && s.tkSplit)) s.built = [this.clock.y, this.clock.m];
      if (s.tkSplit) s.replayFrom = [this.clock.y, this.clock.m];
      delete s.tkSplit;
    }
    // 新建换乘通道的建成月份在确认当月落账，用于回放按月显示
    if (targetNet.links) for (const id in targetNet.links) {
      const l = targetNet.links[id];
      if (l && (!this.net.links || !this.net.links[id])) l.built = [this.clock.y, this.clock.m];
    }
    // 轨道的“已付费长度”：之后的免费小幅调整以此为基准累计
    for (const id in targetNet.segments) { const v = ev.paidLen && ev.paidLen[id]; if (v != null) targetNet.segments[id].paidLen = Math.round(v); }
    // 收藏：记下被拆除或改名对象的最新名称（读档后已拆除的收藏仍显示原名）
    const fv = this.favs; fv.names = fv.names || {};
    for (const id of fv.stations) { const s = targetNet.stations[id] || this.net.stations[id]; if (s) fv.names[id] = s.name; }
    for (const id of fv.lines) { const L = targetNet.lines[id] || this.net.lines[id]; if (L) fv.names[id] = L.name; }
    M.normalizeLines(targetNet);
    for (const id in targetNet.segments) targetNet.segments[id].base = null;
    const summary = ev.changes.add.length + ' 项新建、' + ev.changes.mod.length + ' 项修改、' + ev.changes.del.length + ' 项拆除';
    // 拥堵变化的对比基准：新增车站的建设确认前，记下此刻的工作日早高峰道路拥堵（拥堵图层「建设以来」与之对比）
    const newSt = Object.keys(targetNet.stations).filter(function (id) { return !this.net.stations[id]; }, this);
    if (newSt.length) {
      const sn = this.congSnapshot();
      if (sn) { const names = Array.from(ev.affectedLines).map(function (lid) { return targetNet.lines[lid] && targetNet.lines[lid].name; }).filter(Boolean); sn.label = names.length ? names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '') : newSt.length + ' 座新站'; (this.congRef || (this.congRef = {})).build = sn; }
    }
    // 线网成长回放：记下拆除的站线、合并前的轨道端点与拆除的换乘通道
    const merges = targetNet.stationMerges;
    Game.recordNetworkHistory(this, targetNet, [this.clock.y, this.clock.m]);
    const netBefore = this.net;
    delete targetNet.stationMerges;
    this.net = targetNet;
    this.netVersion++;
    this.rev++;
    this.compiled = CM.RailConcessions.compile(this.net, this);
    if (CM.Fleet && this.fleet) {
      if (!pvCommit) CM.Fleet.applyAdd(this, ev.fleetAdd);
      CM.Fleet.sync(this, merges);
      if (pvCommit && CM.Private && CM.Private.afterCommitManualDraft) CM.Private.afterCommitManualDraft(this, pvCommit);
      this.fleet.ver++;
    }   // 随线配车落实；私铁规划由私企自配初配车队
    if (CM.OpsAlerts) { try { CM.OpsAlerts.restructure(this, netBefore); } catch (e) { console.error(e); } }   // 贯通、拆开后地铁芯的历史记录跟着调整（只影响显示）
    this.model.cancelPredict();
    // 沿线拆迁减少了人口与就业：标记需求脏位，由求解器在后台分帧异步重建，避免确认建设瞬间同步卡顿
    if (ev.demolitions.length) {
      this.model.demolishVer = (this.model.demolishVer || 0) + 1;
      this.model.demandDirty = true;
    }
    this.model.setNetwork(this.compiled);
    this._impactPlan = { before: beforeNet, version: this.netVersion, lines: Array.from(ev.affectedLines), cost: ev.total || 0, summary: summary };
    this.impactReport = { status: 'waiting', at: [this.clock.y, this.clock.m] };
    if (neighborPlan && CM.Twin) CM.Twin.commitPartner(this, neighborPlan, neighborEval, usePending);
    let remainCount = 0;
    if (partial) {
      // 把已落地的 built / site / paidLen / pay / links 同步回剩余草案，若仍有未建项目则保留草案供下期继续确认
      for (const id in targetNet.stations) {
        if (d.net.stations[id]) Object.assign(d.net.stations[id], { built: targetNet.stations[id].built, site: targetNet.stations[id].site, pay: targetNet.stations[id].pay });
      }
      for (const id in targetNet.segments) {
        if (d.net.segments[id]) {
          Object.assign(d.net.segments[id], { built: targetNet.segments[id].built, paidLen: targetNet.segments[id].paidLen, pay: targetNet.segments[id].pay });
          delete d.net.segments[id].base;
          delete d.net.segments[id].tkSplit;
        }
      }
      if (targetNet.links) {
        d.net.links = d.net.links || {};
        for (const id in targetNet.links) {
          if (d.net.links[id]) d.net.links[id].built = targetNet.links[id].built;
        }
      }
      const rest = M.evaluate(d.net, this.net, this.city, this.clock.y, this);
      const activeKey = this.activeDraftKey();
      if (rest.changed) {
        remainCount = (rest.changes.add.length + rest.changes.mod.length + rest.changes.del.length);
        d.baseNet = M.clone(this.net); d.baseVer = this.netVersion;
        d.undo = []; d.redo = [];
        d.phaseIds = []; d.phaseQuote = null; d.segmentPrices = null;
        d.ver++; d.evalVer = -1; d.compVer = -1;
        d._parkedCount = remainCount; d._parkedTotal = rest.total || 0;
        if (this.drafts) this.drafts[activeKey] = d;
        this.invalidatePrediction('已确认本期建设，剩余草案需重新预测');
      } else {
        if (this.drafts) delete this.drafts[activeKey];
        this.draft = null;
      }
    } else {
      if (this.drafts) delete this.drafts[this.activeDraftKey()];
      this.draft = null;
    }
    if (pvCommit) {
      const pvv = pvCommit.pv, coNm = pvCommit.org.name;
      const feeDesc = '私企自筹 ' + U.fmtMoney(pvv.privPay) + '，中央配套 ' + U.fmtMoney(pvv.centralGrant) +
        (pvv.gap > 0 ? ('，本市补差 ' + (pvv.coPayMode === 'ppp' ? (U.fmtMoney(pvv.govApM) + '/月') : U.fmtMoney(pvv.govUpfront))) : '，本市 0 元');
      this.logEvent({ tag: '建设', title: '私铁规划建成投运（' + coNm + '）', desc: summary + ' · ' + feeDesc });
      this.tasks?.quickCheck?.(this).forEach((o) => this.logTask(o));
      if (CM.Milestones) CM.Milestones.onNetwork(this);
      this.emit('network');
      this.emit('draft');
      this.emit('toast', { kind: 'good', text: '【' + coNm + '】建成投运（' + (pvv.gap === 0 ? '本市 0 元' : ('本市补差 ' + (pvv.coPayMode === 'ppp' ? (U.fmtMoney(pvv.govApM) + '/月') : U.fmtMoney(pvv.govUpfront)))) + '）' });
    } else {
      const refAmt = ev.refund || 0;
      const costDesc = dfCommit
        ? ('，财政现付 ' + U.fmtMoney(can.dfPlan.totals.fiscal) + dfCommit.summary)
        : (refAmt > 0.5
          ? (ev.total <= 0.5 ? ('，回款 +' + U.fmtMoney(refAmt)) : (ev.total >= refAmt ? ('，费用 ' + U.fmtMoney(ev.total - refAmt) + '（含公交回款 ' + U.fmtMoney(refAmt) + '）') : ('，净回款 +' + U.fmtMoney(refAmt - ev.total))))
          : (ev.total > 0 ? '，费用 ' + U.fmtMoney(ev.total) : '，无费用'));
      this.logEvent({ tag: '建设', title: '建设完成并投入运营', desc: summary + costDesc });
      this.tasks?.quickCheck?.(this).forEach((o) => this.logTask(o));
      if (CM.Milestones) CM.Milestones.onNetwork(this);
      this.emit('network');
      this.emit('draft');
      this.emit('toast', { kind: 'good', text: (remainCount > 0 ? ('本期已建成投运，剩余 ' + remainCount + ' 项规划保留在草案蓝图中') : '建设完成，已投入运营') + (refAmt > 0.5 ? (ev.total >= refAmt ? '（净 ' + U.fmtMoney(ev.total - refAmt) + '，含回款 ' + U.fmtMoney(refAmt) + '）' : '（净回款 +' + U.fmtMoney(refAmt - ev.total) + '）') : (ev.total > 0 ? '（' + U.fmtMoney(ev.total) + '）' : '')) });
    }
    if (arch && arch.finds.length) this.emit('archaeo', arch);   // 界面自动打开城市特色页的考古发现
    this.emit('autosave', 'build');
    return { ok: true };
  };

  // 运营组织变化（运行交路，v2.5）：不改动轨道、不收费，立即重新编译并按新的路线求解；草案随之重新检查
  Game.prototype.refreshOperations = function () {
    this.netVersion++; this.rev++;
    this.compiled = CM.RailConcessions.compile(this.net, this);
    if (CM.Fleet && this.fleet) { CM.Fleet.sync(this); this.fleet.ver++; }
    this.model.cancelPredict();
    this.model.setNetwork(this.compiled);
    const d = this.draft;
    if (d) {
      // 运营组织调整（调交路/配车）未增删正式线网拓扑时，直接同步 baseVer/baseNet 保留玩家撤销栈
      const bn = d.baseNet;
      if (bn && Object.keys(bn.lines).length === Object.keys(this.net.lines).length &&
          Object.keys(bn.stations).length === Object.keys(this.net.stations).length &&
          Object.keys(bn.segments).length === Object.keys(this.net.segments).length) {
        d.baseVer = this.netVersion;
        d.baseNet = M.clone(this.net);
      }
      d.compVer = -1; d.evalVer = -1; this.invalidatePrediction();
    }
    this.emit('network');
    this.emit('autosave', 'build');
  };
  // 预测
  Game.prototype.invalidatePrediction = function (msg) {
    const d = this.draft; if (!d) return;
    d.autoVer = null;   // 票价、月份等外部条件变化时，即使草案版本没变也要允许自动重算。
    if (d.pred.state === 'running') this.model.cancelPredict();
    if (d.pred.state !== 'idle') d.pred = { state: 'stale', msg: msg || '草案已修改，预测需要重新计算', last: d.pred.result || d.pred.last };
    this.emit('prediction');
  };
  Game.prototype.requestPrediction = function (phaseIds) {
    const d = this.draft; if (!d) return;
    if (this.pending || this.jumping || this._settlementTrafficNeedsRebuild || this.model.refreshing) {
      this.invalidatePrediction('正在进行城市结算，请稍后重新计算预测');
      return;
    }
    const usePhase = Array.isArray(phaseIds) && phaseIds.length > 0;
    const phase = usePhase ? this.draftPhaseQuote(phaseIds, true) : null;
    if (usePhase && (!phase || phase.reason)) {
      this.invalidatePrediction((phase && phase.reason) || '所选本期规划无法预测');
      return;
    }
    const ev = phase ? phase.ev : this.draftEval();
    const C = phase ? CM.RailConcessions.compile(phase.net, this) : this.draftCompiled();
    const ver = d.ver;
    const affected = Array.from(ev.affectedLines);
    const phaseLabel = phase ? ('本期（' + phase.tracks.length + ' 段' + (phase.renovations && phase.renovations.size ? ' · ' + phase.renovations.size + ' 站改建' : '') + '）') : null;
    const self = this;
    const prediction = d.pred = { state: 'running', progress: 0, ver: ver, phaseLabel: phaseLabel };
    const gen = this.model.predict(C, affected, function (res) {
      if (self.draft !== d || d.pred !== prediction) return;
      res.conditions.y = self.clock.y; res.conditions.m = self.clock.m;
      if (phaseLabel) res.phaseLabel = phaseLabel;
      self.draft.pred = { state: 'done', result: res, ver: ver, phaseLabel: phaseLabel };
      self.emit('prediction');
    });
    prediction.gen = gen;
    this.emit('prediction');
  };

  // ---------------- 查询 ----------------
  // 跨境附加费（v2.7，城市连接）：按接驳口单独设，折合成接驳口车站的进站成本后重新计算出行选择；0 表示不收
  Game.prototype.setCrossFee = function (id, v) {
    const c = this.econ.cross, old = c[id] || 0;
    if (!Number.isFinite(+v) || !CM.Fac.list(this.city).some(f => f.id === id && f.ext && f.ext.gate)) return false;
    v = Math.max(0, +v);
    if (v === old) return false;
    if (v > 0) c[id] = v; else delete c[id];
    this.rev++;
    this.model.cancelPredict();
    this.model.setNetwork(this.compiled, true);
    this.invalidatePrediction('跨境附加费已修改，建设预测需要重新计算');
    this.touch();
    return true;
  };


  Game.prototype.zoneName = function (z) {
    const m = this.model;
    const x = m.zCx[z], y = m.zCy[z];
    let best = null, bd = 1e9;
    for (const p of D.places) { const d = U.dist(x, y, p[1], p[2]); if (d < bd) { bd = d; best = p[0]; } }
    // 附近有地名时只说地名（v2.6.1 玩家反馈）：片区按街道划分、范围很大，「石榴岗一带（官洲·生物岛）」读起来像在岛上
    if (bd < 5) return best + '一带';
    const rg = this.city.regionAt(x, y);
    return '片区' + (rg ? '（' + rg.name.replace(/（.*）/, '') + '）' : '');
  };
  // 片区早高峰拥堵：默认工作日（通勤口径）
  Game.prototype.zoneCong = function (z, dt) {
    const model = this.model, P = model.resultsFor(dt === 'we' ? 'we' : 'wd').per[0], road = model.road;
    let num = 0, den = 0;
    for (let a = 0; a < road.nA; a++) {
      if (model.arcZone[a] !== z) continue;
      const v = P.arcVol[a]; if (v <= 0) continue;
      num += v * road.arcLen[a] * (P.arcTime[a] / road.arcT0[a]); den += v * road.arcLen[a];
    }
    return den > 0 ? num / den : 1;
  };
  // 发展阶段名称：由各地图的场景数据提供（stages 为 [截止年份（不含）, 名称]，stageLast 为史料截止前的最后阶段）
  Game.prototype.stageName = function () {
    // 历史发展阶段（v2.2）：有 DATA.eras 的地图显示当前阶段名称
    if (CM.Eras && CM.Eras.enabled()) { const e = CM.Eras.current(this.year()); if (e) return e.name; }
    const y = this.clock.y;
    for (const s of D.stages || []) if (y < s[0]) return s[1];
    if (y <= CFG.growth.histEnd) return D.stageLast || '发展期';
    return D.fictional ? '持续发展' : '模拟未来';
  };

  // 地铁带动发展（v2.3 玩家反馈：城市发展在很大程度上受地铁建设影响）：每座运营车站对周边约 1 km 产生吸引，
  // 强度 = 基础 + 换乘（每多一条线）+ 客流 + 车站商业开发，开通后约 4 年逐步形成（先快后慢）。
  // 返回每格的吸引值 field、线网成熟度 M（按地铁覆盖比例）与车站吸引的权重 w；每月一次，按车站数 × 周边格子计算
  Game.prototype.metroPull = function () {
    const m = this.model, net = m.net, C = net && net.C, acc = net && net.acc, city = this.city, W = city.W, H = city.H, G = CFG.metroLed;
    if (!C || !C.stations.length || !acc || !G) return null;
    const sd = m.stDailyWk && !m.dailyStale && m.stDailyWk.inn.length === C.stations.length ? m.stDailyWk : null;
    const field = new Float32Array(city.N), now = this.clock.y + (this.clock.m - 1) / 12, R = G.radius;
    const top = [];
    for (let i = 0; i < C.stations.length; i++) {
      const s = C.stations[i], st = this.net.stations[s.id]; if (!st || (C.serviced && !C.serviced[i])) continue;
      const age = st.built ? now - st.built[0] - (st.built[1] - 1) / 12 : G.years, x = U.clamp(age / G.years, 0, 1), ramp = 1 - (1 - x) * (1 - x);
      const lines = C.stationLines[i] ? C.stationLines[i].size : 1, flow = sd ? sd.inn[i] + sd.out[i] + sd.xfer[i] : 0;
      const k = (G.base + G.xfer * Math.max(0, lines - 1) + G.flow * Math.min(1, flow / G.flowFull) + (G.tod[st.tod || 0] || 0)) * ramp;
      if (k <= 0.001) continue;
      top.push({ name: st.name, x: s.x, y: s.y, k: k });
      const i0 = Math.max(0, Math.floor(s.x - R)), i1 = Math.min(W - 1, Math.ceil(s.x + R)), j0 = Math.max(0, Math.floor(s.y - R)), j1 = Math.min(H - 1, Math.ceil(s.y + R));
      for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) { const d = Math.hypot(q + 0.5 - s.x, j + 0.5 - s.y) / R; if (d < 1) field[j * W + q] += k * (1 - d) * (1 - d); }
    }
    if (!top.length) return null;
    top.sort(function (a, b) { return b.k - a.k; });
    const y = U.clamp(((acc.coverage || 0) - G.cov0) / (G.cov1 - G.cov0), 0, 1), M = y * y * (3 - 2 * y);
    return { field: field, M: M, w: G.wMin + (1 - G.wMin) * M, top: top.slice(0, 24), all: top };
  };
  // 地铁出行习惯（v2.3）：编译线网中车站 s 已开通的年数（按开通月份与当前日期；草案中的新站为 0）
  Game.habitAge = function (g) { return function (C, s) { const st = g.net.stations[C.stations[s].id], c = g.clock; return st && st.built ? c.y + (c.m - 1) / 12 - st.built[0] - (st.built[1] - 1) / 12 : 0; }; };

  // 拥堵变化的对比基准（v2.3）：工作日早高峰各路段的拥堵比（行驶时间 ÷ 自由流时间）按 0.01 一档存成字节（255 为未知）。
  // build：最近一次新增车站的建设确认前；year / yearPrev：每年 1 月。随存档保存；道路网络变化时按路段键重新对应
  Game.prototype.congSnapshot = function () {
    const m = this.model, road = m.road, P = m.resultsFor('wd').per[0];
    if (!road || !P || !P.arcTime || P.arcTime.length !== road.nA || !P.stats) return null;   // 发布的结果副本带统计（还没算过一轮的不记）
    const q = new Uint8Array(road.nA);
    for (let a = 0; a < road.nA; a++) q[a] = Math.max(0, Math.min(254, Math.round((P.arcTime[a] / road.arcT0[a] - 1) * 100)));
    return { ym: this.ym(), q: q, road: road };
  };
  // 对比用的基准（与当前道路网络对齐）；kind：build 建设以来，year 一年来（取 12 个月以前的一份）
  Game.prototype.congRefFor = function (kind) {
    const R = this.congRef; if (!R) return null;
    const ref = kind === 'year' ? (R.yearPrev && this.ym() - R.year.ym < 12 ? R.yearPrev : R.year) : R.build;
    if (!ref) return null;
    const road = this.model.road;
    if (ref.road !== road) {
      if (ref.road && ref.road.links) {
        const map = new Map(), old = ref.road, q = new Uint8Array(road.nA).fill(255);
        old.links.forEach(function (L) { map.set(L.key, L); });
        for (const L of road.links) { const o = map.get(L.key); if (!o) continue; const same = o.verts[0] === L.verts[0]; for (let d = 0; d < 2; d++) q[2 * L.id + d] = ref.q[2 * o.id + (same ? d : 1 - d)]; }
        ref.q = q;
      } else if (ref.q.length !== road.nA) return null;
      ref.road = road;
    }
    return ref;
  };
  const b64 = function (u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = function (s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  Game.packCong = function (R) {
    const out = {}; let any = false;
    for (const k of ['build', 'year', 'yearPrev']) { const r = R && R[k]; if (r && r.q) { out[k] = { ym: r.ym, label: r.label || '', q: b64(r.q) }; any = true; } }
    return any ? out : undefined;
  };
  Game.unpackCong = function (S) {
    if (!S) return null; const out = {};
    for (const k of ['build', 'year', 'yearPrev']) { const r = S[k]; if (r && typeof r.q === 'string') { try { out[k] = { ym: r.ym, label: r.label || '', q: unb64(r.q), road: null }; } catch (e) { /* 损坏的基准忽略 */ } } }
    return out;
  };

  // ---------------- 存档 ----------------
  Game.prototype.serialize = function () {
    // v2.9.6：结算失败已回滚到月初检查点，存档是安全的，不再禁止保存（可重试或返回游戏保存）
    if (this.pending || this.jumping) throw new Error('正在进行月度结算，请稍候再保存');
    return {
      meta: { gameId: this.id, name: this.name, mode: this.mode, seed: this.seed, createdAt: this.createdAt, gameVersion: CFG.GAME_VERSION, map: this.mapId || 'gz', mapVersion: (CM.MAPS[this.mapId || 'gz'] || {}).mapVersion || 1, scenario: (CM.MAPS[this.mapId || 'gz'] || {}).scenario || '', mapFp: (CM.MAPS[this.mapId || 'gz'] || {}).fp || '' },
      clock: Object.assign({}, this.clock),
      city: this.city.serialize(),
      net: this.net,
      companies: this.companies,
      coRule: this.coRule,
      ppp: this.ppp || undefined,   // 政府与社会资本合作：待批项目、特许经营合同与冷静期（v3.88）
      priv: this.priv || undefined,   // 私营铁路公司：评估起始月与命名序号（v3.91）
      railConcession: this.railConcession || undefined,   // 国铁运营权合同（v3.17，按线存储）
      econ: this.econ.serialize(),
      tasks: this.tasks.serialize(),
      corp: this.corp || undefined,   // 地铁公司的政府合同：招标、履约中与已结束的合同、履约信誉（v2.5）
      stationPolicy: this.stationPolicy ? Object.assign({}, this.stationPolicy) : undefined,
      fleet: this.fleet || undefined,   // 车队：列车（车型、编组、购置年月与价格、配属线路与交路）与各线运营模式（v2.5）
      opsNote: this.opsNote || undefined,   // 地铁芯的过载提醒：持续月数与静默期（v2.5）
      events: this.events.slice(-300),
      history: this.history.slice(-1200),
      netGone: this.netGone || undefined,   // 成长回放：拆除与线路改归的历史，旧档可缺省
      xlNoted: this.xlNoted || undefined, cityReview: this.cityReview || undefined, foresight: this.foresight || undefined,
      digs: this.digs || undefined, finds: this.finds || undefined,
      bgBase: this.bgBase || undefined,
      firedEvents: this.firedEvents, trafficYear: this.model.year, trafficChangedYm: this.trafficChangedYm,
      unlockAll: this.unlockAll || undefined, startYear: this.startYear || undefined, eraLog: this.eraLog || undefined,
      eraBase: this.eraBase || undefined, startBase: this.startBase || undefined,
      favs: this.favs,
      tutorial: this.tutorial || null,
      // 双城（twin.js）：只有拿到对方城市的完整状态时才写进去，同时保存跨市客流统计与跨市草案。
      twin: CM.Twin ? CM.Twin.serialize(this) : undefined,
      twinXc: this.twinXc || undefined,
      twinDraft: CM.Twin ? CM.Twin.savedDraft(this) : undefined,
      voices: this.voices || undefined,   // 地铁圈：关注的市民与他们的动态存档（v2.3）
      folks: this.folks ? { ...this.folks, netVersion: this.netVersion } : undefined,   // 市民人物志（v3.4）：人设、家与去处、通勤历史与动态
      development: this.development || undefined,   // 城市发展（Starry 社区版）：片区分期开发进度
      urbanGrowth: CM.UrbanGrowth ? CM.UrbanGrowth.serialize(this) : undefined,
      popFlow: CM.PopFlow && CM.PopFlow.active(this) ? CM.PopFlow.snapshot(this) : undefined,
      capital: CM.Capital ? CM.Capital.snapshot(this) : undefined,
      fiscal: CM.Fiscal ? CM.Fiscal.snapshot(this) : undefined,
      urbanState: this.urbanState || undefined,
      propertyContracts: this.propertyContracts && this.propertyContracts.length ? this.propertyContracts : undefined,   // 站城物业合同
      congRef: this.congRef ? Game.packCong(this.congRef) : undefined,   // 拥堵变化的对比基准（v2.3）
      milestones: this.milestones || null,
      mapInit: this.mapInit || null,
      macro: this.macro && CM.Macro ? CM.Macro.serialize(this.macro) : null,
      traffic: this.traffic || { v: CFG.TRAFFIC_MODEL },
      rulesRevision: CFG.RULES_REVISION,
      buildSeq: this.buildSeq || undefined,
      taskRecheckYM: this.taskRecheckYM ?? null,
      impactReport: Game.validImpact(this.impactReport) ? this.impactReport : null,
    };
  };
  Game.restoreGen = function* (s, sync) {
    const g = new Game();
    let complete = false;
    try {
      const m = s.meta;
      g.id = m.gameId; g.name = m.name; g.mode = m.mode; g.seed = m.seed; g.createdAt = m.createdAt;
      g.mapId = m.map || 'gz';   // 调用前 CM.useMap 已切换到该地图
      g.digs = s.digs || null; g.finds = s.finds || null;   // 考古发现（v3.0）：已判定的工点与发现，建需求之前接上
      if (CM.Traits) CM.Traits.Arch.attach(g);
      if (s.tutorial) g.tutorial = s.tutorial;
      g.twin = s.twin || null;
      g.twinXc = s.twinXc || null;
      g.twinBackup = !!s.__backupSlot; g.backupFailed = s.__backupFailed || (s.__twinArrive && s.__twinArrive.backupFailed) || null;
      g.twinArrive = s.__twinArrive || null;
      if (s.voices) g.voices = s.voices;
      if (CM.Folks) CM.Folks.restore(g, s.folks);
      g.congRef = Game.unpackCong(s.congRef);
      g.clock = Object.assign({}, s.clock);
      if (CM.applyMoneyEra) CM.applyMoneyEra(g.clock.y, g.clock.m);
      const previousCity = g.twinArrive && g.twinArrive.city;
      // 双城切换提速：nb.city 与 s.city 同源，即使期间跨日/跨月也直接复用它再由 catchUpGen 增量补算，无需推倒重建整城
      if (previousCity instanceof CM.City && previousCity.W === CFG.W && previousCity.H === CFG.H) {
        g.city = previousCity;
        if (!g.city.car || !g.city.walk) { g.city.updateStreets(); yield* g.city.buildGraphsGen(); }
      } else {
        g.city = new CM.City(); CM.StationPolicy?.init(g);
        yield* g.city.generateGen(g.seed, CFG.START.y, { deferGraphs: true, deferRoads: true });
        yield* g.city.restoreGen(s.city, g.clock.y);
      }
      if (s.twinDemolish && s.twinDemolish.length) {
        for (const dm of s.twinDemolish) g.city.demolish(dm.c, dm.frac);
      }
      // 全图解锁要在编译线网之前恢复：线路几何带有可建设范围的判断（玩家反馈：读档后已建线路在未开放区段报冲突）
      g.unlockAll = !!s.unlockAll && g.mode === 'free'; g.city.unlockAll = g.unlockAll;
      lp(0.3, '恢复城市');
      // 交通模型版本：1.8 及更早的存档为 1（典型工作日、通勤与其他两类出行），载入时升级到当前模型
      const tv = (s.traffic && s.traffic.v) || 1, upgrade = tv < CFG.TRAFFIC_MODEL;
      const rulesUpgrade = (s.rulesRevision || 0) < CFG.RULES_REVISION;
      // 台北松山机场（v1.9 起可地下建设）：旧存档中该区域仍为未开放，读档时开放（机场照常运营，用地不开发）
      let airportOpened = null;
      if (D.airport && D.airport.buildable && D.airport.closeYear >= 9999) {
        const k = g.city.regions.findIndex(function (r) { return r.id === 'airport'; });
        if (k >= 0 && !g.city.regionOpen[k] && g.city.regions[k].open != null && g.city.regions[k].open <= g.clock.y) { g.city.openRegion(k, g.clock.y, g.clock.m); airportOpened = g.city.regions[k]; }
      }
      // 先设置存档年份，再构建一次需求，避免构造器按开局年完整求一遍后立即丢弃。
      const repairedLedger = !s.econ || s.econ.cur == null || s.econ.cur.y == null || s.econ.cur.m == null;
      g.econ = CM.Economy.restore(s.econ, g.clock);
      if (CM.StationPolicy) CM.StationPolicy.init(g, s.stationPolicy);
      g.econ.stationPolicy = g.stationPolicy;
      if (CM.Guangfo) CM.Guangfo.seed(g.econ, s.econ && s.econ.cityAccounts, s.mapUpgrade?.guangfoSource);
      g.model = new CM.Model(g.city, {deferDemand:true});
      g.model.habitAge = Game.habitAge(g);
      g.model.fare = g.econ.fare; g.model.crossFee = g.econ.cross;
      g.model.fareTram = g.econ.fareTram;
      g.model.fareBus = g.econ.fareBus;
      g.model.setYear(s.trafficYear != null ? s.trafficYear : g.clock.y + (g.clock.m - 1) / 12);   // 不刷新的月份里，交通结果对应的年份早于当前日期（v2.6）
      g.model.setDayType(CM.Model.dayType(g.clock.y, g.clock.m, g.clock.d));
      g.model.buildZones(); g.model.buildDemand();
      g.net = s.net;
      // v5.57：旧存档补标既有铁路线（railway = true），使其在车站间加站、微调线形时同样不误报「地面轨道与铁路平面交叉」
      if (D.initialNetwork && D.initialNetwork.lines) {
        const rnames = new Set();
        for (const L of D.initialNetwork.lines) if (L.railway && L.name) rnames.add(L.name);
        if (rnames.size) for (const lid in g.net.lines) { const L = g.net.lines[lid]; if (L && rnames.has(L.name)) L.railway = true; }
      }
      g.companies = s.companies;
      g.coRule = s.coRule;
      g.ppp = s.ppp || null;
      g.priv = s.priv || null;
      if (CM.Companies) CM.Companies.ensure(g);   // 旧档兜底：默认单公司
      if (CM.Finance && CM.Finance.migrate) CM.Finance.migrate(g);   // v5.69 统一融资层：私铁贷款旧档迁移
      if (CM.Private && CM.Private.recolorDuplicateLines) CM.Private.recolorDuplicateLines(g);
      g.railConcession = s.railConcession || null;   // 国铁运营权合同（v3.17，按线存储，兼容旧扁平格式）
      if (CM.RailConcessions && CM.RailConcessions.migrateLegacySave) CM.RailConcessions.migrateLegacySave(g);
      if (CM.RailConcessions && CM.RailConcessions.syncHistorical) CM.RailConcessions.syncHistorical(g, false);
      M.repairStationNames(g.net, g.city);
      // 扩图后旧接驳站保留在线网中。接驳口迁移或机场进入图内时，原站按普通车站运营。
      if (s.mapUpgrade && !s.mapUpgrade.displayOnly && CM.Fac) {
        for (const st of Object.values(g.net.stations)) {
          if (st.portal && !CM.Fac.isPortalStation(st)) delete st.portal;
        }
      }
      g.compiled = CM.RailConcessions.compile(g.net, g);      g.model.setNetwork(g.compiled);
      g.model.fare = g.econ.fare; g.model.crossFee = g.econ.cross;
      g.model.fareTram = g.econ.fareTram;
      g.model.fareBus = g.econ.fareBus;
      g.tasks = CM.Tasks.restore(s.tasks);
      // Starry 社区版：城市发展与站城物业（片区开发进度、物业合同）
      if (CM.Development) {
        g.development = CM.Development.restore(s.development, g.city);
        g.propertyContracts = CM.Development.restoreContracts(s.propertyContracts, g.city);
        if (g.development && g.development.propertyId && !g.propertyContracts.some(function (q) { return q.id === g.development.propertyId; })) delete g.development.propertyId;
      }
      if (CM.UrbanGrowth) CM.UrbanGrowth.restore(g, s.urbanGrowth);
      if (CM.PopFlow && s.popFlow) CM.PopFlow.restore(g, s.popFlow);
      if (CM.Capital && s.capital) CM.Capital.restore(g, s.capital);
      if (CM.Fiscal && s.fiscal) CM.Fiscal.restore(g, s.fiscal);
      if (CM.Urban && CM.Urban.init) { try { CM.Urban.init(g, s.urbanState); } catch (e) { console.warn('Urban.init 失败', e); } }
      g.buildSeq = Number.isSafeInteger(s.buildSeq) && s.buildSeq > 0 ? s.buildSeq : 0;
      g.corp = s.corp && Array.isArray(s.corp.contracts) ? (CM.Corp ? CM.Corp.restore(s.corp, g.ym()) : s.corp) : null;
      g.fleet = s.fleet && Array.isArray(s.fleet.trains) ? s.fleet : null;
      if (g.fleet && CM.Fleet) g.model.fleetSource = function (net) { return CM.Fleet.plan(g, net); };
      g.opsNote = s.opsNote || null;
      g.bgBase = s.bgBase || null;
      g.trafficChangedYm = s.trafficChangedYm ?? null;
      g.events = s.events || []; g.history = s.history || []; g.firedEvents = s.firedEvents || {};
      g.xlNoted = !!s.xlNoted; g.netGone = s.netGone || null; g.cityReview = s.cityReview || null; g.foresight = s.foresight || null; g.city.foresight = g.foresight;
      g.favs = { stations: (s.favs && s.favs.stations) || [], lines: (s.favs && s.favs.lines) || [], names: (s.favs && s.favs.names) || {} };
      g.mapInit = s.mapInit || null;
      g.unlockAll = !!s.unlockAll && g.mode === 'free'; g.city.unlockAll = g.unlockAll;
      const kept = g.city.keepLegacyOpen(g.net, g.tasks, g.clock.y, g.clock.m).map(k => g.city.regions[k].name).join('、');
      g.startYear = s.startYear || null; g.eraLog = s.eraLog || null;
      g.eraBase = s.eraBase || null; g.startBase = s.startBase || null;
      g.taskRecheckYM = s.taskRecheckYM ?? null;
      g.impactReport = Game.validImpact(s.impactReport) ? s.impactReport : null;
      g.milestones = s.milestones || null;
      lp(0.42, '恢复交通模型');
      const repairedTakeoverFleet = CM.Fleet && CM.Fleet.repairTakeoverFleet(g);
      const cacheHit = !repairedTakeoverFleet && !upgrade && !rulesUpgrade && !airportOpened && !s.__mapMigratedFrom && !s.mapUpgrade && CM.TrafficCache && CM.TrafficCache.restore(g, (g.twinArrive && g.twinArrive.traffic) || s.__trafficState);
      if (!cacheHit) {
        g.model.onSolveProgress = f => lp(0.42 + 0.53 * f, '恢复居民出行');
        try { if (sync) g.model.solveNow(4); else { yield* g.model.solveGen(2); g.model.wake(4); } } finally { g.model.onSolveProgress = null; }
        if (sync && s.__trafficKey && !upgrade && !airportOpened && !s.__mapMigratedFrom && !s.mapUpgrade && CM.TrafficCache) CM.TrafficCache.put(s.__trafficKey, CM.TrafficCache.capture(g));
      }
      if (!cacheHit && s.__trafficKey && CM.TrafficCache) CM.TrafficCache.track(g, s.__trafficKey);
      if (CM.Milestones) CM.Milestones.backfill(g);
      if (CM.Eras) {
        CM.Eras.attach(g);
        if (s.mapUpgrade && !s.mapUpgrade.displayOnly) CM.Eras.rebaseMap(g);
        CM.Eras.ensureBases(g, true);
      }
      // 城市经济：有数据则恢复；1.7 及更早的存档（或数据不完整）从当前状态接入，不补造过去的记录，不改变已有资金与债务。
      // 接入失败时本局不启用经济模拟，原存档不受影响
      g.macro = null;
      if (CM.Macro && CM.Macro.enabled()) {
        try { CM.Macro.attach(g, s.macro || null); }
        catch (e) {
          console.error(e);
          try { g.macro = null; CM.Macro.attach(g, null); g.macroNote = '存档中的城市经济数据无法识别，已从当前状态重新接入'; }
          catch (e2) { console.error(e2); g.macro = null; g.econ.fisc = null; g.econ.quoteFn = null; g.macroError = '城市经济数据未能初始化（' + (e2 && e2.message || e2) + '），本局暂不启用；原存档未受影响'; }
        }
        if (g.macro && !s.macro) g.macroNote = '城市经济自 ' + g.clock.y + ' 年 ' + g.clock.m + ' 月起接入：此前的经济数据未记录，不作补造';
      }
      // 地图版本升级（范围扩展）：新增范围已按存档年份生成；城市经济按新范围调整统计口径。其余进度不变
      // mapUpgrade 由迁移函数写入解析出的副本（导入时随副本保存一次）；正常保存不再包含它，因此只执行一次
      if (s.mapUpgrade) {
        const mu = s.mapUpgrade;
        const ab = s.macro && s.macro.areaRebase;
        if (g.macro && CM.Macro && CM.Macro.rebaseArea && ab) {
          try {
            const c = g.city, W = c.W, b = ab.oldBox; let inBox = 0;
            for (let j = b[1]; j < b[1] + b[3]; j++) for (let i = b[0]; i < b[0] + b[2]; i++) inBox += c.jobs[j * W + i];
            CM.Macro.rebaseArea(g, c.totals().jobs / Math.max(1, inBox));
            delete g.macro.areaRebase;
          } catch (e) { console.error(e); }
        }
        g.backupFailed = s.__backupFailed || null;
        g.mapUpgradeInfo = mu;
        if (mu.displayOnly) {
          g.logEvent({ tag: '版本', title: '地图展示更新', desc: mu.note });
          g.upgradeNote = s.__backupFailed ? '地图展示已更新；升级前备份未能建立，不会自动保存，原存档保持不变' : '地图展示已更新，原有线网与经营进度保留；升级前的存档已单独备份';
        } else {
        g.logEvent({ tag: '版本', title: '地图范围扩展（第 ' + mu.from + ' 版 → 第 ' + mu.to + ' 版）', desc: (mu.note ? mu.note + '。' : '') + '新增范围按 ' + g.clock.y + ' 年的城市状态生成，原有车站、线路、资金、债务、任务与历史记录全部保留；城市经济按新范围调整统计口径。' });
        g.upgradeNote = s.__backupFailed ? '存档已在内存中升级到新的地图范围；升级前备份未能建立（' + s.__backupFailed + '），不会自动保存，原存档保持不变' :
          (mu.imported ? '导入的进度已接入大地图，原导入文件保持不变；新增区域按存档年份生成' : '地图范围已扩展：新增区域按 ' + g.clock.y + ' 年生成（升级前的原存档已另存为「升级前备份」，可在存档列表中载入或导出）');
        }
      }
      // 交通模型升级：保留原有建设、资金、债务、历史结算与任务进度；已结算的历史不重算。升级当月设过渡保护（见 inTransition）
      if (upgrade) {
        g.traffic = { v: CFG.TRAFFIC_MODEL, from: m.gameVersion || '1.8.0', at: [g.clock.y, g.clock.m, g.clock.d], until: g.ym() + 1 };
        if (g.model.trafficReady()) g.tasks.rebaseCongestion(g);
        for (const t of g.tasks.active) if (t.type === 'ridership' && !t.basis) t.basis = 'wd';   // 进行中的客流任务沿用发布时的口径（典型工作日）
        if (g.macro && CM.Macro && CM.Macro.rebaseTE) { try { CM.Macro.rebaseTE(g); } catch (e) { console.error(e); } }
        g.logEvent({ tag: '版本', title: '交通模型升级（v' + CFG.GAME_VERSION + '）', desc: '存档来自 v' + g.traffic.from + '。已按新的背景交通与运营规则重算客流。原有线网、资金、债务和已结算历史保留，升级当月保护满意度与任务。' });
        g.backupFailed = s.__backupFailed || null;
        g.upgradeNote = (s.__backupFailed ? '存档已在内存中升级到 v' + CFG.GAME_VERSION + ' 交通模型；升级前备份未能建立（' + s.__backupFailed + '），不会自动保存，原存档保持不变' :
          '存档已升级到 v' + CFG.GAME_VERSION + ' 交通模型（升级前的原存档已另存为「升级前备份」，可在存档列表中载入或导出）') + (s.__mapMigratedFrom ? '；地图范围同时扩展' : '');
      } else g.traffic = Object.assign({ v: CFG.TRAFFIC_MODEL }, s.traffic);
      if (s.mapUpgrade && !s.mapUpgrade.displayOnly) g.traffic.until = Math.max(g.traffic.until || 0, g.ym() + 1);
      if (rulesUpgrade) {
        g.backupFailed = s.__backupFailed || null;
        g.traffic.until = Math.max(g.traffic.until || 0, g.ym() + 1);
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + '经营与任务规则已更新，旧票制、线网及历史账目保留' +
          (g.backupFailed ? '；升级前备份未能建立，不会自动保存，原存档保持不变' : (s.__backupSlot ? '（原存档已另存为升级前备份）' : ''));
        g.logEvent({ tag: '版本', title: '经营与建设功能更新', desc: (s.mapUpgrade && !s.mapUpgrade.displayOnly ? '地图范围同时扩展，' : '') + '保留原票制、站线、资金、债务、任务与已结算历史；更新后的规则只影响未来经营与任务评估，升级当月提供任务与满意度保护。' });
      }
      if ((s.city.terrainRevision || 1) < (D.terrainRevision || 1)) {
        const correction = D.terrainCorrection || {};
        g.backupFailed = s.__backupFailed || null;
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + (correction.summary || '历史海岸线已校正，原有车站和线路保留') +
          (g.backupFailed ? '；升级前备份未能建立（' + g.backupFailed + '），不会自动保存，原存档保持不变' : (s.__backupSlot ? '（原存档已另存为升级前备份）' : ''));
        g.logEvent({ tag: '版本', title: correction.title || '历史海岸线校正', desc: correction.desc || '在原地图范围内更新填海与机场边界，按存档年份修正水陆用地；保留原有车站、线路、资金、债务及已结算的历史记录。' });
      }
      if ((s.city.displayRevision || 1) < (D.displayRevision || 1)) {
        g.backupFailed = s.__backupFailed || null;
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + '地图展示已调整，原有线网与经营进度保留' +
          (g.backupFailed ? '；升级前备份未能建立，不会自动保存，原存档保持不变' : (s.__backupSlot ? '（原存档已另存为升级前备份）' : ''));
        g.logEvent({ tag: '版本', title: '地图展示调整', desc: '相关片区按当前地图与存档年份恢复为城市发展用地；保留原有车站、线路、资金、债务及已结算历史。' });
      }
      if (kept) {
        g.logEvent({ tag: '版本', title: '已有车站所在区域保持开放', desc: kept + '。已有车站及旧任务所在的区域和连片保留建设权限。' });
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + '已有车站与任务所在的区域保持开放：' + kept;
      }
      if (airportOpened) g.logEvent({ tag: '规则', title: '新区域开放：' + airportOpened.name, desc: (D.airport.name || '机场') + '照常运营，用地不开发；范围内可以地下设站与地下穿越（v1.9 起）。' });
      g.econ.restoreOpeningGrant(g.clock);
      if (s.__saveRepair || repairedLedger) {
        const notes = [];
        if (s.__saveRepair && s.__saveRepair.clock) notes.push('存档日期已从本地记录恢复');
        if (repairedLedger) notes.push(g.econ.cur.recovered
          ? '当月账本部分明细缺失，已保留账户余额、已结算历史与可核实的记录'
          : '当月账本日期已恢复，账户余额与已结算历史保留');
        if (g.backupFailed) notes.push('原存档备份未能写入，本次不会自动保存');
        g.upgradeNote = [g.upgradeNote, ...notes].filter(Boolean).join('；');
      }
      if (CM.Twin && CM.Twin.info(g.mapId) && !g.tutorial) {
        if (g.twinArrive || (s.twinFinance && s.twinFinance.length)) {
          yield* CM.Twin.catchUpGen(g, (g.twinArrive && g.twinArrive.clock) || g.clock, (g.twinArrive && g.twinArrive.finance) || s.twinFinance, sync);
        }
        yield* CM.Twin.attachGen(g, sync, true);
        CM.Twin.restoreDraft(g, s.twinDraft);
      }
      complete = true;
      return g;
    } finally {
      // 取消或载入出错后，尚未发出的后台任务不再继续占用线程。
      if (!complete && g.model) { g.model.retired = true; g.model.cancelPredict(); if (CM.CarPool) CM.CarPool.pump(); if (CM.OdPool) CM.OdPool.pump(); }
    }
  };
  Game.prototype.peakSlowNow = function (minute) {
    if (!CM.Settings || !CM.Settings.get('peakSlow') || !(this.speed > 1) || this.dayType() !== 'wd') return false;
    const m = minute == null ? this.clock.minute : minute;
    return CFG.time.peaks.some(function (p) { return m >= p[0] && m < p[1]; });
  };

  Game.prototype.clockRate = function (minute) {
    const base = CFG.time.speeds[this.speed - 1] || 0, m = minute == null ? this.clock.minute : minute;
    if (m < 360 && (!CM.Settings || CM.Settings.get('nightFast') !== false)) return base * CFG.time.nightFast;
    return this.peakSlowNow(m) ? 1 : base;
  };

  Game.prototype.visualRate = function () {
    if (!(this.speed > 0) || this.jumping) return 0;
    return this.peakSlowNow() ? 1 : Math.min(CFG.time.speeds[this.speed - 1], CFG.time.visualMaxSpeed);
  };

  Game.prototype.advanceClock = function (dt) {
    let left = dt;
    for (let guard = 0; guard < 8 && left > 1e-9; guard++) {
      const m = this.clock.minute, rate = this.clockRate(m);
      if (!(rate > 0)) return;
      let edge = m < 360 ? 360 : 1440;
      for (const p of CFG.time.peaks) { if (m < p[0] && p[0] < edge) edge = p[0]; else if (m >= p[0] && m < p[1] && p[1] < edge) edge = p[1]; }
      const perSec = rate / CFG.time.secPerHour * 60, need = (edge - m) / perSec;
      if (left < need) { this.clock.minute = m + left * perSec; return; }
      left -= need;
      this.clock.minute = Math.min(edge, 1440 - 1e-6);
      if (edge >= 1440) {
        // v2.9.6：统一走 settleDay，账目失败时自动回滚到月初检查点重试
        this.pending = this.settleDay(true);
        if (!this.pending.next().done) return;
        this.pending = null;
      }
    }
  };

})(window.CM);
