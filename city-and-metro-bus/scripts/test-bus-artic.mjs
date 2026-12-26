// 铰接公交车型与服务等级适配测试（v5.71）：
//   ① 大容量铰接车型按现实参数（定员、年代、造价、运营系数、最高速度）
//   ② 铰接车禁止上城际公交 B4（70–80 km/h 全座高速线），双铰接仅限 B3 全封闭 BRT
//   ③ 推荐车型 / 购买 / 调入按服务等级过滤
// 用法：node scripts/test-bus-artic.mjs [地图 id，默认 ms]
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const mapId = process.argv[2] || 'ms';
const context = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {}, removeEventListener() {},
  document: { addEventListener() {}, documentElement: { dataset: {} }, createElement: () => ({ style: {} }), querySelector: () => null },
  MutationObserver: class { observe() {} disconnect() {} },
  HTMLInputElement: class {}, HTMLTextAreaElement: class {}, HTMLSelectElement: class {},
  HTMLElement: class {}, Element: class {}, Node: class {},
};
context.window = context;
vm.createContext(context);
const root = new URL('../', import.meta.url);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(src, root), 'utf8'), context, { filename: src });
  if (src === 'js/fleet.js') break;
}
const C = context.CM, M = C.Metro, F = C.Fleet, B = C.CFG.bus;
C.UI = function () {};
C.useMap(mapId);
const g = C.Game.create({ mode: 'free', seed: 20270101 });
const y = g.clock.y;
const ok = (m) => console.log('  ok  ' + m);

const buses = F.MODELS.filter(m => m.bus || F.sysOfModel(m) === 'bus');
const by = Object.fromEntries(buses.map(m => [m.id, m]));
const artic = buses.filter(m => /artic|铰接|大通道/.test(m.id + m.name));
assert.ok(artic.length >= 6, '铰接/大通道车型不少于 6 款（另有 bus-brt 18 米 BRT 铰接），实际 ' + artic.length);
for (const m of artic) {
  assert.ok(m.cap >= 110 && m.cap <= 200, m.id + ' 定员应在真实铰接车 110–200 人区间');
  assert.ok(m.kmh <= 60, m.id + ' 铰接车最高速度不超 60 km/h（非高速全座客车）');
  assert.ok(m.price > 0 && m.ops > 0 && m.life >= 8 && m.life <= 12, m.id + ' 购价/运营系数/寿命参数齐全');
}
ok('① ' + artic.length + ' 款大容量铰接巴士，定员 ' + artic.map(m => m.cap).join('/') + ' 人，最高 ≤60 km/h');

// B4 城际高速：只允许全座高速客车，所有铰接车型禁止
assert.equal(F.modelAllowsGrade(by['bus-intercity'], 'B4'), true, '城际大巴适配 B4');
for (const m of artic) assert.equal(F.modelAllowsGrade(m, 'B4'), false, m.id + ' 不得用于 B4 城际高速快线');
assert.equal(F.modelAllowsGrade(by['bus-brt-double'], 'B3'), true, '25 米双铰接适配 B3 全封闭 BRT');
assert.equal(F.modelAllowsGrade(by['bus-brt-double'], 'B2'), false, '25 米双铰接不得用于 B2 普通专用道');
assert.equal(F.modelAllowsGrade(by['bus-brt-double'], 'B1'), false, '25 米双铰接不得用于 B1 混行');
assert.equal(F.modelAllowsGrade(by['bus-artic-classic'], 'B3'), false, '老式大通道不得用于 BRT 水平登乘站台');
assert.equal(F.modelAllowsGrade(by['bus-artic-classic'], 'B1'), true, '老式大通道可用于 B1 混行');
ok('② B4 城际快线仅全座高速客车；双铰接仅限 B3；大通道仅限 B1/B2');

// 推荐车型随等级变化
const r4 = F.recommend(mapId, y, 80, 'bus', 'B4');
const r3 = F.recommend(mapId, y, 60, 'bus', 'B3');
const r1 = F.recommend(mapId, y, 35, 'bus', 'B1');
assert.equal(r4.id, 'bus-intercity', 'B4 推荐城际大巴');
assert.notEqual(r3.id, 'bus-intercity', 'B3 不推荐全座城际大巴');
assert.equal(F.modelAllowsGrade(r3, 'B3'), true, 'B3 推荐车型适配 B3');
assert.equal(F.modelAllowsGrade(r1, 'B1'), true, 'B1 推荐车型适配 B1');
ok('③ 推荐车型按服务等级筛选：B4=' + r4.short + ' / B3=' + r3.short + ' / B1=' + r1.short);

// 购买拦截：给 B4 线买铰接车、给 B2 线买双铰接均被拒
const mkLine = (grade) => {
  const lid = M.newLine(g.net, null, 'bus');
  g.net.lines[lid].grade = grade;
  return lid;
};
const l4 = mkLine('B4'), l2 = mkLine('B2');
F.ensure(g, false);
assert.ok(F.buy(g, l4, '0', 'bus-artic', 1, 1).error, 'B4 线购买 18 米铰接车被拒');
assert.ok(F.buy(g, l4, '0', 'bus-brt-double', 1, 1).error, 'B4 线购买双铰接被拒');
assert.ok(!F.buy(g, l4, '0', 'bus-intercity', 1, 1).error, 'B4 线购买城际大巴成功');
assert.ok(F.buy(g, l2, '0', 'bus-brt-double', 1, 1).error, 'B2 线购买双铰接被拒');
assert.ok(!F.buy(g, l2, '0', 'bus-artic-lf', 1, 1).error, 'B2 线购买 18 米低地板铰接成功');
ok('④ 购买接口按服务等级拦截，B4 只能买全座高速客车');

console.log('\n铰接巴士与服务等级适配测试全部通过（' + mapId + '）');
