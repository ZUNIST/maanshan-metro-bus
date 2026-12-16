// 从 OSM 缓存（tools/osm-cache-jd/*.json）生成大嘉定—边和都市带 geo_jd.js
// 坐标：250 m/格，244 × 232 格（约 61 km × 58 km），与 js/geo.js 增量编码完全一致
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { translateName } from './jd-zh.mjs';

const CACHE = path.resolve(process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-jd');
const OUT = path.resolve(process.env.CM_OUT || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/city-and-metro-bus/js/geo_jd.js');
const ID = 'jd';

const BBOX = { s: 10.56, w: 106.46, n: 11.08, e: 107.02 };
const W = 244, H = 232;
const KX = W / (BBOX.e - BBOX.w), KY = H / (BBOX.n - BBOX.s);
const proj = (lat, lon) => [(lon - BBOX.w) * KX, (BBOX.n - lat) * KY];

function enc(flat) {
  let s = '', px = 0, py = 0;
  const put = function (v) {
    let u = v < 0 ? ~(v << 1) : (v << 1);
    while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; }
    s += String.fromCharCode(u + 63);
  };
  for (let k = 0; k + 1 < flat.length; k += 2) {
    const x = Math.round(flat[k] * 64), y = Math.round(flat[k + 1] * 64);
    put(x - px); px = x;
    put(y - py); py = y;
  }
  return s;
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
      const k = a + i, px = flat[2 * k], py = flat[2 * k + 1];
      const d = Math.abs((px - ax) * dy - (py - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([i0, bi], [bi, i1]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(flat[2 * (a + i)], flat[2 * (a + i) + 1]);
  return out;
}

function dp(flat, eps, closedFlag) {
  const n = flat.length / 2;
  if (n <= 3) return Array.from(flat);
  if (!closedFlag) return dpOpen(flat, 0, n - 1, eps);
  let far = 0, best = -1;
  for (let i = 1; i < n - 1; i++) {
    const d = Math.hypot(flat[2 * i] - flat[0], flat[2 * i + 1] - flat[1]);
    if (d > best) { best = d; far = i; }
  }
  const A = dpOpen(flat, 0, far, eps), B = dpOpen(flat, far, n - 1, eps);
  return A.concat(B.slice(2));
}

const geoOf = g => {
  const f = new Float64Array(g.length * 2);
  for (let i = 0; i < g.length; i++) {
    const p = proj(g[i].lat, g[i].lon);
    f[2 * i] = p[0]; f[2 * i + 1] = p[1];
  }
  return f;
};
const closed = g => g.length > 2 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
const polyArea = f => {
  let a = 0; const n = f.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += (f[2 * j] + f[2 * i]) * (f[2 * j + 1] - f[2 * i + 1]);
  return Math.abs(a / 2);
};
const inBox = f => {
  for (let i = 0; i < f.length; i += 2) if (f[i] > -2 && f[i] < W + 2 && f[i + 1] > -2 && f[i + 1] < H + 2) return true;
  return false;
};

function stitch(members) {
  const segs = [];
  for (const m of members) {
    if (!m.geometry || m.geometry.length < 2) continue;
    segs.push(m.geometry.slice());
  }
  const rings = [];
  const key = pt => pt.lat.toFixed(6) + ',' + pt.lon.toFixed(6);
  while (segs.length) {
    const cur = segs.pop();
    let changed = true;
    while (changed && key(cur[0]) !== key(cur[cur.length - 1])) {
      changed = false;
      const hd = key(cur[0]), tl = key(cur[cur.length - 1]);
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], sh = key(s[0]), st = key(s[s.length - 1]);
        if (sh === tl) { segs.splice(i, 1); cur.push(...s.slice(1)); changed = true; break; }
        if (st === tl) { segs.splice(i, 1); cur.push(...s.slice(0, -1).reverse()); changed = true; break; }
        if (st === hd) { segs.splice(i, 1); cur.unshift(...s.slice(0, -1)); changed = true; break; }
        if (sh === hd) { segs.splice(i, 1); cur.unshift(...s.slice(1).reverse()); changed = true; break; }
      }
    }
    if (cur.length >= 4) rings.push(cur);
  }
  return rings;
}

const load = async name => JSON.parse(await readFile(path.join(CACHE, name + '.json'), 'utf8')).elements || [];
const [waterRaw, waterRelRaw, waterwayRaw, roadsRaw, railRaw, greenRaw, adminRaw, placesRaw] = await Promise.all([
  load('water'), load('waterRel'), load('waterway'), load('roads'), load('rail'), load('green'), load('admin'), load('places'),
]);

const names = [''];
const nameIdx = new Map([['', 0]]);
const nm = (raw, kind = 'place') => {
  const z = raw ? translateName(raw, kind) : '';
  if (!z) return 0;
  let id = nameIdx.get(z);
  if (id == null) { id = names.length; names.push(z); nameIdx.set(z, id); }
  return id;
};

// ---------- 1. 水系 ----------
const water = [];
let skippedWater = 0;
for (const e of waterRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
  const f = geoOf(e.geometry);
  if (!inBox(f)) continue;
  if (!(e.tags && e.tags.name) && polyArea(f) < 0.8) { skippedWater++; continue; }
  const s = enc(dp(f, 0.09, true));
  if (s.length < 6) continue;
  water.push([nm(e.tags && e.tags.name, 'water'), 'o' + s]);
}
for (const e of waterRelRaw) {
  if (e.type !== 'relation' || !e.members) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role));
  const inner = e.members.filter(m => m.type === 'way' && m.role === 'inner');
  const row = [nm(e.tags && e.tags.name, 'water')];
  for (const ring of stitch(outer)) { const f = geoOf(ring); if (!inBox(f)) continue; const s = enc(dp(f, 0.09, true)); if (s.length > 6) row.push('o' + s); }
  for (const ring of stitch(inner)) { const f = geoOf(ring); if (!inBox(f)) continue; const s = enc(dp(f, 0.09, true)); if (s.length > 6) row.push('i' + s); }
  if (row.length > 1) water.push(row);
}
const WID = { river: 0.16, canal: 0.10, stream: 0.055, drain: 0.05 };
let wl = 0;
for (const e of waterwayRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
  const t = e.tags && e.tags.waterway;
  const f = geoOf(e.geometry);
  if (!inBox(f)) continue;
  const s = enc(dp(f, 0.09, false));
  if (s.length < 4) continue;
  water.push([nm(e.tags && e.tags.name, 'water'), WID[t] || 0.05, s]);
  wl++;
}

