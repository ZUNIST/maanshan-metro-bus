// v5.69 实机 UI 验证：真实 Chromium/Edge + CDP 鼠标点击（独立临时 profile，不接触玩家存档）
// 覆盖：公司运营四栏目 / 融资中心借还展期 / 财政融资入口迁移 / 图层切换 / 2D-2.5D / 真实画布新建线路并自动命名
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
const tempRoot = os.tmpdir();
const task = await fs.mkdtemp(path.join(tempRoot, 'city-metro-b69-'));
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
  const errors = [];
  ws.onclose = () => { for (const w of waiting.values()) { clearTimeout(w.timer); w.bad(Error('Browser closed')); } waiting.clear(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const w = waiting.get(m.id);
      if (w) { clearTimeout(w.timer); waiting.delete(m.id); m.error ? w.bad(Error(JSON.stringify(m.error))) : w.ok(m.result); }
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map((a) => a.description || a.value).join(' '));
    }
  };
  send = (method, params = {}) => new Promise((ok, bad) => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); bad(Error('CDP timeout ' + method)); }, 90000);
    waiting.set(id, { ok, bad, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const E = async (exp) => {
    const r = await send('Runtime.evaluate', { expression: exp, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const until = async (exp, ms = 120000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try { if (await E(exp)) return; } catch {}
      await delay(150);
    }
    throw Error('Wait timeout: ' + exp + '\n' + errors.join('\n'));
  };
  const rectOf = async (expr) => await E('(()=>{const el=' + expr + ';if(!el)return null;if(el.scrollIntoView)el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return {x,y,w:r.width,h:r.height,txt:(el.textContent||"").trim().slice(0,50),hit:hit?(hit.tagName+"."+String(hit.className).slice(0,30)+":"+(hit.textContent||"").trim().slice(0,18)):null,ok:!!hit&&(hit===el||el.contains(hit)||hit.contains(el))}})()');
  const clickExpr = async (desc, expr) => {
    await E('try{if(CM.ui&&CM.ui.toasts)CM.ui.toasts.replaceChildren();if(document.getAnimations)document.getAnimations().forEach(a=>{try{a.finish()}catch(e){}})}catch(e){}true');
    const p = await rectOf(expr);
    if (!p || p.w < 1 || p.h < 1) throw Error('Element not visible: ' + desc);
    if (!p.ok) throw Error('Element covered: ' + desc + ' at ' + Math.round(p.x) + ',' + Math.round(p.y) + ' by ' + p.hit);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
    await delay(160);
    return p;
  };
  const clickSel = async (sel) => await clickExpr(sel, 'document.querySelector(' + JSON.stringify(sel) + ')');
  const clickText = async (sel, text) => await clickExpr(sel + ' text=' + text, '[...document.querySelectorAll(' + JSON.stringify(sel) + ')].find(e=>((e.textContent||"").includes(' + JSON.stringify(text) + ')&&!e.disabled))');
  const pass = (msg) => console.log('PASS ' + msg);

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await until('!!window.CM?.ui && !!document.querySelector(".start-menu")', 120000);
  await E('CM.Settings.set("autosave",false);CM.Settings.set("sound",false);CM.Settings.set("gridSnap",false);CM.Settings.set("language","zh-CN");CM.newGame({map:"msnj2027",mode:"challenge",seed:20270101});true');
  await until('!CM.isLoading() && !!CM.game && !CM.game.pending', 240000);
  await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.toasts.replaceChildren();true');
  await delay(300);
  const meta = await E('({map:CM.game.mapId,mode:CM.game.mode,companies:CM.game.companies.map(c=>c.name+":"+c.kind),lines:Object.keys(CM.game.net.lines).length})');
  if (meta.map !== 'msnj2027') throw Error('地图未加载正确 ' + JSON.stringify(meta));
  pass('实机进入宁马滁 2027 挑战局：' + meta.companies.join(' / ') + '，线路 ' + meta.lines + ' 条');

  // ---------------- 7) 真实画布新建线路并确认 ----------------
  await E('CM.ui.closePanel(true);CM.ui.closeScreen();CM.game.cancelDraft();CM.ui.tools.setTool("select");CM.game.setSpeed(0);true');
  const loc = await E('(()=>{const g=CM.game,c=g.city,M=CM.Metro;for(let y=8.5;y<c.H-6;y++)for(let x=8.5;x<c.W-10;x++){if(![x-3,x,x+3].every(u=>M.checkSite(c,u,y,"underground").ok))continue;if(![x-3,x-2,x-1,x,x+1,x+2,x+3].every(u=>c.lu[c.cellAt(u,y)]!==CM.LU.WATER))continue;let r;try{r=g.edit(n=>({start:M.addStation(n,x-3,y,{size:"M",type:"underground"},c)}));}catch(e){continue;}if(!r||!r.start)continue;const before=Object.keys(g.net.lines);CM.ui.startDraw(r.start,"new");CM.R.flyTo(x,y,24);return {x,y,start:r.start,before};}throw Error("No legal construction fixture");})()');
  await until('!CM.R.cam.fly', 20000);
  await delay(300);
  const clickWorld = async (x, y, modifiers = 0) => {
    const p = await E('(()=>{const R=CM.R,p=R.P(' + x + ',' + y + ',R.trackH("underground")),r=R.cv.getBoundingClientRect();const x=r.left+p.x,y=r.top+p.y;if(document.elementFromPoint(x,y)!==R.cv)throw Error("Map gesture covered at "+x+","+y);return {x,y}})()');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1, modifiers });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1, modifiers });
    await delay(350);
  };
  await clickWorld(loc.x, loc.y);
  let draftInfo = await E('(()=>{const g=CM.game,T=CM.tools,d=g.draft;if(!d)return {draft:false,tool:T.tool,chain:T.chain};const ns=Object.values(d.net.stations).length,ng=Object.values(d.net.segments).length;return {draft:true,ns,ng,can:g.canConfirm(),tool:T.tool,chain:T.chain}})()');
  if (!draftInfo.draft) throw Error('真实点击未生成建设草案 ' + JSON.stringify(draftInfo));
  if (draftInfo.ns < 2 || draftInfo.ng < 1) {
    // 部分工具需要再点一次终点站
    await clickWorld(loc.x, loc.y);
    draftInfo = await E('(()=>{const g=CM.game,T=CM.tools,d=g.draft;if(!d)return {draft:false,tool:T.tool,chain:T.chain};return {draft:true,ns:Object.values(d.net.stations).length,ng:Object.values(d.net.segments).length,can:g.canConfirm(),tool:T.tool,chain:T.chain}})()');
  }
  if (draftInfo.ns < 2 || draftInfo.ng < 1 || !draftInfo.can || !draftInfo.can.ok) throw Error('真实画布建线草案不完整 ' + JSON.stringify(draftInfo));
  pass('真实鼠标在画布上点击建线：草案含 ' + draftInfo.ns + ' 站 / ' + draftInfo.ng + ' 区间，可确认');
  await clickSel('[data-act="build.confirm"]');
  await until('!CM.game.draft && !CM.game.pending', 30000);
  const built = await E('(()=>{const g=CM.game;const ids=Object.keys(g.net.lines).filter(id=>' + JSON.stringify(loc.before) + '.indexOf(id)<0);const L=ids.length?g.net.lines[ids[0]]:null;let topo=null;try{topo=ids.length?CM.Metro.lineTopo(g.net,ids[0]).stations.length:0}catch(e){topo=-1}return {ids,name:L&&L.name,sys:L&&(CM.Metro.sysOf?CM.Metro.sysOf(L):L.sys),co:L&&L.coId,grade:L&&L.grade,topo,stations:Object.values(g.net.stations).length,econ:g.econ.funds}})()');
  if (!built.ids.length) throw Error('点击确认建设后未生成新线路');
  if (!(built.topo >= 2)) throw Error('新线路车站不足 2 站：' + JSON.stringify(built));
  if (!/号线$|路$/.test(built.name || '')) throw Error('新线路自动命名异常：' + built.name);
  if (/^3[0-9]\s*号线$/.test(built.name)) throw Error('仍出现 30 几号线命名：' + built.name);
  pass('真实点击确认建设成功：新线路「' + built.name + '」（' + built.sys + '，' + built.grade + '），未出现 30 几号线');
  await E('if (CM.ui.clearCelebrations) CM.ui.clearCelebrations(); if (CM.ui.closeScreen) CM.ui.closeScreen(); window.scrollTo(0,0); true');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 });
  await delay(400);
  await E('CM.ui.closePanel(true); true');
  await delay(200);

  // ---------------- 1) 公司运营四栏目 ----------------
  await E('CM.ui.openTop("companies");true');
  await until('CM.ui._coTab && document.querySelectorAll("#rightPanel .co-tab-btn").length >= 4');
  let tabTxt = await E('[...document.querySelectorAll("#rightPanel .co-tab-btn")].map(e=>e.textContent.trim())');
  for (const k of ['我的本体公司', '投资与股权', '融资中心', '招商与协议']) {
    if (!tabTxt.some((t) => t.includes(k))) throw Error('缺少栏目 ' + k + '：' + JSON.stringify(tabTxt));
  }
  pass('公司运营拆为 4 个独立栏目：' + tabTxt.join(' | '));
  let panelTxt = await E('document.getElementById("rightPanel").innerText');
  if (!panelTxt.includes('公营主网与既有铁路')) throw Error('我的本体公司栏目未显示公营主网与既有铁路');
  await clickText('#rightPanel .co-tab-btn', '投资与股权');
  await until('CM.ui._coTab==="invest"');
  panelTxt = await E('document.getElementById("rightPanel").innerText');
  if (!panelTxt.includes('商业私铁') || !panelTxt.includes('国铁与特许合作')) throw Error('投资与股权栏目内容缺失');
  pass('我的本体公司仅显示本体公司；投资与股权显示国铁/商业私铁');
  // 实际点击投资与股权的「+10%」按钮（选一家可由当前财政承担的私铁）
  const eqPick = await E('(()=>{const g=CM.game,E=g.econ;for(const c of CM.Private.orgs(g)){const q=CM.Private.equityQuote(g,c.id,10,{});if(q&&q.cost<=Math.max(0,E.funds||0))return {id:c.id,name:c.name,cost:q.cost,pct:CM.Companies.ensureEquity(c).govPct||0,funds:E.funds};}return null})()');
  if (eqPick) {
    const cardDbg = await E('(()=>{const cards=[...document.querySelectorAll("#rightPanel .pv-org-card")];const card=cards.find(e=>[...e.querySelectorAll("input")].some(i=>i.value===' + JSON.stringify(eqPick.name) + '));if(!card)return {none:true,cards:cards.map(c=>c.querySelector("input")&&c.querySelector("input").value)};const btn=[...card.querySelectorAll("button")].find(b=>b.textContent.includes("+10%"));return {head:card.textContent.trim().slice(0,80),btn:btn&&btn.textContent.trim()}})()');
    let clickErr = null;
    try {
      await clickExpr('股权 +10% ' + eqPick.name, '(()=>{const card=[...document.querySelectorAll("#rightPanel .pv-org-card")].find(e=>[...e.querySelectorAll("input")].some(i=>i.value===' + JSON.stringify(eqPick.name) + '));return card?[...card.querySelectorAll("button")].find(b=>b.textContent.includes("+10%")):null})()');
    } catch (e) { clickErr = e.message; }
    await delay(450);
    const eqAfter = await E('(()=>{const g=CM.game,c=CM.Companies.get(g,' + eqPick.id + ');return {pct:CM.Companies.ensureEquity(c).govPct,funds:g.econ.funds,toast:(document.querySelector(".toasts")||document.body).innerText.slice(-160)}})()');
    if (clickErr || !(eqAfter.pct > eqPick.pct) || !(eqAfter.funds < eqPick.funds)) throw Error('投资与股权 +10% 点击未生效：' + JSON.stringify({ eqPick, eqAfter, cardDbg, clickErr }));
    pass('投资与股权真实点击「+10%」：' + eqPick.name + ' 持股 ' + eqPick.pct + '% → ' + eqAfter.pct + '%，扣款 ' + Math.round(eqPick.cost) + ' 万');
  } else {
    pass('投资与股权当前财政不足以示范增持（跳过实际扣款点击）');
  }

  // ---------------- 2) 融资中心：真实点击借入 / 展期 / 偿还 ----------------
  await clickText('#rightPanel .co-tab-btn', '融资中心');
  await until('CM.ui._coTab==="finance"');
  panelTxt = await E('document.getElementById("rightPanel").innerText');
  for (const k of ['公营主网 · 城市财政债券', '私营铁路 · 商业贷款', '全网未来 10 年偿债预测']) {
    if (!panelTxt.includes(k)) throw Error('融资中心缺少：' + k);
  }
  const privBefore = await E('(()=>{const g=CM.game,c=g.companies.find(x=>x.kind==="private");CM.Finance.migrate(g);return {id:c.id,name:c.name,cash:c.fin.cash,loans:CM.Finance.list(g,"co:"+c.id).filter(x=>!x.done).length}})()');
  const borrowed = await clickText('#rightPanel button', '借入');
  await delay(400);
  const privAfter = await E('(()=>{const g=CM.game,c=g.companies.find(x=>x.kind==="private");return {cash:c.fin.cash,loans:CM.Finance.list(g,"co:"+c.id).filter(x=>!x.done).map(x=>({id:x.id,rem:x.remaining,term:x.term,rate:x.rate})),note:c.fin.lastNote}})()');
  if (privAfter.loans.length !== privBefore.loans + 1) throw Error('点击借入未生成贷款：' + JSON.stringify({ privBefore, privAfter, button: borrowed.txt }));
  if (!(privAfter.cash > privBefore.cash)) throw Error('借款后公司现金未到账');
  pass('融资中心真实点击「借入」：' + privBefore.name + ' 新增贷款 ' + privAfter.loans[0].id + '，' + Math.round(privAfter.loans[0].rem) + ' 万，年利率 ' + (privAfter.loans[0].rate * 100).toFixed(2) + '%');
  const cashBeforeRefi = privAfter.cash;
  await clickText('#rightPanel button', '展期置换');
  await delay(400);
  const afterRefi = await E('(()=>{const g=CM.game,c=g.companies.find(x=>x.kind==="private");const l=c.fin.loans.find(x=>!x.done);return {cash:c.fin.cash,refinanced:l?l.refinanced:0,rate:l?l.rate:0,term:l?l.termMonths:0,paid:l?l.paidMonths:0}})()');
  if (!afterRefi.refinanced || !(afterRefi.cash < cashBeforeRefi)) throw Error('展期置换未生效或未扣手续费 ' + JSON.stringify(afterRefi));
  pass('融资中心真实点击「展期置换」：重置为 ' + afterRefi.term + ' 个月 / 年利率 ' + (afterRefi.rate * 100).toFixed(2) + '%，已扣 0.5% 手续费');
  const remBeforePay = await E('(()=>{const g=CM.game,c=g.companies.find(x=>x.kind==="private");const l=c.fin.loans.find(x=>!x.done);return l?l.remaining:0})()');
  await clickText('#rightPanel button', '偿还 ');
  await delay(400);
  const afterPay = await E('(()=>{const g=CM.game,c=g.companies.find(x=>x.kind==="private");return {cash:c.fin.cash,active:CM.Finance.list(g,"co:"+c.id).filter(x=>!x.done).length}})()');
  const remAfterPay = await E('(()=>{const g=CM.game,c=g.companies.find(x=>x.kind==="private");const l=c.fin.loans.find(x=>x.paidMonths!=null&&x.id&&x.remaining>0&&!x.done);return l?l.remaining:0})()');
  if (!(afterPay.cash < privAfter.cash) || afterPay.active >= privAfter.loans.length) throw Error('真实点击偿还后债务未减少 ' + JSON.stringify({ remBeforePay, afterPay }));
  pass('融资中心真实点击「偿还」：贷款余额下降，当前未到期贷款 ' + afterPay.active + ' 笔');

  // 公营发债弹窗可打开
  await clickText('#rightPanel button', '发行融资');
  await until('!!document.querySelector(".bond-dlg")', 10000);
  pass('融资中心公营「发行融资」弹窗可正常打开');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await delay(300);
  await E('if(CM.ui.screen)CM.ui.closeScreen();true');

  // ---------------- 3) 协议与补贴栏目 ----------------
  await clickText('#rightPanel .co-tab-btn', '招商与协议');
  await until('CM.ui._coTab==="deals"');
  await clickText('#rightPanel .co-tab-btn', '协议与补贴');
  await delay(250);
  panelTxt = await E('document.getElementById("rightPanel").innerText');
  if (!panelTxt.includes('公司对换乘协议')) throw Error('协议与补贴栏目内容缺失');
  pass('招商与协议栏目：招商与提案 / 协议与补贴均可打开');

  // ---------------- 4) 财政与经济的融资入口迁移 ----------------
  await E('CM.ui.openTop("money");true');
  await until('CM.ui.stack.some(x=>x.kind==="finance") && !!document.querySelector("#rightPanel .fin-body button")');
  await delay(500);
  const finTabs = await E('[...document.querySelectorAll("#rightPanel .tab, #rightPanel [role=tab], #rightPanel .p-tabs button")].map(e=>e.textContent.trim()).filter(Boolean)');
  panelTxt = await E('document.getElementById("rightPanel").innerText');
  if (panelTxt.includes('融资页签') || /(^|\n)\s*融资\s*(\n|$)/.test(panelTxt)) throw Error('财政页仍保留融资页签');
  if (!panelTxt.includes('前往「融资中心」')) throw Error('财政概况缺少融资中心入口');
  await clickText('#rightPanel button', '前往「融资中心」');
  await until('CM.ui.stack[CM.ui.stack.length-1].kind==="companies" && CM.ui._coTab==="finance"');
  pass('财政与经济已移除融资页签，并通过「前往融资中心」跳转到公司运营融资中心');

  // ---------------- 5) 图层实际点击切换 ----------------
  await E('CM.ui.closePanel(true);CM.ui.closeScreen();CM.game.cancelDraft();true');
  await delay(250);
  const layerCases = [['人口密度', 'pop'], ['区域经济', 'econ'], ['道路拥堵', 'cong'], ['背景交通', 'bgt'], ['地铁覆盖', 'cover'], ['车站客流', 'station'], ['商业开发', 'tod'], ['公司归属', 'co']];
  for (const [label, id] of layerCases) {
    if (!(await E('CM.ui.layerPanelOpen()'))) await clickSel('#dock .dockbtn.layers');
    await until('CM.ui.layerPanelOpen()');
    await clickExpr('layer ' + label, 'document.querySelector(' + JSON.stringify('#layerPanel .lp-btn[aria-label="' + label + '"]') + ')');
    await delay(250);
    const cur = await E('CM.ui.layer');
    if (cur !== id) throw Error('图层 ' + label + ' 点击后未生效：' + cur);
  }
  pass('图层面板实际点击 8 个图层切换均生效：' + layerCases.map((x) => x[0]).join(' / '));
  // 轨道制式卡片
  if (!(await E('CM.ui.layerPanelOpen()'))) await clickSel('#dock .dockbtn.layers');
  await until('CM.ui.layerPanelOpen()');
  await clickExpr('轨道制式', 'document.querySelector("#layerPanel .lp-btn[aria-label^=\\"轨道制式\\"]")');
  await delay(250);
  if (!(await E('CM.ui.modeCardOpen()'))) throw Error('轨道制式卡片未打开');
  await E('CM.ui.toggleModeCard(false);true');
  pass('图层面板内轨道制式独立卡片可打开');

  // ---------------- 6) 视图切换 ----------------
  const viewBefore = await E('({d3:CM.R.is3D?CM.R.is3D():null})');
  await clickSel('[data-act="view.toggle"]');
  await delay(700);
  const viewAfter = await E('({d3:CM.R.is3D?CM.R.is3D():null,under:CM.R.under})');
  await clickSel('[data-act="view.toggle"]');
  await delay(500);
  if (viewBefore.d3 !== null && viewAfter.d3 === viewBefore.d3) throw Error('2D/2.5D 切换未生效 ' + JSON.stringify({ viewBefore, viewAfter }));
  pass('左下视图按钮真实点击可切换 2D/2.5D（' + viewBefore.d3 + ' → ' + viewAfter.d3 + '）');
  await clickSel('[data-act="view.under"]');
  await delay(350);
  await clickSel('[data-act="view.under"]');
  await delay(300);
  pass('地下视图开关真实点击无异常');

  if (errors.length) throw Error('浏览器运行期间出现错误：\n' + [...new Set(errors)].join('\n'));
  pass('全程无未捕获异常 / 控制台错误');
  console.log('\nALL PASS UI-b69');
} catch (err) {
  console.error('FAILED:', err && err.stack || err);
  try { if (send) { const shot = await send('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(process.cwd(), 'scripts', '_b69_failure.png'), Buffer.from(shot.data, 'base64')); } } catch {}
  process.exitCode = 1;
} finally {
  try { if (send) await Promise.race([send('Browser.close').catch(() => {}), delay(1500)]); } catch {}
  try { if (ws) ws.close(); } catch {}
  try { edge.kill(); } catch {}
  try { server.closeAllConnections(); } catch {}
  await new Promise((r) => server.close(r));
  try { await fs.rm(task, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch {}
}
