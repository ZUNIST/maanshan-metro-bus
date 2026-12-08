// 芜湖图检查：人口/岗位、片区匹配、截图
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUT] = process.argv;
const port = 9601;
const child = spawn(CHROME, ['--headless=new', '--window-size=1600,1000', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9601', 'about:blank'], { stdio: 'ignore' });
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
await sleep(11000);
console.log('maps:', await ev("(function(){ return JSON.stringify({ n: Object.keys(CM.MAPS).length, wu: !!CM.MAPS.wu, w: CM.MAPS.wu && CM.MAPS.wu.cfg.W, h: CM.MAPS.wu && CM.MAPS.wu.cfg.H }); })()"));
console.log('start:', await ev("(async function(){ try{ await CM.loadGeo('wu'); CM.newGame({map:'wu',mode:'challenge'}); return 'ok'; }catch(e){ return 'ERR '+e.message } })()"));
for (let i = 0; i < 60; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(3000);
console.log('screen:', await ev("(function(){ return (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,300); })()"));
console.log('screen:', await ev("(function(){ return (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,300); })()"));
console.log('totals:', await ev("(function(){ var g=CM.game, t=g.city.totals(); var empty=[]; for (var k=0;k<g.city.regions.length;k++){ if(!g.city.regions[k].id) continue; } return JSON.stringify({ pop: Math.round(t.pop), jobs: Math.round(t.jobs), regions: g.city.regions.length, built: +g.city.roadsBuilt.reduce?0:0 }); })()"));
console.log('regions:', await ev("(function(){ var g=CM.game, W=g.city.W, H=g.city.H, cnt={}; for (var c=0;c<W*H;c++){ var k=g.city.region[c]; if(k<0) continue; var rg=g.city.regions[k]; cnt[rg.id]=(cnt[rg.id]||0)+1; } return JSON.stringify(Object.entries(cnt).sort(function(a,b){return b[1]-a[1];}).slice(0,14)); })()"));
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} var R=CM.R; R.cam.cx=283; R.cam.cy=88; R.cam.zoom=30; R.cam.tz=30; R.cam.tz=30; return 1 })()');
await sleep(4000);
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
await fs.writeFile(OUT, Buffer.from(shot.data, 'base64'));
console.log('errs:', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
