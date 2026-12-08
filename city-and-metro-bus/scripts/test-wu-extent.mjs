// 芜湖 · 2000 全域核验：完整包含无为最西端、7 区县边界与统计、地标/设施/事件/任务锚点无异常、私铁本地命名、区划演变钩子在位
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const mem = new Map();
const scope = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 4 },
  matchMedia: () => ({ matches: false }),
  UI: { prototype: {} },
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
};
scope.window = scope;
vm.createContext(scope);
const html = await readFile(new URL('index.html', root), 'utf8');
for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(file, root), 'utf8'), scope, { filename: file });
  if (file === 'js/save.js') break;
}
scope.CM.UI = scope.UI;
for (const f of ['fleet', 'facility', 'econlayer', 'private', 'airoute']) {
  vm.runInContext(await readFile(new URL('js/' + f + '.js', root), 'utf8'), scope, { filename: 'js/' + f + '.js' });
}

const { CM } = scope;
// 区划演变是玩家要的功能（v4.14 恢复）：这两个钩子必须存在，具体行为见 scripts/test-regime.mjs
assert.equal(typeof CM.City.prototype.applyRegionHistory, 'function', 'applyRegionHistory 应当存在（区划随年份演变）');
assert.equal(typeof CM.Game.prototype.applyRegimeChange, 'function', 'applyRegimeChange 应当存在（区划演变事件）');

CM.useMap('wu');
const wuMeta = CM.MAPS.wu;
const g = CM.Game.create({ mode: 'challenge', seed: 20000101 });
const city = g.city, D = CM.DATA;
const W = city.W, H = city.H;
assert.equal(W, 504);
assert.equal(H, 424);

// 1) 7 个芜湖区县边界 100% 落在图幅 [0..W, 0..H] 内（尤其无为最西端和鸠江最北端）
for (const dName of ['镜湖区', '弋江区', '鸠江区', '湾沚区', '繁昌区', '南陵县', '无为市']) {
  const feats = CM.Geo.admin.filter(a => a.name === dName);
  assert.ok(feats.length > 0, dName + ' 行政边界必须存在');
  for (const f of feats) {
    assert.ok(f.bbox[0] > 0 && f.bbox[2] < W, dName + ' X 范围应在图幅内: ' + f.bbox[0].toFixed(1) + '..' + f.bbox[2].toFixed(1));
    assert.ok(f.bbox[1] > 0 && f.bbox[3] < H, dName + ' Y 范围应在图幅内: ' + f.bbox[1].toFixed(1) + '..' + f.bbox[3].toFixed(1));
  }
}

// 2) 开局镜头落在镜湖老城 (jh_c)
const camRg = city.regionAt(wuMeta.cam.cx, wuMeta.cam.cy);
assert.equal(camRg && camRg.id, 'jh_c', '开局镜头应对准镜湖老城 jh_c');

// 3) 14 个地标全部坐标/尺寸/年份有效，且非 shore 地标在陆地上
const validKinds = new Set(['park', 'temple', 'traditional', 'mall', 'rail', 'factory', 'themepark', 'campus', 'airport', 'stadium', 'tvtower', 'tower', 'palace', 'station2']);
assert.equal(D.landmarks.length, 14, '应有 14 处地标');
for (const lm of D.landmarks) {
  assert.ok(Number.isFinite(lm.x) && Number.isFinite(lm.y) && lm.x > 0 && lm.x < W && lm.y > 0 && lm.y < H, lm.id + ' 坐标无效');
  assert.ok(Number.isFinite(lm.w) && Number.isFinite(lm.d) && typeof lm.year === 'number', lm.id + ' 尺寸/年份无效');
  assert.ok(validKinds.has(lm.kind), lm.id + ' kind 非法: ' + lm.kind);
  const c0 = city.cellAt(lm.x, lm.y);
  assert.ok(c0 >= 0 && (lm.shore || city.landMax[c0] >= 0.5), lm.id + ' 地标应落在陆地上');
}

// 4) 真实设施加载 >= 12 处
const facs = CM.Fac.list(city);
const realFacs = facs.filter(f => !f.gen);
assert.ok(realFacs.length >= 12, '真实设施应 >= 12 处，实际 ' + realFacs.length);

// 5) 事件引用片区 ID 全部有效
const regIds = new Set(D.regions.map(r => r.id));
for (const ev of D.events) {
  for (const id of (ev.fx && ev.fx.grow && ev.fx.grow.region) || []) {
    assert.ok(regIds.has(id), '事件「' + ev.title + '」引用不存在的片区 ID: ' + id);
  }
}

