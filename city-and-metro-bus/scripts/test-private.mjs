// 私营铁路公司 2.0（v4.04）端到端验证：
//   命名（含双城剧本）/ 多私企竞标 / 自建规划审批与自建计数修复 / VGF 联合投资 /
//   车队隔离与私铁初配购车 / 公私严格分账 / PPP 期满解锁 owner / 危机纾困与收购国有化 / 存档
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const scripts = [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const f of scripts) { await load(f); if (f === 'js/save.js') break; }
const C = c.CM; C.ui = { todInfo: function () { return null; } };
for (const f of ['settings', 'icons', 'fleet', 'pages', 'render', 'sites', 'scenery']) { try { await load('js/' + f + '.js'); } catch (e) {} }

let fail = 0; const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };
function boot(mapId) {
  C.useMap(mapId);
  const g = C.Game.create({ mode: 'challenge', seed: 20300101 });
  if (C.Fleet) C.Fleet.ensure(g, true);
  try { g.refreshOperations(); } catch (e) {}
  try { g.model.computeDaily(); } catch (e) {}
  return g;
}

// ---------- 1. 命名（含双城剧本与多私企防重名） ----------
const g1 = boot('ms30');
ok(C.Private.enabled(g1), 'ms30 启用私营公司');
const org1 = C.Private.org(g1);
ok(!!org1 && org1.name === '宁马轨道交通', 'ms30 首家私铁名为「宁马轨道交通」（得到 ' + (org1 && org1.name) + '）');
ok(!!org1 && org1.kind === 'private' && org1.style === 'trunk', '首家公司标记为 private / trunk');
const seed1 = org1.fin.cash;
ok(seed1 > 0, '初始自有资金 ' + Math.round(seed1) + ' 万元');

const g2 = boot('nj');
const org2 = C.Private.org(g2);
ok(!!org2 && org2.name !== '宁马轨道交通', '南京图私铁不叫宁马（得到 ' + (org2 && org2.name) + '）');

const g3 = boot('hx27');
const org3 = C.Private.org(g3);
ok(!!org3 && org3.name === '宁马轨道交通', '和县图首家私铁叫「宁马轨道交通」（得到 ' + (org3 && org3.name) + '）');

// ---------- 2. 自建规划审批 + 车队隔离 + 自建计数防双重计数 ----------
const g = g1, org = org1, P = C.Private;
const s = C.PPP.ensure(g);
g.priv.base = g.ym();
const pick = C.AIRoute.choose(g, org.id, { tryN: 8, style: org.style });
ok(!!pick && !!pick.route, '找到可修走廊 ' + (pick ? pick.route.km.toFixed(1) + ' km (' + pick.route.type + '/' + pick.route.size + ')' : ''));
const capex = pick ? pick.est.cost : 0;
org.fin.cash = capex * 1.25;
// 默认开启规划审批（selfApproval: true）
const rPerm = P.review(g, org, g.ym());
ok(!!rPerm && rPerm.permit === true && s.props.length === 1 && s.props[0].kind === 'self', '默认提交自建规划许可待批（不跳过玩家审批）');
const signPerm = C.PPP.sign(g, s.props[0]);
ok(signPerm.ok && signPerm.self === true, '核发规划许可后正式开工自建');
const selfCt = s.contracts.find(k => k.funded === 'self');
ok(!!selfCt && selfCt.state === 'build', '自建合同进入施工');
ok(Math.abs(org.fin.cash - capex * 0.25) < 1, '造价从私铁自有资金扣除');
ok(P.selfBuilding(g, org) === 1 && P.selfLines(g, org) === 0, '在建自建计数准确（在建1 / 已通车0）');
ok(s.cdUntil === 0, '自建开工不占用政府 PPP 冷却期');

// 完工通车 -> 私铁自带初始车队，不花玩家一分钱
const govFundsBefore = g.econ.funds;
const trainsBefore = g.fleet.trains.length;
g.clock.y = 2040; g.clock.m = 1;
C.PPP.monthly(g);
const done = s.contracts.find(k => k.id === selfCt.id);
ok(done.state === 'run', '自建工期满后转为运营');
const line = done.lineId != null ? g.net.lines[done.lineId] : null;
ok(!!line && line.owner === org.id && line.coId === org.id && line.funded === 'self', '线路产权、归属与 funded 标记正确');
ok(P.selfLines(g, org) === 1 && P.selfBuilding(g, org) === 0, '通车后自建计数无双重计数（1+0=1）');
ok(g.fleet.trains.length > trainsBefore, '私铁通车自动配属初始列车（+' + (g.fleet.trains.length - trainsBefore) + ' 列）');
ok(Math.abs(g.econ.funds - govFundsBefore) < 0.01, '私铁配车不花玩家建设资金');
ok(C.Fleet.isPrivateLine(g, done.lineId) === true, 'Fleet.isPrivateLine 修复后正确识别私铁线');
const ap = C.Fleet.allocPlan(g);
ok(!ap.needs.some(n => n.lid === done.lineId), 'Fleet.allocPlan 跳过私铁线路，不挪用玩家列车');

