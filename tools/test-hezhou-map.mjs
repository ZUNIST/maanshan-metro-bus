'use strict';
// 验证「和州自治共和国」双剧本（hezhou 1985 / hezhou26 2026）与南北双口径海关系统。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 语法检查
for (const f of ['js/customs.js', 'js/data_hezhou.js', 'js/data_hezhou2026.js']) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log('[OK] Syntax check passed (customs, data_hezhou, data_hezhou2026)');

// 2. 构建运行时并加载 maps + traits + customs
const scope = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, WeakMap, WeakSet,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  Date, RegExp, Error, TypeError, RangeError, Symbol, Promise, parseInt, parseFloat, isNaN, isFinite,
  performance: { now: () => Date.now() }, atob, btoa, TextEncoder, TextDecoder,
  setTimeout: () => 0, clearTimeout() {},
  navigator: { userAgent: '' }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: {
    createElement: () => ({ getContext: () => null, style: {}, appendChild() {}, classList: { add() {}, remove() {} } }),
    documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} } },
    head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null,
  },
};
scope.window = scope; scope.self = scope; scope.globalThis = scope;
vm.createContext(scope);

const idxHtml = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...idxHtml.matchAll(/<script\s+src="([^"]+)"[^>]*>\s*<\/script>/g)].map(m => m[1]);
const loadRe = /^js\/(?:util|config|news|legal|community-geography|outer-maps|geo(?:_\w+|-index)?|data_\w+|traits|maps|customs)\.js$/;
for (const s of scripts) {
  if (!loadRe.test(s)) continue;
  if (idxHtml.includes('<script src="' + s + '" type="application/city-metro-geo">')) continue;
  vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), scope, { filename: s });
}

const { CM } = scope;
assert.ok(CM.MAPS.hezhou, 'hezhou map must be registered');
assert.ok(CM.MAPS.hezhou26, 'hezhou26 map must be registered');
assert.ok(CM.GEOS.hz && CM.GEOS.hz.file === 'js/geo_hz.js', 'Hangzhou hz geo must remain untouched');

// 3. 校验两套剧本的 traits / 一市四县 18 镇 / 人口 / 货币 / 初始线网
const expectedTowns = [
  '历阳镇', '西埠镇',
  '乌江镇', '香泉镇', '石杨镇', '善厚镇',
  '姥桥镇', '白桥镇', '功桥镇', '沈巷镇',
  '环峰镇', '昭关镇', '仙踪镇', '清溪镇',
  '林头镇', '铜闸镇', '运漕镇', '陶厂镇',
];
for (const id of ['hezhou', 'hezhou26']) {
  const m = CM.MAPS[id];
  const errs = CM.Traits.validate(m);
  assert.equal(errs.length, 0, `${id} traits invalid: ${errs.join('; ')}`);
  assert.equal(m.cfg.W, 272);
  assert.equal(m.cfg.H, 320);
  assert.equal(m.cfg.money.code, 'HZD');
  assert.equal(m.cfg.money.unit, '和州元');
  const hzRegs = m.data.regions.filter(r => ['hz_ly', 'hz_tm', 'hz_wj', 'hz_xx', 'hz_yx'].includes(r.id));
  assert.equal(hzRegs.length, 5, `${id} should have 5 admin divisions (1 city + 4 counties)`);
  const towns = hzRegs.flatMap(r => r.streets || []);
  for (const t of expectedTowns) assert.ok(towns.includes(t), `${id} missing town ${t}`);
  assert.ok(m.data.regions.some(r => r.id === 'ext_roc' && r.passOnly));
  assert.ok(m.data.regions.some(r => r.id === 'ext_north' && r.passOnly));
  assert.ok(m.data.initialNetwork.lines.length === (id === 'hezhou' ? 1 : 3), `${id} should have ${id === 'hezhou' ? 1 : 3} initial lines`);
  // 校验所有站点都在图幅范围内
  for (const ln of m.data.initialNetwork.lines) {
    for (const st of ln.stations) {
      assert.ok(st[1] >= 1 && st[1] <= 271 && st[2] >= 1 && st[2] <= 319, `${id} station out of bounds: ${st[0]} (${st[1]},${st[2]})`);
    }
  }
  // 校验所有设施都有有效 at 坐标
  for (const f of m.data.facilities) {
    assert.ok(Array.isArray(f.at) && f.at.length === 2 && Number.isFinite(f.at[0]) && Number.isFinite(f.at[1]), `${id} facility missing valid at: ${f.id}`);
  }
}

