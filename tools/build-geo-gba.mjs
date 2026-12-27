// 从 tools/osm-cache-gba/*.json 生成粤港澳大湾区全景精简底图 geo_gba.js
// 范围：22.00–23.56N, 112.42–114.52E（约 216 km × 174 km），500 m/格，432 × 348 格
// 严格遵循 js/geo.js 编码协议：
//   · water 面状：[nameId, 'o' + enc(...), 'i' + enc(...)]
//   · water 线状：[nameId, widthNum, enc(...)]
//   · roads：     [nameId, cls, flags, enc(...)]
//   · admin：     [level, nameId, 'o' + enc(...), 'i' + enc(...)]
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE = path.resolve(process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-gba');
const OUT = path.resolve(process.env.CM_OUT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'city-and-metro-bus', 'js', 'geo_gba.js'));
const ID = 'gba';
const BBOX = { s: 22.00, w: 112.42, n: 23.56, e: 114.52 };
const W = 432, H = 348;
const KX = W / (BBOX.e - BBOX.w), KY = H / (BBOX.n - BBOX.s);
const proj = (lat, lon) => [(lon - BBOX.w) * KX, (BBOX.n - lat) * KY];

function enc(flat) {
  let s = '', px = 0, py = 0;
  const put = (v) => {
    let u = v < 0 ? ~(v << 1) : (v << 1);
    while (u >= 32) { s += String.fromCharCode((32 | (u & 31)) + 63); u >>>= 5; }
    s += String.fromCharCode(u + 63);
  };
  for (let k = 0; k + 1 < flat.length; k += 2) {
    const x = Math.round(flat[k] * 64), y = Math.round(flat[k + 1] * 64);
    put(x - px); px = x; put(y - py); py = y;
  }
  return s;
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
      const k = a + i, px = flat[2 * k], py = flat[2 * k + 1];
      const d = Math.abs((px - ax) * dy - (py - ay) * dx) / L;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push([i0, bi], [bi, i1]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(flat[2 * (a + i)], flat[2 * (a + i) + 1]);
  return out;
}
function dp(flat, eps, closedFlag) {
  const n = flat.length / 2;
  if (n <= 3) return Array.from(flat);
  if (!closedFlag) return dpOpen(flat, 0, n - 1, eps);
  let far = 0, best = -1;
  for (let i = 1; i < n - 1; i++) {
    const d = Math.hypot(flat[2 * i] - flat[0], flat[2 * i + 1] - flat[1]);
    if (d > best) { best = d; far = i; }
  }
  const A = dpOpen(flat, 0, far, eps), B = dpOpen(flat, far, n - 1, eps);
  return A.concat(B.slice(2));
}
const geoOf = (g) => {
  const f = new Float64Array(g.length * 2);
  for (let i = 0; i < g.length; i++) { const p = proj(g[i].lat, g[i].lon); f[2 * i] = p[0]; f[2 * i + 1] = p[1]; }
  return f;
};
const closed = (g) => g.length > 2 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
const polyArea = (f) => {
  let a = 0; const n = f.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += (f[2 * j] + f[2 * i]) * (f[2 * j + 1] - f[2 * i + 1]);
  return Math.abs(a / 2);
};
const inBox = (f) => {
  for (let i = 0; i < f.length; i += 2) if (f[i] >= 0 && f[i] <= W && f[i + 1] >= 0 && f[i + 1] <= H) return true;
  return false;
};
// Sutherland-Hodgman 矩形多边形裁剪：返回严格位于 [0, W] × [0, H] 内的闭合扁平坐标数组（首尾闭合）
function clipPoly(flat, xMin = 0, yMin = 0, xMax = W, yMax = H) {
  let pts = [];
  const n = flat.length >> 1;
  for (let i = 0; i < n; i++) pts.push([flat[2 * i], flat[2 * i + 1]]);
  // 去掉末尾重复起点便于统一边遍历
  if (pts.length > 1 && Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 1e-9 && Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1e-9) {
    pts.pop();
  }
  const clipEdge = (list, inside, intersect) => {
    if (!list.length) return [];
    const out = [];
    let s = list[list.length - 1];
    let sIn = inside(s);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const eIn = inside(e);
      if (eIn) {
        if (!sIn) out.push(intersect(s, e));
        out.push(e);
      } else if (sIn) {
        out.push(intersect(s, e));
      }
      s = e; sIn = eIn;
    }
    return out;
  };
  pts = clipEdge(pts, p => p[0] >= xMin, (a, b) => [xMin, a[1] + (b[1] - a[1]) * (xMin - a[0]) / ((b[0] - a[0]) || 1e-12)]);
  pts = clipEdge(pts, p => p[0] <= xMax, (a, b) => [xMax, a[1] + (b[1] - a[1]) * (xMax - a[0]) / ((b[0] - a[0]) || 1e-12)]);
  pts = clipEdge(pts, p => p[1] >= yMin, (a, b) => [a[0] + (b[0] - a[0]) * (yMin - a[1]) / ((b[1] - a[1]) || 1e-12), yMin]);
  pts = clipEdge(pts, p => p[1] <= yMax, (a, b) => [a[0] + (b[0] - a[0]) * (yMax - a[1]) / ((b[1] - a[1]) || 1e-12), yMax]);
  if (pts.length < 3) return [];
  const out = [];
  for (const p of pts) {
    const x = Math.max(xMin, Math.min(xMax, p[0]));
    const y = Math.max(yMin, Math.min(yMax, p[1]));
    if (out.length >= 2 && Math.abs(x - out[out.length - 2]) < 1e-6 && Math.abs(y - out[out.length - 1]) < 1e-6) continue;
    out.push(x, y);
  }
  if (out.length < 6) return [];
  if (Math.abs(out[0] - out[out.length - 2]) > 1e-6 || Math.abs(out[1] - out[out.length - 1]) > 1e-6) {
    out.push(out[0], out[1]);
  }
  return out;
}
// Liang-Barsky 矩形线段裁剪：返回多条严格位于 [0, W] × [0, H] 内的折线段（扁平数组列表）
function clipSeg(x0, y0, x1, y1, xMin = 0, yMin = 0, xMax = W, yMax = H) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const checks = [[-dx, x0 - xMin], [dx, xMax - x0], [-dy, y0 - yMin], [dy, yMax - y0]];
  for (const [p, q] of checks) {
    if (p === 0) { if (q < 0) return null; }
    else {
      const r = q / p;
      if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
      else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
  }
  return [
    Math.max(xMin, Math.min(xMax, x0 + t0 * dx)),
    Math.max(yMin, Math.min(yMax, y0 + t0 * dy)),
    Math.max(xMin, Math.min(xMax, x0 + t1 * dx)),
    Math.max(yMin, Math.min(yMax, y0 + t1 * dy)),
  ];
}
function clipPolyline(flat, xMin = 0, yMin = 0, xMax = W, yMax = H) {
  const segs = [];
  let cur = null;
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const c = clipSeg(flat[i], flat[i + 1], flat[i + 2], flat[i + 3], xMin, yMin, xMax, yMax);
    if (!c) { if (cur && cur.length >= 4) segs.push(cur); cur = null; continue; }
    if (!cur) cur = [c[0], c[1], c[2], c[3]];
    else {
      const lx = cur[cur.length - 2], ly = cur[cur.length - 1];
      if (Math.hypot(c[0] - lx, c[1] - ly) > 1e-4) {
        if (cur.length >= 4) segs.push(cur);
        cur = [c[0], c[1], c[2], c[3]];
      } else {
        if (Math.hypot(c[2] - lx, c[3] - ly) > 1e-5) cur.push(c[2], c[3]);
      }
    }
  }
  if (cur && cur.length >= 4) segs.push(cur);
  return segs;
}
function stitch(segsRaw, directed = false) {
  const segs = segsRaw.filter(g => g && g.length >= 2).map(g => g.slice());
  const key = (pt) => pt.lat.toFixed(5) + ',' + pt.lon.toFixed(5);
  const rings = [];
  while (segs.length) {
    const cur = segs.pop();
    let changed = true;
    while (changed && key(cur[0]) !== key(cur[cur.length - 1])) {
      changed = false;
      const ks = key(cur[0]), ke = key(cur[cur.length - 1]);
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], ss = key(s[0]), se = key(s[s.length - 1]);
        if (ke === ss) { cur.push(...s.slice(1)); segs.splice(i, 1); changed = true; break; }
        if (ks === se) { cur.unshift(...s.slice(0, -1)); segs.splice(i, 1); changed = true; break; }
        if (!directed) {
          if (ke === se) { cur.push(...s.slice(0, -1).reverse()); segs.splice(i, 1); changed = true; break; }
          if (ks === ss) { cur.unshift(...s.slice(1).reverse()); segs.splice(i, 1); changed = true; break; }
        }
      }
    }
    rings.push(cur);
  }
  return rings;
}
const loadOpt = async (name) => {
  try { return (JSON.parse(await readFile(path.join(CACHE, name + '.json'), 'utf8'))).elements || []; }
  catch { return []; }
};
const pickZh = (tags) => {
  if (!tags) return '';
  let s = tags['name:zh-Hans'] || tags['name:zh'] || tags['name'] || '';
  s = String(s).split(/[\/（(]/)[0].trim();
  return /[\u4e00-\u9fa5]/.test(s) ? s : '';
};

const names = [''];
const nameIdx = new Map();
const nid = (nm) => {
  if (!nm) return 0;
  let id = nameIdx.get(nm);
  if (id == null) { id = names.length; names.push(nm); nameIdx.set(nm, id); }
  return id;
};

// 1. 水域（严格对齐 js/geo.js 协议）
const water = [];
const waterRaw = await loadOpt('water');
const waterRelRaw = await loadOpt('waterRel');
const waterwayRaw = await loadOpt('waterway');
const coastRaw = await loadOpt('coastline');

for (const e of waterRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
  const fRaw = geoOf(e.geometry);
  if (!inBox(fRaw)) continue;
  const f = clipPoly(fRaw);
  if (f.length < 8 || polyArea(f) < (!(e.tags && e.tags.name) ? 0.28 : 0.08)) continue;
  const s = enc(dp(f, 0.06, true));
  if (s.length > 6) water.push([nid(pickZh(e.tags)), 'o' + s]);
}
for (const e of waterRelRaw) {
  if (e.type !== 'relation' || !e.members) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role)).map(m => m.geometry);
  const inner = e.members.filter(m => m.type === 'way' && m.role === 'inner').map(m => m.geometry);
  const row = [nid(pickZh(e.tags))];
  for (const ring of stitch(outer)) {
    const fRaw = geoOf(ring); if (!inBox(fRaw)) continue;
    const f = clipPoly(fRaw); if (f.length < 8 || polyArea(f) < 0.1) continue;
    const s = enc(dp(f, 0.06, true)); if (s.length > 6) row.push('o' + s);
  }
  for (const ring of stitch(inner)) {
    const fRaw = geoOf(ring); if (!inBox(fRaw)) continue;
    const f = clipPoly(fRaw); if (f.length < 8 || polyArea(f) < 0.08) continue;
    const s = enc(dp(f, 0.06, true)); if (s.length > 6) row.push('i' + s);
  }
  if (row.length > 1) water.push(row);
}

