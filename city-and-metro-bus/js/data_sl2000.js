'use strict';
// 升龙 · 2000 架空剧本（大南阮朝 · 红河平原都市圈，地图 id = sl2000）。
// 派生自 data_sl.js 的 1980 年剧本：复用同一份 OSM 地理（geo_sl.js）与区划/地名库，
// 替换开局年代（2000）、全域开放状态、2000 年建成区、既有地铁线网（现实 2026 年河内轨道的架空既成版：
// 运营中的 2A 线吉灵—河东 12 站、3 号线呠—升龙总站 12 站（含在建地下段），
// 以及规划数据充足的 2 号线南升龙—陈兴道 10 站、5 号线群马—石平 21 站），历史事件与任务。
// 现实 2026 年 6 月开工的 1/8/10/14 号线因仅有优先站与走廊数据，本剧本暂不落地。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null;
  for (const m of CM.MAP_LIST) if (m.id === 'sl') base = m;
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
  const stv = function (name, lat, lon, size, year, via, type, segType) { const p = ll(lat, lon); return [name, p[0], p[1], size, year, type, via || [], segType || type]; };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 4 }; };

  const Y0 = 2000;

  // ---------- 一、2000 年的开放片区与建成区 ----------
  for (const r of d.regions) {
    if (!r.scenic && !r.passOnly && r.open != null && r.open > Y0) r.open = Y0;
  }
  if (d.defaultRegion && !d.defaultRegion.passOnly) d.defaultRegion.open = Y0;

  // 逐格贴路网/OSM 建成用地建成区（data_sl_urban.js）：2000 年 410.0 km²，严格包含 1980 年建成格
  d.centers = CM.SL_URBAN_AT(1);

  // ---------- 二、开局既有线网：大南国铁两条干线 + 现实 2026 年河内轨道（架空提前落成） ----------
  const baseRail = cp(base.data.initialNetwork.lines);
  const OPEN_A = 1996, OPEN_L3 = 1997, OPEN_L2 = 1998, OPEN_L5 = 1999;

  d.initialNetwork = {
    year: OPEN_A,
    note: '升龙地铁 2A/3/2/5 号线四条既有城市轨道与大南国铁北南铁路、海防铁路两条干线',
    companies: cp(base.data.initialNetwork.companies),
    coRule: { xfer: 2 },
    lines: [
      ...baseRail,
      // 2A 线：吉灵—河东（现实 2021 年开通，12 站全高架，河内官方绿色）
      {
        co: 'sl_metro', name: '2A 线（吉灵—河东）', color: '#00A651', type: 'elevated', year: OPEN_A, model: 'gen-a',
        stations: [
          st('吉灵', 21.0284, 105.8273, 'L', OPEN_A, 'elevated'),
          st('罗城', 21.0228, 105.8200, 'M', OPEN_A, 'elevated'),
          st('泰河', 21.0160, 105.8195, 'M', OPEN_A, 'elevated'),
          st('朗', 21.0080, 105.8120, 'M', OPEN_A, 'elevated'),
          st('上亭', 21.0010, 105.8075, 'M', OPEN_A, 'elevated'),
          st('三环路', 20.9950, 105.8010, 'M', OPEN_A, 'elevated'),
          st('冯康', 20.9885, 105.7940, 'M', OPEN_A, 'elevated'),
          st('文馆', 20.9777, 105.7848, 'M', OPEN_A, 'elevated'),
          st('河东', 20.9666, 105.7604, 'L', OPEN_A, 'elevated'),
          st('罗溪', 20.9583, 105.7555, 'M', OPEN_A, 'elevated'),
          st('文溪', 20.9512, 105.7490, 'M', OPEN_A, 'elevated'),
          st('安义', 20.9452, 105.7440, 'L', OPEN_A, 'elevated'),
        ],
      },
      // 3 号线：呠—升龙总站（现实 2024 年开通高架段，地下段在建；架空 1997 年全线落成，12 站）
      {
        co: 'sl_metro', name: '3 号线（呠—升龙总站）', color: '#0079b8', type: 'elevated', year: OPEN_L3, model: 'gen-a',
        stations: [
          st('呠', 21.0540, 105.7325, 'L', OPEN_L3, 'elevated'),
          st('明开', 21.0518, 105.7445, 'M', OPEN_L3, 'elevated'),
          st('富演', 21.0450, 105.7585, 'M', OPEN_L3, 'elevated'),
          st('梂演', 21.0405, 105.7710, 'M', OPEN_L3, 'elevated'),
          st('黎德寿', 21.0380, 105.7785, 'M', OPEN_L3, 'elevated'),
          st('国立大学', 21.0367, 105.7860, 'M', OPEN_L3, 'elevated'),
          st('何寺', 21.0335, 105.7945, 'M', OPEN_L3, 'elevated'),
          st('纸桥', 21.0310, 105.8015, 'M', OPEN_L3, 'elevated'),
          st('金马', 21.0308, 105.8115, 'M', OPEN_L3, 'underground'),
          st('吉灵', 21.0284, 105.8273, 'M', OPEN_L3, 'underground'),
          st('文庙', 21.0268, 105.8350, 'M', OPEN_L3, 'underground'),
          st('升龙总站', 21.0242, 105.8410, 'L', OPEN_L3, 'underground'),
        ],
      },
      // 2 号线：南升龙—陈兴道（现实在建，10 站：北端高架、其余地下；架空 1998 年落成）
      {
        co: 'sl_metro', name: '2 号线（南升龙—陈兴道）', color: '#c8102e', type: 'underground', year: OPEN_L2, model: 'gen-a',
        stations: [
          st('南升龙', 21.0645, 105.7900, 'L', OPEN_L2, 'elevated'),
          st('外交团', 21.0550, 105.7955, 'M', OPEN_L2, 'elevated'),
          st('西湖西', 21.0475, 105.8015, 'M', OPEN_L2, 'elevated'),
          st('柚', 21.0415, 105.8085, 'M', OPEN_L2, 'underground'),
          st('群马', 21.0370, 105.8085, 'M', OPEN_L2, 'underground'),
          st('百草', 21.0345, 105.8210, 'M', OPEN_L2, 'underground'),
          st('西湖', 21.0400, 105.8295, 'M', OPEN_L2, 'underground'),
          st('豆行', 21.0400, 105.8385, 'M', OPEN_L2, 'underground'),
          st('还剑', 21.0320, 105.8510, 'L', OPEN_L2, 'underground'),
          st('陈兴道', 21.0240, 105.8580, 'L', OPEN_L2, 'underground'),
        ],
      },
      // 5 号线：群马—石平（现实中在建，金马线；架空 1999 年落成，21 站：6 地下、1 高架、14 地面/高架）
      {
        co: 'sl_metro', name: '5 号线（群马—石平）', color: '#7b3fa0', type: 'underground', year: OPEN_L5, model: 'gen-a',
        stations: [
          st('群马', 21.0370, 105.8085, 'L', OPEN_L5, 'underground'),
          st('金马', 21.0308, 105.8115, 'L', OPEN_L5, 'underground'),
          st('一环路', 21.0250, 105.8080, 'M', OPEN_L5, 'underground'),
          st('二环路', 21.0170, 105.8040, 'M', OPEN_L5, 'underground'),
          st('黄道翠', 21.0105, 105.8015, 'M', OPEN_L5, 'underground'),
          st('三环路', 21.0030, 105.7970, 'M', OPEN_L5, 'underground'),
          st('国家会议中心', 21.0040, 105.7860, 'M', OPEN_L5, 'surface'),
          st('米池', 21.0000, 105.7740, 'M', OPEN_L5, 'surface'),
          st('西某', 20.9930, 105.7620, 'M', OPEN_L5, 'elevated'),
          st('安庆一', 20.9920, 105.7460, 'S', OPEN_L5, 'surface'),
          st('安庆二', 20.9950, 105.7300, 'S', OPEN_L5, 'surface'),
          st('双芳', 20.9970, 105.7120, 'M', OPEN_L5, 'surface'),
          st('柴山', 20.9960, 105.6900, 'S', OPEN_L5, 'surface'),
          st('国威', 20.9940, 105.6680, 'M', OPEN_L5, 'surface'),
          st('玉美', 20.9960, 105.6460, 'S', OPEN_L5, 'surface'),
          st('同佛', 21.0000, 105.6240, 'S', OPEN_L5, 'surface'),
          st('同竹', 21.0040, 105.6040, 'S', OPEN_L5, 'surface'),
          st('同拜', 21.0070, 105.5860, 'S', OPEN_L5, 'surface'),
          st('进春', 21.0090, 105.5680, 'M', OPEN_L5, 'surface'),
          st('新寨', 21.0080, 105.5500, 'S', OPEN_L5, 'surface'),
          st('石平', 21.0030, 105.5300, 'L', OPEN_L5, 'surface'),
        ],
      },
    ],
  };

  // ---------- 三、特性、简报与年代阶段 ----------
  d.briefing = {
    lead: '2000 年（景和二十一年）的大南阮朝帝都升龙：四条城市轨道已经落成并由你接管运营——2A 线吉灵—河东（12 站全高架）、3 号线呠—升龙总站（8 高架 + 4 地下）、2 号线南升龙—陈兴道（3 高架 + 7 地下）、5 号线群马—石平（市中心地下、西郊地面）；大南国铁北南铁路与海防铁路仍由大南国铁独立经营。六城平原已全面开放，还剑老城、西湖、龙编嘉林、海阳海防与府里宁平仍待你织密成网。',
    modes: [
      ['metro', '既有地铁 2A / 2 / 3 / 5 号线（开局接管）', '2A 线 吉灵—河东 12 站全高架；3 号线 呠—升龙总站 12 站（8 高架 + 4 地下，与 2A 线在吉灵换乘、与大南国铁在升龙总站换乘）；2 号线 南升龙—陈兴道 10 站；5 号线 群马—石平 21 站（西郊快线）。四线由升龙地铁统一运营。'],
      ['rail', '大南国铁·北南铁路 / 海防铁路（独立运营）', '北南铁路（升龙总站—甲八—文典—常信—富川—府里—平陆—南定—宁平）与海防铁路（升龙总站—龙编—嘉林—锦江—海阳—富泰—上里—海防—海防港）由大南国铁自主经营，可在公司面板协商换乘或收购。'],
      ['tram', '有轨与加密接驳', '四线仅覆盖南北主轴与西郊走廊，还剑老城、皇城、龙编嘉林与华闾古都仍适合有轨电车加密。'],
      ['bus', '接驳巴士与跨城快线', '围绕既有 52 座地铁站与两条国铁干线开行接驳巴士，再用市域快线把海阳、海防、太平、府里、宁平串成六城网络。'],
    ],
  };

  d.stages = [[2002, '景和朝 · 四线成网']];
  d.stageLast = '承光朝 · 六城通衢';
  d.eras = [
    { id: 'sl2000-e1', from: 2000, name: '景和朝 · 四线成网', tag: '架空',
      summary: '景和二十一年，四条城市轨道在升龙落成并交到你手中：2A 线与 3 号线在吉灵交汇，2 号线纵贯西湖东岸直抵陈兴道，5 号线一路向西通到石平。老城与东岸仍缺骨干线，大南国铁两条干线亟待接驳。',
      grow: { pop: { sl_my: 1.25, sl_hl: 1.30, sl_hp: 1.24, sl_hduong: 1.22, sl_lb: 1.20 }, jobs: { sl_my: 1.28, sl_hl: 1.35, sl_hp: 1.28, sl_hduong: 1.25, sl_lb: 1.22 } },
      relocate: { pop: { sl_core: 0.0008, sl_dd: 0.0008 }, jobs: { sl_core: 0.0006 } },
      demand: { decayHW: 1.05 },
      corridors: [{ a: 'sl_core', b: 'sl_hl', f: 1.35 }, { a: 'sl_core', b: 'sl_hp', f: 1.35 }, { a: 'sl_core', b: 'sl_da', f: 1.25 }, { a: 'sl_core', b: 'sl_lb', f: 1.20 }] },
    { id: 'sl2000-e2', from: 2002, name: '承光朝 · 六城通衢', tag: '模拟',
      summary: '承光帝即位后颁布《六城通衢纲要》，海防港、海阳、太平、府里、南定、宁平六府彻底纳入都市圈；和乐大学城、文江新城、嘉隆国际机场二航站楼相继建成，跨城快线成为骨架。',
      grow: { pop: { sl_hl: 1.25, sl_hp: 1.22, sl_hduong: 1.20, sl_hy: 1.20, sl_tb: 1.20, sl_pl: 1.18, sl_nd: 1.18, sl_nb: 1.22, sl_vy: 1.15 }, jobs: { sl_hl: 1.30, sl_hp: 1.25, sl_hduong: 1.22, sl_hy: 1.22, sl_tb: 1.22, sl_pl: 1.20, sl_nd: 1.20, sl_nb: 1.25, sl_vy: 1.18 } },
      relocate: { pop: { sl_core: 0.0008, sl_dd: 0.0007 }, jobs: { sl_core: 0.0006 } },
      demand: { decayHW: 1.15 },
      corridors: [{ a: 'sl_core', b: 'sl_hp', f: 1.45 }, { a: 'sl_core', b: 'sl_nb', f: 1.35 }, { a: 'sl_hduong', b: 'sl_tb', f: 1.25 }, { a: 'sl_pl', b: 'sl_nd', f: 1.25 }] },
  ];

  // ---------- 四、事件与任务（2000 年起） ----------
  d.events = [
    { y: 2000, m: 1, tag: '开局', title: '景和二十一年：四线成网移交运营',
      desc: '景和二十一年，升龙地铁 2A 线（吉灵—河东）、3 号线（呠—升龙总站）、2 号线（南升龙—陈兴道）与 5 号线（群马—石平）四条既有轨道正式交到你手中，六城平原全面开放。老城还剑湖、皇城、珥河东岸与东翼海防仍无地铁直达。' },
    { y: 2002, m: 8, tag: '登基', title: '承光改元与《六城通衢纲要》',
      desc: '承光帝即位，朝廷颁布《六城通衢纲要》，将升龙、海防、海阳、太平、府里、宁平六府纳入统一都市圈轨道规划。',
      fx: { demand: { lz: 1.20, months: 2 }, sat: { v: 1, months: 3 }, grow: { region: ['sl_hl', 'sl_pl', 'sl_nd', 'sl_tb'], pop: 1.25, jobs: 1.30, years: 8 } } },
    { y: 2003, m: 5, tag: '民航', title: '嘉隆国际机场扩建与空港接驳提质',
      desc: '承光初年南洋航空客运量再创新高，朝廷要求优先打通嘉隆国际机场的轨道接驳。',
      fx: { grow: { region: ['sl_da'], jobs: 1.20, years: 6 }, demand: { hub: 1.15, months: 12 } },
      task: { id: 'sl00-e-air', type: 'facShare', fac: 'sl_air', target: 0.15, months: 48, rewardMonths: 1,
        title: '嘉隆空港接驳达标', desc: '嘉隆国际机场客流持续走高，四年内让往返机场的旅客轨交分担率达到 15%。' } },
    { y: 2005, m: 6, tag: '民航', title: '嘉隆国际机场第二航站楼启用',
      desc: '嘉隆国际机场第二航站楼投入使用，红河平原都市民航步入双航站楼时代。',
      fx: { grow: { region: ['sl_da'], jobs: 1.25, years: 8 }, demand: { hub: 1.20, months: 12 } },
      task: { id: 'sl00-e-air2', type: 'facShare', fac: 'sl_air', target: 0.20, months: 60, rewardMonths: 1,
        title: '嘉隆双航站楼快铁', desc: '嘉隆国际机场第二航站楼启用，五年内让往返嘉隆国际机场的旅客轨交分担率达到 20%。' } },
    { y: 2006, m: 9, tag: '文教', title: '和乐大学城二期扩建',
      desc: '和乐高科园与大南国立大学城二期落成，西郊走廊通学与研发通勤继续攀升。',
      fx: { grow: { region: ['sl_hl', 'sl_my'], pop: 1.25, jobs: 1.28, years: 8 } } },
    { y: 2010, m: 4, tag: '盛事', title: '升龙建都千年大典',
      desc: '升龙建都千年大典在皇城与还剑湖隆重举行，展期半年，八方来客云集老城。',
      fx: { demand: { lz: 1.22, months: 6 }, sat: { v: 1, months: 6 } },
      task: { id: 'sl00-e-1000', type: 'facShare', fac: 'sl_shop1', target: 0.12, months: 36, rewardMonths: 1,
        title: '千年大典专线', desc: '升龙建都千年大典带动老城客流走高。三年内让前往还剑·同春商圈的旅客轨交分担率达到 12%。' } },
    { y: 2012, m: 3, tag: '港口', title: '海防港三期深水泊位投产',
      desc: '海防港三期深水泊位投产，红河平原出口货物加速向港区集中。',
      fx: { grow: { region: ['sl_hp', 'sl_hduong', 'sl_hy'], jobs: 1.25, years: 8 } } },
    { y: 2015, m: 10, tag: '航运', title: '海防港跃居南洋枢纽',
      desc: '海防港集装箱吞吐量跻身南洋前列，东翼临港就业继续扩张。',
      fx: { grow: { region: ['sl_hp', 'sl_hduong', 'sl_hy'], jobs: 1.25, years: 8 } } },
    { y: 2024, m: 6, tag: '里程碑', title: '红河平原都市圈跻身千万都会',
      desc: '承光年间六城建成区连片，大升龙都市圈人口迈过千万级，施政重心转向老城加密、多公司协同与存量更新。',
      fx: { demand: { lz: 1.15, months: 2 }, sat: { v: 1, months: 3 } } },
  ];

  d.histTasks = [
    { id: 'sl00_1', appear: [2000, 2], deadline: [2006, 12], type: 'connect', reward: 24000, title: '由陈兴道深入还剑老城与皇城',
      desc: '既有 2 号线止步于还剑湖东侧的陈兴道，还剑湖、同春老城与升龙皇城仍缺大运量轨道直达。',
      anchors: [anchor('陈兴道', 21.0240, 105.8580, 4), anchor('还剑湖', 21.0287, 105.8524, 4), anchor('升龙皇城', 21.0355, 105.8355, 4)] },
    { id: 'sl00_2', appear: [2000, 6], deadline: [2007, 12], type: 'connect', reward: 24000, title: '升龙总站—东英—嘉隆国际机场快线',
      desc: '既有四线均未触及北翼空港，嘉隆国际机场与主城之间急需大运量快线分流地面拥堵。',
      anchors: [anchor('升龙总站', 21.0242, 105.8410, 4), anchor('东英', 21.1450, 105.8500, 4), anchor('嘉隆国际机场', 21.2185, 105.8042, 4)] },
    { id: 'sl00_3', appear: [2001, 3], deadline: [2009, 12], type: 'connect', reward: 26000, title: '跨珥河至龙编嘉林',
      desc: '珥河东岸的龙编、嘉林与钵场陶村已全面开放，架桥过江把东岸接入主城地铁网。',
      anchors: [anchor('还剑湖', 21.0287, 105.8524, 4), anchor('龙编', 21.0400, 105.8750, 4), anchor('嘉林', 21.0200, 105.9350, 4)] },
    { id: 'sl00_4', appear: [2002, 1], deadline: [2011, 12], type: 'connect', reward: 28000, title: '升龙—海阳—海防港',
      desc: '海防港与东翼工业带通勤旺盛，把升龙、海阳与海防港用区域快线串起来。',
      anchors: [anchor('升龙总站', 21.0242, 105.8410, 4), anchor('海阳', 20.9473, 106.3300, 4), anchor('海防港', 20.8655, 106.7050, 4)] },
    { id: 'sl00_5', appear: [2003, 1], deadline: [2012, 12], type: 'connect', reward: 28000, title: '升龙—府里—宁平华闾',
      desc: '把府里、南定与宁平华闾古都接进大升龙轨道网，打通南北通勤轴。',
      anchors: [anchor('升龙总站', 21.0242, 105.8410, 4), anchor('府里', 20.5406, 105.9130, 4), anchor('华闾', 20.2500, 105.9050, 4)] },
    { id: 'sl00_6', appear: [2004, 1], deadline: [2013, 12], type: 'connect', reward: 29000, title: '红河平原东南环线',
      desc: '把海阳、太平、南定与府里连成平原东南环线，六城之间形成闭环。',
      anchors: [anchor('海阳', 20.9473, 106.3300, 4), anchor('太平', 20.4460, 106.3360, 4), anchor('南定', 20.4215, 106.1600, 4), anchor('府里', 20.5406, 105.9130, 4)] },
    { id: 'sl00_7', appear: [2005, 1], deadline: [2014, 12], type: 'connect', reward: 26000, title: '北翼升龙—北宁—永安走廊',
      desc: '北宁、慈山、福安与永安已连成北翼产业带，把北翼走廊接入升龙轨道网。',
      anchors: [anchor('嘉林', 21.0200, 105.9350, 4), anchor('北宁', 21.1850, 106.0650, 4), anchor('永安', 21.3050, 105.6000, 4)] },
    { id: 'sl00_8', appear: [2008, 1], deadline: [2020, 12], type: 'coverage', target: 0.45, reward: 36000, title: '轨交覆盖率达 45%',
      desc: '2020 年底前，步行 15 分钟可达轨道交通站的人口不低于全平原都市圈常住人口的 45%。' },
  ];
  d.dynTasks = [];

  // ---------- 五、2000 年起经济与人口参数（大南元） ----------
  const bc = base.cfg;
  const C = function (v) { return Math.round(v * 2.1); };
  const cfg = Object.assign({}, bc, {
    W: bc.W, H: bc.H, CELL_M: bc.CELL_M, ZONE: bc.ZONE, streetZone: bc.streetZone,
    START: { y: Y0, m: 1, d: 1, minute: 360 },
    econBase: Y0,
    growth: Object.assign({}, bc.growth, {
      popCurve: [[2000, 7.9e6], [2010, 9.8e6], [2020, 11.8e6], [2035, 13.6e6], [2050, 14.6e6], [2300, 15.2e6]],
      histEnd: 2020,
      jobsRatio: [[2000, 0.53], [2010, 0.57], [2020, 0.59], [2040, 0.60]],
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
      startFunds: 460000, debtLimit: -320000, rewardScale: 0.85,
      grantBase: [[2000, 160000], [2010, 215000], [2020, 280000], [2035, 360000]],
    }),
    macro: {
      area: '大升龙·红河平原都市圈', region: '南洋',
      gdp0: 10500000, revRatio: [[2000, 0.17], [2020, 0.17], [2040, 0.16]], revElastic: 1.35,
      prod: [[2000, 0.052], [2010, 0.045], [2020, 0.032], [2030, 0.024], [2050, 0.016]],
      infl: [[2000, 0.03], [2010, 0.035], [2020, 0.025]],
      longRun: { infl: 0.022 }, histEnd: 2020,
      struct: { trade: 0.85, fin: 0.65, ind: 0.80, tour: 0.52, prop: 0.55 },
      events: [
        { id: 'gfc2008', y: 2008, m: 9, scale: 1.0 },
        { id: 'covid2020', y: 2020, m: 2, scale: 0.9, fx: { demand: { sc: 0.75, sh: 0.8, lz: 0.65, hub: 0.4, months: 3, fade: 1 } } },
      ],
    },
  });

  // ---------- 六、登记地图（沿用 base.geo 引用以匹配按需加载） ----------
  (CM.MAP_LIST = CM.MAP_LIST || []).push(Object.assign({}, base, {
    id: 'sl2000',
    name: '升龙',
    title: '升龙 · 2000',
    sub: '真实地理 · 2000 年起 · 大南元 · 既有 2A/2/3/5 号线与大南国铁',
    desc: '从 2000 年（景和二十一年）开始经营大南阮朝帝都升龙：现实 2026 年河内的城市轨道已作为既有线网提前落成——2A 线吉灵—河东 12 站、3 号线呠—升龙总站 12 站（含地下段）、2 号线南升龙—陈兴道 10 站、5 号线群马—石平 21 站，另有独立经营的大南国铁北南铁路与海防铁路。六城平原全面开放，你的任务是把还剑老城、珥河东岸、东翼海防港与南翼宁平连成一体。',
    facts: [['范围', '156 km × 136 km'], ['起始', '2000 年（景和二十一年）'], ['人口', '约 790 万'], ['货币', '大南元（元）'], ['既有线路', '2A/2/3/5 号线 + 大南国铁两条'], ['模式', '经营挑战 / 自由建造']],
    region: '南洋',
    scenario: 'sl-2000',
    tagline: '景和至承光两朝跨越，接管河内四线地铁与大南国铁织密六城网',
    difficulty: 3,
    tags: ['已有地铁', '大南国铁', '架空中文地名', '六城都市圈', '年号时代'],
    intro: '2000 年（景和二十一年）的升龙已拥有四条城市轨道：南北向的 2A 线与 3 号线在吉灵交汇，2 号线贯穿西湖东岸与老城边缘，5 号线则一路向西伸向和乐。大南国铁两条干线仍独立经营。全境已经开放——先补还剑老城与珥河东岸，还是把快线修到嘉隆国际机场、海防港与宁平华闾？',
    features: [
      ['train', '接管四条既有地铁与两条国铁', '2A 线 12 站、3 号线 12 站、2 号线 10 站、5 号线 21 站按现实站序落成；大南国铁北南铁路与海防铁路独立运营'],
      ['globe', '大南国铁协同换乘', '北南铁路与海防铁路在升龙总站交汇，可与 3 号线地下站换乘；可在公司面板调整换乘协议或协商收购'],
      ['map', '两朝年号与全域开放', '开局 19 片区全部开放，经历景和、承光两朝更迭并可触发前瞻红利'],
      ['building', '22 处城市地标', '升龙皇城·太和殿、还剑湖·玉山祠、嘉隆国际机场、海防港、华闾古都随年代全面发挥作用'],
    ],
    highlights: [[2000, '景和二十一年·四线成网'], [2002, '承光改元·六城通衢'], [2005, '嘉隆机场二航站楼'], [2010, '建都千年大典'], [2024, '红河平原千万都会']],
    geo: base.geo,
    econ: { devOffset: -6, money: 1.15 },
    data: d,
    cfg: cfg,
    cam: base.cam,
  }));
})(window.CM);
