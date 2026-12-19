// 第二版：按关系ID批量拉几何，避开大bbox扫描超时。
// railRoutes.json 已在 osm-cache-njlines/（42条关系tags）。
// 产出：relgeom.json（关系完整几何，按ID）、railWays.json、stations.json
import { writeFile, readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE = process.env.CM_NJ_SRC || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'osm-cache-njlines');
const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const BBOX = '31.1,117.7,32.75,119.4';

async function fetchOne(url, body, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 180000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'CMGame/1.0 (Nanjing-Maanshan map builder)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(body),
        signal: ctl.signal,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = JSON.parse(await res.text());
      if (!json.elements) throw new Error('no elements');
      return json;
    } catch (e) {
      console.error('    retry ' + (i + 1) + '/' + tries + ': ' + e.message);
      await new Promise(r => setTimeout(r, 5000 * (i + 1)));
    }
  }
  throw new Error('fetch failed');
}
async function fetchQuery(q, label) {
  for (const ep of ENDPOINTS) {
    try { const j = await fetchOne(ep, q); console.log('  ok', label, j.elements.length, '←', ep.split('/')[2]); return j.elements; }
    catch (e) { console.error('  endpoint failed:', ep.split('/')[2], e.message); }
  }
  throw new Error('all endpoints failed: ' + label);
}
const dedup = (els) => { const s = new Set(), o = []; for (const e of els) { const k = e.type + ':' + e.id; if (s.has(k)) continue; s.add(k); o.push(e); } return o; };
const save = async (name, els) => { await writeFile(path.join(CACHE, name + '.json'), JSON.stringify({ elements: els })); console.log('saved', name, els.length, 'elements'); };

// ---- 1. 关系完整几何：按ID分批（每批8条）----
const rels = JSON.parse(await readFile(path.join(CACHE, 'railRoutes.json'), 'utf8')).elements;
const ids = rels.map(r => r.id);
try { const s = await stat(path.join(CACHE, 'relgeom.json')); if (s.size > 500) console.log('skip relgeom'); else throw 0; }
catch {
  const geom = [];
  for (let i = 0; i < ids.length; i += 8) {
    const batch = ids.slice(i, i + 8).join(',');
    console.log('relgeom batch', i, '-', i + batch.split(',').length);
    const els = await fetchQuery(`[out:json][timeout:150];rel(id:${batch});out geom;`, 'relgeom');
    geom.push(...els);
  }
  await save('relgeom', dedup(geom));
}

// ---- 2. 带线名的铁路 way：按主题分块（小块）----
try { const s = await stat(path.join(CACHE, 'railWays.json')); if (s.size > 500) console.log('skip railWays'); else throw 0; }
catch {
  const ways = [];
  const tiles = [
    '31.1,117.7,31.9,118.6', '31.1,118.6,31.9,119.4',
    '31.9,117.7,32.7,118.6', '31.9,118.6,32.7,119.4',
  ];
  for (const bb of tiles) {
    console.log('railWays', bb);
    const els = await fetchQuery(`[out:json][timeout:150];way["railway"~"^(rail|light_rail|subway|monorail)$"]["name"](${bb});out geom;`, 'railWays');
    ways.push(...els);
  }
  await save('railWays', dedup(ways));
}

// ---- 3. 站点：核心4块 ----
try { const s = await stat(path.join(CACHE, 'stations.json')); if (s.size > 500) console.log('skip stations'); else throw 0; }
catch {
  const sts = [];
  const tiles = [
    '31.1,117.7,31.9,118.6', '31.1,118.6,31.9,119.4',
    '31.9,117.7,32.7,118.6', '31.9,118.6,32.7,119.4',
  ];
  for (const bb of tiles) {
    console.log('stations', bb);
    const els = await fetchQuery(`[out:json][timeout:150];(node["railway"~"^(station|halt|subway_entrance)$"](${bb});node["public_transport"="station"](${bb}););out;`, 'stations');
    sts.push(...els);
  }
  await save('stations', dedup(sts));
}
console.log('done');
