// 检查地面块线程是否真的在工作（不是回退主线程），并截图
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP, OUT] = process.argv;
const port = 9551;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1500,950',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9551', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
const logs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; } if (m.method === 'Runtime.consoleAPICalled') logs.push(((m.params.args || []).map(a => a.value || a.description || '').join(' ')).slice(0, 160)); };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(10000);
console.log('start:', await ev(`(async function(){ await CM.loadGeo('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 'ok'; })()`));
for (let i = 0; i < 40; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(4000);
console.log('tilepool:', await ev(`(function(){ var P = CM.R && CM.R.tiles; if (!P) return 'no tiles'; return JSON.stringify({ off: !!P.off, workers: (P.list||[]).length, geoFromMain: !!(CM.GEO_OUTER && CM.GEO_OUTER['${MAP}']) || !!CM.SINGLE_FILE }); })()`));
console.log('warns:', JSON.stringify(logs.filter(function (x) { return /主线程|线程/.test(x); })));
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
await fs.writeFile(OUT, Buffer.from(shot.data, 'base64'));
try { child.kill(); } catch { }
process.exit(0);
