// 宁马双城 2027 既有线网：把 OSM 数据变成游戏线网（南京地铁+S2宁马+宁滁城际）。
//
// 数据来源：OpenStreetMap（© OpenStreetMap 贡献者，ODbL）
//   line-rels.json   每条营业线对应的 route 关系（站序的权威来源）
//   relgeometry.json 这些关系的停车点坐标与成员 way 折线
//   ways-geom.json   bbox 内带线名的铁路 way（线形的来源）
//   stations2.json   bbox 内 railway=station|halt|tram_stop 的车站点（站名与站心）
//
// 做法：站序取 route 关系的停车点顺序（没有关系的线路用同一线名 way 上的车站点投影排序）；
//      相邻两站之间的线形，在该线路自己的 way 组成的轨道图上寻路得到——所以线形是真实轨道，不会串到并行的别家线路上。
// 输出 js/data_nj_lines.js：CM.NJ_LINES / CM.NJ_COMPANIES / CM.NJ_CO_TIER
import { readFile as readF, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANIES, CO_TIER, LINES } from './nj-lines-2027.mjs';
// 南京线主要靠 route 关系的成员 way 寻路；ways 只作补充候选，缺省用关系名本身。
for (const L of LINES) if (!L.ways) L.ways = L.relNames ? L.relNames.slice() : [L.relBase || L.name];
// 南京站名本就是中文，无需翻译

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = process.env.CM_OSDATA || path.resolve(ROOT, '..', 'osm-cache-njlines', 'osdata');
const OUT = process.env.CM_OUT || path.join(ROOT, 'city-and-metro-bus', 'js', 'data_nj_lines.js');

const B = { s: 31.201, w: 117.835, n: 32.62, e: 119.265 };
const W = 540, H = 630;
const KX = W / (B.e - B.w), KY = H / (B.n - B.s);
const P = (lat, lon) => [(lon - B.w) * KX, (B.n - lat) * KY];     // 1 格 ≈ 0.25 km
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const KM = 4;                                                      // 4 格 = 1 km
const round2 = (v) => +v.toFixed(2);

const load = async (n) => JSON.parse(await readF(path.join(CACHE, n), 'utf8'));

// ---------------- 车站点 ----------------
const stationPts = [];
for (const e of (await load('stations2.json')).elements) {
  if (e.type !== 'node' || !e.tags) continue;
  if (!/^(station|halt|tram_stop)$/.test(String(e.tags.railway))) continue;
  const nm = String(e.tags.name || '').replace(/駅$/, '').trim();
  if (!nm || /バス|ロープウェイ|ケーブル|乗降場|リフト|観光|駐車/i.test(nm)) continue;
  const p = P(e.lat, e.lon);
  if (p[0] < 0 || p[1] < 0 || p[0] >= W || p[1] >= H) continue;
  stationPts.push({ name: nm, x: p[0], y: p[1] });
}
const SC = 0.5;
const sIdx = new Map();
stationPts.forEach((s, i) => {
  const k = Math.floor(s.x / SC) + ',' + Math.floor(s.y / SC);
  let a = sIdx.get(k); if (!a) sIdx.set(k, a = []); a.push(i);
});
function nameAt(p, tol) {
  const cx = Math.floor(p[0] / SC), cy = Math.floor(p[1] / SC);
  let best = null, bd = tol;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (const i of sIdx.get((cx + dx) + ',' + (cy + dy)) || []) {
      const d = D([stationPts[i].x, stationPts[i].y], p);
      if (d < bd) { bd = d; best = stationPts[i]; }
    }
  }
  return best;
}

// ---------------- 折线/图工具 ----------------
const CELL = 0.5;
function segIndex(pts) {
  const m = new Map();
  const put = (cx, cy, i) => {
    const k = cx + ',' + cy;
    let a = m.get(k); if (!a) m.set(k, a = []); a.push(i);
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const x0 = Math.floor(Math.min(a[0], b[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0]) / CELL);
    const y0 = Math.floor(Math.min(a[1], b[1]) / CELL), y1 = Math.floor(Math.max(a[1], b[1]) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) put(cx, cy, i);
  }
  return m;
}
function project(pts, idx, p, maxD) {
  const cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL);
  let bd = maxD, bi = -1, bt = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (const i of idx.get((cx + dx) + ',' + (cy + dy)) || []) {
      const a = pts[i], b = pts[i + 1];
      const vx = b[0] - a[0], vy = b[1] - a[1];
      const L2 = vx * vx + vy * vy || 1e-9;
      let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = a[0] + vx * t, qy = a[1] + vy * t;
      const d = Math.hypot(p[0] - qx, p[1] - qy);
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
  }
  return bi < 0 ? null : { i: bi, t: bt, d: bd };
}
const arcOf = (pts) => {
  const a = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) a[i] = a[i - 1] + D(pts[i - 1], pts[i]);
  return a;
};
function simplify(pts, tol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
    let mi = -1, md = tol * tol;
    for (let i = a + 1; i < b; i++) {
      const t = ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / L2;
      const px = ax + dx * t, py = ay + dy * t;
      const d = (pts[i][0] - px) ** 2 + (pts[i][1] - py) ** 2;
      if (d > md) { md = d; mi = i; }
    }
    if (mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------------- 线名 way → 轨道图（寻路用） ----------------
const waysRaw = (await load('ways-geom.json')).elements;
const byName = new Map();
for (const w of waysRaw) {
  const nm = w.tags && w.tags.name; if (!nm) continue;
  const g = w.geometry || []; if (g.length < 2) continue;
  const pts = g.map(p => P(p.lat, p.lon));
  if (!byName.has(nm)) byName.set(nm, []);
  byName.get(nm).push(pts);
}
// 节点合并粒度：15 m。上下行两股道一般相隔 3.5–4.5 m，5 m 网格会把它们并成两条独立链，
// 只在几公里外的道岔处相连；寻路于是绕出去再折返，画出来是大回环。15 m 让并行股道并成一条。
const NKEY = 1000 / 15;
const keyOf = (p) => Math.round(p[0] * NKEY) + ',' + Math.round(p[1] * NKEY);

const graphCache = new Map();
// names：该线路自己的线名 way；relIds：该线路在 OSM 里的 route 关系（成员 way 就是真实轨道，比按线名挑 way 完整得多）
function graphOf(names, relIds) {
  const k = names.slice().sort().join('|') + '#' + (relIds || []).slice().sort().join(',');
  if (graphCache.has(k)) return graphCache.get(k);
  const adj = new Map(), pos = new Map();
  const add = (a, b) => {
    const ka = keyOf(a), kb = keyOf(b);
    if (ka === kb) return;
    if (!pos.has(ka)) pos.set(ka, a);
    if (!pos.has(kb)) pos.set(kb, b);
    let la = adj.get(ka); if (!la) adj.set(ka, la = []);
    let lb = adj.get(kb); if (!lb) adj.set(kb, lb = []);
    const d = D(a, b);
    la.push([kb, d]); lb.push([ka, d]);
  };
  for (const nm of names) for (const pts of byName.get(nm) || []) for (let i = 1; i < pts.length; i++) add(pts[i - 1], pts[i]);
  for (const id of relIds || []) {
    const rel = relGeom[id]; if (!rel) continue;
    for (const w of rel.ways || []) {
      if (!w || w.length < 2) continue;
      const pts = w.map(([la, lo]) => P(la, lo));
      for (let i = 1; i < pts.length; i++) add(pts[i - 1], pts[i]);
    }
  }
  // 连通分量：车站附近常有孤立股道/停车线（同名 way 的短 stub），
  // 就近吸附会吸到 stub 上，寻路就搜不到对岸。只认最大的那个分量。
  const comp = new Map(); const sizes = [];
  for (const start of adj.keys()) {
    if (comp.has(start)) continue;
    const id = sizes.length; let n = 0;
    const q = [start]; comp.set(start, id);
    for (let qi = 0; qi < q.length; qi++) {
      n++;
      for (const [nk] of adj.get(q[qi]) || []) if (!comp.has(nk)) { comp.set(nk, id); q.push(nk); }
    }
    sizes.push(n);
  }
  let big = 0; for (let i = 1; i < sizes.length; i++) if (sizes[i] > sizes[big]) big = i;
  const g = { adj, pos, comp, big };
  graphCache.set(k, g);
  return g;
}
// 只在最大连通分量里找最近节点；找不到再退回全图
const nearNode = (g, p, r, lax) => {
  let best = null, bd = r, any = null, anyD = r;
  const k0 = Math.round(p[0] * NKEY), l0 = Math.round(p[1] * NKEY), R = Math.ceil(r * NKEY);
  for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) {
    const key = (k0 + dx) + ',' + (l0 + dy);
    const q = g.pos.get(key); if (!q) continue;
    const d = D(q, p);
    if (d < anyD) { anyD = d; any = key; }
    if (g.comp.get(key) !== g.big) continue;
    if (d < bd) { bd = d; best = key; }
  }
  return best || (lax ? any : (any && g.comp.get(any) === g.big ? any : null));
};
const heapPush = (h, it) => { h.push(it); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; const t = h[p]; h[p] = h[i]; h[i] = t; i = p; } };
const heapPop = (h) => {
  const top = h[0], last = h.pop();
  if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; const t = h[m]; h[m] = h[i]; h[i] = t; i = m; } }
  return top;
};
// A*：状态是「当前节点 + 上一节点」，加折角代价。
// 不加折角代价时，最短路径会在并行轨道（上行/下行、本线/副本线）之间来回换轨，
// 画出来就是一串发夹弯——这是京阪神线形看起来「不顺」的主要原因。
const TURN = 0.14;                                  // 每 90° 折角折合 0.14 格（≈35 m）里程
function route(g, from, to) {
  if (!from || !to) return null;
  if (from === to) return [g.pos.get(from)];
  const goal = g.pos.get(to);
  const hf = (k) => { const n = g.pos.get(k); return Math.hypot(n[0] - goal[0], n[1] - goal[1]); };
  const skey = (n, p) => n + '|' + p;
  const open = [[hf(from), 0, from, '']];
  const best = new Map([[skey(from, ''), 0]]), came = new Map();
  let iter = 0, done = null;
  while (open.length && iter++ < 80000) {
    const [, cost, cur, pv] = heapPop(open);
    const sk = skey(cur, pv);
    if (cost > (best.get(sk) ?? Infinity) + 1e-9) continue;
    if (cur === to) { done = sk; break; }
    const p0 = g.pos.get(cur);
    let ix = 0, iy = 0;
    if (pv) {
      const pp = g.pos.get(pv);
      ix = p0[0] - pp[0]; iy = p0[1] - pp[1];
      const L = Math.hypot(ix, iy) || 1; ix /= L; iy /= L;
    }
    for (const [nk, nd] of g.adj.get(cur) || []) {
      if (nk === pv) continue;                      // 不许沿同一条边原路折回
      let add = nd;
      if (pv) {
        const q = g.pos.get(nk);
        const dx = q[0] - p0[0], dy = q[1] - p0[1], L = Math.hypot(dx, dy) || 1;
        const cos = (dx * ix + dy * iy) / L;
        const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
        add += TURN * Math.min(2, ang / (Math.PI / 2));
      }
      const nc = cost + add, k2 = skey(nk, cur);
      const prev = best.get(k2);
      if (prev != null && prev <= nc) continue;
      best.set(k2, nc); came.set(k2, sk);
      heapPush(open, [nc + hf(nk), nc, nk, cur]);
    }
  }
  if (!done) { if (process.env.CM_STAT) console.log('    route ✗ iter', iter, 'open', open.length); return null; }
  const path = [];
  for (let sk = done; sk; sk = came.get(sk) || null) path.unshift(g.pos.get(sk.slice(0, sk.indexOf('|'))));
  return path;
}

