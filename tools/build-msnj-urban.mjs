// 宁马滁三城统一逐格（r = 0.09）贴路网/卫星图建成区生成脚本。
// 覆盖范围：南京 11 区 + 句容 + 马鞍山全域 + 滁州 6 区县（540 × 630 格，250 m/格，0.0625 km²/格）。
//
// 输入证据层：
//   1. geo_msnj.js 的 roads / streets 路网密度与交叉密度（排除高速/快速路防农田假带）
//   2. tools/osm-cache-nj/*_landuse.json 的 7,640 个真实 OSM 建成用地多边形（住宅/工业/商业/教育等）
//   3. tools/sat-scan-{wujiang,zpg,edz}.json 高德卫星影像实测建成格（乌江镇/乌江化工园/郑蒲港/和县经开区）
//   4. city-and-metro-bus/js/data_ms2027_urban.js 马鞍山 2027 贴路网掩膜（形状先验）
//   5. city.js buildTerrain() 的真实水域 / 风景区 / 公园 / 市外不可建掩膜
//
// 输出：city-and-metro-bus/js/data_msnj_urban.js
//   CM.MSNJ_URBAN = [x, y, p0, j0, p27, j27, ...] （单位：百人/百岗位）
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = path.join(ROOT, 'city-and-metro-bus', 'js');
const OUT_FILE = path.join(JS_DIR, 'data_msnj_urban.js');
const CELL_KM2 = 0.0625;

// ---------- 1. 在 VM 中载入地图与地形（严格复用 city.js 的 terrain/region/wood/park 判定） ----------
const ctx = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  performance: { now: () => 0 },
};
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
ctx.CM = {
  GEOS: {}, MAP_LIST: [],
  DATA: {
    plans: {
      oldmix: { RES: 0.5, MIX: 0.35, COM: 0.1, INST: 0.05 }, cbd: { COM: 0.7, MIX: 0.2, RES: 0.1 },
      mix: { RES: 0.45, MIX: 0.25, COM: 0.1, INST: 0.12, IND: 0.08 }, res: { RES: 0.7, MIX: 0.15, COM: 0.05, INST: 0.05, IND: 0.05 },
      resind: { RES: 0.45, IND: 0.35, MIX: 0.1, COM: 0.05, INST: 0.05 }, port: { IND: 0.45, RES: 0.35, MIX: 0.15, COM: 0.05 },
      ind: { IND: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 }, campus: { INST: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      expo: { COM: 0.45, MIX: 0.25, RES: 0.3 }, newtown: { RES: 0.45, MIX: 0.3, COM: 0.2, INST: 0.05 },
    },
  },
};
vm.createContext(ctx);
for (const f of [
  'util.js', 'config.js', 'geo.js', 'geo_ms.js', 'geo_hx.js', 'geo_nj.js', 'geo_cz.js', 'geo_msnj.js',
  'data_ms.js', 'data_hx.js', 'data_nj.js', 'data_cz.js', 'data_nj_lines.js', 'data_ms2027_urban.js',
  'data_msnj.js', 'data_msnj2027.js',
]) {
  vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), ctx, { filename: f });
}
const CM = ctx.CM;
const G = CM.GEOS.msnj;
const P = G.proj;
const W = G.w, H = G.h, N = W * H;
const dec = CM.Geo.dec;

const m27 = CM.MAP_LIST.find(m => m.id === 'msnj2027');
CM.CFG = Object.assign({}, m27.cfg);
CM.GEO = m27.geo;
CM.DATA = Object.assign({}, m27.data, { centers: [], urbanR: null });
CM.mapId = 'msnj2027';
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

const llW = (lat, lon) => [(lon - P.lon0) * P.kx, (P.lat0 - lat) * P.ky];
const llGcj = (lat, lon) => {
  const w = CM.U.gcj2wgs(lat, lon);
  return llW(w[0], w[1]);
};

// 不可建掩膜
const blocked = new Uint8Array(N);
const regAcc = new Array(N);
for (let c = 0; c < N; c++) {
  const rg = city.regions[city.region[c]];
  regAcc[c] = (rg && rg.account) || 'ms';
  if ((city.waterD[c] < 0 && city.landFrac[c] < 0.5) || !rg || rg.scenic || rg.empty || rg.passOnly || rg.park || city.parkCov[c] >= 0.45) {
    blocked[c] = 1;
  }
}

// ---------- 2. OSM 建成用地多边形栅格化 ----------
const luRes = new Float32Array(N);
const luInd = new Float32Array(N);
const luCom = new Float32Array(N);
const luAny = new Uint8Array(N);
const cacheDir = path.join(ROOT, 'tools', 'osm-cache-nj');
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
for (const fname of fs.readdirSync(cacheDir).filter(x => x.endsWith('_landuse.json'))) {
  const json = JSON.parse(fs.readFileSync(path.join(cacheDir, fname), 'utf8'));
  for (const e of json.elements || []) {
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
}
console.log('OSM 建成用地多边形:', luPolyCount);

// ---------- 3. 道路与街巷密度（排除高速/快速路防农田假带） ----------
const rdLen = new Float32Array(N);
const rdSeg = new Uint16Array(N);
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
  if (cls === 0) continue; // 高速/快速路不作为城镇建成证据
  const wt = cls === 1 ? 0.25 : 1.0; // 国道/省道降权，城市主次支路满权
  const segWt = cls === 1 ? 0 : 1;
  addLine(dec(r[3]), wt, segWt);
}
for (const s of String(G.streets || '').split('!')) {
  if (s) addLine(dec(s), 1.0, 1);
}

