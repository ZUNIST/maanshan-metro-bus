// 粤港澳大湾区（gba / gba2027）全域 OSM 建成用地 + 主干路网驱动建成区生成脚本。
// 特点：彻底取消圆形半径裁剪，以真实 OSM landuse（62,810 条要素）、主干路网（primary/trunk）、
// 轨道站群密度与形态学闭运算/去孤点生成贴合道路与卫星图形状的绵延连片城镇带。
// 输出：city-and-metro-bus/js/data_gba_urban.js
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = path.join(ROOT, 'city-and-metro-bus', 'js');
const OUT_FILE = path.join(JS_DIR, 'data_gba_urban.js');
const CACHE = process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-gba';
const CELL_KM2 = 0.25; // 500 m × 500 m

const ctx = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  performance: { now: () => 0 },
};
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
ctx.CM = { GEOS: {}, MAP_LIST: [], DATA: { plans: { res: [[1, 1]], mix: [[1, 1]], cbd: [[1, 1]], ind: [[1, 1]] } } };
vm.createContext(ctx);
for (const f of ['util.js', 'config.js', 'geo.js', 'geo_gba.js', 'data_gba_lines.js', 'data_gba.js']) {
  vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), ctx, { filename: f });
}
const CM = ctx.CM;
const G = CM.GEOS.gba, P = G.proj;
const W = G.w, H = G.h, N = W * H;
const dec = CM.Geo.dec;
const llW = (lat, lon) => [(lon - P.lon0) * P.kx, (P.lat0 - lat) * P.ky];

const m10 = CM.MAP_LIST.find(m => m.id === 'gba');
if (!m10) throw Error('gba map not found');

CM.CFG = Object.assign({}, CM.CFG, m10.cfg);
CM.GEO = G;
CM.DATA = Object.assign({}, m10.data, { centers: [], urbanR: null });
CM.mapId = 'gba';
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
city.terrainYear = 2027;
city.buildTerrain();

// 不可建掩膜：水域、境外灰区、山脉保护区（woodCov >= 0.48）
const blocked = new Uint8Array(N);
let hillCells = 0, landCells = 0;
for (let c = 0; c < N; c++) {
  const rg = city.regions[city.region[c]];
  const isWater = city.waterD[c] < 0 && city.landFrac[c] < 0.5;
  if (!isWater) landCells++;
  const isHill = !isWater && ((rg && rg.scenic) || (city.wood[c] || 0) >= 0.48);
  if (isHill) hillCells++;
  if (isWater || isHill || !rg || rg.empty || rg.passOnly) {
    blocked[c] = 1;
  }
}
console.log(`terrain: land=${landCells} (~${Math.round(landCells * CELL_KM2)} km²), hills=${hillCells} (~${Math.round(hillCells * CELL_KM2)} km², ${(hillCells / Math.max(1, landCells) * 100).toFixed(1)}%)`);

// ---------- 1. 载入全量 OSM 建成用地（62,810 条要素） ----------
const luEls = JSON.parse(fs.readFileSync(path.join(CACHE, 'landuse.json'), 'utf8')).elements || [];
const luRes = new Float32Array(N), luInd = new Float32Array(N), luCom = new Float32Array(N);
const luDirect = new Float32Array(N);
let luPolyCount = 0;
for (const e of luEls) {
  if (e.type !== 'way' || !e.tags) continue;
  const t = e.tags.landuse;
  let cls = null;
  if (t === 'residential') cls = 'res';
  else if (t === 'industrial' || t === 'construction') cls = 'ind';
  else if (t === 'commercial' || t === 'retail' || t === 'institutional' || t === 'education') cls = 'com';
  else continue;
  const arr = cls === 'res' ? luRes : (cls === 'ind' ? luInd : luCom);
    if (e.geometry && e.geometry.length >= 3) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = 0; k < e.geometry.length; k++) {
        const q = llW(e.geometry[k].lat, e.geometry[k].lon);
        if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
      }
      if (x1 < 0 || y1 < 0 || x0 >= W || y0 >= H) continue;
      // 跳过异常超大外包框（> 15 km² = 60 格）防噪声污染
      if ((x1 - x0) * (y1 - y0) > 60) continue;
      luPolyCount++;
      const i0 = Math.max(0, Math.floor(x0)), i1 = Math.min(W - 1, Math.ceil(x1));
      const j0 = Math.max(0, Math.floor(y0)), j1 = Math.min(H - 1, Math.ceil(y1));
      const w = (i1 - i0 <= 1 && j1 - j0 <= 1) ? 0.55 : 0.65;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = j * W + i;
        arr[c] += w;
        luDirect[c] = Math.min(3.0, luDirect[c] + w);
      }
    } else if (e.center && e.center.lat != null && e.center.lon != null) {
    const q = llW(e.center.lat, e.center.lon);
    const cx = Math.floor(q[0]), cy = Math.floor(q[1]);
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
    luPolyCount++;
    // tiles 7–12 仅含 center：中心格记 1.15，4-邻格补 0.50 以平衡几何多边形密度
    const cc = cy * W + cx;
    arr[cc] += 1.15;
    luDirect[cc] = Math.min(3.0, luDirect[cc] + 1.15);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const ii = cx + dx, jj = cy + dy;
      if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
      const nc = jj * W + ii;
      arr[nc] += 0.50;
      luDirect[nc] = Math.min(3.0, luDirect[nc] + 0.50);
    }
  }
}
console.log('OSM landuse used:', luPolyCount);

