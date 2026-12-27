// 大湾区 2035 规划落地：地铁 / 中运量（有轨电车）/ 城际高铁 的规划线站位与走线补全
// 数据来源：公开规划资料整理的车站序列 + tools/osm-cache-gba 下 OSM 在建/规划线路几何（plannedWays.json / plannedStations.json）
import fs from 'node:fs';
import path from 'node:path';

const BBOX = { s: 22.00, w: 112.42, n: 23.56, e: 114.52 };
const W = 432, H = 348, KX = W / (BBOX.e - BBOX.w), KY = H / (BBOX.n - BBOX.s);
const P = (lat, lon) => [+((lon - BBOX.w) * KX).toFixed(2), +((BBOX.n - lat) * KY).toFixed(2)];
const inBox = (lat, lon) => lat >= BBOX.s - 0.05 && lat <= BBOX.n + 0.05 && lon >= BBOX.w - 0.05 && lon <= BBOX.e + 0.05;
const norm = (s) => String(s || '').replace(/（[^）]*）|\([^)]*\)/g, '').replace(/[\s\u3000·•\-—_/]/g, '').replace(/站$/, '').trim();

// 少部分规划/新建站点在 OSM 节点缓存中没有可匹配名称，使用公开资料的大致经纬度兜底（500 m/格下足够示意）
const FALLBACK_LL = {
  '听海路': [22.500, 113.875], '西部物流': [22.530, 113.880], '金港北': [22.512, 113.868], '铲湾': [22.540, 113.860],
  '空港新城': [22.665, 113.790], '国际会议中心': [22.700, 113.775], '江围': [22.800, 113.930], '良安田': [22.745, 114.135],
  '狮子公园': [22.648, 113.835], '吉华医院': [22.630, 114.075], '松坪西': [22.552, 113.945], '西丽枢纽': [22.583, 113.950],
  '玉泉路': [22.575, 113.965], '文光': [22.575, 113.955], '学府医院': [22.610, 113.985], '云城': [22.570, 113.955],
  '油松': [22.648, 114.050], '上油松': [22.640, 114.058], '黄君山': [22.615, 114.085], '民宝': [22.625, 114.040], '华城': [22.640, 114.035],
  '雅源': [23.395, 113.220], '雅瑶': [23.425, 113.220], '江府': [23.285, 113.262], '桃源': [23.303, 113.275],
  '均禾': [23.332, 113.282], '白云大朗': [23.355, 113.290], '黄石': [23.230, 113.270], '棠景': [23.180, 113.260],
  '远景': [23.165, 113.258], '凤翔路': [23.245, 113.228],
  '潭村南': [23.115, 113.360], '马场': [23.128, 113.350], '华景北': [23.150, 113.360], '汇景路': [23.160, 113.375],
  '车陂西': [23.152, 113.390], '悦景路': [23.145, 113.420], '太和南': [23.300, 113.355],
  '海珠区政府': [23.080, 113.320], '振海路': [23.045, 113.315], '环岛路': [23.035, 113.330], '北联': [22.975, 113.290],
  '野生动物世界': [22.995, 113.305], '榄山': [22.905, 113.330], '禺山西路': [22.930, 113.330], '沙湾镇': [22.905, 113.330], '榄核': [22.835, 113.345],
  '广州大桥北': [23.100, 113.315], '广州大桥南': [23.093, 113.320],
  '北江大道': [23.180, 112.845], '三水医院': [23.175, 112.890], '西南街道': [23.165, 112.900], '东交公园': [23.155, 112.880],
  '科技西路': [23.070, 112.960], '科普中路': [23.065, 112.975], '小坑尾': [23.060, 112.990], '绿岛北': [23.025, 113.010], '绿岛湖中': [23.010, 113.005],
  '桂洲大道': [22.765, 113.270], '碧江南': [22.945, 113.235], '创智园': [23.028, 113.240], '广钢公园': [23.070, 113.235],
  '虎门大道': [22.815, 113.665], '虎门金捷路': [22.800, 113.670], '虎门光明路': [22.785, 113.670], '滨海湾': [22.755, 113.640],
  '青创城': [22.770, 113.655], '交椅湾西': [22.760, 113.725], '交椅湾': [22.760, 113.745],
  '长安新区': [22.760, 113.760], '长安建安路': [22.790, 113.800], '长安金沙': [22.795, 113.815], '长安乌沙村': [22.800, 113.820],
  '长安步行街': [22.812, 113.815], '长安汽车总站': [22.815, 113.805], '海悦花园': [22.830, 113.850], '松山湖企业总部': [22.920, 113.880],
  '金多港': [22.905, 113.890], '松山湖大学城': [22.900, 113.895], '中兴大道': [22.965, 113.930], '东坑南': [22.985, 113.945],
  '常平北环路': [22.995, 114.000], '常平北': [23.005, 114.010],
  '锦上路': [22.435, 114.063], '凹头': [22.447, 114.056], '牛潭尾': [22.466, 114.068], '新田': [22.495, 114.075], '古洞': [22.507, 114.088],
  '洲头': [22.505, 114.062], '河套': [22.515, 114.066], '皇岗口岸': [22.522, 114.075],
  '东涌西': [22.287, 113.932], '东涌东': [22.289, 113.955], '小蚝湾': [22.305, 113.995], '洪水桥': [22.432, 113.995],
  '关闸': [22.213, 113.549], '马场东': [22.207, 113.548], '新城A区北': [22.197, 113.548], '新城A区中': [22.190, 113.550],
  '新城A区南': [22.180, 113.553], '新城E区': [22.168, 113.563], '氹仔码头': [22.162, 113.578],
  '中信凯旋': [22.565, 113.445], '港城汇': [22.587, 113.452], '木河迳西路': [22.600, 113.440], '江滨西路': [22.580, 113.380],
  '华侨中学': [22.560, 113.390], '康华路': [22.545, 113.390], '孙文东路': [22.530, 113.390], '中山路': [22.515, 113.385],
  '兴文路': [22.495, 113.395], '长命水': [22.480, 113.410], '药学院': [22.470, 113.425],
  '龙城西': [22.735, 114.235], '金琥道': [22.505, 114.060], '蓝花道': [22.515, 114.065], '凤岗': [22.735, 114.146],
  '海上田园': [22.735, 113.790], '上寮': [22.785, 113.835], '田寮': [22.790, 113.850],
  '云峰路': [23.150, 113.505], '玉云路': [23.135, 113.500], '埔北路东': [23.095, 113.520], '埔北路西': [23.100, 113.505],
  '宏远路': [23.070, 113.515], '开创大道南': [23.055, 113.505], '东区路口': [23.050, 113.540], '南岗': [23.040, 113.545],
  '里湖新城': [23.205, 113.165], '里官路': [23.198, 113.172], '得胜': [23.190, 113.178], '青年湖': [23.182, 113.185],
  '新联': [23.175, 113.190], '胜利': [23.168, 113.194], '西华寺': [23.155, 113.200], '海南洲': [23.148, 113.203],
  '草场': [23.140, 113.205], '洲村': [23.132, 113.208], '浔峰岗北': [23.125, 113.210],
  '石𬒔': [23.015, 113.110], '绿岛湖中站': [23.010, 113.005],
};

