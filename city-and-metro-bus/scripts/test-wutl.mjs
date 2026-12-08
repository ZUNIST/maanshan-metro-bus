// 芜湖-铜陵双城地图（wutl）全面核验：
//   复用 geo_wu 504×424 / 10 区县完整覆盖 / 枞阳保持 passOnly / 双城分账与边界虚线 /
//   20 处地标与 >=19 处真实设施 / 事件与任务锚点不落水 / 私铁本地命名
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
CM.useMap('wutl');
const meta = CM.MAPS.wutl;
assert.ok(!!meta, 'wutl 地图应已注册');
const g = CM.Game.create({ mode: 'challenge', seed: 20000101 });
const city = g.city, D = CM.DATA;
const W = city.W, H = city.H;
assert.equal(W, 504);
assert.equal(H, 424);

// 1) 芜湖 7 区县 + 铜陵 3 市辖区 = 10 个区县全部 100% 落在图幅内
const districts10 = ['镜湖区', '弋江区', '鸠江区', '湾沚区', '繁昌区', '南陵县', '无为市', '铜官区', '义安区', '郊区'];
for (const dName of districts10) {
  const feats = CM.Geo.admin.filter(a => a.name === dName);
  assert.ok(feats.length > 0, dName + ' 行政边界必须存在');
  for (const f of feats) {
    assert.ok(f.bbox[0] > 0 && f.bbox[2] < W, dName + ' X 应在图幅内: ' + f.bbox[0].toFixed(1) + '..' + f.bbox[2].toFixed(1));
    assert.ok(f.bbox[1] > 0 && f.bbox[3] < H, dName + ' Y 应在图幅内: ' + f.bbox[1].toFixed(1) + '..' + f.bbox[3].toFixed(1));
  }
}

// 2) 枞阳县严格保留为 passOnly（不可开发）
const zyRg = city.regions.find(r => r.id === 'zy');
assert.ok(zyRg && zyRg.passOnly === true && zyRg.open == null, '枞阳县应保持 passOnly 且不可开放');

// 3) 双城账户与市界虚线
const A = g.econ.cityAccounts;
assert.ok(A && A.cash.wu > 200000 && A.cash.tl > 100000 && Math.abs(A.cash.wu + A.cash.tl - g.econ.funds) < 1, '芜湖与铜陵应各自独立初始化资金并加总等于总资金');
const bounds = CM.Guangfo.boundary(city);
assert.ok(Array.isArray(bounds) && bounds.length > 0, '芜铜双城应自动生成市界虚线（实际 ' + bounds.length + ' 段）');

// 双城各自人口显著非零
let wuPop = 0, tlPop = 0;
for (let c = 0; c < city.N; c++) {
  const rg = city.regions[city.region[c]];
  if (!rg || rg.passOnly) continue;
  if (rg.account === 'tl') tlPop += city.pop[c];
  else wuPop += city.pop[c];
}
assert.ok(wuPop > 1500000 && tlPop > 400000, '双城各自人口应显著非零（wu=' + Math.round(wuPop) + ', tl=' + Math.round(tlPop) + '）');

// 4) 20 处地标 & >=19 处真实设施
assert.equal(D.landmarks.length, 20, '双城图应有 20 处地标');
for (const lm of D.landmarks) {
  assert.ok(Number.isFinite(lm.x) && Number.isFinite(lm.y) && lm.x > 0 && lm.x < W && lm.y > 0 && lm.y < H, lm.id + ' 地标坐标无效');
  const c0 = city.cellAt(lm.x, lm.y);
  assert.ok(c0 >= 0 && (lm.shore || city.landMax[c0] >= 0.5), lm.id + ' 地标应落在陆地');
}
const realFacs = CM.Fac.list(city).filter(f => !f.gen);
assert.ok(realFacs.length >= 19, '真实设施应 >= 19 处，实际 ' + realFacs.length);

// 5) 事件与任务锚点
const regIds = new Set(D.regions.map(r => r.id));
for (const ev of D.events) {
  for (const id of (ev.fx && ev.fx.grow && ev.fx.grow.region) || []) {
    assert.ok(regIds.has(id), '事件引用不存在片区: ' + id);
  }
}
for (const t of D.histTasks) {
  assert.ok(t.account === 'wu' || t.account === 'tl', t.id + ' 应归属 wu 或 tl');
  for (const a of t.anchors || []) {
    const c0 = city.cellAt(a.x, a.y);
    const rg = c0 >= 0 ? city.regions[city.region[c0]] : null;
    assert.ok(rg && !rg.passOnly && !rg.scenic && rg.open != null, t.id + ' 锚点「' + a.name + '」落在不可建区: ' + (rg && rg.id));
    assert.notEqual(city.lu[c0], CM.LU.WATER, t.id + ' 锚点「' + a.name + '」落水');
  }
}

// 6) 区域经济 10 区县 & 私铁 10 个本地名称（芜湖 5 个 + 铜陵 5 个）
const es = CM.EconLayer.stats(g);
assert.equal(es.districts.length, 10, '区域经济应精确聚合为 10 个区县');
const privNames = [];
for (let i = 0; i < 10; i++) {
  const nm = CM.Private.nameFor(g, i, ['metro', 'bus', 'tram'][i % 3]);
  privNames.push(nm);
  g.companies.push({ id: i + 10, name: nm, kind: 'private' });
}
assert.equal(new Set(privNames).size, 10, 'wutl 应生成 10 个不重名私铁名称');
const wuCount = privNames.filter(n => /^(鸠兹|镜湖|赭山|弋江|无为)/.test(n)).length;
const tlCount = privNames.filter(n => /^(铜都|铜官|义安|狮子山|大通)/.test(n)).length;
assert.equal(wuCount, 5, 'wutl 私铁前 10 家应含 5 个芜湖名称，实际 ' + wuCount);
assert.equal(tlCount, 5, 'wutl 私铁前 10 家应含 5 个铜陵名称，实际 ' + tlCount);

// 7) 线路配色（lineColorsNice）、单轨制式（mono）、细化市界折线（_dualBoundPolys）与无「其余」片区、开局无为未开放
assert.equal(D.city, '芜湖-铜陵', 'wutl data.city 必须为「芜湖-铜陵」');
const wwIdx = city.regions.findIndex(r => r.id === 'ww');
assert.ok(wwIdx >= 0 && city.regionOpen[wwIdx] === 0, 'wutl 2000 年开局无为不应开放');
assert.ok(Array.isArray(D.lineColorsNice) && D.lineColorsNice.length >= 8, 'wutl 必须继承 lineColorsNice');
assert.ok(CM.CFG.systems.list.includes('mono'), 'wutl 必须包含跨座式单轨制式 mono');
assert.ok(CM.Fleet.available('wutl', 2000, 'mono').length > 0, 'wutl 2000 年应可购买单轨列车');
assert.equal(CM.Fleet.recommend('wutl', 2021, 80, 'mono').id, 'wu-mono', 'wutl 2021 年 80km/h 单轨应推荐 wu-mono');
assert.ok(Array.isArray(city._dualBoundPolys) && city._dualBoundPolys.length > 0, 'wutl 应生成连续市界折线 _dualBoundPolys');
for (const rg of city.regions) assert.ok(!/其余/.test(rg.name), 'wutl 开放区域不应有「其余」命名: ' + rg.name);

console.log('ALL PASS: 芜湖-铜陵双城地图核验通过 (10区县, wuPop=' + Math.round(wuPop) + ', tlPop=' + Math.round(tlPop) + ', bounds=' + bounds.length + ', polys=' + city._dualBoundPolys.length + ')');
