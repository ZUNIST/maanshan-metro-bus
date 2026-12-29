// 宁马滁 2027 线路数据批量更新脚本：
// 1. 将国铁运营主体更名为「中国铁路上海局集团有限公司」（简称「上铁」）。
// 2. 将上铁旗下全部 8 条既有线路延长至 540×630 地图边缘（优先取 geo_msnj.js 真实轨道折线，抽稀去尖角）。
// 3. 将全部 16 条地铁/市域线按现实逐站、逐区间落地 underground / surface / elevated 敷设方式。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const root = path.resolve(process.cwd(), 'city-and-metro-bus');
const linesPath = path.join(root, 'js/data_nj_lines.js');
const geoPath = path.join(root, 'js/geo_msnj.js');

// 1. 加载 geo_msnj.js 与 data_nj_lines.js
const ctx = { window: {} };
ctx.window.CM = ctx.CM = {};
vm.runInNewContext(fs.readFileSync(geoPath, 'utf8'), ctx, { filename: 'geo_msnj.js' });
vm.runInNewContext(fs.readFileSync(linesPath, 'utf8'), ctx, { filename: 'data_nj_lines.js' });

const G = ctx.CM.GEOS.msnj;
const NAMES = G.names || [];
const S = 64;
const W = G.w, H = G.h;

function dec(str) {
  const pts = [];
  let i = 0, x = 0, y = 0;
  while (i < str.length) {
    let b, s = 0, r = 0;
    do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32);
    x += (r & 1) ? ~(r >> 1) : (r >> 1);
    s = 0; r = 0;
    do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32);
    y += (r & 1) ? ~(r >> 1) : (r >> 1);
    pts.push([+(x / S).toFixed(2), +(y / S).toFixed(2)]);
  }
  return pts;
}

const railsByName = new Map();
for (const r of G.rail) {
  const nm = typeof r[0] === 'number' ? (NAMES[r[0]] || '') : String(r[0]);
  if (!railsByName.has(nm)) railsByName.set(nm, []);
  railsByName.get(nm).push(dec(r[2]));
}

function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function clampPt(p) {
  return [
    +Math.max(0.5, Math.min(W - 0.5, p[0])).toFixed(2),
    +Math.max(0.5, Math.min(H - 0.5, p[1])).toFixed(2),
  ];
}

// 从指定铁路名称的所有折线段中，按最近邻贪心串联出 fromPt -> toPt 的路径
function traceRail(railNames, fromPt, toPt, maxStep = 6, maxDegCheck = 75) {
  const segs = [];
  for (const nm of railNames) {
    for (const pts of (railsByName.get(nm) || [])) {
      if (pts.length >= 2) segs.push(pts);
    }
  }
  if (!segs.length) return [];

  // 用有向边节点图 + Dijkstra 寻找最短贴轨路径
  const nodes = [];
  const adj = [];
  const grid = new Map();
  const key = (x, y) => Math.round(x * 2) + ',' + Math.round(y * 2);
  const getNode = (p) => {
    const gx = Math.round(p[0] * 2), gy = Math.round(p[1] * 2);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const k = (gx + dx) + ',' + (gy + dy);
        const ids = grid.get(k);
        if (!ids) continue;
        for (const id of ids) {
          if (dist(nodes[id], p) <= 0.45) return id;
        }
      }
    }
    const id = nodes.length;
    nodes.push(p);
    adj.push([]);
    const k = gx + ',' + gy;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(id);
    return id;
  };

  for (const pts of segs) {
    let prev = getNode(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const cur = getNode(pts[i]);
      if (cur === prev) continue;
      const d = dist(nodes[prev], nodes[cur]);
      adj[prev].push([cur, d]);
      adj[cur].push([prev, d]);
      prev = cur;
    }
  }

  let startId = -1, startD = 1e9, endId = -1, endD = 1e9;
  for (let i = 0; i < nodes.length; i++) {
    const ds = dist(nodes[i], fromPt);
    const de = dist(nodes[i], toPt);
    if (ds < startD) { startD = ds; startId = i; }
    if (de < endD) { endD = de; endId = i; }
  }
  if (startId < 0 || endId < 0 || startD > 12 || endD > 12) return [];

  // Dijkstra
  const dArr = new Float64Array(nodes.length).fill(1e18);
  const prevArr = new Int32Array(nodes.length).fill(-1);
  const visited = new Uint8Array(nodes.length);
  dArr[startId] = 0;
  // Simple binary heap
  const heap = [[0, startId]];
  const push = (it) => {
    heap.push(it);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      while (true) {
        let l = i * 2 + 1, r = l + 1, m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [du, u] = pop();
    if (visited[u]) continue;
    visited[u] = 1;
    if (u === endId) break;
    for (const [v, w] of adj[u]) {
      const nd = du + w;
      if (nd < dArr[v]) { dArr[v] = nd; prevArr[v] = u; push([nd, v]); }
    }
  }
  if (prevArr[endId] === -1 && endId !== startId) return [];

  const raw = [];
  for (let u = endId; u !== -1; u = prevArr[u]) raw.push(clampPt(nodes[u]));
  raw.reverse();

  // 抽稀：保留间距 >= 3.0 格的点，并去掉端头近距离点与 >maxDegCheck 尖角
  const full = [clampPt(fromPt)];
  for (const p of raw) {
    if (dist(full[full.length - 1], p) >= 3.0) full.push(p);
  }
  if (dist(full[full.length - 1], toPt) < 2.0 && full.length > 1) full.pop();
  full.push(clampPt(toPt));

  // 去除明显尖角
  const clean = [full[0]];
  for (let i = 1; i + 1 < full.length; i++) {
    const a = clean[clean.length - 1], b = full[i], c = full[i + 1];
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (lu < 1.2 || lv < 1.2) continue;
    const deg = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180 / Math.PI;
    if (deg > maxDegCheck) continue;
    clean.push(b);
  }
  clean.push(full[full.length - 1]);
  return clean;
}

