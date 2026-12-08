// 地图缩放性能回归测试：
//   1) 大地图桌面端放宽 cacheLimit（避免 504×424 单屏缓存死循环淘汰）
//   2) 缩小时若旧档位视口内覆盖块数 > 48，rasterLevel 立即切换至目标档位，消除 O(N^2) 循环卡顿
//   3) zoomAt 记录 wheelAt；快速缩放时 drawLabels 跳过重复 layoutLabels 排版，停稳后恢复
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const noop = () => {};
const fakeCtx = () => ({
  save: noop, restore: noop, beginPath: noop, rect: noop, clip: noop, moveTo: noop, lineTo: noop,
  stroke: noop, fill: noop, fillRect: noop, drawImage: noop, setTransform: noop, setLineDash: noop,
  arc: noop, closePath: noop, roundRect: noop, fillText: noop, measureText: () => ({ width: 24 }),
  getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, textAlign: 'left', textBaseline: 'top',
});
const fakeCanvas = (w = 1280, h = 800) => ({ width: w, height: h, style: {}, getContext: () => fakeCtx(), getBoundingClientRect: () => ({ width: w, height: h }) });

const scope = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
  matchMedia: () => ({ matches: false }),
  devicePixelRatio: 1,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { fonts: { status: 'loaded' }, createElement: () => fakeCanvas() },
  OffscreenCanvas: function (w, h) { return fakeCanvas(w, h); },
};
scope.window = scope;
vm.createContext(scope);

for (const f of ['js/util.js', 'js/config.js', 'js/accessibility.js', 'js/render.js']) {
  vm.runInContext(await readFile(new URL(f, root), 'utf8'), scope, { filename: f });
}
const CM = scope.CM;
CM.DATA = { landmarks: [], reclaimed: [], reclaim: [] };
CM.Settings = { get: () => null };

// 1) 大地图桌面端 cacheLimit 应放宽到 >= 64e6，常规地图 >= 48e6
CM.CFG.W = 504; CM.CFG.H = 424;
const R = new CM.Renderer(fakeCanvas());
assert.ok(R.cacheLimit() >= 64e6, '504×424 大图桌面端 cacheLimit 应 >= 64e6（实际：' + R.cacheLimit() + '）');

// 2) zoomAt 记录 wheelAt
const tBefore = performance.now();
R.zoomAt(640, 400, 0.7);
assert.ok(R.wheelAt >= tBefore, 'zoomAt 应记录 wheelAt 时间戳');

// 3) 缩小时保持原 displayedLevel（防止建筑消失或整图退回总览重载），同时将 requestedLevel 设为目标档位
R.cam = { cx: 250, cy: 200, zoom: 10, tz: 10, t: 0, view: 0, under: 0, tu: 0 };
R.displayedLevel = 64;
R.requestedLevel = 64;
R.requestedTier = 0;
R.groundVisible = () => true;
const q = [];
const chosen = R.rasterLevel(8.5, { x0: 0, y0: 0, x1: 504, y1: 424 }, q, false);
assert.equal(chosen, 64, '缩小时应保留当前 displayedLevel 64 直到目标档就绪（实际：' + chosen + '）');
assert.equal(R.requestedLevel, 8, '缩小时 requestedLevel 应切到目标档位 8');

// 4) adaptDetail 在缩放/交互期间冻结 detailTier，避免触发全图档位重载
R.detail = { tier: 0, ema: 40, busy: 10, calm: 0 };
R._zoomingFast = true;
R.adaptDetail(0.05);
assert.equal(R.detail.tier, 0, '快速缩放期间 adaptDetail 不应降档触发全图重载');
R._zoomingFast = false;

// 4) 快速缩放期间 drawLabels 跳过重排，停手后恢复排版
let layoutCount = 0;
R.game = { preview: false, city: { version: 1 }, clock: { y: 2027, m: 1 }, netVersion: 1 };
R.w = 1280; R.h = 800; R.dpr = 1; R.z = 20; R.ox = 0; R.oy = 0; R.hs = 1; R.projKey = '0';
R.drawnC = null; R.layer = 'none'; R.layerSig = () => '';
R.layoutLabels = function (ui, sig, camKey, now) {
  layoutCount++;
  return { items: [], sig, cam: camKey, C: R.drawnC, at: now, more: false };
};
R.drawLabels(fakeCtx(), null);
assert.equal(layoutCount, 1, '首帧应正常排版 1 次');
R.z = 16; R._zoomingFast = true;
R.drawLabels(fakeCtx(), null);
assert.equal(layoutCount, 1, '快速缩放期间应跳过 layoutLabels 避免卡顿');
R.z = 15; R._zoomingFast = false;
R.drawLabels(fakeCtx(), null);
R.drawLabels(fakeCtx(), null); // 连续两帧静止（!moving）即立刻触发排版
assert.equal(layoutCount, 2, '缩放停稳后应立即恢复完整排版');

console.log('ALL PASS: 地图缩放性能回归验证通过');
