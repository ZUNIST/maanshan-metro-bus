// 交互性能探针：测量拖拽/缩放时的帧时间，并抓 CPU 热点
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9571;
const child = spawn(CHROME, ['--headless=new', '--window-size=1600,1000', '--force-device-scale-factor=2', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9571', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable'); await send('Profiler.enable');
await send('Page.navigate', { url: URL_ });
await sleep(12000);
console.log('boot:', await ev(`(async function(){ await CM.loadGeo('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 'ok'; })()`));
for (let i = 0; i < 60; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
await ev(`(function(){
  window.__fr = [];
  var RP = CM.Renderer.prototype, orig = RP.render;
  RP.render = function () { var t = performance.now(); var r = orig.apply(this, arguments); var d = performance.now() - t; if (d > 0.2) window.__fr.push(Math.round(d * 10) / 10); return r; };
  return 1;
})()`);
await ev(`(function(){
  window.__fr = [];
  var RP = CM.Renderer.prototype, orig = RP.render;
  RP.render = function () { var t = performance.now(); var r = orig.apply(this, arguments); var d = performance.now() - t; if (d > 0.2) window.__fr.push(Math.round(d * 10) / 10); return r; };
  return 1;
})()`);
await sleep(4000);
console.log('state:', await ev(`(function(){ var R=CM.R; return JSON.stringify({ zoom: +R.cam.zoom.toFixed(2), view: R.cam.view, W: CM.CFG.W, H: CM.CFG.H, tiles: CM.R.tiles ? (CM.R.tiles.off ? 'off' : (CM.R.tiles.list||[]).length) : 'none', detail: CM.Settings.get('detail'), dpr: devicePixelRatio }); })()`));
// 1) 静止 2 秒：帧间隔
const idle = await ev(`(function(){ return new Promise(function(res){
  var ts=[], t0=performance.now();
  function f(){ ts.push(performance.now()); if (performance.now()-t0 < 2000) requestAnimationFrame(f); else res(ts); }
  requestAnimationFrame(f);
}); })()`);
const gaps = (arr) => { const g = []; for (let i = 1; i < arr.length; i++) g.push(arr[i] - arr[i - 1]); g.sort((a,b)=>a-b); return { n: g.length, avg: +(g.reduce((a,b)=>a+b,0)/g.length).toFixed(1), p50: +g[g.length>>1].toFixed(1), p95: +g[Math.floor(g.length*0.95)].toFixed(1), max: +g[g.length-1].toFixed(1) }; };
console.log('idle frames:', JSON.stringify(gaps(idle)));
console.log('idle render ms:', await ev('(function(){ var a=(window.__fr||[]).slice(); window.__fr=[]; a.sort(function(x,y){return x-y}); return JSON.stringify({ n:a.length, p50:a[a.length>>1], p95:a[Math.floor(a.length*0.95)], max:a[a.length-1] }); })()'));
console.log('idle render ms:', await ev('(function(){ var a=(window.__fr||[]).slice(); window.__fr=[]; a.sort(function(x,y){return x-y}); return JSON.stringify({ n:a.length, p50:a[a.length>>1], p95:a[Math.floor(a.length*0.95)], max:a[a.length-1] }); })()'));
// 2) 缩放 24 次
await send('Profiler.start');
const t0 = Date.now();
for (let i = 0; i < 24; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 750, y: 470, deltaX: 0, deltaY: i % 2 ? 120 : -120 }); await sleep(60); }
const zoomMs = Date.now() - t0;
const prof = await send('Profiler.stop');
const nodes = prof.profile.nodes, dt = prof.profile.timeDeltas || [];
const self = new Map();
for (let i = 0; i < dt.length; i++) { const n = nodes[i + 1] || nodes[0]; if (!n) continue; const k = n.callFrame.functionName || '(anonymous)'; self.set(k, (self.get(k) || 0) + dt[i]); }
console.log('zoom wall:', zoomMs, 'ms; profile total:', Math.round(dt.reduce((a,b)=>a+b,0)/1000), 'ms');
console.log('top self (s):', JSON.stringify([...self.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 8).map(([k,v])=>[k, +(v/1e6).toFixed(2)])));
// 3) 拖拽 1.5 秒
const drag = await ev(`(function(){ return new Promise(function(res){
  var ts=[], t0=performance.now();
  function f(){ ts.push(performance.now()); if (performance.now()-t0 < 1500) requestAnimationFrame(f); else res(ts); }
  requestAnimationFrame(f);
  var i=0; var iv=setInterval(function(){ var R=CM.R.cam; R.cx += 2; R.cy += 1; i++; if(i>25) clearInterval(iv); }, 50);
}); })()`);
console.log('drag frames:', JSON.stringify(gaps(drag)));
console.log('drag render ms:', await ev('(function(){ var a=(window.__fr||[]).slice(); window.__fr=[]; a.sort(function(x,y){return x-y}); return JSON.stringify({ n:a.length, p50:a[a.length>>1], p95:a[Math.floor(a.length*0.95)], max:a[a.length-1] }); })()'));
console.log('drag render ms:', await ev('(function(){ var a=(window.__fr||[]).slice(); window.__fr=[]; a.sort(function(x,y){return x-y}); return JSON.stringify({ n:a.length, p50:a[a.length>>1], p95:a[Math.floor(a.length*0.95)], max:a[a.length-1] }); })()'));
try { child.kill(); } catch { }
process.exit(0);