// 站名在 OSM 中有多处同名/被误匹配时强制采用的位置
const FORCE_LL = {
  '南沙': [22.760, 113.545], '滨海湾': [22.748, 113.665], '高明': [22.900, 112.892], '鹤山西': [22.733, 112.901], '横栏': [22.550, 113.200],
};
// 规划线路（2035 剧本新增；全部为 metro / tram 或城际高铁）
export const PLANNED_2035 = [
  // ===== 深圳 2035 地铁规划 =====
  { name: '深圳地铁15号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#f97316', year: 2028, geom: ['深圳地铁15号线'],
    stations: ['听海路', '前保', '西部物流', '怡海', '四海', '东滨路', '创业路', '学府路', '深大北', '玉泉路', '朗山路', '西丽枢纽', '云城', '洪浪北', '宝安公园', '流塘', '西乡公园', '坪洲', '海城', '金港北', '铲湾'] },
  { name: '深圳地铁17号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#f472b6', year: 2029, geom: ['深圳地铁17号线'],
    stations: ['侨社', '嘉宾', '老街', '大塘龙', '笋岗', '笋岗北', '罗湖北', '德兴', '罗岗', '百鸽笼', '求水山', '南岭', '南岭北', '丹竹头', '石芽岭', '下李朗', '深朗', '上李朗'] },
  { name: '深圳地铁18号线', co: 'sz_metro', sys: 'metro', grade: 'M2', speed: 120, color: '#0ea5e9', year: 2030, geom: [], box: [22.62, 113.76, 22.83, 114.28],
    stations: ['空港新城', '国际会议中心', '海上田园', '沙井', '上寮', '田寮', '长圳', '光明城', '江围', '鹭湖', '平湖', '良安田', '白坭坑', '四联', '盐田路'] },
  { name: '深圳地铁19号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#a3e635', year: 2029, geom: ['深圳地铁19号线'],
    stations: ['南塘围', '人民医院', '汤坑', '锦龙', '新围', '宝山', '新和', '文化中心', '坪山中心', '燕子岭', '南布', '聚龙'] },
  { name: '深圳地铁22号线', co: 'sz_metro', sys: 'metro', grade: 'M2', speed: 100, color: '#ef4444', year: 2030, geom: ['深圳地铁22号线'],
    stations: ['上沙', '香蜜西', '国交中心', '香梅北', '梅丰', '凯丰', '民乐', '民新', '民治', '民治北', '松和', '富康', '岗头北', '风门坳', '观湖', '鹭湖', '松轩', '松元厦', '桂花', '库坑', '黎光'] },
  { name: '深圳地铁25号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#14b8a6', year: 2028, geom: ['深圳地铁25号线'],
    stations: ['石龙', '创意城', '石凹', '华昌', '华富', '龙华公园', '龙华', '景龙', '油福', '油松', '上油松', '黄君山', '贝尔路', '吉华医院'] },
  { name: '深圳地铁27号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#8b5cf6', year: 2029, geom: ['深圳地铁27号线'],
    stations: ['松坪西', '西丽高铁', '文光', '西丽', '丽山', '丽水', '学府医院', '南山智园', '长岭陂', '北站西广场', '民丰路', '白石龙', '民康', '民宝', '华城', '银泉', '油福', '松和', '岗头西'] },
  { name: '深圳地铁29号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#06b6d4', year: 2028, geom: ['深圳地铁29号线'],
    stations: ['红树湾南', '白石洲', '白石洲北', '欧洲城', '珠光', '西丽东', '西丽高铁', '西丽西', '兴东'] },
  { name: '深圳地铁32号线', co: 'sz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#84cc16', year: 2028, geom: ['深圳地铁32号线'],
    stations: ['溪涌', '上洞', '土洋', '葵涌', '葵涌东'] },
  // ===== 广州 2035 地铁规划（站点明确的近期/在建线路）=====
  { name: '广州地铁8号线北延段', co: 'gz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#00843d', year: 2027, geom: ['广州地铁8号线北延段'],
    stations: ['滘心', '凤翔路', '江高', '江村', '江府', '水沥', '神山东', '东镜', '雅源', '雅瑶', '秀全公园', '广州北'] },
  { name: '广州地铁24号线', co: 'gz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#7c3aed', year: 2028, geom: ['广州地铁24号线'],
    stations: ['江府', '桃源', '均禾', '白云大朗', '夏茅', '黄石', '广州白云', '棠景', '远景', '梓元岗', '纪念堂'] },
  { name: '广州地铁19号线', co: 'gz_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#0ea5e9', year: 2030, geom: [], box: [23.08, 113.30, 23.16, 113.48],
    stations: ['龙潭村', '赤岗', '磨碟沙', '潭村南', '潭村', '马场', '华景路', '华景北', '汇景路', '车陂西', '大观南路', '悦景路', '岐山', '姬堂', '黄埔'] },
  { name: '广州地铁26号线', co: 'gz_metro', sys: 'metro', grade: 'M2', speed: 120, color: '#f43f5e', year: 2030, geom: [], box: [22.82, 113.24, 23.34, 113.42],
    stations: ['太和', '太和南', '上南村', '大源', '南湖', '同和', '京溪路', '沙太南路', '沙河', '杨箕东', '五羊邨', '广州大桥北', '广州大桥南', '客村', '海珠区政府', '上涌', '振海路', '环岛路', '如意路', '上漖', '北联', '群贤路', '野生动物世界', '钟村', '市广路', '富豪山庄', '榄山', '禺山西路', '福龙路', '沙湾镇', '榄核'] },
  // ===== 佛山 2035 地铁规划 =====
  { name: '佛山地铁4号线', co: 'fs_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#0e7490', year: 2028, geom: ['佛山地铁4号线'],
    stations: ['北江大道', '西青大道', '三水医院', '西南街道', '东交公园', '莲子塘', '新城医院', '大江社村', '狮山北', '博爱路', '科技西路', '科普中路', '小坑尾', '佛山西', '下柏', '罗务路', '绿岛北', '绿岛湖中', '莲塘', '张槎', '江湾路', '佛山大道', '季华园', '文华公园', '季华六路', '石𬒔', '季华东路', '平胜', '瓜步', '平南工业区', '平顺东路', '三山新城南', '港口路'] },
  { name: '佛山地铁11号线', co: 'fs_metro', sys: 'metro', grade: 'M2', speed: 100, color: '#7e22ce', year: 2030, geom: ['佛山地铁11号线'],
    stations: ['细滘', '红旗路', '桂洲大道', '容奇渡口', '德胜西路', '宝林寺', '南国路', '东乐路', '云路公园', '永丰市场', '顺德站', '碧江南', '碧江', '陈村东', '陈村北', '林岳东', '港口路', '创智园', '三山新城', '花围', '广钢公园', '鹤洞东'] },
  // ===== 东莞 2035 地铁规划 =====
  { name: '东莞地铁3号线', co: 'dg_metro', sys: 'metro', grade: 'M2', speed: 120, color: '#e11d48', year: 2030, geom: [], box: [22.74, 113.65, 23.02, 114.03],
    stations: ['交椅湾', '长安新区', '长安建安路', '长安金沙', '长安乌沙村', '长安步行街', '长安汽车总站', '海悦花园', '松山湖企业总部', '金多港', '松山湖大学城', '松山湖', '松山湖北', '中兴大道', '东坑南', '常平北环路', '常平北', '常平火车站', '东莞东'] },
  // ===== 中山 规划轨道 1 号线 =====
  { name: '中山轨道交通1号线', co: 'zs_metro', sys: 'metro', grade: 'M1', speed: 80, color: '#d97706', year: 2030, geom: ['中山轨道交通1号线'],
    stations: ['中信凯旋', '港城汇', '木河迳西路', '中山北', '江滨西路', '华侨中学', '康华路', '孙文东路', '中山路', '兴文路', '长命水', '药学院'] },
  // ===== 香港 2035 =====
  { name: '港铁北环线', co: 'hk_mtr', sys: 'metro', grade: 'M2', speed: 120, color: '#b45309', year: 2034, geom: ['港鐵北環綫主綫 MTR Northern Link Main Line', '港鐵北環綫 MTR Northern Link'],
    stations: ['锦上路', '凹头', '牛潭尾', '新田', '古洞'] },
  { name: '港铁北环线支线', co: 'hk_mtr', sys: 'metro', grade: 'M2', speed: 120, color: '#b45309', year: 2034, geom: ['港鐵北環綫支綫 MTR Northern Link Spur Line'],
    stations: ['新田', '洲头', '河套', '皇岗口岸'] },
  // ===== 澳门轻轨东线 =====
  { name: '澳门轻轨东线', co: 'mo_lrt', sys: 'metro', grade: 'M1', speed: 80, color: '#9333ea', year: 2028, geom: ['澳門輕軌東線 (興建中)', '澳門輕軌東線延伸線 (興建中)'],
    stations: ['关闸', '马场东', '新城A区北', '新城A区中', '新城A区南', '新城E区', '氹仔码头'] },
  // ===== 中运量（有轨电车形式）规划落地 =====
  { name: '南海有轨电车2号线', co: 'fs_metro', sys: 'tram', grade: 'T1', speed: 60, color: '#16a34a', year: 2027, geom: ['南海有轨电车2号线', '南海有轨电车2号线延伸段'],
    stations: ['里湖新城', '里官路', '得胜', '青年湖', '新联', '胜利', '青创城', '西华寺', '海南洲', '草场', '洲村', '浔峰岗北'] },
];

