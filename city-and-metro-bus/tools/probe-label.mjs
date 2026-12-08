import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, ZOOM] = process.argv;
const port = 9621;
const child = spawn(CHROME, ['--headless=new', '--window-size=1600,1000', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9621', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(11000);
await ev("(async function(){ await CM.loadGeo('wu'); CM.newGame({map:'wu',mode:'challenge'}); return 1 })()");
for (let i = 0; i < 60; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(2500);
await ev('(function(){ CM.ui.closeScreen && CM.ui.closeScreen(); return 1 })()');
console.log('zoom range:', await ev("(function(){ var R=CM.R; return JSON.stringify({ z: R.z, min: R.minZ, max: R.maxZ, step: R.step }); })()"));
console.log('set z=' + ZOOM + ':', await ev(`(function(){ var R=CM.R; try{ R.setZoom ? R.setZoom(${ZOOM}, R.w/2, R.h/2) : (R.cam.zoom=${ZOOM}); }catch(e){ return 'ERR '+e.message } return JSON.stringify({ z: R.z, camZoom: R.cam.zoom }); })()`));
await sleep(2500);
console.log('shenxiang place:', await ev("(function(){ var pl=(CM.Geo.places||[]).filter(function(p){return p[0]==='沈巷镇';}); var g=CM.Geo, out={n:pl.length}; if(pl.length){ var p=pl[0], s=CM.R.P(p[1],p[2],0); out.p=[p[1],p[2],p[3]]; out.screen=[Math.round(s.x),Math.round(s.y)]; } out.w=CM.R.w; out.h=CM.R.h; out.cam=[Math.round(CM.R.cam.cx),Math.round(CM.R.cam.cy)]; return JSON.stringify(out); })()"));
console.log('label cfg:', await ev("(function(){ return JSON.stringify({ layer: CM.R.layer, zoom: CM.R.z }); })()"));
try { child.kill(); } catch { }
process.exit(0);
