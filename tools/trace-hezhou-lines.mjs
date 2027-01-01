'use strict';
// 自动采样 geo_hezhou.js 中的真实铁路（G.rail）与真实道路（G.roads）中心线，
// 结合 data_hx2027.js 核验的宁和线坐标与和州 18 镇精确外边界多边形，生成：
//   1) 和州捷运 1 号线（宁和线走线 + 南延姥桥/白桥/沈巷；北端严格止于乌江镇—浦口区边界「乌江口岸」）
//   2) 和州捷运 2 号线（取消昭关，环峰西延经清溪；西端严格止于清溪镇—巢湖市边界「清溪口岸」）
//   3) 和州通江铁路（严格沿 G.rail['巢采铁路']；西端严格止于和州—巢湖市边界「往中共」，东端至采石「往民国本土」）
//   4) 同步更新 data_hezhou.js 中全部 customs.gates 与 facilities，确保全部边界口岸严格紧贴和州外边界。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(root, 'city-and-metro-bus');

const s = { window: { CM: {} } };
vm.createContext(s);
vm.runInContext(fs.readFileSync(path.join(APP, 'js/geo_hezhou.js'), 'utf8'), s);
const GH = s.window.CM.GEOS.hezhou;
const PHZ = GH.proj;

const ll = (lat, lon) => [+((lon - PHZ.lon0) * PHZ.kx).toFixed(2), +((PHZ.lat0 - lat) * PHZ.ky).toFixed(2)];
const toLL = (x, y) => [+(PHZ.lat0 - y / PHZ.ky).toFixed(5), +(PHZ.lon0 + x / PHZ.kx).toFixed(5)];
const r2 = (x) => +Number(x).toFixed(2);

function decPts(str, from = 0) {
  const out = []; let i = from, x = 0, y = 0;
  while (i < str.length) {
    let r = 0, sh = 0, b;
    do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    x += (r & 1) ? ~(r >> 1) : (r >> 1);
    r = 0; sh = 0;
    do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    y += (r & 1) ? ~(r >> 1) : (r >> 1);
    out.push(x / 64, y / 64);
  }
  return out;
}

// ---------- 0. 提取和州 18 镇多边形并集与精确外边界 ----------
const HEZHOU_TOWNS = new Set([
  '历阳镇', '西埠镇',
  '姥桥镇', '白桥镇', '功桥镇', '沈巷镇',
  '乌江镇', '香泉镇', '石杨镇', '善厚镇',
  '环峰镇', '昭关镇', '仙踪镇', '清溪镇',
  '林头镇', '铜闸镇', '运漕镇', '陶厂镇',
]);

function pointInRing(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

const townPolys = [];
for (const row of (GH.admin || [])) {
  if (row[0] !== 8) continue;
  const nm = GH.names[row[1]] || '';
  if (!HEZHOU_TOWNS.has(nm)) continue;
  for (const seg of row.slice(2)) {
    if (seg[0] === 'i') continue;
    const pts = decPts(seg, 1);
    if (pts.length < 6) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < x0) x0 = pts[i]; if (pts[i] > x1) x1 = pts[i];
      if (pts[i + 1] < y0) y0 = pts[i + 1]; if (pts[i + 1] > y1) y1 = pts[i + 1];
    }
    townPolys.push({ nm, pts, x0, y0, x1, y1 });
  }
}

function inHezhou(x, y) {
  for (let i = 0; i < townPolys.length; i++) {
    const tp = townPolys[i];
    if (x < tp.x0 || x > tp.x1 || y < tp.y0 || y > tp.y1) continue;
    if (pointInRing(x, y, tp.pts)) return true;
  }
  return false;
}

// 仅保留「一侧在和州内、一侧在和州外」的真正外边界线段
const outerSegs = [];
for (const tp of townPolys) {
  const pts = tp.pts;
  for (let i = 0; i < pts.length; i += 2) {
    const j = (i + 2) % pts.length;
    const x0 = pts[i], y0 = pts[i + 1], x1 = pts[j], y1 = pts[j + 1];
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    if (segLen < 1e-4) continue;
    const nSub = Math.max(1, Math.ceil(segLen / 0.8));
    const nx = -(y1 - y0) / segLen, ny = (x1 - x0) / segLen;
    for (let k = 0; k < nSub; k++) {
      const t0 = k / nSub, t1 = (k + 1) / nSub;
      const ax = x0 + (x1 - x0) * t0, ay = y0 + (y1 - y0) * t0;
      const bx = x0 + (x1 - x0) * t1, by = y0 + (y1 - y0) * t1;
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
      const inL = inHezhou(mx + nx * 0.18, my + ny * 0.18);
      const inR = inHezhou(mx - nx * 0.18, my - ny * 0.18);
      if (inL !== inR) outerSegs.push([ax, ay, bx, by, tp.nm]);
    }
  }
}