// 3×3 平滑路网密度
const rdBlur = new Float32Array(N);
for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
    let sum = 0, wsum = 0;
    for (let dj = -1; dj <= 1; dj++) {
      const jj = j + dj; if (jj < 0 || jj >= H) continue;
      for (let di = -1; di <= 1; di++) {
        const ii = i + di; if (ii < 0 || ii >= W) continue;
        const w = (di === 0 && dj === 0) ? 2.5 : (di === 0 || dj === 0) ? 1.0 : 0.6;
        sum += rdLen[jj * W + ii] * w;
        wsum += w;
      }
    }
    rdBlur[j * W + i] = sum / wsum;
  }
}

// ---------- 4. 卫星扫描先验（乌江镇/化工园、郑蒲港、和县经开区） ----------
const satBuilt = new Float32Array(N);
const MS_PR = { lon0: 117.835, lat0: 32.07, kx: 390.61, ky: 440.27 };
const ms2nj = (mx, my) => {
  const lon = MS_PR.lon0 + mx / MS_PR.kx;
  const lat = MS_PR.lat0 - my / MS_PR.ky;
  return llW(lat, lon);
};
const loadSat = (file, box, [lpMin, gpMax], wt) => {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', file), 'utf8'));
  const raw = new Set();
  for (const c of j.cells || []) {
    if (c[0] < box[0] || c[0] >= box[1] || c[1] < box[2] || c[1] >= box[3]) continue;
    if (c[7] > lpMin && c[6] < gpMax) raw.add(c[0] + ',' + c[1]);
  }
  // 腐蚀孤立噪点
  let kept = 0;
  for (const k of raw) {
    const [mx, my] = k.split(',').map(Number);
    let nb = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (raw.has((mx + dx) + ',' + (my + dy))) nb++;
    if (nb < 2) continue;
    const p = ms2nj(mx + 0.5, my + 0.5);
    const ix = Math.floor(p[0]), iy = Math.floor(p[1]);
    if (ix >= 0 && ix < W && iy >= 0 && iy < H) {
      satBuilt[iy * W + ix] = Math.max(satBuilt[iy * W + ix], wt);
      kept++;
    }
  }
  return kept;
};
const satCnt = {
  wujiang: loadSat('sat-scan-wujiang.json', [240, 253, 82, 97], [0.45, 0.78], 1.0),
  chem: loadSat('sat-scan-wujiang.json', [236, 252, 99, 114], [0.38, 0.82], 1.0),
  zpg: loadSat('sat-scan-zpg.json', [187, 205, 179, 199], [0.30, 0.88], 1.0),
  edz: loadSat('sat-scan-edz.json', [200, 216, 129, 147], [0.42, 0.80], 1.0),
};
// 姥桥镇老街（sat-scan 对灰瓦不敏感，沿用 fix-centers-v39.mjs 手工核定轮廓）
for (const [mx, my] of [
  [182,204],[183,204],[184,204],[185,204],[186,204],
  [182,205],[183,205],[184,205],[185,205],[186,205],
  [183,206],[184,206],[185,206],[186,206],[184,207],[185,207],
]) {
  const p = ms2nj(mx + 0.5, my + 0.5);
  const ix = Math.floor(p[0]), iy = Math.floor(p[1]);
  if (ix >= 0 && ix < W && iy >= 0 && iy < H) satBuilt[iy * W + ix] = 1.0;
}
console.log('卫星实测建成格:', satCnt);

// ---------- 5. 马鞍山既有贴路网先验（形状引导，非直接膨胀） ----------
const msPrior = new Uint8Array(N);
for (const pt of CM.MS27_URBAN || []) {
  const p = ms2nj(pt[0] + 0.5, pt[1] + 0.5);
  const ix = Math.floor(p[0]), iy = Math.floor(p[1]);
  if (ix >= 0 && ix < W && iy >= 0 && iy < H) msPrior[iy * W + ix] = 1;
}
// 同时纳入 data_ms 的 r=0.09 细格（不含卫星已替换区）
const msMap = CM.MAP_LIST.find(m => m.id === 'ms');
for (const ct of (msMap && msMap.data && msMap.data.centers) || []) {
  if (ct.r > 0.2) continue;
  const p = ms2nj(ct.x, ct.y);
  const ix = Math.floor(p[0]), iy = Math.floor(p[1]);
  if (ix >= 0 && ix < W && iy >= 0 && iy < H) msPrior[iy * W + ix] = 1;
}