// 1. 更名国铁公司
const companies = ctx.CM.NJ_COMPANIES.map(c => {
  if (c.key === 'guotie') {
    return { key: 'guotie', name: '中国铁路上海局集团有限公司', short: '上铁', color: c.color, kind: 'state_rail' };
  }
  return c;
});

// 2. 延长全部 8 条国铁线路至地图边缘
const lines = ctx.CM.NJ_LINES;
const lineByName = (nm) => lines.find(l => l.name === nm);

function appendPortal(nm, portalName, targetPt, size, year, stType, railNames, fallbackBends) {
  const L = lineByName(nm);
  if (!L) throw new Error('Line not found: ' + nm);
  // 若已存在则跳过（支持幂等重跑）
  if (L.stations.some(s => s[0] === portalName)) return;
  const last = L.stations[L.stations.length - 1];
  const fromPt = [last[1], last[2]];
  let pts = railNames && railNames.length ? traceRail(railNames, fromPt, targetPt) : [];
  if (pts.length < 2) pts = [clampPt(fromPt), ...(fallbackBends || []), clampPt(targetPt)];
  L.stations.push([portalName, targetPt[0], targetPt[1], size, year, stType || L.type || 'surface', pts]);
  console.log(`EXTEND(append) ${nm}: ${last[0]} -> ${portalName} [${targetPt}] pts=${pts.length}`);
}

function prependPortal(nm, portalName, targetPt, size, year, stType, railNames, fallbackBends) {
  const L = lineByName(nm);
  if (!L) throw new Error('Line not found: ' + nm);
  if (L.stations.some(s => s[0] === portalName)) return;
  const first = L.stations[0];
  const toPt = [first[1], first[2]];
  let pts = railNames && railNames.length ? traceRail(railNames, targetPt, toPt) : [];
  if (pts.length < 2) pts = [clampPt(targetPt), ...(fallbackBends || []), clampPt(toPt)];
  first[6] = pts;
  L.stations.unshift([portalName, targetPt[0], targetPt[1], size, year, stType || L.type || 'surface', null]);
  console.log(`EXTEND(prepend) ${nm}: ${portalName} [${targetPt}] -> ${first[0]} pts=${pts.length}`);
}

// 宁安城际（南端追加）：先沿 OSM 宁安客专线至 [209.36, 547.94]，再平滑往芜湖·安庆出图南缘 [190.0, 629.5]
appendPortal('宁安城际', '芜湖·安庆接驳', [190.0, 629.5], 'L', 2015, 'surface', [],
  [[212.0, 542.5], [209.36, 547.94], [205.5, 575.0], [198.0, 604.0]]);

// 巢马城际（西端前置）：从图西缘 [0.5, 415.6] 经合福/合杭通道东南入巢湖东 [32.32, 443.81]
prependPortal('巢马城际', '合肥·巢马接驳', [0.5, 415.6], 'L', 2027, 'surface', [],
  [[10.5, 424.5], [21.0, 434.0]]);

// 沪宁城际铁路（东端追加）
appendPortal('沪宁城际铁路', '镇江·上海接驳（沪宁）', [539.5, 203.0], 'L', 2010, 'elevated', ['沪宁城际线'],
  [[488.0, 204.2], [514.0, 203.5]]);

