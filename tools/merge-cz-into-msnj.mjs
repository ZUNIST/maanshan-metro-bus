// 把 geo_cz（滁州全域图）里属于「滁州 6 区县」的对应部分合并进 geo_msnj（宁马双城图）。
// 背景：msnj 图的滁州辖区原本标成 passOnly（不可设站），只有边缘零星路网（323 条道路）。
// 需求（2026-12-19）：滁州辖区改为可建设，路网直接用滁州图对应部分。
// 做法：用 cz 的 admin（level 6，6 个区县）栅格化成 msnj 格网掩码 → 把 cz 的 roads/streets/water/rail/parks/woods/places
//       重投影到 msnj 网格（cz 投影 381.73/446.04 格每度，msnj 377.7/444.1，按经纬度换算）→
//       去掉 msnj 原在掩码内的同类要素 → 追加 cz 投影后的要素 → 重写 geo_msnj.js。
// 用法：node tools/merge-cz-into-msnj.mjs [--dry]
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DRY = process.argv.includes('--dry');
const MS = path.join(ROOT, 'city-and-metro-bus', 'js', 'geo_msnj.js');
const CZ = path.join(ROOT, 'city-and-metro-bus', 'js', 'geo_cz.js');
const BAK = process.env.CM_CZ_BAK || path.resolve(ROOT, '..', 'osm-cache-njlines', 'geo_msnj.before-cz.js');
const TARGET = ['来安县', '全椒县', '南谯区', '琅琊区', '天长市', '明光市'];

// ---------- 编解码（与 js/geo.js 的 dec/enc 完全一致） ----------
function dec(s, from = 0) {
  const out = []; let i = from, x = 0, y = 0;
  while (i < s.length) {
    let r = 0, sh = 0, b;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    x += (r & 1) ? ~(r >> 1) : (r >> 1);
    r = 0; sh = 0;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    y += (r & 1) ? ~(r >> 1) : (r >> 1);
    out.push(x / 64, y / 64);
  }
  return out;
}
function enc(flat) {
  let s = '', px = 0, py = 0;
  const put = (v) => { let u = v < 0 ? ~(v << 1) : (v << 1); while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; } s += String.fromCharCode(u + 63); };
  for (let k = 0; k + 1 < flat.length; k += 2) {
    const x = Math.round(flat[k] * 64), y = Math.round(flat[k + 1] * 64);
    put(x - px); px = x; put(y - py); py = y;
  }
  return s;
}
const xform = (flat, fn) => { const o = new Array(flat.length); for (let k = 0; k + 1 < flat.length; k += 2) { const q = fn(flat[k], flat[k + 1]); o[k] = q[0]; o[k + 1] = q[1]; } return o; };

// ---------- 载入 ----------
const loadGeo = (f, key) => { const s = { console }; s.window = s; s.CM = { GEOS: {} }; vm.createContext(s); vm.runInContext(fs.readFileSync(f, 'utf8'), s); return s.CM.GEOS[key]; };
const G = loadGeo(MS, 'msnj'), C = loadGeo(CZ, 'cz');
const W = G.w || 540, H = G.h || 630;

// cz 格 → msnj 格（按经纬度）
const CXP = C.proj, MP = G.proj;
const cz2ms = (xc, yc) => {
  const lon = CXP.lon0 + xc / CXP.kx, lat = CXP.lat0 - yc / CXP.ky;
  return [(lon - MP.lon0) * MP.kx, (MP.lat0 - lat) * MP.ky];
};
const msIn = (x, y) => x >= -2 && y >= -2 && x <= W + 2 && y <= H + 2;

