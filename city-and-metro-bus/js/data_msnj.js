'use strict';
// 南京–马鞍山–滁州三城全域 · 2000 独立剧本（单图三账模式）。
// 地理来自 js/geo_msnj.js（由 tools/build-geo-msnj.mjs 从 geo_njall.js、geo_ms.js 与皖苏西北角 OSM 拼接生成，
// 540 × 630 格，ZONE = 15）：完整覆盖南京 11 个市辖区全境与马鞍山全域（含主城、当涂、博望、和县、含山、沈巷）。
// 账户划分：南京（nj）、马鞍山（ms）与滁州（cz）共用连续线网与时钟，各自独立拨款、融资与分账核算。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let msMap = null, ms30Map = null, njMap = null;
  for (const m of CM.MAP_LIST) {
    if (m.id === 'ms') msMap = m;
    if (m.id === 'ms30') ms30Map = m;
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
  const llGcj = function (lat, lon) { const w = CM.U.gcj2wgs(lat, lon); return llW(w[0], w[1]); };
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
  // 宁马滁山脉与丘陵风景区（老山、琅琊山、牛首山、青龙山、汤山、褒禅山等，跨三城中立不绑单一财政 account）
  regions.push({ id: 'msnj_hills', name: '宁马滁山脉与丘陵风景区', scenic: true, open: null, woodMin: 0.50, relief: 420 });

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

  // 3. 人口与就业中心：统一采用 CM.MSNJ_URBAN（r = 0.09）贴路网/卫星图逐格掩膜（由 tools/build-msnj-urban.mjs 生成）。
  //    2000 剧本取 (p0, j0)，2027 剧本在 data_msnj2027.js 中改取 (p27, j27)；不再使用大圆高斯中心或 urbanR 放大。
  const centers = [];
  if (CM.MSNJ_URBAN && CM.MSNJ_URBAN.length) {
    const u = CM.MSNJ_URBAN;
    for (let i = 0; i + 5 < u.length; i += 6) {
      centers.push({ x: u[i] + 0.5, y: u[i + 1] + 0.5, pop: u[i + 2] * 100, jobs: u[i + 3] * 100, r: 0.09 });
    }
  } else {
    for (const c of nj.centers || []) centers.push(mapObjXY(cp(c), njX, njY));
    for (const c of ms.centers || []) centers.push(mapObjXY(cp(c), msX, msY));
  }

  // 4. 地标与重要设施（含滁州高铁站、滁州北站、全椒站及琅琊山/苏滁/经开/汊河）
  const atGcj = (lat, lon, o) => { const p = llGcj(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const czLandmarks = [
    atGcj(32.19972, 118.32170, { id: 'cz_station', name: '滁州高铁站', w: 520, d: 300, year: 2011, kind: 'station', note: '京沪高铁滁州站，2011 年启用，位于南谯区腰铺，与宁滁线滁州高铁站换乘。' }),
    atGcj(32.30833, 118.32730, { id: 'cz_north', name: '滁州北站', w: 420, d: 240, year: 1912, kind: 'station', note: '京沪铁路（津浦线）老站，1912 年启用。' }),
    atGcj(32.2760, 118.2680, { id: 'cz_zuiweng', name: '醉翁亭', w: 220, d: 180, year: 1046, kind: 'heritage', note: '琅琊山中的醉翁亭，欧阳修《醉翁亭记》作于此。' }),
    atGcj(32.2900, 118.2760, { id: 'cz_langya', name: '琅琊寺', w: 260, d: 200, year: 770, kind: 'heritage', note: '琅琊山半山古寺，唐宋以来香火不断。' }),
    atGcj(32.2600, 118.3900, { id: 'cz_susu', name: '苏滁现代产业园', w: 720, d: 520, year: 2012, kind: 'factory', note: '苏州工业园区与滁州共建，2012 年开工。' }),
    atGcj(32.3300, 118.2900, { id: 'cz_etdz', name: '滁州经开区', w: 640, d: 480, year: 1992, kind: 'factory', note: '1992 年设立的省级开发区，2010 年升为国家级。' }),
    atGcj(32.2250, 118.5890, { id: 'cz_chahe', name: '汊河新区', w: 480, d: 360, year: 2010, kind: 'factory', note: '来安汊河，与南京江北新区一河之隔。' }),
  ];
  const landmarks = (nj.landmarks || []).map(l => mapObjXY(cp(l), njX, njY))
    .concat((ms.landmarks || []).map(l => mapObjXY(cp(l), msX, msY)), czLandmarks);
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
  const czExtraFacs = [
    { id: 'cz_hsr', n: '滁州高铁站', t: 'rail', at: llGcj(32.19972, 118.32170), y0: [2011, 6], pax: [[2011, 2.0], [2015, 3.4], [2020, 5.2], [2030, 7.0]], note: '京沪高铁滁州站，2011 年启用，在南谯区腰铺，与宁滁线滁州高铁站换乘。' },
    { id: 'cz_north_st', n: '滁州北站', t: 'rail', at: llGcj(32.30833, 118.32730), pax: [[2000, 1.6], [2010, 2.0], [2020, 1.2], [2030, 1.0]], note: '京沪铁路老站，1912 年启用。' },
    { id: 'cz_qj_st', n: '全椒站', t: 'rail', at: llGcj(32.06148, 118.28243), y0: [2008, 4], pax: [[2008, 0.8], [2015, 1.4], [2030, 2.0]], note: '合宁高铁全椒站，2008 年启用。' },
    { id: 'cz_langyashan', n: '琅琊山风景区', t: 'scenic', at: llGcj(32.2760, 118.2680), w: 0.012 },
  ];
  const msnjExtFacs = [
    { id: 'msnj_ext_ningan', n: '芜湖·安庆（宁安接驳）', t: 'rail', ext: ['S', 35], gate: true, to: '芜湖·安庆', at: [190.0, 629.5], y0: [2015, 12], pax: [[2016, 1.0], [2020, 1.6], [2027, 2.4], [2035, 3.2]], note: '中国铁路上海局集团有限公司宁安城际南端长途接驳点，连接芜湖、铜陵与安庆方向。' },
    { id: 'msnj_ext_chaoma', n: '合肥（巢马接驳）', t: 'rail', ext: ['W', 48], gate: true, to: '合肥', at: [0.5, 415.6], y0: [2026, 12], pax: [[2027, 1.4], [2030, 2.2], [2035, 3.0]], note: '中国铁路上海局集团有限公司巢马城际西端长途接驳点，连接合肥方向。' },
    { id: 'msnj_ext_huning', n: '镇江·上海（沪宁城际）', t: 'rail', ext: ['E', 18], gate: true, to: '镇江·上海', at: [539.5, 203.0], y0: [2010, 7], pax: [[2011, 2.4], [2020, 4.2], [2027, 5.4], [2035, 6.4]], note: '中国铁路上海局集团有限公司沪宁城际铁路东端长途接驳点，连接镇江、常州、无锡、苏州与上海方向。' },
    { id: 'msnj_ext_yanjiang', n: '金坛·上海（沪宁沿江）', t: 'rail', ext: ['E', 38], gate: true, to: '常州·上海', at: [539.5, 324.7], y0: [2023, 9], pax: [[2024, 1.5], [2027, 2.4], [2035, 3.6]], note: '中国铁路上海局集团有限公司沪宁沿江高速铁路东端长途接驳点，连接金坛、武进、江阴与上海方向。' },
    { id: 'msnj_ext_ninghang', n: '宜兴·杭州（宁杭高铁）', t: 'rail', ext: ['E', 42], gate: true, to: '宜兴·杭州', at: [539.5, 468.2], y0: [2013, 7], pax: [[2014, 1.8], [2020, 3.0], [2027, 4.0], [2035, 5.0]], note: '中国铁路上海局集团有限公司宁杭高速铁路东南端长途接驳点，连接宜兴、湖州与杭州方向。' },
    { id: 'msnj_ext_ningqi', n: '扬州·南通（宁启铁路）', t: 'rail', ext: ['E', 22], gate: true, to: '扬州·南通', at: [539.5, 116.7], y0: [2004, 4], pax: [[2005, 0.8], [2016, 1.6], [2027, 2.5], [2035, 3.2]], note: '中国铁路上海局集团有限公司宁启铁路东端长途接驳点，连接扬州、泰州与南通方向。' },
    { id: 'msnj_ext_ninghe', n: '合肥（宁合铁路）', t: 'rail', ext: ['W', 45], gate: true, to: '合肥·武汉', at: [0.5, 284.1], y0: [2008, 4], pax: [[2009, 1.4], [2018, 2.8], [2027, 3.8], [2035, 4.6]], note: '中国铁路上海局集团有限公司宁合（沪蓉）铁路西端长途接驳点，连接合肥、武汉方向。' },
    { id: 'msnj_ext_jinghu_n', n: '蚌埠·北京（京沪铁路）', t: 'rail', ext: ['N', 65], gate: true, to: '蚌埠·北京', at: [92.8, 0.5], y0: 2000, pax: [[2000, 1.4], [2015, 2.0], [2027, 2.4], [2035, 2.8]], note: '中国铁路上海局集团有限公司京沪铁路北端长途接驳点，连接蚌埠、徐州与北京方向。' },
    { id: 'msnj_ext_jinghu_e', n: '镇江·上海（京沪铁路）', t: 'rail', ext: ['E', 20], gate: true, to: '镇江·上海', at: [539.5, 197.5], y0: 2000, pax: [[2000, 1.6], [2015, 2.2], [2027, 2.4], [2035, 2.6]], note: '中国铁路上海局集团有限公司京沪铁路东端长途接驳点，连接镇江、常州与上海方向。' },
  ];
  const facilities = (nj.facilities || []).map(f => mapFac(f, njX, njY))
    .concat(njExtraFacs, czExtraFacs, msnjExtFacs, (ms.facilities || []).map(f => mapFac(f, msX, msY)));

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

  // 9. 人口曲线（南京 11 区全域 + 句容 + 马鞍山全境 + 滁州图内 6 区县，按历年人口普查与统计公报校准）
  const njPop = [[2000, 6150000], [2005, 6900000], [2010, 8010000], [2015, 8240000], [2020, 9310000], [2024, 9580000], [2025, 9640000], [2027, 9700000], [2030, 9820000], [2035, 9900000], [2040, 9950000]];
  const msPop = [[2000, 2160000], [2005, 2190000], [2010, 2200000], [2015, 2180000], [2020, 2160000], [2024, 2200000], [2025, 2180000], [2027, 2190000], [2030, 2200000], [2035, 2210000], [2040, 2220000]];
  const czJrPop = [[2000, 2260000], [2005, 2250000], [2010, 2240000], [2015, 2260000], [2020, 2300000], [2024, 2320000], [2025, 2320000], [2027, 2330000], [2030, 2350000], [2035, 2370000], [2040, 2380000]];
  const popYears = [...new Set(njPop.concat(msPop, czJrPop).map(p => p[0]))].sort((a, b) => a - b);
  const popCurve = popYears.map(y => [y, Math.round(U.interp(njPop, y) + U.interp(msPop, y) + U.interp(czJrPop, y))]);
  const njJobs = njMap.cfg.growth.jobsRatio, msJobs = msMap.cfg.growth.jobsRatio;
  const jobsRatio = popYears.map(y => {
    const pN = U.interp(njPop, y), pM = U.interp(msPop, y) + U.interp(czJrPop, y);
    return [y, +((pN * U.interp(njJobs, y) + pM * U.interp(msJobs, y)) / (pN + pM)).toFixed(4)];
  });

  // 2027 年各区县现实常住人口与就业岗位校准目标（万人，用于按区县校准消除农村底噪偏差）
  const districtPopTargets = {
    鼓楼: [94, 72], 玄武: [54, 46], 秦淮: [74, 58], 建邺: [55, 52], 雨花台: [64, 56],
    栖霞: [104, 74], 江宁: [202, 134], 浦口: [132, 74], 六合: [92, 54], 溧水: [52, 30], 高淳: [44, 24],
    句容: [64, 34],
    琅琊: [28, 20], 南谯: [46, 30], 来安: [42, 22], 全椒: [39, 20], 天长: [7, 4], 明光: [6, 3],
    花山: [45, 32], 雨山: [36, 26], 博望: [16, 10], 当涂: [45, 25], 含山: [34, 16], 和县: [34, 17], 郑蒲港: [8, 6],
  };

  // 人口流动引擎节点定义（约 36 个区县/重点卫星城，宁马滁试点）
  const mkNode = (id, name, city, district, lat, lon, radiusKm, kind, basePop2027, baseJobs2027, isGcj) => {
    const pt = isGcj ? llGcj(lat, lon) : llW(lat, lon);
    return { id, name, city, district, x: pt[0], y: pt[1], radiusKm, kind, basePop2027, baseJobs2027 };
  };
  const popFlowNodes = [
    // 南京主城核心
    mkNode('nj_gl', '鼓楼', 'nj', '鼓楼', 32.066, 118.769, 4.5, 'core', 94, 72),
    mkNode('nj_xw', '玄武', 'nj', '玄武', 32.049, 118.798, 4.0, 'core', 54, 46),
    mkNode('nj_qh', '秦淮', 'nj', '秦淮', 32.020, 118.795, 4.0, 'core', 74, 58),
    mkNode('nj_jy', '河西·建邺', 'nj', '建邺', 32.004, 118.726, 4.5, 'core', 55, 52),
    mkNode('nj_yh', '雨花台', 'nj', '雨花台', 31.976, 118.770, 5.0, 'core', 64, 56),
    // 栖霞与东部
    mkNode('nj_qx', '迈皋桥·栖霞', 'nj', '栖霞', 32.128, 118.835, 5.5, 'subcenter', 62, 44),
    mkNode('nj_xl', '仙林', 'nj', '栖霞', 32.104, 118.920, 4.5, 'satellite', 22, 18),
    mkNode('nj_lt', '龙潭·八卦洲', 'nj', '栖霞', 32.181, 119.058, 5.5, 'satellite', 20, 12),
    // 江宁
    mkNode('nj_ds', '东山·百家湖', 'nj', '江宁', 31.930, 118.840, 8.0, 'subcenter', 140, 96),
    mkNode('nj_lk', '禄口', 'nj', '江宁', 31.776, 118.862, 5.5, 'satellite', 18, 14),
    mkNode('nj_ts', '汤山', 'nj', '江宁', 32.060, 119.053, 4.5, 'satellite', 12, 8),
    mkNode('nj_bj', '江宁滨江', 'nj', '江宁', 31.856, 118.590, 5.0, 'satellite', 32, 16),
    // 江北/浦口/六合
    mkNode('nj_qb', '桥北·江北核心', 'nj', '浦口', 32.118, 118.700, 6.5, 'subcenter', 78, 44),
    mkNode('nj_jp', '江浦', 'nj', '浦口', 32.056, 118.625, 4.8, 'subcenter', 28, 16),
    mkNode('nj_ql', '桥林', 'nj', '浦口', 31.950, 118.534, 4.5, 'satellite', 9, 6),
    mkNode('nj_pk_w', '星甸·汤泉', 'nj', '浦口', 32.085, 118.510, 6.0, 'county', 17, 8),
    mkNode('nj_dc', '大厂·盘城', 'nj', '六合', 32.222, 118.738, 5.5, 'subcenter', 32, 22),
    mkNode('nj_xz', '六合雄州', 'nj', '六合', 32.332, 118.828, 6.5, 'satellite', 32, 20),
    mkNode('nj_lh_o', '六合北部', 'nj', '六合', 32.450, 118.820, 9.0, 'county', 28, 12),
    // 南部郊区 & 句容
    mkNode('nj_ls', '溧水永阳', 'nj', '溧水', 31.662, 119.039, 8.0, 'county', 52, 30),
    mkNode('nj_gc', '高淳淳溪', 'nj', '高淳', 31.348, 118.894, 8.0, 'county', 44, 24),
    mkNode('jr_core', '句容主城', 'nj', '句容', 31.948, 119.166, 7.5, 'county', 55, 29),
    Object.assign(mkNode('jr_bh', '宝华', 'nj', '句容', 32.138, 119.055, 4.2, 'satellite', 9, 5), { crossDistrict: true }),
    // 马鞍山
    mkNode('ms_hs', '花山·慈湖', 'ms', '花山', 31.710, 118.510, 6.5, 'subcenter', 45, 32),
    mkNode('ms_ys', '雨山·经开', 'ms', '雨山', 31.655, 118.485, 6.0, 'subcenter', 36, 26),
    mkNode('ms_dt', '当涂姑孰', 'ms', '当涂', 31.560, 118.490, 7.0, 'county', 45, 25),
    mkNode('ms_bw', '博望', 'ms', '博望', 31.560, 118.840, 6.5, 'satellite', 16, 10),
    mkNode('ms_hx', '和县历阳', 'ms', '和县', 31.730, 118.350, 6.5, 'county', 28, 14),
    mkNode('ms_wj', '乌江', 'ms', '和县', 31.860, 118.460, 4.2, 'satellite', 6, 3),
    mkNode('ms_zpg', '郑蒲港', 'ms', '郑蒲港', 31.625, 118.420, 4.5, 'satellite', 8, 6),
    mkNode('ms_hanshan', '含山环峰', 'ms', '含山', 31.730, 118.100, 7.0, 'county', 34, 16),
    // 滁州
    mkNode('cz_ly', '滁州琅琊', 'cz', '琅琊', 32.306, 118.312, 5.0, 'subcenter', 28, 20, true),
    mkNode('cz_nq', '南谯·苏滁', 'cz', '南谯', 32.248, 118.355, 6.5, 'subcenter', 39, 26, true),
    mkNode('cz_wy', '乌衣', 'cz', '南谯', 32.201, 118.426, 3.8, 'satellite', 7, 4, true),
    mkNode('cz_la', '来安新安', 'cz', '来安', 32.454, 118.431, 6.5, 'county', 35, 17, true),
    mkNode('cz_ch', '汊河', 'cz', '来安', 32.225, 118.589, 4.5, 'satellite', 7, 5, true),
    mkNode('cz_qj', '全椒襄河', 'cz', '全椒', 32.073, 118.274, 7.0, 'county', 39, 20, true),
    mkNode('cz_tc', '天长边角', 'cz', '天长', 32.604, 119.120, 7.0, 'county', 7, 4, true),
    mkNode('cz_mg', '明光边角', 'cz', '明光', 32.540, 118.160, 7.0, 'county', 6, 3, true),
  ];

  // 三城真实财政（完整南京 11 区 + 马鞍山全境 + 滁州图内 6 区县 ≈ 全市 52%）
  const njGrant = [[2000, 16500], [2005, 26000], [2010, 52000], [2015, 115000], [2020, 166000], [2025, 170000], [2027, 178000], [2035, 218000], [2050, 270000]];
  const msGrant = [[2000, 2200], [2005, 4600], [2010, 9800], [2015, 16500], [2020, 21000], [2025, 24000], [2027, 25500], [2030, 28500], [2040, 36000], [2050, 44000]];
  const czGrant = [[2000, 1400], [2005, 2700], [2010, 6500], [2015, 8900], [2020, 12500], [2025, 17500], [2027, 19000], [2032, 22000], [2040, 26500], [2050, 32500]];
  const CZ_FUNDS0 = 42000, CZ_DEBT = -60000;
  const grantYears = [...new Set(njGrant.concat(msGrant, czGrant).map(p => p[0]))].sort((a, b) => a - b);
  const grantBase = grantYears.map(y => [y, Math.round(U.interp(njGrant, y) + U.interp(msGrant, y) + U.interp(czGrant, y))]);

  const njFunds = 210000, msFunds = 60000;
  const njDebt = -260000, msDebt = -90000;

  const data = {
    traits,
    city: '南京-马鞍山-滁州',
    saveName: '南京-马鞍山-滁州',
    riverName: '长江',
    hsrYear: 2010,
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
    rural: { pop: 24, jobs: 7 },
    districtPopTargets,
    popFlowNodes,
    roadYears: Object.assign({}, ms.roadYears, nj.roadYears),
    railYears: Object.assign({}, ms.railYears, nj.railYears),
    bridgeYears: Object.assign({}, ms.bridgeYears, nj.bridgeYears),
    bridgeDefaultYear: 2000,
    simRoads,
    bgViz: { ferries },
    // 2000 剧本仅保留真实客运干线作为背景铁路，过滤 1,278 条无名货场股道与工业/港口专线
    bgRailAllow: ['京沪线', '京沪三线', '京沪高铁', '沪蓉线', '沪宁城际线', '沪宁沿江高速线', '宁安客专线', '宁芜线', '宁杭高速线', '宁启线', '巢马高速线', '合杭高速线', '合福高速线', '淮南线'],
    landmarks,
    facilities,
    districtTier: ['鼓楼', '玄武', '秦淮', '建邺', '雨花台', '栖霞', '江宁', '浦口', '六合', '溧水', '高淳', '句容', '琅琊', '南谯', '来安', '全椒', '天长', '明光', '花山', '雨山', '博望', '当涂', '含山', '和县', '郑蒲港'],
    districtAt: {
      鼓楼: llW(32.066, 118.769), 玄武: llW(32.049, 118.798), 秦淮: llW(32.020, 118.795),
      建邺: llW(32.004, 118.732), 雨花台: llW(31.992, 118.779), 栖霞: llW(32.112, 118.908),
      浦口: llW(32.055, 118.627), 江宁: llW(31.955, 118.835), 六合: llW(32.337, 118.832),
      溧水: llW(31.662, 119.039), 高淳: llW(31.336, 118.881), 句容: llW(31.946, 119.163),
      郑蒲港: mapPt([195.6, 190.3], msX, msY),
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
      ['花山', ['花山区']], ['雨山', ['雨山区']],
      ['当涂', ['当涂县']], ['含山', ['含山县']], ['和县', ['和县']],
      // 南京 + 句容重要卫星城镇（参照 ms30 密度：中位最近邻 ≈26 格、无重叠）
      ['桥北', llW(32.136, 118.718)],
      ['大厂', llW(32.219, 118.739)],
      ['桥林', llW(31.949, 118.533)],
      ['星甸', llW(32.034, 118.446)],
      ['汤泉', llW(32.090, 118.513)],
      ['永宁', llW(32.134, 118.567)],
      ['盘城', llW(32.195, 118.675)],
      ['金牛湖', llW(32.468, 118.959)],
      ['龙袍', llW(32.205, 118.949)],
      ['横梁', llW(32.321, 118.925)],
      ['竹镇', llW(32.502, 118.676)],
      ['程桥', llW(32.385, 118.732)],
      ['马鞍', llW(32.435, 118.830)],
      ['冶山', llW(32.515, 118.842)],
      ['仙林', llW(32.101, 118.916)],
      ['龙潭', llW(32.181, 119.058)],
      ['八卦洲', llW(32.192, 118.830)],
      ['汤山', llW(32.060, 119.053)],
      ['麒麟', llW(32.056, 118.902)],
      ['淳化', llW(31.938, 118.922)],
      ['湖熟', llW(31.863, 118.975)],
      ['禄口', llW(31.776, 118.860)],
      ['古雄', llW(31.914, 118.661)],
      ['谷里', llW(31.864, 118.690)],
      ['铜井', llW(31.793, 118.552)],
      ['横溪', llW(31.723, 118.777)],
      ['滨江', llW(31.856, 118.590)],
      ['柘塘', llW(31.756, 118.914)],
      ['石湫', llW(31.651, 118.901)],
      ['洪蓝', llW(31.611, 118.979)],
      ['东屏', llW(31.678, 119.124)],
      ['白马', llW(31.578, 119.152)],
      ['晶桥', llW(31.535, 119.060)],
      ['和凤', llW(31.495, 118.945)],
      ['桠溪', llW(31.371, 119.161)],
      ['固城', llW(31.362, 118.976)],
      ['漆桥', llW(31.415, 119.045)],
      ['东坝', llW(31.298, 119.058)],
      ['砖墙', llW(31.280, 118.820)],
      ['阳江', llW(31.288, 118.720)],
      ['宝华', llW(32.143, 119.040)],
      ['下蜀', llW(32.171, 119.180)],
      ['郭庄', llW(31.808, 119.031)],
      ['黄梅', llW(32.012, 119.145)],
      ['边城', llW(32.085, 119.175)],
      ['后白', llW(31.807, 119.184)],
      ['天王', llW(31.748, 119.207)],
      ['茅山', llW(31.780, 119.295)],
      // 滁州重要卫星城镇（精确 GCJ-02 镇区坐标，参照 ms30 密度）
      ['乌衣', llGcj(32.2005, 118.4260)],
      ['腰铺', llGcj(32.1997, 118.3217)],
      ['苏滁', llGcj(32.2650, 118.3950)],
      ['沙河', llGcj(32.4270, 118.2544)],
      ['施集', llGcj(32.4800, 118.1000)],
      ['珠龙', llGcj(32.5600, 118.1600)],
      ['大柳', llGcj(32.3900, 118.3700)],
      ['章广', llGcj(32.3780, 118.0800)],
      ['黄泥岗', llGcj(32.3850, 118.1950)],
      ['汊河', llGcj(32.2253, 118.5888)],
      ['水口', llGcj(32.3265, 118.4712)],
      ['施官', llGcj(32.4609, 118.5735)],
      ['雷官', llGcj(32.5150, 118.5300)],
      ['舜山', llGcj(32.4350, 118.4950)],
      ['张山', llGcj(32.3500, 118.5450)],
      ['独山', llGcj(32.5550, 118.4650)],
      ['古河', llGcj(31.9080, 117.9685)],
      ['大墅', llGcj(32.0202, 117.9418)],
      ['二郎口', llGcj(32.0900, 118.1200)],
      ['武岗', llGcj(31.9700, 118.2000)],
      ['马厂', llGcj(32.1600, 118.1100)],
      ['石沛', llGcj(32.1900, 118.0200)],
      ['十字', llGcj(32.0900, 118.3500)],
      ['西王', llGcj(31.9850, 118.0950)],
      ['六镇', llGcj(31.9850, 118.3050)],
      ['张八岭', llGcj(32.5061, 118.2130)],
      ['三界', llGcj(32.5766, 118.1194)],
      ['秦栏', llGcj(32.6035, 119.1701)],
    ].filter(d => !Array.isArray(d[1]) || typeof d[1][0] !== 'number' || (d[1][0] >= 4 && d[1][0] <= 536 && d[1][1] >= 4 && d[1][1] <= 626))
      .concat((((ms30Map && ms30Map.data && ms30Map.data.districtLabels) || ms.districtLabels || []).filter(d => Array.isArray(d[1]) && typeof d[1][0] === 'number').map(d => [d[0], mapPt(d[1], msX, msY)]))),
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
      ['估算与模拟', 'est', '人口曲线 1057 万（2000 年）至 1455 万（2040 年，含南京 11 区 + 句容 + 马鞍山全境 + 滁州图内 6 区县）；2026 年之后为模型推演。'],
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
    econBase: 2000,
    cost: CM.REAL_CN.makeCost('nj', 2000),
    ops: CM.REAL_CN.makeOps('nj', 2000),
    growth: Object.assign({}, njMap.cfg.growth, { popCurve, jobsRatio, histEnd: 2025 }),
    economy: Object.assign({}, njMap.cfg.economy, {
      startFunds: njFunds + msFunds + CZ_FUNDS0,
      debtLimit: njDebt + msDebt + CZ_DEBT,
      grantBase,
      rewardScale: 1.0,
      bonds: CM.REAL_CN.bonds(),
    }),
    macro: Object.assign({}, njMap.cfg.macro, {
      area: '宁马滁三城全域（南京 11 区全境 + 马鞍山全域 + 滁州 6 区县）',
      // 2000 年真实口径合计约 1360 亿元（南京 1020 + 句容 55 + 马鞍山 165 + 滁州图内 120）
      gdp0: 13600000,
      revRatio: [[2000, 0.125], [2005, 0.088], [2010, 0.088], [2015, 0.10], [2020, 0.102], [2025, 0.084], [2040, 0.088]],
      longRun: { infl: 0.016 },
      histEnd: 2025,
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
    facts: [['范围', '135 km × 157.5 km'], ['起始', '2000 年'], ['人口', '约 1057 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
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
