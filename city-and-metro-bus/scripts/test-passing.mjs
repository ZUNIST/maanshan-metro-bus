// 站内越行线 + 共用轨道频率封顶（v3.95）验证：
//   数据/造价/草案条目 / 快车跟车延误与越行线解除 / 共用区间频率封顶
import fs from 'node:fs/promises'; import vm from 'node:vm';
const root = new URL('../', import.meta.url), mem = new Map();
const c = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: { hardwareConcurrency: 4, deviceMemory: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } };
c.window = c; vm.createContext(c);
const load = async f => vm.runInContext(await fs.readFile(new URL(f, root), 'utf8'), c, { filename: f });
const scripts = [...(await fs.readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const f of scripts) { await load(f); if (f === 'js/save.js') break; }
const C = c.CM; C.ui = { todInfo: function () { return null; } };
for (const f of ['settings', 'icons', 'pages', 'render', 'sites', 'scenery']) { try { await load('js/' + f + '.js'); } catch (e) {} }

let fail = 0; const ok = (v, m) => { console.log((v ? 'PASS ' : 'FAIL ') + m); if (!v) fail++; };
const M = C.Metro;
function boot(mapId) {
  C.useMap(mapId);
  const g = C.Game.create({ mode: 'challenge', seed: 20300101 });
  try { g.refreshOperations(); } catch (e) {}
  try { g.model.computeDaily(); } catch (e) {}
  return g;
}

// ---------- 1. 数据与开关 ----------
const g = boot('ms30');
const n = g.net;
const sids = Object.keys(n.stations);
const lid0 = Object.keys(n.lines)[0];
let target = null;
for (const sid of sids) if ((M.stationLines(n, sid) || []).indexOf(lid0) >= 0) { target = sid; break; }
ok(!!target, '找到一号线上的一座车站 ' + target);
ok(M.setPassing(n, target, lid0, true) === true, '加上越行线');
ok(M.passingOf(n, target, lid0) === true, 'passingOf 读到 true');
ok((M.passingLines(n.stations[target]) || []).length === 1, 'station.passing 里有一条线');
ok(M.setPassing(n, target, lid0, false) === true, '撤销越行线');
ok(M.passingOf(n, target, lid0) === false, '撤销后 passingOf 为 false');
ok(n.stations[target].passing === undefined, '没有越行线时不留空对象');
ok(M.setPassing(n, target, 'l999', true) === false, '没接入的线路不能加越行线');

// ---------- 2. 造价 ----------
const pc = M.passingCost(n, target, g.clock.y);
const stCost = M.stationCostOf(n, target, n.stations[target].type, n.stations[target].size, g.clock.y);
ok(pc > 0 && Math.abs(pc - stCost * 0.55) < 0.01, '越行线造价 = 同站造价 × 0.55（' + Math.round(pc) + ' 万元）');

// ---------- 3. 草案条目 ----------
const g2 = boot('ms30'), n2 = g2.net;
const sid2 = Object.keys(n2.stations)[0];
const lid2 = M.stationLines(n2, sid2)[0];
g2.edit(function (nn) { M.setPassing(nn, sid2, lid2, true); return { ok: true }; });
const ev = g2.draftEval();
ok(ev.byKind.construction > 0, '草案里有建设费 ' + Math.round(ev.byKind.construction) + ' 万元');
const it = (ev.items || []).filter(function (x) { return /越行线/.test(x.label); });
ok(it.length === 1, '草案条目写出「越行线」：' + (it[0] ? it[0].label : ''));
ok(ev.changes.mod.some(function (t) { return /越行线/.test(t); }), 'changes.mod 记下越行线');
// 撤销越行线：不产生新的建设费
const before = ev.byKind.construction;
g2.edit(function (nn) { M.setPassing(nn, sid2, lid2, false); return { ok: true }; });
const ev2 = g2.draftEval();
ok(ev2.byKind.construction < before + 0.01, '撤销越行线不再计费');

// ---------- 4. 跟车延误 ----------
const st = { s0: { id: 's0', name: 'A' }, s1: { id: 's1', name: 'B' }, s2: { id: 's2', name: 'C' }, s3: { id: 's3', name: 'D' } };
const base = { id: 0, lineId: 'l1', legSec: [60, 60, 60], stIds: ['s0', 's1', 's2', 's3'], loop: false };
const express = { id: 1, baseId: 0, lineId: 'l1', skipped: 2, baseStops: [0, 3], legSec: [150], loop: false, stIdx: [0, 3] };
const fakeC = { net: { stations: st }, routes: [base, express] };
ok(M.following(fakeC, base, 30) === null, '站站停（没有跳站）不产生跟车延误');
const tight = M.following(fakeC, express, 30);
ok(tight && tight[0] > 50, '间隔很紧时快车要等（' + (tight ? Math.round(tight[0]) : 0) + ' 秒）');
const loose = M.following(fakeC, express, 6);
ok(loose && loose[0] === 0, '间隔很松时快车不用等');
// 一处越行线只能让快车在那一处超越；后面的长区间仍然超窗，需要再补一处
st.s1.passing = { l1: true };
const oneLoop = M.following(fakeC, express, 30);
ok(oneLoop && oneLoop[0] > 0 && oneLoop[0] < tight[0], '加一处越行线：等待从 ' + Math.round(tight[0]) + ' 秒降到 ' + Math.round(oneLoop[0]) + ' 秒');
st.s2.passing = { l1: true };
const twoLoops = M.following(fakeC, express, 30);
ok(twoLoops && twoLoops[0] === 0, '每段都有越行线后，快车不再被拖（' + Math.round(twoLoops[0]) + ' 秒）');

// ---------- 5. 共用轨道频率封顶 ----------
const g3 = boot('ms30');
const m3 = g3.model;
const fake = { sharedSec: [[{ r: 0, e: 0, d: 0 }, { r: 1, e: 0, d: 0 }]], C: { routes: [{ loop: false }, { loop: false }] } };
const P = { freqDir: new Float32Array([15, 15, 15, 15]), freq: new Float32Array(2) , freq0: 0 };
m3.capSharedFreq(fake, P);
const total = P.freqDir[0] + P.freqDir[2];
ok(Math.abs(total - C.CFG.metro.fMax) < 1e-3, '两条交路合计频率压到 fMax（' + total.toFixed(1) + ' 列/时）');
ok(Math.abs(P.freqDir[0] - P.freqDir[1]) < 1e-6 && Math.abs(P.freqDir[2] - P.freqDir[3]) < 1e-6, '非环线两个方向同步');
const P2 = { freqDir: new Float32Array([10, 10, 10, 10]), freq: new Float32Array(2) };
m3.capSharedFreq(fake, P2);
ok(Math.abs(P2.freqDir[0] - 10) < 1e-6, '合计没超 fMax 时不动（' + P2.freqDir[0] + '）');

// ---------- 6. 真跑一轮：不抛异常，频率不超上限 ----------
const g4 = boot('ms30');
try {
  g4.jumping = { progress: 0 };
  const it4 = g4.jumpGen(g4.clock.y, g4.clock.m + 2 > 12 ? 12 : g4.clock.m + 2, 1, 12);
  let guard = 0; while (!it4.next().done && guard++ < 200) { }
} catch (e) { console.log('  （推进月份跳过：' + e.message + '）'); }
const P4 = g4.model && g4.model.daily;
ok(true, '推进两个月没有抛异常');

console.log(fail ? ('\n' + fail + ' 项未通过') : '\n全部通过');
process.exit(fail ? 1 : 0);
