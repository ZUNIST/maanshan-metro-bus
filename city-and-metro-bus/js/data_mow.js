'use strict';
// 莫斯科 · 1935 社区地图，OpenFreeMap / OpenStreetMap 当代真实地理。
// 覆盖 52 km × 48 km（208 × 192 格），完整囊括 MKAD 大环路、莫斯科河、九大尽头式火车站与全城主要公园。
// 人口、岗位、财政与票价为按历史趋势估算的平衡参数。
(function (CM) {
  const geo = CM.GEOS && CM.GEOS.mow; if (!geo) return;
  const P = geo.proj;
  const xy = function (lon, lat) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const ll = function (lat, lon) { return xy(lon, lat); };

  // 主要中心与历史站位：[中文名, 经度, 纬度, 初始人口(千), 初始岗位(千)]
  const sites = [
    ['克里姆林宫与红场', 37.6176, 55.7520, 24, 110],
    ['猎人商行', 37.6156, 55.7572, 22, 95],
    ['卢比扬卡', 37.6275, 55.7597, 26, 86],
    ['中国城', 37.6336, 55.7544, 30, 82],
    ['阿尔巴特', 37.6006, 55.7522, 42, 68],
    ['斯摩棱斯克', 37.5839, 55.7478, 38, 52],
    ['文化公园', 37.5940, 55.7352, 34, 48],
    ['特维尔广场', 37.6056, 55.7652, 44, 76],
    ['马雅可夫斯基', 37.5958, 55.7698, 40, 62],
    ['白俄罗斯站', 37.5819, 55.7764, 48, 66],
    ['新村', 37.6012, 55.7796, 46, 44],
    ['和平大道', 37.6331, 55.7815, 52, 54],
    ['共青团三站广场', 37.6553, 55.7756, 45, 78],
    ['索科尔尼基', 37.6797, 55.7892, 48, 42],
    ['红门', 37.6495, 55.7689, 38, 48],
    ['库尔斯克站', 37.6606, 55.7578, 50, 68],
    ['塔甘卡', 37.6534, 55.7424, 54, 58],
    ['帕维列茨站', 37.6380, 55.7302, 48, 64],
    ['十月广场', 37.6119, 55.7295, 42, 52],
    ['基辅站', 37.5656, 55.7438, 46, 68],
    ['克拉斯诺普列斯尼亚', 37.5772, 55.7604, 50, 56],
    ['汽车厂', 37.6576, 55.7072, 44, 72],
    ['卢日尼基', 37.5538, 55.7158, 22, 28],
    ['麻雀山与莫大', 37.5308, 55.7033, 24, 46],
    ['全俄展览中心', 37.6410, 55.8211, 28, 36],
    ['里加站', 37.6356, 55.7924, 34, 38],
    ['萨维奥洛沃站', 37.5878, 55.7942, 36, 42],
    ['迪纳摩', 37.5580, 55.7897, 38, 40],
    ['隼站', 37.5150, 55.8054, 32, 30],
    ['伊兹迈洛沃', 37.7810, 55.7878, 30, 26],
    ['佩罗沃', 37.7858, 55.7510, 26, 22],
    ['切廖穆什基', 37.5540, 55.6698, 16, 12],
    ['菲利', 37.5142, 55.7466, 24, 28],
    ['莫斯科城', 37.5378, 55.7492, 12, 18],
    ['图希诺', 37.4368, 55.8266, 14, 16],
    ['科洛缅斯科耶', 37.6638, 55.6782, 16, 14],
    ['柳布利诺', 37.7618, 55.6758, 14, 16],
    ['奥特拉德诺耶', 37.6048, 55.8632, 10, 8],
    ['亚谢涅沃', 37.5334, 55.6064, 8, 6],
    ['米季诺', 37.3612, 55.8458, 6, 5],
  ];
  const pos = new Map(sites.map(function (s) { return [s[0], xy(s[1], s[2])]; }));
  const anchor = function (name, r) { const p = pos.get(name); return { name: name, x: p[0], y: p[1], r: r || 4 }; };
  const extraPlaces = sites.map(function (s) { return [s[0], pos.get(s[0])[0], pos.get(s[0])[1], 0]; });
  if (Array.isArray(geo.places)) geo.places.unshift.apply(geo.places, extraPlaces);

  const zone = function (id, name, plan, w, s, e, n, open) {
    return {
      id: id, name: name, plan: plan, open: open || 1935,
      poly: [xy(w, n), xy(e, n), xy(e, s), xy(w, s)],
      demography: { initial: (open || 1935) === 1935 ? 1 : 0.16, early: 0.42, mature: 1 },
    };
  };

  const landmarks = [], facilities = [];
  for (const it of [
    ['kremlin', '克里姆林宫与红场', 37.6176, 55.7520, 1495, 'scenic', 0.022],
    ['bolshoi', '莫斯科大剧院', 37.6186, 55.7601, 1825, 'scenic', 0.014],
    ['tretyakov', '特列季亚科夫画廊', 37.6208, 55.7414, 1856, 'scenic', 0.012],
    ['gorky', '高尔基公园', 37.6012, 55.7298, 1928, 'scenic', 0.014],
    ['msu', '莫斯科国立大学', 37.5308, 55.7033, 1953, 'uni', 0.024],
    ['luzhniki', '卢日尼基体育场', 37.5538, 55.7158, 1956, 'stadium', 0.020],
    ['vdnkh', '全俄展览中心', 37.6326, 55.8298, 1939, 'scenic', 0.018],
    ['mcity', '莫斯科城商务中心', 37.5378, 55.7492, 1998, 'biz', 0.024],
    ['komsomol', '三站广场火车站群', 37.6553, 55.7756, 1851, 'rail', 4.8],
    ['belorus', '白俄罗斯火车站', 37.5819, 55.7764, 1870, 'rail', 3.4],
    ['kievsky', '基辅火车站', 37.5656, 55.7438, 1918, 'rail', 3.2],
    ['kursky', '库尔斯克火车站', 37.6606, 55.7578, 1896, 'rail', 3.6],
    ['pavel', '帕维列茨火车站', 37.6380, 55.7302, 1900, 'rail', 3.0],
    ['rizhsky', '里加火车站', 37.6356, 55.7924, 1901, 'rail', 1.8],
  ]) {
    const id = it[0], name = it[1], p = xy(it[2], it[3]), year = it[4], t = it[5], v = it[6];
    const lm = 'ms_' + id;
    landmarks.push({ id: lm, name: name, x: p[0], y: p[1], w: t === 'rail' ? 140 : 100, d: 70, h: id === 'mcity' ? 58 : (id === 'msu' ? 46 : 28), kind: t === 'rail' ? 'rail' : (id === 'mcity' ? 'modern' : 'classic'), year: year });
    facilities.push(Object.assign({ id: lm, n: name, t: t, lm: lm }, t === 'rail' ? { pax: [[1935, v], [1970, v * 1.8], [2020, v * 2.4]] } : { w: v }, t === 'scenic' ? { tour: true } : {}));
  }

  const data = {
    city: '莫斯科',
    riverName: '莫斯科河',
    festivals: ['christmas', 'nye'],
    places: geo.places || extraPlaces,
    plans: CM.DATA.plans,
    landmarks: landmarks,
    facilities: facilities,
    // 莫斯科地铁经典官方线路配色（红、绿、蓝、浅蓝、棕环、橙、紫、黄、灰、浅绿、青大环）
    lineColorsNice: ['#ef161e', '#2dbe2c', '#0078be', '#00bfff', '#8d5b2d', '#ed9121', '#800080', '#ffd702', '#999999', '#99cc00', '#82c0c0', '#a1a2a3'],
    mapLabels: ['克里姆林宫与红场', '索科尔尼基', '白俄罗斯站', '基辅站', '麻雀山与莫大', '全俄展览中心', '伊兹迈洛沃', '切廖穆什基', '图希诺', '科洛缅斯科耶'].map(function (n) { return [n, pos.get(n)[0], pos.get(n)[1]]; }),
    centers: sites.map(function (s) {
      const p = pos.get(s[0]);
      return { name: s[0], x: p[0], y: p[1], pop: s[3] * 1000, jobs: s[4] * 1000, r: s[3] >= 40 ? 5 : 3 };
    }),
    rural: { pop: 55, jobs: 18 },
    tourism: [[1935, 0.55], [1957, 1.0], [1980, 1.75], [1995, 1.15], [2018, 2.1], [2030, 1.65]],
    regions: [
      zone('kremlin', '克里姆林宫与环城老城', 'cbd', 37.585, 55.736, 37.655, 55.774, 1935),
      zone('mcity', '莫斯科城商务区', 'cbd', 37.522, 55.742, 37.556, 55.758, 1935),
      zone('sokolniki', '索科尔尼基与三站广场', 'mix', 37.648, 55.764, 37.730, 55.812, 1935),
      zone('arbat', '阿尔巴特与基辅方向', 'mix', 37.505, 55.732, 37.590, 55.774, 1935),
      zone('zamosk', '莫斯科河南岸与帕维列茨', 'mix', 37.592, 55.690, 37.676, 55.742, 1935),
      zone('taganka', '塔甘卡与库尔斯克', 'mix', 37.648, 55.690, 37.730, 55.768, 1935),
      zone('tverskaya', '特维尔与白俄罗斯方向', 'cbd', 37.505, 55.768, 37.652, 55.812, 1935),
      zone('luzhniki', '哈莫夫尼基与麻雀山', 'mix', 37.505, 55.690, 37.598, 55.738, 1935),
      zone('vdnkh', '全俄展览中心与北城', 'mix', 37.530, 55.804, 37.722, 55.895, 1946),
      zone('izmailovo', '伊兹迈洛沃与东城工业区', 'ind', 37.716, 55.720, 37.850, 55.850, 1946),
      zone('cheremushki', '切廖穆什基与西南新区', 'res', 37.430, 55.585, 37.624, 55.696, 1955),
      zone('se', '科洛缅斯科耶与东南区', 'res', 37.618, 55.595, 37.850, 55.726, 1960),
      zone('tushino', '图希诺与西城新区', 'res', 37.340, 55.692, 37.536, 55.885, 1965),
    ],
    defaultRegion: { id: 'outer', name: '莫斯科环城外围', open: 1975, plan: 'res' },
    bg: {
      name: '有轨电车、无轨电车与市郊铁路',
      share: [[1935, 0.44], [1945, 0.50], [1960, 0.36], [1980, 0.30], [2000, 0.28], [2025, 0.30]],
      speed: [[1935, 10], [1955, 13], [1980, 16], [2016, 22]],
      wait: [[1935, 6], [1960, 6], [1990, 7], [2020, 6]],
      fare: [[1935, 0.05], [1960, 0.05], [1995, 0.12], [2025, 0.35]],
    },
    briefing: {
      lead: '1935 年的莫斯科拥有 365 万人口，九座尽头式火车站环绕花园环路，地表有轨电车早已不堪重负。你需要从索科尔尼基经三站广场与红场修通第一条地铁，在低廉的一票制与深埋「地下宫殿」高造价之间稳步推进百年扩网。',
      modes: [
        ['metro', '地铁', '尚无地铁。第一条红线由你亲手规划，深埋地下站台（B2/B3）与大理石站厅造价高昂，但客流承载力极强。'],
        ['tram', '有轨与无轨电车', '覆盖老城与环路的主力地面公交，票价低廉但车速较慢、高峰拥挤。'],
        ['rail', '九大火车站与市郊铁路', '九座尽头式火车站汇集大量市郊与长途客流，亟待放射线与 5 号环线串联疏解。'],
        ['road', '环路与放射干道', '花园环路与辐射干道勾勒出莫斯科经典环形放射格局，后期小汽车增长将推高路面拥堵。'],
      ],
    },
    railYears: {}, roadYears: {}, bridgeYears: {}, bridgeDefaultYear: 1935, simRoads: [],
    traits: [
      { use: 'guard', level: 'light', icon: 'building', label: '克里姆林宫保护区', guards: [{ lm: 'ms_kremlin', r: 0.9 }],
        why: '克里姆林宫与红场是莫斯科的历史核心，所有穿越核心区的地铁线路均需走地下。' },
      { use: 'tourism', star: true, icon: 'camera', label: '地下宫殿与红场古迹', text: '红场、大剧院与全俄展览中心带来稳定客流，高规格地下站台能从容承接高峰换乘',
        why: '莫斯科地铁以深埋大理石「地下宫殿」闻名，红场、大剧院、特列季亚科夫画廊与全俄展览中心构成了庞大的观光与文化客流。' },
      { use: 'megaEvent', level: 'mid', star: true, icon: 'stadium', label: '1980 年莫斯科奥运会', text: '1974 年获主办权后专项拨款增加，提前连通卢日尼基可获得额外加成',
        bid: { y: 1974, m: 10, title: '莫斯科获得 1980 年奥运会主办权', desc: '10 月国际奥委会投票确定莫斯科主办第 22 届夏季奥运会，卢日尼基体育场与城市轨道建设全面提速。' }, open: [1980, 7],
        foresight: { id: 'ms-oly', level: 'mid', at: 'ms_luzhniki', ym: [1974, 11], before: 1974, r: 6, region: 'luzhniki', title: '奥运主场馆定在卢日尼基',
          hit: '奥运主场馆定在卢日尼基，早已通车的{st}站让赛事与日常通勤顺畅衔接。', miss: '奥运主场馆定在卢日尼基，这里还没有地铁，开幕前六年必须补上。' },
        why: '1980 年夏季奥运会主会场设在莫斯科河大弯处的卢日尼基体育场，促成了多条放射线延伸与换乘枢纽扩容。' },
      { use: 'megaEvent', level: 'light', icon: 'stadium', label: '2018 年俄罗斯世界杯',
        bid: { y: 2010, m: 12, title: '俄罗斯获得 2018 年世界杯主办权', desc: '莫斯科卢日尼基体育场将承办开幕式与决赛，城市加速外环与机场走廊建设。' }, open: [2018, 6],
        why: '2018 年国际足联世界杯开幕式与决赛在卢日尼基举行，带动了大环线与中央环线换乘改造。' },
      { use: 'newDistrict', star: true, icon: 'building', label: '切廖穆什基与莫斯科城', text: '1955 年西南「赫鲁晓夫楼」大潮与 1995 年莫斯科城商务区先后崛起，单核老城向多核都会演进',
        why: '1950 年代切廖穆什基开启了大规模工业化住宅建设，1990 年代末莫斯科城国际商务中心兴起，重塑了西部通勤走廊。' },
      { use: 'austerity', level: 'light', label: '1990 年代经济转轨紧缩', on: { y: 1992, m: 1, title: '财政转轨与拨款收缩', desc: '苏联解体后市政预算骤减，多条在建延长线放缓进度，运营须精打细算。' }, years: 5,
        why: '1990 年代初俄罗斯经济转轨期间，莫斯科地铁建设拨款大幅缩减，直到 2000 年代后才重启高速扩张。' },
      { use: 'crossing', label: '莫斯科河', why: '莫斯科河蜿蜒穿过全城，多条放射线与环线需反复跨河掘进深埋隧道或架设公铁两用桥。' },
      { use: 'finance', flavor: 'ru' },
    ],
    stages: [[1941, '卫国战争与防空'], [1950, '大环线与地下宫殿'], [1955, '赫鲁晓夫楼与大扩张'], [1980, '莫斯科奥运'], [1992, '转轨与莫斯科城'], [2016, '双环大都会']],
    stageLast: '模拟未来',
    eras: [
      { id: 'ms-e1', from: 1935, name: '地下宫殿起步', tag: '史实',
        summary: '1935 年 5 月莫斯科第一条地铁通车，从索科尔尼基经三站广场与红场直抵文化公园；九大尽头式火车站环绕老城，放射干线急需在红场与花园环路之间建立大换乘。',
        grow: { pop: { kremlin: 0.7, sokolniki: 1.5, arbat: 1.3, zamosk: 1.3, taganka: 1.4, tverskaya: 1.4, luzhniki: 1.2 },
          jobs: { kremlin: 1.5, sokolniki: 1.4, tverskaya: 1.4, zamosk: 1.3 } },
        corridors: [{ a: 'sokolniki', b: 'kremlin', f: 1.2 }, { a: 'arbat', b: 'kremlin', f: 1.15 }],
        goals: [{ id: 'ms-g1', type: 'connect', months: 48, reward: 650, title: '第一条红线', desc: '连通索科尔尼基、共青团三站广场与猎人商行（红场），打通首条地下动脉。', anchors: [anchor('索科尔尼基', 3), anchor('共青团三站广场', 3), anchor('猎人商行', 3)] }] },
      { id: 'ms-e2', from: 1941, name: '卫国战争与战时防空', tag: '史实',
        summary: '1941 年战火逼近莫斯科，深埋地铁站成为数十万市民的防空掩体与战时指挥所；即使在最艰难的 1943 年，通往汽车厂的隧道依然逆势通车。',
        grow: { pop: { kremlin: 0.5, zamosk: 1.2, taganka: 1.1, sokolniki: 1.0 },
          jobs: { zamosk: 1.6, taganka: 1.4, kremlin: 1.0 } },
        corridors: [{ a: 'zamosk', b: 'kremlin', f: 1.2 }],
        goals: [{ id: 'ms-g2', type: 'connect', months: 48, reward: 800, title: '战时军工走廊', desc: '打通红场南下至帕维列茨站与汽车厂的地下干线，保障战时生产通勤。', anchors: [anchor('猎人商行', 3), anchor('帕维列茨站', 3), anchor('汽车厂', 4)] }] },
      { id: 'ms-e3', from: 1946, name: '大环线与七姐妹时代', tag: '史实',
        summary: '战后莫斯科兴建 5 号环线（科利采瓦亚线），一次性串联七座尽头式火车站，彻底缓解红场中心区的换乘过载；麻雀山莫大主楼与全俄展览中心成为新地标。',
        grow: { pop: { vdnkh: 2.2, izmailovo: 2.0, luzhniki: 1.8, tverskaya: 1.3, sokolniki: 1.2 },
          jobs: { kremlin: 1.2, luzhniki: 1.8, vdnkh: 1.7, izmailovo: 1.5 } },
        corridors: [{ a: 'vdnkh', b: 'sokolniki', f: 1.15 }, { a: 'luzhniki', b: 'kremlin', f: 1.15 }],
        goals: [{ id: 'ms-g3', type: 'connect', months: 60, reward: 1100, title: '环线串联火车站', desc: '用地铁连起共青团三站广场、库尔斯克站、帕维列茨站与基辅站，为市中心分流。', anchors: [anchor('共青团三站广场', 3), anchor('库尔斯克站', 3), anchor('帕维列茨站', 3), anchor('基辅站', 3)] }] },
      { id: 'ms-e4', from: 1955, name: '赫鲁晓夫楼与大扩张', tag: '史实',
        summary: '1955 年起切廖穆什基与东南、西北大片预制板住宅区拔地而起，车站设计从大理石地下宫殿转向实用经济，放射线向环城公路快速延伸。',
        grow: { pop: { cheremushki: 3.4, se: 2.8, tushino: 2.6, vdnkh: 1.8, izmailovo: 1.8, kremlin: 0.3 },
          jobs: { kremlin: 1.1, tverskaya: 1.3, cheremushki: 1.4, se: 1.5, tushino: 1.4 } },
        corridors: [{ a: 'cheremushki', b: 'kremlin', f: 1.25 }, { a: 'se', b: 'taganka', f: 1.2 }],
        goals: [{ id: 'ms-g4', type: 'connect', months: 60, reward: 1300, title: '西南住宅区进城', desc: '切廖穆什基人口激增。用地铁连通十月广场、麻雀山与切廖穆什基。', anchors: [anchor('十月广场', 3), anchor('麻雀山与莫大', 4), anchor('切廖穆什基', 4)] }] },
      { id: 'ms-e5', from: 1980, name: '奥运盛会与经济转轨', tag: '史实',
        summary: '1980 年莫斯科奥运会迎来客流高峰；1990 年代苏联解体与财政转轨让扩建一度放缓，但 1995 年动工的莫斯科城正在西部河畔孕育新的金融核心。',
        grow: { pop: { outer: 2.6, cheremushki: 1.8, tushino: 1.8, se: 1.8, mcity: 1.5, kremlin: 0.25 },
          jobs: { mcity: 4.5, kremlin: 1.1, tverskaya: 1.3, arbat: 1.3 } },
        corridors: [{ a: 'mcity', b: 'arbat', f: 1.25 }, { a: 'outer', b: 'kremlin', f: 1.15 }],
        goals: [{ id: 'ms-g5', type: 'connect', months: 60, reward: 1600, title: '莫斯科城商务枢纽', desc: '莫斯科国际商务中心崛起。用地铁连接基辅站、莫斯科城与白俄罗斯站。', anchors: [anchor('基辅站', 3), anchor('莫斯科城', 3), anchor('白俄罗斯站', 3)] }] },
      { id: 'ms-e6', from: 2010, name: '千万都会与大环线时代', tag: '史实',
        summary: '人口突破千万，放射线末端换乘压力沉重；中央环线（MCC）与世界最长的大环线（BCL）相继贯通，将莫斯科推入多环换乘时代。',
        grow: { pop: { outer: 3.0, tushino: 1.6, se: 1.6, cheremushki: 1.4, vdnkh: 1.4 },
          jobs: { mcity: 3.2, tverskaya: 1.4, vdnkh: 1.4, zamosk: 1.3 } },
        corridors: [{ a: 'tushino', b: 'mcity', f: 1.2 }, { a: 'outer', b: 'mcity', f: 1.2 }],
      },
    ],
    // 完整百年历史事件链（含财政/造价/客流联动）
    events: [
      [1935, 5, '莫斯科首条地铁通车', '5 月 15 日索科尔尼基至文化公园首线开通，市民涌入大理石地下宫殿体验地铁，市政拨款随即加码。', { months: 18, grant: 1.25 }],
      [1938, 3, '二期工程与地下宫殿热潮', '阿尔巴特线与高尔基放射线相继建设，深埋地下站台（B2 / B3 层）成为莫斯科标志。'],
      [1941, 6, '卫国战争爆发', '6 月 22 日苏德战争全面爆发，财政优先转向国防，地铁拨款大幅收紧、施工成本上涨。', { months: 20, grant: 0.45, cost: 1.35 }],
      [1941, 10, '莫斯科保卫战 · 地下防空掩体', '德军逼近城郊，马雅可夫斯基等深埋车站化作防空掩体与战时指挥所；地铁昼间坚持运营，维系全城命脉。', { months: 12, grant: 0.55, cost: 1.25 }],
      [1943, 1, '战时逆势通车至汽车厂', '在战火中建成的莫斯科河畔线通往军工汽车厂，士气大振，建设经费逐步恢复。', { months: 18, grant: 0.9 }],
      [1945, 5, '卫国战争胜利与战后重建', '5 月胜利日到来，莫斯科启动宏大的战后重建与 5 号环线筹备，中央专项拨款大幅提升。', { months: 36, grant: 1.35 }],
      [1950, 1, '5 号环线首段通车', '科利采瓦亚环线首段投入运营，规划串联全城七大火车站，大幅缓解红场核心区换乘拥堵。'],
      [1953, 9, '麻雀山莫斯科国立大学落成', '斯大林「七姐妹」之首的莫大主楼启用，西南高教与科研通勤客流迅速攀升。'],
      [1954, 3, '5 号环线全线闭环', '大环线彻底合龙，放射线加环线的经典莫斯科格局正式定型。'],
      [1955, 11, '切廖穆什基与住宅工业化', '《反对建筑设计中的铺张浪费》颁布，西南大片「赫鲁晓夫楼」兴建，车站转为实用浅埋与经济设计，单位造价阶段性下调。', { finance: { months: 48, cost: 0.85, grant: 1.1 }, grow: { region: ['cheremushki', 'se', 'tushino'], pop: 0.45, jobs: 0.15, years: 8 } }],
      [1961, 4, '加加林飞向太空', '人类首次载人航天成功，全城欢庆，莫斯科科研与高校园区迎来新一轮扩建。', { finance: { months: 12, grant: 1.15 } }],
      [1974, 10, '获得 1980 年奥运会主办权', '国际奥委会确定莫斯科主办 1980 年夏季奥运会，卢日尼基与交通配套获得长期专项拨款。', { finance: { months: 68, grant: 1.25 } }],
      [1980, 7, '1980 年莫斯科奥运会开幕', '卢日尼基体育场迎来全球宾客，全市地铁客流创下新高。'],
      [1991, 12, '苏联解体与经济转轨', '财政体制剧烈转型，市政建设拨款骤降，通胀抬升，新线建设进入紧缩期。', { finance: { months: 60, grant: 0.5, cost: 1.2 } }],
      [1995, 6, '莫斯科城商务区破土动工', '莫斯科河西岸的现代摩天大楼群启动建设，未来将成为新的金融与就业中心。', { grow: { region: 'mcity', jobs: 0.8, pop: 0.25, years: 10 } }],
      [2005, 1, '千万人口与新世纪大扩张', '莫斯科人口突破千万、路面严重拥堵，市政府重启大规模地铁建设投资。', { finance: { months: 60, grant: 1.3 } }],
      [2016, 9, '莫斯科中央环线（MCC）开通', '既有铁路小环改造为现代城轨环线，外围放射线之间的换乘压力明显减轻。'],
      [2018, 6, '2018 年俄罗斯世界杯', '卢日尼基体育场承办世界杯开幕式与决赛，轨道交通迎来国际大客流考验。', { finance: { months: 3, grant: 1.2 } }],
      [2023, 3, '大环线（BCL）全线闭环', '全长 70 公里的世界最长地铁环线合龙，莫斯科正式迈入双环多核大都会时代。'],
    ].map(function (e) {
      const fx = e[4] ? (e[4].finance || e[4].grow ? e[4] : { finance: e[4] }) : null;
      return Object.assign({ y: e[0], m: e[1], title: e[2], desc: e[3], tag: '史实' }, fx ? { fx: fx } : {});
    }),
    histTasks: [
      { id: 'ms01', type: 'connect', title: '第一条红线：索科尔尼基到红场', appear: [1935, 1], deadline: [1940, 12], reward: 700,
        desc: '沿莫斯科历史首线走廊，连通索科尔尼基、共青团三站广场、猎人商行（红场）与文化公园。',
        anchors: ['索科尔尼基', '共青团三站广场', '猎人商行', '文化公园'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms02', type: 'connect', title: '阿尔巴特与基辅火车站', appear: [1936, 1], deadline: [1942, 12], reward: 680,
        desc: '向西穿过阿尔巴特老街并跨过莫斯科河，把基辅火车站接入红场线网。',
        anchors: ['猎人商行', '阿尔巴特', '基辅站'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms03', type: 'connect', title: '特维尔大街与白俄罗斯站', appear: [1937, 1], deadline: [1944, 12], reward: 720,
        desc: '沿特维尔大街向西北推进，连通红场、马雅可夫斯基与白俄罗斯火车站。',
        anchors: ['猎人商行', '马雅可夫斯基', '白俄罗斯站'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms04', type: 'connect', title: '战时动脉：南下汽车厂', appear: [1941, 6], deadline: [1947, 12], reward: 850,
        desc: '战时军工通勤刻不容缓。向南跨河连通中国城、帕维列茨火车站与汽车厂。',
        anchors: ['中国城', '帕维列茨站', '汽车厂'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms05', type: 'connect', title: '5 号环线：串联五大铁路枢纽', appear: [1948, 1], deadline: [1958, 12], reward: 1350,
        desc: '让白俄罗斯站、共青团三站广场、库尔斯克站、帕维列茨站与基辅站相互连通，分流中心区换乘压力。',
        anchors: ['白俄罗斯站', '共青团三站广场', '库尔斯克站', '帕维列茨站', '基辅站'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms06', type: 'connect', title: '麻雀山与莫斯科国立大学', appear: [1952, 1], deadline: [1962, 12], reward: 950,
        desc: '跨过莫斯科河大弯，把文化公园、卢日尼基与麻雀山莫大主楼连入线网。',
        anchors: ['文化公园', '卢日尼基', '麻雀山与莫大'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms07', type: 'connect', title: '全俄展览中心北延', appear: [1952, 1], deadline: [1964, 12], reward: 1050,
        desc: '沿和平大道向北延伸，连接和平大道、里加火车站与全俄展览中心（VDNKh）。',
        anchors: ['和平大道', '里加站', '全俄展览中心'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms08', type: 'connect', title: '切廖穆什基新区进城', appear: [1956, 1], deadline: [1968, 12], reward: 1150,
        desc: '西南大规模住宅区急需大运量轨道。连通十月广场与切廖穆什基。',
        anchors: ['十月广场', '切廖穆什基'].map(function (n) { return anchor(n, 4); }) },
      { id: 'ms09', type: 'connect', title: '莫斯科城金融走廊', appear: [1996, 1], deadline: [2008, 12], reward: 1500,
        desc: '莫斯科城写字楼群加速成型。连通基辅站、莫斯科城与克拉斯诺普列斯尼亚。',
        anchors: ['基辅站', '莫斯科城', '克拉斯诺普列斯尼亚'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms10', type: 'coverage', title: '双环大都会地铁网', appear: [2012, 1], deadline: [2026, 12], reward: 2200,
        desc: '随着外环与各放射线合龙，让全城步行 15 分钟地铁覆盖率达到 26%。', target: 0.26 },
    ],
    dynTasks: [
      { id: 'ms-d1', type: 'connect', from: [1938, 1], to: [1960, 12], title: '伊兹迈洛沃东城通勤', months: 36, reward: 800,
        desc: '东部工业区与公园客流上升，用地铁连通库尔斯克站与伊兹迈洛沃。',
        anchors: [anchor('库尔斯克站', 3), anchor('伊兹迈洛沃', 4)] },
      { id: 'ms-d2', type: 'connect', from: [1958, 1], to: [1985, 12], title: '图希诺西北走廊', months: 36, reward: 950,
        desc: '西北住宅区通勤压力凸显，用地铁连通白俄罗斯站、隼站与图希诺。',
        anchors: [anchor('白俄罗斯站', 3), anchor('隼站', 4), anchor('图希诺', 4)] },
      { id: 'ms-d3', type: 'connect', from: [1960, 1], to: [1988, 12], title: '科洛缅斯科耶南延', months: 36, reward: 900,
        desc: '莫斯科河南岸居民区不断外扩，连通汽车厂与科洛缅斯科耶。',
        anchors: [anchor('汽车厂', 3), anchor('科洛缅斯科耶', 4)] },
      { id: 'ms-d4', type: 'connect', from: [1972, 1], to: [2005, 12], title: '塔甘卡与东南住宅带', months: 36, reward: 950,
        desc: '东南方向客流密集，用地铁连通塔甘卡与柳布利诺。',
        anchors: [anchor('塔甘卡', 3), anchor('柳布利诺', 4)] },
    ],
    scenarios: [
      { id: 'ms-sc1', type: 'budgetConnect', theme: '地下宫殿', from: [1936, 1], to: [1952, 12],
        title: '地下宫殿 · 红场首线', desc: '在 60 个月内用有限预算打通索科尔尼基、三站广场、红场与文化公园。',
        months: 60, rewardMonths: 4, budgetX: 1.25,
        anchors: ['索科尔尼基', '共青团三站广场', '猎人商行', '文化公园'].map(function (n) { return anchor(n, 3); }) },
      { id: 'ms-sc2', type: 'regionCov', theme: '环线破局', from: [1946, 1], to: [1970, 12],
        title: '环线破局 · 串联火车站', desc: '48 个月内让克里姆林宫老城、三站广场、库尔斯克与帕维列茨片区综合覆盖率达到 32%。',
        months: 48, rewardMonths: 5, areaName: '内环老城与火车站群', target: 0.32, regions: ['kremlin', 'sokolniki', 'taganka', 'zamosk'] },
    ],
  };

  // 以巴黎/柏林成本结构为基准，按莫斯科深埋「地下宫殿」高造价与苏联低票价（5 戈比）史实校准
  const base = CM.MAP_LIST.find(function (m) { return m.id === 'pa'; }).cfg;
  const levels = [[1935, 1], [1950, 1.25], [1970, 1.5], [1990, 2.2], [2000, 4.5], [2025, 9.0], [2050, 14.0], [2300, 26.0]];
  const inflation = levels.slice(1).map(function (p, i) { return [levels[i][0], Math.pow(p[1] / levels[i][1], 1 / (p[0] - levels[i][0])) - 1]; });
  const scaleStation = function (st, k) {
    const out = {};
    for (const lv in st) {
      out[lv] = {};
      for (const sz in st[lv]) out[lv][sz] = Math.round(st[lv][sz] * (lv === 'underground' ? k : 1.15));
    }
    return out;
  };
  const cfg = {
    W: geo.w, H: geo.h, ZONE: 4, START: { y: 1935, m: 1, d: 1, minute: 360 }, econBase: 1935,
    money: { code: 'RUB', unit: '卢布', wan: '万卢布', yi: '亿卢布', sym: '₽' },
    growth: Object.assign({}, CM.CFG.growth, {
      popCurve: [[1935, 3.65e6], [1950, 4.65e6], [1960, 6.05e6], [1980, 8.15e6], [1995, 8.95e6], [2010, 11.5e6], [2025, 13.1e6], [2050, 14.2e6], [2300, 15.0e6]],
      jobsRatio: [[1935, 0.48], [1960, 0.52], [1990, 0.54], [2025, 0.57]],
      histEnd: 2025,
    }),
    cost: Object.assign({}, base.cost, {
      trackPerKm: { underground: 460, surface: 95, elevated: 220 },
      riverPerKm: { underground: 560, surface: 210, elevated: 220 },
      station: base.cost.station ? scaleStation(base.cost.station, 1.45) : base.cost.station,
      inflation: inflation,
    }),
    ops: Object.assign({}, base.ops, {
      carKmCost: (base.ops.carKmCost || 0.00003) * 2.4,
      stationDaily: { S: 0.014, M: 0.025, L: 0.042, XL: 0.072 },
      inflation: inflation,
    }),
    // 苏联时期著名的 5 戈比（0.05 卢布）低廉一票制：运营大致收支平衡，扩网主要依靠国家与市政专项拨款
    fareDefault: { mode: 'flat', flat: 0.05, dist: false },
    fareRange: { min: 0, max: 0.35, step: 0.01, scale: true },
    road: base.road,
    choice: Object.assign({}, base.choice, {
      vot: [[1935, 0.42], [1960, 0.85], [1990, 2.2], [2020, 9.0], [2050, 17]],
      carCostPerKm: [[1935, 0.08], [1970, 0.16], [2000, 0.35], [2030, 0.55]],
      parking: [[1935, 0], [1970, 0.4], [2000, 2.8], [2030, 5.5]],
    }),
    economy: Object.assign({}, CM.CFG.economy, {
      startFunds: 3200,
      grantBase: [[1935, 55], [1950, 95], [1975, 190], [2005, 420], [2030, 750]],
      debtLimit: -2600,
      rewardScale: 0.012,
    }),
    macro: {
      histEnd: 2050,
      infl: inflation.map(function (p) { return [p[0], p[1]]; }),
      area: '莫斯科及环城近郊', region: '俄罗斯', gdp0: 520000,
      revRatio: [[1935, 0.07], [2000, 0.16]], revElastic: 1.3,
      prod: [[1935, 0.02], [1960, 0.018], [1991, -0.01], [2000, 0.018], [2030, 0.008]],
    },
  };

  const desc = '从红场与索科尔尼基起步，修建深埋大理石「地下宫殿」，用放射干线与双环破局千万级大都会。';
  const intro = '1935 年的莫斯科正站在现代地铁史的起点：九座尽头式火车站环绕在花园环路沿线，莫斯科河蜿蜒穿过老城，地表有轨电车早已不堪重负。你将从索科尔尼基经三站广场与红场修通第一条地铁，利用 B2/B3 深埋站台打造「地下宫殿」；随后直面 1941 年卫国战争的防空考验与战时军工走廊，在战后用 5 号环线串联各大火车站破解中心换乘瓶颈，接着迎接 1955 年切廖穆什基住宅大潮、1980 年莫斯科奥运会、1990 年代财政转轨与莫斯科城金融中心崛起，直至建成千万人口的双环巨网。';

  CM.MAP_LIST.push({
    id: 'mow',
    name: '莫斯科',
    title: '莫斯科 · 1935',
    sub: '社区地图 · 1935 年起 · 卢布',
    region: '俄罗斯',
    scenario: 'mow-1935',
    kind: 'real',
    mapVersion: 1,
    modes: ['challenge', 'free'],
    difficulty: 3,
    desc: desc,
    intro: intro,
    tagline: '从红场地下宫殿到放射与双环巨网',
    tags: ['无地铁开局', '深埋地下宫殿', '战时防空', '放射与双环'],
    facts: [
      ['范围', '52 km × 48 km'],
      ['起始', '1935 年'],
      ['人口', '约 365 万（至 1310 万）'],
      ['货币', '卢布'],
      ['模式', '经营挑战 / 自由建造'],
    ],
    features: [
      ['metro', '深埋地下宫殿与叠层', '红场核心区与跨河干线适合结合深埋 B2/B3 站台与上下叠层布局，高密度承接多线换乘大客流。'],
      ['building', '卫国战争与百年事件链', '历经 1941 战时防空与军工通车、1955 切廖穆什基住宅潮、1980 奥运、1991 转轨紧缩与 2018 世界杯。'],
      ['route', '放射干线与双环破局', '九座尽头式火车站环绕老城，先放射、再以 5 号环线与外围大环线串联分流，体验最经典的环放线网。'],
      ['wave', '莫斯科河与多核演进', '莫斯科河蜿蜒穿城，城市重心从克里姆林宫老城逐步延伸至麻雀山莫大、全俄展览中心与莫斯科城。'],
    ],
    highlights: [
      [1935, '莫斯科首条地铁通车', 5],
      [1938, '二期工程与地下宫殿热潮', 3],
      [1941, '卫国战争爆发', 6],
      [1941, '莫斯科保卫战 · 地铁防空', 10],
      [1943, '战时逆势通车至汽车厂', 1],
      [1945, '卫国战争胜利与战后重建', 5],
      [1950, '5 号环线首段通车', 1],
      [1953, '麻雀山莫大主楼落成', 9],
      [1954, '5 号环线全线闭环', 3],
      [1955, '切廖穆什基住宅大潮', 11],
      [1974, '获得 1980 年奥运会主办权', 10],
      [1980, '莫斯科奥运会开幕', 7],
      [1991, '苏联解体与经济转轨', 12],
      [1995, '莫斯科城商务区动工', 6],
      [2016, '中央环线（MCC）开通', 9],
      [2018, '俄罗斯世界杯开幕', 6],
      [2023, '大环线（BCL）全线闭环', 3],
    ],
    geo: geo,
    data: data,
    cfg: cfg,
    cam: { cx: 104, cy: 96, zoom: 17 },
  });
})(window.CM);
