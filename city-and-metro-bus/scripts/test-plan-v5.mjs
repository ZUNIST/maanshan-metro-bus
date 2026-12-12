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

// ===== 五年大方案 v2（多片区）：名额、重点、加成、命名、取消释放、续期衰减 =====
const g4 = {
  city: city,
  net: { lines: {}, stations: {}, segments: {} },
  netVersion: 1,
  clock: { y: 2020, m: 1 },
  urbanGrowth: null,
  econ: { isFree: () => true, mods: [], log() {}, income() {} },
  ym() { return this.clock.y * 12 + this.clock.m - 1; },
  touch() {}
};
const pv = UG.planV2(g4);
const q0 = UG.regionQuota(g4);
assert.ok(q0.total >= 1 && q0.left === q0.total, '初始名额应全空：' + JSON.stringify(q0));
const tier = UG.CITY_TIER_OF(city);
assert.equal(q0.tier.id, tier.id, '档位应与人口一致');
assert.equal(q0.tier.regions, tier.regions, '片区数应来自人口分档');

// 找一块可用地做片区
const W4 = city.W, cellsB = [];
for (let c = 0; c < city.N && cellsB.length < 120; c++) if (UG.planCellOk(city, c)) cellsB.push(c);
assert.ok(cellsB.length >= 40, '需要足够可规划格子');
const r1 = UG.addRegion(g4, { cells: cellsB.slice(0, 60), dir: 'growth', key: true, name: '' });
assert.ok(r1.ok, '重点片区应能划定：' + (r1.why || ''));
assert.equal(r1.region.cellCount, 60);
const q1 = UG.regionQuota(g4);
assert.equal(q1.used, 1, '已用名额 1');
assert.equal(q1.usedKey, 1, '已用重点 1');

// 加成：重点片区 farAdd 0.6、地价 ×1.35、指标 ×0.6
const cx = cellsB[0] % W4, cy = (cellsB[0] / W4) | 0;
const b = UG.regionBonusAt(g4, cx + 0.5, cy + 0.5);
assert.ok(b, '片区内应有加成');
assert.equal(b.tier, 'key', '应识别为重点片区');
assert.equal(b.farAdd, 0.6, '重点片区容积率 +0.6，实际 ' + b.farAdd);
assert.ok(Math.abs(b.landMul - 1.35) < 0.05, '重点片区地价 ×1.35，实际 ' + b.landMul.toFixed(2));
assert.equal(b.indicMul, 0.6, '重点片区指标 ×0.6');
assert.equal(UG.planBonusAt(g4, cx + 0.5, cy + 0.5).farAdd, 0.6, 'planBonusAt 应优先走片区');

// 片区外无加成
const outC = (function () { for (let c = city.N - 1; c >= 0; c--) if (UG.planCellOk(city, c) && cellsB.indexOf(c) < 0) return c; return -1; })();
assert.ok(outC >= 0);
assert.equal(UG.regionBonusAt(g4, outC % W4 + 0.5, ((outC / W4) | 0) + 0.5), null, '片区外不应有加成');

// 命名
assert.ok(UG.renameRegion(g4, r1.region.id, '江北核心区').ok);
assert.equal(UG.planV2(g4).regions[0].name, '江北核心区', '命名应写入');

// 续期：30 月到点，boost ×0.92
const due = UG.regionReviewDue(g4);
assert.equal(due.length, 0, '刚划定不应到期');
g4.clock.y = 2023; g4.clock.m = 4;
assert.equal(UG.regionReviewDue(g4).length, 1, '30 月后应到期评审');
const rn = UG.renewRegion(g4, r1.region.id);
assert.ok(rn.ok && Math.abs(rn.boost - 0.92) < 1e-6, '续期后 boost 应为 0.92，实际 ' + rn.boost);
const b2 = UG.regionBonusAt(g4, cx + 0.5, cy + 0.5);
assert.ok(b2.farAdd < 0.6 && b2.farAdd > 0.5, '续期后加成应衰减，实际 ' + b2.farAdd);

// 自动续期（月度结算里跑）：不手动取消就默认续
g4.clock.y = 2026; g4.clock.m = 2;
const autoN = UG.regionMonthly(g4);
assert.ok(autoN >= 1, '30 月到点应自动续期，实际 ' + autoN);
const regAfter = UG.planV2(g4).regions[0];
assert.ok(regAfter.boost < 0.92 + 1e-6 && regAfter.boost >= UG.REGION_RENEW_FLOOR, '自动续期后 boost 应衰减，实际 ' + regAfter.boost);
assert.ok(regAfter.nextReviewYm >= g4.ym(), '下次评审月应推进');

// 取消释放名额
assert.ok(UG.cancelRegion(g4, r1.region.id).ok, '取消应成功');
const q2 = UG.regionQuota(g4);
assert.equal(q2.used, 0, '取消后名额应释放');
assert.equal(q2.left, q2.total, '释放后可用名额恢复');
assert.equal(UG.planV2(g4).regions.length, 0, '片区应移除');
assert.ok(UG.planV2(g4).hist.length >= 2, '历史应记录续期与取消');

// 名额不得超额
const rg2 = UG.addRegion(g4, { cells: cellsB.slice(0, 40), dir: 'industry' });
assert.ok(rg2.ok);
let overQ = null;
for (let i = 0; i < 12; i++) { overQ = UG.addRegion(g4, { cells: cellsB.slice(0, 20), dir: 'growth' }); if (!overQ.ok) break; }
assert.equal(overQ.ok, false, '名额用完后应拒绝新增');

console.log('PASS plan-v5 cycles, mask, bonuses, regions (multi-region) and save round-trip');
