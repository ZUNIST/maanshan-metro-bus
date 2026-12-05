// 浏览器探针（v4.1）：广州 ⇄ 佛山 真双城切换（往返各一次，检查日期/资金/对方状态）
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_] = process.argv;
const port = 9491;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9491', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || 'exc').slice(0, 180)); });
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(9000);
console.log('start:', await ev("(async function(){ try{ await CM.loadGeo('gz'); CM.newGame({map:'gz',mode:'challenge'}); return 'ok'; }catch(e){ return 'ERR '+e.message } })()"));
const state = async () => JSON.parse(await ev("(function(){ var g=CM.game; if(!g) return '{}'; return JSON.stringify({ map: g.mapId, chip: CM.ui.cityChip.textContent.trim(), y: g.clock.y, m: g.clock.m, d: g.clock.d, funds: Math.round(g.econ.funds), stations: Object.keys(g.net.stations).length, twinOf: g.twin && g.twin.map, twinState: !!(g.twin && g.twin.state) }); })()") || '{}');
const waitFor = async (pred, limit) => {
  for (let i = 0; i < limit; i++) { await sleep(2000); const s = await state(); const busy = await ev('(function(){ return !!(CM.isLoading && CM.isLoading()); })()'); if (!busy && pred(s)) return s; }
  return null;
};
const a = await waitFor(s => s.map === 'gz', 40);
console.log('A. 广州开局:', a);
await ev('(function(){ CM.ui.cityChip.click(); return 1 })()');
const b = await waitFor(s => s.map === 'fs', 60);
console.log('B. 切到佛山:', b);
await sleep(1500);
await ev('(function(){ CM.ui.cityChip.click(); return 1 })()');
const c2 = await waitFor(s => s.map === 'gz', 60);
console.log('C. 切回广州:', c2);
const okA = a && b && c2;
console.log('checks:', JSON.stringify({
  chip: okA && a.chip === '⇄ 佛山' && b.chip === '⇄ 广州',
  date: okA && b.y === a.y && b.m === a.m && b.d === a.d && c2.y === a.y,
  funds: okA && b.funds !== a.funds && c2.funds === a.funds,
  twinState: okA && b.twinOf === 'gz' && b.twinState && c2.twinOf === 'fs' && c2.twinState,
  stations: okA && c2.stations === a.stations
}));
console.log('errs:', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