// 1b. 南海 / 珠江口 / 伶仃洋海洋面：按 OSM natural=coastline（左陆右海）拼接
//     闭合海岛环作为 'i' 内洞扣出；跨越边界的大陆主岸线沿图幅四边顺/逆时针精确闭合生成 'o' 海洋外环
const coastSegs = coastRaw.filter(e => e.type === 'way' && e.geometry && e.geometry.length >= 2).map(e => e.geometry);
const coastRings = stitch(coastSegs, true);
const seaOuters = [];
const seaIslands = [];
const polyWaterRings = []; // 供 1c 栅格化面状水域掩膜使用
for (const e of waterRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !closed(e.geometry)) continue;
  const f = clipPoly(geoOf(e.geometry));
  if (f.length < 8 || polyArea(f) < (!(e.tags && e.tags.name) ? 0.28 : 0.08)) continue;
  polyWaterRings.push(f);
}
for (const e of waterRelRaw) {
  if (e.type !== 'relation' || !e.members) continue;
  const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role)).map(m => m.geometry);
  for (const ring of stitch(outer)) {
    const f = clipPoly(geoOf(ring)); if (f.length < 8 || polyArea(f) < 0.1) continue;
    polyWaterRings.push(f);
  }
}

const clampPt = (x, y) => [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];
// 计算点在图幅矩形周长上的位置参数（顺时针：上 0..W, 右 W..W+H, 下 W+H..2W+H, 左 2W+H..2W+2H）
const perim = 2 * (W + H);
const edgeParam = (x, y) => {
  const cx = Math.max(0, Math.min(W, x)), cy = Math.max(0, Math.min(H, y));
  const dT = cy, dR = W - cx, dB = H - cy, dL = cx;
  const m = Math.min(dT, dR, dB, dL);
  if (m === dT) return cx;
  if (m === dR) return W + cy;
  if (m === dB) return W + H + (W - cx);
  return 2 * W + H + (H - cy);
};
const CORNERS = [
  { t: 0, p: [0, 0] },
  { t: W, p: [W, 0] },
  { t: W + H, p: [W, H] },
  { t: 2 * W + H, p: [0, H] },
];
const appendBorderCW = (poly, xEnd, yEnd, xStart, yStart) => {
  const [ex, ey] = clampPt(xEnd, yEnd), [sx, sy] = clampPt(xStart, yStart);
  poly.push(ex, ey);
  let t0 = edgeParam(ex, ey), t1 = edgeParam(sx, sy);
  if (t1 < t0) t1 += perim;
  const cands = [];
  for (const c of CORNERS) {
    let ct = c.t;
    while (ct < t0) ct += perim;
    if (ct > t0 + 0.5 && ct < t1 - 0.5) cands.push({ ct, p: c.p });
  }
  cands.sort((a, b) => a.ct - b.ct);
  for (const c of cands) poly.push(c.p[0], c.p[1]);
  poly.push(sx, sy);
};

