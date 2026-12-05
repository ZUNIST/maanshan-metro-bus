'use strict';
// 南京–马鞍山双城 · 2000 独立剧本（单图双账模式）。
// 地理来自 js/geo_msnj.js（由 tools/build-geo-msnj.mjs 从 geo_nj.js 与 geo_ms.js 按真实 250 m/格比例拼接重投影生成，
// 450 × 420 格，ZONE = 10）：不扩大南京既有地图覆盖区，完整保留马鞍山全域（含主城、当涂、博望、和县、含山、沈巷）。
// 账户划分：南京（nj）与马鞍山（ms）共用连续线网与时钟，各自独立拨款、融资与分账核算。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let msMap = null, njMap = null;
  for (const m of CM.MAP_LIST) {
    if (m.id === 'ms') msMap = m;
    if (m.id === 'nj') njMap = m;
  }
  const G = CM.GEOS && CM.GEOS.msnj;
  if (!msMap || !njMap || !G || !G.proj) return;

  const U = CM.U;
  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };

  // 坐标换算：与 tools/build-geo-msnj.mjs 保持完全一致
  const PT = G.proj, PN = njMap.geo.proj, PM = msMap.geo.proj;
  const NJ_DX = (PN.lon0 - PT.lon0) * PT.kx;
  const NJ_DY = (PT.lat0 - PN.lat0) * PT.ky;
  const njX = x => +(x + NJ_DX).toFixed(2);
  const njY = y => +(y + NJ_DY).toFixed(2);

  const MS_SX = PT.kx / PM.kx, MS_SY = PT.ky / PM.ky;
  const MS_TX = (PM.lon0 - PT.lon0) * PT.kx, MS_TY = (PT.lat0 - PM.lat0) * PT.ky;
  const msX = x => +(x * MS_SX + MS_TX).toFixed(2);
  const msY = y => +(y * MS_SY + MS_TY).toFixed(2);

  const mapPt = (p, fx, fy) => [fx(p[0]), fy(p[1])];
  const mapPoly = (poly, fx, fy) => {
    if (!Array.isArray(poly) || !poly.length) return poly;
    if (typeof poly[0][0] === 'number') return poly.map(p => mapPt(p, fx, fy));
    return poly.map(ring => mapPoly(ring, fx, fy));
  };
  const mapObjXY = (o, fx, fy) => {
    if (!o || typeof o !== 'object') return o;
    if (Number.isFinite(o.x) && Number.isFinite(o.y)) { o.x = fx(o.x); o.y = fy(o.y); }
    return o;
  };
  const mapTask = (t, fx, fy, account) => {
    const o = cp(t);
    o.account = account;
    if (Array.isArray(o.anchors)) o.anchors = o.anchors.map(a => Array.isArray(a) ? a : mapObjXY(a, fx, fy));
    if (Array.isArray(o.parts)) for (const p of o.parts) if (Array.isArray(p.anchors)) p.anchors = p.anchors.map(a => Array.isArray(a) ? a : mapObjXY(a, fx, fy));
    return o;
  };
  const mapFac = (f, fx, fy) => {
    const o = cp(f);
    if (Array.isArray(o.at)) o.at = mapPt(o.at, fx, fy);
    if (Array.isArray(o.rw)) o.rw = o.rw.map(p => mapPt(p, fx, fy));
    return o;
  };

  const nj = cp(njMap.data);
  const ms = cp(msMap.data);

  // 1. 片区：南京既有片区（account:'nj'） + 马鞍山全域片区（account:'ms'） + 境外禁建/可穿过区
  const njRegions = [];
  for (const r of nj.regions || []) {
    if (r.id === 'outside') continue;   // 剔除南京原版中把花山/雨山设为市外的条目
    if (r.poly) r.poly = mapPoly(r.poly, njX, njY);
    r.account = 'nj';
    njRegions.push(r);
  }
  const msRegions = [];
  const msBorderRegions = [];
  for (const r of ms.regions || []) {
    if (r.id === 'nj') continue;        // 剔除马鞍山原版中把南京设为境外的条目
    if (r.poly) r.poly = mapPoly(r.poly, msX, msY);
    if (r.id === 'jjz' && Array.isArray(r.streets)) {
      r.streets = r.streets.map(s => s === '江东街道' ? '马鞍山·江东街道' : s);
    }
    if (r.id === 'cs' && Array.isArray(r.streets)) {
      r.streets = r.streets.filter(s => s !== '梅山街道');
    }
    if (r.passOnly) {
      msBorderRegions.push(r);
    } else {
      r.account = 'ms';
      msRegions.push(r);
    }
  }
  const regions = njRegions.concat(msRegions, [
    { id: 'nj_outside', name: '来安·句容（市外）', district: ['来安县', '句容市'], open: null, empty: true, passOnly: true,
      lockNote: '邻近市县，不属于宁马双城建设范围：线路可以穿过，不能设站' },
    { id: 'gaochun', name: '高淳（覆盖区外）', district: ['高淳区'], open: null, empty: true, passOnly: true,
      lockNote: '超出南京既有地图覆盖范围，线路可以穿过，暂不开放设站' },
  ], msBorderRegions);

  // 2. 明城墙、机场跑道、模拟道路、轮渡
  const walls = (nj.walls || []).map(w => {
    const o = cp(w);
    o.lines = (o.lines || []).map(line => line.map(p => mapPt(p, njX, njY)));
    return o;
  });
  const runways = (nj.runways || []).map(r => Object.assign({}, r, { a: mapPt(r.a, njX, njY), b: mapPt(r.b, njX, njY) }))
    .concat((ms.runways || []).map(r => Object.assign({}, r, { a: mapPt(r.a, msX, msY), b: mapPt(r.b, msX, msY) })));
  const simRoads = (nj.simRoads || []).map(r => Object.assign({}, r, { p: r.p.map(q => mapPt(q, njX, njY)) }))
    .concat((ms.simRoads || []).map(r => Object.assign({}, r, { p: r.p.map(q => mapPt(q, msX, msY)) })));
  const ferries = ((nj.bgViz && nj.bgViz.ferries) || []).map(f => Object.assign({}, f, { pts: f.pts.map(p => mapPt(p, njX, njY)) }))
    .concat(((ms.bgViz && ms.bgViz.ferries) || []).map(f => Object.assign({}, f, { pts: f.pts.map(p => mapPt(p, msX, msY)) })));

  // 3. 人口与就业中心：
  //    南京为 19 个大半径高斯中心（r ≈ 1.0–1.5），马鞍山为 OSM 建成区细格掩膜中心（r = 0.09）。
  //    按两城真实面积与人口比例（南京 460 万 / 马鞍山 216 万）校准中心权重，使 2000 年总人口 676 万合理分布在两城。
  const NJ_CENTER_K = 1.8, MS_POP_K = 1.15, MS_JOBS_K = 2.0;
  const njCenters = (nj.centers || []).map(c => {
    const o = mapObjXY(cp(c), njX, njY);
    o.pop = Math.round((o.pop || 0) * NJ_CENTER_K);
    o.jobs = Math.round((o.jobs || 0) * NJ_CENTER_K);
    return o;
  });
  const msCenters = (ms.centers || []).map(c => {
    const o = mapObjXY(cp(c), msX, msY);
    o.pop = Math.round((o.pop || 0) * MS_POP_K);
    o.jobs = Math.round((o.jobs || 0) * MS_JOBS_K);
    return o;
  });
  const centers = njCenters.concat(msCenters);

  // 4. 地标与重要设施
  const landmarks = (nj.landmarks || []).map(l => mapObjXY(cp(l), njX, njY))
    .concat((ms.landmarks || []).map(l => mapObjXY(cp(l), msX, msY)));
  const facilities = (nj.facilities || []).map(f => mapFac(f, njX, njY))
    .concat((ms.facilities || []).map(f => mapFac(f, msX, msY)));

  // 5. 城市特色（合并两城特有机制，去重基础单例；每图最多 3 项招牌 star，保留两城最具代表性的 3 项）
  const njTraits = (nj.traits || []).map(t => {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos, njX, njY);
    if (o.use === 'megaEvent') o.star = false;
    return o;
  });
  const SKIP_MS_TRAITS = new Set(['finance', 'crossing', 'scenic', 'newDistrict']);
  const msTraits = (ms.traits || []).filter(t => !SKIP_MS_TRAITS.has(t.use)).map(t => {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos, msX, msY);
    return o;
  });
  const traits = njTraits.concat(msTraits);

  // 6. 发展阶段（按两城阶段起止年份并集合并，2016 年起加入宁马同城跨市通勤走廊）
  const eraStarts = [...new Set((nj.eras || []).concat(ms.eras || []).map(e => e.from))].sort((a, b) => a - b);
  const eraAt = (list, y) => list.filter(e => e.from <= y).at(-1) || list[0];
  const eras = eraStarts.map(from => {
    const a = eraAt(nj.eras, from), b = eraAt(ms.eras, from);
    const grow = { pop: Object.assign({}, a.grow?.pop, b.grow?.pop), jobs: Object.assign({}, a.grow?.jobs, b.grow?.jobs) };
    const relocate = { pop: Object.assign({}, a.relocate?.pop, b.relocate?.pop), jobs: Object.assign({}, a.relocate?.jobs, b.relocate?.jobs) };
    const corridors = (a.corridors || []).concat(b.corridors || []);
    if (from >= 2016) {
      corridors.push({ a: 'hsz_old', b: 'xinjiekou', f: 1.15 }, { a: 'hly', b: 'yuhua', f: 1.15 }, { a: 'bw', b: 'lukou', f: 1.12 }, { a: 'hx', b: 'jiangpu', f: 1.1 });
    }
    const goals = (a.goals || []).map(t => mapTask(t, njX, njY, 'nj')).concat((b.goals || []).map(t => mapTask(t, msX, msY, 'ms')));
    return Object.assign({}, a, {
      id: 'msnj-era-' + from, from, grow, relocate,
      summary: '【南京】' + a.summary + '\n\n【马鞍山】' + b.summary,
      corridors, goals,
    });
  });

  // 7. 历史事件（去重 2020-01 疫情与 2021-01 模拟提示，标注事件任务所属城市）
  const tagEvent = (e, account) => {
    const o = cp(e);
    if (o.task) o.task.account = account;
    return o;
  };
  const msEvents = (ms.events || []).filter(e => !(e.y === 2020 && e.m === 1) && !(e.y === 2021 && e.m === 1) && !(e.y === 2000 && e.m === 1));
  const events = (nj.events || []).map(e => tagEvent(e, 'nj'))
    .concat(msEvents.map(e => tagEvent(e, 'ms')))
    .sort((a, b) => a.y - b.y || (a.m || 1) - (b.m || 1));

  // 8. 历史与动态任务（标注各自账户 + 增设宁马跨市 S2 走廊任务）
  const histTasks = (nj.histTasks || []).map(t => mapTask(t, njX, njY, 'nj'))
    .concat((ms.histTasks || []).filter(t => t.type !== 'coverage').map(t => mapTask(t, msX, msY, 'ms')));
  histTasks.push({
    id: 'msnj_s2', account: 'ms', appear: [2018, 1], deadline: [2027, 12], type: 'connect', reward: 55000,
    title: '宁马同城直通线',
    desc: '南京西南的西善桥、板桥与马鞍山慈湖、主城紧密相连。修一条跨省市域轨道，把西善桥、慈湖与马鞍山主城直接连成一线。',
    anchors: [
      { name: '西善桥', x: njX(67.2), y: njY(134.8), r: 4 },
      { name: '慈湖', x: msX(258.2), y: msY(142.5), r: 4 },
      { name: '解放路', x: msX(265.4), y: msY(168.3), r: 4 },
    ],
  });
  const dynTasks = (nj.dynTasks || []).map(t => mapTask(t, njX, njY, 'nj'))
    .concat((ms.dynTasks || []).map(t => mapTask(t, msX, msY, 'ms')));
  const scenarios = (nj.scenarios || []).concat(ms.scenarios || []);

  // 9. 人口曲线、岗位比、双城拨款与财政
  const njPop = njMap.cfg.growth.popCurve, msPop = msMap.cfg.growth.popCurve;
  const popYears = [...new Set(njPop.concat(msPop).map(p => p[0]))].sort((a, b) => a - b);
  const popCurve = popYears.map(y => [y, Math.round(U.interp(njPop, y) + U.interp(msPop, y))]);
  const njJobs = njMap.cfg.growth.jobsRatio, msJobs = msMap.cfg.growth.jobsRatio;
  const jobsRatio = popYears.map(y => {
    const pN = U.interp(njPop, y), pM = U.interp(msPop, y);
    return [y, +((pN * U.interp(njJobs, y) + pM * U.interp(msJobs, y)) / (pN + pM)).toFixed(4)];
  });

  const njGrant = njMap.cfg.economy.grantBase;
  const msGrant = msMap.cfg.economy.grantBase;
  const grantYears = [...new Set(njGrant.concat(msGrant).map(p => p[0]))].sort((a, b) => a - b);
  const grantBase = grantYears.map(y => [y, Math.round(U.interp(njGrant, y) + U.interp(msGrant, y))]);

  const njFunds = njMap.cfg.economy.startFunds, msFunds = msMap.cfg.economy.startFunds;
  const njDebt = njMap.cfg.economy.debtLimit, msDebt = msMap.cfg.economy.debtLimit;

  const data = {
    traits,
    city: '南京-马鞍山',
    saveName: '南京-马鞍山',
    riverName: '长江',
    hsrYear: 2010,
    walls,
    stages: [[2005, '宁马起步'], [2011, '高铁与跨江'], [2016, '同城化加速']],
    stageLast: '宁马都市圈时期',
    eras,
    briefing: {
      lead: '2000 年的南京与马鞍山沿长江一衣带水，两城尚未建成一公里地铁。本剧本完整囊括既有南京与马鞍山全域，两城共用一张连续线网与时钟，各自独立核算财政拨款与收支。',
      modes: [
        ['metro', '双城共网', '南京与马鞍山可在同一张地图无缝联通，宁马线（S2）、宁和线（S3）与两城干线可自由贯通运营。'],
        ['coin', '宁马分账', '财政面板设有「宁马账户」页，建设费、票款与运营费按区段所在城市自动分摊，两市分别获得拨款。'],
        ['bridge', '长江双段过江', '南京段（长江大桥/隧道/江心洲）与马鞍山段（马鞍山长江大桥/江心洲）均有高额过江通道需求。'],
        ['rail', '高铁与机场', '南京站、南京南站、禄口机场与马鞍山东站、巢马高铁按史实年份陆续启用。'],
      ],
    },
    airport: null,
    runways,
    regions,
    defaultRegion: { id: 'outer', name: '图外缘', open: null, empty: true, passOnly: true, lockNote: '超出宁马双城覆盖范围，暂不开放建设' },
    plans: CM.DATA.plans,
    centers,
    rural: { pop: 160, jobs: 45 },
    roadYears: Object.assign({}, ms.roadYears, nj.roadYears),
    railYears: Object.assign({}, ms.railYears, nj.railYears),
    bridgeYears: Object.assign({}, ms.bridgeYears, nj.bridgeYears),
    bridgeDefaultYear: 2000,
    simRoads,
    bgViz: { ferries },
    landmarks,
    facilities,
    districtLabels: (nj.districtLabels || []).concat(ms.districtLabels || []),
    events,
    histTasks,
    dynTasks,
    scenarios,
    dualCity: {
      ids: ['nj', 'ms'],
      names: { nj: '南京', ms: '马鞍山' },
      tab: '宁马账户',
      funds: { nj: njFunds, ms: msFunds },
      debtLimit: { nj: njDebt, ms: msDebt },
      grants: { nj: njGrant, ms: msGrant },
    },
    taskNote: '双城历史与动态任务分别归属南京与马鞍山账户；宁马跨市走廊可一条线直通两城。',
    dataNote: [
      ['真实地理', 'hist', '由南京（geo_nj.js）与马鞍山全域（geo_ms.js）按真实 250 m/格比例拼接重投影生成（450 × 420 格，交通小区 10 格）。不扩大南京既有覆盖区，完整保留马鞍山全域（含主城、当涂、博望、和县、含山、沈巷）。'],
      ['双城分账', 'sim', '南京账户与马鞍山账户共用连续线网与日期，各自独立获得拨款并按区段归属分摊建设、票款与运营收支。'],
      ['估算与模拟', 'est', '两城人口曲线合并为 676 万（2000 年）至 1210 万（2030 年+）；2021 年之后为模型推演。'],
    ],
    lineColorsNice: ['#009ace', '#c8102e', '#009a44', '#f0a500', '#764c9e', '#c9a063', '#4fb3a5', '#e3721c', '#2b6f8f', '#e66fa5'],
    places: (G.places || []).map(function (p) {
      const t = p[3], n = p[0], c = p[4] || 0;
      const b = c === 1 ? (/大道$|大街$/.test(n) ? 1.1 : 1.0)
        : c === 2 ? 1.0
        : c === 4 ? 1.05
        : c === 3 ? 0.35
        : t === 5 ? 1.05
        : t === 6 ? 0.64
        : t === 1 ? 0.55
        : t === 2 ? (/镇$|村$|社区$|庄$|冲$|圩$|郢$/.test(n) ? 0.5 : 0.42)
        : t === 3 ? 0.12 : 0.2;
      return [p[0], p[1], p[2], t, b, c];
    }),
  };

  const ST = {}; for (const p of G.places || []) if (p[3] <= 1 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  for (const t of data.histTasks.concat(data.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }

  const cfg = Object.assign({}, njMap.cfg, {
    W: 450, H: 420, ZONE: 10,
    START: { y: 2000, m: 1, d: 1, minute: 360 },
    growth: Object.assign({}, njMap.cfg.growth, { popCurve, jobsRatio }),
    economy: Object.assign({}, njMap.cfg.economy, {
      startFunds: njFunds + msFunds,
      debtLimit: njDebt + msDebt,
      grantBase,
      rewardScale: 1.15,
    }),
    macro: Object.assign({}, njMap.cfg.macro, {
      area: '宁马双城范围（南京既有覆盖区 + 马鞍山全域）',
      gdp0: (njMap.cfg.macro.gdp0 || 8700000) + (msMap.cfg.macro.gdp0 || 1900000),
    }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'msnj',
    name: '南京-马鞍山',
    city: '南京-马鞍山',
    saveName: '南京-马鞍山',
    title: '南京-马鞍山 · 2000',
    sub: '真实地理 · 双城双账 · 2000 年起 · 人民币',
    desc: '独立双城剧本：完整涵盖南京既有地图范围与马鞍山全域（含当涂、博望、和县、含山、沈巷）。宁马两市独立拨款分账，一条线网打通宁马都市圈。',
    facts: [['范围', '112.5 km × 105 km'], ['起始', '2000 年'], ['人口', '约 676 万'], ['模式', '双城双账 · 挑战 / 自由']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 1,
    scenario: 'msnj-2000',
    region: '中国内地',
    tagline: '宁马同城一张网，古都与钢城双城共建',
    difficulty: 3,
    tags: ['双城双账', '跨省都市圈', '无地铁开局'],
    intro: '2000 年的南京与马鞍山沿长江紧紧相邻，新街口与解放路直线相距不过五十公里。本剧本在不扩大南京既有覆盖区的前提下，完整纳入马鞍山全域，与南京无缝拼接为一张 112.5 km × 105 km 的连续地图。两城独立拨款、按区段分账，你可以从明城墙下一直修到雨山湖与长江两岸，亲手织出宁马都市圈轨交网。',
    features: [
      ['coin', '宁马双城分账', '南京与马鞍山各自独立拨款与资金账户，跨市线路的建设、票款与运营按里程自动分账'],
      ['map', '马鞍山全域 + 南京全图', '完整包含马鞍山全域（含当涂、博望、和县、含山、沈巷）与既有南京范围，不裁切任何城区'],
      ['train', '宁马都市圈贯通', '支持修通宁马线（S2）、宁和线（S3）与两城地铁/有轨电车/公交，且可用南京本地真实车型'],
    ],
    highlights: [[2002, '河西新城与秀山新区起步'], [2011, '南京南站启用、含山和县划归'], [2013, '马鞍山长江大桥通车'], [2014, '南京青奥会与首条过江地铁'], [2015, '江北新区获批与宁安高铁'], [2026, '宁马线（S2）全线贯通']],
    geo: G,
    econ: { devOffset: -5, money: 0.95 },
    data: data,
    cfg: cfg,
    cam: { cx: 318, cy: 175, zoom: 12 },
  });
})(window.CM);
