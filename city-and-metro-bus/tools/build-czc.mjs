// 从 geo_cz 裁出「滁州市辖区 + 天长 + 全椒 + 来安」核心图（id = czc），并派生 data_czc.js
// 做法：保留同一套 250 m 格网与同一套折线编码，只把投影原点平移到裁剪窗口西北角——
// 这样 data_cz.js 里所有 ll(纬度,经度) 的坐标会自动落到新图幅内，数据文件只改投影来源与几处口径。
import fs from 'node:fs';
import vm from 'node:vm';

const root = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/';
const KEEP = ['琅琊区', '南谯区', '来安县', '全椒县', '天长市'];
const OUT_GEO = root + 'js/geo_czc.js';
const OUT_DATA = root + 'js/data_czc.js';

const scope = { CM: { GEOS: {} } }; scope.window = scope; scope.console = console; vm.createContext(scope);
vm.runInContext(fs.readFileSync(root + 'js/util.js', 'utf8'), scope);      // CM.U（gcj2wgs 等）
vm.runInContext(fs.readFileSync(root + 'js/geo_cz.js', 'utf8'), scope);
const G = scope.CM.GEOS.cz;
const P = G.proj;

function dec(s, from) {
  const out = []; let i = from || 0, x = 0, y = 0;
  while (i < s.length) {
    let r = 0, sh = 0, b;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    x += (r & 1) ? ~(r >> 1) : (r >> 1);
    r = 0; sh = 0;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    y += (r & 1) ? ~(r >> 1) : (r >> 1);
    out.push(x / 64, y / 64);
  }
  return out;
}
function enc(pts) {
  let s = '', px = 0, py = 0;
  const put = v => { let u = v < 0 ? ~(v << 1) : (v << 1); while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; } s += String.fromCharCode(u + 63); };
  for (let k = 0; k + 1 < pts.length; k += 2) {
    const x = Math.round(pts[k] * 64), y = Math.round(pts[k + 1] * 64);
    put(x - px); put(y - py); px = x; py = y;
  }
  return s;
}

// ---- 1. 目标区县的边界环 ----
const rings = [];
for (const a of G.admin) {
  if (a[0] !== 6 || !KEEP.includes(G.names[a[1]])) continue;
  for (let k = 2; k < a.length; k++) rings.push(dec(a[k], 1));
}
const inside = (x, y) => {          // 奇偶规则：外环与洞一起数
  let c = false;
  for (const r of rings) {
    for (let i = 0, n = r.length; i < n; i += 2) {
      const j = (i + 2) % n, xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c;
    }
  }
  return c;
};
const near = (x, y) => inside(x, y) || inside(x + 2.5, y) || inside(x - 2.5, y) || inside(x, y + 2.5) || inside(x, y - 2.5);

// ---- 2. 裁剪窗口 ----
let bb = [1e9, 1e9, -1e9, -1e9];
for (const a of G.admin) {
  if (a[0] !== 6 || !KEEP.includes(G.names[a[1]])) continue;
  for (let k = 2; k < a.length; k++) {
    const p = dec(a[k], 1);
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i], y = p[i + 1];
      if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y;
      if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
    }
  }
}
const M = 5;                                   // 图幅外留 5 格缓冲，避免边界路网/水面被切在边上
const X0 = Math.floor(bb[0]) - M, Y0 = Math.floor(bb[1]) - M;
const W = Math.ceil(bb[2]) - X0 + M, H = Math.ceil(bb[3]) - Y0 + M;
const proj = { lon0: +(P.lon0 + X0 / P.kx).toFixed(6), lat0: +(P.lat0 - Y0 / P.ky).toFixed(6), kx: P.kx, ky: P.ky };
const sh = p => { const o = new Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = p[i] - X0; o[i + 1] = p[i + 1] - Y0; } return o; };
const bboxOf = p => { let b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 2) { const x = p[i], y = p[i + 1]; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return b; };
// 注意：传进来的是「原图坐标」的包围盒，这里要先换算到裁剪后的坐标再判相交——
// 早先直接与原图坐标比窗口大小，天长、高邮湖这些图幅东侧远端的要素会被整个漏掉（天长市因此原地消失）。
const hit = b => {
  const x0 = b[0] - X0, y0 = b[1] - Y0, x1 = b[2] - X0, y1 = b[3] - Y0;
  return x1 >= -M - 2 && x0 <= W + M + 2 && y1 >= -M - 2 && y0 <= H + M + 2;
};