// 专项校验 hezhou26 三条新走线、现实站名、天门港改名与严格边界裁切
{
  const decPts = (str, from = 0) => {
    const out = []; let i = from, x = 0, y = 0;
    while (i < str.length) {
      let r = 0, sh = 0, b;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      x += (r & 1) ? ~(r >> 1) : (r >> 1);
      r = 0; sh = 0;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      y += (r & 1) ? ~(r >> 1) : (r >> 1);
      out.push(x / 64, y / 64);
    }
    return out;
  };
  const pip = (x, y, pts) => {
    let ins = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
    }
    return ins;
  };
  const gs = { window: { CM: {} } };
  vm.createContext(gs);
  vm.runInContext(fs.readFileSync(path.join(APP, 'js/geo_hezhou.js'), 'utf8'), gs);
  const GH0 = gs.window.CM.GEOS.hezhou;
  const hzTownSet = new Set(expectedTowns);
  const townPolys = [];
  for (const row of GH0.admin) {
    if (row[0] !== 8 || !hzTownSet.has(GH0.names[row[1]])) continue;
    for (const seg of row.slice(2)) if (seg[0] !== 'i') townPolys.push(decPts(seg, 1));
  }
  const inHezhou = (x, y) => townPolys.some(pts => pip(x, y, pts));
  const outerSegs = [];
  for (const pts of townPolys) {
    for (let i = 0; i < pts.length; i += 2) {
      const j = (i + 2) % pts.length;
      const x0 = pts[i], y0 = pts[i + 1], x1 = pts[j], y1 = pts[j + 1];
      const L = Math.hypot(x1 - x0, y1 - y0); if (L < 1e-4) continue;
      const nSub = Math.max(1, Math.ceil(L / 0.8));
      const nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      for (let k = 0; k < nSub; k++) {
        const t0 = k / nSub, t1 = (k + 1) / nSub;
        const ax = x0 + (x1 - x0) * t0, ay = y0 + (y1 - y0) * t0;
        const bx = x0 + (x1 - x0) * t1, by = y0 + (y1 - y0) * t1;
        const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
        if (inHezhou(mx + nx * 0.18, my + ny * 0.18) !== inHezhou(mx - nx * 0.18, my - ny * 0.18)) {
          outerSegs.push([ax, ay, bx, by]);
        }
      }
    }
  }
  const distOuter = (x, y) => {
    let best = Infinity;
    for (const s of outerSegs) {
      const dx = s[2] - s[0], dy = s[3] - s[1];
      const l2 = dx * dx + dy * dy || 1e-12;
      const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / l2));
      const d = Math.hypot(x - (s[0] + dx * t), y - (s[1] + dy * t));
      if (d < best) best = d;
    }
    return best;
  };

  // 天门港改名检查（hezhou 1985 + hezhou26 2026）
  const m1985 = CM.MAPS.hezhou;
  const m26 = CM.MAPS.hezhou26;
  const l1_85_names = m1985.data.initialNetwork.lines[0].stations.map(s => s[0]);
  assert.ok(l1_85_names.includes('天门港北') && l1_85_names.includes('天门港'), '1985 Line 1 must rename 郑蒲港北/郑蒲港 to 天门港北/天门港');
  for (const id of ['hezhou', 'hezhou26']) {
    const mm = CM.MAPS[id];
    for (const ln of mm.data.initialNetwork.lines) {
      for (const st of ln.stations) assert.ok(!/郑蒲港/.test(st[0]), `${id} station still has 郑蒲港: ${st[0]}`);
    }
    for (const f of mm.data.facilities) assert.ok(!/郑蒲港/.test(f.n), `${id} facility still has 郑蒲港: ${f.n}`);
  }

  const lineNames = m26.data.initialNetwork.lines.map(l => l.name);
  assert.equal(lineNames.join('|'), '和州捷运1号线|和州捷运2号线|和州通江铁路');
  const l1St = m26.data.initialNetwork.lines[0].stations;
  const l2St = m26.data.initialNetwork.lines[1].stations;
  const l3St = m26.data.initialNetwork.lines[2].stations;
  const l1Names = l1St.map(s => s[0]);
  const l2Names = l2St.map(s => s[0]);
  assert.ok(l1Names.includes('天门港北') && l1Names.includes('天门港'), 'Line 1 must contain 天门港北 & 天门港');
  assert.ok(!l1Names.includes('姥桥') && l1Names.includes('白桥') && l1Names.includes('沈巷'), 'Line 1 must skip 姥桥 and keep 白桥/沈巷');
  assert.equal(l1Names.length, 16, 'Line 1 should have 16 stations（按和州-2026 最新存档既有线）');
  assert.equal(l1Names.slice(l1Names.indexOf('天门港'), l1Names.indexOf('天门港') + 3).join('>'), '天门港>天门县>白桥', 'Line 1: 天门港→天门县→白桥');
  assert.equal(l1Names.join(','), '乌江口岸,乌江,霸王祠,宋桥,文昌北路,海峰路,历阳,龙潭路,大市场路,天门港北,镇淮路,文昌路,天门港,天门县,白桥,沈巷', 'Line 1 should match 存档既有线站序');
  assert.equal(l2Names.join(','), '清溪口岸,清溪,华阳西路,环峰,昭关西路,昭关东路,腰埠,西埠,禹锡路,历阳', 'Line 2 should match 存档既有线站序');
  const l1Ly = l1St.find(s => s[0] === '历阳'), l2Ly = l2St.find(s => s[0] === '历阳');
  assert.ok(l1Ly && l2Ly && l1Ly[1] === l2Ly[1] && l1Ly[2] === l2Ly[2], '历阳 must share identical coords on Line 1 & Line 2');
  assert.equal(l3St[0][0], '往中共');
  assert.equal(l3St[l3St.length - 1][0], '往民国本土');

  // 同站换乘坐标一致：Line 1 天门港 === 和州通江铁路 天门港
  const l1Tmg = l1St.find(s => s[0] === '天门港');
  const l3Tmg = l3St.find(s => s[0] === '天门港');
  assert.ok(l1Tmg && l3Tmg && l1Tmg[1] === l3Tmg[1] && l1Tmg[2] === l3Tmg[2], '天门港 must share identical coords on Line 1 & 和州通江铁路');

  // 全部往中共线路的所有站点与折点必须在和州境内，且端点紧贴外边界（<= 0.35 格）
  for (const st of l1St) {
    assert.ok(inHezhou(st[1], st[2]), `Line 1 station outside Hezhou: ${st[0]} (${st[1]},${st[2]})`);
    for (const bd of (st[6] || [])) assert.ok(inHezhou(bd[0], bd[1]), `Line 1 bend outside Hezhou -> ${st[0]}: ${bd}`);
  }
  for (const st of l2St) {
    assert.ok(inHezhou(st[1], st[2]), `Line 2 station outside Hezhou: ${st[0]} (${st[1]},${st[2]})`);
    for (const bd of (st[6] || [])) assert.ok(inHezhou(bd[0], bd[1]), `Line 2 bend outside Hezhou -> ${st[0]}: ${bd}`);
  }
  for (const st of l3St.slice(0, 3)) {
    assert.ok(inHezhou(st[1], st[2]), `和州通江铁路 west station outside Hezhou: ${st[0]} (${st[1]},${st[2]})`);
    for (const bd of (st[6] || [])) assert.ok(inHezhou(bd[0], bd[1]), `和州通江铁路 west bend outside Hezhou -> ${st[0]}: ${bd}`);
  }
  assert.ok(distOuter(l1St[0][1], l1St[0][2]) <= 0.35, '乌江口岸 must lie on Hezhou outer border');
  assert.ok(distOuter(l2St[0][1], l2St[0][2]) <= 0.35, '清溪口岸 must lie on Hezhou outer border');
  assert.ok(distOuter(l3St[0][1], l3St[0][2]) <= 0.35, '和州通江铁路 往中共 must lie on Hezhou outer border');

  // 全部 customs.gates 和全部北/西向接驳口必须在和州外边界上（<= 0.35 格）
  // 例外：天门山口岸（原西梁山渡口）是西梁山江岸渡口，应落在西梁山岸边（陆地），不再吸到国境江心
  for (const g of m26.data.customs.gates) {
    if (g.id === 'hz_cp_xiliang') continue;
    const d = distOuter(g.at[0], g.at[1]);
    assert.ok(d <= 0.35, `customs gate ${g.id} too far from Hezhou border: ${d.toFixed(2)}`);
  }
  for (const f of m26.data.facilities) {
    if (!f.ext || !f.ext.gate || f.id === 'hz_ext_caishi' || f.id === 'hz_ext_wuhu') continue;
    const d = distOuter(f.at[0], f.at[1]);
    assert.ok(d <= 0.35, `portal facility ${f.id} too far from Hezhou border: ${d.toFixed(2)}`);
  }
  const gTms = m26.data.customs.gates.find(g => g.id === 'hz_cp_xiliang');
  const fTms = m26.data.facilities.find(f => f.id === 'hz_ext_wuhu');
  assert.ok(gTms && gTms.name === '天门山口岸' && fTms && /天门山口岸/.test(fTms.n), '西梁山渡口应改名天门山口岸');
  assert.ok(gTms && fTms && Math.hypot(gTms.at[0] - fTms.at[0], gTms.at[1] - fTms.at[1]) < 0.01, '天门山口岸 gate 与接驳口坐标应一致');
  const xlsPark = (m1985.data.regions || []).find(r => r.id === 'hz_xls');
  assert.ok(xlsPark && gTms && Math.hypot(gTms.at[0] - 183.0, gTms.at[1] - 253.1) <= 5.0, '天门山口岸应靠近西梁山（岸边）');
  assert.ok(distOuter(gTms.at[0], gTms.at[1]) > 1.0, '天门山口岸应位于岸边陆地，不应落在国境江心线上');
  // 腰埠等城镇建成区：centers 中须有腰埠站附近建成格，districtLabels 须有卫星城标注
  assert.ok(m1985.data.centers.some(c => Math.hypot(c.x - 141.08, c.y - 148.73) <= 4), '腰埠周边应有建成区（centers）');
  assert.ok(m1985.data.districtLabels.some(d => d[0] === '腰埠') && m1985.data.districtLabels.some(d => d[0] === '乌江'), '重要卫星城应有 districtLabels 标注');
  assert.ok(m26.data.initialNetwork.lines[2].co === 'roc_rail', '和州通江铁路应归属国铁（roc_rail）运营');
  const pN = m26.data.facilities.find(f => f.id === 'hz_ext_pukou');
  const pQ = m26.data.facilities.find(f => f.id === 'hz_ext_qxw');
  const pW = m26.data.facilities.find(f => f.id === 'hz_ext_cpc_west');
  const pE = m26.data.facilities.find(f => f.id === 'hz_ext_caishi');
  assert.ok(pN && pN.gate && Math.hypot(pN.at[0] - l1St[0][1], pN.at[1] - l1St[0][2]) < 0.1, '乌江口岸 portal must align with Line 1 north terminus');
  assert.ok(pQ && pQ.gate && Math.hypot(pQ.at[0] - l2St[0][1], pQ.at[1] - l2St[0][2]) < 0.1, '清溪口岸 portal must align with Line 2 west terminus');
  assert.ok(pW && pW.gate && pW.to === '中共' && Math.hypot(pW.at[0] - l3St[0][1], pW.at[1] - l3St[0][2]) < 0.1, 'West portal must align with 和州通江铁路');
  assert.ok(pE && pE.gate && pE.to === '民国本土' && Math.hypot(pE.at[0] - l3St[l3St.length - 1][1], pE.at[1] - l3St[l3St.length - 1][2]) < 0.1, 'East portal must align with 和州通江铁路');

  // 境外辖区精准性检查：江心洲属 ext_roc，中共仅在南京(y<=112)与芜湖(y>=240)与民国接壤
  const W = 272, H = 320, regs = m1985.data.regions;
  const idxRoc = regs.findIndex(r => r.id === 'ext_roc');
  const idxNorth = regs.findIndex(r => r.id === 'ext_north');
  const grid = new Int16Array(W * H).fill(-1);
  const fillRing = (pts, k) => {
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < x0) x0 = pts[i]; if (pts[i] > x1) x1 = pts[i];
      if (pts[i + 1] < y0) y0 = pts[i + 1]; if (pts[i + 1] > y1) y1 = pts[i + 1];
    }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W - 1, Math.ceil(x1)); x++) {
        if (grid[y * W + x] === -1 && pip(x + 0.5, y + 0.5, pts)) grid[y * W + x] = k;
      }
    }
  };
  const streetOf = new Map(), distOf = new Map();
  regs.forEach((rg, k) => {
    if (rg.poly && !rg.late) fillRing(rg.poly.flat(), k);
    for (const st of rg.streets || []) streetOf.set(st, k);
    for (const ds of rg.district || []) distOf.set(ds, k);
  });
  for (const row of GH0.admin) {
    if (row[0] === 8 && streetOf.has(GH0.names[row[1]])) {
      const k = streetOf.get(GH0.names[row[1]]);
      for (const seg of row.slice(2)) if (seg[0] !== 'i') fillRing(decPts(seg, 1), k);
    }
  }
  for (const row of GH0.admin) {
    if ((row[0] === 6 || row[0] === 7) && distOf.has(GH0.names[row[1]])) {
      const k = distOf.get(GH0.names[row[1]]);
      for (const seg of row.slice(2)) if (seg[0] !== 'i') fillRing(decPts(seg, 1), k);
    }
  }
  regs.forEach((rg, k) => { if (rg.poly && rg.late) fillRing(rg.poly.flat(), k); });
  for (let i = 0; i < grid.length; i++) if (grid[i] === -1) grid[i] = regs.length - 1;
  assert.equal(grid[202 * W + 215], idxRoc, '江心洲 center (215,202) must belong to ext_roc');
  let midAdj = 0;
  for (let y = 113; y <= 238; y++) {
    for (let x = 0; x < W - 1; x++) {
      const a = grid[y * W + x], b = grid[y * W + x + 1];
      if ((a === idxRoc && b === idxNorth) || (a === idxNorth && b === idxRoc)) midAdj++;
      if (y < 238) {
        const c = grid[(y + 1) * W + x];
        if ((a === idxRoc && c === idxNorth) || (a === idxNorth && c === idxRoc)) midAdj++;
      }
    }
  }
  assert.equal(midAdj, 0, `PRC and ROC must NOT touch in middle Yangtze (y=113..238), got ${midAdj} adjacent pairs`);
}

