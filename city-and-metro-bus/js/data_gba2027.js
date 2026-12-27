'use strict';
// 粤港澳大湾区全景 · 2027 既有全网剧本（复用 gba 底图与四地财政结构，载入 2027 既有城际/国铁/地铁全网）
(function (CM) {
  const base = (CM.MAP_LIST || []).find(function (m) { return m.id === 'gba'; });
  if (!base) return;
  const bc = base.cfg, bd = base.data;

  const d = Object.assign({}, bd, {
    city: '粤港澳大湾区', saveName: '粤港澳大湾区-2027',
    stages: [[2035, '现代湾区 · 轨道上的大湾区']],
    stageLast: '超级都市圈 · 全域直通',
    eras: [
      { id: 'gba27-e1', from: 2027, name: '现代湾区 · 轨道上的大湾区', tag: '现状',
        summary: '2027 年，大湾区城际四线贯通、广湛/广汕/赣深高铁与各市高密度地铁网已基本成型，下一步是加密珠江口跨海通道与外围城镇衔接。',
        grow: { pop: { gba_gz: 1.08, gba_sz: 1.12, gba_zh: 1.12, gba_hz: 1.10, gba_dg: 1.10 }, jobs: { gba_gz: 1.10, gba_sz: 1.14, gba_zh: 1.14, gba_dg: 1.12 } },
        relocate: { pop: { gba_gz: 0.0005, gba_hk: 0.0004 }, jobs: { gba_gz: 0.0004 } },
        demand: { decayHW: 1.25 },
        corridors: [{ a: 'gba_gz', b: 'gba_sz', f: 1.45 }, { a: 'gba_sz', b: 'gba_zs', f: 1.4 }, { a: 'gba_gz', b: 'gba_fs', f: 1.45 }] },
    ],
    centers: CM.GBA_URBAN_AT ? CM.GBA_URBAN_AT(1) : bd.centers,
    multiCity: Object.assign({}, bd.multiCity, {
      funds: { gd: 1500000, sz: 1100000, hk: 760000, mo: 280000 },
    }),
    initialNetwork: Object.assign({}, bd.initialNetwork, {
      year: 2027,
      note: '2027 年粤港澳大湾区既有城际、国铁、6 城地铁与中运量有轨电车全网（81 条线）',
      lines: CM.GBA_LINES_2027 || [],
    }),
  });

  const cfg = Object.assign({}, bc, {
    START: { y: 2027, m: 1, d: 1, minute: 360 },
    growth: Object.assign({}, bc.growth, {
      popCurve: [[2027, 8.25e7], [2035, 9.0e7], [2050, 9.8e7], [2100, 1.05e8]],
    }),
    economy: Object.assign({}, bc.economy, {
      startFunds: 3640000, debtLimit: -2400000,
    }),
    macro: Object.assign({}, bc.macro, {
      gdp0: 138000000,
    }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push(Object.assign({}, base, {
    id: 'gba2027',
    name: '粤港澳大湾区',
    title: '粤港澳大湾区 · 2027',
    sub: '500m 城际尺度 · 2027 年起 · 既有城际/国铁/6城地铁全网',
    desc: '直接接管 2027 年粤港澳大湾区既有轨道全网：包含广东城际（广肇/广惠/穗深/广佛环线/琶莲/广清）、中国铁路广州局集团的高铁与城际干线（广深城际、京广、广珠、广深港、杭深、南广、贵广、深湛、赣深、甬广、珠机、广湛等），以及广州、佛山、东莞、深圳、香港、澳门六城既有地铁、港铁（深圳）与海珠/黄埔/南海/深圳有轨电车、坪山云巴等中运量线路，共 80 条线路。',
    intro: '2027 年的粤港澳大湾区：广东城际四线贯通、广湛/广汕/赣深高铁与六城高密度地铁网已全面成型。统筹粤深港澳四地财政，在既有全景路网上补齐珠江口跨海通道、外围城际联络与城市群枢纽加密。',
    facts: [['范围', '216 km × 174 km（500 m/格）'], ['起始', '2027 年'], ['财政', '粤/深/港/澳四地独立（港澳本币）'], ['既有网络', '广东城际 + 广铁 + 6 城地铁'], ['模式', '经营挑战 / 自由建造']],
    scenario: 'gba-2027',
    tagline: '全景接管 2027 大湾区城际、高铁与六城地铁既有全网',
    geo: base.geo,
    data: d,
    cfg: cfg,
    cam: base.cam,
  }));
})(window.CM);
