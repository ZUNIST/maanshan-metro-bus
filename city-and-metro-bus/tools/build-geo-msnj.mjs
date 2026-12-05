// 拼接生成南京–马鞍山双城地理文件 js/geo_msnj.js
// 投影采用南京的真实 250 m/格比例（kx=377.7, ky=444.1），范围覆盖 100% 马鞍山全域 + 100% 既有南京范围（不扩大南京覆盖区）。
// 网格尺寸：W=450, H=420, ZONE=10（112.5 km × 105 km，45×42=1890 个交通小区）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadGeo(file, key) {
  const c = { window: null, CM: {} };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/util.js'), 'utf8'), c);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/geo.js'), 'utf8'), c);
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), c);
  return { g: c.CM.GEOS[key], Geo: c.CM.Geo };
}

const { g: ms, Geo } = loadGeo('js/geo_ms.js', 'ms');
const { g: nj } = loadGeo('js/geo_nj.js', 'nj');

const TARGET_PROJ = { lon0: 117.835, lat0: 32.26, kx: 377.7, ky: 444.1 };
const W = 450, H = 420;

// 南京 → msnj：同比例纯平移
const NJ_DX = (nj.proj.lon0 - TARGET_PROJ.lon0) * TARGET_PROJ.kx; // ~270.0555
const NJ_DY = (TARGET_PROJ.lat0 - nj.proj.lat0) * TARGET_PROJ.ky; // 0
const njX = x => x + NJ_DX;
const njY = y => y + NJ_DY;

// 马鞍山 → msnj：精确仿射换算
const MS_SX = TARGET_PROJ.kx / ms.proj.kx;
const MS_SY = TARGET_PROJ.ky / ms.proj.ky;
const MS_TX = (ms.proj.lon0 - TARGET_PROJ.lon0) * TARGET_PROJ.kx; // 0
const MS_TY = (TARGET_PROJ.lat0 - ms.proj.lat0) * TARGET_PROJ.ky; // ~84.379
const msX = x => x * MS_SX + MS_TX;
const msY = y => y * MS_SY + MS_TY;

// 南京覆盖框在 msnj 坐标中的范围
const NJ_MIN_X = NJ_DX;
const NJ_MAX_Y = 252;
const inNjStrict = (x, y, pad = 0.25) => x >= NJ_MIN_X + pad && y <= NJ_MAX_Y - pad;

// 名称表合并
const names = [''];
const nameIdx = new Map([['', 0]]);
function intern(s) {
  s = s || '';
  let idx = nameIdx.get(s);
  if (idx == null) { idx = names.length; names.push(s); nameIdx.set(s, idx); }
  return idx;
}

function mapPts(pts, fx, fy) {
  const out = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    out[i] = fx(pts[i]);
    out[i + 1] = fy(pts[i + 1]);
  }
  return out;
}

function bboxPts(pts) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < pts.length; i += 2) {
    if (pts[i] < x0) x0 = pts[i];
    if (pts[i] > x1) x1 = pts[i];
    if (pts[i + 1] < y0) y0 = pts[i + 1];
    if (pts[i + 1] > y1) y1 = pts[i + 1];
  }
  return [x0, y0, x1, y1];
}

function polyStrictInNj(rings, pad = 0.5) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const r of rings) {
    const bb = bboxPts(r.pts);
    if (bb[0] < x0) x0 = bb[0];
    if (bb[1] < y0) y0 = bb[1];
    if (bb[2] > x1) x1 = bb[2];
    if (bb[3] > y1) y1 = bb[3];
  }
  return x0 >= NJ_MIN_X + pad && y1 <= NJ_MAX_Y - pad;
}

function polyOutsideCanvas(rings) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const r of rings) {
    const bb = bboxPts(r.pts);
    if (bb[0] < x0) x0 = bb[0];
    if (bb[1] < y0) y0 = bb[1];
    if (bb[2] > x1) x1 = bb[2];
    if (bb[3] > y1) y1 = bb[3];
  }
  return x1 < -2 || y1 < -2 || x0 > W + 2 || y0 > H + 2;
}

