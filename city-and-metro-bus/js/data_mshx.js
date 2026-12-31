'use strict';
// 马鞍山–和县双城 · 2000 独立剧本（单图双账模式）。
// 复用马鞍山全域地理（geo_ms.js，416 × 328 格，104 km × 82 km），与单城「马鞍山」和「和县」各自独立，互不干扰。
// 账户划分：
//   · 马鞍山（ms）：长江东岸主城（花山、雨山、金家庄、慈湖、霍里·秀山、采石·佳山、银塘、向山、经开区）、当涂县（含江心洲）与博望区；
//   · 和县（hx）：长江北岸的和县（历阳、乌江、香泉、石杨、善厚、西埠、功桥）、郑蒲港新区（姥桥、白桥）、含山县（环峰、昭关、仙踪、清溪、陶厂、林头、铜闸、运漕）与沈巷镇。
// 两城共用连续线网与同一时钟，过江线路可直通两岸；建设、拨款、融资、票款与运营费按区段所在城市分别核算。
(function (CM) {
  if (!CM.MAP_LIST) return;
  let base = null, hxMap = null;
  for (const m of CM.MAP_LIST) {
    if (m.id === 'ms') base = m;
    if (m.id === 'hx') hxMap = m;
  }
  if (!base) return;

  const cp = function (v) {
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cp(v[i]); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = cp(v[k]); return o; }
    return v;
  };

  const d = cp(base.data);
  d.city = '马鞍山-和县';
  d.saveName = '马鞍山-和县';

  // 和县账户范围：和县 + 含山 + 沈巷 + 郑蒲港（含西岸风景区鸡笼山、太湖山）
  const HX_REGIONS = new Set(['hx', 'hxn', 'hxs', 'zpg', 'hs', 'hsn', 'hss', 'jls', 'ths']);
  for (const r of d.regions) {
    if (HX_REGIONS.has(r.id)) {
      r.account = 'hx';
      // 含山在双城剧本中与和县一样 2000 年起即可建设（郑蒲港仍按 2012 年设立，风景区保持不可开发）
      if (r.id === 'hs' || r.id === 'hsn' || r.id === 'hss') r.open = 2000;
    } else if (!r.passOnly) {
      r.account = 'ms';
    }
  }

  // 把和县剧本的本地任务按逆仿射换算到 ms 格网，与马鞍山任务合并并标注各自归属账户
  const localTasks = (list, account) => (list || []).map(t => Object.assign({}, t, { account }));
  d.histTasks = localTasks(d.histTasks, 'ms');
  d.dynTasks = localTasks(d.dynTasks, 'ms');
  for (const era of d.eras || []) {
    if (era.goals) era.goals = localTasks(era.goals, 'ms');
  }

  if (hxMap && hxMap.geo && hxMap.geo.proj && base.geo && base.geo.proj) {
    const PM = base.geo.proj, PH = hxMap.geo.proj;
    const SX = PH.kx / PM.kx, SY = PH.ky / PM.ky;
    const TX = (PM.lon0 - PH.lon0) * PH.kx, TY = (PH.lat0 - PM.lat0) * PH.ky;
    const toMsX = x => +((x - TX) / SX).toFixed(2);
    const toMsY = y => +((y - TY) / SY).toFixed(2);
    const mapTask = (t, prefix) => {
      const o = cp(t);
      o.id = prefix + o.id;
      o.account = 'hx';
      if (Array.isArray(o.anchors)) {
        o.anchors = o.anchors.map(a => Array.isArray(a) ? a : Object.assign({}, a, { x: toMsX(a.x), y: toMsY(a.y) }));
      }
      return o;
    };
    const keepHist = new Set(['hx1', 'hx2', 'hx3', 'hx5', 'hx6', 'hx8']);
    for (const t of hxMap.data.histTasks || []) {
      if (keepHist.has(t.id)) d.histTasks.push(mapTask(t, 'mshx_'));
    }
    for (const t of hxMap.data.dynTasks || []) {
      d.dynTasks.push(mapTask(t, 'mshx_'));
    }
    // 补充含山县城本地任务
    const hsAn = (name, x, y, r) => ({ name, x, y, r: r || 3 });
    d.histTasks.push({
      id: 'mshx_hs1', account: 'hx', appear: [2011, 8], deadline: [2022, 12], type: 'connect', reward: 9500,
      title: '含山与和县相连',
      desc: '含山与和县同在长江北岸、同属和县账户范围。用轨道交通连接含山县城环峰与和县县城历阳。',
      anchors: [hsAn('环峰', 105.3, 159.4, 4), hsAn('历阳', 205.8, 153.7, 4)],
    });
  }

  // 双城双账配置（guangfo.js / CM.DualCity）
  // 双城真实财政（按 ms 全市真实口径 76% / 24% 拆分：江东马鞍山主城+当涂+博望 / 江西和县+含山+沈巷+郑蒲港）
  const msGrant = [[2000, 1670], [2005, 3500], [2010, 7450], [2015, 12540], [2020, 15960], [2025, 18240], [2027, 19380], [2030, 21660], [2040, 27360], [2050, 33440]];
  const hxGrant = [[2000, 530], [2005, 1100], [2010, 2350], [2015, 3960], [2020, 5040], [2025, 5760], [2027, 6120], [2030, 6840], [2040, 8640], [2050, 10560]];
  const grantBase = msGrant.map(([y, v], i) => [y, v + hxGrant[i][1]]);
  d.dualCity = {
    ids: ['ms', 'hx'],
    names: { ms: '马鞍山', hx: '和县' },
    tab: '马和账户',
    funds: { ms: 46000, hx: 14000 },
    debtLimit: { ms: -68000, hx: -22000 },
    grants: { ms: msGrant, hx: hxGrant },
  };
  d.taskNote = '双城历史任务分别归属马鞍山（江东主城、当涂、博望）与和县（和县、含山、沈巷、郑蒲港），任务奖励与未完成惩罚计入各自城市账户。';
  d.briefing = {
    lead: '2000 年的长江把马鞍山主城与和县、含山、沈巷隔在两岸，江面上尚无一座桥。江东与江西各自独立核算财政，从两岸的主城与县城各自起步，再择机架桥穿江连成一网。',
    modes: base.data.briefing ? cp(base.data.briefing.modes) : [],
  };
  d.dataNote = (d.dataNote || []).concat([
    ['双城分账', 'sim', '马鞍山账户涵盖花山、雨山、金家庄、慈湖、秀山、采石、当涂、博望；和县账户涵盖和县全境、含山县、沈巷镇与郑蒲港新区。过江线路可连续直通，建设与运营费用按区段所在城市分摊。'],
  ]);

  const bc = base.cfg;
  const cfg = Object.assign({}, bc, {
    econBase: 2000,
    cost: CM.REAL_CN.makeCost('ms', 2000),
    ops: CM.REAL_CN.makeOps('ms', 2000),
    economy: Object.assign({}, bc.economy, {
      startFunds: 60000,
      debtLimit: -90000,
      grantBase: grantBase,
      bonds: CM.REAL_CN.bonds(),
    }),
    macro: Object.assign({}, bc.macro, { area: '马鞍山–和县双城（江东主城·当涂·博望 / 和县·含山·沈巷）' }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'mshx',
    name: '马鞍山-和县',
    city: '马鞍山-和县',
    saveName: '马鞍山-和县',
    title: '马鞍山-和县 · 2000',
    sub: '真实地理 · 2000 年起 · 双城分账 · 人民币',
    desc: '从 2000 年还没有过江桥的江东与江西开始：东岸是钢城马鞍山、当涂与博望，西岸是历阳古城、含山与沈巷，两岸往来全靠汽渡。随着长江大桥、郑蒲港与宁安高铁陆续落成，两座独立财政的城区将在你的线网下跨江相连。',
    facts: [['范围', '104 km × 82 km'], ['起始', '2000 年'], ['人口', '约 216 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 2,
    scenario: 'mshx-2000',
    region: '中国内地',
    tagline: '一江隔两岸，钢城与历阳隔江相望',
    difficulty: 3,
    tags: ['无地铁开局', '双城', '跨江'],
    intro: '2000 年的长江把两岸清晰地划成两片天地：江东是马钢高炉耸立的马鞍山主城与姑孰古城，江西是历阳、含山与水网密布的圩区，当时江面上还没有一座桥。未来二十余年里，秀山新区、郑蒲港、长江公路大桥与高铁站将相继落成。江东与江西各自独立核算财政，你的任务是在两岸先立起各自的骨干交通，再择机架桥穿江，把一江两岸真正连成一城。',
    features: [
      ['bridge', '一江两岸分治', '江东马鞍山与江西和县（含含山、沈巷）各自独立核算，过江线路按段分账'],
      ['map', '港口与新区成长', '秀山新区、博望区与江北郑蒲港按史实年份陆续开放'],
      ['factory', '钢城与圩区格局', '东岸重工业走廊与西岸古城、港区互补，跨江通道造价高但客流集中'],
    ],
    highlights: [[2002, '秀山新区起步'], [2011, '含山、和县划归马鞍山'], [2012, '博望区与郑蒲港设立'], [2013, '长江公路大桥通车'], [2015, '宁安高铁通车'], [2026, '宁马线与巢马高铁']],
    geo: Object.assign({}, base.geo),
    econ: Object.assign({}, base.econ),
    data: d,
    cfg: cfg,
    cam: { cx: 232, cy: 168, zoom: 18 },
  });
})(window.CM);
