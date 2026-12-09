// 地图列表核对：确认新图注册、排序与缩略图渲染没有报错
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9951 + Math.floor(Math.random() * 15);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1500,1000', '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/.cproflist-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map(); const errs = [];
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result ? r.result.value : undefined; };
let t = null; for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { } }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; } if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || '').slice(0, 160)); };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: process.argv[2] }); await sleep(12000);
console.log(await ev('(function(){var o=[];for(var k in CM.MAPS)if(k.indexOf("cz")===0)o.push(k+":"+CM.MAPS[k].name);return JSON.stringify({maps:Object.keys(CM.MAPS).length,cz:o});})()'));
// 打开新建游戏的地图选择
try { await ev('(function(){CM.ui.closeScreen&&CM.ui.closeScreen();CM.ui.newGame&&CM.ui.newGame();return 1})()'); } catch (e) { }
await sleep(3000);
await ev('(function(){var b=document.querySelectorAll("[data-act=\\"newGame\\"],.btn-new");for(var i=0;i<b.length;i++)b[i].click();return 1})()');
await sleep(3000);
console.log('thumb', await ev('(function(){try{return JSON.stringify({map:CM.mapId,screen:CM.ui.screenId||null})}catch(e){return "err"}})()'));
const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/_v421shots/maplist.jpg', Buffer.from(s.data, 'base64'));
console.log('errors', errs.length, errs.slice(0, 2));
try { child.kill(); } catch { }
process.exit(0);