// 切分折线：仅保留不在南京框内部的连续段（接缝处保留 1 个端点保证无缝衔接）
function clipMsPolyline(pts) {
  const n = pts.length >> 1;
  if (n < 2) return [];
  const runs = [];
  let cur = [];
  for (let i = 0; i < n; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    const inside = inNjStrict(x, y, 0.3);
    if (!inside) {
      if (cur.length === 0 && i > 0) {
        cur.push(pts[2 * (i - 1)], pts[2 * (i - 1) + 1]);
      }
      cur.push(x, y);
    } else if (cur.length > 0) {
      cur.push(x, y);
      if (cur.length >= 4) runs.push(new Float32Array(cur));
      cur = [];
    }
  }
  if (cur.length >= 4) runs.push(new Float32Array(cur));
  return runs;
}

function mapPolyRows(src, srcNames, fx, fy, skipIfInNj) {
  const out = [];
  for (const row of src || []) {
    const name = srcNames[row[0]] || '';
    const rings = [];
    for (let k = 1; k < row.length; k++) {
      const s = row[k];
      rings.push({ tag: s[0], pts: mapPts(Geo.dec(s, 1), fx, fy) });
    }
    if (!rings.length || polyOutsideCanvas(rings)) continue;
    if (skipIfInNj && polyStrictInNj(rings, 0.4)) continue;
    out.push([intern(name), ...rings.map(r => r.tag + Geo.enc(r.pts))]);
  }
  return out;
}

// 1. Water
const water = [];
for (const row of nj.water || []) {
  const name = nj.names[row[0]] || '';
  if (typeof row[1] === 'number') {
    const pts = mapPts(Geo.dec(row[2]), njX, njY);
    water.push([intern(name), row[1], Geo.enc(pts)]);
  } else {
    const rings = row.slice(1).map(s => s[0] + Geo.enc(mapPts(Geo.dec(s, 1), njX, njY)));
    water.push([intern(name), ...rings]);
  }
}
for (const row of ms.water || []) {
  const name = ms.names[row[0]] || '';
  if (typeof row[1] === 'number') {
    const pts = mapPts(Geo.dec(row[2]), msX, msY);
    for (const run of clipMsPolyline(pts)) water.push([intern(name), row[1], Geo.enc(run)]);
  } else {
    const rings = row.slice(1).map(s => ({ tag: s[0], pts: mapPts(Geo.dec(s, 1), msX, msY) }));
    if (polyStrictInNj(rings, 0.5) || polyOutsideCanvas(rings)) continue;
    water.push([intern(name), ...rings.map(r => r.tag + Geo.enc(r.pts))]);
  }
}

// 2. Roads
const roads = [];
for (const r of nj.roads || []) {
  const pts = mapPts(Geo.dec(r[3]), njX, njY);
  roads.push([intern(nj.names[r[0]] || ''), r[1], r[2], Geo.enc(pts)]);
}
for (const r of ms.roads || []) {
  const pts = mapPts(Geo.dec(r[3]), msX, msY);
  const nm = intern(ms.names[r[0]] || '');
  for (const run of clipMsPolyline(pts)) roads.push([nm, r[1], r[2], Geo.enc(run)]);
}

// 3. Streets
const streetEnc = [];
if (nj.streets) {
  for (const s of nj.streets.split('!')) {
    if (!s) continue;
    streetEnc.push(Geo.enc(mapPts(Geo.dec(s), njX, njY)));
  }
}
if (ms.streets) {
  for (const s of ms.streets.split('!')) {
    if (!s) continue;
    const pts = mapPts(Geo.dec(s), msX, msY);
    for (const run of clipMsPolyline(pts)) streetEnc.push(Geo.enc(run));
  }
}
const streets = streetEnc.join('!');

// 4. Rail
const rail = [];
for (const r of nj.rail || []) {
  const pts = mapPts(Geo.dec(r[2]), njX, njY);
  const row = [intern(nj.names[r[0]] || ''), r[1], Geo.enc(pts)];
  if (r.length > 3) row.push(r[3]);
  rail.push(row);
}
for (const r of ms.rail || []) {
  const pts = mapPts(Geo.dec(r[2]), msX, msY);
  const nm = intern(ms.names[r[0]] || '');
  for (const run of clipMsPolyline(pts)) {
    const row = [nm, r[1], Geo.enc(run)];
    if (r.length > 3) row.push(r[3]);
    rail.push(row);
  }
}

// 5. Parks, Reserves, Woods
const parks = mapPolyRows(nj.parks, nj.names, njX, njY, false)
  .concat(mapPolyRows(ms.parks, ms.names, msX, msY, true));