function nearestOuterPoint(x, y) {
  let bestD = Infinity, bx = x, by = y, seg = null;
  for (let i = 0; i < outerSegs.length; i++) {
    const s = outerSegs[i];
    const dx = s[2] - s[0], dy = s[3] - s[1];
    const l2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / l2));
    const px = s[0] + dx * t, py = s[1] + dy * t;
    const d = Math.hypot(x - px, y - py);
    if (d < bestD) { bestD = d; bx = px; by = py; seg = s; }
  }
  return { x: bx, y: by, dist: bestD, seg };
}

// 从境内起点沿给定方向向量步进到精确外边界（微缩 0.04 格至内侧）
function rayToOuterBorder(x, y, dirX, dirY, maxDist = 45) {
  const L = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / L, uy = dirY / L;
  if (!inHezhou(x, y)) return snapToOuterBorder(x, y);
  let prevIn = 0;
  for (let d = 0.25; d <= maxDist; d += 0.25) {
    if (!inHezhou(x + ux * d, y + uy * d)) {
      let lo = prevIn, hi = d;
      for (let it = 0; it < 26; it++) {
        const mid = (lo + hi) * 0.5;
        if (inHezhou(x + ux * mid, y + uy * mid)) lo = mid; else hi = mid;
      }
      const dist = Math.max(0, lo - 0.04);
      return [r2(x + ux * dist), r2(y + uy * dist)];
    }
    prevIn = d;
  }
  return snapToOuterBorder(x + ux * maxDist, y + uy * maxDist);
}

// 将点吸附至和州外边界（优先紧贴外边界内侧 0.04 格）
function snapToOuterBorder(x, y) {
  const hit = nearestOuterPoint(x, y);
  const s = hit.seg;
  const sl = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
  const nx = -(s[3] - s[1]) / sl, ny = (s[2] - s[0]) / sl;
  const pA = [hit.x + nx * 0.05, hit.y + ny * 0.05];
  const pB = [hit.x - nx * 0.05, hit.y - ny * 0.05];
  if (inHezhou(pA[0], pA[1])) return [r2(pA[0]), r2(pA[1])];
  if (inHezhou(pB[0], pB[1])) return [r2(pB[0]), r2(pB[1])];
  return [r2(hit.x), r2(hit.y)];
}

// 给定从和州内部向外走的折线，在首次出境处做 24 次二分精确裁切，微缩 0.04 格留在境内
function clipPolylineToHezhou(pts) {
  if (!pts || !pts.length) return { pts: [], hit: false, end: null };
  const out = [];
  if (!inHezhou(pts[0][0], pts[0][1])) {
    const p = snapToOuterBorder(pts[0][0], pts[0][1]);
    return { pts: [p], hit: true, end: p };
  }
  out.push([r2(pts[0][0]), r2(pts[0][1])]);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (inHezhou(b[0], b[1])) {
      // 细分检查避免穿过极窄境外凹角
      const segL = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(segL / 0.4));
      let crossed = false;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const qx = a[0] + (b[0] - a[0]) * t, qy = a[1] + (b[1] - a[1]) * t;
        if (!inHezhou(qx, qy)) {
          let lo = (k - 1) / steps, hi = t;
          for (let it = 0; it < 24; it++) {
            const m = (lo + hi) * 0.5;
            if (inHezhou(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m)) lo = m; else hi = m;
          }
          const back = Math.min(lo, 0.04 / (segL || 1));
          const p = [r2(a[0] + (b[0] - a[0]) * Math.max(0, lo - back)), r2(a[1] + (b[1] - a[1]) * Math.max(0, lo - back))];
          out.push(p);
          return { pts: out, hit: true, end: p };
        }
      }
      if (!crossed) out.push([r2(b[0]), r2(b[1])]);
    } else {
      const segL = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let lo = 0, hi = 1;
      for (let it = 0; it < 24; it++) {
        const m = (lo + hi) * 0.5;
        if (inHezhou(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m)) lo = m; else hi = m;
      }
      const back = Math.min(lo, 0.04 / segL);
      const p = [r2(a[0] + (b[0] - a[0]) * Math.max(0, lo - back)), r2(a[1] + (b[1] - a[1]) * Math.max(0, lo - back))];
      out.push(p);
      return { pts: out, hit: true, end: p };
    }
  }
  return { pts: out, hit: false, end: out[out.length - 1] };
}

