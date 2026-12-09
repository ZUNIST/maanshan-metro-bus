// 验证：
// 1) msnj 宁马双城南京辖区（浦口西/栖霞东/江宁南/溧水/高淳）路网、水系、区划、城镇、人口全补齐
// 2) njall 南京全域 11 区 2000 扩展剧本初始化与模拟正常
// 3) tj（1990 原作者）与 tj2004（2004 社区）双剧本并存且均正常载入与四制式可用
import fs from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url), mem = new Map();
const c = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 0,
  MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
};
c.window = c;
vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const html = await fs.readFile(new URL('index.html', root), 'utf8');
for (const m of html.matchAll(/<script src="([^"]+)"([^>]*)>/g)) {
  if (m[2].includes('application/city-metro-geo')) continue;
  try { await load(m[1]); } catch (e) {}
}

const C = c.CM;
let fail = 0;
const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

const loadGeo = async (id, file) => {
  const prev = C.GEOS[id];
  await load(file);
  const full = C.GEOS[id];
  if (prev) C.GEOS[id] = prev;
  const stub = C.MAPS[id].geo;
  for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin', 'places']) {
    if (full[k] !== undefined) stub[k] = full[k];
  }
  if (full.w) stub.w = full.w;
  if (full.h) stub.h = full.h;
};

