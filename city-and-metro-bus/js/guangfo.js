'use strict';
// 双城单图双账引擎（通用化自上游 v3.1.1 guangfo.js）：
// 同一张地图内的两座相邻城市共用连续线网和日期，各自独立承担建设、运营、拨款、融资和当地任务收支。
// 地图在 DATA.dualCity（兼容 DATA.guangfo）里声明 { ids: [a, b], names: { a, b }, tab, funds, grants, debtLimit }，
// 片区声明 account: b（未声明的默认归属主城 a）。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const G = CM.Guangfo = CM.DualCity = {};
  const n = v => Number.isFinite(v) ? v : 0;
  // 双城配置的规范化读取：广佛地图用 guangfo 字段（来自上游），自制双城图用 dualCity 字段
  const norm = function (raw) {
    if (!raw) return null;
    const ids = raw.ids || ['gz', 'fs'];
    const names = raw.names || { [ids[0]]: '广州', [ids[1]]: '佛山' };
    return { ids, names, tab: raw.tab || '双城账户', funds: raw.funds, grants: raw.grants, debtLimit: raw.debtLimit || null };
  };
  G.info = function (mp) {
    const d = mp && mp.data; if (!d) return null;
    return norm(d.dualCity || d.guangfo);
  };
  const cfgOf = G.cfg = function () { return norm(CM.DATA && (CM.DATA.dualCity || CM.DATA.guangfo)); };
  Object.defineProperty(G, 'ids', { enumerable: true, get: function () { return cfgOf()?.ids || ['gz', 'fs']; } });
  Object.defineProperty(G, 'names', { enumerable: true, get: function () { return cfgOf()?.names || { gz: '广州', fs: '佛山' }; } });
  G.tabLabel = function () { return cfgOf()?.tab || '双城账户'; };
  G.on = function () { return !!cfgOf(); };
  G.pair = function (v0, v1) { const [a, b] = G.ids; return { [a]: v0 || 0, [b]: v1 || 0 }; };
  G.sum = function (o) { if (!o) return 0; const [a, b] = G.ids; return n(o[a]) + n(o[b]); };
  G.debtLimitOf = function (id) {
    const c = cfgOf(); if (!c) return CFG.economy.debtLimit;
    if (c.debtLimit && Number.isFinite(c.debtLimit[id])) return c.debtLimit[id];
    const [a, b] = c.ids, tot = n(c.funds?.[a]) + n(c.funds?.[b]);
    const share = tot > 0 ? n(c.funds?.[id]) / tot : 0.5;
    return CFG.economy.debtLimit * share;
  };
  const peerOf = function (id) { const [a, b] = G.ids; return id === b ? a : b; };
  const empty = (y, m) => ({ y, m, grant: 0, fare: 0, ops: 0, build: 0, reward: 0, commerce: 0, todCost: 0, debt: 0, divIn: 0, equityOut: 0, railOut: 0, pppOut: 0 });

  G.seed = function (e, saved, source) {
    const c = cfgOf(); if (!c) return;
    const [a, b] = c.ids;
    const y = e.cur.y, m = e.cur.m, cur = saved?.cur;
    const totalStart = n(c.funds[a]) + n(c.funds[b]) || CFG.economy.startFunds || 1;
    const bShare = n(c.funds[b]) / totalStart;
    const sourceIsA = source === a, ratio = sourceIsA ? 0 : bShare;
    const bCash = e.isFree() ? 0 : sourceIsA ? n(c.funds[b]) : e.funds * ratio;
    const bCapex = e.capex * ratio;
    if (sourceIsA && !e.isFree()) {
      e.funds += bCash;
      if (!e.cur.closed) e.cur.start += bCash;
    }
    const period = id => {
      const row = empty(y, m);
      if (cur?.[id]?.y === y && cur[id].m === m) for (const key in row) {
        if (key !== 'y' && key !== 'm') row[key] = n(cur[id][key]);
      } else {
        const share = id === b ? ratio : 1 - ratio;
        for (const key of ['grant', 'fare', 'ops', 'reward', 'commerce', 'todCost', 'divIn', 'equityOut', 'railOut', 'pppOut']) row[key] = n(e.cur[key]) * share;
        row.build = ['construction', 'demolition', 'relocation', 'upgrade'].reduce((s, k) => s + n(e.cur[k]), 0) * share;
        row.debt = ['interest', 'principal', 'penalty'].reduce((s, k) => s + n(e.cur[k]), 0) * share;
      }
      return row;
    };
    const bFunds = saved?.cash && Number.isFinite(saved.cash[b]) ? saved.cash[b] : bCash;
    const bCapital = saved?.capital && Number.isFinite(saved.capital[b]) ? U.clamp(saved.capital[b], 0, e.capex) : bCapex;
    e.cityAccounts = {
      cash: { [a]: e.funds - bFunds, [b]: bFunds },
      capital: { [a]: e.capex - bCapital, [b]: bCapital },
      negative: { [a]: n(saved?.negative?.[a]), [b]: n(saved?.negative?.[b]) },
      penalties: { [a]: saved?.penalties ? n(saved.penalties[a]) : n(e.odParts().penalty), [b]: n(saved?.penalties?.[b]) },
      active: saved?.active === b ? b : a,
      cur: { [a]: period(a), [b]: period(b) },
      ledger: Array.isArray(saved?.ledger) ? saved.ledger.slice(-600) : [],
    };
  };

  // 部分路径直接修改总余额；下次分城记账前将差额对齐到当前选定城市
  G.align = function (e) {
    const A = e.cityAccounts; if (!A) return;
    const id = A.active, peer = peerOf(id);
    A.cash[id] = e.funds - n(A.cash[peer]);
    A.capital[id] = Math.max(0, e.capex - n(A.capital[peer]));
  };
  G.openMonth = function (e, y, m) {
    if (!e.cityAccounts) return;
    const [a, b] = G.ids;
    e.cityAccounts.cur = { [a]: empty(y, m), [b]: empty(y, m) };
  };
  G.closeMonth = function (e) {
    const A = e.cityAccounts; if (!A) return;
    const [a, b] = G.ids;
    G.align(e);
    A.ledger.push({
      [a]: { ...A.cur[a], end: A.cash[a], capex: A.capital[a] },
      [b]: { ...A.cur[b], end: A.cash[b], capex: A.capital[b] },
    });
    if (A.ledger.length > 600) A.ledger.shift();
  };
  // 片区无 account（邻市可穿过区/图外缘/界线碎片）时按最近辖区归属，避免同一城市内的线路被分账到另一城。
  const ownerCache = new WeakMap();
  const ownerGrid = function (city) {
    if (!city || !city.W || !city.H || !city.region || !city.regions) return null;
    const [a, b] = G.ids, W = city.W, N = city.region.length;
    const sig = a + ',' + b + '|' + W + 'x' + city.H + '|' + city.regions.length;
    let rec = ownerCache.get(city);
    if (rec && rec.sig === sig) return rec;
    const map = new Int8Array(N); map.fill(-1);
    const q = new Int32Array(N); let head = 0, tail = 0;
    for (let i = 0; i < N; i++) {
      const rg = city.regions[city.region[i]];
      const acc = rg && rg.account;
      const k = acc === b ? 1 : (acc === a || (rg && !rg.passOnly && !rg.foreign && !rg.empty && !rg.mapBackground && !rg.scenic) ? 0 : -1);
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
  G.cityAt = function (city, x, y) {
    const [a, b] = G.ids;
    if (!city || !Number.isFinite(x) || !Number.isFinite(y)) return a;
    const rg = city.regionAt ? city.regionAt(x, y) : null;
    const acc = rg && rg.account;
    if (acc === b) return b;
    if (acc === a || (rg && !rg.passOnly && !rg.foreign && !rg.empty && !rg.mapBackground && !rg.scenic)) return a;
    if (city.cellAt) {
      const cc = city.cellAt(x, y);
      if (cc >= 0) { const rec = ownerGrid(city); if (rec) { const k = rec.map[cc]; if (k >= 0) return k === 1 ? b : a; } }
    }
    return a;
  };
  // 按城市聚合常住人口与就业岗位（按 city.version 缓存，保证各城之和严格等于全图合计）
  const popCache = new WeakMap();
  G.popByCity = function (g) {
    const city = g && g.city;
    if (!city || !city.pop) return { by: G.pair(0, 0), jobs: G.pair(0, 0), total: 0, totalJobs: 0 };
    const [a, b] = G.ids;
    const sig = a + ',' + b + '|' + city.W + 'x' + city.H + '|' + (city.regions ? city.regions.length : 0);
    let rec = popCache.get(city);
    if (rec && rec.ver === city.version && rec.sig === sig) return rec;
    const og = ownerGrid(city);
    const by = { [a]: 0, [b]: 0 }, jobs = { [a]: 0, [b]: 0 };
    let total = 0, totalJobs = 0;
    for (let c = 0; c < city.N; c++) {
      const k = og && og.map[c] === 1 ? b : a;
      const p = city.pop[c] || 0, j = city.jobs ? (city.jobs[c] || 0) : 0;
      by[k] += p; jobs[k] += j; total += p; totalJobs += j;
    }
    rec = { ver: city.version, sig, by, jobs, total, totalJobs };
    popCache.set(city, rec);
    return rec;
  };
  G.cityPop = function (g, id) {
    const pb = G.popByCity(g);
    const cid = id || G.activeCity(g) || G.ids[0];
    return pb.by[cid] || 0;
  };
  // ---------------- 免刷新双城切换与市界绘制（v4.08） ----------------
  // 单图双账模式下，拖动镜头越过市界仅无缝切换当前主政城市的财政账户与顶栏资金显示，
  // 完全不刷新地图、不中断时间、不弹窗打扰。按 Q 或点顶栏按钮时才平滑飞镜并提示。
  const watch = { city: null, t: 0 }, BP = {};
  G.cities = function () { const c = cfgOf(); return c ? c.ids.map(function (id) { return { id: id, name: c.names[id] || id }; }) : []; };
  G.activeCity = function (g) {
    const A = g && g.econ && g.econ.cityAccounts, c = cfgOf();
    if (!A || !c) return null;
    return A.active && c.ids.indexOf(A.active) >= 0 ? A.active : c.ids[0];
  };
  // 一座城市的片区质心（按该城所有片区占的格数加权）：用于把镜头送到它身上
  G.centerOf = function (g, id) {
    const city = g && g.city; if (!city || !city.regions) return null;
    const W = city.W, HH = city.H; let sx = 0, sy = 0, n = 0;
    for (let c = 0; c < W * HH; c++) {
      const k = city.region[c]; if (k < 0) continue;
      const rg = city.regions[k]; if (!rg || rg.foreign || rg.mapBackground || rg.empty) continue;
      const acc = rg.account || G.ids[0];
      if (acc !== id) continue;
      sx += (c % W) + 0.5; sy += ((c / W) | 0) + 0.5; n++;
    }
    return n ? { x: sx / n, y: sy / n, n: n } : null;
  };
  G.setActive = function (g, ui, id, opt) {
    const A = g && g.econ && g.econ.cityAccounts, c = cfgOf(), o = opt || {};
    if (!A || !c || c.ids.indexOf(id) < 0) return false;
    if (A.active === id) return false;
    A.active = id;
    if (g.touch) g.touch();
    if (o.fly) {
      const cen = G.centerOf(g, id);
      if (cen && CM.R && CM.R.flyTo) {
        const z = CM.R.cam && CM.R.cam.zoom ? Math.max(13, CM.R.cam.zoom) : 14;
        CM.R.flyTo(cen.x, cen.y, z);
      }
    }
    if (ui) {
      if (ui.markUnsaved) ui.markUnsaved();
      if (ui.refreshCityChip) ui.refreshCityChip(g);
      if (ui.refreshHud) ui.refreshHud(g);
      if (!o.silent && ui.toast) {
        ui.toast('切换' + (c.names[id] || id) + '财政', o.auto ? 'info' : 'good');
      }
      if (ui.page === 'finance' || ui.page === 'development' || !o.silent) {
        if (ui.rerenderPage) ui.rerenderPage();
        else if (ui.renderPage) ui.renderPage(false);
      }
    }
    return true;
  };
  G.switchTo = function (g, ui, id, opt) {
    return G.setActive(g, ui, id, Object.assign({ fly: true, silent: false }, opt));
  };
  G.autoSwitch = function (ui, dt) {
    const g = ui && ui.g && ui.g(), R = ui && ui.R, cam = R && R.cam, tl = ui && ui.tools;
    if (!g || !G.on() || !g.econ || !g.econ.cityAccounts || !cam || g.jumping || g.tutorial) { watch.t = 0; return; }
    if ((ui.screen && !ui.screen.classList.contains('hidden')) || ui.page === 'companies' || ui.page === 'finance' || ui.page === 'development' || cam.fly || (CM.Follow && CM.Follow.active()) || (tl && (tl.drag || tl.pinch))) {
      watch.t = 0; return;
    }
    const rg = g.city && g.city.regionAt(cam.cx, cam.cy);
    if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.passOnly || rg.scenic) { watch.t = 0; return; }
    const target = rg.account === G.ids[1] ? G.ids[1] : G.ids[0];
    if (target === G.activeCity(g)) { watch.city = target; watch.t = 0; return; }
    if (watch.city !== target) { watch.city = target; watch.t = 0; }
    watch.t += (dt || 0);
    if (watch.t >= 0.22) {
      watch.t = 0;
      G.setActive(g, ui, target, { fly: false, silent: false, auto: true });
    }
  };
  // boundary(city[, aId, bId, cacheKey])：默认沿用双城 ids[0]/ids[1]；多城模式可指定任意一对账户（其余账户视为中性 0）
  G.boundary = function (city, aId, bId, cacheKey) {
    if (!city || !city.regions || !(G.on() || (aId && bId))) return [];
    // 广佛地图行政区多边形被瓦片切分且片区网格边界较直，直接取消市界虚线绘制
    if ((typeof CM !== 'undefined' && CM.mapId) === 'gf') return [];
    const pairMode = !!(aId && bId);
    const a = pairMode ? aId : G.ids[0], b = pairMode ? bId : G.ids[1];
    const defAcc = a;
    const key = a + ',' + b;
    const ck = (cacheKey ? cacheKey + '|' : 'dual|') + key;
    if (cacheKey) {
      const st = city._bCache && city._bCache[ck];
      if (st && st.key === ck) return st.bounds;
    } else if (city._dualBounds && city._dualBoundsKey === ck) return city._dualBounds;
    const W = city.W, H = city.H, out = [];
    const accOf = function (rg) { return (rg && rg.account) || defAcc; };
    const side = function (i, j) {
      if (i < 0 || j < 0 || i >= W || j >= H) return 0;
      const idx = j * W + i;
      let rg = city.regions[city.region[idx]];
      if (rg && rg.scenic && !rg.account) {
        const hk = city.scenicHost && city.scenicHost[idx];
        if (hk != null && hk !== 255) rg = city.regions[hk];
        else return 0;
      }
      if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.boundaryNeutral) return 0;
      // 水面（含珠江口与南海）不参与行政区归属，避免把海岸线误画成粤/港/澳陆界（仅大湾区全景启用）
      if (CM.DATA && CM.DATA.boundarySkipWater && city.waterD && city.waterD[idx] < 0 && city.landFrac && city.landFrac[idx] < 0.5) return 0;
      const v = accOf(rg);
      if (v === b) return 2;
      if (pairMode && v !== a) return 0;
      return 1;
    };
    const ptSegD2 = function (px, py, x1, y1, x2, y2) {
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
      if (l2 < 1e-8) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
      let t = ((px - x1) * dx + (py - y1) * dy) / l2;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const qx = x1 + t * dx - px, qy = y1 + t * dy - py;
      return qx * qx + qy * qy;
    };
    // 1. 优先从 CM.Geo.admin 的 lv6 行政区多边形提取矢量交界边（按区名合并瓦片碎片 + 网格多数投票 + 法线双侧校验）
    const admin = typeof CM !== 'undefined' && CM.Geo && Array.isArray(CM.Geo.admin) ? CM.Geo.admin : null;
    if (admin) {
      const sideByName = new Map();
      for (const rg of city.regions) {
        if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.boundaryNeutral) continue;
        const v = accOf(rg), s = v === b ? 2 : (pairMode && v !== a ? 0 : 1);
        if (!s) continue;
        for (const list of [rg.district, rg.admin]) {
          if (!Array.isArray(list)) continue;
          for (const nm of list) if (!sideByName.has(nm)) sideByName.set(nm, s);
        }
      }
      const ptInRing = function (px, py, p) {
        let inside = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
          if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-12) + xi)) {
            inside = !inside;
          }
        }
        return inside;
      };
      let rawLv6Count = 0;
      const byName = new Map();
      for (const a of admin) {
        if (!a || a.level !== 6 || !Array.isArray(a.rings) || !a.rings.length || !a.bbox) continue;
        rawLv6Count++;
        let rec = byName.get(a.name);
        if (!rec) {
          rec = { name: a.name, rings: [], x0: a.bbox[0], y0: a.bbox[1], x1: a.bbox[2], y1: a.bbox[3] };
          byName.set(a.name, rec);
        } else {
          rec.x0 = Math.min(rec.x0, a.bbox[0]); rec.y0 = Math.min(rec.y0, a.bbox[1]);
          rec.x1 = Math.max(rec.x1, a.bbox[2]); rec.y1 = Math.max(rec.y1, a.bbox[3]);
        }
        for (const r of a.rings) if (r && r.p && r.p.length >= 4) rec.rings.push(r);
      }
      const isTiledAdmin = rawLv6Count > byName.size;
      const polysA = [], polysB = [];
      if (!isTiledAdmin) {
        for (const rec of byName.values()) {
          if (rec.x1 < 0 || rec.y1 < 0 || rec.x0 > W || rec.y0 > H || !rec.rings.length) continue;
          let s = sideByName.get(rec.name) || 0;
          if (!s) {
            const bx0 = Math.max(0, Math.floor(rec.x0)), bx1 = Math.min(W - 1, Math.ceil(rec.x1));
            const by0 = Math.max(0, Math.floor(rec.y0)), by1 = Math.min(H - 1, Math.ceil(rec.y1));
            const step = Math.max(1, Math.floor(Math.max(bx1 - bx0, by1 - by0) / 14));
            let v0 = 0, v1 = 0, v2 = 0;
            for (let gy = by0; gy <= by1; gy += step) {
              for (let gx = bx0; gx <= bx1; gx += step) {
                const px = gx + 0.5, py = gy + 0.5;
                let hitRing = false;
                for (const r of rec.rings) {
                  if (r.outer !== false && ptInRing(px, py, r.p)) { hitRing = true; break; }
                }
                if (!hitRing) continue;
                const sv = side(gx, gy);
                if (sv === 1) v1++; else if (sv === 2) v2++; else v0++;
              }
            }
            if (v1 + v2 > 0 && v0 <= (v1 + v2) * 1.5) s = v2 > v1 ? 2 : 1;
          }
          if (!s) continue;
          (s === 2 ? polysB : polysA).push(rec);
        }
      }
      if (polysA.length && polysB.length) {
        // 剔除同一行政区因瓦片裁剪产生的内部接缝（在同区另一 ring 上有反向重合边）
        const buildOuterEdges = function (poly) {
          const ringEdges = [];
          for (let ri = 0; ri < poly.rings.length; ri++) {
            const p = poly.rings[ri] && poly.rings[ri].p;
            if (!p || p.length < 4) continue;
            for (let k = 0; k < p.length; k += 2) {
              const nk = (k + 2) % p.length;
              const x0 = p[k], y0 = p[k + 1], x1 = p[nk], y1 = p[nk + 1];
              if (Math.max(x0, x1) < 0 || Math.min(x0, x1) > W || Math.max(y0, y1) < 0 || Math.min(y0, y1) > H) continue;
              ringEdges.push([x0, y0, x1, y1, ri, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
            }
          }
          if (poly.rings.length <= 1) return ringEdges;
          const outEdges = [];
          const seamTol = 0.45, seamTol2 = seamTol * seamTol;
          for (const e of ringEdges) {
            const len = Math.hypot(e[2] - e[0], e[3] - e[1]);
            const steps = len > 1.2 ? Math.ceil(len / 1.0) : 1;
            for (let st = 0; st < steps; st++) {
              const sx0 = e[0] + (e[2] - e[0]) * (st / steps), sy0 = e[1] + (e[3] - e[1]) * (st / steps);
              const sx1 = e[0] + (e[2] - e[0]) * ((st + 1) / steps), sy1 = e[1] + (e[3] - e[1]) * ((st + 1) / steps);
              const mx = (sx0 + sx1) * 0.5, my = (sy0 + sy1) * 0.5;
              let internalSeam = false;
              for (const o of ringEdges) {
                if (o[4] === e[4]) continue;
                if (mx + seamTol < o[5] || mx - seamTol > o[7] || my + seamTol < o[6] || my - seamTol > o[8]) continue;
                if (ptSegD2(mx, my, o[0], o[1], o[2], o[3]) <= seamTol2) { internalSeam = true; break; }
              }
              if (!internalSeam) outEdges.push([sx0, sy0, sx1, sy1, e[4], Math.min(sx0, sx1), Math.min(sy0, sy1), Math.max(sx0, sx1), Math.max(sy0, sy1)]);
            }
          }
          return outEdges;
        };
        const bEdges = [];
        for (const pb of polysB) {
          for (const be of buildOuterEdges(pb)) {
            bEdges.push([be[0], be[1], be[2], be[3], be[5], be[6], be[7], be[8]]);
          }
        }
        const sideNear = function (px, py) {
          const sv = side(Math.floor(px), Math.floor(py));
          if (sv > 0) return sv;
          return 0;
        };
        const tol = 0.65, tol2 = tol * tol;
        const seen = new Set();
        for (const pa of polysA) {
          let touchB = false;
          for (const pb of polysB) {
            if (pa.x1 + tol >= pb.x0 && pa.x0 - tol <= pb.x1 && pa.y1 + tol >= pb.y0 && pa.y0 - tol <= pb.y1) { touchB = true; break; }
          }
          if (!touchB) continue;
          for (const ae of buildOuterEdges(pa)) {
            const sx0 = ae[0], sy0 = ae[1], sx1 = ae[2], sy1 = ae[3];
            const len = Math.hypot(sx1 - sx0, sy1 - sy0);
            const steps = len > 0.8 ? Math.ceil(len / 0.6) : 1;
            for (let st = 0; st < steps; st++) {
              const p0x = sx0 + (sx1 - sx0) * (st / steps), p0y = sy0 + (sy1 - sy0) * (st / steps);
              const p1x = sx0 + (sx1 - sx0) * ((st + 1) / steps), p1y = sy0 + (sy1 - sy0) * ((st + 1) / steps);
              const slen = Math.hypot(p1x - p0x, p1y - p0y);
              if (slen < 1e-4) continue;
              const mx = (p0x + p1x) * 0.5, my = (p0y + p1y) * 0.5;
              let hit = false;
              for (const be of bEdges) {
                if (mx + tol < be[4] || mx - tol > be[6] || my + tol < be[5] || my - tol > be[7]) continue;
                if (ptSegD2(mx, my, be[0], be[1], be[2], be[3]) <= tol2) { hit = true; break; }
              }
              if (!hit) continue;
              const nx = -(p1y - p0y) / slen, ny = (p1x - p0x) / slen;
              let sPos = 0, sNeg = 0;
              for (const d of [0.55, 1.1, 1.8]) {
                if (!sPos) sPos = sideNear(mx + nx * d, my + ny * d);
                if (!sNeg) sNeg = sideNear(mx - nx * d, my - ny * d);
              }
              if (!(sPos > 0 && sNeg > 0 && sPos !== sNeg)) continue;
              const keySeg = Math.round(mx * 6) + ',' + Math.round(my * 6);
              if (!seen.has(keySeg)) { seen.add(keySeg); out.push([p0x, p0y, p1x, p1y]); }
            }
          }
        }
      }
    }
    // 2. 网格轮廓并对折线做 Chaikin 平滑：既作兜底，也用于补齐矢量边被双侧校验漏掉的断口
    const gridOut = [];
    {
      const gridSegs = [];
      for (let j = 1; j < H; j++) {
        for (let i = 0; i < W; i++) {
          const s1 = side(i, j - 1), s2 = side(i, j);
          if (s1 > 0 && s2 > 0 && s1 !== s2) gridSegs.push([i, j, i + 1, j]);
        }
      }
      for (let i = 1; i < W; i++) {
        for (let j = 0; j < H; j++) {
          const s1 = side(i - 1, j), s2 = side(i, j);
          if (s1 > 0 && s2 > 0 && s1 !== s2) gridSegs.push([i, j, i, j + 1]);
        }
      }
      const adj = new Map();
      const addAdj = (k, idx) => { let arr = adj.get(k); if (!arr) { arr = []; adj.set(k, arr); } arr.push(idx); };
      for (let idx = 0; idx < gridSegs.length; idx++) {
        const s = gridSegs[idx];
        addAdj(s[0] + ',' + s[1], idx);
        addAdj(s[2] + ',' + s[3], idx);
      }
      const used = new Uint8Array(gridSegs.length);
      const chaikin = function (pts, closed) {
        let cur = pts;
        for (let pass = 0; pass < 3; pass++) {
          if (cur.length < 3) break;
          const nxt = [];
          if (!closed) nxt.push(cur[0]);
          const end = closed ? cur.length : cur.length - 1;
          for (let i = 0; i < end; i++) {
            const p0 = cur[i], p1 = cur[(i + 1) % cur.length];
            nxt.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
            nxt.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
          }
          if (!closed) nxt.push(cur[cur.length - 1]);
          cur = nxt;
        }
        return cur;
      };
      for (let idx = 0; idx < gridSegs.length; idx++) {
        if (used[idx]) continue;
        used[idx] = 1;
        const s0 = gridSegs[idx];
        const pts = [[s0[0], s0[1]], [s0[2], s0[3]]];
        // 向前延伸
        while (true) {
          const tail = pts[pts.length - 1];
          const cands = adj.get(tail[0] + ',' + tail[1]) || [];
          let nextIdx = -1;
          for (const ci of cands) { if (!used[ci]) { nextIdx = ci; break; } }
          if (nextIdx < 0) break;
          used[nextIdx] = 1;
          const ns = gridSegs[nextIdx];
          if (ns[0] === tail[0] && ns[1] === tail[1]) pts.push([ns[2], ns[3]]);
          else pts.push([ns[0], ns[1]]);
        }
        // 向后延伸
        while (true) {
          const head = pts[0];
          const cands = adj.get(head[0] + ',' + head[1]) || [];
          let nextIdx = -1;
          for (const ci of cands) { if (!used[ci]) { nextIdx = ci; break; } }
          if (nextIdx < 0) break;
          used[nextIdx] = 1;
          const ns = gridSegs[nextIdx];
          if (ns[2] === head[0] && ns[3] === head[1]) pts.unshift([ns[0], ns[1]]);
          else pts.unshift([ns[2], ns[3]]);
        }
        if (pts.length < 4) continue;
        const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
        const smooth = chaikin(closed ? pts.slice(0, -1) : pts, closed);
        for (let k = 0; k < smooth.length - 1; k++) gridOut.push([smooth[k][0], smooth[k][1], smooth[k + 1][0], smooth[k + 1][1]]);
        if (closed && smooth.length > 2) gridOut.push([smooth[smooth.length - 1][0], smooth[smooth.length - 1][1], smooth[0][0], smooth[0][1]]);
      }
    }
    if (out.length < 8) {
      out.length = 0;
      for (const s of gridOut) out.push(s);
    } else {
      // 矢量边与网格轮廓距离超过 1.15 格说明该段被 strict sideNear 漏掉，用网格边补齐，避免虚线中断
      const cov = 1.15, cov2 = cov * cov;
      for (const gs of gridOut) {
        const mx = (gs[0] + gs[2]) * 0.5, my = (gs[1] + gs[3]) * 0.5;
        let hit = false;
        for (const v of out) {
          if (mx + cov < Math.min(v[0], v[2]) || mx - cov > Math.max(v[0], v[2]) ||
              my + cov < Math.min(v[1], v[3]) || my - cov > Math.max(v[1], v[3])) continue;
          if (ptSegD2(mx, my, v[0], v[1], v[2], v[3]) <= cov2) { hit = true; break; }
        }
        if (!hit) out.push(gs);
      }
    }
    // 将散落交界线段串联为连续折线，消除每段独立重置虚线导致的锯齿毛刺
    const polys = [];
    if (out.length) {
      const used = new Uint8Array(out.length);
      const findBest = function (px, py, maxD2) {
        let best = -1, rev = false, bd = maxD2;
        for (let i = 0; i < out.length; i++) {
          if (used[i]) continue;
          const s = out[i];
          const d0 = (s[0] - px) * (s[0] - px) + (s[1] - py) * (s[1] - py);
          if (d0 < bd) { bd = d0; best = i; rev = false; }
          const d1 = (s[2] - px) * (s[2] - px) + (s[3] - py) * (s[3] - py);
          if (d1 < bd) { bd = d1; best = i; rev = true; }
        }
        return best >= 0 ? { i: best, rev: rev } : null;
      };
      for (let i = 0; i < out.length; i++) {
        if (used[i]) continue;
        used[i] = 1;
        const pts = [[out[i][0], out[i][1]], [out[i][2], out[i][3]]];
        while (true) {
          const tail = pts[pts.length - 1];
          const hit = findBest(tail[0], tail[1], 0.15 * 0.15) || findBest(tail[0], tail[1], 1.75 * 1.75);
          if (!hit) break;
          used[hit.i] = 1;
          const ns = out[hit.i];
          pts.push(hit.rev ? [ns[0], ns[1]] : [ns[2], ns[3]]);
        }
        while (true) {
          const head = pts[0];
          const hit = findBest(head[0], head[1], 0.15 * 0.15) || findBest(head[0], head[1], 1.75 * 1.75);
          if (!hit) break;
          used[hit.i] = 1;
          const ns = out[hit.i];
          pts.unshift(hit.rev ? [ns[2], ns[3]] : [ns[0], ns[1]]);
        }
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const pt of pts) { if (pt[0] < x0) x0 = pt[0]; if (pt[0] > x1) x1 = pt[0]; if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1]; }
        polys.push({ pts: pts, bbox: [x0, y0, x1, y1] });
      }
    }
    // 跨越深圳河、澳门内港等窄水道的短断口直接接上，保证行政区分割线连续
    if (polys.length > 1) {
      const BR2 = 5.6 * 5.6;
      let merged = true;
      while (merged) {
        merged = false;
        outer: for (let i = 0; i < polys.length; i++) {
          const A = polys[i].pts;
          if (Math.hypot(A[0][0] - A[A.length - 1][0], A[0][1] - A[A.length - 1][1]) < 0.3) continue;
          for (let j = i + 1; j < polys.length; j++) {
            const B = polys[j].pts;
            let best = null, bd = BR2;
            for (const ia of [0, 1]) for (const ib of [0, 1]) {
              const pa = ia === 0 ? A[0] : A[A.length - 1], pb = ib === 0 ? B[0] : B[B.length - 1];
              const d2 = (pa[0] - pb[0]) * (pa[0] - pb[0]) + (pa[1] - pb[1]) * (pa[1] - pb[1]);
              if (d2 < bd) { bd = d2; best = { ia, ib }; }
            }
            if (!best) continue;
            const bpts = best.ib === 0 ? B : B.slice().reverse();
            const apts = best.ia === 0 ? A.slice().reverse().concat(bpts) : A.concat(bpts);
            let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
            for (const pt of apts) { if (pt[0] < x0) x0 = pt[0]; if (pt[0] > x1) x1 = pt[0]; if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1]; }
            polys[i] = { pts: apts, bbox: [x0, y0, x1, y1] };
            polys.splice(j, 1);
            merged = true;
            break outer;
          }
        }
      }
      // 已有连续主折线时，剔除零星 2~7 点的矢量碎段，避免斑点和重影
      if (polys.some(p => p.pts.length >= 20)) {
        for (let i = polys.length - 1; i >= 0; i--) if (polys[i].pts.length < 8) polys.splice(i, 1);
      }
    }
    if (cacheKey) {
      city._bCache = city._bCache || {};
      city._bCache[ck] = { bounds: out, polys: polys, key: ck };
    } else {
      city._dualBounds = out; city._dualBoundPolys = polys; city._dualBoundsKey = ck;
    }
    return out;
  };
  const paintBoundary = function (R, ctx, alpha, bounds, polys) {
    const BV = R.viewAll || R.view, bx0 = BV ? BV.x0 - 2 : -1e9, by0 = BV ? BV.y0 - 2 : -1e9, bx1 = BV ? BV.x1 + 2 : 1e9, by1 = BV ? BV.y1 + 2 : 1e9;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (polys && polys.length) {
      for (const pl of polys) {
        const bb = pl.bbox;
        if (bb[2] < bx0 || bb[0] > bx1 || bb[3] < by0 || bb[1] > by1) continue;
        const pts = pl.pts;
        const p0 = R.P(pts[0][0], pts[0][1], 0, BP);
        ctx.moveTo(p0.x, p0.y);
        for (let k = 1; k < pts.length; k++) {
          const pk = R.P(pts[k][0], pts[k][1], 0, BP);
          ctx.lineTo(pk.x, pk.y);
        }
      }
    } else {
      for (const s of bounds) {
        if (Math.max(s[0], s[2]) < bx0 || Math.min(s[0], s[2]) > bx1 || Math.max(s[1], s[3]) < by0 || Math.min(s[1], s[3]) > by1) continue;
        const a = R.P(s[0], s[1], 0, BP), ax = a.x, ay = a.y, b = R.P(s[2], s[3], 0, BP);
        ctx.moveTo(ax, ay); ctx.lineTo(b.x, b.y);
      }
    }
    const night = R.th && R.th.night;
    // 四地区/双城市界：淡色衬底 + 紫色点划线，保证在底图与各专题图层上都清晰可辨
    ctx.globalAlpha = alpha * 0.9;
    ctx.strokeStyle = night ? 'rgba(8,12,20,0.85)' : 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 3.4;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.95;
    ctx.strokeStyle = night ? 'rgba(212,178,255,0.95)' : 'rgba(88,48,140,0.92)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 3.5, 1.6, 3.5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  };
  G.draw = function (R, ctx, alpha) {
    if (!G.on() || !R || !R.game || !R.game.city || alpha <= 0.02) return;
    const bounds = G.boundary(R.game.city);
    if (!bounds.length) return;
    paintBoundary(R, ctx, alpha, bounds, R.game.city._dualBoundPolys);
  };
  // 多城市界：按 DATA.cityBoundary 指定的账户对逐对绘制，样式与双城市界一致
  G.drawBoundaryPairs = function (R, ctx, alpha, pairs) {
    if (!R || !R.game || !R.game.city || alpha <= 0.02 || !Array.isArray(pairs)) return;
    const city = R.game.city;
    for (const pr of pairs) {
      if (!pr || pr.length < 2) continue;
      const bounds = G.boundary(city, pr[0], pr[1], 'pair');
      if (!bounds.length) continue;
      const st = city._bCache && city._bCache['pair|' + pr[0] + ',' + pr[1]];
      paintBoundary(R, ctx, alpha, bounds, st && st.polys);
    }
  };
  G.next = function (g) { const c = cfgOf(); if (!c) return null; const cur = G.activeCity(g); const i = c.ids.indexOf(cur); return c.ids[(i + 1) % c.ids.length]; };
  const owner = (g, p) => G.cityAt(g.city, p?.x, p?.y);
  G.taskCity = function (g, t) {
    const ids = G.ids;
    if (ids.includes(t.account)) return t.account;
    const a = t.spot || t.anchors?.[0] || t.parts?.find(p => p.anchors?.length)?.anchors[0] || g.net.stations[t.station];
    if (Number.isFinite(a?.x) && Number.isFinite(a?.y)) return owner(g, a);
    if (Number.isInteger(t.zone) && g.model.zCx) return G.cityAt(g.city, g.model.zCx[t.zone], g.model.zCy[t.zone]);
    if (t.fac) { const f = CM.Fac.list(g.city).find(f => f.id === t.fac); if (f) return owner(g, f); }
    return ids[0];
  };
  G.grantWeights = function (y) {
    const c = cfgOf(), [a, b] = c.ids, base = c.grants;
    return { [a]: U.interp(base[a], y), [b]: U.interp(base[b], y) };
  };
  G.grants = function (e, y, m, total) {
    const [a, b] = G.ids, w = G.grantWeights(y), sum = (w[a] + w[b]) || 1, ym = U.ymIndex(y, m);
    const factor = id => e.mods.filter(o => o.kind === 'grant' && o.account === id && o.until >= ym).reduce((v, o) => v * o.factor, 1);
    const fl = CFG.economy.grantModFloor || 0.6;
    return { [a]: total * w[a] / sum * Math.max(fl, factor(a)), [b]: total * w[b] / sum * Math.max(fl, factor(b)) };
  };
  G.subsidy = function (e) {
    const prev = e.cityAccounts?.ledger?.at(-1);
    if (!prev) return null;
    const [a, b] = G.ids, f = CM.Economy.opsSubRate() * e.fiscalFactor();
    return { [a]: Math.max(0, n(prev[a]?.ops) - n(prev[a]?.fare)) * f, [b]: Math.max(0, n(prev[b]?.ops) - n(prev[b]?.fare)) * f };
  };
  G.repayArrears = function (e, when) {
    const A = e.cityAccounts, P = e.odParts(), ids = G.ids, names = G.names;
    G.align(e);
    for (const id of ids) {
      const pay = (k, due) => {
        const v = Math.min(Math.max(0, n(A.cash[id])), Math.max(0, n(due)));
        if (v > 0) {
          G.booking(e, 'debt', v, false, id); e.funds -= v; P[k] -= v; e.overdue -= v;
          e.cur[k] += v; e.log('repay', -v, 'gen', names[id] + '偿还逾期', when);
        }
        return v;
      };
      A.penalties[id] -= pay('penalty', A.penalties[id]);
      for (const key of ['interest', 'principal']) for (const b of e.bonds) {
        if ((b.account || ids[0]) !== id) continue;
        const field = key + 'Arrears', v = pay(key, n(b[field]));
        if (!v) continue;
        b[field] -= v;
        if (key === 'interest') b.interestPaid = n(b.interestPaid) + v;
        if (e.bondSettled(b)) b.repaid = [when.y, when.m];
      }
    }
  };
  G.overdue = (e, id) => {
    const ids = G.ids;
    return n(e.cityAccounts.penalties[id]) + e.bonds.reduce((sum, b) =>
      sum + ((b.account || ids[0]) === id ? n(b.interestArrears) + n(b.principalArrears) : 0), 0);
  };
  // 按非负权重在两市账本间分配金额
  G.booking = function (e, key, amount, income, weights) {
    const A = e.cityAccounts; if (!A || !(amount > 0)) return;
    const [a, b] = G.ids;
    if (weights == null) weights = A.active;
    const total = typeof weights === 'string' ? 0 : n(weights[a]) + n(weights[b]);
    const bPart = typeof weights === 'string' ? (weights === b ? amount : 0)
      : total > 0 ? amount * n(weights[b]) / total : A.active === b ? amount : 0;
    for (const [id, part] of [[a, amount - bPart], [b, bPart]]) {
      if (A.cur[id] && (Object.hasOwn(A.cur[id], key) || ['divIn', 'equityOut', 'railOut', 'pppOut'].indexOf(key) >= 0)) A.cur[id][key] = n(A.cur[id][key]) + part;
      if (!e.isFree()) A.cash[id] += income ? part : -part;
    }
  };
  // 按某家公司名下线路在两市辖区内的区段长度计算分账权重；单城模式返回 null，暂无线路时回退拨款权重
  const coWeightsCache = new WeakMap();
  G.companyWeights = function (g, orgId) {
    if (!cfgOf()) return null;
    const [a, b] = G.ids, M = CM.Metro, R = CM.Companies;
    if (g && g.net && g.net.lines) {
      const ver = g.netVersion || 0;
      let rec = coWeightsCache.get(g.net);
      if (!rec || rec.ver !== ver || rec.comp !== g.compiled || rec.ids !== a + ',' + b) {
        const byOrg = new Map();
        const cSegs = g.compiled && g.compiled.segs;
        const addPts = function (co, pts) {
          let e = byOrg.get(co);
          if (!e) { e = { w: { [a]: 0, [b]: 0 }, tot: 0 }; byOrg.set(co, e); }
          const sw = weightsAt(g.city, pts);
          const va = n(sw[a]), vb = n(sw[b]);
          e.w[a] += va; e.w[b] += vb; e.tot += va + vb;
        };
        for (const sgId in g.net.segments) {
          const s = g.net.segments[sgId]; if (!s) continue;
          const L = g.net.lines[s.line]; if (!L || L.rail) continue;
          const ow = L.owner != null ? L.owner : (R ? R.lineCo(L) : 0);
          const lco = R ? R.lineCo(L) : ow;
          const cs = cSegs && cSegs.get(sgId);
          const pts = cs && cs.g && cs.g.pts ? cs.g.pts : (M && M.segGeom ? (M.segGeom(g.net, s, g.city) || {}).pts : null);
          if (!pts) continue;
          addPts(ow, pts);
          if (lco !== ow) addPts(lco, pts);
        }
        rec = { ver: ver, comp: g.compiled, ids: a + ',' + b, byOrg: byOrg };
        coWeightsCache.set(g.net, rec);
      }
      const hit = rec.byOrg.get(orgId);
      if (hit && hit.tot > 0) return { [a]: hit.w[a], [b]: hit.w[b] };
    }
    return G.grantWeights(g && g.clock ? g.clock.y : CFG.START.y);
  };
  // 跨城财政调剂（保留转出方至少 20% 流动性，总资金不变）
  G.transfer = function (g, fromId, toId, amount) {
    const E = g && g.econ, A = E && E.cityAccounts;
    if (!A || E.isFree()) return { ok: false, why: '仅经营挑战多城模式支持跨城调剂' };
    const ids = G.ids;
    if (ids.indexOf(fromId) < 0 || ids.indexOf(toId) < 0 || fromId === toId) return { ok: false, why: '请选择两座不同的城市' };
    G.align(E);
    const maxAmt = Math.floor(Math.max(0, n(A.cash[fromId])) * 0.8);
    amount = Math.round(Number(amount) || 0);
    if (!(amount > 0)) return { ok: false, why: '调剂金额必须大于 0' };
    if (amount > maxAmt) return { ok: false, why: G.names[fromId] + ' 最多可调剂 ' + U.fmtMoney(maxAmt) + '（须保留 20% 流动性）' };
    A.cash[fromId] -= amount;
    A.cash[toId] += amount;
    E.log('transfer', 0, 'gen', '跨城财政调剂：' + G.names[fromId] + ' → ' + G.names[toId] + ' ' + U.fmtMoney(amount), { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    return { ok: true, amount: amount, fromId: fromId, toId: toId };
  };
  const weightsAt = function (city, pts) {
    const [a, b] = G.ids, w = { [a]: 0, [b]: 0 };
    for (let k = 1; k < pts.length; k++) {
      const p0 = pts[k - 1], p1 = pts[k];
      w[G.cityAt(city, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2)] += U.dist(p0[0], p0[1], p1[0], p1[1]);
    }
    return w;
  };
  const shareOf = (w, id) => { const [a, b] = G.ids, tot = n(w[a]) + n(w[b]); return tot > 0 ? n(w[id]) / tot : 0.5; };
  // 按整条线路在各城辖区内的长度比例分摊该线路全部工程项（轨道、车站、改造），同城线路只记该城账户。
  G.building = function (g, ev, net) {
    if (!g.econ.cityAccounts) return null;
    const [a, b] = G.ids, out = { [a]: {}, [b]: {} }, seen = new Map(), lineCache = new Map(), M = CM.Metro;
    const rail = function (id) {
      if (seen.has(id)) return seen.get(id);
      const s = net.segments[id], w = s ? weightsAt(g.city, M.segGeom(net, s, g.city).pts) : null;
      seen.set(id, w); return w;
    };
    const lineW = function (lid) {
      if (lineCache.has(lid)) return lineCache.get(lid);
      const w = { [a]: 0, [b]: 0 }; let tot = 0;
      for (const s of M.lineSegs(net, lid)) {
        const sw = rail(s.id); if (!sw) continue;
        w[a] += n(sw[a]); w[b] += n(sw[b]); tot += n(sw[a]) + n(sw[b]);
      }
      const res = tot > 0 ? w : null;
      lineCache.set(lid, res);
      return res;
    };
    const lineB = function (lid) { const w = lineW(lid); return w ? shareOf(w, b) : null; };
    const mixB = function (lids) {
      const w = { [a]: 0, [b]: 0 }; let tot = 0;
      for (const lid of lids) {
        const lw = lineW(lid); if (!lw) continue;
        const s = n(lw[a]) + n(lw[b]); if (!(s > 0)) continue;
        w[a] += n(lw[a]); w[b] += n(lw[b]); tot += s;
      }
      return tot > 0 ? shareOf(w, b) : null;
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
        const ls = M.stationLines ? M.stationLines(net, ref) : [];
        if (ls.length === 1) return ls[0];
        if (ls.length > 1) return ls;
      }
      return null;
    };
    for (const item of ev.items) {
      const endpoints = (net.links && typeof item.ref === 'string' && item.ref.startsWith('k:')) ? net.links[item.ref.slice(2)] : null;
      const st = net.stations[item.ref];
      let bShare = null;
      const lo = lineOfItem(item);
      if (Array.isArray(lo)) bShare = mixB(lo);
      else if (lo) bShare = lineB(lo);
      if (bShare == null && endpoints && item.ref.startsWith('k:')) {
        bShare = (+(owner(g, net.stations[endpoints.a]) === b) + (+(owner(g, net.stations[endpoints.b]) === b))) / 2;
      }
      if (bShare == null && st) bShare = +(owner(g, st) === b);
      if (item.trackShares?.length) {
        let sum = 0, total = 0;
        for (const [id, d] of item.trackShares) { const w = rail(id); if (w && d > 0) { sum += shareOf(w, b) * d; total += d; } }
        if (total) bShare = sum / total;
      }
      if (bShare == null) bShare = +(g.econ.cityAccounts.active === b);
      const partB = item.amount * bShare;
      out[b][item.kind] = n(out[b][item.kind]) + partB;
      out[a][item.kind] = n(out[a][item.kind]) + item.amount - partB;
    }
    return out;
  };

  // ---------------- 双城建设草案分城花费统计与 UI 构件 ----------------
  G.draftSplit = function (g, ev, net) {
    const A = g && g.econ && g.econ.cityAccounts;
    if (!A || !ev) return null;
    G.align(g.econ);
    const targetNet = net || (g.draft && g.draft.net) || g.net;
    const acc = G.building(g, ev, targetNet);
    if (!acc) return null;
    const free = g.econ.isFree && g.econ.isFree();
    const names = G.names || {};
    return G.ids.map(function (id) {
      const byKind = acc[id] || {};
      let cost = 0;
      for (const k in byKind) cost += n(byKind[k]);
      const cash = n(A.cash[id]), capital = n(A.capital[id]);
      const avail = Math.max(0, cash) + capital;
      return {
        id: id,
        name: names[id] || id,
        cost: cost,
        cash: cash,
        capital: capital,
        avail: avail,
        ok: free || cost <= 0.01 || cost <= avail + 0.01,
        byKind: byKind,
      };
    });
  };
  G.draftSplitText = function (g, ev, net) {
    const rows = G.draftSplit(g, ev, net);
    if (!rows || !rows.length) return '';
    const live = rows.filter(function (r) { return r.cost > 0.5; });
    if (!live.length) return '';
    return live.map(function (r) { return r.name + ' ' + U.fmtMoney(r.cost); }).join(' · ');
  };
  G.draftChip = function (g, ev, net) {
    const rows = G.draftSplit(g, ev, net);
    if (!rows || !rows.length) return null;
    const tot = rows.reduce(function (s, r) { return s + r.cost; }, 0);
    if (tot <= 0.5) return null;
    const h = U.h;
    const tip = rows.map(function (r) {
      return r.name + '：花费 ' + U.fmtMoney(r.cost) + '（可用 ' + U.fmtMoney(r.avail) + (r.ok ? '' : '，资金不足') + '）';
    }).join('；');
    const children = ['（'];
    rows.forEach(function (r, idx) {
      if (idx > 0) children.push(' · ');
      children.push(h('span', { class: r.ok ? '' : 'bad' }, r.name + ' ' + U.fmtMoney(r.cost)));
    });
    children.push('）');
    return h('span', {
      class: 'muted small',
      style: { marginLeft: '6px', display: 'inline-flex', gap: '2px', alignItems: 'center' },
      'data-tip': tip,
    }, children);
  };
  G.draftSection = function (g, ev, net) {
    if (!ev || !ev.changed) return null;
    const rows = G.draftSplit(g, ev, net);
    if (!rows || !rows.length) return null;
    const h = U.h;
    const free = g.econ.isFree && g.econ.isFree();
    const anyShort = rows.some(function (r) { return !r.ok; });
    const box = h('div', { class: 'callout ' + (anyShort ? 'bad' : 'info'), style: { marginBottom: '10px' } });
    box.appendChild(h('div', { class: 'row between', style: { fontWeight: 600, marginBottom: '4px' } },
      h('span', null, ((G.ids && G.ids.length > 2) ? '多城' : '双城') + '建设费用分摊'),
      h('span', { class: 'num' }, '合计 ' + U.fmtMoney(ev.total))));
    for (const r of rows) {
      const rightTxt = '花费 ' + U.fmtMoney(r.cost) + (free ? '' : (' · 可用 ' + U.fmtMoney(r.avail) + (r.ok ? '' : '（差 ' + U.fmtMoney(r.cost - r.avail) + '）')));
      box.appendChild(h('div', { class: 'chg small' },
        h('b', null, r.name),
        h('span', { class: 'num ' + (r.ok ? '' : 'bad') }, rightTxt)));
    }
    return box;
  };

  const trafficCache = new WeakMap();
  G.trafficWeights = function (g, dt) {
    const model = g.model, net = model.net, C = g.compiled, per = model.resultsFor(dt)?.per;
    if (!net || !C || !per) return null;
    const first = per[0], hit = trafficCache.get(first);
    if (hit && hit.net === net) return hit;
    const [a, b] = G.ids, fare = { [a]: 0, [b]: 0 }, ops = { [a]: 0, [b]: 0 };
    const byRoute = C.routes.map(r => r.legLenM.map((_, k) => shareOf(weightsAt(g.city, r.pts.slice(r.stopPt[k], r.stopPt[k + 1] + 1)), b)));
    const fleet = model.fleetOf ? model.fleetOf(net) : null;
    for (let p = 0; p < per.length; p++) {
      const P = per[p], h = model.pHours[p], passengerHours = h * (p === 3 ? 0.9 : 1), serviceHours = p === 3 ? 5 : h;
      for (let e = 0; e < net.nE; e++) {
        if (net.eType[e] !== 2) continue;
        const r = net.eRoute[e], f = byRoute[r]?.[net.eLeg[e]] ?? 0.5;
        const km = net.eKm[e], riders = n(P.load?.[e]), rate = CM.Model.dirFreq(P, net, r, net.eDir[e]);
        const pkm = km * passengerHours * riders;
        fare[a] += pkm * (1 - f); fare[b] += pkm * f;
        const train = fleet?.[r], stock = train?.cars || C.routes[r].cars;
        const cost = km * serviceHours * rate * stock * (train?.opsF ?? 1) * CFG.ops.carKmCost;
        ops[a] += cost * (1 - f); ops[b] += cost * f;
      }
    }
    const lnet = C.net;
    for (const s of C.stations) {
      const base = CM.Metro && CM.Metro.stationOpsBase ? CM.Metro.stationOpsBase(lnet, s) : (CFG.ops.stationDaily[s.size] || 0);
      ops[owner(g, s)] += base;
    }
    if (lnet && lnet.links && CM.Metro && CM.Metro.linkOps) {
      for (const id in lnet.links) {
        const L = lnet.links[id]; if (!L) continue;
        const half = CM.Metro.linkOps(lnet, L) / 2;
        ops[owner(g, lnet.stations[L.a])] += half;
        ops[owner(g, lnet.stations[L.b])] += half;
      }
    }
    const row = { net, fare, ops };
    if (first) trafficCache.set(first, row);
    return row;
  };
})(window.CM);
