// v5.69 回归：新线路自动命名（主城按制式/等级连续空号，不再用全局序号出 30 几号线；次要城市保持城市名+数字）
// 用法：node scripts/test-line-auto-name.mjs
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
class MO { observe() {} disconnect() {} takeRecords() { return []; } }
scope.MutationObserver = MO; scope.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 }; scope.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
scope.document.createTreeWalker = () => ({ nextNode: () => null });
scope.window = scope; vm.createContext(scope);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  try { await vm.runInContext(await readFile(new URL(src, root), 'utf8'), scope, { filename: src }); } catch (e) { }
}
const { CM } = scope, M = CM.Metro;
CM.DATA = { multiCity: { ids: ['nj', 'ms', 'cz'], names: { nj: '南京', ms: '马鞍山', cz: '滁州' }, funds: { nj: 1, ms: 1, cz: 1 }, grants: {} } };
const g = { econ: { cityAccounts: { active: 'nj' } } };
const nm = (L) => Object.assign({ coId: 0, owner: 0 }, L);
const net = { lines: {
  a: nm({ name: '南京地铁1号线', sys: 'metro' }), b: nm({ name: '南京地铁2号线', sys: 'metro' }),
  c: nm({ name: '南京地铁10号线', sys: 'metro' }), d: nm({ name: '南京地铁S1号线', sys: 'metro' }),
  e: nm({ name: '南京地铁S3号线', sys: 'metro' }), f: nm({ name: '南京地铁S9号线', sys: 'metro' }),
  p: nm({ name: '宁马轨道 1 号线', sys: 'metro', coId: 1, owner: 1 }),
  t: nm({ name: '有轨1号线', sys: 'tram' }), q: nm({ name: '快线1路', sys: 'bus' }),
} };
assert.equal(M.autoLineName(net, 'metro', g, null, 'M1'), '3 号线', '普线补连续空号（1/2/10 已用→3）');
assert.equal(M.autoLineName(net, 'metro', g, null, 'M2'), 'S2号线', '快轨用 S 编号（S1/S3/S9 已用→S2）');
assert.equal(M.autoLineName(net, 'metro', g, null, 'M3'), 'S2号线', '市域快线用 S 编号');
assert.equal(M.autoLineName(net, 'tram', g, null, null), '有轨2号线', '有轨电车延续有轨N号线');
assert.equal(M.autoLineName(net, 'bus', g, null, 'B1'), '公交1路', '普通公交公交N路');
assert.equal(M.autoLineName(net, 'bus', g, null, 'B2'), '快线2路', '专用道快线N路（快线1路已用→2）');
assert.equal(M.autoLineName(net, 'bus', g, null, 'B3'), 'BRT1路', 'BRT 用 BRTN路');
assert.equal(M.autoLineName(net, 'bus', g, null, 'B4'), '城际1路', '城际公交用 城际N路');
net.lines.m8 = nm({ name: '8 号线', sys: 'metro' });
assert.equal(M.autoLineName(net, 'metro', g, null, 'M1'), '3 号线', '玩家手动 8 号线不影响空号补位');
net.lines.m3 = nm({ name: 'S2号线', sys: 'metro' });
assert.equal(M.autoLineName(net, 'metro', g, null, 'M2'), 'S4号线', 'S 编号补下一个空号');
// 次要城市保持城市简称 + 数字（宁马滁→马鞍山），含原有有轨/公交样式
const gms = { econ: { cityAccounts: { active: 'ms' } } };
assert.equal(M.autoLineName(net, 'metro', gms, null, 'M1'), '马鞍山1号线', '次要城市地铁保持 城市名N号线');
assert.equal(M.autoLineName(net, 'tram', gms, null, null), '马鞍山有轨1号线', '次要城市电车保持 城市名有轨N号线');
assert.equal(M.autoLineName(net, 'bus', gms, null, 'B3'), '马鞍山1路', '次要城市公交保持 城市名N路');
// 初始网络里有 30+ 个其它名字的线路，也不应影响：仅按同名家族占号
assert.equal(M.autoLineName({ lines: { x: nm({ name: '宁马线' }), y: nm({ name: '宁滁线' }), z: nm({ name: '巢马城际' }) } }, 'metro', g, null, 'M1'), '1 号线', '无普线占号时第一号线为 1 号线');
console.log('PASS line auto name: 主城连续空号 / 快轨S / 有轨 / 公交-快线-BRT-城际 / 次要城市保持城市名+数字');
