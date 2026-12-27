'use strict';
// 多公司面板：玩家总揽全局，把线网拆成若干家公司分别经营（宽屏高密度页签版）。
(function (CM) {
  const U = CM.U, R = CM.Companies;
  const UI = {};

  function coTargets(g) {
    return (g.companies || []).slice();
  }

  // 分公司账本：按线路归属汇总客流、客运周转量与票款。
  UI.ledger = function (g) {
    R.ensure(g);
    const out = {};
    g.companies.forEach(function (c) { out[c.id] = { lines: 0, boards: 0, pkm: 0, len: 0, name: c.name, color: c.color, income: 0, outcome: 0, cleared: false }; });
    const daily = g.model && g.model.dailyFor ? g.model.dailyFor(g.model.dayType) : (g.model && g.model.daily);
    const sd = g.model && g.model.stDaily;
    const boards = sd && sd.routeBoard ? sd.routeBoard : null;
    const fareWan = daily && daily.ready ? daily.fare / 10000 : 0;
    for (const lid in g.net.lines) {
      const L = g.net.lines[lid]; if (!L) continue;
      const co = R.lineCo(L); if (!out[co]) continue;
      out[co].lines++;
    }
    let lenTotal = 0;
    if (g.compiled && g.compiled.routes) {
      g.compiled.routes.forEach(function (rt, i) {
        const L = rt.line, co = R.lineCo(L); if (!out[co] || (L && L.rail)) return;
        if (boards) out[co].boards += boards[i] || 0;
        const km = (rt.lenM || 0) / 1000; out[co].len += km; lenTotal += km;
      });
    }
    const cl = CM.Clearing ? CM.Clearing.pkm(g) : null;
    if (cl && cl.total > 0) for (const k in cl.by) if (out[k]) { out[k].pkm = cl.by[k]; }
    const pnl = CM.Clearing && CM.Clearing.pnl ? CM.Clearing.pnl(g) : null;
    if (pnl) {
      for (const k in out) {
        const p = pnl[k];
        if (!p) { out[k].income = 0; out[k].outcome = 0; out[k].net = 0; continue; }
        out[k].fare = p.fare;
        out[k].commerce = p.commerce;
        out[k].devIncome = p.devIncome || 0;
        out[k].sub = p.sub;
        out[k].share = p.share;
        out[k].pkm = p.pkm;
        out[k].cost = p.cost;
        out[k].income = p.income;
        out[k].outcome = p.cost;
        out[k].net = p.net;
        out[k].cover = p.cover;
        out[k].cleared = true;
      }
      return out;
    }
    const total = Object.keys(out).reduce(function (a, k) { return a + out[k].boards; }, 0);
    const cur = g.econ && g.econ.cur;
    const income = cur && cur.fare ? cur.fare : fareWan * 30.4;
    const outcome = cur && cur.ops ? cur.ops : 0;
    for (const k in out) {
      const share = (cl && cl.total > 0)
        ? (cl.by[k] || 0) / cl.total
        : (total > 0 ? out[k].boards / total : 0);
      out[k].fare = income * share;
      out[k].share = share;
      out[k].cost = lenTotal > 0 ? outcome * out[k].len / lenTotal : 0;
      out[k].income = out[k].fare; out[k].outcome = out[k].cost;
    }
    return out;
  };

  UI.render = function (self, body) {
    const g = self.g();
    R.ensure(g);
    const h = U.h;
    const rerender = function () { self.renderPage(false); };
    const changed = function (msg) {
      g.touch(); self.markUnsaved();
      if (typeof g.refreshOperations === 'function') g.refreshOperations();
      rerender(); if (msg) self.toast(msg, 'good');
    };

    const PV = CM.Private;
    const PPP = CM.PPP;
    const privOn = !!(PV && PV.enabled(g));
    const pppS = PPP ? PPP.ensure(g) : null;
    const ps = privOn ? PV.ensure(g) : { centralTotal: 0 };
    const isStateRailCo = function (c) { return c && c.kind === 'state_rail'; };
    const isPrivateCo = function (c) { return c && c.kind === 'private'; };
    const isInvestCo = function (c) { return isPrivateCo(c) || isStateRailCo(c); };
    const isFullSub = function (c) { return isInvestCo(c) && c.equity && c.equity.govPct >= 100; };

    const pubList = g.companies.filter(function (c) { return !isInvestCo(c) || isFullSub(c); });
    const srList = g.companies.filter(function (c) { return isStateRailCo(c) && !isFullSub(c); });
    const pvList = g.companies.filter(function (c) { return isPrivateCo(c) && !isFullSub(c); });

    let pMetro = 0, pTram = 0, pBus = 0;
    for (const lid in (g.net && g.net.lines || {})) {
      const L = g.net.lines[lid];
      if (!L || L.rail) continue;
      const ow = L.owner != null ? L.owner : R.lineCo(L);
      if (!isInvestCo(R.get(g, ow))) continue;
      const ls = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(L) : 'metro';
      if (ls === 'bus') pBus++;
      else if (ls === 'tram') pTram++;
      else pMetro++;
    }

    const cap = PPP ? PPP.capMonth(g) : 0;
    const used = PPP ? PPP.committed(g) : 0;
    const left = PPP ? PPP.headroom(g) : 0;
    const propCount = pppS ? (pppS.props || []).length : 0;
    const liveContracts = pppS ? (pppS.contracts || []).filter(function (k) { return k.state !== 'ended'; }).length : 0;

    const dash = h('div', { class: 'co-dash' });

    // 1) 顶部 1 行紧凑 4 列总览条
    const sumBar = h('div', { class: 'co-summary-bar' },
      h('div', { class: 'co-sum-item' },
        h('small', null, '运营主体总数'),
        h('b', null, g.companies.length + ' 家'),
        h('div', { class: 'co-sum-sub' }, '公' + pubList.length + ' · 国' + srList.length + ' · 私' + pvList.length)),
      h('div', { class: 'co-sum-item' },
        h('small', null, '国铁与私铁线路'),
        h('b', null, (pMetro + pTram + pBus) + ' 条'),
        h('div', { class: 'co-sum-sub' }, '铁 ' + pMetro + ' · 电 ' + pTram + ' · 巴 ' + pBus)),
      h('div', { class: 'co-sum-item' },
        h('small', null, '中央财政累计支援'),
        h('b', { style: { color: '#1d4ed8' } }, U.fmtMoney(ps.centralTotal || 0)),
        h('div', { class: 'co-sum-sub' }, '不计入股权收购估值')),
      h('div', { class: 'co-sum-item' },
        h('small', null, 'PPP 财承余量 / 上限'),
        h('b', { style: { color: left >= 0 ? '#0f7f5c' : '#b42318' } }, U.fmtMoney(left) + '/月'),
        h('div', { class: 'pv-bar', style: { marginTop: '4px' } },
          h('div', { style: { width: Math.min(100, cap > 0 ? used / cap * 100 : 0).toFixed(1) + '%', background: cap > 0 && used / cap > 0.9 ? '#c0392b' : '#2b7ea8' } }))));
    dash.appendChild(sumBar);

    // 2) 4 个独立栏目（v5.69 方案 B′）：我的本体公司 / 投资与股权 / 融资中心 / 招商与协议
    if (!self._coTab || ['orgs', 'ppp', 'rules'].indexOf(self._coTab) >= 0) self._coTab = 'mine';
    const tabsEl = h('div', { class: 'co-tabs', role: 'tablist' });
    const invCount = srList.length + pvList.length;
    const dealBadge = (liveContracts || 0) + propCount;
    const tabDefs = [
      ['mine', '公营主体（' + pubList.length + '）', 0],
      ['invest', '投资与股权（' + invCount + '）', 0],
      ['finance', '融资中心' + (g.econ && g.econ.isFree && g.econ.isFree() ? '' : ' · 未偿 ' + U.fmtMoney(CM.Finance && CM.Finance.debtTotal ? CM.Finance.debtTotal(g, 'gov') : 0)), 0],
      ['deals', '招商与协议' + (dealBadge ? ' · ' + dealBadge : ''), dealBadge],
    ];
    tabDefs.forEach(function (t) {
      tabsEl.appendChild(h('button', {
        class: 'co-tab-btn' + (self._coTab === t[0] ? ' on' : ''), role: 'tab', 'aria-selected': self._coTab === t[0] ? 'true' : 'false',
        onclick: function () { self._coTab = t[0]; rerender(); },
      }, t[1], t[2] > 0 ? h('span', { class: 'co-tab-badge' }, String(t[2])) : null));
    });
    dash.appendChild(tabsEl);

    const tabBody = h('div');
    dash.appendChild(tabBody);
    body.appendChild(dash);

    // ---------------- 栏目 1/2：我的本体公司 · 投资与股权 ----------------
    if (self._coTab === 'mine' || self._coTab === 'invest') {
      const lookingAtInvest = self._coTab === 'invest';
      const led = UI.ledger(g);
      const styleCls = function (id) {
        return ({ trunk: 'pv-c-trunk', suburb: 'pv-c-suburb', tram: 'pv-c-tram', bus: 'pv-c-bus', feeder: 'pv-c-feeder' })[id] || 'pv-c-feeder';
      };

      // 单行快捷新建条（公营主体栏：新建公营子公司；投资与股权栏：引入商业私企）
      const addIn = h('input', { type: 'text', placeholder: '新公营公司名称', maxlength: 24, 'aria-label': '新公司名称', style: { width: '150px', padding: '3px 7px', fontSize: '12px' } });
      const maxCo = R.maxFor ? R.maxFor(g) : R.MAX;
      const fullCo = g.companies.length >= maxCo;
      const leftQuick = !lookingAtInvest ? h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        addIn,
        h('button', {
          class: 'btn xs' + (fullCo ? ' ghost' : ''),
          disabled: fullCo ? 'disabled' : null,
          onclick: function () {
            if (fullCo) { self.toast('最多 ' + maxCo + ' 家公司', 'info'); return; }
            const id = R.add(g, addIn.value.trim());
            if (id < 0) { self.toast('最多 ' + maxCo + ' 家公司', 'info'); return; }
            changed('已新建公司，把线路划给它即可开始运营');
          },
        }, fullCo ? '已达上限' : '+ 新建公营公司')) : null;

      let rightQuick = null;
      if (lookingAtInvest && privOn && pppS) {
        const maxPriv = PV.maxPrivate ? PV.maxPrivate(g) : PV.MAX_PRIVATE;
        const addStyle = pppS._addStyle || '';
        rightQuick = pvList.length < maxPriv
          ? h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
              h('select', {
                'aria-label': '新私企定位',
                style: { fontSize: '11.5px', padding: '2px 6px' },
                onchange: function (e) { pppS._addStyle = e.target.value; },
              },
                h('option', { value: '', selected: !addStyle ? 'selected' : null }, '智能匹配定位'),
                ...PV.STYLES.map(function (st) { return h('option', { value: st.id, selected: addStyle === st.id ? 'selected' : null }, st.name); })),
              h('button', {
                class: 'btn xs primary',
                onclick: function () {
                  const added = PV.addPrivate(g, pppS._addStyle || undefined);
                  if (!added) return self.toast('已达到最多 ' + maxPriv + ' 家私企上限', 'bad');
                  changed('已引入「' + added.name + '」（' + PV.styleOf(added).name + '）');
                },
              }, '+ 引入私企 (' + pvList.length + '/' + maxPriv + ')'))
          : h('span', { class: 'pv-chip pv-c-good' }, '私企已满 ' + maxPriv + ' 家');
      }
      tabBody.appendChild(h('div', { class: 'co-quick-bar' },
        lookingAtInvest
          ? h('span', { class: 'tiny muted' }, '股权投资、增持与分红；国铁与私铁的线路规划仍可在各自公司卡片中直接操作。')
          : h('span', { class: 'tiny muted' }, '公营主网（公司 0）与既有铁路/市营公司：本体线网的运营、划转与人员车辆。'),
        lookingAtInvest ? rightQuick : leftQuick));

      const ug = CM.UrbanGrowth && CM.UrbanGrowth.enabled(g) ? CM.UrbanGrowth.ensure(g) : null;
      const groups = lookingAtInvest
        ? [
            { title: '国铁与特许合作', list: srList, fullSingle: true },
            { title: '商业私铁', list: pvList, fullSingle: true },
          ]
        : [
            { title: '公营主网与既有铁路', list: pubList, fullSingle: true },
          ];

      groups.forEach(function (grp) {
        if (!grp.list.length) return;
        tabBody.appendChild(h('div', { class: 'co-group-h' },
          h('span', null, grp.title + '（' + grp.list.length + '）')));
        const grid = h('div', { class: 'co-card-grid' });
        grp.list.forEach(function (c) {
          const isSingle = grp.list.length === 1 && grp.fullSingle;
          const card = h('div', {
            class: 'pv-org-card' + (isSingle ? ' co-card-full' : ''),
            style: { borderLeft: '4px solid ' + c.color },
          });
          const head = h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } });
          const nameIn = h('input', { type: 'text', value: c.name, maxlength: 24, 'aria-label': '公司名称', style: { width: '198px', padding: '2px 6px', fontSize: '12.5px', fontWeight: '600' } });
          nameIn.onchange = function () { R.rename(g, c.id, nameIn.value); changed(); };
          const colorIn = h('input', { type: 'color', value: c.color, 'aria-label': '公司颜色', style: { width: '24px', height: '24px', padding: 0, border: 'none', background: 'none' } });
          colorIn.onchange = function () { R.recolor(g, c.id, colorIn.value); changed(); };
          head.appendChild(h('div', { class: 'row', style: { gap: '5px', minWidth: 0 } }, nameIn, colorIn));

          const rightHead = h('div', { class: 'row', style: { gap: '5px', flexWrap: 'wrap' } });
          const eq = (CM.Companies && CM.Companies.ensureEquity) ? CM.Companies.ensureEquity(c) : (c.equity || { govPct: 0, l2Unlocked: false, l1Boost: 0 });
          const caps = (CM.Companies && CM.Companies.orgCaps) ? CM.Companies.orgCaps(g, c.id) : { canEdit: true, fullSub: false };
          if (isFullSub(c)) {
            rightHead.appendChild(h('span', { class: 'pv-chip pv-c-good', title: '公营 100% 控股全资子公司，独立运营核算' }, '全资子公司'));
          } else if (c.kind === 'state_rail') {
            rightHead.appendChild(h('span', { class: 'pv-chip pv-c-trunk' }, '国铁 · ' + (caps.canEdit ? 'L2' : 'L0/L1')));
          } else if (c.kind === 'private') {
            const st = PV && PV.styleOf ? PV.styleOf(c) : { id: 'trunk', name: '私营' };
            rightHead.appendChild(h('span', { class: 'pv-chip ' + styleCls(st.id) }, st.name));
          } else if (c.kind === 'existing') {
            rightHead.appendChild(h('span', { class: 'pv-chip pv-c-central', title: '现实里已有的运营主体' }, '既有铁路'));
          } else {
            rightHead.appendChild(h('span', { class: 'pv-chip pv-c-central' }, c.id === 0 ? '公营主网' : '公营子公司'));
          }
          if (isInvestCo(c) && caps.canEdit && !(c.fin && c.fin.distress) && self.enterPrivPlan) {
            const isPl = PV && PV.planOrg && PV.planOrg(g) && PV.planOrg(g).id === c.id;
            rightHead.appendChild(h('button', {
              class: 'btn xs ' + (isPl ? '' : 'primary'),
              onclick: function () {
                if (isPl) self.exitPrivPlan && self.exitPrivPlan();
                else self.enterPrivPlan(c.id);
                rerender();
              },
            }, isPl ? '退出规划' : (c.kind === 'state_rail' && !caps.fullSub ? 'L2 改线/加站' : '规划线路')));
          }
          if (isPrivateCo(c) && ug) {
            rightHead.appendChild(h('button', {
              class: 'btn xs ghost',
              onclick: function () {
                ug._uiPrivOrg = c.id;
                self.openPage('development', 'land', { root: true });
              },
            }, '沿线造城'));
          }
          if (c.id !== 0 && g.companies.length > 1 && !isInvestCo(c) && c.kind !== 'existing') {
            rightHead.appendChild(h('button', {
              class: 'btn xs ghost',
              onclick: function () { if (R.remove(g, c.id)) changed('公司已撤销，原线路划回第一家公司'); },
            }, '撤销'));
          }
          head.appendChild(rightHead);
          card.appendChild(head);

          const L = led[c.id] || { lines: 0, boards: 0 };
          const fin = c.fin || {};
          const ugCount = (isPrivateCo(c) && ug)
            ? (ug.privDev.filter(function (d) { return d.orgId === c.id; }).length +
               ug.projects.filter(function (p) { return p.ownerType === 'private' && p.orgId === c.id; }).length)
            : 0;
          card.appendChild(h('div', { class: 'tiny muted', style: { margin: '4px 0 0' } },
            '线路 ' + L.lines + ' 条 · ' + (L.len || 0).toFixed(1) + ' km · 日上车 ' + Math.round(L.boards) + ' 人次' +
            (L.cleared ? ' · ' + U.fmtNum((L.pkm || 0) / 10000, 1) + ' 万人公里' : '') +
            (isPrivateCo(c) && PV && PV.nextReview ? ' · 下次评估 ' + PV.nextReview(g, c) + ' 月后' : '') +
            (ugCount > 0 ? ' · 造城 ' + ugCount + ' 处' : '') +
            (fin.todBuilt > 0 ? ' · 站体TOD ' + fin.todBuilt + ' 站' : '')));

          const centralCo = isInvestCo(c) ? ((c.fin && c.fin.centralMonth) || 0) : 0;
          const coRateTxt = isInvestCo(c) && c.kind === 'private' && c.fin && c.fin.centralRate != null ? '（托底 ' + Math.round(c.fin.centralRate * 100) + '%）' : '';
          const comTip = isInvestCo(c)
            ? ('站体 TOD ' + U.fmtMoney(fin.todCom || L.commerce || 0)
              + ' + 沿线地产 ' + U.fmtMoney(fin.devIncome || L.devIncome || 0)
              + (c.kind === 'private'
                ? (' + 公益周转补贴 ' + U.fmtMoney(fin.pkmSub || 0) + ' + 亏损托底 ' + U.fmtMoney(fin.lossSub || 0) + coRateTxt)
                : (' + 国家补贴 ' + U.fmtMoney(centralCo))))
            : null;
          card.appendChild(h('div', { class: 'pv-kpi-grid' },
            h('div', { class: 'pv-kpi' }, h('small', null, '票款' + (L.cleared ? '（' + U.fmtPct(L.share || 0, 0) + '）' : '')), h('b', { style: { color: '#0f7f5c' } }, U.fmtMoney(L.fare || 0))),
            h('div', { class: 'pv-kpi' }, h('small', null, '商业/补贴' + (isInvestCo(c) ? '(含国家补贴)' : '')), h('b', { style: { color: '#185fa5' }, title: comTip }, U.fmtMoney((L.commerce || 0) + (L.devIncome || 0) + (L.sub || 0) + centralCo))),
            h('div', { class: 'pv-kpi' }, h('small', null, '运营成本'), h('b', { style: { color: '#b42318' } }, U.fmtMoney(L.outcome || 0))),
            h('div', { class: 'pv-kpi' }, h('small', null, '月净收益' + (L.cover != null ? ' · ' + U.fmtPct(L.cover, 0) : '') + (isInvestCo(c) ? '(含国家补贴)' : '')), h('b', { style: { color: (L.net || 0) + centralCo >= 0 ? '#0f7f5c' : '#b42318' } }, U.fmtMoney((L.net || 0) + centralCo)))));

          // 统一股权投资与国铁 L1/L2/L3 + 企业交叉持股/控股子公司区块
          if (isInvestCo(c) && PV && PV.companyValue) {
            const valObj = PV.companyValue(g, c.id);
            const val = (valObj && typeof valObj === 'object') ? (valObj.total || 0) : (valObj || 0);
            const pct = Math.max(0, Math.min(100, eq.govPct || 0));
            const holders = (R.holdersOf ? R.holdersOf(g, c.id) : []);
            const subs = (R.subsOf ? R.subsOf(g, c.id) : []);
            const sumHPct = holders.reduce(function (s, hd) { return s + (hd.pct || 0); }, 0);
            const freeFloat = Math.max(0, Math.round((100 - pct - sumHPct) * 100) / 100);
            const cash = fin.cash || 0;
            const distress = !!fin.distress;
            const eqBox = h('div', { style: { marginTop: '7px', padding: '7px 9px', borderRadius: '9px', background: 'var(--bg-soft, rgba(15,23,42,.04))' } });
            const holderTxt = holders.length
              ? (' · ' + holders.map(function (hd) { return hd.name + (hd.pct >= 50 ? ' 控股 ' : ' 持股 ') + hd.pct + '%'; }).join(' · '))
              : '';
            eqBox.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
              h('span', { class: 'tiny' },
                h('b', null, '公营 ' + pct + '%'),
                holderTxt,
                ' · 估值 ' + U.fmtMoney(val) + '（不含补贴）· 现金 ',
                h('span', { style: { color: cash >= 0 ? '#0f7f5c' : '#b42318', fontWeight: '600' } }, U.fmtMoney(cash))),
              distress ? h('span', { class: 'pv-chip pv-c-bad' }, '财务危机 · 0.55×') : null));

            const bar = h('div', { style: { position: 'relative', display: 'flex', height: '7px', background: 'rgba(100,116,139,.2)', borderRadius: '99px', margin: '5px 0 3px', overflow: 'hidden' } },
              pct > 0 ? h('div', { title: '公营主体 ' + pct + '%', style: { width: pct + '%', height: '100%', background: '#2563eb' } }) : null,
              ...holders.map(function (hd) {
                return h('div', { title: hd.name + ' ' + hd.pct + '%', style: { width: hd.pct + '%', height: '100%', background: hd.color || '#0d9488' } });
              }),
              c.kind === 'state_rail' ? h('span', { title: '超过 25% 自动免除 L2 准入费', style: { position: 'absolute', left: '25%', top: '-2px', width: '2px', height: '11px', background: '#d97706' } }) : null,
              h('span', { title: '51% 控股', style: { position: 'absolute', left: '51%', top: '-2px', width: '2px', height: '11px', background: '#0f172a' } }));
            eqBox.appendChild(bar);
            if (subs.length) {
              const subRow = h('div', { class: 'row wrap', style: { margin: '3px 0 4px', gap: '5px', alignItems: 'center' } },
                h('span', { class: 'tiny', style: { color: '#0f7f5c' } },
                  '参控股子公司：' + subs.map(function (sb) { return sb.name + '（' + sb.pct + '%）'; }).join(' · ') +
                  (fin.divRecv > 0 ? (' · 累计收分红 ' + U.fmtMoney(fin.divRecv)) : '')));
              if (PV.crossDivest) subs.forEach(function (sb) {
                const dp = Math.min(10, sb.pct);
                subRow.appendChild(h('button', {
                  class: 'btn xs ghost',
                  style: { padding: '1px 5px', fontSize: '10.5px' },
                  onclick: function () {
                    const res = PV.crossDivest(g, c.id, sb.coId, dp);
                    if (!res || !res.ok) return self.toast((res && res.why) || '减持失败', 'bad');
                    changed('【' + c.name + '】减持 ' + sb.name + ' ' + res.deltaPct + '%，回款 ' + U.fmtMoney(res.proceeds));
                  },
                }, '减持' + (sb.short || sb.name) + ' ' + dp + '%'));
              });
              eqBox.appendChild(subRow);
            }

            if (pct < 100 && PV.investEquity) {
              self._capInc = self._capInc || {};
              const capCheck = h('input', {
                type: 'checkbox',
                checked: self._capInc[c.id] ? 'checked' : null,
                onchange: function () { self._capInc[c.id] = !!capCheck.checked; rerender(); },
              });
              eqBox.appendChild(h('label', { class: 'tiny row muted', style: { gap: '4px', marginBottom: '4px', cursor: 'pointer' } },
                capCheck, '增资入股（注资进公司现金；不勾为受让老股 · 分红含补贴）'));
              const btnRow = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } });
              const mkBuy = function (label, deltaPct) {
                const inject = !!self._capInc[c.id] || distress;
                const q = PV.equityQuote ? PV.equityQuote(g, c.id, deltaPct, { injectCash: inject }) : null;
                return h('button', {
                  class: 'btn xs ' + (distress ? 'primary' : ''),
                  onclick: function () {
                    const res = PV.investEquity(g, c.id, deltaPct, { injectCash: inject });
                    if (!res || !res.ok) return self.toast((res && res.why) || '入股失败', 'bad');
                    changed('已增持 ' + res.deltaPct + '% 股权（持股 ' + res.govPct + '%），出资 ' + U.fmtMoney(res.cost) + (res.autoL2 ? ' · 已自动免除 L2 准入费' : ''));
                  },
                }, label + (q && q.cost != null ? ' · ' + U.fmtMoney(q.cost) : ''));
              };
              if (distress) btnRow.appendChild(mkBuy('折价解困 +20%', Math.min(20, 100 - pct)));
              btnRow.appendChild(mkBuy('+10%', Math.min(10, 100 - pct)));
              if (pct + 25 <= 100) btnRow.appendChild(mkBuy('+25%', 25));
              if (c.kind === 'state_rail' && pct <= 25) btnRow.appendChild(mkBuy('至26%(免L2)', 26 - pct));
              if (pct < 51) btnRow.appendChild(mkBuy('至51%', 51 - pct));
              btnRow.appendChild(mkBuy('至100%', 100 - pct));
              eqBox.appendChild(btnRow);
            }

            if (c.kind === 'state_rail') {
              const l1l2 = h('div', { class: 'row', style: { gap: '5px', marginTop: '6px', flexWrap: 'wrap', alignItems: 'center' } },
                h('span', { class: 'tiny muted' }, 'L1：'));
              [[0, '不补贴'], [1, '+2班'], [2, '+4班']].forEach(function (opt) {
                l1l2.appendChild(h('button', {
                  class: 'btn xs ' + ((eq.l1Boost || 0) === opt[0] ? 'primary' : 'ghost'),
                  onclick: function () {
                    if (!PV.setStateRailBoost) return;
                    const res = PV.setStateRailBoost(g, c.id, opt[0]);
                    if (!res || !res.ok) return self.toast((res && res.why) || '调整失败', 'bad');
                    changed('已将【' + c.name + '】L1 公交化补贴调整为「' + opt[1] + '」');
                  },
                }, opt[1]));
              });
              if (!eq.l2Unlocked && pct < 100 && PV.unlockStateRailL2) {
                const fee = PV.l2UnlockFee ? PV.l2UnlockFee(g, c.id) : 0;
                l1l2.appendChild(h('button', {
                  class: 'btn xs primary',
                  style: { marginLeft: 'auto' },
                  onclick: function () {
                    const res = PV.unlockStateRailL2(g, c.id);
                    if (!res || !res.ok) return self.toast((res && res.why) || '解锁失败', 'bad');
                    changed((res.free || res.auto || !res.fee) ? '持股超过 25%，已免费解锁【' + c.name + '】L2 改线/加站权限' : '已支付 ' + U.fmtMoney(res.fee) + ' 解锁【' + c.name + '】L2 改线/加站权限');
                  },
                }, pct > 25 ? '免费解锁 L2' : '解锁 L2 · ' + U.fmtMoney(fee)));
              }
              eqBox.appendChild(l1l2);
            }

            if (pct >= 100 && PV.absorbSubsidiary) {
              const fullOps = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } });
              if (PV.injectCapital) {
                const injAmt = 20000;
                fullOps.appendChild(h('button', {
                  class: 'btn xs ghost',
                  onclick: function () {
                    const res = PV.injectCapital(g, c.id, injAmt);
                    if (!res || !res.ok) return self.toast((res && res.why) || '注资失败', 'bad');
                    changed('已向【' + c.name + '】定向注资 ' + U.fmtMoney(res.amount));
                  },
                }, '注资 ' + U.fmtMoney(injAmt)));
              }
              fullOps.appendChild(h('button', {
                class: 'btn xs primary',
                onclick: function () {
                  const res = PV.absorbSubsidiary(g, c.id);
                  if (!res || !res.ok) return self.toast((res && res.why) || '合并失败', 'bad');
                  changed('已将【' + c.name + '】吸收合并入公营主网');
                },
              }, '吸收合并入公营主网'));
              eqBox.appendChild(h('div', { class: 'row between', style: { marginTop: '6px', gap: '6px', flexWrap: 'wrap' } },
                h('span', { class: 'tiny', style: { color: '#0f7f5c' } }, '已 100% 控股 · 解除一切限制'),
                fullOps));
            }
            if (pct > 0 && (PV.divestEquity || PV.specialDividend)) {
              const capRow = h('div', { class: 'row', style: { gap: '4px', marginTop: '5px', flexWrap: 'wrap', alignItems: 'center' } });
              const runDivest = function (dp) {
                const go = function () {
                  const res = PV.divestEquity(g, c.id, dp);
                  if (!res || !res.ok) return self.toast((res && res.why) || '减持失败', 'bad');
                  changed('已减持 ' + res.deltaPct + '% 股权（余 ' + res.govPct + '%），回款 ' + U.fmtMoney(res.proceeds));
                };
                if ((pct >= 100 || (pct >= 51 && pct - dp < 51)) && self.confirm) {
                  self.confirm('确认减持股权', '减持 ' + dp + '% 后公营对【' + c.name + '】持股将降至 ' + Math.round((pct - dp) * 100) / 100 + '%，将按 92 折估值回款。', '确认减持', go);
                } else go();
              };
              if (PV.divestEquity) {
                capRow.appendChild(h('button', { class: 'btn xs ghost', onclick: function () { runDivest(Math.min(10, pct)); } }, '减持 -' + Math.min(10, pct) + '%'));
                if (pct >= 25) capRow.appendChild(h('button', { class: 'btn xs ghost', onclick: function () { runDivest(25); } }, '减持 -25%'));
              }
              const reserve = Math.max(10000, Math.round((fin.ops || 0) * 3));
              if (pct >= 50 && PV.specialDividend && (cash - reserve) > 1000 && !(fin.loanOverdue > 0.5)) {
                const estDiv = Math.round((cash - reserve) * 0.5 * pct / 100);
                capRow.appendChild(h('button', {
                  class: 'btn xs ghost',
                  onclick: function () {
                    const res = PV.specialDividend(g, c.id, 0.5);
                    if (!res || !res.ok) return self.toast((res && res.why) || '分红失败', 'bad');
                    changed('已提取特别分红：公营分得 ' + U.fmtMoney(res.govDiv));
                  },
                }, '提取特别分红 · 约 ' + U.fmtMoney(estDiv)));
              }
              if (capRow.children.length) eqBox.appendChild(capRow);
            }
            if (pct < 100 && freeFloat > 0.5 && PV.crossInvest) {
              const buyers = g.companies.filter(function (b) { return b && b.id !== c.id && (b.kind === 'private' || b.kind === 'state_rail'); });
              if (buyers.length) {
                self._crossBuyer = self._crossBuyer || {};
                const curBuyer = buyers.some(function (b) { return b.id === self._crossBuyer[c.id]; }) ? self._crossBuyer[c.id] : buyers[0].id;
                const bSel = h('select', {
                  'aria-label': '交叉持股出资方',
                  style: { fontSize: '11px', padding: '1px 4px', maxWidth: '155px' },
                  onchange: function () { self._crossBuyer[c.id] = +bSel.value; },
                }, ...buyers.map(function (b) { return h('option', { value: b.id, selected: b.id === curBuyer ? 'selected' : null }, b.short || b.name); }));
                const mkCross = function (lbl, dp) {
                  const actual = Math.min(dp, freeFloat);
                  return h('button', {
                    class: 'btn xs ghost',
                    onclick: function () {
                      const res = PV.crossInvest(g, +bSel.value, c.id, actual);
                      if (!res || !res.ok) return self.toast((res && res.why) || '参股失败', 'bad');
                      changed('交叉持股成功：增持 ' + res.deltaPct + '%，出资 ' + U.fmtMoney(res.cost));
                    },
                  }, lbl);
                };
                eqBox.appendChild(h('div', { class: 'row', style: { gap: '4px', marginTop: '5px', flexWrap: 'wrap', alignItems: 'center' } },
                  h('span', { class: 'tiny muted' }, '企业参股（流通 ' + freeFloat + '%）：'),
                  bSel,
                  mkCross('+10%', 10),
                  freeFloat >= 25 ? mkCross('+25%', 25) : null,
                  freeFloat >= 51 ? mkCross('控股51%', 51) : null));
              }
            }
            if (fin.lastNote) {
              eqBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '动态：' + fin.lastNote));
            }
            if (isPrivateCo(c) && PV && PV.creditLimit) {
              const debt = PV.debtTotal ? PV.debtTotal(c) : 0;
              const lim = PV.creditLimit(g, c);
              const room = Math.max(0, lim - debt);
              const mPay = fin.debtMonthPay || 0;
              const loanRow = h('div', { class: 'row between', style: { marginTop: '6px', paddingTop: '5px', borderTop: '1px solid rgba(100,116,139,.18)', gap: '5px', flexWrap: 'wrap', alignItems: 'center' } },
                h('span', { class: 'tiny muted' }, '贷款 ' + U.fmtMoney(debt) + ' / 授信 ' + U.fmtMoney(lim) + (mPay > 0 ? (' · 月还 ' + U.fmtMoney(mPay)) : '') + (fin.fareMul && fin.fareMul > 1.01 ? (' · 票价 ' + fin.fareMul.toFixed(2) + '×') : '')),
                h('div', { class: 'row', style: { gap: '4px' } },
                  room >= 5000 ? h('button', {
                    class: 'btn xs ghost',
                    onclick: function () {
                      const amt = Math.round(room * 0.25);
                      const res = PV.borrow(g, c, 'rail', amt, { name: '银团建设贷' });
                      if (!res || !res.ok) return self.toast((res && res.why) || '融资失败', 'bad');
                      g.touch(); self.markUnsaved(); rerender();
                      self.toast('【' + c.name + '】获批银团建设贷 ' + U.fmtMoney(res.amount) + '（10年期 ' + ((res.rate || 0.038) * 100).toFixed(2) + '%）', 'good');
                    },
                  }, '借建设贷') : null,
                  debt > 100 && cash > 1000 ? h('button', {
                    class: 'btn xs ghost',
                    onclick: function () {
                      const res = PV.repayLoan(g, c, null, Math.min(debt, Math.round(cash * 0.8)));
                      if (!res || !res.ok) return self.toast((res && res.why) || '还款失败', 'bad');
                      g.touch(); self.markUnsaved(); rerender();
                      self.toast('【' + c.name + '】已提前偿还贷款 ' + U.fmtMoney(res.paid), 'good');
                    },
                  }, '提前还债') : null));
              eqBox.appendChild(loanRow);
            }
            card.appendChild(eqBox);
          }

          // 双列紧凑线路列表
          const list = h('div', { class: 'co-lines-grid' });
          let any = false;
          for (const lid in g.net.lines) {
            const line = g.net.lines[lid]; if (!line || line.rail || R.lineCo(line) !== c.id) continue;
            any = true;
            const lSys = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(line) : 'metro';
            const sysTxt = lSys === 'bus' ? '公交' : (lSys === 'tram' ? '电车' : (lSys === 'hsr' ? '高铁' : '地铁'));
            const label = h('span', { class: 'tiny', title: line.name },
              h('i', { style: { display: 'inline-block', width: '7px', height: '7px', borderRadius: '50%', background: line.color || '#888', marginRight: '5px' } }),
              h('span', { class: 'pv-sys-tag' }, sysTxt),
              line.name);
            if (line.owner != null && PV && PV.isPrivate(g, line.owner)) {
              list.appendChild(h('div', { class: 'co-line-row' }, label,
                h('div', { class: 'row', style: { gap: '4px', flexShrink: 0 } },
                  CM.Fleet && CM.Fleet.subsidizePrivateFleet ? h('button', {
                    class: 'btn xs ghost',
                    style: { padding: '1px 5px', fontSize: '10.5px' },
                    title: '由政府出资为该线路增配 1 列推荐编组列车以缓解拥挤',
                    onclick: function () {
                      const r = CM.Fleet.subsidizePrivateFleet(g, lid);
                      if (!r.ok) return self.toast(r.why, 'bad');
                      changed('已补贴 ' + U.fmtMoney(r.cost) + ' 为「' + line.name + '」增配 1 列车');
                    },
                  }, '增车') : null,
                  h('span', { class: 'tiny muted', style: { fontSize: '10.5px' } }, c.kind === 'state_rail' ? '国铁' : '股权'))));
              continue;
            }
            const sel = h('select', {
              'aria-label': '线路归属',
              style: { fontSize: '11px', padding: '1px 4px', maxWidth: '108px', flexShrink: 0 },
              onchange: function () {
                const targetId = +sel.value, target = R.get(g, targetId);
                const runAssign = function () {
                  if (R.assign(g, lid, targetId)) changed('「' + line.name + '」已划转给' + (target ? target.name : '新公司') + '，从本月起生效');
                };
                if (target && target.kind === 'private' && !(target.equity && target.equity.govPct >= 100) && self.confirm) {
                  self.confirm('确认划转给私营公司', '确定将公营线路「' + line.name + '」连同配属车辆划转给【' + target.name + '】经营吗？', '确认划转', runAssign, function () { sel.value = String(c.id); }, 'train');
                  return;
                }
                runAssign();
              },
            });
            coTargets(g).forEach(function (t) {
              sel.appendChild(h('option', { value: t.id, selected: t.id === c.id ? 'selected' : null }, t.name + (t.kind === 'private' ? '(私)' : (t.kind === 'state_rail' ? '(国)' : ''))));
            });
            list.appendChild(h('div', { class: 'co-line-row' }, label, sel));
          }
          if (!any) list.appendChild(h('div', { class: 'tiny muted', style: { gridColumn: '1 / -1', padding: '2px 0' } }, '暂无线路'));
          card.appendChild(list);
          grid.appendChild(card);
        });
        tabBody.appendChild(grid);
      });
    }

    // ---------------- 栏目 3：融资中心（公营债券 + 私铁贷款统一管理） ----------------
    if (self._coTab === 'finance') {
      UI.renderFinance(self, tabBody);
    }

    // ---------------- 栏目 4：招商与协议（招商与提案 / 协议与补贴） ----------------
    if (self._coTab === 'deals') {
      if (self._dealSub !== 'rules' && self._dealSub !== 'ppp') self._dealSub = PPP ? 'ppp' : 'rules';
      const subBar = h('div', { class: 'co-tabs', style: { marginTop: '2px' } });
      if (PPP) subBar.appendChild(h('button', { class: 'co-tab-btn' + (self._dealSub === 'ppp' ? ' on' : ''), onclick: function () { self._dealSub = 'ppp'; rerender(); } }, '招商与提案' + (propCount ? '（' + propCount + '）' : '')));
      subBar.appendChild(h('button', { class: 'co-tab-btn' + (self._dealSub === 'rules' || !PPP ? ' on' : ''), onclick: function () { self._dealSub = 'rules'; rerender(); } }, '协议与补贴'));
      tabBody.appendChild(subBar);
    }

    // ---------------- 招商与提案 ----------------
    if (self._coTab === 'deals' && self._dealSub !== 'rules' && PPP) {
      PPP.render(self, tabBody, { skipHero: false, skipOrgCards: true });
    }

    // ---------------- 协议与补贴 ----------------
    if (self._coTab === 'deals' && (self._dealSub === 'rules' || !PPP)) {
      const ruleGrid = h('div', { class: 'co-rule-grid' });

      // 左栏：公司对换乘协议
      const ruleBox = h('div', { class: 'tk-card' });
      ruleBox.appendChild(h('div', { class: 'row between' }, h('b', null, '公司对换乘协议'),
        h('span', { class: 'tiny muted' }, g.companies.length + ' 家 · ' + (g.companies.length * (g.companies.length - 1) / 2) + ' 对')));
      if (g.companies.length < 2) {
        ruleBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, '只有一家公司时不设边界。添加第二家公司后即可逐对设定。'));
      } else {
        const defSeg = h('div', { class: 'seg-ctl sm', style: { marginTop: '6px' } });
        R.AGREEMENT.forEach(function (ag, lv) {
          defSeg.appendChild(h('button', { class: ((g.coRule.xfer || 0) === lv) ? 'on' : '', onclick: function () {
            g.coRule.xfer = lv; changed('默认协议设为「' + ag.name + '」');
          } }, '默认·' + ag.short));
        });
        ruleBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, '未单独设定的公司对，按此默认档：'));
        ruleBox.appendChild(defSeg);

        const cs = g.companies.slice().sort(function (a, b) { return a.id - b.id; });
        const totalPairs = cs.length * (cs.length - 1) / 2;
        const many = cs.length > 4;
        const showPairs = !many || !!g.coRule._showPairs;
        const onlyMain = !!g.coRule._onlyMainPairs;
        if (many) {
          ruleBox.appendChild(h('div', { class: 'row', style: { marginTop: '8px', gap: '6px', flexWrap: 'wrap' } },
            h('button', { class: 'btn xs', onclick: function () { g.coRule._showPairs = !g.coRule._showPairs; rerender(); } },
              showPairs ? '收起逐对协议' : ('展开逐对协议（共 ' + totalPairs + ' 对）')),
            showPairs ? h('button', { class: 'btn xs' + (onlyMain ? ' primary' : ''), onclick: function () { g.coRule._onlyMainPairs = !g.coRule._onlyMainPairs; rerender(); } },
              onlyMain ? '显示全部公司对' : '仅看公营主网相关') : null));
        }
        if (showPairs) {
          const dot = function (c) { return h('span', { style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: c.color, marginRight: '4px' } }); };
          for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
            const A = cs[i], B = cs[j];
            if (many && onlyMain && A.id !== 0 && B.id !== 0) continue;
            const cur = R.agreementLv(g, A.id, B.id);
            const rowEl = h('div', { style: { marginTop: '7px', paddingTop: '6px', borderTop: '1px solid rgba(128,128,128,.16)' } });
            rowEl.appendChild(h('div', { class: 'tiny', style: { marginBottom: '3px' } },
              dot(A), h('span', null, A.name), h('span', { class: 'muted' }, ' ↔ '), dot(B), h('span', null, B.name),
              h('span', { class: 'muted', style: { float: 'right' } }, R.AGREEMENT[cur].min + ' 分钟')));
            const seg = h('div', { class: 'seg-ctl sm' });
            R.AGREEMENT.forEach(function (ag, lv) {
              seg.appendChild(h('button', {
                class: lv === cur ? 'on' : '', title: ag.desc,
                onclick: function () { R.setAgreement(g, A.id, B.id, lv); changed(A.name + ' ↔ ' + B.name + '：' + ag.name); },
              }, ag.short));
            });
            rowEl.appendChild(seg);
            ruleBox.appendChild(rowEl);
          }
        }
      }
      ruleGrid.appendChild(ruleBox);

      // 右栏：清分规则 + 运营补贴力度 + 公营线路快捷划转
      const rightCol = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
      const ruleOnly = function (msg) { g.touch(); self.markUnsaved(); rerender(); if (msg) self.toast(msg, 'good'); };
      const bw = (g.coRule && g.coRule.boardWeight != null) ? g.coRule.boardWeight : 0.3;
      const direct = CM.Clearing && CM.Clearing.direct ? CM.Clearing.direct(g) : null;
      const clearBox = h('div', { class: 'tk-card' });
      if (direct) {
        clearBox.appendChild(h('div', { class: 'row between' }, h('b', null, '票款计价'), h('span', { class: 'tiny muted' }, '各公司分开计价')));
        clearBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '5px' } }, '乘客按实际乘坐线路归属公司计价，跨公司各付起步价，不做全网分摊。'));
        const chk = CM.Clearing.check ? CM.Clearing.check(g) : null;
        if (chk && chk.fareRatio > 0) {
          const diff = Math.abs(1 - chk.fareRatio) * 100;
          clearBox.appendChild(h('div', { class: 'tiny', style: { marginTop: '4px', color: diff < 1 ? '#0f7f5c' : '#854f0b' } },
            '自查：自收合计 ' + U.fmtMoney((chk.fareDirect || 0) / 10000 * 30.4) + '/月，偏差 ' + diff.toFixed(1) + '%'));
        }
      } else {
        clearBox.appendChild(h('div', { class: 'row between' }, h('b', null, '票款清分'), h('span', { class: 'tiny muted' }, '起步价 ' + U.fmtPct(bw, 0) + ' 归进站')));
        const seg2 = h('div', { class: 'seg-ctl sm', style: { marginTop: '6px' } });
        [[0, '纯里程'], [0.3, '起步价三成'], [0.75, '起步价七成']].forEach(function (o) {
          seg2.appendChild(h('button', {
            class: Math.abs(bw - o[0]) < 0.01 ? 'on' : '',
            onclick: function () { g.coRule.boardWeight = o[0]; ruleOnly('清分规则改为「' + o[1] + '」'); },
          }, o[1]));
        });
        clearBox.appendChild(seg2);
      }
      rightCol.appendChild(clearBox);

      const sr = (g.coRule && g.coRule.subRate != null) ? g.coRule.subRate : CM.Economy.opsSubRate(g);
      const subBox = h('div', { class: 'tk-card' });
      subBox.appendChild(h('div', { class: 'row between' }, h('b', null, '运营补贴力度'), h('span', { class: 'tiny muted' }, '公营补缺口 ' + U.fmtPct(sr, 0))));
      const seg3 = h('div', { class: 'seg-ctl sm', style: { marginTop: '6px' } });
      [[0.5, '补一半'], [0.75, '补七成'], [1, '全额兜底']].forEach(function (o) {
        seg3.appendChild(h('button', {
          class: Math.abs(sr - o[0]) < 0.01 ? 'on' : '',
          onclick: function () { g.coRule.subRate = o[0]; g.touch(); self.markUnsaved(); rerender(); self.toast('运营补贴改为「' + o[1] + '」', 'good'); },
        }, o[1]));
      });
      subBox.appendChild(seg3);
      if (privOn) {
        subBox.appendChild(h('div', { style: { marginTop: '8px', paddingTop: '6px', borderTop: '1px solid rgba(128,128,128,.16)' } },
          h('div', { class: 'row between' },
            h('b', { class: 'tiny' }, '私铁政策补贴（国家财政直补）'),
            h('span', { class: 'tiny', style: { color: '#0f7f5c' } }, '本市 0 元')),
          h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '私铁补贴全部由国家财政专项资金发放（公益周转封顶 25% 运营费 + 动态亏损托底 20%~75%），不扣本市财政。')));
      }
      rightCol.appendChild(subBox);

      const xferBox = h('div', { class: 'tk-card' });
      xferBox.appendChild(h('b', null, '公营线路快捷划转'));
      let xAny = false;
      for (const lid in g.net.lines) {
        const line = g.net.lines[lid]; if (!line || line.rail) continue;
        if (line.owner != null && PV && PV.isPrivate(g, line.owner)) continue;
        xAny = true;
        const curCo = R.lineCo(line);
        const sel = h('select', { 'aria-label': '线路归属', style: { fontSize: '11.5px', padding: '2px 5px' }, onchange: function () {
          const targetId = +sel.value, target = R.get(g, targetId);
          const runAssign = function () { if (R.assign(g, lid, targetId)) changed('「' + line.name + '」已划转给' + (target ? target.name : '新公司')); };
          if (target && target.kind === 'private' && !(target.equity && target.equity.govPct >= 100) && self.confirm) {
            self.confirm('确认划转给私营公司', '确定将公营线路「' + line.name + '」连同配属车辆划转给【' + target.name + '】经营吗？', '确认划转', runAssign, function () { sel.value = String(curCo); }, 'train');
            return;
          }
          runAssign();
        } });
        coTargets(g).forEach(function (t) {
          sel.appendChild(h('option', { value: t.id, selected: t.id === curCo ? 'selected' : null }, t.name + (t.kind === 'private' ? '（私营）' : (t.kind === 'state_rail' ? '（国铁）' : ''))));
        });
        xferBox.appendChild(h('div', { class: 'row between', style: { marginTop: '5px', gap: '6px' } }, h('span', { class: 'tiny grow' }, line.name), sel));
      }
      if (!xAny) xferBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '5px' } }, '暂无可划转的公营线路。'));
      rightCol.appendChild(xferBox);

      ruleGrid.appendChild(rightCol);
      tabBody.appendChild(ruleGrid);
    }
  };

  // ---------------- 栏目 3：融资中心（v5.69 统一公营债券与私铁贷款） ----------------
  UI.renderFinance = function (self, body) {
    const g = self.g(), h = U.h, F = CM.Finance, P = CM.Private, E = g.econ;
    const rerender = function () { self.renderPage(false); };
    const act = function (msg) {
      g.touch(); self.markUnsaved();
      if (typeof g.refreshOperations === 'function') g.refreshOperations();
      rerender(); if (msg) self.toast(msg, 'good');
    };
    if (!F) { body.appendChild(h('div', { class: 'note' }, '融资模块未加载')); return; }
    F.migrate(g);
    const free = E.isFree();
    const tot = F.totals(g);
    const pvList = (g.companies || []).filter(function (c) { return c && c.kind === 'private'; });

    // 顶部 4 列总览
    body.appendChild(h('div', { class: 'co-summary-bar' },
      h('div', { class: 'co-sum-item' }, h('small', null, '公营债券未偿'), h('b', { style: { color: '#b45309' } }, U.fmtMoney(tot.publicDebt)), h('div', { class: 'co-sum-sub' }, tot.bonds + ' 笔未到期')),
      h('div', { class: 'co-sum-item' }, h('small', null, '私铁贷款未偿'), h('b', { style: { color: '#7c3aed' } }, U.fmtMoney(tot.privateDebt)), h('div', { class: 'co-sum-sub' }, tot.loans + ' 笔未到期')),
      h('div', { class: 'co-sum-item' }, h('small', null, '全网未偿债务'), h('b', null, U.fmtMoney(tot.total)), h('div', { class: 'co-sum-sub' }, '公营 + 私营铁路')),
      h('div', { class: 'co-sum-item' }, h('small', null, '融资规则'), h('b', { style: { fontSize: '12.5px' } }, '公营发债 · 私铁显式借款'), h('div', { class: 'co-sum-sub' }, '不再自动借还'))));

    // ---------- 公营主网：城市财政债券 ----------
    const pubCard = h('div', { class: 'tk-card' });
    pubCard.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
      h('b', null, CM.icon('bank', 15), ' 公营主网 · 城市财政债券' + (E.cityAccounts && CM.Guangfo ? ('（' + (CM.Guangfo.names[E.cityAccounts.active] || E.cityAccounts.active) + '）') : '')),
      h('span', { class: 'tiny muted' }, '地方一般债 / 轨交专项债 / 政策性基建贷 / 城投债')));
    if (free) {
      pubCard.appendChild(h('div', { class: 'note', style: { marginTop: '6px' } }, '自由建造模式资金不限，不发行债券与政策性贷款。'));
    } else {
      const cr = F.credit(g, 'gov');
      pubCard.appendChild(h('div', { class: 'callout', style: { margin: '6px 0 8px', padding: '7px 10px' } },
        h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
          h('span', { class: 'small' }, '信用评级 ', h('b', { style: { color: cr.color, fontSize: '14px' } }, cr.grade), ' · 债务率 ' + ((cr.ratio || 0) * 100).toFixed(0) + '%'),
          h('span', { class: 'tiny muted' }, '可用额度 ' + U.fmtMoney(cr.room || 0) + ' / 上限 ' + U.fmtMoney(cr.limit || 0)))));
      if (typeof self.bondBlock === 'function') pubCard.appendChild(self.bondBlock({ hideCredit: true }));
      if (typeof self.debtBlock === 'function') {
        const det = h('details', { open: tot.bonds > 0 || E.overdue > (CM.Economy.MONEY_EPS || 1e-7), style: { marginTop: '8px' } },
          h('summary', { class: 'small', style: { cursor: 'pointer', fontWeight: '600' } }, '债务明细、提前还款 / 展期与公营偿债预测'),
          h('div', { style: { marginTop: '6px' } }, self.debtBlock()));
        pubCard.appendChild(det);
      }
    }
    body.appendChild(pubCard);

    // ---------- 私营铁路：显式借款与贷款管理 ----------
    const privWrap = h('div', { class: 'tk-card', style: { marginTop: '8px' } });
    privWrap.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
      h('b', null, CM.icon('train', 15), ' 私营铁路 · 商业贷款'),
      h('span', { class: 'tiny muted' }, '银团建设贷 / TOD 开发贷 / 流动周转贷 · 借还均由玩家决定')));
    if (!pvList.length) {
      privWrap.appendChild(h('div', { class: 'note', style: { marginTop: '6px' } }, '当前地图没有私营铁路公司（或未启用私营交通）。'));
    } else {
      privWrap.appendChild(h('div', { class: 'note', style: { marginTop: '5px' } }, '已重置私铁融资：公司亏损时不再自动借「流动周转贷」、现金充裕时也不再自动提前还款；请在此显式借款、还款或展期置换（展期收 0.5% 手续费并按当前评级重定价）。'));
      for (const c of pvList) {
        const ent = 'co:' + c.id;
        const cr = F.credit(g, ent);
        const card = h('div', { class: 'pv-org-card', style: { borderLeft: '4px solid ' + (c.color || '#d4537e'), marginTop: '8px' } });
        card.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
            h('b', null, c.name),
            h('span', { class: 'pv-chip', style: { color: cr.color || '#2f6fb6' } }, '信用 ' + (cr.grade || '—')),
            cr.overdue > 0.5 ? h('span', { class: 'pv-chip pv-c-bad' }, '逾期 ' + U.fmtMoney(cr.overdue) + '（' + (cr.overdueMonths || 0) + '月）') : null,
            cr.distress ? h('span', { class: 'pv-chip pv-c-bad' }, '财务危机') : null),
          h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            h('span', { class: 'tiny muted' }, '贷款 ' + U.fmtMoney(cr.used || 0) + ' / 授信 ' + U.fmtMoney(cr.limit || 0) + ' · 可用 ' + U.fmtMoney(cr.room || 0) + ' · 现金 ' + U.fmtMoney((c.fin && c.fin.cash) || 0)),
            cr.overdue > 0.5 ? h('button', {
              class: 'btn xs primary',
              onclick: function () {
                const r = P.repayLoan(g, c, '__overdue__', cr.overdue);
                if (!r || !r.ok) return self.toast((r && r.why) || '还款失败', 'bad');
                act('【' + c.name + '】已偿还逾期 ' + U.fmtMoney(r.paid) + (r.overdueCleared ? '（已结清）' : ''));
              },
            }, '还清逾期') : null)));
        // 借款入口：每类工具一个金额输入与借款按钮
        const kindsRow = h('div', { style: { marginTop: '6px', display: 'grid', gap: '5px' } });
        const defRoom = Math.max(0, cr.room || 0);
        for (const k of F.privateKinds()) {
          const q = F.quote(g, ent, k.id);
          if (!q || !q.ok) continue;
          const defAmt = Math.max(500, Math.round(Math.min(defRoom, defRoom * (k.id === 'working' ? 0.15 : 0.25))));
          const inp = h('input', { type: 'number', min: '500', step: '500', value: String(defAmt), 'aria-label': c.name + ' ' + k.name + ' 借款金额', style: { width: '96px', padding: '2px 6px', fontSize: '11.5px' } });
          kindsRow.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: 'tiny', style: { minWidth: '150px' } },
              h('b', null, k.name), ' · 年利率 ' + (q.rate * 100).toFixed(2) + '% · ' + q.termMonths + ' 个月' + (q.graceMonths ? '（宽限 ' + q.graceMonths + ' 月）' : '')),
            h('div', { class: 'row', style: { gap: '4px' } }, inp,
              h('button', { class: 'btn xs' + (defRoom >= 500 ? ' primary' : ' ghost'), disabled: defRoom < 500 ? true : null, onclick: function () {
                const amt = Math.round(Number(inp.value) || 0);
                const r = F.borrow(g, ent, k.id, amt, { name: k.name });
                if (!r || !r.ok) return self.toast((r && r.why) || '借款失败', 'bad');
                act('【' + c.name + '】获批' + k.name + ' ' + U.fmtMoney(r.amount) + ' · 年利率 ' + (r.loan.rate * 100).toFixed(2) + '% · 期限 ' + r.loan.termMonths + ' 个月');
              } }, '借入'))));
        }
        card.appendChild(kindsRow);
        // 贷款台账
        const loans = F.list(g, ent).filter(function (x) { return !x.done; });
        if (!loans.length) card.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '5px' } }, '当前没有未到期贷款。'));
        for (const l of loans) {
          const lr = l.raw;
          const cash = Math.max(0, (c.fin && c.fin.cash) || 0);
          const canPay = Math.min(l.remaining, cash);
          const lbox = h('div', { class: 'debt-card', style: { marginTop: '6px' } },
            h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
              h('b', null, l.name + ' ' + l.id + ' · 余 ' + U.fmtMoney(l.remaining)),
              h('span', { class: 'tag' }, l.rate ? (l.rate * 100).toFixed(2) + '% · ' + l.term + ' 个月' + ' · 已还 ' + l.paid + ' / ' + l.term + ' 期' : '—')),
            h('div', { class: 'tiny muted' }, '本金 ' + U.fmtMoney(l.principal) + ' · 下月应还约 ' + U.fmtMoney(l.monthly) + (l.grace ? '（前 ' + l.grace + ' 月只付息）' : '') + ' · 开始于 ' + (lr.startedYm ? (Math.floor(lr.startedYm / 12) + '年' + (lr.startedYm % 12 + 1) + '月') : '—')),
            h('div', { class: 'row', style: { gap: '5px', marginTop: '5px', flexWrap: 'wrap' } },
              h('button', { class: 'btn xs ghost', disabled: canPay < 1 ? true : null, onclick: function () {
                const r = F.repay(g, ent, l.id, canPay);
                if (!r || !r.ok) return self.toast((r && r.why) || '还款失败', 'bad');
                act('【' + c.name + '】已偿还 ' + l.id + ' ' + U.fmtMoney(r.paid) + '（剩余 ' + U.fmtMoney(l.raw.remaining) + '）');
              } }, '偿还 ' + U.fmtMoney(canPay)),
              h('button', { class: 'btn xs ghost', disabled: cash < l.remaining ? true : null, onclick: function () {
                const r = F.repay(g, ent, l.id, l.remaining);
                if (!r || !r.ok) return self.toast((r && r.why) || '还款失败', 'bad');
                act('【' + c.name + '】已还清 ' + l.id + '（' + U.fmtMoney(r.paid) + '）');
              } }, '全部还清'),
              h('button', { class: 'btn xs ghost', onclick: function () {
                const r = F.refinance(g, ent, l.id, {});
                if (!r || !r.ok) return self.toast((r && r.why) || '展期失败', 'bad');
                act('【' + c.name + '】' + l.id + ' 已展期置换，年利率 ' + (r.rate * 100).toFixed(2) + '%（手续费 ' + U.fmtMoney(r.fee) + '）');
              } }, '展期置换')));
          card.appendChild(lbox);
        }
        privWrap.appendChild(card);
      }
    }
    body.appendChild(privWrap);

    // ---------- 全网未来 10 年偿债预测 ----------
    if (!free || pvList.length) {
      const rows = F.forecast(g, 'gov', 10);
      for (const c of pvList) {
        const rc = F.forecast(g, 'co:' + c.id, 10);
        for (let i = 0; i < rows.length; i++) { rows[i].interest += rc[i].interest; rows[i].principal += rc[i].principal; }
      }
      let any = false;
      for (const r of rows) if (r.interest + r.principal > 1e-7) any = true;
      const fcCard = h('div', { class: 'tk-card', style: { marginTop: '8px' } });
      fcCard.appendChild(h('div', { class: 'row between' }, h('b', null, '全网未来 10 年偿债预测'), h('span', { class: 'tiny muted' }, '公营债券 + 私铁贷款 · 计划内本息')));
      if (any) {
        const t = h('table', { class: 'tbl', style: { marginTop: '6px' } }, h('tr', null, h('th', null, '年份'), h('th', null, '利息'), h('th', null, '本金'), h('th', null, '合计')));
        for (const r of rows) {
          const s = r.interest + r.principal;
          if (s <= 1e-7) continue;
          t.appendChild(h('tr', null, h('td', null, r.y + (r.y === g.clock.y ? '（余）' : '')), h('td', null, U.fmtMoney(r.interest)), h('td', null, U.fmtMoney(r.principal)), h('td', null, U.fmtMoney(s))));
        }
        fcCard.appendChild(h('div', { class: 'tbl-wrap' }, t));
      } else fcCard.appendChild(h('div', { class: 'note' }, '未来 10 年没有计划内到期债务。'));
      body.appendChild(fcCard);
    }
  };

  CM.CompaniesUI = UI;
})(window.CM);
