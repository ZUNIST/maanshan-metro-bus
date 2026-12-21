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
ok(!!pick && pick.route.km >= 4.5, 'AI 地铁线路达到中等长度（' + (pick ? pick.route.km.toFixed(1) : 0) + ' km，' + (pick ? pick.route.stations.length : 0) + ' 站）');
const capex = pick ? pick.est.cost : 0;
org.fin.cash = capex * 1.25;
// 默认开启规划审批（selfApproval: true）
const rPerm = P.review(g, org, g.ym());
ok(!!rPerm && rPerm.permit === true && s.props.length === 1 && s.props[0].kind === 'self', '默认提交自建规划许可待批（不跳过玩家审批）');
const trainsBefore = g.fleet.trains.length;
const signPerm = C.PPP.sign(g, s.props[0]);
ok(signPerm.ok && signPerm.self === true, '核发规划许可后正式开工自建');
const selfCt = s.contracts.find(k => k.funded === 'self');
ok(P.buildMonthsFor(g, 'metro', 20) === 0, '统一核准即通车：buildMonthsFor 恒返回 0');
ok(!!selfCt && selfCt.state === 'run', '自建合同核准后立即通车（state === run）');
const centralRate = C.Private.centralMatchRate(g);
const expectedCash = capex * 1.25 - Math.round(capex * (1 - centralRate));
ok(Math.abs(org.fin.cash - expectedCash) < 2, '造价扣除中央配套后从私铁自有资金扣款');
ok(P.selfBuilding(g, org) === 0 && P.selfLines(g, org) === 1, '自建计数准确（在建0 / 已通车1）');
ok(s.cdUntil === 0, '自建开工不占用政府招标冷却期');

// 完工通车 -> 私铁自带初始车队，不花玩家一分钱
const govFundsBefore = g.econ.funds;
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

