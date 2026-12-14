'use strict';
// 京阪神 · 2010 剧本。地理来自 OpenStreetMap（geo_os.js，OpenMapTiles 矢量瓦片，现代数据），
// 本文件补 2010 年的城市状态：五城分账（大阪府 / 京都府 / 神户（兵库东南）/ 奈良县 / 和歌山县北部）、
// 片区、人口曲线、地标、机场与铁路枢纽、日元经营参数。
// 真实性：地理范围、市街形态、片区位置、机场与主要枢纽为真实数据；2010 年的人口与岗位总量为统计值，
// 分布由路网密度反推（见 data_os_centers.js）；造价、票价、拨款为估算。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.os; if (!G) return;
  const P = G.proj;
  const ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const seed = function (lat, lon) { const p = ll(lat, lon); return [+p[0].toFixed(1), +p[1].toFixed(1)]; };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 3 }; };

  // ---------------- 五城 ----------------
  // id 用于片区归属（region.account）与分城账本；名称按中文习惯
  const CITIES = [
    { id: 'osaka', name: '大阪府' },
    { id: 'kyoto', name: '京都府' },
    { id: 'kobe', name: '神户（兵库东南）' },
    { id: 'nara', name: '奈良县' },
    { id: 'wakayama', name: '和歌山县北部' },
  ];
  const gr = function (base, yrs) { return yrs.map(function (y) { return [y, base * (1 + 0.012 * (y - 2010))]; }); };
  const multiCity = {
    ids: CITIES.map(function (c) { return c.id; }),
    names: CITIES.reduce(function (o, c) { o[c.id] = c.name; return o; }, {}),
    tab: '五城账户',
    // 初始资金按 2010 年各市财政规模分配（估算）
    funds: { osaka: 520000, kyoto: 190000, kobe: 210000, nara: 65000, wakayama: 45000 },
    // 年度拨款（万日元）：大阪府占比最高，京都次之
    grants: { osaka: gr(520000, [2010, 2020, 2040]), kyoto: gr(190000, [2010, 2020, 2040]), kobe: gr(210000, [2010, 2020, 2040]), nara: gr(65000, [2010, 2020, 2040]), wakayama: gr(45000, [2010, 2020, 2040]) },
    debtLimit: { osaka: -900000, kyoto: -330000, kobe: -360000, nara: -110000, wakayama: -80000 },
  };

  // ---------------- 片区 ----------------
  // seed 为片区中心格坐标：没有行政边界数据，未划定的格归最近的种子（city.js 的种子划片）
  const R = function (id, name, lat, lon, account, plan, o) {
    return Object.assign({ id: id, name: name, seed: seed(lat, lon), account: account, open: 2010, plan: plan }, o || {});
  };
  const regions = [
    // 大阪府
    R('os_kita', '大阪·梅田', 34.7055, 135.4983, 'osaka', 'cbd'),
    R('os_chuo', '大阪·本町', 34.6820, 135.5010, 'osaka', 'cbd'),
    R('os_namba', '大阪·难波', 34.6655, 135.5010, 'osaka', 'mix'),
    R('os_tennoji', '大阪·天王寺', 34.6465, 135.5136, 'osaka', 'mix'),
    R('os_shinosaka', '大阪·新大阪', 34.7335, 135.5000, 'osaka', 'resind'),
    R('os_kyobashi', '大阪·京桥', 34.6970, 135.5340, 'osaka', 'resind'),
    R('os_higashinari', '大阪·东成', 34.6600, 135.5450, 'osaka', 'res'),
    R('os_hirano', '大阪·平野', 34.6200, 135.5250, 'osaka', 'res'),
    R('os_suminoe', '大阪·住之江', 34.6300, 135.4700, 'osaka', 'resind'),
    R('os_konohana', '大阪·此花', 34.6650, 135.4300, 'osaka', 'ind'),
    R('os_nishiyodo', '大阪·西淀川', 34.7000, 135.4400, 'osaka', 'ind'),
    R('os_taisho', '大阪·大正', 34.6700, 135.4800, 'osaka', 'resind'),
    R('os_higashiyodo', '大阪·东淀川', 34.7400, 135.5300, 'osaka', 'res'),
    R('os_suita', '吹田', 34.7590, 135.5170, 'osaka', 'resind'),
    R('os_toyonaka', '丰中', 34.7810, 135.4700, 'osaka', 'res'),
    R('os_ibaraki', '茨木', 34.8160, 135.5680, 'osaka', 'res'),
    R('os_takatsuki', '高槻', 34.8480, 135.6170, 'osaka', 'res'),
    R('os_hirakata', '枚方', 34.8140, 135.6500, 'osaka', 'res'),
    R('os_neyagawa', '寝屋川·守口', 34.7600, 135.6200, 'osaka', 'res'),
    R('os_higashiosaka', '东大阪', 34.6790, 135.6000, 'osaka', 'ind'),
    R('os_yao', '八尾', 34.6270, 135.6000, 'osaka', 'resind'),
    R('os_matsubara', '松原·藤井寺', 34.5800, 135.6000, 'osaka', 'res'),
    R('os_sakai', '堺', 34.5750, 135.5100, 'osaka', 'resind'),
    R('os_senboku', '泉北·和泉', 34.5000, 135.4600, 'osaka', 'res'),
    R('os_kishiwada', '岸和田·贝冢', 34.4600, 135.3700, 'osaka', 'res'),
    R('os_sennan', '泉佐野·关西机场', 34.4200, 135.3200, 'osaka', 'ind'),
    // 梦洲：大阪湾填海人工岛，2025 年大阪·关西万博会场，之后建综合度假村（2015 年起可开发）
    R('os_yumeshima', '大阪·梦洲', 34.6548, 135.4325, 'osaka', 'expo', { open: 2015, note: '2025 年大阪·关西万博会场，之后建综合度假村（估算）' }),
    R('os_kawachinagano', '河内长野', 34.4500, 135.5700, 'osaka', 'res'),
    R('os_ikoma', '生驹山地', 34.6800, 135.6800, 'osaka', 'res', { woodMin: 0.55 }),
    R('os_hokusetsu', '北摄山地', 34.8800, 135.4500, 'osaka', 'res', { woodMin: 0.6 }),
    // 京都府
    R('ky_shimogyo', '京都·京都站', 34.9850, 135.7580, 'kyoto', 'cbd'),
    R('ky_nakagyo', '京都·四条', 35.0050, 135.7650, 'kyoto', 'cbd'),
    R('ky_kamigyo', '京都·上京', 35.0350, 135.7550, 'kyoto', 'oldmix'),
    R('ky_sakyo', '京都·左京', 35.0300, 135.7800, 'kyoto', 'res'),
    R('ky_higashiyama', '京都·东山', 34.9950, 135.7900, 'kyoto', 'res'),
    R('ky_ukyo', '京都·右京', 35.0100, 135.7100, 'kyoto', 'res'),
    R('ky_fushimi', '京都·伏见', 34.9350, 135.7600, 'kyoto', 'resind'),
    R('ky_nishikyo', '京都·西京', 34.9600, 135.6900, 'kyoto', 'res'),
    R('ky_uji', '宇治·城阳', 34.8840, 135.8000, 'kyoto', 'res'),
    R('ky_yawata', '八幡·京田边', 34.8600, 135.7300, 'kyoto', 'res'),
    R('ky_kameoka', '龟冈', 35.0130, 135.5800, 'kyoto', 'res'),
    R('ky_kitayama', '北山山地', 35.0900, 135.7500, 'kyoto', 'res', { woodMin: 0.6 }),
    // 神户（兵库东南）
    R('kb_sannomiya', '神户·三宫', 34.6940, 135.1960, 'kobe', 'cbd'),
    R('kb_nada', '神户·滩', 34.7150, 135.2350, 'kobe', 'res'),
    R('kb_hyogo', '神户·兵库', 34.6750, 135.1650, 'kobe', 'resind'),
    R('kb_suma', '神户·须磨', 34.6450, 135.1000, 'kobe', 'res'),
    R('kb_nishi', '神户·西神', 34.6800, 135.0100, 'kobe', 'res'),
    R('kb_kita', '神户·北区', 34.7600, 135.1500, 'kobe', 'res'),
    R('kb_amagasaki', '尼崎', 34.7330, 135.4060, 'kobe', 'ind'),
    R('kb_nishinomiya', '西宫·芦屋', 34.7350, 135.3200, 'kobe', 'res'),
    R('kb_itami', '伊丹·宝塚', 34.7900, 135.3900, 'kobe', 'res'),
    R('kb_kawanishi', '川西·猪名川', 34.8400, 135.4200, 'kobe', 'res'),
    R('kb_akashi', '明石', 34.6550, 134.9970, 'kobe', 'resind'),
    R('kb_rokko', '六甲山地', 34.7600, 135.2500, 'kobe', 'res', { woodMin: 0.55 }),
    // 奈良县
    R('nr_nara', '奈良市', 34.6850, 135.8050, 'nara', 'oldmix'),
    R('nr_ikoma', '生驹·斑鸠', 34.6900, 135.7200, 'nara', 'res'),
    R('nr_yamatokoriyama', '大和郡山·天理', 34.6100, 135.7800, 'nara', 'res'),
    R('nr_kashihara', '橿原·大和高田', 34.5100, 135.7900, 'nara', 'res'),
    R('nr_sakurai', '樱井', 34.5100, 135.8400, 'nara', 'res'),
    R('nr_gojo', '五条·吉野', 34.3500, 135.6900, 'nara', 'res', { woodMin: 0.6 }),
    // 和歌山县北部
    R('wk_wakayama', '和歌山市', 34.2300, 135.1700, 'wakayama', 'cbd'),
    R('wk_kainan', '海南·纪美野', 34.1500, 135.2200, 'wakayama', 'res'),
    R('wk_hashimoto', '桥本·高野', 34.3100, 135.6100, 'wakayama', 'res', { woodMin: 0.6 }),
    R('wk_iwade', '岩出·かつらぎ', 34.2600, 135.3100, 'wakayama', 'res'),
  ];
  // 关西机场：填海人工岛，不可开发但可设站（与东京的羽田同一套 hub 机制）
  const KIX = [[135.2050, 34.4550], [135.2050, 34.4150], [135.2650, 34.4150], [135.2650, 34.4550]];
  regions.push({ id: 'kix', name: '关西国际机场', poly: KIX.map(function (p) { return ll(p[1], p[0]); }), open: null, hub: true, lockNote: '海上人工岛，机场用地不开发', note: '1994 年 9 月启用，关西国际机场（KCIA）' });

  // ---------------- 地标 ----------------
  const landmarks = [
    at(34.6873, 135.5259, { id: 'os_castle', name: '大阪城', w: 700, d: 550, year: 2010, kind: 'colonial' }),
    at(34.6524, 135.5063, { id: 'os_tsutenkaku', name: '通天阁', w: 60, d: 60, year: 1956, kind: 'lattice', h: 108 }),
    at(34.7025, 135.4959, { id: 'os_sta', name: '大阪站', w: 420, d: 150, year: 2010, kind: 'rail' }),
    at(34.7335, 135.5003, { id: 'os_shin', name: '新大阪站', w: 400, d: 160, year: 1964, kind: 'rail' }),
    at(34.7050, 135.4903, { id: 'os_sky', name: '梅田蓝天大厦', w: 90, d: 70, year: 1993, kind: 'skyscraper', h: 173 }),
    at(34.6694, 135.4761, { id: 'os_dome', name: '大阪巨蛋', w: 220, d: 220, year: 1997, kind: 'stadium' }),
    at(34.6457, 135.5136, { id: 'os_harukas', name: '阿倍野 Harukas', w: 90, d: 80, year: 2014, kind: 'skyscraper', h: 300 }),
    at(34.6654, 135.4323, { id: 'os_usj', name: '环球影城', w: 600, d: 500, year: 2001, kind: 'expo' }),
    at(34.6545, 135.4290, { id: 'os_kaiyukan', name: '海游馆', w: 200, d: 160, year: 1990, kind: 'expo' }),
    at(34.9858, 135.7588, { id: 'ky_sta', name: '京都站', w: 400, d: 200, year: 1997, kind: 'rail' }),
    at(34.9875, 135.7592, { id: 'ky_tower', name: '京都塔', w: 70, d: 70, year: 1964, kind: 'lattice', h: 131 }),
    at(34.9949, 135.7850, { id: 'ky_kiyomizu', name: '清水寺', w: 220, d: 260, year: 2010, kind: 'temple' }),
    at(35.0394, 135.7292, { id: 'ky_kinkaku', name: '金阁寺', w: 180, d: 200, year: 1955, kind: 'temple' }),
    at(35.0142, 135.7481, { id: 'ky_nijo', name: '二条城', w: 500, d: 400, year: 2010, kind: 'colonial' }),
    at(34.9806, 135.7478, { id: 'ky_toji', name: '东寺', w: 400, d: 400, year: 2010, kind: 'temple' }),
    at(35.0160, 135.7823, { id: 'ky_heian', name: '平安神宫', w: 400, d: 350, year: 1895, kind: 'temple' }),
    at(34.6826, 135.1868, { id: 'kb_port', name: '神户港塔', w: 60, d: 60, year: 1963, kind: 'lattice', h: 108 }),
    at(34.6796, 135.1830, { id: 'kb_harbor', name: '神户海港城', w: 400, d: 300, year: 1992, kind: 'expo' }),
    at(34.7010, 135.1900, { id: 'kb_kitano', name: '北野异人馆', w: 300, d: 250, year: 2010, kind: 'colonial' }),
    at(34.6890, 135.8398, { id: 'nr_todaiji', name: '东大寺', w: 400, d: 400, year: 2010, kind: 'temple' }),
    at(34.6830, 135.8310, { id: 'nr_kofukuji', name: '兴福寺', w: 300, d: 300, year: 2010, kind: 'temple' }),
    at(34.2270, 135.1710, { id: 'wk_castle', name: '和歌山城', w: 400, d: 350, year: 1958, kind: 'colonial' }),
  ];

  // ---------------- 机场与铁路枢纽 ----------------
  // pax：万人次/日，只计经汽车或地铁出入的部分（与东京图口径一致）
  const facilities = [
    { id: 'os_kix', n: '关西国际机场', t: 'air', at: ll(34.4340, 135.2320), y0: [1994, 9], pax: [[1994.8, 2.5], [2000, 4.2], [2010, 4.6], [2015, 5.4], [2019, 6.2], [2030, 6.5]] },
    { id: 'os_itm', n: '大阪国际机场（伊丹）', t: 'air', at: ll(34.7855, 135.4382), y0: [1959, 7], pax: [[1960, 1], [1970, 3], [1990, 4], [1994, 1.6], [2010, 1.5], [2030, 1.5]], note: '1994 年关西机场启用后国内线部分转移，伊丹以国内线为主。' },
    { id: 'os_kobeair', n: '神户机场', t: 'air', at: ll(34.6328, 135.2239), y0: [2006, 2], pax: [[2007, 0.3], [2015, 0.4], [2030, 0.5]] },
    { id: 'os_sta', n: '大阪站', t: 'rail', lm: 'os_sta', pax: [[2010, 6.5], [2030, 6.8]] },
    { id: 'os_shin', n: '新大阪站（新干线）', t: 'rail', lm: 'os_shin', pax: [[2010, 4.5], [2030, 4.8]] },
    { id: 'os_namba', n: '难波站（空港·私铁）', t: 'rail', at: ll(34.6660, 135.5000), pax: [[2010, 4.0], [2030, 4.2]] },
    { id: 'os_tennoji', n: '天王寺站', t: 'rail', at: ll(34.6465, 135.5140), pax: [[2010, 3.2], [2030, 3.4]] },
    { id: 'ky_sta', n: '京都站（新干线）', t: 'rail', lm: 'ky_sta', pax: [[2010, 3.8], [2030, 4.2]] },
    { id: 'kb_sannomiya', n: '三宫站', t: 'rail', at: ll(34.6945, 135.1955), pax: [[2010, 2.6], [2030, 2.7]] },
    { id: 'nr_kintetsu', n: '近铁奈良站', t: 'rail', at: ll(34.6837, 135.8270), pax: [[2010, 1.2], [2030, 1.2]] },
    { id: 'wk_sta', n: '和歌山站', t: 'rail', at: ll(34.2320, 135.1910), pax: [[2010, 0.8], [2030, 0.8]] },
    { id: 'os_uni_handai', n: '大阪大学（吹田）', t: 'uni', at: ll(34.8040, 135.5200), w: 0.012 },
    { id: 'ky_uni_kyodai', n: '京都大学', t: 'uni', at: ll(35.0260, 135.7800), w: 0.014 },
    { id: 'kb_uni_kobe', n: '神户大学', t: 'uni', at: ll(34.7260, 135.2350), w: 0.010 },
  ];

  const INF = [[1950, 0.05], [1973, 0.12], [1976, 0.05], [1981, 0.025], [1991, 0.005], [1999, 0]];

  // 城市特色（traits.js）：真实城市必须声明融资制度；其余条目按日本都市圈的实际情况取
  const traits = [
    { use: 'rival', star: true, icon: 'train', label: '私铁与 JR 密布',
      text: 'JR 西日本与阪急、阪神、京阪、近铁、南海、山阳、神户电铁等二十余家公司的线路已经在图上运营，地铁要和它们接驳、错开或竞争',
      why: '京阪神是日本私铁最密集的都市圈之一：大阪的私铁终端围绕梅田与难波，京都、神户与奈良各有自己的私铁走廊。' },
    { use: 'railProperty', level: 'light', label: '站城一体开发',
      why: '阪急、阪神与近铁都以铁路带动沿线住宅、商场与新城开发，车站周边是关西城市增长的主要落点。' },
    { use: 'finance', flavor: 'jp' },
  ];

  // ---------------- 剧本：阶段、事件与任务 ----------------
  // 阶段目标与历史任务都是「连接锚点 / 覆盖率 / 片区覆盖」三类可判定目标；完成时会带来沿线建成区增长。
  const stages = [[2014, '万博前夜'], [2026, '万博之后'], [2036, '存量更新']];
  const stageLast = '存量更新时期';
  const eras = [
    { id: 'os-e1', from: 2010, name: '震后与紧缩', tag: '史实',
      summary: '史实：2010 年京阪神仍受全球金融危机余波影响，2011 年东日本大地震让关西的出行与消费短期下滑；大阪府、京都府、兵库东南、奈良县与和歌山县各自核算，轨道投资谨慎。'
        + '估算：人口总量开始缓慢下降，岗位进一步向大阪站—梅田、京都站与三宫集中，郊区通勤距离偏长。',
      demand: { decayHW: 1.1, sc: 0.95 },
      corridors: [{ a: 'os_kita', b: 'os_namba', f: 1.12 }, { a: 'kb_sannomiya', b: 'kb_nada', f: 1.1 }] },
    { id: 'os-e2', from: 2014, name: '万博前夜', tag: '史实',
      summary: '史实：2014 年阿倍野 Harukas 开业，梦洲被选定为 2025 年大阪·关西万博会场，关西机场与伊丹机场的入境客流增长；2018 年大阪北部地震。'
        + '估算：大阪湾岸与天王寺—阿倍野的商务、旅游出行增长最快，万博场馆周边开始成片开发。',
      grow: { pop: { os_yumeshima: 1.2, os_namba: 1.08 }, jobs: { os_yumeshima: 1.35, os_tennoji: 1.15, os_konohana: 1.1 } },
      demand: { lz: 1.05, hub: 1.05 },
      corridors: [{ a: 'os_yumeshima', b: 'os_kita', f: 1.2 }, { a: 'os_konohana', b: 'os_namba', f: 1.1 }],
      goals: [{ id: 'os-g1', type: 'connect', months: 84, reward: 90000, title: '万博进场线',
        desc: '2025 年万博将在梦洲举办。把梦洲接到大阪站与难波，让湾岸的人工岛第一次连上轨道。',
        anchors: [anchor('梦洲', 34.6548, 135.4325, 4), anchor('大阪站', 34.7025, 135.4959, 3), anchor('难波', 34.6660, 135.5000, 3)] }] },
    { id: 'os-e3', from: 2026, name: '万博之后', tag: '模拟',
      summary: '模拟：万博会场的后续利用（综合度假村与住宅）接续开发，京都、奈良与神户的旅游通勤继续增长；此后的线路走向不要求复刻现实。'
        + '估算：大阪湾岸由会场转为居住与度假片区，京都站—宇治、神户三宫—西神走廊的客流更稳定。',
      grow: { pop: { os_yumeshima: 1.25, os_konohana: 1.12, ky_uji: 1.1, kb_nishi: 1.08 }, jobs: { os_yumeshima: 1.2, ky_uji: 1.08, kb_sannomiya: 1.05 } },
      demand: { hub: 1.05, lz: 1.05 },
      corridors: [{ a: 'os_yumeshima', b: 'os_namba', f: 1.18 }, { a: 'ky_uji', b: 'ky_shimogyo', f: 1.12 }, { a: 'kb_nishi', b: 'kb_sannomiya', f: 1.12 }],
      goals: [{ id: 'os-g2', type: 'connect', months: 72, reward: 70000, title: '宇治与京都站',
        desc: '宇治川沿岸的住宅与大学城继续增长。把宇治、伏见与京都站接到同一张网上。',
        anchors: [anchor('宇治', 34.8840, 135.8000, 4), anchor('伏见', 34.9350, 135.7600, 3), anchor('京都站', 34.9850, 135.7580, 3)] }] },
    { id: 'os-e4', from: 2036, name: '存量更新', tag: '模拟',
      summary: '模拟：京阪神人口总量进入长期下降，城市从向外扩张转向老城更新与换乘改善；新线的价值更多体现在缩短通勤与带动车站周边再开发。',
      grow: { pop: { os_kita: 1.08, ky_nakagyo: 1.06, kb_sannomiya: 1.06, os_sennan: 0.9 }, jobs: { os_kita: 1.1, os_namba: 1.08, kb_sannomiya: 1.08 } },
      demand: { decayHW: 1.15 },
      goals: [{ id: 'os-g3', type: 'regionCov', regions: ['kb_nishi', 'kb_suma'], areaName: '神户西部', target: 0.45, months: 72, reward: 70000,
        title: '神户西部的覆盖', desc: '神户市街沿六甲山脚东西展开，西神与须磨一带仍有大量步行不可达的居民。让这两片区域 45% 的人与岗位步行 15 分钟可达车站。' }] },
  ];
  const events = [
    { y: 2010, m: 4, tag: '史实', title: '2010 年的京阪神',
      desc: '大阪的御堂筋线每天挤过百万人，京都棋盘格下只有两条地铁，神户市营地铁沿六甲山脚向西延伸；奈良与和歌山还只有私铁和 JR。二十一家运营主体（JR、五家大手私铁、四家中小私铁、三家市营地铁与若干新交通）的线路已经按真实站序与线形铺在图上，换乘要按各公司的站厅与协议处理。' },
    { y: 2011, m: 3, tag: '史实', title: '东日本大地震',
      desc: '关西的供电与消费短期受影响，出游与购物明显减少。',
      fx: { demand: { sc: 0.88, sh: 0.9, lz: 0.8, months: 2, fade: 0.5 } } },
    { y: 2014, m: 11, tag: '史实', title: '阿倍野 Harukas 开业',
      desc: '高 300 米的阿倍野 Harukas 在大王寺—阿倍野一带开业，天王寺成为大阪新的商务门户。',
      fx: { grow: { region: 'os_tennoji', jobs: 1.18, pop: 1.08, years: 6 } } },
    { y: 2015, m: 10, tag: '史实', title: '梦洲选定为万博会场',
      desc: '2025 年大阪·关西万博确定在梦洲举办，大阪湾的人工岛开始新一轮开发。',
      fx: { grow: { region: 'os_yumeshima', jobs: 1.25, pop: 1.15, years: 9 } } },
    { y: 2018, m: 6, tag: '史实', title: '大阪北部地震',
      desc: '震源在大阪北部，茨木、高槻一带交通中断数日。',
      fx: { demand: { sc: 0.9, months: 2, fade: 0.5 } } },
    { y: 2025, m: 4, tag: '史实', title: '大阪·关西万博开幕',
      desc: '梦洲会场半年内接待大量游客，关西机场与大阪站—难波一带客流明显上升。',
      fx: { demand: { lz: 1.2, hub: 1.12, months: 6, fade: 1 } },
      task: { id: 'os-ev1', type: 'facShare', fac: 'os_kix', target: 0.15, months: 36, rewardMonths: 1,
        title: '万博的机场客', desc: '让经关西国际机场出行的旅客中有 15% 能坐上地铁。' } },
    { y: 2027, m: 3, tag: '史实', title: '中央新干线东京—名古屋段开业',
      desc: '新大阪以远的新干线能力提高，关西圈与中部的商务往来更密。',
      fx: { demand: { hub: 1.06, months: 6, fade: 2 } } },
    { y: 2031, m: 1, tag: '模拟', title: '梦洲后续开发',
      desc: '万博会场拆除后，梦洲转向综合度假村与居住开发，湾岸形成新的通勤目的地。',
      fx: { grow: { region: 'os_yumeshima', jobs: 1.35, pop: 1.3, years: 10 } } },
    { y: 2040, m: 1, tag: '模拟', title: '进入模拟发展阶段',
      desc: '此后的区域开放、人口与道路按模型推演，不代表真实历史。' },
  ];
  const histTasks = [
    { id: 'os1', appear: [2010, 4], deadline: [2016, 12], type: 'connect', reward: 60000, title: '御堂筋的平行线',
      desc: '大阪站—梅田—难波—天王寺是全市最挤的走廊。把大阪站、难波与天王寺接到同一条你能经营的轨道上。',
      anchors: [anchor('大阪站', 34.7025, 135.4959, 3), anchor('难波', 34.6660, 135.5000, 3), anchor('天王寺', 34.6465, 135.5136, 3)] },
    { id: 'os2', appear: [2012, 1], deadline: [2018, 12], type: 'connect', reward: 65000, title: '新大阪与京桥',
      desc: '新干线的客流在新大阪换乘客运，京桥是通往东大阪的门户。把新大阪、大阪站与京桥接起来。',
      anchors: [anchor('新大阪', 34.7335, 135.5003, 3), anchor('大阪站', 34.7025, 135.4959, 3), anchor('京桥', 34.6970, 135.5340, 3)] },
    { id: 'ky1', appear: [2011, 1], deadline: [2018, 12], type: 'connect', reward: 60000, title: '京都的南北轴',
      desc: '京都站、四条与出町柳之间每天有大量通学与通勤出行，棋盘格下的两条地铁不够用。把它们接成一条南北轴。',
      anchors: [anchor('京都站', 34.9850, 135.7580, 3), anchor('四条', 35.0050, 135.7650, 3), anchor('出町柳', 35.0460, 135.7790, 3)] },
    { id: 'kb1', appear: [2012, 1], deadline: [2020, 12], type: 'connect', reward: 60000, title: '神户的东西轴',
      desc: '神户的市街沿六甲山脚呈带状展开。把三宫、新长田与西神中央串起来，让西神新城的居民直达市中心。',
      anchors: [anchor('三宫', 34.6945, 135.1955, 3), anchor('新长田', 34.6420, 135.1700, 3), anchor('西神中央', 34.6800, 135.0100, 4)] },
    { id: 'nr1', appear: [2015, 1], deadline: [2025, 12], type: 'connect', reward: 55000, title: '奈良盆地',
      desc: '近铁已经把奈良接到大阪，盆地内部的东西往来仍靠公路。把近铁奈良、大和西大寺与生驹接起来。',
      anchors: [anchor('近铁奈良', 34.6837, 135.8270, 3), anchor('大和西大寺', 34.6840, 135.7830, 3), anchor('生驹', 34.6830, 135.7200, 3)] },
    { id: 'os3', appear: [2016, 1], deadline: [2025, 3], type: 'connect', reward: 90000, title: '万博前进场',
      desc: '2025 年万博在梦洲开幕。在此之前把梦洲、此花与大阪站接进线网，让人工岛不再只能靠巴士进出。',
      anchors: [anchor('梦洲', 34.6548, 135.4325, 4), anchor('此花', 34.6650, 135.4300, 3), anchor('大阪站', 34.7025, 135.4959, 3)] },
    { id: 'wk1', appear: [2018, 1], deadline: [2030, 12], type: 'connect', reward: 55000, title: '和歌山北上',
      desc: '南海与 JR 已经通到和歌山市，县北的岩出与桥本之间仍缺一条横向联系。把和歌山市、岩出与桥本接起来。',
      anchors: [anchor('和歌山市', 34.2320, 135.1910, 3), anchor('岩出', 34.2600, 135.3100, 4), anchor('桥本', 34.3100, 135.6100, 4)] },
    { id: 'ky2', appear: [2018, 1], deadline: [2028, 12], type: 'connect', reward: 60000, title: '宇治川沿线',
      desc: '宇治川沿岸的住宅与大学城增长，伏见到京都站的通勤越来越拥挤。把宇治、伏见与京都站接起来。',
      anchors: [anchor('宇治', 34.8840, 135.8000, 4), anchor('伏见', 34.9350, 135.7600, 3), anchor('京都站', 34.9850, 135.7580, 3)] },
    { id: 'os4', appear: [2019, 1], deadline: [2029, 12], type: 'connect', reward: 70000, title: '关西机场进城',
      desc: '关西机场在海湾对岸，进市中心要绕行。把关西机场、泉佐野与难波接到同一张网上。',
      anchors: [anchor('关西机场', 34.4340, 135.2320, 4), anchor('泉佐野', 34.4200, 135.3200, 3), anchor('难波', 34.6660, 135.5000, 4)] },
    { id: 'kb2', appear: [2022, 1], deadline: [2032, 12], type: 'connect', reward: 60000, title: '阪神间的另一条',
      desc: '尼崎—三宫—明石之间阪神与 JR 平行线已经很挤。把尼崎、三宫与明石接到你能经营的轨道上。',
      anchors: [anchor('尼崎', 34.7330, 135.4060, 3), anchor('三宫', 34.6945, 135.1955, 3), anchor('明石', 34.6550, 134.9970, 4)] },
    { id: 'os5', appear: [2021, 1], deadline: [2032, 12], type: 'coverage', target: 0.32, reward: 70000,
      title: '三成二人口可达', desc: '2032 年底前，步行 15 分钟可到达车站的人口不低于全图城镇人口的 32%。五城分散，只靠大阪的一两条线做不到。' },
    { id: 'os6', appear: [2031, 1], deadline: [2044, 12], type: 'coverage', target: 0.45, reward: 85000,
      title: '四成五人口可达', desc: '存量更新时期，步行 15 分钟可到达车站的人口不低于全图城镇人口的 45%。' },
  ];
  const dynTasks = [
    { id: 'osd1', from: [2028, 1], to: [2038, 12], type: 'connect', months: 48, reward: 32000, title: '梦洲的居住区',
      desc: '万博之后的梦洲转向居住与度假。把梦洲、此花与梅田接进线网。',
      anchors: [anchor('梦洲', 34.6548, 135.4325, 4), anchor('此花', 34.6650, 135.4300, 3), anchor('梅田', 34.7025, 135.4959, 3)] },
    { id: 'kbd1', from: [2025, 1], to: [2035, 12], type: 'connect', months: 48, reward: 30000, title: '神户北区的通勤',
      desc: '北区住宅与宝塚的大学、商业之间往来增多。把神户北区、三宫与宝塚接起来。',
      anchors: [anchor('神户北区', 34.7600, 135.1500, 4), anchor('三宫', 34.6945, 135.1955, 3), anchor('宝塚', 34.7900, 135.3900, 4)] },
    { id: 'nrd1', from: [2030, 1], to: [2040, 12], type: 'connect', months: 48, reward: 30000, title: '奈良南部的就学',
      desc: '橿原与五条之间的学生与老人出行距离长。把橿原神宫前、樱井与五条接起来。',
      anchors: [anchor('橿原神宫前', 34.5100, 135.7900, 4), anchor('樱井', 34.5100, 135.8400, 4), anchor('五条', 34.3500, 135.6900, 4)] },
  ];
  const scenarios = [
    { id: 'os-sc1', theme: '京阪神：万博会场', title: '把梦洲接进线网', type: 'budgetConnect', from: [2015, 1], to: [2030, 12], months: 84, rewardMonths: 4, budgetX: 1.25,
      anchors: [['梦洲', 4], ['大阪站', 3], ['难波', 3]],
      desc: '2025 年万博在梦洲举办。大阪湾的人工岛只有公路进出，用有限预算在开幕前把它接到大阪站与难波。',
      tips: ['先连梦洲与此花，再向大阪站延伸', '湾岸的车站周边会带来大片新增建成区', '万博之后这里会变成居住与度假区，别只修临时线'] },
    { id: 'os-sc2', theme: '京阪神：多中心', title: '京都北部的覆盖', type: 'regionCov', from: [2018, 1], to: [2035, 12], months: 72, rewardMonths: 3,
      regions: ['ky_kamigyo', 'ky_sakyo', 'ky_kitayama'], areaName: '京都北部', target: 0.5,
      desc: '京都北部被山地与右京的丘陵夹住，地铁只有南北两条。让上京、左京与北山一半的居民步行就能到车站。',
      tips: ['先沿北大路—出町柳一带设站', '山地边缘用高架比地下便宜', '和乌丸线换乘比另修一条平行线更省'] },
  ];
  const briefing = {
    lead: '2010 年的京阪神已经有一张极其密集的私铁与 JR 网：阪急、阪神、京阪、近铁、南海、山阳和三市的地铁都在运营。你接手的是其中二十一家公司；五座城市各自出钱、各自核算。真实的同站换乘按公司协议处理，要出闸的留下两座站，能直通运转的共用一座站。',
    modes: [
      ['train', '既有铁路', '98 条线、1100 余座车站按真实走向与站序在图上，分属二十一家运营主体。跨公司换乘按四档协议计算时间代价：直通运转 0 分钟、出站换乘 8 分钟；要出闸走一段的公司对是两座不同的车站。'],
      ['coin', '五城分账', '大阪府、京都府、神户（兵库东南）、奈良县、和歌山县北部各自核算：建设、运营、票款、补贴与融资分开记账。'],
      ['map', '真实地理', '路网、水系、绿地与市街密度来自 OpenStreetMap；地名与站名统一用中文。'],
      ['road', '目标', '在私铁与 JR 之间找出地铁真正该去的地方：万博会场、关西机场、神户西神、宇治川、奈良盆地与和歌山都在等待接入。'],
    ],
  };
  const dataNote = [
    ['真实地理与铁路', 'hist', '海岸线、道路、水系、公园与林地、地名来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL），为现代数据，按 250 m 网格投影；地名与站名统一为中文。铁路不是底图纹理：98 条营业线的站序取自各线的 route 关系停车点顺序，站间线形在该线自己的轨道 way 上寻路得到，全部以运营主体的身份进线网。'],
    ['史实参考', 'hist', '2010 年二十一家运营主体的线路、走向与站序、真实同站换乘与直通运转关系、机场与主要枢纽位置、万博会场、阿倍野 Harukas、关西机场与大阪北部地震的年份。'],
    ['估算', 'est', '2010 年的人口与岗位分布、五城财政规模与拨款、人口曲线、出行率、时间价值、造价、票价与运营费用（日元）。'],
    ['模拟', 'sim', '2014 年之后的发展、居民出行选择、道路拥堵、客流与财政结果。2026 年之后的任务与区域开放不要求复刻真实线路走向，只按现实需求设定目标。'],
    ['', '', '模拟结果不得作为真实京阪神交通规划预测。'],
  ];

  const data = {
    traits: traits,
    multiCity: multiCity,
    city: '京阪神',                 // 存档默认名与载入提示用；缺了会显示成「经营挑战 · undefined 2010」
    saveName: '京阪神 2010',
    stages: stages, stageLast: stageLast,
    eras: eras,
    events: events,
    histTasks: histTasks,
    dynTasks: dynTasks,
    taskNote: '历史主题任务参考京阪神 2010 年之后的实际发展需求（万博会场、关西机场、京都南北轴、神户东西轴、奈良盆地、和歌山北上与覆盖率），不要求按真实线路走向建设，只需满足目标描述。',
    scenarios: scenarios,
    briefing: briefing,
    dataNote: dataNote,
    // 既有私铁与 JR 已作为可经营的线路进入线网，不另计背景交通；bg 只用于声明「rival」特色的展示口径。
    bg: { name: '既有私铁与 JR（由二十一家公司经营）', share: [[2010, 0]], speed: [[2010, 30]], wait: [[2010, 8]], fare: [[2010, 150]] },
    lineColorsNice: ['#e5171f', '#522886', '#0078ba', '#019a66', '#e44d93', '#814721', '#a9cc51', '#ee7b1a', '#00a040', '#00a0e9'],
    // ---------------- 既有铁路（2010 年 4 月） ----------------
    // 21 家运营主体：JR 西日本与大阪/神户/京都三家市营地下铁是「既有铁路」（公共主体，不可撤销）；
    // 其余 17 家私铁是真正的私营公司（自有资本金、可规划新线、可被收购国有化）。线路与站序见 data_os_lines.js。
    // 换乘按现实：真实同站换乘的两家写同一个站名（大阪难波 阪神/近铁、天神桥筋六丁目 地铁/阪急、京都 JR/近铁/地铁），
    // 合成一座车站；现实里要出闸走一段的（梅田/大阪、三宫/三之宫、难波 南海/地铁）留成两座车站，引擎按步行距离算换乘。
    // coTier：公司对协议四档（0 直通运转、1 一票换乘、2 出站换乘、3 不互通），没写的按 coRule.xfer = 2（出站）。
    // 现实里京阪神是「改札を出る」换乘为主，只有真的相互直通运转的公司对才是 0 分钟。
    initialNetwork: {
      year: 2010,
      note: '2010 年 4 月的京阪神既有线网',
      compact: true,
      compactNote: (CM.OS_COMPANIES || []).length + ' 家运营主体（' + (CM.OS_COMPANIES || []).filter(function (c) { return c.kind === 'existing'; }).length + ' 家既有铁路 + ' + (CM.OS_COMPANIES || []).filter(function (c) { return c.kind === 'private'; }).length + ' 家私营铁路）、' + (CM.OS_LINES || []).length + ' 条线按真实站序与线形铺在图上',
      companies: (CM.OS_COMPANIES || []),
      coRule: { xfer: 2, subRate: 0.2 },          // 日本各家公司闸机分开：默认出站换乘；运营补贴只补缺口的两成
      coTier: (CM.OS_CO_TIER || []),              // 逐对设定的直通运转
      lines: (CM.OS_LINES || []),
    },
    regions: regions,
    defaultRegion: { id: 'outer', name: '市郊与山地', open: 2010, plan: 'res' },
    rural: { pop: 900, jobs: 180 },
    // 片区用地构成（生成时按此比例铺用地）
    plans: {
      oldmix: { RES: 0.5, MIX: 0.35, COM: 0.1, INST: 0.05 },
      cbd: { COM: 0.7, MIX: 0.2, RES: 0.1 },
      mix: { RES: 0.45, MIX: 0.25, COM: 0.1, INST: 0.12, IND: 0.08 },
      res: { RES: 0.7, MIX: 0.15, COM: 0.05, INST: 0.05, IND: 0.05 },
      resind: { RES: 0.45, IND: 0.35, MIX: 0.1, COM: 0.05, INST: 0.05 },
      port: { IND: 0.45, RES: 0.35, MIX: 0.15, COM: 0.05 },
      ind: { IND: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      campus: { INST: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      expo: { COM: 0.45, MIX: 0.25, RES: 0.3 },
      newtown: { RES: 0.45, MIX: 0.3, COM: 0.2, INST: 0.05 },
    },
    centers: (CM.OS_CENTERS || []).map(function (r) { return { x: r[0], y: r[1], pop: r[2], jobs: r[3], r: r[4] }; }),
    landmarks: landmarks,
    facilities: facilities,
    // 2020 年之后东京口径的填海不再补充；京阪神的填海（住之江、南港、六甲人工岛、关西机场）已在 2010 年前完成
    places: (G.places || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; }),
    riverName: '淀川',
    seaName: '大阪湾',
    stationNameCorrections: {},
  };

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'os', name: '京阪神', title: '京阪神 · 2010',
    sub: '真实地理 · 2010 年起 · 日元 · 五城分账',
    desc: '从 2010 年的京阪神开始：大阪、京都、神户、奈良、和歌山五座城市共用一张线网、各自独立核算。'
      + '大阪的环状市街、京都的棋盘格、神户的东西带状走廊、奈良与和歌山的盆地与平原都来自真实地理，'
      + '你要在既有的私铁与 JR 之间找出地铁该走的位置。',
    facts: [['范围', '96 km × 111 km'], ['起始', '2010 年'], ['人口', '约 1550 万'], ['货币', '日元'], ['城市', '大阪·京都·神户·奈良·和歌山'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1,
    scenario: 'os-2010',
    region: '日本', tagline: '五城分账，在私铁与 JR 之间找位置', difficulty: 4,
    tags: ['五城分账', '私铁密布', '既有地铁'],
    intro: '2010 年的京阪神是日本第二大都市圈：大阪的御堂筋地下每天挤过百万人，京都的棋盘格下面只有两条地铁，'
      + '神户的市营地铁沿着六甲山脚往西延伸，奈良与和歌山还只有私铁和 JR。'
      + '五座城市各自出钱、各自核算，你要在已经密布私铁与 JR 的走廊里，找出地铁真正该去的地方。',
    features: [
      ['coin', '五城分账', '大阪府、京都府、神户（兵库东南）、奈良县、和歌山县北部各自独立核算：建设、运营、票款、补贴、融资分开记账'],
      ['train', '私铁与 JR 已在图上', 'JR 西日本、阪急、阪神、京阪、近铁、南海、山阳、神户电铁、阪堺、京福、叡山等二十余家公司的线路按真实站序与线形铺在图上；真实同站换乘共用车站，跨公司按协议换乘'],
      ['map', '真实市街形态', '路网、水系、绿地与市街密度来自 OpenStreetMap，大阪环状市街与京都棋盘格都是真实的'],
    ],
    highlights: [[2011, '东日本大地震，客流短期下滑'], [2018, '大阪北部地震'], [2025, '大阪·关西万博'], [2027, '中央新干线东京—名古屋段开业，关西圈联动加强']],
    geo: G, data: data,
    econ: { devOffset: 20, money: 1 },
    cfg: {
      W: 384, H: 444, START: { y: 2010, m: 4, d: 1, minute: 360 },
      systems: Object.assign({}, CM.CFG.systems, {
        list: ['metro', 'mono', 'lrt', 'tram', 'bus'],
        def: 'metro',
        mono: { name: '跨座式单轨', short: '单轨', tip: '高架跨座式单轨（大阪单轨）：只能建高架或地下，爬坡与小半径过弯能力强，最长 8 节、每节约 150 人，最高 80 km/h', from: 1990, types: ['elevated', 'underground'], carsBySize: { S: 4, M: 6, L: 8, XL: 8 }, carCap: 150, vmaxK: 0.85, dwell: 30, maxKmh: 80, track: { elevated: 0.6, underground: 0.9 }, station: { elevated: 0.55, underground: 0.9 }, stationOps: 0.7, minRK: 0.5, maxGrade: 0.06 },
        lrt: { name: '新交通', short: '新交通', tip: '全自动胶轮导轨新交通（南港港城线、神户港岛线/六甲岛线）：可走高架/地面/地下，造价与运营费低，最长 6 节、每节约 100 人，最高 70 km/h', from: 1981, types: ['elevated', 'surface', 'underground'], carsBySize: { S: 4, M: 4, L: 6, XL: 6 }, carCap: 100, vmaxK: 0.8, dwell: 22, maxKmh: 70, track: { elevated: 0.55, surface: 0.5, underground: 0.85 }, station: { elevated: 0.45, surface: 0.4, underground: 0.85 }, stationOps: 0.45, minRK: 0.35, maxGrade: 0.06 },
      }),
      workWeek: { sat: [[2010, 0.08]], school: [[2010, 0]] },
      growth: Object.assign({}, CM.CFG.growth, {
        popCurve: [[2010, 15.5e6], [2015, 15.4e6], [2020, 15.3e6], [2025, 15.1e6], [2030, 14.9e6], [2040, 14.3e6], [2060, 13.3e6], [2300, 12.4e6]],
        histEnd: 2010,
        jobsRatio: [[2010, 0.505], [2020, 0.512], [2040, 0.498]],
      }),
      money: { code: 'JPY', unit: '日元', wan: '万日元', yi: '亿日元', sym: '¥' },
      econBase: 2010,
      cost: Object.assign({}, CM.CFG.cost, {
        trackPerKm: { underground: 100000, surface: 20000, elevated: 40000 },
        riverPerKm: { underground: 70000, surface: 50000, elevated: 50000 },
        hillPerKm: 30000, protectedPerKm: 20000,
        station: { underground: { S: 50000, M: 80000, L: 130000 }, elevated: { S: 26000, M: 42000, L: 65000 }, surface: { S: 16000, M: 26000, L: 40000 } },
        demolishPerCell: 100000,
        inflation: INF,
      }),
      // 2010 年日本私铁/地铁的运营成本按模型车队规模标定：车公里成本取 0.0012 万日元/车厢公里，避免既有 42 线开局即巨额亏损。
      ops: Object.assign({}, CM.CFG.ops, { carKmCost: 0.0012, stationDaily: { S: 2.5, M: 4, L: 7 }, inflation: INF }),
      // 2010 年关西私铁/地铁起步票价约 180 日元（ICOCA 按里程计价，这里用一票制近似）。
      fareDefault: { mode: 'flat', flat: 180 }, fareRange: { min: 0, max: 1000, step: 10, scale: true },
      // 时间价值按日元口径标定（默认 CFG.choice.vot 是人民币元/小时，直接用在日元图上会把 180 日元票折成 8 小时，客流归零）
      choice: Object.assign({}, CM.CFG.choice, { vot: [[2010, 3000], [2020, 3600], [2030, 4300], [2050, 6200]] }),
      economy: Object.assign({}, CM.CFG.economy, {
        startFunds: 1005000, grantBase: [[2010, 320000], [2020, 350000], [2040, 390000], [2060, 420000]],
        debtLimit: -1500000, rewardScale: 3.3,
        bonds: { local: { rate: [[2010, 0.012], [2016, 0.005], [2030, 0.008], [2050, 0.01]], quotaMonths: 6, capMonths: 30 }, ct: { spread: 0.012, quotaMonths: 4, capMonths: 18 }, term6: 0.003 },
      }),
      macro: {
        area: '地图范围（大阪府、京都府南部、兵库县东南、奈良县北部、和歌山县北部）', region: '日本',
        gdp0: 17000000, revRatio: [[2010, 0.17], [2030, 0.18]], revElastic: 1.4,
        prod: [[2010, 0.006], [2015, 0.005], [2020, 0.004], [2030, 0.0035], [2050, 0.003]],
        infl: 'jp', longRun: { infl: 0.01 }, histEnd: 2010, ref: 'jp',
        struct: { trade: 0.45, fin: 0.6, ind: 0.65, tour: 0.45, prop: 0.7 },
        events: [
          { id: 'gfc2008', y: 2010, m: 1, scale: 0.9, desc: '全球金融危机的余波仍在，出口与生产恢复缓慢。' },
          { id: 'quake2011', y: 2011, m: 3, fx: { demand: { sh: 0.9, lz: 0.78, months: 2, fade: 0.5 } } },
          { id: 'covid2020', y: 2020, m: 1, scale: 1.5, fx: { demand: { sc: 0.7, sh: 0.85, lz: 0.65, hub: 0.4, months: 3, fade: 1 } } },
        ],
      },
    },
    cam: { cx: 186, cy: 202, zoom: 13 },
  });
})(window.CM);