function dpOpen(pts, eps) {
  const n = pts.length;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

class Graph {
  constructor(snapScale = 2) {
    this.scale = snapScale;
    this.nodes = [];
    this.nodeMap = new Map();
    this.adj = [];
  }
  node(x, y) {
    const key = `${Math.round(x * this.scale)},${Math.round(y * this.scale)}`;
    let id = this.nodeMap.get(key);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodeMap.set(key, id);
      this.nodes.push([x, y]);
      this.adj.push([]);
    }
    return id;
  }
  addEdge(a, b, w) {
    if (a === b) return;
    this.adj[a].push([b, w]);
    this.adj[b].push([a, w]);
  }
  addPolyline(pts, costMul = 1) {
    for (let i = 2; i < pts.length; i += 2) {
      const x0 = pts[i - 2], y0 = pts[i - 1], x1 = pts[i], y1 = pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-4) continue;
      this.addEdge(this.node(x0, y0), this.node(x1, y1), len * costMul);
    }
  }
  bridgeGaps(maxDist = 2.0, penalty = 1.6) {
    const cell = new Map(), cs = 1 / maxDist;
    for (let i = 0; i < this.nodes.length; i++) {
      const [x, y] = this.nodes[i];
      const k = `${Math.floor(x * cs)},${Math.floor(y * cs)}`;
      if (!cell.has(k)) cell.set(k, []);
      cell.get(k).push(i);
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const [x, y] = this.nodes[i];
      if (this.adj[i].length > 1) continue;
      const cx = Math.floor(x * cs), cy = Math.floor(y * cs);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const arr = cell.get(`${cx + dx},${cy + dy}`);
          if (!arr) continue;
          for (const j of arr) {
            if (j <= i) continue;
            const d = Math.hypot(this.nodes[j][0] - x, this.nodes[j][1] - y);
            if (d > 0 && d <= maxDist) this.addEdge(i, j, d * penalty);
          }
        }
      }
    }
  }
  nearest(x, y) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const d = Math.hypot(this.nodes[i][0] - x, this.nodes[i][1] - y);
      if (d < bd) { bd = d; best = i; }
    }
    return { id: best, dist: bd, pt: this.nodes[best] };
  }
  shortest(src, dst) {
    const n = this.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const vis = new Uint8Array(n);
    if (src < 0 || dst < 0 || !this.adj[src] || !this.adj[dst]) return null;
    dist[src] = 0;
    const heap = [[0, src]];
    const push = (d, u) => {
      heap.push([d, u]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        while (true) {
          let l = i * 2 + 1, r = l + 1, m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const item = pop();
      if (!item) break;
      const [d, u] = item;
      if (vis[u] || !this.adj[u]) continue;
      vis[u] = 1;
      if (u === dst) break;
      for (const [v, w] of this.adj[u]) {
        const nd = d + w;
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push(nd, v); }
      }
    }
    if (!Number.isFinite(dist[dst])) return null;
    const out = [];
    for (let cur = dst; cur !== -1; cur = prev[cur]) out.push(this.nodes[cur]);
    out.reverse();
    return out;
  }
}

const railCC = new Graph(4);
for (const r of GH.rail) if ((GH.names[r[0]] || '') === '巢采铁路') railCC.addPolyline(decPts(r[2]), 1.0);
railCC.bridgeGaps(2.6, 1.5);

const roadG = new Graph(2);
for (const r of GH.roads) {
  if (r[1] === 4) continue;
  const mul = r[1] === 3 ? 0.78 : (r[1] === 2 ? 0.92 : 1.15);
  roadG.addPolyline(decPts(r[3]), mul);
}
roadG.bridgeGaps(1.4, 2.2);

function simplifyBends(raw, eps = 0.25, maxBends = 18) {
  if (!raw || raw.length < 3) return [];
  let inner = dpOpen(raw, eps).slice(1, -1);
  if (inner.length > maxBends) {
    const step = inner.length / maxBends;
    inner = Array.from({ length: maxBends }, (_, i) => inner[Math.floor(i * step)]);
  }
  return inner.map(p => [r2(p[0]), r2(p[1])]);
}

function traceBends(g, aXY, bXY, eps = 0.25, maxBends = 18) {
  const na = g.nearest(aXY[0], aXY[1]), nb = g.nearest(bXY[0], bXY[1]);
  const raw = g.shortest(na.id, nb.id);
  return simplifyBends(raw, eps, maxBends);
}

