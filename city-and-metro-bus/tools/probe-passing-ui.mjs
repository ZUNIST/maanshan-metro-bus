// 浏览器探针（v3.95）：车站建设页的越行线开关 + 通道跨层画法
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUT] = process.argv;
const port = 9431;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9431', 'about:blank'], { stdio: 'ignore' });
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
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || 'exc').slice(0, 180)); });
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
for (let i = 0; i < 60; i++) {
  await sleep(700);
  const r = await ev(`(function(){ if(!window.CM||!CM.newGame) return "no"; try{ CM.newGame({map:"ms30", mode:"challenge"}); return "ok"; }catch(e){ return "err:"+e.message; } })()`);
  if (r === 'ok' || (r && r.startsWith('err'))) { if (r !== 'ok') console.log('start:', r); break; }
}
await sleep(9000);
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
await sleep(1200);
// 选一座车站，手动加一条越行线，再打开车站建设页
console.log('setup:', await ev(`(function(){
  var g=CM.game, M=CM.Metro, ids=Object.keys(g.net.stations);
  var sid=null, lid=null;
  for(var i=0;i<ids.length;i++){ var ls=M.stationLines(g.net,ids[i]); if(ls.length){sid=ids[i];lid=ls[0];break;} }
  if(!sid) return 'no-station';
  var r=g.edit(function(n){ return M.setPassing(n,sid,lid,true) ? {ok:true} : {error:'fail'}; });
  if(r&&r.error) return 'ERR '+r.error;
  window.__st=[sid,lid];
  var box=CM.ui.stationBuild(sid); window.__stBox=box;
  document.body.appendChild(box);
  return JSON.stringify({sid:sid, lid:lid, name:g.draft.net.stations[sid].name});
})()`));
await sleep(2200);
console.log('page:', await ev(`(function(){
  var el=window.__stBox||document.body, t=el.innerText||'';
  return JSON.stringify({has: /越行线/.test(t), undo: /撤销/.test(t), snippet: (t.match(/站内越行线[\\s\\S]{0,90}/)||[''])[0].replace(/\\s+/g,' ')});
})()`));
// 建一条天地换乘的通道，看跨层画法
console.log('link:', await ev(`(function(){
  var g=CM.game, M=CM.Metro, n=g.net, ids=Object.keys(n.stations), best=null;
  for(var i=0;i<ids.length&&!best;i++)for(var j=i+1;j<ids.length;j++){
    var a=n.stations[ids[i]], b=n.stations[ids[j]];
    var d=CM.U.dist(a.x,a.y,b.x,b.y)*CM.CFG.CELL_M; if(d<200||d>700)continue;
    if(a.type===b.type)continue;
    if(M.canTransferLink(g,n,ids[i],ids[j],'wide').ok){best=[ids[i],ids[j]];break;}
  }
  if(!best){
    // 造一对天地换乘：一条地下线一站 + 一条高架线一站，同公司
    var cx=Math.floor(g.city.W*0.5), cy=Math.floor(g.city.H*0.5);
    var mk=function(dx,dy,nm,tp){ var id=M.newId(n,'s'); n.stations[id]={id:id,name:nm,x:cx+dx,y:cy+dy,size:'M',type:tp}; return id; };
    var mkL=function(a,b,nm,col){ var id=M.newId(n,'l'); n.lines[id]={id:id,name:nm,color:col,coId:0,root:a,speed:80,sys:null,stops:[a,b]};
      var gid=M.newId(n,'g'); n.segments[gid]={id:gid,line:id,a:a,b:b,type:'underground',pts:[]}; };
    var p1=mk(0,0,'地下站','underground'), p1b=mk(1,0,'地下站东','underground');
    var p2=mk(1.6,1.6,'高架站','elevated'), p2b=mk(2.6,1.6,'高架站东','elevated');
    mkL(p1,p1b,'演示甲线','#cc4444'); mkL(p2,p2b,'演示乙线','#44cc44');
    g.netVersion++; g.rev++;
    try{ g.compiled=CM.RailConcessions.compile(n,g); }catch(e){}
    g.draft=null;   // 草案是旧线网的拷贝，丢掉后按新线网重建
    best=[p1,p2];
  }
  var r=g.edit(function(n){return M.addTransferLink(g,n,best[0],best[1],'wide');});
  if(r&&r.error) return 'ERR '+r.error;
  try{ g.confirmDraft(); }catch(e){ return 'confirm:'+e.message; }
  return JSON.stringify({pair:best, links:Object.keys(g.net.links||{}).length});
})()`));
await sleep(1500);
try{ await ev('(function(){ try{ CM.R.setView(true); return 1 }catch(e){ return "ERR "+e.message } })()'); }catch(e){}
await sleep(1500);
console.log('zoom:', await ev("(function(){ try{ var R=CM.R, g=CM.game, l=g.net.links&&Object.values(g.net.links)[0]; if(!l) return 'no-link'; var s=g.net.stations[l.a]; var p=R.P(s.x,s.y,0); R.zoomAt(p.x,p.y,8); return JSON.stringify({sx:Math.round(p.x),sy:Math.round(p.y),z:Math.round(R.z)}); }catch(e){ return 'ERR '+e.message } })()"));
await sleep(2500);
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
const fs = await import('node:fs/promises');
await fs.writeFile(OUT, Buffer.from(shot.data, 'base64'));
console.log('saved', OUT, 'errs', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
