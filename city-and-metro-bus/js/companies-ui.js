'use strict';
// 多公司面板：玩家总揽全局，把线网拆成若干家公司分别经营。
(function (CM) {
  const U = CM.U, R = CM.Companies;
  const UI = {};

  // 划转目标：支持公营子公司与私营公司（私营资产仍需通过收购按钮归公）
  function coTargets(g) {
    return (g.companies || []).slice();
  }

  // 分公司账本：按线路归属汇总客流、客运周转量与票款。
  // 票款按「实际乘坐里程」清分（CM.Clearing）：乘客在哪家线路上坐了多少公里，钱就按那个比例切。
  // 这取代了旧版「按上车人次摊」——那种算法让接驳短线躺着赚钱、替人承运长距离的线路一分不拿。
  // 清分数据不可用时（仿真未就绪、无乘车边）退回按上车人次摊，保证面板不会空着。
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
        const L = rt.line, co = R.lineCo(L); if (!out[co] || (L && L.rail)) return;   // 国铁不属于任何运营公司
        if (boards) out[co].boards += boards[i] || 0;
        const km = (rt.lenM || 0) / 1000; out[co].len += km; lenTotal += km;
      });
    }
    // 客运周转量（人·公里）：清分的依据
    const cl = CM.Clearing ? CM.Clearing.pkm(g) : null;
    if (cl && cl.total > 0) for (const k in cl.by) if (out[k]) { out[k].pkm = cl.by[k]; }
    // 优先用完整的公司损益表（票款 + 车站商业 + 补贴 − 车站/商业/车厢成本）
    const pnl = CM.Clearing && CM.Clearing.pnl ? CM.Clearing.pnl(g) : null;
    if (pnl) {
      for (const k in out) {
        const p = pnl[k];
        if (!p) { out[k].income = 0; out[k].outcome = 0; out[k].net = 0; continue; }
        out[k].fare = p.fare;
        out[k].commerce = p.commerce;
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
      if (typeof g.refreshOperations === 'function') g.refreshOperations();   // 重新编译并重算客流，跨公司惩罚立即生效
      rerender(); if (msg) self.toast(msg, 'good');
    };

    body.appendChild(h('div', { class: 'pp-head' },
      h('div', null, h('b', null, '多公司运营'), h('div', { class: 'tiny muted' }, '你把线网拆给几家公司分别经营，全部由你决策。跨公司换乘会有壁垒，公司越多、换乘越不便。')),
      h('span', { class: 'pv-chip pv-c-central' }, g.companies.length + ' 家')));

    // 政府与社会资本合作：财承上限、待批项目与特许经营合同（v3.88）
    if (CM.PPP) CM.PPP.render(self, body);

    // 公司对换乘协议矩阵（v3.90）：每对公司逐对设定四档协议，替代旧版全局单档壁垒
    const ruleBox = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
    ruleBox.appendChild(h('div', { class: 'row between' }, h('b', null, '公司对换乘协议'),
      h('span', { class: 'tiny muted' }, g.companies.length + ' 家 · ' + (g.companies.length * (g.companies.length - 1) / 2) + ' 对关系')));

    if (g.companies.length < 2) {
      ruleBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
        '只有一家公司时不设边界。添加第二家公司后，就能逐对设定它们之间怎么换乘。'));
    } else {
      // 全局默认档：新增公司或未逐对设定的公司对沿用此档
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
      const many = cs.length > 3;
      const showPairs = !many || !!g.coRule._showPairs;
      const onlyMain = !!g.coRule._onlyMainPairs;
      if (many) {
        ruleBox.appendChild(h('div', { class: 'row', style: { marginTop: '8px', gap: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'btn xs', onclick: function () { g.coRule._showPairs = !g.coRule._showPairs; rerender(); } },
            showPairs ? '收起逐对协议' : ('展开逐对协议（共 ' + totalPairs + ' 对）')),
          showPairs ? h('button', { class: 'btn xs' + (onlyMain ? ' primary' : ''), onclick: function () { g.coRule._onlyMainPairs = !g.coRule._onlyMainPairs; rerender(); } },
            onlyMain ? '显示全部公司对' : '仅看城市地铁相关') : null));
      }
      if (showPairs) {
        const dot = function (c) {
          return h('span', { style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: c.color, marginRight: '5px' } });
        };
        for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
          const A = cs[i], B = cs[j];
          if (many && onlyMain && A.id !== 0 && B.id !== 0) continue;
          const cur = R.agreementLv(g, A.id, B.id);
          const rowEl = h('div', { style: { marginTop: '8px', paddingTop: '6px', borderTop: '1px solid rgba(128,128,128,.18)' } });
          rowEl.appendChild(h('div', { class: 'tiny', style: { marginBottom: '4px' } },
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
          rowEl.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '3px' } }, R.AGREEMENT[cur].desc));
          ruleBox.appendChild(rowEl);
        }
      }
    }
    ruleBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
      '壁垒越重，跨公司换乘越慢、乘客越倾向留在同一家网内——这是你手里的调控工具：直通让两网像一张网，不互通则逼乘客绕行。'));
    body.appendChild(ruleBox);

    // 清分规则：起步价归进站公司的比例。这是政府手里的第二个调控工具——
    // 调高补贴短线（进站服务由小公司承担），调低保护大网。
    const ruleOnly = function (msg) { g.touch(); self.markUnsaved(); rerender(); if (msg) self.toast(msg, 'good'); };
    const bw = (g.coRule && g.coRule.boardWeight != null) ? g.coRule.boardWeight : 0.3;
    const direct = CM.Clearing && CM.Clearing.direct ? CM.Clearing.direct(g) : null;
    const clearBox = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
    if (direct) {
      // v3.89：各公司分开计价，票款是各家自己收的，不再有全网分摊，所以这里不再提供清分比例
      clearBox.appendChild(h('div', { class: 'row between' }, h('b', null, '票款计价'),
        h('span', { class: 'tiny muted' }, '各公司分开计价')));
      clearBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
        '乘客在哪家线路上坐了多少公里，就按那家的票制付钱；跨公司出行要各付一次起步价。票款是各家自己收的，不做全网分摊。'));
      // 清分自查（v3.91）：各公司自收票款之和应与模型的票款总额一致，差的是枢纽接驳那一点
      const chk = CM.Clearing.check ? CM.Clearing.check(g) : null;
      if (chk && chk.fareRatio > 0) {
        const diff = Math.abs(1 - chk.fareRatio) * 100;
        clearBox.appendChild(h('div', { class: 'tiny', style: { marginTop: '4px', color: diff < 1 ? '#0f7f5c' : '#854f0b' } },
          '清分自查：各公司自收合计 ' + U.fmtMoney((chk.fareDirect || 0) / 10000 * 30.4) + '/月，与模型票款差 ' + diff.toFixed(1) + '%' +
          (diff < 1 ? '（对得上）' : '（检查是否有线路未归属）')));
      }
    } else {
      clearBox.appendChild(h('div', { class: 'row between' }, h('b', null, '票款清分'),
        h('span', { class: 'tiny muted' }, '起步价 ' + U.fmtPct(bw, 0) + ' 归进站')));
      const seg2 = h('div', { class: 'seg-ctl sm', style: { marginTop: '6px' } });
      [[0, '纯里程'], [0.3, '起步价三成'], [0.75, '起步价七成']].forEach(function (o) {
        seg2.appendChild(h('button', {
          class: Math.abs(bw - o[0]) < 0.01 ? 'on' : '',
          onclick: function () { g.coRule.boardWeight = o[0]; ruleOnly('清分规则改为「' + o[1] + '」'); },
        }, o[1]));
      });
      clearBox.appendChild(seg2);
      clearBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
        '多公司客流尚未重算完成，暂按里程与进站归属分摊；重算后会自动切换为各公司分开计价。'));
    }
    body.appendChild(clearBox);

    // 运营补贴力度：政府按月补上月运营缺口的一部分。补得越多私营公司越不会断粮，财政压力也越大。
    const sr = (g.coRule && g.coRule.subRate != null) ? g.coRule.subRate : CM.Economy.opsSubRate(g);
    const subBox = h('div', { class: 'tk-card', style: { margin: '8px 0' } });
    subBox.appendChild(h('div', { class: 'row between' }, h('b', null, '运营补贴力度'),
      h('span', { class: 'tiny muted' }, '补缺口的 ' + U.fmtPct(sr, 0))));
    const seg3 = h('div', { class: 'seg-ctl sm', style: { marginTop: '6px' } });
    [[0.5, '补一半'], [0.75, '补七成'], [1, '全额兜底']].forEach(function (o) {
      seg3.appendChild(h('button', {
        class: Math.abs(sr - o[0]) < 0.01 ? 'on' : '',
        onclick: function () {
          g.coRule.subRate = o[0];
          g.touch(); self.markUnsaved(); rerender();
          self.toast('运营补贴改为「' + o[1] + '」', 'good');
        },
      }, o[1]));
    });
    subBox.appendChild(seg3);
    subBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '6px' } },
      '公营线路出现运营缺口时的财政补贴力度（直营口径）。'));
    // 私营铁路专属补贴力度（公私分账：实际从政府账户支出并入私铁现金）
    if (CM.Private && CM.Private.enabled(g)) {
      const psr = CM.Economy && CM.Economy.privSubRate ? CM.Economy.privSubRate(g) : 0.35;
      subBox.appendChild(h('div', { class: 'row between', style: { marginTop: '8px', paddingTop: '6px', borderTop: '1px solid rgba(128,128,128,.16)' } },
        h('b', { class: 'tiny' }, '私营铁道运营补贴（公私分账实付）'),
        h('span', { class: 'tiny muted' }, '补缺口的 ' + U.fmtPct(psr, 0))));
      const segPriv = h('div', { class: 'seg-ctl sm', style: { marginTop: '6px' } });
      [[0, '不补贴 0%'], [0.35, '补三成五'], [0.7, '补七成']].forEach(function (o) {
        segPriv.appendChild(h('button', {
          class: Math.abs(psr - o[0]) < 0.01 ? 'on' : '',
          onclick: function () {
            g.coRule.privSubRate = o[0];
            g.touch(); self.markUnsaved(); rerender();
            self.toast('私铁运营补贴改为「' + o[1] + '」', 'good');
          },
        }, o[1]));
      });
      subBox.appendChild(segPriv);
      subBox.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
        '公私严格分账：私铁票款与运营费不进政府主账；此补贴按月从财政实付给私铁，降为 0% 可倒逼亏损私铁重组或等待折价收购。'));
    }
    body.appendChild(subBox);

    // 公司列表（按 公营主网 / 国铁与特许合作 / 商业私铁 分组）
    const led = UI.ledger(g);
    const styleCls = function (id) {
      return ({ trunk: 'pv-c-trunk', suburb: 'pv-c-suburb', tram: 'pv-c-tram', bus: 'pv-c-bus', feeder: 'pv-c-feeder' })[id] || 'pv-c-feeder';
    };
    const isStateRailCo = function (c) { return c && c.kind === 'state_rail'; };
    const isInvestCo = function (c) { return c && (c.kind === 'private' || c.kind === 'state_rail'); };
    const groups = [
      { title: '公营主网与既有铁路', list: g.companies.filter(function (c) { return !isInvestCo(c); }) },
      { title: '国铁与特许合作', list: g.companies.filter(isStateRailCo) },
      { title: '商业私铁', list: g.companies.filter(function (c) { return c && c.kind === 'private'; }) },
    ];
    groups.forEach(function (grp) {
      if (!grp.list.length) return;
      body.appendChild(h('h3', { style: { marginTop: '12px', marginBottom: '6px' } }, grp.title + '（' + grp.list.length + '）'));
      grp.list.forEach(function (c) {
        const card = h('div', { class: 'pv-org-card', style: { borderLeft: '4px solid ' + c.color } });
        const head = h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } });
        const nameIn = h('input', { type: 'text', value: c.name, maxlength: 16, 'aria-label': '公司名称', style: { width: '150px' } });
        nameIn.onchange = function () { R.rename(g, c.id, nameIn.value); changed(); };
        const colorIn = h('input', { type: 'color', value: c.color, 'aria-label': '公司颜色', style: { width: '30px', height: '26px', padding: 0, border: 'none', background: 'none' } });
        colorIn.onchange = function () { R.recolor(g, c.id, colorIn.value); changed(); };
        head.appendChild(h('div', { class: 'row', style: { gap: '6px' } }, nameIn, colorIn));
        const rightHead = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } });
        const eq = (CM.Companies && CM.Companies.ensureEquity) ? CM.Companies.ensureEquity(c) : (c.equity || { govPct: 0, l2Unlocked: false, l1Boost: 0 });
        const caps = (CM.Companies && CM.Companies.orgCaps) ? CM.Companies.orgCaps(g, c.id) : { canEdit: true, fullSub: false };
        if (c.kind === 'state_rail') {
          rightHead.appendChild(h('span', { class: 'pv-chip pv-c-trunk' }, caps.fullSub ? '国铁全资子公司' : '国铁 · ' + (caps.canEdit ? 'L2 已解锁' : 'L0/L1')));
        } else if (c.kind === 'private') {
          const st = CM.Private && CM.Private.styleOf ? CM.Private.styleOf(c) : { id: 'trunk', name: '私营' };
          rightHead.appendChild(h('span', { class: 'pv-chip ' + styleCls(st.id) }, caps.fullSub ? '私铁全资子公司' : ('私营 · ' + st.name)));
        } else if (c.kind === 'existing') {
          rightHead.appendChild(h('span', { class: 'pv-chip pv-c-central', title: '现实里已有的运营主体：开局即在线网上运营，可划转、可合并，不能撤销' }, '既有铁路'));
        } else {
          rightHead.appendChild(h('span', { class: 'pv-chip pv-c-central' }, c.id === 0 ? '公营主网' : '公营子公司'));
        }
        if (isInvestCo(c) && caps.canEdit && !(c.fin && c.fin.distress) && self.enterPrivPlan) {
          const isPl = CM.Private && CM.Private.planOrg && CM.Private.planOrg(g) && CM.Private.planOrg(g).id === c.id;
          rightHead.appendChild(h('button', {
            class: 'btn xs ' + (isPl ? '' : 'primary'),
            onclick: function () {
              if (isPl) self.exitPrivPlan && self.exitPrivPlan();
              else self.enterPrivPlan(c.id);
              rerender();
            },
          }, isPl ? '退出规划' : (c.kind === 'state_rail' && !caps.fullSub ? 'L2 改线/加站' : '规划线路')));
        }
        if (c.id !== 0 && g.companies.length > 1 && !isInvestCo(c) && c.kind !== 'existing') rightHead.appendChild(h('button', { class: 'btn xs ghost', onclick: function () {
          if (R.remove(g, c.id)) changed('公司已撤销，原线路划回第一家公司');
        } }, '撤销'));
        head.appendChild(rightHead);
        card.appendChild(head);

        const L = led[c.id] || { lines: 0, boards: 0 };
        card.appendChild(h('div', { class: 'tiny muted', style: { margin: '5px 0 2px' } },
          '线路 ' + L.lines + ' 条 · 里程 ' + (L.len || 0).toFixed(1) + ' km · 日上车 ' + Math.round(L.boards) + ' 人次' +
          (L.cleared ? ' · 周转量 ' + U.fmtNum((L.pkm || 0) / 10000, 1) + ' 万人公里' : '')));
        card.appendChild(h('div', { class: 'pv-kpi-grid' },
          h('div', { class: 'pv-kpi' }, h('small', null, '票款收入' + (L.cleared ? '（' + U.fmtPct(L.share || 0, 0) + '）' : '')), h('b', { style: { color: '#0f7f5c' } }, U.fmtMoney(L.fare || 0))),
          h('div', { class: 'pv-kpi' }, h('small', null, '商业 / 补贴收入' + (isInvestCo(c) ? '（分红计入）' : '')), h('b', { style: { color: '#185fa5' } }, U.fmtMoney((L.commerce || 0) + (L.sub || 0)))),
          h('div', { class: 'pv-kpi' }, h('small', null, '运营成本'), h('b', { style: { color: '#b42318' } }, U.fmtMoney(L.outcome || 0))),
          h('div', { class: 'pv-kpi' }, h('small', null, '月净收益' + (L.cover != null ? ' · 覆盖 ' + U.fmtPct(L.cover, 0) : '')), h('b', { style: { color: (L.net || 0) >= 0 ? '#0f7f5c' : '#b42318' } }, U.fmtMoney(L.net || 0)))));

        // 统一股权投资与国铁 L1/L2/L3 区块
        if (isInvestCo(c) && CM.Private && CM.Private.companyValue) {
          const valObj = CM.Private.companyValue(g, c.id);
          const val = (valObj && typeof valObj === 'object') ? (valObj.total || 0) : (valObj || 0);
          const pct = Math.max(0, Math.min(100, eq.govPct || 0));
          const cash = (c.fin && c.fin.cash) || 0;
          const distress = !!(c.fin && c.fin.distress);
          const eqBox = h('div', { class: 'pv-sub-card', style: { marginTop: '6px', padding: '8px', borderRadius: '8px', background: 'var(--bg-soft, rgba(15,23,42,.04))' } });
          eqBox.appendChild(h('div', { class: 'row between', style: { gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: 'tiny' }, h('b', null, '政府持股 ' + pct + '%'), ' · 估值 ' + U.fmtMoney(val) + '（不含补贴）· 账面现金 ' + U.fmtMoney(cash)),
            distress ? h('span', { class: 'pv-chip', style: { background: '#fee4e2', color: '#b42318' } }, '财务危机 · 0.55× 折价') : null));
          // 股权进度条
          const bar = h('div', { style: { position: 'relative', height: '8px', background: 'rgba(100,116,139,.2)', borderRadius: '99px', margin: '6px 0 4px' } },
            h('div', { style: { width: pct + '%', height: '100%', background: c.color || '#0f7f5c', borderRadius: '99px', transition: 'width .2s' } }),
            c.kind === 'state_rail' ? h('span', { title: '超过 25% 自动免除 L2 准入费', style: { position: 'absolute', left: '25%', top: '-2px', width: '2px', height: '12px', background: '#d97706' } }) : null,
            h('span', { title: '51% 控股', style: { position: 'absolute', left: '51%', top: '-2px', width: '2px', height: '12px', background: '#2563eb' } }));
          eqBox.appendChild(bar);
          eqBox.appendChild(h('div', { class: 'tiny muted', style: { marginBottom: '6px' } },
            (c.kind === 'state_rail' ? '25%↑ 免 L2 准入费 · ' : '') + '51% 控股 · 100% 完全控股（解除一切编辑限制）· 分红包含政策补贴'));

          // 股权购买按钮 + 增资入股勾选
          if (pct < 100 && CM.Private.investEquity) {
            self._capInc = self._capInc || {};
            const capCheck = h('input', {
              type: 'checkbox',
              checked: self._capInc[c.id] ? 'checked' : null,
              onchange: function () {
                self._capInc[c.id] = !!capCheck.checked;
                rerender();
              },
            });
            const capRow = h('label', { class: 'tiny row', style: { gap: '4px', marginBottom: '5px', cursor: 'pointer' } }, capCheck, '增资入股（资金注入公司现金；不勾则为受让老股）');
            eqBox.appendChild(capRow);
            const btnRow = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } });
            const mkBuy = function (label, deltaPct) {
              const inject = !!self._capInc[c.id] || distress;
              const q = CM.Private.equityQuote ? CM.Private.equityQuote(g, c.id, deltaPct, { injectCash: inject }) : null;
              const btn = h('button', {
                class: 'btn xs ' + (distress ? 'primary' : ''),
                onclick: function () {
                  const res = CM.Private.investEquity(g, c.id, deltaPct, { injectCash: inject });
                  if (!res || !res.ok) return self.toast((res && res.why) || '入股失败', 'bad');
                  changed('已增持 ' + res.deltaPct + '% 股权（持股 ' + res.govPct + '%），出资 ' + U.fmtMoney(res.cost) + (res.autoL2 ? ' · 已自动免除 L2 准入费' : ''));
                },
              }, label + (q && q.cost != null ? ' · ' + U.fmtMoney(q.cost) : ''));
              return btn;
            };
            if (distress) btnRow.appendChild(mkBuy('危机折价解困 +20%', Math.min(20, 100 - pct)));
            btnRow.appendChild(mkBuy('+10%', Math.min(10, 100 - pct)));
            if (pct + 25 <= 100) btnRow.appendChild(mkBuy('+25%', 25));
            if (c.kind === 'state_rail' && pct <= 25) btnRow.appendChild(mkBuy('至 26%（免L2）', 26 - pct));
            if (pct < 51) btnRow.appendChild(mkBuy('至 51%', 51 - pct));
            btnRow.appendChild(mkBuy('至 100%', 100 - pct));
            eqBox.appendChild(btnRow);
          }

          // 国铁 L1 / L2 控制
          if (c.kind === 'state_rail') {
            const l1Row = h('div', { class: 'row', style: { gap: '4px', marginTop: '6px', flexWrap: 'wrap', alignItems: 'center' } },
              h('span', { class: 'tiny muted' }, 'L1 公交化补贴：'));
            [[0, '不补贴'], [1, '中档 +2班'], [2, '高档 +4班']].forEach(function (opt) {
              l1Row.appendChild(h('button', {
                class: 'btn xs ' + ((eq.l1Boost || 0) === opt[0] ? 'primary' : 'ghost'),
                onclick: function () {
                  if (!CM.Private.setStateRailBoost) return;
                  const res = CM.Private.setStateRailBoost(g, c.id, opt[0]);
                  if (!res || !res.ok) return self.toast((res && res.why) || '调整失败', 'bad');
                  changed('已将【' + c.name + '】L1 公交化补贴调整为「' + opt[1] + '」');
                },
              }, opt[1]));
            });
            eqBox.appendChild(l1Row);
            if (!eq.l2Unlocked && pct < 100 && CM.Private.unlockStateRailL2) {
              const fee = CM.Private.l2UnlockFee ? CM.Private.l2UnlockFee(g, c.id) : 0;
              eqBox.appendChild(h('div', { class: 'row', style: { marginTop: '6px', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                h('button', {
                  class: 'btn xs primary',
                  onclick: function () {
                    const res = CM.Private.unlockStateRailL2(g, c.id);
                    if (!res || !res.ok) return self.toast((res && res.why) || '解锁失败', 'bad');
                    changed((res.free || res.auto || !res.fee) ? '持股超过 25%，已免费解锁【' + c.name + '】L2 改线/加站权限' : '已支付 ' + U.fmtMoney(res.fee) + ' 解锁【' + c.name + '】L2 改线/加站权限');
                  },
                }, pct > 25 ? '持股 >25% · 免费解锁 L2' : '解锁 L2 改造权限 · ' + U.fmtMoney(fee)),
                h('span', { class: 'tiny muted' }, '解锁后可加站、改线形与敷设，不可延长端点或新建线')));
            }
          }

          // 100% 全资子公司双轨操作
          if (pct >= 100 && CM.Private.absorbSubsidiary) {
            eqBox.appendChild(h('div', { class: 'row', style: { marginTop: '6px', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
              h('span', { class: 'tiny', style: { color: '#0f7f5c' } }, '已完全控股 · 可保留独立子公司运营，或随时合并入公营主网'),
              h('button', {
                class: 'btn xs primary',
                onclick: function () {
                  const res = CM.Private.absorbSubsidiary(g, c.id);
                  if (!res || !res.ok) return self.toast((res && res.why) || '合并失败', 'bad');
                  changed('已将【' + c.name + '】吸收合并入公营主网');
                },
              }, '吸收合并入公营主网')));
          }
          card.appendChild(eqBox);
        }

        // 线路列表
        const list = h('div', { class: 'co-lines', style: { marginTop: '6px' } });
        let any = false;
        for (const lid in g.net.lines) {
          const line = g.net.lines[lid]; if (!line || line.rail || R.lineCo(line) !== c.id) continue;
          any = true;
          const lSys = CM.Metro && CM.Metro.sysOf ? CM.Metro.sysOf(line) : 'metro';
          const sysTxt = lSys === 'bus' ? '公交' : (lSys === 'tram' ? '电车' : '地铁');
          const label = h('span', { class: 'tiny grow' },
            h('i', { style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: line.color || '#888', marginRight: '6px' } }),
            h('span', { class: 'pv-sys-tag' }, sysTxt),
            line.name);
          if (line.owner != null && CM.Private && CM.Private.isPrivate(g, line.owner)) {
            list.appendChild(h('div', { class: 'row between', style: { margin: '3px 0', gap: '4px', flexWrap: 'wrap' } }, label,
              h('div', { class: 'row', style: { gap: '4px' } },
                CM.Fleet && CM.Fleet.subsidizePrivateFleet ? h('button', { class: 'btn xs ghost', title: '由政府出资为该线路增配 1 列推荐编组列车以缓解拥挤', onclick: function () {
                  const r = CM.Fleet.subsidizePrivateFleet(g, lid);
                  if (!r.ok) return self.toast(r.why, 'bad');
                  changed('已补贴 ' + U.fmtMoney(r.cost) + ' 为「' + line.name + '」增配 1 列车');
                } }, '补贴增车') : null,
                h('span', { class: 'tiny muted' }, c.kind === 'state_rail' ? '国铁资产' : '股权公司资产'))));
            continue;
          }
          const assignSelect = function (lid, line, curVal) {
            const sel = h('select', { 'aria-label': '线路归属', onchange: function () {
              const targetId = +sel.value, target = R.get(g, targetId);
              const runAssign = function () {
                if (R.assign(g, lid, targetId)) {
                  changed('「' + line.name + '」已划转给' + (target ? target.name : '新公司') + '，从本月起生效');
                }
              };
              if (target && target.kind === 'private' && !(target.equity && target.equity.govPct >= 100) && self.confirm) {
                self.confirm(
                  '确认划转给私营公司',
                  '确定将公营线路「' + line.name + '」连同配属车辆划转给【' + target.name + '】经营吗？划转后日后修改该线需切入该司规划模式。',
                  '确认划转',
                  runAssign,
                  function () { sel.value = String(curVal); },
                  'train'
                );
                return;
              }
              runAssign();
            } });
            coTargets(g).forEach(function (t) {
              sel.appendChild(h('option', { value: t.id, selected: t.id === curVal ? 'selected' : null }, t.name + (t.kind === 'private' ? '（私营）' : (t.kind === 'state_rail' ? '（国铁）' : ''))));
            });
            return sel;
          };
          list.appendChild(h('div', { class: 'row between', style: { margin: '2px 0' } }, label, assignSelect(lid, line, c.id)));
        }
        if (!any) list.appendChild(h('div', { class: 'tiny muted' }, '暂无线路，用下面的下拉把线路划进来'));
        card.appendChild(list);
        body.appendChild(card);
      });
    });

    // 新公司
    const addIn = h('input', { type: 'text', placeholder: '新公司名称', maxlength: 16, 'aria-label': '新公司名称', style: { width: '150px' } });
    const maxCo = R.maxFor ? R.maxFor(g) : R.MAX;
    const full = g.companies.length >= maxCo;
    body.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } }, addIn,
      h('button', { class: 'btn sm' + (full ? ' ghost' : ''), disabled: full ? 'disabled' : null,
        onclick: function () {
          if (full) { self.toast('最多 ' + maxCo + ' 家公司', 'info'); return; }
          const id = R.add(g, addIn.value.trim());
          if (id < 0) { self.toast('最多 ' + maxCo + ' 家公司', 'info'); return; }
          changed('已新建公司，把线路划给它即可开始运营');
        } }, full ? '已达上限 ' + maxCo + ' 家' : '新建公司')));

    // 把线路划入某公司的快捷下拉（覆盖所有未在私营名下的公营线路，支持划转给公营或私营公司）
    body.appendChild(h('h3', null, '线路划转'));
    for (const lid in g.net.lines) {
      const line = g.net.lines[lid]; if (!line || line.rail) continue;
      if (line.owner != null && CM.Private && CM.Private.isPrivate(g, line.owner)) continue;   // 私营资产需通过收购归公
      const curCo = R.lineCo(line);
      const sel = h('select', { 'aria-label': '线路归属', onchange: function () {
        const targetId = +sel.value, target = R.get(g, targetId);
        const runAssign = function () {
          if (R.assign(g, lid, targetId)) {
            changed('「' + line.name + '」已划转给' + (target ? target.name : '新公司') + '，从本月起生效');
          }
        };
        if (target && target.kind === 'private' && self.confirm) {
          self.confirm(
            '确认划转给私营公司',
            '确定将公营线路「' + line.name + '」连同配属车辆划转给【' + target.name + '】经营吗？划转后日后修改该线需切入该私企规划模式，收归公营需按估值收购。',
            '确认划转',
            runAssign,
            function () { sel.value = String(curCo); },
            'train'
          );
          return;
        }
        runAssign();
      } });
      coTargets(g).forEach(function (t) {
        sel.appendChild(h('option', { value: t.id, selected: t.id === curCo ? 'selected' : null }, t.name + (t.kind === 'private' ? '（私营）' : '')));
      });
      body.appendChild(h('div', { class: 'row between', style: { margin: '3px 0' } },
        h('span', { class: 'tiny grow' }, line.name), sel));
    }
    body.appendChild(h('div', { class: 'tiny muted', style: { marginTop: '8px' } },
      '划转从当月起生效：历史账目留在原公司，本月起的票款与客流记入新公司。公营线路可划转给私营公司经营（连同车辆移交产权）；私营线路收归公营需通过上方收购按钮办理。撤销公司时其线路回到第一家公司。'));
  };

  CM.CompaniesUI = UI;
})(window.CM);
