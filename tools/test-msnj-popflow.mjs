import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'city-and-metro-bus');

// 1. 全部已改文件语法检查
const checkFiles = [
  'js/city.js', 'js/data_msnj.js', 'js/data_msnj2027.js',
  'js/pop-flow.js', 'js/sim.js', 'js/game.js',
  'js/metro.js', 'js/view3d.js', 'js/metro3d.js',
  'js/render.js', 'js/ui.js',
];
for (const f of checkFiles) {
  new Function(fs.readFileSync(path.join(APP, f), 'utf8'));
}
console.log(`PASS: Syntax check OK (${checkFiles.length} files)`);

// 2. 构建无头沙盒加载 msnj2027
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)]
  .map(m => m[1])
  .filter(s => s.startsWith('js/') && !s.includes('three'));

const ctxObj = {
  console, Math, Object, Array, Number, String, Boolean, JSON, Map, Set, WeakMap, WeakSet,
  Float32Array, Float64Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
  Date, RegExp, Error, TypeError, RangeError, Symbol, Promise, parseInt, parseFloat, isNaN, isFinite,
  Math, setTimeout, clearTimeout,
  MutationObserver: class { observe() {} disconnect() {} },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  addEventListener() {}, removeEventListener() {},
  location: { search: '', href: 'http://localhost/', hash: '' },
  document: {
    createElement: () => ({ getContext: () => null, style: {}, addEventListener() {}, appendChild() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} } }),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
    documentElement: { style: { setProperty() {} } },
  },
  performance: { now: () => Date.now() },
  navigator: { userAgent: '' },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
};
ctxObj.window = ctxObj;
ctxObj.self = ctxObj;
ctxObj.globalThis = ctxObj;
const ctx = vm.createContext(ctxObj);

const skipRe = /view3d|groundgl|metro3d|actors3d|render|ui\.js|main\.js|audio|i18n|accessibility|guide|tutorial|onboarding|fest|models3d|sites3d|scenery|gamegpu|flights|eventfx|tools\.js|mobility-ui|station-ui|fleet-ui|private-ui|rail-ui|urban-ui|line-ui|debug|perf|screens|sketch|pages|voices|opsapp|serve-hb|sound|stats/;
for (const s of scripts) {
  if (skipRe.test(s)) continue;
  try { vm.runInContext(fs.readFileSync(path.join(APP, s), 'utf8'), ctx, { filename: s }); } catch (_) {}
}
for (const f of ['js/geo_msnj.js', 'js/data_msnj.js', 'js/data_msnj_urban.js', 'js/data_nj_lines.js', 'js/data_msnj2027.js']) {
  vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
}

const CM = ctxObj.CM;
CM.useMap('msnj2027');
const c = new CM.City();
c.generate(20270101, 2027);

// 3. 25 区县人口校准精度断言 (< 5%)
const ec = CM.EconLayer.stats({ city: c, clock: { y: 2027, m: 1 }, macro: null });
const tgt = CM.DATA.districtPopTargets;
let maxErr = 0;
for (const d of ec.districts) {
  const tv = tgt[d.name];
  if (!tv) throw new Error(`Missing target for ${d.name}`);
  const p = d.pop / 10000;
  const err = Math.abs(p - tv[0]) / tv[0];
  if (err > maxErr) maxErr = err;
  if (err > 0.05) throw new Error(`District ${d.name} err ${(err * 100).toFixed(2)}% > 5% (got ${p.toFixed(1)}万, tgt ${tv[0]}万)`);
}
console.log(`PASS: 25 districts calibrated (total=${(ec.total.pop / 10000).toFixed(1)}万, maxErr=${(maxErr * 100).toFixed(2)}%)`);

