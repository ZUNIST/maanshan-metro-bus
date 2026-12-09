// 计时：开局求解各时段 iterate 的耗时（包装生成器，不逐次计时，开销可忽略）
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9631 + Math.floor(Math.random() * 30);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9631-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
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
console.log(await ev(`(function(){
  window.__it = [];
  var P = CM.Model.prototype, f = P.iterate;
  P.iterate = function (net, ctx, p, opts) {
    var g = f.apply(this, arguments), t = performance.now(), mx = 0, n = 0, s;
    return { next: function () {
      var t0 = performance.now(), r = g.next(), d = performance.now() - t0;
      if (d > mx) mx = d; n++;
      if (r.done) window.__it.push([this.__tag || '', Math.round(performance.now() - t), n, Math.round(mx)]);
      return r;
    }, return: function (v) { return g.return ? g.return(v) : { done: true, value: v }; } };
  };
  window.__t0 = performance.now();
  window.__st = [];
  var old = CM.loadProgress;
  CM.loadProgress = function (p, label) { __st.push([Math.round(performance.now() - __t0), Math.round(p * 100), label]); return old.apply(CM, arguments); };
  return 'hooked';
})()`));
await ev(`(function(){ window.__it.length = 0; window.__st.length = 0; window.__t0 = performance.now(); CM.newGame({map:'${MAP}',mode:'challenge'}); return 1 })()`);
for (let i = 0; i < 200; i++) { await sleep(500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
console.log('total', await ev('(function(){ return Math.round(performance.now() - window.__t0); })()'));
console.log('stages', await ev('(function(){ return JSON.stringify(window.__st); })()'));
console.log('iter', await ev('(function(){ return JSON.stringify(window.__it); })()'));
console.log('model', await ev(`(function(){ var m = CM.game.model;
  var act = 0; for (var z = 0; z < m.Z; z++) if (!(m.zJobs[z] < 5 && m.zA[z]+m.zA[m.Z+z]+m.zA[2*m.Z+z]+m.zA[3*m.Z+z] < 5)) act++;
  var odn = m.od ? m.od.dest.length : 0;
  return JSON.stringify({ Z: m.Z, act: act, F: m.fn ? m.fn.F : 0, netN: m.net ? m.net.N : 0, netA: m.net && m.net.arcs ? m.net.arcs.length : (m.net && m.net.nA) || 0, odRows: odn, cycles: m.cycles }); })()`));
try { child.kill(); } catch { }
process.exit(0);