// ---------- 2. 主干道路网（排除孤立无用地的高速路）与轨道站点密度 ----------
const rdLen = new Float32Array(N);
for (const r of (G.roads || [])) {
  const cls = r[1];
  if (cls === 4) continue; // 排除纯高速
  const pts = dec(r[3]);
  const mult = cls === 3 ? 1.25 : 1.0;
  for (let k = 2; k < pts.length; k += 2) {
    const x0 = pts[k - 2], y0 = pts[k - 1], x1 = pts[k], y1 = pts[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len * 2));
    for (let s = 0; s <= steps; s++) {
      const i = Math.floor(x0 + (x1 - x0) * s / steps);
      const j = Math.floor(y0 + (y1 - y0) * s / steps);
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      rdLen[j * W + i] += (len / (steps + 1)) * mult;
    }
  }
}

const stDen = new Float32Array(N);
for (const L of (CM.GBA_LINES_2027 || [])) {
  for (const s of L.stations) {
    const cx = Math.floor(s[1]), cy = Math.floor(s[2]);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const i = cx + dx, j = cy + dy;
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      const d = Math.hypot(dx, dy);
      if (d <= 2.0) stDen[j * W + i] += Math.max(0, 1 - d / 2.2) * (L.sys === 'metro' ? 1.2 : 0.75);
    }
  }
}

const blurR = (src, r) => {
  const dst = new Float32Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let s = 0, w = 0;
    for (let dy = -r; dy <= r; dy++) {
      const jj = j + dy; if (jj < 0 || jj >= H) continue;
      for (let dx = -r; dx <= r; dx++) {
        const ii = i + dx; if (ii < 0 || ii >= W) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > r * r + 0.5) continue;
        const wk = 1 / (1 + d2 * 0.75);
        s += src[jj * W + ii] * wk; w += wk;
      }
    }
    dst[j * W + i] = s / w;
  }
  return dst;
};
const lu1 = blurR(luDirect, 1);
const lu2 = blurR(luDirect, 2);
const rd1 = blurR(rdLen, 1);

