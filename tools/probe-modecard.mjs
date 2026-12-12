// 轨道制式卡 + 区域经济「按人均」UI 探针。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9910 + Math.floor(Math.random() * 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = 'C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/modecard';
const MAP = process.env.MAP || 'gz';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--remote-debugging-port=' + PORT, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.chromeprof-mc' + PORT, 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return { error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return { value: r.result.value };
};
const shot = async n => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(OUT + '-' + n + '.png', Buffer.from(s.data, 'base64')); console.log('SHOT', n); };
try {
  let t = null;
  for (let i = 0; i < 80 && !t; i++) { await sleep(500); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: process.env.CM_URL || 'http://127.0.0.1:4173/index.html' });
  for (let i = 0; i < 160; i++) { await sleep(500); if ((await ev('!!(window.CM&&CM.newGame)')).value) break; }
  await ev("CM.newGame({map:'" + MAP + "',mode:'free'})");
  for (let i = 0; i < 200; i++) { await sleep(500); if ((await ev('!!(window.CM&&CM.game&&CM.game.city)')).value) break; }
  await sleep(1200);
  await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>/开始规划|开始游戏/.test(x.textContent));if(b)b.click();})()");
  await sleep(7000);
  console.log('SYS', JSON.stringify((await ev("JSON.stringify(CM.ui.modeSystems())")).value));

  // 打开图层 → 点「轨道制式」按钮
  await ev("CM.ui.toggleLayerPanel(true)");
  await sleep(900);
  await shot('0-panel');
  const r1 = await ev("(function(){var b=[...document.querySelectorAll('#layerPanel .lp-btn')].find(x=>/轨道制式/.test(x.getAttribute('data-tip')||''));if(!b)return 'no-btn';b.click();return 'ok';})()");
  console.log('OPEN-CARD', JSON.stringify(r1));
  await sleep(1200);
  await shot('1-card');
  console.log('CARD', JSON.stringify((await ev("(function(){var c=document.getElementById('modeCard');if(!c)return 'none';return {hidden:c.classList.contains('hidden'),title:(c.querySelector('.mc-title b')||{}).textContent,btns:[...c.querySelectorAll('.seg-ctl button')].map(b=>b.textContent),h:c.getBoundingClientRect().height,top:c.getBoundingClientRect().top};})()")).value));

  // 选第二个制式（第一个是「全部」）
  const r2 = await ev("(function(){var c=document.getElementById('modeCard');var bs=[...c.querySelectorAll('.seg-ctl')][0].querySelectorAll('button');if(bs.length<2)return 'only-all';bs[1].click();return bs[1].textContent;})()");
  console.log('PICK', JSON.stringify(r2));
  await sleep(2000);
  await shot('2-filtered');
  console.log('FILTER', JSON.stringify((await ev("JSON.stringify({filter:CM.ui.modeFilter, other:CM.ui.R.modeOtherSt, legendHidden:CM.ui.legendCard.classList.contains('hidden'), legendTop:CM.ui.legendCard.style.top})")).value));

  // 区域经济图层 + 按人均
  await ev("CM.ui.setLayer('econ')");
  await sleep(1500);
  const r3 = await ev("(function(){var b=[...document.querySelectorAll('#legendCard button')].find(x=>/按人均/.test(x.textContent));if(!b)return 'no-btn';b.click();return 'ok';})()");
  console.log('PC', JSON.stringify(r3));
  await sleep(2200);
  await shot('3-percap');
  console.log('LEGEND', JSON.stringify((await ev("(function(){var c=document.getElementById('legendCard');return {econK:CM.ui.R.layerOpt.econK, items:[...c.querySelectorAll('.legend .li')].slice(0,6).map(x=>x.textContent), top:c.style.top};})()")).value));
  console.log('OK');
} catch (e) { console.log('FAIL', e.message); }
finally { try { child.kill(); } catch { } }
