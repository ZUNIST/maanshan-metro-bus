'use strict';
// 南京全域（11 区全覆盖）· 2000 自制扩展剧本。
// 地理来自 js/geo_njall.js（348 × 624 格，87 km × 156 km，ZONE = 12）。
// 基底继承南京标准版（data_nj.js）全部核心片区、明城墙、地标、事件与任务，完整补齐六合、浦口西、栖霞东、江宁南、溧水与高淳全域数据。
(function (CM) {
  if (!CM.MAP_LIST) return;
  const njMap = CM.MAP_LIST.find(function (m) { return m.id === 'nj'; });
  const G = CM.GEOS && CM.GEOS.njall;
  if (!njMap || !G || !G.proj) return;

  const P = G.proj, PN = njMap.geo.proj;
  const DX = (PN.lon0 - P.lon0) * P.kx;
  const DY = (P.lat0 - PN.lat0) * P.ky;
  const sx = function (x) { return +(x + DX).toFixed(2); };
  const sy = function (y) { return +(y + DY).toFixed(2); };
  const llW = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const anchor = function (name, x, y, r) { return { name: name, x: x, y: y, r: r }; };
  const cp = function (v) {
    if (Array.isArray(v)) return v.map(cp);
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };
  const mapPt = function (p) { return [sx(p[0]), sy(p[1])]; };
  const mapPoly = function (poly) {
    if (!Array.isArray(poly) || !poly.length) return poly;
    if (typeof poly[0][0] === 'number') return poly.map(mapPt);
    return poly.map(mapPoly);
  };
  const mapObj = function (o) {
    if (!o || typeof o !== 'object') return o;
    if (Number.isFinite(o.x) && Number.isFinite(o.y)) { o.x = sx(o.x); o.y = sy(o.y); }
    return o;
  };
  const mapTask = function (t) {
    const o = cp(t);
    if (Array.isArray(o.anchors)) o.anchors = o.anchors.map(function (a) { return Array.isArray(a) ? a : mapObj(a); });
    if (Array.isArray(o.parts)) for (const p of o.parts) if (Array.isArray(p.anchors)) p.anchors = p.anchors.map(function (a) { return Array.isArray(a) ? a : mapObj(a); });
    return o;
  };

  const nj = cp(njMap.data);
  const data = cp(nj);

  // 1. 坐标平移核心地物
  data.walls = (nj.walls || []).map(function (w) {
    const o = cp(w);
    o.lines = (o.lines || []).map(function (l) { return l.map(mapPt); });
    return o;
  });
  data.runways = (nj.runways || []).map(function (r) {
    return Object.assign({}, r, { a: mapPt(r.a), b: mapPt(r.b) });
  });
  data.bgViz = {
    ferries: ((nj.bgViz && nj.bgViz.ferries) || []).map(function (f) {
      return Object.assign({}, f, { pts: f.pts.map(mapPt) });
    }),
  };
  data.landmarks = (nj.landmarks || []).map(mapObj);
  data.facilities = (nj.facilities || []).map(function (f) {
    const o = cp(f);
    if (Array.isArray(o.at)) o.at = mapPt(o.at);
    if (Array.isArray(o.rw)) o.rw = o.rw.map(mapPt);
    return o;
  });
  data.traits = (nj.traits || []).map(function (t) {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos);
    return o;
  });

  // 2. 补充全域片区（保留原核心区，替换 lishui/outside 并新增六合、浦口西、栖霞东、江宁南、溧水、高淳）
  const baseRegions = [];
  for (const r of nj.regions || []) {
    if (r.id === 'outside' || r.id === 'outside_mas' || r.id === 'jurong' || r.id === 'lishui') continue;
    if (r.poly) r.poly = mapPoly(r.poly);
    baseRegions.push(r);
  }
  const extraRegions = [
    { id: 'luhe_core', name: '六合城区（雄州·龙池）', streets: ['雄州街道', '龙池街道'], open: 2005, plan: 'mix', note: '六合中心城区与雄州商圈' },
    { id: 'luhe_outer', name: '六合北部与东部', streets: ['横梁街道', '冶山街道', '金牛湖街道', '竹镇镇', '程桥街道', '马鞍街道', '龙袍街道'], open: 2012, plan: 'res', note: '金牛湖、冶山与龙袍新城' },
    { id: 'pukou_w', name: '浦口西部（桥林·星甸·汤泉）', streets: ['桥林街道', '星甸街道', '汤泉街道'], open: 2012, plan: 'res', note: '桥林新城与老山南麓' },
    { id: 'longtan', name: '栖霞东（龙潭新城）', streets: ['龙潭街道'], poly: [llW(32.21, 118.99), llW(32.21, 119.12), llW(32.12, 119.12), llW(32.12, 118.99)], open: 2012, plan: 'ind', note: '龙潭港与栖霞东部产业区' },
    { id: 'jiangning_e', name: '江宁东（汤山·淳化·湖熟）', streets: ['汤山街道', '淳化街道', '湖熟街道'], open: 2010, plan: 'res' },
    { id: 'jiangning_s', name: '江宁南（横溪）', streets: ['横溪街道'], open: 2012, plan: 'res' },
    { id: 'lishui_core', name: '溧水城区（永阳·柘塘）', district: ['溧水区'], streets: ['永阳街道', '柘塘街道'], open: 2010, plan: 'mix', note: '溧水主城与空港开发区' },
    { id: 'lishui_s', name: '溧水外围（石湫·洪蓝·白马）', streets: ['石湫街道', '洪蓝街道', '东屏街道', '白马镇', '晶桥镇', '和凤镇'], open: 2015, plan: 'res' },
    { id: 'gaochun_core', name: '高淳城区（淳溪·古柏）', district: ['高淳区'], streets: ['淳溪街道', '古柏街道'], open: 2012, plan: 'mix', note: '固城湖畔高淳老城' },
    { id: 'gaochun_outer', name: '高淳外围（桠溪·固城·砖墙）', streets: ['漆桥街道', '固城街道', '东坝街道', '桠溪街道', '砖墙镇', '阳江镇'], open: 2016, plan: 'res' },
    // 镇江句容（开放为可建设区，支撑宁句同城走廊）
    { id: 'jurong_core', name: '镇江句容（华阳·崇明·宝华·黄梅）', streets: ['华阳街道', '崇明街道', '宝华镇', '黄梅街道'], open: 2010, plan: 'mix', note: '句容主城与仙林东宝华新城，宁句同城核心片区' },
    { id: 'jurong_outer', name: '镇江句容外围（郭庄·下蜀·边城·天王）', district: ['句容市'], streets: ['郭庄镇', '下蜀镇', '边城镇', '后白镇', '天王镇', '茅山镇'], open: 2014, plan: 'res', note: '句容空港郭庄、滨江下蜀与南部乡镇' },
    // 11 区级兜底片区：凡属于南京市 11 区境内但未被上方街道细分的区域均归入对应区可开发，避免误判为市外
    // v4.25：按宁马双城图（data_msnj.js）的南京部分拆成主城五区各自的兜底片区——
    // 原来一个「南京主城片区」横跨玄武/秦淮/建邺/鼓楼/雨花台，区域经济图层没法按区分账（五区挤成一片）。
    { id: 'nj_fb_xw', name: '南京玄武片区', district: ['玄武区'], open: 2000, plan: 'mix' },
    { id: 'nj_fb_qh', name: '南京秦淮片区', district: ['秦淮区'], open: 2000, plan: 'mix' },
    { id: 'nj_fb_jy', name: '南京建邺片区', district: ['建邺区'], open: 2000, plan: 'mix' },
    { id: 'nj_fb_gl', name: '南京鼓楼片区', district: ['鼓楼区'], open: 2000, plan: 'mix' },
    { id: 'nj_fb_yh', name: '南京雨花台片区', district: ['雨花台区'], open: 2000, plan: 'mix' },
    { id: 'nj_fb_qx', name: '栖霞外围片区', district: ['栖霞区'], open: 2008, plan: 'mix' },
    { id: 'nj_fb_pk', name: '浦口外围片区', district: ['浦口区'], open: 2010, plan: 'res' },
    { id: 'nj_fb_lh', name: '六合外围片区', district: ['六合区'], open: 2012, plan: 'res' },
    { id: 'nj_fb_jn', name: '江宁外围片区', district: ['江宁区'], open: 2010, plan: 'res' },
    { id: 'nj_fb_ls', name: '溧水外围片区', district: ['溧水区'], open: 2014, plan: 'res' },
    { id: 'nj_fb_gc', name: '高淳外围片区', district: ['高淳区'], open: 2015, plan: 'res' },
    // 边缘邻近市域按地级市划分（市外禁建、线路可穿过）
    { id: 'border_cz', name: '滁州市（市外）', district: ['来安县', '全椒县', '南谯区', '琅琊区', '天长市', '明光市'], open: null, empty: true, passOnly: true, lockNote: '安徽滁州市辖区，不属于建设范围：线路可穿过，不能设站' },
    { id: 'border_mas', name: '马鞍山市（市外）', district: ['花山区', '雨山区', '博望区', '当涂县', '和县', '马鞍山市经济技术开发区', '雨山经济开发区', '慈湖高新技术产业开发区'], open: null, empty: true, passOnly: true, lockNote: '安徽马鞍山市辖区，不属于建设范围：线路可穿过，不能设站' },
    { id: 'border_wh', name: '芜湖市（市外）', district: ['镜湖区', '鸠江区', '湾沚区', '弋江区'], open: null, empty: true, passOnly: true, lockNote: '安徽芜湖市辖区，不属于建设范围：线路可穿过，不能设站' },
    { id: 'border_xc', name: '宣城市（市外）', district: ['宣州区', '郎溪县'], open: null, empty: true, passOnly: true, lockNote: '安徽宣城市辖区，不属于建设范围：线路可穿过，不能设站' },
    { id: 'border_yz', name: '扬州市（市外）', district: ['仪征市', '高邮市'], open: null, empty: true, passOnly: true, lockNote: '江苏扬州市辖区，不属于建设范围：线路可穿过，不能设站' },
    { id: 'border_zj', name: '镇江市（市外）', district: ['丹徒区'], open: null, empty: true, passOnly: true, lockNote: '江苏镇江丹徒区，不属于建设范围：线路可穿过，不能设站' },
    { id: 'border_changz', name: '常州市（市外）', district: ['溧阳市'], open: null, empty: true, passOnly: true, lockNote: '江苏常州溧阳市，不属于建设范围：线路可穿过，不能设站' },
  ];
  data.regions = baseRegions.concat(extraRegions);
  data.defaultRegion = { id: 'outer', name: '邻省外围（市外）', open: null, empty: true, passOnly: true, lockNote: '南京市域外邻省区域：线路可穿过，不能设站' };

  // 3. 人口与就业中心（核心平移 + 补齐浦口西/六合/江宁/溧水/高淳等 41 个外围城镇与副中心）
  const extraCenterSpecs = [
    [32.034, 118.446, 6500, 4800, 1.3],  // 星甸
    [31.949, 118.533, 9500, 11000, 1.5], // 桥林新城
    [32.090, 118.513, 5200, 4200, 1.2],  // 汤泉
    [31.853, 118.453, 4600, 3800, 1.2],  // 乌江（浦口）
    [32.134, 118.567, 4800, 3600, 1.2],  // 永宁
    [32.055, 118.627, 12000, 10500, 1.5],// 浦口江浦
    [32.136, 118.718, 13000, 10000, 1.4],// 桥北
    [32.219, 118.739, 14000, 13000, 1.5],// 大厂
    [32.337, 118.832, 19000, 15000, 1.6],// 六合雄州
    [32.321, 118.815, 9500, 8500, 1.3],  // 龙池
    [32.321, 118.925, 5200, 4000, 1.2],  // 横梁
    [32.502, 118.676, 4800, 3200, 1.2],  // 竹镇
    [32.385, 118.732, 4200, 3000, 1.1],  // 程桥
    [32.515, 118.842, 4000, 3200, 1.1],  // 冶山
    [32.468, 118.959, 5800, 4600, 1.2],  // 金牛湖
    [32.205, 118.949, 4500, 3500, 1.2],  // 龙袍
    [32.181, 119.058, 7000, 12000, 1.4], // 龙潭新城
    [32.101, 118.916, 15000, 14000, 1.5],// 仙林
    [31.955, 118.835, 22000, 19000, 1.6],// 江宁东山
    [32.060, 119.053, 7800, 7200, 1.3],  // 汤山
    [31.938, 118.922, 7500, 6200, 1.3],  // 淳化
    [31.863, 118.975, 5800, 4800, 1.2],  // 湖熟
    [31.776, 118.860, 9000, 10500, 1.4], // 禄口新城
    [31.793, 118.552, 6800, 7200, 1.3],  // 铜井（精确建成区）
    [31.914, 118.661, 8000, 7500, 1.3],  // 古雄
    [31.858, 118.590, 6800, 8200, 1.3],  // 江宁滨江
    [31.723, 118.777, 4600, 3800, 1.2],  // 横溪
    [31.864, 118.690, 4800, 4200, 1.2],  // 谷里
    [31.910, 118.636, 9500, 10000, 1.4], // 板桥
    [31.662, 119.039, 17500, 13000, 1.6],// 溧水永阳
    [31.756, 118.914, 7200, 9200, 1.3],  // 溧水柘塘
    [31.651, 118.901, 4800, 4200, 1.2],  // 石湫
    [31.611, 118.979, 4400, 3600, 1.2],  // 洪蓝
    [31.678, 119.124, 4200, 3500, 1.1],  // 东屏
    [31.578, 119.152, 4000, 3200, 1.1],  // 白马
    [31.336, 118.881, 15500, 12000, 1.6],// 高淳淳溪
    [31.393, 118.922, 5800, 6200, 1.2],  // 古柏
    [31.371, 119.161, 4800, 3600, 1.2],  // 高淳桠溪
    [31.362, 118.976, 4000, 3000, 1.1],  // 固城
    [31.385, 119.028, 3800, 2900, 1.1],  // 漆桥
    [31.298, 119.058, 4000, 3100, 1.1],  // 东坝
    [31.288, 118.782, 3800, 2800, 1.1],  // 阳江
    // 句容建成区中心
    [31.946, 119.163, 19000, 15000, 1.5],// 句容主城崇明
    [31.940, 119.179, 13000, 10000, 1.3],// 句容华阳新城
    [31.968, 119.158, 10000, 14000, 1.3],// 句容经开区
    [32.143, 119.040, 15000, 11000, 1.4],// 宝华新城
    [32.140, 119.023, 7000, 9500, 1.2],  // 宝华西产业区
    [32.012, 119.145, 7500, 6500, 1.2],  // 黄梅
    [32.171, 119.180, 8000, 9500, 1.3],  // 下蜀
    [31.808, 119.031, 8500, 8000, 1.3],  // 郭庄
    [32.085, 119.175, 4500, 3600, 1.1],  // 边城
    [31.807, 119.184, 5000, 4000, 1.1],  // 后白
    [31.748, 119.207, 4800, 3800, 1.1],  // 天王
  ];
  data.centers = (nj.centers || []).map(mapObj).concat(extraCenterSpecs.map(function (c) {
    const pt = llW(c[0], c[1]);
    return { x: pt[0], y: pt[1], pop: c[2], jobs: c[3], r: c[4] };
  }));
  data.rural = { pop: 320, jobs: 80 };

  // 4. 全域外围设施与区域标签
  const fPt = function (lat, lon) { return llW(lat, lon); };
  data.facilities = data.facilities.concat([
    { id: 'nj_north', n: '南京北站', t: 'rail', at: fPt(32.178, 118.698), y0: 2024, pax: [[2024, 1.5], [2030, 3.5]], note: '江北新区规划大型高铁枢纽。' },
    { id: 'nj_luhe', n: '六合雄州', t: 'shop', at: fPt(32.341, 118.842), w: 0.018 },
    { id: 'nj_jnh', n: '金牛湖风景区', t: 'scenic', at: fPt(32.479, 118.932), w: 0.008 },
    { id: 'nj_longtan', n: '龙潭港', t: 'cbd', at: fPt(32.186, 119.076), y0: 2005, w: 0.012 },
    { id: 'nj_tangshan', n: '汤山温泉旅游区', t: 'scenic', at: fPt(32.060, 119.040), w: 0.012 },
    { id: 'nj_jnw', n: '江宁西站', t: 'rail', at: fPt(31.839, 118.613), y0: [2015, 12], pax: [[2016, 0.2], [2025, 0.5]] },
    { id: 'nj_lishui_st', n: '溧水站', t: 'rail', at: fPt(31.651, 119.035), y0: [2013, 7], pax: [[2014, 0.3], [2025, 0.7]] },
    { id: 'nj_wuxiang', n: '无想山森林公园', t: 'park', at: fPt(31.608, 119.022), w: 0.006 },
    { id: 'nj_gaochun', n: '高淳老街', t: 'scenic', at: fPt(31.326, 118.876), w: 0.012 },
    { id: 'nj_guchenghu', n: '固城湖度假区', t: 'park', at: fPt(31.298, 118.928), w: 0.008 },
    { id: 'jr_st', n: '句容站', t: 'rail', at: fPt(31.955, 119.176), y0: [2023, 9], pax: [[2024, 0.4], [2030, 0.9]] },
    { id: 'jr_cbd', n: '句容城区商圈', t: 'shop', at: fPt(31.946, 119.163), w: 0.016 },
    { id: 'jr_baohuashan', n: '宝华山国家森林公园', t: 'scenic', at: fPt(32.132, 119.092), w: 0.009 },
  ]);
  data.districtLabels = [
    ['玄武', llW(32.049, 118.798)],
    ['秦淮', llW(32.020, 118.795)],
    ['鼓楼', llW(32.066, 118.769)],
    ['建邺', llW(32.004, 118.732)],
    ['雨花台', llW(31.992, 118.779)],
    ['栖霞', llW(32.112, 118.908)],
    ['浦口', llW(32.055, 118.627)],
    ['江宁', llW(31.955, 118.835)],
    ['六合', llW(32.337, 118.832)],
    ['溧水', llW(31.662, 119.039)],
    ['高淳', llW(31.336, 118.881)],
    ['古雄', llW(31.914, 118.661)],
    ['桥北', llW(32.136, 118.718)],
    ['淳化', llW(31.938, 118.922)],
    ['铜井', llW(31.793, 118.552)],
    ['桥林', llW(31.949, 118.533)],
    ['大厂', llW(32.219, 118.739)],
    ['仙林', llW(32.101, 118.916)],
    ['龙潭', llW(32.181, 119.058)],
    ['汤山', llW(32.060, 119.053)],
    ['禄口', llW(31.776, 118.860)],
    ['金牛湖', llW(32.468, 118.959)],
    ['柘塘', llW(31.756, 118.914)],
    ['桠溪', llW(31.371, 119.161)],
    ['句容', llW(31.946, 119.163)],
    ['宝华', llW(32.143, 119.040)],
    ['郭庄', llW(31.808, 119.031)],
    ['下蜀', llW(32.171, 119.180)],
  ];

  // v4.25 区域经济图层两级（照宁马双城图 data_msnj.js 的南京部分）：
  // 大区 = 南京 11 区 + 句容（图内可建设的市域），片区 = baseRegions + extraRegions 的各片。
  // 缺 districtTier 时图层会退化成「按片区」一级，11 区无法分区统计。
  data.districtTier = ['鼓楼', '玄武', '秦淮', '建邺', '雨花台', '栖霞', '江宁', '浦口', '六合', '溧水', '高淳', '句容'];
  data.districtAt = {
    鼓楼: llW(32.066, 118.769), 玄武: llW(32.049, 118.798), 秦淮: llW(32.020, 118.795),
    建邺: llW(32.004, 118.732), 雨花台: llW(31.992, 118.779), 栖霞: llW(32.112, 118.908),
    浦口: llW(32.055, 118.627), 江宁: llW(31.955, 118.835), 六合: llW(32.337, 118.832),
    溧水: llW(31.662, 119.039), 高淳: llW(31.336, 118.881), 句容: llW(31.946, 119.163),
  };
  data.districtOf = {
    // 主城细分片区（data_nj.js 原有）
    xinjiekou: '鼓楼', gulou_n: '鼓楼', xiaguan: '鼓楼', nj_fb_gl: '鼓楼',
    zhongshan: '玄武', xuanwu_e: '玄武', nj_fb_xw: '玄武',
    minggugong: '秦淮', fuzimiao: '秦淮', qinhuai_e: '秦淮', qinhuai_s: '秦淮', nj_fb_qh: '秦淮',
    hexi_cbd: '建邺', hexi_n: '建邺', hexi: '建邺', jiangxinzhou: '建邺', nj_fb_jy: '建邺',
    yuhua: '雨花台', tiexinqiao: '雨花台', banqiao: '雨花台', nj_fb_yh: '雨花台',
    maigaoqiao: '栖霞', xianlin: '栖霞', qixia: '栖霞', baguazhou: '栖霞', longtan: '栖霞', nj_fb_qx: '栖霞',
    maqun: '栖霞', dongshan: '江宁', jiangning_kfq: '江宁', lukou: '江宁', airport: '江宁',
    jiangning_w: '江宁', jiangning_e: '江宁', jiangning_s: '江宁', nj_fb_jn: '江宁',
    jiangbei_xq: '浦口', qiaobei: '浦口', jiangpu: '浦口', pukou_w: '浦口', nj_fb_pk: '浦口',
    dachang: '六合', luhe_core: '六合', luhe_outer: '六合', nj_fb_lh: '六合',
    lishui_core: '溧水', lishui_s: '溧水', nj_fb_ls: '溧水',
    gaochun_core: '高淳', gaochun_outer: '高淳', nj_fb_gc: '高淳',
    jurong_core: '句容', jurong_outer: '句容',
  };

  // 5. 平移阶段、历史任务、动态任务、策略挑战与补充全域市域线路任务
  data.eras = (nj.eras || []).map(function (e) {
    const o = cp(e);
    if (Array.isArray(o.goals)) o.goals = o.goals.map(mapTask);
    return o;
  });
  data.histTasks = (nj.histTasks || []).map(mapTask);
  const pLuhe = fPt(32.341, 118.842), pQiaobei = mapPt([61.6, 46.3]), pJnh = fPt(32.478, 118.926);
  const pLukou = mapPt([120.4, 234.3]), pLishui = fPt(31.653, 119.028), pGaochun = fPt(31.327, 118.891);
  const pMaqun = mapPt([116.5, 92.8]), pTangshan = fPt(32.060, 119.053), pJurong = fPt(31.946, 119.163);
  data.histTasks.push(
    { id: 'njall_s8', appear: [2010, 1], deadline: [2018, 12], type: 'connect', reward: 65000, title: '江北北延·六合与金牛湖', desc: '连通泰冯路、雄州与金牛湖，把六合主城纳入南京轨交网。', anchors: [anchor('泰冯路', pQiaobei[0], pQiaobei[1], 4), anchor('雄州', pLuhe[0], pLuhe[1], 4), anchor('金牛湖', pJnh[0], pJnh[1], 4)] },
    { id: 'njall_s6', appear: [2014, 1], deadline: [2022, 12], type: 'connect', reward: 65000, title: '宁句城际线（S6）', desc: '东出马群经汤山直通镇江句容主城，打造宁镇扬同城示范走廊。', anchors: [anchor('马群', pMaqun[0], pMaqun[1], 4), anchor('汤山', pTangshan[0], pTangshan[1], 4), anchor('句容', pJurong[0], pJurong[1], 4)] },
    { id: 'njall_s7', appear: [2013, 1], deadline: [2022, 12], type: 'connect', reward: 65000, title: '宁溧城际线', desc: '连通禄口机场、柘塘与溧水城区，支撑南部副城发展。', anchors: [anchor('禄口机场', pLukou[0], pLukou[1], 4), anchor('溧水', pLishui[0], pLishui[1], 4)] },
    { id: 'njall_s9', appear: [2015, 1], deadline: [2024, 12], type: 'connect', reward: 75000, title: '宁高跨石臼湖线', desc: '跨过石臼湖连接禄口新城与高淳城区，实现“区区通地铁”。', anchors: [anchor('禄口机场', pLukou[0], pLukou[1], 4), anchor('高淳', pGaochun[0], pGaochun[1], 4)] }
  );
  data.dynTasks = (nj.dynTasks || []).map(mapTask);
  data.scenarios = (nj.scenarios || []).map(cp);
  data.places = (G.places || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; });
  data.briefing = Object.assign({}, nj.briefing, {
    lead: '2000 年的南京全域地图：涵盖主城、江宁、浦口、六合、溧水、高淳全部 11 个市辖区（87 km × 156 km）。从明城墙下的第一条地铁起步，向北延伸到金牛湖，向南跨过石臼湖直抵高淳。',
  });
  data.dataNote = [
    ['真实地理', 'hist', '由南京全域 OpenStreetMap（118.34°–119.26°E，31.21°–32.62°N，348 × 624 格）与标准版核心区高精地理拼接而成。'],
    ['史实参考', 'hist', '覆盖南京 11 个行政区街道区划、过江通道、高铁枢纽与市域新城发展时序。'],
    ['估算与模拟', 'est', '全域口径 2000 年常住人口约 613 万人，2020 年约 931 万人，2021 年之后按模型推演。'],
  ];

  // 6. 校准锚点
  const ST = {}; for (const p of G.places || []) if (p[3] <= 1 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  for (const t of data.histTasks.concat(data.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }

  const cfg = Object.assign({}, njMap.cfg, {
    W: 348, H: 624, ZONE: 12,
    START: { y: 2000, m: 1, d: 1, minute: 360 },
    growth: Object.assign({}, njMap.cfg.growth, {
      popCurve: [[2000, 6.15e6], [2005, 6.90e6], [2010, 8.01e6], [2015, 8.24e6], [2020, 9.31e6], [2024, 9.58e6], [2025, 9.64e6], [2027, 9.75e6], [2030, 9.85e6], [2050, 9.95e6], [2300, 10.0e6]],
      histEnd: 2025,
    }),
    econBase: 2000,
    cost: CM.REAL_CN.makeCost('nj', 2000),
    ops: CM.REAL_CN.makeOps('nj', 2000),
    economy: Object.assign({}, njMap.cfg.economy, {
      startFunds: 210000,
      grantBase: [[2000, 16500], [2005, 26000], [2010, 52000], [2015, 115000], [2020, 166000], [2025, 170000], [2027, 178000], [2035, 218000], [2050, 270000]],
      debtLimit: -260000,
      rewardScale: 1.0,
      bonds: CM.REAL_CN.bonds(),
    }),
    macro: Object.assign({}, njMap.cfg.macro, {
      area: '南京市全域 11 区（含六合、浦口、江宁、溧水、高淳）',
      gdp0: 10200000,
      longRun: { infl: 0.016 },
      histEnd: 2025,
    }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'njall',
    name: '南京（全域 11 区）',
    city: '南京',
    saveName: '南京-全域',
    title: '南京（全域）· 2000',
    sub: '自制扩展 · 全域 11 区 · 2000 年起 · 人民币',
    desc: '自制全域扩展剧本：完整涵盖南京 11 个行政区（主城、江宁、浦口、六合、溧水、高淳），范围扩展至 87 km × 156 km，从零修起贯通全南京的都市与市域轨交网。',
    facts: [['范围', '87 km × 156 km'], ['起始', '2000 年'], ['人口', '约 615 万'], ['辖区', '11 区全覆盖']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 1,
    scenario: 'njall-2000',
    region: '中国内地',
    tagline: '北抵金牛湖，南跨石臼湖，完整南京 11 区',
    difficulty: 3,
    tags: ['自制剧本', '全域11区', '市域铁路', '无地铁开局'],
    intro: data.briefing.lead,
    features: [
      ['map', '南京 11 区全覆盖', '在标准版基础上补齐六合、浦口西、栖霞东、江宁南、溧水与高淳全境，体验“区区通地铁”'],
      ['train', '市域延伸任务', '新增 S8 六合金牛湖、S7 宁溧线与 S9 跨石臼湖宁高线历史挑战任务'],
    ],
    highlights: [[2002, '河西新城开发'], [2011, '南京南站启用'], [2014, '青奥会与 S8 通往六合'], [2017, '宁高线跨石臼湖通车'], [2018, '宁溧线通车，实现区区通地铁']],
    geo: G,
    econ: { devOffset: -4, money: 1 },
    data: data,
    cfg: cfg,
    cam: { cx: sx(86), cy: sy(96), zoom: 12 },
  });
})(window.CM);
