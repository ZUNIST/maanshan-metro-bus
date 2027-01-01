'use strict';
// 1) 根据 geo_hezhou.js 整理后的真实路网（排除封闭高速路 cls===4）生成放大版沿路建成区 centers；
// 2) 由 Geo.admin 18 镇边界追踪和州五大政区（历阳市、天门县、乌江县、小岘县、裕溪县）外轮廓，
//    生成 D.borders 虚线政区界，直接写入 city-and-metro-bus/js/data_hezhou.js。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const geoPath = path.join(root, 'city-and-metro-bus/js/geo_hezhou.js');
const dataPath = path.join(root, 'city-and-metro-bus/js/data_hezhou.js');

const s = { window: { CM: {} } };
vm.createContext(s);
vm.runInContext(fs.readFileSync(geoPath, 'utf8'), s);
const GH = s.window.CM.GEOS.hezhou;
const P = GH.proj;
const W = GH.w, H = GH.h;
const ll = (lat, lon) => [(lon - P.lon0) * P.kx, (P.lat0 - lat) * P.ky];

function decPts(str, from = 0) {
  const out = [];
  let i = from, x = 0, y = 0;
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

// ---------- 1. 栅格化整理后路网密度（排除 cls===4 纯高速） ----------
const rdLen = new Float32Array(W * H);
for (const row of (GH.roads || [])) {
  if (row[1] === 4) continue;
  const pts = decPts(row[3]);
  const mult = row[1] === 3 ? 1.25 : 1.0;
  for (let k = 2; k < pts.length; k += 2) {
    const x0 = pts[k - 2], y0 = pts[k - 1], x1 = pts[k], y1 = pts[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len * 3));
    for (let st = 0; st <= steps; st++) {
      const gx = Math.floor(x0 + (x1 - x0) * st / steps);
      const gy = Math.floor(y0 + (y1 - y0) * st / steps);
      if (gx >= 1 && gy >= 1 && gx < W - 1 && gy < H - 1) {
        rdLen[gy * W + gx] += (len / (steps + 1)) * mult;
      }
    }
  }
}
const rd1 = new Float32Array(W * H);
for (let y = 1; y < H - 1; y++) {
  for (let x = 1; x < W - 1; x++) {
    const c = y * W + x;
    rd1[c] = (rdLen[c] * 2 + rdLen[c - 1] + rdLen[c + 1] + rdLen[c - W] + rdLen[c + W]) / 6;
  }
}

// ---------- 2. 沿道路挑选城镇建成格（主城与卫星城全面做大） ----------
const usedCells = new Set();
const centers = [];
const summary = [];

function addRoadTown(name, lat, lon, maxRad, targetCells, popW, jobsW, coreRad) {
  const [cx, cy] = ll(lat, lon);
  const rCeil = Math.ceil(maxRad);
  const cands = [];
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    const gy = Math.floor(cy + dy);
    if (gy < 2 || gy >= H - 2) continue;
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const gx = Math.floor(cx + dx);
      if (gx < 2 || gx >= W - 2) continue;
      const d = Math.hypot(gx + 0.5 - cx, gy + 0.5 - cy);
      if (d > maxRad) continue;
      const idx = gy * W + gx;
      const rl = rdLen[idx], rnb = rd1[idx];
      if (rl < 0.05 && !(d <= (coreRad || 2.2) && rnb >= 0.09)) continue;
      const score = rl * 1.5 + rnb * 0.95 - (d / maxRad) * 1.05;
      cands.push({ gx, gy, d, score });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  let added = 0;
  for (let i = 0; i < cands.length && added < targetCells; i++) {
    const q = cands[i];
    const key = `${q.gx},${q.gy}`;
    if (usedCells.has(key)) continue;
    usedCells.add(key);
    const f = Math.max(0.42, 1 - 0.58 * (q.d / maxRad));
    centers.push({
      x: q.gx + 0.5,
      y: q.gy + 0.5,
      r: 0.09,
      pop: Math.round(popW * f),
      jobs: Math.round(jobsW * f),
    });
    added++;
  }
  summary.push({ name, target: targetCells, added });
}

// 主城组团（历阳、环峰适当增大，沿真实道路走廊饱满展开）
addRoadTown('历阳主城', 31.718, 118.356, 14.5, 260, 26000, 21000, 3.2);
addRoadTown('历阳外滩', 31.714, 118.384, 7.5, 70, 18000, 38000, 2.4);
addRoadTown('历阳北关', 31.756, 118.368, 8.5, 85, 16000, 11500, 2.4);
addRoadTown('天门港—姥桥', 31.600, 118.318, 11.0, 155, 22000, 28000, 2.6);
addRoadTown('天门北关', 31.656, 118.352, 7.0, 62, 14500, 13500, 2.0);
addRoadTown('小岘环峰', 31.706, 118.099, 13.5, 230, 20000, 17000, 3.0);

