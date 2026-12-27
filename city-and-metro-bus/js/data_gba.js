'use strict';
// 粤港澳大湾区全景 · 2010 早期城际剧本（500 m/格，432 × 348 格，约 216 km × 174 km）。
// 涵盖广·深·港·澳·佛·莞·珠·中·惠·江·肇 11 城；四地财政分离（广东省/深圳市/香港/澳门），
// 港澳保留本币显示（港元 1:0.9、澳门元 1:0.8），内核统一人民币记账。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.gba; if (!G) return;
  const P = G.proj, ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r }; };

  const data = {
    city: '粤港澳大湾区', saveName: '粤港澳大湾区', riverName: '珠江口', seaName: '南海',
    traits: [
      { use: 'crossing', star: true, icon: 'bridge', label: '珠江口与伶仃洋跨海通道', text: '珠江八口门切开东西两岸，广深莞港与佛珠中江隔海相望，跨江通道与城际枢纽是核心骨架。',
        why: '广深港与珠中江被伶仃洋分隔，跨海桥隧与高标准城际走廊决定湾区一体化效率。' },
      { use: 'relocate', star: true, icon: 'building', label: '多中心 9+2 城市群', text: '广佛同城、深港双核、珠澳西岸与莞惠肇江协同演进，城际与高铁承担跨市通勤干线。',
        why: '跨城通勤距离远超单体城市，城际铁路与高速铁路是连接 11 城的主动脉。' },
      { use: 'finance', flavor: 'hk' },
    ],
    stages: [[2018, '城际破冰 · 双核联动'], [2024, '四线贯通 · 湾区成网']],
    stageLast: '现代湾区 · 轨道上的大湾区',
    eras: [
      { id: 'gba-e1', from: 2010, name: '城际破冰 · 双核联动', tag: '历史',
        summary: '2010 年，武广高铁通车、广佛线首通段开通，广深港高铁与珠三角城际网正处建设前夜。',
        grow: { pop: { gba_gz: 1.15, gba_sz: 1.22, gba_fs: 1.14, gba_dg: 1.16 }, jobs: { gba_gz: 1.18, gba_sz: 1.26, gba_dg: 1.18 } },
        demand: { decayHW: 1.0 },
        corridors: [{ a: 'gba_gz', b: 'gba_fs', f: 1.4 }, { a: 'gba_gz', b: 'gba_sz', f: 1.35 }, { a: 'gba_sz', b: 'gba_hk', f: 1.45 }] },
      { id: 'gba-e2', from: 2018, name: '四线贯通 · 湾区成网', tag: '模拟',
        summary: '广深港高铁全线通车、港珠澳大桥启用，大湾区迈入城际、高铁与各市地铁融合的新阶段。',
        grow: { pop: { gba_gz: 1.18, gba_sz: 1.24, gba_zh: 1.22, gba_zs: 1.16, gba_hz: 1.18 }, jobs: { gba_gz: 1.20, gba_sz: 1.28, gba_zh: 1.25, gba_dg: 1.22 } },
        relocate: { pop: { gba_gz: 0.0005, gba_hk: 0.0004 }, jobs: { gba_gz: 0.0004 } },
        demand: { decayHW: 1.2 },
        corridors: [{ a: 'gba_gz', b: 'gba_dg', f: 1.45 }, { a: 'gba_sz', b: 'gba_zs', f: 1.35 }, { a: 'gba_zh', b: 'gba_mo', f: 1.45 }] },
    ],
    briefing: {
      lead: '500 m/格全景尺度下的粤港澳大湾区（226 × 189 km）：统筹广东省、深圳市、香港与澳门四地财政，在「广东城市轨道交通集团」主体下协调全资地铁子公司、控股城际/深铁、广铁集团与港澳独立轨道。',
      modes: [
        ['hsr', '高铁（含城际铁路 / 高速铁路两级）', '城际铁路等级 200–250 km/h（辐射 2.8 km）；高速铁路等级 300–350 km/h（辐射 4.5 km）。'],
        ['metro', '城市地铁', '各市独立公司（广地/佛地/莞轨全资受控，深铁控股 75%，港铁/澳轻独立）。'],
      ],
    },
    multiCity: {
      ids: ['gd', 'sz', 'hk', 'mo'],
      names: { gd: '广东省', sz: '深圳市', hk: '香港', mo: '澳门' },
      tab: '粤深港澳四地财政',
      funds: { gd: 900000, sz: 620000, hk: 480000, mo: 180000 },
      grants: {
        gd: [[2010, 42000], [2020, 68000], [2035, 92000]],
        sz: [[2010, 32000], [2020, 56000], [2035, 78000]],
        hk: [[2010, 26000], [2020, 36000], [2035, 44000]],
        mo: [[2010, 10000], [2020, 15000], [2035, 20000]],
      },
      debtLimit: { gd: -600000, sz: -420000, hk: -320000, mo: -120000 },
      currencies: {
        hk: { wan: '万港元', yi: '亿港元', unit: '港元', code: 'HKD', div: 0.9 },
        mo: { wan: '万澳门元', yi: '亿澳门元', unit: '澳门元', code: 'MOP', div: 0.8 },
      },
    },
    // 跨境海关/通关（迁移自上游口岸机制）：港澳与内地之间跨关境换乘须经口岸通关并附加通关时间；
    // 港铁（深圳）与深圳地铁同属内地关境，tier 0 完全无障碍换乘。公司—关区对应见 js/customs.js。
    customs: {
      clearanceMin: 25,
      zones: { hk: ['香港铁路有限公司'], mo: ['澳门轻轨股份有限公司'] },
      gates: [
        { id: 'gba_cp_luohu', name: '罗湖口岸', pair: ['hk', 'sz'], at: ll(22.5310, 114.1150), open: 1985 },
        { id: 'gba_cp_futian', name: '福田口岸', pair: ['hk', 'sz'], at: ll(22.5165, 114.0670), open: 2007 },
        { id: 'gba_cp_szbay', name: '深圳湾口岸', pair: ['hk', 'sz'], at: ll(22.5030, 113.9450), open: 2007 },
        { id: 'gba_cp_hzmb', name: '港珠澳大桥珠海公路口岸', pair: ['hk', 'gd'], at: ll(22.2130, 113.5420), open: 2018 },
        { id: 'gba_cp_gongbei', name: '拱北口岸', pair: ['mo', 'gd'], at: ll(22.2195, 113.5480), open: 1999 },
        { id: 'gba_cp_hengqin', name: '横琴口岸', pair: ['mo', 'gd'], at: ll(22.1410, 113.5410), open: 2020 },
        { id: 'gba_cp_qingmao', name: '青茂口岸', pair: ['mo', 'gd'], at: ll(22.2205, 113.5435), open: 2021 },
      ],
      note: '港澳与内地之间跨关境换乘须经口岸通关（附加通关时间）；港铁（深圳）与深圳地铁同属内地关境，完全无障碍换乘。',
    },
    cityBoundary: [['gd', 'sz'], ['sz', 'hk'], ['gd', 'hk'], ['gd', 'mo']],
    boundarySkipWater: true,
    initialNetwork: {
      year: 2010,
      note: '2010 年既有城际、国铁干线与广深港早期地铁网络',
      companies: [
        { key: 'gba_group', name: '广东城市轨道交通集团', short: '广东轨交', color: '#1d4ed8', kind: 'existing' },
        { key: 'gz_metro', name: '广州地铁集团有限公司', short: '广州地铁', color: '#0079b8', kind: 'private', govPct: 100, style: 'trunk', cash: 180000 },
        { key: 'fs_metro', name: '佛山市地铁集团有限公司', short: '佛山地铁', color: '#0284c7', kind: 'private', govPct: 100, style: 'suburb', cash: 90000 },
        { key: 'dg_metro', name: '东莞市轨道交通有限公司', short: '东莞地铁', color: '#dc2626', kind: 'private', govPct: 100, style: 'suburb', cash: 80000 },
        { key: 'gd_ic', name: '广东城际铁路运营有限公司', short: '广东城际', color: '#0d9488', kind: 'private', govPct: 51, holders: [{ key: 'gz_metro', pct: 49 }], style: 'trunk', cash: 220000 },
        { key: 'sz_metro', name: '深圳市地铁集团有限公司', short: '深圳地铁', color: '#16a34a', kind: 'private', govPct: 75, style: 'trunk', cash: 200000 },
        { key: 'cr_gz', name: '中国铁路广州局集团有限公司', short: '广铁', color: '#7c5a38', kind: 'state_rail', govPct: 0, cash: 400000 },
        { key: 'hk_mtr', name: '香港铁路有限公司', short: '港铁', color: '#9f1239', kind: 'private', govPct: 0, style: 'trunk', cash: 280000 },
        { key: 'mtr_sz', name: '香港铁路有限公司（深圳）', short: '港铁深圳', color: '#be185d', kind: 'private', govPct: 0, holders: [{ key: 'hk_mtr', pct: 100 }], style: 'trunk', cash: 110000 },
        { key: 'mo_lrt', name: '澳门轻轨股份有限公司', short: '澳门轻轨', color: '#6d28d9', kind: 'private', govPct: 0, style: 'feeder', cash: 60000 },
      ],
      coRule: { xfer: 1 },
      coTier: [
        ['gz_metro', 'fs_metro', 0],
        ['gd_ic', 'gz_metro', 1], ['gd_ic', 'fs_metro', 1], ['gd_ic', 'dg_metro', 1], ['gd_ic', 'sz_metro', 1], ['gd_ic', 'mtr_sz', 1],
        ['cr_gz', 'gz_metro', 1], ['cr_gz', 'sz_metro', 1], ['cr_gz', 'gd_ic', 1], ['cr_gz', 'mtr_sz', 1],
        ['sz_metro', 'mtr_sz', 0], ['mtr_sz', 'hk_mtr', 2],
        ['sz_metro', 'hk_mtr', 2], ['cr_gz', 'hk_mtr', 2], ['gd_ic', 'mo_lrt', 2], ['cr_gz', 'mo_lrt', 2],
      ],
      lines: CM.GBA_LINES_2010 || [],
    },
    lineColorsNice: ['#0d9488', '#dc2626', '#1d4ed8', '#16a34a', '#e07a00', '#7c3aed', '#0284c7', '#be123c', '#0f766e', '#b45309'],
    airport: null,
    regions: [
      // 真实山脉与郊野山地（按 OSM woods + reserves 覆盖率自动划为 LU.HILL，禁止建成区占山，允许地下线穿山隧道）
      { id: 'gba_hills', name: '湾区山脉与郊野山地', scenic: true, open: null, woodMin: 0.48, relief: 680 },
      // 2010 开局核心开放区
      { id: 'gba_gz', account: 'gd', admin: ['越秀区', '海珠区', '荔湾区', '天河区', '白云区', '黄埔区', '番禺区', '花都区', '南沙区'], district: ['越秀区', '海珠区', '荔湾区', '天河区', '白云区', '黄埔区', '番禺区', '花都区', '南沙区'], name: '广州主城9区', open: 2010, island: true, plan: 'cbd', urban: true, note: '广州中心城区、白云机场、广州南站、花都与南沙。' },
      { id: 'gba_fs', account: 'gd', admin: ['禅城区', '南海区', '顺德区', '三水区'], district: ['禅城区', '南海区', '顺德区', '三水区'], name: '佛山主城4区', open: 2010, urban: true, note: '禅城、南海、顺德制造与三水广佛西翼。' },
      { id: 'gba_dg', account: 'gd', admin: ['东莞市'], district: ['东莞市'], name: '东莞市', open: 2010, urban: true, note: '莞城、南城、虎门与松山湖科技城。' },
      { id: 'gba_sz', account: 'sz', admin: ['福田区', '罗湖区', '南山区', '盐田区', '宝安区', '龙华区', '龙岗区'], district: ['福田区', '罗湖区', '南山区', '盐田区', '宝安区', '龙华区', '龙岗区'], name: '深圳主城7区', open: 2010, island: true, plan: 'cbd', urban: true, note: '福田、罗湖、南山、宝安机场、龙华、龙岗与盐田。' },
      { id: 'gba_hk', account: 'hk', admin: ['香港'], district: ['香港'], name: '香港特别行政区', open: 2010, island: true, plan: 'cbd', urban: true, note: '港岛、九龙、新界与香港国际机场。' },
      { id: 'gba_mo', account: 'mo', admin: ['花地玛堂区', '花王堂区', '大堂区', '望德堂区', '风顺堂区', '嘉模堂区', '路氹填海区', '圣方济各堂区'], district: ['花地玛堂区', '花王堂区', '大堂区', '望德堂区', '风顺堂区', '嘉模堂区', '路氹填海区', '圣方济各堂区'], name: '澳门特别行政区', open: 2010, island: true, plan: 'cbd', urban: true, note: '澳门半岛、氹仔、路氹、路环与澳门国际机场。' },
      { id: 'gba_zh', account: 'gd', admin: ['香洲区'], district: ['香洲区'], name: '珠海香洲区', open: 2010, urban: true, note: '香洲主城、拱北口岸与横琴片区。' },
      { id: 'gba_zs', account: 'gd', admin: ['中山市'], district: ['中山市'], name: '中山市', open: 2010, urban: true, note: '石岐、东区、小榄与深中通道西岸门户。' },
      { id: 'gba_zq', account: 'gd', admin: ['端州区', '鼎湖区', '高要区'], district: ['端州区', '鼎湖区', '高要区'], name: '肇庆主城3区', open: 2010, urban: true, note: '端州、鼎湖与高要城区。' },
      // 2014–2016 近期拓展片区
      { id: 'gba_jm', account: 'gd', admin: ['蓬江区', '江海区', '新会区', '鹤山市'], district: ['蓬江区', '江海区', '新会区', '鹤山市'], name: '江门主城4区', open: 2014, urban: true, note: '蓬江、江海、新会与鹤山珠西走廊。' },
      { id: 'gba_gz_out', account: 'gd', admin: ['增城区', '从化区'], district: ['增城区', '从化区'], name: '广州增城·从化', open: 2014, urban: false, plan: 'res', note: '广州东进与北优发展带。' },
      { id: 'gba_sz_out', account: 'sz', admin: ['光明区', '坪山区'], district: ['光明区', '坪山区'], name: '深圳光明·坪山', open: 2015, urban: false, plan: 'res', note: '深圳北部科学城与东部高新区。' },
      { id: 'gba_hz', account: 'gd', admin: ['惠城区', '惠阳区', '博罗县'], district: ['惠城区', '惠阳区', '博罗县'], name: '惠州主城3区', open: 2015, urban: true, note: '惠城、惠阳与博罗沿江走廊。' },
      { id: 'gba_fs_gm', account: 'gd', admin: ['高明区'], district: ['高明区'], name: '佛山高明区', open: 2016, urban: false, plan: 'res', note: '西江对岸的佛山高明新机场片区。' },
      { id: 'gba_zh_out', account: 'gd', admin: ['斗门区', '金湾区'], district: ['斗门区', '金湾区'], name: '珠海斗门·金湾', open: 2016, urban: false, plan: 'res', note: '珠海西部生态新城与金湾机场。' },
      { id: 'gba_zq_out', account: 'gd', admin: ['四会市', '广宁县'], district: ['四会市', '广宁县'], name: '肇庆四会·广宁', open: 2016, urban: false, plan: 'res', note: '广肇城际北翼与四会、广宁片区。' },
      // 2020–2022 中期外环片区
      { id: 'gba_jm_out', account: 'gd', admin: ['开平市', '台山市', '恩平市'], district: ['开平市', '台山市', '恩平市'], name: '江门开平·台山·恩平', open: 2020, urban: false, plan: 'res', note: '侨乡西翼城镇群。' },
      { id: 'gba_hz_out', account: 'gd', admin: ['龙门县'], district: ['龙门县'], name: '惠州龙门县', open: 2021, urban: false, plan: 'res', note: '惠州北部山区生态发展区。' },
      { id: 'gba_qy', account: 'gd', admin: ['清远市'], district: ['清远市'], name: '清远市', open: 2022, urban: false, plan: 'res', note: '广清一体化北延门户（清城、清新）。' },
      // 2029 远期环湾片区
      { id: 'gba_yf', account: 'gd', admin: ['云浮市'], district: ['云浮市'], name: '云浮市', open: 2029, urban: false, plan: 'res', note: '粤西新兴与广湛高铁联动片区。' },
    ],
    defaultRegion: { id: 'gba_outer', account: 'gd', name: '环湾远郊片区', open: 2030, plan: 'res', urban: false, boundaryNeutral: true },
    districtLabels: [
      // 核心 11 城（排最前，远景缩放必显）
      ['广州', ll(23.1291, 113.2644)], ['深圳', ll(22.5431, 114.0579)], ['香港', ll(22.2800, 114.1588)], ['澳门', ll(22.1987, 113.5439)],
      ['佛山', ll(23.0215, 113.1214)], ['东莞', ll(23.0207, 113.7518)], ['珠海', ll(22.2707, 113.5767)], ['中山', ll(22.5176, 113.3926)],
      ['惠州', ll(23.1118, 114.4162)], ['江门', ll(22.5787, 113.0819)], ['肇庆', ll(23.0472, 112.4651)],
      // 重要卫星城与新市镇（放大后逐级显示，自动避让）
      ['番禺', ll(22.9360, 113.3840)], ['南沙', ll(22.8016, 113.5250)], ['花都', ll(23.4040, 113.2200)],
      ['增城', ll(23.2610, 113.8100)], ['从化', ll(23.5480, 113.5870)], ['黄埔', ll(23.1060, 113.4590)],
      ['南山', ll(22.5330, 113.9300)], ['宝安', ll(22.5550, 113.8840)], ['龙华', ll(22.6600, 114.0300)],
      ['龙岗', ll(22.7200, 114.2470)], ['坪山', ll(22.7080, 114.3450)], ['光明', ll(22.7490, 113.9360)], ['盐田', ll(22.5570, 114.2370)],
      ['九龙', ll(22.3193, 114.1694)], ['荃湾', ll(22.3710, 114.1130)], ['沙田', ll(22.3820, 114.1910)],
      ['屯门', ll(22.3910, 113.9720)], ['元朗', ll(22.4445, 114.0222)], ['将军澳', ll(22.3080, 114.2590)],
      ['东涌', ll(22.2890, 113.9410)], ['大埔', ll(22.4510, 114.1680)], ['氹仔', ll(22.1560, 113.5600)],
      ['顺德', ll(22.8050, 113.2930)], ['南海', ll(23.0290, 113.1420)], ['三水', ll(23.1550, 112.8900)], ['高明', ll(22.9000, 112.8920)],
      ['虎门', ll(22.8170, 113.6760)], ['长安', ll(22.8150, 113.8020)], ['松山湖', ll(22.9270, 113.8890)],
      ['常平', ll(22.9710, 114.0000)], ['塘厦', ll(22.8140, 114.0930)], ['石龙', ll(23.1100, 113.8600)],
      ['横琴', ll(22.1370, 113.5430)], ['斗门', ll(22.2080, 113.2960)], ['金湾', ll(22.1480, 113.3460)],
      ['小榄', ll(22.6680, 113.2490)], ['古镇', ll(22.6170, 113.1860)], ['坦洲', ll(22.2590, 113.4830)],
      ['仲恺', ll(23.0300, 114.3400)], ['惠阳', ll(22.7900, 114.4560)], ['大亚湾', ll(22.7100, 114.5100)], ['博罗', ll(23.1730, 114.2890)],
      ['新会', ll(22.4580, 113.0320)], ['鹤山', ll(22.7650, 112.9640)], ['开平', ll(22.3760, 112.6980)],
      ['鼎湖', ll(23.1580, 112.5670)], ['四会', ll(23.3270, 112.7340)], ['高要', ll(23.0280, 112.4580)],
      ['清远', ll(23.51, 113.06)], ['河源', ll(23.51, 114.42)], ['新兴', ll(22.72, 112.48)],
    ],
    plans: CM.DATA.plans,
    rural: { pop: 4, jobs: 2 },
    landmarks: [
      Object.assign(at(23.3924, 113.2988), { id: 'gba_can', name: '广州白云国际机场', w: 2200, d: 1400, year: 2010, kind: 'airport', note: '大湾区北翼核心国际航空枢纽。' }),
      Object.assign(at(22.6393, 113.8107), { id: 'gba_szx', name: '深圳宝安国际机场', w: 1800, d: 1100, year: 2010, kind: 'airport', note: '珠江口东岸重要空港。' }),
      Object.assign(at(22.3080, 113.9185), { id: 'gba_hkg', name: '香港国际机场', w: 2000, d: 1200, year: 2010, kind: 'airport', note: '世界级国际航空转运中心。' }),
      Object.assign(at(22.1496, 113.5915), { id: 'gba_mfm', name: '澳门国际机场', w: 1000, d: 600, year: 2010, kind: 'airport', note: '珠江口西岸国际空港。' }),
      Object.assign(at(22.9890, 113.2690), { id: 'gba_gzs', name: '广州南站', w: 900, d: 600, year: 2010, kind: 'rail', note: '华南最大高铁与城际综合枢纽。' }),
      Object.assign(at(22.6097, 114.0294), { id: 'gba_szn', name: '深圳北站', w: 800, d: 550, year: 2011, kind: 'rail', note: '广深港与赣深高铁交汇枢纽。' }),
    ],
    centers: CM.GBA_URBAN_AT ? CM.GBA_URBAN_AT(0) : [],
    facilities: [
      { id: 'f_can', n: '广州白云机场', t: 'hub', lm: 'gba_can', w: 0.06 },
      { id: 'f_szx', n: '深圳宝安机场', t: 'hub', lm: 'gba_szx', w: 0.05 },
      { id: 'f_hkg', n: '香港国际机场', t: 'hub', lm: 'gba_hkg', w: 0.06 },
      { id: 'f_gzs', n: '广州南站', t: 'hub', lm: 'gba_gzs', w: 0.05 },
    ],
    anchors: [
      anchor('广州', 23.13, 113.26, 20), anchor('深圳', 22.54, 114.06, 18),
      anchor('香港', 22.28, 114.16, 14), anchor('澳门', 22.20, 113.54, 8),
      anchor('佛山', 23.02, 113.10, 14), anchor('东莞', 23.02, 113.75, 14),
      anchor('珠海', 22.27, 113.57, 10), anchor('中山', 22.52, 113.39, 10),
      anchor('惠州', 23.11, 114.42, 12), anchor('江门', 22.58, 113.08, 10),
      anchor('肇庆', 23.05, 112.47, 10),
    ],
    histTasks: [
      { id: 'gba1', appear: [2010, 1], deadline: [2020, 12], type: 'connect', reward: 80000, title: '广深港核心轴贯通',
        desc: '用高铁或城际铁路串联广州南、深圳北与香港西九龙。',
        anchors: [anchor('广州南', 22.9890, 113.2690, 6), anchor('深圳北', 22.6097, 114.0294, 6), anchor('香港', 22.3036, 114.1653, 6)] },
      { id: 'gba2', appear: [2012, 1], deadline: [2025, 12], type: 'connect', reward: 65000, title: '广佛肇—广佛惠城际',
        desc: '将肇庆、佛山、广州、东莞与惠州连成东西向城际大动脉。',
        anchors: [anchor('肇庆', 23.0500, 112.4700, 6), anchor('佛山', 23.0215, 113.1214, 6), anchor('东莞', 23.0207, 113.7518, 6), anchor('惠州', 23.1118, 114.4162, 6)] },
    ],
    events: [
      { y: 2018, m: 10, tag: '基建', title: '港珠澳大桥通车', desc: '珠江口东西两岸直连，珠海—澳门—香港跨海通勤走廊成型。' },
      { y: 2024, m: 6, tag: '基建', title: '深中通道通车', desc: '深圳与中山、江门通勤时间缩短至半小时级。' },
    ],
    dynTasks: [],
    places: (G.places || []).map(function (p) { return p; }),
  };

  const cfg = {
    W: 432, H: 348, CELL_M: 500, ZONE: 12, streetZone: 6,
    START: { y: 2010, m: 1, d: 1, minute: 360 },
    systems: { list: ['metro', 'hsr', 'tram', 'bus'], def: 'hsr' },
    growth: Object.assign({}, CM.CFG.growth, {
      popCurve: [[2010, 5.4e7], [2020, 7.4e7], [2027, 8.25e7], [2035, 9.0e7], [2050, 9.8e7], [2100, 1.05e8]],
      histEnd: 2027, jobsRatio: [[2010, 0.56], [2020, 0.59], [2027, 0.61], [2040, 0.62]],
      distDecayHW: [[2010, 18], [2020, 28], [2027, 36], [2050, 42]],
      distDecayHO: [[2010, 14], [2020, 22], [2027, 28], [2050, 34]],
    }),
    money: { code: 'CNY', unit: '元', wan: '万元', yi: '亿元', sym: '¥' },
    econBase: 2010,
    cost: Object.assign({}, CM.CFG.cost, {
      trackPerKm: { underground: 38000, surface: 9500, elevated: 16500 },
      riverPerKm: { underground: 32000, surface: 24000, elevated: 24000 },
      hillPerKm: 12000, protectedPerKm: 9000,
      station: {
        underground: { S: 18000, M: 28000, L: 46000, XL: 78000 },
        elevated: { S: 9500, M: 15000, L: 25000, XL: 42000 },
        surface: { S: 6500, M: 10500, L: 18000, XL: 32000 },
      },
      demolishPerCell: 18000,
      inflation: [[2010, 0.03], [2020, 0.025], [2035, 0.02]],
    }),
    ops: Object.assign({}, CM.CFG.ops, {
      carKmCost: 0.0009,
      stationDaily: { S: 1.4, M: 2.3, L: 4.0, XL: 7.2 },
      inflation: [[2010, 0.025], [2020, 0.02]],
    }),
    fareDefault: { mode: 'dist', flat: 3, km0: 4, step: 8, inc: 2, cap: 35 },
    fareRange: { min: 0, max: 60, step: 0.5, scale: true },
    economy: Object.assign({}, CM.CFG.economy, {
      startFunds: 2180000,
      grantBase: [[2010, 110000], [2020, 175000], [2035, 234000], [2050, 280000]],
      debtLimit: -1460000,
      rewardScale: 1.0,
    }),
    macro: {
      area: '粤港澳大湾区', region: '中国内地',
      gdp0: 68000000, revRatio: [[2010, 0.16], [2020, 0.17], [2040, 0.16]], revElastic: 1.2,
      prod: [[2010, 0.065], [2020, 0.045], [2030, 0.03], [2050, 0.02]],
      infl: [[2010, 0.03], [2020, 0.022], [2040, 0.02]],
      longRun: { infl: 0.02 }, histEnd: 2027,
      struct: { trade: 0.95, fin: 0.92, ind: 0.88, tour: 0.72, prop: 0.75 },
      events: [
        { id: 'gba-hkb', y: 2018, m: 10, desc: '港珠澳大桥通车，珠江口东西两岸直连，珠海—澳门—香港跨海通勤走廊成型。', fx: { grow: { region: ['gba_zh', 'gba_mo', 'gba_hk'], pop: 1.12, jobs: 1.15, years: 6 } } },
        { id: 'gba-szc', y: 2024, m: 6, desc: '深中通道通车，深圳与中山、江门通勤时间缩短至半小时级。', fx: { grow: { region: ['gba_sz', 'gba_zs', 'gba_jm'], pop: 1.15, jobs: 1.18, years: 6 } } },
      ],
    },
  };

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'gba', name: '粤港澳大湾区', title: '粤港澳大湾区 · 2010',
    sub: '500m 城际尺度 · 2010 年起 · 四地多币种财政 · 城际/高铁制式',
    desc: '首张 500 m/格城际规划全景地图（216 km × 174 km），精简路网仅保留高速与国省主干道。涵盖广东省、深圳市、香港与澳门四地财政（港元 1:0.9、澳门元 1:0.8 换算显示），启用全新「城际铁路（250 km/h）」与「高速铁路（350 km/h）」制式。',
    facts: [['范围', '216 km × 174 km（500 m/格）'], ['起始', '2010 年'], ['财政', '粤/深/港/澳四地独立（港澳本币）'], ['新制式', '城际 250 km/h · 高铁 350 km/h'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1, scenario: 'gba-2010',
    region: '中国内地', tagline: '500m 城际尺度全景湾区，粤深港澳四地财政与新制式试验',
    difficulty: 4, tags: ['城际尺度', '高铁制式', '四地财政', '多币种', '已有地铁'],
    intro: '2010 年的粤港澳大湾区：武广高铁通车、广佛线首通，各市轨道正蓄势待发。统筹粤深港澳四地财政，搭建贯通珠江口的高铁、城际与地铁立体网。',
    features: [
      ['train', '新增城际与高铁制式', '城际最高 250 km/h（接驳 2.8 km）、高铁最高 350 km/h（接驳 4.5 km），配备专属动车车型'],
      ['coin', '粤深港澳四地多币种财政', '内地用人民币，香港显示港元（1:0.9），澳门显示澳门元（1:0.8），内核统一人民币结算'],
      ['building', '全资子公司归入公营栏目', '广州地铁/佛山地铁/东莞轨道 100% 控股归入「公营主体」并标全资子公司'],
    ],
    highlights: [[2010, '广佛线与武广高铁'], [2018, '港珠澳大桥与广深港高铁'], [2024, '深中通道与四线贯通'], [2027, '现代湾区成网']],
    geo: G, data: data,
    econ: { devOffset: 0, money: 1.0 },
    cfg: cfg,
    cam: (function () { const p = ll(22.78, 113.62); return { cx: Math.round(p[0]), cy: Math.round(p[1]), zoom: 6 }; })(),
  });
})(window.CM);
