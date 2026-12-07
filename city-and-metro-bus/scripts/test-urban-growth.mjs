// 城市发展扩展（v4.11）端到端测试：
//   五年规划 / 轨交先导提前造城 / 单城&双城土地收储与负财政拦截 / 拍地释放&自持TOD / 私铁沿线造城 / 存档往返
import fs from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const mem = new Map();
const c = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 0,
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
};
c.window = c;
vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const scripts = [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const f of scripts) { await load(f); if (f === 'js/save.js') break; }
const C = c.CM;
C.ui = { todInfo: () => null };
for (const f of ['settings', 'icons', 'fleet', 'pages', 'render', 'sites', 'scenery']) { try { await load('js/' + f + '.js'); } catch (e) {} }

let fail = 0;
const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

function boot(mapId) {
  C.useMap(mapId);
  const g = C.Game.create({ mode: 'challenge', seed: 20300101 });
  if (C.Fleet) C.Fleet.ensure(g, true);
  try { g.refreshOperations(); } catch (e) {}
  try { g.model.computeDaily(); } catch (e) {}
  return g;
}

const g = boot('ms');
const M = C.Metro;
const UG = C.UrbanGrowth;
ok(!!UG && UG.enabled(g), 'CM.UrbanGrowth 模块已加载并在挑战模式启用');

// 1) 五年规划启动与生长权重
const stats = UG.regionStats(g);
const openRg = stats.find(r => r.open);
const lockedRg = stats.find(r => !r.open && typeof r.openYear === 'number' && r.openYear > g.clock.y);
ok(!!openRg && !!lockedRg, '可识别开放片区（' + (openRg && openRg.name) + '）与待开放新区（' + (lockedRg && lockedRg.name) + '）');

const rPlan = UG.startPlan(g, 'tod_expand', lockedRg ? [lockedRg.id] : []);
ok(rPlan.ok && rPlan.plan.strategy === 'tod_expand', '成功启动五年规划（轨交造城 · 新区突破）');
const dupPlan = UG.startPlan(g, 'job_balance', []);
ok(!dupPlan.ok, '五年规划未满 60 个月时禁止重复覆盖');

const gCtx = UG.monthGrowthCtx(g);
ok(!!gCtx && lockedRg && gCtx.regionMulPop[lockedRg.idx] > 1.5, '五年规划重点片区获得人口/岗位增长倾斜（x' + (lockedRg ? gCtx.regionMulPop[lockedRg.idx].toFixed(2) : 0) + '）');

// 2) 轨交先导提前造城：在待开放片区附近修通车站，应在窗口期提前解锁
let builtPubLine = false;
if (lockedRg) {
  let bestOpen = -1, bestDist = Infinity;
  for (let cidx = 0; cidx < g.city.N; cidx++) {
    if (!g.city.regionOpen[g.city.region[cidx]] || g.city.landFrac[cidx] < 0.8 || g.city.cellLocked(cidx)) continue;
    const ox = (cidx % g.city.W) + 0.5, oy = ((cidx / g.city.W) | 0) + 0.5;
    // 看 4 格内是否有 lockedRg 有效陆地
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const nx = Math.floor(ox) + dx, ny = Math.floor(oy) + dy;
      if (nx < 0 || ny < 0 || nx >= g.city.W || ny >= g.city.H) continue;
      const nc = ny * g.city.W + nx;
      if (g.city.region[nc] === lockedRg.idx && g.city.landFrac[nc] >= 0.6) {
        const d = Math.hypot(dx, dy);
        if (d < bestDist) { bestDist = d; bestOpen = cidx; }
      }
    }
    if (bestDist <= 2.5) break;
  }
  if (bestOpen >= 0) {
    const ox = (bestOpen % g.city.W) + 0.5, oy = ((bestOpen / g.city.W) | 0) + 0.5;
    let ox2 = ox + (ox > 8 ? -3 : 3), oy2 = oy;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.hypot(dx, dy);
      if (d < 2.5 || d > 4.5) continue;
      const nx = Math.floor(ox) + dx, ny = Math.floor(oy) + dy;
      if (nx < 0 || ny < 0 || nx >= g.city.W || ny >= g.city.H) continue;
      const nc = ny * g.city.W + nx;
      if (g.city.regionOpen[g.city.region[nc]] && g.city.landFrac[nc] >= 0.8 && !g.city.cellLocked(nc)) {
        ox2 = nx + 0.5; oy2 = ny + 0.5; break;
      }
    }
    g.econ.funds = 2000000;
    g.edit(n => {
      const s1 = M.addStation(n, ox, oy, { type: 'surface', size: 'M', sys: 'bus' }, g.city);
      const s2 = M.addStation(n, ox2, oy2, { type: 'surface', size: 'M', sys: 'bus' }, g.city);
      const lid = M.newLine(n, '新区先导线', 'bus');
      M.addSegment(n, lid, s1, s2, [], 'surface');
    });
    const cf = g.confirmDraft();
    ok(cf.ok, '向待开放新区边缘修通车站成功');
    builtPubLine = !!cf.ok;
    g.clock.y = lockedRg.openYear - 4;
    const unlocked = UG.checkRailUnlock(g);
    ok(unlocked && !!g.city.regionOpen[lockedRg.idx], '轨交先导造城触发：' + lockedRg.name + ' 较原定 ' + lockedRg.openYear + ' 年提前 4 年开放');
  }
}
ok(builtPubLine && Object.keys(g.net.stations).length >= 2, '已建立公营测试车站');