const stXY = (name, pt, size, yr, type, bends, spanType) =>
  [name, r2(pt[0]), r2(pt[1]), size, yr, type || null, bends || [], spanType || null];

// hx 核验坐标 → hezhou 格网
const PHX = { lon0: 117.94, lat0: 32.046648648649, kx: 378.8, ky: 444 };
const hxToHz = (x, y) => ll(PHX.lat0 - y / PHX.ky, PHX.lon0 + x / PHX.kx);
const hxToHzLL = (x, y) => [PHX.lat0 - y / PHX.ky, PHX.lon0 + x / PHX.kx];

console.log(`Loaded ${townPolys.length} Hezhou town polygons, ${outerSegs.length} outer border segments`);

// ---------- 1. 和州捷运 1 号线（天门港北 → 天门港；北端严格止于乌江镇—浦口区边界「乌江口岸」） ----------
const tmgLL = hxToHzLL(149.0, 199.3);
const tmgXY = ll(...tmgLL);
const lqXY = ll(31.6019, 118.3039);
const bqXY = ll(31.5355, 118.3086);
const sxXY = ll(31.4625, 118.2260);

const l1_1985 = [
  stXY('文昌北路', hxToHz(162.0, 127.0), 'M', 1984.9, 'elevated'),
  stXY('海峰路',   hxToHz(160.6, 136.1), 'M', 1984.9, 'elevated', [hxToHz(161.2, 131.0)]),
  stXY('历阳',     hxToHz(159.5, 143.4), 'L', 1984.9, 'underground', [hxToHz(159.9, 140.0)]),
  stXY('龙潭路',   hxToHz(157.0, 150.8), 'M', 1984.9, 'elevated', [hxToHz(158.7, 146.4)]),
  stXY('太阳河',   hxToHz(157.0, 162.0), 'S', 1984.9, 'elevated', [hxToHz(156.7, 155.0)]),
  stXY('天门港北', hxToHz(154.1, 172.1), 'M', 1984.9, 'elevated', [hxToHz(155.6, 168.0)]),
  stXY('天门港',   tmgXY,                'L', 1984.9, 'elevated', [
    hxToHz(155.9, 172.1), hxToHz(155.0, 177.0), hxToHz(154.7, 185.1),
    hxToHz(153.3, 188.4), hxToHz(152.5, 190.4), hxToHz(150.9, 196.6), hxToHz(149.8, 199.6),
  ]),
];

// 北端裁切：从境内「霸王祠」沿宁和线/浦乌公路向北到原越界点 hxToHz(205.5, 73.5)
const bwcXY = hxToHz(194.8, 95.4);
const wjRawOut = [bwcXY, hxToHz(200.6, 88.6), hxToHz(200.0, 79.0), hxToHz(205.5, 73.5)];
const wjClip = clipPolylineToHezhou(wjRawOut);
if (!wjClip.hit) throw new Error('Line 1 north clip did not hit Hezhou outer border!');
const wjBorder = wjClip.end;

// 乌江镇境内站取乌江镇中心附近且确保在境内
let wjTownXY = ll(31.849, 118.453);
if (!inHezhou(wjTownXY[0], wjTownXY[1])) wjTownXY = [r2((bwcXY[0] + wjBorder[0]) * 0.5), r2((bwcXY[1] + wjBorder[1]) * 0.5)];
// 确认 乌江口岸 → 乌江 的折点全部在境内（从境内 乌江 向北走到 wjBorder 再反转）
const wjToBorderClip = clipPolylineToHezhou([wjTownXY, wjBorder]);
const wjToBorderBends = wjToBorderClip.pts.slice(1, -1).reverse();