for (const g of coastRings) {
  const f = geoOf(g);
  if (!inBox(f)) continue;
  const isC = closed(g);
  if (isC) {
    const fc = clipPoly(f);
    if (fc.length < 8 || polyArea(fc) < 0.12) continue;
    const s = enc(dp(fc, 0.08, true));
    if (s.length > 6) seaIslands.push('i' + s);
  } else if (f.length >= 16) {
    const x0 = f[0], y0 = f[1], x1 = f[f.length - 2], y1 = f[f.length - 1];
    const spanX = Math.abs(x1 - x0);
    if (spanX > W * 0.25 || (Math.min(x0, x1) < 20 && Math.max(x0, x1) > W - 20) || (Math.max(y0, y1) > H - 20)) {
      const poly = Array.from(dp(f, 0.08, false));
      const px0 = poly[0], py0 = poly[1], px1 = poly[poly.length - 2], py1 = poly[poly.length - 1];
      // 按主方向沿矩形边界闭合（保证海洋落在南/东侧而不是斜切穿越大陆）
      if (px1 >= px0) {
        appendBorderCW(poly, px1, py1, px0, py0);
      } else {
        // 反向岸线：同样顺时针闭合但先反转到西→东
        const rev = [];
        for (let i = poly.length - 2; i >= 0; i -= 2) rev.push(poly[i], poly[i + 1]);
        appendBorderCW(rev, rev[rev.length - 2], rev[rev.length - 1], rev[0], rev[1]);
        poly.length = 0; poly.push(...rev);
      }
      const clipped = clipPoly(poly);
      if (clipped.length >= 8) {
        const s = enc(clipped);
        if (s.length > 10) { seaOuters.push('o' + s); polyWaterRings.push(Float64Array.from(clipped)); }
      }
    }
  }
}
if (seaOuters.length) {
  water.push([nid('南海'), ...seaOuters, ...seaIslands]);
} else if (seaIslands.length) {
  console.warn('WARN: no spanning mainland coastline found; seaIslands =', seaIslands.length);
}

