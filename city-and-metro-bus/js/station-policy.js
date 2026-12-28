'use strict';
// 车站建设标准与安检管理（移植自 Starry 2.4.1，纯经济参数化简化版，不依赖 3D 车站设计器）。
// 支持按地区默认开关：粤港澳大湾区（gba*）默认「仅内地」开启（港澳免安检），澳门—珠海（mz）默认「仅珠海」开启，
// 内地单城/多城地图默认全网开启，其余城市默认关闭；公交站与国铁站自动排除。
(function (CM) {
  const P = CM.StationPolicy = {};
  const MAINLAND = new Set([
    'gz', 'gf', 'gffs', 'hz', 'wh', 'nj', 'njall', 'cd', 'sh', 'bj', 'sz', 'tj', 'qd', 'su', 'nb', 'xa', 'cq',
    'ms', 'hx', 'mshx', 'msnj', 'wu', 'wutl', 'cz', 'czc',
  ]);
  const isGba = id => /^gba(\d+)?$/.test(id || '');
  const isMz = id => id === 'mz';
  const hasSubScope = id => isMz(id) || isGba(id);
  const tier = (v, d = 1) => Number.isInteger(v) && v >= 0 && v <= 2 ? v : d;
  const defaultScope = id => hasSubScope(id) ? 2 : +MAINLAND.has((id || '').replace(/\d+$/, ''));

  P.defaults = id => ({
    scope: defaultScope(id),
    machines: 1,
    staff: 1,
    strict: 1,
    screen: 2,
    gates: 1,
    vertical: 1,
    lift: true,
    alert: true,
    auto: false,
  });

  P.init = (g, raw) => {
    const s = P.defaults(g.mapId);
    if (Number.isInteger(raw?.reminded)) s.reminded = raw.reminded;
    if (raw) for (const key of Object.keys(s)) {
      if (typeof s[key] === 'boolean') {
        if (typeof raw[key] === 'boolean') s[key] = raw[key];
      } else {
        s[key] = tier(raw[key], s[key]);
      }
    }
    if (s.scope === 2 && !hasSubScope(g.mapId)) s.scope = 1;
    g.stationPolicy = s;
    if (g.city) g.city.stationPolicy = s;
    if (g.econ) g.econ.stationPolicy = s;
    return s;
  };

  P.hasSubScope = hasSubScope;
  P.subScopeLabel = id => isGba(id) ? '仅内地' : (isMz(id) ? '仅珠海' : '分区');

  P.security = s => {
    if (!s || !s.scope) return null;
    const pressure = [0.6, 1, 1.5][s.strict] / Math.sqrt([0.64, 1, 1.44][s.machines] * [0.64, 1, 1.44][s.staff]);
    return {
      scope: s.scope,
      loss: 0.18 * pressure,
      sec: Math.round(24 * pressure),
      equipment: [0.025, 0.05, 0.085][s.machines],
      labor: [0.055, 0.10, 0.16][s.staff],
    };
  };

  P.applies = (q, C, i, city) => {
    if (!q || !C || !C.stations || !C.stations[i]) return false;
    const st = C.stations[i];
    if (st.rail || st.v || st.portal) return false;
    if (CM.Metro && CM.Metro.isBusStation && C.net && CM.Metro.isBusStation(C.net, st.id, st)) return false;
    if (q.scope === 1) return true;
    // scope === 2：分区开启（珠海 / 大湾区内地）
    if (C.stJ && CM.Juris && CM.Juris.index) return C.stJ[i] === CM.Juris.index('zh');
    if (CM.Guangfo && CM.Guangfo.cityAt && city && isGba(CM.mapId || (CM.game && CM.game.mapId))) {
      const cid = CM.Guangfo.cityAt(city, st.x, st.y);
      return cid === 'gd' || cid === 'sz';
    }
    return false;
  };

  P.caption = (s, mapId) => {
    if (!s || !s.scope) return '已关闭';
    if (s.scope === 2) return P.subScopeLabel(mapId || (CM.game && CM.game.mapId));
    return '已开启';
  };

  P.month = (g, s) => {
    const q = P.security(s), C = g && g.compiled;
    if (!q || !C || !g.econ) return [0, 0];
    let base = 0;
    const y = g.clock ? g.clock.y : CM.CFG.START.y;
    const m = g.clock ? g.clock.m : 1;
    C.stations.forEach((st, i) => {
      if (P.applies(q, C, i, g.city)) {
        const jurK = C.stJ && CM.Juris && CM.Juris.opsK ? CM.Juris.opsK(C.stJ[i], y) : 1;
        base += (CM.CFG.ops.stationDaily[st.size] || 0) * jurK;
      }
    });
    base *= g.econ.opsIndex(y) * CM.U.daysInMonth(y, m);
    return [base * q.equipment, base * q.labor];
  };
})(window.CM);

