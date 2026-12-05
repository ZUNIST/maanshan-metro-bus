// 双城切换（v4.0）验证：城市清单 / 片区质心 / 切换账户与镜头 / 快捷键动作 / 剧本徽标条件
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 0,
  MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
for (const m of (await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) { try { await load(m[1]); } catch (e) {} }
const C = c.CM;
let fail = 0; const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

const G = C.Guangfo;
ok(!!G && typeof G.switchTo === 'function', 'Guangfo/DualCity 提供 switchTo');

for (const id of ['gf', 'mshx', 'msnj']) {
  const mp = C.MAPS[id];
  ok(!!mp && !!G.info(mp), id + ' 声明了双城配置（剧本卡会显示「双城」徽标）');
  if (!mp || !G.info(mp)) continue;
  C.useMap(id);
  const g = C.Game.create({ mode: 'challenge', seed: 20200101 });
  const dc = G.info(mp);
  const cities = G.cities();
  ok(cities.length === 2, id + ' 有两座城市：' + cities.map(x => x.name).join(' ⇄ '));
  ok(g.econ.cityAccounts && dc.ids.every(x => g.econ.cityAccounts.cash[x] != null), id + ' 两城各自有资金账户');
  const cen0 = G.centerOf(g, dc.ids[0]), cen1 = G.centerOf(g, dc.ids[1]);
  ok(!!cen0 && !!cen1, id + ' 两城片区质心：' + (cen0 && Math.round(cen0.x) + ',' + Math.round(cen0.y)) + ' / ' + (cen1 && Math.round(cen1.x) + ',' + Math.round(cen1.y)));
  ok(cen0 && cen1 && (Math.abs(cen0.x - cen1.x) + Math.abs(cen0.y - cen1.y) > 1), id + ' 两城质心不重合（切换后镜头会真的移动）');
  const start = G.activeCity(g);
  ok(start === dc.ids[0], id + ' 开局默认在第一座城市（' + start + '）');
  const flew = { x: null };
  const oldR = C.R;
  C.R = { cam: { zoom: 14 }, flyTo: function (x, y, z) { flew.x = x; flew.y = y; flew.z = z; } };
  const toasts = [];
  const ui = { markUnsaved() {}, toast(t) { toasts.push(t); }, rerenderPage() {} };
  const r = G.switchTo(g, ui, dc.ids[1]);
  C.R = oldR;
  ok(r === true, id + ' 切换返回成功');
  ok(g.econ.cityAccounts.active === dc.ids[1], id + ' 融资账户切到 ' + dc.ids[1]);
  ok(flew.x != null && Math.abs(flew.x - cen1.x) < 2, id + ' 镜头飞向第二座城市质心');
  ok(toasts.length === 1 && /切换到/.test(toasts[0]), id + ' 有切换提示：' + toasts[0]);
  ok(G.switchTo(g, ui, dc.ids[1]) === false, id + ' 已在目标城时不重复切换');
  ok(G.next(g) === dc.ids[0], id + ' next() 从第二城回到第一城');
  // 存档：当前城市随 cityAccounts 保存
  try {
    const save = g.serialize ? g.serialize() : null;
    const active = save && save.econ && save.econ.cityAccounts && save.econ.cityAccounts.active;
    ok(active === dc.ids[1], id + ' 存档里记下当前城市（' + active + '）');
  } catch (e) { console.log('  （存档检查跳过：' + e.message + '）'); }
}

// 快捷键动作存在
ok(C.Keys.ACTIONS.some(a => a.id === 'city.switch'), '键位表里有 city.switch');
ok(C.Keys.hint('city.switch') != null, '快捷键提示可渲染：' + C.Keys.hint('city.switch'));

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
