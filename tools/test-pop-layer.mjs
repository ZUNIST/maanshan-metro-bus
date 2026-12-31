'use strict';
// 测试人口密度图层（方案 B：柔和连续热力云图）的平滑场、水体遮罩、缓存键、KPI/排名与探针逻辑。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查
const checkFiles = ['js/render.js', 'js/ui.js', 'js/tools.js'];
for (const f of checkFiles) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`[OK] Syntax check passed (${checkFiles.length} files)`);

// 2. 构建轻量运行时并注入 mock Canvas
function makeMockCanvas(w, h) {
  let lastImg = null;
  const ctx = {
    createImageData(cw, ch) {
      return { width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) };
    },
    putImageData(img) {
      lastImg = img;
    },
    getLastImage() { return lastImg; },
    save() {}, restore() {}, clearRect() {}, fillRect() {}, beginPath() {}, rect() {}, roundRect() {}, fill() {}, stroke() {}, fillText() {},
    measureText(t) { return { width: String(t).length * 7 }; },
  };
  return {
    width: w || 100,
    height: h || 100,
    style: {},
    getContext() { return ctx; },
    _getImg() { return lastImg; },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: w || 800, height: h || 600 }; },
  };
}

const scope = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, WeakMap, WeakSet,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  Uint8ClampedArray,
  Date, RegExp, Error, TypeError, RangeError, Symbol, Promise, parseInt, parseFloat, isNaN, isFinite,
  performance: { now: () => Date.now() }, atob, btoa, TextEncoder, TextDecoder,
  setTimeout: () => 0, clearTimeout() {},
  requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  navigator: { userAgent: '' }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  devicePixelRatio: 1,
  document: {
    fonts: { status: 'loaded' },
    createElement: (tag) => (tag === 'canvas' ? makeMockCanvas(100, 100) : { style: {}, appendChild() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {} }),
    documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} } },
    head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null,
  },
};
scope.window = scope; scope.self = scope; scope.globalThis = scope;
vm.createContext(scope);

for (const f of ['js/util.js', 'js/config.js', 'js/city.js', 'js/accessibility.js', 'js/render.js']) {
  vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), scope, { filename: f });
}

const { CM } = scope;
assert.ok(CM.Renderer.POP_RAMPS, 'POP_RAMPS should be defined');
assert.ok(CM.Renderer.POP_RAMPS.warm.length === 6, 'warm ramp should have 6 stops');
assert.ok(CM.Renderer.POP_RAMPS.viridis.length === 5, 'viridis ramp should have 5 stops');
assert.ok(CM.Renderer.POP_RAMPS.blind.length === 4, 'blind ramp should have 4 stops');

// 3. 构造合成城市（含水体带、高密核心区、次中心、高密盲区、已覆盖车站）
const W = 64, H = 64, N = W * H;
const lu = new Uint8Array(N), landFrac = new Float32Array(N).fill(1);
const pop = new Float32Array(N), jobs = new Float32Array(N), region = new Uint8Array(N);
const cellWalk = new Float32Array(N).fill(Infinity);
const cellStation = new Int16Array(N).fill(-1);
let waterIdx = -1, landCoreIdx = -1;

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const c = y * W + x;
    if (x >= 28 && x <= 32) {
      lu[c] = CM.LU.WATER;
      landFrac[c] = 0;
      if (waterIdx < 0 && y === 20) waterIdx = c;
      continue;
    }
    const d1 = Math.hypot(x - 16, y - 20); // 核心区（已覆盖）
    const d2 = Math.hypot(x - 46, y - 42); // 次中心（无地铁高密盲区）
    const d3 = Math.hypot(x - 18, y - 48); // 就业园区
    pop[c] = (Math.exp(-d1 * d1 / 60) * 2600 + Math.exp(-d2 * d2 / 70) * 2100 + Math.exp(-d3 * d3 / 50) * 400);
    jobs[c] = (Math.exp(-d1 * d1 / 50) * 1800 + Math.exp(-d2 * d2 / 90) * 500 + Math.exp(-d3 * d3 / 40) * 2400);
    if (x < 28 && y < 34) region[c] = 0;
    else if (x > 32 && y >= 28) region[c] = 1;
    else if (x < 28 && y >= 34) region[c] = 2;
    else region[c] = 3;
    if (d1 < 5) { cellWalk[c] = d1 * 140; cellStation[c] = 0; }
    if (x === 16 && y === 20) landCoreIdx = c;
  }
}

