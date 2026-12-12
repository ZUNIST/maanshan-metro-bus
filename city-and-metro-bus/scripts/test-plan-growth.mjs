// 建成区增长验收（v5.1 第一原则）：规划必须真的让建成区变大。
// A/B 同种子同城：A 不划片区，B 划定片区；两边都跑真实的 monthGrowthCtx → city.growMonth，
// 比较全市建成区增量与片区内新增。
// v5.1.1 起片区不是「整片一次铺满」，而是从几个增长核自然生长、每月只有少量前沿格开放，
// 所以这里看三件事：① 片区是否明显长出来；② 是否吃掉全市新增的一部分；③ 是否不会被一次填满。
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
const MAP = process.env.MAP || 'ms30';
CM.useMap(MAP);

const Y0 = Number(process.env.Y0 || 2000), MONTHS = Number(process.env.MONTHS || 120);

const mkGame = function () {
  const city = new CM.City();
  city.generate(19800101, Y0);
  const g = {
    city: city, net: { lines: {}, stations: {}, segments: {} }, netVersion: 1,
    clock: { y: Y0, m: 1 }, urbanGrowth: null,
    econ: { isFree: () => true, mods: [], log() {}, income() {}, costIndex: () => 1 },
    ym() { return this.clock.y * 12 + this.clock.m - 1; },
    logEvent() {}, touch() {}
  };
  UG.ensure(g);
  return g;
};

// 选一块「可开发的空地」当片区：不在水域/山地/公园，landFrac 够，且当前不是建成区
const pickRegion = function (city, want) {
  const W = city.W, H = city.H, cells = [];
  const ok = function (c) {
    const lu = city.lu[c];
    if (lu === 5 || lu === 7 || lu === 8 || lu === 9 || lu === 10) return false;   // 水/山/公园/机场/地标
    if (city.landFrac[c] < 0.45) return false;
    if (city.street[c]) return false;
    // 必须是「离现有街区有距离」的成片空地：没有街区邻居，自然增长长不过去
    let nb = 0;
    const i0 = c % W, j0 = (c / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i0 + di, jj = j0 + dj;
      if (ii >= 0 && jj >= 0 && ii < W && jj < city.H && city.street[jj * W + ii]) nb++;
    }
    if (nb > 0) return false;
    const rk = city.region[c];
    if (rk < 0 || !city.regionOpen[rk]) return false;
    return true;
  };
  const cx = (city.W / 2) | 0, cy = (city.H / 2) | 0;
  let best = null;
  for (let rad = 0; rad < Math.max(W, H) && !best; rad += 2) {
    for (let dy = -rad; dy <= rad && !best; dy += 2) {
      for (let dx = -rad; dx <= rad && !best; dx += 2) {
        const w = 14, h = 14;
        const x0 = Math.max(1, Math.min(W - w - 1, cx + dx)), y0 = Math.max(1, Math.min(city.H - h - 1, cy + dy));
        let n = 0;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (ok((y0 + j) * W + x0 + i)) n++;
        if (n >= w * h * 0.6) best = { x0: x0, y0: y0, w: w, h: h, n: n };
      }
    }
  }
  if (!best) {
    for (let y0 = 1; y0 < city.H - 11 && !best; y0 += 3) for (let x0 = 1; x0 < W - 11 && !best; x0 += 3) {
      let n = 0;
      for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) if (ok((y0 + j) * W + x0 + i)) n++;
      if (n >= 60) best = { x0: x0, y0: y0, w: 10, h: 10, n: n };
    }
  }
  if (!best) return cells;
  for (let j = 0; j < best.h; j++) for (let i = 0; i < best.w; i++) {
    const c = (best.y0 + j) * W + best.x0 + i;
    if (ok(c)) cells.push(c);
  }
  return cells;
};

