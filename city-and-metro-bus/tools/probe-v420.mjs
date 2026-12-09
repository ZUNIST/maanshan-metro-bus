// 目视核对：宁马的和县/含山建成区、滁州全图缩放与中心名标注
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.argv[2], OUT = process.argv[3];
const port = 9841 + Math.floor(Math.random() * 30);
const child = spawn(CHROME, ['--headless=new','--disable-gpu','--window-size=1600,1000','--remote-debugging-port='+port,'--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprof9841-'+Date.now(),'about:blank'],{stdio:'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map(); const errs = [];
const send = (m,p) => new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev = async e => { const r = await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) return 'ERR '+((r.exceptionDetails.exception||{}).description||'').slice(0,300); return r.result?r.result.value:undefined; };
let t=null; for(let i=0;i<60&&!t;i++){await sleep(400);try{const l=await(await fetch('http://127.0.0.1:'+port+'/json')).json();t=l.find(x=>x.type==='page');}catch{}}
ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}if(m.method==='Runtime.exceptionThrown')errs.push(((m.params.exceptionDetails.exception||{}).description||'').slice(0,180));};
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable'); await send('Network.setCacheDisabled',{cacheDisabled:true});
await send('Page.navigate',{url:URL}); await sleep(12000);
async function open(map){ await ev(`(function(){return (async function(){await CM.loadGeo('${map}');CM.useMap('${map}');CM.newGame({map:'${map}',mode:'challenge'});return 1})()})()`);
  for(let i=0;i<200;i++){await sleep(400);if(await ev('(function(){return !!(CM.game&&CM.game.econ);})()')===true)break;}
  await sleep(2500); await ev('(function(){try{CM.ui.closeScreen();CM.R.setView&&CM.R.setView(false);}catch(e){}return 1})()'); await sleep(1200); }
async function shot(name){ await ev('(function(){try{CM.ui.closeScreen();}catch(e){}return 1})()'); await sleep(900); const s=await send('Page.captureScreenshot',{format:'jpeg',quality:86}); fs.writeFileSync(OUT+'/'+name+'.jpg',Buffer.from(s.data,'base64')); }
await open('msnj');
console.log('msnj',await ev("(function(){var R=CM.R,m=CM.game.model;R.cam.cx=197;R.cam.cy=399;R.cam.tz=R.cam.zoom=15;R.cam.t=1;R.cam.view=1;R.computeTransform();R.render(0,CM.ui);var c=CM.game.city,N=c.N,cell=CM.cellKm2(),n=0;for(var i=0;i<N;i++)if((c.pop[i]+c.jobs[i])*cell>2600)n++;return JSON.stringify({built:n,centers:CM.DATA.centers.length,total:Math.round(c.totals().pop)});})()"));
await sleep(1200); await shot('msnj-hx');
await open('cz');
console.log('cz-min',await ev("(function(){var R=CM.R;R.fitAllSmooth();return JSON.stringify({minZoom:R.minZoom(),tz:R.cam.tz,w:R.w,h:R.h,W:CM.CFG.W,H:CM.CFG.H});})()"));
await sleep(4500); console.log('cz-after-fit',await ev("(function(){var R=CM.R;return JSON.stringify({zoom:Math.round(R.cam.zoom*100)/100,tz:Math.round(R.cam.tz*100)/100,min:Math.round(R.minZoom()*100)/100})})()")); await shot('cz-full');
console.log('cz-labels',await ev("(function(){var R=CM.R,g=CM.game;R.cam.cx=445;R.cam.cy=410;R.cam.tz=R.cam.zoom=12;R.cam.t=1;R.cam.view=1;R.computeTransform();R.render(0,CM.ui);var L=R.labelImage&&R.labelImage.items||[];return JSON.stringify({labels:L.length,names:L.map(function(i){return i.e&&i.e.text||i.tag&&i.tag.label||'';}).filter(Boolean).slice(0,24)});})()"));
await sleep(1200); await shot('cz-labels');
console.log('errors',errs.length,errs.slice(0,3));
try{child.kill();}catch{}
process.exit(0);
