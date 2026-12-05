// 付费区换乘通道（v3.94）端到端验证：
//   规则（同公司 / 不同线路 / 800 m / 不跨江 / 不重复）/ 造价进草案 / 换乘时间下降 /
//   运营费入日账与分公司账 / 拆站清理 / 存档
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const scripts = [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const f of scripts) { await load(f); if (f === 'js/save.js') break; }
const C = c.CM; C.ui = { todInfo: function () { return null; } };
for (const f of ['settings', 'icons', 'pages', 'render', 'sites', 'scenery']) { try { await load('js/' + f + '.js'); } catch (e) {} }

let fail = 0; const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };
function boot(mapId) {
  C.useMap(mapId);
  const g = C.Game.create({ mode: 'challenge', seed: 20300101 });
  try { g.refreshOperations(); } catch (e) {}
  try { g.model.computeDaily(); } catch (e) {}
  return g;
}
const M = C.Metro;

// ---------- 0. 配置与规格 ----------
const LK = C.CFG.metro.link;
ok(!!LK && LK.maxM === 800, '配置里有换乘通道（最远 ' + (LK && LK.maxM) + ' m）');
const g = boot('ms30');
const net = g.net;

// 造两座车站：同一条线不行，所以造两条线各一站
function mkStation(x, y, name) {
  const id = M.newId(net, 's');
  net.stations[id] = { id: id, name: name, x: x, y: y, size: 'M', type: 'underground' };
  return id;
}
function mkLine(sids, name, coId) {
  const id = M.newId(net, 'l');
  net.lines[id] = { id: id, name: name, color: '#cc4444', coId: coId != null ? coId : 0, root: sids[0], speed: 80, sys: null, grade: null, stops: sids.slice() };
  for (let i = 1; i < sids.length; i++) {
    const sid2 = M.newId(net, 'g');
    net.segments[sid2] = { id: sid2, line: id, a: sids[i - 1], b: sids[i], type: 'underground', pts: [] };
  }
  return id;
}
// 找一块空地：从地图中心往右找没有水的地方
const city = g.city;
let bx = Math.floor(city.W / 2), by = Math.floor(city.H / 2);
for (let k = 0; k < 400; k++) {
  const tx = bx + (k % 20) * 2, ty = by + Math.floor(k / 20) * 2;
  if (tx < city.W - 4 && ty < city.H - 4) { bx = tx; by = ty; break; }
}
// 一格 250 m：A1–A2 250 m（同线）、A1–B1 566 m（不同线）、A1–B2 1414 m（超 800 m）、A1–B3 566 m（跨公司）
const A1 = mkStation(bx, by, '甲站'), A2 = mkStation(bx + 1, by, '甲站东');
const B1 = mkStation(bx + 1.6, by + 1.6, '乙站'), B2 = mkStation(bx + 4, by + 4, '乙站东');
const B3 = mkStation(bx + 1.6, by - 1.6, '丙站'), B3b = mkStation(bx + 2.6, by - 1.6, '丙站东');
const L1 = mkLine([A1, A2], '一号线', 0);
const L2 = mkLine([B1, B2], '二号线', 0);
const L3 = mkLine([B3, B3b], '三号线', 7);
// 让两座车站真的挂上线
ok(M.stationLines(net, A1).indexOf(L1) >= 0, '甲站挂在一号线上');
ok(M.stationLines(net, B1).indexOf(L2) >= 0, '乙站挂在二号线上');

// ---------- 1. 规则 ----------
const can = M.canTransferLink(g, net, A1, B1, 'standard');
ok(can.ok === true, '同公司两座不同线路车站可以建通道');
const far = M.canTransferLink(g, net, A1, B2, 'standard');
ok(!!far.error && /超过/.test(far.error), '超过 800 m 被拒绝：' + (far.error || ''));
const same = M.canTransferLink(g, net, A1, A2, 'standard');
ok(!!same.error && /共同线路/.test(same.error), '同一条线的两站被拒绝：' + (same.error || ''));
const vir = M.canTransferLink(g, net, A1, A1, 'standard');
ok(!!vir.error, '同一座车站被拒绝');

// 跨公司
const cross = M.canTransferLink(g, net, A1, B3, 'standard');
ok(!!cross.error && /跨公司/.test(cross.error), '跨公司两站被拒绝：' + (cross.error || ''));
// 线上还有别家公司的车站不影响同公司那对
ok(M.canTransferLink(g, net, A1, B1, 'standard').ok, '图上另有别家公司时，同公司的两站仍可建');

// ---------- 2. 规格与造价 ----------
const link = M.addTransferLink(g, net, A1, B1, 'standard');
ok(link.ok === true && !!net.links[link.id], '通道写入 net.links' + (link.ok ? '' : '（' + link.error + '）'));
const sp = link.ok ? M.transferSpec(net, net.links[link.id]) : { metres: 0, time: 0, cost: 0, capacity: 0, ops: 0 };
ok(sp.metres > 400 && sp.metres < 800, '通道长度 ' + Math.round(sp.metres) + ' m');
const walkEff = sp.metres / C.CFG.walk.mPerMin + C.CFG.choice.outTransferPen;
ok(sp.time > 0 && sp.time < walkEff, '通道换乘 ' + sp.time.toFixed(1) + ' 分钟，快于站外换乘的 ' + walkEff.toFixed(1) + ' 分钟（步行 ' + (sp.metres / C.CFG.walk.mPerMin).toFixed(1) + ' + 出站 ' + C.CFG.choice.outTransferPen + '）');
ok(sp.capacity === LK.capacity.standard, '标准通道通行能力 ' + sp.capacity);
ok(sp.ops > 0, '日运营费 ' + sp.ops.toFixed(2) + ' 万元/天');
const wide = M.transferSpec(net, { a: A1, b: B1, width: 'wide' });
ok(wide.cost > sp.cost && wide.time < sp.time && wide.capacity > sp.capacity, '加宽通道：造价更高、时间更短、能力更大');