// 沪宁沿江高速铁路（东端追加）
appendPortal('沪宁沿江高速铁路', '金坛·上海接驳（沿江）', [539.5, 324.7], 'L', 2023, 'elevated', ['沪宁沿江高速线'],
  [[521.0, 315.5]]);

// 宁杭高速铁路（东南端追加）
appendPortal('宁杭高速铁路', '宜兴·杭州接驳（宁杭）', [539.5, 468.2], 'L', 2013, 'elevated', ['宁杭高速线'],
  [[498.0, 434.5], [519.0, 451.5]]);

// 宁启铁路（东端追加）
appendPortal('宁启铁路', '扬州·南通接驳（宁启）', [539.5, 116.7], 'L', 2004, 'surface', [],
  [[517.0, 125.8]]);

// 宁合铁路（西端追加）
appendPortal('宁合铁路', '合肥·宁合接驳', [0.5, 284.1], 'L', 2008, 'surface', ['沪蓉线'],
  [[53.0, 274.2], [26.0, 279.2]]);

// 京沪铁路（北端前置 + 东端追加）
prependPortal('京沪铁路', '蚌埠·北京接驳（京沪）', [92.8, 0.5], 'L', 2000, 'surface', ['京沪线'],
  [[98.0, 6.5], [103.5, 12.5]]);
appendPortal('京沪铁路', '镇江·上海接驳（京沪）', [539.5, 197.5], 'L', 2000, 'surface', ['京沪线'],
  [[520.5, 198.0]]);

// 3. 既有地铁 / 市域线逐站、逐区间按现实落地 underground / surface / elevated
// spec: { st: { name: 'elevated'|'surface'|'underground' }, def: 'underground'|'elevated'|'surface', seg: { 'toStationName': type } }
const ELEV_SPECS = {
  '南京地铁1号线': {
    def: 'underground',
    st: {
      '迈皋桥': 'elevated', '红山动物园': 'elevated', '中华门': 'elevated', '安德门': 'elevated',
      '小龙湾': 'elevated', '竹山路': 'elevated', '天印大道': 'elevated', '龙眠大道': 'elevated',
      '南医大·江苏经贸学院': 'elevated', '南京交院': 'elevated', '中国药科大学': 'elevated',
    },
    seg: {
      '迈皋桥': 'elevated', '红山动物园': 'elevated', '南京站': 'underground',
      '中华门': 'elevated', '安德门': 'elevated', '天隆寺': 'underground',
      '小龙湾': 'elevated',
    },
  },
  '南京地铁2号线': {
    def: 'underground',
    st: {
      '油坊桥': 'surface', '金马路': 'surface',
      '马群': 'elevated', '仙鹤门': 'elevated', '学则路': 'elevated',
      '仙林中心': 'elevated', '羊山公园': 'elevated', '南大仙林校区': 'elevated', '经天路': 'elevated',
    },
    seg: {
      '油坊桥': 'underground', '雨润大街': 'underground',
      '马群': 'elevated', '金马路': 'elevated', '仙鹤门': 'elevated',
    },
  },
  '南京地铁3号线': {
    def: 'underground',
    st: { '林场': 'elevated' },
    seg: { '星火路': 'underground' },
  },
  '南京地铁4号线': {
    def: 'underground',
    st: { '仙林湖': 'elevated' },
    seg: { '西岗桦墅': 'underground', '金马路': 'underground', '徐庄·苏宁总部': 'underground' },
  },
  '南京地铁5号线': {
    def: 'underground',
    st: {},
    seg: { '竹山路': 'underground', '科宁路': 'underground' },
  },
  '南京地铁6号线': { def: 'underground', st: {}, seg: {} },
  '南京地铁7号线': { def: 'underground', st: {}, seg: {} },
  '南京地铁10号线': {
    def: 'underground',
    st: { '小行': 'elevated' },
    seg: { '安德门': 'underground', '小行': 'elevated', '中胜': 'underground' },
  },
  '南京地铁S1号线': {
    def: 'underground',
    st: { '正方中路': 'elevated', '翔宇路北': 'elevated', '翔宇路南': 'elevated' },
    seg: { '正方中路': 'elevated', '禄口机场': 'underground' },
  },
  '南京地铁S3号线': {
    def: 'underground',
    st: {
      '高家冲': 'surface',
      '林山': 'elevated', '桥林新城': 'elevated', '石碛河': 'elevated', '双垅': 'elevated',
      '兰花塘': 'elevated', '马骡圩': 'elevated', '刘村': 'elevated', '天保': 'elevated',
    },
    seg: {
      '林山': 'elevated', '高庙路': 'underground',
      '油坊桥': 'underground', '贾西': 'underground',
    },
  },
  '南京地铁S6号线': {
    def: 'underground',
    st: {
      '华阳': 'elevated', '童世界': 'elevated', '黄梅': 'elevated',
      '南京猿人洞': 'elevated', '古泉': 'elevated', '东郊小镇': 'elevated',
    },
    seg: { '马群': 'underground' },
  },
  '南京地铁S7号线': {
    def: 'underground',
    st: { '柘塘': 'elevated', '空港新城溧水': 'elevated', '群力': 'elevated', '卧龙湖': 'elevated' },
    seg: {},
  },
  '南京地铁S8号线': {
    def: 'elevated',
    st: {
      '长江大桥北': 'underground', '毛纺厂路': 'underground', '泰山新村': 'underground', '泰冯路': 'underground',
      '龙池': 'underground', '雄州': 'underground', '凤凰山公园': 'underground', '方州广场': 'underground',
    },
    seg: {},
  },
  '南京地铁S9号线': {
    def: 'elevated',
    st: { '铜山': 'surface' },
    seg: {},
  },
  '宁马线': {
    def: 'elevated',
    st: {
      '铜井': 'surface',
      '板桥南': 'underground', '板桥': 'underground', '雨花经济开发区': 'underground', '西善桥': 'underground',
    },
    seg: { '铜井': 'elevated', '牧龙': 'elevated' },
  },
};

