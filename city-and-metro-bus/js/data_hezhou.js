'use strict';
// 和州自治共和国（中华民国）· 1985 黄金起飞期剧本
// 范围：和县 + 含山全部 18 镇（W=272 × H=320，68 km × 80 km，250 m/格）。
// 建制：一市四县——历阳市（历阳、西埠）、乌江县（乌江、香泉、石杨、善厚）、
//       天门县（姥桥、白桥、功桥、沈巷）、小岘县（环峰、昭关、仙踪、清溪）、
//       裕溪县（林头、铜闸、运漕、陶厂）。
// 货币：和州元（HZD）。
// 注意：本文件与杭州 `hz`（geo_hz.js）完全无关，统一使用 ID `hezhou`。
(function (CM) {
  if (!CM.MAP_LIST) return;
  const GH = CM.GEOS && CM.GEOS.hezhou;
  let base = null;
  for (const m of CM.MAP_LIST) if (m.id === 'hx') base = m;
  if (!GH || !base) return;

  const P = GH.proj;
  const W = 272, H = 320;
  const ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const an = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r }; };

  // 由真实经纬度生成圆形保护区多边形（避免与底图山体错位）
  const circlePoly = function (lat, lon, r, n) {
    const c = ll(lat, lon), out = [], N = n || 10;
    for (let i = 0; i < N; i++) {
      const a = (Math.PI * 2 * i) / N;
      out.push([+(c[0] + Math.cos(a) * r).toFixed(2), +(c[1] + Math.sin(a) * r).toFixed(2)]);
    }
    return out;
  };

  // 生成高密连片建成区 centers（采用 city.js 真实人口密度量级，避开水域与山体，按 landFrac 过滤）
  const stampCenters = function (list, lat, lon, rx, ry, step, popW, jobsW, angDeg, rCell) {
    const c = ll(lat, lon), rad = (angDeg || 0) * Math.PI / 180;
    const ux = Math.cos(rad), uy = Math.sin(rad), vx = -uy, vy = ux;
    const rr = rCell || 0.9;
    for (let v = -ry; v <= ry + 0.01; v += step) {
      for (let u = -rx; u <= rx + 0.01; u += step) {
        const d2 = (u * u) / (rx * rx + 0.01) + (v * v) / (ry * ry + 0.01);
        if (d2 > 1.05) continue;
        const x = +(c[0] + u * ux + v * vx).toFixed(2);
        const y = +(c[1] + u * uy + v * vy).toFixed(2);
        if (x < 2 || y < 2 || x > W - 2 || y > H - 2) continue;
        const f = Math.max(0.35, 1 - d2 * 0.62);
        list.push({ x: x, y: y, r: rr, pop: Math.round(popW * f), jobs: Math.round(jobsW * f) });
      }
    }
  };

  const centers = [];
  // 一、第一大组团：历阳 — 城北关厢 — 濮集 — 西埠 连片高密都市核
  stampCenters(centers, 31.718, 118.356, 12.0, 9.5, 1.8, 28000, 22000, -16, 1.0);  // 历阳主城
  stampCenters(centers, 31.714, 118.384, 6.0, 5.0, 1.6, 18000, 44000, -16, 0.95);  // 历阳外滩金融核心
  stampCenters(centers, 31.756, 118.368, 9.5, 11.5, 1.9, 17500, 12000, -14, 1.05); // 历阳—濮集连片走廊
  stampCenters(centers, 31.788, 118.380, 9.0, 7.5, 1.9, 19500, 13000, -12, 1.0);   // 濮集坊市
  stampCenters(centers, 31.768, 118.286, 8.5, 7.0, 1.9, 20000, 10000, -12, 1.0);   // 西埠安居坊
  // 二、第二大组团：郑蒲关 — 天门港 — 姥桥 — 白桥 连片临港大城
  stampCenters(centers, 31.656, 118.352, 8.5, 8.0, 1.9, 15500, 14500, -10, 1.0);   // 郑蒲关—天门港北
  stampCenters(centers, 31.600, 118.318, 13.0, 10.0, 1.8, 24000, 32000, -8, 1.0);  // 天门港—姥桥核心连片带
  stampCenters(centers, 31.538, 118.312, 6.5, 5.8, 1.9, 14500, 11000, -6, 0.95);   // 白桥南港坊
  stampCenters(centers, 31.568, 118.188, 5.2, 4.4, 2.0, 12000, 10000, 0, 0.9);     // 功桥转运坊
  stampCenters(centers, 31.463, 118.226, 8.0, 6.5, 1.9, 16000, 19000, 6, 0.95);    // 沈巷实业坊
  // 三、三大独立扩张次中心：乌江 / 环峰 / 运漕（各自形成饱满连片城区）
  stampCenters(centers, 31.849, 118.453, 9.5, 8.8, 1.9, 21000, 19000, -20, 1.0);   // 乌江大商埠
  stampCenters(centers, 31.706, 118.099, 10.5, 8.5, 1.9, 22000, 18000, -6, 1.0);   // 小岘环峰大副中心
  stampCenters(centers, 31.423, 118.076, 8.5, 6.8, 1.9, 17500, 16500, 10, 1.0);    // 运漕古埠新城
  // 四、其余外围关隘与重镇节点
  stampCenters(centers, 31.872, 118.312, 3.8, 3.0, 2.0, 6500, 4800, 0, 0.85);      // 香泉外交温泉区（低密）
  stampCenters(centers, 31.944, 118.280, 3.6, 3.0, 2.0, 9000, 6000, 0, 0.85);      // 石杨北关
  stampCenters(centers, 31.876, 118.155, 3.2, 2.8, 2.0, 7500, 4500, 0, 0.85);      // 善厚
  stampCenters(centers, 31.812, 118.071, 4.2, 3.4, 2.0, 10500, 9500, 0, 0.9);      // 昭关西口岸
  stampCenters(centers, 31.802, 118.002, 3.2, 2.6, 2.0, 7000, 4200, 0, 0.85);      // 仙踪
  stampCenters(centers, 31.656, 117.996, 3.5, 2.8, 2.0, 7800, 5600, 0, 0.85);      // 清溪
  stampCenters(centers, 31.546, 117.956, 5.5, 4.5, 2.0, 13000, 14500, -4, 0.95);   // 林头坊
  stampCenters(centers, 31.487, 118.075, 4.6, 3.8, 2.0, 11000, 9500, 0, 0.9);      // 铜闸
  stampCenters(centers, 31.593, 118.119, 3.8, 3.2, 2.0, 9500, 6800, 0, 0.9);       // 陶厂

  // ---------- 一市四县行政片区 + 四大生态红线 + 境外不可建 ----------
  const regions = [
    // 生态红线（先于镇级行政区判定）
    { id: 'hz_jls', name: '鸡笼山国家公园', poly: circlePoly(31.829, 118.210, 5.8, 12), scenic: true, open: null, relief: 240,
      lockNote: '国家生态红线与水源保护区，严禁地面开发',
      note: '鸡笼山与半月湖生态屏障，位于历阳市与乌江县交界。' },
    { id: 'hz_xls', name: '1949 和平纪念公园（西梁山）', poly: circlePoly(31.498, 118.338, 3.4, 10), scenic: true, open: null, relief: 120,
      lockNote: '《历阳协定》停战纪念地与生态山体，不可开发',
      note: '西梁山（天门山）扼守长江南咽喉，山麓设有通往南方江南本土的越江口岸。' },
    { id: 'hz_bcs', name: '褒禅山生态保护区', poly: circlePoly(31.784, 118.115, 4.8, 10), scenic: true, open: null, relief: 320,
      lockNote: '山体森林保护区，禁止建成区扩张',
      note: '小岘县环峰北郊的石灰岩山地与华阳洞名胜。' },
    { id: 'hz_ths', name: '太湖山国家森林公园', poly: circlePoly(31.482, 118.105, 5.8, 12), scenic: true, open: null, relief: 440,
      lockNote: '森林公园生态红线，仅允许地下隧道穿越',
      note: '裕溪县中部的天然绿色屏障。' },
    { id: 'hz_xqh', name: '香泉湖水源地', poly: circlePoly(31.883, 118.313, 3.0, 10), scenic: true, open: null, relief: 60,
      lockNote: '饮用水源保护区与国宾温泉湖区，不可开发',
      note: '乌江县香泉外交特区北侧的高品质生态湖库。' },
    { id: 'hz_csj', name: '采石矶风景区（境外）', poly: circlePoly(31.663, 118.463, 4.0, 10), scenic: true, open: null, relief: 80,
      lockNote: '长江东岸民国江南本土风景区，不可开发',
      note: '与历阳滨江隔江相望。' },

    // 一市四县（18 镇全开放）
    { id: 'hz_ly', name: '历阳市（首府）', streets: ['历阳镇', '西埠镇'], open: 1985, plan: 'cbd', urban: true,
      note: '自治共和国首府：历阳老城为议政中枢与各国驻和代表团驻地，城北与濮集连成一片，东滨长江立起和州外滩，西连西埠安居坊。' },
    { id: 'hz_tm', name: '天门县', streets: ['姥桥镇', '白桥镇', '功桥镇', '沈巷镇'], open: 1985, plan: 'port', urban: true,
      note: '江淮转运与商贸心脏：天门港与姥桥连成临港大城，南接白桥与天门航空港；裕溪河畔的沈巷实业坊与功桥转运坊互为羽翼。' },
    { id: 'hz_wj', name: '乌江县', streets: ['乌江镇', '香泉镇', '石杨镇', '善厚镇'], open: 1985, plan: 'mix', urban: true,
      note: '北疆重镇：乌江关与霸王渡商埠执北向陆路通商之牛耳，石杨扼守北关；香泉则依湖枕泉，划作低密国宾与外交别业区。' },
    { id: 'hz_xx', name: '小岘县', streets: ['环峰镇', '昭关镇', '仙踪镇', '清溪镇'], open: 1985, plan: 'mix', urban: true,
      note: '西线山关门户：环峰已扩为和州西翼大副中心，昭关扼褒禅山隘口，通达皖中腹地与北岸干线。' },
    { id: 'hz_yx', name: '裕溪县', streets: ['林头镇', '铜闸镇', '运漕镇', '陶厂镇'], open: 1985, plan: 'resind', urban: true,
      note: '西南水陆重镇：运漕古埠依裕溪河两岸扩展为内河商贸大城，林头、铜闸聚重器之工，陶厂居中承接南北往来。' },

    // 境外区域（3A 纯和州自治国视角：允许线路穿行接驳口岸，不可设站开发）
    { id: 'ext_roc', name: '民国江南本土（采石·姑孰·当涂）', streets: ['雨山街道', '采石街道', '佳山乡', '银塘镇', '姑孰镇', '江心乡', '马鞍山市'],
      open: null, passOnly: true,
      lockNote: '中华民国江南本土：和州自治共和国界外，仅可经跨江口岸接驳',
      note: '隔长江与和州相望，实行快速特别关境（3 分钟查验）。' },
    { id: 'ext_north', name: '北方边界（境外）', streets: ['桥林街道', '星甸街道', '汤泉街道', '襄河镇', '大墅镇', '石塘镇', '柘皋镇', '苏湾镇', '黄麓镇', '炯炀镇', '中庙街道', '二坝镇', '汤沟镇', '白茆镇'],
      open: null, passOnly: true,
      lockNote: '北方管辖区界外缓冲带：仅可通过北/西陆路与水路口岸接驳',
      note: '实行严格冷战边检（10 分钟查验），受南北局势事件影响。' },
  ];

  // 深拷贝辅助（复用基础剧本的 plans / rural / defaultRegion 结构，避免 city.js 缺字段）
  const cpObj = function (v) {
    if (Array.isArray(v)) return v.map(cpObj);
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cpObj(v[k]); return o; }
    return v;
  };

  // ---------- 1985 开局既有首条骨干轨交：和州捷运 1 号线（严格复用现实宁和线历阳—姥桥走向） ----------
  const OPEN_1985 = 1984.9;
  const st = function (name, lat, lon, size, type, bends) {
    const p = ll(lat, lon);
    return [name, p[0], p[1], size, OPEN_1985, type || null, bends || [], null];
  };
  const line1Stations1985 = [
    st('历阳北关', 31.7606, 118.3676, 'M', 'elevated'),
    st('海峰路',   31.7401, 118.3639, 'M', 'elevated'),
    st('历阳中央', 31.7237, 118.3610, 'L', 'underground'),
    st('龙潭路',   31.7070, 118.3544, 'M', 'elevated'),
    st('太阳河',   31.6818, 118.3544, 'S', 'elevated'),
    st('郑蒲关',   31.6590, 118.3468, 'M', 'elevated'),
    st('天门港',   31.5978, 118.3333, 'L', 'elevated', [ll(31.635, 118.349), ll(31.615, 118.340)]),
  ];

  // ---------- 多公司架构 ----------
  const companies1985 = [
    { key: 'hz_hmrt', name: '和州自治捷运局', short: '和州捷运', color: '#0f766e', kind: 'existing' },
    { key: 'roc_rail', name: '中华民国铁路局和州支局', short: '民铁和州', color: '#7c5a38', kind: 'state_rail', govPct: 0, cash: 260000 },
    { key: 'hz_tmport', name: '天门自由港铁道有限公司', short: '天门港铁', color: '#0284c7', kind: 'private', govPct: 20, style: 'trunk', cash: 140000 },
    { key: 'hz_wjexp', name: '乌江口岸快线有限公司', short: '乌江快线', color: '#d97706', kind: 'private', govPct: 10, style: 'feeder', cash: 95000 },
  ];

  // ---------- 南北双口径海关（4A） ----------
  const customs = {
    clearanceMin: 10,
    defaultZone: 'hz',
    companyZones: {
      hz_hmrt: 'hz',
      hz_tmport: 'hz',
      hz_wjexp: 'hz',
      roc_rail: 'roc',
      north_rail: 'north',
    },
    pairMin: {
      'hz-roc': 3,     // 民国江南本土特别关境：查验快、允许高频跨江通勤
      'hz-north': 10,  // 北方边界口岸：冷战边检，耗时较长
      'roc-north': 15, // 南北直转
    },
    gates: [
      { id: 'hz_cp_wujiang', name: '乌江口岸（北向主口岸）', pair: ['hz', 'north'], at: ll(31.869, 118.468), open: 1950 },
      { id: 'hz_cp_shiyang', name: '石杨北口岸', pair: ['hz', 'north'], at: ll(31.958, 118.292), open: 1954 },
      { id: 'hz_cp_zhaoguan', name: '昭关西口岸', pair: ['hz', 'north'], at: ll(31.832, 118.060), open: 1956 },
      { id: 'hz_cp_yuncao', name: '运漕水运口岸', pair: ['hz', 'north'], at: ll(31.425, 118.040), open: 1952 },
      { id: 'hz_cp_caishi', name: '历阳—采石越江口岸', pair: ['hz', 'roc'], at: ll(31.682, 118.416), open: 1955 },
      { id: 'hz_cp_tianmen', name: '天门自由港国际口岸', pair: ['hz', 'roc'], at: ll(31.592, 118.356), open: 1968 },
      { id: 'hz_cp_xiliang', name: '西梁山南渡口岸', pair: ['hz', 'roc'], at: ll(31.482, 118.332), open: 1953 },
    ],
    note: '南北双口径关境：北/西接北方边界（10 分钟边检），东/南隔江接民国江南本土（3 分钟特别关境）。',
  };

  // ---------- 外部接驳口与境内核心设施 ----------
  const facilities = [
    // 北/西外部接驳口
    Object.assign(at(31.909, 118.518), { id: 'hz_ext_pukou', n: '浦口方向（北口岸）', t: 'rail', y0: [1950, 1], ext: { gate: true, dir: '东北 · 北方浦口', label: '接北方浦口线网' }, pax: [[1985, 2.2], [2005, 4.6], [2026, 6.2]] }),
    Object.assign(at(31.985, 118.270), { id: 'hz_ext_quanjiao', n: '全椒/滁州方向', t: 'rail', y0: [1954, 1], ext: { gate: true, dir: '北 · 全椒/滁州', label: '接北方津浦线' }, pax: [[1985, 1.1], [2005, 2.4], [2026, 3.2]] }),
    Object.assign(at(31.835, 118.020), { id: 'hz_ext_hefei', n: '合肥/巢湖方向（昭关）', t: 'rail', y0: [1956, 1], ext: { gate: true, dir: '西 · 合肥/巢湖', label: '接皖中干线' }, pax: [[1985, 1.4], [2005, 3.1], [2026, 4.5]] }),
    Object.assign(at(31.405, 118.010), { id: 'hz_ext_yuxi', n: '运漕水运口岸（巢湖）', t: 'rail', y0: [1952, 1], ext: { gate: true, dir: '西南 · 裕溪河/芜湖', label: '内河转运接驳' }, pax: [[1985, 0.9], [2005, 1.8], [2026, 2.4]] }),
    // 东/南江南外部接驳口
    Object.assign(at(31.594, 118.498), { id: 'hz_ext_caishi', n: '采石南渡（江南）', t: 'rail', y0: [1955, 1], ext: { gate: true, dir: '东 · 民国江南本土', label: '接江南跨江铁路' }, pax: [[1985, 2.4], [2005, 5.2], [2026, 7.6]] }),
    Object.assign(at(31.450, 118.380), { id: 'hz_ext_wuhu', n: '芜湖/当涂方向（江南）', t: 'rail', y0: [1953, 1], ext: { gate: true, dir: '东南 · 芜湖/当涂', label: '接江南沿江线' }, pax: [[1985, 1.2], [2005, 2.8], [2026, 4.1]] }),
    // 境内关键节点
    Object.assign(at(31.720, 118.360), { id: 'hz_cbd', n: '历阳外滩', t: 'cbd', y0: 1972, w: [[1985, 0.08], [2005, 0.14], [2026, 0.18]] }),
    Object.assign(at(31.598, 118.333), { id: 'hz_port', n: '天门港（郑蒲埠）', t: 'cbd', y0: 1968, w: [[1985, 0.07], [2005, 0.12], [2026, 0.15]] }),
    Object.assign(at(31.565, 118.352), { id: 'hz_apt', n: '天门航空港', t: 'air', y0: 1978, pax: [[1985, 1.6], [2005, 4.0], [2026, 6.8]] }),
    Object.assign(at(31.712, 118.100), { id: 'hz_xx_cbd', n: '小岘环峰城', t: 'shop', y0: 1980, w: 0.032 }),
    Object.assign(at(31.468, 118.226), { id: 'hz_sx_ind', n: '沈巷实业坊', t: 'shop', y0: 1976, w: 0.028 }),
    Object.assign(at(31.855, 118.452), { id: 'hz_wj_dutyfree', n: '霸王渡商埠', t: 'shop', y0: 1982, w: 0.026 }),
  ];

  // ---------- 时代演进与纪事（全架空历史口径） ----------
  const eras = [
    { id: 'hz-e1', from: 1985, name: '历阳风起 · 自由港黄金十年', tag: '和州纪事',
      summary: '民国七十四年（1985），和州自治共和国人口逾二百八十万。历阳至天门港首条南北捷运刚刚通车，历阳—濮集与天门—姥桥两大组团蓄势合拢，南北转口与探亲客潮蔚为壮观。',
      grow: { pop: { hz_ly: 1.18, hz_tm: 1.24, hz_wj: 1.16, hz_xx: 1.16, hz_yx: 1.14 }, jobs: { hz_ly: 1.20, hz_tm: 1.26, hz_wj: 1.18 } },
      demand: { decayHW: 1.05 },
      corridors: [{ a: 'hz_ly', b: 'hz_tm', f: 1.48 }, { a: 'hz_ly', b: 'hz_wj', f: 1.34 }, { a: 'hz_ly', b: 'hz_xx', f: 1.28 }] },
    { id: 'hz-e2', from: 1998, name: '长桥卧波 · 跨江金融盛世', tag: '和州纪事',
      summary: '天门越江公铁长桥落成通车，和州彻底告别汽渡阻隔。历阳外滩汇集四方商号与清算银行，乌江、环峰、运漕三大副城亦各展宏图。',
      grow: { pop: { hz_ly: 1.16, hz_tm: 1.20, hz_xx: 1.16, hz_yx: 1.14 }, jobs: { hz_ly: 1.22, hz_tm: 1.22, hz_xx: 1.16 } },
      demand: { decayHW: 1.18 },
      corridors: [{ a: 'hz_ly', b: 'hz_tm', f: 1.52 }, { a: 'hz_tm', b: 'hz_yx', f: 1.30 }, { a: 'hz_xx', b: 'hz_yx', f: 1.24 }] },
    { id: 'hz-e3', from: 2015, name: '双岸潮涌 · 江淮都会新篇', tag: '新纪推演',
      summary: '长江两岸往来渐趋常化，昔日独家转口红利渐薄。自治共和国遂倾力加密一市四县轨道干网，以高密度坊市与港城经济再塑江淮枢纽地位。',
      grow: { pop: { hz_ly: 1.08, hz_tm: 1.10, hz_wj: 1.07, hz_xx: 1.08, hz_yx: 1.07 }, jobs: { hz_ly: 1.12, hz_tm: 1.14, hz_xx: 1.10 } },
      demand: { decayHW: 1.25 },
      corridors: [{ a: 'hz_ly', b: 'hz_wj', f: 1.38 }, { a: 'hz_ly', b: 'hz_xx', f: 1.35 }, { a: 'hz_tm', b: 'hz_xx', f: 1.26 }] },
  ];

  const events = [
    { y: 1985, m: 1, tag: '和州纪事', title: '捷运一号干线通车',
      desc: '自历阳北关穿历阳中央、越太阳河直达天门港的七站骨干捷运正式通车，掀开和州城轨时代序幕。' },
    { y: 1988, m: 6, tag: '和州纪事', title: '南北探亲通商大潮',
      desc: '乌江关、石杨关与昭关三大北西口岸车水马龙，霸王渡商埠与跨界接驳客流连年翻番。' },
    { y: 1995, m: 10, tag: '和州纪事', title: '天门越江长桥奠基',
      desc: '连接天门港、江心洲与采石南渡的公铁两用越江大桥正式破土，江南江北即将一桥飞架。' },
    { y: 2002, m: 4, tag: '和州纪事', title: '历阳外滩金融扩容',
      desc: '外滩沿岸高楼鳞次栉比，各家银行、航运总号与离岸清算所云集历阳，潮汐通勤日益汹涌。' },
    { y: 2016, m: 3, tag: '新纪推演', title: '双岸直航试行 · 转口谋变',
      desc: '部分南北直航货运分流过境船只，和州加快转向精密制造、科研书院与都会圈轨交经济。' },
  ];

  const histTasks = [
    { id: 'hz_t1', appear: [1985, 6], deadline: [1992, 12], type: 'connect', reward: 12000, title: '北上乌江关',
      desc: '将和州捷运 1 号线自历阳北关经濮集北延至霸王渡商埠与乌江关，贯通北疆商贸大动脉。',
      anchors: [an('历阳北关', 31.7606, 118.3676, 3), an('乌江关', 31.849, 118.453, 4)] },
    { id: 'hz_t2', appear: [1986, 6], deadline: [1995, 12], type: 'connect', reward: 15000, title: '贯通历阳—西埠—小岘',
      desc: '修筑东西干线 2 号线，将历阳外滩、西埠坊与小岘县环峰城连成一线，分流东西向长途通勤。',
      anchors: [an('历阳外滩', 31.714, 118.384, 3), an('西埠坊', 31.768, 118.286, 3), an('小岘环峰城', 31.706, 118.099, 4)] },
    { id: 'hz_t3', appear: [1988, 1], deadline: [1998, 12], type: 'connect', reward: 14000, title: '南下沈巷实业坊',
      desc: '把天门港—姥桥大城与裕溪河畔的沈巷实业坊紧密相连，畅通港厂职工早晚往来。',
      anchors: [an('天门港', 31.5978, 118.3333, 3), an('沈巷实业坊', 31.463, 118.226, 4)] },
    { id: 'hz_t4', appear: [1992, 1], deadline: [2005, 12], type: 'connect', reward: 18000, title: '直达天门航空港',
      desc: '开通快线接入天门航空港，让各国使节、商旅与港区货主自空中门户畅行全州。',
      anchors: [an('天门航空港', 31.565, 118.352, 3), an('天门港', 31.5978, 118.3333, 3)] },
    { id: 'hz_t5', appear: [1995, 1], deadline: [2008, 12], type: 'connect', reward: 16000, title: '西进运漕与林头',
      desc: '延伸轨道至裕溪河畔的运漕古埠与林头重镇，激活西南水陆商贸走廊。',
      anchors: [an('运漕商埠', 31.423, 118.076, 4), an('林头坊', 31.546, 117.956, 4)] },
  ];

  // ---------- 组装 data 对象 ----------
  const d = {
    city: '和州自治共和国',
    saveName: '和州-1985',
    riverName: '长江',
    defaultRegion: base.data.defaultRegion ? cpObj(base.data.defaultRegion) : { id: 'hz_out', name: '和州郊外', open: 1985, plan: 'res', note: '和州自治共和国郊外圩区与丘陵。' },
    plans: base.data.plans ? cpObj(base.data.plans) : { res: [0.65, 0.25, 0.1], mix: [0.45, 0.4, 0.15], cbd: [0.2, 0.65, 0.15], port: [0.3, 0.55, 0.15], resind: [0.45, 0.45, 0.1] },
    districtPopTargets: { '历阳市': [144, 165], '天门县': [124, 148], '乌江县': [64, 58], '小岘县': [62, 52], '裕溪县': [44, 38] },
    rural: { pop: 200, jobs: 80, out: null },
    landmarks: [],
    places: [],
    towns: [],
    districtTier: ['历阳市', '天门县', '乌江县', '小岘县', '裕溪县'],
    districtOf: { hz_ly: '历阳市', hz_tm: '天门县', hz_wj: '乌江县', hz_xx: '小岘县', hz_yx: '裕溪县' },
    districtLabels: [
      ['历阳市', ['历阳镇', '西埠镇']],
      ['天门县', ['姥桥镇', '白桥镇', '功桥镇', '沈巷镇']],
      ['乌江县', ['乌江镇', '香泉镇', '石杨镇', '善厚镇']],
      ['小岘县', ['环峰镇', '昭关镇', '仙踪镇', '清溪镇']],
      ['裕溪县', ['林头镇', '铜闸镇', '运漕镇', '陶厂镇']],
    ],
    regions: regions,
    centers: centers,
    facilities: facilities,
    customs: customs,
    traits: [
      { use: 'crossing', star: true, icon: 'bridge', label: '长江天堑与双口径口岸',
        text: '东/南隔长江望民国江南本土（3 分钟特别关境），北/西接北方边界（10 分钟冷战边检）。',
        why: '1949《历阳停战与特别宪章》将和州划为非军事化自治共和国，成为长江北岸唯一的双边接触面。' },
      { use: 'finance', flavor: 'hk', label: '和州元离岸金融与自由港',
        text: '低税自由港体制与高密度土地开发叠加，是典型的「轨道 + 物业（R+P）」与 REITs 试验场。' },
      { use: 'scenic', label: '四大生态红线',
        text: '鸡笼山、褒禅山、太湖山与西梁山（和平纪念公园）严禁地面开发，城市在高密度组团中向上生长。',
        why: '四大山体与香泉湖构成和州自治共和国的水源屏障与停战纪念红线，限制地面扩张并倒逼高密度轨交开发。' },
    ],
    stages: [[1998, '长桥卧波 · 跨江金融盛世'], [2015, '双岸潮涌 · 江淮都会新篇']],
    stageLast: '和州新纪 · 长江北岸明珠',
    eras: eras,
    events: events,
    histTasks: histTasks,
    dynTasks: [],
    briefing: {
      lead: '民国七十四年（1985），中华民国和州自治共和国坐拥一市四县十八镇，历阳—濮集与天门港—姥桥两大高密组团蔚然成形。首条南北捷运刚刚开通，静候你擘画江淮都会轨交蓝图。',
      modes: [
        ['metro', '和州自治捷运（HMRT）', '公营骨干，统筹历阳、天门及各县市域快线与高密坊市开发。'],
        ['hsr', '城际 / 官铁', '贯通天门港、南北关口岸与跨江干线。'],
        ['tram', '电车 / 公交', '加密历阳外滩、西埠坊、濮集与各镇街巷接驳。'],
      ],
    },
    initialNetwork: {
      year: OPEN_1985,
      note: '民国七十三年冬竣工的和州捷运 1 号线一期（历阳北关—天门港）。',
      companies: companies1985,
      coRule: { xfer: 1 },
      coTier: [
        ['hz_hmrt', 'hz_tmport', 0],
        ['hz_hmrt', 'hz_wjexp', 1],
        ['hz_hmrt', 'roc_rail', 1],
        ['hz_tmport', 'roc_rail', 1],
        ['hz_wjexp', 'roc_rail', 1],
      ],
      lines: [
        { name: '和州捷运1号线', color: '#0f766e', coKey: 'hz_hmrt', type: 'elevated', year: OPEN_1985, stations: line1Stations1985 },
      ],
    },
    dataNote: [
      ['立邦沿革', 'hist', '1949 年《历阳停战与特别宪章》划江而治，和县与含山十八镇遂立为中华民国框架下的和州自治共和国，定一市四县建制。'],
      ['山川格局', 'hist', '长江绕东、裕溪循南，四大山体与香泉湖划为生态红线；历阳—濮集与天门港—姥桥合拢为双核高密大城，乌江、环峰、运漕各自繁荣。'],
      ['度支货币', 'est', '全境通行和州元（HZD），财政、造价与票价按高收入自由港城邦体量核算。'],
    ],
    lineColorsNice: ['#0f766e', '#0284c7', '#d97706', '#dc2626', '#7c3aed', '#16a34a', '#be185d', '#4f46e5'],
    airport: { id: 'hz_apt', name: '和州国际机场' },
    urbanYear: 1985,
  };

  // ---------- 经营与经济参数（和州元 HZD，1985 年价格） ----------
  const bc = base.cfg;
  const cfg = Object.assign({}, bc, {
    W: W, H: H,
    START: { y: 1985, m: 1, d: 1, minute: 360 },
    money: { code: 'HZD', unit: '和州元', wan: '万和州元', yi: '亿和州元', sym: 'HZ$' },
    growth: Object.assign({}, bc.growth, {
      popCurve: [[1985, 2.80e6], [1995, 3.35e6], [2005, 3.85e6], [2015, 4.18e6], [2026, 4.38e6], [2040, 4.55e6], [2100, 4.65e6]],
      histEnd: 2026,
      jobsRatio: [[1985, 0.56], [2000, 0.60], [2026, 0.64], [2045, 0.65]],
    }),
    econBase: 1985,
    cost: CM.REAL_CN ? CM.REAL_CN.makeCost('nj', 1985) : bc.cost,
    ops: CM.REAL_CN ? CM.REAL_CN.makeOps('nj', 1985) : bc.ops,
    fareDefault: { mode: 'flat', flat: 2.5 },
    fareRange: { min: 0, max: 18, step: 0.2, scale: true },
    economy: Object.assign({}, bc.economy, {
      startFunds: 380000,
      debtLimit: -620000,
      rewardScale: 1.0,
      bonds: CM.REAL_CN ? CM.REAL_CN.bonds() : bc.economy.bonds,
      grantBase: [[1985, 24000], [1995, 38000], [2005, 56000], [2015, 76000], [2026, 92000], [2045, 118000]],
    }),
    macro: Object.assign({}, bc.macro, {
      area: '和州自治共和国（一市四县 18 镇）',
      gdp0: 14500000, // 1985 年约 1,450 亿和州元
      revRatio: [[1985, 0.088], [2000, 0.095], [2015, 0.102], [2026, 0.105], [2045, 0.108]],
      longRun: { infl: 0.021 },
      histEnd: 2026,
    }),
  });

  // ---------- 注册地图 ----------
  const lyCam = ll(31.70, 118.31);
  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'hezhou',
    name: '和州自治共和国',
    city: '和州自治共和国',
    saveName: '和州-1985',
    title: '和州自治共和国 · 1985',
    sub: '1985 年起 · 和州元 · 双核高密城邦',
    desc: '《历阳停战与特别宪章》立邦三十六载，一市四县十八镇已呈双核连片气象。'
      + '历阳—濮集与天门港—姥桥两大高密组团成形，首条南北捷运刚刚启航，江淮自由港的黄金十年正由此展开。',
    facts: [['范围', '68 km × 80 km'], ['起始', '1985 年'], ['人口', '280 万 → 438 万'], ['货币', '和州元（HZD）'], ['建制', '一市四县 18 镇']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1, scenario: 'hezhou-1985',
    region: '架空历史', tagline: '长江上的瑞士 · 双口径口岸自由港', difficulty: 3, tags: ['双核大城', '双口径海关', '高密城邦', '多公司'],
    intro: '民国七十四年的和州自治共和国正值黄金时代：北控乌江、石杨、昭关、运漕四大口岸，东隔长江望江南本土。'
      + '依托和州元低税自由港体制与多公司轨交网络，在四大生态红线之间勾勒江淮明珠的百年格局。',
    features: [
      ['factory', '双核大城与三副城', '历阳—濮集、天门港—姥桥合拢成形；乌江、环峰、运漕各自繁盛'],
      ['train', '捷运干线启航', '1985 年既有和州捷运 1 号线（历阳北关—天门港）'],
      ['coin', '和州元自由港经济', '280 万→438 万高密城邦体量，强 R+P / TOD 与 REITs 经营空间'],
    ],
    highlights: [[1985, '1号线一期通车'], [1988, '南北探亲通商潮'], [1995, '天门越江长桥奠基'], [2002, '历阳外滩金融扩容'], [2016, '双岸直航试行']],
    geo: Object.assign({}, GH),
    econ: { devOffset: 12, money: 1.0 },
    data: d,
    cfg: cfg,
    cam: { cx: lyCam[0], cy: lyCam[1], zoom: 16 },
  });
})(window.CM);
