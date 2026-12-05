// 每图制式（重庆单轨 / 天津市域快轨）端到端验证：建线 → 编译 → 编组/速度/造价
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const scripts = [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const f of scripts) { try { await load(f); } catch (e) {} }
const C = c.CM, M = C.Metro;
let fail = 0; const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

function boot(mapId) {
  C.useMap(mapId);
  const g = C.Game.create({ mode: 'challenge', seed: 20200101 });
  try { g.refreshOperations(); } catch (e) {}
  return g;
}
// 造一条直线（两站一线），返回线路 id
function buildLine(g, sys, type, n) {
  const net = g.net, cx = Math.floor(g.city.W / 2), cy = Math.floor(g.city.H / 2);
  const lids = [];
  let prev = null, lid = M.newLine(net, '测试线', sys);
  for (let i = 0; i < n; i++) {
    const sid = M.newId(net, 's');
    net.stations[sid] = { id: sid, name: '测试站' + i, x: cx + i * 2, y: cy, size: 'M', type: type };
    if (prev) M.addSegment(net, lid, prev, sid, [], type);
    prev = sid;
  }
  return lid;
}

// ---------- 重庆：单轨 ----------
{
  const g = boot('cq');
  ok(C.CFG.systems.list.join('/') === 'metro/mono', '重庆的制式表是 metro/mono（得到 ' + C.CFG.systems.list.join('/') + '）');
  const sid = buildLine(g, 'mono', 'elevated', 4);
  const net = g.net, L = net.lines[sid];
  ok(L.sys === 'mono', '线路标记为 mono');
  let Cc = null;
  try { Cc = M.compile(net, g.city); } catch (e) { console.log('compile err', e.message); }
  ok(!!Cc, '单轨线网可以编译');
  if (Cc) {
    const rt = Cc.routes.filter(function (r) { return r.lineId === sid; })[0];
    ok(!!rt, '编译出这条单轨线路的交路');
    ok(rt && rt.cars === 6, '单轨默认 6 节编组（得到 ' + (rt && rt.cars) + '）');
    ok(rt && rt.cap === 900, '单轨定员 6×150=900（得到 ' + (rt && rt.cap) + '）');
    ok(rt && rt.sys === 'mono', '交路制式记为 mono');
  }
  const st = net.stations[Object.keys(net.stations)[0]];
  ok(st.type === 'elevated', '单轨站建在高架上');
  // 单轨不允许地面段
  ok(M.systemTypes(L).indexOf('surface') < 0, '单轨没有地面段（types = ' + M.systemTypes(L).join('+') + '）');
  // 车辆：只有单轨车能上车
  const mono2 = C.Fleet.MODELS.filter(function (x) { return x.id === 'cq-mono2'; })[0];
  ok(!!mono2 && C.Fleet.sysOfModel(mono2) === 'mono', 'cq-mono2 归属 mono 制式');
  const genA = C.Fleet.MODELS.filter(x => x.id === 'gen-a')[0];
  ok(C.Fleet.sysOfModel(genA) !== 'mono', '普通地铁车不会配到单轨线上');
}

// ---------- 天津：市域快轨 ----------
{
  const g = boot('tj');
  ok(C.CFG.systems.list.join('/') === 'metro/rapid', '天津的制式表是 metro/rapid（得到 ' + C.CFG.systems.list.join('/') + '）');
  const sid = buildLine(g, 'rapid', 'elevated', 4);
  const net = g.net, L = net.lines[sid];
  L.speed = 160;
  ok(M.lineKmh(L) === 160, '市域快轨可以跑 160 km/h（得到 ' + M.lineKmh(L) + '）');
  let Cc = null;
  try { Cc = M.compile(net, g.city); } catch (e) { console.log('compile err', e.message); }
  ok(!!Cc, '快轨线网可以编译');
  if (Cc) {
    const rt = Cc.routes.filter(function (r) { return r.lineId === sid; })[0];
    ok(!!rt, '编译出这条快轨线路的交路');
    ok(rt && rt.cap === 6 * 230, '快轨定员 6×230（得到 ' + (rt && rt.cap) + '）');
    ok(rt && rt.sys === 'rapid', '交路制式记为 rapid');
  }
  const rap = C.Fleet.MODELS.filter(x => x.id === 'tj-rapid160')[0];
  ok(!!rap && rap.kmh === 160 && C.Fleet.sysOfModel(rap) === 'rapid', 'tj-rapid160 是 160 km/h 的快轨车');
}

// ---------- 其它地图不受影响 ----------
{
  const g = boot('ms30');
  ok(C.CFG.systems.list.indexOf('mono') < 0 && C.CFG.systems.list.indexOf('rapid') < 0, '马鞍山的制式表里没有单轨/快轨');
  ok(C.CFG.systems.list.indexOf('tram') >= 0 && C.CFG.systems.list.indexOf('bus') >= 0, '马鞍山仍有电车与公交');
  const sid = buildLine(g, null, 'underground', 3);
  const Cc = M.compile(g.net, g.city);
  const rt = Cc.routes.filter(function (r) { return r.lineId === sid; })[0];
  ok(rt && rt.cars === 6 && rt.cap === 6 * 310, '地铁仍是 6×310（得到 ' + (rt && rt.cap) + '）');
}

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
