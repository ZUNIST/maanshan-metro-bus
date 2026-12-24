// 升龙 2000 剧本实机冒烟：真实 Chromium/Edge + CDP（独立临时 profile，不触碰玩家存档）
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const candidates = [process.env.CM_BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean);
let browser = null;
for (const p of candidates) { try { await fs.access(p); browser = p; break; } catch {} }
if (!browser) throw Error('No Chromium browser found');
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const task = await fs.mkdtemp(path.join(os.tmpdir(), 'city-metro-sl2000-'));
const profile = path.join(task, 'profile');
await fs.mkdir(profile);
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const f = path.resolve(root, '.' + (u.pathname === '/' ? '/index.html' : decodeURIComponent(u.pathname)));
    if (!f.startsWith(root + path.sep)) throw Error('outside');
    const b = await fs.readFile(f);
    const ext = path.extname(f);
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.svg': 'image/svg+xml' };
    res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
    res.end(b);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const port = server.address().port;
const edge = spawn(browser, ['--headless=new', '--disable-gpu', '--disable-extensions', '--disable-sync', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile], { windowsHide: true, stdio: 'ignore' });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, send;
const errors = [];
try {
  let dbgPort = 0;
  for (let i = 0; i < 100; i++) {
    try { dbgPort = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; } catch {}
    await delay(100);
  }
  if (!dbgPort) throw Error('No debug port');
  const target = await (await fetch('http://127.0.0.1:' + dbgPort + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + port + '/'), { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting.get(m.id); if (w) { clearTimeout(w.timer); waiting.delete(m.id); m.error ? w.bad(Error(JSON.stringify(m.error))) : w.ok(m.result); } }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.description || a.value).join(' '));
  };
  send = (method, params = {}) => new Promise((ok, bad) => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); bad(Error('CDP timeout ' + method)); }, 180000);
    waiting.set(id, { ok, bad, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const E = async (exp) => {
    const r = await send('Runtime.evaluate', { expression: exp, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const until = async (exp, ms = 180000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { if (await E(exp)) return; } catch {} await delay(250); }
    throw Error('Wait timeout: ' + exp + '\n' + errors.join('\n'));
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await until('!!window.CM?.ui && !!document.querySelector(".start-menu")', 180000);
  await E('CM.Settings.set("autosave",false);CM.Settings.set("sound",false);CM.Settings.set("language","zh-CN");true');
  const t0 = Date.now();
  await E('CM.newGame({map:"sl2000",mode:"challenge",seed:20000101});true');
  await until('!CM.isLoading() && !!CM.game && !CM.game.pending', 300000);
  const createMs = Date.now() - t0;
  await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.toasts.replaceChildren();true');
  await delay(800);
  const meta = await E(`(()=>{const g=CM.game;const L=Object.values(g.net.lines);const S=Object.values(g.net.stations);
    const inter=[];for(const s of S){const ids=(g.net.stations?Object.keys(g.net.stations):[]);}
    return {map:g.mapId,mode:g.mode,lines:L.length,lineNames:L.map(l=>l.name),stations:S.length,segs:Object.keys(g.net.segments).length,
      companies:g.companies.map(c=>c.name+':'+c.kind),funds:Math.round(g.econ.funds),stage:CM.Game.stageName?CM.Game.stageName():null,
      year:g.clock.y,pop:Math.round(S.reduce((a,s)=>a,0)||0),cityPop:Math.round((g.city.popTotal||g.city.totalPop||0))}})()`);
  console.log('META', JSON.stringify(meta));
  if (meta.map !== 'sl2000') throw Error('地图未加载正确 ' + JSON.stringify(meta));
  if (meta.lines !== 6) throw Error('线路数量异常 ' + meta.lines);
  if (meta.stations !== 68) throw Error('车站数量异常 ' + meta.stations);
  if (meta.companies.length !== 2) throw Error('公司数量异常 ' + JSON.stringify(meta.companies));
  if (errors.length) throw Error('运行期未捕获异常:\n' + errors.join('\n'));
  console.log('PASS 升龙 2000 实机开局：' + meta.lines + ' 线 / ' + meta.stations + ' 站 / ' + meta.segs + ' 区间，生成耗时 ' + createMs + ' ms');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(path.join(root, 'scripts/_sl2000.png'), Buffer.from(shot.data, 'base64'));
  console.log('SHOT scripts/_sl2000.png');
  await E('CM.ui.closeScreen();CM.ui.closePanel(true);true');
} finally {
  try { ws && ws.close(); } catch {}
  try { edge.kill(); } catch {}
  await new Promise((r) => server.close(r));
  await fs.rm(task, { recursive: true, force: true }).catch(() => {});
}
