// 特殊轨道制式城市（cq / tj / ld / hk / sg / sy）导入有轨电车/公交与跨币种造价/票价自适配验证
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

const C = c.CM, M = C.Metro, E = C.Economy, F = C.Fleet;
let fail = 0;
const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

const EXPECTED = {
  cq: { req: ['metro', 'mono', 'bus'], geo: 'js/geo_cq.js', checkBus: true },
  tj: { req: ['metro', 'rapid', 'tram', 'bus'], geo: 'js/geo_tj.js', checkBus: true, checkTram: true },
  ld: { req: ['metro', 'lrt', 'tram', 'bus'], geo: 'js/geo_ld.js', checkBus: true, checkTram: true },
  hk: { req: ['metro', 'lrt', 'bus'], geo: 'js/geo_hk.js', checkBus: true },
  sg: { req: ['metro', 'lrt', 'bus'], geo: 'js/geo_sg.js', checkBus: true },
  sy: { req: ['metro', 'lrt', 'bus'], geo: 'js/geo_sy.js', checkBus: true },
};

for (const [id, spec] of Object.entries(EXPECTED)) {
  const prev = C.GEOS[id];
  await load(spec.geo);
  const full = C.GEOS[id];
  if (prev) C.GEOS[id] = prev;
  const stub = C.MAPS[id].geo;
  for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) stub[k] = full[k];

  C.useMap(id);
  const g = C.Game.create({ mode: 'challenge', seed: 20000101 });
  const list = C.CFG.systems.list || [];
  ok(spec.req.every(s => list.includes(s)), id + ' 制式表包含 ' + spec.req.join('/') + '（实际：' + list.join(',') + '）');
  ok(list.includes('tram') || list.includes('bus'), id + ' 至少导入了有轨电车或公共汽车');

  const y = C.CFG.START.y;
  const metroTrack = M.trackCost({ lenM: 1000, waterM: 0, hillM: 0, protM: 0 }, 'underground', y);
  const segGeom = { lenM: 1000, waterM: 0, hillM: 0, protM: 0, pts: [[10, 10], [14, 10]] };
  if (spec.checkBus) {
    const busLine = { sys: 'bus', grade: 'B1' };
    const busTrack = M.trackCostFor(segGeom, 'surface', y, busLine, null);
    const busSt = M.stationCostFor('bus', 'surface', 'M', y);
    const metroSt = M.stationCost('underground', 'M', y);
    ok(busTrack > 0 && busTrack < metroTrack * 0.15, id + ' 公交 B1 单价远低于地下地铁（' + busTrack.toFixed(2) + ' vs ' + metroTrack.toFixed(2) + '）');
    ok(busSt > 0 && busSt < metroSt * 0.10, id + ' 公交 M 站造价远低于地下地铁站（' + busSt.toFixed(2) + ' vs ' + metroSt.toFixed(2) + '）');
    const fb = E.defaultFareBus().flat;
    const fm = (C.CFG.fareDefault && C.CFG.fareDefault.flat) || 2;
    ok(fb > 0 && fb >= fm * 0.4 && fb <= fm * 1.2, id + ' 公交默认票价适配本城货币（公交 ' + fb + ' vs 地铁 ' + fm + '）');
    const br = C.busFareRangeNow(g);
    ok(br && isFinite(br.step) && br.step > 0 && br.max > br.step, id + ' 公交票价滑块范围有效（step=' + br.step + ', max=' + br.max + '）');
  }
  if (spec.checkTram) {
    const tramLine = { sys: 'tram', grade: 'T2' };
    const tramTrack = M.trackCostFor(segGeom, 'surface', y, tramLine, null);
    ok(tramTrack > 0 && tramTrack < metroTrack * 0.45, id + ' 有轨电车 T2 单价显著低于地下地铁（' + tramTrack.toFixed(2) + ' vs ' + metroTrack.toFixed(2) + '）');
    const ft = E.defaultFareTram().flat;
    const fm = (C.CFG.fareDefault && C.CFG.fareDefault.flat) || 2;
    ok(ft > 0 && ft >= fm * 0.4 && ft <= fm * 1.2, id + ' 电车默认票价适配本城货币（电车 ' + ft + ' vs 地铁 ' + fm + '）');
  }
}

