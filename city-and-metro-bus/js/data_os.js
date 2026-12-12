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
    { use: 'finance', flavor: 'jp' },
  ];
;

  const data = {
    traits: traits,
    multiCity: multiCity,
    // ---------------- 既有铁路（2010 年 4 月） ----------------
    // 10 家运营主体，线路与站序见 data_os_lines.js（真实走向、真实站名）。
    // 换乘按现实：真实同站换乘的两家写同一个站名（大阪难波 阪神/近铁、天神桥筋六丁目 地铁/阪急、京都 JR/近铁/地铁），
    // 合成一座车站；现实里要出闸走一段的（梅田/大阪、三宫/三之宫、难波 南海/地铁）留成两座车站，引擎按步行距离算换乘。
    // coTier：公司对协议四档（0 直通运转、1 一票换乘、2 出站换乘、3 不互通），没写的按 coRule.xfer = 2（出站）。
    // 现实里京阪神是「改札を出る」换乘为主，只有真的相互直通运转的公司对才是 0 分钟。
    initialNetwork: {
      year: 2010,
      note: '2010 年 4 月的京阪神既有线网（JR 西日本、9 家私铁与三市地铁）',
      companies: [
        { key: 'osakametro', name: '大阪市高速电气轨道', color: '#e5171f' },
        { key: 'kobecity', name: '神户市交通局', color: '#00a040' },
        { key: 'kyotocity', name: '京都市交通局', color: '#00a0e9' },
        { key: 'hankyu', name: '阪急电铁', color: '#8b1e41' },
        { key: 'hanshin', name: '阪神电气铁道', color: '#0a2f6b' },
        { key: 'keihan', name: '京阪电气铁道', color: '#009944' },
        { key: 'kintetsu', name: '近畿日本铁道', color: '#c8102e' },
        { key: 'nankai', name: '南海电气铁道', color: '#0f7a3d' },
        { key: 'sanyo', name: '山阳电气铁道', color: '#b21e2b' },
        { key: 'jrwest', name: 'JR 西日本', color: '#0072bc' },
      ],
      coRule: { xfer: 2 },
      coTier: [
        // 直通运转（列车互相开进，不用下车）
        ['hankyu', 'osakametro', 0],      // 阪急千里线 ⇄ 堺筋线（天神桥筋六丁目）
        ['kintetsu', 'osakametro', 0],    // 近铁京阪奈线 ⇄ 中央线（长田）
        ['kintetsu', 'kyotocity', 0],     // 近铁京都线 ⇄ 乌丸线（京都、竹田）
        ['keihan', 'kyotocity', 0],       // 京阪鸭东线/京津线 ⇄ 东西线（三条京阪、御陵）
        ['hanshin', 'kintetsu', 0],       // 阪神难波线 ⇄ 近铁奈良线（大阪难波）
        ['hanshin', 'sanyo', 0],          // 阪神 ⇄ 山阳（直通特急，神户三宫—山阳明石）
        ['hankyu', 'sanyo', 0],           // 阪急 ⇄ 山阳（直通特急）
        ['kobecity', 'sanyo', 0],         // 神户市营西神·山手线 ⇄ 山阳（板宿、新长田）
      ],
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
    // 历史任务与动态任务：待补（先给空表，任务页不会崩）
    histTasks: [],
    dynTasks: [],
    centers: (CM.OS_CENTERS || []).map(function (r) { return { x: r[0], y: r[1], pop: r[2], jobs: r[3], r: r[4] }; }),
    landmarks: landmarks,
    facilities: facilities,
    // 2020 年之后东京口径的填海不再补充；京阪神的填海（住之江、南港、六甲人工岛、关西机场）已在 2010 年前完成
    places: (G.places || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; }),
    stationNameCorrections: {},
  };

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'os', name: '京阪神', title: '京阪神 · 2010',
    sub: '真实地理 · 2010 年起 · 日元 · 五城分账',
    desc: '从 2010 年的京阪神开始：大阪、京都、神户、奈良、和歌山五座城市共用一张线网、各自独立核算。'
      + '大阪的环状市街、京都的棋盘格、神户的东西带状走廊、奈良与和歌山的盆地与平原都来自真实地理，'
      + '你要在既有的私铁与 JR 之间找出地铁该走的位置。',
    facts: [['范围', '96 km × 111 km'], ['起始', '2010 年'], ['人口', '约 1540 万'], ['货币', '日元'], ['城市', '大阪·京都·神户·奈良·和歌山'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1,
    scenario: 'os-2010',
    region: '日本', tagline: '五城分账，在私铁与 JR 之间找位置', difficulty: 4,
    tags: ['五城分账', '私铁密布', '既有地铁'],
    intro: '2010 年的京阪神是日本第二大都市圈：大阪的御堂筋地下每天挤过百万人，京都的棋盘格下面只有两条地铁，'
      + '神户的市营地铁沿着六甲山脚往西延伸，奈良与和歌山还只有私铁和 JR。'
      + '五座城市各自出钱、各自核算，你要在已经密布私铁与 JR 的走廊里，找出地铁真正该去的地方。',
    features: [
      ['coin', '五城分账', '大阪府、京都府、神户（兵库东南）、奈良县、和歌山县北部各自独立核算：建设、运营、票款、补贴、融资分开记账'],
      ['train', '私铁与 JR 已在图上', '阪急、阪神、京阪、近铁、南海、山阳、阪堺等私铁与 JR 的线路按现实走向铺在图上，地铁要和它们接驳'],
      ['map', '真实市街形态', '路网、水系、绿地与市街密度来自 OpenStreetMap，大阪环状市街与京都棋盘格都是真实的'],
    ],
    highlights: [[2011, '东日本大地震，客流短期下滑'], [2018, '大阪北部地震'], [2025, '大阪·关西万博'], [2027, 'リニア中央新干线（东京—名古屋）开业，关西圈联动加强']],
    geo: G, data: data,
    econ: { devOffset: 20, money: 1 },
    cfg: {
      W: 384, H: 444, START: { y: 2010, m: 4, d: 1, minute: 360 },
      workWeek: { sat: [[2010, 0.08]], school: [[2010, 0]] },
      growth: Object.assign({}, CM.CFG.growth, {
        popCurve: [[2010, 15.5e6], [2015, 15.4e6], [2020, 15.3e6], [2025, 15.1e6], [2030, 14.9e6], [2040, 14.3e6], [2060, 13.3e6], [2300, 12.4e6]],
        histEnd: 2010,
        jobsRatio: [[2010, 0.505], [2020, 0.512], [2040, 0.498]],
      }),
      money: { code: 'JPY', unit: '日元', wan: '万日元', yi: '亿日元', sym: '¥' },
      econBase: 1950,
      cost: Object.assign({}, CM.CFG.cost, {
        trackPerKm: { underground: 100000, surface: 20000, elevated: 40000 },
        riverPerKm: { underground: 70000, surface: 50000, elevated: 50000 },
        hillPerKm: 30000, protectedPerKm: 20000,
        station: { underground: { S: 50000, M: 80000, L: 130000 }, elevated: { S: 26000, M: 42000, L: 65000 }, surface: { S: 16000, M: 26000, L: 40000 } },
        demolishPerCell: 100000,
        inflation: INF,
      }),
      ops: Object.assign({}, CM.CFG.ops, { carKmCost: 0.004, stationDaily: { S: 2.5, M: 4, L: 7 }, inflation: INF }),
      fareDefault: { mode: 'flat', flat: 20 }, fareRange: { min: 0, max: 600, step: 10, scale: true },
      economy: Object.assign({}, CM.CFG.economy, {
        startFunds: 1005000, grantBase: [[2010, 1030000], [2020, 1080000], [2040, 1150000], [2060, 1200000]],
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
