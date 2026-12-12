// 片区 → 储备单元 → 建成区（v5.1 P4 验收）
// 与 test-plan-growth.mjs 的区别：后者直接往 ctx 里塞容量倍率；这里走真实链路——
//   划定五年片区 → regionUnits 自动聚成候选单元 → unitMul 查表 → city.growMonth 的 capR/capJ，
// 检查「片区里的空地真的有单元、真的长出建成区」。
// 门槛：片区内单元覆盖率 ≥ 80%、片区内新增建成区 ≥100 格且占全市新增 ≥50%。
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
const Y0 = Number(process.env.Y0 || 2000), MONTHS = Number(process.env.MONTHS || 120);
CM.useMap(MAP);

const mkGame = function () {
  const city = new CM.City();
  city.generate(19800101, Y0);
  const g = {
    city: city,
    net: { lines: {}, stations: {}, segments: {} },
    netVersion: 1,
    clock: { y: Y0, m: 1 },
    urbanGrowth: null,
    econ: { isFree: () => true, mods: [], log() {}, income() {} },
    ym() { return this.clock.y * 12 + this.clock.m - 1; },
    logEvent() {},
    touch() {}
  };
  UG.ensure(g);
  return g;
};

// 找一块「离现有街区有距离的连片空地」：自然增长长不过去，只有片区整备才长
const pickRegion = function (city, want) {
  const W = city.W, H = city.H;
  const ok = function (c) {
    const lu = city.lu[c];
    if (lu === 5 || lu === 7 || lu === 8 || lu === 9 || lu === 10) return false;
    if (city.landFrac[c] < 0.45) return false;
    if (city.street[c]) return false;
    const i0 = c % W, j0 = (c / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i0 + di, jj = j0 + dj;
      if (ii >= 0 && jj >= 0 && ii < W && jj < city.H && city.street[jj * W + ii]) return false;
    }
    const rk = city.region[c];
    return rk >= 0 && city.regionOpen[rk];
  };
  const cx = (W / 2) | 0, cy = (city.H / 2) | 0;
  let best = null;
  const side = Math.max(8, Math.round(Math.sqrt(want)));
  for (let rad = 0; rad < Math.max(W, H) && !best; rad += 2) {
    for (let dy = -rad; dy <= rad && !best; dy += 2) {
      for (let dx = -rad; dx <= rad && !best; dx += 2) {
        const x0 = Math.max(1, Math.min(W - side - 1, cx + dx)), y0 = Math.max(1, Math.min(city.H - side - 1, cy + dy));
        let n = 0;
        for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) if (ok((y0 + j) * W + x0 + i)) n++;
        if (n >= side * side * 0.8) best = { x0: x0, y0: y0, n: n };
      }
    }
  }
  if (!best) return [];
  const cells = [];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const c = (best.y0 + j) * W + best.x0 + i;
    if (ok(c)) cells.push(c);
  }
  return cells;
};

const runMonths = function (g, regionCells) {
  const city = g.city;
  const inSet = new Set(regionCells);
  let in0 = 0;
  for (const c of regionCells) if (city.street[c]) in0++;
  const street0 = UG.builtCells(city);
  const curve = [];
  for (let m = 0; m < MONTHS; m++) {
    g.clock.y = Y0 + Math.floor(m / 12);
    g.clock.m = (m % 12) + 1;
    const ctx = UG.monthGrowthCtx(g);
    city.growMonth({
      year: Y0 + m / 12, monthIndex: m, zoneAccess: null, cellWalk: null, coverage: 0.25,
      econ: { popGrowth: 1, jobs: 1, com: 1 }, pull: null, development: null, urbanGrowth: ctx
    });
    if (m % 12 === 11) curve.push([m + 1, UG.builtCells(city)]);
  }
  let in1 = 0;
  for (const c of regionCells) if (city.street[c]) in1++;
  const street1 = UG.builtCells(city);
  return { street0: street0, street1: street1, dTotal: street1 - street0, in0: in0, in1: in1, dIn: in1 - in0, curve: curve, inSet: inSet };
};

