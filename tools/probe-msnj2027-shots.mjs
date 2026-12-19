// 浏览器视觉核验：msmj2027 关键视角截图（南京主城 / 竹山路 / 滁州 / 马鞍山·巢马）
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
const FILE = 'file:///C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/城市与地铁-v5.32.html';
const OUT = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--allow-file-access-from-files', '--remote-debugging-port=9349',
  '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cpro532s', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pending = new Map();
const send = (method, params) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return { error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return { value: r.result.value };
};
try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) { await sleep(500); try { const l = await (await fetch('http://127.0.0.1:9349/json')).json(); target = l.find(t => t.type === 'page'); } catch {} }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const logs = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('console.error: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
    if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + ((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text));
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: FILE });
  for (let i = 0; i < 60; i++) { await sleep(700); const r = await evaluate('(function(){if(!window.CM||!CM.newGame)return "no";try{CM.newGame({map:"msnj2027",mode:"free"});return "started"}catch(e){return "err:"+e.message}})()'); if (r.value === 'started') break; }
  await sleep(2500);
  for (let i = 0; i < 6; i++) { const s = await evaluate(`(function(){const b=document.querySelector('.brief-screen .btn.primary')||[...document.querySelectorAll('button')].find(x=>x.textContent.indexOf('开始规划')>=0);if(b){b.click();return 'ok'}return 'no'})()`); if (s.value === 'ok') break; await sleep(400); }
  await sleep(1500);
  // 隐藏右侧任务面板（如果有）以便视野开阔
  await evaluate(`(function(){try{CM.ui.closePanel&&CM.ui.closePanel();}catch(e){} return 1;})()`);
  const shots = [
    ['_v532-msnj-nanjing.jpg', 360, 262, 13.2],
    ['_v532-msnj-zhushanlu.jpg', 380, 303, 15.5],
    ['_v532-msnj-chuzhou.jpg', 188, 150, 13.0],
    ['_v532-msnj-maanshan.jpg', 258, 432, 12.5],
  ];
  for (const [name, x, y, z] of shots) {
    await evaluate(`(function(){CM.R.flyTo(${x}, ${y}, ${z}); return 1;})()`);
    await sleep(1300);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    await writeFile(OUT + name, Buffer.from(shot.data, 'base64'));
    console.log('shot', name);
  }
  console.log('错误数', logs.length, logs.slice(0, 4).join(' | '));
} catch (e) { console.error('PROBE FAIL', e.message); }
finally { if (ws) ws.close(); child.kill(); process.exit(0); }
