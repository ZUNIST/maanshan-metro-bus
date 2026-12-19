// 浏览器冒烟：单文件版京阪神 — 公司归属图层按线路多选 + 私铁收购弹窗。
import { spawn } from 'node:child_process';
const FILE = 'file:///C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/城市与地铁-v5.31.html';
const OUT = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/_v531-linefilter.jpg';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--allow-file-access-from-files', '--remote-debugging-port=9341',
  '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cpro531', 'about:blank'], { stdio: 'ignore' });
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
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try { const l = await (await fetch('http://127.0.0.1:9341/json')).json(); target = l.find(t => t.type === 'page'); } catch {}
  }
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
  for (let i = 0; i < 50; i++) {
    await sleep(700);
    const r = await evaluate('(function(){if(!window.CM||!CM.newGame)return "no";try{CM.newGame({map:"os",mode:"free"});return "started"}catch(e){return "err:"+e.message}})()');
    if (r.value === 'started') break;
  }
  await sleep(2500);
  const r = await evaluate(`(function(){
    return JSON.stringify({app:!!document.getElementById('app'), version:CM.CFG&&CM.CFG.APP_VERSION, news:CM.NEWS&&CM.NEWS[0]&&CM.NEWS[0].v});
  })()`);
  console.log('启动状态', r.value);
  // 关掉开局简报：点「开始规划」（brief-screen 的主按钮），多试几次避开异步覆盖
  let start = { value: 'no-start-btn' };
  for (let i = 0; i < 6; i++) {
    start = await evaluate(`(function(){
      const b=document.querySelector('.brief-screen .btn.primary')||[...document.querySelectorAll('button')].find(x=>x.textContent.indexOf('开始规划')>=0||x.textContent.indexOf('开始建造')>=0);
      if(b){b.click();return 'started-game';} return 'no-start-btn';
    })()`);
    if (start.value === 'started-game') break;
    await sleep(400);
  }
  console.log('开局', start.value);
  await sleep(1200);
  // 直接用 UI 实例切到公司归属图层（跳过 DOM 选择器歧义）
  const step2 = await evaluate(`(function(){
    if(!window.CM||!CM.ui) return 'no-ui';
    CM.ui.closeScreen();
    CM.ui.setLayer('co');
    CM.ui.toggleLayerPanel(true);
    return 'co-layer='+CM.ui.layer;
  })()`);
  console.log('公司图层', step2.value);
  await sleep(600);
  const legend = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co');
    if(!c) return 'no-lgco';
    const rows=c.querySelectorAll(':scope > .li');
    const hasLineBtn=[...rows].some(r=>[...r.querySelectorAll('button')].some(b=>b.textContent==='线'));
    return 'rows='+rows.length+' hasLineBtn='+hasLineBtn;
  })()`);
  console.log('公司图例', legend.value);
  // 展开第一家私铁（阪急）的线路
  const step3 = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co'); if(!c) return 'no-lgco';
    const rows=[...c.querySelectorAll(':scope > .li')];
    for(const r of rows){ if(r.textContent.indexOf('阪急')>=0){ const b=r.querySelector('button'); if(b){b.click();return 'expanded '+r.textContent.slice(0,12);} } }
    return 'no-hankyu';
  })()`);
  console.log('展开阪急', step3.value);
  await sleep(400);
  const sub = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co'); if(!c) return 'no';
    const items=[...c.querySelectorAll('.li')].filter(r=>r.textContent.indexOf('阪急')>=0||r.textContent.indexOf('线')>=0);
    const lines=[...c.querySelectorAll('.nm')].map(n=>n.textContent).filter(t=>t.indexOf('阪急')===0);
    return 'hankyuLines='+lines.length+' '+lines.slice(0,3).join(',');
  })()`);
  console.log('线路清单', sub.value);
  // 勾选第一条
  const step4 = await evaluate(`(function(){
    const c=document.querySelector('.legend .lg-co'); if(!c) return 'no';
    // 展开的子列表是公司行之后的那个 div，里面的 .li 才是线路项
    const rows=[...c.children];
    let sub=null;
    for(let i=0;i<rows.length;i++){ if(rows[i].textContent.indexOf('阪急电铁')>=0 && rows[i].querySelector('button')){ sub=rows[i+1]; break; } }
    if(!sub) return 'no-sub';
    const items=[...sub.querySelectorAll('.li')];
    if(!items.length) return 'empty-sub';
    items[0].click(); return 'clicked-line '+items[0].textContent.trim().slice(0,16);
  })()`);
  console.log('勾选线路', step4.value);
  await sleep(400);
  const sel = await evaluate(`(function(){
    // 从渲染器读 lineSel（通过公司归属过滤状态间接验证：legend 应出现清除按钮）
    const bx=[...document.querySelectorAll('button')].find(b=>b.textContent.indexOf('清除线路筛选')>=0);
    return bx?('clearBtn='+bx.textContent):'no-clear-btn';
  })()`);
  console.log('筛选状态', sel.value);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(OUT, Buffer.from(shot.data, 'base64'));
  console.log('截图', OUT);
  console.log('错误日志', logs.length ? logs.slice(0, 10).join(' | ') : '无');
} catch (e) {
  console.error('FAIL', e.message);
} finally {
  try { ws && ws.close(); } catch {}
  child.kill();
}
