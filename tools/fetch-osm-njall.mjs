// 从 Overpass API 分区域拉取南京全域（含六合、浦口西、栖霞东、江宁南、溧水、高淳）及 msnj 西北角 OSM 数据
// 用法：node tools/fetch-osm-njall.mjs [part:theme ...]
import { writeFile, readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';

const CACHE = path.resolve('C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-nj');
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.jp/api/interpreter',
];

const BBOXES = {
  north: '32.04,118.33,32.63,119.26',    // 六合全境 + 浦口西北 + 栖霞东
  south: '31.21,118.48,31.72,119.26',    // 江宁南 + 溧水全境 + 高淳全境
  mid_west: '31.70,118.33,32.06,118.57', // 浦口西南（星甸/桥林/乌江）+ 江宁西
  mid_east: '31.70,119.01,32.06,119.26', // 栖霞南/江宁东（汤山/淳化/湖熟）
  nw_gap: '32.05,117.83,32.27,118.56',   // msnj 西北安徽边角补路网水系
  nw_north: '32.25,117.83,32.63,118.36', // msnj 扩大至南京全域后西北皖苏边角底图
};

function queriesFor(bb) {
  return {
    water: `[out:json][timeout:300];(
      way["natural"="water"](${bb});
      way["waterway"="riverbank"](${bb});
      way["landuse"="reservoir"](${bb});
      way["natural"="wetland"](${bb});
    );out geom;`,
    waterRel: `[out:json][timeout:300];(
      rel["natural"="water"]["type"="multipolygon"](${bb});
      rel["waterway"="riverbank"]["type"="multipolygon"](${bb});
    );out geom;`,
    waterway: `[out:json][timeout:300];way["waterway"~"^(river|canal|stream|drain)$"](${bb});out geom;`,
    roads: `[out:json][timeout:600];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](${bb});out geom;`,
    rail: `[out:json][timeout:300];way["railway"~"^(rail|light_rail)$"](${bb});out geom;`,
    green: `[out:json][timeout:300];(
      way["leisure"~"^(park|nature_reserve|garden)$"](${bb});
      way["landuse"~"^(forest|meadow|grass)$"](${bb});
      way["natural"="wood"](${bb});
    );out geom;`,
    landuse: `[out:json][timeout:300];way["landuse"~"^(residential|commercial|industrial|retail)$"](${bb});out geom;`,
    places: `[out:json][timeout:300];(
      node["place"~"^(city|town|suburb|village|hamlet|quarter|neighbourhood|locality|isolated_dwelling|city_district|borough)$"](${bb});
      node["railway"="station"](${bb});
      node["railway"="halt"](${bb});
      node["amenity"="bus_station"][name](${bb});
    );out;`,
  };
}

const ADMIN_QUERY = `[out:json][timeout:600];rel["boundary"="administrative"]["admin_level"~"^(6|7|8)$"](31.21,118.33,32.63,119.26);out geom;`;

async function fetchOne(url, body, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 360000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'city-metro-map-builder/1.0 (Nanjing full map; contact: local)', 'Content-Type': 'application/x-www-form-urlencoded' },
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
      const wait = 4000 * Math.pow(1.6, i);
      console.error(`  retry ${i + 1}/${tries} after ${Math.round(wait / 1000)}s: ${e.message}`);
      await new Promise(r => setTimeout(r, wait));
    }
  }
  throw new Error('fetch failed: ' + url);
}

async function ensureTask(name, query) {
  const file = path.join(CACHE, name + '.json');
  try {
    const s = await stat(file);
    if (s.size > 500) { console.log('skip', name, s.size); return; }
  } catch {}
  let done = false;
  for (const ep of ENDPOINTS) {
    try {
      console.log('fetch', name, 'from', ep);
      const json = await fetchOne(ep, query);
      await writeFile(file, JSON.stringify(json));
      const s = await stat(file);
      console.log('  ok', name, json.elements.length, 'elements', (s.size / 1048576).toFixed(2), 'MB');
      done = true; break;
    } catch (e) {
      console.error('  endpoint failed:', ep, e.message);
    }
  }
  if (!done) throw new Error('all endpoints failed for ' + name);
}

await mkdir(CACHE, { recursive: true });
const tasks = [];
for (const [part, bb] of Object.entries(BBOXES)) {
  const qs = queriesFor(bb);
  for (const [theme, q] of Object.entries(qs)) {
    tasks.push([`${part}_${theme}`, q]);
  }
}
tasks.push(['admin', ADMIN_QUERY]);
tasks.push(['jurong_minor', `[out:json][timeout:300];way["highway"~"^(living_street|service|road)$"]["service"!~"^(parking_aisle|driveway)$"](31.74,119.01,32.20,119.26);out geom;`]);

const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
for (const [name, query] of tasks) {
  if (only.length && !only.includes(name)) continue;
  await ensureTask(name, query);
}
console.log('all osm nj tasks done');
