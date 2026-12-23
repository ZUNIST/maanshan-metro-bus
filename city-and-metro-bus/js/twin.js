'use strict';
// 双城互联（移植自上游 v3.2–v3.5 twin.js，适配本分支多片区双城与公交/电车状态）：
// 两张相邻的地图共用一个存档、同一个游戏日期，但分别计算，不合并成一张大图。
//  · 存档：当前城市照常序列化，另一座城市的完整状态放在 twin.state 里（离开那座城市时的样子）；
//  · 邻城显示：载入时恢复对方城市（不求解交通），逐块绘制对方地面并贴在本图范围外与图内对方领土上，
//    叠上对方的地铁线网、草案、片区名、未开放标注和市界虚线；
//  · 切换：镜头移入对方领土自动切换，或点击顶栏按钮 / 按 Q 立即切换；切换时补算对方闲置期间的城市生长、
//    账本收支与跨市票款，任务期限顺延，日期与当前城市严格一致；
//  · 跨市线路：可直接跨过市界连续绘线，在市界两侧放置接口节点（xc），确认时两城同步建成，每月统一计算跨市客流并按里程分账。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const Twin = CM.Twin = {};
  const info = Twin.info = function (id) { const m = CM.MAPS && CM.MAPS[id || CM.mapId]; return (m && m.twin) || null; };
  const regionIds = function (T) { return [].concat((T && T.region) || []); };
  Twin.on = function (g) { return !!(g && g.twin && g.twin.map && CM.MAPS && CM.MAPS[g.twin.map] && !g.tutorial); };
  Twin.ready = function (g) { return !!(Twin.on(g) && g.twin.state && g.twin.nb); };
  Twin.partnerOf = function (id) { const T = info(id); return T ? T.map : null; };
  Twin.partnerName = function (g) {
    const T = Twin.on(g) ? info(g.mapId) : null;
    return (T && T.name) || (g && g.twin && CM.MAPS && CM.MAPS[g.twin.map] && CM.MAPS[g.twin.map].name) || '邻城';
  };
  Twin.attach = function (g) {
    const T = info(g && g.mapId);
    if (!T || g.tutorial) { g.twin = null; return; }
    const prev = g.twin || {};
    g.twin = Object.assign({ map: T.map }, prev);
    if (prev.state == null) g.twin.state = null;
  };

  // ---------------- 载入：建立（或恢复）对方城市 ----------------
  // 在开局与读档的生成器末尾调用（载入期间画面暂停，可以临时切到对方地图的数据）。
  // 对方城市还没有状态时按本局的模式与当前年份生成；已有状态时只恢复城市本身（不求解交通）。
  Twin.attachGen = function* (g, sync, restoring) {
    const T = info(g.mapId); if (!T || g.tutorial) { g.twin = null; return; }
    const act = g.mapId, pid = T.map;
    if (!CM.geoReady(pid)) {
      if (sync) { Twin.attach(g); return; }
      CM.loadGeo(pid).catch(function (e) { console.error(e); });
      const t0 = performance.now();
      while (!CM.geoReady(pid)) { if (performance.now() - t0 > 40000) throw new Error('「' + CM.MAPS[pid].name + '」的地图数据载入超时'); yield CM.SIM_WAIT; }
    }
    const joined = !!(g.twin && g.twin.state && g.twin.state.meta), clock = Object.assign({}, g.clock);
    g.twin = Object.assign({ map: pid }, g.twin || {});
    let pc = null;
    if (CM.loadProgress) CM.loadProgress(0.96, '准备' + CM.MAPS[pid].name);
    CM.useMap(pid);
    try {
      if (!joined) {
        const sy = clock.y > CFG.START.y ? clock.y : 0;
        const pg = yield* CM.Game.createGen({ mode: g.mode, seed: g.seed, name: g.name, twinPartner: true, startYear: sy, unlockAll: g.unlockAll }, sync);
        try {
          if (CM.Fleet) CM.Fleet.ensure(pg, true);
          if (U.ymIndex(clock.y, clock.m) > pg.ym() || clock.d > pg.clock.d) yield* Twin.catchUpGen(pg, clock, [], sync);
          pg.clock.minute = clock.minute;
          const s = pg.serialize(); s.meta.gameId = g.id; s.meta.name = g.name; g.twin.state = s;
        } finally { if (pg.model) { pg.model.retired = true; pg.model.cancelPredict(); } }
        pc = pg.city;
      } else {
        const s = g.twin.state, ta = restoring && g.twinArrive, live = ta && ta.nbCity;
        if (ta) ta.nbCity = null;
        if (live instanceof CM.City && live.W === CFG.W && live.H === CFG.H && live.N === CFG.W * CFG.H) {
          // 切换城市提速：刚离开的城市直接拿来当邻城显示，不再重新生成
          pc = live;
        } else {
          pc = new CM.City();
          yield* pc.generateGen(s.meta.seed, CFG.START.y, { deferGraphs: true, deferRoads: true });
          yield* pc.restoreGen(s.city, s.clock.y);
          if (pc.twinFilled) s.city = pc.serialize();
        }
        pc.unlockAll = !!s.unlockAll;
        if (CM.Metro.repairStationNames) CM.Metro.repairStationNames(s.net, pc);
      }
      g.twin.nb = capture(pc, g.twin.state, T);
      g.twin.nb.src = g.twin.state.city;
    } finally {
      CM.useMap(act);
      if (CM.applyMoneyEra) CM.applyMoneyEra(g.clock.y, g.clock.m);
      if (CM.Traits && CM.Traits.Arch) CM.Traits.Arch.attach(g);
      if (CM.CarPool) CM.CarPool.pump();
      if (CM.OdPool) CM.OdPool.pump();
    }
    g.twin.nb.mask = territoryMask(g.city, T);
    g.twin.nb.mineRegions = regionIds(CM.MAPS[pid].twin);
    g.twin.nb.bounds = boundary(g.city, g.twin.nb);
    if (!joined && restoring) {
      g.logEvent({ tag: '版本', title: '加入' + CM.MAPS[pid].name, desc: CM.MAPS[pid].name + '按 ' + clock.y + ' 年的城市状态生成，与' + CM.DATA.city + '共用这个存档和日期；原有车站、线路、资金与历史记录全部保留。可以直接在' + CM.MAPS[pid].name + '的范围里建设，镜头移过去会自动切换。' });
      const note = '已加入' + CM.MAPS[pid].name + '：两座城市共用这个存档';
      if (g.backupFailed) g.upgradeNote = '升级前备份未建立，已暂停自动保存（可手动保存为新存档）';
      else g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + note + (g.twinBackup ? '（原存档已另存为升级前备份）' : '');
    }
  };

  // 对方城市的显示数据在各自地图坐标下准备。
  const capture = function (c, s, T) {
    const D = CM.DATA, mp = CM.curMap();
    const LK = c.lockState(), labels = [];
    const sx = new Float64Array(c.regions.length), sy = new Float64Array(c.regions.length), n = new Float64Array(c.regions.length);
    for (let k = 0; k < c.N; k++) { const r = c.region[k], p = c.pop[k] + c.jobs[k]; if (p <= 0) continue; sx[r] += (k % c.W + 0.5) * p; sy[r] += (((k / c.W) | 0) + 0.5) * p; n[r] += p; }
    const ownSet = new Set(regionIds(mp.twin));
    c.regions.forEach(function (rg, k) {
      if (ownSet.has(rg.id) || rg.empty || rg.passOnly || rg.scenic || rg.mapBackground || !(n[k] > 0) || !c.regionOpen[k]) return;
      labels.push([String(rg.name).replace(/（.*）/, ''), sx[k] / n[k], sy[k] / n[k]]);
    });
    const ownMask = c.regions.map(function (rg) { return ownSet.has(rg.id); });
    const lmask = new (LK.mask.constructor)(LK.mask), lockLabels = [];
    if (ownSet.size) for (let k = 0; k < c.N; k++) if (ownMask[c.region[k]]) lmask[k] = 0;
    c.regions.forEach(function (rg, k) {
      const f = LK.info[k]; if (ownMask[k] || rg.scenic || rg.mapBackground || f.n < 20 || f.x == null) return;
      lockLabels.push(['🔒 ' + String(rg.name).replace(/（.*）/, '') + ' · ' + (f.year ? '参考 ' + f.year + ' 年开放' : (rg.passOnly ? '可穿过，不能设站' : '不开放')), f.x, f.y]);
    });
    return {
      map: mp.id, name: D.city, W: c.W, H: c.H, ox: T.ox, oy: T.oy, city: c, clock: Object.assign({}, s.clock), labels: labels, landmarks: D.landmarks,
      lock: { mask: lmask, over: c.lockOverlay ? c.lockOverlay(lmask) : null, info: LK.info.map(function (f, k) { return { n: ownMask[k] ? 0 : f.n, b: f.b }; }), labels: lockLabels },
      reclaim: c.reclaimWater ? c.reclaimWater() : [],
      preview: preview(s.net, c),
    };
  };

  // 对方的地铁/电车/公交线网预览（对方格坐标）
  const segPts = function (net, s, city) {
    try {
      const gm = city ? CM.Metro.segGeom(net, s, city) : null;
      if (gm && gm.pts && gm.pts.length >= 2) { const out = []; for (const p of gm.pts) out.push(p[0], p[1]); return out; }
    } catch (e) { /* 退回折线 */ }
    const a = net.stations[s.a], b = net.stations[s.b], pts = [a.x, a.y]; for (const p of s.pts || []) pts.push(p[0], p[1]); pts.push(b.x, b.y);
    return pts;
  };
  const preview = function (net, city) {
    const out = { segs: [], st: [] }; if (!net) return out;
    for (const id in net.segments || {}) {
      const s = net.segments[id], a = net.stations[s.a], b = net.stations[s.b], L = net.lines[s.line]; if (!a || !b) continue;
      const pts = segPts(net, s, city), bb = [1e9, 1e9, -1e9, -1e9];
      for (let i = 0; i + 1 < pts.length; i += 2) { if (pts[i] < bb[0]) bb[0] = pts[i]; if (pts[i] > bb[2]) bb[2] = pts[i]; if (pts[i + 1] < bb[1]) bb[1] = pts[i + 1]; if (pts[i + 1] > bb[3]) bb[3] = pts[i + 1]; }
      out.segs.push([(L && L.color) || '#8a94a6', s.type || 'underground', pts, bb]);
    }
    for (const id in net.stations || {}) { const s = net.stations[id]; if (!s.v) out.st.push(s.x, s.y, s.name || ''); }
    return out;
  };

  // 本图里属于对方的格（对方领土的片区）
  const territoryMask = function (city, T) {
    const ids = regionIds(T), m = new Uint8Array(city.N);
    const own = city.regions.map(function (r) { return ids.indexOf(r.id) >= 0; });
    for (let c = 0; c < city.N; c++) if (own[city.region[c]]) m[c] = 1;
    return m;
  };

  // 市界：本图自己的格与对方领土（图内的对方片区、图外的对方地图）之间的边，合并成水平与竖直的长段（本图格坐标）。
  // 第三方城市（foreign / mapBackground）两边都不算，市界不沿它们画。
  const boundary = function (city, nb) {
    const W = city.W, H = city.H, M = nb.mask, out = [];
    const fgn = city.regions.map(function (r) { return !!(r.foreign || r.mapBackground); });
    const pc = nb.city, pFgn = pc ? pc.regions.map(function (r) { return !!(r.foreign || r.mapBackground); }) : null;
    const mineSet = new Set(nb.mineRegions || []);
    const pMine = pc ? pc.regions.map(function (r) { return mineSet.has(r.id); }) : null;
    // 0 不画界（第三方城市、两图以外），1 本城，2 对方
    const side = function (i, j) {
      if (i >= 0 && j >= 0 && i < W && j < H) { const c = j * W + i; return fgn[city.region[c]] ? 0 : M[c] ? 2 : 1; }
      const x = i - nb.ox, y = j - nb.oy;
      if (!pc || x < 0 || y < 0 || x >= pc.W || y >= pc.H) return 0;
      const r = pc.region[y * pc.W + x]; return pFgn[r] ? 0 : pMine[r] ? 1 : 2;
    };
    const mine = function (i, j) { return side(i, j) === 1; };
    const other = function (i, j) { return side(i, j) === 2; };
    const run = function (edges) { let s = null; for (const e of edges) { if (s && e[0] === s[2] && e[1] === s[3]) { s[2] = e[2]; s[3] = e[3]; } else { if (s) out.push(s); s = e.slice(); } } if (s) out.push(s); };
    for (let j = 0; j <= H; j++) { const e = []; for (let i = 0; i < W; i++) if ((mine(i, j - 1) && other(i, j)) || (mine(i, j) && other(i, j - 1))) e.push([i, j, i + 1, j]); run(e); }
    for (let i = 0; i <= W; i++) { const e = []; for (let j = 0; j < H; j++) if ((mine(i - 1, j) && other(i, j)) || (mine(i, j) && other(i - 1, j))) e.push([i, j, i, j + 1]); run(e); }
    return out;
  };

  // ---------------- 切换到对方城市 ----------------
  Twin.at = function (g, x, y) {
    if (!Twin.ready(g)) return false;
    const nb = g.twin.nb, W = g.city.W, H = g.city.H;
    if (x < nb.ox || y < nb.oy || x >= nb.ox + nb.W || y >= nb.oy + nb.H) return false;
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    return !!nb.mask[Math.floor(y) * W + Math.floor(x)];
  };
  const warm = {};
  Twin.dropWarm = function () { for (const k of Object.keys(warm)) delete warm[k]; };
  Twin.switching = false;

  // 镜头移进对方城市就自动切换：镜头中心进到对方领土里足够深且停稳约 0.6 秒后切换；拖动、飞行、跟车、结算与打开界面时不切换
  const watch = { x: NaN, y: NaN, z: NaN, t: 0 };
  Twin.autoSwitch = function (ui, dt) {
    const g = ui && ui.g && ui.g(), R = ui && ui.R;
    if (!g || !R || !Twin.ready(g) || Twin.switching) { watch.t = 0; return; }
    const cam = R.cam, moved = !(Math.abs(cam.cx - watch.x) + Math.abs(cam.cy - watch.y) < 0.01 && Math.abs(cam.zoom - watch.z) < 0.002 * cam.zoom);
    watch.x = cam.cx; watch.y = cam.cy; watch.z = cam.zoom;
    const tl = ui.tools;
    if (moved || R.interacting || cam.fly || cam.tween || g.jumping || g.pending || (ui.blocking && ui.blocking())
      || ui.opsApp || ui.voApp || ui.searchEl || ui.dropdown || (CM.Follow && CM.Follow.active())
      || (tl && (tl.ptr || tl.drag || tl.pinch)) || (g.draft && g.draft.liveSnap)) { watch.t = 0; return; }
    const x = cam.cx, y = cam.cy, m = U.clamp((R.w || 1280) / 2 / Math.max(0.5, cam.zoom) * 0.08, 1, 3);
    if (!Twin.at(g, x, y)) { watch.t = 0; return; }
    let k = 0; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (Twin.at(g, x + i * m / 2, y + j * m / 2)) k++;
    if (k < 20) { watch.t = 0; return; }
    watch.t += dt; if (watch.t < 0.85) return;
    watch.t = 0;
    Twin.switchTo(ui, x, y, { tool: tl ? tl.tool : null });
  };

  const cloneObj = function (v) { return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)); };

  // 切到对方城市：传 (x, y) 时（拖镜头自动切换）原样换算镜头坐标，画面无缝衔接；
  // 不传 (x, y) 时（顶栏按钮 / Q 快捷键 / 双城账户页点击）镜头落到对方城市默认中心，避免立即被 autoSwitch 切回。
  Twin.switchTo = function (ui, x, y, opt) {
    const g = ui && ui.g && ui.g();
    if (!g || !Twin.on(g) || Twin.switching || (CM.isLoading && CM.isLoading())) return false;
    if (g.jumping || g.pending || g.settlementError) { if (ui.toast) ui.toast('正在结算或载入，稍候再切换城市', 'warn'); return false; }
    const tl = ui.tools;
    if (g.draft && g.draft.liveSnap) { if (ui.toast) ui.toast('正在拖动，松手后再切换', 'warn'); return false; }
    const T = info(g.mapId), to = g.twin.map, mp = CM.MAPS[to];
    if (!T || !mp) return false;
    const preserveCam = Number.isFinite(x) && Number.isFinite(y);

    // 若对方状态还没在开局时附挂（例如无头同步模式或旧存档），异步载入底图后建立对方状态再交接
    if (!g.twin.state || !g.twin.state.meta) {
      let cur0;
      try { cur0 = g.serialize(); } catch (e) { if (ui.toast) ui.toast(String((e && e.message) || e), 'warn'); return false; }
      const from = g.mapId, clock = Object.assign({}, g.clock);
      delete cur0.twin;
      Twin.switching = true;
      const wd = setTimeout(function () { Twin.switching = false; }, 180000);
      const fail = function (msg) { clearTimeout(wd); Twin.switching = false; if (ui.toast) ui.toast(msg, 'warn'); };
      (async function () {
        try { await CM.loadGeo(to); } catch (e) { fail('「' + (mp.name || to) + '」地图数据载入失败：' + (e && e.message)); return; }
        try {
          CM.useMap(to);
          const sy = clock.y > CFG.START.y ? clock.y : 0;
          const pg = CM.Game.create({ mode: g.mode, seed: g.seed, name: g.name, twinPartner: true, startYear: sy, unlockAll: g.unlockAll });
          if (CM.Fleet) CM.Fleet.ensure(pg, true);
          const P = pg.serialize();
          if (pg.model) { pg.model.retired = true; pg.model.cancelPredict && pg.model.cancelPredict(); }
          CM.useMap(from);
          clearTimeout(wd);
          P.meta = Object.assign({}, P.meta, { map: to, gameId: g.id, name: g.name, mode: g.mode, createdAt: g.createdAt, mapVersion: mp.mapVersion || 1, scenario: mp.scenario || '', mapFp: mp.fp || '' });
          P.twin = { map: from, state: cur0 };
          const curCam = ui.R ? { view: ui.R.cam.view, under: ui.R.cam.under } : null;
          P.__twinArrive = { from: from, clock: clock, backupFailed: g.backupFailed, finance: P.twinFinance, at: null, cam: curCam, tool: opt && opt.tool || null, speed: g.speed, nbCity: g.city };
          CM.loadGame(P, { quiet: '正在载入' + (mp.name || to) });
        } catch (e) {
          try { CM.useMap(from); } catch (e2) { /* ignore */ }
          fail('创建「' + (mp.name || to) + '」失败：' + (e && e.message));
        }
      })();
      return true;
    }

    // 两城的草案跟着镜头一起过去：对方一侧的草案成为对方城市的草案，本城的草案挂到它的 __twin 上
    let swap = null, chain = null;
    const drawing = !!(tl && tl.tool === 'line' && (tl.chain || tl.nbChain));
    const d = g.draft, ev = d ? g.draftEval() : null;
    if (drawing || (d && (d.undo.length || d.redo.length)) || (ev && ev.changed) || Twin.partnerChanged(g)) {
      const baseStr = JSON.stringify(g.twin.state.net);
      const flip = function (o) { const nb0 = o.__twin || JSON.parse(baseStr); delete o.__twin; nb0.__twin = o; return nb0; };
      const flipHistory = function (history) { return history.map(function (s) { return JSON.stringify(flip(JSON.parse(s))); }); };
      swap = { net: flip(JSON.parse(JSON.stringify(d ? d.net : g.net))), undo: d ? flipHistory(d.undo) : [], redo: d ? flipHistory(d.redo) : [] };
      if (drawing) chain = {
        chain: tl.nbChain || null, line: tl.nbLine || null, nbChain: tl.chain || null,
        nbLine: tl.lineChoice && tl.lineChoice !== 'new' ? tl.lineChoice : null,
        bends: tl.bends.map(function (p) { return [p[0] - T.ox, p[1] - T.oy]; }),
      };
    }
    let cur, P;
    try {
      const snap = g.serialize();
      P = cloneObj(snap.twin.state);
      delete snap.twin;
      cur = cloneObj(snap);
    } catch (e) { if (ui.toast) ui.toast(String((e && e.message) || e), 'warn'); return false; }
    P.twin = { map: g.mapId, state: cur };
    P.meta = Object.assign({}, P.meta, { map: to, gameId: g.id, name: g.name, mode: g.mode, createdAt: g.createdAt, gameVersion: CFG.GAME_VERSION, mapVersion: mp.mapVersion || 1, scenario: mp.scenario || '', mapFp: mp.fp || '' });
    const cx = ui.R ? ui.R.cam.cx : x, cy = ui.R ? ui.R.cam.cy : y;
    const at = preserveCam && Number.isFinite(cx) && Number.isFinite(cy) ? [cx - T.ox, cy - T.oy] : null;
    P.__twinArrive = {
      from: g.mapId, clock: Object.assign({}, g.clock), backupFailed: g.backupFailed, finance: P.twinFinance,
      at: at,
      cam: ui.R ? { zoom: preserveCam ? ui.R.cam.zoom : null, view: ui.R.cam.view, under: ui.R.cam.under } : null,
      tool: opt && opt.tool || null, speed: g.speed, chain: chain,
    };
    const nb = g.twin.nb;
    warm[g.mapId] = null;
    try { const sn = CM.TrafficCache && CM.TrafficCache.handoff ? CM.TrafficCache.handoff(g) : null; if (sn) warm[g.mapId] = { gameId: g.id, snap: sn }; } catch (e) { console.error(e); }
    const back = warm[T.map]; warm[T.map] = null;
    P.__twinArrive.traffic = back && back.gameId === g.id ? back.snap : null;
    P.__twinArrive.city = nb && nb.city && nb.src && nb.src === g.twin.state.city && nb.map === T.map ? nb.city : null;
    P.__twinArrive.nbCity = g.city;
    if (nb) nb.src = null;
    if (swap) P.twinDraft = swap;
    watch.t = 0;
    Twin.switching = true;
    const wd = setTimeout(function () { Twin.switching = false; }, 15000);
    Twin._wd = wd;
    CM.loadGame(P, { quiet: '正在载入' + (nb ? nb.name : mp.name) });
    return true;
  };

  Twin.arrived = function (g) {
    if (Twin._wd) { clearTimeout(Twin._wd); Twin._wd = null; }
    Twin.switching = false;
    watch.t = 0;
    if (g && !g.twin && info(g.mapId) && !g.tutorial) Twin.attach(g);
  };

  // 对方城市闲置期间的补算：城市逐月生长、历史事件照常发生；经营按上次的客流逐日结算，交通每两年求解一次；
  // 闲置期间任务暂停（期限顺延）；不判经营失败；支持同步/异步生成器驱动
  Twin.catchUpGen = function* (g, to, entries, sync) {
    const want = U.ymIndex(to.y, to.m), months = want - g.ym();
    if (months < 0) return;
    const finance = (entries || []).slice().sort(function (a, b) { return U.ymIndex(a.y, a.m) - U.ymIndex(b.y, b.m) || a.d - b.d; });
    let next = 0;
    if (months > 0 && g.tasks && Array.isArray(g.tasks.active)) {
      for (const t of g.tasks.active) if (t.deadline) { const k = U.ymIndex(t.deadline[0], t.deadline[1]) + months; t.deadline = [Math.floor(k / 12), k % 12 + 1]; }
    }
    g._twinCatchUp = { from: g.ym(), months: months };
    try {
      let n = 0;
      for (;;) {
        while (next < finance.length) {
          const f = finance[next], ym = U.ymIndex(f.y, f.m);
          if (ym > g.ym() || (ym === g.ym() && f.d > g.clock.d)) break;
          next++;
          if (f.build) g.econ.spendBuild(f.build, '地铁建设', f);
          else if (f.fare > 0) g.econ.income('fare', f.fare);
        }
        const atEnd = g.ym() === want && g.clock.d >= (to.d || 1);
        if (atEnd) break;
        const dt = g.dayType();
        g.econ.day(g.model.dailyFor(dt), g.compiled, g.clock.y, dt, 0, null, g);
        if (CM.TOD) { const v = CM.TOD.daily(g, dt); if (v.rev > 0) g.econ.income('commerce', v.rev); if (v.cost > 0) g.econ.spend('todCost', v.cost); }
        g.clock.d++;
        if (g.clock.d > U.daysInMonth(g.clock.y, g.clock.m)) {
          g.clock.d = 1; g.econ.closeMonth(); g.clock.m++; if (g.clock.m > 12) { g.clock.m = 1; g.clock.y++; }
          g.model.setDayType(g.dayType());
          if (CM.loadProgress) CM.loadProgress(0.5 + 0.4 * (g.ym() - g._twinCatchUp.from) / Math.max(1, months), '补算' + CM.DATA.city + '闲置期间的发展 · ' + g.clock.y + ' 年 ' + g.clock.m + ' 月');
          yield* g.monthGen();
        }
        if ((++n & 31) === 0) yield;
      }
    } finally { g._twinCatchUp = null; }
    if (months > 0) {
      const city = g.city, M = CM.Metro;
      city.updateStreets(); yield* city.buildGraphsGen();
      const C = CM.RailConcessions ? CM.RailConcessions.compile(g.net, g) : M.compile(g.net, city);
      yield* g.model.refreshCityGen(C); g.compiled = C;
      g.model.setYear(g.clock.y + (g.clock.m - 1) / 12); g.model.setDayType(g.dayType());
      if (sync) g.model.solveNow(months > 12 ? 2 : 1);
      else { yield* g.model.solveGen(months > 12 ? 2 : 1); g.model.wake(2); }
    }
    g.clock.minute = to.minute != null ? to.minute : g.clock.minute;
    if (months > 0) g.logEvent({ tag: '模拟', title: CM.DATA.city + '补算 ' + months + ' 个月', desc: '离开期间城市照常发展，经营按离开前的客流结算，任务期限顺延 ' + months + ' 个月。' });
  };

  // ---------------- 跨市线路（不切换城市直接跨界修线） ----------------
  const newXcId = function () { return 'xc' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); };
  Twin.withPartner = function (g, fn, isDrawing) {
    const act = g.mapId, pid = g.twin.map;
    if (!CM.geoReady(pid)) throw new Error(CM.MAPS[pid].name + '的地图数据还在载入，请稍候');
    CM.useMap(pid, isDrawing);
    try { return fn(); } finally { CM.useMap(act, isDrawing); }
  };
  const pNetOf = function (g) { return (g.draft && g.draft.net.__twin) || null; };
  const ensureP = function (g, net) { return net.__twin || (net.__twin = JSON.parse(JSON.stringify(g.twin.state.net))); };

  const nbSite = function (g, px, py) {
    const nb = g.twin.nb, c = nb.city.cellAt(px, py); if (c < 0) return '超出' + nb.name + '地图的范围';
    if (nb.city.lu[c] === CM.LU.WATER) return '水面上不能建站';
    const rg = nb.city.regions[nb.city.region[c]];
    if (rg.empty || rg.passOnly || rg.mapBackground) return '这里不属于' + nb.name + '的建设范围';
    if (rg.scenic) return '风景区内不能设站';
    if (!nb.city.unlockAll && nb.lock.mask[c]) return rg.name.replace(/（.*）/, '') + '尚未开放建设';
    return null;
  };
  const pickNb = function (tools, g, w, includeVirtual) {
    const P = pNetOf(g) || g.twin.state.net, nb = g.twin.nb, thr = Math.max(0.35, 14 / Math.max(1, tools.R.z || 1));
    let best = null, bd = thr;
    for (const id in P.stations) {
      const s = P.stations[id];
      if (s.v && (!includeVirtual || s.xc || !tools.endLines(id, P).length)) continue;
      const d = Math.hypot(s.x + nb.ox - w.x, s.y + nb.oy - w.y);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  };
  const crossAt = function (g, a, w, into) {
    let prev = [a[0], a[1]];
    for (let k = 1; k <= 400; k++) { const t = k / 400, x = a[0] + (w.x - a[0]) * t, y = a[1] + (w.y - a[1]) * t; if (Twin.at(g, x, y) === into) return { inn: prev, out: [x, y] }; prev = [x, y]; }
    return null;
  };
  const crossPath = function (g, a, bends, w, into) {
    const points = bends.concat([[w.x, w.y]]);
    for (let k = 0; k < points.length; k++) {
      const b = points[k], border = crossAt(g, a, { x: b[0], y: b[1] }, into);
      if (border) return Object.assign(border, { before: bends.slice(0, k), after: bends.slice(k) });
      a = b;
    }
    return null;
  };
  const xcName = function (g, net, P, T) {
    const names = new Set(); for (const id in net.lines) names.add(net.lines[id].name); for (const id in P.lines) names.add(P.lines[id].name);
    let nm = T.title + '线'; for (let k = 2; names.has(nm); k++) nm = T.title + ' ' + k + ' 号线'; return nm;
  };

  Twin.lineClick = function (tools, w, st, seg, mod) {
    const g = tools.game(); if (!Twin.ready(g)) return false;
    const ui = tools.ui, M = CM.Metro, nb = g.twin.nb, T = info(g.mapId), inNb = Twin.at(g, w.x, w.y);
    if (!tools.nbChain && (!inNb || st || seg)) return false;
    const px = w.x - nb.ox, py = w.y - nb.oy;
    const baseOpts = tools.stationOpts ? tools.stationOpts(w) : { size: tools.stationSize, type: tools.buildType };
    const opts = Object.assign({}, baseOpts, { virtual: !!mod });
    const inPartnerGrid = function (bends) { return bends.map(function (p) { return [p[0] - nb.ox, p[1] - nb.oy]; }); };
    const say = function (r) { if (r && r.error) { ui.toast(r.error, 'bad'); return false; } return true; };
    const linkNb = function (net, from, lid, to, bends) {
      const P = ensureP(g, net);
      return Twin.withPartner(g, function () {
        let L = lid;
        const fresh = !L || !P.lines[L];
        if (fresh) {
          L = M.newLine(P);
          if (tools.newLineColor) P.lines[L].color = tools.newLineColor;
          if (tools.newLineSpeed && tools.newLineSpeed !== 80) P.lines[L].speed = tools.newLineSpeed;
        }
        if (!to) to = M.addStation(P, px, py, opts, nb.city);
        if (to === from) return { error: '不能连接到同一车站' };
        const r = M.addSegment(P, L, from, to, inPartnerGrid(bends), tools.buildType); if (r.error) return r;
        if (tools.curveMode === 'smooth') P.segments[r.id].curve = 'arc';
        const bad = M.validate(P); if (bad) return { error: bad };
        return { lid: L, to: to, fresh: fresh };
      });
    };
    if (tools.nbChain) {
      if (inNb) {
        const hit = pickNb(tools, g, w, true);
        if (hit && hit === tools.nbChain) { tools.endChain(); return true; }
        if (!hit && !mod) { const why = nbSite(g, px, py); if (why) { ui.toast('不能在此建站：' + why, 'bad'); return true; } }
        const from = tools.nbChain, lid = tools.nbLine, bends = tools.bends.slice();
        const r = g.edit(function (net) { return linkNb(net, from, lid, hit, bends); });
        if (say(r)) { tools.nbChain = r.to; tools.nbLine = r.lid; tools.bends = []; if (r.fresh) tools.newLineColor = null; if (ui.renderToolOpts) ui.renderToolOpts(); }
        return true;
      }
      if (!st && !seg && !mod) { const chk = tools.siteCheck(w); if (!chk.ok) { ui.toast('不能在此建站：' + chk.msg, 'bad'); return true; } }
      const P0 = pNetOf(g), a = P0.stations[tools.nbChain];
      const cp = crossPath(g, [a.x + nb.ox, a.y + nb.oy], tools.bends, w, false); if (!cp) return true;
      if (crossPath(g, cp.out, cp.after, w, true)) { ui.toast('一条跨市线路只能过一次市界：请另起一条线', 'info'); return true; }
      const pl = P0.lines[tools.nbLine];
      if (pl && pl.xc) { ui.toast('一条跨市线路只能过一次市界：回到本城请另起一条线', 'info'); tools.endChain(true); return true; }
      const r = g.edit(function (net) {
        const P = ensureP(g, net), from = tools.nbChain;
        const pr = Twin.withPartner(g, function () {
          const L = P.lines[tools.nbLine] ? tools.nbLine : M.newLine(P), line = P.lines[L];
          line.xc = newXcId(); line.name = xcName(g, net, P, T);
          const id = M.addStation(P, cp.inn[0] - nb.ox, cp.inn[1] - nb.oy, { virtual: true, type: tools.buildType }, nb.city); P.stations[id].xc = line.xc;
          const s2 = M.addSegment(P, L, from, id, inPartnerGrid(cp.before), tools.buildType); if (s2.error) return s2;
          if (tools.curveMode === 'smooth') P.segments[s2.id].curve = 'arc';
          return { xc: line.xc, name: line.name, color: line.color, speed: line.speed || null };
        });
        if (pr.error) return pr;
        const L = M.newLine(net), line = net.lines[L]; line.xc = pr.xc; line.name = pr.name; line.color = pr.color; if (pr.speed) line.speed = pr.speed;
        let x = cp.out[0], y = cp.out[1]; const dx = w.x - x, dy = w.y - y, dl = Math.hypot(dx, dy) || 1;
        for (let k = 0; k < 40 && Twin.at(g, x, y); k++) { x += dx / dl * 0.05; y += dy / dl * 0.05; }
        const id = M.addStation(net, x, y, { virtual: true, type: tools.buildType }, g.city); net.stations[id].xc = pr.xc;
        return { lid: L, node: id };
      });
      if (!say(r)) return true;
      tools.nbChain = null; tools.nbLine = null; tools.chain = r.node; tools.lineChoice = r.lid; tools.lineLock = true; tools.bends = cp.after;
      tools.lineClick(w, st, seg, mod, false);
      return true;
    }
    if (tools.chain) {
      const hit = pickNb(tools, g, w, true);
      if (!hit && !mod) { const why = nbSite(g, px, py); if (why) { ui.toast('不能在此建站：' + why, 'bad'); return true; } }
      const from = tools.chain, lid0 = tools.lineChoice, A = tools.net().stations[from];
      const cp = crossPath(g, [A.x, A.y], tools.bends, w, true); if (!cp) return true;
      if (crossPath(g, cp.out, cp.after, w, false)) { ui.toast('一条跨市线路只能过一次市界：请另起一条线', 'info'); return true; }
      const r = g.edit(function (net) {
        let L = lid0, fresh = false;
        if (L === 'new' || !net.lines[L]) { L = M.newLine(net); fresh = true; if (tools.newLineColor) net.lines[L].color = tools.newLineColor; if (tools.newLineSpeed && tools.newLineSpeed !== 80) net.lines[L].speed = tools.newLineSpeed; }
        const line = net.lines[L], P = ensureP(g, net);
        if (line.xc) { let crossed = false; for (const id in net.stations) if (net.stations[id].xc === line.xc) crossed = true; if (crossed) return { error: '一条跨市线路只能过一次市界：请另起一条线' }; }
        if (!line.xc) { line.xc = newXcId(); if (fresh || !g.net.lines[L]) line.name = xcName(g, net, P, T); }
        const aid = M.addStation(net, cp.inn[0], cp.inn[1], { virtual: true, type: tools.buildType }, g.city); net.stations[aid].xc = line.xc;
        const s1 = M.addSegment(net, L, from, aid, cp.before, tools.buildType); if (s1.error) return s1;
        if (tools.curveMode === 'smooth') net.segments[s1.id].curve = 'arc';
        let x = cp.out[0], y = cp.out[1]; const dx = w.x - x, dy = w.y - y, dl = Math.hypot(dx, dy) || 1;
        for (let k = 0; k < 40 && !Twin.at(g, x, y); k++) { x += dx / dl * 0.05; y += dy / dl * 0.05; }
        let plid = null; for (const id in P.lines) if (P.lines[id].xc === line.xc) plid = id;
        const pr = Twin.withPartner(g, function () {
          if (!plid) { plid = M.newLine(P); const pl = P.lines[plid]; pl.name = line.name; pl.color = line.color; if (line.speed) pl.speed = line.speed; pl.xc = line.xc; }
          const bid = M.addStation(P, x - nb.ox, y - nb.oy, { virtual: true, type: tools.buildType }, nb.city); P.stations[bid].xc = line.xc;
          return { bid: bid };
        });
        const lr = linkNb(net, pr.bid, plid, hit, cp.after); if (lr.error) return lr;
        return { lid: L, to: lr.to, plid: lr.lid, fresh: fresh };
      });
      if (!say(r)) return true;
      tools.chain = null; tools.bends = []; tools.lineChoice = r.lid; tools.nbChain = r.to; tools.nbLine = r.plid;
      if (r.fresh) tools.newLineColor = null;
      if (ui.renderToolOpts) ui.renderToolOpts();
      ui.toast('已画进' + nb.name + '：接着在' + nb.name + '一侧画，确认建设时两城一起通车', 'info');
      return true;
    }
    const hit = pickNb(tools, g, w, true);
    if (!hit) {
      if (mod) { ui.toast('先选起点车站，再按住 Shift 点击放置虚拟节点', 'info'); return true; }
      const why = nbSite(g, px, py); if (why) { ui.toast('不能在此建站：' + why, 'bad'); return true; }
    }
    const r = g.edit(function (net) {
      const P = ensureP(g, net);
      return Twin.withPartner(g, function () { return { id: hit || M.addStation(P, px, py, opts, nb.city) }; });
    });
    if (!say(r)) return true;
    const ends = tools.endLines(r.id, pNetOf(g));
    tools.nbChain = r.id; tools.nbLine = ends.length === 1 ? ends[0] : null; tools.chain = null; tools.bends = [];
    return true;
  };

  Twin.lineTip = function (tools, w, st, seg, mod) {
    const g = tools.game(); if (!Twin.ready(g)) return null;
    const nb = g.twin.nb, n = nb.name, inNb = Twin.at(g, w.x, w.y), P = pNetOf(g), here = CM.DATA.city;
    const chainNb = tools.nbChain && P && P.stations[tools.nbChain] ? P.stations[tools.nbChain] : null;
    if (!chainNb && (!inNb || st || seg)) return null;
    const px = w.x - nb.ox, py = w.y - nb.oy, hit = inNb ? pickNb(tools, g, w, true) : null, net = P || g.twin.state.net;
    const pay = n + '一侧与' + here + '的草案一起确认建设，费用由' + n + '支付';
    const why = inNb && !hit && !mod ? nbSite(g, px, py) : null;
    const km = function (a) { return U.fmtKm(Math.hypot(a.x + nb.ox - w.x, a.y + nb.oy - w.y) * CFG.CELL_M); };
    if (chainNb) {
      if (!inNb) {
        const pl = P.lines[tools.nbLine];
        if (pl && pl.xc) return { title: '一条跨市线路只能过一次市界', lines: ['回到' + here + '请另起一条线（右键结束当前绘制）'], bad: true };
        return { title: '画回' + here, lines: ['在市界两侧放市界接口，' + here + '一侧接着画同名同色的线路', '确认建设时两城一起通车'] };
      }
      if (hit && hit === tools.nbChain) return { title: '结束绘制', lines: ['点击端点车站结束这条线'] };
      return { title: hit ? '连接到「' + net.stations[hit].name + '」（' + n + '）' : (mod ? '放置虚拟节点并连接' : '在' + n + '新建车站并连接'), lines: ['长度约 ' + km(chainNb), pay].concat(why ? [why] : []), bad: !!why };
    }
    if (tools.chain) {
      const A = tools.net().stations[tools.chain]; if (!A) return null;
      const L = tools.lineChoice !== 'new' ? tools.net().lines[tools.lineChoice] : null;
      let crossed = false; if (L && L.xc) for (const id in tools.net().stations) if (tools.net().stations[id].xc === L.xc) crossed = true;
      if (crossed) return { title: '一条跨市线路只能过一次市界', lines: ['要再画进' + n + '，请另起一条线'], bad: true };
      return { title: '画进' + n + (hit ? '，连接到「' + net.stations[hit].name + '」' : (mod ? '并放置虚拟节点' : '并新建车站')), lines: ['同一存档：越过市界在' + n + '一侧接着画，不用切换城市', pay].concat(why ? [why] : []), bad: !!why };
    }
    if (!hit && mod) return { title: '先选起点车站，再按住 Shift 点击放置虚拟节点', lines: [] };
    return { title: hit ? '从「' + net.stations[hit].name + '」开始画（' + n + '）' : '在' + n + '放置第一座车站', lines: [pay].concat(why ? [why] : []), bad: !!why };
  };

  Twin.previewName = function (tools, x, y) {
    const g = tools.game(); if (!Twin.ready(g) || !Twin.at(g, x, y)) return '';
    const nb = g.twin.nb, P = pNetOf(g) || g.twin.state.net, hit = pickNb(tools, g, { x: x, y: y });
    if (hit && P.stations[hit]) return P.stations[hit].name;
    try { return Twin.withPartner(g, function () { return CM.Metro.suggestName(P, x - nb.ox, y - nb.oy, nb.city); }, true); } catch (e) { return ''; }
  };
  Twin.siteTip = function (g, x, y) {
    if (!Twin.ready(g)) return null;
    const why = nbSite(g, x - g.twin.nb.ox, y - g.twin.nb.oy);
    return why ? { title: '不能在此建站', lines: [why], bad: true } : null;
  };
  Twin.stationClick = function (tools, w) {
    const g = tools.game(); if (!Twin.ready(g) || !Twin.at(g, w.x, w.y)) return false;
    const ui = tools.ui, nb = g.twin.nb, M = CM.Metro, px = w.x - nb.ox, py = w.y - nb.oy;
    if (pickNb(tools, g, w)) { ui.toast('这是' + nb.name + '的车站：把镜头移到' + nb.name + '或按 Q 切换就能查看和修改', 'info'); return true; }
    const why = nbSite(g, px, py); if (why) { ui.toast('不能在此建站：' + why, 'bad'); return true; }
    const opts = tools.stationOpts ? tools.stationOpts(w) : { size: tools.stationSize, type: tools.buildType };
    const r = g.edit(function (net) { const P = ensureP(g, net); return Twin.withPartner(g, function () { return { id: M.addStation(P, px, py, opts, nb.city) }; }); });
    if (r && r.error) { ui.toast(r.error, 'bad'); return true; }
    if (tools.R && tools.R.addFx) tools.R.addFx('ripple', w.x, w.y, { type: tools.buildType });
    return true;
  };

  Twin.draftChip = function (g) {
    const ev = Twin.partnerEval(g); if (!ev || !ev.changed) return null;
    return U.h('span', { class: 'muted', style: { marginLeft: '6px' }, 'data-tip': g.twin.nb.name + '一侧由' + g.twin.nb.name + '的资金支付' }, '+ ' + g.twin.nb.name + ' ' + U.fmtMoney(ev.total));
  };
  Twin.buildSection = function (g) {
    const ev = Twin.partnerEval(g); if (!ev || !ev.changed) return null;
    const h = U.h, n = g.twin.nb.name, box = h('div', { class: 'callout ' + (ev.conflicts.length ? 'bad' : 'info') });
    box.appendChild(h('div', { style: { fontWeight: 600, marginBottom: '4px' } }, n + '一侧（与本城一起确认，费用由' + n + '支付）：' + U.fmtMoney(ev.total)));
    for (const t of ev.changes.add.concat(ev.changes.mod, ev.changes.del).filter(function (t) { return t !== '新增虚拟节点'; }).slice(0, 8)) box.appendChild(h('div', { class: 'small' }, '· ' + t));
    for (const c of ev.conflicts.slice(0, 4)) box.appendChild(h('div', { class: 'small bad' }, '冲突：' + (c.msg || '')));
    return box;
  };
  Twin.partnerChanged = function (g) { const ev = Twin.partnerEval(g); return !!(ev && ev.changed); };
  Twin.partnerEval = function (g) {
    const d = g && g.draft, P = d && d.net.__twin; if (!P || !Twin.ready(g)) return null;
    if (d._pev && d._pevVer === d.ver && d._pevYear === g.clock.y && d._pevBase === g.twin.state.net) return d._pev;
    let ev;
    try {
      ev = Twin.withPartner(g, function () {
        const state = g.twin.state, city = g.twin.nb.city, M = CM.Metro, y = g.year();
        const next = M.evaluate(P, state.net, city, y);
        if (CM.Fleet && state.fleet) {
          const fleetCtx = {
            mapId: state.meta.map, clock: g.clock, fleet: state.fleet, city: city,
            econ: CM.Economy.restore(M.clone(state.econ), state.clock),
            compiled: CM.RailConcessions ? CM.RailConcessions.compile(state.net, { city: city, railConcession: state.railConcession }) : M.compile(state.net, city),
            draft: { net: P },
            draftCompiled: function () { return CM.RailConcessions ? CM.RailConcessions.compile(P, { city: city, railConcession: state.railConcession }) : M.compile(P, city); },
          };
          CM.Fleet.draftExtra(fleetCtx, next);
        }
        return next;
      });
    } catch (e) {
      console.error(e);
      ev = { total: 0, items: [], conflicts: [{ msg: String((e && e.message) || e) }], warnings: [], demolitions: [], changes: { add: [], mod: [], del: [] }, changed: true };
    }
    d._pev = ev; d._pevVer = d.ver; d._pevYear = g.clock.y; d._pevBase = g.twin.state.net; return ev;
  };

  const bookPartner = function (g, entry) {
    const s = g.twin.state, clock = g.clock;
    (s.twinFinance || (s.twinFinance = [])).push(Object.assign({ y: clock.y, m: clock.m, d: clock.d }, entry));
  };
  const partnerBuild = function (g, ev) {
    if (ev.total > 0) bookPartner(g, { build: ev.byKind || { construction: ev.total }, total: ev.total });
  };
  const availablePartnerFunds = function (s) {
    if (!s || !s.econ) return 0;
    let funds = s.econ.funds || 0, capex = s.econ.capex || 0;
    for (const entry of s.twinFinance || []) {
      if (entry.build) {
        const use = Math.min(entry.total, Math.max(0, capex));
        capex -= use; funds -= entry.total - use;
      } else if (entry.fare > 0) funds += entry.fare;
    }
    return Math.max(0, funds) + Math.max(0, capex);
  };

  Twin.preparePartner = function (g, net, ev) {
    const s = g.twin.state, M = CM.Metro, at = [g.clock.y, g.clock.m];
    const P = M.clone(net), buildSeq = (s.buildSeq || 0) + 1;
    const next = { net: s.net, netGone: s.netGone ? M.clone(s.netGone) : null, fleet: s.fleet ? M.clone(s.fleet) : null };
    return Twin.withPartner(g, function () {
      for (const id in P.stations) {
        const st = P.stations[id], old = s.net.stations[id];
        if (!old) st.built = at;
        else if (!st.site) st.site = [old.x, old.y];
      }
      for (const id in P.segments) {
        if (!s.net.segments[id]) P.segments[id].built = at;
        P.segments[id].base = null;
      }
      for (const link of Object.values(P.links || {})) if (!link.built) link.built = at;
      M.normalizeLines(P);
      if (M.recordBuildPayments) M.recordBuildPayments(P, ev.items || [], buildSeq);
      for (const [id, length] of Object.entries(ev.paidLen || {})) if (P.segments[id]) P.segments[id].paidLen = Math.round(length);
      for (const id of ev.siteReset || []) if (P.stations[id]) P.stations[id].site = [P.stations[id].x, P.stations[id].y];
      if (CM.Fleet && next.fleet) {
        const city = g.twin.nb.city;
        const c = {
          mapId: s.meta.map, clock: g.clock, ym: function () { return g.ym(); }, fleet: next.fleet, net: P, city: city,
          econ: CM.Economy.restore(M.clone(s.econ), s.clock),
          compiled: CM.RailConcessions ? CM.RailConcessions.compile(P, { city: city, railConcession: s.railConcession }) : M.compile(P, city),
          logEvent: function () {},
        };
        CM.Fleet.applyAdd(c, ev.fleetAdd);
        CM.Fleet.sync(c, P.stationMerges);
        next.fleet.ver++;
      }
      if (CM.Game.recordNetworkHistory) CM.Game.recordNetworkHistory(next, P, at);
      delete P.stationMerges;
      return { net: P, netGone: next.netGone, fleet: next.fleet, buildSeq: buildSeq, preview: preview(P, g.twin.nb.city) };
    });
  };

  Twin.commitPartner = function (g, plan, ev, pending) {
    const s = g.twin.state;
    Object.assign(s, { net: plan.net, netGone: plan.netGone, fleet: plan.fleet, buildSeq: plan.buildSeq });
    partnerBuild(g, ev);
    if (ev.demolitions && ev.demolitions.length) s.twinDemolish = (s.twinDemolish || []).concat(ev.demolitions);
    if (pending) delete s.twinDraft;
    g.twin.nb.preview = plan.preview;
    const { y, m, d } = g.clock, n = g.twin.nb.name;
    (s.events || (s.events = [])).push({ y: y, m: m, d: d, tag: '建设', title: '建设完成并投入运营', desc: '与' + CM.DATA.city + '一侧同时确认建设。' });
    g.logEvent({ tag: '建设', title: n + '一侧同时通车', desc: ev.total > 0 ? '由' + n + '支付 ' + U.fmtMoney(ev.total) + '。' : '已确认邻城的建设草案。' });
  };

  Twin.pendingFor = function (g) {
    if (!Twin.ready(g) || !g.draft) return null;
    const p = g.twin.state.twinDraft; if (!p || !p.carry || !p.eval) return null;
    for (const id in g.draft.net.lines) if (g.draft.net.lines[id].xc === p.carry.xc) return p;
    return null;
  };
  Twin.jointCheck = function (g) {
    if (!Twin.ready(g)) return null;
    const s = g.twin.state, n = g.twin.nb.name, money = availablePartnerFunds(s);
    const pev = Twin.partnerEval(g);
    if (pev && pev.changed) {
      if (pev.conflicts.length) return { ok: false, reason: n + '一侧有 ' + pev.conflicts.length + ' 处冲突：' + (pev.conflicts[0].msg || '') };
      if (s.meta.mode !== 'free' && money < pev.total) return { ok: false, reason: n + '的资金不足以建设' + n + '一侧：需要 ' + U.fmtMoney(pev.total) + '，当前 ' + U.fmtMoney(money) };
    }
    const p = Twin.pendingFor(g); if (!p) return pev && pev.changed ? { ok: true } : null;
    if (p.eval.conflicts > 0) return { ok: false, reason: n + '一侧的草案有 ' + p.eval.conflicts + ' 处冲突，请回到' + n + '解决后再确认' };
    if (s.meta.mode !== 'free' && money < p.eval.total) return { ok: false, reason: n + '的资金不足以建设' + n + '一侧：需要 ' + U.fmtMoney(p.eval.total) + '，当前 ' + U.fmtMoney(money) };
    return { ok: true, pend: p };
  };

  // ---------------- 跨市客流与月度票款分账 ----------------
  const XC = Twin.XC = { k: [[1990, 0.5], [2000, 0.7], [2009, 1], [2020, 1.1], [2050, 1.15]], base: 0.17, L: 9, carV: [[1990, 22], [2005, 30], [2020, 27], [2050, 30]], lineV: 36, asc: 20, feed: [12, 3.5], cap: 0.35 };
  const areasOf = function (city, ox, oy, excludeIds) {
    const R = city.regions, n = R.length, P = new Float64Array(n), J = new Float64Array(n), Cm = new Float64Array(n), sx = new Float64Array(n), sy = new Float64Array(n), LU = CM.LU;
    const ex = new Set(excludeIds || []);
    for (let c = 0; c < city.N; c++) {
      const k = city.region[c], p = city.pop[c], j = city.jobs[c]; if (p + j <= 0) continue;
      P[k] += p; J[k] += j; if (city.lu[c] === LU.COM || city.lu[c] === LU.MIX) Cm[k] += j;
      sx[k] += (c % city.W + 0.5) * (p + j); sy[k] += (((c / city.W) | 0) + 0.5) * (p + j);
    }
    const out = [];
    for (let k = 0; k < n; k++) {
      const w = P[k] + J[k];
      if (ex.has(R[k].id) || R[k].empty || R[k].passOnly || R[k].foreign || R[k].mapBackground || w < 2000) continue;
      out.push({ id: R[k].id, P: P[k], J: J[k], C: Cm[k], x: sx[k] / w + ox, y: sy[k] / w + oy });
    }
    return out;
  };
  const halfOf = function (net, lid, ox, oy) {
    const M = CM.Metro, segs = M.lineSegs(net, lid); if (!segs.length) return null;
    const len = function (sg) { const a = net.stations[sg.a], b = net.stations[sg.b], pts = [[a.x, a.y]].concat(sg.pts || [], [[b.x, b.y]]); let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L * CFG.CELL_M / 1000; };
    const adj = new Map(); for (const sg of segs) { const l = len(sg); for (const [p, q] of [[sg.a, sg.b], [sg.b, sg.a]]) { if (!adj.has(p)) adj.set(p, []); adj.get(p).push([q, l]); } }
    let portal = null; adj.forEach(function (_, id) { if (net.stations[id] && net.stations[id].xc) portal = id; }); if (!portal) return null;
    const dist = new Map([[portal, 0]]), q = [portal];
    while (q.length) { q.sort(function (a, b) { return dist.get(a) - dist.get(b); }); const u = q.shift(); for (const [v, l] of adj.get(u)) { const d = dist.get(u) + l; if (!dist.has(v) || d < dist.get(v)) { dist.set(v, d); q.push(v); } } }
    const st = []; dist.forEach(function (d, id) { const s = net.stations[id]; if (s && !M.isVirt(s)) st.push({ x: s.x + ox, y: s.y + oy, km: d, name: s.name }); });
    return st.length ? { st: st } : null;
  };
  const xcFare = function (km) {
    let f = 2;
    if (km > 4) f += Math.ceil((Math.min(km, 12) - 4) / 4);
    if (km > 12) f += Math.ceil((Math.min(km, 24) - 12) / 6);
    if (km > 24) f += Math.ceil((km - 24) / 8);
    return f;
  };
  Twin.xcSolve = function (g) {
    if (!Twin.ready(g)) return null;
    const nb = g.twin.nb, s = g.twin.state, y = g.year(), ch = CFG.choice, CK = CFG.CELL_M / 1000;
    const pairs = [];
    for (const lid in g.net.lines) {
      const L = g.net.lines[lid]; if (!L.xc) continue;
      let plid = null; for (const id in s.net.lines) if (s.net.lines[id].xc === L.xc) plid = id;
      if (!plid) continue;
      const a = halfOf(g.net, lid, 0, 0), b = halfOf(s.net, plid, nb.ox, nb.oy);
      if (a && b) pairs.push({ xc: L.xc, name: L.name, lid: lid, a: a, b: b, riders: 0, rev: 0, revA: 0, revB: 0, kmA: 0, kmB: 0 });
    }
    const out = { from: g.mapId, y: g.clock.y, m: g.clock.m, lines: pairs, trips: 0, riders: 0, revA: 0, revB: 0 };
    if (!pairs.length) return out;
    const A = areasOf(g.city, 0, 0, regionIds(info(g.mapId))), B = areasOf(nb.city, nb.ox, nb.oy, nb.mineRegions), K = U.interp(XC.k, y) * XC.base;
    const vot = U.interp(ch.vot, y), carKm = U.interp(ch.carCostPerKm, y), park = U.interp(ch.parking, y), v = U.interp(XC.carV, y), th = ch.theta || 0.065;
    const acc = function (ar, st) { const d = Math.hypot(ar.x - st.x, ar.y - st.y) * CK; return d <= 1.2 ? d / 4.5 * 60 : XC.feed[0] + XC.feed[1] * d; };
    for (const a of A) for (const b of B) {
      const d = Math.hypot(a.x - b.x, a.y - b.y) * CK;
      const T = K * (a.P * b.J + a.J * b.P + 0.6 * (a.P * b.C + a.C * b.P)) / 1e6 * Math.exp(-d / XC.L);
      if (!(T > 1)) continue;
      out.trips += T;
      const tc = d * 1.3 / v * 60 + 8 + (carKm * d * 1.3 + park) / vot * 60;
      let best = null;
      for (const p of pairs) for (const sa of p.a.st) {
        const ta = acc(a, sa); if (ta > 45) continue;
        for (const sb of p.b.st) {
          const tb = acc(b, sb); if (tb > 45) continue;
          const km = sa.km + sb.km, t = ta + tb + XC.asc + km / XC.lineV * 60 + xcFare(km) / vot * 60;
          if (!best || t < best.t) best = { p: p, t: t, ka: sa.km, kb: sb.km };
        }
      }
      if (!best) continue;
      const share = Math.min(XC.cap, 1 / (1 + Math.exp(th * (best.t - tc)))), r = T * share, fare = xcFare(best.ka + best.kb), fa = best.ka / Math.max(0.01, best.ka + best.kb);
      const p = best.p; p.riders += r; p.kmA += r * best.ka; p.kmB += r * best.kb; p.rev += r * fare; p.revA += r * fare * fa; p.revB += r * fare * (1 - fa);
    }
    for (const p of pairs) { if (p.riders > 0) { p.kmA /= p.riders; p.kmB /= p.riders; } out.riders += p.riders; out.revA += p.revA; out.revB += p.revB; delete p.a; delete p.b; }
    return out;
  };

  Twin.lineInfo = function (g, lid) {
    if (!Twin.ready(g)) return null;
    const net = g.draft ? g.draft.net : g.net, L = net.lines[lid]; if (!L || !L.xc) return null;
    const n = g.twin.nb.name, s = g.twin.state; let other = null;
    for (const id in s.net.lines) if (s.net.lines[id].xc === L.xc) other = s.net.lines[id];
    if (!other) return '跨市线路：' + n + '一侧' + (s.twinDraft && s.twinDraft.carry && s.twinDraft.carry.xc === L.xc ? '仍是草案，到' + n + '接着画并确认后贯通' : '还没有建设，画到市界后可直接延入' + n + '并一起确认') + '。';
    const x0 = g.twinXc && g.twinXc.lines ? g.twinXc.lines.find(function (p) { return p.xc === L.xc; }) : null;
    const flip = x0 && g.twinXc.from && g.twinXc.from !== g.mapId;
    const x = x0 ? (flip ? Object.assign({}, x0, { kmA: x0.kmB, kmB: x0.kmA, revA: x0.revB, revB: x0.revA }) : x0) : null;
    const description = '跨市线路：与' + n + '一侧贯通运营，过境乘客无需换乘；列车在两城各自运行本城一段，票款按统一的跨市计价、按两侧乘车里程分给两城。';
    const details = x && x.riders > 0 ? '跨市乘客约 ' + Math.round(x.riders) + ' 人次/日（平均在' + CM.DATA.city + '乘 ' + x.kmA.toFixed(1) + ' km、在' + n + '乘 ' + x.kmB.toFixed(1) + ' km），每日跨市票款约 ' + Math.round(x.rev) + ' 元，' + CM.DATA.city + '分得约 ' + Math.round(x.revA) + ' 元。' : '跨市客流在下一次月度结算时计算。';
    if (CM.I18n && CM.I18n.get() === 'en') return CM.I18n.text(description).trimEnd() + ' ' + CM.I18n.text(details);
    return description + details;
  };

  Twin.monthly = function (g) {
    if (!Twin.ready(g) || g._twinCatchUp) return;
    let r = null; try { r = Twin.xcSolve(g); } catch (e) { console.error('跨市客流计算出错：', e); return; }
    if (!r) return;
    g.twinXc = r; g.twin.state.twinXc = r;
    const days = U.daysInMonth(g.clock.y, g.clock.m);
    if (r.revA > 0) g.econ.income('fare', r.revA * days / 1e4);
    if (r.revB > 0) bookPartner(g, { fare: r.revB * days / 1e4 });
  };

  // ---------------- 邻城线网、草案、片区与市界绘制 ----------------
  const P0 = {};
  const geoCache = new WeakMap();
  const draftGeo = function (g, P, ver) {
    const base = g.twin.state.net, hit = geoCache.get(P);
    if (hit && hit.ver === ver && hit.base === base) return hit.segs;
    const segs = [], run = function (city) {
      segs.length = 0;
      for (const id in P.segments) {
        const sg = P.segments[id], o = base.segments[id]; if (o && JSON.stringify(o) === JSON.stringify(sg)) continue;
        if (!P.stations[sg.a] || !P.stations[sg.b]) continue;
        const L = P.lines[sg.line]; segs.push([(L && L.color) || '#3b82f6', segPts(P, sg, city)]);
      }
    };
    try { Twin.withPartner(g, function () { run(g.twin.nb.city); }, true); } catch (e) { run(null); }
    geoCache.set(P, { ver: ver, base: base, segs: segs });
    return segs;
  };

  Twin.draw = function (R, ctx, alpha) {
    const g = R.game; if (!Twin.ready(g) || alpha <= 0.02) return;
    const nb = g.twin.nb, ox = nb.ox, oy = nb.oy, z = R.z;
    ctx.save();
    // 市界：虚线
    ctx.globalAlpha = alpha * 0.75; ctx.strokeStyle = R.th && R.th.night ? 'rgba(200,210,226,.8)' : 'rgba(70,82,104,.8)'; ctx.lineWidth = 1.6; ctx.setLineDash([7, 5]);
    ctx.beginPath();
    const BV = R.viewAll || R.view, bx0 = BV ? BV.x0 - 2 : -1e9, by0 = BV ? BV.y0 - 2 : -1e9, bx1 = BV ? BV.x1 + 2 : 1e9, by1 = BV ? BV.y1 + 2 : 1e9;
    for (const s of nb.bounds) {
      if (Math.max(s[0], s[2]) < bx0 || Math.min(s[0], s[2]) > bx1 || Math.max(s[1], s[3]) < by0 || Math.min(s[1], s[3]) > by1) continue;
      const a = R.P(s[0], s[1], 0, P0), ax = a.x, ay = a.y, b = R.P(s[2], s[3], 0, P0); ctx.moveTo(ax, ay); ctx.lineTo(b.x, b.y);
    }
    ctx.stroke(); ctx.setLineDash([]);
    // 邻城已有线网
    const pv = nb.preview, lw = Math.max(1.8, R.lineWidthPx()), V = R.viewAll || R.view;
    const vx0 = V ? V.x0 - ox - 2 : -1e9, vy0 = V ? V.y0 - oy - 2 : -1e9, vx1 = V ? V.x1 - ox + 2 : 1e9, vy1 = V ? V.y1 - oy + 2 : 1e9;
    ctx.globalAlpha = alpha; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lw;
    for (const s of pv.segs) {
      const bb = s[3]; if (bb && (bb[2] < vx0 || bb[0] > vx1 || bb[3] < vy0 || bb[1] > vy1)) continue;
      ctx.beginPath();
      for (let i = 0; i + 1 < s[2].length; i += 2) { const q = R.P(s[2][i] + ox, s[2][i + 1] + oy, 0, P0); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
      ctx.strokeStyle = s[0]; ctx.stroke();
    }
    if (z >= 4) {
      const r = Math.max(2, lw * 0.7), night = R.th && R.th.night;
      ctx.fillStyle = night ? '#1b2433' : '#fff'; ctx.strokeStyle = night ? 'rgba(220,228,240,.95)' : 'rgba(43,52,68,.95)'; ctx.lineWidth = Math.max(1.2, r * 0.45);
      const inV = function (i) { const x = pv.st[i], y = pv.st[i + 1]; return x >= vx0 && x <= vx1 && y >= vy0 && y <= vy1; };
      for (let i = 0; i + 2 < pv.st.length; i += 3) { if (!inV(i)) continue; const q = R.P(pv.st[i] + ox, pv.st[i + 1] + oy, 0, P0); if (q.x < -20 || q.y < -20 || q.x > R.w + 20 || q.y > R.h + 20) continue; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      if (z >= 9) {
        ctx.font = '500 ' + (z >= 20 ? 13 : 12) + 'px ' + (R.fontFamily || 'sans-serif'); ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 3;
        for (let i = 0; i + 2 < pv.st.length; i += 3) {
          const nm = pv.st[i + 2]; if (!nm || !inV(i)) continue;
          const q = R.P(pv.st[i] + ox, pv.st[i + 1] + oy, 0, P0); if (q.x < -60 || q.y < -20 || q.x > R.w + 60 || q.y > R.h + 20) continue;
          ctx.strokeStyle = night ? 'rgba(20,26,36,.8)' : 'rgba(255,255,255,.9)'; ctx.strokeText(nm, q.x, q.y - r - 3);
          ctx.fillStyle = night ? 'rgba(226,232,242,.95)' : '#2b3444'; ctx.fillText(nm, q.x, q.y - r - 3);
        }
      }
    }
    // 邻城一侧的草案
    const drafts = [];
    if (g.draft && g.draft.net.__twin) drafts.push(g.draft.net.__twin);
    if (g.twin.state.twinDraft && g.twin.state.twinDraft.net) drafts.push(g.twin.state.twinDraft.net);
    const base = g.twin.state.net;
    for (const P of drafts) {
      ctx.globalAlpha = alpha; ctx.setLineDash([9, 6]); ctx.lineWidth = lw + 1;
      for (const s of draftGeo(g, P, P === pNetOf(g) ? g.draft.ver : -1)) {
        ctx.beginPath();
        for (let i = 0; i + 1 < s[1].length; i += 2) { const q = R.P(s[1][i] + ox, s[1][i + 1] + oy, 0, P0); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
        ctx.strokeStyle = s[0]; ctx.stroke();
      }
      ctx.setLineDash([]);
      const r = Math.max(2.4, lw * 0.9); ctx.lineWidth = 2;
      for (const id in P.stations) {
        const s = P.stations[id]; if (s.xc || base.stations[id]) continue;
        const q = R.P(s.x + ox, s.y + oy, 0, P0);
        if (s.v) ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.arc(q.x, q.y, s.v ? r * 0.65 : r, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2f6fd6'; ctx.stroke();
        if (s.v) { ctx.setLineDash([]); continue; }
        if (z >= 8 && s.name) { ctx.font = '500 12px ' + (R.fontFamily || 'sans-serif'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.strokeText(s.name, q.x, q.y - r - 8); ctx.fillStyle = '#2f4a78'; ctx.fillText(s.name, q.x, q.y - r - 8); ctx.lineWidth = 2; }
      }
    }
    // 正在邻城一侧画线的橡皮筋
    const tl = CM.ui && CM.ui.tools;
    if (tl && tl.nbChain && tl.tool === 'line' && tl.cursor && g.draft && g.draft.net.__twin) {
      const s = g.draft.net.__twin.stations[tl.nbChain];
      if (s) {
        const a = R.P(s.x + ox, s.y + oy, 0, P0);
        ctx.globalAlpha = alpha * 0.85; ctx.setLineDash([6, 5]); ctx.lineWidth = lw; ctx.strokeStyle = '#2f6fd6'; ctx.beginPath(); ctx.moveTo(a.x, a.y);
        for (const p of tl.bends.concat([[tl.cursor.x, tl.cursor.y]])) { const q = R.P(p[0], p[1], 0, P0); ctx.lineTo(q.x, q.y); }
        ctx.stroke(); ctx.setLineDash([]);
        for (const p of tl.bends) { const q = R.P(p[0], p[1], 0, P0); ctx.fillStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      }
    }
    // 邻城未开放范围标签与片区名
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const ink = R.th && R.th.night ? 'rgba(226,232,242,.85)' : 'rgba(46,56,74,.78)', halo = R.th && R.th.night ? 'rgba(20,26,36,.7)' : 'rgba(255,255,255,.8)';
    const text = function (s, x, y, px, weight) { const q = R.P(x, y, 0, P0); if (q.x < -200 || q.y < -60 || q.x > R.w + 200 || q.y > R.h + 60) return; ctx.font = weight + ' ' + px + 'px ' + (R.fontFamily || 'sans-serif'); ctx.lineWidth = 3; ctx.strokeStyle = halo; ctx.strokeText(s, q.x, q.y); ctx.fillStyle = ink; ctx.fillText(s, q.x, q.y); };
    if (z < 24 && nb.lock.labels) {
      ctx.globalAlpha = alpha; const li = (R.th && R.th.lockInk) || ink;
      for (const l of nb.lock.labels) {
        const x = l[1] + ox, y = l[2] + oy; if (x > 0 && y > 0 && x < g.city.W && y < g.city.H && !nb.mask[Math.floor(y) * g.city.W + Math.floor(x)]) continue;
        const q = R.P(x, y, 0, P0); if (q.x < -200 || q.y < -60 || q.x > R.w + 200 || q.y > R.h + 60) continue;
        ctx.font = '500 12px ' + (R.fontFamily || 'sans-serif'); ctx.lineWidth = 3; ctx.strokeStyle = halo; ctx.strokeText(l[0], q.x, q.y); ctx.fillStyle = li; ctx.fillText(l[0], q.x, q.y);
      }
    }
    if (z >= 9 && z < 40) {
      ctx.globalAlpha = alpha * 0.9;
      for (const l of nb.labels) { const x = l[1] + ox, y = l[2] + oy; if (x > 0 && y > 0 && x < g.city.W && y < g.city.H && !nb.mask[Math.floor(y) * g.city.W + Math.floor(x)]) continue; text(l[0], x, y, 12, '500'); }
    }
    ctx.restore();
  };

  Twin.territory = function (g) { return Twin.ready(g) ? g.twin.nb.mask : null; };
  Twin.regionIds = function (g) { const T = Twin.ready(g) ? info(g.mapId) : null; return T ? regionIds(T) : null; };
  Twin.camBounds = function (g) {
    if (!Twin.ready(g)) return null;
    const nb = g.twin.nb, W = g.city.W, H = g.city.H;
    return [Math.min(0, nb.ox), Math.min(0, nb.oy), Math.max(W, nb.ox + nb.W), Math.max(H, nb.oy + nb.H)];
  };
  Twin.savedDraft = function (g) {
    const d = g && g.draft;
    if (!Twin.ready(g) || !d || (!d.net.__twin && !Object.values(d.net.lines).some(function (l) { return l.xc; }))) return undefined;
    return { net: d.net, undo: d.undo, redo: d.redo };
  };
  Twin.restoreDraft = function (g, saved) {
    if (!saved || !saved.net || !Twin.ready(g)) return;
    const M = CM.Metro, ok = function (n) { return n && !M.validate(n) && (!n.__twin || !M.validate(n.__twin)); };
    if (!ok(saved.net)) return;
    const history = function (entries) { return Array.isArray(entries) ? entries.slice(-120).filter(function (raw) { try { return ok(JSON.parse(raw)); } catch (e) { return false; } }) : []; };
    const ownerKey = g.activeDraftKey ? g.activeDraftKey() : 'pub';
    const d = { ownerKey: ownerKey, orgId: ownerKey === 'pub' ? 0 : Number(ownerKey.slice(4)), baseNet: M.clone(g.net), baseVer: g.netVersion, net: saved.net, undo: history(saved.undo), redo: history(saved.redo), ver: 1, evalVer: -1, compVer: -1, pred: { state: 'idle' } };
    g.draft = d;
    if (!g.drafts) g.drafts = {};
    g.drafts[ownerKey] = d;
    g.twinDraftBack = saved.carry || null;
  };
  Twin.serialize = function (g) {
    return (g && g.twin && g.twin.state && g.twin.state.meta) ? { map: g.twin.map, state: g.twin.state } : undefined;
  };
})(window.CM);
