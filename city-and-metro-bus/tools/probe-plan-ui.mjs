// 规划页 UI 探针：打开「城市发展 → 规划」，走一遍框选 + 提交，截图并回读存档字段。
// 用法：node tools/probe-plan-ui.mjs http://127.0.0.1:4173/index.html cz
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [, , URL_, MAP = 'cz'] = process.argv;
const port = 9900 + Math.floor(Math.random() * 40);
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--window-size=1440,900',
  '--remote-debugging-port=' + port, '--user-data-dir=C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/.cpup-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return 'ERR ' + ((r.exceptionDetails.exception || {}).description || '').slice(0, 500);
  return r.result ? r.result.value : undefined;
};
let t = null;
for (let i = 0; i < 60 && !t; i++) {
  await sleep(400);
  try { const l = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); t = l.find(x => x.type === 'page'); } catch { }
}
ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: URL_ });
await sleep(9000);
console.log('boot', await ev(`(function(){ return (async function(){ await CM.loadGeo('${MAP}'); CM.useMap('${MAP}'); CM.newGame({map:'${MAP}',mode:'free'}); return 1; })(); })()`));
for (let i = 0; i < 200; i++) { await sleep(300); if (await ev('(function(){ return !!(CM.game && CM.game.econ); })()') === true) break; }
await sleep(1200);
await ev(`(function(){
  var b = Array.from(document.querySelectorAll('button')).filter(function(x){ return /开始规划|开始建造|进入城市/.test(x.textContent || ''); })[0];
  if (b) b.click();
  return !!b;
})()`);
await sleep(700);

const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile('C:/Users/zuni/WorkBuddy/2026-11-17-17-51-44/plan-' + name + '.png', Buffer.from(r.data, 'base64'));
};

console.log('open', await ev(`(function(){ CM.ui.openPage('development','plan',{root:true}); return document.body.innerText.indexOf('城市总体规划') >= 0; })()`));
await sleep(600);
await shot('1-open');
console.log('text', (await ev(`(function(){ return document.body.innerText.slice(0, 900); })()`) || '').replace(/\n+/g, ' | ').slice(0, 900));

// 走 DOM 点击「框选范围」：验证按钮真的接上了
console.log('click', await ev(`(function(){
  var b = Array.from(document.querySelectorAll('button')).filter(function(x){ return x.textContent.trim() === '框选范围'; })[0];
  if (!b) return 'no button';
  b.click();
  return !!(CM.ui.tools.planPick) + '|' + (CM.ui.toolopts.innerText || '').replace(/\\n/g,' ');
})()`));
await sleep(500);

// 用真实的两点框选路径：模拟两次点击的世界坐标
console.log('rect', await ev(`(function(){
  var g = CM.game, ui = CM.ui, pp = ui.tools.planPick;
  if (!pp) return 'no pick';
  // 找一块建成区多的矩形（按 16×16 网格扫描）
  var C = g.city, best = null;
  for (var y = 4; y < C.H - 18; y += 8) for (var x = 4; x < C.W - 18; x += 8) {
    var n = 0;
    for (var j = 0; j < 16; j++) for (var i = 0; i < 16; i++) if (C.urbanYear[(y+j)*C.W + x + i] > 0) n++;
    if (!best || n > best.n) best = { x: x, y: y, n: n };
  }
  var add = ui.tools.planPickCells(pp, best.x, best.y, best.x + 10, best.y + 10);
  ui.renderToolOpts();
  return JSON.stringify({ add: add, total: pp.cells.length, at: [best.x, best.y] });
})()`));
await sleep(300);
await shot('2-picked');

console.log('submit', await ev(`(function(){
  var b = Array.from(document.querySelectorAll('button')).filter(function(x){ return x.textContent.trim() === '提交'; })[0];
  if (!b) return 'no submit';
  b.click();
  return 'clicked';
})()`));
await sleep(800);
await shot('3-submitted');

console.log('state', await ev(`(function(){
  var g = CM.game, UG = CM.UrbanGrowth, sum = UG.planSummary(g), ind = UG.indicInfo(g);
  var u = UG.unitsOf(g)[0];
  var pb = u ? UG.planBonusAt(g, u.x, u.y) : null;
  return JSON.stringify({
    big: sum.big && { cells: sum.big.cells, dir: sum.big.dir.name, farAdd: sum.big.farAdd, left: sum.big.left, decay: sum.big.decay },
    indicBonus: ind.bonus,
    unitAtPlan: pb ? pb.farAdd : null,
    firstUnitFarCap: u ? UG.unitFarCap(g, u) : null
  });
})()`));

console.log('mask', await ev(`(function(){
  var UG = CM.UrbanGrowth, g = CM.game, R = CM.R, ui = CM.ui;
  var pm = UG.planMask(g), n = 0;
  for (var i = 0; i < pm.big.length; i++) if (pm.big[i]) n++;
  var top = ui.stack[ui.stack.length - 1];
  var cv = R._planCv;
  var sample = null;
  if (cv) {
    var c2 = cv.getContext('2d');
    // 取一个已知地区格，看离屏画布上是否有像素
    var cell = -1;
    for (var i2 = 0; i2 < pm.big.length; i2++) if (pm.big[i2]) { cell = i2; break; }
    if (cell >= 0) {
      var px = c2.getImageData(cell % pm.W, Math.floor(cell / pm.W), 1, 1).data;
      sample = [px[0], px[1], px[2], px[3]];
    }
  }
  return JSON.stringify({ masked: n, W: pm.W, topKind: top && top.kind, topIs: ui.topIs(['development']), hasCv: !!cv, planKey: R._planKey, z: R.z, M: R.M && R.M.slice(0, 4), ox: R.ox, oy: R.oy, pixel: sample });
})()`));

console.log('errors', await ev(`(function(){ return (CM.__errs || []).slice(0,5).join(' // '); })()`));
ws.close(); child.kill();