// 3) 政府土地收储（负财政拦截 + 拍地释放 + 自持 TOD 收租）
const pubStId = Object.keys(g.net.stations)[0];
g.econ.funds = -1000;
const negBuy = UG.acquireLand(g, pubStId);
ok(!negBuy.ok, '单城负财政下严格禁止政府土地收储（' + negBuy.why + '）');

g.econ.funds = 1000000;
const f0 = g.econ.funds;
const buyRes = UG.acquireLand(g, pubStId);
ok(buyRes.ok && g.econ.funds < f0, '资金充足时成功收储车站周边用地（花费 ' + Math.round(buyRes.parcel.buyCost) + ' 万）');

const earlySell = UG.sellLand(g, buyRes.parcel.id);
ok(!earlySell.ok, '未满 6 个月整理期禁止拍地变现');

buyRes.parcel.buyYm -= 6;
const fBeforeSell = g.econ.funds;
const sellRes = UG.sellLand(g, buyRes.parcel.id);
ok(sellRes.ok && g.econ.funds > fBeforeSell && buyRes.parcel.status === 'sold', '持有满 6 个月拍地成功回笼资金 +' + Math.round(sellRes.proceeds) + ' 万');

// 再测转自持 TOD 综合体持续收租 + 拍地释放注入人口岗位
const pubStId2 = Object.keys(g.net.stations)[1];
const buyRes2 = UG.acquireLand(g, pubStId2);
ok(buyRes2.ok, '第二站收储成功');
const todRes = UG.convertLandToTod(g, buyRes2.parcel.id);
ok(todRes.ok && buyRes2.parcel.status === 'tod', '储备地块成功转为自持 TOD 综合体');
const fBeforeRent = g.econ.funds;
const totBefore = g.city.totals();
UG.monthly(g);
ok(g.econ.funds > fBeforeRent && buyRes2.parcel.rentTotal > 0, '自持 TOD 按月向本市贡献商业租金 +' + Math.round(buyRes2.parcel.lastRent) + ' 万');

// 触发 growMonth 验证拍地释放与 TOD 注入人口岗位
const ctx2 = UG.monthGrowthCtx(g);
g.city.growMonth({
  year: g.clock.y, monthIndex: g.ym(), zoneAccess: null, cellWalk: null,
  coverage: 0.1, econ: null, pull: g.metroPull(), development: null, urbanGrowth: ctx2,
});
const totAfter = g.city.totals();
ok(totAfter.pop > totBefore.pop && totAfter.jobs > totBefore.jobs, '拍地释放与 TOD 开发真实增加车站周边人口与岗位');