// 2035 对既有线路的延伸/改扩建（保持原线名，追加新站并重算走线）
export const OVERRIDES_2035 = [
  { name: '广州地铁12号线', insertAfter: { '广州体育馆': ['景泰', '柯子岭', '中医药大学', '麓湖', '淘金', '建设六马路', '烈士陵园', '东湖'] }, geom: ['广州地铁12号线'], applyTo2027: true },
  { name: '深圳地铁20号线', append: ['机场东', '狮子公园', '航城大道东', '西乡公园', '文汇', '甲岸', '中山公园西', '南头古城', '深大', '高新园', '白石洲'], geom: ['深圳地铁20号线二期'] },
  { name: '深圳地铁10号线', prepend: ['金琥道', '蓝花道'], append: ['凤岗', '龙城西'], geom: [] },
  { name: '东莞地铁2号线', append: ['虎门北', '虎门大道', '虎门金捷路', '虎门光明路', '滨海湾', '青创城', '港澳码头', '交椅湾西', '交椅湾'], geom: ['东莞轨道交通2号线'] },
  { name: '港铁东铁线', insertAfter: { '落马洲': ['古洞'] }, geom: [] },
  { name: '港铁东涌线', prepend: ['东涌西'], insertAfter: { '东涌': ['东涌东', '小蚝湾'] }, geom: ['港鐵東涌綫 MTR Tung Chung Line', '新建東涌線分支 New Tracks of Tung Chung Line'] },
  { name: '港铁屯马线', insertAfter: { '天水围': ['洪水桥'] }, geom: ['港鐵屯馬綫 MTR Tuen Ma Line'] },
  { name: '黄埔有轨电车2号线', replace: ['地铁香雪', '黄埔图书馆', '下中路', '萝峰', '香雪大道东', '香雪公园', '玉岩路', '云峰路', '玉云路', '云埔工业区', '云埔三路', '云埔一路', '元岗', '埔北路东', '埔北路西', '埔南路', '宏远路', '开创大道南', '东区路口', '南岗'], geom: ['广州黄埔有轨电车2号线'] },
];

