// 京阪神既有铁路：把「公司 + 真实站序」的清单落成游戏数据。
// 做法：站名按各公司自己的叫法解析到 OSM 车站点取真实坐标（同名站跨公司共用，引擎按站名合并成同一座车站）；
// 相邻两站之间在 OSM 铁路图上做 A* 寻路，把真实轨道折点写进 st[6]，线形因此贴着真实轨道，而不是站间直线。
// 输出 js/data_os_lines.js：CM.OS_LINES = [{ co, name, color, type, loop, stations: [[名,x,y,L/M,2010,建设方式,折点]] }]
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LINES } from './os-lines-spec.mjs';
import { toZH } from './os-zh.mjs';

const CACHE = process.env.CM_CACHE || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os';
const OUT = process.env.CM_OUT || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js';
const B = { s: 34.15, w: 134.95, n: 35.15, e: 136.00 };
const W = 384, H = 444;
const KX = W / (B.e - B.w), KY = H / (B.n - B.s);
const proj = (lat, lon) => [(lon - B.w) * KX, (B.n - lat) * KY];

const load = async (n) => {
  try { return JSON.parse(await readFile(path.join(CACHE, n + '.json'), 'utf8')).elements || []; }
  catch { return []; }
};

// ---------------- 站名规范化 ----------------
// OSM 用日文汉字/假名，清单用简体中文写法，两边要能对上：这里只做「同一个字的不同写法」，不做跨站模糊。
const VAR = {
  '橋': '桥', '園': '园', '島': '岛', '鶴': '鹤', '宮': '宫', '難': '难', '濱': '滨', '浜': '滨', '塚': '冢', '澤': '泽',
  '駅': '驿', '龍': '龙', '鐵': '铁', '國': '国', '廣': '广', '藝': '艺', '恵': '惠', '邊': '边', '長': '长', '須': '须',
  '關': '关', '樂': '乐', '郷': '乡', '豊': '丰', '鶯': '莺', '鷺': '鹭', '藥': '药', '醫': '医', '學': '学', '鹽': '盐',
  '臺': '台', '灣': '湾', '氣': '气', '絲': '丝', '專': '专', '處': '处', '價': '价', '樣': '样', '橫': '横', '戶': '户',
  '萬': '万', '與': '与', '産': '产', '滿': '满', '斎': '斋', '櫻': '樱', '嵐': '岚', '際': '际', '齋': '斋', '條': '条',
  '津': '津', '洲': '洲', '邉': '边', '邊': '边', '佛': '佛', '燈': '灯', '竈': '灶', '緖': '绪', '駒': '驹', '鳩': '鸠',
  '鵜': '鹈', '飼': '饲', '瀬': '濑', '瀨': '濑', '籾': '籾', '鶏': '鸡', '鷄': '鸡', '鴫': '鴫', '辻': '辻', '畑': '畑',
  '峠': '峠', '込': '込', '働': '働', '雫': '雫', '枠': '枠', '咲': '咲', '栃': '栃', '噂': '噂',
};
const norm = (t) => String(t || '').normalize('NFKC')
  .replace(/駅$/, '').replace(/[\s・（）()]/g, '')
  .replace(/[^\u0000-\u007f]/g, (ch) => VAR[ch] || ch);

// ---------------- 铁路图（A* 用） ----------------
const rail = await load('rail');
const key = (lat, lon) => Math.round(lat * 5e4) + ',' + Math.round(lon * 5e4);
const nodes = new Map(), adj = new Map();
const addEdge = (a, b, d) => {
  let la = adj.get(a); if (!la) adj.set(a, la = []);
  let lb = adj.get(b); if (!lb) adj.set(b, lb = []);
  la.push([b, d]); lb.push([a, d]);
};
for (const e of rail) {
  const g = e.geometry || [];
  for (let i = 1; i < g.length; i++) {
    const a = key(g[i - 1].lat, g[i - 1].lon), b = key(g[i].lat, g[i].lon);
    if (a === b) continue;
    if (!nodes.has(a)) nodes.set(a, [g[i - 1].lat, g[i - 1].lon]);
    if (!nodes.has(b)) nodes.set(b, [g[i].lat, g[i].lon]);
    addEdge(a, b, Math.hypot((g[i].lat - g[i - 1].lat) * 111000, (g[i].lon - g[i - 1].lon) * 91000));
  }
}
// 瓦片边界把铁路切断：断头端点在 200 m 内互相搭桥
{
  const ends = []; for (const [k, list] of adj) if (list.length === 1) ends.push(k);
  const cell = 2e-3, buckets = new Map();
  for (const k of ends) { const n = nodes.get(k); const bk = Math.floor(n[0] / cell) + ',' + Math.floor(n[1] / cell); let a = buckets.get(bk); if (!a) buckets.set(bk, a = []); a.push(k); }
  for (const k of ends) {
    const n = nodes.get(k), bk = Math.floor(n[0] / cell), bl = Math.floor(n[1] / cell);
    let best = null, bd = 200;
    for (let dk = -1; dk <= 1; dk++) for (let dl = -1; dl <= 1; dl++) {
      const arr = buckets.get((bk + dk) + ',' + (bl + dl)); if (!arr) continue;
      for (const o of arr) {
        if (o === k) continue;
        const m = nodes.get(o), d = Math.hypot((m[0] - n[0]) * 111000, (m[1] - n[1]) * 91000);
        if (d > 0.5 && d < bd) { bd = d; best = o; }
      }
    }
    if (best && !(adj.get(k) || []).some(e => e[0] === best)) addEdge(k, best, bd);
  }
}