// ---------- 6. 综合建成证据得分 evidence[c] ----------
const evidence = new Float32Array(N);
for (let c = 0; c < N; c++) {
  if (blocked[c]) { evidence[c] = -1e9; continue; }
  const rl = rdLen[c], rb = rdBlur[c], seg = rdSeg[c];
  const rdPart = Math.min(2.6, rl * 0.55) + Math.min(1.8, rb * 0.65) + Math.min(1.4, seg * 0.28);
  const luPart = luAny[c] ? 1.85 : 0;
  const satPart = satBuilt[c] > 0 ? 3.2 * satBuilt[c] : 0;
  const msPart = msPrior[c] ? 0.95 : 0;
  evidence[c] = rdPart + luPart + satPart + msPart;
}

// ---------- 7. 三城分城/分镇校准表 ----------
// 字段：[名称, 账户, lat, lon, 是否GCJ, 搜索半径(格), km2_2027, km2_2000, popDens, jobsDens, kind]
// kind: 'core' | 'res' | 'ind' | 'mix' | 'campus' | 'sat'
const CLUSTERS = [
  // ========== 南京主城及近郊（2027 约 605 km²，2000 约 310 km²）==========
  ['新街口·鼓楼老城', 'nj', 32.044, 118.784, false, 18, 42, 40, 26000, 26000, 'core'],
  ['鼓楼北·下关', 'nj', 32.088, 118.758, false, 16, 26, 22, 22000, 14000, 'core'],
  ['玄武东·孝陵卫', 'nj', 32.042, 118.842, false, 16, 24, 18, 19000, 14000, 'mix'],
  ['秦淮东·光华路', 'nj', 32.020, 118.828, false, 16, 26, 20, 22000, 16000, 'mix'],
  ['夫子庙·老城南', 'nj', 32.012, 118.785, false, 14, 18, 18, 25000, 17000, 'core'],
  ['河西北·莫愁湖', 'nj', 32.036, 118.742, false, 14, 18, 15, 22000, 15000, 'core'],
  ['河西CBD·奥体', 'nj', 32.004, 118.726, false, 15, 20, 6, 20000, 22000, 'core'],
  ['河西南·鱼嘴', 'nj', 31.982, 118.700, false, 14, 16, 1.5, 19000, 13000, 'mix'],
  ['江心洲', 'nj', 32.025, 118.698, false, 12, 6, 1, 12000, 6000, 'res'],
  ['雨花台·南京南站', 'nj', 31.976, 118.790, false, 16, 28, 12, 19000, 22000, 'core'],
  ['铁心桥·西善桥', 'nj', 31.958, 118.732, false, 16, 18, 6, 14000, 16000, 'mix'],
  ['板桥·梅山', 'nj', 31.918, 118.645, false, 18, 26, 10, 12000, 14000, 'ind'],
  ['迈皋桥·燕子矶', 'nj', 32.126, 118.818, false, 16, 26, 14, 18000, 14000, 'mix'],
  ['栖霞·经开区', 'nj', 32.148, 118.895, false, 18, 28, 8, 9000, 18000, 'ind'],
  ['仙林大学城', 'nj', 32.104, 118.920, false, 18, 28, 5, 13000, 14000, 'campus'],
  ['马群·麒麟', 'nj', 32.056, 118.902, false, 16, 20, 6, 15000, 11000, 'res'],
  ['八卦洲', 'nj', 32.192, 118.830, false, 14, 4, 1.5, 9000, 5000, 'res'],
  ['江宁东山·百家湖', 'nj', 31.946, 118.832, false, 18, 36, 15, 18000, 16000, 'core'],
  ['江宁开发区·九龙湖', 'nj', 31.912, 118.804, false, 20, 44, 10, 13000, 18000, 'ind'],
  ['江宁大学城·淳化', 'nj', 31.916, 118.906, false, 18, 26, 5, 13000, 12000, 'campus'],
  ['谷里', 'nj', 31.864, 118.690, false, 12, 4.5, 1.5, 8000, 6000, 'res'],
  ['桥北·泰山顶山', 'nj', 32.138, 118.718, false, 18, 36, 14, 19000, 13000, 'mix'],
  ['江北新区核心区', 'nj', 32.078, 118.668, false, 16, 18, 3, 15000, 17000, 'core'],
  ['浦口江浦', 'nj', 32.056, 118.625, false, 16, 24, 12, 16000, 12000, 'mix'],
  ['大厂·盘城', 'nj', 32.222, 118.738, false, 18, 34, 18, 12000, 18000, 'ind'],
  ['禄口空港新城', 'nj', 31.776, 118.862, false, 18, 20, 4, 11000, 14000, 'ind'],

  // ========== 南京远郊卫星城与重点镇（2027 约 205 km²，2000 约 75 km²）==========
  ['桥林新城', 'nj', 31.950, 118.534, false, 16, 14, 3, 11000, 13000, 'ind'],
  ['星甸', 'nj', 32.034, 118.446, false, 12, 4.5, 2, 9000, 7000, 'res'],
  ['汤泉', 'nj', 32.090, 118.513, false, 12, 4.5, 2, 9000, 7000, 'res'],
  ['永宁', 'nj', 32.134, 118.567, false, 12, 4, 2, 9000, 7000, 'res'],
  ['六合雄州·龙池', 'nj', 32.332, 118.828, false, 18, 34, 16, 15000, 13000, 'core'],
  ['龙袍', 'nj', 32.205, 118.949, false, 12, 3, 1.5, 8000, 6000, 'res'],
  ['横梁', 'nj', 32.321, 118.925, false, 12, 3, 1.5, 8000, 6000, 'res'],
  ['竹镇', 'nj', 32.502, 118.676, false, 12, 3.5, 1.8, 8500, 5500, 'res'],
  ['程桥', 'nj', 32.385, 118.732, false, 12, 2.5, 1.2, 8000, 5500, 'res'],
  ['冶山六合', 'nj', 32.515, 118.842, false, 10, 2, 1, 7500, 6000, 'ind'],
  ['金牛湖', 'nj', 32.468, 118.959, false, 12, 3, 1.2, 8500, 6500, 'res'],
  ['龙潭新城', 'nj', 32.181, 119.058, false, 16, 18, 5, 9500, 14000, 'ind'],
  ['汤山', 'nj', 32.060, 119.053, false, 14, 10, 3.5, 11000, 10000, 'mix'],
  ['湖熟', 'nj', 31.863, 118.975, false, 12, 5, 2.5, 9000, 7500, 'res'],
  ['江宁滨江', 'nj', 31.856, 118.590, false, 16, 12, 2.5, 10000, 13000, 'ind'],
  ['铜井', 'nj', 31.793, 118.552, false, 12, 4.5, 2, 9500, 9500, 'ind'],
  ['横溪', 'nj', 31.723, 118.777, false, 12, 4, 2, 9000, 7000, 'res'],
  ['溧水永阳', 'nj', 31.662, 119.039, false, 18, 30, 12, 14000, 12000, 'core'],
  ['溧水柘塘', 'nj', 31.756, 118.914, false, 16, 14, 3, 10000, 13000, 'ind'],
  ['石湫', 'nj', 31.651, 118.901, false, 12, 3.5, 1.5, 8500, 7000, 'res'],
  ['洪蓝', 'nj', 31.611, 118.979, false, 12, 3.5, 1.5, 8500, 7000, 'res'],
  ['东屏', 'nj', 31.678, 119.124, false, 12, 3, 1.2, 8000, 6500, 'res'],
  ['白马', 'nj', 31.578, 119.152, false, 12, 2.5, 1, 8000, 6000, 'res'],
  ['高淳淳溪·古柏', 'nj', 31.348, 118.894, false, 18, 26, 11, 14000, 11000, 'core'],
  ['高淳桠溪', 'nj', 31.371, 119.161, false, 12, 3, 1.5, 8500, 6000, 'res'],
  ['固城', 'nj', 31.362, 118.976, false, 10, 2.5, 1.2, 8000, 5500, 'res'],
  ['漆桥', 'nj', 31.385, 119.028, false, 10, 2, 1, 7500, 5500, 'res'],
  ['东坝', 'nj', 31.298, 119.058, false, 10, 2.5, 1.2, 8000, 5500, 'res'],
  ['阳江', 'nj', 31.288, 118.782, false, 10, 2.5, 1.2, 8000, 5500, 'res'],

  // ========== 句容（归 nj 账户，2027 约 64 km²，2000 约 25 km²）==========
  ['句容主城', 'nj', 31.948, 119.166, false, 18, 28, 12, 14000, 12000, 'core'],
  ['宝华新城', 'nj', 32.142, 119.038, false, 14, 12, 3, 13000, 10000, 'mix'],
  ['下蜀', 'nj', 32.171, 119.180, false, 12, 6, 2.5, 9500, 10000, 'ind'],
  ['郭庄', 'nj', 31.808, 119.031, false, 12, 6, 2.5, 9500, 9000, 'mix'],
  ['黄梅', 'nj', 32.012, 119.145, false, 12, 4, 1.5, 9000, 7500, 'res'],
  ['边城', 'nj', 32.085, 119.175, false, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['后白', 'nj', 31.807, 119.184, false, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['天王', 'nj', 31.748, 119.207, false, 10, 2.5, 1.2, 8000, 6000, 'res'],

  // ========== 马鞍山全境（2027 约 214 km²，2000 约 105 km²）==========
  ['马鞍山主城', 'ms', 31.694, 118.506, true, 22, 52, 38, 21000, 18000, 'core'],
  ['慈湖·马钢', 'ms', 31.745, 118.510, true, 16, 16, 10, 9000, 20000, 'ind'],
  ['霍里·秀山新区', 'ms', 31.682, 118.560, true, 14, 13, 1.5, 14000, 10000, 'mix'],
  ['雨山经开·银塘', 'ms', 31.622, 118.485, true, 16, 16, 2.5, 9000, 16000, 'ind'],
  ['向山', 'ms', 31.662, 118.615, true, 10, 4, 2, 10000, 9000, 'ind'],
  ['当涂县城·经开', 'ms', 31.555, 118.492, true, 18, 22, 10, 14000, 12000, 'core'],
  ['太白', 'ms', 31.495, 118.462, true, 10, 3.5, 1.8, 8500, 6500, 'res'],
  ['护河', 'ms', 31.425, 118.485, true, 10, 2.5, 1.2, 8000, 5500, 'res'],
  ['石桥', 'ms', 31.380, 118.565, true, 10, 2, 1, 7500, 5500, 'res'],
  ['乌溪', 'ms', 31.452, 118.612, true, 10, 2, 1, 7500, 5500, 'res'],
  ['年陡', 'ms', 31.530, 118.580, true, 10, 3.5, 1.2, 8500, 8000, 'ind'],
  ['塘南', 'ms', 31.440, 118.705, true, 10, 2, 1, 7500, 5500, 'res'],
  ['大陇', 'ms', 31.530, 118.680, true, 10, 1.8, 1, 7500, 5500, 'res'],
  ['湖阳', 'ms', 31.472, 118.758, true, 10, 1.5, 0.8, 7000, 5000, 'res'],
  ['博望', 'ms', 31.558, 118.842, true, 14, 8, 2.5, 11000, 11000, 'ind'],
  ['丹阳', 'ms', 31.608, 118.738, true, 10, 4.5, 1.8, 9500, 9000, 'ind'],
  ['新市', 'ms', 31.538, 118.745, true, 10, 3, 1.2, 8500, 8500, 'ind'],
  ['郑蒲港新区', 'ms', 31.645, 118.338, false, 14, 11, 0.8, 9500, 12000, 'sat'],
  ['姥桥', 'ms', 31.602, 118.308, false, 8, 2.5, 1.2, 9000, 6500, 'sat'],
  ['和县历阳·经开', 'ms', 31.725, 118.360, true, 14, 15, 6, 13000, 11000, 'sat'],
  ['乌江镇区', 'ms', 31.868, 118.465, false, 9, 3.5, 1.8, 9500, 7500, 'sat'],
  ['乌江化工园', 'ms', 31.829, 118.461, false, 9, 3.5, 0.8, 7000, 12000, 'sat'],
  ['香泉', 'ms', 31.798, 118.318, true, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['石杨', 'ms', 31.868, 118.232, true, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['善厚', 'ms', 31.788, 118.188, true, 10, 2, 1, 7500, 5500, 'res'],
  ['西埠', 'ms', 31.678, 118.282, true, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['功桥', 'ms', 31.622, 118.208, true, 10, 2, 1, 7500, 5500, 'res'],
  ['白桥', 'ms', 31.552, 118.248, true, 10, 2, 1, 7500, 5500, 'res'],
  ['沈巷', 'ms', 31.482, 118.198, true, 12, 3.5, 1.5, 9000, 7500, 'res'],
  ['含山环峰', 'ms', 31.734, 118.100, true, 16, 15, 7, 13000, 11000, 'core'],
  ['林头', 'ms', 31.628, 118.082, true, 10, 3.5, 1.8, 9000, 7000, 'res'],
  ['铜闸', 'ms', 31.578, 118.138, true, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['运漕', 'ms', 31.498, 118.102, true, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['清溪', 'ms', 31.768, 118.020, true, 10, 2.5, 1.2, 8000, 6000, 'res'],
  ['仙踪', 'ms', 31.842, 118.062, true, 10, 2, 1, 7500, 5500, 'res'],
  ['昭关', 'ms', 31.812, 118.148, true, 10, 2, 1, 7500, 5500, 'res'],
  ['陶厂', 'ms', 31.678, 118.020, true, 10, 2, 1, 7500, 5500, 'res'],

  // ========== 滁州图幅内 6 区县（2027 约 196 km²，2000 约 69 km²）==========
  ['滁州琅琊老城', 'cz', 32.3060, 118.3120, true, 18, 40, 22, 19000, 15000, 'core'],
  ['滁州城北经开区', 'cz', 32.3340, 118.2930, true, 16, 18, 7, 10000, 18000, 'ind'],
  ['南谯新城·龙蟠', 'cz', 32.2452, 118.3291, true, 16, 22, 5, 15000, 11000, 'mix'],
  ['苏滁产业园·大王', 'cz', 32.2650, 118.3950, true, 18, 26, 2, 10000, 18000, 'ind'],
  ['腰铺·滁州高铁站', 'cz', 32.1997, 118.3217, true, 12, 7, 1, 11000, 10000, 'mix'],
  ['乌衣（南谯）', 'cz', 32.2005, 118.4260, true, 12, 8, 2.5, 11000, 8000, 'mix'],
  ['汊河新城·汊河', 'cz', 32.2253, 118.5888, true, 16, 12, 2.5, 11000, 11000, 'mix'],
  ['全椒襄河', 'cz', 32.0727, 118.2737, true, 16, 19, 7.5, 13000, 10000, 'core'],
  ['来安新安', 'cz', 32.4542, 118.4311, true, 16, 17, 6.5, 13000, 10000, 'core'],
  ['水口', 'cz', 32.3265, 118.4712, true, 10, 3.5, 1.5, 8500, 7000, 'res'],
  ['沙河', 'cz', 32.4270, 118.2544, true, 10, 2, 1, 8000, 6000, 'res'],
  ['施官', 'cz', 32.4609, 118.5735, true, 10, 2, 1, 8000, 6000, 'res'],
  ['张八岭', 'cz', 32.5061, 118.2130, true, 10, 1.8, 0.9, 7500, 5500, 'res'],
  ['珠龙', 'cz', 32.5600, 118.1600, true, 10, 1.8, 0.9, 7500, 5500, 'res'],
  ['施集', 'cz', 32.4800, 118.1000, true, 10, 1.5, 0.8, 7500, 5500, 'res'],
  ['大柳', 'cz', 32.3900, 118.3700, true, 10, 1.5, 0.8, 7500, 5500, 'res'],
  ['古河', 'cz', 31.9080, 117.9685, true, 10, 2.2, 1, 8000, 6000, 'res'],
  ['大墅', 'cz', 32.0202, 117.9418, true, 10, 2.2, 1, 8000, 6000, 'res'],
  ['武岗', 'cz', 31.9700, 118.2000, true, 10, 1.5, 0.8, 7500, 5500, 'res'],
  ['二郎口', 'cz', 32.0900, 118.1200, true, 10, 1.5, 0.8, 7500, 5500, 'res'],
  ['马厂', 'cz', 32.1600, 118.1100, true, 10, 1.5, 0.8, 7500, 5500, 'res'],
  ['石沛', 'cz', 32.1900, 118.0200, true, 10, 1.5, 0.8, 7500, 5500, 'res'],
  ['十字', 'cz', 32.0900, 118.3500, true, 10, 1.8, 0.8, 7500, 6000, 'res'],
  ['秦栏', 'cz', 32.6035, 119.1701, true, 10, 3.5, 1.5, 9000, 9500, 'ind'],
  ['冶山天长', 'cz', 32.6098, 119.0151, true, 10, 2, 1, 8000, 7500, 'ind'],
  ['三界', 'cz', 32.5766, 118.1194, true, 10, 1.8, 0.9, 7500, 5500, 'res'],
];

// ---------- 8. 优先队列贴路生长算法 ----------
const heapPush = (h, item) => {
  h.push(item);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p][0] >= item[0]) break;
    h[i] = h[p]; h[p] = item; i = p;
  }
};
const heapPop = (h) => {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] > h[m][0]) m = l;
      if (r < h.length && h[r][0] > h[m][0]) m = r;
      if (m === i) break;
      const t = h[m]; h[m] = h[i]; h[i] = t; i = m;
    }
  }
  return top;
};

