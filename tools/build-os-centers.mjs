// 从 OSM 要素合成京阪神 2010 年的初始人口/岗位中心：街道路网密度 + 地名点 + 兴趣点。
// 250 m 尺度下没有现成的住宅用地数据，路网密度是建成区最可靠的代理：
// 大阪环状市街、京都盆地、神户东西带状、奈良盆地、和歌山平原都会自然浮现出来，而不是画几个圆。
// 输出 js/data_os_centers.js：CM.OS_CENTERS = [[x, y, 人口, 岗位, 半径], ...]
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CACHE = process.env.CM_CACHE || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os';
const OUT = process.env.CM_OUT || 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_centers.js';
const B = { s: 34.15, w: 134.95, n: 35.15, e: 136.00 };
const W = 384, H = 444;
const KX = W / (B.e - B.w), KY = H / (B.n - B.s);
const proj = (lat, lon) => [(lon - B.w) * KX, (B.n - lat) * KY];

const TARGET_POP = 15.4e6;    // 地图范围内 2010 年人口（大阪府 886 + 京都府南部约 200 + 兵库东南约 290 + 奈良北部约 120 + 和歌山北部约 40，万）
const TARGET_JOBS = 7.8e6;

const load = async (name) => {
  try { return JSON.parse(await readFile(path.join(CACHE, name + '.json'), 'utf8')).elements || []; }
  catch { return []; }
};

// 2×2 格（500 m）一块：再细就会把路网切得太碎，再粗就看不出街区形态
const BW = 2, TW = Math.ceil(W / BW), TH = Math.ceil(H / BW);
const roadW = new Float32Array(TW * TH);     // 路网权重（长度加权）
const placeW = new Float32Array(TW * TH);    // 地名点
const poiW = new Float32Array(TW * TH);      // 兴趣点（商业/办公为主）
const jobW = new Float32Array(TW * TH);      // 岗位权重（办公、商业、工业兴趣点）
const idxOf = (x, y) => {
  const i = Math.floor(x / BW), j = Math.floor(y / BW);
  if (i < 0 || j < 0 || i >= TW || j >= TH) return -1;
  return j * TW + i;
};

const roads = await load('roads');
const clsK = { motorway: 0.6, trunk: 0.7, primary: 0.8, secondary: 0.9, tertiary: 1.0, residential: 1.1, unclassified: 0.8 };
for (const e of roads) {
  const t = e.tags || {}, hw = String(t.highway || 'residential');
  const k = clsK[hw] != null ? clsK[hw] : 0.6;
  const g = e.geometry || [];
  for (let i = 1; i < g.length; i++) {
    const a = proj(g[i - 1].lat, g[i - 1].lon), b = proj(g[i].lat, g[i].lon);
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
    const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.min(12, Math.ceil(len / 1.2)));
    for (let s = 0; s <= steps; s++) {
      const x = a[0] + (b[0] - a[0]) * s / steps, y = a[1] + (b[1] - a[1]) * s / steps;
      const c = idxOf(x, y); if (c >= 0) roadW[c] += k * len / steps;
    }
    if (x1 < 0 || y1 < 0 || x0 > W || y0 > H) continue;
  }
}
const places = await load('places');
const placeRank = { city: 3.2, town: 3.0, suburb: 2.6, quarter: 2.2, neighbourhood: 1.6, village: 1.4, hamlet: 1.0, locality: 0.8 };
for (const e of places) {
  if (e.type !== 'node' || !e.tags) continue;
  const p = proj(e.lat, e.lon);
  const c = idxOf(p[0], p[1]); if (c < 0) continue;
  const k = placeRank[e.tags.place] || (e.tags.railway ? 1.2 : 1.0);
  placeW[c] += k;
}
const pois = await load('poi');
const JOBCLS = /office|company|commercial|industrial|retail|shop|bank|hotel|restaurant|school|hospital|university|college|government|factory|warehouse/;
for (const e of pois) {
  if (e.type !== 'node' || !e.tags) continue;
  const p = proj(e.lat, e.lon);
  const c = idxOf(p[0], p[1]); if (c < 0) continue;
  poiW[c] += 1;
  if (JOBCLS.test(String(e.tags.amenity || ''))) jobW[c] += 1;
}

// 合成强度：路网是骨架，地名点确认这里是聚落，兴趣点补足都心与商业区
const strength = new Float64Array(TW * TH);
let totS = 0;
for (let c = 0; c < TW * TH; c++) {
  const s = roadW[c] * 1.0 + placeW[c] * 1.6 + poiW[c] * 0.05;
  // 阈值：低于 1.2 的是乡道 + 零散点，不算建成区
  const v = s > 1.2 ? s : 0;
  strength[c] = v;
  totS += v;
}
let totJob = 0;
for (let c = 0; c < TW * TH; c++) totJob += jobW[c] || 0;

const popK = totS > 0 ? TARGET_POP / totS : 0;
const jobK = totJob > 0 ? TARGET_JOBS / totJob : 0;
const out = [];
let popSum = 0, jobSum = 0;
for (let j = 0; j < TH; j++) {
  for (let i = 0; i < TW; i++) {
    const c = j * TW + i, s = strength[c];
    if (s <= 0) continue;
    const pop = Math.round(s * popK);
    // 岗位：兴趣点密度为主；没有兴趣点的纯住宅区给 8% 的本地岗位（商店、学校、诊所）
    const jobs = Math.round((jobW[c] || 0) * jobK + pop * 0.08);
    if (pop + jobs < 120) continue;
    // 半径必须 ≤ 0.4：city.js 把 r > 0.4 的中心当「大半径中心」全量遍历，
    // 一万九千个这样的中心会让开局的中心累加变成 34 亿次 exp（实测 300 秒）。
    out.push([i * BW + 1, j * BW + 1, pop, jobs, 0.35]);
    popSum += pop; jobSum += jobs;
  }
}

const body = `'use strict';
// 由 OSM 数据生成（© OpenStreetMap 贡献者，ODbL）：京阪神 2010 年的初始人口与岗位中心。
// 每项 [x, y, 人口, 岗位, 半径(格)]，坐标单位为格（250 m）。按 500 m 见方聚合，
// 强度 = 街道路网密度 + 地名点 + 兴趣点，总量缩放到 2010 年地图范围内的约 ${(TARGET_POP / 1e4).toFixed(0)} 万人口、${(TARGET_JOBS / 1e4).toFixed(0)} 万岗位。
(function (CM) {
  CM.OS_CENTERS = ${JSON.stringify(out)};
})(window.CM);
`;
await writeFile(OUT, body);
console.log('centers', out.length, 'pop 合计', (popSum / 1e4).toFixed(0) + '万', '岗位合计', (jobSum / 1e4).toFixed(0) + '万',
  'size', (body.length / 1048576).toFixed(2) + ' MB');
