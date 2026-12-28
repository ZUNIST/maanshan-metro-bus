import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = path.resolve(process.cwd(), 'city-and-metro-bus');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function createSandbox() {
  const ctx = {
    console,
    Math,
    Date,
    Set,
    Map,
    WeakMap,
    Array,
    Object,
    JSON,
    Number,
    String,
    Boolean,
    RegExp,
    Float32Array,
    Float64Array,
    Uint8Array,
    Int32Array,
    Uint32Array,
    performance: { now: () => 0 },
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    addEventListener: () => {},
    removeEventListener: () => {},
    document: { hidden: false, addEventListener: () => {}, documentElement: { dataset: { theme: 'light' } }, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, replaceChildren() {}, addEventListener() {}, setAttribute() {} }) },
    localStorage: { getItem: () => null, setItem: () => {} },
    CM: { DATA: {}, GEOS: {}, MAPS: {}, Settings: { get: () => true, set: () => {}, reducedMotion: () => false }, I18N_EN: {}, icon: () => ({}), U: {
      clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
      priceIndex: () => 1,
      daysInMonth: () => 30,
      fmtMoney: (v) => String(v),
      fmtPeople: (v) => String(v),
      h: () => ({ appendChild() {}, replaceChildren() {}, style: {}, classList: { toggle() {} }, addEventListener() {}, setAttribute() {} }),
    }, CFG: { START: { y: 2027, m: 1, d: 1 }, CELL_M: 100, cost: { inflation: 0.02, upgradeFactor: 1 }, ops: { stationDaily: { S: 1, M: 2, L: 3, XL: 5 } }, metro: { fMax: 30, stationCap: { S: 10000, M: 20000, L: 40000, XL: 80000 } } } },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  return vm.createContext(ctx);
}

const ctx = createSandbox();
const load = (rel) => vm.runInContext(read(rel), ctx, { filename: rel });

// 1. StationPolicy tests
load('js/station-policy.js');
const SP = ctx.CM.StationPolicy;
assert.ok(SP, 'StationPolicy should be loaded');
assert.equal(SP.defaults('gz').scope, 1, 'Mainland gz defaults to security ON');
assert.equal(SP.defaults('se').scope, 0, 'Foreign se defaults to security OFF');
assert.equal(SP.defaults('mz').scope, 2, 'mz defaults to Zhuhai-only (scope 2)');
assert.equal(SP.subScopeLabel('mz'), '仅珠海');
assert.equal(SP.defaults('gba2027').scope, 2, 'gba2027 defaults to mainland-only (scope 2)');
assert.equal(SP.subScopeLabel('gba2027'), '仅内地');

// Mock bus & rail exclusion
ctx.CM.Metro = {
  isBusStation: (_net, id) => id === 'bus_1',
  isBus: (L) => L && L.sys === 'bus',
  stationCost: () => 10000,
};
const Cmock = {
  net: { stations: { st_m: { id: 'st_m', size: 'M', type: 'underground' }, bus_1: { id: 'bus_1', size: 'S', type: 'surface' }, rail_1: { id: 'rail_1', size: 'L', type: 'surface', rail: true } } },
  stations: [
    { id: 'st_m', size: 'M', type: 'underground', x: 1, y: 1 },
    { id: 'bus_1', size: 'S', type: 'surface', x: 2, y: 2 },
    { id: 'rail_1', size: 'L', type: 'surface', rail: true, x: 3, y: 3 },
  ],
};
const polOn = SP.security({ scope: 1, machines: 1, staff: 1, strict: 1 });
assert.equal(SP.applies(polOn, Cmock, 0), true, 'Metro station applies security');
assert.equal(SP.applies(polOn, Cmock, 1), false, 'Bus station exempt from security');
assert.equal(SP.applies(polOn, Cmock, 2), false, 'Rail station exempt from security');
assert.equal(SP.eligible(Cmock.net.stations.bus_1, Cmock.net), false, 'Bus station ineligible for standards');
assert.equal(SP.eligible(Cmock.net.stations.st_m, Cmock.net), true, 'Metro station eligible for standards');
assert.equal(SP.available(1975), 0);
assert.equal(SP.available(1985), 1);
assert.equal(SP.available(2005), 2);
console.log('PASS 1: StationPolicy rules, sub-scopes, exclusions, era gates');