const run = function (g, regionCells) {
  const city = g.city;
  if (regionCells && regionCells.length) {
    const add = UG.addRegion(g, { cells: regionCells, dir: 'growth', key: true, name: '增长探针片区' });
    assert.ok(add.ok, '片区应能划定：' + (add.why || ''));
  }
  const cellSet = new Set(regionCells || []);
  const pop0 = Math.round(city.totals().pop);
  const street0 = UG.builtCells(city);
  let in0 = 0;
  for (const c of cellSet) if (city.street[c]) in0++;
  const curve = [];
  for (let m = 0; m < MONTHS; m++) {
    g.clock.y = Y0 + Math.floor(m / 12);
    g.clock.m = (m % 12) + 1;
    const ctx = UG.monthGrowthCtx(g);
    try {
      city.growMonth({
        year: Y0 + m / 12, monthIndex: m, zoneAccess: null, cellWalk: null, coverage: 0.25,
        econ: { popGrowth: 1, jobs: 1, com: 1 }, pull: null, development: null, urbanGrowth: ctx
      });
    } catch (e) {
      assert.fail('growMonth 第 ' + m + ' 月抛错：' + e.message);
    }
    if (m % 12 === 11) {
      let inN = 0;
      for (const c of cellSet) if (city.street[c]) inN++;
      curve.push({ m: m + 1, total: UG.builtCells(city), inRegion: inN });
    }
  }
  const street1 = UG.builtCells(city);
  let in1 = 0;
  for (const c of cellSet) if (city.street[c]) in1++;
  return {
    pop0: pop0, pop1: Math.round(city.totals().pop),
    street0: street0, street1: street1, dTotal: street1 - street0,
    in0: in0, in1: in1, dIn: in1 - in0, curve: curve, area: cellSet.size
  };
};

const gA = mkGame();
const regionCells = pickRegion(gA.city, 196);
assert.ok(regionCells.length >= 60, '找不到足够的成片空地做片区（找到 ' + regionCells.length + ' 格）');
console.log('片区格数 ' + regionCells.length + ' ｜起始建成区 ' + UG.builtCells(gA.city) + ' 格 ｜' + MONTHS + ' 个月');

const A = run(gA, []);
const gB = mkGame();
const B = run(gB, regionCells);

const share = B.dTotal > 0 ? B.dIn / B.dTotal : 0;
const cover = B.area ? B.in1 / B.area : 0;
console.log('人口 ' + A.pop0 + ' → ' + A.pop1);
console.log('A（不划片区）全市建成区 ' + A.street0 + ' → ' + A.street1 + '（+' + A.dTotal + '），片区内 0 → 0');
console.log('B（划片区）全市建成区 ' + B.street0 + ' → ' + B.street1 + '（+' + B.dTotal + '），片区内 ' + B.in0 + ' → ' + B.in1 +
  '（+' + B.dIn + ' · 覆盖 ' + Math.round(cover * 100) + '%），占全市新增 ' + (share * 100).toFixed(1) + '%');
console.log('逐年（B）：' + B.curve.map(function (p) { return (p.m / 12) + 'y=' + p.total + '/' + p.inRegion; }).join(' '));

const STRICT = process.env.STRICT === '1';
if (STRICT) {
  // v5.1.1：片区从几个核自然生长，不会一次铺满；门槛看引导作用：
  // 片区要明显长出建成区（两成以上覆盖）、吃掉全市新增的两成以上，且不会被填满。
  assert.ok(B.dIn >= 30, '片区 10 年新增建成区应 ≥30 格，实际 ' + B.dIn);
  assert.ok(cover >= 0.20, '片区建成区覆盖应 ≥20%，实际 ' + Math.round(cover * 100) + '%');
  assert.ok(share >= 0.20, '片区新增应占全市新增两成以上，实际 ' + (share * 100).toFixed(1) + '%');
  assert.ok(cover <= 0.95, '片区不应被一次填满，实际 ' + Math.round(cover * 100) + '%');
  assert.ok(B.dTotal > A.dTotal, '划片区后全市建成区增量应高于不划片区（' + B.dTotal + ' vs ' + A.dTotal + '）');
} else {
  assert.ok(B.dTotal > 0, '全市建成区应增长');
}
console.log('PASS 建成区增长探针（' + (STRICT ? 'STRICT' : '基线') + '）：全市 +' + B.dTotal +
  '，片区内 +' + B.dIn + '（' + Math.round(cover * 100) + '%，占全市新增 ' + (share * 100).toFixed(1) + '%）');