// 4) 双城地图（msnj）负财政土地收储拦截
const gDual = boot('msnj');
const A = gDual.econ.cityAccounts;
A.cash.nj = 2000000; A.capital.nj = 0;
A.cash.ms = -1000; A.capital.ms = 0;
gDual.econ.funds = A.cash.nj + A.cash.ms;
let msSt = null;
for (let y = 10; y < gDual.city.H - 10 && !msSt; y += 6) {
  for (let x = 10; x < gDual.city.W - 10 && !msSt; x += 6) {
    const rg = gDual.city.regionAt(x + 0.5, y + 0.5);
    if (rg && rg.account === 'ms' && !rg.foreign && !rg.empty && !rg.passOnly && !gDual.city.cellLocked(y * gDual.city.W + x)) {
      msSt = { x: x + 0.5, y: y + 0.5 };
    }
  }
}
if (msSt) {
  gDual.edit(n => {
    const s1 = M.addStation(n, msSt.x, msSt.y, { type: 'surface', size: 'M', sys: 'bus' }, gDual.city);
    const s2 = M.addStation(n, msSt.x + 3, msSt.y, { type: 'surface', size: 'M', sys: 'bus' }, gDual.city);
    const lid = M.newLine(n, '马鞍山测试线', 'bus');
    M.addSegment(n, lid, s1, s2, [], 'surface');
  });
  // 手动挂到正式线网做校验
  const stObj = Object.values(gDual.draft.net.stations)[0];
  gDual.net.stations[stObj.id] = stObj;
  const dualNeg = UG.acquireLand(gDual, stObj.id);
  ok(!dualNeg.ok, '双城地图马鞍山负财政下严格禁止收储马鞍山站点用地（' + dualNeg.why + '）');
  gDual.cancelDraft();
}

// 5) 私铁沿线造城（扣私企自有现金、不扣本市财政、按月结算物业收益）
const gp = boot('ms');
const P = C.Private;
const org = P.org(gp);
org.fin.cash = 500000;
P.enterPlan(gp, org.id);
const pGuide = C.AIRoute.choose(gp, org.id, { tryN: 4, style: org.style });
const pa = pGuide.route.stations[0], pb = pGuide.route.stations[1];
gp.edit(n => {
  const sA = M.addStation(n, pa.x, pa.y, { type: 'surface', size: 'M', sys: 'bus' }, gp.city);
  const sB = M.addStation(n, pb.x, pb.y, { type: 'surface', size: 'M', sys: 'bus' }, gp.city);
  const lid = M.newLine(n, P.autoLineName(gp, n, org, 'bus'), 'bus');
  M.addSegment(n, lid, sA, sB, [], 'surface');
});
ok(gp.confirmDraft().ok, '私企手绘建线成功，用于沿线造城测试');
const privLid = Object.keys(gp.net.lines).find(id => gp.net.lines[id].owner === org.id);
const privSeg = Object.values(gp.net.segments).find(sg => sg.line === privLid);
const privStId = privSeg.a;
const govFundsBeforePriv = gp.econ.funds;
const orgCashBeforePriv = org.fin.cash;
const pdRes = UG.startPrivProject(gp, org.id, privStId, 'commuter_town');
ok(pdRes.ok && Math.abs(gp.econ.funds - govFundsBeforePriv) < 0.01 && org.fin.cash < orgCashBeforePriv,
  '私铁沿线造城仅扣私企自有现金，不扣本市财政一分钱');
P.settle(gp, org);
ok((org.fin.devIncome || 0) > 0, '私铁月度结算正确计入沿线造城物业收益 +' + Math.round(org.fin.devIncome || 0) + ' 万');

// 6) 五年规划 60 个月到期结项 & 存档往返
g.urbanGrowth.plan.endYm = g.ym();
UG.monthly(g);
ok(g.urbanGrowth.plan === null && g.urbanGrowth.planHist.length === 1, '五年规划期满自动结项并记入历史');
const ser = gp.serialize();
ok(!!ser.urbanGrowth && ser.urbanGrowth.privDev.length === 1, '存档完整保留 urbanGrowth 状态');

// ---------------- Urban Development 2.0（方案 C + D）专项测试 ----------------
// 7) 控规画笔涂抹 + 跳过水域/未开放区 + RLE 存档往返
const g2 = boot('ms');
g2.econ.funds = 2000000;
let paintCell = -1;
for (let y = 10; y < g2.city.H - 10 && paintCell < 0; y++) {
  for (let x = 10; x < g2.city.W - 10 && paintCell < 0; x++) {
    const cidx = y * g2.city.W + x;
    if (g2.city.lu[cidx] === 0 && g2.city.landFrac[cidx] >= 0.8 && g2.city.regionOpen[g2.city.region[cidx]]) {
      paintCell = cidx;
    }
  }
}
ok(paintCell >= 0, '找到可涂抹控规的开放空地格');
const px = paintCell % g2.city.W, py = (paintCell / g2.city.W) | 0;
const pRes = UG.paintZoning(g2, px, py, 1, 2); // 3x3 商业CBD
ok(pRes.changed > 0 && g2.urbanGrowth.zoning[paintCell] === 2, '控规画笔成功涂抹商业CBD（' + pRes.changed + ' 格）');