// ---------- 3. 组团仅用于平滑人口/岗位引力场与 2010 新城折减，绝不裁剪建成区形状 ----------
const CLUSTERS = [
  ['越秀荔湾老城', 23.1291, 113.2644, 14, 24000, 21000, 1.0],
  ['天河珠江新城', 23.1260, 113.3400, 14, 18000, 26000, 0.92],
  ['海珠', 23.0950, 113.3100, 12, 19000, 14000, 0.95],
  ['白云', 23.2250, 113.2900, 18, 13000, 9500, 0.85],
  ['黄埔科学城', 23.1200, 113.4650, 17, 9500, 14500, 0.72],
  ['番禺', 22.9400, 113.3600, 18, 12000, 9500, 0.80],
  ['南沙', 22.8016, 113.5250, 14, 7500, 8500, 0.45],
  ['花都', 23.4040, 113.2200, 14, 9500, 7500, 0.76],
  ['增城', 23.2610, 113.8100, 16, 8500, 7000, 0.68],
  ['新塘', 23.1330, 113.6100, 10, 10500, 9000, 0.78],
  ['从化', 23.5480, 113.5870, 9, 7500, 5500, 0.75],
  ['福田罗湖', 22.5431, 114.0700, 14, 24000, 28000, 1.0],
  ['南山前海', 22.5330, 113.9300, 14, 19000, 25000, 0.88],
  ['宝安', 22.5900, 113.8600, 18, 17000, 14500, 0.85],
  ['龙华', 22.6600, 114.0300, 13, 16500, 13500, 0.82],
  ['龙岗', 22.7200, 114.2470, 19, 14000, 12000, 0.80],
  ['坪山', 22.7080, 114.3450, 11, 9000, 8500, 0.50],
  ['光明', 22.7490, 113.9360, 12, 9500, 9000, 0.52],
  ['盐田', 22.5570, 114.2370, 8, 11000, 9000, 0.90],
  ['港岛北', 22.2800, 114.1650, 10, 56000, 52000, 1.0],
  ['九龙', 22.3193, 114.1694, 10, 64000, 48000, 1.0],
  ['荃湾葵涌', 22.3680, 114.1150, 10, 32000, 22000, 0.98],
  ['沙田马鞍山', 22.3920, 114.2000, 11, 30000, 18000, 0.96],
  ['屯门', 22.3910, 113.9720, 9, 26000, 14000, 0.95],
  ['元朗天水围', 22.4445, 114.0150, 11, 24000, 14000, 0.92],
  ['将军澳', 22.3080, 114.2590, 8, 32000, 16000, 0.92],
  ['东涌', 22.2890, 113.9410, 8, 20000, 16000, 0.85],
  ['大埔粉岭', 22.4650, 114.1550, 10, 22000, 12000, 0.92],
  ['澳门半岛', 22.1987, 113.5439, 5, 240000, 160000, 1.0],
  ['氹仔路氹', 22.1560, 113.5600, 5, 140000, 130000, 0.88],
  ['禅城南海', 23.0250, 113.1250, 18, 13000, 11500, 0.88],
  ['顺德', 22.8250, 113.2750, 19, 10500, 9500, 0.84],
  ['三水', 23.1650, 112.8950, 12, 7500, 7000, 0.72],
  ['高明', 22.9000, 112.8920, 10, 6500, 6000, 0.68],
  ['莞城南城东城', 23.0207, 113.7518, 18, 13000, 12500, 0.88],
  ['虎门长安', 22.8200, 113.7350, 17, 12000, 12000, 0.86],
  ['松山湖大朗', 22.9300, 113.9000, 15, 9500, 11500, 0.62],
  ['常平樟木头', 22.9650, 114.0300, 15, 9500, 9000, 0.80],
  ['塘厦凤岗', 22.8000, 114.1100, 13, 10500, 9500, 0.78],
  ['石龙茶山', 23.1050, 113.8600, 11, 10000, 9000, 0.85],
  ['香洲', 22.2650, 113.5500, 13, 12500, 11000, 0.85],
  ['横琴', 22.1370, 113.5430, 8, 6500, 8500, 0.30],
  ['斗门金湾', 22.1800, 113.3200, 14, 7000, 6500, 0.65],
  ['石岐东区', 22.5200, 113.3950, 16, 11000, 9500, 0.82],
  ['小榄古镇', 22.6500, 113.2250, 14, 10500, 10000, 0.84],
  ['坦洲三乡', 22.2800, 113.4650, 11, 9500, 7500, 0.76],
  ['惠城', 23.1050, 114.4100, 16, 10000, 8500, 0.76],
  ['仲恺', 23.0300, 114.3400, 12, 8500, 9500, 0.68],
  ['惠阳大亚湾', 22.7700, 114.4700, 14, 8500, 7500, 0.56],
  ['博罗', 23.1730, 114.2890, 10, 7000, 6000, 0.74],
  ['蓬江江海', 22.5800, 113.0900, 14, 10500, 8800, 0.82],
  ['新会', 22.4600, 113.0320, 12, 8500, 7200, 0.78],
  ['鹤山', 22.7650, 112.9640, 10, 7200, 6200, 0.74],
  ['开平', 22.3760, 112.6980, 10, 7000, 6000, 0.74],
  ['端州', 23.0472, 112.4651, 11, 9500, 7800, 0.82],
  ['鼎湖', 23.1580, 112.5670, 10, 6800, 5800, 0.56],
  ['四会', 23.3270, 112.7340, 11, 7500, 6500, 0.74],
  ['高要', 23.0280, 112.4580, 9, 6800, 5500, 0.75],
];

