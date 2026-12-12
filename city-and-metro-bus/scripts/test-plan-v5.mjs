// 规划层（v5）：五年案/三年案的周期门禁、地区掩膜、加成与存档往返。
// 只依赖生成的城市与内存对象，不建线网、不跑渲染。
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const scope = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4, deviceMemory: 8 },
  matchMedia: () => ({ matches: false })
};
scope.window = scope;
vm.createContext(scope);
const html = await readFile(new URL('index.html', root), 'utf8');
for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(file, root), 'utf8'), scope, { filename: file });
  if (file === 'js/save.js') break;
}

const CM = scope.CM;
const UG = CM.UrbanGrowth;
CM.useMap('gz');
const city = new CM.City();
city.generate(19800101, 2020);

const rewards = [];
const satMods = [];
const g = {
  city,
  net: { lines: {}, stations: {}, segments: {} },
  netVersion: 1,
  clock: { y: 2020, m: 1 },
  urbanGrowth: null,
  econ: { isFree: () => true, mods: satMods, log() {}, income(kind, amt) { if (kind === 'reward') rewards.push(amt); } },
  ym() { return this.clock.y * 12 + this.clock.m - 1; },
  touch() {}
};
assert.ok(UG.enabled(g), '城市发展应启用');

// 从建成区里挑一组可建格（避开水面/山地）
const cells = [];
for (let c = 0; c < city.N && cells.length < 90; c++) {
  if (!(city.urbanYear[c] > 0)) continue;
  const lu = city.lu ? city.lu[c] : 0;
  if (lu === 7 || lu === 5 || lu === 8 || lu === 9 || lu === 10) continue;
  cells.push(c);
}
assert.ok(cells.length >= 60, '需要足够的建成区格子');

const info0 = UG.compileInfo(g);
assert.equal(info0.big.canCompile, true, '开局可以编五年案');
assert.equal(info0.small.canCompile, false, '还没有五年案时不能编三年案');
assert.equal(info0.small.needBig, true);

// 规模上限：超过上限必须拒绝
const capBig = UG.planCapCells(g, 'big');
const tooMany = [];
for (let c = 0; c < city.N && tooMany.length <= capBig; c++) {
  if (city.urbanYear[c] > 0) tooMany.push(c);
}
const over = UG.compilePlan(g, 'big', { dir: 'growth', farAdd: 0.3, cells: tooMany });
assert.equal(over.ok, false, '超出规模上限应被拒绝');

const big = UG.compilePlan(g, 'big', { dir: 'growth', farAdd: 0.3, cells: cells.slice(0, 70) });
assert.ok(big.ok, '五年案应能编制：' + (big.why || ''));

let info = UG.compileInfo(g);
assert.equal(info.big.active, true);
assert.equal(info.big.canCompile, false, '有效期内硬锁，不能重编');
assert.ok(info.big.opensIn > 0);
assert.equal(info.small.canCompile, true, '有了五年案就能编三年案');

// 三年案必须落在五年地区内
const outside = [];
for (let c = 0; c < city.N && outside.length < 20; c++) {
  if (city.urbanYear[c] > 0 && cells.indexOf(c) < 0 && outside.indexOf(c) < 0) outside.push(c);
}
const cross = UG.compilePlan(g, 'small', { dir: 'growth', farAdd: 0.2, cells: outside });
assert.equal(cross.ok, false, '五年地区之外的三年案应被拒绝');

const small = UG.compilePlan(g, 'small', { dir: 'growth', farAdd: 0.2, cells: cells.slice(0, 24) });
assert.ok(small.ok, '三年案应能编制：' + (small.why || ''));

// 加成：地区内 FAR +0.5、地价上升、工期加速
const W = city.W;
const probe = cells[0];
const pb = UG.planBonusAt(g, probe % W + 0.5, Math.floor(probe / W) + 0.5);
assert.ok(pb, '地区内应查得到加成');
assert.equal(pb.farAdd, 0.5, '五年 +0.3 与三年 +0.2 应叠加');
assert.ok(pb.landMul > 1.05, '重点地区地价应更高');
assert.equal(pb.speed, 3, '三年案地区内工期加速 3 个月');
assert.equal(UG.planBonusAt(g, probe % W + 0.5, Math.floor(probe / W) + 0.5).favUse, 'housing');