// ---------- 2. 道路与街区 ----------
const CLS = { motorway: 4, trunk: 3, primary: 3, secondary: 2, tertiary: 2, residential: 2, unclassified: 2 };
const roadsOut = [], streets = [];
for (const e of roadsRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
  const t = e.tags || {};
  const hw = t.highway || '';
  const link = /_link$/.test(hw);
  const base = link ? hw.replace(/_link$/, '') : hw;
  const cls = CLS[base] || 2;
  const f = geoOf(e.geometry);
  if (!inBox(f)) continue;
  const p = dp(f, link ? 0.12 : 0.08, false);
  const s = enc(p);
  if (s.length < 4) continue;
  const rawName = t.name || '';
  const zhName = rawName ? translateName(rawName, 'road') : '';
  if (base === 'residential' || base === 'unclassified') {
    // 支路仅具名且转译成中文者保留在街道纹理与辅助路网，大幅压缩体积提升缩放流畅度
    if (zhName) streets.push(s);
    continue;
  }
  let flags = 0;
  if (t.bridge && t.bridge !== 'no') flags |= 1;
  if (t.tunnel && t.tunnel !== 'no') flags |= 2;
  if (link) flags |= 4;
  roadsOut.push([nm(rawName, 'road'), cls, flags, s]);
  streets.push(s);
}

// ---------- 3. 既有铁路（仅保留 1980 年存在的国铁南北线，不含现代新建地铁） ----------
const railOut = [];
for (const e of railRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
  const t = e.tags || {};
  if (t.railway !== 'rail') continue;
  const f = geoOf(e.geometry);
  if (!inBox(f)) continue;
  const s = enc(dp(f, 0.08, false));
  if (s.length < 4) continue;
  let flags = 0;
  if (t.bridge && t.bridge !== 'no') flags |= 1;
  if (t.tunnel && t.tunnel !== 'no') flags |= 2;
  railOut.push([nm(t.name || '南北铁路', 'rail'), flags, s, 0]);
}

// ---------- 4. 绿地 ----------
const parksOut = [], woodsOut = [], reservesOut = [];
for (const e of greenRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
  const t = e.tags || {};
  const f = geoOf(e.geometry);
  if (!inBox(f)) continue;
  const s = enc(dp(f, 0.1, true));
  if (s.length < 6) continue;
  const row = [nm(t.name, 'place'), 'o' + s];
  if (t.leisure === 'nature_reserve') reservesOut.push(row);
  else if (t.leisure === 'park' || t.leisure === 'garden') parksOut.push(row);
  else if (t.landuse === 'forest' || t.natural === 'wood') woodsOut.push(row);
}