// 4. 校验南北双口径海关 & 粤港澳大湾区兼容性
CM.Companies = { enabled: () => true };
const gHz = {
  data: CM.MAPS.hezhou.data,
  companies: [
    { id: 0, key: 'hz_hmrt', name: '和州自治捷运局' },
    { id: 1, key: 'roc_rail', name: '中华民国铁路局和州支局' },
    { id: 2, key: 'hz_tmport', name: '天门自由港铁道有限公司' },
    { id: 3, key: 'north_rail', name: '北方国铁' },
  ],
};
assert.equal(CM.Customs.extra(gHz, 0, 2), 0, 'hz-hz must be 0 min');
assert.equal(CM.Customs.extra(gHz, 0, 1), 3, 'hz-roc must be 3 min');
assert.equal(CM.Customs.extra(gHz, 0, 3), 10, 'hz-north must be 10 min');
assert.equal(CM.Customs.extra(gHz, 1, 3), 15, 'roc-north must be 15 min');

const gGba = {
  data: CM.MAPS.gba.data,
  companies: [
    { id: 0, key: 'hk_mtr', name: '香港铁路有限公司' },
    { id: 1, key: 'sz_metro', name: '深圳市地铁集团有限公司' },
    { id: 2, key: 'mtr_sz', name: '香港铁路有限公司（深圳）' },
  ],
};
assert.equal(CM.Customs.extra(gGba, 0, 1), 25, 'GBA hk-sz must stay 25 min');
assert.equal(CM.Customs.extra(gGba, 1, 2), 0, 'GBA sz-mtr_sz must stay 0 min');

