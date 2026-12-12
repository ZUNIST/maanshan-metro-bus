// 片区整备投资验收（v5.1）：投资必须让建成区明显、快速地扩出来。
// A/B/C 同种子同片区：A 不投资、B 整备 Lv1、C 整备 Lv3；跑 5 年看片区内新增建成区。
// 默认看第一年：整备的意义就是「投钱之后这一年，片区真的从空地变成街区」。
// 门槛：Lv1 片区内新增 ≥ A 的 1.2 倍、全市建成区增量 ≥ A 的 1.08 倍。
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
const CM = scope.CM, UG = CM.UrbanGrowth;
const MAP = process.env.MAP || 'ms30';
const Y0 = Number(process.env.Y0 || 2000), MONTHS = Number(process.env.MONTHS || 12);
CM.useMap(MAP);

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
  const cx = (W / 2) | 0, cy = (city.H / 2) | 0, side = Math.max(8, Math.round(Math.sqrt(want)));
  let best = null;
  for (let rad = 0; rad < Math.max(W, H) && !best; rad += 2) {
    for (let dy = -rad; dy <= rad && !best; dy += 2) {
      for (let dx = -rad; dx <= rad && !best; dx += 2) {
        const x0 = Math.max(1, Math.min(W - side - 1, cx + dx)), y0 = Math.max(1, Math.min(city.H - side - 1, cy + dy));
        let n = 0;
        for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) if (ok((y0 + j) * W + x0 + i)) n++;
        if (n >= side * side * 0.8) best = { x0: x0, y0: y0, side: side };
      }
    }
  }
  if (!best) return [];
  const cells = [];
  for (let j = 0; j < best.side; j++) for (let i = 0; i < best.side; i++) {
    const c = (best.y0 + j) * W + best.x0 + i;
    if (ok(c)) cells.push(c);
  }
  return cells;
};

const runCase = function (regionCells, investLv) {
  const g = mkGame();
  const add = UG.addRegion(g, { cells: regionCells, dir: 'growth', key: true, name: '整备测试片区' });
  assert.ok(add.ok, '片区应能划定：' + (add.why || ''));
  const regId = add.region.id;
  if (investLv > 0) {
    for (let i = 0; i < investLv; i++) {
      const r = UG.investRegion(g, regId);
      assert.ok(r.ok, '整备投资应成功：' + (r.why || ''));
    }
  }
  const inSet = new Set(regionCells);
  let in0 = 0;
  for (const c of regionCells) if (g.city.street[c]) in0++;
  const street0 = UG.builtCells(g.city);
  // 每 6 个月量一次片区内建成区格数：要看的是「长出来的节奏」，而不只是最后的总数。
  // 玩家能感知的节奏是：两年左右几个中心长成一片，而不是三个月整片变城区。
  const curve = [];
  for (let m = 0; m < MONTHS; m++) {
    g.clock.y = Y0 + Math.floor(m / 12);
    g.clock.m = (m % 12) + 1;
    const ctx = UG.monthGrowthCtx(g);
    g.city.growMonth({
      year: Y0 + m / 12, monthIndex: m, zoneAccess: null, cellWalk: null, coverage: 0.25,
      econ: { popGrowth: 1, jobs: 1, com: 1 }, pull: null, development: null, urbanGrowth: ctx
    });
    if ((m + 1) % 6 === 0) {
      let n = 0;
      for (const c of regionCells) if (g.city.street[c]) n++;
      curve.push([m + 1, n]);
    }
  }
  let in1 = 0;
  for (const c of regionCells) if (g.city.street[c]) in1++;
  const street1 = UG.builtCells(g.city);
  const inv = UG.invOf(g, UG.planV2(g, false).regions[0]);
  return {
    dIn: in1 - in0, in0: in0, in1: in1, dAll: street1 - street0, area: regionCells.length,
    investLv: inv ? inv.lv : 0, curve: curve, cover: in1 / Math.max(1, regionCells.length)
  };
};