// ---------- 5. 行政界线（163 个 admin_level=6 坊社边界） ----------
const adminOut = [];
for (const e of adminRaw) {
  if (e.type !== 'relation' || !e.members || !e.tags) continue;
  const lv = Number(e.tags.admin_level);
  if (lv !== 6) continue;
  const nid = nm(e.tags.name, 'admin');
  if (!nid) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role));
  const inner = e.members.filter(m => m.type === 'way' && m.role === 'inner');
  const row = [6, nid];
  for (const ring of stitch(outer)) { const f = geoOf(ring); if (!inBox(f)) continue; const s = enc(dp(f, 0.1, true)); if (s.length > 6) row.push('o' + s); }
  for (const ring of stitch(inner)) { const f = geoOf(ring); if (!inBox(f)) continue; const s = enc(dp(f, 0.1, true)); if (s.length > 6) row.push('i' + s); }
  if (row.length > 2) adminOut.push(row);
}

// ---------- 6. 地名（每格最优 1 个 + 去重） ----------
const placesOut = [];
const PLACE_KEEP = /^(city|town|suburb|quarter|neighbourhood|village)$/;
const cellBest = new Map();
const usedNames = new Set();
const putPlace = function (name, x, y, type, rank) {
  if (!name || name.length < 2 || name.length > 14) return false;
  if (/^[A-Za-z0-9\s\-_.·]+$/.test(name)) return false;
  const key = Math.round(x) + ',' + Math.round(y);
  const cur = cellBest.get(key);
  if (cur && cur.rank >= rank) return false;
  if (usedNames.has(name) && (!cur || cur.row[0] !== name)) return false;
  if (cur) {
    const i = placesOut.indexOf(cur.row);
    if (i >= 0) placesOut.splice(i, 1);
    usedNames.delete(cur.row[0]);
  }
  const row = [name, +x.toFixed(2), +y.toFixed(2), type];
  cellBest.set(key, { rank, row });
  placesOut.push(row);
  usedNames.add(name);
  return true;
};

for (const e of placesRaw) {
  if (!e.tags || !e.tags.name) continue;
  const lat = e.lat != null ? e.lat : (e.center && e.center.lat);
  const lon = e.lon != null ? e.lon : (e.center && e.center.lon);
  if (lat == null || lon == null) continue;
  const p = proj(lat, lon);
  if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) continue;
  const isSt = e.tags.railway === 'station' || e.tags.railway === 'halt';
  const isAir = e.tags.aeroway === 'aerodrome';
  if (!isSt && !isAir && !PLACE_KEEP.test(String(e.tags.place || ''))) continue;
  const kind = isSt ? 'station' : (isAir ? 'airport' : 'place');
  const zh = translateName(e.tags.name, kind);
  if (!zh) continue;
  putPlace(zh, p[0], p[1], isSt ? 1 : 2, isSt || isAir ? 3 : 2);
}

// 补充行政区中心名，确保每个核心片区都有清晰地名
for (const e of adminRaw) {
  if (e.type !== 'relation' || !e.members || !e.tags || Number(e.tags.admin_level) !== 6) continue;
  const zh = translateName(e.tags.name, 'admin');
  if (!zh) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role));
  const rings = stitch(outer);
  if (!rings.length) continue;
  let sx = 0, sy = 0, cn = 0;
  for (const pt of rings[0]) { const p = proj(pt.lat, pt.lon); sx += p[0]; sy += p[1]; cn++; }
  if (!cn) continue;
  const cx = sx / cn, cy = sy / cn;
  if (cx < 0 || cy < 0 || cx > W || cy > H) continue;
  putPlace(zh, cx, cy, 2, 2);
}

const body = `'use strict';
// 由 OpenStreetMap 数据生成（© OpenStreetMap 贡献者，ODbL）。坐标为游戏格（250 m），折线为增量编码，1/64 格精度。地名为南洋河仙/明乡架空转译简体中文。
// 范围：大嘉定—边和都市带，${W} × ${H} 格（约 ${Math.round(W * 0.25)} km × ${Math.round(H * 0.25)} km）。
(function (CM) {
  (CM.GEOS = CM.GEOS || {}).${ID} = {
    proj: ${JSON.stringify({ lon0: +BBOX.w.toFixed(12), lat0: +BBOX.n.toFixed(12), kx: +KX.toFixed(2), ky: +KY.toFixed(2) })},
    w: ${W},
    h: ${H},
    names: ${JSON.stringify(names)},
    water: [
${water.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    roads: [
${roadsOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    streets: ${JSON.stringify(streets.join('!'))},
    rail: [
${railOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    parks: [
${parksOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    reserves: [
${reservesOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    woods: [
${woodsOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    admin: [
${adminOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    places: ${JSON.stringify(placesOut)}
  };
})(window.CM);
`;

await writeFile(OUT, body);
const mb = (body.length / 1048576).toFixed(2);
console.log(JSON.stringify({
  out: OUT, MB: mb, names: names.length, water: water.length, waterLines: wl,
  roads: roadsOut.length, streets: streets.length, rail: railOut.length,
  parks: parksOut.length, woods: woodsOut.length, reserves: reservesOut.length,
  admin: adminOut.length, places: placesOut.length, skippedWater,
}));
