// 双城免刷新切换（v4.08）全链路验证：
// 覆盖 广州–佛山(gf)、马鞍山–和县(mshx)、南京–马鞍山(msnj) 三张双城地图：
// 1. 均采用 CM.Guangfo 单图双账（无 twin 切图重载，无冗余 gffs / mshx_hx / msnj_ms）
// 2. 自动生成两城市界虚线（boundary），两城片区质心与 cityAt 领土划分准确
// 3. autoSwitch(ui, dt)：拖动镜头越过市界时，仅自动切换城市财政账户，不调用 loadGame、不调用 flyTo、不弹打扰提示
// 4. 手动 switchTo：切换城市财政并平滑飞镜；跨市建线成本分摊与存档 active 字段保留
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
const C = c.CM, G = C.Guangfo;
let fail = 0;
const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };

const loadGeoFor = async (id, file) => {
  const prev = C.GEOS[id];
  await load(file);
  const full = C.GEOS[id];
  if (prev) C.GEOS[id] = prev;
  const stub = C.MAPS[id].geo;
  for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) stub[k] = full[k];
};

ok(!!G && typeof G.autoSwitch === 'function' && typeof G.boundary === 'function', 'CM.Guangfo 免刷新双账与市界引擎已加载');
ok(!C.MAPS.gffs && !C.MAPS.mshx_hx && !C.MAPS.msnj_ms, '冗余搭档子地图 gffs / mshx_hx / msnj_ms 已移除');

await loadGeoFor('gf', 'js/geo_gf.js');
await loadGeoFor('ms', 'js/geo_ms.js');
for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) C.MAPS.mshx.geo[k] = C.MAPS.ms.geo[k];
await loadGeoFor('msnj', 'js/geo_msnj.js');
await loadGeoFor('wu', 'js/geo_wu.js');
for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) C.MAPS.wutl.geo[k] = C.MAPS.wu.geo[k];