const l1_2026 = [
  stXY('乌江口岸', wjBorder,             'L', 1996, 'elevated'),
  stXY('乌江',     wjTownXY,             'L', 1996, 'elevated', wjToBorderBends),
  stXY('霸王祠',   bwcXY,                'M', 1994, 'elevated', traceBends(roadG, wjTownXY, bwcXY, 0.28, 10).filter(p => inHezhou(p[0], p[1]))),
  stXY('宋桥',     hxToHz(184.0, 109.0), 'S', 1994, 'elevated', [hxToHz(190.0, 102.0)]),
  stXY('文昌北路', hxToHz(162.0, 127.0), 'M', 1985, 'elevated', [hxToHz(174.0, 116.0), hxToHz(167.0, 121.0)]),
  stXY('海峰路',   hxToHz(160.6, 136.1), 'M', 1985, 'elevated', [hxToHz(161.2, 131.0)]),
  stXY('历阳',     hxToHz(159.5, 143.4), 'XL', 1985, 'underground', [hxToHz(159.9, 140.0)]),
  stXY('龙潭路',   hxToHz(157.0, 150.8), 'M', 1985, 'elevated', [hxToHz(158.7, 146.4)]),
  stXY('太阳河',   hxToHz(157.0, 162.0), 'S', 1985, 'elevated', [hxToHz(156.7, 155.0)]),
  stXY('天门港北', hxToHz(154.1, 172.1), 'M', 1985, 'elevated', [hxToHz(155.6, 168.0)]),
  stXY('天门港',   tmgXY,                'XL', 1985, 'elevated', [
    hxToHz(155.9, 172.1), hxToHz(155.0, 177.0), hxToHz(154.7, 185.1),
    hxToHz(153.3, 188.4), hxToHz(152.5, 190.4), hxToHz(150.9, 196.6), hxToHz(149.8, 199.6),
  ]),
  stXY('白桥',     bqXY, 'M', 2012, 'elevated', traceBends(roadG, tmgXY, bqXY, 0.25, 18).filter(p => inHezhou(p[0], p[1]))),
  stXY('沈巷',     sxXY, 'L', 2014, 'elevated', traceBends(roadG, bqXY, sxXY, 0.25, 18).filter(p => inHezhou(p[0], p[1]))),
];

// ---------- 2. 和州捷运 2 号线（取消昭关，环峰直接向西经清溪；西端严格止于清溪镇—巢湖市边界「清溪口岸」） ----------
const qxXY = ll(31.6560, 117.9960);
const qxWestTarget = ll(31.622, 117.915);
const qxNa = roadG.nearest(qxXY[0], qxXY[1]);
const qxNb = roadG.nearest(qxWestTarget[0], qxWestTarget[1]);
const qxRawOut = roadG.shortest(qxNa.id, qxNb.id) || [qxXY, qxWestTarget];
const qxClip = clipPolylineToHezhou([qxXY, ...qxRawOut]);
if (!qxClip.hit) throw new Error('Line 2 west clip did not hit Hezhou outer border!');
const qxBorder = qxClip.end;
const qxToBorderBends = simplifyBends(qxClip.pts, 0.26, 16).filter(p => inHezhou(p[0], p[1])).reverse();

const l2_pts = [
  ['清溪口岸', qxBorder,                  'M', 2008, 'elevated', []],
  ['清溪',     qxXY,                      'M', 2006, 'elevated', qxToBorderBends],
  ['环峰',     ll(31.7060, 118.0989),     'L', 2004, 'underground'],
  ['腰埠',     [141.08, 148.73],          'S', 2002, 'elevated'],
  ['西埠',     ll(31.7677, 118.2862),     'L', 2002, 'elevated'],
  ['历阳西路', ll(31.7128, 118.3387),     'M', 2000, 'underground'],
  ['历阳',     hxToHz(159.5, 143.4),      'XL', 2000, 'underground'],
  ['通江路',   ll(31.7120, 118.3820),     'L', 2000, 'underground'],
];
const l2_2026 = l2_pts.map((it, i) => {
  const bends = it[5] !== undefined ? it[5] : traceBends(roadG, l2_pts[i - 1][1], it[1], 0.26, 16).filter(p => inHezhou(p[0], p[1]));
  return stXY(it[0], it[1], it[2], it[3], it[4], bends);
});

// ---------- 3. 和州通江铁路（严格沿 G.rail['巢采铁路']；西端严格止于和州—巢湖市边界「往中共」） ----------
const snapCC = (lat, lon) => {
  const p = ll(lat, lon);
  const hit = railCC.nearest(p[0], p[1]);
  return { pt: hit.pt, dist: +hit.dist.toFixed(2) };
};
const tjWestRawTarget = snapCC(31.6202, 117.9182);
const tjHs            = snapCC(31.6573, 118.0935);
const tjEast          = snapCC(31.5944, 118.4986); // 采石东端接驳口：往民国本土
console.log('通江铁路 snap dists:', tjWestRawTarget.dist, tjHs.dist, tjEast.dist);

