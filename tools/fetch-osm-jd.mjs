// 拉取大嘉定—边和都市带（胡志明市·守德·平阳南·边和）OSM 数据，3×3 分块、逐块缓存断点续传
// 用法：node tools/fetch-osm-jd.mjs [主题名...]
// 范围：10.56–11.08N, 106.46–107.02E（约 61 km × 58 km）
import { writeFile, readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';

const CACHE = path.resolve(process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-jd');
const TILES_DIR = path.join(CACHE, '_tiles');
const B = { s: 10.56, w: 106.46, n: 11.08, e: 107.02 };
const NX = 3, NY = 3;
const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const tileBox = function (ix, iy) {
  const dLon = (B.e - B.w) / NX, dLat = (B.n - B.s) / NY;
  const s = B.s + dLat * iy, n = B.s + dLat * (iy + 1);
  const w = B.w + dLon * ix, e = B.w + dLon * (ix + 1);
  return s.toFixed(4) + ',' + w.toFixed(4) + ',' + n.toFixed(4) + ',' + e.toFixed(4);
};
const FULL = B.s + ',' + B.w + ',' + B.n + ',' + B.e;

const Q = {
  water: { tiled: true, q: `[out:json][timeout:400];(
    way["natural"="water"](%BB%);
    way["waterway"="riverbank"](%BB%);
    way["landuse"="reservoir"](%BB%);
    way["natural"="wetland"](%BB%);
  );out geom;` },
  waterRel: { tiled: true, q: `[out:json][timeout:400];(
    rel["natural"="water"]["type"="multipolygon"](%BB%);
    rel["waterway"="riverbank"]["type"="multipolygon"](%BB%);
  );out geom;` },
  rail: { tiled: true, q: `[out:json][timeout:400];way["railway"~"^(rail|light_rail|subway|monorail|tram)$"](%BB%);out geom;` },
  places: { tiled: false, q: `[out:json][timeout:600];(
    node["place"~"^(city|town|suburb|village|hamlet|quarter|neighbourhood|locality|city_district|borough)$"](%BB%);
    node["railway"="station"](%BB%);
    node["railway"="halt"](%BB%);
    node["amenity"="bus_station"][name](%BB%);
    node["aeroway"="aerodrome"](%BB%);
    way["aeroway"="aerodrome"](%BB%);
  );out center;` },
  admin: { tiled: false, q: `[out:json][timeout:600];rel["boundary"="administrative"]["admin_level"~"^(4|6|8)$"](%BB%);out geom;` },
  railRoutes: { tiled: false, q: `[out:json][timeout:600];rel["route"~"^(train|subway|light_rail|monorail|tram)$"](%BB%);out tags;` },
  waterway: { tiled: true, q: `[out:json][timeout:400];way["waterway"~"^(river|canal|stream|drain)$"](%BB%);out geom;` },
  green: { tiled: true, q: `[out:json][timeout:400];(
    way["leisure"~"^(park|nature_reserve|garden)$"](%BB%);
    way["landuse"~"^(forest|meadow|grass)$"](%BB%);
    way["natural"="wood"](%BB%);
  );out geom;` },
  roads: { tiled: true, q: `[out:json][timeout:600];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](%BB%);out geom;` },
  landuse: { tiled: true, q: `[out:json][timeout:600];way["landuse"~"^(residential|commercial|industrial|retail|farmland|port|cemetery|military)$"](%BB%);out geom;` },
};

async function fetchWithRotate(body, tries = 12) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    const url = ENDPOINTS[i % ENDPOINTS.length];
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 650000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'city-metro-map-builder/1.0 (Jiading fan map; contact: local)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(body),
        signal: ctl.signal,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + new URL(url).hostname);
      const txt = await res.text();
      const json = JSON.parse(txt);
      if (!json.elements) throw new Error('no elements from ' + new URL(url).hostname);
      return json;
    } catch (e) {
      lastErr = e;
      const wait = Math.min(45000, 4000 * Math.pow(1.35, i));
      console.error(`  retry ${i + 1}/${tries} (${e.message}), wait ${Math.round(wait / 1000)}s`);
      await new Promise(r => setTimeout(r, wait));
    }
  }
  throw lastErr || new Error('fetch failed');
}

await mkdir(CACHE, { recursive: true });
await mkdir(TILES_DIR, { recursive: true });
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));

for (const [key, def] of Object.entries(Q)) {
  if (only.length && !only.includes(key)) continue;
  const file = path.join(CACHE, key + '.json');
  try {
    const s = await stat(file);
    if (s.size > 500) {
      console.log('skip', key, (s.size / 1048576).toFixed(2) + ' MB');
      continue;
    }
  } catch {}

  const parts = [];
  if (def.tiled) {
    for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) parts.push(tileBox(ix, iy));
  } else {
    parts.push(FULL);
  }

  const seen = new Set();
  const elements = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const bb = parts[pi];
    const tileFile = path.join(TILES_DIR, `${key}_${pi}.json`);
    let json = null;
    try {
      const ts = await stat(tileFile);
      if (ts.size > 10) {
        json = JSON.parse(await readFile(tileFile, 'utf8'));
        console.log(`[${key}] tile ${pi + 1}/${parts.length} cached (${(json.elements || []).length} el)`);
      }
    } catch {}
    if (!json) {
      const query = def.q.replace(/%BB%/g, bb);
      console.log(`[${key}] tile ${pi + 1}/${parts.length} (${bb})...`);
      json = await fetchWithRotate(query);
      await writeFile(tileFile, JSON.stringify({ elements: json.elements }));
      await new Promise(r => setTimeout(r, 1500));
    }
    let added = 0;
    for (const el of json.elements) {
      const k = el.type + '/' + el.id;
      if (seen.has(k)) continue;
      seen.add(k);
      elements.push(el);
      added++;
    }
    console.log(`  +${added} elements (total ${elements.length})`);
  }

  await writeFile(file, JSON.stringify({ elements }));
  const st = await stat(file);
  console.log(`saved ${key}.json: ${elements.length} elements, ${(st.size / 1048576).toFixed(2)} MB`);
}
console.log('ALL DONE');
