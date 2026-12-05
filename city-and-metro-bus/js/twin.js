'use strict';
// 双城（twin）试点：广州 ⇄ 佛山（v4.1）
// 与「单图双账」不同，这里是**两张独立地图、一份存档**：
//  · 当前城市照常序列化，另一座城市的完整状态放在 g.twin.state 里（离开时的样子）；
//  · 切换时把当前城市塞进对方的 twin.state，再载入对方，日期与当前城市对齐；
//  · 两张图各自有独立的线网、财政、车队与任务，互不合并。
// 尚未实现（下一步）：邻城在地图外的静默渲染、离开期间的逐月补算、跨市联合作业。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const Twin = CM.Twin = {};

  Twin.info = function (id) {
    const m = CM.MAPS && CM.MAPS[id];
    return (m && m.twin) || null;
  };
  Twin.on = function (g) { return !!(g && g.twin && g.twin.map && CM.MAPS[g.twin.map]); };
  Twin.partnerOf = function (id) { const t = Twin.info(id); return t ? t.map : null; };
  Twin.partnerName = function (g) {
    const t = Twin.on(g) ? Twin.info(g.mapId) : null;
    return (t && t.name) || (g && g.twin && CM.MAPS[g.twin.map] && CM.MAPS[g.twin.map].name) || '邻城';
  };
  // 开局/读档时接上 twin：只记下对方地图与它的状态，真正的载入留到切换时
  Twin.attach = function (g) {
    const t = Twin.info(g && g.mapId);
    if (!t || g.tutorial) { g.twin = null; return; }
    const prev = g.twin || {};
    g.twin = Object.assign({ map: t.map }, prev);
    if (prev.state == null) g.twin.state = null;
  };

  Twin.switching = false;
  // 本地槽：切过去以后对方那份状态（避免反复序列化）
  const warm = {};
  Twin.dropWarm = function () { for (const k of Object.keys(warm)) delete warm[k]; };

  // 切到对方城市。返回 false 表示没有动作（没开双城 / 正在结算 / 已切换中）
  Twin.switchTo = function (ui) {
    const g = ui && ui.g && ui.g();
    if (!g || !Twin.on(g) || Twin.switching) return false;
    if (g.pending || g.jumping || (CM.isLoading && CM.isLoading())) { if (ui.toast) ui.toast('正在结算或载入，稍候再切换城市', 'warn'); return false; }
    if (g.draft && g.draft.liveSnap) { if (ui.toast) ui.toast('正在拖动，松手后再切换', 'warn'); return false; }
    const from = g.mapId, to = g.twin.map, mp = CM.MAPS[to];
    if (!mp) return false;
    let cur;
    try { cur = g.serialize(); } catch (e) { if (ui.toast) ui.toast(String((e && e.message) || e), 'warn'); return false; }
    const saved = cur.twin && cur.twin.state ? cur.twin.state : null;
    const clock = Object.assign({}, g.clock);
    delete cur.twin;   // 当前城市交给对方存档
    Twin.switching = true;
    // 看门狗：载入失败或中途放弃时，别让切换锁把后续切换全挡住
    const wd = setTimeout(function () { Twin.switching = false; }, 180000);
    const fail = function (msg) { clearTimeout(wd); Twin.switching = false; if (ui.toast) ui.toast(msg, 'warn'); };
    const hand = function (P) {
      clearTimeout(wd);
      P.meta = Object.assign({}, P.meta, { map: to, gameId: g.id, name: g.name, mode: g.mode, mapVersion: mp.mapVersion || 1, scenario: mp.scenario || '', mapFp: mp.fp || '' });
      P.twin = { map: from, state: cur };
      // 两城日期始终一致：对方落后就把时钟对齐（补算留到下一步）
      P.clock = Object.assign({}, clock);
      P.__twinArrive = { from: from, clock: clock };
      CM.loadGame(P);
      if (ui.toast) ui.toast('正在切到「' + (mp.name || to) + '」…', 'info');
    };
    (async function () {
      try { await CM.loadGeo(to); } catch (e) { fail('「' + (mp.name || to) + '」地图数据载入失败：' + (e && e.message)); return; }
      try {
        if (saved) { hand(saved); return; }
        // 第一次过去：按同一日期新开一局（同一 seed，保证地形一致）。
        // Game.create 用的是「当前地图」的 DATA/GEO，所以必须先切到对方地图再建。
        CM.useMap(to);
        const pg = CM.Game.create({ mode: g.mode, seed: g.seed, name: g.name, startYear: clock.y });
        pg.clock = Object.assign({}, clock);
        const P = pg.serialize();
        if (pg.model) { pg.model.retired = true; pg.model.cancelPredict && pg.model.cancelPredict(); }
        hand(P);
      } catch (e) {
        try { CM.useMap(from); } catch (e2) { /* 回不去也只能到此为止 */ }
        fail('创建「' + (mp.name || to) + '」失败：' + (e && e.message));
      }
    })();
    return true;
  };

  // 载入完成后的收尾：清掉切换锁、回到玩家原来在的那一侧（镜头落在对方城市中心）
  Twin.arrived = function (g, ui) {
    if (!g) return;
    Twin.attach(g);
    Twin.switching = false;
    if (g.twin && g.twin.map && ui && ui.toast) { /* 提示已在切换时给出 */ }
  };
})(window.CM);
