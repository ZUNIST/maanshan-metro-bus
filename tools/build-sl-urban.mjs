// 升龙（sl / sl2000）逐格（r = 0.09）贴路网/OSM 建成用地建成区生成脚本。
// 覆盖范围：大升龙—红河平原都市圈（geo_sl.js，624 × 544 格，250 m/格）。
//
// 输入证据层（与 tools/build-msnj-urban.mjs 同口径）：
//   1. geo_sl.js 的道路与街巷（排除 highway class 4 高速/快速路，防农田假带）
//   2. osm-cache-sl/landuse.json 的真实 OSM 建成用地多边形（住宅/工业/商业/教育等）
//   3. city.js buildTerrain() 的真实水域 / 风景区 / 公园 / 林地掩膜
//   4. data_sl.js（1980）与 data_sl2000.js（2000）的组团面积与人口岗位标定表
//
// 输出：city-and-metro-bus/js/data_sl_urban.js
//   CM.SL_URBAN = [x, y, p80, j80, p00, j00, ...] （单位：百人 / 百岗位）
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = path.join(ROOT, 'city-and-metro-bus', 'js');
const OUT_FILE = path.join(JS_DIR, 'data_sl_urban.js');
const CACHE = process.env.CM_SL_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-sl';
const CELL_KM2 = 0.0625;

const ctx = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  performance: { now: () => 0 },
};
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
ctx.CM = { GEOS: {}, MAP_LIST: [], DATA: {} };
vm.createContext(ctx);
for (const f of ['util.js', 'config.js', 'geo.js', 'geo_sl.js', 'data_sl.js', 'data_sl2000.js']) {
  vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), ctx, { filename: f });
}
const CM = ctx.CM;
const G = CM.GEOS.sl, P = G.proj;
const W = G.w, H = G.h, N = W * H;
const dec = CM.Geo.dec;
const llW = (lat, lon) => [(lon - P.lon0) * P.kx, (P.lat0 - lat) * P.ky];

const m80 = CM.MAP_LIST.find(m => m.id === 'sl');
const m00 = CM.MAP_LIST.find(m => m.id === 'sl2000');
if (!m80 || !m00) throw Error('sl / sl2000 map not found');

CM.CFG = Object.assign({}, m80.cfg);
CM.GEO = G;
CM.DATA = Object.assign({}, m80.data, { centers: [], urbanR: null });
CM.mapId = 'sl';
vm.runInContext(fs.readFileSync(path.join(JS_DIR, 'city.js'), 'utf8'), ctx, { filename: 'city.js' });
const city = new CM.City();
city.regions = CM.DATA.regions.concat([CM.DATA.defaultRegion]).map(r => ({ ...r }));
city.lu = new Uint8Array(N);
city.plan = new Uint8Array(N);
city.pop = new Float32Array(N);
city.jobs = new Float32Array(N);
city.protectedId = new Int16Array(N);
city.isPark = new Uint8Array(N);
city.landmarkOn = new Uint8Array(CM.DATA.landmarks.length);
city.terrainYear = 2000;
city.buildTerrain();

// 不可建掩膜（严格复用地形判定）
const blocked = new Uint8Array(N);
for (let c = 0; c < N; c++) {
  const rg = city.regions[city.region[c]];
  if ((city.waterD[c] < 0 && city.landFrac[c] < 0.5) || !rg || rg.scenic || rg.empty || rg.passOnly || rg.park || city.parkCov[c] >= 0.45) {
    blocked[c] = 1;
  }
}

