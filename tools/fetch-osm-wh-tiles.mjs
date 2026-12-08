// 自适应瓦片抓取芜湖 OSM（地图 id = wu，wh 已被武汉占用）：整幅/中幅查询会被镜像 504，这里把范围切成小格，
// 某一格失败就再四等分（最多两级），逐格落盘，最后按主题合并成缓存文件给 build-geo-wh.mjs。
// 用法：node tools/fetch-osm-wh-tiles.mjs [主题名...]
import { writeFile, readFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';

const CACHE = path.resolve('C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-wu');
const TILE_DIR = path.join(CACHE, 'tiles');
const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
// 整个芜湖市辖区（含南陵南部、无为西部）：北纬 30°38′–31°32′、东经 117°38′–118°46′
const BB = { s: 30.620, w: 117.630, n: 31.535, e: 118.760 };
const BASE = 3;      // 默认基础 3×3
const MAX_DEPTH = 2; // 失败再四等分两级（→ 12×12）
// 道路要素最多、最容易触发镜像限流：用更细的网格一次成功，不再靠四等分重试
const BASE_BY = { roads: 8, water: 5, waterway: 5 };
const PACE_MS = 1500;   // 镜像对我们已限流，放慢到 1.5 秒一次 // 请求之间的间隔，避免连续大查询被 504

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const q = (theme, bb) => ({
  water: `[out:json][timeout:120];(way["natural"="water"](${bb});way["waterway"="riverbank"](${bb});way["landuse"="reservoir"](${bb}););out geom;`,
  waterRel: `[out:json][timeout:120];(rel["natural"="water"]["type"="multipolygon"](${bb});rel["waterway"="riverbank"]["type"="multipolygon"](${bb}););out geom;`,
  waterway: `[out:json][timeout:120];way["waterway"~"^(river|canal|stream|drain)$"](${bb});out geom;`,
  roads: `[out:json][timeout:180];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](${bb});out geom;`,
  rail: `[out:json][timeout:120];way["railway"~"^(rail|light_rail)$"](${bb});out geom;`,
  green: `[out:json][timeout:120];(way["leisure"~"^(park|nature_reserve|garden)$"](${bb});way["landuse"~"^(forest|meadow|grass)$"](${bb});way["natural"="wood"](${bb}););out geom;`,
  admin: `[out:json][timeout:120];rel["boundary"="administrative"]["admin_level"~"^(6|7|8)$"](${bb});out geom;`,
  places: `[out:json][timeout:120];(node["place"~"^(city|town|suburb|village|hamlet|quarter|neighbourhood|locality|isolated_dwelling|city_district|borough)$"](${bb});node["railway"="station"](${bb});node["railway"="halt"](${bb});node["amenity"="bus_station"][name](${bb}););out;`,
})[theme];

const bbStr = (b) => `${b.s.toFixed(4)},${b.w.toFixed(4)},${b.n.toFixed(4)},${b.e.toFixed(4)}`;
const keyOf = (theme, b) => `${theme}_${b.s.toFixed(3)}_${b.w.toFixed(3)}_${b.n.toFixed(3)}_${b.e.toFixed(3)}.json`;
const quad = (b) => {
  const mLat = (b.s + b.n) / 2, mLon = (b.w + b.e) / 2;
  return [
    { s: b.s, w: b.w, n: mLat, e: mLon }, { s: b.s, w: mLon, n: mLat, e: b.e },
    { s: mLat, w: b.w, n: b.n, e: mLon }, { s: mLat, w: mLon, n: b.n, e: b.e },
  ];
};

async function attempt(theme, b) {
  const body = q(theme, bbStr(b));
  if (!body) return null;
  for (const ep of ENDPOINTS) {
    await sleep(PACE_MS);
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 180000);
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'User-Agent': 'city-metro-map-builder/1.0 (Wuhu fan map; contact: local)', 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: 'data=' + encodeURIComponent(body), signal: ctl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      if (!j.elements) throw new Error('no elements');
      return j.elements;
    } catch (e) { /* 换下一个镜像 */ }
  }
  return null;
}

async function fetchCell(theme, b, depth) {
  const file = path.join(TILE_DIR, keyOf(theme, b));
  try { const s = await stat(file); if (s.size > 40) return JSON.parse(await readFile(file, 'utf8')); } catch { }
  const els = await attempt(theme, b);
  if (els) { await writeFile(file, JSON.stringify(els)); return els; }
  if (depth <= 0) { console.log('  !! 放弃', theme, bbStr(b)); return []; }
  const out = [];
  for (const c of quad(b)) out.push(...await fetchCell(theme, c, depth - 1));
  return out;
}

await mkdir(TILE_DIR, { recursive: true });
const only = process.argv.slice(2);
const themes = only.length ? only : ['water', 'waterRel', 'waterway', 'roads', 'rail', 'green', 'admin', 'places'];
for (const theme of themes) {
  const N = BASE_BY[theme] || BASE;
  const dLat = (BB.n - BB.s) / N, dLon = (BB.e - BB.w) / N;
  const all = new Map();
  let t0 = Date.now();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const b = { s: BB.s + dLat * j, n: BB.s + dLat * (j + 1), w: BB.w + dLon * i, e: BB.w + dLon * (i + 1) };
    process.stdout.write(`${theme} ${j * N + i + 1}/${N * N} ... `);
    const els = await fetchCell(theme, b, theme === 'roads' ? 1 : MAX_DEPTH);
    console.log(els.length);
    for (const el of els) all.set(el.type + '/' + el.id, el);
  }
  const out = { version: 0.6, generator: 'tiled-adaptive', elements: [...all.values()] };
  await writeFile(path.join(CACHE, theme + '.json'), JSON.stringify(out));
  console.log(`done ${theme}: ${out.elements.length} elements in ${Math.round((Date.now() - t0) / 1000)}s`);
}
console.log('all done');
