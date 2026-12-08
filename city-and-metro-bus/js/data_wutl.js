'use strict';
// 芜湖–铜陵双城 · 2000 独立剧本（单图双账模式）。
// 复用芜湖全域地理（geo_wu.js，504 × 424 格，126 km × 106 km），与单城「芜湖」各自独立，互不干扰。
// 账户划分：
//   · 芜湖（wu）：镜湖、弋江、鸠江、湾沚、繁昌、南陵、无为全部 7 个市辖区县；
//   · 铜陵（tl）：铜官区、义安区、郊区（不含枞阳县，枞阳县保留为 passOnly 邻县）。
// 两城共用连续线网与同一时钟，沿江线路可直通两市；建设、拨款、融资、票款与运营费按区段所在城市分别核算。
(function (CM) {
  if (!CM.MAP_LIST) return;
  const base = CM.MAP_LIST.find(function (m) { return m.id === 'wu'; });
  if (!base || !base.geo || !base.geo.proj) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };

  const P = base.geo.proj;
  const ll = function (lat, lon) {
    const w = CM.U.gcj2wgs(lat, lon);
    return [+((w[1] - P.lon0) * P.kx).toFixed(2), +((P.lat0 - w[0]) * P.ky).toFixed(2)];
  };
  const poly = function (pts) { return pts.map(function (p) { return ll(p[0], p[1]); }); };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 4 }; };

  const d = cp(base.data);
  d.city = '芜湖-铜陵';
  d.saveName = '芜湖-铜陵';

  // 1) 剔除原单城图里的「铜陵市区 passOnly」占位，将芜湖非 passOnly 片区标记为 wu
  const origRegions = d.regions.filter(function (r) { return r && r.id !== 'tl'; });
  for (const r of origRegions) {
    if (!r.passOnly) r.account = 'wu';
  }

  // 铜陵风景区（天井湖湖心，收紧至湖面避免压住市区街道）与 5 个核心组团 + 3 个区县兜底（均归属 tl）
  const tianjinghu = poly([[30.9415, 117.8075], [30.9415, 117.8130], [30.9355, 117.8130], [30.9355, 117.8075]]);
  const tlScenics = [
    { id: 'tl_tjh', account: 'tl', name: '天井湖公园', poly: tianjinghu, scenic: true, open: null, relief: 15, lockNote: '城市湖泊公园，不可开发', note: '铜陵城中心的天井湖景区。' },
  ];
  const tlClusters = [
    { id: 'tl_tg', account: 'tl', name: '铜官主城（铜官山·天井湖）', poly: poly([[30.9680, 117.7820], [30.9700, 117.8450], [30.9150, 117.8450], [30.9150, 117.7820]]), open: 2000, plan: 'oldmix', urban: true, note: '铜陵老城中心，铜官山、铜陵有色与天井湖周边。' },
    { id: 'tl_jkq', account: 'tl', name: '铜陵经开区·新城', poly: poly([[31.0120, 117.7850], [31.0140, 117.8550], [30.9680, 117.8550], [30.9680, 117.7850]]), open: 2004, plan: 'ind', urban: true, note: '翠湖与经开区，铜陵向北拓展的新城与产业园区。' },
    { id: 'tl_szs', account: 'tl', name: '狮子山·高新区', poly: poly([[30.9650, 117.8550], [30.9660, 117.9250], [30.9050, 117.9250], [30.9050, 117.8550]]), open: 2000, plan: 'ind', urban: true, note: '狮子山城区、铜陵站与高新技术产业区。' },
    { id: 'tl_ws', account: 'tl', name: '义安主城（五松·顺安）', poly: poly([[30.9850, 117.9250], [30.9860, 117.9900], [30.9350, 117.9900], [30.9350, 117.9250]]), open: 2000, plan: 'mix', urban: true, note: '原铜陵县城五松与顺安镇区。' },
    { id: 'tl_dt', account: 'tl', name: '大通古镇·桥南', poly: poly([[30.9150, 117.7350], [30.9150, 117.8150], [30.7950, 117.8150], [30.7950, 117.7350]]), open: 2004, plan: 'mix', note: '大通古镇、横港港区与桥南街道。' },
  ];
  const tlFallbacks = [
    { id: 'tl_tg_r', account: 'tl', name: '铜官区（其余）', district: ['铜官区'], open: 2000, plan: 'res', urban: true, note: '铜官区其余街道与西湖镇一带。' },
    { id: 'tl_ya_r', account: 'tl', name: '义安区（其余）', district: ['义安区'], open: 2004, plan: 'resind', note: '义安区其余乡镇：钟鸣、东联、西联、天门、胥坝、老洲等。' },
    { id: 'tl_jq_r', account: 'tl', name: '郊区（江北·大通外围）', district: ['郊区'], open: 2006, plan: 'res', note: '铜陵郊区（含老洲、灰河、陈瑶湖、周潭等，不含枞阳县）。' },
  ];

  // 按顺序重组：风景区 -> 城区组团 -> 区县兜底 -> 邻市 passOnly
  const scenics = origRegions.filter(function (r) { return r.scenic; });
  const clusters = origRegions.filter(function (r) { return !r.scenic && !r.district && !r.passOnly; });
  const fallbacks = origRegions.filter(function (r) { return !r.scenic && r.district && !r.passOnly; });
  const neighbors = origRegions.filter(function (r) { return r.passOnly; });
  d.regions = scenics.concat(tlScenics, clusters, tlClusters, fallbacks, tlFallbacks, neighbors);

  // 2) 区域经济（芜湖 7 区县 + 铜陵 3 市辖区 = 10 区县）
  d.districtTier = (d.districtTier || []).concat(['铜官区', '义安区', '郊区']);
  d.districtOf = Object.assign({}, d.districtOf, {
    tl_tjh: '铜官区', tl_tg: '铜官区', tl_jkq: '铜官区', tl_szs: '铜官区', tl_tg_r: '铜官区',
    tl_ws: '义安区', tl_ya_r: '义安区',
    tl_dt: '郊区', tl_jq_r: '郊区',
  });

  // 3) 铜陵区县与镇街标签
  const tlLabels = [
    ['铜官区', ['铜官区']],
    ['义安区', ['义安区']],
    ['郊区', ['郊区']],
    ['五松镇', 30.9583, 117.8048],
    ['狮子山', 30.9349, 117.8887],
    ['顺安镇', 30.9523, 117.9556],
    ['钟鸣镇', 30.9757, 118.0532],
    ['西湖镇', 30.9537, 117.8750],
    ['西联镇', 31.0197, 117.9225],
    ['东联镇', 31.0088, 117.9890],
    ['大通镇', 30.8134, 117.7572],
    ['天门镇', 30.8321, 117.8399],
    ['胥坝乡', 31.0896, 117.8454],
    ['老洲镇', 30.8543, 117.7192],
    ['灰河乡', 30.9759, 117.6861],
    ['陈瑶湖镇', 30.8622, 117.6316],
    ['周潭镇', 30.9112, 117.5673],
    ['桥南街道', 30.9067, 117.7993],
    ['东郊街道', 30.9326, 117.8360],
    ['新城街道', 30.9754, 117.8332],
    ['横港', 30.8814, 117.7489],
  ].map(function (t) {
    if (typeof t[1] === 'number') { const p = ll(t[1], t[2]); return [t[0], [p[0], p[1]]]; }
    return t;
  });
  d.districtLabels = (d.districtLabels || []).concat(tlLabels);

  // 4) 铜陵人口与岗位中心
  const tlCentersRaw = [
    [30.9452, 117.8104, 240000, 150000, 0.56, 'c'],  // 铜官主城（5×5 连续建成区）
    [30.9349, 117.8887, 90000, 75000, 0.50, 'c'],    // 狮子山·高新区
    [30.9800, 117.8220, 65000, 68000, 0.46, 'c'],    // 铜陵经开区·新城
    [30.9523, 117.9556, 52000, 32000, 0.48],         // 五松·顺安
    [30.8134, 117.7572, 28000, 16000, 0.42],         // 大通古镇
    [30.8814, 117.7489, 24000, 18000, 0.40],         // 横港·桥南
    [30.9757, 118.0532, 14000, 9000, 0.34],          // 钟鸣
    [31.0197, 117.9225, 11000, 6000, 0.32],          // 西联
    [31.0088, 117.9890, 12000, 7000, 0.32],          // 东联
    [30.8321, 117.8399, 10000, 5500, 0.32],          // 天门
    [31.0896, 117.8454, 11000, 5000, 0.32],          // 胥坝
    [30.8543, 117.7192, 12000, 5500, 0.32],          // 老洲镇
    [30.9759, 117.6861, 10000, 4500, 0.30],          // 灰河
    [30.8622, 117.6316, 11000, 5000, 0.30],          // 陈瑶湖
    [30.9112, 117.5673, 13000, 6000, 0.32],          // 周潭
  ];
  for (const c of tlCentersRaw) {
    const p = ll(c[0], c[1]);
    if (c[5] === 'c') {
      const n = 25, r = c[4];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        d.centers.push({ x: p[0] + dx * 3, y: p[1] + dy * 3, pop: c[2] / n, jobs: c[3] / n, r: r });
      }
    } else {
      d.centers.push({ x: p[0], y: p[1], pop: c[2], jobs: c[3], r: c[4] });
    }
  }

  // 5) 铜陵地标（6 处）与真实设施（7 处）
  d.landmarks = (d.landmarks || []).concat([
    Object.assign(at(30.9350, 117.8615), { id: 'tl_rail', name: '铜陵站', w: 280, d: 130, year: 2000, kind: 'rail', note: '铜九铁路与宁安高铁共用枢纽，2015 年高铁站房启用。' }),
    Object.assign(at(31.0136, 118.0215), { id: 'tl_north', name: '铜陵北站', w: 240, d: 120, year: 2015, kind: 'rail', note: '合福高铁在义安北部的车站，2015 年启用。' }),
    Object.assign(at(30.9560, 117.8150), { id: 'tl_youse', name: '铜陵有色基地', w: 560, d: 380, year: 1995, kind: 'factory', h: 32, note: '铜陵传统工业核心，古铜都大型有色冶炼基地。' }),
    Object.assign(at(30.9385, 117.8170), { id: 'tl_tjh_lm', name: '天井湖广场', w: 180, d: 120, year: 2000, kind: 'mall', note: '天井湖东侧核心商圈与市民广场。' }),
    Object.assign(at(30.9550, 117.8480), { id: 'tl_uni', name: '铜陵学院', w: 420, d: 320, year: 2002, kind: 'campus', note: '翠湖校区，铜陵市最高学府。' }),
    Object.assign(at(30.8134, 117.7572), { id: 'tl_datong', name: '大通古镇', w: 260, d: 180, year: 1990, kind: 'traditional', shore: true, note: '长江南岸千年古镇，昔日「小上海」。' }),
  ]);
  d.facilities = (d.facilities || []).concat([
    { id: 'tlst', n: '铜陵站', t: 'rail', lm: 'tl_rail', pax: [[2000, 0.8], [2008, 1.4], [2016, 2.8], [2025, 3.8]], note: '铜九线与宁安高铁枢纽。' },
    { id: 'tlbst', n: '铜陵北站', t: 'rail', lm: 'tl_north', y0: 2015, pax: [[2015, 0.6], [2020, 1.2], [2030, 1.8]], note: '合福高铁铜陵北站。' },
    { id: 'tl_youse_f', n: '铜陵有色产业园', t: 'ind', lm: 'tl_youse', w: 0.042, note: '冶炼与铜材加工就业核心。' },
    { id: 'tl_uni_f', n: '铜陵学院', t: 'uni', lm: 'tl_uni', y0: 2002, w: 0.032, note: '翠湖大学城客流核心。' },
    { id: 'tl_hosp1', n: '铜陵市人民医院', t: 'hosp', at: ll(30.9420, 117.8260), w: 0.035, note: '铜官主城综合三甲医院。' },
    { id: 'tl_shop1', n: '长江路步行街商圈', t: 'shop', at: ll(30.9450, 117.8120), w: 0.042, note: '铜陵老城传统商业中心。' },
    { id: 'tl_datong_s', n: '大通古镇景区', t: 'scenic', lm: 'tl_datong', w: 0.025, tour: true, note: '澜溪老街与和悦洲渡口景区。' },
  ]);

  // 6) 双城历史事件与历史任务
  d.events = (d.events || []).concat([
    { y: 2008, m: 9, tag: '史实', title: '铜九铁路全线通车',
      desc: '铜陵站接通九江方向铁路，铜陵由铁路尽头转为沿江节点。',
      fx: { grow: { region: ['tl_tg', 'tl_szs'], pop: 1.15, jobs: 1.2, years: 8 } } },
    { y: 2015, m: 6, tag: '史实', title: '合福高铁与铜陵长江公铁大桥通车',
      desc: '6 月合福高铁、12 月宁安高铁先后开通，铜陵北站与铜陵站双双接入高铁网，并跨江连接铜陵江北片区。',
      fx: { grow: { region: ['tl_jkq', 'tl_ws', 'tl_jq_r'], pop: 1.2, jobs: 1.25, years: 8 } } },
  ]);

  const tagAccount = function (list, acc) {
    return (list || []).map(function (t) { return Object.assign({}, t, { account: t.account || acc }); });
  };
  d.histTasks = tagAccount(d.histTasks, 'wu').concat([
    { id: 'wutl_tl1', account: 'tl', appear: [2000, 6], deadline: [2008, 12], type: 'connect', reward: 9000,
      title: '铜官到狮子山',
      desc: '铜陵尚未开通城市轨道。连接铜官老城、铜陵学院与狮子山城区，建起铜陵第一条东西干线。',
      anchors: [anchor('铜官', 30.9452, 117.8104, 4), anchor('铜陵学院', 30.9550, 117.8480, 4), anchor('狮子山', 30.9349, 117.8887, 4)] },
    { id: 'wutl_tl2', account: 'tl', appear: [2004, 1], deadline: [2014, 12], type: 'connect', reward: 10500,
      title: '经开区与顺安连线',
      desc: '铜陵经开区与义安城区五松、顺安发展迅速。用轨道交通串联经开区、铜陵站与顺安。',
      anchors: [anchor('经开区', 30.9800, 117.8220, 4), anchor('铜陵站', 30.9350, 117.8615, 4), anchor('顺安', 30.9523, 117.9556, 4)] },
    { id: 'wutl_tl3', account: 'tl', appear: [2006, 6], deadline: [2018, 12], type: 'connect', reward: 11000,
      title: '铜陵站到大通古镇',
      desc: '沿江向西南延伸至桥南横港与大通古镇，带动南部沿江组团融合发展。',
      anchors: [anchor('铜官', 30.9452, 117.8104, 4), anchor('横港', 30.8814, 117.7489, 4), anchor('大通', 30.8134, 117.7572, 4)] },
    { id: 'wutl_cross', account: 'tl', appear: [2012, 1], deadline: [2024, 12], type: 'connect', reward: 15000,
      title: '芜铜沿江城际连通',
      desc: '跨市连接芜湖繁昌城区（繁阳）与铜陵义安/铜官城区，打通皖江江南双城走廊。',
      anchors: [anchor('繁阳', 31.0968, 118.1942, 4), anchor('钟鸣', 30.9757, 118.0532, 4), anchor('铜陵北', 31.0136, 118.0215, 4)] },
  ]);
  d.dynTasks = tagAccount(d.dynTasks, 'wu');
  for (const era of d.eras || []) {
    if (era.goals) era.goals = tagAccount(era.goals, 'wu');
  }

  // 7) 双城分账配置（CM.DualCity / guangfo.js）
  const wuGrant = cp(base.cfg.economy.grantBase);
  const tlGrant = [[2000, 4200], [2005, 7800], [2010, 14500], [2015, 22000], [2020, 28000], [2050, 42000]];
  const grantBase = wuGrant.map(function (row, i) { return [row[0], row[1] + tlGrant[i][1]]; });
  d.dualCity = {
    ids: ['wu', 'tl'],
    names: { wu: '芜湖', tl: '铜陵' },
    tab: '芜铜账户',
    funds: { wu: 230000, tl: 110000 },
    debtLimit: { wu: -160000, tl: -90000 },
    grants: { wu: wuGrant, tl: tlGrant },
  };
  d.taskNote = '双城历史任务分别归属芜湖（7 区县）与铜陵（铜官、义安、郊区，不含枞阳），任务奖励与未完成惩罚计入各自城市账户。';
  d.briefing = {
    lead: '2000 年的皖江之畔，芜湖与铜陵双城并立：东边是镜湖、奇瑞与江北无为，西边是铜官山、狮子山与大通古镇。两市独立核算财政与拨款，从各自老城起步，再沿着长江向彼此伸出轨道与跨市快线。',
    modes: base.data.briefing ? cp(base.data.briefing.modes) : [],
  };
  d.dataNote = (d.dataNote || []).concat([
    ['双城分账', 'sim', '芜湖账户涵盖镜湖、弋江、鸠江、湾沚、繁昌、南陵、无为全境；铜陵账户涵盖铜官区、义安区、郊区（不含枞阳县）。两市线路可连续直通，建设与运营费用按区段所在城市分摊。'],
  ]);

  const bc = base.cfg;
  const cfg = Object.assign({}, bc, {
    growth: Object.assign({}, bc.growth, {
      popCurve: [[2000, 2.87e6], [2010, 3.02e6], [2011, 4.35e6], [2020, 4.50e6], [2030, 4.68e6], [2050, 4.88e6], [2300, 5.05e6]],
    }),
    economy: Object.assign({}, bc.economy, {
      startFunds: 340000,
      debtLimit: -250000,
      grantBase: grantBase,
    }),
    macro: Object.assign({}, bc.macro, {
      area: '芜湖–铜陵双城（芜湖全域 / 铜陵铜官·义安·郊区）',
      gdp0: 4100000,
    }),
  });

  CM.MAP_LIST.push({
    id: 'wutl',
    name: '芜湖-铜陵',
    city: '芜湖-铜陵',
    saveName: '芜湖-铜陵',
    title: '芜湖-铜陵 · 2000',
    sub: '真实地理 · 2000 年起 · 双城分账 · 人民币',
    desc: '复用芜湖全域地理打造的双城合并剧本：一面是镜湖老城、奇瑞经开、湾沚、繁昌、南陵与无为，另一面是铜官山、天井湖、狮子山、五松顺安与大通古镇（不含枞阳县）。两市各自独立核算财政，用连续轨道打通皖江江南走廊。',
    facts: [['范围', '126 km × 106 km'], ['起始', '2000 年'], ['人口', '约 450 万（含无为）'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 1,
    scenario: 'wutl-2000',
    region: '中国内地',
    tagline: '江城鸠兹携手古铜都，双城分账跨市连网',
    difficulty: 3,
    tags: ['双城分账', '跨市连通', '皖江城市带'],
    intro: '芜湖与铜陵两座皖江工业重镇同处 126 km × 106 km 版图之中：芜湖拥有 7 个市辖区县，铜陵则涵盖铜官、义安与郊区（不含枞阳县）。拖动镜头跨越芜铜边界即可自动切换主政账户，按 Q 键也可一键飞镜调度两市。',
    features: [
      ['bridge', '皖江双核', '芜湖与铜陵独立核算建设资金、拨款与亏损上限'],
      ['train', '跨市直通', '可从芜湖繁昌、无为直通铜陵铜官、义安，按段自动分摊造价'],
      ['map', '不含枞阳', '铜陵范围严格包含铜官区、义安区与郊区，枞阳县作边界保留'],
      ['building', '20 处地标', '涵盖两市铁路枢纽、高校、主题乐园与有色/电缆产业基地'],
    ],
    highlights: base.highlights,
    geo: base.geo,
    data: d,
    econ: { devOffset: -6, money: 0.85 },
    cfg: cfg,
    cam: cp(base.cam),
  });
})(window.CM);
