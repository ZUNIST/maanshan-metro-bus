// 新图加载优化：把辖区外（passOnly 片区，不能设站）的道路、步行街巷与铁路从 geo_*.js 里裁掉。
// 掩码由 tools/dump-mask.mjs 在游戏里导出（与引擎判断「能否建设」完全一致），多张图共用一份 geo 时取并集。
//
// 用法：
//   node tools/prune-geo.mjs --dry            # 只统计，不写文件
//   node tools/prune-geo.mjs ms,w u,cz        # 指定要处理的 geo（默认全部新图）
//   node tools/prune-geo.mjs --pad=3          # 辖区外扩多少格仍保留（默认 3 格 ≈ 750 m）
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const padArg = args.find(a => a.startsWith('--pad='));
const PAD = padArg ? Math.max(0, parseInt(padArg.slice(6), 10) || 0) : 3;
const only = (args.find(a => !a.startsWith('--')) || '').split(',').filter(Boolean);

// geo 文件 → 使用它的地图
const USERS = {
  ms: ['ms', 'ms27', 'ms30', 'mshx'],
  hx: ['hx', 'hx27'],
  msnj: ['msnj'],
  nj: ['nj'],
  njall: ['njall'],
  wu: ['wu', 'wu27', 'wutl'],
  cz: ['cz'],
};

function dec(s, from) {
  const out = [];
  let i = from || 0, x = 0, y = 0;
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

function loadMask(map) {
  const f = path.join(ROOT, 'tools/masks', map + '.json');
  if (!fs.existsSync(f)) return null;
  const o = JSON.parse(fs.readFileSync(f, 'utf8'));
  const buf = Buffer.from(o.b64, 'base64');
  const n = o.w * o.h;
  const bits = new Uint8Array(n);
  for (let c = 0; c < n; c++) bits[c] = (buf[c >> 3] >> (c & 7)) & 1;
  return { w: o.w, h: o.h, bits, ownPct: o.ownPct };
}

// 方形膨胀：辖区外扩 pad 格仍算「保留」，让跨边界的路不断在半路
function dilate(w, h, m, pad) {
  if (!pad) return m;
  const out = new Uint8Array(w * h), tmp = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const b = j * w; let cnt = 0;
    for (let i = 0; i <= pad && i < w; i++) cnt += m[b + i];
    for (let i = 0; i < w; i++) {
      tmp[b + i] = cnt ? 1 : 0;
      if (i + pad + 1 < w) cnt += m[b + i + pad + 1];
      if (i - pad >= 0) cnt -= m[b + i - pad];
    }
  }
  for (let i = 0; i < w; i++) {
    let cnt = 0;
    for (let j = 0; j <= pad && j < h; j++) cnt += tmp[j * w + i];
    for (let j = 0; j < h; j++) {
      out[j * w + i] = cnt ? 1 : 0;
      if (j + pad + 1 < h) cnt += tmp[(j + pad + 1) * w + i];
      if (j - pad >= 0) cnt -= tmp[(j - pad) * w + i];
    }
  }
  return out;
}

const keepWay = function (mask, w, h, pts) {
  for (let k = 0; k + 1 < pts.length; k += 2) {
    const x = Math.floor(pts[k]), y = Math.floor(pts[k + 1]);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    if (mask[y * w + x]) return true;
  }
  return false;
};

const ids = only.length ? only : Object.keys(USERS);
const rows = [];
for (const id of ids) {
  const file = path.join(ROOT, 'js/geo_' + id + '.js');
  if (!fs.existsSync(file)) { console.log(id, '文件不存在'); continue; }
  const users = USERS[id] || [id];
  let mask = null, W = 0, H = 0;
  for (const m of users) {
    const k = loadMask(m);
    if (!k) continue;
    if (!mask) { mask = k.bits; W = k.w; H = k.h; continue; }
    if (k.w !== W || k.h !== H) { console.log(id, '掩码尺寸不一致：' + m); continue; }
    for (let c = 0; c < mask.length; c++) mask[c] |= k.bits[c];
  }
  if (!mask) { console.log(id, '缺少掩码（先跑 tools/dump-mask.mjs）'); continue; }
  mask = dilate(W, H, mask, PAD);

  const src = fs.readFileSync(file, 'utf8');
  const ctx = { CM: { GEOS: {} } }; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { timeout: 60000 });
  const G = ctx.CM.GEOS[id];
  if (!G) { console.log(id, '解析失败'); continue; }
  if (G.w && (G.w !== W || G.h !== H)) { console.log(id, 'geo 与掩码尺寸不一致', G.w, G.h, W, H); continue; }

  const before = fs.statSync(file).size;
  const oldRoads = G.roads.length, oldRail = G.rail.length;
  const st = G.streets ? G.streets.split('!') : null;
  const oldStreets = st ? st.length : 0;

  G.roads = G.roads.filter(r => keepWay(mask, W, H, dec(r[3])));
  G.rail = G.rail.filter(r => keepWay(mask, W, H, dec(r[2])));
  if (st) {
    const kept = st.filter(s => keepWay(mask, W, H, dec(s)));
    G.streets = kept.join('!');
  }
  const head = src.slice(0, src.indexOf('\n(function (CM)') + 1);
  const body = "'use strict';\n" + head.slice(head.indexOf('//')) +
    '// 加载优化（v4.18）：辖区外（passOnly 片区，不能设站）的道路与铁路已裁掉，跨边界的路段按 3 格缓冲保留。\n' +
    '(function (CM) {\n  (CM.GEOS = CM.GEOS || {}).' + id + ' = ' + JSON.stringify(G) + ';\n})(window.CM);\n';
  const after = Buffer.byteLength(body);
  const pct = v => (100 * v).toFixed(1) + '%';
  console.log('== ' + id, '(' + users.join('/') + ')', W + 'x' + H, '辖区 ' + pct(mask.filter(Boolean).length / (W * H)) + '（含 ' + PAD + ' 格缓冲）');
  console.log('   道路 ' + oldRoads + ' → ' + G.roads.length + '（-' + pct(1 - G.roads.length / oldRoads) + '）' +
    '  步行街巷 ' + oldStreets + ' → ' + (st ? G.streets.split('!').length : 0) +
    '  铁路 ' + oldRail + ' → ' + G.rail.length);
  console.log('   文件 ' + (before / 1048576).toFixed(2) + 'MB → ' + (after / 1048576).toFixed(2) + 'MB（-' + pct(1 - after / before) + '）');
  rows.push([id, before, after, oldRoads, G.roads.length]);
  if (!dry) fs.writeFileSync(file, body);
}
if (!dry) {
  const tb = rows.reduce((n, r) => n + r[1], 0), ta = rows.reduce((n, r) => n + r[2], 0);
  console.log('\n合计 ' + (tb / 1048576).toFixed(2) + 'MB → ' + (ta / 1048576).toFixed(2) + 'MB（-' + (100 * (1 - ta / tb)).toFixed(1) + '%）');
  console.log('下一步：node scripts/rebuild-geo-index.mjs && node scripts/sim-stamp.mjs && node scripts/verify-game.mjs --write');
} else {
  console.log('\n（--dry，未写入）');
}
