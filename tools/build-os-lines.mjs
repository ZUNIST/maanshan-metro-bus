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
const keyOf = (p) => Math.round(p[0] * 200) + ',' + Math.round(p[1] * 200);   // 5 m 网格

const graphCache = new Map();
function graphOf(names) {
  const k = names.slice().sort().join('|');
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
  const g = { adj, pos };
  graphCache.set(k, g);
  return g;
}
const nearNode = (g, p, r) => {
  let best = null, bd = r;
  const k0 = Math.round(p[0] * 200), l0 = Math.round(p[1] * 200), R = Math.ceil(r * 200);
  for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) {
    const key = (k0 + dx) + ',' + (l0 + dy);
    const q = g.pos.get(key); if (!q) continue;
    const d = D(q, p);
    if (d < bd) { bd = d; best = key; }
  }
  return best;
};
const heapPush = (h, it) => { h.push(it); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; const t = h[p]; h[p] = h[i]; h[i] = t; i = p; } };
const heapPop = (h) => {
  const top = h[0], last = h.pop();
  if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; const t = h[m]; h[m] = h[i]; h[i] = t; i = m; } }
  return top;
};
function route(g, from, to) {                       // A*：起点终点都是图节点
  if (!from || !to) return null;
  if (from === to) return [g.pos.get(from)];
  const goal = g.pos.get(to);
  const hf = (k) => { const n = g.pos.get(k); return Math.hypot(n[0] - goal[0], n[1] - goal[1]); };
  const open = [[hf(from), 0, from]], best = new Map([[from, 0]]), came = new Map();
  let iter = 0;
  while (open.length && iter++ < 40000) {
    const [, cost, cur] = heapPop(open);
    if (cur === to) { const p = [to]; let c = to; while (came.has(c)) { c = came.get(c); p.unshift(c); } return p.map(k => g.pos.get(k)); }
    if (cost > (best.get(cur) ?? Infinity)) continue;
    for (const [nk, nd] of g.adj.get(cur) || []) {
      const nc = cost + nd;
      const prev = best.get(nk);
      if (prev != null && prev <= nc) continue;
      best.set(nk, nc); came.set(nk, cur); heapPush(open, [nc + hf(nk), nc, nk]);
    }
  }
  return null;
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
  // 端点搭桥：被路口切开的几段接回去（30 m 内）
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < chains.length && !merged; i++) for (let j = 0; j < chains.length && !merged; j++) {
      if (i === j) continue;
      const A = chains[i], B = chains[j];
      const opts = [[A[A.length - 1], B[0], () => A.concat(B.slice(1))],
        [A[A.length - 1], B[B.length - 1], () => A.concat(B.slice(0, -1).reverse())],
        [A[0], B[B.length - 1], () => B.concat(A.slice(1))],
        [A[0], B[0], () => B.slice().reverse().concat(A.slice(1))]];
      for (const [p, q, mk] of opts) {
        if (D(p, q) > 0.12) continue;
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

  // 相邻两站之间在该线路的轨道图上寻路，抽稀成折点
  const g = graphOf(spec.ways);
  const out = [], gaps = [];
  for (let k = 0; k < sts.length; k++) {
    const s = sts[k], prev = sts[k - 1];
    let wps = null;
    if (prev) {
      const a = nearNode(g, [prev.x, prev.y], 0.6), b = nearNode(g, [s.x, s.y], 0.6);
      let path = a && b ? route(g, a, b) : null;
      const straight = D([prev.x, prev.y], [s.x, s.y]);
      if (path && path.length > 2) {
        let len = 0; for (let j = 1; j < path.length; j++) len += D(path[j - 1], path[j]);
        if (len > straight * 2.6 + 8) path = null;                 // 绕太远：多半串到别的线上了
      }
      if (path && path.length > 2) {
        const sp = simplify(path, 0.02);
        if (sp.length >= 2) wps = sp.map(p => [round2(p[0]), round2(p[1])]);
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