(function (CM) {
  const P = CM.StationPolicy;
  const sizeIdx = st => ['S', 'M', 'L', 'XL'].indexOf(st && st.size);

  P.eligible = (st, net) => {
    if (!st || st.v || st.rail || st.portal || sizeIdx(st) < 0) return false;
    if (net && CM.Metro && CM.Metro.isBusStation && CM.Metro.isBusStation(net, st.id, st)) return false;
    return true;
  };

  P.available = y => y >= 2000 ? 2 : (y >= 1980 ? 1 : 0);
  P.kit = (s, y) => ({ g: s.gates, v: s.vertical, l: +!!s.lift, d: Math.min(s.screen, P.available(y)) });

  P.fill = (g, net) => {
    if (!g || !g.stationPolicy || !net || !net.stations) return;
    const y = g.clock ? g.clock.y : CM.CFG.START.y;
    for (const st of Object.values(net.stations)) {
      if ((!g.net || !g.net.stations || !g.net.stations[st.id]) && !st.equipment && P.eligible(st, net)) {
        st.equipment = P.kit(g.stationPolicy, y);
      }
    }
  };

  P.stats = st => {
    const i = Math.max(0, sizeIdx(st));
    const k = (st && st.equipment) || { g: 1, v: 1, l: 1, d: 0 };
    const gates = ([[1, 2, 4, 8], [2, 4, 8, 16], [4, 8, 16, 32]][k.g] || [2, 4, 8, 16])[i] || 2;
    const n = [1, 2, 3, 6][i] || 1;
    const stairs = k.v === 0 ? 2 * n : n;
    const escalators = k.v * n;
    const exits = [2, 2, 4, 6][i];
    const shaft = stairs * 10500 + escalators * 13500 + (k.l ? 1800 : 0);
    return {
      gates, stairs, escalators, exits, shaft,
      gateCap: Math.min(gates * 9000, exits * 27000, shaft),
      screen: [1, 1.03, 1.05][k.d] || 1,
    };
  };

  P.cost = (st, old, y) => {
    const a = P.stats(st);
    const b = P.stats(Object.assign({}, st, { equipment: old && old.equipment }));
    const k = st.equipment || { g: 1, v: 1, l: 1, d: 0 };
    const o = old && old.equipment;
    const diff = (x, z) => Math.max(0, x - z);
    const rates = [0, 0.0036, 0.006];
    const extra = diff(a.gates, b.gates) * 0.001 +
      diff(a.escalators, b.escalators) * 0.003 +
      diff(k.l, o && o.l != null ? o.l : 1) * 0.004 +
      diff(rates[k.d] || 0, rates[(o && o.d) || 0] || 0);
    return extra * CM.Metro.stationCost(st.type, 'M', y) * (old ? (CM.CFG.cost.upgradeFactor || 1) : 1);
  };

  P.upkeep = st => {
    if (!st || !st.equipment) return 0;
    const a = P.stats(st), k = st.equipment;
    return (a.gates * 0.001 + a.stairs * 0.0018 + a.escalators * 0.003 + (k.l ? 0.004 : 0) + ([0, 0.0036, 0.006][k.d] || 0)) *
      (CM.CFG.ops.stationDaily.M || 1) * 0.65;
  };

  P.accessible = st => {
    if (!st) return false;
    return !!(st.equipment && st.equipment.l) || st.type === 'surface';
  };

  P.applyAll = (g, std) => {
    if (!g || !g.net || !g.net.stations || !g.econ) return { ok: false, why: '无法应用' };
    const s = Object.assign(P.init(g, g.stationPolicy), std || {});
    const target = P.kit(s, g.clock.y);
    let cost = 0; const updates = [];
    for (const st of Object.values(g.net.stations)) {
      if (!P.eligible(st, g.net)) continue;
      const cur = st.equipment || { g: 1, v: 1, l: 1, d: 0 };
      const next = {
        g: Math.max(cur.g || 0, target.g),
        v: Math.max(cur.v || 0, target.v),
        l: cur.l || target.l ? 1 : 0,
        d: Math.max(cur.d || 0, target.d),
      };
      if (next.g === cur.g && next.v === cur.v && next.l === cur.l && next.d === cur.d) continue;
      const c = P.cost(Object.assign({}, st, { equipment: next }), st, g.clock.y);
      if (c > 0) { cost += c; updates.push([st, next]); }
    }
    if (!updates.length) return { ok: true, count: 0, cost: 0 };
    if (!g.econ.canAffordBuild(cost)) return { ok: false, why: '建设资金不足，需要 ' + CM.U.fmtMoney(cost), cost };
    g.econ.spendBuild({ upgrade: cost }, '批量改造车站建设标准（' + updates.length + ' 站）', g.clock);
    for (const [st, next] of updates) st.equipment = next;
    g.netVersion++; g.opsVersion++; g.touch();
    if (g.model && g.model.wake) g.model.wake(2);
    return { ok: true, count: updates.length, cost };
  };

  P.review = g => {
    const s = g && g.stationPolicy, C = g && g.compiled, peak = g && g.model && g.model.stDaily && g.model.stDaily.gate;
    if (!s || !C || !peak || (!s.alert && !s.auto)) return;
    let count = 0, paid = 0;
    C.stations.forEach((x, i) => {
      const st = g.net && g.net.stations && g.net.stations[x.id];
      if (!P.eligible(st, g.net) || !st.equipment || st.equipment.g >= 2) return;
      const a = P.stats(st), need = peak[i];
      if (!(need > 0.85 * a.gates * 9000) || a.gates * 9000 >= Math.min(a.exits * 27000, a.shaft, CM.CFG.metro.stationCap[st.size])) return;
      count++;
      if (!s.auto || g.draft || g.econ.cityAccounts || g.mapId === 'be' || C.stJ) return;
      const k = Object.assign({}, st.equipment, { g: st.equipment.g + 1 });
      const cost = P.cost(Object.assign({}, st, { equipment: k }), st, g.clock.y);
      if (!(cost > 0) || !g.econ.canAffordBuild(cost)) return;
      g.econ.spendBuild({ upgrade: cost }, '自动增设闸机', g.clock);
      st.equipment = k; paid++;
    });
    if (paid) {
      g.netVersion++; g.opsVersion++; g.touch();
      if (g.logEvent) g.logEvent({ tag: '经营', title: '自动增设闸机', desc: paid + ' 座车站已扩容' });
    }
    if (count > paid && s.alert && g.ym() - (s.reminded == null ? -100 : s.reminded) > 2) {
      s.reminded = g.ym();
      if (g.emit) g.emit('toast', { kind: 'info', text: (count - paid) + ' 座车站闸机繁忙，可在地铁芯 → 车站管理 → 建设标准扩容' });
    }
  };
})(window.CM);
