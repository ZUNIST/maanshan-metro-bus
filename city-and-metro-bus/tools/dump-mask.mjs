// 从游戏引擎导出每张图的「市外片区」掩码：0 = 辖区外（passOnly，不能设站），1 = 本图辖区。
// 用它来裁掉辖区外的道路与铁路（加载优化），与游戏里「能不能建设」的判断完全一致。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, LIST_] = process.argv;
const LIST = (LIST_ || 'ms,ms30,hx,mshx,msnj,nj,njall,wu,wu27,wutl,cz').split(',');
const port = 9671 + Math.floor(Math.random() * 40);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1400,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9671-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 400); return r.result ? r.result.value : undefined; };
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(12000);
fs.mkdirSync('tools/masks', { recursive: true });
for (const map of LIST) {
  await ev(`(function(){ try { CM.newGame({map:'${map}',mode:'challenge'}); } catch(e) { return String(e); } return 1 })()`);
  let ok = false;
  for (let i = 0; i < 200; i++) { await sleep(400); if (await ev('(function(){ return !!(CM.game && CM.game.city); })()') === true) { ok = true; break; } }
  if (!ok) { console.log(map, 'FAILED to open'); continue; }
  await sleep(1500);
  const out = await ev(`(function(){
    var C = CM.game.city, W = C.W, H = C.H, R = C.regions, N = W * H;
    var bits = new Uint8Array(Math.ceil(N / 8)), own = 0, pass = 0;
    var passIds = [];
    for (var c = 0; c < N; c++) {
      var rg = R[C.region[c]];
      var isPass = !!(rg && rg.passOnly);
      if (isPass) pass++; else { own++; bits[c >> 3] |= (1 << (c & 7)); }
    }
    for (var k = 0; k < R.length; k++) if (R[k].passOnly) passIds.push(R[k].id);
    var s = ''; for (var i = 0; i < bits.length; i++) s += String.fromCharCode(bits[i]);
    return JSON.stringify({ map: '${map}', w: W, h: H, ownPct: Math.round(1000 * own / N) / 10, passIds: passIds, b64: btoa(s) });
  })()`);
  if (typeof out !== 'string' || out.startsWith('ERR')) { console.log(map, out); continue; }
  const o = JSON.parse(out);
  fs.writeFileSync('tools/masks/' + map + '.json', JSON.stringify(o));
  console.log(o.map.padEnd(6), o.w + 'x' + o.h, 'own', o.ownPct + '%', 'passOnly 片区', o.passIds.length, (o.b64.length / 1024).toFixed(0) + 'KB');
  await ev('(function(){ try { CM.endGame(); } catch(e){} return 1 })()');
  await sleep(1500);
}
try { child.kill(); } catch { }
process.exit(0);