// 去掉「出去一趟又退回原处」的环（A* 在并行轨道上的残留）
function deLoop(path, tol) {
  const TOL = tol || 0.1;
  const out = path.slice();
  for (let pass = 0; pass < 3; pass++) {
    let cut = false;
    for (let i = 0; i < out.length && !cut; i++) {
      for (let j = i - 2; j >= 0; j--) {
        if (D(out[i], out[j]) > TOL) continue;                 // 默认 25 m 内算回到同一点
        let seg = 0; for (let k = j + 1; k <= i; k++) seg += D(out[k - 1], out[k]);
        if (seg < D(out[i], out[j]) * 3 + 0.2) continue;
        out.splice(j + 1, i - j - 1);
        cut = true; break;
      }
    }
    if (!cut) break;
  }
  return out;
}

// 开放折线的 Chaikin 圆角（端点保持不动）：真实铁路是平滑曲线，折点直接连线会显得很硬
function chaikin(pts, iters) {
  let cur = pts;
  for (let it = 0; it < iters && cur.length > 2; it++) {
    const out = [cur[0]];
    for (let i = 0; i + 1 < cur.length; i++) {
      const a = cur[i], b = cur[i + 1];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

const dedupe = (pts, minD) => pts.filter((p, i) => i === 0 || D(p, pts[i - 1]) >= minD);

// 把寻路结果裁到两座车站的投影点之间：寻路是从「最近的图节点」起算的，
// 端点节点可能落在车站身后的另一股道上，直接接上车站点就会在站边留一根小刺。
function clipTo(path, a, b) {
  const idx = segIndex(path), arc = arcOf(path);
  const proj = (p) => {
    const h = project(path, idx, p, 1.2);
    if (!h) return null;
    const A = path[h.i], B = path[h.i + 1] || path[h.i];
    return { i: h.i, t: h.t, a: arc[h.i] + ((arc[h.i + 1] != null ? arc[h.i + 1] - arc[h.i] : 0) * h.t),
      pt: [A[0] + (B[0] - A[0]) * h.t, A[1] + (B[1] - A[1]) * h.t] };
  };
  let pa = proj(a), pb = proj(b);
  if (!pa || !pb) return null;
  let P = path, A0 = pa, B0 = pb;
  if (pa.a > pb.a) {                                    // 反过来：整条路径倒序
    P = path.slice().reverse();
    const idx2 = segIndex(P), arc2 = arcOf(P);
    const re = (q) => {
      const h = project(P, idx2, q.pt, 1.2);
      if (!h) return q;
      const A = P[h.i], B = P[h.i + 1] || P[h.i];
      return { i: h.i, t: h.t, a: arc2[h.i] + ((arc2[h.i + 1] != null ? arc2[h.i + 1] - arc2[h.i] : 0) * h.t), pt: q.pt };
    };
    A0 = re(pb); B0 = re(pa);
  }
  const out = [A0.pt];
  for (let k = A0.i + 1; k <= B0.i; k++) if (k >= 0 && k < P.length) out.push(P[k]);
  out.push(B0.pt);
  return dedupe(out, 0.02);
}

// 去掉「出去一小段又折回来」的毛刺（车站贴错股道、换轨点残留）
function deSpike(pts) {
  const out = pts.slice();
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (let i = 1; i + 1 < out.length; i++) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      const l1 = D(a, b), l2 = D(b, c);
      if (l1 < 1e-6 || l2 < 1e-6) { out.splice(i, 1); hit = true; continue; }
      const cos = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2);
      if (cos < -0.85 && Math.min(l1, l2) < 0.6) { out.splice(i, 1); hit = true; break; }
    }
    if (!hit) break;
  }
  return out;
}

