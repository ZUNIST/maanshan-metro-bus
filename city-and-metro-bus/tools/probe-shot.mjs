// 截图探针：打开地图并把镜头放到指定经纬度与缩放级别，用于目视核对建成区范围
// 用法：node tools/probe-shot.mjs <url> <outDir> <map> [lat] [lon] [zoom]
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUTDIR, MAP, LAT, LON, ZOOM] = process.argv;
const port = 9960 + Math.floor(Math.random() * 30);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,880',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/.cpshot-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 400); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(11000);
await ev(`(function(){ return (async function(){ await CM.loadGeo('${MAP}'); CM.useMap('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 1; })(); })()`);
for (let i = 0; i < 400; i++) { await sleep(300); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(1500);
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
if (LAT && LON) {
  await ev(`(function(){ var G=CM.MAPS['${MAP}'].geo, P=G.proj, w=CM.U.gcj2wgs(${LAT},${LON});
    var x=(w[1]-P.lon0)*P.kx, y=(P.lat0-w[0])*P.ky;
    CM.R.cam.cx=x; CM.R.cam.cy=y; CM.R.cam.zoom=${ZOOM || 22}; CM.R.cam.tz=${ZOOM || 22}; CM.R.cam.t=0; CM.R.cam.view=0;
    CM.R.displayedLevel=null; CM.R.requestedLevel=0; CM.R.warm(2500);
    return JSON.stringify({x:x,y:y}); })()`);
}
await sleep(6000);
await fs.mkdir(OUTDIR, { recursive: true });
const shot = await send('Page.captureScreenshot', { format: 'png' });
const file = OUTDIR + '/shot-' + MAP + (LAT ? '-' + Math.round(LAT * 100) : '') + '.png';
await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
console.log('saved', file);
try { child.kill(); } catch { }
process.exit(0);
