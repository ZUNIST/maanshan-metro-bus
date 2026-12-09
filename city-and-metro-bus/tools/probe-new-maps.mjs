// 浏览器探针：新移植的地图能否正常开局、出图、无报错
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUTDIR] = process.argv;
const port = 9441, maps = process.argv.slice(4);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9441', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || 'exc');
  return r && r.result ? r.result.value : undefined;
};
let t = null;
for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || 'exc').slice(0, 160)); });
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
await sleep(9000);
console.log('maps:', await ev('(function(){ return (CM.MAP_ORDER||[]).join(","); })()'));
const fs = await import('node:fs/promises');
for (const mid of maps) {
  errs.length = 0;
  const r = await ev(`(function(){
    return (async function(){
      try {
        await CM.loadGeo('${mid}');      // 地理数据现在是按需加载的，开局前先等它到
        if (CM.Twin && CM.Twin.partnerOf) { const p = CM.Twin.partnerOf('${mid}'); if (p) await CM.loadGeo(p); }
        CM.useMap('${mid}');
        CM.newGame({ map:'${mid}', mode:'challenge' });
        return 'ok';
      } catch(e) { return 'ERR ' + e.message; }
    })();
  })()`);
  await sleep(9000);
  await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} try{ CM.R.setView(false); }catch(e){} return 1 })()');
  await sleep(3000);
  const info = await ev(`(function(){ var g=CM.game; if(!g) return 'no game';
    return JSON.stringify({ map:g.mapId, W:g.city.W, H:g.city.H, pop:Math.round(g.city.totals().pop), st:Object.keys(g.net.stations).length, tasks:(g.tasks&&g.tasks.list?g.tasks.list.length:0), ver:CM.CFG.APP_VERSION }); })()`);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  const file = OUTDIR + '/map-' + mid + '.jpg';
  await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
  console.log(mid, 'start:', r, 'info:', info, 'errs:', errs.length ? errs.slice(0, 2) : 0);
}
try { child.kill(); } catch { }
process.exit(0);