// 水域涂抹应当跳过
let waterCell = -1;
for (let cidx = 0; cidx < g2.city.N; cidx++) if (g2.city.lu[cidx] === 7) { waterCell = cidx; break; }
if (waterCell >= 0) {
  UG.paintZoning(g2, waterCell % g2.city.W, (waterCell / g2.city.W) | 0, 0, 1);
  ok(g2.urbanGrowth.zoning[waterCell] === 0, '控规画笔自动跳过水域网格');
}

// RLE 序列化与反序列化无损往返
const ser2 = g2.serialize();
ok(Array.isArray(ser2.urbanGrowth.zoningRle) && ser2.urbanGrowth.zoningRle.length >= 2, '控规网格序列化为紧凑 RLE 数组');
const g2Restored = C.Game.restore(ser2);
ok(g2Restored.urbanGrowth.zoning[paintCell] === 2, 'RLE 存档反序列化后控规网格无损恢复');

// 8) 捂地留白（4）冻结自然低密度蔓延
UG.paintZoning(g2, px, py, 1, 4);
const popBeforeHold = g2.city.pop[paintCell], jobsBeforeHold = g2.city.jobs[paintCell];
g2.city.growMonth({
  year: g2.clock.y, monthIndex: g2.ym(), zoneAccess: null, cellWalk: null,
  coverage: 0.2, econ: null, pull: g2.metroPull(), development: null, urbanGrowth: UG.monthGrowthCtx(g2),
});
ok(g2.city.pop[paintCell] === popBeforeHold && g2.city.jobs[paintCell] === jobsBeforeHold, '控规「捂地留白」成功冻结低密度自然蔓延');

// 9) 枢纽能级晋升（Lv.1 -> 自动 Lv.2 -> 手动 Lv.3 -> Lv.4）& 非负财政 & 性能
g2.edit(n => {
  const s1 = M.addStation(n, px + 0.5, py + 0.5, { type: 'underground', size: 'L', sys: 'metro' }, g2.city);
  const s2 = M.addStation(n, px + 4.5, py + 0.5, { type: 'underground', size: 'M', sys: 'metro' }, g2.city);
  const s3 = M.addStation(n, px + 0.5, py + 4.5, { type: 'underground', size: 'M', sys: 'metro' }, g2.city);
  const l1 = M.newLine(n, '1号线', 'metro');
  const l2 = M.newLine(n, '2号线', 'metro');
  M.addSegment(n, l1, s1, s2, [], 'underground');
  M.addSegment(n, l2, s1, s3, [], 'underground');
});
ok(g2.confirmDraft().ok, '建设双线换乘地铁枢纽成功');
const hubSt = Object.values(g2.net.stations).find(st => Math.abs(st.x - (px + 0.5)) < 0.6 && Math.abs(st.y - (py + 0.5)) < 0.6);
const tPerf0 = performance.now();
UG.refreshHubs(g2);
const tPerf1 = performance.now();
ok((tPerf1 - tPerf0) < 10, 'refreshHubs 全网枢纽扫描耗时 < 10ms（实测 ' + (tPerf1 - tPerf0).toFixed(2) + 'ms）');
ok(g2.urbanGrowth.hubs[hubSt.id].lv === 2, '2 线换乘枢纽自动晋升为 Lv.2 片区中心');

// 模拟客流达标后测试 Lv.3 升级（先测负财政拦截，再测正常升级）
g2.model.daily = { ready: true, stBoard: new Float64Array(g2.compiled.stations.length).fill(20000), stAlight: new Float64Array(g2.compiled.stations.length).fill(20000) };
UG.refreshHubs(g2);
ok(g2.urbanGrowth.hubs[hubSt.id].eligibleNext === 3, '客流达标后 Lv.2 枢纽具备晋升 Lv.3 城市副中心资格');
g2.econ.funds = 100;
const negHubUp = UG.upgradeHub(g2, hubSt.id);
ok(!negHubUp.ok, '资金不足时严格禁止枢纽升级（防止负财政）');
g2.econ.funds = 500000;
const okHubUp = UG.upgradeHub(g2, hubSt.id);
ok(okHubUp.ok && okHubUp.lv === 3 && UG.stageInfo(g2).stage >= 2, '成功升级 Lv.3 城市副中心并推动都市圈迈入「多中心成型」');