// 全局已分配表：记录每格所属 cluster 及 2000/2027 状态
const owner = new Int16Array(N).fill(-1);
const is27 = new Uint8Array(N);
const is00 = new Uint8Array(N);
const cellMeta = new Map(); // cellIdx -> { popDens, jobsDens, dist, maxR, kind }

const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const stats = [];

CLUSTERS.forEach((cl, idx) => {
  const [name, acc, lat, lon, isGcj, maxR, km2_27, km2_00, popD, jobsD, kind] = cl;
  const pt = isGcj ? llGcj(lat, lon) : llW(lat, lon);
  const sx = pt[0], sy = pt[1];
  if (sx < 1 || sy < 1 || sx >= W - 1 || sy >= H - 1) {
    stats.push({ name, acc, target27: Math.round(km2_27 / CELL_KM2), got27: 0, got00: 0, note: 'out' });
    return;
  }

  const target27 = Math.max(4, Math.round(km2_27 / CELL_KM2));
  const target00 = Math.max(2, Math.min(target27, Math.round(km2_00 / CELL_KM2)));

  // 计算得分函数：综合地理证据 + 温和距离衰减（卫星先验区大幅提高卫星权重）
  const scoreAt = (c) => {
    if (blocked[c]) return -1e9;
    const i = c % W, j = (c / W) | 0;
    const d = Math.hypot(i + 0.5 - sx, j + 0.5 - sy);
    if (d > maxR) return -1e9;
    const ev = evidence[c];
    // 距离衰减只作为软引导，保证相同路网条件下优先围绕镇心聚集
    const distPen = (d / maxR) * (d / maxR) * 1.15;
    if (kind === 'sat') {
      const satBoost = satBuilt[c] > 0 ? 4.5 : -0.6;
      return ev + satBoost - distPen * 1.3;
    }
    return ev - distPen;
  };

  // 找种子格：在距离 ≤ min(8, maxR) 内选最高分且未被占用的格
  const seedR = Math.min(8, maxR);
  let seed = -1, bestS = -1e8;
  for (let j = Math.max(0, Math.floor(sy - seedR)); j <= Math.min(H - 1, Math.ceil(sy + seedR)); j++) {
    for (let i = Math.max(0, Math.floor(sx - seedR)); i <= Math.min(W - 1, Math.ceil(sx + seedR)); i++) {
      const c = j * W + i;
      if (blocked[c] || owner[c] !== -1) continue;
      if (Math.hypot(i + 0.5 - sx, j + 0.5 - sy) > seedR) continue;
      const s = scoreAt(c);
      if (s > bestS) { bestS = s; seed = c; }
    }
  }
  if (seed < 0) {
    stats.push({ name, acc, target27, got27: 0, got00: 0, note: 'no-seed' });
    return;
  }

  // 优先队列向 8 邻域贴路网扩张
  const pq = [[scoreAt(seed), seed]];
  const visited = new Uint8Array(0);
  const visSet = new Set([seed]);
  const picked = [];
  while (pq.length && picked.length < target27) {
    const [sc, c] = heapPop(pq);
    if (owner[c] !== -1) continue;
    // 软下限：如果完全无道路无用地无卫星先验（得分极低）且已达到一定规模，停止盲目吃农田
    const hasEvidence = rdLen[c] > 0.05 || luAny[c] || satBuilt[c] > 0 || msPrior[c] > 0;
    if (!hasEvidence && picked.length >= Math.round(target27 * 0.45) && sc < -0.5) continue;
    owner[c] = idx;
    is27[c] = 1;
    picked.push(c);
    const ci = c % W, cj = (c / W) | 0;
    for (const [dx, dy] of DIRS8) {
      const ni = ci + dx, nj = cj + dy;
      if (ni < 0 || ni >= W || nj < 0 || nj >= H) continue;
      const nc = nj * W + ni;
      if (visSet.has(nc) || blocked[nc] || owner[nc] !== -1) continue;
      const ns = scoreAt(nc);
      if (ns < -1e8) continue;
      visSet.add(nc);
      heapPush(pq, [ns, nc]);
    }
  }

  // 如果由于孤立道路断裂导致没达到目标面积，在 maxR 内补采最高分道路/用地格（绝不吃纯农田）
  if (picked.length < target27) {
    const cands = [];
    for (let j = Math.max(0, Math.floor(sy - maxR)); j <= Math.min(H - 1, Math.ceil(sy + maxR)); j++) {
      for (let i = Math.max(0, Math.floor(sx - maxR)); i <= Math.min(W - 1, Math.ceil(sx + maxR)); i++) {
        const c = j * W + i;
        if (blocked[c] || owner[c] !== -1) continue;
        if (!(rdLen[c] > 0.08 || luAny[c] || satBuilt[c] > 0 || msPrior[c] > 0)) continue;
        const s = scoreAt(c);
        if (s > -1e8) cands.push([s, c]);
      }
    }
    cands.sort((a, b) => b[0] - a[0]);
    for (const [, c] of cands) {
      if (picked.length >= target27) break;
      owner[c] = idx;
      is27[c] = 1;
      picked.push(c);
    }
  }

  // 2000 年历史核心子集：按「到种子中心距离 + 证据强度」排序取前 target00 格
  const ordered00 = picked.slice().sort((a, b) => {
    const da = Math.hypot((a % W) + 0.5 - sx, ((a / W) | 0) + 0.5 - sy);
    const db = Math.hypot((b % W) + 0.5 - sx, ((b / W) | 0) + 0.5 - sy);
    return (da - evidence[a] * 0.6) - (db - evidence[b] * 0.6);
  });
  let got00 = 0;
  for (let k = 0; k < Math.min(target00, ordered00.length); k++) {
    is00[ordered00[k]] = 1;
    got00++;
  }

  for (const c of picked) {
    const d = Math.hypot((c % W) + 0.5 - sx, ((c / W) | 0) + 0.5 - sy);
    cellMeta.set(c, { popDens: popD, jobsDens: jobsD, dist: d, maxR, kind });
  }
  stats.push({ name, acc, target27, got27: picked.length, got00 });
});

