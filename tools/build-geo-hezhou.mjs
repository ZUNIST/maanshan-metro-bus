// 从 geo_ms.js 裁出「和州自治共和国」（和县 + 含山 18 镇）全域地理数据 → city-and-metro-bus/js/geo_hezhou.js
// 严格使用 ID `hezhou`，避免与杭州 `hz`（geo_hz.js）冲突。
//
// 核心特性：
//   1. 标准矩形范围 W=272 × H=320（68 km × 80 km，250 m/格），100% 落在 geo_ms.js 之内；
//   2. 完整保留 OSM 水系、铁路、镇界、公园/保护区/林地、既有道路与地名；
//   3. 在和州 18 镇陆地范围内（严格避开水体、山地红线及长江东岸民国本土），
//      按历阳东西 G347/S105 走廊及各组团既有道路走向，生成规整的城市次干道与支路网格，
//      保证高密架空建成区每格均有真实可通行的干支路网。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'city-and-metro-bus/js/geo_ms.js');
const OUT = path.join(root, 'city-and-metro-bus/js/geo_hezhou.js');
const ID = 'hezhou';
const W = 272, H = 320;
const KX = 378.8, KY = 444.0;
const BOX = { w: 117.855, n: 32.068, e: 117.855 + W / KX, s: 32.068 - H / KY };

const HEZHOU_TOWNS = new Set([
  '历阳镇', '西埠镇',
  '乌江镇', '香泉镇', '石杨镇', '善厚镇',
  '姥桥镇', '白桥镇', '功桥镇', '沈巷镇',
  '环峰镇', '昭关镇', '仙踪镇', '清溪镇',
  '林头镇', '铜闸镇', '运漕镇', '陶厂镇',
]);

// ---------- 载入源数据 ----------
const sandbox = { window: { CM: {} } };
vm.runInNewContext(await readFile(SRC, 'utf8'), sandbox, { filename: 'geo_ms.js', timeout: 30000 });
const G = sandbox.window.CM.GEOS.ms;
const PA = G.proj;
const PB = { lon0: BOX.w, lat0: BOX.n, kx: KX, ky: KY };

const SX = PB.kx / PA.kx, SY = PB.ky / PA.ky;
const TX = (PA.lon0 - PB.lon0) * PB.kx, TY = (PA.lat0 - PB.lat0) * PB.ky;
const px = x => x * SX + TX;
const py = y => y * SY + TY;
const ll = (lat, lon) => [(lon - PB.lon0) * PB.kx, (PB.lat0 - lat) * PB.ky];

// ---------- 解码 / 编码 ----------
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
function enc(flat) {
  let s = '', cx = 0, cy = 0;
  const put = v => { let u = v < 0 ? ~(v << 1) : (v << 1); while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; } s += String.fromCharCode(u + 63); };
  for (let k = 0; k + 1 < flat.length; k += 2) {
    const x = Math.round(flat[k] * 64), y = Math.round(flat[k + 1] * 64);
    put(x - cx); cx = x; put(y - cy); cy = y;
  }
  return s;
}

// ---------- 裁剪与抽稀 ----------
const EPS = 1e-6;
function clipSeg(x0, y0, x1, y1) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const tests = [[-dx, x0], [dx, W - x0], [-dy, y0], [dy, H - y0]];
  for (const [p, q] of tests) {
    if (Math.abs(p) < EPS) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}
