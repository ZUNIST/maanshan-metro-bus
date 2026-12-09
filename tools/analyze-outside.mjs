// 分析：各地图「辖区外要素」占比（用于决定加载优化能省多少）
import fs from 'node:fs';
import vm from 'node:vm';
const DIR = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus';
const IDS = process.argv.slice(2).length ? process.argv.slice(2) : ['ms', 'ms27', 'ms30', 'hx', 'hx27', 'mshx', 'msnj', 'nj', 'njall', 'wu', 'wu27', 'wutl', 'cz'];
const MAN = JSON.parse(fs.readFileSync(DIR + '/game-manifest.json', 'utf8'));
const dim = {}; for (const m of MAN.maps) dim[m.id] = [m.width, m.height];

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
function adminPolys(rows, names) {
  const out = [];
  for (const row of rows) {
    const lv = row[0];
    const f = { lv, name: names[row[1]] || '', rings: [] };
    for (let k = 2; k < row.length; k++) {
      const s = row[k];
      if (typeof s !== 'string') continue;
      f.rings.push({ outer: s[0] === 'o', p: dec(s, 1) });
    }
    out.push(f);
  }
  return out;
}
// 扫描线填充（每环按奇偶，环之间取并）
function fillMask(W, H, polys) {
  const m = new Uint8Array(W * H);
  for (const f of polys) for (const r of f.rings) {
    const p = r.p, n = p.length / 2;
    if (n < 3) continue;
    let ymin = 1e9, ymax = -1e9;
    for (let i = 0; i < n; i++) { const y = p[2 * i + 1]; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
    const y0 = Math.max(0, Math.floor(ymin)), y1 = Math.min(H - 1, Math.ceil(ymax));
    const xs = [];
    for (let j = y0; j <= y1; j++) {
      const yc = j + 0.5; xs.length = 0;
      for (let i = 0; i < n; i++) {
        const a = i, b = (i + 1) % n;
        const ay = p[2 * a + 1], by = p[2 * b + 1];
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
          const ax = p[2 * a], bx = p[2 * b];
          xs.push(ax + (yc - ay) / (by - ay) * (bx - ax));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = xa; x <= xb; x++) m[j * W + x] = 1;
      }
    }
  }
  return m;
}
// 距离膨胀（两遍 chamfer，单位=格）
function dilate(W, H, m, r) {
  const d = new Float32Array(W * H).fill(1e9);
  for (let i = 0; i < W * H; i++) if (m[i]) d[i] = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i; let v = d[k];
    if (i > 0) v = Math.min(v, d[k - 1] + 1); if (j > 0) v = Math.min(v, d[k - W] + 1);
    if (i > 0 && j > 0) v = Math.min(v, d[k - W - 1] + 1.414); if (i < W - 1 && j > 0) v = Math.min(v, d[k - W + 1] + 1.414);
    d[k] = v;
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i; let v = d[k];
    if (i < W - 1) v = Math.min(v, d[k + 1] + 1); if (j < H - 1) v = Math.min(v, d[k + W] + 1);
    if (i < W - 1 && j < H - 1) v = Math.min(v, d[k + W + 1] + 1.414); if (i > 0 && j < H - 1) v = Math.min(v, d[k + W - 1] + 1.414);
    d[k] = v;
  }
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (d[i] <= r) out[i] = 1;
  return out;
}

for (const id of IDS) {
  const gf = DIR + '/js/geo_' + id + '.js', df = DIR + '/js/data_' + id + '.js';
  if (!fs.existsSync(gf) || !fs.existsSync(df)) { console.log(id, 'MISSING'); continue; }
  const ctx = { CM: { GEOS: {} } }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(gf, 'utf8'), ctx);
  const G = ctx.CM.GEOS[id];
  const [W, H] = dim[id] || [0, 0];
  const txt = fs.readFileSync(df, 'utf8');
  // 片区的 district 名单：同一条 region 行里没有 passOnly 的算本图辖区
  const own = new Set(), pass = new Set();
  for (const line of txt.split(/\r?\n/)) {
    const m = /district:\s*\[([^\]]*)\]/.exec(line);
    if (!m) continue;
    const names = [...m[1].matchAll(/'([^']*)'/g)].map(x => x[1]);
    const tgt = /passOnly/.test(line) ? pass : own;
    for (const n of names) tgt.add(n);
  }
  const polys = adminPolys(G.admin || [], G.names);
  const lvStat = {};
  for (const f of polys) lvStat[f.lv] = (lvStat[f.lv] || 0) + 1;
  const useOwn = polys.filter(f => (f.lv === 6 || f.lv === 7) && own.has(f.name));
  const usePass = polys.filter(f => (f.lv === 6 || f.lv === 7) && pass.has(f.name));
  if (!useOwn.length) { console.log('==', id, 'no own-admin poly; own=', [...own].slice(0, 8).join('/'), 'levels=', JSON.stringify(lvStat)); continue; }
  const mask = fillMask(W, H, useOwn);
  const maskP = fillMask(W, H, usePass);
  let mc = 0, pc = 0; for (let i = 0; i < W * H; i++) { if (mask[i]) mc++; if (maskP[i]) pc++; }
  const buf = dilate(W, H, mask, 6);   // 6 格 ≈ 1.5 km 缓冲
  let bc = 0; for (let i = 0; i < W * H; i++) if (buf[i]) bc++;
  const inv = [], out = [];
  const hit = (p, m) => { for (let i = 0; i < p.length; i += 2) { const x = Math.floor(p[i]), y = Math.floor(p[i + 1]); if (x < 0 || y < 0 || x >= W || y >= H) continue; if (m[y * W + x]) return true; } return false; };
  let rk = 0, rd = 0, rkk = 0, rdd = 0, railIn = 0, railOut = 0;
  for (const r of G.roads) { const p = dec(r[3]); rk += p.length / 2; if (hit(p, mask)) { rd++; rkk += p.length / 2; } }
  for (const r of G.rail) { const p = dec(r[2]); if (hit(p, mask)) railIn++; else railOut++; }
  const st = G.streets ? G.streets.split('!') : [];
  let stIn = 0, stOut = 0; for (const s of st) { const p = dec(s); if (hit(p, mask)) stIn++; else stOut++; }
  const pct = v => (100 * v).toFixed(1) + '%';
  console.log('==', id, W + 'x' + H, 'geo', (fs.statSync(gf).size / 1048576).toFixed(2) + 'MB',
    'own', useOwn.length, 'pass', usePass.length,
    'mask', pct(mc / (W * H)), 'passMask', pct(pc / (W * H)), 'buf6', pct(bc / (W * H)));
  console.log('   roads', G.roads.length, 'in', rd, '(' + pct(rd / G.roads.length) + ')', 'pts', rk, 'inPts', rkk, '(' + pct(rkk / (rk || 1)) + ')');
  console.log('   rail', G.rail.length, 'in', railIn, 'out', railOut, '| streets', st.length, 'in', stIn, 'out', stOut,
    '| water', G.water.length, 'places', (G.places || []).length, 'parks', (G.parks || []).length, 'woods', (G.woods || []).length, 'reserves', (G.reserves || []).length);
  console.log('   own names', [...own].slice(0, 12).join(','));
  if (usePass.length) console.log('   pass names', [...pass].slice(0, 12).join(','));
}
