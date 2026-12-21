import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = path.resolve(process.cwd(), 'city-and-metro-bus');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

function makeSandbox() {
  const window = { CM: {}, console };
  window.window = window;
  window.globalThis = window;
  const ctx = vm.createContext({
    window,
    CM: window.CM,
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    performance: { now: () => 0 },
  });
  return { ctx, CM: window.CM };
}

function load(ctx, rel) {
  vm.runInContext(read(rel), ctx, { filename: rel });
}

const { ctx, CM } = makeSandbox();
for (const f of [
  'js/config.js',
  'js/util.js',
  'js/economy.js',
  'js/companies.js',
  'js/private.js',
  'js/rail-concessions.js',
  'js/berlin-rail.js',
  'js/berlin-hooks.js',
]) {
  load(ctx, f);
}

// 1. Minimal stubs for metro helpers needed by equity/state-rail unit tests
CM.Metro = CM.Metro || {};
CM.Metro.costIndex = () => 1;
CM.Metro.lineSegs = (net, lid) => Object.values(net.segments).filter(s => s && s.line === lid);
CM.Metro.segLenM = () => 1000;
CM.Metro.newLine = (net, name, sys, owner) => {
  const id = 'L' + (Object.keys(net.lines).length + 1);
  net.lines[id] = { id, name: name || id, sys: sys || 'metro', owner: owner || 0, coId: owner || 0, color: '#4c6e9e', speed: 120 };
  return id;
};
CM.Metro.addStation = (net, x, y, opts) => {
  const id = 'S' + (Object.keys(net.stations).length + 1);
  net.stations[id] = { id, x, y, name: (opts && opts.name) || id, type: (opts && opts.type) || 'surface', size: (opts && opts.size) || 'M' };
  return id;
};
CM.Metro.addSegment = (net, lid, a, b, pts, type) => {
  const id = 'G' + (Object.keys(net.segments).length + 1);
  net.segments[id] = { id, line: lid, a, b, pts: pts || [], type: type || 'surface' };
  return { id };
};
CM.Metro.compile = (net) => ({ net, stations: [], routes: [], stationLines: [] });
CM.curMap = () => ({ geo: { proj: { lon0: 13.0, lat0: 52.7, kx: 100, ky: 100 }, places: [] } });

function makeGame(mapId = 'ms27', year = 2027, month = 1) {
  const econ = new CM.Economy('challenge', year, month);
  econ.funds = 500000;
  const g = {
    mapId,
    clock: { y: year, m: month, d: 1, minute: 360 },
    city: { cellAt: () => 0, W: 500, H: 500 },
    net: { stations: {}, segments: {}, lines: {}, links: {} },
    companies: [{ id: 0, name: '公营主网', color: '#0079b8', kind: 'public' }],
    coRule: { xfer: 1, fareShare: 0, boardWeight: 0.3, privSubRate: 0.35 },
    econ,
    netVersion: 1,
    _compKey: null,
    logEvent: () => {},
    emit: () => {},
    touch: () => {},
    refreshOperations: () => {},
    ym: () => year * 12 + month - 1,
  };
  CM.Companies.ensure(g);
  return g;
}

// Test 1: State rail materialization & kind check
{
  const g = makeGame('ms27', 2027, 1);
  const chg = CM.RailConcessions.syncHistorical(g, true);
  assert.equal(chg, true, 'ms27 should materialize Chaoma + Ningan');
  const sr = g.companies.find(c => c.kind === 'state_rail');
  assert.ok(sr, 'ms27 should have a state_rail company');
  const srLines = Object.values(g.net.lines).filter(l => l.stateRailId);
  assert.equal(srLines.length, 2, 'ms27 should have 2 materialized state rail lines');
  // Overlay should skip materialized lines
  const ov = CM.RailConcessions.overlay(g.net, g);
  assert.equal(Object.keys(ov.lines).length, Object.keys(g.net.lines).length, 'overlay must not duplicate materialized lines');
}

// Test 2: Berlin 6 S-Bahn materialized + name transition
{
  const g = makeGame('be', 1900, 1);
  const chg = CM.RailConcessions.syncHistorical(g, true);
  assert.equal(chg, true, 'Berlin 1900 should materialize 6 S-Bahn lines');
  const sbLines = Object.values(g.net.lines).filter(l => l.stateRailId && l.stateRailId.startsWith('be-sb-'));
  assert.equal(sbLines.length, 6, 'Berlin should materialize all 6 S-Bahn lines');
  assert.equal(g.companies.find(c => c.srKey === 'be_sbahn').name, '普鲁士国铁（柏林市郊）');
  const ring = sbLines.find(l => l.stateRailId === 'be-sb-0');
  assert.ok(ring, 'Berlin ring line be-sb-0 should exist');
  const ringSegs = Object.values(g.net.segments).filter(s => s && s.line === ring.id);
  const deg = new Map();
  for (const s of ringSegs) {
    deg.set(s.a, (deg.get(s.a) || 0) + 1);
    deg.set(s.b, (deg.get(s.b) || 0) + 1);
  }
  assert.ok(deg.size >= 10 && Array.from(deg.values()).every(d => d === 2), 'Berlin ring line be-sb-0 must be a closed loop');
  g.clock.y = 1920; g.clock.m = 10;
  CM.RailConcessions.syncHistorical(g, false);
  assert.equal(g.companies.find(c => c.srKey === 'be_sbahn').name, '德意志国铁 · 柏林市郊');
}

