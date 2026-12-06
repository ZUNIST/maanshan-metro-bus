// 生成南京全域地理数据 city-and-metro-bus/js/geo_njall.js
// 投影：lon0=118.34, lat0=32.62, kx=377.7, ky=444.1，348 × 624 格（87 km × 156 km，ZONE = 12）
// 策略：保留原 geo_nj.js 核心区精细数据（平移对齐），外围与跨界部分融合 osm-cache-nj 的 north/south 及全区行政边界
import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';

const ROOT = 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus';
const CACHE = path.join(ROOT, 'tools/osm-cache-nj');
const OUT = path.join(ROOT, 'city-and-metro-bus/js/geo_njall.js');

const P = { lon0: 118.34, lat0: 32.62, kx: 377.7, ky: 444.1 };
const W = 348, H = 624;
const proj = (lat, lon) => [(lon - P.lon0) * P.kx, (P.lat0 - lat) * P.ky];

function dec(str, from = 0) {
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
function enc(flat) {
  let s = '', px = 0, py = 0;
  const put = (v) => { let u = v < 0 ? ~(v << 1) : (v << 1); while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; } s += String.fromCharCode(u + 63); };
  for (let k = 0; k + 1 < flat.length; k += 2) {
    const x = Math.round(flat[k] * 64), y = Math.round(flat[k + 1] * 64);
    put(x - px); px = x; put(y - py); py = y;
  }
  return s;
}
function shiftStr(str, dx, dy, from = 0) {
  const f = dec(str, from);
  for (let i = 0; i < f.length; i += 2) { f[i] += dx; f[i + 1] += dy; }
  return (from ? str.slice(0, from) : '') + enc(f);
}
function dpOpen(flat, a, b, eps) {
  const n = b - a + 1;
  if (n <= 2) { const out = []; for (let i = a; i <= b; i++) out.push(flat[2 * i], flat[2 * i + 1]); return out; }
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const ax = flat[2 * a], ay = flat[2 * a + 1], bx = flat[2 * b], by = flat[2 * b + 1];
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    if (i1 - i0 < 2) continue;
    let best = -1, bi = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const k = a + i, d = Math.abs((flat[2 * k] - ax) * dy - (flat[2 * k + 1] - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([i0, bi], [bi, i1]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(flat[2 * (a + i)], flat[2 * (a + i) + 1]);
  return out;
}
function dp(flat, eps, closed) {
  const n = flat.length / 2;
  if (n <= 3) return Array.from(flat);
  if (!closed) return dpOpen(flat, 0, n - 1, eps);
  let far = 0, best = -1;
  for (let i = 1; i < n - 1; i++) {
    const d = Math.hypot(flat[2 * i] - flat[0], flat[2 * i + 1] - flat[1]);
    if (d > best) { best = d; far = i; }
  }
  const A = dpOpen(flat, 0, far, eps), B = dpOpen(flat, far, n - 1, eps);
  return A.concat(B.slice(2));
}
const geoOf = (g) => { const f = new Float64Array(g.length * 2); for (let i = 0; i < g.length; i++) { const p = proj(g[i].lat, g[i].lon); f[2 * i] = p[0]; f[2 * i + 1] = p[1]; } return f; };
const closed = (g) => g.length > 2 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
const polyArea = (f) => { let a = 0; const n = f.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) a += (f[2 * j] + f[2 * i]) * (f[2 * j + 1] - f[2 * i + 1]); return Math.abs(a / 2); };
const inBox = (f) => { for (let i = 0; i < f.length; i += 2) if (f[i] > -2 && f[i] < W + 2 && f[i + 1] > -2 && f[i + 1] < H + 2) return true; return false; };

function stitch(members) {
  const segs = members.filter(m => m.geometry && m.geometry.length > 1).map(m => m.geometry.slice());
  const rings = [];
  const key = (p) => p.lat.toFixed(7) + ',' + p.lon.toFixed(7);
  let pool = segs;
  while (pool.length) {
    let cur = pool.shift(), guard = 0;
    while (guard++ < 6000) {
      if (key(cur[0]) === key(cur[cur.length - 1])) break;
      const tail = key(cur[cur.length - 1]);
      let found = -1, rev = false;
      for (let i = 0; i < pool.length; i++) {
        if (key(pool[i][0]) === tail) { found = i; break; }
        if (key(pool[i][pool[i].length - 1]) === tail) { found = i; rev = true; break; }
      }
      if (found < 0) break;
      const next = pool.splice(found, 1)[0];
      cur = cur.concat((rev ? next.slice().reverse() : next.slice()).slice(1));
    }
    if (cur.length > 3 && key(cur[0]) === key(cur[cur.length - 1])) rings.push(cur);
  }
  return rings;
}

const load = async (name) => { try { return JSON.parse(await readFile(path.join(CACHE, name + '.json'), 'utf8')).elements || []; } catch { return []; } };

// 1. 载入原 geo_nj.js 并平移到 njall 坐标
const njCtx = { window: { CM: {} } };
vm.runInNewContext(await readFile(path.join(ROOT, 'city-and-metro-bus/js/geo_nj.js'), 'utf8'), njCtx);
const nj = njCtx.window.CM.GEOS.nj;
const NJ_DX = +((nj.proj.lon0 - P.lon0) * P.kx).toFixed(4);
const NJ_DY = +((P.lat0 - nj.proj.lat0) * P.ky).toFixed(4);
const inOrigNj = (f) => {
  for (let i = 0; i < f.length; i += 2) {
    const ox = f[i] - NJ_DX, oy = f[i + 1] - NJ_DY;
    if (ox < 1 || ox > 179 || oy < 1 || oy > 251) return false;
  }
  return true;
};

const names = [''];
const nameIdx = new Map();
function nm(s) {
  s = (s || '').trim();
  if (!s) return 0;
  if (nameIdx.has(s)) return nameIdx.get(s);
  names.push(s); nameIdx.set(s, names.length - 1);
  return names.length - 1;
}
const njNm = (id) => nm(nj.names[id] || '');

const water = [];
for (const row of nj.water || []) {
  if (typeof row[1] === 'number') water.push([njNm(row[0]), row[1], shiftStr(row[2], NJ_DX, NJ_DY, 0)]);
  else water.push([njNm(row[0])].concat(row.slice(1).map(s => shiftStr(s, NJ_DX, NJ_DY, 1))));
}
const roadsOut = [];
for (const r of nj.roads || []) roadsOut.push([njNm(r[0]), r[1], r[2], shiftStr(r[3], NJ_DX, NJ_DY, 0)]);
const streets = (nj.streets ? nj.streets.split('!') : []).map(s => s ? shiftStr(s, NJ_DX, NJ_DY, 0) : '').filter(Boolean);
const railOut = [];
for (const r of nj.rail || []) railOut.push([njNm(r[0]), r[1], shiftStr(r[2], NJ_DX, NJ_DY, 0)]);
const parksOut = (nj.parks || []).map(r => [njNm(r[0])].concat(r.slice(1).map(s => shiftStr(s, NJ_DX, NJ_DY, 1))));
const reservesOut = (nj.reserves || []).map(r => [njNm(r[0])].concat(r.slice(1).map(s => shiftStr(s, NJ_DX, NJ_DY, 1))));
const woodsOut = (nj.woods || []).map(r => [njNm(r[0])].concat(r.slice(1).map(s => shiftStr(s, NJ_DX, NJ_DY, 1))));

const placesOut = (nj.places || []).map(p => [p[0], +(p[1] + NJ_DX).toFixed(2), +(p[2] + NJ_DY).toFixed(2), p[3]]);
const placeKey = new Set(placesOut.map(p => p[0] + '|' + Math.round(p[1] / 1.5) + '|' + Math.round(p[2] / 1.5)));

// 2. 融合 north / south / mid_west / mid_east 新抓的 OSM 数据（避免重复叠加原 geo_nj 内部）
const seenRoadId = new Set(), seenWaterId = new Set(), seenRailId = new Set(), seenGreenId = new Set();
const CLS = { motorway: 4, trunk: 3, primary: 3, secondary: 2, tertiary: 2, residential: 2, unclassified: 2 };
const WID = { river: 0.16, canal: 0.1, stream: 0.055, drain: 0.05 };

for (const part of ['north', 'south', 'mid_west', 'mid_east']) {
  const [waterWays, waterRels, waterway, roads, rail, green, places] = await Promise.all(
    ['water', 'waterRel', 'waterway', 'roads', 'rail', 'green', 'places'].map(t => load(`${part}_${t}`))
  );
  for (const e of waterWays) {
    if (e.type !== 'way' || seenWaterId.has('w' + e.id) || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
    seenWaterId.add('w' + e.id);
    const f = geoOf(e.geometry);
    const eastX = (119.01 - P.lon0) * P.kx;
    const isEastSeam = (f[0] + f[f.length - 2]) * 0.5 > eastX;
    if (!inBox(f) || (!isEastSeam && inOrigNj(f))) continue;
    if (!(e.tags && e.tags.name) && polyArea(f) < 1.0) continue;
    const s = enc(dp(f, 0.10, true));
    if (s.length >= 6) water.push([nm(e.tags && e.tags.name), 'o' + s]);
  }
  for (const e of waterRels) {
    if (e.type !== 'relation' || seenWaterId.has('r' + e.id) || !e.members) continue;
    seenWaterId.add('r' + e.id);
    const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role));
    const inner = e.members.filter(m => m.type === 'way' && m.role === 'inner');
    const row = [nm(e.tags && e.tags.name)];
    let anyOut = false;
    for (const ring of stitch(outer)) {
      const f = geoOf(ring);
      if (!inBox(f)) continue;
      if (!inOrigNj(f)) anyOut = true;
      const s = enc(dp(f, 0.10, true));
      if (s.length > 6) row.push('o' + s);
    }
    if (!anyOut) continue;
    for (const ring of stitch(inner)) { const f = geoOf(ring); if (!inBox(f)) continue; const s = enc(dp(f, 0.10, true)); if (s.length > 6) row.push('i' + s); }
    if (row.length > 1) water.push(row);
  }
  for (const e of waterway) {
    if (e.type !== 'way' || seenWaterId.has('ww' + e.id) || !e.geometry || e.geometry.length < 2) continue;
    seenWaterId.add('ww' + e.id);
    const f = geoOf(e.geometry);
    const eastX = (119.01 - P.lon0) * P.kx;
    const isEastSeam = (f[0] + f[f.length - 2]) * 0.5 > eastX;
    if (!inBox(f) || (!isEastSeam && inOrigNj(f))) continue;
    const s = enc(dp(f, 0.10, false));
    if (s.length >= 4) water.push([nm(e.tags && e.tags.name), WID[e.tags && e.tags.waterway] || 0.05, s]);
  }
  for (const e of roads) {
    if (e.type !== 'way' || seenRoadId.has(e.id) || !e.geometry || e.geometry.length < 2) continue;
    seenRoadId.add(e.id);
    const t = e.tags || {}, hw = t.highway || '', link = /_link$/.test(hw), base = link ? hw.replace(/_link$/, '') : hw;
    const cls = CLS[base] || 2;
    const f = geoOf(e.geometry);
    const eastX = (119.01 - P.lon0) * P.kx;
    const isEastSeam = (f[0] + f[f.length - 2]) * 0.5 > eastX;
    if (!inBox(f) || (!isEastSeam && inOrigNj(f))) continue;
    const s = enc(dp(f, link ? 0.12 : 0.09, false));
    if (s.length < 4) continue;
    let flags = 0;
    if (t.bridge && t.bridge !== 'no') flags |= 1;
    if (t.tunnel && t.tunnel !== 'no') flags |= 2;
    if (link) flags |= 4;
    roadsOut.push([nm(t.name || ''), cls, flags, s]);
    streets.push(s);
  }
  for (const e of rail) {
    if (e.type !== 'way' || seenRailId.has(e.id) || !e.geometry || e.geometry.length < 2) continue;
    seenRailId.add(e.id);
    const t = e.tags || {}, f = geoOf(e.geometry);
    if (!inBox(f) || inOrigNj(f)) continue;
    const s = enc(dp(f, 0.09, false));
    if (s.length < 4) continue;
    let flags = 0;
    if (t.bridge && t.bridge !== 'no') flags |= 1;
    if (t.tunnel && t.tunnel !== 'no') flags |= 2;
    const spd = Number(t.maxspeed) || 0;
    if (spd >= 250 || /高铁|客专|城际/.test(t.name || '')) flags |= 16;
    railOut.push([nm(t.name || ''), flags, s]);
  }
  for (const e of green) {
    if (e.type !== 'way' || seenGreenId.has(e.id) || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
    seenGreenId.add(e.id);
    const t = e.tags || {}, f = geoOf(e.geometry);
    if (!inBox(f) || inOrigNj(f)) continue;
    const s = enc(dp(f, 0.11, true));
    if (s.length < 6) continue;
    const row = [nm(t.name), 'o' + s];
    if (t.leisure === 'nature_reserve') reservesOut.push(row);
    else if (t.leisure === 'park' || t.leisure === 'garden') parksOut.push(row);
    else if (t.landuse === 'forest' || t.natural === 'wood') woodsOut.push(row);
  }
  for (const e of places) {
    if (e.type !== 'node' || !e.tags || !e.tags.name) continue;
    const p = proj(e.lat, e.lon);
    if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) continue;
    const px = +p[0].toFixed(2), py = +p[1].toFixed(2);
    const k = e.tags.name + '|' + Math.round(px / 1.5) + '|' + Math.round(py / 1.5);
    if (placeKey.has(k)) continue;
    placeKey.add(k);
    const pl = e.tags.place || '';
    const type = (e.tags.railway === 'station' || e.tags.railway === 'halt') ? 1
      : (/^(city|town|suburb|city_district|borough)$/.test(pl) ? 2 : (/^(village|quarter|neighbourhood)$/.test(pl) ? 2 : 3));
    placesOut.push([e.tags.name, px, py, type]);
  }
}

// 2b. 注入精选次级城镇与核心地标（type=1/2），并对过密的 OSM 地名按 3.0 格间距降级为 type=3
const CURATED_PLACES = [
  ['新街口', 32.042, 118.784, 1], ['夫子庙', 32.021, 118.789, 1], ['江北新区', 32.148, 118.712, 1],
  ['东山', 31.955, 118.835, 1], ['雄州', 32.337, 118.832, 1], ['永阳', 31.662, 119.039, 1],
  ['淳溪', 31.336, 118.881, 1], ['桥林', 31.949, 118.533, 2], ['星甸', 32.034, 118.446, 2],
  ['大厂', 32.219, 118.739, 2], ['铜井', 31.793, 118.552, 2], ['古雄', 31.914, 118.661, 2],
  ['桥北', 32.136, 118.718, 2], ['淳化', 31.938, 118.922, 2], ['汤山', 32.060, 119.053, 2],
  ['龙潭', 32.181, 119.058, 2], ['仙林', 32.101, 118.916, 2], ['汤泉', 32.090, 118.513, 2],
  ['乌江', 31.853, 118.453, 2], ['永宁', 32.134, 118.567, 2], ['禄口', 31.776, 118.860, 2],
  ['横溪', 31.723, 118.777, 2], ['滨江', 31.858, 118.590, 2], ['谷里', 31.864, 118.690, 2],
  ['板桥', 31.910, 118.636, 2], ['湖熟', 31.863, 118.975, 2], ['龙池', 32.321, 118.815, 2],
  ['金牛湖', 32.468, 118.959, 2], ['竹镇', 32.502, 118.676, 2], ['龙袍', 32.205, 118.949, 2],
  ['横梁', 32.321, 118.925, 2], ['柘塘', 31.756, 118.914, 2], ['石湫', 31.651, 118.901, 2],
  ['洪蓝', 31.611, 118.979, 2], ['古柏', 31.393, 118.922, 2], ['桠溪', 31.371, 119.161, 2],
  ['句容', 31.946, 119.163, 1], ['宝华', 32.143, 119.040, 2], ['黄梅', 32.012, 119.145, 2],
  ['郭庄', 31.808, 119.031, 2], ['下蜀', 32.171, 119.180, 2], ['后白', 31.807, 119.184, 2],
  ['天王', 31.748, 119.207, 2], ['边城', 32.085, 119.175, 2],
];
const curatedPts = [];
for (const [name, lat, lon, tp] of CURATED_PLACES) {
  const p = proj(lat, lon);
  if (p[0] < 1 || p[0] > W - 1 || p[1] < 1 || p[1] > H - 1) continue;
  const px = +p[0].toFixed(2), py = +p[1].toFixed(2);
  curatedPts.push([name, px, py, tp]);
}
for (const p of placesOut) {
  if (p[3] > 2) continue;
  for (const cp of curatedPts) {
    if (Math.hypot(p[1] - cp[1], p[2] - cp[2]) < 3.0 && (/(街道|镇)$/.test(p[0]) || p[0] === cp[0])) {
      p[3] = 3; break;
    }
  }
}
const keptT2 = curatedPts.map(c => [c[1], c[2]]);
for (const p of placesOut) {
  if (p[3] !== 2) continue;
  let tooClose = false;
  for (const q of keptT2) {
    if (Math.hypot(p[1] - q[0], p[2] - q[1]) < 3.0) { tooClose = true; break; }
  }
  if (tooClose) p[3] = 3;
  else keptT2.push([p[1], p[2]]);
}
for (const cp of curatedPts) placesOut.push(cp);

// 2c. 补充句容建成区支路与街巷肌理（living_street / service / road）
for (const e of await load('jurong_minor')) {
  if (e.type !== 'way' || seenRoadId.has(e.id) || !e.geometry || e.geometry.length < 2) continue;
  seenRoadId.add(e.id);
  const t = e.tags || {}, hw = t.highway || '';
  const f = geoOf(e.geometry);
  if (!inBox(f)) continue;
  const s = enc(dp(f, 0.09, false));
  if (s.length < 4) continue;
  streets.push(s);
  if (hw === 'living_street' || hw === 'road') roadsOut.push([nm(t.name || ''), 2, 0, s]);
}

// 3. 行政界线：先导入完整南京 11 区 + 句容市 admin.json（避免原 geo_nj 裁剪边界截断外围街道），再补原 geo_nj 独有街道
const adminOut = [];
const adminSeen = new Set();
const NJ_DISTS = new Set(['玄武区', '秦淮区', '建邺区', '鼓楼区', '栖霞区', '雨花台区', '江宁区', '浦口区', '六合区', '溧水区', '高淳区', '句容市']);
const adminRaw = await load('admin');
const njPolys = [];
for (const e of adminRaw) {
  if (e.type !== 'relation' || !e.members || !e.tags) continue;
  const lv = Number(e.tags.admin_level), name = (e.tags.name || '').trim();
  if (lv !== 6 || !NJ_DISTS.has(name)) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role));
  for (const ring of stitch(outer)) njPolys.push(geoOf(ring));
}
function ptInFlatPoly(x, y, f) {
  let inside = false;
  for (let i = 0, n = f.length / 2, j = n - 1; i < n; j = i++) {
    const xi = f[2 * i], yi = f[2 * i + 1], xj = f[2 * j], yj = f[2 * j + 1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}
function inNanjing(x, y) {
  for (const f of njPolys) if (ptInFlatPoly(x, y, f)) return true;
  return false;
}
for (const e of adminRaw) {
  if (e.type !== 'relation' || !e.members || !e.tags) continue;
  const lv = Number(e.tags.admin_level), name = (e.tags.name || '').trim();
  if (!lv || !name || adminSeen.has(lv + ':' + name)) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role));
  const inner = e.members.filter(m => m.type === 'way' && m.role === 'inner');
  const outerRings = stitch(outer).map(geoOf).filter(inBox);
  if (!outerRings.length) continue;
  if (lv >= 8) {
    let sx = 0, sy = 0, cnt = 0;
    const f0 = outerRings[0];
    for (let k = 0; k + 1 < f0.length; k += 2) { sx += f0[k]; sy += f0[k + 1]; cnt++; }
    if (!cnt || !inNanjing(sx / cnt, sy / cnt)) continue;
  }
  const row = [lv, nm(name)];
  for (const f of outerRings) { const s = enc(dp(f, 0.11, true)); if (s.length > 6) row.push('o' + s); }
  for (const ring of stitch(inner)) { const f = geoOf(ring); if (!inBox(f)) continue; const s = enc(dp(f, 0.11, true)); if (s.length > 6) row.push('i' + s); }
  if (row.length > 2) {
    adminOut.push(row);
    adminSeen.add(lv + ':' + name);
  }
}
for (const r of nj.admin || []) {
  const name = (nj.names[r[1]] || '').trim();
  if (!name || adminSeen.has(r[0] + ':' + name)) continue;
  adminSeen.add(r[0] + ':' + name);
  adminOut.push([r[0], nm(name)].concat(r.slice(2).map(s => shiftStr(s, NJ_DX, NJ_DY, 1))));
}