// 从境内「含山」沿 G.rail['巢采铁路'] 向西到原越界点 tjWestRawTarget，并在和州外边界处精确裁切
const hsToWestRaw = railCC.shortest(railCC.nearest(tjHs.pt[0], tjHs.pt[1]).id, railCC.nearest(tjWestRawTarget.pt[0], tjWestRawTarget.pt[1]).id);
if (!hsToWestRaw || hsToWestRaw.length < 2) throw new Error('Rail west shortest path failed');
const tjWestClip = clipPolylineToHezhou([tjHs.pt, ...hsToWestRaw]);
if (!tjWestClip.hit) throw new Error('Rail west clip did not hit Hezhou outer border!');
const tjWestBorder = tjWestClip.end;
const tjWestToHsBends = simplifyBends(tjWestClip.pts, 0.14, 24).filter(p => inHezhou(p[0], p[1])).reverse();
const tjHsToTmgBends = traceBends(railCC, tjHs.pt, tmgXY, 0.14, 24).filter(p => inHezhou(p[0], p[1]));
const tjTmgToEastBends = traceBends(railCC, tmgXY, tjEast.pt, 0.14, 24);

const l3_tj_2026 = [
  stXY('往中共',     tjWestBorder, 'L', 2022, 'elevated'),
  stXY('含山',       tjHs.pt,      'L', 2022, 'elevated', tjWestToHsBends),
  stXY('天门港',     tmgXY,        'XL', 2022, 'elevated', tjHsToTmgBends),
  stXY('往民国本土', tjEast.pt,    'L', 2022, 'elevated', tjTmgToEastBends),
];

// ---------- 4. 北/西向口岸严格吸附至和州精确外边界；天门山口岸为西梁山江岸渡口 ----------
const cpShiyang  = rayToOuterBorder(...ll(31.944, 118.280), 0, -1, 25);
const cpZhaoguan = rayToOuterBorder(...ll(31.812, 118.071), -0.6, -0.8, 25);
const cpYuncao   = rayToOuterBorder(...ll(31.423, 118.076), -0.7, 0.7, 25);
const cpCaishi   = rayToOuterBorder(...ll(31.682, 118.390), 1, 0, 25);
const cpTianmen  = rayToOuterBorder(...tmgXY, 1, 0.1, 25);
// 天门山口岸（原西梁山渡口）：设于西梁山江岸渡口（陆地岸线），不随国境线漂到江心
const cpTianmenshan = [186.25, 254.20];

const borderCheck = [
  ['wjBorder', wjBorder],
  ['qxBorder', qxBorder],
  ['tjWestBorder', tjWestBorder],
  ['cpShiyang', cpShiyang],
  ['cpZhaoguan', cpZhaoguan],
  ['cpYuncao', cpYuncao],
  ['cpCaishi', cpCaishi],
  ['cpTianmen', cpTianmen],
  ['cpTianmenshan', cpTianmenshan],
];
for (const [nm, pt] of borderCheck) {
  const d = nearestOuterPoint(pt[0], pt[1]).dist;
  console.log(`  border ${nm.padEnd(14)} = [${pt[0]}, ${pt[1]}]  inHz=${inHezhou(pt[0], pt[1])}  dOuter=${d.toFixed(3)}`);
}
console.log(`l1_1985: ${l1_1985.length} st | l1_2026: ${l1_2026.length} st | l2_2026: ${l2_2026.length} st | l3_tj_2026: ${l3_tj_2026.length} st`);

// ---------- 写回 data_hezhou.js ----------
const d1Path = path.join(APP, 'js/data_hezhou.js');
let d1 = fs.readFileSync(d1Path, 'utf8');
d1 = d1.replace(/const line1Stations1985 = \[[\s\S]*?\];/, `const line1Stations1985 = ${JSON.stringify(l1_1985)};`);

