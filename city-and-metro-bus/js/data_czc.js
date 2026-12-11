'use strict';
// 滁州核心区 · 2000 场景（地图 id = czc）。由 data_cz.js 派生（tools/build-czc.mjs）：
// 只保留滁州市区（琅琊区、南谯区）与来安县、全椒县、天长市，定远、凤阳、明光在本图里是「不含」的背景片区。
// 坐标沿用同一套 ll(纬度,经度)，投影原点由 geo_czc.js 的 proj 给出，因此与 cz 图完全同源。
// 京沪高铁滁州站（2011）、长三角城市群（2016）与一体化（2019）、宁滁城际滁州段（2023）为史实参考；
// 2000 年人口与就业分布、增长曲线、造价、票价与拨款为估算；2023 年之后为模拟。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.czc; if (!G) return;
  // 本文件的经纬度按国内地图常用的 GCJ-02 坐标填写，换算为 OSM 使用的 WGS-84 后再投影
  const P = G.proj, ll = function (lat, lon) { const w = CM.U.gcj2wgs(lat, lon); return [+((w[1] - P.lon0) * P.kx).toFixed(2), +((P.lat0 - w[0]) * P.ky).toFixed(2)]; };
  const poly = function (pts) { return pts.map(function (p) { return ll(p[0], p[1]); }); };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r }; };
  // 按 OSM 地名节点取坐标（镇名比手写坐标准），找不到时用给定的近似坐标
  const PL = {}; for (const p of G.places || []) if (!PL[p[0]]) PL[p[0]] = p;
  const seat = function (name, lat, lon) {
    const p = PL[name] || PL[name + '镇'] || PL[name + '街道'] || PL[name + '市'];
    return p ? [p[1], p[2]] : ll(lat, lon);
  };

  // 风景区：琅琊山（醉翁亭所在）、皇甫山、女山湖、高邮湖西岸（天长）
  const langya = poly([[32.2600, 118.2500], [32.2650, 118.2720], [32.2960, 118.2650], [32.3000, 118.2450], [32.2800, 118.2320]]);
  const huangfu = poly([[32.3900, 117.9200], [32.4000, 117.9700], [32.3600, 117.9900], [32.3400, 117.9500], [32.3550, 117.9100]]);
  const nvshan = poly([[32.9600, 118.1900], [32.9750, 118.2500], [32.9300, 118.2600], [32.9150, 118.2000]]);
  const gaoyouhu = poly([[32.7200, 119.1200], [32.7400, 119.2100], [32.6600, 119.2200], [32.6300, 119.1400]]);

  const data = {
    city: '滁州', saveName: '滁州',
    traits: [
      { use: 'crossing', star: true, icon: 'bridge', label: '江淮之间', text: '淮河在凤阳北界，滁河、池河、清流河自西向东穿境；京沪铁路与高铁把滁州与南京绑在一起',
        why: '滁河北岸是南京浦口，京沪铁路 1912 年通车即设滁州站；2011 年京沪高铁滁州站东移，城市重心随之向南、向东。' },
      { use: 'transition', star: true, level: 'mid', icon: 'factory', label: '家电与光伏', text: '从扬子冰箱、康佳彩电到后来的光伏组件与家电配套，滁州经开区与苏滁产业园沿清流河两侧铺开',
        why: '1990 年代滁州以家电、食品、建材起家；2012 年苏滁现代产业园开工后，承接长三角转移的家电与光伏成为主导产业。' },
      { use: 'newDistrict', star: true, icon: 'map', label: '天长与凤阳', text: '天长像一块伸进江苏的飞地，凤阳则在淮河南岸自成一片；两地与滁州主城的联系比与邻省更弱',
        why: '天长市北、东、南三面接江苏，距扬州比距滁州近；凤阳 2000 年代仍属滁州但经济与蚌埠联系紧密。' },
      { use: 'finance', flavor: 'cn' },
      { use: 'scenic', label: '琅琊山与醉翁亭', why: '欧阳修《醉翁亭记》写的就是琅琊山；山上琅琊寺、醉翁亭与深秀湖是滁州老城的文化地标。' },
    ],
    briefing: {
      lead: '2000 年的滁州是江淮之间的农业与轻工业城市：清流河穿城而过，京沪铁路把老城切成东西两半，城北的家电与食品厂是主要的就业地。南边的乌衣、东边的来安与江苏只隔一条滁河。',
      modes: [['metro', '地铁', '滁州在 2000 年没有轨道交通；本局开放地铁与轻轨供自由规划，也可只做公交。'], ['bus', '公交 / 电车', '公交集中在琅琊老城与滁州站之间，跨清流河的桥是瓶颈。'], ['bridge', '跨河与跨线', '清流河、滁河、池河与京沪铁路把城区分割，桥位决定走廊走向。'], ['rail', '铁路', '京沪铁路（津浦线）滁州北站在老城西侧，2011 年京沪高铁滁州站南移到城南。']],
    },
    lineColorsNice: ['#0f4c81', '#c8102e', '#f2a900', '#00843d', '#6d2077', '#00a3ad', '#e35205', '#a6192e', '#2f5d62', '#7a9e3f', '#8e3b46', '#4b4f54'],
    airport: null,

    regions: [
      // 风景区（先于片区判定）
      { id: 'cz_ly', name: '琅琊山', poly: langya, scenic: true, open: null, relief: 200, lockNote: '国家森林公园与风景名胜区，不可开发', note: '城西南的琅琊山，醉翁亭、琅琊寺与深秀湖在山中；琅琊古道是登山的步道。' },
      { id: 'cz_hf', name: '皇甫山', poly: huangfu, scenic: true, open: null, relief: 260, lockNote: '国家森林公园，不能开发', note: '滁州西部的皇甫山，皖东保存较好的北亚热带森林。' },
      { id: 'cz_nv', name: '女山湖', poly: nvshan, scenic: true, open: null, relief: 4, lockNote: '湖泊与湿地，不可开发', note: '明光东北的女山湖，是淮河下游的吞吐湖，古火山口就在湖边。' },
      { id: 'cz_gy', name: '高邮湖西岸', poly: gaoyouhu, scenic: true, open: null, relief: 3, lockNote: '湖泊与圩区，不可开发', note: '天长东侧的高邮湖，湖西岸是水乡圩区。' },

      // 主城：按街道切分（其余由区县兜底）
      // v4.25 开放次序：先城区、再贴城周边，最后外围（与全域剧本一致，只是这张图里县城本身就是近郊，开局即开）
      { id: 'ly_c', name: '琅琊老城（遵阳·清流）', streets: ['琅琊街道', '遵阳街道', '清流街道', '丰山街道', '西涧街道', '紫薇街道'], open: 2000, plan: 'oldmix', urban: true,
        note: '滁州老城：遵阳街、南谯路与清流河两岸，京沪铁路滁州北站在西侧，家电与食品厂沿铁路排开。' },
      { id: 'ly_n', name: '城北（扬子·三官）', streets: ['扬子街道', '三官街道', '滁阳街道', '凤凰街道'], open: 2000, plan: 'ind', urban: true,
        note: '城北的滁州经济技术开发区，扬子冰箱、康佳彩电与后来的光伏企业在这里。' },
      { id: 'nj_c', name: '南谯新城（龙蟠·同乐）', streets: ['龙蟠街道', '同乐街道', '银花街道', '大王街道'], open: 2001, plan: 'newtown', urban: true,
        note: '紧贴老城南侧的新区：龙蟠大道、政务中心与一批住宅小区；滁州的高铁站在更南边的腰铺。' },
      { id: 'nj_wy', name: '乌衣（南谯区府）', streets: ['乌衣镇', '腰铺镇'], open: 2003, plan: 'resind', urban: true,
        note: '南谯区政府所在的乌衣镇，紧邻滁河南岸，与南京浦口隔河相望；京沪高铁滁州站在腰铺一侧。' },

      // 图内几个县：与全域剧本同一套拆分粒度（县城 / 北部 / 东部），镇名对不上的由整县兜底接住。
      { id: 'nj_w', name: '南谯西北（沙河·珠龙）', streets: ['沙河镇', '珠龙镇', '施集镇', '章广镇'], open: 2005, plan: 'res', urban: true,
        note: '南谯区西北的丘陵与林场，沙河、珠龙、施集一带。' },
      { id: 'nj_e', name: '南谯东北（黄泥岗·大柳）', streets: ['黄泥岗镇', '大柳镇'], open: 2005, plan: 'res', urban: true, note: '南谯区东北的黄泥岗、大柳。' },
      { id: 'nj_r', name: '南谯区（其余）', district: ['南谯区'], open: 2005, plan: 'res', urban: true, note: '南谯区其余镇。' },

      { id: 'la_e', name: '来安东部（汊河·水口）', streets: ['汊河镇', '水口镇'], open: 2000, plan: 'resind', note: '汊河与对岸的南京江北新区，水口在宁滁快速通道上。' },
      { id: 'la_n', name: '来安北部（半塔·施官）', streets: ['半塔镇', '施官镇', '雷官镇', '大英镇'], open: 2000, plan: 'res', note: '来安北部丘陵，半塔是皖东抗日根据地旧址。' },
      { id: 'la', name: '来安县城（新安）', district: ['来安县'], open: 2000, plan: 'resind', note: '来安县城新安镇与张山、独山、舜山、杨郢。' },

      { id: 'qj_s', name: '全椒南部（古河·大墅）', streets: ['古河镇', '大墅镇', '二郎口镇', '武岗镇'], open: 2000, plan: 'res', note: '全椒南部的古河、大墅，滁河北岸的圩区。' },
      { id: 'qj_w', name: '全椒西部（马厂·石沛）', streets: ['马厂镇', '石沛镇', '六镇镇', '西王镇'], open: 2000, plan: 'res', note: '全椒西部的丘陵与林场。' },
      { id: 'qj', name: '全椒县城（襄河）', district: ['全椒县'], open: 2000, plan: 'resind', note: '全椒县城襄河镇与十字镇。' },

      { id: 'tc_n', name: '天长北部（铜城·秦栏）', streets: ['铜城镇', '秦栏镇', '杨村镇', '永丰镇', '万寿镇'], open: 2000, plan: 'ind', note: '天长北部的铜城仪表与秦栏电子。' },
      { id: 'tc_s', name: '天长南部（汊涧·金集）', streets: ['汊涧镇', '金集镇', '冶山镇', '仁和集镇', '石梁镇', '新街镇', '张铺镇', '大通镇'], open: 2000, plan: 'res', note: '天长南部乡镇，多数离扬州更近。' },
      { id: 'tc', name: '天长市区（天长·千秋）', district: ['天长市'], open: 2000, plan: 'newtown', note: '天长街道与千秋街道。' },

      { id: 'dy', name: '定远县', district: ['定远县'], open: null, empty: true, passOnly: true, lockNote: '定远县不在本图范围内：线路可穿过，不能设站' },
      { id: 'fy', name: '凤阳县', district: ['凤阳县'], open: null, empty: true, passOnly: true, lockNote: '凤阳县不在本图范围内：线路可穿过，不能设站' },
      { id: 'mg', name: '明光市', district: ['明光市'], open: null, empty: true, passOnly: true, lockNote: '明光市不在本图范围内：线路可穿过，不能设站' },

      // 邻市（图幅内但不是滁州辖区，不能建设）
      { id: 'nj_nj', name: '南京', district: ['玄武区', '鼓楼区', '建邺区', '雨花台区', '栖霞区', '秦淮区', '江宁区', '浦口区', '六合区'], open: null, empty: true, passOnly: true, lockNote: '南京市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'yz', name: '扬州', district: ['仪征市', '高邮市', '宝应县'], open: null, empty: true, passOnly: true, lockNote: '扬州市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'ha', name: '淮安', district: ['盱眙县', '金湖县', '洪泽区'], open: null, empty: true, passOnly: true, lockNote: '淮安市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'bb', name: '蚌埠', district: ['龙子湖区', '蚌山区', '淮上区', '禹会区', '怀远县', '五河县', '固镇县'], open: null, empty: true, passOnly: true, lockNote: '蚌埠市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'hf', name: '合肥', district: ['肥东县', '长丰县', '包河区', '庐阳区', '蜀山区', '瑶海区', '巢湖市'], open: null, empty: true, passOnly: true, lockNote: '合肥市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'mas', name: '马鞍山', district: ['含山县', '和县'], open: null, empty: true, passOnly: true, lockNote: '马鞍山市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'sq', name: '宿迁', district: ['泗洪县'], open: null, empty: true, passOnly: true, lockNote: '宿迁市，不在滁州辖区：线路可穿过，不能设站' },
      { id: 'zj', name: '镇江', district: ['丹徒区', '句容市'], open: null, empty: true, passOnly: true, lockNote: '镇江市，不在滁州辖区：线路可穿过，不能设站' },
    ],
    defaultRegion: { id: 'outer', name: '图外缘', open: null, empty: true, passOnly: true, lockNote: '超出图幅范围：线路可穿过，不能设站' },

    // v4.25 区域经济图层两级（同全域剧本）：大区 = 市辖区 / 县（县级市），片区 = streets / district 片区
    districtTier: ['琅琊', '南谯', '来安', '全椒', '天长'],
    districtOf: {
      ly_c: '琅琊', ly_n: '琅琊', cz_ly: '琅琊',
      nj_c: '南谯', nj_wy: '南谯', nj_r: '南谯', cz_hf: '南谯',
      nj_w: '南谯', nj_e: '南谯',
      la: '来安', la_e: '来安', la_n: '来安',
      qj: '全椒', qj_s: '全椒', qj_w: '全椒',
      tc: '天长', tc_n: '天长', tc_s: '天长', cz_gy: '天长'
    },

    // 缩略视野（看一个区一屏）的次级中心名：按 OSM 地名节点取位置，与放大后的地名同名去重
    // v4.20：区县与中心城区用短名（对齐马鞍山「花山 / 向山」的口径），放在名单前面优先占位；
    // 后面的乡镇名仍保留，缩得更小时按空间避让自动让位。坐标优先取 OSM 同名地名节点，没有再用手写经纬度。
    // v4.25 手写兜底值按 OSM 校正（GCJ-02）
    districtLabels: (function () {
      const centers = [['滁州', 32.30, 118.32], ['琅琊', 32.33242, 118.32113], ['南谯', 32.20008, 118.41676],
        ['乌衣', 32.20012, 118.42633], ['来安', 32.45229, 118.43659], ['全椒', 32.10, 118.28], ['定远', 32.52, 117.68],
        ['凤阳', 32.87, 117.56], ['天长', 32.70, 118.99], ['明光', 32.78, 117.99]];
      const out = [];
      for (const c of centers) { const p = seat(c[0], c[1], c[2]); out.push([c[0], p]); }
      return out;
    })().concat(['乌衣镇', '沙河镇', '珠龙镇', '施集镇', '章广镇', '大柳镇', '黄泥岗镇',
      '新安镇', '汊河镇', '水口镇', '半塔镇', '施官镇', '雷官镇', '大英镇', '张山镇', '独山镇', '舜山镇', '杨郢乡',
      '襄河镇', '古河镇', '大墅镇', '马厂镇', '石沛镇', '六镇镇', '西王镇', '二郎口镇', '武岗镇', '十字镇',
      '定城镇', '炉桥镇', '藕塘镇', '池河镇', '张桥镇', '吴圩镇', '永康镇', '桑涧镇', '大桥镇', '仓镇', '连江镇', '蒋集镇', '朱湾镇', '七里塘镇', '三和集镇', '西卅店镇', '界牌集镇', '能仁乡', '范岗乡',
      '府城镇', '临淮关镇', '小溪河镇', '大溪河镇', '总铺镇', '板桥镇', '大庙镇', '殷涧镇', '刘府镇', '西泉镇', '武店镇', '官塘镇', '红心镇', '枣巷镇', '黄湾乡',
      '天长街道', '千秋街道', '铜城镇', '秦栏镇', '汊涧镇', '杨村镇', '冶山镇', '金集镇', '仁和集镇', '永丰镇', '石梁镇', '新街镇', '万寿镇', '张铺镇', '大通镇',
      '明光街道', '明东街道', '明西街道', '明南街道', '女山湖镇', '潘村镇', '柳巷镇', '古沛镇', '涧溪镇', '三界镇', '石坝镇', '管店镇', '桥头镇', '苏巷镇', '自来桥镇', '张八岭镇', '泊岗乡'
    ].map(function (n) { const p = PL[n]; return p ? [n, [p[1], p[2]]] : null; }).filter(Boolean)),

    rural: { pop: 3, jobs: 2 },
    // 用地构成（与其它真实城市共用同一张表）
    plans: {
      oldmix: { RES: 0.5, MIX: 0.35, COM: 0.1, INST: 0.05 },
      cbd: { COM: 0.7, MIX: 0.2, RES: 0.1 },
      mix: { RES: 0.45, MIX: 0.25, COM: 0.1, INST: 0.12, IND: 0.08 },
      res: { RES: 0.7, MIX: 0.15, COM: 0.05, INST: 0.05, IND: 0.05 },
      resind: { RES: 0.45, IND: 0.35, MIX: 0.1, COM: 0.05, INST: 0.05 },
      port: { IND: 0.45, RES: 0.35, MIX: 0.15, COM: 0.05 },
      ind: { IND: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      campus: { INST: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      expo: { COM: 0.45, MIX: 0.25, RES: 0.3 },
      newtown: { RES: 0.45, MIX: 0.3, COM: 0.2, INST: 0.05 },
    },

    // 人口与岗位中心：[纬度, 经度, 人口, 岗位, 核宽] ，'c' = 主城组团（拆成 5×5 连续建成区）
    // 口径：人口是「点上聚集的人口」，镇域其余人口由 rural 底色铺在田里。
    // 2000 年滁州建成区约 40 km²（主城约 30 km²），县城各 3–6 km²，镇区多在 0.3–1 km²。
    centers: [
      // ---- 主城五个组团（v4.25 按 OSM 校正南谯新城 / 高铁新城 / 乌衣）----
      [32.3060, 118.3120, 120000, 80000, 0.46, 'c'],  // 琅琊老城
      [32.2452, 118.3291, 80000, 48000, 0.44, 'c'],   // 南谯新城（龙蟠·同乐，OSM 街道中心）
      [32.1997, 118.3217, 36000, 22000, 0.38, 'c'],    // 滁州站·高铁新城（腰铺）
      [32.3400, 118.2900, 55000, 50000, 0.42, 'c'],    // 城北经开（扬子·三官）
      [32.2001, 118.4263, 30000, 18000, 0.36, 'c'],    // 乌衣（南谯区府，OSM 镇区）
      // ---- 县城（v4.25 放大）----
      [32.6692, 118.9994, 100000, 59000, 0.74],        // 天长
      [32.4542, 118.4311, 72000, 42000, 0.62],         // 来安（新安）
      [32.0727, 118.2737, 76000, 44000, 0.62],         // 全椒（襄河）
      // ---- 重点镇与产业镇 ----
      [32.2253, 118.5888, 9000, 7000, 0.32],           // 汊河（对接南京的桥头堡）
      [32.6035, 119.1701, 8000, 9000, 0.32],           // 秦栏（电子）
      [32.4270, 118.2544, 4000, 3000, 0.30],           // 沙河
      [32.6686, 118.7703, 5000, 4000, 0.30],           // 汊涧
      [32.8897, 118.9340, 5000, 6000, 0.30],           // 铜城（仪表）
      [32.0202, 117.9418, 3500, 2500, 0.30],           // 大墅
      [31.9080, 117.9685, 3000, 2000, 0.30],           // 古河
      [32.6777, 118.5834, 3500, 2500, 0.30],           // 半塔
      [32.4609, 118.5735, 3000, 2000, 0.30],           // 施官
      [32.3265, 118.4712, 3500, 2500, 0.30],           // 水口
      [32.7874, 118.9789, 3000, 2500, 0.30],           // 杨村
      [32.6098, 119.0151, 3000, 3000, 0.30],           // 冶山
    ].reduce(function (out, c, i) {
      const p = ll(c[0], c[1]);
      // 本图用 500 m 格网：表里的核宽是按 250 m 格网调的，这里折半换算，保持实地的建成区尺度不变
      const RK = 1, SP = 3;   // 250 m 格网：表里的核宽直接可用
      if (c[5] === 'c') {
        const n = 25, r = c[4] * RK;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          out.push({ x: p[0] + dx * SP, y: p[1] + dy * SP, pop: c[2] / n, jobs: c[3] / n, r: r });
        }
      } else out.push({ x: p[0], y: p[1], pop: c[2], jobs: c[3], r: c[4] * RK });
      return out;
    }, []),

    landmarks: [
      Object.assign(at(32.2760, 118.2680), { id: 'cz_zuiweng', name: '醉翁亭', w: 220, d: 180, year: 1046, kind: 'heritage', note: '琅琊山中的醉翁亭，欧阳修知滁时所作《醉翁亭记》即写于此。' }),
      Object.assign(at(32.2900, 118.2760), { id: 'cz_langya', name: '琅琊寺', w: 260, d: 200, year: 770, kind: 'heritage', note: '琅琊山半山的古寺，唐宋以来香火不断。' }),
      Object.assign(at(32.19972, 118.32170), { id: 'cz_station', name: '滁州站', w: 520, d: 300, year: 2011, kind: 'station', note: '2011 年京沪高铁通车，站址从老城西侧南移到城南以南的腰铺，距老城约 12 km。' }),
      Object.assign(at(32.30833, 118.32730), { id: 'cz_north', name: '滁州北站', w: 420, d: 240, year: 1912, kind: 'station', note: '京沪铁路（津浦线）老站，1912 年随津浦铁路通车设站，在老城西侧紫薇北路。' }),
      Object.assign(at(32.2600, 118.3900), { id: 'cz_susu', name: '苏滁现代产业园', w: 720, d: 520, year: 2012, kind: 'factory', note: '苏州工业园区与滁州共建，2012 年开工，承接长三角的家电与光伏配套。' }),
      Object.assign(at(32.3300, 118.2900), { id: 'cz_etdz', name: '滁州经开区', w: 640, d: 480, year: 1992, kind: 'factory', note: '1992 年设立的省级开发区，2010 年升为国家级；扬子、康佳与光伏企业在此。' }),
      Object.assign(at(32.2250, 118.5890), { id: 'cz_chahe', name: '汊河新区', w: 480, d: 360, year: 2010, kind: 'factory', note: '来安汊河，与南京江北新区一河之隔，承接轨交与装备配套。' }),
      Object.assign(at(32.6030, 119.1700), { id: 'cz_qinlan', name: '秦栏电子', w: 420, d: 320, year: 1990, kind: 'factory', note: '天长的电子元件产业集群，高压包与遥控器占全国大头。' }),
    ],
    facilities: [
      { id: 'czf1', n: '滁州站', t: 'rail', at: ll(32.19972, 118.32170), pax: [[2011, 2.0], [2015, 3.4], [2020, 5.2], [2030, 7.0]], note: '京沪高铁站，2011 年启用，在南谯区腰铺。' },
      { id: 'czf2', n: '滁州北站', t: 'rail', at: ll(32.30833, 118.32730), pax: [[2000, 1.6], [2010, 2.0], [2020, 1.2], [2030, 1.0]], note: '京沪铁路老站，高铁开通后以普速与货运为主。' },
      { id: 'czf3', n: '全椒站', t: 'rail', at: seat('襄河镇', 32.0727, 118.2737), pax: [[2008, 0.8], [2015, 1.4], [2030, 2.0]], note: '合宁高铁（2008）全椒站。' },
    ],
    events: [
      { y: 2000, m: 1, tag: '史实', title: '江淮之间的 2000 年',
        desc: '滁州撤地设市已八年，主城仍在清流河两岸，京沪铁路把老城分成东西两块；家电、食品与建材是主要产业。' },
      { y: 2002, m: 6, tag: '史实', title: '滁州经济技术开发区扩容',
        desc: '城北的开发区扩区，扬子、康佳配套企业陆续入园，城北的职工通勤开始向老城集中。',
        fx: { grow: { region: ['ly_n'], pop: 1.2, jobs: 1.35, years: 10 } } },
      { y: 2008, m: 4, tag: '史实', title: '合宁高铁通车',
        desc: '全椒站启用，滁州南部与南京、合肥的联系加快。',
        fx: { grow: { region: ['qj'], jobs: 1.15, years: 8 } } },
      { y: 2011, m: 6, tag: '史实', title: '京沪高铁通车、滁州站南迁',
        desc: '京沪高铁全线开通，滁州站设在城南，主城重心开始由老城向南、向东移动。',
        fx: { grow: { region: ['nj_c'], pop: 1.35, jobs: 1.4, years: 10 } } },
      { y: 2012, m: 1, tag: '史实', title: '苏滁现代产业园开工',
        desc: '苏州工业园区与滁州共建的苏滁现代产业园开工，承接长三角的家电、光伏与装备配套。',
        fx: { grow: { region: ['nj_c', 'nj_wy'], pop: 1.25, jobs: 1.45, years: 10 } } },
      { y: 2016, m: 6, tag: '史实', title: '长三角城市群规划获批',
        desc: '滁州被纳入长三角城市群，承接产业转移与一体化通勤成为主题。',
        fx: { grow: { region: ['la', 'nj_wy', 'tc'], jobs: 1.2, years: 10 } } },
      { y: 2019, m: 12, tag: '史实', title: '长三角一体化上升为国家战略',
        desc: '滁州成为长三角一体化的成员城市，汊河、乌衣一带与南京江北新区的跨省通勤迅速增长。',
        fx: { grow: { region: ['la', 'nj_wy'], pop: 1.2, jobs: 1.25, years: 10 } } },
      { y: 2020, m: 1, tag: '史实', title: '光伏与家电集群成形',
        desc: '滁州的光伏组件产能进入全国前列，经开区与苏滁园区的用工规模快速扩大。',
        fx: { grow: { region: ['ly_n', 'nj_c'], pop: 1.2, jobs: 1.3, years: 10 } } },
      { y: 2023, m: 6, tag: '史实', title: '宁滁城际滁州段开通',
        desc: '宁滁城际（S4）滁州段开通，汊河与南京江北新区之间形成跨省通勤走廊。',
        fx: { grow: { region: ['la', 'nj_wy'], pop: 1.15, jobs: 1.2, years: 8 } } },
      { y: 2026, m: 1, tag: '模拟', title: '滁州—南京同城化',
        desc: '跨省轨道与快速路成网后，乌衣、汊河一带开始承接南京外溢的人口与产业。' },
    ],
    histTasks: [
      { id: 'cz1', appear: [2000, 6], deadline: [2008, 12], type: 'connect', reward: 8000, title: '老城第一条线',
        desc: '滁州还没有轨道交通。先把琅琊老城与城南的滁州站连起来，给这条沿清流河的带状城市一条骨干。',
        anchors: [anchor('遵阳街', 32.3080, 118.3120, 4), anchor('清流', 32.2920, 118.3200, 4), anchor('滁州站', 32.2450, 118.3480, 4)] },
      { id: 'cz2', appear: [2002, 1], deadline: [2012, 12], type: 'connect', reward: 10000, title: '城北工业走廊',
        desc: '经开区在城北，职工多住老城。把扬子、三官一带接入线网。',
        anchors: [anchor('经开区', 32.3300, 118.2900, 4), anchor('遵阳街', 32.3080, 118.3120, 4)] },
      { id: 'cz3', appear: [2005, 1], deadline: [2016, 12], type: 'connect', reward: 11000, title: '主城到乌衣',
        desc: '南谯区政府在乌衣，与主城之间隔着滁河支流。连上乌衣，为将来对接南京留出接口。',
        anchors: [anchor('乌衣', 32.2020, 118.4208, 4), anchor('龙蟠', 32.2760, 118.3340, 4)] },
      { id: 'cz4', appear: [2011, 7], deadline: [2020, 12], type: 'connect', reward: 12000, title: '高铁站接驳',
        desc: '京沪高铁滁州站启用后，站前还是一片空地。把高铁站接进主城线网。',
        anchors: [anchor('滁州站', 32.2450, 118.3480, 4), anchor('龙蟠', 32.2760, 118.3340, 4)] },
      { id: 'cz5', appear: [2013, 1], deadline: [2024, 12], type: 'connect', reward: 12000, title: '汊河对接南京',
        desc: '来安汊河与南京江北新区只隔一条滁河，跨省通勤已经在发生。把汊河接入线网。',
        anchors: [anchor('汊河', 32.2253, 118.5888, 4), anchor('水口', 32.3265, 118.4712, 4), anchor('新安', 32.4542, 118.4311, 4)] },
    ],
    dynTasks: [],
    // OSM 地名库：站名候选与「重要地点优先」命名用（与其它真实地图一致）
    places: (G.places || []).map(function (p) { return p; }),
  };


  // v4.21：辖区外（定远、凤阳、明光与邻省）的乡镇名不再标注——那几片只留水体与山作背景
  var OUT_LABELS = ["定远","凤阳","明光"];
  data.districtLabels = data.districtLabels.filter(function (d) { return OUT_LABELS.indexOf(d[0]) < 0; });
  // 位置校正：与 OSM 地名同名的设施与任务锚点，改用 OSM 位置（相距 12 格以内时）
  const ST = {}; for (const p of G.places || []) if (p[3] <= 1 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  for (const t of data.histTasks.concat(data.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'czc', name: '滁州', title: '滁州 · 2000 市辖区剧本', sub: '真实地理 · 2000 年起 · 人民币 · 只含市辖区与来安、全椒、天长',
    desc: '从 2000 年的滁州核心区开始：清流河穿城而过，京沪铁路把老城分成东西两块，城北的家电与食品厂是主要就业地。南边的乌衣、东边的来安与江苏只隔一条滁河。京沪高铁、苏滁产业园、长三角一体化与宁滁城际将陆续到来，你的线路要在琅琊老城、城南高铁站、来安汊河与凤阳、定远、天长、明光之间找到走向。',
    facts: [['范围', '138 km × 127 km'], ['起始', '2000 年'], ['人口', '约 400 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1, scenario: 'czc-2000',
    region: '中国内地', tagline: '江淮之间，环滁皆山', difficulty: 2, tags: ['无地铁开局', '跨省通勤', '小图快开', '县域为主'],
    intro: '2000 年的滁州是江淮之间的农业与轻工业城市：清流河穿城而过，京沪铁路把老城切成东西两半，城北的扬子冰箱与康佳彩电是体面的工作。南边的乌衣、东边的来安与江苏只隔一条滁河，天成像一块伸进江苏的飞地。2011 年京沪高铁通车、2012 年苏滁产业园开工、2019 年长三角一体化，滁州从「南京后花园」变成承接产业转移的前沿。',
    features: [['factory', '家电与光伏', '经开区与苏滁园区沿清流河铺开，通勤走廊从老城指向城北与城南'], ['bridge', '跨河与跨省', '清流河、滁河把城区切开，汊河与乌衣隔着滁河就是南京'], ['map', '县域为主', '凤阳、定远、天长、明光各自成片，主城首位度低'], ['building', '13 处真实地标', '醉翁亭、明中都、明皇陵、小岗村、滁州站按落成年份出现']],
    highlights: [[2002, '经开区扩容'], [2008, '合宁高铁'], [2011, '京沪高铁滁州站'], [2012, '苏滁现代产业园'], [2016, '长三角城市群'], [2019, '长三角一体化'], [2023, '宁滁城际']],
    geo: G, data: data,
    econ: { devOffset: -6, money: 0.8 },
    cfg: {
      // 交通小区边长（v4.27）：市辖区图 138 km × 127 km，1.5 km 小区（约 7600 个）兼顾主城细节与开局求解速度
      W: 550, H: 509, CELL_M: 250, ZONE: 6, streetZone: 4, START: { y: 2000, m: 1, d: 1, minute: 360 },
      growth: Object.assign({}, CM.CFG.growth, {
        // 地图范围内的常住人口：滁州 2000 年约 400 万，2020 年七普 398.7 万（县域人口外流，总量基本持平）
        popCurve: [[2000, 2.14e6], [2010, 2.10e6], [2020, 2.16e6], [2030, 2.22e6], [2050, 2.28e6], [2300, 2.4e6]],
        histEnd: 2020, jobsRatio: [[2000, 0.46], [2010, 0.52], [2020, 0.56], [2040, 0.6]] }),
      money: { code: 'CNY', unit: '元', wan: '万元', yi: '亿元', sym: '¥' },
      econBase: 2000,
      cost: Object.assign({}, CM.CFG.cost, {
        trackPerKm: { underground: 36000, surface: 6200, elevated: 11000 },
        riverPerKm: { underground: 30000, surface: 22000, elevated: 22000 },
        hillPerKm: 10000, protectedPerKm: 6000,
        station: { underground: { S: 15000, M: 24000, L: 38000 }, elevated: { S: 7500, M: 11000, L: 16000 }, surface: { S: 5000, M: 8500, L: 12000 } },
        demolishPerCell: 26000,
      }),
      ops: Object.assign({}, CM.CFG.ops, { carKmCost: 0.001, stationDaily: { S: 1.7, M: 2.8, L: 4.8 } }),
      fareDefault: { mode: 'flat', flat: 2 }, fareRange: { min: 0, max: 10, step: 0.1, scale: true },
      economy: Object.assign({}, CM.CFG.economy, { startFunds: 130000, grantBase: [[2000, 8200], [2005, 15000], [2010, 27000], [2015, 40000], [2020, 52000], [2050, 78000]], debtLimit: -90000, rewardScale: 0.86 }),
      // 城市经济：2000 年滁州 GDP 约 250 亿元（估算）
      macro: {
        area: '地图范围（全市域）', region: '中国内地',
        gdp0: 1380000, revRatio: [[2000, 0.1], [2010, 0.14], [2020, 0.16], [2040, 0.15]], revElastic: 1.45,
        prod: [[2000, 0.1], [2005, 0.11], [2010, 0.09], [2015, 0.06], [2019, 0.045], [2020, 0.03], [2025, 0.045], [2030, 0.032], [2050, 0.02], [2080, 0.013]],
        infl: 'cn', longRun: { infl: 0.02 }, histEnd: 2020, ref: 'cn',
        struct: { trade: 0.34, fin: 0.26, ind: 0.95, tour: 0.38, prop: 0.45 },
      },
    },
    // v4.26：原来没有 cam，默认取景落在图幅北部的来安、天长一带（主城在图幅南侧的中部）。
    // 按老城与南谯新城之间取景，进图就能看到主城。
    cam: { cx: 205, cy: 318, zoom: 24 },
  });
})(window.CM);
