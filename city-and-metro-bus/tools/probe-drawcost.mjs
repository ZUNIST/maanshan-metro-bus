// 分离 JS 与绘制：把 Renderer 的绘制入口换成空操作后再开局，对比总耗时
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP, MODE] = process.argv;
const port = 9651 + Math.floor(Math.random() * 30);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9651-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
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
console.log('hook', await ev(`(function(){
  window.__st = []; window.__drawMs = 0;
  var old = CM.loadProgress;
  CM.loadProgress = function (p, label) { __st.push([Math.round(performance.now() - __t0), Math.round(p * 100), label]); return old.apply(CM, arguments); };
  if ('${MODE}' === 'nopaint') {
    var R = CM.Renderer.prototype, d = R.draw;
    R.draw = function () { var t = performance.now(); var r = d.apply(this, arguments); window.__drawMs += performance.now() - t; return r; };
  }
  return 1;
})()`));
await ev(`(function(){ window.__st.length = 0; window.__t0 = performance.now(); CM.newGame({map:'${MAP}',mode:'challenge'}); return 1 })()`);
for (let i = 0; i < 240; i++) { await sleep(300); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
console.log('total', await ev('(function(){ return Math.round(performance.now() - window.__t0); })()'), 'drawMs', await ev('window.__drawMs|0'));
console.log('stages', await ev('(function(){ return JSON.stringify(window.__st); })()'));
try { child.kill(); } catch { }
process.exit(0);
