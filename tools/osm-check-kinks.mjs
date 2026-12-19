// 用 OSM rail.json 核对两个折返钩处的真实轨道走向。
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
// 与 build-os-lines.mjs 一致的投影
const B = { s: 34.15, w: 134.95, n: 35.15, e: 136.00 }, W = 384, H = 444;
const KX = W / (B.e - B.w), KY = H / (B.n - B.s);
const inv = (x, y) => [B.w + x / KX, B.n - y / KY];   // 格 → [lon,lat]

const rail = JSON.parse(await readFile('C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os/rail.json', 'utf8')).elements;
const src = await readFile('C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js', 'utf8');
const scope = { window: { CM: {} } }; vm.runInNewContext(src, scope);
const LINES = scope.window.CM.OS_LINES;

function check(ln, st) {
  const L = LINES.find(l => l.name === ln), sts = L.stations;
  const s = sts.find(x => x[0] === st);
  const [lon, lat] = inv(s[1], s[2]);
  console.log('\n===== ' + ln + ' · ' + st + ' 格(' + s[1] + ',' + s[2] + ') → 经纬度(' + lon.toFixed(5) + ',' + lat.toFixed(5) + ') =====');
  // 找 300m 内的轨道 way，打印其端点走向
  const d = (a, b) => Math.hypot((a.lon - b.lon) * 111000 * Math.cos(lat * Math.PI / 180), (a.lat - b.lat) * 111000);
  const near = [];
  for (const w of rail) {
    if (!w.geometry || w.geometry.length < 2) continue;
    const minD = Math.min(...w.geometry.map(p => d(p, { lon, lat })));
    if (minD < 300) near.push({ minD, g: w.geometry, tags: w.tags });
  }
  near.sort((a, b) => a.minD - b.minD);
  console.log('附近轨道 way', near.length, '条（<300m），按距站心排序：');
  for (const n of near.slice(0, 8)) {
    const a = n.g[0], z = n.g[n.g.length - 1];
    console.log('  d=' + n.minD.toFixed(0) + 'm pts=' + n.g.length + ' 起(' + a.lon.toFixed(5) + ',' + a.lat.toFixed(5) + ')→终(' + z.lon.toFixed(5) + ',' + z.lat.toFixed(5) + ') rail=' + (n.tags.railway || '') + ' name=' + (n.tags.name || ''));
  }
}
check('南海空港线', '临空城');
check('神户新交通港岛线', '神户空港');