// 既有规划城际/高铁线路与 OSM 在建几何的对应（用于重算走线弯点、消除直线拉通）
export const RAIL_GEOM_2035 = {
  '深惠城际': ['深惠城际线'],
  '深大城际': ['深大城际线'],
  '南中城际': ['南沙至珠海（中山）城际铁路', '南珠中城际北行线路（计划中）', '南珠中城际南行线路（计划中）', '广州地铁18号线南延段'],
  '南中城际（珠海段）': ['南珠高速线'],
  '深汕高铁': ['深汕高速线'],
  '深南高铁': ['深湛线', '南珠高速线'],
  '珠肇高铁': ['南珠高速线', '珠肇高速线'],
  '芳白城际': ['广州地铁22号线'],
  '广花城际': ['广州地铁18号线'],
  '佛穗莞城际': ['佛穗莞城际线'],
  '广河高铁': ['广河高速线'],
  '广珠澳高铁': ['广中澳高铁', '广中珠澳高速铁路（规划）', '南珠高速线'],
};

function makeLookup(CACHE) {
  const idx = new Map();
  const add = (raw, lat, lon, pri, src) => {
    if (!raw || lat == null || lon == null) return;
    if (!inBox(lat, lon)) return;
    const [x, y] = P(lat, lon);
    for (const k of new Set([norm(raw), String(raw).trim(), String(raw).trim().replace(/站$/, '')])) {
      if (!k) continue;
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push({ x, y, lat, lon, pri, src });
    }
  };
  try {
    const st = JSON.parse(fs.readFileSync(path.join(CACHE, 'stations.json'), 'utf8')).elements || [];
    for (const e of st) {
      const t = e.tags || {};
      const raw = t['name:zh-Hans'] || t['name:zh'] || t.name || '';
      const isSt = /^(station|halt)$/.test(t.railway || '') || t.public_transport === 'station';
      if (!isSt) continue;
      const lat = e.lat != null ? e.lat : (e.center && e.center.lat), lon = e.lon != null ? e.lon : (e.center && e.center.lon);
      add(raw, lat, lon, t.railway === 'station' ? 4 : 3, 'st');
    }
  } catch {}
  try {
    const pl = JSON.parse(fs.readFileSync(path.join(CACHE, 'plannedStations.json'), 'utf8')).elements || [];
    for (const e of pl) {
      if (e.type !== 'node') continue;
      const t = e.tags || {};
      const raw = t.name || t['name:zh'] || '';
      const isStop = !!(t['construction:railway'] || t['proposed:railway'] || t['construction:public_transport']);
      if (!isStop) continue;
      const lat = e.lat, lon = e.lon;
      add(raw, lat, lon, 4, 'pl');
    }
  } catch {}
  const fallback = new Map();
  for (const nm in FALLBACK_LL) { const [lat, lon] = FALLBACK_LL[nm]; const [x, y] = P(lat, lon); fallback.set(norm(nm), { x, y, lat, lon, pri: 2, src: 'fb' }); }
  const allOf = (name) => {
    const k = norm(name);
    const fk = FORCE_LL[name] || FORCE_LL[k];
    if (fk) { const [x, y] = P(fk[0], fk[1]); return [{ x, y, lat: fk[0], lon: fk[1], pri: 5, src: 'force' }]; }
    let arr = idx.get(k) || idx.get(name) || null;
    if (arr && arr.length) return arr.slice();
    if (fallback.has(k)) return [fallback.get(k)];
    if (FALLBACK_LL[name] != null) { const [lat, lon] = FALLBACK_LL[name]; const [x, y] = P(lat, lon); return [{ x, y, lat, lon, pri: 2, src: 'fb' }]; }
    return [];
  };
  const lk = (name, near) => {
    const arr = allOf(name);
    if (!arr.length) return null;
    if (near && arr.length > 1) {
      let best = arr[0], bd = Infinity;
      for (const c of arr) { const d = Math.hypot(c.x - near.x, c.y - near.y) - c.pri * 0.15; if (d < bd) { bd = d; best = c; } }
      return best;
    }
    let best = arr[0];
    for (const c of arr) if (c.pri > best.pri) best = c;
    return best;
  };
  lk.all = allOf;
  return lk;
}