// 4. 39 个流动节点全非零 + 6 个月守恒与性能
const fakeG = {
  city: c,
  clock: { y: 2027, m: 1 },
  net: CM.Metro.empty(),
  compiled: { stations: [], routes: [], serviced: [] },
  model: { net: { acc: null } },
};
const pop0 = c.totals().pop;
let maxMs = 0;
for (let m = 1; m <= 6; m++) {
  fakeG.clock.m = m;
  const r = CM.PopFlow.monthly(fakeG);
  if (m === 1) {
    const zeroNodes = r.nodes.filter(n => n.pop <= 0);
    if (zeroNodes.length) {
      console.error('Zero pop nodes:', zeroNodes.map(n => n.id + ':' + n.name));
      throw new Error(`Found ${zeroNodes.length} zero-pop nodes`);
    }
    console.log('PASS: All 39 PopFlow nodes have pop > 0');
    console.log('  Sample cityNet:', r.cityNet, '| Top inflows:', r.nodes.slice().sort((a, b) => b.net - a.net).slice(0, 4).map(n => `${n.name}(+${n.net})`).join(', '));
    console.log('  Top outflows:', r.nodes.slice().sort((a, b) => a.net - b.net).slice(0, 4).map(n => `${n.name}(${n.net})`).join(', '));
    console.log('  Top flows:', r.topFlows.slice(0, 4).map(f => `${f.fromName}->${f.toName}:${f.count}`).join(', '));
  } else {
    if (fakeG.popFlow.lastMs > maxMs) maxMs = fakeG.popFlow.lastMs;
  }
}
const pop1 = c.totals().pop;
const diff = Math.abs(pop1 - pop0);
if (diff > 5) throw new Error(`Population not conserved: ${pop0} -> ${pop1} (diff=${diff})`);
if (maxMs > 35) throw new Error(`PopFlow steady-state too slow: ${maxMs} ms`);
console.log(`PASS: 6-month PopFlow conservation diff=${diff.toFixed(2)}, steady maxMs=${maxMs} ms`);

// 5. 存档序列化与恢复
const snap = CM.PopFlow.snapshot(fakeG);
const g2 = { city: c, clock: { y: 2027, m: 6 }, model: {} };
CM.PopFlow.restore(g2, snap);
if (!g2.popFlow || g2.popFlow.history.length !== 6) throw new Error('PopFlow restore failed');
console.log(`PASS: PopFlow snapshot/restore OK (${JSON.stringify(snap).length} bytes)`);

// 6. 穿山高架冲突与 autoTunnel 一键修复 + segHeight 无报错
const net = CM.Metro.empty();
const lid = CM.Metro.newId(net, 'l');
net.lines[lid] = { id: lid, name: '测试穿山线', color: '#e11d48', freq: 12 };
const a = CM.Metro.addStation(net, 91, 10, { size: 'M', type: 'elevated' }, c);
const b = CM.Metro.addStation(net, 103, 10, { size: 'M', type: 'elevated' }, c);
const seg = CM.Metro.addSegment(net, lid, a, b, [], 'elevated');
const ev1 = CM.Metro.evaluate(net, CM.Metro.empty(), c, 2027);
const hc1 = ev1.conflicts.filter(x => x.type === 'hill');
if (hc1.length < 1) throw new Error('Expected hill conflict for elevated mountain crossing');
const autoFix = (hc1[0].fixes || []).find(f => f.op === 'autoTunnel');
if (!autoFix) throw new Error('Expected autoTunnel fix button');
CM.Metro.applyFix(net, autoFix, c, 2027);
const ev2 = CM.Metro.evaluate(net, CM.Metro.empty(), c, 2027);
const hc2 = ev2.conflicts.filter(x => x.type === 'hill');
if (hc2.length !== 0) throw new Error(`Expected 0 hill conflicts after autoTunnel, got ${hc2.length}`);
const gSeg = CM.Metro.segGeom(net, net.segments[seg.id], c);
const hProf = CM.Metro.segHeight(net, net.segments[seg.id], gSeg);
if (!hProf || hProf.length !== gSeg.pts.length) throw new Error('segHeight profile mismatch');
console.log(`PASS: Mountain crossing conflict + autoTunnel [${net.segments[seg.id].tunnel}] + segHeight OK`);
console.log('ALL TESTS PASSED');