// ---------- 3. 合作招标：默认一次性股权投资 + 单次拨款 + PPP 切换 + 立即通车 ----------
s.contracts.forEach(k => { if (k.funded !== 'self') k.state = 'ended'; });
s.props.length = 0;
s.cdUntil = 0;
const pickV = C.AIRoute.choose(g, org.id, { tryN: 8, style: org.style });
if (pickV && pickV.ok) {
  org.fin.cash = pickV.est.cost * 0.30;
  const rCoop = P.review(g, org, g.ym() + 6);
  ok(!!rCoop && rCoop.ok && s.props.length === 1 && s.props[0].kind === 'equity', '自有资金不足时默认提出「一次性股权投资」（0月付）');
  const eqUp = s.props[0].upfront;
  ok(eqUp > 0 && s.props[0].apM === 0 && s.props[0].bid.centralGrant > 0, '股权投资含中央配套且 0 月付（一次出资 ' + Math.round(eqUp) + ' 万）');
  ok(C.PPP.setKind(g, s.props[0], 'grant') && s.props[0].kind === 'grant' && s.props[0].apM === 0 && s.props[0].upfront < eqUp, '可一键切换为更便宜的「单次建设拨款」');
  C.PPP.setKind(g, s.props[0], 'equity');
  g.coRule.privBuildSpeed = 'instant';
  s.props[0].buildMonths = 0;
  g.econ.funds = Math.max(g.econ.funds, eqUp + 100000);
  const fBeforeEq = g.econ.funds;
  const signEq = C.PPP.sign(g, s.props[0]);
  ok(signEq.ok && signEq.instant === true && signEq.contract.state === 'run', '立即通车模式下核准股权投资当场通车');
  ok(Math.abs((fBeforeEq - g.econ.funds) - eqUp) < 1, '股权投资仅扣除一次性建设出资，无长期负债');
  ok(signEq.contract.lineId != null && g.net.lines[signEq.contract.lineId].funded === 'equity', '股权投资线路标记与产权正确');
} else {
  console.log('SKIP 合作招标分支：无更多走廊');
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
  // 签约（切回 PPP 模式以测试 25 年特许期满移交）
  C.PPP.setKind(g, rBid.prop, 'ppp');
  rBid.prop.buildMonths = 6;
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

// ---------- 8. v4.07 新增：10 家私企上限 + 中央财政无条件支援（不动玩家） + 马鞍山公交/电车落地 ----------
while (C.Private.orgs(g).length < 10) {
  const added = C.Private.addPrivate(g, undefined, true);
  if (!added) break;
}
const allOrgs = C.Private.orgs(g);
const uniqNames = new Set(allOrgs.map(x => x.name));
ok(allOrgs.length === 10 && uniqNames.size === 10, '支持引入至多 10 家私营交通公司且全部不重名（当前 ' + allOrgs.length + ' 家）');

// v5.62 国家对私铁补贴：「基准 50% + 年度自动调节」，允许亏损但不是总亏
const fBeforeCentral = g.econ.funds;
orgB.fin.cash = 1000;
C.Private.settle(g, orgB);
ok(Math.abs(g.econ.funds - fBeforeCentral) < 0.01, '中央财政支援不扣除玩家一分钱');
{
  const origPnl = C.Clearing.pnl;
  // 有运营缺口的合成损益（缺口 1000）：政府按 35% 补 350，公司自身仍亏 650
  C.Clearing.pnl = function () { const o = {}; o[orgB.id] = { fare: 100, commerce: 0, cost: 1100, gap: 1000, sub: 350, net: -650 }; return o; };
  // 1) 缺省按基准 50% 补：公司仍自担一部分亏损（不是全额保本）
  Object.assign(orgB.fin, { cash: 1000000, centralRate: undefined, yrNet: 0, yrMonths: 0 });
  C.Private.settle(g, orgB);
  ok(orgB.fin.centralMonth === Math.round(1000 * C.Private.PRIV_RATE_INIT) && orgB.fin.bookNet < 0,
    '私铁默认按缺口 50% 补贴，仍自担亏损（补贴 ' + orgB.fin.centralMonth + '，补贴后净利 ' + Math.round(orgB.fin.bookNet) + '）');
  // 2) 亏损满 12 个月后，国家补贴率上调一档（+8%）
  Object.assign(orgB.fin, { cash: 1000000, centralRate: 0.5, yrNet: 0, yrMonths: 0 });
  for (let k = 0; k < 12; k++) C.Private.settle(g, orgB);
  ok(Math.abs(orgB.fin.centralRate - 0.58) < 1e-6, '亏损一年后国家补贴率自动上调一档（50% → ' + Math.round(orgB.fin.centralRate * 100) + '%）');
  // 3) 盈利一年后补贴率下调一档（−8%），盈利公司不领补贴
  C.Clearing.pnl = function () { const o = {}; o[orgB.id] = { fare: 2000, commerce: 0, cost: 1100, gap: -900, sub: 0, net: 900 }; return o; };
  Object.assign(orgB.fin, { cash: 1000000, centralRate: 0.8, yrNet: 0, yrMonths: 0 });
  for (let k = 0; k < 12; k++) C.Private.settle(g, orgB);
  ok(Math.abs(orgB.fin.centralRate - 0.72) < 1e-6, '盈利一年后国家补贴率自动下调一档（80% → ' + Math.round(orgB.fin.centralRate * 100) + '%）');
  ok(orgB.fin.centralMonth === 0, '盈利（无缺口）的私铁不领国家补贴');
  // 4) 上限封顶 80%：无政府补贴且亏损时（即使国家补 80% 仍亏），补贴率最多升到 80%
  C.Clearing.pnl = function () { const o = {}; o[orgB.id] = { fare: 100, commerce: 0, cost: 1100, gap: 1000, sub: 0, net: -1000 }; return o; };
  Object.assign(orgB.fin, { cash: 100000000, centralRate: 0.8, yrNet: 0, yrMonths: 0 });
  for (let k = 0; k < 12; k++) C.Private.settle(g, orgB);
  ok(Math.abs(orgB.fin.centralRate - 0.8) < 1e-6 && orgB.fin.bookNet < 0, '国家补贴率封顶 80%：长期亏损也不会被无限兜底（仍自担 ' + Math.round(-orgB.fin.bookNet) + '/月）');
  C.Clearing.pnl = origPnl;
}

// 马鞍山中小城：公私合建公交与有轨电车当场落地并自动配属对应制式车辆
const gms = boot('ms');
gms.econ.funds = 1000000;
const busOrg = C.Private.addPrivate(gms, 'bus', true);
const tramOrg = C.Private.addPrivate(gms, 'tram', true);
ok(!!busOrg && !!tramOrg, '马鞍山地图成功引入骨干公交与有轨电车私企');
const busPropR = C.PPP.propose(gms, busOrg.id, null, { sys: 'bus', kind: 'grant' });
if (busPropR && busPropR.ok && busPropR.prop) {
  ok(busPropR.prop.buildMonths === 0, '公交招标提案核准工期固定为 0');
  ok(busPropR.prop.route.km >= 6.0, '马鞍山公交干线较长（' + busPropR.prop.route.km.toFixed(1) + ' km，' + busPropR.prop.route.stations.length + ' 站）');
  if ((busPropR.prop.bid.onRoad || 0) >= 0.45) {
    ok(busPropR.prop.bid.roadDiscount > 0 && busPropR.prop.bid.capex < busPropR.prop.bid.rawCost && busPropR.prop.bid.roadSaved > 0,
      '沿路敷设公交触发建设费用减免（减免 ' + Math.round(busPropR.prop.bid.roadDiscount * 100) + '%，省 ' + Math.round(busPropR.prop.bid.roadSaved) + ' 万）');
  }
  const bsSign = C.PPP.sign(gms, busPropR.prop);
  ok(bsSign.ok && bsSign.instant === true && C.Metro.sysOf(gms.net.lines[bsSign.contract.lineId]) === 'bus', '马鞍山公交单次拨款核准即刻通车');
  const busSegs = Object.values(gms.net.segments).filter(sg => sg.line === bsSign.contract.lineId);
  const bentSegs = busSegs.filter(sg => sg.pts && sg.pts.length > 0);
  ok(bentSegs.every(sg => sg.curve === 'smooth'), '有折点的区间已启用 smooth 平滑曲线');
  const bTrains = gms.fleet.trains.filter(t => t.line === bsSign.contract.lineId);
  ok(bTrains.length > 0 && bTrains.every(t => C.Fleet.sysOfModel(C.Fleet.model(t.model)) === 'bus'), '私营公交线自动配属公交车型（' + bTrains.length + ' 辆）');
}
gms.ppp.cdUntil = 0;
const tramPropR = C.PPP.propose(gms, tramOrg.id, null, { sys: 'tram', kind: 'equity' });
if (tramPropR && tramPropR.ok && tramPropR.prop) {
  ok(tramPropR.prop.route.km >= 4.2, '马鞍山有轨电车达到中等长度（' + tramPropR.prop.route.km.toFixed(1) + ' km，' + tramPropR.prop.route.stations.length + ' 站）');
  const trSign = C.PPP.sign(gms, tramPropR.prop);
  ok(trSign.ok && trSign.instant === true && C.Metro.sysOf(gms.net.lines[trSign.contract.lineId]) === 'tram', '马鞍山有轨电车股权投资核准即刻通车');
  const tTrains = gms.fleet.trains.filter(t => t.line === trSign.contract.lineId);
  ok(tTrains.length > 0 && tTrains.every(t => C.Fleet.sysOfModel(C.Fleet.model(t.model)) === 'tram'), '私营有轨电车线自动配属电车车型（' + tTrains.length + ' 列）');
}

const ser = g.serialize ? g.serialize() : null;
ok(!!ser && !!ser.priv, '存档包含 priv 字段');
ok(!!ser && ser.companies.some(x => x.kind === 'private' && x.fin && x.fin.cash != null), '存档保留私营公司与自有资金');

// ---------- 9. 私营交通 3.0：手动私铁规划模式 & 董事会审查 & 双向产权隔离 ----------
{
  const gm = boot('ms');
  const M = C.Metro;
  const Pm = C.Private;
  const orgM = Pm.org(gm);
  const psM = Pm.ensure(gm);
  ok(psM.autoPropose === false, '私铁 3.0 默认关闭后台自动随机提案（autoPropose === false）');
  gm.priv.base = gm.ym() - 6;
  const propsBefore = C.PPP.ensure(gm).props.length;
  Pm.monthly(gm);
  ok(C.PPP.ensure(gm).props.length === propsBefore, '关闭自动提案时 monthly 不再随机生成提案');

  // 选取 3 个高密度开放陆地格子用于手动绘线（优先借助 AIRoute 走廊坐标，确保避开水体与未开放区）
  const pickGuide = C.AIRoute.choose(gm, orgM.id, { tryN: 4, style: orgM.style });
  let pA, pB, pC;
  if (pickGuide && pickGuide.route && pickGuide.route.stations && pickGuide.route.stations.length >= 3) {
    const sts = pickGuide.route.stations;
    pA = { x: sts[0].x, y: sts[0].y };
    pB = { x: sts[1].x, y: sts[1].y };
    pC = { x: sts[2].x, y: sts[2].y };
  } else {
    const cands = [];
    for (let y = 2; y < gm.city.rows - 2; y += 2) {
      for (let x = 2; x < gm.city.cols - 2; x += 2) {
        const idx = y * gm.city.cols + x;
        if (gm.city.landFrac[idx] >= 0.8 && !gm.city.cellLocked(idx)) {
          const d = ((gm.city.pop && gm.city.pop[idx]) || 0) + ((gm.city.jobs && gm.city.jobs[idx]) || 0);
          cands.push({ x: x + 0.5, y: y + 0.5, d });
        }
      }
    }
    cands.sort((a, b) => b.d - a.d);
    pA = cands[0];
    pB = cands.find(p => Math.hypot(p.x - pA.x, p.y - pA.y) >= 3 && Math.hypot(p.x - pA.x, p.y - pA.y) <= 7) || { x: pA.x + 4, y: pA.y };
    pC = cands.find(p => Math.hypot(p.x - pB.x, p.y - pB.y) >= 3 && Math.hypot(p.x - pB.x, p.y - pB.y) <= 7 && Math.hypot(p.x - pA.x, p.y - pA.y) >= 5) || { x: pB.x + 4, y: pB.y };
  }

  // 先在政府模式下建一条公营线，用于后续测试产权隔离
  gm.econ.funds = 2000000;
  gm.edit(n => {
    const s1 = M.addStation(n, pA.x, pA.y, { type: 'surface', size: 'M' }, gm.city);
    const s2 = M.addStation(n, pB.x, pB.y, { type: 'surface', size: 'M' }, gm.city);
    const lid = M.newLine(n, '公营一号线', 'metro');
    M.addSegment(n, lid, s1, s2, [], 'surface');
  });
  const pubRes = gm.confirmDraft();
  ok(pubRes.ok, '政府自建公营线正常通过确认');
  const pubLid = Object.keys(gm.net.lines)[0];

  // 进入私企规划模式
  const ent = Pm.enterPlan(gm, orgM.id);
  ok(ent.ok && Pm.planOrg(gm).id === orgM.id, '成功进入【' + orgM.name + '】手动规划模式');

  // 产权隔离：私企模式下尝试修改公营线必须被拦截
  gm.edit(n => {
    const sNew = M.addStation(n, pC.x, pC.y, { type: 'surface', size: 'M' }, gm.city);
    const tp = M.lineTopo(n, pubLid);
    const tail = tp.stations[tp.stations.length - 1];
    M.addSegment(n, pubLid, tail, sNew, [], 'surface');
  });
  const guardPub = gm.canConfirm();
  ok(!guardPub.ok && guardPub.reason.indexOf('不可修改公营') >= 0, '产权隔离：私企规划模式下修改公营线被拦截（' + guardPub.reason + '）');
  // 有未提交草案时禁止直接退出
  const blockExit = Pm.exitPlan(gm, false);
  ok(!blockExit.ok, '存在未提交草案时禁止直接退出私铁规划模式');
  gm.cancelDraft();
  ok(Pm.exitPlan(gm, false).ok, '放弃草案后可正常退出私铁规划模式');

  // 重新进入私企规划模式，手动建一条高密度地面公交线，验证全额自筹
  Pm.enterPlan(gm, orgM.id);
  orgM.fin.cash = 500000;
  const govBeforeSelf = gm.econ.funds;
  gm.edit(n => {
    const s1 = M.addStation(n, pA.x + 0.3, pA.y + 0.3, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const s2 = M.addStation(n, pB.x + 0.3, pB.y + 0.3, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const s3 = M.addStation(n, pC.x, pC.y, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const lid = M.newLine(n, '宁马手绘1路', 'bus');
    n.lines[lid].color = orgM.color;
    M.addSegment(n, lid, s1, s2, [], 'surface');
    M.addSegment(n, lid, s2, s3, [], 'surface');
  });
  const canSelf = gm.canConfirm();
  ok(canSelf.ok && canSelf.priv && canSelf.priv.gap === 0 && canSelf.priv.govUpfront === 0,
    '手动规划高回报走廊通过董事会审查且全额自筹（本市 0 元，中央配套 ' + (canSelf.priv ? Math.round(canSelf.priv.centralGrant) : 0) + '）');
  const trainsBeforeManual = gm.fleet.trains.length;
  const cashBeforeManual = orgM.fin.cash;
  const cfSelf = gm.confirmDraft();
  ok(cfSelf.ok, '手动私铁规划全额自筹确认建设成功');
  ok(Math.abs(gm.econ.funds - govBeforeSelf) < 0.01, '全额自筹落地不扣本市财政资金（含车队费用）');
  ok(orgM.fin.cash < cashBeforeManual, '从私铁自有现金扣除自筹款');
  const privLid = Object.keys(gm.net.lines).find(id => id !== pubLid);
  const privL = gm.net.lines[privLid];
  ok(!!privL && privL.owner === orgM.id && privL.coId === orgM.id && privL.funded === 'self', '手绘新线产权与 funded 标记正确归属私企');
  ok(gm.fleet.trains.length > trainsBeforeManual, '手绘私铁线自动配属初始车队（+' + (gm.fleet.trains.length - trainsBeforeManual) + ' 辆）');

  // 现金不足走廊：验证 3 种补差方式切换 + 仅扣本市补差
  orgM.fin.cash = 500;
  gm.edit(n => {
    const s4 = M.addStation(n, pA.x + 0.6, pA.y + 0.6, { type: 'underground', size: 'M' }, gm.city);
    const s5 = M.addStation(n, pC.x + 0.5, pC.y + 0.5, { type: 'underground', size: 'M' }, gm.city);
    const lid = M.newLine(n, '宁马手绘地铁', 'metro');
    n.lines[lid].color = orgM.color;
    M.addSegment(n, lid, s4, s5, [], 'underground');
  });
  const evGap = gm.draftEval();
  const pvEq = Pm.evaluateDraft(gm, evGap, gm.draft.net, orgM);
  ok(pvEq.ok && pvEq.gap > 0 && pvEq.coPayMode === 'equity' && pvEq.govUpfront > 0, '私企现金不足时默认给出股权投资补差方案');
  Pm.setPlanCoPay(gm, 'grant');
  const pvGr = Pm.evaluateDraft(gm, evGap, gm.draft.net, orgM);
  ok(pvGr.coPayMode === 'grant' && pvGr.govUpfront < pvEq.govUpfront && pvGr.govApM === 0, '切换单次建设拨款后一次性补差更低');
  Pm.setPlanCoPay(gm, 'ppp');
  const pvPpp = Pm.evaluateDraft(gm, evGap, gm.draft.net, orgM);
  ok(pvPpp.coPayMode === 'ppp' && pvPpp.govUpfront === 0 && pvPpp.govApM > 0, '切换轻量化 PPP 后 0 首付按月支付');
  Pm.setPlanCoPay(gm, 'equity');
  const govBeforeEq = gm.econ.funds;
  const cfEq = gm.confirmDraft();
  ok(cfEq.ok && Math.abs((govBeforeEq - gm.econ.funds) - pvEq.govUpfront) < 2, '手绘补差确认后仅扣除本市股权补差款');

  // 退出回政府模式：修改私企线路被拦截；切回私企模式可继续延伸自己的线路
  Pm.exitPlan(gm, true);
  gm.edit(n => {
    const s6 = M.addStation(n, pC.x + 0.8, pC.y + 0.8, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const tp = M.lineTopo(n, privLid);
    M.addSegment(n, privLid, tp.stations[tp.stations.length - 1], s6, [], 'surface');
  });
  const guardPriv = gm.canConfirm();
  ok(!guardPriv.ok && guardPriv.reason.indexOf('私营线路') >= 0, '产权隔离：政府模式下直接修改私企线路被拦截');
  gm.cancelDraft();

  Pm.enterPlan(gm, orgM.id);
  orgM.fin.cash = 500000;
  gm.edit(n => {
    const s6 = M.addStation(n, pC.x + 0.8, pC.y + 0.8, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const tp = M.lineTopo(n, privLid);
    M.addSegment(n, privLid, tp.stations[tp.stations.length - 1], s6, [], 'surface');
  });
  const extRes = gm.confirmDraft();
  ok(extRes.ok, '重新进入私企规划模式可正常延伸自有线路');

  // 政府模式下带着延长私铁 A 的草案直接切入私企 A 不死锁且能成功落地
  Pm.exitPlan(gm, true);
  orgM.fin.cash = 500000;
  const tpPriv = M.lineTopo(gm.net, privLid);
  const tailSt = gm.net.stations[tpPriv.stations[tpPriv.stations.length - 1]];
  let pFree = { x: tailSt.x + 3, y: tailSt.y };
  for (let ang = 0; ang < 16; ang++) {
    const tx = tailSt.x + Math.cos(ang * Math.PI / 8) * 3.5;
    const ty = tailSt.y + Math.sin(ang * Math.PI / 8) * 3.5;
    const ci = Math.floor(ty) * gm.city.cols + Math.floor(tx);
    if (ci >= 0 && ci < gm.city.cols * gm.city.rows && gm.city.landFrac[ci] >= 0.8 && !gm.city.cellLocked(ci)) {
      const near = Object.values(gm.net.stations).some(s => Math.hypot(s.x - tx, s.y - ty) < 1.2);
      if (!near) { pFree = { x: tx, y: ty }; break; }
    }
  }
  gm.edit(n => {
    const sExt = M.addStation(n, pFree.x, pFree.y, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const tp = M.lineTopo(n, privLid);
    M.addSegment(n, privLid, tp.stations[tp.stations.length - 1], sExt, [], 'surface');
  });
  ok(!gm.canConfirm().ok, '政府模式下延长私企线草案不可直接按政府提交');
  const switchWithDraft = Pm.enterPlan(gm, orgM.id);
  ok(switchWithDraft.ok && gm.confirmDraft().ok, '带私铁草案可直接切换进对应私企模式并顺利落地（无死锁）');
  if (gm.draft) gm.cancelDraft();

  // 10. 公司简称+数字命名 & 多私企直接延长自动切企 & 单城/双城严格禁止负财政
  const autoNm1 = Pm.autoLineName(gm, gm.net, orgM, 'metro');
  const autoNm2 = Pm.autoLineName(gm, gm.net, orgM, 'bus');
  ok(autoNm1 === '宁马 1 号线' && /^宁马 \d+ 路$/.test(autoNm2), '私铁自动命名采用公司简称+数字格式（' + autoNm1 + ' / ' + autoNm2 + '）');

  // 引入第 2 家私企 orgM2，先建一条 orgM2 的线路
  const orgM2 = Pm.addPrivate(gm, 'bus', true);
  orgM2.fin.cash = 500000;
  Pm.enterPlan(gm, orgM2.id);
  gm.edit(n => {
    const sA = M.addStation(n, pA.x + 1.0, pA.y + 1.0, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const sB = M.addStation(n, pB.x + 1.0, pB.y + 1.0, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const lid = M.newLine(n, Pm.autoLineName(gm, n, orgM2, 'bus'), 'bus');
    n.lines[lid].color = orgM2.color;
    M.addSegment(n, lid, sA, sB, [], 'surface');
  });
  ok(gm.confirmDraft().ok, '第 2 家私企「' + orgM2.name + '」手绘建线成功');
  const orgM2Lid = Object.keys(gm.net.lines).find(id => gm.net.lines[id].owner === orgM2.id);

  // 停留在 orgM 规划模式下直接延长 orgM2 的线路 -> 自动切换为 orgM2 并允许提交
  Pm.enterPlan(gm, orgM.id);
  gm.edit(n => {
    const sExt = M.addStation(n, pC.x + 1.1, pC.y + 1.1, { type: 'surface', size: 'M', sys: 'bus' }, gm.city);
    const tp = M.lineTopo(n, orgM2Lid);
    M.addSegment(n, orgM2Lid, tp.stations[tp.stations.length - 1], sExt, [], 'surface');
  });
  const canAutoAdopt = gm.canConfirm();
  ok(canAutoAdopt.ok && canAutoAdopt.priv && canAutoAdopt.priv.org.id === orgM2.id && Pm.planOrg(gm).id === orgM2.id,
    '多家私企时在 A 模式下直接延长 B 的线路自动切换至 B（' + (canAutoAdopt.priv && canAutoAdopt.priv.org.name) + '）');
  ok(gm.confirmDraft().ok, '自动切企延长确认成功');

  // 单城负财政严格禁止（equity / grant / ppp 全部拦截）
  orgM.fin.cash = 100;
  gm.econ.funds = -5000;
  gm.econ.capex = 0;
  Pm.enterPlan(gm, orgM.id);
  gm.edit(n => {
    const s1 = M.addStation(n, pA.x + 1.4, pA.y + 1.4, { type: 'underground', size: 'M' }, gm.city);
    const s2 = M.addStation(n, pC.x + 1.4, pC.y + 1.4, { type: 'underground', size: 'M' }, gm.city);
    const lid = M.newLine(n, Pm.autoLineName(gm, n, orgM, 'metro'), 'metro');
    M.addSegment(n, lid, s1, s2, [], 'underground');
  });
  for (const md of ['equity', 'grant', 'ppp']) {
    Pm.setPlanCoPay(gm, md);
    const cNeg = gm.canConfirm();
    ok(!cNeg.ok, '单城负财政下严格禁止 ' + md + ' 补差修建私铁（' + cNeg.reason + '）');
  }
  gm.cancelDraft();

  // 双城地图（msnj）：南京资金充裕、马鞍山资金为负 -> 在马鞍山境内规划需补差私铁（equity/grant/ppp）全部严格拦截
  const gDual = boot('msnj');
  const orgDual = Pm.org(gDual);
  orgDual.fin.cash = 100;
  const A = gDual.econ.cityAccounts;
  A.cash.nj = 5000000; A.capital.nj = 0;
  A.cash.ms = -2000; A.capital.ms = 0;
  gDual.econ.funds = A.cash.nj + A.cash.ms;
  gDual.econ.capex = 0;
  // 找 2 个马鞍山开放格
  const msPts = [];
  for (let y = 10; y < gDual.city.H - 10 && msPts.length < 2; y += 6) {
    for (let x = 10; x < gDual.city.W - 10 && msPts.length < 2; x += 6) {
      const rg = gDual.city.regionAt(x + 0.5, y + 0.5);
      if (rg && rg.account === 'ms' && !rg.foreign && !rg.empty && !rg.passOnly && !gDual.city.cellLocked(y * gDual.city.W + x)) {
        if (!msPts.length || Math.hypot(x + 0.5 - msPts[0].x, y + 0.5 - msPts[0].y) >= 4) msPts.push({ x: x + 0.5, y: y + 0.5 });
      }
    }
  }
  if (msPts.length >= 2) {
    Pm.enterPlan(gDual, orgDual.id);
    gDual.edit(n => {
      const s1 = M.addStation(n, msPts[0].x, msPts[0].y, { type: 'underground', size: 'M' }, gDual.city);
      const s2 = M.addStation(n, msPts[1].x, msPts[1].y, { type: 'underground', size: 'M' }, gDual.city);
      const lid = M.newLine(n, Pm.autoLineName(gDual, n, orgDual, 'metro'), 'metro');
      M.addSegment(n, lid, s1, s2, [], 'underground');
    });
    for (const md of ['equity', 'grant', 'ppp']) {
      Pm.setPlanCoPay(gDual, md);
      const cDualNeg = gDual.canConfirm();
      ok(!cDualNeg.ok, '双城地图马鞍山负财政下严格禁止 ' + md + ' 修建私铁（' + cDualNeg.reason + '）');
    }
    gDual.cancelDraft();
  }
}

// 回归验证：私铁模式下连续绘制多段新线不被误判为公营线路（checkOwnerBlock / 产权隔离）
{
  await load('js/tools.js');
  C.useMap('ms30');
  const Pm = C.Private, M = C.Metro;
  const gDraw = boot('ms30');
  const orgDraw = Pm.org(gDraw);
  orgDraw.fin.cash = 2000000;
  Pm.enterPlan(gDraw, orgDraw.id);
  const confirms = [];
  const fakeTools = {
    game: () => gDraw,
    net: () => (gDraw.draft ? gDraw.draft.net : gDraw.net),
    ui: {
      highlightLine: null,
      confirm: (t, msg) => confirms.push({ t, msg }),
      enterPrivPlan: (id) => Pm.enterPlan(gDraw, id),
      exitPrivPlan: () => Pm.exitPlan(gDraw, false),
    },
    lineChoice: 'new',
    endLines: (sid) => C.Tools.prototype.endLines.call(fakeTools, sid),
  };
  // 找 4 个可用格模拟连续画 3 段
  const pts = [];
  for (let y = 20; y < gDraw.city.H - 20 && pts.length < 4; y += 6) {
    for (let x = 20; x < gDraw.city.W - 20 && pts.length < 4; x += 6) {
      if (M.checkSite(gDraw.city, x + 0.5, y + 0.5, 'underground').ok) {
        if (!pts.length || Math.hypot(x + 0.5 - pts[pts.length - 1].x, y + 0.5 - pts[pts.length - 1].y) >= 4) {
          pts.push({ x: x + 0.5, y: y + 0.5 });
        }
      }
    }
  }
  ok(pts.length >= 4, '找到 4 个连续绘线测试点');
  let draftLid = null, stIds = [];
  // 第 1 段：建新线并即时写入 owner/coId（与 tools.js 一致）
  gDraw.edit(n => {
    const s0 = M.addStation(n, pts[0].x, pts[0].y, { type: 'underground', size: 'M' }, gDraw.city);
    const s1 = M.addStation(n, pts[1].x, pts[1].y, { type: 'underground', size: 'M' }, gDraw.city);
    draftLid = M.newLine(n, Pm.autoLineName(gDraw, n, orgDraw, 'metro'), 'metro');
    n.lines[draftLid].owner = orgDraw.id;
    n.lines[draftLid].coId = orgDraw.id;
    M.addSegment(n, draftLid, s0, s1, [], 'underground');
    stIds.push(s0, s1);
  });
  ok(!C.Tools.prototype.checkOwnerBlock.call(fakeTools, draftLid), '私铁模式画完第 1 段后 checkOwnerBlock 放行第 2 段继续延伸');
  ok(C.Tools.prototype.lineForStart.call(fakeTools, stIds[1]) === draftLid, '从第 2 站继续延伸自动选中当前私铁草案线');
  // 第 2、3 段连续延伸
  gDraw.edit(n => {
    const s2 = M.addStation(n, pts[2].x, pts[2].y, { type: 'underground', size: 'M' }, gDraw.city);
    M.addSegment(n, draftLid, stIds[1], s2, [], 'underground');
    stIds.push(s2);
  });
  ok(!C.Tools.prototype.checkOwnerBlock.call(fakeTools, draftLid), '私铁模式画完第 2 段后仍可继续画第 3 段');
  gDraw.edit(n => {
    const s3 = M.addStation(n, pts[3].x, pts[3].y, { type: 'underground', size: 'M' }, gDraw.city);
    M.addSegment(n, draftLid, stIds[2], s3, [], 'underground');
    stIds.push(s3);
  });
  ok(confirms.length === 0, '私铁模式连续画 3 段未触发误拦截弹窗');
  // 创建一条未标 owner 的纯草案新线，验证兜底也能放行
  let rawDraftLid = null;
  gDraw.edit(n => { rawDraftLid = M.newLine(n, '未落地方案线', 'metro'); });
  ok(!C.Tools.prototype.checkOwnerBlock.call(fakeTools, rawDraftLid), '未落地纯草案新线即使尚未写 owner 也不会被误拦');
  // 校验对已落地的公营线路，私铁模式仍应拦截
  const pubLid = Object.keys(gDraw.net.lines).find(id => !gDraw.net.lines[id].rail && !Pm.isPrivate(gDraw, gDraw.net.lines[id].owner || 0));
  if (pubLid) {
    ok(C.Tools.prototype.checkOwnerBlock.call(fakeTools, pubLid) === true, '私铁模式对已有公营线路仍正确拦截');
  }
  // 政府模式下对已有私铁线路仍应拦截
  gDraw.cancelDraft();
  Pm.exitPlan(gDraw, true);
  const privLid = Object.keys(gDraw.net.lines).find(id => !gDraw.net.lines[id].rail && Pm.isPrivate(gDraw, gDraw.net.lines[id].owner || 0));
  if (privLid) {
    ok(C.Tools.prototype.checkOwnerBlock.call(fakeTools, privLid) === true, '政府模式对已有私铁线路仍正确拦截');
  }
}

// 回归验证：公营线路划转给私营公司（产权/列车同步移交、可回购）与 setNetwork 接驳表复用
{
  const Pm = C.Private, M = C.Metro, R = C.Companies, F = C.Fleet;
  const gXfer = boot('ms30');
  const privOrg = Pm.org(gXfer);
  const pubLid = Object.keys(gXfer.net.lines).find(id => !gXfer.net.lines[id].rail && !Pm.isPrivate(gXfer, gXfer.net.lines[id].owner || 0));
  ok(!!pubLid, '找到公营测试线路用于划转');
  if (pubLid) {
    if (!gXfer.fleet) F.ensure(gXfer, false);
    const rt = gXfer.compiled && gXfer.compiled.routes ? gXfer.compiled.routes.find(r => r.lineId === pubLid) : null;
    const mdl = F.recommend(gXfer.mapId, gXfer.clock.y, 80, M.sysOf(gXfer.net.lines[pubLid]));
    gXfer.fleet.trains.push({ id: 'tr-xfer-1', model: mdl.id, cars: 4, line: pubLid, svc: rt ? F.svcId(rt, 0) : '0', bought: gXfer.ym(), cost: 1000 });
    const assigned = R.assign(gXfer, pubLid, privOrg.id);
    ok(assigned === true, 'Companies.assign 允许将公营线路划转给私营公司');
    const L = gXfer.net.lines[pubLid];
    ok(L.coId === privOrg.id && L.owner === privOrg.id && L.funded === 'transfer', '划转后线路 coId/owner/funded 正确写入私企');
    ok(F.isPrivateLine(gXfer, pubLid) === true, 'Fleet.isPrivateLine 立即识别划转后的私企线路');
    const tr = gXfer.fleet.trains.find(t => t.id === 'tr-xfer-1');
    ok(tr && tr.privOwner === privOrg.id, '划转后配属列车产权同步移交私企');
    gXfer.econ.funds = Math.max(gXfer.econ.funds, 5000000);
    const bo = Pm.buyoutLine(gXfer, pubLid);
    ok(bo && bo.ok, '划转给私企的线路后续可正常按估值收购归公');
    ok(L.owner === 0 && tr.privOwner == null, '收购归公后线路 owner 与列车 privOwner 均清零');
  }
  // 验证 setNetwork 在车站未变时复用 acc，避免无谓重算
  const prevAcc = gXfer.model.net && gXfer.model.net.acc;
  gXfer.model.setNetwork(gXfer.compiled);
  ok(prevAcc && gXfer.model.net.acc === prevAcc, '车站未变时 setNetwork 复用既有步行接驳表 acc');
}

// ---------- 10. v4.12 新增：同公司近似色 / 走廊防扎堆 / 公交电车权重 / 全 36 图本地自动命名 ----------
{
  const M = C.Metro, Pm = C.Private, A = C.AIRoute;
  const gSim = boot('ms');
  const orgS = Pm.org(gSim);
  const simColors = [];
  gSim.edit(n => {
    const l1 = M.newLine(n, '私铁1线', 'metro');
    n.lines[l1].owner = orgS.id; n.lines[l1].coId = orgS.id;
    n.lines[l1].color = orgS.color;
    simColors.push(String(n.lines[l1].color).toLowerCase());
    for (let k = 2; k <= 5; k++) {
      const col = M.pickSimilarColor(n, orgS.color);
      const lk = M.newLine(n, '私铁' + k + '线', 'metro');
      n.lines[lk].owner = orgS.id; n.lines[lk].coId = orgS.id;
      n.lines[lk].color = col;
      simColors.push(String(col).toLowerCase());
    }
  });
  ok(new Set(simColors).size === 5, '同一私铁公司连续新建 5 条线路颜色完全不重复（' + simColors.join(', ') + '）');

  // 走廊防扎堆：第 1 家提案或通车后，第 2 家选用不同终点走廊且重叠率较低
  const gAnti = boot('ms');
  const oA = Pm.org(gAnti);
  const oB = Pm.addPrivate(gAnti, 'bus', true);
  const pickA = A.choose(gAnti, oA.id, { tryN: 12, style: oA.style });
  ok(!!pickA && pickA.ok, '走廊防扎堆测试：第 1 家公司成功选出走廊');
  if (pickA && pickA.ok) {
    C.PPP.ensure(gAnti).props.push({ id: 'mock-p1', orgId: oA.id, route: pickA.route });
    const pickB = A.choose(gAnti, oB.id, { tryN: 12, style: oB.style });
    ok(!!pickB && pickB.ok, '走廊防扎堆测试：第 2 家公司成功选出错峰走廊');
    if (pickB && pickB.ok) {
      const distEnd = Math.hypot(pickA.to.x - pickB.to.x, pickA.to.y - pickB.to.y);
      ok(pickB.conf.other < 0.70 || distEnd >= 3, '第 2 家公司避开第 1 家待批走廊（other=' + (pickB.conf.other * 100).toFixed(0) + '%, 终点距=' + distEnd.toFixed(1) + '）');
    }
  }

  // 公交与有轨电车比重提升：大城前 6 家私铁中轻量制式(bus/tram/feeder)占多数
  const gMix = boot('nj');
  while (Pm.orgs(gMix).length < 6) Pm.addPrivate(gMix, undefined, true);
  const lightN = Pm.orgs(gMix).filter(o => o.style === 'bus' || o.style === 'tram' || o.style === 'feeder').length;
  ok(lightN >= 4, '大城前 6 家私铁中公交/有轨/接驳轻量制式占多数（' + lightN + '/6）');

  // 全图 36 张地图本地自动命名检查：均能生成 10 个不重名本地名称
  const allMapIds = Object.keys(C.MAPS || {});
  let badMap = null;
  for (const mid of allMapIds) {
    C.useMap(mid);
    const gm = C.Game.create({ mode: 'challenge', seed: 20300101 });
    if (mid === 'tutorial') gm.tutorial = false; // 仅检测 P.nameFor 本地池
    const names = [];
    for (let i = 0; i < 10; i++) {
      const sys = ['metro', 'bus', 'tram', 'metro', 'bus', 'tram', 'metro', 'bus', 'tram', 'metro'][i];
      const nm = Pm.nameFor(gm, i, sys);
      names.push(nm);
      gm.companies = gm.companies || [];
      gm.companies.push({ id: i + 10, name: nm, kind: 'private' });
    }
    if (new Set(names).size !== 10 || names.some(x => !x || x.startsWith('城市'))) {
      badMap = { mid, names };
      break;
    }
  }
  ok(!badMap && allMapIds.length >= 35, '全图 ' + allMapIds.length + ' 张地图均可生成 10 个不重名本地私铁名称' + (badMap ? ('（异常 ' + badMap.mid + '）') : ''));
}

console.log(fail ? ('FAILED ' + fail) : 'ALL PASS');
process.exit(fail ? 1 : 0);