// 1c. 线状河流（第二项必须是数值宽度）
// 先栅格化面状水域到 2× 精度掩膜（864 × 696），跳过已落在面状水域内部 >= 55% 的重叠河段
const MS = 2, MW = W * MS, MH = H * MS;
const wMask = new Uint8Array(MW * MH);
const fillPolyMask = (flat) => {
  const n = flat.length >> 1;
  if (n < 3) return;
  let y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < n; i++) {
    const y = flat[2 * i + 1] * MS;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const j0 = Math.max(0, Math.floor(y0)), j1 = Math.min(MH - 1, Math.ceil(y1));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const y = j + 0.5;
    xs.length = 0;
    for (let i = 0, k = n - 1; i < n; k = i++) {
      const yi = flat[2 * i + 1] * MS, yk = flat[2 * k + 1] * MS;
      if ((yi > y) !== (yk > y)) {
        const xi = flat[2 * i] * MS, xk = flat[2 * k] * MS;
        xs.push(xi + (y - yi) * (xk - xi) / (yk - yi));
      }
    }
    xs.sort((a, b) => a - b);
    for (let m = 0; m + 1 < xs.length; m += 2) {
      const i0 = Math.max(0, Math.floor(xs[m])), i1 = Math.min(MW - 1, Math.ceil(xs[m + 1]));
      const rowOff = j * MW;
      for (let i = i0; i <= i1; i++) wMask[rowOff + i] = 1;
    }
  }
};
for (const f of polyWaterRings) fillPolyMask(f);

