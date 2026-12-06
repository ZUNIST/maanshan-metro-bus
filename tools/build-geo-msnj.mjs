// 重构生成宁马双城地理数据 city-and-metro-bus/js/geo_msnj.js
// 540 × 630 格，proj = { lon0: 117.835, lat0: 32.62, kx: 377.7, ky: 444.1 }
// 合并：geo_njall.js（南京 11 区全境）+ nw_gap/nw_north（西北安徽边角）+ geo_ms.js（马鞍山全域）
import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';

const ROOT = 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus';
const CACHE = path.join(ROOT, 'tools/osm-cache-nj');
const OUT = path.join(ROOT, 'city-and-metro-bus/js/geo_msnj.js');

const PT = { lon0: 117.835, lat0: 32.62, kx: 377.7, ky: 444.1 };
const W = 540, H = 630;
const proj = (lat, lon) => [(lon - PT.lon0) * PT.kx, (PT.lat0 - lat) * PT.ky];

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
function inBox(flat) {
  for (let i = 0; i < flat.length; i += 2) if (flat[i] > -2 && flat[i] < W + 2 && flat[i + 1] > -2 && flat[i + 1] < H + 2) return true;
  return false;
}
function xformStr(str, sx, sy, tx, ty, from = 0) {
  const f = dec(str, from);
  for (let i = 0; i < f.length; i += 2) { f[i] = f[i] * sx + tx; f[i + 1] = f[i + 1] * sy + ty; }
  if (!inBox(f)) return null;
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

const loadG = async (rel, id) => {
  const ctx = { window: { CM: {} } };
  vm.runInNewContext(await readFile(path.join(ROOT, rel), 'utf8'), ctx);
  return ctx.window.CM.GEOS[id];
};
const loadCache = async (name) => { try { return JSON.parse(await readFile(path.join(CACHE, name + '.json'), 'utf8')).elements || []; } catch { return []; } };

const njall = await loadG('city-and-metro-bus/js/geo_njall.js', 'njall');
const ms = await loadG('city-and-metro-bus/js/geo_ms.js', 'ms');

const NJ_DX = (njall.proj.lon0 - PT.lon0) * PT.kx;
const NJ_DY = (PT.lat0 - njall.proj.lat0) * PT.ky;
const MS_SX = PT.kx / ms.proj.kx, MS_SY = PT.ky / ms.proj.ky;
const MS_TX = (ms.proj.lon0 - PT.lon0) * PT.kx, MS_TY = (PT.lat0 - ms.proj.lat0) * PT.ky;

const names = [''];
const nameIdx = new Map();
function nm(s) {
  s = (s || '').trim();
  if (!s) return 0;
  if (nameIdx.has(s)) return nameIdx.get(s);
  names.push(s); nameIdx.set(s, names.length - 1);
  return names.length - 1;
}

const lineSig = (tag, str, from = 0) => {
  const f = dec(str, from);
  if (f.length < 4) return tag;
  const x0 = Math.round(f[0] * 10), y0 = Math.round(f[1] * 10);
  const mid = (f.length >> 2) * 2;
  const mx = Math.round(f[mid] * 10), my = Math.round(f[mid + 1] * 10);
  const x1 = Math.round(f[f.length - 2] * 10), y1 = Math.round(f[f.length - 1] * 10);
  return tag + '|' + (x0 < x1 || (x0 === x1 && y0 <= y1) ? `${x0},${y0},${mx},${my}-${x1},${y1}` : `${x1},${y1},${mx},${my}-${x0},${y0}`);
};

const water = [], roadsOut = [], streets = [], railOut = [], parksOut = [], reservesOut = [], woodsOut = [], adminOut = [], placesOut = [];
const seenGeo = new Set(), adminSeen = new Set(), placeSeen = new Set();

function importGeo(G, sx, sy, tx, ty, isMs) {
  const gn = (id) => {
    let s = (G.names[id] || '').trim();
    if (isMs && s === '江东街道') s = '马鞍山·江东街道';
    return nm(s);
  };
  for (const row of G.water || []) {
    if (typeof row[1] === 'number') {
      const s = xformStr(row[2], sx, sy, tx, ty, 0); if (!s) continue;
      const sig = lineSig('wl:' + (G.names[row[0]] || ''), s, 0);
      if (seenGeo.has(sig)) continue; seenGeo.add(sig);
      water.push([gn(row[0]), row[1], s]);
    } else {
      const parts = row.slice(1).map(p => xformStr(p, sx, sy, tx, ty, 1)).filter(Boolean);
      if (!parts.length) continue;
      const sig = lineSig('wp:' + (G.names[row[0]] || ''), parts[0], 1);
      if (seenGeo.has(sig)) continue; seenGeo.add(sig);
      water.push([gn(row[0])].concat(parts));
    }
  }
  for (const r of G.roads || []) {
    const s = xformStr(r[3], sx, sy, tx, ty, 0); if (!s) continue;
    const sig = lineSig('rd:' + r[1], s, 0);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    roadsOut.push([gn(r[0]), r[1], r[2], s]);
  }
  for (const st of (G.streets ? G.streets.split('!') : [])) {
    if (!st) continue;
    const s = xformStr(st, sx, sy, tx, ty, 0); if (!s) continue;
    const sig = lineSig('st', s, 0);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    streets.push(s);
  }
  for (const r of G.rail || []) {
    const s = xformStr(r[2], sx, sy, tx, ty, 0); if (!s) continue;
    const sig = lineSig('rl:' + (G.names[r[0]] || ''), s, 0);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    railOut.push([gn(r[0]), r[1], s]);
  }
  for (const [src, dst, tag] of [[G.parks, parksOut, 'pk'], [G.reserves, reservesOut, 'rs'], [G.woods, woodsOut, 'wd']]) {
    for (const r of src || []) {
      const parts = r.slice(1).map(p => xformStr(p, sx, sy, tx, ty, 1)).filter(Boolean);
      if (!parts.length) continue;
      const sig = lineSig(tag, parts[0], 1);
      if (seenGeo.has(sig)) continue; seenGeo.add(sig);
      dst.push([gn(r[0])].concat(parts));
    }
  }
  // admin 单独分层导入，避免 ms 与 njall 互相遮蔽
  for (const p of G.places || []) {
    const x = +(p[1] * sx + tx).toFixed(2), y = +(p[2] * sy + ty).toFixed(2);
    if (x < 0 || y < 0 || x > W || y > H) continue;
    const k = p[0] + '|' + Math.round(x / 1.5) + '|' + Math.round(y / 1.5);
    if (placeSeen.has(k)) continue; placeSeen.add(k);
    placesOut.push([p[0], x, y, p[3]]);
  }
}
function importAdmin(G, sx, sy, tx, ty, isMs, filterFn) {
  for (const r of G.admin || []) {
    let rawName = (G.names[r[1]] || '').trim();
    if (!rawName) continue;
    if (isMs && r[0] === 8 && rawName === '江东街道') rawName = '马鞍山·江东街道';
    if (isMs && r[0] === 8 && rawName === '梅山街道') continue;
    if (filterFn && !filterFn(r[0], rawName)) continue;
    if (adminSeen.has(r[0] + ':' + rawName)) continue;
    const parts = r.slice(2).map(p => xformStr(p, sx, sy, tx, ty, 1)).filter(Boolean);
    if (!parts.length) continue;
    adminSeen.add(r[0] + ':' + rawName);
    adminOut.push([r[0], nm(rawName)].concat(parts));
  }
}

// 先导入马鞍山全域（保持高精细节），再导入南京全域，再补充西北边角 nw_gap
importGeo(ms, MS_SX, MS_SY, MS_TX, MS_TY, true);
importGeo(njall, 1, 1, NJ_DX, NJ_DY, false);

// 行政边界顺序：1) 南京 11 区 + 句容市 lv6 与全量 lv7/lv8 街道；2) 马鞍山 lv6/lv7/lv8；3) njall 其余周边县市
const NJ_DISTS = new Set(['玄武区', '秦淮区', '建邺区', '鼓楼区', '栖霞区', '雨花台区', '江宁区', '浦口区', '六合区', '溧水区', '高淳区', '句容市']);
importAdmin(njall, 1, 1, NJ_DX, NJ_DY, false, (lv, name) => lv >= 7 || NJ_DISTS.has(name));
importAdmin(ms, MS_SX, MS_SY, MS_TX, MS_TY, true, null);
importAdmin(njall, 1, 1, NJ_DX, NJ_DY, false, null);

const CLS = { motorway: 4, trunk: 3, primary: 3, secondary: 2, tertiary: 2, residential: 2, unclassified: 2 };
const WID = { river: 0.16, canal: 0.1, stream: 0.055, drain: 0.05 };
for (const part of ['nw_gap', 'nw_north']) {
  const [nwWater, nwWaterRel, nwWaterway, nwRoads, nwRail, nwGreen, nwPlaces] = await Promise.all(
    ['water', 'waterRel', 'waterway', 'roads', 'rail', 'green', 'places'].map(t => loadCache(`${part}_${t}`))
  );
  for (const e of nwWater) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
    const f = geoOf(e.geometry); if (!inBox(f)) continue;
    if (!(e.tags && e.tags.name) && polyArea(f) < 1.0) continue;
    const s = enc(dp(f, 0.10, true)); if (s.length < 6) continue;
    const sig = lineSig('wp:' + (e.tags && e.tags.name || ''), 'o' + s, 1);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    water.push([nm(e.tags && e.tags.name), 'o' + s]);
  }
  for (const e of nwWaterway) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
    const f = geoOf(e.geometry); if (!inBox(f)) continue;
    const s = enc(dp(f, 0.10, false)); if (s.length < 4) continue;
    const sig = lineSig('wl:' + (e.tags && e.tags.name || ''), s, 0);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    water.push([nm(e.tags && e.tags.name), WID[e.tags && e.tags.waterway] || 0.05, s]);
  }
  for (const e of nwRoads) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
    const t = e.tags || {}, hw = t.highway || '', link = /_link$/.test(hw), base = link ? hw.replace(/_link$/, '') : hw;
    if (part === 'nw_north' && (base === 'residential' || base === 'unclassified')) continue;
    const cls = CLS[base] || 2;
    const f = geoOf(e.geometry); if (!inBox(f)) continue;
    const s = enc(dp(f, link ? 0.12 : 0.09, false)); if (s.length < 4) continue;
    const sig = lineSig('rd:' + cls, s, 0);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    let flags = 0; if (t.bridge && t.bridge !== 'no') flags |= 1; if (t.tunnel && t.tunnel !== 'no') flags |= 2; if (link) flags |= 4;
    roadsOut.push([nm(t.name || ''), cls, flags, s]);
    streets.push(s);
  }
  for (const e of nwRail) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
    const t = e.tags || {}, f = geoOf(e.geometry); if (!inBox(f)) continue;
    const s = enc(dp(f, 0.09, false)); if (s.length < 4) continue;
    const sig = lineSig('rl:' + (t.name || ''), s, 0);
    if (seenGeo.has(sig)) continue; seenGeo.add(sig);
    let flags = 0; if (t.bridge && t.bridge !== 'no') flags |= 1; if (t.tunnel && t.tunnel !== 'no') flags |= 2;
    if (Number(t.maxspeed) >= 250 || /高铁|客专|城际/.test(t.name || '')) flags |= 16;
    railOut.push([nm(t.name || ''), flags, s]);
  }
  for (const e of nwGreen) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
    const t = e.tags || {}, f = geoOf(e.geometry); if (!inBox(f)) continue;
    const s = enc(dp(f, 0.11, true)); if (s.length < 6) continue;
    const row = [nm(t.name), 'o' + s];
    if (t.leisure === 'nature_reserve') reservesOut.push(row);
    else if (t.leisure === 'park' || t.leisure === 'garden') parksOut.push(row);
    else if (t.landuse === 'forest' || t.natural === 'wood') woodsOut.push(row);
  }
  for (const e of nwPlaces) {
    if (e.type !== 'node' || !e.tags || !e.tags.name) continue;
    const p = proj(e.lat, e.lon); if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) continue;
    const px = +p[0].toFixed(2), py = +p[1].toFixed(2);
    const k = e.tags.name + '|' + Math.round(px / 1.5) + '|' + Math.round(py / 1.5);
    if (placeSeen.has(k)) continue; placeSeen.add(k);
    const pl = e.tags.place || '';
    const type = (e.tags.railway === 'station' || e.tags.railway === 'halt') ? 1 : (/^(city|town|suburb|city_district|borough)$/.test(pl) ? 2 : 3);
    placesOut.push([e.tags.name, px, py, type]);
  }
}