// 卫星城与次中心（同步全面放大，形成真正有体量的卫星城镇）
addRoadTown('乌江', 31.849, 118.453, 9.5, 120, 19000, 17500, 2.4);
addRoadTown('西埠', 31.768, 118.286, 8.8, 105, 17500, 11000, 2.2);
addRoadTown('沈巷', 31.463, 118.226, 9.0, 110, 15500, 18000, 2.2);
addRoadTown('运漕', 31.423, 118.076, 8.8, 105, 16500, 15000, 2.2);
addRoadTown('濮集', 31.788, 118.380, 8.2, 92, 16500, 12000, 2.2);
addRoadTown('林头', 31.546, 117.956, 8.0, 85, 13500, 14500, 2.0);
addRoadTown('白桥', 31.538, 118.312, 7.8, 78, 14000, 11000, 2.0);
addRoadTown('昭关', 31.812, 118.071, 7.6, 74, 12000, 10500, 2.0);
addRoadTown('功桥', 31.568, 118.188, 7.4, 70, 12000, 10500, 2.0);
addRoadTown('石杨', 31.944, 118.280, 7.4, 70, 11500, 8500, 2.0);
addRoadTown('铜闸', 31.487, 118.075, 7.4, 70, 11500, 10000, 2.0);
addRoadTown('香泉', 31.872, 118.312, 7.0, 64, 9500, 7200, 1.8);
addRoadTown('仙踪', 31.802, 118.002, 7.0, 64, 10500, 7500, 1.8);
addRoadTown('清溪', 31.656, 117.996, 7.0, 64, 10500, 8000, 1.8);
addRoadTown('陶厂', 31.593, 118.119, 7.0, 64, 11000, 8500, 1.8);
addRoadTown('善厚', 31.876, 118.155, 6.8, 60, 10000, 7000, 1.8);
addRoadTown('腰埠', 31.733, 118.228, 7.0, 60, 10500, 8000, 1.9);

// ---------- 3. 基于 GH.admin OSM 矢量多边形直接融并五大政区与国界（零锯齿、无重边、无斜穿飞线） ----------
const TOWN_TO_DIV = {
  历阳镇: 1, 西埠镇: 1,
  姥桥镇: 2, 白桥镇: 2, 功桥镇: 2, 沈巷镇: 2,
  乌江镇: 3, 香泉镇: 3, 石杨镇: 3, 善厚镇: 3,
  环峰镇: 4, 昭关镇: 4, 仙踪镇: 4, 清溪镇: 4,
  林头镇: 5, 铜闸镇: 5, 运漕镇: 5, 陶厂镇: 5,
};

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
  const divId = TOWN_TO_DIV[GH.names[row[1]] || ''];
  if (!divId) continue;
  for (const seg of row.slice(2)) {
    if (seg[0] === 'i') continue;
    const pts = decPts(seg, 1);
    if (pts.length < 6) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < x0) x0 = pts[i]; if (pts[i] > x1) x1 = pts[i];
      if (pts[i + 1] < y0) y0 = pts[i + 1]; if (pts[i + 1] > y1) y1 = pts[i + 1];
    }
    townPolys.push({ divId, pts, x0, y0, x1, y1 });
  }
}

