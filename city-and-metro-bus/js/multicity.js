'use strict';
// 多城分账（v5.2）：一张图里 3 座以上城市各自独立核算（大阪·京都·神户·奈良·和歌山）。
// 两座城市的图（广佛）继续走 guangfo.js 的老实现（CM.DualCity），本模块只做转发，行为逐位不变。
// 地图在 DATA.multiCity 里声明：{ ids, names, tab, funds, grants, debtLimit }
//   · funds：各城初始资金；grants：各城年度拨款曲线（U.interp 可读的 [[年, 值], ...]）
//   · 片区用 region.account = 城市 id 归属；未声明的一律归主城 ids[0]
// 记账口径与双城一致：建设/运营/票款/补贴/融资按归属切账，免刷新切城，跨城线路按里程分摊。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const L = CM.DualCity;                       // 两城老实现
  const M = CM.MultiCity = {};
  const n = v => (Number.isFinite(v) ? v : 0);

  const cfgOf = function () {
    const d = CM.DATA;
    const raw = d && d.multiCity;
    if (!raw || !Array.isArray(raw.ids) || raw.ids.length < 2) return null;
    return {
      ids: raw.ids.slice(),
      names: raw.names || {},
      tab: raw.tab || '多城账户',
      funds: raw.funds || {},
      grants: raw.grants || {},
      debtLimit: raw.debtLimit || null,
      currencies: raw.currencies || null,
    };
  };
  M.moneyOf = function (cid) {
    const c = cfgOf();
    if (c && c.currencies && cid && c.currencies[cid]) return c.currencies[cid];
    return (CM.CFG && CM.CFG.money) || { wan: '万元', yi: '亿元' };
  };
  M.activeMoney = function (g) {
    const cid = M.activeCity ? M.activeCity(g) : null;
    return M.moneyOf(cid);
  };
  M.cfg = cfgOf;
  M.info = function (mp) {
    const raw = mp && mp.data && mp.data.multiCity;
    if (!raw || !Array.isArray(raw.ids) || raw.ids.length < 2) return null;
    return { ids: raw.ids.slice(), names: raw.names || {}, tab: raw.tab || '多城账户' };
  };
  Object.defineProperty(M, 'ids', { enumerable: true, get: function () { const c = cfgOf(); return c ? c.ids : (L ? L.ids : []); } });
  Object.defineProperty(M, 'names', { enumerable: true, get: function () { const c = cfgOf(); return c ? c.names : (L ? L.names : {}); } });
  M.on = function () { return !!cfgOf(); };
  M.tabLabel = function () { const c = cfgOf(); return c ? c.tab : (L ? L.tabLabel() : '多城账户'); };
  M.pair = function (v0, v1) { const c = cfgOf(); if (!c) return L.pair(v0, v1); const o = {}; o[c.ids[0]] = v0 || 0; o[c.ids[1]] = v1 || 0; return o; };
  M.sum = function (o) { const c = cfgOf(); if (!c) return L.sum(o); if (!o) return 0; return c.ids.reduce(function (s, id) { return s + n(o[id]); }, 0); };
  M.debtLimitOf = function (id) {
    const c = cfgOf(); if (!c) return L.debtLimitOf(id);
    if (c.debtLimit && Number.isFinite(c.debtLimit[id])) return c.debtLimit[id];
    const tot = c.ids.reduce(function (s, k) { return s + n(c.funds[k]); }, 0);
    const share = tot > 0 ? n(c.funds[id]) / tot : 1 / c.ids.length;
    return CFG.economy.debtLimit * share;
  };
  const empty = (y, m) => ({ y: y, m: m, grant: 0, fare: 0, ops: 0, build: 0, reward: 0, commerce: 0, todCost: 0, debt: 0, divIn: 0, equityOut: 0, railOut: 0, pppOut: 0 });
  const KEYS = ['grant', 'fare', 'ops', 'reward', 'commerce', 'todCost', 'divIn', 'equityOut', 'railOut', 'pppOut'];
  const BUILD_KEYS = ['construction', 'demolition', 'relocation', 'upgrade'];
  const DEBT_KEYS = ['interest', 'principal', 'penalty'];

  // ---------------- 建账 ----------------
  M.seed = function (e, saved, source) {
    const c = cfgOf(); if (!c) return;
    const ids = c.ids, y = e.cur.y, m = e.cur.m, cur = saved && saved.cur;
    const sumCfg = ids.reduce(function (s, id) { return s + n(c.funds[id]); }, 0) || (CFG.economy.startFunds || 1);
    const shareOf = function (id) { return n(c.funds[id]) / sumCfg; };
    const free = e.isFree && e.isFree();
    // 已有存档：按城市取回现金；首次进入：按配置资金占比切分
    const cash = {}, capital = {};
    let known = 0, knownCount = 0;
    for (const id of ids) {
      const sv = saved && saved.cash ? saved.cash[id] : null;
      if (Number.isFinite(sv) && !free) { cash[id] = sv; known += sv; knownCount++; }
      else cash[id] = null;
    }
    const srcId = (source && ids.indexOf(source) >= 0) ? source : ids[0];
    if (knownCount === ids.length) {
      // 全城都有存档：以总额为准，差额记到源城（存档可能来自只带一城现金的旧档）
      const diff = e.funds - known;
      if (!free && Math.abs(diff) > 0.5) { cash[srcId] = (cash[srcId] || 0) + diff; }
    } else if (knownCount > 0) {
      if (!free) cash[srcId] = e.funds - known;
      for (const id of ids) if (cash[id] == null) cash[id] = free ? 0 : e.funds * shareOf(id);
    } else {
      for (const id of ids) cash[id] = free ? 0 : e.funds * shareOf(id);
    }
    for (const id of ids) {
      const sv = saved && saved.capital ? saved.capital[id] : null;
      capital[id] = filledCap(sv, e.capex, shareOf(id));
    }
    const branch = (list) => {
      const out = {};
      for (const id of ids) out[id] = ids.reduce(function (s, k) { return s + n(list && list[k]); }, 0) > 0
        ? n(list && list[id]) : n(list && list[ids[0]]) * shareOf(id);
      return out;
    };
    const period = function (id) {
      const row = empty(y, m);
      if (cur && cur[id] && cur[id].y === y && cur[id].m === m) {
        for (const key in row) if (key !== 'y' && key !== 'm') row[key] = n(cur[id][key]);
        return row;
      }
      const sh = shareOf(id);
      for (const key of KEYS) row[key] = n(e.cur[key]) * sh;
      row.build = BUILD_KEYS.reduce(function (s, k) { return s + n(e.cur[k]); }, 0) * sh;
      row.debt = DEBT_KEYS.reduce(function (s, k) { return s + n(e.cur[k]); }, 0) * sh;
      return row;
    };
    const rows = {};
    for (const id of ids) rows[id] = period(id);
    e.cityAccounts = {
      cash: cash,
      capital: capital,
      negative: branch(saved && saved.negative),
      penalties: saved && saved.penalties ? branch(saved.penalties) : (function () {
        const o = {}; for (const id of ids) o[id] = 0; return o;
      })(),
      active: saved && ids.indexOf(saved.active) >= 0 ? saved.active : ids[0],
      cur: rows,
      ledger: Array.isArray(saved && saved.ledger) ? saved.ledger.slice(-600) : [],
    };
    // 首次进入时把各城现金合到总账上，避免与 e.funds 不一致
    if (!free) {
      const tot = ids.reduce(function (s, id) { return s + n(cash[id]); }, 0);
      if (Math.abs(tot - e.funds) > 0.5) {
        e.funds = tot;
        if (!e.cur.closed) e.cur.start = tot;
      }
    }
  };
  const filledCap = function (sv, capex, share) {
    if (Number.isFinite(sv)) return U.clamp(sv, 0, capex);
    return Math.max(0, n(capex) * share);
  };

  // 部分路径直接改总余额：下次分城记账前把差额对齐到当前选定城市
  M.align = function (e) {
    const A = e.cityAccounts, c = cfgOf(); if (!A || !c) return;
    const id = c.ids.indexOf(A.active) >= 0 ? A.active : c.ids[0];
    let other = 0, otherCap = 0;
    for (const k of c.ids) if (k !== id) { other += n(A.cash[k]); otherCap += n(A.capital[k]); }
    A.cash[id] = e.funds - other;
    A.capital[id] = Math.max(0, e.capex - otherCap);
  };
  M.openMonth = function (e, y, m) {
    const A = e.cityAccounts, c = cfgOf(); if (!A || !c) return;
    const rows = {};
    for (const id of c.ids) rows[id] = empty(y, m);
    A.cur = rows;
  };
  M.closeMonth = function (e) {
    const A = e.cityAccounts, c = cfgOf(); if (!A || !c) return;
    M.align(e);
    const row = {};
    for (const id of c.ids) row[id] = Object.assign({}, A.cur[id], { end: A.cash[id], capex: A.capital[id] });
    A.ledger.push(row);
    if (A.ledger.length > 600) A.ledger.shift();
  };

  // ---------------- 归属 ----------------
  // 合法辖区：显式 account 或未声明 account 的可建设片区归主城；邻市可穿过区/图外缘等 empty/passOnly 片区待就近归属
  const regionCityIdx = function (rg, ids) {
    if (!rg) return -1;
    const a = rg.account;
    if (a && ids.indexOf(a) >= 0) return ids.indexOf(a);
    if (!rg.passOnly && !rg.foreign && !rg.empty && !rg.mapBackground && !rg.scenic) return 0;
    return -1;
  };
  // 片区没有 account（邻市可穿过区、图外缘或界线碎片）时，按离哪个城市辖区最近归到最近城市，
  // 而不是一律落到主城 ids[0]：否则同一城市内的线路跨过界线碎片时会被分账到另一座城市。
  const ownerCache = new WeakMap();
  const ownerGrid = function (city, c) {
    if (!city || !city.W || !city.H || !city.region || !city.regions) return null;
    const W = city.W, N = city.region.length;
    const sig = c.ids.join(',') + '|' + W + 'x' + city.H + '|' + city.regions.length;
    let rec = ownerCache.get(city);
    if (rec && rec.sig === sig) return rec;
    const map = new Int8Array(N); map.fill(-1);
    const accIdx = new Int16Array(city.regions.length); accIdx.fill(-1);
    const ids = c.ids;
    for (let i = 0; i < city.regions.length; i++) {
      const rg = city.regions[i];
      const k = regionCityIdx(rg, ids);
      if (k >= 0) accIdx[i] = k;
    }
    const q = new Int32Array(N); let head = 0, tail = 0;
    for (let i = 0; i < N; i++) {
      const k = accIdx[city.region[i]];
      if (k >= 0) { map[i] = k; q[tail++] = i; }
    }
    while (head < tail) {
      const cur = q[head++], k = map[cur], x = cur % W;
      if (x > 0) { const v = cur - 1; if (map[v] < 0) { map[v] = k; q[tail++] = v; } }
      if (x + 1 < W) { const v = cur + 1; if (map[v] < 0) { map[v] = k; q[tail++] = v; } }
      if (cur >= W) { const v = cur - W; if (map[v] < 0) { map[v] = k; q[tail++] = v; } }
      if (cur + W < N) { const v = cur + W; if (map[v] < 0) { map[v] = k; q[tail++] = v; } }
    }
    rec = { sig: sig, map: map };
    ownerCache.set(city, rec);
    return rec;
  };
  M.cityAt = function (city, x, y) {
    const c = cfgOf(); if (!c) return L.cityAt(city, x, y);
    const rg = city && Number.isFinite(x) && Number.isFinite(y) && city.regionAt ? city.regionAt(x, y) : null;
    const direct = regionCityIdx(rg, c.ids);
    if (direct >= 0) return c.ids[direct];
    if (city && city.cellAt && Number.isFinite(x) && Number.isFinite(y)) {
      const cc = city.cellAt(x, y);
      if (cc >= 0) {
        const rec = ownerGrid(city, c);
        if (rec) { const k = rec.map[cc]; if (k >= 0) return c.ids[k]; }
      }
    }
    return c.ids[0];
  };
  // 按城市聚合常住人口与就业岗位（按 city.version 缓存，保证各城之和严格等于全图合计）
  const popCache = new WeakMap();
  M.popByCity = function (g) {
    const c = cfgOf(); if (!c) return L && L.popByCity ? L.popByCity(g) : { by: {}, jobs: {}, total: 0, totalJobs: 0 };
    const city = g && g.city, ids = c.ids;
    if (!city || !city.pop) {
      const z = {}; for (const id of ids) z[id] = 0;
      return { by: z, jobs: Object.assign({}, z), total: 0, totalJobs: 0 };
    }
    const sig = ids.join(',') + '|' + city.W + 'x' + city.H + '|' + (city.regions ? city.regions.length : 0);
    let rec = popCache.get(city);
    if (rec && rec.ver === city.version && rec.sig === sig) return rec;
    const og = ownerGrid(city, c);
    const by = {}, jobs = {};
    for (const id of ids) { by[id] = 0; jobs[id] = 0; }
    let total = 0, totalJobs = 0;
    for (let i = 0; i < city.N; i++) {
      const idx = og && og.map[i] >= 0 ? og.map[i] : 0;
      const id = ids[idx] || ids[0];
      const p = city.pop[i] || 0, j = city.jobs ? (city.jobs[i] || 0) : 0;
      by[id] += p; jobs[id] += j; total += p; totalJobs += j;
    }
    rec = { ver: city.version, sig, by, jobs, total, totalJobs };
    popCache.set(city, rec);
    return rec;
  };
  M.cityPop = function (g, id) {
    const c = cfgOf(); if (!c) return L && L.cityPop ? L.cityPop(g, id) : 0;
    const pb = M.popByCity(g);
    const cid = id || M.activeCity(g) || c.ids[0];
    return pb.by[cid] || 0;
  };
  M.cities = function () {
    const c = cfgOf(); if (!c) return L.cities();
    return c.ids.map(function (id) { return { id: id, name: c.names[id] || id }; });
  };
  M.activeCity = function (g) {
    const c = cfgOf(); if (!c) return L.activeCity(g);
    const A = g && g.econ && g.econ.cityAccounts;
    if (!A) return null;
    return c.ids.indexOf(A.active) >= 0 ? A.active : c.ids[0];
  };
  M.centerOf = function (g, id) {
    const c = cfgOf(); if (!c) return L.centerOf(g, id);
    const city = g && g.city; if (!city || !city.regions) return null;
    const W = city.W, HH = city.H, LF = city.landFrac;
    let sx = 0, sy = 0, cnt = 0, lsx = 0, lsy = 0, lcnt = 0;
    for (let k = 0; k < W * HH; k++) {
      const rk = city.region[k]; if (rk < 0) continue;
      const rg = city.regions[rk]; if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.scenic) continue;
      if ((rg.account || c.ids[0]) !== id) continue;
      const px = (k % W) + 0.5, py = ((k / W) | 0) + 0.5;
      sx += px; sy += py; cnt++;
      if (!LF || LF[k] >= 0.5) { lsx += px; lsy += py; lcnt++; }
    }
    if (!cnt) return null;
    const useLand = lcnt > 0;
    const cx = useLand ? lsx / lcnt : sx / cnt, cy = useLand ? lsy / lcnt : sy / cnt;
    const ci = Math.floor(cx), cj = Math.floor(cy);
    if (ci >= 0 && cj >= 0 && ci < W && cj < HH) {
      const cc = cj * W + ci, rg = city.regions[city.region[cc]];
      const isOk = rg && !rg.foreign && !rg.mapBackground && !rg.empty && !rg.scenic && (rg.account || c.ids[0]) === id && (!useLand || !LF || LF[cc] >= 0.5);
      if (isOk) return { x: cx, y: cy, n: useLand ? lcnt : cnt };
    }
    // 跨海/群岛城市（如澳门半岛与氹仔）质心可能落在水域，吸附到最近的有效陆地格中心
    let bestD = Infinity, bx = cx, by = cy;
    for (let k = 0; k < W * HH; k++) {
      const rk = city.region[k]; if (rk < 0) continue;
      const rg = city.regions[rk]; if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.scenic) continue;
      if ((rg.account || c.ids[0]) !== id) continue;
      if (useLand && LF && LF[k] < 0.5) continue;
      const px = (k % W) + 0.5, py = ((k / W) | 0) + 0.5;
      const d2 = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      if (d2 < bestD) { bestD = d2; bx = px; by = py; }
    }
    return { x: bx, y: by, n: useLand ? lcnt : cnt };
  };
  M.setActive = function (g, ui, id, opt) {
    const c = cfgOf(); if (!c) return L.setActive(g, ui, id, opt);
    const A = g && g.econ && g.econ.cityAccounts, o = opt || {};
    if (!A || c.ids.indexOf(id) < 0) return false;
    if (A.active === id) return false;
    A.active = id;
    if (g.touch) g.touch();
    if (o.fly) {
      const cen = M.centerOf(g, id);
      if (cen && CM.R && CM.R.flyTo) {
        const z = CM.R.cam && CM.R.cam.zoom ? Math.max(13, CM.R.cam.zoom) : 14;
        CM.R.flyTo(cen.x, cen.y, z);
      }
    }
    if (ui) {
      if (ui.markUnsaved) ui.markUnsaved();
      if (ui.refreshCityChip) ui.refreshCityChip(g);
      if (ui.refreshHud) ui.refreshHud(g);
      if (!o.silent && ui.toast) ui.toast('切换' + (c.names[id] || id) + '财政', o.auto ? 'info' : 'good');
      if (ui.page === 'finance' || !o.silent) {
        if (ui.rerenderPage) ui.rerenderPage();
        else if (ui.renderPage) ui.renderPage(false);
      }
    }
    return true;
  };
  M.switchTo = function (g, ui, id, opt) { return M.setActive(g, ui, id, Object.assign({ fly: true, silent: false }, opt)); };
  const watch = { city: null, t: 0 };
  M.autoSwitch = function (ui, dt) {
    const c = cfgOf();
    if (!c) return L.autoSwitch(ui, dt);
    const g = ui && ui.g && ui.g(), R = ui && ui.R, cam = R && R.cam, tl = ui && ui.tools;
    if (!g || !g.econ || !g.econ.cityAccounts || !cam || g.jumping || g.tutorial) { watch.t = 0; return; }
    if ((ui.screen && !ui.screen.classList.contains('hidden')) || ui.page === 'companies' || ui.page === 'finance' || cam.fly || (CM.Follow && CM.Follow.active()) || (tl && (tl.drag || tl.pinch))) { watch.t = 0; return; }
    const rg = g.city && g.city.regionAt(cam.cx, cam.cy);
    if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.passOnly || rg.scenic) { watch.t = 0; return; }
    const target = rg.account && c.ids.indexOf(rg.account) >= 0 ? rg.account : c.ids[0];
    if (target === M.activeCity(g)) { watch.city = target; watch.t = 0; return; }
    if (watch.city !== target) { watch.city = target; watch.t = 0; }
    watch.t += (dt || 0);
    if (watch.t >= 0.22) { watch.t = 0; M.setActive(g, ui, target, { fly: false, silent: false, auto: true }); }
  };
  // 三城以上默认不画市界虚线（用「城市大势」页的色块表达归属）；若 DATA.cityBoundary 显式给出账户对，则按双城市界样式绘制
  M.boundary = function () { return []; };
  M.draw = function (R, ctx, alpha) {
    const pairs = CM.DATA && CM.DATA.cityBoundary;
    if (!pairs || !pairs.length || !L || !L.drawBoundaryPairs) return;
    L.drawBoundaryPairs(R, ctx, alpha, pairs);
  };
  M.next = function (g) {
    const c = cfgOf(); if (!c) return L.next(g);
    const cur = M.activeCity(g), i = c.ids.indexOf(cur);
    return c.ids[(i + 1) % c.ids.length];
  };
  M.taskCity = function (g, t) {
    const c = cfgOf(); if (!c) return L.taskCity(g, t);
    const ids = c.ids;
    if (t && ids.indexOf(t.account) >= 0) return t.account;
    const a = t && (t.spot || (t.anchors && t.anchors[0]) || (t.parts && t.parts.find(p => p.anchors && p.anchors.length) || {}).anchors && t.parts.find(p => p.anchors && p.anchors.length).anchors[0]);
    if (a && Number.isFinite(a.x) && Number.isFinite(a.y)) return M.cityAt(g.city, a.x, a.y);
    if (t && Number.isInteger(t.zone) && g.model && g.model.zCx) return M.cityAt(g.city, g.model.zCx[t.zone], g.model.zCy[t.zone]);
    if (t && t.fac && CM.Fac) { const f = CM.Fac.list(g.city).find(f => f.id === t.fac); if (f) return M.cityAt(g.city, f.x, f.y); }
    return ids[0];
  };

  // ---------------- 拨款 / 补贴 ----------------
  M.grantWeights = function (y) {
    const c = cfgOf(); if (!c) return L.grantWeights(y);
    const o = {};
    for (const id of c.ids) o[id] = U.interp(c.grants[id] || [[1900, 0]], y);
    return o;
  };
  M.grants = function (e, y, m, total) {
    const c = cfgOf(); if (!c) return L.grants(e, y, m, total);
    const w = M.grantWeights(y), sum = c.ids.reduce(function (s, id) { return s + n(w[id]); }, 0) || 1, ym = U.ymIndex(y, m);
    const fl = CFG.economy.grantModFloor || 0.6;
    const out = {};
    for (const id of c.ids) {
      const f = e.mods.filter(o => o.kind === 'grant' && o.account === id && o.until >= ym).reduce((v, o) => v * o.factor, 1);
      out[id] = total * n(w[id]) / sum * Math.max(fl, f);
    }
    return out;
  };
  M.subsidy = function (e) {
    const c = cfgOf(); if (!c) return L.subsidy(e);
    const prev = e.cityAccounts && e.cityAccounts.ledger.length ? e.cityAccounts.ledger[e.cityAccounts.ledger.length - 1] : null;
    if (!prev) return null;
    const f = CM.Economy.opsSubRate() * e.fiscalFactor(), out = {};
    for (const id of c.ids) out[id] = Math.max(0, n(prev[id] && prev[id].ops) - n(prev[id] && prev[id].fare)) * f;
    return out;
  };
  M.repayArrears = function (e, when) {
    const c = cfgOf(); if (!c) return L.repayArrears(e, when);
    const A = e.cityAccounts, P = e.odParts(), names = c.names || {};
    M.align(e);
    for (const id of c.ids) {
      const pay = (k, due) => {
        const v = Math.min(Math.max(0, n(A.cash[id])), Math.max(0, n(due)));
        if (v > 0) {
          M.booking(e, 'debt', v, false, id); e.funds -= v; P[k] -= v; e.overdue -= v;
          e.cur[k] += v; e.log('repay', -v, 'gen', (names[id] || id) + '偿还逾期', when);
        }
        return v;
      };
      A.penalties[id] -= pay('penalty', A.penalties[id]);
      for (const key of ['interest', 'principal']) for (const b of e.bonds) {
        if ((b.account || c.ids[0]) !== id) continue;
        const field = key + 'Arrears', v = pay(key, n(b[field]));
        if (!v) continue;
        b[field] -= v;
        if (key === 'interest') b.interestPaid = n(b.interestPaid) + v;
        if (e.bondSettled(b)) b.repaid = [when.y, when.m];
      }
    }
  };
  M.overdue = function (e, id) {
    const c = cfgOf(); if (!c) return L.overdue(e, id);
    return n(e.cityAccounts.penalties[id]) + e.bonds.reduce(function (s, b) {
      return s + ((b.account || c.ids[0]) === id ? n(b.interestArrears) + n(b.principalArrears) : 0);
    }, 0);
  };

  // 记账：weights 可以是城市 id（全部记给它），也可以是 { id: 权重 } 向量（按权重分摊）
  M.booking = function (e, key, amount, income, weights) {
    const c = cfgOf(); if (!c) return L.booking(e, key, amount, income, weights);
    const A = e.cityAccounts; if (!A || !(amount > 0)) return;
    const ids = c.ids;
    let parts = null;
    if (typeof weights === 'string' && ids.indexOf(weights) >= 0) {
      parts = {}; for (const id of ids) parts[id] = 0; parts[weights] = amount;
    } else if (weights && typeof weights === 'object') {
      const tot = ids.reduce(function (s, id) { return s + n(weights[id]); }, 0);
      parts = {};
      if (tot > 0) { for (const id of ids) parts[id] = amount * n(weights[id]) / tot; }
      else { for (const id of ids) parts[id] = id === A.active ? amount : 0; }
    } else {
      parts = {}; for (const id of ids) parts[id] = id === A.active ? amount : 0;
    }
    for (const id of ids) {
      const part = parts[id] || 0;
      if (!part) continue;
      if (A.cur[id] && (Object.hasOwn(A.cur[id], key) || ['divIn', 'equityOut', 'railOut', 'pppOut'].indexOf(key) >= 0)) A.cur[id][key] = n(A.cur[id][key]) + part;
      if (!e.isFree()) A.cash[id] += income ? part : -part;
    }
  };
  // 按某家公司名下线路在各城辖区内的区段长度计算分账权重；暂无线路时回退拨款权重（按 net/ver/compiled 缓存）
  const coWeightsCache = new WeakMap();
  M.companyWeights = function (g, orgId) {
    const c = cfgOf(); if (!c) return L.companyWeights(g, orgId);
    const Mx = CM.Metro, R = CM.Companies, idsKey = c.ids.join(',');
    if (g && g.net && g.net.lines) {
      const ver = g.netVersion || 0;
      let rec = coWeightsCache.get(g.net);
      if (!rec || rec.ver !== ver || rec.comp !== g.compiled || rec.ids !== idsKey) {
        const byOrg = new Map();
        const cSegs = g.compiled && g.compiled.segs;
        const addPts = function (co, pts) {
          let e = byOrg.get(co);
          if (!e) { const w0 = {}; for (const id of c.ids) w0[id] = 0; e = { w: w0, tot: 0 }; byOrg.set(co, e); }
          const sw = weightsAt(g.city, pts);
          for (const id of c.ids) { const v = n(sw[id]); e.w[id] += v; e.tot += v; }
        };
        for (const sgId in g.net.segments) {
          const s = g.net.segments[sgId]; if (!s) continue;
          const ln = g.net.lines[s.line]; if (!ln || ln.rail) continue;
          const ow = ln.owner != null ? ln.owner : (R ? R.lineCo(ln) : 0);
          const lco = R ? R.lineCo(ln) : ow;
          const cs = cSegs && cSegs.get(sgId);
          const pts = cs && cs.g && cs.g.pts ? cs.g.pts : (Mx && Mx.segGeom ? (Mx.segGeom(g.net, s, g.city) || {}).pts : null);
          if (!pts) continue;
          addPts(ow, pts);
          if (lco !== ow) addPts(lco, pts);
        }
        rec = { ver: ver, comp: g.compiled, ids: idsKey, byOrg: byOrg };
        coWeightsCache.set(g.net, rec);
      }
      const hit = rec.byOrg.get(orgId);
      if (hit && hit.tot > 0) return Object.assign({}, hit.w);
    }
    return M.grantWeights(g && g.clock ? g.clock.y : CFG.START.y);
  };
  // 跨城财政调剂（保留转出方至少 20% 流动性，总资金不变）
  M.transfer = function (g, fromId, toId, amount) {
    const c = cfgOf(); if (!c) return L.transfer(g, fromId, toId, amount);
    const E = g && g.econ, A = E && E.cityAccounts;
    if (!A || E.isFree()) return { ok: false, why: '仅经营挑战多城模式支持跨城调剂' };
    if (c.ids.indexOf(fromId) < 0 || c.ids.indexOf(toId) < 0 || fromId === toId) return { ok: false, why: '请选择两座不同的城市' };
    M.align(E);
    const maxAmt = Math.floor(Math.max(0, n(A.cash[fromId])) * 0.8);
    amount = Math.round(Number(amount) || 0);
    if (!(amount > 0)) return { ok: false, why: '调剂金额必须大于 0' };
    if (amount > maxAmt) return { ok: false, why: (c.names[fromId] || fromId) + ' 最多可调剂 ' + U.fmtMoney(maxAmt) + '（须保留 20% 流动性）' };
    A.cash[fromId] -= amount;
    A.cash[toId] += amount;
    E.log('transfer', 0, 'gen', '跨城财政调剂：' + (c.names[fromId] || fromId) + ' → ' + (c.names[toId] || toId) + ' ' + U.fmtMoney(amount), { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    return { ok: true, amount: amount, fromId: fromId, toId: toId };
  };

  // ---------------- 建设费分摊 ----------------
  const weightsAt = function (city, pts, i0, i1) {
    const c = cfgOf(), w = {};
    for (const id of c.ids) w[id] = 0;
    const s = i0 || 0, e = i1 != null ? i1 : pts.length - 1;
    for (let k = s + 1; k <= e; k++) {
      const p0 = pts[k - 1], p1 = pts[k];
      w[M.cityAt(city, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2)] += U.dist(p0[0], p0[1], p1[0], p1[1]);
    }
    return w;
  };
  const shareVec = function (w) {
    const c = cfgOf(), tot = c.ids.reduce(function (s, id) { return s + n(w[id]); }, 0), o = {};
    for (const id of c.ids) o[id] = tot > 0 ? n(w[id]) / tot : 1 / c.ids.length;
    return o;
  };
  M.building = function (g, ev, net) {
    const c = cfgOf(); if (!c) return L.building(g, ev, net);
    if (!g.econ.cityAccounts) return null;
    const ids = c.ids, out = {}, seen = new Map(), Mx = CM.Metro;
    for (const id of ids) out[id] = {};
    const zeroVec = function () { const o = {}; for (const id of ids) o[id] = 0; return o; };
    const railW = function (id) {
      if (seen.has(id)) return seen.get(id);
      const s = net.segments[id], w = s ? weightsAt(g.city, Mx.segGeom(net, s, g.city).pts) : null;
      seen.set(id, w); return w;
    };
    // 恢复按整条线路分账：线路在各城辖区内的长度占比决定该线路全部工程项（轨道、车站、改造）由各城承担的比例。
    // 同一城市内的线路全部落在该城辖区，只会记到该城账户；跨市线路按各城辖区内线路长度比例分摊。
    const lineCache = new Map();
    const lineW = function (lid) {
      if (lineCache.has(lid)) return lineCache.get(lid);
      const w = zeroVec(); let tot = 0;
      for (const s of Mx.lineSegs(net, lid)) {
        const sw = railW(s.id); if (!sw) continue;
        for (const id of ids) { const v = n(sw[id]); w[id] += v; tot += v; }
      }
      const res = tot > 0 ? w : null;
      lineCache.set(lid, res);
      return res;
    };
    const lineShare = function (lid) {
      const w = lineW(lid);
      return w ? shareVec(w) : null;
    };
    const mixShares = function (lids) {
      const w = zeroVec(); let tot = 0;
      for (const lid of lids) {
        const lw = lineW(lid); if (!lw) continue;
        let sum = 0; for (const id of ids) sum += lw[id];
        if (!(sum > 0)) continue;
        for (const id of ids) w[id] += lw[id];
        tot += sum;
      }
      return tot > 0 ? shareVec(w) : null;
    };
    const lineOfItem = function (item) {
      if (!item) return null;
      if (item.line && net.lines[item.line]) return item.line;
      const ref = item.ref;
      if (typeof ref !== 'string') return null;
      if (net.segments[ref]) return net.segments[ref].line || null;
      if (net.lines[ref]) return ref;
      const bar = ref.indexOf('|');
      if (bar > 0) { const lid = ref.slice(bar + 1); if (net.lines[lid]) return lid; }
      if (net.stations[ref]) {
        const ls = Mx.stationLines ? Mx.stationLines(net, ref) : [];
        if (ls.length === 1) return ls[0];
        if (ls.length > 1) return ls;
      }
      return null;
    };
    for (const item of ev.items) {
      const endpoints = (net.links && typeof item.ref === 'string' && item.ref.startsWith('k:')) ? net.links[item.ref.slice(2)] : null;
      const st = net.stations[item.ref];
      let shares = null;
      const lo = lineOfItem(item);
      if (Array.isArray(lo)) shares = mixShares(lo);
      else if (lo) shares = lineShare(lo);
      if (!shares && endpoints && item.ref.startsWith('k:')) {
        const a = M.cityAt(g.city, net.stations[endpoints.a].x, net.stations[endpoints.a].y);
        const b = M.cityAt(g.city, net.stations[endpoints.b].x, net.stations[endpoints.b].y);
        shares = zeroVec(); shares[a] += 0.5; shares[b] += 0.5;
      }
      if (!shares && st) {
        shares = zeroVec();
        shares[M.cityAt(g.city, st.x, st.y)] = 1;
      }
      if (item.trackShares && item.trackShares.length) {
        const acc = zeroVec(); let wsum = 0;
        for (const pair of item.trackShares) {
          const sid = pair[0], d = pair[1], w = railW(sid);
          if (!w || !(d > 0)) continue;
          const sv = shareVec(w);
          for (const id of ids) acc[id] += sv[id] * d;
          wsum += d;
        }
        if (wsum > 0) { shares = zeroVec(); for (const id of ids) shares[id] = acc[id] / wsum; }
      }
      if (!shares) { shares = zeroVec(); const act = M.activeCity(g) || ids[0]; for (const id of ids) shares[id] = id === act ? 1 : 0; }
      for (const id of ids) {
        const part = item.amount * shares[id];
        if (!part) continue;
        out[id][item.kind] = n(out[id][item.kind]) + part;
      }
    }
    return out;
  };
  M.draftSplit = function (g, ev, net) {
    const c = cfgOf(); if (!c) return L.draftSplit(g, ev, net);
    const A = g && g.econ && g.econ.cityAccounts;
    if (!A || !ev) return null;
    M.align(g.econ);
    const targetNet = net || (g.draft && g.draft.net) || g.net;
    const acc = M.building(g, ev, targetNet);
    if (!acc) return null;
    const free = g.econ.isFree && g.econ.isFree(), names = c.names || {};
    return c.ids.map(function (id) {
      const byKind = acc[id] || {};
      let cost = 0;
      for (const k in byKind) cost += n(byKind[k]);
      const cash = n(A.cash[id]), capital = n(A.capital[id]);
      const avail = Math.max(0, cash) + capital;
      return { id: id, name: names[id] || id, cost: cost, cash: cash, capital: capital, avail: avail, ok: free || cost <= 0.01 || cost <= avail + 0.01, byKind: byKind };
    });
  };
  M.draftSplitText = function (g, ev, net) {
    const c = cfgOf(); if (!c) return L.draftSplitText(g, ev, net);
    const rows = M.draftSplit(g, ev, net);
    if (!rows || !rows.length) return '';
    const live = rows.filter(function (r) { return r.cost > 0.5; });
    if (!live.length) return '';
    return live.map(function (r) { return r.name + ' ' + U.fmtMoney(r.cost, undefined, M.moneyOf(r.id)); }).join(' · ');
  };
  M.draftChip = function (g, ev, net) {
    const c = cfgOf(); if (!c) return L.draftChip(g, ev, net);
    const rows = M.draftSplit(g, ev, net);
    if (!rows || !rows.length) return null;
    const tot = rows.reduce(function (s, r) { return s + r.cost; }, 0);
    if (tot <= 0.5) return null;
    const h = U.h;
    const live = rows.filter(function (r) { return r.cost > 0.5; });
    const tip = live.map(function (r) {
      const mo = M.moneyOf(r.id);
      return r.name + '：花费 ' + U.fmtMoney(r.cost, undefined, mo) + '（可用 ' + U.fmtMoney(r.avail, undefined, mo) + (r.ok ? '' : '，资金不足') + '）';
    }).join('；');
    const children = ['（'];
    live.forEach(function (r, idx) {
      if (idx > 0) children.push(' · ');
      children.push(h('span', { class: r.ok ? '' : 'bad' }, r.name + ' ' + U.fmtMoney(r.cost)));
    });
    children.push('）');
    return h('span', { class: 'muted small', style: { marginLeft: '6px', display: 'inline-flex', gap: '2px', alignItems: 'center' }, 'data-tip': tip }, children);
  };
  M.draftSection = function (g, ev, net) {
    const c = cfgOf(); if (!c) return L.draftSection(g, ev, net);
    if (!ev || !ev.changed) return null;
    const rows = M.draftSplit(g, ev, net);
    if (!rows || !rows.length) return null;
    const h = U.h, free = g.econ.isFree && g.econ.isFree();
    const live = rows.filter(function (r) { return r.cost > 0.5; });
    if (!live.length) return null;
    const anyShort = live.some(function (r) { return !r.ok; });
    const box = h('div', { class: 'callout ' + (anyShort ? 'bad' : 'info'), style: { marginBottom: '10px' } });
    box.appendChild(h('div', { class: 'row between', style: { fontWeight: 600, marginBottom: '4px' } },
      h('span', null, '建设费用分摊'),
      h('span', { class: 'num' }, '合计 ' + U.fmtMoney(ev.total))));
    for (const r of live) {
      const rightTxt = '花费 ' + U.fmtMoney(r.cost) + (free ? '' : (' · 可用 ' + U.fmtMoney(r.avail) + (r.ok ? '' : '（差 ' + U.fmtMoney(r.cost - r.avail) + '）')));
      box.appendChild(h('div', { class: 'chg small' }, h('b', null, r.name), h('span', { class: 'num ' + (r.ok ? '' : 'bad') }, rightTxt)));
    }
    return box;
  };

  // ---------------- 票款/运营费按归属切账 ----------------
  const trafficCache = new WeakMap();
  const routeWeightCache = new WeakMap();
  M.trafficWeights = function (g, dt) {
    const c = cfgOf(); if (!c) return L.trafficWeights(g, dt);
    const model = g.model, net = model.net, C = g.compiled, per = model.resultsFor(dt) && model.resultsFor(dt).per;
    if (!net || !C || !per) return null;
    const first = per[0], hit = trafficCache.get(first);
    if (hit && hit.net === net) return hit;
    const ids = c.ids, fare = {}, ops = {};
    for (const id of ids) { fare[id] = 0; ops[id] = 0; }
    let byRoute = routeWeightCache.get(C);
    if (!byRoute) {
      byRoute = C.routes.map(function (r) {
        return r.legLenM.map(function (_, k) {
          return shareVec(weightsAt(g.city, r.pts, r.stopPt[k], r.stopPt[k + 1]));
        });
      });
      routeWeightCache.set(C, byRoute);
    }
    const fleet = model.fleetOf ? model.fleetOf(net) : null;
    for (let p = 0; p < per.length; p++) {
      const P = per[p], h = model.pHours[p], passengerHours = h * (p === 3 ? 0.9 : 1), serviceHours = p === 3 ? 5 : h;
      for (let e = 0; e < net.nE; e++) {
        if (net.eType[e] !== 2) continue;
        const r = net.eRoute[e], sv = byRoute[r] && byRoute[r][net.eLeg[e]] || null;
        const km = net.eKm[e], riders = n(P.load && P.load[e]), rate = CM.Model.dirFreq(P, net, r, net.eDir[e]);
        const pkm = km * passengerHours * riders;
        const train = fleet && fleet[r], stock = (train && train.cars) || C.routes[r].cars;
        const cost = km * serviceHours * rate * stock * (train && train.opsF ? train.opsF : 1) * CFG.ops.carKmCost;
        for (const id of ids) {
          const f = sv ? sv[id] : 1 / ids.length;
          fare[id] += pkm * f;
          ops[id] += cost * f;
        }
      }
    }
    const lnet = C.net;
    for (const s of C.stations) {
      const base = CM.Metro && CM.Metro.stationOpsBase ? CM.Metro.stationOpsBase(lnet, s) : (CFG.ops.stationDaily[s.size] || 0);
      ops[M.cityAt(g.city, s.x, s.y)] += base;
    }
    if (lnet && lnet.links && CM.Metro && CM.Metro.linkOps) {
      for (const id in lnet.links) {
        const LK = lnet.links[id]; if (!LK) continue;
        const half = CM.Metro.linkOps(lnet, LK) / 2;
        ops[M.cityAt(g.city, lnet.stations[LK.a].x, lnet.stations[LK.a].y)] += half;
        ops[M.cityAt(g.city, lnet.stations[LK.b].x, lnet.stations[LK.b].y)] += half;
      }
    }
    const row = { net: net, fare: fare, ops: ops };
    if (first) trafficCache.set(first, row);
    return row;
  };

  // 三城以上：所有调用点统一走本模块；两城图（广佛）自动转发给老实现
  const API = ['info', 'on', 'tabLabel', 'pair', 'sum', 'debtLimitOf', 'moneyOf', 'activeMoney', 'seed', 'align', 'openMonth', 'closeMonth',
    'cityAt', 'cities', 'activeCity', 'centerOf', 'setActive', 'switchTo', 'autoSwitch', 'boundary', 'draw', 'next', 'popByCity', 'cityPop',
    'taskCity', 'grantWeights', 'grants', 'subsidy', 'repayArrears', 'overdue', 'booking', 'companyWeights', 'transfer', 'building', 'draftSplit',
    'draftSplitText', 'draftChip', 'draftSection', 'trafficWeights'];
  const OUT = {};
  for (const k of API) {
    OUT[k] = function () {
      if (cfgOf()) return M[k].apply(M, arguments);
      return L && L[k] ? L[k].apply(L, arguments) : undefined;
    };
  }
  // info(mp) 的入参是地图对象，应按该地图自己的 DATA 决定走多城还是双城（看图鉴时当前 CM.DATA 可能还是别的地图）
  OUT.info = function (mp) {
    if (mp && mp.data && mp.data.multiCity) return M.info(mp);
    return L && L.info ? L.info(mp) : null;
  };
  Object.defineProperty(OUT, 'ids', { enumerable: true, get: function () { return cfgOf() ? cfgOf().ids : (L ? L.ids : []); } });
  Object.defineProperty(OUT, 'names', { enumerable: true, get: function () { return cfgOf() ? cfgOf().names : (L ? L.names : {}); } });
  CM.Guangfo = OUT;
  // CM.DualCity 保留给 guangfo.js 内部/外部按老接口使用
})(window.CM);