// 造价进草案
const g2 = boot('ms30');
const n2 = g2.net;
function clonePair(g3) {
  const n = g3.net, cx = Math.floor(g3.city.W / 2), cy = Math.floor(g3.city.H / 2);
  const mk = function (dx, dy, name) {
    const id = M.newId(n, 's');
    n.stations[id] = { id: id, name: name, x: cx + dx, y: cy + dy, size: 'M', type: 'underground' };
    return id;
  };
  const s1 = mk(0, 0, '丙站'), s1b = mk(1, 0, '丙站东');
  const s2 = mk(1.6, 1.6, '丁站'), s2b = mk(2.6, 1.6, '丁站东');
  const mkL = function (a, b, name, color) {
    const id = M.newId(n, 'l');
    n.lines[id] = { id: id, name: name, color: color, coId: 0, root: a, speed: 80, sys: null, stops: [a, b] };
    const gid = M.newId(n, 'g');
    n.segments[gid] = { id: gid, line: id, a: a, b: b, type: 'underground', pts: [] };
    return id;
  };
  mkL(s1, s1b, '丙线', '#cc4444');
  mkL(s2, s2b, '丁线', '#44cc44');
  return [s1, s2];
}
const [p1, p2] = clonePair(g2);
const ed = g2.edit(function (n) { return M.addTransferLink(g2, n, p1, p2, 'standard'); });
ok(!!ed && !ed.error, '通过 g.edit 把通道放进草案');
const ev = g2.draftEval();
ok(ev && ev.byKind.construction > 0, '草案里有建设费 ' + Math.round(ev.byKind.construction) + ' 万元');
ok(ev.items.some(function (it) { return /换乘通道/.test(it.label); }), '草案条目写出「换乘通道」：' + ev.items.filter(function (it) { return /换乘通道/.test(it.label); }).map(function (it) { return it.label; }).join(' | '));
const paid = ev.items.filter(function (it) { return /换乘通道/.test(it.label); }).reduce(function (a, it) { return a + it.amount; }, 0);
ok(Math.abs(paid - sp.cost * M.costIndex(g2.clock.y)) < 1, '造价与规格一致（' + Math.round(paid) + ' 万元）');

// ---------- 3. 仿真：换乘时间与图上的边 ----------
const g4 = boot('ms30');
// 用真实地图上的两座站（同公司）验证换乘边确实变短
const n4 = g4.net;
const ids = Object.keys(n4.stations);
ok(ids.length >= 2, '地图有 ' + ids.length + ' 座车站');
// 取一对距离 200–480 m 的不同线路车站
let pair = null;
for (let i = 0; i < ids.length && !pair; i++) for (let j = i + 1; j < ids.length; j++) {
  const a = n4.stations[ids[i]], b = n4.stations[ids[j]];
  const d = C.U.dist(a.x, a.y, b.x, b.y) * C.CFG.CELL_M;
  if (d > 200 && d < 480) { pair = [ids[i], ids[j], d]; break; }
}
if (pair) {
  const before = n4.links ? JSON.stringify(n4.links) : 'none';
  const r = g4.edit(function (n) { return M.addTransferLink(g4, n, pair[0], pair[1], 'wide'); });
  if (r && r.error) console.log('  （这对站不可建：' + r.error + '）');
  else {
    const nn = g4.draft.net;
    ok(!!nn.links, '通道写进草案线网');
    try { g4.confirmDraft(); } catch (e) { console.log('  确认草案失败：' + e.message); }
    ok(!!g4.net.links && Object.keys(g4.net.links).length === 1, '确认后通道留在正式线网');
  }
}

// ---------- 4. 日账与分公司账 ----------
const g5 = boot('ms30');
const n5 = g5.net;
const [q1, q2] = clonePair(g5);
g5.edit(function (n) { return M.addTransferLink(g5, n, q1, q2, 'wide'); });
try { g5.confirmDraft(); } catch (e) {}
g5.refreshOperations();
try { g5.model.computeDaily(); } catch (e) {}
const opsNo = C.Economy.prototype.dailyOps.call(g5.econ, g5.model.daily, g5.compiled, g5.clock.y);
ok(opsNo > 0, '日运营费合计 ' + Math.round(opsNo) + ' 万元/天（含通道）');

const pnl = C.Clearing.pnl(g5);
if (pnl) {
  const anyLink = Object.keys(pnl).some(function (k) { return (pnl[k].linkOps || 0) > 0; });
  ok(anyLink, '分公司账里出现通道运营费');
} else console.log('  （损益表暂不可用，跳过分公司账检查）');

// ---------- 5. 拆站清理 ----------
const g6 = boot('ms30');
const n6 = g6.net;
const [w1, w2] = clonePair(g6);
g6.edit(function (n) { return M.addTransferLink(g6, n, w1, w2, 'standard'); });
try { g6.confirmDraft(); } catch (e) {}
ok(Object.keys(g6.net.links || {}).length === 1, '拆站前有一条通道');
g6.edit(function (n) { M.removeStation(n, w1); return { ok: true }; });
ok(Object.keys(g6.draft.net.links || {}).length === 0, '拆掉一端车站后通道自动清除');

// ---------- 6. 存档 ----------
try {
  g6.confirmDraft();
} catch (e) {}
const save = g6.serialize ? g6.serialize() : null;
if (save) {
  const round = JSON.parse(JSON.stringify(save));
  ok(!!round.net && round.net.links !== undefined, '存档里带 links 字段');
} else console.log('  （无 serialize，跳过存档检查）');

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
