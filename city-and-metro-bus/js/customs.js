'use strict';
// 海关 / 跨境通关（GBA 等含港澳与内地多关区的地图）：把上游「城市连接·接驳口」的边检/通关逻辑迁移到单图多城模式：
//   · 香港、澳门与内地（含深圳）分属不同关境，跨关境换乘（香港/澳门公司 ↔ 内地公司）须额外附加口岸通关时间；
//   · 港铁（深圳）与深圳地铁同属内地关境，tier 0 / 无障碍换乘，不额外收通关时间；
//   · 口岸清单与关境配置来自 DATA.customs（data_gba.js），可含 open 年份供展示。
(function (CM) {
  const C = CM.Customs = {};
  const nrm = (name) => String(name || '').replace(/\s+/g, '').replace(/\(/g, '（').replace(/\)/g, '）');
  C.configured = function (g) { return !!(g && g.data && g.data.customs) || !!(CM.DATA && CM.DATA.customs); };
  C.cfgOf = function (g) { return (g && g.data && g.data.customs) || (g && g.customs) || (CM.DATA && CM.DATA.customs) || null; };
  // 公司 → 关区：支持通用 cfg.companyZones（供和州自治共和国等南北双口径地图使用），
  // 同时完整保留粤港澳大湾区原有 hk / mo / sz / mainland 判定规则。
  C.zoneOfCompany = function (g, coOrId) {
    let name = '', key = '';
    if (typeof coOrId === 'object' && coOrId) { name = coOrId.name || ''; key = coOrId.key || ''; }
    else if (g && g.companies) { const c = g.companies[coOrId | 0]; if (c) { name = c.name || ''; key = c.key || ''; } }
    const cfg = C.cfgOf(g);
    const nn = nrm(name);
    if (cfg && cfg.companyZones) {
      if (key && cfg.companyZones[key]) return cfg.companyZones[key];
      if (nn && cfg.companyZones[nn]) return cfg.companyZones[nn];
      for (const k in cfg.companyZones) {
        if (Object.prototype.hasOwnProperty.call(cfg.companyZones, k) && nrm(k) === nn) return cfg.companyZones[k];
      }
      if (cfg.defaultZone) return cfg.defaultZone;
    }
    if (key === 'hk_mtr' || /^香港铁路有限公司$/.test(nn) || /港铁$/.test(nn) && !/深圳/.test(nn)) return 'hk';
    if (key === 'mtr_sz' || /（深圳）|\(深圳\)|港铁深圳|港铁（深圳）|港铁轨道交通/.test(nn)) return 'sz';
    if (key === 'mo_lrt' || /澳门轻轨/.test(nn)) return 'mo';
    if (/香港铁路|MTRCorporation|MTR/.test(nn) && !/深圳/.test(nn)) return /澳门/.test(nn) ? 'mo' : 'hk';
    return 'mainland';
  };
  // 是否跨关境：港澳 ↔ 内地（含深圳关区）
  C.crosses = function (a, b) {
    if (!a || !b || a === b) return false;
    const off = (z) => z === 'hk' || z === 'mo';
    return off(a) !== off(b);
  };
  // 一次换乘的通关附加分钟数（0 表示同关区无障碍）
  C.extra = function (g, coA, coB) {
    const cfg = C.cfgOf(g); if (!cfg) return 0;
    if (!CM.Companies || !CM.Companies.enabled || !CM.Companies.enabled(g)) return 0;
    const a = C.zoneOfCompany(g, coA), b = C.zoneOfCompany(g, coB);
    if (!a || !b || a === b) return 0;
    if (cfg.pairMin) {
      const k1 = a + '-' + b, k2 = b + '-' + a;
      if (cfg.pairMin[k1] != null) return cfg.pairMin[k1];
      if (cfg.pairMin[k2] != null) return cfg.pairMin[k2];
    }
    return C.crosses(a, b) ? (cfg.clearanceMin != null ? cfg.clearanceMin : 25) : 0;
  };
  C.gates = function (g, year) {
    const cfg = C.cfgOf(g); if (!cfg || !Array.isArray(cfg.gates)) return [];
    const y = year != null ? year : (g && g.clock ? g.clock.y : 9999);
    return cfg.gates.filter(function (q) { return q.open == null || y >= q.open; });
  };
  C.pairExtra = function (g, lineA, lineB) {
    if (!lineA || !lineB || lineA === lineB) return 0;
    return C.extra(g, lineA.coId != null ? lineA.coId : (CM.Companies ? CM.Companies.lineCo(lineA) : 0), lineB.coId != null ? lineB.coId : (CM.Companies ? CM.Companies.lineCo(lineB) : 0));
  };
})(window.CM);