// ---------- 滁州 6 区县 掩码（在 msnj 格网上栅格化 cz 的 level 6 多边形） ----------
const mask = new Uint8Array(W * H);
const rasterRing = (flat) => {
  const n = flat.length / 2; if (n < 3) return;
  let minY = 1e9, maxY = -1e9;
  for (let k = 1; k < flat.length; k += 2) { if (flat[k] < minY) minY = flat[k]; if (flat[k] > maxY) maxY = flat[k]; }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5; const xs = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = flat[2 * i + 1], yj = flat[2 * j + 1], xi = flat[2 * i], xj = flat[2 * j];
      if ((yi > cy) !== (yj > cy)) xs.push(xi + (cy - yi) / (yj - yi) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xa; x <= xb; x++) mask[y * W + x] = 1;
    }
  }
};
let adminHit = 0;
for (const r of C.admin || []) {
  if (r[0] !== 6) continue;
  const nm = C.names[r[1]]; if (!TARGET.includes(nm)) continue;
  adminHit++;
  for (const seg of r.slice(2)) {
    if (!seg || seg[0] !== 'o') continue;        // 只填外环（内环不挖空，宁多勿少）
    rasterRing(xform(dec(seg, 1), cz2ms));
  }
}
let maskCells = 0; for (let i = 0; i < mask.length; i++) maskCells += mask[i];
const cellAt = (x, y) => { const cx = Math.floor(x), cy = Math.floor(y); if (cx < 0 || cy < 0 || cx >= W || cy >= H) return 0; return mask[cy * W + cx]; };

// 折线/环的中心点（取顶点中点）是否落在掩码内
const midIn = (flat) => { const n = flat.length >> 1; if (!n) return false; const i = n >> 1; return !!cellAt(flat[2 * i], flat[2 * i + 1]); };
const insideCount = (flat) => { let c = 0, n = 0; for (let k = 0; k + 1 < flat.length; k += 2) { n++; c += cellAt(flat[k], flat[k + 1]); } return [c, n]; };
const anyIn = (flat) => { for (let k = 0; k + 1 < flat.length; k += 2) if (cellAt(flat[k], flat[k + 1])) return true; return false; };

// ---------- names 合并 ----------
const names = (G.names || ['']).slice();
const nameMap = new Map(names.map((n, i) => [n, i]));
const nm = (s) => { s = (s || '').trim(); if (!s) return 0; if (nameMap.has(s)) return nameMap.get(s); names.push(s); nameMap.set(s, names.length - 1); return names.length - 1; };

const stat = { roads: [0, 0], streets: [0, 0], waterLine: [0, 0], waterPoly: [0, 0], rail: [0, 0], parks: [0, 0], woods: [0, 0], reserves: [0, 0], places: [0, 0] };

// ---------- 1. roads：去掉 msnj 掩码内旧路，加入 cz 投影后的路 ----------
{
  const keep = [];
  for (const r of G.roads || []) {
    const flat = dec(r[3]);
    if (midIn(flat) || insideCount(flat)[0] > flat.length / 4) { stat.roads[0]++; continue; }
    keep.push(r);
  }
  for (const r of C.roads || []) {
    const flat = xform(dec(r[3]), cz2ms);
    for (let k = 0; k + 1 < flat.length; k += 2) { const q = flat.slice(k, k + 2); }
    if (!anyIn(flat)) continue;
    // 仅保留落在图幅内（裁剪掉整个在图幅外的长路）
    let anyBox = false; for (let k = 0; k + 1 < flat.length; k += 2) if (msIn(flat[k], flat[k + 1])) { anyBox = true; break; }
    if (!anyBox) continue;
    keep.push([nm(C.names[r[0]]), r[1], r[2], enc(flat)]);
    stat.roads[1]++;
  }
  G.roads = keep;
}

// ---------- 2. streets（! 分隔的细小街巷） ----------
{
  const segs = String(G.streets || '').split('!').filter(Boolean);
  const keep = segs.filter(s => !midIn(dec(s)));
  stat.streets[0] = segs.length - keep.length;
  const add = [];
  for (const s of String(C.streets || '').split('!')) {
    if (!s) continue;
    const flat = xform(dec(s), cz2ms);
    if (!anyIn(flat)) continue;
    let anyBox = false; for (let k = 0; k + 1 < flat.length; k += 2) if (msIn(flat[k], flat[k + 1])) { anyBox = true; break; }
    if (!anyBox) continue;
    add.push(enc(flat)); stat.streets[1]++;
  }
  G.streets = keep.concat(add).join('!');
}

