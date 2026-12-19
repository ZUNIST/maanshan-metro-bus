// dump 折角段完整点序列 + 相邻方向，定位绕远/折返的具体点。
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const src = await readFile('C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js', 'utf8');
const scope = { window: { CM: {} } }; vm.runInNewContext(src, scope);
const LINES = scope.window.CM.OS_LINES;
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const targets = [
  ['南海空港线', '临空城'], ['近铁吉野线', '大和上市'], ['南海高野线', '纪伊神谷'],
  ['京福岚山本线', '西院'], ['神户新交通港岛线', '神户空港'],
];
for (const [ln, st] of targets) {
  const L = LINES.find(l => l.name === ln); const sts = L.stations;
  const i = sts.findIndex(s => s[0] === st);
  console.log('\n===== ' + ln + ' · ' + st + ' =====');
  const show = (tag, w) => {
    if (!w) return;
    console.log('  ' + tag + ' (' + w.length + '点):');
    let line = '    ';
    for (let j = 0; j < w.length; j++) {
      const p = w[j];
      line += `(${p[0]},${p[1]})`;
      if (j < w.length - 1) line += '→';
      if (line.length > 150) { console.log(line); line = '    '; }
    }
    if (line.trim()) console.log(line);
  };
  show('进站段', i > 0 ? sts[i][6] : null);
  show('出站段', i + 1 < sts.length ? sts[i + 1][6] : null);
}
