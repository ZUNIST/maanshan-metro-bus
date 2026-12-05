// 浏览器探针（v4.2）：双城账户页 + 保存不再报「邻城数据无效」
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_] = process.argv;
const port = 9501;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9501', 'about:blank'], { stdio: 'ignore' });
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
console.log('start:', await ev("(async function(){ await CM.loadGeo('gz'); CM.newGame({map:'gz',mode:'challenge'}); return 'ok'; })()"));
for (let i = 0; i < 40; i++) { await sleep(2000); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(1500);
console.log('save1:', await ev("(async function(){ try{ var r = await CM.Save.save(CM.game, 'manual', {name:'测'}); return JSON.stringify(r && {ok:r.ok, error:r.error||null}); }catch(e){ return 'ERR '+e.message } })()"));
await sleep(1000);
console.log('fin:', await ev(`(function(){
  try{ CM.ui.openPage('finance','tw',{root:true}); }catch(e){ return 'ERR '+e.message; }
  var box = document.createElement('div'); CM.ui.finTwin(box);
  var t = box.innerText || '';
  return JSON.stringify({ tab: CM.ui.finTab, twin: CM.Twin.on(CM.game), text: t.replace(/\\s+/g,' ').slice(0, 300) });
})()`));
await ev('(function(){ var c=CM.ui.cityChip; if(c) c.click(); return 1 })()');
for (let i = 0; i < 60; i++) { await sleep(2000); const st = await ev('(function(){ return JSON.stringify({m: CM.game && CM.game.mapId, busy: !!(CM.isLoading && CM.isLoading())}); })()'); const o=JSON.parse(st||'{}'); if (o.m === 'fs' && !o.busy) break; }
await sleep(2000);
console.log('in fs, save2:', await ev("(async function(){ try{ var r = await CM.Save.save(CM.game, 'manual', {name:'测2'}); return JSON.stringify(r && {ok:r.ok, error:r.error||null}); }catch(e){ return 'ERR '+e.message } })()"));
console.log('fin2:', await ev(`(function(){
  try{ CM.ui.openPage('finance','tw',{root:true}); }catch(e){ return 'ERR '+e.message; }
  var box = document.createElement('div'); CM.ui.finTwin(box);
  return JSON.stringify({ text: (box.innerText||'').replace(/\\s+/g,' ').slice(0, 300) });
})()`));
console.log('errs:', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