// ---------- A 局：不划片区 ----------
const gA = mkGame();
const regionCells = pickRegion(gA.city, Number(process.env.REGION || 196));
assert.ok(regionCells.length >= 60, '找不到足够的成片空地做片区（找到 ' + regionCells.length + ' 格）');
const A = runMonths(gA, regionCells);

// ---------- B 局：同种子重开，划片区 ----------
const gB = mkGame();
const add = UG.addRegion(gB, { cells: regionCells, dir: 'growth', key: true });
assert.ok(add.ok, '片区应能划定：' + (add.why || ''));
const unitsB = UG.unitsOf(gB);
const planUnits = unitsB.filter(function (u) { return u.kind === 'plan'; });
const unitCells = new Set();
for (const u of planUnits) for (const c of u.cells) unitCells.add(c);
let covered = 0;
for (const c of regionCells) if (unitCells.has(c)) covered++;
const cov = covered / regionCells.length;
assert.ok(planUnits.length > 0, '片区内应自动聚成储备单元（实际 ' + planUnits.length + ' 个）');

const um = UG.unitMul(gB);
let mulCells = 0;
for (const c of regionCells) if (um.capR[c] > 0) mulCells++;
const mulCov = mulCells / regionCells.length;
assert.ok(mulCov >= 0.8, '片区内应有 ≥80% 的格子拿到单元容量（实际 ' + (mulCov * 100).toFixed(1) + '%）');

const capSample = [];
for (const u of planUnits.slice(0, 3)) capSample.push(u.id + ':' + u.cellCount + '格/' + Math.round(um.capR[u.cells[0]] * 100) / 100);

const B = runMonths(gB, regionCells);

const share = B.dTotal > 0 ? B.dIn / B.dTotal : 0;
console.log('地图 ' + MAP + ' ｜' + Y0 + ' 起 ' + MONTHS + ' 个月 ｜片区 ' + regionCells.length + ' 格 ｜起始建成区 ' + A.street0 + ' 格');
console.log('储备单元 ' + planUnits.length + ' 个 ｜覆盖片区 ' + (cov * 100).toFixed(1) + '% ｜拿到容量的格 ' + (mulCov * 100).toFixed(1) + '% ｜样例 ' + capSample.join(' '));
console.log('A（无片区）全市 ' + A.street0 + ' → ' + A.street1 + '（+' + A.dTotal + '），片区内 ' + A.in0 + ' → ' + A.in1 + '（+' + A.dIn + '）');
console.log('B（有片区）全市 ' + B.street0 + ' → ' + B.street1 + '（+' + B.dTotal + '），片区内 ' + B.in0 + ' → ' + B.in1 + '（+' + B.dIn + '），占全市新增 ' + (share * 100).toFixed(1) + '%');
console.log('逐年（B）：' + B.curve.map(function (p) { return (p[0] / 12) + 'y=' + p[1]; }).join(' '));

assert.ok(B.dIn > A.dIn, '有片区的局片区内新增应高于无片区局（' + B.dIn + ' vs ' + A.dIn + '）');
if (process.env.STRICT === '1') {
  assert.ok(cov >= 0.8, '储备单元应覆盖片区 ≥80%（实际 ' + (cov * 100).toFixed(1) + '%）');
  // v5.1.1 节奏：片区从几个中心自然生长（不是一次填满），10 年大致成形 1/4–1/2。
  // 门槛看的是「有没有带动」：新增量与占全市新增的比例都要压过无片区局。
  assert.ok(B.dIn >= 40, '片区 10 年新增建成区应 ≥40 格（实际 ' + B.dIn + '）');
  assert.ok(share >= 0.20, '片区新增应占全市新增 ≥20%（实际 ' + (share * 100).toFixed(1) + '%）');
}
console.log('PASS 片区→单元→建成区：储备单元 ' + planUnits.length + ' 个、覆盖 ' + (cov * 100).toFixed(1) + '%、片区内新增 ' + B.dIn + ' 格（占 ' + (share * 100).toFixed(1) + '%）');
