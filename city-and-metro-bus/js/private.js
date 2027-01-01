'use strict';
// 私营铁路公司 2.0（v4.04）
// ---------------------------------------------------------------------------
// 独立法人主体 + 严格公私分账：
//   1) 支持多私企并存（最多 3 家，各有干线/郊区高架/加密接驳定位与回报率），支持 PPP 多方竞标；
//   2) 公私严格分账：私铁票款、站商与运营成本不再重复计入政府主账，政府只支付真实的 PPP 可用性付费、
//      私铁运营补贴（独立比例，可调 0%/35%/70%）与定向购车补贴；
//   3) 融资梯度：全款自建（可经政府规划审批） → VGF 自筹共担（35%–100% 造价，大幅降低月付） → 全额 PPP；
//   4) 财务闭环：持续亏损且现金跌破底线触发经营危机（可选择财政纾困降费 / 折价国有化 / 放任缩编），
//      健康私铁线路也支持随时溢价收购国有化与定向提频补贴。
(function (CM) {
  const U = CM.U;
  const P = CM.Private = {};

  P.REVIEW_MONTHS = 6;     // 每 6 个月评估一次
  P.SEED_YEARS = 0.45;     // 初始自有资金 ≈ 本级年度财政额度 × 0.45
  P.SEED_MIN = 20000;      // 万元
  P.SEED_MAX = 4000000;
  P.MAX_SELF = 12;         // 单家私企自建线路上限
  // v5.68 私铁国家政策补贴全部由国家资金（火星钱）拨付，不扣玩家公账财政一分钱：
  //   1) 公益客运周转补贴（封顶 ops * 25%，鼓励多拉客流）；
  //   2) 动态亏损托底补贴（按剩余缺口 × 公司动态补贴率发放，20%~75%，盈利年份下调、亏损年份上调）。
  P.PRIV_PKM_SUB = 0.28;    // 万元 / 万人公里 / 月（随 opsIndex 缩放）
  P.PRIV_RATE_INIT = 0.45;  // 基准补贴率（起步按剩余缺口的 45%）
  P.PRIV_RATE_MIN = 0.20;   // 盈利后逐年下调的下限
  P.PRIV_RATE_MAX = 0.75;   // 亏损后逐年上调的上限
  P.PRIV_RATE_STEP = 0.08;  // 每年调整一档
  P.SR_LOSS_RATE = 0.85;    // 国铁亏损补贴比例（保持 85% 不变）
  // 私铁独立融资贷款品种定义
  P.LOAN_DEF = {
    rail:    { name: '银团建设贷', termMonths: 120, graceMonths: 12, rate: 0.038 },
    tod:     { name: 'TOD 开发贷', termMonths: 96,  graceMonths: 12, rate: 0.042 },
    working: { name: '流动周转贷', termMonths: 36,  graceMonths: 0,  rate: 0.055 },
  };
  P.MAX_PRIVATE = 20;      // 单城最多私营交通公司数（默认；单图可在 data_*.js 中用 maxPrivate 覆盖）
  P.maxPrivate = function (g) {
    const D = CM.DATA;
    return (D && D.maxPrivate > 0) ? D.maxPrivate : P.MAX_PRIVATE;
  };
  P.PROP_TTL = 12;         // 提案未批复超过 12 个月自动撤回
  P.VGF_MIN_SHARE = 0.35;  // 兼容字段

  // 5 大公司定位画像：覆盖地铁、市域快线、有轨电车、骨干公交与加密接驳
  P.STYLES = [
    { id: 'trunk',  name: '干线地铁', short: '地铁', sys: 'metro', color: '#d4537e', irr: 0.052, icon: 'train', desc: '主攻高密度地铁骨干走廊，资本雄厚、长线运营' },
    { id: 'suburb', name: '市域快线', short: '快线', sys: 'metro', color: '#c46b1a', irr: 0.048, icon: 'route', desc: '擅长外围高架快线与跨区连接，造价低、竞标激进' },
    { id: 'tram',   name: '有轨电车', short: '电车', sys: 'tram',  color: '#1f8f82', irr: 0.046, icon: 'train', desc: '专营地面与专用道有轨电车，造价低、贴合中小城走廊' },
    { id: 'bus',    name: '骨干公交', short: '公交', sys: 'bus',   color: '#2e8b57', irr: 0.044, icon: 'bus',   desc: '主营公交专用道与社区接驳，投资极轻、核准即刻开线' },
    { id: 'feeder', name: '加密接驳', short: '接驳', sys: 'auto',  color: '#7f56d9', irr: 0.054, icon: 'route', desc: '聚焦中短程空白片区加密，按城市规模自动选用合适制式' },
  ];

  // 20 色高区分度私铁品牌色板（前 5 色与 STYLES 对应，后续覆盖蓝/红/青/紫/棕/橙/绿等独立色系）
  P.ORG_PALETTE = [
    '#d4537e', '#c46b1a', '#1f8f82', '#2e8b57', '#7f56d9',
    '#2563eb', '#dc2626', '#0891b2', '#9333ea', '#b45309',
    '#059669', '#e11d48', '#4f46e5', '#0284c7', '#65a30d',
    '#c026d3', '#ea580c', '#0d9488', '#854d0e', '#475569',
  ];
  function rgbDist(a, b) {
    const ma = /^#?([0-9a-f]{6})$/i.exec(a), mb = /^#?([0-9a-f]{6})$/i.exec(b);
    if (!ma || !mb) return 999;
    const va = parseInt(ma[1], 16), vb = parseInt(mb[1], 16);
    return Math.hypot(((va >> 16) & 255) - ((vb >> 16) & 255), ((va >> 8) & 255) - ((vb >> 8) & 255), (va & 255) - (vb & 255));
  }
  P.pickOrgColor = function (g, styleId, excludeOrgId) {
    const used = [];
    if (g && Array.isArray(g.companies)) {
      for (const c of g.companies) {
        if (!c || (excludeOrgId != null && c.id === excludeOrgId) || !c.color) continue;
        used.push(String(c.color).toLowerCase());
      }
    }
    const st = P.STYLES.find(function (x) { return x.id === styleId; });
    if (st && used.indexOf(st.color.toLowerCase()) < 0) return st.color;
    let best = null, bestDist = -1;
    for (const hex of P.ORG_PALETTE) {
      const h = hex.toLowerCase();
      if (used.indexOf(h) >= 0) continue;
      let md = 999;
      for (const u of used) md = Math.min(md, rgbDist(h, u));
      if (md > bestDist) { bestDist = md; best = h; }
    }
    if (best) return best;
    for (let k = 0; k < 32; k++) {
      const h = ((used.length + 1 + k) * 137.508) % 360;
      const s = 0.62, l = 0.46;
      const a = s * Math.min(l, 1 - l);
      const f = function (n) { const x = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)))).toString(16).padStart(2, '0'); };
      const cand = '#' + f(0) + f(8) + f(4);
      if (used.indexOf(cand) < 0) return cand;
    }
    return (st && st.color) || '#d4537e';
  };

  // 马鞍山、和县及其双城剧本的首家私营主体固定叫「宁马轨道交通」（现实投资主体）
  const MS_HX = { ms: 1, ms27: 1, ms30: 1, hx: 1, hx27: 1, mshx: 1, msnj: 1, msnj2027: 1 };
  const MS_EXTRA = ['雨山', '采石', '当涂', '花山', '博望', '秀山', '慈湖', '诗城', '太白', '佳山', '向山', '姑孰'];
  const HX_EXTRA = ['历阳', '和州', '乌江', '陋室', '香泉', '郑蒲', '西梁', '鸡笼', '功桥', '善厚', '石杨', '霸王'];
  // 全图 36 张地图本地字号（每张均配置 10~12 个地道地名/文化字号）
  // 双城地图私铁严格按两城各 5 个字号交替生成（合计 10 家，避免完全随机地名）
  const DUAL_LOCAL = {
    gf:   [['岭南', '珠江', '五羊', '白云', '越秀'], ['禅城', '南海', '顺德', '祖庙', '千灯']],
    mshx: [['雨山', '当涂', '采石', '博望', '花山'], ['和州', '历阳', '郑蒲', '乌江', '陋室']],
    msnj2027: [['雨山', '当涂', '采石', '慈湖', '花山'], ['金陵', '秦淮', '江宁', '钟山', '玄武']],
    msnj: [['雨山', '当涂', '采石', '慈湖', '花山'], ['金陵', '秦淮', '江宁', '钟山', '玄武']],
    wutl: [['鸠兹', '镜湖', '赭山', '弋江', '无为'], ['铜都', '铜官', '义安', '狮子山', '大通']],
  };
  const LOCAL = {
    bj: ['京华', '燕山', '西山', '通惠', '紫禁', '永定', '中轴', '皇城', '芦沟', '玉泉', '亦庄', '望京'],
    sh: ['申城', '黄浦', '吴淞', '沪西', '浦江', '张江', '虹桥', '徐汇', '静安', '杨浦', '陆家嘴', '外滩'],
    gz: ['岭南', '珠江', '五羊', '白云', '越秀', '天河', '荔湾', '海珠', '番禺', '黄埔', '花城', '南沙'],
    gf: ['广佛', '岭南', '珠江', '禅城', '南海', '顺德', '荔湾', '三山', '千灯', '陈村', '祖庙', '番禺'],
    gffs: ['佛山', '禅城', '南海', '顺德', '三水', '高明', '祖庙', '西樵', '大良', '桂城', '千灯', '北滘'],
    sz: ['鹏城', '深南', '南山', '梧桐', '福田', '罗湖', '前海', '宝安', '龙华', '蛇口', '大鹏', '莲花'],
    nj: ['金陵', '秦淮', '江宁', '钟山', '玄武', '建邺', '雨花', '鼓楼', '栖霞', '浦口', '新街口', '夫子庙'],
    njall: ['金陵', '秦淮', '江宁', '钟山', '六合', '溧水', '高淳', '玄武', '浦口', '建邺', '栖霞', '雨花'],
    ms: MS_EXTRA,
    ms27: MS_EXTRA,
    ms30: MS_EXTRA,
    hx: HX_EXTRA,
    hx27: HX_EXTRA,
    mshx: ['雨山', '和州', '当涂', '郑蒲', '花山', '历阳', '博望', '乌江', '采石', '香泉', '秀山', '慈湖'],
    msnj2027: ['金陵', '秦淮', '江宁', '当涂', '雨山', '采石', '慈湖', '花山', '博望', '秀山', '牛首', '板桥'],
    msnj: ['金陵', '秦淮', '江宁', '当涂', '雨山', '采石', '慈湖', '花山', '博望', '秀山', '牛首', '板桥'],
    hz: ['钱塘', '西湖', '之江', '运河', '武林', '钱江', '西溪', '良渚', '湘湖', '滨江', '余杭', '灵隐'],
    wh: ['江城', '汉阳', '楚天', '东湖', '武昌', '汉口', '黄鹤', '光谷', '晴川', '青山', '洪山', '琴台'],
    wu: ['鸠兹', '镜湖', '赭山', '弋江', '青弋', '鸠江', '湾沚', '繁昌', '南陵', '无为', '天门', '江城'],
    wu27: ['鸠兹', '镜湖', '赭山', '弋江', '青弋', '鸠江', '湾沚', '繁昌', '南陵', '无为', '天门', '江城'],
    wutl: ['芜铜', '鸠兹', '铜都', '镜湖', '铜官', '弋江', '义安', '繁昌', '狮子山', '南陵', '无为', '大通'],
    hk: ['香江', '九龙', '维港', '新界', '港岛', '尖沙咀', '铜锣湾', '旺角', '荃湾', '沙田', '观塘', '赤柱'],
    tp: ['淡水', '艋舺', '大稻埕', '信义', '西门', '北投', '士林', '松烟', '公馆', '内湖', '板桥', '新店'],
    cq: ['巴渝', '嘉陵', '两江', '山城', '渝中', '朝天门', '观音桥', '沙坪坝', '南岸', '解放碑', '洪崖', '歌乐'],
    tj: ['津门', '海河', '滨海', '沽上', '五大道', '南开', '河西', '北辰', '塘沽', '杨柳青', '小白楼', '意风'],
    tj2004: ['津门', '海河', '滨海', '沽上', '和平', '南开', '河东', '河北', '塘沽', '大港', '西青', '东丽'],
    cd: ['锦城', '蓉城', '天府', '岷江', '锦官', '青羊', '武侯', '成华', '高新', '宽窄', '望江', '浣花'],
    qd: ['琴岛', '胶州', '崂山', '浮山', '栈桥', '八大关', '市南', '市北', '黄岛', '李沧', '红岛', '奥帆'],
    xa: ['长安', '关中', '曲江', '渭水', '大唐', '雁塔', '未央', '碑林', '沣东', '终南', '高新', '灞桥'],
    su: ['姑苏', '吴中', '太湖', '金鸡', '平江', '山塘', '园区', '相城', '虎丘', '阳澄', '沧浪', '寒山'],
    nb: ['甬城', '三江', '东钱', '明州', '天一', '海曙', '鄞州', '镇海', '北仑', '江北', '月湖', '奉化'],
    tk: ['武藏野', '京滨', '东急', '小田急', '西武', '多摩川', '相模', '京王', '东武', '京成', '浅草', '新宿'],
    ny: ['曼哈顿', '布鲁克林', '哈德逊', '皇后', '布朗克斯', '苏荷', '翠贝卡', '长岛', '中央公园', '百老汇', '华尔街', '中城'],
    ny1900: ['曼哈顿', '布鲁克林', '哈德逊', '皇后', '百老汇', '五大道', '巴特里', '联合广场', '哈莱姆', '阿斯托利亚', '东河', '高架'],
    pa: ['塞纳', '蒙马特', '左岸', '圣日耳曼', '拉德芳斯', '巴士底', '玛黑', '奥赛', '香榭', '香槟', '里昂', '卢浮'],
    ld: ['泰晤士', '格林尼治', '伦敦城', '肯辛顿', '西敏', '金丝雀', '汉默史密斯', '萨瑟克', '威斯敏斯特', '皮卡迪利', '牛津街', '维多利亚'],
    mi: ['比斯坎', '珊瑚', '迈阿密', '椰林', '南海滩', '布里克尔', '温伍德', '小哈瓦那', '棕榈湾', '基比斯坎', '艾文图拉', '海湾'],
    sg: ['狮城', '海峡', '裕廊', '滨海湾', '乌节', '淡滨尼', '牛车水', '武吉士', '实龙岗', '榜鹅', '勿洛', '圣淘沙'],
    sg1980: ['狮城', '海峡', '裕廊', '牛车水', '乌节', '大巴窑', '宏茂桥', '红山', '芽笼', '女皇镇', '金文泰', '加冷'],
    jd: ['鄚氏', '明乡', '河仙', '堤岸', '穗城', '潮州', '琼府', '镇边', '嘉定', '大铺', '义安', '海通'],
    jd2000: ['鄚氏', '明乡', '河仙', '堤岸', '穗城', '潮州', '琼府', '镇边', '嘉定', '大铺', '义安', '海通'],
    sy: ['悉尼', '帕拉马塔', '港湾', '邦迪', '达令港', '岩石区', '萨里山', '曼利', '查茨伍德', '北岸', '蓝山', '环形'],
    tutorial: ['青湾', '凤凰山', '西关', '北站', '东区', '南岸', '科教', '江湾', '钟楼', '云栖', '碧海', '松林'],
  };
  const SUFFIX_BY_SYS = {
    bus: ['公交', '巴士', '客运'],
    tram: ['有轨电车', '轻轨', '电车'],
    metro: ['轨道交通', '铁道', '快轨'],
    auto: ['交通', '轨道交通', '快轨'],
  };
  const LOCAL_SFX = {
    tk: { bus: ['都营巴士', '巴士', '观光巴士'], tram: ['都电', '电铁', '路面电车'], metro: ['电铁', '铁道', '高速铁道'], auto: ['电铁', '交通', '铁道'] },
    tp: { bus: ['客运', '公车', '巴士'], tram: ['轻轨', '电车', '环状电车'], metro: ['捷运', '铁道', '快线'], auto: ['捷运', '交通', '客运'] },
    hk: { bus: ['巴士', '城巴', '专线'], tram: ['轻铁', '电车', '有轨电车'], metro: ['铁路', '港铁', '快线'], auto: ['铁路', '巴士', '交通'] },
    jd: { bus: ['巴士', '客运', '公交'], tram: ['电车', '轻铁', '有轨'], metro: ['铁道', '快轨', '轨道交通'], auto: ['铁道', '交通', '电铁'] },
    jd2000: { bus: ['巴士', '客运', '公交'], tram: ['电车', '轻铁', '有轨'], metro: ['铁道', '快轨', '轨道交通'], auto: ['铁道', '交通', '电铁'] },
  };

  P.mapId = function (g) {
    return (g && g.mapId) || CM.mapId || '';
  };

  P.styleOf = function (c) {
    const id = (c && c.style) || 'trunk';
    return P.STYLES.find(function (x) { return x.id === id; }) || P.STYLES[0];
  };

  P.centralBoost = function (g) {
    return (CM.AIRoute && CM.AIRoute.isSmallCity && CM.AIRoute.isSmallCity(g)) ? 1.6 : 1.0;
  };
  P.centralMatchRate = function (g) {
    return (CM.AIRoute && CM.AIRoute.isSmallCity && CM.AIRoute.isSmallCity(g)) ? 0.40 : 0.25;
  };
  P.buildMonthsFor = function () {
    return 0;
  };

  // 私营主体的名字：宁马系地图首家固定，第 2~10 家按本地地名与经营制式生成且避免重名
  P.nameFor = function (g, seq, sys) {
    const id = P.mapId(g);
    const nSeq = Math.abs(seq | 0);
    if (MS_HX[id] && nSeq === 0) return '宁马轨道交通';
    const sysKey = sys || 'metro';
    const sfx = (LOCAL_SFX[id] && LOCAL_SFX[id][sysKey]) || SUFFIX_BY_SYS[sysKey] || SUFFIX_BY_SYS.metro;
    const used = new Set((g && g.companies || []).map(function (x) { return x.name; }));
    const dual = DUAL_LOCAL[id];
    if (dual) {
      const side = nSeq % 2;
      const sidePool = dual[side];
      const slot = Math.floor(nSeq / 2);
      for (let sOff = 0; sOff < sfx.length; sOff++) {
        for (let pOff = 0; pOff < sidePool.length; pOff++) {
          const base = sidePool[(slot + pOff) % sidePool.length];
          const cand = base + sfx[(nSeq + sOff + pOff) % sfx.length];
          if (!used.has(cand)) return cand;
        }
      }
      return sidePool[slot % sidePool.length] + sfx[nSeq % sfx.length] + (nSeq + 1);
    }
    const pool = (LOCAL[id] || []).slice();
    const m = CM.MAPS && CM.MAPS[id];
    const regs = m && m.data && m.data.regions;
    if (regs) for (const r of regs) {
      if (!r || r.passOnly || r.foreign || r.mapBackground) continue;
      const n = String(r.name || '').replace(/(新区|区|县|市|镇|街道|乡)$/, '');
      if (n.length >= 2 && n.length <= 4 && pool.indexOf(n) < 0) pool.push(n);
    }
    if (!pool.length) { const nm = (m && m.name) || '城市'; pool.push(nm.slice(0, 2)); }
    for (let sOff = 0; sOff < sfx.length; sOff++) {
      for (let pOff = 0; pOff < pool.length; pOff++) {
        const idx = (nSeq + pOff) % pool.length;
        const cand = pool[idx] + sfx[(nSeq + sOff + pOff) % sfx.length];
        if (!used.has(cand)) return cand;
      }
    }
    return pool[nSeq % pool.length] + sfx[nSeq % sfx.length] + (nSeq + 1);
  };

  P.enabled = function (g) {
    if (!g || !g.econ || g.tutorial || g.preview) return false;
    if (P.mapId(g) === 'tutorial') return false;
    return !!(CM.Companies && CM.AIRoute && CM.PPP);
  };

  P.ensure = function (g) {
    if (!g) return null;
    if (!g.priv || typeof g.priv !== 'object') g.priv = {};
    if (g.priv.base == null) g.priv.base = (typeof g.ym === 'function' ? g.ym() : 0);
    if (g.priv.seq == null) g.priv.seq = 0;
    if (g.priv.centralTotal == null) g.priv.centralTotal = 0;
    if (g.priv.autoPropose == null) g.priv.autoPropose = false;
    return g.priv;
  };

  // 初始自有资金：按本级年度财政额度折算（第 2/3 家规模略小，形成梯队）
  P.seed = function (g, rank) {
    const E = g && g.econ;
    if (!E || !E.grantFor || !g.clock) return P.SEED_MIN;
    const year = E.grantFor(g.clock.y, g.clock.m) * 12;
    const scale = rank ? Math.max(0.55, 1 - rank * 0.2) : 1;
    return U.clamp(year * P.SEED_YEARS * scale, P.SEED_MIN, P.SEED_MAX);
  };

  // 全部私营铁路公司列表
  P.orgs = function (g) {
    if (!g || !Array.isArray(g.companies)) return [];
    return g.companies.filter(function (x) { return x && x.kind === 'private'; });
  };

  // 首家私营公司（不存在时自动创建，兼容旧调用）
  P.org = function (g) {
    const R = CM.Companies;
    if (!R) return null;
    R.ensure(g);
    let c = (g.companies || []).find(function (x) { return x.kind === 'private'; });
    if (c) {
      if (!c.fin) c.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 };
      if (!c.style) c.style = 'trunk';
      return c;
    }
    const s = P.ensure(g);
    const nm = P.nameFor(g, s.seq);
    const legacy = (g.companies || []).find(function (x) { return !x.kind && x.name === nm; });
    if (legacy) {
      legacy.kind = 'private';
      legacy.style = 'trunk';
      legacy.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 };
      return legacy;
    }
    return P.addPrivate(g, 'trunk', true);
  };

  // 新增一家私营交通公司（最多 MAX_PRIVATE 家，带定位画像与独立资本金）
  P.addPrivate = function (g, styleId, quiet) {
    const R = CM.Companies;
    if (!R || !P.enabled(g)) return null;
    R.ensure(g);
    const cur = P.orgs(g);
    if (cur.length >= P.maxPrivate(g)) return null;
    const s = P.ensure(g);
    const small = CM.AIRoute && CM.AIRoute.isSmallCity && CM.AIRoute.isSmallCity(g);
    const order = small
      ? ['tram', 'feeder', 'trunk', 'tram', 'feeder', 'suburb', 'tram', 'feeder']
      : ['trunk', 'tram', 'feeder', 'suburb', 'tram', 'feeder', 'tram', 'suburb'];
    const pickStyle = styleId || order[cur.length % order.length];
    const st = P.STYLES.find(function (x) { return x.id === pickStyle; }) || P.STYLES[cur.length % P.STYLES.length];
    const nm = P.nameFor(g, s.seq, st.sys);
    const id = R.add(g, nm);
    if (id < 0) return null;
    const c = R.get(g, id);
    c.kind = 'private';
    c.style = st.id;
    c.color = P.pickOrgColor(g, st.id, c.id);
    c.fin = { cash: P.seed(g, cur.length), built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, centralRate: P.PRIV_RATE_INIT, yrNet: 0, yrMonths: 0 };
    s.seq++;
    if (g.logEvent && !quiet) g.logEvent({
      tag: '经营', title: '新私营交通公司进驻',
      desc: c.name + '（' + st.name + '）成立，注册资本 ' + U.fmtMoney(c.fin.cash) + '，可参与全款自建、股权投资及招标竞标。',
    }); else if (g.logEvent && cur.length === 0) g.logEvent({
      tag: '经营', title: '私营交通公司成立',
      desc: c.name + '（' + st.name + '）成立，注册资本 ' + U.fmtMoney(c.fin.cash) + '；享有中央财政交通专项支援，支持自建、股权投资、单次拨款与 PPP。',
    });
    return c;
  };

  P.stateRails = function (g) {
    if (!g || !Array.isArray(g.companies)) return [];
    return g.companies.filter(function (x) { return x && x.kind === 'state_rail'; });
  };
  P.allManaged = function (g) {
    if (!g || !Array.isArray(g.companies)) return [];
    return g.companies.filter(function (x) { return x && (x.kind === 'private' || x.kind === 'state_rail'); });
  };
  P.isPrivate = function (g, id) {
    const c = g && g.companies && g.companies.find(function (x) { return x.id === id; });
    return !!(c && (c.kind === 'private' || c.kind === 'state_rail'));
  };

  P.hasPrivateLines = function (g) {
    if (!g || !g.net || !g.net.lines) return false;
    for (const lid in g.net.lines) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      if (P.isPrivate(g, L.coId != null ? L.coId : 0)) return true;
    }
    return false;
  };

  // ---------------- 月度：严格分账记账 + 补贴实付 + 自主维保 + 危机检测 ----------------
  P.settle = function (g, c) {
    const fin = c.fin || (c.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 });
    const pnl = (CM.Clearing && CM.Clearing.pnl) ? CM.Clearing.pnl(g) : null;
    const p = pnl && pnl[c.id];
    const fare = p ? (p.fare || 0) : 0;
    const devInc = (CM.UrbanGrowth && CM.UrbanGrowth.privPropertyIncome) ? CM.UrbanGrowth.privPropertyIncome(g, c.id, { readonly: false }) : 0;
    const todCom = p ? (p.commerce || 0) : 0;
    const commerce = todCom + devInc;
    const sub = p ? (p.sub || 0) : 0;
    const ops = p ? (p.cost || 0) : 0;
    const R = CM.Companies;
    const eq = (R && R.ensureEquity) ? R.ensureEquity(c) : (c.equity || (c.equity = { govPct: 0, invested: 0, divTotal: 0, l2Unlocked: false, l1Boost: 0 }));
    const govPct = eq.govPct || 0;
    const isSR = c.kind === 'state_rail';

    // 私铁所有运营补贴全部改为国家资金（火星钱）直补，不再从玩家公账扣除一分钱；
    // 仅国铁 L1 玩家主动选择的公交化加密费从公账支出。
    const E = g && g.econ;
    const localSub = 0;

    // 国铁 L1 公交化加密月费（按持股比例享折扣，独立记入 railOut，按公司线路所在城市分账）
    const coW = (CM.Guangfo && CM.Guangfo.companyWeights) ? CM.Guangfo.companyWeights(g, c.id) : null;
    let railCoop = 0;
    if (isSR && eq.l1Boost > 0) {
      const fee = P.stateRailBoostFee(g, c.id, eq.l1Boost);
      if (fee > 0) {
        if (E && !E.isFree() && E.canAffordBuild(fee)) {
          E.spend('railOut', fee, coW);
          E.log('railOut', -fee, 'gen', '国铁公交化加密合作费：' + c.name, { y: g.clock.y, m: g.clock.m, d: 1 });
          railCoop = fee;
        } else if (!E || E.isFree()) {
          railCoop = fee;
        }
      }
    }

    // 本月实际收到的 PPP 可用性付费（已在 CM.PPP.monthly 扣除超额分成与拥挤考核）
    let ap = 0;
    if (fin._apPaid != null) {
      ap = fin._apPaid;
      fin._apPaid = null;
    } else {
      const s = CM.PPP && CM.PPP.ensure(g);
      if (s) for (const k of s.contracts) {
        if (k.orgId === c.id && k.state === 'run' && k.funded !== 'self') ap += (k.apM || 0);
      }
    }
    const net = fare + commerce + localSub + ap + railCoop - ops;
    fin.cash = (fin.cash || 0) + net;

    // 国家政策补贴（火星钱直补，不动玩家财政一分钱；不计入收购估值，但计入持股分红！）
    let lineN = 0;
    for (const lid in (g && g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (L && !L.rail && (L.owner === c.id || (R && R.lineCo(L) === c.id))) lineN++;
    }
    let centralPay = 0;
    if (isSR) {
      const ci = (CM.Metro && CM.Metro.costIndex) ? CM.Metro.costIndex(g.clock ? g.clock.y : 2027) : 1;
      const baseRail = Math.round(900 * ci * Math.min(8, Math.max(1, lineN)));
      const lossSupport = net < 0 ? Math.round((-net) * P.SR_LOSS_RATE) : 0;
      centralPay = baseRail + lossSupport;
      const target = Math.max(0, Math.round(ops * 0.02));
      const shortfall = target - (net + centralPay);
      if (shortfall > 0) centralPay += Math.round(shortfall);
      if (centralPay > 0) {
        fin.cash += centralPay;
        fin.centralTotal = (fin.centralTotal || 0) + centralPay;
        const ps = P.ensure(g);
        ps.centralTotal = (ps.centralTotal || 0) + centralPay;
      }
    } else {
      // v5.68 国家资金（火星钱）二段式直补：公益周转补贴（封顶 ops * 25%）+ 动态亏损托底（20%~75%）
      const oi = (g.econ && g.econ.opsIndex) ? g.econ.opsIndex(g.clock ? g.clock.y : 2020) : 1;
      const pkmM = ((p ? (p.pkm || 0) : 0) / 10000) * 30.4;
      const pkmSub = Math.min(Math.round(ops * 0.25), Math.round(pkmM * P.PRIV_PKM_SUB * oi));
      const remGap = Math.max(0, -net - pkmSub);
      const rate = fin.centralRate == null ? P.PRIV_RATE_INIT : fin.centralRate;
      const lossSub = Math.round(remGap * rate);
      centralPay = pkmSub + lossSub;
      fin.pkmSub = pkmSub;
      fin.lossSub = lossSub;
      if (centralPay > 0) {
        fin.cash += centralPay;
        fin.centralTotal = (fin.centralTotal || 0) + centralPay;
        const ps = P.ensure(g);
        ps.centralTotal = (ps.centralTotal || 0) + centralPay;
      }
    }
    fin.centralMonth = centralPay;
    // 维护滚动未消耗补贴池：收到补贴入池，随月度支出逐步消耗，避免估值用历史累计补贴把健康公司现金永远扣成 0
    const prevRes = fin.subsidyReserve != null ? Math.max(0, fin.subsidyReserve) : 0;
    fin.subsidyReserve = Math.min(Math.max(0, fin.cash || 0), Math.round(prevRes * 0.88 + centralPay));
    fin.railCoop = railCoop;
    fin.ym = typeof g.ym === 'function' ? g.ym() : null;
    fin.fare = fare; fin.fareMul = (p && p.fareMul) || 1; fin.commerce = commerce; fin.todCom = todCom; fin.devIncome = devInc; fin.sub = 0; fin.ops = ops; fin.ap = ap; fin.net = net;

    // 私铁独立贷款月度还本付息、应急周转授信与盈利自动去杠杆
    let debtSvc = { interest: 0, principal: 0, totalDebt: 0 };
    if (!isSR) {
      debtSvc = P.serviceLoans(g, c);
    }

    // 股权分红：账面可分配净利润包含国家政策补贴与下属子公司向上分红，扣除贷款利息；
    // 单线 REITs 项目公司执行 90% 强制业绩派息（govPct% 归公营 divIn，其余派给公募投资人，不从政府扣固定息）
    const divInM = fin.divRecvMonth || 0;
    const bookNet = net + centralPay + divInM - (debtSvc.interest || 0);
    const polDef = (CM.Capital && CM.Capital.DIV_POLICIES && eq.divPolicy) ? CM.Capital.DIV_POLICIES[eq.divPolicy] : null;
    const divRatio = c.isReitSpv ? 0.90 : ((govPct >= 51 && polDef) ? polDef.pct : 1.0);
    let divPaid = 0, divHolderPaid = 0, pubDivPaid = 0;
    if (bookNet > 0.01 && fin.cash > 0.01) {
      if (govPct > 0) {
        divPaid = Math.min(fin.cash, bookNet * divRatio * (govPct / 100));
        if (divPaid > 0.01) {
          fin.cash -= divPaid;
          eq.divTotal = (eq.divTotal || 0) + divPaid;
          if (E && !E.isFree()) {
            E.income('divIn', divPaid, coW);
            E.log('divIn', divPaid, 'gen', (c.isReitSpv ? 'REITs 分红：' : '股权分红：') + c.name + '（自持 ' + govPct + '%）', { y: g.clock.y, m: g.clock.m, d: 1 });
          }
        }
      }
      if (c.isReitSpv && govPct < 100 && fin.cash > 0.01) {
        const publicPct = Math.max(0, 100 - govPct);
        pubDivPaid = Math.min(fin.cash, bookNet * divRatio * (publicPct / 100));
        if (pubDivPaid > 0.01) fin.cash -= pubDivPaid;
      }
      if (Array.isArray(eq.holders) && eq.holders.length && fin.cash > 0.01) {
        for (const h of eq.holders) {
          if (!h || !(h.pct > 0) || h.coId === c.id) continue;
          const parent = R && R.get ? R.get(g, h.coId) : null;
          if (!parent || (parent.kind !== 'private' && parent.kind !== 'state_rail')) continue;
          const part = Math.min(fin.cash, bookNet * (h.pct / 100));
          if (part <= 0.01) continue;
          fin.cash -= part;
          divHolderPaid += part;
          parent.fin = parent.fin || { cash: 0, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, divRecv: 0, divRecvMonth: 0 };
          parent.fin.cash = (parent.fin.cash || 0) + part;
          parent.fin.divRecv = (parent.fin.divRecv || 0) + part;
          parent.fin.divRecvMonth = (parent.fin.divRecvMonth || 0) + part;
        }
      }
    }
    fin.divPaid = divPaid;
    fin.divHolderPaid = divHolderPaid;
    fin.publicDivPaid = pubDivPaid;
    fin.bookNet = bookNet;

    // v5.62 年度补贴率自动调节（私铁）：每满 12 个月按累计补贴后盈亏调一档。
    //   上一年亏损 → 国家补贴率 +8%（避免长期亏损）；上一年盈利 → −8%（国家不多补）；
    //   夹在 [25%, 80%]，所以私铁会在「自己亏一点」和「略有盈余」之间来回摆动。
    if (!isSR) {
      fin.yrNet = (fin.yrNet || 0) + bookNet;
      fin.yrMonths = (fin.yrMonths || 0) + 1;
      if (fin.yrMonths >= 12) {
        const r0 = fin.centralRate == null ? P.PRIV_RATE_INIT : fin.centralRate;
        let r1 = r0;
        if (fin.yrNet < -0.01) r1 = Math.min(P.PRIV_RATE_MAX, Math.round((r0 + P.PRIV_RATE_STEP) * 1000) / 1000);
        else if (fin.yrNet > 0.01) r1 = Math.max(P.PRIV_RATE_MIN, Math.round((r0 - P.PRIV_RATE_STEP) * 1000) / 1000);
        if (r1 !== r0) {
          fin.centralRate = r1;
          fin.rateHist = fin.rateHist || [];
          fin.rateHist.push({ y: g.clock.y, m: g.clock.m, from: r0, to: r1, yrNet: Math.round(fin.yrNet) });
          if (fin.rateHist.length > 24) fin.rateHist.shift();
          if (g.logEvent) g.logEvent({
            tag: '经营', title: c.name + ' 国家补贴率调整',
            desc: '上一年度补贴后' + (fin.yrNet < 0 ? '亏损 ' + U.fmtMoney(-fin.yrNet) : '盈利 ' + U.fmtMoney(fin.yrNet)) +
              '，国家运营补贴率由 ' + Math.round(r0 * 100) + '% 调至 ' + Math.round(r1 * 100) + '%（下一年度按月按运营缺口计提）。',
          });
        } else if (fin.centralRate == null) {
          fin.centralRate = r1;
        }
        fin.yrNet = 0; fin.yrMonths = 0;
      }
    }

    // 亏损计数与财务危机判定（有授信余额时不轻易判破产；仅现金为负且授信耗尽/极高杠杆并连续亏损才触发危机）
    if (isSR) {
      fin.distress = false;
      fin.lossStreak = 0;
    } else {
      const lim = P.creditLimit(g, c);
      const room = P.creditRoom(g, c);
      const lev = lim > 0 ? (fin.debtTotal || 0) / lim : 0;
      if (fin.cash < 0 && bookNet < -1) fin.lossStreak = (fin.lossStreak || 0) + 1;
      else if (fin.cash >= 0 && bookNet >= 0) fin.lossStreak = 0;
      const floor = -Math.max(20000, P.seed(g, 0) * 0.30);
      const wasDistress = !!fin.distress;
      const exhausted = room < 1000 || lev >= 0.95;
      if ((fin.cash < floor && exhausted) || (fin.cash < 0 && exhausted && (fin.lossStreak || 0) >= 12) || (fin.loanOverdueMonths || 0) >= 6) {
        fin.distress = true;
        if (!wasDistress && g.logEvent) g.logEvent({
          tag: '经营', title: '私营铁道陷入财务危机：' + c.name,
          desc: c.name + ' 资金跌至 ' + U.fmtMoney(fin.cash) + ((fin.loanOverdueMonths || 0) >= 6 ? (' 且贷款逾期已满 ' + fin.loanOverdueMonths + ' 个月') : ' 且授信耗尽') + '，已暂停扩张。可在「公司运营」面板按 5.5 折估值折价注资增股纾困。',
        });
      } else if (fin.cash >= 0 && lev < 0.85 && (fin.loanOverdue || 0) <= 0.5) {
        fin.distress = false;
      }
    }

    // 自主车队维保：资金充裕且拥挤时自动用自有资金增购列车
    if (CM.Fleet && CM.Fleet.maintainPrivate) {
      const fm = CM.Fleet.maintainPrivate(g, c);
      if (fm && fm.bought > 0 && g.logEvent) g.logEvent({
        tag: '运营', title: c.name + ' 自主增购列车',
        desc: c.name + ' 动用自有资金 ' + U.fmtMoney(fm.cost) + ' 为高负荷线路增配 ' + fm.bought + ' 列列车。',
      });
    }
    return net;
  };

  // ---------------- 每月推进：结算全私企 + 自然引入竞争对手 + 定期评估 ----------------
  P.monthly = function (g) {
    if (!P.enabled(g)) return;
    const s = P.ensure(g);
    P.org(g);   // 确保至少有 1 家私铁
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const small = CM.AIRoute && CM.AIRoute.isSmallCity && CM.AIRoute.isSmallCity(g);
    // 开局半年自动引入第 2 家（优先有轨电车/城郊线），满一年半引入第 3 家（干线/有轨电车），优先铺设非巴士线路
    if (P.orgs(g).length < 2 && ym - s.base >= 6) {
      P.addPrivate(g, small ? 'tram' : 'suburb');
    } else if (P.orgs(g).length < 3 && ym - s.base >= 18) {
      P.addPrivate(g, small ? 'trunk' : 'tram');
    }
    const list = P.orgs(g);
    const managed = P.allManaged(g);
    // 每月初清零当月收到的子公司分红，避免变成历史累计值
    for (const c of managed) if (c && c.fin) c.fin.divRecvMonth = 0;
    // 拓扑排序：先结算被持股子公司，再结算母公司，保证分红当月即可向上传导
    const order = [], visited = new Set(), visiting = new Set();
    const byId = new Map(managed.map(function (c) { return [c.id, c]; }));
    const visit = function (c) {
      if (!c || visited.has(c.id) || visiting.has(c.id)) return;
      visiting.add(c.id);
      const R = CM.Companies;
      const subs = (R && R.subsOf) ? R.subsOf(g, c.id) : [];
      for (const sb of subs) if (byId.has(sb.coId)) visit(byId.get(sb.coId));
      visiting.delete(c.id);
      visited.add(c.id);
      order.push(c);
    };
    for (const c of managed) visit(c);
    for (const c of order) P.settle(g, c);
    if (CM.PPP && CM.PPP.expire) CM.PPP.expire(g, ym);
    if (!s.autoPropose) return;
    if (ym <= s.base) return;
    if ((ym - s.base) % P.REVIEW_MONTHS !== 0) return;
    // 轮流由各家非危机私铁评估投资机会（同一月最多产生 1 份新提案，避免弹窗刷屏）
    const turn = Math.floor((ym - s.base) / P.REVIEW_MONTHS);
    for (let k = 0; k < list.length; k++) {
      const c = list[(turn + k) % list.length];
      if (!c || c.isReitSpv || (c.fin && c.fin.distress)) continue;
      const r = P.review(g, c, ym);
      if (r && r.ok) break;
    }
  };

  // ---------------- 投资决策：全款自建 / 股权投资 / 单次拨款 / 轻量化 PPP ----------------
  P.review = function (g, c, ym) {
    const s = CM.PPP && CM.PPP.ensure(g);
    if (!s || !c) return null;
    if (c.fin && c.fin.distress) {
      P.note(g, c, ym, '处于财务危机中，暂停新线投资。');
      return null;
    }
    if (s.props.some(function (p) { return p.orgId === c.id; })) return null;
    const A = CM.AIRoute;
    if (!A || !A.choose) return null;
    const st = P.styleOf(c);
    const lossStreak = (c.fin && c.fin.lossStreak) || 0;
    let pick = A.choose(g, c.id, { tryN: 8, style: st.id, sys: st.sys === 'auto' ? undefined : st.sys });
    // 若主营地铁连续亏损，或主制式未能找到达标走廊，优先尝试有轨电车等非巴士线路；只有非巴士都不可行时才最后退回公交
    if ((lossStreak >= 2 && st.sys === 'metro') || !pick || !pick.ok) {
      const altTram = (st.sys !== 'tram') ? A.choose(g, c.id, { tryN: 8, style: 'tram', sys: 'tram' }) : null;
      if (altTram && altTram.ok) {
        pick = altTram;
      } else {
        const altBus = (st.sys !== 'bus') ? A.choose(g, c.id, { tryN: 8, style: 'bus', sys: 'bus' }) : null;
        if (altBus && altBus.ok && (!pick || !pick.ok)) pick = altBus;
        else if (!pick) pick = altTram || altBus;
      }
    }
    if (!pick || !pick.ok) {
      P.note(g, c, ym, '本次未发现达标走廊（密度、覆盖或区域开放限制），半年后再看。');
      return null;
    }
    const capex = pick.est.cost || 0;
    const centralGrant = Math.round(capex * P.centralMatchRate(g));
    const needCash = Math.max(0, capex - centralGrant);
    const cash = c.fin ? (c.fin.cash || 0) : 0;
    const selfCount = P.selfLines(g, c) + P.selfBuilding(g, c);

    // 1) 自有资金（含中央配套后）充足且未超自建上限：走自建（受「规划审批」开关控制）
    if (cash >= needCash && selfCount < P.MAX_SELF) {
      const needApproval = !!(g.coRule && g.coRule.selfApproval);
      if (needApproval && CM.PPP && CM.PPP.proposeSelf) {
        const r = CM.PPP.proposeSelf(g, c.id, pick);
        if (r && r.ok) {
          P.note(g, c, ym, '资金充足（' + U.fmtMoney(cash) + '，含中央配套 ' + U.fmtMoney(centralGrant) + '），已提交 ' + pick.route.km.toFixed(1) + ' km 规划许可申请。');
          return r;
        }
      }
      return P.startSelf(g, c, pick, ym);
    }

    // 2) 自有资金不足：发起合作招标（默认一次性股权投资，玩家可一键切换单次拨款或 PPP）
    P.note(g, c, ym, '自有资金 ' + U.fmtMoney(cash) + ' 不足全款，已发起合作意向（支持股权投资 / 单次拨款 / PPP）。');
    const r = CM.PPP.propose(g, c.id, pick, { irr: st.irr, kind: 'equity' });
    if (!r.ok && r.why) P.note(g, c, ym, (c.fin.lastNote || '') + '（' + r.why + '）');
    return r;
  };

  // 自有资金自建的已通车线路（严格排除活跃 PPP/VGF 合同线路，消除双重计数）
  P.selfLines = function (g, c) {
    const s = g && g.ppp;
    const pppLineIds = new Set();
    if (s && Array.isArray(s.contracts)) {
      for (const k of s.contracts) {
        if (k.orgId === c.id && k.funded !== 'self' && k.lineId != null && k.state !== 'ended') pppLineIds.add(k.lineId);
      }
    }
    let n = 0;
    for (const lid in (g.net && g.net.lines)) {
      const L = g.net.lines[lid];
      if (L && !L.rail && L.owner === c.id && !pppLineIds.has(lid) && L.funded !== 'ppp' && L.funded !== 'vgf') n++;
    }
    return n;
  };

  // 在建中的自建合同数（只计 state === 'build'，不重复计入已通车合同）
  P.selfBuilding = function (g, c) {
    const s = g && g.ppp;
    if (!s || !Array.isArray(s.contracts)) return 0;
    return s.contracts.filter(function (k) { return k.orgId === c.id && k.funded === 'self' && k.state === 'build'; }).length;
  };

  // 自建开工（自建不锁政府招标冷静期 s.cdUntil；支持核准后立即或半年落地）
  P.startSelf = function (g, c, pick, ym) {
    const s = CM.PPP.ensure(g);
    const ps = P.ensure(g);
    const route = pick.route, est = pick.est;
    const capex = est.cost || 0;
    const centralGrant = Math.round(capex * P.centralMatchRate(g));
    const selfPay = Math.max(0, capex - centralGrant);
    const km = route.km || 0;
    const sys = route.sys || 'metro';
    const months = P.buildMonthsFor(g, sys, km);
    c.fin.cash = (c.fin.cash || 0) - selfPay;
    c.fin.centralTotal = (c.fin.centralTotal || 0) + centralGrant;
    ps.centralTotal = (ps.centralTotal || 0) + centralGrant;
    const key = 's' + (s.nextId++);
    const ct = {
      id: key, title: c.name + ' · ' + km.toFixed(1) + ' km', orgId: c.id,
      apM: 0, ask: 0, years: 0, funded: 'self', sys: sys,
      route: { pts: route.pts, stations: route.stations, km: km, sys: sys, grade: route.grade, type: route.type || 'underground', size: route.size || 'M' },
      km: km, equity: capex, centralGrant: centralGrant, start: ym, buildMonths: months, state: 'build', lineId: null, paid: 0,
    };
    s.contracts.push(ct);
    c.fin.built = (c.fin.built || 0) + 1;
    const sysName = sys === 'bus' ? '公共汽车' : (sys === 'tram' ? '有轨电车' : ((CM.CFG && CM.CFG.metro && CM.CFG.metro.typeName && CM.CFG.metro.typeName[route.type || 'underground']) || '地下地铁'));
    if (months === 0 && CM.PPP && CM.PPP.finish) {
      if (CM.PPP.finish(g, ct)) {
        ct.state = 'run';
        if (typeof g.refreshOperations === 'function') g.refreshOperations();
      }
    }
    P.note(g, c, ym, '自筹 ' + U.fmtMoney(selfPay) + '（中央配套 ' + U.fmtMoney(centralGrant) + '）建设 ' + km.toFixed(1) + ' km（' + sysName + '），' + (months === 0 ? '已立即通车。' : (months + ' 个月后通车。')));
    if (g.logEvent) g.logEvent({
      tag: '建设', title: months === 0 ? '私营交通自建立即通车' : '私营交通自建开工',
      desc: c.name + ' 自筹 ' + U.fmtMoney(selfPay) + ' + 中央配套 ' + U.fmtMoney(centralGrant) + ' 建设 ' + km.toFixed(1) + ' km（' + sysName + '，' + route.stations.length + ' 站），' + (months === 0 ? '已立刻建成通车。' : ('工期 ' + months + ' 个月。')),
    });
    return { ok: true, self: true, instant: months === 0, contract: ct };
  };

  // ---------------- 统一股权投资、纯商业估值与国铁 L1/L2 协作 ----------------
  // 单线纯商业资产估值（万元，严格剔除中央基建补贴 centralGrant）
  P.buyoutValue = function (g, lid) {
    const L = g && g.net && g.net.lines && g.net.lines[lid];
    if (!L || !P.isPrivate(g, L.owner != null ? L.owner : (L.coId || 0))) return 0;
    const s = g.ppp;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const ct = s && s.contracts && s.contracts.find(function (k) { return k.lineId === lid && k.state !== 'ended'; });
    const owner = CM.Companies && CM.Companies.get(g, L.owner != null ? L.owner : L.coId);
    const distressMul = (owner && owner.kind === 'private' && owner.fin && owner.fin.distress) ? 0.55 : 1.0;
    let val = 0;
    if (ct && ct.funded !== 'self' && ct.apM > 0) {
      const remY = Math.max(1, ((ct.years || 25) * 12 - Math.max(0, ym - ct.start - (ct.buildMonths || 0))) / 12);
      const pv = CM.AIRoute && CM.AIRoute.pvFactor ? CM.AIRoute.pvFactor(0.05, remY) : remY * 0.7;
      val = ct.apM * 12 * pv * 0.82;
    } else {
      const eq = Math.max(0, ((ct && ct.equity) || 0) - ((ct && ct.centralGrant) || 0));
      let km = (ct && ct.km) || 0;
      if (!km && g.compiled && g.compiled.routes) {
        for (const rt of g.compiled.routes) if (rt.lineId === lid) { km = (rt.lenM || 0) / 1000; break; }
      }
      const ci = (CM.Metro && CM.Metro.costIndex) ? CM.Metro.costIndex(g.clock ? g.clock.y : 2027) : 1;
      const base = eq > 0 ? eq : Math.max(12000, km * 28000 * ci);
      val = base * 0.65;
    }
    return Math.max(5000, Math.round(val * distressMul));
  };

  // 公司纯商业估值（严格剔除一切国家政策补贴：centralTotal / subTotal / centralGrant / sub / centralMonth）
  P.companyValue = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) {
      return { total: 0, lineVal: 0, commercialCash: 0, commercialEarningVal: 0, excludedSubsidy: 0, distressMul: 1 };
    }
    const fin = c.fin || {};
    let lineVal = 0;
    const savedDistress = fin.distress;
    for (const lid in (g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : R.lineCo(L);
      if (ow !== orgId) continue;
      fin.distress = false;
      lineVal += P.buyoutValue(g, lid);
    }
    fin.distress = savedDistress;
    // 仅扣除账面尚未消耗的补贴储备（不再用历史累计补贴把健康公司现金永远压成 0）
    const excludedSubsidy = Math.min(
      Math.max(0, fin.cash || 0),
      Math.max(0, fin.subsidyReserve != null ? fin.subsidyReserve : Math.round((fin.centralMonth || 0) * 6))
    );
    const commercialCash = Math.max(0, (fin.cash || 0) - excludedSubsidy);
    const commercialNet = Math.max(0, (fin.fare || 0) + (fin.commerce || 0) + (fin.ap || 0) - (fin.ops || 0));
    const commercialEarningVal = Math.round(commercialNet * 12 * 3.5);
    const debtTotal = P.debtTotal ? P.debtTotal(c) : 0;
    const distressMul = (c.kind === 'private' && fin.distress) ? 0.55 : 1.0;
    const gross = lineVal + commercialCash + commercialEarningVal;
    const total = Math.max(15000, Math.round(Math.max(lineVal * 0.35, gross - debtTotal) * distressMul));
    return {
      total: total,
      lineVal: Math.round(lineVal),
      commercialCash: Math.round(commercialCash),
      commercialEarningVal: commercialEarningVal,
      debtTotal: Math.round(debtTotal),
      excludedSubsidy: Math.round(excludedSubsidy),
      distressMul: distressMul,
    };
  };

  // ---------------- 私铁独立融资借债系统（银团建设贷 / TOD 开发贷 / 流动周转贷） ----------------
  P.ensureLoans = function (c) {
    if (!c) return [];
    const fin = c.fin || (c.fin = { cash: 0, built: 0, lossStreak: 0 });
    if (!Array.isArray(fin.loans)) fin.loans = [];
    if (!fin.loanSeq) fin.loanSeq = 1;
    // v5.69 旧档迁移：补齐旧贷款缺少的期限/利率/宽限/编号字段（不改变原有余额与还款进度）
    for (const l of fin.loans) {
      if (!l || typeof l !== 'object') continue;
      const def = P.LOAN_DEF[l.kind] || P.LOAN_DEF.rail;
      if (!l.kind || !P.LOAN_DEF[l.kind]) l.kind = 'rail';
      if (!l.id) l.id = 'PL' + (fin.loanSeq++);
      if (l.amount == null) l.amount = Math.max(0, l.remaining || 0);
      if (l.remaining == null) l.remaining = l.done ? 0 : (l.amount || 0);
      if (l.rate == null) l.rate = def.rate;
      if (l.termMonths == null) l.termMonths = def.termMonths;
      if (l.graceMonths == null) l.graceMonths = def.graceMonths || 0;
      if (l.paidMonths == null) l.paidMonths = 0;
      if (l.startedYm == null) l.startedYm = 0;
      if (l.name == null) l.name = def.name;
      l.done = !!l.done || !(l.remaining > 0.5);
      if (l.done) l.remaining = 0;
    }
    return fin.loans;
  };
  P.debtTotal = function (c) {
    if (!c || !c.fin || !Array.isArray(c.fin.loans)) return 0;
    let s = 0;
    for (const l of c.fin.loans) if (l && !l.done) s += Math.max(0, l.remaining || 0);
    return s;
  };
  P.creditLimit = function (g, c) {
    if (!c || c.kind !== 'private') return 0;
    const seed = P.seed(g, 0);
    let lineVal = 0;
    const R = CM.Companies;
    for (const lid in (g && g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : (R ? R.lineCo(L) : 0);
      if (ow === c.id) lineVal += P.buyoutValue(g, lid);
    }
    const netCash = Math.max(0, ((c.fin && c.fin.cash) || 0) - P.debtTotal(c));
    const base = Math.max(seed * 1.4, (lineVal + netCash) * 1.35);
    return Math.round(base);
  };
  P.creditRoom = function (g, c) {
    return Math.max(0, P.creditLimit(g, c) - P.debtTotal(c));
  };
  // 私铁独立信用评级（v5.69 融资重置）：按 已用授信/授信上限、贷款逾期与经营危机状态实时计算，只影响新借款与展期定价
  P.creditProfile = function (g, c) {
    if (!c || c.kind !== 'private') return { grade: '—', spread: 0.02, color: '#64748b', ratio: 0, limit: 0, used: 0, room: 0, quotaMul: 0.5, overdue: 0, overdueMonths: 0 };
    const limit = P.creditLimit(g, c), used = P.debtTotal(c);
    const ratio = limit > 0 ? used / limit : 0;
    const distress = !!(c.fin && c.fin.distress);
    const od = (c.fin && c.fin.loanOverdue) || 0;
    const odM = (c.fin && c.fin.loanOverdueMonths) || 0;
    let grade = 'AAA', spread = -0.003, color = '#0f7f5c', quotaMul = 1.15;
    if (distress || odM >= 3 || ratio >= 0.95) { grade = 'BBB'; spread = 0.018; color = '#b42318'; quotaMul = 0.35; }
    else if (odM >= 1 || ratio >= 0.8) { grade = 'A'; spread = 0.011; color = '#c0461a'; quotaMul = 0.6; }
    else if (ratio >= 0.55) { grade = 'AA'; spread = 0.0045; color = '#b58900'; quotaMul = 0.85; }
    else if (ratio >= 0.3) { grade = 'AA+'; spread = 0.001; color = '#2f6fb6'; quotaMul = 1.0; }
    // 母公司增信担保：公营主网 DSCR >= 1.35 且绝对控股 (>=51%) 时，利率 -0.50%、额度 ×1.20
    const parentGuarantee = !!(CM.Capital && CM.Capital.hasParentGuarantee && CM.Capital.hasParentGuarantee(g, c));
    if (parentGuarantee) { spread -= 0.005; quotaMul *= 1.20; }
    const effLimit = parentGuarantee ? Math.round(limit * 1.20) : limit;
    return { grade: grade, spread: spread, color: color, ratio: ratio, limit: effLimit, used: used, room: Math.max(0, effLimit - used), quotaMul: quotaMul, distress: distress, overdue: od, overdueMonths: odM, parentGuarantee: parentGuarantee };
  };
  P.loanRate = function (g, c, kind) {
    const def = P.LOAN_DEF[kind] || P.LOAN_DEF.rail;
    const cr = P.creditProfile(g, c);
    return U.clamp(Math.round((def.rate + cr.spread) * 10000) / 10000, 0.015, 0.15);
  };
  // 统一贷款还款计划：每期应还利息与本金（等额本金、按月付息；graceMonths 为只付息宽限期）
  P.loanMonthly = function (l) {
    if (!l || l.done || !(l.remaining > 0.5)) return { interest: 0, principal: 0, total: 0 };
    const interest = l.remaining * (l.rate || 0) / 12;
    const paid = l.paidMonths || 0;
    let principal = 0;
    if (paid + 1 > (l.graceMonths || 0)) {
      const term = Math.max(1, l.termMonths || 12);
      const leftM = Math.max(1, term - paid);
      principal = (paid + 1) >= term ? l.remaining : (l.remaining / leftM);
    }
    return { interest: interest, principal: principal, total: interest + principal };
  };
  // 展期置换（v5.69）：收 0.5% 手续费、按当前评级重定价并把还款期重置为原期限，须有现金付手续费
  P.refinanceLoan = function (g, c, loanId, opts) {
    if (!c || c.kind !== 'private' || !c.fin) return { ok: false, why: '仅私营公司支持展期置换' };
    const loans = P.ensureLoans(c);
    const l = loans.find(function (x) { return x && !x.done && x.id === loanId; });
    if (!l) return { ok: false, why: '未找到该未到期贷款' };
    const fee = Math.round(Math.max(0, l.remaining || 0) * 0.005);
    if (fee > 0 && (c.fin.cash || 0) < fee) return { ok: false, why: '自有现金不足支付 0.5% 展期手续费（需 ' + U.fmtMoney(fee) + '）' };
    if (fee > 0) c.fin.cash -= fee;
    const def = P.LOAN_DEF[l.kind] || P.LOAN_DEF.rail;
    l.rate = P.loanRate(g, c, l.kind);
    l.termMonths = (opts && opts.termMonths > 0) ? Math.round(opts.termMonths) : def.termMonths;
    l.graceMonths = (opts && opts.graceMonths != null) ? Math.max(0, Math.round(opts.graceMonths)) : 0;
    l.paidMonths = 0;
    l.startedYm = typeof g.ym === 'function' ? g.ym() : 0;
    l.refinanced = (l.refinanced || 0) + 1;
    l.done = false;
    c.fin.debtTotal = P.debtTotal(c);
    if (P.note) P.note(g, c, l.startedYm, '贷款 ' + l.id + ' 展期置换为 ' + l.termMonths + ' 个月 · 年利率 ' + (l.rate * 100).toFixed(2) + '%（手续费 ' + U.fmtMoney(fee) + '）。');
    return { ok: true, fee: fee, loan: l, rate: l.rate, termMonths: l.termMonths };
  };
  P.borrow = function (g, c, kind, amount, opts) {
    if (!c || c.kind !== 'private') return { ok: false, why: '仅私营公司支持商业融资贷款' };
    if (c.fin && (c.fin.loanOverdueMonths || 0) >= 3) return { ok: false, why: c.name + ' 贷款逾期已满 ' + c.fin.loanOverdueMonths + ' 个月，暂停新增商业贷款（还清逾期后恢复）' };
    const def = P.LOAN_DEF[kind] || P.LOAN_DEF.rail;
    amount = Math.round(amount);
    if (!(amount > 0)) return { ok: false, why: '贷款金额必须大于 0' };
    const room = P.creditRoom(g, c);
    if (amount > room + 1) return { ok: false, why: c.name + ' 剩余银行授信不足（可用 ' + U.fmtMoney(room) + '）' };
    const loans = P.ensureLoans(c);
    const fin = c.fin;
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    const loan = {
      id: 'PL' + (fin.loanSeq++),
      kind: kind,
      name: (opts && opts.name) || def.name,
      amount: amount,
      remaining: amount,
      rate: P.loanRate(g, c, kind),
      termMonths: (opts && opts.termMonths > 0) ? Math.round(opts.termMonths) : def.termMonths,
      graceMonths: (opts && opts.graceMonths != null) ? Math.max(0, Math.round(opts.graceMonths)) : (def.graceMonths || 0),
      paidMonths: 0,
      startedYm: ym,
      done: false,
      originatedYm: ym,
      ver: 2,
    };
    loans.push(loan);
    fin.cash = (fin.cash || 0) + amount;
    fin.debtTotal = P.debtTotal(c);
    if (opts && opts.note && P.note) P.note(g, c, ym, opts.note);
    return { ok: true, loan: loan, amount: amount, rate: loan.rate };
  };
  P.repayLoan = function (g, c, loanId, amount) {
    if (!c || !c.fin) return { ok: false, why: '无效公司' };
    const loans = P.ensureLoans(c);
    // 优先偿还历史逾期
    const od = Math.max(0, c.fin.loanOverdue || 0);
    if (loanId === '__overdue__' || (!loanId && od > 0.5)) {
      if (!(od > 0.5)) return { ok: false, why: '当前没有逾期贷款' };
      const availOd = Math.max(0, c.fin.cash || 0);
      const payOd = Math.round(Math.min(od, availOd, amount > 0 ? amount : od));
      if (!(payOd > 0)) return { ok: false, why: '可用自有现金不足' };
      c.fin.cash -= payOd;
      c.fin.loanOverdue = Math.max(0, od - payOd);
      if (c.fin.loanOverdue <= 0.5) { c.fin.loanOverdue = 0; c.fin.loanOverdueMonths = 0; }
      c.fin.debtTotal = P.debtTotal(c);
      return { ok: true, paid: payOd, overdueCleared: c.fin.loanOverdue <= 0.5 };
    }
    let target = loanId ? loans.find(l => l && !l.done && l.id === loanId) : null;
    if (!target) {
      const live = loans.filter(l => l && !l.done && l.remaining > 0.5).sort((a, b) => (b.rate - a.rate) || (b.remaining - a.remaining));
      target = live[0];
    }
    if (!target) return { ok: false, why: '当前没有未还贷款' };
    const avail = Math.max(0, c.fin.cash || 0);
    const pay = Math.round(Math.min(target.remaining, avail, amount > 0 ? amount : target.remaining));
    if (!(pay > 0)) return { ok: false, why: '可用自有现金不足' };
    c.fin.cash -= pay;
    target.remaining = Math.max(0, target.remaining - pay);
    if (target.remaining <= 0.5) { target.remaining = 0; target.done = true; }
    c.fin.debtTotal = P.debtTotal(c);
    return { ok: true, paid: pay, loan: target };
  };
  // 月度还本付息（v5.69 私铁融资重置 + 逾期对称风控）：
  // 先用正现金偿还历史逾期，再扣收本月到期本息；不足部分转入 loanOverdue 并计收月 1% 罚息。
  P.serviceLoans = function (g, c) {
    const loans = P.ensureLoans(c);
    const fin = c.fin;
    if (fin.loanOverdue == null) fin.loanOverdue = 0;
    if (fin.loanOverdueMonths == null) fin.loanOverdueMonths = 0;
    if (fin.loanOverdue > 0.5 && (fin.cash || 0) > 0) {
      const payOd = Math.min(fin.cash, fin.loanOverdue);
      fin.cash -= payOd;
      fin.loanOverdue -= payOd;
      if (fin.loanOverdue <= 0.5) { fin.loanOverdue = 0; fin.loanOverdueMonths = 0; }
    }
    let totInt = 0, totPrin = 0;
    for (const l of loans) {
      if (!l || l.done || l.remaining <= 0.5) { if (l) { l.remaining = 0; l.done = true; } continue; }
      const plan = P.loanMonthly(l);
      const mi = plan.interest, mp = plan.principal;
      const due = mi + mp;
      l.paidMonths = (l.paidMonths || 0) + 1;
      const paid = Math.min(Math.max(0, fin.cash || 0), due);
      const short = Math.max(0, due - paid);
      if (paid > 0) fin.cash = (fin.cash || 0) - paid;
      if (short > 0.5) fin.loanOverdue += short;
      l.remaining = Math.max(0, l.remaining - mp);
      l.interestPaid = (l.interestPaid || 0) + mi;
      l.principalPaid = (l.principalPaid || 0) + mp;
      if (l.remaining <= 0.5 || l.paidMonths >= l.termMonths) { l.remaining = 0; l.done = true; }
      totInt += mi; totPrin += mp;
    }
    if (fin.loanOverdue > 0.5) {
      fin.loanOverdueMonths = (fin.loanOverdueMonths || 0) + 1;
      fin.loanOverdue += fin.loanOverdue * 0.01;
    } else {
      fin.loanOverdue = 0;
      fin.loanOverdueMonths = 0;
    }
    const active = loans.filter(l => l && !l.done);
    const done = loans.filter(l => l && l.done).slice(-12);
    fin.loans = active.concat(done);
    const dt = P.debtTotal(c);
    fin.debtInterestM = Math.round(totInt);
    fin.debtPrincipalM = Math.round(totPrin);
    fin.debtMonthPay = Math.round(totInt + totPrin);
    fin.debtTotal = Math.round(dt);
    fin.autoLoans = false;
    return { interest: totInt, principal: totPrin, totalDebt: dt, overdue: fin.loanOverdue };
  };

  // 国铁 L1 公交化加密月费（按持股比例享折扣，最高 5 折）
  P.stateRailBoostFee = function (g, orgId, lv) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'state_rail' || !(lv > 0)) return 0;
    let lineN = 0;
    for (const lid in (g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (L && !L.rail && (L.owner === orgId || R.lineCo(L) === orgId)) lineN++;
    }
    const ci = (CM.Metro && CM.Metro.costIndex) ? CM.Metro.costIndex(g.clock ? g.clock.y : 2027) : 1;
    const eq = R.ensureEquity(c);
    const disc = Math.max(0.5, 1 - 0.5 * ((eq.govPct || 0) / 100));
    return Math.round(Math.max(1, lineN) * 180 * lv * ci * disc);
  };

  P.setStateRailBoost = function (g, orgId, lv) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'state_rail') return { ok: false, why: '仅国铁公司支持公交化加密协议' };
    const eq = R.ensureEquity(c);
    eq.l1Boost = U.clamp(lv | 0, 0, 2);
    for (const lid in (g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (L && L.stateRailId && (L.owner === orgId || R.lineCo(L) === orgId)) {
        if (L.baseRailFreq == null) L.baseRailFreq = L.railFreq || 4;
        L.railFreq = L.baseRailFreq + eq.l1Boost * 2;
      }
    }
    g.netVersion = (g.netVersion || 0) + 1;
    g._compKey = null;
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    return { ok: true, lv: eq.l1Boost, fee: P.stateRailBoostFee(g, orgId, eq.l1Boost) };
  };

  // 国铁 L2 联合改造权准入费（持股超过 25% 自动免除）
  P.l2UnlockFee = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'state_rail') return 0;
    const eq = R.ensureEquity(c);
    if (eq.l2Unlocked || eq.govPct > 25) return 0;
    let lineN = 0;
    for (const lid in (g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (L && !L.rail && (L.owner === orgId || R.lineCo(L) === orgId)) lineN++;
    }
    const ci = (CM.Metro && CM.Metro.costIndex) ? CM.Metro.costIndex(g.clock ? g.clock.y : 2027) : 1;
    return Math.round(Math.max(1, lineN) * 3500 * ci);
  };

  P.unlockStateRailL2 = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'state_rail') return { ok: false, why: '不是国铁公司' };
    const eq = R.ensureEquity(c);
    if (eq.l2Unlocked || eq.govPct > 25) {
      eq.l2Unlocked = true;
      return { ok: true, fee: 0, auto: eq.govPct > 25, free: true };
    }
    const fee = P.l2UnlockFee(g, orgId);
    const E = g.econ;
    if (fee > 0 && E && !E.isFree()) {
      const pooled = E.cityAccounts && CM.Guangfo && E.equityPool;
      if (pooled ? !E.equityPool(fee).ok : !E.canAffordBuild(fee)) return { ok: false, why: '可用资金不足：需要 ' + U.fmtMoney(fee) };
      const paid = E.spendEquityPooled ? E.spendEquityPooled('equityOut', fee) : (E.spend('equityOut', fee), { ok: true });
      if (paid && paid.ok === false) return { ok: false, why: paid.why || '可用资金不足' };
      E.log('equityOut', -fee, 'gen', '国铁 L2 联合改造权准入费：' + c.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d });
    }
    eq.l2Unlocked = true;
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '解锁国铁 L2 改造权：' + c.name,
      desc: '支付准入费 ' + U.fmtMoney(fee) + ' 后，可在【' + c.name + '】规划模式中对既有干线加站与调整线形（仍不可延长或新建线路；持股达 100% 后全面解除限制）。',
    });
    return { ok: true, fee: fee };
  };

  // 股权收购/增资报价（v5.69 重写）：按投前估值区分「受让老股」与「增资扩股」，不再用同一比例硬套；
  //   受让老股：钱给原股东，按估值×比例作价，公司现金不变；
  //   增资扩股：钱进公司现金，按投前估值发新股 C = 投前估值 × 目标增量/(100 − 投后目标持股)，全体老股东同比例摊薄；
  //   100% 全资收购一律按受让老股作价（无法用有限现金增资到 100%）。
  P.equityQuote = function (g, orgId, deltaPct, opts) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return null;
    const eq = R.ensureEquity(c);
    const cur = eq.govPct || 0;
    const maxD = Math.max(0, 100 - cur);
    const dPct = U.clamp(Math.round((deltaPct || 0) * 100) / 100, 0, maxD);
    const val = P.companyValue(g, orgId);
    const isDistress = c.kind === 'private' && !!(c.fin && c.fin.distress);
    let inject = !!((opts && opts.injectCash) || isDistress);
    const nextPct = U.clamp(Math.round((cur + dPct) * 100) / 100, 0, 100);
    let cost = 0;
    if (dPct > 0) {
      if (inject && nextPct < 100) cost = Math.round(val.total * (nextPct - cur) / Math.max(0.01, 100 - nextPct));
      else { inject = false; cost = Math.round(val.total * dPct / 100); }
      cost = Math.max(500, cost);
    }
    return { curPct: cur, deltaPct: dPct, nextPct: nextPct, cost: cost, injectCash: inject, val: val, isDistress: isDistress };
  };

  // 执行股权入股 / 增持 / 危机折价注资纾困
  P.investEquity = function (g, orgId, deltaPct, opts) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '该公司不支持股权投资' };
    const q = P.equityQuote(g, orgId, deltaPct, opts);
    if (!q || q.deltaPct <= 0) return { ok: false, why: '已达 100% 完全控股' };
    const E = g.econ;
    // v5.69：多城地图把各城财政视作一个账户支付股权投资款，剩余按付款前各城占比分回；单城维持原口径
    const pooled = E && !E.isFree() && E.equityPool && E.cityAccounts && CM.Guangfo;
    if (E && !E.isFree() && (pooled ? !E.equityPool(q.cost).ok : !E.canAffordBuild(q.cost))) {
      return { ok: false, why: pooled ? ('多城合计一般资金不足：需要 ' + U.fmtMoney(q.cost) + '，合计仅 ' + U.fmtMoney(E.equityPool(q.cost).total)) : ('可用资金不足：需要 ' + U.fmtMoney(q.cost)) };
    }
    if (E && !E.isFree()) {
      const paid = E.spendEquityPooled ? E.spendEquityPooled('equityOut', q.cost) : (E.spend('equityOut', q.cost), { ok: true });
      if (paid && paid.ok === false) return { ok: false, why: paid.why || '可用资金不足' };
      E.log('equityOut', -q.cost, 'gen', (q.isDistress ? '折价注资纾困：' : (q.injectCash ? '增资入股：' : '受让股权：')) + c.name + ' (+' + q.deltaPct + '%)', { y: g.clock.y, m: g.clock.m, d: g.clock.d });
    }
    const eq = R.ensureEquity(c);
    if (Array.isArray(eq.holders) && eq.holders.length) {
      if (q.injectCash) {
        // 增资扩股：全体既有企业股东按 (100 - 投后公营占比) / (100 - 投前公营占比) 等比例摊薄
        const dilute = (100 - q.nextPct) / Math.max(0.01, 100 - q.curPct);
        for (const h of eq.holders) {
          h.pct = Math.max(0, Math.round(h.pct * dilute * 100) / 100);
        }
        eq.holders = eq.holders.filter(function (h) { return h.pct > 0.01; });
      } else {
        // 受让老股：仅在总持股超过 100% 时按比例受让对方老股并将对应款项打入对方现金
        const maxH = Math.max(0, 100 - q.nextPct);
        const sumH = eq.holders.reduce(function (s, h) { return s + (h.pct || 0); }, 0);
        if (sumH > maxH + 0.001) {
          const cut = sumH - maxH;
          for (const h of eq.holders) {
            const shareCut = cut * ((h.pct || 0) / sumH);
            h.pct = Math.max(0, Math.round((h.pct - shareCut) * 100) / 100);
            if (shareCut > 0.001) {
              const holderCo = R.get(g, h.coId);
              if (holderCo && holderCo.fin) holderCo.fin.cash = (holderCo.fin.cash || 0) + Math.round(q.cost * (shareCut / Math.max(0.01, q.deltaPct)));
            }
          }
          eq.holders = eq.holders.filter(function (h) { return h.pct > 0.01; });
        }
      }
    }
    eq.govPct = q.nextPct;
    eq.invested = (eq.invested || 0) + q.cost;
    if (q.injectCash) {
      c.fin = c.fin || { cash: 0, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0 };
      c.fin.cash = (c.fin.cash || 0) + q.cost;
      if (c.fin.cash >= 0) { c.fin.distress = false; c.fin.lossStreak = 0; }
    }
    let autoL2 = false;
    if (c.kind === 'state_rail' && eq.govPct > 25 && !eq.l2Unlocked) {
      eq.l2Unlocked = true;
      autoL2 = true;
    }
    if (eq.govPct >= 50 && R.agreementLv && R.agreementLv(g, 0, c.id) > 1) {
      R.setAgreement(g, 0, c.id, 1);
    }
    const fullNow = eq.govPct >= 100 && q.curPct < 100;
    P.note(g, c, g.ym(), '公营主网' + (q.injectCash ? '注资' : '受让') + '增持 ' + q.deltaPct + '% 股权（现持股 ' + eq.govPct + '%）。');
    if (g.logEvent) g.logEvent({
      tag: '经营',
      title: (fullNow ? '完成完全控股：' : (q.isDistress ? '危机折价注资增股：' : '股权投资：')) + c.name,
      desc: '出资 ' + U.fmtMoney(q.cost) + '（' + (q.injectCash ? '资金注入公司现金' : '受让原股东老股') + '），持股升至 ' + eq.govPct + '%'
        + (autoL2 ? '，已自动免除国铁 L2 准入费并解锁加站/改线形权限' : '')
        + (fullNow ? '，现已作为全资独立私铁制式子公司解除全部限制，也可随时吸收合并入公营主网' : '') + '。',
    });
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    return { ok: true, cost: q.cost, govPct: eq.govPct, deltaPct: q.deltaPct, injectCash: q.injectCash, autoL2: autoL2, full: eq.govPct >= 100 };
  };

  // 危机一键折价注资增股纾困（按资金缺口自动折算对应股权）
  P.bailout = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || c.kind !== 'private' || !c.fin) return { ok: false, why: '不是商业私铁公司' };
    const eq = R.ensureEquity(c);
    const cur = eq.govPct || 0;
    const need = Math.max(10000, Math.round(Math.max(0, -(c.fin.cash || 0)) * 1.15));
    const val = P.companyValue(g, orgId);
    const rawPct = Math.round(need / Math.max(1, val.total + need) * (100 - cur));
    const dPct = U.clamp(Math.max(10, rawPct), 1, Math.max(1, 100 - cur));
    return P.investEquity(g, orgId, dPct, { injectCash: true });
  };

  // 吸收合并已完全控股（100%）的全资子公司入公营主网
  P.absorbSubsidiary = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '不是可合并公司' };
    const eq = R.ensureEquity(c);
    if (eq.govPct < 100) return { ok: false, why: '需先持股达 100% 完全控股后才能吸收合并' };
    const lids = [];
    for (const lid in (g.net && g.net.lines)) {
      const L = g.net.lines[lid];
      if (L && !L.rail && (L.owner === orgId || R.lineCo(L) === orgId)) {
        lids.push(lid);
        L.owner = 0;
        delete L.funded;
        R.assign(g, lid, 0);
        if (CM.Fleet && CM.Fleet.transferLineTrainsToPublic) CM.Fleet.transferLineTrainsToPublic(g, lid);
      }
    }
    const s = CM.PPP && CM.PPP.ensure(g);
    if (s) {
      for (const k of s.contracts) if (k.orgId === orgId && k.state !== 'ended') k.state = 'ended';
      s.props = s.props.filter(function (p) { return p.orgId !== orgId; });
    }
    const nm = c.name;
    if (g._privPlan && g._privPlan.orgId === orgId) g._privPlan = null;
    R.remove(g, orgId);
    g.netVersion = (g.netVersion || 0) + 1;
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    if (g.logEvent) g.logEvent({
      tag: '经营', title: '吸收合并全资子公司：' + nm,
      desc: '已将 ' + nm + ' 全部 ' + lids.length + ' 条线路与配属车辆无偿并入公营主网。',
    });
    return { ok: true, lines: lids.length };
  };

  // 兼容旧调用：转发至股权投资与合并逻辑
  P.buyoutLine = function (g, lid) {
    const R = CM.Companies, L = g && g.net && g.net.lines && g.net.lines[lid];
    if (!L) return { ok: false, why: '线路不存在' };
    const orgId = L.owner != null ? L.owner : R.lineCo(L);
    const c = R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '不是私营/国铁资产' };
    const eq = R.ensureEquity(c);
    if (eq.govPct < 100) return { ok: false, why: '请先在「公司运营」增持【' + c.name + '】股权至 100% 完成完全控股' };
    R.assign(g, lid, 0);
    return { ok: true, price: 0 };
  };
  P.nationalizeCompany = function (g, orgId) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '不是私营/国铁公司' };
    const eq = R.ensureEquity(c);
    if (eq.govPct < 100) {
      const r = P.investEquity(g, orgId, 100 - eq.govPct);
      if (!r.ok) return r;
    }
    return P.absorbSubsidiary(g, orgId);
  };

  P.note = function (g, c, ym, text) {
    if (!c.fin) c.fin = { cash: P.seed(g, 0), built: 0, lossStreak: 0 };
    c.fin.lastNote = text;
    c.fin.lastReview = ym;
  };

  // 下次评估还有几个月（面板显示用）
  P.nextReview = function (g, c) {
    const s = P.ensure(g);
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    if (ym <= s.base) return s.base + P.REVIEW_MONTHS - ym;
    const k = Math.ceil((ym - s.base) / P.REVIEW_MONTHS);
    return s.base + k * P.REVIEW_MONTHS - ym;
  };

  // ---------------- 私营交通 3.0：手动私铁公司规划模式 & 董事会回报审查 ----------------
  P.planState = function (g) {
    if (!g || !g._privPlan) return null;
    const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, g._privPlan.orgId) : null;
    if (!org || (org.kind !== 'private' && org.kind !== 'state_rail')) { g._privPlan = null; return null; }
    return g._privPlan;
  };

  P.planOrg = function (g) {
    const st = P.planState(g);
    if (!st) return null;
    return CM.Companies.get(g, st.orgId) || null;
  };

  P.enterPlan = function (g, orgId, coPayMode, opts) {
    if (!P.enabled(g)) return { ok: false, why: '当前剧本未启用私营交通公司' };
    const org = (orgId != null && CM.Companies && CM.Companies.get)
      ? CM.Companies.get(g, orgId)
      : P.org(g);
    if (!org || (org.kind !== 'private' && org.kind !== 'state_rail')) return { ok: false, why: '未找到有效的私营/国铁公司' };
    if (org.kind === 'state_rail' && CM.Companies && CM.Companies.orgCaps) {
      const caps = CM.Companies.orgCaps(g, org.id);
      if (!caps.canEdit) return { ok: false, why: '请先在「公司运营」解锁【' + org.name + '】的 L2 改造权（或持股超过 25% 自动免准入费）' };
    }
    if (org.kind === 'private' && org.fin && org.fin.distress) return { ok: false, why: org.name + ' 处于财务危机中，请先折价注资纾困后再规划新线' };
    const cur = P.planState(g);
    const mode = (coPayMode === 'grant' || coPayMode === 'ppp' || coPayMode === 'equity' || coPayMode === 'rnp' || coPayMode === 'loan') ? coPayMode : 'equity';
    let slotRes = null;
    if (!cur || cur.orgId !== org.id) {
      const prevKey = g.activeDraftKey ? g.activeDraftKey() : 'pub';
      if (g.parkActiveDraft) g.parkActiveDraft();
      g._privPlan = { orgId: org.id, coPayMode: mode };
      if (g.activateDraftSlot) {
        slotRes = g.activateDraftSlot(opts && opts.adoptDraft ? { adoptFromKey: prevKey } : null);
      }
    } else {
      cur.coPayMode = mode;
    }
    if (g.emit) { g.emit('privPlan', org); g.emit('draft'); }
    return {
      ok: true,
      org: org,
      state: g._privPlan,
      restored: !!(slotRes && slotRes.draft),
      rebased: !!(slotRes && slotRes.rebased),
      draftCount: (slotRes && slotRes.count) || 0,
    };
  };

  P.exitPlan = function (g) {
    const cur = P.planState(g);
    if (!cur) return { ok: true, restored: false, rebased: false, draftCount: 0 };
    if (g && g.parkActiveDraft) g.parkActiveDraft();
    g._privPlan = null;
    const slotRes = (g && g.activateDraftSlot) ? g.activateDraftSlot() : null;
    if (g && g.emit) { g.emit('privPlan', null); g.emit('draft'); }
    return {
      ok: true,
      restored: !!(slotRes && slotRes.draft),
      rebased: !!(slotRes && slotRes.rebased),
      draftCount: (slotRes && slotRes.count) || 0,
    };
  };

  P.setPlanCoPay = function (g, mode) {
    const cur = P.planState(g);
    if (!cur) return { ok: false, why: '当前不在私铁规划模式' };
    if (mode !== 'equity' && mode !== 'grant' && mode !== 'ppp' && mode !== 'rnp' && mode !== 'loan') return { ok: false, why: '无效的合作补差方式' };
    cur.coPayMode = mode;
    if (g.emit) g.emit('draft');
    return { ok: true, mode: mode };
  };

  // 防止循环交叉持股：若 targetCoId 沿 holders 链直接或间接持有 buyerCoId，则 buyer 不可反向参股 target
  P.wouldCycle = function (g, buyerCoId, targetCoId) {
    if (buyerCoId === targetCoId) return true;
    const R = CM.Companies;
    const stack = [buyerCoId], seen = new Set();
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      const co = R && R.get(g, cur);
      const hs = (co && co.equity && Array.isArray(co.equity.holders)) ? co.equity.holders : [];
      for (const h of hs) {
        if (!h || !(h.pct > 0)) continue;
        if (h.coId === targetCoId) return true;
        stack.push(h.coId);
      }
    }
    return false;
  };

  // 私铁/全资子公司间交叉持股或控股子公司收购
  P.crossInvest = function (g, buyerCoId, targetCoId, deltaPct) {
    const R = CM.Companies;
    if (!R) return { ok: false, why: '多公司模块未启用' };
    const buyer = R.get(g, buyerCoId), target = R.get(g, targetCoId);
    if (!buyer || !target || buyer.id === target.id) return { ok: false, why: '请选择两家不同的公司' };
    if (buyer.kind !== 'private' && buyer.kind !== 'state_rail') return { ok: false, why: '出资方须为独立核算的轨道公司' };
    if (target.kind !== 'private' && target.kind !== 'state_rail') return { ok: false, why: '标的公司不支持股权交易' };
    // 玩家指挥某家私铁（或国铁实体）去入股/投资别的私铁，必须先在出资方持有 ≥51% 股权；
    // 未控股的参股只是财务投资，不能越权调用对方自有资金对外扩张。
    const buyerEq = R.ensureEquity(buyer);
    const buyerGovPct = (buyerEq && buyerEq.govPct) || 0;
    if (buyerGovPct < 51) {
      return { ok: false, why: '指挥【' + buyer.name + '】对外入股投资须先持有其 ≥51% 股权（当前 ' + Math.round(buyerGovPct * 100) / 100 + '%）' };
    }
    if (buyer.fin && buyer.fin.distress) return { ok: false, why: buyer.name + ' 处于财务危机中，暂不可对外投资' };
    if (P.wouldCycle(g, buyer.id, target.id)) return { ok: false, why: '禁止循环持股：【' + target.name + '】已直接或间接持有【' + buyer.name + '】股权' };
    const eq = R.ensureEquity(target);
    eq.holders = eq.holders || [];
    const curSumH = eq.holders.reduce(function (s, h) { return s + (h.pct || 0); }, 0);
    const maxAvail = Math.max(0, 100 - (eq.govPct || 0) - curSumH);
    const dPct = U.clamp(Math.round((Number(deltaPct) || 0) * 100) / 100, 0, maxAvail);
    if (dPct <= 0.01) return { ok: false, why: '暂无可流通剩余股权（已被公营或其他股东满额持有）' };
    const val = P.companyValue(g, target.id);
    const cost = Math.max(500, Math.round(val.total * dPct / 100));
    buyer.fin = buyer.fin || { cash: 0, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0, divRecv: 0, divRecvMonth: 0 };
    if ((buyer.fin.cash || 0) < cost) return { ok: false, why: buyer.name + ' 自有现金不足：需 ' + U.fmtMoney(cost) + '（当前 ' + U.fmtMoney(buyer.fin.cash || 0) + '）' };
    buyer.fin.cash -= cost;
    const exist = eq.holders.find(function (h) { return h.coId === buyer.id; });
    if (exist) exist.pct = Math.round((exist.pct + dPct) * 100) / 100;
    else eq.holders.push({ coId: buyer.id, pct: dPct });
    const nowPct = exist ? exist.pct : dPct;
    if (nowPct >= 50 && R.agreementLv && R.agreementLv(g, buyer.id, target.id) > 1) {
      R.setAgreement(g, buyer.id, target.id, 1);
    }
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    P.note(g, buyer, ym, '出资 ' + U.fmtMoney(cost) + ' 参股【' + target.name + '】+' + dPct + '%（累计持股 ' + nowPct + '%）。');
    P.note(g, target, ym, '获【' + buyer.name + '】受让入股 +' + dPct + '%（对方累计持股 ' + nowPct + '%）。');
    if (g.logEvent) g.logEvent({
      tag: '经营',
      title: (nowPct >= 50 ? '企业控股：' : '交叉持股：') + buyer.name + ' → ' + target.name,
      desc: buyer.name + ' 动用自有资金 ' + U.fmtMoney(cost) + ' 购入 ' + target.name + ' ' + dPct + '% 股权（现持股 ' + nowPct + '%）。',
    });
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    return { ok: true, cost: cost, deltaPct: dPct, pct: nowPct };
  };

  // ---------------- 资本运作闭环（减持 / 特别分红 / 全资子公司定向注资 / 交叉减持） ----------------
  P.divestEquity = function (g, orgId, deltaPct) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '该公司不支持股权转让' };
    const eq = R.ensureEquity(c);
    const cur = eq.govPct || 0;
    const dPct = U.clamp(Math.round((Number(deltaPct) || 0) * 100) / 100, 0, cur);
    if (dPct <= 0.01) return { ok: false, why: '当前无可减持股权' };
    const val = P.companyValue(g, orgId);
    const proceeds = Math.max(500, Math.round(val.total * dPct / 100 * 0.92));
    eq.govPct = U.clamp(Math.round((cur - dPct) * 100) / 100, 0, 100);
    const E = g.econ;
    if (E && !E.isFree()) {
      const coW = (CM.Guangfo && CM.Guangfo.companyWeights) ? CM.Guangfo.companyWeights(g, orgId) : null;
      E.income('divIn', proceeds, coW);
      E.log('divIn', proceeds, 'gen', '减持股权回款（92折）：' + c.name + ' (−' + dPct + '%)', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    }
    P.note(g, c, typeof g.ym === 'function' ? g.ym() : 0, '公营主网减持 ' + dPct + '% 股权（余 ' + eq.govPct + '%），回款 ' + U.fmtMoney(proceeds) + '。');
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    return { ok: true, deltaPct: dPct, govPct: eq.govPct, proceeds: proceeds };
  };

  P.specialDividend = function (g, orgId, ratio) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '该公司不支持特别分红' };
    const eq = R.ensureEquity(c);
    if ((eq.govPct || 0) < 50) return { ok: false, why: '需控股 ≥ 50% 才能发起特别分红' };
    const fin = c.fin || {};
    if ((fin.loanOverdue || 0) > 0.5) return { ok: false, why: '存在逾期贷款，须先清偿逾期后方可分红' };
    const reserve = Math.max(10000, Math.round((fin.ops || 0) * 3));
    const excess = Math.max(0, (fin.cash || 0) - reserve);
    const r = U.clamp(Number(ratio) || 0.5, 0.1, 0.9);
    const totalDiv = Math.round(excess * r);
    if (totalDiv < 500) return { ok: false, why: '超出安全准备金的可分配超额现金不足（安全垫 ' + U.fmtMoney(reserve) + '）' };
    fin.cash -= totalDiv;
    const govDiv = Math.round(totalDiv * ((eq.govPct || 0) / 100));
    eq.divTotal = (eq.divTotal || 0) + govDiv;
    const E = g.econ;
    if (E && !E.isFree() && govDiv > 0) {
      const coW = (CM.Guangfo && CM.Guangfo.companyWeights) ? CM.Guangfo.companyWeights(g, orgId) : null;
      E.income('divIn', govDiv, coW);
      E.log('divIn', govDiv, 'gen', '特别分红提取：' + c.name + '（公营 ' + eq.govPct + '%）', { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    }
    if (Array.isArray(eq.holders)) for (const h of eq.holders) {
      const parent = R.get(g, h.coId);
      if (!parent || !parent.fin || !(h.pct > 0)) continue;
      const part = Math.round(totalDiv * (h.pct / 100));
      if (part <= 0) continue;
      parent.fin.cash = (parent.fin.cash || 0) + part;
      parent.fin.divRecv = (parent.fin.divRecv || 0) + part;
    }
    P.note(g, c, typeof g.ym === 'function' ? g.ym() : 0, '提取特别分红合计 ' + U.fmtMoney(totalDiv) + '（公营分得 ' + U.fmtMoney(govDiv) + '）。');
    return { ok: true, total: totalDiv, govDiv: govDiv, reserve: reserve };
  };

  P.injectCapital = function (g, orgId, amount) {
    const R = CM.Companies, c = R && R.get(g, orgId);
    if (!c || (c.kind !== 'private' && c.kind !== 'state_rail')) return { ok: false, why: '仅支持向独立核算子公司注资' };
    const eq = R.ensureEquity(c);
    if ((eq.govPct || 0) < 100) return { ok: false, why: '仅支持向 100% 全资子公司直接定向注资（非全资请走增资入股）' };
    amount = Math.round(Number(amount) || 0);
    if (!(amount > 0)) return { ok: false, why: '注资金额必须大于 0' };
    const E = g.econ;
    if (E && !E.isFree()) {
      const paid = E.spendEquityPooled ? E.spendEquityPooled('equityOut', amount) : (E.spend('equityOut', amount), { ok: true });
      if (paid && paid.ok === false) return { ok: false, why: paid.why || '可用一般资金不足' };
      E.log('equityOut', -amount, 'gen', '全资子公司定向注资：' + c.name, { y: g.clock.y, m: g.clock.m, d: g.clock.d || 1 });
    }
    c.fin = c.fin || { cash: 0, built: 0, lossStreak: 0, distress: false, centralTotal: 0, centralMonth: 0, subTotal: 0 };
    c.fin.cash = (c.fin.cash || 0) + amount;
    if (c.fin.cash >= 0) { c.fin.distress = false; c.fin.lossStreak = 0; }
    P.note(g, c, typeof g.ym === 'function' ? g.ym() : 0, '获公营主网定向注资 ' + U.fmtMoney(amount) + '。');
    return { ok: true, amount: amount, cash: c.fin.cash };
  };

  P.crossDivest = function (g, sellerCoId, targetCoId, deltaPct) {
    const R = CM.Companies;
    const seller = R && R.get(g, sellerCoId), target = R && R.get(g, targetCoId);
    if (!seller || !target || seller.id === target.id) return { ok: false, why: '请选择两家不同的公司' };
    const eq = R.ensureEquity(target);
    const h = (eq.holders || []).find(function (x) { return x.coId === seller.id; });
    if (!h || !(h.pct > 0)) return { ok: false, why: '未持有该公司股权' };
    const dPct = U.clamp(Math.round((Number(deltaPct) || 0) * 100) / 100, 0, h.pct);
    if (dPct <= 0.01) return { ok: false, why: '减持比例无效' };
    const val = P.companyValue(g, target.id);
    const proceeds = Math.max(500, Math.round(val.total * dPct / 100 * 0.92));
    h.pct = Math.max(0, Math.round((h.pct - dPct) * 100) / 100);
    eq.holders = eq.holders.filter(function (x) { return x.pct > 0.01; });
    seller.fin = seller.fin || { cash: 0 };
    seller.fin.cash = (seller.fin.cash || 0) + proceeds;
    P.note(g, seller, typeof g.ym === 'function' ? g.ym() : 0, '减持【' + target.name + '】' + dPct + '% 股权，回款 ' + U.fmtMoney(proceeds) + '。');
    if (typeof g.refreshOperations === 'function') g.refreshOperations();
    return { ok: true, deltaPct: dPct, proceeds: proceeds, pct: h.pct };
  };

  // 提取私企简称与「公司简称 + 数字」自动线路命名
  P.shortName = function (org) {
    if (org && org.short) return String(org.short).trim();
    const nm = String((org && org.name) || '私铁').trim();
    const s = nm.replace(/(集团有限公司|有限责任公司|股份有限公司|运营有限公司|有限公司|集团|公司|轨道交通|城市轨道|铁道|快轨|有轨电车|轻轨|电车|公交|巴士|客运|交通)$/, '');
    return s.length >= 2 ? s : nm;
  };

  P.autoLineName = function (g, net, org, sys) {
    const base = P.shortName(org);
    const used = new Set();
    for (const src of [g && g.net && g.net.lines, net && net.lines]) {
      if (!src) continue;
      for (const lid in src) {
        const L = src[lid];
        if (L && L.name) used.add(String(L.name).replace(/\s+/g, ''));
      }
    }
    const fmt = function (n) {
      if (sys === 'bus') return base + n + '路';
      if (sys === 'tram') return base + '有轨' + n + '号线';
      return base + n + '号线';
    };
    let seq = 1;
    while (used.has(fmt(seq).replace(/\s+/g, ''))) seq++;
    return fmt(seq);
  };

  // 双向产权隔离检查：私企规划不可改公营/多企混改，延长单一其他健康私企线路时自动切企；政府不可直接改私企线。
  // 同站换乘豁免：公营新线接入既有私铁/国铁车站做同站换乘（含为新线增设天地换乘站台层、扩容站厅、新建跨公司换乘通道）不视为修改对方线路。
  P.checkOwnershipGuard = function (g, ev, targetNet, planOrg) {
    if (!g || !g.net || !targetNet) return { ok: true };
    const M = CM.Metro, U = CM.U;
    const touched = new Set();
    const lineAttrsEq = function (a, b) {
      if (!a || !b) return false;
      return a.name === b.name && a.color === b.color && a.speed === b.speed &&
        a.grade === b.grade && a.sys === b.sys && a.owner === b.owner && a.coId === b.coId &&
        a.root === b.root && a.main === b.main &&
        JSON.stringify(a.svcs || null) === JSON.stringify(b.svcs || null);
    };
    const segChanged = function (os, ns) {
      if (!os || !ns) return true;
      return ns.a !== os.a || ns.b !== os.b || ns.line !== os.line ||
        ns.type !== os.type || (ns.curve || '') !== (os.curve || '') ||
        !!ns.noiseBarrier !== !!os.noiseBarrier ||
        JSON.stringify(ns.transition || null) !== JSON.stringify(os.transition || null) ||
        JSON.stringify(ns.tunnel || null) !== JSON.stringify(os.tunnel || null) ||
        JSON.stringify(ns.pts || null) !== JSON.stringify(os.pts || null);
    };
    // a. 线路删除或线路属性变更
    for (const lid in g.net.lines) {
      const ol = g.net.lines[lid], nl = targetNet.lines && targetNet.lines[lid];
      if (!nl || !lineAttrsEq(ol, nl)) touched.add(lid);
    }
    // b. 区段新增、删除或几何/属性变更（仅标记对应区段的所属线路）
    for (const sid in g.net.segments) {
      const os = g.net.segments[sid];
      const ns = targetNet.segments && targetNet.segments[sid];
      if (!ns || segChanged(os, ns)) {
        if (os.line) touched.add(os.line);
        if (ns && ns.line) touched.add(ns.line);
      }
    }
    for (const sid in (targetNet.segments || {})) {
      const ns = targetNet.segments[sid];
      if (!g.net.segments[sid] && ns && ns.line && g.net.lines[ns.line]) {
        touched.add(ns.line);
      }
    }
    // c/d. 既有车站：仅当车站被拆、移动、改主站型，或某既有线自身的站台层/方向/越行线/配对被改时才标记该线路；
    // 豁免：接入新线同站换乘、为新线增设 lv[newLid]、扩容站厅 size、跨公司换乘通道 links
    const sizeRank = { S: 0, M: 1, L: 2, XL: 3 };
    for (const sid in g.net.stations) {
      const os = g.net.stations[sid], ns = targetNet.stations && targetNet.stations[sid];
      if (!os || os.v) continue;
      const oldLines = M && M.stationLines ? M.stationLines(g.net, sid) : [];
      if (!oldLines.length) continue;
      if (!ns || ns.v || (U ? U.dist(os.x, os.y, ns.x, ns.y) > 1e-6 : (os.x !== ns.x || os.y !== ns.y)) || os.type !== ns.type) {
        for (const lid of oldLines) touched.add(lid);
        continue;
      }
      // 站厅缩小或站台缩短视为修改原线路；扩容则豁免（兼容同站换乘自动/手动扩容）
      const hallShrink = (sizeRank[ns.size] ?? 1) < (sizeRank[os.size] ?? 1);
      const oldPl = M && M.platLen ? M.platLen(os) : os.size;
      const newPl = M && M.platLen ? M.platLen(ns) : ns.size;
      const platShrink = (sizeRank[newPl] ?? 1) < (sizeRank[oldPl] ?? 1);
      const xpChanged = JSON.stringify(os.xp || null) !== JSON.stringify(ns.xp || null);
      for (const lid of oldLines) {
        if (hallShrink || platShrink || xpChanged) { touched.add(lid); continue; }
        const ptOld = M && M.platType ? M.platType(os, lid) : os.type;
        const ptNew = M && M.platType ? M.platType(ns, lid) : ns.type;
        if (ptOld !== ptNew) { touched.add(lid); continue; }
        if (((os.pd && os.pd[lid]) ?? null) !== ((ns.pd && ns.pd[lid]) ?? null)) { touched.add(lid); continue; }
        if (JSON.stringify((os.po && os.po[lid]) || null) !== JSON.stringify((ns.po && ns.po[lid]) || null)) { touched.add(lid); continue; }
        if (!!(os.passing && os.passing[lid]) !== !!(ns.passing && ns.passing[lid])) { touched.add(lid); continue; }
      }
    }
    const pubLines = [];
    const privOwners = new Map();
    for (const lid of touched) {
      const oldL = g.net.lines[lid];
      if (!oldL || oldL.rail) continue;
      const ow = oldL.owner != null ? oldL.owner : (CM.Companies ? CM.Companies.lineCo(oldL) : 0);
      if (P.isPrivate(g, ow)) {
        if (!privOwners.has(ow)) privOwners.set(ow, oldL.name);
      } else {
        pubLines.push(oldL.name);
      }
    }
    if (planOrg) {
      if (pubLines.length > 0) {
        return {
          ok: false,
          reason: '当前为【' + planOrg.name + '】规划模式，不可修改公营线路「' + pubLines[0] + '」',
        };
      }
      if (privOwners.size > 1) {
        return {
          ok: false,
          reason: '同一草案不可同时修改多家私营公司线路，请分次规划提交',
        };
      }
      if (privOwners.size === 1) {
        const onlyId = privOwners.keys().next().value;
        if (onlyId !== planOrg.id) {
          const targetOrg = CM.Companies && CM.Companies.get ? CM.Companies.get(g, onlyId) : null;
          if (!targetOrg || (targetOrg.kind !== 'private' && targetOrg.kind !== 'state_rail')) {
            return { ok: false, reason: '目标运营公司不存在' };
          }
          if (targetOrg.kind === 'state_rail' && CM.Companies && CM.Companies.orgCaps && !CM.Companies.orgCaps(g, targetOrg.id).canEdit) {
            return { ok: false, reason: '请先在「公司运营」解锁【' + targetOrg.name + '】的 L2 改造权（或持股超过 25% 自动免准入费）' };
          }
          if (targetOrg.kind === 'private' && targetOrg.fin && targetOrg.fin.distress) {
            return { ok: false, reason: '【' + targetOrg.name + '】处于财务危机中，请先折价注资纾困后再修改其线路' };
          }
          return { ok: true, adoptedOrg: targetOrg };
        }
      }
    } else if (privOwners.size === 1 && pubLines.length === 0) {
      const onlyId = privOwners.keys().next().value;
      const targetOrg = CM.Companies && CM.Companies.get ? CM.Companies.get(g, onlyId) : null;
      const coName = (targetOrg && targetOrg.name) || ((CM.Companies && CM.Companies.name) ? CM.Companies.name(g, onlyId) : '私营公司');
      const healthy = targetOrg && targetOrg.kind === 'private' && !(targetOrg.fin && targetOrg.fin.distress);
      return {
        ok: false,
        canAdoptOrg: healthy ? targetOrg : null,
        reason: '草案修改了私营线路「' + privOwners.get(onlyId) + '」，请先切换至【' + coName + '】规划模式或收购国有化',
      };
    } else if (privOwners.size > 0) {
      const onlyId = privOwners.keys().next().value;
      const coName = (CM.Companies && CM.Companies.name) ? CM.Companies.name(g, onlyId) : '私营公司';
      return {
        ok: false,
        reason: '草案修改了私营/国铁线路「' + privOwners.get(onlyId) + '」，请先切换至【' + coName + '】规划模式或持股达 100% 后吸收合并',
      };
    }
    // 国铁 L2 兜底保护：未达 100% 持股时禁止新建国铁线路或改变既有干线端点集合（仅允许插站与改线形）
    if (planOrg && planOrg.kind === 'state_rail' && CM.Companies && CM.Companies.orgCaps) {
      const caps = CM.Companies.orgCaps(g, planOrg.id);
      if (!caps.canEdit) {
        return { ok: false, reason: '请先在「公司运营」解锁【' + planOrg.name + '】的 L2 改造权（或持股超过 25% 自动免准入费）' };
      }
      if (caps.noNewLine && targetNet.lines) {
        for (const lid in targetNet.lines) {
          if (!g.net.lines || !g.net.lines[lid]) {
            return { ok: false, reason: '国铁 L2 改造权仅支持加站与改线形，不能新建线路（持股达 100% 后解除限制）' };
          }
        }
      }
      if (caps.noExtend && CM.Metro && CM.Metro.lineTopo) {
        for (const lid of touched) {
          const oldL = g.net.lines && g.net.lines[lid];
          const newL = targetNet.lines && targetNet.lines[lid];
          if (!oldL || !newL) continue;
          const tOld = CM.Metro.lineTopo(g.net, lid);
          const tNew = CM.Metro.lineTopo(targetNet, lid);
          if (tOld && tNew && tOld.topo === 'path' && tNew.topo === 'path') {
            const oldEnds = (tOld.leaves || []).slice().sort().join(',');
            const newEnds = (tNew.leaves || []).slice().sort().join(',');
            if (oldEnds !== newEnds) {
              return { ok: false, reason: '国铁 L2 改造权不能延长既有干线「' + oldL.name + '」的起讫端点（持股达 100% 后解除限制）' };
            }
          }
        }
      }
    }
    return { ok: true };
  };

  // 以地补铁 R+P 授信上限：按沿线站域可开发额度封顶（每站上限 3.2 亿 × 物价指数，且不超过造价 65%）
  P.rnpCap = function (g, stCount, capex) {
    const ci = (g && g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock ? g.clock.y : 2027) : 1;
    return Math.min(Math.round((capex || 0) * 0.65), Math.round(Math.max(0, stCount || 0) * 32000 * ci));
  };

  // 董事会回报审查：估算造价折扣、中央配套、客流回报率与本市补差
  P.evaluateDraft = function (g, ev, targetNet, orgOpt) {
    let org = orgOpt || P.planOrg(g);
    if (!org) return { ok: false, reason: '未选择私营规划主体' };
    const guard = P.checkOwnershipGuard(g, ev, targetNet, org);
    if (!guard.ok) return guard;
    let switched = false;
    if (guard.adoptedOrg && guard.adoptedOrg.id !== org.id) {
      org = guard.adoptedOrg;
      if (g._privPlan) g._privPlan.orgId = org.id;
      switched = true;
    }

    const fleetCost = (ev && ev.byKind && ev.byKind.fleet) ? ev.byKind.fleet : 0;
    const rawCost = Math.max(0, Math.round(((ev && ev.total) || 0) - fleetCost));
    const st = P.styleOf(org);
    const M = CM.Metro;
    const city = g.city;

    // 1) 统计新增/变更区段的里程、制式与沿路贴合度
    let km = 0, busKm = 0, tramKm = 0, elevSurfKm = 0, underKm = 0;
    let onRoadWeight = 0, roadCheckWeight = 0;
    const touchedLines = new Set();
    const touchedStations = new Set();

    for (const sid in (targetNet.segments || {})) {
      const ns = targetNet.segments[sid];
      if (!ns) continue;
      const os = g.net.segments && g.net.segments[sid];
      const changed = !os || os.a !== ns.a || os.b !== ns.b || os.type !== ns.type ||
        JSON.stringify(os.pts || null) !== JSON.stringify(ns.pts || null);
      if (!changed) continue;
      const L = targetNet.lines && targetNet.lines[ns.line];
      const lSys = (L && M && M.sysOf) ? M.sysOf(L) : 'metro';
      let segKm = 0;
      let pts = null;
      try {
        if (M && M.segGeom) {
          const gm = M.segGeom(targetNet, ns, city);
          if (gm) { segKm = (gm.lenM || 0) / 1000; pts = gm.pts; }
        }
      } catch (e) {}
      if (!segKm) {
        const sa = targetNet.stations[ns.a], sb = targetNet.stations[ns.b];
        if (sa && sb) segKm = U.dist(sa.x, sa.y, sb.x, sb.y) * ((CM.CFG && CM.CFG.CELL_M) || 500) / 1000;
      }
      km += segKm;
      if (ns.line) touchedLines.add(ns.line);
      if (ns.a) touchedStations.add(ns.a);
      if (ns.b) touchedStations.add(ns.b);
      if (lSys === 'bus') busKm += segKm;
      else if (lSys === 'tram') tramKm += segKm;
      else if (ns.type === 'underground') underKm += segKm;
      else elevSurfKm += segKm;

      if ((lSys === 'bus' || lSys === 'tram') && pts && pts.length && city && typeof city.roadAt === 'function') {
        let hit = 0;
        for (let i = 0; i < pts.length; i++) {
          try { if (city.roadAt(pts[i][0], pts[i][1]) > 0) hit++; } catch (e) {}
        }
        onRoadWeight += segKm * (hit / pts.length);
        roadCheckWeight += segKm;
      }
    }
    if (ev && ev.affectedLines) {
      for (const lid of ev.affectedLines) touchedLines.add(lid);
    }

    const onRoad = roadCheckWeight > 0 ? (onRoadWeight / roadCheckWeight) : 0;
    const roadDiscount = (km > 0 && (busKm + tramKm) > 0)
      ? Math.min(0.30, onRoad * 0.30 * ((busKm + tramKm) / km))
      : 0;
    let styleDiscount = 0;
    if (km > 0) {
      if (st.id === 'suburb') styleDiscount = 0.12 * (elevSurfKm / km);
      else if (st.id === 'trunk') styleDiscount = 0.08 * (underKm / km);
      else if (st.id === 'tram') styleDiscount = 0.12 * (tramKm / km);
      else if (st.id === 'bus') styleDiscount = 0.15 * (busKm / km);
    }
    const totalDisc = Math.min(0.42, roadDiscount + styleDiscount);
    const styleSaved = Math.round(rawCost * totalDisc);
    const capex = Math.max(0, Math.round(rawCost - styleSaved));
    const centralGrant = Math.round(capex * P.centralMatchRate(g));
    const netCapex = Math.max(0, capex - centralGrant);

    // 2) 估算覆盖客流与年化回报率
    const seenCells = new Set();
    let catchment = 0, hubBonus = 0, stCount = 0;
    const stationSet = new Set(touchedStations);
    for (const lid of touchedLines) {
      const L = targetNet.lines && targetNet.lines[lid];
      if (!L) continue;
      try {
        const tp = M && M.lineTopo ? M.lineTopo(targetNet, lid) : null;
        if (tp && tp.stations) for (const sid of tp.stations) stationSet.add(sid);
      } catch (e) {}
    }
    const cols = city && city.cols ? city.cols : 0;
    const rows = city && city.rows ? city.rows : 0;
    for (const sid of stationSet) {
      const s = targetNet.stations && targetNet.stations[sid];
      if (!s) continue;
      stCount++;
      if (M && M.stationLines && M.stationLines(targetNet, sid).length >= 2) hubBonus += 0.12;
      if (city && city.pop && city.jobs && cols > 0) {
        const cx = Math.round(s.x), cy = Math.round(s.y);
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dy * dy > 5) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
            const cidx = ny * cols + nx;
            if (seenCells.has(cidx)) continue;
            seenCells.add(cidx);
            catchment += (city.pop[cidx] || 0) + (city.jobs[cidx] || 0);
          }
        }
      }
    }
    const effKm = Math.max(1.5, km || (stCount * 1.1));
    const hubMul = 1 + Math.min(0.6, hubBonus);
    // 日客流经验估算（万人次/日 -> 换算年票款万元）
    const estDaily = Math.max(stCount * 1800, Math.round(catchment * 0.22 * hubMul));
    const avgFare = (g.fare && typeof g.fare.avg === 'function') ? g.fare.avg() : 3.2;
    const ci = (g.econ && g.econ.costIndex) ? g.econ.costIndex(g.clock.y) : 1;
    // 年票款 + 15% 站商（万元/年）
    const estFareY = Math.round((estDaily * avgFare * 340 * 1.15) / 10000);
    const opexPerKmY = (busKm > tramKm && busKm > underKm + elevSurfKm)
      ? 260 : (tramKm > underKm + elevSurfKm ? 480 : 1250);
    const estOpexY = Math.round(effKm * opexPerKmY * ci);
    const estNetY = estFareY - estOpexY;
    const estIrr = netCapex > 0 ? (estNetY / netCapex) : 0.10;
    const minIrr = (st.irr || 0.045) * 0.85;

    // 3) 董事会出资意愿与本市补差
    let boardWilling = netCapex;
    if (netCapex > 0 && estIrr < minIrr) {
      const ratio = U.clamp(
        estIrr > 0 ? (estIrr / minIrr) * 0.85 : (estFareY >= estOpexY * 0.65 ? 0.35 : 0.20),
        0.15,
        0.85
      );
      boardWilling = Math.round(netCapex * ratio);
    }
    const cash = Math.max(0, (org.fin && org.fin.cash) || 0);
    const privPay = Math.min(cash, boardWilling);
    const gap = Math.max(0, netCapex - privPay);
    const status = gap === 0 ? 'self' : ((boardWilling >= netCapex && cash < netCapex) ? 'cash_short' : 'low_irr');

    const planSt = P.planState(g);
    const coPayMode = (planSt && planSt.coPayMode) || 'equity';
    let govUpfront = 0, govApM = 0, equityShare = 0, rnpGrant = 0, privLoan = 0;
    if (gap > 0) {
      if (coPayMode === 'loan') {
        const room = org.kind === 'private' ? P.creditRoom(g, org) : 0;
        const maxLoan = Math.min(room, Math.round(capex * 0.65));
        privLoan = Math.min(gap, maxLoan);
        govUpfront = Math.max(0, gap - privLoan);
      } else if (coPayMode === 'grant') {
        govUpfront = Math.round(gap * 0.88);
      } else if (coPayMode === 'ppp') {
        govApM = Math.max(1, Math.round(gap * 0.0085));
      } else if (coPayMode === 'rnp') {
        rnpGrant = Math.min(gap, P.rnpCap(g, stCount, capex));
        govUpfront = Math.max(0, gap - rnpGrant);
      } else {
        govUpfront = gap;
        equityShare = U.clamp(netCapex > 0 ? (gap / netCapex) * 0.6 : 0.35, 0.20, 0.45);
      }
    }

    // 4) 校验本市财政可负担性（兼容双城嵌套账户，严格禁止负财政修建）
    let afford = true, reason = '';
    if (gap > 0 && coPayMode === 'loan' && privLoan <= 0) {
      afford = false;
      reason = org.name + ' 银行授信已满，无法继续使用银行建设贷补差';
    }
    if (gap > 0 && coPayMode === 'rnp' && stCount < 1) {
      afford = false;
      reason = '「以地补铁」需至少包含 1 座车站用于站域土地授信';
    }
    let scaledAccounts = null;
    const freeMode = !!(g.econ && g.econ.isFree && g.econ.isFree());
    const rawAccounts = (g.econ && g.econ.cityAccounts && CM.Guangfo) ? CM.Guangfo.building(g, ev, targetNet) : null;
    if (govUpfront > 0 && g.econ && !freeMode) {
      if (rawAccounts && CM.Guangfo) {
        CM.Guangfo.align(g.econ);
        const A = g.econ.cityAccounts;
        const citySums = {};
        let rawSum = 0, topCid = A.active, topVal = -1;
        for (const cid of CM.Guangfo.ids) {
          let cs = 0;
          const obj = rawAccounts[cid] || {};
          for (const bk in obj) {
            if (bk === 'fleet') continue;
            cs += Math.max(0, obj[bk] || 0);
          }
          citySums[cid] = cs;
          rawSum += cs;
          if (cs > topVal) { topVal = cs; topCid = cid; }
        }
        scaledAccounts = {};
        if (rawSum > 0.01) {
          const sc = govUpfront / rawSum;
          let scaledTot = 0;
          for (const cid of CM.Guangfo.ids) {
            scaledAccounts[cid] = {};
            const obj = rawAccounts[cid] || {};
            for (const bk in obj) {
              if (bk === 'fleet') continue;
              const v = Math.round((obj[bk] || 0) * sc);
              if (v > 0) { scaledAccounts[cid][bk] = v; scaledTot += v; }
            }
          }
          if (scaledTot !== govUpfront) {
            scaledAccounts[topCid] = scaledAccounts[topCid] || {};
            scaledAccounts[topCid].construction = Math.max(0, (scaledAccounts[topCid].construction || 0) + (govUpfront - scaledTot));
          }
        } else {
          for (const cid of CM.Guangfo.ids) scaledAccounts[cid] = {};
          scaledAccounts[A.active] = { construction: govUpfront };
        }
        // v5.69：股权投资补差走多城财政合并账户（各城一般资金+建设专项资金合并支付），不再逐城卡余额；其余补差方式仍按路段所在城市分别校验
        if (coPayMode === 'equity' && g.econ.canAffordBuildPooled) {
          if (!g.econ.canAffordBuildPooled(govUpfront)) {
            afford = false;
            reason = '多城合计财政不足（禁止负财政出资，需 ' + U.fmtMoney(govUpfront) + '）';
          }
        } else for (const cid of CM.Guangfo.ids) {
          const obj = scaledAccounts[cid] || {};
          let cityCost = 0;
          for (const bk in obj) cityCost += obj[bk] || 0;
          if (cityCost <= 0.01) continue;
          const cashC = A.cash[cid] || 0, capC = Math.max(0, A.capital[cid] || 0);
          const capUse = Math.min(capC, cityCost), genNeed = cityCost - capUse;
          if (cashC < -0.01 || cashC - genNeed < -0.01) {
            afford = false;
            reason = CM.Guangfo.names[cid] + '财政不足（禁止负财政出资，需 ' + U.fmtMoney(cityCost) + '，当前一般资金 ' + U.fmtMoney(cashC) + '）';
            break;
          }
        }
      } else {
        const capUse = Math.min(Math.max(0, g.econ.capex || 0), govUpfront);
        const genNeed = govUpfront - capUse;
        if ((g.econ.funds || 0) < -0.01 || (g.econ.funds || 0) - genNeed < -0.01) {
          afford = false;
          reason = '本市财政不足（禁止负财政出资，需 ' + U.fmtMoney(govUpfront) + '，当前一般资金 ' + U.fmtMoney(g.econ.funds || 0) + '）';
        }
      }
    } else if (gap > 0 && coPayMode === 'ppp' && g.econ && !freeMode) {
      const hr = (CM.PPP && CM.PPP.headroom) ? CM.PPP.headroom(g) : Infinity;
      if (govApM > hr + 1e-6) {
        afford = false;
        reason = 'PPP 财承余量不足（需 ' + U.fmtMoney(govApM) + '/月，余 ' + U.fmtMoney(hr) + '/月），请切换股权或拨款';
      } else if (g.econ.cityAccounts && CM.Guangfo) {
        CM.Guangfo.align(g.econ);
        const A = g.econ.cityAccounts;
        const cids = [];
        if (rawAccounts) {
          for (const cid of CM.Guangfo.ids) {
            let cs = 0;
            for (const bk in (rawAccounts[cid] || {})) if (bk !== 'fleet') cs += rawAccounts[cid][bk] || 0;
            if (cs > 0.01) cids.push(cid);
          }
        }
        if (!cids.length) cids.push(A.active);
        for (const cid of cids) {
          const cashC = A.cash[cid] || 0;
          if (cashC < -0.01 || cashC < govApM - 0.01) {
            afford = false;
            reason = CM.Guangfo.names[cid] + '当前财政紧张/为负（' + U.fmtMoney(cashC) + '），禁止新增 PPP 长期支出';
            break;
          }
        }
      } else if ((g.econ.funds || 0) < -0.01 || (g.econ.funds || 0) < govApM - 0.01) {
        afford = false;
        reason = '本市当前财政紧张/为负（' + U.fmtMoney(g.econ.funds || 0) + '），禁止新增 PPP 长期支出';
      }
    }

    return {
      ok: true, afford: afford, reason: reason, status: status, org: org, switched: switched,
      rawCost: rawCost, styleSaved: styleSaved, roadDiscount: totalDisc,
      capex: capex, centralGrant: centralGrant, netCapex: netCapex,
      boardWilling: boardWilling, privPay: privPay, privLoan: privLoan, gap: gap,
      coPayMode: coPayMode, govUpfront: govUpfront, govApM: govApM, equityShare: equityShare, rnpGrant: rnpGrant, stCount: stCount,
      estDaily: estDaily, estFareY: estFareY, estOpexY: estOpexY, estIrr: estIrr, minIrr: minIrr,
      accounts: scaledAccounts, km: effKm,
    };
  };

  // 提交手动规划：私企扣款、中央配套、本市补差、标注线路产权并登记合作合同
  P.commitManualDraft = function (g, pv, targetNet, beforeNet, ev) {
    const org = pv.org;
    const ps = P.ensure(g);
    const s = CM.PPP && CM.PPP.ensure ? CM.PPP.ensure(g) : null;
    if (org.fin) {
      if (pv.privLoan > 0 && P.borrow) {
        const br = P.borrow(g, org, 'rail', pv.privLoan, { name: '银团轨道建设贷', note: '融资 ' + U.fmtMoney(pv.privLoan) + ' 投入新线建设' });
        if (br && br.ok) org.fin.cash -= pv.privLoan;
      }
      org.fin.cash = (org.fin.cash || 0) - pv.privPay;
      org.fin.centralTotal = (org.fin.centralTotal || 0) + pv.centralGrant;
      if (pv.rnpGrant > 0) org.fin.rnpCredit = (org.fin.rnpCredit || 0) + pv.rnpGrant;
    }
    ps.centralTotal = (ps.centralTotal || 0) + pv.centralGrant;

    if (pv.govUpfront > 0 && g.econ && !g.econ.isFree()) {
      const byKind = {};
      const baseTot = Math.max(1, ((ev && ev.total) || 0) - ((ev && ev.byKind && ev.byKind.fleet) || 0));
      const ratio = pv.govUpfront / baseTot;
      let sum = 0;
      for (const k in ((ev && ev.byKind) || {})) {
        if (k === 'fleet') continue;
        const v = Math.round(ev.byKind[k] * ratio);
        if (v > 0) { byKind[k] = v; sum += v; }
      }
      if (sum !== pv.govUpfront) byKind.construction = (byKind.construction || 0) + (pv.govUpfront - sum);
      if (pv.coPayMode === 'equity' && g.econ.cityAccounts && CM.Guangfo) g.econ.spendBuildPooled(byKind, '私铁合作建设补差（' + org.name + '）', { y: g.clock.y, m: g.clock.m, d: g.clock.d });
      else g.econ.spendBuild(byKind, '私铁合作建设补差（' + org.name + '）', { y: g.clock.y, m: g.clock.m, d: g.clock.d }, false, pv.accounts);
      if (pv.coPayMode === 'equity' && CM.Companies && CM.Companies.ensureEquity) {
        const eq = CM.Companies.ensureEquity(org);
        const val = P.companyValue ? P.companyValue(g, org.id).total : 50000;
        // 股权投资新线走公司层面增资（v5.69）：投前估值 val，玩家出资 govUpfront 后
        // 玩家新持股 = (原持股对应估值 + 本次出资) / (投前估值 + 本次出资)
        const cur = eq.govPct || 0;
        const postPct = (val * cur / 100 + pv.govUpfront) / Math.max(1, val + pv.govUpfront) * 100;
        eq.govPct = U.clamp(Math.round(Math.min(100, postPct) * 100) / 100, 0, 100);
        eq.invested = (eq.invested || 0) + pv.govUpfront;
        if (org.kind === 'state_rail' && eq.govPct > 25) eq.l2Unlocked = true;
      }
    }

    const fundedTag = pv.gap === 0 ? 'self' : pv.coPayMode;
    const newLineIds = [];
    const ym = typeof g.ym === 'function' ? g.ym() : 0;
    for (const lid in (targetNet.lines || {})) {
      if (!beforeNet.lines || !beforeNet.lines[lid]) {
        const L = targetNet.lines[lid];
        const lSys = (CM.Metro && CM.Metro.sysOf) ? CM.Metro.sysOf(L) : 'metro';
        if (!L.name || /^\d+\s*号线$|^公交\d+路$|^有轨\d+号线$/.test(L.name)) {
          L.name = P.autoLineName(g, targetNet, org, lSys);
        }
        L.owner = org.id;
        L.coId = org.id;
        L.coHist = [[ym, org.id]];
        L.funded = fundedTag;
        if (CM.Metro && CM.Metro.pickSimilarColor) {
          const curCol = L.color ? String(L.color).toLowerCase() : '';
          let dup = !curCol;
          if (!dup) {
            for (const olid in (targetNet.lines || {})) {
              if (olid === lid) continue;
              const oL = targetNet.lines[olid];
              if (!oL || !oL.color) continue;
              const oOw = oL.owner != null ? oL.owner : (oL.coId != null ? oL.coId : 0);
              if (oOw === org.id && String(oL.color).toLowerCase() === curCol) { dup = true; break; }
            }
          }
          if (dup) L.color = CM.Metro.pickSimilarColor(targetNet, org.color || '#d4537e', lid, org.id);
        }
        newLineIds.push(lid);
      }
    }

    let refLid = newLineIds[0] || null;
    if (!refLid && ev && ev.affectedLines) {
      for (const lid of ev.affectedLines) { refLid = lid; break; }
    }
    if (s && (newLineIds.length > 0 || pv.gap > 0)) {
      const refL = refLid && targetNet.lines ? targetNet.lines[refLid] : null;
      const lSys = (refL && CM.Metro && CM.Metro.sysOf) ? CM.Metro.sysOf(refL) : 'metro';
      s.contracts.push({
        id: 'm' + (s.nextId++),
        title: org.name + ' · ' + (refL ? refL.name : (pv.km.toFixed(1) + ' km')),
        orgId: org.id,
        apM: pv.govApM || 0,
        ask: (pv.govApM || 0) * 12,
        years: (fundedTag === 'ppp') ? 15 : 0,
        funded: fundedTag,
        sys: lSys,
        km: pv.km,
        equity: pv.capex,
        upfront: pv.govUpfront || 0,
        equityShare: 0, // 股权分红统一由 Private.settle 按公司 eq.govPct 发放，避免合同层二次分红
        centralGrant: pv.centralGrant || 0,
        start: ym,
        buildMonths: 0,
        state: 'run',
        lineId: refLid,
        lineName: refL ? refL.name : '',
        paid: 0,
      });
    }

    if (org.fin) org.fin.built = (org.fin.built || 0) + newLineIds.length;
    const noteMsg = pv.gap === 0
      ? ('手动规划自筹 ' + U.fmtMoney(pv.privPay) + '（中央配套 ' + U.fmtMoney(pv.centralGrant) + '），本市 0 元落地。')
      : (pv.coPayMode === 'rnp' && pv.rnpGrant > 0
        ? ('手动规划自筹 ' + U.fmtMoney(pv.privPay) + ' + 以地补铁授信 ' + U.fmtMoney(pv.rnpGrant) + '（本市 0 财政出资）。')
        : ('手动规划自筹 ' + U.fmtMoney(pv.privPay) + ' + 本市补差 ' + U.fmtMoney(pv.govUpfront || pv.govApM) + (pv.coPayMode === 'ppp' ? '/月' : '') + '。'));
    P.note(g, org, ym, noteMsg);

    return { org: org, newLineIds: newLineIds, pv: pv };
  };

  P.afterCommitManualDraft = function (g, commitRes) {
    if (!commitRes || !commitRes.newLineIds || !commitRes.newLineIds.length) return;
    if (!CM.Fleet || !CM.Fleet.provisionPrivate) return;
    for (const lid of commitRes.newLineIds) {
      CM.Fleet.provisionPrivate(g, lid, commitRes.org, { km: commitRes.pv.km, charge: false, silent: true });
    }
  };

  // 自动修复旧存档中多家私铁共用品牌色或同一私铁下多条线路完全同色的问题（已互不相同的线保持原色不动）
  P.recolorDuplicateLines = function (g) {
    if (!g || !Array.isArray(g.companies)) return 0;
    const seenOrgCols = new Set();
    const recoloredOrgs = new Set();
    for (const c of g.companies) {
      if (!c || c.kind !== 'private') continue;
      const col = c.color ? String(c.color).toLowerCase() : '';
      if (!col || seenOrgCols.has(col)) {
        const nextCol = P.pickOrgColor(g, c.style, c.id);
        if (nextCol && nextCol.toLowerCase() !== col) {
          c.color = nextCol;
          recoloredOrgs.add(c.id);
        }
      }
      if (c.color) seenOrgCols.add(String(c.color).toLowerCase());
    }
    if (!g.net || !g.net.lines || !CM.Metro || !CM.Metro.pickSimilarColor) return recoloredOrgs.size;
    const byOrg = new Map();
    for (const lid in g.net.lines) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : (L.coId != null ? L.coId : 0);
      if (!P.isPrivate(g, ow)) continue;
      if (!byOrg.has(ow)) byOrg.set(ow, []);
      byOrg.get(ow).push(L);
    }
    let fixed = 0;
    for (const [ow, list] of byOrg.entries()) {
      const org = CM.Companies && CM.Companies.get ? CM.Companies.get(g, ow) : null;
      const baseCol = (org && org.color) || '#d4537e';
      const seenLineCols = new Set();
      const orgWasRecolored = recoloredOrgs.has(ow);
      for (const L of list) {
        const col = L.color ? String(L.color).toLowerCase() : '';
        if (!col || seenLineCols.has(col) || orgWasRecolored) {
          const next = CM.Metro.pickSimilarColor(g.net, baseCol, L.id, ow);
          if (next) {
            L.color = next;
            fixed++;
          }
        }
        if (L.color) seenLineCols.add(String(L.color).toLowerCase());
      }
    }
    return fixed;
  };
})(window.CM);
