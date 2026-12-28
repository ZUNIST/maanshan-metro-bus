'use strict';
// 列车采购与运营（v2.5）：玩家按车型与编组购买整列列车，分配给线路的各个运营交路（支线单独、环线分两个方向），
// 每个时段（早高峰、平峰、晚高峰、夜间）投入的列车数决定发车频率。智能调度只调度已有列车，不够时低运力运行并提示购买；
// 手动模式由玩家设定每个时段投入几列。新线与延长按最低服务水平随线配车（计入建设费）；列车可调往其他线路，出售按残值回收。
// 车型按城市与年代开放：各城市有代表性的真实车型（参数为游戏化的近似值），另有各城市通用的虚构车型
(function (CM) {
  const U = CM.U, CFG = CM.CFG, h = U.h;
  const F = CM.Fleet = {};
  const PN = ['早高峰', '平峰', '晚高峰', '夜间'];
  F.PERIODS = PN;
  // ---------------- 车型 ----------------
  // cap：每节定员（人）；price：每节价格（万元，1990 年价格、按本城造价水平折算，购买时再乘当年造价指数）；
  // ops：车厢公里运营成本系数（同一年代常见的车型约 1.0，新车型更省）；life：设计寿命（年，超龄后运营成本 ×1.25）；max：最长编组；kmh：最高速度（只作说明）；
  // look：外观（年代式样、车身、色带、车顶、窗；'line' 表示用线路色）；maps：只在这些城市出售（空为通用车型）
  const LOOK = {
    wood: { era: 'early', body: '#5a2e24', band: 'line', roof: '#3a3634', win: '#f4d9a2' },
    green: { era: 'early', body: '#355e3b', band: '#9b2335', roof: '#2e3033', win: '#f4d9a2' },
    classicLine: { era: 'classic', body: 'line', band: '#efe6cc', roof: '#4d5257', win: '#fff3d6' },
    steel: { era: 'modern', body: '#c4ccd4', band: 'line', roof: '#9aa3ad', win: '#ffffff' },
    white: { era: 'modern', body: '#eef0ee', band: 'line', roof: '#b8c0c8', win: '#ffffff' },
    paint: { era: 'current', body: 'line', band: '#26303b', roof: 'line', win: '#ffffff' },
    whiteNew: { era: 'current', body: '#f2f4f6', band: 'line', roof: '#d5dbe2', win: '#ffffff' },
    future: { era: 'future', body: '#f1f4f7', band: 'line', roof: '#e3e8ee', win: '#d8f2ff' },
  };
  const M = function (o) { return Object.assign({ maps: null, max: 8, life: 30, kmh: 80 }, o, { look: Object.assign({}, LOOK[o.look] || LOOK.steel, o.lookX || {}) }); };
  const MODELS = F.MODELS = [
    // 有轨电车（v3.23）：结构同地铁车型，tram: true 标记；外观沿用下面的 LOOK，不另画美术。
    // 年代决定能买到哪一代车：2000 年只有铰接车（50 km/h、加减速慢），选了 T4 也跑不到 70
    // 电车车型的速度与四档运营速度（30/40/50/70）对齐：选 70 km/h 的线路必须买到当年能跑 70 的车，
    // 2005 年之前只能买到 40–60 km/h 的车（这条约束由 F.speedOpen / tooSlow 执行）。
    M({ id: 'tram-classic', tram: true, name: '老式有轨电车', short: '老式车', from: 1880, to: 1978, cap: 120, price: 120, ops: 1.18, life: 35, max: 2, kmh: 40, look: 'wood', desc: '两节木质或钢木混合车体，最高 40 km/h，适合街面混行' }),
    M({ id: 'tram-artic', tram: true, name: '铰接式电车', short: '铰接车', from: 1965, to: 2008, cap: 160, price: 200, ops: 1.10, life: 30, max: 3, kmh: 50, look: 'classicLine', desc: '三节铰接、高地板，最高 50 km/h，适配专用道常规运营' }),
    M({ id: 'tram-lf70', tram: true, name: '70% 低地板电车', short: '低地板 70', from: 1998, to: 2018, cap: 180, price: 240, ops: 1.02, life: 30, max: 4, kmh: 60, look: 'steel', desc: '大部分车厢无台阶，上下车快，最高 60 km/h，适配专用道提速' }),
    M({ id: 'tram-lf100', tram: true, name: '100% 低地板电车', short: '低地板 100', from: 2005, to: 9999, cap: 200, price: 280, ops: 0.96, life: 30, max: 5, kmh: 80, look: 'whiteNew', desc: '全低地板、可 5 模块重联，最高 80 km/h，适配全封闭快速电车走廊' }),
    M({ id: 'tram-storage', tram: true, name: '储能式电车（无接触网）', short: '储能车', from: 2013, to: 9999, cap: 195, price: 320, ops: 0.92, life: 25, max: 5, kmh: 80, look: 'future', desc: '站台 30 秒快充，区间无架空线，最高 80 km/h，运营成本最低' }),
    M({ id: 'tram-tour', tram: true, name: '观光短编组', short: '观光车', from: 1990, to: 9999, cap: 70, price: 150, ops: 1.20, life: 25, max: 2, kmh: 40, look: 'wood', desc: '两节敞亮车窗的小车：运力很小、跑不快，靠票价与观感取胜' }),
    // 公共汽车（v3.29 现实数据重做）：bus: true 标记，外观沿用 LOOK 的涂装，不另画美术。
    // cap  —— 单车定员（现实）：8–9 米早期车约 45 人、10 米单机 70 人、12 米低入口 85 人、
    //         18 米铰接 120–150 人（大连 BRT 180–200、温州 150+）、12 米纯电因电池占重约 80 人。
    // price—— 每辆购价（万元，1990 年价格体系，购买时再乘当年造价指数）。按真实中标价梯度折算：
    //         8–9 米燃油 30–40 万、10 米柴油 40–50 万、12 米空调 60–80 万、10–12 米纯电 92–98 万、
    //         18 米铰接 150–180 万、18 米 BRT 高配 200–250 万（深圳 10.5 米纯电 92 万、大连 18 米 180 万、
    //         金华 18 米 BRT 250 万）。游戏内取 20/32/50/72/88/110，梯度与现实一致（18 米车明显贵于 12 米纯电）；
    //         为保持制式平衡把高端价差按现实比例压缩，约为地铁 A 型车（420）的 1/4 ~ 1/21。
    // ops  —— 车公里运营成本系数：纯电能耗比柴油低 40–85%（深圳实测降 40%、晋州降 85%），
    //         故纯电最低；空调车、铰接大车、老旧车单公里油耗与维保更高，系数相应上调。
    //         注意大车「人均」成本更低（cap 大），但 ops 按每车公里计，所以大车系数不低于单机。
    // life —— 设计寿命（年）：营运公交强制报废 13 年、实际一般 8–10 年（新能源约 8 年，
    //         深圳 2016 年首批纯电 2025–2027 退役），远短于地铁车 30 年 / 电车 25–35 年。
    // kmh  —— 最高速度（只作说明并用于速度档解锁）：现实城市公交设计时速 60–80，但受道路限速，
    //         游戏里与四档运营速度 15/20/25/30 对齐；纯电不比柴油慢，后期车型均可跑满 30 档。
    // grades / noGrades：服务等级适配（v5.71）。铰接车车体长、最小转弯半径大、站立定员多，
    // 现实里只跑城市主干/专用道/BRT，不能上 70–80 km/h 全座高速的城际公交（B4）；
    // 25 米双铰接更需全封闭专用道与水平登乘站台，仅限 B3 BRT 走廊。
    M({ id: 'bus-early', bus: true, name: '早期公共汽车', short: '老公交', from: 1900, to: 1975, cap: 45, price: 20, ops: 1.32, life: 8, max: 1, kmh: 35, noGrades: ['B4'], look: 'green', desc: '8–9 米汽油/柴油单机，定员约 45 人；油耗与故障率高、8 年即退役，最高 35 km/h' }),
    M({ id: 'bus-standard', bus: true, name: '标准城市公交', short: '标准公交', from: 1960, to: 2005, cap: 70, price: 32, ops: 1.12, life: 10, max: 1, kmh: 40, noGrades: ['B4'], look: 'classicLine', desc: '10 米级柴油单机大巴，定员约 70 人，购价约 40 万级；适合普通混行线路（35–40 km/h）' }),
    M({ id: 'bus-ac', bus: true, name: '空调公交车', short: '空调车', from: 1995, to: 9999, cap: 85, price: 50, ops: 1.18, life: 10, max: 1, kmh: 50, noGrades: ['B4'], look: 'white', desc: '12 米空调低入口大巴，定员约 85 人；能跑快线公交 45–50 km/h，混行路受拥堵限速' }),
    M({ id: 'bus-electric', bus: true, name: '新能源快速公交', short: '新能源快巴', from: 2020, to: 9999, cap: 85, price: 78, ops: 0.78, life: 8, max: 1, kmh: 60, noGrades: ['B4'], look: 'future', desc: '纯电驱动、可无人驾驶的快速公交车型：12 米级、定员约 85 人，BRT 走廊可跑 60 km/h；能耗与人力成本最低' }),
    M({ id: 'bus-artic-classic', bus: true, name: '大通道铰接客车', short: '大通道', from: 1975, to: 2005, cap: 115, price: 42, ops: 1.24, life: 10, max: 1, kmh: 45, grades: ['B1', 'B2'], look: 'classicLine', desc: '16–17 米高地板铰接「大通道」（上海 SK561G / 北京 BK670 一类），定员约 115 人；造价低但油耗高、转弯半径大，只适合普通混行与专用道（45 km/h），不能上 BRT 或高速城际线' }),
    M({ id: 'bus-artic', bus: true, name: '铰接式公交车', short: '铰接公交', from: 1980, to: 9999, cap: 125, price: 88, ops: 1.10, life: 10, max: 1, kmh: 50, noGrades: ['B4'], look: 'paint', desc: '18 米铰接车，定员约 125 人，购价约 180 万级；适合高客流快线公交（45–50 km/h），站立位多，不用于全座高速城际公交' }),
    M({ id: 'bus-artic-lf', bus: true, name: '18 米低地板铰接车', short: '低地板铰接', from: 1998, to: 9999, cap: 145, price: 96, ops: 1.08, life: 10, max: 1, kmh: 55, noGrades: ['B4'], look: 'white', desc: '18 米三/四门低地板铰接车（宇通 ZK6180 / 金龙 XMQ6180 一类），定员约 145 人，无障碍上下车快；适配 45–55 km/h 主干与专用道，严禁上高速城际线' }),
    M({ id: 'bus-artic-electric', bus: true, name: '18 米纯电铰接车', short: '纯电铰接', from: 2015, to: 9999, cap: 140, price: 132, ops: 0.82, life: 9, max: 1, kmh: 60, noGrades: ['B4'], look: 'future', desc: '18 米纯电铰接（比亚迪 K9 / 宇通 E18 一类），电池占重定员约 140 人；能耗低、可跑 55–60 km/h 主干快线，不跑 70–80 km/h 城际高速' }),
    M({ id: 'bus-brt', bus: true, name: 'BRT 快速公交专用车', short: 'BRT 车', from: 2004, to: 9999, cap: 160, price: 110, ops: 1.02, life: 8, max: 1, kmh: 60, grades: ['B2', 'B3'], look: 'whiteNew', desc: '18 米 BRT 铰接车，定员约 160 人；全封闭专用道可跑 55–60 km/h，水平登乘、多门、信号优先' }),
    M({ id: 'bus-brt-electric', bus: true, name: '18 米纯电 BRT 铰接车', short: '纯电 BRT', from: 2018, to: 9999, cap: 165, price: 155, ops: 0.86, life: 9, max: 1, kmh: 60, grades: ['B2', 'B3'], look: 'future', desc: '高配 18 米纯电 BRT 铰接，定员约 165 人；水平登乘 + 信号优先 + 低能耗，适配 55–60 km/h 公交专用道与封闭走廊' }),
    M({ id: 'bus-brt-double', bus: true, name: '25 米双铰接 BRT 巨龙车', short: '双铰接 BRT', from: 2008, to: 9999, cap: 195, price: 185, ops: 1.12, life: 9, max: 1, kmh: 60, grades: ['B3'], look: 'paint', desc: '24–25 米三节双铰接 BRT 车（大连/温州「巨龙」、波哥大 TransMilenio 一类），定员约 195 人；车长转弯半径大，只能在全封闭 BRT 走廊与水平登乘站台运营' }),
    M({ id: 'bus-intercity', bus: true, name: '城际快速客车', short: '城际大巴', from: 1975, to: 9999, cap: 55, price: 68, ops: 1.06, life: 10, max: 1, kmh: 80, grades: ['B4'], look: 'whiteNew', desc: '12 米全座无站立高速/快速路客车（55 座）：走快速路、跨江桥与城际高速，最高 80 km/h；全座安全带设计，仅限城际公交快线，不挂铰接' }),
    // 悉尼：城铁双层列车与全自动地铁
    M({ id: 'sy-millennium', maps: ['sy'], name: '千禧双层列车', short: '千禧列车', from: 2002, to: 2011, cap: 280, price: 430, ops: 1.02, life: 35, max: 8, kmh: 100, look: 'steel', lookX: { band: '#e8b400' }, desc: '城铁在 2000 年代初订造的双层车，座位多，但上下车慢' }),
    M({ id: 'sy-waratah', maps: ['sy'], name: '沃拉塔双层列车', short: '沃拉塔', from: 2011, to: 9999, cap: 290, price: 460, ops: 0.95, life: 35, max: 8, kmh: 115, look: 'whiteNew', lookX: { band: '#f2a900' }, desc: '有空调的新一代双层车，城铁的主力车型' }),
    M({ id: 'sy-metropolis', maps: ['sy'], name: '悉尼地铁 Metropolis（阿尔斯通）', short: 'Metropolis', from: 2018, to: 9999, cap: 200, price: 420, ops: 0.8, life: 35, max: 8, kmh: 100, look: 'future', lookX: { band: '#168388' }, desc: '单层车厢、全自动运行，座位少、车门宽，上下车快' }),
    M({ id: 'ny-gibbs', maps: ['ny'], name: '吉布斯钢制车', short: '吉布斯车', from: 1900, to: 1916, cap: 150, price: 300, ops: 1.1, life: 35, max: 8, kmh: 50, look: 'wood', lookX: { body: '#6b3a2a' }, desc: '世界最早的全钢地铁车厢之一，1904 年起为纽约第一条地铁订造' }),
    M({ id: 'ny-hiv', maps: ['ny'], name: '高压控制车（Hi-V）', short: 'Hi-V', from: 1909, to: 1925, cap: 170, price: 330, ops: 1.05, life: 40, max: 8, kmh: 55, look: 'classicLine', lookX: { body: '#6b3a2a', band: '#e7dcc4' }, desc: '1910 年前后加装中门，上下车更快，一直用到 1950 年代末' }),
    M({ id: 'ny-bmt', maps: ['ny'], name: 'BMT 标准车', short: 'BMT 标准车', from: 1914, to: 1930, cap: 210, price: 380, ops: 1, life: 45, max: 8, kmh: 60, look: 'classicLine', lookX: { body: '#5a6b52', band: '#e7dcc4' }, desc: '车身宽大，每节 67 英尺，运量明显提高' }),
    M({ id: 'ny-r1', maps: ['ny'], name: 'R1 型车', short: 'R1', from: 1930, to: 1948, cap: 220, price: 420, ops: 0.98, life: 45, max: 8, kmh: 65, look: 'classicLine', lookX: { body: '#3f5a42', band: '#d8d2bd' }, desc: '市营独立地铁的第一代车辆' }),
    M({ id: 'ny-r10', maps: ['ny'], name: 'R10 型车', short: 'R10', from: 1948, to: 1964, cap: 230, price: 500, ops: 0.96, life: 40, max: 8, kmh: 70, look: 'steel', lookX: { band: '#4a6fa5' }, desc: '战后第一批新车，全焊接车身，配动力制动' }),
    M({ id: 'ny-r32', maps: ['ny'], name: 'R32 型“亮车”', short: 'R32', from: 1964, to: 1975, cap: 240, price: 600, ops: 0.97, life: 55, max: 8, kmh: 75, look: 'steel', lookX: { band: '#2b6cb0' }, desc: '不锈钢车身，在线路上跑了将近 60 年' }),
    M({ id: 'ny-r46', maps: ['ny'], name: 'R46 型车', short: 'R46', from: 1975, to: 1999, cap: 260, price: 750, ops: 0.95, life: 45, max: 8, kmh: 80, look: 'steel', lookX: { band: '#2b6cb0' }, desc: '75 英尺长的大型车厢，运量很大，但一度故障频发' }),
    M({ id: 'ny-r142', maps: ['ny'], name: 'R142 型车', short: 'R142', from: 1999, to: 2010, cap: 270, price: 900, ops: 0.9, life: 40, max: 8, kmh: 90, look: 'whiteNew', desc: '新一代不锈钢车，有电子报站和交流电机' }),
    M({ id: 'ny-r160', maps: ['ny'], name: 'R160 型车', short: 'R160', from: 2006, to: 2023, cap: 280, price: 950, ops: 0.87, life: 40, max: 8, kmh: 90, look: 'whiteNew', desc: '数量最多的现役车型之一，车内有动态线路图' }),
    M({ id: 'ny-r211', maps: ['ny'], name: 'R211 型车', short: 'R211', from: 2023, to: 9999, cap: 300, price: 1000, ops: 0.84, life: 40, max: 8, kmh: 100, look: 'future', desc: '车门更宽，部分列车是贯通客室' }),
    M({ id: 'sg-c151', maps: ['sg'], name: '新加坡地铁 C151（川崎重工）', short: 'C151', from: 1986, to: 2000, cap: 310, price: 520, ops: 1, life: 35, max: 6, look: 'steel', lookX: { band: '#d42e12' }, desc: '首期工程的不锈钢 6 节编组列车' }),
    M({ id: 'sg-c651', maps: ['sg'], name: '新加坡地铁 C651（西门子）', short: 'C651', from: 1994, to: 2002, cap: 310, price: 520, ops: 0.97, max: 6, look: 'white', desc: '1990 年代增购的 6 节编组列车' }),
    M({ id: 'sg-c751a', maps: ['sg'], name: '东北线 C751A（阿尔斯通）', short: 'C751A', from: 2002, to: 2012, cap: 310, price: 500, ops: 0.92, max: 6, look: 'whiteNew', desc: '东北线的全自动列车' }),
    M({ id: 'sg-c830', maps: ['sg'], name: '环线 C830（阿尔斯通）', short: 'C830', from: 2008, to: 2018, cap: 290, price: 470, ops: 0.9, max: 4, look: 'whiteNew', desc: '环线的中运量全自动列车' }),
    M({ id: 'sg-c151a', maps: ['sg'], name: '新加坡地铁 C151A（川崎重工·四方）', short: 'C151A', from: 2010, to: 2020, cap: 310, price: 470, ops: 0.88, max: 6, look: 'whiteNew', desc: '南北线和东西线增购的列车' }),
    M({ id: 'sg-r151', maps: ['sg'], name: '新加坡地铁 R151（庞巴迪）', short: 'R151', from: 2018, to: 9999, cap: 310, price: 460, ops: 0.84, max: 6, look: 'future', desc: '替换首批车辆的新一代列车' }),
    M({ id: 'sg-t251', maps: ['sg'], name: '汤申—东海岸线 T251（川崎重工·四方）', short: 'T251', from: 2019, to: 9999, cap: 300, price: 460, ops: 0.84, max: 4, look: 'future', desc: '汤申—东海岸线的 4 节全自动列车' }),    // 通用车型（虚构）：各城市都能买，按年代更替
    M({ id: 'gen-early', name: '早期木质电动车', short: '木质车', from: 1900, to: 1938, cap: 170, price: 110, ops: 1.05, life: 35, max: 6, kmh: 50, look: 'wood', desc: '木质车身、通风顶，车厢小、运营费用高' }),
    M({ id: 'gen-classic', name: '战后钢制通勤车', short: '钢制车', from: 1936, to: 1974, cap: 220, price: 170, ops: 1.03, life: 32, max: 6, kmh: 70, look: 'classicLine', desc: '全钢车身、整车涂装' }),
    M({ id: 'gen-steel', name: '不锈钢 B 型车', short: 'B 型车', from: 1968, to: 2015, cap: 250, price: 300, ops: 1, kmh: 80, look: 'steel', desc: '车宽 2.8 m 的标准地铁车' }),
    M({ id: 'gen-a', name: '大运量 A 型车', short: 'A 型车', from: 1985, to: 9999, cap: 310, price: 420, ops: 0.96, kmh: 80, look: 'white', desc: '车宽 3 m、每节 5 对车门的大运量车' }),
    M({ id: 'gen-eco', name: '节能变频车', short: '节能车', from: 2008, to: 9999, cap: 300, price: 460, ops: 0.85, kmh: 100, look: 'paint', desc: '永磁电机与再生制动，运营费用低' }),
    M({ id: 'gen-auto', name: '全自动无人驾驶车', short: '无人驾驶车', from: 2025, to: 9999, cap: 320, price: 540, ops: 0.75, kmh: 120, look: 'future', desc: '无人驾驶、贯通客室，运营费用最低' }),
    M({ id: 'gen-express', name: '市域快线车（160 km/h）', short: '市域快车', from: 2014, to: 9999, cap: 290, price: 500, ops: 0.90, kmh: 160, look: 'future', desc: '流线型市域快速列车，最高 160 km/h，适配 M3 市域快线' }),
    // 统一高铁制式车型（sys: 'hsr'，grades: ['IC'] 城际 200–250 / ['HSR'] 高速 300–350）
    M({ id: 'ic-early', sys: 'hsr', grades: ['IC'], name: '早期城际快车组', short: '早期城际', from: 1900, to: 2009, cap: 195, price: 460, ops: 1.06, life: 30, max: 16, kmh: 250, look: 'classicLine', lookX: { band: '#0d9488' }, desc: '适配早期剧本的通用城际快车组（200–250 km/h）' }),
    M({ id: 'hsr-early', sys: 'hsr', grades: ['HSR'], name: '第一代高速动车组（新干线/TGV型）', short: '初代高铁', from: 1900, to: 2010, cap: 205, price: 700, ops: 1.12, life: 30, max: 16, kmh: 350, look: 'white', lookX: { band: '#1d4ed8' }, desc: '适配早期剧本的通用高速动车组（300–350 km/h）' }),
    M({ id: 'ic-crh1a', sys: 'hsr', grades: ['IC'], name: 'CRH1A/1A-A 城际动车组', short: 'CRH1A', from: 2007, to: 9999, cap: 220, price: 540, ops: 0.98, life: 30, max: 16, kmh: 200, look: 'white', lookX: { band: '#0d9488' }, desc: '广深城际、广珠城际经典主力动车组，最高 200 km/h' }),
    M({ id: 'ic-crh2a', sys: 'hsr', grades: ['IC'], name: 'CRH2A 城际动车组', short: 'CRH2A', from: 2007, to: 9999, cap: 215, price: 580, ops: 1.00, life: 30, max: 16, kmh: 250, look: 'white', lookX: { band: '#0284c7' }, desc: '250 km/h 级城际与客专主力和谐号动车组' }),
    M({ id: 'ic-crh6a', sys: 'hsr', grades: ['IC'], name: 'CRH6A 城际动车组', short: 'CRH6A', from: 2013, to: 9999, cap: 260, price: 520, ops: 0.91, life: 30, max: 16, kmh: 200, look: 'whiteNew', lookX: { band: '#0f766e' }, desc: '大载客量公交化城际动车，四线贯通主力，最高 200 km/h' }),
    M({ id: 'ic-cr300', sys: 'hsr', grades: ['IC'], name: 'CR300AF/BF 城际复兴号', short: 'CR300', from: 2020, to: 9999, cap: 235, price: 620, ops: 0.93, life: 30, max: 16, kmh: 250, look: 'future', lookX: { band: '#0ea5e9' }, desc: '新一代 250 km/h 高速城际复兴号动车组，能耗更低' }),
    // 高速铁路车型（sys: 'hsr', grades: ['HSR']，300–350 km/h）
    M({ id: 'hsr-crh2c', sys: 'hsr', grades: ['HSR'], name: 'CRH2C/3C 和谐号', short: 'CRH2C', from: 2008, to: 2025, cap: 210, price: 780, ops: 1.08, life: 30, max: 16, kmh: 300, look: 'white', lookX: { band: '#2563eb' }, desc: '首批 300 km/h 高速动车组，适用于客专与干线高铁' }),
    M({ id: 'hsr-crh380', sys: 'hsr', grades: ['HSR'], name: 'CRH380A/B 高速动车组', short: 'CRH380', from: 2010, to: 9999, cap: 220, price: 860, ops: 1.02, life: 30, max: 16, kmh: 350, look: 'whiteNew', lookX: { band: '#1d4ed8' }, desc: '武广、广深港高铁主力高速动车组，最高 350 km/h' }),
    M({ id: 'hsr-vibrant', sys: 'hsr', grades: ['HSR'], name: 'CRH380A 动感号', short: '动感号', from: 2018, to: 9999, cap: 225, price: 880, ops: 0.99, life: 30, max: 16, kmh: 300, look: 'paint', lookX: { band: '#ea580c' }, desc: '广深港高铁港铁高速动车组，服务西九龙直达班次，最高 300 km/h' }),
    M({ id: 'hsr-cr400', sys: 'hsr', grades: ['HSR'], name: 'CR400AF/BF 复兴号', short: 'CR400', from: 2017, to: 9999, cap: 230, price: 920, ops: 0.95, life: 30, max: 16, kmh: 350, look: 'future', lookX: { band: '#dc2626' }, desc: '中国标准动车组复兴号，能耗更低、最高 350 km/h' }),
    M({ id: 'hsr-cr400z', sys: 'hsr', grades: ['HSR'], name: 'CR400AF-Z/BF-Z 智能复兴号', short: 'CR400Z', from: 2021, to: 9999, cap: 238, price: 980, ops: 0.91, life: 30, max: 16, kmh: 350, look: 'future', lookX: { band: '#f59e0b' }, desc: '复兴号智能动车组，流线降阻与静音优化，最高 350 km/h' }),
    M({ id: 'hsr-cr450', sys: 'hsr', grades: ['HSR'], name: 'CR450 新一代高铁', short: 'CR450', from: 2026, to: 9999, cap: 242, price: 1050, ops: 0.87, life: 30, max: 16, kmh: 350, look: 'future', lookX: { band: '#b91c1c' }, desc: '2026 年新一代超低阻高铁动车组，最高运行 350 km/h' }),
    // 首尔 / 苏州 2000 / 澳门—珠海 / 莫斯科 1935 本地车型（移植自 Starry 2.4；莫斯科重命名为 mow）
    M({ id: 'mz-apm1', maps: ['mz'], juris: ['mo'], name: '胶轮自动导轨车（第一代）', short: '胶轮车', from: 1985, to: 2004, cap: 105, price: 330, ops: 1.02, life: 30, max: 4, kmh: 70, look: 'white', desc: '1980 年代起在机场和新城使用的小型全自动胶轮车，车体窄、编组短（通用式样）' }),
    M({ id: 'mz-apm2', maps: ['mz'], juris: ['mo'], name: '胶轮自动导轨车（第二代）', short: '新胶轮车', from: 2000, to: 2018, cap: 110, price: 340, ops: 0.95, max: 4, kmh: 80, look: 'whiteNew', desc: '车厢加宽、改用变频驱动的胶轮全自动车（通用式样）' }),
    M({ id: 'mz-cm', maps: ['mz'], juris: ['mo'], name: '澳门轻轨 Crystal Mover（三菱重工）', short: 'Crystal Mover', from: 2016, to: 9999, cap: 115, price: 350, ops: 0.88, max: 4, look: 'future', lookX: { band: '#8dc63f' }, desc: '澳门轻轨氹仔线使用的胶轮全自动车，两节一组，站台按四节预留' }),
    M({ id: 'mz-tram', maps: ['mz'], juris: ['zh'], name: '珠海有轨电车（地面供电低地板车）', short: '有轨电车', from: 2014, to: 9999, cap: 75, price: 160, ops: 0.9, max: 4, kmh: 70, look: 'paint', desc: '珠海有轨电车 1 号线使用的低地板车，沿线不架接触网、由轨道地面供电；车厢小、造价低' }),
    M({ id: 'mz-zhb', maps: ['mz'], juris: ['zh'], name: '珠海地铁 B 型车（国产）', short: '珠海 B 型', from: 2005, to: 9999, cap: 250, price: 260, ops: 0.9, max: 6, look: 'whiteNew', desc: '国产化的 6 节编组 B 型车（珠海地铁的设想车型）' }),
    M({ id: 'se-1000', maps: ['se'], name: '首尔地铁 1000 型电动车', short: '1000 型', from: 1972, to: 1998, cap: 300, price: 480, ops: 1.03, life: 30, max: 10, look: 'paint', lookX: { body: '#b8352e', band: '#efe0c0', roof: '#8a8f94' }, desc: '1 号线通车时从日本引进的宽车体钢制电动车，红色车身配奶油色带，和国铁的直通线共用' }),
    M({ id: 'se-2000', maps: ['se'], name: '首尔地铁 2000 型不锈钢电动车', short: '2000 型', from: 1980, to: 2010, cap: 310, price: 470, ops: 1, life: 35, max: 10, kmh: 100, look: 'steel', lookX: { band: '#00a84d' }, desc: '2 号线开通时国产的不锈钢车，车身两侧一道线路色带，最高时速 100 km' }),
    M({ id: 'se-vvvf', maps: ['se'], name: '首尔地铁变频调速电动车', short: '变频车', from: 1993, to: 9999, cap: 310, price: 500, ops: 0.92, max: 10, kmh: 100, look: 'white', lookX: { band: '#996cac' }, desc: '第二期地铁（5–8 号线）使用的变频调速不锈钢车，更省电' }),
    M({ id: 'se-auto', maps: ['se'], name: '无人驾驶电动车（新盆唐线）', short: '无人驾驶', from: 2010, to: 9999, cap: 300, price: 520, ops: 0.86, max: 6, kmh: 110, look: 'future', lookX: { band: '#d4003b' }, desc: '2011 年新盆唐线开通时使用的无人驾驶列车，车头是整面玻璃' }),
    M({ id: 'mow-a', maps: ['mow'], name: '莫斯科 А 型钢制电动车', short: 'А 型车', from: 1935, to: 1965, cap: 240, price: 320, ops: 1.08, life: 30, max: 6, look: 'paint', lookX: { body: '#b79f6b', band: '#8d2424', roof: '#5a5f66' }, desc: '1935 年莫斯科首条地铁通车时的经典米黄配酒红宽体车，车厢宽敞、车门多' }),
    M({ id: 'mow-ezh', maps: ['mow'], name: '81-717「号码车」电动车', short: '81-717 型', from: 1966, to: 2012, cap: 295, price: 380, ops: 0.98, life: 35, max: 8, look: 'paint', lookX: { body: '#2c6aa0', band: '#eef2f6', roof: '#6f7782' }, desc: '莫斯科地铁标志性的蓝色带白条「号码车」，极耐严寒、支撑全城高密度发车数十年' }),
    M({ id: 'mow-rusich', maps: ['mow'], name: '81-740「鲁西奇」铰接电动车', short: '鲁西奇', from: 2003, to: 2020, cap: 310, price: 450, ops: 0.90, max: 8, look: 'steel', lookX: { band: '#0078be' }, desc: '适应莫斯科严冬地面与高架段的铰接不锈钢列车，车厢保温与空调性能大幅提升' }),
    M({ id: 'mow-moskva', maps: ['mow'], name: '81-775「莫斯科-2020」宽体车', short: '莫斯科-2020', from: 2017, to: 9999, cap: 330, price: 510, ops: 0.84, max: 8, kmh: 100, look: 'whiteNew', lookX: { band: '#ef161e' }, desc: '全贯通宽门静音列车，大环线与主干线主力车型，高峰上下客效率极高' }),
    M({ id: 'su-b5', maps: ['su', 'su2000'], name: '苏州地铁 B 型车（1 号线，5 节）', short: '苏州 B 型 5 节', from: 2011, to: 9999, cap: 250, price: 360, ops: 0.92, max: 5, look: 'whiteNew', lookX: { band: '#84c341' }, desc: '2012 年 1 号线通车时的 B 型车，5 节编组，车体饰有苏州园林的花窗图案（车型数据为近似）' }),
    M({ id: 'su-b6', maps: ['su', 'su2000'], name: '苏州地铁 6 节 B 型车（3、4 号线）', short: '苏州 B 型 6 节', from: 2016, to: 9999, cap: 250, price: 380, ops: 0.9, max: 6, look: 'paint', lookX: { band: '#f39800' }, desc: '4 号线、3 号线以后的 6 节 B 型车，运量比 1 号线的 5 节车大（车型数据为近似）' }),
    M({ id: 'se-korail100', maps: ['se'], fastStock: true, name: '韩国国铁 1000 系抵抗车', short: '国铁 1000 系', from: 1974, to: 9999, cap: 300, price: 470, ops: 1.01, life: 35, max: 10, kmh: 100, look: 'paint', lookX: { body: '#c4322b', band: '#efe2c6', roof: '#8c929a' }, desc: '1974 年首都圈电铁 1 号线京仁·京釜直通段配属的抵抗控制宽体车，最高 100 km/h' }),
    M({ id: 'se-korail311', maps: ['se'], fastStock: true, name: 'Korail 311000 系广域电铁', short: '311000 系', from: 1996, to: 9999, cap: 305, price: 495, ops: 0.93, life: 35, max: 10, kmh: 120, look: 'steel', lookX: { band: '#0052a4' }, desc: '首都圈广域电铁主力变频车，承担京仁线急行与跨市快速通勤，最高 120 km/h' }),
    M({ id: 'se-arex', maps: ['se'], fastStock: true, name: '仁川机场铁路 AREX 直通车', short: 'AREX 机场快线', from: 2007, to: 9999, cap: 265, price: 510, ops: 0.91, life: 35, max: 8, kmh: 140, look: 'whiteNew', lookX: { band: '#0090d2' }, desc: '串联首尔站、金浦机场与仁川机场的机场快线列车，大站距高速运行，最高 140 km/h' }),
    M({ id: 'se-gtx', maps: ['se'], fastStock: true, name: 'GTX 广域急行铁路 EMU-180', short: 'GTX 急行车', from: 2024, to: 9999, cap: 275, price: 550, ops: 0.88, life: 35, max: 8, kmh: 160, look: 'future', lookX: { band: '#9a6292' }, desc: '首都圈大深度广域急行铁路（GTX-A）高速通勤动车组，贯穿汉江南北大站距走廊' }),
    M({ id: 'mow-yauza', maps: ['mow'], fastStock: true, name: '81-720「亚乌扎」快速地铁车', short: '亚乌扎 100', from: 1998, to: 9999, cap: 300, price: 460, ops: 0.93, max: 8, kmh: 100, look: 'steel', lookX: { band: '#e3a812' }, desc: '1990 年代末研制的 100 km/h 不锈钢流线型地铁车，适合远郊大站距线路' }),
    M({ id: 'mow-er2', maps: ['mow'], fastStock: true, name: 'ЭР2 / ЭД4М 莫斯科市郊电车', short: 'ЭР2 市郊车', from: 1962, to: 9999, cap: 285, price: 420, ops: 0.97, life: 40, max: 10, kmh: 120, look: 'green', lookX: { body: '#2f6b3f', band: '#d8c89c' }, desc: '苏联经典绿色宽体市郊电气化列车（Электричка），最高 120 km/h' }),
    M({ id: 'mow-lastochka', maps: ['mow'], fastStock: true, name: 'ЭС2Г「燕子号」中央环线快车', short: '燕子号 MCC', from: 2016, to: 9999, cap: 275, price: 510, ops: 0.89, max: 8, kmh: 140, look: 'whiteNew', lookX: { band: '#e21a1a' }, desc: '莫斯科中央环线（MCC）专用高速市域动车组，最高 140–160 km/h' }),
    M({ id: 'mow-ivolga', maps: ['mow'], fastStock: true, name: 'ЭГ2Тв「伊沃尔加」MCD 快车', short: '伊沃尔加 MCD', from: 2019, to: 9999, cap: 290, price: 540, ops: 0.86, max: 8, kmh: 160, look: 'future', lookX: { band: '#ff6a00' }, desc: '莫斯科中央直径线（MCD）专用高速通勤动车组，宽门快启、最高 160 km/h' }),
    M({ id: 'su-11', maps: ['su', 'su2000'], fastStock: true, name: '苏州地铁 11 号线沪苏快车', short: '11 号线花桥车', from: 2023, to: 9999, cap: 255, price: 425, ops: 0.89, max: 6, kmh: 100, look: 'whiteNew', lookX: { band: '#d4a12a' }, desc: '连接苏州工业园区、昆山与上海花桥的 100 km/h 全自动 B 型车' }),
    M({ id: 'su-s120', maps: ['su', 'su2000'], fastStock: true, name: '苏州市域 120 快线车', short: '苏州市域 120', from: 2025, to: 9999, cap: 265, price: 460, ops: 0.9, max: 6, kmh: 120, look: 'paint', lookX: { band: '#0082ca' }, desc: '面向常熟、太仓与吴江等市域走廊的 120 km/h 快速列车' }),
    M({ id: 'su-s140', maps: ['su', 'su2000'], fastStock: true, name: '水乡旅游线市域动车组', short: '水乡市域 140', from: 2027, to: 9999, cap: 260, price: 495, ops: 0.89, max: 8, kmh: 140, look: 'whiteNew', lookX: { band: '#2a9d8f' }, desc: '串联淀山湖与长三角示范区的 140 km/h 市域动车组' }),
    M({ id: 'su-s160', maps: ['su', 'su2000'], fastStock: true, name: '如通苏湖市域 D 型车', short: '如通苏湖 D 型', from: 2029, to: 9999, cap: 255, price: 525, ops: 0.88, max: 8, kmh: 160, look: 'future', lookX: { band: '#1d4e89' }, desc: '贯穿苏州南北的 160 km/h 城际市域 D 型动车组' }),
    // 广州
    M({ id: 'gz-a1', maps: ['gz', 'gf'], name: '广州地铁 A1 型（西门子）', short: 'A1 型', from: 1995, to: 2004, cap: 310, price: 560, ops: 0.97, max: 6, look: 'white', desc: '1 号线引进车，白色车身配线路色带' }),
    M({ id: 'gz-l4', maps: ['gz', 'gf'], name: '广州地铁直线电机 L4 型', short: 'L4 型', from: 2005, to: 2016, cap: 240, price: 420, ops: 0.93, max: 6, kmh: 90, look: 'paint', desc: '4、5 号线直线电机车，爬坡与过弯能力强' }),
    M({ id: 'gz-a8', maps: ['gz', 'gf'], name: '广州地铁 A 型（国产 8 节）', short: '国产 A 型', from: 2010, to: 9999, cap: 310, price: 400, ops: 0.88, look: 'whiteNew', desc: '国产化 A 型车，可编 8 节' }),
    // 杭州
    M({ id: 'hz-b1', maps: ['hz'], name: '杭州地铁 B 型（1 号线）', short: '1 号线 B 型', from: 2010, to: 9999, cap: 250, price: 380, ops: 0.92, max: 6, look: 'whiteNew', desc: '杭州首批地铁车' }),
    M({ id: 'hz-a', maps: ['hz'], name: '杭州地铁 A 型', short: '杭州 A 型', from: 2017, to: 9999, cap: 310, price: 420, ops: 0.86, look: 'paint', desc: '后期线路的大运量车' }),
    // 武汉
    M({ id: 'wh-b1', maps: ['wh'], name: '武汉轨道交通 1 号线 B 型', short: '1 号线 B 型', from: 2003, to: 2014, cap: 250, price: 360, ops: 0.98, max: 6, look: 'steel', desc: '高架轻轨线的首批车辆' }),
    M({ id: 'wh-a', maps: ['wh'], name: '武汉地铁 A 型', short: '武汉 A 型', from: 2012, to: 9999, cap: 310, price: 410, ops: 0.88, look: 'whiteNew', desc: '大运量线路车型' }),
    // 深圳
    M({ id: 'sz-a1', maps: ['sz'], name: '深圳地铁 A 型（一期引进）', short: '一期 A 型', from: 2004, to: 2014, cap: 310, price: 540, ops: 0.97, max: 6, look: 'white', desc: '一期工程引进的 A 型车，6 节编组' }),
    M({ id: 'sz-a8', maps: ['sz'], name: '深圳地铁 11 号线 A 型（8 节）', short: '11 号线 A 型', from: 2016, to: 9999, cap: 310, price: 450, ops: 0.86, kmh: 120, look: 'whiteNew', desc: '机场快线用的 8 节编组快车，时速 120 km' }),
    // 香港
    M({ id: 'hk-eal-mlr', maps: ['hk'], fastStock: true, name: '九广铁路东铁电动车组（都城嘉慕）', short: '东铁电动车组', from: 1982, to: 2022, cap: 290, price: 520, ops: 1, life: 40, kmh: 120, look: 'classicLine', lookX: { body: '#e8d4a9', band: '#bc7627' }, desc: '1982 年起用于九广铁路电气化的交流电动车组' }),
    M({ id: 'hk-eal-r', maps: ['hk'], fastStock: true, name: '港铁东铁 R-Train（现代 Rotem）', short: '东铁 R-Train', from: 2021, to: 9999, cap: 315, price: 490, ops: 0.87, kmh: 120, look: 'whiteNew', lookX: { band: '#62a7cd' }, desc: '2021 年起在东铁投入运营的新一代通勤列车' }),
    M({ id: 'hk-m', maps: ['hk'], name: '港铁 M-Train（都城嘉慕）', short: 'M-Train', from: 1977, to: 1995, cap: 330, price: 520, ops: 1, life: 40, look: 'steel', lookX: { band: '#c8102e' }, desc: '修正早期系统的不锈钢车，红色色带' }),
    M({ id: 'hk-k', maps: ['hk'], name: '港铁 K-Stock（现代 Rotem）', short: 'K-Stock', from: 2001, to: 2012, cap: 330, price: 560, ops: 0.93, look: 'whiteNew', desc: '将军澳线与东涌线的新车' }),
    M({ id: 'hk-q', maps: ['hk'], name: '港铁 Q-Train（中车长客）', short: 'Q-Train', from: 2020, to: 9999, cap: 330, price: 520, ops: 0.84, look: 'paint', desc: '更新换代的新列车' }),
    // 台北
    M({ id: 'tp-c301', maps: ['tp'], name: '台北捷运 C301 型（川崎重工）', short: 'C301', from: 1994, to: 2004, cap: 290, price: 560, ops: 0.98, max: 6, look: 'steel', lookX: { band: '#1a5aa6' }, desc: '高运量系统首批车辆' }),
    M({ id: 'tp-c371', maps: ['tp'], name: '台北捷运 C371 型', short: 'C371', from: 2004, to: 2013, cap: 290, price: 520, ops: 0.92, max: 6, look: 'whiteNew', desc: '新庄线、芦洲线等的车辆' }),
    M({ id: 'tp-c381', maps: ['tp'], name: '台北捷运 C381 型', short: 'C381', from: 2012, to: 9999, cap: 290, price: 500, ops: 0.86, max: 6, look: 'paint', desc: '信义线、松山线的新车' }),
    // 柏林：定员、价格及通用替换车均为游戏参数。
    M({ id: 'be-a1', maps: ['be'], name: '柏林小断面木质电车', short: '小断面电车', from: 1900, to: 1930, cap: 130, price: 85, ops: 1.04, life: 30, max: 6, kmh: 50, look: 'wood', desc: '首线筹建期可订购的木质电动车组，性能为模拟值。' }),
    M({ id: 'be-small-steel', maps: ['be'], name: '小断面钢制电车', short: '小断面钢制车', from: 1924, to: 9999, cap: 150, price: 110, ops: 0.98, life: 40, max: 8, kmh: 70, look: 'classicLine', desc: '供既有小断面线更新的通用钢制车，参数为模拟值。' }),
    M({ id: 'be-aik', maps: ['be'], sys: 'be-large', name: '大断面适配小断面电车', short: '适配电车', from: 1923, to: 1926, cap: 130, price: 95, ops: 1.08, life: 30, max: 6, kmh: 50, look: 'wood', desc: '参考首条大断面线初期使用的改装小断面车；带适配设施，仅用于大断面，运力仍较低。参数为模拟值。' }),
    M({ id: 'be-large-steel', maps: ['be'], sys: 'be-large', name: '大断面钢制电车', short: '大断面钢制车', from: 1924, to: 9999, cap: 195, price: 145, ops: 1.04, life: 40, max: 8, kmh: 70, look: 'classicLine', desc: '1924 年起可采购的通用大断面车，较小断面车有更高定员。参数为模拟值。' }),
    // 巴黎
    M({ id: 'pa-m1', maps: ['pa'], name: '巴黎地铁 M1 木质车', short: 'M1', from: 1900, to: 1910, cap: 160, price: 100, ops: 1.05, life: 30, max: 6, kmh: 40, look: 'wood', desc: '1900 年开通时的木质车厢' }),
    M({ id: 'pa-st', maps: ['pa'], name: '巴黎地铁 Sprague-Thomson', short: 'Sprague', from: 1908, to: 1937, cap: 180, price: 120, ops: 1, life: 50, max: 6, kmh: 70, look: 'green', desc: '全钢车身，墨绿涂装，服役半个多世纪' }),
    M({ id: 'pa-mp59', maps: ['pa'], name: '巴黎地铁 MP 59（胶轮）', short: 'MP 59', from: 1956, to: 1966, cap: 210, price: 220, ops: 0.98, max: 6, look: 'classicLine', lookX: { body: '#2c5aa0', band: '#e9e5d6' }, desc: '胶轮车，加速快、噪声小' }),
    M({ id: 'pa-mf67', maps: ['pa'], name: '巴黎地铁 MF 67', short: 'MF 67', from: 1967, to: 1978, cap: 220, price: 220, ops: 0.97, max: 6, look: 'classicLine', lookX: { body: '#3c6fb4', band: '#f0eee6' }, desc: '钢轮车的大规模更新' }),
    M({ id: 'pa-mf77', maps: ['pa'], name: '巴黎地铁 MF 77', short: 'MF 77', from: 1978, to: 1990, cap: 230, price: 260, ops: 0.95, max: 6, look: 'white', desc: '白色车身，7、8、13 号线' }),
    M({ id: 'pa-mp89', maps: ['pa'], name: '巴黎地铁 MP 89（胶轮）', short: 'MP 89', from: 1995, to: 2007, cap: 230, price: 320, ops: 0.9, max: 6, look: 'whiteNew', desc: '贯通客室的胶轮车，14 号线无人驾驶' }),
    M({ id: 'pa-mf01', maps: ['pa'], name: '巴黎地铁 MF 01', short: 'MF 01', from: 2008, to: 2018, cap: 240, price: 340, ops: 0.86, max: 6, look: 'whiteNew', desc: '钢轮线路的新一代车' }),
    M({ id: 'pa-mp14', maps: ['pa'], name: '巴黎地铁 MP 14', short: 'MP 14', from: 2019, to: 9999, cap: 240, price: 380, ops: 0.78, max: 8, look: 'future', desc: '全自动运行的胶轮车' }),
    // 伦敦
    M({ id: 'ld-steam', maps: ['ld'], name: '大都会铁路蒸汽列车', short: '蒸汽列车', from: 1860, to: 1906, cap: 150, price: 90, ops: 1.25, life: 20, max: 6, kmh: 40, look: 'wood', lookX: { body: '#6b3a2a' }, desc: '煤烟弥漫的隧道里跑的木质车厢，1905 年起被电气列车取代' }),
    M({ id: 'ld-padded', maps: ['ld'], name: '深层地铁“软包车厢”', short: '软包车厢', from: 1890, to: 1910, cap: 110, price: 80, ops: 1.1, life: 25, max: 4, kmh: 40, look: 'wood', desc: '世界第一批深层地铁电动车，窗户极小，乘客戏称为软包病房' }),
    M({ id: 'ld-gate', maps: ['ld'], name: '门式车厢（1906 型）', short: '门式车厢', from: 1906, to: 1924, cap: 150, price: 100, ops: 1.05, life: 30, max: 6, kmh: 50, look: 'wood', lookX: { body: '#7a2e2a' }, desc: '车厢两端的铁栅门由专人开关，每站要花很长时间' }),
    M({ id: 'ld-std', maps: ['ld'], name: '标准型车（1923 型）', short: '标准型', from: 1923, to: 1938, cap: 170, price: 120, ops: 1, life: 35, max: 7, kmh: 60, look: 'classicLine', lookX: { body: '#a11e22', band: '#e7dcc4' }, desc: '气动车门的深红色车厢，服役到 1960 年代' }),
    M({ id: 'ld-38', maps: ['ld'], name: '1938 型车', short: '1938 型', from: 1938, to: 1959, cap: 190, price: 150, ops: 0.98, life: 40, max: 7, kmh: 70, look: 'classicLine', lookX: { body: '#a11e22', band: '#e7dcc4' }, desc: '流线型车头，电机藏在地板下，被视为深层地铁的经典' }),
    M({ id: 'ld-59', maps: ['ld'], name: '1959 / 1967 型铝合金车', short: '铝合金车', from: 1959, to: 1983, cap: 200, price: 230, ops: 0.96, life: 40, max: 8, kmh: 70, look: 'steel', lookX: { band: '#c8102e' }, desc: '银色车身；1967 型用于维多利亚线，是世界最早的自动驾驶地铁之一' }),
    M({ id: 'ld-s60', maps: ['ld'], name: '大都会线 A60 型', short: 'A60', from: 1960, to: 1990, cap: 240, price: 260, ops: 0.96, life: 50, max: 8, kmh: 80, look: 'steel', desc: '地下浅埋线路用的大断面车，车内可以站很多人' }),
    M({ id: 'ld-92', maps: ['ld'], name: '1992 / 1996 型车', short: '1996 型', from: 1992, to: 2008, cap: 220, price: 340, ops: 0.9, life: 35, max: 8, kmh: 90, look: 'whiteNew', lookX: { band: '#c8102e' }, desc: '红白蓝涂装，朱比利线延伸段用的是自动驾驶版本' }),
    M({ id: 'ld-dlr', maps: ['ld'], name: '码头区轻轨 B 型', short: '轻轨 B 型', from: 1991, to: 9999, cap: 180, price: 260, ops: 0.82, life: 30, max: 4, kmh: 80, look: 'paint', desc: '无人驾驶的小型轻轨车，便宜，但运力有限' }),
    M({ id: 'ld-s', maps: ['ld'], name: 'S 型车（S Stock）', short: 'S 型车', from: 2009, to: 9999, cap: 270, price: 420, ops: 0.84, life: 35, max: 8, kmh: 100, look: 'whiteNew', lookX: { band: '#c8102e' }, desc: '贯通客室、空调，用于大都会线、区域线与内环线' }),
    M({ id: 'ld-345', maps: ['ld'], name: '伊丽莎白线 345 型', short: '345 型', from: 2017, to: 9999, cap: 340, price: 520, ops: 0.84, life: 35, max: 8, kmh: 140, look: 'paint', lookX: { band: '#6950a1' }, desc: '200 米长的大容量列车，时速 140 公里' }),
    // 上海
    M({ id: 'sh-ac01', maps: ['sh'], name: '上海地铁 AC01 型（德国制造）', short: 'AC01', from: 1993, to: 1999, cap: 310, price: 600, ops: 0.98, look: 'white', lookX: { band: '#d52b1e' }, desc: '1 号线首批引进车' }),
    M({ id: 'sh-a', maps: ['sh'], name: '上海地铁 A 型（国产化）', short: '上海 A 型', from: 2003, to: 9999, cap: 310, price: 420, ops: 0.9, look: 'whiteNew', desc: '国产化后的大运量车' }),
    M({ id: 'sh-16', maps: ['sh'], name: '上海地铁 16 号线快车型', short: '16 号线快车', from: 2013, to: 9999, cap: 300, price: 480, ops: 0.9, kmh: 120, look: 'paint', desc: '最高 120 km/h 的郊区快线车' }),
    // 北京
    M({ id: 'bj-dk', maps: ['bj'], name: '北京地铁 DK 系列（长春客车厂）', short: 'DK 系列', from: 1969, to: 2000, cap: 240, price: 200, ops: 1, max: 6, look: 'classicLine', desc: '1 号线、环线的早期国产车' }),
    M({ id: 'bj-sfm04', maps: ['bj'], name: '北京地铁 SFM04 型', short: 'SFM04', from: 2002, to: 2008, cap: 250, price: 340, ops: 0.96, max: 6, look: 'steel', desc: '13 号线、八通线的不锈钢车' }),
    M({ id: 'bj-b', maps: ['bj'], name: '北京地铁 B 型（4 号线等）', short: '北京 B 型', from: 2008, to: 9999, cap: 250, price: 360, ops: 0.9, look: 'whiteNew', desc: '奥运前后新线的车型' }),
    M({ id: 'bj-a', maps: ['bj'], name: '北京地铁 A 型（6 号线、14 号线）', short: '北京 A 型', from: 2012, to: 9999, cap: 310, price: 420, ops: 0.88, look: 'paint', desc: '大运量干线车' }),
    // 东京
    M({ id: 'tk-1000', maps: ['tk'], name: '东京地下铁道 1000 形', short: '1000 形', from: 1927, to: 1938, cap: 170, price: 120, ops: 1, life: 40, max: 6, kmh: 50, look: 'classicLine', lookX: { era: 'early', body: '#f2b100', band: '#3a3634' }, desc: '银座线开通时的黄色车' }),
    M({ id: 'tk-300', maps: ['tk'], name: '营团 300 形（丸之内线）', short: '300 形', from: 1953, to: 1962, cap: 210, price: 200, ops: 1, max: 6, look: 'classicLine', lookX: { body: '#d13a33', band: '#f2f0e6' }, desc: '红色车身配白带' }),
    M({ id: 'tk-2000', maps: ['tk'], name: '营团 2000 形（银座线）', short: '2000 形', from: 1958, to: 1968, cap: 200, price: 190, ops: 1, max: 6, look: 'classicLine', lookX: { body: '#f5b301', band: '#5a4a2c' }, desc: '银座线的黄色车' }),
    M({ id: 'tk-5000', maps: ['tk'], name: '营团 5000 系（不锈钢）', short: '5000 系', from: 1964, to: 1981, cap: 250, price: 260, ops: 0.97, look: 'steel', desc: '东西线等的不锈钢车' }),
    M({ id: 'tk-01', maps: ['tk'], name: '营团 01 系', short: '01 系', from: 1983, to: 1997, cap: 220, price: 300, ops: 0.94, max: 6, look: 'steel', desc: '银座线的新一代车' }),
    M({ id: 'tk-05', maps: ['tk'], name: '营团 05 系', short: '05 系', from: 1988, to: 2004, cap: 250, price: 320, ops: 0.92, look: 'steel', desc: '东西线的铝合金车' }),
    M({ id: 'tk-10000', maps: ['tk'], name: '东京地铁 10000 系', short: '10000 系', from: 2006, to: 2016, cap: 250, price: 380, ops: 0.88, look: 'whiteNew', desc: '有乐町线、副都心线' }),
    M({ id: 'tk-n1000', maps: ['tk'], name: '东京地铁 1000 系（复古涂装）', short: '新 1000 系', from: 2012, to: 2017, cap: 220, price: 360, ops: 0.86, max: 6, look: 'paint', lookX: { body: '#f2b100', band: '#3a3634' }, desc: '银座线的复古黄色新车' }),
    M({ id: 'tk-13000', maps: ['tk'], name: '东京地铁 13000 系', short: '13000 系', from: 2016, to: 9999, cap: 250, price: 400, ops: 0.84, look: 'paint', desc: '日比谷线的新车' }),
    // 天津 / 重庆专属车型（v3.97，移植自社区版 Starry 1.6）：市域快轨与跨座式单轨分别配车
    M({ id: 'cq-b', maps: ['cq'], name: '重庆地铁 B 型车（1 号线）', short: '重庆 B 型', from: 2010, to: 9999, cap: 250, price: 360, ops: 0.92, max: 6, look: 'whiteNew', lookX: { band: '#e4002b' }, desc: '2011 年 1 号线通车时的 6 节 B 型车，6 号线早期也用 B 型车' }),
        M({ id: 'cd-b', maps: ['cd','cd2000'], name: '成都地铁 B 型车（1、2 号线）', short: '成都 B 型', from: 2008, to: 9999, cap: 250, price: 360, ops: 0.92, max: 6, look: 'whiteNew', lookX: { band: '#2a66c2' }, desc: '2010 年 1 号线通车时的 6 节 B 型车，2 号线也用同一车型' }),
    M({ id: 'cd-a', maps: ['cd','cd2000'], name: '成都地铁 A 型车', short: '成都 A 型', from: 2014, to: 9999, cap: 310, price: 400, ops: 0.88, max: 8, look: 'whiteNew', lookX: { band: '#e4007f' }, desc: '3、4、7 号线以后的大运量 A 型车，7 号线环线为 8 节编组' }),
    M({ id: 'cd-a18', maps: ['cd','cd2000'], name: '18 号线 A 型快车', short: '18 号线快车', from: 2019, to: 9999, cap: 300, price: 480, ops: 0.9, max: 8, kmh: 120, look: 'paint', lookX: { band: '#00578a' }, desc: '通往天府新区与天府国际机场的 18 号线用的 8 节 A 型车，站距大、速度快' }),
    M({ id: 'cd-auto', maps: ['cd','cd2000'], name: '全自动运行列车（9 号线）', short: '9 号线无人驾驶', from: 2019, to: 9999, cap: 310, price: 520, ops: 0.8, max: 8, look: 'future', lookX: { band: '#e0b74b' }, desc: '2020 年 9 号线通车时成都第一批全自动运行的 8 节 A 型车' }),
    M({ id: 'cq-as', maps: ['cq'], name: '重庆地铁 As 型车', short: '重庆 As 型', from: 2016, to: 9999, cap: 290, price: 420, ops: 0.88, max: 8, kmh: 100, look: 'whiteNew', lookX: { band: '#7a4b9c' }, desc: '5、10 号线以后的 As 型车，车宽 3 m、车身比 A 型短，8 节编组，最高 100 km/h，适合坡大弯多的山城线路' }),
    M({ id: 'cq-mono2', maps: ['cq', 'wu', 'wu27', 'wutl'], sys: 'mono', name: '跨座式单轨车（2 号线，日立技术）', short: '2 号线单轨', from: 2000, to: 2018, cap: 150, price: 300, ops: 0.95, life: 30, max: 6, kmh: 75, look: 'paint', lookX: { body: '#e9eef0', band: '#00a651' }, desc: '2005 年 2 号线通车时的跨座式单轨车，长春客车厂引进日立技术制造，橡胶轮跨在轨道梁上行驶，爬坡和过弯能力强、噪声小；起初 4 节编组，后来加长到 6 节' }),
    M({ id: 'cq-mono3', maps: ['cq', 'wu', 'wu27', 'wutl'], sys: 'mono', name: '跨座式单轨车（3 号线，国产化）', short: '3 号线单轨', from: 2010, to: 9999, cap: 155, price: 320, ops: 0.9, max: 8, kmh: 75, look: 'whiteNew', lookX: { band: '#0072bc' }, desc: '2011 年 3 号线通车时的国产化单轨车，后来改为 8 节编组；3 号线是世界上运营里程最长的跨座式单轨线路之一' }),
    M({ id: 'wu-mono', maps: ['wu', 'wu27', 'wutl'], sys: 'mono', name: '芜湖跨座式单轨车（中车浦镇庞巴迪）', short: '芜湖单轨', from: 2018, to: 9999, cap: 155, price: 310, ops: 0.86, max: 8, kmh: 80, look: 'whiteNew', lookX: { band: '#e4002b' }, desc: '芜湖轨道交通 1、2 号线采用的全自动无人驾驶跨座式单轨列车（Innovia 300 平台），中车浦镇庞巴迪在芜湖本地生产，爬坡与小半径过弯能力强、噪声低，支持 4–8 节编组，最高时速 80 km/h' }),
    M({ id: 'tj-jinbin', maps: ['tj', 'tj2004'], name: '津滨轻轨', short: '津滨轻轨', from: 2004, to: 9999, cap: 235, price: 390, ops: 0.95, max: 6, kmh: 80, look: 'steel', lookX: { band: '#2078b5' }, desc: '津滨轻轨接手剧本的初期列车，性能与经费为游戏设定。' }),
    M({ id: 'tj-dk', maps: ['tj', 'tj2004'], name: '天津地铁早期电动车（长春客车厂）', short: '早期车', from: 1980, to: 2001, cap: 220, price: 200, ops: 1.02, life: 30, max: 4, kmh: 80, look: 'classicLine', desc: '1984 年旧地铁全线通车时的国产电动车，4 节编组' }),
    M({ id: 'tj-b', maps: ['tj', 'tj2004'], name: '天津地铁 B 型车（1 号线）', short: '天津 B 型', from: 2005, to: 9999, cap: 250, price: 360, ops: 0.92, max: 6, look: 'whiteNew', desc: '2006 年 1 号线通车时的 B 型车，6 节编组' }),
    M({ id: 'tj-rapid100', maps: ['tj', 'tj2004'], sys: 'rapid', name: '津滨快线 B 型车（长春客车厂）', short: '津滨快车', from: 2000, to: 2018, cap: 230, price: 380, ops: 1, life: 30, max: 6, kmh: 100, look: 'steel', lookX: { band: '#0f6eb6' }, desc: '津滨轻轨（今 9 号线）一类快线用的 B 型车，最高 100 km/h' }),
    M({ id: 'tj-rapid120', maps: ['tj', 'tj2004'], sys: 'rapid', name: '市域快线 B 型车（120 km/h）', short: '市域 120', from: 2010, to: 9999, cap: 230, price: 420, ops: 0.95, max: 8, kmh: 120, look: 'whiteNew', lookX: { band: '#0f6eb6' }, desc: '市域线路用的快速 B 型车，最高 120 km/h' }),
    M({ id: 'tj-rapid160', maps: ['tj', 'tj2004'], sys: 'rapid', name: '市域 D 型车（160 km/h）', short: '市域 D 型', from: 2019, to: 9999, cap: 230, price: 480, ops: 0.9, max: 8, kmh: 160, look: 'future', lookX: { band: '#0f6eb6' }, desc: '为京津冀市域快线研制的 D 型车，最高 160 km/h，站距大的线路才开得出速度' }),
    // 上游 v3.1.1 补齐车型（#18）：迈阿密、南京、广佛/佛山、五城轻轨/有轨电车
    M({ id: 'mi-budd', maps: ['mi'], name: '迈阿密地铁不锈钢列车（巴德）', short: '巴德车', from: 1983, to: 2017, cap: 260, price: 330, ops: 0.98, life: 35, max: 6, look: 'steel', lookX: { band: '#f37021' }, desc: '高架地铁开通时的不锈钢车厢，车身两侧是橙绿色带，两节一组编组' }),
    M({ id: 'mi-hitachi', maps: ['mi'], name: '迈阿密地铁新一代列车（日立）', short: '日立车', from: 2017, to: 9999, cap: 270, price: 420, ops: 0.86, max: 6, look: 'whiteNew', lookX: { band: '#00a651' }, desc: '2017 年起替换旧车的新一代列车，有空调和车厢内的动态线路图' }),
    M({ id: 'nj-a1', maps: ['nj', 'njall', 'msnj', 'msnj2027'], name: '南京地铁 A 型（阿尔斯通·浦镇）', short: '一号线 A 型', from: 2005, to: 2014, cap: 310, price: 540, ops: 0.96, max: 6, look: 'white', lookX: { band: '#3a8dde' }, desc: '1 号线开通时的 A 型车，6 节编组，由阿尔斯通与南京浦镇合作生产' }),
    M({ id: 'nj-a2', maps: ['nj', 'njall', 'msnj', 'msnj2027'], name: '南京地铁 A 型（国产化）', short: '国产 A 型', from: 2010, to: 9999, cap: 310, price: 420, ops: 0.89, look: 'whiteNew', desc: '南京浦镇生产的国产化 A 型车，2 号线、3 号线等主干线都在用' }),
    M({ id: 'nj-b', maps: ['nj', 'njall', 'msnj', 'msnj2027'], name: '南京地铁郊区线 B 型快车', short: '郊区快车', from: 2014, to: 9999, cap: 240, price: 400, ops: 0.88, kmh: 100, max: 6, look: 'paint', desc: '机场线等郊区线路用的 B 型车，最高时速 100 km' }),
    M({ id: 'fs-gf-b', maps: ['gf', 'gffs', 'gz'], name: '广佛线 B 型车', short: '广佛 B 型', from: 2010, to: 9999, cap: 250, price: 360, ops: 0.9, max: 6, look: 'whiteNew', lookX: { band: '#b5bd00' }, desc: '广佛线开通时的 4 节 B 型车，车身是黄绿色带，跨城运营' }),
    M({ id: 'fs-a3', maps: ['gf', 'gffs'], name: '佛山地铁 A 型（3 号线）', short: '3 号线 A 型', from: 2021, to: 9999, cap: 310, price: 410, ops: 0.86, look: 'whiteNew', lookX: { band: '#0f7ac6' }, desc: '贯穿禅城、新城与顺德的 3 号线使用的 6 节 A 型车' }),
    M({ id: 'hk-lrv1', maps: ['hk'], sys: 'lrt', name: '香港轻铁一期车（康明）', short: '一期轻铁车', from: 1984, to: 1997, cap: 200, price: 300, ops: 1, life: 30, max: 2, kmh: 70, look: 'white', lookX: { band: '#d3a809' }, desc: '1988 年轻铁通车时的单节铰接车，白色车身配黄色腰带，可以两节连挂' }),
    M({ id: 'hk-lrv2', maps: ['hk'], sys: 'lrt', name: '香港轻铁二期车（川崎重工）', short: '二期轻铁车', from: 1992, to: 9999, cap: 200, price: 320, ops: 0.95, max: 2, kmh: 70, look: 'steel', lookX: { band: '#d3a809' }, desc: '1990 年代增购的轻铁车，用在天水围支线' }),
    M({ id: 'hk-lrv-new', maps: ['hk'], sys: 'lrt', name: '香港轻铁新一代车（中车）', short: '新轻铁车', from: 2021, to: 9999, cap: 210, price: 340, ops: 0.86, max: 2, kmh: 70, look: 'whiteNew', lookX: { band: '#d3a809' }, desc: '替换一期车的新一代轻铁车，空调与乘客信息更好' }),
    M({ id: 'sy-variotram', maps: ['sy'], sys: 'lrt', name: 'Variotram 轻轨车（阿德特兰兹）', short: 'Variotram', from: 1997, to: 2015, cap: 200, price: 300, ops: 1, life: 30, max: 2, kmh: 70, look: 'white', lookX: { band: '#e4002b' }, desc: '1997 年轻轨通车时的低地板铰接车' }),
    M({ id: 'sy-urbos', maps: ['sy'], sys: 'lrt', name: 'Urbos 3 轻轨车（CAF）', short: 'Urbos 3', from: 2014, to: 9999, cap: 220, price: 330, ops: 0.9, max: 2, kmh: 70, look: 'whiteNew', lookX: { band: '#e4002b' }, desc: '内西轻轨换上的新车，后来也用在帕拉马塔' }),
    M({ id: 'sy-citadis', maps: ['sy'], sys: 'lrt', name: 'Citadis X05 轻轨车（阿尔斯通）', short: 'Citadis X05', from: 2019, to: 9999, cap: 225, price: 340, ops: 0.86, max: 2, kmh: 70, look: 'future', lookX: { band: '#e4002b' }, desc: '乔治街轻轨的车，两列连挂约 450 人，市中心一段用地面供电' }),
    M({ id: 'sg-cx100', maps: ['sg'], sys: 'lrt', name: '轻轨 C801（庞巴迪 CX-100）', short: 'C801', from: 1995, to: 9999, cap: 105, price: 250, ops: 0.95, life: 30, max: 2, kmh: 60, look: 'white', lookX: { band: '#748477' }, desc: '武吉班让轻轨的全自动胶轮车，车身小、转弯半径小' }),
    M({ id: 'sg-crystal', maps: ['sg'], sys: 'lrt', name: '轻轨 C810（三菱 Crystal Mover）', short: 'C810', from: 2003, to: 9999, cap: 105, price: 260, ops: 0.9, max: 2, kmh: 70, look: 'whiteNew', lookX: { band: '#748477' }, desc: '盛港、榜鹅轻轨的全自动胶轮车，2016 年起两节连挂' }),
    M({ id: 'pa-tfs', maps: ['pa'], tram: true, sys: 'tram', name: 'TFS 标准有轨电车（阿尔斯通）', short: 'TFS', from: 1990, to: 2012, cap: 180, price: 280, ops: 1, life: 30, max: 2, kmh: 70, look: 'white', lookX: { band: '#5bb5e0' }, desc: '法国标准有轨电车，T1 通车时的车，中间段为低地板' }),
    M({ id: 'pa-citadis302', maps: ['pa'], tram: true, sys: 'tram', name: 'Citadis 302 有轨电车（阿尔斯通）', short: 'Citadis 302', from: 2003, to: 9999, cap: 200, price: 300, ops: 0.92, max: 4, kmh: 80, look: 'steel', lookX: { band: '#5bb5e0' }, desc: '全低地板的五模块电车，用在 T2 等郊区线' }),
    M({ id: 'pa-citadis402', maps: ['pa'], tram: true, sys: 'tram', name: 'Citadis 402 有轨电车（阿尔斯通）', short: 'Citadis 402', from: 2006, to: 9999, cap: 300, price: 380, ops: 0.88, max: 5, kmh: 80, look: 'whiteNew', lookX: { band: '#5bb5e0' }, desc: '元帅大道 T3 的长编组电车，约 43 m、300 人' }),
    M({ id: 'ld-dlr-p86', maps: ['ld'], sys: 'lrt', name: '码头区轻轨 P86 型（约克）', short: 'P86', from: 1984, to: 1995, cap: 170, price: 240, ops: 1, life: 25, max: 3, kmh: 80, look: 'paint', lookX: { body: '#e21836', band: '#1d1d1b' }, desc: '1987 年通车时的第一批无人驾驶轻轨车，红色车身，单节运行' }),
    M({ id: 'ld-dlr-b90', maps: ['ld'], sys: 'lrt', name: '码头区轻轨 B90 型（BN）', short: 'B90', from: 1991, to: 9999, cap: 180, price: 260, ops: 0.9, max: 3, kmh: 80, look: 'paint', lookX: { body: '#e21836', band: '#1d1d1b' }, desc: '延伸到银行与贝克顿时增购的车，2011 年起三节连挂' }),
    M({ id: 'ld-dlr-b07', maps: ['ld'], sys: 'lrt', name: '码头区轻轨 B2007 型（庞巴迪）', short: 'B2007', from: 2007, to: 9999, cap: 190, price: 280, ops: 0.85, max: 3, kmh: 80, look: 'whiteNew', lookX: { band: '#00a4a7' }, desc: '为奥运与三节编组增购的新车' }),
    // 京阪神单轨与新交通（AGT）车型
    M({ id: 'os-mono-1000', maps: ['os'], sys: 'mono', name: '大阪单轨 1000 系', short: '1000 系', from: 1990, to: 2018, cap: 150, price: 320, ops: 0.94, life: 32, max: 6, kmh: 75, look: 'white', lookX: { band: '#0068b7' }, desc: '大阪单轨开业以来的 4–6 节跨座式单轨主力列车' }),
    M({ id: 'os-mono-3000', maps: ['os'], sys: 'mono', name: '大阪单轨 3000 系', short: '3000 系', from: 2018, to: 9999, cap: 155, price: 350, ops: 0.86, max: 8, kmh: 80, look: 'whiteNew', lookX: { band: '#d4537e' }, desc: '新一代跨座式单轨列车，加速更平顺、车厢更宽敞' }),
    M({ id: 'os-agt-2000', maps: ['os'], sys: 'lrt', name: '新交通 2000 型（港岛线 / 南港）', short: '新交通 2000 型', from: 1981, to: 9999, cap: 100, price: 250, ops: 0.88, life: 30, max: 6, kmh: 70, look: 'whiteNew', lookX: { band: '#00a0de' }, desc: '大阪南港港城线与神户港岛线/六甲岛线使用的胶轮导轨全自动新交通列车' }),
  ];
  // 始终保留原文，交给共享翻译层显示，切换语言后可恢复且不改存档。
  F.nameOf = function (m) { return m.name; };
  F.shortOf = function (m) { return m.short; };
  F.descOf = function (m) { return m.desc; };
  const BY = new Map(MODELS.map(function (m) { return [m.id, m]; }));
  F.model = function (id) { return BY.get(id) || BY.get('gen-a'); };
  // 车型所属制式（v3.93）：优先读 sys 字段（Starry 式），兼容旧的 tram:true / bus:true 标记。
  // 新车型只需写 sys:'tram'|'bus'，不必再加布尔标记；旧车型与旧存档不受影响。
  F.sysOfModel = function (m) {
    if (!m) return 'metro';
    if (m.sys && CM.Metro && CM.Metro.systemId({ sys: m.sys }) === m.sys) return m.sys;
    return m.bus ? 'bus' : (m.tram ? 'tram' : 'metro');
  };
  const matchSys = function (m, sys) { return F.sysOfModel(m) === (sys || 'metro'); };
  // 车型与服务等级的适配（v5.71）：grades 为白名单、noGrades 为黑名单；
  // 例如铰接车禁止上 B4 城际高速全座线，25 米双铰接仅限 B3 全封闭 BRT 走廊。
  F.modelAllowsGrade = function (m, gradeId) {
    if (!m || !gradeId) return true;
    if (m.grades && m.grades.indexOf(gradeId) < 0) return false;
    if (m.noGrades && m.noGrades.indexOf(gradeId) >= 0) return false;
    return true;
  };
  F.gradeOfLine = function (L) {
    const g = CM.Metro && CM.Metro.sysGrade ? CM.Metro.sysGrade(L) : null;
    return g && g.id;
  };
  F.modelAllowsLine = function (m, L) {
    return !L || F.modelAllowsGrade(m, F.gradeOfLine(L));
  };
  // 本城当年可以买的车型（本城真实车型在前）
  F.available = function (mapId, y, sys) {
    return MODELS.filter(function (m) { return matchSys(m, sys) && y >= m.from && y <= m.to && (!m.maps || m.maps.indexOf(mapId) >= 0); }).sort(function (a, b) { return (a.maps ? 0 : 1) - (b.maps ? 0 : 1) || b.from - a.from; });
  };
  // 本城以后才开放的车型（按开放年份，同年本城车型在前）：购车界面与车队总览提前展示
  F.upcoming = function (mapId, y, sys) {
    return MODELS.filter(function (m) { return matchSys(m, sys) && m.from > y && (!m.maps || m.maps.indexOf(mapId) >= 0); }).sort(function (a, b) { return a.from - b.from || (a.maps ? 0 : 1) - (b.maps ? 0 : 1); });
  };
  // 推荐车型（随线配车用）：本城当年最新的真实车型，没有则用通用车型里最新的
  // need：线路运行速度超过 80 km/h 时，车型的最高速度不能低于它（v2.5）
  // gradeId：服务等级（B1–B4 / T1–T3 / M1–M3），按车型的 grades / noGrades 过滤（v5.71）
  // 4 档购车偏好（经济/均衡/大运量/高速）
  F.BUY_PREFS = [
    ['econ', '经济省钱'],
    ['bal', '均衡推荐'],
    ['cap', '大运量优先'],
    ['speed', '高速优先'],
  ];
  F.recommend = function (mapId, y, need, sys, gradeId, pref) {
    const a = F.available(mapId, y, sys).filter(function (m) { return F.modelAllowsGrade(m, gradeId); });
    if (a.length) {
      const p = pref || (CM.game && CM.game.fleet && CM.game.fleet.buyPref) || 'bal';
      const cand = need > 0 ? a.filter(function (m) { return m.kmh >= need; }) : a;
      const pool = (cand.length ? cand : a).filter(function (m) { return m.id !== 'tram-tour'; });
      const list = pool.length ? pool : (cand.length ? cand : a);
      if (p === 'econ') {
        const s = list.slice().sort(function (x, y2) { return ((x.ops || 1) / Math.max(1, x.cap || 1)) - ((y2.ops || 1) / Math.max(1, y2.cap || 1)) || (x.cost || 1) - (y2.cost || 1); });
        return s[0];
      }
      if (p === 'cap') {
        const s = list.slice().sort(function (x, y2) { return (y2.cap || 0) - (x.cap || 0) || (y2.from || 0) - (x.from || 0); });
        return s[0];
      }
      if (p === 'speed') {
        const s = list.slice().sort(function (x, y2) { return (y2.kmh || 0) - (x.kmh || 0) || (y2.from || 0) - (x.from || 0); });
        return s[0];
      }
    }
    if (sys === 'tram' || sys === 'bus') {
      const cand = a.filter(function (m) { return (!need || m.kmh >= need); });
      const pool = (cand.length ? cand : a).filter(function (m) { return m.id !== 'tram-tour'; });
      const list = pool.length ? pool : (cand.length ? cand : a);
      if (list.length) {
        list.sort(function (x, y2) { return (x.kmh - y2.kmh) || (y2.from - x.from); });
        return list[0];
      }
    }
    if (need > 80) { const fast = a.filter(function (m) { return m.kmh >= need; }); if (fast.length) return fast[0]; }
    const pick = a.find(function (m) { return !m.fastStock; });
    if (pick) return pick;
    const fallback = { tram: 'tram-classic', bus: 'bus-standard', intercity: 'ic-crh1a', hsr: 'hsr-crh380' }[sys] || 'gen-early';
    return BY.get(fallback);  };
  // 跨线车队自动重平衡：把同公司、同制式富余线路的列车自动调配给缺车线路（严格按 coId + sys 隔离，绝不跨公司或跨制式串调）
  F.rebalance = function (g) {
    if (!g || !g.fleet || !g.net || !g.net.lines) return { moved: 0, groups: 0 };
    const MM = CM.Metro, lines = g.net.lines, fl = g.fleet;
    const groupKey = function (lid) {
      const L = lines[lid];
      if (!L) return null;
      return (L.coId != null ? L.coId : 0) + '|' + (MM && MM.sysOf ? MM.sysOf(L) : 'metro');
    };
    const groups = new Map();
    for (const lid in lines) {
      const L = lines[lid];
      if (!L || L.rail) continue;
      if (fl.ops && fl.ops[lid] && fl.ops[lid].mode === 'manual') continue;
      const k = groupKey(lid);
      if (!groups.has(k)) groups.set(k, []);
      const info = F.lineInfo(g, lid) || [];
      for (const s of info) {
        if (!s || !s.rt) continue;
        const surplus = Math.max(0, s.avail - Math.max(s.peakNeed, 1));
        const deficit = Math.max(0, s.peakNeed - s.avail);
        groups.get(k).push({ lid: lid, L: L, svc: s.svc || null, s: s, surplus: surplus, deficit: deficit });
      }
    }
    let moved = 0;
    for (const [, list] of groups) {
      const donors = list.filter(function (x) { return x.surplus > 0; }).sort(function (a, b) { return b.surplus - a.surplus; });
      const needs = list.filter(function (x) { return x.deficit > 0; }).sort(function (a, b) { return b.deficit - a.deficit; });
      for (const nd of needs) {
        let left = nd.deficit;
        for (const dn of donors) {
          if (left <= 0 || dn.surplus <= 0) continue;
          const pool = F.trainsOf(g, dn.lid).filter(function (t) {
            if (dn.svc && t.svc !== dn.svc) return false;
            if (!dn.svc && t.svc) return false;
            const m = F.model(t.model);
            if (!m) return false;
            if (t.cars > (nd.s.maxCars || 8)) return false;
            if (nd.s.rt.kmh && m.kmh < nd.s.rt.kmh) return false;
            return true;
          });
          if (!pool.length) continue;
          const take = Math.min(left, dn.surplus, pool.length);
          const ids = pool.slice(0, take).map(function (t) { return t.id; });
          F.move(g, ids, nd.lid, nd.svc);
          left -= take; dn.surplus -= take; moved += take;
        }
      }
    }
    if (moved > 0) {
      g.opsVersion++; g.touch();
      if (g.model && g.model.wake) g.model.wake(2);
    }
    return { moved: moved, groups: groups.size };
  };
  // 线路运行速度能否选用：地铁 80 km/h 及以下不限车型；轻轨类（电车/公交）每一档都要求当年买得到跑得动的车
  F.speedOpen = function (mapId, y, kmh, sys) {
    // 制式速度上限由 CFG.systems 声明（v3.93）：超过上限的档位直接判为不可选，不再散落硬编码。
    const meta = CM.CFG && CM.CFG.systems && CM.CFG.systems[sys || 'metro'];
    if (meta && meta.maxKmh && kmh > meta.maxKmh) return { ok: false, year: null };
    if (kmh > 120 && !(meta && meta.maxKmh >= kmh)) return { ok: false, year: null };
    if (sys === 'tram' || sys === 'bus') {
      if (F.available(mapId, y, sys).some(function (m) { return m.kmh >= kmh; })) return { ok: true };
      const later = F.upcoming(mapId, y, sys).filter(function (m) { return m.kmh >= kmh; });
      return { ok: false, year: later.length ? later[0].from : null };
    }
    if (kmh <= 80 || F.available(mapId, y, sys).some(function (m) { return m.kmh >= kmh; })) return { ok: true };
    const later = F.upcoming(mapId, y, sys).filter(function (m) { return m.kmh >= kmh; });
    return { ok: false, year: later.length ? later[0].from : null };
  };
  // 列车能否在这条路线上运行：编组不超过站台，最高速度不低于线路运行速度（只对高于 80 km/h 的线路要求）
  // 地铁只有超过 80 km/h 的线路才挑车；轻轨类每一档都要挑车（车型最高速度低于线路速度就上不了线）
  const tooSlow = function (t, rt) {
    const m = F.model(t.model), k = m.kmh;
    if (rt.line && !F.modelAllowsLine(m, rt.line)) return true;   // 车型与线路服务等级不适配（v5.71）
    return (rt.tram || rt.bus || (rt.sys === 'bus')) ? k < rt.kmh : (rt.kmh > 80 && k < rt.kmh);
  };
  // 某年代的车型（旧存档与开局既有线路的车队）：当年可买的推荐车型；早于所有车型时取最早的通用车
  F.eraModel = function (mapId, y) {
    const a = F.available(mapId, y).find(function (m) { return !m.fastStock; }); if (a) return a;
    const own = MODELS.filter(function (m) { return !m.fastStock && (!m.maps || m.maps.indexOf(mapId) >= 0) && m.from <= y; }).sort(function (a, b) { return b.from - a.from; });
    return own[0] || BY.get('gen-early');
  };
  // 价格：每节价格 × 节数 × 本城造价水平 × 当年造价指数
  const scale = function () { return (CFG.cost.station.underground.M || 25000) / 25000; };
  F.price = function (g, m, cars, y) { return m.price * cars * scale() * g.econ.costIndex(y || g.clock.y); };
  const ageY = function (g, t) { return Math.max(0, (g.ym() - (t.bought || g.ym())) / 12); };
  F.age = ageY;
  // 残值：买价的 75% 起，按设计寿命直线折旧，最低 8%（买了马上卖也要损失约四分之一）
  F.residual = function (g, t) { const m = F.model(t.model); return (t.cost || 0) * Math.max(0.08, 0.75 * (1 - ageY(g, t) / m.life)); };
  F.opsF = function (g, t) { const m = F.model(t.model); return m.ops * (ageY(g, t) > m.life ? 1.25 : 1); };
  F.capOf = function (t) { return F.model(t.model).cap * t.cars; };

  // ---------------- 交路（线路的运营方向）与车队计划 ----------------
  // 普通线路与支线：每条路线一个全程交路（以终点站标识）；环线：顺行 cw、逆行 ccw 两个交路；玩家加开的交路以 v 开头（环线另带方向）
  F.svcId = function (rt, d) { if (rt.svc) return rt.loop ? rt.svc + (d ? ':ccw' : ':cw') : rt.svc; return rt.loop ? (d ? 'ccw' : 'cw') : rt.stIds[rt.stIds.length - 1]; };
  F.svcName = function (rt, d) { return rt.loop ? rt.label + (d ? '（逆行）' : '（顺行）') : rt.label; };
  const routesOfLine = function (C) { const m = new Map(); C.routes.forEach(function (rt, r) { let a = m.get(rt.lineId); if (!a) m.set(rt.lineId, a = []); a.push(r); }); return m; };
  // 列车所在的交路：环线按方向；其他按终点站，终点改了（延长）就找经过原终点的路线，再找不到视为失去交路，退回车辆段
  const placeOf = function (C, rs, t, merges) {
    const r0 = C.routes[rs[0]];
    // 加开的交路：交路已取消时列车回到本线的全程交路
    if (t.svc && /^v\d/.test(t.svc)) {
      const key = t.svc.split(':')[0];
      for (const r of rs) if (C.routes[r].svc === key) return { r: r, d: t.svc.slice(-3) === 'ccw' ? 1 : 0 };
      return { r: rs[0], d: 0 };
    }
    if (r0.loop) return { r: rs[0], d: t.svc === 'ccw' ? 1 : 0 };
    if (t.svc) {
      const sid = merges?.[t.svc] || t.svc;
      for (const r of rs) { const s = C.routes[r].stIds; if (!C.routes[r].svc && s[s.length - 1] === sid) return { r: r, d: 0 }; }
      for (const r of rs) if (!C.routes[r].svc && C.routes[r].stIds.includes(sid)) return { r: r, d: 0 };
      return null;
    }
    return { r: rs[0], d: 0 };
  };
  // 手动时刻表属于交路，即使该交路未配车也要随终点变更。
  const remapSchedules = function (C, rs, schedules, merges) {
    if (!schedules || !rs) return schedules;
    const active = new Set();
    for (const r of rs) {
      const rt = C.routes[r];
      active.add(F.svcId(rt, 0));
      if (rt.loop) active.add(F.svcId(rt, 1));
    }
    const remapped = {};
    for (const svc of active) if (schedules[svc]) remapped[svc] = schedules[svc];
    for (const svc of Object.keys(schedules)) {
      if (active.has(svc) || /^v\d/.test(svc)) continue;
      const pos = placeOf(C, rs, { svc: svc }, merges);
      if (!pos) continue;
      const id = F.svcId(C.routes[pos.r], pos.d);
      if (!remapped[id]) remapped[id] = schedules[svc].slice();
    }
    return remapped;
  };
  const manualSchedules = function (C, byLine, ops, merges) {
    const schedules = new Map();
    for (const [lid, rs] of byLine) {
      const o = ops[lid];
      if (o && o.mode === 'manual') schedules.set(lid, remapSchedules(C, rs, o.n, merges) || {});
    }
    return schedules;
  };
  // 最低服务水平所需的列车（早高峰）：按周转时间
  F.floorNeed = function (rt) { return Math.max(1, Math.ceil(CM.Model.serviceFloor(rt, 0) * rt.cycleSec / 3600 - 1e-6)); };
  const cache = new WeakMap();
  // 线网 net 各路线的车队计划：avail 各方向可用列车数，cap / cars / opsF 平均定员、编组与成本系数，units 各方向的列车（画面用），
  // manual 手动模式各方向各时段投入数，blocked 编组超过站台长度、不能上线的列车数。草案线网（预测）按随线配车补足最低需要
  F.plan = function (g, net) {
    const fl = g.fleet; if (!fl || !net || !net.C) return null;
    const hit = cache.get(net); if (hit && hit.ver === fl.ver && hit.ym === g.ym()) return hit.plan;
    const C = net.C, merges = C.net.stationMerges, byLine = routesOfLine(C), manual = manualSchedules(C, byLine, fl.ops, merges);
    const draftAdds = g.draft && C.net === g.draft.net ? g.draftEval().fleetAdd : null;
    const extra = new Map();
    for (const a of draftAdds || []) extra.set(a.line + ':' + a.svc, a);
    const byId = draftAdds && draftAdds.length ? new Map(fl.trains.map(function (t) { return [t.id, t]; })) : null;
    const plan = C.routes.map(function (rt) { return { avail: [0, 0], units: [[], []], cap: rt.cap, cars: rt.cars, opsF: rt.opsK || 1, manual: null, blocked: 0, slow: 0, floor: F.floorNeed(rt) }; });
    for (const t of fl.trains) {
      if (!t.line) continue; const rs = byLine.get(t.line); if (!rs) continue;
      const pos = placeOf(C, rs, t, merges); if (!pos) continue;
      const rt = C.routes[pos.r], fp = plan[pos.r];
      if (t.cars > rt.cars) { fp.blocked++; continue; }
      if (tooSlow(t, rt)) { fp.slow++; continue; }
      fp.units[pos.d].push({ id: t.id, m: F.model(t.model), cars: t.cars, cap: Math.round(F.capOf(t) * (CM.Metro && CM.Metro.bizCapK ? CM.Metro.bizCapK(t.cars, rt.bizCars) : 1)), ops: F.opsF(g, t) });
    }
    C.routes.forEach(function (rt, r) {
      const fp = plan[r], nd = rt.loop ? 2 : 1;
      let n = 0, cap = 0, cars = 0, ops = 0;
      for (let d = 0; d < nd; d++) {
        fp.units[d].sort(function (a, b) { return b.cap - a.cap; });
        fp.avail[d] = fp.units[d].length;
        for (const u of fp.units[d]) { n++; cap += u.cap; cars += u.cars; ops += u.ops; }
        const a = extra.get(rt.lineId + ':' + F.svcId(rt, d));
        if (!a) continue;
        for (const id of a.use) {
          const t = byId.get(id);
          fp.avail[d]++; n++; cap += Math.round(F.capOf(t) * (CM.Metro && CM.Metro.bizCapK ? CM.Metro.bizCapK(t.cars, rt.bizCars) : 1)); cars += t.cars; ops += F.opsF(g, t);
        }
        if (a.buy) {
          const m = F.model(a.model);
          fp.avail[d] += a.buy; n += a.buy; cap += Math.round(a.buy * m.cap * a.cars * (CM.Metro && CM.Metro.bizCapK ? CM.Metro.bizCapK(a.cars, rt.bizCars) : 1)); cars += a.buy * a.cars; ops += a.buy * m.ops;
        }
      }
      if (nd === 1) { fp.avail[1] = fp.avail[0]; fp.units[1] = fp.units[0]; }
      if (n) { fp.cap = cap / n; fp.cars = cars / n; fp.opsF = ops / n * (rt.opsK || 1); }
      const schedules = manual.get(rt.lineId);
      if (schedules) {
        fp.manual = [0, 1].map(function (d) { const s = schedules[F.svcId(rt, rt.loop ? d : 0)]; return [0, 1, 2, 3].map(function (p) { return s && s[p] != null ? Math.min(s[p], fp.avail[d]) : fp.avail[d]; }); });
      }
    });
    cache.set(net, { ver: fl.ver, ym: g.ym(), plan: plan });
    return plan;
  };
  // 车队变化：版本加一、模拟立即按新的列车数重算频率与费用、界面刷新
  const changed = function (g) {
    g.fleet.ver++;
    g.model.applyFleet();
    if (g.draft) g.invalidatePrediction();
    g.touch();
    g.emit('fleet');
  };
  F.changed = changed;
  const newTrain = function (g, mdl, cars, cost, line, svc, bought) {
    const fl = g.fleet, t = { id: 'T' + (fl.seq++), model: mdl.id, cars: cars, bought: bought == null ? g.ym() : bought, cost: Math.round(cost), line: line || null, svc: svc || null };
    fl.trains.push(t); return t;
  };

  // ---------------- 建立车队（新局开局的既有线路、旧存档） ----------------
  // 按当前各时段实际发车所需的列车再留一成备用（至少 1 列），车型取线路开通年代的车型，视为已有资产（不扣钱）
  F.ensure = function (g, isNew = true) {
    if (!g || g.preview) return;
    const bootstrap = !g.fleet;
    if (bootstrap) {
      g.fleet = { v: 1, ver: 1, seq: 1, trains: [], ops: {}, note: {}, autoAlloc: !!isNew, autoBuy: !!isNew };
      const net = g.model.net, C = net && net.C, res = g.model.results || g.model.ctxs;
      if (C) C.routes.forEach(function (rt, r) {
        if (rt.line.rail) return;   // 国铁交路的列车由合同提供，不进入玩家车队
        const built = (CM.Agents && CM.Agents.lineBuiltYear(g.net, rt.lineId)) || CFG.START.y, by = Math.max(built, g.clock.y - 25), m0 = g.net.lines[rt.lineId] && g.net.lines[rt.lineId].model0, mdl = (m0 && MODELS.find(function (x) { return x.id === m0; })) || F.eraModel(g.mapId, by), cars = Math.min(rt.cars, mdl.max);
        for (let d = 0; d < (rt.loop ? 2 : 1); d++) {
          let f = 0; for (const dt of ['wd', 'we']) for (const P of res[dt].per) if (P && P.freq && P.freq.length === C.routes.length) f = Math.max(f, P.freqDir && P.freqDir.length === 2 * C.routes.length ? P.freqDir[2 * r + d] : P.freq[r]);
          const need = Math.max(F.floorNeed(rt), Math.ceil(f * rt.cycleSec / 3600 - 1e-6)), n = need + Math.max(1, Math.round(need * 0.1));
          for (let i = 0; i < n; i++) newTrain(g, mdl, cars, F.price(g, mdl, cars, by), rt.lineId, F.svcId(rt, d), U.ymIndex(by, 1));
        }
      });
    }
    const beforeSync = g.fleet.ver;
    F.sync(g);
    g.model.fleetSource = function (net) { return F.plan(g, net); };
    if (bootstrap || g.fleet.ver !== beforeSync) g.model.applyFleet();
  };
  // 旧档接管时没有适配车型：只修正接管当月按旧推荐买入、导致整条线无车可跑的车队。
  F.repairTakeoverFleet = function (g) {
    const C = g.compiled, fl = g.fleet, taken = new Map();
    if (!fl || !C) return 0;
    for (const s of Object.values(g.net.segments)) {
      if (!s.tk || s.tk !== g.net.lines[s.line]?.tk || !s.built) continue;
      const at = U.ymIndex(s.built[0], s.built[1]);
      if (!taken.has(s.line) || at < taken.get(s.line)) taken.set(s.line, at);
    }
    let repaired = 0;
    for (const [lid, at] of taken) {
      const routes = C.routes.filter(function (rt) { return rt.lineId === lid; });
      if (!routes.length || routes[0].kmh <= 80) continue;
      const speed = routes[0].kmh, y = Math.floor(at / 12);
      const models = F.available(g.mapId, y), legacy = models.filter(function (m) { return !m.fastStock; });
      if (!legacy.length || legacy.some(function (m) { return m.kmh >= speed; })) continue;
      const replacement = models.find(function (m) { return m.fastStock && m.kmh >= speed; });
      if (!replacement) continue;
      const trains = fl.trains.filter(function (t) { return t.line === lid; });
      if (trains.some(function (t) { return F.model(t.model).kmh >= speed && routes.some(function (rt) { return rt.cars >= t.cars; }); })) continue;
      for (const t of trains) {
        if (t.bought !== at || t.model !== legacy[0].id || t.cars > replacement.max) continue;
        t.model = replacement.id;
        repaired++;
      }
    }
    if (repaired) fl.ver++;
    return repaired;
  };
  // 拆除线路后车队整理：线路已不存在的列车回到车辆段
  F.sync = function (g, merges) {
    const fl = g.fleet; if (!fl) return 0; let n = 0, remapped = false;
    const C = g.compiled, byLine = routesOfLine(C);
    for (const lid in fl.ops) {
      if (!g.net.lines[lid]) { delete fl.ops[lid]; continue; }
      const o = fl.ops[lid], prev = o.n, next = remapSchedules(C, byLine.get(lid), prev, merges);
      if (next && (Object.keys(next).length !== Object.keys(prev).length || Object.keys(next).some(function (svc) { return next[svc] !== prev[svc]; }))) {
        o.n = next;
        remapped = true;
      }
    }
    for (const t of fl.trains) {
      if (!t.line) continue;
      const rs = byLine.get(t.line), pos = rs && placeOf(C, rs, t, merges);
      if (!g.net.lines[t.line] || !pos) { t.line = null; t.svc = null; n++; continue; }
      const svc = F.svcId(C.routes[pos.r], pos.d);
      if (svc !== t.svc) { t.svc = svc; remapped = true; }
    }
    if (n || remapped) fl.ver++;
    if (n) g.logEvent({ tag: '运营', title: n + ' 列列车回到车辆段', desc: '线路调整后没有归属的列车停入车辆段，可以调往其他线路或出售。' });
    return n;
  };

  // ---------------- 随线配车（草案） ----------------
  // 新线与延长后，各交路的列车补到早高峰最低服务水平所需：先用车辆段闲置（及因拆除、贯通而空出）的列车，不够再按推荐车型购买，费用计入建设
  F.draftExtra = function (g, ev, C_override) {
    const fl = g.fleet; if (!fl || (!g.draft && !C_override) || !ev) return;
    const C = C_override || g.draftCompiled(); if (!C) return;
    const merges = C.net.stationMerges, byLine = routesOfLine(C), manual = manualSchedules(C, byLine, fl.ops, merges);
    const y = g.clock.y, have = C.routes.map(function () { return [0, 0]; }), before = new Map();
    for (const rt of g.compiled.routes) {
      if (rt.svc) continue;
      const svc = F.svcId(rt, 0), survivor = merges?.[svc] || svc, key = rt.lineId + ':' + survivor;
      if (svc === survivor || !before.has(key)) before.set(key, rt);
    }
    const idle = [], onSvc = new Set();   // onSvc：有列车跑在加开交路上的线路，全程交路可以不配车
    for (const t of fl.trains) {
      const rs = t.line && byLine.get(t.line);
      if (!rs) { idle.push(t); continue; }
      const pos = placeOf(C, rs, t, merges); if (!pos) { idle.push(t); continue; }
      const rt = C.routes[pos.r];
      if (t.cars <= rt.cars && !tooSlow(t, rt)) { have[pos.r][pos.d]++; if (rt.svc) onSvc.add(t.line); }
    }
    const adds = []; let total = 0;
    C.routes.forEach(function (rt, r) {
      if (rt.line.rail || rt.svc || onSvc.has(rt.lineId) || F.isPrivateLine(g, rt.lineId)) return;   // 国铁与私铁交路不由玩家随线配车；随线配车只补全程交路
      const old = before.get(rt.lineId + ':' + F.svcId(rt, 0));
      const floor = F.floorNeed(rt);
      if (old && rt.cars === old.cars && rt.kmh === old.kmh && floor === F.floorNeed(old) && rt.loop === old.loop
        && rt.stIds.length === old.stIds.length && rt.stIds.every(function (id, i) { return id === (merges?.[old.stIds[i]] || old.stIds[i]); })) return;
      const mdl = F.recommend(g.mapId, y, rt.kmh, rt.sys || (rt.tram ? 'tram' : 'metro'), F.gradeOfLine(rt.line));      for (let d = 0; d < (rt.loop ? 2 : 1); d++) {
        const svc = F.svcId(rt, d), schedules = manual.get(rt.lineId), periods = schedules && schedules[svc];
        if (periods && [0, 1, 2, 3].every(function (p) { return periods[p] === 0; })) continue;
        let short = floor - have[r][d]; if (short <= 0) continue;
        const use = [];
        for (let i = idle.length - 1; i >= 0 && short > 0; i--) if (idle[i].cars <= rt.cars && !tooSlow(idle[i], rt)) { use.push(idle[i].id); idle.splice(i, 1); short--; }
        const cars = Math.min(rt.cars, mdl.max), cost = short > 0 ? F.price(g, mdl, cars, y) * short : 0;
        adds.push({ line: rt.lineId, svc: svc, name: F.svcName(rt, d), use: use, buy: short, model: mdl.id, cars: cars, cost: cost });
        total += cost;
      }
    });
    ev.fleetAdd = adds;
    for (const a of adds) {
      if (a.cost > 0.5) { ev.items.push({ kind: 'construction', label: '随线配属列车 · ' + a.name + '：' + a.buy + ' 列（' + F.model(a.model).short + ' ' + a.cars + ' 节）', amount: a.cost, ref: a.line }); }
      if (a.use.length) ev.notes = (ev.notes || []).concat(['调用闲置列车 ' + a.use.length + ' 列给 ' + a.name]);
    }
    ev.total += total; ev.byKind.construction += total;
  };
  F.applyAdd = function (g, adds) {
    if (!g.fleet || !adds) return;
    for (const a of adds) {
      for (const id of a.use) { const t = g.fleet.trains.find(function (x) { return x.id === id; }); if (t) { t.line = a.line; t.svc = a.svc; } }
      const m = F.model(a.model), each = a.buy > 0 ? a.cost / a.buy : 0;
      for (let i = 0; i < a.buy; i++) newTrain(g, m, a.cars, each, a.line, a.svc);
    }
  };

  // ---------------- 玩家操作 ----------------
  F.buy = function (g, lid, svc, modelId, cars, n, quiet) {
    const m = F.model(modelId), y = g.clock.y;
    if (y < m.from || y > m.to || (m.maps && m.maps.indexOf(g.mapId) < 0)) return { error: F.nameOf(m) + ' 现在买不到' };
    if (lid && g.net.lines[lid] && !F.modelAllowsLine(m, g.net.lines[lid])) return { error: F.shortOf(m) + ' 不适合本线的' + ((CM.Metro.sysGrade(g.net.lines[lid]) || {}).name || '服务等级') + '（' + F.gradeOfLine(g.net.lines[lid]) + '）' };
    if (cars > m.max) return { error: F.shortOf(m) + ' 最长 ' + m.max + ' 节' };
    const cost = F.price(g, m, cars, y) * n;
    if (!g.econ.isFree() && !g.econ.canAffordBuild(cost)) return { error: '资金不足：需要 ' + U.fmtMoney(cost) };
    const qty = m.bus ? '辆' : '节', setN = m.bus ? '辆' : '列';
    g.econ.spendBuild({ construction: cost }, '购置列车：' + m.short + ' ' + cars + ' ' + qty + ' × ' + n + ' ' + setN, { y: y, m: g.clock.m, d: g.clock.d }, true);
    for (let i = 0; i < n; i++) newTrain(g, m, cars, cost / n, lid, svc);
    if (!quiet) g.logEvent({ tag: '运营', title: '购置列车：' + m.short + ' × ' + n, desc: (lid && g.net.lines[lid] ? '配属 ' + g.net.lines[lid].name + '，' : '停入车辆段，') + cars + ' ' + qty + (m.bus ? '' : '编组') + '，共 ' + U.fmtMoney(cost) + '。' });    changed(g); return { ok: true, cost: cost };
  };
  F.sell = function (g, ids) {
    let v = 0, n = 0;
    g.fleet.trains = g.fleet.trains.filter(function (t) { if (ids.indexOf(t.id) < 0) return true; v += F.residual(g, t); n++; return false; });
    if (!n) return { error: '没有可出售的列车' };
    if (!g.econ.isFree()) { g.econ.income('fleetSale', v); g.econ.log('fleetSale', v, 'gen', '出售旧列车 ' + n + ' 列（按残值）', { y: g.clock.y, m: g.clock.m, d: g.clock.d }); }
    g.logEvent({ tag: '运营', title: '出售列车 ' + n + ' 列', desc: '按残值回收 ' + U.fmtMoney(v) + '。' });
    changed(g); return { ok: true, value: v, n: n };
  };
  F.move = function (g, ids, lid, svc) {
    // v3.55：车型制式必须与目标线路一致（地铁车不上公交线，公交/电车同理）；v5.71 再校验服务等级适配；车辆段（lid 空）不限
    const L = lid && g.net.lines[lid], want = L ? CM.Metro.sysOf(L) : null;
    let n = 0;
    for (const t of g.fleet.trains) {
      if (ids.indexOf(t.id) < 0) continue;
      if (want && F.sysOfModel(F.model(t.model)) !== want) continue;
      if (L && !F.modelAllowsLine(F.model(t.model), L)) continue;
      t.line = lid || null; t.svc = lid ? svc : null; n++;
    }
    if (n) changed(g); return n;
  };
  // 车辆段智能分配（v2.6.1 玩家反馈）：闲置列车一列一列分给高峰缺口比例最大的交路，只分站台放得下、速度够的车，优先运力大的车；
  // 手动调度的线路由玩家自己安排，不参与。只返回方案，不改动车队
  F.allocPlan = function (g) {
    const needs = [], idle = g.fleet.trains.filter(function (t) { return !t.line && !t.privOwner; }).sort(function (a, b) { return F.capOf(b) - F.capOf(a); }), total = idle.length;
    for (const lid of CM.Metro.sortIds(Object.keys(g.net.lines))) {
      const o = g.fleet.ops[lid]; if ((o && o.mode === 'manual') || isPrivateLine(g, lid)) continue;
      for (const s of F.lineInfo(g, lid) || []) if (s.short > 0) needs.push({ lid: lid, svc: s.id, name: s.name, rt: s.rt, avail: s.avail, need: s.peakNeed, short: s.short, maxCars: s.maxCars, ids: [], stuck: false, sys: CM.Metro.sysOf(g.net.lines[lid]) });
    }
    const fit = function (t, x) {
      if (x.sys && F.sysOfModel(F.model(t.model)) !== x.sys) return false;   // v3.55：不跨制式配车
      if (!F.modelAllowsLine(F.model(t.model), g.net.lines[x.lid])) return false;   // v5.71：服务等级适配
      return t.cars <= x.maxCars && (x.rt.kmh <= 80 || F.model(t.model).kmh >= x.rt.kmh);
    };
    for (;;) {
      let best = null, bs = 0;
      for (const x of needs) { if (x.short <= 0 || x.stuck) continue; const v = x.short / Math.max(1, x.need) + x.short * 1e-3; if (v > bs) { bs = v; best = x; } }
      if (!best) break;
      const i = idle.findIndex(function (t) { return fit(t, best); });
      if (i < 0) { best.stuck = true; continue; }
      best.ids.push(idle[i].id); idle.splice(i, 1); best.short--;
    }
    return { result: g.model.resultsFor('wd'), needs: needs, moved: total - idle.length, left: idle.length, unmet: needs.reduce(function (a, x) { return a + x.short; }, 0), fleetVer: g.fleet.ver, netVer: g.netVersion, ym: g.ym() };
  };
  const currentAlloc = function (g, plan) { return plan.fleetVer === g.fleet.ver && plan.netVer === g.netVersion && plan.ym === g.ym() && plan.result === g.model.resultsFor('wd'); };
  F.applyAlloc = function (g, plan) {
    if (!currentAlloc(g, plan)) return 0;
    const by = new Map(); for (const x of plan.needs) for (const id of x.ids) by.set(id, x);
    if (!by.size) return 0;
    for (const t of g.fleet.trains) { const x = by.get(t.id); if (x && !t.line) { t.line = x.lid; t.svc = x.svc; } }
    g.logEvent({ tag: '运营', title: '车辆段分配列车 ' + by.size + ' 列', desc: plan.needs.filter(function (x) { return x.ids.length; }).map(function (x) { return x.name + ' +' + x.ids.length; }).join('、') + '。' });
    changed(g); return by.size;
  };
  // 分配后还差的列车：按推荐车型配齐（编组取站台允许的最长）
  F.fillCost = function (g, plan) {
    const y = g.clock.y, rows = []; let cost = 0;
    for (const x of plan.needs) {
      if (x.short <= 0) continue;
      const m = F.available(g.mapId, y).find(function (m) { return x.rt.kmh <= 80 || m.kmh >= x.rt.kmh; });
      if (!m) return { rows: [], cost: 0, unavailable: true };
      const cars = Math.min(x.maxCars, m.max), c = F.price(g, m, cars, y) * x.short;
      rows.push({ x: x, m: m, cars: cars, n: x.short, cost: c }); cost += c;
    }
    return { rows: rows, cost: cost };
  };
  F.confirmAlloc = function (g, plan, fill) {
    if (g.jumping || g.pending) return { error: '正在结算，请稍候' };
    if (!currentAlloc(g, plan)) return { stale: true };
    if (fill && fill.unavailable) return { error: '本年没有满足要求的车型' };
    if (fill && !g.econ.canAffordBuild(fill.cost)) return { error: '资金不足：需要 ' + U.fmtMoney(fill.cost) };
    const moved = F.applyAlloc(g, plan);
    if (fill && fill.rows.length) {
      const clock = g.clock, n = fill.rows.reduce(function (a, r) { return a + r.n; }, 0);
      const title = '购置列车 ' + n + ' 列';
      g.econ.spendBuild({ construction: fill.cost }, title, { y: clock.y, m: clock.m, d: clock.d }, true);
      for (const r of fill.rows) for (let i = 0; i < r.n; i++) newTrain(g, r.m, r.cars, r.cost / r.n, r.x.lid, r.x.svc);
      g.logEvent({ tag: '运营', title: title, desc: '按智能分配方案补齐缺口，共 ' + U.fmtMoney(fill.cost) + '。' });
      changed(g);
    }
    return { ok: true, moved: moved };
  };
  // 月初先用闲置车，再按缺口比例补车。手动线路已由 allocPlan 排除。
  F.autoBuy = function (g, plan) {
    const { rows, unavailable } = F.fillCost(g, plan);
    if (unavailable || !rows.length) return { n: 0, cost: 0, limited: false };
    rows.sort(function (a, b) { return b.x.short / Math.max(1, b.x.need) - a.x.short / Math.max(1, a.x.need); });
    const parts = [];
    let n = 0, cost = 0, limited = false;
    for (const row of rows) {
      const { x, m, cars } = row, unit = F.price(g, m, cars, g.clock.y);
      const budget = Math.max(0, g.econ.funds) + Math.max(0, g.econ.capex);
      let count = g.econ.isFree() || unit <= 0 ? row.n : Math.min(row.n, Math.floor(budget / unit));
      // 用与购买相同的金额运算收尾，避免边界处舍入让整笔订单被拒。
      if (count > 0 && !g.econ.canAffordBuild(count * unit)) count--;
      if (count < row.n) limited = true;
      if (count <= 0) continue;
      const result = F.buy(g, x.lid, x.svc, m.id, cars, count, true);
      if (!result.ok) continue;
      n += count;
      cost += result.cost;
      parts.push(x.name + ' +' + count);
    }
    if (n) g.logEvent({ tag: '运营', title: '自动购车 ' + n + ' 列', desc: '智能分配后仍缺车的交路按推荐车型买入：' + parts.join('、') + '，共 ' + U.fmtMoney(cost) + '。可在车队页关闭「智能分配与自动购车」。' });
    return { n: n, cost: cost, limited: limited };
  };
  F.oldIds = function (g) {
    return g.fleet ? g.fleet.trains.filter(function (t) { return ageY(g, t) > F.model(t.model).life && !t.privOwner && !isPrivateLine(g, t.line); }).map(function (t) { return t.id; }) : [];
  };
  F.overAge = function (g, t) { return ageY(g, t) > F.model(t.model).life; };
  const isPrivateLine = F.isPrivateLine = function (g, lid) {
    const L = lid && g && g.net && g.net.lines && g.net.lines[lid];
    if (!L) return false;
    if (L.owner != null && CM.Private && CM.Private.isPrivate && CM.Private.isPrivate(g, L.owner)) return true;
    if (!CM.Companies || !CM.Companies.get) return false;
    const co = CM.Companies.get(g, CM.Companies.lineCo(L));
    return !!(co && co.kind === 'private');
  };
  // 私铁线路初配车辆：新线通车时由私铁自购初始编组，不花玩家建设费
  F.provisionPrivate = function (g, lid, org, opt) {
    if (!g || !lid || !g.net || !g.net.lines[lid]) return { ok: false, n: 0, cost: 0 };
    if (!g.fleet && F.ensure) F.ensure(g, false);
    if (!g.fleet) return { ok: false, n: 0, cost: 0 };
    const L = g.net.lines[lid], o = opt || {}, y = g.clock.y;
    const sys = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(L) : 'metro';
    const defKmh = sys === 'bus' ? 20 : (sys === 'tram' ? 40 : 80);
    const kmh = (CM.Metro && CM.Metro.lineKmh ? CM.Metro.lineKmh(L) : 0) || L.kmh || defKmh;
    const compiled = (g.compiled && g.compiled.routes && g.compiled.routes.some(function (rt) { return rt.lineId === lid; })) ? g.compiled
      : (CM.Metro && CM.Metro.compile ? CM.Metro.compile(g.net, g.city) : g.compiled);
    const routes = compiled && compiled.routes ? compiled.routes.filter(function (rt) { return rt.lineId === lid && !rt.svc; }) : [];
    const rt = routes[0];
    const maxCars = rt ? rt.cars : (sys === 'bus' ? 1 : (sys === 'tram' ? 3 : (L.size === 'S' ? 4 : (L.size === 'L' ? 8 : 6))));
    const need = rt ? Math.max(sys === 'bus' ? 3 : 2, F.floorNeed(rt)) : Math.max(sys === 'bus' ? 3 : 2, Math.round(((o.km || 6) / (sys === 'bus' ? 1.5 : 3)) + 1));
    const mdl = F.recommend(g.mapId, y, kmh, sys, F.gradeOfLine(L));
    if (!mdl) return { ok: false, n: 0, cost: 0 };
    const cars = Math.min(maxCars, mdl.max);
    const unit = F.price(g, mdl, cars, y);
    const total = unit * need;
    const svc = rt ? F.svcId(rt, 0) : '0';
    for (let i = 0; i < need; i++) {
      const tr = newTrain(g, mdl, cars, unit, lid, svc);
      if (tr && org) tr.privOwner = org.id;
    }
    if (o.charge && org && org.fin) org.fin.cash = (org.fin.cash || 0) - total;
    if (!o.silent) changed(g);
    return { ok: true, n: need, cars: cars, model: mdl.id, cost: total };
  };
  // 私铁月度自主车队维护：缺车补底线，高满载且自有资金充裕时自主增购或更换老旧车
  F.maintainPrivate = function (g, org) {
    if (!g || !g.fleet || !org || !org.fin) return { bought: 0, cost: 0 };
    const y = g.clock.y;
    let bought = 0, cost = 0;
    for (const lid of Object.keys(g.net.lines)) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      if ((L.owner || 0) !== org.id && (CM.Companies ? CM.Companies.lineCo(L) : 0) !== org.id) continue;
      const infos = F.lineInfo(g, lid) || [];
      const sys = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(L) : 'metro';
      for (const s of infos) {
        let maxLf = 0;
        for (const p of s.per) if (p && p.lf > maxLf) maxLf = p.lf;
        const belowFloor = s.avail < s.floor;
        const crowded = (s.short > 0 || maxLf >= 1.05) && !org.fin.distress;
        if (!belowFloor && !crowded) continue;
        const defKmh = sys === 'bus' ? 20 : (sys === 'tram' ? 40 : 80);
        const mdl = F.recommend(g.mapId, y, (s.rt && s.rt.kmh) || (CM.Metro && CM.Metro.lineKmh ? CM.Metro.lineKmh(L) : 0) || L.kmh || defKmh, sys, F.gradeOfLine(L));
        if (!mdl) continue;
        const cars = Math.min(s.maxCars || 6, mdl.max);
        const unit = F.price(g, mdl, cars, y);
        const want = belowFloor ? Math.max(1, s.floor - s.avail) : Math.min(2, Math.max(1, s.short || 1));
        const budget = belowFloor ? Math.max(unit, (org.fin.cash || 0)) : Math.max(0, (org.fin.cash || 0) - unit * 0.5);
        const can = unit > 0 ? Math.min(want, Math.floor(budget / unit)) : want;
        if (can < 1) continue;
        for (let i = 0; i < can; i++) {
          const tr = newTrain(g, mdl, cars, unit, lid, s.id);
          if (tr) tr.privOwner = org.id;
        }
        org.fin.cash = (org.fin.cash || 0) - unit * can;
        bought += can; cost += unit * can;
      }
    }
    if (bought) changed(g);
    return { bought: bought, cost: cost };
  };
  // 玩家定向补贴私铁提频：政府出资为某条拥挤的私铁线路增配 1 列推荐列车（缓解客流爆满）
  F.subsidizePrivateFleet = function (g, lid) {
    const L = lid && g && g.net && g.net.lines && g.net.lines[lid];
    if (!L || !isPrivateLine(g, lid)) return { ok: false, why: '不是私营线路' };
    const infos = F.lineInfo(g, lid) || [];
    const s = infos[0];
    const sys = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(L) : 'metro';
    const y = g.clock.y;
    const defKmh = sys === 'bus' ? 20 : (sys === 'tram' ? 40 : 80);
    const mdl = F.recommend(g.mapId, y, (s && s.rt && s.rt.kmh) || (CM.Metro && CM.Metro.lineKmh ? CM.Metro.lineKmh(L) : 0) || L.kmh || defKmh, sys, F.gradeOfLine(L));
    if (!mdl) return { ok: false, why: '当前年代没有可用车型' };
    const cars = Math.min((s && s.maxCars) || 6, mdl.max);
    const cost = F.price(g, mdl, cars, y);
    if (!g.econ.isFree() && !g.econ.canAffordBuild(cost)) return { ok: false, why: '资金不足：需要 ' + U.fmtMoney(cost) };
    const svc = s ? s.id : '0';
    if (!g.econ.isFree()) {
      g.econ.spend('pppOut', cost);
      g.econ.log('pppOut', -cost, 'ppp', '私铁提频购车补贴：' + L.name, { y: y, m: g.clock.m, d: g.clock.d });
    }
    const tr = newTrain(g, mdl, cars, cost, lid, svc);
    if (tr) tr.privOwner = L.owner || (CM.Companies ? CM.Companies.lineCo(L) : 0);
    changed(g);
    if (g.logEvent) g.logEvent({ tag: '运营', title: '补贴私铁增车：' + L.name, desc: '政府定向补贴 ' + U.fmtMoney(cost) + '，为 ' + L.name + ' 增配 1 列 ' + mdl.short + '（' + cars + ' 节编组）以缓解拥挤。' });
    return { ok: true, cost: cost, model: mdl.short, cars: cars };
  };
  // 线路归公时移交该线名下的私铁列车产权
  F.transferLineTrainsToPublic = function (g, lid) {
    if (!g || !g.fleet || !lid) return 0;
    let n = 0;
    for (const t of g.fleet.trains) {
      if (t.line === lid && t.privOwner != null) { delete t.privOwner; n++; }
    }
    if (n) changed(g);
    return n;
  };
  // 线路划转给私铁时同步移交该线名下列车产权
  F.transferLineTrainsToPrivate = function (g, lid, orgId) {
    if (!g || !g.fleet || !lid || !orgId) return 0;
    let n = 0;
    for (const t of g.fleet.trains) {
      if (t.line === lid && t.privOwner !== orgId) { t.privOwner = orgId; n++; }
    }
    if (n) changed(g);
    return n;
  };
  const autoBudget = function (g) {
    if (!g || !g.econ) return 0;
    if (g.econ.isFree()) return Infinity;
    return Math.max(0, (Math.max(0, g.econ.funds) + Math.max(0, g.econ.capex)) * 0.25);
  };
  F.autoModel = function (g, rt, maxCars, minCap, minCars) {
    const y = g.clock.y, limit = maxCars || (rt && rt.cars) || 6, kmh = (rt && rt.kmh) || 80;
    const sys = (rt && (rt.sys || (rt.line && CM.Metro && CM.Metro.sysOf(rt.line)))) || 'metro';
    let best = null;
    for (const m of F.available(g.mapId, y, sys)) {
      if (kmh > 80 && m.kmh < kmh) continue;
      const cars = Math.min(limit, m.max);
      if (cars < Math.max(m.min || 1, minCars || 1)) continue;
      const cap = m.cap * cars;
      if (cap < (minCap || 0)) continue;
      const unitOps = m.ops / Math.max(1, m.cap);
      const price = F.price(g, m, cars, y);
      if (!best || cars > best.cars || (cars === best.cars && unitOps < best.unitOps) || (cars === best.cars && unitOps === best.unitOps && price < best.price)) {
        best = { m: m, cars: cars, cap: cap, unitOps: unitOps, price: price };
      }
    }
    return best;
  };
  // 月初回收富余列车：非手动、非私铁自建交路上超过高峰需求与最低服务的富余列车调回车辆段
  F.releaseSurplus = function (g) {
    if (!g.fleet) return 0;
    const byId = new Map(g.fleet.trains.map(function (t) { return [t.id, t]; }));
    let count = 0;
    for (const lid of Object.keys(g.net.lines)) {
      if ((g.fleet.ops[lid] && g.fleet.ops[lid].mode === 'manual') || isPrivateLine(g, lid)) continue;
      for (const s of F.lineInfo(g, lid) || []) {
        if (!s.per.some(Boolean)) continue;
        let maxRun = 0; for (const p of s.per) if (p && p.run > maxRun) maxRun = p.run;
        const keep = Math.max(s.floor, s.peakNeed, maxRun);
        for (const unit of s.units.slice(keep)) {
          const train = byId.get(unit.id);
          if (train) { train.line = null; train.svc = null; count++; }
        }
      }
    }
    if (count) changed(g);
    return count;
  };
  // 自动换超龄车：按同制式同编组（不越权操作私铁自建线）在预算内买入新车并出售旧车
  F.replaceOverAge = function (g, budget) {
    if (!g.fleet) return { count: 0, total: 0 };
    if (budget == null) budget = autoBudget(g);
    const old = g.fleet.trains.filter(function (t) { return F.overAge(g, t) && !isPrivateLine(g, t.line); }).sort(function (a, b) { return ageY(g, b) - ageY(g, a); });
    if (!old.length) return { count: 0, total: 0 };
    const C = g.compiled, byLine = routesOfLine(C), groups = new Map(), y = g.clock.y;
    for (const t of old) {
      const routes = byLine.get(t.line), pos = routes && placeOf(C, routes, t);
      if (t.line && !pos) continue;
      const rt = pos && C.routes[pos.r], svc = rt ? F.svcId(rt, pos.d) : null;
      if (rt && t.cars > rt.cars) continue;
      const limit = rt ? rt.cars : 8, cars = Math.min(limit, t.cars);
      const sys = rt ? (rt.sys || (rt.line && CM.Metro && CM.Metro.sysOf(rt.line)) || 'metro') : F.sysOfModel(F.model(t.model));
      const minimum = rt && !tooSlow(t, rt) ? F.capOf(t) : 0;
      const fit = F.autoModel(g, rt || { kmh: 80, sys: sys }, cars, minimum, cars);
      if (!fit) continue;
      const key = JSON.stringify([t.line || '', svc || '', fit.m.id, cars]);
      if (!groups.has(key)) groups.set(key, { line: t.line, svc: svc, model: fit.m, cars: cars, ids: [] });
      groups.get(key).ids.push(t.id);
    }
    const sold = [];
    let total = 0;
    for (const row of groups.values()) {
      const each = F.price(g, row.model, row.cars, y);
      const count = g.econ.isFree() || each <= 0 ? row.ids.length : Math.min(row.ids.length, Math.floor((budget - total) / each));
      if (count < 1) continue;
      const result = F.buy(g, row.line, row.svc, row.model.id, row.cars, count, true);
      if (!result.ok) continue;
      total += result.cost;
      for (let i = 0; i < count; i++) sold.push(row.ids[i]);
    }
    if (sold.length) F.sell(g, sold);
    return { count: sold.length, total: total };
  };
  // 拥挤交路自动升级长编组：优先用同制式车辆段库存，不足则在预算内购置，旧短编组退回车辆段
  F.upgradeCrowdedTrains = function (g, budget) {
    if (!g.fleet) return { count: 0, total: 0 };
    if (budget == null) budget = autoBudget(g);
    const routes = [];
    for (const lid of Object.keys(g.net.lines)) {
      if ((g.fleet.ops[lid] && g.fleet.ops[lid].mode === 'manual') || isPrivateLine(g, lid)) continue;
      for (const s of F.lineInfo(g, lid) || []) {
        let load = 0; for (const p of s.per) if (p && p.lf > load) load = p.lf;
        if (load >= 1 && s.units.some(function (t) { return t.cars < s.maxCars; })) routes.push({ lid: lid, s: s, load: load });
      }
    }
    routes.sort(function (a, b) { return b.load - a.load; });
    const byId = new Map(g.fleet.trains.map(function (t) { return [t.id, t]; }));
    const idle = g.fleet.trains.filter(function (t) { return !t.line; });
    let count = 0, total = 0;
    for (const item of routes) {
      const lid = item.lid, s = item.s, wantSys = s.rt.sys || (CM.Metro && CM.Metro.sysOf(s.rt.line)) || 'metro';
      const short = s.units.filter(function (t) { return t.cars < s.maxCars; }).sort(function (a, b) { return a.cap - b.cap; });
      for (const t of short) {
        const index = idle.findIndex(function (car) {
          const m = F.model(car.model);
          return car.cars > t.cars && car.cars <= s.maxCars && F.sysOfModel(m) === wantSys && (s.rt.kmh <= 80 || m.kmh >= s.rt.kmh) && F.capOf(car) > t.cap && !F.overAge(g, car);
        });
        if (index >= 0) {
          const car = idle.splice(index, 1)[0];
          car.line = lid; car.svc = s.id;
        } else {
          const purchase = F.autoModel(g, s.rt, s.maxCars, t.cap + 1, t.cars + 1);
          if (!purchase || (!g.econ.isFree() && purchase.price > budget - total)) continue;
          const result = F.buy(g, lid, s.id, purchase.m.id, purchase.cars, 1, true);
          if (!result.ok) continue;
          total += result.cost;
        }
        const old = byId.get(t.id);
        if (old) { old.line = null; old.svc = null; idle.push(old); }
        count++;
      }
    }
    if (count) changed(g);
    return { count: count, total: total };
  };
  F.sellOld = function (g) {
    const ids = F.oldIds(g);
    return ids.length ? F.sell(g, ids) : { error: '没有超龄列车' };
  };
  F.setMode = function (g, lid, mode) {
    const o = g.fleet.ops[lid] || (g.fleet.ops[lid] = { mode: 'auto', n: {} });
    o.mode = mode === 'manual' ? 'manual' : 'auto';
    changed(g);
  };
  F.setManual = function (g, lid, svc, p, n) {
    const o = g.fleet.ops[lid] || (g.fleet.ops[lid] = { mode: 'manual', n: {} });
    o.n = o.n || {}; const a = o.n[svc] || (o.n[svc] = [null, null, null, null]); a[p] = Math.max(0, Math.round(n));
    changed(g);
  };

  // ---------------- 运行交路（v2.5 玩家反馈：快慢车、区间车） ----------------
  // 只改运营组织：不收费、立即生效，同时写入正式线网与草案。新交路没有列车，由玩家购买或调入后开行；取消的交路列车回到全程交路
  const applyServices = function (g, lid, list, seq) {
    CM.ui.setLineLook(lid, { svcs: list.length ? list : undefined, svcSeq: seq });
    g.refreshOperations();
  };
  F.MAX_SERVICES = 6;
  F.saveService = function (g, lid, sv) {
    if (g.jumping || g.pending) return { error: '正在结算，请稍候' };
    const L = g.net.lines[lid]; if (!L) return { error: '线路不存在' };
    const list = (L.svcs || []).slice(); let seq = L.svcSeq || 0;
    if (sv.id) { const k = list.findIndex(function (x) { return x.id === sv.id; }); if (k < 0) return { error: '交路不存在' }; list[k] = sv; }
    else { if (list.length >= F.MAX_SERVICES) return { error: '每条线路最多加开 ' + F.MAX_SERVICES + ' 个交路' }; sv.id = 'v' + (++seq); list.push(sv); }
    applyServices(g, lid, list, seq);
    g.logEvent({ tag: '运营', title: L.name + ' 调整运行交路', desc: '「' + sv.name + '」已生效：配属列车后开行。' });
    return { ok: true, id: sv.id };
  };
  F.removeService = function (g, lid, id) {
    if (g.jumping || g.pending) return { error: '正在结算，请稍候' };
    const L = g.net.lines[lid]; if (!L) return { error: '线路不存在' };
    const o = g.fleet && g.fleet.ops[lid];
    if (o && o.n) for (const k of Object.keys(o.n)) if (k.split(':')[0] === id) delete o.n[k];
    applyServices(g, lid, (L.svcs || []).filter(function (x) { return x.id !== id; }), L.svcSeq || 0);
    return { ok: true };
  };

  // ---------------- 线路运营概况（界面与提示共用） ----------------
  // 各交路：可用列车、编组超长、各时段（工作日）实际投入与所需列车、发车间隔、运力与最大断面客流
  F.lineInfo = function (g, lid) {
    const net = g.model.net; if (!net) return null;
    const C = net.C, plan = F.plan(g, net), res = g.model.resultsFor('wd'), out = [];
    C.routes.forEach(function (rt, r) {
      if (rt.lineId !== lid) return;
      const fp = plan && plan[r], re = net.rideEdge[r];
      for (let d = 0; d < (rt.loop ? 2 : 1); d++) {
        const per = [0, 1, 2, 3].map(function (p) {
          const P = res && res.per[p]; if (!P || !P.freq || P.freq.length !== net.R) return null;
          const f = P.freqDir && P.freqDir.length === 2 * net.R ? P.freqDir[2 * r + d] : P.freq[r], need = P.needDir && P.needDir.length === 2 * net.R ? P.needDir[2 * r + d] : f;
          let mx = 0; for (let q = 0; q < re.length; q++) if ((!rt.loop || (q & 1) === d) && P.load[re[q]] > mx) mx = P.load[re[q]];
          const cap = fp ? fp.cap : rt.cap;
          return { f: f, need: need, run: Math.max(0, Math.ceil(f * rt.cycleSec / 3600 - 0.05)), needN: Math.max(0, Math.ceil(need * rt.cycleSec / 3600 - 0.05)), capH: f * cap, load: mx, lf: f > 0 ? mx / (f * cap) : (mx > 0 ? 9 : 0) };
        });
        const units = fp ? fp.units[d] : [];
        let peakNeed = 0; for (const x of per) if (x) peakNeed = Math.max(peakNeed, x.needN);
        out.push({ r: r, d: d, rt: rt, id: F.svcId(rt, d), name: F.svcName(rt, d), avail: fp ? fp.avail[d] : 0, blocked: fp ? (rt.loop ? (d ? 0 : fp.blocked) : fp.blocked) : 0, units: units, per: per, cycleMin: rt.cycleSec / 60, maxCars: rt.cars, floor: F.floorNeed(rt), peakNeed: peakNeed, short: rt.svc && !(fp && fp.avail[d]) ? 0 : Math.max(0, peakNeed - (fp ? fp.avail[d] : 0)), svc: rt.svc || null, skipped: rt.skipped || 0, stops: rt.stIds.length, slow: fp ? (rt.loop && d ? 0 : fp.slow) : 0 });
      }
    });
    // 全程交路可以不配车：本线有列车跑在加开的交路上时不算缺车（每条线路至少有一个交路在运行即可）
    if (out.some(function (x) { return x.svc && x.avail > 0; })) for (const x of out) if (!x.svc && !x.avail) { x.short = 0; x.peakNeed = 0; }
    return out;
  };
  // 线路上的列车（按交路）与车辆段闲置列车
  F.trainsOf = function (g, lid, svc) { return g.fleet.trains.filter(function (t) { return t.line === lid && (svc == null || t.svc === svc); }); };

  // 超龄列车按线路计数（v2.7.1 玩家反馈：提示只说有多少列超龄，要一条条线路去找）：线路编号 → 列数，车辆段为 ''
  F.oldByLine = function (g) {
    const out = new Map(); if (!g.fleet) return out;
    for (const t of g.fleet.trains) if (ageY(g, t) > F.model(t.model).life) { const k = t.line && g.net.lines[t.line] ? t.line : ''; out.set(k, (out.get(k) || 0) + 1); }
    return out;
  };
  F.oldText = function (g, by) {
    by = by || F.oldByLine(g);
    const ids = M_sort(Array.from(by.keys()).filter(function (k) { return k; }));
    const parts = ids.map(function (k) { return g.net.lines[k].name + ' ' + by.get(k) + ' 列'; });
    if (by.get('')) parts.push('车辆段 ' + by.get('') + ' 列');
    return parts.join('、');
  };
  // ---------------- 每月：运力不足与超龄提示 ----------------
  F.monthly = function (g) {
    const fl = g.fleet; if (!fl || !g.model.trafficReady()) return;
    const ym = g.ym(), note = fl.note || (fl.note = {});
    const autoBuy = fl.autoAlloc && fl.autoBuy === true;
    if (fl.autoAlloc) {
      const released = F.releaseSurplus(g);
      let p = F.allocPlan(g); if (p.moved) F.applyAlloc(g, p);
      if (released) g.emit('toast', { kind: 'info', text: '富余列车已调回车辆段：' + released + ' 列' });
      // 买车后高峰所需列车会随运力重新估算，最多补三轮
      let spent = 0;
      for (let k = 0; autoBuy && k < 3; k++) { p = F.allocPlan(g); if (!(p.unmet > 0)) break; const b = F.autoBuy(g, p); spent += b.cost || 0; if (b.limited) fl._limited = ym; if (!b.n) break; p = F.allocPlan(g); if (p.moved) F.applyAlloc(g, p); }
      if (autoBuy) {
        const rem = Math.max(0, autoBudget(g) - spent);
        const upg = F.upgradeCrowdedTrains(g, rem);
        if (upg.count) {
          const p2 = F.allocPlan(g); if (p2.moved) F.applyAlloc(g, p2);
          g.emit('toast', { kind: 'info', text: '拥挤交路已换上 ' + upg.count + ' 列长编组车' });
        }
        const rep = F.replaceOverAge(g, Math.max(0, rem - upg.total));
        if (rep.count) g.emit('toast', { kind: 'info', text: '自动更换 ' + rep.count + ' 列超龄列车' });
      }
    }
    // 运力不足提示（v3.0 玩家反馈：提示太多）：缺口至少 2 列且达到所需的 15% 才提示；同一个月的几条线路合成一条；
    // 打开智能分配与自动购车时（缺车只因为资金不够）同一线路每 12 个月最多提一次，没打开时 6 个月
    const shortLines = [];
    // 打开智能分配与自动购车时，只有资金不够买齐（本月自动购车受限）才提示
    if (!autoBuy || fl._limited === ym) for (const lid in g.net.lines) {
      const o = fl.ops[lid]; if (o && o.mode === 'manual') continue;
      const info = F.lineInfo(g, lid); if (!info) continue;
      let short = 0, need = 0; for (const s of info) { short += s.short; need += s.peakNeed; }
      if (short >= Math.max(2, Math.ceil(need * 0.15)) && !(note['short:' + lid] > ym)) { note['short:' + lid] = ym + (autoBuy ? 12 : 6); shortLines.push([lid, short]); }
    }
    if (shortLines.length) {
      const txt = shortLines.map(function (x) { return g.net.lines[x[0]].name + '：差约 ' + x[1] + ' 列'; }).join('；');
      g.logEvent({ tag: '运营', title: '高峰运力不足：' + shortLines.length + ' 条线路', desc: txt + '。车厢会更拥挤、候车更久。' + (autoBuy ? '智能分配与自动购车已经用上全部闲置列车，资金不够买齐，资金宽裕后会继续自动购买。' : '可以购买列车、从客流较少的线路调车，或在车队页打开「智能分配与自动购车」。') });
      g.emit('toast', { kind: 'warn', text: '高峰运力不足：' + txt, fleet: shortLines[0][0] });
    }
    if (g.clock.m === 1) {
      const by = F.oldByLine(g); let old = 0; by.forEach(function (n) { old += n; });
      if (old && !(note.old > ym)) { note.old = ym + 12; g.logEvent({ tag: '运营', title: old + ' 列列车超过设计寿命', desc: '超龄列车：' + F.oldText(g, by) + '。超龄列车的运营与维护费用 ×1.25，可以在线路的「列车运营」分页出售旧车（按残值），换购新车型。' }); }
      const y = g.clock.y, fresh = MODELS.filter(function (m) { return m.from === y && (!m.maps || m.maps.indexOf(g.mapId) >= 0); });
      if (fresh.length && !(note.newY >= y)) {
        note.newY = y;
        g.logEvent({ tag: '运营', title: '新车型开放：' + fresh.map(function (m) { return m.name; }).join('、'), desc: '可以在线路的「列车运营」分页购买。车队页列出以后开放的车型。' });
        g.emit('toast', { kind: 'info', text: '新车型开放：' + fresh.map(function (m) { return m.short; }).join('、'), models: true });
      }
    }
  };

  // ---------------- 车型侧视图（购车界面） ----------------
  F.sideSVG = function (m, line, w) {
    const L = m.look, pick = function (c) { return c === 'line' ? line : c; }, body = pick(L.body), band = pick(L.band), roof = pick(L.roof), W = w || 168, H = 40;
    const ends = { early: 'square', classic: 'round', modern: 'square', current: 'round', future: 'pointed' }[L.era] || 'round';
    const car = function (x, first) {
      const cw = 74, r = ends === 'round' ? 7 : 3;
      let s = '<rect x="' + x + '" y="9" width="' + cw + '" height="22" rx="' + r + '" fill="' + body + '" stroke="#1f2731" stroke-width="0.8"/>';
      s += '<rect x="' + (x + 1) + '" y="7" width="' + (cw - 2) + '" height="3.5" rx="1.5" fill="' + roof + '"/>';
      if (L.era === 'early') s += '<rect x="' + (x + 12) + '" y="4.5" width="' + (cw - 24) + '" height="3" rx="1" fill="' + roof + '"/>';
      s += '<rect x="' + (x + 2) + '" y="' + (L.era === 'current' ? 13 : 22) + '" width="' + (cw - 4) + '" height="' + (L.era === 'current' ? 8 : 3) + '" fill="' + band + '" opacity="' + (L.era === 'future' ? 0.9 : 1) + '"/>';
      for (let i = 0; i < 4; i++) s += '<rect x="' + (x + 6 + i * 17) + '" y="13" width="10" height="6" rx="1" fill="#2b3a4a" opacity="0.85"/>';
      for (const fx of [0.3, 0.7]) s += '<rect x="' + (x + cw * fx - 3) + '" y="13" width="6" height="16" fill="none" stroke="#1f2731" stroke-width="0.5" opacity="0.6"/>';
      s += '<rect x="' + (x + 8) + '" y="31" width="14" height="3" rx="1" fill="#39424d"/><rect x="' + (x + cw - 22) + '" y="31" width="14" height="3" rx="1" fill="#39424d"/>';
      if (first && ends === 'pointed') s += '<path d="M' + (x + cw) + ' 9 Q' + (x + cw + 10) + ' 14 ' + (x + cw + 8) + ' 31 L' + (x + cw) + ' 31 Z" fill="' + body + '" stroke="#1f2731" stroke-width="0.8"/>';
      if (first) s += '<rect x="' + (x + cw - 5) + '" y="12" width="4" height="7" rx="1" fill="#2b3a4a"/>';
      return s;
    };
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true"><line x1="0" y1="35.5" x2="' + W + '" y2="35.5" stroke="#9aa5b2" stroke-width="1"/>' + car(4, false) + car(82, true) + '</svg>';
  };

  // ================= 界面 =================
  const UI = CM.UI, ic = CM.icon, AX = CM.Accessibility;
  const groupTrains = function (g, list) {
    const m = new Map();
    for (const t of list.slice().sort(function (a, b) { return ageY(g, b) - ageY(g, a); })) { const k = t.model + '|' + t.cars; let a = m.get(k); if (!a) m.set(k, a = { m: F.model(t.model), cars: t.cars, ids: [], old: 0, value: 0 }); a.ids.push(t.id); a.value += F.residual(g, t); if (ageY(g, t) > a.m.life) a.old++; }
    return Array.from(m.values()).sort(function (a, b) { return b.ids.length - a.ids.length; });
  };
  const lineColor = function (g, lid) { const L = g.net.lines[lid]; return L ? AX.line(L) : '#2f6fa8'; };
  // 线路详情「列车运营」分页
  const sfx = function (n) { if (CM.Sound) CM.Sound.play(n); };
  UI.prototype.lineOpsTab = function (el, lid) {
    const g = this.g(), self = this, fl = g.fleet, o = fl.ops[lid] || { mode: 'auto' }, manual = o.mode === 'manual', info = F.lineInfo(g, lid) || [];
    const done = function () { self.markUnsaved(); self.scheduleAutosave(); self.rerenderPage(); };
    el.appendChild(h('div', { class: 'fo-mode' },
      h('div', { class: 'seg-ctl sm' }, [['auto', '智能调度'], ['manual', '手动设定']].map(function (x) { return h('button', { class: (manual ? 'manual' : 'auto') === x[0] ? 'on' : '', 'data-silent': '1', onclick: function () { if ((manual ? 'manual' : 'auto') !== x[0]) { sfx('toggle'); F.setMode(g, lid, x[0]); done(); } } }, x[1]); })),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn sm ghost', onclick: function () { if (self.opsApp) self.opsApp.go('fleet'); else self.openPage('fleet', null, { root: true }); } }, ic('train', 14), '车队总览')));
    el.appendChild(h('div', { class: 'note' }, manual ? '手动：每个时段投入几列由你设定（不超过配属列车）。多投入发车更密、运营费用更高；投入太少车厢拥挤、候车变长。' : '智能调度：在配属列车范围内按客流与最低服务水平安排各时段投入的列车；列车不够时低运力运行，车厢拥挤、候车变长。'));
    el.appendChild(this.lineSpeedBlock(lid));
    // 分线经济参数：附加票价、商务座/头等车厢、信号系统升级（CBTC / GoA4）
    (function () {
      const L = g.net && g.net.lines && g.net.lines[lid];
      const MM = CM.Metro;
      if (!L || !MM) return;
      const isBus = MM.isBus && MM.isBus(L);
      const wrap = h('div', { class: 'mc-card mc-pad', style: { margin: '8px 0', padding: '10px 12px', display: 'grid', gap: '8px' } });
      // 1. 线路附加票价（快线/机场线等）
      const fa = +(L.fareAdd || 0);
      const faRow = h('div', { class: 'row', style: { alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('b', { style: { minWidth: '88px' } }, '线路附加票价'),
        h('div', { class: 'seg-ctl sm' }, [0, 2, 5, 10, 15, 20].map(function (v) {
          return h('button', { class: Math.abs(fa - v) < 0.01 ? 'on' : '', onclick: function () {
            L.fareAdd = v; g.netVersion++; g.opsVersion++; g.touch(); g.model && g.model.wake && g.model.wake(2); done();
          } }, v ? '+' + v + ' 元' : '不加收');
        })));
      wrap.appendChild(faRow);
      // 2. 商务座与信号系统（仅轨道制式）
      if (!isBus && MM.SIGNALS && MM.signalGrade) {
        const curSig = MM.signalGrade(L);
        const yr = g.clock ? g.clock.y : 2000;
        const sigRow = h('div', { class: 'row', style: { alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('b', { style: { minWidth: '88px' } }, '信号制式'),
          h('div', { class: 'seg-ctl sm' }, ['std', 'cbtc', 'goa4'].map(function (sid) {
            const sg = MM.SIGNALS[sid];
            const locked = yr < sg.year;
            const cost = sid !== curSig.id ? MM.signalUpgradeCost(g.net, lid, sid, yr) : 0;
            const dis = locked && curSig.id !== sid;
            return h('button', { class: curSig.id === sid ? 'on' : '', disabled: dis ? true : null, 'data-tip': sg.name + ' · 上限 ' + sg.fMax + ' 列/时' + (sg.opsK < 1 ? ' · 运营费 −' + Math.round((1 - sg.opsK) * 100) + '%' : '') + (locked ? '（' + sg.year + ' 年后开放）' : ''), onclick: function () {
              if (curSig.id === sid) return;
              if (cost > 0 && !g.econ.isFree() && !g.econ.canAffordBuild(cost)) { self.toast('建设资金不足，需要 ' + U.fmtMoney(cost), 'bad'); return; }
              if (cost > 0 && !g.econ.isFree()) g.econ.spendBuild({ upgrade: cost }, L.name + '升级信号制式至' + sg.name, g.clock);
              L.signal = sid; g.netVersion++; g.opsVersion++; g.touch(); g.model && g.model.wake && g.model.wake(2);
              sfx('service'); self.toast(L.name + '已升级为' + sg.name + '（上限 ' + sg.fMax + ' 列/时）', 'good'); done();
            } }, sg.id.toUpperCase() + (cost > 0 && !g.econ.isFree() ? ' · ' + U.fmtMoney(cost) : ''));
          })),
          h('span', { class: 'tiny muted' }, '上限 ' + curSig.fMax + ' 列/时' + (curSig.opsK < 1 ? ' · 运营费 −18%' : '')));
        wrap.appendChild(sigRow);

        const bc = Math.max(0, Math.min(2, Math.round(L.bizCars || 0)));
        const bm = +(L.bizMult || 2);
        const bizRow = h('div', { class: 'row', style: { alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('b', { style: { minWidth: '88px' } }, '商务座车厢'),
          h('div', { class: 'seg-ctl sm' }, [0, 1, 2].map(function (n) {
            return h('button', { class: bc === n ? 'on' : '', onclick: function () {
              L.bizCars = n; if (n > 0 && !L.bizMult) L.bizMult = 2; g.netVersion++; g.opsVersion++; g.touch(); g.model && g.model.wake && g.model.wake(2); done();
            } }, n ? n + ' 节' : '不设');
          })),
          bc > 0 ? h('div', { class: 'seg-ctl sm' }, [1.5, 2, 2.5, 3].map(function (m) {
            return h('button', { class: Math.abs(bm - m) < 0.01 ? 'on' : '', onclick: function () {
              L.bizMult = m; g.netVersion++; g.opsVersion++; g.touch(); g.model && g.model.wake && g.model.wake(2); done();
            } }, m + '×');
          })) : null,
          h('span', { class: 'tiny muted' }, '≥4 节编组生效'));
        wrap.appendChild(bizRow);
      }
      el.appendChild(wrap);
    })();
    if (!info.length) { el.appendChild(h('div', { class: 'note' }, '线路运营后在这里安排列车。')); return; }
    // 运行交路：全程站站停之外可以加开快车、区间车，各交路分别配车
    const kindOf = function (s) { return !s.svc ? '全程站站停' : (s.rt.stIds.length ? (s.skipped ? '停靠 ' + s.stops + ' 站 · 通过 ' + s.skipped + ' 站' : '区间 · ' + s.stops + ' 站') : ''); };
    const allStops = info.filter(function (s) { return !s.svc; });
    el.appendChild(h('div', { class: 'fl-h fo-svc-head' }, h('span', { class: 'grow' }, '运行交路 ', h('span', { class: 'tiny muted' }, (info.filter(function (s) { return s.svc; }).length ? info.length + ' 个' : '默认全程站站停'))),
      h('button', { class: 'btn sm', 'data-tip': '加开快车（跳站）或区间车（只跑一段）。只改运营组织，不收费', onclick: function () { self.showServiceEditor(lid); } }, ic('plus', 14), '新增交路')));
    const peakByBase = new Map();
    for (const s of info) { const x = s.per[0]; if (x && (s.d === 0)) { const b = s.rt.baseId != null ? s.rt.baseId : s.rt.id; peakByBase.set(b, (peakByBase.get(b) || 0) + x.f); } }
    peakByBase.forEach(function (f) { if (f > CFG.metro.fMax + 0.5) el.appendChild(self.callout('warn', 'warn', '同一条轨道上早高峰合计约 ' + U.fmtNum(f, 1) + ' 列/时，超过上限 ' + CFG.metro.fMax + ' 列/时：减少投入的列车或加长编组。')); });
    let avail = 0, short = 0, blocked = 0; for (const s of info) { avail += s.avail; short += s.short; blocked += s.blocked; }
    const all = F.trainsOf(g, lid), grp = groupTrains(g, all);
    el.appendChild(h('div', { class: 'fo-sum' },
      h('div', null, h('small', null, '配属列车'), h('b', null, all.length + ' 列')),
      h('div', null, h('small', null, '高峰需要'), h('b', { class: short ? 'bad' : '' }, info.reduce(function (s, x) { return s + x.peakNeed; }, 0) + ' 列')),
      h('div', null, h('small', null, '车型'), h('b', null, grp.length ? grp.map(function (x) { return F.shortOf(x.m); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join('、') : '—'))));
    if (short && !manual) el.appendChild(this.callout('warn', 'warn', h('span', null, '高峰运力不足：还差约 ' + short + ' 列。智能调度只调度已有列车，可以购买列车，或从客流较少的线路调车。')));
    if (blocked) el.appendChild(this.callout('bad', 'warn', blocked + ' 列列车编组超过本线站台长度，不能上线：升级沿线车站，或调往其他线路、出售。'));
    const slowN = info.reduce(function (a, x) { return a + (x.slow || 0); }, 0);
    if (slowN) el.appendChild(this.callout('bad', 'warn', slowN + ' 列列车的最高速度低于本线运行速度，不能上线：购买更快的车型，或把列车调往其他线路、出售。'));
    // 配属列车：按车型与编组分组，可调回车辆段或出售
    const pl = F.plan(g, g.model.net) || [], onRoute = new Set();
    const unitRow = function (x, warn) {
      const out = function (k) { sfx('trainMove'); F.move(g, x.ids.slice(-k), null, null); self.toast('已调回车辆段 ' + k + ' 列', 'info'); done(); };
      return h('div', { class: 'fo-unit' },
        h('span', { class: 'fo-pic', html: F.sideSVG(x.m, lineColor(g, lid), 84) }),
        h('div', { class: 'grow' }, h('b', null, F.shortOf(x.m) + ' · ' + x.cars + ' 节 × ' + x.ids.length), h('small', { class: warn ? 'bad' : '' }, warn || ('每列定员 ' + U.fmtInt(x.m.cap * x.cars) + ' 人' + (x.old ? ' · ' + x.old + ' 列超龄' : '')))),
        h('button', { class: 'btn sm ghost', 'data-tip': '调回车辆段（之后可配给其他线路）', onclick: function () { if (x.ids.length === 1) out(1); else self.showTrainQty({ title: '调回车辆段 · ' + F.shortOf(x.m), icon: 'train', max: x.ids.length, btn: '调出', note: function (k) { return k + ' 列调回车辆段，之后可配给其他线路。'; }, apply: out }); } }, '调出'),
        h('button', { class: 'btn sm ghost', 'data-tip': '按残值出售，每列约 ' + U.fmtMoney(x.value / x.ids.length), onclick: function () { self.showTrainSell(x, done); } }, '出售'));
    };
    for (const s of info) {
      const card = h('div', { class: 'fo-svc' });
      card.appendChild(h('div', { class: 'fo-svc-kind' }, h('span', { class: 'tiny muted grow' }, kindOf(s)),
        s.svc ? h('button', { class: 'btn sm ghost', onclick: function () { self.showServiceEditor(lid, s.svc); } }, ic('pencil', 13), '编辑') : null,
        s.svc && (s.d === 0 || !s.rt.loop) ? h('button', { class: 'btn sm ghost', 'data-tip': '取消这个交路，列车回到全程交路', onclick: function () { const r = F.removeService(g, lid, s.svc); if (r.error) self.toast(r.error, 'bad'); else { sfx('serviceDel'); self.toast('已取消交路，列车回到全程交路', 'info'); done(); } } }, ic('close', 13), '取消') : null));
      card.appendChild(h('div', { class: 'fo-svc-h' }, h('span', { class: 'swatch', style: { background: lineColor(g, lid) } }), h('b', { class: 'grow' }, s.name),
        h('span', { class: 'tag' }, '周转 ' + Math.round(s.cycleMin) + ' 分钟'), h('span', { class: 'tag' }, '最长 ' + s.maxCars + ' 节')));
      // 快车交路：按早高峰跟车延误推荐最省时的越行站，支持一键加入草案
      if (s.skipped && CM.Metro && CM.Metro.following && g.model && g.model.net && g.model.net.C) {
        const metro = CM.Metro, C = g.model.net.C;
        const base = info.find(function (x) { return x.r === s.rt.baseId && x.d === s.d; });
        const localFreq = base && base.per && base.per[0] ? base.per[0].f : 0;
        const sumArr = function (a) { return a ? a.reduce(function (acc, n) { return acc + n; }, 0) : 0; };
        const delay = sumArr(metro.following(C, s.rt, localFreq));
        const draftNet = g.draft ? g.draft.net : null;
        let choice = null, saving = 0;
        const local = C.routes[s.rt.baseId];
        for (const sid of (local && local.stIds) || []) {
          const station = (draftNet || C.net).stations[sid];
          if (!station || (station.passing && station.passing[lid]) || s.rt.stIds.indexOf(sid) >= 0) continue;
          const benefit = delay - sumArr(metro.following(C, s.rt, localFreq, sid));
          if (benefit > saving) { choice = station; saving = benefit; }
        }
        if (delay > 0.01) card.appendChild(h('div', { class: 'note' },
          '早高峰快车跟车约 ' + U.fmtNum(delay / 60, 1) + ' 分钟。',
          choice && saving >= 3 ? h('button', { class: 'btn sm', style: { marginLeft: '6px' }, onclick: function () {
            g.edit(function (n) { metro.setPassing(n, choice.id, lid, true); }); self.rerenderPage();
          } }, choice.name + '增设越行线 · 预计节省 ' + U.fmtNum(saving / 60, 1) + ' 分钟') : null));
      }
      const ids = new Set((pl[s.r] ? pl[s.r].units[s.d] : []).map(function (u) { return u.id; })); ids.forEach(function (id) { onRoute.add(id); });
      const gs = groupTrains(g, all.filter(function (t) { return ids.has(t.id); }));
      const units = h('div', { class: 'fo-units' });
      if (!gs.length) units.appendChild(h('div', { class: 'note' }, '这个交路还没有列车。'));
      for (const x of gs) units.appendChild(unitRow(x));
      card.appendChild(units);
      // 分时段（工作日）：投入列车、发车间隔、运力与最大断面客流
      const tbl = h('table', { class: 'tbl fo-tbl' }, h('tr', null, h('th', null, '时段'), h('th', null, '投入'), h('th', null, '间隔'), h('th', null, '运力/时'), h('th', null, '满载')));
      s.per.forEach(function (x, p) {
        if (!x) return;
        let cell;
        if (manual) {
          const cur = o.n && o.n[s.id] && o.n[s.id][p] != null ? Math.min(o.n[s.id][p], s.avail) : s.avail;
          const set = function (v) { F.setManual(g, lid, s.id, p, U.clamp(v, 0, s.avail)); done(); };
          cell = h('span', { class: 'fo-step' }, h('button', { class: 'iconbtn', disabled: cur <= 0 ? true : null, 'aria-label': '减少', onclick: function () { set(cur - 1); } }, ic('minus', 14)), h('b', null, String(cur)), h('button', { class: 'iconbtn', disabled: cur >= s.avail ? true : null, 'aria-label': '增加', onclick: function () { set(cur + 1); } }, ic('plus', 14)));
        } else cell = h('span', null, h('b', null, String(Math.min(x.run, s.avail))), x.needN > s.avail ? h('small', { class: 'bad' }, ' / 需 ' + x.needN) : null);   // 只有配属列车不够时才标出还需要几列
        tbl.appendChild(h('tr', null, h('td', null, PN[p]), h('td', null, cell), h('td', null, x.f > 0.05 ? U.fmtNum(60 / x.f, 1) + ' 分' : '停运'), h('td', null, U.fmtInt(x.capH)), h('td', { class: x.lf > 1 ? 'bad' : '' }, x.f > 0.05 ? U.fmtPct(x.lf, 0) : '—')));
      });
      card.appendChild(h('div', { class: 'tbl-wrap' }, tbl));
      card.appendChild(h('div', { class: 'row', style: { gap: '6px', marginTop: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn sm primary', onclick: function () { self.showTrainShop(lid, s.id, s.name, s.maxCars); } }, ic('plus', 14), '购买列车'),
        h('button', { class: 'btn sm', onclick: function () { self.showTrainTransfer(lid, s.id, s.name, s.maxCars); } }, ic('route', 14), '调入列车'),
        h('span', { class: 'grow tiny muted' }, '配属 ' + s.avail + ' 列 · 最低服务需要 ' + s.floor + ' 列')));
      el.appendChild(card);
    }
    // 编组超过站台长度、不能上线的列车
    const off = groupTrains(g, all.filter(function (t) { return !onRoute.has(t.id); }));
    if (off.length) {
      const lineKmh = CM.Metro.lineKmh(g.net.lines[lid]);
      el.appendChild(h('div', { class: 'fl-h' }, '不能上线的列车'));
      for (const x of off) el.appendChild(unitRow(x, lineKmh > 80 && x.m.kmh < lineKmh ? '最高 ' + x.m.kmh + ' km/h，低于本线 ' + lineKmh + ' km/h，调往其他线路或出售' : '编组超过本线站台长度，调往其他线路或出售'));
    }
    el.appendChild(this.sec('fo-rule', '列车运营说明', '', function () {
      return h('div', { class: 'note' }, h('ul', { class: 'tk-tips' },
        h('li', null, '发车频率由投入的列车数决定：间隔 ≈ 周转时间 ÷ 投入列车数，最小 2 分钟；支线单独配车，环线两个方向分别配车。'),
        h('li', null, '买车按车型与编组整列购买，编组不能超过沿线最小车站的站台长度；车型按城市与年代开放。'),
        h('li', null, '运营按车厢公里计费，老车型与超龄列车更费钱；出售按残值回收（买价的 75% 起逐年折旧，最低 8%）。'),
        h('li', null, '新线与延长按最低服务水平随线配车，费用计入建设；车辆段有闲置列车时先用闲置列车。'),
        h('li', null, '运行速度：速度越低，允许的转弯半径越小（40 km/h 约 100 m，120 km/h 约 600 m）；高于 80 km/h 的线路要用足够快的车型，运营费用也更高。'),
        h('li', null, '运行交路：快车跳过的车站不停车，节省时间但服务变少；区间车集中运力在客流大的一段。各交路分别配车，同一条轨道合计最多 ' + CFG.metro.fMax + ' 列/时，游戏不模拟越行。')));
    }, false, 'info'));
  };
  // 线路运行速度（v2.5 玩家反馈）：进入草案，确认后生效；改了速度的线路全线复核转弯半径，提速按全线长度计改造费
  UI.prototype.lineSpeedBlock = function (lid) {
    const g = this.g(), self = this, MM = CM.Metro, net = g.draft ? g.draft.net : g.net, L = net.lines[lid], cur = MM.lineKmh(L), y = g.clock.y;
    // 按制式三分（v3.29）：地铁用 speedGrades；轻轨类（电车/公交）用各自运营速度档，且都有服务等级。
    // 之前只按 isTram 二分，公交会错误落到地铁五档速度并显示「最小转弯半径 250 m，需放缓弯道」。
    const lightSys = MM.isLight(L) ? MM.sysOf(L) : null, lcfg = lightSys ? CFG[lightSys] : null;
    const bus = lightSys === 'bus';
    let tight = Infinity; for (const s of MM.lineSegs(net, lid)) { const v = MM.segGeom(net, s, g.city).minRadiusM; if (isFinite(v)) tight = Math.min(tight, v); }
    // 轻轨类与地铁统一支持「等级 → 合法速度档」（v5.66）；移除实际旅速预估提示
    const curGd = MM.sysGrade(L);
    const scfg = MM.cfgOf ? MM.cfgOf(L) : null;
    const mcfg = lightSys ? lcfg : ((scfg && scfg.grades) ? scfg : (CFG.metro.grades ? CFG.metro : null));
    const legalSpeeds = lightSys
      ? ((lcfg.gradeSpeeds && curGd && lcfg.gradeSpeeds[curGd.id]) || lcfg.speeds).slice()
      : null;
    if (legalSpeeds && legalSpeeds.indexOf(cur) < 0) legalSpeeds.unshift(cur);
    const speedBtns = lightSys
      ? legalSpeeds.map(function (v) {
        const on = cur === v, open = F.speedOpen(g.mapId, y, v, lightSys);
        const cap = (lcfg.speedCap && curGd && lcfg.speedCap[curGd.id]) || 999;
        const overCap = v > cap;
        const tierLbl = (!overCap && lcfg.gradeSpeeds && curGd && lcfg.gradeSpeeds[curGd.id])
          ? (v === lcfg.gradeSpeeds[curGd.id][0] ? '常规' : '提速') : '旧档';
        return h('button', { class: on ? 'on' : '', disabled: on || overCap ? true : null, 'data-silent': '1',
          'data-tip': v + ' km/h（' + tierLbl + '）' + (bus ? ' · 公交沿城市道路转弯，不设最小曲线半径' : '') + (overCap ? ' · 当前「' + curGd.name + '」上限 ' + cap + ' km/h，要更快请升级服务等级' : '') + (open.ok ? '' : ' · 当年没有能跑 ' + v + ' km/h 的' + (bus ? '公交' : '电车') + '车型' + (open.year ? '（' + open.year + ' 年开放）' : '')),
          onclick: function () {
            if (on) return;
            const r = g.edit(function (n) { const l = n.lines[lid]; if (!l) return { error: '线路不存在' }; l.speed = v; });
            if (r.error) self.toast(r.error, 'bad');
            else { sfx(v > cur ? 'speedUp' : 'speedDown'); self.toast((L.name || '') + ' 运营速度改为 ' + v + ' km/h，确认建设后生效', 'info'); self.rerenderPage(); }
          } }, String(v));
      })
      : (function () {
        const lineSys = MM.systemId(L), maxK = ((MM.system(L) || {}).maxKmh) || 160;
        const allowed = (mcfg && mcfg.gradeSpeeds && curGd && mcfg.gradeSpeeds[curGd.id]) || null;
        const grades = CFG.metro.speedGrades.filter(function (x) { return x.kmh <= maxK && (!allowed || allowed.indexOf(x.kmh) >= 0 || x.kmh === cur); });
        return grades.map(function (x) {
          const open = F.speedOpen(g.mapId, y, x.kmh, lineSys), over = isFinite(tight) && tight < x.minR, on = cur === x.kmh;
          const tip = x.kmh + ' km/h：最小转弯半径 ' + x.minR + ' m，运营成本 ×' + x.ops.toFixed(2) + (x.track ? '，轨道造价附加 ' + Math.round(x.track * 100) + '%' : '') + (open.ok ? '' : '；需要最高速度不低于 ' + x.kmh + ' km/h 的车型' + (open.year ? '（' + open.year + ' 年起开放）' : '')) + (over ? '；本线最急处约 ' + Math.round(tight) + ' m，要先放缓弯道' : '');
          return h('button', { class: on ? 'on' : '', disabled: on || open.ok ? null : true, 'data-tip': tip, 'data-silent': '1', onclick: function () {
            if (on) return;
            const r = g.edit(function (n) { const l = n.lines[lid]; if (!l) return { error: '线路不存在' }; if (x.kmh === 80) delete l.speed; else l.speed = x.kmh; });
            if (r.error) self.toast(r.error, 'bad'); else { sfx(x.kmh > cur ? 'speedUp' : 'speedDown'); self.toast((L.name || '') + ' 运行速度改为 ' + x.kmh + ' km/h，确认建设后生效', 'info'); self.rerenderPage(); }
          } }, String(x.kmh));
        });
      })();
    const ctl = h('div', { class: 'seg-ctl sm' }, speedBtns);
    // 轻轨类的服务等级：改的是建设性质（路权、道口、拥堵敏感度、造价、最长编组），并自动对齐合法速度区间
    const gradeRow = (lightSys || (mcfg && mcfg.grades)) ? h('div', { class: 'fo-speed', style: { marginTop: '8px' } },
      h('div', { class: 'fo-speed-h' }, h('b', { class: 'grow' }, lightSys ? '服务等级' : '线路等级'),
        h('div', { class: 'seg-ctl sm' }, (lightSys ? lcfg.grades : mcfg.grades).map(function (x) {
          const on = curGd && curGd.id === x.id;
          const rng = ((lightSys ? lcfg.gradeSpeeds : mcfg.gradeSpeeds) || {})[x.id];
          const rngTxt = rng ? rng.join('–') + ' km/h' : '';
          let tip;
          if (lightSys) {
            const congTip = x.congSens >= 0.7 ? '高峰与车流同堵' : (x.congSens > 0 ? '轻微受堵车影响' : '免疫社会车流拥堵');
            tip = x.name + (rngTxt ? '（' + rngTxt + '）' : '') + '：造价约 ' + (x.track / 10000).toFixed(2) + ' 亿/km · ' + (x.crossPerKm ? '平交 ' + x.crossPerKm + ' 口/km × ' + x.crossSec + ' s/口' : '无平交道口') + ' · ' + congTip + ' · 最长 ' + x.maxCars + (bus ? ' 辆' : ' 节') + ' · 每' + (bus ? '辆 ' : '节 ') + x.carCap + ' 人。改动会按新档位重算建设费，确认后生效';
          } else {
            tip = x.name + (rngTxt ? '（' + rngTxt + '）' : '') + '：' + (x.desc || '') + '。切换后同步调整速度档，确认建设后生效';
          }
          return h('button', { class: on ? 'on' : '', disabled: on ? true : null, 'data-silent': '1',
            'data-tip': tip,
            onclick: function () {
              if (on) return;
              const r = g.edit(function (n) {
                const l = n.lines[lid]; if (!l) return { error: '线路不存在' };
                l.grade = x.id;
                const gdTable = lightSys ? lcfg.gradeSpeeds : mcfg.gradeSpeeds;
                const allowed = gdTable && gdTable[x.id];
                if (allowed && allowed.indexOf(l.speed) < 0) {
                  const defV = x.defaultSpeed || allowed[0];
                  if (!lightSys && defV === 80) delete l.speed; else l.speed = defV;
                }
              });
              if (r.error) self.toast(r.error, 'bad');
              else { self.toast((L.name || '') + ' 的' + (lightSys ? '服务等级' : '线路等级') + '改为「' + x.name + '」，速度同步调整，确认后生效', 'info'); self.rerenderPage(); }
            } }, x.name);
        }))),
      h('div', { class: 'tiny muted' }, lightSys ? '服务等级决定路权、平交道口、抗拥堵能力与可选速度区间' : '线路等级决定设计速度区间、最小曲线半径与造价标准')) : null;
    const G = MM.speedGrade(L);
    // 公交不铺轨道、沿街转弯：不显示「最小转弯半径」，只说明无限制（v3.29）
    const radiusTxt = bus ? '公交沿城市道路转弯，不设最小曲线半径'
      : '最小转弯半径 ' + G.minR + ' m' + (isFinite(tight) ? ' · 本线最急处约 ' + Math.round(tight) + ' m' : '');
    return h('div', { class: 'fo-speed' }, h('div', { class: 'fo-speed-h' }, h('b', { class: 'grow' }, lightSys ? '运营速度' : '运行速度'), ctl, h('span', { class: 'tiny muted' }, 'km/h')),
      h('div', { class: 'tiny muted' }, radiusTxt + ' · 运营成本 ×' + G.ops.toFixed(2)),
      gradeRow);
  };
  // 新增或编辑运行交路：选类型、区间与停靠站，预览用时后保存
  UI.prototype.showServiceEditor = function (lid, id) {
    const g = this.g(), self = this, MM = CM.Metro, C = g.compiled, net = g.net, L = net.lines[lid], tp = C.topo.get(lid);
    const bases = C.routes.filter(function (r) { return r.lineId === lid && !r.svc; });
    if (!L || !tp || !bases.length) { this.toast('线路运营后才能设置交路', 'bad'); return; }
    const old = id ? (L.svcs || []).find(function (x) { return x.id === id; }) : null, loop = tp.topo === 'loop', box = h('div');
    const xfer = function (sid) { const k = C.sIndex.get(sid); return k != null && C.stationLines[k].size > 1; };
    let ri = 0, ia = 0, ib = bases[0].stIds.length - 1, skip = new Set(), kind = 'express', named = false, name = '大站快车';
    if (old) {
      const plan = MM.svcStops(tp, old); name = old.name; named = true; skip = new Set(old.skip || []);
      if (plan) { ri = plan.ri; if (!loop) { ia = plan.ia; ib = plan.ib; } }
      kind = skip.size ? 'express' : 'short';
    }
    const base = function () { return bases[ri]; }, nameOf = function (sid) { return net.stations[sid].name; };
    const autoName = function () { if (!named) name = kind === 'express' ? '大站快车' : '区间车（' + nameOf(base().stIds[ia]) + '—' + nameOf(base().stIds[ib]) + '）'; };
    const preset = function (mode) {
      skip = new Set(); const st = base().stIds;
      for (let i = ia + 1; i < ib; i++) if (mode === 'alt' ? (i - ia) % 2 === 1 && !xfer(st[i]) : (mode === 'xfer' ? !xfer(st[i]) : false)) skip.add(st[i]);
    };
    if (!old) {
      if (loop) preset('alt'); else { ib = bases[0].stIds.length - 1; preset('alt'); }
      autoName();
    }
    const svOf = function () {
      const st = base().stIds, last = st.length - 1, sk = []; for (let i = loop ? 1 : ia + 1; i < (loop ? st.length : ib); i++) if (skip.has(st[i])) sk.push(st[i]);
      const sv = { id: old ? old.id : null, name: name.trim() || '加开交路', skip: sk };
      if (!loop) { if (ia > 0) sv.from = st[ia]; if (ib < last) sv.to = st[ib]; }
      if (bases.length > 1) sv.via = st[last];
      return sv;
    };
    const draw = function () {
      box.replaceChildren();
      const st = base().stIds, sv = svOf(), plan = MM.svcStops(tp, Object.assign({}, sv)), trial = plan ? MM.patternRoute(C, L, bases[plan.ri], sv, plan) : null;
      box.appendChild(h('div', { class: 'fo-sv-row' }, h('small', null, '类型'),
        h('div', { class: 'seg-ctl sm' }, [['express', '快车（跳站）'], ['short', '区间车']].filter(function (o) { return !loop || o[0] === 'express'; }).map(function (o) {
          return h('button', { class: kind === o[0] ? 'on' : '', 'data-silent': '1', onclick: function () {
            kind = o[0];
            if (kind === 'short') { const n = st.length, a = Math.floor(n * 0.2), b = Math.max(a + 1, Math.ceil(n * 0.8) - 1); ia = a; ib = Math.min(n - 1, b); skip = new Set(); }
            else { ia = 0; ib = st.length - 1; preset('alt'); }
            autoName(); draw();
          } }, o[1]);
        }))));
      const nameIn = h('input', { type: 'text', value: name, maxlength: 16, 'aria-label': '交路名称', placeholder: '交路名称' });
      nameIn.addEventListener('input', function () { name = nameIn.value; named = true; });
      box.appendChild(h('div', { class: 'fo-sv-row' }, h('small', null, '名称'), nameIn));
      if (bases.length > 1) {
        const sel = CM.UI.dropdown({ label: '支线方向', value: ri, items: bases.map(function (r, i) { return [i, r.label]; }) });
        sel.addEventListener('change', function () { ri = +sel.value; ia = 0; ib = bases[ri].stIds.length - 1; skip = new Set(); autoName(); draw(); });
        box.appendChild(h('div', { class: 'fo-sv-row' }, h('small', null, '方向'), sel));
      }
      if (!loop) {
        const pick = function (label, cur, lo, hi, set) {
          const items = []; for (let i = lo; i <= hi; i++) items.push([i, nameOf(st[i])]);
          const sel = CM.UI.dropdown({ label: label, value: cur, items: items });
          sel.addEventListener('change', function () { set(+sel.value); autoName(); draw(); });
          return h('div', { class: 'fo-sv-row' }, h('small', null, label), sel);
        };
        box.appendChild(pick('起点站', ia, 0, ib - 1, function (v) { ia = v; }));
        box.appendChild(pick('终点站', ib, ia + 1, st.length - 1, function (v) { ib = v; }));
      }
      // 停靠站：点选切换；两端必须停靠
      const lo = loop ? 0 : ia, hi = loop ? st.length - 1 : ib, chips = h('div', { class: 'fo-sv-stops' });
      for (let i = lo; i <= hi; i++) {
        const sid = st[i], fixed = loop ? i === 0 : (i === ia || i === ib), stop = fixed || !skip.has(sid);
        chips.appendChild(h('button', { class: 'fo-sv-stop' + (stop ? ' on' : '') + (xfer(sid) ? ' xfer' : ''), disabled: fixed ? true : null, 'aria-pressed': stop ? 'true' : 'false', 'data-tip': fixed ? '起讫站必须停靠' : (stop ? '点击改为通过不停' : '点击改为停靠'), 'data-silent': '1', onclick: function () {
          if (skip.has(sid)) skip.delete(sid); else skip.add(sid);
          kind = skip.size ? 'express' : (ia > 0 || ib < st.length - 1 ? 'short' : kind); draw();
        } }, nameOf(sid)));
      }
      box.appendChild(h('div', { class: 'fo-sv-row top' }, h('small', null, '停靠站'), h('div', { class: 'grow' }, chips,
        h('div', { class: 'row', style: { gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'btn sm ghost', onclick: function () { preset('all'); kind = ia > 0 || ib < st.length - 1 ? 'short' : kind; draw(); } }, '全部停靠'),
          h('button', { class: 'btn sm ghost', onclick: function () { preset('alt'); kind = 'express'; autoName(); draw(); } }, '隔站停靠'),
          h('button', { class: 'btn sm ghost', onclick: function () { preset('xfer'); kind = 'express'; autoName(); draw(); } }, '只停换乘站')))));
      // 预览：单程用时、周转与开行所需列车
      const same = !sv.skip.length && !sv.from && !sv.to;
      if (trial) {
        const b = bases[plan.ri], a0 = loop ? 0 : plan.ia, a1 = loop ? b.legSec.length : plan.ib, dw = CFG.metro.dwell;
        let localSec = 0; for (let i = a0; i < a1; i++) localSec += b.legSec[i]; localSec += dw * Math.max(0, a1 - a0 - (loop ? 0 : 1));
        const expSec = trial.runSec + dw * Math.max(0, trial.stIds.length - (loop ? 0 : 2));
        box.appendChild(h('div', { class: 'fo-sum' },
          h('div', null, h('small', null, '停靠'), h('b', null, trial.stIds.length + ' 站'), trial.skipped ? h('small', { class: 'muted' }, '通过 ' + trial.skipped + ' 站') : null),
          h('div', null, h('small', null, '单程'), h('b', null, U.fmtNum(expSec / 60, 1) + ' 分钟'), h('small', { class: 'muted' }, '站站停 ' + U.fmtNum(localSec / 60, 1) + ' 分钟')),
          h('div', null, h('small', null, '周转'), h('b', null, Math.round(trial.cycleSec / 60) + ' 分钟'), h('small', { class: 'muted' }, '每小时 6 列约需 ' + Math.ceil(6 * trial.cycleSec / 3600) + ' 列')),
          h('div', null, h('small', null, '编组上限'), h('b', null, trial.cars + ' 节'))));
      }
      if (same) box.appendChild(h('div', { class: 'callout warn' }, '这样设置与全程站站停相同：请缩短区间或选择要通过的车站。'));
      box.appendChild(h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: function () { self.closeScreen(); self.rerenderPage(); } }, '取消'),
        h('button', { class: 'btn primary', disabled: same || !trial ? true : null, onclick: function () {
          const r = F.saveService(g, lid, svOf());
          if (r.error) { self.toast(r.error, 'bad'); return; }
          sfx('service');
          self.toast(old ? '已更新交路' : '已加开交路：购买或调入列车后开行', 'good');
          self.closeScreen(); self.markUnsaved(); self.scheduleAutosave(); self.rerenderPage();
        } }, ic('check', 14), old ? '保存' : '加开')));
      if (CM.I18n) CM.I18n.localize(box);
    };
    draw();
    this.openScreen(h('div', { class: 'card wide' }, this.cardHead('route', 'b-blue', (old ? '编辑交路 · ' : '新增交路 · ') + L.name), h('div', { class: 'note' }, '只改运营组织，不收费、立即生效；交路在配属列车后开行。'), box), function () { self.closeScreen(); self.rerenderPage(); });
  };
  // 数量输入（v2.6.1 玩家反馈）：可以直接输入数字，也可以点加减；onChange 收到 1…max 的整数
  const qtyInput = function (val, max, onChange) {
    const inp = h('input', { class: 'fo-qty', type: 'number', min: 1, max: max, step: 1, 'aria-label': '数量' });
    inp.value = val;
    const set = function (v, typing) { const k = U.clamp(Math.round(+v) || 1, 1, max); if (!typing) inp.value = k; onChange(k); return k; };
    inp.addEventListener('input', function () { if (inp.value !== '') set(inp.value, true); });
    inp.addEventListener('blur', function () { set(inp.value || 1); });
    const el = h('span', { class: 'fo-step' },
      h('button', { class: 'iconbtn', 'aria-label': '减少', onclick: function () { set((+inp.value || 1) - 1); } }, ic('minus', 14)), inp,
      h('button', { class: 'iconbtn', 'aria-label': '增加', onclick: function () { set((+inp.value || 0) + 1); } }, ic('plus', 14)));
    return { el: el, set: set, inp: inp };
  };
  // 数量对话框：一次调出或出售多列
  UI.prototype.showTrainQty = function (o) {
    const self = this, noteEl = h('div', { class: 'note' });
    let n = 1;
    const upd = function () { noteEl.textContent = o.note(n); if (CM.I18n) CM.I18n.localize(noteEl); };
    const q = qtyInput(1, o.max, function (k) { n = k; upd(); });
    upd();
    this.openScreen(h('div', { class: 'card' }, this.cardHead(o.icon, 'b-blue', o.title),
      h('div', { class: 'fo-qty-row' }, h('small', null, '数量'), q.el, h('span', { class: 'tiny muted' }, '共 ' + o.max + ' 列'), h('button', { class: 'btn sm ghost', onclick: function () { q.set(o.max); } }, '全部'), o.extra || null),
      noteEl,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: function () { self.closeScreen(); } }, '取消'), h('button', { class: 'btn primary', onclick: function () { self.closeScreen(); o.apply(n); } }, ic('check', 14), o.btn))), function () { self.closeScreen(); });
    q.inp.focus(); q.inp.select();
  };
  // 出售一组列车：先卖最旧的，按残值回收
  UI.prototype.showTrainSell = function (x, done) {
    const g = this.g(), self = this;
    const worth = function (k) { const pick = x.ids.slice(0, k); let v = 0; for (const t of g.fleet.trains) if (pick.indexOf(t.id) >= 0) v += F.residual(g, t); return v; };
    this.showTrainQty({ title: '出售列车 · ' + F.shortOf(x.m) + ' ' + x.cars + ' 节', icon: 'train', max: x.ids.length, btn: '出售', note: function (k) { return '先卖最旧的 ' + k + ' 列，按残值回收约 ' + U.fmtMoney(worth(k)) + '。'; },
      extra: g.fleet.trains.some(function (t) { return F.overAge(g, t); }) ? h('button', { class: 'btn sm', onclick: function () { self.showOverAgeSell(done, true); } }, '全选超龄列车') : null,
      apply: function (k) { const r = F.sell(g, x.ids.slice(0, k)); if (r.ok) { sfx('trainSell'); self.toast('已出售 ' + r.n + ' 列，回收 ' + U.fmtMoney(r.value), 'good'); } done(); } });
  };
  UI.prototype.showOverAgeSell = function (done, selectAll) {
    const g = this.g(), self = this, old = g.fleet.trains.filter(function (t) { return F.overAge(g, t); });
    const box = h('div'), selected = new Set(selectAll ? old.map(function (t) { return t.id; }) : []);
    const summary = h('p', { class: 'note', role: 'status' });
    const sell = h('button', { class: 'btn danger', disabled: true, onclick: function () {
      const result = F.sell(g, Array.from(selected));
      if (!result.ok) { self.toast(result.error, 'bad'); return; }
      self.closeScreen(); sfx('trainSell');
      self.toast('已出售 ' + result.n + ' 列超龄车，回收 ' + U.fmtMoney(result.value), 'good');
      done();
    } }, '出售所选');
    const update = function () {
      const value = old.reduce(function (sum, t) { return sum + (selected.has(t.id) ? F.residual(g, t) : 0); }, 0);
      summary.textContent = '已选 ' + selected.size + ' / ' + old.length + ' 列 · 回收 ' + U.fmtMoney(value);
      sell.disabled = !selected.size;
    };
    const list = h('div', { class: 'fo-units', style: { maxHeight: '240px', overflowY: 'auto', margin: '8px 0' } });
    for (const grp of groupTrains(g, old)) {
      const cb = h('input', { type: 'checkbox', checked: grp.ids.every(function (id) { return selected.has(id); }) });
      cb.addEventListener('change', function () { for (const id of grp.ids) { if (cb.checked) selected.add(id); else selected.delete(id); } update(); });
      list.appendChild(h('label', { class: 'fo-unit clickable' }, cb,
        h('div', { class: 'grow' }, h('b', null, F.shortOf(grp.m) + ' · ' + grp.cars + ' 节 × ' + grp.ids.length), h('small', null, '残值约 ' + U.fmtMoney(grp.value)))));
    }
    box.append(h('div', { class: 'row', style: { gap: '6px' } },
      h('button', { class: 'btn sm', disabled: !old.length ? true : null, onclick: function () { for (const t of old) selected.add(t.id); list.querySelectorAll('input').forEach(function (i) { i.checked = true; }); update(); } }, '全选超龄列车'),
      h('button', { class: 'btn sm ghost', onclick: function () { selected.clear(); list.querySelectorAll('input').forEach(function (i) { i.checked = false; }); update(); } }, '取消全选')),
      list, summary, h('p', { class: 'small muted' }, '范围包括各线路及车辆段。出售配属列车可能影响班次。'),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: function () { self.closeScreen(); } }, '取消'), sell));
    update();
    this.openScreen(h('div', { class: 'card' }, this.cardHead('train', 'b-blue', '出售超龄列车'), box), function () { self.closeScreen(); });
  };
  UI.prototype.showLowCapacitySell = function (done) {
    const g = this.g(), self = this;
    const groups = groupTrains(g, g.fleet.trains.filter(function (t) { return !t.line; }))
      .sort(function (a, b) { return a.cars * a.m.cap - b.cars * b.m.cap || a.m.kmh - b.m.kmh; });
    const rows = groups.map(function (group) {
      return h('div', { class: 'fo-unit' },
        h('div', { class: 'grow' }, h('b', null, F.shortOf(group.m) + ' · ' + group.cars + ' 节 × ' + group.ids.length),
          h('small', null, '每列定员 ' + U.fmtInt(group.cars * group.m.cap) + ' 人 · ' + group.m.kmh + ' km/h')),
        h('button', { class: 'btn sm', onclick: function () { self.showTrainSell(group, done); } }, '选择出售数量'));
    });
    this.openScreen(h('div', { class: 'card wide' }, this.cardHead('train', 'b-blue', '按运力出售库存列车'),
      h('p', { class: 'note' }, '车辆段列车按每列定员从低到高排列。'),
      h('div', { class: 'fo-units' }, rows),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: function () { self.closeScreen(); } }, '关闭'))),
      function () { self.closeScreen(); });
  };
  // 车辆段智能分配：先看方案再确认；分配后还差的可以一次买够
  UI.prototype.showFleetAlloc = function () {
    const g = this.g(), self = this, plan = F.allocPlan(g), fill = F.fillCost(g, plan), box = h('div');
    const finish = function () { self.closeScreen(); self.markUnsaved(); self.scheduleAutosave(); self.rerenderPage(); };
    const confirm = function (buy) {
      const res = F.confirmAlloc(g, plan, buy ? fill : null);
      if (res.stale) { self.showFleetAlloc(); return; }
      if (res.error) { self.toast(res.error, 'bad'); return; }
      sfx(buy ? 'trainBuy' : 'trainMove');
      self.toast(buy ? '已分配并买够缺口，约 ' + U.fmtMoney(fill.cost) : '已分配 ' + res.moved + ' 列到缺车的线路', 'good');
      finish();
    };
    if (!plan.needs.length) box.appendChild(h('div', { class: 'note' }, h('span', null, '各线高峰运力都够，不需要调车。'), plan.left ? h('span', null, '车辆段的 ' + plan.left + ' 列继续闲置。') : null));
    else {
      const t = h('table', { class: 'tbl' }, h('tr', null, h('th', null, '交路'), h('th', null, '配属'), h('th', null, '高峰需要'), h('th', null, '调入'), h('th', null, '还差')));
      for (const x of plan.needs) t.appendChild(h('tr', null, h('td', null, h('span', { class: 'swatch', style: { background: lineColor(g, x.lid), marginRight: '6px' } }), x.name), h('td', null, String(x.avail)), h('td', null, String(x.need)), h('td', { class: x.ids.length ? 'good' : '' }, x.ids.length ? '+' + x.ids.length : '—'), h('td', { class: x.short ? 'bad' : '' }, String(x.short))));
      box.appendChild(h('div', { class: 'tbl-wrap' }, t));
      box.appendChild(h('div', { class: 'note' }, h('span', null, plan.left ? '车辆段可分配 ' + plan.moved + ' 列，剩 ' + plan.left + ' 列。' : '车辆段可分配 ' + plan.moved + ' 列。'), h('span', null, plan.unmet ? '分配后还差 ' + plan.unmet + ' 列。' : '分配后高峰运力够用。'), plan.left && plan.unmet ? h('span', null, '剩下的列车编组超过站台长度或速度不够，不能上线。') : null));
    }
    if (fill.unavailable) box.appendChild(h('div', { class: 'note' }, '本年没有满足要求的车型'));
    box.appendChild(h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: function () { self.closeScreen(); } }, plan.needs.length ? '取消' : '完成'),
      fill.rows.length ? h('button', { class: 'btn', disabled: g.econ.canAffordBuild(fill.cost) ? null : true, 'data-tip': g.econ.canAffordBuild(fill.cost) ? '缺的列车按推荐车型购买并配属' : '资金不足：需要 ' + U.fmtMoney(fill.cost), onclick: function () { confirm(true); } }, '分配并买够缺口（约 ' + U.fmtMoney(fill.cost) + '）') : null,
      plan.moved ? h('button', { class: 'btn primary', onclick: function () { confirm(false); } }, ic('check', 14), '按此分配') : null));
    if (CM.I18n) CM.I18n.localize(box);
    this.openScreen(h('div', { class: 'card wide' }, this.cardHead('train', 'b-blue', '智能分配列车'), h('div', { class: 'note' }, '把车辆段的闲置列车分给高峰缺口最大的线路，手动调度的线路不参与。'), box), function () { self.closeScreen(); });
  };
  // 购买列车（lid 为空时买入车辆段）
  UI.prototype.showTrainShop = function (lid, svc, svcName, maxCars) {
    const g = this.g(), self = this, y = g.clock.y;
    // 按线路制式筛选车型（v3.29）：此前 F.available 不传 sys，公交/电车线打开「购买列车」只会列出地铁车型，
    // 玩家根本买不到对应制式的车。车辆段（lid 为空）仍按地铁口径。
    const L = lid && g.net.lines[lid];
    const sys = L ? CM.Metro.sysOf(L) : 'metro';
    const bus = sys === 'bus', light = sys === 'tram' || bus;
    const lineKmh = lid ? CM.Metro.lineKmh(L) : 80;
    // 轻轨类每一档运营速度都要求当年买得到跑得动的车（与 F.tooSlow 一致）；地铁仅 >80 km/h 才挑车
    // v5.71：再按服务等级筛选（如 B4 城际高速线不列出铰接公交）
    const fast = function (m) { return (light ? m.kmh >= lineKmh : (lineKmh <= 80 || m.kmh >= lineKmh)) && F.modelAllowsLine(m, L); };
    const list = F.available(g.mapId, y, sys).filter(fast), soon = F.upcoming(g.mapId, y, sys).filter(fast), col = lineColor(g, lid);
    const grade = L && (CM.Metro.sysGrade(L) || {}).name;
    const unit = bus ? '辆' : '节', consist = bus ? '车辆' : '编组';
    let sel = list[0], cars = Math.min(maxCars, sel ? sel.max : 6), n = 1;
    const gap = function () { if (!lid) return F.allocPlan(g).unmet; const s = (F.lineInfo(g, lid) || []).find(function (x) { return x.id === svc; }); return s ? s.short : 0; };
    const box = h('div');
    // 车型卡片：未开放的车型变灰、不能选，标出开放年份
    const card = function (m, lock) {
      const kids = [h('span', { class: 'fo-pic', html: F.sideSVG(m, col, 168) }), h('b', null, F.nameOf(m)),
        lock ? h('span', { class: 'fo-lock' }, ic('lock', 12), h('span', null, m.from + ' 年开放'), h('span', null, '还有 ' + (m.from - y) + ' 年'))
          : h('span', { class: 'tiny muted' }, (m.maps ? '本市车型' : '通用车型') + ' · ' + m.from + (m.to < 9999 ? '–' + m.to : ' 年起')),
        h('span', { class: 'tiny' }, '每' + unit + ' ' + m.cap + ' 人 · ' + m.kmh + ' km/h · 运营成本 ×' + m.ops.toFixed(2)),
        h('span', { class: 'tiny muted' }, F.descOf(m))];
      if (lock) return h('div', { class: 'fo-model locked' }, kids);
      return h('button', { class: 'fo-model' + (m === sel ? ' on' : ''), onclick: function () { sel = m; cars = Math.min(maxCars, m.max, Math.max(cars, 4)); draw(); } }, kids);
    };
    const draw = function () {
      box.replaceChildren();
      const grid = h('div', { class: 'fo-shop' });
      for (const m of list) grid.appendChild(card(m, false));
      if (soon.length) {
        grid.appendChild(h('div', { class: 'fo-shop-h' }, ic('lock', 13), '即将开放的车型（' + soon.length + '）'));
        for (const m of soon) grid.appendChild(card(m, true));
      }
      box.appendChild(grid);
      if (!sel) { box.appendChild(h('div', { class: 'note' }, '这一年没有可以购买的车型。')); return; }
      if (CM.WorkspaceUI && CM.WorkspaceUI.train) {
        self._wsTrainCmp = self._wsTrainCmp || { open: false, other: null };
        box.appendChild(CM.WorkspaceUI.train(g, list, sel, cars, self._wsTrainCmp));
      }
      // 公交不编组（1 辆）、电车 2–6 节、地铁沿用 4/6/8 节；此前写死 4/6/8 会让公交选不到任何编组
      const unitEach = bus ? '辆' : '列';
      const baseOpts = bus ? [1] : (sys === 'tram' ? [1, 2, 3, 4, 5, 6] : [4, 6, 8]);
      const opts = baseOpts.filter(function (c) { return c <= Math.min(maxCars, sel.max); });
      if (opts.indexOf(cars) < 0) cars = opts[opts.length - 1] || 1;
      const each = F.price(g, sel, cars, y), totEl = h('b', null, U.fmtMoney(each * n));
      // 买得起的最多列数（资金不限时不提示）
      let afford = 999;
      if (!g.econ.isFree()) { afford = 0; while (afford < 999 && g.econ.canAffordBuild(each * (afford + 1))) afford++; }
      const q = qtyInput(n, 999, function (k) { n = k; totEl.textContent = U.fmtMoney(each * n); totEl.classList.toggle('bad', n > afford); if (CM.I18n) CM.I18n.localize(totEl); });
      totEl.classList.toggle('bad', n > afford);
      const need = gap();
      box.appendChild(h('div', { class: 'fo-buy' },
        h('div', null, h('small', null, consist), h('div', { class: 'seg-ctl sm' }, opts.map(function (c) { return h('button', { class: c === cars ? 'on' : '', 'data-silent': '1', onclick: function () { cars = c; draw(); } }, c + ' ' + unit); }))),
        h('div', null, h('small', null, '数量（' + unitEach + '）'), q.el, h('div', { class: 'fo-presets' },
          h('button', { class: 'btn xs ghost', onclick: function () { q.set(n + 5); } }, '+5'), h('button', { class: 'btn xs ghost', onclick: function () { q.set(n + 10); } }, '+10'),
          need > 0 ? h('button', { class: 'btn xs ghost', 'data-tip': lid ? '这个交路高峰还差的列车数' : '全网分配完闲置列车后还差的列车数', onclick: function () { q.set(need); } }, '补足缺口 ' + need) : null,
          afford < 999 && afford > 0 ? h('button', { class: 'btn xs ghost', onclick: function () { q.set(afford); } }, '最多 ' + afford) : null)),
        h('div', null, h('small', null, '每' + unitEach), h('b', null, U.fmtMoney(each)), h('small', { class: 'muted' }, '定员 ' + U.fmtInt(sel.cap * cars) + ' 人')),
        h('div', null, h('small', null, '合计'), totEl)));
      if (!opts.length) box.appendChild(h('div', { class: 'callout warn' }, '本线站台最长 ' + maxCars + ' ' + unit + '，' + F.shortOf(sel) + ' 没有合适的' + consist + '。'));
      box.appendChild(h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: function () { self.closeScreen(); } }, '取消'),
        h('button', { class: 'btn primary', disabled: !opts.length ? true : null, onclick: function () {
          const r = F.buy(g, lid, svc, sel.id, cars, n);
          if (r.error) { self.toast(r.error, 'bad'); return; }
          sfx('trainBuy');
          self.toast('已购买 ' + F.shortOf(sel) + ' ' + cars + ' ' + unit + ' × ' + n + ' ' + unitEach + '，' + (lid ? '配属' + svcName : '停入车辆段'), 'good');
          self.closeScreen(); self.markUnsaved(); self.scheduleAutosave(); self.rerenderPage();
          if (!lid && F.allocPlan(g).moved) self.showFleetAlloc();   // 买入车辆段后直接看分配方案
        } }, ic('check', 14), '购买')));
      if (CM.I18n) CM.I18n.localize(box);
    };
    draw();
    const gradeNote = grade ? '本线为「' + grade + '」，只列出适配车型（例如铰接公交不上高速城际快线、双铰接只跑全封闭 BRT）。' : '';
    this.openScreen(h('div', { class: 'card wide' }, this.cardHead('train', 'b-blue', lid ? '购买列车 · ' + svcName : '购买列车 · 车辆段'), h('div', { class: 'note' }, (lid ? '本线站台最长 ' + maxCars + ' ' + unit + '（受沿线最小车站限制）。买到的' + (bus ? '车辆' : '整列列车') + '直接配属这个交路；车型按城市与年代开放。' : '买入后停在车辆段，可以按客流智能分配到缺车的线路。编组超过站台长度的列车不能上线，先看线路允许的编组；车型按城市与年代开放。') + gradeNote), box), function () { self.closeScreen(); });
  };
  // 调入列车：车辆段与其他线路的列车（按线路、车型与编组分组）
  UI.prototype.showTrainTransfer = function (lid, svc, svcName, maxCars) {
    const g = this.g(), self = this, box = h('div');
    const draw = function () {
      box.replaceChildren();
      const src = new Map();
      for (const t of g.fleet.trains) { if (t.line === lid && t.svc === svc) continue; const k = (t.line || '') + '|' + (t.line ? t.svc : ''); let a = src.get(k); if (!a) src.set(k, a = { line: t.line, svc: t.line ? t.svc : null, list: [] }); a.list.push(t); }
      const keys = Array.from(src.keys()).sort(function (a, b) { return (a[0] === '|' ? -1 : 0) - (b[0] === '|' ? -1 : 0); });
      if (!keys.length) box.appendChild(h('div', { class: 'note' }, '没有其他列车可以调入。'));
      for (const k of keys) {
        const s = src.get(k), L = s.line && g.net.lines[s.line];
        let use = '';
        if (L) { const inf = F.lineInfo(g, s.line) || [], av = inf.reduce(function (a, x) { return a + x.avail; }, 0), nd = inf.reduce(function (a, x) { return a + x.peakNeed; }, 0); use = '高峰需要 ' + nd + ' / 配属 ' + av + (av > nd ? '，约 ' + (av - nd) + ' 列富余' : ''); }
        const svcLabel = L && s.svc ? (F.lineInfo(g, s.line) || []).filter(function (x) { return x.id === s.svc; }).map(function (x) { return x.name; })[0] : null;
        box.appendChild(h('div', { class: 'fl-h' }, svcLabel || (L ? L.name : '车辆段（闲置）'), use ? h('span', { class: 'tiny muted', style: { marginLeft: '8px' } }, use) : null));
        const lineKmh = CM.Metro.lineKmh(g.net.lines[lid]);
        // v3.55：车型只能在同制式的线路上跑——地铁车不能开上公交/电车线，反之亦然
        const wantSys = CM.Metro.sysOf(g.net.lines[lid]);
        const targetL = g.net.lines[lid];
        for (const x of groupTrains(g, s.list)) {
          const badSys = F.sysOfModel(x.m) !== wantSys;
          const badGrade = !F.modelAllowsLine(x.m, targetL);
          const tooLong = x.cars > maxCars, slow = lineKmh > 80 && x.m.kmh < lineKmh, ok = !tooLong && !slow && !badSys && !badGrade;
          const units = { metro: '节', tram: '节', bus: '辆' }[F.sysOfModel(x.m)];
          box.appendChild(h('div', { class: 'fo-unit' },
            h('span', { class: 'fo-pic', html: F.sideSVG(x.m, lineColor(g, lid), 84) }),
            h('div', { class: 'grow' }, h('b', null, F.shortOf(x.m) + ' · ' + x.cars + ' ' + units + ' × ' + x.ids.length), ok ? null : h('small', { class: 'bad' }, badSys ? ('是' + (F.sysOfModel(x.m) === 'bus' ? '公交' : F.sysOfModel(x.m) === 'tram' ? '有轨电车' : '地铁') + '车型，不能用在' + ({ metro: '地铁', tram: '有轨电车', bus: '公交' }[wantSys]) + '线上') : badGrade ? '车型不适合本线的「' + ((CM.Metro.sysGrade(targetL) || {}).name || '') + '」服务等级' : tooLong ? '编组超过本线站台长度（最长 ' + maxCars + ' 节）' : '最高 ' + x.m.kmh + ' km/h，低于本线运行速度 ' + lineKmh + ' km/h')),
            h('button', { class: 'btn sm', disabled: ok ? null : true, onclick: function () { sfx('trainMove'); F.move(g, [x.ids[x.ids.length - 1]], lid, svc); draw(); self.markUnsaved(); } }, '调入 1 列'),
            x.ids.length > 1 ? h('button', { class: 'btn sm ghost', disabled: ok ? null : true, onclick: function () { sfx('trainMove'); F.move(g, x.ids.slice(), lid, svc); draw(); self.markUnsaved(); } }, '全部') : null));
        }
      }
      box.appendChild(h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onclick: function () { self.closeScreen(); self.scheduleAutosave(); self.rerenderPage(); } }, '完成')));
      if (CM.I18n) CM.I18n.localize(box);
    };
    draw();
    this.openScreen(h('div', { class: 'card wide' }, this.cardHead('route', 'b-blue', '调入列车 · ' + svcName), h('div', { class: 'note' }, '把车辆段的闲置列车或其他线路富余的列车调到这个交路，立即生效、不收费。'), box), function () { self.closeScreen(); self.rerenderPage(); });
  };
  // 车队总览
  UI.prototype.page_fleet = function () {
    const g = this.g(), self = this, fl = g.fleet; if (!fl) return null;
    const el = h('div'), old = fl.trains.filter(function (t) { return ageY(g, t) > F.model(t.model).life; }).length;
    let value = 0; for (const t of fl.trains) value += F.residual(g, t);
    const depot = fl.trains.filter(function (t) { return !t.line; });
    el.appendChild(h('div', { class: 'fo-sum' },
      h('div', null, h('small', null, '列车'), h('b', null, fl.trains.length + ' 列')),
      h('div', null, h('small', null, '车辆段闲置'), h('b', null, depot.length + ' 列')),
      h('div', null, h('small', null, '残值合计'), h('b', null, U.fmtMoney(value))),
      h('div', null, h('small', null, '超龄'), h('b', { class: old ? 'bad' : '' }, old + ' 列'))));
    const oldBy = F.oldByLine(g);
    if (old) el.appendChild(h('div', { class: 'callout warn', style: { marginTop: '6px' } }, h('span', null, '超龄列车：' + F.oldText(g, oldBy) + '。运营与维护费用 ×1.25。'),
      h('button', { class: 'btn sm', style: { marginLeft: '8px' }, onclick: function () { const ids = F.oldIds(g), v = g.fleet.trains.filter(function (t) { return ids.indexOf(t.id) >= 0; }).reduce(function (a, t) { return a + F.residual(g, t); }, 0);
        self.confirm('出售全部超龄列车', '出售 ' + ids.length + ' 列超龄列车，按残值回收约 ' + U.fmtMoney(v) + '。' + (fl.autoAlloc && fl.autoBuy === true ? '「智能分配与自动购车」打开着，下月初会按推荐车型补车。' : '出售后这些线路会缺车，可以买新车补上。'), '出售', function () { const r = F.sellOld(g); if (r.ok) { sfx('trainSell'); self.toast('已出售 ' + r.n + ' 列超龄列车，回收 ' + U.fmtMoney(r.value), 'good'); self.markUnsaved(); self.rerenderPage(); } });
      } }, '一键出售超龄列车')));
    const tbl = h('table', { class: 'tbl' }, h('tr', null, h('th', null, '线路'), h('th', null, '配属'), h('th', null, '高峰需要'), h('th', null, '超龄'), h('th', null, '运营')));
    for (const lid of M_sort(Object.keys(g.net.lines))) {
      const L = g.net.lines[lid], inf = F.lineInfo(g, lid) || [], av = inf.reduce(function (a, x) { return a + x.avail; }, 0), nd = inf.reduce(function (a, x) { return a + x.peakNeed; }, 0), o = fl.ops[lid];
      tbl.appendChild(h('tr', { class: 'clickable', onclick: function () { if (self.opsApp) self.opsApp.go('lines', lid); else self.openObj('line', lid, 'ops'); } }, h('td', null, h('span', { class: 'swatch', style: { background: AX.line(L), marginRight: '6px' } }), L.name), h('td', null, String(av)), h('td', { class: nd > av ? 'bad' : '' }, String(nd)), h('td', { class: oldBy.get(lid) ? 'bad' : '' }, String(oldBy.get(lid) || 0)), h('td', null, o && o.mode === 'manual' ? '手动' : '智能')));
    }
    el.appendChild(h('div', { class: 'tbl-wrap' }, tbl));
    el.appendChild(h('div', { class: 'fl-h fo-svc-head', style: { marginTop: '10px' } }, h('span', { class: 'grow' }, '车辆段'),
      h('button', { class: 'btn sm', onclick: function () {
        const res = F.rebalance(g);
        if (res.moved > 0) { sfx('trainMove'); self.toast('已按同公司同制式跨线自动调剂 ' + res.moved + ' 列列车', 'good'); self.markUnsaved(); self.rerenderPage(); }
        else self.toast('当前同公司同制式线路间无需跨线调剂', 'info');
      } }, ic('route', 14), '自动平衡车队'),
      h('button', { class: 'btn sm', onclick: function () { self.showTrainShop(null, null, '车辆段', 8); } }, ic('plus', 14), '购买入库'),
      h('button', { class: 'btn sm primary', onclick: function () { self.showFleetAlloc(); } }, ic('train', 14), '智能分配')));
    const curPref = fl.buyPref || 'bal';
    el.appendChild(h('div', { class: 'fo-auto' },
      h('span', { class: 'grow' }, h('b', null, '自动购车偏好'), h('small', null, '决定缺车自动购车时的优先选型策略')),
      h('div', { class: 'seg-ctl sm' }, (F.BUY_PREFS || [['econ', '经济'], ['bal', '均衡'], ['cap', '大运量'], ['speed', '高速']]).map(function (bp) {
        return h('button', { class: curPref === bp[0] ? 'on' : '', onclick: function () { fl.buyPref = bp[0]; sfx('toggle'); self.markUnsaved(); self.rerenderPage(); } }, bp[1]);
      }))));
    const allocOn = !!fl.autoAlloc, buyOn = allocOn && fl.autoBuy === true;
    const setting = function (key, label, desc, on, disabled) {
      return h('div', { class: 'fo-auto' }, h('span', { class: 'grow' }, h('b', null, label), h('small', null, desc)),
        h('button', { class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': label,
          disabled: disabled || null, onclick: function () { fl[key] = !fl[key]; sfx('toggle'); self.markUnsaved(); self.rerenderPage(); }
        }, h('i')));
    };
    el.append(setting('autoAlloc', '每月自动分配闲置列车', '月初把车辆段的列车调给缺车的交路。手动调度的线路不参与。', allocOn, false),
      setting('autoBuy', '缺车时自动购车', '开启智能分配后，按资金购买推荐车型补足缺口。', buyOn, !allocOn));
    if (!depot.length) el.appendChild(h('div', { class: 'note' }, '没有闲置列车。线路调整后没有归属的列车、从线路调回的列车和买入车辆段的列车停在这里。'));
    const refresh = function () { self.markUnsaved(); self.scheduleAutosave(); self.rerenderPage(); };
    if (depot.length || old) el.appendChild(h('div', { class: 'row', style: { gap: '6px', margin: '6px 0', flexWrap: 'wrap' } },
      depot.length ? h('button', { class: 'btn sm', onclick: function () { self.showLowCapacitySell(refresh); } }, '按运力出售库存列车') : null,
      old ? h('button', { class: 'btn sm', onclick: function () { self.showOverAgeSell(refresh, true); } }, '筛选出售超龄列车（' + old + ' 列）') : null));
    for (const x of groupTrains(g, depot)) el.appendChild(h('div', { class: 'fo-unit' },
      h('span', { class: 'fo-pic', html: F.sideSVG(x.m, '#2f6fa8', 84) }),
      h('div', { class: 'grow' }, h('b', null, F.shortOf(x.m) + ' · ' + x.cars + ' ' + (x.m.bus ? '辆' : '节') + ' × ' + x.ids.length), h('small', null, '残值约 ' + U.fmtMoney(x.value) + (x.old ? ' · ' + x.old + (x.m.bus ? ' 辆' : ' 列') + '超龄' : ''))),
      h('button', { class: 'btn sm ghost', onclick: function () { self.showTrainSell(x, refresh); } }, '出售')));
    el.appendChild(h('div', { class: 'note', style: { marginTop: '8px' } }, '在线路的「列车运营」分页也可以调入车辆段的列车，或为单个交路买车。'));
    // 车型一览：三种制式分别列出（v3.29）。此前只列地铁车型，公交/电车玩家看不到自己的车。
    const y = g.clock.y, ml = h('div', { class: 'fo-units' });
    const SYS_LABEL = { metro: '地铁', hsr: '高铁', tram: '有轨电车', bus: '公共汽车' };
    for (const sys of ['metro', 'hsr', 'tram', 'bus']) {
      for (const m of F.available(g.mapId, y, sys).concat(F.upcoming(g.mapId, y, sys))) {
        const on = m.from <= y;
        ml.appendChild(h('div', { class: 'fo-unit' + (on ? '' : ' locked') },
          h('span', { class: 'fo-pic', html: F.sideSVG(m, '#2f6fa8', 60) }),
          h('div', { class: 'grow' }, h('b', null, SYS_LABEL[sys] + ' · ' + F.nameOf(m)), h('small', null, '每' + (sys === 'bus' ? '辆' : '节') + ' ' + m.cap + ' 人 · 运营成本 ×' + m.ops.toFixed(2))),
          on ? h('small', { class: 'good fo-st' }, '在售') : h('span', { class: 'fo-lock fo-st' }, ic('lock', 12), m.from + ' 年开放')));
      }
    }
    el.appendChild(h('div', { class: 'fl-h', style: { marginTop: '12px' } }, '车型一览'));
    el.appendChild(ml);
    el.appendChild(h('div', { class: 'note' }, '车型按城市与年代开放：开放当年 1 月会发出通知，已停产的车型不再列出。'));
    return { title: '车队', el: el };
  };
  const M_sort = function (ids) { return CM.Metro.sortIds(ids); };
})(window.CM);
