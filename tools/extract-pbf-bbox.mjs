// 零依赖纯 Node.js .osm.pbf 本地流式裁剪器：按经纬度框直接导出与 Overpass `out geom` 同格式的主题 JSON
// 用法：node tools/extract-pbf-bbox.mjs [--pbf path] [--out dir] [--bbox s,w,n,e] [--themes green,roads,landuse] [--overwrite]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = process.argv.slice(2);
function argVal(name, def) {
  const i = args.indexOf(name);
  return (i >= 0 && i + 1 < args.length) ? args[i + 1] : def;
}
const hasFlag = name => args.includes(name);

const PBF_PATH = path.resolve(argVal('--pbf', 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-pbf/vietnam-latest.osm.pbf'));
const OUT_DIR = path.resolve(argVal('--out', 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-jd'));
const bbParts = argVal('--bbox', '10.56,106.46,11.08,107.02').split(',').map(Number);
const BBOX = { s: bbParts[0], w: bbParts[1], n: bbParts[2], e: bbParts[3] };
const PAD = 0.04;
const PADDED = { s: BBOX.s - PAD, w: BBOX.w - PAD, n: BBOX.n + PAD, e: BBOX.e + PAD };
const OVERWRITE = hasFlag('--overwrite');
const WANT_THEMES = (argVal('--themes', 'water,waterway,rail,green,roads,landuse')).split(',').map(s => s.trim()).filter(Boolean);

// 主题标签判定规则（与 fetch-osm-jd.mjs 保持完全一致）
const RE_WATERWAY = /^(river|canal|stream|drain)$/;
const RE_ROADS = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$/;
const RE_RAIL = /^(rail|light_rail|subway|monorail|tram)$/;
const RE_GREEN_LEISURE = /^(park|nature_reserve|garden)$/;
const RE_GREEN_LU = /^(forest|meadow|grass)$/;
const RE_LANDUSE = /^(residential|commercial|industrial|retail|farmland|port|cemetery|military)$/;

function matchThemes(tags, activeSet) {
  const out = [];
  if (activeSet.has('water')) {
    if (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.landuse === 'reservoir' || tags.natural === 'wetland') out.push('water');
  }
  if (activeSet.has('waterway')) {
    if (tags.waterway && RE_WATERWAY.test(tags.waterway)) out.push('waterway');
  }
  if (activeSet.has('rail')) {
    if (tags.railway && RE_RAIL.test(tags.railway)) out.push('rail');
  }
  if (activeSet.has('green')) {
    if ((tags.leisure && RE_GREEN_LEISURE.test(tags.leisure)) || (tags.landuse && RE_GREEN_LU.test(tags.landuse)) || tags.natural === 'wood') out.push('green');
  }
  if (activeSet.has('roads')) {
    if (tags.highway && RE_ROADS.test(tags.highway)) out.push('roads');
  }
  if (activeSet.has('landuse')) {
    if (tags.landuse && RE_LANDUSE.test(tags.landuse)) out.push('landuse');
  }
  return out;
}

// ---------- Protobuf 解码原语 ----------
function readVarint32(buf, pos) {
  let res = 0, shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++];
    res |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [res >>> 0, pos];
    shift += 7;
  }
  return [res >>> 0, pos];
}

function readVarintBig(buf, pos) {
  let res = 0n, shift = 0n;
  while (pos < buf.length) {
    const b = buf[pos++];
    res |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [res, pos];
    shift += 7n;
  }
  return [res, pos];
}

const zigzagBig = u => (u >> 1n) ^ -(u & 1n);

function skipField(buf, pos, wire) {
  if (wire === 0) {
    while (pos < buf.length && (buf[pos++] & 0x80) !== 0) {}
    return pos;
  }
  if (wire === 1) return pos + 8;
  if (wire === 2) {
    const [len, p2] = readVarint32(buf, pos);
    return p2 + len;
  }
  if (wire === 5) return pos + 4;
  throw new Error('Unsupported wire type: ' + wire);
}

function decodeBlobHeader(buf) {
  let pos = 0, type = '', datasize = 0;
  while (pos < buf.length) {
    const [tag, p2] = readVarint32(buf, pos); pos = p2;
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) {
      const [len, p3] = readVarint32(buf, pos);
      type = buf.toString('utf8', p3, p3 + len);
      pos = p3 + len;
    } else if (field === 3 && wire === 0) {
      const [v, p3] = readVarint32(buf, pos);
      datasize = v;
      pos = p3;
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  return { type, datasize };
}

function decodeBlob(buf) {
  let pos = 0, raw = null, zlibData = null;
  while (pos < buf.length) {
    const [tag, p2] = readVarint32(buf, pos); pos = p2;
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) {
      const [len, p3] = readVarint32(buf, pos);
      raw = buf.subarray(p3, p3 + len);
      pos = p3 + len;
    } else if (field === 3 && wire === 2) {
      const [len, p3] = readVarint32(buf, pos);
      zlibData = buf.subarray(p3, p3 + len);
      pos = p3 + len;
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  if (raw) return raw;
  if (zlibData) return zlib.inflateSync(zlibData);
  return null;
}

function* iterBlobs(fd, startOffset = 0) {
  const hdrLenBuf = Buffer.allocUnsafe(4);
  let offset = startOffset;
  const fileSize = fs.fstatSync(fd).size;
  while (offset + 4 <= fileSize) {
    const n1 = fs.readSync(fd, hdrLenBuf, 0, 4, offset);
    if (n1 < 4) break;
    const hdrLen = hdrLenBuf.readUInt32BE(0);
    offset += 4;
    const hdrBuf = Buffer.allocUnsafe(hdrLen);
    fs.readSync(fd, hdrBuf, 0, hdrLen, offset);
    offset += hdrLen;
    const hdr = decodeBlobHeader(hdrBuf);
    const blobOffset = offset - 4 - hdrLen;
    const blobBuf = Buffer.allocUnsafe(hdr.datasize);
    fs.readSync(fd, blobBuf, 0, hdr.datasize, offset);
    offset += hdr.datasize;
    if (hdr.type === 'OSMData') {
      const data = decodeBlob(blobBuf);
      if (data) yield { data, offset: blobOffset };
    }
  }
}

function decodeStringTable(buf) {
  const strs = [];
  let pos = 0;
  while (pos < buf.length) {
    const [tag, p2] = readVarint32(buf, pos); pos = p2;
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) {
      const [len, p3] = readVarint32(buf, pos);
      strs.push(buf.toString('utf8', p3, p3 + len));
      pos = p3 + len;
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  return strs;
}

function parsePrimitiveBlockHeader(buf, wantStrings) {
  let pos = 0, strs = null, gran = 100n, latOff = 0n, lonOff = 0n;
  const groups = [];
  while (pos < buf.length) {
    const [tag, p2] = readVarint32(buf, pos); pos = p2;
    const field = tag >>> 3, wire = tag & 7;
    if (field === 1 && wire === 2) {
      const [len, p3] = readVarint32(buf, pos);
      if (wantStrings) strs = decodeStringTable(buf.subarray(p3, p3 + len));
      pos = p3 + len;
    } else if (field === 2 && wire === 2) {
      const [len, p3] = readVarint32(buf, pos);
      groups.push(buf.subarray(p3, p3 + len));
      pos = p3 + len;
    } else if (field === 17 && wire === 0) {
      const [v, p3] = readVarintBig(buf, pos); gran = v; pos = p3;
    } else if (field === 19 && wire === 0) {
      const [v, p3] = readVarintBig(buf, pos); latOff = v; pos = p3;
    } else if (field === 20 && wire === 0) {
      const [v, p3] = readVarintBig(buf, pos); lonOff = v; pos = p3;
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  return { strs, gran, latOff, lonOff, groups };
}

function readPackedSint64(buf, out) {
  out.length = 0;
  let pos = 0;
  while (pos < buf.length) {
    const [u, p2] = readVarintBig(buf, pos);
    out.push(zigzagBig(u));
    pos = p2;
  }
}

function readPackedUint32(buf, out) {
  out.length = 0;
  let pos = 0;
  while (pos < buf.length) {
    const [v, p2] = readVarint32(buf, pos);
    out.push(v);
    pos = p2;
  }
}

// ---------- 检查哪些主题需要抓取 ----------
fs.mkdirSync(OUT_DIR, { recursive: true });
const activeThemes = new Set();
for (const th of WANT_THEMES) {
  const f = path.join(OUT_DIR, th + '.json');
  if (!OVERWRITE) {
    try {
      const st = fs.statSync(f);
      if (st.size > 500) {
        console.log('skip', th, (st.size / 1048576).toFixed(2) + ' MB');
        continue;
      }
    } catch {}
  }
  activeThemes.add(th);
}
if (!activeThemes.size) {
  console.log('All requested themes already exist. Nothing to do.');
  process.exit(0);
}
console.log('Extracting themes:', [...activeThemes].join(', '));
console.log('PBF:', PBF_PATH);
console.log('BBOX:', JSON.stringify(BBOX));

const t0 = Date.now();
const fd = fs.openSync(PBF_PATH, 'r');

// ---------- Pass 1: 索引落入 PADDED 框的节点 ----------
let cap = 1 << 20;
let nodeIds = new Float64Array(cap);
let nodeLats = new Float32Array(cap);
let nodeLons = new Float32Array(cap);
let nodeCount = 0;
let lastSortedId = -1;
const extraNodes = new Map();
let firstWayOffset = -1;

function addNode(idNum, lat, lon) {
  if (lat < PADDED.s || lat > PADDED.n || lon < PADDED.w || lon > PADDED.e) return;
  if (idNum > lastSortedId) {
    if (nodeCount >= cap) {
      const ncap = Math.round(cap * 1.5);
      const ni = new Float64Array(ncap); ni.set(nodeIds); nodeIds = ni;
      const nla = new Float32Array(ncap); nla.set(nodeLats); nodeLats = nla;
      const nlo = new Float32Array(ncap); nlo.set(nodeLons); nodeLons = nlo;
      cap = ncap;
    }
    nodeIds[nodeCount] = idNum;
    nodeLats[nodeCount] = lat;
    nodeLons[nodeCount] = lon;
    nodeCount++;
    lastSortedId = idNum;
  } else {
    extraNodes.set(idNum, [lat, lon]);
  }
}

const tmpIds = [], tmpLats = [], tmpLons = [];
let totalBlobs = 0;
for (const { data, offset } of iterBlobs(fd, 0)) {
  totalBlobs++;
  const blk = parsePrimitiveBlockHeader(data, false);
  const gran = blk.gran, latOff = blk.latOff, lonOff = blk.lonOff;
  let sawWay = false;
  for (const grp of blk.groups) {
    let pos = 0;
    while (pos < grp.length) {
      const [tag, p2] = readVarint32(grp, pos); pos = p2;
      const field = tag >>> 3, wire = tag & 7;
      if (field === 1 && wire === 2) {
        const [len, p3] = readVarint32(grp, pos);
        const nb = grp.subarray(p3, p3 + len);
        pos = p3 + len;
        let np = 0, id = 0n, rlat = 0n, rlon = 0n;
        while (np < nb.length) {
          const [nt, np2] = readVarint32(nb, np); np = np2;
          const nf = nt >>> 3, nw = nt & 7;
          if (nf === 1 && nw === 0) { const [v, np3] = readVarintBig(nb, np); id = zigzagBig(v); np = np3; }
          else if (nf === 8 && nw === 0) { const [v, np3] = readVarintBig(nb, np); rlat = zigzagBig(v); np = np3; }
          else if (nf === 9 && nw === 0) { const [v, np3] = readVarintBig(nb, np); rlon = zigzagBig(v); np = np3; }
          else np = skipField(nb, np, nw);
        }
        addNode(Number(id), Number(latOff + gran * rlat) * 1e-9, Number(lonOff + gran * rlon) * 1e-9);
      } else if (field === 2 && wire === 2) {
        const [len, p3] = readVarint32(grp, pos);
        const db = grp.subarray(p3, p3 + len);
        pos = p3 + len;
        let dp = 0;
        tmpIds.length = 0; tmpLats.length = 0; tmpLons.length = 0;
        while (dp < db.length) {
          const [dt, dp2] = readVarint32(db, dp); dp = dp2;
          const df = dt >>> 3, dw = dt & 7;
          if (df === 1 && dw === 2) { const [dl, dp3] = readVarint32(db, dp); readPackedSint64(db.subarray(dp3, dp3 + dl), tmpIds); dp = dp3 + dl; }
          else if (df === 8 && dw === 2) { const [dl, dp3] = readVarint32(db, dp); readPackedSint64(db.subarray(dp3, dp3 + dl), tmpLats); dp = dp3 + dl; }
          else if (df === 9 && dw === 2) { const [dl, dp3] = readVarint32(db, dp); readPackedSint64(db.subarray(dp3, dp3 + dl), tmpLons); dp = dp3 + dl; }
          else dp = skipField(db, dp, dw);
        }
        let cid = 0n, clat = 0n, clon = 0n;
        for (let i = 0; i < tmpIds.length; i++) {
          cid += tmpIds[i]; clat += tmpLats[i]; clon += tmpLons[i];
          addNode(Number(cid), Number(latOff + gran * clat) * 1e-9, Number(lonOff + gran * clon) * 1e-9);
        }
      } else if (field === 3 && wire === 2) {
        if (firstWayOffset < 0) firstWayOffset = offset;
        sawWay = true;
        pos = skipField(grp, pos, wire);
      } else {
        pos = skipField(grp, pos, wire);
      }
    }
  }
  if (sawWay && firstWayOffset >= 0) break;
}

console.log(`Pass 1 done in ${((Date.now() - t0) / 1000).toFixed(1)}s: indexed ${nodeCount} nodes (extra ${extraNodes.size}), firstWayOffset=${firstWayOffset}`);

function lookupNode(idNum) {
  let lo = 0, hi = nodeCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const v = nodeIds[mid];
    if (v === idNum) return [nodeLats[mid], nodeLons[mid]];
    if (v < idNum) lo = mid + 1;
    else hi = mid - 1;
  }
  return extraNodes.get(idNum) || null;
}

// ---------- Pass 2: 扫描 Way 块并按主题分类输出 ----------
const t1 = Date.now();
const buckets = {};
for (const th of activeThemes) buckets[th] = [];
const wKeys = [], wVals = [], wRefs = [];
let wayBlobs = 0;

for (const { data } of iterBlobs(fd, firstWayOffset >= 0 ? firstWayOffset : 0)) {
  wayBlobs++;
  const blk = parsePrimitiveBlockHeader(data, true);
  const strs = blk.strs || [];
  let sawRelationOnly = false;
  for (const grp of blk.groups) {
    let pos = 0;
    while (pos < grp.length) {
      const [tag, p2] = readVarint32(grp, pos); pos = p2;
      const field = tag >>> 3, wire = tag & 7;
      if (field === 3 && wire === 2) {
        const [len, p3] = readVarint32(grp, pos);
        const wb = grp.subarray(p3, p3 + len);
        pos = p3 + len;
        let wp = 0, wayId = 0n;
        wKeys.length = 0; wVals.length = 0; wRefs.length = 0;
        while (wp < wb.length) {
          const [wt, wp2] = readVarint32(wb, wp); wp = wp2;
          const wf = wt >>> 3, ww = wt & 7;
          if (wf === 1 && ww === 0) { const [v, wp3] = readVarintBig(wb, wp); wayId = v; wp = wp3; }
          else if (wf === 2 && ww === 2) { const [wl, wp3] = readVarint32(wb, wp); readPackedUint32(wb.subarray(wp3, wp3 + wl), wKeys); wp = wp3 + wl; }
          else if (wf === 3 && ww === 2) { const [wl, wp3] = readVarint32(wb, wp); readPackedUint32(wb.subarray(wp3, wp3 + wl), wVals); wp = wp3 + wl; }
          else if (wf === 8 && ww === 2) { const [wl, wp3] = readVarint32(wb, wp); readPackedSint64(wb.subarray(wp3, wp3 + wl), wRefs); wp = wp3 + wl; }
          else wp = skipField(wb, wp, ww);
        }
        if (!wKeys.length || wRefs.length < 2) continue;
        const tags = {};
        for (let i = 0; i < wKeys.length; i++) tags[strs[wKeys[i]]] = strs[wVals[i]];
        const matched = matchThemes(tags, activeThemes);
        if (!matched.length) continue;

        let refId = 0n, inExact = false;
        const geom = [];
        for (let i = 0; i < wRefs.length; i++) {
          refId += wRefs[i];
          const pt = lookupNode(Number(refId));
          if (!pt) continue;
          const lat = +pt[0].toFixed(7), lon = +pt[1].toFixed(7);
          geom.push({ lat, lon });
          if (!inExact && lat >= BBOX.s && lat <= BBOX.n && lon >= BBOX.w && lon <= BBOX.e) inExact = true;
        }
        if (!inExact || geom.length < 2) continue;
        const el = { type: 'way', id: Number(wayId), tags, geometry: geom };
        for (const th of matched) buckets[th].push(el);
      } else if (field === 4 && wire === 2) {
        sawRelationOnly = true;
        pos = skipField(grp, pos, wire);
      } else {
        pos = skipField(grp, pos, wire);
      }
    }
  }
  if (sawRelationOnly && buckets[WANT_THEMES[0]] && wayBlobs > 10) break;
}

fs.closeSync(fd);
console.log(`Pass 2 done in ${((Date.now() - t1) / 1000).toFixed(1)}s (${wayBlobs} blobs)`);

for (const th of activeThemes) {
  const outFile = path.join(OUT_DIR, th + '.json');
  fs.writeFileSync(outFile, JSON.stringify({ elements: buckets[th] }));
  const sz = fs.statSync(outFile).size;
  console.log(`saved ${th}.json: ${buckets[th].length} elements, ${(sz / 1048576).toFixed(2)} MB`);
}
console.log(`TOTAL DONE in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
