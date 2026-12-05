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
  const empty = (y, m) => ({ y, m, grant: 0, fare: 0, ops: 0, build: 0, reward: 0, commerce: 0, todCost: 0, debt: 0 });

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
        for (const key of ['grant', 'fare', 'ops', 'reward', 'commerce', 'todCost']) row[key] = n(e.cur[key]) * share;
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
  G.cityAt = function (city, x, y) {
    const [a, b] = G.ids;
    return city && Number.isFinite(x) && Number.isFinite(y) && city.regionAt(x, y)?.account === b ? b : a;
  };
  // ---------------- 双城切换（v4.0） ----------------
  // 单图双账模式下「切换城市」= 融资账户切到该城 + 镜头飞到该城片区，当前城市随存档保存。
  // 与美国原版 twin（两张地图、共享存档、闲置期补算）不同：这里两市共用一张连续底图与一套线网，
  // 所以不需要跨图补算，切换只影响账户与视角，不会中断时间。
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
      const rg = city.regions[k]; if (!rg) continue;
      // 与 cityAt 同一口径：没有 account 的片区属于第一座城市（广佛图只给佛山片标了 account）
      const acc = rg.account || G.ids[0];
      if (acc !== id) continue;
      sx += (c % W) + 0.5; sy += ((c / W) | 0) + 0.5; n++;
    }
    return n ? { x: sx / n, y: sy / n, n: n } : null;
  };
  G.switchTo = function (g, ui, id) {
    const A = g && g.econ && g.econ.cityAccounts, c = cfgOf();
    if (!A || !c || c.ids.indexOf(id) < 0) return false;
    if (A.active === id) return false;
    A.active = id;
    if (g.touch) g.touch();
    const cen = G.centerOf(g, id);
    if (cen && CM.R && CM.R.flyTo) {
      const z = CM.R.cam && CM.R.cam.zoom ? Math.max(13, CM.R.cam.zoom) : 14;
      CM.R.flyTo(cen.x, cen.y, z);
    }
    if (ui) {
      if (ui.markUnsaved) ui.markUnsaved();
      if (ui.toast) ui.toast('已切换到「' + (c.names[id] || id) + '」· 融资账户、拨款与票款按该城结算', 'good');
      if (ui.rerenderPage) ui.rerenderPage(); else if (ui.renderPage) ui.renderPage(false);
    }
    return true;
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
      if (Object.hasOwn(A.cur[id], key)) A.cur[id][key] += part;
      if (!e.isFree()) A.cash[id] += income ? part : -part;
    }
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
  G.building = function (g, ev, net) {
    if (!g.econ.cityAccounts) return null;
    const [a, b] = G.ids, out = { [a]: {}, [b]: {} }, seen = new Map(), M = CM.Metro;
    const rail = function (id) {
      if (seen.has(id)) return seen.get(id);
      const s = net.segments[id], w = s ? weightsAt(g.city, M.segGeom(net, s, g.city).pts) : null;
      seen.set(id, w); return w;
    };
    for (const item of ev.items) {
      const endpoints = net.links?.[item.ref?.slice(2)];
      const st = net.stations[item.ref], R = rail(item.ref);
      let bShare = R ? shareOf(R, b) : st ? +(owner(g, st) === b) : +(g.econ.cityAccounts.active === b);
      if (endpoints && item.ref.startsWith('k:')) bShare = (+(owner(g, net.stations[endpoints.a]) === b) + +(owner(g, net.stations[endpoints.b]) === b)) / 2;
      if (item.trackShares?.length) {
        let sum = 0, total = 0;
        for (const [id, d] of item.trackShares) { const w = rail(id); if (w && d > 0) { sum += shareOf(w, b) * d; total += d; } }
        if (total) bShare = sum / total;
      } else if (item.line || net.lines[item.ref]) {
        const w = { [a]: 0, [b]: 0 };
        for (const s of M.lineSegs(net, item.line || item.ref)) { const sw = rail(s.id); if (sw) { w[a] += sw[a]; w[b] += sw[b]; } }
        if (w[a] + w[b]) bShare = shareOf(w, b);
      }
      const partB = item.amount * bShare;
      out[b][item.kind] = n(out[b][item.kind]) + partB;
      out[a][item.kind] = n(out[a][item.kind]) + item.amount - partB;
    }
    return out;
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
