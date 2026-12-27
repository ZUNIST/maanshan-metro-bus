// 拉取粤港澳大湾区全景精简 OSM 数据（500 m/格城际尺度试验）
// 范围：21.95–23.65N, 112.40–114.60E（约 226 km × 189 km），452 × 378 格
// 道路精简：仅抓取 motorway|trunk|primary，大幅降低体积并提升渲染效率
// 用法：node tools/fetch-osm-gba.mjs [roads water waterRel coastline waterway admin places railRoutes]
import { writeFile, readFile, stat, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const CACHE = path.resolve(process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-gba');
const TILES_DIR = path.join(CACHE, '_tiles');
const PROXY = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || 'http://127.0.0.1:7890';
const B = { s: 22.00, w: 112.42, n: 23.56, e: 114.52 };
const NX = 4, NY = 3;
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const tileBox = (ix, iy) => {
  const dLon = (B.e - B.w) / NX, dLat = (B.n - B.s) / NY;
  const s = B.s + dLat * iy, n = B.s + dLat * (iy + 1);
  const w = B.w + dLon * ix, e = B.w + dLon * (ix + 1);
  return `${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)}`;
};
const FULL = `${B.s},${B.w},${B.n},${B.e}`;

const Q = {
  // 精简路网：仅高速/快速/国道级主干道
  roads: { tiled: true, q: `[out:json][timeout:300];way["highway"~"^(motorway|trunk|primary)$"](%BB%);out geom;` },
  water: { tiled: true, q: `[out:json][timeout:300];(
    way["natural"="water"](%BB%);
    way["waterway"="riverbank"](%BB%);
    way["landuse"="reservoir"](%BB%);
  );out geom;` },
  waterRel: { tiled: true, q: `[out:json][timeout:300];(
    rel["natural"="water"]["type"="multipolygon"](%BB%);
    rel["waterway"="riverbank"]["type"="multipolygon"](%BB%);
  );out geom;` },
  coastline: { tiled: false, q: `[out:json][timeout:300];way["natural"="coastline"](%BB%);out geom;` },
  waterway: { tiled: false, q: `[out:json][timeout:300];way["waterway"="river"](%BB%);out geom;` },
  admin: { tiled: false, q: `[out:json][timeout:300];rel["boundary"="administrative"]["admin_level"~"^(4|5|6)$"](%BB%);out geom;` },
  places: { tiled: false, q: `[out:json][timeout:300];(
    node["place"~"^(city|town|city_district|borough)$"](%BB%);
    node["aeroway"="aerodrome"](%BB%);
    way["aeroway"="aerodrome"](%BB%);
  );out center;` },
  railRoutes: { tiled: false, q: `[out:json][timeout:420];(
    rel["route"~"^(subway|train|light_rail|railway|monorail)$"](%BB%);
  );out geom;` },
  stations: { tiled: false, q: `[out:json][timeout:300];(
    node["railway"~"^(station|halt|stop|tram_stop|subway_entrance)$"]["name"](%BB%);
    node["public_transport"~"^(station|stop_position|platform)$"]["name"](%BB%);
    way["railway"="station"]["name"](%BB%);
    way["public_transport"="station"]["name"](%BB%);
  );out center;` },
  landuse: { tiled: true, q: `[out:json][timeout:180];way["landuse"~"^(residential|industrial|commercial|retail|institutional|education|construction)$"](%BB%);out bb center;` },
  reserves: { tiled: false, q: `[out:json][timeout:300];(
    rel["boundary"="protected_area"](%BB%);
    way["boundary"="protected_area"](%BB%);
    rel["leisure"="nature_reserve"](%BB%);
    way["leisure"="nature_reserve"](%BB%);
    rel["boundary"="national_park"](%BB%);
  );out geom;` },
  woods: { tiled: true, q: `[out:json][timeout:240];(
    way["natural"="wood"](%BB%);
    way["landuse"="forest"](%BB%);
    rel["natural"="wood"]["type"="multipolygon"](%BB%);
    rel["landuse"="forest"]["type"="multipolygon"](%BB%);
  );out geom;` },
};

function fetchCurl(url, body) {
  const args = ['-sS', '-L', '--max-time', '240', '-x', PROXY, '-H', 'Content-Type: application/x-www-form-urlencoded', '-A', 'city-metro-gba-builder/1.0', '--data-urlencode', 'data=' + body, url];
  const r = spawnSync('curl.exe', args, { maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('curl exit ' + r.status + ': ' + (r.stderr || '').trim().slice(0, 160));
  return r.stdout;
}

async function fetchWithRotate(body, tries = 9) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    const url = ENDPOINTS[i % ENDPOINTS.length];
    try {
      const txt = fetchCurl(url, body);
      const json = JSON.parse(txt);
      if (!json.elements) throw new Error('no elements from ' + new URL(url).hostname);
      return json;
    } catch (e) {
      lastErr = e;
      const wait = Math.min(25000, 3000 * Math.pow(1.4, i));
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
    if (s.size > 200) { console.log('skip', key, (s.size / 1048576).toFixed(2) + ' MB'); continue; }
  } catch {}
  const parts = [];
  if (def.tiled) { for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) parts.push(tileBox(ix, iy)); }
  else parts.push(FULL);
  const seen = new Set(), elements = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const bb = parts[pi];
    const tf = path.join(TILES_DIR, `${key}_${pi}.json`);
    let json = null;
    try { const ts = await stat(tf); if (ts.size > 10) { json = JSON.parse(await readFile(tf, 'utf8')); console.log(`[${key}] tile ${pi+1}/${parts.length} cached`); } } catch {}
    if (!json) {
      console.log(`[${key}] tile ${pi+1}/${parts.length} (${bb})...`);
      json = await fetchWithRotate(def.q.replace(/%BB%/g, bb));
      await writeFile(tf, JSON.stringify({ elements: json.elements }));
      await new Promise(r => setTimeout(r, 1200));
    }
    for (const el of json.elements) {
      const k = el.type + '/' + el.id;
      if (!seen.has(k)) { seen.add(k); elements.push(el); }
    }
    console.log(`  total ${elements.length}`);
  }
  await writeFile(file, JSON.stringify({ elements }));
  const st = await stat(file);
  console.log(`saved ${key}.json: ${elements.length} el, ${(st.size / 1048576).toFixed(2)} MB`);
}
console.log('ALL DONE');
