// 用 V8 CPU 剖析器定位首次开局的 30 秒热点
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9531;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9531-fresh', 'about:blank'], { stdio: 'ignore' });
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
await send('Profiler.setSamplingInterval', { interval: 500 });
await send('Profiler.start');
await ev(`(function(){ CM.newGame({map:'${MAP}',mode:'challenge'}); return 1 })()`);
for (let i = 0; i < 120; i++) { await sleep(1000); const ok = await ev('(function(){ return !!(CM.game && CM.game.econ); })()'); if (ok === true) break; }
const prof = await send('Profiler.stop');
const nodes = prof.profile.nodes, dt = prof.profile.timeDeltas || [];
const self = new Map();
for (let i = 0; i < dt.length; i++) { const n = nodes[i + 1] || nodes[0]; if (!n) continue; const k = n.callFrame.functionName || '(anonymous)'; self.set(k, (self.get(k) || 0) + dt[i]); }
const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
console.log('总采样时长 ms:', Math.round(dt.reduce((a, b) => a + b, 0)));
for (const [k, v] of top) console.log(String(Math.round(v / 1000)).padStart(7), 's ', k);
try { child.kill(); } catch { }
process.exit(0);