// 10) 季度土地拍卖：控规画地 -> 挂牌 -> 私铁举牌真扣真收 -> 落槌注入 / 自持TOD / 流拍捂地
UG.paintZoning(g2, px + 1, py + 1, 2, 3); // 5x5 产城混合
const auRes = UG.refreshAuctions(g2, true);
ok(auRes.added > 0 && g2.urbanGrowth.auctions.length > 0, '控规用地成功聚类挂牌拍卖（' + g2.urbanGrowth.auctions.length + ' 宗）');

// 添加一家有充足现金的私铁公司在附近，测试私铁举牌竞拍
const P2 = C.Private;
const pOrg = P2.org(g2);
pOrg.fin.cash = 800000;
P2.enterPlan(g2, pOrg.id);
g2.edit(n => {
  const sa = M.addStation(n, px + 1.5, py + 1.5, { type: 'surface', size: 'M', sys: 'bus' }, g2.city);
  const sb = M.addStation(n, px + 4.5, py + 1.5, { type: 'surface', size: 'M', sys: 'bus' }, g2.city);
  const lid = M.newLine(n, P2.autoLineName(g2, n, pOrg, 'bus'), 'bus');
  M.addSegment(n, lid, sa, sb, [], 'surface');
});
ok(g2.confirmDraft().ok, '私铁在控规片区旁通车成功');
g2.urbanGrowth.auctions = [];
UG.refreshAuctions(g2, true);
const privAuc = g2.urbanGrowth.auctions.find(a => a.bidderType === 'private');
ok(!!privAuc && privAuc.finalPrice > privAuc.basePrice, '私铁公司识别沿线挂牌地块并溢价举牌（+' + (privAuc && privAuc.premiumPct) + '%）');

if (privAuc) {
  const govBefore = g2.econ.funds, orgBefore = pOrg.fin.cash;
  const acc = UG.acceptAuction(g2, privAuc.id);
  ok(acc.ok && acc.isPrivate && g2.econ.funds === govBefore + acc.price && pOrg.fin.cash === orgBefore - acc.price,
    '私铁中标落槌：真实扣除私铁现金并等额入账政府财政（' + acc.price + ' 万）');
  const pRent = UG.privateMonthlyIncome(g2, pOrg.id);
  ok(pRent > 0, '私铁竞得地块按月产生沿线物业租金收益 +' + pRent + ' 万');
}

// 测流拍捂地 & 自持 TOD & 人口注入
UG.paintZoning(g2, px + 8, py + 2, 2, 1);
UG.refreshAuctions(g2, true);
if (g2.urbanGrowth.auctions.length > 0) {
  const aHold = g2.urbanGrowth.auctions[0];
  const holdFirstCell = aHold.cells[0];
  UG.holdAuction(g2, aHold.id);
  ok(g2.urbanGrowth.zoning[holdFirstCell] === 4, '流拍捂地将宗地单元格自动转为「4 捂地留白」');
}
UG.paintZoning(g2, px + 8, py + 8, 2, 2);
UG.refreshAuctions(g2, true);
if (g2.urbanGrowth.auctions.length > 0) {
  const aTod = g2.urbanGrowth.auctions[0];
  const todRes2 = UG.convertAuctionToTod(g2, aTod.id);
  ok(todRes2.ok && g2.urbanGrowth.todHoldings.length >= 1, '拍卖宗地成功转为政府自持 TOD 综合体');
}
const totPreInj = g2.city.totals();
g2.city.growMonth({
  year: g2.clock.y, monthIndex: g2.ym(), zoneAccess: null, cellWalk: null,
  coverage: 0.2, econ: null, pull: g2.metroPull(), development: null, urbanGrowth: UG.monthGrowthCtx(g2),
});
const totPostInj = g2.city.totals();
ok(totPostInj.pop > totPreInj.pop && totPostInj.jobs > totPreInj.jobs, '土拍成交与自持 TOD 在月度生长中真实注入人口与岗位');

