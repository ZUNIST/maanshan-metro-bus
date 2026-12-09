// 累计耗时剖析：包装 City/Model/Geo 的方法，输出每个函数的总耗时（ms）与调用次数
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP] = process.argv;
const port = 9541 + Math.floor(Math.random() * 40);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9541-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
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
console.log('install:', await ev(`(function(){
  window.__acc = [];
  window.__p = function (obj, tag) {
    if (!obj) return 0;
    var n = 0;
    Object.getOwnPropertyNames(obj).forEach(function (k) {
      var f = obj[k];
      if (typeof f !== 'function' || k === 'constructor') return;
      try {
        obj[k] = function () {
          var t = performance.now(), r = f.apply(this, arguments), d = performance.now() - t;
          window.__acc.push([tag + '.' + k, d]);
          return r;
        };
        n++;
      } catch (e) {}
    });
    return n;
  };
  __p(CM.City && CM.City.prototype, 'City');
  __p(CM.Model && CM.Model.prototype, 'Model');
  __p(CM.Geo, 'Geo');
  __p(CM.Fac && CM.Fac, 'Fac');
  __p(CM.Tasks && CM.Tasks.prototype, 'Tasks');
  __p(CM.Macro, 'Macro');
  __p(CM.BgNet, 'BgNet');
  __p(CM.Eras, 'Eras');
  __p(CM.Milestones, 'Milestones');
  __p(CM.Renderer && CM.Renderer.prototype, 'R');
  __p(CM.Save, 'Save');
  __p(CM.TrafficCache, 'TCache');
  window.__st = []; window.__t0 = performance.now();
  var old = CM.loadProgress;
  CM.loadProgress = function (p, label) { __st.push([Math.round(performance.now() - __t0), Math.round(p * 100), label]); return old.apply(CM, arguments); };
  return 'ok';
})()`));
await ev(`(function(){ window.__acc.length = 0; window.__st.length = 0; window.__t0 = performance.now(); try { CM.newGame({map:'${MAP}',mode:'challenge'}); } catch(e) { return String(e); } return 1 })()`);
for (let i = 0; i < 150; i++) { await sleep(1000); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
console.log('total', await ev('(function(){ return Math.round(performance.now() - window.__t0); })()'), 'ms');
console.log('stages', await ev('(function(){ return JSON.stringify(window.__st); })()'));
const acc = await ev('(function(){ var m={}; for (var i=0;i<window.__acc.length;i++){ var k=window.__acc[i][0], d=window.__acc[i][1]; var e=m[k]||(m[k]={n:0,t:0,mx:0}); e.n++; e.t+=d; if(d>e.mx)e.mx=d; } var a=Object.keys(m).map(function(k){return [k,m[k]];}); a.sort(function(x,y){return y[1].t-x[1].t;}); return JSON.stringify(a.slice(0,26)); })()');
const rows = JSON.parse(acc);
for (const [k, e] of rows) console.log(String(Math.round(e.t)).padStart(7), 'ms  n=' + String(e.n).padStart(4), 'max=' + String(Math.round(e.mx)).padStart(5), ' ', k);
try { child.kill(); } catch { }
process.exit(0);
