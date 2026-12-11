// 缩放 CPU 采样剖析：用 CDP Profiler 采集连续缩放期间的自耗时热点
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP, MODE] = process.argv;
const port = 9400 + Math.floor(Math.random() * 60);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/.cpp-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(12000);
await ev(`(function(){ return (async function(){ await CM.loadGeo('${MAP}'); CM.useMap('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 1; })(); })()`);
for (let i = 0; i < 300; i++) { await sleep(400); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(4000);
if (MODE === 'nolabel') await ev('(function(){ CM.R.labelsOn=false; CM.R.mapLabelsOn=false; return 1 })()');
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 200 });
await send('Profiler.start');
const step = 1.12;
for (let i = 0; i < 10; i++) { await ev('(function(){ CM.R.zoomAt(CM.R.w/2, CM.R.h/2, ' + step + '); return 1 })()'); await sleep(100); }
await sleep(1000);
for (let i = 0; i < 10; i++) { await ev('(function(){ CM.R.zoomAt(CM.R.w/2, CM.R.h/2, ' + (1 / step) + '); return 1 })()'); await sleep(100); }
await sleep(1500);
const prof = await send('Profiler.stop');
const p = prof.profile;
const byId = new Map(); for (const n of p.nodes) byId.set(n.id, n);
const self = new Map();
// timeDeltas 与 samples 对齐
for (let i = 0; i < p.samples.length; i++) {
  const dt = p.timeDeltas[i] || 0; if (dt <= 0) continue;
  const idn = p.samples[i]; const n = byId.get(idn); if (!n) continue;
  const cf = n.callFrame; const key = (cf.functionName || '(anon)') + ' @' + (cf.url || '').split('/').pop() + ':' + (cf.lineNumber + 1);
  self.set(key, (self.get(key) || 0) + dt);
}
const arr = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28).map(([k, v]) => [k, Math.round(v / 1000)]);
console.log(JSON.stringify(arr, null, 0));
// 原生 canvas 调用的直接调用者（父节点 → 该原生节点）
const parent = new Map();
for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
for (const target of ['stroke', 'drawImage', 'setTransform', 'fill']) {
  const agg = new Map();
  for (let i = 0; i < p.samples.length; i++) {
    const n = byId.get(p.samples[i]); if (!n) continue;
    if ((n.callFrame.functionName || '') !== target) continue;
    const dt = p.timeDeltas[i] || 0; if (dt <= 0) continue;
    let pid = parent.get(n.id), label = '(root)';
    for (let g = 0; g < 3 && pid; g++) {
      const pn = byId.get(pid); if (!pn) break;
      const cf = pn.callFrame;
      if (cf.functionName && cf.functionName !== target) { label = cf.functionName + ':' + (cf.lineNumber + 1); break; }
      pid = parent.get(pid);
    }
    agg.set(label, (agg.get(label) || 0) + dt);
  }
  const top = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, Math.round(v / 1000)]);
  console.log(target + ' by caller:', JSON.stringify(top));
}
try { child.kill(); } catch { }
process.exit(0);
