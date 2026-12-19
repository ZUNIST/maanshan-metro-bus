// 浏览器冒烟：单文件版 msmj2027 — 线路进网、公司图层按线路多选、私铁收购切换。
import { spawn } from 'node:child_process';
const FILE = 'file:///C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/城市与地铁-v5.32.html';
const OUT = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/_v532-msnj2027.jpg';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--allow-file-access-from-files', '--remote-debugging-port=9343',
  '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cpro532', 'about:blank'], { stdio: 'ignore' });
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
  for (let i = 0; i < 60 && !target; i++) { await sleep(500); try { const l = await (await fetch('http://127.0.0.1:9343/json')).json(); target = l.find(t => t.type === 'page'); } catch {} }
  if (!target) throw new Error('CDP 未就绪');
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
  for (let i = 0; i < 60; i++) {
    await sleep(700);
    const r = await evaluate('(function(){if(!window.CM||!CM.newGame)return "no";try{CM.newGame({map:"msnj2027",mode:"free"});return "started"}catch(e){return "err:"+e.message}})()');
    if (r.value === 'started') break;
  }
  await sleep(3000);
  const info = await evaluate(`(function(){
    const g=CM.getGame&&CM.getGame();
    return JSON.stringify({version:CM.CFG&&CM.CFG.APP_VERSION,news:CM.NEWS&&CM.NEWS[0]&&CM.NEWS[0].v,
      lines:g?Object.keys(g.net.lines).length:-1,companies:g?g.companies.map(c=>c.name+'/'+c.kind):[]});
  })()`);
  console.log('启动', info.value);
  let start = { value: 'no' };
  for (let i = 0; i < 6; i++) {
    start = await evaluate(`(function(){const b=document.querySelector('.brief-screen .btn.primary')||[...document.querySelectorAll('button')].find(x=>x.textContent.indexOf('开始规划')>=0);if(b){b.click();return 'started'}return 'no'})()`);
    if (start.value === 'started') break; await sleep(400);
  }
  console.log('简报', start.value);
  await sleep(1200);
  const co = await evaluate(`(function(){if(!CM.ui)return 'no-ui';CM.ui.closeScreen();CM.ui.setLayer('co');CM.ui.toggleLayerPanel(true);return 'co-layer='+CM.ui.layer})()`);
  console.log('公司图层', co.value);
  await sleep(600);
  const legend = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co');if(!c)return 'no-lgco';
    const rows=[...c.querySelectorAll(':scope > .li')].map(r=>r.textContent.trim().slice(0,20));
    return JSON.stringify(rows);
  })()`);
  console.log('公司清单', legend.value);
  // 展开「宁马轨道」并勾选「宁马线」
  const pick = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co');if(!c)return 'no';
    const rows=[...c.querySelectorAll(':scope > .li')];
    const nm=rows.find(r=>r.textContent.indexOf('宁马轨道')>=0);if(!nm)return 'no-ningma';
    const exp=nm.querySelector('.mini-btn,.exp,[data-tip*="线路"],button');if(exp){exp.click();return 'expanded'}return 'no-exp';
  })()`);
  console.log('展开', pick.value);
  await sleep(500);
  const chk = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co');if(!c)return 'no';
    // 展开后线路子项：文本恰为「宁马线」或以其开头，且不是公司行（公司行含「宁马轨道」）
    const all=[...c.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim()==='宁马线');
    if(!all.length)return 'no-nm-line';
    let el=all[0];
    while(el&&el!==c&&el.tagName!=='DIV'&&el.tagName!=='LABEL')el=el.parentElement;
    (el||all[0]).click();
    const R=CM.ui.R;return JSON.stringify({lineSel:R.lineSel?[...R.lineSel]:[],sig:R.coSig&&R.coSig()});
  })()`);
  console.log('勾选宁马线', chk.value);
  await sleep(800);
  // 私铁收购弹窗：政府模式延长宁马线 → 应有「一键收购本线」
  const buy = await evaluate(`(function(){
    const g=CM.getGame&&CM.getGame();if(!g)return 'no-game';
    // 直接检查弹窗接口存在（tools.js checkOwnerBlock 的 extra 按钮能力）
    const ui=CM.ui;return JSON.stringify({confirmExtra:typeof ui.confirm==='function',privateOrg:!!(CM.Private&&CM.Private.buyoutLine)});
  })()`);
  console.log('收购接口', buy.value);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85, captureBeyondViewport: false });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(OUT, Buffer.from(shot.data, 'base64'));
  console.log('截图', OUT);
  console.log('错误数', logs.length, logs.slice(0, 5).join(' | '));
} catch (e) { console.error('PROBE FAIL', e.message); }
finally { if (ws) ws.close(); child.kill(); }
