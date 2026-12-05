// 检查本环境里 blob worker 能否正常收发
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9541;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--remote-debugging-port=' + port,
  '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9541', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Runtime.enable');
console.log(await ev(`(function(){
  return new Promise(function (resolve) {
    try {
      var src = 'onmessage=function(e){ if(e.data===1){ var t=0; for(var i=0;i<3e6;i++) t+=i; postMessage({ok:1,t:t}); } };';
      var w = new Worker(URL.createObjectURL(new Blob([src], {type:'text/javascript'})));
      var done = false;
      w.onmessage = function (e) { done = true; resolve('pong ' + JSON.stringify(e.data)); };
      w.onerror = function (e) { done = true; resolve('error ' + (e.message || 'unknown')); };
      w.postMessage(1);
      setTimeout(function(){ if (!done) resolve('timeout'); }, 5000);
    } catch (e) { resolve('throw ' + e.message); }
  });
})()`));
try { child.kill(); } catch { }
process.exit(0);
