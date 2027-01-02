'use strict';
// 和州自治共和国（中华民国）· 2026 现代都市期剧本
// 派生自 js/data_hezhou.js（同一份地理、一市四县 18 镇、南北双口径海关与和州元体系），
// 调整为 2026 年开局、438 万高密城邦人口与 4 条既有骨干轨道线网。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null;
  for (const m of CM.MAP_LIST) if (m.id === 'hezhou') base = m;
  if (!base) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };
  const d = cp(base.data);
  const P = base.geo.proj;
  const ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const OPEN = 2025.9;
  const st = function (name, lat, lon, size, yr, type, bends, spanType) {
    const p = ll(lat, lon);
    return [name, p[0], p[1], size, yr || OPEN, type || null, bends || [], spanType || null];
  };

  d.saveName = '和州-2026';
  d.urbanYear = 2026;
  for (const r of d.regions) if (r.open === 1985) r.open = 2026;

  // 2026 年 4 条既有骨干线路（多公司 + 多制式协同）
  const companies2026 = [
    { key: 'hz_hmrt', name: '和州自治捷运局', short: '和州捷运', color: '#0f766e', kind: 'existing' },
    { key: 'roc_rail', name: '中华民国铁路局和州支局', short: '民铁和州', color: '#7c5a38', kind: 'state_rail', govPct: 0, cash: 420000 },
    { key: 'hz_tmport', name: '天门自由港铁道有限公司', short: '天门港铁', color: '#0284c7', kind: 'private', govPct: 25, style: 'trunk', cash: 260000 },
    { key: 'hz_wjexp', name: '乌江口岸快线有限公司', short: '乌江快线', color: '#d97706', kind: 'private', govPct: 15, style: 'feeder', cash: 160000 },
  ];

  d.baseRailHide = ['巢采铁路'];
  // 由 tools/trace-hezhou-lines.mjs 严格采样自真实铁路/道路中心线，并裁切于和州精确边界
  const l1 = [["乌江口岸",232.75,97.24,"L",1996,"elevated",[],null],["乌江",226.52,97.24,"L",1996,"elevated",[[226.59, 101.78]],null],["霸王祠",227,104.88,"M",1994,"elevated",[[222.2, 111.48]],null],["宋桥",216.2,118.48,"S",1994,"elevated",[[206.2, 125.48], [199.2, 130.48]],null],["文昌北路",194.2,136.48,"M",1985,"elevated",[[193.4, 140.48]],null],["海峰路",192.8,145.58,"M",1985,"elevated",[[192.1, 149.48]],null],["历阳",191.38,154.6,"XL",1985,"underground",[[190.9, 155.88]],null],["龙潭路",189.2,160.28,"M",1985,"elevated",[[188.9, 164.48]],null],["大市场路",188.97,166.29,"M",2026,"elevated",[[189.2, 171.48], [187.8, 177.48]],null],["天门港北",185.82,181.69,"M",1985,"elevated",[[183.88, 186.27], [181.04, 193.01], [179.57, 196.65]],null],["镇淮路",178.52,199.15,"M",2026,"underground",[],null],["文昌路",177.1,203.83,"M",2026,"underground",[],null],["天门港",181.2,208.78,"XL",2022,"elevated",[[182.31, 211.59]],"underground"],["天门县",177.45,215.31,"M",2026,"underground",[[171.48, 219.82], [171.05, 228.38], [170.02, 234.88]],null],["白桥",169.68,236.56,"M",2012,"underground",[[169.72, 241.28], [169.39, 246.09], [167.59, 250.23], [157.09, 256.59], [146.33, 264.14]],null],["沈巷",140.53,268.84,"L",2014,"elevated",[],null]];
  const l2 = [["清溪口岸",41.98,188.55,"M",2008,"elevated",[],null],["清溪",53.41,182.93,"M",2006,"underground",[[55.45, 182.04], [56.1, 181.61], [57.71, 179.21], [62.06, 174.38], [64.72, 170.86], [66.21, 169.49], [73.36, 166.13]],"elevated"],["华阳西路",83.11,159.47,"M",2026,"underground",[[87.93, 157.63]],"elevated"],["环峰",89.06,156.09,"M",2026,"underground",[[89.36, 154.34], [89.31, 152.63]],null],["昭关西路",90.33,151.92,"M",2026,"underground",[],null],["昭关东路",96.41,149.95,"M",2026,"underground",[[97.83, 149.2], [102.45, 147.56], [103.81, 146.6], [121.84, 148.07], [129.82, 150.21], [135.96, 151.78], [139.11, 150.82]],null],["腰埠",141.08,148.73,"S",2002,"elevated",[[150.12, 137.5], [154.89, 134.33], [161.34, 133.28]],null],["西埠",163.34,133.33,"L",2002,"underground",[[166.19, 133.67], [167.2, 134.08], [168.13, 135.31], [170.91, 138.57], [172.41, 140.44], [174.82, 143.77], [177.99, 147.14], [178.78, 147.85]],"elevated"],["禹锡路",183.22,151.98,"M",2026,"underground",[[185.27, 153.34], [188.6, 154.39]],null],["历阳",191.38,154.6,"XL",1985,"underground",[],null]];
  const l3 = [["往中共",27.54,205.03,"L",2022,"elevated",[],null],["含山",90.36,182.34,"L",2022,"elevated",[[29.92,208.81],[33.14,211.8],[34.47,212.56],[35.64,212.89],[37.25,212.88],[38.66,212.52],[39.92,211.78],[41.8,210],[60.41,191.23],[62.98,189.17],[65.5,187.59],[69.72,185.64],[73.3,184.64],[86.31,182.56]],null],["天门港",181.2,208.78,"XL",2022,"elevated",[[96.16,182.83],[101.31,183.64],[107.56,184.78],[109.69,185.39],[157.06,206.3],[160.33,207.48],[166.73,208.89]],null],["往民国本土",242.03,211.94,"L",2022,"elevated",[[212.06,213.47],[214.89,213.38],[224.28,211.98]],null]];

  d.initialNetwork = {
    year: OPEN,
    note: '2026 年既有 3 条骨干线路：和州捷运 1 号线（乌江口岸—历阳—天门港—沈巷）、2 号线（清溪口岸—清溪—环峰—历阳）与和州通江铁路（往中共—含山—天门港—往民国本土）。',
    companies: companies2026,
    coRule: { xfer: 1 },
    shareSameSiteAcrossSystems: true,
    coTier: [
      ['hz_hmrt', 'hz_tmport', 0],
      ['hz_hmrt', 'hz_wjexp', 1],
      ['hz_hmrt', 'roc_rail', 1],
      ['hz_tmport', 'roc_rail', 1],
      ['hz_wjexp', 'roc_rail', 1],
    ],
    lines: [
      { name: '和州捷运1号线', color: '#0f766e', co: 'hz_hmrt', type: 'elevated', year: 1985, stations: l1 },
      { name: '和州捷运2号线', color: '#d97706', co: 'hz_hmrt', type: 'underground', year: 2000, stations: l2 },
      { name: '和州通江铁路',  color: '#7c5a38', co: 'roc_rail', sys: 'hsr', speed: 250, type: 'elevated', year: 2022, stations: l3 },
    ],
  };

  d.stages = [[2035, '成熟都会圈升级']];
  d.stageLast = '成熟都会圈时代';
  d.eras = [
    { id: 'hz26-e1', from: 2026, name: '都会圈加密与枢纽升级', tag: '阶段推演',
      summary: '2026 年和州人口达到 438 万，一市四县沿路网形成密集城镇带，3 条骨干线已联网运行。当前重点是补齐外围镇区支线、疏解核心区拥堵并优化跨江接驳。',
      grow: { pop: { hz_ly: 1.05, hz_tm: 1.06, hz_wj: 1.05, hz_xx: 1.06, hz_yx: 1.05 }, jobs: { hz_ly: 1.08, hz_tm: 1.08, hz_xx: 1.06 } },
      demand: { decayHW: 1.25 },
      corridors: [{ a: 'hz_ly', b: 'hz_tm', f: 1.52 }, { a: 'hz_ly', b: 'hz_xx', f: 1.38 }, { a: 'hz_tm', b: 'hz_yx', f: 1.32 }] },
  ];
  d.events = [
    { y: 2026, m: 1, tag: '和州事件', title: '三线联网运行',
      desc: '和州捷运 1/2 号线与和州通江铁路全面贯通，串联历阳、天门自由港、环峰与江南接驳口岸。' },
    { y: 2029, m: 6, tag: '阶段推演', title: '跨江客流扩容',
      desc: '随着两岸经贸往来加深，天门自由港与历阳核心区的换乘枢纽负荷持续上升。' },
  ];
  d.histTasks = [
    { id: 'hz26_t1', appear: [2026, 6], deadline: [2033, 12], type: 'connect', reward: 22000, title: '裕溪县运漕支线',
      desc: '将运漕接入天门自由港或林头，把西南水运重镇纳入全州轨道网。',
      anchors: [{ name: '运漕', x: ll(31.423, 118.076)[0], y: ll(31.423, 118.076)[1], r: 4 }, { name: '林头', x: ll(31.546, 117.956)[0], y: ll(31.546, 117.956)[1], r: 4 }] },
    { id: 'hz26_t2', appear: [2027, 1], deadline: [2035, 12], type: 'connect', reward: 25000, title: '接入和州国际机场',
      desc: '将和州国际机场接入 1 号线或和州捷运 1 号线，打通空铁联运。',
      anchors: [{ name: '和州国际机场', x: ll(31.565, 118.352)[0], y: ll(31.565, 118.352)[1], r: 3 }, { name: '天门自由港', x: ll(31.5978, 118.3333)[0], y: ll(31.5978, 118.3333)[1], r: 3 }] },
  ];
  d.briefing.lead = '2026 年，和州自治共和国人口达到 438 万，历阳、天门自由港、环峰与各县卫星城沿路网全面铺开，3 条骨干线路已成网运行。请在此基础上加密支线、疏解枢纽拥堵。';

  const bc = base.cfg;
  const cfg = Object.assign({}, bc, {
    START: { y: 2026, m: 1, d: 1, minute: 360 },
    econBase: 2026,
    cost: CM.REAL_CN ? CM.REAL_CN.makeCost('nj', 2026) : bc.cost,
    ops: CM.REAL_CN ? CM.REAL_CN.makeOps('nj', 2026) : bc.ops,
    fareDefault: { mode: 'flat', flat: 3.5 },
    economy: Object.assign({}, bc.economy, {
      startFunds: 680000,
      debtLimit: -1200000,
      rewardScale: 1.15,
    }),
    macro: Object.assign({}, bc.macro, {
      gdp0: 42000000, // 2026 年约 4,200 亿和州元
    }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push(Object.assign({}, base, {
    id: 'hezhou26',
    saveName: '和州-2026',
    title: '和州自治共和国 · 2026',
    sub: '2026 年起 · 和州元 · 成熟都会圈',
    desc: '438 万人口的和州都会圈：一市四县 18 镇沿真实路网发展，3 条骨干轨交已成网运行，跨江线路在中华民国江南本土设采石南渡接驳点。',
    intro: '2026 年的和州自治共和国已进入成熟都会圈阶段：3 条骨干线串联历阳、天门自由港、环峰与各主要城镇，你需要在此基础上补齐空白热区并优化线网效率。',
    features: [
      ['factory', '一市四县全面成片', '18 镇沿真实路网均衡扩张，形成完整都会圈格局'],
      ['train', '3 条骨干线成网', '和州捷运 1/2 号线与和州通江铁路已全线运行'],
      ['coin', '和州元自由港经济', '4,200 亿和州元成熟经济体，支持 R+P 与都会圈再开发'],
    ],
    facts: [['范围', '68 km × 80 km'], ['起始', '2026 年'], ['人口', '438 万'], ['货币', '和州元（HZD）'], ['既有线', '3 条骨干线']],
    scenario: 'hezhou-2026',
    difficulty: 3,
    tags: ['双核大城', '双口径海关', '既有成网', '多公司'],
    data: d,
    cfg: cfg,
  }));
})(window.CM);