// ---- 3. 逐层裁剪 ----
const names = ['']; const nameIdx = new Map([['', 0]]);
const nm = n => { if (!n) return 0; let i = nameIdx.get(n); if (i == null) { i = names.length; names.push(n); nameIdx.set(n, i); } return i; };
const stat = {};
function roadRow(row) {                         // [idx, cls, flags, enc]
  const p = dec(row[3]); if (!hit(bboxOf(p))) return null;
  let keep = false;
  for (let i = 0; i < p.length; i += 2) if (near(p[i], p[i + 1])) { keep = true; break; }
  return keep ? [nm(G.names[row[0]]), row[1], row[2], enc(sh(p))] : null;
}
function polyRows(rows, tag) {                  // [[idx,'o…','i…'], …]
  const out = [];
  for (const row of rows) {
    const keepRings = [];
    for (let k = 1; k < row.length; k++) {
      const s = row[k], p = dec(s, 1);
      if (hit(bboxOf(p))) keepRings.push((s[0] === 'o' ? 'o' : 'i') + enc(sh(p)));
    }
    if (keepRings.length) { out.push([nm(G.names[row[0]])].concat(keepRings)); stat[tag] = (stat[tag] || 0) + 1; }
  }
  return out;
}
const out = { proj, names, water: [], roads: [], streets: '', rail: [], parks: [], reserves: [], woods: [], admin: [], places: [] };
for (const row of G.water) {
  if (typeof row[1] === 'number') {             // 水面线：[idx, 宽, enc]
    const p = dec(row[2]); if (!hit(bboxOf(p))) continue;
    out.water.push([nm(G.names[row[0]]), row[1], enc(sh(p))]); stat.waterLine = (stat.waterLine || 0) + 1;
  } else {                                       // 水面面
    const keepRings = [];
    for (let k = 1; k < row.length; k++) { const s = row[k], p = dec(s, 1); if (hit(bboxOf(p))) keepRings.push((s[0] === 'o' ? 'o' : 'i') + enc(sh(p))); }
    if (keepRings.length) { out.water.push([nm(G.names[row[0]])].concat(keepRings)); stat.water = (stat.water || 0) + 1; }
  }
}
for (const row of G.roads) { const r = roadRow(row); if (r) out.roads.push(r); }
stat.roads = out.roads.length;
{
  const parts = [];
  for (const s of G.streets.split('!')) {
    if (!s) continue;
    const p = dec(s); if (!hit(bboxOf(p))) continue;
    let keep = false; for (let i = 0; i < p.length; i += 2) if (near(p[i], p[i + 1])) { keep = true; break; }
    if (keep) parts.push(enc(sh(p)));
  }
  out.streets = parts.join('!'); stat.streets = parts.length;
}
for (const row of G.rail) {
  const p = dec(row[2]); if (!hit(bboxOf(p))) continue;
  let keep = false; for (let i = 0; i < p.length; i += 2) if (near(p[i], p[i + 1])) { keep = true; break; }
  if (keep) { const r = [nm(G.names[row[0]]), row[1], enc(sh(p))]; if (row[3]) r.push(row[3]); out.rail.push(r); }
}
// 辖区外只保留水体与山（woods）作背景；公园、保护区这类人工要素只在辖区内保留
function polyRowsInside(rows, tag) {
  const out = [];
  for (const row of rows) {
    const keepRings = [];
    let mine = false;
    for (let k = 1; k < row.length; k++) {
      const s = row[k], p = dec(s, 1);
      if (!hit(bboxOf(p))) continue;
      keepRings.push((s[0] === 'o' ? 'o' : 'i') + enc(sh(p)));
      if (!mine) for (let i = 0; i < p.length; i += 2) if (near(p[i], p[i + 1])) { mine = true; break; }
    }
    if (keepRings.length && mine) { out.push([nm(G.names[row[0]])].concat(keepRings)); stat[tag] = (stat[tag] || 0) + 1; }
  }
  return out;
}
out.parks = polyRowsInside(G.parks, 'parks');
out.reserves = polyRowsInside(G.reserves, 'reserves');
out.woods = polyRows(G.woods, 'woods');
for (const row of G.admin) {                    // 行政边界整块保留（区县归属栅格化要用），只裁到窗口内
  const keepRings = [];
  for (let k = 2; k < row.length; k++) { const s = row[k], p = dec(s, 1); if (hit(bboxOf(p))) keepRings.push((s[0] === 'o' ? 'o' : 'i') + enc(sh(p))); }
  if (keepRings.length) out.admin.push([row[0], nm(G.names[row[1]])].concat(keepRings));
}
let pOut = 0;
for (const p of G.places) {
  const x = p[1] - X0, y = p[2] - Y0;
  if (x < -2 || y < -2 || x > W + 2 || y > H + 2) continue;
  // 辖区外（定远、凤阳、明光与邻省）的小地名不再入图：那几片只作为水体与山的背景
  if (!near(p[1], p[2])) { pOut++; continue; }
  out.places.push([p[0], +x.toFixed(2), +y.toFixed(2), p[3]]);
}
stat.places = out.places.length; stat.placesOut = pOut;
out.places.sort((a, b) => a[3] - b[3]);