const customsBlock = `  // ---------- 南北双口径海关（4A）：北/西向口岸落在和州外边界线上；天门山口岸在西梁山岸边 ----------
  const customs = {
    clearanceMin: 10,
    defaultZone: 'hz',
    companyZones: {
      hz_hmrt: 'hz',
      hz_tmport: 'hz',
      hz_wjexp: 'hz',
      roc_rail: 'roc',
      north_rail: 'north',
    },
    pairMin: {
      'hz-roc': 3,     // 民国江南本土特别关境：查验快、允许高频跨江通勤
      'hz-north': 10,  // 北方边界口岸：冷战边检，耗时较长
      'roc-north': 15, // 南北直转
    },
    gates: [
      { id: 'hz_cp_wujiang',  name: '乌江口岸（北向主口岸）', pair: ['hz', 'north'], at: ${JSON.stringify(wjBorder)}, open: 1950 },
      { id: 'hz_cp_shiyang',  name: '石杨北口岸',             pair: ['hz', 'north'], at: ${JSON.stringify(cpShiyang)}, open: 1954 },
      { id: 'hz_cp_zhaoguan', name: '昭关西口岸',             pair: ['hz', 'north'], at: ${JSON.stringify(cpZhaoguan)}, open: 1956 },
      { id: 'hz_cp_qxw',      name: '清溪口岸',               pair: ['hz', 'north'], at: ${JSON.stringify(qxBorder)}, open: 1958 },
      { id: 'hz_cp_cpc_west', name: '通江铁路西口岸',         pair: ['hz', 'north'], at: ${JSON.stringify(tjWestBorder)}, open: 1956 },
      { id: 'hz_cp_yuncao',   name: '运漕水运口岸',           pair: ['hz', 'north'], at: ${JSON.stringify(cpYuncao)}, open: 1952 },
      { id: 'hz_cp_caishi',   name: '历阳—采石越江口岸',      pair: ['hz', 'roc'],   at: ${JSON.stringify(cpCaishi)}, open: 1955 },
      { id: 'hz_cp_tianmen',  name: '天门港越江口岸',         pair: ['hz', 'roc'],   at: ${JSON.stringify(cpTianmen)}, open: 1968 },
      { id: 'hz_cp_xiliang',  name: '天门山口岸',         pair: ['hz', 'roc'],   at: ${JSON.stringify(cpTianmenshan)}, open: 1953 },
    ],
    note: '南北双口径通关：北侧/西侧与中华人民共和国接壤（含南京浦口与芜湖江北），口岸查验 10 分钟；东侧隔长江与中华民国江南本土（含江心洲）相望，口岸查验 3 分钟。北向/西向口岸均设在和州外边界线上，所有往中共线路严格止于边界；天门山口岸设在西梁山江岸渡口（不在江心）。',
  };`;

const rCus = /  \/\/ ---------- 南北双口径海关[\s\S]*?\n  \};/;
if (!rCus.test(d1)) throw new Error('customs block not found in data_hezhou.js');
d1 = d1.replace(rCus, customsBlock);

const facBlock = `  const facilities = [
    // 北/西边界接驳口（全部严格落在和州外边界线上；通往中共线路严格止于此处）
    { id: 'hz_ext_cpc_west', n: '往中共（西境）', label: '往中共', t: 'rail', ext: ['W', 35], gate: true, to: '中共', at: ${JSON.stringify(tjWestBorder)}, y0: [1956, 1], pax: [[1985, 1.4], [2005, 3.1], [2026, 4.5]] },
    { id: 'hz_ext_pukou',    n: '乌江口岸（往中共）', label: '往中共 · 乌江', t: 'rail', ext: ['NE', 14], gate: true, to: '中共', at: ${JSON.stringify(wjBorder)}, y0: [1950, 1], pax: [[1985, 2.2], [2005, 4.6], [2026, 6.2]] },
    { id: 'hz_ext_qxw',      n: '清溪口岸（往中共）', label: '往中共 · 清溪', t: 'rail', ext: ['W', 22], gate: true, to: '中共', at: ${JSON.stringify(qxBorder)}, y0: [1958, 1], pax: [[1985, 0.9], [2005, 2.0], [2026, 3.0]] },
    { id: 'hz_ext_shiyang',  n: '石杨口岸（往中共）', label: '往中共 · 石杨', t: 'rail', ext: ['N', 18], gate: true, to: '中共', at: ${JSON.stringify(cpShiyang)}, y0: [1954, 1], pax: [[1985, 1.0], [2005, 2.2], [2026, 3.0]] },
    { id: 'hz_ext_zhaoguan', n: '昭关口岸（往中共）', label: '往中共 · 昭关', t: 'rail', ext: ['NW', 18], gate: true, to: '中共', at: ${JSON.stringify(cpZhaoguan)}, y0: [1956, 1], pax: [[1985, 0.8], [2005, 1.6], [2026, 2.2]] },
    { id: 'hz_ext_yuncao',   n: '运漕口岸（往中共）', label: '往中共 · 运漕', t: 'rail', ext: ['SW', 16], gate: true, to: '中共', at: ${JSON.stringify(cpYuncao)}, y0: [1952, 1], pax: [[1985, 0.9], [2005, 1.8], [2026, 2.4]] },
    // 东/南跨江至中华民国本土接驳口
    { id: 'hz_ext_caishi',   n: '往民国本土（采石）', label: '往民国本土', t: 'rail', ext: ['E', 18], gate: true, to: '民国本土', at: ${JSON.stringify([r2(tjEast.pt[0]), r2(tjEast.pt[1])])}, y0: [1955, 1], pax: [[1985, 2.4], [2005, 5.2], [2026, 7.6]] },
    { id: 'hz_ext_wuhu',     n: '天门山口岸（往民国本土）', label: '往民国本土 · 天门山', t: 'rail', ext: ['SE', 14], gate: true, to: '民国本土', at: ${JSON.stringify(cpTianmenshan)}, y0: [1953, 1], pax: [[1985, 1.2], [2005, 2.8], [2026, 4.1]] },
    // 境内关键枢纽与设施
    { id: 'hz_cbd', n: '历阳外滩', t: 'cbd', at: ${JSON.stringify(ll(31.714, 118.384))}, y0: 1972, w: [[1985, 0.08], [2005, 0.14], [2026, 0.18]] },
    { id: 'hz_port', n: '天门港', t: 'cbd', at: ${JSON.stringify(tmgXY)}, y0: 1968, w: [[1985, 0.07], [2005, 0.12], [2026, 0.15]] },
    { id: 'hz_apt', n: '和州国际机场', t: 'air', at: ${JSON.stringify(ll(31.565, 118.352))}, y0: 1978, pax: [[1985, 1.6], [2005, 4.0], [2026, 6.8]] },
    { id: 'hz_xx_cbd', n: '环峰中心', t: 'shop', at: ${JSON.stringify(ll(31.706, 118.099))}, y0: 1980, w: 0.032 },
    { id: 'hz_sx_ind', n: '沈巷', t: 'shop', at: ${JSON.stringify(sxXY)}, y0: 1976, w: 0.028 },
    { id: 'hz_wj_dutyfree', n: '乌江', t: 'shop', at: ${JSON.stringify(wjTownXY)}, y0: 1982, w: 0.026 },
  ];`;

