// 宁马双城 2027 既有线网：运营主体 + 线路规格（v2：按用户 2026-12-19 反馈修订）。
// 站序与线形来自 OpenStreetMap 的 route 关系（由 nj-make-osdata.mjs 落成 line-rels/relgeometry）。
//
// 公司分五类：
//   1) 南京地铁集团 —— existing 既有铁路（公共主体），14 条地铁线
//   2) 宁马城际轨道公司 —— private 私铁，宁马线 S2、宁芜铁路（紫金山—塔桥）
//   3) 滁州轨道交通公司 —— private 私铁，宁滁线
//   4) 南京公交集团 —— private 私铁，河西/麒麟有轨电车（sys=tram）
//   5) 国铁城际铁道 —— private 私铁制式的国铁既有线：宁安、巢马、沪宁城际、沪宁沿江、宁杭、宁启、宁合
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
    pinStops: ['马鞍山东'],   // 与宁安城际共用马鞍山东客站（不被联络线端点吸走 1 格）
    geoStops: [
      ['巢湖东', 31.6202593, 117.920344], ['含山', 31.6586556, 118.0662308],
      ['郑蒲港', 31.5988469, 118.3332727], ['马鞍山南', 31.5946489, 118.4987174],
      ['马鞍山东', 31.6946178, 118.5367785],
    ] },

  // ---------------- 国铁城际铁道：用户 2026-12-20 选定的 6 条国铁/城际 ----------------
  // 站序用真实站点经纬度（geoStops），线形用 OSM 该线的真实轨道 way；宁淮城际在建、OSM 仅 2 段短桩，走直线兜底。
  { co: 'guotie', name: '沪宁城际铁路', color: '#2F6FB0', type: 'elevated', sys: 'metro',
    ways: ['沪宁城际线'],
    geoStops: [
      ['南京', 32.0887235, 118.7917463], ['仙林', 32.1248804, 118.9075747],
      ['宝华山', 32.1515717, 119.0501576],
    ] },
  { co: 'guotie', name: '沪宁沿江高速铁路', color: '#0F8B8D', type: 'elevated', sys: 'metro',
    ways: ['沪宁沿江高速线', '仙宁线'], bridge: 0.6,   // 仙宁线是南京南站接沿江线的进场段；沿江线端点搭在仙宁线中途
    geoStops: [
      ['南京南', 31.970797, 118.7930516], ['句容', 31.9225579, 119.1666758],
    ] },
  { co: 'guotie', name: '宁杭高速铁路', color: '#C8502E', type: 'elevated', sys: 'metro',
    ways: ['宁杭高速线'],
    geoStops: [
      ['南京南', 31.970797, 118.7930516], ['江宁', 31.9386994, 118.8939146],
      ['句容西', 31.8347241, 118.9747075], ['溧水', 31.6813415, 119.0909653],
    ] },
  { co: 'guotie', name: '宁启铁路', color: '#5E8C31', type: 'surface', sys: 'metro',
    ways: ['宁启线'],
    // 林场站经永林联络线接入宁启线：OSM 里两股道只差约 15 m 却没共点，这里取永林联络线林场段的真实折点
    // 补一段连接线（末点与宁启线西端共点），让林场→六合→仪征拼成一条连续折线
    links: [[
      [324.346, 211.798], [324.156, 211.443], [322.863, 209.351], [322.71, 209.093],
      [322.22, 208.253], [318.971, 202.68], [318.847, 202.439], [318.724, 202.157],
      [318.5, 201.576], [318.434, 201.335], [318.354, 201.342], [318.317, 201.082],
      [318.303, 200.852], [318.309, 200.64], [318.325, 200.506], [318.36, 200.353],
      [318.395, 200.236], [318.445, 200.095], [318.504, 199.955], [318.9249, 199.2092],
    ]],
    geoStops: [
      ['林场', 32.1491732, 118.6889069], ['六合', 32.3679416, 118.8413248],
      ['仪征', 32.316103, 119.144641],
    ] },
  { co: 'guotie', name: '宁合铁路', color: '#7A4FA0', type: 'surface', sys: 'metro',
    ways: ['沪蓉线'],
    geoStops: [
      ['南京南', 31.970797, 118.7930516], ['全椒', 32.0623412, 118.277426],
      ['黄庵', 32.0134799, 118.0456978],
    ] },
  // 宁芜铁路 紫金山—塔桥 段独立成线，交给宁马城际轨道公司运营
  { co: 'ningma', name: '宁芜铁路', color: '#8C6239', type: 'surface', sys: 'metro',
    ways: ['宁芜线'],
    geoStops: [
      ['紫金山', 32.0886743, 118.8923959], ['沧波门', 32.0327329, 118.8775911],
      ['光华门', 32.0172432, 118.8230514], ['中华门', 32.0082359, 118.7721046],
      ['西善桥', 31.9682931, 118.7184774], ['建宁', 31.9494329, 118.6876361],
      ['古雄', 31.9199305, 118.6564171], ['江宁镇', 31.8624341, 118.6061491],
      ['铜井', 31.8010699, 118.5619085], ['安江', 31.7551098, 118.5279354],
      ['慈湖', 31.7390895, 118.5099035], ['马鞍山', 31.70949, 118.4968422],
      ['采石', 31.6566848, 118.467107], ['黄梅山', 31.6065642, 118.4824785],
      ['当涂', 31.5603532, 118.4754272], ['塔桥', 31.4690338, 118.4169898],
    ] },
];
