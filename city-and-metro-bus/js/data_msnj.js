'use strict';
// 南京–马鞍山双城 · 2000 独立剧本（真实 CM.Twin 双城互联系统：msnj ↔ msnj_ms）。
// 地理来自 js/geo_msnj.js（由 tools/build-geo-msnj.mjs 从 geo_nj.js 与 geo_ms.js 按真实 250 m/格比例拼接重投影生成，
// 450 × 420 格，ZONE = 10，ox = 0, oy = 0）：不扩大南京既有覆盖区，完整保留马鞍山全域（含主城、当涂、博望、和县、含山、沈巷）。
//   · 南京侧（msnj，主入口）：南京既有全部片区，独立财政、独立线网、独立车队与南京本地车型；
//   · 马鞍山侧（msnj_ms，搭档）：马鞍山全域片区，独立财政、独立线网、独立车队与本地任务。
// 支持宁马市界虚线、邻城实时绘制、拖镜头越界自动切换或按 Q 切换城市、跨省连续绘线（xc 接口，如 S2 宁马线 / S3 宁和线）与里程分账。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let msMap = null, njMap = null;
  for (const m of CM.MAP_LIST) {
    if (m.id === 'ms') msMap = m;
    if (m.id === 'nj') njMap = m;
  }
  const G = CM.GEOS && CM.GEOS.msnj;
  if (!msMap || !njMap || !G || !G.proj) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };

  // 坐标换算：与 tools/build-geo-msnj.mjs 保持严格一致
  const PT = G.proj, PN = njMap.geo.proj, PM = msMap.geo.proj;
  const NJ_DX = (PN.lon0 - PT.lon0) * PT.kx;
  const NJ_DY = (PT.lat0 - PN.lat0) * PT.ky;
  const njX = function (x) { return +(x + NJ_DX).toFixed(2); };
  const njY = function (y) { return +(y + NJ_DY).toFixed(2); };

  const MS_SX = PT.kx / PM.kx, MS_SY = PT.ky / PM.ky;
  const MS_TX = (PM.lon0 - PT.lon0) * PT.kx, MS_TY = (PT.lat0 - PM.lat0) * PT.ky;
  const msX = function (x) { return +(x * MS_SX + MS_TX).toFixed(2); };
  const msY = function (y) { return +(y * MS_SY + MS_TY).toFixed(2); };

  const mapPt = function (p, fx, fy) { return [fx(p[0]), fy(p[1])]; };
  const mapPoly = function (poly, fx, fy) {
    if (!Array.isArray(poly) || !poly.length) return poly;
    if (typeof poly[0][0] === 'number') return poly.map(function (p) { return mapPt(p, fx, fy); });
    return poly.map(function (ring) { return mapPoly(ring, fx, fy); });
  };
  const mapObjXY = function (o, fx, fy) {
    if (!o || typeof o !== 'object') return o;
    if (Number.isFinite(o.x) && Number.isFinite(o.y)) { o.x = fx(o.x); o.y = fy(o.y); }
    return o;
  };
  const mapTask = function (t, fx, fy) {
    const o = cp(t);
    if (Array.isArray(o.anchors)) o.anchors = o.anchors.map(function (a) { return Array.isArray(a) ? a : mapObjXY(a, fx, fy); });
    if (Array.isArray(o.parts)) for (const p of o.parts) if (Array.isArray(p.anchors)) p.anchors = p.anchors.map(function (a) { return Array.isArray(a) ? a : mapObjXY(a, fx, fy); });
    return o;
  };
  const mapFac = function (f, fx, fy) {
    const o = cp(f);
    if (Array.isArray(o.at)) o.at = mapPt(o.at, fx, fy);
    if (Array.isArray(o.rw)) o.rw = o.rw.map(function (p) { return mapPt(p, fx, fy); });
    return o;
  };

  const nj = cp(njMap.data);
  const ms = cp(msMap.data);

  // 1. 整理两城各自的基准片区（坐标已统一投到 msnj 450×420 格网）
  const njBaseRegions = [];
  for (const r of nj.regions || []) {
    if (r.id === 'outside') continue;
    const o = cp(r);
    if (o.poly) o.poly = mapPoly(o.poly, njX, njY);
    njBaseRegions.push(o);
  }
  const msBaseRegions = [];
  const msBorderRegions = [];
  for (const r of ms.regions || []) {
    if (r.id === 'nj') continue;
    const o = cp(r);
    if (o.poly) o.poly = mapPoly(o.poly, msX, msY);
    if (o.id === 'jjz' && Array.isArray(o.streets)) {
      o.streets = o.streets.map(function (s) { return s === '江东街道' ? '马鞍山·江东街道' : s; });
    }
    if (o.id === 'cs' && Array.isArray(o.streets)) {
      o.streets = o.streets.filter(function (s) { return s !== '梅山街道'; });
    }
    if (o.passOnly) msBorderRegions.push(o);
    else msBaseRegions.push(o);
  }

  const NJ_IDS = njBaseRegions.filter(function (r) { return !r.passOnly && !r.foreign && !r.mapBackground; }).map(function (r) { return r.id; });
  const MS_IDS = msBaseRegions.filter(function (r) { return !r.passOnly && !r.foreign && !r.mapBackground; }).map(function (r) { return r.id; });

  const outerRegions = [
    { id: 'nj_outside', name: '来安·句容（市外）', district: ['来安县', '句容市'], open: null, empty: true, passOnly: true,
      lockNote: '邻近市县，不属于宁马双城建设范围：线路可以穿过，不能设站' },
    { id: 'gaochun', name: '高淳（覆盖区外）', district: ['高淳区'], open: null, empty: true, passOnly: true,
      lockNote: '超出南京既有地图覆盖范围，线路可以穿过，暂不开放设站' },
  ].concat(msBorderRegions);

  // 为另一城生成「对方领土占位片区」（empty + passOnly，供 twin.js 识别市界、遮罩绘制邻城并允许跨界连线）
  const asPartnerTerritory = function (list, partnerName) {
    return list.map(function (r) {
      const o = cp(r);
      o.open = null;
      o.empty = true;
      o.passOnly = true;
      o.scenic = false;
      o.hub = false;
      o.lockNote = partnerName + '（同一存档）：可在画面里直接跨市绘线，镜头移过去或按 Q 切换到' + partnerName;
      return o;
    });
  };

  // 共用底图要素（城墙、跑道、模拟规划路、轮渡、清洗后地名表）
  const walls = (nj.walls || []).map(function (w) {
    const o = cp(w);
    o.lines = (o.lines || []).map(function (line) { return line.map(function (p) { return mapPt(p, njX, njY); }); });
    return o;
  });
  const njRunways = (nj.runways || []).map(function (r) { return Object.assign({}, r, { a: mapPt(r.a, njX, njY), b: mapPt(r.b, njX, njY) }); });
  const msRunways = (ms.runways || []).map(function (r) { return Object.assign({}, r, { a: mapPt(r.a, msX, msY), b: mapPt(r.b, msX, msY) }); });
  const sharedSimRoads = (nj.simRoads || []).map(function (r) { return Object.assign({}, r, { p: r.p.map(function (q) { return mapPt(q, njX, njY); }) }); })
    .concat((ms.simRoads || []).map(function (r) { return Object.assign({}, r, { p: r.p.map(function (q) { return mapPt(q, msX, msY); }) }); }));
  const njFerries = ((nj.bgViz && nj.bgViz.ferries) || []).map(function (f) { return Object.assign({}, f, { pts: f.pts.map(function (p) { return mapPt(p, njX, njY); }) }); });
  const msFerries = ((ms.bgViz && ms.bgViz.ferries) || []).map(function (f) { return Object.assign({}, f, { pts: f.pts.map(function (p) { return mapPt(p, msX, msY); }) }); });

  const placesAll = (G.places || []).map(function (p) {
    const t = p[3], n = p[0], c = p[4] || 0;
    const b = c === 1 ? (/大道$|大街$/.test(n) ? 1.1 : 1.0)
      : c === 2 ? 1.0 : c === 4 ? 1.05 : c === 3 ? 0.35
      : t === 5 ? 1.05 : t === 6 ? 0.64 : t === 1 ? 0.55
      : t === 2 ? (/镇$|村$|社区$|庄$|冲$|圩$|郢$/.test(n) ? 0.5 : 0.42)
      : t === 3 ? 0.12 : 0.2;
    return [p[0], p[1], p[2], t, b, c];
  });
  const ST = {}; for (const p of G.places || []) if (p[3] <= 1 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[String(name || '').replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  const snapAnchors = function (tasks) {
    for (const t of tasks) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }
    return tasks;
  };

  // ==================== 1. 南京侧（msnj，主入口） ====================
  const njTraits = (nj.traits || []).map(function (t) {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos, njX, njY);
    return o;
  });
  const njEras = (nj.eras || []).map(function (e) {
    const o = cp(e);
    if (o.goals) o.goals = o.goals.map(function (t) { return mapTask(t, njX, njY); });
    return o;
  });
  const njHistTasks = snapAnchors((nj.histTasks || []).map(function (t) { return mapTask(t, njX, njY); }));
  const njDynTasks = snapAnchors((nj.dynTasks || []).map(function (t) { return mapTask(t, njX, njY); }));

  const dataNj = {
    traits: njTraits,
    city: '南京',
    saveName: '南京-马鞍山',
    riverName: '长江',
    hsrYear: 2010,
    walls: walls,
    stages: cp(nj.stages) || [[2005, '一号线开通'], [2010, '双线成网'], [2014, '青奥扩网']],
    stageLast: nj.stageLast || '都市圈放射网时期',
    eras: njEras,
    briefing: {
      lead: '2000 年的南京与马鞍山沿长江一衣带水，两城共用同一份存档与日期。把镜头往西南移过宁马省界或按 Q 即可切换到马鞍山（含主城、当涂、博望、和县、含山、沈巷），也能直接跨过省界连续画宁马线（S2）与宁和线（S3）。',
      modes: nj.briefing ? cp(nj.briefing.modes) : [],
    },
    airport: nj.airport ? Object.assign({}, cp(nj.airport), nj.airport.pos ? { pos: mapPt(nj.airport.pos, njX, njY) } : null) : null,
    runways: njRunways,
    regions: cp(njBaseRegions).concat(asPartnerTerritory(msBaseRegions, '马鞍山'), cp(outerRegions)),
    defaultRegion: { id: 'outer', name: '图外缘', open: null, empty: true, passOnly: true, lockNote: '超出宁马双城覆盖范围，暂不开放建设' },
    plans: CM.DATA.plans,
    centers: (nj.centers || []).map(function (c) { return mapObjXY(cp(c), njX, njY); }),
    rural: cp(nj.rural) || { pop: 180, jobs: 55 },
    roadYears: Object.assign({}, ms.roadYears, nj.roadYears),
    railYears: Object.assign({}, ms.railYears, nj.railYears),
    bridgeYears: Object.assign({}, ms.bridgeYears, nj.bridgeYears),
    bridgeDefaultYear: 2000,
    simRoads: sharedSimRoads,
    bgViz: { ferries: njFerries },
    landmarks: (nj.landmarks || []).map(function (l) { return mapObjXY(cp(l), njX, njY); }),
    facilities: (nj.facilities || []).map(function (f) { return mapFac(f, njX, njY); }),
    districtLabels: cp(nj.districtLabels) || [],
    events: cp(nj.events) || [],
    histTasks: njHistTasks,
    dynTasks: njDynTasks,
    scenarios: cp(nj.scenarios) || [],
    lineColorsNice: cp(nj.lineColorsNice) || ['#009ace', '#c8102e', '#009a44', '#f0a500', '#764c9e', '#c9a063', '#4fb3a5', '#e3721c'],
    places: placesAll,
  };

  const cfgNj = Object.assign({}, njMap.cfg, {
    W: 450, H: 420, ZONE: 10,
    START: { y: 2000, m: 1, d: 1, minute: 360 },
  });

  // ==================== 2. 马鞍山侧（msnj_ms，搭档） ====================
  const msTraits = (ms.traits || []).map(function (t) {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos, msX, msY);
    return o;
  });
  const msEras = (ms.eras || []).map(function (e) {
    const o = cp(e);
    if (o.goals) o.goals = o.goals.map(function (t) { return mapTask(t, msX, msY); });
    return o;
  });
  const msHistTasks = snapAnchors((ms.histTasks || []).map(function (t) { return mapTask(t, msX, msY); }));
  const msDynTasks = snapAnchors((ms.dynTasks || []).map(function (t) { return mapTask(t, msX, msY); }));

  const dataMs = {
    traits: msTraits,
    city: '马鞍山',
    saveName: '南京-马鞍山',
    riverName: '长江',
    hsrYear: 2015,
    walls: walls,
    stages: cp(ms.stages) || [[2008, '跨江起步'], [2015, '高铁时代'], [2021, '宁马同城']],
    stageLast: ms.stageLast || '宁马同城化时期',
    eras: msEras,
    briefing: {
      lead: '这里是宁马双城的马鞍山一侧（完整包含江东主城、当涂、博望与江北和县、含山、沈巷、郑蒲港）。向东北越过省界即可无缝接轨南京线网，按 Q 可随时切回南京。',
      modes: ms.briefing ? cp(ms.briefing.modes) : [],
    },
    airport: null,
    runways: msRunways,
    regions: cp(msBaseRegions).concat(asPartnerTerritory(njBaseRegions, '南京'), cp(outerRegions)),
    defaultRegion: { id: 'outer', name: '图外缘', open: null, empty: true, passOnly: true, lockNote: '超出宁马双城覆盖范围，暂不开放建设' },
    plans: CM.DATA.plans,
    centers: (ms.centers || []).map(function (c) { return mapObjXY(cp(c), msX, msY); }),
    rural: cp(ms.rural) || { pop: 140, jobs: 40 },
    roadYears: Object.assign({}, ms.roadYears, nj.roadYears),
    railYears: Object.assign({}, ms.railYears, nj.railYears),
    bridgeYears: Object.assign({}, ms.bridgeYears, nj.bridgeYears),
    bridgeDefaultYear: 2000,
    simRoads: sharedSimRoads,
    bgViz: { ferries: msFerries },
    landmarks: (ms.landmarks || []).map(function (l) { return mapObjXY(cp(l), msX, msY); }),
    facilities: (ms.facilities || []).map(function (f) { return mapFac(f, msX, msY); }),
    districtLabels: cp(ms.districtLabels) || [],
    events: cp(ms.events) || [],
    histTasks: msHistTasks,
    dynTasks: msDynTasks,
    scenarios: cp(ms.scenarios) || [],
    lineColorsNice: cp(ms.lineColorsNice) || ['#2b7ea8', '#d94841', '#1d9e75', '#e08b1b', '#7f56d9'],
    places: placesAll,
  };

  const cfgMs = Object.assign({}, msMap.cfg, {
    W: 450, H: 420, ZONE: 10,
    START: { y: 2000, m: 1, d: 1, minute: 360 },
  });

  const njCamX = njX(njMap.cam ? njMap.cam.cx : 112), njCamY = njY(njMap.cam ? njMap.cam.cy : 112);
  const msCamX = msX(256), msCamY = msY(166);

  // 登记宁马双城互联对（选图页由 CM.mapGroup 自动合并显示「南京–马鞍山」主卡，隐藏 msnj_ms）
  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'msnj',
    name: '南京-马鞍山',
    city: '南京',
    saveName: '南京-马鞍山',
    title: '南京-马鞍山 · 2000',
    sub: '真实地理 · 双城互联 · 2000 年起 · 人民币',
    desc: '独立双城互联剧本：完整涵盖南京既有地图范围与马鞍山全域（含当涂、博望、和县、含山、沈巷）。两市各自独立经营、共用存档与日期，越过省界自动切换并支持跨省连续绘线。',
    facts: [['范围', '112.5 km × 105 km'], ['起始', '2000 年'], ['人口', '宁马双城'], ['模式', '双城互联 · 挑战 / 自由']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'msnj-2000',
    twin: { map: 'msnj_ms', name: '马鞍山', title: '宁马', ox: 0, oy: 0, region: MS_IDS },
    region: '中国内地',
    tagline: '宁马同城真双城，古都与钢城跨省共建',
    difficulty: 3,
    tags: ['双城', '跨市线路', '越江', '无地铁开局'],
    intro: '南京与马鞍山共用同一份存档与日期。移动地图越过宁马市界或按 Q 即可在南京与马鞍山之间自由切换，两城各自拥有独立的财政、任务、车队与公司，也可直接跨过省界连续画宁马线（S2）与宁和线（S3）并按乘车里程分账。',
    features: [
      ['bridge', '跨省跨市线路', '越过宁马省界连续绘线，两城同时确认建设，跨市客流与票款按乘车里程自动分账'],
      ['map', '马鞍山全域 + 南京全图', '不扩大南京既有覆盖区，完整纳入马鞍山主城、当涂、博望与江北和县、含山、沈巷'],
      ['train', '双城独立体系', '南京侧配属南京本地车型与主城任务，马鞍山侧独立财政与钢城转型任务，Q 键一键切换'],
    ],
    highlights: [[2005, '南京 1 号线时代'], [2010, '南京南站启用'], [2013, '马鞍山长江大桥通车'], [2014, '南京青奥会'], [2015, '江北新区与宁安高铁'], [2026, '宁马线（S2）贯通']],
    geo: G,
    econ: Object.assign({}, njMap.econ || { devOffset: -5, money: 0.95 }),
    data: dataNj,
    cfg: cfgNj,
    cam: { cx: njCamX, cy: njCamY, zoom: 16 },
  }, {
    id: 'msnj_ms',
    name: '马鞍山',
    city: '马鞍山',
    saveName: '南京-马鞍山',
    title: '马鞍山（宁马双城） · 2000',
    sub: '真实地理 · 2000 年起 · 人民币',
    desc: '宁马双城的马鞍山一侧：涵盖江东主城、当涂、博望与江北和县、含山、沈巷、郑蒲港，向北接轨南京。',
    facts: [['范围', '马鞍山全域'], ['起始', '2000 年'], ['人口', '约 216 万'], ['模式', '双城互联']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'msnj-ms-2000',
    twin: { map: 'msnj', name: '南京', title: '宁马', ox: 0, oy: 0, region: NJ_IDS },
    region: '中国内地',
    tagline: '一江两岸连接古都南京，打造宁马都市圈南翼线网',
    difficulty: 3,
    tags: ['双城', '越江', '跨市线路'],
    intro: '完整保留马鞍山一江两岸全域格局，既可修通市内过江骨干线，也可向北越过省界直通南京西善桥与浦口。',
    features: [['bridge', '北接南京', '跨过宁马市界即可与南京地铁贯通运营并按里程分账']],
    highlights: [[2008, '跨江起步'], [2013, '马鞍山长江大桥通车'], [2015, '宁安高铁通车'], [2026, '宁马同城']],
    geo: Object.assign({}, G),
    econ: Object.assign({}, msMap.econ || { devOffset: -8, money: 0.9 }),
    data: dataMs,
    cfg: cfgMs,
    cam: { cx: msCamX, cy: msCamY, zoom: 16 },
  });
})(window.CM);
