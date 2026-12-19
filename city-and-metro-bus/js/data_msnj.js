'use strict';
// 南京–马鞍山–滁州三城全域 · 2000 独立剧本（单图三账模式）。
// 地理来自 js/geo_msnj.js（由 tools/build-geo-msnj.mjs 从 geo_njall.js、geo_ms.js 与皖苏西北角 OSM 拼接生成，
// 540 × 630 格，ZONE = 15）：完整覆盖南京 11 个市辖区全境与马鞍山全域（含主城、当涂、博望、和县、含山、沈巷）。
// 账户划分：南京（nj）、马鞍山（ms）与滁州（cz）共用连续线网与时钟，各自独立拨款、融资与分账核算。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let msMap = null, njMap = null;
  for (const m of CM.MAP_LIST) {
    if (m.id === 'ms') msMap = m;
    if (m.id === 'nj') njMap = m;
  }
  const G = CM.GEOS && CM.GEOS.msnj;
  if (!msMap || !njMap || !G || !G.proj) return;

  const U = CM.U;
  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };

  // 坐标换算：与 tools/build-geo-msnj.mjs 保持完全一致
  const PT = G.proj, PN = njMap.geo.proj, PM = msMap.geo.proj;
  const llW = function (lat, lon) { return [+((lon - PT.lon0) * PT.kx).toFixed(2), +((PT.lat0 - lat) * PT.ky).toFixed(2)]; };
  const NJ_DX = (PN.lon0 - PT.lon0) * PT.kx;
  const NJ_DY = (PT.lat0 - PN.lat0) * PT.ky;
  const njX = x => +(x + NJ_DX).toFixed(2);
  const njY = y => +(y + NJ_DY).toFixed(2);

  const MS_SX = PT.kx / PM.kx, MS_SY = PT.ky / PM.ky;
  const MS_TX = (PM.lon0 - PT.lon0) * PT.kx, MS_TY = (PT.lat0 - PM.lat0) * PT.ky;
  const msX = x => +(x * MS_SX + MS_TX).toFixed(2);
  const msY = y => +(y * MS_SY + MS_TY).toFixed(2);

  const mapPt = (p, fx, fy) => [fx(p[0]), fy(p[1])];
  const mapPoly = (poly, fx, fy) => {
    if (!Array.isArray(poly) || !poly.length) return poly;
    if (typeof poly[0][0] === 'number') return poly.map(p => mapPt(p, fx, fy));
    return poly.map(ring => mapPoly(ring, fx, fy));
  };
  const mapObjXY = (o, fx, fy) => {
    if (!o || typeof o !== 'object') return o;
    if (Number.isFinite(o.x) && Number.isFinite(o.y)) { o.x = fx(o.x); o.y = fy(o.y); }
    return o;
  };
  const mapTask = (t, fx, fy, account) => {
    const o = cp(t);
    o.account = account;
    if (Array.isArray(o.anchors)) o.anchors = o.anchors.map(a => Array.isArray(a) ? a : mapObjXY(a, fx, fy));
    if (Array.isArray(o.parts)) for (const p of o.parts) if (Array.isArray(p.anchors)) p.anchors = p.anchors.map(a => Array.isArray(a) ? a : mapObjXY(a, fx, fy));
    return o;
  };
  const mapFac = (f, fx, fy) => {
    const o = cp(f);
    if (Array.isArray(o.at)) o.at = mapPt(o.at, fx, fy);
    if (Array.isArray(o.rw)) o.rw = o.rw.map(p => mapPt(p, fx, fy));
    return o;
  };

  const nj = cp(njMap.data);
  const ms = cp(msMap.data);

  // 1. 片区：南京既有片区 + 补齐浦口西/栖霞东/江宁南/溧水/高淳（account:'nj'） + 马鞍山全域片区（account:'ms'） + 境外禁建/可穿过区
  const njRegions = [];
  for (const r of nj.regions || []) {
    if (r.id === 'outside' || r.id === 'outside_mas' || r.id === 'jurong' || r.id === 'lishui') continue;
    if (r.id === 'jiangning_w') r.open = 2005;
    if (r.poly) r.poly = mapPoly(r.poly, njX, njY);
    r.account = 'nj';
    njRegions.push(r);
  }
  const njExtraRegions = [
    { id: 'luhe_core', name: '六合城区（雄州·龙池）', streets: ['雄州街道', '龙池街道'], open: 2005, plan: 'mix', account: 'nj' },
    { id: 'luhe_outer', name: '六合北部与东部', streets: ['横梁街道', '冶山街道', '金牛湖街道', '竹镇镇', '程桥街道', '马鞍街道', '龙袍街道'], open: 2012, plan: 'res', account: 'nj' },
    { id: 'pukou_w', name: '浦口西部（桥林·星甸·汤泉）', streets: ['桥林街道', '星甸街道', '汤泉街道'], open: 2012, plan: 'res', account: 'nj' },
    { id: 'longtan', name: '栖霞东（龙潭新城）', streets: ['龙潭街道'], poly: [llW(32.21, 118.99), llW(32.21, 119.12), llW(32.12, 119.12), llW(32.12, 118.99)], open: 2012, plan: 'ind', account: 'nj' },
    { id: 'jiangning_e', name: '江宁东（汤山·淳化·湖熟）', streets: ['汤山街道', '淳化街道', '湖熟街道'], open: 2010, plan: 'res', account: 'nj' },
    { id: 'jiangning_s', name: '江宁南（横溪）', streets: ['横溪街道'], open: 2012, plan: 'res', account: 'nj' },
    { id: 'lishui_core', name: '溧水城区（永阳·柘塘）', district: ['溧水区'], streets: ['永阳街道', '柘塘街道'], open: 2010, plan: 'mix', account: 'nj' },
    { id: 'lishui_s', name: '溧水外围（石湫·洪蓝·和凤）', streets: ['石湫街道', '洪蓝街道', '东屏街道', '白马镇', '晶桥镇', '和凤镇'], open: 2015, plan: 'res', account: 'nj' },
    { id: 'gaochun_core', name: '高淳城区（淳溪·古柏）', district: ['高淳区'], streets: ['淳溪街道', '古柏街道'], open: 2012, plan: 'mix', account: 'nj' },
    { id: 'gaochun_outer', name: '高淳湖区（砖墙·阳江·固城·漆桥）', streets: ['漆桥街道', '固城街道', '东坝街道', '桠溪街道', '砖墙镇', '阳江镇'], open: 2016, plan: 'res', account: 'nj' },
    { id: 'jurong_core', name: '镇江句容（华阳·崇明·宝华·黄梅）', streets: ['华阳街道', '崇明街道', '宝华镇', '黄梅街道'], open: 2010, plan: 'mix', account: 'nj' },
    { id: 'jurong_outer', name: '镇江句容外围（郭庄·下蜀·边城·天王）', district: ['句容市'], streets: ['郭庄镇', '下蜀镇', '边城镇', '后白镇', '天王镇', '茅山镇'], open: 2014, plan: 'res', account: 'nj' },
  ];
  const msRegions = [];
  const msBorderRegions = [];
  for (const r of ms.regions || []) {
    if (r.id === 'nj') continue;        // 剔除马鞍山原版中把南京设为境外的条目
    if (r.poly) r.poly = mapPoly(r.poly, msX, msY);
    if (r.id === 'jjz' && Array.isArray(r.streets)) {
      r.streets = r.streets.map(s => s === '江东街道' ? '马鞍山·江东街道' : s);
    }
    if (r.id === 'cs' && Array.isArray(r.streets)) {
      r.streets = r.streets.filter(s => s !== '梅山街道');
    }
    if (r.passOnly) {
      msBorderRegions.push(r);
    } else {
      r.account = 'ms';
      msRegions.push(r);
    }
  }
  const njFallbackRegions = [
    { id: 'nj_fb_xw', name: '玄武片区', district: ['玄武区'], open: 2000, plan: 'mix', account: 'nj' },
    { id: 'nj_fb_qh', name: '秦淮片区', district: ['秦淮区'], open: 2000, plan: 'mix', account: 'nj' },
    { id: 'nj_fb_jy', name: '建邺片区', district: ['建邺区'], open: 2000, plan: 'mix', account: 'nj' },
    { id: 'nj_fb_gl', name: '鼓楼片区', district: ['鼓楼区'], open: 2000, plan: 'mix', account: 'nj' },
    { id: 'nj_fb_yh', name: '雨花台片区', district: ['雨花台区'], open: 2000, plan: 'mix', account: 'nj' },
    { id: 'nj_fb_qx', name: '栖霞片区', district: ['栖霞区'], open: 2008, plan: 'mix', account: 'nj' },
    { id: 'nj_fb_pk', name: '浦口片区', district: ['浦口区'], open: 2010, plan: 'res', account: 'nj' },
    { id: 'nj_fb_lh', name: '六合片区', district: ['六合区'], open: 2012, plan: 'res', account: 'nj' },
    { id: 'nj_fb_jn', name: '江宁片区', district: ['江宁区'], open: 2010, plan: 'res', account: 'nj' },
    { id: 'nj_fb_ls', name: '溧水片区', district: ['溧水区'], open: 2014, plan: 'res', account: 'nj' },
    { id: 'nj_fb_gc', name: '高淳片区', district: ['高淳区'], open: 2015, plan: 'res', account: 'nj' },
  ];
  const msFallbackRegions = [
    { id: 'ms_fb_ys', name: '雨山·滨江片区', district: ['雨山区'], streets: ['雨山经济开发区'], open: 2000, plan: 'ind', account: 'ms' },
    { id: 'ms_fb_hs', name: '花山片区', district: ['花山区'], streets: ['慈湖高新技术产业开发区'], open: 2000, plan: 'mix', account: 'ms' },
    { id: 'ms_fb_jk', name: '马鞍山经开片区', streets: ['马鞍山经济技术开发区'], open: 2002, plan: 'ind', account: 'ms' },
    { id: 'ms_fb_bw', name: '博望片区', district: ['博望区'], open: 2012, plan: 'res', account: 'ms' },
    { id: 'ms_fb_dt', name: '当涂片区', district: ['当涂县'], open: 2006, plan: 'res', account: 'ms' },
    { id: 'ms_fb_hx', name: '和县片区', district: ['和县'], open: 2000, plan: 'res', account: 'ms' },
    { id: 'ms_fb_hanshan', name: '含山片区', district: ['含山县'], open: 2011, plan: 'res', account: 'ms' },
  ];
  const regions = njRegions.concat(njExtraRegions, msRegions, njFallbackRegions, msFallbackRegions, [
    { id: 'border_hf', name: '合肥市（市外）', district: ['巢湖市', '肥东县'], open: null, empty: true, passOnly: true, lockNote: '安徽合肥市辖区，不属于宁马滁三城建设范围：线路可以穿过，不能设站' },
    { id: 'border_wh', name: '芜湖市（市外）', district: ['镜湖区', '鸠江区', '弋江区', '湾沚区', '无为市'], open: null, empty: true, passOnly: true, lockNote: '安徽芜湖市辖区，不属于宁马滁三城建设范围：线路可以穿过，不能设站' },
    { id: 'border_xc', name: '宣城市（市外）', district: ['宣州区', '郎溪县'], open: null, empty: true, passOnly: true, lockNote: '安徽宣城市辖区，不属于宁马滁三城建设范围：线路可以穿过，不能设站' },
    { id: 'border_yz', name: '扬州市（市外）', district: ['仪征市', '高邮市'], open: null, empty: true, passOnly: true, lockNote: '江苏扬州市辖区，不属于宁马滁三城建设范围：线路可以穿过，不能设站' },
    { id: 'border_zj', name: '镇江市（市外）', district: ['丹徒区'], open: null, empty: true, passOnly: true, lockNote: '江苏镇江丹徒区，不属于宁马滁三城建设范围：线路可以穿过，不能设站' },
    { id: 'border_changz', name: '常州市（市外）', district: ['溧阳市'], open: null, empty: true, passOnly: true, lockNote: '江苏常州溧阳市，不属于宁马滁三城建设范围：线路可以穿过，不能设站' },
  ]);

  // 滁州 6 区县：由原 border_cz（市外禁建）改为三城建设范围（归滁州账户；路网已用滁州图对应部分并入 geo_msnj）
  for (const [id, name, dist, plan] of [
    ['cz_ly', '滁州·琅琊', '琅琊区', 'mix'],
    ['cz_nq', '滁州·南谯', '南谯区', 'res'],
    ['cz_la', '滁州·来安', '来安县', 'res'],
    ['cz_qj', '滁州·全椒', '全椒县', 'res'],
    ['cz_tc', '滁州·天长', '天长市', 'res'],
    ['cz_mg', '滁州·明光', '明光市', 'res'],
  ]) regions.push({ id: id, name: name, district: [dist], open: 2000, plan: plan, account: 'cz' });

  // 2. 明城墙、机场跑道、模拟道路、轮渡
  const walls = (nj.walls || []).map(w => {
    const o = cp(w);
    o.lines = (o.lines || []).map(line => line.map(p => mapPt(p, njX, njY)));
    return o;
  });
  const runways = (nj.runways || []).map(r => Object.assign({}, r, { a: mapPt(r.a, njX, njY), b: mapPt(r.b, njX, njY) }))
    .concat((ms.runways || []).map(r => Object.assign({}, r, { a: mapPt(r.a, msX, msY), b: mapPt(r.b, msX, msY) })));
  const simRoads = (nj.simRoads || []).map(r => Object.assign({}, r, { p: r.p.map(q => mapPt(q, njX, njY)) }))
    .concat((ms.simRoads || []).map(r => Object.assign({}, r, { p: r.p.map(q => mapPt(q, msX, msY)) })));
  const ferries = ((nj.bgViz && nj.bgViz.ferries) || []).map(f => Object.assign({}, f, { pts: f.pts.map(p => mapPt(p, njX, njY)) }))
    .concat(((ms.bgViz && ms.bgViz.ferries) || []).map(f => Object.assign({}, f, { pts: f.pts.map(p => mapPt(p, msX, msY)) })));

  // 3. 人口与就业中心：
  //    南京为 19 个大半径高斯中心（r ≈ 1.0–1.5），马鞍山为 OSM 建成区细格掩膜中心（r = 0.09）。
  //    按两城真实面积与人口比例（南京 460 万 / 马鞍山 216 万）校准中心权重，使 2000 年总人口 676 万合理分布在两城。
  const NJ_CENTER_K = 1.8, MS_POP_K = 1.15, MS_JOBS_K = 2.0;
  const njCenters = (nj.centers || []).map(c => {
    const o = mapObjXY(cp(c), njX, njY);
    o.pop = Math.round((o.pop || 0) * NJ_CENTER_K);
    o.jobs = Math.round((o.jobs || 0) * NJ_CENTER_K);
    return o;
  });
  const njExtraCenters = [
    [32.034, 118.446, 11000, 8500, 1.3],   // 星甸
    [31.949, 118.533, 15000, 18000, 1.5],  // 桥林新城
    [32.090, 118.513, 9000, 7200, 1.2],    // 汤泉
    [31.853, 118.453, 8200, 6800, 1.2],    // 乌江（浦口）
    [32.134, 118.567, 8500, 6400, 1.2],    // 永宁
    [32.055, 118.627, 20000, 17500, 1.5],  // 浦口江浦
    [32.136, 118.718, 22000, 17000, 1.4],  // 桥北
    [32.219, 118.739, 24000, 22000, 1.5],  // 大厂
    [32.337, 118.832, 32000, 26000, 1.6],  // 六合雄州
    [32.321, 118.815, 16000, 14500, 1.3],  // 龙池
    [32.321, 118.925, 9000, 7000, 1.2],    // 横梁
    [32.502, 118.676, 8500, 5600, 1.2],    // 竹镇
    [32.385, 118.732, 7400, 5200, 1.1],    // 程桥
    [32.515, 118.842, 7000, 5600, 1.1],    // 冶山
    [32.468, 118.959, 10000, 8000, 1.2],   // 金牛湖
    [32.205, 118.949, 8000, 6200, 1.2],    // 龙袍
    [32.181, 119.058, 12000, 19000, 1.4],  // 龙潭
    [32.101, 118.916, 24000, 22000, 1.5],  // 仙林
    [32.060, 119.053, 13000, 12000, 1.3],  // 汤山
    [31.938, 118.922, 12500, 10500, 1.3],  // 淳化
    [31.863, 118.975, 9500, 8000, 1.2],    // 湖熟
    [31.793, 118.552, 11500, 12500, 1.3],  // 铜井（精确建成区）
    [31.914, 118.661, 13500, 12500, 1.3],  // 古雄
    [31.858, 118.590, 11500, 13500, 1.3],  // 江宁滨江
    [31.723, 118.777, 8200, 6800, 1.2],    // 横溪
    [31.864, 118.690, 8500, 7200, 1.2],    // 谷里
    [31.910, 118.636, 16000, 17000, 1.4],  // 板桥
    [31.662, 119.039, 28000, 22000, 1.6],  // 溧水永阳
    [31.756, 118.914, 12000, 15000, 1.3],  // 溧水柘塘
    [31.651, 118.901, 8500, 7200, 1.2],    // 石湫
    [31.611, 118.979, 7800, 6500, 1.2],    // 洪蓝
    [31.678, 119.124, 7200, 6000, 1.1],    // 东屏
    [31.578, 119.152, 6800, 5500, 1.1],    // 白马
    [31.336, 118.881, 25000, 20000, 1.6],  // 高淳淳溪
    [31.393, 118.922, 9500, 10000, 1.2],   // 古柏
    [31.371, 119.161, 8200, 6200, 1.2],    // 高淳桠溪
    [31.362, 118.976, 7000, 5200, 1.1],    // 固城
    [31.385, 119.028, 6600, 5000, 1.1],    // 漆桥
    [31.298, 119.058, 7000, 5400, 1.1],    // 东坝
    [31.288, 118.782, 6600, 4800, 1.1],    // 阳江
    // 句容建成区中心
    [31.946, 119.163, 28500, 22500, 1.5],  // 句容主城崇明
    [31.940, 119.179, 19500, 15000, 1.3],  // 句容华阳新城
    [31.968, 119.158, 15000, 21000, 1.3],  // 句容经开区
    [32.143, 119.040, 22500, 16500, 1.4],  // 宝华新城
    [32.140, 119.023, 10500, 14200, 1.2],  // 宝华西产业区
    [32.012, 119.145, 11200, 9800, 1.2],   // 黄梅
    [32.171, 119.180, 12000, 14200, 1.3],  // 下蜀
    [31.808, 119.031, 12800, 12000, 1.3],  // 郭庄
    [32.085, 119.175, 6800, 5400, 1.1],    // 边城
    [31.807, 119.184, 7500, 6000, 1.1],    // 后白
    [31.748, 119.207, 7200, 5700, 1.1],    // 天王
  ].map(c => {
    const pt = llW(c[0], c[1]);
    return { x: pt[0], y: pt[1], pop: c[2], jobs: c[3], r: c[4] };
  }).filter(c => c.x >= 4 && c.x <= 536 && c.y >= 4 && c.y <= 626);
  const msCenters = (ms.centers || []).map(c => {
    const o = mapObjXY(cp(c), msX, msY);
    o.pop = Math.round((o.pop || 0) * MS_POP_K);
    o.jobs = Math.round((o.jobs || 0) * MS_JOBS_K);
    return o;
  });
  // v4.20：和县 / 含山的建成区直接移植「和县」地图的标定。
  // 宁马原来沿用马鞍山图里的 OSM 建成格（r=0.09 的细格掩膜），江北县城与 8 个镇的轮廓
  // 和和县地图对不上：同一座城在两张图里范围、密度都不一样。和县剧本已经按 39 个镇
  // （Voronoi 归镇 + 目标人口→建成面积 + 掩膜缺口连片补格）重新标定过，这里直接借用同一份结果，
  // 只做两图投影之间的仿射换算，并按「被替换中心的原有体量」等比缩放权重，避免人口份额漂移。
  let hxMap = null;
  for (const m of CM.MAP_LIST) if (m.id === 'hx') hxMap = m;
  const PH = hxMap && CM.GEOS && CM.GEOS.hx && CM.GEOS.hx.proj;
  let msKeep = msCenters, hxCenters = [];
  if (PH && hxMap.data && hxMap.data.towns && hxMap.data.centers) {
    const hxToNjX = x => +(x * (PT.kx / PH.kx) + (PH.lon0 - PT.lon0) * PT.kx).toFixed(2);
    const hxToNjY = y => +(y * (PT.ky / PH.ky) + (PT.lat0 - PH.lat0) * PT.ky).toFixed(2);
    const njToHxX = x => x * (PH.kx / PT.kx) + (PT.lon0 - PH.lon0) * PH.kx;
    const njToHxY = y => y * (PH.ky / PT.ky) + (PH.lat0 - PT.lat0) * PH.ky;
    const hxTowns = hxMap.data.towns;
    // 和县图东缘切进的长江东岸（马鞍山主城与当涂）不移植，那一带继续用 ms 剧本的原始中心
    const EAST_BANK = new Set(['采石', '雨山', '花山', '佳山', '节庆广场', '银塘', '姑孰', '太白', '江心']);
    const nearTown = (x, y) => {
      let bi = 0, bd = 1e9;
      for (let i = 0; i < hxTowns.length; i++) {
        const q = Math.hypot(x - hxTowns[i][1], y - hxTowns[i][2]);
        if (q < bd) { bd = q; bi = i; }
      }
      return hxTowns[bi][0];
    };
    const isHx = (x, y) => x > -1 && y > -1 && x < 233 && y < 289 && !EAST_BANK.has(nearTown(x, y));
    // 1. 去掉宁马里落在和县图幅内、且属江北的和县/含山中心（南京片区不在这里处理）
    let oldPop = 0, oldJobs = 0;
    msKeep = msCenters.filter(c => {
      if (!isHx(njToHxX(c.x), njToHxY(c.y))) return true;
      oldPop += c.pop || 0; oldJobs += c.jobs || 0;
      return false;
    });
    // 2. 同口径取和县图的江北中心，换算到宁马格网；权重按被替换部分等比缩放
    const north = hxMap.data.centers.filter(c => !EAST_BANK.has(nearTown(c.x, c.y)));
    let sumPop = 0, sumJobs = 0;
    for (const c of north) { sumPop += c.pop || 0; sumJobs += c.jobs || 0; }
    const kp = sumPop > 0 ? oldPop / sumPop : 1, kj = sumJobs > 0 ? oldJobs / sumJobs : 1;
    hxCenters = north.map(c => ({
      x: hxToNjX(c.x), y: hxToNjY(c.y), r: c.r || 0.09,
      pop: Math.round((c.pop || 0) * kp), jobs: Math.round((c.jobs || 0) * kj)
    })).filter(c => c.x >= 4 && c.x <= 536 && c.y >= 4 && c.y <= 626);
  }
  // 滁州建成区中心（与 2027 剧本共用；按南京量级约 0.3 折算）
  const czCenters = [
    [32.3060, 118.3120, 120000, 80000, 1.2], [32.2452, 118.3291, 80000, 48000, 1.1],
    [32.1997, 118.3217, 36000, 22000, 1.0], [32.3400, 118.2900, 55000, 50000, 1.1],
    [32.2001, 118.4263, 30000, 18000, 1.0], [32.4542, 118.4311, 72000, 42000, 1.2],
    [32.0727, 118.2737, 76000, 44000, 1.2], [32.2253, 118.5888, 9000, 7000, 0.8],
    [32.4270, 118.2544, 4000, 3000, 0.7], [32.5061, 118.2130, 3000, 2000, 0.7],
    [32.3265, 118.4712, 3500, 2500, 0.7], [32.4609, 118.5735, 3000, 2000, 0.7],
    [32.5766, 118.1194, 2500, 1800, 0.7], [32.5600, 118.1600, 3000, 2200, 0.7],
    [32.4800, 118.1000, 2500, 1800, 0.7], [32.3816, 117.9250, 3000, 2000, 0.7],
    [32.5226, 117.9326, 3500, 2500, 0.7], [32.0202, 117.9418, 3500, 2500, 0.7],
    [31.9080, 117.9685, 3000, 2000, 0.7], [32.6035, 119.1701, 8000, 9000, 0.7],
    [32.6098, 119.0151, 3000, 3000, 0.7],
  ].map(c => {
    const pt = llW(c[0], c[1]);
    return { x: pt[0], y: pt[1], pop: Math.round(c[2] * 0.3), jobs: Math.round(c[3] * 0.3), r: c[4] };
  }).filter(c => c.x >= 2 && c.x <= 538 && c.y >= 2 && c.y <= 628);
  // 南京河西片区中心：此前只有莫愁湖一处中心辐射，河西新城/河西 CBD/河西南几乎没有建成区，按现实城区补足
  const hexiCenters = [
    [32.0035, 118.7255, 70000, 65000, 1.35],  // 河西 CBD · 奥体中心
    [31.9950, 118.7120, 32000, 24000, 1.15],  // 双闸 · 河西南部
    [31.9820, 118.6975, 52000, 38000, 1.3],   // 鱼嘴 · 河西南
    [32.0330, 118.7350, 42000, 28000, 1.2],   // 江东门 · 河西中部
  ].map(c => {
    const pt = llW(c[0], c[1]);
    return { x: pt[0], y: pt[1], pop: c[2], jobs: c[3], r: c[4] };
  }).filter(c => c.x >= 4 && c.x <= 536 && c.y >= 4 && c.y <= 626);
  const centers = njCenters.concat(njExtraCenters, msKeep, hxCenters, czCenters, hexiCenters);

  // 4. 地标与重要设施
  const landmarks = (nj.landmarks || []).map(l => mapObjXY(cp(l), njX, njY))
    .concat((ms.landmarks || []).map(l => mapObjXY(cp(l), msX, msY)));
  const njExtraFacs = [
    { id: 'nj_north', n: '南京北站', t: 'rail', at: llW(32.178, 118.698), y0: 2024, pax: [[2024, 1.5], [2030, 3.5]] },
    { id: 'nj_luhe', n: '六合雄州', t: 'shop', at: llW(32.337, 118.832), w: 0.018 },
    { id: 'nj_jnh', n: '金牛湖风景区', t: 'scenic', at: llW(32.468, 118.959), w: 0.008 },
    { id: 'nj_longtan', n: '龙潭港', t: 'cbd', at: llW(32.186, 119.076), y0: 2005, w: 0.012 },
    { id: 'nj_tangshan', n: '汤山温泉旅游区', t: 'scenic', at: llW(32.060, 119.053), w: 0.012 },
    { id: 'nj_jnw', n: '江宁西站', t: 'rail', at: llW(31.839, 118.613), y0: [2015, 12], pax: [[2016, 0.2], [2025, 0.5]] },
    { id: 'nj_lishui_st', n: '溧水站', t: 'rail', at: llW(31.651, 119.035), y0: [2013, 7], pax: [[2014, 0.3], [2025, 0.7]] },
    { id: 'nj_wuxiang', n: '无想山森林公园', t: 'park', at: llW(31.608, 119.022), w: 0.006 },
    { id: 'nj_gaochun', n: '高淳老街', t: 'scenic', at: llW(31.336, 118.881), w: 0.012 },
    { id: 'nj_guchenghu', n: '固城湖度假区', t: 'park', at: llW(31.298, 118.928), w: 0.008 },
    { id: 'jr_st', n: '句容站', t: 'rail', at: llW(31.955, 119.176), y0: [2023, 9], pax: [[2024, 0.4], [2030, 0.9]] },
    { id: 'jr_cbd', n: '句容城区商圈', t: 'shop', at: llW(31.946, 119.163), w: 0.016 },
    { id: 'jr_baohuashan', n: '宝华山国家森林公园', t: 'scenic', at: llW(32.132, 119.092), w: 0.009 },
  ];
  const facilities = (nj.facilities || []).map(f => mapFac(f, njX, njY))
    .concat(njExtraFacs, (ms.facilities || []).map(f => mapFac(f, msX, msY)));

  // 5. 城市特色（合并两城特有机制，去重基础单例；每图最多 3 项招牌 star，保留两城最具代表性的 3 项）
  const njTraits = (nj.traits || []).map(t => {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos, njX, njY);
    if (o.use === 'megaEvent') o.star = false;
    return o;
  });
  const SKIP_MS_TRAITS = new Set(['finance', 'crossing', 'scenic', 'newDistrict']);
  const msTraits = (ms.traits || []).filter(t => !SKIP_MS_TRAITS.has(t.use)).map(t => {
    const o = cp(t);
    if (Array.isArray(o.pos)) o.pos = mapPt(o.pos, msX, msY);
    return o;
  });
  const traits = njTraits.concat(msTraits);

  // 6. 发展阶段（按两城阶段起止年份并集合并，2016 年起加入宁马同城跨市通勤走廊）
  const eraStarts = [...new Set((nj.eras || []).concat(ms.eras || []).map(e => e.from))].sort((a, b) => a - b);
  const eraAt = (list, y) => list.filter(e => e.from <= y).at(-1) || list[0];
  const eras = eraStarts.map(from => {
    const a = eraAt(nj.eras, from), b = eraAt(ms.eras, from);
    const grow = { pop: Object.assign({}, a.grow?.pop, b.grow?.pop), jobs: Object.assign({}, a.grow?.jobs, b.grow?.jobs) };
    const relocate = { pop: Object.assign({}, a.relocate?.pop, b.relocate?.pop), jobs: Object.assign({}, a.relocate?.jobs, b.relocate?.jobs) };
    const corridors = (a.corridors || []).concat(b.corridors || []);
    if (from >= 2016) {
      corridors.push({ a: 'hsz_old', b: 'xinjiekou', f: 1.15 }, { a: 'hly', b: 'yuhua', f: 1.15 }, { a: 'bw', b: 'lukou', f: 1.12 }, { a: 'hx', b: 'jiangpu', f: 1.1 });
    }
    const goals = (a.goals || []).map(t => mapTask(t, njX, njY, 'nj')).concat((b.goals || []).map(t => mapTask(t, msX, msY, 'ms')));
    return Object.assign({}, a, {
      id: 'msnj-era-' + from, from, grow, relocate,
      summary: '【南京】' + a.summary + '\n\n【马鞍山】' + b.summary,
      corridors, goals,
    });
  });

  // 7. 历史事件（去重 2020-01 疫情与 2021-01 模拟提示，标注事件任务所属城市）
  const tagEvent = (e, account) => {
    const o = cp(e);
    if (o.task) o.task.account = account;
    return o;
  };
  const msEvents = (ms.events || []).filter(e => !(e.y === 2020 && e.m === 1) && !(e.y === 2021 && e.m === 1) && !(e.y === 2000 && e.m === 1));
  const events = (nj.events || []).map(e => tagEvent(e, 'nj'))
    .concat(msEvents.map(e => tagEvent(e, 'ms')))
    .sort((a, b) => a.y - b.y || (a.m || 1) - (b.m || 1));

  // 8. 历史与动态任务（标注各自账户 + 增设宁马跨市 S2 走廊任务）
  const histTasks = (nj.histTasks || []).map(t => mapTask(t, njX, njY, 'nj'))
    .concat((ms.histTasks || []).filter(t => t.type !== 'coverage').map(t => mapTask(t, msX, msY, 'ms')));
  histTasks.push({
    id: 'msnj_s2', account: 'ms', appear: [2018, 1], deadline: [2027, 12], type: 'connect', reward: 55000,
    title: '宁马同城直通线',
    desc: '南京西南的西善桥、板桥与马鞍山慈湖、主城紧密相连。修一条跨省市域轨道，把西善桥、慈湖与马鞍山主城直接连成一线。',
    anchors: [
      { name: '西善桥', x: njX(67.2), y: njY(134.8), r: 4 },
      { name: '慈湖', x: msX(258.2), y: msY(142.5), r: 4 },
      { name: '解放路', x: msX(265.4), y: msY(168.3), r: 4 },
    ],
  },
  {
    id: 'msnj_s8', account: 'nj', appear: [2010, 1], deadline: [2018, 12], type: 'connect', reward: 65000,
    title: '江北北延·六合与金牛湖',
    desc: '连通泰冯路、雄州与金牛湖，把六合主城纳入宁马轨交网。',
    anchors: [
      { name: '泰冯路', x: njX(61.6), y: njY(46.3), r: 4 },
      { name: '雄州', x: llW(32.337, 118.832)[0], y: llW(32.337, 118.832)[1], r: 4 },
      { name: '金牛湖', x: llW(32.468, 118.959)[0], y: llW(32.468, 118.959)[1], r: 4 },
    ],
  },
  {
    id: 'msnj_s7', account: 'nj', appear: [2013, 1], deadline: [2022, 12], type: 'connect', reward: 65000,
    title: '宁溧城际线',
    desc: '连通禄口机场、柘塘与溧水城区，支撑南部副城发展。',
    anchors: [
      { name: '禄口机场', x: njX(120.4), y: njY(234.3), r: 4 },
      { name: '溧水', x: llW(31.662, 119.039)[0], y: llW(31.662, 119.039)[1], r: 4 },
    ],
  },
  {
    id: 'msnj_s6', account: 'nj', appear: [2014, 1], deadline: [2022, 12], type: 'connect', reward: 65000,
    title: '宁句城际线（S6）',
    desc: '东出马群经汤山直通镇江句容主城，打造宁镇扬同城示范走廊。',
    anchors: [
      { name: '马群', x: njX(116.5), y: njY(92.8), r: 4 },
      { name: '汤山', x: llW(32.060, 119.053)[0], y: llW(32.060, 119.053)[1], r: 4 },
      { name: '句容', x: llW(31.946, 119.163)[0], y: llW(31.946, 119.163)[1], r: 4 },
    ],
  },
  {
    id: 'msnj_s9', account: 'nj', appear: [2015, 1], deadline: [2024, 12], type: 'connect', reward: 75000,
    title: '宁高跨石臼湖线',
    desc: '跨过石臼湖连接禄口新城与高淳城区，实现“区区通地铁”。',
    anchors: [
      { name: '禄口机场', x: njX(120.4), y: njY(234.3), r: 4 },
      { name: '高淳', x: llW(31.336, 118.881)[0], y: llW(31.336, 118.881)[1], r: 4 },
    ],
  });
  const dynTasks = (nj.dynTasks || []).map(t => mapTask(t, njX, njY, 'nj'))
    .concat((ms.dynTasks || []).map(t => mapTask(t, msX, msY, 'ms')));
  const scenarios = (nj.scenarios || []).concat(ms.scenarios || []);

  // 9. 人口曲线（南京按 11 区全域口径 613 万起步）、岗位比、双城拨款与财政
  const njPop = [[2000, 6130000], [2005, 6890000], [2010, 8000000], [2015, 8240000], [2020, 9310000], [2025, 9550000], [2030, 9800000], [2040, 10000000]], msPop = msMap.cfg.growth.popCurve;
  const popYears = [...new Set(njPop.concat(msPop).map(p => p[0]))].sort((a, b) => a - b);
  const popCurve = popYears.map(y => [y, Math.round(U.interp(njPop, y) + U.interp(msPop, y))]);
  const njJobs = njMap.cfg.growth.jobsRatio, msJobs = msMap.cfg.growth.jobsRatio;
  const jobsRatio = popYears.map(y => {
    const pN = U.interp(njPop, y), pM = U.interp(msPop, y);
    return [y, +((pN * U.interp(njJobs, y) + pM * U.interp(msJobs, y)) / (pN + pM)).toFixed(4)];
  });

  const njGrant = njMap.cfg.economy.grantBase;
  const msGrant = msMap.cfg.economy.grantBase;
  // 滁州账户：资金/负债按介于宁马之间的独立规模，年度拨款按马鞍山 ×1.15（与 2027 剧本同一口径）
  const CZ_FUNDS0 = 240000, CZ_DEBT = -150000;
  const czGrant = msGrant.map(q => [q[0], Math.round(q[1] * 1.15)]);
  const grantYears = [...new Set(njGrant.concat(msGrant, czGrant).map(p => p[0]))].sort((a, b) => a - b);
  const grantBase = grantYears.map(y => [y, Math.round(U.interp(njGrant, y) + U.interp(msGrant, y) + U.interp(czGrant, y))]);

  const njFunds = njMap.cfg.economy.startFunds, msFunds = msMap.cfg.economy.startFunds;
  const njDebt = njMap.cfg.economy.debtLimit, msDebt = msMap.cfg.economy.debtLimit;

  const data = {
    traits,
    city: '南京-马鞍山-滁州',
    saveName: '南京-马鞍山-滁州',
    riverName: '长江',
    hsrYear: 2010,
    // 建成区按现实规模放大（南京约 910 km²、滁州约 318 km²、马鞍山约 150 km²）；句容保持原状
    urbanR: { def: 1, nj: 1.19, ms: 1.45, cz: 2.1, regions: { jurong_core: 1, jurong_outer: 1 } },
    // 市界标注：宁马 + 宁滁 + 滁马（与 2027 剧本同款虚线）
    cityBoundary: [['nj', 'ms'], ['nj', 'cz'], ['ms', 'cz']],
    walls,
    stages: [[2005, '宁马起步'], [2011, '高铁与跨江'], [2016, '同城化加速']],
    stageLast: '宁马都市圈时期',
    eras,
    briefing: {
      lead: '2000 年的南京、马鞍山与滁州沿长江一衣带水，三城都还没有地铁。从明城墙下、雨山湖畔与琅琊山下各自起步，在三城独立财政之下修起主城干线，再跨越苏皖省界把三座城市连成一片。',
      modes: [
        ['metro', '三城共网', '南京、马鞍山与滁州可在同一张地图无缝联通，宁马线（S2）、宁和线（S3）、宁滁线与三城干线可自由贯通运营。'],
        ['coin', '三城分账', '财政面板设有「宁马滁账户」页，建设费、票款与运营费按区段所在城市自动分摊，三市分别获得拨款。'],
        ['bridge', '长江双段过江', '南京段（长江大桥/隧道/江心洲）与马鞍山段（马鞍山长江大桥/江心洲）均有高额过江通道需求。'],
        ['rail', '高铁与机场', '南京站、南京南站、禄口机场与马鞍山东站、巢马高铁按史实年份陆续启用。'],
      ],
    },
    airport: null,
    runways,
    regions,
    defaultRegion: { id: 'outer', name: '图外缘', open: null, empty: true, passOnly: true, lockNote: '超出宁马滁三城覆盖范围，暂不开放建设' },
    plans: CM.DATA.plans,
    centers,
    rural: { pop: 160, jobs: 45 },
    roadYears: Object.assign({}, ms.roadYears, nj.roadYears),
    railYears: Object.assign({}, ms.railYears, nj.railYears),
    bridgeYears: Object.assign({}, ms.bridgeYears, nj.bridgeYears),
    bridgeDefaultYear: 2000,
    simRoads,
    bgViz: { ferries },
    landmarks,
    facilities,
    districtTier: ['鼓楼', '玄武', '秦淮', '建邺', '雨花台', '栖霞', '江宁', '浦口', '六合', '溧水', '高淳', '句容', '琅琊', '南谯', '来安', '全椒', '天长', '明光', '花山', '雨山', '博望', '当涂', '含山', '和县', '郑蒲港'],
    districtAt: {
      鼓楼: llW(32.066, 118.769), 玄武: llW(32.049, 118.798), 秦淮: llW(32.020, 118.795),
      建邺: llW(32.004, 118.732), 雨花台: llW(31.992, 118.779), 栖霞: llW(32.112, 118.908),
      浦口: llW(32.055, 118.627), 江宁: llW(31.955, 118.835), 六合: llW(32.337, 118.832),
      溧水: llW(31.662, 119.039), 高淳: llW(31.336, 118.881), 句容: llW(31.946, 119.163),
      郑蒲港: mapPt([196.0, 206.0], msX, msY),
    },
    districtOf: Object.assign({}, ms.districtOf || {}, {
      // 马鞍山补全兜底片区
      ms_fb_hs: '花山', ms_fb_ys: '雨山', ms_fb_jk: '雨山', ms_fb_bw: '博望',
      ms_fb_dt: '当涂', ms_fb_hx: '和县', ms_fb_hanshan: '含山',
      // 南京参考 data_nj.js 与全域行政区划严格归属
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
      cz_ly: '琅琊', cz_nq: '南谯', cz_la: '来安', cz_qj: '全椒', cz_tc: '天长', cz_mg: '明光',
    }),
    districtPatch: (ms.districtPatch || []).map(p => ({ d: p.d, poly: mapPoly(p.poly, msX, msY) })),
    districtLabels: [
      ['鼓楼', ['鼓楼区']],
      ['玄武', ['玄武区']],
      ['秦淮', ['秦淮区']],
      ['建邺', ['建邺区']],
      ['雨花台', ['雨花台区']],
      ['栖霞', ['栖霞区']],
      ['浦口', ['浦口区']],
      ['江宁', ['江宁区']],
      ['六合', ['六合区']],
      ['溧水', ['溧水区']],
      ['高淳', ['高淳区']],
      ['句容', ['句容市']],
      ['琅琊', ['琅琊区']], ['南谯', ['南谯区']], ['来安', ['来安县']],
      ['全椒', ['全椒县']], ['天长', ['天长市']], ['明光', ['明光市']],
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
      ['宝华', llW(32.143, 119.040)],
      ['郭庄', llW(31.808, 119.031)],
      ['下蜀', llW(32.171, 119.180)],
    ].filter(d => !Array.isArray(d[1]) || typeof d[1][0] !== 'number' || (d[1][0] >= 4 && d[1][0] <= 536 && d[1][1] >= 4 && d[1][1] <= 626))
      .concat((ms.districtLabels || []).map(d => Array.isArray(d[1]) && typeof d[1][0] === 'number' ? [d[0], mapPt(d[1], msX, msY)] : d)),
    events,
    histTasks,
    dynTasks,
    scenarios,
    dualCity: {
      ids: ['nj', 'ms'],
      names: { nj: '南京', ms: '马鞍山', cz: '滁州' },
      tab: '宁马滁账户',
      funds: { nj: njFunds, ms: msFunds, cz: CZ_FUNDS0 },
      debtLimit: { nj: njDebt, ms: msDebt, cz: CZ_DEBT },
      grants: { nj: njGrant, ms: msGrant, cz: czGrant },
    },
    multiCity: {
      ids: ['nj', 'ms', 'cz'],
      names: { nj: '南京', ms: '马鞍山', cz: '滁州' },
      tab: '宁马滁账户',
      funds: { nj: njFunds, ms: msFunds, cz: CZ_FUNDS0 },
      grants: { nj: njGrant, ms: msGrant, cz: czGrant },
      debtLimit: { nj: njDebt, ms: msDebt, cz: CZ_DEBT },
    },
    taskNote: '三城历史与动态任务分别归属南京、马鞍山与滁州账户；宁马、宁滁跨市走廊可一条线直通两城。',
    dataNote: [
      ['真实地理', 'hist', '由南京全域（geo_njall.js）、马鞍山全域（geo_ms.js）与皖苏边角 OSM 地理按 250 m/格拼接重投影生成（540 × 630 格，交通小区 15 格），完整覆盖南京 11 区（含六合、浦口、栖霞、江宁、溧水、高淳）与马鞍山全域。'],
      ['三城分账', 'sim', '南京、马鞍山与滁州账户共用连续线网与日期，各自独立获得拨款并按区段归属分摊建设、票款与运营收支；滁州 6 区县（琅琊、南谯、来安、全椒、天长、明光）纳入建设范围，路网取自滁州图。'],
      ['建成区', 'map', '南京、滁州、马鞍山城区按现实建成区尺度校准开局建成范围；南京河西片区补足河西 CBD、河西南、河西中部等中心。'],
      ['估算与模拟', 'est', '人口曲线 829 万（2000 年）至 1360 万（2030 年+）；2021 年之后为模型推演。'],
    ],
    lineColorsNice: ['#009ace', '#c8102e', '#009a44', '#f0a500', '#764c9e', '#c9a063', '#4fb3a5', '#e3721c', '#2b6f8f', '#e66fa5'],
    places: (G.places || []).map(function (p) {
      const t = p[3], n = p[0], c = p[4] || 0;
      const b = c === 1 ? (/大道$|大街$/.test(n) ? 1.1 : 1.0)
        : c === 2 ? 1.0
        : c === 4 ? 1.05
        : c === 3 ? 0.35
        : t === 5 ? 1.05
        : t === 6 ? 0.64
        : t === 1 ? 0.55
        : t === 2 ? (/镇$|村$|社区$|庄$|冲$|圩$|郢$/.test(n) ? 0.5 : 0.42)
        : t === 3 ? 0.12 : 0.2;
      return [p[0], p[1], p[2], t, b, c];
    }),
  };

  const ST = {}; for (const p of G.places || []) if (p[3] <= 1 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  for (const t of data.histTasks.concat(data.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }

  const cfg = Object.assign({}, njMap.cfg, {
    W: 540, H: 630, ZONE: 15,
    START: { y: 2000, m: 1, d: 1, minute: 360 },
    growth: Object.assign({}, njMap.cfg.growth, { popCurve, jobsRatio }),
    economy: Object.assign({}, njMap.cfg.economy, {
      startFunds: njFunds + msFunds + CZ_FUNDS0,
      debtLimit: njDebt + msDebt + CZ_DEBT,
      grantBase,
      rewardScale: 1.15,
    }),
    macro: Object.assign({}, njMap.cfg.macro, {
      area: '宁马滁三城全域（南京 11 区全境 + 马鞍山全域 + 滁州 6 区县）',
      gdp0: (njMap.cfg.macro.gdp0 || 8700000) + (msMap.cfg.macro.gdp0 || 1900000),
    }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'msnj',
    name: '南京-马鞍山-滁州',
    city: '南京-马鞍山-滁州',
    saveName: '南京-马鞍山-滁州',
    title: '南京-马鞍山-滁州 · 2000',
    sub: '真实地理 · 2000 年起 · 三城分账 · 人民币',
    desc: '从 2000 年尚无地铁的南京、马鞍山与滁州开始：古都守在明城墙与紫金山下，钢城沿长江东岸铺开，亭城坐落在琅琊山下。河西新城、南京南站、马鞍山长江大桥、宁马城际与宁滁线将陆续出现，三城各自掌管财政，由你牵起跨越苏皖省界的轨交网。',
    facts: [['范围', '135 km × 157.5 km'], ['起始', '2000 年'], ['人口', '约 829 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'msnj-2000',
    region: '中国内地',
    tagline: '长江下游五十里，两座城市连成一张网',
    difficulty: 3,
    tags: ['无地铁开局', '跨省三城', '越江'],
    intro: '2000 年的长江下游，南京、马鞍山与滁州还没有一公里地铁。新街口和鼓楼是古都的中心，明城墙与长江把城区隔成几片；向西南五十公里外，马钢的高炉在慈湖冒着烟，长江上尚无一座公路桥；西北方向的滁州则依着琅琊山，与南京隔着一道省界。此后的二十余年里，河西、江北新区、秀山、郑蒲港、滁州城南与几座大型高铁枢纽将陆续出现。三座城市各自拨款核算，你的任务是在各自的主城修起第一条线，再沿着江岸把宁马滁连成一片。',
    features: [
      ['bridge', '长江双段过江', '南京段与马鞍山段均需跨江布局，2013 年前马鞍山江面尚无公路桥'],
      ['map', '苏皖跨省同城', '完整涵盖南京 11 区、句容、马鞍山全域与滁州 6 区县，三城独立财政并按区段分摊收支'],
      ['train', '高铁与城际枢纽', '南京南站、禄口机场、马鞍山东站与宁马城际按史实年份相继出现'],
    ],
    highlights: [[2002, '河西新城与秀山新区起步'], [2011, '南京南站启用、含山和县划归'], [2013, '马鞍山长江大桥通车'], [2014, '南京青奥会与首条过江地铁'], [2015, '江北新区获批与宁安高铁'], [2026, '宁马线（S2）全线贯通']],
    geo: G,
    econ: { devOffset: -5, money: 0.95 },
    data: data,
    cfg: cfg,
    cam: { cx: 318, cy: 335, zoom: 11 },
  });
})(window.CM);