// ---------- 9. 轻度形态学修补：填补 ≥3 个 4 邻域建成格围住的单格空洞 ----------
let filled = 0;
const fillList = [];
for (let j = 1; j < H - 1; j++) {
  for (let i = 1; i < W - 1; i++) {
    const c = j * W + i;
    if (is27[c] || blocked[c]) continue;
    let nb = 0, nb00 = 0, ref = -1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = (j + dy) * W + (i + dx);
      if (is27[nc]) { nb++; if (ref < 0) ref = nc; }
      if (is00[nc]) nb00++;
    }
    if (nb >= 3 && ref >= 0) {
      fillList.push([c, ref, nb00 >= 3]);
    }
  }
}
for (const [c, ref, f00] of fillList) {
  is27[c] = 1;
  owner[c] = owner[ref];
  cellMeta.set(c, cellMeta.get(ref));
  if (f00) is00[c] = 1;
  filled++;
}
console.log('填补单格内孔:', filled);

// ---------- 10. 生成密度与扁平数组 CM.MSNJ_URBAN ----------
// city.js 阈值判定：(p + jb) > 2600；考虑噪声下限 ~0.68 与林地系数 (1 - 0.6*wood)
const out = [];
let cnt27 = 0, cnt00 = 0, roadHit = 0;
for (let c = 0; c < N; c++) {
  if (!is27[c]) continue;
  const i = c % W, j = (c / W) | 0;
  const m = cellMeta.get(c);
  if (!m) continue;
  cnt27++;
  if (rdLen[c] > 0.05 || luAny[c] || satBuilt[c] > 0 || msPrior[c] > 0) roadHit++;

  // 用地微调住职比
  let pW = m.popDens, jW = m.jobsDens;
  if (luInd[c] && !luRes[c]) { pW *= 0.45; jW *= 1.45; }
  else if (luCom[c] && !luRes[c]) { pW *= 0.7; jW *= 1.35; }
  else if (luRes[c] && !luInd[c] && !luCom[c]) { pW *= 1.2; jW *= 0.65; }

  // 距组团中心越近密度越高，保证城心-近郊-边缘真实梯度
  const t = Math.min(1, m.dist / Math.max(2, m.maxR));
  const grad = 1.28 - 0.52 * t;
  const woodK = Math.max(0.4, 1 - 0.6 * (city.wood[c] || 0));
  let p27 = pW * grad * CELL_KM2 * 2.2;
  let j27 = jW * grad * CELL_KM2 * 2.2;
  const minSum = 4900 / woodK;
  if (p27 + j27 < minSum) {
    const k = minSum / Math.max(1, p27 + j27);
    p27 *= k; j27 *= k;
  }

  let p0 = 0, j0 = 0;
  if (is00[c]) {
    cnt00++;
    p0 = p27 * 0.88;
    j0 = j27 * 0.88;
    const min0 = 4700 / woodK;
    if (p0 + j0 < min0) {
      const k = min0 / Math.max(1, p0 + j0);
      p0 *= k; j0 *= k;
    }
  } else {
    // 2000 年尚未建成的新区，密度压低到阈值以下
    p0 = p27 * 0.05;
    j0 = j27 * 0.05;
  }

  out.push(
    i, j,
    Math.max(1, Math.round(p0 / 100)),
    Math.max(1, Math.round(j0 / 100)),
    Math.max(1, Math.round(p27 / 100)),
    Math.max(1, Math.round(j27 / 100))
  );
}

