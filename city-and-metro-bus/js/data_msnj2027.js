'use strict';
// 南京-马鞍山双城全域 · 2027 剧本（既有线网版）。派生自 data_msnj.js 的 2000 剧本：
// 同一份 OSM 地理、双城分账、片区与地名，只替换年代、开局线网、经济口径、事件与简介。
//
// 与 2000 剧本的差别（按用户 2026-12-19 确认）：
//   1. 2027 年开局：南京地铁全网 + S2 宁马线 + 宁滁/宁安/巢马城际，全部作为既有线路铺在图上。
//   2. 运营主体分三类：南京地铁集团（既有铁路）、宁马轨道（私铁）、中国铁路上海局集团有限公司（私铁制式的国铁既有线）。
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

  // ---------- 二、开局既有线网：27 条线 / 5 家运营主体 ----------
  // companies/lines/coTier 均来自 data_nj_lines.js（OSM 真实站序与线形）。
  d.initialNetwork = {
    year: Y0,
    note: '2027 年宁马双城既有线网（南京地铁 + 宁马线 + 城际国铁）',
    compact: true,
    compactNote: (CM.NJ_COMPANIES || []).length + ' 家运营主体、' + CM.NJ_LINES.length + ' 条既有线路（南京地铁 14 线、宁马线、宁芜铁路、宁滁线、南京公交 2 条有轨电车、国铁 7 条高铁/城际 + 京沪普铁）',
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
    text: '中国铁路上海局集团有限公司（宁安、巢马、沪宁城际、沪宁沿江、宁杭、宁启、宁合、京沪）以私铁制式的公司运营既有线并延伸至图缘长途接驳点；宁芜铁路紫金山—塔桥段由宁马城际轨道公司运营',
    why: '宁安 2015 年通车、巢马 2026 年底通车、沪宁沿江/宁杭/宁启/宁合与京沪等既有国铁，以及 2026 年移交的宁芜铁路市区段，均由独立公司运营既有线。私铁公司有独立资本金，政府模式下需切换到该公司规划或收购后才能延长。' });

  // ---------- 三、经济口径：2027 年 ----------
  d.hsrYear = 2015;
  // 底图铁路去重：NJ_LINES 已把下列铁路做成可运营的国铁/私铁/有轨电车线路，底图不再重复绘制这些背景铁路（Geo.rail 按线名隐藏）
  d.baseRailHide = ['京沪线', '京沪三线', '沪蓉线', '宁安客专线', '宁芜线', '宁杭高速线', '巢马高速线', '宁启线', '沪宁沿江高速线', '沪宁城际线', '麒麟有轨电车', '河西有轨电车', '马鞍山南联络线', '宁杭南京南联络线', '江宁联络线', '仙宁线', '沪宁城际南京联络线', '南京客线', '宁芜出发线', '宁芜到达线', '永全线', '宁淮城际线', '巢湖东南联络线', '林高联络线', '裕溪口联络线', '芜湖东联络B线'];
  // 2027 剧本背景铁路白名单：仅保留尚未独立建模的 3 条真实客运高铁干线（过滤全部货场股道、专用线及已实体化国铁）
  d.bgRailAllow = ['京沪高铁', '合杭高速线', '合福高速线'];
  d.stages = [[2005, '宁马起步'], [2011, '高铁与跨江'], [2016, '同城化加速'], [2026, '同城轨交成网']];
  d.stageLast = '宁马都市圈成熟期';
  const bump = function (pairs, f) { return pairs.map(function (p) { return [p[0], p[1] * f]; }); };
  // 2027 建成区：直接使用 CM.MSNJ_URBAN 的 2027 年贴路网/卫星图逐格掩膜（r = 0.09），不再使用放大系数 urbanR。
  if (CM.MSNJ_URBAN && CM.MSNJ_URBAN.length) {
    const u = CM.MSNJ_URBAN, c27 = [];
    for (let i = 0; i + 5 < u.length; i += 6) {
      c27.push({ x: u[i] + 0.5, y: u[i + 1] + 0.5, pop: u[i + 4] * 100, jobs: u[i + 5] * 100, r: 0.09 });
    }
    d.centers = c27;
  } else {
    for (const c of d.centers) { c.pop = c.pop * 1.35; c.jobs = c.jobs * 1.35; }
  }

  // 三城真实财政（2027 年口径：完整南京 11 区 + 马鞍山全境 + 滁州图内 6 区县 ≈ 全市 52%）
  const multiFunds = { nj: 1400000, ms: 260000, cz: 190000 };
  const multiDebt = { nj: -850000, ms: -180000, cz: -140000 };
  const multiGrants = {
    nj: [[2027, 178000], [2032, 204000], [2040, 238000], [2050, 270000]],
    ms: [[2027, 25500], [2032, 30000], [2040, 36000], [2050, 44000]],
    cz: [[2027, 19000], [2032, 22000], [2040, 26500], [2050, 32500]],
  };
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
  d.dualCity = Object.assign({}, d.dualCity, {
    tab: '宁马滁账户',
    funds: multiFunds,
    grants: multiGrants,
    debtLimit: multiDebt,
  });

  // 市界标注：宁马 + 宁滁（+ 滁马）按双城市界样式绘制
  delete d.urbanR;
  d.cityBoundary = [['nj', 'ms'], ['nj', 'cz'], ['ms', 'cz']];

  // ---------- 四、事件与任务 ----------
  d.events = (d.events || []).filter(e => !e.y || e.y <= Y0);
  d.events.push(
    { y: 2027, m: 1, tag: '史实', title: '2027 年的宁马双城', desc: '南京地铁已覆盖主城与江北、仙林、江宁，宁马线（S2）与宁芜铁路市区段（紫金山—塔桥）由宁马城际轨道公司运营，宁安、巢马、京沪、沪宁城际、沪宁沿江、宁杭、宁启、宁合等国铁与宁滁线把三城与周边城市连成一张网。现在由你在既有线网之上继续经营。' },
    { y: 2027, m: 1, tag: '模拟', title: '经营起点', desc: '全部既有线路开局即投入运营，可延长、改造、换乘接驳；私铁（宁马城际轨道、滁州轨道、南京公交集团、中国铁路上海局集团有限公司）保持独立公司制，可切换规划或出资收购。' }
  );
  // 历史任务全部视为已完成（2027 年这些目标已由既有线网达成）；动态任务保留
  d.histTasks = [];

  // ---------- 五、简介与说明 ----------
  d.briefing = {
    lead: '2027 年的南京都市圈已连成一片：南京地铁贯穿主城、江北、仙林与江宁，宁马线跨省直通慈湖与马鞍山，宁芜铁路串起紫金山—中华门—马鞍山—塔桥，宁滁线接入滁州，宁安、巢马、京沪与沪宁城际、沪宁沿江、宁杭、宁启、宁合承接城际与普速高铁客流。南京、滁州、马鞍山三城各自拨款、同网分账——你要在既有线网之上，把轨交修到还没有覆盖的地方。',
    modes: [
      ['metro', '全网既有', '27 条真实线路开局即运营：南京地铁集团（14 地铁线）、宁马城际轨道（宁马线 + 宁芜铁路）、滁州轨道交通、南京公交集团（2 条有轨电车）、中国铁路上海局集团有限公司（8 条国铁/城际，均延至图缘长途接驳点）五家同网，站序与线形取自 OSM。'],
      ['coin', '三城分账', '财政面板「宁马滁账户」按区段所在城市自动分摊收支：南京、马鞍山、滁州各自独立资金与年度拨款；私铁独立资本金，可切换规划或出资收购。'],
      ['train', '城际国铁与有轨电车', '宁安、巢马、京沪、沪宁城际、沪宁沿江、宁杭、宁启（南京站—林场—六合—仪征）、宁合归中国铁路上海局集团有限公司；宁芜铁路（紫金山—塔桥）归宁马城际轨道；宁滁线归滁州轨道交通，河西/麒麟有轨电车归南京公交集团。'],
      ['bridge', '长江双段过江', '南京段与马鞍山段均有跨江通道，既有线已利用部分通道，剩余走廊等待你连通。'],
    ],
  };
  const dataNote = cp(d.dataNote || []).map(function (n) {
    if (n[0] === '双城分账') return ['三城分账', n[1], '南京、滁州、马鞍山账户共用连续线网与日期，各自独立获得拨款并按区段归属分摊建设、票款与运营收支。'];
    return n;
  });
  dataNote.push(['既有线网', 'hist', '27 条线路的站序、线形与运营主体来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL）route 关系与轨道 way；南京地铁按现实为既有铁路，各线逐站/逐区间按现实区分地下、地面与高架敷设；宁马线、宁芜铁路归宁马城际轨道公司、宁滁线归滁州轨道交通公司、河西/麒麟有轨电车归南京公交集团（有轨电车），宁安/巢马/沪宁城际/沪宁沿江/宁杭/宁启/宁合/京沪归中国铁路上海局集团有限公司（私铁制式国铁，全线延伸至图缘长途接驳点）。']);
  dataNote.push(['三城财政', 'coin', '「宁马滁账户」：南京与马鞍山沿用母图财政口径，滁州按自身规模独立建账；片区按区段归属分摊建设、票款与运营。']);
  dataNote.push(['建成区', 'map', '南京、滁州、马鞍山城区按现实建成区尺度校准开局建成范围（南京约 910 km²、滁州约 318 km²、马鞍山约 150 km²，结合卫星影像的城区轮廓）；南京河西片区补齐河西 CBD、河西南与河西中部建成区。']);
  d.dataNote = dataNote;

  // ---------- 六、cfg 年份（2027 真实口径） ----------
  const cfg = Object.assign({}, base.cfg, {
    START: { y: Y0, m: 1, d: 1, minute: 360 },
    econBase: Y0,
    cost: CM.REAL_CN.makeCost('nj', Y0),
    ops: CM.REAL_CN.makeOps('nj', Y0),
    fareDefault: { mode: 'dist', flat: 2, km0: 4, step: 4, inc: 0.5, cap: 5.5 },
    fareDist: { km0: 4, step: 4, inc: 0.5, cap: 5.5 },
    fareRange: { min: 0, max: 15, step: 0.5, scale: true },
  });
  cfg.growth = Object.assign({}, cfg.growth, {
    popCurve: [[2027, 14220000], [2030, 14370000], [2035, 14480000], [2040, 14550000], [2050, 14650000]],
    histEnd: Y0,
  });
  cfg.economy = Object.assign({}, cfg.economy, {
    startFunds: multiFunds.nj + multiFunds.ms + multiFunds.cz,
    debtLimit: multiDebt.nj + multiDebt.ms + multiDebt.cz,
    grantBase: grantBase,
    rewardScale: 1.0,
    bonds: CM.REAL_CN.bonds(),
  });
  cfg.macro = Object.assign({}, cfg.macro, {
    // 2027 年真实口径合计约 27,500 亿元（南京全域 + 句容 + 马鞍山 + 滁州图内 6 区县）
    gdp0: 275000000,
    revRatio: [[2027, 0.084], [2040, 0.088]],
    prod: [[2027, 0.048], [2030, 0.040], [2035, 0.032], [2050, 0.020], [2080, 0.014]],
    longRun: { infl: 0.016 },
    histEnd: Y0,
    events: [],
    area: '宁马滁三城全域（南京 11 区全境 + 马鞍山全域 + 滁州 6 区县）',
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'msnj2027',
    name: '南京-马鞍山-滁州',
    city: '南京-马鞍山-滁州',
    saveName: '南京-马鞍山-滁州 2027',
    title: '南京-马鞍山-滁州 · 2027',
    sub: '真实地理 · 2027 年起 · 三城分账 · 既有线网 · 人民币',
    desc: '从 2027 年开始经营：南京地铁全网、宁马线（S2）、宁芜铁路（紫金山—塔桥）、宁滁线、宁安/巢马/京沪与沪宁城际/沪宁沿江/宁杭/宁启/宁合及两条有轨电车已作为既有线路运营，五家运营主体同网，南京、滁州、马鞍山三城各自独立分账。在真实线网之上继续延长、接驳与更新。',
    facts: [['范围', '135 km × 157.5 km'], ['起始', '2027 年'], ['人口', '约 1422 万'], ['既有线路', '27 条 / 5 家运营主体'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'msnj-2027',
    region: '中国内地',
    tagline: '三家城一张网，二十七线同经营',
    difficulty: 4,
    tags: ['既有线网', '跨省三城', '三城分账', '私铁公司制'],
    intro: '2027 年的长江下游，南京、滁州与马鞍山已由轨道连成一片。新街口、鼓楼、河西与江北由地铁贯通，宁马线跨省直通慈湖与马鞍山，宁芜铁路串起紫金山—中华门—马鞍山—塔桥，宁滁线接入滁州，宁安、巢马、京沪与沪宁城际、沪宁沿江、宁杭、宁启、宁合承接城际与普速高铁客流。南京、滁州、马鞍山三城各自核算、同网分账：你要把轨交修到线网还没有覆盖的角落。',
    features: [
      ['metro', '27 条既有线路', '南京地铁集团、宁马城际轨道、滁州轨道交通、南京公交集团、中国铁路上海局集团有限公司五家同网；站序与线形取自 OSM，并按现实落地地下/地面/高架。'],
      ['coin', '三城分账 + 私铁资本', '宁马滁账户按区段分摊收支（南京、马鞍山、滁州各自独立资金与拨款）；私铁独立资本金，可切换规划或收购。'],
      ['map', '现实尺度建成区', '南京约 910 km²、滁州约 318 km²、马鞍山约 150 km² 开局即建成；滁州 6 区县路网取自滁州图。'],
      ['train', '城际国铁与有轨电车', '宁安、巢马、京沪、沪宁城际、沪宁沿江、宁杭、宁启、宁合归中国铁路上海局集团有限公司（已延长至图缘长途接驳点）；宁芜铁路（紫金山—塔桥）归宁马城际轨道；宁滁线归滁州轨道交通，河西/麒麟有轨电车为有轨电车制式。'],
    ],
    highlights: [[2015, '宁安城际通车'], [2026, '宁马线（S2）贯通'], [2027, '全网既有开局'], [2030, '都市圈成网']],
    geo: G,
    econ: { devOffset: -2, money: 0.98 },
    data: d,
    cfg: cfg,
    cam: { cx: 318, cy: 335, zoom: 11 },
  });
})(window.CM);
