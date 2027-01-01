'use strict';
// 全局参数。PRD 中标注"待确认"的数值在此给出可调整的默认值（DEFAULT），评审确认后只需修改本文件。
(function (CM) {
  CM.CFG = {
    GAME_VERSION: '2.9.5',   // 上游引擎版本（合并到 2.9.5）
    APP_VERSION: '5.86',     // 本分支（马鞍山公交版）的发布版本：只用于更新公告与「关于」页显示
    TRAFFIC_MODEL: 8,      // 独立覆盖片区保护 + 6 槽防饿死 + 轻轨/公交分级吸引半径，旧可重建缓存作废
    RULES_REVISION: 26,    // 方案 B′：公司运营四栏目 / 统一融资层 / 私铁融资重置 / 股权公式重写
    SAVE_FORMAT: 'city-metro-save',
    SAVE_VERSION: 2,
    SAVE_MIN_VERSION: 2,   // 1.1 起地图改为真实地理，旧版存档的城市数据与之不兼容

    // 广州：每格 250 m，152×228 格对应 38 km × 57 km，交通小区边长为 4 格。
    W: 152, H: 228, CELL_M: 250, ZONE: 4,
    START: { y: 1990, m: 1, d: 1, minute: 6 * 60 },
    // 货币与价格基年（各地图在 maps.js 中替换）：内部金额单位为「万 + 本城货币」，票价为本城货币
    money: { code: 'CNY', unit: '元', wan: '万元', yi: '亿元', sym: '¥' },
    econBase: 1990,

    time: {
      secPerHour: 2.5,          // 1× 速度下，现实秒/游戏小时（一天 60 秒）
      speeds: [1, 3, 8, 24],    // 加速档位；24× 极速档约 13 分钟一个游戏年（含月结）
      visualPerSec: 24,         // 1× 下动态对象的"视觉时间"（游戏秒/现实秒），列车车辆按此运动
      visualMaxSpeed: 8,        // 列车、车辆与行人最多按 8× 表现：极速档只加快时钟，画面保持可看清
      nightFast: 4,             // 地铁停运的 00:00–06:00 时钟按所选速度的 4 倍掠过（设置「游戏」可关闭）
      peaks: [[420, 540], [1020, 1140]],   // 工作日早晚高峰（分钟）：开启「高峰慢放」时按 1× 运行
    },

    // 一天的出行时段（模型分时段计算）
    periods: [
      { key: 'AM', name: '早高峰', hours: [7, 8] },
      { key: 'MD', name: '日间平峰', hours: [6, 9, 10, 11, 12, 13, 14, 15, 16] },
      { key: 'PM', name: '晚高峰', hours: [17, 18] },
      { key: 'EV', name: '夜间', hours: [19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5] },
    ],
    // 小时出行分布（估算，归一化后使用）：工作日 / 周末（画面上车流、客流随时刻的变化）
    hourProfile: [0.3, 0.2, 0.1, 0.1, 0.2, 0.6, 2.5, 8.5, 9.5, 6.0, 5.0, 5.2, 5.0, 4.8, 4.9, 5.0, 5.6, 8.0, 9.0, 6.0, 4.2, 3.2, 2.0, 1.0],
    hourProfileWe: [0.4, 0.3, 0.15, 0.1, 0.15, 0.3, 0.9, 2.6, 4.4, 5.8, 6.6, 6.8, 6.6, 6.4, 6.5, 6.5, 6.4, 6.4, 6.0, 5.2, 4.2, 3.2, 2.2, 1.2],
    // 出行目的（v1.9 起）：hw 通勤、sc 上学、sh 购物与生活服务（含商务）、md 医疗、lz 旅游休闲、hb 交通枢纽接驳。
    // 工作日通勤出行率与非工作出行总量沿用 choice.workerRate / choice.hoRate；非工作出行按 choice.purposeShare 分为上学、购物、医疗、休闲。
    // 以下比例与倍数均为估算（参考城市居民出行调查的一般量级），不是某座城市的统计数据。
    trips: {
      keys: ['hw', 'sc', 'sh', 'md', 'lz', 'hb'],
      name: { hw: '通勤', sc: '上学', sh: '购物', md: '医疗', lz: '旅游休闲', hb: '枢纽接驳' },
      color: { hw: '#3468d6', sc: '#8e5bd6', sh: '#e8642c', md: '#d63a5a', lz: '#1aa266', hb: '#0f8fa8' },
      // 周末出行量相对工作日的倍数（双休日制度下）；周六仍上班、上课的年代按 workWeek 提高通勤与上学（见 sim.js weekendMult）
      weekend: { hw: 0.32, sc: 0.04, sh: 1.55, md: 0.55, lz: 2.1, hb: 1.12 },
      // 重要设施吸引比例的放大系数与各目的设施合计上限（v2.1 第二轮：设施出行需求偏少）
      facBoost: 1.25, facCap: 0.55,
      weekWeights: { wd: 5 / 7, we: 2 / 7 },   // 周平均：5 个工作日 + 2 个周末日
      // 各时段占该目的出行的比例 [AM, MD, PM, EV]：o 去程（家→目的地；枢纽为城市→车站/机场），r 返程
      split: {
        wd: {
          hw: { o: [0.70, 0.22, 0.03, 0.05], r: [0.02, 0.18, 0.62, 0.18] },
          sc: { o: [0.80, 0.17, 0.01, 0.02], r: [0.01, 0.45, 0.42, 0.12] },
          sh: { o: [0.05, 0.55, 0.15, 0.25], r: [0.02, 0.45, 0.20, 0.33] },
          md: { o: [0.25, 0.68, 0.04, 0.03], r: [0.04, 0.80, 0.10, 0.06] },
          lz: { o: [0.04, 0.50, 0.14, 0.32], r: [0.01, 0.36, 0.18, 0.45] },
          hb: { o: [0.16, 0.50, 0.12, 0.22], r: [0.12, 0.48, 0.14, 0.26] },
        },
        we: {
          hw: { o: [0.45, 0.38, 0.05, 0.12], r: [0.02, 0.30, 0.45, 0.23] },
          sc: { o: [0.80, 0.17, 0.01, 0.02], r: [0.01, 0.45, 0.42, 0.12] },
          sh: { o: [0.02, 0.68, 0.10, 0.20], r: [0.01, 0.50, 0.17, 0.32] },
          md: { o: [0.15, 0.78, 0.04, 0.03], r: [0.03, 0.82, 0.10, 0.05] },
          lz: { o: [0.03, 0.62, 0.10, 0.25], r: [0.01, 0.40, 0.17, 0.42] },
          hb: { o: [0.16, 0.50, 0.12, 0.22], r: [0.12, 0.48, 0.14, 0.26] },
        },
      },
      // 距离衰减：上学、购物、医疗、休闲相对 distDecayHO，枢纽接驳相对 distDecayHW
      decay: { sc: 0.55, sh: 1, md: 1.2, lz: 1.5, hub: 1.6 },
      // 距离分档阈值（km）：短途 <10 / 中途 10–35 / 长途 ≥35（或图外长途设施）
      distanceBands: { shortMaxKm: 10, midMaxKm: 35 },
      // 地铁改善可达性带来的新增出行（只用于购物与休闲）：每节省 1 分钟广义出行时间增加 perMin，单个起讫点上限 cap；
      // 通勤、上学、医疗与枢纽接驳不产生新增出行（机场与铁路旅客量由外部给定）
      induced: { perMin: 0.006, cap: { sh: 0.10, lz: 0.15 } },
    },

    // 工作周制度（按地图替换）：sat 为周六仍需上班的比例，school 为周六仍需上课的比例（0–1）。
    // 中国内地：1994 年 3 月起隔周双休、1995 年 5 月起全面双休（史实）；比例为估算
    workWeek: { sat: [[1990, 1], [1994.1, 1], [1994.2, 0.5], [1995.3, 0.5], [1995.4, 0]], school: [[1990, 1], [1995.3, 1], [1995.4, 0]] },

    walk: {
      mPerMin: 75,              // 步行速度
      maxAccessM: 1125,         // 进出站最大步行距离（15 分钟）DEFAULT
      transferMaxM: 500,        // 站外换乘最大步行距离 DEFAULT
      cellExtraM: 60,           // 街道到建筑的平均附加距离
      offRoadDetour: 1.65,      // 无道路地区直线兜底绕行系数
      offRoadExtraM: 120,       // 无道路地区进出站附加距离（m）
      offRoadDecay: 0.50,       // 无道路地区覆盖与需求衰减系数（有路区的一半）
      railAccessM: 2400,        // 国铁普速铁路车站服务覆盖半径（m）
      m3AccessM: 1600,          // 市域快线（M3）车站服务覆盖半径（m）
    },

    metro: {
      vmax: { underground: 22, surface: 19, elevated: 22 },  // m/s
      accel: 0.9, dwell: 30, turnaround: 150,
      latAccel: 0.8,            // 弯道横向加速度上限 → 弯道限速
      carCap: 310,              // 每节车厢定员
      carsBySize: { S: 4, M: 6, L: 8, XL: 8 }, // 列车编组受沿线最小站台限制
      fMin: [8, 6, 8, 4],       // 各时段最低发车频率（列/小时）DEFAULT
      fMax: 30,                 // 最小间隔 2 分钟
      targetLF: 0.85,
      stationCap: { S: 15000, M: 35000, L: 70000, XL: 140000 }, // 车站每小时进出站+换乘能力 DEFAULT
      platCapPerCar: 6200,      // 站台能力（#16）：每条线每小时上下车人次 = 站台可停节数 × 该值 × 站台形式系数
      platForm: { island: { cap: 1, dwell: 1, cost: 1 }, side: { cap: 1, dwell: 1, cost: 0.95, costUnder: 1 }, spanish: { cap: 1.5, dwell: 0.7, cost: 1.3 } },
      platShare: 0.4, platOpsShare: 0.3, // 车站造价、运营费里站台部分的比例（站厅规模与站台长度分开计价）
      minSpacingM: 100,         // 独立车站最小间距；站外换乘仍按实际步行路径上限判断
      // 线形约束（参考城市轨道交通设计规范的量级，DEFAULT）
      minRadiusM: 250,          // 正线最小曲线半径：低于此值不允许
      warnRadiusM: 400,         // 低于此值需限速通过
      speedGrades: [
        { kmh: 40, minR: 100, warnR: 150, ops: 0.85, track: 0 },
        { kmh: 60, minR: 150, warnR: 250, ops: 0.92, track: 0 },
        { kmh: 80, minR: 250, warnR: 400, ops: 1, track: 0 },
        { kmh: 100, minR: 400, warnR: 650, ops: 1.12, track: 0.15 },
        { kmh: 120, minR: 600, warnR: 1000, ops: 1.25, track: 0.30 },
        { kmh: 140, minR: 850, warnR: 1350, ops: 1.38, track: 0.45 },
        { kmh: 160, minR: 1150, warnR: 1800, ops: 1.52, track: 0.65 },
        { kmh: 200, minR: 1600, warnR: 2400, ops: 1.68, track: 0.85 },
        { kmh: 250, minR: 2200, warnR: 3200, ops: 1.85, track: 1.15 },
        { kmh: 300, minR: 3200, warnR: 4800, ops: 2.10, track: 1.65 },
        { kmh: 350, minR: 4500, warnR: 6500, ops: 2.35, track: 2.15 },
      ],
      // 地铁线路等级（v5.66）：与有轨/公交统一为「等级 → 对应速度档」
      grades: [
        { id: 'M1', name: '普线', defaultSpeed: 80, desc: '城区常规地铁：紧凑弯道、标准造价，适合高密度城区通勤' },
        { id: 'M2', name: '快轨', defaultSpeed: 100, desc: '大运量跨区干线：更大曲线半径与供电信号标准，兼顾速度与运量' },
        { id: 'M3', name: '市域快线', defaultSpeed: 140, desc: '都市圈/机场超级快线：超大曲线半径、高轨道造价，适合长站距跨城快通' },
      ],
      defaultGrade: 'M1',
      gradeSpeeds: { M1: [40, 60, 80], M2: [100, 120], M3: [140, 160] },
      speedCap: { M1: 80, M2: 120, M3: 160 },
      maxTurnAtStationDeg: 60,  // 车站前后线路方向最大偏转（站台为直线段）
      maxTurnArcDeg: 120,       // 圆弧线形（v2.6.1）的上限：弯道都在站台之外，能否通过由半径决定
      platformHalfM: 70,        // 站台直线段半长
      maxGrade: 0.03,           // 最大坡度（地下/地面/高架转换坡道）
      levelM: { underground: -15, surface: 0, elevated: 12 }, // 轨面高程（米）
      levelFactor: 0.6,         // 天地换乘：同站增设另一层站台按该建设方式车站造价的 60% 计（共用站厅与出入口）DEFAULT
      levelXferMin: 1.5,        // 天地换乘：进出非主站台层多走的垂直通道时间（分钟，上下车各计一次）DEFAULT

      // 付费区换乘通道（v3.94，v5.66 升级）：同岸 1000 m 内两座车站之间修一条站内通道，进出站不用出闸机，
      // 换乘时间按通道步行算，取代站外步行；支持跨公司修建，跨私铁/国铁时费用为正常的 1.25 倍，附加费直入对方公司账户。
      link: {
        maxM: 1000,              // 两站最大距离（突破 500 m 站外换乘上限）
        crossPrivMult: 1.25,     // 跨私铁/国铁换乘通道造价倍率（多出的 0.25× 直接打给对方公司）
        detour: 1.1,             // 通道绕行系数（直线 → 实际步行）
        gateM: 30,               // 进出闸机与站厅的等效步行距离
        baseMin: 1,              // 刷卡、找方向的固定耗时
        levelMin: 1.5,           // 天地换乘多一次垂直提升（与 levelXferMin 同值）
        mPerMin: { standard: 90, wide: 120 },   // 通道步速（长通道配自动步道，快于露天步行 75）
        costPerKm: 0.33,         // 每公里按地下线造价的该比例计
        stationK: { same: 0.16, level: 0.32 },  // 站内改造：普通 / 天地（要加垂直通道）
        wideCost: 1.4,
        capacity: { standard: 30000, wide: 60000 },  // 每小时通行能力（人次）
        opsK: 0.15,              // 日运营费 = 地下小型站日运营费 × 该系数
        opsWide: 1.4,
      },
      sizeName: { S: '小型', M: '中型', L: '大型', XL: '超大型' },
      typeName: { underground: '地下', surface: '地面', elevated: '高架' },
      height: { underground: -0.11, surface: 0.0, elevated: 0.075 }, // 视觉高度（格）
    },

    // 有轨电车（v3.23，v3.24 重构）：与地铁共用建线、仿真与客流模型，只在参数与几何校验上分制式。
    // 重要：**服务等级（路权）与运行速度是两件独立的事**——
    //   服务等级决定「这条街归谁用」：路权、平交道口数量、造价、最长编组；
    //   运行速度是运营参数，在地铁芯的线路运营页里从 30/40/50/70 四档里选。
    // 这样同一条「专用道」线可以跑 30 也可以跑 70，代价由车辆与弯道决定，而不是被档位绑死。
    tram: {
      speedCostPerKmh: 6.5,       // v3.55：电车提速改造（供电、道口、轨道条件）万元 / km / (km/h)
      speeds: [30, 35, 50, 60, 70, 80],   // 运营速度档（与三档路权各自合法区间对应）
      speedCap: { T1: 35, T2: 60, T3: 80 },
      gradeSpeeds: { T1: [30, 35], T2: [50, 60], T3: [70, 80] },
      defaultSpeed: 50,
      grades: [
        // crossPerKm：每公里平交道口数；crossSec：每个道口平均延误秒数（含减速、等待、再加速）
        // congSens：道路拥堵敏感度（0 = 免疫，1 = 与地面社会车流同步受阻）
        // mixSpeedK：地面混行平峰巡航折减；dwell：按等级独立的单站停站秒数
        // ops：车公里运营成本系数（相对地铁单节 310 人车厢 = 1.00）
        { id: 'T1', name: '混行', track: 2400, crossPerKm: 4.0, crossSec: 12, congSens: 1.0, mixSpeedK: 0.78, dwell: 20, maxCars: 2, carCap: 160, ops: 0.62, defaultSpeed: 35, desc: '街面与社会车辆混行：平交口密、平峰受干扰且高峰与社会车流同堵，最便宜但车速与运力最低' },
        { id: 'T2', name: '专用道', track: 3600, crossPerKm: 2.0, crossSec: 7, congSens: 0.20, mixSpeedK: 0.92, dwell: 16, maxCars: 4, carCap: 190, ops: 0.55, defaultSpeed: 50, desc: '路中专用道与绿波信号优先：仅轻微受道路拥堵影响，单位运营成本最低，主力走廊首选' },
        { id: 'T3', name: '封闭道', track: 5200, crossPerKm: 0, crossSec: 0, congSens: 0, mixSpeedK: 1.0, dwell: 16, maxCars: 5, carCap: 200, ops: 0.58, defaultSpeed: 70, accessMaxM: 700, desc: '全封闭独立路基、高架或浅埋：零平交道口、免疫社会车流拥堵，可跑 5 节大编组快车' },
      ],
      defaultGrade: 'T2',
      dwell: 20,                  // 低地板、多车门：停站比地铁短（地铁 30 s）
      turnaround: 120,
      minRadiusM: 25,             // 低地板车正线 20–25 m（庞巴迪 Flexity 25、Citadis 20）
      warnRadiusM: 40,
      latAccel: 0.65,             // 低地板车悬挂软，横向加速度门槛低于地铁
      accel: 1.1,
      // 最大坡度（地下/地面/高架转换坡道）。现实里电车爬坡能力约为地铁两倍：
      // 地铁《地铁设计规范》正线一般 ≤30‰、困难 35‰；有轨电车《城市有轨电车工程设计标准》
      // CJJ/T 295 正线 ≤50‰、困难 60‰，江苏 DB32/T 3551 与胶轮电车规范正线 60‰、困难 80‰。
      // 取正线常用上限 60‰（=6%），所需转换坡道长度相应减半；地铁仍用 CFG.metro.maxGrade=3%。
      maxGrade: 0.06,
      // 电车站三档（v3.47：按现实站台分级上调，让运量稳落在公交与地铁之间）
      // 站台长度：S 35 m（2 节）、M 45–60 m（3 节）、L 75–90 m（4 节，岛式/双岛换乘站）。
      stationSizes: ['S', 'M', 'L'],
      // 每小时进出站能力（上下客合计，高峰小时）：
      //   S 普通低地板站台：现实单侧站台单向 1800–2500 人/h，上下客合计约 3600–5000，取 4000；
      //   M 站台化中型站（双线/三线共站、双侧站台）：约 6000–7000，取 6500；
      //   L 大型换乘枢纽（多线交汇 + 公交接驳 + 岛式站台）：国内轻铁/Stadtbahn 枢纽约 9000–12000，取 10000。
      // 梯度：公交四档 400/1000/2000/4000 ≤ 电车 4000/6500/10000 < 地铁 15000/35000/70000。
      // v3.47 之前是 2000/4000/6000：S 与公交 BRT 站台持平、L 只有地铁 S 档的四成，
      // 电车站成了整张表里最容易被挤爆的一档，与「运量介于公交和地铁之间」的定位不符。
      stationCap: { S: 4000, M: 6500, L: 10000 },
      // 步行接驳半径（需求侧，乘客愿意走多远）：电车站密、车慢、短途为主，规范吸引范围 300–500 m，
      // 枢纽站（多线换乘 + 公交接驳）600–800 m。按规模分三档，与容量同向但不按容量等比缩放。
      // v3.47 补齐 L 档：此前表里只有 S/M，L 档会回退到 CFG.walk.maxAccessM（1125 m），
      // 比地铁站还大——这是缺档导致的错误，不是设计。
      accessM: { S: 400, M: 550, L: 750 },
      // 电车之间的同站换乘（v3.27，v3.64 放宽）：同层、不同层都可以同站换乘。
      // 有轨电车不是全封闭系统——两条线共用一个地面站台、在路口十字交叉处设换乘站，
      // 以及两条线共线运营（必然同层共站），都是现实里的常态，因此不再要求「站台不在同一平面」。
      // 站台层仍按线路记在 st.lv 里（v2.1 的「天地换乘」机制），绘线接入不同高度的线路时会自动加层，
      // 玩家也可以手动把其中一条改到另一层做天地换乘。
      // 改成 false 则完全禁止电车之间共用车站，只能站外步行换乘（100-500 m）。
      sameStationTransfer: true,
      // 车站造价折扣（相对地铁同类站台）：电车没有站厅与闸机，就是一条低站台加雨棚与售票机，
      // 现实里一座地面电车站约 800–1500 万元，是同规模地铁地面站的 1/3 左右
      stationFactor: { surface: 0.18, elevated: 0.32, underground: 0.55 },
      carsBySize: { S: 2, M: 3, L: 5 },     // 站台可停的最长编组（封闭道大型站可停 5 节编组）
      fMin: [6, 5, 6, 4],
      fMax: 15,                   // 现实最密 5–6 分钟一班，不能当地铁开
      allowLevels: ['surface', 'elevated', 'underground'],   // 地下站允许（市内浅埋段），S/M/L 三档都可用
      // 沿路三档：≤40 m 沿路借道（不收拆迁）、40–240 m 穿街区（按开发强度拆迁）、>240 m 独立路基（单价上浮）
      roadNearM: 40, roadFarM: 240, ownMinRunM: 500, ownTrackFactor: 1.45,
      crossWaterMaxM: 1500, crossWaterKmh: 25,    // 跨江段限长限速
      laneTake: 0.75,             // 专用道占用一条车道后，该走廊通行能力系数
      fareDefault: { mode: 'flat', flat: 2 },     // 现实基本都是一票制 2 元
      fareDist: { km0: 3, step: 3, inc: 0.5, cap: 2.5 },
      fareRange: { min: 0, max: 8, step: 0.1, scale: true },
    },

    // 公共汽车（v-bus）：贴线制式，复用地铁芯的建线/仿真骨架，只在参数与几何校验上分制式。
    // 与电车同构的三层解耦：**服务等级（B1 普通 / B2 专用道 / B3 BRT）= 路权与土建**，
    // **运营速度 = 运营参数**（线路运营页从 15/20/25/30 四档选），**车型 = 载客与造价**。
    // 公交最大的现实特征：不铺钢轨、直接用城市道路——所以线路土建单价远低于电车/地铁，
    // 造价几乎全在站台与车辆上；B3 BRT 才有全封闭专用道与水平登乘站台，单价才接近轻轨。
    bus: {
      // 运营速度按路权分档（普通混行 30–35 / 专用道快线 45–50 / BRT 55–60 / 城际高速快巴 70–80 km/h）
      speeds: [30, 35, 45, 50, 55, 60, 70, 80],
      speedCap: { B1: 35, B2: 50, B3: 60, B4: 80 },
      gradeSpeeds: { B1: [30, 35], B2: [45, 50], B3: [55, 60], B4: [70, 80] },
      // 提速改造成本（万元 / km / (km/h)）：公交只需改信号优先、站台与限速标志，单价低；
      // 电车要改供电、道口与轨道条件，单价约为公交的 3 倍。
      speedCostPerKmh: 2.4,
      defaultSpeed: 35,
      grades: [
        // track：万元/km 的线路土建；crossPerKm / crossSec：地面平交路口延误；congSens：道路拥堵敏感度
        // mixSpeedK：地面混行平峰巡航折减；dwell：按等级独立单站停站秒数（普巴靠边+前门刷卡较慢，BRT 预刷卡水平登乘最快）
        // carCap：该等级典型配车的「单车定员」；laneTake：沿路借道时对该道路走廊通行能力的折减系数
        // ops：车公里运营成本系数（相对地铁单节 310 人车厢 = 1.00）；bridgeLanePerKm：跨江桥面改造费；refundRate：改线撤站回款比例
        { id: 'B1', name: '普通', track: 0, bridgeLanePerKm: 0, refundRate: 0.85, crossPerKm: 4.0, crossSec: 12, congSens: 1.0, mixSpeedK: 0.78, dwell: 25, maxCars: 1, carCap: 70, ops: 0.24, laneTake: 0.97, defaultSpeed: 35, desc: '与社会车辆混行，线路 0 土建仅花站点与配车费；改线撤站返还 85% 站点费，调线最灵活' },
        { id: 'B2', name: '专用道', track: 150, bridgeLanePerKm: 40, refundRate: 0.65, crossPerKm: 2.8, crossSec: 9, congSens: 0.45, mixSpeedK: 0.90, dwell: 20, maxCars: 1, carCap: 95, ops: 0.26, laneTake: 0.78, defaultSpeed: 45, accessMaxM: 450, desc: '公交专用道划线与信号优先，改造便宜；改线撤站返还 65% 设施残值' },
        { id: 'B3', name: 'BRT 快线', track: 1800, bridgeLanePerKm: 120, refundRate: 0, crossPerKm: 0.8, crossSec: 5, congSens: 0, mixSpeedK: 1.0, dwell: 14, maxCars: 1, carCap: 160, ops: 0.34, laneTake: 0.65, defaultSpeed: 55, accessMaxM: 600, desc: '全封闭专用道 + 站台预刷卡水平登乘 + 过街设施，建设投入高且固定土建变动不回款，免疫社会车流拥堵' },
        { id: 'B4', name: '城际公交', track: 15, bridgeLanePerKm: 0, refundRate: 0.80, crossPerKm: 0.4, crossSec: 5, congSens: 0.20, mixSpeedK: 1.0, dwell: 25, maxCars: 1, carCap: 55, ops: 0.30, laneTake: 0.96, defaultSpeed: 80, accessMaxM: 700, desc: '全座高速/快速路客车（55 座），沿既有高快速路运行几乎仅花车站与车辆费；改线撤站返还 80%' },
      ],
      defaultGrade: 'B1',
      dwell: 12,                  // 公交停站比电车更短（电车 20s、地铁 30s）
      turnaround: 60,
      // 公交没有「轨道」，直接沿城市道路转弯——不设曲线半径限制（街角本来就很急）。
      // 这里只留一个极小的几何下限，纯粹防止线形退化（重合点、零长度段算出 0/NaN 半径），
      // 实际玩家画不出来的急弯才会碰到；evaluate 里对公交段还会显式跳过半径冲突（见 metro.js）。
      minRadiusM: 3,              // 仅几何美观下限，不构成建设限制（现实 12 米车最小转弯半径 10–12 m，但不约束画线）
      warnRadiusM: 6,             // 同上，不再对公交提示「需限速通过」
      // 车站前后转向上限（v3.40）：公交在十字路口 90° 拐弯是常态，不像地铁站台需要直线段，
      // 因此放宽到 120°（低于此值只是画不出「掉头」这种退化线形）。地铁 60°（弧线 120°）不变。
      maxTurnAtStationDeg: 120,
      maxTurnArcDeg: 120,
      latAccel: 0.5,              // 公交站立乘客多，横向加速度门槛最低（但公交运营速度本就只有 15–30 km/h）
      accel: 1.3,                 // 公交起步加速比电车快
      // v3.46：公交站改为四档——小 / 中 / 大 / BRT 站台（XL）。现实中公交站的分级就是这个梯度：
      //   小型站只有站牌与简易候车亭；中型站有站台、雨棚与信息屏；大型站是带候车厅的多线换乘站；
      //   BRT 站台是封闭站台（屏蔽门、水平登乘、天桥/地道进出），造价高一个量级。
      // 以前只有三档、L 直接是 BRT，缺了「大型普通站」这一层，玩家没法把多线换乘站与 BRT 区分开。
      stationSizes: ['S', 'M', 'L', 'XL'],
      sizeName: { XL: 'BRT 站台' },     // 只有 XL 不是「超大型车站」，叫 BRT 站台（界面取这里的名字）
      // 站点每小时进出站+换乘能力（拥挤度分母），四档按现实站台分级标定：
      //   小型站（站牌 + 简易候车亭，1–2 条线）：高峰单向 100–300 人/h，上下客合计约 400；
      //   中型站（站台 + 雨棚 + 信息屏，3–5 条线）：约 1000；
      //   大型站（候车厅 + 多站台，片区换乘枢纽）：约 2000；
      //   BRT 站台（屏蔽门 + 水平登乘 + 地道/天桥）：广州中山大道 BRT、成都二环 BRT 高峰 2500–4000，取 4000。
      // 与地铁站（15000 / 35000）的比例约 3%–27%；与电车（2000 / 4000 / 6000）的小/中/大一一对应。
      // 注意：界面与仿真必须按制式取这张表，误用地铁口径会显示成 15000/35000 人次/时。
      stationCap: { S: 400, M: 1000, L: 2000, XL: 4000 },
      // 步行接驳半径（需求侧，乘客愿意走多远）：普通站牌 200 m（规范 300–500 取密站下限），
      // 站台化后 300 m，大型换乘站 400 m，BRT 有专用候车厅与地道、吸引范围更大取 600 m。
      // 与容量是两个维度：容量是供给侧，半径是需求侧，不按容量等比缩放。
      accessM: { S: 300, M: 420, L: 520, XL: 650 },
      // 换乘（v-bus）：公交是虚拟线路、站台就是路边的站牌，可以与**别的公交线路**共站同站换乘；
      // 但不能与地铁/有轨电车同站（票务与站台体系不同），只能 100–500 m 站外步行换乘。
      // 公交只有地面站，公交之间共站天然同层——所以公交不参与「不同平面才能同站」的那套校验。
      sameStationTransfer: true,
      surfaceOnly: true,          // 公交只有地面线路与地面车站（不修地下/高架站台）
      noDemolition: true,         // 虚拟线路无实际轨道，沿路段与车站都不计拆迁补偿
      // 公交站造价（v3.46）：按现实分档给绝对值（万元，1990 年价，随物价指数缩放），
      // 与同图地铁地面站（S 5000 / M 8000 / L 12000 / XL 20000）的比例写在每档后面：
      //   小型站 40 万 ≈ 地铁地面小型站的 0.8%（站牌 + 简易候车亭，现实 30–50 万）
      //   中型站 160 万 ≈ 2%（站台 + 雨棚 + 信息屏，现实 100–200 万）
      //   大型站 600 万 ≈ 5%（候车厅 + 多站台，片区换乘枢纽，现实 500–1000 万）
      //   BRT 站台 2400 万 ≈ 20%（封闭站台、屏蔽门、水平登乘、地道/天桥，现实 2000–3000 万/座）
      // 以前统一按地铁价 × 8%：小型站 400 万（偏贵 10 倍）、BRT 960 万（偏便宜），两头都不对。
      stationCost: { S: 40, M: 160, L: 600, XL: 2400 },
      // 兜底折扣（仅在制式没有 stationCost 绝对表时使用；公交已用上表）
      stationFactor: { surface: 0.008, elevated: 0.015, underground: 0.03 },
      carsBySize: { S: 1, M: 1, L: 1, XL: 1 },    // 公交不编组，一个站台停 1 辆（BRT 铰接靠 carCap 体现）
      fMin: [12, 10, 10, 6],
      fMax: 40,                   // 公交可密到 1.5 分钟一班
      allowLevels: ['surface'],   // 公交只许地面站（与 surfaceOnly 一致，供工具条/预览读取）
      roadNearM: 40, roadFarM: 240, ownMinRunM: 500, ownTrackFactor: 1.45,
      // 跨江（v3.41）：公交可以过江，但必须沿已有的桥/隧道——不再用长度上限判定，
      // 改由 metro.js 的 M.bridgeCoverage 逐点检查「120 m 内有没有已通车的跨水桥梁道路」。
      // 走既有桥只收桥面改造费（bridgeLanePerKm，万元/km：划公交道、加固、设站台），不收新建桥梁费。
      crossWaterMaxM: 3000, crossWaterKmh: 30, bridgeLanePerKm: 80,
      laneTake: 0.85,             // 兜底占路系数（当等级未给 laneTake 时用）；实际按 grades[].laneTake 分档
      fareDefault: { mode: 'flat', flat: 2 },
      fareDist: { km0: 5, step: 5, inc: 0.5, cap: 2.0 },
      fareRange: { min: 0, max: 8, step: 0.1, scale: true },
    },

    // 建设成本（万元，1990 年价格，按年上涨）DEFAULT
    cost: {
      trackPerKm: { underground: 30000, surface: 6000, elevated: 12000 },
      riverPerKm: { underground: 22000, surface: 16000, elevated: 16000 }, // 越江隧道 / 跨江桥梁 附加
      hillPerKm: 12000,         // 山体隧道附加
      envTrack: 0.35, envStation: 0.5, // 景区轨道 / 车站的环境保护附加费
      protectedPerKm: 6000,     // 保护建筑下方隧道加固附加
      // 跨越地面铁路（每处）：按本城单价折算的等效长度（km）。地下线下穿需加固与监测，高架线需上跨铁路的大跨度桥
      railCrossKm: { underground: 0.25, elevated: 0.35 },
      station: {
        // XL（超大型）只有地铁在史实阶段结束后解锁；此前表格缺这一档，解锁后造价会算成 NaN。
        underground: { S: 15000, M: 25000, L: 40000, XL: 60000 },
        elevated: { S: 8000, M: 13000, L: 20000, XL: 30000 },
        surface: { S: 5000, M: 8000, L: 12000, XL: 20000 },
      },
      upgradeFactor: 1.2,
      demolishPerCell: 30000,   // 拆迁一个完全开发街区的费用（按开发强度折算）
      demolishFactor: {
        track: { underground: 0, surface: 0.7, elevated: 0.18 },
        station: { underground: 0.25, surface: 0.8, elevated: 0.6 },
      },
      stationFoot: { surface: { w: 0.3, k: 2 }, elevated: { w: 0.2, k: 1.4 } },
      freeMoveM: 250,           // 车站移动不超过此距离免费 DEFAULT
      freeLengthM: 300,         // 线形调整导致增长不超过此值免费 DEFAULT
      relocationFactor: 0.5,    // 大范围搬迁按新站造价比例收费
      inflation: 0.035,
    },

    ops: {
      carKmCost: 0.0009,        // 万元/车厢公里（≈9 元）
      stationDaily: { S: 1.5, M: 2.6, L: 4.5, XL: 7.6 }, // 万元/天
      serviceHours: 18,
      inflation: 0.04,
    },

    // 开局票价（元/次，换乘不另收费）：统一票价，或按里程计费时的起步价；滑块范围与步长 DEFAULT
    fareDefault: { mode: 'flat', flat: 2 },
    // 按里程计费的默认参数（新开局）：起步价含 km0 公里，之后每 step 公里加价 inc（起步价的倍数），封顶 cap（起步价的倍数）
    fareDist: { km0: 6, step: 6, inc: 0.5, cap: 2.5 },
    // scale：滑块上限与步长随物价放大（v2.6.1 起各图都有，否则票价跟不上物价）
    fareRange: { min: 0, max: 10, step: 0.1, scale: true },

    choice: {
      theta: 0.065,             // Logit 灵敏度（1/分钟）
      // 票价敏感度（v2.6.1，见 Model.fareMinutes）：票价与「物价参考票价」之比每翻一倍约多 fareSens × 0.69 分钟；超过参考票价后再加 fareOver × ln²，越贵越难接受
      fareSens: 10.8, fareOver: 25,
      walkW: 1.6, waitW: 1.5,
      transferPen: 4, outTransferPen: 6,
      // 地铁站内换乘的基础惩罚（v2.9）：同台换乘只计这一项；节点换乘两侧站台各多走 0.5 分钟通道（步行权重计后约合原来的 4 分钟），
      // 天地换乘再加垂直通道（见 metro.levelXferMin、Metro.xferKind）。站外换乘沿用原来的总惩罚。
      xferBase: 2.4,
      // 客流分摊（#14）：选站按住处与方便程度分摊，路线按各种走法的快慢分摊
      stTheta: 0.2, stPrior: 0.3, stGap: 12, rtTheta: 0.3, rtGap: 12,
      carAccess: 4,             // 停车与取车附加分钟
      // 枢纽接驳（v2.9 玩家反馈：主要火车站客流太少）：往返火车站、机场的旅客带着行李、多不开自家车、打车要排队，
      // 同样的地铁条件下比一般出行更愿意乘地铁，相当于地铁一侧少算这么多分钟
      hubAsc: 18,
      hubAscLong: 24,                                       // 国铁长途/图外接驳口额外轨交偏好（分钟）
      // 枢纽旅客的接驳（v2.9）：住处步行范围外的旅客可打车或坐公交到 km 公里内最近的地铁站，再乘地铁往返车站、机场；
      // 接驳计 min 分钟 + 每公里 perKm 分钟，越远越少人这样走，最多 k 的人愿意
      hubFeed: { km: 5, k: 0.6, min: 6, perKm: 2.5 },
      hubFeedLong: { km: 12, k: 0.72, min: 7, perKm: 2.0 }, // 长途国铁/枢纽扩展接驳半径（12 km）
      // 以下为估算曲线：[年份, 值]
      vot: [[1990, 2.5], [1995, 5], [2000, 9], [2005, 14], [2010, 22], [2015, 32], [2020, 42], [2030, 58], [2050, 80]], // 元/小时
      carCostPerKm: [[1990, 0.40], [2000, 0.60], [2010, 0.85], [2020, 1.0], [2050, 1.2]],
      parking: [[1990, 0.5], [2000, 2], [2010, 6], [2020, 9], [2050, 12]],
      occupancy: [[1990, 3.4], [1995, 2.8], [2000, 2.3], [2005, 1.9], [2010, 1.6], [2020, 1.45], [2050, 1.4]],
      hoRate: [[1990, 0.16], [2000, 0.26], [2010, 0.38], [2020, 0.45], [2050, 0.5]],
      workerRate: [[1990, 0.36], [2000, 0.40], [2010, 0.43], [2050, 0.45]],
      distDecayHW: [[1990, 4.5], [2000, 6], [2010, 8], [2030, 9.5]], // km
      distDecayHO: [[1990, 2.8], [2010, 4], [2030, 5]],
      // 非工作出行中上学、医疗、休闲所占比例（其余为购物与生活服务）：少子化使上学比例下降，老龄化使就医比例上升（估算）
      purposeShare: {
        sc: [[1990, 0.30], [2000, 0.26], [2010, 0.21], [2020, 0.19], [2050, 0.16]],
        md: [[1990, 0.06], [2010, 0.07], [2030, 0.09], [2050, 0.10]],
        lz: [[1990, 0.24], [2010, 0.33], [2030, 0.36], [2050, 0.37]],
      },
    },

    road: {
      // 等级：1 支路 2 次干道 3 主干道 4 快速路
      cap: [0, 0, 1700, 3200, 5600],  // 单向小时通行能力（车/小时）
      speed: [0, 15, 28, 38, 65],     // 自由流速度 km/h
      bprA: 0.15, bprB: 4,
      // 系统道路改造（拓宽、信号优化、立交）带来的通行能力增长系数（估算）
      capGrowth: [[1990, 1.0], [1995, 1.25], [2000, 1.6], [2005, 2.0], [2010, 2.4], [2020, 2.9], [2040, 3.3]],
    },

    economy: {
      opsSubsidy: 0.5,          // 上月运营缺口按财力补一半
      startFunds: 300000,       // 经营挑战初始资金 30 亿元 DEFAULT
      grantBase: [[1990, 15000], [2000, 32000], [2010, 70000], [2020, 110000], [2050, 180000]], // 万元/月
      debtLimit: -200000,       // 负债下限（随通胀调整）DEFAULT
      // 债券融资（仅经营挑战）：3 年期年利率按发行年份插值并在发行时固定，6 年期另加 term6；
      // 年度发行额度与总债务上限 = 当年基础月拨款 × 月数（随城市与年代变化）。城投债利率 = 地方债 + spread
      bonds: {
        local: { rate: [[1990, 0.085], [1996, 0.075], [2000, 0.045], [2008, 0.04], [2015, 0.035], [2020, 0.032], [2050, 0.03]], quotaMonths: 6, capMonths: 30 },
        ct: { spread: 0.02, quotaMonths: 4, capMonths: 18 },
        term6: 0.004,
      },
      negMonthsLimit: 24,       // 连续负余额月数上限 DEFAULT
      satFail: 25, satFailMonths: 12,
      startSat: 60,
      failGrantFactor: 0.85, failGrantMonths: 12, failSat: -6,
      failDynGrantFactor: 0.92, failDynMonths: 6, failDynSat: -3,   // 动态任务未完成（v2.3 平衡）：较历史任务轻
      grantModFloor: 0.7,   // 多项任务未完成叠加时拨款系数的下限（v2.3 由 0.6 提高）
    },

    growth: {
      // v2.1 地图扩大后包含番禺市桥、钟村、南村与白云嘉禾、均禾一带（估算：1990 年约增加 45 万人，2020 年约增加 140 万人）
      popCurve: [[1990, 3.78e6], [1995, 4.38e6], [2000, 5.39e6], [2005, 6.71e6], [2010, 8.44e6], [2015, 9.66e6], [2020, 10.9e6], [2030, 12.2e6], [2045, 13.33e6], [2070, 14.25e6], [2300, 14.88e6]],
      histEnd: 2020,            // 此后为模拟增长
      jobsRatio: [[1990, 0.50], [2000, 0.53], [2010, 0.56], [2030, 0.58]],
      metroBoostMax: 0.06,
    },

    // 地铁对城市的反作用（v2.3 玩家反馈，各地图通用，不随地图替换）
    // habit 出行习惯：车站开通后，周边居民的出行习惯在约 years 年内逐步转向地铁——对地铁的偏好最多相当于 asc 分钟；
    // 留下的非地铁出行里最多 carLite 改为步行、公交接驳等，不再开车上路。两端都在成熟车站周边时取满值，一端时取一半；
    // 随每月的交通求解一起更新，不额外计算
    habit: { years: 4, asc: 8, carLite: 0.15 },
    // metroLed 地铁带动发展：每座运营车站对半径 radius 格内产生吸引，强度 = base + 每多一条线 xfer + 客流（flowFull 人次/日取满）flow
    // + 车站商业开发 tod[等级]，开通后约 years 年形成。线网成熟度按地铁覆盖比例（cov0 起、cov1 满）：成熟度越高，车站吸引的权重
    // 越大（wMin → 1），历史阶段预设的片区增长权重越弱（flatten），车站周边可容纳的人口 / 岗位也提高（capR / capJ）。只重新分配增长，不改变全城总量
    metroLed: { radius: 4, years: 4, base: 0.3, xfer: 0.5, flow: 0.6, flowFull: 60000, tod: [0, 0.15, 0.4, 0.8], cov0: 0.08, cov1: 0.45, wMin: 0.25, res: 1.0, jobs: 1.8, flatten: 0.6, capR: 0.35, capJ: 0.9 },
    saves: { prefix: 'cm1.', maxManual: 12 },
    // 动态对象上限（代表性展示）：汽车、车站行人、街道行人、列车上下车乘客（每帧）；声音：列车声部与同时播放的环境短音
    // 补块预算（v3.58）：sharpBudgetMs 为「画面没补齐时」每帧愿意给分块绘制的上限，minBudgetMs 是下限
    // （以前会被「本帧已用时间」压到 0，帧本来就长的大屏上退化成每帧只画一块，缩放后要几秒才变清楚）；
    // prefetchEma 是空闲预绘的负载门槛（帧耗时超过它的值就完全不预绘，重地图上等于从不预绘）；
    // stageCacheFactor 是档位切换期间的缓存放宽倍数：交棒前新旧两档必须同时驻留，按常态上限淘汰会把
    // 刚建好的新档块删掉、下一帧再重画（v3.61 修掉的死循环），所以切换期间按上限×该倍数容忍
    perf: { solverInputMs: 1.5, solverBudgetMs: 5, solverBudgetMaxMs: 10, frameTargetMs: 13, jumpSliceMs: 10, jumpRenderMs: 250, chunkBudgetMs: 6, sharpBudgetMs: 10, minBudgetMs: 3.5, movingBudgetMs: 3, prefetchMs: 2.5, prefetchEma: 30, warmBudgetMs: 12, cacheMaxPx: 32e6, stageCacheFactor: 1.75, maxCars: 320, maxPeds: 180, maxWalkers: 120, maxRiders: 120, trainVoices: 3, maxOneShots: 6 },

    // ======================== 制式注册表（v3.93，参照 Starry 1.6 单轨的做法） ========================
    // 把「一条线是什么制式」从散落的 isTram / isBus 判断收敛到一张表：
    //   systemId(line) → id → CFG.systems[id] → 参数。
    // 这一层只放**制式元数据**（名字、开放年份、可建方式、速度上限、半径系数、运营费系数）；
    // 资金设计（T1–T4 / B1–B3 路权档、造价、票价）仍留在 CFG.tram / CFG.bus 里，不在本表复制。
    // 有/无地面由 types 决定：电车三种方式都能建，公交只有 surface——与各自 allowLevels 一致。
    systems: {
      list: ['metro', 'hsr', 'tram', 'bus'],
      def: 'metro',
      metro: {
        name: '地铁', short: '地铁',
        tip: '可地下、地面或高架；站距 100 m 起，按里程计费',
        from: 1860,
        types: ['underground', 'surface', 'elevated'],
        maxKmh: 160, minRK: 1, stationOps: 1,
        vmaxK: 1, dwell: 30,
      },
      tram: {
        name: '有轨电车', short: '电车',
        tip: '地面/高架/地下都可以；不设最小站距，一票制，可贴街转弯',
        from: 1880,
        types: ['surface', 'elevated', 'underground'],   // 与 CFG.tram.allowLevels 一致
        maxKmh: 80, minRK: 0.1, stationOps: 0.12,
        vmaxK: 0.88, dwell: 20,
      },
      bus: {
        name: '公共汽车', short: '公交',
        tip: '只在地面走、沿路借道；不设最小站距，一票制；造价最低、站密车小；占路会让车流变慢',
        from: 1900,
        types: ['surface'],                             // 与 CFG.bus.surfaceOnly 一致
        maxKmh: 80, minRK: 0.012, stationOps: 0.03,
        vmaxK: 0.5, dwell: 12,
      },
      hsr: {
        name: '高铁', short: '高铁',
        tip: '统一高速与城际铁路制式：内分「城际铁路（200–250 km/h）」与「高速铁路（300–350 km/h）」两个等级',
        from: 1900,
        types: ['elevated', 'surface', 'underground'],
        maxKmh: 350, minRK: 1, minSpacingM: 1000, stationOps: 1.65,
        vmaxK: 1, dwell: 60, carCap: 230,
        carsBySize: { S: 8, M: 8, L: 16, XL: 16 },
        accessMaxM: 2800, fareMul: 1.75, costMul: 1.35,
        defaultGrade: 'IC', defaultSpeed: 200,
        grades: [
          { id: 'IC', name: '城际铁路', defaultSpeed: 200, accessMaxM: 2800, minSpacingM: 1000, dwell: 45, fareMul: 1.45, costMul: 1.18, stationOps: 1.35, carKmMul: 1.25, desc: '城际与市域干线铁路：200–250 km/h，站距 1 km 起，接驳辐射 2.8 km' },
          { id: 'HSR', name: '高速铁路', defaultSpeed: 300, accessMaxM: 4500, minSpacingM: 2500, dwell: 90, fareMul: 2.35, costMul: 1.85, stationOps: 2.2, carKmMul: 1.85, desc: '干线高速铁路：300–350 km/h，站距 2.5 km 起，接驳辐射 4.5 km' },
        ],
        gradeSpeeds: { IC: [200, 250], HSR: [300, 350] },
        speedCap: { IC: 250, HSR: 350 },
      },
    },
  };

  // ======================== 真实中国宏观与城轨造价/运维基准（宁马滁系 14 剧本专用） ========================
  // 2000 年价格基准（万元），通过真实分段通胀曲线换算到任意开局年，确保 2000 剧本推进到 2027/2030 年时
  // 与对应年份剧本开局造价/运维完全一致；不修改 CM.CFG 默认值，避免波及其他 44 张地图。
  const CN = CM.REAL_CN = {};
  CN.costInflation = [[2000, 0.028], [2008, 0.042], [2014, 0.028], [2020, 0.018], [2023, 0.006], [2027, 0.015]];
  CN.opsInflation  = [[2000, 0.035], [2008, 0.055], [2016, 0.035], [2020, 0.020], [2023, 0.008], [2027, 0.020]];
  CN.bonds = function () {
    return {
      local: {
        rate: [[2000, 0.042], [2005, 0.040], [2008, 0.042], [2011, 0.045], [2015, 0.035], [2018, 0.039], [2020, 0.034], [2022, 0.030], [2024, 0.0235], [2025, 0.0215], [2027, 0.022], [2035, 0.024], [2050, 0.025]],
        quotaMonths: 6, capMonths: 30,
      },
      ct: { spread: 0.016, quotaMonths: 4, capMonths: 18 },
      term6: 0.0035,
    };
  };
  const BASE_COST_2000 = {
    nj: {
      trackPerKm: { underground: 20700, surface: 4700, elevated: 8100 },
      riverPerKm: { underground: 28500, surface: 18700, elevated: 18700 },
      hillPerKm: 7900, protectedPerKm: 5900,
      station: { underground: { S: 13800, M: 20700, L: 32000, XL: 51500 }, elevated: { S: 5900, M: 9100, L: 13800, XL: 22100 }, surface: { S: 3900, M: 6200, L: 9400, XL: 15000 } },
      demolishPerCell: 25600,
    },
    ms: {
      trackPerKm: { underground: 18000, surface: 4000, elevated: 7100 },
      riverPerKm: { underground: 23600, surface: 15800, elevated: 15800 },
      hillPerKm: 6600, protectedPerKm: 4400,
      station: { underground: { S: 11800, M: 18000, L: 27600, XL: 44300 }, elevated: { S: 5200, M: 7900, L: 11800, XL: 19000 }, surface: { S: 3400, M: 5400, L: 8100, XL: 13000 } },
      demolishPerCell: 17700,
    },
    cz: {
      trackPerKm: { underground: 18000, surface: 4000, elevated: 7100 },
      riverPerKm: { underground: 23600, surface: 15800, elevated: 15800 },
      hillPerKm: 6200, protectedPerKm: 4400,
      station: { underground: { S: 11800, M: 18000, L: 27600, XL: 44300 }, elevated: { S: 5200, M: 7900, L: 11800, XL: 19000 }, surface: { S: 3400, M: 5400, L: 8100, XL: 13000 } },
      demolishPerCell: 16700,
    },
    hx: {
      trackPerKm: { underground: 16200, surface: 3600, elevated: 6400 },
      riverPerKm: { underground: 21500, surface: 14500, elevated: 14500 },
      hillPerKm: 5800, protectedPerKm: 3900,
      station: { underground: { S: 10600, M: 16200, L: 24800, XL: 39800 }, elevated: { S: 4700, M: 7100, L: 10600, XL: 17000 }, surface: { S: 3100, M: 4900, L: 7300, XL: 11700 } },
      demolishPerCell: 14800,
    },
  };
  const BASE_OPS_2000 = {
    nj: { carKmCost: 0.00073, stationDaily: { S: 0.87, M: 1.42, L: 2.44, XL: 4.13 } },
    ms: { carKmCost: 0.00063, stationDaily: { S: 0.71, M: 1.18, L: 2.05, XL: 3.46 } },
    cz: { carKmCost: 0.00063, stationDaily: { S: 0.71, M: 1.18, L: 2.05, XL: 3.46 } },
    hx: { carKmCost: 0.00055, stationDaily: { S: 0.59, M: 0.98, L: 1.65, XL: 2.83 } },
  };
  const roundWan = function (v) { return Math.round(v / 100) * 100; };
  CN.makeCost = function (tier, year, extra) {
    const b = BASE_COST_2000[tier] || BASE_COST_2000.nj;
    const k = CM.U.priceIndex(year || 2000, CN.costInflation, 2000);
    const scaleObj = function (o) { const r = {}; for (const key in o) r[key] = roundWan(o[key] * k); return r; };
    const st = {}; for (const lv in b.station) st[lv] = scaleObj(b.station[lv]);
    return Object.assign({}, CM.CFG.cost, {
      trackPerKm: scaleObj(b.trackPerKm),
      riverPerKm: scaleObj(b.riverPerKm),
      hillPerKm: roundWan(b.hillPerKm * k),
      protectedPerKm: roundWan(b.protectedPerKm * k),
      station: st,
      demolishPerCell: roundWan(b.demolishPerCell * k),
      inflation: CN.costInflation.map(function (p) { return p.slice(); }),
    }, extra || {});
  };
  CN.makeOps = function (tier, year, extra) {
    const b = BASE_OPS_2000[tier] || BASE_OPS_2000.nj;
    const k = CM.U.priceIndex(year || 2000, CN.opsInflation, 2000);
    const sd = {}; for (const sz in b.stationDaily) sd[sz] = +(b.stationDaily[sz] * k).toFixed(2);
    return Object.assign({}, CM.CFG.ops, {
      carKmCost: +(b.carKmCost * k).toFixed(5),
      stationDaily: sd,
      inflation: CN.opsInflation.map(function (p) { return p.slice(); }),
    }, extra || {});
  };
})(window.CM);
