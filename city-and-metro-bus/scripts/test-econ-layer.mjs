// 区域经济图层端到端测试（v3.67）：统计口径与缓存，全程在 Node 里跑（不碰 DOM）
//   ① 各区县人口 / GDP 之和 = 全城总量（GDP 按岗位占比分摊，误差 < 1e-6）
//   ② 片区人口之和 = 全城人口
//   ③ 有区县级标注的地图（ms/hx）用区县，没有的地图（ny）退化为 borough 级，均能统计
//   ④ 文本格式（亿元 / 万人）正确
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const context = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval, clearInterval,
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {}, removeEventListener() {}, requestAnimationFrame: (f) => setTimeout(f, 0), cancelAnimationFrame() {},
};
context.window = context;
vm.createContext(context);
const root = new URL('../', import.meta.url);
const SKIP = new Set(['js/sound.js', 'js/soundscape.js', 'js/tools.js', 'js/ui.js', 'js/screens.js', 'js/sketch.js',
  'js/pages.js', 'js/corp.js', 'js/fleet.js', 'js/impact.js', 'js/voices.js', 'js/opsapp.js', 'js/stats.js',
  'js/netreplay.js', 'js/v22-ui.js', 'js/netmap.js', 'js/netlayout.js', 'js/render.js']);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  if (SKIP.has(src)) continue;
  vm.runInContext(await readFile(new URL(src, root), 'utf8'), context, { filename: src });
  if (src === 'js/save.js') break;
}
for (const src of ['js/macro.js', 'js/econlayer.js']) vm.runInContext(await readFile(new URL(src, root), 'utf8'), context, { filename: src });
const C = context.CM;
assert.ok(C.EconLayer && C.EconLayer.stats, '区域经济图层模块已加载');

for (const id of ['ms', 'ms27', 'ms30', 'hx', 'hx27', 'ny', 'nj', 'msnj']) {
  C.useMap(id);
  const g = C.Game.create({ mode: 'free', seed: 20270101 });
  C.game = g;
  const s = C.EconLayer.stats(g);
  assert.ok(s && s.districts.length > 0, id + ' 统计非空');
  // 四色原理邻接检查：任意相邻两区县不同色
  const nd = s.districts.length, W = g.city.W, H = g.city.H, cellD = s.cellD;
  const maxColor = Math.max(...s.districts.map(d => d.colorIdx ?? 0));
  assert.ok(maxColor <= 3, id + ' 四色着色仅使用 <= 4 种颜色（maxIdx=' + maxColor + '）');
  let clash = 0;
  for (let gy = 0, c = 0; gy < H; gy++) {
    for (let gx = 0; gx < W; gx++, c++) {
      const a = cellD[c]; if (a >= nd) continue;
      if (gx + 1 < W) { const b = cellD[c + 1]; if (b < nd && b !== a && s.districts[a].colorIdx === s.districts[b].colorIdx) clash++; }
      if (gy + 1 < H) { const b = cellD[c + W]; if (b < nd && b !== a && s.districts[a].colorIdx === s.districts[b].colorIdx) clash++; }
    }
  }
  assert.strictEqual(clash, 0, id + ' 任意相邻区县无同色冲突');
  if (id === 'msnj') {
    const names = new Set(s.districts.map(d => d.name));
    for (const req of ['鼓楼', '玄武', '秦淮', '建邺', '雨花台', '栖霞', '江宁', '浦口', '六合', '溧水', '高淳', '句容', '花山', '雨山', '博望', '当涂', '含山', '和县', '郑蒲港']) {
      assert.ok(names.has(req), 'msnj 包含区县：' + req);
    }
    assert.ok(!names.has('乌溪') && !names.has('新市'), 'msnj 不再误将马鞍山乡镇作为大区');
  }
  const dp = s.districts.reduce((a, d) => a + d.pop, 0), dg = s.districts.reduce((a, d) => a + d.gdp, 0);
  const lp = s.list.reduce((a, r) => a + r.pop, 0);
  assert.ok(Math.abs(dp - s.total.pop) / Math.max(1, s.total.pop) < 1e-6, id + ' 区县人口之和 = 全城');
  assert.ok(Math.abs(dg - s.total.gdp) / Math.max(1, s.total.gdp) < 1e-6, id + ' 区县 GDP 之和 = 全城');
  assert.ok(Math.abs(lp - s.total.pop) / Math.max(1, s.total.pop) < 1e-6, id + ' 片区人口之和 = 全城');
  assert.ok(s.total.gdp > 0, id + ' 全城 GDP 为正');
  if (C.applyMoneyEra) C.applyMoneyEra(g.clock.y, g.clock.m);
  const mo = C.CFG.money || { unit: '元', yi: '亿元' };
  const txt = C.EconLayer.gdpText(s.total.gdp), ptxt = C.EconLayer.popText(s.total.pop), atxt = C.EconLayer.perCapitaText(s.total.gdp, s.total.pop);
  assert.ok(/万人$/.test(ptxt), id + ' 人口格式：' + ptxt);
  // GDP 与人均随本城货币：必须带上当前货币名（元/美元/英镑/日元…），不能一律「万元」
  assert.ok(txt.indexOf(mo.yi) >= 0 || txt.indexOf(mo.unit) >= 0 || txt.indexOf(mo.wan) >= 0, id + ' GDP 用本城货币：' + txt + '（' + mo.unit + '）');
  assert.ok(atxt.indexOf('人均 ') === 0 && (atxt.indexOf(mo.unit) >= 0 || atxt.indexOf(mo.wan) >= 0 || atxt.indexOf(mo.yi) >= 0), id + ' 人均用本城货币：' + atxt);
  for (const d of s.districts) if (d.pop > 0) assert.ok(C.EconLayer.perCapitaText(d.gdp, d.pop).indexOf('人均 ') === 0, id + '/' + d.name + ' 人均 GDP 格式');
  console.log('  ' + id + ' ok：' + s.districts.length + ' 区 / ' + s.list.length + ' 片区，GDP ' + txt + '，人口 ' + ptxt + '，' + atxt);
}
console.log('\n区域经济图层统计测试通过');
