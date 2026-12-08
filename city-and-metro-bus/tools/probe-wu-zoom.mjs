import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUT, ZOOM, LAT, LON] = process.argv;
const port = 9611;
const child = spawn(CHROME, ['--headless=new', '--window-size=1600,1000', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9611', 'about:blank'], { stdio: 'ignore' });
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
// 把镜头对准芜湖站（lon 118.383 / lat 31.352）
console.log('center:', await ev(`(function(){
  CM.ui.closeScreen && CM.ui.closeScreen();
  var lab = CM.game.city.districtLabels || [], nm = '${LAT || '赭山街道'}';
  var hit = lab.filter(function (d) { return d[0] === nm; })[0];
  if (!hit) return 'no label ' + nm;
  CM.R.cam.cx = hit[1]; CM.R.cam.cy = hit[2]; CM.R.cam.zoom = ${ZOOM}; CM.R.cam.tz = ${ZOOM}; CM.R.cam.anchor = null; CM.R.cam.fly = null;
  return JSON.stringify({ at: nm, x: Math.round(hit[1]), y: Math.round(hit[2]) });
})()`));
await sleep(5000);
console.log('zoomstate:', await ev("(function(){ var R=CM.R, c=CM.game.city; var d=(c.districtLabels||[]).filter(function(x){return x[0]==='沈巷镇';})[0]; return JSON.stringify({ z: R.z, camZoom: R.cam.zoom, n: (c.districtLabels||[]).length, shenxiang: d||null, view: [Math.round(R.cam.cx), Math.round(R.cam.cy)] }); })()"));
console.log('zoomstate:', await ev("(function(){ var R=CM.R, c=CM.game.city; var d=(c.districtLabels||[]).filter(function(x){return x[0]==='沈巷镇';})[0]; return JSON.stringify({ z: R.z, camZoom: R.cam.zoom, n: (c.districtLabels||[]).length, shenxiang: d||null, view: [Math.round(R.cam.cx), Math.round(R.cam.cy)] }); })()"));
console.log('geo:', await ev("(function(){ var G=CM.Geo; return JSON.stringify({ rail: (G.rail||[]).length, parks: (G.parks||[]).length, woods: (G.woods||[]).length, roads: (G.roads||[]).length }); })()"));
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
await fs.writeFile(OUT, Buffer.from(shot.data, 'base64'));
try { child.kill(); } catch { }
process.exit(0);