const clusterXY = CLUSTERS.map(cl => {
  const [x, y] = llW(cl[1], cl[2]);
  return { x, y, rad: cl[3], pop: cl[4], jobs: cl[5], r10: cl[6] };
});

// 2010 新兴片区收缩因子（如南沙、横琴、光明、坪山、松山湖、大亚湾）
const y10Factor = new Float32Array(N).fill(0.76);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const c = j * W + i;
  let wSum = 0, rSum = 0;
  for (const cl of clusterXY) {
    const d2 = (i + 0.5 - cl.x) ** 2 + (j + 0.5 - cl.y) ** 2;
    const s2 = (cl.rad * 0.9) ** 2;
    if (d2 > s2 * 2.5) continue;
    const w = Math.exp(-d2 / s2);
    wSum += w; rSum += w * cl.r10;
  }
  if (wSum > 0.05) y10Factor[c] = rSum / wSum;
}

// ---------- 4. 全域证据打分（无圆形截断） + 形态学闭运算/去孤点 ----------
const score27 = new Float32Array(N);
for (let c = 0; c < N; c++) {
  if (blocked[c]) continue;
  const rdBonus = Math.min(1.8, rdLen[c] * 0.75 + rd1[c] * 0.95) * (lu2[c] > 0.05 || stDen[c] > 0.12 ? 1.15 : 0.10);
  score27[c] = luDirect[c] * 1.65 + lu1[c] * 2.1 + lu2[c] * 1.15 + rdBonus + stDen[c] * 1.4;
}

const morphClose = (src) => {
  const dst = new Uint8Array(src);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const c = j * W + i;
    if (src[c] || blocked[c]) continue;
    let nb = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && src[(j + dy) * W + (i + dx)]) nb++;
    }
    if (nb >= 5 || (nb >= 4 && (rdLen[c] > 0.02 || luDirect[c] > 0.05))) dst[c] = 1;
  }
  return dst;
};
const dropIsolated = (src) => {
  const dst = new Uint8Array(src);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const c = j * W + i;
    if (!src[c]) continue;
    let nb = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && src[(j + dy) * W + (i + dx)]) nb++;
    }
    if (nb <= 1) dst[c] = 0;
  }
  return dst;
};

// 严格校准：2027 落在 ~48,000–53,000 格（~12,000–13,250 km²），贴合大湾区真实连绵都市带
const buildMask = (th, is2010, superset) => {
  let m = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
    if (blocked[c]) continue;
    if (superset && !superset[c]) continue;
    const sc = is2010 ? score27[c] * y10Factor[c] : score27[c];
    if (sc >= th) m[c] = 1;
  }
  m = morphClose(m);
  if (superset) { for (let c = 0; c < N; c++) if (!superset[c]) m[c] = 0; }
  m = dropIsolated(m);
  return m;
};

// 二分扫阈值，确保总面积精准贴合真实绵延都市带（2027 目标 ~50,000 格 ≈ 12,500 km²，2010 目标 ~32,500 格 ≈ 8,125 km²）
const pickTh = (target, is2010, superset) => {
  let lo = 0.05, hi = 12.0, bestM = null, bestTh = 1.0, bestDiff = 1e9;
  for (let it = 0; it < 16; it++) {
    const mid = (lo + hi) / 2;
    const m = buildMask(mid, is2010, superset);
    let cnt = 0; for (let c = 0; c < N; c++) if (m[c]) cnt++;
    const diff = Math.abs(cnt - target);
    if (diff < bestDiff) { bestDiff = diff; bestM = m; bestTh = mid; }
    if (cnt > target) lo = mid; else hi = mid;
  }
  return { mask: bestM, th: +bestTh.toFixed(3) };
};

const r27 = pickTh(50000, false, null);
const r10 = pickTh(32500, true, r27.mask);
let c27 = 0, c10 = 0;
for (let c = 0; c < N; c++) { if (r27.mask[c]) c27++; if (r10.mask[c]) c10++; }
console.log(`2027 threshold=${r27.th}: ${c27} cells (~${Math.round(c27 * CELL_KM2)} km²)`);
console.log(`2010 threshold=${r10.th}: ${c10} cells (~${Math.round(c10 * CELL_KM2)} km²)`);