let wwKept = 0, wwSkipped = 0;
for (const e of waterwayRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
  if (e.tags && e.tags.waterway && e.tags.waterway !== 'river') continue;
  const fRaw = geoOf(e.geometry);
  for (const f of clipPolyline(fRaw)) {
    // 按采样点检查落在面状水域内的比例
    let samples = 0, hits = 0;
    for (let i = 0; i + 1 < f.length; i += 2) {
      const mx = Math.floor(f[i] * MS), my = Math.floor(f[i + 1] * MS);
      if (mx >= 0 && mx < MW && my >= 0 && my < MH) {
        samples++;
        if (wMask[my * MW + mx]) hits++;
      }
    }
    if (samples > 0 && hits / samples >= 0.55) { wwSkipped++; continue; }
    const zh = pickZh(e.tags);
    const wCell = zh ? 0.06 : 0.04;
    const s = enc(dp(f, 0.08, false));
    if (s.length >= 4) { water.push([nid(zh), wCell, s]); wwKept++; }
  }
}
console.log(`waterways: kept=${wwKept}, skippedOverlap=${wwSkipped}`);

// 2. 精简路网（严格对齐 js/geo.js L72：[nameId, cls, flags, enc]，全部裁剪到 [0, W] × [0, H]）
const roadsRaw = await loadOpt('roads');
const CLS = { motorway: 4, trunk: 3, primary: 2 };
const roadsOut = [];
for (const e of roadsRaw) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 2 || !e.tags) continue;
  const cls = CLS[e.tags.highway];
  if (!cls) continue;
  const fRaw = geoOf(e.geometry);
  const zh = pickZh(e.tags);
  // 桥梁/隧道标记：OSM 中跨海引桥常标 bridge=viaduct / 斜拉桥等非 'no' 值；统一识别所有非空且非 'no' 的 bridge / tunnel（港珠澳大桥断点修复）
  const isBridge = e.tags.bridge != null && String(e.tags.bridge).toLowerCase() !== 'no' && String(e.tags.bridge).toLowerCase() !== 'false';
  const isTunnel = e.tags.tunnel != null && String(e.tags.tunnel).toLowerCase() !== 'no' && String(e.tags.tunnel).toLowerCase() !== 'false';
  const flags = (isBridge ? 1 : 0) | (isTunnel ? 2 : 0);
  for (const f of clipPolyline(fRaw)) {
    if (!zh && cls === 2) {
      let L = 0; for (let i = 2; i < f.length; i += 2) L += Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]);
      if (L < 0.35) continue;
    }
    const s = enc(dp(f, 0.08, false));
    if (s.length < 4) continue;
    roadsOut.push([nid(zh), cls, flags, s]);
  }
}