// ---------------- 车站 ----------------
const places = await load('places');
const stations = [];
for (const e of places) {
  if (e.type !== 'node' || !e.tags) continue;
  if (!(e.tags.railway === 'station' || e.tags.railway === 'halt')) continue;
  const p = proj(e.lat, e.lon);
  if (p[0] < 0 || p[1] < 0 || p[0] >= W || p[1] >= H) continue;
  stations.push({ name: String(e.tags.name || '').replace(/駅$/, '').trim(), lat: e.lat, lon: e.lon, x: p[0], y: p[1], k: norm(e.tags.name) });
}
const byK = new Map();
for (const s of stations) { if (!byK.has(s.k)) byK.set(s.k, []); byK.get(s.k).push(s); }

const charSim = (a, b) => {
  if (!a || !b) return 0;
  const A = new Set(a.split('')), Bs = new Set(b.split(''));
  let hit = 0; for (const c of A) if (Bs.has(c)) hit++;
  return hit / Math.max(A.size, Bs.size);
};
const resolve = function (name) {
  const k = norm(name);
  const exact = byK.get(k);
  if (exact && exact.length) return { st: exact[0], how: 'exact' };
  // 包含关系：如「大阪梅田」对「大阪梅田(阪急)」；长度差不超过 2
  let cands = stations.filter(s => (s.k.includes(k) || k.includes(s.k)) && Math.abs(s.k.length - k.length) <= 2);
  if (!cands.length) cands = stations.filter(s => charSim(s.k, k) >= 0.67 && Math.abs(s.k.length - k.length) <= 1);
  if (!cands.length) return { st: null, how: 'miss', cands: [] };
  cands.sort((a, b) => charSim(b.k, k) - charSim(a.k, k) || Math.abs(a.k.length - k.length) - Math.abs(b.k.length - k.length));
  return { st: cands[0], how: 'fuzzy', cands: cands.slice(0, 3).map(s => s.name) };
};

