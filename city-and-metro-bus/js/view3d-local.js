'use strict';
// 三维地图视图：用 Three.js（WebGL）绘制立体城市（地面、建筑、地标），
// 2D 画布保持在上层，只叠加线路、车站、列车、车辆与全部标注/工具（见 render.js 的 overlayOnly）。
// 投影矩阵与本地 Renderer.P 完全一致，所以两套画面对齐；点击、建站与工具逻辑不变。
// WebGL 2 不可用时自动退回 2.5D/2D，不影响存档与玩法。
(function (CM) {
  const V = CM.View3DLocal = {};
  const MAX_INST = 120000;       // 建筑实例上限（超出时保留最高的；坡屋顶另占一份实例）
  const GROUND_PX = 4;           // 兜底地面贴图：每格像素
  let THREE = null, R = null, cv = null, renderer = null, scene = null, camera = null;
  let failed = false, group = null, lastKey = '', lastStats = {};

  function makeCanvas() {
    let el = document.getElementById('map3d');
    if (el) return el;
    el = document.createElement('canvas');
    el.id = 'map3d';
    el.setAttribute('aria-hidden', 'true');
    // z-index 0 且在 #map 之前插入：#map 保持在上层，用来画线路/车站/标注（透明叠加）
    el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:none;z-index:0;pointer-events:none';
    const map = document.getElementById('map');
    if (map && map.parentNode) map.parentNode.insertBefore(el, map);
    else document.body.insertBefore(el, document.body.firstChild);
    return el;
  }

  // 当前地图是否可用 3D：需要城市栅格（用地/建筑高度）。双城地图只覆盖主图，退回 2.5D/2D。
  V.supported = function (g) {
    if (!g || !g.city || !g.city.bh || !g.city.lu) return false;
    if (CM.Twin && CM.Twin.on && CM.Twin.on(g)) return false;
    return true;
  };

  V.init = function (r) {
    if (r) R = r;
    if (renderer || failed) return !failed;
    THREE = window.THREE;
    if (!THREE) { failed = true; return false; }
    try {
      cv = makeCanvas();
      renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = false;
      if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
      scene = new THREE.Scene();
      camera = new THREE.Camera();
      scene.add(new THREE.HemisphereLight(0xffffff, 0xd2dbe6, 1.92));
      const sun = new THREE.DirectionalLight(0xffffff, 1.3);
      sun.position.set(0.55, 1.0, 0.35);
      scene.add(sun);
      return true;
    } catch (e) { console.warn('3D 视图不可用，已退回 2.5D/2D：', e); failed = true; return false; }
  };

  V.usable = function () { return !failed && !!renderer; };
  V.active = function () {
    if (!R || failed || !renderer) return false;
    if (CM.Settings && CM.Settings.get('mapView') !== '3d') return false;
    const g = R.game;
    if (!g || g.preview) return false;                 // 主菜单背景与预览不走 3D
    if (!V.supported(g)) return false;
    return !!(R.cam && R.cam.t > 0.5);
  };

  function disposeGroup(g) {
    if (!g) return;
    g.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const list = Array.isArray(o.material) ? o.material : [o.material];
        list.forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); });
      }
      if (o.isInstancedMesh && o.dispose) o.dispose();
    });
    scene.remove(g);
  }

  function sceneKey(g, R) {
    return [g.mapId, g.city.W, g.city.H, g.city.version, g.city.terrainVer || 0, R.themeName, R.styleEpoch,
      R.styleYear || 0, R.overview ? 1 : 0, R.overviewAt || 0].join('|');
  }

  function rgbCss(a) { return 'rgb(' + a[0] + ',' + a[1] + ',' + a[2] + ')'; }
  function toColor(v) {
    const c = new THREE.Color();
    if (typeof v === 'string') c.setStyle(v);
    else if (Array.isArray(v)) c.setStyle(rgbCss(v));
    else c.setStyle('#cccccc');
    return c;
  }

  // 地表贴图：优先用地面线程生成的总览位图（4 px/格，含道路、水系、绿地），
  // 还没生成时用城市用地栅格按主题配色铺一张兜底图。
  function groundTexture(g, R, W, H) {
    let src = null;
    if (R.overview && (R.overview.width >= 8 || R.overview.videoWidth)) src = R.overview;
    if (!src) {
      const c = document.createElement('canvas');
      c.width = W * GROUND_PX; c.height = H * GROUND_PX;
      const ctx = c.getContext('2d');
      const gnd = (R.th && R.th.ground) || {}, LU = CM.LU || { WATER: 7, PARK: 5, HILL: 8, AIRPORT: 9, RURAL: 0 };
      ctx.fillStyle = gnd.land || '#edf2f6'; ctx.fillRect(0, 0, c.width, c.height);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const c0 = j * W + i, L = g.city.lu[c0];
        let col = null;
        if (L === LU.WATER) col = gnd.water;
        else if (L === LU.PARK) col = gnd.park;
        else if (L === LU.HILL) col = (gnd.hill && gnd.hill[i % gnd.hill.length]) || gnd.land;
        else if (L === LU.AIRPORT) col = gnd.airport;
        else if (g.city.street && g.city.street[c0]) col = (gnd.urban && (gnd.urban[L] || gnd.urban[1] || gnd.urban[0])) || gnd.land;
        else if (L === LU.RURAL) col = (gnd.farm && gnd.farm[(i + j) % gnd.farm.length]) || gnd.land;
        if (!col) continue;
        ctx.fillStyle = col; ctx.fillRect(i * GROUND_PX, j * GROUND_PX, GROUND_PX + 0.5, GROUND_PX + 0.5);
      }
      src = c;
    }
    const tex = new THREE.CanvasTexture(src);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  function rebuild(g, R) {
    const grp = new THREE.Group();
    const W = g.city.W, H = g.city.H, city = g.city, th = R.th || {};
    const CELL_M = CM.CFG.CELL_M || 250, EX = 2.0 / CELL_M;      // 与 render.js 的 P 高度换算一致
    const D = CM.DATA || {};

    // ---- 地面 ----
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: groundTexture(g, R, W, H) }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(W / 2, 0, H / 2);
    plane.renderOrder = 0;
    grp.add(plane);

    // ---- 建筑与地标：用真实建筑占地（与 2.5D 同一套 cellBuildings 结果），一栋一实例 ----
    // 原来的做法是「一格一栋 0.86 格的方盒」：既没有街巷/院落间隙，又把每个格子的平均高度当整块楼，
    // 颜色还错用了地标的玻璃色板。现在逐格取 cellBuildings 的每栋楼占地与各自高度，颜色走风格色板；
    // 传统低层坡屋顶再叠一块屋面（与 2.5D pitchedRoof 同口径），颜色才和平面图对得上。
    const LU = CM.LU || { WATER: 7, HILL: 8, PARK: 5, AIRPORT: 9, LANDMARK: 10 };
    const items = [];
    let bldN = 0, lmN = 0;
    for (let c = 0; c < city.N; c++) {
      const h0 = city.bh[c]; if (!(h0 > 1)) continue;
      const L = city.lu[c];
      if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
      const arr = R.cellBuildings(c);
      if (!arr || !arr.length) continue;
      const i = c % W, j = (c / W) | 0;
      for (let k = 0; k < arr.length; k++) {
        const b = arr[k], fw = b[2] - b[0], fd = b[3] - b[1];
        if (!(fw > 0) || !(fd > 0) || !(b[4] > 0)) continue;
        const look = R.bld3dColors ? R.bld3dColors(c, k, b) : null;
        const h = Math.max(0.014, b[4] * EX);
        const side = look ? look.side : (R.bldTopColor ? R.bldTopColor(c, k, b) : [206, 212, 222]);
        const top = look ? look.top : side;
        const rh = look && look.pitched ? Math.min(h * 0.55, Math.min(fw, fd) * 0.5) : 0;
        items.push({
          x: i + (b[0] + b[2]) / 2, z: j + (b[1] + b[3]) / 2,
          w: fw, d: fd, h: h, side: side, top: top, rh: rh
        });
        bldN++;
      }
    }

    // ---- 地标：按占地与高度做体块（米 → 世界单位同 EX），排进同一深度序列 ----
    const lms = (D && D.landmarks) || [];
    const lmFill = (th.lm2d && th.lm2d.fill) || '#c9d6e6';
    const lmStroke = (th.lm2d && th.lm2d.stroke) || '#8ea4c0';
    for (let k = 0; k < lms.length; k++) {
      const lm = lms[k];
      if (lm.bridge) continue;
      if (city.landmarkOn && !city.landmarkOn[k]) continue;
      const tall = lm.kind === 'tvtower' || lm.kind === 'skyscraper' || lm.kind === 'lattice' || lm.real || lm.style === 'notredame';
      const w = Math.max(0.35, (lm.w || 80) / CELL_M), d = Math.max(0.35, (lm.d || 80) / CELL_M);
      const mh = lm.h || (lm.kind === 'pagoda' ? 70 : (lm.kind === 'church' ? 62 : 55));
      const h = Math.max(0.05, mh * EX * (tall ? 1.05 : 1.45) + 0.04);
      const cFill = toColor(lmFill), cStr = toColor(lmStroke); cFill.lerp(cStr, 0.35);
      items.push({ x: lm.x, z: lm.y, w: w, d: d, h: h, col: cFill });
      lmN++;
    }

    // 超出实例上限时保留最高的；之后按地面深度（屏幕纵向）从远到近排，配合无深度测试的画家算法
    if (items.length > MAX_INST) {
      items.sort(function (a, b) { return b.h - a.h; });
      items.length = MAX_INST;
    }
    // 拆成实例：楼体 + 坡屋面（同一 InstancedMesh 内相邻，屋面紧随本体之后绘制）
    const parts = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (it.side) {
        parts.push({ x: it.x, z: it.z, w: it.w, d: it.d, y0: 0, h: it.h, col: it.side });
        if (it.rh > 0) parts.push({ x: it.x, z: it.z, w: it.w, d: it.d, y0: it.h, h: it.rh, col: it.top });
      } else parts.push({ x: it.x, z: it.z, w: it.w, d: it.d, y0: 0, h: it.h, col: it.col });
    }
    parts.sort(function (a, b) { return (a.x + a.z) - (b.x + b.z); });
    if (parts.length) {
      const box = new THREE.BoxGeometry(1, 1, 1);
      box.translate(0, 0.5, 0);
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const mesh = new THREE.InstancedMesh(box, mat, parts.length);
      const M4 = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
      for (let k = 0; k < parts.length; k++) {
        const it = parts[k];
        pos.set(it.x, it.y0, it.z);
        scl.set(it.w, it.h, it.d);
        M4.compose(pos, q, scl);
        mesh.setMatrixAt(k, M4);
        const c0 = it.col;
        if (c0 && c0.isColor) col.copy(c0);
        else if (typeof c0 === 'string') col.setStyle(c0);
        else col.setStyle(rgbCss(c0));
        mesh.setColorAt(k, col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      grp.add(mesh);
    }

    // 叠加顺序：地面 → 建筑 → 地标（关闭深度测试，按 renderOrder 绘制，与 2D 叠加层严格对齐）
    grp.traverse(function (o) {
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) { m.depthTest = false; m.depthWrite = false; });
    });
    lastStats = { cells: bldN, buildings: bldN, landmarks: lmN, ground: R.overview ? 'overview' : 'grid', inst: parts.length };
    scene.add(grp);
    return grp;
  }

  V.frame = function () {
    if (!V.active() || !R || !R.game) { if (cv) cv.style.display = 'none'; return; }
    const g = R.game;
    cv.style.display = 'block';
    if (renderer.domElement.width !== R.cv.width || renderer.domElement.height !== R.cv.height) {
      renderer.setSize(R.cv.width, R.cv.height, false);
    }
    const k = sceneKey(g, R);
    if (k !== lastKey) { if (group) disposeGroup(group); group = rebuild(g, R); lastKey = k; }
    const M = R.M, z = R.z, w = R.w, h = R.h;
    camera.projectionMatrix.set(
      2 * M[0] * z / w, 0, 2 * M[1] * z / w, 2 * R.ox / w - 1,
      -2 * M[2] * z / h, 2 * R.hs / h, -2 * M[3] * z / h, 1 - 2 * R.oy / h,
      0, 0, 0, 0,
      0, 0, 0, 1
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const bg = R.th && R.th.bg;
    scene.background = new THREE.Color(typeof bg === 'string' ? bg : (Array.isArray(bg) ? rgbCss(bg) : '#eef3f8'));
    try {
      renderer.render(scene, camera);
    } catch (e) {
      failed = true; cv.style.display = 'none';
      console.warn('3D 渲染失败，退回 2.5D/2D：', e);
    }
  };

  V.debug = function () {
    return {
      usable: V.usable(), active: V.active(), scene: !!(scene && group),
      children: group ? group.children.length : 0, key: lastKey, stats: lastStats,
      render: renderer ? { calls: renderer.info.render.calls, tris: renderer.info.render.triangles } : null,
      cv: cv ? [cv.width, cv.height] : null, failed: failed
    };
  };

  V.setView = function (mode) {
    if (mode === '3d' && (!V.init(R) || (R && R.game && !V.supported(R.game)))) {
      if (CM.Settings) CM.Settings.set('mapView', '2d');
      return false;
    }
    if (CM.Settings) CM.Settings.set('mapView', mode === '3d' ? '3d' : '2d');
    return true;
  };
})(window.CM);

// 接入渲染循环：先让 2D 画布完成叠加层（线路/车站/车辆/标注/工具）绘制，再提交 WebGL 立体场景。
(function () {
  const old = CM.Renderer.prototype.render;
  CM.Renderer.prototype.render = function (dt, ui) {
    if (!CM.View3DLocal.usable()) CM.View3DLocal.init(this);
    this.overlayOnly = CM.View3DLocal.active();
    old.call(this, dt, ui);
    this.overlayOnly = false;
    CM.View3DLocal.frame();
  };
})();