// 3. 行政边界（严格裁剪到 [0, W] × [0, H]；七城导出区县级 level=6，其余导出市/特区级 level=6）
const adminRaw = await loadOpt('admin');
const adminOut = [];
const GBA_WHOLE_CITIES = new Set(['东莞市', '中山市', '香港', '清远市', '河源市', '云浮市']);
const GBA_DISTRICTS = new Set([
  // 广州 11 区
  '越秀区', '海珠区', '荔湾区', '天河区', '白云区', '黄埔区', '番禺区', '花都区', '南沙区', '增城区', '从化区',
  // 深圳 9 区
  '福田区', '罗湖区', '南山区', '盐田区', '宝安区', '龙华区', '龙岗区', '光明区', '坪山区',
  // 佛山 5 区
  '禅城区', '南海区', '顺德区', '三水区', '高明区',
  // 珠海 3 区
  '香洲区', '斗门区', '金湾区',
  // 江门 7 区县
  '蓬江区', '江海区', '新会区', '鹤山市', '开平市', '台山市', '恩平市',
  // 惠州 5 区县
  '惠城区', '惠阳区', '博罗县', '惠东县', '龙门县',
  // 肇庆 5 区县
  '端州区', '鼎湖区', '高要区', '四会市', '广宁县',
]);
const MACAU_PARISHES = new Set([
  '花地玛堂区', '花王堂区', '大堂区', '望德堂区', '风顺堂区',
  '嘉模堂区', '路氹填海区', '圣方济各堂区',
]);
const adminSeen = new Map();
const pushAdminRings = (rel, targetName, minArea = 0.02, eps = 0.12) => {
  const outer = rel.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role)).map(m => m.geometry);
  const inner = rel.members.filter(m => m.type === 'way' && m.role === 'inner').map(m => m.geometry);
  const row = adminSeen.get(targetName) || [6, nid(targetName)];
  for (const ring of stitch(outer)) {
    const f = clipPoly(geoOf(ring)); if (f.length < 8 || polyArea(f) < minArea) continue;
    const s = enc(dp(f, eps, true)); if (s.length > 6) row.push('o' + s);
  }
  for (const ring of stitch(inner)) {
    const f = clipPoly(geoOf(ring)); if (f.length < 8 || polyArea(f) < minArea) continue;
    const s = enc(dp(f, eps, true)); if (s.length > 6) row.push('i' + s);
  }
  if (!adminSeen.has(targetName) && row.length > 2) { adminSeen.set(targetName, row); adminOut.push(row); }
};
for (const e of adminRaw) {
  if (e.type !== 'relation' || !e.members || !e.tags) continue;
  const nm = pickZh(e.tags);
  if (!nm) continue;
  const lv = Number(e.tags.admin_level || 6);
  if (MACAU_PARISHES.has(nm) && lv === 6) {
    pushAdminRings(e, nm, 0.005, 0.08);
  } else if (GBA_DISTRICTS.has(nm) && lv === 6) {
    pushAdminRings(e, nm);
  } else if (GBA_WHOLE_CITIES.has(nm) && lv <= 5) {
    pushAdminRings(e, nm);
  }
}
// 优先把澳门 8 个堂区与香港排在前面，避免珠海香洲等广域海界多边形抢占边界格
adminOut.sort((a, b) => {
  const rank = (r) => {
    const nm = names[r[1]];
    if (MACAU_PARISHES.has(nm)) return 0;
    if (nm === '香港') return 1;
    return 2;
  };
  return rank(a) - rank(b);
});
console.log(`admin units: ${adminOut.length} ->`, adminOut.map(r => names[r[1]]).join(', '));

