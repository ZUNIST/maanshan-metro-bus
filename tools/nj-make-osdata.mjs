// 把拉取到的南京 OSM 原始数据（osm-cache-njlines/）转成 build-os-lines.mjs 需要的 4 个文件格式。
// 输出目录 osm-cache-njlines/osdata/：line-rels.json / relgeometry.json / ways-geom.json / stations2.json
// 投影沿用 msnj 图：lon0=117.835, lat0=32.62, kx=377.7, ky=444.1, w=540, h=630。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = process.env.CM_NJ_SRC || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'osm-cache-njlines');
const OUT = path.join(SRC, 'osdata');
await mkdir(OUT, { recursive: true });
const load = async (n) => JSON.parse(await readFile(path.join(SRC, n + '.json'), 'utf8')).elements;

// ---------- 1. relgeometry.json：关系ID → {stops, ways} ----------
const relgeom = {};
for (const e of await load('relgeom')) {
  if (e.type !== 'relation') continue;
  const stops = [], ways = [];
  for (const m of e.members || []) {
    if (m.type === 'node' && (m.role === 'stop' || m.role === 'platform') && Number.isFinite(m.lat)) {
      stops.push([m.lat, m.lon, m.role === 'platform' ? 'platform' : 'stop']);
    } else if (m.type === 'way' && m.geometry && m.geometry.length > 1) {
      ways.push(m.geometry.map(g => [g.lat, g.lon]));
    }
  }
  relgeom[String(e.id)] = { stops, ways };
}
await writeFile(path.join(OUT, 'relgeometry.json'), JSON.stringify(relgeom));
console.log('relgeometry.json', Object.keys(relgeom).length, '关系');

// ---------- 2. ways-geom.json：原样保留（build-os-lines 读 .elements） ----------
const railWays = await load('railWays');
await writeFile(path.join(OUT, 'ways-geom.json'), JSON.stringify({ elements: railWays }));
console.log('ways-geom.json', railWays.length, 'way');

// ---------- 3. stations2.json：站点 node ----------
const stations = await load('stations');
await writeFile(path.join(OUT, 'stations2.json'), JSON.stringify({ elements: stations }));
console.log('stations2.json', stations.length, '站点');

// ---------- 4. line-rels.json：由线路规格生成（见 nj-lines-2027.mjs 的 REL_NAME 映射） ----------
// 这里先按线路名（去掉方向后缀）把所有关系ID聚起来，key 用「线路名」；
// 后处理脚本再根据规格把「公司|线名」映射到这些关系。
const { LINES } = await import('./nj-lines-2027.mjs');
const rels = await load('railRoutes');
const byName = {};
for (const r of rels) {
  const t = r.tags || {};
  const full = String(t.name || '');
  const base = full.replace(/:.*$/, '').trim();
  (byName[base] = byName[base] || []).push(r.id);
}
const lineRels = {};
for (const L of LINES) {
  const names = L.relNames || [L.relBase || L.name];
  const ids = [];
  for (const nm of names) for (const id of (byName[nm] || [])) if (!ids.includes(id)) ids.push(id);
  lineRels[L.co + '|' + L.name] = ids;
}
await writeFile(path.join(OUT, 'line-rels.json'), JSON.stringify(lineRels));
console.log('line-rels.json', Object.keys(lineRels).length, '线路');
for (const [k, v] of Object.entries(lineRels)) if (!v.length) console.log('  ! 无关系', k);
