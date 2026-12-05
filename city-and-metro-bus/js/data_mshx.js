'use strict';
// 马鞍山–和县双城 · 2000 独立剧本（真实 CM.Twin 双城互联系统：mshx ↔ mshx_hx）。
// 复用马鞍山全域地理（geo_ms.js，416 × 328 格，ox = 0, oy = 0），与单城「马鞍山」「和县」完全独立：
//   · 马鞍山侧（mshx，主入口）：长江东岸主城（花山、雨山、金家庄、慈湖、霍里·秀山、采石·佳山、银塘、向山、经开区）、当涂县与博望区；
//   · 和县侧（mshx_hx，搭档）：长江北岸的和县（历阳、乌江、香泉、石杨、善厚、西埠、功桥）、郑蒲港新区、含山县全境与沈巷镇。
// 两城各自拥有独立的线网、车队、公司、任务与财政账本，共用同一存档与日期；
// 支持长江市界虚线显示、邻城实时渲染、镜头移过市界或按 Q 切换城市、跨江连续绘线（xc 接口）与按里程票款分账。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null, hxMap = null;
  for (const m of CM.MAP_LIST) {
    if (m.id === 'ms') base = m;
    if (m.id === 'hx') hxMap = m;
  }
  if (!base) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };

  // 和县侧领土（和县 + 含山 + 沈巷 + 郑蒲港 + 江北风景区）与马鞍山侧领土划分
  const HX_IDS = ['hx', 'hxn', 'hxs', 'zpg', 'hs', 'hsn', 'hss', 'jls', 'ths'];
  const HX_SET = new Set(HX_IDS);
  const MS_IDS = (base.data.regions || [])
    .filter(function (r) { return !HX_SET.has(r.id) && !r.passOnly && !r.foreign && !r.mapBackground; })
    .map(function (r) { return r.id; });
  const MS_SET = new Set(MS_IDS);

  // 判断坐标是否落在和县侧片区多边形内（用于拆分中心、地标与重要设施）
  const inPoly = function (x, y, poly) {
    if (!Array.isArray(poly) || !poly.length) return false;
    if (typeof poly[0][0] !== 'number') return poly.some(function (ring) { return inPoly(x, y, ring); });
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
    }
    return inside;
  };
  const hxPolys = (base.data.regions || []).filter(function (r) { return HX_SET.has(r.id) && r.poly; }).map(function (r) { return r.poly; });
  // 长江主航道大致斜贯 (185, 230) -> (250, 95)；优先按多边形判别，无多边形的街道片区按江岸分界线兜底
  const isWestBank = function (x, y) {
    for (const p of hxPolys) if (inPoly(x, y, p)) return true;
    const riverX = 236 - (y - 120) * 0.36;
    return x < riverX;
  };

  const msGrant = [[2000, 8000], [2005, 14000], [2010, 26000], [2015, 38000], [2020, 48000], [2050, 74000]];
  const hxGrant = [[2000, 3800], [2005, 6800], [2010, 12500], [2015, 18500], [2020, 24000], [2050, 37000]];
  const bc = base.cfg;
  const basePop = bc.growth.popCurve || [[2000, 2.16e6], [2020, 2.7e6]];

  // ==================== 1. 马鞍山侧（mshx，主入口） ====================
  const dMs = cp(base.data);
  dMs.city = '马鞍山';
  dMs.saveName = '马鞍山-和县';
  for (const r of dMs.regions) {
    if (HX_SET.has(r.id)) {
      r.open = null;
      r.empty = true;
      r.passOnly = true;
      r.scenic = false;
      r.lockNote = '和县（含含山·沈巷·郑蒲港，同一存档）：可在画面里直接跨江绘线，镜头移过去或按 Q 切换到和县';
    }
  }
  dMs.centers = (base.data.centers || []).filter(function (c) { return !isWestBank(c.x, c.y); });
  dMs.landmarks = (base.data.landmarks || []).filter(function (l) { return !isWestBank(l.x, l.y); });
  dMs.facilities = (base.data.facilities || []).filter(function (f) { return !f.at || !isWestBank(f.at[0], f.at[1]); });
  // 剔除纯江北锚点的单城跨江任务（双城模式下可自由画跨市线连接郑蒲港/历阳）
  dMs.histTasks = (dMs.histTasks || []).filter(function (t) {
    return !(Array.isArray(t.anchors) && t.anchors.every(function (a) { return a && isWestBank(a.x, a.y); }));
  });
  for (const era of dMs.eras || []) {
    if (era.goals) era.goals = era.goals.filter(function (g0) { return g0.id !== 'ms-g2'; });
  }
  dMs.briefing = {
    lead: '2000 年的长江两岸尚未建桥。马鞍山（江东主城、当涂、博望）与和县（含和县、含山、沈巷、郑蒲港）共用同一份存档与日期：把地图移过长江市界或按 Q 即可切换城市，各自独立建设与核算，也能直接跨过长江连续画跨市地铁线。',
    modes: base.data.briefing ? cp(base.data.briefing.modes) : [],
  };

  const cfgMs = Object.assign({}, bc, {
    growth: Object.assign({}, bc.growth, {
      popCurve: basePop.map(function (p) { return [p[0], Math.round(p[1] * 0.62)]; }),
    }),
    economy: Object.assign({}, bc.economy, {
      startFunds: 200000,
      debtLimit: -140000,
      grantBase: msGrant,
    }),
    macro: Object.assign({}, bc.macro, { area: '马鞍山（江东主城·当涂·博望）', gdp0: Math.round(((bc.macro && bc.macro.gdp0) || 1900000) * 0.68) }),
  });

  // ==================== 2. 和县侧（mshx_hx，搭档） ====================
  const dHx = cp(base.data);
  dHx.city = '和县';
  dHx.saveName = '马鞍山-和县';
  for (const r of dHx.regions) {
    if (MS_SET.has(r.id)) {
      r.open = null;
      r.empty = true;
      r.passOnly = true;
      r.scenic = false;
      r.lockNote = '马鞍山市（同一存档）：可在画面里直接跨江绘线，镜头移过去或按 Q 切换到马鞍山';
    } else if (r.id === 'hx' || r.id === 'hxn' || r.id === 'hxs' || r.id === 'hs' || r.id === 'hsn' || r.id === 'hss') {
      // 双城模式下和县全境、含山县与沈巷镇自 2000 年起即可同步建设（郑蒲港 2012 年开放）
      r.open = 2000;
    }
  }
  dHx.centers = (base.data.centers || []).filter(function (c) { return isWestBank(c.x, c.y); });
  dHx.landmarks = (base.data.landmarks || []).filter(function (l) { return isWestBank(l.x, l.y); });
  dHx.facilities = (base.data.facilities || []).filter(function (f) { return !f.at || isWestBank(f.at[0], f.at[1]); });
  dHx.traits = (dHx.traits || []).filter(function (t) { return t.use !== 'transition' && t.use !== 'foresight'; });

  // 将和县单城剧本的任务换算到全域坐标，并补充含山、沈巷连接任务
  dHx.histTasks = [];
  dHx.dynTasks = [];
  for (const era of dHx.eras || []) era.goals = [];
  if (hxMap && hxMap.geo && hxMap.geo.proj && base.geo && base.geo.proj) {
    const PM = base.geo.proj, PH = hxMap.geo.proj;
    const SX = PH.kx / PM.kx, SY = PH.ky / PM.ky;
    const TX = (PM.lon0 - PH.lon0) * PH.kx, TY = (PH.lat0 - PM.lat0) * PH.ky;
    const toMsX = function (x) { return +((x - TX) / SX).toFixed(2); };
    const toMsY = function (y) { return +((y - TY) / SY).toFixed(2); };
    const mapTask = function (t, prefix) {
      const o = cp(t);
      o.id = prefix + o.id;
      if (Array.isArray(o.anchors)) {
        o.anchors = o.anchors.map(function (a) { return Array.isArray(a) ? a : Object.assign({}, a, { x: toMsX(a.x), y: toMsY(a.y) }); });
      }
      return o;
    };
    const keepHist = new Set(['hx1', 'hx2', 'hx3', 'hx5', 'hx6', 'hx8']);
    for (const t of hxMap.data.histTasks || []) if (keepHist.has(t.id)) dHx.histTasks.push(mapTask(t, 'mshx_'));
    for (const t of hxMap.data.dynTasks || []) dHx.dynTasks.push(mapTask(t, 'mshx_'));
  }
  dHx.histTasks.push({
    id: 'mshx_hs1', appear: [2004, 1], deadline: [2016, 12], type: 'connect', reward: 11000,
    title: '含山与和县主轴贯通',
    desc: '含山县城环峰与和县历阳同处长江北岸走廊。修通连接环峰与历阳的轨道交通。',
    anchors: [{ name: '环峰', x: 105.3, y: 159.4, r: 4 }, { name: '历阳', x: 205.8, y: 153.7, r: 4 }],
  });
  dHx.briefing = {
    lead: '这里是长江北岸的和县（辖区涵盖和县、含山县、沈巷镇与郑蒲港新区）。你可以先把历阳、乌江、环峰、沈巷连成江北骨干网，再跨过长江与马鞍山主城贯通运营。',
    modes: hxMap && hxMap.data && hxMap.data.briefing ? cp(hxMap.data.briefing.modes) : [],
  };

  const cfgHx = Object.assign({}, bc, {
    growth: Object.assign({}, bc.growth, {
      popCurve: basePop.map(function (p) { return [p[0], Math.round(p[1] * 0.38)]; }),
    }),
    economy: Object.assign({}, bc.economy, {
      startFunds: 120000,
      debtLimit: -80000,
      grantBase: hxGrant,
    }),
    macro: Object.assign({}, bc.macro, { area: '和县全域（含和县·含山·沈巷·郑蒲港）', gdp0: Math.round(((bc.macro && bc.macro.gdp0) || 1900000) * 0.32) }),
  });

  // 登记双城互联对（选图页由 CM.mapGroup 自动合并显示「马鞍山–和县」主卡，隐藏 mshx_hx）
  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'mshx',
    name: '马鞍山-和县',
    city: '马鞍山',
    saveName: '马鞍山-和县',
    title: '马鞍山-和县 · 2000',
    sub: '真实地理 · 双城互联 · 2000 年起 · 人民币',
    desc: '独立双城互联剧本：马鞍山（江东主城、当涂、博望）与和县（含和县、含山、沈巷、郑蒲港）各自独立经营、共用存档与日期，越过长江市界自动切换并支持跨江连续绘线。',
    facts: [['范围', '104 km × 82 km'], ['起始', '2000 年'], ['人口', '马和双城'], ['模式', '双城互联 · 挑战 / 自由']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'mshx-2000',
    twin: { map: 'mshx_hx', name: '和县', title: '马和', ox: 0, oy: 0, region: HX_IDS },
    region: '中国内地',
    tagline: '一江两岸真双城，马鞍山与和县（含含山·沈巷）跨江共建',
    difficulty: 3,
    tags: ['双城', '跨市线路', '越江', '无地铁开局'],
    intro: '马鞍山与和县（含和县、含山、沈巷、郑蒲港）共用同一存档与日期。把镜头移过长江市界或按 Q 即可在两座城市之间切换，各自拥有独立线网、车队、公司与财政任务；也可直接跨过长江连续绘线，两城同步通车并按乘车里程分账。',
    features: [
      ['bridge', '跨江跨市线路', '越过长江市界连续绘线，两城同时确认建设，跨江客流与票款按乘车里程自动分账'],
      ['map', '和县含含山沈巷', '江北和县、含山县、沈巷镇与郑蒲港构成完整江北城市体系，与江东主城隔江呼应'],
      ['coin', '独立财政与任务', '两地各自独立拨款、独立发债、独立车队与私铁竞标，按 Q 随时切换主政城市'],
    ],
    highlights: [[2002, '秀山新区起步'], [2011, '含山、和县撤县划调'], [2012, '博望区与郑蒲港设立'], [2013, '马鞍山长江大桥通车'], [2015, '宁安高铁通车'], [2026, '宁马线与巢马高铁']],
    geo: Object.assign({}, base.geo),
    econ: Object.assign({}, base.econ),
    data: dMs,
    cfg: cfgMs,
    cam: { cx: 256, cy: 166, zoom: 18 },
  }, {
    id: 'mshx_hx',
    name: '和县',
    city: '和县',
    saveName: '马鞍山-和县',
    title: '和县（含含山·沈巷） · 2000',
    sub: '真实地理 · 2000 年起 · 人民币',
    desc: '长江北岸的和县、含山县、沈巷镇与郑蒲港新区，与江东马鞍山隔江相望、双城互联。',
    facts: [['范围', '江北含和片区'], ['起始', '2000 年'], ['人口', '约 82 万'], ['模式', '双城互联']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'mshx-hx-2000',
    twin: { map: 'mshx', name: '马鞍山', title: '马和', ox: 0, oy: 0, region: MS_IDS },
    region: '中国内地',
    tagline: '历阳、环峰、乌江与沈巷连片发展，跨江接驳马鞍山',
    difficulty: 3,
    tags: ['双城', '无地铁开局', '多组团'],
    intro: '涵盖和县历阳、乌江、含山环峰、沈巷与郑蒲港新区。可先串联江北各组团，再跨江直通马鞍山主城。',
    features: [['bridge', '跨江同城', '可与东岸马鞍山共建过江地铁并按里程分账']],
    highlights: [[2004, '含山—历阳走廊成型'], [2012, '郑蒲港新区设立'], [2013, '长江大桥通车']],
    geo: Object.assign({}, base.geo),
    econ: Object.assign({}, base.econ),
    data: dHx,
    cfg: cfgHx,
    cam: { cx: 182, cy: 156, zoom: 17 },
  });
})(window.CM);