const mockGame = {
  city: {
    W, H, N, version: 1, lu, landFrac, pop, jobs, region,
    regions: [
      { name: '鼓楼核心区', cx: 16, cy: 20 },
      { name: '江北高新盲区', cx: 46, cy: 42 },
      { name: '软件谷', cx: 18, cy: 48 },
      { name: '东郊绿地', cx: 46, cy: 14 },
    ],
  },
  clock: { y: 2027, m: 3, d: 1 },
  netVersion: 1,
  compiled: { stations: [{ name: '新街口' }] },
  model: {
    cycles: 1,
    settled: true,
    net: { acc: { cellWalk, cellStation } },
  },
};

// 创建最小 Renderer 实例，跳过 WebGL 初始化
const R = Object.create(CM.Renderer.prototype);
R.game = mockGame;
R.themeName = 'light';
R.th = { night: false };
R.layer = 'pop';
R.layerOpt = { popK: 'pop', popPal: 'warm', popScale: 'fixed', popLines: 1, popLabels: 1 };
R.heatLayers = new Map();
R.heat = null;
R.heatKey = '';
R.heatRevision = 0;

// 4. 遍历全部 4×2×2 = 16 种组合验证
const metrics = ['pop', 'jobs', 'total', 'blind'];
const pals = ['warm', 'viridis'];
const scales = ['fixed', 'auto'];
const keys = new Set();

const t0 = Date.now();
for (const m of metrics) {
  for (const p of pals) {
    for (const s of scales) {
      R.layerOpt.popK = m;
      R.layerOpt.popPal = p;
      R.layerOpt.popScale = s;
      R.buildHeat();
      keys.add(R.heatKey);
      const img = R.heat._getImg();
      assert.ok(img && img.data.length === N * 4, `ImageData missing for ${m}/${p}/${s}`);
      let lit = 0;
      for (let c = 0; c < N; c++) {
        const alpha = img.data[c * 4 + 3];
        if (lu[c] === CM.LU.WATER) {
          assert.equal(alpha, 0, `Water cell ${c} leaked alpha=${alpha} in ${m}/${p}/${s}`);
        } else if (alpha > 0) {
          lit++;
        }
      }
      assert.ok(lit > 50, `Expected lit pixels > 50 in ${m}/${p}/${s}, got ${lit}`);
      const ps = R.popStats;
      assert.ok(ps && Number.isFinite(ps.avg) && Number.isFinite(ps.peak) && Number.isFinite(ps.scaleMax) && Number.isFinite(ps.hiShare), `Invalid popStats in ${m}/${p}/${s}`);
      assert.ok(ps.peak > 0 && ps.scaleMax >= 4000, `Expected positive peak/scaleMax in ${m}/${p}/${s}`);
      assert.ok(ps.topAreas.length > 0 && ps.peaks.length > 0, `Expected non-empty rankings in ${m}/${p}/${s}`);
    }
  }
}
const elapsed = Date.now() - t0;
assert.equal(keys.size, 16, 'All 16 combinations should produce distinct cache keys');

// 5. blind 模式下 netVersion 变化应刷新缓存键
R.layerOpt.popK = 'blind'; R.layerOpt.popPal = 'warm'; R.layerOpt.popScale = 'fixed';
R.buildHeat();
const k1 = R.heatKey;
mockGame.netVersion = 2;
R.buildHeat();
const k2 = R.heatKey;
assert.notEqual(k1, k2, 'blind mode heatKey must include netVersion');

// 6. 验证 popProbeAt 探针
const prWater = R.popProbeAt(waterIdx % W, Math.floor(waterIdx / W));
assert.equal(prWater.water, true, 'Water probe should return {water:true}');

const prCore = R.popProbeAt(landCoreIdx % W, Math.floor(landCoreIdx / W));
assert.equal(prCore.water, false);
assert.equal(prCore.regionName, '鼓楼核心区');
assert.equal(prCore.covered, true);
assert.equal(prCore.stationName, '新街口');
assert.ok(prCore.pop > 10000 && prCore.jobs > 10000, 'Core cell should have high pop & jobs');

const prBlind = R.popProbeAt(46, 42);
assert.equal(prBlind.water, false);
assert.equal(prBlind.regionName, '江北高新盲区');
assert.equal(prBlind.covered, false);
assert.equal(prBlind.blind, true);

console.log(`[OK] 16 pop layer combos, water mask, netVersion cache key, and probes passed (${elapsed} ms total)`);
