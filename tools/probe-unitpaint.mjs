// 单元边界微调（P4）UI 探针：划片区 → 储备地块 → 微调边界画笔 → 显示开关。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9790 + Math.floor(Math.random() * 15);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.env.OUT || 'C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/unitpaint.png';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--remote-debugging-port=' + PORT, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.chromeprof-up' + PORT, 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return { error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return { value: r.result.value };
};
const shot = async name => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  const p = OUT.replace(/\.png$/, '-' + name + '.png');
  writeFileSync(p, Buffer.from(s.data, 'base64'));
  console.log('SHOT', name, p);
};
const click = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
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
  for (let i = 0; i < 200; i++) { await sleep(500); if ((await ev('!!(window.CM&&CM.game&&CM.game.city&&CM.game.city.N)')).value) break; }
  await sleep(1200);
  // 开局引导页：点「开始规划」进入正式游戏
  await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>/开始规划/.test(x.textContent));if(b)b.click();})()");
  for (let i = 0; i < 120; i++) { await sleep(500); if ((await ev("!!(CM.ui&&CM.ui.R&&CM.ui.R.cam&&!document.querySelector('.intro,.guide,.welcome'))")).value) break; }
  await sleep(3000);

  // 1) 用 API 划一个片区（找城市中心附近一片空地）
  const addRegion = await ev(`(function(){
    var g=CM.game, city=g.city, UG=CM.UrbanGrowth, W=city.W, H=city.H;
    var ok=function(c){var lu=city.lu[c]; if(lu===5||lu===7||lu===8||lu===9||lu===10)return false;
      if(city.landFrac[c]<0.45)return false; if(city.street[c])return false;
      var i0=c%W,j0=(c/W)|0; for(var dj=-1;dj<=1;dj++)for(var di=-1;di<=1;di++){if(!di&&!dj)continue;
        var ii=i0+di,jj=j0+dj; if(ii>=0&&jj>=0&&ii<W&&jj<H&&city.street[jj*W+ii])return false;}
      var rk=city.region[c]; return rk>=0&&city.regionOpen[rk];};
    var cx=(W/2)|0, cy=(H/2)|0, side=11, best=null;
    for(var rad=0;rad<Math.max(W,H)&&!best;rad+=2)for(var dy=-rad;dy<=rad&&!best;dy+=2)for(var dx=-rad;dx<=rad&&!best;dx+=2){
      var x0=Math.max(1,Math.min(W-side-1,cx+dx)), y0=Math.max(1,Math.min(H-side-1,cy+dy)), n=0;
      for(var j=0;j<side;j++)for(var i=0;i<side;i++) if(ok((y0+j)*W+x0+i)) n++;
      if(n>=side*side*0.8) best={x0:x0,y0:y0};
    }
    if(!best) return 'no-empty-block';
    var cells=[];
    for(var j2=0;j2<side;j2++)for(var i2=0;i2<side;i2++){var c=(best.y0+j2)*W+best.x0+i2; if(ok(c)) cells.push(c);}
    var r=UG.addRegion(g,{cells:cells,dir:'growth',key:true,name:'测试片区'});
    if(!r.ok) return 'addRegion:'+r.why;
    g.touch();
    var units=UG.unitsOf(g).filter(function(u){return u.kind==='plan';});
    return JSON.stringify({cells:cells.length, units:units.length, sizes:units.map(function(u){return u.cellCount;}), id:units[0]&&units[0].id, cx:best.x0+side/2, cy:best.y0+side/2});
  })()`);
  console.log('REGION', JSON.stringify(addRegion));
  if (addRegion.error) throw new Error(addRegion.error);

  // 2) 打开城市开发页的单元 tab
  await ev("CM.ui.openPage('development','units',{root:true})");
  await sleep(2500);
  await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>/^显示全部/.test(x.textContent));if(b)b.click();})()");
  await sleep(800);
  await shot('a-list');

  // 3) 定位到「储备地块」单元，再点它自己的「微调边界」
  const info = JSON.parse(addRegion.value);
  const uinfo = await ev(`(function(){
    var g=CM.game, UG=CM.UrbanGrowth;
    var u=(UG.unitsOf(g)||[]).filter(function(x){return x.id==='${info.id}';})[0];
    if(!u) return null;
    CM.ui.flyTo(u.x, u.y, 20);
    return {x:u.x,y:u.y,cells:u.cellCount,id:u.id};
  })()`);
  console.log('TARGET', JSON.stringify(uinfo));
  await sleep(2200);
  const clicked = await ev(`(function(){
    var rows=[...document.querySelectorAll('.ug-row')];
    var row=rows.find(function(r){return /储备地块/.test(r.textContent) && /微调边界/.test(r.textContent);});
    if(!row) return 'no-row';
    var bs=[...row.querySelectorAll('button')];
    var b=bs[bs.length-1];
    b.click();
    return 'ok:' + bs.map(function(x){return x.textContent;}).join('|');
  })()`);
  console.log('CLICK', JSON.stringify(clicked));
  await sleep(2000);
  await shot('b-paint-start');

  // 4) 在地图上按住拖动，扩入几格（屏幕中心附近）
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 800, y: 500 });
  await sleep(300);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 800, y: 500, button: 'left', clickCount: 1 });
  for (let i = 0; i < 10; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 800 + i * 10, y: 500 + i * 4, button: 'left' }); await sleep(60); }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 890, y: 540, button: 'left', clickCount: 1 });
  await sleep(1200);
  const st = await ev("(function(){var up=CM.ui.tools.unitPaint; return up?JSON.stringify({id:up.id,count:up.count,mode:up.mode,adjust:CM.game.urbanGrowth.unitAdjust}):'none'})()");
  console.log('PAINT', JSON.stringify(st));
  await shot('c-painted');
  console.log('OK');
} catch (e) { console.log('FAIL', e.message); }
finally { try { child.kill(); } catch { } }
