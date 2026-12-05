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
  const msGrant = [[2000, 8000], [2005, 14000], [2010, 26000], [2015, 38000], [2020, 48000], [2050, 74000]];
  const hxGrant = [[2000, 3500], [2005, 6500], [2010, 12000], [2015, 18000], [2020, 23000], [2050, 36000]];
  const grantBase = msGrant.map(([y, v], i) => [y, v + hxGrant[i][1]]);
  d.dualCity = {
    ids: ['ms', 'hx'],
    names: { ms: '马鞍山', hx: '和县' },
    tab: '马和账户',
    funds: { ms: 200000, hx: 100000 },
    debtLimit: { ms: -140000, hx: -80000 },
    grants: { ms: msGrant, hx: hxGrant },
  };
  d.taskNote = '双城历史任务分别归属马鞍山（江东主城、当涂、博望）与和县（和县、含山、沈巷、郑蒲港），任务奖励与未完成惩罚计入各自城市账户。';
  d.briefing = {
    lead: '2000 年的长江把马鞍山主城与和县、含山、沈巷隔在两岸。双城独立剧本中，两岸共用同一张连续线网，但马鞍山与和县各自独立核算拨款、建设与运营收支。',
    modes: base.data.briefing ? cp(base.data.briefing.modes) : [],
  };
  d.dataNote = (d.dataNote || []).concat([
    ['双城分账', 'sim', '马鞍山账户涵盖花山、雨山、金家庄、慈湖、秀山、采石、当涂、博望；和县账户涵盖和县全境、含山县、沈巷镇与郑蒲港新区。过江线路可连续直通，建设与运营费用按区段所在城市分摊。'],
  ]);

  const bc = base.cfg;
  const cfg = Object.assign({}, bc, {
    economy: Object.assign({}, bc.economy, {
      startFunds: 300000,
      debtLimit: -220000,
      grantBase: grantBase,
    }),
    macro: Object.assign({}, bc.macro, { area: '马鞍山–和县双城（江东主城·当涂·博望 / 和县·含山·沈巷）' }),
  });

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'mshx',
    name: '马鞍山-和县',
    city: '马鞍山-和县',
    saveName: '马鞍山-和县',
    title: '马鞍山-和县 · 2000',
    sub: '真实地理 · 双城双账 · 2000 年起 · 人民币',
    desc: '独立双城剧本：在同一张全域地图上分别经营马鞍山（江东主城、当涂、博望）与和县（含和县、含山、沈巷、郑蒲港），两市独立拨款与分账，过江轨道无缝贯通。',
    facts: [['范围', '104 km × 82 km'], ['起始', '2000 年'], ['人口', '约 216 万'], ['模式', '双城双账 · 挑战 / 自由']],
    modes: ['challenge', 'free'],
    kind: 'real',
    mapVersion: 1,
    scenario: 'mshx-2000',
    region: '中国内地',
    tagline: '一江两岸双城共网，马鞍山与和县（含含山·沈巷）分账共建',
    difficulty: 3,
    tags: ['双城双账', '跨江', '无地铁开局'],
    intro: '2000 年的长江两岸还没有一座桥。江东是钢城马鞍山主城、当涂与博望，江西是和县、含山、沈巷与未来的郑蒲港。本剧本将马鞍山与和县拆为两套独立财政账户，两城共用一张连续线网：你可以从主城修过长江直达郑蒲港、历阳、含山与沈巷，体验跨江双城共同出资与分账运营。',
    features: [
      ['coin', '马和双城分账', '马鞍山与和县（含和县、含山、沈巷）独立拨款、独立余额，建设与运营按区段归属自动分摊'],
      ['bridge', '连续跨江线网', '同一张地图无缝过江，支持马郑线、宁和线与公交/有轨电车跨岸直通'],
      ['map', '和县含含山沈巷', '江北和县、含山、沈巷与郑蒲港统一归入和县账户，2000 年起即可同步开发'],
    ],
    highlights: [[2002, '秀山新区起步'], [2011, '含山、和县划归马鞍山'], [2012, '博望区与郑蒲港设立'], [2013, '长江公路大桥通车'], [2015, '宁安高铁通车'], [2026, '宁马线与巢马高铁']],
    geo: Object.assign({}, base.geo),
    econ: Object.assign({}, base.econ),
    data: d,
    cfg: cfg,
    cam: { cx: 232, cy: 168, zoom: 18 },
  });
})(window.CM);