// 按城市打印覆盖情况
const byCity = {};
for (let c = 0; c < N; c++) {
  if (blocked[c]) continue;
  const rg = city.regions[city.region[c]];
  if (!rg) continue;
  const k = rg.name.replace(/市|特别行政区/g, '');
  const o = byCity[k] || (byCity[k] = { tot: 0, u10: 0, u27: 0 });
  o.tot++; if (r10.mask[c]) o.u10++; if (r27.mask[c]) o.u27++;
}
console.log('byCity km2 (2010 / 2027 / total):');
for (const [k, v] of Object.entries(byCity)) {
  console.log(`  ${k}: ${Math.round(v.u10 * 0.25)} / ${Math.round(v.u27 * 0.25)} / ${Math.round(v.tot * 0.25)} km² (${Math.round(v.u27 / v.tot * 100)}%)`);
}

// ---------- 5. 扁平数组输出（确保选中格 100% 过 city.js 的 2600 阈值） ----------
const out = [];
function calcPJ(c, is27) {
  const i = c % W, j = (c / W) | 0;
  let wSum = 0, pAcc = 0, jAcc = 0;
  for (const cl of clusterXY) {
    const d2 = (i + 0.5 - cl.x) ** 2 + (j + 0.5 - cl.y) ** 2;
    const s2 = (cl.rad * 1.15) ** 2;
    if (d2 > s2 * 3.0) continue;
    const w = Math.exp(-d2 / s2);
    wSum += w; pAcc += w * cl.pop; jAcc += w * cl.jobs;
  }
  const baseP = wSum > 0.02 ? pAcc / wSum : 6800;
  const baseJ = wSum > 0.02 ? jAcc / wSum : 5400;
  let p = baseP * CELL_KM2, jb = baseJ * CELL_KM2;
  if (luInd[c] > luRes[c] && luInd[c] > 0.2) { p *= 0.45; jb *= 1.45; }
  else if (luCom[c] > luRes[c] && luCom[c] > 0.2) { p *= 0.72; jb *= 1.32; }
  else if (luRes[c] > 0.2) { p *= 1.18; jb *= 0.70; }
  const woodK = Math.max(0.42, 1 - 0.58 * (city.wood[c] || 0));
  // 关键：保证乘以 city.js 随机噪声下限(0.65)和林地系数后仍稳高于 2600，消除麻点空洞！
  const minSum = (is27 ? 5600 : 5300) / woodK;
  const cur = p + jb;
  if (cur < minSum) {
    const k = minSum / Math.max(1, cur);
    p *= k; jb *= k;
  }
  return [Math.max(1, Math.round(p / 100)), Math.max(1, Math.round(jb / 100))];
}

for (let c = 0; c < N; c++) {
  if (!r27.mask[c]) continue;
  const i = c % W, j = (c / W) | 0;
  const d10 = r10.mask[c] ? calcPJ(c, false) : [1, 1];
  const d27 = calcPJ(c, true);
  out.push(i, j, d10[0], d10[1], d27[0], d27[1]);
}

const body = `'use strict';
// 粤港澳大湾区（gba / gba2027）全域 OSM 建成用地 + 主干路网驱动绵延建成区掩膜（由 tools/build-gba-urban.mjs 生成）。
// 数据来源：geo_gba.js 主干道路、OSM landuse（${luPolyCount} 条）、轨道站群密度与 OSM 地形掩膜。
// 格式：[x, y, p10, j10, p27, j27, ...] （单位：百人 / 百岗位；2010=${c10} 格≈${Math.round(c10 * CELL_KM2)} km²，2027=${c27} 格≈${Math.round(c27 * CELL_KM2)} km²）。
(function (CM) {
  CM.GBA_URBAN = [${out.join(',')}];
  CM.GBA_URBAN_AT = function (is27) {
    const u = CM.GBA_URBAN, k = is27 ? 4 : 2, o = [];
    for (let i = 0; i + 5 < u.length; i += 6) {
      o.push({ x: u[i] + 0.5, y: u[i + 1] + 0.5, pop: u[i + k] * 100, jobs: u[i + k + 1] * 100, r: 0.09 });
    }
    return o;
  };
})(window.CM);
`;
fs.writeFileSync(OUT_FILE, body, 'utf8');
console.log('saved', OUT_FILE, `${(body.length / 1024).toFixed(1)} KB`);
