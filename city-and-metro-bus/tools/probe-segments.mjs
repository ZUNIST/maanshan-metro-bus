// 分段耗时：用 CM.__mark 钩子把开局拆成「地图形变 / 需求表 / 路段 / 最短路径 / 方式选择 / 客流加载」
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9771 + Math.floor(Math.random() * 30);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9771-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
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
await ev(`(function(){
  window.__perf = {}; window.__marks = [];
  var cur = 'init', last = performance.now();
  CM.__mark = function (n) { var t = performance.now(); __perf[cur] = (__perf[cur] || 0) + (t - last); __marks.push(n); last = t; cur = n; };
  return 'ok';
})()`);
await ev(`(function(){ try { CM.newGame({map:'${MAP}',mode:'challenge'}); } catch(e) { return String(e); } return 1 })()`);
for (let i = 0; i < 240; i++) { await sleep(300); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
console.log(await ev(`(function(){
  var o = []; for (var k in __perf) o.push([k, Math.round(__perf[k])]);
  o.sort(function (a, b) { return b[1] - a[1]; });
  return JSON.stringify({ map: '${MAP}', segs: o });
})()`));
console.log('marks', await ev('(function(){ return JSON.stringify(__marks); })()'));
try { child.kill(); } catch { }
process.exit(0);