const km = (n) => Math.round(n * 0.25);
const head = [
  "'use strict';",
  '// 由 OpenStreetMap 数据生成（© OpenStreetMap 贡献者，ODbL）。坐标为游戏格（250 m），折线为增量编码，1/64 格精度。',
  `// 范围：滁州市区（琅琊区、南谯区）与来安县、全椒县、天长市，${W} × ${H} 格（约 ${km(W)} km × ${km(H)} km）。`,
  '// 由 geo_cz.js 裁切派生（tools/build-czc.mjs）：同一套 250 m 格网，投影原点平移到裁剪窗口西北角；',
  '// 辖区外（定远、凤阳、明光与邻省）的道路、街巷与铁路已裁掉，只保留跨边界路段，水系与绿地作背景。',
  '(function (CM) {',
  `  (CM.GEOS = CM.GEOS || {}).czc = ${JSON.stringify(out)};`,
  '})(window.CM);',
  ''
].join('\n');
fs.writeFileSync(OUT_GEO, head);
console.log('geo_czc.js', (fs.statSync(OUT_GEO).size / 1048576).toFixed(2) + ' MB', 'W/H', W, H, JSON.stringify(stat));

// ---- 4. data_czc.js：由 data_cz.js 派生 ----
let src = fs.readFileSync(root + 'js/data_cz.js', 'utf8');
const before = src;
const must = (a, b, what) => { if (!src.includes(a)) throw new Error('patch miss: ' + what); src = src.split(a).join(b); };

src = src.replace(/^'use strict';\r?\n(\/\/[^\n]*\n){4}/, `'use strict';
// 滁州核心区 · 2000 场景（地图 id = czc）。由 data_cz.js 派生（tools/build-czc.mjs）：
// 只保留滁州市区（琅琊区、南谯区）与来安县、全椒县、天长市，定远、凤阳、明光在本图里是「不含」的背景片区。
// 坐标沿用同一套 ll(纬度,经度)，投影原点由 geo_czc.js 的 proj 给出，因此与 cz 图完全同源。
`);
must('const G = CM.GEOS && CM.GEOS.cz;', 'const G = CM.GEOS && CM.GEOS.czc;', 'geo src');

