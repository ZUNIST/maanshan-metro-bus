// 从 OpenFreeMap（OpenMapTiles 矢量瓦片，数据来自 OSM）提取京阪神底图要素，
// 输出成与 tools/build-geo.mjs 相同的 OSM 缓存格式（water/waterway/roads/rail/green/landuse/admin/places/poi/busstop/minor），
// 之后直接跑 tools/build-geo-os.mjs 生成 js/geo_os.js。
// 用法：node tools/extract-osm-tiles.mjs [--zoom 14] [--parallel 6]
import { readFile, writeFile, mkdir, stat, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { VectorTile } from '../../osm-tools/node_modules/@mapbox/vector-tile/index.js';
import { PbfReader } from '../../osm-tools/node_modules/pbf/index.js';

const CACHE = process.env.CM_CACHE || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os';
const B = (function () {
  const raw = process.env.CM_BBOX;   // 调试用：s,w,n,e
  if (!raw) return { s: 34.15, w: 134.95, n: 35.15, e: 136.00 };
  const a = raw.split(',').map(Number);
  return { s: a[0], w: a[1], n: a[2], e: a[3] };
})();
const LIMIT = Number(process.env.CM_LIMIT || 0);   // 调试用：只处理前 N 块
const TPL = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';
const argv = process.argv.slice(2);
const Z = Number((argv.find(a => a.startsWith('--zoom=')) || '--zoom=14').split('=')[1]);
const PAR = Number((argv.find(a => a.startsWith('--parallel=')) || '--parallel=6').split('=')[1]);

// ---------- 瓦片坐标 ----------
const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * Math.pow(2, z));
const lat2y = (lat, z) => {
  const r = lat * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z));
};
const x2lon = (x, z) => x / Math.pow(2, z) * 360 - 180;
const y2lat = (y, z) => {
  const n = Math.PI - 2 * Math.PI * y / Math.pow(2, z);
  return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

const x0 = lon2x(B.w, Z), x1 = lon2x(B.e, Z), y0 = lat2y(B.n, Z), y1 = lat2y(B.s, Z);
const tiles = [];
for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push([x, y]);
if (LIMIT && tiles.length > LIMIT) tiles.length = LIMIT;
console.log(`z${Z} 覆盖 ${tiles.length} 块瓦片（x ${x0}-${x1}, y ${y0}-${y1}）`);

const TDIR = path.join(CACHE, 'tiles', 'z' + Z);
const FD = path.join(CACHE, 'feat');
await mkdir(TDIR, { recursive: true });
await mkdir(FD, { recursive: true });

const inBox = (lat, lon) => lat >= B.s && lat <= B.n && lon >= B.w && lon <= B.e;

// ---------- 抓瓦片（带本地缓存） ----------
const getTile = async function (x, y) {
  const f = path.join(TDIR, x + '_' + y + '.pbf');
  try { const s = await stat(f); if (s.size > 20) return await readFile(f); } catch { }
  const url = TPL.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(f, buf);
      return buf;
    } catch (e) {
      if (i === 3) { console.error('  tile fail', x, y, e.message); return null; }
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
  }
  return null;
};

// ---------- 主题映射 ----------
// 输出文件名 → 要素数组（写成分行 JSON，最后合并）
const SINK = {};
const SEEN = new Map();          // 主题 → Set(几何指纹)：z14 瓦片边界会把同一条路重复给出
const push = (theme, obj) => {
  const g = obj.geometry;
  if (g && g.length >= 2) {
    const a = g[0], b = g[g.length - 1];
    const fp = g.length + ':' + Math.round(a.lat * 2e5) + ',' + Math.round(a.lon * 2e5) + ':' +
      Math.round(b.lat * 2e5) + ',' + Math.round(b.lon * 2e5);
    let set = SEEN.get(theme); if (!set) { set = new Set(); SEEN.set(theme, set); }
    if (set.has(fp)) return;
    set.add(fp);
  }
  (SINK[theme] || (SINK[theme] = [])).push(obj);
};

