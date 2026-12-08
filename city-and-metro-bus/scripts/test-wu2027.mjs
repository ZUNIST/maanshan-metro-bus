// 芜湖 2027 剧本（wu27）核验：
//   开局即运营跨座式单轨 1 号线（25 站全高架）与 2 号线（11 站含芜湖火车站地下站）
//   共计 35 座独立车站（鸠兹广场换乘）、全部落于可建陆地、拓扑连通、自动配属 wu-mono 车型且首轮求解产生客流
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const mem = new Map();
const scope = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 8 },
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
CM.useMap('wu27');
assert.ok(!!CM.MAPS.wu27, 'wu27 剧本应已注册');
const g = CM.Game.create({ mode: 'challenge', seed: 20270101 });
const city = g.city, net = g.net, M = CM.Metro;

assert.equal(g.clock.y, 2027, '开局年份应为 2027');
assert.ok(Array.isArray(CM.DATA.lineColorsNice) && CM.DATA.lineColorsNice.length >= 6, 'wu27 应继承 lineColorsNice');
assert.ok(CM.CFG.systems.list.includes('mono'), 'wu27 应开启跨座式单轨制式');

// 1) 校验 1 号线与 2 号线数量、制式、设站与高架/地下
const lines = Object.values(net.lines);
assert.equal(lines.length, 2, 'wu27 开局应有 2 条运营单轨线路');
const l1 = lines.find(l => l.name === '1号线');
const l2 = lines.find(l => l.name === '2号线');
assert.ok(l1 && l2, '必须存在 1号线 与 2号线');
assert.equal(l1.sys, 'mono', '1号线应为跨座式单轨');
assert.equal(l2.sys, 'mono', '2号线应为跨座式单轨');
assert.equal(l1.model0, 'wu-mono', '1号线开局配属 wu-mono');
assert.equal(l2.model0, 'wu-mono', '2号线开局配属 wu-mono');

const lineStationSet = (lid) => {
  const set = new Set();
  for (const s of M.lineSegs(net, lid)) { set.add(s.a); set.add(s.b); }
  return set;
};
const st1 = lineStationSet(l1.id);
const st2 = lineStationSet(l2.id);
assert.equal(st1.size, 25, '1号线应有 25 座车站');
assert.equal(st2.size, 11, '2号线一期应有 11 座车站');
assert.equal(Object.keys(net.stations).length, 35, '两线共有 35 座独立车站（鸠兹广场换乘共用）');

const stNameMap = new Map(Object.values(net.stations).map(s => [s.name, s]));
const jz = stNameMap.get('鸠兹广场');
assert.ok(jz && st1.has(jz.id) && st2.has(jz.id), '鸠兹广场应为 1/2 号线换乘站');

const whSt = stNameMap.get('芜湖火车站');
assert.ok(whSt && whSt.type === 'underground', '芜湖火车站应为地下站');
for (const s of Object.values(net.stations)) {
  if (s.name !== '芜湖火车站') assert.equal(s.type, 'elevated', s.name + ' 应为高架站');
  const c0 = city.cellAt(s.x, s.y);
  const rg = c0 >= 0 ? city.regions[city.region[c0]] : null;
  assert.ok(rg && !rg.passOnly && !rg.scenic, s.name + ' 不应落入风景区或禁建区（当前：' + (rg && rg.id) + '）');
  assert.notEqual(city.lu[c0], CM.LU.WATER, s.name + ' 不应落水');
}

// 2) 所有可建片区在 2027 年均已开放
for (let k = 0; k < city.regions.length; k++) {
  const rg = city.regions[k];
  if (!rg.scenic && !rg.passOnly && rg.open != null) {
    assert.equal(city.regionOpen[k], 1, '2027 剧本片区应全部开放：' + rg.id);
  }
}

// 3) 检查编组/推荐车型与首轮客流
assert.equal(CM.Fleet.recommend('wu27', 2027, 80, 'mono').id, 'wu-mono');
g.model.solveNow(4);
const dl = g.model.daily;
assert.ok(dl && dl.metro > 0, 'wu27 开局单轨线网应产生日均客流（实际：' + Math.round(dl ? dl.metro : 0) + '）');

console.log('ALL PASS: 芜湖 2027 剧本核验通过 (1号线 25站, 2号线 11站, 独立车站 35座, 日客流=' + Math.round(dl.metro) + ')');