const reserves = mapPolyRows(nj.reserves, nj.names, njX, njY, false)
  .concat(mapPolyRows(ms.reserves, ms.names, msX, msY, true));
const woods = mapPolyRows(nj.woods, nj.names, njX, njY, false)
  .concat(mapPolyRows(ms.woods, ms.names, msX, msY, true));

// 6. Admin polygons:
//   - 南京侧区县与街道来自 nj.admin（剔除 nj 中被裁剪的马鞍山花山区/雨山区以及属于马鞍山的街道）
//   - 马鞍山及安徽周边区县与街道来自 ms.admin（剔除 ms 中的南京区县；与南京同名的马鞍山街道加前缀防冲突）
const MS_DISTRICTS_IN_NJ = new Set(['花山区', '雨山区']);
const MS_STREETS_IN_NJ = new Set(['向山镇', '霍里街道', '濮塘镇']);
const NJ_DISTRICTS_IN_MS = new Set(['浦口区', '玄武区', '鼓楼区', '建邺区', '雨花台区', '栖霞区', '秦淮区', '江宁区', '溧水区']);
const njStreetNames = new Set();
const admin = [];

for (const row of nj.admin || []) {
  const level = row[0], name = nj.names[row[1]] || '';
  if (level === 6 && MS_DISTRICTS_IN_NJ.has(name)) continue;
  if (level === 8 && MS_STREETS_IN_NJ.has(name)) continue;
  if (level === 8) njStreetNames.add(name);
  const rings = row.slice(2).map(s => s[0] + Geo.enc(mapPts(Geo.dec(s, 1), njX, njY)));
  admin.push([level, intern(name), ...rings]);
}

const collidingStreets = [];
for (const row of ms.admin || []) {
  const level = row[0], rawName = ms.names[row[1]] || '';
  if (level === 6 && NJ_DISTRICTS_IN_MS.has(rawName)) continue;
  const rings = row.slice(2).map(s => ({ tag: s[0], pts: mapPts(Geo.dec(s, 1), msX, msY) }));
  // ms 里的南京街道若完全落在南京框内且南京已有同名街道，跳过（避免与南京重名）
  if (level === 8 && njStreetNames.has(rawName) && polyStrictInNj(rings, 0.2)) continue;
  let finalName = rawName;
  if (level === 8 && njStreetNames.has(rawName)) {
    finalName = '马鞍山·' + rawName;
    collidingStreets.push([rawName, finalName]);
  }
  admin.push([level, intern(finalName), ...rings.map(r => r.tag + Geo.enc(r.pts))]);
}

// 7. Places
const places = [];
for (const p of nj.places || []) {
  const row = p.slice();
  row[1] = +njX(p[1]).toFixed(2);
  row[2] = +njY(p[2]).toFixed(2);
  places.push(row);
}
for (const p of ms.places || []) {
  const x = +msX(p[1]).toFixed(2), y = +msY(p[2]).toFixed(2);
  if (inNjStrict(x, y, 0.3)) continue;
  if (x < 0 || y < 0 || x > W || y > H) continue;
  const row = p.slice();
  row[1] = x;
  row[2] = y;
  places.push(row);
}

const outObj = { proj: TARGET_PROJ, names, water, roads, streets, rail, parks, reserves, woods, admin, places };
const outPath = path.join(root, 'js/geo_msnj.js');
const content = `'use strict';\n// 南京–马鞍山双城地理数据（由 tools/build-geo-msnj.mjs 从 geo_nj.js 与 geo_ms.js 拼接重投影生成，450 × 420 格，不扩大南京覆盖区，完整保留马鞍山全域）\n// © OpenStreetMap contributors, ODbL 1.0.\n(window.CM.GEOS = window.CM.GEOS || {}).msnj = ${JSON.stringify(outObj)};\n`;
fs.writeFileSync(outPath, content, 'utf8');

console.log('Generated js/geo_msnj.js:', (content.length / 1024 / 1024).toFixed(2), 'MB');
console.log('Counts:', {
  names: names.length, water: water.length, roads: roads.length,
  streets: streetEnc.length, rail: rail.length, parks: parks.length,
  reserves: reserves.length, woods: woods.length, admin: admin.length, places: places.length,
});
console.log('Renamed colliding MS streets:', collidingStreets);