// 给没有定到里程的站补一个里程：先用最近投影（允许放宽到 2 格），再用前后站之间插值，
// 最后强制严格递增。补齐后整条线才有完整里程序列，「整线平滑」才能覆盖到每一段——
// 缺一个站就退回「分段各自平滑」，接缝会在站台上留下折角（看起来就是进站方向不对）。
function fillPos(c, pos, sts) {
  const ar = arcOf(c), ix = segIndex(c), last = ar[ar.length - 1];
  for (let k = 0; k < pos.length; k++) if (pos[k] == null) {
    const h = project(c, ix, [sts[k].x, sts[k].y], 2.0);
    if (h) pos[k] = ar[h.i] + (ar[h.i + 1] - ar[h.i]) * h.t;
  }
  for (let k = 0; k < pos.length; k++) if (pos[k] == null) {
    let lo = 0, hi = last;
    for (let j = k - 1; j >= 0; j--) if (pos[j] != null) { lo = pos[j]; break; }
    for (let j = k + 1; j < pos.length; j++) if (pos[j] != null) { hi = pos[j]; break; }
    pos[k] = lo + (hi - lo) * 0.5;
  }
  for (let k = 1; k < pos.length; k++) {
    if (pos[k] > pos[k - 1] + 0.02) continue;
    let hi = last + 0.04;
    for (let j = k + 1; j < pos.length; j++) if (pos[j] > pos[k - 1] + 0.04) { hi = pos[j]; break; }
    pos[k] = Math.min(hi - 0.02, pos[k - 1] + 0.05);
    if (pos[k] <= pos[k - 1]) pos[k] = pos[k - 1] + 0.01;
  }
  return pos;
}

// ---------------- 站序 ----------------
const relGeom = await load('relgeometry.json');
const relMap = JSON.parse(readFileSync(path.join(CACHE, 'line-rels.json'), 'utf8'));

function memberChain(rel) {                       // 关系成员 way 的顺序就是线路走向
  let chain = [];
  for (const w of (rel.ways || [])) {
    if (!w || w.length < 2) continue;
    const pts = w.map(([lat, lon]) => P(lat, lon));
    if (!chain.length) { chain = pts.slice(); continue; }
    const tail = chain[chain.length - 1];
    const d0 = D(pts[0], tail), d1 = D(pts[pts.length - 1], tail);
    if (Math.min(d0, d1) > 1.2) continue;
    chain = d0 <= d1 ? chain.concat(pts.slice(1)) : chain.concat(pts.slice(0, -1).reverse());
  }
  return chain;
}

// 有的 route 关系把上下行两个方向都收进了 stops（尼崎→大阪難波→尼崎），
// 站序就变成「走到头再原路走回来」，线形跟着折返，画出来是列车在站台上掉头 180°。
// 后半段是前半段的严格逆序时（逐点重合 10 m 内），只保留单向的那一半。
// 环线不动：环线的首末也重合，但中途不构成逆序镜像，且 pivot 只在 n/2 附近试，不会误判。
function oneDirection(stops) {
  const n = stops.length;
  if (n < 6) return stops;
  const arr = stops.map(s => P(s[0], s[1]));
  const cut = Math.floor(n / 2);
  for (let j = cut - 1; j <= cut + 2; j++) {
    // 两侧各至少 3 站：否则 j=n-2 时阈值变成 0，会把正常线路的末两站误当成「回程镜像」删掉（S9/宁滁线）。
    if (j < 3 || j > n - 3) continue;
    let k = 0;
    for (; j - 1 - k >= 0 && j + k < n; k++) if (D(arr[j - 1 - k], arr[j + k]) > 0.004) break;
    if (k >= Math.min(j, n - j) - 1) return stops.slice(0, j);
  }
  return stops;
}

function stationsFromRelation(rel, isLoop) {
  let raw = (rel.stops || []).filter(x => x[2] === 'stop');
  const use0 = raw.length ? raw : (rel.stops || []).filter(x => x[2] === 'platform');
  const onTrack = raw.length > 0;                   // stop 成员是「停车点」，正好落在轨道中心线上
  const use = isLoop ? use0 : oneDirection(use0);
  const order = [];
  for (const s of use) {
    const p = P(s[0], s[1]);
    const nm = nameAt(p, 0.22) || nameAt(p, 0.6) || nameAt(p, 0.95);
    if (!nm) continue;
    const last = order[order.length - 1];
    if (last && last.name === nm.name) continue;
    // 坐标用停车点自己的（比 station 节点更精细：station 节点常在站房/出入口，离轨道十几到几十米）。
    // 站名仍取最近的 station 节点。没有停车点成员时退回节点坐标。
    order.push(onTrack ? { name: nm.name, x: p[0], y: p[1] } : { name: nm.name, x: nm.x, y: nm.y });
  }
  // 站序看起来在图上绕来绕去（里程来回跳）时，才改成按参考线的里程重排
  const chain = memberChain(rel);
  if (chain.length > 2 && order.length > 3) {
    const idx = segIndex(chain), arc = arcOf(chain);
    const proj = [];
    for (const s of order) {
      const h = project(chain, idx, [s.x, s.y], 0.2);
      if (!h) continue;
      proj.push({ s, a: arc[h.i] + (arc[h.i + 1] != null ? (arc[h.i + 1] - arc[h.i]) * h.t : 0) });
    }
    let sumGap = 0;
    for (let i = 1; i < order.length; i++) sumGap += D([order[i - 1].x, order[i - 1].y], [order[i].x, order[i].y]);
    const span = proj.length > 1 ? Math.max(...proj.map(p => p.a)) - Math.min(...proj.map(p => p.a)) : 0;
    if (span > 0 && sumGap > span * 1.45 && proj.length >= order.length - 1) {
      proj.sort((p, q) => p.a - q.a);
      const seen = new Set(), list = [];
      for (const p of proj) { if (seen.has(p.s.name)) continue; seen.add(p.s.name); list.push(p.s); }
      if (list.length >= order.length - 1) return list;
    }
  }
  const seen = new Set(), out = [];
  for (const s of order) { if (seen.has(s.name)) continue; seen.add(s.name); out.push(s); }
  return out;
}

