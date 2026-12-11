'use strict';
// 滁州 · 2027 市辖区剧本（核心区图幅 550×509，接管宁滁线滁州段）。
// 派生自 data_czc.js 的 2000 年市辖区剧本：复用同一份 OSM 地理（geo_czc.js）与区划/地名库，
// 只替换开局年代、开放状态、已运营的宁滁线、建成区与事件任务。
// 真实性：宁滁线 2023 年 6 月 28 日开通滁州段，滁州高铁站—汊河 10 站、46.2 km，
// 市域 D 型车、以高架为主；站名与 OSM 站点位置一致。南京段未建成，暂时不能与南京地铁换乘。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null;
  for (const m of CM.MAP_LIST) if (m.id === 'czc') base = m;
  if (!base) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };
  const d = cp(base.data);

  const G = base.geo, P = G.proj;
  const ll = function (lat, lon) { const w = CM.U.gcj2wgs(lat, lon); return [+((w[1] - P.lon0) * P.kx).toFixed(2), +((P.lat0 - w[0]) * P.ky).toFixed(2)]; };
  const st = function (name, lat, lon, size, year, type) { const p = ll(lat, lon); return [name, p[0], p[1], size, year, type]; };
  // 带折点的站：st[6] 是「上一站到本站」的折点（游戏格坐标，取自 OSM 轨道几何），st[5] 本站的建设方式，
  // st[7] 这一区间的建设方式（不给就同本站）。琅琊山、滁州政务中心是地下二层岛式站，两端区间为地下段。
  const stv = function (name, lat, lon, size, year, via, type, segType) { const p = ll(lat, lon); return [name, p[0], p[1], size, year, type, via || [], segType]; };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 4 }; };

  const Y0 = 2027;
  const OPEN = 2023.5;

  // ---------- 一、2027 年的建成区（与全域剧本同一套掩膜，只保留落在本图幅内的部分）----------
  // v4.27：表格里给的是「连片建成区面积 km²」，椭圆半径由面积反推（城区门槛 2600/格、边缘 (1-t²)^0.85 衰减）。
  // 详见 data_cz2027.js 同一段的说明；两图共用同一套目标面积，市辖区图只少了定远、凤阳、炉桥、临淮关、小溪河。
  const KMC = 4;    // 1 km = 4 格（250 m 格网）
  const MD = 3.0;   // 掩膜密度系数（让县城与乌衣、汊河这样的镇也能过城区门槛）
  const URBAN = 2600;
  // [纬度, 经度, 建成面积 km², 长短轴比, 人/km², 岗位/km²]
  const MASK = [
    // ---- 主城 2027：连片 129 km² ----
    [32.30700, 118.31200, 20.0, 1.12, 62000, 48000],  // 琅琊老城
    [32.30200, 118.35600, 14.0, 1.20, 30000, 16000],  // 城东·琅琊新区
    [32.29300, 118.28800,  8.0, 1.15, 26000, 20000],  // 城西·西涧
    [32.33400, 118.29300, 19.0, 1.45, 22000, 52000],  // 城北经开
    [32.24500, 118.33000, 17.0, 1.20, 34000, 22000],  // 城南·南谯新城
    [32.27000, 118.29500,  5.0, 1.15, 18000, 12000],  // 城西南
    [32.24000, 118.37000, 10.0, 1.25, 22000, 18000],  // 城南东
    [32.25800, 118.39600, 22.0, 1.25, 18000, 56000],  // 苏滁现代产业园
    [32.30500, 118.40000,  8.0, 1.25, 12000, 32000],  // 大王·林楼产业带
    [32.20000, 118.32100,  6.0, 1.20, 20000, 14000],  // 腰铺·滁州高铁站前
    // ---- 图内县城 ----
    [32.66920, 118.99940, 30.0, 1.10, 34000, 22000],  // 天长
    [32.07270, 118.27370, 20.0, 1.10, 30000, 18000],  // 全椒（襄河）
    [32.45420, 118.43110, 18.0, 1.12, 30000, 18000],  // 来安（新安）
    // ---- 重点镇 ----
    [32.22310, 118.59380, 11.0, 1.15, 18000, 16000],  // 汊河新城
    [32.20050, 118.42600,  8.0, 1.15, 16000, 10000],  // 乌衣（南谯区府）
    [32.32650, 118.47120,  3.5, 1.15, 12000,  8000],  // 水口
    [32.60350, 119.17010,  3.5, 1.10, 14000, 14000],  // 秦栏
    [32.42700, 118.25440,  1.5, 1.10,  9000,  6000],  // 沙河
  ];
  const GW = base.cfg.W, GH = base.cfg.H;
  const maskOut = [], maskSeen = new Map();
  for (const e of MASK) {
    const p = ll(e[0], e[1]);
    const dens = (e[4] + e[5]) * 0.0625 * MD;
    const t2 = CM.U.clamp(1 - Math.pow(URBAN / dens, 1 / 0.85), 0.05, 0.95);
    const A = e[2] / t2, ar = e[3] || 1;
    const rx = Math.sqrt(A * ar / Math.PI) * KMC, ry = Math.sqrt(A / ar / Math.PI) * KMC;
    for (let y = Math.floor(p[1] - ry); y <= Math.ceil(p[1] + ry); y++) {
      if (y < 0 || y >= GH) continue;
      for (let x = Math.floor(p[0] - rx); x <= Math.ceil(p[0] + rx); x++) {
        if (x < 0 || x >= GW) continue;
        const t = Math.hypot((x + 0.5 - p[0]) / rx, (y + 0.5 - p[1]) / ry);
        if (t > 1) continue;
        const w = Math.pow(1 - t * t, 0.85) * MD, cs = 0.0625;
        const pop = e[4] * w * cs, jobs = e[5] * w * cs;
        const k = x + ':' + y, cur = maskSeen.get(k);
        if (cur) { if (pop > cur.pop) cur.pop = pop; if (jobs > cur.jobs) cur.jobs = jobs; continue; }
        const o = { x: x + 0.5, y: y + 0.5, pop: pop, jobs: jobs, r: 0.09 };
        maskSeen.set(k, o); maskOut.push(o);
      }
    }
  }
  d.centers = d.centers.filter(function (c) { return c.r < 0.35; }).concat(maskOut);

  for (const r of d.regions) {
    if (!r.scenic && !r.passOnly && r.open != null && r.open > Y0) r.open = 2020;
  }

  // ---------- 二、开局已运营的宁滁线（滁州段 10 站、46.2 km） ----------
  // 与全域剧本同一套站序与线形：滁州高铁站—花博园—琅琊山—滁州政务中心—苏滁商务中心—大王郢—林楼—
  // 十二里半—汊河新城—汊河。腰铺、担子、水口、相官为预留站，不设站。折点取 OSM 轨道几何
  // （route 15804057 的 way 串，0.4 格容差简化后按区间分配）；琅琊山、政务中心两站及两端区间为地下段。
  d.initialNetwork = {
    year: OPEN,
    note: '宁滁线（南京地铁 S4 / 滁州轨道交通 1 号线，2023 年 6 月 28 日开通滁州段，市域 D 型车，以高架为主）',
    lines: [{
      name: '宁滁线', color: '#e8642a', type: 'elevated', year: OPEN, model: 's4',
      stations: [
        st('滁州高铁站', 32.19975, 118.32172, 'L', OPEN, 'elevated'),
        stv('花博园', 32.23649, 118.30325, 'M', OPEN, [[190.56, 340.36], [192.36, 331.22]], 'elevated', 'elevated'),
        stv('琅琊山', 32.25368, 118.30838, 'M', OPEN, [[190.02, 327.54], [190.15, 322.95], [191.15, 321.78]], 'underground', 'underground'),
        stv('滁州政务中心', 32.25372, 118.33616, 'L', OPEN, [], 'underground', 'underground'),
        stv('苏滁商务中心', 32.28154, 118.38719, 'M', OPEN, [[208.16, 321.5], [210.68, 320.58], [221.63, 311.23]], 'elevated', 'underground'),
        stv('大王郢', 32.30782, 118.39141, 'S', OPEN, [[224.67, 306.17]], 'elevated', 'elevated'),
        stv('林楼', 32.31175, 118.41082, 'S', OPEN, [[224.97, 296.12], [226.01, 295.29]], 'elevated', 'elevated'),
        stv('十二里半', 32.28942, 118.50890, 'S', OPEN, [[239.87, 297.03], [246.61, 295.77], [250.75, 297.98], [257.24, 298.91], [263.39, 303.85]], 'elevated', 'elevated'),
        stv('汊河新城', 32.23748, 118.58434, 'M', OPEN, [[273.89, 306.67], [276.86, 308.43], [286.76, 321.13], [297.68, 326.6]], 'elevated', 'elevated'),
        stv('汊河', 32.21116, 118.59598, 'M', OPEN, [[300.18, 336.11]], 'elevated', 'elevated'),
      ],
    }],
  };

  // ---------- 三、年代参数 ----------
  d.stages = [[2032, '跨省通勤'], [2040, '多线成网'], [2050, '存量更新']];
  d.stageLast = '存量更新时期';
  d.eras = [
    { id: 'czc27-e1', from: 2027, name: '宁滁同城', tag: '史实',
      summary: '史实：2023 年 6 月 28 日宁滁线滁州段通车（滁州高铁站—汊河 10 站、46.2 km）；南京段尚未建成。' },
    { id: 'czc27-e2', from: 2032, name: '跨省通勤', tag: '模拟',
      summary: '模拟：南京段通车后，汊河与江北新区之间的通勤被轨道接住，早高峰单向性变强。' },
    { id: 'czc27-e3', from: 2042, name: '存量更新', tag: '模拟',
      summary: '模拟：投资从铺新线转向提高既有走廊效率与老城更新。' },
  ];

  d.briefing = {
    lead: '2023 年 6 月，宁滁线滁州段通车：从腰铺的高铁站到与南京一河之隔的汊河新城，10 站、约 46 公里。'
      + '这张图只含市辖区与来安、全椒、天长的核心部分，2027 年初这条线交到你手上——它还没有接上南京。',
    modes: [
      ['metro', '地铁：宁滁线（由你接管）', '滁州高铁站—汊河 10 站、46.2 km，以高架为主，已在运营；不收历史建设费。'],
      ['globe', '南京方向（未接通）', '汊河新城与南京江北新区只隔滁河，南京段尚未建成，跨省通勤仍靠公路。'],
      ['rail', '高铁与普速', '京沪高铁滁州站（腰铺）与京沪铁路滁州北站均在图内，可在「铁路经营权」签约接管。'],
      ['road', '道路', '洪武路、南谯路与清流河上的桥构成主城骨架。'],
    ],
  };

  // ---------- 四、事件 ----------
  d.events = [
    { y: 2027, m: 1, tag: '史实', title: '2027 年的滁州核心区',
      desc: '宁滁线通车三年半，沿线长出住宅与厂房，但这条线只在滁州境内跑——汊河过去就是南京，轨道却停在河边。' },
    { y: 2027, m: 6, tag: '史实', title: '苏滁产业园满负荷',
      desc: '苏滁现代产业园的家电、光伏与装备配套企业陆续投产。',
      fx: { grow: { region: 'nj_c', pop: 1.1, jobs: 1.18, years: 5 } } },
    { y: 2032, m: 6, tag: '模拟', title: '宁滁线南京段通车',
      desc: '汊河至南京北站段建成，跨省通勤被轨道接住，早高峰单向性变强。',
      fx: { grow: { region: 'la', pop: 1.2, jobs: 1.2, years: 8 } } },
    { y: 2036, m: 1, tag: '模拟', title: '人口达峰',
      desc: '核心区人口进入平台期，轨道的价值转向提高存量地区效率。' },
  ];

  // ---------- 五、任务 ----------
  d.histTasks = [
    { id: 'czc27_1', appear: [2027, 2], deadline: [2029, 12], type: 'connect', reward: 26000, title: '把老城接进宁滁线',
      desc: '宁滁线在老城西侧的琅琊山、政务中心两站擦边而过，遵阳街一带的居民还要坐公交去换乘。',
      anchors: [anchor('滁州政务中心', 32.25374, 118.33615, 3), anchor('遵阳街', 32.3050, 118.3050, 3), anchor('滁州北站', 32.30833, 118.32730, 3)] },
    { id: 'czc27_2', appear: [2027, 5], deadline: [2030, 12], type: 'connect', reward: 24000, title: '城北经开区的通勤',
      desc: '城北经开区与扬子、三官是主要就业地，职工大多住在老城与城南。',
      anchors: [anchor('滁州经开区', 32.3300, 118.2900, 4), anchor('扬子', 32.3400, 118.3050, 3), anchor('遵阳街', 32.3050, 118.3050, 3)] },
    { id: 'czc27_3', appear: [2027, 8], deadline: [2031, 12], type: 'connect', reward: 26000, title: '城南与高铁站',
      desc: '南谯新城住着主城新增的人口，高铁站在更南边的腰铺，中间只靠一条公交线。',
      anchors: [anchor('南谯新城', 32.2452, 118.3291, 4), anchor('滁州高铁站', 32.19972, 118.32170, 3), anchor('滁州政务中心', 32.25374, 118.33615, 3)] },
    { id: 'czc27_4', appear: [2028, 1], deadline: [2032, 12], type: 'connect', reward: 28000, title: '来安与全椒方向',
      desc: '来安县城与全椒县城都在 20 公里圈内，公交班次少。',
      anchors: [anchor('来安', 32.45229, 118.43659, 4), anchor('全椒', 32.07066, 118.27902, 4), anchor('苏滁商务中心', 32.28153, 118.38716, 3)] },
  ];

  // ---------- 六、经济参数（2027 年口径） ----------
  const bc = base.cfg;
  const C = function (v) { return Math.round(v * 1.45); };
  d.cfg = Object.assign({}, bc, {
    W: bc.W, H: bc.H, CELL_M: bc.CELL_M,
    START: { y: Y0, m: 1, d: 1, minute: 360 },
    growth: Object.assign({}, bc.growth, {
      popCurve: [[2027, 2.22e6], [2035, 2.26e6], [2050, 2.34e6], [2300, 2.4e6]],
      histEnd: 2027, jobsRatio: [[2027, 0.58], [2040, 0.60], [2060, 0.62]] }),
    cost: Object.assign({}, bc.cost, {
      trackPerKm: { underground: C(36000), surface: C(6200), elevated: C(11000) },
      riverPerKm: { underground: C(30000), surface: C(22000), elevated: C(22000) },
      hillPerKm: C(10000), protectedPerKm: C(6000),
      station: { underground: { S: C(15000), M: C(24000), L: C(38000) }, elevated: { S: C(7500), M: C(11000), L: C(16000) }, surface: { S: C(5000), M: C(8500), L: C(12000) } },
      demolishPerCell: C(26000),
    }),
    ops: Object.assign({}, bc.ops, { carKmCost: +(0.001 * 2.2).toFixed(4), stationDaily: { S: 3.2, M: 5.4, L: 9.0 } }),
    fareDefault: { mode: 'dist', flat: 2, km0: 6, step: 6, inc: 0.5, cap: 3 },
    fareDist: { km0: 6, step: 6, inc: 0.5, cap: 3 },
    fareRange: { min: 0, max: 12, step: 0.5, scale: true },
    economy: Object.assign({}, bc.economy, {
      startFunds: 300000, debtLimit: -220000, rewardScale: 0.92,
      grantBase: [[2027, 112000], [2032, 145000], [2040, 185000], [2050, 230000]],
    }),
    macro: {
      area: '地图范围（市辖区与来安、全椒、天长核心）', region: '中国内地',
      gdp0: 38000000, revRatio: [[2027, 0.16], [2040, 0.15]], revElastic: 1.45,
      prod: [[2027, 0.045], [2030, 0.040], [2035, 0.032], [2050, 0.02], [2080, 0.012]],
      infl: 'cn', longRun: { infl: 0.02 }, histEnd: Y0, ref: 'cn',
      struct: { trade: 0.36, fin: 0.30, ind: 0.9, tour: 0.42, prop: 0.48 },
      events: [],
    },
  });

  // ---------- 七、登记地图 ----------
  (CM.MAP_LIST = CM.MAP_LIST || []).push(Object.assign({}, base, {
    id: 'czc27',
    name: '滁州',
    title: '滁州 · 2027 市辖区剧本',
    sub: '真实地理 · 2027 年起 · 人民币 · 已有宁滁线 · 只含市辖区与来安、全椒、天长',
    desc: '从 2027 年开始经营市辖区核心：宁滁线滁州段（滁州高铁站—汊河 10 站、46.2 km）已通车并交到你手上，'
      + '但它还没有接上南京。小图快开，先把老城、城南、城北与苏滁接成一张网。',
    facts: [['范围', '138 km × 127 km'], ['起始', '2027 年'], ['城镇人口', '约 130 万'], ['货币', '人民币（元）'], ['既有线路', '宁滁线 10 站'], ['模式', '经营挑战 / 自由建造']],
    scenario: 'czc-2027',
    tagline: '小图快开：先接成一张网',
    difficulty: 2,
    tags: ['已有地铁', '跨省通勤', '小图快开', '接管运营'],
    intro: '2023 年 6 月，宁滁线滁州段通车，把高铁站、主城、苏滁产业园与汊河串起来。'
      + '这张图只含市辖区与来安、全椒、天长的核心部分，节奏比全域剧本快：汊河过去就是南京，轨道却停在河边。',
    features: [
      ['train', '接管宁滁线', '滁州高铁站—汊河 10 站、46.2 km，市域 D 型车、以高架为主'],
      ['globe', '南京方向待接通', '汊河与南京江北新区只隔滁河，南京段未建成，跨省通勤仍走公路'],
      ['map', '全境开放', '2027 年图内可建设片区已全部开放'],
      ['building', '小图快开', '138 × 127 km，开局即可把老城、城南、城北与苏滁接成一张网'],
    ],
    highlights: [[2023, '宁滁线滁州段通车'], [2027, '接管运营'], [2032, '南京段通车']],
    econ: { devOffset: -12, money: 1.45 },
    data: d,
    cfg: d.cfg,
    // v4.26：原来照抄了全域剧本的相机（cx 450 / cy 435），那是 794×620 图的坐标，
    // 放进本图 550×509 的框里就落到东南角的乡下了。这里按宁滁线中段（政务中心—苏滁）取景。
    cam: { cx: 205, cy: 318, zoom: 25 },
  }));
})(window.CM);