// 11) 控规「工业园区（5）」、全图逐格地价属性 city.landPrice 与地价图层校验
let indCell = -1;
for (let y = 12; y < g2.city.H - 12 && indCell < 0; y++) {
  for (let x = 12; x < g2.city.W - 12 && indCell < 0; x++) {
    const cidx = y * g2.city.W + x;
    if (g2.city.lu[cidx] === 0 && g2.city.landFrac[cidx] >= 0.8 && g2.city.regionOpen[g2.city.region[cidx]] && g2.urbanGrowth.zoning[cidx] === 0) {
      indCell = cidx;
    }
  }
}
ok(indCell >= 0, '找到可涂抹工业园区的空白开放格');
const ix = indCell % g2.city.W, iy = (indCell / g2.city.W) | 0;
const indPaint = UG.paintZoning(g2, ix, iy, 1, 5);
ok(indPaint.changed > 0 && g2.urbanGrowth.zoning[indCell] === 5, '控规画笔成功涂抹工业园区（编码 5）');
g2.urbanGrowth.auctions = [];
UG.refreshAuctions(g2, true);
const indAuc = g2.urbanGrowth.auctions.find(a => a.domMode === 5);
ok(!!indAuc, '工业园区控规用地成功聚类挂牌拍卖（domMode === 5）');
if (indAuc) {
  const indJobsBefore = g2.city.jobs[indCell], indPopBefore = g2.city.pop[indCell];
  UG.acceptAuction(g2, indAuc.id);
  for (let m = 0; m < 4; m++) {
    g2.city.growMonth({
      year: g2.clock.y, monthIndex: g2.ym() + m, zoneAccess: null, cellWalk: null,
      coverage: 0.2, econ: null, pull: g2.metroPull(), development: null, urbanGrowth: UG.monthGrowthCtx(g2),
    });
  }
  const dJ = g2.city.jobs[indCell] - indPopBefore * 0 - indJobsBefore;
  const dP = g2.city.pop[indCell] - indPopBefore;
  ok(dJ > dP * 3 && g2.city.lu[indCell] === 3, '工业园区落地注入以就业为主（岗增 ' + Math.round(dJ) + ' >> 人增 ' + Math.round(dP) + '，lu=IND）');
}

// 全图地价场属性校验
UG.updateLandPrices(g2); // pre-warm JIT
const tLp0 = performance.now();
const lpStats = UG.updateLandPrices(g2);
const tLp1 = performance.now();
ok((tLp1 - tLp0) < 120 && !!lpStats && lpStats.avg > 0, '全图地价场 updateLandPrices O(N) 刷新耗时正常（实测 ' + (tLp1 - tLp0).toFixed(2) + 'ms，均价 ' + lpStats.avg + ' 万）');
ok(ArrayBuffer.isView(g2.city.landPrice) && g2.city.landPrice.length === g2.city.N, 'city.landPrice 为全图 Float32Array 属性');
if (waterCell >= 0) ok(g2.city.landPrice[waterCell] === 0, '水域单元格地价为 0');
const hubLp = UG.cellLandPrice(g2, px, py);
ok(hubLp.price === Math.round(g2.city.landPrice[paintCell]) && hubLp.price > lpStats.min, '枢纽旁开放格地价与全图属性一致且高于偏远格（' + hubLp.price + ' vs ' + lpStats.min + ' 万）');

// 检查 ui.js 与 render.js 已接线「地价分布（land）」图层
const uiSrc = await fs.readFile(new URL('js/ui.js', root), 'utf8');
const rdSrc = await fs.readFile(new URL('js/render.js', root), 'utf8');
ok(uiSrc.includes("id: 'land'") && rdSrc.includes("lay === 'land'"), 'UI.LAYERS 与 Renderer 已注册「地价分布（land）」图层');

// 12) 新线自动避重选色 + 车站改名按钮去重 + 重要地点候选比重
const gCol = boot('ms');
const pickedColors = new Set();
let dupColors = 0;
gCol.edit(n => {
  for (let i = 0; i < 24; i++) {
    const lid = M.newLine(n, null, 'metro');
    const lc = String(n.lines[lid].color).toLowerCase();
    if (pickedColors.has(lc)) dupColors++;
    pickedColors.add(lc);
  }
});
ok(dupColors === 0 && pickedColors.size === 24, '连续新建 24 条线路自动颜色完全无重复（覆盖本市色->常用色->HSL 衍生）');

