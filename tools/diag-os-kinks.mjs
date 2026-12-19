// dump 京阪神残余折角处的站点与前后折线，判断是数据（wps）问题还是画法问题。
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const FILE = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js';
const src = await readFile(FILE, 'utf8');
const scope = { window: { CM: {} } };
vm.runInNewContext(src, scope);
const LINES = scope.window.CM.OS_LINES;
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) * 180 / Math.PI;
const norm = (a, b) => { const d = D(a, b); return d < 1e-9 ? null : [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
function tailDir(w) { for (let i = w.length - 1; i > 0; i--) if (D(w[i - 1], w[i]) >= 0.01) return norm(w[i - 1], w[i]); return null; }
function headDir(w) { for (let i = 1; i < w.length; i++) if (D(w[i - 1], w[i]) >= 0.01) return norm(w[i - 1], w[i]); return null; }

const targets = [
  ['南海空港线', '临空城'],
  ['近铁吉野线', '大和上市'],
  ['南海高野线', '纪伊神谷'],
  ['京福岚山本线', '西院'],
  ['神户新交通港岛线', '神户空港'],
];
for (const [ln, stName] of targets) {
  const L = LINES.find(l => l.name === ln);
  if (!L) { console.log('找不到', ln); continue; }
  const sts = L.stations;
  const i = sts.findIndex(s => s[0] === stName);
  console.log('\n===== ' + ln + ' · ' + stName + ' (#i=' + i + '/' + sts.length + ') =====');
  for (let k = Math.max(0, i - 1); k <= Math.min(sts.length - 1, i + 1); k++) {
    const s = sts[k], p = [s[1], s[2]];
    const segIn = k > 0 ? sts[k][6] : null;
    const segOut = k + 1 < sts.length ? sts[k + 1][6] : null;
    console.log(`  [${k}] ${s[0]} @(${s[1]},${s[2]})  wps:${segIn ? segIn.length : 0}点`);
    if (k === i) {
      if (segIn) {
        const t = tailDir(segIn), c = norm(segIn[0], segIn[segIn.length - 1]);
        console.log('    进站段首点', segIn[0], '末点', segIn[segIn.length - 1], '站心', p);
        console.log('    进站段全长', segIn.reduce((a, x, j) => j ? a + D(segIn[j - 1], x) : 0, 0).toFixed(2), '弦长', D(segIn[0], segIn[segIn.length - 1]).toFixed(2));
        console.log('    末向', t && t.map(v => v.toFixed(2)), '弦向', c && c.map(v => v.toFixed(2)), '夹角', t && c ? deg(t, c).toFixed(0) + '°' : '-');
      }
      if (segOut) {
        const hd = headDir(segOut);
        console.log('    出站段首点', segOut[0], '末点', segOut[segOut.length - 1]);
        console.log('    出站段全长', segOut.reduce((a, x, j) => j ? a + D(segOut[j - 1], x) : 0, 0).toFixed(2), '弦长', D(segOut[0], segOut[segOut.length - 1]).toFixed(2));
        console.log('    首向', hd && hd.map(v => v.toFixed(2)));
      }
    }
  }
}
