// 拉取宁马双城范围的地铁/城际铁路数据，用于生成 2027 既有线网。
// 范围：msnj 图 lon 117.835–119.265, lat 31.201–32.62（略放大到 117.7–119.4 / 31.1–32.75）。
// 分块 + 多端点重试 + 缓存跳过，避免单次 Overpass 超时。
// 用法：node tools/fetch-osm-njlines.mjs [主题名...]
import { writeFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE = process.env.CM_NJ_SRC || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'osm-cache-njlines');
const B = { s: 31.10, w: 117.70, n: 32.75, e: 119.40 };
const NX = 5, NY = 5;
const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',   // 全球覆盖，南京实测可用
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  // osm.ch 只有瑞士数据，对中国查询静默返回空——不用
];

const tileBox = function (ix, iy) {
  const dLon = (B.e - B.w) / NX, dLat = (B.n - B.s) / NY;
  const s = B.s + dLat * iy, n = B.s + dLat * (iy + 1);
  const w = B.w + dLon * ix, e = B.w + dLon * (ix + 1);
  return s.toFixed(4) + ',' + w.toFixed(4) + ',' + n.toFixed(4) + ',' + e.toFixed(4);
};

// 主题。railRoutes 取关系 tags（全 bbox 不分块，结果小）；relgeom 取关系完整几何（分块）；
// railWays 取带 line name 的铁路 way（线形寻路）；stations 取站点；trainRoutes 取城际国铁关系。
const Q = {
  railRoutes: { tiled: true, q: `[out:json][timeout:120];rel["route"~"^(subway|light_rail|monorail)$"](%BB%);out tags;` },
  trainRoutes: { tiled: true, q: `[out:json][timeout:120];rel["route"~"^(train|railway)$"](%BB%);out tags;` },
  relgeom: { tiled: true, q: `[out:json][timeout:120];rel["route"~"^(subway|light_rail|monorail|train)$"](%BB%);out geom;` },
  railWays: { tiled: true, q: `[out:json][timeout:180];way["railway"~"^(rail|light_rail|subway|monorail)$"]["name"](%BB%);out geom;` },
  stations: { tiled: true, q: `[out:json][timeout:120];(node["railway"~"^(station|halt|subway_entrance)$"](%BB%);node["public_transport"="station"](%BB%););out;` },
};

async function fetchOne(url, body, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 200000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'CMGame/1.0 (Nanjing-Maanshan map builder)', 'Content-Type': 'application/x-www-form-urlencoded' },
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
      const wait = 6000 * Math.pow(1.6, i);
      console.error('    retry ' + (i + 1) + '/' + tries + ' after ' + Math.round(wait / 1000) + 's: ' + e.message);
      await new Promise(r => setTimeout(r, wait));
    }
  }
  throw new Error('fetch failed');
}

await mkdir(CACHE, { recursive: true });
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
for (const [key, def] of Object.entries(Q)) {
  if (only.length && !only.includes(key)) continue;
  const file = path.join(CACHE, key + '.json');
  try { const s = await stat(file); if (s.size > 500) { console.log('skip', key, (s.size / 1048576).toFixed(2) + ' MB'); continue; } } catch {}

  const parts = def.tiled ? [] : [B.s + ',' + B.w + ',' + B.n + ',' + B.e];
  if (def.tiled) for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) parts.push(tileBox(ix, iy));

  const all = [];
  let failed = false;
  for (let pi = 0; pi < parts.length; pi++) {
    const body = def.q.replace(/%BB%/g, parts[pi]);
    console.log('fetch', key, '(' + (pi + 1) + '/' + parts.length + ')', parts[pi]);
    let ok = false;
    for (const ep of ENDPOINTS) {
      try { const json = await fetchOne(ep, body); all.push(...json.elements); console.log('  ok', json.elements.length, '←', ep.split('/')[2]); ok = true; break; }
      catch (e) { console.error('  endpoint failed:', ep.split('/')[2], e.message); }
    }
    if (!ok) { failed = true; console.error('  !! tile failed:', parts[pi]); break; }
  }
  if (failed) { console.error('  skip saving', key, '(incomplete)'); continue; }
  // 关系几何按 id 去重（相邻块会重复同一个关系）
  const seen = new Set(); const uniq = [];
  for (const e of all) { if (seen.has(e.type + ':' + e.id)) continue; seen.add(e.type + ':' + e.id); uniq.push(e); }
  await writeFile(file, JSON.stringify({ elements: uniq }));
  console.log('saved', key, uniq.length, 'elements', ((await stat(file)).size / 1048576).toFixed(2) + ' MB');
}
console.log('done');
