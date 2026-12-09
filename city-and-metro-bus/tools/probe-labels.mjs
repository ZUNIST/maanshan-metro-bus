// 标注分级核对：在几个缩放级别各渲染一次，报告真正画出的地名与数量
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP, OUT] = process.argv;
const port = 9871 + Math.floor(Math.random()*20);
const child = spawn(CHROME,['--headless=new','--disable-gpu','--window-size=1600,1000','--remote-debugging-port='+port,'--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cproflbl-'+Date.now(),'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let ws,id=0;const pend=new Map();
const send=(m,p)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}))});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)return 'ERR '+((r.exceptionDetails.exception||{}).description||'').slice(0,300);return r.result?r.result.value:undefined};
let t=null;for(let i=0;i<60&&!t;i++){await sleep(400);try{const l=await(await fetch('http://127.0.0.1:'+port+'/json')).json();t=l.find(x=>x.type==='page')}catch{}}
ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result)}};
await send('Page.enable');await send('Runtime.enable');
await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
await send('Page.navigate',{url:URL_});await sleep(12000);
await ev(`(function(){return (async function(){await CM.loadGeo('${MAP}');CM.useMap('${MAP}');CM.newGame({map:'${MAP}',mode:'challenge'});return 1})()})()`);
for(let i=0;i<220;i++){await sleep(400);if(await ev('(function(){return !!(CM.game&&CM.game.econ)})()')===true)break}
await sleep(2500);await ev('(function(){try{CM.ui.closeScreen()}catch(e){}return 1})()');await sleep(600);
// 记录每次排版真正用到的文字：包一层 labelSprite
await ev('(function(){window.__txt=[];var P=CM.Renderer.prototype,f=P.labelSprite;P.labelSprite=function(t){window.__txt.push(t);return f.apply(this,arguments)};return 1})()');
if (OUT) fs.mkdirSync(OUT,{recursive:true});
for (const zoom of [2,4,7,10,14]) {
  await ev(`(function(){var R=CM.R;R.cam.tz=R.cam.zoom=${zoom};R.cam.cx=CM.CFG.W/2;R.cam.cy=CM.CFG.H/2;R.cam.t=1;R.cam.view=1;R.interacting=false;R._zoomingFast=false;R.labelImage=null;R.computeTransform();R.render(0,CM.ui);return 1})()`);
  await sleep(700);
  const r = await ev(`(function(){var R=CM.R,g=CM.game;window.__txt=[];R.interacting=false;R._zoomingFast=false;R.labelImage=null;R._lblSig=null;R.computeTransform();R.render(0,CM.ui);
    var L=(R.labelImage&&R.labelImage.items)||[],dm=(window.__txt||[]).slice(),pl=[];
    for(var i=0;i<L.length;i++){var e=L[i].e;var tx=e&&e.text||(L[i].tag&&L[i].tag.label)||'';if(tx)dm.push(tx)}
    var T=CM.R.labelTiers(CM.game.city);
    return JSON.stringify({zoom:${zoom},drawn:dm.length,names:dm.slice(0,26),tiers:Array.from(T.zmin).filter(function(v){return v<=${zoom}}).length});})()`);
  console.log(r);
  if (OUT) { await ev('(function(){try{CM.ui.closeScreen()}catch(e){}return 1})()'); await sleep(500);
    const s=await send('Page.captureScreenshot',{format:'jpeg',quality:84}); fs.writeFileSync(OUT+'/z'+zoom+'.jpg',Buffer.from(s.data,'base64')); }
}
try{child.kill()}catch{}
process.exit(0);