// 3b. 山林与自然保护区（strictly clipped to [0, W] × [0, H]）
const buildPolyLayer = (raw, minArea, eps) => {
  const out = [];
  for (const e of raw) {
    if (e.type === 'way' && e.geometry && e.geometry.length >= 4 && closed(e.geometry)) {
      const fRaw = geoOf(e.geometry);
      if (!inBox(fRaw)) continue;
      const f = clipPoly(fRaw);
      if (f.length < 8 || polyArea(f) < minArea) continue;
      const s = enc(dp(f, eps, true));
      if (s.length > 6) out.push([nid(pickZh(e.tags)), 'o' + s]);
    } else if (e.type === 'relation' && e.members) {
      const outer = e.members.filter(m => m.type === 'way' && (m.role === 'outer' || !m.role)).map(m => m.geometry);
      const inner = e.members.filter(m => m.type === 'way' && m.role === 'inner').map(m => m.geometry);
      const row = [nid(pickZh(e.tags))];
      for (const ring of stitch(outer)) {
        const fRaw = geoOf(ring); if (!inBox(fRaw)) continue;
        const f = clipPoly(fRaw); if (f.length < 8 || polyArea(f) < minArea) continue;
        const s = enc(dp(f, eps, true)); if (s.length > 6) row.push('o' + s);
      }
      for (const ring of stitch(inner)) {
        const fRaw = geoOf(ring); if (!inBox(fRaw)) continue;
        const f = clipPoly(fRaw); if (f.length < 8 || polyArea(f) < minArea * 0.6) continue;
        const s = enc(dp(f, eps, true)); if (s.length > 6) row.push('i' + s);
      }
      if (row.length > 1) out.push(row);
    }
  }
  return out;
};
const reservesOut = buildPolyLayer(await loadOpt('reserves'), 0.20, 0.12);
const woodsOut = buildPolyLayer(await loadOpt('woods'), 0.35, 0.14);
console.log(`reserves: ${reservesOut.length}, woods: ${woodsOut.length}`);

// 4. 地名（城市、区县、重点城镇、机场）
const placesRaw = await loadOpt('places');
const placesOut = [];
const used = new Set();
const cellBest = new Map();
const putPlace = (name, x, y, type, rank) => {
  if (!name || name.length < 2 || name.length > 10) return;
  if (x < 2 || y < 2 || x > W - 2 || y > H - 2) return;
  const k = Math.round(x / 4) + ',' + Math.round(y / 4);
  const cur = cellBest.get(k);
  if (cur && cur.rank >= rank) return;
  if (used.has(name) && (!cur || cur.row[0] !== name)) return;
  if (cur) { const i = placesOut.indexOf(cur.row); if (i >= 0) placesOut.splice(i, 1); used.delete(cur.row[0]); }
  const row = [name, +x.toFixed(2), +y.toFixed(2), type];
  cellBest.set(k, { rank, row }); placesOut.push(row); used.add(name);
};
for (const e of placesRaw) {
  if (!e.tags) continue;
  const lat = e.lat != null ? e.lat : (e.center && e.center.lat);
  const lon = e.lon != null ? e.lon : (e.center && e.center.lon);
  if (lat == null || lon == null) continue;
  const p = proj(lat, lon);
  const nm = pickZh(e.tags);
  if (!nm) continue;
  if (e.tags.aeroway === 'aerodrome') {
    if (/(白云|宝安|香港国际|澳门国际|金湾|平潭|惠州)/.test(nm)) putPlace(nm, p[0], p[1], 2, 4);
    continue;
  }
  const pl = e.tags.place;
  const rk = pl === 'city' ? 4 : (pl === 'city_district' || pl === 'borough' ? 3 : 1);
  putPlace(nm, p[0], p[1], 2, rk);
}
// 手工保底 11 核心城市与 4 大空港
const CORE_PLACES = [
  ['广州', 23.1291, 113.2644, 5], ['深圳', 22.5431, 114.0579, 5], ['香港', 22.2800, 114.1588, 5], ['澳门', 22.1987, 113.5439, 5],
  ['佛山', 23.0215, 113.1214, 4], ['东莞', 23.0207, 113.7518, 4], ['珠海', 22.2707, 113.5767, 4], ['中山', 22.5176, 113.3926, 4],
  ['惠州', 23.1118, 114.4162, 4], ['江门', 22.5787, 113.0819, 4], ['肇庆', 23.0472, 112.4651, 4],
  ['广州白云机场', 23.3924, 113.2988, 4], ['深圳宝安机场', 22.6393, 113.8107, 4],
  ['香港国际机场', 22.3080, 113.9185, 4], ['澳门国际机场', 22.1496, 113.5915, 4],
];
for (const [nm, lat, lon, rk] of CORE_PLACES) {
  const p = proj(lat, lon);
  putPlace(nm, p[0], p[1], 2, rk);
}

