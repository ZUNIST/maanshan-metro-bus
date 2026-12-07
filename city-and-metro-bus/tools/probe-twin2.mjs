// v4.11 结构冒烟：gf ⇄ gffs 双城切换
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_] = process.argv;
const port = 9561;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1500,950', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9561', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
const errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; } if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || '').slice(0, 160)); };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(10000);
console.log('maps:', await ev("(function(){ return JSON.stringify({ n: Object.keys(CM.MAPS).length, gf: !!CM.MAPS.gf, gffs: !!CM.MAPS.gffs, twinGf: CM.Twin.info('gf'), twinBack: CM.Twin.info('gffs') }); })()"));
console.log('start:', await ev("(async function(){ try{ await CM.loadGeo('gf'); CM.newGame({map:'gf',mode:'challenge'}); return 'ok'; }catch(e){ return 'ERR '+e.message } })()"));
for (let i = 0; i < 40; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(2000);
console.log('A:', await ev("(function(){ var g=CM.game; return JSON.stringify({ map: g.mapId, chip: CM.ui.cityChip.textContent.trim(), y: g.clock.y, twin: g.twin && g.twin.map, stations: Object.keys(g.net.stations).length }); })()"));
await ev('(function(){ CM.ui.cityChip.click(); return 1 })()');
for (let i = 0; i < 40; i++) { await sleep(2000); const s = JSON.parse(await ev('(function(){ return JSON.stringify({ m: CM.game && CM.game.mapId, busy: !!(CM.isLoading && CM.isLoading()) }); })()') || '{}'); if (s.m && s.m !== 'gf' && !s.busy) break; }
await sleep(1500);
console.log('B:', await ev("(function(){ var g=CM.game; return JSON.stringify({ map: g.mapId, chip: CM.ui.cityChip.textContent.trim(), y: g.clock.y, twin: g.twin && g.twin.map, stations: Object.keys(g.net.stations).length }); })()"));
console.log('errs:', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