for (const [nm, spec] of Object.entries(ELEV_SPECS)) {
  const L = lineByName(nm);
  if (!L) throw new Error('Elevation target line not found: ' + nm);
  const counts = { underground: 0, surface: 0, elevated: 0 };
  for (let i = 0; i < L.stations.length; i++) {
    const st = L.stations[i];
    const sType = spec.st[st[0]] || spec.def;
    st[5] = sType;
    counts[sType]++;
    if (spec.seg && spec.seg[st[0]]) {
      while (st.length < 8) st.push(null);
      st[7] = spec.seg[st[0]];
    } else if (st.length >= 8) {
      // 清除旧的无关 st[7]
      st[7] = null;
      if (st[7] == null) st.length = 7;
    }
  }
  console.log(`ELEV ${nm}: underground=${counts.underground} surface=${counts.surface} elevated=${counts.elevated}`);
}

// 4. 校验所有线路折点与边界
for (const L of lines) {
  for (let i = 0; i < L.stations.length; i++) {
    const st = L.stations[i];
    if (st[1] < 0 || st[1] > W || st[2] < 0 || st[2] > H) {
      throw new Error(`Out of bounds station ${L.name} ${st[0]}: [${st[1]}, ${st[2]}]`);
    }
    if (i > 0 && st[6] && st[6].length >= 3) {
      let maxDeg = 0;
      for (let k = 1; k + 1 < st[6].length; k++) {
        const a = st[6][k - 1], b = st[6][k], c = st[6][k + 1];
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
        const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
        if (lu < 1e-4 || lv < 1e-4) continue;
        const deg = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180 / Math.PI;
        if (deg > maxDeg) maxDeg = deg;
      }
      if (L.co === 'guotie' && (i === 1 || i === L.stations.length - 1)) {
        console.log(`  CHECK turn ${L.name} [${L.stations[i-1][0]} -> ${st[0]}]: pts=${st[6].length}, maxDeg=${maxDeg.toFixed(1)}`);
      }
    }
  }
}

// 5. 写回 data_nj_lines.js
const out = `'use strict';
// 宁马双城 2027 既有线网：5 家运营主体、27 条线。
// 站序取自 OpenStreetMap 的 route 关系停车点顺序；站间线形在该线路自己的轨道 way 上寻路得到。
// 数据 © OpenStreetMap 贡献者（ODbL）。
// 同名同址的车站由引擎合并成一座（真实同站换乘）；不同公司各自设闸、站名不同的，就是两座车站，按公司协议换乘。
(function (CM) {
  CM.NJ_COMPANIES = ${JSON.stringify(companies)};
  CM.NJ_CO_TIER = ${JSON.stringify(ctx.CM.NJ_CO_TIER)};
  CM.NJ_LINES = ${JSON.stringify(lines)};
})(window.CM);
`;
fs.writeFileSync(linesPath, out, 'utf8');
console.log('Wrote updated', linesPath, '(' + Math.round(out.length / 1024) + ' KB)');