// 4.1 三个县市改成「不含」背景片区（图幅内但不能建设，也不生成人口）
const PASS = {
  '定远县': "      { id: 'dy', name: '定远县', district: ['定远县'], open: null, empty: true, passOnly: true, lockNote: '定远县不在本图范围内：线路可穿过，不能设站' },",
  '凤阳县': "      { id: 'fy', name: '凤阳县', district: ['凤阳县'], open: null, empty: true, passOnly: true, lockNote: '凤阳县不在本图范围内：线路可穿过，不能设站' },",
  '明光市': "      { id: 'mg', name: '明光市', district: ['明光市'], open: null, empty: true, passOnly: true, lockNote: '明光市不在本图范围内：线路可穿过，不能设站' },",
};
for (const [nmz, rep] of Object.entries(PASS)) {
  const re = new RegExp("      \\{ id: '(\\w+)', name: '" + nmz + "'[^\\n]*\\n");
  if (!re.test(src)) throw new Error('region miss ' + nmz);
  src = src.replace(re, rep + '\n');
}

// 4.2 去掉落在三个县市里的中心点、地标、设施与两条旧任务（行首形态固定，按经纬度判定）
const inKeep = (lat, lon) => {
  const w = scope.CM.U.gcj2wgs(lat, lon);
  return near((w[1] - P.lon0) * P.kx, (P.lat0 - w[0]) * P.ky);
};
const dropByPoint = (block, pick, label) => {
  const lines = block.split('\n'); const kept = []; let n0 = lines.length, cut = 0;
  for (const line of lines) {
    const m = pick(line);
    if (m && !inKeep(+m[1], +m[2])) { cut++; continue; }
    kept.push(line);
  }
  console.log('  ' + label + ': ' + (n0 - cut) + '/' + n0 + ' 保留');
  return kept.join('\n');
};
const slice = (startMark, endMark) => { const a = src.indexOf(startMark); const b = src.indexOf(endMark, a); if (a < 0 || b < 0) throw new Error('slice ' + startMark); return [a, b]; };