// 验证车站候选名重要地点优先（如马鞍山重要设施附近不铺满 xx路）
const fac0 = (C.Fac && C.Fac.list) ? C.Fac.list().find(f => f && !f.ext) : null;
if (fac0) {
  let tstId = null;
  gCol.edit(n => {
    tstId = M.addStation(n, fac0.x + 0.5, fac0.y + 0.5, { type: 'underground', size: 'M', sys: 'metro' }, gCol.city);
  });
  const nmOpts = M.stationNameOptions(gCol.draft.net, tstId, gCol.city);
  const nonRoad = nmOpts.filter(x => !/[路街巷]$/.test(x));
  ok(nmOpts.length >= 3 && nonRoad.length >= 2 && !/[路街巷]$/.test(nmOpts[0]), '车站改名候选优先给出重要地点名称而非清一色 xx路（候选：' + nmOpts.join('、') + '）');
  gCol.cancelDraft();
}

const quickSrc = await fs.readFile(new URL('js/quick.js', root), 'utf8');
ok(quickSrc.includes('actsFor(cur, { bar: true })') && quickSrc.includes('stationNameButtons'), 'quick.js 已去除悬浮栏重复改名按钮并接入自动候选名称');

// 13) 玩家自动控规默认跳过私铁线路 + 私铁自主沿线开发额外加成（产城+30% / 租金+25%）
{
  const gAuto = boot('ms');
  const P3 = C.Private;
  const org3 = P3.org(gAuto);
  org3.fin.cash = 1000000;
  P3.enterPlan(gAuto, org3.id);
  const pick3 = C.AIRoute.choose(gAuto, org3.id, { tryN: 8, style: org3.style });
  const st0 = pick3.route.stations[0], st1 = pick3.route.stations[1];
  gAuto.edit(n => {
    const sA = M.addStation(n, st0.x, st0.y, { type: 'surface', size: 'M', sys: 'bus' }, gAuto.city);
    const sB = M.addStation(n, st1.x, st1.y, { type: 'surface', size: 'M', sys: 'bus' }, gAuto.city);
    const lid = M.newLine(n, P3.autoLineName(gAuto, n, org3, 'bus'), 'bus');
    M.addSegment(n, lid, sA, sB, [], 'surface');
  });
  ok(gAuto.confirmDraft().ok, '建好纯私铁测试线路');

  // 玩家点击「轨道周边自动控规」默认跳过私铁车站
  const azSkip = UG.autoZoneAroundRail(gAuto);
  ok(azSkip.changed === 0 && azSkip.skippedPrivate >= 2, '玩家自动控规默认跳过纯私铁车站（skippedPrivate=' + azSkip.skippedPrivate + '）');

  // 私铁自主沿线开发：扣私企现金、不扣玩家财政、产城/租金额外加成
  const govBeforeAuto = gAuto.econ.funds;
  const cashBeforeAuto = org3.fin.cash;
  const devRes = UG.autoDevelopPrivate(gAuto, { force: true, orgId: org3.id });
  ok(devRes.started === 1, '私铁自动沿线开发成功启动 1 处项目');
  const selfProj = devRes.projects[0];
  ok(!!selfProj && selfProj.selfDev === true && selfProj.bonusPct === 30 && selfProj.rentBonusPct === 25,
    '私铁自建项目带额外加成标记（产城+30% / 租金+25%，工期 ' + (selfProj && selfProj.devMonths) + ' 月）');
  ok(Math.abs(gAuto.econ.funds - govBeforeAuto) < 0.01 && org3.fin.cash < cashBeforeAuto,
    '私铁自主开发仅扣私企资金，不扣玩家政府财政');
  const incSelf = UG.privPropertyIncome(gAuto, org3.id);
  ok(incSelf > 0 && selfProj.rentTotal > 0, '私铁自主开发项目按月正常结算额外加成物业收益 +' + incSelf + ' 万');
}

console.log(fail ? ('FAILED ' + fail) : 'ALL PASS');
process.exit(fail ? 1 : 0);
