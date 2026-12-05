// 浏览器探针（v3.94）：换乘通道工具条 + 地图上的通道绘制 + 草案造价
import { spawn } from 'node:child_process';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, OUT] = process.argv;
const port = 9421;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9421', 'about:blank'], { stdio: 'ignore' });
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
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || 'exc').slice(0, 200)); });
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: URL_ });
for (let i = 0; i < 60; i++) {
  await sleep(700);
  const r = await ev(`(function(){ if(!window.CM||!CM.newGame) return "no"; try{ CM.newGame({map:"ms30", mode:"challenge"}); return "ok"; }catch(e){ return "err:"+e.message; } })()`);
  if (r === 'ok' || (r && r.startsWith('err'))) { if (r !== 'ok') console.log('start:', r); break; }
}
await sleep(10000);
await ev('(function(){ try{ CM.ui.closeScreen(); }catch(e){} return 1 })()');
await sleep(1500);

// 1) 工具条上有没有「换乘通道」
console.log('toolbar:', await ev('(function(){ var b=document.querySelectorAll("#toolbar .tbtn"); return [...b].map(function(x){return x.textContent.trim();}).join(" / "); })()'));

// 2) 切到换乘通道工具，读选项条
console.log('opts:', await ev(`(function(){
  try{ CM.ui.stack=[{kind:'tasks',id:null}]; }catch(e){}
  try{ CM.ui.tools.setTool('xfer'); CM.ui.renderToolOpts(); }catch(e){ return 'ERR '+e.message; }
  var el=document.getElementById('toolopts');
  return (el.innerText||'').replace(/\\s+/g,' ').slice(0,200);
})()`));

// 3) 真的建一条通道（同公司、800 m 内的不同线路两站）
console.log('build:', await ev(`(function(){
  var g=CM.game, M=CM.Metro, ids=Object.keys(g.net.stations);
  var best=null;
  for(var i=0;i<ids.length&&!best;i++)for(var j=i+1;j<ids.length;j++){
    var a=g.net.stations[ids[i]], b=g.net.stations[ids[j]];
    var d=CM.U.dist(a.x,a.y,b.x,b.y)*CM.CFG.CELL_M;
    if(d<420||d>760)continue;
    var r=M.canTransferLink(g,g.net,ids[i],ids[j],'wide');
    if(r.ok){best=[ids[i],ids[j],Math.round(d)];break;}
  }
  if(!best){
    // 开局只有一条线，造两条短线各两站来演示
    var cx=Math.floor(g.city.W*0.5), cy=Math.floor(g.city.H*0.5);
    var mk=function(dx,dy,n){ var id=M.newId(g.net,'s'); g.net.stations[id]={id:id,name:n,x:cx+dx,y:cy+dy,size:'M',type:'underground'}; return id; };
    var s1=mk(0,0,'甲站'),s1b=mk(1,0,'甲站东'),s2=mk(1.6,1.6,'乙站'),s2b=mk(2.6,1.6,'乙站东');
    var mkL=function(a,b,n,c){ var id=M.newId(g.net,'l'); g.net.lines[id]={id:id,name:n,color:c,coId:0,root:a,speed:80,sys:null,stops:[a,b]};
      var gid=M.newId(g.net,'g'); g.net.segments[gid]={id:gid,line:id,a:a,b:b,type:'underground',pts:[]}; };
    mkL(s1,s1b,'演示一号线','#cc4444'); mkL(s2,s2b,'演示二号线','#44cc44');
    g.netVersion++; g.rev++;
    try{ g.compiled=CM.RailConcessions.compile(g.net,g); }catch(e){}
    window.__pair=[s1,s2];
    best=[s1,s2,Math.round(CM.U.dist(g.net.stations[s1].x,g.net.stations[s1].y,g.net.stations[s2].x,g.net.stations[s2].y)*CM.CFG.CELL_M)];
  }
  window.__pair=[best[0],best[1]];
  var res=g.edit(function(n){return M.addTransferLink(g,n,best[0],best[1],'wide');});
  if(res&&res.error)return 'ERR '+res.error;
  var ev2=g.draftEval();
  return JSON.stringify({pair:best, items:(ev2.items||[]).filter(function(it){return /换乘通道/.test(it.label);}).map(function(it){return it.label+' = '+Math.round(it.amount)+' 万元';}), total:Math.round(ev2.total)});
})()`));
await ev('(function(){ try{ var g=CM.game; CM.ui.centerOn && CM.ui.centerOn(); }catch(e){} return 1 })()');
await sleep(1200);

// 4) 确认草案并截图
console.log('confirm:', await ev('(function(){ try{ var r=CM.game.confirmDraft(); return JSON.stringify(r||{}); }catch(e){ return "ERR "+e.message; } })()'));
await sleep(2000);
// 放大到通道附近，看清画法
const zoomInfo = await ev("(function(){ try{ var R=CM.R, g=CM.game, s=g.net.stations[window.__pair[0]]; var p=R.P(s.x, s.y, 0); R.zoomAt(p.x, p.y, 8); return JSON.stringify({sx:Math.round(p.x),sy:Math.round(p.y),z:Math.round(R.z)}); }catch(e){ return 'ERR '+e.message } })()");
console.log('zoom:', zoomInfo);
await sleep(2500);
console.log('links:', await ev('(function(){ var l=CM.game.net.links||{}; return JSON.stringify(Object.keys(l).map(function(k){return l[k].a+"-"+l[k].b+" "+l[k].width;})); })()'));
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
const fs = await import('node:fs/promises');
await fs.writeFile(OUT, Buffer.from(shot.data, 'base64'));
console.log('saved', OUT, 'errs', errs.length ? errs.slice(0, 3) : 0);
try { child.kill(); } catch { }
process.exit(0);
