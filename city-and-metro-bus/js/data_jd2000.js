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
  // 到 2000 年大嘉定核心与外围片区均已具备建设条件（含仁泽—隆城门户）
  for (const r of d.regions) {
    if (!r.scenic && !r.passOnly && r.open != null && r.open > Y0) r.open = Y0;
  }

  // 2000 年人口约 680 万（相较 1980 年 380 万增长约 1.79 倍）：强化东岸守添、守德、南堤、顺安—以安与大铺建成区
  const boostCenters = [
    [10.7740, 106.7240, 210000, 320000, 0.56],  // 守添金融城快速成片
    [10.7300, 106.7180, 280000, 240000, 0.56],  // 南堤新埠（富美兴）
    [10.8500, 106.7680, 260000, 210000, 0.54],  // 守德文教城与大学城周边
    [10.7640, 106.7860, 95000,  165000, 0.48],  // 吉莱深水港
    [10.7420, 106.7420, 105000, 145000, 0.48],  // 新顺保税港
    [10.8960, 106.7580, 210000, 215000, 0.52],  // 以安工埠
    [10.9080, 106.7060, 225000, 195000, 0.52],  // 顺安工埠
    [10.9460, 106.8240, 320000, 240000, 0.54],  // 农耐大铺·镇边府
    [10.7680, 106.6050, 290000, 195000, 0.52],  // 平新·新造工埠
  ];
  for (const c of d.centers) {
    c.pop = Math.round(c.pop * 1.45);
    c.jobs = Math.round(c.jobs * 1.55);
  }
  for (const b of boostCenters) {
    const p = ll(b[0], b[1]);
    d.centers.push({ x: p[0], y: p[1], pop: b[2], jobs: b[3], r: b[4] });
  }

  // ---------- 二、开局已运营的 2026 既有地铁 1 号线（滨城商埠—仙泉总站，14 站、19.1 km） ----------
  // 站位与轨道折点严格取自 OpenStreetMap 实测几何（3 座地下站 + 11 座高架站），采用大运量 A 型车
  d.initialNetwork = {
    year: OPEN,
    note: '地铁 1 号线（滨城商埠—仙泉总站 14 站、19.1 km，前 3 站地下、后 11 站高架，开局交由你接管运营）',
    lines: [{
      name: '1 号线', color: '#0079b8', type: 'elevated', year: OPEN, model: 'gen-a',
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
    }],
  };

  // ---------- 三、特性、简报与年代阶段 ----------
  d.traits = (d.traits || []).concat([
    { use: 'railright', icon: 'train', label: '南北铁路经营权',
      why: '既有南北铁路（嘉定总站—旧邑—平赵—神浪—以安—大铺（边和）—胡奈—壮奔）已贯穿都市带；未接管时作为外部竞争吸收沿线客流，在任务页「铁路经营权」签约后可调整班次并将沿线通勤票款收归己有。' },
  ]);

  d.briefing = {
    lead: '2000 年的嘉定都市带已进入高速成长期：地铁 1 号线（滨城商埠—仙泉总站 14 站）刚刚建成并交由你接管运营，既有南北铁路也贯穿嘉定与农耐大铺。',
    modes: [
      ['metro', '地铁 1 号线（开局接管）', '滨城商埠—守德—南洋大学城—仙泉总站 14 站、19.1 km（前 3 站地下、后 11 站高架）已在运营，由你直接接管调度与扩网。'],
      ['rail', '南北铁路（可签约接管）', '嘉定总站—旧邑—平赵—神浪—以安—大铺（边和）—胡奈—壮奔既有国铁走廊；在任务页「铁路经营权」可签约接管通勤班次。'],
      ['tram', '有轨与跨江拓展', '1 号线仅覆盖东北走廊，堤岸唐人埠、新山机场、守添金融城与南堤新埠仍急需东西与跨江骨干网。'],
      ['bus', '接驳巴士', '围绕 1 号线与南北铁路车站布置接驳巴士，快速放大已有轨道走廊的覆盖半径。'],
    ],
  };

  d.stages = [[2008, '跨江成网'], [2018, '双核快轨'], [2032, '成熟都市圈']];
  d.stageLast = '成熟都市圈时期';
  d.eras = [
    { id: 'jd2000-e1', from: 2000, name: '单线接管', tag: '架空',
      summary: '2000 年初接管新建成的地铁 1 号线（滨城—仙泉）与既有南北铁路走廊，优先解决堤岸、新山机场与嘉定老城的接驳缺口。' },
    { id: 'jd2000-e2', from: 2008, name: '跨江成网', tag: '模拟',
      summary: '守添金融城、吉莱深水港与南堤新埠全面起飞，跨嘉定江的多条地铁骨干线陆续通车成网。' },
    { id: 'jd2000-e3', from: 2018, name: '双核快轨', tag: '模拟',
      summary: '隆城国际机场通航后，大嘉定与农耐大铺（边和）、仁泽新港形成高频市域快轨走廊。' },
  ];

  // ---------- 四、事件与任务（2000 年起） ----------
  d.events = [
    { y: 2000, m: 1, tag: '开局', title: '2000 年：1 号线移交运营',
      desc: '贯通大埠中区与守德文教城的地铁 1 号线正式交由你运营，南北铁路亦可随时签约接管；但堤岸唐人埠、新山机场与守添东岸尚无地铁直达。' },
    { y: 2002, m: 5, tag: '规划', title: '仁泽新港与隆城门户启动',
      desc: '农耐江东岸仁泽新港开发启动，东翼机场走廊进入前期筹备。',
      fx: { grow: { region: ['jd_lt'], pop: 1.25, jobs: 1.30, years: 10 } } },
    { y: 2006, m: 3, tag: '规划', title: '守添跨江金融城扩容',
      desc: '守添半岛金融塔群与吉莱深水港吞吐量激增，跨嘉定江通勤压力倍增。',
      fx: { grow: { region: ['jd_st'], pop: 1.28, jobs: 1.42, years: 10 } } },
    { y: 2012, m: 1, tag: '宏观', title: '南堤与平新通勤大潮',
      desc: '南堤新埠居住区与平新—新造工埠人口突破百万级，东西向与南北向干线客流同步走高。',
      fx: { grow: { region: ['jd_nt', 'jd_bt'], pop: 1.22, jobs: 1.28, years: 8 } } },
    { y: 2015, m: 10, tag: '里程碑', title: '隆城国际机场通航',
      desc: '东翼隆城国际机场正式启用，大嘉定—边和双核都市带迈入双机场时代。',
      fx: { grow: { region: ['jd_lt', 'jd_bh'], pop: 1.20, jobs: 1.35, years: 8 } } },
    { y: 2025, m: 1, tag: '模拟', title: '双核都市带成熟期',
      desc: '主城人口趋于稳定，投资重心转向快慢线结合、市域直通与枢纽加密。' },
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
      area: '大嘉定—边和都市带', region: '南洋（架空）',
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
    sub: '真实地理 · 2000 年起 · 南洋元 · 既有 1 号线与南北铁路',
    desc: '从 2000 年开始经营：既有地铁 1 号线（滨城商埠—仙泉总站 14 站、19.1 km）已通车并交到你手上，南北铁路（嘉定总站—大铺）亦可在任务页签约接管。继续向西贯通堤岸唐人埠、北接新山机场、东跨嘉定江直抵守添金融城与隆城双机场。',
    facts: [['范围', '61 km × 58 km'], ['起始', '2000 年'], ['人口', '约 680 万'], ['货币', '南洋元（元）'], ['既有线路', '1 号线 14 站 + 南北铁路'], ['模式', '经营挑战 / 自由建造']],
    scenario: 'jd-2000',
    tagline: '接管 1 号线与南北铁路，多线跨江成网',
    difficulty: 3,
    tags: ['已有地铁', '铁路经营权', '架空中文地名', '双江水网'],
    intro: '2000 年的嘉定已进入都市带爆发前夜：地铁 1 号线刚刚把大埠中区与守德大学城连起来，既有南北铁路也在持续运行。现在全套既有线网交到你手上——优先西进堤岸与机场，还是东跨嘉定江点亮守添金融城？',
    features: [
      ['train', '接管既有 1 号线', '滨城商埠—仙泉总站 14 站、19.1 km（3 座地下站 + 11 座高架站），按真实 OSM 走线与设站开局运营'],
      ['globe', '南北铁路经营权', '嘉定总站—旧邑—平赵—神浪—以安—大铺—胡奈—壮奔 8 站既有铁路可在任务页「铁路经营权」签约接管'],
      ['map', '全境 12 片区开放', '2000 年起全境可建，大埠、堤岸、守德、南堤、守添与顺安—大铺联动发展'],
      ['building', '14 处城市地标', '总督府、堤岸天后宫、守添金融塔、吉莱港与隆城双机场随年代全面发挥作用'],
    ],
    highlights: [[1998, '1 号线全线贯通'], [2000, '接管运营'], [2006, '守添金融城扩容'], [2015, '隆城机场通航']],
    geo: base.geo,
    econ: { devOffset: -6, money: 1.15 },
    data: d,
    cfg: cfg,
    cam: { cx: 112, cy: 130, zoom: 18 },
  }));
})(window.CM);