ok(F.available('ld', 1880, 'tram').length > 0, '伦敦 1880 年解锁有轨电车立即可购车');
ok(F.available('ld', 1900, 'bus').length > 0, '伦敦 1900 年解锁公共汽车立即可购车');

// 验证新制式分档命名、旧存档兼容与道路拥堵联动（使用已载入的 sy 地图）
ok(C.CFG.bus.grades.map(x => x.name).join('/') === '普通/快线公交/BRT/城际公交', '公交四档命名正确');
ok(C.CFG.tram.grades.map(x => x.name).join('/') === '混行/专用道/封闭道', '电车三档命名正确');
ok(M.sysGrade({ sys: 'tram', grade: 'T4' }).id === 'T3', '电车旧档 T4 兼容映射到 T3');
ok(F.recommend('sy', 2020, 80, 'bus').id === 'bus-intercity', '80 km/h 公交推荐城际客车');
ok(F.recommend('sy', 2020, 80, 'tram').kmh >= 80, '80 km/h 电车推荐高速低地板车');

// 道路拥堵联动验证：地面 B1 普通公交受拥堵比影响明显变慢，B3 BRT 免疫拥堵
const gm = C.Game.create({ mode: 'free', seed: 20270505 });
const netC = M.clone(gm.net);
const lb1 = M.newLine(netC, '拥堵测试B1', 'bus'), lb3 = M.newLine(netC, '拥堵测试B3', 'bus');
netC.lines[lb1].grade = 'B1'; netC.lines[lb1].speed = 40;
netC.lines[lb3].grade = 'B3'; netC.lines[lb3].speed = 60;
const cx = Math.floor(gm.city.W * 0.5), cy = Math.floor(gm.city.H * 0.5);
const s1 = M.addStation(netC, cx - 3, cy, { size: 'S', type: 'surface' }, gm.city);
const s2 = M.addStation(netC, cx + 3, cy, { size: 'S', type: 'surface' }, gm.city);
M.addSegment(netC, lb1, s1, s2, [], 'surface');
M.addSegment(netC, lb3, s1, s2, [], 'surface');
M.normalizeLines(netC);
const compC = M.compile(netC, gm.city);
gm.model.setNetwork(compC);
const snet = gm.model.net;
const rB1 = compC.routes.findIndex(r => r.lineId === lb1);
const rB3 = compC.routes.findIndex(r => r.lineId === lb3);
const freqArr = new Float32Array(snet.R);
freqArr[rB1] = 6; freqArr[rB3] = 6;
const P0 = { freq: freqArr, crowd: new Float32Array(snet.nE).fill(1), stDelay: new Float32Array(snet.N), arcTime: Float32Array.from(gm.model.road.arcT0), stats: { congNum: 100, congDen: 100 } };
const prm0 = gm.model.params(), st0 = gm.model.allocSkimStore(snet, {});
for (const _ of gm.model.metroSkim(snet, P0, 0, prm0, st0)) {}
const eB1 = snet.rideEdge[rB1][0];
const eB3 = snet.rideEdge[rB3][0];
const tB1Free = st0.work.tAct[eB1], tB3Free = st0.work.tAct[eB3];
const P1 = { freq: freqArr, crowd: P0.crowd, stDelay: P0.stDelay, arcTime: Float32Array.from(gm.model.road.arcT0, v => v * 2), stats: { congNum: 200, congDen: 100 } };
for (const _ of gm.model.metroSkim(snet, P1, 0, prm0, st0)) {}
const tB1Cong = st0.work.tAct[eB1], tB3Cong = st0.work.tAct[eB3];
ok(tB1Free > 0 && tB1Cong > tB1Free * 1.4, '道路拥堵时地面 B1 普通公交运行时间显著上升（' + tB1Free.toFixed(2) + ' -> ' + tB1Cong.toFixed(2) + ' min）');
ok(tB3Free > 0 && Math.abs(tB3Cong - tB3Free) < 1e-5, '道路拥堵时 B3 BRT 运行时间保持不变（' + tB3Free.toFixed(2) + ' min）');

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