// 线名 way 拼折线：端点相同时按方向延续（不接受掉头，避免把复线的另一股接成一去一回）
function stitchWays(pool, bridge, rounds) {
  const BR = bridge == null ? 0.12 : bridge;
  const n = pool.length, used = new Uint8Array(n), chains = [];
  const idx = new Map();
  pool.forEach((pts, i) => {
    for (const [k, e] of [[keyOf(pts[0]), 0], [keyOf(pts[pts.length - 1]), 1]]) {
      let a = idx.get(k); if (!a) idx.set(k, a = []); a.push([i, e]);
    }
  });
  const head = (c) => {
    const i = Math.max(0, c.length - 6), a = c[i], b = c[c.length - 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    return [dx / L, dy / L];
  };
  const pick = (at, want) => {
    let best = null, bs = -0.86;
    for (const [i, e] of idx.get(keyOf(at)) || []) {
      if (used[i]) continue;
      const w = pool[i];
      const seg = e === 0 ? w : w.slice().reverse();
      const dx = seg[1][0] - seg[0][0], dy = seg[1][1] - seg[0][1], L = Math.hypot(dx, dy) || 1;
      const sc = (dx / L) * want[0] + (dy / L) * want[1];
      if (sc > bs) { bs = sc; best = [i, seg]; }
    }
    return best;
  };
  for (let s0 = 0; s0 < n; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    let chain = pool[s0].slice();
    for (let grow = true; grow;) {
      grow = false;
      const t = pick(chain[chain.length - 1], head(chain));
      if (t) { used[t[0]] = 1; chain = chain.concat(t[1].slice(1)); grow = true; continue; }
      const rev = chain.slice().reverse(), h2 = head(rev);
      const h = pick(chain[0], [-h2[0], -h2[1]]);
      if (h) { used[h[0]] = 1; chain = h[1].slice(0, -1).concat(chain); grow = true; }
    }
    chains.push(chain);
  }
  // 端点搭桥：被路口切开的几段接回去（30 m 内）。
  // 必须看方向：上下行两股道端点相距只有几米，只按距离搭桥会把「上行到底、下行回起点」接成一条
  // 一去一回的折线，画出来就是沿整条线走一遍再原路返回。
  const tailDir = (c) => { const a = c[Math.max(0, c.length - 6)], b = c[c.length - 1]; const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  const leadDir = (c) => { const a = c[0], b = c[Math.min(c.length - 1, 5)]; const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1];
  const GO = 0.3;                                  // 夹角小于约 72° 才算顺着走
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < chains.length && !merged; i++) for (let j = 0; j < chains.length && !merged; j++) {
      if (i === j) continue;
      const A = chains[i], B = chains[j];
      const opts = [
        [A[A.length - 1], B[0], dot(tailDir(A), leadDir(B)), () => A.concat(B.slice(1))],
        [A[A.length - 1], B[B.length - 1], dot(tailDir(A), [-tailDir(B)[0], -tailDir(B)[1]]), () => A.concat(B.slice(0, -1).reverse())],
        [A[0], B[B.length - 1], dot(tailDir(B), leadDir(A)), () => B.concat(A.slice(1))],
        [A[0], B[0], dot([-leadDir(B)[0], -leadDir(B)[1]], leadDir(A)), () => B.slice().reverse().concat(A.slice(1))],
      ];
      for (const [p, q, d, mk] of opts) {
        if (D(p, q) > BR || d < GO) continue;
        const c = mk();
        chains.splice(Math.max(i, j), 1); chains.splice(Math.min(i, j), 1, c);
        merged = true; break;
      }
    }
  }
  // 端点到中途（仅显式给 bridge 时）：一条链的端点落在另一条链的中间顶点上（岔线接入正线，如巢马联络线接巢马高速线），
  // 在最近顶点处顺着方向接下去。每轮只取“距离最近的合法搭接点”，避免先碰上别的长链被乱接。
  if (bridge != null) {
    const nrm = (dx, dy) => { const L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
    for (let round = 0; round < (rounds == null ? 4 : rounds); round++) {
      let best = null;
      for (let i = 0; i < chains.length; i++) for (let j = 0; j < chains.length; j++) {
        if (i === j) continue;
        const A = chains[i], B = chains[j];
        for (const aRev of [false, true]) {
          const aEnd = aRev ? A[0] : A[A.length - 1];
          const ref = aRev ? A[Math.min(A.length - 1, 5)] : A[Math.max(0, A.length - 6)];
          const dirA = nrm(aEnd[0] - ref[0], aEnd[1] - ref[1]);
          for (let k = 1; k < B.length - 1; k++) {
            const d = D(aEnd, B[k]);
            if (d > BR) continue;
            if (best && d >= best.d) continue;
            const dNext = nrm(B[k + 1][0] - B[k][0], B[k + 1][1] - B[k][1]);
            const dPrev = nrm(B[k - 1][0] - B[k][0], B[k - 1][1] - B[k][1]);
            let seg = null;
            if (dirA[0] * dNext[0] + dirA[1] * dNext[1] >= 0.3) seg = B.slice(k + 1);
            else if (dirA[0] * dPrev[0] + dirA[1] * dPrev[1] >= 0.3) seg = B.slice(0, k).reverse();
            if (!seg || seg.length < 2) continue;
            best = { d, i, j, seg, aRev };
          }
        }
      }
      if (!best) break;
      const first = best.aRev ? chains[best.i].slice().reverse() : chains[best.i];
      const c = first.concat(best.seg);
      chains.splice(Math.max(best.i, best.j), 1); chains.splice(Math.min(best.i, best.j), 1, c);
    }
  }
  return chains.sort((a, b) => chainLen(b) - chainLen(a));
}
const chainLen = (c) => { let s = 0; for (let i = 1; i < c.length; i++) s += D(c[i - 1], c[i]); return s; };

function stationsFromWays(names, spec) {
  const pool = [];
  for (const nm of names) for (const pts of byName.get(nm) || []) pool.push(pts);
  if (!pool.length) return [];
  const g = graphOf(names);
  const find = (nm) => { const s = stationPts.find(t => t.name === nm); return s ? [s.x, s.y] : null; };
  let ref = null;
  const a = spec && spec.from && find(spec.from), b = spec && spec.to && find(spec.to);
  if (a && b) {
    const ka = nearNode(g, a, 0.8), kb = nearNode(g, b, 0.8);
    const path = ka && kb ? route(g, ka, kb) : null;
    if (path && path.length > 3) ref = path;
  }
  if (!ref) ref = stitchWays(pool)[0];
  if (!ref || ref.length < 2) return [];
  const idx = segIndex(ref), arc = arcOf(ref);
  const raw = [];
  for (const s of stationPts) {
    const h = project(ref, idx, [s.x, s.y], 0.17);
    if (!h) continue;
    raw.push({ name: s.name, x: s.x, y: s.y, arc: arc[h.i] + (arc[h.i + 1] != null ? (arc[h.i + 1] - arc[h.i]) * h.t : 0), d: h.d });
  }
  raw.sort((p, q) => p.arc - q.arc || p.d - q.d);
  const seen = new Set(), list = [];
  for (const s of raw) {
    if (seen.has(s.name)) continue;
    if (list.length && s.arc - list[list.length - 1].arc < 0.06) continue;
    seen.add(s.name); list.push({ name: s.name, x: s.x, y: s.y });
  }
  return list;
}

// 整条线收尾清理：把各区间拼成一条折线，去掉尖刺/小环，再按车站位置重新切段。
// 分段清理管不到跨段的尖刺（比如短支线的尽头 stub 被两段各画一半），这里统一处理。
function cleanGeometry(stations) {
  const n = stations.length;
  if (n < 3) return;
  const pts = [];
  const starts = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const s = stations[i];
    if (i === 0) { starts[0] = 0; pts.push([s[1], s[2]]); continue; }
    const wp = s[6] || [];
    starts[i] = pts.length - 1 >= 0 ? pts.length - 1 : 0;
    for (const p of wp) {
      if (pts.length && D(pts[pts.length - 1], p) < 1e-6) continue;
      pts.push([p[0], p[1]]);
    }
    if (!wp.length) pts.push([s[1], s[2]]);
  }
  if (pts.length < 3) return;
  let cleaned = deLoop(deSpike(pts, 0.6), 0.5);
  if (cleaned.length < n) cleaned = pts;
  if (cleaned.length < pts.length * 0.45) cleaned = pts;      // 砍掉太多：多半是环线，别动
  // 车站位置 → 清理后折线上的顶点（单调、就近）
  const cuts = new Array(n);
  let from = 0;
  for (let i = 0; i < n; i++) {
    const s = stations[i];
    let best = null;
    for (let k = from; k < cleaned.length; k++) {
      const d = Math.hypot(cleaned[k][0] - s[1], cleaned[k][1] - s[2]);
      if (!best || d < best.d) best = { d, k };
    }
    if (!best || best.d > 0.4) { if (process.env.CM_STAT) console.log('    clean skip', i, stations[i][0], best && best.d); return; }
    cuts[i] = best.k; from = best.k + 1;
  }
  // 重新切段：相邻两段共用顶点
  for (let i = 1; i < n; i++) {
    const seg = cleaned.slice(cuts[i - 1], cuts[i] + 1);
    if (seg.length < 2) return;
    stations[i][6] = seg.map(p => [round2(p[0]), round2(p[1])]);
  }
  // 车站坐标也钉到折线上：车站点离轨道几十米时，画面上会从站点拉出一根小刺
  for (let i = 0; i < n; i++) {
    stations[i][1] = round2(cleaned[cuts[i]][0]);
    stations[i][2] = round2(cleaned[cuts[i]][1]);
  }
}

