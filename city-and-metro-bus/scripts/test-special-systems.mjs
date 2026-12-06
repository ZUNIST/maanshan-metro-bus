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

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
