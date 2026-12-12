// 城市开发「地图显示 · 单元边界」三档验证 + 轨道制式卡 + 区域经济按人均，一次跑完。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9970 + Math.floor(Math.random() * 8);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = 'C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/final';
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1600,1000',
  '--remote-debugging-port=' + PORT, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.chromeprof-f' + PORT, 'about:blank'], { stdio: 'ignore' });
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
  // 划一个片区，让「仅片区」有东西可画
  await ev(`(function(){var g=CM.game,city=g.city,UG=CM.UrbanGrowth,W=city.W,H=city.H;
    var ok=function(c){var lu=city.lu[c];if([5,7,8,9,10].includes(lu))return false;if(city.landFrac[c]<0.45)return false;if(city.street[c])return false;
    var i0=c%W,j0=(c/W)|0;for(var dj=-1;dj<=1;dj++)for(var di=-1;di<=1;di++){if(!di&&!dj)continue;var ii=i0+di,jj=j0+dj;if(ii>=0&&jj>=0&&ii<W&&jj<H&&city.street[jj*W+ii])return false;}
    var rk=city.region[c];return rk>=0&&city.regionOpen[rk];};
    var cells=[];for(var c=0;c<city.N&&cells.length<164;c++) if(ok(c)&&Math.abs((c%W)-213)<7&&Math.abs(((c/W)|0)-169)<7) cells.push(c);
    var r=UG.addRegion(g,{cells:cells,dir:'growth',key:true,name:'郑蒲港新城'});g.touch();
    CM.ui.openPage('development','dev',{root:true});
    CM.ui.flyTo(240,170,15);
    return r.ok?cells.length:r.why;})()`);
  await sleep(3000);
  await ev("CM.ui.rBody.scrollTop=250"); await sleep(600);
  await shot('1-all');
  const setIn = await ev("(function(){var b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='仅片区');if(!b)return 'no-btn';b.click();return CM.ui._devShow.unit;})()");
  console.log('MODE', JSON.stringify(setIn));
  await sleep(1500);
  await ev("CM.ui.closePanel()"); await sleep(1200);
  await shot('2-inregion');
  // 再开制式卡 + 打开「乘地铁比例」图例，同框对比两张卡是否同款
  await ev("CM.ui.setLayer('mshare')"); await sleep(1200);
  await ev("CM.ui.toggleModeCard(true)"); await sleep(1500);
  await shot('3-modecard');
  console.log('CARDS', JSON.stringify((await ev(`(function(){
    var m=document.getElementById('modeCard'), l=document.getElementById('legendCard');
    var mr=m.getBoundingClientRect(), lr=l.getBoundingClientRect();
    var btn=m.querySelector('.mode-seg button');
    var seg=m.querySelector('.mode-seg');
    return {mode:[Math.round(mr.left),Math.round(mr.top),Math.round(mr.width),Math.round(mr.height)],
      legend:[Math.round(lr.left),Math.round(lr.top),Math.round(lr.width)],
      btn:btn?[Math.round(btn.getBoundingClientRect().width),Math.round(btn.getBoundingClientRect().height),btn.textContent]:'none',
      segOverflow: seg? seg.scrollWidth-seg.clientWidth : -1,
      title:m.querySelector('.p-title')?m.querySelector('.p-title').textContent:'no-title',
      hasBadge:!!m.querySelector('.lc-badge')};})()`)).value));
  // 选中地铁制式，验证筛选与「其他制式站点」第二行
  await ev("CM.ui.setModeFilter('metro')"); await sleep(1200);
  await shot('4-metro');
  console.log('AFTER', JSON.stringify((await ev("(function(){var m=document.getElementById('modeCard');return {h:Math.round(m.getBoundingClientRect().height), btns:[...m.querySelectorAll('button')].map(function(b){return b.textContent;})};})()")).value));
  console.log('DONE');
} catch (e) { console.log('FAIL', e.message); }
finally { try { child.kill(); } catch { } }