// 把车站吸附到「本线自己的轨道」上。
// OSM 的 railway=station 节点常画在站房、出入口甚至寺庙/缆车站旁边（紀三井寺 偏了 1.7 km），
// 直接相信它，站间寻路就会为了够到那个点把线拉出去再折回来——看起来就是站台方向不对。
// 只在本线轨道附近 3 格（750 m）内才吸附，超过就认为这条线没有覆盖该站，保持原样。
function snapToTrack(sts, pools, tol, reach) {
  const TOL = tol == null ? 0.25 : tol;
  const REACH = reach || 1;
  const segs = [];
  for (const pts of pools) for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i]]);
  if (!segs.length) return 0;
  const idx = new Map();
  segs.forEach((s, i) => {
    const x0 = Math.floor(Math.min(s[0][0], s[1][0]) / CELL), x1 = Math.floor(Math.max(s[0][0], s[1][0]) / CELL);
    const y0 = Math.floor(Math.min(s[0][1], s[1][1]) / CELL), y1 = Math.floor(Math.max(s[0][1], s[1][1]) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const k = cx + ',' + cy; let a = idx.get(k); if (!a) idx.set(k, a = []); a.push(i);
    }
  });
  let moved = 0;
  for (const s of sts) {
    const cx = Math.floor(s.x / CELL), cy = Math.floor(s.y / CELL);
    let bd = 3, bp = null;
    for (let dx = -REACH; dx <= REACH; dx++) for (let dy = -REACH; dy <= REACH; dy++) {
      for (const i of idx.get((cx + dx) + ',' + (cy + dy)) || []) {
        const [a, b] = segs[i];
        const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1e-9;
        let t = ((s.x - a[0]) * vx + (s.y - a[1]) * vy) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = a[0] + vx * t, qy = a[1] + vy * t;
        const d = Math.hypot(s.x - qx, s.y - qy);
        if (d < bd) { bd = d; bp = [qx, qy]; }
      }
    }
    if (bp && bd > TOL) { s.x = bp[0]; s.y = bp[1]; moved++; }
  }
  return moved;
}

// 收尾：保证每一段的两个端点都严格落在它的起终站上。
// 少数线的线名 way 没铺到站边（京阪宇治线的黄檗/六地藏），寻路够不到时这一段就短了一截，
// 画面上是线在站前断掉。补一根到站的短接，比留一个缺口好。
function closeSegs(stations) {
  for (let i = 1; i < stations.length; i++) {
    const s = stations[i], p = stations[i - 1];
    let w = s[6]; if (!w || w.length < 2) continue;
    w = w.map(q => [q[0], q[1]]);
    if (D(w[0], [p[1], p[2]]) > 0.012) w.unshift([p[1], p[2]]);
    if (D(w[w.length - 1], [s[1], s[2]]) > 0.012) w.push([s[1], s[2]]);
    s[6] = w.map(q => [round2(q[0]), round2(q[1])]);
  }
}

