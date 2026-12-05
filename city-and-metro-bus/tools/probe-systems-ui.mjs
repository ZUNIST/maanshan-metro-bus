// 浏览器探针（v3.97）：重庆/天津的制式按钮与造价
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUTDIR] = process.argv;
const port = 9451;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9451', 'about:blank'], { stdio: 'ignore' });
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
const fs = await import('node:fs/promises');
for (const mid of ['cq', 'tj']) {
  errs.length = 0;
  console.log('---', mid, '---');
  console.log('start:', await ev(`(function(){ try{ CM.useMap('${mid}'); CM.newGame({map:'${mid}',mode:'challenge'}); return 'ok'; }catch(e){ return 'ERR '+e.message } })()`));
  await sleep(22000);
  await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
  await sleep(2000);
  // 切到绘线工具，读制式按钮
  console.log('opts:', await ev(`(function(){
    try{ CM.ui.stack=[{kind:'tasks',id:null}]; CM.ui.tools.setTool('line'); CM.ui.renderToolOpts(); }catch(e){ return 'ERR '+e.message; }
    var el=document.getElementById('toolopts');
    var buttons=[].slice.call(el.querySelectorAll('.seg-ctl button')).map(function(b){return b.textContent.trim();});
    return JSON.stringify({ list: CM.CFG.systems.list, buttons: buttons.slice(0, 12), text: (el.innerText||'').replace(/\\s+/g,' ').slice(0,140) });
  })()`));
  // 用单轨/快轨建两站一线，读造价与编组
  console.log('build:', await ev(`(function(){
    var g=CM.game, M=CM.Metro, sys = CM.CFG.systems.list[1];
    var net=g.net, cx=Math.floor(g.city.W/2), cy=Math.floor(g.city.H/2);
    var lid=M.newLine(net,'测试 '+sys, sys);
    var prev=null, ids=[];
    for (var i=0;i<3;i++){
      var sid=M.newId(net,'s');
      net.stations[sid]={id:sid,name:'测试站'+i,x:cx+i*2,y:cy,size:'M',type:'elevated'};
      if(prev) M.addSegment(net,lid,prev,sid,[],'elevated');
      prev=sid; ids.push(sid);
    }
    g.netVersion++; g.rev++;
    g.compiled=CM.RailConcessions.compile(net,g);
    var C=g.compiled, rt=C.routes.filter(function(r){return r.lineId===lid;})[0];
    var L=net.lines[lid];
    var cost=M.trackCostFor({lenM:1000,waterM:0,hillM:0,protM:0,railS:0,herM:0,guardM:0},'elevated',g.clock.y,L,g.city);
    return JSON.stringify({ sys:L.sys, sysName:M.sysName(L), kmh:M.lineKmh(L), cars:rt&&rt.cars, cap:rt&&rt.cap, carCap:M.carCapOf(L), minR:M.minRadius(L), grade:(M.cfgOf(L).maxGrade*100)+'%', costPerKm:Math.round(cost) });
  })()`));
  await sleep(1500);
  await ev('(function(){ try{ var g=CM.game, l=g.net.links; var ids=Object.keys(g.net.stations); var s=g.net.stations[ids[0]]; var p=CM.R.P(s.x,s.y,0); CM.R.zoomAt(p.x,p.y,3); }catch(e){} return 1 })()');
  await sleep(2500);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  await fs.writeFile(OUTDIR + '/sys-' + mid + '.jpg', Buffer.from(shot.data, 'base64'));
  console.log('errs:', errs.length ? errs.slice(0, 2) : 0);
}
try { child.kill(); } catch { }
process.exit(0);
