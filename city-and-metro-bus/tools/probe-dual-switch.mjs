// 浏览器探针：双城顶栏按钮与切换
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9481;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9481', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || 'exc').slice(0, 160)); });
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(9000);
console.log('start:', await ev(`(async function(){ try{ await CM.loadGeo('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 'ok'; }catch(e){ return 'ERR '+e.message } })()`));
// 等到这一局真正建好（大图首算较慢）
for (let i = 0; i < 60; i++) { await sleep(2000); const ok = await ev('(function(){ return !!(CM.game && CM.game.econ); })()'); if (ok === true) break; }
await sleep(2000);
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
await sleep(2500);
console.log('chip:', await ev(`(function(){
  var c = CM.ui.cityChip; if (!c) return 'no chip';
  return JSON.stringify({ hidden: c.classList.contains('hidden'), text: c.textContent.trim(), tip: c.getAttribute('data-tip') });
})()`));
console.log('before:', await ev(`(function(){ var g=CM.game; return JSON.stringify({ active: g.econ.cityAccounts && g.econ.cityAccounts.active, cam: [Math.round(CM.R.cam.cx), Math.round(CM.R.cam.cy)] }); })()`));
await ev('(function(){ CM.ui.cityChip.click(); return 1 })()');
await sleep(3000);
console.log('after:', await ev(`(function(){ var g=CM.game; return JSON.stringify({ active: g.econ.cityAccounts && g.econ.cityAccounts.active, cam: [Math.round(CM.R.cam.cx), Math.round(CM.R.cam.cy)], chip: CM.ui.cityChip.textContent.trim() }); })()`));
await ev('(function(){ try{ CM.ui.cityChip.click(); }catch(e){} return 1 })()');
await sleep(2500);
console.log('back:', await ev(`(function(){ var g=CM.game; return JSON.stringify({ active: g.econ.cityAccounts && g.econ.cityAccounts.active, chip: CM.ui.cityChip.textContent.trim() }); })()`));
console.log('errs:', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
