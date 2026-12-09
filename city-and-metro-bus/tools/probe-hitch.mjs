// 运行期卡顿诊断：开一局、按 3 倍速跑一段时间，统计帧间隔尖峰与各阶段耗时（结算、月推进、地面块重建）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [URL_, MAP, SEC] = [process.argv[2], process.argv[3], +(process.argv[4] || 45)];
const port = 9981 + Math.floor(Math.random() * 15);
const child = spawn(CHROME, ['--headless=new', '--window-size=1600,1000', '--remote-debugging-port=' + port, '--enable-gpu-rasterization', '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.crofhitch-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map(); const errs = [];
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 250); return r.result ? r.result.value : undefined; };
let t = null; for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; } if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || '').slice(0, 160)); };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ }); await sleep(12000);
await ev(`(function(){return (async function(){await CM.loadGeo('${MAP}');CM.useMap('${MAP}');CM.newGame({map:'${MAP}',mode:'challenge'});return 1})()})()`);
for (let i = 0; i < 250; i++) { await sleep(300); if (await ev('(function(){return !!(CM.game&&CM.game.econ)})()') === true) break; }
await sleep(2000);
await ev('(function(){try{CM.ui.closeScreen()}catch(e){}try{CM.R.fitAllSmooth()}catch(e){}return 1})()');
await sleep(2500);
// 装探针
console.log('install', await ev(`(function(){
  window.__acc = new Map();
  var wrap = function (obj, name, tag) {
    var f = obj[name]; if (typeof f !== 'function') return;
    obj[name] = function () { var t = performance.now(), r = f.apply(this, arguments), d = performance.now() - t;
      var e = __acc.get(tag) || { n: 0, t: 0, mx: 0 }; e.n++; e.t += d; if (d > e.mx) e.mx = d; __acc.set(tag, e); return r; };
  };
  var G = CM.Game.prototype;
  ['advanceClock','settleDay','updateTrafficImpact','ensureSettlementTraffic','rebuildSettlementTraffic','logEvent'].forEach(function(k){ wrap(G, k, 'G.'+k); });
  var M = CM.Model.prototype;
  ['step','computeDaily','finishTraffic','aggregate','wake','setYear','solveNow','buildZones','buildDemand','dailyFor','setDayType'].forEach(function(k){ wrap(M, k, 'M.'+k); });
  if (CM.Economy && CM.Economy.prototype) ['day','closeMonth'].forEach(function(k){ wrap(CM.Economy.prototype, k, 'E.'+k); });
  if (CM.TOD) ['daily'].forEach(function(k){ wrap(CM.TOD, k, 'TOD.'+k); });
  if (CM.CityLink) ['dayIncome'].forEach(function(k){ wrap(CM.CityLink, k, 'CL.'+k); });
  var C = CM.City.prototype;
  ['applyRoads','growMonth','updateStreets','applyReplan','openRegion','activateLandmarks'].forEach(function(k){ wrap(C, k, 'C.'+k); });
  var R = CM.Renderer.prototype;
  ['markDirty','rasterLevel','groundChunkGen','isoChunkGen','render','prefetch','evict'].forEach(function(k){ wrap(R, k, 'R.'+k); });
  window.__raf = { last: performance.now(), d: [], spikes: [] };
  (function loop(){ var n = performance.now(), dt = n - __raf.last; __raf.last = n;
    if (__raf.d.length < 20000) __raf.d.push(dt);
    if (dt > 60) __raf.spikes.push([Math.round(dt), JSON.stringify(CM.game && CM.game.clock ? [CM.game.clock.y, CM.game.clock.m, Math.round(CM.game.clock.minute)] : null)]);
    requestAnimationFrame(loop); })();
  return 1;
})()`));
await ev('(function(){try{CM.game.setSpeed(2)}catch(e){} return 1})()');
await sleep(SEC * 1000);
const out = await ev(`(function(){
  var d = __raf.d.slice(10), s = d.slice().sort(function(a,b){return a-b}); var p = function(q){return Math.round(s[Math.min(s.length-1, Math.floor(s.length*q))])};
  var rows = []; __acc.forEach(function(v,k){ rows.push([k, Math.round(v.t), v.n, Math.round(v.mx)]) });
  rows.sort(function(a,b){return b[1]-a[1]});
  return JSON.stringify({frames:d.length, med:p(0.5), p90:p(0.9), p99:p(0.99), max:Math.round(s[s.length-1]),
    spikes:__raf.spikes.length, spikeList:__raf.spikes.slice(0,8), rows:rows.slice(0,16),
    clock: CM.game.clock ? [CM.game.clock.y, CM.game.clock.m, Math.round(CM.game.clock.minute)] : null,
    speed: CM.game.speed});
})()`);
console.log(out);
console.log('errors', errs.length, errs.slice(0, 3));
try { child.kill(); } catch { }
process.exit(0);