// ---------- 3. water（线 / 面） ----------
{
  const keep = [], add = [];
  for (const r of G.water || []) {
    if (typeof r[1] === 'number') { const flat = dec(r[2]); if (midIn(flat) || insideCount(flat)[0] > flat.length / 4) { stat.waterLine[0]++; continue; } keep.push(r); }
    else {
      // 多边形：以首环中心点判定；掩码内的旧水面整条剔除
      const f0 = dec(r[1], 1);
      if (midIn(f0)) { stat.waterPoly[0]++; continue; }
      keep.push(r);
    }
  }
  for (const r of C.water || []) {
    if (typeof r[1] === 'number') {
      const flat = xform(dec(r[2]), cz2ms); if (!anyIn(flat)) continue;
      add.push([nm(C.names[r[0]]), r[1], enc(flat)]); stat.waterLine[1]++;
    } else {
      const parts = r.slice(1).map(seg => seg[0] + enc(xform(dec(seg, 1), cz2ms)));
      const f0 = xform(dec(r[1], 1), cz2ms);
      if (!anyIn(f0)) continue;
      add.push([nm(C.names[r[0]])].concat(parts)); stat.waterPoly[1]++;
    }
  }
  G.water = keep.concat(add);
}

// ---------- 4. rail ----------
{
  const keep = [];
  for (const r of G.rail || []) { const flat = dec(r[2]); if (midIn(flat) || insideCount(flat)[0] > flat.length / 4) { stat.rail[0]++; continue; } keep.push(r); }
  for (const r of C.rail || []) {
    const flat = xform(dec(r[2]), cz2ms); if (!anyIn(flat)) continue;
    let anyBox = false; for (let k = 0; k + 1 < flat.length; k += 2) if (msIn(flat[k], flat[k + 1])) { anyBox = true; break; } if (!anyBox) continue;
    const row = [nm(C.names[r[0]]), r[1], enc(flat)]; if (r[3] != null) row.push(r[3]);
    keep.push(row); stat.rail[1]++;
  }
  G.rail = keep;
}

// ---------- 5. poly 类：parks / reserves / woods ----------
for (const key of ['parks', 'woods', 'reserves']) {
  const keep = [];
  for (const r of G[key] || []) { const f0 = dec(r[1], 1); if (midIn(f0)) { stat[key][0]++; continue; } keep.push(r); }
  for (const r of C[key] || []) {
    const f0 = xform(dec(r[1], 1), cz2ms); if (!anyIn(f0)) continue;
    const parts = r.slice(1).map(seg => seg[0] + enc(xform(dec(seg, 1), cz2ms)));
    keep.push([nm(C.names[r[0]])].concat(parts)); stat[key][1]++;
  }
  G[key] = keep;
}

// ---------- 6. places（地名点） ----------
{
  const keep = [];
  for (const p of G.places || []) { if (cellAt(p[1], p[2])) { stat.places[0]++; continue; } keep.push(p); }
  for (const p of C.places || []) {
    const q = cz2ms(p[1], p[2]); if (!msIn(q[0], q[1]) || !cellAt(q[0], q[1])) continue;
    keep.push([p[0], +q[0].toFixed(2), +q[1].toFixed(2), p[3]]); stat.places[1]++;
  }
  G.places = keep;
}

G.names = names;

console.log('滁州 6 区县 admin 命中', adminHit, '掩码格数', maskCells, `(${(maskCells * 0.0625).toFixed(0)} km²)`);
console.log('替换/新增（旧→新）:', JSON.stringify(stat));
console.log('结果规模: roads', G.roads.length, 'water', G.water.length, 'rail', G.rail.length, 'parks', G.parks.length, 'woods', G.woods.length, 'places', G.places.length, 'names', G.names.length, 'streetsLen', String(G.streets).length);

if (DRY) { console.log('DRY：未写入'); process.exit(0); }

// ---------- 写出 geo_msnj.js（保持原文件包装格式） ----------
if (!fs.existsSync(BAK)) fs.copyFileSync(MS, BAK);   // 首次备份原文件
const body = `'use strict';
// 加载优化（v4.18）：辖区外（passOnly 片区，不能设站）的道路与铁路已裁掉，跨边界的路段按 3 格缓冲保留。
// v5.32（2026-12-19）：滁州 6 区县（琅琊/南谯/来安/全椒/天长/明光）路由与街巷、水系、绿地改用 geo_cz 对应部分，
// 配合 data_msnj2027 把滁州辖区改为可建设区域（原为 passOnly）。
(function (CM) {
  (CM.GEOS = CM.GEOS || {}).msnj = ${JSON.stringify(G)};
})(window.CM);
`;
fs.writeFileSync(MS, body);
console.log('已写', MS, (body.length / 1048576).toFixed(2) + 'MB', '备份:', BAK);
