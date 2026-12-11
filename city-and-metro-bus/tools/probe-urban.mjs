// 建成区诊断：统计每张图「城区」格数（人口+岗位超过城区门槛），以及各县市、重点镇附近的建成区面积
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9900 + Math.floor(Math.random() * 40);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1200,800',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/.cpum-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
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
const r = await ev(`(function(){
  var C = CM.game.city, W = C.W, H = C.H, N = W * H, cell = C.CELL_M || CM.CFG.CELL_M, km2 = (cell/1000)*(cell/1000);
  var urban = 0, popU = 0, isU = function (c) { return C.urbanYear[c] > 0; };
  for (var c = 0; c < N; c++) { if (isU(c)) { urban++; popU += C.pop[c] + C.jobs[c]; } }
  var G = CM.MAPS['${MAP}'].geo, P = G.proj;
  var ll = function (lat, lon) { var w = CM.U.gcj2wgs(lat, lon); return [(w[1]-P.lon0)*P.kx, (P.lat0-w[0])*P.ky]; };
  var pts = [['滁州主城',32.3000,118.3200,9],['明光',32.7840,118.0128,6],['天长',32.6692,118.9994,6],['来安',32.4542,118.4311,6],
    ['全椒',32.0727,118.2737,6],['定远',32.5236,117.7128,6],['凤阳',32.8736,117.5549,6],['乌衣',32.2005,118.4260,4],['汊河',32.2231,118.5938,4],
    ['苏滁',32.2580,118.3960,5],['高铁站',32.1997,118.3217,4],['水口',32.3265,118.4712,3]];
  var out = pts.map(function (p) {
    var q = ll(p[1], p[2]), rad = p[3] / 0.25, n = 0, pop = 0;
    for (var y = Math.max(0, Math.floor(q[1]-rad)); y <= Math.min(H-1, Math.ceil(q[1]+rad)); y++)
      for (var x = Math.max(0, Math.floor(q[0]-rad)); x <= Math.min(W-1, Math.ceil(q[0]+rad)); x++) {
        if (Math.hypot(x+0.5-q[0], y+0.5-q[1]) > rad) continue;
        var c2 = y*W+x; if (isU(c2)) { n++; pop += C.pop[c2] + C.jobs[c2]; }
      }
    return [p[0], +(n*km2).toFixed(1), Math.round(pop)];
  });
  return JSON.stringify({ totalUrbanKm2: +(urban*km2).toFixed(1), totalPopJobs: Math.round(popU), grid: [W, H], areas: out });
})()`);
console.log(MAP, r);
try { child.kill(); } catch { } process.exit(0);