function clipLine(pts) {
  const runs = []; let cur = [];
  const flush = () => { if (cur.length >= 4) runs.push(cur); cur = []; };
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = pts[i], y0 = pts[i + 1], x1 = pts[i + 2], y1 = pts[i + 3];
    const r = clipSeg(x0, y0, x1, y1);
    if (!r) { flush(); continue; }
    const [ax, ay, bx, by] = r;
    if (!cur.length) cur.push(ax, ay);
    else if (Math.abs(cur[cur.length - 2] - ax) > EPS || Math.abs(cur[cur.length - 1] - ay) > EPS) { flush(); cur.push(ax, ay); }
    cur.push(bx, by);
    if (Math.abs(bx - x1) > EPS || Math.abs(by - y1) > EPS) flush();
  }
  flush();
  return runs;
}
function clipRing(pts) {
  let poly = [];
  for (let i = 0; i + 1 < pts.length; i += 2) poly.push([pts[i], pts[i + 1]]);
  if (poly.length < 3) return null;
  const edges = [p => p[0] >= -EPS, p => p[0] <= W + EPS, p => p[1] >= -EPS, p => p[1] <= H + EPS];
  const inter = (a, b, k) => {
    if (k < 2) { const x = k === 0 ? 0 : W; const t = (x - a[0]) / (b[0] - a[0]); return [x, a[1] + t * (b[1] - a[1])]; }
    const y = k === 2 ? 0 : H; const t = (y - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), y];
  };
  for (let k = 0; k < 4; k++) {
    const inside = edges[k], out = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) { if (!pi) out.push(inter(prev, cur, k)); out.push(cur); }
      else if (pi) out.push(inter(prev, cur, k));
    }
    poly = out;
    if (poly.length < 3) return null;
  }
  const flat = [];
  for (const p of poly) flat.push(p[0], p[1]);
  flat.push(poly[0][0], poly[0][1]);
  return flat;
}
function dpOpen(flat, a, b, eps) {
  const n = b - a + 1;
  if (n <= 2) { const out = []; for (let i = a; i <= b; i++) out.push(flat[2 * i], flat[2 * i + 1]); return out; }
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const ax = flat[2 * a], ay = flat[2 * a + 1], bx = flat[2 * b], by = flat[2 * b + 1];
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    if (i1 - i0 < 2) continue;
    let best = -1, bi = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const k = a + i;
      const d = Math.abs((flat[2 * k] - ax) * dy - (flat[2 * k + 1] - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([i0, bi], [bi, i1]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(flat[2 * (a + i)], flat[2 * (a + i) + 1]);
  return out;
}
function dp(flat, eps, closed) {
  const n = flat.length / 2;
  if (n <= 3) return Array.from(flat);
  if (!closed) return dpOpen(flat, 0, n - 1, eps);
  let far = 0, best = -1;
  for (let i = 1; i < n - 1; i++) {
    const d = Math.hypot(flat[2 * i] - flat[0], flat[2 * i + 1] - flat[1]);
    if (d > best) { best = d; far = i; }
  }
  const A = dpOpen(flat, 0, far, eps), B = dpOpen(flat, far, n - 1, eps);
  return A.concat(B.slice(2));
}
const area = f => {
  let a = 0; const n = f.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += (f[2 * j] + f[2 * i]) * (f[2 * j + 1] - f[2 * i + 1]);
  return Math.abs(a / 2);
};

// ---------- 栅格辅助（水体 / 山体 / 18 镇掩膜）----------
function fillPolyMask(flat, mask, val) {
  const n = Math.floor(flat.length / 2);
  if (n < 3) return;
  let y0 = H, y1 = 0;
  for (let i = 0; i < n; i++) {
    const y = flat[2 * i + 1];
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const sy = Math.max(0, Math.floor(y0)), ey = Math.min(H - 1, Math.ceil(y1));
  const xs = [];
  for (let y = sy; y <= ey; y++) {
    xs.length = 0;
    const pyLine = y + 0.5;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = flat[2 * i + 1], yj = flat[2 * j + 1];
      if ((yi > pyLine) === (yj > pyLine)) continue;
      const xi = flat[2 * i], xj = flat[2 * j];
      xs.push(xi + (pyLine - yi) * (xj - xi) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const sx = Math.max(0, Math.floor(xs[k]));
      const ex = Math.min(W - 1, Math.floor(xs[k + 1]));
      const row = y * W;
      for (let x = sx; x <= ex; x++) mask[row + x] = val;
    }
  }
}
function stampLineMask(flat, halfW, mask, val) {
  const pad = Math.max(0.5, halfW);
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const x0 = flat[i], y0 = flat[i + 1], x1 = flat[i + 2], y1 = flat[i + 3];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist * 2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + (x1 - x0) * t, cy = y0 + (y1 - y0) * t;
      const rx = Math.ceil(pad);
      for (let dy = -rx; dy <= rx; dy++) {
        const gy = Math.floor(cy + dy);
        if (gy < 0 || gy >= H) continue;
        for (let dx = -rx; dx <= rx; dx++) {
          if (dx * dx + dy * dy > pad * pad + 0.5) continue;
          const gx = Math.floor(cx + dx);
          if (gx < 0 || gx >= W) continue;
          mask[gy * W + gx] = val;
        }
      }
    }
  }
}

// ---------- 明清/民国古风地名雅化（仅用于显示名与 places，绝对不改动 admin 镇界匹配键） ----------
const EXACT_RENAMES = [
  ['马鞍山市经济技术开发区', '采石商埠'],
  ['雨山经济开发区', '雨山坊'],
  ['慈湖高新技术产业开发区', '慈湖镇'],
  ['含山县经济开发区', '小岘东关'],
  ['和县经开区', '历阳北关'],
  ['马鞍山南联络线', '采石联络线'],
  ['马鞍山南', '采石南'],
  ['马鞍山东', '姑孰东'],
  ['马鞍山港', '采石港'],
  ['马鞍山秀山花博园', '姑孰秀山园'],
  ['马鞍山学院', '姑孰书院'],
  ['马鞍山市博物馆', '姑孰博物院'],
  ['马鞍山市财政局', '当涂度支署'],
  ['马鞍山市地税局', '姑孰税关'],
  ['马鞍山市水利局', '姑孰水利局'],
  ['马鞍山市中医院', '姑孰国医馆'],
  ['马鞍山达利食品', '姑孰实业坊'],
  ['马鞍山', '姑孰'],
  ['郑蒲港专线', '天门港支线'],
  ['郑蒲港', '天门港'],
  ['巢马高速线', '巢采铁路'],
  ['宁安客专线', '宁芜铁路'],
  ['合杭高速线', '合杭干线'],
  ['合福高速线', '合福干线'],
  ['含山县人民医院', '小岘公医院'],
  ['和县人民医院', '和州公医院'],
  ['当涂县人民医院', '当涂公医院'],
  ['和县人民检察院', '和州检察署'],
  ['市公安局', '警备署'],
  ['安徽工业大学', '姑孰工学院'],
  ['向阳水库', '南山塘'],
  ['团结水库', '合溪塘'],
  ['红旗水库', '青峰塘'],
  ['跃进河', '通济河'],
  ['红旗河', '青溪河'],
  ['205国道', '宁芜官道'],
  ['346国道', '历合官道'],
  ['213省道', '乌历官道'],
  ['441省道', '含裕官道'],
  ['解放路j', '中山路'],
  ['纬一路', '安顺街'],
  ['纬二路', '景泰街'],
  ['纬三路', '靖安街'],
  ['纬四路', '长乐街'],
  ['纬五路', '兴宁街'],
  ['经一路', '崇文路'],
  ['经二路', '通济路'],
  ['1号大道', '历阳正街'],
  ['旅游大道', '揽胜路'],
  ['兴马大道', '采石大道'],
  ['民生大道', '民治路'],
];
function antiquifyName(raw) {
  let s = (raw || '').trim();
  if (!s) return '';
  for (const [a, b] of EXACT_RENAMES) {
    if (s.includes(a)) s = s.split(a).join(b);
  }
  s = s
    .replace(/解放/g, '中山')
    .replace(/人民/g, '民权')
    .replace(/红旗/g, '文昌')
    .replace(/红星/g, '奎星')
    .replace(/红光/g, '霞光')
    .replace(/红阳/g, '景阳')
    .replace(/红卫/g, '靖安')
    .replace(/胜利/g, '德胜')
    .replace(/建设/g, '兴业')
    .replace(/团结/g, '协和')
    .replace(/东风/g, '惠风')
    .replace(/东方红/g, '朝阳')
    .replace(/向阳/g, '景阳')
    .replace(/先锋/g, '前驱')
    .replace(/跃进/g, '通津')
    .replace(/振兴/g, '中兴')
    .replace(/幸福/g, '永宁')
    .replace(/朝阳/g, '鸣凤')
    .replace(/五一/g, '五福')
    .replace(/五星/g, '聚星')
    .replace(/立新/g, '维新')
    .replace(/和谐/g, '致和')
    .replace(/创业/g, '实业')
    .replace(/公安/g, '靖安')
    .replace(/市民广场|政府广场|节庆广场/g, '州署坊')
    .replace(/含山县/g, '小岘县')
    .replace(/和县/g, '和州')
    .replace(/村村委会|社区村委会|村委会/g, '庄')
    .replace(/社区|居委会/g, '坊')
    .replace(/创业园|工业园|产业园|开发区|经开区|高新区/g, '实业坊')
    .replace(/小区[一二三四五]期|小区|佳苑|家园/g, '里')
    .replace(/^新村$/, '仁和庄')
    .replace(/新村/g, '庄')
    .replace(/保税/g, '商埠')
    .replace(/综保/g, '天门关')
    .replace(/广场/g, '坊');
  return s;
}

// ---------- 名称表 ----------
const names = [''];
const nameIdx = new Map();
const nm = (s, keepRaw) => {
  s = (keepRaw ? (s || '').trim() : antiquifyName(s));
  if (!s) return 0;
  if (nameIdx.has(s)) return nameIdx.get(s);
  names.push(s);
  nameIdx.set(s, names.length - 1);
  return names.length - 1;
};

// ---------- 逐类裁剪 ----------
const waterMask = new Uint8Array(W * H);
const blocked = new Uint8Array(W * H);
const inHezhou = new Uint8Array(W * H);
const stats = { water: 0, roads: 0, synthRoads: 0, rail: 0, parks: 0, reserves: 0, woods: 0, admin: 0, places: 0, townsMatched: 0 };

const waterOut = [];
for (const row of G.water) {
  const name = G.names[row[0]] || '';
  if (typeof row[1] === 'number') {
    const pts = dec(row[2]).map((v, i) => i % 2 ? py(v) : px(v));
    for (const run of clipLine(pts)) {
      const f = dp(run, 0.09, false);
      const s = enc(f);
      if (s.length >= 4) {
        waterOut.push([nm(name), row[1], s]);
        stats.water++;
        if (row[1] >= 0.16) stampLineMask(f, row[1] + 0.35, waterMask, 1);
      }
    }
    continue;
  }
  const rings = [];
  for (const seg of row.slice(1)) {
    const closedRing = dec(seg, 1).map((v, i) => i % 2 ? py(v) : px(v));
    const clipped = clipRing(closedRing);
    if (!clipped) continue;
    const f = dp(clipped, 0.09, true);
    if (area(f) < 0.3) continue;
    const isOuter = seg[0] !== 'i';
    rings.push((isOuter ? 'o' : 'i') + enc(f));
    if (isOuter) fillPolyMask(f, waterMask, 1);
  }
  if (rings.length) { waterOut.push([nm(name)].concat(rings)); stats.water++; }
}

const roadsOut = [], streetsOut = [];
for (const row of G.roads) {
  const name = G.names[row[0]] || '';
  const pts = dec(row[3]).map((v, i) => i % 2 ? py(v) : px(v));
  for (const run of clipLine(pts)) {
    const s = enc(dp(run, 0.08, false));
    if (s.length < 4) continue;
    roadsOut.push([nm(name), row[1], row[2], s]);
    streetsOut.push(s);
    stats.roads++;
  }
}
for (const s of (G.streets || '').split('!')) {
  if (!s) continue;
  const pts = dec(s).map((v, i) => i % 2 ? py(v) : px(v));
  for (const run of clipLine(pts)) {
    const c = enc(dp(run, 0.08, false));
    if (c.length >= 4) streetsOut.push(c);
  }
}

const railOut = [];
for (const row of (G.rail || [])) {
  const name = G.names[row[0]] || '';
  const pts = dec(row[2]).map((v, i) => i % 2 ? py(v) : px(v));
  for (const run of clipLine(pts)) {
    const s = enc(dp(run, 0.08, false));
    if (s.length >= 4) { railOut.push([nm(name), row[1], s]); stats.rail++; }
  }
}

const clipPolys = (list, markBlocked) => {
  const out = [];
  for (const row of (list || [])) {
    const name = G.names[row[0]] || '';
    const rings = [];
    for (const seg of row.slice(1)) {
      const closedRing = dec(seg, 1).map((v, i) => i % 2 ? py(v) : px(v));
      const clipped = clipRing(closedRing);
      if (!clipped) continue;
      const f = dp(clipped, 0.1, true);
      if (area(f) < 0.4) continue;
      const isOuter = seg[0] !== 'i';
      rings.push((isOuter ? 'o' : 'i') + enc(f));
      if (markBlocked && isOuter && /山|森林|保护|香泉湖/.test(name)) fillPolyMask(f, blocked, 1);
    }
    if (rings.length) out.push([nm(name)].concat(rings));
  }
  return out;
};
const parksOut = clipPolys(G.parks, false);
const reservesOut = clipPolys(G.reserves, true);
const woodsOut = clipPolys(G.woods, false);
stats.parks = parksOut.length; stats.reserves = reservesOut.length; stats.woods = woodsOut.length;

// 合并水体与已知生态山体掩膜
for (let c = 0; c < W * H; c++) if (waterMask[c]) blocked[c] = 1;
const stampCircle = (lat, lon, r) => {
  const [cx, cy] = ll(lat, lon);
  const rr = Math.ceil(r);
  for (let dy = -rr; dy <= rr; dy++) {
    const y = Math.floor(cy + dy); if (y < 0 || y >= H) continue;
    for (let dx = -rr; dx <= rr; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = Math.floor(cx + dx); if (x < 0 || x >= W) continue;
      blocked[y * W + x] = 1;
    }
  }
};
// 四大生态红线与香泉湖（保证架空路网不穿山入湖）
stampCircle(31.829, 118.210, 6.2); // 鸡笼山
stampCircle(31.784, 118.115, 5.2); // 褒禅山
stampCircle(31.482, 118.105, 6.5); // 太湖山
stampCircle(31.498, 118.338, 3.8); // 西梁山
stampCircle(31.883, 118.313, 3.4); // 香泉湖

const adminOut = [];
const matchedTowns = new Set();
for (const row of (G.admin || [])) {
  const lvl = row[0], name = G.names[row[1]] || '';
  const rings = [];
  for (const seg of row.slice(2)) {
    const closedRing = dec(seg, 1).map((v, i) => i % 2 ? py(v) : px(v));
    const clipped = clipRing(closedRing);
    if (!clipped) continue;
    const f = dp(clipped, 0.1, true);
    if (area(f) < 0.8) continue;
    rings.push((seg[0] === 'i' ? 'i' : 'o') + enc(f));
    if (HEZHOU_TOWNS.has(name) && seg[0] !== 'i') {
      fillPolyMask(f, inHezhou, 1);
      matchedTowns.add(name);
    }
  }
  if (rings.length) { adminOut.push([lvl, nm(name, true)].concat(rings)); stats.admin++; }
}
stats.townsMatched = matchedTowns.size;

const placesOut = [];
for (const p of (G.places || [])) {
  const x = px(p[1]), y = py(p[2]);
  if (x < 0.5 || y < 0.5 || x > W - 0.5 || y > H - 0.5) continue;
  placesOut.push([antiquifyName(p[0]), +x.toFixed(2), +y.toFixed(2), p[3]]);
  stats.places++;
}

// ---------- 架空高密建成区城市干支路网生成（严格限定于和州 18 镇陆地内）----------
function canDrawCell(x, y) {
  const gx = Math.floor(x), gy = Math.floor(y);
  if (gx < 2 || gy < 2 || gx >= W - 2 || gy >= H - 2) return false;
  const idx = gy * W + gx;
  return inHezhou[idx] === 1 && blocked[idx] === 0;
}

// 按给定中心与倾角（弧度）织入网格，自动沿河岸/山脚/镇界截断
function addUrbanGrid(cfg) {
  const { cx, cy, halfU, halfV, stepU, stepV, angleDeg, arterialEvery, namesU, namesV, bridgeFlag } = cfg;
  const rad = angleDeg * Math.PI / 180;
  const ux = Math.cos(rad), uy = Math.sin(rad);
  const vx = -uy, vy = ux;
  const emitAxis = (isU) => {
    const halfA = isU ? halfV : halfU;
    const halfB = isU ? halfU : halfV;
    const stepA = isU ? stepV : stepU;
    const pool = isU ? namesU : namesV;
    let idx = 0;
    for (let a = -halfA; a <= halfA + 0.01; a += stepA) {
      const isArt = (idx % arterialEvery === 0);
      const cls = isArt ? 2 : 1;
      const roadName = pool[idx % pool.length];
      let cur = [];
      const flush = () => {
        if (cur.length >= 6) {
          const s = enc(dp(cur, 0.06, false));
          if (s.length >= 4) {
            roadsOut.push([nm(roadName), cls, bridgeFlag || 0, s]);
            streetsOut.push(s);
            stats.synthRoads++;
          }
        }
        cur = [];
      };
      const marchStep = 0.5;
      for (let b = -halfB; b <= halfB + 0.01; b += marchStep) {
        const u = isU ? b : a;
        const v = isU ? a : b;
        const x = cx + u * ux + v * vx;
        const y = cy + u * uy + v * vy;
        if (canDrawCell(x, y)) cur.push(+x.toFixed(2), +y.toFixed(2));
        else flush();
      }
      flush();
      idx++;
    }
  };
  emitAxis(true);
  emitAxis(false);
}

// 1) 第一大组团：历阳 — 城北关厢 — 濮集 — 西埠 连片都市核
const [lyCx, lyCy] = ll(31.718, 118.356);
addUrbanGrid({
  cx: lyCx, cy: lyCy, halfU: 17.5, halfV: 13.0, stepU: 1.75, stepV: 1.65,
  angleDeg: -16, arterialEvery: 3,
  namesU: ['历阳东路', '镇淮新街', '和州迎宾大道', '海峰西延路', '外滩中轴'],
  namesV: ['历阳外滩大道', '文昌北延路', '历阳中央大道', '西埠官道', '滨江览胜路'],
});
// 历阳—濮集无缝连片走廊（缝合历阳北关与濮集坊市）
const [lpCx, lpCy] = ll(31.756, 118.368);
addUrbanGrid({
  cx: lpCx, cy: lpCy, halfU: 12.0, halfV: 14.0, stepU: 1.85, stepV: 1.80,
  angleDeg: -14, arterialEvery: 3,
  namesU: ['北关正街', '和濮官道', '濮南横街', '北郊环路'],
  namesV: ['濮历大道', '城北长街', '青溪东路', '北关外路'],
});
// 濮集坊市
const [pjCx, pjCy] = ll(31.788, 118.380);
addUrbanGrid({
  cx: pjCx, cy: pjCy, halfU: 10.5, halfV: 8.5, stepU: 1.85, stepV: 1.85,
  angleDeg: -12, arterialEvery: 3,
  namesU: ['濮集正街', '濮集东路', '濮北横街'],
  namesV: ['濮集长街', '濮集西路', '乌濮官道'],
});
// 西埠安居坊（向东衔接历阳西翼）
const [xbCx, xbCy] = ll(31.768, 118.286);
addUrbanGrid({
  cx: xbCx, cy: xbCy, halfU: 10.5, halfV: 8.5, stepU: 1.85, stepV: 1.85,
  angleDeg: -12, arterialEvery: 3,
  namesU: ['西埠正街', '历西官道', '西埠北郭路', '安居坊街'],
  namesV: ['西埠东路', '西郭路', '西埠书院路'],
});

// 2) 第二大组团：郑蒲关 — 天门港 — 姥桥 — 白桥 连片临港大城
const [zpCx, zpCy] = ll(31.656, 118.352);
addUrbanGrid({
  cx: zpCx, cy: zpCy, halfU: 10.5, halfV: 9.5, stepU: 1.85, stepV: 1.85,
  angleDeg: -10, arterialEvery: 3,
  namesU: ['郑蒲关大道', '太阳河南街', '北港横街'],
  namesV: ['郑蒲长街', '天门北延路', '江北滨水路'],
});
const [tmCx, tmCy] = ll(31.600, 118.318);
addUrbanGrid({
  cx: tmCx, cy: tmCy, halfU: 15.5, halfV: 12.0, stepU: 1.75, stepV: 1.75,
  angleDeg: -8, arterialEvery: 3,
  namesU: ['天门港大道', '郑蒲商埠路', '姥桥正街', '天门南郭路'],
  namesV: ['和州大道南段', '天门渡路', '姥桥长街', '白桥滨江路'],
});
// 白桥南港坊
const [bqCx, bqCy] = ll(31.538, 118.312);
addUrbanGrid({
  cx: bqCx, cy: bqCy, halfU: 8.5, halfV: 7.5, stepU: 1.9, stepV: 1.9,
  angleDeg: -6, arterialEvery: 3,
  namesU: ['白桥正街', '南港横路', '白桥东街'],
  namesV: ['白桥长街', '天白大道', '江堤南路'],
});
// 沈巷实业坊
const [sxCx, sxCy] = ll(31.463, 118.226);
addUrbanGrid({
  cx: sxCx, cy: sxCy, halfU: 9.5, halfV: 8.0, stepU: 1.9, stepV: 1.9,
  angleDeg: 6, arterialEvery: 3,
  namesU: ['沈家巷正街', '兴业坊路', '裕溪南岸路'],
  namesV: ['沈巷中路', '西梁山大道', '沈巷东郭路'],
});
// 功桥转运坊
const [gqCx, gqCy] = ll(31.568, 118.188);
addUrbanGrid({
  cx: gqCx, cy: gqCy, halfU: 6.5, halfV: 5.5, stepU: 2.0, stepV: 2.0,
  angleDeg: 0, arterialEvery: 2,
  namesU: ['功桥官道', '功桥中街'],
  namesV: ['功桥长街', '功桥东路'],
});

// 3) 乌江扩张城（北关口岸大商埠）
const [wjCx, wjCy] = ll(31.849, 118.453);
addUrbanGrid({
  cx: wjCx, cy: wjCy, halfU: 11.5, halfV: 10.5, stepU: 1.8, stepV: 1.8,
  angleDeg: -20, arterialEvery: 3,
  namesU: ['乌江关大道', '霸王渡大街', '霸王祠东路', '乌江西郭路'],
  namesV: ['乌江界河路', '北关长街', '浦乌官道', '乌江南路'],
});

// 4) 环峰（小岘城）扩张城（西翼副中心）
const [xxCx, xxCy] = ll(31.706, 118.099);
addUrbanGrid({
  cx: xxCx, cy: xxCy, halfU: 12.5, halfV: 10.5, stepU: 1.8, stepV: 1.8,
  angleDeg: -6, arterialEvery: 3,
  namesU: ['环峰正街', '小岘署前街', '褒禅西路', '环峰南郭路'],
  namesV: ['小岘长街', '环峰东郭路', '昭关官道', '小岘西环路'],
});

// 5) 运漕古埠新城（沿裕溪河两岸扩张）+ 林头/铜闸节点
const [yxCx, yxCy] = ll(31.423, 118.076);
addUrbanGrid({
  cx: yxCx, cy: yxCy, halfU: 10.5, halfV: 8.5, stepU: 1.85, stepV: 1.85,
  angleDeg: 10, arterialEvery: 3,
  namesU: ['运漕商埠街', '裕溪北岸路', '运漕东街', '漕运新街'],
  namesV: ['运漕古镇街', '裕溪渡路', '运漕西街', '运漕长街'],
});
const [ltCx, ltCy] = ll(31.546, 117.956);
addUrbanGrid({
  cx: ltCx, cy: ltCy, halfU: 6.5, halfV: 5.5, stepU: 2.0, stepV: 2.0,
  angleDeg: -4, arterialEvery: 2,
  namesU: ['林头官道', '林头东街'],
  namesV: ['林头长街', '太湖山北路'],
});
const [tzCx, tzCy] = ll(31.487, 118.075);
addUrbanGrid({
  cx: tzCx, cy: tzCy, halfU: 5.5, halfV: 4.5, stepU: 2.0, stepV: 2.0,
  angleDeg: 2, arterialEvery: 2,
  namesU: ['铜闸正街', '铜闸新街'],
  namesV: ['铜闸长街', '裕溪东路'],
});

// ---------- 输出 ----------
const geo = {
  proj: PB,
  w: W,
  h: H,
  names,
  water: waterOut,
  roads: roadsOut,
  streets: streetsOut.join('!'),
  rail: railOut,
  parks: parksOut,
  reserves: reservesOut,
  woods: woodsOut,
  admin: adminOut,
  places: placesOut,
};

const js = `'use strict';\n// 和州自治共和国全域地理数据（W=${W}, H=${H}, 250 m/格，由 tools/build-geo-hezhou.mjs 从 geo_ms.js 裁剪并沿既有干道延伸加密生成）\n(function (CM) {\n  CM.GEOS = CM.GEOS || {};\n  CM.GEOS.${ID} = ${JSON.stringify(geo)};\n})(window.CM);\n`;
await writeFile(OUT, js, 'utf8');
console.log(JSON.stringify({
  out: path.relative(root, OUT),
  sizeMB: +(Buffer.byteLength(js, 'utf8') / 1048576).toFixed(2),
  grid: `${W}x${H}`,
  box: { w: +BOX.w.toFixed(4), e: +BOX.e.toFixed(4), n: +BOX.n.toFixed(4), s: +BOX.s.toFixed(4) },
  stats,
}, null, 2));