// 1. 验证 msnj 南京侧补齐情况
await loadGeo('msnj', 'js/geo_msnj.js');
C.useMap('msnj');
const gmsnj = C.Game.create({ mode: 'challenge', seed: 20000101 });
const msnjGeo = C.MAPS.msnj.geo;
const dec = s => {
  const out = []; let i = 0, x = 0, y = 0;
  while (i < s.length) {
    let r = 0, sh = 0, b;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    x += (r & 1) ? ~(r >> 1) : (r >> 1);
    r = 0; sh = 0;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    y += (r & 1) ? ~(r >> 1) : (r >> 1);
    out.push(x / 64, y / 64);
  }
  return out;
};
const countRoadsNear = (geo, lat, lon, rCells = 24) => {
  const px = (lon - geo.proj.lon0) * geo.proj.kx, py = (geo.proj.lat0 - lat) * geo.proj.ky;
  let cnt = 0;
  for (const r of geo.roads) {
    const pts = dec(r[3]);
    for (let i = 0; i < pts.length; i += 2) {
      if (Math.abs(pts[i] - px) <= rCells && Math.abs(pts[i + 1] - py) <= rCells) { cnt++; break; }
    }
  }
  return cnt;
};
ok(gmsnj.city.W === 540 && gmsnj.city.H === 630 && C.CFG.ZONE === 15, 'msnj 网格与交通小区参数正确（540×630, ZONE=15）');
ok(countRoadsNear(msnjGeo, 32.337, 118.832) > 100, 'msnj 六合雄州城区附近路网已补齐');
ok(countRoadsNear(msnjGeo, 31.662, 119.039) > 100, 'msnj 溧水城区附近路网已补齐');
ok(countRoadsNear(msnjGeo, 31.336, 118.881) > 100, 'msnj 高淳城区附近路网已补齐');
// 皖苏交界在 msnj 里是「滁州市（市外）」片区：v4.18 起市外要素不再入图（加载优化），
// 只剩跨边界的那几十条贯通道路，够地图看起来不断头即可
ok(countRoadsNear(msnjGeo, 32.15, 118.42) > 30, 'msnj 皖苏交界仍有跨界道路贯通（市外要素已裁）');
ok(countRoadsNear(msnjGeo, 32.09, 118.63) > 500, 'msnj 浦口城区路网完整（裁剪只针对市外）');
for (const rid of ['luhe_core', 'pukou_w', 'longtan', 'lishui_core', 'gaochun_core']) {
  const idx = gmsnj.city.regions.findIndex(r => r.id === rid);
  const rg = idx >= 0 ? gmsnj.city.regions[idx] : null;
  let cells = 0;
  if (idx >= 0) for (let c = 0; c < gmsnj.city.N; c++) if (gmsnj.city.region[c] === idx) cells++;
  ok(!!rg && rg.account === 'nj' && !rg.passOnly && cells > 200, 'msnj 包含有效南京片区：' + rid + '（' + cells + ' 格）');
}
const pXiongzhou = [(118.832 - msnjGeo.proj.lon0) * msnjGeo.proj.kx, (msnjGeo.proj.lat0 - 32.337) * msnjGeo.proj.ky];
const pJnh = [(118.959 - msnjGeo.proj.lon0) * msnjGeo.proj.kx, (msnjGeo.proj.lat0 - 32.468) * msnjGeo.proj.ky];
const pLishui = [(119.039 - msnjGeo.proj.lon0) * msnjGeo.proj.kx, (msnjGeo.proj.lat0 - 31.662) * msnjGeo.proj.ky];
const pGaochun = [(118.881 - msnjGeo.proj.lon0) * msnjGeo.proj.kx, (msnjGeo.proj.lat0 - 31.336) * msnjGeo.proj.ky];
ok(C.Guangfo.cityAt(gmsnj.city, pXiongzhou[0], pXiongzhou[1]) === 'nj', 'msnj 六合雄州归属南京财政');
ok(C.Guangfo.cityAt(gmsnj.city, pJnh[0], pJnh[1]) === 'nj', 'msnj 金牛湖归属南京财政');
ok(C.Guangfo.cityAt(gmsnj.city, pLishui[0], pLishui[1]) === 'nj', 'msnj 溧水归属南京财政');
ok(C.Guangfo.cityAt(gmsnj.city, pGaochun[0], pGaochun[1]) === 'nj', 'msnj 高淳归属南京财政');
const projPt = (geo, lat, lon) => [(lon - geo.proj.lon0) * geo.proj.kx, (geo.proj.lat0 - lat) * geo.proj.ky];
const regionAtLatLon = (game, geo, lat, lon) => {
  const [x, y] = projPt(geo, lat, lon);
  const i = Math.max(0, Math.min(game.city.W - 1, Math.floor(x)));
  const j = Math.max(0, Math.min(game.city.H - 1, Math.floor(y)));
  return game.city.regions[game.city.region[j * game.city.W + i]];
};
const rNjWestWall = regionAtLatLon(gmsnj, msnjGeo, 32.053, 118.736);
ok(!!rNjWestWall && !rNjWestWall.passOnly && rNjWestWall.account === 'nj', 'msnj 南京城墙西侧可开发且归属南京（' + (rNjWestWall && rNjWestWall.name) + '）');
const rMasteel = regionAtLatLon(gmsnj, msnjGeo, 31.706, 118.468);
ok(!!rMasteel && !rMasteel.passOnly && rMasteel.account === 'ms', 'msnj 马钢滨江段可开发且归属马鞍山（' + (rMasteel && rMasteel.name) + '）');
const boundsMsnj = C.Guangfo.boundary(gmsnj.city);
const diagBounds = boundsMsnj.filter(s => Math.abs(s[2] - s[0]) > 1e-4 && Math.abs(s[3] - s[1]) > 1e-4);
ok(boundsMsnj.length > 20 && diagBounds.length > 10, 'msnj 双城边界为平滑矢量折线（total=' + boundsMsnj.length + ', diag=' + diagBounds.length + '）');
for (const [nm, lat, lon] of [['向山', 31.6677, 118.5977], ['浦口', 32.055, 118.627], ['六合', 32.337, 118.832], ['溧水', 31.662, 119.039], ['高淳', 31.336, 118.881], ['铜井', 31.793, 118.552], ['古雄', 31.914, 118.661], ['桥北', 32.136, 118.718], ['淳化', 31.938, 118.922]]) {
  const dl = gmsnj.city.districtLabels.find(d => d[0] === nm);
  const exp = projPt(msnjGeo, lat, lon);
  const err = dl && typeof dl[1] === 'number' && typeof dl[2] === 'number' ? Math.hypot(dl[1] - exp[0], dl[2] - exp[1]) : 999;
  ok(err < 2.0, 'msnj 区划标签 ' + nm + ' 位置准确（误差=' + err.toFixed(2) + ' 格）');
}
for (const [nm, lat, lon] of [['星甸', 32.034, 118.446], ['桥林', 31.949, 118.533], ['向山', 31.662, 118.598], ['采石', 31.662, 118.468], ['铜井', 31.793, 118.552], ['古雄', 31.914, 118.661], ['桥北', 32.136, 118.718], ['淳化', 31.938, 118.922], ['句容', 31.946, 119.163], ['宝华', 32.143, 119.040]]) {
  const exp = projPt(msnjGeo, lat, lon);
  const pl = (C.Geo.places || []).filter(p => p[0] === nm && p[3] <= 2).sort((a, b) => Math.hypot(a[1] - exp[0], a[2] - exp[1]) - Math.hypot(b[1] - exp[0], b[2] - exp[1]))[0];
  const err = pl ? Math.hypot(pl[1] - exp[0], pl[2] - exp[1]) : 999;
  ok(!!pl && err < 2.0, 'msnj 次级城镇地名（type<=2）位置准确：' + nm + '（误差=' + err.toFixed(2) + ' 格）');
}
// msnj 句容开放建设、道路/人口密度与按地级市划分边缘区校验
for (const rid of ['jurong_core', 'jurong_outer']) {
  const idx = gmsnj.city.regions.findIndex(r => r.id === rid);
  let cells = 0;
  if (idx >= 0) for (let c = 0; c < gmsnj.city.N; c++) if (gmsnj.city.region[c] === idx) cells++;
  ok(idx >= 0 && !gmsnj.city.regions[idx].passOnly && cells > 200, 'msnj 句容开放片区 ' + rid + ' 有效（' + cells + ' 格）');
}
ok(countRoadsNear(msnjGeo, 31.946, 119.163, 24) > 450, 'msnj 句容主城路网密度充足');
ok(countRoadsNear(msnjGeo, 32.143, 119.040, 24) > 350, 'msnj 宝华新城路网密度充足');
const rMsnjJr = regionAtLatLon(gmsnj, msnjGeo, 31.946, 119.163);
const rMsnjBh = regionAtLatLon(gmsnj, msnjGeo, 32.143, 119.040);
ok(!!rMsnjJr && !rMsnjJr.passOnly && !rMsnjJr.empty, 'msnj 句容主城已开放建设（' + (rMsnjJr && rMsnjJr.name) + '）');
ok(!!rMsnjBh && !rMsnjBh.passOnly && !rMsnjBh.empty, 'msnj 宝华已开放建设（' + (rMsnjBh && rMsnjBh.name) + '）');
const [jrX, jrY] = projPt(msnjGeo, 31.946, 119.163);
ok(gmsnj.city.pop[Math.floor(jrY) * gmsnj.city.W + Math.floor(jrX)] > 200, 'msnj 句容主城具有建成区人口');
for (const [expId, lat, lon] of [['border_cz', 32.30, 118.38], ['border_hf', 31.70, 117.90], ['border_wh', 31.35, 118.50], ['border_yz', 32.35, 119.18]]) {
  const rg = regionAtLatLon(gmsnj, msnjGeo, lat, lon);
  ok(!!rg && rg.id === expId && !!rg.passOnly, 'msnj 地级市边缘区划分准确：' + expId + ' -> ' + (rg && rg.name));
}