const rFac = /  const facilities = \[[\s\S]*?\n  \];/;
if (!rFac.test(d1)) throw new Error('facilities block not found in data_hezhou.js');
d1 = d1.replace(rFac, facBlock);
fs.writeFileSync(d1Path, d1, 'utf8');

// ---------- 写回 data_hezhou2026.js ----------
const d2Path = path.join(APP, 'js/data_hezhou2026.js');
let d2 = fs.readFileSync(d2Path, 'utf8');
const block = [
  `  d.baseRailHide = ['巢采铁路'];`,
  `  // 由 tools/trace-hezhou-lines.mjs 严格采样自真实铁路/道路中心线，并裁切于和州精确边界`,
  `  const l1 = ${JSON.stringify(l1_2026)};`,
  `  const l2 = ${JSON.stringify(l2_2026)};`,
  `  const l3 = ${JSON.stringify(l3_tj_2026)};`,
].join('\n');
const r2Re = /  d\.baseRailHide = \['巢采铁路'\];\r?\n  \/\/ 由 tools\/trace-hezhou-lines\.mjs[^\n]*\r?\n  const l1 = \[[\s\S]*?\];\r?\n  const l2 = \[[\s\S]*?\];\r?\n  const l3 = \[[\s\S]*?\];/;
if (!r2Re.test(d2)) throw new Error('lines block not found in data_hezhou2026.js');
d2 = d2.replace(r2Re, block);

const linesArr = `    lines: [
      { name: '和州捷运1号线', color: '#0f766e', coKey: 'hz_hmrt', type: 'elevated', year: 1985, stations: l1 },
      { name: '和州捷运2号线', color: '#d97706', coKey: 'hz_hmrt', type: 'underground', year: 2000, stations: l2 },
      { name: '和州通江铁路',  color: '#7c5a38', coKey: 'roc_rail', sys: 'hsr', speed: 250, type: 'elevated', year: 2022, stations: l3 },
    ],`;
const rArr = /    lines: \[[\s\S]*?\n    \],/;
if (!rArr.test(d2)) throw new Error('initialNetwork.lines block not found');
d2 = d2.replace(rArr, linesArr);
d2 = d2.replace(/2026 年既有 3 条骨干线路：[^']*/, '2026 年既有 3 条骨干线路：和州捷运 1 号线（乌江口岸—历阳—天门港—沈巷）、2 号线（清溪口岸—清溪—环峰—历阳）与和州通江铁路（往中共—含山—天门港—往民国本土）。');
d2 = d2.replace(/四线联网运行/g, '三线联网运行');
d2 = d2.replace(/和州捷运 和州捷运 1\/2 号线/g, '和州捷运 1/2 号线');
d2 = d2.replace(/郑蒲港/g, '天门港');

fs.writeFileSync(d2Path, d2, 'utf8');
console.log('[OK] Updated data_hezhou.js & data_hezhou2026.js: 天门港 renamed, all borders/portals snapped strictly');