const body = `'use strict';
// 由 OpenStreetMap 数据生成（© OpenStreetMap 贡献者，ODbL）。坐标为游戏格（500 m），折线为增量编码，1/64 格精度。
// 范围：粤港澳大湾区全景（广·深·港·澳·佛·莞·珠·中·惠·江·肇），${W} × ${H} 格（约 ${Math.round(W * 0.5)} km × ${Math.round(H * 0.5)} km）。
(function (CM) {
  (CM.GEOS = CM.GEOS || {}).${ID} = {
    proj: ${JSON.stringify({ lon0: +BBOX.w.toFixed(12), lat0: +BBOX.n.toFixed(12), kx: +KX.toFixed(2), ky: +KY.toFixed(2) })},
    w: ${W},
    h: ${H},
    names: ${JSON.stringify(names)},
    water: [
${water.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    roads: [
${roadsOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    streets: "",
    rail: [],
    parks: [],
    reserves: [
${reservesOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    woods: [
${woodsOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    admin: [
${adminOut.map(r => '      ' + JSON.stringify(r)).join(',\n')}
    ],
    places: ${JSON.stringify(placesOut)}
  };
})(window.CM);
`;
await writeFile(OUT, body);

// 解码越界审计：确保 water / roads / admin 无任何顶点超出 [0, W] × [0, H]（容差 0.05 格，1/64=0.0156 量化精度）
function dec(s) {
  const out = []; let i = 0, x = 0, y = 0;
  const get = () => {
    let shift = 0, res = 0, b;
    do { b = s.charCodeAt(i++) - 63; res |= (b & 31) << shift; shift += 5; } while (b >= 32);
    return (res & 1) ? ~(res >> 1) : (res >> 1);
  };
  while (i < s.length) { x += get(); y += get(); out.push(x / 64, y / 64); }
  return out;
}
let outOfBounds = 0;
const checkStr = (s) => {
  const f = dec(s);
  for (let i = 0; i + 1 < f.length; i += 2) {
    if (f[i] < -0.05 || f[i] > W + 0.05 || f[i + 1] < -0.05 || f[i + 1] > H + 0.05) outOfBounds++;
  }
};
for (const r of water) {
  if (typeof r[1] === 'number') checkStr(r[2]);
  else for (let k = 1; k < r.length; k++) checkStr(r[k].slice(1));
}
for (const r of roadsOut) checkStr(r[3]);
for (const r of reservesOut) for (let k = 1; k < r.length; k++) checkStr(r[k].slice(1));
for (const r of woodsOut) for (let k = 1; k < r.length; k++) checkStr(r[k].slice(1));
for (const r of adminOut) for (let k = 2; k < r.length; k++) checkStr(r[k].slice(1));

console.log(JSON.stringify({
  out: OUT, MB: (body.length / 1048576).toFixed(2),
  names: names.length, water: water.length, seaOuters: seaOuters.length, seaIslands: seaIslands.length,
  roads: roadsOut.length, reserves: reservesOut.length, woods: woodsOut.length, admin: adminOut.length, places: placesOut.length, outOfBounds,
}));
if (outOfBounds > 0) process.exit(1);
