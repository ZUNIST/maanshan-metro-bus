// 宁马滁建设分账回归（v5.71）：
// 1. 市界虚线绘制调用恢复（render.js 调 CM.Guangfo.draw）
// 2. 跨市线路：整条线路的轨道/车站/改造费用统一按线路在各城辖区的长度比例分摊
// 3. 同城线路：全部记在所在城市账户，不会因界线碎片/默认账户被分账到其他城市
// 4. 片区 account 缺失的邻市/边缘格按最近辖区归属，不再一律落到主城南京
import fs from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const mem = new Map();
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
// 补充宁马滁预览所需底图数据
for (const [id, file] of [['ms', 'js/geo_ms.js'], ['msnj', 'js/geo_msnj.js']]) {
  await load(file);
  const full = c.CM.GEOS[id];
  const stub = c.CM.MAPS[id] && c.CM.MAPS[id].geo;
  if (stub && full) for (const k of ['water', 'roads', 'streets', 'rail', 'parks', 'reserves', 'woods', 'admin']) stub[k] = full[k];
}

const C = c.CM, M = C.Metro;
C.useMap('msnj');
const g = C.Game.create({ mode: 'free', seed: 20000101 });

// 边界绘制调用已恢复
const rendSrc = await fs.readFile(new URL('js/render.js', root), 'utf8');
assert.ok(/CM\.Guangfo && CM\.Guangfo\.draw\) CM\.Guangfo\.draw\(this, ctx/.test(rendSrc), 'render.js 恢复调用 CM.Guangfo.draw 绘制双城/多城辖区边界');
assert.ok(C.Guangfo && typeof C.Guangfo.draw === 'function', 'CM.Guangfo.draw 可用');
const pairs = C.DATA.cityBoundary || [];
let bseg = 0;
for (const pr of pairs) bseg += C.DualCity.boundary(g.city, pr[0], pr[1], 'pair').length;
assert.ok(pairs.length === 3 && bseg > 1000, '宁马滁三对市界线段可生成：' + bseg);

// 同城线路（南京主城附近，两端均在南京辖区）：整条线记南京，不出现在其他城市分摊文案里
function stationAt(net, x, y) {
  return M.addStation(net, x, y, { size: 'M', type: 'underground', sys: 'metro' }, g.city);
}
function makeEvent(net, lid, sid, s1, s2, total) {
  return {
    changed: true, total, items: [
      { kind: 'construction', ref: s1, amount: total * 0.3, label: '起点站' },
      { kind: 'construction', ref: s2, amount: total * 0.3, label: '终点站' },
      { kind: 'construction', ref: sid, amount: total * 0.4, label: '区间轨道' },
    ],
  };
}
// 南京辖区点：新街口—河西附近
const njNet = M.clone(g.net);
const njLine = M.newLine(njNet, null, 'metro');
const njA = stationAt(njNet, 382, 302), njB = stationAt(njNet, 370, 308);
const njSeg = M.addSegment(njNet, njLine, njA, njB, [], 'underground').id;
const njEv = makeEvent(njNet, njLine, njSeg, njA, njB, 10000);
const njSplit = C.Guangfo.draftSplit(g, njEv, njNet);
const njCost = Object.fromEntries(njSplit.map(r => [r.id, Math.round(r.cost)]));
assert.equal(njCost.nj, 10000, '南京同城线路 100% 记南京账户');
assert.equal(njCost.ms, 0, '南京同城线路不记马鞍山');
assert.equal(njCost.cz, 0, '南京同城线路不记滁州');
const njText = C.Guangfo.draftSplitText(g, njEv, njNet);
assert.ok(njText.includes('南京') && !njText.includes('马鞍山') && !njText.includes('滁州'), '同城分城承担文案只列出实际承担城市：' + njText);

// 跨市线路（南京—马鞍山）：独立按线路几何在 each 城辖区的长度计算期望比例，轨道/车站统一按该比例分摊
const crossNet = M.clone(g.net);
const crossLine = M.newLine(crossNet, null, 'metro');
const cA = stationAt(crossNet, 382, 302), cB = stationAt(crossNet, 240, 394);
const cSeg = M.addSegment(crossNet, crossLine, cA, cB, [], 'underground').id;
const pts = M.segGeom(crossNet, crossNet.segments[cSeg], g.city).pts;
const len = { nj: 0, ms: 0, cz: 0 };
for (let k = 1; k < pts.length; k++) {
  const p0 = pts[k - 1], p1 = pts[k];
  const who = C.MultiCity.cityAt(g.city, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
  len[who] += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
}
const totLen = len.nj + len.ms + len.cz;
assert.ok(len.nj > 0 && len.ms > 0, '跨市测试线路确实穿越南京与马鞍山：' + JSON.stringify(len));
const expected = { nj: len.nj / totLen, ms: len.ms / totLen, cz: len.cz / totLen };
const crossEv = makeEvent(crossNet, crossLine, cSeg, cA, cB, 20000);
const acc = C.Guangfo.building(g, crossEv, crossNet);
for (const id of ['nj', 'ms', 'cz']) {
  let got = 0; for (const k in acc[id]) got += acc[id][k];
  const want = 20000 * expected[id];
  assert.ok(Math.abs(got - want) < 1, id + ' 跨市线路按线路辖区长度比例分摊：' + got.toFixed(1) + ' / ' + want.toFixed(1));
  // 每个工程项（两座车站 + 轨道）都使用同一线路比例，不再按单项各自位置 100% 记单城
  for (const it of crossEv.items) {
    const row = C.Guangfo.building(g, { changed: true, total: it.amount, items: [it] }, crossNet);
    let part = 0; for (const k in row[id]) part += row[id][k];
    assert.ok(Math.abs(part - it.amount * expected[id]) < 0.01, '跨市线路各工程项统一按线路长度比例分账');
  }
}
const crossSplit = C.Guangfo.draftSplit(g, crossEv, crossNet);
const live = crossSplit.filter(r => r.cost > 0.5).map(r => r.id).sort();
assert.equal(live.join(','), 'ms,nj', '跨市线路分城承担只出现实际有里程的城市');

// 无 account 片区按最近辖区归属（不再一律默认南京）
const W = g.city.W, H = g.city.H;
let checked = 0, nonNj = 0;
for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
  const rg = g.city.regionAt(x + 0.5, y + 0.5);
  if (!rg || rg.account) continue;
  checked++;
  const who = C.MultiCity.cityAt(g.city, x + 0.5, y + 0.5);
  assert.ok(['nj', 'ms', 'cz'].includes(who), '无 account 格也归属三城之一');
  if (who !== 'nj') nonNj++;
}
assert.ok(checked > 50 && nonNj > 0, '邻市/边缘无 account 格按最近辖区归属，不再全部落到南京：' + nonNj + '/' + checked);

console.log('PASS test-msnj-line-share: 市界绘制恢复 / 同城单账 / 跨市按线路辖区长度比例统一分账 / 无 account 邻格按最近辖区归属');