// 注入马鞍山侧精选次级城镇地名，保留南京精选城镇不被间距去重降级
const PROTECTED_NJ = new Set(['新街口', '夫子庙', '江北新区', '东山', '雄州', '永阳', '淳溪', '桥林', '星甸', '大厂', '铜井', '古雄', '桥北', '淳化', '汤山', '龙潭', '仙林', '汤泉', '永宁', '禄口', '横溪', '滨江', '谷里', '板桥', '湖熟', '金牛湖', '竹镇', '龙袍', '柘塘', '石湫', '洪蓝', '古柏', '桠溪', '句容', '宝华', '黄梅', '郭庄', '下蜀', '后白', '天王', '边城']);
const MS_CURATED = [
  ['向山', 31.662, 118.598, 2], ['采石', 31.662, 118.468, 2], ['慈湖', 31.768, 118.518, 2],
  ['银塘', 31.652, 118.562, 2], ['霍里', 31.725, 118.568, 2], ['九华', 31.692, 118.498, 2],
  ['佳山', 31.678, 118.518, 2], ['姑孰', 31.558, 118.498, 2], ['太白', 31.495, 118.468, 2],
  ['博望', 31.568, 118.842, 2], ['丹阳', 31.648, 118.785, 2], ['新市', 31.612, 118.672, 2],
  ['历阳', 31.725, 118.352, 2], ['乌江', 31.908, 118.425, 2], ['香泉', 31.838, 118.295, 2],
];
const msCuratedPts = [];
for (const [name, lat, lon, tp] of MS_CURATED) {
  const p = proj(lat, lon);
  if (p[0] < 1 || p[0] > W - 1 || p[1] < 1 || p[1] > H - 1) continue;
  msCuratedPts.push([name, +p[0].toFixed(2), +p[1].toFixed(2), tp]);
}
const keptT2 = msCuratedPts.map(c => [c[1], c[2]]);
for (const p of placesOut) {
  if (p[3] === 1 || (p[3] === 2 && PROTECTED_NJ.has(p[0]))) keptT2.push([p[1], p[2]]);
}
for (const p of placesOut) {
  if (p[3] !== 2 || PROTECTED_NJ.has(p[0])) continue;
  let tooClose = false;
  for (const q of keptT2) {
    if (Math.hypot(p[1] - q[0], p[2] - q[1]) < 3.0) { tooClose = true; break; }
  }
  if (tooClose) p[3] = 3;
  else keptT2.push([p[1], p[2]]);
}
for (const cp of msCuratedPts) placesOut.push(cp);

const body = `'use strict';
// 南京–马鞍山双城全域地理数据（${W} × ${H} 格，南京 11 区全境 + 皖苏西北边角 + 马鞍山全域）
// © OpenStreetMap contributors, ODbL 1.0.
(window.CM.GEOS = window.CM.GEOS || {}).msnj = {
  proj: ${JSON.stringify(PT)},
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
`;
await writeFile(OUT, body);
console.log(JSON.stringify({
  out: OUT, MB: (body.length / 1048576).toFixed(2),
  water: water.length, roads: roadsOut.length, rail: railOut.length,
  admin: adminOut.length, places: placesOut.length,
}));
