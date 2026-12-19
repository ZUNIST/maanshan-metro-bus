// 京阪神：公司归属图层的线路级筛选（v5.31）回归。
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const scope = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }), style: {}, appendChild() {}, classList: { add() {}, remove() {} } }),
    documentElement: { lang: '', dataset: {}, style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
    head: { appendChild() {} }, body: { appendChild() {}, classList: { add() {}, remove() {} } },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null } };
class MO { observe() {} disconnect() {} takeRecords() {} }
scope.MutationObserver = MO;
scope.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
scope.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
scope.document.createTreeWalker = () => ({ nextNode: () => null });
scope.window = scope; vm.createContext(scope);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(src, root), 'utf8'), scope, { filename: src });
  if (src === 'js/save.js') break;
}
// 线路过滤在 render.js；它排在 save.js 之后，这里单独补加载
vm.runInContext(await readFile(new URL('js/render.js', root), 'utf8'), scope, { filename: 'js/render.js' });
const { CM } = scope;
CM.useMap('os');
const g = CM.Game.create({ mode: 'free', seed: 20100401 });
const lines = Object.values(g.net.lines);
assert.equal(lines.length, 98, '98 条线');
const byName = n => lines.find(l => l.name === n);
assert.ok(byName('阪急京都线'), '私铁前缀生效');
assert.equal(CM.Metro.sysOf(byName('阪急京都线')), 'metro');
assert.equal(CM.Metro.sysOf(byName('阪堺线')), 'tram');

const R = Object.create(CM.Renderer.prototype);
R.coOff = new Set(); R.lineSel = new Set();
const a = byName('阪急京都线'), b = byName('近铁奈良线');
assert.equal(R.lineHidden(a), false);
R.lineSel.add(a.id);
assert.equal(R.lineHidden(a), false, '选中的线路可见');
assert.equal(R.lineHidden(b), true, '未选线路隐藏');
assert.match(R.coSig(), /\|L/, '线路筛选进缓存签名');
R.lineSel.clear();
R.coOff.add(CM.Companies.lineCo(b));
assert.equal(R.lineHidden(b), true, '公司隐藏仍生效');
console.log('ok：线路级筛选（多选 / 缓存签名 / 与公司显隐叠加）+ 前缀 + 制式 全部通过');