const roadClassOf = function (p) {
  const c = String(p.class || ''), sc = String(p.subclass || '');
  if (c === 'motorway') return 'motorway';
  if (c === 'trunk') return 'trunk';
  if (c === 'primary') return 'primary';
  if (c === 'secondary') return 'secondary';
  if (c === 'tertiary') return 'tertiary';
  if (c === 'minor') return sc === 'service' ? 'service' : 'residential';
  if (c === 'service') return 'service';
  if (c === 'track') return 'track';
  return null;
};

// 把 MVT 的多段线转成 [ {lat,lon}, ... ] 数组
const linesOf = function (feature, extent, tx, ty) {
  const out = [];
  const g = feature.loadGeometry();
  for (const ring of g) {
    if (!ring || ring.length < 2) continue;
    const pts = ring.map(pt => ({
      lon: x2lon(tx + pt.x / extent, Z),
      lat: y2lat(ty + pt.y / extent, Z),
    }));
    out.push(pts);
  }
  return out;
};

let done = 0, feat = 0;
const work = async function (tx, ty) {
  const buf = await getTile(tx, ty);
  if (!buf) return;
  let tile;
  try { tile = new VectorTile(new PbfReader(buf)); } catch (e) { return; }

  // 水面 / 水系
  const W = tile.layers.water;
  if (W) for (let i = 0; i < W.length; i++) {
    const f = W.feature(i), p = f.properties, ext = W.extent;
    for (const pts of linesOf(f, ext, tx, ty)) {
      if (!pts.some(q => inBox(q.lat, q.lon))) continue;
      const ring = f.type === 3 && pts.length > 3;
      push('water', { type: 'way', tags: { natural: 'water', name: p.name || p['name:ja'] || '' }, geometry: pts.concat(ring ? [pts[0]] : []) });
    }
  }
  const WW = tile.layers.waterway;
  if (WW) for (let i = 0; i < WW.length; i++) {
    const f = WW.feature(i), p = f.properties, ext = WW.extent;
    for (const pts of linesOf(f, ext, tx, ty)) {
      if (!pts.some(q => inBox(q.lat, q.lon))) continue;
      const k = String(p.class || 'river');
      push('waterway', { type: 'way', tags: { waterway: /river|canal|stream|drain/.test(k) ? k : 'river', name: p.name || '' }, geometry: pts });
    }
  }
  // 道路
  const T = tile.layers.transportation;
  if (T) for (let i = 0; i < T.length; i++) {
    const f = T.feature(i), p = f.properties, ext = T.extent;
    const cls = roadClassOf(p);
    if (cls) {
      if (cls === 'service') continue;   // 内部路不进底图（体量太大，且对城区形态没有影响）
      const theme = 'roads';
      for (const pts of linesOf(f, ext, tx, ty)) {
        if (!pts.some(q => inBox(q.lat, q.lon))) continue;
        push(theme, { type: 'way', tags: { highway: cls, name: p.name || '', bridge: p.brunnel === 'bridge' ? 'yes' : '', tunnel: p.brunnel === 'tunnel' ? 'yes' : '' }, geometry: pts });
      }
      continue;
    }
    // 铁路（含地铁、路面电车；瓦片不带线路名与公司，只画通道）
    if (String(p.class) === 'rail') {
      if (p.service === 'siding' || p.service === 'yard' || p.service === 'crossover' || p.service === 'spur') continue;
      for (const pts of linesOf(f, ext, tx, ty)) {
        if (!pts.some(q => inBox(q.lat, q.lon))) continue;
        push('rail', { type: 'way', tags: { railway: 'rail', bridge: p.brunnel === 'bridge' ? 'yes' : '', tunnel: p.brunnel === 'tunnel' ? 'yes' : '' }, geometry: pts });
      }
    }
  }
  // 绿地（park / landcover wood, grass, garden；landuse 里的 forest）
  const LC = tile.layers.landcover;
  if (LC) for (let i = 0; i < LC.length; i++) {
    const f = LC.feature(i), p = f.properties, ext = LC.extent;
    const sub = String(p.subclass || ''), cls = String(p.class || '');
    const isPark = sub === 'park' || sub === 'garden' || sub === 'recreation_ground' || sub === 'grass';
    const isWood = sub === 'wood' || sub === 'forest' || cls === 'wood';
    if (!isPark && !isWood) continue;
    for (const pts of linesOf(f, ext, tx, ty)) {
      if (!pts.some(q => inBox(q.lat, q.lon))) continue;
      const ring = pts.length > 3 ? pts.concat([pts[0]]) : pts;
      push('green', { type: 'way', tags: isWood ? { natural: 'wood', name: p.name || '' } : { leisure: 'park', name: p.name || '' }, geometry: ring });
    }
  }
  // 用地（residential / commercial / industrial ...）
  const LU = tile.layers.landuse;
  if (LU) for (let i = 0; i < LU.length; i++) {
    const f = LU.feature(i), p = f.properties, ext = LU.extent;
    const cls = String(p.class || '');
    const keep = /residential|commercial|industrial|retail|farmland|cemetery|military|port|railway/.test(cls);
    if (!keep) continue;
    for (const pts of linesOf(f, ext, tx, ty)) {
      if (!pts.some(q => inBox(q.lat, q.lon))) continue;
      const ring = pts.length > 3 ? pts.concat([pts[0]]) : pts;
      push('landuse', { type: 'way', tags: { landuse: cls }, geometry: ring });
    }
  }
  // 地名与车站（点要素）
  const PL = tile.layers.place;
  if (PL) for (let i = 0; i < PL.length; i++) {
    const f = PL.feature(i), p = f.properties, ext = PL.extent;
    const g = f.loadGeometry(); const pt = g[0] && g[0][0]; if (!pt) continue;
    const lon = x2lon(tx + pt.x / ext, Z), lat = y2lat(ty + pt.y / ext, Z);
    if (!inBox(lat, lon)) continue;
    const name = p.name || p['name:ja'] || p['name:zh'] || '';
    if (!name) continue;
    push('places', { type: 'node', lat: lat, lon: lon, tags: { place: String(p.class || 'locality'), name: name } });
  }
  const POI = tile.layers.poi;
  if (POI) for (let i = 0; i < POI.length; i++) {
    const f = POI.feature(i), p = f.properties, ext = POI.extent;
    const g = f.loadGeometry(); const pt = g[0] && g[0][0]; if (!pt) continue;
    const lon = x2lon(tx + pt.x / ext, Z), lat = y2lat(ty + pt.y / ext, Z);
    if (!inBox(lat, lon)) continue;
    const name = p.name || p['name:ja'] || p['name:zh'] || '';
    if (!name) continue;
    const cls = String(p.class || ''), sub = String(p.subclass || '');
    if (cls === 'railway') push('places', { type: 'node', lat: lat, lon: lon, tags: { railway: 'station', name: name } });
    else if (cls === 'bus' && sub === 'bus_stop') push('busstop', { type: 'node', lat: lat, lon: lon, tags: { highway: 'bus_stop', name: name } });
    else push('poi', { type: 'node', lat: lat, lon: lon, tags: { amenity: cls, name: name } });
  }
  done++;
  if (done % 50 === 0) console.log(`  ${done}/${tiles.length} tiles, ${Object.values(SINK).reduce((s, a) => s + a.length, 0)} 要素`);
};

// 并发抓取
let idx = 0;
const worker = async function () {
  while (idx < tiles.length) {
    const i = idx++;
    await work(tiles[i][0], tiles[i][1]);
  }
};
await Promise.all(Array.from({ length: PAR }, worker));

// 合并写出（与 Build-geo 期望的 {elements:[...]} 一致）
for (const theme in SINK) {
  const arr = SINK[theme];
  await writeFile(path.join(CACHE, theme + '.json'), JSON.stringify({ elements: arr }));
  console.log('saved', theme, arr.length, 'elements', (JSON.stringify({ elements: arr }).length / 1048576).toFixed(1) + ' MB');
}
console.log('done', done, 'tiles');