function makeGroups(CACHE) {
  const map = new Map();
  try {
    const els = JSON.parse(fs.readFileSync(path.join(CACHE, 'plannedWays.json'), 'utf8')).elements || [];
    for (const w of els) {
      if (w.type !== 'way' || !w.geometry || !w.geometry.length) continue;
      const t = w.tags || {};
      const nm = t.name || '';
      if (!nm) continue;
      if (!map.has(nm)) map.set(nm, []);
      map.get(nm).push(w);
    }
  } catch {}
  return map;
}
function collectWays(groups, names) {
  const out = [];
  if (!names || !names.length) return out;
  for (const g of names) {
    for (const [k, arr] of groups) {
      if (k === g || k.startsWith(g) || k.indexOf(g) >= 0) out.push(...arr);
    }
  }
  return out;
}
function buildGraph(ways) {
  const pts = [], ptKey = new Map(), adj = [];
  const nodeOf = (x, y) => {
    const k = Math.round(x * 40) + ',' + Math.round(y * 40);
    let id = ptKey.get(k);
    if (id == null) { id = pts.length; pts.push([x, y]); ptKey.set(k, id); adj.push([]); }
    return id;
  };
  for (const w of ways) {
    const geo = w.geometry || [];
    let prev = -1;
    for (const g of geo) {
      if (g.lat == null || g.lon == null || !inBox(g.lat, g.lon)) { prev = -1; continue; }
      const [x, y] = P(g.lat, g.lon);
      const id = nodeOf(x, y);
      if (prev >= 0 && prev !== id) {
        const wgt = Math.hypot(pts[id][0] - pts[prev][0], pts[id][1] - pts[prev][1]);
        if (wgt < 60) { adj[prev].push([id, wgt]); adj[id].push([prev, wgt]); }
      }
      prev = id;
    }
  }
  return { pts, adj };
}
function nearestNode(G, x, y, maxD) {
  let best = -1, bd = maxD;
  for (let i = 0; i < G.pts.length; i++) { const d = Math.hypot(G.pts[i][0] - x, G.pts[i][1] - y); if (d < bd) { bd = d; best = i; } }
  return best;
}
function dijkstra(G, x0, y0, x1, y1, snap, maxRatio) {
  if (!G || !G.pts.length) return null;
  const a = nearestNode(G, x0, y0, snap), b = nearestNode(G, x1, y1, snap);
  if (a < 0 || b < 0) return null;
  const direct = Math.hypot(x1 - x0, y1 - y0);
  if (a === b) return [[x0, y0], [x1, y1]];
  const maxDist = Math.max(direct * (maxRatio || 3.2), direct + 8);
  const N = G.pts.length, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const heap = [[0, a]]; dist[a] = 0; let found = false;
  while (heap.length) {
    let mi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[mi][0]) mi = i;
    const [du, u] = heap[mi]; heap[mi] = heap[heap.length - 1]; heap.pop();
    if (du > dist[u] || du > maxDist) continue;
    if (u === b) { found = true; break; }
    for (const [v, w] of G.adj[u]) {
      const nd = du + w;
      if (nd < dist[v] && nd <= maxDist) { dist[v] = nd; prev[v] = u; heap.push([nd, v]); }
    }
  }
  if (!found) return null;
  const path = []; for (let u = b; u >= 0; u = prev[u]) path.push(G.pts[u]); path.reverse();
  return path;
}
function dpOpen(pts, eps) {
  const n = pts.length; if (n < 3) return pts.slice();
  const keep = new Array(n).fill(0); keep[0] = keep[n - 1] = 1; const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > best) { best = d; bi = i; } }
    if (best > eps) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function routeBest(Gs, p, q, snap, maxRatio) {
  const list = Array.isArray(Gs) ? Gs : (Gs ? [Gs] : []);
  let best = null, bestLen = Infinity;
  for (const G of list) {
    if (!G || !G.pts || !G.pts.length) continue;
    const path = dijkstra(G, p[0], p[1], q[0], q[1], snap || 7, maxRatio || 3.4);
    if (!path || path.length < 2) continue;
    const L = pathLen(path);
    const direct = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (direct > 1 && L / direct > (maxRatio || 3.4)) continue;
    if (L < bestLen) { best = path; bestLen = L; }
  }
  return best;
}
function pathLen(path) { let l = 0; for (let i = 1; i < path.length; i++) l += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); return l; }
function bendsFromPath(path) {
  if (!path || path.length < 3) return [];
  let simp = dpOpen(path, 0.12);
  // 保底：抽稀后若几乎直线则保留原路径的少量折点，避免看起来是硬直线
  let inner = simp.slice(1, -1);
  if (!inner.length && path.length > 3) {
    const step = Math.max(1, Math.floor((path.length - 2) / 6));
    for (let k = 1; k < path.length - 1; k += step) inner.push(path[k]);
  }
  if (inner.length > 10) { const out = []; const step = inner.length / 10; for (let k = 0; k < 10; k++) out.push(inner[Math.floor(k * step)]); inner = out; }
  return inner.map((pt) => [+pt[0].toFixed(2), +pt[1].toFixed(2)]);
}
function bendsBetween(Gs, p, q, snap) {
  const path = routeBest(Gs, p, q, snap || 7, 3.4);
  return bendsFromPath(path);
}
function sampleAlong(poly, f) {
  // poly: [[x,y],...]; f in [0,1] by cumulative distance
  let total = 0; for (let i = 1; i < poly.length; i++) total += Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
  if (total <= 1e-6) return poly[0].slice();
  const target = total * Math.max(0, Math.min(1, f));
  let acc = 0;
  for (let i = 1; i < poly.length; i++) {
    const l = Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
    if (acc + l >= target) { const t = l > 1e-9 ? (target - acc) / l : 0; return [poly[i - 1][0] + (poly[i][0] - poly[i - 1][0]) * t, poly[i - 1][1] + (poly[i][1] - poly[i - 1][1]) * t]; }
    acc += l;
  }
  return poly[poly.length - 1].slice();
}

