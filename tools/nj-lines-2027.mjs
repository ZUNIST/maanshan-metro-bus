// 宁马双城 2027 既有线网：运营主体 + 线路规格（v2：按用户 2026-12-19 反馈修订）。
// 站序与线形来自 OpenStreetMap 的 route 关系（由 nj-make-osdata.mjs 落成 line-rels/relgeometry）。
//
// 公司分五类：
//   1) 南京地铁集团 —— existing 既有铁路（公共主体），14 条地铁线
//   2) 宁马城际轨道公司 —— private 私铁，宁马线 S2
//   3) 滁州轨道交通公司 —— private 私铁，宁滁线
//   4) 南京公交集团 —— private 私铁，河西/麒麟有轨电车（sys=tram）
//   5) 国铁城际铁道 —— private 私铁制式的国铁既有线，宁安城际、巢马城际
// 线路颜色按官方标识色（南京交通维基 / PANTONE 官方色号；与 OSM colour 标签互相印证）。

export const COMPANIES = [
  { key: 'njjt', name: '南京地铁集团', color: '#009ACE', kind: 'existing' },
  { key: 'ningma', name: '宁马城际轨道公司', color: '#93272C', kind: 'private' },
  { key: 'chuzhou', name: '滁州轨道交通公司', color: '#FF631B', kind: 'private' },
  { key: 'nanjingbus', name: '南京公交集团', color: '#57C45B', kind: 'private' },
  { key: 'guotie', name: '国铁城际铁道', color: '#4C6E9E', kind: 'private' },
];

// 公司对换乘协议：跨公司默认出站换乘(2)；宁马线/宁滁线与南京地铁一票换乘(1)
export const CO_TIER = [
  ['njjt', 'ningma', 1],
  ['njjt', 'chuzhou', 1],
  ['njjt', 'guotie', 2],
  ['ningma', 'guotie', 2],
];

// relBase：OSM route 关系的 name 去掉方向后缀（": A→B"）后的名字。
// relNames（有轨电车等关系名字带方向）：列出全部方向的关系名。
// type：敷设方式 underground / elevated / surface；sys：制式 metro / tram。
export const LINES = [
  // ---------------- 南京地铁集团（既有铁路）----------------
  { co: 'njjt', name: '南京地铁1号线', relBase: '南京地铁1号线', color: '#009ACE', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁2号线', relBase: '南京地铁2号线', color: '#A6093D', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁3号线', relBase: '南京地铁3号线', color: '#009A44', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁4号线', relBase: '南京地铁4号线', color: '#7D55C7', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁5号线', relBase: '南京地铁5号线', color: '#FDDA24', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁6号线', relBase: '南京地铁6号线', color: '#00B2A9', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁7号线', relBase: '南京地铁7号线', color: '#4A7729', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁10号线', relBase: '南京地铁10号线', color: '#B9975B', type: 'underground', sys: 'metro' },
  { co: 'njjt', name: '南京地铁S1号线', relBase: '南京地铁S1号线', color: '#00B2A9', type: 'elevated', sys: 'metro' },
  { co: 'njjt', name: '南京地铁S3号线', relBase: '南京地铁S3号线', color: '#B06C96', type: 'elevated', sys: 'metro' },
  { co: 'njjt', name: '南京地铁S6号线', relBase: '南京地铁S6号线', color: '#C98BDB', type: 'elevated', sys: 'metro' },
  { co: 'njjt', name: '南京地铁S7号线', relBase: '南京地铁S7号线', color: '#E89CAE', type: 'elevated', sys: 'metro' },
  { co: 'njjt', name: '南京地铁S8号线', relBase: '南京地铁S8号线', color: '#EA7600', type: 'elevated', sys: 'metro' },
  { co: 'njjt', name: '南京地铁S9号线', relBase: '南京地铁S9号线', color: '#FFC600', type: 'elevated', sys: 'metro' },

  // ---------------- 宁马城际轨道公司（私铁）：宁马线 S2 ----------------
  { co: 'ningma', name: '宁马线', relBase: '南京地铁S2号线/宁马线', color: '#93272C', type: 'elevated', sys: 'metro' },

  // ---------------- 滁州轨道交通公司（私铁）：宁滁线 ----------------
  { co: 'chuzhou', name: '宁滁线', relBase: '宁滁线', color: '#FF631B', type: 'elevated', sys: 'metro' },

  // ---------------- 南京公交集团（私铁）：有轨电车（sys=tram）----------------
  { co: 'nanjingbus', name: '麒麟有轨电车', color: '#57C45B', type: 'surface', sys: 'tram',
    relNames: ['南京麒麟有轨电车 马群→石杨路', '南京麒麟有轨电车 石杨路→马群'] },
  { co: 'nanjingbus', name: '河西有轨电车', color: '#46F0FF', type: 'surface', sys: 'tram',
    relNames: ['南京河西有轨电车 奥体中心→鱼嘴', '南京河西有轨电车 鱼嘴→奥体中心'] },

  // ---------------- 国铁城际铁道（私铁制式的国铁既有线）----------------
  // 宁安城际、巢马城际：OSM 无 subway route 关系（route=train 都是车次），用真实站点经纬度 + 真实轨道 way 线形。
  // 巢马 bridge/snapReach：巢马高速线与马鞍山南联络线端点相距 0.11–0.3 格（>30m 默认搭桥阈值），
  // 且马鞍山东站距联络线最近轨道点 1.22 格（超出默认 ±1 格吸附窗口），需要放宽才拼成完整走向。
  { co: 'guotie', name: '宁安城际', color: '#4C6E9E', type: 'surface', sys: 'metro',
    ways: ['宁安客专线', '马鞍山南联络线'],
    geoStops: [
      ['南京南', 31.9708, 118.7931], ['江宁西', 31.8255, 118.5910],
      ['马鞍山东', 31.6946, 118.5368], ['当涂东', 31.5635, 118.5212],
      ['芜湖东', 31.4138, 118.4026],
    ] },
  { co: 'guotie', name: '巢马城际', color: '#8A6D3B', type: 'surface', sys: 'metro',
    ways: ['巢马高速线', '马鞍山南联络线', '合福高速线'], bridge: 0.5, snapReach: 4,
    geoStops: [
      ['含山', 31.6587, 118.0662], ['郑蒲港', 31.5988, 118.3333],
      ['马鞍山南', 31.5946, 118.4987], ['马鞍山东', 31.6946, 118.5368],
    ] },
];