// ---------- 1. OSM 建成用地多边形栅格化 ----------
const luRes = new Float32Array(N), luInd = new Float32Array(N), luCom = new Float32Array(N);
const luAny = new Uint8Array(N);
const inRing = (x, y, flat) => {
  let hit = false;
  const n = flat.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2], yi = flat[i * 2 + 1], xj = flat[j * 2], yj = flat[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
let luPolyCount = 0;
for (const e of JSON.parse(fs.readFileSync(path.join(CACHE, 'landuse.json'), 'utf8')).elements || []) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !e.tags) continue;
  const t = e.tags.landuse;
  let cls = null;
  if (t === 'residential') cls = 'res';
  else if (t === 'industrial' || t === 'construction') cls = 'ind';
  else if (t === 'commercial' || t === 'retail' || t === 'institutional' || t === 'education') cls = 'com';
  else continue;
  const g = e.geometry;
  if (g[0].lat !== g[g.length - 1].lat || g[0].lon !== g[g.length - 1].lon) continue;
  const flat = new Float32Array(g.length * 2);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let k = 0; k < g.length; k++) {
    const q = llW(g[k].lat, g[k].lon);
    flat[k * 2] = q[0]; flat[k * 2 + 1] = q[1];
    if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
    if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
  }
  if (x1 < 0 || y1 < 0 || x0 >= W || y0 >= H) continue;
  luPolyCount++;
  const i0 = Math.max(0, Math.floor(x0)), i1 = Math.min(W - 1, Math.ceil(x1));
  const j0 = Math.max(0, Math.floor(y0)), j1 = Math.min(H - 1, Math.ceil(y1));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (!inRing(i + 0.5, j + 0.5, flat)) continue;
      const c = j * W + i;
      luAny[c] = 1;
      if (cls === 'res') luRes[c] = 1;
      else if (cls === 'ind') luInd[c] = 1;
      else luCom[c] = 1;
    }
  }
}
console.log('OSM 建成用地多边形:', luPolyCount);

// ---------- 2. 道路与街巷密度（排除高速/快速路） ----------
const rdLen = new Float32Array(N), rdSeg = new Uint16Array(N);
const addLine = (flat, wt, segWt) => {
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const x0 = flat[i], y0 = flat[i + 1], x1 = flat[i + 2], y1 = flat[i + 3];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (!(len > 0)) continue;
    const steps = Math.max(1, Math.ceil(len * 4));
    const dl = len / steps;
    let prev = -1;
    for (let s = 0; s <= steps; s++) {
      const cx = Math.floor(x0 + (x1 - x0) * s / steps);
      const cy = Math.floor(y0 + (y1 - y0) * s / steps);
      if (cx < 0 || cx >= W || cy < 0 || cy >= H) continue;
      const c = cy * W + cx;
      rdLen[c] += dl * wt;
      if (c !== prev) { rdSeg[c] += segWt; prev = c; }
    }
  }
};
for (const r of G.roads || []) {
  const cls = r[1];
  if (cls >= 4) continue;   // 高速/快速路不作为城镇建成证据
  const wt = cls === 3 ? 0.25 : 1.0;
  const segWt = cls === 3 ? 0 : 1;
  addLine(dec(r[3]), wt, segWt);
}
for (const s of String(G.streets || '').split('!')) if (s) addLine(dec(s), 1.0, 1);

 // 仅高速/快速路经过的格（用于统计假带）
const hwLen = new Float32Array(N);
for (const r of G.roads || []) if (r[1] >= 4) addHw(dec(r[3]));
function addHw(flat) {
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const x0 = flat[i], y0 = flat[i + 1], x1 = flat[i + 2], y1 = flat[i + 3];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (!(len > 0)) continue;
    const steps = Math.max(1, Math.ceil(len * 4));
    const dl = len / steps;
    for (let s = 0; s <= steps; s++) {
      const cx = Math.floor(x0 + (x1 - x0) * s / steps);
      const cy = Math.floor(y0 + (y1 - y0) * s / steps);
      if (cx < 0 || cx >= W || cy < 0 || cy >= H) continue;
      hwLen[cy * W + cx] += dl;
    }
  }
}

const rdBlur = new Float32Array(N);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  let sum = 0, wsum = 0;
  for (let dj = -1; dj <= 1; dj++) {
    const jj = j + dj; if (jj < 0 || jj >= H) continue;
    for (let di = -1; di <= 1; di++) {
      const ii = i + di; if (ii < 0 || ii >= W) continue;
      const w = (di === 0 && dj === 0) ? 2.5 : (di === 0 || dj === 0) ? 1.0 : 0.6;
      sum += rdLen[jj * W + ii] * w; wsum += w;
    }
  }
  rdBlur[j * W + i] = sum / wsum;
}

