// 京阪神既有铁路（2010 年 4 月）：把 OSM 数据变成游戏线网。
//
// 数据来源：OpenStreetMap（© OpenStreetMap 贡献者，ODbL）
//   line-rels.json   每条营业线对应的 route 关系（站序的权威来源）
//   relgeometry.json 这些关系的停车点坐标与成员 way 折线
//   ways-geom.json   bbox 内带线名的铁路 way（线形的来源）
//   stations2.json   bbox 内 railway=station|halt|tram_stop 的车站点（站名与站心）
//
// 做法：站序取 route 关系的停车点顺序（没有关系的线路用同一线名 way 上的车站点投影排序）；
//      相邻两站之间的线形，在该线路自己的 way 组成的轨道图上寻路得到——所以线形是真实轨道，不会串到并行的别家线路上。
// 输出 js/data_os_lines.js：CM.OS_LINES = [{ co, name, color, type, loop, stations, branches }]
import { readFile as readF, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { COMPANIES, CO_TIER, LINES } from './os-lines-2010.mjs';
import { toZH } from './os-zh.mjs';

const CACHE = process.env.CM_OSDATA || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os/osdata';
const OUT = process.env.CM_OUT || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js';

const B = { s: 34.15, w: 134.95, n: 35.15, e: 136.00 };
const W = 384, H = 444;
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
function deLoop(path) {
  const out = path.slice();
  for (let pass = 0; pass < 3; pass++) {
    let cut = false;
    for (let i = 0; i < out.length && !cut; i++) {
      for (let j = i - 2; j >= 0; j--) {
        if (D(out[i], out[j]) > 0.1) continue;                 // 25 m 内算回到同一点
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

function stationsFromRelation(rel) {
  const raw = (rel.stops || []).filter(x => x[2] === 'stop');
  const use = raw.length ? raw : (rel.stops || []).filter(x => x[2] === 'platform');
  const order = [];
  for (const s of use) {
    const p = P(s[0], s[1]);
    const nm = nameAt(p, 0.22) || nameAt(p, 0.6) || nameAt(p, 0.95);
    if (!nm) continue;
    const last = order[order.length - 1];
    if (last && last.name === nm.name) continue;
    order.push({ name: nm.name, x: nm.x, y: nm.y });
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
function stitchWays(pool) {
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
        if (D(p, q) > 0.12 || d < GO) continue;
        const c = mk();
        chains.splice(Math.max(i, j), 1); chains.splice(Math.min(i, j), 1, c);
        merged = true; break;
      }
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
  if (!list.length) for (const id of relMap[spec.co + '|' + spec.name] || []) {
    const rel = relGeom[id]; if (!rel) continue;
    const got = stationsFromRelation(rel);
    if (got.length >= 2) { list = got; src = 'rel#' + id; break; }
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

  // 相邻两站之间在该线路的轨道图上寻路，抽稀成折点。
  // 图里除线名 way 外还并入这条线自己的 route 关系成员 way：关系成员是真实轨道，
  // 线名 way 常有断口/只覆盖一段，仅靠线名寻路会失败，失败就退化成两站之间的直线弦。
  const relIds = relMap[spec.co + '|' + spec.name] || [];
  const g = graphOf(spec.ways, relIds);

  // 参考折线：优先用 route 关系的成员 way（成员顺序就是列车走向，几何是真实轨道）；
  // 没有关系的线，用该线线名 way 按方向延续拼出来的折线（拼接时拒绝掉头，不会拼成一去一回）。
  let chain = null, arc = null;
  {
    const relChains = [], wayChains = [];
    for (const id of relIds) {
      const rel = relGeom[id]; if (!rel) continue;
      const c = memberChain(rel);
      if (c.length > 2) relChains.push(deLoop(c));
    }
    const pool = [];
    for (const nm of spec.ways) for (const pts of byName.get(nm) || []) pool.push(pts);
    if (pool.length) for (const c0 of stitchWays(pool).slice(0, 4)) { if (c0.length <= 2) continue; const c = deLoop(c0); if (c.length > 2) wayChains.push(c); }

    const measure = (c) => {
      const ix = segIndex(c), ar = arcOf(c);
      const pos = sts.map(s => { const h = project(c, ix, [s.x, s.y], 0.3); return h ? ar[h.i] + ((ar[h.i + 1] != null ? ar[h.i + 1] - ar[h.i] : 0) * h.t) : null; });
      let up = 0, down = 0;
      for (let i = 1; i < pos.length; i++) { if (pos[i] == null || pos[i - 1] == null) continue; if (pos[i] > pos[i - 1]) up++; else down++; }
      return { ix, ar, pos, ok: up >= down };
    };
    const want = Math.max(2, Math.ceil(sts.length * 0.7));
    const pick = (c0) => {
      let best = null;
      for (const c of [c0, c0.slice().reverse()]) {
        const m = measure(c);
        if (!m.ok) continue;
        const placed = m.pos.filter(x => x != null).length;
        const score = placed * 1000 + chainLen(c);
        if (!best || score > best.score) best = { chain: c, arc: m, score, placed };
      }
      return best && best.placed >= want ? best : null;
    };
    // 关系折线优先：成员 way 有顺序，线形最干净
    let hit = null;
    for (const c of relChains) { const b = pick(c); if (b && (!hit || b.score > hit.score)) hit = b; }
    if (!hit) for (const c of wayChains) { const b = pick(c); if (b && (!hit || b.score > hit.score)) hit = b; }
    if (hit) { chain = hit.chain; arc = hit.arc; }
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

  const out = [], gaps = [];
  const stat = { null: 0, far: 0, ok: 0, chain: 0 };
  for (let k = 0; k < sts.length; k++) {
    const s = sts[k], prev = sts[k - 1];
    let wps = null;
    if (prev) {
      const straight = D([prev.x, prev.y], [s.x, s.y]);
      let pts = null;
      if (chain && arc.pos[k] != null && arc.pos[k - 1] != null && arc.pos[k] > arc.pos[k - 1]) {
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
        // 端点钉在两座车站上；整条线已经统一平滑过的，只做去重，不再二次圆角（否则站台处又会出折角）
        let q = [[prev.x, prev.y]].concat(pts, [[s.x, s.y]]);
        q = deSpike(dedupe(q, 0.02));
        q = deLoop(q);
        q = simplify(q, 0.05);                     // 11 m：丢掉 OSM 节点的微小抖动
        q = chaikin(q, 2);                         // 圆角，铁路不会是折线
        q = simplify(q, 0.014);                    // 圆角后再抽稀，压住点数
        q = deSpike(dedupe(q, 0.015));
        if (q.length >= 2) wps = q.map(p => [round2(p[0]), round2(p[1])]);
      }
      gaps.push(straight / KM);
    }
    out.push([toZH(s.name), round2(s.x), round2(s.y), 'M', 2010, spec.type, wps && wps.length >= 2 ? wps : undefined]);
  }
  let km = 0, mx = 0, pair = '';
  for (let k = 1; k < sts.length; k++) {
    const d = gaps[k - 1]; km += d;
    if (d > mx) { mx = d; pair = sts[k - 1].name + '→' + sts[k].name; }
  }
  if (process.env.CM_STAT) console.log('  →', JSON.stringify(stat), 'wps', out.filter(s => s[6]).length, '/', out.length);
  report.push({ spec, n: out.length, km, mx, pair, missFrom, missTo, src, wps: out.filter(s => s[6]).length });
  lines.push({ co: spec.co, name: spec.name, color: spec.color, type: spec.type, loop: !!spec.loop, stations: out, branches: [] });
}

// 站点等级：剧本点名的大站、三条以上线路共用的站 = L
const useCount = new Map();
for (const s of lines.flatMap(l => l.stations)) useCount.set(s[0], (useCount.get(s[0]) || 0) + 1);
lines.forEach((l, i) => {
  const big = new Set((LINES[i].big || []).map(toZH));
  for (const s of l.stations) if (big.has(s[0]) || (useCount.get(s[0]) || 0) >= 3) s[3] = 'L';
});

// ---------------- 输出 ----------------
const body = `'use strict';
// 京阪神既有铁路（2010 年 4 月）：${COMPANIES.length} 家运营主体、${lines.length} 条线。
// 站序取自 OpenStreetMap 的 route 关系停车点顺序；站间线形在该线路自己的轨道 way 上寻路得到。
// 数据 © OpenStreetMap 贡献者（ODbL）。
// 同名同址的车站由引擎合并成一座（真实同站换乘）；不同公司各自设闸、站名不同的，就是两座车站，按公司协议换乘。
(function (CM) {
  CM.OS_COMPANIES = ${JSON.stringify(COMPANIES.map(c => Object.assign({ kind: 'existing' }, c)))};
  CM.OS_CO_TIER = ${JSON.stringify(CO_TIER)};
  CM.OS_LINES = ${JSON.stringify(lines)};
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