function divAt(x, y) {
  for (let i = 0; i < townPolys.length; i++) {
    const tp = townPolys[i];
    if (x < tp.x0 || x > tp.x1 || y < tp.y0 || y > tp.y1) continue;
    if (pointInRing(x, y, tp.pts)) return tp.divId;
  }
  return 0;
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

// 分类保留矢量边界线段：丢弃同政区内部镇界，按唯一政区对分桶（绝不重复画双线）
const buckets = new Map();
const addSeg = (bucketKey, outer, ax, ay, bx, by) => {
  if (!buckets.has(bucketKey)) buckets.set(bucketKey, { outer, segs: [] });
  buckets.get(bucketKey).segs.push([ax, ay, bx, by]);
};

for (const tp of townPolys) {
  const pts = tp.pts;
  const lenPairs = pts.length;
  for (let i = 0; i < lenPairs; i += 2) {
    const j = (i + 2) % lenPairs;
    const x0 = pts[i], y0 = pts[i + 1], x1 = pts[j], y1 = pts[j + 1];
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    if (segLen < 1e-4) continue;
    const nSub = Math.max(1, Math.ceil(segLen / 0.8));
    const nx = -(y1 - y0) / segLen, ny = (x1 - x0) / segLen;
    for (let s = 0; s < nSub; s++) {
      const t0 = s / nSub, t1 = (s + 1) / nSub;
      const ax = x0 + (x1 - x0) * t0, ay = y0 + (y1 - y0) * t0;
      const bx = x0 + (x1 - x0) * t1, by = y0 + (y1 - y0) * t1;
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
      const dL = divAt(mx + nx * 0.22, my + ny * 0.22);
      const dR = divAt(mx - nx * 0.22, my - ny * 0.22);
      if (dL === dR) continue;
      if (dL > 0 && dR > 0) {
        const lo = Math.min(dL, dR), hi = Math.max(dL, dR);
        // 只保留编号较小一侧的矢量边，杜绝重边叠影；不画外围国境线
        if (tp.divId !== lo) continue;
        addSeg(`${lo}-${hi}`, false, ax, ay, bx, by);
      }
    }
  }
}

// 贪心拼接连续折线链（容差 0.14 格）
const borders = [];
for (const { outer, segs } of buckets.values()) {
  const used = new Uint8Array(segs.length);
  const grid = new Map();
  const cellOf = (x, y) => `${Math.round(x * 4)},${Math.round(y * 4)}`;
  const pushGrid = (x, y, idx) => {
    const k = cellOf(x, y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(idx);
  };
  for (let i = 0; i < segs.length; i++) {
    pushGrid(segs[i][0], segs[i][1], i);
    pushGrid(segs[i][2], segs[i][3], i);
  }
  const findNear = (x, y, maxD) => {
    const cx = Math.round(x * 4), cy = Math.round(y * 4);
    let best = -1, bestD = maxD, rev = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const arr = grid.get(`${cx + dx},${cy + dy}`);
        if (!arr) continue;
        for (const idx of arr) {
          if (used[idx]) continue;
          const sg = segs[idx];
          const d0 = Math.hypot(sg[0] - x, sg[1] - y);
          if (d0 < bestD) { bestD = d0; best = idx; rev = false; }
          const d1 = Math.hypot(sg[2] - x, sg[3] - y);
          if (d1 < bestD) { bestD = d1; best = idx; rev = true; }
        }
      }
    }
    return best >= 0 ? { idx: best, rev } : null;
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let chain = [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]];
    // 向尾端延伸
    while (true) {
      const tail = chain[chain.length - 1];
      const hit = findNear(tail[0], tail[1], 0.16);
      if (!hit) break;
      used[hit.idx] = 1;
      const sg = segs[hit.idx];
      chain.push(hit.rev ? [sg[0], sg[1]] : [sg[2], sg[3]]);
    }
    // 向首端延伸
    const headAdd = [];
    while (true) {
      const head = headAdd.length ? headAdd[headAdd.length - 1] : chain[0];
      const hit = findNear(head[0], head[1], 0.16);
      if (!hit) break;
      used[hit.idx] = 1;
      const sg = segs[hit.idx];
      headAdd.push(hit.rev ? [sg[2], sg[3]] : [sg[0], sg[1]]);
    }
    if (headAdd.length) chain = headAdd.reverse().concat(chain);
    const closed = Math.hypot(chain[0][0] - chain[chain.length - 1][0], chain[0][1] - chain[chain.length - 1][1]) < 0.25;
    if (chain.length < 3) continue;
    // 断言：拼接阶段绝不允许出现跳点飞线（> 2.0 格）
    for (let k = 1; k < chain.length; k++) {
      const dj = Math.hypot(chain[k][0] - chain[k - 1][0], chain[k][1] - chain[k - 1][1]);
      if (dj > 2.0) throw new Error(`Border stitch jump: ${dj.toFixed(2)} cells`);
    }
    let totalLen = 0;
    for (let k = 1; k < chain.length; k++) totalLen += Math.hypot(chain[k][0] - chain[k - 1][0], chain[k][1] - chain[k - 1][1]);
    if (totalLen < 1.2) continue;
    const simp = dpOpen(chain, 0.09).map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]);
    if (simp.length < 2) continue;
    borders.push({ open: !closed, gray: true, ring: simp });
  }
}
console.log(`Multi-city style inner borders built: total=${borders.length}`);

// ---------- 4. 写入 data_hezhou.js ----------
let src = fs.readFileSync(dataPath, 'utf8');
const replaceBlock = (startTag, endTag, body) => {
  const i0 = src.indexOf(startTag), i1 = src.indexOf(endTag);
  if (i0 < 0 || i1 < 0 || i1 <= i0) throw new Error(`Missing ${startTag}/${endTag}`);
  src = src.slice(0, i0) + startTag + '\n' + body + src.slice(i1);
};

replaceBlock(
  '  // <HEZHOU_CENTERS_START>',
  '  // <HEZHOU_CENTERS_END>',
  `  // 由 tools/build-hezhou-urban.mjs 依据整理后路网生成，共 ${centers.length} 格\n  const centers = ${JSON.stringify(centers)};\n`
);
replaceBlock(
  '  // <HEZHOU_BORDERS_START>',
  '  // <HEZHOU_BORDERS_END>',
  `  // 和州五大政区（历阳市、天门县、乌江县、小岘县、裕溪县）虚线边界\n  const borders = ${JSON.stringify(borders)};\n`
);

fs.writeFileSync(dataPath, src, 'utf8');
console.log('Total centers:', centers.length, 'Borders:', borders.length);
console.table(summary);
