'use strict';
// 启动与主循环
(function (CM) {
  const CFG = CM.CFG;
  const canvas = document.getElementById('map');
  const R = new CM.Renderer(canvas);
  const ui = new CM.UI(R);
  const tools = new CM.Tools(R, ui);
  ui.tools = tools;
  if (CM.Quick) CM.Quick.init(ui);
  CM.R = R; CM.ui = ui; CM.tools = tools;
  CM.Follow.init(ui);
  CM.agents = new CM.Agents();
  CM.game = null;

  // 平滑切换（v2.1）：把当前画面复制到覆盖层上，新画面在快照下面以放宽的预算一次画清（最多约 1.2 秒，
  // 不再露出模糊的低分辨率块）；就绪后快照淡出，reveal（如界面换色）在同一帧开始，两者用同样的时长与缓动。
  // 调用方在 crossfade 返回后再切换地图（主题、开始界面背景），快照取的是切换前的画面
  let fadeT = null, waiting = null;
  function applyReveal(reveal) {
    if (!reveal) return;
    const root = document.documentElement;
    root.classList.add('theme-fade'); clearTimeout(fadeT);
    reveal();
    fadeT = setTimeout(function () { root.classList.remove('theme-fade'); }, 650);
  }
  function crossfade(reveal) {
    if (waiting) {   // 上一次切换还在快照下准备：沿用那张快照（画布上已是未画完的新画面），合并 reveal
      const prev = waiting.reveal;
      waiting.reveal = !reveal ? prev : (prev ? function () { prev(); reveal(); } : reveal);
      waiting.t0 = performance.now(); waiting.f0 = R.frame; R.warm(1200);
      return;
    }
    let snap = null;
    if (!CM.Settings.reducedMotion() && R.frame && canvas.width && canvas.height) {
      snap = document.createElement('canvas');
      snap.width = canvas.width; snap.height = canvas.height; snap.className = 'map-snap';
      try { snap.getContext('2d').drawImage(canvas, 0, 0); } catch (e) { snap = null; }
    }
    if (!snap) { if (reveal) reveal(); return; }
    canvas.insertAdjacentElement('afterend', snap);
    const job = waiting = { reveal: reveal, t0: performance.now(), f0: R.frame };
    R.warm(1200);
    const wait = function () {
      // 等画面内的缓存准备好再收起快照。
      const ready = !R.game || (R.frame > job.f0 + 1 && R.sharpReady());
      if (!ready && performance.now() - job.t0 < 1200) { requestAnimationFrame(wait); return; }
      waiting = null; R.warmUntil = 0;
      applyReveal(job.reveal);
      requestAnimationFrame(function () { snap.classList.add('out'); });
      setTimeout(function () { snap.remove(); }, 800);
    };
    requestAnimationFrame(wait);
  }
  CM.crossfade = crossfade;
  // 浅色 / 深色主题：界面（CSS 变量）与地图（渲染主题）同步切换；选择由「设置」保存。
  // 地图先在旧画面快照下画好新主题，再与界面颜色一起过渡
  let themeTransition = null, themeRequest = 0, lastThemePoint = null;
  window.addEventListener('pointerdown', function (e) { lastThemePoint = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);
  CM.setTheme = function (name) {
    name = name === 'dark' ? 'dark' : 'light';
    const reveal = function () {
      document.documentElement.dataset.theme = name;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', name === 'dark' ? '#111925' : '#eaf1f7');
      if (CM.Settings.get('colorBlind')) {
        CM.Settings.apply('colorBlind');
        ui._toKey = ''; ui.renderToolOpts(); ui.rerenderPage();
        ui.renderDock();
      }
      if (CM.Stats && CM.Stats.isOpen()) CM.Stats.redraw();
    };
    const root = document.documentElement, request = ++themeRequest;
    if (themeTransition) { try { themeTransition.skipTransition(); } catch (e) { /* 已完成 */ } }
    if (root.dataset.theme === name && R.themeName === name) { reveal(); return; }
    if (typeof document.startViewTransition === 'function' && !CM.Settings.reducedMotion() && (!R.game || R.frame > 0) && !document.hidden && !waiting) {
      const p = lastThemePoint && performance.now() - lastThemePoint.at < 1500 ? lastThemePoint : { x: R.w - 40, y: 40 };
      root.style.setProperty('--vt-x', p.x + 'px'); root.style.setProperty('--vt-y', p.y + 'px');
      root.style.setProperty('--vt-r', (Math.ceil(Math.hypot(Math.max(p.x, R.w - p.x), Math.max(p.y, R.h - p.y))) + 2) + 'px');
      root.classList.remove('theme-fade'); root.classList.add('vt-theme');
      try {
        const transition = themeTransition = document.startViewTransition(async function () {
          if (request !== themeRequest) return;
          if (R.themeName !== name) R.setTheme(name);
          reveal();
          if (!R.game) return;
          R.warm(800);
          const until = performance.now() + 800;
          while (request === themeRequest && R.game && !R.sharpReady() && !document.hidden && performance.now() < until) {
            await new Promise(function (resolve) { setTimeout(resolve, 0); });
            if (request === themeRequest) R.render(0, ui);
          }
          if (request === themeRequest) R.warmUntil = 0;
        });
        const done = function () { if (themeTransition === transition) { themeTransition = null; root.classList.remove('vt-theme'); } };
        transition.finished.then(done, done); transition.ready.catch(function () { /* 快速切换时可跳过 */ });
        setTimeout(function () { if (themeTransition === transition) { try { transition.skipTransition(); } catch (e) {} done(); } }, 2200);
        return;
      } catch (e) { themeTransition = null; root.classList.remove('vt-theme'); }
    }
    if (R.themeName !== name && R.game) { crossfade(reveal); R.setTheme(name); }
    else if (R.themeName !== name) { R.setTheme(name); applyReveal(reveal); }
    else applyReveal(reveal);
  };
  CM.Settings.apply();

  const menuBg = document.getElementById('menubg');
  function showMenuBg(on) {
    menuBg.classList.toggle('off', !on);
    CM.MenuBg.run(on);
  }
  function fail(e, what) {
    console.error(e);
    ui.openScreen(CM.U.h('div', { class: 'card' }, CM.U.h('h2', null, what + '失败'), CM.U.h('div', { class: 'callout bad' }, String(e && e.message || e)),
      CM.U.h('div', { class: 'modal-actions' }, CM.U.h('button', { class: 'btn primary', onclick: function () { if (CM.game) ui.closeScreen(); else ui.showStart(); } }, '确定'))));
  }
  function geoLoadError(error, mapId, retry, isNew) {
    const h = CM.U.h;
    console.warn(error.message, error.file);
    const back = function () {
      if (CM.game) ui.closeScreen();
      else if (isNew) ui.showMapSelect(mapId);
      else ui.showSaveManager(false, mapId);
    };
    ui.openScreen(h('div', { class: 'card' }, ui.cardHead('error', 'b-red', '无法载入地图'),
      ui.callout('bad', 'error', error.message),
      h('p', { class: 'note' }, '请检查网络连接后重试。若游戏刚更新，可以刷新页面后再进入。'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: back }, '返回'),
        h('button', { class: 'btn primary', onclick: retry }, '重试载入'))), back);
  }
  function start(g, isNew) {
    if (CM.Soundscape) CM.Soundscape.reset();
    if (CM.Follow) CM.Follow.stop(true);
    if (CM.Tutorial) CM.Tutorial.detach();
    if (CM.game && CM.game !== g && CM.game.model) CM.game.model.retired = true;   // 旧进度的交通求解不再占用工作线程
    CM.game = g;
    if (CM.Twin) CM.Twin.arrived(g, ui);   // 双城：接上对方地图（切换后清锁、镜头交回玩家）
    if (CM.Fleet) CM.Fleet.ensure(g, isNew);   // 车队（v2.5）：新局的既有线路与旧存档按当前运营所需建立车队，并接入模拟
    R.setGame(g);
    CM.releaseGeos();
    showMenuBg(false);
    CM.agents.reset();
    const arrive = g.twinArrive;
    if (!arrive && CM.Twin && CM.Twin.dropWarm) CM.Twin.dropWarm();
    tools.nbChain = tools.nbLine = null;
    tools.tool = 'select'; tools.chain = null; tools.bends = []; tools.pointMode = ''; tools.lineChoice = 'new';
    tools.newLineColor = null; tools.newLineSpeed = null; tools.clearMeasure();
    tools.drag = tools.ptr = tools.cursor = tools.hover = tools.hint = tools.snapPt = tools.mouse = tools.portalHover = null;
    tools.lineLock = false; tools.keys.clear(); tools.keyMods = {};
    tools.resetTouches();
    ui.setTooltip(null); R.cv.style.cursor = '';
    ui.attachGame(g);
    // 新开局随后要显示简报：载入卡片直接换成简报，不先关掉界面层（v2.3：以前会露出一帧游戏界面再盖上，看起来闪一下）
    const briefNext = isNew && !g.tutorial && CM.DATA.briefing && ui.showBriefing;
    if (!briefNext) ui.closeScreen();
    const mp = CM.curMap(), cam = mp.cam || { cx: CFG.W / 2, cy: CFG.H / 2, zoom: 18 };
    R.cam.cx = cam.cx; R.cam.cy = cam.cy; R.cam.zoom = R.cam.tz = cam.zoom; R.cam.view = 1; R.cam.t = 1; R.cam.under = R.cam.tu = 0; R.cam.anchor = null; R.cam.fly = null;
    if (arrive && arrive.cam) {
      if (arrive.cam.view != null) { R.cam.view = R.cam.t = arrive.cam.view; }
      if (arrive.cam.under != null) { R.cam.under = R.cam.tu = arrive.cam.under; }
    }
    if (arrive && arrive.at) {
      R.cam.cx = arrive.at[0]; R.cam.cy = arrive.at[1];
      if (arrive.cam && arrive.cam.zoom) R.cam.zoom = R.cam.tz = arrive.cam.zoom;
    }
    ui.renderToolbar();
    if (arrive && arrive.tool) tools.tool = arrive.tool;
    if (arrive && arrive.chain && g.draft) {
      const a = arrive.chain, n = g.draft.net;
      if (n.stations[a.chain]) { tools.chain = a.chain; tools.lineChoice = n.lines[a.line] ? a.line : 'new'; tools.lineLock = tools.lineChoice !== 'new'; }
      if (n.__twin && n.__twin.stations[a.nbChain]) { tools.nbChain = a.nbChain; tools.nbLine = a.nbLine; }
      if (tools.chain || tools.nbChain) tools.bends = a.bends || [];
    }
    g.setSpeed(0);
    if (g.tutorial && CM.Tutorial) {
      if (isNew) ui.doAutosave(); else ui.markSaved(g, Date.now());
      CM.Tutorial.attach(ui, g);
    } else if (isNew) {
      ui.doAutosave();
      // 开局简报：这座城市当时的交通格局（东京为接管银座线）；关闭后打开任务面板
      const tip = function () { ui.toast('游戏已暂停：先规划线路，再按' + (CM.Keys.hint('pause') ? ' ' + CM.Keys.hint('pause') + ' 或' : '') + ' ▶ 开始。', 'info', { label: '怎么玩？', fn: function () { ui.openPage('guide', 'start', { root: true }); } }); ui.openPage('tasks', null, { root: true }); };
      if (CM.DATA.briefing && ui.showBriefing) ui.showBriefing(tip); else tip();
    } else if (arrive) {
      g.twinArrive = null;
      ui.markUnsaved();
      // 延后 800ms 再执行自动保存，避免切换落地的第一帧被序列化卡顿
      if (!g.backupFailed) setTimeout(function () { if (CM.game === g && !g.backupFailed) ui.doAutosave(); }, 800);
      if (arrive.speed > 0) g.setSpeed(arrive.speed);
      ui.toast('已到' + CM.DATA.city, 'good');
    } else {
      ui.markSaved(g, Date.now());
      ui.toast('存档已载入（' + g.clock.y + '年' + g.clock.m + '月），' + (CM.Keys.hint('pause') ? '按 ' + CM.Keys.hint('pause') + ' 继续' : '点 ▶ 继续'), 'good');
    }
    // 旧存档升级（升级前的原存档已由 Save.load 另存为备份）：提示并保存升级后的进度
    if (!isNew && g.upgradeNote) {
      // 读入的旧快照与内存中的升级结果不同；备份失败时尤其不能把尚未落盘的升级标为「已保存」。
      ui.markUnsaved();
      ui.toast(g.upgradeNote, g.backupFailed ? 'warn' : 'info'); g.upgradeNote = null;
      if (!g.backupFailed) ui.doAutosave();
    }
    ui.renderToolbar();
  }
  // 驱动开局 / 读档生成器：等待工作线程时让出主线程，普通步骤按短时间片推进。
  // 地图配置切换后暂停旧进度的模拟与绘制；失败时恢复旧地图、货币及进度。
  CM.loadProgress = function (p, label) {
    const job = loading;
    if (job && (p > job.reported || label !== job.reportedLabel)) {
      job.waitAt = null; job.reported = p; job.reportedLabel = label;
    }
    ui.loadProgress(p, label);
  };
  let loading = null;
  const LOAD_WAIT_LIMIT = 60000;
  CM.isLoading = function () { return loading !== null; };
  // 零延迟宏任务让出主线程：规避浏览器对嵌套 setTimeout(..., 0) 的 4ms 强制钳制，显著提速首次进图
  let loadCh = null, loadQ = [];
  if (typeof MessageChannel !== 'undefined') {
    loadCh = new MessageChannel();
    // 先进先出队列：后台交通推算与切图载入可能同时分片让出，共用单个槽位时后调度者会一直覆盖前一个回调，把载入卡死
    loadCh.port1.onmessage = function () { const fn = loadQ.shift(); if (fn) fn(); };
  }
  function scheduleLoadTick(job, fn) {
    if (loadCh) { loadQ.push(fn); loadCh.port2.postMessage(0); }
    else job.timer = setTimeout(fn, 0);
  }
  // ---- v4.28：进图后的后台求解 ----
  // 开局/读档的「居民出行」不再挡在遮罩后面（见 game.js 的 deferSolve）。城市与既有线网一生成就把画面交给玩家，
  // 这一轮求解用与载入相同的分片/让出策略在后台跑：主线程每次只占 24 ms，拖动、缩放、量距离都不受影响；
  // 算完把 OD 挂上、写交通缓存，再恢复玩家此前点的 ▶。这样进图时间只跟几何有关，与线程池这一版起不起得来无关。
  let solveHintEl = null;
  function solveHint(text) {
    if (!text) { if (solveHintEl) { solveHintEl.remove(); solveHintEl = null; } return; }
    if (!solveHintEl) {
      solveHintEl = document.createElement('div');
      solveHintEl.setAttribute('aria-live', 'polite');
      solveHintEl.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:70;'
        + 'padding:7px 15px;border-radius:999px;background:rgba(18,22,30,.86);color:#fff;'
        + 'font:12px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.02em;'
        + 'pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,.22)';
      document.body.appendChild(solveHintEl);
    }
    solveHintEl.textContent = text;
  }
  CM.solveHint = solveHint;
  function beginSolveJob(g) {
    const pend = g.simPending;
    if (!pend) return;
    // v4.30：后台补算要快，但不能把所有核坐满。这里只借两个需求线程 + 两个额外道路线程（CarPool.extra），
    // 八核机器上留出四核给渲染与交互；拖动/缩放期间后台整段停手（见 tick），所以手感不受影响。
    g.simPending = pend;
    const bg = { timer: null };
    const netVer0 = g.netVersion;   // 后台算的这 4 秒里玩家可能已经建了站/线：算完再让模型按新线网补一轮
    let done = false, waitAt = 0;
    CM.__quietSolve = true;
    try {
      if (CM.DemandPool) { CM.DemandPool.cap = 3; CM.DemandPool.probeMs = 1500; if (CM.DemandPool.ready) CM.DemandPool.ready(); }
      if (CM.CarPool) CM.CarPool.extra = 4;
    } catch (e) { }
    const gen = (function* () {
      g.model.onSolveProgress = function (f) { solveHint('正在推算客流与班次 ' + Math.round(CM.U.clamp(f, 0, 1) * 100) + '%（可以先拖动、排线路）'); };
      try {
        yield* g.model.solveGen(pend.rounds);
        if (pend.wake) g.model.wake(pend.wake);
      } finally { g.model.onSolveProgress = null; }
    })();
    const stop = function () {
      if (bg.timer) { clearTimeout(bg.timer); bg.timer = null; }
      if (CM.CarPool && CM.CarPool.onReq === resume) CM.CarPool.onReq = null;
    };
    const finish = function (failed) {
      if (done) return; done = true; stop();
      CM.__quietSolve = false;
      try {
        if (CM.CarPool) { CM.CarPool.extra = 0; CM.CarPool.ready(); }
        if (CM.DemandPool) { CM.DemandPool.cap = 8; CM.DemandPool.release(); }
      } catch (e) { }
      g.simPending = null; solveHint(null);
      if (!failed) {
        if (pend.key && CM.TrafficCache) { try { CM.TrafficCache.track(g, pend.key); } catch (e) { console.warn(e); } }
        if (g.netVersion !== netVer0) { try { g.model.wake(2); } catch (e) { } }
        if (CM.game === g) { ui.renderToolbar(); if (CM.R && CM.R.invalidate) CM.R.invalidate(); }
        if (g.speedWanted && CM.game === g) g.setSpeed(g.speedWanted);
        if (CM.game === g) ui.toast('客流与班次已就绪，可以开始运行了', 'info');
      } else if (CM.game === g) {
        ui.toast('客流推算未完成，可以继续规划；开始运行时会重试', 'warn');
      }
    };
    const resume = function () {
      if (done) return;
      if (bg.timer) { clearTimeout(bg.timer); bg.timer = null; }
      scheduleLoadTick(bg, tick);
    };
    const tick = function () {
      if (done) return;
      if (CM.game !== g) { try { gen.return(); } catch (e) { } CM.__quietSolve = false; stop(); g.simPending = null; solveHint(null); return; }
      // 玩家正在拖动或连续缩放：后台完全停手，松手 120 ms 后再继续（比「每帧抢 8 ms」更不打扰）
      const R = CM.R;
      if (R && (R.interacting || R._zoomingFast)) { bg.timer = setTimeout(tick, 120); return; }
      const t0 = performance.now();
      try {
        for (;;) {
          const r = gen.next();
          if (r.done) { finish(false); return; }
          if (r.value === CM.SIM_WAIT) {
            if (!waitAt) waitAt = performance.now();
            if (performance.now() - waitAt >= 60000) { solveHint(null); try { gen.return(); } catch (e) { } finish(true); return; }
            if (CM.CarPool) CM.CarPool.onReq = resume;
            bg.timer = setTimeout(tick, 10);
            return;
          }
          waitAt = 0;
          if (performance.now() - t0 >= 8) { scheduleLoadTick(bg, tick); return; }
        }
      } catch (e) { console.error('后台客流推算失败', e); try { gen.return(); } catch (x) { } finish(true); }
    };
    solveHint('正在推算客流与班次…');
    tick();
  }
  CM.beginSolveJob = beginSolveJob;
  function cancelLoad() {
    const job = loading;
    if (!job) return;
    loading = null;
    clearTimeout(job.timer);
    if (CM.CarPool && CM.CarPool.onReq === job.resume) CM.CarPool.onReq = null;
    if (job.gen) job.gen.return();
    if (job.releaseGeo) job.releaseGeo();
  }
  function runLoad(mapId, message, makeGen, isNew, what, quiet, extraTask) {
    if (loading) return;   // 包括尚未开始的延时任务，防止快速重复点击启动两次载入
    mapId = CM.MAPS[mapId] ? mapId : 'gz';
    // 提前预热交通求解 Worker 池（与地图下载/栅格化并行，消除首次进图冷启动停顿）
    try {
      if (CM.CarPool && CM.CarPool.ready) CM.CarPool.ready();
      if (CM.OdPool && CM.OdPool.ready) CM.OdPool.ready();
      if (CM.SkimPool && CM.SkimPool.ready) CM.SkimPool.ready();
    } catch (e) {}
    const prev = CM.game;
    const job = loading = { gen: null, timer: null, waitAt: null, reported: -1, reportedLabel: null, mapId: CM.mapId, prevRetired: prev && prev.model && prev.model.retired };
    if (prev && prev.model) prev.model.retired = true;
    if (CM.CarPool) CM.CarPool.onReq = null;
    ui.showLoading(message, quiet ? 'twin' : isNew ? (message.includes('推演') ? 'pre' : 'new') : 'load', quiet ? null : mapId);
    if (!CM.geoReady(mapId)) CM.loadProgress(0.02, '正在下载地图数据…');
    const end = function () {
      clearTimeout(job.timer);
      if (CM.CarPool && CM.CarPool.onReq === job.resume) CM.CarPool.onReq = null;
      if (job.releaseGeo) job.releaseGeo();
      loading = null;
    };
    const step = function () {
      if (loading !== job) return;
      clearTimeout(job.timer);
      try {
        if (job.geoError) throw job.geoError;
        if (!job.gen) {
          CM.useMap(mapId);
          if (job.releaseGeo) job.releaseGeo();
          job.gen = makeGen();
        }
        const t0 = performance.now();
        for (;;) {
          const r = job.gen.next();
          if (r.done) {
            job.gen = null;
            if (CM.CarPool && CM.CarPool.onReq === job.resume) CM.CarPool.onReq = null;
            ui.finishLoading(function () {
              if (loading !== job) { if (r.value.model) r.value.model.retired = true; return; }
              end();
              start(r.value, isNew);
              // v4.28：居民出行不再挡在遮罩后面（game.js 的 deferSolve）。进城后在这里补算——
              // 玩家这段时间可以拖动地图、量距离、排线路，不必盯着进度条；算完自动挂上并把 ▶ 放开。
              if (r.value && r.value.simPending) beginSolveJob(r.value);
            });
            return;
          }
          if (r.value === CM.SIM_WAIT) {
            if (job.waitAt === null) job.waitAt = performance.now();
            if (performance.now() - job.waitAt >= LOAD_WAIT_LIMIT) {
              const error = new Error('恢复交通计算长时间未响应，已停止本次载入。');
              error.code = 'LOAD_TIMEOUT'; throw error;
            }
            if (CM.CarPool) CM.CarPool.onReq = job.resume;
            // v4.18：等线程结果的兜底轮询从 80 ms 收到 10 ms。工作线程一算完就会通过 onReq 立刻唤醒，
            // 这个定时器只是后台标签页／异常环境的保险；80 ms 意味着每次等待最多白等两帧，大图十几轮下来能差 1–2 秒。
            job.timer = setTimeout(step, 10);
            return;
          }
          job.waitAt = null;
          if (performance.now() - t0 >= 24) { scheduleLoadTick(job, step); return; }
        }
      } catch (e) {
        try { if (job.gen) job.gen.return(); } catch (closeError) { console.error(closeError); }
        end();
        if (e && e.code === 'LOAD_TIMEOUT') for (const pool of [CM.SkimPool, CM.OdPool, CM.CarPool]) if (pool) pool.fail('载入计算长时间未响应');
        // 回退到载入前的地图；若那份数据刚好已被释放（懒加载后可能发生），只做清理，不再切图
        try { CM.useMap(job.mapId || 'gz'); } catch (mapError) { console.warn(mapError); }
        CM.releaseGeos();
        if (prev && CM.game === prev) {
          if (prev.model) prev.model.retired = job.prevRetired;
          if (CM.applyMoneyEra) CM.applyMoneyEra(prev.clock.y, prev.clock.m);
        }
        if (e?.code === 'GEO_LOAD') geoLoadError(e, mapId, function () { runLoad(mapId, message, makeGen, isNew, what, quiet, extraTask); }, isNew);
        else if (what === '载入存档') ui.showLoadError(e, ui._loadingSlotId); else fail(e, what);
      }
    };
    job.resume = function () { if (loading === job) { clearTimeout(job.timer); scheduleLoadTick(job, step); } };
    const queue = function () { if (loading === job) { const wait = Math.max(0, (ui._zoomUntil || 0) - performance.now()); if (wait > 4) job.timer = setTimeout(step, wait); else scheduleLoadTick(job, step); } };
    const maps = [mapId, CM.Twin && CM.Twin.partnerOf(mapId)].filter(Boolean);
    const tasks = maps.map(function (id) { return CM.holdGeo(id); });
    if (extraTask) tasks.push(extraTask);
    Promise.allSettled(tasks).then(function (results) {
      const geoRes = results.slice(0, maps.length);
      const held = maps.filter(function (id, i) { return geoRes[i].status === 'fulfilled'; });
      const release = function () { job.releaseGeo = null; for (const id of held) CM.unholdGeo(id); };
      if (loading !== job) { release(); return; }
      job.releaseGeo = release;
      const err = geoRes.find(function (r) { return r.status === 'rejected'; });
      if (err) job.geoError = err.reason;
      queue();
    });
  }
  // opts.map：地图（默认广州）；opts.tutorial：新手教程
  CM.newGame = function (opts) {
    ui._slotLoadRequest = null;
    ui._loadingSlotId = null;
    if (CM.Soundscape) CM.Soundscape.reset();
    const mp = CM.MAPS[opts.map] || CM.MAPS.gz;
    const o = Object.assign({}, opts);
    const seed = o.seed || (mp.cfg.START.y * 10000 + 101);
    const key = 'new:' + mp.id + ':' + (o.mode || '') + ':' + seed + ':' + (o.startYear || 0) + ':' + (o.unlockAll ? 1 : 0) + ':' + (o.tutorial ? 1 : 0);
    o.__trafficKey = key;
    // v4.28：默认「先出图、后算账」——居民出行不挡进图（见 Game.createGen 的 deferSolve）。
    // 只有从起始年往前推演的剧本（prehistoryGen 要反复求解）和教程不走这条路。
    if (o.deferSolve === undefined) o.deferSolve = !o.tutorial && !(o.startYear > mp.cfg.START.y);
    const prefetch = (!o.tutorial && !(o.startYear > mp.cfg.START.y) && CM.TrafficCache && CM.TrafficCache.get)
      ? CM.TrafficCache.get(key).then(function (snap) { if (snap) o.__trafficState = snap; }).catch(function () {})
      : null;
    const cityLabel = mp.data.city || mp.name || mp.id;
    runLoad(mp.id, o.startYear > mp.cfg.START.y ? '从 ' + mp.cfg.START.y + ' 年推演到 ' + o.startYear + ' 年的' + cityLabel : '正在生成 ' + mp.cfg.START.y + ' 年的' + cityLabel + '，并计算居民出行…', function () { return CM.Game.createGen(o); }, true, '创建新游戏', false, prefetch);
  };
  CM.loadGame = function (data, options) {
    if (CM.Soundscape) CM.Soundscape.reset();
    runLoad((data.meta && data.meta.map) || 'gz', (options && options.quiet) || '正在载入存档并恢复城市与交通状态…', function () { return CM.Game.restoreGen(data); }, false, '载入存档', !!(options && options.quiet));
  };
  let workerReleaseTimer;
  function releaseIdleWorkers() {
    if (CM.game || loading) return;
    const settled = [CM.CarPool, CM.OdPool, CM.SkimPool].map(function (pool) { return !pool || pool.release(); });
    if (settled.includes(false)) workerReleaseTimer = setTimeout(releaseIdleWorkers, 500);
  }
  CM.endGame = function () {
    ui._slotLoadRequest = null;
    cancelLoad();
    if (CM.CarPool) CM.CarPool.onReq = null;
    if (CM.Soundscape) CM.Soundscape.reset();
    ui.clearCelebrations();
    if (CM.game && CM.game.model) CM.game.model.retired = true;   // 返回主菜单：放弃旧进度尚未发出的交通计算
    CM.game = null;
    ui._opsYm = ui._opsDaily = ui._revenueLegend = ui._bgLegend = ui._totCity = ui.voSeen = null;
    if (CM.Voices) CM.Voices.cache = null;
    if (CM.CityLink) CM.CityLink.clear();
    if (CM.Twin && CM.Twin.dropWarm) CM.Twin.dropWarm();
    if (CM.Follow) CM.Follow.stop(true);
    if (CM.Tutorial) CM.Tutorial.detach();
    // v3.56.1：广州地理数据改为按需加载后，如果玩家在此之前返回主菜单，广州数据可能还没到。
    // 以前这里直接 useMap('gz') 会抛「地图数据尚未载入：广州」，把后面一整串清理（面板、HUD、重绘、工具状态）
    // 全部跳过——玩家看到的就是主菜单卡住不动。现在：能切就切，不能切就先放着，数据到了再切回来并重绘一次。
    const homeReady = CM.geoReady('gz');
    if (homeReady) CM.useMap('gz');   // 开始界面背景是广州
    CM.releaseGeos();
    ui.closeSearch();
    if (CM.NetMap) CM.NetMap.close();
    if (CM.Stats && CM.Stats.isOpen()) CM.Stats.close();
    ui.closePanel(true);
    ui.showHUD(false);
    ui.setTooltip(null);
    CM.agents.reset();
    showMenuBg(true);
    // 清掉游戏里的视图状态：分析图层、选中与高亮、建设工具、相机飞行与缩放锚点、地下视图、特效
    ui.layer = 'none'; R.layer = 'none'; R.heatKey = ''; R.layerFade = 0;
    ui.selection = null; ui.highlightLine = null; ui.multi = null;
    tools.tool = 'select'; tools.chain = null; tools.bends = []; tools.pointMode = ''; tools.drag = null; tools.ptr = null; tools.hover = null; tools.keys.clear(); tools.resetTouches();
    R.cv.style.cursor = '';
    R.setGame(null);
    R.fx = [];
    R.render(0, ui);
    clearTimeout(workerReleaseTimer);
    workerReleaseTimer = setTimeout(releaseIdleWorkers, 500);
    // 广州数据还没到（或刚才失败）：到主菜单后再补，补上就把全局切回广州并重绘一帧。
    // 玩家已经开了新一局或还在载入时不动，避免把地图状态切走。
    if (!homeReady) CM.loadGeo('gz').then(function () {
      if (CM.game || CM.isLoading()) return;
      try { CM.useMap('gz'); CM.releaseGeos(); R.render(0, ui); } catch (e) { console.warn(e); }
    }, function () { /* 取不到就算了：主菜单背景是预制封面，不依赖广州数据 */ });
  };

  let last = performance.now(), fpsAcc = 0, fpsN = 0, lastJumpPaint = -1e9;
  let idleN = 0, uiDt = 0, inputAt = 0;
  for (const ev of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.addEventListener(ev, function () { inputAt = performance.now(); }, { capture: true, passive: true });
  const isStill = function (g, t) {
    return g.speed === 0 && !g.jumping && !g.pending && !g.draft && !R.interacting && t - inputAt > 600 && !waiting && !R.warmUntil && !R.stats.pendingVisible
      && !(R.fx && R.fx.length) && !R.hl && !R.cam.fly && !R.overviewJob && !CM.Follow.active() && !CM.Tutorial.active();
  };
  function frame(t) {
    requestAnimationFrame(frame);
    const workStarted = performance.now();
    R.frameWorkStart = workStarted;
    const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
    last = t;
    // 新进度载入中（地图数据已切换到新城市）：暂停模拟与绘制，画面停在载入界面下的最后一帧
    if (loading) return;
    const g = CM.game;
    if (g) {
      try { g.update(dt); } catch (e) { console.error(e); }
      try { CM.agents.update(dt, g, R); } catch (e) { console.error(e); }
      try { CM.Follow.tick(dt); } catch (e) { console.error(e); }
      try { CM.Tutorial.tick(dt); } catch (e) { console.error(e); }
      try { tools.tick(dt); if (CM.Twin && CM.Twin.autoSwitch) CM.Twin.autoSwitch(ui, dt); if (CM.Guangfo && CM.Guangfo.autoSwitch) CM.Guangfo.autoSwitch(ui, dt); } catch (e) { console.error(e); }
    } else return;
    // 跳月 / 跳年期间画面被推进卡片遮住、列车车辆静止：地图降频重绘，把时间留给结算
    const overlay = !!(g && CM.NetMap && CM.NetMap.isOpen());
    const jumpHold = overlay || (g && g.jumping && t - lastJumpPaint < CFG.perf.jumpRenderMs);
    // 静止画面降频（v2.5 性能）：暂停、没有操作、没有待补的地图块和动画时每 6 帧才重绘一次，把 CPU 与 GPU 省下来
    const still = !jumpHold && g && isStill(g, t);
    idleN = still ? idleN + 1 : 0;
    const paint = !jumpHold && (!still || idleN % 6 === 0);
    if (paint) { if (g && g.jumping) lastJumpPaint = t; try { R.render(dt, ui); } catch (e) { console.error(e); } }
    // 界面与环境音是低优先级任务：镜头移动时约 20 次/秒，其余时间每帧（dt 累计，不丢时间）
    uiDt += dt;
    if (!R.interacting || uiDt >= 0.05) {
      try { CM.Soundscape.tick(uiDt); } catch (e) { console.error(e); }
      try { ui.tick(uiDt); } catch (e) { console.error(e); }
      uiDt = 0;
    }
    if (paint) R.noteFrameTime(performance.now() - workStarted);   // 暂停期间的空帧不计入画质自适应
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 1) { R.stats.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  }
  window.addEventListener('beforeunload', function () { if (!loading && CM.game && !ui.isSaved()) ui.doAutosave(); });
  window.addEventListener('resize', function () { R.resize(); });
  // 手机/平板：浏览器地址栏收展、横竖屏切换会改变可视高度，visualViewport 也要跟随
  if (window.visualViewport) window.visualViewport.addEventListener('resize', function () { R.resize(); });
  // 设备像素比变化（跨屏拖动、系统缩放、插拔外接屏）不一定触发 resize：用 resolution 媒体查询监听后重设画布
  (function watchDpr() {
    if (!window.matchMedia) return;
    var mq = null, attach = function () {
      if (mq && mq.removeEventListener) mq.removeEventListener('change', onChange);
      mq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }, onChange = function () { R.resize(); attach(); };
    attach();
  })();

  R.resize();
  R.cam.zoom = R.cam.tz = 17; R.cam.view = 1; R.cam.t = 1;
  requestAnimationFrame(frame);
  showMenuBg(true);
  CM.Save.init().then(function () { ui.showStart(); }, function () { ui.showStart(); });
  setTimeout(function () { if (CM.prewarmThumbs) CM.prewarmThumbs(document.documentElement.dataset.theme); }, 1500);
  // v3.56.1：主菜单背景改用预制封面后，广州地理数据只在「返回主菜单」时才被用到。空闲时先取来（gz 后约 0.5 MB），
  // 玩家玩几分钟再回主菜单就不用等；已经在开局载入中则不抢带宽。
  setTimeout(function () {
    if (CM.game || loading || CM.geoReady('gz')) return;
    CM.loadGeo('gz').catch(function () {});
  }, 3000);
})(window.CM);