// ---------------- 生成 ----------------
const lines = [], report = [];
for (const spec of LINES) {
  let list = [], src = '';
  if (spec.stops) {
    // 手工站序：同名站在日本很常见（桜井、住吉、本町…），按整条线的最短总长挑一组（动态规划），
    // 不能一个个名字在全图里就近取，否则会串到几十公里外的同名站。
    const cands = spec.stops.map(nm => stationPts.filter(t => t.name === nm || t.name.replace(/駅$/, '') === nm));
    const miss = spec.stops.filter((nm, i) => !cands[i].length);
    if (miss.length) console.log('  ! ' + spec.name + ' 缺站：' + miss.join('、'));
    const idxs = cands.map((c, i) => c.length ? i : -1).filter(i => i >= 0);
    const cost = new Map(), back = new Map();
    if (idxs.length) {
      const first = idxs[0];
      cands[first].forEach((c, k) => cost.set(first + ':' + k, 0));
      for (let q = 1; q < idxs.length; q++) {
        const i = idxs[q], pi = idxs[q - 1];
        cands[i].forEach((c, k) => {
          let best = Infinity, bk = -1;
          cands[pi].forEach((p, pk) => {
            const prev = cost.get(pi + ':' + pk);
            if (prev == null) return;
            const v = prev + D([p.x, p.y], [c.x, c.y]);
            if (v < best) { best = v; bk = pk; }
          });
          cost.set(i + ':' + k, best); back.set(i + ':' + k, bk);
        });
      }
      const last = idxs[idxs.length - 1];
      let bk = 0, bv = Infinity;
      cands[last].forEach((c, k) => { const v = cost.get(last + ':' + k); if (v != null && v < bv) { bv = v; bk = k; } });
      const picked = new Map([[last, bk]]);
      for (let q = idxs.length - 1; q > 0; q--) picked.set(idxs[q - 1], back.get(idxs[q] + ':' + picked.get(idxs[q])));
      for (const i of idxs) { const c = cands[i][picked.get(i)]; list.push({ name: c.name, x: c.x, y: c.y }); }
    }
    src = 'spec';
  }
  // geoStops：城际国铁没有 subway route 关系，直接用 [站名, 纬度, 经度] 手工站序（真实站点经纬度）。
  if (list.length < 2 && spec.geoStops) {
    for (const g of spec.geoStops) { const p = P(g[1], g[2]); list.push({ name: g[0], x: p[0], y: p[1], ox: p[0], oy: p[1] }); }
    src = 'geoStops';
  }
  if (!list.length) {
    let best = null;
    for (const id of relMap[spec.co + '|' + spec.name] || []) {
      const rel = relGeom[id]; if (!rel) continue;
      const got = stationsFromRelation(rel, !!spec.loop);
      if (got.length >= 2 && (!best || got.length > best.got.length)) best = { got, id };
    }
    if (best) { list = best.got; src = 'rel#' + best.id; }
  }
  if (list.length < 2) { list = stationsFromWays(spec.ways, spec); src = 'ways'; }
  list = list.filter(s => s.x >= 0 && s.y >= 0 && s.x < W && s.y < H);
  if (spec.exclude) list = list.filter(s => spec.exclude.indexOf(s.name) < 0);   // 别家在同一个站区、坐标又贴得极近的站
  if (list.length < 2) { console.log('  ✗', spec.co, spec.name, '站序不足'); continue; }

  let i0 = 0, i1 = list.length - 1, missFrom = false, missTo = false;
  const at = (nm) => list.findIndex(s => s.name === nm);
  if (spec.from) { const i = at(spec.from); if (i < 0) missFrom = true; else i0 = i; }
  if (spec.to) { const i = at(spec.to); if (i < 0) missTo = true; else i1 = i; }
  else if (spec.avoid) {
    // 没有终点：一路开到地图边缘。若 from 在列表中间（另一头是 avoid 方向），朝远离 avoid 的一头取
    const ia = at(spec.avoid);
    if (ia < 0) { i0 = 0; i1 = list.length - 1; }
    else if (ia > i0) i1 = list.length - 1;
  }
  if (missFrom || missTo) { i0 = 0; i1 = list.length - 1; }      // 端点在地图外：保留框内全部
  let sts;
  if (i1 < i0) { sts = list.slice(i1, i0 + 1).reverse(); } else { sts = list.slice(i0, i1 + 1); }
  if (sts.length < 2) { console.log('  ✗', spec.co, spec.name, '截取后不足 2 站'); continue; }

  // 车站先吸到本线轨道上：站间寻路和站序 DP 都以「本线的轨道」为准，
  // 不能为了够到误标的站房节点把线拉出去再折回。
  {
    const pool = [];
    for (const nm of spec.ways) for (const pts of byName.get(nm) || []) pool.push(pts);
    for (const pts of spec.links || []) pool.push(pts);
    for (const id of relMap[spec.co + '|' + spec.name] || []) {
      const rel = relGeom[id]; if (!rel) continue;
      for (const w of rel.ways || []) if (w && w.length > 1) pool.push(w.map(([la, lo]) => P(la, lo)));
    }
    const moved = snapToTrack(sts, pool, spec.snapTol, spec.snapReach);
    if (moved && process.env.CM_STAT) console.log('    站吸轨道', moved, '/', sts.length, spec.name);
  }

  // 相邻两站之间在该线路的轨道图上寻路，抽稀成折点。
  // 图里除线名 way 外还并入这条线自己的 route 关系成员 way：关系成员是真实轨道，
  // 线名 way 常有断口/只覆盖一段，仅靠线名寻路会失败，失败就退化成两站之间的直线弦。
  // 关系要先跟本线的站序对一下：同名匹配器常把相邻的别线关系（比如把和歌山线当成纪势线）挂过来，
  // 拿它的轨道去寻路，线就会被拉到那条线的走向上。
  const ownNames = new Set(sts.map(s => s.name));
  const relIds = (relMap[spec.co + '|' + spec.name] || []).filter(id => {
    const rel = relGeom[id]; if (!rel) return false;
    const nm = [], seenN = new Set();
    for (const s of (rel.stops || []).filter(x => x[2] === 'stop')) {
      const p = P(s[0], s[1]);
      const n = nameAt(p, 0.22) || nameAt(p, 0.6);
      if (n && !seenN.has(n.name)) { seenN.add(n.name); nm.push(n.name); }
    }
    if (nm.length < 2) return true;                       // 没有停车点：无法判断，保留
    let hit = 0; for (const n of nm) if (ownNames.has(n)) hit++;
    return hit >= Math.max(2, Math.ceil(nm.length * 0.4));
  });
  const g = graphOf(spec.ways, relIds);

  // 参考折线：优先用 route 关系的成员 way（成员顺序就是列车走向，几何是真实轨道）；
  // 没有关系的线，用该线线名 way 按方向延续拼出来的折线（拼接时拒绝掉头，不会拼成一去一回）。
  let chain = null, arc = null;
  {
    const relChains = [], wayChains = [];
    for (const id of relIds) {
      const rel = relGeom[id]; if (!rel) continue;
      const c = memberChain(rel);
      if (c.length > 2) relChains.push(deLoop(c, 0.5));
    }
    const pool = [];
    for (const nm of spec.ways) for (const pts of byName.get(nm) || []) pool.push(pts);
    for (const pts of spec.links || []) pool.push(pts.map(p => p.slice()));
    if (pool.length) for (const c0 of stitchWays(pool, spec.bridge, spec.bridgeRounds).slice(0, 24)) { if (c0.length <= 2) continue; const c = deLoop(c0, 0.5); if (c.length > 2) wayChains.push(c); }

    // 全局最优地给车站定里程：每座车站在附近股道上有一组候选投影点，
    // 用动态规划在这些候选里挑一组**严格递增**的点，让总偏移最小。
    // 贪心（从上一点往后就近找）会在「线路在站前先绕出去再折回来」时把车站定到绕出去的那一段，
    // 于是前后两段都从错误的方向进出站——这就是「站的方向不对」。
    const assignDP = (c) => {
      const ar = arcOf(c), ix = segIndex(c);
      const cands = sts.map(s => {
        const out = [];
        const cx = Math.floor(s.x / CELL), cy = Math.floor(s.y / CELL);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const i of ix.get((cx + dx) + ',' + (cy + dy)) || []) {
            const a = c[i], b = c[i + 1];
            const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1e-9;
            let t = ((s.x - a[0]) * vx + (s.y - a[1]) * vy) / L2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const qx = a[0] + vx * t, qy = a[1] + vy * t;
            const d = Math.hypot(s.x - qx, s.y - qy);
            if (d <= 0.5) out.push({ a: ar[i] + (ar[i + 1] - ar[i]) * t, d, pt: [qx, qy] });
          }
        }
        out.sort((p, q) => p.a - q.a);
        const uniq = [];
        for (const p of out) if (!uniq.length || p.a - uniq[uniq.length - 1].a > 0.02) uniq.push(p);
        return uniq;
      });
      const pos = new Array(sts.length).fill(null);
      if (process.env.CM_DBG2 === spec.name) console.log('[dbg2] chainLen', chainLen(c).toFixed(1), 'ends', c[0].map(v=>v.toFixed(1)).join(','), '→', c[c.length-1].map(v=>v.toFixed(1)).join(','), 'cands', sts.map((s,i)=>s.name+':'+(cands[i]||[]).length).join(' '));
      const startK = cands.findIndex(x => x.length);
      if (startK < 0) return { ar, pos };
      let cost = cands[startK].map(p => p.d);
      let paths = cands[startK].map((p, j) => [[startK, j]]);
      let lastA = cands[startK].map(p => p.a);
      for (let k = startK + 1; k < sts.length; k++) {
        if (!cands[k].length) continue;
        const nc = [], np = [], na = [];
        for (let j = 0; j < cands[k].length; j++) {
          let bi = -1, bv = Infinity;
          for (let i = 0; i < lastA.length; i++) {
            if (lastA[i] >= cands[k][j].a) continue;
            if (cost[i] < bv) { bv = cost[i]; bi = i; }
          }
          if (bi < 0) continue;
          nc.push(bv + cands[k][j].d);
          np.push(paths[bi].concat([[k, j]]));
          na.push(cands[k][j].a);
        }
        if (!nc.length) continue;             // 这一站接不上，留给寻路兜底
        cost = nc; paths = np; lastA = na;
      }
      let bi = 0, bv = Infinity;
      for (let i = 0; i < cost.length; i++) if (cost[i] < bv) { bv = cost[i]; bi = i; }
      let placed = 0;
      for (const [k, j] of paths[bi]) { pos[k] = cands[k][j].a; placed++; }
      fillPos(c, pos, sts);
      return { ar, pos, placed };
    };

    const want = Math.max(2, Math.ceil(sts.length * 0.7));
    // 站与站之间的直线距离和：折线的长度不该比它长太多。
    // 关系成员 way 里混进上下行两股时，memberChain 会拼成来回折返的锯齿，长度是真实里程的好几倍，
    // DP 仍能在上面把车站「安排」下去，但每座站都被钉到锯齿的另一侧——表现就是站台上掉头 180°。
    let stLen = 0;
    for (let k = 1; k < sts.length; k++) stLen += D([sts[k - 1].x, sts[k - 1].y], [sts[k].x, sts[k].y]);
    const pick = (c0, bonus) => {
      let best = null;
      for (const c of [c0, c0.slice().reverse()]) {
        const L = chainLen(c);
        if (L > stLen * 3 + 3) continue;                       // 长度离谱（拼成了来回折返）：不可用
        const m = assignDP(c);
        const n = m.placed || 0;
        if (n < 2) continue;
        // 站序号相同的折线里，长度越接近「站间直线距离之和」的越干净——折返、绕远的直接淘汰。
        // 原来按 chainLen 加分，反而让拼成来回的折线胜出（越绕越长分越高），站就被钉到绕出去的那一段上。
        const score = n * 1000 + Math.min(1, stLen / (L || 1)) * 200 + (bonus || 0);
        if (!best || score > best.score) best = { chain: c, arc: m, score, placed: n };
      }
      return best && best.placed >= want ? best : null;
    };
    // 关系折线优先（成员 way 有顺序、最贴近真实轨道），但要跟线名 way 拼出来的折线一起比：
    // 关系里混了上下行时 memberChain 会拼成密集锯齿，这时线名折线反而更顺。
    let hit = null;
    for (const c of relChains) { const b = pick(c, 40); if (b && (!hit || b.score > hit.score)) hit = b; }
    for (const c of wayChains) { const b = pick(c, 0); if (b && (!hit || b.score > hit.score)) hit = b; }
    if (hit) { chain = hit.chain; arc = hit.arc; }
    if (process.env.CM_DBG === spec.name) {
      console.log('[dbg] wayChains ends', wayChains.map(c => c.length + ':' + c[0].map(v=>v.toFixed(1)) + '→' + c[c.length-1].map(v=>v.toFixed(1))).join(' | '));
      for (const c of wayChains) { const nearP = c.filter(p => p[0]>248 && p[0]<262 && p[1]>440).map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)); if (nearP.length) console.log('[dbg] chain', c.length, 'near马鞍山南:', nearP.slice(0,14).join(' ')); }
      console.log('[dbg]', spec.name, 'relIds', relIds.join(','), 'relChains', relChains.length, 'wayChains', wayChains.length, 'hit', !!hit, 'placed', hit && hit.placed);
      if (chain) { const xs = chain.map(p => p[0]), ys = chain.map(p => p[1]); console.log('[dbg] chain pts', chain.length, 'bbox', Math.min(...xs).toFixed(1), Math.min(...ys).toFixed(1), Math.max(...xs).toFixed(1), Math.max(...ys).toFixed(1)); }
      if (arc) console.log('[dbg] arcs', arc.pos.map(v => v == null ? '-' : v.toFixed(2)).join(' '));
      console.log('[dbg] sts', sts.map(s => s.name + '@' + s.x.toFixed(1) + ',' + s.y.toFixed(1)).join(' | '));
      console.log('[dbg] stLen', stLen.toFixed(2), 'relLens', relChains.map(c => chainLen(c).toFixed(1)).join(','), 'wayLens', wayChains.map(c => chainLen(c).toFixed(1)).join(','));
      for (const c of relChains.concat(wayChains)) { const m = assignDP(c); console.log('[dbg]  cand len', chainLen(c).toFixed(1), 'placed', m.placed, 'total', sts.length); }
    }
  }
  // 折线按里程切片：P 是折线，info 是它的 { ar }，返回 a0→a1 之间的点（首末按里程插值）
  const sliceArc = (a0, a1, P, info) => {
    const ar = info.ar;
    const at = (a) => {
      let lo = 0, hi = ar.length - 1;
      if (a <= 0) return P[0].slice();
      if (a >= ar[hi]) return P[hi].slice();
      while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (ar[mid] <= a) lo = mid; else hi = mid; }
      const t = (a - ar[lo]) / ((ar[hi] - ar[lo]) || 1);
      return [P[lo][0] + (P[hi][0] - P[lo][0]) * t, P[lo][1] + (P[hi][1] - P[lo][1]) * t];
    };
    const out = [at(a0)];
    for (let i = 0; i < P.length; i++) if (ar[i] > a0 && ar[i] < a1) out.push(P[i]);
    out.push(at(a1));
    return out;
  };

  // 车站坐标吸附到自己的轨道折线上（OSM 车站节点常在站房/出入口，离轨道几十米）
  const pointAtArc = (P, ar, a) => {
    let lo = 0, hi = ar.length - 1;
    if (a <= 0) return P[0].slice();
    if (a >= ar[hi]) return P[hi].slice();
    while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (ar[mid] <= a) lo = mid; else hi = mid; }
    const t = (a - ar[lo]) / ((ar[hi] - ar[lo]) || 1);
    return [P[lo][0] + (P[hi][0] - P[lo][0]) * t, P[lo][1] + (P[hi][1] - P[lo][1]) * t];
  };
  if (chain) {
    for (let k = 0; k < sts.length; k++) {
      const a = arc.pos[k];
      if (a == null) continue;
      const q = pointAtArc(chain, arc.ar, a);
      sts[k].x = q[0]; sts[k].y = q[1];
    }
  }

  // 整条线一次平滑：分段各自圆角会在每座车站处留下折角（进出站方向不同）。
  // 取首站到末站的整条折线平滑后按**顶点**切段——相邻两段共用同一个顶点，接缝天然连续。
  let sm = null, cutIdx = null;
  if (chain && !spec.loop && sts.every((s, i) => arc.pos[i] != null)) {
    const a = arc.pos, a0 = a[0], a1 = a[a.length - 1];
    if (a1 > a0) {
      let one = sliceArc(a0, a1, chain, arc);
      one = deSpike(dedupe(one, 0.02));
      one = simplify(one, 0.05);
      one = chaikin(one, 2);
      one = simplify(one, 0.014);
      one = deSpike(dedupe(one, 0.015));
      if (one.length >= 3) {
        // 站点已贴在折线上，按顶点就近切即可；强制严格递增，保证方向不会倒
        const idx = [];
        let ok = true, from = 0;
        for (let k = 0; k < sts.length; k++) {
          let best = null;
          for (let i = from; i < one.length; i++) {
            const d = Math.hypot(one[i][0] - sts[k].x, one[i][1] - sts[k].y);
            if (!best || d < best.d) best = { d, i };
          }
          if (!best || best.d > 0.3 || best.i <= (idx.length ? idx[idx.length - 1] : -1)) { ok = false; break; }
          idx.push(best.i); from = best.i + 1;
        }
        if (ok) {
          sm = one; cutIdx = idx;
          // 车站最终钉到平滑后的顶点上：站与折线严格共点，画面上不会在站台边留缺口或小刺
          for (let k = 0; k < sts.length; k++) { sts[k].x = one[idx[k]][0]; sts[k].y = one[idx[k]][1]; }
        }
      }
    }
  }

  const out = [], gaps = [];
  const stat = { null: 0, far: 0, ok: 0, chain: 0 };
  for (let k = 0; k < sts.length; k++) {
    const s = sts[k], prev = sts[k - 1];
    let wps = null;
    if (prev) {
      const straight = D([prev.x, prev.y], [s.x, s.y]);
      let pts = null;
      if (sm && cutIdx) {
        pts = sm.slice(cutIdx[k - 1], cutIdx[k] + 1).map(p => p.slice());
        stat.chain++;
      } else if (chain && arc.pos[k] != null && arc.pos[k - 1] != null && arc.pos[k] > arc.pos[k - 1]) {
        pts = sliceArc(arc.pos[k - 1], arc.pos[k], chain, arc);
        stat.chain++;
      } else {
        const a = nearNode(g, [prev.x, prev.y], 0.6), b = nearNode(g, [s.x, s.y], 0.6);
        let path = a && b ? route(g, a, b) : null;
        if (!path || path.length <= 2) stat.null++;
        if (path && path.length > 2) {
          let len = 0; for (let j = 1; j < path.length; j++) len += D(path[j - 1], path[j]);
          if (len > straight * 4.2 + 15) { path = null; stat.far++; }  // 绕太远：多半串到别的线上了
          else stat.ok++;
        }
        if (path && path.length > 2) pts = clipTo(path, [prev.x, prev.y], [s.x, s.y]) || path;
      }
      if (pts && pts.length >= 2) {
        let q = pts.slice();
        // 整条线统一平滑过：相邻两段共用同一批顶点，接缝天然连续。
        // 不把车站坐标塞进折线——OSM 车站节点常在站房中心、离轨道十几米，塞进去就是站台处的小鼓包。
        if (!sm) {
          q = deSpike(dedupe([[prev.x, prev.y]].concat(q, [[s.x, s.y]]), 0.1));
          q = deLoop(q);
          q = simplify(q, 0.05);                   // 11 m：丢掉 OSM 节点的微小抖动
          q = chaikin(q, 2);
          q = simplify(q, 0.014);
        }
        q = deSpike(dedupe(q, 0.012));
        if (q.length >= 2) wps = q.map(p => [round2(p[0]), round2(p[1])]);
      }
      gaps.push(straight / KM);
    }
    out.push([s.name, round2(s.x), round2(s.y), 'M', 2027, spec.type, wps && wps.length >= 2 ? wps : undefined]);
  }
  let km = 0, mx = 0, pair = '';
  for (let k = 1; k < sts.length; k++) {
    const d = gaps[k - 1]; km += d;
    if (d > mx) { mx = d; pair = sts[k - 1].name + '→' + sts[k].name; }
  }
  if (process.env.CM_STAT) console.log('  →', JSON.stringify(stat), 'wps', out.filter(s => s[6]).length, '/', out.length);
  cleanGeometry(out);
  closeSegs(out);
  // pinStops：这些站是与其他既有线共用的客站（如巢马城际的马鞍山东与宁安城际同站换乘），
  // 不能被本线联络线端点吸附挪走；生成后钉回 geoStops 的真实站点坐标并补齐末段短接。
  if (spec.pinStops && spec.pinStops.length) {
    let pinned = 0;
    for (const nm of spec.pinStops) {
      const item = list.find(s => s.name === nm);
      if (!item || item.ox == null) continue;
      const st = out.find(s => s[0] === nm);
      if (!st) continue;
      st[1] = round2(item.ox); st[2] = round2(item.oy); pinned++;
    }
    if (pinned) closeSegs(out);
  }
  report.push({ spec, n: out.length, km, mx, pair, missFrom, missTo, src, wps: out.filter(s => s[6]).length });
  lines.push({ co: spec.co, name: spec.name, color: spec.color, type: spec.type, sys: spec.sys || 'metro', loop: !!spec.loop, stations: out, branches: [] });
}

