// 广佛双城（twin）试点验证：双向声明 / 存档带对方状态 / 切换交接 / 日期对齐 / 不会重复切换
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 0,
  MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
for (const m of (await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) { try { await load(m[1]); } catch (e) {} }
const C = c.CM, T = C.Twin;
let fail = 0; const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

ok(!!T, 'CM.Twin 已加载');
ok(!!T.info('gz') && T.info('gz').map === 'fs', '广州图声明了 twin → 佛山');
ok(!!T.info('fs') && T.info('fs').map === 'gz', '佛山图反向声明 → 广州');

// 开局广州，接上 twin
C.useMap('gz');
const g = C.Game.create({ mode: 'challenge', seed: 19900101 });
T.attach(g);
ok(T.on(g) && g.twin.map === 'fs', '广州局接上 twin（对方=fs）');
ok(g.twin.state === null, '开局时对方还没有状态');
const snap = g.serialize();
// 还没切过对方时不能写 twin（save.js 的双城校验会判「邻城数据无效」）
ok(snap.twin === undefined, '未切过对方时存档不写 twin（避免双城校验报错）');

// 切换第一次：应新开一局佛山，并把广州塞进对方的 twin.state
const captured = [];
C.loadGame = function (P) { captured.push(P); };
C.loadGeo = async function () { return true; };
const ui = { g() { return g; }, toast() {} };
const before = { y: g.clock.y, m: g.clock.m, d: g.clock.d };
T.switchTo(ui);
// 等异步创建完成
for (let i = 0; i < 120 && !captured.length; i++) await new Promise(r => setTimeout(r, 500));
ok(captured.length === 1, '切换发起了载入（' + captured.length + ' 次）');
if (captured.length) {
  const P = captured[0];
  ok(P.meta.map === 'fs', '交接目标地图是佛山');
  ok(!!P.twin && P.twin.map === 'gz' && !!P.twin.state, '佛山存档里带着广州的完整状态');
  ok(P.twin.state.net && Object.keys(P.twin.state.net.stations).length >= 0, '对方状态里线路网');
  ok(P.clock.y === before.y && P.clock.m === before.m && P.clock.d === before.d, '两城日期对齐（' + P.clock.y + '-' + P.clock.m + '-' + P.clock.d + '）');
  ok(P.twin.state.meta && P.twin.state.meta.map === 'gz', '邻城状态 meta.map 指回广州（save.js 校验口径）');
  ok(P.twin.state.twin == null, '邻城状态里不再嵌套 twin（避免无限嵌套）');
  ok(!!P.city && !!P.net, '佛山存档自身是完整的一局');
  // 反向：拿着这份佛山存档再切一次，应回到广州并复用它的状态
  const fsGame = C.Game.restore(P);
  T.arrived(fsGame, {});   // 相当于真实流程里载入完成后回到 start()（接上 twin 并清掉切换锁）
  ok(T.on(fsGame) && fsGame.twin.map === 'gz', '佛山局反向接上 twin（对方=gz）');
  captured.length = 0;
  C.useMap('fs');
  const ui2 = { g() { return fsGame; }, toast() {} };
  T.switchTo(ui2);
  for (let i = 0; i < 120 && !captured.length; i++) await new Promise(r => setTimeout(r, 500));
  ok(captured.length === 1, '从佛山切回广州发起了载入');
  if (captured.length) {
    const Q = captured[0];
    ok(Q.meta.map === 'gz', '回到广州图');
    ok(!!Q.twin && Q.twin.map === 'fs' && !!Q.twin.state, '广州存档里带着佛山的完整状态');
    ok(Object.keys(Q.net.stations).length === Object.keys(g.net.stations).length, '广州线网原样带回（' + Object.keys(Q.net.stations).length + ' 站）');
  }
}
console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