// Test 3: Subsidy excluded from companyValue, included in dividends (divIn)
{
  const g = makeGame('ms27', 2027, 1);
  CM.RailConcessions.syncHistorical(g, true);
  const sr = g.companies.find(c => c.kind === 'state_rail');
  const v0 = CM.Private.companyValue(g, sr.id);
  // Adding 50000 central + 30000 sub into cash must NOT raise companyValue.total
  sr.fin.cash += 80000;
  sr.fin.centralTotal = 50000;
  sr.fin.subTotal = 30000;
  sr.fin.centralMonth = 4000;
  const v1 = CM.Private.companyValue(g, sr.id);
  assert.equal(v1.total, v0.total, 'companyValue.total must strictly exclude centralTotal/subTotal/centralMonth subsidies');
  assert.equal(v1.excludedSubsidy, 80000, 'excludedSubsidy must reflect cumulative subsidies');
}

// Test 4: Secondary share purchase (no cash injection) vs capitalIncrease / distress (cash injection)
{
  const g = makeGame('ms27', 2027, 1);
  CM.RailConcessions.syncHistorical(g, true);
  const sr = g.companies.find(c => c.kind === 'state_rail');
  const cashBefore = sr.fin.cash;
  const r1 = CM.Private.investEquity(g, sr.id, 10, { injectCash: false });
  assert.equal(r1.ok, true);
  assert.equal(sr.fin.cash, cashBefore, 'Secondary share purchase must NOT inject cash into company');
  assert.equal(sr.equity.govPct, 10);

  const r2 = CM.Private.investEquity(g, sr.id, 16, { injectCash: true });
  assert.equal(r2.ok, true);
  assert.ok(sr.fin.cash > cashBefore, 'Capital increase MUST inject cash into company');
  assert.equal(sr.equity.govPct, 26);
  // > 25% auto-free L2 unlock
  assert.equal(sr.equity.l2Unlocked, true, 'Holding > 25% must auto-unlock L2 for free');
  const caps = CM.Companies.orgCaps(g, sr.id);
  assert.equal(caps.canEdit, true);
  assert.equal(caps.noExtend, true, 'At 26% L2, extend must still be locked');
  assert.equal(caps.noNewLine, true, 'At 26% L2, new line must still be locked');
}

// Test 5: 100% ownership unlocks full rights + absorb into public network
{
  const g = makeGame('ms27', 2027, 1);
  CM.RailConcessions.syncHistorical(g, true);
  const sr = g.companies.find(c => c.kind === 'state_rail');
  const r = CM.Private.investEquity(g, sr.id, 100, { injectCash: false });
  assert.equal(r.ok, true);
  const caps = CM.Companies.orgCaps(g, sr.id);
  assert.equal(caps.fullSub, true);
  assert.equal(caps.noExtend, false, '100% subsidiary must allow extend');
  assert.equal(caps.noNewLine, false, '100% subsidiary must allow new lines');
  const ab = CM.Private.absorbSubsidiary(g, sr.id);
  assert.equal(ab.ok, true);
  const remaining = Object.values(g.net.lines).filter(l => l.owner === 0);
  assert.equal(remaining.length, 2, 'Absorbed lines must move to public owner 0');
}

// Test 6: Legacy save migration
{
  const g = makeGame('ms27', 2027, 1);
  CM.RailConcessions.syncHistorical(g, true);
  g.railConcession = { chaoma: { local: 4, express: 1 } };
  const mig = CM.RailConcessions.migrateLegacySave(g);
  assert.equal(mig, true);
  const sr = g.companies.find(c => c.kind === 'state_rail');
  assert.ok(sr.equity.l1Boost >= 1);
}

// Test 7: L1 boost increases railFreq by +4 at level 2
{
  const g = makeGame('ms27', 2027, 1);
  CM.RailConcessions.syncHistorical(g, true);
  const sr = g.companies.find(c => c.kind === 'state_rail');
  const srLines = Object.values(g.net.lines).filter(l => l.stateRailId);
  const baseFreqs = srLines.map(l => l.railFreq);
  const res = CM.Private.setStateRailBoost(g, sr.id, 2);
  assert.equal(res.ok, true);
  srLines.forEach((l, i) => {
    assert.equal(l.railFreq, baseFreqs[i] + 4, 'L1 boost level 2 must add +4 railFreq');
  });
}

// Test 8: P.settle pays dividend including policy subsidy while companyValue excludes it
{
  const g = makeGame('ms27', 2027, 1);
  CM.RailConcessions.syncHistorical(g, true);
  const sr = g.companies.find(c => c.kind === 'state_rail');
  sr.equity.govPct = 50;
  sr.fin.cash = 100000;
  const vBefore = CM.Private.companyValue(g, sr.id).total;
  g.econ.cur.divIn = 0;
  sr.fin.fare = 200;
  sr.fin.ops = 1000;
  sr.fin.sub = 0;
  sr.fin.centralTotal = 0;
  sr.fin.subTotal = 0;
  // Stub monthly ledger calculation so P.settle sees a positive policy-subsidized bookNet
  const origLedger = CM.Private.ledger;
  CM.Private.ledger = () => ({ [sr.id]: { fare: 200, commerce: 0, devIncome: 0, sub: 2000, outcome: 1000, ap: 0 } });
  const prevCentral = CM.Private.centralSubsidy;
  CM.Private.centralSubsidy = () => 600;
  g.model = { trafficReady: () => false };
  g.econ.cur.divIn = 0;
  const origSettle = CM.Private.settle(g, sr);
  CM.Private.ledger = origLedger;
  CM.Private.centralSubsidy = prevCentral;
  assert.ok(g.econ.cur.divIn > 0, 'P.settle must pay dividend (divIn) including policy subsidy');
  const vAfter = CM.Private.companyValue(g, sr.id).total;
  assert.ok(vAfter <= vBefore, 'Adding policy subsidies must not inflate companyValue');
  assert.ok(sr.fin.divPaid > 0, 'divPaid must be recorded');
}

console.log('ALL EQUITY & STATE RAIL TESTS PASSED (8/8)');