// 换乘站坐标统一（解决「竹山路换乘 5 号线不顺直」一类折角）：
// OSM 上同站换乘的各线停车点各自落在自己的股道上，彼此差 0.1–0.9 格；
// 引擎按「同名 + 1.0 格内」合并成一座站（取最先建的那条线的坐标），其余线从自己的坐标硬折到站心就出了折角。
// 这里把同名且相距 ≤1.0 格的站统一取中点，并同步改相邻折线段的端点，让每条线都穿过同一个站心。
function unifyTransferStations(lines) {
  const all = [];
  for (const l of lines) for (let i = 0; i < l.stations.length; i++) all.push({ l, i, s: l.stations[i] });
  const byName = new Map();
  for (const it of all) { if (!byName.has(it.s[0])) byName.set(it.s[0], []); byName.get(it.s[0]).push(it); }
  let groups = 0;
  for (const arr of byName.values()) {
    if (arr.length < 2) continue;
    const used = new Array(arr.length).fill(false);
    for (let a = 0; a < arr.length; a++) {
      if (used[a]) continue;
      const grp = [arr[a]]; used[a] = true;
      for (let b = a + 1; b < arr.length; b++) {
        if (used[b]) continue;
        if (D([arr[a].s[1], arr[a].s[2]], [arr[b].s[1], arr[b].s[2]]) <= 1.0) { grp.push(arr[b]); used[b] = true; }
      }
      if (grp.length < 2) continue;
      let sx = 0, sy = 0; for (const g of grp) { sx += g.s[1]; sy += g.s[2]; }
      const nx = round2(sx / grp.length), ny = round2(sy / grp.length);
      for (const g of grp) { g.s[1] = nx; g.s[2] = ny; }
      groups++;
    }
  }
  // 同步折线端点：station[i][6] 是从 station[i-1] 到 station[i] 的折线
  for (const l of lines) {
    for (let i = 1; i < l.stations.length; i++) {
      const w = l.stations[i][6]; if (!w || w.length < 2) continue;
      const prev = l.stations[i - 1], cur = l.stations[i];
      w[0] = [prev[1], prev[2]];
      w[w.length - 1] = [cur[1], cur[2]];
    }
  }
  return groups;
}
const unifiedGroups = unifyTransferStations(lines);
if (process.env.CM_STAT) console.log('换乘站坐标统一：' + unifiedGroups + ' 组');