function buildOne(spec, ctx) {
  const { lookup, groups, pin } = ctx;
  const names = spec.stations.slice();
  const ways = collectWays(groups, spec.geom);
  const G = ways.length ? buildGraph(ways) : null;
  const graphList = [];
  if (G) graphList.push(G);
  for (const g of spec.geom || []) { const ws = collectWays(groups, [g]); if (ws.length) { const gg = buildGraph(ws); if (gg.pts.length) graphList.push(gg); } }
  const Gs = graphList.length ? graphList : (G ? [G] : []);
  // 几何点云：用于同名站消歧与区域约束
  const gpts = [];
  for (const w of ways) for (const g of w.geometry || []) { if (g.lat != null && inBox(g.lat, g.lon)) gpts.push(P(g.lat, g.lon)); }
  let bx0 = -1e9, by0 = -1e9, bx1 = 1e9, by1 = 1e9;
  if (gpts.length) {
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
    for (const p of gpts) { if (p[0] < mnx) mnx = p[0]; if (p[0] > mxx) mxx = p[0]; if (p[1] < mny) mny = p[1]; if (p[1] > mxy) mxy = p[1]; }
    bx0 = mnx - 14; bx1 = mxx + 14; by0 = mny - 14; by1 = mxy + 14;
  } else if (spec.box) {
    const [s0, w0, n0, e0] = spec.box; const a = P(n0, w0), b = P(s0, e0);
    bx0 = a[0] - 4; by0 = a[1] - 4; bx1 = b[0] + 4; by1 = b[1] + 4;
  }
  const dGeom = (x, y) => {
    if (!gpts.length) return 0;
    let m = 1e9;
    for (const p of gpts) { const d = Math.abs(p[0] - x) + Math.abs(p[1] - y); if (d < m) m = d; }
    return m;
  };
  const coords = new Array(names.length).fill(null);
  const pending = [];
  for (let i = 0; i < names.length; i++) {
    const nm = names[i];
    if (pin && pin[nm]) { coords[i] = [+pin[nm].x, +pin[nm].y]; continue; }
    let cands = (lookup.all(names[i]) || []).filter((c) => c.x >= bx0 && c.x <= bx1 && c.y >= by0 && c.y <= by1);
    if (cands.length) {
      if (gpts.length) {
        const scored = cands.map((c) => ({ c, d: dGeom(c.x, c.y) })).sort((a, b) => a.d - b.d);
        if (scored[0].d <= 16) cands = scored.filter((o) => o.d <= scored[0].d + 1.6).map((o) => o.c);
        else cands = scored.slice(0, 1).map((o) => o.c);
      } else {
        // 同坐标同名去重
        const seen = new Set(); cands = cands.filter((c) => { const k = Math.round(c.x * 4) + ',' + Math.round(c.y * 4); if (seen.has(k)) return false; seen.add(k); return true; });
      }
      if (cands.length === 1) { coords[i] = [+cands[0].x, +cands[0].y]; continue; }
    }
    pending.push(i);
  }
  // 顺序消歧：未定站用候选里离已定相邻站最近的一个
  let guard = 0;
  while (pending.length && guard++ < 40) {
    let progress = false;
    for (let pi = pending.length - 1; pi >= 0; pi--) {
      const i = pending[pi], cands = (lookup.all(names[i]) || []).filter((c) => c.x >= bx0 && c.x <= bx1 && c.y >= by0 && c.y <= by1);
      if (!cands.length) { pending.splice(pi, 1); progress = true; continue; }
      let near = null;
      for (let d = 1; d < names.length; d++) {
        if (i - d >= 0 && coords[i - d]) { near = coords[i - d]; break; }
        if (i + d < names.length && coords[i + d]) { near = coords[i + d]; break; }
      }
      if (!near) continue;
      let best = cands[0], bd = Infinity;
      for (const c of cands) { const dd = Math.hypot(c.x - near[0], c.y - near[1]); if (dd < bd) { bd = dd; best = c; } }
      coords[i] = [+best.x, +best.y]; pending.splice(pi, 1); progress = true;
    }
    if (!progress) break;
  }
  for (const i of pending) { // 无任何参考：取候选第一个或归零占位（后续插值处理）
    const cands = (lookup.all(names[i]) || []);
    if (cands.length) coords[i] = [+cands[0].x, +cands[0].y];
  }
  // 已知锚点
  const anchors = []; for (let i = 0; i < names.length; i++) if (coords[i]) anchors.push(i);
  if (!anchors.length) return null;
  // 缺失站：沿锚点间路径（有几何走几何，无几何走直线）插值
  for (let k = 0; k < anchors.length - 1; k++) {
    const ia = anchors[k], ib = anchors[k + 1]; if (ib - ia <= 1) continue;
    const pa = coords[ia], pb = coords[ib];
    const path = (Gs.length ? routeBest(Gs, pa, pb, 8, 3.8) : null) || [pa, pb];
    for (let i = ia + 1; i < ib; i++) {
      const f = (i - ia) / (ib - ia);
      const pt = sampleAlong(path, f);
      coords[i] = [+pt[0].toFixed(2), +pt[1].toFixed(2)];
    }
  }
  const firstA = anchors[0], lastA = anchors[anchors.length - 1];
  if (firstA > 0) {
    const p0 = coords[firstA], p1 = coords[anchors.length > 1 ? anchors[1] : firstA];
    let dx = p0[0] - p1[0], dy = p0[1] - p1[1]; const L = Math.hypot(dx, dy) || 1;
    const gap = anchors.length > 1 ? Math.max(1, anchors[1] - firstA) : (firstA + 1);
    const stepLen = Math.max(1.0, L / gap); const ux = dx / L, uy = dy / L;
    for (let i = firstA - 1; i >= 0; i--) { const k = firstA - i; coords[i] = [+(p0[0] + ux * stepLen * k).toFixed(2), +(p0[1] + uy * stepLen * k).toFixed(2)]; }
  }
  if (lastA < names.length - 1) {
    const p0 = coords[lastA], pPrev = anchors.length > 1 ? coords[anchors[anchors.length - 2]] : null;
    let dx = pPrev ? p0[0] - pPrev[0] : 1, dy = pPrev ? p0[1] - pPrev[1] : 0; const L = Math.hypot(dx, dy) || 1;
    const gap = pPrev ? Math.max(1, lastA - anchors[anchors.length - 2]) : 1;
    const stepLen = Math.max(1.0, L / gap); const ux = dx / L, uy = dy / L;
    for (let i = lastA + 1; i < names.length; i++) { const k = i - lastA; coords[i] = [+(p0[0] + ux * stepLen * k).toFixed(2), +(p0[1] + uy * stepLen * k).toFixed(2)]; }
  }
  for (let i = 0; i < names.length; i++) if (!coords[i]) { const r = lookup(names[i]); coords[i] = r ? [r.x, r.y] : [0, 0]; }
  const tp0 = spec.sys === 'tram' ? 'surface' : (spec.sys === 'hsr' ? 'elevated' : 'underground');
  const stArr = names.map((nm, i) => {
    const c = coords[i];
    let bends = i > 0 ? bendsBetween(Gs, coords[i - 1], c, spec.snap || 7) : [];
    // 无几何的线路：按站间折线（由上下游站点顺序）保持简洁，不硬造弯点
    const tp = (spec.types && spec.types[nm]) || tp0;
    return [nm, +(+c[0]).toFixed(2), +(+c[1]).toFixed(2), spec.grade === 'HSR' ? 'L' : 'M', spec.year || 2035, tp, bends];
  });
  const majType = stArr.filter((x) => x[5] === 'elevated').length > stArr.length / 2 ? 'elevated' : (stArr.filter((x) => x[5] === 'surface').length >= stArr.length / 2 ? 'surface' : 'underground');
  return { co: spec.co, sys: spec.sys, grade: spec.grade, speed: spec.speed, name: spec.name, color: spec.color, type: majType,
    size: spec.grade === 'HSR' ? 'L' : 'M', year: spec.year || 2035, railway: spec.railway || undefined, stations: stArr };
}

