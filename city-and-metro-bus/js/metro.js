'use strict';
// 地铁网络：数据结构、编辑操作、几何、线路形态、合法性检查与费用计算、编译为运营结构
(function (CM) {
  const U = CM.U, CFG = CM.CFG, D = CM.DATA, LU = CM.LU;
  const M = {};
  const STEP = 0.12;

  M.empty = function () {
    const net = { stations: {}, segments: {}, lines: {}, nextId: 1 };
    if (D.stationNameRepair) net.stationNameRevision = D.stationNameRepair.revision;
    return net;
  };
  M.clone = function (n) { return JSON.parse(JSON.stringify(n)); };
  M.clone = function (n) { return JSON.parse(JSON.stringify(n)); };
  M.newId = function (net, p) { return p + (net.nextId++); };
  M.idNum = function (id) { return parseInt(id.slice(1), 10); };
  M.sortIds = function (ids) { return ids.sort(function (a, b) { return M.idNum(a) - M.idNum(b); }); };
  M.typeH = function (type) { return CFG.metro.height[type] || 0; };

  // ---------------- 几何 ----------------
  const geomCache = new Map();
  // 玩家可编辑的控制点：起点站、转弯点、终点站
  M.userControl = function (net, seg) {
    const A = net.stations[seg.a], B = net.stations[seg.b];
    return [[A.x, A.y]].concat(seg.pts || [], [[B.x, B.y]]);
  };
  // 段落在车站一侧的相邻控制点
  M.adjCtrl = function (net, seg, sid) {
    const pts = seg.pts || [];
    if (seg.a === sid) return pts.length ? pts[0] : [net.stations[seg.b].x, net.stations[seg.b].y];
    return pts.length ? pts[pts.length - 1] : [net.stations[seg.a].x, net.stations[seg.a].y];
  };
  // 车站 → 相连区段、线路 → 区段与线路走向的索引（v2.3 高密度线网性能，v2.6 加线路）：整网批量计算（合法性检查、编译、线路图与管理界面）期间临时建立，
  // 查询不必遍历全网（数百座车站时检查从 O(区段²) 降为 O(区段)）。只用于不修改线网的计算，结束即丢弃
  const segIdx = new Map(), NO_SEGS = [];
  M.withSegIndex = function (nets, fn) {
    const added = [];
    for (const net of nets) if (net && !segIdx.has(net)) {
      const at = new Map(), byLine = new Map(), put = function (sid, s) { let l = at.get(sid); if (!l) at.set(sid, l = []); l.push(s); };
      for (const id in net.segments) {
        const s = net.segments[id]; put(s.a, s); if (s.b !== s.a) put(s.b, s);
        let l = byLine.get(s.line); if (!l) byLine.set(s.line, l = []); l.push(s);
      }
      segIdx.set(net, { at: at, byLine: byLine, topo: new Map() }); added.push(net);
    }
    try { return fn(); } finally { for (const n of added) segIdx.delete(n); }
  };
  M.segsAt = function (net, sid) { const m = segIdx.get(net); return m ? (m.at.get(sid) || NO_SEGS) : null; };
  // 同一线路在车站处的连续方向：取本段方向与“最顺直”的另一段方向的角平分线，使线路平顺穿过车站。
  // 玩家设定了本线站台方向（pd[线路]，弧度，v2.1）时按设定方向，朝向本段一侧
  M.stationTangent = function (net, seg, sid) {
    const S = net.stations[sid];
    const own = M.adjCtrl(net, seg, sid);
    let dx = own[0] - S.x, dy = own[1] - S.y;
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const pd = S.pd && S.pd[seg.line];
    const near = M.segsAt(net, sid), cand = near || net.segments;
    if (pd != null && isFinite(pd)) {
      const c = Math.cos(pd), s = Math.sin(pd), md = c * dx + s * dy;
      let sg = md >= 0 ? 1 : -1;
      // 本站只有另一段同线区段时，两段要从站台两端分别出去（v2.6.1）：转向超过 90° 时按方向判断会选到同一端，新线会沿着旧线折返。与站台夹角大的一段让到另一端
      let other = null, n = 0;
      for (const id in cand) { const o = cand[id]; if (o !== seg && o.line === seg.line && (o.a === sid || o.b === sid)) { other = o; n++; } }
      if (n === 1) {
        const p = M.adjCtrl(net, other, sid), ol = Math.hypot(p[0] - S.x, p[1] - S.y) || 1, od = (c * (p[0] - S.x) + s * (p[1] - S.y)) / ol;
        if ((od >= 0) === (md >= 0) && (Math.abs(md) < Math.abs(od) || (Math.abs(md) === Math.abs(od) && String(seg.id) > String(other.id)))) sg = -sg;
      }
      return [c * sg, s * sg];
    }
    let best = null, bestDot = 2;
    for (const id in cand) {
      const o = cand[id];
      if (o === seg || o.line !== seg.line || (o.a !== sid && o.b !== sid)) continue;
      const p = M.adjCtrl(net, o, sid);
      let ox = p[0] - S.x, oy = p[1] - S.y;
      const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
      const dot = dx * ox + dy * oy;
      if (dot < bestDot) { bestDot = dot; best = [ox, oy]; }
    }
    if (!best) return [dx, dy];
    let tx = dx - best[0], ty = dy - best[1];
    const tl = Math.hypot(tx, ty);
    if (tl < 1e-6) return [dx, dy];
    return [tx / tl, ty / tl];
  };
  // 几何控制点：在两端车站加入站台直线段，并与相邻区段保持切线连续
  M.segControl = function (net, seg) {
    const user = M.userControl(net, seg);
    let len = 0; for (let i = 0; i + 1 < user.length; i++) len += U.dist(user[i][0], user[i][1], user[i + 1][0], user[i + 1][1]);
    const Lp = Math.min(CFG.metro.platformHalfM / CFG.CELL_M, len / 4);
    if (Lp < 0.02) return user;
    // 虚拟节点没有站台：只留约 15 m 的切线段，线路沿两侧区段的角平分线平顺穿过节点
    const LpA = M.isVirt(net.stations[seg.a]) ? Math.min(0.06, len / 4) : Lp, LpB = M.isVirt(net.stations[seg.b]) ? Math.min(0.06, len / 4) : Lp;
    const A = user[0], B = user[user.length - 1];
    const tA = M.stationTangent(net, seg, seg.a), tB = M.stationTangent(net, seg, seg.b);
    const ctrl = [A, [A[0] + tA[0] * LpA, A[1] + tA[1] * LpA]].concat(seg.pts || [], [[B[0] + tB[0] * LpB, B[1] + tB[1] * LpB], B]);
    ctrl.plat = true;
    if (seg.curve === 'smooth') ctrl.smooth = true;
    else if (seg.curve === 'arc') ctrl.arc = true;
    return ctrl;
  };
  // 平滑曲线（v2.1 玩家反馈）：转弯点作为控制柄（夹紧的均匀三次 B 样条），曲线不必逐点穿过转弯点，一个控制柄即可画出圆顺的大半径弯道；
  // 站台两端仍为直线段，曲线在站台末端与站台方向相切。返回的采样点带 spanStart（各控制点对应的采样序号，供插站时划分转弯点）
  function bsplineAt(Q, u) {
    const m = Q.length, p = 3, nk = m - 3;
    const knot = function (i) { return i <= 3 ? 0 : (i >= m ? nk : i - 3); };
    const k = Math.min(Math.floor(u), nk - 1) + 3;
    const d = [];
    for (let j = 0; j <= p; j++) d.push([Q[j + k - p][0], Q[j + k - p][1]]);
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const i = j + k - p, den = knot(i + p - r + 1) - knot(i), a = den > 0 ? (u - knot(i)) / den : 0;
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1]];
    }
    return d[p];
  }
  function splineCurve(ctrl, plat, step) {
    const n = ctrl.length;
    if (n < 2) return ctrl.map(function (p) { return [p[0], p[1]]; });
    const unit = function (x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const i0 = plat ? 1 : 0, i1 = plat ? n - 2 : n - 1, P0 = ctrl[i0], P1 = ctrl[i1], inner = ctrl.slice(i0 + 1, i1);
    const first = inner.length ? inner[0] : P1, last = inner.length ? inner[inner.length - 1] : P0;
    const t0 = plat ? unit(P0[0] - ctrl[0][0], P0[1] - ctrl[0][1]) : unit(first[0] - P0[0], first[1] - P0[1]);
    const t1 = plat ? unit(ctrl[n - 1][0] - P1[0], ctrl[n - 1][1] - P1[1]) : unit(P1[0] - last[0], P1[1] - last[1]);
    const k0 = 0.4 * U.dist(P0[0], P0[1], first[0], first[1]), k1 = 0.4 * U.dist(P1[0], P1[1], last[0], last[1]);
    const Q = [P0, [P0[0] + t0[0] * k0, P0[1] + t0[1] * k0]].concat(inner, [[P1[0] - t1[0] * k1, P1[1] - t1[1] * k1], P1]);
    let lq = 0; for (let i = 0; i + 1 < Q.length; i++) lq += U.dist(Q[i][0], Q[i][1], Q[i + 1][0], Q[i + 1][1]);
    const N = Math.max(8, Math.ceil(lq / step * 1.3)), nk = Q.length - 3, out = [], spanStart = [];
    const straight = function (a, b, last) { const k = Math.max(1, Math.ceil(U.dist(a[0], a[1], b[0], b[1]) / step)); for (let j = 0; j < k + (last ? 1 : 0); j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); };
    if (plat) { spanStart.push(0); straight(ctrl[0], P0, false); }
    const base = out.length;
    for (let j = 0; j <= N; j++) out.push(bsplineAt(Q, nk * j / N));
    // 控制点 ↔ 采样序号：曲线端点；转弯点取 Greville 横坐标（单调，用于判断插站位置在转弯点之前还是之后）
    const greville = function (i) { const kn = function (q) { return q <= 3 ? 0 : (q >= Q.length ? nk : q - 3); }; return (kn(i + 1) + kn(i + 2) + kn(i + 3)) / 3; };
    spanStart.push(base);
    for (let j = 0; j < inner.length; j++) spanStart.push(base + Math.round(greville(j + 2) / nk * N));
    spanStart.push(base + N);
    if (plat) { out.pop(); straight(P1, ctrl[n - 1], true); spanStart.push(out.length - 1); }
    out.spanStart = spanStart;
    return out;
  }
  M.splineCurve = splineCurve;
  // 轨道曲线：分段三次 Hermite，切线取相邻弦方向的角平分线、长度按弦长缩放（间距不均也不会打结）；
  // 有站台时首末两段为直线，且站台端点切线与站台方向一致（线路平顺地进出车站）
  function trackCurve(ctrl, plat, step) {
    const n = ctrl.length;
    if (n < 2) return ctrl.map(function (p) { return [p[0], p[1]]; });
    const unit = function (x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const dir = function (i) { return unit(ctrl[i + 1][0] - ctrl[i][0], ctrl[i + 1][1] - ctrl[i][1]); };
    const T = [];
    for (let i = 0; i < n; i++) {
      if (i === 0) T.push(dir(0));
      else if (i === n - 1) T.push(dir(n - 2));
      else if (plat && i === 1) T.push(dir(0));
      else if (plat && i === n - 2) T.push(dir(n - 2));
      else { const a = dir(i - 1), b = dir(i); const t = unit(a[0] + b[0], a[1] + b[1]); T.push(t); }
    }
    const out = [];
    for (let i = 0; i + 1 < n; i++) {
      const p1 = ctrl[i], p2 = ctrl[i + 1];
      const L = U.dist(p1[0], p1[1], p2[0], p2[1]);
      const k = Math.max(1, Math.ceil(L / step));
      const straight = n === 2 || (plat && (i === 0 || i === n - 2));
      const m0x = T[i][0] * L, m0y = T[i][1] * L, m1x = T[i + 1][0] * L, m1y = T[i + 1][1] * L;
      for (let j = 0; j < k; j++) {
        const t = j / k;
        if (j === 0) { out.push([p1[0], p1[1]]); continue; }
        if (straight) { out.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]); continue; }
        const t2 = t * t, t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        out.push([h00 * p1[0] + h10 * m0x + h01 * p2[0] + h11 * m1x, h00 * p1[1] + h10 * m0y + h01 * p2[1] + h11 * m1y]);
      }
    }
    out.push([ctrl[n - 1][0], ctrl[n - 1][1]]);
    return out;
  }
  M.trackCurve = trackCurve;
  // 圆弧线形（v2.6.1 玩家反馈：曲线容易冲突、很难调整）：轨道只由直线和圆弧组成，转弯点是相邻两段直线的交点，曲线切过它而不穿过它，半径自动取放得下的最大值；
  // 没有转弯点时用两段相切的圆弧连接两端站台。同样的车站和转弯点，半径约为原来的 1.2–3 倍（实测：三站转向 1.2–1.6 倍，单个转弯点 2.2–3 倍）。返回的采样点带 spanStart 与 arcs（各段圆弧的中点与半径）
  const arcUnit = function (x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  const arcLine = function (out, A, B, step) { const L = U.dist(A[0], A[1], B[0], B[1]); if (L < 1e-6) return; const k = Math.max(1, Math.ceil(L / step)); for (let j = 1; j <= k; j++) out.push([A[0] + (B[0] - A[0]) * j / k, A[1] + (B[1] - A[1]) * j / k]); };
  // 从 A 沿切线 tA 走圆弧到 B，返回终点切线
  function arcTo(out, A, tA, B, step, arcs) {
    const cx = B[0] - A[0], cy = B[1] - A[1], c2 = cx * cx + cy * cy;
    if (c2 < 1e-12) return tA;
    const cr = tA[0] * cy - tA[1] * cx, dot = tA[0] * cx + tA[1] * cy, L = Math.sqrt(c2);
    if (Math.abs(cr) < 1e-4 * L) { arcLine(out, A, B, step); return arcUnit(cx, cy); }
    const R = c2 / (2 * Math.abs(cr)), sg = cr > 0 ? 1 : -1, ox = A[0] - tA[1] * sg * R, oy = A[1] + tA[0] * sg * R;
    const sweep = 2 * Math.atan2(Math.abs(cr), dot), k = Math.max(2, Math.ceil(R * sweep / step)), a0 = Math.atan2(A[1] - oy, A[0] - ox);
    for (let j = 1; j <= k; j++) { const a = a0 + sg * sweep * j / k; out.push([ox + R * Math.cos(a), oy + R * Math.sin(a)]); }
    if (arcs) { const am = a0 + sg * sweep / 2; arcs.push({ x: ox + R * Math.cos(am), y: oy + R * Math.sin(am), r: R }); }
    const ae = a0 + sg * sweep;
    return [-Math.sin(ae) * sg, Math.cos(ae) * sg];
  }
  // 两段相切的圆弧连接两个位姿，取两段中较小半径最大的方案；放不下时返回 null
  function biarc(Ps, ts, Pe, te) {
    const vx = Pe[0] - Ps[0], vy = Pe[1] - Ps[1], v2 = vx * vx + vy * vy, L = Math.sqrt(v2);
    if (L < 1e-6) return null;
    const dts = vx * ts[0] + vy * ts[1], dte = vx * te[0] + vy * te[1], tt = ts[0] * te[0] + ts[1] * te[1];
    const ang = function (a, b) { return Math.atan2(Math.abs(a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1]); };
    let best = null;
    const tryD = function (d1) {
      const den = 2 * (dte + d1 * (1 - tt)); if (Math.abs(den) < 1e-9) return;
      const d2 = (v2 - 2 * d1 * dts) / den; if (!(d2 > 1e-4)) return;
      const ux = vx - d1 * ts[0] - d2 * te[0], uy = vy - d1 * ts[1] - d2 * te[1], ul = Math.hypot(ux, uy); if (ul < 1e-6) return;
      const a = [ux / ul, uy / ul], th1 = ang(ts, a), th2 = ang(a, te); if (th1 > 2.6 || th2 > 2.6) return;
      const r = Math.min(th1 < 1e-3 ? 1e9 : d1 / Math.tan(th1 / 2), th2 < 1e-3 ? 1e9 : d2 / Math.tan(th2 / 2));
      if (!best || r > best.r) best = { r: r, d1: d1, J: [Ps[0] + ts[0] * d1 + a[0] * d1, Ps[1] + ts[1] * d1 + a[1] * d1] };
    };
    for (const f of [0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.28, 0.34, 0.4, 0.5, 0.62, 0.78, 1, 1.3]) tryD(f * L);
    if (best) { let w = best.d1 * 0.2; for (let i = 0; i < 6; i++) { const c = best.d1; tryD(c - w); tryD(c + w); w *= 0.55; } }
    return best;
  }
  // 连接两个位姿：同向共线时为直线，否则两段圆弧；返回终点切线，放不下时返回 null
  function connectPose(out, Ps, ts, Pe, te, step, arcs) {
    const vx = Pe[0] - Ps[0], vy = Pe[1] - Ps[1], L = Math.hypot(vx, vy);
    if (L < 1e-6) return ts;
    if (ts[0] * te[0] + ts[1] * te[1] > 0.99999 && Math.abs(vx * ts[1] - vy * ts[0]) < 1e-3 * L && vx * ts[0] + vy * ts[1] > 0) { arcLine(out, Ps, Pe, step); return te; }
    const b = biarc(Ps, ts, Pe, te); if (!b) return null;
    const tJ = arcTo(out, Ps, ts, b.J, step, arcs);
    arcTo(out, b.J, tJ, Pe, step, arcs);
    return te;
  }
  function arcCurve(ctrl, step) {
    const n = ctrl.length, P1 = ctrl[1], Pe = ctrl[n - 2], inner = ctrl.slice(2, n - 2), ts = arcUnit(P1[0] - ctrl[0][0], P1[1] - ctrl[0][1]), te = arcUnit(ctrl[n - 1][0] - Pe[0], ctrl[n - 1][1] - Pe[1]);
    const out = [[ctrl[0][0], ctrl[0][1]]], arcs = [], spanStart = [0];
    arcLine(out, ctrl[0], P1, step); spanStart.push(out.length - 1);
    if (!inner.length) { if (!connectPose(out, P1, ts, Pe, te, step, arcs)) return null; }
    else {
      // 折线（站台端 → 转弯点 → 站台端）逐点倒圆角：先按统一半径分配各段直线，再让每个转弯点取到放得下的最大半径
      const V = [P1].concat(inner, [Pe]), m = inner.length, dir = [], Ln = [], tanH = [0];
      for (let i = 0; i + 1 < V.length; i++) { const dx = V[i + 1][0] - V[i][0], dy = V[i + 1][1] - V[i][1]; Ln.push(Math.hypot(dx, dy)); dir.push(arcUnit(dx, dy)); }
      for (let k = 1; k <= m; k++) tanH.push(Math.tan(Math.atan2(Math.abs(dir[k - 1][0] * dir[k][1] - dir[k - 1][1] * dir[k][0]), dir[k - 1][0] * dir[k][0] + dir[k - 1][1] * dir[k][1]) / 2));
      tanH.push(0);
      const misS = ts[0] * dir[0][0] + ts[1] * dir[0][1] < 0.9988, misE = te[0] * dir[m][0] + te[1] * dir[m][1] < 0.9988;   // 站台方向与第一、最后一段不同向（约 2.8° 以上）：留出过渡
      const cap0 = misS ? 0.55 : 1, cap1 = misE ? 0.55 : 1;
      let R = Infinity;
      for (let i = 0; i <= m; i++) { const a = tanH[i], b = tanH[i + 1], L = Ln[i] * (i === 0 ? cap0 : i === m ? cap1 : 1); if (a + b > 1e-6) R = Math.min(R, L / (a + b)); }
      if (!isFinite(R)) R = 0;
      const T = tanH.map(function (t) { return t * R; });
      for (let k = 1; k <= m; k++) if (tanH[k] > 1e-4) T[k] = Math.max(T[k], Math.min(k === 1 ? Ln[0] * cap0 : Ln[k - 1] - T[k - 1], k === m ? Ln[m] * cap1 : Ln[k] - T[k + 1]));
      let cur = P1, curT = ts;
      for (let k = 1; k <= m; k++) {
        const H = inner[k - 1], d0 = dir[k - 1], d1 = dir[k], a = [H[0] - d0[0] * T[k], H[1] - d0[1] * T[k]], b = [H[0] + d1[0] * T[k], H[1] + d1[1] * T[k]];
        if (k === 1 && misS) { if (!connectPose(out, cur, curT, a, d0, step, arcs)) arcLine(out, cur, a, step); } else arcLine(out, cur, a, step);
        const i0 = out.length - 1;
        if (T[k] > 1e-5) arcTo(out, a, d0, b, step, arcs);
        spanStart.push(Math.round((i0 + out.length - 1) / 2));
        cur = b; curT = d1;
      }
      if (misE) { if (!connectPose(out, cur, curT, Pe, te, step, arcs)) arcLine(out, cur, Pe, step); } else arcLine(out, cur, Pe, step);
    }
    spanStart.push(out.length - 1);
    arcLine(out, Pe, ctrl[n - 1], step);
    spanStart.push(out.length - 1);
    out.spanStart = spanStart; out.arcs = arcs;
    return out;
  }
  M.geomFromControl = function (ctrl, type, city, samples) {
    // 缓存键含城市实例（地图）、几何相关数据的版本、地形阶段（填海）与可建设范围（区域开放、全图解锁）；月度增长不改变线路几何，不必每月重算
    const key = type + '|' + (city.uid || 0) + ':' + (city.geoVer || 0) + ':' + (city.terrainVer || 0) + ':' + (city.lockVer || 0) + (city.unlockAll ? 'u' : '') + '|' + (ctrl.plat ? 'p|' : '') + (ctrl.smooth ? 's|' : '') + (ctrl.arc ? 'a|' : '') + ctrl.map(function (p) { return p[0].toFixed(3) + ',' + p[1].toFixed(3); }).join(';');
    const hit = !samples && geomCache.get(key);
    if (hit) return hit;
    const pts = samples || (ctrl.arc && ctrl.plat && arcCurve(ctrl, STEP)) || (ctrl.smooth && ctrl.length > 2 ? splineCurve(ctrl, !!ctrl.plat, STEP) : trackCurve(ctrl, !!ctrl.plat, STEP));
    let spanStart = pts.spanStart;
    if (!spanStart || spanStart.length !== ctrl.length) {
      spanStart = [0];
      for (let i = 0; i + 1 < ctrl.length; i++) {
        const k = Math.max(1, Math.ceil(U.dist(ctrl[i][0], ctrl[i][1], ctrl[i + 1][0], ctrl[i + 1][1]) / STEP));
        spanStart.push(spanStart[i] + k);
      }
    }
    const cum = U.cumLen(pts);
    const n = pts.length, lenC = cum[n - 1];
    let waterC = 0, hillC = 0, protC = 0, airC = 0, outside = false, herC = 0, guardC = 0, herHit = null;
    const protNames = new Set(), locked = [], cellLen = new Map();
    let hillHit = null, protHit = null, waterHit = null, airHit = null;
    const airOk = !!(D.airport && D.airport.buildable);   // 运营中的机场可以地下穿越（台北松山）
    for (let i = 0; i + 1 < n; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2, ds = cum[i + 1] - cum[i];
      const c = city.cellAt(mx, my);
      if (c < 0) { outside = true; continue; }
      if (city.waterDistAt(mx, my) < 0) { waterC += ds; if (!waterHit) waterHit = [mx, my]; }
      // 可建设范围按格判断（v2.2，见 City.lockState）；未开放范围里的风景区按所在区域提示，open 为该处的预计开放年份
      const rg0 = city.regions[city.region[c]], lk = city.cellLocked(c);
      const isHill = !lk && (rg0.scenic || city.lu[c] === LU.HILL);
      if (isHill) { hillC += ds; if (!hillHit) hillHit = [mx, my, rg0.scenic ? rg0.name : '山体', !!rg0.scenic]; }
      else if (lk) {
        const rg = city.regions[city.lockRegion(c)];
        // 市外区域（passOnly，v3.0 玩家建议，如深圳图里的东莞·惠州）：线路可以穿过，只是不能设站；境外区域仍不能建设
        if (!rg.passOnly && !locked.some(function (l) { return l.name === rg.name; })) locked.push({ x: mx, y: my, name: rg.name, open: city.lockState().year[c] || null, lockNote: rg.lockNote });
      } else if (city.lu[c] === LU.AIRPORT) {
        if (airOk) { airC += ds; if (!airHit) airHit = [mx, my]; }
        else if (!locked.some(function (l) { return l.open === D.airport.closeYear; })) locked.push({ x: mx, y: my, name: (D.airport.name || '机场') + '（运营中）', open: D.airport.closeYear });
      }
      const plm = M.protectedLm(city, c); if (plm) { protC += ds; protNames.add(plm.name); if (!protHit) protHit = [mx, my]; }      // 历史城区与古建周围的地下保护范围（v2.6）：只能走地下，隧道更贵
      const hk = city.heritage ? city.heritage[c] : 0;
      if (hk) { if (hk === 2) guardC += ds; else herC += ds; if (!herHit) herHit = [mx, my, city.heritageName(c), hk]; }
      cellLen.set(c, (cellLen.get(c) || 0) + ds);
    }
    // 曲线半径：用相隔约 60 m 的三点外接圆估计，减少采样噪声
    let minR = Infinity, minRi = -1;
    const kk = Math.max(1, Math.round(0.24 / STEP));
    for (let i = kk; i + kk < n; i++) {
      const p0 = pts[i - kk], p1 = pts[i], p2 = pts[i + kk];
      const a = U.dist(p0[0], p0[1], p1[0], p1[1]), b = U.dist(p1[0], p1[1], p2[0], p2[1]), c = U.dist(p0[0], p0[1], p2[0], p2[1]);
      const area2 = Math.abs((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]));
      if (area2 < 1e-9 || a < 1e-6 || b < 1e-6) continue;
      const R = a * b * c / (2 * area2);
      if (R < minR) { minR = R; minRi = i; }
    }
    // 与运营中铁路的交叉（v1.9）：地面铁路 surf、高架铁路 via（同一走廊的多股轨道计为一处）
    const rx = city.railCross ? city.railCross(pts) : { surf: [], via: [] };
    const g = {
      pts: pts, cum: cum, lenC: lenC, lenM: lenC * CFG.CELL_M, waterM: waterC * CFG.CELL_M, hillM: hillC * CFG.CELL_M, protM: protC * CFG.CELL_M, herM: herC * CFG.CELL_M, guardM: guardC * CFG.CELL_M, herHit: herHit,
      protNames: Array.from(protNames), locked: locked, outside: outside, cellLen: cellLen, minRadiusM: minR * CFG.CELL_M,
      minRxy: minRi >= 0 ? pts[minRi] : null, minRi: minRi,
      spanStart: spanStart, arcs: pts.arcs || null, hillHit: hillHit, protHit: protHit, waterHit: waterHit,
      airM: airC * CFG.CELL_M, airHit: airHit, railSurf: rx.surf, railVia: rx.via, railS: rx.surf.length, railV: rx.via.length,
    };
    if (geomCache.size > 12000) {
      let drop = 6000;
      for (const k of geomCache.keys()) { geomCache.delete(k); if (--drop <= 0) break; }
    }
    if (!samples) geomCache.set(key, g);
    return g;
  };
  M.clearCaches = function () { geomCache.clear(); };
  const mixedGeom = new WeakMap();
  function withTunnel(ctrl, seg, city, g) {
    if (!seg.tunnel) return g;
    const start = seg.tunnel[0], end = seg.tunnel[1];
    const key = 'tunnel:' + start + ':' + end + ':' + seg.type;
    const hit = mixedGeom.get(g);
    if (hit && hit.key === key) return hit.geo;
    if (!(start >= 0 && end > start && end <= g.lenM)) return Object.assign({}, g, { invalidTunnel: true });
    const parts = [];
    const boundaries = [0, start, end, g.lenM];
    if (g.transitionTo) boundaries.push(g.transitionAt * CFG.CELL_M);
    boundaries.sort(function (a, b) { return a - b; });
    for (let k = 1; k < boundaries.length; k++) {
      const from = boundaries[k - 1], to = boundaries[k];
      if (to <= from) continue;
      const mid = (from + to) / 2;
      const type = mid >= start && mid <= end ? 'underground' : (g.transitionTo && mid >= g.transitionAt * CFG.CELL_M ? g.transitionTo : seg.type);
      const a = U.posAt(g.pts, g.cum, from / CFG.CELL_M, {});
      const b = U.posAt(g.pts, g.cum, to / CFG.CELL_M, {});
      const points = [[a.x, a.y]];
      for (let i = 1; i < g.pts.length - 1; i++) {
        const metres = g.cum[i] * CFG.CELL_M;
        if (metres > from && metres < to) points.push(g.pts[i]);
      }
      points.push([b.x, b.y]);
      parts.push({ type: type, g: M.geomFromControl(ctrl, type, city, points) });
    }
    const geo = Object.assign({}, g, { parts: parts, tunnel: [start, end] });
    mixedGeom.set(g, { key: key, geo: geo });
    return geo;
  }
  M.segGeom = function (net, seg, city) {
    const ctrl = M.segControl(net, seg), g = M.geomFromControl(ctrl, seg.type, city);
    const line = net && net.lines && net.lines[seg.line];
    if (line && M.isBus(line)) return g;
    const t = seg.transition;
    if (!t || t.to === seg.type) return withTunnel(ctrl, seg, city, g);
    const key = [t.x, t.y, t.to].join('|'), hit = mixedGeom.get(g);
    if (hit && hit.key === key) return withTunnel(ctrl, seg, city, hit.geo);
    let nearest = Infinity, at = 0, cut = 0, point = g.pts[0];
    for (let i = 0; i + 1 < g.pts.length; i++) {
      const a = g.pts[i], b = g.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
      const k = U.clamp(((t.x - a[0]) * dx + (t.y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const x = a[0] + k * dx, y = a[1] + k * dy, dist = U.dist(t.x, t.y, x, y);
      if (dist < nearest) { nearest = dist; cut = i; point = [x, y]; at = U.lerp(g.cum[i], g.cum[i + 1], k); }
    }
    const parts = [
      { type: seg.type, g: M.geomFromControl(ctrl, seg.type, city, g.pts.slice(0, cut + 1).concat([point])) },
      { type: t.to, g: M.geomFromControl(ctrl, t.to, city, [point].concat(g.pts.slice(cut + 1))) },
    ];
    const geo = Object.assign({}, g, { parts: parts, transitionAt: at, transitionOffset: nearest, transitionTo: t.to });
    mixedGeom.set(g, { key: key, geo: geo });
    return withTunnel(ctrl, seg, city, geo);
  };

  // 区间两端坡道长度（米）：按轨面高程差与最大坡度计算。
  // line 为线路对象时按制式取坡度/层高（v3.45 有轨电车 maxGrade=6%，地铁 3%）；缺省仍是地铁，兼容旧调用。
  // va / vb：该端是虚拟节点，坡道只需一半（另一半在节点另一侧的区段上，v3.0）；zA / zB：车站轨面标高（米，#17）
  M.rampNeed = function (tA, tS, tB, line, va, vb) {
    const cfg = line ? M.cfgOf(line) : CFG.metro;
    const lv = cfg.levelM || CFG.metro.levelM, gmax = cfg.maxGrade || CFG.metro.maxGrade;
    const zA = arguments[6], zB = arguments[7];
    const eA = zA != null ? zA : lv[tA], eB = zB != null ? zB : lv[tB];
    return { a: Math.abs(eA - lv[tS]) / gmax * (va ? 0.5 : 1), b: Math.abs(eB - lv[tS]) / gmax * (vb ? 0.5 : 1) };
  };
  // 段落高度剖面（视觉高度；车站一侧按坡度过渡到车站类型高度）。虚拟节点一端没有站台平段，节点处取两侧建设方式的中间高度，两段在节点处接平
  M.heightProfile = function (g, tA, tS, tB, line, va, vb) {
    const zA = arguments[7], zB = arguments[8];
    const n = g.pts.length, L = g.lenC, out = new Float32Array(n);
    const endType = g.transitionTo || tS;
    const hS = M.typeH(tS), hEnd = M.typeH(endType);
    const hA = va ? (M.typeH(tA) + hS) / 2 : M.levelH(tA, zA);
    const hB = vb ? (M.typeH(tB) + hEnd) / 2 : M.levelH(tB, zB);
    const need = (zA != null || zB != null) ? M.rampNeed(tA, tS, tB, line, va, vb, zA, zB) : M.rampNeed(tA, tS, tB, line, va, vb);
    const endNeed = M.rampNeed(tA, endType, tB, line, va, vb, zA, zB).b;
    const plat = CFG.metro.platformHalfM / CFG.CELL_M, pa = va ? 0 : plat, pb = vb ? 0 : plat;
    const ra = Math.min(need.a / CFG.CELL_M, Math.max(0.1, L / 2 - pa)), rb = Math.min(endNeed / CFG.CELL_M, Math.max(0.1, L / 2 - pb));
    const cfg = line ? M.cfgOf(line) : CFG.metro;
    const lv = cfg.levelM || CFG.metro.levelM, gmax = cfg.maxGrade || CFG.metro.maxGrade;
    const ramp = g.transitionTo ? Math.abs(lv[endType] - lv[tS]) / gmax / CFG.CELL_M : 0;
    for (let i = 0; i < n; i++) {
      const d = g.cum[i];
      let h = ramp ? U.lerp(hS, hEnd, U.clamp((d - g.transitionAt) / ramp, 0, 1)) : hS;
      if (hA !== hS && d < pa + ra) h = d <= pa ? hA : U.lerp(hA, hS, U.smooth((d - pa) / ra));
      else if (hB !== hEnd && L - d < pb + rb) h = L - d <= pb ? hB : U.lerp(hB, hEnd, U.smooth((L - d - pb) / rb));
      out[i] = h;
    }
    return out;
  };
  // ---------------- 穿山隧道建议（自动寻找山脚两端洞口） ----------------
  M.suggestMountainTunnel = function (g, city) {
    if (!g || !g.pts || !g.cum || !city) return null;
    const pts = g.pts, cum = g.cum, n = pts.length, cellM = CFG.CELL_M;
    let first = -1, last = -1;
    const isHillAt = function (x, y) {
      const c = city.cellAt(x, y);
      if (c < 0) return false;
      const rg = city.regions[city.region[c]];
      return (rg && rg.scenic) || city.lu[c] === LU.HILL;
    };
    const isPortalOk = function (x, y) {
      const c = city.cellAt(x, y);
      if (c < 0) return false;
      const rg = city.regions[city.region[c]];
      if (city.waterDistAt(x, y) < 0 || city.cellLocked(c) || city.lu[c] === LU.HILL || (rg && rg.scenic)) return false;
      if ((city.heritage && city.heritage[c]) || M.protectedLm(city, c) || city.lu[c] === LU.AIRPORT) return false;
      return true;
    };
    for (let i = 0; i < n; i++) {
      if (isHillAt(pts[i][0], pts[i][1])) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) return null;
    const mStart = Math.max(0, Math.floor(cum[first] * cellM - 100));
    const mEnd = Math.min(Math.floor(g.lenM), Math.ceil(cum[last] * cellM + 100));
    if (!(mEnd > mStart + 80 && mStart >= 0 && mEnd <= g.lenM)) return null;
    // 向外微调直到洞口落在可施工陆地
    let sM = mStart, eM = mEnd;
    for (let k = 0; k < 6; k++) {
      const p = U.posAt(pts, cum, sM / cellM, {});
      if (isPortalOk(p.x, p.y)) break;
      sM = Math.max(0, sM - 120);
    }
    for (let k = 0; k < 6; k++) {
      const p = U.posAt(pts, cum, eM / cellM, {});
      if (isPortalOk(p.x, p.y)) break;
      eM = Math.min(Math.floor(g.lenM), eM + 120);
    }
    const pa = U.posAt(pts, cum, sM / cellM, {}), pb = U.posAt(pts, cum, eM / cellM, {});
    if (!isPortalOk(pa.x, pa.y) || !isPortalOk(pb.x, pb.y)) return null;
    return [Math.round(sM), Math.round(eM)];
  };

  // ---------------- 天地换乘（v2.1 玩家反馈） ----------------
  // 车站可按线路分设站台层：lv[线路] 为该线路站台的建设方式（地下 / 地面 / 高架），未设置时与车站形式相同。
  // 车站形式（type）是主站台；其他站台层在车站内与主站台换乘（如地下线与高架线同站换乘）
  M.platType = function (st, lid) { return (st && st.lv && st.lv[lid]) || (st ? st.type : 'underground'); };
  // 车站轨面标高（#17，源自 Starry 1.6）：主站台可在允许范围内自定义相对地面高度（米）
  M.levelRange = { underground: [-50, -6], surface: [0, 0], elevated: [6, 30] };
  M.stationLevel = function (st, type) {
    const t = type || (st ? st.type : 'underground');
    const rg = M.levelRange[t];
    if (st && rg && t === st.type && Number.isFinite(st.elev) && st.elev >= rg[0] && st.elev <= rg[1]) return st.elev;
    return CFG.metro.levelM[t];
  };
  M.levelH = function (type, metres) {
    const base = CFG.metro.levelM[type];
    const m = metres != null ? metres : base;
    return base ? M.typeH(type) * m / base : M.typeH(type);
  };
  // ---------------- 站厅规模、站台长度与站台形式（#16，源自上游 v3.7） ----------------
  // size 为站厅规模（S/M/L/XL，决定进出站能力）；pl 为站台长度（S/M/L，按线路制式换算成可停节数）；
  // pf 为站台形式（island 岛式 / side 侧式 / spanish 一岛两侧）。旧档与公交/电车无 pl/pf，表现与原来一致
  M.PL_LIST = ['S', 'M', 'L'];
  M.PF_LIST = ['island', 'side', 'spanish'];
  M.pfName = { island: '岛式', side: '侧式', spanish: '一岛两侧' };
  M.defPl = function (size) { return size === 'XL' ? 'L' : (size === 'S' || size === 'L' ? size : 'M'); };
  M.platLen = function (st) { return st && (st.pl === 'S' || st.pl === 'M' || st.pl === 'L') ? st.pl : M.defPl(st && st.size); };
  M.defPf = function (type) { return type === 'underground' ? 'island' : 'side'; };
  M.platForm = function (st) { return st && CFG.metro.platForm && CFG.metro.platForm[st.pf] ? st.pf : M.defPf(st && st.type); };
  M.platKey = function (st) { const pl = M.platLen(st); return st && st.size === 'XL' && pl === 'L' ? 'XL' : pl; };
  M.setHall = function (st, sz) { if (!st) return; const keep = M.platLen(st); st.size = sz; if (keep !== M.defPl(sz)) st.pl = keep; else delete st.pl; };
  M.setPlatLen = function (st, pl) { if (!st) return; if (pl !== M.defPl(st.size)) st.pl = pl; else delete st.pl; };
  const pfCost = function (pf, type) { const F = (CFG.metro.platForm && CFG.metro.platForm[pf]) || {}; return type === 'underground' && F.costUnder != null ? F.costUnder : (F.cost || 1); };
  M.pfCostK = function (pf, type) { return pfCost(pf || M.defPf(type), type) / pfCost(M.defPf(type), type); };
  M.platCars = function (net, sid, lid) {
    const st = net && net.stations && net.stations[sid], pl = M.platLen(st), lines = lid ? [lid] : (net ? M.stationLines(net, sid) : []);
    let n = 0;
    for (const l of lines) {
      const L = net && net.lines && net.lines[l]; if (!L) continue;
      const CB = (M.cfgOf(L).carsBySize) || CFG.metro.carsBySize;
      n = Math.max(n, CB[pl] || 0);
    }
    return n || CFG.metro.carsBySize[pl];
  };
  // ---------------- 3D 几何辅助与双岛同台换乘（v3.4） ----------------
  if (!M.sysId) M.sysId = function (line) { return M.systemId ? M.systemId(line) : (line && line.sys) || 'metro'; };
  const SYS_LOOK = { lrt: { k: 0.62, kind: 'thin' }, tram: { k: 0.48, kind: 'thin' }, bus: { k: 0.40, kind: 'bus' }, mono: { k: 0.92, kind: 'hollow' }, monorail: { k: 0.92, kind: 'hollow' }, rapid: { k: 1.22, kind: 'edge' }, metro: { k: 0.72, kind: 'thin' }, hsr: { k: 0.84, kind: 'hsr' }, ic: { k: 0.78, kind: 'ic' }, hsrStd: { k: 1.06, kind: 'hsr' }, icStd: { k: 1.00, kind: 'ic' } };
  if (!M.sysLook) M.sysLook = function (L) {
    const S = CFG.systems, id = M.sysId(L);
    if (id === 'hsr') {
      const gr = (L && L.grade) || (M.sysGrade && M.sysGrade(L)) || 'IC';
      const isGba = S && S.def === 'hsr';
      const lk = isGba ? (gr === 'HSR' ? SYS_LOOK.hsr : SYS_LOOK.ic) : (gr === 'HSR' ? SYS_LOOK.hsrStd : SYS_LOOK.icStd);
      return Object.assign({ id: id, name: (S && S[id] && (S[id].short || S[id].name)) || (gr === 'HSR' ? '高铁' : '城际') }, lk);
    }
    if (!S || !id || id === S.def) return null;
    return Object.assign({ id: id, name: (S[id] && (S[id].short || S[id].name)) || id }, SYS_LOOK[id] || SYS_LOOK.lrt);
  };
  if (!M.sysLookOf) M.sysLookOf = function (id) { const S = CFG.systems; return S && S[id] && id !== S.def ? M.sysLook({ sys: id }) : null; };
  const _colArr = function (c) { if (Array.isArray(c)) return c; if (typeof c === 'string' && c.charAt(0) === '#') return U.hex2rgb(c); const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(String(c)); return m ? [+m[1], +m[2], +m[3]] : [128, 128, 128]; };
  const _colMix = function (c, to, t) { const a = _colArr(c); return 'rgb(' + a.map(function (v, k) { return Math.round(v + (to[k] - v) * t); }).join(',') + ')'; };
  if (!M.sysEdgeCol) M.sysEdgeCol = function (c) { return _colMix(c, [20, 24, 32], 0.45); };
  if (!M.sysCoreCol) M.sysCoreCol = function (c) { return _colMix(c, [255, 255, 255], 0.72); };
  if (!M.platSepM) M.platSepM = function (st, la, lb) {
    const a = st && st.po && st.po[la], b = st && st.po && st.po[lb];
    return Math.hypot((a ? a[0] : 0) - (b ? b[0] : 0), (a ? a[1] : 0) - (b ? b[1] : 0)) * CFG.CELL_M;
  };
  const TIER_STEP_3D = { underground: -7, elevated: 6.5 };
  if (!M.tierOffset) M.tierOffset = function (type, tier) {
    const step = TIER_STEP_3D[type];
    return step && tier ? step * tier * 2 / CFG.CELL_M : 0;
  };
  M.platformTier = function (tiers, st, lid) {
    const type = M.platType(st, lid);
    return (tiers && tiers[type] && tiers[type].get(st && st.xp && st.xp[1] === lid ? st.xp[0] : lid)) || 0;
  };
  M.segHeight = function (net, s, g, tiers) {
    const A = net.stations[s.a], B = net.stations[s.b];
    const va = M.isVirt(A), vb = M.isVirt(B), tA = M.endType(net, s, s.a), tB = M.endType(net, s, s.b);
    const h = M.heightProfile(g, tA, s.type, tB, net.lines[s.line], va, vb, va ? undefined : M.stationLevel(A, tA), vb ? undefined : M.stationLevel(B, tB));
    if (!tiers) return h;
    const ou = M.tierOffset('underground', (tiers.underground && tiers.underground.get(s.line)) || 0);
    const oe = M.tierOffset('elevated', (tiers.elevated && tiers.elevated.get(s.line)) || 0);
    const delta = function (st) {
      if (!st || !st.xp || st.xp[1] !== s.line) return null;
      const type = M.platType(st, s.line);
      const dy = M.tierOffset(type, M.platformTier(tiers, st, s.line)) - M.tierOffset(type, tiers[type] && tiers[type].get(s.line));
      return dy ? { type: type, dy: dy } : null;
    };
    const da = delta(A), db = delta(B);
    if (!ou && !oe && !da && !db) return h;
    const L = g.lenC;
    const approach = function (st, d) {
      const half = Math.min(M.platHalfOf(st), L * 0.4);
      return U.smooth(U.clamp(1 - (d - half) / Math.max(1e-6, Math.min(2.4, L / 2 - half)), 0, 1));
    };
    for (let i = 0; i < h.length; i++) {
      const atA = g.cum[i] < L / 2, end = atA ? da : db;
      const shift = end && end.type === (h[i] < 0 ? 'underground' : 'elevated')
        ? end.dy * (atA ? approach(A, g.cum[i]) : approach(B, L - g.cum[i])) : 0;
      if (h[i] < -1e-6) h[i] += (ou + shift) * h[i] / CFG.metro.height.underground;
      else if (h[i] > 1e-6) h[i] += (oe + shift) * Math.min(1, h[i] / CFG.metro.height.elevated);
    }
    return h;
  };
  M.sharedRatio = 0.5;
  const pairAngle3D = Math.PI / 12 + 0.0001, pairDist3D = 30 + 1e-6;
  const parallel3D = function (rad, lim) { return Math.abs(Math.cos(rad)) >= Math.cos(lim); };
  M.canAlignPlatforms = function (radians, distance) { return parallel3D(radians, pairAngle3D) && distance <= pairDist3D; };
  M.sharedIssue = function (net, st, a, b, aligned) {
    if (!st || st.v || st.portal || !a || !b || a === b || !net.lines[a] || !net.lines[b]) return '两条线路都需要接入本站。';
    const type = M.platType(st, a);
    if (type !== M.platType(st, b)) return '站台层不同，请先调整各线路站台层。';
    if (M.isBus && (M.isBus(net.lines[a]) || M.isBus(net.lines[b]))) return '公交线路不支持双岛同台换乘。';
    if (M.sysId(net.lines[a]) !== M.sysId(net.lines[b])) return '线路制式不同，无法共用站台。';
    if (aligned && (!Number.isFinite(st.pd && st.pd[a]) || !Number.isFinite(st.pd && st.pd[b]))) return '站台方向已改变。';
    const x = M.platformDir ? M.platformDir(net, st.id, a) : null;
    const y = M.platformDir ? M.platformDir(net, st.id, b) : null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return '两条线路都需要接入本站。';
    if (!parallel3D(x - y, aligned ? 0.0002 : pairAngle3D)) return '夹角超过 15°，请调整站台方向。';
    if (M.platSepM(st, a, b) > (aligned ? 0.01 : pairDist3D)) return '间距超过 30 m，请用「修改」移近站台。';
    return null;
  };
  M.pairAllowed = function (net, st, a, b, tiers, aligned) { return !M.sharedIssue(net, st, a, b, aligned); };
  M.setShared = function (net, sid, pair) {
    const st = net.stations[sid];
    if (!st) return { error: '两条线路都需要接入本站。' };
    if (!pair) { delete st.xp; return; }
    const a = pair[0], b = pair[1], error = M.sharedIssue(net, st, a, b);
    if (error) return { error: error };
    if (M.platformDir && M.setPlatformDir) {
      const dir = M.platformDir(net, sid, a);
      M.setPlatformDir(net, sid, a, dir);
      M.setPlatformDir(net, sid, b, dir);
    }
    if (st.po && st.po[a]) st.po[b] = st.po[a].slice();
    else if (st.po) { delete st.po[b]; if (!Object.keys(st.po).length) delete st.po; }
    st.xp = [a, b];
  };
  M.pruneShared = function (net) {
    const paired = Object.values(net.stations).filter(function (st) { return st.xp != null; });
    if (!paired.length) return;
    M.withSegIndex([net], function () {
      for (const s of paired) {
        if (!Array.isArray(s.xp) || s.xp.length !== 2 || M.sharedIssue(net, s, s.xp[0], s.xp[1], true)) delete s.xp;
      }
    });
  };
  M.isShared = function (s, lid) { return !!(s && s.xp && s.xp.indexOf(lid) >= 0); };
  M.sameShared = function (off, draft, sid) {
    const before = off.stations[sid] && off.stations[sid].xp, after = draft.stations[sid] && draft.stations[sid].xp;
    if (!before || !after) return !before && !after;
    return before.length === after.length && before.every(function (v, i) { return v === after[i]; });
  };
  M.doorSide = function (s, lid) {
    if (M.isShared(s, lid)) return s.xp[0] === lid ? -1 : 1;
    const pf = M.platForm(s);
    return pf === 'island' ? -1 : pf === 'spanish' ? 0 : 1;
  };
  const PLAT_LAY_3D = {
    metro: { E: 2.1, sh: 3, shU: 2.75, ih: 4.5, ihS: 3.5, k: 1 },
    lrv: { E: 1.48, sh: 2, ih: 3, ihS: 2.5, k: 0.75 },
    tram: { E: 1.43, sh: 1.6, ih: 2.4, ihS: 2, k: 0.6 },
    apm: { E: 1.55, sh: 2.2, ih: 3.3, ihS: 2.8, k: 0.45 },
    mono: { E: 1.65, sh: 2.1, ih: 3.2, ihS: 2.6, k: 0.6 },
  };
  M.PLAT_HALF = M.PLAT_HALF || { S: 0.28, M: 0.36, L: 0.46, XL: 0.58 };
  M.platLayout = function (pf, tf, tc, under) {
    const P = PLAT_LAY_3D[tf] || PLAT_LAY_3D.metro, E = P.E, sh = under && P.shU ? P.shU : P.sh, t0 = tc || 2.4;
    if (pf === 'shared') {
      const edge = t0 + E, center = edge + P.ih, far = edge + 2 * P.ih, tk = far + E;
      return { tk: tk, inner: t0, k: P.k, E: E, plats: [[-center, P.ih], [center, P.ih]], edges: [-far, -edge, edge, far], out: tk + E };
    }
    const tk = pf === 'island' ? Math.max(t0, P.ih + E) : pf === 'spanish' ? Math.max(t0, P.ihS + E) : t0;
    if (pf === 'island') return { tk: tk, k: P.k, E: E, plats: [[0, P.ih]], edges: [-P.ih, P.ih], out: tk + E };
    const c = tk + E + sh, plats = [[-c, sh], [c, sh]], edges = [-(tk + E), tk + E];
    if (pf === 'spanish') { plats.unshift([0, P.ihS]); edges.unshift(-P.ihS, P.ihS); }
    return { tk: tk, k: P.k, E: E, plats: plats, edges: edges, out: c + sh };
  };
  M.platSpread = function (st, f, lid) {
    if (!st || st.v) return 0;
    const tf = f && PLAT_LAY_3D[f.id] ? f.id : 'metro', tc = (f && f.tc) || 2.4;
    if (M.isShared(st, lid)) return st.xp[0] === lid ? M.platLayout('shared', tf, tc).tk - tc : 0;
    return M.platLayout(M.platForm(st), tf, tc, st.type === 'underground').tk - tc;
  };
  M.platRamp = function (x, hl) { x = Math.abs(x); if (x <= hl) return 1; const u = 1 - (x - hl) / 0.2; return u <= 0 ? 0 : u * u * (3 - 2 * u); };
  M.platHalfOf = function (st, f) { const P = PLAT_LAY_3D[f && PLAT_LAY_3D[f.id] ? f.id : 'metro']; return (M.PLAT_HALF[M.platKey(st)] || 0.36) * P.k; };
  // ---------------- 虚拟节点（v3.0 玩家建议：Shift + 点击） ----------------
  // 虚拟节点存在车站表里（v: 1），是线路上不停车、不上下客的控制点：把一段轨道分成几段，各段可以用不同的建设方式（如穿过保护区的一段改为隧道），
  // 可以固定绕开房屋的走向，也可以让两条线路在虚拟节点之间共用轨道、在节点处分开（共线不必以车站为单位）。
  // 线路形态（lineTopo）与运营编译把虚拟节点收缩掉：路线的站序只有真实车站，经过虚拟节点的几段合成一个区间
  M.isVirt = function (st) { return !!(st && st.v); };
  // 区段在端点 sid 处的端点建设方式：车站为本线站台层；虚拟节点为本线在节点另一侧区段的建设方式（无另一侧时同本段），坡道在节点两侧各做一半
  M.endType = function (net, seg, sid) {
    const st = net.stations[sid];
    if (!M.isVirt(st)) return M.platType(st, seg.line);
    const near = M.segsAt(net, sid);
    if (near) { for (const o of near) if (o !== seg && o.line === seg.line && (o.a === sid || o.b === sid)) return o.type; return seg.type; }
    for (const id in net.segments) { const o = net.segments[id]; if (o !== seg && o.line === seg.line && (o.a === sid || o.b === sid)) return o.type; }
    return seg.type;
  };
  M.stationLevels = function (net, sid) {
    const st = net.stations[sid]; if (!st) return [];
    const set = new Set([st.type]);
    for (const lid of M.stationLines(net, sid)) set.add(M.platType(st, lid));
    return ['underground', 'surface', 'elevated'].filter(function (t) { return set.has(t); });
  };
  M.levelsText = function (types) { return types.map(function (t) { return CFG.metro.typeName[t]; }).join(' + '); };
  // 整理站台层：去掉已不经过本站或与车站形式相同的记录；车站形式已没有线路使用时，改用使用最多的站台层（原有站台）
  M.normalizeLevels = function (net) {
    const serve = new Map();
    for (const id in net.segments) { const s = net.segments[id]; for (const e of [s.a, s.b]) { if (!serve.has(e)) serve.set(e, new Set()); serve.get(e).add(s.line); } }
    for (const sid in net.stations) {
      const st = net.stations[sid]; if (!st.lv && !st.pd) continue;
      const lines = serve.get(sid) || new Set();
      // 站台方向（pd）：只保留仍经过本站的线路
      if (st.pd) { for (const lid of Object.keys(st.pd)) if (!lines.has(lid) || !isFinite(st.pd[lid])) delete st.pd[lid]; if (!Object.keys(st.pd).length) delete st.pd; }
      if (!st.lv) continue;
      for (const lid of Object.keys(st.lv)) if (!lines.has(lid) || st.lv[lid] === st.type || !CFG.metro.typeName[st.lv[lid]]) delete st.lv[lid];
      if (lines.size && Array.from(lines).every(function (lid) { return st.lv[lid]; })) {
        const cnt = {}; lines.forEach(function (lid) { cnt[st.lv[lid]] = (cnt[st.lv[lid]] || 0) + 1; });
        const main = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a] || a.localeCompare(b); })[0];
        st.type = main;
        delete st.elev;
        for (const lid of Object.keys(st.lv)) if (st.lv[lid] === main) delete st.lv[lid];
      }
      if (!Object.keys(st.lv).length) delete st.lv;
    }
  };
  // 线路编号变化（贯通、拆分）时站台层与站台方向随区段转移；segs 给出时只转移这些区段经过的车站，原线路的记录保留到整理时
  M.moveLevels = function (net, from, to, segs) {
    const touched = segs ? new Set() : null;
    if (segs) for (const s of segs) { touched.add(s.a); touched.add(s.b); }
    for (const sid in net.stations) {
      const st = net.stations[sid]; if (touched && !touched.has(sid)) continue;
      for (const k of ['lv', 'pd']) {
        if (!st[k] || st[k][from] == null) continue;
        if (st[k][to] == null) st[k][to] = st[k][from];
        if (!segs) delete st[k][from];
      }
    }
    M.normalizeLevels(net);
  };
  // 站台方向（v2.1 玩家反馈）：angle 为弧度（null 恢复自动，按相邻区段取顺直方向）；方向只决定站台直线段的朝向，正反等价
  M.setPlatformDir = function (net, sid, lid, angle) {
    const st = net.stations[sid]; if (!st) return;
    if (angle == null) { if (st.pd) { delete st.pd[lid]; if (!Object.keys(st.pd).length) delete st.pd; } return; }
    let a = angle % Math.PI; if (a < 0) a += Math.PI;
    st.pd = Object.assign({}, st.pd || {}); st.pd[lid] = Math.round(a * 1e4) / 1e4;
  };
  // 当前站台方向（弧度，0–π）：取本线在本站任一区段的站台切线
  M.platformDir = function (net, sid, lid) {
    for (const id in net.segments) { const s = net.segments[id]; if (s.line === lid && (s.a === sid || s.b === sid)) { const t = M.stationTangent(net, s, sid); let a = Math.atan2(t[1], t[0]) % Math.PI; if (a < 0) a += Math.PI; return a; } }
    return null;
  };
  // 车站规模（v2.7）：超大型站在城市进入最后一个历史阶段后解锁，教程地图没有；已有的超大型站一直可选
  M.xlYear = function () { const D = CM.DATA, S = D.stages; return D.fictional || !S || !S.length ? Infinity : S[S.length - 1][0]; };
  M.xlUnlocked = function (y) { return y >= M.xlYear(); };
  M.sizeList = function (y, cur) { return M.xlUnlocked(y) || cur === 'XL' ? ['S', 'M', 'L', 'XL'] : ['S', 'M', 'L']; };
  // 站台方向相对已建是否有实质变化（v2.6.1）：接新区段时自动锁定的方向等于原来的方向，不算改动，也不算既有区段改线
  M.platDirChanged = function (off, draft, sid, lid) {
    const a0 = draft.stations[sid], b0 = off.stations[sid], a = a0 && a0.pd && a0.pd[lid], b = b0 && b0.pd && b0.pd[lid];
    if (a === b || (a == null && b == null)) return false;
    if (a == null || b != null || !b0) return true;
    const cur = M.platformDir(off, sid, lid); if (cur == null) return true;
    const d = Math.abs(a - cur) % Math.PI;
    return Math.min(d, Math.PI - d) > 0.002;
  };
  M.platDirsChanged = function (off, draft, sid) {
    const a = draft.stations[sid], b = off.stations[sid];
    return Object.keys(Object.assign({}, a && a.pd, b && b.pd)).some(function (lid) { return M.platDirChanged(off, draft, sid, lid); });
  };
  // 设置某条线路在本站的站台层；只有这一条线路时直接改变车站形式
  M.setPlatform = function (net, sid, lid, type) {
    const st = net.stations[sid]; if (!st) return;
    const lines = M.stationLines(net, sid);
    if (lines.length <= 1) { st.type = type; delete st.lv; return; }
    st.lv = Object.assign({}, st.lv || {}); st.lv[lid] = type;
    M.normalizeLevels(net);
  };

  // ---------------- 共线运营（v2.1 玩家反馈） ----------------
  // 同两站之间、转弯点相同（含反向）且建设方式相同的不同线路区段是同一条物理轨道：只建一次、只收一次费用，
  // 两条线路的列车共用这段轨道（如上海 3、4 号线共线段）。键按车站编号从小到大的方向记录转弯点
  M.trackKey = function (s) {
    const fwd = M.idNum(s.a) <= M.idNum(s.b), pts = (s.pts || []).slice();
    if (!fwd) pts.reverse();
    const t = s.transition;
    return (fwd ? s.a + '|' + s.b : s.b + '|' + s.a) + '|' + s.type + (t ? '|' + t.to + ':' + t.x + ',' + t.y : '') + (s.tunnel ? '|t:' + s.tunnel.join(',') + (fwd ? ':f' : ':r') : '') + (s.curve === 'smooth' ? '|s' : s.curve === 'arc' ? '|a' : '') + '|' + pts.map(function (p) { return p[0].toFixed(3) + ',' + p[1].toFixed(3); }).join(';');
  };
  // 建设凭证随车站和物理轨道保存。编号标识同一笔费用，复制到共线区段时只计一次。
  function mergeBuildPayments(list, overlap) {
    const merged = new Map();
    for (const part of list) {
      const local = new Map();
      for (const [seq, ref, amount] of part || []) {
        const key = seq + ":" + ref, prev = local.get(key);
        local.set(key, [seq, ref, (prev?.[2] || 0) + amount]);
      }
      for (const [key, [seq, ref, amount]] of local) {
        const prev = merged.get(key)?.[2] || 0;
        merged.set(key, [seq, ref, overlap ? Math.max(prev, amount) : prev + amount]);
      }
    }
    return Array.from(merged.values());
  }
  M.recordBuildPayments = function (net, items, seq) {
    const charges = new Map();
    const add = (ref, amount) => {
      if (amount > 0 && (net.segments[ref] || net.stations[ref])) charges.set(ref, (charges.get(ref) || 0) + amount);
    };
    for (const { ref, amount, trackShares } of items) {
      if (trackShares) for (const [id, share] of trackShares) add(id, amount * share);
      else add(ref, amount);
    }
    for (const [ref, amount] of charges) {
      const asset = net.segments[ref] || net.stations[ref];
      asset.buildPayments = (asset.buildPayments || []).concat([[seq, ref, amount]]);
    }
    const shared = new Map();
    for (const seg of Object.values(net.segments)) {
      const key = M.trackKey(seg);
      let parts = shared.get(key);
      if (!parts) shared.set(key, parts = []);
      parts.push(seg);
    }
    for (const parts of shared.values()) {
      if (parts.length < 2 || !parts.some(seg => seg.buildPayments?.length)) continue;
      const paid = mergeBuildPayments(parts.map(seg => seg.buildPayments), true);
      for (const seg of parts) seg.buildPayments = paid;
    }
  };
  function splitBuildPayments(seg, first, second, share) {
    if (!seg.buildPayments?.length) return;
    first.buildPayments = seg.buildPayments.map(([seq, ref, amount]) => [seq, ref, amount * share]);
    second.buildPayments = seg.buildPayments.map(([seq, ref, amount]) => [seq, ref, amount - amount * share]);
  }
  // 与 seg 共用轨道的其他线路区段；rev 表示其方向与 seg 相反
  M.coTrackSegs = function (net, seg) {
    if (!seg || seg.transition || seg.tunnel) return [];
    const k = M.trackKey(seg), out = [];
    for (const id in net.segments) { const o = net.segments[id]; if (o !== seg && o.line !== seg.line && M.trackKey(o) === k) out.push({ id: id, rev: o.a !== seg.a }); }
    return out;
  };
  // 绘线连接两座车站时可沿用的既有轨道（其他线路在这两站之间的区段）
  M.coHost = function (net, a, b, lineId) {
    let best = null;
    for (const id in net.segments) { const o = net.segments[id]; if (!o.transition && !o.tunnel && o.line !== lineId && ((o.a === a && o.b === b) || (o.a === b && o.b === a)) && (!best || M.idNum(o.id) < M.idNum(best.id))) best = o; }
    return best;
  };
  // 并线运行（v2.3 玩家反馈）：线路 lid 从车站 from 起，沿线路 other 的既有轨道一直延伸到 to，逐段共用轨道（共线运营，免建设费）。
  // 沿途车站本线也停靠；建设方式不同的车站按本线增设站台层。路径须完全在 other 的轨道上
  M.runAlong = function (net, lid, from, other, to) {
    if (!net.lines[lid] || !net.lines[other] || lid === other) return { error: '线路不存在' };
    if (from === to) return { error: '起点与终点相同' };
    const adj = new Map();
    for (const s of M.lineSegs(net, other)) { (adj.get(s.a) || adj.set(s.a, []).get(s.a)).push(s); (adj.get(s.b) || adj.set(s.b, []).get(s.b)).push(s); }
    if (!adj.has(from) || !adj.has(to)) return { error: '两站都要在「' + net.lines[other].name + '」上' };
    const prev = new Map([[from, null]]), q = [from];
    while (q.length && !prev.has(to)) { const s = q.shift(); for (const sg of adj.get(s)) { const o = sg.a === s ? sg.b : sg.a; if (!prev.has(o)) { prev.set(o, { s: s, seg: sg }); q.push(o); } } }
    if (!prev.has(to)) return { error: '沿「' + net.lines[other].name + '」到不了这座车站' };
    const path = []; for (let c = to; prev.get(c); c = prev.get(c).s) path.unshift(prev.get(c));
    if (path.some(function (step) { return step.seg.transition || step.seg.tunnel; })) return { error: '含高度转换或山体隧道的区段暂不支持并线运营。' };
    const served = new Set(M.lineTopo(net, lid).stations || []);
    let added = 0;
    for (const step of path) {
      const host = step.seg, a = step.s, b = host.a === a ? host.b : host.a;
      if (M.findSeg(net, lid, a, b)) continue;
      const hp = (host.pts || []).map(function (p) { return [p[0], p[1]]; });
      const r = M.addSegment(net, lid, a, b, host.a === a ? hp : hp.reverse(), host.type);
      if (r.error) return r;
      if (host.curve) net.segments[r.id].curve = host.curve;
      for (const sid of [a, b]) { const s0 = net.stations[sid]; if (!served.has(sid) && s0 && s0.type !== host.type) { s0.lv = Object.assign({}, s0.lv || {}); s0.lv[lid] = host.type; } served.add(sid); }
      added++;
    }
    if (!added) return { error: '这一段已经是本线的轨道' };
    M.normalizeLevels(net);
    const tp = M.lineTopo(net, lid);
    if (tp.topo === 'invalid') return { error: tp.reason };
    return { added: added, stations: path.length + 1, topo: tp.topo };
  };
  // 把 seg 的线形与建设方式同步给共线区段（拖动转弯点、改建设方式后保持同一条轨道）
  M.syncCoTrack = function (net, seg, co) {
    for (const c of co) { const o = net.segments[c.id]; if (!o) continue; const pts = (seg.pts || []).map(function (p) { return [p[0], p[1]]; }); o.pts = c.rev ? pts.reverse() : pts; o.type = seg.type; if (seg.curve) o.curve = seg.curve; else delete o.curve; }
  };

  // ---------------- 线路形态 ----------------
  M.lineSegs = function (net, lineId) {
    const ix = segIdx.get(net);
    if (ix) return ix.byLine.get(lineId) || NO_SEGS;
    const out = [];
    for (const id in net.segments) if (net.segments[id].line === lineId) out.push(net.segments[id]);
    return out;
  };
  M.lineTopo = function (net, lineId) {
    const ix = segIdx.get(net);
    if (!ix) return lineTopo(net, lineId);
    let t = ix.topo.get(lineId);
    if (!t) ix.topo.set(lineId, t = lineTopo(net, lineId));
    return t;
  };
  // 跨市线路（twin.js）：线路在市界接口（带 xc 的虚拟节点）结束时，从最后一座车站到接口的末端轨道不开行列车，
  // 列车在市界前最后一座车站折返，过境客流由跨市客流模型统一计算。
  const xcPrune = function (net, segs) {
    if (!segs.some(function (sg) { const a = net.stations[sg.a], b = net.stations[sg.b]; return (a && a.xc) || (b && b.xc); })) return segs;
    let cur = segs.slice(), dangling = new Set();
    for (;;) {
      const deg = new Map(); for (const sg of cur) { deg.set(sg.a, (deg.get(sg.a) || 0) + 1); deg.set(sg.b, (deg.get(sg.b) || 0) + 1); }
      const end = function (id) { const s = net.stations[id]; return s && M.isVirt(s) && deg.get(id) === 1 && (s.xc || dangling.has(id)); };
      const next = cur.filter(function (sg) { if (end(sg.a)) { dangling.add(sg.b); return false; } if (end(sg.b)) { dangling.add(sg.a); return false; } return true; });
      if (next.length === cur.length) return cur;
      cur = next;
    }
  };
  M.xcStub = function (net, lineId) { const all = M.lineSegs(net, lineId), op = new Set(xcPrune(net, all)); return all.filter(function (sg) { return !op.has(sg); }); };
  function lineTopo(net, lineId) {
    const segs = xcPrune(net, M.lineSegs(net, lineId));
    if (!segs.length) return { topo: 'empty', routes: [], stations: [] };
    const adj = new Map();
    const addAdj = function (s, seg, o) { if (!adj.has(s)) adj.set(s, []); adj.get(s).push({ seg: seg, other: o }); };
    for (const sg of segs) { addAdj(sg.a, sg, sg.b); addAdj(sg.b, sg, sg.a); }
    const nodes = Array.from(adj.keys());
    const seen = new Set([nodes[0]]), q = [nodes[0]];
    while (q.length) { const s = q.pop(); for (const e of adj.get(s)) if (!seen.has(e.other)) { seen.add(e.other); q.push(e.other); } }
    if (seen.size < nodes.length) return { topo: 'invalid', reason: '线路不连通', routes: [], stations: realOf(net, nodes), nodes: nodes, adj: adj };
    const out = lineTopoRaw(net, lineId, segs, adj, nodes);
    return virtualize(net, out);
  }
  const realOf = function (net, ids) { return ids.filter(function (s) { return !M.isVirt(net.stations[s]); }); };
  // 虚拟节点收缩（v3.0）：路线的站序 st 只保留真实车站，nodes 为含虚拟节点的完整节点序列（与 segs 一一对应）；
  // 线路端点不能是虚拟节点（列车要在车站折返）
  function virtualize(net, tp) {
    if (!tp.routes || !tp.routes.length) { if (tp.stations) { tp.nodes = tp.stations; tp.stations = realOf(net, tp.stations); } return tp; }
    tp.nodes = tp.stations; tp.stations = realOf(net, tp.stations);
    if (tp.nodes.length === tp.stations.length) { for (const rt of tp.routes) rt.nodes = rt.st; return tp; }
    for (const rt of tp.routes) {
      rt.nodes = rt.st;
      if (!rt.loop && (M.isVirt(net.stations[rt.st[0]]) || M.isVirt(net.stations[rt.st[rt.st.length - 1]]))) return { topo: 'invalid', reason: '线路不能在虚拟节点结束（端点要放在车站上）', virtualEnd: true, routes: [], stations: tp.stations, nodes: tp.nodes, adj: tp.adj };
      rt.st = realOf(net, rt.st);
      if (rt.st.length < 2) return { topo: 'invalid', reason: '线路上至少要有两座车站', routes: [], stations: tp.stations, nodes: tp.nodes, adj: tp.adj };
    }
    if (tp.leaves) tp.leaves = realOf(net, tp.leaves);
    return tp;
  }
  function lineTopoRaw(net, lineId, segs, adj, nodes) {
    const E = segs.length, Vn = nodes.length;
    let maxDeg = 0; const leaves = [];
    for (const s of nodes) { const d = adj.get(s).length; if (d > maxDeg) maxDeg = d; if (d === 1) leaves.push(s); }
    M.sortIds(leaves);
    const line = net.lines[lineId];
    const orient = function (seg, from) { return { id: seg.id, rev: seg.a !== from }; };
    if (E === Vn - 1) {
      // 树：普通线路或支线。起点端（各方向共用的主干一端）：
      // 带支线时只采用玩家明确指定的（rootSet）；否则取离最近分岔站最远的端点，即主干那头（v2.5 玩家反馈：
      // 以前沿用画第一段时的起点站，从支线末端画起的线路会生成「支线末端 ↔ 另一支线末端」的路线，列车到了一支线末端就折返去另一支线）
      const fork = maxDeg > 2;
      let root = (line && line.root && leaves.indexOf(line.root) >= 0 && (!fork || line.rootSet)) ? line.root : null;
      if (!root && fork) {
        const arm = function (lf) {   // 端点到最近分岔站的直线距离之和（格）
          let len = 0, prev = null, cur = lf;
          for (;;) {
            const nx = adj.get(cur).find(function (e) { return e.other !== prev; }); if (!nx) break;
            const A = net.stations[cur], B = net.stations[nx.other]; len += A && B ? Math.hypot(A.x - B.x, A.y - B.y) : 1;
            prev = cur; cur = nx.other; if (adj.get(cur).length > 2) break;
          }
          return len;
        };
        let best = -1;
        for (const lf of leaves) { const a = arm(lf) + (line && lf === line.root ? 1e-6 : 0); if (a > best + 1e-9) { best = a; root = lf; } }
      }
      const bfs = function (src) {
        const par = new Map([[src, null]]), dist = new Map([[src, 0]]), qq = [src];
        let far = src;
        while (qq.length) {
          const s = qq.shift();
          for (const e of adj.get(s)) if (!par.has(e.other)) { par.set(e.other, { s: s, seg: e.seg }); dist.set(e.other, dist.get(s) + 1); qq.push(e.other); if (dist.get(e.other) > dist.get(far)) far = e.other; }
        }
        return { par: par, far: far };
      };
      if (!root) root = maxDeg <= 2 ? leaves[0] : bfs(leaves[0]).far;
      const tr = bfs(root);
      const routes = [];
      for (const lf of leaves) {
        if (lf === root) continue;
        const st = [], sg = [];
        let cur = lf;
        while (cur !== root) { const p = tr.par.get(cur); st.push(cur); sg.push(orient(p.seg, p.s)); cur = p.s; }
        st.push(root);
        st.reverse(); sg.reverse();
        routes.push({ st: st, segs: sg, loop: false });
      }
      // 主线方向（v2.3，支线）：玩家指定的端点站对应的路线排在最前，显示为线路本名；未指定时保持原有顺序与命名
      let main = null;
      if (maxDeg > 2 && line && line.main && line.main !== root && leaves.indexOf(line.main) >= 0) {
        main = line.main;
        const k = routes.findIndex(function (r) { return r.st[r.st.length - 1] === main; });
        if (k > 0) routes.unshift(routes.splice(k, 1)[0]);
      }
      return { topo: maxDeg <= 2 ? 'path' : 'branch', routes: routes, stations: nodes, adj: adj, root: root, leaves: leaves, main: main };
    }
    if (E === Vn && maxDeg === 2) {
      const realN = realOf(net, M.sortIds(nodes.slice()));   // 环线的起点站不能是虚拟节点
      let start = (line && line.root && adj.has(line.root) && !M.isVirt(net.stations[line.root])) ? line.root : (realN[0] || M.sortIds(nodes.slice())[0]);
      const st = [start], sg = [];
      let cur = start, prevSeg = null;
      for (let k = 0; k < E; k++) {
        const opts = adj.get(cur);
        let e = opts[0];
        if (prevSeg && e.seg === prevSeg) e = opts[1];
        else if (!prevSeg && opts.length > 1 && M.idNum(opts[1].other) < M.idNum(opts[0].other)) e = opts[1];
        sg.push(orient(e.seg, cur));
        cur = e.other; prevSeg = e.seg;
        if (cur !== start) st.push(cur);
      }
      return { topo: 'loop', routes: [{ st: st, segs: sg, loop: true }], stations: nodes, adj: adj, root: start };
    }
    return { topo: 'invalid', reason: E === Vn ? '环线上不能再接支线（可另建新线路）' : '线路含多个闭环', routes: [], stations: nodes, adj: adj };
  };
  M.TOPO_NAME = { path: '普通线路', loop: '环线', branch: '支线', empty: '无轨道', invalid: '形态无效' };

  // 拆除后线路不连通时自动拆分
  M.normalizeLines = function (net) {
    const notes = [];
    for (const lid of Object.keys(net.lines)) {
      const segs = M.lineSegs(net, lid);
      if (!segs.length) { if (!net.lines[lid].keep) delete net.lines[lid]; continue; }
      const adj = new Map();
      for (const s of segs) { (adj.get(s.a) || adj.set(s.a, []).get(s.a)).push(s); (adj.get(s.b) || adj.set(s.b, []).get(s.b)).push(s); }
      const comp = new Map(); let nc = 0;
      for (const st of adj.keys()) {
        if (comp.has(st)) continue;
        const q = [st]; comp.set(st, nc);
        while (q.length) { const s = q.pop(); for (const sg of adj.get(s)) { const o = sg.a === s ? sg.b : sg.a; if (!comp.has(o)) { comp.set(o, nc); q.push(o); } } }
        nc++;
      }
      if (nc <= 1) continue;
      const sizes = new Array(nc).fill(0);
      for (const s of segs) sizes[comp.get(s.a)]++;
      let keep = 0; for (let k = 1; k < nc; k++) if (sizes[k] > sizes[keep]) keep = k;
      for (let k = 0; k < nc; k++) {
        if (k === keep) continue;
        const nl = M.newLine(net, net.lines[lid].name + '（拆分）', net.lines[lid].sys);
        keepSpeed(net, lid, nl);
        const moved = segs.filter(function (s) { return comp.get(s.a) === k; });
        for (const s of moved) s.line = nl;
        M.moveLevels(net, lid, nl, moved);
        notes.push(net.lines[lid].name + ' 被拆分，部分区段成为 ' + net.lines[nl].name);
      }
    }
    M.normalizeLevels(net);
    M.pruneServices(net);
    return notes;
  };

  // ---------------- 编辑操作 ----------------
  // 按制式的独立命名序列（v3.29）：地铁「N 号线」、电车「有轨N号线」、公交「公交N路」。
  // 现实里公交线路叫「N 路」而不是「N 号线」（「线」是轨道制式的说法），三套编号各自独立、互不混排。
  // 编号 num 仍取全局最小未用值（颜色与排序用它），只有显示名按制式另算。
  // 城市简称（用于多城市剧本次要城市线路自动命名）：去掉括号与方位词、末尾行政后缀
  M.cityShortName = function (name) {
    let s = String(name || '').trim();
    if (!s) return '';
    s = s.replace(/（.*?）|\(.*?\)/g, '').replace(/(北部|南部|东部|西部)$/, '').trim();
    if (s.length > 2) s = s.replace(/[省市府县区]$/, '');
    return s.trim();
  };
  // 若是多城市剧本（multiCity / dualCity / guangfo）且目标位置（或当前活跃城市）属于次要城市（非 ids[0]），返回城市简称；否则返回 ''
  M.secondaryCityPrefix = function (g, xy) {
    const D0 = (CM.DATA && (CM.DATA.multiCity || CM.DATA.dualCity || CM.DATA.guangfo)) || null;
    const GF = CM.Guangfo;
    const cfg = D0 || (GF && GF.cfg ? GF.cfg() : null);
    if (!cfg || !cfg.ids || cfg.ids.length < 2) return '';
    const primary = cfg.ids[0];
    let cid = null;
    if (xy && g && g.city && g.city.regionAt && Number.isFinite(xy[0]) && Number.isFinite(xy[1])) {
      const rg = g.city.regionAt(xy[0], xy[1]);
      if (rg && rg.account && cfg.ids.indexOf(rg.account) >= 0) cid = rg.account;
    }
    if (!cid && g && g.econ && g.econ.cityAccounts && g.econ.cityAccounts.active && cfg.ids.indexOf(g.econ.cityAccounts.active) >= 0) {
      cid = g.econ.cityAccounts.active;
    }
    if (!cid && g && GF && GF.activeCity) {
      const a = GF.activeCity(g);
      if (a && cfg.ids.indexOf(a) >= 0) cid = a;
    }
    if (!cid || cid === primary) return '';
    return M.cityShortName((cfg.names && cfg.names[cid]) || '');
  };
  // 线路自动命名分类（v5.69）：主城/单城按制式与等级分家族，各自独立占号且优先补连续空号；
  //   地铁普线「N 号线」、快轨/市域快线（M2/M3）「S N 号线」、有轨「有轨N号线」、
  //   公交 普通「公交N路」/ 专用道「快线N路」/ BRT「BRTN路」/ 城际「城际N路」。
  const normLineName = function (s) { return String(s || '').trim().replace(/\s+/g, ''); };
  const lineFamilySpec = function (sys, grade) {
    if (sys === 'tram') return { key: 'tram', re: /^有轨(\d+)号线$/, fmt: function (n) { return '有轨' + n + '号线'; } };
    if (sys === 'bus') {
      const cfg = M.sysCfg('bus'), list = (cfg && cfg.grades) || [];
      const gd = list.find(function (x) { return grade && (x.id === grade || x.name === grade); })
        || list.find(function (x) { return x.id === (cfg && cfg.defaultGrade); }) || list[0];
      const id = gd && gd.id, nm = (gd && gd.name) || '';
      if (id === 'B2' || /专用道/.test(nm)) return { key: 'bus-fast', re: /^快线(\d+)路$/, fmt: function (n) { return '快线' + n + '路'; } };
      if (id === 'B3' || /BRT/i.test(nm)) return { key: 'bus-brt', re: /^BRT(\d+)路$/i, fmt: function (n) { return 'BRT' + n + '路'; } };
      if (id === 'B4' || /城际/.test(nm)) return { key: 'bus-inter', re: /^城际(\d+)路$/, fmt: function (n) { return '城际' + n + '路'; } };
      return { key: 'bus', re: /^公交(\d+)(?:路|号线)$/, fmt: function (n) { return '公交' + n + '路'; } };
    }
    const cfg = sys === 'metro' || !sys ? CFG.metro : M.sysCfg(sys);
    const list = (cfg && cfg.grades) || [];
    const gd = list.find(function (x) { return grade && (x.id === grade || x.name === grade); })
      || list.find(function (x) { return x.id === (cfg && cfg.defaultGrade); }) || list[0];
    const express = gd && (gd.id === 'M2' || gd.id === 'M3' || /快轨|市域|快线/.test(gd.name || ''));
    if (express) return { key: 's', re: /^(?:.*[^A-Za-z])?S(\d+)(?:号线|线)$/i, fmt: function (n) { return 'S' + n + '号线'; } };
    return { key: 'metro', plain: true, fmt: function (n) { return n + ' 号线'; } };
  };
  const plainMetroNum = function (name) {
    const s = normLineName(name);
    if (!/号线$/.test(s)) return 0;
    if (/有轨/.test(s) || /(?:^|[^A-Za-z])S\d+(?:号线|线)$/i.test(s)) return 0;
    const m = /(?:^|[^0-9A-Za-z])(\d+)号线$/.exec(s);
    return m ? +m[1] : 0;
  };
  const lineIsPublic = function (L) {
    if (!L || L.rail) return false;
    const ow = L.owner != null ? L.owner : L.coId;
    return (ow || 0) === 0;
  };
  // 按制式与城市自动生成线路名：
  //   次要城市（广佛→佛山、京阪神→京都/神户/奈良/和歌山、宁马滁→马鞍山/滁州）保持原样：
  //     地铁「城市名N号线」、电车「城市名有轨N号线」、公交「城市名N路」
  //   主城或单城：按线路等级/制式分家族连续编号（见 lineFamilySpec）
  M.autoLineName = function (net, sys, g, xy, grade) {
    const prefixCity = M.secondaryCityPrefix(g, xy);
    if (prefixCity) {
      const esc = prefixCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const took = new Set();
      let re, out;
      if (sys === 'bus') {
        re = new RegExp('^' + esc + '(?:公交)?\\s*(\\d+)\\s*(?:路|号线)$');
        out = function (n) { return prefixCity + n + '路'; };
      } else if (sys === 'tram') {
        re = new RegExp('^' + esc + '有轨\\s*(\\d+)\\s*号线$');
        out = function (n) { return prefixCity + '有轨' + n + '号线'; };
      } else {
        re = new RegExp('^' + esc + '\\s*(\\d+)\\s*号线$');
        out = function (n) { return prefixCity + n + '号线'; };
      }
      for (const l of Object.values((net && net.lines) || {})) {
        if (!l) continue;
        const m = re.exec(String(l.name || '').trim());
        if (m) took.add(+m[1]);
      }
      let n = 1; while (took.has(n)) n++;
      return out(n);
    }
    const c0 = g && g.companies && g.companies[0];
    if (c0 && c0.short) {
      const base = String(c0.short).trim();
      const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const took = new Set();
      let re, out;
      if (sys === 'bus') { re = new RegExp('^' + esc + '\\s*(\\d+)\\s*(?:路|号线)$'); out = function (n) { return base + n + '路'; }; }
      else if (sys === 'tram') { re = new RegExp('^' + esc + '有轨\\s*(\\d+)\\s*号线$'); out = function (n) { return base + '有轨' + n + '号线'; }; }
      else { re = new RegExp('^' + esc + '\\s*(\\d+)\\s*号线$'); out = function (n) { return base + n + '号线'; }; }
      for (const l of Object.values((net && net.lines) || {})) {
        if (!l) continue;
        const m = re.exec(String(l.name || '').trim());
        if (m) took.add(+m[1]);
      }
      let n = 1; while (took.has(n)) n++;
      return out(n);
    }
    const spec = lineFamilySpec(sys, grade);
    const took = new Set();
    for (const l of Object.values((net && net.lines) || {})) {
      if (!lineIsPublic(l)) continue;
      const nm = String(l.name || '').trim();
      if (spec.plain) {
        const k = plainMetroNum(nm);
        if (k) took.add(k);
      } else {
        const m = spec.re.exec(normLineName(nm));
        if (m) took.add(+m[1]);
      }
    }
    let n = 1; while (took.has(n)) n++;
    return spec.fmt(n);
  };
  M.lineNumberFor = function (net, sys) {
    // 公交同时识别新名「公交N路」与旧存档的「公交N号线」，避免读档后重号
    const spec = { tram: /^有轨\s*(\d+)\s*号线$/, bus: /^公交\s*(\d+)\s*(?:号线|路)$/ }[sys];
    if (!spec) return 0;
    const took = new Set();
    for (const l of Object.values(net.lines)) {
      if (!l || l.sys !== sys) continue;
      const m = spec.exec(String(l.name || '').trim());
      if (m) took.add(+m[1]);
    }
    let n = 1; while (took.has(n)) n++;
    return n;
  };
  M.tramLineNumber = function (net) { return M.lineNumberFor(net, 'tram'); };
  const FALLBACK_PALETTE = ['#e4002b', '#b5121b', '#ef7c8e', '#e87722', '#f8a51c', '#ffd100', '#97d700', '#00a651', '#1b7a3e', '#00a3ad', '#009fe3', '#0072ce', '#003da5', '#5b4fa8', '#7d4ea8', '#c06eb8', '#8c5e3c', '#a8a9ad', '#5c6670', '#2a2a2a'];
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = function (n) { return (n + h / 30) % 12; };
    const a = s * Math.min(l, 1 - l);
    const f = function (n) { const c = l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return Math.round(255 * c).toString(16).padStart(2, '0'); };
    return '#' + f(0) + f(8) + f(4);
  }
  function hexToHsl(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return [340, 62, 54];
    const v = parseInt(m[1], 16);
    const r = ((v >> 16) & 255) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }
  function hexRgbDist(a, b) {
    const ma = /^#?([0-9a-f]{6})$/i.exec(a), mb = /^#?([0-9a-f]{6})$/i.exec(b);
    if (!ma || !mb) return 999;
    const va = parseInt(ma[1], 16), vb = parseInt(mb[1], 16);
    return Math.hypot(((va >> 16) & 255) - ((vb >> 16) & 255), ((va >> 8) & 255) - ((vb >> 8) & 255), (va & 255) - (vb & 255));
  }
  M.pickSimilarColor = function (net, baseHex, excludeLid, coId) {
    const base = /^#[0-9a-f]{6}$/i.test(String(baseHex || '')) ? String(baseHex).toLowerCase() : '#d4537e';
    const usedCols = [];
    const sameCoCols = [];
    if (net && net.lines) {
      for (const lid in net.lines) {
        if (excludeLid && lid === excludeLid) continue;
        const L = net.lines[lid];
        if (!L || !L.color) continue;
        const c = String(L.color).toLowerCase();
        usedCols.push(c);
        if (coId != null) {
          const ow = L.owner != null ? L.owner : (L.coId != null ? L.coId : 0);
          if (ow === coId) sameCoCols.push(c);
        }
      }
    }
    const okColor = function (c, minAllDist, minCoDist) {
      if (usedCols.indexOf(c) >= 0) return false;
      for (let i = 0; i < usedCols.length; i++) if (hexRgbDist(c, usedCols[i]) < minAllDist) return false;
      if (minCoDist > 0 && sameCoCols.length) {
        for (let i = 0; i < sameCoCols.length; i++) if (hexRgbDist(c, sameCoCols[i]) < minCoDist) return false;
      }
      return true;
    };
    const [h0, s0, l0] = hexToHsl(base);
    // 同色系近似色偏移：[色相偏移°, 饱和度偏移%, 明度偏移%]，兼顾深浅底图辨识度与同公司多线层次
    const offsets = [
      [0, 0, 0], [14, 6, -9], [-14, 6, 9], [24, -6, 8], [-24, -6, -9],
      [10, -14, 14], [-10, 10, -14], [34, 2, -6], [-34, 2, 7],
      [18, 12, -16], [-18, 12, 13], [40, -10, 11], [-40, -10, -12],
      [6, 14, -18], [-6, -16, 16], [28, 10, -13], [-28, 10, 14],
      [44, 6, -8], [-44, 6, 10], [16, -20, 15], [-16, -18, -16],
      [36, 14, -17], [-36, 14, 15], [22, -12, -18],
    ];
    for (const [dh, ds, dl] of offsets) {
      const cand = (dh === 0 && ds === 0 && dl === 0)
        ? base
        : hslToHex((h0 + dh + 360) % 360, U.clamp(s0 + ds, 36, 92), U.clamp(l0 + dl, 26, 66));
      if (okColor(cand, 30, 42)) return cand;
    }
    for (let k = 1; k <= 64; k++) {
      const sign = k % 2 ? 1 : -1;
      const dh = sign * (8 + ((k * 13) % 37));
      const dl = (((k * 3) % 7) - 3) * 6;
      const ds = (((k * 5) % 5) - 2) * 8;
      const cand = hslToHex((h0 + dh + 360) % 360, U.clamp(s0 + ds, 34, 92), U.clamp(l0 + dl, 24, 68));
      if (okColor(cand, 20, 28)) return cand;
    }
    for (let k = 1; k <= 64; k++) {
      const sign = k % 2 ? 1 : -1;
      const dh = sign * (5 + ((k * 17) % 41));
      const dl = ((k % 9) - 4) * 5;
      const ds = ((k % 5) - 2) * 9;
      const cand = hslToHex((h0 + dh + 360) % 360, U.clamp(s0 + ds, 32, 92), U.clamp(l0 + dl, 22, 70));
      if (okColor(cand, 12, 18)) return cand;
    }
    return M.pickNewLineColor ? M.pickNewLineColor(net, usedCols.length + 1, coId, excludeLid) : base;
  };
  M.pickNewLineColor = function (net, num, coId, excludeLid) {
    const lineCo = function (L) { return (CM.Companies && CM.Companies.lineCo) ? CM.Companies.lineCo(L) : ((L && L.coId) || 0); };
    const targetCo = coId != null ? coId : 0;
    const usedCols = new Set();
    let coCount = 0;
    if (net && net.lines) {
      for (const lid in net.lines) {
        if (excludeLid && lid === excludeLid) continue;
        const L = net.lines[lid];
        if (!L || lineCo(L) !== targetCo) continue;
        coCount++;
        if (L.color) usedCols.add(String(L.color).toLowerCase());
      }
    }
    const cols = (D && D.lineColorsNice && D.lineColorsNice.length) ? D.lineColorsNice : FALLBACK_PALETTE;
    const startIdx = targetCo === 0
      ? Math.max(0, ((num || 1) - 1)) % cols.length
      : (targetCo * 3 + coCount) % cols.length;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[(startIdx + i) % cols.length];
      if (c && !usedCols.has(c.toLowerCase())) return c.toLowerCase();
    }
    const common = (CM.UI && CM.UI.LINE_PALETTE && CM.UI.LINE_PALETTE.length) ? CM.UI.LINE_PALETTE : FALLBACK_PALETTE;
    for (let i = 0; i < common.length; i++) {
      const c = common[i];
      if (c && !usedCols.has(c.toLowerCase())) return c.toLowerCase();
    }
    for (let k = 0; k < 48; k++) {
      const h = ((targetCo * 5 + coCount + 1) * 137.508 + k * 29) % 360;
      const c = hslToHex(h, 68, 46);
      if (!usedCols.has(c)) return c;
    }
    return cols[startIdx];
  };
  M.newLine = function (net, name, sys, coId) {
    const used = new Set(Object.values(net.lines).map(function (l) { return l.num; }));
    let num = 1; while (used.has(num)) num++;
    const id = M.newId(net, 'l');
    const cid = coId != null ? coId : 0;
    const prefix = { tram: '有轨', bus: '公交' }[sys];
    const suffix = sys === 'bus' ? '路' : '号线';
    const auto = prefix ? prefix + M.lineNumberFor(net, sys) + suffix : (num + ' 号线');
    net.lines[id] = { id: id, num: num, name: name || auto, color: M.pickNewLineColor(net, num, cid), root: null, coId: cid, coHist: [[0, cid]] };
    if (prefix) {
      const cfg = CFG[sys];
      net.lines[id].sys = sys; net.lines[id].grade = cfg.defaultGrade; net.lines[id].speed = cfg.defaultSpeed;
    } else if (sys && CFG.systems && CFG.systems[sys] && sys !== (CFG.systems.def || 'metro')) {
      // v3.97：单轨、市域快轨这类本图专属制式：只记制式与默认参数，线路仍按「N 号线」编号
      const cfg = M.sysCfg(sys);
      net.lines[id].sys = sys;
      if (cfg.grades) net.lines[id].grade = cfg.defaultGrade;
      if (cfg.defaultSpeed || cfg.defaultKmh) net.lines[id].speed = cfg.defaultSpeed || cfg.defaultKmh;
    }
    return id;
  };
  // 线路徽标（线路图端点、图例、跟随卡）：取当前名称，改名后随之变化（玩家反馈：以前一直显示开局时的编号）
  // 「3 号线」→ 3，「S1 线」→ S1，「机场 2 号线」→ 机场2，「机场快线」→ 机场，「Airport Express」→ AE
  M.lineBadge = function (L) {
    const raw = String((L && L.name) || '').trim();
    const core = raw.replace(/\s+/g, ' ').replace(/号线?|线路?/g, '').trim() || raw, tight = core.replace(/\s+/g, '');
    if (!tight) return String((L && L.num) || '•');
    if (/^[\x00-\x7f]+$/.test(core)) {
      const num = /\d+[A-Za-z]?/.exec(core);
      if (num) return (/^[A-Za-z]\d/.test(tight) ? tight.slice(0, 3) : num[0]);
      return core.indexOf(' ') > 0 ? core.split(' ').map(function (w) { return w.charAt(0).toUpperCase(); }).join('').slice(0, 3) : tight.slice(0, 3);
    }
    // 中文（玩家反馈）：徽标要保留「地名前缀 + 制式简称 + 编号」，不再硬截 2–3 字把编号/制式切掉。
    //   和含公交1号 → 和含公交1；公交101路 → 公交101；和含有轨电车1 → 和含有轨1。
    // 制式全称缩写仅在徽标显示层，不改线路本名（line.name）与存档；去掉尾部单位字，保留到最后一个数字为止。
    let zh = tight.replace(/有轨电车/g, '有轨').replace(/公共汽车/g, '公交').replace(/[号路线]+$/, '');
    const withNum = /^(.*\d)/.exec(zh);   // 贪婪匹配到最后一个数字，丢掉其后的单位字
    if (withNum) return withNum[1];
    return Array.from(zh).slice(0, 2).join('') || tight;
  };
  // ---------------- 线路运行速度（v2.5 玩家反馈） ----------------
  // ---------------- 制式（地铁 / 有轨电车 / 公共汽车） ----------------
  // 线路用 sys 区分制式；缺省是地铁，所以旧存档与既有地图不需要迁移。
  // 三种制式共用一套建线/编译/仿真骨架，只在参数与几何校验上分制式：
  //   sys 缺省或 'metro' → CFG.metro；'tram' → CFG.tram；'bus' → CFG.bus。
  // 避免散落的二元判断：所有「哪种制式」都收敛到 sysOf / cfgOf 两个函数。
  M.SYS = { metro: 'metro', tram: 'tram', bus: 'bus' };
  // ---- Starry 式制式查询（v3.93）：统一从 CFG.systems 这张表读制式元数据 ----
  // line.sys 缺省 = metro（旧档与老地图不用迁移）；systemId 是权威入口，sysOf 保留为兼容别名。
  M.systemId = function (L) {
    let s = L && L.sys;
    if (s === 'intercity' && !(CFG.systems && CFG.systems.intercity) && CFG.systems && CFG.systems.hsr) s = 'hsr';
    return CFG.systems && CFG.systems[s] ? s : (CFG.systems ? CFG.systems.def : 'metro');
  };
  M.system = function (L) { return (CFG.systems && CFG.systems[M.systemId(L)]) || null; };
  M.systemOpen = function (id, year) {
    if (id === 'metro') return true;
    const s = CFG.systems && CFG.systems[id];
    return !!(s && year >= (s.from || 0));
  };
  M.systemTypes = function (L) {
    const s = M.system(L);
    return (s && s.types) || ['underground', 'surface', 'elevated'];
  };
  M.sysOf = function (L) { return M.systemId(L); };
  // 制式参数：'metro' 用 CFG.metro，'tram'/'bus' 用各自的完整配置；其余制式（单轨、市域快轨）在制式表里
  // 只写差异项，这里以地铁参数打底再叠加，缓存按「当前制式表对象」区分（切地图时整表会被换掉）。
  const sysCfgCache = new WeakMap();
  M.sysCfg = function (id) {
    if (!id || id === 'metro') return CFG.metro;
    if (CFG[id] && (id === 'tram' || id === 'bus')) return CFG[id];
    const T = CFG.systems; if (!T) return CFG.metro;
    let m = sysCfgCache.get(T); if (!m) sysCfgCache.set(T, m = new Map());
    let cfg = m.get(id);
    if (!cfg) {
      const entry = T[id] || {};
      cfg = Object.assign({}, CFG.metro, entry);
      // 制式表里的 list/name 等元数据不参与参数合并
      delete cfg.list; delete cfg.def; delete cfg.name; delete cfg.short; delete cfg.tip;
      m.set(id, cfg);
    }
    return cfg;
  };
  M.cfgOf = function (L) { return M.sysCfg(M.systemId(L)); };
  M.isTram = function (L) { return M.sysOf(L) === 'tram'; };
  M.isBus = function (L) { return M.sysOf(L) === 'bus'; };
  M.isIntercity = function (L) { return M.sysOf(L) === 'hsr' && ((M.sysGrade(L) || {}).id === 'IC'); };
  M.isHsr = function (L) { return M.sysOf(L) === 'hsr'; };
  M.isFastRail = function (L) { return M.sysOf(L) === 'hsr'; };
  // 轻轨类（电车+公交）：站台小、站距密、造价折扣、共用一套垂直分层换乘规则
  M.isLight = function (L) { const s = M.sysOf(L); return s === 'tram' || s === 'bus'; };
  // 制式名称：优先取制式表里的 name（单轨、市域快轨这些本图专属制式都靠它），旧制式回落到固定表
  M.sysName = function (L) { const s = M.system(L); return (s && s.name) || { metro: '地铁', tram: '有轨电车', bus: '公共汽车', intercity: '城际铁路', hsr: '高速铁路' }[M.sysOf(L)] || M.sysOf(L); };
  // 站台规模的显示名按制式取值（v3.39）：公交的 L 档叫「BRT 站台」，其余沿用 小型/中型/大型
  M.sizeText = function (L, size) {
    const cfg = M.cfgOf(L);
    return (cfg && cfg.sizeName && cfg.sizeName[size]) || CFG.metro.sizeName[size] || size;
  };
  // 公交是虚拟线路：不铺轨道、只在路面画线与站牌，因此不计拆迁补偿（config.noDemolition）；
  // 也只修地面线路与车站（config.surfaceOnly）。这两条按制式配置读取，便于以后调参。
  M.noDemolition = function (L) { return !!(L && M.cfgOf(L).noDemolition); };
  M.surfaceOnly = function (L) { return !!(L && M.cfgOf(L).surfaceOnly); };
  // 判定车站是否仅服务公交（含尚未接线的公交站牌）或仅服务有轨电车
  M.isBusStation = function (net, sid, st) {
    const s = st || (net && net.stations && net.stations[sid]);
    if (!s) return false;
    const lids = (net && sid && M.stationLines) ? (M.stationLines(net, sid) || []) : [];
    if (lids.length > 0) return lids.every(function (l) { return net.lines[l] && M.isBus(net.lines[l]); });
    return s.sys === 'bus';
  };
  M.isTramStation = function (net, sid, st) {
    const s = st || (net && net.stations && net.stations[sid]);
    if (!s) return false;
    const lids = (net && sid && M.stationLines) ? (M.stationLines(net, sid) || []) : [];
    if (lids.length > 0) return lids.every(function (l) { return net.lines[l] && M.isTram(net.lines[l]); });
    return s.sys === 'tram';
  };
  // 车站日常运营成本（万元/日）：按服务该站的线路制式取 stationOps 系数（Starry 1.6 的做法）。
  // 一站被多种制式共用时取最大系数（成本就高不就低）；没有线路时按地铁口径。
  M.stationDailyOf = function (net, sid) {
    const st = net && net.stations && net.stations[sid];
    const base = (CFG.ops.stationDaily && CFG.ops.stationDaily[st && st.size]) || 0;
    const ls = (net && M.stationLines(net, sid)) || [];
    let f = 1;
    for (const lid of ls) {
      const L = net.lines[lid]; if (!L) continue;
      const gd = M.sysGrade(L), s = M.system(L);
      const opsK = (gd && gd.stationOps) || (s && s.stationOps) || 1;
      if (opsK > f) f = opsK;
    }
    return base * f;
  };
  // 电车的「服务等级」= 四档路权（T1 混行 / T2 专用道 / T3 快速 / T4 独立路基），
  // 与运行速度无关（v3.24）：速度是运营参数，档位只管路权、道口、造价与最长编组
  // 制式等级表：地铁 M1–M3（普线/快轨/市域快线）、电车 T1–T3 路权、公交 B1–B4 路权
  M.sysGrade = function (L) {
    const cfg = M.cfgOf(L);
    if (!cfg.grades) return null;
    const G = cfg.grades;
    let id = (L && L.grade) || '';
    if (!M.isLight(L)) {
      const sId = M.sysOf(L);
      if (sId === 'hsr') {
        if (id === 'IC1' || id === 'IC2' || id === 'IC3' || id === 'H1') id = 'IC';
        else if (id === 'H2' || id === 'H3') id = 'HSR';
      }
      if (id) { for (const x of G) if (x.id === id) return x; }
      const kmh = (L && L.speed) || (sId === 'hsr' ? 200 : 80);
      let autoId;
      if (sId === 'hsr') autoId = kmh >= 300 ? 'HSR' : 'IC';
      else autoId = kmh > 120 ? 'M3' : (kmh > 80 ? 'M2' : 'M1');
      for (const x of G) if (x.id === autoId) return x;
      return G[0];
    }
    if (!id) id = cfg.defaultGrade;
    if (M.isTram(L) && id === 'T4') id = 'T3';   // 兼容旧存档 T4 独立路基 → T3 封闭道
    for (const x of G) if (x.id === id) return x;
    return G[1] || G[0];
  };
  M.tramGrade = function (L) { return M.sysGrade(L); };   // 兼容旧调用
  M.lineKmh = function (L) {
    // 轻轨类（电车/公交）及分等级铁路（如高铁 IC/HSR）运营速度按各自等级 speedCap 封顶
    const cfg = M.cfgOf(L);
    const gd = (M.isLight(L) || (cfg && cfg.speedCap)) ? M.sysGrade(L) : null;
    let v;
    if (L && L.speed) {
      if (cfg && cfg.speedCap && gd && cfg.speedCap[gd.id]) {
        v = Math.min(L.speed, cfg.speedCap[gd.id]);
      } else v = L.speed;
    } else v = (gd && gd.defaultSpeed) || (cfg && cfg.defaultSpeed) || 80;
    const sys = M.system(L);
    return (sys && sys.maxKmh) ? Math.min(v, sys.maxKmh) : v;
  };
  // 速度档 → 半径/运营成本。表里有就用表；市域快轨这类最高 160 km/h 的制式超出地铁表（40–120），
  // 按最高档等比例外推半径、运营成本略增，保证「快轨的弯道要求更缓」这条成立。
  M.gradeFor = function (kmh) {
    const G = CFG.metro.speedGrades;
    for (const x of G) if (x.kmh === kmh) return x;
    let lo = G[0]; for (const x of G) if (x.kmh <= kmh) lo = x;
    const k = Math.max(1, kmh / lo.kmh);
    return { kmh: kmh, minR: Math.round(lo.minR * k), warnR: Math.round(lo.warnR * k), ops: +(lo.ops * (1 + 0.12 * (k - 1))).toFixed(3), track: lo.track };
  };
  M.speedGrade = function (L) {
    if (M.isLight(L)) {
      const cfg = M.cfgOf(L), g = M.sysGrade(L) || { ops: 1 }, sys = M.system(L);
      // 半径、弯道限速与档位无关（电车 25/40 m；公交 3/6 m 只是几何下限、不构成限制，evaluate 里对公交跳过）。
      // v3.93：优先从 CFG.systems 的 minRK（相对地铁 250/400 m 基准）推导，配置缺失时回退旧字段。
      const base = CFG.metro.speedGrades[2] || { minR: 250, warnR: 400 };
      const rk = (sys && sys.minRK) || 0;
      // minR 用 cfg 的绝对值（公交 3 m 是几何下限，不能按 400×0.012=4.8 反推）；
      // warnR 优先沿用 cfg（公交 6 m、电车 40 m 都是实测值），制式表只在缺字段时兜底。
      const minR = cfg.minRadiusM || (rk ? base.minR * rk : 0);
      const warnR = cfg.warnRadiusM || (rk ? base.warnR * rk : 0);
      return { kmh: M.lineKmh(L), minR: minR, warnR: warnR, ops: g.ops, track: 0, grade: g };
    }
    const v = M.lineKmh(L), sys = M.system(L);
    const rk = (sys && sys.minRK && sys.minRK !== 1) ? sys.minRK : 1;
    const hit = M.gradeFor(v);
    return rk === 1 ? hit : { kmh: hit.kmh, minR: hit.minR * rk, warnR: hit.warnR * rk, ops: hit.ops, track: hit.track };
  };
  // 曲线半径：speedGrade 已按制式给出基准值（地铁 250/400、电车 25/40、公交 3/6 m）。
  // minRK 在 CFG.systems 里是「相对地铁基准的比例」，这里只在 speedGrade 未给出的情况下兜底，
  // 避免与 speedGrade 双重折算（电车 25 m 再乘 0.1 会变成 2.5 m）。
  M.minRadius = function (L) { return M.speedGrade(L).minR; };
  M.warnRadius = function (L) { return M.speedGrade(L).warnR; };
  // 站距下限：**电车不设下限**（v3.24：站密到自己承担旅速损失即可），地铁沿用全局 100 m
  M.spacingOf = function (L) {
    if (M.isLight(L)) return 0;
    const gd = M.sysGrade(L);
    return (gd && gd.minSpacingM) || M.cfgOf(L).minSpacingM || CFG.metro.minSpacingM;
  };
  M.dwellOf = function (L) {
    const gd = M.sysGrade(L);
    return (gd && gd.dwell) || M.cfgOf(L).dwell || CFG.metro.dwell;
  };
  // 每节定员与最长编组随制式：轻轨类再受服务等级限制（混行只适合短车，独立路基才能上长车）；公交不编组（1 辆）
  M.carCapOf = function (L) { return M.isLight(L) ? ((M.sysGrade(L) || {}).carCap || 100) : (M.cfgOf(L).carCap || CFG.metro.carCap); };
  M.carsOf = function (L, size) {
    const cfg = M.cfgOf(L);
    if (!M.isLight(L)) return (cfg.carsBySize || CFG.metro.carsBySize)[size];
    const byPlat = cfg.carsBySize[size] || 1;
    return Math.min(byPlat, (M.sysGrade(L) || {}).maxCars || byPlat);
  };
  // 车站每小时进出站能力：只服务轻轨类线路的站按该制式站台，有地铁线路的站按地铁站台
  M.stationCapOf = function (net, s) {
    if (!s) return 0;
    const ls = (net && M.stationLines(net, s.id)) || [];
    const metro = ls.some(function (l) { return net.lines[l] && !M.isLight(net.lines[l]); });
    // 站台形式（v2.1）：一岛两侧（spanish）站台能力 ×1.5，其余 1；只作用于地铁口径的站台
    const formK = (CFG.metro.platForm && CFG.metro.platForm[M.platForm(s)] && CFG.metro.platForm[M.platForm(s)].cap) || 1;
    if (metro || !ls.length) {
      const anyMono = ls.length && ls.every(function (l) { const L = net.lines[l]; return L && !M.isLight(L) && M.system(L) && M.system(L).stationCap; });
      if (anyMono) { const L0 = net.lines[ls[0]]; return ((M.cfgOf(L0).stationCap || {})[s.size] || CFG.metro.stationCap[s.size] || 0) * formK; }
      return (CFG.metro.stationCap[s.size] || 0) * formK;
    }
    // 一站被多种轻轨制式共用时，取容量较大的那条制式的站台能力
    let cap = 0;
    for (const lid of ls) { const L = net.lines[lid]; if (L && M.isLight(L)) cap = Math.max(cap, (M.cfgOf(L).stationCap || {})[s.size] || 0); }
    return cap || (CFG.metro.stationCap[s.size] || 0) * formK;
  };
  // 按制式取「规模 → 每小时进出站能力」表，供建站 / 改规模 / 批量操作的文案统一使用（v3.30）。
  // 以前这些界面一律用 CFG.metro.stationCap，公交站会显示成 15000 / 35000 人次/时。
  M.capTableFor = function (sys) {
    const c = sys && sys !== 'metro' ? CFG[sys] : null;
    return (c && c.stationCap) || CFG.metro.stationCap;
  };
  // 车站的步行接驳半径：只服务轻轨类的车站按该制式与规模取，其余按地铁口径
  M.accessMOf = function (net, s) {
    if (!s) return CFG.walk.maxAccessM;
    const ls = (net && M.stationLines(net, s.id)) || [];
    if (!ls.length) return CFG.walk.maxAccessM;
    const anyMetro = ls.some(function (l) { return net.lines[l] && !M.isLight(net.lines[l]); });
    if (anyMetro) {
      let bestM = CFG.walk.maxAccessM;
      for (const lid of ls) {
        const L = net.lines[lid]; if (!L || M.isLight(L)) continue;
        const gd = M.sysGrade(L), sys = M.system(L);
        let rM = (gd && gd.accessMaxM) || (sys && sys.accessMaxM) || 0;
        if (L.rail) rM = Math.max(rM, CFG.walk.railAccessM || 2400);
        if (L.grade === 'M3') rM = Math.max(rM, CFG.walk.m3AccessM || 1600);
        if (rM > bestM) bestM = rM;
      }
      return bestM;
    }
    // 一站被电车+公交共用时取较大半径（服务范围就宽不就窄），同时兼顾高等级路权（如 BRT / 城际公交 / 封闭电车）
    let best = 0;
    for (const lid of ls) {
      const L = net.lines[lid];
      if (L && M.isLight(L)) {
        const cfg = M.cfgOf(L), gd = M.sysGrade(L);
        const szM = (cfg.accessM || {})[s.size] || 0;
        const gdM = (gd && gd.accessMaxM) || 0;
        best = Math.max(best, szM, gdM);
      }
    }
    return best || CFG.walk.maxAccessM;
  };
  // 轻轨类能修的车站规模：只有小型与中型（低地板站台 / 候车亭）
  M.sizeOkFor = function (L, size) {
    if (!M.isLight(L)) return true;
    return (M.cfgOf(L).stationSizes || ['S', 'M']).indexOf(size) >= 0;
  };
  // 两座车站之间的站距下限：按共有的线路里最松的一条算（电车与地铁共站时以电车为准，因为它跑得更密）
  M.spacingBetween = function (net, a, b) {
    let out = CFG.metro.minSpacingM;
    const la = M.stationLines(net, a) || [], lb = M.stationLines(net, b) || [];
    for (const lid of la) if (lb.indexOf(lid) >= 0 && net.lines[lid]) out = Math.max(out, M.spacingOf(net.lines[lid]));
    return out;
  };
  // 拆开线路时新线路沿用原线路的运行速度
  // 派生线路（拆分、拆站、拆支线、支线转正）沿用原线路的制式与运营参数。
  // v3.26 修：以前这里只复制了 speed，电车的拆分结果没有 sys / grade，于是新线被当成「地铁」——
  // 表现为「拆出来的全是地铁」，而且它的造车型、票价、渲染都按地铁走。
  // 信号制式与自动化等级（CBTC 1995 年起 34 列/时，GoA4 2010 年起 38 列/时且运营费 -18%；仅限轨道制式，排除公交）
  M.SIGNALS = {
    std: { id: 'std', name: '固定闭塞', fMax: 30, opsK: 1.0, year: 1900, costPerKm: 0 },
    cbtc: { id: 'cbtc', name: 'CBTC 移动闭塞', fMax: 34, opsK: 1.0, year: 1995, costPerKm: 180 },
    goa4: { id: 'goa4', name: 'GoA4 无人驾驶', fMax: 38, opsK: 0.82, year: 2010, costPerKm: 420 },
  };
  M.signalGrade = function (line) {
    if (!line || M.isBus(line)) return M.SIGNALS.std;
    return M.SIGNALS[line.signal] || M.SIGNALS.std;
  };
  M.signalUpgradeCost = function (net, lid, targetId, year) {
    const L = net && net.lines && net.lines[lid];
    const T = M.SIGNALS[targetId];
    if (!L || !T || M.isBus(L)) return 0;
    const cur = M.signalGrade(L);
    const diff = Math.max(0, T.costPerKm - cur.costPerKm);
    if (!diff) return 0;
    let km = 0;
    for (const seg of Object.values(net.segments || {})) if (seg && seg.line === lid) km += (seg.lenM || 1000) / 1000;
    if (km <= 0) km = 1;
    const pi = CM.U.priceIndex ? CM.U.priceIndex(year || CFG.START.y, CFG.cost.inflation, CFG.econBase || 1990) : 1;
    return Math.round(km * diff * pi);
  };
  // 商务座/头等车厢（仅 ≥4 节编组生效）：减少部分定员并略增运营费，换取高票价加成
  M.effBizCars = function (cars, bizCars) {
    const n = Math.max(0, Math.min(2, Math.round(bizCars || 0))), c = Math.max(1, Math.round(cars || 0));
    return c >= 4 ? Math.min(n, c - 2) : 0;
  };
  M.bizCapK = function (cars, bizCars) {
    const c = Math.max(1, cars || 1), b = M.effBizCars(c, bizCars);
    return b > 0 ? Math.max(0.55, 1 - (0.35 * b) / c) : 1;
  };
  M.bizOpsK = function (cars, bizCars) {
    const c = Math.max(1, cars || 1), b = M.effBizCars(c, bizCars);
    return b > 0 ? 1 + (0.12 * b) / c : 1;
  };
  M.bizSeatShare = function (cars, bizCars) {
    const c = Math.max(1, cars || 1), b = M.effBizCars(c, bizCars);
    return b > 0 ? Math.min(0.45, (0.65 * b) / c) : 0;
  };
  const keepSpeed = function (net, from, to) {
    const A = net.lines[from], B = net.lines[to];
    if (!A || !B) return;
    if (A.speed) B.speed = A.speed;
    if (A.sys) B.sys = A.sys;
    if (A.grade) B.grade = A.grade;
    if (A.signal) B.signal = A.signal;
    if (A.fareAdd) B.fareAdd = A.fareAdd;
    if (A.bizCars) { B.bizCars = A.bizCars; if (A.bizMult) B.bizMult = A.bizMult; }
    if (A.owner != null) B.owner = A.owner;
    if (A.coId != null) { B.coId = A.coId; B.coHist = (A.coHist || [[0, A.coId]]).map(function (x) { return x.slice(); }); }
  };
  // ---------------- 运行交路（v2.5 玩家反馈：快慢车、区间车） ----------------
  // 每条线路默认有按顺序停靠所有站的全程交路（不存入 svcs，也不能删除）；line.svcs 记录玩家加开的交路：
  // { id, name, from, to, via, skip }：from / to 为区间端点（缺省为线路端点），via 为支线方向上的一站，skip 为不停靠的车站。
  // 环线的交路只能跳站（首站固定停靠），不能折返。返回所在路线序号与停靠站在路线上的序号；车站已不在线路上时返回 null
  M.svcStops = function (tp, sv) {
    const skip = new Set(sv.skip || []);
    for (let ri = 0; ri < tp.routes.length; ri++) {
      const rt = tp.routes[ri], st = rt.st;
      if (sv.via && st.indexOf(sv.via) < 0) continue;
      if (rt.loop) {
        if (sv.from || sv.to) continue;
        const stops = []; st.forEach(function (s, i) { if (i === 0 || !skip.has(s)) stops.push(i); });
        return stops.length >= 2 ? { ri: ri, stops: stops, loop: true } : null;
      }
      let ia = sv.from ? st.indexOf(sv.from) : 0, ib = sv.to ? st.indexOf(sv.to) : st.length - 1;
      if (ia < 0 || ib < 0 || ia === ib) continue;
      if (ia > ib) { const t = ia; ia = ib; ib = t; }
      const stops = []; for (let i = ia; i <= ib; i++) if (i === ia || i === ib || !skip.has(st[i])) stops.push(i);
      return { ri: ri, stops: stops, ia: ia, ib: ib, loop: false };
    }
    return null;
  };
  M.svcLabel = function (line, sv) { return line.name + ' · ' + sv.name; };
  // 线路调整后清理已失效的交路（区间端点或方向站不再在本线上）；线路形态暂时无效时不动，等草案改好
  M.pruneServices = function (net) {
    for (const lid in net.lines) {
      const L = net.lines[lid]; if (!L.svcs || !L.svcs.length) continue;
      const tp = M.lineTopo(net, lid); if (tp.topo === 'invalid' || tp.topo === 'empty') continue;
      L.svcs = L.svcs.filter(function (sv) { return !!M.svcStops(tp, sv); });
      if (!L.svcs.length) delete L.svcs;
    }
  };
  // 建站的命名偏好：轻轨类（有轨电车、公共汽车）服务社区，站名向住宅/学校倾斜（v3.28）；地铁维持原规则。
  // 公交比电车更贴近社区，复用同一套偏好标志即可（tramHome 即「轻轨类放宽楼盘名」）。
  M.nameOpts = function (sys) { const light = sys === 'tram' || sys === 'bus'; return light ? { tram: true, tramHome: true } : null; };
  M.addStation = function (net, x, y, opts, city) {
    const id = M.newId(net, 's');
    if (opts && opts.virtual) { net.stations[id] = { id: id, name: '虚拟节点', x: x, y: y, size: 'S', type: opts.type || 'underground', v: 1 }; return id; }   // 虚拟节点（v3.0）
    net.stations[id] = { id: id, name: M.suggestName(net, x, y, city, M.nameOpts(opts && opts.sys)), x: x, y: y, size: opts.size || 'M', type: (opts && opts.sys === 'bus') ? 'surface' : (opts.type || 'underground') };
    if (opts && (opts.sys === 'bus' || opts.sys === 'tram')) net.stations[id].sys = opts.sys;
    if (opts && opts.pl && opts.sys !== 'bus' && opts.sys !== 'tram' && opts.pl !== M.defPl(net.stations[id].size) && M.PL_LIST.indexOf(opts.pl) >= 0) net.stations[id].pl = opts.pl;    // 地图外设施的接驳口车站（v2.1）：记下所接通的设施，站名取设施名
    if (opts && opts.pf && opts.sys !== 'bus' && opts.sys !== 'tram' && M.PF_LIST.indexOf(opts.pf) >= 0) net.stations[id].pf = opts.pf;   // 站台形式（v2.1）：岛式 / 侧式 / 一岛两侧
    if (opts && Number.isFinite(opts.ax)) net.stations[id].ax = opts.ax;   // 建站时定下的站台默认方向（弧度）
    if (opts.portal && CM.Fac) {
      const f = CM.Fac.byId(opts.portal);
      if (f) {
        net.stations[id].portal = f.id;
        const used = new Set(Object.values(net.stations).map(function (s) { return s.name; }));
        let nm = CM.Fac.shortName(f); if (used.has(nm)) nm += '接驳';
        net.stations[id].name = nm;
      }
    }
    return id;
  };
  M.findSeg = function (net, lineId, a, b) {
    for (const id in net.segments) {
      const s = net.segments[id];
      if (s.line === lineId && ((s.a === a && s.b === b) || (s.a === b && s.b === a))) return s;
    }
    return null;
  };
  M.addSegment = function (net, lineId, a, b, bends, type) {
    if (!net.stations[a] || !net.stations[b]) return { error: '绘线起点或终点车站已不存在，请重新选择起点' };
    if (a === b) return { error: '起点与终点为同一车站' };
    if (M.findSeg(net, lineId, a, b)) return { error: '该线路已连接这两座车站' };
    const id = M.newId(net, 'g');
    net.segments[id] = { id: id, line: lineId, a: a, b: b, pts: (bends || []).map(function (p) { return [p[0], p[1]]; }), type: type || 'underground', base: null };
    const line = net.lines[lineId];
    if (line && !line.root) line.root = a;
    return { id: id };
  };
  // 对比接管线位时记录端点位置、转弯点与手动站台方向。
  const railAlignment = function (net, s) {
    const a = net.stations[s.a], b = net.stations[s.b];
    if (!a || !b) return null;
    return JSON.stringify([s.a, s.b, a.x, a.y, b.x, b.y, s.pts || [], s.curve || '', a.pd?.[s.line] ?? null, b.pd?.[s.line] ?? null]);
  };
  // 在既有轨道上插入车站（拆分段落）
  M.splitSegment = function (net, segId, x, y, opts, city) {
    const seg = net.segments[segId];
    const ctrl = M.segControl(net, seg);
    const g = M.geomFromControl(ctrl, seg.type, city);
    const d = U.distToPoly(x, y, g.pts);
    const si = U._i, st = U._t;
    const px = g.pts[si][0] + (g.pts[si + 1][0] - g.pts[si][0]) * st, py = g.pts[si][1] + (g.pts[si + 1][1] - g.pts[si][1]) * st;
    let span = 0;
    for (let k = 0; k + 1 < g.spanStart.length; k++) if (si >= g.spanStart[k]) span = k;
    const bends = seg.pts || [];
    // 几何控制点含两端站台点时，跨度编号需减去起点站台段
    const offset = ctrl.length === bends.length + 4 ? 1 : 0;
    const nb = U.clamp(span - offset, 0, bends.length);
    let before = bends.slice(0, nb), after = bends.slice(nb), curve = seg.curve;
    if (seg.curve === 'smooth') {
      // 平滑曲线上插站：转弯点是控制柄，直接分给两段会改变线形。改为沿原曲线约每 400 m 取一个经过点（离车站至少 200 m），
      // 两段按「穿过转弯点」重建，保持原来的走向
      const cum = g.cum, pts = g.pts;
      const pick = function (i0, i1) { const out = []; let last = cum[i0]; for (let i = i0 + 1; i < i1; i++) { if (cum[i] - cum[i0] < 0.8 || cum[i1] - cum[i] < 0.8) continue; if (cum[i] - last >= 1.6) { out.push([pts[i][0], pts[i][1]]); last = cum[i]; } } return out; };
      before = pick(0, si); after = pick(si + 1, pts.length - 1); curve = undefined;
    }
    const co = M.coTrackSegs(net, seg);   // 共线轨道上插站：共用这段轨道的线路一起停靠新站
    const railSource = function (s) {
      if (!s.tk) return null;
      const alignment = railAlignment(net, s);
      return s.tkSplit ? (s.tkSplit.alignment === alignment ? s.tkSplit.source : null) : alignment;
    };
    const origin = railSource(seg);
    const preserveRail = function (from, source, ids) {
      if (!from.tk) return;
      for (const id of ids) {
        const child = net.segments[id];
        child.tk = from.tk; child.tkE = (from.tkE || []).slice();
        if (from.built) child.built = from.built.slice();
        if (from.noiseBarrier) child.noiseBarrier = true;   // Starry 社区版：拆分后各段都保留已装隔音屏
        child.tkSplit = { source: source, alignment: railAlignment(net, child) };
      }
    };
    const sid = M.addStation(net, px, py, opts && opts.virtual ? Object.assign({}, opts, { type: seg.type }) : opts, city);   // 在轨道上插入的虚拟节点沿用这段轨道的建设方式
    const base = seg.base ? seg.base.slice() : [seg.id];
    delete net.segments[segId];
    const g1 = M.newId(net, 'g'), g2 = M.newId(net, 'g');
    net.segments[g1] = { id: g1, line: seg.line, a: seg.a, b: sid, pts: before, type: seg.type, base: base };
    net.segments[g2] = { id: g2, line: seg.line, a: sid, b: seg.b, pts: after, type: seg.type, base: base };
    if (curve) net.segments[g1].curve = net.segments[g2].curve = curve;
    preserveRail(seg, origin, [g1, g2]);
    const cp = function (list, rev) { const out = list.map(function (p) { return [p[0], p[1]]; }); return rev ? out.reverse() : out; };
    for (const c of co) {
      const m = net.segments[c.id]; if (!m) continue;
      const mb = m.base ? m.base.slice() : [m.id], source = railSource(m);
      delete net.segments[m.id];
      const x1 = M.newId(net, 'g'), x2 = M.newId(net, 'g');
      net.segments[x1] = { id: x1, line: m.line, a: m.a, b: sid, pts: cp(c.rev ? after : before, c.rev), type: m.type, base: mb };
      net.segments[x2] = { id: x2, line: m.line, a: sid, b: m.b, pts: cp(c.rev ? before : after, c.rev), type: m.type, base: mb };
      if (curve) net.segments[x1].curve = net.segments[x2].curve = curve;
      preserveRail(m, source, [x1, x2]);
    }
    // 插入的车站按所在轨道设站台（地下轨道上为地下站台）；绘线接入的新线路另设自己的站台层（天地换乘）
    if (seg.type !== net.stations[sid].type) {
      const st = net.stations[sid]; st.lv = {};
      for (const k in net.segments) { const m = net.segments[k]; if (m.a === sid || m.b === sid) st.lv[m.line] = seg.type; }
      M.normalizeLevels(net);
    }
    return { station: sid, dist: d, co: co.length };
  };
  M.removeSegment = function (net, segId) { delete net.segments[segId]; return M.normalizeLines(net); };
  const dropStation = function (net, sid, notes) {
    const st = net.stations[sid];
    // 付费区换乘通道（v3.94）：车站拆了，连到它的通道一起失效
    if (net.links) for (const id in net.links) { const l = net.links[id]; if (!l) continue; if (l.a === sid || l.b === sid) { delete net.links[id]; if (notes) notes.push('换乘通道随车站拆除'); } }
    const byLine = new Map();
    let keepAlignment = false;
    const ctrlLen = function (pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += U.dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); return L; };
    for (const id in net.segments) {
      const s = net.segments[id];
      if (s.a === sid || s.b === sid) { if (!byLine.has(s.line)) byLine.set(s.line, []); byLine.get(s.line).push(s); }
    }
    for (const entry of byLine) {
      const lid = entry[0], segs = entry[1];
      if (segs.length === 2) {
        const s1 = segs[0], s2 = segs[1];
        if (!st.tk && !M.isVirt(st) && s1.tk && s1.tk === s2.tk) {
          keepAlignment = true;
          continue;
        }
        const o1 = s1.a === sid ? s1.b : s1.a, o2 = s2.a === sid ? s2.b : s2.a;
        // s1: o1 → sid ；s2: sid → o2
        const p1 = s1.a === sid ? (s1.pts || []).slice().reverse() : (s1.pts || []).slice();
        const p2 = s2.a === sid ? (s2.pts || []).slice() : (s2.pts || []).slice().reverse();
        const base = [];
        for (const s of [s1, s2]) { if (s.base) base.push.apply(base, s.base); else base.push(s.id); }
        delete net.segments[s1.id]; delete net.segments[s2.id];
        if (o1 !== o2 && !M.findSeg(net, lid, o1, o2)) {
          const id = M.newId(net, 'g');
          // 两侧建设方式不同时（如一侧地下、一侧高架），合并后的轨道沿用较长一侧的方式；另一侧在草案中按改建计费
          let type = s1.type;
          if (s1.type !== s2.type) {
            const A = net.stations[o1], B = net.stations[o2];
            const l1 = ctrlLen([[A.x, A.y]].concat(p1, [[st.x, st.y]])), l2 = ctrlLen([[st.x, st.y]].concat(p2, [[B.x, B.y]]));
            type = l1 >= l2 ? s1.type : s2.type;
            const other = type === s1.type ? s2.type : s1.type;
            const ln = net.lines[lid];
            notes.push((ln ? ln.name + ' ' : '') + A.name + '—' + B.name + ' 两侧建设方式不同，合并后统一为' + CFG.metro.typeName[type] + '，原' + CFG.metro.typeName[other] + '部分按改建计费');
          }
          net.segments[id] = { id: id, line: lid, a: o1, b: o2, pts: p1.concat([[st.x, st.y]], p2), type: type, base: Array.from(new Set(base)) };
          if (s1.curve && s1.curve === s2.curve) net.segments[id].curve = s1.curve;
          if (s1.noiseBarrier && s2.noiseBarrier) net.segments[id].noiseBarrier = true;   // 两段都装了隔音屏才合并保留
        }
      } else {
        for (const s of segs) delete net.segments[s.id];
      }
      const line = net.lines[lid];
      if (line && line.root === sid) line.root = null;
    }
    if (keepAlignment) net.stations[sid] = { id: sid, x: st.x, y: st.y, type: st.type, size: st.size, name: '虚拟节点', v: 1 };
    else delete net.stations[sid];
  };
  // 合并车站（v3.1 玩家建议：移动车站碰到另一座车站时可以直接合并为换乘站）：from 的区段全部接到 into，from 删除；
  // 两站之间原有的区段去掉，同一线路接到同一对车站的重复区段只留一条；from 各线路的站台层与站台方向带到 into（into 已有该线路时保留 into 的），
  // 规模取两站中较大的。虚拟节点和接管来的车站不合并。之后统一整理线路
  const SIZE_RANK = { S: 0, M: 1, L: 2, XL: 3 };
  M.canMerge = function (net, from, into) {
    const A = net.stations[from], B = net.stations[into];
    return !!(A && B && from !== into && !M.isVirt(A) && !M.isVirt(B) && !A.tk && !B.tk);
  };
  M.mergeStations = function (net, from, into) {
    if (!M.canMerge(net, from, into)) return { error: '这两座车站不能合并（虚拟节点或接管来的车站）' };
    const A = net.stations[from], B = net.stations[into], linesA = M.stationLines(net, from), linesB = new Set(M.stationLines(net, into));
    const keepStation = function (sid) { return sid === from ? into : sid; };
    for (const lid of linesA) {
      const L = net.lines[lid], alreadyStops = linesB.has(lid);
      // 站点仍在原线路上，只是编号变了。先更新交路引用，再移除真正失效的交路。
      L.root = keepStation(L.root);
      if (L.main === from) L.main = into;
      for (const sv of L.svcs || []) {
        if (sv.from === from) sv.from = into;
        if (sv.to === from) sv.to = into;
        if (sv.via === from) sv.via = into;
        if (sv.skip && sv.skip.includes(from)) sv.skip = alreadyStops ? sv.skip.filter(sid => sid !== from) : sv.skip.map(keepStation);
      }
      if (alreadyStops) continue;
      const lv = M.platType(A, lid); if (lv !== M.platType(B, lid)) { B.lv = Object.assign({}, B.lv || {}); B.lv[lid] = lv; }
      if (A.pd && A.pd[lid] != null) { B.pd = Object.assign({}, B.pd || {}); B.pd[lid] = A.pd[lid]; }
    }
    const plA = M.platLen(A), plB = M.platLen(B);
    if ((SIZE_RANK[A.size] || 0) > (SIZE_RANK[B.size] || 0)) B.size = A.size;
    if (A.pl || B.pl) { const pl = (SIZE_RANK[plA] || 0) > (SIZE_RANK[plB] || 0) ? plA : plB; if (pl !== M.defPl(B.size)) B.pl = pl; else delete B.pl; }
    const seen = new Set();
    for (const id in net.segments) {
      const s = net.segments[id];
      if (s.a === from) s.a = into;
      if (s.b === from) s.b = into;
      if (s.a !== into && s.b !== into) continue;
      if (s.a === s.b) { delete net.segments[id]; continue; }
      const key = s.line + '|' + (s.a === into ? s.b : s.a);
      if (seen.has(key)) delete net.segments[id]; else seen.add(key);
    }
    // 合并留在草案里，撤销和重做随线网恢复。连续合并直接指向最终保留站。
    const merges = net.stationMerges || (net.stationMerges = {});
    for (const sid in merges) if (merges[sid] === from) merges[sid] = into;
    merges[from] = into;
    delete net.stations[from];
    return { ok: true, notes: M.normalizeLines(net) || [] };
  };
  M.removeStation = function (net, sid) {
    const notes = [];
    dropStation(net, sid, notes);
    return notes.concat(M.normalizeLines(net) || []);
  };
  // 批量拆除：先拆所选轨道（两端都选中的区段不再被「轨道直连」接回），再拆所选车站，最后统一整理线路，
  // 中途不产生临时拆分的线路，线路名称与编号留给剩余的主要部分
  M.removeMany = function (net, stations, segs) {
    const notes = [];
    for (const id of segs || []) delete net.segments[id];
    for (const id of stations || []) if (net.stations[id]) dropStation(net, id, notes);
    return Array.from(new Set(notes.concat(M.normalizeLines(net) || [])));
  };
  // 拆除预览：按实际拆除规则在副本上执行，比较前后网络（直连保留、断开环线、取消支线、失去换乘或服务）
  M.demolishImpact = function (net, target) {
    const after = M.clone(net);
    const notes = target.kind === 'many' ? M.removeMany(after, target.stations, target.segs) : target.kind === 'station' ? M.removeStation(after, target.id) : M.removeSegment(after, target.id);
    const removed = [], added = [], lines = [], lost = [], lostXfer = [];
    for (const id in net.segments) if (!after.segments[id]) removed.push(id);
    for (const id in after.segments) if (!net.segments[id]) added.push(id);
    const nm = function (n, sid) { return n.stations[sid] ? n.stations[sid].name : ''; };
    for (const sid of target.kind === 'many' ? target.stations : target.kind === 'station' ? [target.id] : []) if (!M.isVirt(net.stations[sid]) && M.stationLines(net, sid).length >= 2) lines.push('换乘站「' + nm(net, sid) + '」将消失');
    for (const id of added) { const s = after.segments[id], L = after.lines[s.line]; lines.push((L ? L.name : '') + ' 轨道直连 ' + nm(after, s.a) + '—' + nm(after, s.b) + '（保留运营）'); }
    for (const lid in net.lines) {
      const t0 = M.lineTopo(net, lid), L = net.lines[lid];
      if (t0.topo === 'empty') continue;
      if (!after.lines[lid] || !M.lineSegs(after, lid).length) { lines.push(L.name + ' 将被整条拆除'); continue; }
      const t1 = M.lineTopo(after, lid);
      if (t0.topo === 'loop' && t1.topo !== 'loop') lines.push(L.name + ' 环线断开，变为普通线路');
      else if (t0.topo === 'branch' && t1.topo === 'path') lines.push(L.name + ' 的支线将取消');
    }
    for (const t of notes || []) lines.push(t);
    for (const sid in after.stations) {
      if (M.isVirt(after.stations[sid])) continue;
      const a = M.stationLines(net, sid).length, b = M.stationLines(after, sid).length;
      if (a >= 1 && b === 0) { lost.push(sid); lines.push('「' + nm(after, sid) + '」将失去线路服务（车站保留）'); }
      else if (a >= 2 && b < 2) { lostXfer.push(sid); lines.push('「' + nm(after, sid) + '」不再是换乘站'); }
    }
    return { after: after, removed: removed, added: added, lost: lost, lostXfer: lostXfer, lines: lines };
  };
  // 网络完整性：区段两端车站与所属线路必须存在（异常编辑据此回滚）
  M.validate = function (net) {
    for (const id in net.segments) {
      const s = net.segments[id];
      if (!net.stations[s.a] || !net.stations[s.b]) return '轨道 ' + id + ' 的端点车站不存在';
      if (!net.lines[s.line]) return '轨道 ' + id + ' 所属线路不存在';
    }
    return null;
  };
  M.stationLines = function (net, sid) {
    const set = new Set(), near = M.segsAt(net, sid);
    if (near) for (const s of near) set.add(s.line);
    else for (const id in net.segments) { const s = net.segments[id]; if (s.a === sid || s.b === sid) set.add(s.line); }
    return Array.from(set);
  };

  // 车站命名（v3.20）：按现实中轨道交通车站的命名规则派生。
  // 依据《地名管理条例》与武汉 / 广州 / 西安三地的《轨道交通车站命名规则》，口径一致：
  //   专名依次取「片区地名（村、镇、街道等历史地名）→ 标志性公共场所（交通枢纽、名胜古迹、文体场馆、
  //   科研院校）→ 道路名称」；一般不用住宅楼盘、企业字号、商标与商业性建筑名称；专名以 2~5 字为宜，
  //   不用标点、不用「A·B」双站名。
  // 落到这张图上：市区的片区地名稀少，实际落在「公共设施 / 道路」，郊野则以镇村名为先——这与马鞍山
  // 本地习惯也一致（宁马线就是「湖北路·二中」「湖南路·安工大」「雨山东路」这类路名站）。
  // 地名库第 5 项是命名类目：1 路名 / 2 商业设施 / 3 真实公交站名 / 4 大学·学校·文化场馆 /
  // 5 交通枢纽 / 6 城市广场等确认过的公共开放空间，0 普通。
  // 只有通名、没有专名的词（单独出现时不能当站名；「长途汽车站」这类本地惯用名走 PLAIN_OK 白名单）
  const GENERIC = /^(博物馆|图书馆|美术馆|文化馆|展览馆|纪念馆|艺术馆|科技馆|会展中心|会议中心|体育馆|体育中心|大剧院|规划展示馆|陈列馆|展示馆|广场|公园|火车站|汽车站|客运站|机场|码头|港口|车站|医院|卫生院|学校|学院|大学|中学|小学|幼儿园|党校|体育场)$/;
  // 规则里的禁止项：标点与双站名、企业字号、楼盘名
  const NAME_PUNCT = /[·・+＋\-—…、,，.。()（）《》\/\\|｜]/;
  const NAME_BIZ = /有限公司|公司$|集团|厂$|银行|证券|保险|口腔|门诊|药房|药店|超市|专卖|营业厅|售楼|物业|管理处|管委会|村委会|居委会|村部|委员会|服务站|分局|支队|中队|项目部|办公室|酒店|宾馆|饭店|驾校|托儿所|幼儿园|实验班|教学点/;
  const NAME_HOME = /小区|花园$|家园$|公馆$|华府|公寓|别墅|庄园$|山庄$|苑$|期$|幢|号楼|雅居|名邸|府邸|[一二三四五六七八九十]村$/;
  const NAME_JUNK = /口袋公园|[A-Za-z0-9]/;      // 规则要求用字规范：不用外文、数字与「口袋公园」这类临时叫法
  // 通名表之外的零散地标：确认过、且确实是本地惯用的站名（「工人电影院」「花鸟市场」这类老地名）
  const PLAIN_OK = new Set(['工人电影院', '花鸟市场', '新三馆', '十二亭桥', '人头矶', '长途汽车站']);
  // 只有行政级别 + 通名的名字（「县博物馆」「市图书馆」）没有真正的专名，不能当站名
  const ADMIN_GENERIC = /^[市县区省]?(博物馆|图书馆|文化馆|美术馆|体育馆|体育中心|人民医院|中医院|档案馆|体育场)$/;
  const okName = function (n, opts) {
    if (n.length < 2 || n.length > 7) return false;          // 专名过长（「XX高等专科学校」）不适合当站名
    if (NAME_PUNCT.test(n) || NAME_BIZ.test(n) || NAME_JUNK.test(n)) return false;
    // 有轨电车服务社区，站名可向住宅小区倾斜（v3.28）：但仍要求名字本身像地名，
    // 只放开 NAME_HOME 里最「纯楼盘营销」的几种后缀（花园/家园/花苑/佳苑/名邸…），
    // 「期/幢/号楼/村」等仍拦住，避免「新城小区四期」这类进站名。地铁一律维持原样。
    if (NAME_HOME.test(n) && !(opts && opts.tramHome)) return false;
    if (/^[\u4e00-\u9fa5](公园|游园|广场)$/.test(n)) return false;   // 「政公园」「小游园」这类只剩通名的残名
    return !GENERIC.test(n) && !ADMIN_GENERIC.test(n);
  };
  // 铁路客运站名字集合（v3.28）：取自本地图 kind:'rail' 的地标，是各城市自己的权威站表。
  // 不用 /站$/ 宽泛匹配——地名库里的「XX公交站/客运站/变电站/总站」有几十条，会污染站名。
  // 按当前地图缓存，切换地图（CM.useMap）后自动失效。
  let railCache = null;
  const railHubs = function () {
    if (railCache && railCache.data === D) return railCache.set;
    const set = new Set();
    for (const lm of (D.landmarks || [])) if (lm.kind === 'rail' && lm.name) set.add(lm.name);
    railCache = { data: D, set: set };
    return set;
  };
  // 能不能当专名：道路名（类目 1）自带通名；其余要有地名通名（村/镇/公园/寺/院校…），
  // 否则就是企业门牌或无名 POI，不该当站名
  const usable = function (n, c, opts) {
    if (!okName(n, opts)) return false;
    if (railHubs().has(n)) return true;                  // 铁路客运站：最高优先级，直通
    // v4.25：政府机关、标志性商业区、历史景点（亭台楼阁祠坊关渡书院）可以直接当站名，
    // 不论它在地名库里被归到哪一类——这几类是乘客认路最常用的锚点。
    if (GOV_FAC.test(n) || BIZ_LM.test(n) || SCENIC_LM.test(n)) return true;
    if (c === 9) return !!(opts && opts.tramHome);       // 类目 9 住宅楼盘：仅电车放宽时可用
    if (c === 1 || c === 5 || c === 6) return true;      // 路名、交通枢纽、确认过的公共开放空间
    return SETTLE.test(n) || STREET.test(n) || LANDMARK.test(n) || PLAIN_OK.has(n);
  };
  // 名字得像地名才配当站名：聚落要有村/镇/山水等通名，公共场所要是院校、场馆、公园、名胜、枢纽。
  // 地名库的 type 6 混进了大量高德「旅游景点」类商业 POI（哈莉喵坞、五指幻境、徽风报亭…），
  // 不加这道闸，严格分档反而会把它们顶到路名前面。
  const SETTLE = /(门|关|桥|渡|坊|镇|乡|村|社区|庄|冲|圩|郢|集|铺|店|屯|营|畈|埠|岗|岭|坳|坪|墟|坝|堤|滩|口|嘴|湾|塘|洲|山|湖|河|浜|泾|宅|城|埂|套|洼)$/;
  // 城市主干道 vs 小街小巷（南京/上海标准：主干道优先于小巷，横向相交干道最优）
  const ARTERIAL = /(大道|大街|中路|北路|南路|东路|西路|环路|路)$/;
  const ALLEY = /(巷|弄|胡同|条|里|支路)$/;
  const STREET = /(街|巷|弄|胡同|条|里|桥|渡|矶|大道|大街|路)$/;
  const LANDMARK = /(大学|学院)([\u4e00-\u9fa5]{0,4}校区)?$|大学城$|党校$|博物馆$|图书馆$|科技馆$|美术馆$|纪念馆$|展览馆$|文化馆$|艺术馆$|大剧院$|会展中心$|奥体中心$|体育中心$|体育馆$|体育场$|公园$|游园$|景区$|风景区$|寺$|庵$|庙$|教堂$|塔$|遗址$|古墓$|故居$|陵园$|动物园$|植物园$|车站$|机场$|码头$|港$|医院$|卫生院$|校区$/;
  // 南京/上海地铁站名规范：稳定政务/公共地标进 Kind 3；商业广场/商厦/百货大楼降权至 Kind 5（禁止商业冠名压过老地名与公共设施）
  const GOV_FAC = /(人民政府|政府|街道办|街道办事处|管委会|管理委员会|行政服务中心|政务服务中心|市民中心|市民广场|法院|检察院|公安局|车管所)$/;
  const BIZ_LM = /(广场|商圈|商业街|步行街|天地|商厦|百货大楼|购物中心|商业城)$/;
  const SCENIC_LM = /(亭|台|阁|楼|祠|坊|关|渡|书院|石刻|碑园|古渡)$/;
  const WEAK_FAC = /文化馆$|文化活动中心$|群众艺术馆$|档案馆$|少年宫$|游园$|职工活动中心$/;
  // 6 级南京/上海命名权重：
  //  -1 综合交通枢纽（铁路客站/机场/主要码头） r=3.0, bon=1.48
  //   1 历史老地名/片区/古镇/村落/自然山水（郊野 4.2 / 市区 2.6） bon=0.96（郊野 0.92）
  //   2 交通枢纽（一般车站/码头/口岸） r=3.0, bon=1.40
  //   3 稳定大型公共设施/文化地标（高校/三甲医院/公园/广场/奥体/政务，不含商业商城） r=2.2, bon=0.72
  //   4 城市主干道（大道/大街/路） r=2.6, bon=0.56（小巷/弄仅 r=1.3, bon=0.14）
  //   5 商业广场/弱设施（BIZ_LM / WEAK_FAC） r=1.2, bon=0.08
  //   6 住宅小区/其他（地铁压底 bon=-1.0，电车/公交适度放宽）
  const KIND_R = [[4.2, 2.6], [3.0, 3.0], [2.2, 2.2], [2.6, 2.6], [1.2, 1.2], [2.4, 2.4]];
  const KIND_BON = [0.96, 1.40, 0.72, 0.56, 0.08, -0.50];
  const kindOf = function (t, c, n) {
    if (railHubs().has(n)) return -1;                            // 综合交通枢纽：最高优先级
    if (c === 5) return 2;                                       // 交通枢纽
    if (GOV_FAC.test(n) || SCENIC_LM.test(n)) return 3;         // 稳定政务设施 / 历史名胜
    if (BIZ_LM.test(n)) return 5;                                // 商业广场/商厦降权（南京/上海反商业冠名原则）
    if (c === 9) return 6;                                       // 住宅楼盘（地铁禁用，仅电车/公交适度放宽）
    if (c === 1) return ALLEY.test(n) ? 5 : 4;                   // 小巷/弄降权，主干道正常参与
    if (c === 2) return 5;                                       // 商业设施
    if (c === 4 || c === 6) return 3;                            // 院校场馆、确认过的城市公共空间
    if (t === 2) return SETTLE.test(n) ? 1 : (ALLEY.test(n) ? 5 : (ARTERIAL.test(n) || STREET.test(n) ? 4 : 6));
    if (t === 1 || t === 5 || t === 6) {
      if (!LANDMARK.test(n)) return 6;
      return WEAK_FAC.test(n) ? 5 : 3;                           // 弱设施按商业档处理
    }
    return 6;
  };
  // 每类候选的「搜索半径（格）」与「知名度加分」；打分 = 距离 - 加分，取最小。
  const kindScore = function (k, ui, c, opts, n) {
    if (k === -1) return { r: 3.0, bon: 1.48 };
    if (k === 1) return { r: KIND_R[0][ui], bon: ui ? 0.96 : 0.92 };
    if (k === 4 && n && ALLEY.test(n)) return { r: 1.3, bon: 0.14 };
    if (opts && opts.tram && c === 9 && k === 6) return { r: 2.0, bon: 0.42 };
    if (opts && opts.tram && k === 3) return { r: 2.6, bon: 0.78 };
    if (k === 6 && !(opts && opts.tramHome)) return { r: 1.2, bon: -1.0 };
    return { r: KIND_R[k - 1][ui], bon: KIND_BON[k - 1] };
  };
  // 空间分桶索引（WeakMap 按 D.places 引用缓存）：京阪神等大图有近 3 万条地名，悬停/建站时全量遍历很慢
  const placeGridCache = new WeakMap();
  const PLACE_CELL = 4;
  function getPlaceGrid(places) {
    let g = placeGridCache.get(places);
    if (g) return g;
    const buckets = new Map();
    const items = places.map(function (p) {
      const t = p[3] || 0, n = p[0], c = p[5] || 0;
      return { n: n, x: p[1], y: p[2], k: kindOf(t, c, n), c: c };
    });
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const key = Math.floor(it.x / PLACE_CELL) + ',' + Math.floor(it.y / PLACE_CELL);
      let arr = buckets.get(key);
      if (!arr) buckets.set(key, arr = []);
      arr.push(it);
    }
    g = { items: items, buckets: buckets };
    placeGridCache.set(places, g);
    return g;
  }
  M.suggestName = function (net, x, y, city, opts) {
    const used = new Set(Object.values(net.stations).map(function (s) { return s.name; }));
    const rg = city && city.regionAt ? city.regionAt(x, y) : null;
    const ui = rg && rg.urban ? 1 : 0;
    const pg = getPlaceGrid(D.places || []);
    const cx = Math.floor(x / PLACE_CELL), cy = Math.floor(y / PLACE_CELL);
    const R = 4; // 4 * 4 = 16 格，覆盖最大锚点半径 14 格
    const near = [];
    for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) {
      const arr = pg.buckets.get((cx + dx) + ',' + (cy + dy));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        near.push({ n: it.n, d: U.dist(x, y, it.x, it.y), k: it.k, c: it.c, s: 0, x: it.x, y: it.y });
      }
    }
    const all = near.length ? near : pg.items.map(function (it) {
      return { n: it.n, d: U.dist(x, y, it.x, it.y), k: it.k, c: it.c, s: 0, x: it.x, y: it.y };
    });
    const cands = [];
    for (const c of all) {
      const sc = kindScore(c.k, ui, c.c, opts, c.n);
      if (c.d > sc.r) continue;
      if (!usable(c.n, c.c, opts)) continue;
      c.s = c.d - sc.bon;
      cands.push(c);
    }
    // 南京/上海规范补充：若周围缺少更优地名，查询 city.roadGroups 主干道（cls>=3 优先，距离 ≤ 1.8 格）
    if (city && city.roadWays && city.roadGroups && city.roadsBuilt) {
      const rr = 1.8;
      const nearby = city.roadWayBk && CM.Geo && CM.Geo.query ? CM.Geo.query(city.roadWayBk, x - rr, y - rr, x + rr, y + rr).map(function (i) { return city.roadWays[i]; }) : city.roadWays;
      for (const way of nearby) {
        const road = city.roadGroups[way.g], name = road && road.name ? road.name.trim() : '';
        if (!name || !city.roadsBuilt[way.g] || (road.flags & 4) || road.cls < 2 || name.length > 7 || !ARTERIAL.test(name) || /高速|快速|匝道/.test(name)) continue;
        if (!okName(name, opts)) continue;
        const bb = way.bbox;
        if (bb && (x < bb[0] - rr || x > bb[2] + rr || y < bb[1] - rr || y > bb[3] + rr)) continue;
        const p = way.p;
        let best = Infinity, bAng = 0;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const d = U.distToSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]);
          if (d < best) { best = d; bAng = Math.atan2(p[i + 3] - p[i + 1], p[i + 2] - p[i]); }
        }
        if (best <= rr) {
          let bon = road.cls >= 3 ? 0.62 : 0.44;
          if (opts && typeof opts.lineAng === 'number') {
            const perp = Math.abs(Math.sin(bAng - opts.lineAng)); // 横向相交干道加分
            if (perp > 0.72) bon += 0.10;
          }
          cands.push({ n: name, d: best, k: 4, c: 1, s: best - bon, x: x, y: y });
        }
      }
    }
    cands.sort(function (a, b) { return (a.s - b.s) || (a.d - b.d); });
    for (const c of cands) { if (!used.has(c.n)) return c.n; }
    // 兜底：宁可「地名 + 方位（东/南/西/北）」，避免机械序号
    const anchors = all.filter(function (c) {
      return usable(c.n, c.c, opts) && c.n.length <= 6 && c.d < 14;
    }).sort(function (a, b) { return a.d - b.d; }).slice(0, 8);
    for (const c0 of anchors) {
      if (!used.has(c0.n)) return c0.n;
      const dx = x - c0.x, dy = y - c0.y;
      const pref = Math.abs(dx) > Math.abs(dy)
        ? (dx > 0 ? ['东', '东南', '东北', '南', '北'] : ['西', '西南', '西北', '南', '北'])
        : (dy > 0 ? ['南', '东南', '西南', '东', '西'] : ['北', '东北', '西北', '东', '西']);
      for (const d of pref) {
        const nm = c0.n + d;
        if (nm.length <= 7 && !used.has(nm) && okName(nm, opts)) return nm;
      }
    }
    const base = rg && !rg.empty ? rg.name.replace(/（.*）/, '') : '新区';
    for (const d of ['', '东', '南', '西', '北', '东南', '西南', '东北', '西北']) {
      const nm = base + d;
      if (nm.length <= 7 && !used.has(nm) && okName(nm, opts)) return nm;
    }
    for (let k = 1; k < 99; k++) { const nm = base + k + '站'; if (!used.has(nm)) return nm; }
    return '新站';
  };
  // 站名候选（#2 + v4.12 重要地点优先）：融合周边重要设施、城市地标、片区聚落名与道路名，抑制清一色 xx 路
  M.stationNameOptions = function (net, sid, city) {
    const st = net && net.stations && net.stations[sid];
    if (!st) return [];
    const used = new Set(Object.values(net.stations).map(function (o) { return o.name; }));
    const rg = city && city.regionAt ? city.regionAt(st.x, st.y) : null;
    const ui = rg && rg.urban ? 1 : 0;
    const lines = M.stationLines(net, sid), firstLine = lines.length ? net.lines[lines[0]] : null;
    const opts = M.nameOpts(firstLine ? M.sysOf(firstLine) : null);
    const cands = [];
    const yr = (city && city.terrainYear) || CFG.START.y;
    const isStreetName = function (n) { return /(路|街|道|巷)$/.test(n) && !/(高铁|铁路|火车|客运|机场|大学|医院|公园|广场|中心|大厦|景区)/.test(n); };

    // 1) 周边重要设施（大学、医院、商圈、体育馆、公园、火车站等）
    if (CM.Fac && CM.Fac.list) {
      for (const f of CM.Fac.list()) {
        if (!f || f.ext) continue;
        if (CM.Fac.active && !CM.Fac.active(f, yr, city)) continue;
        const d = U.dist(st.x, st.y, f.x, f.y);
        if (d > 4.5) continue;
        const nm = CM.Fac.shortName ? CM.Fac.shortName(f) : (f.name || '').replace(/（.*）/, '');
        if (!nm || used.has(nm) || !okName(nm, opts)) continue;
        const bon = (f.T && f.T.hub) ? 2.8 : 2.1;
        cands.push({ n: nm, d: d, s: d - bon, imp: true });
      }
    }

    // 2) 周边城市地标
    for (const lm of (D.landmarks || [])) {
      if (!lm || !lm.name) continue;
      const d = U.dist(st.x, st.y, lm.x, lm.y);
      if (d > 4.2) continue;
      const nm = lm.name.replace(/（.*）/, '');
      if (!nm || used.has(nm) || !okName(nm, opts)) continue;
      cands.push({ n: nm, d: d, s: d - 2.0, imp: true });
    }

    // 3) 地名库：重要地点（枢纽/院校场馆公园/村镇山水）加大半径与加分，纯道路降权
    const impBon = { '-1': 2.6, 1: 1.55, 2: 2.25, 3: 1.85, 5: 0.7 };
    for (const p of (D.places || [])) {
      const t = p[3] || 0, n = p[0], c = p[5] || 0;
      const d = U.dist(st.x, st.y, p[1], p[2]);
      const k = kindOf(t, c, n);
      const sc = kindScore(k, ui, c, opts);
      const imp = (k === -1 || k === 1 || k === 2 || k === 3);
      const maxR = imp ? Math.max(sc.r * 1.45, 3.8) : sc.r * 1.05;
      if (d > maxR || !usable(n, c, opts) || used.has(n)) continue;
      const bon = imp ? (impBon[k] || sc.bon) : (k === 4 ? -0.9 : sc.bon);
      cands.push({ n: n, d: d, s: d - bon, imp: imp && !isStreetName(n) });
    }

    // 4) 附近已建成道路名（作为降权备选，避免铺满 xx 路）
    if (city && city.roadWays && city.roadGroups && city.roadsBuilt) {
      const r = 2.8, ways = city.roadWays;
      const nearby = city.roadWayBk && CM.Geo && CM.Geo.query ? CM.Geo.query(city.roadWayBk, st.x - r, st.y - r, st.x + r, st.y + r).map(function (i) { return ways[i]; }) : ways;
      for (const way of nearby) {
        const road = city.roadGroups[way.g], name = road && road.name ? road.name.trim() : '';
        if (!name || !city.roadsBuilt[way.g] || (road.flags & 4) || used.has(name) || name.length > 12 || !/[路街道巷]$/.test(name) || /高速|快速|匝道/.test(name)) continue;
        const bb = way.bbox;
        if (bb && (st.x < bb[0] - r || st.x > bb[2] + r || st.y < bb[1] - r || st.y > bb[3] + r)) continue;
        const p = way.p;
        let best = Infinity;
        for (let i = 0; i + 3 < p.length; i += 2) { const d = U.distToSeg(st.x, st.y, p[i], p[i + 1], p[i + 2], p[i + 3]); if (d < best) best = d; }
        if (best <= r) cands.push({ n: name, d: best, s: best + 1.35, imp: false });
      }
    }

    cands.sort(function (a, b) { return (a.s - b.s) || (a.d - b.d); });
    const out = [], seen = new Set();
    let streetCnt = 0;
    // 第一遍优先填充重要地点与少量非冲突道路（道路最多占 2 席）
    for (const c of cands) {
      if (seen.has(c.n)) continue;
      const stNm = !c.imp && isStreetName(c.n);
      if (stNm && streetCnt >= 2) continue;
      seen.add(c.n); out.push(c.n);
      if (stNm) streetCnt++;
      if (out.length >= 6) break;
    }
    // 重要地点不足时再用道路名补足
    if (out.length < 4) {
      for (const c of cands) {
        if (seen.has(c.n)) continue;
        seen.add(c.n); out.push(c.n);
        if (out.length >= 4) break;
      }
    }
    return out;
  };

  // ---------------- 选址检查 ----------------
  // 风景区内可设景区站的景点：位于风景区、当前年份已运营的非枢纽重要设施，设施中心约 600 m（2.4 格）内
  M.scenicGate = function (city, x, y) {
    const Fac = CM.Fac; if (!Fac) return null;
    const yr = city.terrainYear || CFG.START.y;
    let best = null, bd = 2.4;
    for (const f of Fac.list()) {
      if (f.T.hub || f.ext) continue;
      const d = U.dist(x, y, f.x, f.y); if (d > bd) continue;
      const c = city.cellAt(f.x, f.y); if (c < 0 || !city.regions[city.region[c]].scenic) continue;
      if (!Fac.active(f, yr, city)) continue;
      best = f; bd = d;
    }
    return best ? { id: best.id, name: Fac.shortName(best) } : null;
  };
  // 修复与旧地名条目完全相同、仍在原命名范围内的错误标签。修订记在线网，之后手动填写的站名不再触发旧规则。
  // 不是「受保护建筑」的地标类型：校园、产业园区/厂区、铁路客站站房、客运码头。
  // 校园与园区本来就可以进线设站；铁路站房（高家冲站、郑蒲港站这类）是新建枢纽，不是文物，
  // 地铁与它换乘必然要从旁边或下方穿过——真要避让时用「地下」表达，不靠「受保护建筑」一刀切。
  const PROT_EXEMPT = { campus: 1, factory: 1, rail: 1, ferry: 1 };
  M.protExempt = function (lm) { return !!(lm && PROT_EXEMPT[lm.kind]); };
  // 受保护的地标：豁免类型（校园、园区、铁路/码头枢纽）不算受保护建筑，可以在场地里设站、修线
  M.protectedLm = function (city, c) { const k = city.protectedId[c] - 1; if (k < 0) return null; const lm = D.landmarks[k]; return lm && !PROT_EXEMPT[lm.kind] ? lm : null; };
  M.repairStationNames = function (net, city) {
    const repair = D.stationNameRepair;
    if (!repair || !net || !net.stations || net.stationNameRevision >= repair.revision) return;
    for (const s of Object.values(net.stations)) {
      if (s.v || s.portal || s.tk || s.customName) continue;
      const candidates = repair.labels.get(s.name);
      const match = candidates && candidates.find(function (p) { return U.dist(s.x, s.y, p[1], p[2]) <= 3.2; });
      if (!match) continue;
      const replacement = match[4];
      s.name = replacement && !Object.values(net.stations).some(function (other) { return other.name === replacement; }) ? replacement : M.suggestName(net, s.x, s.y, city);
    }
    net.stationNameRevision = repair.revision;
  };
  // 第 5 个参数 sys：公交站牌（'bus'）不按轨交口径校验；第 6 个 onRail：地面站允许压在铁路上（在地铁线上建的国铁站台）
  M.checkSite = function (city, x, y, type, sys, onRail) {
    // 公交（v3.40）：站牌立在路边，不需要开挖基坑。现实里老城区、景区门口的公交站随处可见，
    // 所以「历史城区/景区/机场/受保护建筑只能建地下车站」这几条对公交不成立——
    // 否则公交线能穿过这些区域，却一站都设不下去。其余（水面、铁路、区域未开放）照常校验。
    const isBusStop = sys === 'bus';
    // 地图外设施的接驳口（Fac.portal 的注释即为此意：「不受区域开放、水面等选址限制」）：
    // 接驳口本来就开在图缘或邻市的境外地块上（高家冲在南京浦口、铜井在江宁、合肥西缘在西梁山），
    // 若按普通站照常校验，玩家一调整这些接驳口站就会被告知「该区域不开放建设」，线路也永远改不动。
    if (CM.Fac && CM.Fac.portalAt && CM.Fac.portalAt(x, y, 1)) return { ok: true };
    const c = city.cellAt(x, y);
    if (c < 0) return { ok: false, msg: '超出地图范围', how: '把车站移回地图内。' };
    if (city.waterDistAt(x, y) < 0.05) {
      // 窄河道（溪流、水渠、小河）上可以建地下或高架车站；湖面、宽河和海面上都不行
      if (!city.narrowWaterAt(x, y)) return { ok: false, msg: '车站不能建在水面上（' + city.riverNameAt(x, y) + '）', how: '把车站移到岸边；跨江请用两岸的车站之间的轨道（地下为隧道、高架为桥梁）。' };
      if (type === 'surface') { const nm = city.riverNameAt(x, y); return { ok: false, msg: '地面车站不能建在河道上' + (nm === '河道' ? '' : '（' + nm + '）'), how: '改成地下或高架车站，或把车站移到岸边。' }; }
    }
    let rg = city.regions[city.region[c]];
    const lockedHere = city.cellLocked(c);   // 可建设范围按格判断（v2.2，见 City.lockState）
    if (rg.scenic && lockedHere) rg = city.regions[city.lockRegion(c)];   // 未开放区域中的风景区按所在区域算（v2.2）
    // 风景区（v2.1）：一般不能设站；运营中的景点（灵隐寺、动物园等）约 600 m 内可建地下「景区站」，让景点的到访需求能由地铁满足
    let gate = null;
    if (rg.scenic) {
      gate = M.scenicGate(city, x, y);
      if (!gate && !isBusStop) return { ok: false, msg: rg.name + '：风景保护区不能设站', how: '把车站移出保护区，轨道可以地下穿越（需支付风景区环境保护费）；景点约 600 m 内可建地下「景区站」。' };
      if (gate && type !== 'underground' && !isBusStop) return { ok: false, msg: rg.name + '：风景区内只能建地下车站（「' + gate.name + '」景区站）', how: '把建设方式改为「地下」即可在景点附近设站。' };
      // 公交站牌在景区道路边，不需要基坑，也不受「仅景点 600 m 内」限制（v3.40）
    }
    if (!gate && lockedHere) {
      const yr = city.lockState().year[c], lr = city.regions[city.lockRegion(c)];
      if (lr.passOnly) return { ok: false, msg: lr.name + '：市外区域，线路可以穿过，不能设站', how: '把车站移回本市范围；轨道可以从这里穿过（地下、地面、高架都可以）。' };
      // 已开放、但与连片城区隔开的区域：连通后即可建设
      if (city.regionOpen[city.lockRegion(c)]) return { ok: false, msg: rg.name + ' 尚未与已开放城区连通' + (yr ? '（参考 ' + yr + ' 年连通）' : ''), how: '与已开放城区连成一片后即可建设。可推进时间等待相邻区域开放，或把车站移到可以建设的范围。' };
      return { ok: false, msg: rg.name + ' 尚未开放（' + city.lockText(c) + '）', how: !yr ? '该区域不开放建设，请把车站移到其他区域。' : '区域开放前不能建设。可推进时间等待开放，或把车站移到已开放区域。' };
    }
    if (city.heritage && city.heritage[c] && type !== 'underground' && !isBusStop) return city.heritage[c] === 2 ? { ok: false, msg: '「' + city.heritageName(c) + '」只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到保护范围以外。' } : { ok: false, msg: '历史城区「' + city.heritageName(c) + '」只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到历史城区以外。' };
    if (rg.hub && type !== 'underground' && !isBusStop) return { ok: false, msg: rg.name + '照常运营：范围内只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到机场范围以外。' };
    if (city.lu[c] === LU.AIRPORT) {
      if (!D.airport.buildable) return { ok: false, msg: (D.airport.name || '机场') + '仍在运营（' + D.airport.closeYear + ' 年关闭）', how: '机场关闭前不能建设，请把车站移到机场范围以外。' };
      if (type !== 'underground' && !isBusStop) return { ok: false, msg: (D.airport.name || '机场') + '照常运营：范围内只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到机场范围以外。' };
    }
    // 地面铁路（v1.9）：地面车站不能压在运营中的铁路上；地下与高架车站可以
    if (type === 'surface' && !onRail && city.railDist && city.railDist(x, y) < 0.3) return { ok: false, msg: '地面车站不能建在铁路上', how: '把车站移离铁路约 80 m 以上，或改为地下 / 高架车站。' };
    // 受保护建筑（地标级）：地面与高架站不能压在上面，地下站可以——站台在建筑下方、出入口设在周边街区，
    // 与历史城区同一套处理（v3.34：马鞍山南站这类 2026 年新建的枢纽站也在保护名单里，高架线没处可绕）
    const plm = M.protectedLm(city, c);
    if (plm && city.inLandmarkSite(city.protectedId[c] - 1, x, y) && type !== 'underground' && !isBusStop) {
      return { ok: false, msg: '受保护建筑「' + plm.name + '」：地面与高架站不能设在这里', how: '把车站改为地下站（站台在建筑下方，出入口设在周边街区），或移到相邻街区——保护建筑周边仍可通过车站出入口服务。' };
    }    return { ok: true };
  };

  // ---------------- 编译（供模拟与渲染） ----------------
  function legTime(Lm, vmax, a) {
    const dAcc = vmax * vmax / a;
    if (Lm >= dAcc) return Lm / vmax + vmax / a;
    return 2 * Math.sqrt(Math.max(1, Lm) / a);
  }
  M.legTime = legTime;
  // 由全程路线 B 生成一个交路的运营路线：停靠站之外的车站不停车通过（中途不减速，只计首尾一次加减速；不模拟越行站），
  // 编组只受实际停靠车站的站台限制（通过的小站不限制）。设置面板用它预览用时，确认后由 compile 生成
  M.patternRoute = function (C, line, B, sv, plan) {
    const mc = CFG.metro, stops = plan.stops, n = stops.length, loop = !!B.loop, last = B.legSec.length;
    const seq = loop ? stops.concat([last]) : stops, i0 = seq[0], i1 = seq[seq.length - 1];
    const legLenM = [], legSec = [], legSeg = [], legSegs = [], legDly = [], legCongSens = [], stopDist = [], stopPt = [];
    for (const i of seq) { stopDist.push(B.stopDist[i] - B.stopDist[i0]); stopPt.push(B.stopPt[i] - B.stopPt[i0]); }
    for (let k = 0; k + 1 < seq.length; k++) {
      const p = seq[k], q = seq[k + 1], refs = [];
      let L = 0, T = 0, vm = 0, dlySum = 0, csWeighted = 0;
      for (let i = p; i < q; i++) {
        const leni = B.legLenM[i];
        L += leni; T += leni / B.legV[i]; vm = Math.max(vm, B.legV[i]);
        dlySum += B.legDly ? (B.legDly[i] || 0) : 0;
        csWeighted += leni * (B.legCongSens ? (B.legCongSens[i] || 0) : 0);
        for (const r of (B.legSegs ? B.legSegs[i] : [B.segRefs[i]])) refs.push(r);
      }
      legLenM.push(L); legSeg.push(refs[0]); legSegs.push(refs);
      legDly.push(dlySum);
      legCongSens.push(L > 0 ? csWeighted / L : 0);
      legSec.push(q === p + 1 ? B.legSec[p] : Math.max(T + (B.legV[p] + B.legV[q - 1]) / (2 * mc.accel), legTime(L, vm, mc.accel)) + dlySum);
    }
    const pts = B.pts.slice(B.stopPt[i0], B.stopPt[i1] + 1), hs = B.hs.slice(B.stopPt[i0], B.stopPt[i1] + 1), cum = U.cumLen(pts);
    const stIds = stops.map(function (i) { return B.stIds[i]; }), stIdx = stops.map(function (i) { return B.stIdx[i]; });
    const light = M.isLight(line), lcfg = M.cfgOf(line), dwBase = light ? lcfg.dwell : mc.dwell, turn = light ? lcfg.turnaround : mc.turnaround;
    let minCars = 8; for (const s of stIds) minCars = Math.min(minCars, M.carsOf(line, light ? C.net.stations[s].size : M.platLen(C.net.stations[s])));
    let runSec = 0; for (const t of legSec) runSec += t;
    const dw = stops.map(function (i) { return B.dw ? B.dw[i] : dwBase; });
    let dwIn = 0; for (let k = 1; k < n - 1; k++) dwIn += dw[k];
    let dwAll = 0; for (const v of dw) dwAll += v;
    return {
      id: 0, lineId: B.lineId, line: line, color: line.color, railFreq: sv.railFreq, label: M.svcLabel(line, sv), loop: loop, branch: false, main: false, svc: sv.id, baseId: B.id, skipped: (loop ? B.stIds.length : plan.ib - plan.ia + 1) - n, baseStops: stops.slice(),
      lvPen: stops.map(function (i) { return B.lvPen[i]; }), stIds: stIds, stIdx: stIdx, segRefs: legSeg, legSegs: legSegs, pts: pts, hs: hs, cum: cum, stopDist: stopDist, stopPt: stopPt, legLenM: legLenM, legSec: legSec, legV: B.legV, legDly: legDly, legCongSens: legCongSens, dw: dw,
      cars: minCars, cap: Math.round(minCars * M.carCapOf(line) * M.bizCapK(minCars, B.bizCars)), runSec: runSec, cycleSec: loop ? runSec + dwAll : 2 * runSec + 2 * dwIn + 2 * turn, lenM: cum[cum.length - 1] * CFG.CELL_M, kmh: B.kmh, opsK: +(B.opsK * M.bizOpsK(minCars, B.bizCars)).toFixed(4),
      fMax: B.fMax || (CFG.metro && CFG.metro.fMax) || 30, signal: B.signal || 'std', fareAdd: B.fareAdd || 0, bizCars: B.bizCars || 0, bizMult: B.bizMult || 0,
      sys: B.sys, tram: B.tram, bus: B.bus, sysName: B.sysName,
    };
  };
  // ---------------- 站内越行线（v3.95，参照 Starry 1.5.1） ----------------
  // 车站可以给某条线路加双向越行线：快车在该站不停车通过，站站停列车在侧线待避，快车因此不被堵在后面。
  // 没有越行线时，快车只能跟在站站停后面走，与实际间隔小于它省下的时间就开始追尾（见 M.following）。
  M.passingLines = function (st) { return st && st.passing ? Object.keys(st.passing) : []; };
  M.passingOf = function (net, sid, lid) { const st = net && net.stations[sid]; return !!(st && st.passing && st.passing[lid]); };
  M.setPassing = function (net, sid, lid, on) {
    const st = net.stations[sid];
    if (!st || (M.stationLines(net, sid) || []).indexOf(lid) < 0) return false;
    const p = Object.assign({}, st.passing || {});
    if (on) p[lid] = true; else delete p[lid];
    if (Object.keys(p).length) st.passing = p; else delete st.passing;
    return true;
  };
  // 越行线造价：同站造价的 55%（新增两条侧线、道岔与信号）
  M.passingCost = function (net, sid, year, type) {
    const st = net.stations[sid]; if (!st) return 0;
    return M.stationCostOf(net, sid, type || st.type, st.size, year) * 0.55;
  };
  // 快车因为越不过站站停列车而多花的时间（每条运营区段，秒）。
  // 站站停列车的最小安全间隔按 gap = 3600/频率；快车在某段省下的时间超过「间隔 − 90 秒」的部分就只能干等，
  // 每到一个有越行线的车站（或拟建越行线的站）清零，也就是在那里完成超越。
  M.following = function (C, route, localFreq, proposedStation) {
    const base = C.routes[route.baseId], stops = route.baseStops;
    if (!base || !route.skipped || !stops || !(localFreq > 0)) return null;
    const gap = 3600 / localFreq, safe = 90, window = Math.max(0, gap - safe);
    const wait = function (gain) { return Math.max(0, gain - window); };
    const result = new Float32Array(route.legSec.length);
    const nBase = base.legSec.length;
    let gainSincePass = 0;
    for (let k = 0; k < result.length; k++) {
      const a = stops[k], b = (k + 1 < stops.length) ? stops[k + 1] : (route.loop ? stops[0] : nBase);
      if (!(b > a)) continue;
      let elapsed = 0;
      for (let i = a; i < b; i++) elapsed += base.legSec[i] + (i > a ? CFG.metro.dwell : 0);
      const gain = Math.max(0, elapsed - route.legSec[k]);
      const passes = [];
      for (let i = a + 1; i < b; i++) {
        const st = C.net.stations[base.stIds[i]];
        if (!st) continue;
        if ((st.passing && st.passing[route.lineId]) || st.id === proposedStation) passes.push(i);
      }
      let left = a;
      for (const right of passes.concat([b])) {
        const portion = gain * (right - left) / (b - a);
        result[k] += wait(gainSincePass + portion) - wait(gainSincePass);
        gainSincePass += portion;
        if (right !== b) gainSincePass = 0;
        left = right;
      }
    }
    return result;
  };
  M.compile = function (net, city, blocked) { return M.withSegIndex([net], function () { return compile(net, city, blocked); }); };
  function compile(net, city, blocked) {
    const C = { net: net, stations: [], sIndex: new Map(), segs: new Map(), lines: [], routes: [], topo: new Map() };
    // 运营结构只含真实车站：虚拟节点只是区段几何的控制点，不进入客流、步行接入与车站经营（v3.0）
    const ids = M.sortIds(Object.keys(net.stations)).filter(function (id) { return !net.stations[id].v; });
    ids.forEach(function (id, k) { C.sIndex.set(id, k); C.stations.push(net.stations[id]); });
    // 每座车站的步行接驳半径（v3.26）：电车站按规模收窄，供 computeAccess 与覆盖图使用
    C.accM = new Float32Array(C.stations.length);
    // v3.30：每座车站按实际制式预存站台能力，供仿真拥挤延误使用（以前一律套地铁站台，公交/电车站被高估几十倍）
    C.stCap = new Float32Array(C.stations.length);
    for (let k = 0; k < C.stations.length; k++) {
      C.accM[k] = M.accessMOf(net, C.stations[k]);
      C.stCap[k] = M.stationCapOf(net, C.stations[k]) || CFG.metro.stationCap[C.stations[k].size] || 0;
    }
    for (const id in net.segments) {
      const s = net.segments[id];
      const A = net.stations[s.a], B = net.stations[s.b];
      if (!A || !B) continue;   // 防御：不完整的区段不参与运营
      const g = M.segGeom(net, s, city);
      C.segs.set(id, { seg: s, g: g, h: M.segHeight(net, s, g) });    }
    // 共线区段并排显示：同一条轨道上的各线路按线路编号左右错开 shift 个线宽（与区段方向无关）
    const coGroups = new Map();
    C.segs.forEach(function (cs) { const k = M.trackKey(cs.seg); if (!coGroups.has(k)) coGroups.set(k, []); coGroups.get(k).push(cs); });
    coGroups.forEach(function (list) {
      const ls = M.sortIds(Array.from(new Set(list.map(function (cs) { return cs.seg.line; }))));
      if (ls.length < 2) return;
      for (const cs of list) { const fwd = M.idNum(cs.seg.a) <= M.idNum(cs.seg.b); cs.shift = (ls.indexOf(cs.seg.line) - (ls.length - 1) / 2) * (fwd ? 1 : -1); cs.coLines = ls; }
    });
    const mc = CFG.metro;
    for (const lid of M.sortIds(Object.keys(net.lines))) {
      const line = net.lines[lid];
      const tp = M.lineTopo(net, lid);
      C.topo.set(lid, tp);
      C.lines.push(line);
      if (tp.topo === 'invalid' || tp.topo === 'empty') continue;
      if (tp.routes.some(function (rt) { return rt.segs.some(function (ref) { return !C.segs.has(ref.id); }); })) continue;
      const light = M.isLight(line), lcfg = M.cfgOf(line);
      const tram = M.isTram(line), bus = M.isBus(line);
      const grade = M.speedGrade(line), vk = light ? 1 : M.lineKmh(line) / 80, bases = [];   // 运行速度按建设方式的基准速度等比调整（地铁）；轻轨类由档位直接给出
      // 柏林战时抢修：被炸断的区段把交路拆成若干可运营区间，未受影响的线路照常编译。
      const interrupted = !!(blocked && tp.routes.some(function (rt) { return rt.segs.some(function (ref) { return blocked.has(ref.id); }); }));
      const service = interrupted && CM.BerlinWar ? CM.BerlinWar.split(tp.routes, blocked) : tp.routes;
      service.forEach(function (rt, ri) {
        const pts = [], hs = [];
        let stopDist = [0], stopPt = [0], legLenM = [], legSec = [], legSeg = [], legV = [], legDly = [], legCongSens = [];
        let minCars = 8, length = 0;
        for (let k = 0; k < rt.segs.length; k++) {
          const ref = rt.segs[k], cs = C.segs.get(ref.id);
          let p = cs.g.pts, h = cs.h;
          if (ref.rev) { p = p.slice().reverse(); h = Array.from(h).reverse(); }
          for (let i = (pts.length ? 1 : 0); i < p.length; i++) {
            if (pts.length) { const prev = pts[pts.length - 1]; length += U.dist(prev[0], prev[1], p[i][0], p[i][1]); }
            pts.push(p[i]); hs.push(h[i]);
          }
          stopDist.push(length); stopPt.push(pts.length - 1);
          const Lm = cs.g.lenM;
          // 轻轨类：标称速度由档位给出，地面混行按 mixSpeedK 做平峰折减；地铁与定制制式（单轨、轻轨）按 vmaxK 折算
          const sysMeta = M.system(line);
          const gd = grade.grade, isSurf = cs.seg.type === 'surface';
          let vmax = light ? grade.kmh / 3.6 : mc.vmax[cs.seg.type] * vk * ((sysMeta && sysMeta.vmaxK) || 1);
          if (light && gd && isSurf && gd.mixSpeedK && gd.mixSpeedK < 1) vmax *= gd.mixSpeedK;
          if (light && cs.g.waterM > 0) vmax = Math.min(vmax, lcfg.crossWaterKmh / 3.6);   // 跨江段限速
          if (isFinite(cs.g.minRadiusM)) {
            // 弯道限速：地铁下限定 8 m/s（28.8 km/h），轻轨类能真正低速过街角，下限放到 4 m/s
            const latA = light ? lcfg.latAccel : mc.latAccel, vMin = light ? 4 : 8;
            vmax = Math.min(vmax, Math.max(vMin, Math.sqrt(latA * cs.g.minRadiusM)));
          }
          legLenM.push(Lm);
          // 平交道口延误与道路拥堵敏感度：仅地面段生效；高架/隧道免疫平交延误与社会车流拥堵
          const dly = light && gd && isSurf ? (Lm / 1000) * (gd.crossPerKm || 0) * (gd.crossSec || 0) : 0;
          const csens = light && gd && isSurf ? (gd.congSens || 0) : 0;
          legDly.push(dly); legCongSens.push(csens);
          legSec.push(legTime(Lm, vmax, light ? lcfg.accel : mc.accel) + dly);
          legSeg.push(ref); legV.push(vmax);
        }
        // 虚拟节点收缩（v3.0）：经过虚拟节点的几段合成一个区间，中途不停车、不减速，只计首尾一次加减速（与快车交路相同）
        let legSegs = legSeg.map(function (ref) { return [ref]; });
        if (rt.nodes && rt.nodes.length !== rt.st.length) {
          const raw = rt.loop ? rt.nodes.concat([rt.nodes[0]]) : rt.nodes, keep = [];
          raw.forEach(function (sid, i) { if (!M.isVirt(net.stations[sid])) keep.push(i); });
          const sd = [], sp = [], L2 = [], S2 = [], G1 = [], GS = [], V2 = [], D2 = [], CS2 = [];
          for (const i of keep) { sd.push(stopDist[i]); sp.push(stopPt[i]); }
          for (let k = 0; k + 1 < keep.length; k++) {
            const p = keep[k], q = keep[k + 1], refs = []; let L = 0, T = 0, vm = 0, dlySum = 0, csWeighted = 0;
            for (let i = p; i < q; i++) { L += legLenM[i]; T += legLenM[i] / legV[i]; vm = Math.max(vm, legV[i]); dlySum += legDly[i]; csWeighted += legLenM[i] * legCongSens[i]; refs.push(legSeg[i]); }
            L2.push(L); G1.push(refs[0]); GS.push(refs); V2.push(T > 0 ? L / T : vm);
            D2.push(dlySum); CS2.push(L > 0 ? csWeighted / L : 0);
            S2.push(q === p + 1 ? legSec[p] : Math.max(T + (legV[p] + legV[q - 1]) / (2 * mc.accel), legTime(L, vm, mc.accel)) + dlySum);
          }
          stopDist = sd; stopPt = sp; legLenM = L2; legSec = S2; legSeg = G1; legSegs = GS; legV = V2; legDly = D2; legCongSens = CS2;
        }
        const stIdx = rt.st.map(function (s) { return C.sIndex.get(s); });
        for (const s of rt.st) minCars = Math.min(minCars, M.carsOf(line, light ? net.stations[s].size : M.platLen(net.stations[s])));
        const cum = U.cumLen(pts);
        const nStops = rt.st.length;
        const dwell = light ? lcfg.dwell : mc.dwell, turn = light ? lcfg.turnaround : mc.turnaround;
        let runSec = 0; for (const t of legSec) runSec += t;
        const dw = rt.st.map(function (s) {
          if (light) return dwell;
          const F = mc.platForm && mc.platForm[M.platForm(net.stations[s])];
          return dwell * ((F && F.dwell) || 1);
        });
        let dwIn = 0; for (let k = 1; k < nStops - 1; k++) dwIn += dw[k];
        let dwAll = 0; for (const v of dw) dwAll += v;
        const cycleSec = rt.loop ? runSec + dwAll : 2 * runSec + 2 * dwIn + 2 * turn;
        let label = line.name;
        if (tp.topo === 'branch') {
          // 支线可单独命名（如「机场支线」）；未命名时按终点站显示方向。指定了主线方向时，主线显示线路本名（v2.3）
          const leaf = rt.st[rt.st.length - 1], bn = line.branchNames && line.branchNames[leaf];
          label = bn ? line.name + ' ' + bn : (leaf === tp.main ? line.name : line.name + '（往' + net.stations[leaf].name + '）');
        }
        // 不在主站台层停靠的车站（天地换乘的另一层站台）：进出站与换乘多走一段垂直通道
        const lvPen = rt.st.map(function (sid) { const st = net.stations[sid]; return M.platType(st, lid) !== st.type ? 1 : 0; });
        const sig = M.signalGrade(line), fareAdd = Math.max(0, +(line.fareAdd || 0));
        const bizCars = M.isBus(line) ? 0 : Math.max(0, Math.min(2, Math.round(line.bizCars || 0)));
        const bizMult = bizCars > 0 ? Math.max(1, Math.min(3, +(line.bizMult || 2))) : 0;
        const route = {
          id: C.routes.length, lineId: lid, line: line, color: line.color, railFreq: line.railSplit ? line.railFreq / tp.routes.length : line.railFreq, label: label, loop: rt.loop, branch: tp.topo === 'branch', main: tp.main != null && rt.st[rt.st.length - 1] === tp.main, lvPen: lvPen,
          stIds: rt.st, stIdx: stIdx, segRefs: legSeg, legSegs: legSegs, pts: pts, hs: hs, cum: cum, stopDist: stopDist, stopPt: stopPt, legLenM: legLenM, legSec: legSec, legV: legV, legDly: legDly, legCongSens: legCongSens, dw: dw,
          cars: minCars, cap: Math.round(minCars * M.carCapOf(line) * M.bizCapK(minCars, bizCars)), runSec: runSec, cycleSec: cycleSec, lenM: cum[cum.length - 1] * CFG.CELL_M, kmh: grade.kmh, opsK: +(grade.ops * sig.opsK * M.bizOpsK(minCars, bizCars)).toFixed(4),
          fMax: sig.fMax, signal: sig.id, fareAdd: fareAdd, bizCars: bizCars, bizMult: bizMult,
          sys: M.sysOf(line), tram: tram, bus: bus, sysName: M.sysName(line),        };
        C.routes.push(route); bases.push(route);
      });
      // 玩家加开的交路（快慢车、区间车）：编译为独立的运营路线，排在全程路线之后，各自配车、发车与计客流
      if (interrupted) continue;
      for (const sv of line.svcs || []) {
        const plan = M.svcStops(tp, sv);
        if (plan && bases[plan.ri]) { const r = M.patternRoute(C, line, bases[plan.ri], sv, plan); r.id = C.routes.length; C.routes.push(r); }
      }
    }
    // 车站服务线路
    C.stationRoutes = C.stations.map(function () { return []; });
    C.stationLines = C.stations.map(function () { return new Set(); });
    for (const r of C.routes) for (const si of r.stIdx) { C.stationRoutes[si].push(r.id); C.stationLines[si].add(r.lineId); }
    C.serviced = C.stations.map(function (s, i) { return C.stationRoutes[i].length > 0; });
    C.stJ = CM.Juris && CM.Juris.on && CM.Juris.on() ? CM.Juris.stations(C, city) : null;
    C.stLevels = C.stations.map(function (s) { return s.lv ? M.stationLevels(net, s.id) : null; });
    // 换乘站的线位关系（v2.9 玩家反馈：换乘要分辨两条线的线位关系）：各线在车站的走向取自线路几何。
    C.lineDir = C.stations.map(function () { return null; });
    for (const r of C.routes) r.stIdx.forEach(function (si, k) {
      if (C.stationLines[si].size < 2) return;
      const m = C.lineDir[si] || (C.lineDir[si] = new Map()); if (m.has(r.lineId)) return;
      m.set(r.lineId, M.routeDirAt(r, k));
    });
    C.links = [];
    if (net.links) {
      for (const id in net.links) {
        const l = net.links[id]; if (!l) continue;
        const ia = C.sIndex.get(l.a), ib = C.sIndex.get(l.b);
        if (ia == null || ib == null || ia === ib) continue;
        C.links.push({ id: id, a: ia, b: ib, w: l.width || 'standard' });
      }
    }
    return C;
  }
  const XFER_OFF = 0.5;
  // 线路在第 k 站的走向（单位向量）：取站前、站后各约 100 m 处的线路点
  M.routeDirAt = function (r, k) {
    const P = r.pts, i = r.stopPt ? r.stopPt[k] : -1;
    if (!P || i < 0 || i >= P.length) return [1, 0];
    const far = function (step) { let j = i; while (j + step >= 0 && j + step < P.length) { j += step; if (U.dist(P[j][0], P[j][1], P[i][0], P[i][1]) >= 0.4) break; } return P[j]; };
    const a = far(-1), b = far(1); let dx = b[0] - a[0], dy = b[1] - a[1]; const d = Math.hypot(dx, dy) || 1;
    return [dx / d, dy / d];
  };
  // 两条线在同一车站的线位关系：kind same 同台（走向夹角 < 25° 且站台同层）/ cross 节点（交叉）/ level 天地（站台不同层）；
  // off 为各自站台多走的换乘通道（分钟），min 为估计的换乘步行时间（不含候车，界面显示用）
  M.xferKind = function (C, si, la, lb) {
    const st = C.stations[si], ta = M.platType(st, la), tb = M.platType(st, lb), mc = CFG.metro, ch = CFG.choice;
    const base = ch.xferBase != null ? ch.xferBase : ch.transferPen, ww = ch.walkW;
    if (ta !== tb) return { kind: 'level', label: '天地换乘', off: 0, min: base + ww * 2 * mc.levelXferMin, angle: null };
    if (st && st.xp && st.xp.indexOf(la) >= 0 && st.xp.indexOf(lb) >= 0) {
      return { kind: 'shared', label: '双岛同台换乘', off: 0, min: base * 0.5, angle: 0 };
    }
    const m = C.lineDir && C.lineDir[si], da = m && m.get(la), db = m && m.get(lb);
    const ang = da && db ? Math.acos(Math.min(1, Math.abs(da[0] * db[0] + da[1] * db[1]))) * 180 / Math.PI : 90;
    if (ang < 25) return { kind: 'same', label: '同台换乘', off: 0, min: base, angle: ang };
    return { kind: 'cross', label: ang > 65 ? '十字节点换乘' : '斜交节点换乘', off: XFER_OFF, min: base + ww * 2 * XFER_OFF, angle: ang };
  };

  // ---------------- 付费区换乘通道（v3.94） ----------------
  // 两座车站之间修一条站内通道：乘客不出闸机就能换乘，时间按通道步行算，取代站外步行。
  // 规则（方案 A）：同一家公司的两座不同线路车站、相距不超过 CFG.metro.link.maxM、不跨江、不重复。
  M.linkKey = function (a, b) { return a < b ? a + '|' + b : b + '|' + a; };
  M.transferLinks = function (net) { return (net && net.links) ? Object.values(net.links) : []; };
  M.findTransferLink = function (net, a, b) {
    if (!net || !net.links) return null;
    const k = M.linkKey(a, b);
    for (const id in net.links) { const l = net.links[id]; if (l && M.linkKey(l.a, l.b) === k) return l; }
    return null;
  };
  // 两站之间通道的规格：步行距离、换乘时间、造价（未计年代指数）、通行能力、跨公司加价与日运营费（万元/天）
  M.transferSpec = function (net, link, g) {
    const LK = CFG.metro.link, A = net.stations[link.a], B = net.stations[link.b];
    const metres = (A && B) ? U.dist(A.x, A.y, B.x, B.y) * CFG.CELL_M : 0;
    const wide = link.width === 'wide', levels = !!(A && B && A.type !== B.type);
    const time = LK.baseMin + (metres * LK.detour + LK.gateM) / (wide ? LK.mPerMin.wide : LK.mPerMin.standard) + (levels ? LK.levelMin : 0);
    const baseCost = (metres / 1000 * CFG.cost.trackPerKm.underground * LK.costPerKm +
      CFG.cost.station.underground.S * (levels ? LK.stationK.level : LK.stationK.same)) * (wide ? LK.wideCost : 1);
    const ci = linkCompanyInfo(g || CM.game, net, link.a, link.b);
    const mult = ci.hasPrivFee ? (LK.crossPrivMult || 1.25) : 1;
    const cost = baseCost * mult;
    const privFee = baseCost * (mult - 1);
    return { metres: metres, time: time, cost: cost, baseCost: baseCost, costMult: mult, privFee: privFee,
      crossCompany: ci.crossCompany, privCos: ci.privCos, wide: wide, levels: levels,
      capacity: wide ? LK.capacity.wide : LK.capacity.standard,
      ops: CFG.ops.stationDaily.S * LK.opsK * (wide ? LK.opsWide : 1) };
  };
  M.linkOps = function (net, link) { const A = net.stations[link.a], B = net.stations[link.b]; if (!A || !B) return 0; return CFG.ops.stationDaily.S * CFG.metro.link.opsK * (link.width === 'wide' ? CFG.metro.link.opsWide : 1); };
  // 车站基础日运营费（未计年代运营指数）：供运营账本（economy.js）与建设预测/效果报告（impact.js）共用同一口径
  M.stationOpsBase = function (net, st) {
    if (!st || M.isVirt(st)) return 0;
    if (st.rail && net && net.lines) {
      let owned = false;
      for (const id in net.lines) { const L = net.lines[id]; if (L && L.rail === st.rail && L.railOwned) { owned = true; break; } }
      if (!owned) return 0;
    }
    const SD = CFG.ops.stationDaily || {}, base0 = SD[st.size] || 0;
    if (!base0) return 0;
    const lids = net ? M.stationLines(net, st.id) : [];
    const lightOnly = lids.length > 0 && lids.every(function (lid) { return net.lines[lid] && M.isLight(net.lines[lid]); });
    const d = M.defPl(st.size), pl = M.platLen(st);
    const base = !lightOnly && pl !== d ? base0 + ((SD[pl] || 0) - (SD[d] || 0)) * (CFG.metro.platOpsShare || 0) : base0;
    let k = 1;
    if (lids.length) {
      k = 0;
      for (const lid of lids) {
        const L0 = net.lines[lid];
        const sm = M.system(L0), sc = M.sysCfg(M.sysOf(L0));
        const sk = (sm && sm.stationOps != null) ? sm.stationOps : ((sc && sc.stationOps != null) ? sc.stationOps : 1);
        if (sk > k) k = sk;
      }
    }
    return base * (k || 1);
  };
  // 一座车站上各家公司的集合（含国铁/私铁线路）
  function cosAt(net, sid) {
    const out = new Set();
    for (const lid of (M.stationLines(net, sid) || [])) {
      const L = net.lines[lid]; if (!L) continue;
      out.add(CM.Companies ? CM.Companies.lineCo(L) : (L.coId != null ? L.coId : 0));
    }
    return out;
  }
  function linkCompanyInfo(g, net, a, b) {
    const ca = cosAt(net, a), cb = cosAt(net, b);
    let shared = null;
    for (const c of ca) if (cb.has(c)) { shared = c; break; }
    const crossCompany = shared == null && ca.size > 0 && cb.size > 0;
    const privCos = [];
    if (crossCompany && g && Array.isArray(g.companies)) {
      const pvPlan = CM.Private && CM.Private.planOrg ? CM.Private.planOrg(g) : null;
      const seen = new Set();
      const checkSet = function (set) {
        for (const id of set) {
          if (seen.has(id)) continue;
          if (pvPlan && pvPlan.id === id) continue;
          const co = CM.Companies && CM.Companies.get ? CM.Companies.get(g, id) : g.companies.find(function (x) { return x && x.id === id; });
          if (co && (co.kind === 'private' || co.kind === 'state_rail')) { seen.add(id); privCos.push(id); }
        }
      };
      checkSet(ca); checkSet(cb);
    }
    return {
      co: shared != null ? shared : (ca.size ? ca.values().next().value : 0),
      crossCompany: crossCompany,
      privCos: privCos,
      hasPrivFee: crossCompany && privCos.length > 0,
    };
  }
  // 通道归哪家公司：优先返回两站共有公司，跨公司则返回首站公司
  M.linkCo = function (net, link) {
    const a = cosAt(net, link.a), b = cosAt(net, link.b);
    for (const co of a) if (b.has(co)) return co;
    return a.size ? a.values().next().value : 0;
  };
  // 能否在 a、b 之间建通道；返回 {ok:true, co, crossCompany, privCos, hasPrivFee} 或 {error}
  M.canTransferLink = function (g, net, a, b, width) {
    const LK = CFG.metro.link, A = net.stations[a], B = net.stations[b];
    if (!A || !B || a === b) return { error: '请选择两座不同的车站' };
    if (M.isVirt(A) || M.isVirt(B)) return { error: '虚拟节点不能建换乘通道' };
    const metres = U.dist(A.x, A.y, B.x, B.y) * CFG.CELL_M;
    if (metres > LK.maxM + 1) return { error: '两站相距 ' + Math.round(metres) + ' m，超过 ' + LK.maxM + ' m；共站换乘请改站址或改建线路' };
    const la = M.stationLines(net, a) || [], lb = M.stationLines(net, b) || [];
    if (!la.length || !lb.length) return { error: '两座车站都要先接入线路' };
    let share = false;
    for (const l of la) if (lb.indexOf(l) >= 0) share = true;
    if (share) return { error: '两座车站已经有共同线路，本来就同站换乘' };
    const ci = linkCompanyInfo(g, net, a, b);
    if (g && g.city && g.city.crossesRiver(A.x, A.y, B.x, B.y)) return { error: '两站之间隔着江面，通道不能跨江；跨江换乘请走出站步行或改线设站' };
    if (M.findTransferLink(net, a, b)) return { error: '这两座车站之间已经有换乘通道了' };
    return { ok: true, co: ci.co, crossCompany: ci.crossCompany, privCos: ci.privCos, hasPrivFee: ci.hasPrivFee };
  };
  M.addTransferLink = function (g, net, a, b, width) {
    const chk = M.canTransferLink(g, net, a, b, width);
    if (!chk.ok) return chk;
    if (!net.links) net.links = {};
    const id = M.newId(net, 'k');
    net.links[id] = { id: id, a: a, b: b, width: width === 'wide' ? 'wide' : 'standard' };
    if (g && g.clock) net.links[id].built = [g.clock.y, g.clock.m];
    return { ok: true, id: id, link: net.links[id], co: chk.co };
  };
  M.removeTransferLink = function (net, id) {
    if (!net || !net.links || !net.links[id]) return false;
    delete net.links[id];
    return true;
  };

  // ---------------- 草案差异、费用与冲突 ----------------
  function costIndex(year) { return U.priceIndex(year, CFG.cost.inflation, CFG.econBase || 1990) * (CM.Eras ? CM.Eras.finance(year).cost : 1); }
  M.costIndex = costIndex;
  M.stationCost = function (type, size, year, pl, pf) {
    const CS = CFG.cost.station[type], ps = CFG.metro.platShare || 0, d = M.defPl(size);
    const base = pl && pl !== d ? CS[size] + (CS[pl] - CS[d]) * ps : CS[size];
    return base * (pf ? M.pfCostK(pf, type) : 1) * costIndex(year);
  };
  // 车站造价（v3.24，v-bus 扩展，v3.46 四档，#16 站厅/站台独立）：只服务轻轨类的车站按对应制式的造价口径算。
  // 公交有绝对造价表 stationCost（四档按现实分级，与地铁站的比例写在 config 注释里）；
  // 其余轻轨（电车）没有绝对表时按 stationFactor 乘地铁同类站台价。
  // 一旦接入地铁线则按地铁站台原价计（公交站升级成换乘站，要按地铁站标准重建）。
  M.stationCostOf = function (net, sid, type, size, year, pl, pf) {
    const st = net && net.stations && net.stations[sid];
    const jurK = (CM.Juris && CM.Juris.on && CM.Juris.on() && st && CM.game && CM.game.city) ? CM.Juris.costAt(CM.game.city, st.x, st.y, year) : 1;
    const v = M.stationCost(type, size, year, pl !== undefined ? pl : (st ? M.platLen(st) : undefined), pf !== undefined ? pf : (st ? M.platForm(st) : undefined)) * jurK;
    if (!net) return v;
    const ls = M.stationLines(net, sid) || [];
    if (!ls.length) return v;
    const anyMetro = ls.some(function (l) { return net.lines[l] && !M.isLight(net.lines[l]); });
    if (anyMetro) {
      let fk = 0;
      for (const lid of ls) {
        const L = net.lines[lid]; if (!L || M.isLight(L)) continue;
        const sp = M.system(L), gd = M.sysGrade(L), stK = sp && sp.station;
        const k = stK != null ? (typeof stK === 'object' ? (stK[type] != null ? stK[type] : 1) : stK) : (((gd && gd.costMul) || (sp && sp.costMul)) || 1);
        if (k > fk) fk = k;
      }
      return v * (fk || 1);
    }
    // 一站被多种轻轨制式共用时取造价最低的那条，避免重复收费
    let best = Infinity;
    for (const lid of ls) {
      const L = net.lines[lid]; if (!L || !M.isLight(L)) continue;
      best = Math.min(best, M.stationCostFor(M.sysOf(L), type, size, year));
    }
    return isFinite(best) ? best : v;
  };
  // 按制式 + 建设方式 + 规模取车站造价（v3.46）：公交用绝对表，电车/地铁用折扣，供 UI 预览与计费共用
  // 跨币种/物价折算系数（与 fleet.js 购车折算同源，人民币标准城约 1.0，英镑/港元/新元等自动等比折算）
  M.lightCostScale = function () {
    return ((CFG.cost && CFG.cost.station && CFG.cost.station.underground && CFG.cost.station.underground.M) || 25000) / 25000;
  };
  M.stationCostFor = function (sys, type, size, year) {
    const ci = costIndex(year), cfg = sys && sys !== 'metro' && CFG[sys] ? CFG[sys] : null;
    if (cfg && cfg.stationCost && cfg.stationCost[size] != null) return cfg.stationCost[size] * M.lightCostScale() * ci;
    const base = (CFG.cost.station[type] || CFG.cost.station.surface)[size] || 0;
    let f = cfg && cfg.stationFactor ? (cfg.stationFactor[type] || 1) : 1;
    // 单轨/快轨/轻轨这类在制式表里写系数的制式（v3.97 / #18）：支持数字（如 0.4）或对象（{ elevated: 0.55, underground: 0.9 }）
    const sp = (!cfg && sys && CFG.systems && CFG.systems[sys]) ? CFG.systems[sys] : null;
    if (sp && sp.station != null) {
      if (typeof sp.station === 'object') { if (sp.station[type] != null) f = sp.station[type]; }
      else f = sp.station;
    }
    return base * f * ci;
  };
  M.devFactor = function (city, c) {
    if (c < 0) return 0;
    const L = city.lu[c];
    if (L === LU.WATER || L === LU.PARK || L === LU.HILL) return 0;
    if (!city.street[c]) return 0.06;
    const hk = city.heritage ? city.heritage[c] : 0;   // 历史城区的拆迁（v2.6）：老建筑密集，补偿与保护费用更高
    return U.clamp((city.pop[c] + city.jobs[c]) / 2500, 0.15, 1.6) * (1 - city.taken[c]) * (hk && CFG.cost.heritage ? CFG.cost.heritage.demolish : 1);
  };
  M.trackCost = function (g, type, year) {
    const ci = costIndex(year), C = CFG.cost;
    let v = g.lenM / 1000 * C.trackPerKm[type] + g.waterM / 1000 * C.riverPerKm[type];
    if (type === 'underground') v += g.hillM / 1000 * C.hillPerKm + g.protM / 1000 * C.protectedPerKm + M.heritageTrack(g);
    v += M.railCrossCost(g, type);
    return v * ci;
  };
  // ---------------- 有轨电车：沿路判定与造价（v3.23） ----------------
  // 线位到最近道路的距离（米）：沿线每 60 m 采样，取中位数。中位数比平均值稳，一两个穿空地的点不会翻转整段的判定
  M.tramRoadDist = function (g, city) {
    if (!city || !g || !g.pts || g.pts.length < 2) return Infinity;
    const pts = g.pts, step = 60 / CFG.CELL_M, list = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], L = U.dist(a[0], a[1], b[0], b[1]), n = Math.max(1, Math.ceil(L / step));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        list.push(city.roadDistM(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
      }
    }
    if (!list.length) return Infinity;
    list.sort(function (a, b) { return a - b; });
    return list[(list.length - 1) >> 1];
  };
  // 三档：along 沿路借道（免拆迁）/ cross 穿街区（按开发强度拆迁）/ own 独立路基（单价上浮，但全独立路权）
  // 独立段不足 ownMinRunM 时不给独立路权——否则玩家会在拥堵路口塞一小段 300 m「独立路基」抄近道
  M.segMode = function (g, city, line) {
    if (!city || !g) return 'along';
    const d = M.tramRoadDist(g, city), T = line && M.isLight(line) ? M.cfgOf(line) : CFG.tram;
    if (d <= T.roadNearM) return 'along';
    if (d <= T.roadFarM) return 'cross';
    return g.lenM >= T.ownMinRunM ? 'own' : 'cross';
  };
  M.segModeName = { along: '沿路借道', cross: '穿街区', own: '独立路基' };
  // 轻轨类造价（v-bus 扩展）：按档位单价（电车 T1 2200→T4 4600、公交 B1 60→B3 2200 万元/km），
  // 跨江加桥隧费，独立路基再上浮；地铁仍走 trackCost
  M.trackCostFor = function (g, type, year, line, city) {
    if (!M.isLight(line)) {
      const v = M.trackCost(g, type, year), sp = line && M.system(line), gd = line && M.sysGrade(line);
      // 制式表里的轨道系数（单轨高架约为地铁高架的六成）或整体造价乘数（城际/高铁）；没有系数时原价
      const tk = (sp && sp.track && sp.track[type] != null) ? sp.track[type] : (((gd && gd.costMul) || (sp && sp.costMul)) || 1);
      if (tk !== 1) {
        // 越江与铁路交叉的附加费不随制式打折，只折轨道本体
        const ci = costIndex(year), C = CFG.cost;
        const extra = g.waterM / 1000 * C.riverPerKm[type] + M.railCrossCost(g, type) + (type === 'underground' ? (g.hillM / 1000 * C.hillPerKm + g.protM / 1000 * C.protectedPerKm + M.heritageTrack(g)) : 0);
        return (v - extra * ci) * tk + extra * ci;
      }
      return v;
    }
    const cfg = M.cfgOf(line), gd = M.sysGrade(line) || { track: cfg.grades ? cfg.grades[0].track : 2200 };
    const ci = costIndex(year), C = CFG.cost, mode = M.segMode(g, city, line), ls = M.lightCostScale();
    let v = g.lenM / 1000 * gd.track * ls;
    // 跨江（v3.41）：公交走的是既有桥，只算桥面公交道改造费，不按新建桥梁单价计
    const bLane = gd.bridgeLanePerKm != null ? gd.bridgeLanePerKm : (cfg.bridgeLanePerKm || 80);
    v += g.waterM / 1000 * (M.isBus(line) ? bLane * ls : C.riverPerKm[type]);
    if (mode === 'own') v *= cfg.ownTrackFactor || 1.45;
    // 与地面铁路平交：轻轨类可以平交（地铁不行），每处铺道口、做信号与防护，按 0.15 km 的档位单价计
    if (type === 'surface' && g.railS > 0) v += g.railS * 0.15 * gd.track * ls;
    v += M.railCrossCost(g, type);
    return v * ci;
  };
  // 历史城区（v2.6）：隧道要避开古建基础与地下遗址，按地下线单价加收；车站加收保护费（基年价格，车站费已按年份折算）
  M.heritageTrack = function (g) {
    const H = CFG.cost.heritage; if (!H) return 0;
    return ((g.herM || 0) * (H.tunnel - 1) + (g.guardM || 0) * (H.guard - 1)) / 1000 * CFG.cost.trackPerKm.underground;
  };
  M.heritageStationFee = function (city, x, y, type, size, year) {
    const H = CFG.cost.heritage, c = city.cellAt(x, y), hk = H && city.heritage && c >= 0 ? city.heritage[c] : 0;
    return hk ? M.stationCost(type, size, year) * ((hk === 2 ? H.stationGuard : H.station) - 1) : 0;
  };
  // 风景区环境保护费（v2.2）：景区内轨道按该建设方式单价的 envTrack 比例、景区站按车站造价的 envStation 比例，与建设费一起结算；
  // 绘线、建站预览与施工方案用同一算法
  M.envTrackFee = function (g, type, year) { return g.hillM > 1 ? g.hillM / 1000 * CFG.cost.trackPerKm[type] * (CFG.cost.envTrack || 0) * costIndex(year) : 0; };
  M.envStationFee = function (type, size, year) { return M.stationCost(type, size, year) * (CFG.cost.envStation || 0); };
  // 公交跨江（v3.41）：车只能走已有的桥（或隧道）过江，不能「水上漂」。
  // 判定：沿公交段的江面部分逐点取中点，看 120 m 内有没有「已建成、且自己确实跨水」的桥梁道路——
  // 桥梁要求道路带 bridge 标记（flags & 1）且相邻两顶点本身被 city.crossesRiver 判为过水，
  // 这样城市立交、跨线高架不会被误当成过江桥。返回 { waterM, offM, offHit }。
  const BRIDGE_TOL_M = 120;
  M.bridgeCoverage = function (city, g, year) {
    const out = { waterM: 0, offM: 0, offHit: null };
    if (!(g && g.waterM > 1) || !city.roadWayBk || !CM.Geo.query) return out;
    const pts = g.pts, cum = g.cum, n = pts.length, tolC = BRIDGE_TOL_M / CFG.CELL_M;
    const distSeg = function (px, py, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      let t = L2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
      t = t < 0 ? 0 : (t > 1 ? 1 : t);
      return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    };
    for (let i = 0; i + 1 < n; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      if (city.waterDistAt(mx, my) >= 0) continue;
      const ds = (cum[i + 1] - cum[i]) * CFG.CELL_M;
      out.waterM += ds;
      let onBridge = false;
      for (const k of CM.Geo.query(city.roadWayBk, mx - tolC, my - tolC, mx + tolC, my + tolC)) {
        const w = city.roadWays[k], grp = city.roadGroups[w.g];
        if (!grp || !(grp.flags & 1)) continue;                                  // 只看桥梁
        if (grp.year != null && year != null && grp.year > year) continue;       // 尚未通车
        const p = w.p;
        for (let q = 0; q + 3 < p.length; q += 2) {
          if (distSeg(mx, my, p[q], p[q + 1], p[q + 2], p[q + 3]) > tolC) continue;
          if (city.crossesRiver(p[q], p[q + 1], p[q + 2], p[q + 3])) { onBridge = true; break; }
        }
        if (onBridge) break;
      }
      if (!onBridge) { out.offM += ds; if (!out.offHit) out.offHit = [mx, my]; }
    }
    return out;
  };
  // 跨越铁路的附加费用（基年价格）：地下线下穿地面铁路、高架线上跨地面或高架铁路，每处按等效长度计
  M.railCrossN = function (g, type) { return type === 'underground' ? (g.railS || 0) : (type === 'elevated' ? (g.railS || 0) + (g.railV || 0) : 0); };
  M.railCrossCost = function (g, type) {
    const k = CFG.cost.railCrossKm || { underground: 0.25, elevated: 0.35 };
    return M.railCrossN(g, type) * (k[type] || 0) * CFG.cost.trackPerKm[type];
  };
  M.trackDemolition = function (city, g, type, year, scale) {
    const f = CFG.cost.demolishFactor.track[type];
    if (!f) return { cost: 0, cells: [] };
    let cost = 0; const cells = [];
    g.cellLen.forEach(function (len, c) {
      const fr = Math.min(0.6, len * 0.16) * f * (scale === undefined ? 1 : scale);
      const df = M.devFactor(city, c);
      if (df <= 0 || fr <= 0) return;
      cost += CFG.cost.demolishPerCell * df * fr;
      cells.push({ c: c, frac: fr * 0.6 });
    });
    return { cost: cost * costIndex(year), cells: cells };
  };

  // 有轨电车沿线拆迁：沿道路周边时显著缩小拆迁范围与补偿费
  M.tramTrackDemolition = function (city, g, type, year, scale) {
    const f = CFG.cost.demolishFactor.track[type];
    if (!f) return { cost: 0, cells: [] };
    let cost = 0; const cells = [];
    g.cellLen.forEach(function (len, c) {
      const x = (c % city.W) + 0.5, y = ((c / city.W) | 0) + 0.5;
      const d = city && city.roadDistM ? city.roadDistM(x, y) : Infinity;
      const rk = d <= 60 ? 0.15 : (d <= 140 ? 0.45 : 0.85);
      const fracK = d <= 60 ? 0.25 : (d <= 140 ? 0.5 : 0.8);
      const fr = Math.min(0.6, len * 0.16) * f * rk * (scale === undefined ? 1 : scale);
      const df = M.devFactor(city, c);
      if (df <= 0 || fr <= 0) return;
      cost += CFG.cost.demolishPerCell * df * fr;
      if (fr * fracK > 0.01) cells.push({ c: c, frac: fr * fracK });
    });
    return { cost: cost * costIndex(year), cells: cells };
  };

  // 地面、高架车站的占地拆迁（v3.0 玩家建议）：车站比轨道宽，站台、站房、站前广场和出入口要整片征地。沿站台方向取车站全长
  // （与画面上的站台一致：小型 150 m、中型 200 m、大型 250 m、超大型 310 m），按建设方式取占地宽度，覆盖到的每一格按开发强度计费，
  // 与沿线拆迁分开结算；地下车站只拆出入口，仍按车站所在格计算；有轨电车沿道路设站显著缩小占地拆迁范围。
  const ST_FOOT = { S: 0.6, M: 0.8, L: 1.0, XL: 1.24 };
  M.stationDemolition = function (city, net, sid, year) {
    const s = net.stations[sid], F = (CFG.cost.stationFoot || {})[s && s.type];
    if (!s || !F || M.isBusStation(net, sid, s)) return null;
    const isTram = M.isTramStation(net, sid, s);
    const roadD = isTram && city && city.roadDistM ? city.roadDistM(s.x, s.y) : Infinity;
    const lenK = isTram ? (roadD <= 60 ? 0.45 : 0.65) : 1;
    const widK = isTram ? (roadD <= 60 ? 0.4 : 0.65) : 1;
    const feeK = isTram ? (roadD <= 60 ? 0.25 : 0.5) : 1;
    let a = null; for (const lid of M.stationLines(net, sid)) { a = M.platformDir(net, sid, lid); if (a != null) break; }
    if (a == null) a = 0;
    const L = (ST_FOOT[M.platKey(s)] || 0.8) * lenK, Wd = F.w * widK, ca = Math.cos(a), sa = Math.sin(a), step = 0.05, area = new Map();
    for (let u = -L / 2 + step / 2; u < L / 2; u += step) for (let v = -Wd / 2 + step / 2; v < Wd / 2; v += step) {
      const c = city.cellAt(s.x + u * ca - v * sa, s.y + u * sa + v * ca); if (c >= 0) area.set(c, (area.get(c) || 0) + step * step);
    }
    let cost = 0; const cells = [];
    area.forEach(function (ar, c) { const df = M.devFactor(city, c); if (df <= 0) return; cost += CFG.cost.demolishPerCell * df * ar * F.k * feeK; cells.push({ c: c, frac: Math.min(0.9, ar * 1.5 * feeK) }); });
    return { cost: cost * costIndex(year), cells: cells };
  };

  M.busRefundRate = function (L) {
    if (!L || !M.isBus(L)) return 0;
    const gd = M.sysGrade(L);
    return (gd && gd.refundRate > 0) ? gd.refundRate : 0;
  };
  M.evaluate = function (draft, off, city, year, game) { return M.withSegIndex([draft, off], function () { return evaluate(draft, off, city, year, game); }); };
  function evaluate(draft, off, city, year, game) {
    const res = { items: [], total: 0, refund: 0, refundItems: [], byKind: { construction: 0, demolition: 0, upgrade: 0, relocation: 0 }, conflicts: [], warnings: [], demolitions: [], changes: { add: [], mod: [], del: [] }, affectedLines: new Set(), notes: [] };
    const C = CFG.cost, ci = costIndex(year);
    const item = function (kind, label, amount, ref) {
      if (amount <= 0.5) return;
      res.items.push({ kind: kind, label: label, amount: amount, ref: ref });
      res.total += amount; res.byKind[kind] += amount;
    };
    const addRefund = function (label, amount, ref, x, y) {
      if (!(amount > 0.5)) return;
      res.refundItems.push({ label: label, amount: amount, ref: ref, x: x, y: y });
      res.refund += amount;
    };
    const builtYear = function (obj) {
      const by = (obj && obj.built && obj.built[0]) ? obj.built[0] : (CFG.START ? CFG.START.y : year);
      return Math.min(year, by);
    };
    const stationBusRefundRate = function (net0, sid, st) {
      if (!st || st.size === 'XL' || !M.isBusStation(net0, sid, st)) return 0;
      const ls = M.stationLines(net0, sid) || [];
      if (!ls.length) return 0;
      let rate = 1;
      for (const lid of ls) {
        const r = M.busRefundRate(net0.lines[lid]);
        if (r < rate) rate = r;
      }
      return rate > 0 ? rate : 0;
    };
    // 冲突：类型、位置、涉及对象、原因说明、解决办法与一键修复
    const conflict = function (o) { res.conflicts.push(o); };
    const warn = function (msg, x, y, ref, kind) { res.warnings.push({ msg: msg, x: x, y: y, ref: ref, kind: kind || 'seg' }); };
    const touched = new Set();      // 本次新建或改动的轨道
    const touchedSt = new Set();    // 本次新建或移动的车站
    const siteWork = new Set();     // 本次实际铺设、改线或改建的物理轨道
    // 接管站保留原址。原线位可插站，改线与改建走普通工程校验。
    const unchangedRail = new Set(), retainedRail = new Set();
    const isRailEntityLine = function (L) {
      if (!L) return false;
      if (L.railway || L.rail) return true;
      const gg = game || CM.game;
      if (gg && CM.Companies && CM.Companies.get) {
        const ow = L.owner != null ? L.owner : (CM.Companies.lineCo ? CM.Companies.lineCo(L) : (L.coId || 0));
        const co = CM.Companies.get(gg, ow);
        if (co && co.kind === 'state_rail') return true;
      }
      return false;
    };
    for (const s of Object.values(draft.segments)) {
      if (!s.tk) continue;
      const original = off.segments[s.id], alignment = railAlignment(draft, s);
      const old = original ? [original] : (s.base || []).map(id => off.segments[id]).filter(Boolean);
      const same = old.find(segment => segment.tk === s.tk &&
        (original ? alignment === railAlignment(off, segment) :
          s.tkSplit && s.tkSplit.alignment === alignment && s.tkSplit.source === railAlignment(off, segment)));
      if (same) {
        unchangedRail.add(s.id);
        if (same.type === s.type) retainedRail.add(s.id);
      }
    }
    for (const id in off.stations) {
      const o = off.stations[id]; if (!o.tk) continue;
      const s = draft.stations[id];
      if (!s || M.isVirt(s) || U.dist(s.x, s.y, o.x, o.y) > 1e-6) conflict({ type: 'takeover', kind: 'station', ref: s ? id : null, x: o.x, y: o.y, msg: '车站「' + o.name + '」是接管的既有铁路车站，不能' + (s ? '挪动位置' : '拆除'), how: '接管的车站可以改名、升级规模、改建、接入新线路，也可以在它两侧的轨道上加站。', fixes: s ? [{ label: '撤回移动', op: 'restoreStation', station: id }] : [] });
    }
    for (const id in off.segments) {
      const o = off.segments[id];
      if (!o.tk || draft.segments[id]?.tk === o.tk) continue;
      // 插站后的轨道须保持原来两端连通，且保留同一铁路的接管编号。
      const adj = new Map();
      for (const s of Object.values(draft.segments)) {
        if (s.tk !== o.tk || !s.base?.includes(id)) continue;
        if (!adj.has(s.a)) adj.set(s.a, []);
        if (!adj.has(s.b)) adj.set(s.b, []);
        adj.get(s.a).push(s.b); adj.get(s.b).push(s.a);
      }
      const seen = new Set([o.a]), queue = [o.a];
      for (const from of queue) for (const next of adj.get(from) || []) {
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
      if (seen.has(o.b)) continue;
      const a = off.stations[o.a], b = off.stations[o.b];
      conflict({ type: 'takeover', kind: 'seg', ref: null, x: a.x, y: a.y, msg: '接管的既有铁路轨道（' + a.name + '—' + b.name + '）不能拆除', how: '接管的轨道可以插站、改建、改线，也可以加开交路、和其他线路共线。', fixes: [] });
    }

    const segsBySt = new Map();
    for (const id in draft.segments) { const s = draft.segments[id]; for (const e of [s.a, s.b]) { if (!segsBySt.has(e)) segsBySt.set(e, []); segsBySt.get(e).push(s); } }
    // 车站
    res.siteReset = [];   // 确认后需记录新“付费选址”的车站（新建、改建、搬迁）
    res.paidLen = {};     // 确认后各轨道的“已付费长度”（米）：免费的小幅调整按它累计，累计超出免费额度即按延长收费
    // v3.39：站台规模名按该站所属线路的制式取（公交的 L 档在日志里也应写「BRT 站台」）
    const sizeNm = function (st) {
      const lid = st.line || (st.lines && st.lines[0]);
      return M.sizeText(lid ? draft.lines[lid] : null, st.size);
    };
    for (const id in draft.stations) {
      const s = draft.stations[id], o = off.stations[id];
      // 虚拟节点（v3.0）：只是线路的控制点，不收车站费、不检查选址与站距；移动后两侧区段重新检查
      if (M.isVirt(s)) { if (!o || U.dist(s.x, s.y, o.x, o.y) > 1e-6) touchedSt.add(id); if (!o) res.changes.add.push('新增虚拟节点'); continue; }
      const c = city.cellAt(s.x, s.y);
      let newSite = false;       // 需要按新站计费（拆迁等）
      let relocated = false;     // 位置或建设方式有变化：始终检查选址与站距（与是否收费无关）
      // 天地换乘：各线路站台层；新增的站台层按该建设方式车站造价的 levelFactor 计费（共用站厅与出入口）
      const dl = s.lv ? M.stationLevels(draft, id) : [s.type], ol = o ? (o.lv ? M.stationLevels(off, id) : [o.type]) : [];
      const lvf = CFG.metro.levelFactor || 0.6, levelsTxt = dl.length > 1 ? '·' + M.levelsText(dl) + '（天地换乘）' : '·' + CFG.metro.typeName[s.type];
      const stLs0 = M.stationLines(draft, id) || [];
      const isLightSt = stLs0.length > 0 && stLs0.every(function (l) { return draft.lines[l] && M.isLight(draft.lines[l]); });
      if (!o) {
        res.changes.add.push(!isLightSt ? '新建车站「' + s.name + '」（' + sizeNm(s) + '站厅·' + M.platCars(draft, id) + ' 节站台·' + M.pfName[M.platForm(s)] + levelsTxt + '）' : '新建车站「' + s.name + '」（' + sizeNm(s) + levelsTxt + '）');
        item('construction', '新建车站 ' + s.name, M.stationCostOf(draft, id, s.type, s.size, year), id);
        // 公交站牌没有土建（v3.40）：不计景区/古建保护费，与「不计拆迁」同一口径
        const busSite = stLs0.length > 0 && stLs0.every(function (l) { return draft.lines[l] && M.isBus(draft.lines[l]); });
        if (!busSite && c >= 0 && city.regions[city.region[c]].scenic) item('construction', '风景区环境保护费 · 车站 ' + s.name, M.envStationFee(s.type, s.size, year), id);
        if (!busSite) { const hf = M.heritageStationFee(city, s.x, s.y, s.type, s.size, year); if (hf > 0) item('construction', (city.heritage[c] === 2 ? '古建保护费 · 车站 ' : '历史城区保护费 · 车站 ') + s.name, hf, id); }
        newSite = true;
      } else {
        const moved = U.dist(s.x, s.y, o.x, o.y) * CFG.CELL_M;
        // 免费微调按“上次付费选址”累计计算，避免多次小幅移动绕过搬迁费用
        const site = o.site ? { x: o.site[0], y: o.site[1] } : o;
        const fromSite = U.dist(s.x, s.y, site.x, site.y) * CFG.CELL_M;
        relocated = moved > 0.5 || s.type !== o.type;
        if (s.type !== o.type && ol.indexOf(s.type) >= 0) {
          // 原有的另一层站台成为主站台（例如原主站台的线路已拆除），不按改建计费
          res.changes.mod.push('车站「' + s.name + '」以原有' + CFG.metro.typeName[s.type] + '站台为主站台');
        } else if (s.type !== o.type) {
          res.changes.mod.push('车站「' + s.name + '」改建为' + CFG.metro.typeName[s.type]);
          item('construction', '改建车站 ' + s.name + '（' + CFG.metro.typeName[s.type] + '）', M.stationCostOf(draft, id, s.type, s.size, year), id);
          newSite = true;
        } else if (moved > 0.5 && fromSite > C.freeMoveM) {
          res.changes.mod.push('车站「' + s.name + '」搬迁 ' + Math.round(fromSite) + ' m' + (Math.abs(fromSite - moved) > 5 ? '（自原选址累计）' : ''));
          const busRate = stationBusRefundRate(off, id, o);
          const relocK = busRate > 0 ? Math.max(0.1, 1 - busRate) : C.relocationFactor;
          item('relocation', '搬迁车站 ' + s.name + '（' + Math.round(fromSite) + ' m）', M.stationCostOf(draft, id, s.type, s.size, year) * relocK, id);
          newSite = true;
        } else if (moved > 1) {
          res.changes.mod.push('车站「' + s.name + '」微调位置 ' + Math.round(moved) + ' m（免费' + (Math.abs(fromSite - moved) > 5 ? '，距原选址 ' + Math.round(fromSite) + ' m' : '') + '）');
        }
        if (!isLightSt && s.type === o.type && M.stationLevel(s) !== M.stationLevel(o)) {
          const delta = Math.abs(M.stationLevel(s) - M.stationLevel(o));
          res.changes.mod.push('车站「' + s.name + '」轨面标高改为 ' + M.stationLevel(s) + ' m');
          item('construction', '调整车站标高 ' + s.name, M.stationCostOf(draft, id, s.type, s.size, year) * Math.min(1, delta / 15), id);
          touchedSt.add(id);
        }
        const ord = { S: 0, M: 1, L: 2, XL: 3 };
        if (isLightSt) {
          if (ord[s.size] > ord[o.size] && s.type === o.type) {
            res.changes.mod.push('车站「' + s.name + '」升级为' + sizeNm(s));
            item('upgrade', '升级车站 ' + s.name + '（' + CFG.metro.sizeName[o.size] + '→' + sizeNm(s) + '）', (M.stationCostOf(draft, id, s.type, s.size, year) - M.stationCostOf(draft, id, s.type, o.size, year)) * C.upgradeFactor, id);
            for (const t of dl) if (t !== s.type && ol.indexOf(t) >= 0) item('upgrade', '升级' + CFG.metro.typeName[t] + '站台 ' + s.name, (M.stationCostOf(draft, id, t, s.size, year) - M.stationCostOf(draft, id, t, o.size, year)) * C.upgradeFactor * lvf, id);
          } else if (ord[s.size] < ord[o.size]) {
            const busRate = stationBusRefundRate(off, id, o);
            if (busRate > 0) {
              const refAmt = Math.max(0, M.stationCostOf(off, id, o.type, o.size, builtYear(o)) - M.stationCostOf(off, id, o.type, s.size, builtYear(o))) * busRate;
              addRefund('公交站缩减回款 · ' + s.name + '（返还 ' + Math.round(busRate * 100) + '%）', refAmt, id, s.x, s.y);
              res.changes.mod.push('车站「' + s.name + '」缩减为' + sizeNm(s) + '（回款 ' + Math.round(busRate * 100) + '%）');
            } else {
              res.changes.mod.push('车站「' + s.name + '」缩减为' + sizeNm(s) + '（不退款）');
            }
          }
        } else {
          const plO = M.platLen(o), plN = M.platLen(s), pfO = M.platForm(o), pfN = M.platForm(s);
          if (ord[s.size] > ord[o.size] && s.type === o.type) {
            res.changes.mod.push('车站「' + s.name + '」站厅扩为' + sizeNm(s));
            item('upgrade', '扩建站厅 ' + s.name + '（' + CFG.metro.sizeName[o.size] + '→' + sizeNm(s) + '）', (M.stationCostOf(draft, id, s.type, s.size, year, plO, pfO) - M.stationCostOf(draft, id, s.type, o.size, year, plO, pfO)) * C.upgradeFactor, id);
            for (const t of dl) if (t !== s.type && ol.indexOf(t) >= 0) item('upgrade', '扩建' + CFG.metro.typeName[t] + '站台层 ' + s.name, (M.stationCostOf(draft, id, t, s.size, year, plO, pfO) - M.stationCostOf(draft, id, t, o.size, year, plO, pfO)) * C.upgradeFactor * lvf, id);
          } else if (ord[s.size] < ord[o.size]) {
            res.changes.mod.push('车站「' + s.name + '」站厅缩为' + sizeNm(s) + '（不退款）');
          }
          if (s.type === o.type && plN !== plO) {
            if (ord[plN] > ord[plO]) {
              res.changes.mod.push('车站「' + s.name + '」站台加长到 ' + M.platCars(draft, id) + ' 节');
              item('upgrade', '加长站台 ' + s.name, (M.stationCostOf(draft, id, s.type, s.size, year, plN, pfO) - M.stationCostOf(draft, id, s.type, s.size, year, plO, pfO)) * C.upgradeFactor, id);
              for (const t of dl) if (t !== s.type && ol.indexOf(t) >= 0) item('upgrade', '加长' + CFG.metro.typeName[t] + '站台 ' + s.name, (M.stationCostOf(draft, id, t, s.size, year, plN, pfO) - M.stationCostOf(draft, id, t, s.size, year, plO, pfO)) * C.upgradeFactor * lvf, id);
            } else res.changes.mod.push('车站「' + s.name + '」站台缩短到 ' + M.platCars(draft, id) + ' 节（不退款）');
            for (const lid of stLs0) res.affectedLines.add(lid);
          }
          if (s.type === o.type && pfN !== pfO) {
            res.changes.mod.push('车站「' + s.name + '」站台改为' + M.pfName[pfN]);
            const basePf = M.stationCostOf(draft, id, s.type, s.size, year, plN, M.defPf(s.type));
            const dk = Math.max(0, M.pfCostK(pfN, s.type) - M.pfCostK(pfO, s.type));
            item('upgrade', '站台改造 ' + s.name + '（' + M.pfName[pfO] + '→' + M.pfName[pfN] + '）', basePf * (0.1 + dk) * C.upgradeFactor, id);
            for (const lid of stLs0) res.affectedLines.add(lid);
          }
        }
        if (s.name !== o.name) res.changes.mod.push('车站更名：' + o.name + ' → ' + s.name);
        if (M.platDirsChanged(off, draft, id)) { res.changes.mod.push('车站「' + s.name + '」调整站台方向'); touchedSt.add(id); }
        // 已有站台之间调换线路也属于草案变化，即使车站仍保留相同的站台层集合。
        const oldLines = M.stationLines(off, id);
        for (const lid of M.stationLines(draft, id)) if (oldLines.indexOf(lid) >= 0 && M.platType(s, lid) !== M.platType(o, lid)) {
          res.changes.mod.push('车站「' + s.name + '」的' + draft.lines[lid].name + '改用' + CFG.metro.typeName[M.platType(s, lid)] + '站台');
          touchedSt.add(id); res.affectedLines.add(lid);
        }
      }
      // 新增的站台层（天地换乘）：计费并按该建设方式检查选址
      for (const t of dl) {
        if (t === s.type || ol.indexOf(t) >= 0) continue;
        res.changes.mod.push('车站「' + s.name + '」增设' + CFG.metro.typeName[t] + '站台（天地换乘）');
        item('construction', '增设' + CFG.metro.typeName[t] + '站台 ' + s.name + '（天地换乘）', M.stationCostOf(draft, id, t, s.size, year) * lvf, id);
        touchedSt.add(id);
        const onRailLv = (segsBySt.get(id) || []).some(q => q.type === t && isRailEntityLine(draft.lines[q.line]));
        const chk = CM.Fac && CM.Fac.isPortalStation(s) ? { ok: true } : M.checkSite(city, s.x, s.y, t, undefined, onRailLv);
        if (!chk.ok) {
          const lid0 = Object.keys(s.lv || {}).find(function (l) { return s.lv[l] === t; });
          conflict({ type: 'site', kind: 'station', ref: id, x: s.x, y: s.y, msg: '车站「' + s.name + '」的' + CFG.metro.typeName[t] + '站台：' + chk.msg, how: chk.how || '把这条线路在本站的站台改为允许的建设方式，或移动车站。',
            fixes: [lid0 ? { label: '改为' + CFG.metro.typeName[s.type] + '站台', op: 'platType', station: id, line: lid0, value: s.type } : null, { label: '移动车站', op: 'editStation', station: id }].filter(Boolean) });
        }
      }
      if (!o || U.dist(s.x, s.y, o.x, o.y) > 1e-6 || s.type !== o.type || dl.join() !== ol.join()) touchedSt.add(id);
      if (newSite) {
        res.siteReset.push(id);
        // 公交是虚拟站牌、无实体土建，不计拆迁；有轨电车沿道路设站显著降低拆迁范围与费用
        const stBusOnly = M.isBusStation(draft, id, s);
        const stTramOnly = !stBusOnly && M.isTramStation(draft, id, s);
        if (!stBusOnly) {
          const df = M.devFactor(city, c);
          const roadD = stTramOnly && city && city.roadDistM ? city.roadDistM(s.x, s.y) : Infinity;
          const tk = stTramOnly ? (roadD <= 60 ? 0.2 : 0.5) : 1;
          const fr = CFG.cost.demolishFactor.station[s.type] * 0.35 * tk;
          if (df > 0 && fr > 0) {
            item('demolition', '车站拆迁 ' + s.name, C.demolishPerCell * df * fr * ci, id);
            res.demolitions.push({ c: c, frac: fr * 0.7 });
          }
        }
        // 公交站牌没有站台与站房占地，同样不计占地拆迁（v3.40）；只有含轨交线路的车站才计
        const sd = stBusOnly ? null : M.stationDemolition(city, draft, id, year);
        if (sd && sd.cost > 0) { item('demolition', '车站占地拆迁 ' + s.name + '（' + CFG.metro.typeName[s.type] + '站台与站房）', sd.cost, id); for (const d of sd.cells) res.demolitions.push(d); }
      }
      if (newSite || relocated) {
        // 公交站牌不受「只能建地下」限制（v3.40）：本站若只服务公交线路或为独立公交站牌，选址按公交口径校验
        const siteBusOnly = M.isBusStation(draft, id, s);
        const stSegs = segsBySt.get(id) || [];
        const rail = stSegs.filter(q => retainedRail.has(q.id) && q.type === s.type);
        const onRail = (!o && rail.some(q => rail.some(p => p !== q && p.line === q.line && p.tk === q.tk))) || stSegs.some(q => q.type === s.type && isRailEntityLine(draft.lines[q.line]));
        const chk = CM.Fac && CM.Fac.isPortalStation(s) ? { ok: true } : M.checkSite(city, s.x, s.y, s.type, siteBusOnly ? 'bus' : undefined, onRail);   // 地图外设施的接驳口不受选址限制
        if (!chk.ok) {
          const fixes = [{ label: '移动车站', op: 'editStation', station: id }, { label: o ? '撤回移动' : '删除车站', op: o ? 'restoreStation' : 'removeStation', station: id }];
          conflict({ type: 'site', kind: 'station', ref: id, x: s.x, y: s.y, msg: '车站「' + s.name + '」：' + chk.msg, how: chk.how || '用「修改」工具把车站拖到允许建设的位置，或删除该车站。', fixes: fixes });
        }
        for (const id2 in draft.stations) {
          if (id2 === id) continue;
          const s2 = draft.stations[id2]; if (M.isVirt(s2)) continue;
          const dm = U.dist(s.x, s.y, s2.x, s2.y) * CFG.CELL_M, need = M.spacingBetween(draft, id, id2);
          if (dm + 1e-6 < need) {
            conflict({ type: 'spacing', kind: 'station', ref: id, ref2: id2, x: (s.x + s2.x) / 2, y: (s.y + s2.y) / 2, msg: '车站「' + s.name + '」与「' + s2.name + '」相距仅 ' + Math.round(dm) + ' m（最小 ' + need + ' m）', how: '两座独立车站至少相距 ' + need + ' m。移开车站后，可在步行路径 ' + CFG.walk.transferMaxM + ' m 内形成站外换乘；若希望同站换乘，可直接连接已有车站。', fixes: o ? [{ label: '撤回移动', op: 'restoreStation', station: id }, { label: '移动车站', op: 'editStation', station: id }] : [{ label: '删除「' + s.name + '」', op: 'removeStation', station: id }, { label: '移动车站', op: 'editStation', station: id }] });            break;
          }
        }
      }
      // 步行接入
      if (c >= 0) {
        const i = c % city.W, j = (c / city.W) | 0, VW = city.VW;
        const vs = [j * VW + i, j * VW + i + 1, (j + 1) * VW + i, (j + 1) * VW + i + 1];
        let ok = false; for (const v of vs) if (city.walk.deg[v] > 0) ok = true;
        if (!ok && touchedSt.has(id)) warn('车站「' + s.name + '」周边暂无步行道路，覆盖与客流受限（城市发展后会改善）', s.x, s.y, id, 'station');
      }
    }
    for (const id in off.stations) if ((!draft.stations[id] || M.isVirt(draft.stations[id])) && !M.isVirt(off.stations[id])) {
      const os = off.stations[id];
      res.changes.del.push('拆除车站「' + os.name + '」');
      const busRate = stationBusRefundRate(off, id, os);
      if (busRate > 0) {
        const refAmt = M.stationCostOf(off, id, os.type, os.size, builtYear(os)) * busRate;
        addRefund('公交撤站回款 · ' + os.name + '（返还 ' + Math.round(busRate * 100) + '%）', refAmt, id, os.x, os.y);
      }
    }

    // 轨道：按需懒计算正式网络几何，避免建 1 座站重算全图上千段既有轨道几何
    const offGeom = {};
    const getOffGeom = function (id) {
      let g = offGeom[id];
      if (!g && off.segments[id]) g = offGeom[id] = M.segGeom(off, off.segments[id], city);
      return g;
    };
    // 共线运营：同一条物理轨道只建一次。已建轨道上新增的线路区段不另收建设与拆迁费；
    // 同一草案里新建的共线区段只按编号最小的一段计费
    const coFree = new Map();   // 区段 → 共用其轨道的线路
    {
      const byKey = new Map();
      for (const id in draft.segments) { const s = draft.segments[id], k = M.trackKey(s); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(s); }
      byKey.forEach(function (list) {
        if (list.length < 2) return;
        const built = list.find(function (s) { const o = off.segments[s.id]; return o && M.trackKey(o) === M.trackKey(s); });
        const payer = built || list.slice().sort(function (x, y) { return M.idNum(x.id) - M.idNum(y.id); })[0];
        for (const s of list) if (s !== payer && s.line !== payer.line) coFree.set(s.id, draft.lines[payer.line]);
      });
    }
    const groups = new Map();
    const usedBase = new Set();
    // 改了运行速度的线路（v2.5）：全线按新速度的最小半径复核
    const respeed = new Set();
    for (const lid in draft.lines) if (off.lines[lid] && M.lineKmh(off.lines[lid]) !== M.lineKmh(draft.lines[lid])) respeed.add(lid);
    // Starry 社区版：隔音屏按轨道计费，已装隔音屏的轨道不重复收费
    const paidBarriers = new Set(Object.values(off.segments).filter(x => x && x.noiseBarrier).map(M.trackKey));
    const ptsEq = function (a, b) {
      if (a === b) return true;
      const la = a ? a.length : 0, lb = b ? b.length : 0;
      if (la !== lb) return false;
      for (let i = 0; i < la; i++) if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
      return true;
    };
    const arrEq = function (a, b) {
      if (!a && !b) return true;
      if (!a || !b || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    };
    const trEq = function (a, b) {
      if (!a && !b) return true;
      return !!(a && b && a.x === b.x && a.y === b.y && a.to === b.to);
    };
    const dirtySt = new Set();
    for (const sid in draft.stations) {
      const a = draft.stations[sid], b = off.stations[sid];
      if (!b || a.x !== b.x || a.y !== b.y || !arrEq(a.pd ? Object.keys(a.pd) : null, b.pd ? Object.keys(b.pd) : null)) {
        dirtySt.add(sid);
      } else if (a.pd) {
        for (const k in a.pd) if (a.pd[k] !== b.pd[k]) { dirtySt.add(sid); break; }
      }
    }
    for (const sid in off.stations) if (!draft.stations[sid]) dirtySt.add(sid);
    for (const id in off.segments) if (!draft.segments[id]) { const os = off.segments[id]; dirtySt.add(os.a); dirtySt.add(os.b); }
    for (const id in draft.segments) {
      const s = draft.segments[id], o = off.segments[id];
      if (!o || o.a !== s.a || o.b !== s.b || o.line !== s.line || o.type !== s.type || (o.curve || '') !== (s.curve || '') || !!o.noiseBarrier !== !!s.noiseBarrier || !trEq(o.transition, s.transition) || !arrEq(o.tunnel, s.tunnel) || !ptsEq(o.pts, s.pts)) {
        dirtySt.add(s.a); dirtySt.add(s.b);
      }
    }
    for (const id in draft.segments) {
      const s = draft.segments[id];
      const o = off.segments[id];
      if (o && !respeed.has(s.line) && !dirtySt.has(s.a) && !dirtySt.has(s.b)) {
        usedBase.add(id);
        continue;
      }
      const g = M.segGeom(draft, s, city);
      const line = draft.lines[s.line];
      const lname = line ? line.name : '';
      const A = draft.stations[s.a], B = draft.stations[s.b];
      const lbl = lname + ' ' + A.name + '—' + B.name;
      let base = null;
      if (o) base = [id]; else if (s.base) base = s.base.filter(function (b) { return off.segments[b]; });
      if (base && base.length) for (const b of base) usedBase.add(b);
      let full = false;
      const shared = coFree.get(id), shareTxt = shared ? '与 ' + shared.name + ' 共线运营，沿用同一条轨道，不另收建设费' : '';
      if (!base || !base.length) { full = true; res.changes.add.push(shared ? '共线运营 ' + lbl + '（' + shareTxt + '）' : '新建轨道 ' + lbl + '（' + U.fmtKm(g.lenM) + '，' + CFG.metro.typeName[s.type] + '）'); res.affectedLines.add(s.line); }
      else {
        // 原轨道可能不止一段（拆除中间站后合并），逐段比较建设方式、高度转换与山体隧道：全部不同按新建计费；部分不同则对不同的那部分按改建计费
        const diffT = base.filter(function (b) { return off.segments[b].type !== s.type || JSON.stringify(off.segments[b].transition || null) !== JSON.stringify(s.transition || null) || JSON.stringify(off.segments[b].tunnel || null) !== JSON.stringify(s.tunnel || null); });
        if (diffT.length === base.length) { full = true; res.changes.mod.push('轨道 ' + lbl + ' 改为' + CFG.metro.typeName[s.type] + (shared ? '（' + shareTxt + '）' : '（按新建计费）')); res.affectedLines.add(s.line); }
        else {
          const key = base.slice().sort().join('+');
          if (!groups.has(key)) groups.set(key, { base: base, segs: [], lbl: lbl, type: s.type, changed: false });
          const gr = groups.get(key);
          gr.segs.push({ s: s, g: g });
          // 车站移动或本线站台方向改变、线形模式（平滑 / 穿点）改变，都会改变区段线形
          const stMoved = function (sid) { const a = draft.stations[sid], b = off.stations[sid]; return !b || a.x !== b.x || a.y !== b.y || M.platDirChanged(off, draft, sid, s.line); };
          const changed = !o || o.a !== s.a || o.b !== s.b || JSON.stringify(o.pts) !== JSON.stringify(s.pts) || (o.curve || '') !== (s.curve || '') || stMoved(s.a) || stMoved(s.b);
          if (changed) { res.affectedLines.add(s.line); touched.add(id); gr.changed = true; }
          // 只改变所属线路（贯通、拆出支线）：不算线形调整，但仍检查相接处的转角与半径
          else if (o && o.line !== s.line) { res.affectedLines.add(s.line); res.affectedLines.add(o.line); touched.add(id); }
          if (diffT.length && shared) { res.changes.mod.push('轨道 ' + lbl + ' 改为' + CFG.metro.typeName[s.type] + '（' + shareTxt + '）'); res.affectedLines.add(s.line); touched.add(id); gr.changed = true; gr.retyped = true; }
          else if (diffT.length) {
            const pg = { lenM: 0, waterM: 0, hillM: 0, protM: 0, railS: 0, railV: 0, herM: 0, guardM: 0 }, from = new Set();
            for (const b of diffT) { const og = getOffGeom(b); pg.lenM += og.lenM; pg.waterM += og.waterM; pg.hillM += og.hillM; pg.protM += og.protM; pg.herM += og.herM || 0; pg.guardM += og.guardM || 0; pg.railS += og.railS || 0; pg.railV += og.railV || 0; from.add(CFG.metro.typeName[off.segments[b].type]); }
            res.changes.mod.push('轨道 ' + lbl + ' 中原为' + Array.from(from).join('、') + '的 ' + U.fmtKm(pg.lenM) + ' 改为' + CFG.metro.typeName[s.type] + '（按新建计费）');
            item('construction', '改建轨道 ' + lbl + '（' + U.fmtKm(pg.lenM) + ' 改为' + CFG.metro.typeName[s.type] + '）', M.trackCostFor(pg, s.type, year, line, city), id);
            if (line && !M.noDemolition(line)) {
              const dm = (M.isTram(line) ? M.tramTrackDemolition : M.trackDemolition)(city, g, s.type, year, U.clamp(pg.lenM / Math.max(1, g.lenM), 0, 1));
              item('demolition', '沿线拆迁 ' + lbl, dm.cost, id);
              res.demolitions.push.apply(res.demolitions, dm.cells);
            }
            res.affectedLines.add(s.line); touched.add(id); gr.changed = true; gr.retyped = true;
          }
        }
      }
      // Starry 社区版：新加隔音屏按轨道一次性计费（同一轨道多段只收一次）
      if (s.noiseBarrier && !(base?.length && base.every(x => off.segments[x].noiseBarrier))) {
        const key = M.trackKey(s);
        if (!paidBarriers.has(key)) {
          const fee = CM.Noise.cost(s, g, year);
          if (fee > 0) {
            item('upgrade', '增设隔音屏 · ' + lbl, fee, id);
            paidBarriers.add(key);
            res.affectedLines.add(s.line);
            res.changes.mod.push('增设隔音屏 · ' + lbl);
          }
        }
      }
      if (full) { touched.add(id); res.paidLen[id] = g.lenM; }
      if (full && !shared) {
        const parts = g.parts || [{ type: s.type, g: g }];
        const gd = M.speedGrade(line);
        for (const p of parts) {
          const type = p.type, part = p.g;
          const rn = M.railCrossN(part, type);
          const itemNm = (base && base.length ? '改建轨道 ' : '新建轨道 ') + lbl + '（' + U.fmtKm(part.lenM) + (part.waterM > 1 ? '，' + (type === 'underground' ? '越江隧道 ' : '跨江桥梁 ') + U.fmtKm(part.waterM) : '') + (rn ? '，' + (type === 'underground' ? '下穿' : '上跨') + '铁路 ' + rn + ' 处' : '') + (M.isLight(line) ? '，' + M.segModeName[M.segMode(part, city, line)] : '') + '）';
          item('construction', itemNm, M.trackCostFor(part, type, year, line, city), id);
          // 轻轨类：按沿路三档累计里程，供线路详情与画线统计条使用（公交与电车同结构，字段名沿用 tram）
          if (M.isLight(line)) {
            const md = M.segMode(part, city, line);
            res.tram = res.tram || { along: 0, cross: 0, own: 0, water: 0 };
            res.tram[md] += part.lenM; res.tram.water += Math.min(part.waterM || 0, part.lenM);
          }
          if (line && !M.noDemolition(line)) {
            const dm = (M.isTram(line) ? M.tramTrackDemolition : M.trackDemolition)(city, part, type, year);
            item('demolition', '沿线拆迁 ' + lbl, dm.cost, id);
            res.demolitions.push.apply(res.demolitions, dm.cells);
          }
          // 公交没有土建（v3.40）：不产生景区环境保护费，也不计入保护区加固
          if (part.hillM > 1 && !M.isBus(line)) item('construction', '风景区环境保护费 · ' + lbl + '（景区内 ' + U.fmtKm(part.hillM) + '）', M.envTrackFee(part, type, year), id);
          if (gd.track > 0) item('construction', '高速线路附加（' + gd.kmh + ' km/h）· ' + lbl, part.lenM / 1000 * C.trackPerKm[type] * gd.track * ci, id);
        }
      }
      // 只复查线位或建设方式实际改变的轨道；共线使用和纯线路归属调整保留原选址。
      const oldPath = getOffGeom(id)?.pts;
      const reversed = o && o.a === s.b && o.b === s.a;
      const changedPath = oldPath && g.pts !== oldPath && (g.pts.length !== oldPath.length || g.pts.some(function (p, i) {
        const q = oldPath[reversed ? oldPath.length - 1 - i : i];
        return U.dist(p[0], p[1], q[0], q[1]) > 1e-6;
      }));
      const changedGrade = o && (o.type !== s.type || JSON.stringify(o.transition || null) !== JSON.stringify(s.transition || null) || JSON.stringify(o.tunnel || null) !== JSON.stringify(s.tunnel || null));
      const site = !retainedRail.has(id) && (o ? changedGrade || changedPath : !shared || !!s.tk);
      if (site) siteWork.add(id);
      const toUnder = { label: '改为地下（隧道）', op: 'segType', seg: id, value: 'underground' };
      const editSeg = { label: '调整线形', op: 'editSeg', seg: id };
      // 定制制式限定的建设方式（如重庆单轨仅高架/地下、新加坡轻轨仅高架）
      if (line && !M.isLight(line)) {
        const allowT = M.system(line) && M.system(line).types;
        if (allowT && (allowT.indexOf(s.type) < 0 || (s.transition && allowT.indexOf(s.transition.to) < 0))) {
          conflict({ type: 'sys', kind: 'seg', ref: id, x: g.pts[0][0], y: g.pts[0][1],
            msg: lbl + '：' + M.sysName(line) + '只能建' + allowT.map(function (t) { return CFG.metro.typeName[t]; }).join('或') + '线路',
            how: '把这段轨道改为允许的建设方式。',
            fixes: [{ label: '改为' + CFG.metro.typeName[allowT[0]], op: 'segType', seg: id, value: allowT[0] }] });
        }
      }
      if (line && M.isBus(line) && (s.type !== 'surface' || s.transition || s.tunnel)) {
        conflict({ type: 'busLevel', kind: 'seg', ref: id, x: g.pts[0][0], y: g.pts[0][1],
          msg: lbl + '：公交只有地面线路，不能设为' + (s.type !== 'surface' ? CFG.metro.typeName[s.type] + '线' : '隧道或高度转换'),
          how: '公交车直接走城市道路、路边设站，没有地下隧道或高架桥。把这段改为地面线即可。',
          fixes: [{ label: '改为地面线', op: 'segType', seg: id, value: 'surface' }] });
      }
      if (!M.isBus(line) && g.invalidTunnel) conflict({ type: 'hill', kind: 'seg', ref: id, x: A.x, y: A.y, msg: lbl + '：山体隧道洞口超出区间', how: '在区间详情重新设置两个洞口。', fixes: [editSeg] });
      if (!M.isBus(line) && g.tunnel) {
        for (const metres of g.tunnel) {
          const p = U.posAt(g.pts, g.cum, metres / CFG.CELL_M, {});
          const c0 = city.cellAt(p.x, p.y);
          if (c0 < 0 || city.waterDistAt(p.x, p.y) < 0 || city.cellLocked(c0) || city.lu[c0] === LU.HILL || city.regions[city.region[c0]].scenic || (city.heritage && city.heritage[c0]) || M.protectedLm(city, c0) || city.lu[c0] === LU.AIRPORT) {
            conflict({ type: 'hill', kind: 'seg', ref: id, x: p.x, y: p.y, msg: lbl + '：隧道洞口须放在已开放、可施工的陆地上', how: '把洞口移到山体、风景区、水面或保护范围外的陆地。', fixes: [editSeg] });
          }
        }
      }
      // 轻轨类：跨江按独立路基计、单段水面不超过该制式上限并限速
      // 公交不同（v3.41）：公交车可以过江，但只能走已有的桥——按桥梁覆盖率判定，不再用长度上限。
      if (M.isLight(line)) {
        const lcfg = M.cfgOf(line), maxW = lcfg.crossWaterMaxM || 1500;
        if (M.isBus(line)) {
          const bc = M.bridgeCoverage(city, g, year);
          if (bc.offM > 250) {
            const hit = bc.offHit || g.pts[0];
            conflict({ type: 'busWater', kind: 'seg', ref: id, x: hit[0], y: hit[1], msg: lbl + '：公交跨江约 ' + U.fmtKm(bc.offM) + ' 的江面没有桥（江面共 ' + U.fmtKm(bc.waterM) + '）', how: '公交车只能走已有的桥或隧道过江（马鞍山长江大桥、马钢公路桥这类）。把转弯点拖到桥上沿桥过江，或让这段改由地铁 / 有轨电车承担。', fixes: [editSeg] });
          }
        } else if ((g.waterM || 0) > maxW) conflict({ type: 'tramWater', kind: 'seg', ref: id, x: g.pts[0][0], y: g.pts[0][1], msg: lbl + '：跨江段长约 ' + U.fmtKm(g.waterM) + '，超过' + M.sysName(line) + ' ' + U.fmtKm(maxW) + ' 的上限', how: M.sysName(line) + '跨江要保持较低的运行速度，特大桥隧在工程上也不成立。改线到更窄的江面、改用高架短桥，或把这段改由地铁承担。', fixes: [editSeg] });
      }
      if (g.outside) conflict({ type: 'outside', kind: 'seg', ref: id, x: A.x, y: A.y, msg: lbl + '：超出地图范围', how: '把转弯点或车站移回地图内。', fixes: [editSeg] });
      // 风景/文保/受保护建筑/机场/铁路这几类按实际区段部分（含山体隧道/高度转换分段）判定；公交段一律豁免土建冲突。
      const pEnd = CM.Fac && (CM.Fac.isPortalStation(A) || CM.Fac.isPortalStation(B));
      const inheritedUntouched = s.inherited && !touched.has(id);
      if (site) for (const lk of g.locked) if (!inheritedUntouched && (!pEnd || lk.open == null)) conflict({ type: 'locked', kind: 'seg', ref: id, x: lk.x, y: lk.y, msg: lbl + '：经过尚未开放的区域「' + lk.name + '」', how: lk.open == null ? '该区域' + U.regionLock(lk) + '，线路不能穿过。用「修改」工具拖动控制点绕开。' : '该区域' + U.regionLock(lk) + '，开放前不能建设。用「修改」工具拖动控制点绕开，或等区域开放后再建。', fixes: [editSeg, { label: '删除该区段', op: 'removeSeg', seg: id }] });
      for (const pSeg of g.parts || [{ type: s.type, g: g }]) {
        const type = pSeg.type, part = pSeg.g;
        if (site && !M.isBus(line) && part.hillM > 1 && type !== 'underground') {
          const isSc = part.hillHit && part.hillHit[3];
          const tun = M.suggestMountainTunnel(g, city);
          const fixes = tun ? [{ label: '自动设穿山隧道', op: 'autoTunnel', seg: id, value: tun }, toUnder, editSeg] : [toUnder, editSeg];
          conflict({ type: 'hill', kind: 'seg', ref: id, x: part.hillHit[0], y: part.hillHit[1],
            msg: lbl + '：穿过' + (isSc ? part.hillHit[2] + '，风景区' : '山体，山地区域') + '禁止地面/高架轨道',
            how: '穿过山体必须改为地下或设置穿山隧道。' + (tun ? '可点击「自动设穿山隧道」保留两端轨面标高，或整段改为地下。' : '在当前区间两端难以找到平地洞口，请改为地下线路。'),
            fixes: fixes });
        }
        if (site && !M.isBus(line) && (part.herM > 1 || part.guardM > 1) && type !== 'underground' && part.herHit && !s.inherited && touched.has(id)) conflict({ type: 'protected', kind: 'seg', ref: id, x: part.herHit[0], y: part.herHit[1], msg: part.herHit[3] === 2 ? lbl + '：地面/高架轨道将穿过「' + part.herHit[2] + '」，这里只能走地下' : lbl + '：地面/高架轨道将穿过历史城区「' + part.herHit[2] + '」，这里只能走地下', how: part.herHit[3] === 2 ? '改为地下线，或绕开保护范围。' : '改为地下线，或绕开历史城区。' });
        if (site && !M.isBus(line) && part.protM > 1 && type !== 'underground' && (!s.inherited || touched.has(id))) conflict({ type: 'protected', kind: 'seg', ref: id, x: part.protHit[0], y: part.protHit[1], msg: lbl + '：地面/高架轨道将穿过受保护建筑「' + part.protNames.join('、') + '」', how: '历史建筑和重要地标不能拆除。改为地下从下方穿越（需加固费用），或调整线形绕开。', fixes: [toUnder, editSeg] });
        if (site && !M.isBus(line) && part.airM > 1 && type !== 'underground') conflict({ type: 'airport', kind: 'seg', ref: id, x: part.airHit[0], y: part.airHit[1], msg: lbl + '：' + (D.airport.name || '机场') + '照常运营，范围内不能建地面或高架轨道', how: '机场范围内只能以隧道穿越。把这段轨道改为地下，或调整线形绕开机场。', fixes: [toUnder, editSeg] });
        // 既有铁路干线（v5.57）：沿原线位（车站间加站、微调线形）仍与背景铁路走廊重合的接触不算新增平交；
        // 真正改线到走廊外横穿其他铁路时仍按平交提示。接管铁路（tk）沿用原线位的部分同样豁免。
        const crossings = site && type === 'surface' && part.railS > 0 && !M.isLight(line) ? part.railSurf.filter(p => {
          if (s.tk && (base || []).some(b => off.segments[b] && off.segments[b].tk === s.tk && U.distToPoly(p[0], p[1], getOffGeom(b).pts) <= 0.32)) return false;
          if (line && line.railway && (base || []).some(b => off.segments[b] && U.distToPoly(p[0], p[1], getOffGeom(b).pts) <= 0.32)) return false;
          return true;
        }) : [];
        if (crossings.length) {
          const p = crossings[0];
          conflict({ type: 'rail', kind: 'seg', ref: id, x: p[0], y: p[1], msg: lbl + '：地面轨道与铁路平面交叉（' + crossings.length + ' 处）', how: '地铁不能与铁路平交。把这段轨道改为高架（上跨铁路）或地下（下穿铁路），每处交叉会增加相应的跨越费用；也可以调整线形，在铁路的高架段下方通过。', fixes: [{ label: '改为高架', op: 'segType', seg: id, value: 'elevated' }, toUnder, editSeg] });
        }
      }
      // 公交没有轨道、直接沿城市道路转弯（v3.29）：不设曲线半径限制，跳过弯道冲突与限速提示。
      // config 里 3/6 m 只是防止线形退化（重合点、零长度段）的几何下限；地铁/电车仍严格校验。
      if (!M.isBus(line) && (touched.has(id) || respeed.has(s.line)) && isFinite(g.minRadiusM)) {
        const R = Math.round(g.minRadiusM), p = g.minRxy || [A.x, A.y], minR = M.minRadius(line), warnR = M.warnRadius(line), kmhTxt = M.lineKmh(line) !== 80 ? '（' + M.lineKmh(line) + ' km/h 线路）' : '';
        const isExistingInsertRadius = !respeed.has(s.line) && base && base.length && base.some(b => !!off.segments[b]) && (
          !off.stations[s.a] || !off.stations[s.b] ||
          base.some(b => {
            const og = getOffGeom(b);
            return og && ((isFinite(og.minRadiusM) && og.minRadiusM < minR) || (og.pts && U.distToPoly(p[0], p[1], og.pts) <= 0.65));
          })
        );
        if (R < minR && (unchangedRail.has(id) || (line && isRailEntityLine(line) && base && base.length) || isExistingInsertRadius)) warn(lbl + '：' + (isRailEntityLine(line) ? '既有铁路' : '既有线路加站/原线形') + '弯道半径约 ' + R + ' m，小于 ' + minR + ' m' + kmhTxt + '，列车在这里限速通过', p[0], p[1], id);
        else if (R < minR) {
          const fixes = [{ label: '自动调顺', op: 'autoFit', seg: id }, editSeg];
          const pts = s.pts || [];
          let nearK = -1, nd = 0.8;
          for (let k = 0; k < pts.length; k++) { const d = U.dist(pts[k][0], pts[k][1], p[0], p[1]); if (d < nd) { nd = d; nearK = k; } }
          if (nearK >= 0) fixes.splice(1, 0, { label: '删除此处转弯点', op: 'removeBend', seg: id, k: nearK });
          conflict({ type: 'radius', kind: 'seg', ref: id, x: p[0], y: p[1], msg: lbl + '：转弯半径约 ' + R + ' m，小于最小半径 ' + minR + ' m' + kmhTxt, how: '点「自动调顺」让系统重新找线形；也可以用「修改」工具拖动区段加转弯点、或在中途放虚拟节点（绘线时 Shift+点击）放缓弯道，或拉开车站距离。车站两侧约 ' + CFG.metro.platformHalfM + ' m 必须是直线站台。', fixes: fixes });
        } else if (R < warnR) warn(lbl + '：转弯半径约 ' + R + ' m，列车需限速通过', p[0], p[1], id);
      }
      // 坡道：地下、地面、高架之间转换（含车站自定义标高与区段高度转换点）需要足够长度
      if (!retainedRail.has(id) && (touched.has(id) || touchedSt.has(s.a) || touchedSt.has(s.b))) {
        const va = M.isVirt(A), vb = M.isVirt(B), tA = M.endType(draft, s, s.a), tB = M.endType(draft, s, s.b);
        const zA = va ? undefined : M.stationLevel(A, tA), zB = vb ? undefined : M.stationLevel(B, tB);
        const need = (zA != null || zB != null) ? M.rampNeed(tA, s.type, tB, line, va, vb, zA, zB) : M.rampNeed(tA, s.type, tB, line, va, vb);
        const rampCfg = M.cfgOf(line);
        const rampLv = rampCfg.levelM || CFG.metro.levelM, gmax = rampCfg.maxGrade || CFG.metro.maxGrade;
        if (g.transitionTo) {
          const after = M.rampNeed(tA, g.transitionTo, tB, line, va, vb, zA, zB).b;
          const ramp = Math.abs(rampLv[g.transitionTo] - rampLv[s.type]) / gmax;
          const at = g.transitionAt * CFG.CELL_M, pa = va ? 0 : CFG.metro.platformHalfM, pb = vb ? 0 : CFG.metro.platformHalfM;
          if (g.transitionOffset > 0.75 || at < pa + need.a || g.lenM - at < ramp + pb + after) {
            const p = U.posAt(g.pts, g.cum, g.transitionAt, {});
            conflict({ type: 'ramp', kind: 'seg', ref: id, x: p.x, y: p.y, msg: lbl + '：高度转换点或坡道空间不足（坡道约 ' + Math.round(ramp) + ' m）', how: '转换点要靠近轨道，并为坡道和两端站台留出距离。可在区段详情调整转换位置。', fixes: [editSeg] });
          }
        } else {
          const avail = g.lenM - (va ? 0 : CFG.metro.platformHalfM) - (vb ? 0 : CFG.metro.platformHalfM);
          const req = need.a + need.b;
          if (req > 1 && req > avail) {
            const mid = U.posAt(g.pts, g.cum, g.lenC / 2, {});
            const fixes = [];
            if (tA === tB && s.type !== tA) fixes.push({ label: '改为' + CFG.metro.typeName[tA], op: 'segType', seg: id, value: tA });
            const pick = need.b > need.a ? [s.b, B, tB] : [s.a, A, tA];
            if (!M.isVirt(pick[1])) {
              if (pick[2] !== s.type) fixes.push({ label: '把「' + pick[1].name + '」本线站台改为' + CFG.metro.typeName[s.type], op: 'platType', station: pick[0], line: s.line, value: s.type });
              else fixes.push({ label: '恢复「' + pick[1].name + '」默认标高', op: 'resetElevation', station: pick[0] });
            }
            fixes.push({ label: M.isVirt(pick[1]) ? '移动虚拟节点' : '移动车站', op: 'editStation', station: pick[0] });
            conflict({ type: 'ramp', kind: 'seg', ref: id, x: mid.x, y: mid.y, msg: lbl + '：' + CFG.metro.typeName[tA] + '/' + CFG.metro.typeName[s.type] + '/' + CFG.metro.typeName[tB] + '转换坡道不足（需约 ' + Math.round(req) + ' m，可用 ' + Math.max(0, Math.round(avail)) + ' m）', how: M.sysName(line) + '最大坡度为 ' + Math.round((rampCfg.maxGrade || CFG.metro.maxGrade) * 100) + '%，地下与高架之间高差约 ' + (rampLv.elevated - rampLv.underground) + ' m，需要较长坡道。让区间与两端站台采用相同的建设方式，或拉长两站距离；换乘站可以为本线单独设站台层（天地换乘）。', fixes: fixes });
          }
        }
      }
    }
    // 车站前后转角（站台为直线，线路不能在车站处急转）
    segsBySt.forEach(function (list, sid) {
      const byLine = new Map();
      for (const s of list) { if (!byLine.has(s.line)) byLine.set(s.line, []); byLine.get(s.line).push(s); }
      byLine.forEach(function (ls, lid) {
        if (ls.length < 2 || M.isVirt(draft.stations[sid])) return;   // 虚拟节点处的弯道由区段线形与半径检查
        if (!touchedSt.has(sid) && !ls.some(function (s) { return touched.has(s.id); })) return;
        if (ls.every(s => retainedRail.has(s.id))) return;
        const S = draft.stations[sid];
        const dirs = ls.map(function (s) { const p = M.adjCtrl(draft, s, sid); const dx = p[0] - S.x, dy = p[1] - S.y, l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; });
        let worst = 0;
        for (let i = 0; i < ls.length; i++) {
          let best = 180;
          for (let j = 0; j < ls.length; j++) {
            if (i === j) continue;
            const dot = U.clamp(dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1], -1, 1);
            best = Math.min(best, 180 - Math.acos(dot) * 180 / Math.PI);
          }
          worst = Math.max(worst, best);
        }
        // 转向上限按制式取（v3.40）：公交在路口 90° 拐弯是常态，cfg.bus 放宽到 120°
        const tl = M.cfgOf(draft.lines[lid]);
        const turnMax = ls.every(function (s) { return s.curve === 'arc'; }) ? (tl.maxTurnArcDeg || CFG.metro.maxTurnArcDeg) : (tl.maxTurnAtStationDeg || CFG.metro.maxTurnAtStationDeg);
        if (worst > turnMax) {
          const ln = draft.lines[lid];
          const isExistingInsertTurn = !off.stations[sid] && !respeed.has(lid) && worst <= 105 && ls.every(function (s) { return s.base && s.base.some(function (b) { return !!off.segments[b]; }); });
          if (isExistingInsertTurn) {
            warn((ln ? ln.name : '') + ' 在既有线路加站「' + S.name + '」处原线形转向约 ' + Math.round(worst) + '°，列车在这里限速通过', S.x, S.y, sid, 'station');
          } else {
            conflict({ type: 'turn', kind: 'station', ref: sid, x: S.x, y: S.y, msg: (ln ? ln.name : '') + ' 在车站「' + S.name + '」前后转向约 ' + Math.round(worst) + '°（最大 ' + turnMax + '°）', how: '站台是一段直线，列车不能在车站处急转。把车站移到转弯之前或之后，或在车站两侧增加转弯点，让线路先直行进出车站再转弯。', fixes: [{ label: '移动车站', op: 'editStation', station: sid }].concat(ls.filter(function (s) { return (s.pts || []).length; }).slice(0, 1).map(function (s) { return { label: '调整线形', op: 'editSeg', seg: s.id }; })) });
          }
        }
      });
    });
    // 地面线路平交
    // 地面线路平交：
    // 公交没有钢轨（v3.39）：直接在城市道路上行驶，与任何轨道平面交叉都不构成冲突。
    // 有轨电车（v3.64）：不是全封闭系统，现实里两条有轨电车线的地面轨道十字交叉是常态，
    //   因此任意一方是有轨电车（或公交）即放行；只有「地铁 ↔ 地铁」的地面平交仍判冲突。
    //   有轨电车与地铁之间的平交也随之放行——有轨电车穿越地铁地面段与路口十字交叉同理。
    const surf = [];
    const surfacePoints = function (g) { return g.parts ? g.parts.filter(function (p) { return p.type === 'surface'; }).map(function (p) { return p.g.pts; }) : [g.pts]; };
    for (const id in draft.segments) {
      const s = draft.segments[id];
      if (s.type !== 'surface' && !(s.transition && s.transition.to === 'surface')) continue;
      if (M.isBus(draft.lines[s.line])) continue;
      surf.push(s);
    }
    const surfWork = surf.filter(function (s) { return siteWork.has(s.id); });
    if (surfWork.length) {
      const segBox = function (net0, s) {
        const A = net0.stations[s.a], B = net0.stations[s.b];
        let x0 = Math.min(A.x, B.x), x1 = Math.max(A.x, B.x), y0 = Math.min(A.y, B.y), y1 = Math.max(A.y, B.y);
        for (const p of s.pts || []) {
          if (p[0] < x0) x0 = p[0]; else if (p[0] > x1) x1 = p[0];
          if (p[1] < y0) y0 = p[1]; else if (p[1] > y1) y1 = p[1];
        }
        return [x0 - 0.6, y0 - 0.6, x1 + 0.6, y1 + 0.6];
      };
      const seenPairs = new Set();
      for (const s1 of surfWork) {
        const b1 = segBox(draft, s1), g1 = M.segGeom(draft, s1, city), p1s = surfacePoints(g1);
        for (const s2 of surf) {
          if (s1.id === s2.id) continue;
          const pk = s1.id < s2.id ? (s1.id + '|' + s2.id) : (s2.id + '|' + s1.id);
          if (seenPairs.has(pk)) continue;
          seenPairs.add(pk);
          const b2 = segBox(draft, s2);
          if (b1[2] < b2[0] || b2[2] < b1[0] || b1[3] < b2[1] || b2[3] < b1[1]) continue;
          const g2 = M.segGeom(draft, s2, city);
          let hit = null;
          for (const p of p1s) { for (const q of surfacePoints(g2)) { hit = polyCross(p, q, 0.3); if (hit) break; } if (hit) break; }
          if (!hit) continue;
          if (M.isTram(draft.lines[s1.line]) || M.isTram(draft.lines[s2.line])) continue;
          if (M.systemId(draft.lines[s1.line]) === M.systemId(draft.lines[s2.line]) && M.system(draft.lines[s1.line]) && M.system(draft.lines[s1.line]).level) continue;
          conflict({ type: 'level', kind: 'seg', ref: s1.id, x: hit[0], y: hit[1], msg: '两条地面轨道平面交叉（' + (draft.lines[s1.line] ? draft.lines[s1.line].name : '') + ' 与 ' + (draft.lines[s2.line] ? draft.lines[s2.line].name : '') + '）', how: '地铁不能平面交叉。把其中一段改为高架或地下形成立体交叉，或在交叉处设换乘站。', fixes: [{ label: '改为高架', op: 'segType', seg: s1.id, value: 'elevated' }, { label: '改为地下', op: 'segType', seg: s1.id, value: 'underground' }] });
        }
      }
    }
    // 线形调整：与“已付费长度”比较（旧存档没有记录时按已建长度），免费的小幅调整会累计，
    // 多次小改累计超过免费额度时按累计增加的长度收费（与车站“自上次付费选址累计”的规则一致）
    groups.forEach(function (gr) {
      let baseLen = 0, basePaid = 0, baseWater = 0, baseHill = 0, baseProt = 0, dLen = 0, dWater = 0, dHill = 0, dProt = 0, baseRS = 0, baseRV = 0, dRS = 0, dRV = 0;
      for (const b of gr.base) { const g = getOffGeom(b), pl = off.segments[b].paidLen; baseLen += g.lenM; basePaid += pl != null ? pl : g.lenM; baseWater += g.waterM; baseHill += g.hillM; baseProt += g.protM; baseRS += g.railS || 0; baseRV += g.railV || 0; }
      for (const x of gr.segs) { dLen += x.g.lenM; dWater += x.g.waterM; dHill += x.g.hillM; dProt += x.g.protM; dRS += x.g.railS || 0; dRV += x.g.railV || 0; }
      if (!gr.retyped && gr.segs.every(x => retainedRail.has(x.s.id))) {
        if (gr.segs.length !== gr.base.length) res.changes.mod.push('接管铁路 ' + gr.lbl + ' 中间插站（沿用原线位，不另收轨道费）');
        for (const x of gr.segs) res.paidLen[x.s.id] = basePaid * x.g.lenM / Math.max(1, dLen);
        return;
      }
      const step = dLen - baseLen, extra = dLen - basePaid;   // 本次变化；自上次付费以来的累计变化
      const shaped = gr.changed || gr.segs.length !== gr.base.length;
      const allShared = gr.segs.every(function (x) { return coFree.has(x.s.id); });   // 共线区段随所用轨道一起调整，费用记在该轨道上
      let charged = false;
      if (shaped || Math.abs(step) > 1) {
        if (allShared) {
          if (gr.changed && !gr.retyped) res.changes.mod.push('调整线形 ' + gr.lbl + '（与 ' + coFree.get(gr.segs[0].s.id).name + ' 共线，随同一条轨道调整）');
        } else if (extra > C.freeLengthM && step > 1) {
          charged = true;
          const pseudo = { lenM: extra, waterM: Math.max(0, dWater - baseWater), hillM: Math.max(0, dHill - baseHill), protM: Math.max(0, dProt - baseProt), railS: Math.max(0, dRS - baseRS), railV: Math.max(0, dRV - baseRV) };
          const acc = Math.abs(extra - step) > 1 ? '（含此前免费调整累计 ' + U.fmtKm(extra - step) + '）' : '';
          res.changes.mod.push('调整线形 ' + gr.lbl + '：增加 ' + U.fmtKm(extra) + acc);
          item('construction', '延长/调整轨道 ' + gr.lbl + '（+' + U.fmtKm(extra) + acc + '）', M.trackCostFor(pseudo, gr.type, year, draft.lines[gr.segs[0].s.line], city), gr.segs[0].s.id);
          if (pseudo.hillM > 1) item('construction', '风景区环境保护费 · ' + gr.lbl + '（景区内 +' + U.fmtKm(pseudo.hillM) + '）', M.envTrackFee(pseudo, gr.type, year), gr.segs[0].s.id);
          const grLine = draft.lines[gr.segs[0].s.line];
          if (grLine && !M.noDemolition(grLine)) for (const x of gr.segs) {
            const dm = (M.isTram(grLine) ? M.tramTrackDemolition : M.trackDemolition)(city, x.g, gr.type, year, U.clamp(extra / Math.max(1, dLen), 0, 1));
            item('demolition', '沿线拆迁 ' + gr.lbl, dm.cost, x.s.id);
            res.demolitions.push.apply(res.demolitions, dm.cells);
          }
        } else if (Math.abs(step) > 1) {
          if (step < -50 && !allShared) {
            const grLine = draft.lines[gr.segs[0].s.line], rate = M.busRefundRate(grLine);
            if (rate > 0) {
              let baseCost = 0;
              for (const b of gr.base) baseCost += M.trackCostFor(getOffGeom(b), off.segments[b].type, builtYear(off.segments[b]), off.lines[off.segments[b].line] || grLine, city);
              const refAmt = (-step / Math.max(1, baseLen)) * baseCost * rate;
              if (refAmt > 0.5) addRefund('公交改线缩短回款 · ' + gr.lbl + '（' + Math.round(step) + ' m）', refAmt, gr.segs[0].s.id, gr.segs[0].g.pts[0][0], gr.segs[0].g.pts[0][1]);
            }
          }
          res.changes.mod.push('调整线形 ' + gr.lbl + '（' + (step >= 0 ? '+' : '') + Math.round(step) + ' m' + (Math.abs(extra - step) > 1 ? '，自上次付费累计 ' + (extra >= 0 ? '+' : '') + Math.round(extra) + ' m' : '') + '，累计不超过 ' + C.freeLengthM + ' m 免费）');
        } else if (gr.changed && !gr.retyped) {
          res.changes.mod.push('调整线形 ' + gr.lbl + '（长度基本不变，免费）');
        }
      }
      // 免费的线形调整若新增了跨越铁路的位置，跨越费用照常收取
      if (!charged && !allShared && (dRS > baseRS || dRV > baseRV)) {
        const pc = { railS: Math.max(0, dRS - baseRS), railV: Math.max(0, dRV - baseRV) }, n = M.railCrossN(pc, gr.type);
        if (n > 0) item('construction', '新增跨越铁路 ' + gr.lbl + '（' + n + ' 处）', M.railCrossCost(pc, gr.type) * ci, gr.segs[0].s.id);
      }
      for (const x of gr.segs) res.paidLen[x.s.id] = charged ? x.g.lenM : basePaid * x.g.lenM / Math.max(1, dLen);
    });
    for (const id in off.segments) {
      if (draft.segments[id] || usedBase.has(id)) continue;
      const s = off.segments[id], offLine = off.lines[s.line];
      res.changes.del.push('拆除轨道 ' + (offLine ? offLine.name : '') + ' ' + off.stations[s.a].name + '—' + off.stations[s.b].name);
      res.affectedLines.add(s.line);
      const rate = M.busRefundRate(offLine);
      if (rate > 0) {
        const og = getOffGeom(id);
        const origCost = M.trackCostFor(og, s.type, builtYear(s), offLine, city);
        const midX = (off.stations[s.a].x + off.stations[s.b].x) / 2, midY = (off.stations[s.a].y + off.stations[s.b].y) / 2;
        addRefund('公交改线/撤段回款 · ' + (offLine ? offLine.name : '') + ' ' + off.stations[s.a].name + '—' + off.stations[s.b].name, origCost * rate, id, midX, midY);
      }
    }
    // 与改动区段相接的既有区段：切线连续会改变其线形，同样检查半径
    for (const id in draft.segments) {
      if (touched.has(id)) continue;
      const s = draft.segments[id];
      const near = touchedSt.has(s.a) || touchedSt.has(s.b) || (segsBySt.get(s.a) || []).concat(segsBySt.get(s.b) || []).some(function (o) { return o.line === s.line && touched.has(o.id); });
      if (!near) continue;
      const g = M.segGeom(draft, s, city);
      // 公交不设转弯半径限制（v3.29），相邻改动引起的连带半径冲突同样跳过
      if (!(draft.lines[s.line] && M.isBus(draft.lines[s.line])) && isFinite(g.minRadiusM) && g.minRadiusM < M.minRadius(draft.lines[s.line])) {
        const p = g.minRxy || [draft.stations[s.a].x, draft.stations[s.a].y];
        const lbl = (draft.lines[s.line] ? draft.lines[s.line].name : '') + ' ' + draft.stations[s.a].name + '—' + draft.stations[s.b].name;
        // 起因（v2.4 玩家反馈）：同线在端点站新建或改动的区段，常见于新加的支线比原线路更顺直，本站的站台直线方向随之转向支线、
        // 既有区段被迫改线。「调整线形」先指向起因区段（以前直接选中受影响的既有区段，看起来像打开了主线），并可一键保持原站台方向
        const ends = [s.a, s.b].sort(function (x, y) { const X = draft.stations[x], Y = draft.stations[y]; return U.dist(X.x, X.y, p[0], p[1]) - U.dist(Y.x, Y.y, p[0], p[1]); });
        let jSt = null, cause = null;
        for (const sid of ends) { const o = (segsBySt.get(sid) || []).find(function (o) { return o.id !== id && o.line === s.line && touched.has(o.id); }); if (o) { jSt = sid; cause = o; break; } }
        const fixes = [];
        let how = '给新区段加转弯点，让它与既有线路走向一致。', msg = '受相邻改动影响';
        if (cause) {
          const J = draft.stations[jSt], os = off.segments[id], fork = (segsBySt.get(jSt) || []).filter(function (o) { return o.line === s.line; }).length >= 3;
          msg = '受相邻区段「' + draft.stations[cause.a].name + '—' + draft.stations[cause.b].name + '」影响';
          if (fork && os && (os.a === jSt || os.b === jSt) && off.stations[jSt] && !(J.pd && J.pd[s.line] != null)) {
            const t = M.stationTangent(off, os, jSt);
            fixes.push({ label: '保持原站台方向', op: 'platDir', station: jSt, line: s.line, value: Math.atan2(t[1], t[0]) });
            how = '新支线比原线路更顺直时，「' + J.name + '」的站台直线方向会转向支线，既有线路因此改线。点「保持原站台方向」锁定原来的方向（支线从站台末端再转出），或调整新区段的走向。';
          }
          fixes.push({ label: '调整新区段线形', op: 'editSeg', seg: cause.id });
        }
        const adjExistingInsert = !respeed.has(s.line) && !!off.segments[id] && (
          (cause && cause.base && cause.base.length && cause.base.some(b => !!off.segments[b]) && (!off.stations[cause.a] || !off.stations[cause.b])) ||
          (function () { const og = getOffGeom(id); return !!(og && isFinite(og.minRadiusM) && og.minRadiusM < M.minRadius(draft.lines[s.line])); })()
        );
        if (unchangedRail.has(id) || isRailEntityLine(draft.lines[s.line]) || adjExistingInsert) {
          warn(lbl + '：' + msg + '，' + (isRailEntityLine(draft.lines[s.line]) ? '既有铁路' : '既有线路加站/原线形') + '弯道半径约 ' + Math.round(g.minRadiusM) + ' m（' + M.minRadius(draft.lines[s.line]) + ' m 以下），列车在这里限速通过', p[0], p[1], id);
          continue;
        }
        fixes.push({ label: '自动调顺', op: 'autoFit', seg: id });
        fixes.push({ label: cause ? '调整本区段线形' : '调整线形', op: 'editSeg', seg: id });
        conflict({ type: 'radius', kind: 'seg', ref: id, x: p[0], y: p[1], msg: lbl + '：' + msg + '，转弯半径降至约 ' + Math.round(g.minRadiusM) + ' m（最小 ' + M.minRadius(draft.lines[s.line]) + ' m）', how: how, fixes: fixes });
      }
    }
    // 线路形态
    for (const lid in draft.lines) {
      const tp = M.lineTopo(draft, lid);
      const line = draft.lines[lid];
      if (tp.topo === 'invalid') {
        const adj = tp.adj;
        let pick = tp.stations[0];
        if (adj) adj.forEach(function (list, sid) { if (list.length >= 3) pick = sid; });
        const s0 = draft.stations[pick];
        const isLoopBranch = tp.reason.indexOf('环线') >= 0;
        const disc = tp.reason.indexOf('不连通') >= 0;
        conflict({
          type: 'topology', kind: 'line', ref: lid, x: s0 ? s0.x : 0, y: s0 ? s0.y : 0, msg: line.name + '：' + tp.reason,
          how: disc ? '这条线路的轨道分成了互不相连的几部分。把它们连接起来，或拆分为不同的线路。' : (isLoopBranch ? '环线上的列车绕圈运行，无法再分出支线。把支线部分拆为一条新线路（可在车站换乘）。' : '一条线路只能是普通线路、一个环线或带支线的树形。删除多余的区段，或把部分区段拆为新线路。'),
          fixes: disc ? [{ label: '拆分为不同线路', op: 'normalize' }] : (isLoopBranch ? [{ label: '把支线拆为新线路', op: 'splitBranch', line: lid }] : []),
        });
      }
      const ol = off.lines[lid];
      if (!ol) {
        // 由既有轨道组成的新线路：从原线路拆出（支线转为独立线路）
        let from = null;
        for (const id in draft.segments) { const s = draft.segments[id], o = off.segments[id]; if (s.line === lid && o && o.line !== lid && off.lines[o.line]) { from = off.lines[o.line]; break; } }
        if (from) res.changes.mod.push('从 ' + from.name + ' 拆出 ' + line.name + '（拆分线路，不另收建设费）');
        else res.changes.add.push('新线路 ' + line.name);
      }
      else {
        if (ol.name !== line.name || ol.color !== line.color) res.changes.mod.push('线路信息修改：' + line.name);
        // 轻轨类（公交/有轨电车）等级变更：升级收费，非 BRT 公交降级回款
        if (M.isLight(line)) {
          const ga = M.sysGrade(ol), gb = M.sysGrade(line);
          if (ga && gb && ga.id !== gb.id) {
            res.changes.mod.push(line.name + ' 等级调整：' + ga.name + ' → ' + gb.name);
            res.affectedLines.add(lid);
            let km = 0, refYSum = 0, refW = 0;
            for (const s of M.lineSegs(draft, lid)) {
              const gm = M.segGeom(draft, s, city), skm = gm.lenM / 1000;
              km += skm;
              refYSum += builtYear(s) * skm; refW += skm;
            }
            const ls = M.lightCostScale();
            if ((gb.track || 0) > (ga.track || 0)) {
              const cost = km * (gb.track - ga.track) * ls * ci;
              if (cost > 0.5) item('upgrade', '等级改造 ' + line.name + '（' + U.fmtNum(km, 1) + ' km，' + ga.name + ' → ' + gb.name + '）', cost, lid);
            } else if ((gb.track || 0) < (ga.track || 0) && M.isBus(ol) && (ga.refundRate || 0) > 0) {
              const refY = refW > 0 ? Math.round(refYSum / refW) : year;
              const amt = km * (ga.track - gb.track) * ls * costIndex(refY) * ga.refundRate;
              addRefund('公交降级回款 · ' + line.name + '（' + ga.name + ' → ' + gb.name + '，返还 ' + Math.round(ga.refundRate * 100) + '%）', amt, lid);
            }
          }
        }
        // 运行速度：提速按全线长度计改造费（线路、信号与车站通过条件），降速不退款
        if (respeed.has(lid)) {
          const ga = M.speedGrade(ol), gb = M.speedGrade(line);
          res.changes.mod.push(line.name + ' 运行速度 ' + ga.kmh + ' → ' + gb.kmh + ' km/h');
          res.affectedLines.add(lid);
          if (gb.track > ga.track) {
            let km = 0, cost = 0;
            for (const s of M.lineSegs(draft, lid)) { const gm = M.segGeom(draft, s, city); km += gm.lenM / 1000; cost += gm.lenM / 1000 * C.trackPerKm[s.type] * (gb.track - ga.track) * ci; }
            item('upgrade', '提速改造 ' + line.name + '（' + U.fmtNum(km, 1) + ' km，' + ga.kmh + ' → ' + gb.kmh + ' km/h）', cost, lid);
          } else if (M.isLight(line) && gb.kmh > ga.kmh) {
            // v3.55：公交 / 有轨电车提速也要改造（信号优先、道口、供电与限速标志），按全线长度 × 速度增量计价；
            // 地铁本来就按轨道等级加价（上面的 gb.track > ga.track 分支），轻轨类没有轨道等级，单列这一档。
            const lc = M.cfgOf(line), per = (lc.speedCostPerKmh || 0) * M.lightCostScale();
            let km = 0;
            for (const s of M.lineSegs(draft, lid)) km += M.segGeom(draft, s, city).lenM / 1000;
            const cost = km * (gb.kmh - ga.kmh) * per * ci;
            if (cost > 0) item('upgrade', '提速改造 ' + line.name + '（' + U.fmtNum(km, 1) + ' km，' + ga.kmh + ' → ' + gb.kmh + ' km/h）', cost, lid);
          }
        }
        // 支线的运营方向（v2.3）：起点端（主干）与主线方向由玩家指定，只改运营组织，不收费
        if (tp.topo === 'branch') {
          const t0 = M.lineTopo(off, lid);
          if (t0.topo === 'branch' && (t0.root !== tp.root || (t0.main || null) !== (tp.main || null))) {
            res.changes.mod.push('调整 ' + line.name + ' 的运营方向：起点端「' + draft.stations[tp.root].name + '」' + (tp.main ? '，主线往「' + draft.stations[tp.main].name + '」' : '') + '（不另收建设费）');
            res.affectedLines.add(lid);
          }
        }
      }
    }
    for (const lid in off.lines) {
      if (draft.lines[lid]) continue;
      // 轨道仍在、归入另一条线路：贯通运营（合并线路）
      let into = null;
      for (const id in off.segments) { const o = off.segments[id], s = draft.segments[id]; if (o.line === lid && s && s.line !== lid && draft.lines[s.line]) { into = draft.lines[s.line]; break; } }
      if (into) res.changes.mod.push(off.lines[lid].name + ' 并入 ' + into.name + '（贯通运营，不另收建设费）');
      else res.changes.del.push('线路 ' + off.lines[lid].name + ' 已无轨道，将移除');
    }
    // 孤立车站
    const deg = {};
    for (const id in draft.segments) { const s = draft.segments[id]; deg[s.a] = 1; deg[s.b] = 1; }
    for (const id in draft.stations) if (!deg[id]) warn('车站「' + draft.stations[id].name + '」尚未接入线路，不提供服务', draft.stations[id].x, draft.stations[id].y, id);
    // 车站的制式与层级规则（v3.26 / v-bus 公交版）：
    //   ① 轻轨类（电车/公交）与地铁不能共用同一座车站——站台高度、闸机与票务都不同，现实里也是出站再进站；
    //   ② 公交与电车不能同站换乘（公交是路边虚拟站牌，无站台层），只能 100–500 m 站外步行换乘；
    //   ③ 公交与公交**可以**共站（现实里多条线路共用一个站台），且都是地面站，无需分层；
    //   ④ 有轨电车之间可以同站换乘，同层（地面+地面等）也可以（v3.64 放宽）——有轨电车不是全封闭系统，
    //      两条有轨电车线共用一个地面站台、在路口十字交叉设换乘站，都是现实里的常态；共线也由此可用。
    //      站台层仍记在 st.lv[线路]（v2.1 的「天地换乘」机制），不同高度接入会自动加层，玩家也可手动分层。
    //      只有把 cfg.sameStationTransfer 关掉时才完全禁止电车之间共站。
    for (const sid in draft.stations) {
      const st = draft.stations[sid], ls = M.stationLines(draft, sid) || [];
      if (!ls.length) continue;
      const tramL = ls.filter(function (l) { return draft.lines[l] && M.isTram(draft.lines[l]); });
      const busL  = ls.filter(function (l) { return draft.lines[l] && M.isBus(draft.lines[l]); });
      const lightL = tramL.concat(busL);
      const metroL = ls.filter(function (l) { return draft.lines[l] && !M.isLight(draft.lines[l]); });
      // ① 轻轨类与地铁/国铁等重轨制式不能共站
      if (lightL.length && metroL.length) {
        const other = draft.lines[lightL[0]], heavy = draft.lines[metroL[0]], heavyName = M.sysName(heavy);
        conflict({ type: 'tramShare', kind: 'station', ref: sid, x: st.x, y: st.y,
          msg: '车站「' + st.name + '」同时被' + other.name + '（' + M.sysName(other) + '）与' + heavy.name + '（' + heavyName + '）使用',
          how: M.sysName(other) + '与' + heavyName + '只能站外步行换乘（100–500 m），也可使用建站工具里的「换乘通道」修建站内通道（1000 m 内）。请将本站拆分为独立车站。' + (function () {
            let best = null;
            for (const id2 in draft.stations) {
              if (id2 === sid) continue;
              const o = draft.stations[id2], ls2 = M.stationLines(draft, id2) || [];
              if (!ls2.some(function (l) { return metroL.indexOf(l) >= 0; })) continue;
              const d2 = U.dist(o.x, o.y, st.x, st.y) * CFG.CELL_M;
              if (d2 > 600) continue;
              if (!best || d2 < best.d) best = { d: d2, name: o.name };
            }
            return best ? ('附近可换乘的' + heavyName + '站在「' + best.name + '」，约 ' + Math.round(best.d) + ' m 外。') : '';
          })(),
          fixes: [{ label: '删除本条' + M.sysName(other) + '线路在本站的连接', op: 'removeStation', station: sid }] });
        continue;
      }
      // ② 公交与其他制式（有轨电车、地铁、国铁）只能站外换乘或修建换乘通道，仅公交↔公交允许同站换乘
      if (busL.length && tramL.length) {
        conflict({ type: 'busShare', kind: 'station', ref: sid, x: st.x, y: st.y,
          msg: '车站「' + st.name + '」同时被' + draft.lines[busL[0]].name + '（公交）与' + draft.lines[tramL[0]].name + '（有轨电车）使用',
          how: '公交除与公交线路可同站换乘外，与有轨电车、地铁、国铁均只能站外步行换乘（100–500 m），也可使用「换乘通道」工具修建跨制式换乘通道（1000 m 内）。请把公交站与电车站分开设置。',
          fixes: [{ label: '把' + draft.lines[busL[0]].name + '移出本站', op: 'removeStation', station: sid }] });
        continue;
      }
      // ④ 有轨电车之间（v3.64 放宽）：同层、不同层都可以同站换乘，共线也由此可用。
      //    有轨电车不是全封闭系统——两条线共用一个地面站台、在路口十字交叉处设换乘站都是现实常态。
      //    只有把 cfg.sameStationTransfer 关掉时才完全禁止电车之间共站（站外步行换乘）。
      const xferOK = tramL.some(function (l) { const cfg = draft.lines[l] && M.cfgOf(draft.lines[l]); return cfg && cfg.sameStationTransfer; });
      if (tramL.length >= 2 && !xferOK) {
        conflict({ type: 'tramShare', kind: 'station', ref: sid, x: st.x, y: st.y,
          msg: '车站「' + st.name + '」被' + draft.lines[tramL[0]].name + '与' + draft.lines[tramL[1]].name + '两条有轨电车线路共用',
          how: '这些制式之间不设同站换乘站：把其中一条改到相邻的车站，两站相距 100–500 m 时乘客会站外步行换乘，同样计入换乘。',
          fixes: [{ label: '把' + draft.lines[tramL[1]].name + '移出本站', op: 'removeStation', station: sid }] });
      }
      // v3.64：同层换乘放行，删去原「两条线都在同一平面」的 tramLevel 冲突。
      // 站台层仍按线路分记，玩家想做天地换乘时可手动把其中一条改到另一层；仿真侧 xferKind 对同层返回同台/节点换乘。
      // 轻轨类车站按制式允许的档位（v3.39：有轨电车 S/M/L、公交 S/M/L/BRT 站台，见 config.stationSizes）
      if (lightL.length && !metroL.length && !M.sizeOkFor(draft.lines[lightL[0]], st.size)) {
        const lL = draft.lines[lightL[0]], lSizes = (M.cfgOf(lL).stationSizes || ['S', 'M']);
        const lNames = lSizes.map(function (z) { return M.sizeText(lL, z); });
        conflict({ type: 'tramSize', kind: 'station', ref: sid, x: st.x, y: st.y,
          msg: '车站「' + st.name + '」是' + (CFG.metro.sizeName[st.size] || st.size) + '车站，' + M.sysName(lL) + '只能建' + lNames.join(' / '),
          how: '轻轨/公交的站台比地铁短（有轨电车 35–60 m，公交站台只有候车区与停车位），停不下地铁的大型站厅。把这座车站改为该制式支持的档位，或者让这条线不进这个站。',
          fixes: lSizes.map(function (z) { return { label: '改为' + M.sizeText(lL, z), op: 'stationSize', station: sid, value: z }; }) });
      }
      // 公交只有地面车站（v-bus）：老存档或改建可能留下地下/高架站台，这里兜底改成地面
      if (busL.length) {
        for (const lid of busL) {
          if (M.platType(st, lid) === 'surface') continue;
          conflict({ type: 'busLevel', kind: 'station', ref: sid, x: st.x, y: st.y,
            msg: '车站「' + st.name + '」的' + draft.lines[lid].name + '（公交）站台在' + (CFG.metro.typeName[M.platType(st, lid)] || '') + '层',
            how: '公交是路边站牌，只有地面站。把这座公交站台改为地面即可。',
            fixes: [{ label: '改为地面站台', op: 'platType', station: sid, line: lid, value: 'surface' }] });
        }
      }
    }
    // 站内越行线（v3.95）：新建按同站造价的 55% 计，拆除不退款
    for (const sid in draft.stations) {
      const s2 = draft.stations[sid], o2 = off.stations[sid];
      if (!s2 || M.isVirt(s2)) continue;
      const lay = function (st) { return (st && st.passing) ? st.passing : {}; };
      const nowP = lay(s2), wasP = lay(o2);
      for (const lid in nowP) {
        if (wasP[lid]) continue;
        const L2 = draft.lines[lid]; if (!L2) continue;
        item('construction', '越行线 · ' + s2.name + ' · ' + L2.name, M.passingCost(draft, sid, year, s2.type), sid + '|' + lid);
        res.changes.mod.push('越行线 ' + s2.name + ' · ' + L2.name);
      }
      for (const lid in wasP) if (!nowP[lid] && draft.lines[lid]) res.changes.mod.push('撤销越行线 ' + s2.name);
    }
    // 付费区换乘通道（v3.94，v5.66 跨公司 1.25× 归私铁/国铁）：新建计造价（不产生拆迁），拆除不退款
    {
      const ol = off.links || {}, nl = draft.links || {}, ci2 = costIndex(year);
      const nmOf = function (nid) { const s2 = draft.stations[nid]; return s2 ? s2.name : nid; };
      res.linkPrivPayouts = [];
      for (const id in nl) {
        if (ol[id]) continue;
        const l = nl[id]; if (!l || !draft.stations[l.a] || !draft.stations[l.b]) continue;
        const sp = M.transferSpec(draft, l, game || CM.game);
        item('construction', '换乘通道 · ' + nmOf(l.a) + '–' + nmOf(l.b) + ' · ' + Math.round(sp.metres) + ' m' + (sp.wide ? '（加宽）' : '') + (sp.levels ? ' · 天地换乘' : '') + (sp.privFee > 0 ? ' · 跨私铁 1.25×' : ''), sp.cost * ci2, id);
        if (sp.privFee > 0 && sp.privCos && sp.privCos.length) {
          res.linkPrivPayouts.push({ id: id, cos: sp.privCos.slice(), amount: sp.privFee * ci2, label: nmOf(l.a) + '–' + nmOf(l.b) });
        }
        res.changes.add.push('换乘通道 ' + nmOf(l.a) + '–' + nmOf(l.b));
      }
      for (const id in ol) if (!nl[id]) res.changes.del.push('换乘通道');
    }
    res.changed = res.changes.add.length + res.changes.mod.length + res.changes.del.length > 0;
    res.conflicts.forEach(function (c, i) { c.n = i + 1; });
    return res;
  };

  // 两条折线的交点（排除两端 ex 范围内的接触）
  function polyCross(p, q, ex) {
    const bb = function (a) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const t of a) { if (t[0] < x0) x0 = t[0]; if (t[0] > x1) x1 = t[0]; if (t[1] < y0) y0 = t[1]; if (t[1] > y1) y1 = t[1]; } return [x0, y0, x1, y1]; };
    const A = bb(p), B = bb(q);
    if (A[2] < B[0] || B[2] < A[0] || A[3] < B[1] || B[3] < A[1]) return null;
    const ends = [p[0], p[p.length - 1], q[0], q[q.length - 1]];
    for (let i = 0; i + 1 < p.length; i++) {
      for (let j = 0; j + 1 < q.length; j++) {
        const a = p[i], b = p[i + 1], c = q[j], d = q[j + 1];
        if (!U.segIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) continue;
        const d1x = b[0] - a[0], d1y = b[1] - a[1], d2x = d[0] - c[0], d2y = d[1] - c[1];
        const den = d1x * d2y - d1y * d2x;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((c[0] - a[0]) * d2y - (c[1] - a[1]) * d2x) / den;
        const x = a[0] + d1x * t, y = a[1] + d1y * t;
        if (ends.some(function (e) { return U.dist(e[0], e[1], x, y) < ex; })) continue;
        return [x, y];
      }
    }
    return null;
  }

  // 环线带支线：保留环，把其余区段拆为新线路
  M.splitBranch = function (net, lid) {
    const segs = M.lineSegs(net, lid);
    const deg = new Map();
    for (const s of segs) { deg.set(s.a, (deg.get(s.a) || 0) + 1); deg.set(s.b, (deg.get(s.b) || 0) + 1); }
    const alive = new Set(segs.map(function (s) { return s.id; }));
    let changed = true;
    while (changed) {
      changed = false;
      for (const s of segs) {
        if (!alive.has(s.id)) continue;
        if (deg.get(s.a) === 1 || deg.get(s.b) === 1) { alive.delete(s.id); deg.set(s.a, deg.get(s.a) - 1); deg.set(s.b, deg.get(s.b) - 1); changed = true; }
      }
    }
    const rest = segs.filter(function (s) { return !alive.has(s.id); });
    if (!rest.length) return { error: '没有可拆出的支线' };
    const nl = M.newLine(net, net.lines[lid].name + '支线', net.lines[lid].sys); keepSpeed(net, lid, nl);
    for (const s of rest) s.line = nl;
    M.moveLevels(net, lid, nl, rest);
    const notes = M.normalizeLines(net);
    return { line: nl, notes: notes };
  };
  // ---------------- 贯通运营与支线（v2.1 玩家反馈） ----------------
  // 两条线路的共同车站
  M.sharedStations = function (net, a, b) {
    const sa = new Set(); for (const s of M.lineSegs(net, a)) { sa.add(s.a); sa.add(s.b); }
    const out = new Set(); for (const s of M.lineSegs(net, b)) { if (sa.has(s.a)) out.add(s.a); if (sa.has(s.b)) out.add(s.b); }
    return M.sortIds(Array.from(out));
  };
  // 贯通运营：把 other 的全部区段并入 keep，保留 keep 的名称与颜色，不改动轨道几何、不另收建设费。
  // 两线在同两站之间各有一段轨道时，合并后的线路只能保留一段（keep 的），另一段按拆除处理
  M.mergeLines = function (net, keep, other) {
    const A = net.lines[keep], B = net.lines[other];
    if (!A || !B || keep === other) return { error: '请选择两条不同的线路' };
    const shared = M.sharedStations(net, keep, other);
    if (!shared.length) return { error: A.name + ' 与 ' + B.name + ' 没有共同车站：先把其中一条线延长到另一条线的车站（通常是终点站），再贯通' };
    const notes = [];
    for (const s of M.lineSegs(net, other)) {
      if (M.findSeg(net, keep, s.a, s.b)) { notes.push(net.stations[s.a].name + '—' + net.stations[s.b].name + ' 两线各有一段轨道，合并后保留 ' + A.name + ' 的轨道，' + B.name + ' 的这段轨道拆除'); delete net.segments[s.id]; }
      else s.line = keep;
    }
    if (M.moveLevels) M.moveLevels(net, other, keep);
    if (B.branchNames) A.branchNames = Object.assign({}, B.branchNames, A.branchNames || {});
    if (B.coId != null && A.coId != null && B.coId !== A.coId) { if (!A.coHist) A.coHist = [[0, A.coId]]; A.coHist.push([0, B.coId]); A.coId = B.coId; }
    delete net.lines[other];
    const tp = M.lineTopo(net, keep);
    if (tp.topo === 'invalid') return { error: '合并后' + A.name + '「' + tp.reason + '」，不能这样贯通' };
    return { topo: tp.topo, shared: shared, notes: notes, name: A.name, other: B.name };
  };
  // 在车站拆开线路（v2.1 第二轮）：去掉该站后线路分成几段，含起点的一段保留原线路，其余各段成为新线路，都在该站换乘。
  // 只改变运营组织，不改动轨道；拆开后可再贯通合并回去
  M.splitLineAt = function (net, lid, sid) {
    const tp = M.lineTopo(net, lid), L = net.lines[lid];
    if (!L || tp.topo === 'empty') return { error: '线路不存在' };
    if (tp.topo === 'loop') return { error: '环线不能在车站拆开' };
    if (tp.topo === 'invalid') return { error: L.name + '形态无效，不能拆开' };
    const adj = tp.adj.get(sid);
    if (!adj || adj.length < 2) return { error: '请选择本线的中间车站，端点站不用拆开' };
    const groups = adj.map(function (e0) {
      const segs = [e0.seg], seen = new Set([sid, e0.other]), q = [e0.other];
      while (q.length) { const s = q.pop(); for (const e of tp.adj.get(s)) if (!seen.has(e.other)) { seen.add(e.other); segs.push(e.seg); q.push(e.other); } else if (segs.indexOf(e.seg) < 0 && e.other !== sid) segs.push(e.seg); }
      return { segs: segs, stations: seen };
    });
    let keep = groups.findIndex(function (gr) { return L.root && L.root !== sid && gr.stations.has(L.root); });
    if (keep < 0) keep = groups.reduce(function (a, gr, i) { return gr.segs.length > groups[a].segs.length ? i : a; }, 0);
    const made = [];
    groups.forEach(function (gr, i) {
      if (i === keep) return;
      const nl = M.newLine(net, null, net.lines[lid].sys); keepSpeed(net, lid, nl);
      for (const s of gr.segs) s.line = nl;
      net.lines[nl].root = sid;
      M.moveLevels(net, lid, nl, gr.segs);
      made.push(nl);
    });
    if (L.root === sid) L.root = null;
    if (L.branchNames) for (const k of Object.keys(L.branchNames)) if (!groups[keep].stations.has(k)) delete L.branchNames[k];
    M.normalizeLevels(net);
    return { lines: made, station: sid };
  };
  // 支线转为独立线路（支线转正线）：从所选端点站沿线走到分岔站，这一段改属新线路，新线路在分岔站与原线换乘
  M.detachBranch = function (net, lid, leaf, name) {
    const tp = M.lineTopo(net, lid), L = net.lines[lid];
    if (!L || tp.topo !== 'branch') return { error: '只有带支线的线路可以拆出支线' };
    if (tp.leaves.indexOf(leaf) < 0) return { error: '请选择支线的端点站' };
    const moved = []; let cur = leaf, prev = null;
    while (tp.adj.get(cur).length < 3) {
      const e = tp.adj.get(cur).find(function (x) { return x.seg !== prev; });
      if (!e) return { error: '没有找到分岔站' };
      moved.push(e.seg); prev = e.seg; cur = e.other;
    }
    const nl = M.newLine(net, name || (L.name + '支线'), L.sys); keepSpeed(net, lid, nl);
    for (const s of moved) s.line = nl;
    net.lines[nl].root = cur;
    if (L.root && L.root !== cur && moved.some(function (s) { return s.a === L.root || s.b === L.root; })) L.root = null;
    if (L.branchNames && L.branchNames[leaf]) { if (!name) net.lines[nl].name = L.name + L.branchNames[leaf]; delete L.branchNames[leaf]; }
    if (M.moveLevels) M.moveLevels(net, lid, nl, moved);
    return { line: nl, junction: cur, n: moved.length };
  };
  // 已建车站锁定站台方向（v2.6.1）：在既有车站接新区段时，本线站台保持原来的方向，新线从站台末端再转出，既有线路不会被带歪
  M.lockPlatform = function (net, off, sid, lid) {
    const s = net.stations[sid]; if (!s || !off.stations[sid] || (s.pd && s.pd[lid] != null)) return;
    let os = null; for (const id in off.segments) { const o = off.segments[id]; if (o.line === lid && (o.a === sid || o.b === sid)) { os = o; break; } }
    if (!os) return;
    const t = M.stationTangent(off, os, sid);
    M.setPlatformDir(net, sid, lid, Math.atan2(t[1], t[0]));
  };
  // 一键调顺（v2.6.1）：依次尝试 ①改用圆弧线形 ②去掉转弯点 ③加一个转弯点 ④转动还没建成的车站的站台方向；都放不下时恢复原样并说明原因
  M.autoFit = function (net, segId, city, off) {
    const s = net.segments[segId]; if (!s || !city) return { error: '区段已不存在' };
    const L0 = net.lines[s.line], minR = M.minRadius(L0), need = minR * 1.02, co = M.coTrackSegs(net, s), oldCurve = s.curve, oldPts = s.pts;
    const rad = function (x) { const r = M.segGeom(net, x, city).minRadiusM; return isFinite(r) ? r : 1e9; };
    const done = function (text) { M.syncCoTrack(net, s, co); return { notes: [text] }; };
    s.curve = 'arc';
    if (rad(s) >= need) return done('已改用圆弧线形，最小半径约 ' + Math.round(rad(s)) + ' m');
    const A = net.stations[s.a], B = net.stations[s.b], Lc = U.dist(A.x, A.y, B.x, B.y) || 1, nx = -(B.y - A.y) / Lc, ny = (B.x - A.x) / Lc;
    if ((oldPts || []).length) { s.pts = []; if (rad(s) >= need) return done('已去掉转弯点并改用圆弧线形，最小半径约 ' + Math.round(rad(s)) + ' m'); }
    let best = null;
    for (const f of [0.04, 0.08, 0.12, 0.18, 0.25, 0.33, 0.42]) { for (const sg of [1, -1]) for (const t of [0.5, 0.35, 0.65, 0.22, 0.78]) {
      const p = [A.x + (B.x - A.x) * t + nx * Lc * f * sg, A.y + (B.y - A.y) * t + ny * Lc * f * sg];
      if (city.cellAt(p[0], p[1]) < 0) continue;
      s.pts = [p]; const r = rad(s);
      if (r >= need && (!best || r > best.r)) best = { p: p, r: r };
    } if (best) break; }
    if (best) { s.pts = [best.p]; return done('已加一个转弯点并改用圆弧线形，最小半径约 ' + Math.round(best.r) + ' m'); }
    // 转动还没建成的车站的站台方向（已建车站不动）；相邻区段也要满足半径
    s.pts = [];
    for (const sid of [s.a, s.b]) {
      const st = net.stations[sid]; if ((off && off.stations[sid]) || (st.pd && st.pd[s.line] != null)) continue;
      const t = M.stationTangent(net, s, sid), a0 = Math.atan2(t[1], t[0]), near = []; for (const id in net.segments) { const o = net.segments[id]; if (o !== s && o.line === s.line && (o.a === sid || o.b === sid)) near.push(o); }
      for (const da of [10, -10, 20, -20, 30, -30, 45, -45]) {
        M.setPlatformDir(net, sid, s.line, a0 + da * Math.PI / 180);
        if (rad(s) >= need && near.every(function (o) { return rad(o) >= M.minRadius(L0); })) return done('已调整「' + st.name + '」的站台方向并改用圆弧线形，最小半径约 ' + Math.round(rad(s)) + ' m');
      }
      M.setPlatformDir(net, sid, s.line, null);
    }
    if (oldCurve) s.curve = oldCurve; else delete s.curve;
    s.pts = oldPts;
    const G = CFG.metro.speedGrades, lower = G.filter(function (x) { return x.minR < minR; }).pop();
    return { error: '这段轨道太短或转角太大，放不下半径 ' + minR + ' m 的弯道：拉开站距、把车站移出弯道' + (lower ? '，或把本线运行速度降到 ' + lower.kmh + ' km/h（最小半径 ' + lower.minR + ' m）' : '') + '。' };
  };
  // 执行一键修复（在草案中）
  M.applyFix = function (net, fix) {
    switch (fix.op) {
      case 'segType': { const s = net.segments[fix.seg]; if (s) { const co = M.coTrackSegs(net, s); s.type = fix.value; delete s.transition; delete s.tunnel; M.syncCoTrack(net, s, co); } return {}; }
      case 'autoTunnel': { const s = net.segments[fix.seg]; if (s && Array.isArray(fix.value) && fix.value.length === 2) { delete s.transition; s.tunnel = [Math.round(fix.value[0]), Math.round(fix.value[1])]; } return {}; }
      case 'stationType': if (net.stations[fix.station]) { net.stations[fix.station].type = fix.value; delete net.stations[fix.station].elev; } return {};
      case 'stationSize': if (net.stations[fix.station]) net.stations[fix.station].size = fix.value; return {};
      case 'platType': M.setPlatform(net, fix.station, fix.line, fix.value); return {};
      case 'resetElevation': if (net.stations[fix.station]) delete net.stations[fix.station].elev; return {};
      case 'removeStation': return { notes: M.removeStation(net, fix.station) };
      case 'removeSeg': return { notes: M.removeSegment(net, fix.seg) };
      case 'removeBend': { const s = net.segments[fix.seg]; if (s && s.pts && s.pts[fix.k]) { const co = M.coTrackSegs(net, s); s.pts.splice(fix.k, 1); M.syncCoTrack(net, s, co); } return {}; }
      // 按冲突建议（M.conflictGuide）移动转弯点或车站
      case 'moveBend': { const s = net.segments[fix.seg]; if (s && s.pts && s.pts[fix.k]) { const co = M.coTrackSegs(net, s); s.pts[fix.k] = [fix.to[0], fix.to[1]]; M.syncCoTrack(net, s, co); } return {}; }
      case 'moveStation': { const s = net.stations[fix.station]; if (s) { s.x = fix.to[0]; s.y = fix.to[1]; } return {}; }
      case 'platDir': M.setPlatformDir(net, fix.station, fix.line, fix.value); return {};
      case 'autoFit': return M.autoFit(net, fix.seg, CM.game && CM.game.city, CM.game && CM.game.net);
      case 'splitBranch': return M.splitBranch(net, fix.line);
      case 'normalize': return { notes: M.normalizeLines(net) };
      default: return { error: '无法自动处理' };
    }
  };

  // ---------------- 冲突的定位与调整建议（v2.3） ----------------
  // 不只说「低于 250 米」：找出出问题的那一小段轨道（stretch，世界坐标折线，可多段），弯道另给当前与所需的转弯圆（circle），
  // 并实际试算控制点或车站该往哪边、移多远才能满足规则（arrow + 一键 fix）。结果按草案版本由调用方缓存
  const KK = Math.max(1, Math.round(0.24 / STEP));
  function circum(p0, p1, p2) {
    const ax = p0[0], ay = p0[1], bx = p1[0], by = p1[1], cx = p2[0], cy = p2[1], d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { c: [ux, uy], r: Math.hypot(ax - ux, ay - uy) };
  }
  // 连续满足 test(中点, 序号) 的采样段 → 折线列表
  function runs(pts, test) {
    const out = []; let cur = null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
      if (test(m, i)) { if (!cur) { cur = [pts[i]]; out.push(cur); } cur.push(pts[i + 1]); } else cur = null;
    }
    return out;
  }
  // 弯道过急的轨道段（半径小于最小值的连续采样）与最急处的转弯圆；拖动控制点时实时显示也用它
  M.tightStretch = function (g, minRm) {
    const R0 = (minRm || CFG.metro.minRadiusM) / CFG.CELL_M, pts = g.pts, tight = new Uint8Array(pts.length);
    for (let i = KK; i + KK < pts.length; i++) { const c = circum(pts[i - KK], pts[i], pts[i + KK]); if (c && c.r < R0) for (let j = i - KK; j <= i + KK; j++) tight[j] = 1; }
    const i0 = g.minRi, c = i0 >= KK && i0 + KK < pts.length ? circum(pts[i0 - KK], pts[i0], pts[i0 + KK]) : null;
    return { stretch: runs(pts, function (m, i) { return tight[i] && tight[i + 1]; }), circle: c ? { c: c.c, r: c.r, need: R0, at: pts[i0] } : null };
  };
  function radiusGuide(net, s, g, city, quick) {
    const minR = M.minRadius(net.lines[s.line]), t0 = M.tightStretch(g, minR), out = { stretch: t0.stretch, circle: t0.circle, arrow: null, text: '' };
    if (quick) return out;
    const pts = g.pts, tp = g.minRxy || pts[g.minRi] || pts[0], up = s.pts || [];
    const ctrl = M.userControl(net, s);
    let k = -1, kd = 1.2;
    for (let q = 0; q < up.length; q++) { const d = U.dist(up[q][0], up[q][1], tp[0], tp[1]); if (d < kd) { kd = d; k = q; } }
    const A = net.stations[s.a], B = net.stations[s.b];
    if (k < 0) {
      const nearSt = U.dist(tp[0], tp[1], A.x, A.y) < U.dist(tp[0], tp[1], B.x, B.y) ? A : B;
      out.text = '弯道紧挨「' + nearSt.name + '」的站台端：车站两侧约 ' + CFG.metro.platformHalfM + ' m 必须是直线，可以在区间中部 Ctrl+点击加一个转弯点，让线路先直行出站再转弯，或拉开两站距离。';
      return out;
    }
    // 试算：把第 k 个转弯点分别朝弯道内侧（相邻控制点连线的中点）与外侧移动，找最小的满足距离
    const prev = ctrl[k], next = ctrl[k + 2], P = up[k], mid = [(prev[0] + next[0]) / 2, (prev[1] + next[1]) / 2];
    let dx = mid[0] - P[0], dy = mid[1] - P[1], L = Math.hypot(dx, dy);
    if (L < 1e-6) { dx = -(next[1] - prev[1]); dy = next[0] - prev[0]; L = Math.hypot(dx, dy) || 1; }
    dx /= L; dy /= L;
    const tmp = Object.assign({}, s, { pts: up.map(function (p) { return [p[0], p[1]]; }) });
    const proxy = { stations: net.stations, segments: Object.assign({}, net.segments), lines: net.lines }; proxy.segments[s.id] = tmp;
    const trial = function (sgn, dm) {
      const d = dm / CFG.CELL_M; tmp.pts[k] = [P[0] + dx * d * sgn, P[1] + dy * d * sgn];
      const gg = M.geomFromControl(M.segControl(proxy, tmp), s.type, city);
      return { ok: !(gg.minRadiusM < minR) && !gg.outside, r: gg.minRadiusM };
    };
    let best = null;
    M.withSegIndex([proxy], function () {
      for (const sgn of [1, -1]) {
        let lo = 0, hi = null, rr = null;
        for (let dm = 25; dm <= 1000; dm += 25) { const t = trial(sgn, dm); if (t.ok) { hi = dm; rr = t.r; break; } lo = dm; }
        if (hi == null) continue;
        for (let it = 0; it < 5; it++) { const m = (lo + hi) / 2, t = trial(sgn, m); if (t.ok) { hi = m; rr = t.r; } else lo = m; }
        const dm = Math.ceil(hi / 10) * 10 + 10;   // 留一点余量
        if (!best || dm < best.dm) best = { sgn: sgn, dm: dm, r: Math.max(rr, trial(sgn, dm).r) };
      }
    });
    const nth = '第 ' + (k + 1) + ' 个转弯点';
    if (!best) { out.text = nth + '处转角太大，单靠移动它无法放缓到 ' + minR + ' m：在弯道两侧各加一个转弯点，把一个急弯分成两个缓弯。'; return out; }
    const to = [P[0] + dx * best.dm / CFG.CELL_M * best.sgn, P[1] + dy * best.dm / CFG.CELL_M * best.sgn];
    out.arrow = { from: [P[0], P[1]], to: to, m: best.dm };
    out.text = '把' + nth + '向弯道' + (best.sgn > 0 ? '内侧' : '外侧') + '移动约 ' + best.dm + ' m（箭头方向），最小半径可达约 ' + Math.round(best.r) + ' m。';
    out.fix = { label: '按建议移动转弯点', op: 'moveBend', seg: s.id, k: k, to: to };
    return out;
  }
  // 车站选址：在附近由近到远找一处可以建站的位置
  function siteGuide(net, st, city) {
    for (let r = 0.16; r <= 2.4; r += 0.16) for (let q = 0; q < 16; q++) {
      const a = q / 16 * Math.PI * 2, x = st.x + Math.cos(a) * r, y = st.y + Math.sin(a) * r;
      if (!M.checkSite(city, x, y, st.type).ok) continue;
      let clash = false; for (const id in net.stations) { const o = net.stations[id]; if (o !== st && U.dist(o.x, o.y, x, y) * CFG.CELL_M < CFG.metro.minSpacingM) { clash = true; break; } }
      if (clash) continue;
      const m = Math.round(r * CFG.CELL_M / 10) * 10;
      return { arrow: { from: [st.x, st.y], to: [x, y], m: m }, text: '最近约 ' + m + ' m 外（箭头方向）可以建站。', fix: { label: '移到可建位置', op: 'moveStation', station: st.id, to: [x, y] } };
    }
    return { text: '附近 600 m 内没有可建站的位置，请换一处选址。' };
  }
  // quick：拖动中只给出问题段与转弯圆，不做试算
  M.conflictGuide = function (net, c, city, quick) {
    if (c.kind === 'seg') {
      const s = net.segments[c.ref]; if (!s || !net.stations[s.a] || !net.stations[s.b]) return null;
      const g = M.segGeom(net, s, city), pts = g.pts;
      if (c.type === 'radius') return radiusGuide(net, s, g, city, quick);
      const cell = function (m) { return city.cellAt(m[0], m[1]); };
      const T = {
        outside: function (m) { return cell(m) < 0; },
        hill: function (m) { const k = cell(m); return k >= 0 && city.regions[city.region[k]].scenic && !city.cellLocked(k); },
        protected: function (m) { const k = cell(m); return k >= 0 && !!M.protectedLm(city, k); },
        locked: function (m) { const k = cell(m); return k >= 0 && city.cellLocked(k); },
        airport: function (m) { const k = cell(m); return k >= 0 && city.lu[k] === LU.AIRPORT; },
        rail: function (m) { return (g.railSurf || []).some(function (p) { return U.dist(p[0], p[1], m[0], m[1]) < 0.18; }); },
        level: function (m) { return U.dist(c.x, c.y, m[0], m[1]) < 0.3; },
        ramp: function () { return true; },
      }[c.type];
      const out = { stretch: T ? runs(pts, T) : [pts] };
      if (out.stretch.length) { let n = 0; for (const r of out.stretch) for (let i = 1; i < r.length; i++) n += U.dist(r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]); if (c.type !== 'ramp' && c.type !== 'level') out.text = '问题段长约 ' + Math.max(10, Math.round(n * CFG.CELL_M / 10) * 10) + ' m（地图上红色加粗部分）。'; }
      return out;
    }
    const st = net.stations[c.ref]; if (!st) return null;
    if (c.type === 'site') return quick ? null : siteGuide(net, st, city);
    if (c.type === 'spacing') {
      const o = net.stations[c.ref2]; if (!o) return null;
      const dm = U.dist(st.x, st.y, o.x, o.y) * CFG.CELL_M, need = Math.ceil((CFG.metro.minSpacingM - dm) / 10) * 10 + 10;
      let dx = st.x - o.x, dy = st.y - o.y; const L = Math.hypot(dx, dy);
      if (L > 1e-8) { dx /= L; dy /= L; } else { dx = 1; dy = 0; }
      const to = [st.x + dx * need / CFG.CELL_M, st.y + dy * need / CFG.CELL_M];
      return { arrow: { from: [st.x, st.y], to: to, m: need }, text: '把「' + st.name + '」沿箭头再移开约 ' + need + ' m；也可以把线路直接连到「' + o.name + '」，形成同站换乘。', fix: { label: '移开 ' + need + ' m', op: 'moveStation', station: st.id, to: to } };
    }
    if (c.type === 'turn') {
      // 车站处两侧线路方向：画出夹角，提示把车站沿线路方向挪到转弯之外
      const segs = []; for (const id in net.segments) { const sg = net.segments[id]; if ((sg.a === st.id || sg.b === st.id)) segs.push(sg); }
      const dirs = segs.map(function (sg) { const p = M.adjCtrl(net, sg, st.id); return [p[0], p[1]]; });
      return { rays: dirs.map(function (p) { return [[st.x, st.y], p]; }), text: '站台必须是直线：两侧线路在站内的夹角太小。把车站沿其中一侧的线路方向挪到转弯之外，或在车站两侧各加一个转弯点，让线路先直行进出车站。' };
    }
    return null;
  };

  CM.Metro = M;
})(window.CM);
