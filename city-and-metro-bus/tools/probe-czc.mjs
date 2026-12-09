// 滁州核心区核对：辖区构成（各区县格数）、辖区外地名是否已清、全图观感
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [URL_, OUT] = [process.argv[2], process.argv[3]];
const port = 9991 + Math.floor(Math.random() * 15);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1600,1000', '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cprofczc2-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map(); const errs = [];
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 250); return r.result ? r.result.value : undefined; };
let t = null; for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; } if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || '').slice(0, 160)); };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ }); await sleep(12000);
await ev("(function(){return (async function(){await CM.loadGeo('czc');CM.useMap('czc');CM.newGame({map:'czc',mode:'challenge'});return 1})()})()");
for (let i = 0; i < 250; i++) { await sleep(300); if (await ev('(function(){return !!(CM.game&&CM.game.econ)})()') === true) break; }
await sleep(2000);
console.log(await ev(`(function(){var c=CM.game.city;var m={};for(var i=0;i<c.N;i++){var rg=c.regions[c.region[i]];var k=rg.id;m[k]=(m[k]||0)+1}
  var open={};for(var j=0;j<c.regions.length;j++)open[c.regions[j].id]=!!c.regionOpen[j];
  return JSON.stringify({W:c.W,H:c.H,regions:Object.keys(m).length,cells:m,open:open});})()`));
await ev('(function(){try{CM.ui.closeScreen()}catch(e){}try{CM.R.fitAllSmooth()}catch(e){}return 1})()');
await sleep(3500);
await ev('(function(){try{CM.ui.closeScreen()}catch(e){}return 1})()'); await sleep(700);
if (OUT) {
  fs.mkdirSync(OUT, { recursive: true });
  const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  fs.writeFileSync(OUT + '/czc-full2.jpg', Buffer.from(s.data, 'base64'));
  // 天长市区特写
  console.log('tc', await ev(`(function(){var R=CM.R,c=CM.game.city;
    var k=c.regions.findIndex(function(r){return r.id==='tc'});var x=0,y=0,n=0;
    for(var i=0;i<c.N;i++)if(c.region[i]===k){x+=i%c.W;y+=(i/c.W)|0;n++}
    R.cam.cx=x/n;R.cam.cy=y/n;R.cam.tz=R.cam.zoom=13;R.cam.t=1;R.cam.view=0;R.computeTransform();R.render(0,CM.ui);
    var pop=0,jobs=0;for(var i=0;i<c.N;i++)if(c.region[i]===k){pop+=c.pop[i];jobs+=c.jobs[i]}
    return JSON.stringify({cells:n,pop:Math.round(pop),jobs:Math.round(jobs),at:[Math.round(x/n),Math.round(y/n)]});})()`));
  await sleep(1500);
  await ev('(function(){try{CM.ui.closeScreen()}catch(e){}return 1})()'); await sleep(600);
  const s2 = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  fs.writeFileSync(OUT + '/czc-tc.jpg', Buffer.from(s2.data, 'base64'));
}
console.log('errors', errs.length, errs.slice(0, 3));
try { child.kill(); } catch { }
process.exit(0);
