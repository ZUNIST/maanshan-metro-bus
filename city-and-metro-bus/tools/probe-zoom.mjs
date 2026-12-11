// 缩放卡顿诊断：模拟连续滚轮缩放（放大再缩小），统计帧间隔、档位切换次数与各段绘制耗时
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9300 + Math.floor(Math.random() * 60);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/.cpz-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(12000);
await ev(`(function(){ return (async function(){ await CM.loadGeo('${MAP}'); CM.useMap('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 1; })(); })()`);
for (let i = 0; i < 300; i++) { await sleep(400); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(5000);
console.log('画面', await ev("JSON.stringify({dpr:CM.R.dpr,w:CM.R.w,h:CM.R.h,fps:Math.round(CM.R.stats.fps||0),tilesOff:CM.R.tiles&&CM.R.tiles.off,tiles:CM.R.tiles&&CM.R.tiles.list&&CM.R.tiles.list.length,zoom:Math.round(CM.R.cam.zoom*10)/10,lvl:CM.R.displayedLevel,loaded:CM.R.cachePx})"));
console.log('install', await ev(`(function(){
  window.__acc = new Map(); window.__frames = []; window.__lvls = {};
  var wrap = function (obj, name, tag) {
    var f = obj[name]; if (typeof f !== 'function') return;
    obj[name] = function () {
      var t = performance.now(), r = f.apply(this, arguments), d = performance.now() - t;
      var e = __acc.get(tag) || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set(tag, e);
      return r;
    };
  };
  var R = CM.Renderer.prototype;
  ['render','drawGround','rasterLevel','drawMetro','drawStationModels','drawLabels','layoutLabels','prefetch','evict','drawIso'].forEach(function (k) { wrap(R, k, 'R.' + k); });
  window.__raf = { last: performance.now(), deltas: [] };
  (function loop() { var d = performance.now() - __raf.last; __raf.last = performance.now(); if (__raf.deltas.length < 8000) __raf.deltas.push(d); requestAnimationFrame(loop); })();
  return 'ok';
})()`));
await sleep(1200);
await ev('(function(){ __acc.clear(); __raf.deltas.length = 0; return 1 })()');
// 连续放大 12 步，再连续缩小 12 步（每步 1.12 倍，与真实滚轮一致）
const step = 1.12;
const IDLE = process.argv[4] === 'idle';
if (!IDLE) {
for (let i = 0; i < 12; i++) { await ev('(function(){ CM.R.zoomAt(CM.R.w/2, CM.R.h/2, ' + step + '); return 1 })()'); await sleep(90); }
await sleep(1200);
for (let i = 0; i < 12; i++) { await ev('(function(){ CM.R.zoomAt(CM.R.w/2, CM.R.h/2, ' + (1 / step) + '); return 1 })()'); await sleep(90); }
await sleep(1500);
} else await sleep(4500);
console.log(await ev(`(function(){
  var d = __raf.deltas.slice(5).sort(function (a, b) { return a - b; });
  var p = function (q) { return Math.round(d[Math.floor(d.length * q)] || 0); };
  var a = []; __acc.forEach(function (v, k) { a.push([k, Math.round(v.t), v.n, Math.round(v.mx)]); });
  a.sort(function (x, y) { return y[1] - x[1]; });
  return JSON.stringify({ frames: d.length, med: p(0.5), p90: p(0.9), p99: p(0.99), max: Math.round(d[d.length-1]||0), acc: a, lvl: CM.R.displayedLevel, zoom: Math.round(CM.R.cam.zoom*10)/10, cacheMB: Math.round(CM.R.cachePx/1e5)/10 });
})()`));
try { child.kill(); } catch { }
process.exit(0);