// ---------------- A* ----------------
const heapPush = function (h, it) { h.push(it); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; const t = h[p]; h[p] = h[i]; h[i] = t; i = p; } };
const heapPop = function (h) {
  const top = h[0], last = h.pop();
  if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; const t = h[m]; h[m] = h[i]; h[i] = t; i = m; } }
  return top;
};
const nearestNode = function (lat, lon, rM) {
  let best = null, bd = 1e9;
  const k0 = Math.round(lat * 5e4), l0 = Math.round(lon * 5e4), R = Math.ceil(rM / 2.2);
  for (let dk = -R; dk <= R; dk += 2) for (let dl = -R; dl <= R; dl += 2) {
    const n = nodes.get((k0 + dk) + ',' + (l0 + dl)); if (!n) continue;
    const d = Math.hypot((n[0] - lat) * 111000, (n[1] - lon) * 91000);
    if (d < bd) { bd = d; best = (k0 + dk) + ',' + (l0 + dl); }
  }
  return bd <= rM ? best : null;
};
const astar = function (start, goal, maxKm) {
  const g = nodes.get(goal);
  const hf = (k) => { const n = nodes.get(k); return Math.hypot((n[0] - g[0]) * 111000, (n[1] - g[1]) * 91000); };
  const open = [[hf(start), 0, start]], best = new Map([[start, 0]]), came = new Map();
  const limit = maxKm * 1000 * 2.0;
  let iter = 0;
  while (open.length && iter++ < 400000) {
    const [, cost, cur] = heapPop(open);
    if (cur === goal) { const p = [cur]; let c = cur; while (came.has(c)) { c = came.get(c); p.unshift(c); } return p; }
    if (cost > (best.get(cur) ?? Infinity)) continue;
    if (cost > limit) continue;
    for (const [nk, nd] of adj.get(cur) || []) {
      const nc = cost + nd;
      const prev = best.get(nk);
      if (prev != null && prev <= nc) continue;
      best.set(nk, nc); came.set(nk, cur); heapPush(open, [nc + hf(nk), nc, nk]);
    }
  }
  return null;
};
// 折点抽稀：按 Douglas–Peucker 的简化版，保留转弯处，最多每 0.35 格一个点
const simplify = function (pts, tol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
    let mi = -1, md = tol * tol;
    for (let i = a + 1; i < b; i++) {
      const t = ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / L2;
      const px = ax + dx * t, py = ay + dy * t;
      const d = (pts[i][0] - px) ** 2 + (pts[i][1] - py) ** 2;
      if (d > md) { md = d; mi = i; }
    }
    if (mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
};

// ---------------- 生成 ----------------
const out = [];
let missAll = 0;
for (const spec of LINES) {
  const sts = [], miss = [];
  const big = new Set((spec.big || []).map(norm));
  const ug = new Set((spec.ug || []).map(norm));
  for (const nm of spec.stops) {
    const r = resolve(nm);
    if (!r.st) { miss.push(nm + (r.cands && r.cands.length ? '（近：' + r.cands.join('/') + '）' : '')); sts.push(null); continue; }
    if (r.how === 'fuzzy' && process.env.CM_CHAT) console.log('   ~', spec.name, nm, '→', r.st.name);
    sts.push(r.st);
  }
  if (miss.length) { missAll += miss.length; console.log('  ✗', spec.name, '缺站：', miss.join('，')); }
  const list = [];
  for (let i = 0; i < sts.length; i++) {
    const s = sts[i]; if (!s) continue;
    let wps = null;
    const prev = list[list.length - 1];
    if (prev) {
      const a = nearestNode(prev.lat, prev.lon, 500), b = nearestNode(s.lat, s.lon, 500);
      if (a && b && a !== b) {
        const straight = Math.hypot((s.lat - prev.lat) * 111000, (s.lon - prev.lon) * 91000);
        const p = astar(a, b, Math.max(1.5, straight / 1000 * 2.5));
        if (p && p.length > 2) {
          const pts = p.map(k => { const n = nodes.get(k); const q = proj(n[0], n[1]); return [+q[0].toFixed(2), +q[1].toFixed(2)]; });
          let len = 0; for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
          if (len <= straight / 250 * 2.4 + 1.5) { const sp = simplify(pts, 0.1); if (sp.length > 2) wps = sp.slice(1, -1); }
        }
      }
    }
    const size = big.has(norm(s.name)) ? 'L' : 'M';
    const kind = ug.has(norm(s.name)) || (prev && ug.has(norm(prev.name))) ? 'underground' : spec.type;
    list.push({ name: toZH(s.name), jp: s.name, x: +s.x.toFixed(2), y: +s.y.toFixed(2), size, kind, wps, lat: s.lat, lon: s.lon });
  }
  if (list.length < 3) { console.log('  ✗', spec.name, '成站不足', list.length); continue; }
  out.push({
    co: spec.co, name: spec.name, color: spec.color, type: spec.type, loop: !!spec.loop,
    stations: list.map(s => [s.name, s.x, s.y, s.size, 2010, s.kind, s.wps && s.wps.length ? s.wps : undefined]),
  });
  const wp = list.filter(s => s.wps).length;
  console.log('  ✓', spec.name.padEnd(9), String(list.length).padStart(2), '站',
    ('折点 ' + wp).padEnd(7), list.slice(0, 3).map(s => s.name).join('-'), '…', list[list.length - 1].name);
}
console.log('输出', out.length, '条线，缺站', missAll, '个');

const body = `'use strict';
// 京阪神既有铁路（2010 年 4 月在营）：公司、线路、真实站序与走向。
// 车站坐标与站间折点取自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL）；站名按各公司自己的叫法，
// 同名即同一座车站（引擎按站名合并），所以跨公司「真实同站换乘」是一个车站节点、两份站台。
(function (CM) {
  CM.OS_LINES = ${JSON.stringify(out)};
})(window.CM);
`;
await writeFile(OUT, body);
console.log('写入', OUT, (body.length / 1024).toFixed(0), 'KB');
