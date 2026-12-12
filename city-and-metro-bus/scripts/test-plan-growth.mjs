// 建成区增长验收（v5.1 第一原则）：规划必须真的让建成区变大。
// 做法：同一张图造两座同种子城市，各跑很久；B 局在「片区」范围内的格子上给容量加成
// （与规划/开发单元最终落到 city.growMonth 的 capR/capJ 同一条链路），比较：
//   全市 street 格数增量、片区内 street 格数增量、片区内占全市新增的比例。
// 这条脚本是 P0 的基线，也是 P2/P3 加成打穿后的验收门槛：
//   片区内新增建成区 ≥ 全市新增的 40%，且片区自身建成区面积至少翻 1.5 倍。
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
  if (file === 'js/urban-growth.js') break;   // 只需要城市 + 城市发展
}

const CM = scope.CM;
const UG = CM.UrbanGrowth;
const U = CM.U;
const MAP = process.env.MAP || 'ms30';
CM.useMap(MAP);

const Y0 = Number(process.env.Y0 || 2000), MONTHS = Number(process.env.MONTHS || 120);

const buildCity = function () {
  const city = new CM.City();
  city.generate(19800101, Y0);
  return city;
};

// 选一块「可开发的空地」当片区：不在水域/山地/公园，landFrac 够，且当前不是建成区
const pickRegion = function (city, want) {
  const W = city.W, H = city.H, cells = [];
  const ok = function (c) {
    const lu = city.lu[c];
    if (lu === 5 || lu === 7 || lu === 8 || lu === 9 || lu === 10) return false;   // 水/山/公园/机场/地标
    if (city.landFrac[c] < 0.45) return false;
    if (city.street[c]) return false;
    // 必须是"离现有街区有距离"的成片空地：没有街区邻居，靠自然增长长不过去，
    // 只有规划片区把地先整备出来才长——这样 A/B 才有区分度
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
  // 从城市中心向外找一块连片空地（矩形，尽量规整）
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
  if (!best) {   // 退一步：整图找一块 10×10、六成可用的地方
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

const run = function (city, regionCells, boost) {
  const W = city.W, N = city.N;
  const inRegion = new Uint8Array(N);
  for (const c of regionCells) inRegion[c] = 1;
  // B 局：片区内给容量加成（模拟规划/开发单元抬高 FAR 后的容量）
  const ugCtx = { };
  if (boost > 1) {
    const capR = new Float32Array(N), capJ = new Float32Array(N);
    for (const c of regionCells) { capR[c] = boost; capJ[c] = boost; }
    ugCtx.unitMul = { capR: capR, capJ: capJ };
    ugCtx.planSeed = inRegion;      // 五年片区：允许从零起势 + 增长引力
  }
  const pop0 = Math.round(city.totals().pop), job0 = Math.round(city.totals().jobs);
  const street0 = UG.builtCells(city);
  let inRegion0 = 0;
  for (const c of regionCells) if (city.street[c]) inRegion0++;
  const curve = [];
  for (let m = 0; m < MONTHS; m++) {
    const year = Y0 + m / 12;
    try {
      city.growMonth({
        year: year, monthIndex: m, zoneAccess: null, cellWalk: null, coverage: 0.25,
        econ: { popGrowth: 1, jobs: 1, com: 1 }, pull: null, development: null, urbanGrowth: ugCtx
      });
    } catch (e) {
      assert.fail('growMonth 第 ' + m + ' 月抛错：' + e.message);
    }
    if (m % 12 === 11) curve.push({ m: m + 1, total: UG.builtCells(city) });
  }
  const street1 = UG.builtCells(city);
  let inRegion1 = 0;
  for (const c of regionCells) if (city.street[c]) inRegion1++;
  return {
    pop0: pop0, pop1: Math.round(city.totals().pop), job1: Math.round(city.totals().jobs),
    street0: street0, street1: street1, dTotal: street1 - street0,
    in0: inRegion0, in1: inRegion1, dIn: inRegion1 - inRegion0, curve: curve
  };
};

const cityA = buildCity();
const regionCells = pickRegion(cityA, 196);
assert.ok(regionCells.length >= 60, '找不到足够的成片空地做片区（找到 ' + regionCells.length + ' 格）');
console.log('片区格数 ' + regionCells.length + ' ｜起始建成区 ' + UG.builtCells(cityA) + ' 格 ｜' + MONTHS + ' 个月');

const A = run(cityA, regionCells, 1);
const cityB = buildCity();
// 用同一块位置（同种子生成，坐标一致）
const B = run(cityB, regionCells, 1.6);

const share = B.dTotal > 0 ? B.dIn / B.dTotal : 0;
const grow = B.in0 > 0 ? B.in1 / B.in0 : (B.in1 > 0 ? Infinity : 0);
console.log('人口 ' + A.pop0 + ' → ' + A.pop1 + '｜岗位 → ' + A.job1);
console.log('A（无加成）全市建成区 ' + A.street0 + ' → ' + A.street1 + '（+' + A.dTotal + '），片区内 ' + A.in0 + ' → ' + A.in1 + '（+' + A.dIn + '）');
console.log('B（片区 ×1.6）全市建成区 ' + B.street0 + ' → ' + B.street1 + '（+' + B.dTotal + '），片区内 ' + B.in0 + ' → ' + B.in1 + '（+' + B.dIn + '），占全市新增 ' + (share * 100).toFixed(1) + '%');
console.log('片区内建成区倍数 ' + (isFinite(grow) ? grow.toFixed(2) : '∞') + '｜A 局同片区内 ' + (A.in0 > 0 ? (A.in1 / A.in0).toFixed(2) : String(A.in1 ? '∞' : 0)));
console.log('逐年（B）：' + B.curve.map(function (p) { return (p.m / 12) + 'y=' + p.total; }).join(' '));

// P0 是基线报告：先把「现在到底长多快」量出来（带 STRICT=1 才是 P2 的验收门槛）。
const STRICT = process.env.STRICT === '1';
console.log('基线结论：' + MONTHS + ' 个月全市建成区 +' + A.dTotal + ' 格（' +
  (A.dTotal / Math.max(1, A.street0) * 100).toFixed(1) + '%），片区内占全市新增 ' + (share * 100).toFixed(1) + '%');
if (STRICT) {
  // 门槛：片区要「自己长得快」（10 年新增 ≥100 格），并吸收全市新增的一半以上
  assert.ok(B.dIn >= 100, '片区 10 年新增建成区应 ≥100 格，实际 ' + B.dIn);
  assert.ok(share >= 0.5, '片区新增应占全市新增一半以上，实际 ' + (share * 100).toFixed(1) + '%');
  assert.ok(B.dIn > A.dIn, '片区有加成时片区内新增应高于无加成局');
} else {
  assert.ok(B.dTotal > 0, '全市建成区应增长');
}
console.log('PASS 建成区增长探针（' + (STRICT ? 'STRICT' : '基线') + '）：全市 +' + B.dTotal + '，片区内 +' + B.dIn + '（占 ' + (share * 100).toFixed(1) + '%）');
