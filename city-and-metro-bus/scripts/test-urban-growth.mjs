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

console.log(fail ? ('FAILED ' + fail) : 'ALL PASS');
process.exit(fail ? 1 : 0);
