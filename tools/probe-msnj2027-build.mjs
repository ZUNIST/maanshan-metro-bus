// 浏览器诊断：msmj2027 建站/延长是否被拦截
import { spawn } from 'node:child_process';
const FILE = 'file:///C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/城市与地铁-v5.32.html';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--allow-file-access-from-files', '--remote-debugging-port=9347',
  '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cpro531b', 'about:blank'], { stdio: 'ignore' });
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
  for (let i = 0; i < 60 && !target; i++) { await sleep(500); try { const l = await (await fetch('http://127.0.0.1:9347/json')).json(); target = l.find(t => t.type === 'page'); } catch {} }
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
  for (let i = 0; i < 6; i++) {
    const s = await evaluate(`(function(){const b=document.querySelector('.brief-screen .btn.primary')||[...document.querySelectorAll('button')].find(x=>x.textContent.indexOf('开始规划')>=0);if(b){b.click();return 'ok'}return 'no'})()`);
    if (s.value === 'ok') break; await sleep(400);
  }
  await sleep(1500);
  const r = await evaluate(`(function(){
    const ui=CM.ui, T=ui.tools, g=T.game();
    if(!g) return 'no-game';
    const toasts=[]; const ot=ui.toast; ui.toast=function(m,k){toasts.push((k||'')+':'+m); return ot.apply(this,arguments);};
    const dn=()=>{try{return Object.keys((g.draft&&g.draft.net||g.net).stations).length}catch(e){return -1}};const dn0=dn();
    const n0=Object.keys(g.net.stations).length, l0=Object.keys(g.net.lines).length;
    T.setTool('station');
    // 在南京主城空地（珠江路附近）建站
    T.chain=null; T.bends=[];
    T.lineClick({x:366,y:290}, null, null, false, false);
    const n1=Object.keys(g.net.stations).length;
    // 再尝试连一条新线到另一个点
    T.lineClick({x:368,y:290}, null, null, false, false);
    const n2=Object.keys(g.net.stations).length, l1=Object.keys(g.net.lines).length; const dn2=dn(); const draftCh=g.draft&&g.draft.changed; const dlen=g.draft&&g.draft.net?Object.keys(g.draft.net.lines).length:-1;
    // 尝试在既有 1 号线车站上延长
    T.setTool('line'); T.chain=null; T.bends=[]; T.lineChoice='new';
    const l1id=Object.values(g.net.lines).find(l=>l.name==='南京地铁1号线');
    T.lineChoice='new';
    // 直接测 checkOwnerBlock
    const blk = l1id ? T.checkOwnerBlock(l1id.id) : 'no-line';
    const priv = CM.Private && CM.Private.planOrg ? !!CM.Private.planOrg(g) : null;
    return JSON.stringify({stations:[n0,n1,n2],lines:[l0,l1],draftStations:[dn0,dn2],draftLines:dlen,draftCh:!!draftCh,toasts,blk,priv,ownerId:l1id&&l1id.coId,companies:g.companies.map(c=>c.name+'/'+c.kind),privEnabled:CM.Private&&CM.Private.enabled?CM.Private.enabled(g):null,sites:JSON.stringify([T.siteCheck({x:366,y:290}),T.siteCheck({x:368,y:290})])});
  })()`);
  console.log('实测', r.value || r.error);
  const blk = await evaluate(`(function(){const ui=CM.ui,g=ui.g&&ui.g();return JSON.stringify({blocking:ui.blocking&&ui.blocking(),pending:g&&g.pending,jumping:g&&g.jumping,screenHidden:ui.screen&&ui.screen.classList.contains('hidden'),statsHidden:ui.statsEl&&ui.statsEl.classList.contains('hidden'),vo:!!ui.voApp,ops:!!ui.opsApp,netmap:!!(CM.NetMap&&CM.NetMap.isOpen&&CM.NetMap.isOpen()),speed:g&&g.speed,simPending:!!(g&&g.simPending),tut:g&&g.tutorial,draft:!!(g&&g.draft)});})()`);
  console.log('blocking分项', blk.value);
  // 真实鼠标点击：先切建站工具，再点画面中央偏左
  const toolRes = await evaluate(`(function(){const ui=CM.ui;ui.tools.setTool('station');return ui.tools.tool;})()`);
  console.log('tool', toolRes.value);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 500, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 500, button: 'left', clickCount: 1 });
  await sleep(600);
  const after = await evaluate(`(function(){const ui=CM.ui,g=ui.tools.game();const dn=(g.draft&&g.draft.net||g.net);return JSON.stringify({stations:Object.keys(dn.stations).length,hasDraft:!!g.draft,toast:[...document.querySelectorAll('#toasts>*')].map(x=>x.textContent.slice(0,60)).slice(-4),chain:ui.tools.chain,sel:ui.selection&&ui.selection.kind});})()`);
  console.log('真实点击后', after.value);
  console.log('错误数', logs.length, logs.slice(0, 4).join(' | '));
} catch (e) { console.error('PROBE FAIL', e.message); }
finally { if (ws) ws.close(); child.kill(); process.exit(0); }
