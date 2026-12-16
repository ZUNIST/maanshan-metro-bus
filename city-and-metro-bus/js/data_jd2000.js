'use strict';
// 嘉定 · 2000 架空剧本（大嘉定—边和都市带，地图 id = jd2000）。
// 派生自 data_jd.js 的 1980 年剧本：复用同一份 OSM 地理（geo_jd.js）与区划/地名库，
// 替换开局年代（2000）、全境开放状态、既有 1 号线（2026 实装线网接收）、2000 年建成区、历史事件与任务。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null;
  for (const m of CM.MAP_LIST) if (m.id === 'jd') base = m;
  if (!base) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };
  const d = cp(base.data);

  const G = base.geo, P = G.proj;
  const ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const st = function (name, lat, lon, size, year, type) { const p = ll(lat, lon); return [name, p[0], p[1], size, year, type]; };
  // 带折点的站：via 作用于「上一站 → 本站」区间（取自 OSM 地铁 1 号线轨道几何），segType 为这一区间的建设方式
  const stv = function (name, lat, lon, size, year, via, type, segType) { const p = ll(lat, lon); return [name, p[0], p[1], size, year, type, via || [], segType]; };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 4 }; };

  const Y0 = 2000;
  const OPEN = 1998;   // 1 号线在 2000 年开局前刚全线贯通移交运营

  // ---------- 一、2000 年的建成区与开放片区 ----------
  // 到 2000 年大嘉定核心与外围片区均已具备建设条件（含仁泽—隆城门户与外缘乡社）
  for (const r of d.regions) {
    if (!r.scenic && !r.passOnly && r.open != null && r.open > Y0) r.open = Y0;
  }
  if (d.defaultRegion && !d.defaultRegion.passOnly) d.defaultRegion.open = Y0;

  // 2000 年精确面积掩膜建成区（~450 km²，大嘉定核心连片扩张 + 外围城镇成片扩城，杜绝农村虚假地铁需求）
  d.centers = base.data._maskCenters([
    // ---- 大嘉定主城与东岸/南堤连片核心（~272 km²） ----
    [10.7760, 106.7010, 26.0, 1.15, 68000, 56000],  // 大埠中区·滨城商埠
    [10.7530, 106.6620, 34.0, 1.20, 74000, 44000],  // 堤岸唐人埠（西大市）
    [10.8020, 106.6960, 30.0, 1.15, 58000, 34000],  // 嘉定老城·富润·平盛
    [10.8160, 106.6480, 30.0, 1.18, 52000, 34000],  // 新平·新富连片城区
    [10.8400, 106.6740, 28.0, 1.15, 48000, 24000],  // 旧邑连片城区
    [10.7680, 106.6050, 32.0, 1.18, 42000, 30000],  // 平新·新造工业居住区
    [10.7320, 106.7180, 26.0, 1.18, 42000, 34000],  // 南堤新埠·新顺保税港
    [10.7850, 106.7320, 24.0, 1.20, 40000, 46000],  // 守添金融特区·草田·安富
    [10.8540, 106.7740, 30.0, 1.22, 38000, 32000],  // 守德文教城·高科园·大学城
    [10.7680, 106.7820, 14.0, 1.18, 22000, 28000],  // 吉莱深水港·平征
    [10.8350, 106.7260, 12.0, 1.15, 32000, 18000],  // 协平·平赵
    // ---- 外围重点城镇与农耐大铺双核副中心（~183 km²） ----
    [10.9460, 106.8240, 36.0, 1.15, 46000, 36000],  // 农耐大铺·镇边府（边和）
    [10.9620, 106.8850, 20.0, 1.20, 30000, 26000],  // 边和东·三协—胡奈工业带
    [10.9080, 106.7060, 24.0, 1.15, 34000, 30000],  // 顺安工埠
    [10.8960, 106.7580, 22.0, 1.15, 32000, 32000],  // 以安工埠·神浪
    [10.9800, 106.6520, 22.0, 1.12, 34000, 26000],  // 土龙木
    [10.8860, 106.5940, 16.0, 1.15, 26000, 18000],  // 旭门北镇
    [10.6840, 106.5880, 12.0, 1.15, 24000, 18000],  // 平政南埠
    [10.8160, 106.5640,  9.0, 1.12, 22000, 16000],  // 永禄—新永禄
    [10.6640, 106.7360, 11.0, 1.15, 22000, 20000],  // 芽皮·协福深水港
    [11.0280, 106.7740,  9.0, 1.12, 20000, 18000],  // 新渊埠
    [10.7460, 106.8680, 10.0, 1.15, 18000, 20000],  // 仁泽新港
    [10.7880, 106.9520, 10.0, 1.12, 20000, 16000],  // 隆城新埠
    [10.9420, 107.0020,  8.0, 1.12, 18000, 14000],  // 壮奔坊
    [10.6420, 106.4920,  7.0, 1.12, 18000, 14000],  // 滨沥埠
  ]);

  // ---------- 二、开局已运营的 2026 既有地铁 1 号线 + 大明国铁南北铁路 ----------
  // 1 号线由嘉定地铁运营；南北铁路沿用 base 的大明国铁线路（独立国营铁道公司）
  const baseNrLine = cp(base.data.initialNetwork.lines[0]);
  baseNrLine.model = 'gen-a';
  d.initialNetwork = {
    year: OPEN,
    note: '地铁 1 号线（滨城商埠—仙泉总站 14 站，嘉定地铁运营）与南北铁路（嘉定总站—大铺—壮奔 8 站，大明国铁独立运营）',
    companies: cp(base.data.initialNetwork.companies),
    coRule: { xfer: 2 },
    lines: [{
      co: 'jd_metro', name: '1 号线', color: '#0079b8', type: 'elevated', year: OPEN, model: 'gen-a',
      stations: [
        st('滨城商埠', 10.77105, 106.69788, 'L', OPEN, 'underground'),
        stv('嘉定歌剧院', 10.77660, 106.70315, 'L', OPEN, [], 'underground', 'underground'),
        stv('巴松码头', 10.78175, 106.70775, 'M', OPEN, [], 'underground', 'underground'),
        stv('文圣公园', 10.79605, 106.71551, 'M', OPEN, [[110.01, 130.92], [110.53, 127.61]], 'elevated', 'elevated'),
        stv('新港码头', 10.79859, 106.72324, 'L', OPEN, [[112.47, 125.87]], 'elevated', 'elevated'),
        st('草田侨寓', 10.80049, 106.73365, 'M', OPEN, 'elevated'),
        st('安富', 10.80213, 106.74225, 'M', OPEN, 'elevated'),
        stv('只溪', 10.80855, 106.75528, 'M', OPEN, [[126.87, 122.95]], 'elevated', 'elevated'),
        st('福隆', 10.82143, 106.75818, 'M', OPEN, 'elevated'),
        st('平泰', 10.83265, 106.76389, 'M', OPEN, 'elevated'),
        st('守德', 10.84641, 106.77165, 'L', OPEN, 'elevated'),
        stv('高科园', 10.85899, 106.78884, 'M', OPEN, [[137.49, 102.11]], 'elevated', 'elevated'),
        st('南洋大学城', 10.86630, 106.80120, 'L', OPEN, 'elevated'),
        st('仙泉总站', 10.87954, 106.81409, 'L', OPEN, 'elevated'),
      ],
    }, baseNrLine],
  };

  // ---------- 三、特性、简报与年代阶段 ----------
  // 继承 jd 的基础特性与 2006/2015 前瞻布局，过滤掉 1992 年已过期的守添前瞻且不重复添加 railright
  d.traits = (d.traits || []).filter(function (t) { return t.id !== 'jd-shoutian'; });

  d.briefing = {
    lead: '2000 年正值大明南圻立宪帝国河清十三年：经历二十年和平建设，嘉定与农耐大铺人口已近 680 万。刚刚贯通的地铁 1 号线交由你接管运营，南北铁路则由独立国营铁道公司「大明国铁」自主经营。',
    modes: [
      ['metro', '地铁 1 号线（开局接管）', '滨城商埠—守德—南洋大学城—仙泉总站 14 站、19.1 km（前 3 站地下、后 11 站高架）已在运营，由你直接接管调度与扩网。'],
      ['rail', '大明国铁·南北铁路（独立运营）', '嘉定总站—旧邑—平赵—神浪—以安—大铺（边和）—胡奈—壮奔 8 站既有干线由「大明国铁」公司独立运营，可在公司面板调整换乘协议或协商收购。'],
      ['tram', '有轨与跨江拓展', '1 号线仅覆盖东北走廊，堤岸唐人埠、新山机场、守添金融特区与南堤新埠仍急需东西与跨江骨干网。'],
      ['bus', '接驳巴士', '围绕 1 号线与南北铁路车站布置接驳巴士，快速放大已有轨道走廊的覆盖半径。'],
    ],
  };

  d.stages = [[2002, '河清朝 · 商埠腾飞'], [2018, '弘泰朝 · 双核时代']];
  d.stageLast = '永宁朝 · 成熟帝都';
  d.eras = [
    { id: 'jd2000-e1', from: 2000, name: '河清朝 · 商埠腾飞', tag: '架空',
      summary: '河清十三年，接管新建成的地铁 1 号线（滨城—仙泉）与既有南北铁路走廊，优先解决堤岸唐人埠、新山机场与嘉定老城的接驳缺口。',
      grow: { pop: { jd_st: 1.25, jd_nt: 1.28, jd_sd: 1.20, jd_py: 1.18 }, jobs: { jd_st: 1.38, jd_nt: 1.28, jd_sd: 1.20, jd_py: 1.25 } },
      relocate: { pop: { jd_core: 0.0012, jd_cl: 0.0010 }, jobs: { jd_cl: 0.0008 } },
      demand: { decayHW: 1.05 },
      corridors: [{ a: 'jd_core', b: 'jd_st', f: 1.45 }, { a: 'jd_core', b: 'jd_nt', f: 1.30 }] },
    { id: 'jd2000-e2', from: 2002, name: '弘泰朝 · 双核时代', tag: '模拟',
      summary: '弘泰改元后，嘉定与农耐大铺（边和）彻底连片成双核帝都，承办南洋万国博览会并启航隆城国际机场，跨城快轨与双机场接驳成为骨架。',
      grow: { pop: { jd_bh: 1.25, jd_py: 1.22, jd_lt: 1.28 }, jobs: { jd_bh: 1.28, jd_py: 1.25, jd_lt: 1.32 } },
      demand: { decayHW: 1.18 },
      corridors: [{ a: 'jd_core', b: 'jd_bh', f: 1.35 }, { a: 'jd_sd', b: 'jd_bh', f: 1.30 }] },
    { id: 'jd2000-e3', from: 2018, name: '永宁朝 · 成熟帝都', tag: '模拟',
      summary: '永宁年间人口增速趋稳，投资转向老城轨道加密、快慢线混跑与双机场高速直连。',
      demand: { decayHW: 1.22 } },
  ];

  // ---------- 四、事件与任务（2000 年起） ----------
  d.events = [
    { y: 2000, m: 1, tag: '开局', title: '河清十三年：1 号线移交运营',
      desc: '贯通大埠中区与守德文教城的地铁 1 号线正式交由你运营，南北铁路则由大明国铁独立经营并保持北上直通；但堤岸唐人埠、新山机场与守添东岸尚无地铁直达。' },
    { y: 2001, m: 5, tag: '民航', title: '新山国际机场扩建与接驳提质',
      desc: '河清十年代南洋航空客运量再创新高，帝国议会要求优先打通新山国际机场的轨道接驳。',
      fx: { grow: { region: ['jd_tb'], jobs: 1.20, years: 6 }, demand: { hub: 1.15, months: 12 } },
      task: { id: 'jd00-e-sgn', type: 'facShare', fac: 'sgn_air', target: 0.15, months: 48, rewardMonths: 1,
        title: '新山空港接驳达标', desc: '新山国际机场客流持续走高，四年内让往返机场的旅客轨交分担率达到 15%。' } },
    { y: 2002, m: 8, tag: '登基', title: '弘泰改元与《双核帝都白皮书》',
      desc: '弘泰帝登基，帝国内阁发布《双核帝都白皮书》，启动仁泽新港与隆城东翼空港门户建设。',
      fx: { demand: { lz: 1.20, months: 2 }, sat: { v: 1, months: 3 }, grow: { region: ['jd_lt'], pop: 1.25, jobs: 1.30, years: 10 } } },
    { y: 2006, m: 11, tag: '盛事', title: '嘉定南洋万国博览会开幕',
      desc: '南洋万国博览会在南堤会展中心与守添隆重开幕，展期半年吸引大批南洋各埠与海外访客。',
      fx: { demand: { lz: 1.20, months: 6 }, sat: { v: 1, months: 6 } },
      task: { id: 'jd00-e-expo', type: 'facShare', fac: 'jd_shop2', target: 0.12, months: 36, rewardMonths: 1,
        title: '万国博览会专线', desc: '南洋万国博览会在南堤新埠举办，会展商圈客流持续走高。三年内让前往南堤新埠商圈的旅客轨交分担率达到 12%。' } },
    { y: 2010, m: 4, tag: '航运', title: '吉莱深水港跃居南洋转口枢纽',
      desc: '吉莱港集装箱吞吐量迈入南洋前列，东岸临港就业岗位持续扩张。',
      fx: { grow: { region: ['jd_st'], jobs: 1.22, years: 6 } } },
    { y: 2015, m: 10, tag: '里程碑', title: '隆城国际机场通航',
      desc: '东翼隆城国际机场正式启用，大嘉定—边和双核都市带迈入双机场时代。',
      fx: { grow: { region: ['jd_lt', 'jd_bh'], pop: 1.20, jobs: 1.35, years: 8 } },
      task: { id: 'jd00-e-lth', type: 'facShare', fac: 'lth_air', target: 0.18, months: 48, rewardMonths: 1.2,
        title: '隆城双机场快轨', desc: '隆城国际机场在农耐东翼通航。四年内让往返隆城机场的旅客轨交分担率达到 18%。' } },
    { y: 2024, m: 6, tag: '登基', title: '永宁改元·帝都更新元年',
      desc: '永宁帝即位，嘉定步入千万级成熟都会阶段，施政重心转向老城轨道加密与多公司协同运营。',
      fx: { demand: { lz: 1.15, months: 2 }, sat: { v: 1, months: 3 } } },
  ];

  d.histTasks = [
    { id: 'jd00_1', appear: [2000, 2], deadline: [2005, 12], type: 'connect', reward: 22000, title: '从滨城西延堤岸唐人埠',
      desc: '1 号线止步于滨城商埠，客流最密集的堤岸唐人埠与嘉定总站尚未接进地铁网。',
      anchors: [anchor('滨城商埠', 10.77105, 106.69788, 4), anchor('堤岸天后宫', 10.7532, 106.6612, 4), anchor('嘉定总站', 10.7823, 106.6772, 4)] },
    { id: 'jd00_2', appear: [2000, 6], deadline: [2006, 12], type: 'connect', reward: 24000, title: '接通新山国际机场',
      desc: '新山国际机场与嘉定老城之间急需大运量快轨分流地面拥堵。',
      anchors: [anchor('滨城商埠', 10.77105, 106.69788, 4), anchor('嘉定老城', 10.8020, 106.6960, 4), anchor('新山机场', 10.8181, 106.6557, 4)] },
    { id: 'jd00_3', appear: [2001, 6], deadline: [2008, 12], type: 'connect', reward: 26000, title: '跨江直抵守添与吉莱港',
      desc: '打通大埠中区—守添金融城—吉莱深水港的跨江商务与港口走廊。',
      anchors: [anchor('滨城商埠', 10.77105, 106.69788, 4), anchor('守添金融城', 10.7745, 106.7215, 4), anchor('吉莱深水港', 10.7640, 106.7860, 4)] },
    { id: 'jd00_4', appear: [2003, 1], deadline: [2010, 12], type: 'connect', reward: 25000, title: '南下南堤新埠与保税港',
      desc: '把南堤新埠与新顺保税港区纳入地铁核心网，分担南部通勤压力。',
      anchors: [anchor('滨城商埠', 10.77105, 106.69788, 4), anchor('南堤新埠', 10.7295, 106.7215, 4), anchor('新顺保税港', 10.7420, 106.7420, 4)] },
    { id: 'jd00_5', appear: [2005, 1], deadline: [2013, 12], type: 'connect', reward: 28000, title: '北进顺安以安与大铺',
      desc: '将 1 号线东翼与北翼制造业走廊延伸至以安、顺安及农耐大铺（边和）。',
      anchors: [anchor('仙泉总站', 10.87954, 106.81409, 4), anchor('以安工埠', 10.8960, 106.7580, 4), anchor('大铺（边和）', 10.9508, 106.8263, 4)] },
    { id: 'jd00_6', appear: [2012, 1], deadline: [2020, 12], type: 'connect', reward: 32000, title: '东延直抵隆城国际机场',
      desc: '跨越农耐江连接仁泽新港与隆城国际机场，实现双机场轨道直连。',
      anchors: [anchor('大铺（边和）', 10.9508, 106.8263, 4), anchor('仁泽新港', 10.7460, 106.8680, 4), anchor('隆城机场', 10.7798, 106.9980, 5)] },
    { id: 'jd00_7', appear: [2008, 1], deadline: [2020, 12], type: 'coverage', target: 0.45, reward: 34000, title: '轨交覆盖率达 45%',
      desc: '2020 年底前，步行 15 分钟可达轨道交通站的人口不低于全城常住人口的 45%。' },
  ];
  d.dynTasks = [];

  // ---------- 五、2000 年起经济与人口参数（南洋元） ----------
  const bc = base.cfg;
  const C = function (v) { return Math.round(v * 2.1); };
  const cfg = Object.assign({}, bc, {
    W: bc.W, H: bc.H, CELL_M: bc.CELL_M, ZONE: bc.ZONE, streetZone: bc.streetZone,
    START: { y: Y0, m: 1, d: 1, minute: 360 },
    econBase: Y0,
    growth: Object.assign({}, bc.growth, {
      popCurve: [[2000, 6.80e6], [2010, 9.20e6], [2020, 11.20e6], [2035, 12.60e6], [2050, 13.50e6], [2300, 14.2e6]],
      histEnd: 2020,
      jobsRatio: [[2000, 0.54], [2010, 0.58], [2020, 0.60], [2040, 0.60]],
    }),
    cost: Object.assign({}, bc.cost, {
      trackPerKm: { underground: C(12000), surface: C(2400), elevated: C(4800) },
      riverPerKm: { underground: C(9500), surface: C(7000), elevated: C(7000) },
      hillPerKm: C(3200), protectedPerKm: C(2800),
      station: {
        underground: { S: C(6500), M: C(10500), L: C(16500) },
        elevated: { S: C(3400), M: C(5500), L: C(8500) },
        surface: { S: C(2200), M: C(3500), L: C(5400) },
      },
      demolishPerCell: C(16000),
      inflation: [[2000, 0.035], [2010, 0.04], [2020, 0.03]],
    }),
    ops: Object.assign({}, bc.ops, {
      carKmCost: +(0.0005 * 2.1).toFixed(4),
      stationDaily: { S: 1.5, M: 2.5, L: 4.4 },
      inflation: [[2000, 0.025], [2020, 0.025]],
    }),
    fareDefault: { mode: 'dist', flat: 2, km0: 6, step: 6, inc: 0.5, cap: 4 },
    fareDist: { km0: 6, step: 6, inc: 0.5, cap: 4 },
    fareRange: { min: 0, max: 10, step: 0.5, scale: true },
    economy: Object.assign({}, bc.economy, {
      startFunds: 380000, debtLimit: -260000, rewardScale: 0.85,
      grantBase: [[2000, 140000], [2010, 185000], [2020, 240000], [2035, 300000]],
    }),
    macro: {
      area: '大嘉定—边和都市带', region: '南洋',
      gdp0: 14500000, revRatio: [[2000, 0.17], [2020, 0.17], [2040, 0.16]], revElastic: 1.35,
      prod: [[2000, 0.052], [2010, 0.045], [2020, 0.032], [2030, 0.024], [2050, 0.016]],
      infl: [[2000, 0.03], [2010, 0.035], [2020, 0.025]],
      longRun: { infl: 0.022 }, histEnd: 2020,
      struct: { trade: 0.85, fin: 0.68, ind: 0.78, tour: 0.46, prop: 0.58 },
      events: [
        { id: 'gfc2008', y: 2008, m: 9, scale: 1.0 },
        { id: 'covid2020', y: 2020, m: 2, scale: 0.9, fx: { demand: { sc: 0.75, sh: 0.8, lz: 0.65, hub: 0.4, months: 3, fade: 1 } } },
      ],
    },
  });

  // ---------- 六、登记地图（直接沿用 base.geo 引用以匹配按需加载） ----------
  (CM.MAP_LIST = CM.MAP_LIST || []).push(Object.assign({}, base, {
    id: 'jd2000',
    name: '嘉定',
    title: '嘉定 · 2000',
    sub: '真实地理 · 2000 年起 · 南洋元 · 既有 1 号线与大明国铁',
    desc: '从 2000 年（河清十三年）开始经营大明南圻立宪帝国帝都：既有地铁 1 号线（滨城商埠—仙泉总站 14 站、19.1 km）已通车并交到你手上，南北铁路由独立国营铁道公司「大明国铁」自主运营。历经弘泰、永宁两朝，西通堤岸、北接空港、东跨嘉定江建成双核帝都线网。',
    facts: [['范围', '61 km × 58 km'], ['起始', '2000 年（河清十三年）'], ['人口', '约 680 万'], ['货币', '南洋元（元）'], ['既有线路', '1 号线 14 站 + 大明国铁南北线'], ['模式', '经营挑战 / 自由建造']],
    region: '南洋',
    scenario: 'jd-2000',
    tagline: '河清至永宁三朝跨越，接管 1 号线并与大明国铁协同成网',
    difficulty: 3,
    tags: ['已有地铁', '大明国铁', '架空中文地名', '年号时代'],
    intro: '2000 年（河清十三年）的嘉定已进入都市带爆发前夜：地铁 1 号线刚刚把大埠中区与守德大学城连起来，大明国铁也已恢复北上直通。现在全境已全部开放——优先西进堤岸与新山机场，还是东跨嘉定江迎接万国博览会与隆城新港？',
    features: [
      ['train', '接管既有 1 号线', '滨城商埠—仙泉总站 14 站、19.1 km（3 座地下站 + 11 座高架站），按真实 OSM 走线与设站开局运营'],
      ['globe', '大明国铁独立运营', '嘉定总站—旧邑—平赵—神浪—以安—大铺—胡奈—壮奔 8 站既有干线由独立国营铁道公司运营，可调整换乘协议'],
      ['map', '三朝年号与全域开放', '开局全境 13 片区全部开放，经历河清、弘泰、永宁三朝更迭并可触发前瞻红利'],
      ['building', '14 处城市地标', '嘉定宫·帝国议会、堤岸天后宫、守添金融塔、吉莱港与双机场随年代全面发挥作用'],
    ],
    highlights: [[1998, '1 号线全线贯通'], [2000, '河清十三年接管'], [2002, '弘泰改元'], [2006, '万国博览会'], [2015, '隆城机场通航'], [2024, '永宁更新']],
    geo: base.geo,
    econ: { devOffset: -6, money: 1.15 },
    data: d,
    cfg: cfg,
    cam: { cx: 112, cy: 130, zoom: 18 },
  }));
})(window.CM);