// ---------- 3. 建成证据分 ----------
const evidence = new Float32Array(N);
const roadNear = new Uint8Array(N);   // 本格或紧邻 1 格有非高速道路/街巷
for (let c = 0; c < N; c++) {
  if (blocked[c]) { evidence[c] = -1e9; continue; }
  const rl = rdLen[c], rb = rdBlur[c], seg = rdSeg[c];
  const rdPart = Math.min(2.6, rl * 0.55) + Math.min(1.8, rb * 0.65) + Math.min(1.4, seg * 0.28);
  evidence[c] = rdPart + (luAny[c] ? 1.85 : 0);
  if (rl > 0.01 || rb > 0.08) roadNear[c] = 1;
}

// ---------- 4. 组团标定表（原剧本中心参数，保存在 tools/sl-clusters.json） ----------
const CLUSTERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'sl-clusters.json'), 'utf8'));
const CL80 = CLUSTERS.y1980, CL00 = CLUSTERS.y2000;
console.log('组团数 1980:', CL80.length, '2000:', CL00.length);

// 按组团选格：严格贴路 + 面积达标 + 证据/贴近度优先（全局排序，重复覆盖只取最高分）
function pickEra(clusters, baseSet, baseMeta) {
  const targetTotal = Math.round(clusters.reduce((s, e) => s + e[2], 0) / CELL_KM2);
  const chosen = new Set(baseSet || []), meta = new Map(baseMeta || []);
  const cand = [];
  for (const [lat, lon, areaKm2, ar, pop, jobs] of clusters) {
    const [cx, cy] = llW(lat, lon);
    const rad = Math.max(4, Math.sqrt(areaKm2 / (CELL_KM2 * Math.PI)) * 1.35);
    const i0 = Math.max(0, Math.floor(cx - rad)), i1 = Math.min(W - 1, Math.ceil(cx + rad));
    const j0 = Math.max(0, Math.floor(cy - rad)), j1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * W + i;
      if (blocked[c] || !roadNear[c] || chosen.has(c)) continue;
      const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy);
      if (d > rad) continue;
      // 贴路权重：本格有路 > 邻格有路；OSM 用地与路网密度叠加；靠近组团中心加分
      const score = evidence[c] + 2.4 * Math.max(0, 1 - d / rad) + (rdLen[c] > 0.02 ? 0.9 : 0);
      if (score < 1.15) continue;
      cand.push({ score, c, d, cx, cy, rad, pop, jobs });
    }
  }
  cand.sort((a, b) => b.score - a.score);
  const seen = new Set();
  for (const e of cand) {
    if (chosen.size >= targetTotal) break;
    if (seen.has(e.c)) continue;
    seen.add(e.c);
    chosen.add(e.c);
    meta.set(e.c, e);
  }
  return { chosen, meta, targetTotal };
}

// 1980 先选；2000 以 1980 为母集向外扩张（保证建成区只增不减）
const r80 = pickEra(CL80, null);
console.log('1980 贴路选格:', r80.chosen.size, '/ 目标', r80.targetTotal, `(${(r80.chosen.size * CELL_KM2).toFixed(1)} km²)`);
const r00 = pickEra(CL00, r80.chosen, r80.meta);
console.log('2000 贴路选格:', r00.chosen.size, '/ 目标', r00.targetTotal, `(${(r00.chosen.size * CELL_KM2).toFixed(1)} km²)`);
const meta00 = r00.meta;

