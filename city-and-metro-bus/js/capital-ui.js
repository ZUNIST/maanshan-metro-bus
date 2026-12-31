'use strict';
// 财经中心 UI（方案 3 悬浮抽屉 + 方案 1 宽屏双栏指挥台 混合版）
// 默认以 380px 右侧毛玻璃抽屉打开（不遮挡地图），点击「展开指挥台 ↗」切入宽屏双栏工作台；
// 融合 B（集团委贷/可转债/控股分红/DSCR）+ C（PopFlow 人口税基/评级/跨城 SPV）+ A（轨交 REITs 证券化）。
(function (CM) {
  const U = CM.U, h = U.h;
  const UI = CM.UI;
  if (!UI) return;
  const proto = UI.prototype || UI;

  function fmtM(v) {
    if (!Number.isFinite(v)) return '—';
    return U.fmtMoney(v);
  }
  function fmtPct(v) {
    return (v * 100).toFixed(2) + '%';
  }
  function dscrCls(d) {
    if (d >= 1.35) return 'good';
    if (d >= 1.0) return 'warn';
    return 'bad';
  }
  function dscrTxt(d) {
    if (!Number.isFinite(d) || d >= 9.0) return '≥3.0×';
    return d.toFixed(2) + '×';
  }

  function buildEntities(g) {
    const E = g.econ, Cap = CM.Capital;
    const list = [];
    const multi = !!(E.cityAccounts && CM.Guangfo && CM.Guangfo.ids && CM.Guangfo.ids.length >= 2);
    if (multi) {
      for (const cid of CM.Guangfo.ids) {
        const cr = E.creditProfile(g.clock.y, cid);
        const w = CM.Guangfo.grantWeights ? CM.Guangfo.grantWeights(g.clock.y) : null;
        const sumW = w ? (CM.Guangfo.sum(w) || 1) : 1;
        const defId = CM.Guangfo.ids[0];
        const debt = (E.bonds || []).reduce((s, b) => s + ((b.account || defId) === cid && !b.done ? E.bondRem(b) : 0), 0);
        list.push({
          id: 'city:' + cid,
          cityId: cid,
          kind: 'city',
          name: (CM.Guangfo.names[cid] || cid) + '财政',
          tag: cid === defId ? '主城账户' : '跨城账户',
          color: cid === defId ? '#2b6cb0' : (cid === 'ms' ? '#2a9d8f' : '#d97706'),
          grade: cr.grade,
          spread: cr.spread,
          cash: E.isFree() ? 1e9 : (E.cityAccounts.cash[cid] || 0),
          capex: E.cityAccounts.capital[cid] || 0,
          debt: debt,
          dscr: Cap.dscr(g, 'city:' + cid),
          cur: E.cityAccounts.cur[cid] || {},
          active: E.cityAccounts.active === cid,
        });
      }
    } else {
      const cr = E.creditProfile(g.clock.y);
      list.push({
        id: 'gov',
        cityId: 'main',
        kind: 'city',
        name: ((CM.DATA && CM.DATA.city) || '本城') + '公营财政',
        tag: '公营主网',
        color: '#2b6cb0',
        grade: cr.grade,
        spread: cr.spread,
        cash: E.isFree() ? 1e9 : (E.funds || 0),
        capex: E.capex || 0,
        debt: E.debtTotal ? E.debtTotal() : 0,
        dscr: Cap.dscr(g, 'gov'),
        cur: E.cur || {},
        active: true,
      });
    }
    for (const co of (g.companies || [])) {
      if (!co || (co.kind !== 'private' && co.kind !== 'state_rail')) continue;
      const cr = (co.kind === 'private' && CM.Private && CM.Private.creditProfile) ? CM.Private.creditProfile(g, co) : { grade: 'AAA', spread: 0, used: 0, limit: 0 };
      const eq = co.equity || { govPct: 0 };
      list.push({
        id: 'co:' + co.id,
        coId: co.id,
        co: co,
        kind: co.kind,
        name: co.name,
        tag: co.kind === 'state_rail' ? '国铁实体' : ('私铁 · 持股 ' + (eq.govPct || 0) + '%'),
        color: co.color || '#d4537e',
        grade: cr.grade || '—',
        spread: cr.spread || 0,
        cash: (co.fin && co.fin.cash) || 0,
        capex: 0,
        debt: cr.used || 0,
        dscr: Cap.dscr(g, 'co:' + co.id),
        cur: co.fin || {},
        active: false,
      });
    }
    return list;
  }

  function forecastSvg(rows) {
    if (!rows || !rows.length) return h('div', { class: 'tiny muted' }, '暂无在途债务排期');
    const maxV = Math.max(1000, ...rows.map(r => (r.interest || 0) + (r.principal || 0))) * 1.15;
    const bw = 24, gap = 14, H = 118, W = rows.length * (bw + gap) + 16;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'cap-svg');
    const baseLine = document.createElementNS(NS, 'line');
    baseLine.setAttribute('x1', 6); baseLine.setAttribute('y1', H - 22);
    baseLine.setAttribute('x2', W - 6); baseLine.setAttribute('y2', H - 22);
    baseLine.setAttribute('stroke', 'currentColor'); baseLine.setAttribute('stroke-opacity', '0.15');
    svg.appendChild(baseLine);
    rows.forEach((r, i) => {
      const x = 10 + i * (bw + gap);
      const hp = Math.round(((r.principal || 0) / maxV) * (H - 34));
      const hi = Math.round(((r.interest || 0) / maxV) * (H - 34));
      const yp = H - 22 - hp, yi = yp - hi;
      const tot = (r.principal || 0) + (r.interest || 0);
      const warn = tot > maxV * 0.72;
      const rp = document.createElementNS(NS, 'rect');
      rp.setAttribute('x', x); rp.setAttribute('y', yp); rp.setAttribute('width', bw); rp.setAttribute('height', Math.max(0, hp)); rp.setAttribute('rx', 3);
      rp.setAttribute('fill', warn ? '#c98200' : '#2f6fa8'); rp.setAttribute('fill-opacity', '0.88');
      svg.appendChild(rp);
      const ri = document.createElementNS(NS, 'rect');
      ri.setAttribute('x', x); ri.setAttribute('y', yi); ri.setAttribute('width', bw); ri.setAttribute('height', Math.max(0, hi)); ri.setAttribute('rx', 3);
      ri.setAttribute('fill', '#e07a5f'); ri.setAttribute('fill-opacity', '0.88');
      svg.appendChild(ri);
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', x + bw / 2); t.setAttribute('y', H - 7); t.setAttribute('text-anchor', 'middle');
      t.setAttribute('font-size', '10'); t.setAttribute('fill', 'currentColor'); t.setAttribute('fill-opacity', '0.68');
      t.textContent = String(r.y).slice(2);
      svg.appendChild(t);
    });
    return h('div', { class: 'cap-svg-wrap' }, svg);
  }

  function equityTreeSvg(g) {
    const subs = (g.companies || []).filter(c => c && (c.kind === 'private' || c.kind === 'state_rail'));
    if (!subs.length) return h('div', { class: 'tiny muted' }, '当前地图暂无私铁或国铁实体公司');
    const n = Math.min(subs.length, 6), W = Math.max(520, n * 130), H = 178;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'cap-svg');
    const cx = W / 2;

    const add = (tag, attrs, text) => {
      const el = document.createElementNS(NS, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      if (text != null) el.textContent = text;
      svg.appendChild(el);
      return el;
    };

    const step = W / n;
    subs.slice(0, n).forEach((co, i) => {
      const nx = step * i + step / 2;
      const eq = co.equity || { govPct: 0 };
      const pct = eq.govPct || 0;
      const col = co.color || '#2f6fa8';
      add('path', {
        d: 'M ' + cx + ' 44 C ' + cx + ' 78, ' + nx + ' 68, ' + nx + ' 104',
        fill: 'none', stroke: col, 'stroke-width': pct >= 51 ? '2.5' : '1.8',
        'stroke-dasharray': pct >= 25 ? '' : '4 3', 'stroke-opacity': '0.9'
      });
      add('rect', { x: nx - 28, y: 66, width: 56, height: 18, rx: 9, fill: 'var(--surface-solid)', stroke: col, 'stroke-width': '1.2' });
      add('text', { x: nx, y: 78, 'text-anchor': 'middle', 'font-size': '10', 'font-weight': '600', fill: 'var(--text)' },
        pct + '%' + (pct >= 100 ? ' 全资' : (pct >= 51 ? ' 控' : (pct >= 25 ? ' 免L2' : ''))));
      add('rect', { x: nx - 56, y: 104, width: 112, height: 50, rx: 9, fill: 'var(--surface-2)', stroke: col, 'stroke-width': '1.4' });
      const shortNm = co.name.replace(/（.*?）|\(.*?\)|有限责任公司|股份有限公司|有限公司|集团公司|集团/g, '').trim();
      const dispNm = shortNm.length > 8 ? shortNm.slice(0, 8) : (shortNm || co.name.slice(0, 7));
      add('text', { x: nx, y: 124, 'text-anchor': 'middle', 'font-size': '11', 'font-weight': '700', fill: 'var(--text)' }, dispNm);
      const divTxt = co.fin && co.fin.divPaid ? ('分红 ' + fmtM(co.fin.divPaid)) : (co.kind === 'state_rail' ? '国铁实体' : '待派息');
      add('text', { x: nx, y: 142, 'text-anchor': 'middle', 'font-size': '10', fill: 'var(--muted)' }, divTxt);
    });

    add('rect', { x: cx - 104, y: 8, width: 208, height: 36, rx: 10, fill: 'var(--accent-soft)', stroke: 'var(--accent)', 'stroke-width': '1.5' });
    add('text', { x: cx, y: 24, 'text-anchor': 'middle', 'font-size': '12', 'font-weight': '700', fill: 'var(--text)' }, '公营控股主体');
    add('text', { x: cx, y: 38, 'text-anchor': 'middle', 'font-size': '10', fill: 'var(--muted)' }, (CM.DATA && CM.DATA.city) || '集团总部');

    return h('div', { class: 'cap-svg-wrap' }, svg);
  }

  // ---- 形态 3：精简悬浮抽屉（默认打开，不挡 65% 地图） ----
  proto.finDrawer = function (body) {
    const self = this, g = this.g(), E = g.econ, Cap = CM.Capital;
    if (!Cap) return;
    Cap.ensure(g);
    const ents = buildEntities(g);
    const curId = self._capEnt || ents[0].id;
    const ent = ents.find(x => x.id === curId) || ents[0];
    self._capEnt = ent.id;
    const sum = Cap.summary(g);
    const multi = !!(E.cityAccounts && CM.Guangfo && CM.Guangfo.ids.length >= 2);
    const reitsEl = Cap.reitsEligible(g, ent.kind === 'city' ? ent.cityId : undefined);
    const cm = (g.capital.cityMetrics && g.capital.cityMetrics[ent.cityId || 'main']) || null;

    // 顶栏：主体下拉 + 一键展开双栏指挥台
    const sel = h('select', { class: 'cap-select', onchange: function (e) { self._capEnt = e.target.value; self.rerenderPage(); } },
      ...ents.map(e => h('option', { value: e.id, selected: e.id === ent.id ? 'selected' : null }, e.name)));
    body.appendChild(h('div', { class: 'cap-drawer-top' },
      sel,
      h('button', { class: 'btn sm primary', onclick: function () { self.finWide = true; self.rerenderPage(); } }, '展开指挥台 ↗')));

    // 2x2 核心 KPI
    body.appendChild(h('div', { class: 'cap-kpi-grid cap-kpi-2' },
      h('div', { class: 'cap-kpi' },
        h('small', null, '可用 / 专项资金'),
        h('b', { class: 'num' }, (E.isFree() && ent.kind === 'city' ? '无限' : fmtM(ent.cash)) + (ent.capex > 0 ? ' + ' + fmtM(ent.capex) : ''))),
      h('div', { class: 'cap-kpi' },
        h('small', null, '信用评级 / DSCR'),
        h('b', { class: 'num' }, ent.grade + ' · ', h('span', { class: dscrCls(ent.dscr) }, dscrTxt(ent.dscr)))),
      h('div', { class: 'cap-kpi' },
        h('small', null, '在途负债 / REITs'),
        h('b', { class: 'num' }, fmtM(ent.debt) + ' / ' + fmtM(sum.reitsRaised))),
      h('div', { class: 'cap-kpi' },
        h('small', null, '人口月净流'),
        h('b', { class: 'num ' + (cm && cm.popNetMonth > 0 ? 'good' : (cm && cm.popNetMonth < 0 ? 'bad' : '')) }, cm ? ((cm.popNetMonth >= 0 ? '+' : '-') + (Math.abs(cm.popNetMonth) >= 10000 ? (Math.abs(cm.popNetMonth) / 10000).toFixed(2) + '万' : Math.round(Math.abs(cm.popNetMonth))) + '人/月') : '待结算'))));

    // 快捷财经操作条
    body.appendChild(h('div', { class: 'cap-quick-bar' },
      h('button', { class: 'btn xs primary', onclick: function () { self.finWide = true; self._capTab = 'debt'; self.rerenderPage(); } }, '+ 发债/资本'),
      h('button', { class: 'btn xs ghost', onclick: function () {
        if (reitsEl.maxRaise < 1000) { self.finWide = true; self._capTab = 'debt'; self.rerenderPage(); return; }
        const r = Cap.issueReits(g, { account: ent.kind === 'city' ? ent.cityId : undefined, amount: Math.min(reitsEl.maxRaise, Math.max(10000, Math.round(reitsEl.maxRaise * 0.5))) });
        if (!r.ok) return self.toast(r.why, 'bad');
        g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
        self.toast('已发行 REITs 盘活 ' + fmtM(r.reit.raised) + '（入专项户，不计负债率）', 'good');
        self.rerenderPage();
      } }, '打包 REITs'),
      multi ? h('button', { class: 'btn xs ghost', onclick: function () { self.finWide = true; self._capTab = 'debt'; self.rerenderPage(); } }, '跨城委贷') : null,
      h('button', { class: 'btn xs ghost', onclick: function () { self.finWide = true; self._capTab = 'equity'; self.rerenderPage(); } }, '股权/可转债')));

    // 股权持股速览
    const cos = (g.companies || []).filter(c => c && (c.kind === 'private' || c.kind === 'state_rail'));
    if (cos.length) {
      const box = h('section', { class: 'fin-box' },
        h('div', { class: 'row between', style: { marginBottom: '6px' } },
          h('h3', null, '股权持股速览'),
          h('button', { class: 'btn xs ghost', onclick: function () { self.finWide = true; self._capTab = 'equity'; self.rerenderPage(); } }, '拓扑与运作 →')));
      for (const co of cos.slice(0, 4)) {
        const eq = co.equity || { govPct: 0 };
        const pct = eq.govPct || 0;
        const pol = (eq.divPolicy && Cap.DIV_POLICIES[eq.divPolicy]) ? Cap.DIV_POLICIES[eq.divPolicy].label : (pct >= 51 ? '可设分红策略' : (pct >= 25 ? '已免 L2 准入费' : '可增持参股'));
        box.appendChild(h('div', { class: 'cap-mini-row' },
          h('div', { class: 'grow' },
            h('div', { style: { fontWeight: 600, fontSize: '12px' } }, co.name),
            h('div', { class: 'tiny muted' }, pol)),
          h('div', { style: { textAlign: 'right' } },
            h('b', { class: 'num' }, pct + '%'),
            h('div', { class: 'tiny good num' }, co.fin && co.fin.divPaid ? '+' + fmtM(co.fin.divPaid) : '—'))));
      }
      body.appendChild(box);
    }
  };

  // ---- 可复用卡片：REITs 2.0（单线项目公司 / 存量公司 / 站城物业 R+P 三位一体） ----
  proto.capReitsCard = function (g, cid) {
    const self = this, E = g.econ, Cap = CM.Capital;
    const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
    if (!Cap) return wrap;
    const s = Cap.ensure(g);
    const multi = !!(E.cityAccounts && CM.Guangfo && CM.Guangfo.ids.length >= 2);
    const accId = cid || (multi ? E.cityAccounts.active : 'main');
    const rMode = self._reitMode || 'line_spv';
    self._reitMode = rMode;
    const retainPct = (self._reitRetain === 34 || self._reitRetain === 51) ? self._reitRetain : 51;
    self._reitRetain = retainPct;

    const modeTabs = h('div', { class: 'cap-subtabs', style: { marginBottom: '6px' } },
      ...[['line_spv', '单线项目公司'], ['company', '存量运营公司'], ['property', '站城物业(R+P)']].map(([id, lbl]) =>
        h('button', {
          class: 'cap-subtab' + (rMode === id ? ' on' : ''),
          onclick: function () { self._reitMode = id; self.rerenderPage(); }
        }, lbl)));

    const retainRow = h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '8px', alignItems: 'center' } },
      h('span', { class: 'tiny muted' }, '公营自持比例：'),
      ...[51, 34].map(pct => h('button', {
        class: 'btn xs ' + (retainPct === pct ? 'primary' : 'ghost'),
        onclick: function () { self._reitRetain = pct; self.rerenderPage(); }
      }, pct + '% ' + (pct === 51 ? '绝对控股（募49%）' : '相对控股（募66%）'))));

    const card = h('section', { class: 'fin-box cap-card-accent' },
      h('div', { class: 'row between', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '4px' } },
        h('h3', { style: { margin: 0 } }, '★ 轨交 REITs 2.0（真实资产分拆 · 不计负债率）'),
        h('span', { class: 'tag good' }, '业绩分红 · 零固定财政息')),
      modeTabs);

    if (rMode === 'line_spv') {
      const cands = Cap.reitsLineCandidates ? Cap.reitsLineCandidates(g, multi ? accId : 'main') : [];
      card.appendChild(h('div', { class: 'tiny muted', style: { marginBottom: '6px' } },
        '将优质公营线路分拆为独立「单线项目公司」（自动直通 0 罚时），募资直接入专项户；每月按 90% 强制业绩派息。'));
      card.appendChild(retainRow);
      if (!cands.length) {
        card.appendChild(h('div', { class: 'tiny muted' }, '当前账户暂无可分拆的已运营公营线路。'));
      } else {
        for (const c of cands.slice(0, 6)) {
          const raise = retainPct === 34 ? c.maxRaise34 : c.maxRaise51;
          card.appendChild(h('div', { class: 'cap-mini-row' },
            h('div', { class: 'grow' },
              h('div', { style: { fontWeight: 600, fontSize: '12px' } }, h('i', { class: 'dot', style: { background: c.color, width: '8px', height: '8px', marginRight: '5px' } }), c.name),
              h('div', { class: 'tiny muted num' }, c.lenKm + ' km · 日客流 ' + U.fmtPeople(c.ridership) + ' · 估值 ' + fmtM(c.valuation))),
            h('button', { class: 'btn xs primary', onclick: function () {
              const r = Cap.issueReits(g, { mode: 'line_spv', lineId: c.lineId, retainPct: retainPct, account: accId });
              if (!r.ok) return self.toast(r.why, 'bad');
              g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
              self.toast('已分拆单线 REITs：' + r.reit.name + '（募资 ' + fmtM(r.reit.raised) + ' 入专项户）', 'good');
              self.rerenderPage();
            } }, '分拆募 ' + fmtM(raise))));
        }
      }
    } else if (rMode === 'company') {
      const cands = Cap.reitsCompanyCandidates ? Cap.reitsCompanyCandidates(g) : [];
      card.appendChild(h('div', { class: 'tiny muted', style: { marginBottom: '6px' } },
        '将持股 ≥25% 的运营公司打包发行组合 REITs；可选回笼公营专项户或直接扩募注入公司扩线。'));
      if (!cands.length) {
        card.appendChild(h('div', { class: 'tiny muted' }, '暂无可发行的参/控股公司（需公营持股 ≥25%）。'));
      } else {
        for (const c of cands.slice(0, 5)) {
          const fl = Math.min(20, c.maxFloatPct);
          const raise = Math.round(c.valuation * (fl / 100));
          card.appendChild(h('div', { class: 'cap-mini-row' },
            h('div', { class: 'grow' },
              h('div', { style: { fontWeight: 600, fontSize: '12px' } }, c.name),
              h('div', { class: 'tiny muted num' }, '持股 ' + c.govPct + '% · 估值 ' + fmtM(c.valuation) + ' · 可流通 ' + fl + '%')),
            h('div', { class: 'row', style: { gap: '4px' } },
              h('button', { class: 'btn xs primary', onclick: function () {
                const r = Cap.issueReits(g, { mode: 'company', coId: c.coId, floatPct: fl, target: 'gov', account: accId });
                if (!r.ok) return self.toast(r.why, 'bad');
                g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
                self.toast('已发行公司 REITs 回笼 ' + fmtM(r.reit.raised), 'good'); self.rerenderPage();
              } }, '回笼 ' + fmtM(raise)),
              h('button', { class: 'btn xs ghost', onclick: function () {
                const r = Cap.issueReits(g, { mode: 'company', coId: c.coId, floatPct: fl, target: 'co', account: accId });
                if (!r.ok) return self.toast(r.why, 'bad');
                g.touch(); self.markUnsaved(); self.toast('已扩募注入 ' + c.name + ' ' + fmtM(r.reit.raised), 'good'); self.rerenderPage();
              } }, '扩募注资'))));
        }
      }
    } else {
      const el = Cap.reitsPropertyEligible ? Cap.reitsPropertyEligible(g, accId) : { rnpCount: 0, todCount: 0, totalVal: 0, maxRaise34: 0, maxRaise51: 0 };
      const raise = retainPct === 34 ? el.maxRaise34 : el.maxRaise51;
      card.appendChild(h('div', { class: 'tiny muted', style: { marginBottom: '6px' } },
        '打包未上市的「以地补铁 R+P 站城项目」与 Lv.2+ 成熟 TOD 物业；由上盖物业租金按份额自然派息。'));
      card.appendChild(retainRow);
      card.appendChild(h('div', { class: 'row between wrap', style: { gap: '8px', alignItems: 'center' } },
        h('span', { class: 'tiny num' }, '可打包：' + el.rnpCount + ' 项 R+P + ' + el.todCount + ' 座成熟 TOD · 估值 ' + fmtM(el.totalVal)),
        h('button', { class: 'btn sm primary', disabled: el.totalVal < 2000 ? true : null, onclick: function () {
          const r = Cap.issueReits(g, { mode: 'property', retainPct: retainPct, account: accId });
          if (!r.ok) return self.toast(r.why, 'bad');
          g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
          self.toast('已发行站城物业 REITs 募资 ' + fmtM(r.reit.raised), 'good'); self.rerenderPage();
        } }, '打包募资 ' + fmtM(raise))));
    }
    wrap.appendChild(card);

    // R+P 2.0 在建 / 成熟站城项目收租列表
    const rnpList = (g.fiscal && Array.isArray(g.fiscal.rnpProjects)) ? g.fiscal.rnpProjects : [];
    if (rnpList.length) {
      const rnpBox = h('section', { class: 'fin-box' },
        h('h3', null, '以地补铁 R+P 站城项目（' + rnpList.length + '）'));
      for (const p of rnpList) {
        const prog = Math.min(100, Math.round(((p.elapsed || 0) / Math.max(1, p.devMonths || 24)) * 100));
        rnpBox.appendChild(h('div', { class: 'cap-mini-row' },
          h('div', { class: 'grow' },
            h('b', null, p.lineName + ' (' + p.id + ')'),
            h('div', { class: 'tiny muted num' }, '授信 ' + fmtM(p.credit) + ' · 造城进度 ' + prog + '% · 成熟月租 ' + fmtM(p.rentMature) + (p.reitId ? (' · 已入物业 REITs(' + p.reitRetainPct + '%自持)') : '')))));
      }
      wrap.appendChild(rnpBox);
    }

    const activeReits = s.reits.filter(r => r.active);
    if (activeReits.length) {
      const box = h('section', { class: 'fin-box' }, h('h3', null, '在途 REITs 产品（' + activeReits.length + '）'));
      for (const r of activeReits) {
        const tagTxt = r.mode === 'line_spv' ? '单线SPV' : (r.mode === 'company' ? '公司组合' : (r.mode === 'property' ? '站城物业' : '旧资产池'));
        const subTxt = r.mode === 'station_pool'
          ? ('募集 ' + fmtM(r.raised) + ' · 固定月息 ' + fmtM(r.monthlyDiv))
          : ('募集 ' + fmtM(r.raised) + ' · 自持 ' + (r.retainPct || 51) + '% · 业绩分红');
        box.appendChild(h('div', { class: 'cap-mini-row' },
          h('div', { class: 'grow' },
            h('b', null, r.name + ' ', h('span', { class: 'tag info' }, tagTxt)),
            h('div', { class: 'tiny muted num' }, subTxt)),
          h('button', { class: 'btn xs ghost', onclick: function () {
            const res = Cap.redeemReits(g, r.id);
            if (!res.ok) return self.toast(res.why, 'bad');
            g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
            self.toast('已回购退市 ' + r.id + (r.mode === 'line_spv' ? '，线路已回归公营主网' : ''), 'good'); self.rerenderPage();
          } }, '回购退市')));
      }
      wrap.appendChild(box);
    }
    return wrap;
  };

  // ---- 可复用卡片：都市圈人口流动与税基传导（供城市大势与财经指挥台共用） ----
  proto.capFlowSummaryCard = function (g) {
    const self = this, E = g.econ, Cap = CM.Capital;
    const wrap = h('section', { class: 'fin-box' });
    if (!Cap) return wrap;
    const s = Cap.ensure(g);
    const multi = !!(E.cityAccounts && CM.Guangfo && CM.Guangfo.ids.length >= 2);
    const ids = multi ? CM.Guangfo.ids : ['main'];
    const canFlow = !!(CM.PopFlow && CM.PopFlow.active && CM.PopFlow.active(g));
    wrap.appendChild(h('div', { class: 'row between', style: { marginBottom: '8px', flexWrap: 'wrap', gap: '6px' } },
      h('h3', null, '都市圈人口流动与税基传导'),
      canFlow ? h('button', { class: 'btn xs ghost', onclick: function () {
        if (self.R && self.R.layerOpt) self.R.layerOpt.flow = 'migration';
        if (self.setLayer) self.setLayer('flow');
        if (self.renderLegend) self.renderLegend();
        self.toast('已切换至「人口迁移」图层', 'info');
      } }, '查看人口迁移图层 →') : null));
    const cards = h('div', { class: 'cap-city-grid' });
    for (const cid of ids) {
      const name = multi ? (CM.Guangfo.names[cid] || cid) : ((CM.DATA && CM.DATA.city) || '本城');
      const cm = (s.cityMetrics && s.cityMetrics[cid]) || { popNetMonth: 0, popCumNet: 0, taxBonus: 0, ratingDelta: 0, dscr: Cap.dscr(g, multi ? ('city:' + cid) : 'gov'), monthlyTaxGrant: 0 };
      const cr = E.creditProfile(g.clock.y, multi ? cid : undefined);
      cards.appendChild(h('div', { class: 'fin-box', style: { margin: 0 } },
        h('div', { class: 'row between', style: { marginBottom: '6px' } },
          h('strong', null, name),
          h('span', { class: 'tag ' + (cm.ratingDelta > 0 ? 'good' : (cm.ratingDelta < 0 ? 'bad' : '')) }, cr.grade + (cm.ratingDelta > 0 ? ' ↑' : (cm.ratingDelta < 0 ? ' ↓' : '')))),
        self.kv([
          ['本月人口净流', (cm.popNetMonth >= 0 ? '+' : '') + U.fmtNum(cm.popNetMonth) + ' 人'],
          ['累计净流', (cm.popCumNet >= 0 ? '+' : '') + U.fmtNum(cm.popCumNet) + ' 人'],
          ['税基活力系数', (cm.taxBonus >= 0 ? '+' : '') + (cm.taxBonus * 100).toFixed(2) + '%'],
          ['本月税基红利', cm.monthlyTaxGrant > 0 ? '+' + fmtM(cm.monthlyTaxGrant) : '—'],
          ['DSCR', dscrTxt(cm.dscr)],
        ])));
    }
    wrap.appendChild(cards);
    const lm = g.popFlow && g.popFlow.lastMonth;
    if (lm && lm.avgFactors) {
      const af = lm.avgFactors;
      wrap.appendChild(h('div', { class: 'fin-box', style: { marginTop: '8px' } },
        h('div', { class: 'row between', style: { marginBottom: '6px' } },
          h('strong', { class: 'small' }, 'PopFlow 2.0 五因子吸引力（全城均值）'),
          h('span', { class: 'tiny muted' }, lm.isAuto ? '自适应节点' : '精细节点')),
        ...[['岗位机会拉动', af.jobs, true], ['轨交通勤减时', af.rail, true], ['公共服务水平', af.svc, true], ['居住地价挤出', af.landCost, false], ['通勤票价负担', af.fareBurden, false]].map(([lbl, v, pos]) =>
          h('div', { class: 'pf-factor-row tiny' },
            h('span', { class: 'muted' }, lbl),
            h('span', { class: 'pf-factor-track' }, h('i', { class: pos ? 'pos' : 'neg', style: { width: Math.min(100, Math.abs(v || 0)) + '%' } })),
            h('b', { class: 'num ' + (pos ? 'good' : 'warn') }, (v > 0 ? '+' : '') + v)))));
    }
    return wrap;
  };

  // ---- 形态 1：宽屏双栏「财经指挥台」 ----
  proto.finCommandCenter = function (body, opts) {
    opts = opts || {};
    const self = this, g = this.g(), E = g.econ, Cap = CM.Capital;
    if (!Cap) return;
    Cap.ensure(g);
    const ents = buildEntities(g);
    const curId = self._capEnt || ents[0].id;
    const ent = ents.find(x => x.id === curId) || ents[0];
    self._capEnt = ent.id;
    const subAlias = { overview: 'budget', ov: 'budget', fisc: 'budget', econ: 'macro', equity: 'coop', flow: 'coop', gf: 'coop', tw: 'coop' };
    const rawTab = self._capTab || 'budget';
    const tab = subAlias[rawTab] || (['budget', 'debt', 'macro', 'coop'].indexOf(rawTab) >= 0 ? rawTab : 'budget');
    self._capTab = tab;
    const sum = Cap.summary(g);
    const multi = !!(E.cityAccounts && CM.Guangfo && CM.Guangfo.ids.length >= 2);
    const mv = opts.mv || (CM.Macro && g.macro ? CM.Macro.view(g) : null);
    const entCityId = ent.kind === 'city' ? (multi ? ent.cityId : 'main') : (multi ? 'all' : 'main');
    const aud = CM.Fiscal && CM.Fiscal.audit ? CM.Fiscal.audit(g, entCityId) : null;

    const totCash = ents.filter(e => e.kind === 'city').reduce((s, e) => s + (E.isFree() ? 0 : Math.max(0, e.cash)), 0);
    const totDebt = aud && entCityId === 'all' ? aud.broadDebt : ents.reduce((s, e) => s + (e.debt || 0), 0);
    const totDiv = (g.companies || []).reduce((s, c) => s + ((c && c.fin && c.fin.divPaid) || 0), 0);

    const wrap = h('div', { class: 'cap-cc' });

    // 左栏：主体导航 + 合并集团视角
    const side = h('aside', { class: 'cap-side' },
      h('div', { class: 'cap-side-title' }, '财政与公司主体（' + ents.length + '）'),
      h('div', { class: 'cap-ent-list' },
        ...ents.map(e => h('button', {
          class: 'cap-ent-btn' + (e.id === ent.id ? ' on' : ''),
          onclick: function () { self._capEnt = e.id; self.rerenderPage(); }
        },
          h('div', { class: 'row between' },
            h('span', { class: 'cap-ent-name' }, h('i', { class: 'dot', style: { background: e.color, width: '8px', height: '8px' } }), e.name),
            h('b', { class: 'num tiny' }, e.grade)),
          h('div', { class: 'row between tiny muted', style: { marginTop: '3px' } },
            h('span', null, e.tag),
            h('span', { class: 'num' }, E.isFree() && e.kind === 'city' ? '无限' : fmtM(e.cash)))))),
      h('div', { class: 'cap-group-box' },
        h('div', { class: 'cap-group-title' }, '合并集团视角'),
        h('div', { class: 'row between tiny' }, h('span', { class: 'muted' }, '公营总现金'), h('b', { class: 'num' }, E.isFree() ? '无限' : fmtM(totCash))),
        h('div', { class: 'row between tiny' }, h('span', { class: 'muted' }, '广义总负债'), h('b', { class: 'num' }, fmtM(totDebt))),
        h('div', { class: 'row between tiny' }, h('span', { class: 'muted' }, 'REITs 规模'), h('b', { class: 'num' }, fmtM(sum.reitsRaised))),
        h('div', { class: 'row between tiny' }, h('span', { class: 'muted' }, '月股息回流'), h('b', { class: 'num good' }, '+' + fmtM(totDiv)))),
      h('div', { class: 'tiny muted', style: { padding: '0 2px', lineHeight: '1.45' } },
        '本页聚焦三本预算、政策与税基；具体发债/展期仍在「公司运营 · 融资中心」办理。'));

    // 右栏：主工作台
    const main = h('div', { class: 'cap-main' });
    main.appendChild(h('div', { class: 'cap-main-head' },
      h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        h('i', { class: 'dot', style: { background: ent.color } }),
        h('strong', { style: { fontSize: '15px' } }, ent.name),
        h('span', { class: 'tag' }, ent.tag)),
      opts.embedded
        ? h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: 'tag ' + (aud ? (aud.level === 'red' ? 'bad' : (aud.level === 'orange' || aud.level === 'warn' ? 'warn' : 'good')) : dscrCls(ent.dscr)) },
              (aud ? aud.grade : ent.grade) + ' · DSCR ' + dscrTxt(aud ? aud.dscr : ent.dscr)),
            h('button', { class: 'btn sm ghost', onclick: function () { self._coTab = 'finance'; self.openPage('companies', 'finance', { root: true }); } }, '融资中心 →'))
        : h('button', { class: 'btn sm ghost', onclick: function () { self.finWide = false; self.rerenderPage(); } }, '收起为抽屉 ↙')));

    const subTabs = [
      ['budget', '三本预算与政策'],
      ['debt', '广义债务与资本'],
      ['macro', '宏观周期与税基'],
      ['coop', multi ? '都市圈协同 & 股权' : '股权与控股树'],
    ];
    main.appendChild(h('div', { class: 'cap-subtabs' },
      ...subTabs.map(([id, label]) => h('button', {
        class: 'cap-subtab' + (tab === id ? ' on' : ''),
        onclick: function () { self._capTab = id; self.rerenderPage(); }
      }, label))));

    const pane = h('div', { class: 'cap-pane' });
    if (tab === 'budget') renderBudgetPane(self, g, ent, pane, sum, multi);
    else if (tab === 'debt') renderDebtPane(self, g, ent, pane, multi);
    else if (tab === 'macro') renderMacroPane(self, g, ent, pane, mv, multi);
    else renderCoopEquityPane(self, g, ent, pane, multi);
    main.appendChild(pane);

    wrap.append(side, main);
    body.appendChild(wrap);
  };

  function budgetBarEl(inc, out, title, rightTxt, color) {
    const mx = Math.max(1, inc, out);
    const wi = Math.min(100, Math.round((Math.max(0, inc) / mx) * 100));
    const wo = Math.min(100, Math.round((Math.max(0, out) / mx) * 100));
    return h('div', { class: 'fisc-bbar' },
      h('div', { class: 'row between tiny' }, h('span', { class: 'muted' }, title), h('b', { class: 'num' }, rightTxt)),
      h('div', { class: 'fisc-bbar-grid' },
        h('div', { class: 'fisc-bbar-track' }, h('i', { style: { width: wi + '%', background: color } })),
        h('div', { class: 'fisc-bbar-track' }, h('i', { style: { width: wo + '%', background: '#e07a5f' } }))));
  }

  function renderBudgetPane(self, g, ent, pane, sum, multi) {
    const E = g.econ, F = CM.Fiscal;
    const cid = ent.kind === 'city' ? (multi ? ent.cityId : 'main') : (multi ? 'all' : 'main');
    const tb = F && F.threeBudgets ? F.threeBudgets(g, cid) : null;
    const aud = F && F.audit ? F.audit(g, cid) : null;
    const dscrV = aud ? aud.dscr : ent.dscr;
    const lvCls = aud ? (aud.level === 'red' ? 'bad' : (aud.level === 'orange' || aud.level === 'warn' ? 'warn' : 'good')) : dscrCls(dscrV);

    pane.appendChild(h('div', { class: 'cap-kpi-grid' },
      h('div', { class: 'cap-kpi' },
        h('small', null, '可用一般资金'),
        h('b', { class: 'num' }, E.isFree() && ent.kind === 'city' ? '无限' : fmtM(ent.cash)),
        h('span', { class: 'tiny muted' }, ent.capex > 0 ? ('专项资金 ' + fmtM(ent.capex)) : '运营主体')),
      h('div', { class: 'cap-kpi' },
        h('small', null, '土地基金 / 专项'),
        h('b', { class: 'num' }, fmtM((tb && tb.fund ? tb.fund.landFundBal : 0) + (ent.capex || 0))),
        h('span', { class: 'tiny muted' }, '仅限基建与化债')),
      h('div', { class: 'cap-kpi' },
        h('small', null, '广义负债率 / 评级'),
        h('b', { class: 'num' }, (aud ? Math.round(aud.broadPct * 100) + '% · ' : '') + (aud ? aud.grade : ent.grade)),
        h('span', { class: 'tiny ' + lvCls }, aud ? aud.label : '显性+隐性并表')),
      h('div', { class: 'cap-kpi' },
        h('small', null, '统一 DSCR'),
        h('b', { class: 'num ' + dscrCls(dscrV) }, dscrTxt(dscrV)),
        h('span', { class: 'tiny muted' }, '安全线 ≥ 1.20×'))));

    if (tb && !E.isFree()) {
      const gn = tb.general, fd = tb.fund, so = tb.soe;
      const endoPct = Math.round((gn.endogenousPct || 0.70) * 100);
      pane.appendChild(h('section', { class: 'fin-box fisc-three-box' },
        h('div', { class: 'row between', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '8px' } },
          h('h3', { style: { margin: 0 } }, '公营「三本预算」月度收支'),
          h('span', { class: 'tag info' }, '内生税 ' + endoPct + '% / 保底 ' + (100 - endoPct) + '%')),
        h('div', { class: 'fisc-budget-row' },
          budgetBarEl(gn.totalIn, gn.railSub + gn.debtSvc + gn.railAlloc,
            '① 一般公共预算（划拨轨交池：产业税 + 居民税 + 保底转移支付）',
            '收 ' + fmtM(gn.totalIn) + ' / 支 ' + fmtM(gn.railSub + gn.debtSvc + gn.railAlloc), '#2f6fa8'),
          h('div', { class: 'fisc-budget-meta tiny muted num' },
            '产业税 +' + fmtM(gn.corpTax) + ' · 居民税 +' + fmtM(gn.resTax) + ' · 保底 +' + fmtM(gn.transfer) +
            ' · 专项划拨 −' + fmtM(gn.railAlloc) + ' · 全市公服参考 −' + fmtM(gn.cityPubSvc))),
        h('div', { class: 'fisc-budget-row' },
          budgetBarEl(fd.landRev + fd.rnpRev, fd.specialDebtSvc,
            '② 政府性基金预算（土拍与 R+P 增值 − SPV/PPP 偿付）',
            '收 ' + fmtM(fd.landRev + fd.rnpRev) + ' / 支 ' + fmtM(fd.specialDebtSvc), '#2a9d8f'),
          h('div', { class: 'fisc-budget-meta tiny muted num' },
            '土拍均摊 +' + fmtM(fd.landRev) + ' · 竞拍/R+P +' + fmtM(fd.rnpRev) + ' · SPV/PPP −' + fmtM(fd.specialDebtSvc))),
        h('div', { class: 'fisc-budget-row' },
          budgetBarEl(so.fare + so.todRev + so.divIn, so.ops + so.todCost,
            '③ 国有资本经营预算（票款 + TOD + 控股分红 − 运营维护）',
            '票箱净额 ' + (so.net >= 0 ? '+' : '−') + fmtM(Math.abs(so.net)), '#7c5cd6'),
          h('div', { class: 'fisc-budget-meta tiny muted num' },
            '票款 +' + fmtM(so.fare) + ' · TOD +' + fmtM(so.todRev) + ' · 分红 +' + fmtM(so.divIn) +
            ' · 运营 −' + fmtM(so.ops + so.todCost)))));
    }

    // 4 联公营政策控制台
    if (F && F.POLICIES) {
      const pol = F.policyOf(g);
      const grid = h('div', { class: 'fisc-pol-grid' });
      for (const pKey of Object.keys(F.POLICIES)) {
        const def = F.POLICIES[pKey];
        const curOpt = def.options[pol[pKey]] || Object.values(def.options)[0];
        const btns = h('div', { class: 'fisc-pol-btns' },
          ...Object.values(def.options).map(opt => h('button', {
            class: 'btn xs ' + (pol[pKey] === opt.id ? 'primary' : 'ghost'),
            'data-tip': opt.desc,
            onclick: function () {
              const res = F.setPolicy(g, pKey, opt.id);
              if (!res.ok) return self.toast(res.why, 'bad');
              self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
              self.toast('已调整「' + def.label + '」为：' + opt.label + '（下月结算生效）', 'good');
              self.rerenderPage();
            }
          }, opt.label)));
        grid.appendChild(h('div', { class: 'fisc-pol-item' },
          h('div', { class: 'row between', style: { gap: '6px' } },
            h('span', { class: 'tiny', style: { fontWeight: 700 } }, def.label),
            h('span', { class: 'tiny muted' }, curOpt.label)),
          btns,
          h('div', { class: 'tiny muted' }, curOpt.desc)));
      }
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between', style: { marginBottom: '8px', flexWrap: 'wrap', gap: '6px' } },
          h('h3', { style: { margin: 0 } }, '公营政策控制台（市政府交通 + 财政统筹官）'),
          h('span', { class: 'tiny muted' }, '点击即生效，下月结算反映在账本与满意度')),
        grid));
    }

    // 快捷直达条：一键发债、票价管理 & 资金流水折叠
    pane.appendChild(h('div', { class: 'row between wrap', style: { gap: '8px', padding: '4px 2px' } },
      !E.isFree() && self.showBondIssue ? h('button', { class: 'btn sm primary', onclick: function () { self.showBondIssue(); } }, '+ 发行公营债券') : null,
      h('button', { class: 'btn sm ghost', onclick: function () { self.openOpsApp && self.openOpsApp('fare'); } }, '票价管理（地铁 / 电车 / 公交）→'),
      h('button', { class: 'btn sm ghost', onclick: function () { self._capTab = 'debt'; self.rerenderPage(); } }, '广义债务与资本工具 →')));

    if (self.finFlowBox) {
      pane.appendChild(self.sec('fisc-flow-fold', '近期资金流水', (E.flow ? E.flow.length : 0) + ' 条', function () {
        return self.finFlowBox();
      }, false, 'wallet'));
    }
  }

  function broadForecastSvg(rows) {
    if (!rows || !rows.length) return h('div', { class: 'tiny muted' }, '暂无在途债务排期');
    const maxV = Math.max(500, ...rows.map(r => r.total || 0)) * 1.15;
    const bw = 26, gap = 14, H = 128, W = rows.length * (bw + gap) + 18;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'cap-svg');
    const add = (tag, attrs, text) => {
      const el = document.createElementNS(NS, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      if (text != null) el.textContent = text;
      svg.appendChild(el);
    };
    add('line', { x1: 6, y1: H - 22, x2: W - 6, y2: H - 22, stroke: 'currentColor', 'stroke-opacity': '0.15' });
    rows.forEach((r, i) => {
      const x = 10 + i * (bw + gap);
      let y = H - 22;
      const segs = [[r.explicit || 0, '#2f6fa8'], [r.spv || 0, '#7c5cd6'], [r.ppp || 0, '#e07a5f'], [r.reits || 0, '#2a9d8f']];
      for (const [val, col] of segs) {
        if (!(val > 0)) continue;
        const sh = Math.max(1, Math.round((val / maxV) * (H - 36)));
        y -= sh;
        add('rect', { x: x, y: y, width: bw, height: sh, rx: 2, fill: col, 'fill-opacity': '0.9' });
      }
      add('text', { x: x + bw / 2, y: H - 7, 'text-anchor': 'middle', 'font-size': '10', fill: 'currentColor', 'fill-opacity': '0.7' }, String(r.y).slice(2));
    });
    return h('div', { class: 'cap-svg-wrap' }, svg);
  }

  function renderMacroPane(self, g, ent, pane, mv, multi) {
    const F = CM.Fiscal;
    const cid = ent.kind === 'city' ? (multi ? ent.cityId : 'main') : (multi ? 'all' : 'main');
    if (F && F.macroFactors) {
      const mf = F.macroFactors(g);
      const fcM = mv && mv.fc ? mv.fc : null;
      const pIdx = mv && mv.te ? (mv.te.playerIdx || mv.te.eff || 1) : 1;
      const dNom = fcM && fcM.gdpDeltaNom != null ? fcM.gdpDeltaNom : 0;
      const dPct = (pIdx - 1) * 100;
      const dCls = dPct >= 0.05 ? 'good' : (dPct <= -0.05 ? 'bad' : '');
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between', style: { marginBottom: '6px', flexWrap: 'wrap', gap: '6px' } },
          h('h3', { style: { margin: 0 } }, '宏观周期实时传导乘数'),
          h('span', { class: 'tag ' + (mf.envCls || 'info') }, mf.envLabel)),
        h('div', { class: 'cap-kpi-grid', style: { marginBottom: fcM ? '8px' : 0 } },
          h('div', { class: 'cap-kpi' }, h('small', null, '土拍溢价乘数'), h('b', { class: 'num' }, '×' + mf.landMul.toFixed(2))),
          h('div', { class: 'cap-kpi' }, h('small', null, '发债基准利差'), h('b', { class: 'num ' + (mf.spreadBp <= 0 ? 'good' : 'bad') }, (mf.spreadBp > 0 ? '+' : '') + mf.spreadBp + ' bp')),
          h('div', { class: 'cap-kpi' }, h('small', null, 'TOD 商业租金'), h('b', { class: 'num' }, '×' + mf.comMul.toFixed(2))),
          h('div', { class: 'cap-kpi' }, h('small', null, '建设税基乘数'), h('b', { class: 'num ' + dCls }, '×' + mf.teMul.toFixed(2)))),
        fcM ? h('div', { class: 'row between wrap tiny num', style: { gap: '8px', padding: '6px 8px', borderRadius: '8px', background: 'rgba(127,127,127,0.08)' } },
          h('span', null, 'GDP 建设博弈修正：预测 ', h('b', null, fmtM(fcM.nom)), ' vs 历史基线 ', h('span', { class: 'muted' }, fmtM(fcM.baseNom || fcM.nom))),
          h('b', { class: dCls }, (dPct >= 0 ? '+' : '') + dPct.toFixed(1) + '%（' + (dNom >= 0 ? '+' : '−') + fmtM(Math.abs(dNom)) + '）')) : null));
    }

    if (F && F.districtTaxTop) {
      const top = F.districtTaxTop(g, cid, 6);
      if (top.length) {
        const box = h('section', { class: 'fin-box' },
          h('div', { class: 'row between', style: { marginBottom: '6px' } },
            h('h3', { style: { margin: 0 } }, '片区税收贡献 Top ' + top.length + '（月估算）'),
            h('span', { class: 'tiny muted' }, '点击定位片区')));
        top.forEach((r, i) => {
          box.appendChild(h('button', {
            class: 'cap-mini-row fisc-tax-row',
            onclick: function () { if (self.R && self.R.focus) self.R.focus(r.x, r.y); }
          },
            h('b', { class: 'tiny muted num', style: { width: '22px' } }, '#' + (i + 1)),
            h('span', { class: 'grow', style: { textAlign: 'left', fontWeight: 600 } }, r.name),
            h('span', { class: 'tiny good num' }, '+' + (r.growth * 100).toFixed(1) + '%'),
            h('b', { class: 'num' }, fmtM(r.taxM))));
        });
        pane.appendChild(box);
      }
    }

    if (mv && self.finEcon) {
      const econBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      self.finEcon(econBox, mv);
      pane.appendChild(econBox);
    }
  }

  function renderCoopEquityPane(self, g, ent, pane, multi) {
    const E = g.econ, F = CM.Fiscal;
    if (multi && CM.Guangfo) {
      const ids = CM.Guangfo.ids, names = CM.Guangfo.names;
      const cp = F && F.coopPreview ? F.coopPreview(g) : null;
      const sF = F && F.ensure ? F.ensure(g) : null;
      const curRate = cp ? cp.rate : 0;
      const tbl = h('table', { class: 'tbl fisc-coop-tbl' },
        h('tr', null, h('th', null, '城市'), h('th', null, '角色'), h('th', null, '人口 / 岗位'), h('th', null, '跨城返还'), h('th', null, '评级'), h('th', null, 'DSCR')));
      let weakestId = ids[0], weakestScore = Infinity;
      for (const id of ids) {
        const aud = F && F.audit ? F.audit(g, id) : null;
        const info = (cp && cp.byCity && cp.byCity[id]) || { popShare: 0, jobsShare: 0, role: '职住均衡', taxDelta: 0 };
        const rCls = info.role === '核心吸税城' ? 'info' : (info.role === '睡城公服承压' ? 'warn' : 'good');
        if (aud && aud.dscr < weakestScore) { weakestScore = aud.dscr; weakestId = id; }
        tbl.appendChild(h('tr', null,
          h('td', null, h('b', null, names[id] || id)),
          h('td', null, h('span', { class: 'tag ' + rCls }, info.role)),
          h('td', { class: 'num' }, Math.round(info.popShare * 100) + '% / ' + Math.round(info.jobsShare * 100) + '%'),
          h('td', { class: 'num ' + (info.taxDelta > 0 ? 'good' : (info.taxDelta < 0 ? 'warn' : 'muted')) },
            info.taxDelta ? ((info.taxDelta > 0 ? '+' : '−') + fmtM(Math.abs(info.taxDelta))) : '—'),
          h('td', null, h('span', { class: 'tag ' + (aud ? (aud.level === 'red' ? 'bad' : (aud.level === 'orange' || aud.level === 'warn' ? 'warn' : 'good')) : '') }, aud ? aud.grade : '—')),
          h('td', { class: 'num' }, aud ? dscrTxt(aud.dscr) : '—')));
      }
      const rateBar = h('div', { class: 'fisc-coop-bar' },
        h('span', { class: 'tiny muted' }, '跨城通勤税收返还：'),
        ...[0, 0.10, 0.20, 0.25].map(r => h('button', {
          class: 'btn xs ' + (Math.abs(curRate - r) < 0.001 ? 'primary' : 'ghost'),
          onclick: function () {
            F.setCoop(g, { taxShareRate: r });
            self.markUnsaved(); self.toast('已将跨城通勤税收返还设为 ' + Math.round(r * 100) + '%（下月自动划转，全图守恒）', 'good');
            self.rerenderPage();
          }
        }, Math.round(r * 100) + '%')),
        h('button', {
          class: 'btn xs ' + (cp && cp.fundOn ? 'primary' : 'ghost'),
          onclick: function () {
            const nx = !(cp && cp.fundOn);
            F.setCoop(g, { fundOn: nx });
            self.markUnsaved(); self.toast('都市圈协同基建基金已' + (nx ? '开启（每月提取产业税 3.5% 入池）' : '关闭'), 'good');
            self.rerenderPage();
          }
        }, '协同基金：' + (cp && cp.fundOn ? '开' : '关')));
      const fundBal = sF && sF.coop ? Math.round(sF.coop.fundBalance || 0) : 0;
      const fundRow = (fundBal >= 100 || (cp && cp.fundOn)) ? h('div', { class: 'row between wrap tiny', style: { gap: '8px', marginTop: '6px' } },
        h('span', { class: 'muted num' }, '协同基金余额：' + fmtM(fundBal) + (cp && cp.fundOn ? (' · 预计月归集 ' + fmtM(cp.fundMonthly)) : '')),
        fundBal >= 100 ? h('button', {
          class: 'btn xs primary',
          onclick: function () {
            const res = F.grantCoopFund(g, weakestId, fundBal);
            if (!res.ok) return self.toast(res.why, 'bad');
            self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
            self.toast('已将 ' + fmtM(res.amount) + ' 协同基金拨付至 ' + (names[res.cityId] || res.cityId) + ' 专项户', 'good');
            self.rerenderPage();
          }
        }, '拨付至 ' + (names[weakestId] || weakestId) + ' 专项户') : null) : null;
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between', style: { marginBottom: '6px', flexWrap: 'wrap', gap: '6px' } },
          h('h3', { style: { margin: 0 } }, '都市圈财政协同协议'),
          h('span', { class: 'tiny muted' }, '严格总额守恒 · 缓解睡城公服赤字')),
        rateBar, fundRow, tbl));
      if (self.finGuangfo) {
        pane.appendChild(self.sec('fisc-gf-fold', CM.Guangfo.tabLabel() + '明细', '', function () {
          const b = h('div'); self.finGuangfo(b); return b;
        }, false, 'network'));
      }
    }
    if (CM.Twin && CM.Twin.on && CM.Twin.on(g) && self.finTwin) {
      pane.appendChild(self.sec('fisc-tw-fold', '双城账户明细', '', function () {
        const b = h('div'); self.finTwin(b); return b;
      }, false, 'network'));
    }
    renderEquityPane(self, g, pane);
  }

  function renderOverviewPane(self, g, ent, pane, sum) {
    const E = g.econ, Cap = CM.Capital;
    const cm = (g.capital.cityMetrics && g.capital.cityMetrics[ent.cityId || 'main']) || null;
    pane.appendChild(h('div', { class: 'cap-kpi-grid' },
      h('div', { class: 'cap-kpi' },
        h('small', null, '可用一般资金'),
        h('b', { class: 'num' }, E.isFree() && ent.kind === 'city' ? '无限' : fmtM(ent.cash)),
        h('span', { class: 'tiny muted' }, ent.capex > 0 ? ('专项资金 ' + fmtM(ent.capex)) : '运营主体')),
      h('div', { class: 'cap-kpi' },
        h('small', null, '信用评级 / DSCR'),
        h('b', { class: 'num' }, ent.grade + ' · ', h('span', { class: dscrCls(ent.dscr) }, dscrTxt(ent.dscr))),
        h('span', { class: 'tiny muted' }, ent.dscr >= 1.35 ? '可为控股私铁增信' : '安全线 ≥ 1.20×')),
      h('div', { class: 'cap-kpi' },
        h('small', null, '在途债务合计'),
        h('b', { class: 'num' }, fmtM(ent.debt)),
        h('span', { class: 'tiny muted' }, '利差 ' + (ent.spread >= 0 ? '+' : '') + fmtPct(ent.spread))),
      h('div', { class: 'cap-kpi cap-kpi-accent' },
        h('small', null, 'REITs / 委贷 / 可转债'),
        h('b', { class: 'num' }, fmtM(sum.reitsRaised)),
        h('span', { class: 'tiny muted' }, '委贷 ' + sum.interLoanCount + ' · 可转债 ' + sum.convBondCount))));

    const row = ent.cur || {};
    const fc = CM.Finance && CM.Finance.forecast ? CM.Finance.forecast(g, ent.kind === 'city' ? 'gov' : ent.id, 8) : [];
    pane.appendChild(h('div', { class: 'cap-two-col' },
      h('div', { class: 'fin-box' },
        h('h3', null, '当月现金流明细'),
        self.kv([
          ['政府拨款 / 补贴', fmtM(ent.kind === 'city' ? (row.grant || 0) : (row.centralMonth || 0))],
          ['票务收入', fmtM(row.fare || 0)],
          ['商业 / 站城物业', fmtM(row.commerce || 0)],
          ['股权分红收入', fmtM(ent.kind === 'city' ? (row.divIn || 0) : (row.divRecvMonth || 0))],
          ['运营与维护支出', fmtM(row.ops || 0)],
          ['债务本息支出', fmtM(row.debt || row.interest || 0)],
          cm && cm.monthlyTaxGrant > 0 ? ['人口流入税基红利', '+' + fmtM(cm.monthlyTaxGrant)] : null,
        ].filter(Boolean))),
      h('div', { class: 'fin-box' },
        h('div', { class: 'row between', style: { marginBottom: '6px' } },
          h('h3', null, '未来 8 年偿债峰值预测'),
          h('span', { class: 'tiny muted' }, '蓝=还本 橙=付息')),
        forecastSvg(fc),
        h('div', { class: 'row between', style: { marginTop: '6px' } },
          h('span', { class: 'tiny muted' }, '高债务年份建议展期或用 REITs 盘活'),
          h('button', { class: 'btn xs primary', onclick: function () { self._capTab = 'debt'; self.rerenderPage(); } }, '前往借贷与工具')))));
  }

  function renderDebtPane(self, g, ent, pane, multi) {
    const E = g.econ, Cap = CM.Capital, s = Cap.ensure(g), F = CM.Fiscal;
    const cid = ent.kind === 'city' ? ent.cityId : (multi ? E.cityAccounts.active : 'main');
    const aud = F && F.audit ? F.audit(g, ent.kind === 'city' ? (multi ? ent.cityId : 'main') : (multi ? 'all' : 'main')) : null;
    if (aud) {
      const den = Math.max(1, aud.annualBase * 4);
      const pExp = Math.min(100, (aud.explicitDebt / den) * 100);
      const pSpv = Math.min(100 - pExp, (aud.spvDebt / den) * 100);
      const pPpp = Math.min(100 - pExp - pSpv, (aud.pppPv / den) * 100);
      const fc = F.broadForecast ? F.broadForecast(g, aud.cityId, 8) : [];
      const lvCls = aud.level === 'red' ? 'bad' : (aud.level === 'orange' || aud.level === 'warn' ? 'warn' : 'good');
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '6px' } },
          h('h3', { style: { margin: 0 } }, '广义债务穿透监控条（显性 + 隐性并表）'),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            !E.isFree() && self.showBondIssue ? h('button', { class: 'btn xs primary', onclick: function () { self.showBondIssue(); } }, '+ 发行公营债券') : null,
            h('span', { class: 'tag ' + lvCls }, aud.grade + ' · ' + aud.label))),
        h('div', { class: 'fisc-debt-wrap' },
          h('span', { class: 'fisc-debt-mark', style: { left: '65%' } }, '65%'),
          h('span', { class: 'fisc-debt-mark warn', style: { left: '85%' } }, '85%'),
          h('div', { class: 'fisc-debt-bar' },
            h('i', { style: { width: pExp + '%', background: '#2f6fa8' } }),
            h('i', { style: { width: pSpv + '%', background: '#7c5cd6' } }),
            h('i', { style: { width: pPpp + '%', background: '#e07a5f' } }))),
        h('div', { class: 'row wrap tiny num', style: { gap: '12px', marginTop: '6px' } },
          h('span', null, '显性债 ', h('b', null, fmtM(aud.explicitDebt))),
          h('span', null, 'SPV 份额 ', h('b', null, fmtM(aud.spvDebt))),
          h('span', null, 'PPP 折现 ', h('b', null, fmtM(aud.pppPv))),
          h('span', { class: 'muted' }, '广义合计 ', h('b', null, fmtM(aud.broadDebt)), '（' + Math.round(aud.broadPct * 100) + '%）')),
        h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
          '广义警戒线按 9 倍年拨款（轨交重资产长周期）折算；SPV 按 75%、PPP 折现按 60% 计入。REITs 在途 ' + fmtM(aud.reitsRaised) + '（不计负债率分子，派息占一般财力 ' + (aud.reitsDivShare * 100).toFixed(2) + '%）。')));
      if (fc.length) {
        pane.appendChild(h('section', { class: 'fin-box' },
          h('div', { class: 'row between', style: { marginBottom: '6px', flexWrap: 'wrap', gap: '6px' } },
            h('h3', { style: { margin: 0 } }, '未来 8 年广义偿债峰值'),
            h('span', { class: 'tiny muted' }, '蓝=显性/项目贷 紫=SPV 橙=PPP 绿=REITs')),
          broadForecastSvg(fc)));
      }
      // 公营项目贷（按线月供 · 类 PPP 财承制）管理卡
      const fState = F.ensure ? F.ensure(g) : null;
      const loanCap = F.loanCapMonth ? F.loanCapMonth(g, aud.cityId) : 0;
      const loanUsed = F.loanCommitted ? F.loanCommitted(g, aud.cityId) : 0;
      const loanRoom = Math.max(0, loanCap - loanUsed);
      const activeLoans = (fState && Array.isArray(fState.projectLoans))
        ? fState.projectLoans.filter(l => l && !l.done && (aud.cityId === 'all' || !multi || l.cityId === aud.cityId))
        : [];
      const pctUsed = loanCap > 0 ? Math.min(100, (loanUsed / loanCap) * 100) : 0;
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between', style: { flexWrap: 'wrap', gap: '6px', marginBottom: '5px' } },
          h('h3', { style: { margin: 0 } }, '公营项目贷（按线 20 年月供 · 0 首付）'),
          h('span', { class: 'tag info num' }, '余量 ' + fmtM(loanRoom) + '/月')),
        h('div', { class: 'fisc-bbar-track', style: { margin: '4px 0 6px' } },
          h('i', { style: { width: pctUsed.toFixed(1) + '%', background: pctUsed >= 85 ? '#e07a5f' : '#2f6fa8' } })),
        h('div', { class: 'tiny muted num', style: { marginBottom: activeLoans.length ? '6px' : '0' } },
          '月供已占 ' + fmtM(loanUsed) + ' / 上限 ' + fmtM(loanCap) + '/月 · 画线后在底部草案栏点「项目贷」即可 0 首付开工。'),
        ...activeLoans.map(l => h('div', { class: 'cap-mini-row' },
          h('div', { class: 'grow' },
            h('b', null, l.lineName + ' (' + l.id + ')'),
            h('div', { class: 'tiny muted num' }, '余本 ' + fmtM(l.remaining) + ' · 月供 ' + fmtM(l.monthlyPay) + ' · ' + (l.paidMonths || 0) + '/' + l.termMonths + ' 期 · 年息 ' + fmtPct(l.rate))),
          h('button', { class: 'btn xs ghost', onclick: function () {
            const r = F.prepayProjectLoan(g, l.id);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
            self.toast('已提前结清 ' + l.id + '（零罚息，释放月供 ' + fmtM(l.monthlyPay) + '）', 'good');
            self.rerenderPage();
          } }, '提前结清')))));
    }

    // 1. 轨交 REITs 证券化卡片（方案 A，复用共享组件）
    if (self.capReitsCard) pane.appendChild(self.capReitsCard(g, cid));

    // 2. 跨城内部委贷 & 跨城联合体 SPV（方案 B + C，仅多城图）
    if (multi && !E.isFree()) {
      const ids = CM.Guangfo.ids, names = CM.Guangfo.names;
      const fSel = h('select', null, ...ids.map(x => h('option', { value: x }, names[x])));
      const tSel = h('select', null, ...ids.map((x, i) => h('option', { value: x, selected: i === 1 ? 'selected' : null }, names[x])));
      const ilAmt = h('input', { type: 'number', min: '1000', step: '5000', value: '30000', style: { width: '110px' } });
      const ilTerm = h('select', null, h('option', { value: '36' }, '36 月 (2.45%)'), h('option', { value: '60' }, '60 月 (2.65%)'));
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between' }, h('h3', null, '★ 跨城内部委贷（集团资金池）'), h('span', { class: 'tag good' }, '总额守恒 · 低息拆借')),
        h('div', { class: 'row wrap', style: { gap: '6px', marginTop: '6px', alignItems: 'center' } },
          fSel, h('span', { class: 'muted' }, '→'), tSel, ilAmt, ilTerm,
          h('button', { class: 'btn sm primary', onclick: function () {
            const r = Cap.issueInterLoan(g, fSel.value, tSel.value, Number(ilAmt.value) || 0, Number(ilTerm.value) || 36);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
            self.toast('已发放委贷 ' + r.loan.id + '：' + fmtM(r.loan.principal), 'good'); self.rerenderPage();
          } }, '发放委贷'))));

      const spvAmt = h('input', { type: 'number', min: '5000', step: '5000', value: '30000', style: { width: '110px' } });
      pane.appendChild(h('section', { class: 'fin-box' },
        h('div', { class: 'row between' }, h('h3', null, '★ 跨城联合体 SPV 设立（方案 C）'), h('span', { class: 'tag sim' }, '享 25% 都市圈贴息')),
        h('div', { class: 'tiny muted', style: { margin: '4px 0 6px' } }, '各参与城市按股比出资资本金，并同步配套 2 倍贴息专项债（净年息 2.55%）入专项户。'),
        h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center' } },
          h('span', { class: 'tiny muted' }, '总资本金（万）：'), spvAmt,
          h('button', { class: 'btn sm primary', onclick: function () {
            const r = Cap.createSpv(g, { capital: Number(spvAmt.value) || 30000 });
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
            self.toast('已设立 ' + r.spv.name + '（获贴息债 ' + fmtM(r.spv.debt) + '）', 'good'); self.rerenderPage();
          } }, '设立三城/双城 SPV'))));

      const activeIL = s.interLoans.filter(l => !l.done);
      if (activeIL.length) {
        const box = h('section', { class: 'fin-box' }, h('h3', null, '在途内部委贷（' + activeIL.length + '）'));
        for (const l of activeIL) {
          box.appendChild(h('div', { class: 'cap-mini-row' },
            h('div', { class: 'grow' }, h('b', null, (names[l.from] || l.from) + ' → ' + (names[l.to] || l.to) + ' (' + l.id + ')'),
              h('div', { class: 'tiny muted' }, '余额 ' + fmtM(l.remaining) + ' · 年息 ' + fmtPct(l.rate) + ' · ' + l.paidMonths + '/' + l.termMonths + ' 月')),
            h('button', { class: 'btn xs ghost', onclick: function () {
              const r = Cap.repayInterLoan(g, l.id);
              if (!r.ok) return self.toast(r.why, 'bad');
              g.touch(); self.markUnsaved(); self.toast('已提前结清委贷 ' + l.id, 'good'); self.rerenderPage();
            } }, '提前结清')));
        }
        pane.appendChild(box);
      }
    }
  }

  function renderEquityPane(self, g, pane) {
    const Cap = CM.Capital, s = Cap.ensure(g);
    const cos = (g.companies || []).filter(c => c && (c.kind === 'private' || c.kind === 'state_rail'));

    pane.appendChild(h('section', { class: 'fin-box' },
      h('div', { class: 'row between', style: { marginBottom: '6px' } },
        h('h3', null, '股权控股拓扑树'),
        h('span', { class: 'tiny muted' }, '补贴不计估值 · ≥25% 免 L2 · ≥51% 可投分红策略')),
      equityTreeSvg(g)));

    if (!cos.length) return;
    const selId = self._capCo || cos[0].id;
    const co = cos.find(c => c.id === selId) || cos[0];
    self._capCo = co.id;
    const eq = co.equity || { govPct: 0 };
    const pct = eq.govPct || 0;
    const canCB = co.kind === 'private';

    const listEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
      ...cos.map(c => {
        const ceq = c.equity || { govPct: 0 };
        const cp = ceq.govPct || 0;
        const guarantee = Cap.hasParentGuarantee(g, c);
        return h('button', {
          class: 'cap-co-btn' + (c.id === co.id ? ' on' : ''),
          onclick: function () { self._capCo = c.id; self.rerenderPage(); }
        },
          h('div', { class: 'row between' },
            h('span', { style: { fontWeight: 600 } }, h('i', { class: 'dot', style: { background: c.color || '#d4537e', width: '8px', height: '8px', marginRight: '6px' } }), c.name),
            h('b', { class: 'num' }, cp + '%')),
          h('div', { class: 'row between tiny muted', style: { marginTop: '3px' } },
            h('span', null, (c.kind === 'state_rail' ? '国铁实体' : '私铁公司') + (guarantee ? ' · 母体增信✓' : '')),
            h('span', { class: 'good num' }, c.fin && c.fin.divPaid ? ('分红 ' + fmtM(c.fin.divPaid)) : '待分红')));
      }));

    const cbAmt = h('input', { type: 'number', min: '5000', step: '5000', value: '20000', style: { width: '100px' } });
    const opsBox = h('div', { class: 'fin-box', style: { margin: 0 } },
      h('h3', null, '公司治理与运作 · ' + co.name),
      h('div', { class: 'tiny muted', style: { margin: '4px 0 8px' } }, '当前公营持股 ' + pct + '% · 账面现金 ' + fmtM((co.fin && co.fin.cash) || 0)),
      // 分红策略三档按钮（≥51% 绝对控股解锁）
      h('div', { class: 'tiny', style: { fontWeight: 600, marginBottom: '4px' } }, '分红策略投票权（需控股 ≥51%）'),
      h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '10px' } },
        ...Object.values(Cap.DIV_POLICIES).map(p => h('button', {
          class: 'btn xs ' + (eq.divPolicy === p.id ? 'primary' : 'ghost'),
          disabled: pct < 51 ? true : null,
          'data-tip': p.desc,
          onclick: function () {
            const r = Cap.setDivPolicy(g, co.id, p.id);
            if (!r.ok) return self.toast(r.why, 'bad');
            self.toast(co.name + ' 分红策略已设为：' + p.label + '（' + Math.round(p.pct * 100) + '%）', 'good');
            self.rerenderPage();
          }
        }, p.label + ' ' + Math.round(p.pct * 100) + '%'))),
      // 定向可转债（仅私铁）
      canCB ? h('div', null,
        h('div', { class: 'tiny', style: { fontWeight: 600, marginBottom: '4px' } }, '定向可转债（2.20% · 连亏 4 月自动 8 折转股）'),
        h('div', { class: 'row wrap', style: { gap: '6px', alignItems: 'center' } },
          cbAmt,
          h('button', { class: 'btn sm primary', onclick: function () {
            const r = Cap.issueConvBond(g, co.id, Number(cbAmt.value) || 20000, 36);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved(); if (self.refreshHud) self.refreshHud(g);
            self.toast('已向 ' + co.name + ' 发放定向可转债 ' + fmtM(r.bond.principal), 'good');
            self.rerenderPage();
          } }, '投放可转债'))) : h('div', { class: 'tiny muted' }, '国铁实体暂不支持可转债；持股 ≥25% 自动免 L2 准入费。'),
      h('div', { style: { marginTop: '10px' } },
        h('button', { class: 'btn sm ghost', onclick: function () { self._coTab = 'invest'; self.openPage('companies', 'invest', { root: true }); } }, '前往「公司运营」增资/受让老股 →')));

    pane.appendChild(h('div', { class: 'cap-two-col' }, listEl, opsBox));

    // 在途可转债列表
    const activeCB = s.convBonds.filter(b => b.status === 'active');
    if (activeCB.length) {
      const box = h('section', { class: 'fin-box' }, h('h3', null, '在途定向可转债（' + activeCB.length + '）'));
      for (const cb of activeCB) {
        box.appendChild(h('div', { class: 'cap-mini-row' },
          h('div', { class: 'grow' }, h('b', null, cb.coName + ' (' + cb.id + ')'),
            h('div', { class: 'tiny muted' }, '本金 ' + fmtM(cb.remaining) + ' · ' + cb.paidMonths + '/' + cb.termMonths + ' 月')),
          h('button', { class: 'btn xs primary', onclick: function () {
            const r = Cap.convertBond(g, cb.id);
            if (!r.ok) return self.toast(r.why, 'bad');
            g.touch(); self.markUnsaved();
            self.toast(cb.id + ' 已 8 折转股 +' + r.deltaPct + '%（当前持股 ' + r.govPct + '%）', 'good');
            self.rerenderPage();
          } }, '立即 8 折转股')));
      }
      pane.appendChild(box);
    }
  }

  function renderFlowPane(self, g, pane, multi) {
    const Cap = CM.Capital, s = Cap.ensure(g);
    if (self.capFlowSummaryCard) pane.appendChild(self.capFlowSummaryCard(g));

    pane.appendChild(h('section', { class: 'fin-box' },
      h('h3', null, '人口流动 → 税基红利 → 评级降息 传导机制'),
      h('div', { class: 'cap-chain-grid' },
        h('div', { class: 'cap-chain-step' }, h('b', null, '1. 轨交通达'), h('div', { class: 'tiny muted' }, '跨城/卫星城线路缩短通勤时间')),
        h('div', { class: 'cap-chain-step' }, h('b', null, '2. 人口迁移'), h('div', { class: 'tiny muted' }, 'PopFlow 每月将人口导入沿线板块')),
        h('div', { class: 'cap-chain-step' }, h('b', null, '3. 税基与红利'), h('div', { class: 'tiny muted' }, '净流入城按月获税基活力红利')),
        h('div', { class: 'cap-chain-step' }, h('b', null, '4. 评级与增信'), h('div', { class: 'tiny muted' }, '利差下降 −25bp，DSCR 达标可为子公司担保')))));

    const spvs = s.spvs.filter(x => x.active);
    if (spvs.length) {
      const box = h('section', { class: 'fin-box' }, h('h3', null, '已设立跨城联合体 SPV（' + spvs.length + '）'));
      for (const sp of spvs) {
        box.appendChild(h('div', { class: 'cap-mini-row' },
          h('div', { class: 'grow' }, h('b', null, sp.name + ' (' + sp.id + ')'),
            h('div', { class: 'tiny muted' }, '资本金 ' + fmtM(sp.capital) + ' · 贴息债 ' + fmtM(sp.debt) + ' · 净年息 ' + fmtPct(sp.netRate)))));
      }
      pane.appendChild(box);
    }
  }
})(window.CM);
