// 对照实验：同一窗口下 DPR=2 与 DPR=1 的渲染耗时
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP, W, H] = process.argv;
const port = 9581;
const child = spawn(CHROME, ['--headless=new', '--window-size=' + W + ',' + H, '--force-device-scale-factor=2', '--disable-background-timer-throttling',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9581', 'about:blank'], { stdio: 'ignore' });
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
await sleep(12000);
await ev(`(async function(){ await CM.loadGeo('${MAP}'); CM.newGame({map:'${MAP}',mode:'challenge'}); return 'ok'; })()`);
for (let i = 0; i < 60; i++) { await sleep(1500); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
await sleep(4000);
const measure = async (label) => {
  const st = await ev("(function(){ var R=CM.R; return JSON.stringify({ dpr: R.dpr, px: R.cv.width*R.cv.height, css: R.w+'x'+R.h }); })()");
  await ev(`(function(){ window.__fr=[]; var RP=CM.Renderer.prototype, o=RP.render; if(!RP.__w){ RP.__w=1; RP.render=function(){ var t=performance.now(); var r=o.apply(this,arguments); var d=performance.now()-t; if(d>0.2) window.__fr.push(d); return r; }; } return 1; })()`);
  const drag = await ev(`(function(){ return new Promise(function(res){
    var ts=[], t0=performance.now();
    function f(){ ts.push(performance.now()); if (performance.now()-t0 < 1500) requestAnimationFrame(f); else res(ts); }
    requestAnimationFrame(f);
    var i=0, iv=setInterval(function(){ var c=CM.R.cam; c.cx+=2; c.cy+=1; if(++i>25) clearInterval(iv); }, 50);
  }); })()`);
  const g = []; for (let i = 1; i < drag.length; i++) g.push(drag[i] - drag[i - 1]);
  g.sort((a, b) => a - b);
  const fr = await ev('(function(){ var a=(window.__fr||[]).slice().sort(function(x,y){return x-y}); return JSON.stringify({ n:a.length, p50:a[a.length>>1], p95:a[Math.floor(a.length*0.95)], max:a[a.length-1] }); })()');
  console.log(label, JSON.stringify({ canvas: JSON.parse(st), frames: { n: g.length, p50: +g[g.length>>1].toFixed(1), p95: +g[Math.floor(g.length*0.95)].toFixed(1) }, render: JSON.parse(fr) }));
};
await measure('DPR默认:');
// 强制 1 倍
await ev("(function(){ CM.R.pickDpr = function(){ return 1; }; CM.R.w = 0; CM.R.resize(); return 1 })()");
await sleep(2500);
await measure('DPR=1:');
try { child.kill(); } catch { }
process.exit(0);