for (const id of ['gf', 'mshx', 'msnj', 'wutl']) {
  console.log('\n--- 验证免刷新双城：' + id + ' ---');
  const mp = C.MAPS[id];
  ok(!!mp && !mp.twin && !!G.info(mp), id + ' 声明了免刷新单图双账（无 twin 重载）');
  C.useMap(id);
  const g = C.Game.create({ mode: 'challenge', seed: 20000101 });
  const dc = G.info(mp);
  const [c0, c1] = dc.ids;
  ok(g.econ.cityAccounts && dc.ids.every(x => g.econ.cityAccounts.cash[x] != null), id + ' 两城各自有独立资金账户');
  if (dc.ids.length > 2) {
    // 三城：市界按 DATA.cityBoundary 给出的城市对逐对绘制（宁马 / 宁滁 / 滁马）
    const pairs = (mp.data && mp.data.cityBoundary) || [];
    let segs = 0;
    for (const pr of pairs) segs += (C.DualCity.boundary(g.city, pr[0], pr[1], 'pair') || []).length;
    ok(pairs.length >= 2 && segs > 20, id + ' 市界虚线按城对绘制（' + pairs.length + ' 对 / ' + segs + ' 段）');
  } else {
    const bounds = G.boundary(g.city);
    if (id === 'gf') {
      ok(Array.isArray(bounds) && bounds.length === 0, 'gf 已按用户要求取消市界虚线（bounds=0）');
    } else {
      ok(Array.isArray(bounds) && bounds.length > 20, id + ' 自动生成市界虚线（' + (bounds ? bounds.length : 0) + ' 段）');
    }
  }
  const cen0 = G.centerOf(g, c0), cen1 = G.centerOf(g, c1);
  ok(!!cen0 && !!cen1 && Math.hypot(cen0.x - cen1.x, cen0.y - cen1.y) > 5, id + ' 两城质心分离：' + Math.round(cen0.x) + ',' + Math.round(cen0.y) + ' / ' + Math.round(cen1.x) + ',' + Math.round(cen1.y));
  ok(G.activeCity(g) === c0, id + ' 开局默认主政第一座城市（' + c0 + '）');

  // 找两城各 1 个有效非 passOnly 格验证 autoSwitch
  const pickCell = targetId => {
    const W = g.city.W, H = g.city.H;
    for (let y = 8; y < H - 8; y += 4) for (let x = 8; x < W - 8; x += 4) {
      const rg = g.city.regionAt(x + 0.5, y + 0.5);
      if (!rg || rg.foreign || rg.mapBackground || rg.empty || rg.passOnly) continue;
      const acc = dc.ids.includes(rg.account) ? rg.account : c0;
      if (acc === targetId) return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  };
  const p0 = pickCell(c0), p1 = pickCell(c1);
  ok(!!p0 && !!p1 && G.cityAt(g.city, p0.x, p0.y) === c0 && G.cityAt(g.city, p1.x, p1.y) === c1, id + ' cityAt 准确区分两城领土');

  // 模拟拖镜头越界到第二座城市：仅自动切财政，不调 loadGame、不飞镜、弹原版 info 提示
  let loadCalls = 0, flyCalls = 0, toastCalls = 0, hudCalls = 0, lastToast = null;
  const oldLoad = C.loadGame, oldR = C.R;
  C.loadGame = () => { loadCalls++; };
  const cam = { cx: p1.x, cy: p1.y, zoom: 16, fly: null };
  C.R = { cam, flyTo: () => { flyCalls++; } };
  const ui = {
    g: () => g, R: C.R, tools: { drag: false, pinch: false },
    screen: { classList: { contains: () => true } },
    toast: (text, kind) => { toastCalls++; lastToast = { text, kind }; },
    refreshCityChip: () => {},
    refreshHud: () => { hudCalls++; },
    markUnsaved: () => {},
    rerenderPage: () => {},
  };
  G.autoSwitch(ui, 0.30);
  ok(G.activeCity(g) === c1, id + ' 镜头越界至 ' + c1 + ' 后自动切换财政账户');
  ok(loadCalls === 0 && flyCalls === 0 && toastCalls === 1 && hudCalls >= 1, id + ' 自动切换过程零重载、不飞镜、弹出 1 次提醒且已刷新顶栏资金');
  ok(!!lastToast && lastToast.kind === 'info' && lastToast.text === ('切换' + dc.names[c1] + '财政'), id + ' 自动切换提醒文案与样式正确（' + (lastToast && lastToast.text) + '）');

  // 镜头移回第一座城市：同样自动切回并弹窗提醒
  cam.cx = p0.x; cam.cy = p0.y;
  G.autoSwitch(ui, 0.30);
  ok(G.activeCity(g) === c0 && loadCalls === 0 && flyCalls === 0 && toastCalls === 2, id + ' 镜头移回 ' + c0 + ' 后自动切回财政并提醒（零重载）');

  // 手动按 Q / 点按钮：切账户并飞镜 + 提示
  ok(G.switchTo(g, ui, c1) === true && G.activeCity(g) === c1 && flyCalls === 1 && toastCalls === 3, id + ' 手动切换飞镜并提示');
  C.loadGame = oldLoad; C.R = oldR;

  // 验证双城建设草案分城花费拆分
  const mockNet = C.Metro.clone(g.net);
  const st0 = C.Metro.addStation(mockNet, p0.x, p0.y, { size: 'M', type: 'underground', sys: 'metro' }, g.city);
  const st1 = C.Metro.addStation(mockNet, p1.x, p1.y, { size: 'M', type: 'underground', sys: 'metro' }, g.city);
  const mockEv = {
    changed: true,
    total: 30000,
    items: [
      { kind: 'build', ref: st0, amount: 18000, label: '城市A车站' },
      { kind: 'build', ref: st1, amount: 12000, label: '城市B车站' },
    ],
  };
  g.econ.cityAccounts.cash[c0] = 50000; g.econ.cityAccounts.capital[c0] = 0;
  g.econ.cityAccounts.cash[c1] = 5000; g.econ.cityAccounts.capital[c1] = 0;
  g.econ.funds = 5000; g.econ.capex = 0;
  const split = G.draftSplit(g, mockEv, mockNet);
  const s0 = split && split.find(r => r.id === c0);
  const s1 = split && split.find(r => r.id === c1);
  ok(!!s0 && !!s1 && Math.abs(s0.cost - 18000) < 0.1 && Math.abs(s1.cost - 12000) < 0.1, id + ' draftSplit 准确拆分两城草案花费（18000 / 12000）');
  ok(s0.ok === true && s1.ok === false, id + ' draftSplit 正确标注资金充足/不足状态');
  const splitTxt = G.draftSplitText(g, mockEv, mockNet);
  ok(splitTxt.includes(dc.names[c0]) && splitTxt.includes(dc.names[c1]), id + ' draftSplitText 包含两城名称与花费：' + splitTxt);

  const save = g.serialize ? g.serialize() : null;
  ok(save && save.econ && save.econ.cityAccounts && save.econ.cityAccounts.active === c1, id + ' 存档正确记录当前城市（' + c1 + '）');
}

ok(C.Keys.ACTIONS.some(a => a.id === 'city.switch'), '键位表里有 city.switch');
ok(C.Keys.hint('city.switch') != null, '快捷键提示可渲染：' + C.Keys.hint('city.switch'));

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
