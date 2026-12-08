// 芜湖：扩图后核对区域归属——江北三镇仍属鸠江区，市外土地归邻市/图外缘且不可建设。
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const scope = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout };
scope.window = scope;
vm.createContext(scope);
const html = await readFile(new URL('index.html', root), 'utf8');
for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(file, root), 'utf8'), scope, { filename: file });
  if (file === 'js/metro.js') break;
}

const { CM } = scope;
CM.useMap('wu');
const city = new CM.City();
city.generate(20000101, 2000);
const W = city.W, H = city.H;
const byRegion = {};
let total = 0;
for (let c = 0; c < W * H; c++) {
  const rg = city.regions[city.region[c]];
  const id = rg ? rg.id : '?';
  byRegion[id] = (byRegion[id] || 0) + 1;
  total++;
}
const km2 = (n) => (n * 0.0625).toFixed(0);
const rows = Object.entries(byRegion).sort((a, b) => b[1] - a[1]);
console.log('图幅', W + '×' + H, '=', total, '格 ≈', km2(total), 'km²');
for (const [id, n] of rows.slice(0, 26)) {
  const rg = city.regions.find((r) => r.id === id);
  console.log('  ' + id.padEnd(8), String(n).padStart(6), km2(n).padStart(6) + ' km²', rg ? rg.name : '');
}

// 芜湖市辖区（7 个区县）应当占大头；市外土地不能有居民
const own = ['jh_r', 'yj_r', 'jj_r', 'wz_r', 'fc_r', 'nl_r', 'ww_r', 'jh_c', 'jh_n', 'jh_e', 'yj_c', 'yj_s', 'ss', 'wz', 'fc', 'nl', 'ww', 'ww_g', 'zss', 'jhs', 'tms', 'yss'];
const ownCells = own.reduce((s, k) => s + (byRegion[k] || 0), 0);
console.log('芜湖辖区占', ((ownCells / total) * 100).toFixed(1) + '%');
assert.ok(ownCells / total > 0.5, '芜湖辖区应占图幅一半以上');

// 江北三镇（鸠江区江北片）必须有居民，且归属鸠江区
const idx = (x, y) => y * W + x;
const probes = [['二坝', 210, 48], ['汤沟', 188, 66], ['沈巷', 192, 15]];
for (const [nm, x, y] of probes) {
  const c = idx(Math.round((x * W) / 380), Math.round((y * H) / 300));
  const rg = city.regions[city.region[c]];
  console.log(nm, '→', rg && rg.id, rg && rg.name, 'pop', Math.round(city.pop[c]));
  assert.equal(rg && rg.id, 'jj_r', nm + ' 应属鸠江区（江北片）');
  assert.ok(city.pop[c] > 0, nm + ' 应当有居民');
}

// 市外片区一律不可建设
for (const rg of city.regions) if (rg.passOnly) assert.ok(rg.open == null, rg.id + ' 市外片区不应开放建设');
console.log('市外片区', city.regions.filter((r) => r.passOnly).length, '个，均不可建设');

console.log('\n全部通过');
