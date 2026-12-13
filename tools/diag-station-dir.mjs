// 诊断：车站处的"方向"问题
// 数据约定：st[i][6] 是「上一站 → 本站」的折线（i=0 时没有）
//  1) 站内折角：进站段末段方向 与 出站段首段方向 的夹角（大 = 站台上突然拐弯）
//  2) 站与折线端点的偏移（>0.05 格 ≈ 12m 说明没接上）
//  3) 整段方向上有没有"倒着走"（段内出现回头路）
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const ROOT = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24';
const CM = { DATA: {} };
vm.runInNewContext(await readFile(ROOT + '/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js', 'utf8'), { window: { CM } });
const LINES = CM.OS_LINES;
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) * 180 / Math.PI;
const norm = (a, b) => { const d = D(a, b); return d < 1e-9 ? null : [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
// 末尾方向：从后往前找一段够长的
function tailDir(w, minLen) {
  for (let i = w.length - 1; i > 0; i--) if (D(w[i - 1], w[i]) >= (minLen || 0.01)) return norm(w[i - 1], w[i]);
  return null;
}
function headDir(w, minLen) {
  for (let i = 1; i < w.length; i++) if (D(w[i - 1], w[i]) >= (minLen || 0.01)) return norm(w[i - 1], w[i]);
  return null;
}
// 段内平均方向（首末连线），用于跟末段方向比较，判断这段整体是不是"顺着走"
function chordDir(w) { return norm(w[0], w[w.length - 1]); }

const rows = [];
let nSt = 0, segN = 0;
for (const l of LINES) {
  const st = l.stations;
  for (let i = 0; i < st.length; i++) {
    nSt++;
    const s = st[i], p = [s[1], s[2]];
    const segIn = i > 0 ? st[i][6] : null;          // i-1 → i
    const segOut = i + 1 < st.length ? st[i + 1][6] : null;  // i → i+1
    if (segIn) segN++;
    let kink = null, dIn = null, dOut = null;
    const tIn = segIn ? tailDir(segIn) : null;
    const hOut = segOut ? headDir(segOut) : null;
    if (tIn && hOut) { kink = deg(tIn, hOut); dIn = tIn; dOut = hOut; }
    // 段端点与车站的偏差
    const eIn = segIn ? D(segIn[segIn.length - 1], p) : null;
    const sOut = segOut ? D(segOut[0], p) : null;
    // 段内自回头：末段方向 vs 整段弦方向差距 > 90° 说明是先绕远再折回来
    const backIn = (segIn && tIn) ? deg(tIn, chordDir(segIn)) : null;
    rows.push({ co: l.co, line: l.name, i, n: st.length, name: s[0], kink, eIn, sOut, backIn, bend: segIn ? bendOf(segIn) : null });
  }
}
function bendOf(w) {
  let mx = 0;
  for (let i = 1; i + 1 < w.length; i++) {
    const a = norm(w[i - 1], w[i]), b = norm(w[i], w[i + 1]);
    if (!a || !b) continue;
    const ang = deg(a, b);
    if (ang > mx) mx = ang;
  }
  return mx;
}
console.log('站次', nSt, '有进站段', segN);
const bad = rows.filter(r => r.kink != null && r.kink > 45).sort((a, b) => b.kink - a.kink);
console.log('\n=== 站内折角 > 45°：', bad.length, '处 ===');
for (const r of bad.slice(0, 40)) console.log([r.line.padEnd(12), ('#' + r.i + '/' + r.n).padEnd(9), r.name.padEnd(10), r.kink.toFixed(0) + '°'].join(' '));
const off = rows.filter(r => (r.eIn != null && r.eIn > 0.05) || (r.sOut != null && r.sOut > 0.05)).sort((a, b) => Math.max(b.eIn || 0, b.sOut || 0) - Math.max(a.eIn || 0, a.sOut || 0));
console.log('\n=== 站与折线端点偏差 > 0.05 格（12m）：', off.length, '处 ===');
for (const r of off.slice(0, 20)) console.log([r.line.padEnd(12), r.name.padEnd(10), 'eIn' + (r.eIn == null ? '-' : r.eIn.toFixed(3)), 'sOut' + (r.sOut == null ? '-' : r.sOut.toFixed(3))].join(' '));
const bk = rows.filter(r => r.backIn != null && r.backIn > 100).sort((a, b) => b.backIn - a.backIn);
console.log('\n=== 进站段整体"先绕远再折回"（末向 vs 弦向 > 100°）：', bk.length, '处 ===');
for (const r of bk.slice(0, 20)) console.log([r.line.padEnd(12), r.name.padEnd(10), r.backIn.toFixed(0) + '°'].join(' '));
const bends = rows.filter(r => r.bend != null).map(r => r.bend).sort((a, b) => a - b);
const pct = (q) => bends.length ? bends[Math.min(bends.length - 1, Math.floor(bends.length * q))] : 0;
console.log('\n段内最大折角分位：p50', pct(.5).toFixed(0), 'p90', pct(.9).toFixed(0), 'p99', pct(.99).toFixed(0), 'max', bends.length ? bends[bends.length - 1].toFixed(0) : '-');
console.log('段内折角 >70° 的段数：', bends.filter(x => x > 70).length, '/', bends.length);
