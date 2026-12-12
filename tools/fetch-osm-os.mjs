// 拉取京阪神（大阪·神户·京都·奈良·和歌山）都市带的 OSM 数据，分块、可断点续传、多重试
// 用法：node tools/fetch-osm-os.mjs [主题名...]
// 范围：34.15–35.15N, 134.95–136.00E（约 111 km × 96 km），3×3 分块避免单次 Overpass 超时
import { writeFile, readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';

const CACHE = path.resolve(process.env.CM_CACHE || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os');
const B = { s: 34.15, w: 134.95, n: 35.15, e: 136.00 };
const NX = 3, NY = 3;   // 分块数
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.jp/api/interpreter',
];

// 单块 bbox 字符串
const tileBox = function (ix, iy) {
  const dLon = (B.e - B.w) / NX, dLat = (B.n - B.s) / NY;
  const s = B.s + dLat * iy, n = B.s + dLat * (iy + 1);
  const w = B.w + dLon * ix, e = B.w + dLon * (ix + 1);
  return s.toFixed(4) + ',' + w.toFixed(4) + ',' + n.toFixed(4) + ',' + e.toFixed(4);
};
const FULL = B.s + ',' + B.w + ',' + B.n + ',' + B.e;

// 主题：q = 查询模板（%BB% 替换为 bbox）；tiled = 是否分块
const Q = {
  water: { tiled: true, q: `[out:json][timeout:600];(
    way["natural"="water"](%BB%);
    way["waterway"="riverbank"](%BB%);
    way["landuse"="reservoir"](%BB%);
    way["natural"="wetland"](%BB%);
  );out geom;` },
  waterRel: { tiled: true, q: `[out:json][timeout:600];(
    rel["natural"="water"]["type"="multipolygon"](%BB%);
    rel["waterway"="riverbank"]["type"="multipolygon"](%BB%);
  );out geom;` },
  waterway: { tiled: true, q: `[out:json][timeout:600];way["waterway"~"^(river|canal|stream|drain)$"](%BB%);out geom;` },
  roads: { tiled: true, q: `[out:json][timeout:900];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](%BB%);out geom;` },
  minor: { tiled: true, q: `[out:json][timeout:900];way["highway"~"^(service|living_street)$"](%BB%);out geom;` },
  rail: { tiled: true, q: `[out:json][timeout:600];way["railway"~"^(rail|light_rail|monorail|tram)$"](%BB%);out geom;` },
  green: { tiled: true, q: `[out:json][timeout:600];(
    way["leisure"~"^(park|nature_reserve|garden)$"](%BB%);
    way["landuse"~"^(forest|meadow|grass)$"](%BB%);
    way["natural"="wood"](%BB%);
  );out geom;` },
  landuse: { tiled: true, q: `[out:json][timeout:900];way["landuse"~"^(residential|commercial|industrial|retail|quarry|farmland|orchard|cemetery|military|port)$"](%BB%);out geom;` },
  admin: { tiled: false, q: `[out:json][timeout:900];rel["boundary"="administrative"]["admin_level"~"^(6|7|8)$"](%BB%);out geom;` },
  places: { tiled: false, q: `[out:json][timeout:900];(
    node["place"~"^(city|town|suburb|village|hamlet|quarter|neighbourhood|locality|city_district|borough)$"](%BB%);
    node["railway"="station"](%BB%);
    node["railway"="halt"](%BB%);
    node["amenity"="bus_station"][name](%BB%);
  );out;` },
  busstop: { tiled: true, q: `[out:json][timeout:600];node["highway"="bus_stop"](%BB%);out;` },
  // 既有铁路线（route 关系）：用于生成私铁/JR/地铁公司与其线路、站序
  railRoutes: { tiled: false, q: `[out:json][timeout:900];rel["route"~"^(subway|train|light_rail|tram|monorail)$"](%BB%);out tags;` },
};

async function fetchOne(url, body, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 960000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'city-metro-map-builder/1.0 (Keihanshin fan map; contact: local)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(body),
        signal: ctl.signal,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const txt = await res.text();
      const json = JSON.parse(txt);
      if (!json.elements) throw new Error('no elements');
      return json;
    } catch (e) {
      const wait = 10000 * Math.pow(1.7, i);
      console.error(`  retry ${i + 1}/${tries} after ${Math.round(wait / 1000)}s: ${e.message}`);
      await new Promise(r => setTimeout(r, wait));
    }
  }
  throw new Error('fetch failed: ' + url);
}

await mkdir(CACHE, { recursive: true });
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));

for (const [key, def] of Object.entries(Q)) {
  if (only.length && !only.includes(key)) continue;
  const file = path.join(CACHE, key + '.json');
  try { const s = await stat(file); if (s.size > 1000) { console.log('skip', key, (s.size / 1048576).toFixed(2) + ' MB'); continue; } } catch {}

  const parts = [];
  if (def.tiled) { for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) parts.push(tileBox(ix, iy)); }
  else parts.push(FULL);

  const all = [];
  let failed = false;
  for (let pi = 0; pi < parts.length; pi++) {
    const body = def.q.replace(/%BB%/g, parts[pi]);
    console.log('fetch', key, '(' + (pi + 1) + '/' + parts.length + ')', parts[pi]);
    let ok = false;
    for (const ep of ENDPOINTS) {
      try {
        const json = await fetchOne(ep, body);
        all.push(...json.elements);
        console.log('  ok', json.elements.length, 'elements ←', ep.split('/')[2]);
        ok = true; break;
      } catch (e) { console.error('  endpoint failed:', ep.split('/')[2], e.message); }
    }
    if (!ok) { failed = true; console.error('  !! tile failed:', parts[pi]); break; }
  }
  if (failed) { console.error('  skip saving', key, '(incomplete)'); continue; }
  await writeFile(file, JSON.stringify({ elements: all }));
  const s = await stat(file);
  console.log('saved', key, all.length, 'elements', (s.size / 1048576).toFixed(2) + ' MB');
}
console.log('done');
