'use strict';
// 柏林 1900 剧本适配层（移植 Starry 2.1）：把 CM.BerlinRail 的运营权/分治/战时规则接到本地既有模块，
// 不改动其它地图的行为。所有钩子都以 g.mapId === 'be' 为界，非柏林地图完全走原逻辑。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const BR = CM.BerlinRail, B = CM.Berlin, W = CM.BerlinWar;
  if (!BR || !B || !W) return;
  const isBe = g => !!(g && g.mapId === 'be');

  // ---- 运营权接口：柏林的舍讷贝格市营线交给 Starry 版模块，其余地图仍用本地运营权 ----
  const RC = CM.RailConcessions;
  if (RC) {
    RC.phaseDates = Object.assign({}, RC.phaseDates, BR.phaseDates);
    const oldCompile = RC.compile;
    RC.compile = function (net, g, state) { return isBe(g) ? BR.compile(net, g, state) : oldCompile.apply(this, arguments); };
    const oldDefs = RC.definitions;
    RC.definitions = function (g) { return isBe(g) ? [BR.definition(g)].filter(Boolean) : oldDefs.apply(this, arguments); };
    const oldDef = RC.definition;
    RC.definition = function (g) { return isBe(g) ? BR.definition(g) : oldDef.apply(this, arguments); };
    const oldAvail = RC.available;
    RC.available = function (g, d) { return isBe(g) ? BR.available(g, d) : oldAvail.apply(this, arguments); };
    const oldTerms = RC.terms;
    RC.terms = function (g, d, st) { return isBe(g) ? BR.terms(g, d, st) : oldTerms.apply(this, arguments); };
    const oldMonthly = RC.monthly;
    RC.monthly = function (g) { return isBe(g) ? BR.monthly(g) : oldMonthly.apply(this, arguments); };
    const oldChange = RC.change;
    if (oldChange) RC.change = function (g, a, b) { return isBe(g) ? BR.change(g, a, b) : oldChange.apply(this, arguments); };
    const oldDue = RC.due;
    if (oldDue) RC.due = function (g, d, p) { return isBe(g) ? BR.due(g, d, p) : oldDue.apply(this, arguments); };
    const oldSync = RC.syncHistorical;
    if (oldSync) RC.syncHistorical = function (g, isInit) {
      return isBe(g) ? (BR.syncBerlinEntities ? BR.syncBerlinEntities(g, isInit) : false) : oldSync.apply(this, arguments);
    };
  }

  // ---- 通胀折算（1919–1923）：现金购买力与旧债本金按年递减 ----
  if (CM.Economy && !CM.Economy.prototype.berlinRevalue) {
    CM.Economy.prototype.berlinRevalue = function (y, m) {
      if (this.isFree() || y < 1919 || y > 1923 || (y === 1923 && m >= 11) || this.cur.berlinRate) return;
      const rate = this.cur.berlinRate = y === 1923 ? 0.25 : y === 1922 ? 0.05 : 0.01;
      const loss = Math.max(0, this.funds) * rate;
      this.spend('inflationLoss', loss);
      if (loss) this.log('inflationLoss', -loss, 'gen', '现金购买力折算', { y: y, m: m, d: 1 });
      this.cur.debtRelief = 0;
      for (const bond of this.bonds || []) if (!bond.done && bond.issued && bond.issued[0] < 1919) {
        this.cur.debtRelief += bond.amount * rate;
        bond.amount *= 1 - rate;
      }
    };
  }

  // ---- 月度结算：通胀折算、分治财政、战时抢修推进与复运切换 ----
  if (CM.Game && CM.Game.prototype.monthGen) {
    const oldMonth = CM.Game.prototype.monthGen;
    CM.Game.prototype.monthGen = function* () {
      const g = this;
      if (isBe(g)) {
        if (g.econ && g.econ.berlinRevalue) g.econ.berlinRevalue(g.clock.y, g.clock.m);
        B.targets(g);
        if (g.clock.y === 1945 && g.clock.m === 4) W.transition(g, true);
        if (g.clock.y === 1945 && g.clock.m === 5) W.transition(g, false);
      }
      const ok = yield* oldMonth.apply(this, arguments);
      if (isBe(g)) B.manage(g);
      return ok;
    };
  }

  // ---- 画面：分治边界、封墙期间过境站与中断区间 ----
  if (CM.Renderer && CM.Renderer.prototype.render) {
    const oldRender = CM.Renderer.prototype.render;
    CM.Renderer.prototype.render = function (dt, ui) {
      oldRender.call(this, dt, ui);
      const g = this.game, R = this;
      if (!isBe(g) || !this.ctx || !this.segPx) return;
      const ctx = this.ctx, dpr = this.dpr || 1, t = this.tEase || 0;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (B.dual(g) && g.clock.y < 1990) {
        const proj = (CM.curMap() && CM.curMap().geo && CM.curMap().geo.proj) || null;
        if (proj) {
          ctx.beginPath();
          B.border.forEach(function (ll, i) {
            const p = R.P((ll[1] - proj.lon0) * proj.kx, (proj.lat0 - ll[0]) * proj.ky, 0);
            if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
          });
          ctx.strokeStyle = B.wall(g) ? '#982c39' : '#685c80';
          ctx.lineWidth = 2; ctx.setLineDash([8, 5]); ctx.stroke(); ctx.setLineDash([]);
        }
      }
      const C = g.compiled;
      if (C && C.beBlocked) {
        ctx.fillStyle = '#343541';
        for (const id of C.beGhost || []) {
          const s = C.net.stations[id]; if (!s) continue;
          const p = R.P(s.x, s.y, 0);
          ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = '#be4436'; ctx.lineWidth = 4; ctx.setLineDash([6, 5]);
        for (const id of C.beBlocked) {
          const arr = this.segPx.get(id); if (!arr || arr.length < 4) continue;
          ctx.beginPath(); ctx.moveTo(arr[0], arr[1]);
          for (let i = 2; i < arr.length; i += 2) ctx.lineTo(arr[i], arr[i + 1]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      if (W.active(g) && C) {
        const off = W.blocks(g, C.net) || new Set();
        ctx.strokeStyle = '#555966'; ctx.lineWidth = 5; ctx.setLineDash([7, 5]);
        for (const id of off) {
          const arr = this.segPx.get(id); if (!arr || arr.length < 4) continue;
          ctx.beginPath(); ctx.moveTo(arr[0], arr[1]);
          for (let i = 2; i < arr.length; i += 2) ctx.lineTo(arr[i], arr[i + 1]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    };
  }

  // ---- 小断面改大断面（1923 年起）----
  if (CM.Metro && !CM.Metro.reprofile) {
    CM.Metro.reprofile = function (net, lid, year) {
      const line = net.lines[lid];
      if (!CFG.systems || !CFG.systems.berlinProfiles || !line || CM.Metro.systemId(line) !== 'metro') return { error: '请选择柏林小断面线路' };
      if (!CM.Metro.systemOpen('be-large', year)) return { error: '大断面于 1923 年开放' };
      line.sys = 'be-large';
      return { ok: true };
    };
  }
})(window.CM);