const byAcc = { nj: [0, 0], ms: [0, 0], cz: [0, 0] };
for (const s of stats) {
  byAcc[s.acc][0] += s.got00;
  byAcc[s.acc][1] += s.got27;
}
console.log('=== 生成汇总 ===');
console.log(`总格数 2027=${cnt27} (${(cnt27 * CELL_KM2).toFixed(1)} km²), 2000=${cnt00} (${(cnt00 * CELL_KM2).toFixed(1)} km²)`);
console.log(`贴路网/OSM用地/卫星实测命中率: ${((roadHit / Math.max(1, cnt27)) * 100).toFixed(1)}%`);
for (const [k, [c0, c27]] of Object.entries(byAcc)) {
  console.log(`  [${k}] 2000: ${(c0 * CELL_KM2).toFixed(1)} km² | 2027: ${(c27 * CELL_KM2).toFixed(1)} km²`);
}
console.log('=== 重点组团检查 ===');
for (const s of stats) {
  if (/乌江|秀山|郑蒲港|姥桥|滁州|苏滁|汊河|全椒|来安|江北新区核心|九龙湖|禄口|六合雄州|高淳淳溪|溧水永阳|马鞍山主城|当涂县城|博望/.test(s.name)) {
    console.log(`  [${s.acc}] ${s.name.padEnd(14)} 2000: ${(s.got00 * CELL_KM2).toFixed(1).padStart(5)} km² | 2027: ${(s.got27 * CELL_KM2).toFixed(1).padStart(5)} km² (目标 ${(s.target27 * CELL_KM2).toFixed(1)} km²)`);
  }
}

const body = `'use strict';
// 宁马滁三城统一逐格（r = 0.09）贴路网/卫星图建成区掩膜（由 tools/build-msnj-urban.mjs 生成）。
// 数据来源：geo_msnj.js 道路与街巷、OSM 建成用地多边形（7,640 个）、高德卫星影像实测（乌江/郑蒲港/和县经开区）与马鞍山路网先验。
// 格式：[x, y, p0, j0, p27, j27, ...] （单位：百人 / 百岗位；2027=${cnt27} 格≈${(cnt27 * CELL_KM2).toFixed(1)} km²，2000=${cnt00} 格≈${(cnt00 * CELL_KM2).toFixed(1)} km²）。
(function (CM) {
  CM.MSNJ_URBAN = [${out.join(',')}];
})(window.CM);
`;
fs.writeFileSync(OUT_FILE, body, 'utf8');
console.log('已写入', OUT_FILE, `${(body.length / 1024).toFixed(1)} KB`);