{
  const [a, b] = slice('    centers: [', '    ],');
  src = src.slice(0, a) + dropByPoint(src.slice(a, b), l => l.match(/^\s*\[(-?\d+\.\d+),\s*(-?\d+\.\d+),/), 'centers') + src.slice(b);
}
{
  const [a, b] = slice('    landmarks: [', '    ],');
  src = src.slice(0, a) + dropByPoint(src.slice(a, b), l => l.match(/at\((-?\d+\.\d+),\s*(-?\d+\.\d+)\)/), 'landmarks') + src.slice(b);
}
{
  const [a, b] = slice('    facilities: [', '    ],');
  src = src.slice(0, a) + dropByPoint(src.slice(a, b), l => l.match(/(?:at: ll|seat\('[^']*',)\s*\(?(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || l.match(/ll\((-?\d+\.\d+),\s*(-?\d+\.\d+)\)/), 'facilities') + src.slice(b);
}
// 4.2b 核心区里的来安、全椒、天长按「本图辖区」一并从 2000 年开放（原 cz 里 2004 年才开放）
must("      { id: 'la', name: '来安县', district: ['来安县'], open: 2004, plan: 'resind'",
  "      { id: 'la', name: '来安县', district: ['来安县'], open: 2000, plan: 'resind'", 'la open');
must("      { id: 'qj', name: '全椒县', district: ['全椒县'], open: 2004, plan: 'resind'",
  "      { id: 'qj', name: '全椒县', district: ['全椒县'], open: 2000, plan: 'resind'", 'qj open');
must("      { id: 'tc', name: '天长市', district: ['天长市'], open: 2004, plan: 'resind'",
  "      { id: 'tc', name: '天长市', district: ['天长市'], open: 2000, plan: 'resind'", 'tc open');

// 4.3 任务：cz6（凤阳）、cz7（定远）不在本图
src = src.replace(/\s*\{ id: 'cz[67]',[\s\S]*?anchors: \[[^\]]*\] \},/g, '');

// 4.4 人口曲线与财政口径按四个区县重设（2000 年四地合计约 214 万）
must('popCurve: [[2000, 4.00e6], [2010, 3.93e6], [2020, 3.99e6], [2030, 4.05e6], [2050, 4.15e6], [2300, 4.3e6]],',
  'popCurve: [[2000, 2.14e6], [2010, 2.10e6], [2020, 2.16e6], [2030, 2.22e6], [2050, 2.28e6], [2300, 2.4e6]],', 'popCurve');
must('startFunds: 200000', 'startFunds: 130000', 'startFunds');
must('debtLimit: -140000, rewardScale: 0.82', 'debtLimit: -90000, rewardScale: 0.86', 'debt');
must('gdp0: 2500000', 'gdp0: 1380000', 'gdp0');

// 4.5 地图登记
must("id: 'cz', name: '滁州', title: '滁州 · 2000', sub: '真实地理 · 2000 年起 · 人民币',",
  "id: 'czc', name: '滁州', title: '滁州 · 2000 市辖区剧本', sub: '真实地理 · 2000 年起 · 人民币 · 只含市辖区与来安、全椒、天长',", 'id');
must('W: 794, H: 620, CELL_M: 250', `W: ${W}, H: ${H}, CELL_M: 250`, 'W/H');
must("scenario: 'cz-2000'", "scenario: 'czc-2000'", 'scenario');
must("['范围', '198 km × 155 km']", `['范围', '${km(W)} km × ${km(H)} km']`, 'facts');
must("desc: '从 2000 年的滁州开始：", "desc: '从 2000 年的滁州核心区开始：", 'desc');
must("difficulty: 3, tags: ['无地铁开局', '跨省通勤', '县域为主', '农业大市'],",
  "difficulty: 2, tags: ['无地铁开局', '跨省通勤', '小图快开', '县域为主'],", 'tags');
must("mapVersion: 1, scenario: 'czc-2000'", "mapVersion: 1, scenario: 'czc-2000'", 'noop');

fs.writeFileSync(OUT_DATA, src);

// ---- 5. 辖区外的乡镇名不标：跑一遍生成好的数据文件，把落在辖区外的标注名过滤掉 ----
{
  const sandbox = { CM: { GEOS: { czc: { proj, names: [], places: out.places } }, U: scope.CM.U, CFG: { START: { y: 2000, m: 1, d: 1 } }, MAP_LIST: [], DATA: {} }, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(OUT_DATA, 'utf8'), sandbox, { filename: 'data_czc.js' });
  const ent = sandbox.CM.MAP_LIST[0];
  const labels = (ent && ent.data && ent.data.districtLabels) || [];
  const keep = [], drop = [];
  for (const d of labels) {
    const x = (Array.isArray(d[1]) ? d[1][0] : d[1]) + X0, y = (Array.isArray(d[1]) ? d[1][1] : d[2]) + Y0;
    (near(x, y) ? keep : drop).push(d[0]);
  }
  console.log('  districtLabels', labels.length, '辖区外去除', drop.length, drop.slice(0, 10).join(','));
  if (drop.length) {
    const tail = '\n  // v4.21：辖区外（定远、凤阳、明光与邻省）的乡镇名不再标注——那几片只留水体与山作背景\n' +
      '  data.districtLabels = data.districtLabels.filter(function (d) { return OUT_LABELS.indexOf(d[0]) < 0; });\n' +
      '  var OUT_LABELS = ' + JSON.stringify(drop) + ';\n';
    let out2 = fs.readFileSync(OUT_DATA, 'utf8');
    const mark = '  // 位置校正：与 OSM 地名同名的设施与任务锚点，改用 OSM 位置（相距 12 格以内时）';
    out2 = out2.includes(mark) ? out2.replace(mark, tail + mark) : out2 + tail;
    // 变量声明要在使用之前
    out2 = out2.replace(tail, tail.split('\n').slice(0, 2).join('\n') + '\n  var OUT_LABELS = ' + JSON.stringify(drop) + ';\n  data.districtLabels = data.districtLabels.filter(function (d) { return OUT_LABELS.indexOf(d[0]) < 0; });\n');
    fs.writeFileSync(OUT_DATA, out2);
  }
}
console.log('data_czc.js', (fs.statSync(OUT_DATA).size / 1024).toFixed(0) + ' KB', 'changed', before.length !== src.length);
