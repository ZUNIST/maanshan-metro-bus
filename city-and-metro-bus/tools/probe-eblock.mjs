// 校验：跨水标记快速通路与逐点采样结果是否完全一致，并测两者耗时
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9581 + Math.floor(Math.random() * 30);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9581-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 400); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(12000);
await ev(`(function(){ try { CM.newGame({map:'${MAP}',mode:'challenge'}); } catch(e) { return String(e); } return 1 })()`);
for (let i = 0; i < 150; i++) { await sleep(1000); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
console.log(await ev(`(function(){
  var C = CM.game.city, W = C.W, VW = C.VW, off = C.eOff;
  function oldBlock(e) {
    var uv = C.edgeVerts(e);
    var ax = uv[0] % VW, ay = (uv[0] / VW) | 0, bx = uv[1] % VW, by = (uv[1] / VW) | 0;
    var mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (C.waterAt(mx, my) > 60000) return 2;
    return C.waterDistAt(mx, my) < 0.08 || C.crossesRiver(ax, ay, bx, by) ? 1 : 0;
  }
  var n = C.eBlock.length, bad = 0, badList = [], hist = [0,0,0];
  for (var e = 0; e < n; e++) { hist[C.eBlock[e]]++; }
  var t0 = performance.now();
  for (var e = 0; e < n; e++) { var o = oldBlock(e); if (o !== C.eBlock[e]) { bad++; if (badList.length < 8) badList.push([e, C.eBlock[e], o]); } }
  var slow = Math.round(performance.now() - t0);
  t0 = performance.now();
  var acc = 0;
  for (var e = 0; e < n; e++) acc += C.edgeBlock(e);
  var fast = Math.round(performance.now() - t0);
  return JSON.stringify({ map: '${MAP}', edges: n, hist: hist, mismatches: bad, first: badList, oldMs: slow, newMs: fast, acc: acc });
})()`));
try { child.kill(); } catch { }
process.exit(0);