export function buildGbaPlanned(opts = {}) {
  const CACHE = opts.CACHE || process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-gba';
  const lookup = makeLookup(CACHE);
  const groups = makeGroups(CACHE);
  const ctx = { lookup, groups, pin: null };
  const planned = [];
  const missing = [];
  for (const spec of PLANNED_2035) {
    // 记录缺坐标站名（仅统计，便于校验）
    for (const nm of spec.stations) {
      const k = norm(nm); const has = fallbackHas(k, lookup, nm);
      if (!has) missing.push(spec.name + ':' + nm);
    }
    const l = buildOne(spec, ctx);
    if (l && l.stations.length >= 2) planned.push(l);
  }
  const overrides = OVERRIDES_2035.map((op) => ({ name: op.name, sys: op.sys || null, op }));
  return { planned, overrides, missing, _ctx: { lookup, groups } };

  function fallbackHas(k, lk, nm) { return !!lk(nm); }
}

// 在 2035 剧本中对既有线路执行延伸/改扩建
export function applyGbaOverrides(lines, ops) {
  const CACHE = process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-gba';
  const lookup = makeLookup(CACHE);
  const groups = makeGroups(CACHE);
  let out = lines.slice();
  for (const op of ops) {
    const idx = out.findIndex((l) => l.name === op.name);
    if (idx < 0) continue;
    const base = out[idx];
    const baseSt = base.stations.map((s) => s.slice());
    const pins = {}; for (const s of baseSt) pins[s[0]] = { x: s[1], y: s[2] };
    let names = baseSt.map((s) => s[0]);
    if (op.replace) names = op.replace.slice();
    else {
      if (op.prepend) names = op.prepend.concat(names);
      if (op.append) names = names.concat(op.append);
      if (op.insertAfter) {
        const nn = [];
        for (const nm of names) { nn.push(nm); if (op.insertAfter[nm]) nn.push(...op.insertAfter[nm]); }
        names = nn;
      }
    }
    const spec = { name: base.name, co: base.co, sys: base.sys, grade: base.grade, speed: base.speed, color: base.color, year: 2035, geom: op.geom || [], stations: names };
    const built = buildOne(spec, { lookup, groups, pin: pins });
    if (built && built.stations.length >= 2) {
      // 既有区间的折点沿用原线，只有新增/改动的区间才用新算的折点
      const baseBends = new Map();
      for (let i = 1; i < base.stations.length; i++) baseBends.set(base.stations[i - 1][0] + '\u0001' + base.stations[i][0], base.stations[i][6] || []);
      for (let i = 1; i < built.stations.length; i++) {
        const key = built.stations[i - 1][0] + '\u0001' + built.stations[i][0];
        if (baseBends.has(key)) built.stations[i][6] = baseBends.get(key).map((q) => q.slice());
      }
      built.railway = base.railway || undefined;
      built.size = base.size || built.size;
      out[idx] = built;
    }
  }
  return out;
}

// 用 OSM 在建几何重算规划城际/高铁走线弯点（站点坐标保持不变）
export function rerouteGbaRails(lines, map) {
  const CACHE = process.env.CM_CACHE || 'C:/Users/zuni/.gemini/antigravity/scratch/maanshan-metro-bus/tools/osm-cache-gba';
  const groups = makeGroups(CACHE);
  const out = lines.map((line) => {
    const geoms = map && map[line.name];
    if (!geoms || !geoms.length) return line;
    const Gs = [];
    const wall = collectWays(groups, geoms);
    if (wall.length) Gs.push(buildGraph(wall));
    for (const g of geoms) { const ws = collectWays(groups, [g]); if (ws.length) Gs.push(buildGraph(ws)); }
    if (!Gs.length) return line;
    const stations = line.stations.map((s) => s.slice());
    for (let i = 1; i < stations.length; i++) {
      const p = [stations[i - 1][1], stations[i - 1][2]], q = [stations[i][1], stations[i][2]];
      const b = bendsBetween(Gs, p, q, 8);
      if (b.length) stations[i][6] = b;
    }
    return Object.assign({}, line, { stations });
  });
  return out;
}