const body = `'use strict';
// 南京全域（11 区全覆盖）地理数据（© OpenStreetMap 贡献者，ODbL）。${W} × ${H} 格（${Math.round(W * 0.25)} km × ${Math.round(H * 0.25)} km）。
(function (CM) {
  (CM.GEOS = CM.GEOS || {}).njall = {
    proj: ${JSON.stringify(P)},
    w: ${W}, h: ${H},
    names: ${JSON.stringify(names)},
    water: ${JSON.stringify(water)},
    roads: ${JSON.stringify(roadsOut)},
    streets: ${JSON.stringify(streets.join('!'))},
    rail: ${JSON.stringify(railOut)},
    parks: ${JSON.stringify(parksOut)},
    reserves: ${JSON.stringify(reservesOut)},
    woods: ${JSON.stringify(woodsOut)},
    admin: ${JSON.stringify(adminOut)},
    places: ${JSON.stringify(placesOut)}
  };
})(window.CM);
`;
await writeFile(OUT, body);
console.log(JSON.stringify({
  out: OUT, MB: (body.length / 1048576).toFixed(2),
  water: water.length, roads: roadsOut.length, rail: railOut.length,
  admin: adminOut.length, places: placesOut.length,
  lv6: adminOut.filter(r => r[0] === 6 || r[0] === 7).map(r => names[r[1]]),
}));
