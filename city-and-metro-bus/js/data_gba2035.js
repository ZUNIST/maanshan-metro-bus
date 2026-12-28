'use strict';
// 粤港澳大湾区全景 · 2035 规划落地剧本（复用 gba 底图与四地财政结构）
// 在 2027 既有全网（广铁 + 广东城际 + 六城地铁）基础上，把图幅内可落地的规划/在建线路全部建成：
// 深惠城际、深大城际（深铁城际）；南中城际（含珠海段）、芳白城际、广花城际、佛穗莞城际（广州地铁）；
// 深汕高铁、深南高铁、珠肇高铁、广河高铁、广深第二高铁、广珠澳高铁（中国铁路广州局）。
(function (CM) {
  const base = (CM.MAP_LIST || []).find(function (m) { return m.id === 'gba2027'; });
  if (!base) return;
  const bc = base.cfg, bd = base.data;
  const baseNet = bd.initialNetwork;
  const companies = (baseNet.companies || []).slice();
  if (!companies.some(function (c) { return c.key === 'sz_ic'; })) {
    companies.push({ key: 'sz_ic', name: '深铁城际铁路运营有限公司', short: '深铁城际', color: '#37CAF8', kind: 'existing' });
  }
  if (!companies.some(function (c) { return c.key === 'zs_metro'; })) {
    companies.push({ key: 'zs_metro', name: '中山市轨道交通有限公司', short: '中山轨道', color: '#d97706', kind: 'private', govPct: 100, style: 'feeder', cash: 45000 });
  }
  const coTier = (baseNet.coTier || []).map(function (p) { return p.slice(); });
  const addTier = function (a, b, lv) {
    if (!coTier.some(function (p) { return (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a); })) coTier.push([a, b, lv]);
  };
  addTier('sz_ic', 'sz_metro', 0); addTier('sz_ic', 'mtr_sz', 0); addTier('sz_ic', 'gd_ic', 1);
  addTier('sz_ic', 'cr_gz', 1); addTier('sz_ic', 'gz_metro', 1); addTier('sz_ic', 'hk_mtr', 2); addTier('sz_ic', 'mo_lrt', 2);
  addTier('zs_metro', 'gz_metro', 1); addTier('zs_metro', 'sz_metro', 1); addTier('zs_metro', 'cr_gz', 1); addTier('zs_metro', 'gd_ic', 1); addTier('zs_metro', 'mo_lrt', 1);

  const d = Object.assign({}, bd, {
    city: '粤港澳大湾区', saveName: '粤港澳大湾区-2035',
    stages: [[2035, '规划落地 · 环湾成网']],
    stageLast: '超级都市圈 · 全域直通',
    eras: [
      { id: 'gba35-e1', from: 2035, name: '规划落地 · 超级都市圈', tag: '模拟',
        summary: '2035 年，广铁与广东城际的规划/在建线路全部建成：深汕、深南、珠肇、广河、广深第二、广珠澳高铁陆续通车，深惠/深大城际与南中/芳白/广花/佛穗莞城际织密环湾快线网，粤港澳大湾区进入「轨道上的世界级都市圈」。',
        grow: { pop: { gba_gz: 1.08, gba_sz: 1.10, gba_zh: 1.14, gba_dg: 1.10, gba_hz: 1.12, gba_zs: 1.12 }, jobs: { gba_gz: 1.10, gba_sz: 1.14, gba_zh: 1.18, gba_dg: 1.12, gba_hz: 1.12, gba_zs: 1.12 } },
        relocate: { pop: { gba_gz: 0.0004, gba_hk: 0.0003, gba_sz: 0.0003 }, jobs: { gba_gz: 0.0003, gba_sz: 0.0003 } },
        demand: { decayHW: 1.32 },
        corridors: [{ a: 'gba_gz', b: 'gba_sz', f: 1.45 }, { a: 'gba_sz', b: 'gba_zs', f: 1.42 }, { a: 'gba_gz', b: 'gba_fs', f: 1.45 }, { a: 'gba_hk', b: 'gba_sz', f: 1.40 }] },
    ],
    centers: CM.GBA_URBAN_AT ? CM.GBA_URBAN_AT(1) : bd.centers,
    multiCity: Object.assign({}, bd.multiCity, {
      funds: { gd: 2100000, sz: 1500000, hk: 980000, mo: 360000 },
      debtLimit: { gd: -900000, sz: -640000, hk: -480000, mo: -180000 },
    }),
    initialNetwork: {
      year: 2035,
      note: '2035 年粤港澳大湾区既有全网（广铁 + 广东城际 + 六城地铁，规划/在建线路全部落地）',
      compact: true,
      compactNote: (CM.GBA_LINES_2035 || []).length + ' 条既有线路：广铁高铁/城际 + 广东城际 + 广州/佛山/东莞/深圳地铁 + 港铁 + 澳门轻轨 + 深铁城际',
      companies: companies,
      coRule: Object.assign({}, baseNet.coRule),
      coTier: coTier,
      lines: CM.GBA_LINES_2035 || [],
    },
    briefing: {
      lead: '2035 年的粤港澳大湾区：2027 年既有线网全部保留，规划中的广铁高铁（深汕、深南、珠肇、广河、广深第二、广珠澳）与深铁城际（深惠、深大）、广州地铁城际（南中、芳白、广花、佛穗莞）全部建成通车；广州/深圳/佛山/东莞/中山及港澳的规划地铁与中运量有轨电车同步落地，珠江口两岸、深莞惠与珠中江形成多层轨道网。',
      modes: [
        ['hsr', '广铁高铁 / 广东城际', '中国铁路广州局集团有限公司运营广深、京广、广珠、广深港、杭深、南广、贵广、深湛、赣深、甬广、珠机、广湛等干线，以及深汕、深南、珠肇、广河、广深第二、广珠澳等规划落地线路；广东城际运营广肇、广惠、穗深、广佛环线与广清。'],
        ['metro', '六城地铁 + 深铁城际', '广州地铁（含 4/12/13/18 号线与 APM 有轨电车）、佛山、东莞、深圳地铁、港铁、澳门轻轨与深铁城际（深惠/深大）；港铁（深圳）与深铁已无障碍换乘，港澳与内地之间仍须口岸通关。'],
      ],
    },
    events: (bd.events || []).filter(function (e) { return e.y <= 2035; }).concat([
      { y: 2035, m: 1, tag: '里程碑', title: '2035：规划线路全部落地', desc: '深惠、深大、南中、芳白、广花、佛穗莞城际与深汕、深南、珠肇、广河、广深第二、广珠澳高铁全部建成，粤港澳大湾区轨道网由 2027 年的 82 条扩至 2035 年的 116 条（含规划地铁与中运量有轨电车）。' },
    ]),
  });

  const cfg = Object.assign({}, bc, {
    START: { y: 2035, m: 1, d: 1, minute: 360 },
    growth: Object.assign({}, bc.growth, {
      popCurve: [[2035, 9.0e7], [2040, 9.4e7], [2050, 9.8e7], [2100, 1.05e8]],
      histEnd: 2035,
    }),
    economy: Object.assign({}, bc.economy, {
      startFunds: 5400000, debtLimit: -3600000,
    }),
    macro: Object.assign({}, bc.macro, {
      gdp0: 188000000, histEnd: 2035,
    }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push(Object.assign({}, base, {
    id: 'gba2035',
    name: '粤港澳大湾区',
    title: '粤港澳大湾区 · 2035',
    sub: '500m 城际尺度 · 2035 年起 · 规划落地 · 116 条线既有全网',
    desc: '2035 年粤港澳大湾区规划落地全景：2027 年既有广铁、广东城际与六城地铁全部保留，图幅内的规划/在建线路——深汕、深南、珠肇、广河、广深第二、广珠澳高铁，深惠/深大城际，南中、芳白、广花、佛穗莞城际——全部建成通车，并同步建成规划地铁与中运量有轨电车，共 116 条线（揭惠铁路、粤东城际、合湛高铁、湛海高铁及广清永高铁北段位于本图幅范围外的粤东/粤西/粤北，未纳入本图）。',
    intro: '2035 年的粤港澳大湾区，规划中的轨道线路已全部从图纸变为现实：珠江口东西两岸由深中通道、港珠澳大桥与广深港高铁、广珠澳高铁、深南高铁多重连通，深莞惠与珠中江被城际快线织成一体。你接管这张全网，在 11 城与港澳之间调度高铁、城际与地铁，运营世界级湾区都市圈。',
    facts: [['范围', '216 km × 174 km（500 m/格）'], ['起始', '2035 年'], ['财政', '粤/深/港/澳四地独立（港澳本币）'], ['既有网络', '116 条线：广铁 + 广东城际 + 深铁城际 + 六城地铁 + 规划地铁/中运量'], ['模式', '经营挑战 / 自由建造']],
    scenario: 'gba-2035',
    tagline: '2035 规划全落地：广铁、广东城际、深铁城际与六城地铁超级全网',
    highlights: [[2035, '规划线路全部落地 · 116 条线既有全网'], [2035, '广铁：深汕/深南/珠肇/广河/广深二高/广珠澳'], [2035, '深铁城际：深惠/深大'], [2035, '广州地铁城际：南中/芳白/广花/佛穗莞']],
    features: [
      ['train', '116 条既有线 · 广铁与广东城际分立', '中国铁路广州局集团有限公司运营 20 条高铁/城际干线；广东城际铁路运营有限公司运营 7 条城际（广肇/广惠/穗深/广佛环线/广佛东环/琶莲/广清）。'],
      ['map', '规划线路全部落地', '深惠、深大、南中、芳白、广花、佛穗莞与深汕、深南、珠肇、广河、广深第二、广珠澳共 13 条规划/在建线路纳入既有线网。'],
      ['coin', '粤深港澳四地多币种财政 + 海关通关', '内地人民币、香港港元、澳门澳门元；港铁（深圳）与深铁无障碍换乘，港澳与内地之间换乘须经口岸通关。'],
    ],
    geo: base.geo,
    data: d,
    cfg: cfg,
    cam: base.cam,
  }));
})(window.CM);