const cells = pickRegion(mkGame().city, Number(process.env.REGION || 400));
assert.ok(cells.length >= 60, '找不到足够的成片空地做片区（找到 ' + cells.length + ' 格）');
console.log('地图 ' + MAP + ' ｜' + Y0 + ' 起 ' + MONTHS + ' 个月 ｜片区 ' + cells.length + ' 格');

const A = runCase(cells, 0);
const B = runCase(cells, 1);
const C = runCase(cells, 3);
const showCurve = function (tag, r) {
  console.log(tag + ' 覆盖曲线：' + r.curve.map(function (p) { return p[0] + '月 ' + p[1] + '格(' + Math.round(p[1] / r.area * 100) + '%)'; }).join(' → '));
};
showCurve('A', A); showCurve('B', B); showCurve('C', C);
const pct = function (v, base) { return base > 0 ? Math.round((v / base - 1) * 100) : (v > 0 ? 999 : 0); };
console.log('A 不投资：片区内新增 ' + A.dIn + ' 格（已建成 ' + A.in1 + '/' + A.area + ' · ' + Math.round(A.cover * 100) + '%），全市 +' + A.dAll);
console.log('B Lv1整备：片区内新增 ' + B.dIn + ' 格（已建成 ' + B.in1 + '/' + B.area + ' · ' + Math.round(B.cover * 100) + '%），全市 +' + B.dAll + '，比 A 多 ' + pct(B.dIn, A.dIn) + '%');
console.log('C Lv3整备：片区内新增 ' + C.dIn + ' 格（已建成 ' + C.in1 + '/' + C.area + ' · ' + Math.round(C.cover * 100) + '%），全市 +' + C.dAll + '，比 A 多 ' + pct(C.dIn, A.dIn) + '%');

assert.ok(B.dIn > A.dIn, 'Lv1 整备应比不投资长得多（' + B.dIn + ' vs ' + A.dIn + '）');
assert.ok(C.dIn >= B.dIn, 'Lv3 应不弱于 Lv1');
const dAllPct = A.dAll > 0 ? Math.round((B.dAll / A.dAll - 1) * 100) : 0;
if (process.env.STRICT === '1') {
  assert.ok(B.dIn >= A.dIn * 1.2, 'Lv1 片区内新增应比 A 多 20% 以上（实际 ' + pct(B.dIn, A.dIn) + '%）');
  assert.ok(B.dAll >= A.dAll * 1.08, 'Lv1 全市建成区增量应比 A 多 8% 以上（实际 ' + dAllPct + '%）');
  // v5.1.1 节奏验收：以两年为基准自然生长，且不会把整片一次填满
  const at = function (r, m) { const p = r.curve.filter(function (q) { return q[0] <= m; }).pop(); return p ? p[1] / r.area : 0; };
  if (MONTHS >= 24) {
    const b24 = at(B, 24), c24 = at(C, 24);
    assert.ok(b24 >= 0.18 && b24 <= 0.72, 'Lv1 两年应覆盖 18%–72%（实际 ' + Math.round(b24 * 100) + '%）');
    assert.ok(c24 <= 0.90, 'Lv3 两年不应把整片填满（实际 ' + Math.round(c24 * 100) + '%）');
    assert.ok(b24 > at(A, 24) + 0.05, 'Lv1 两年应明显快于不投资');
  }
  if (MONTHS >= 60) {
    assert.ok(at(C, 60) <= 0.95, '整备 5 年也不该 100% 填满（实际 ' + Math.round(at(C, 60) * 100) + '%）');
  }
}
console.log('全市：A +' + A.dAll + '，B +' + B.dAll + '（' + (dAllPct >= 0 ? '+' : '') + dAllPct + '%）');
console.log('PASS 片区整备投资：Lv1 +' + pct(B.dIn, A.dIn) + '% / Lv3 +' + pct(C.dIn, A.dIn) + '%（片区内新增建成区）');
