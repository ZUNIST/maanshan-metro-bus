// 片区整备投资 UI 探针：划片区 → 点整备投资 → 看状态与地图变化。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9990 + Math.floor(Math.random() * 8);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = 'C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/invest';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--remote-debugging-port=' + PORT, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.chromeprof-iv' + PORT, 'about:blank'], { stdio: 'ignore' });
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
  await ev("CM.newGame({map:'ms30',mode:'free'})");
  for (let i = 0; i < 200; i++) { await sleep(500); if ((await ev('!!(window.CM&&CM.game&&CM.game.city)')).value) break; }
  await sleep(1000);
  await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>/开始规划|开始游戏/.test(x.textContent));if(b)b.click();})()");
  await sleep(6000);
  console.log('REGION', JSON.stringify((await ev(`(function(){var g=CM.game,city=g.city,UG=CM.UrbanGrowth,W=city.W,H=city.H;
    var ok=function(c){var lu=city.lu[c];if([5,7,8,9,10].includes(lu))return false;if(city.landFrac[c]<0.45)return false;if(city.street[c])return false;
    var i0=c%W,j0=(c/W)|0;for(var dj=-1;dj<=1;dj++)for(var di=-1;di<=1;di++){if(!di&&!dj)continue;var ii=i0+di,jj=j0+dj;if(ii>=0&&jj>=0&&ii<W&&jj<H&&city.street[jj*W+ii])return false;}
    var rk=city.region[c];return rk>=0&&city.regionOpen[rk];};
    var cells=[];for(var c=0;c<city.N&&cells.length<345;c++) if(ok(c)&&Math.abs((c%W)-213)<10&&Math.abs(((c/W)|0)-169)<10) cells.push(c);
    var r=UG.addRegion(g,{cells:cells,dir:'growth',key:true,name:'郑蒲港新城'});g.touch();
    CM.ui.openPage('development','dev',{root:true}); CM.ui.flyTo(213,169,14);
    return r.ok?cells.length:r.why;})()`)).value));
  await sleep(2500);
  await ev("CM.ui.rBody.scrollTop=560"); await sleep(600);
  await shot('1-before');
  // 关面板、飞到片区上方，看新区的形态（是几个组团还是一片摊开）
  await ev("CM.ui.closePanel()"); await sleep(800);
  await ev("CM.ui.flyTo(213.5,169.5,18)"); await sleep(2200);
  await shot('1b-closeup');
  const click = await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>/整备 Lv1/.test(x.textContent));if(!b)return 'no-btn';b.click();return 'ok';})()");
  console.log('CLICK', JSON.stringify(click));
  await sleep(1500);
  await shot('2-invested');
  console.log('STATE', JSON.stringify((await ev("(function(){var r=CM.UrbanGrowth.planV2(CM.game,false).regions[0];return {inv:r.inv, cost:CM.UrbanGrowth.invCost(CM.game,r,2)};})()")).value));
  // 快进：每 12 个月截一张，看新区是不是从几个中心一圈圈往外长
  const fast = async (n, tag) => {
    const cov = await ev(`(function(){var g=CM.game,UG=CM.UrbanGrowth;var reg=UG.planV2(g,false).regions[0];
      var cells=UG.unpackCells(reg.cells,g.city.W,g.city.N);var built=0;for(var i=0;i<cells.length;i++) if(g.city.street[cells[i]]) built++;
      var t=g.ym()%12;for(var i=0;i<${n};i++){var m=t+i;g.clock.y=2000+Math.floor(m/12);g.clock.m=(m%12)+1;var ctx=UG.monthGrowthCtx(g);
        g.city.growMonth({year:2000+m/12,monthIndex:m,zoneAccess:null,cellWalk:null,coverage:0.25,econ:{popGrowth:1,jobs:1,com:1},pull:null,development:null,urbanGrowth:ctx});}
      var built2=0;for(var i=0;i<cells.length;i++) if(g.city.street[cells[i]]) built2++;
      g.touch();return {area:cells.length,built:built2,pct:Math.round(built2/cells.length*100)};})()`);
    console.log(tag, JSON.stringify(cov.value));
    await sleep(2500);
    await shot(tag);
  };
  await fast(12, '3-after12');
  await fast(12, '4-after24');
  console.log('DONE');
} catch (e) { console.log('FAIL', e.message); }
finally { try { child.kill(); } catch { } }