const farCap = UG.unitFarCap(g, { x: probe % W + 0.5, y: Math.floor(probe / W) + 0.5, kind: 'station' });
assert.ok(farCap >= 3.0, '容积率上限应含规划加成，实际 ' + farCap);

// 指标包：五年 6 + 三年 3（既定方案档位）
const ind = UG.indicInfo(g);
assert.equal(ind.bonus, 9, '指标包应为 9 点');
assert.ok(ind.quota >= 9);

// 存档往返
const data = JSON.parse(JSON.stringify(UG.serialize(g)));
const g2 = Object.assign({}, g, { urbanGrowth: null });
UG.restore(g2, data);
const sum2 = UG.planSummary(g2);
assert.ok(sum2 && sum2.big && sum2.small, '规划应随存档保留');
assert.equal(sum2.big.cells, 70);
assert.equal(sum2.small.cells, 24);
assert.equal(UG.planBonusAt(g2, probe % W + 0.5, Math.floor(probe / W) + 0.5).farAdd, 0.5);

// 一次性财政投入 + 子方向（非自由模式）
const g3 = Object.assign({}, g, { urbanGrowth: null,
  econ: { isFree: () => false, funds: 500000, costIndex() { return 1; }, log() {},
    payFromFunds(kind, amt) { this.funds -= amt; (this.paid || (this.paid = [])).push([kind, amt]); } } });
const r3 = UG.compilePlan(g3, 'big', { dir: 'growth', farAdd: 0.3, indic: 6, sub: '测试子方向', cells: cells.slice(0, 20) });
assert.ok(r3.ok, '非自由模式也应能编制：' + (r3.why || ''));
assert.ok(r3.plan.invest > 0, '一次性财政投入应大于 0');
assert.equal(g3.econ.funds, 500000 - r3.plan.invest, '财政资金应按投入扣减');
assert.equal(r3.plan.sub, '测试子方向', '子方向应随规划入档');
const capBigNow = UG.planCapCells(g, 'big');
assert.ok(capBigNow <= 400 && capBigNow < city.N * 0.11, '五年案规模上限应为建成区 10% 左右，实际 ' + capBigNow);

// 到期：先结算（评级/奖励/满意度），再硬锁解开、加成衰减、入历史
for (const c of cells.slice(0, 70)) city.pop[c] *= 2;   // 模拟规划期增长：地区人口翻倍
g2.clock.y = 2025;
g2.clock.m = 8;
const info2 = UG.compileInfo(g2);
assert.equal(info2.big.canCompile, true, '五年案到期后可以重编');
const decay = info2.big.decay;
assert.ok(decay < 1 && decay >= 0.5, '五年案过期应按月衰减，实际 ' + decay);
const rewardCount0 = rewards.length;
UG.planMonthly(g2);
const hist = UG.planState(g2).hist;
assert.ok(hist.length >= 1, '到期应写入规划历史');
const it0 = hist[0];
assert.ok(it0.stars != null, '历史应带结算星级');
assert.ok(it0.popDelta > 0, '地区人口翻倍后增量应大于 0，实际 ' + it0.popDelta);
assert.equal(it0.reward, it0.stars * UG.PLAN_REWARD_PER_STAR, '奖励应等于星级 × 单星金额');
if (it0.stars > 0) {
  assert.ok(rewards.length > rewardCount0, '有星应有财政奖励入账');
  assert.ok(it0.stars !== 2 || satMods.length === 0, '2 星不调满意度');
}
assert.ok(hist[0].stars != null && hist.every(function (x) { return x.stars != null; }), '两条规划都应有结算');

// 三年案过期衰减更快，直到归零
g2.clock.y = 2027;
g2.clock.m = 1;
assert.equal(UG.planSummary(g2).small.decay, 0, '三年案过期后加成归零');

console.log('PASS plan-v5 cycles, mask, bonuses and save round-trip');
