// 统计每秒 render 次数 / 每帧次数，判断是否重复绘制
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9591;
const child = spawn(CHROME, ['--headless=new', '--window-size=1600,1000', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9591', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(12000);
await ev(`(async function(){ await CM.loadGeo('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 'ok'; })()`);
for (let i = 0; i < 60; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
await sleep(3000);
console.log(await ev(`(function(){ return new Promise(function(res){
  var n = 0, frames = 0, t0 = performance.now();
  var RP = CM.Renderer.prototype, orig = RP.render;
  RP.render = function () { n++; return orig.apply(this, arguments); };
  function f(){ frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else { RP.render = orig; res(JSON.stringify({ renders: n, frames: frames, perFrame: +(n / frames).toFixed(2) })); } }
  requestAnimationFrame(f);
}); })()`));
try { child.kill(); } catch { }
process.exit(0);
