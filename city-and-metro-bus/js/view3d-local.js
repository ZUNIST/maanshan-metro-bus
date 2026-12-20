'use strict';
// 三维地图视图：用 Three.js（WebGL）绘制真实立体城市，替代原来的 2.5D Canvas 建筑层。
// 投影矩阵与本地 Renderer.P 完全一致，所以车站/线路/标注仍由上层 2D 画布绘制，点击、建站与工具逻辑不变。
// WebGL 2 不可用时自动退回 2D 俯视，不影响存档与玩法。
(function (CM) {
  const V = CM.View3DLocal = {};
  let THREE = null, R = null, cv = null, renderer = null, scene = null, camera = null;
  let key = '', failed = false;
  const MAX_BUILDINGS = 8000;

  function makeCanvas() {
    if (document.getElementById('map3d')) return document.getElementById('map3d');
    const el = document.createElement('canvas');
    el.id = 'map3d';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:none;z-index:1;pointer-events:none';
    const map = document.getElementById('map');
    if (map && map.parentNode) map.parentNode.insertBefore(el, map);
    else document.body.insertBefore(el, document.body.firstChild);
    return el;
  }

  V.init = function (r) {
    R = r;
    if (renderer || failed) return !failed;
    THREE = window.THREE;
    if (!THREE) { failed = true; return false; }
    try {
      cv = makeCanvas();
      renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = false;
      scene = new THREE.Scene();
      camera = new THREE.Camera();
      scene.add(new THREE.HemisphereLight(0xffffff, 0xaab6c6, 1.05));
      const sun = new THREE.DirectionalLight(0xffffff, 1.15);
      sun.position.set(-0.5, 1, -0.4);
      scene.add(sun);
      return true;
    } catch (e) { console.warn('3D 视图不可用，已退回 2D：', e); failed = true; return false; }
  };

  V.usable = function () { return !failed && !!renderer; };
  V.active = function () {
    if (!R || failed || !renderer) return false;
    if (CM.Settings && CM.Settings.get('mapView') !== '3d') return false;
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
    });
    scene.remove(g);
  }

  function sceneKey(g, R) {
    const C = g.compiled || {};
    return [g.mapId, g.city.version, g.city.terrainVer, R.themeName, R.styleEpoch, g.netVersion, C.routes && C.routes.length, C.stations && C.stations.length].join('|');
  }

  function groundTexture(g, R) {
    const W = g.city.W, H = g.city.H, size = 512;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d');
    const gnd = (R.th && R.th.ground) || CM.CFG.THEMES.light.ground;
    const LU = CM.LU || { WATER: 7, PARK: 5, HILL: 8, AIRPORT: 9, RURAL: 0, RES: 1, COM: 2, IND: 3, MIX: 4, INST: 6 };
    ctx.fillStyle = gnd.land || '#edf2f6'; ctx.fillRect(0, 0, size, size);
    const sx = size / W, sy = size / H;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c0 = j * W + i, L = g.city.lu[c0];
      let col = gnd.land;
      if (L === LU.WATER) col = gnd.water;
      else if (L === LU.PARK) col = gnd.park;
      else if (L === LU.HILL) col = (gnd.hill || [])[0];
      else if (L === LU.AIRPORT) col = gnd.airport;
      else if (g.city.street && g.city.street[c0]) col = (gnd.urban && gnd.urban[L === LU.RURAL ? 0 : 1]) || gnd.land;
      else if (L === LU.RURAL) col = (gnd.farm || [])[0];
      else col = (gnd.urban && gnd.urban[L]) || gnd.land;
      if (!col) continue;
      ctx.fillStyle = typeof col === 'string' ? col : ('rgb(' + (col[0] || col[0 * 3 + 0]) + ',' + (col[1] || 0) + ',' + (col[2] || 0) + ')');
      ctx.fillRect(i * sx, j * sy, sx + 0.7, sy + 0.7);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace || undefined;
    tex.anisotropy = 4;
    return tex;
  }

  function rebuild(g, R) {
    const grp = new THREE.Group();
    const W = g.city.W, H = g.city.H, D = CM.DATA;
    // 地面
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: groundTexture(g, R) }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(W / 2, -0.6, H / 2);
    grp.add(plane);
    // 建筑体块：按城市高度格生成立体盒，颜色按用地与主题
    const cells = [];
    for (let c = 0; c < g.city.N && cells.length < MAX_BUILDINGS; c++) {
      const h = g.city.bh[c]; if (!h || h < 4) continue;
      const L = g.city.lu[c];
      if (L === 7 || L === 8) continue;
      cells.push([c % W, (c / W) | 0, h, L]);
    }
    if (cells.length) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      cells.sort(function (a, b) { return b[2] - a[2]; });
      for (let i = 0; i < Math.min(900, cells.length); i++) {
        const q = cells[i], h = q[2];
        const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xdd4433 }));
        m.position.set(q[0] + 0.5, h / 2, q[1] + 0.5);
        m.scale.set(0.82, h, 0.82);
        grp.add(m);
      }
    }
    // 地标：立体盒体（车站、机场、塔楼等）
    (D.landmarks || []).forEach(function (lm, k) {
      if (!g.city.landmarkOn || !g.city.landmarkOn[k]) return;
      const w = Math.max(0.6, (lm.w || 80) / CM.CFG.CELL_M), d = Math.max(0.6, (lm.d || 80) / CM.CFG.CELL_M), h = Math.max(8, lm.h || 20);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: lm.kind === 'rail' ? 0x7f93ab : 0xb9c6d6 }));
      m.position.set(lm.x, h / 2, lm.y);
      grp.add(m);
    });
    // 线路：按编译后折线抬到各自标高，铺在立体城市中
    const C = g.compiled;
    if (C && C.routes) {
      C.routes.forEach(function (rt) {
        const pts = rt.pts || [], hs = rt.hs || [];
        if (pts.length < 4) return;
        const arr = [];
        for (let i = 0; i < pts.length; i += 2) {
          const x = pts[i], y = pts[i + 1], hgt = hs[i >> 1] || 0;
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(hgt)) continue;
          arr.push(new THREE.Vector3(x, hgt + 1.5, y));
        }
        if (arr.length < 2) return;
        const geo = new THREE.BufferGeometry().setFromPoints(arr);
        const mat = new THREE.LineBasicMaterial({ color: rt.color || '#3b82f6', linewidth: 2 });
        const line = new THREE.Line(geo, mat);
        grp.add(line);
      });
      (C.stations || []).forEach(function (s) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        m.position.set(s.x, 2.2, s.y); grp.add(m);
      });
    }
    // 投影矩阵把深度压平（与 2D 叠层严格对齐），关闭深度测试并按地面→建筑→线路→站点顺序绘制。
    grp.traverse(function (o) {
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) { m.depthTest = false; m.depthWrite = false; });
    });
    grp.children.forEach(function (o, i) { o.renderOrder = i; o.frustumCulled = false; });
    lastStats = { cells: cells.length, landmarks: (D.landmarks || []).length, routes: C && C.routes ? C.routes.length : 0 };
    scene.add(grp);
    return grp;
  }

  let group = null, lastKey = '', lastStats = {};
  V.frame = function () {
    const mapCanvas = document.getElementById('map');
    if (!V.active() || !R || !R.game) { if (cv) cv.style.display = 'none'; if (mapCanvas) mapCanvas.style.opacity = ''; return; }
    const g = R.game;
    cv.style.display = 'block';
    if (mapCanvas) mapCanvas.style.opacity = '0';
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
    scene.background = new THREE.Color((R.th && (R.th.bg ? '#' + R.th.bg.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('') : '#eef3f8')) || '#eef3f8');
    try { renderer.render(scene, camera); }
    catch (e) { failed = true; cv.style.display = 'none'; console.warn('3D 渲染失败，退回 2D：', e); }
  };

  V.debug = function () { return { usable: V.usable(), scene: !!(scene && group), children: group ? group.children.length : 0, key: lastKey, stats: lastStats, render: renderer ? { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, lines: renderer.info.render.lines } : null, cam: camera ? camera.projectionMatrix.elements.slice(0, 8) : null, cv: cv ? [cv.width, cv.height] : null }; };

  V.setView = function (mode) {
    if (mode === '3d' && !V.init(R)) { if (CM.Settings) CM.Settings.set('mapView', '2d'); return false; }
    if (CM.Settings) CM.Settings.set('mapView', mode === '3d' ? '3d' : '2d');
    return true;
  };
})(window.CM);

// 接入渲染循环：先让 2D 画布完成线路/标注/工具绘制，再提交 WebGL 立体场景（两画布投影一致）。
(function () {
  const old = CM.Renderer.prototype.render;
  CM.Renderer.prototype.render = function (dt, ui) {
    if (!CM.View3DLocal.usable()) CM.View3DLocal.init(this);
    old.call(this, dt, ui);
    CM.View3DLocal.frame();
  };
})();