// ---------- 5. 生成密度扁平数组 ----------
// city.js 阈值：(p + jb) * ds > 2600；ds 归一化后按宏观总量缩放，取 4900/woodK 保证过阈
const out = [];
function density(c, eraMeta, is00) {
  const m = eraMeta.get(c);
  if (!m) return null;
  const i = c % W, j = (c / W) | 0;
  const woodK = Math.max(0.4, 1 - 0.6 * (city.wood[c] || 0));
  const t = Math.min(1, m.d / Math.max(2, m.rad));
  const grad = 1.25 - 0.45 * t;
  const ratio = (m.jobs || 1) / Math.max(1, (m.pop || 1) + (m.jobs || 1));
  let p = m.pop * grad * CELL_KM2 * 0.095;
  let jb = m.jobs * grad * CELL_KM2 * 0.095;
  if (luInd[c] && !luRes[c]) { p *= 0.45; jb *= 1.45; }
  else if (luCom[c] && !luRes[c]) { p *= 0.7; jb *= 1.35; }
  else if (luRes[c] && !luInd[c] && !luCom[c]) { p *= 1.2; jb *= 0.65; }
  // 按住职比归一并抬到过阈下限
  const minSum = (is00 ? 4900 : 4800) / woodK;
  const cur = p + jb;
  if (cur < minSum) {
    if (cur > 1) { p *= minSum / cur; jb *= minSum / cur; }
    else { p = minSum * (1 - ratio); jb = minSum * ratio; }
  }
  return [
    Math.max(1, Math.round(p / 100)),
    Math.max(1, Math.round(jb / 100)),
  ];
}
let roadHit80 = 0, roadHit00 = 0, hwOnly = 0;
for (let c = 0; c < N; c++) {
  const d80 = density(c, r80.meta, false);
  const d00 = density(c, meta00, true);
  if (!d80 && !d00) continue;
  const i = c % W, j = (c / W) | 0;
  if (d80) roadHit80 += (rdLen[c] > 0.01 || rdBlur[c] > 0.08) ? 1 : 0;
  if (d00) roadHit00 += (rdLen[c] > 0.01 || rdBlur[c] > 0.08) ? 1 : 0;
  if (d00 && rdLen[c] <= 0.001 && luAny[c] === 0 && hwLen[c] > 0.05) hwOnly++;
  out.push(i, j,
    d80 ? d80[0] : 1, d80 ? d80[1] : 1,
    d00 ? d00[0] : 1, d00 ? d00[1] : 1);
}
console.log(`贴路命中率 1980=${((roadHit80 / Math.max(1, r80.chosen.size)) * 100).toFixed(1)}% 2000=${((roadHit00 / Math.max(1, r00.chosen.size)) * 100).toFixed(1)}%`);
console.log('仅高速旁无用地建成格:', hwOnly);

const body = `'use strict';
// 升龙（sl / sl2000）逐格（r = 0.09）贴路网/OSM 建成用地建成区掩膜（由 tools/build-sl-urban.mjs 生成）。
// 数据来源：geo_sl.js 道路与街巷（排除高速）、OSM landuse 建成用地（${luPolyCount} 个多边形）与 OSM 地形掩膜。
// 格式：[x, y, p80, j80, p00, j00, ...] （单位：百人 / 百岗位；1980=${r80.chosen.size} 格≈${(r80.chosen.size * CELL_KM2).toFixed(1)} km²，2000=${r00.chosen.size} 格≈${(r00.chosen.size * CELL_KM2).toFixed(1)} km²）。
(function (CM) {
  CM.SL_URBAN = [${out.join(',')}];
  // era：0 = 1980 剧本，1 = 2000 剧本；r = 0.09 让 city.js 按逐格中心落位，不再用高斯椭圆外溢
  CM.SL_URBAN_AT = function (era) {
    const u = CM.SL_URBAN, k = era ? 4 : 2, o = [];
    for (let i = 0; i + 5 < u.length; i += 6) {
      o.push({ x: u[i] + 0.5, y: u[i + 1] + 0.5, pop: u[i + k] * 100, jobs: u[i + k + 1] * 100, r: 0.09 });
    }
    return o;
  };
})(window.CM);
`;
fs.writeFileSync(OUT_FILE, body, 'utf8');
console.log('已写入', OUT_FILE, `${(body.length / 1024).toFixed(1)} KB`);