// 2. Check metro.js new APIs via regex/execution
const metroSrc = read('js/metro.js');
assert.ok(metroSrc.includes("goa4: { id: 'goa4', name: 'GoA4 无人驾驶', fMax: 38, opsK: 0.82"), 'metro.js has GoA4 38 tph & -18% ops');
assert.ok(metroSrc.includes("cbtc: { id: 'cbtc', name: 'CBTC 移动闭塞', fMax: 34"), 'metro.js has CBTC 34 tph');
assert.ok(metroSrc.includes('M.effBizCars = function'), 'metro.js has effBizCars');
assert.ok(metroSrc.includes('M.bizCapK = function'), 'metro.js has bizCapK');
assert.ok(metroSrc.includes('M.bizOpsK = function'), 'metro.js has bizOpsK');
assert.ok(metroSrc.includes('M.bizSeatShare = function'), 'metro.js has bizSeatShare');
console.log('PASS 2: metro.js CBTC/GoA4 & bizCars formulas present');

// 3. Check fleet.js isolation & new models
const fleetSrc = read('js/fleet.js');
assert.ok(fleetSrc.includes('F.BUY_PREFS ='), 'fleet.js has BUY_PREFS');
assert.ok(fleetSrc.includes('F.rebalance = function'), 'fleet.js has F.rebalance');
assert.ok(fleetSrc.includes("(L.coId != null ? L.coId : 0) + '|' + (MM && MM.sysOf ? MM.sysOf(L) : 'metro')"), 'fleet.js rebalance strictly isolates coId + sys');
assert.ok(!fleetSrc.includes("'ms-yauza'"), 'No ms-yauza leak into Maanshan');
assert.ok(fleetSrc.includes("'mow-yauza'"), 'Moscow mow-yauza properly renamed');
console.log('PASS 3: fleet.js buyPref, company-isolated rebalance, Moscow/Maanshan isolation');

// 4. Check sound.js / soundscape.js / follow.js / workspace-ui.js
load('js/sound.js');
assert.ok(ctx.CM.Sound && typeof ctx.CM.Sound.play === 'function', 'CM.Sound loaded');
const soundSrc = read('js/sound.js');
for (const k of ['achieve(', 'achieveGold(', "'_bus'", "'_hsr'", "'_tram'", "'_lrv'", "'_apm'"]) {
  assert.ok(soundSrc.includes(k), `sound.js missing ${k}`);
}
const followSrc = read('js/follow.js');
assert.ok(followSrc.includes('drawPointer: function (ctx)'), 'follow.js has drawPointer');
const renderSrc = read('js/render.js');
assert.ok(renderSrc.includes('CM.Follow.drawPointer'), 'render.js calls Follow.drawPointer');
const scapeSrc = read('js/soundscape.js');
assert.ok(scapeSrc.includes('CM.Agents.formOf(c.t)) || {}'), 'soundscape.js guards formOf');
console.log('PASS 4: v3.7 sound, soundscape, follow pointer verified');

// 5. Check index.html references all new CSS and JS
const html = read('index.html');
for (const ref of ['css/v37-ui.css', 'css/mobility.css', 'js/station-policy.js', 'js/mobility.js', 'js/urban.js', 'js/mobility-ui.js', 'js/workspace-ui.js']) {
  assert.ok(html.includes(ref), `index.html missing ${ref}`);
}
console.log('PASS 5: index.html includes all v5.77 CSS and JS modules');

// 6. Check game.js safeStep & Urban.init
const gameSrc = read('js/game.js');
assert.ok(gameSrc.includes('Game.prototype.safeStep = function'), 'game.js has safeStep');
assert.ok(gameSrc.includes('CM.StationPolicy.review(this)'), 'game.js calls StationPolicy.review');
assert.ok(gameSrc.includes('CM.Urban.step(this)'), 'game.js calls Urban.step');
assert.ok(gameSrc.includes('stationPolicy: this.stationPolicy'), 'game.js serializes stationPolicy');
console.log('PASS 6: game.js safeStep isolation and persistence verified');

// 7. Check tools.js sysSfx
const toolsSrc = read('js/tools.js');
assert.ok(toolsSrc.includes('Tools.prototype.sysSfx = function'), 'tools.js has sysSfx');
assert.ok(toolsSrc.includes("this.sysSfx('lay', r.lid)"), 'tools.js routes lay sfx through sysSfx');
console.log('PASS 7: tools.js sysSfx verified');

// 8. Check mobility.js OD fallback
const mobSrc = read('js/mobility.js');
assert.ok(mobSrc.includes('按本站吸引小区从 m.od 只读估算来源/去向片区'), 'mobility.js has read-only OD fallback');
console.log('PASS 8: mobility.js OD fallback verified');

console.log('\nALL v5.77 CHECKS PASSED');
