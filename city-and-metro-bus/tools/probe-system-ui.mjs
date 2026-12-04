// 制式注册表 UI 探针（v3.93）：真浏览器开局，检查 CFG.systems / systemOpen / systemTypes / 车型匹配
// 用法：python -m http.server 8124 --directory <project> && node tools/probe-system-ui.mjs
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
const URL_ = process.argv[2] || 'http://127.0.0.1:8124/index.html';
const OUT = process.argv[3] || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/probe-system-ui.jpg';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--remote-debugging-port=9337', '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.chromeprof7', 'about:blank'], { stdio: 'ignore' });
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
    try { const l = await (await fetch('http://127.0.0.1:9337/json')).json(); target = l.find(t => t.type === 'page'); } catch {}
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
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 40; i++) {
    await sleep(700);
    const r = await evaluate('(function(){if(!window.CM||!CM.newGame)return "no";try{CM.newGame({map:"ms",mode:"challenge"});return "started"}catch(e){return "err:"+e.message}})()');
    if (r.value === 'started') break;
  }
  const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    await sleep(1500);
    const r = await evaluate('(function(){var d=document.getElementById("diag");if(!d)return "";var s=d.textContent;if(/建城完成|失败|超时结束/.test(s))return "done";return s})()');
    if (r.value === 'done') break;
  }
  await sleep(7000);
  const info = await evaluate(`(function(){
    var C=CM,M=CM.Metro,F=CM.Fleet,g=CM.game,out={};
    out.map=CM.mapId; out.year=g&&g.clock.y;
    out.systems=Object.keys(C.CFG.systems||{});
    out.list=(C.CFG.systems&&C.CFG.systems.list)||[];
    out.open={};
    for(var id of out.list){out.open[id]={y1880:M.systemOpen(id,1880),y2000:M.systemOpen(id,2000)};}
    out.types={};
    for(var id of out.list){out.types[id]=M.systemTypes({sys:id});}
    out.radius={};
    for(var id of out.list){var L={sys:id==='metro'?null:id,speed:id==='metro'?80:(id==='tram'?40:20),grade:id==='tram'?'T2':(id==='bus'?'B1':null)};out.radius[id]=[M.minRadius(L),M.warnRadius(L),M.lineKmh(L)];}
    out.models={};
    if(F){for(var mid of ['tram-classic','bus-standard','gen-a']){var m=F.model(mid);out.models[mid]=F.sysOfModel(m);}}
    if(CM.ui&&CM.ui.screen)CM.ui.closeScreen();
    try{CM.ui.stack=[{kind:'tasks',id:null}];}catch(e){}
    try{CM.ui.tools.setTool('line');CM.ui.renderToolOpts();}catch(e){out.toolErr=e.message;}
    return out;
  })()`);
  await sleep(1200);
  const ui = await evaluate(`(function(){
    var t=document.body.innerText||'',i=t.indexOf('制式');
    var el=document.getElementById('toolopts')||document.querySelector('.tool-opts')||document.body;
    var et=el.innerText||'';
    return {hasSys:/制式/.test(et),hasMetro:/地铁/.test(et),hasTram:/电车/.test(et),hasBus:/公交/.test(et),snippet:et.slice(0,220),bodyHit:i>=0};
  })()`);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 });
  await writeFile(OUT, Buffer.from(shot.data, 'base64'));
  console.log(JSON.stringify({ info: info.value || info, ui: ui.value || ui, logs: logs.slice(-8) }, null, 1));
} catch (e) { console.error('FAIL', e.message); }
finally { try { child.kill(); } catch {} process.exit(0); }
