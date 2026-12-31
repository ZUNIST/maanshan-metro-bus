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

  // 1 号线（和州捷运）：南北干线 乌江关—濮集—历阳—天门港
  const l1 = [
    st('乌江关',   31.9090, 118.5180, 'L', 1994, 'elevated'),
    st('霸王渡',   31.8315, 118.4541, 'M', 1994, 'elevated', [ll(31.880, 118.490), ll(31.855, 118.468)]),
    st('濮集',     31.7878, 118.3796, 'L', 1994, 'elevated', [ll(31.812, 118.420)]),
    st('历阳北关', 31.7606, 118.3676, 'M', 1985, 'elevated'),
    st('海峰路',   31.7401, 118.3639, 'M', 1985, 'elevated'),
    st('历阳中央', 31.7237, 118.3610, 'XL', 1985, 'underground'),
    st('龙潭路',   31.7070, 118.3544, 'M', 1985, 'elevated'),
    st('太阳河',   31.6818, 118.3544, 'S', 1985, 'elevated'),
    st('郑蒲关',   31.6590, 118.3468, 'M', 1985, 'elevated'),
    st('天门港',   31.5978, 118.3333, 'XL', 1985, 'elevated', [ll(31.635, 118.349), ll(31.615, 118.340)]),
  ];

  // 2 号线（和州捷运）：东西大动脉 昭关—小岘环峰—西埠坊—历阳中央—历阳外滩
  const l2 = [
    st('昭关',     31.8160, 118.0710, 'L', 2006, 'elevated'),
    st('小岘环峰', 31.7120, 118.1000, 'L', 2006, 'underground', [ll(31.765, 118.082)]),
    st('西埠西郭', 31.7660, 118.2520, 'M', 2002, 'elevated', [ll(31.742, 118.175)]),
    st('西埠坊',   31.7660, 118.2820, 'L', 2002, 'elevated'),
    st('历阳西关', 31.7340, 118.3260, 'M', 2000, 'underground'),
    st('历阳中央', 31.7237, 118.3610, 'XL', 2000, 'underground'),
    st('历阳外滩', 31.7120, 118.3820, 'L', 2000, 'underground'),
  ];

  // 天门越江港线（天门港铁）：跨江心洲走廊 采石南渡—江心洲—天门港—姥桥—白桥—沈巷埠
  const l3 = [
    st('采石南渡', 31.5944, 118.4986, 'L', 2008, 'underground'),
    st('江心洲',   31.5962, 118.4390, 'M', 2008, 'elevated', [ll(31.594, 118.468)], 'underground'),
    st('天门港',   31.5978, 118.3333, 'XL', 2008, 'elevated', [ll(31.595, 118.386)]),
    st('姥桥',     31.6019, 118.3039, 'L', 2010, 'elevated'),
    st('白桥',     31.5400, 118.3160, 'M', 2012, 'elevated'),
    st('沈巷埠',   31.4680, 118.2260, 'L', 2012, 'elevated', [ll(31.498, 118.272)]),
  ];

  // 和州南北城际（民铁和州，hsr 城际等级 250 km/h）：巢采官铁走廊 林头坊—功桥坊—天门港—采石南渡
  const l4 = [
    st('林头坊',   31.5520, 117.9560, 'M', 2022, 'elevated'),
    st('功桥坊',   31.5720, 118.1880, 'M', 2022, 'elevated', [ll(31.564, 118.075)]),
    st('天门港',   31.5978, 118.3333, 'XL', 2022, 'elevated'),
    st('采石南渡', 31.5944, 118.4986, 'L', 2022, 'elevated', [ll(31.596, 118.415)]),
  ];

  d.initialNetwork = {
    year: OPEN,
    note: '民国一百一十五年（2026）既有四条骨干线网：和州捷运 1/2 号线、天门越江港线与和州南北城际。',
    companies: companies2026,
    coRule: { xfer: 1 },
    coTier: [
      ['hz_hmrt', 'hz_tmport', 0],
      ['hz_hmrt', 'hz_wjexp', 1],
      ['hz_hmrt', 'roc_rail', 1],
      ['hz_tmport', 'roc_rail', 1],
      ['hz_wjexp', 'roc_rail', 1],
    ],
    lines: [
      { name: '和州捷运1号线', color: '#0f766e', coKey: 'hz_hmrt', type: 'elevated', year: 1985, stations: l1 },
      { name: '和州捷运2号线', color: '#d97706', coKey: 'hz_hmrt', type: 'underground', year: 2000, stations: l2 },
      { name: '天门越江港线',  color: '#0284c7', coKey: 'hz_tmport', type: 'elevated', year: 2008, stations: l3 },
      { name: '和州南北城际',  color: '#7c5a38', coKey: 'roc_rail', sys: 'hsr', speed: 250, type: 'elevated', year: 2022, stations: l4 },
    ],
  };

  d.stages = [[2035, '江淮明珠 · 百年自治之都']];
  d.stageLast = '江淮明珠 · 百年自治之都';
  d.eras = [
    { id: 'hz26-e1', from: 2026, name: '都会鼎盛 · 双岸竞合新局', tag: '新纪推演',
      summary: '历阳—濮集与天门港—姥桥两大高密都市核已连成一片，乌江、环峰、运漕三大副城亦各自成势。面对双岸直航与土地饱和，当务之急是织密支线、补齐待覆盖热区。',
      grow: { pop: { hz_ly: 1.05, hz_tm: 1.06, hz_wj: 1.05, hz_xx: 1.06, hz_yx: 1.05 }, jobs: { hz_ly: 1.08, hz_tm: 1.08, hz_xx: 1.06 } },
      demand: { decayHW: 1.25 },
      corridors: [{ a: 'hz_ly', b: 'hz_tm', f: 1.52 }, { a: 'hz_ly', b: 'hz_xx', f: 1.38 }, { a: 'hz_tm', b: 'hz_yx', f: 1.32 }] },
  ];
  d.events = [
    { y: 2026, m: 1, tag: '和州纪事', title: '四线成网 · 新纪启幕',
      desc: '和州捷运 1/2 号线、天门越江港线与和州南北城际全面协同运行，一市四县正式步入轨道都会圈时代。' },
    { y: 2029, m: 6, tag: '新纪推演', title: '双岸直通扩容 · 枢纽再造',
      desc: '更多南北直航与过境货运改道，和州唯赖更迅捷的市内捷运与自由港服务巩固江淮龙头地位。' },
  ];
  d.histTasks = [
    { id: 'hz26_t1', appear: [2026, 6], deadline: [2033, 12], type: 'connect', reward: 22000, title: '裕溪县运漕支线',
      desc: '将运漕古埠新城接入天门港或林头坊，让西南内河商埠融入全州捷运大网。',
      anchors: [{ name: '运漕商埠', x: ll(31.423, 118.076)[0], y: ll(31.423, 118.076)[1], r: 4 }, { name: '林头坊', x: ll(31.546, 117.956)[0], y: ll(31.546, 117.956)[1], r: 4 }] },
    { id: 'hz26_t2', appear: [2027, 1], deadline: [2035, 12], type: 'connect', reward: 25000, title: '天门航空港快线',
      desc: '将天门航空港接入 1 号线或天门越江港线，筑就空铁港三位一体的洲际门户。',
      anchors: [{ name: '天门航空港', x: ll(31.565, 118.352)[0], y: ll(31.565, 118.352)[1], r: 3 }, { name: '天门港', x: ll(31.5978, 118.3333)[0], y: ll(31.5978, 118.3333)[1], r: 3 }] },
  ];
  d.briefing.lead = '民国一百一十五年（2026），四百三十八万居民聚居于和州自治共和国：历阳—濮集与天门港—姥桥双核合拢，四条骨干轨交纵横南北东西。请在此成熟都会之上补齐支线、化解拥堵，开创百年之都新格局。';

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
    sub: '2026 年起 · 和州元 · 双核成熟都会',
    desc: '四百三十八万人的和州都会圈：历阳—濮集与天门港—姥桥双核连片，乌江、环峰、运漕各自繁荣，四条骨干线纵横交织。'
      + '直面双岸直通新局，在既有线网之上消除待覆盖热区、再塑江淮明珠。',
    intro: '民国一百一十五年（2026）的和州自治共和国已步入鼎盛：双核大城与三大副城格局已成，四条骨干轨交贯穿一市四县十八镇。'
      + '随着两岸直航渐广，唯有以更密的轨交与精明的和州元财政，方能守住百年自由港之荣。',
    features: [
      ['factory', '双核合拢 · 三城竞秀', '历阳—濮集与天门港—姥桥两大高密组团，联动乌江、环峰、运漕'],
      ['train', '4 条骨干线成网', '1/2 号线、天门越江港线与和州南北城际已全线运行'],
      ['coin', '和州元自由港经济', '4,200 亿和州元成熟经济体，深耕 R+P 与都会圈再开发'],
    ],
    facts: [['范围', '68 km × 80 km'], ['起始', '2026 年'], ['人口', '438 万'], ['货币', '和州元（HZD）'], ['既有线', '4 条骨干线']],
    scenario: 'hezhou-2026',
    difficulty: 3,
    tags: ['双核大城', '双口径海关', '既有成网', '多公司'],
    data: d,
    cfg: cfg,
  }));
})(window.CM);