// 站点等级：剧本点名的大站、三条以上线路共用的站 = L
const useCount = new Map();
for (const s of lines.flatMap(l => l.stations)) useCount.set(s[0], (useCount.get(s[0]) || 0) + 1);
lines.forEach((l, i) => {
  const big = new Set(LINES[i].big || []);
  for (const s of l.stations) if (big.has(s[0]) || (useCount.get(s[0]) || 0) >= 3) s[3] = 'L';
});

// 只有 JR 与三家市营地下铁是「既有铁路」（政府/公共主体，开局即在线网上，不可撤销）；
// 私铁一律是真正的私营运营主体（有自有资本、可规划新线、可被收购国有化），按各自公司独立成家。
const EXISTING_CO = new Set(['njjt']);
const osCompanies = COMPANIES.map(c => Object.assign({}, c, { kind: EXISTING_CO.has(c.key) ? 'existing' : 'private' }));
// 配色：同一家私铁的各条线用「公司主色的近似色」——同一个色相族，只在明度/饱和度上错开，
// 一眼就能看出是同一条公司、又能分出不同线。JR 与三家市营地铁例外：它们用的是官方公布的
// 线路代表色（JR 京都线/神户线/琵琶湖线同为蓝色、大阪环状线红色、御堂筋线红色、谷町线紫色…），
// 这些颜色本身就是玩家用来认线的，改成近似色反而认不出来。
// 宁马图所有线路颜色都按现实（官方标识色 / OSM colour），不做同公司近似色偏移
const KEEP_OWN_COLOR = new Set(COMPANIES.map(function (c) { return c.key; }));
const hex2hsl = (h) => {
  const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let s = 0, hh = 0;
  if (mx !== mn) {
    s = l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
    if (mx === r) hh = ((g - b) / (mx - mn) + (g < b ? 6 : 0)) / 6;
    else if (mx === g) hh = ((b - r) / (mx - mn) + 2) / 6;
    else hh = ((r - g) / (mx - mn) + 4) / 6;
  }
  return [hh * 360, s, l];
};
const hsl2hex = (h, s, l) => {
  h = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const to = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return '#' + to(f(h + 1 / 3)) + to(f(h)) + to(f(h - 1 / 3));
};
// 同公司第 i 条线（共 n 条）的近似色：明度按固定档位错开，色相小幅摆动，饱和度和主色同族
const familyTint = (base, i, n) => {
  const [H, S, L] = hex2hsl(base);
  if (n <= 1) return base;
  const LSTEP = [-0.13, -0.08, -0.04, 0.04, 0.08, 0.13];
  const HSTEP = [-9, 5, -4, 8, 0, -7];
  const band = Math.floor(i / 6);               // 一家公司超过 6 条线时再开一层偏移，避免撞色
  const l = Math.min(0.62, Math.max(0.28, L + LSTEP[i % 6] + (band ? (band % 2 ? 0.035 : -0.035) : 0)));
  const h = H + HSTEP[i % 6] + (band ? (band % 2 ? 10 : -10) : 0);
  const s = Math.min(0.92, Math.max(0.36, S + (i % 3 === 0 ? 0.05 : i % 3 === 2 ? -0.06 : 0)));
  return hsl2hex(h, s, l);
};
{
  const byCo = new Map();
  for (const l of lines) { if (!byCo.has(l.co)) byCo.set(l.co, []); byCo.get(l.co).push(l); }
  const coColor = new Map(COMPANIES.map(c => [c.key, c.color]));
  for (const [co, ls] of byCo) {
    if (KEEP_OWN_COLOR.has(co) || ls.length < 2) continue;
    const base = coColor.get(co) || ls[0].color;
    ls.forEach((l, i) => { l.color = familyTint(base, i, ls.length); });
  }
}

const body = `'use strict';
// 宁马双城 2027 既有线网：${COMPANIES.length} 家运营主体、${lines.length} 条线。
// 站序取自 OpenStreetMap 的 route 关系停车点顺序；站间线形在该线路自己的轨道 way 上寻路得到。
// 数据 © OpenStreetMap 贡献者（ODbL）。
// 同名同址的车站由引擎合并成一座（真实同站换乘）；不同公司各自设闸、站名不同的，就是两座车站，按公司协议换乘。
(function (CM) {
  CM.NJ_COMPANIES = ${JSON.stringify(osCompanies)};
  CM.NJ_CO_TIER = ${JSON.stringify(CO_TIER)};
  CM.NJ_LINES = ${JSON.stringify(lines)};
})(window.CM);
`;
await writeFile(OUT, body);

// ---------------- 报告 ----------------
report.sort((a, b) => a.spec.co.localeCompare(b.spec.co) || a.spec.name.localeCompare(b.spec.name));
for (const r of report) {
  console.log('  ' + r.spec.co.padEnd(11), r.spec.name.padEnd(13), String(r.n).padStart(3) + ' 站',
    (r.km.toFixed(1) + 'km').padStart(8), ('max' + r.mx.toFixed(1)).padStart(9), ('折点' + r.wps).padStart(7), r.pair.padEnd(18),
    (r.missFrom ? ' from✗' : '') + (r.missTo ? ' to✗' : ''), r.src);
}
const totalSt = lines.reduce((a, l) => a + l.stations.length, 0);
console.log('线路', lines.length, '站次', totalSt, '公司', COMPANIES.length);
console.log('写入', OUT, (body.length / 1024).toFixed(0), 'KB');