// 6) 历史任务锚点全部落在开放陆地（非水域、非风景区、非 passOnly）
for (const t of D.histTasks) {
  for (const a of t.anchors || []) {
    const c0 = city.cellAt(a.x, a.y);
    assert.ok(c0 >= 0, t.id + ' 锚点越界: ' + a.name);
    const rg = city.regions[city.region[c0]];
    assert.ok(rg && !rg.passOnly && !rg.scenic && rg.open != null, t.id + ' 锚点「' + a.name + '」落在不可建区: ' + (rg && rg.id));
    assert.notEqual(city.lu[c0], CM.LU.WATER, t.id + ' 锚点「' + a.name + '」落水');
  }
}

// 7) 城区人口分布核验（籍山 nl、高沟 ww_g、三山 ss 不空心）
const popById = {};
for (let c = 0; c < city.N; c++) {
  const rg = city.regions[city.region[c]];
  if (rg) popById[rg.id] = (popById[rg.id] || 0) + city.pop[c];
}
assert.ok(popById.nl > 30000, '籍山城区 nl 人口应 > 30000，实际 ' + Math.round(popById.nl));
assert.ok(popById.ww_g > 5000, '高沟 ww_g 人口应 > 5000，实际 ' + Math.round(popById.ww_g));
assert.ok(popById.ss > 10000, '三山 ss 人口应 > 10000，实际 ' + Math.round(popById.ss));

// 8) 区域经济大区聚合为 7 个区县，且 districtLabels 全部在辖区内
for (const dl of city.districtLabels) {
  const c0 = city.cellAt(dl[1], dl[2]);
  const rg = c0 >= 0 ? city.regions[city.region[c0]] : null;
  assert.ok(rg && !rg.passOnly, '镇街标注「' + dl[0] + '」应落在芜湖辖区内，实际 ' + (rg && rg.id));
}
const es = CM.EconLayer.stats(g);
assert.equal(es.districts.length, 7, '区域经济应精确聚合为 7 个区县');

// 9) 私铁公司本地命名可生成 10 个不重名名称
const privNames = new Set();
for (let i = 0; i < 10; i++) {
  const nm = CM.Private.nameFor(g, i, ['metro', 'bus', 'tram'][i % 3]);
  privNames.add(nm);
  g.companies.push({ id: i + 10, name: nm, kind: 'private' });
}
assert.equal(privNames.size, 10, 'wu 应生成 10 个不重名私铁名称');

// 10) 市外片区一律 passOnly 不可开放
for (const rg of city.regions) if (rg.passOnly) assert.ok(rg.open == null, rg.id + ' 不应开放');

// 11) 线路配色（修复 pages.js 崩溃）、单轨制式（mono）与车型、无「其余」片区
assert.ok(Array.isArray(D.lineColorsNice) && D.lineColorsNice.length >= 8, 'wu 必须定义 lineColorsNice');
assert.ok(CM.CFG.systems.list.includes('mono'), 'wu 必须包含跨座式单轨制式 mono');
assert.ok(CM.Fleet.available('wu', 2000, 'mono').length > 0, 'wu 2000 年应可购买单轨列车');
assert.equal(CM.Fleet.recommend('wu', 2021, 80, 'mono').id, 'wu-mono', 'wu 2021 年 80km/h 单轨应推荐 wu-mono');
for (const rg of city.regions) assert.ok(!/其余/.test(rg.name), '开放区域不应有「其余」命名: ' + rg.name);

// 12) 城市名非空、2000 年主城核心已开放且无为未开放、选图排在 msnj 之后、湾沚/新芜经开等建成区充足
assert.equal(D.city, '芜湖', 'wu data.city 必须为「芜湖」');
const openSet = new Set(city.regions.filter((_, k) => city.regionOpen[k] === 1).map(r => r.id));
for (const id of ['jh_c', 'jh_e', 'jh_fc', 'jj_ls', 'jh_n', 'yj_c']) {
  assert.ok(openSet.has(id), '2000 年芜湖主城核心 ' + id + ' 应开局开放');
}
for (const id of ['ww', 'ww_g', 'ww_n', 'ww_w', 'ww_sw']) {
  assert.ok(!openSet.has(id), '2000 年无为片区 ' + id + ' 开局不应开放');
}
const iMsnj = CM.MAP_ORDER.indexOf('msnj'), iWu = CM.MAP_ORDER.indexOf('wu'), iWutl = CM.MAP_ORDER.indexOf('wutl');
assert.ok(iMsnj >= 0 && iWu > iMsnj && iWutl > iWu, 'wu 与 wutl 应排在 msnj 之后');
assert.ok(popById.wz + popById.wz_n > 100000, '湾沚与新芜经开区建成人口应充足');
assert.ok(popById.ww > 80000 && popById.jj_sx > 30000, '无城与沈巷建成区人口应充足');

console.log('ALL PASS: 芜湖地图全面核验通过 (' + W + 'x' + H + ', 7区县完整, 14地标, ' + realFacs.length + '设施)');
