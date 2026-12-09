// 拖拽卡顿诊断：开局后模拟真实拖拽，统计帧间隔与 R.render 内部各段耗时
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9821 + Math.floor(Math.random() * 40);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9821-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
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
// 开局
await ev(`(function(){ return (async function(){ await CM.loadGeo('${MAP}'); CM.useMap('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 1; })(); })()`);
for (let i = 0; i < 200; i++) { await sleep(400); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(4000);
console.log('画面', await ev("JSON.stringify({dpr:CM.R.dpr,w:CM.R.w,h:CM.R.h,cv:[CM.R.cv.width,CM.R.cv.height],fps:Math.round(CM.R.stats.fps||0),layer:CM.R.layer,tier:CM.R.detail&&CM.R.detail.tier,zoom:Math.round(CM.R.cam.zoom*10)/10})"));
// 装探针
console.log('install', await ev(`(function(){
  window.__acc = new Map(); window.__frames = [];
  var wrap = function (obj, name, tag) {
    var f = obj[name]; if (typeof f !== 'function') return;
    obj[name] = function () {
      var t = performance.now(), r = f.apply(this, arguments), d = performance.now() - t;
      var e = __acc.get(tag) || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set(tag, e);
      return r;
    };
  };
  var R = CM.Renderer.prototype;
  var dl = R.drawLabels, self = CM.R;
  R.drawLabels = function () {
    var L = self.labelImage && self.labelImage.items;
    if (L) { var e = __acc.get('#labelItems') || { n: 0, t: 0, mx: 0 }; e.n++; e.t += L.length; if (L.length > e.mx) e.mx = L.length; __acc.set('#labelItems', e); }
    window.__inLabels = true;
    var r = dl.apply(this, arguments);
    window.__inLabels = false;
    return r;
  };
  ['render','drawGround','rasterLevel','drawMetro','drawStationModels','drawLabels','layoutLabels','labelSprite','textW','drawCoverExtras','drawAtmosphere','drawFx','drawDevelopmentArea','drawTodLayer','adaptDetail','markDirty','blitMetroLayer'].forEach(function (k) { wrap(R, k, 'R.' + k); });
  if (CM.Game && CM.Game.prototype) ['advanceClock','endDay','updateTrafficImpact','ensureSettlementTraffic','rebuildSettlementTraffic'].forEach(function (k) { wrap(CM.Game.prototype, k, 'G.' + k); });
  if (CM.Model && CM.Model.prototype) ['step','setYear','buildZones','buildDemand','computeDaily','finishTraffic','wake','stepJump','aggregate','stationDaily','attractDaily','weekAvg'].forEach(function (k) { wrap(CM.Model.prototype, k, 'M.' + k); });
  if (CM.BgNet && CM.BgNet.daily) { var bd = CM.BgNet.daily; CM.BgNet.daily = function () { var t = performance.now(), r = bd.apply(this, arguments), d = performance.now() - t; var e = __acc.get('BgNet.daily') || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set('BgNet.daily', e); return r; }; }
  if (CM.Agents && CM.Agents.update) { var au = CM.Agents.update; CM.Agents.update = function () { var t = performance.now(), r = au.apply(this, arguments), d = performance.now() - t; var e = __acc.get('agents.update') || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set('agents.update', e); return r; }; }
  if (CM.Game && CM.Game.prototype && CM.Game.prototype.update) { var gu = CM.Game.prototype.update; CM.Game.prototype.update = function () { var t = performance.now(), r = gu.apply(this, arguments), d = performance.now() - t; var e = __acc.get('game.update') || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set('game.update', e); return r; }; }
  // 画布调用计数：drawImage / fillText / fillRect / stroke
  var CP = CanvasRenderingContext2D.prototype;
  ['drawImage','fillText','fillRect','stroke','fill','clearRect'].forEach(function (k) {
    (function (k) {
      var f = CP[k], name = 'ctx.' + k;
      CP[k] = function () { var t = performance.now(), r = f.apply(this, arguments), d = performance.now() - t;
        if (k === 'drawImage' && window.__inLabels) { var q = __acc.get('#labelDrawImage') || { n: 0, t: 0, mx: 0 }; q.n++; q.t += d; if (d > q.mx) q.mx = d; __acc.set('#labelDrawImage', q); }
      var e = __acc.get(name) || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set(name, e); return r; };
    })(k);
  });
  var segLast = performance.now(), segCur = 'init';
  CM.__mark = function (n) { var t = performance.now(), d = t - segLast; segLast = t; segCur = n;
    var e = __acc.get('§' + n) || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set('§' + n, e); };
  window.__raf = { last: performance.now(), deltas: [] };
  __raf.inter = 0;
  (function loop(t) { var d = performance.now() - __raf.last; __raf.last = performance.now(); if (__raf.deltas.length < 4000) __raf.deltas.push(d); if (CM.R && CM.R.interacting) __raf.inter++; requestAnimationFrame(loop); })(performance.now());
  return 'ok';
})()`));
await sleep(1500);
console.log('labels', await ev("(function(){var L=CM.R.labelImage;if(!L)return 'none';return JSON.stringify({n:L.items.length,items:L.items.slice(0,12).map(function(it){return [it.a,it.grp,!!it.tag,it.e&&it.e.sw,it.e&&it.e.sh];})});})()"));
if (process.argv[4] === 'nolabels') {
  await ev('(function(){ CM.R.labelsOn = false; CM.R.mapLabelsOn = false; CM.R.labA = 0; CM.R.mapLabA = 0; CM.R.labelImage = null; return 1 })()');
  await sleep(600);
}
// 清空，开始拖拽
await ev('(function(){ __acc.clear(); __raf.deltas.length = 0; return 1 })()');
const cx = 800, cy = 500;
// 直接驱动与玩家拖拽同一条路径：tools.panBy → Renderer.panBy（CDP 合成鼠标事件不会触发这里的指针处理）
for (let i = 0; i < 120; i++) {
  const a = i / 30 * Math.PI * 2;
  await ev('(function(){ CM.R.panBy(' + Math.round(14 * Math.cos(a)) + ',' + Math.round(10 * Math.sin(a)) + '); return 1 })()');
  await sleep(16);
}
await sleep(800);
console.log(await ev(`(function(){
  var d = __raf.deltas.slice(5).sort(function (a, b) { return a - b; });
  var p = function (q) { return Math.round(d[Math.floor(d.length * q)] || 0); };
  var a = []; __acc.forEach(function (v, k) { a.push([k, Math.round(v.t), v.n, Math.round(v.mx)]); });
  a.sort(function (x, y) { return y[1] - x[1]; });
  return JSON.stringify({ frames: d.length, interFrames: __raf.inter, med: p(0.5), p90: p(0.9), p99: p(0.99), max: Math.round(d[d.length - 1] || 0), sumMs: Math.round(a.reduce(function (s, x) { return s + x[1]; }, 0)), acc: a });
})()`));
try { child.kill(); } catch { }
process.exit(0);