// 2. 验证 njall 全域 11 区剧本
await loadGeo('njall', 'js/geo_njall.js');
C.useMap('njall');
const gnj = C.Game.create({ mode: 'challenge', seed: 20000101 });
const njallGeo = C.MAPS.njall.geo;
ok(gnj.city.W === 348 && gnj.city.H === 624 && C.CFG.ZONE === 12, 'njall 网格与交通小区参数正确（348×624, ZONE=12）');
ok(njallGeo.roads.length > 25000 && njallGeo.places.length > 1000, 'njall 道路与地名充足（roads=' + njallGeo.roads.length + ', places=' + njallGeo.places.length + '）');
ok(countRoadsNear(njallGeo, 32.02, 118.44) > 30, 'njall 浦口西部（星甸/桥林）路网已补齐');
ok(countRoadsNear(njallGeo, 31.932, 118.948) > 30, 'njall 江宁东部（淳化）路网已补齐');
const rChuzhou = regionAtLatLon(gnj, njallGeo, 32.30, 118.38);
const rWuhu = regionAtLatLon(gnj, njallGeo, 31.35, 118.50);
const rMas = regionAtLatLon(gnj, njallGeo, 31.68, 118.50);
const rYz = regionAtLatLon(gnj, njallGeo, 32.35, 119.18);
ok(!!rChuzhou && rChuzhou.id === 'border_cz' && !!rChuzhou.passOnly, 'njall 滁州方向按地级市划分且禁建（' + (rChuzhou && rChuzhou.name) + '）');
ok(!!rWuhu && rWuhu.id === 'border_wh' && !!rWuhu.passOnly, 'njall 芜湖方向按地级市划分且禁建（' + (rWuhu && rWuhu.name) + '）');
ok(!!rMas && rMas.id === 'border_mas' && !!rMas.passOnly, 'njall 马鞍山方向按地级市划分且禁建（' + (rMas && rMas.name) + '）');
ok(!!rYz && rYz.id === 'border_yz' && !!rYz.passOnly, 'njall 扬州方向按地级市划分且禁建（' + (rYz && rYz.name) + '）');
for (const rid of ['jurong_core', 'jurong_outer']) {
  const idx = gnj.city.regions.findIndex(r => r.id === rid);
  let cells = 0;
  if (idx >= 0) for (let c = 0; c < gnj.city.N; c++) if (gnj.city.region[c] === idx) cells++;
  ok(idx >= 0 && !gnj.city.regions[idx].passOnly && cells > 200, 'njall 句容开放片区 ' + rid + ' 有效（' + cells + ' 格）');
}
ok(countRoadsNear(njallGeo, 31.946, 119.163, 24) > 450, 'njall 句容主城路网密度充足');
ok(countRoadsNear(njallGeo, 32.143, 119.040, 24) > 350, 'njall 宝华新城路网密度充足');
const [njJrX, njJrY] = projPt(njallGeo, 31.946, 119.163);
ok(gnj.city.pop[Math.floor(njJrY) * gnj.city.W + Math.floor(njJrX)] > 200, 'njall 句容主城具有建成区人口');
for (const nm of ['border_xc', 'border_zj', 'border_changz']) {
  ok(gnj.city.regions.some(r => r.id === nm && r.passOnly), 'njall 包含地级市边缘片区：' + nm);
}
for (const [nm, lat, lon] of [['浦口', 32.055, 118.627], ['溧水', 31.662, 119.039], ['高淳', 31.336, 118.881], ['铜井', 31.793, 118.552], ['古雄', 31.914, 118.661], ['桥北', 32.136, 118.718], ['淳化', 31.938, 118.922]]) {
  const dl = gnj.city.districtLabels.find(d => d[0] === nm);
  const exp = projPt(njallGeo, lat, lon);
  const err = dl && typeof dl[1] === 'number' && typeof dl[2] === 'number' ? Math.hypot(dl[1] - exp[0], dl[2] - exp[1]) : 999;
  ok(err < 2.0, 'njall 区划标签 ' + nm + ' 位置准确（误差=' + err.toFixed(2) + ' 格）');
}
for (const [nm, lat, lon] of [['星甸', 32.034, 118.446], ['桥林', 31.949, 118.533], ['大厂', 32.219, 118.739], ['东山', 31.955, 118.835], ['铜井', 31.793, 118.552], ['古雄', 31.914, 118.661], ['桥北', 32.136, 118.718], ['淳化', 31.938, 118.922]]) {
  const exp = projPt(njallGeo, lat, lon);
  const pl = (C.Geo.places || []).filter(p => p[0] === nm && p[3] <= 2).sort((a, b) => Math.hypot(a[1] - exp[0], a[2] - exp[1]) - Math.hypot(b[1] - exp[0], b[2] - exp[1]))[0];
  const err = pl ? Math.hypot(pl[1] - exp[0], pl[2] - exp[1]) : 999;
  ok(!!pl && err < 2.0, 'njall 次级城镇地名（type<=2）位置准确：' + nm + '（误差=' + err.toFixed(2) + ' 格）');
}
for (const nm of ['古雄', '桥北', '淳化']) {
  ok((C.MAPS.nj.data.districtLabels || []).some(d => d[0] === nm), 'nj 标准图包含标签：' + nm);
}
ok(C.MAPS.nj.data.regions.some(r => r.id === 'outside' && r.name === '滁州市（市外）' && r.passOnly), 'nj 标准图滁州边缘独立划分');
ok(C.MAPS.nj.data.regions.some(r => r.id === 'outside_mas' && r.name === '马鞍山市（市外）' && r.passOnly), 'nj 标准图马鞍山边缘独立划分');
ok(C.MAPS.nj.data.regions.some(r => r.id === 'jurong' && !r.passOnly), 'nj 标准图句容开放建设');
const lkMsnj = gmsnj.city.lockState();
const cellIdxAt = (game, geo, lat, lon) => {
  const [x, y] = projPt(geo, lat, lon);
  return Math.max(0, Math.min(game.city.H - 1, Math.floor(y))) * game.city.W + Math.max(0, Math.min(game.city.W - 1, Math.floor(x)));
};
for (const [nm, lat, lon] of [['新街口', 32.042, 118.784], ['江宁东山', 31.955, 118.835], ['马鞍山解放路', 31.690, 118.508]]) {
  const idx = cellIdxAt(gmsnj, msnjGeo, lat, lon);
  ok(lkMsnj.mask[idx] === 0, 'msnj 2000 年开局 ' + nm + ' 可直接建设（mask=0）');
}
const idxBanqiao = cellIdxAt(gmsnj, msnjGeo, 31.910, 118.636);
ok(gmsnj.city.regions[gmsnj.city.region[idxBanqiao]].open === 2004 && lkMsnj.year[idxBanqiao] === 2005, 'msnj 板桥与南京单独剧本一致（open=2004, 连通=2005）');
const idxXianlin = cellIdxAt(gmsnj, msnjGeo, 32.101, 118.916);
ok(lkMsnj.year[idxXianlin] === 2002, 'msnj 仙林与南京单独剧本一致（2002 年开放，实际=' + lkMsnj.year[idxXianlin] + '）');
const idxHexi = cellIdxAt(gmsnj, msnjGeo, 32.004, 118.732);
ok(lkMsnj.year[idxHexi] === 2003, 'msnj 河西与南京单独剧本一致（2003 年开放，实际=' + lkMsnj.year[idxHexi] + '）');
const idxGuli = cellIdxAt(gmsnj, msnjGeo, 31.793, 118.552);
ok(gmsnj.city.regions[gmsnj.city.region[idxGuli]].open === 2005 && lkMsnj.year[idxGuli] === 2005, 'msnj 江宁·谷里提前至 2005 年开放（实际=' + lkMsnj.year[idxGuli] + '）');
for (const rid of ['xinjiekou', 'luhe_core', 'pukou_w', 'longtan', 'lishui_core', 'gaochun_core']) {
  const idx = gnj.city.regions.findIndex(r => r.id === rid);
  let cells = 0;
  if (idx >= 0) for (let c = 0; c < gnj.city.N; c++) if (gnj.city.region[c] === idx) cells++;
  ok(cells > 20, 'njall 片区 ' + rid + ' 拥有有效栅格（' + cells + ' 格）');
}
ok(gnj.city.totals().pop > 5000000, 'njall 全域开局人口正常（' + Math.round(gnj.city.totals().pop) + '）');

// 3. 验证天津双剧本 tj 与 tj2004（2009 开局）
for (const tid of ['tj', 'tj2004']) {
  await loadGeo(tid, 'js/geo_' + tid + '.js');
  C.useMap(tid);
  const gt = C.Game.create({ mode: 'challenge', seed: 20000101 });
  const sysList = C.CFG.systems.list || [];
  ok(['metro', 'rapid', 'tram', 'bus'].every(s => sysList.includes(s)), tid + ' 支持四制式（' + sysList.join(',') + '）');
  ok(C.Fleet.available(tid, 2009, 'metro').length > 0 && C.Fleet.available(tid, 2009, 'rapid').length > 0, tid + ' 专属地铁与市域快轨车型可用');
  ok(gt.city.totals().pop > 4000000, tid + ' 人口初始化正常（' + Math.round(gt.city.totals().pop) + '）');
  if (tid === 'tj2004') {
    ok(gt.clock.y === 2009 && C.MAPS.tj2004.title === '天津 · 2009' && C.MAPS.tj2004.cfg.START.y === 2009, 'tj2004 社区版已切换为 2009 年开局（clock.y=' + gt.clock.y + '）');
  }
}

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