// ---------- 3. VGF 混合融资（自有资金 35%~100% 造价） ----------
s.contracts.forEach(k => { if (k.funded !== 'self') k.state = 'ended'; });
s.props.length = 0;
s.cdUntil = 0;
const pickV = C.AIRoute.choose(g, org.id, { tryN: 8, style: org.style });
if (pickV && pickV.ok) {
  org.fin.cash = pickV.est.cost * 0.55;
  const rVgf = P.review(g, org, g.ym() + 6);
  ok(!!rVgf && rVgf.ok && s.props.length === 1 && s.props[0].kind === 'vgf', '资金在 35%~100% 时自动提出 VGF 联合投资');
  ok(s.props[0].bid.selfEquity > 0, 'VGF 提案含私铁自筹资本金 ' + Math.round(s.props[0].bid.selfEquity));
  s.props.length = 0;
} else {
  console.log('SKIP VGF 分支：无更多走廊');
}

// ---------- 4. 多私企进驻 + 同走廊 PPP 竞标 + 期满移交解锁 owner ----------
const orgB = P.addPrivate(g, 'suburb');
ok(!!orgB && orgB.kind === 'private' && orgB.name !== org.name, '引入第 2 家竞争私铁「' + (orgB && orgB.name) + '」（郊区快线型）');
org.fin.cash = 1;
orgB.fin.cash = 1;
s.cdUntil = 0;
const rBid = C.PPP.propose(g, org.id);
if (rBid && rBid.ok && rBid.prop) {
  ok(Array.isArray(rBid.prop.bids) && rBid.prop.bids.length >= 2, '多私企存在时自动生成 ' + (rBid.prop.bids ? rBid.prop.bids.length : 0) + ' 家同走廊竞标报价');
  const firstOrg = rBid.prop.orgId;
  ok(C.PPP.selectBidder(g, rBid.prop, 1) && rBid.prop.orgId !== firstOrg, '玩家可自由切换中标私企');
  // 签约 → 完工 → 25 年特许期满移交政府，校验 L.owner 清零
  rBid.prop.apM = Math.min(rBid.prop.apM, C.PPP.headroom(g) * 0.5);
  const sg = C.PPP.sign(g, rBid.prop);
  ok(sg.ok && !!sg.contract, '竞标 PPP 签约成功');
  g.clock.y = 2050; C.PPP.monthly(g);
  const pppLineId = sg.contract.lineId;
  ok(sg.contract.state === 'run' && pppLineId != null, 'PPP 线建成通车');
  ok(P.selfLines(g, C.Companies.get(g, sg.contract.orgId)) <= 1, 'PPP 线不被误计入 selfLines');
  g.clock.y = 2085; C.PPP.monthly(g);
  ok(sg.contract.state === 'ended' && g.net.lines[pppLineId].owner === 0 && g.net.lines[pppLineId].coId === 0, 'PPP 特许期满移交政府后 L.owner 与 L.coId 同步清零解锁编辑');
} else {
  console.log('SKIP 多企竞标分支：' + (rBid && rBid.why));
}

// ---------- 5. 公私严格分账校验 ----------
g.refreshOperations();
try { g.model.computeDaily(); } catch (e) {}
const daily = g.model.dailyFor('wd');
if (daily && daily.ready && daily.byCo && (daily.byCo[org.id] || 0) > 0) {
  const fullFareWan = daily.fare / 10000;
  const privFareWan = (daily.byCo[org.id] || 0) / 10000;
  const f0 = g.econ.cur.fare || 0;
  g.econ.day(daily, g.compiled, g.clock.y, 'wd', 0, null, g);
  const addedFare = (g.econ.cur.fare || 0) - f0;
  ok(Math.abs(addedFare - Math.max(0, fullFareWan - privFareWan)) < 0.05, '公私严格分账：政府每日票款剔除私铁自收部分');
}

// ---------- 6. 财务危机 -> 纾困 & 单线收购国有化 ----------
org.fin.cash = -Math.max(500000, P.seed(g, 0) * 0.5);
P.settle(g, org);
ok(org.fin.distress === true, '私铁现金深度告负时触发财务危机标记');
g.econ.funds = Math.max(g.econ.funds, 5000000);
const bail = P.bailout(g, org.id);
ok(bail.ok && org.fin.distress === false && org.fin.cash > 0, '政府财政纾困化解私铁危机');
const buyoutPrice = P.buyoutValue(g, done.lineId);
ok(buyoutPrice >= 5000, '单条私营线路收购估值合理（' + Math.round(buyoutPrice) + ' 万元）');
const buyRes = P.buyoutLine(g, done.lineId);
ok(buyRes.ok && g.net.lines[done.lineId].owner === 0 && g.net.lines[done.lineId].coId === 0, '单条私营线路收购国有化后完全归公可编辑');

// ---------- 7. 空网剧本（ms 2000）自由报建兼容 + 存档 ----------
const g4 = boot('ms');
const org4 = C.Private.org(g4);
g4.coRule.selfApproval = false;
ok(Object.keys(g4.net.stations).length === 0, 'ms 2000 开局确实没有车站');
g4.priv.base = g4.ym();
org4.fin.cash = 1e9;
const r4 = C.Private.review(g4, org4, g4.ym());
ok(!!r4 && r4.self, '自由报建模式下空网剧本私铁直接自建第一条线');
g4.clock.y = 2005; g4.clock.m = 1;
C.PPP.monthly(g4);
ok(C.Private.selfLines(g4, org4) === 1, '空网剧本自建线正常通车');

const ser = g.serialize ? g.serialize() : null;
ok(!!ser && !!ser.priv, '存档包含 priv 字段');
ok(!!ser && ser.companies.some(x => x.kind === 'private' && x.fin && x.fin.cash != null), '存档保留私营公司与自有资金');

console.log(fail ? ('FAILED ' + fail) : 'ALL PASS');
process.exit(fail ? 1 : 0);
