// 京阪神既有线：给私铁线路名加公司缩写前缀 + 按现实运量标记制式（v5.31）。
// 数据文件 data_os_lines.js 由 build-os-lines.mjs 从 OSM 生成；本脚本对已生成的数据做后处理，
// 这样 OSM 缓存不在手边时也能改字段。缓存齐全时，等价逻辑应补进 build-os-lines.mjs 的生成处。
import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';

const FILE = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/maanshan-metro-repo/city-and-metro-bus/js/data_os_lines.js';

// 私铁公司 key →  abbrev（线路名前缀，用户选定「缩写」风格）
const ABBR = {
  hankyu: '阪急', hanshin: '阪神', keihan: '京阪', kintetsu: '近铁', nankai: '南海',
  sanyo: '山阳', shintetsu: '神户电铁', nose: '能势', hokushin: '北大阪急行',
  osakamono: '大阪单轨', kobeshin: '神户新交通', senboku: '泉北高速',
  hankai: '阪堺', keifuku: '京福', eizan: '叡山', wakayama: '和歌山电铁', mizuma: '水间',
};
// 大运量（既有铁路 + 大手私铁 + 直通地铁的快轨）→ metro；其余中小运量私铁 → tram
const METRO = new Set([
  'jrwest', 'osakametro', 'kobecity', 'kyotocity',
  'hankyu', 'hanshin', 'keihan', 'kintetsu', 'nankai',
  'hokushin', 'senboku',
]);
const EXISTING = new Set(['jrwest', 'osakametro', 'kobecity', 'kyotocity']);

const src = await readFile(FILE, 'utf8');
const scope = { window: { CM: {} } };
vm.runInNewContext(src, scope);
const CM = scope.window.CM;
const companies = CM.OS_COMPANIES, lines = CM.OS_LINES;
const kindOf = new Map(companies.map(c => [c.key, c.kind]));

let renamed = 0, sysd = 0;
for (const L of lines) {
  const co = L.co;
  // 制式：既有/大运量 = metro，其余私铁 = tram
  const sys = METRO.has(co) ? 'metro' : 'tram';
  L.sys = sys; sysd++;
  // 前缀：仅私铁，缩写未在名字开头才加（避免重复）
  const ab = ABBR[co];
  if (ab && kindOf.get(co) === 'private' && !L.name.startsWith(ab)) {
    L.name = ab + L.name; renamed++;
  }
}

// v5.31 线形打磨：OSM(rail.json) 核对后确认的两处数据瑕疵（其余 3 处 >45° 是真实急弯，保留）。
// ① 南海空港线·临空城：进站段末尾吸附到站房股道，(127.88,328.22)→站心(127.83,328.26) 形成极短反向末段；
//    OSM 真实轨道是 135.29584→135.30796 的东北—西南直线。去掉末尾两个绕行点，末段直连站心。
// ② 神户新交通港岛线·神户空港：AGT 进站线在 (103.38,226.32) 绕出东凸钩再折回，弦向与末向差 103°；
//    改为从最东点平滑折回站心。
const FIX = [
  { line: '南海空港线', st: '临空城', dropTail: 2 },
  { line: '神户新交通港岛线', st: '神户空港', replace: [
    [99.29,219.85],[99.88,219.59],[100.12,219.52],[100.28,219.53],[100.5,219.6],[100.63,219.7],
    [100.74,219.82],[101.26,220.76],[102.13,222.47],[102.92,224.14],[103.19,224.82],
    [102.9,225.9],[102.5,226.9],[102.08,227.68]
  ] },
];
let fixed = 0;
for (const f of FIX) {
  const L = lines.find(l => l.name === f.line); if (!L) continue;
  const idx = L.stations.findIndex(s => s[0] === f.st); if (idx <= 0) continue;
  const seg = L.stations[idx][6]; if (!seg || seg.length < 4) continue;
  if (f.replace) {
    // 幂等：已是目标点序列则跳过
    const same = seg.length === f.replace.length && seg.every((p, k) => p[0] === f.replace[k][0] && p[1] === f.replace[k][1]);
    if (same) continue;
    L.stations[idx][6] = f.replace.map(p => [p[0], p[1]]);
  }
  else if (f.dropTail) {
    // 幂等：仅在末尾仍是原始绕行点 (127.88,328.22) 时裁掉，重复运行不再动
    const prev = seg[seg.length - 2];
    if (prev && Math.abs(prev[0] - 127.88) < 0.01 && Math.abs(prev[1] - 328.22) < 0.01) {
      L.stations[idx][6] = seg.slice(0, seg.length - f.dropTail).concat([seg[seg.length - 1]]);
    } else continue;
  }
  fixed++;
}
console.log('线形打磨', fixed, '处');

// 按原来的格式重建文件（保留头部注释与 CM 导出结构）
const head = src.slice(0, src.indexOf("(function (CM)"));
const body = `'use strict';
// 京阪神既有铁路（2010 年 4 月）：${companies.length} 家运营主体、${lines.length} 条线。
// 站序取自 OpenStreetMap 的 route 关系停车点顺序；站间线形在该线路自己的轨道 way 上寻路得到。
// 数据 © OpenStreetMap 贡献者（ODbL）。
// 同名同址的车站由引擎合并成一座（真实同站换乘）；不同公司各自设闸、站名不同的，就是两座车站，按公司协议换乘。
// 线路名前缀 = 私铁公司缩写；sys = 制式（metro 大运量 / tram 中小运量私铁），见 tools/os-apply-prefix-sys.mjs。
(function (CM) {
  CM.OS_COMPANIES = ${JSON.stringify(companies)};
  CM.OS_CO_TIER = ${JSON.stringify(CM.OS_CO_TIER)};
  CM.OS_LINES = ${JSON.stringify(lines)};
})(window.CM);
`;
await writeFile(FILE, body, 'utf8');
console.log(`完成：重命名 ${renamed} 条，标记制式 ${sysd} 条；metro=${lines.filter(l => l.sys === 'metro').length} tram=${lines.filter(l => l.sys === 'tram').length}`);
for (const co of Object.keys(ABBR)) {
  const ls = lines.filter(l => l.co === co);
  if (ls.length) console.log(`  ${ABBR[co].padEnd(8)} ${String(ls.length).padStart(2)}线  ${ls.map(l => l.name).join(' / ')}`);
}
