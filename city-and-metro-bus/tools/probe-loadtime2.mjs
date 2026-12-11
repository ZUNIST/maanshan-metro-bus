// 诊断：按地图 id 逐个测量加载阶段耗时（用法：node tools/probe-loadtime2.mjs <url> cz27 czc27 ...）
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, ...MAPS] = process.argv;
const port = 9533;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/.cprof9533-fresh', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 400); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
const logs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
  if (m.method === 'Runtime.consoleAPICalled') logs.push(((m.params.args || []).map(a => a.value || a.description || '').join(' ')).slice(0, 300));
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + ((m.params.exceptionDetails.exception || {}).description || '').slice(0, 300));
};
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(10000);
await ev(`(function(){
  window.__st = []; window.__t0 = performance.now(); window.__fn = [];
  (function () {
    var P = CM.City.prototype;
    Object.getOwnPropertyNames(P).forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function' || k === 'constructor') return;
      P[k] = function () {
        var t = performance.now();
        var r = f.apply(this, arguments);
        var d = performance.now() - t;
        if (d > 120) window.__fn.push([k, Math.round(d)]);
        return r;
      };
    });
  })();
  if (CM.Geo) { var G = CM.Geo; var oldInit = G.init; G.init = function () { var t = performance.now(); var r = oldInit.apply(G, arguments); window.__fn.push(['Geo.init', Math.round(performance.now() - t)]); return r; }; }
  window.__mk = []; window.__mlast = performance.now();
  CM.__mark = function (n) { var t = performance.now(); window.__mk.push([n, Math.round(t - window.__mlast)]); window.__mlast = t; };
  var oldLP = CM.loadProgress;
  CM.loadProgress = function (p, label) {
    var now = performance.now(), last = __st[__st.length - 1];
    if (!last || last.label !== label) __st.push({ dt: Math.round(now - __t0), p: Math.round(p * 100), label: label });
    return oldLP.apply(CM, arguments);
  };
  return 'ok';
})()`);
const run = async (map) => {
  await ev(`(function(){ window.__st = []; window.__fn = []; window.__mk=[]; window.__mlast=performance.now(); window.__t0 = performance.now(); try { CM.newGame({map:'${map}',mode:'challenge'}); } catch(e) { return 'ERR '+e; } return 1 })()`);
  for (let i = 0; i < 180; i++) { await sleep(500); if (await ev('(function(){ return !!(CM.game && CM.game.mapId === \'' + map + '\'); })()') === true) break; }
  const total = await ev("(function(){ return Math.round(performance.now() - window.__t0); })()");
  const st = await ev('(function(){ return JSON.stringify(window.__st); })()');
  console.log('==', map, 'total', total, 'ms');
  console.log('  阶段:', st);
  console.log('  慢函数:', await ev('(function(){ return JSON.stringify((window.__fn||[]).sort(function(a,b){return b[1]-a[1]}).slice(0,10)); })()'));
  const mk = await ev('(function(){ return JSON.stringify((window.__mk||[]).filter(function(a){return a[1]>60;})); })()');
  console.log('  marks:', mk);
  await ev('(function(){ try { CM.endGame(); } catch(e){} return 1 })()');
  await sleep(2500);
};
for (const m of (MAPS.length ? MAPS : ['cz27'])) await run(m);
console.log('console logs:', JSON.stringify(logs.slice(0, 10)));
console.log('done');
try { child.kill(); } catch { }
process.exit(0);