// 5. 校验货币格式化
CM.CFG = CM.MAPS.hezhou.cfg;
assert.ok(CM.U.fmtMoney(12000).includes('和州元'), 'fmtMoney should display 和州元');

// 6. 防回归：确认 geo_hezhou 非 admin 名称、places 以及双剧本站点/设施无建国后政治地名残留
const geoScope = { window: { CM: {} } };
vm.createContext(geoScope);
vm.runInContext(fs.readFileSync(path.join(APP, 'js/geo_hezhou.js'), 'utf8'), geoScope);
const GH = geoScope.window.CM.GEOS.hezhou;
const adminNameIdx = new Set((GH.admin || []).map(a => a[1]));
const badRe = /红旗|解放|人民|跃进|团结|向阳|红星|红光|五一|五星|村委会|社区|经开区|保税|综保|马鞍山/;
const badGeoNames = GH.names.filter((n, i) => !adminNameIdx.has(i) && badRe.test(n));
const badPlaces = GH.places.filter(p => badRe.test(String(p[0]))).map(p => p[0]);
assert.equal(badGeoNames.length, 0, `Remaining PRC road/geo names: ${badGeoNames.join(', ')}`);
assert.equal(badPlaces.length, 0, `Remaining PRC places: ${badPlaces.slice(0, 10).join(', ')}`);
for (const id of ['hezhou', 'hezhou26']) {
  const m = CM.MAPS[id];
  for (const ln of m.data.initialNetwork.lines) {
    for (const st of ln.stations) assert.ok(!badRe.test(st[0]), `${id} station has PRC name: ${st[0]}`);
  }
  for (const f of m.data.facilities) assert.ok(!badRe.test(f.n), `${id} facility has PRC name: ${f.n}`);
  // 校验纯架空文案，不残留现实线名或生硬术语
  const textBlob = JSON.stringify({
    desc: m.desc, intro: m.intro, stages: m.data.stages, stageLast: m.data.stageLast,
    eras: m.data.eras, events: m.data.events, histTasks: m.data.histTasks,
    briefing: m.data.briefing, dataNote: m.data.dataNote, note: m.data.initialNetwork.note,
  });
  const badLore = /现实宁和|现实马郑|现实巢马|高密盲区|同源 OSM|复用现实/;
  assert.ok(!badLore.test(textBlob), `${id} lore text contains immersion-breaking term: ${(textBlob.match(badLore) || [])[0]}`);
  assert.ok(m.data.centers.length >= 250, `${id} should have dense urban centers, got ${m.data.centers.length}`);
  assert.ok(m.data.centers.some(c => c.pop >= 20000), `${id} centers should use realistic density scale (>=20000)`);
  // 校验多城样式五大政区内部边界存在（白衬底 + 灰点划线），且无外围国境线（outer）
  assert.ok(Array.isArray(m.data.borders) && m.data.borders.length >= 10, `${id} borders missing`);
  assert.ok(m.data.borders.every(b => b.gray === true && !b.outer && !b.solid), `${id} borders should use gray dash-dot style without outer national border`);
  // 校验所有线路折点在图幅范围内
  for (const ln of m.data.initialNetwork.lines) {
    for (const st of ln.stations) {
      for (const bd of (st[6] || [])) {
        assert.ok(bd[0] >= 0 && bd[0] <= 272 && bd[1] >= 0 && bd[1] <= 320, `${id} bend out of bounds on ${ln.name} -> ${st[0]}: ${bd}`);
      }
    }
  }
}

console.log('[OK] Hezhou 1985/2026 scenarios, 18 towns, vector borders, traced alignments, customs dual-tier, GBA compat, and HZD currency passed');
