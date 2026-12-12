// 区域经济「按人均」放大截图：确认地图上区县标注出现「第 N 名」。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9950 + Math.floor(Math.random() * 8);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--remote-debugging-port=' + PORT, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.chromeprof-pc' + PORT, 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return { error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return { value: r.result.value };
};
try {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { await sleep(500); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: process.env.CM_URL || 'http://127.0.0.1:4173/index.html' });
  for (let i = 0; i < 160; i++) { await sleep(500); if ((await ev('!!(window.CM&&CM.newGame)')).value) break; }
  await ev("CM.newGame({map:'ms30',mode:'free'})");
  for (let i = 0; i < 200; i++) { await sleep(500); if ((await ev('!!(window.CM&&CM.game&&CM.game.city)')).value) break; }
  await sleep(1000);
  await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>/开始规划|开始游戏/.test(x.textContent));if(b)b.click();})()");
  await sleep(6000);
  await ev("CM.ui.toggleModeCard(false)");
  await ev("CM.ui.setLayer('econ')"); await sleep(600);
  await ev("CM.ui.R.layerOpt.econK='pc';CM.ui.renderDock()"); await sleep(1200);
  await ev("CM.ui.flyTo(268,200,16)"); await sleep(2500);
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/percap-zoom.png', Buffer.from(s.data, 'base64'));
  console.log('SHOT');
} catch (e) { console.log('FAIL', e.message); }
finally { try { child.kill(); } catch { } }
