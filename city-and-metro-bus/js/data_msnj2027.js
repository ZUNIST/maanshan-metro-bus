'use strict';
// 南京-马鞍山双城全域 · 2027 剧本（既有线网版）。派生自 data_msnj.js 的 2000 剧本：
// 同一份 OSM 地理、双城分账、片区与地名，只替换年代、开局线网、经济口径、事件与简介。
//
// 与 2000 剧本的差别（按用户 2026-12-19 确认）：
//   1. 2027 年开局：南京地铁全网 + S2 宁马线 + 宁滁/宁安/巢马城际，全部作为既有线路铺在图上。
//   2. 运营主体分三类：南京地铁集团（既有铁路）、宁马轨道（私铁）、国铁城际铁道（私铁制式的国铁既有线）。
//      线路真实站序与线形来自 OSM（data_nj_lines.js，© OpenStreetMap 贡献者 ODbL）。
//   3. 建成区按 2027 成熟状态：所有可建设片区开局即开放。
// 真实性：线路站序、线形、运营主体为史实/OSM 数据；2027 人口、造价、票价与拨款为估算；2028 年后为模拟。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null;
  for (const m of CM.MAP_LIST) if (m.id === 'msnj') base = m;
  if (!base) return;
  if (!CM.NJ_LINES || !CM.NJ_LINES.length) return;   // data_nj_lines.js 必须先加载

  const U = CM.U;
  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };
  const d = cp(base.data);
  if (d.taskNote) d.taskNote = '三城历史与动态任务分别归属南京、马鞍山与滁州账户；宁马、宁滁跨市走廊可一条线直通两城。';
  const Y0 = 2027;
  const G = base.geo, P = G.proj;
  const llW = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };

  // ---------- 一、2027 建成区：所有可建设片区开局即开放 ----------
  for (const rg of d.regions) {
    if (rg.open != null && rg.open > Y0 && !rg.passOnly) rg.open = Y0;
  }

  // ---------- 一·补：滁州 6 区县改为可建设片区（原 border_cz 是 passOnly，不可设站） ----------
  // 路网已用 geo_cz 的对应部分替换进 geo_msnj（tools/merge-cz-into-msnj.mjs）；
  // 这里把行政区划改为可建设，归南京账户（南京都市圈），补片区归属与大区标注。
  d.regions = (d.regions || []).filter(function (r) { return r.id !== 'border_cz'; });
  const CZ_DIST = [
    ['cz_ly', '滁州·琅琊', '琅琊区', '琅琊', 'mix'],
    ['cz_nq', '滁州·南谯', '南谯区', '南谯', 'res'],
    ['cz_la', '滁州·来安', '来安县', '来安', 'res'],
    ['cz_qj', '滁州·全椒', '全椒县', '全椒', 'res'],
    ['cz_tc', '滁州·天长', '天长市', '天长', 'res'],
    ['cz_mg', '滁州·明光', '明光市', '明光', 'res'],
  ];
  for (const [id, name, dist, key, plan] of CZ_DIST) {
    d.regions.push({ id: id, name: name, district: [dist], open: 2000, plan: plan, account: 'cz' });
  }
  d.districtOf = Object.assign({}, d.districtOf || {}, { cz_ly: '琅琊', cz_nq: '南谯', cz_la: '来安', cz_qj: '全椒', cz_tc: '天长', cz_mg: '明光' });
  d.districtTier = (d.districtTier || []).slice();
  for (const key of ['琅琊', '南谯', '来安', '全椒', '天长', '明光']) if (d.districtTier.indexOf(key) < 0) d.districtTier.push(key);
  d.districtLabels = (d.districtLabels || []).concat([
    ['琅琊', ['琅琊区']], ['南谯', ['南谯区']], ['来安', ['来安县']],
    ['全椒', ['全椒县']], ['天长', ['天长市']], ['明光', ['明光市']],
  ]);

  // 滁州建成区人口/就业中心：取自 data_cz 的中心表（经纬度），按 msnj 图量级约 0.3 折算，只保留落在图幅内的。
  const CZ_CENTERS = [
    [32.3060, 118.3120, 120000, 80000, 1.2],   // 琅琊老城
    [32.2452, 118.3291, 80000, 48000, 1.1],    // 南谯新城
    [32.1997, 118.3217, 36000, 22000, 1.0],    // 高铁新城
    [32.3400, 118.2900, 55000, 50000, 1.1],    // 城北经开
    [32.2001, 118.4263, 30000, 18000, 1.0],    // 乌衣
    [32.4542, 118.4311, 72000, 42000, 1.2],    // 来安
    [32.0727, 118.2737, 76000, 44000, 1.2],    // 全椒
    [32.2253, 118.5888, 9000, 7000, 0.8],      // 汊河
    [32.4270, 118.2544, 4000, 3000, 0.7],      // 沙河
    [32.5061, 118.2130, 3000, 2000, 0.7],      // 张八岭
    [32.3265, 118.4712, 3500, 2500, 0.7],      // 水口
    [32.4609, 118.5735, 3000, 2000, 0.7],      // 施官
    [32.5766, 118.1194, 2500, 1800, 0.7],      // 三界
    [32.5600, 118.1600, 3000, 2200, 0.7],      // 珠龙
    [32.4800, 118.1000, 2500, 1800, 0.7],      // 施集
    [32.3816, 117.9250, 3000, 2000, 0.7],      // 藕塘
    [32.5226, 117.9326, 3500, 2500, 0.7],      // 池河
    [32.0202, 117.9418, 3500, 2500, 0.7],      // 大墅
    [31.9080, 117.9685, 3000, 2000, 0.7],      // 古河
    [32.6035, 119.1701, 8000, 9000, 0.7],      // 秦栏
    [32.6098, 119.0151, 3000, 3000, 0.7],      // 冶山
  ];
  for (const c of CZ_CENTERS) {
    const q = llW(c[0], c[1]);
    if (q[0] < 2 || q[0] > 538 || q[1] < 2 || q[1] > 628) continue;
    d.centers.push({ x: q[0], y: q[1], pop: Math.round(c[2] * 0.3), jobs: Math.round(c[3] * 0.3), r: c[4] });
  }

  // ---------- 二、开局既有线网：26 条线 / 5 家运营主体 ----------
  // companies/lines/coTier 均来自 data_nj_lines.js（OSM 真实站序与线形）。
  d.initialNetwork = {
    year: Y0,
    note: '2027 年宁马双城既有线网（南京地铁 + 宁马线 + 城际国铁）',
    compact: true,
    compactNote: (CM.NJ_COMPANIES || []).length + ' 家运营主体、' + CM.NJ_LINES.length + ' 条既有线路（南京地铁 14 线、宁马线、宁芜铁路、宁滁线、南京公交 2 条有轨电车、宁安/巢马/沪宁城际/沪宁沿江/宁杭/宁启/宁合 7 条国铁城际）',
    companies: (CM.NJ_COMPANIES || []),
    coRule: { xfer: 1, subRate: 0.2 },
    coTier: (CM.NJ_CO_TIER || []),
    lines: (CM.NJ_LINES || []),
  };

  // 城市特色：2027 年开局时，2000 年代的桥隧/钢铁去产能等历史机制已成背景，只保留仍在发挥作用的。
  const tr = d.traits || [];
  d.traits = [];
  for (const t of tr) {
    // 判定/发生日期早于 2027 开局的机制全部剔除，避免验证器报「不在模拟范围内」
    if (t.use === 'foresight' || t.use === 'disaster' || t.use === 'transition') continue;
    if (t.use === 'megaEvent' && !t.existing) continue;   // 2014 青奥会（主办权 2010）
    d.traits.push(t);
  }
  d.traits.push({ use: 'railright', icon: 'train', label: '城际铁路经营权',
    text: '国铁城际铁道（宁安、巢马、沪宁城际、沪宁沿江、宁杭、宁启、宁合）以私铁制式的公司运营既有线；宁芜铁路紫金山—塔桥段由宁马城际轨道公司运营',
    why: '宁安 2015 年通车、巢马 2026 年底通车、沪宁沿江/宁杭/宁启/宁合等既有国铁，以及 2026 年移交的宁芜铁路市区段，均由独立公司运营既有线。私铁公司有独立资本金，政府模式下需切换到该公司规划或收购后才能延长。' });

  // ---------- 三、经济口径：2027 年 ----------
  d.hsrYear = 2015;
  d.stages = [[2005, '宁马起步'], [2011, '高铁与跨江'], [2016, '同城化加速'], [2026, '同城轨交成网']];
  d.stageLast = '宁马都市圈成熟期';
  const bump = function (pairs, f) { return pairs.map(function (p) { return [p[0], p[1] * f]; }); };
  for (const c of d.centers) { c.pop = c.pop * 1.35; c.jobs = c.jobs * 1.35; }

  // 三城财政：南京 / 马鞍山沿用母图口径（2027 各 ×1.2 资金、×1.25 拨款），滁州按自身规模独立建账（资金介于宁马之间、拨款按马鞍山 1.15 倍）
  const dual = d.dualCity || {};
  const dcFunds = dual.funds || {}, dcGrants = dual.grants || {}, dcDebt = dual.debtLimit || {};
  const CZ_FUNDS0 = 240000, CZ_DEBT = -150000;
  const czGrant0 = (dcGrants.ms || []).map(function (q) { return [q[0], Math.round(q[1] * 1.15)]; });
  const multiFunds = { nj: Math.round((dcFunds.nj || 0) * 1.2), ms: Math.round((dcFunds.ms || 0) * 1.2), cz: Math.round(CZ_FUNDS0 * 1.2) };
  const multiDebt = { nj: dcDebt.nj || 0, ms: dcDebt.ms || 0, cz: CZ_DEBT };
  const multiGrants = { nj: bump(dcGrants.nj || [], 1.25), ms: bump(dcGrants.ms || [], 1.25), cz: bump(czGrant0, 1.25) };
  const gYears = multiGrants.nj.map(function (q) { return q[0]; });
  const grantBase = gYears.map(function (y, i) { return [y, Math.round(multiGrants.nj[i][1] + multiGrants.ms[i][1] + multiGrants.cz[i][1])]; });
  d.multiCity = {
    ids: ['nj', 'ms', 'cz'],
    names: { nj: '南京', ms: '马鞍山', cz: '滁州' },
    tab: '宁马滁账户',
    funds: multiFunds,
    grants: multiGrants,
    debtLimit: multiDebt,
  };
  d.dualCity = Object.assign({}, d.dualCity, { tab: '宁马滁账户' });

  // 建成区按现实规模放大：各发展中心的影响半径按片区/账户缩放（南京约 910 km²、滁州约 318 km²，句容保持原状）
  d.urbanR = {
    def: 1,
    nj: 1.19,
    ms: 1.45,
    cz: 2.1,
    regions: { jurong_core: 1, jurong_outer: 1 },
  };
  // 市界标注：宁马 + 宁滁（+ 滁马）按双城市界样式绘制
  d.cityBoundary = [['nj', 'ms'], ['nj', 'cz'], ['ms', 'cz']];

  // ---------- 四、事件与任务 ----------
  d.events = (d.events || []).filter(e => !e.y || e.y <= Y0);
  d.events.push(
    { y: 2027, m: 1, tag: '史实', title: '2027 年的宁马双城', desc: '南京地铁已覆盖主城与江北、仙林、江宁，宁马线（S2）与宁芜铁路市区段（紫金山—塔桥）由宁马城际轨道公司运营，宁安、巢马及沪宁城际、沪宁沿江、宁杭、宁启、宁合等国铁与宁滁线把双城与周边城市连成一张网。现在由你在既有线网之上继续经营。' },
    { y: 2027, m: 1, tag: '模拟', title: '经营起点', desc: '全部既有线路开局即投入运营，可延长、改造、换乘接驳；私铁（宁马城际轨道、滁州轨道、南京公交集团、国铁城际铁道）保持独立公司制，可切换规划或出资收购。' }
  );
  // 历史任务全部视为已完成（2027 年这些目标已由既有线网达成）；动态任务保留
  d.histTasks = [];

  // ---------- 五、简介与说明 ----------
  d.briefing = {
    lead: '2027 年的南京都市圈已连成一片：南京地铁贯穿主城、江北、仙林与江宁，宁马线跨省直通慈湖与马鞍山，宁芜铁路串起紫金山—中华门—马鞍山—塔桥，宁滁线接入滁州，宁安、巢马与沪宁城际、沪宁沿江、宁杭、宁启、宁合承接城际与高铁客流。南京、滁州、马鞍山三城各自拨款、同网分账——你要在既有线网之上，把轨交修到还没有覆盖的地方。',
    modes: [
      ['metro', '全网既有', '26 条真实线路开局即运营：南京地铁集团（14 地铁线）、宁马城际轨道（宁马线 + 宁芜铁路）、滁州轨道交通、南京公交集团（2 条有轨电车）、国铁城际铁道（7 条国铁/城际）五家同网，站序与线形取自 OSM。'],
      ['coin', '三城分账', '财政面板「宁马滁账户」按区段所在城市自动分摊收支：南京、马鞍山、滁州各自独立资金与年度拨款；私铁独立资本金，可切换规划或出资收购。'],
      ['train', '城际国铁与有轨电车', '宁安、巢马、沪宁城际、沪宁沿江、宁杭、宁启、宁合归国铁城际铁道；宁芜铁路（紫金山—塔桥）归宁马城际轨道；宁滁线归滁州轨道交通，河西/麒麟有轨电车归南京公交集团。'],
      ['bridge', '长江双段过江', '南京段与马鞍山段均有跨江通道，既有线已利用部分通道，剩余走廊等待你连通。'],
    ],
  };
  const dataNote = cp(d.dataNote || []).map(function (n) {
    if (n[0] === '双城分账') return ['三城分账', n[1], '南京、滁州、马鞍山账户共用连续线网与日期，各自独立获得拨款并按区段归属分摊建设、票款与运营收支。'];
    return n;
  });
  dataNote.push(['既有线网', 'hist', '26 条线路的站序、线形与运营主体来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL）route 关系与轨道 way；南京地铁按现实为既有铁路，宁马线、宁芜铁路归宁马城际轨道公司、宁滁线归滁州轨道交通公司、河西/麒麟有轨电车归南京公交集团（有轨电车），宁安/巢马/沪宁城际/沪宁沿江/宁杭/宁启/宁合为私铁制式的国铁城际公司（宁淮城际因缺走形数据未收录）。']);
  dataNote.push(['三城财政', 'coin', '「宁马滁账户」：南京与马鞍山沿用母图财政口径，滁州按自身规模独立建账；片区按区段归属分摊建设、票款与运营。']);
  dataNote.push(['建成区', 'map', '南京、滁州、马鞍山城区按现实建成区尺度校准开局建成范围（南京约 910 km²、滁州约 318 km²、马鞍山约 150 km²，结合卫星影像的城区轮廓）。']);
  d.dataNote = dataNote;

  // ---------- 六、cfg 年份 ----------
  const cfg = Object.assign({}, base.cfg, {
    START: { y: Y0, m: 1, d: 1, minute: 360 },
  });
  cfg.growth = Object.assign({}, cfg.growth, { histEnd: Y0 });
  cfg.economy = Object.assign({}, cfg.economy, {
    startFunds: multiFunds.nj + multiFunds.ms + multiFunds.cz,
    debtLimit: multiDebt.nj + multiDebt.ms + multiDebt.cz,
    grantBase: grantBase,
  });
  cfg.macro = Object.assign({}, cfg.macro, {
    gdp0: ((cfg.macro && cfg.macro.gdp0) || 0) + 2600000,
    area: '宁马滁三城全域（南京 11 区全境 + 马鞍山全域 + 滁州 6 区县）',
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'msnj2027',
    name: '南京-马鞍山',
    city: '南京-马鞍山',
    saveName: '南京-马鞍山 2027',
    title: '南京-马鞍山 · 2027',
    sub: '真实地理 · 2027 年起 · 三城分账 · 既有线网 · 人民币',
    desc: '从 2027 年开始经营：南京地铁全网、宁马线（S2）、宁芜铁路（紫金山—塔桥）、宁滁线、宁安/巢马与沪宁城际/沪宁沿江/宁杭/宁启/宁合及两条有轨电车已作为既有线路运营，五家运营主体同网，南京、滁州、马鞍山三城各自独立分账。在真实线网之上继续延长、接驳与更新。',
    facts: [['范围', '135 km × 157.5 km'], ['起始', '2027 年'], ['既有线路', '26 条 / 5 家运营主体'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'msnj-2027',
    region: '中国内地',
    tagline: '两家城一张网，二十六线同经营',
    difficulty: 4,
    tags: ['既有线网', '跨省三城', '三城分账', '私铁公司制'],
    intro: '2027 年的长江下游，南京、滁州与马鞍山已由轨道连成一片。新街口、鼓楼、河西与江北由地铁贯通，宁马线跨省直通慈湖与马鞍山，宁芜铁路串起紫金山—中华门—马鞍山—塔桥，宁滁线接入滁州，宁安、巢马与沪宁城际、沪宁沿江、宁杭、宁启、宁合承接城际与高铁客流。南京、滁州、马鞍山三城各自核算、同网分账：你要把轨交修到线网还没有覆盖的角落。',
    features: [
      ['metro', '26 条既有线路', '南京地铁集团、宁马城际轨道、滁州轨道交通、南京公交集团、国铁城际铁道五家同网；站序与线形取自 OSM。'],
      ['coin', '三城分账 + 私铁资本', '宁马滁账户按区段分摊收支（南京、马鞍山、滁州各自独立资金与拨款）；私铁独立资本金，可切换规划或收购。'],
      ['map', '现实尺度建成区', '南京约 910 km²、滁州约 318 km²、马鞍山约 150 km² 开局即建成；滁州 6 区县路网取自滁州图。'],
      ['train', '城际国铁与有轨电车', '宁安、巢马、沪宁城际、沪宁沿江、宁杭、宁启、宁合归国铁城际铁道；宁芜铁路（紫金山—塔桥）归宁马城际轨道；宁滁线归滁州轨道交通，河西/麒麟有轨电车为有轨电车制式。'],
    ],
    highlights: [[2015, '宁安城际通车'], [2026, '宁马线（S2）贯通'], [2027, '全网既有开局'], [2030, '都市圈成网']],
    geo: G,
    econ: { devOffset: -2, money: 0.98 },
    data: d,
    cfg: cfg,
    cam: { cx: 318, cy: 335, zoom: 11 },
  });
})(window.CM);
