'use strict';
// 嘉定 · 1980 架空剧本（大嘉定—边和都市带，地图 id = jd）。
// 设定：明乡人（陈上川、杨彦迪）开埠农耐大铺与西贡、河仙鄚氏经营南圻后，南洋华商主导大嘉定都市圈现代建设。
// 地理来自 OpenStreetMap（geo_jd.js，WGS-84 投影，250 m/格，244 × 232 格），地名与行政区划均做南洋河仙/明乡风格深度重构。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.jd; if (!G) return;
  const P = G.proj, ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const poly = function (pts) { return pts.map(function (p) { return ll(p[0], p[1]); }); };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r }; };

  const buildMaskCenters = function (maskList) {
    const KMC = 4, MD = 3.0;
    const out = [], seen = new Map();
    for (const e of maskList) {
      const p = ll(e[0], e[1]);
      const A = e[2], ar = e[3] || 1;
      const rx = Math.sqrt(A * ar / Math.PI) * KMC, ry = Math.sqrt(A / ar / Math.PI) * KMC;
      for (let y = Math.floor(p[1] - ry); y <= Math.ceil(p[1] + ry); y++) {
        if (y < 0 || y >= 232) continue;
        for (let x = Math.floor(p[0] - rx); x <= Math.ceil(p[0] + rx); x++) {
          if (x < 0 || x >= 244) continue;
          const t = Math.hypot((x + 0.5 - p[0]) / rx, (y + 0.5 - p[1]) / ry);
          if (t > 1) continue;
          // 椭圆内保留自然中心→边缘梯度，但边缘保持高权重以确保全部过 2600 建成区门槛、不留农村高人口裙边
          const w = Math.pow(1 - 0.55 * t * t, 0.85) * MD, cs = 0.0625;
          const pop = e[4] * w * cs, jobs = e[5] * w * cs;
          const k = x + ':' + y, cur = seen.get(k);
          if (cur) { if (pop > cur.pop) cur.pop = pop; if (jobs > cur.jobs) cur.jobs = jobs; continue; }
          const o = { x: x + 0.5, y: y + 0.5, pop: pop, jobs: jobs, r: 0.09 };
          seen.set(k, o); out.push(o);
        }
      }
    }
    return out;
  };

  const data = {
    // 底图铁路去重：南北铁路已做成大明国铁实体线路（站间折点取自同一条真实铁路），按段序号隐藏重合的底图铁路
    baseRailHideIdx: [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 14, 32, 35, 63, 64, 65, 66, 67, 110, 112, 113, 114, 115, 116, 117, 125, 126, 127, 128, 130, 133, 141, 143, 146, 148, 153, 154, 155, 157, 158, 159, 160, 162],
    city: '嘉定', saveName: '嘉定',
    traits: [
      { use: 'crossing', star: true, icon: 'bridge', label: '双江水网', text: '嘉定江与农耐江交汇穿过都市带，河涌密布，跨江桥隧与堤岸水上枢纽并重',
        why: '嘉定西有堤岸双涌、东有守添跨江天堑、东北有农耐江护卫大铺老城，跨江通道决定了都市圈扩张速度。' },
      { use: 'relocate', star: true, icon: 'building', label: '堤岸老埠与东岸新城', text: '1980 年人口与商贸集中在嘉定老城、堤岸唐人埠与农耐大铺，之后向守添金融城与南堤新埠疏散',
        why: '跨过嘉定江东岸后，守添金融城与吉莱深水港成为全城新引擎，南堤与守德大学城则带动南北通勤走廊。' },
      { use: 'transition', star: true, level: 'mid', icon: 'factory', label: '南洋商埠转型', text: '传统轻工与河港贸易逐步外迁至顺安、以安、新造工埠，老城转向金融与现代服务业',
        why: '以安—顺安—美福北翼产业走廊承接制造业外溢，大埠中区与守添集中航运金融总部。' },
      { use: 'finance', flavor: 'cn' },
      { use: 'foresight', level: 'mid', label: '守添提前布局', id: 'jd-shoutian', at: 'jd_shoutian', ym: [1992, 9], before: 1991, r: 7, region: 'jd_st',
        title: '守添金融特区剪彩',
        hit: '嘉定江东岸的守添金融特区正式剪彩，早已跨江设站的{st}站让银行与航运总部第一时间落户东岸。',
        miss: '守添金融特区正式剪彩，但东岸尚无直达地铁，跨江通勤只能挤在桥上。',
        why: '河清年间帝国议会批准嘉定江东岸金融特区规划，提前跨江接驳可抢占商务核开发红利。' },
      { use: 'foresight', level: 'light', label: '万国博览会提前布局', id: 'jd-expo', at: 'jd_nantie', ym: [2006, 11], before: 2005, r: 7, region: 'jd_nt',
        title: '嘉定南洋万国博览会开幕',
        hit: '南洋万国博览会在南堤会展中心开幕，早已通车的{st}站直接承接了八方来客。',
        miss: '南洋万国博览会在南堤开幕，会场周边尚缺大运量轨道直达。',
        why: '弘泰五年南洋万国博览会落户南堤新埠与守添，提前通车将带动南部新城长期跃升。' },
      { use: 'foresight', level: 'mid', label: '隆城空港提前布局', id: 'jd-lth', at: 'jd_lth', ym: [2015, 10], before: 2013, r: 8, region: 'jd_lt',
        title: '隆城国际机场通航',
        hit: '东翼隆城国际机场正式启航，提前延伸到位的{st}站让双机场门户一开港便与主城高效连通。',
        miss: '隆城国际机场启航，但东翼走廊尚未通达轨道，机场客流仍需依赖公路接驳。',
        why: '东翼隆城枢纽空港建成后分流新山机场压力，提前延伸至农耐东岸可显著放大空港带动效应。' },
    ],
    stages: [[1988, '绍明朝 · 慈济安居'], [2002, '河清朝 · 商埠腾飞'], [2018, '弘泰朝 · 双核时代']],
    stageLast: '永宁朝 · 成熟帝都',
    eras: [
      { id: 'jd-e1', from: 1980, name: '绍明朝 · 慈济安居', tag: '架空',
        summary: '奉明正统的大明南圻立宪帝国始终保持和平中立，绍明初年妥善安置邻国战火南渡的侨民与难民。堤岸、老城与平新安居新邨人口极密，正需第一条骨干地铁疏解拥堵。',
        grow: { pop: { jd_cl: 1.15, jd_bt: 1.30, jd_bh: 1.15 }, jobs: { jd_core: 1.15, jd_bt: 1.25, jd_bh: 1.15 } },
        demand: { decayHW: 0.90 },
        corridors: [{ a: 'jd_core', b: 'jd_cl', f: 1.35 }, { a: 'jd_core', b: 'jd_tb', f: 1.25 }] },
      { id: 'jd-e2', from: 1988, name: '河清朝 · 商埠腾飞', tag: '架空',
        summary: '河清帝登基后帝国议会通过《帝都铁道特许法》，南堤新埠、新顺保税港与守添金融特区相继开埠，1995 年邻国开放并重开北上国际铁路，老城客流加速跨江外溢。',
        grow: { pop: { jd_st: 1.25, jd_nt: 1.30, jd_sd: 1.22, jd_py: 1.18 }, jobs: { jd_st: 1.40, jd_nt: 1.30, jd_sd: 1.20, jd_py: 1.25 } },
        relocate: { pop: { jd_core: 0.0012, jd_cl: 0.0010 }, jobs: { jd_cl: 0.0008 } },
        demand: { decayHW: 1.05 },
        corridors: [{ a: 'jd_core', b: 'jd_st', f: 1.45 }, { a: 'jd_core', b: 'jd_nt', f: 1.30 }] },
      { id: 'jd-e3', from: 2002, name: '弘泰朝 · 双核时代', tag: '模拟',
        summary: '弘泰年间嘉定与农耐大铺（边和）彻底连片为双核帝都，承办南洋万国博览会并启航隆城国际机场，长距离跨城通勤与空港快轨成为骨架。',
        grow: { pop: { jd_bh: 1.25, jd_py: 1.22, jd_lt: 1.28 }, jobs: { jd_bh: 1.28, jd_py: 1.25, jd_lt: 1.32 } },
        demand: { decayHW: 1.18 },
        corridors: [{ a: 'jd_core', b: 'jd_bh', f: 1.35 }, { a: 'jd_sd', b: 'jd_bh', f: 1.30 }] },
      { id: 'jd-e4', from: 2018, name: '永宁朝 · 成熟帝都', tag: '模拟',
        summary: '永宁年间人口增速趋稳，重心转向老城加密、私铁与公营多制式协同，以及双机场高速直连与存量更新。',
        demand: { decayHW: 1.22 } },
    ],
    briefing: {
      lead: '1980 年正值大明南圻立宪帝国绍明元年：邻邦战乱期间帝国坚守和平中立，广纳南渡侨民安居立业。大埠中区、堤岸唐人埠与农耐大铺商贾云集，却尚未有一寸城市地铁。',
      modes: [
        ['metro', '地铁 / 轻轨', '1980 年尚无城市地铁，老城与堤岸亟需东西骨干线，守添跨江更是日后成败关键。'],
        ['rail', '大明国铁·南北铁路（已运营）', '既有南北铁路（嘉定总站—旧邑—平赵—神浪—以安—大铺—胡奈—壮奔）由独立国营铁道公司「大明国铁」自主运营；可在公司面板调整换乘协议或协商直通/收购。'],
        ['tram', '有轨电车', '堤岸唐人埠、大埠老街与守德大学城适合铺设有轨电车做加密接驳。'],
        ['bus', '巴士专线', '在跨江大桥与高架地铁修通前，先用巴士把新山机场、堤岸与各工埠串起来。'],
      ],
    },
    initialNetwork: {
      year: 1936,
      note: '大明国铁运营既有南北铁路（嘉定总站—大铺（边和）—壮奔 8 站）',
      companies: [
        { key: 'jd_metro', name: '嘉定地铁', color: '#0079b8', kind: 'existing' },
        { key: 'jd_nr', name: '大明国铁', color: '#7c5a38', kind: 'state_rail' },
      ],
      coRule: { xfer: 2 },
      lines: [{
        co: 'jd_nr', name: '南北铁路', color: '#7c5a38', type: 'surface', year: 1936, model: 'gen-steel', railway: true,
        stations: [
          ['嘉定总站', 94.60, 132.92, 'L', 1936, 'surface', []],
          ['旧邑', 98.14, 117.57, 'M', 1936, 'surface', [[92.08, 131.53], [91.94, 129.72]]],
          ['平赵', 110.96, 112.83, 'M', 1936, 'surface', [[99.79, 115.60]]],
          ['神浪', 127.31, 89.42, 'M', 1936, 'surface', [[113.98, 111.96], [118.98, 107.93], [123.94, 106.02], [127.01, 100.46]]],
          ['以安', 134.01, 77.75, 'M', 1936, 'surface', [[130.52, 82.18]]],
          ['大铺（边和）', 159.71, 57.66, 'L', 1936, 'surface', [[139.43, 71.35], [148.69, 68.97], [151.54, 69.68], [158.95, 66.40], [159.75, 65.25]]],
          ['胡奈', 194.10, 54.01, 'M', 1936, 'surface', [[160.16, 56.07], [164.13, 53.09], [176.41, 51.27], [191.54, 54.46]]],
          ['壮奔', 243.00, 61.80, 'M', 1936, 'surface', [[198.30, 52.11], [203.63, 52.02], [211.47, 56.25], [214.36, 59.04], [220.97, 62.60], [234.18, 60.18]]],
        ],
      }],
    },
    lineColorsNice: ['#c8102e', '#0066b3', '#e07a00', '#008c45', '#7b3fa0', '#0099a8', '#d94862', '#5b7c2b', '#a85520', '#1d4ed8', '#b45309', '#475569'],
    airport: null,
    regions: [
      // ---- 1980 年开局已开放的核心片区 ----
      { id: 'jd_core', admin: '嘉定府', name: '大埠中区·滨城商埠',
        district: ['大埠中区', '滨城商埠', '翁领桥', '新定坊', '饶禄坊', '春和坊', '棋盘街', '席坊港', '庆会坊', '永会坊'],
        open: 1980, island: true, plan: 'cbd', urban: true,
        note: '嘉定政商总汇：嘉定宫·帝国议会、滨城市场、嘉定总站与龙屋港码头均坐落于此。' },
      { id: 'jd_cl', admin: '堤岸府', name: '堤岸唐人埠（西大市）',
        district: ['堤岸唐人埠', '安东商市', '馆市坊', '平富坊', '富林坊', '平西大市', '平仙坊', '明凤坊', '平泰坊', '和平坊', '富寿坊', '和兴坊', '茉莉园', '延鸿坊', '正兴坊', '富定港', '平东坊'],
        open: 1980, island: true, plan: 'oldmix', urban: true,
        note: '粤潮闽琼会馆云集的百年唐人埠，商铺密布、河涌纵横，客流全城最旺。' },
      { id: 'jd_old', admin: '嘉定府', name: '嘉定老城·富润',
        district: ['嘉定老城', '平盛坊', '平利中', '盛美西', '平贵半岛', '富润坊', '桥桥坊', '德润坊'],
        open: 1980, island: true, plan: 'oldmix', urban: true,
        note: '嘉定府治老城与富润住宅带，连接大埠中区与北郊交通廊道。' },
      { id: 'jd_tb', admin: '新平府', name: '新山空港·旧邑',
        district: ['新和坊', '新山和', '新山空港', '七贤坊', '新平坊', '新山坊', '富盛坊', '富寿和', '新富坊', '新山二', '西盛坊', '安仁坊', '行通坊', '旧邑镇', '安会东', '通西会', '安会西'],
        open: 1980, island: true, plan: 'mix', urban: true,
        note: '新山国际机场所在的新平—旧邑连片城区，人口稠密且紧邻航空枢纽。' },
      { id: 'jd_bh', admin: '镇边府', name: '农耐大铺·镇边府',
        district: ['农耐大铺', '镇边府', '三协坊', '新朝坊', '长野坊', '隆兴坊', '福新坊', '三福坊', '奈坞坊'],
        open: 1980, island: true, plan: 'mix', urban: true,
        note: '明乡人陈上川开埠的农耐大铺老城（边和），与嘉定隔农耐江形成东北副中心。' },

      // ---- 1984–2002 年按年代/轨交先导分期开放的新区 ----
      { id: 'jd_bt', admin: '嘉定西府', name: '平新·新造工埠',
        district: ['安乐坊', '平兴和', '平新坊', '平治东', '新造工埠', '中美西', '东兴顺', '新泰协', '泰安坊', '安富东'],
        open: 1984, island: true, plan: 'resind',
        note: '西部新造工业园与平新居住新区，承接堤岸外溢产业与西向公路客流。' },
      { id: 'jd_sd', admin: '守德府', name: '守德文教城·高科园',
        district: ['守德文教城', '协平坊', '三平坊', '灵春高科', '福隆坊', '增仁富', '隆长坊', '隆福岛', '隆平坊'],
        open: 1985, island: true, plan: 'newtown',
        note: '东北守德文教与高科园区，南洋大学城与东岸快线沿线成长极。' },
      { id: 'jd_nt', admin: '南堤府', name: '南堤新埠·新顺保税港',
        district: ['富顺港', '新兴坊', '南堤新埠', '新顺保税港', '富美坊'],
        open: 1988, island: true, plan: 'newtown',
        note: '南部新规划的高标准滨水商住新城与新顺出口保税港区。' },
      { id: 'jd_py', admin: '平阳府', name: '顺安·以安·土龙木工埠',
        district: ['以安工埠', '东和大学城', '新东协', '顺安工埠', '赖烧瓷埠', '平和坊', '安富工埠', '顺交坊', '土龙木', '富利坊', '平阳新市', '正协坊', '新渊埠', '新庆坊', '永新坊', '新协坊', '富安坊', '西南坊', '和利坊', '泰和坊', '龙原坊'],
        open: 1990, island: true, plan: 'ind',
        note: '北翼制造与陶瓷产业带，串联以安、顺安与嘉定江上游的土龙木商埠。' },
      { id: 'jd_st', admin: '守添府', name: '守添金融城·吉莱深水港',
        district: ['守添金融城', '平征坊', '吉莱深水港'],
        open: 1992, island: true, plan: 'cbd',
        note: '嘉定江东岸跨江对望大埠中区的未来金融核心，与南侧吉莱深水港共同构筑东翼引擎。' },
      { id: 'jd_nb', admin: '南郊府', name: '芽皮港·平政南埠',
        district: ['芽皮港', '协福深水港', '平政南埠', '平兴社', '平利社', '新日社', '永禄社', '新永禄', '旭门北镇', '婆点市', '东盛社', '春泰山', '滨沥埠'],
        open: 1996, island: true, plan: 'resind',
        note: '南部芽皮深水港、平政南埠与西北旭门城镇群，远期市域快线走廊。' },
      { id: 'jd_lt', admin: '镇边南府', name: '仁泽新港·隆城空港',
        district: ['仁泽新港', '大福洲', '福安社', '隆城新埠', '福泰社', '平安社', '安福社', '壮奔坊', '安远社', '平明社', '治安坊', '新安社', '龙福社', '常新社'],
        open: 2002, island: true, plan: 'newtown',
        note: '农耐江东岸仁泽新港与远期隆城国际机场门户区。' },
    ],
    defaultRegion: { id: 'jd_outer', admin: '南圻外府', name: '嘉定外缘乡社', open: 2005, plan: 'resind', note: '大嘉定外缘城镇与田园带，弘泰年间全面纳入都市圈开发范围。' },
    districtTier: ['大埠中区·滨城商埠', '堤岸唐人埠（西大市）', '嘉定老城·富润', '新山空港·旧邑', '农耐大铺·镇边府', '平新·新造工埠', '守德文教城·高科园', '南堤新埠·新顺保税港', '顺安·以安·土龙木工埠', '守添金融城·吉莱深水港', '芽皮港·平政南埠', '仁泽新港·隆城空港'],
    districtOf: {
      jd_core: '大埠中区·滨城商埠',
      jd_cl: '堤岸唐人埠（西大市）',
      jd_old: '嘉定老城·富润',
      jd_tb: '新山空港·旧邑',
      jd_bh: '农耐大铺·镇边府',
      jd_bt: '平新·新造工埠',
      jd_sd: '守德文教城·高科园',
      jd_nt: '南堤新埠·新顺保税港',
      jd_py: '顺安·以安·土龙木工埠',
      jd_st: '守添金融城·吉莱深水港',
      jd_nb: '芽皮港·平政南埠',
      jd_lt: '仁泽新港·隆城空港',
      jd_outer: '嘉定外缘乡社',
    },
    districtLabels: [
      ['大埠中区', ['大埠中区']],
      ['堤岸唐人埠', ['堤岸唐人埠']],
      ['嘉定老城', ['嘉定老城']],
      ['新山·旧邑', ['旧邑镇']],
      ['守德文教城', ['守德文教城']],
      ['守添金融城', ['守添金融城']],
      ['南堤新埠', ['南堤新埠']],
      ['农耐大铺', ['农耐大铺']],
      ['顺安工埠', ['顺安工埠']],
      ['土龙木', ['土龙木']],
    ],
    rural: { pop: 4, jobs: 1 },
    plans: CM.DATA.plans,
    _maskCenters: buildMaskCenters,
    // 1980 年精确面积掩膜建成区（~250 km²，重叠取大不叠加，边界外即回落至真实农村，杜绝农村虚假地铁需求）
    centers: buildMaskCenters([
      // ---- 大嘉定核心连片（~148 km²） ----
      [10.7760, 106.7010, 22.0, 1.15, 62000, 48000],  // 大埠中区·滨城商埠
      [10.7530, 106.6620, 28.0, 1.20, 68000, 38000],  // 堤岸唐人埠（西大市）
      [10.8020, 106.6960, 24.0, 1.15, 52000, 28000],  // 嘉定老城·富润
      [10.8160, 106.6560, 22.0, 1.18, 46000, 28000],  // 新平·新山空港南
      [10.8400, 106.6740, 18.0, 1.15, 42000, 20000],  // 旧邑镇
      [10.7680, 106.6080, 18.0, 1.15, 32000, 22000],  // 平新·新造安居新邨
      [10.7620, 106.7080, 10.0, 1.25, 36000, 26000],  // 庆会·永会南岸
      [10.7740, 106.7240,  6.0, 1.15, 22000, 24000],  // 守添半岛起步
      // ---- 外围独立成片城镇与副中心（~102 km²） ----
      [10.9460, 106.8240, 26.0, 1.15, 38000, 28000],  // 农耐大铺·镇边府（边和）
      [10.9580, 106.8780, 10.0, 1.20, 22000, 18000],  // 边和东·三协—胡奈
      [10.8500, 106.7680, 16.0, 1.18, 28000, 22000],  // 守德文教城
      [10.9080, 106.7060, 12.0, 1.12, 24000, 20000],  // 顺安工埠
      [10.8960, 106.7580, 10.0, 1.12, 22000, 20000],  // 以安工埠
      [10.9800, 106.6520, 12.0, 1.10, 26000, 18000],  // 土龙木
      [10.7300, 106.7180,  9.0, 1.15, 22000, 18000],  // 南堤新埠
      [10.8860, 106.5940,  7.0, 1.10, 18000, 12000],  // 旭门北镇
      [10.6840, 106.5880,  6.0, 1.10, 18000, 12000],  // 平政南埠
      [10.6640, 106.7360,  5.0, 1.15, 16000, 14000],  // 芽皮·协福深水港
      [11.0280, 106.7740,  5.0, 1.10, 16000, 12000],  // 新渊埠
      [10.7460, 106.8680,  4.0, 1.15, 14000, 14000],  // 仁泽新港
      [10.7880, 106.9520,  5.0, 1.10, 16000, 12000],  // 隆城新埠
      [10.9420, 107.0020,  4.0, 1.10, 14000, 10000],  // 壮奔坊
      [10.6420, 106.4920,  4.0, 1.10, 14000, 10000],  // 滨沥埠
    ]),
    landmarks: [
      Object.assign(at(10.7769, 106.6955), { id: 'jd_gov', name: '嘉定宫·帝国议会', w: 180, d: 140, year: 1980, kind: 'civic', note: '立宪君主临朝仪典地与帝国议会、内阁中枢。' }),
      Object.assign(at(10.7725, 106.6980), { id: 'jd_benthanh', name: '滨城大市集', w: 160, d: 120, year: 1980, kind: 'mall', note: '大埠中区百年商业地标与巴士总站。' }),
      Object.assign(at(10.7532, 106.6612), { id: 'jd_tianhou', name: '堤岸天后宫大市', w: 200, d: 140, year: 1980, kind: 'temple', note: '粤潮闽琼五大帮会馆与唐人埠商贸核心。' }),
      Object.assign(at(10.7823, 106.6772), { id: 'jd_rail', name: '嘉定总站', w: 300, d: 140, year: 1980, kind: 'rail', note: '1980 年嘉定唯一国铁客运总站，经平赵、神浪通往大铺。' }),
      Object.assign(at(10.9508, 106.8263), { id: 'jd_bh_rail', name: '大铺（边和）站', w: 260, d: 120, year: 1980, kind: 'rail', note: '农耐大铺铁路枢纽，连接北线与嘉定主城。' }),
      Object.assign(at(10.8181, 106.6557), { id: 'jd_sgn', name: '新山国际机场', w: 620, d: 340, year: 1980, kind: 'airport', note: '嘉定老门户航空枢纽，紧邻新平与旧邑。' }),
      Object.assign(at(10.8700, 106.8020), { id: 'jd_uni', name: '南洋大学城', w: 540, d: 380, year: 1985, kind: 'campus', note: '守德文教城核心高校园区。' }),
      Object.assign(at(10.7295, 106.7215), { id: 'jd_nantie', name: '南堤会展中心', w: 320, d: 220, year: 1992, kind: 'mall', note: '南堤新埠（富美兴）商务会展核心。' }),
      Object.assign(at(10.7745, 106.7215), { id: 'jd_shoutian', name: '守添金融塔', w: 280, d: 220, year: 1995, kind: 'cbd', note: '东岸跨江新金融区地标塔楼群。' }),
      Object.assign(at(10.7640, 106.7900), { id: 'jd_catlai', name: '吉莱深水港', w: 520, d: 280, year: 1994, kind: 'factory', shore: true, note: '南洋最大集装箱深水转口港之一。' }),
      Object.assign(at(10.7420, 106.7420), { id: 'jd_xingshun', name: '新顺保税港', w: 460, d: 240, year: 1991, kind: 'factory', shore: true, note: '南部出口加工与保税物流中心。' }),
      Object.assign(at(10.7575, 106.6602), { id: 'jd_hosp1', name: '大水镬总医院', w: 260, d: 200, year: 1980, kind: 'hosp', note: '堤岸大型综合医院。' }),
      Object.assign(at(10.7995, 106.6950), { id: 'jd_jiading_mkt', name: '嘉定巴占大市', w: 180, d: 140, year: 1980, kind: 'mall', note: '嘉定老城核心商业聚落。' }),
      Object.assign(at(10.7798, 106.9980), { id: 'jd_lth', name: '隆城国际机场', w: 700, d: 380, year: 2015, kind: 'airport', note: '东翼远期超大枢纽空港，分流新山机场客运压力。' }),
    ],
    facilities: [
      { id: 'jdst', n: '嘉定总站', t: 'rail', lm: 'jd_rail', pax: [[1980, 1.8], [1995, 3.2], [2010, 5.2], [2030, 7.5]], note: '南北干线铁路总站。' },
      { id: 'bhst', n: '大铺（边和）站', t: 'rail', lm: 'jd_bh_rail', pax: [[1980, 0.9], [2000, 2.0], [2020, 3.6]], note: '农耐大铺干线铁路枢纽。' },
      { id: 'sgn_air', n: '新山国际机场', t: 'air', lm: 'jd_sgn', pax: [[1980, 1.5], [1995, 4.5], [2010, 9.5], [2025, 13.0]], note: '市区国际航空门户。' },
      { id: 'lth_air', n: '隆城国际机场', t: 'air', lm: 'jd_lth', y0: 2015, pax: [[2015, 2.0], [2025, 6.5], [2040, 12.0]], note: '2015 年启用的东翼新国际机场。' },
      { id: 'jd_cbd1', n: '大埠金融商政区', t: 'cbd', lm: 'jd_benthanh', w: 0.080, note: '传统金融、外贸银行与帝国议会办公带。' },
      { id: 'jd_cbd2', n: '守添跨江金融城', t: 'cbd', lm: 'jd_shoutian', y0: 1995, w: 0.075, note: '1995 年起快速崛起的新一代金融商务核。' },
      { id: 'jd_shop1', n: '堤岸唐人埠商圈', t: 'shop', lm: 'jd_tianhou', w: 0.075, note: '百万人口级别的华商批发零售中心。' },
      { id: 'jd_shop2', n: '南堤新埠商圈', t: 'shop', lm: 'jd_nantie', y0: 1992, w: 0.048, note: '南部规划新城商业中心。' },
      { id: 'jd_uni1', n: '南洋大学城', t: 'uni', lm: 'jd_uni', y0: 1985, w: 0.055, note: '守德文教城高教集聚区。' },
      { id: 'jd_hosp_c', n: '大水镬总医院', t: 'hosp', lm: 'jd_hosp1', w: 0.045, note: '全城规模最大的综合医疗中心。' },
      { id: 'jd_ind_cl', n: '吉莱深水港物流区', t: 'ind', lm: 'jd_catlai', y0: 1994, w: 0.060, note: '大型集装箱码头与保税物流枢纽。' },
      { id: 'jd_ind_xs', n: '新顺保税港区', t: 'ind', lm: 'jd_xingshun', y0: 1991, w: 0.045, note: '南部出口加工产业核心。' },
      { id: 'jd_ind_py', n: '顺安—以安产业带', t: 'ind', at: ll(10.9020, 106.7350), y0: 1990, w: 0.065, note: '北翼制造业与台商/南洋华资工业集群。' },
      { id: 'jd_ind_bh', n: '农耐大铺工业园', t: 'ind', at: ll(10.9280, 106.8550), w: 0.055, note: '边和重轻工业就业中心。' },
    ],
    events: [
      { y: 1980, m: 1, tag: '改元', title: '绍明元年：和平帝都的新起点',
        desc: '邻邦战乱期间帝国恪守中立，大批南渡侨民与避难民众已在嘉定与大铺安居。绍明初年商埠人口突破 380 万，但市内尚未有一寸现代地铁。' },
      { y: 1982, m: 4, tag: '慈济', title: '平新—新造安居新邨竣工',
        desc: '帝国内阁与堤岸五大帮会馆合建的慈济安居组屋与轻工邨正式投用，西部通勤需求骤增。',
        fx: { grow: { region: ['jd_bt'], pop: 1.35, jobs: 1.25, years: 8 } } },
      { y: 1983, m: 9, tag: '民航', title: '新山国际机场扩建落成',
        desc: '南洋转口与侨务往来激增，新山国际机场新航站楼启用，新平—旧邑一带航空就业与接驳客流快速攀升。',
        fx: { grow: { region: ['jd_tb'], jobs: 1.25, years: 6 }, demand: { hub: 1.15, months: 12 } },
        task: { id: 'jd-e-sgn', type: 'facShare', fac: 'sgn_air', target: 0.15, months: 48, rewardMonths: 1,
          title: '新山空港快线', desc: '新山国际机场扩建后旅客激增，地面大道日渐拥堵。四年内让往返机场的旅客轨交分担率达到 15%。' } },
      { y: 1985, m: 9, tag: '文教', title: '守德南洋大学城开学',
        desc: '帝国议会拨款兴建的南洋大学城与高科园区落成开学，东岸走廊通学与科研通勤快速攀升。',
        fx: { grow: { region: ['jd_sd'], pop: 1.30, jobs: 1.25, years: 8 } } },
      { y: 1988, m: 5, tag: '登基', title: '河清改元大典与《帝都铁道法》颁行',
        desc: '河清帝在嘉定宫行立宪登基大典，全城庆典客流高涨；议会同步通过《帝都铁道特许法》并开放南堤新埠与新顺保税港。',
        fx: { demand: { lz: 1.25, months: 2 }, sat: { v: 1, months: 4 }, grow: { region: ['jd_nt'], pop: 1.35, jobs: 1.40, years: 10 } } },
      { y: 1992, m: 9, tag: '特区', title: '守添金融特区剪彩',
        desc: '嘉定江东岸守添半岛启动整体开发，吉莱深水港同步扩建，跨江商务走廊迎来爆发期。',
        fx: { grow: { region: ['jd_st'], pop: 1.35, jobs: 1.50, years: 10 } } },
      { y: 1995, m: 3, tag: '复通', title: '邻国开放·北上国际铁路复通',
        desc: '印支局势全面缓和，中断二十年的北上铁路客运重新贯通，嘉定总站与大铺（边和）站到发旅客大幅跃升。',
        fx: { demand: { hub: 1.20, months: 24 }, grow: { region: ['jd_bh'], jobs: 1.20, years: 6 } },
        task: { id: 'jd-e-rail', type: 'facShare', fac: 'jdst', target: 0.25, months: 48, rewardMonths: 1,
          title: '北上铁路复通接驳', desc: '北上国际列车恢复通车，嘉定总站客流激增。四年内让嘉定总站到发旅客轨交接驳率达到 25%（大明国铁亦同步加密班次）。' } },
      { y: 1997, m: 7, tag: '宏观', title: '南洋金融风波',
        desc: '区域金融市场波动冲击地产与航运，顺安与以安实业制造逆势承接外资订单。',
        fx: { grow: { region: ['jd_py'], jobs: 1.20, years: 6 } } },
      { y: 2002, m: 8, tag: '登基', title: '弘泰改元与《双核帝都白皮书》',
        desc: '弘泰帝登基，帝国内阁发布《双核帝都白皮书》，启动仁泽新港与隆城东翼空港门户建设。',
        fx: { demand: { lz: 1.20, months: 2 }, sat: { v: 1, months: 3 }, grow: { region: ['jd_lt'], pop: 1.25, jobs: 1.30, years: 10 } } },
      { y: 2006, m: 11, tag: '盛事', title: '嘉定南洋万国博览会开幕',
        desc: '南洋万国博览会在南堤会展中心与守添隆重开幕，展期半年吸引大批南洋各埠与海外访客。',
        fx: { demand: { lz: 1.20, months: 6 }, sat: { v: 1, months: 6 } },
        task: { id: 'jd-e-expo', type: 'facShare', fac: 'jd_shop2', target: 0.12, months: 36, rewardMonths: 1,
          title: '万国博览会专线', desc: '南洋万国博览会在南堤新埠举办，会展商圈客流持续走高。三年内让前往南堤新埠商圈的旅客轨交分担率达到 12%。' } },
      { y: 2010, m: 4, tag: '航运', title: '吉莱深水港跃居南洋转口枢纽',
        desc: '吉莱港集装箱吞吐量迈入南洋前列，东岸临港就业岗位继续扩张。',
        fx: { grow: { region: ['jd_st'], jobs: 1.22, years: 6 } } },
      { y: 2015, m: 10, tag: '里程碑', title: '隆城国际机场通航',
        desc: '东翼隆城国际机场投入运营，大嘉定—边和双核都市带正式迈入双机场时代。',
        fx: { grow: { region: ['jd_lt', 'jd_bh'], pop: 1.20, jobs: 1.35, years: 8 } },
        task: { id: 'jd-e-lth', type: 'facShare', fac: 'lth_air', target: 0.18, months: 48, rewardMonths: 1.2,
          title: '隆城双机场快轨', desc: '隆城国际机场在农耐东翼通航。四年内让往返隆城机场的旅客轨交分担率达到 18%。' } },
      { y: 2024, m: 6, tag: '登基', title: '永宁改元·帝都更新元年',
        desc: '永宁帝即位，嘉定步入千万级成熟都会阶段，施政重心转向老城轨道加密与多公司协同运营。',
        fx: { demand: { lz: 1.15, months: 2 }, sat: { v: 1, months: 3 } } },
    ],
    histTasks: [
      { id: 'jd1', appear: [1980, 1], deadline: [1986, 12], type: 'connect', reward: 12000, title: '贯通帝都与堤岸',
        desc: '连接嘉定宫（滨城）、堤岸唐人埠与嘉定总站，为南渡侨民与老城商贾最密集的东西走廊修通第一条地铁。',
        anchors: [anchor('滨城商埠', 10.7725, 106.6980, 4), anchor('堤岸天后宫', 10.7532, 106.6612, 4), anchor('嘉定总站', 10.7823, 106.6772, 4)] },
      { id: 'jd2', appear: [1982, 5], deadline: [1989, 12], type: 'connect', reward: 14000, title: '慈济安居与空港线',
        desc: '平新安居新邨竣工与新山国际机场扩建让西北部交通承压。将滨城、新山机场与平新—新造工埠接进线网。',
        anchors: [anchor('滨城商埠', 10.7725, 106.6980, 4), anchor('新山机场', 10.8181, 106.6557, 4), anchor('平新坊', 10.7680, 106.6050, 4)] },
      { id: 'jd3', appear: [1985, 6], deadline: [1995, 12], type: 'connect', reward: 16000, title: '守德文教走廊',
        desc: '南洋大学城与高科园已正式开学。修通从大埠经草田到守德、南洋大学城的东岸干线。',
        anchors: [anchor('滨城商埠', 10.7725, 106.6980, 4), anchor('守德', 10.8464, 106.7717, 4), anchor('南洋大学城', 10.8663, 106.8012, 4)] },
      { id: 'jd4', appear: [1989, 1], deadline: [1998, 12], type: 'connect', reward: 15000, title: '南下新埠与保税港',
        desc: '河清改元后南堤新埠与新顺保税港提供了大量就业岗位。把南部新城接入核心地铁网。',
        anchors: [anchor('滨城商埠', 10.7725, 106.6980, 4), anchor('南堤新埠', 10.7295, 106.7215, 4), anchor('新顺保税港', 10.7420, 106.7420, 4)] },
      { id: 'jd5', appear: [1993, 1], deadline: [2003, 12], type: 'connect', reward: 18000, title: '跨江直抵守添与吉莱',
        desc: '守添金融特区与吉莱深水港需要强力跨江轨道支撑，打通嘉定江两岸商务与港口走廊。',
        anchors: [anchor('滨城商埠', 10.7725, 106.6980, 4), anchor('守添金融城', 10.7745, 106.7215, 4), anchor('吉莱深水港', 10.7640, 106.7860, 4)] },
      { id: 'jd6', appear: [1996, 1], deadline: [2008, 12], type: 'connect', reward: 22000, title: '嘉定—农耐大铺双核快线',
        desc: '把顺安、以安工埠与农耐大铺（边和）串入大嘉定快轨网，实现双核帝都半小时通勤。',
        anchors: [anchor('守德', 10.8464, 106.7717, 4), anchor('以安工埠', 10.8960, 106.7580, 4), anchor('大铺（边和）', 10.9508, 106.8263, 4)] },
      { id: 'jd7', appear: [2000, 1], deadline: [2015, 12], type: 'coverage', target: 0.42, reward: 24000, title: '轨道覆盖超四成市民',
        desc: '2015 年底前，步行 15 分钟可达轨道交通站的人口不低于全城常住人口的 42%。' },
    ],
    dynTasks: [],
    places: (G.places || []).map(function (p) { return p; }),
  };

  const ST = {}; for (const p of G.places || []) if (p[3] <= 1 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  for (const f of data.facilities) if (f.at) { const p = nearSt(f.n, f.at[0], f.at[1]); if (p) f.at = [p[1], p[2]]; }
  for (const t of data.histTasks.concat(data.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'jd', name: '嘉定', title: '嘉定 · 1980', sub: '真实地理 · 1980 年起 · 南洋元',
    desc: '架空设定：奉明正统的朱氏君主立宪帝国定都嘉定，邻国战乱期间坚守和平中立并广纳南渡侨民。1980 年（绍明元年）尚无城市地铁，你要从大埠中区、堤岸唐人埠与农耐大铺起步，历经绍明、河清、弘泰、永宁四朝，跨越嘉定江建成双核帝都轨交网。',
    facts: [['范围', '61 km × 58 km'], ['起始', '1980 年（绍明元年）'], ['人口', '约 380 万'], ['货币', '南洋元（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1, scenario: 'jd-1980',
    region: '南洋', tagline: '奉明立宪帝都，绍明至永宁四朝跨越', difficulty: 3, tags: ['架空中文地名', '1980无地铁', '大明国铁', '双江水网'],
    intro: '1980 年（绍明元年）的嘉定百业兴旺，和平安居的南渡侨民让堤岸与平新街巷繁密，嘉定江东岸仍是一片待开发的沃土。你要从零构建帝都的地铁、有轨与巴士网络，历经河清、弘泰至永宁朝，串联大埠、堤岸、守德、南堤、顺安与农耐大铺。',
    features: [['bridge', '双江水网', '嘉定江、农耐江与堤岸河涌切割城区，桥隧选址决定干线走向'], ['map', '立宪帝都风貌', '163 个区坊、540+ 地名与私铁字号深度中文化，四朝年号驱动时代更迭与前瞻布局'], ['building', '14 处城市地标', '嘉定宫·帝国议会、堤岸天后宫、守添金融塔、吉莱港与双机场随年代登场']],
    highlights: [[1980, '绍明元年无地铁'], [1988, '河清改元·南堤开埠'], [1995, '北上铁路复通'], [2002, '弘泰双核·隆城启航'], [2024, '永宁更新']],
    geo: G, data: data,
    econ: { devOffset: 10, money: 0.55 },
    cfg: {
      W: 244, H: 232, ZONE: 8, streetZone: 4, START: { y: 1980, m: 1, d: 1, minute: 360 },
      systems: { list: ['metro', 'tram', 'bus'], def: 'metro' },
      growth: Object.assign({}, CM.CFG.growth, {
        popCurve: [[1980, 3.80e6], [1990, 4.95e6], [2000, 6.80e6], [2010, 9.20e6], [2020, 11.20e6], [2035, 12.60e6], [2050, 13.50e6], [2300, 14.2e6]],
        histEnd: 2020, jobsRatio: [[1980, 0.46], [1990, 0.50], [2000, 0.54], [2010, 0.58], [2020, 0.60], [2040, 0.60]],
      }),
      money: { code: 'NYD', unit: '元', wan: '万元', yi: '亿元', sym: 'N$' },
      econBase: 1980,
      cost: Object.assign({}, CM.CFG.cost, {
        trackPerKm: { underground: 12000, surface: 2400, elevated: 4800 },
        riverPerKm: { underground: 9500, surface: 7000, elevated: 7000 },
        hillPerKm: 3200, protectedPerKm: 2800,
        station: { underground: { S: 6500, M: 10500, L: 16500 }, elevated: { S: 3400, M: 5500, L: 8500 }, surface: { S: 2200, M: 3500, L: 5400 } },
        demolishPerCell: 16000,
        inflation: [[1980, 0.05], [1990, 0.04], [2000, 0.035], [2010, 0.04], [2020, 0.03]],
      }),
      ops: Object.assign({}, CM.CFG.ops, { carKmCost: 0.0005, stationDaily: { S: 0.7, M: 1.2, L: 2.1 }, inflation: [[1980, 0.035], [2000, 0.025], [2020, 0.025]] }),
      fareDefault: { mode: 'flat', flat: 1.0 }, fareRange: { min: 0, max: 6, step: 0.1, scale: true },
      economy: Object.assign({}, CM.CFG.economy, { startFunds: 180000, grantBase: [[1980, 9000], [1990, 18000], [2000, 32000], [2010, 56000], [2020, 80000], [2050, 120000]], debtLimit: -120000, rewardScale: 0.65 }),
      macro: {
        area: '大嘉定—边和都市带', region: '南洋',
        gdp0: 3200000, revRatio: [[1980, 0.16], [2000, 0.17], [2020, 0.17], [2040, 0.16]], revElastic: 1.3,
        prod: [[1980, 0.055], [1990, 0.06], [2000, 0.05], [2010, 0.045], [2020, 0.03], [2030, 0.022], [2050, 0.015]],
        infl: [[1980, 0.05], [1990, 0.04], [2000, 0.03], [2010, 0.035], [2020, 0.025]],
        longRun: { infl: 0.022 }, histEnd: 2020,
        struct: { trade: 0.85, fin: 0.65, ind: 0.75, tour: 0.45, prop: 0.55 },
        events: [
          { id: 'crash1987', y: 1987, m: 10 },
          { id: 'asia1997', y: 1997, m: 7, desc: '南洋金融风波波及嘉定航运与地产，北翼工埠制造业率先企稳。' },
          { id: 'gfc2008', y: 2008, m: 9, scale: 1.0 },
          { id: 'covid2020', y: 2020, m: 2, scale: 0.9, fx: { demand: { sc: 0.75, sh: 0.8, lz: 0.65, hub: 0.4, months: 3, fade: 1 } } },
        ],
      },
    },
    cam: (function () { const p = ll(10.7760, 106.6950); return { cx: Math.round(p[0]), cy: Math.round(p[1]), zoom: 16 }; })(),
  });
})(window.CM);
