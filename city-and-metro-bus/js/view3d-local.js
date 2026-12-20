'use strict';
// 三维地图视图（参考上游作者的 view3d.js 实现方式）：
// 透视相机 + 俯仰/旋转，WebGL 深度测试，按真实建筑占地生成带立面窗格的立体城市，
// 地面沿用 2D 总览位图；线路、车站、列车、站名与工具仍画在上层 2D 画布，
// 通过 R.p3 透视矩阵与三维场景严格对齐（见 render.js 的 P / unproject）。
// WebGL 2 不可用或切换双城地图时退回 2.5D/2D，存档与操作不变。
(function (CM) {
  const V = CM.View3DLocal = {};
  const U = CM.U || {};
  const FOV = 35;
  const MAX_BLD = 90000;                 // 一次生成的楼栋上限（超出保留最高的）
  const GROUND_PX = 4;
  let THREE = null, R = null, renderer = null, scene = null, camera = null;
  let cv = null, group = null, failed = false, lastKey = '', lastStats = {};
  let hemi = null, sun = null, gOver = null;
  const overlays = new Map();                  // 铺在三维地面上的分析图层（与作者的 v3.overlay 同口径）
  let uNight = { value: 0 };

  function makeCanvas() {
    let el = document.getElementById('map3d');
    if (el) return el;
    el = document.createElement('canvas');
    el.id = 'map3d'; el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:none;z-index:0;pointer-events:none';
    const map = document.getElementById('map');
    if (map && map.parentNode) map.parentNode.insertBefore(el, map);
    else document.body.insertBefore(el, document.body.firstChild);
    return el;
  }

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
      const gl = renderer.getContext();
      if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) {
        renderer.dispose(); renderer = null; cv.remove(); cv = null; failed = true; return false;
      }
      if (THREE.ColorManagement) THREE.ColorManagement.enabled = false;
      if (THREE.LinearSRGBColorSpace) renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      renderer.debug.checkShaderErrors = true;
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;   // 镜头不动时不重算阴影贴图
      scene = new THREE.Scene();
      gOver = new THREE.Group(); scene.add(gOver);
      camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2000);
      camera.rotation.order = 'YXZ';
      hemi = new THREE.HemisphereLight(0xffffff, 0xd7dfe8, 1.45);
      scene.add(hemi);
      sun = new THREE.DirectionalLight(0xffffff, 1.15);
      sun.position.set(0.62, 1, 0.3);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02;
      sun.target = new THREE.Object3D();
      scene.add(sun, sun.target);
      scene.fog = new THREE.Fog(0xeef3f8, 120, 480);
      return true;
    } catch (e) { console.warn('三维视图不可用，已退回 2.5D/2D：', e); failed = true; return false; }
  };

  V.usable = function () { return !failed && !!renderer; };
  V.active = function () {
    if (!R || !V.usable() || !R.game) return false;
    if (R.game.preview || !V.supported(R.game) || !(R.cam.t > 0.001)) { V._was3d = false; return false; }
    // 切回 2D 时保留透视直到过渡结束（t→0），避免 WebGL 画面瞬间消失造成跳变
    const on = CM.Settings && CM.Settings.get('mapView') === '3d' && R.cam.view === 1;
    if (on) V._was3d = true;
    return on || !!V._was3d;
  };
  V.setView = function (mode) {
    if (mode === '3d' && (!V.init(R) || (R && R.game && !V.supported(R.game)))) {
      if (CM.Settings) CM.Settings.set('mapView', '2d');
      return false;
    }
    if (CM.Settings) CM.Settings.set('mapView', mode === '3d' ? '3d' : '2d');
    return true;
  };

  // ---- 作者同款透视相机：t 为 2D→3D 过渡，t=0 正俯视、t=1 完整三维 ----
  V.setupCamera = function (R0, t) {
    const c = R0.cam, W = R0.w, H = R0.h;
    if (c.yaw == null) { c.yaw = c.tyaw = 0; c.pitch = c.tpitch = 52; }
    const pitch = (90 - (90 - c.pitch) * t) * Math.PI / 180;
    const yaw = (c.yaw - Math.round(c.yaw / (2 * Math.PI)) * 2 * Math.PI) * t;
    const fr = FOV * Math.PI / 180, d = H / (2 * c.zoom * Math.tan(fr / 2));
    V.dist = d;
    const asp = W / Math.max(1, H), near = Math.max(0.02, d * 0.04), far = d * 7 + 260;
    if (camera.aspect !== asp || Math.abs(camera.near - near) > near * 0.05 || Math.abs(camera.far - far) > far * 0.05) {
      camera.aspect = asp; camera.near = near; camera.far = far; camera.updateProjectionMatrix();
    }
    camera.position.set(c.cx + Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, c.cy + Math.cos(yaw) * Math.cos(pitch) * d);
    camera.rotation.set(-pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    // 阴影相机跟随视点，静止时不重画阴影贴图
    const shKey = c.cx.toFixed(2) + ':' + c.cy.toFixed(2) + ':' + d.toFixed(2);
    if (shKey !== V._shKey) {
      V._shKey = shKey;
      sun.target.position.set(c.cx, 0, c.cy);
      sun.position.set(c.cx + 0.55 * d, d * 1.05, c.cy + 0.35 * d);
      sun.target.updateMatrixWorld();
      const sc = sun.shadow.camera, ext = Math.max(12, d * 0.95);
      if (sc.left !== -ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix(); }
      renderer.shadowMap.needsUpdate = true;
    }
    const pv = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const pvi = pv.clone().invert();
    const a = pv.elements, b = pvi.elements;
    R0.p3 = new Float64Array(16); R0.p3i = new Float64Array(16);
    for (let i = 0; i < 16; i++) { R0.p3[i] = a[i]; R0.p3i[i] = b[i]; }
    R0.hw3 = W / 2; R0.hh3 = H / 2; R0.h3 = t;
    R0.M = [1, 0, 0, 1]; R0.det = 1; R0.z = c.zoom; R0.hs = c.zoom * t;
    R0.ox = W / 2 - c.cx * c.zoom; R0.oy = H / 2 - c.cy * c.zoom;
    R0.projKey = yaw.toFixed(4) + ':' + pitch.toFixed(4) + ':' + c.cx.toFixed(3) + ':' + c.cy.toFixed(3) + ':' + c.zoom.toFixed(3) + ':' + W + 'x' + H;
    const bg = R0.th && R0.th.bg || '#eef3f8';
    scene.background = toColor(typeof bg === 'string' ? bg : Array.isArray(bg) ? rgbCss(bg) : '#eef3f8');
    const fog = U.mixc ? U.mixc(R0.th && R0.th.fog || [238, 243, 248], R0.th && R0.th.bgUnder || [238, 243, 248], 0) : [238, 243, 248];
    scene.fog.color.setStyle(rgbCss(fog));
    scene.fog.near = d * (1.15 + 0.9 * (1 - Math.cos(pitch)));
    scene.fog.far = d * (3.2 + 4 * (1 - Math.cos(pitch)));
    uNight.value = R0.th && R0.th.night ? 1 : 0;
  };

  // 分析图层（热力/拥堵/规划/控规/景区/区域高亮）铺在三维地面上，与作者的 v3.overlay 同口径。
  // 位图的世界范围为 (x0,y0,w,h)；ver 变化时重新上传，本帧没登记的自动隐藏。
  V.overlay = function (id, cv, x0, y0, w, h, alpha, ver, order) {
    if (!V.usable() || !gOver || !cv || !(w > 0) || !(h > 0)) return;
    let o = overlays.get(id);
    if (!o) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 - (order || 0) });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 1 + (order || 0); mesh.visible = false;
      gOver.add(mesh);
      o = { mesh: mesh, cv: null, ver: null, tex: null }; overlays.set(id, o);
    }
    if (o.cv !== cv) {
      if (o.tex) o.tex.dispose();
      o.tex = new THREE.CanvasTexture(cv);
      o.tex.minFilter = THREE.LinearMipmapLinearFilter; o.tex.magFilter = THREE.LinearFilter;
      o.tex.generateMipmaps = true;
      if (renderer.capabilities) o.tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      o.mesh.material.map = o.tex; o.mesh.material.needsUpdate = true;
      o.cv = cv; o.ver = ver;
    } else if (o.ver !== ver) { o.tex.needsUpdate = true; o.ver = ver; }
    o.mesh.position.set(x0, 0.003 * (1 + (order || 0)), y0);
    o.mesh.scale.set(w, 1, h);
    o.mesh.material.opacity = alpha == null ? 1 : alpha;
    o.used = R ? R.frame : 0;
  };

  function rgbCss(a) { return 'rgb(' + (a[0] | 0) + ',' + (a[1] | 0) + ',' + (a[2] | 0) + ')'; }
  function toColor(v) { const c = new THREE.Color(); c.setStyle(v); return c; }
  function shade(a, k) { return [Math.min(255, a[0] * k) | 0, Math.min(255, a[1] * k) | 0, Math.min(255, a[2] * k) | 0]; }

  // 立面着色器（取自作者 view3d.js 的 FACADE）：按年代风格在墙面上画窗格，
  // 夜里随机亮灯；远处自动淡成均匀色调，不增加任何三角形。
  let facadeCalls = 0;
  function FACADE(sh) {
    facadeCalls++;
    sh.uniforms.uNight = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 fac;\nvarying vec3 vFac;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = fac;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', [
        '#include <common>', 'uniform float uNight;', 'varying vec3 vFac;',
        'float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float fBox(float x, float a, float b, float w) { return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); }'].join('\n'))
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'float fSt = floor(vFac.z + 0.01), fSeed = floor((vFac.z - fSt) * 256.0 + 0.5) / 256.0, fWin = 0.0, fDet = 0.0, fLitP = 0.0, fAvg = 0.0; vec2 fId = vec2(0.0);',
        'if (fSt > 0.5) {',
        '  vec2 cell = fSt > 3.5 && fSt < 4.5 ? vec2(8.0, 6.4) : fSt > 1.5 && fSt < 2.5 ? vec2(12.0, 5.6) : fSt > 4.5 ? vec2(10.0, 6.4) : vec2(11.0, 6.4);',
        '  vec2 g = vFac.xy / cell, f = fract(g), fw = max(fwidth(g), vec2(1e-4)); fId = floor(g);',
        '  fDet = 1.0 - smoothstep(0.25, 0.5, fSt > 1.5 && fSt < 2.5 ? fw.y : fSt > 2.5 && fSt < 3.5 ? fw.x : max(fw.x, fw.y));',
        '  if (fSt < 1.5) { fWin = fBox(f.x, 0.26, 0.74, fw.x) * fBox(f.y, 0.24, 0.76, fw.y); fAvg = 0.25; fLitP = 0.45; }',
        '  else if (fSt < 2.5) { fWin = fBox(f.y, 0.3, 0.74, fw.y) * fBox(f.x, 0.05, 1.2, fw.x); fAvg = 0.42; fLitP = 0.55; }',
        '  else if (fSt < 3.5) { fWin = fBox(f.x, 0.34, 0.66, fw.x) * fBox(f.y, 0.1, 1.2, fw.y); fAvg = 0.29; fLitP = 0.58; }',
        '  else if (fSt < 4.5) { fWin = fBox(f.x, 0.07, 1.2, fw.x) * fBox(f.y, 0.1, 1.2, fw.y); fAvg = 0.84; fLitP = 0.68; }',
        '  else { fWin = fBox(f.x, 0.3, 0.7, fw.x) * fBox(f.y, 0.14, 0.84, fw.y); fAvg = 0.25; fLitP = 0.34; }',
        '  float w = mix(fAvg, fWin, fDet);',
        '  if (fSt > 3.5 && fSt < 4.5) diffuseColor.rgb *= mix(vec3(1.02), uNight > 0.5 ? vec3(0.82, 0.86, 0.9) : vec3(0.94, 0.965, 0.985), w);',
        '  else diffuseColor.rgb *= mix(vec3(1.0), uNight > 0.5 ? vec3(0.5, 0.56, 0.68) : vec3(0.7, 0.77, 0.88), w * 0.8);',
        '  diffuseColor.rgb *= mix(0.9, 1.0, smoothstep(0.0, 6.0, vFac.y));',
        '}'].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        'if (fSt > 0.5 && uNight > 0.5) {',
        '  vec2 lg = floor(fId * 0.5); float on = step(fHash(lg + vec2(fSeed * 113.0, fSeed * 71.0)), fLitP) * fWin;',
        '  float cool = step(fSt > 3.5 && fSt < 4.5 ? 0.6 : 0.9, fHash(vec2(floor(fId.y * 0.3), fSeed * 37.0)));',
        '  vec3 wc = mix(vec3(1.0, 0.79, 0.52), vec3(0.84, 0.92, 1.0), cool) * (0.85 + 0.2 * fHash(lg + fSeed));',
        '  totalEmissiveRadiance += wc * on * fDet * 0.72 + vec3(0.9, 0.8, 0.64) * (1.0 - fDet) * fLitP * fAvg * 0.34;',
        '}'].join('\n'));
  }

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

  function sceneKey(g, R0) {
    return [g.mapId, g.city.W, g.city.H, g.city.version, g.city.terrainVer || 0, g.city.landmarkVer || 0,
      R0.themeName, R0.styleEpoch, R0.styleYear || 0, R0.overview ? 1 : 0, R0.overviewAt || 0,
      R0.th && R0.th.night ? 1 : 0].join('|');
  }

  function groundTexture(g, R0, W, H) {
    let src = null;
    if (R0.overview && (R0.overview.width >= 8 || R0.overview.videoWidth)) src = R0.overview;
    if (!src) {
      const c = document.createElement('canvas');
      c.width = W * GROUND_PX; c.height = H * GROUND_PX;
      const ctx = c.getContext('2d');
      const gnd = (R0.th && R0.th.ground) || {}, LU = CM.LU || { WATER: 7, PARK: 5, HILL: 8, AIRPORT: 9, RURAL: 0 };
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
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    if (renderer && renderer.capabilities) tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
  }

  // 建筑网格：一栋一楼体，四面墙按立面风格写入窗格坐标；坡顶再补两片屋面。
  function buildingMesh(g, R0, EX) {
    const pos = [], col = [], fac = [], idx = [];
    const city = g.city, W = city.W, CELL_M = CM.CFG.CELL_M || 250;
    let count = 0;
    const vtx = function (x, y, z, c, u, v, s) { pos.push(x, y, z); col.push(c[0] / 255, c[1] / 255, c[2] / 255); fac.push(u, v, s); };
    const quad = function (a, b, c, d, ca, cb, fs) {
      cb = cb || ca;
      const base = pos.length / 3;
      if (fs) {
        vtx(a[0], a[1], a[2], ca, fs[0], fs[2], fs[4]); vtx(b[0], b[1], b[2], ca, fs[1], fs[2], fs[4]);
        vtx(c[0], c[1], c[2], cb, fs[1], fs[3], fs[4]); vtx(d[0], d[1], d[2], cb, fs[0], fs[3], fs[4]);
      } else {
        vtx(a[0], a[1], a[2], ca, 0, 0, 0); vtx(b[0], b[1], b[2], ca, 0, 0, 0);
        vtx(c[0], c[1], c[2], cb, 0, 0, 0); vtx(d[0], d[1], d[2], cb, 0, 0, 0);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const outer = [];
    for (let c = 0; c < city.N && count < MAX_BLD; c++) {
      const h0 = city.bh[c]; if (!(h0 > 1)) continue;
      const L = city.lu[c], LU = CM.LU || { WATER: 7, HILL: 8, PARK: 5, AIRPORT: 9, LANDMARK: 10 };
      if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK) continue;
      outer.push(c);
    }
    // 高楼优先，避免实例上限时只留下远景低层
    if (outer.length > MAX_BLD) { outer.sort(function (a, b) { return city.bh[b] - city.bh[a]; }); outer.length = MAX_BLD; }
    for (let q = 0; q < outer.length; q++) {
      const c = outer[q], arr = R0.cellBuildings(c);
      if (!arr || !arr.length) continue;
      const i = c % W, j = (c / W) | 0;
      for (let k = 0; k < arr.length && count < MAX_BLD; k++) {
        const b = arr[k], fw = b[2] - b[0], fd = b[3] - b[1];
        if (!(fw > 0) || !(fd > 0) || !(b[4] > 0)) continue;
        const look = R0.bld3dColors ? R0.bld3dColors(c, k, b) : null;
        const rawSide = look ? look.side : (R0.bldTopColor ? R0.bldTopColor(c, k, b) : [206, 212, 222]);
        // 与 2.5D 的 isoBox 同口径：立面略提亮，窗格着色器会再乘一层明暗
        const side = shade(rawSide, 1.32);
        const top = look ? shade(look.top, 1.08) : shade(rawSide, 1.2);
        const h = b[4] * EX;
        const x0 = i + b[0], x1 = i + b[2], z0 = j + b[1], z1 = j + b[3];
        const st = look && look.style ? look.style : 1;
        const seed = (U.hash2 ? U.hash2(c, k, 4) : ((c * 73 + k * 151) % 100) / 100) * 0.98;
        const fs = st + seed / 256;
        const lo = shade(side, 0.9);
        const E4 = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
        for (let e = 0; e < 4; e++) {
          const a = E4[e], lenM = Math.hypot(a[2] - a[0], a[3] - a[1]) * CELL_M;
          quad([a[0], 0, a[1]], [a[2], 0, a[3]], [a[2], h, a[3]], [a[0], h, a[1]], lo, side,
            [0, lenM, b[4] * 0.32, b[4], fs]);
        }
        if (look && look.pitched) {
          const rh = Math.min(h * 0.55, Math.min(fw, fd) * 0.5);
          const rc = top, rl = shade(rc, 0.78), wc = shade(side, 0.95);
          if (fw >= fd) {
            const zm = (z0 + z1) / 2;
            quad([x0, h, z0], [x1, h, z0], [x1, h + rh, zm], [x0, h + rh, zm], rl, rc);
            quad([x1, h, z1], [x0, h, z1], [x0, h + rh, zm], [x1, h + rh, zm], rl, rc);
            // 山墙
            const base = pos.length / 3;
            vtx(x0, h, z0, wc, 0, 0, 0); vtx(x0, h, z1, wc, 0, 0, 0); vtx(x0, h + rh, zm, wc, 0, 0, 0);
            vtx(x1, h, z1, wc, 0, 0, 0); vtx(x1, h, z0, wc, 0, 0, 0); vtx(x1, h + rh, zm, wc, 0, 0, 0);
            idx.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
          } else {
            const xm = (x0 + x1) / 2;
            quad([x0, h, z0], [x0, h, z1], [xm, h + rh, z1], [xm, h + rh, z0], rl, rc);
            quad([x1, h, z1], [x1, h, z0], [xm, h + rh, z0], [xm, h + rh, z1], rl, rc);
            const base2 = pos.length / 3;
            vtx(x0, h, z0, wc, 0, 0, 0); vtx(x1, h, z0, wc, 0, 0, 0); vtx(xm, h + rh, z0, wc, 0, 0, 0);
            vtx(x1, h, z1, wc, 0, 0, 0); vtx(x0, h, z1, wc, 0, 0, 0); vtx(xm, h + rh, z1, wc, 0, 0, 0);
            idx.push(base2, base2 + 1, base2 + 2, base2 + 3, base2 + 4, base2 + 5);
          }
        } else quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], shade(top, 1.03));
        count++;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    geo.setAttribute('fac', new THREE.BufferAttribute(new Float32Array(fac), 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
    mat.onBeforeCompile = FACADE;
    mat.customProgramCacheKey = function () { return 'cm-facade-local-1'; };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    return { mesh: mesh, count: count };
  }

  // 树木：与 2.5D 的 isoTrees 同一批格子与随机位置，立体化为树干 + 圆冠
  function treeGroup(g, R0) {
    const grp = new THREE.Group();
    const city = g.city, W = city.W, LU = CM.LU || { PARK: 5, HILL: 8 };
    const T0 = (R0.th && R0.th.tree && R0.th.tree[0]) || [104, 148, 112];
    const pos = [];
    const maxT = 24000;
    for (let c = 0; c < city.N && pos.length < maxT; c++) {
      const L = city.lu[c], park = L === LU.PARK, wood = !park && city.wood && city.wood[c] > 0.5 && !(city.street && city.street[c]);
      if (!park && !wood) continue;
      const i = c % W, j = (c / W) | 0, n = park ? 2 : 1;
      for (let k = 0; k < n; k++) {
        pos.push([i + 0.15 + U.hash2(c, k, 61) * 0.7, j + 0.15 + U.hash2(c, k, 62) * 0.7,
          0.09 + U.hash2(c, k, 63) * 0.05, 0.92 + U.hash2(c, k, 65) * 0.16]);
      }
    }
    if (!pos.length) return grp;
    const canopy = new THREE.ConeGeometry(1, 1, 7);
    canopy.translate(0, 0.5, 0);
    const trunk = new THREE.CylinderGeometry(0.22, 0.3, 1, 5);
    trunk.translate(0, 0.5, 0);
    const mCanopy = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const mTrunk = new THREE.MeshLambertMaterial({ color: 0x7a6a54, flatShading: true });
    const a = new THREE.InstancedMesh(canopy, mCanopy, pos.length);
    const b = new THREE.InstancedMesh(trunk, mTrunk, pos.length);
    const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    for (let k = 0; k < pos.length; k++) {
      const t = pos[k];
      v.set(t[0], 0.13, t[1]); s.set(t[2], t[2] * 2.1, t[2]);
      M4.compose(v, q, s); a.setMatrixAt(k, M4);
      v.set(t[0], 0, t[1]); s.set(t[2] * 0.32, 0.16, t[2] * 0.32);
      M4.compose(v, q, s); b.setMatrixAt(k, M4);
      col.setStyle(rgbCss(shade(T0, t[3]))); a.setColorAt(k, col);
    }
    a.instanceMatrix.needsUpdate = true; b.instanceMatrix.needsUpdate = true;
    if (a.instanceColor) a.instanceColor.needsUpdate = true;
    a.castShadow = true; b.castShadow = true;
    a.frustumCulled = false; b.frustumCulled = false;
    grp.add(a, b);
    grp.userData.count = pos.length;
    return grp;
  }

  // 地标：按模型的真实占地与高度做体块，塔/教堂/楼阁再叠收分与尖顶。
  function landmarkGroup(g, R0, EX) {
    const grp = new THREE.Group();
    const D = CM.DATA || {}, lms = D.landmarks || [], th = R0.th || {};
    const fill = (th.lm2d && th.lm2d.fill) || '#c9d6e6';
    const stroke = (th.lm2d && th.lm2d.stroke) || '#8ea4c0';
    const mat = new THREE.MeshLambertMaterial({ color: toColor(fill).lerp(toColor(stroke), 0.32).getStyle(), side: THREE.DoubleSide });
    const accent = new THREE.MeshLambertMaterial({ color: toColor(stroke).getStyle(), side: THREE.DoubleSide });
    let n = 0;
    for (let k = 0; k < lms.length; k++) {
      const lm = lms[k];
      if (lm.bridge || (g.city.landmarkOn && !g.city.landmarkOn[k])) continue;
      const tall = lm.kind === 'tvtower' || lm.kind === 'skyscraper' || lm.kind === 'lattice' || lm.real;
      const CELL_M = CM.CFG.CELL_M || 250;
      const w = Math.max(0.35, (lm.w || 80) / CELL_M), d = Math.max(0.35, (lm.d || 80) / CELL_M);
      const mh = lm.h || (lm.kind === 'pagoda' ? 70 : (lm.kind === 'church' ? 62 : 55));
      const h = Math.max(0.05, mh * EX * (tall ? 1.05 : 1.45));
      const grpLm = new THREE.Group();
      grpLm.position.set(lm.x, 0, lm.y);
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      box.position.y = h / 2; grpLm.add(box);
      if (lm.kind === 'pagoda' || lm.kind === 'church' || lm.kind === 'temple') {
        for (let s = 1; s <= 3; s++) {
          const k2 = 1 - s * 0.22;
          const tier = new THREE.Mesh(new THREE.BoxGeometry(w * k2, h * 0.055, d * k2), accent);
          tier.position.y = h * (0.3 + s * 0.21); grpLm.add(tier);
        }
        const spire = new THREE.Mesh(new THREE.ConeGeometry(Math.min(w, d) * 0.22, h * 0.24, 8), accent);
        spire.position.y = h + h * 0.12; grpLm.add(spire);
      } else if (tall) {
        const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.min(w, d) * 0.42, h * 0.18, 10), accent);
        cap.position.y = h + h * 0.09; grpLm.add(cap);
      } else {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, Math.max(0.01, h * 0.045), d * 1.08), accent);
        roof.position.y = h + h * 0.02; grpLm.add(roof);
      }
      grp.add(grpLm); n++;
    }
    grp.userData.count = n;
    return grp;
  }

  function rebuild(g, R0) {
    const grp = new THREE.Group();
    const W = g.city.W, H = g.city.H;
    const CELL_M = CM.CFG.CELL_M || 250, EX = 2.0 / CELL_M;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: groundTexture(g, R0, W, H) }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(W / 2, 0, H / 2);
    plane.renderOrder = 0;
    grp.add(plane);
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.ShadowMaterial({ color: 0x2c4466, opacity: 0.2, transparent: true, depthWrite: false }));
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(W / 2, 0.002, H / 2);
    shadowPlane.receiveShadow = true;
    shadowPlane.renderOrder = 1;
    grp.add(shadowPlane);
    const b = buildingMesh(g, R0, EX);
    b.mesh.castShadow = true;
    grp.add(b.mesh);
    const trees = treeGroup(g, R0);
    grp.add(trees);
    const lm = landmarkGroup(g, R0, EX);
    lm.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
    grp.add(lm);
    grp.traverse(function (o) {
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        if (m.type !== 'MeshBasicMaterial') { m.depthTest = true; m.depthWrite = true; }
        else { m.depthTest = false; m.depthWrite = false; }
      });
    });
    lastStats = { buildings: b.count, trees: trees.userData.count || 0, landmarks: lm.userData.count, ground: R0.overview ? 'overview' : 'grid' };
    if (renderer) renderer.shadowMap.needsUpdate = true;
    scene.add(grp);
    return grp;
  }

  V.frame = function () {
    if (!V.active()) { if (cv) cv.style.display = 'none'; return; }
    const g = R.game;
    cv.style.display = 'block';
    if (renderer.domElement.width !== R.cv.width || renderer.domElement.height !== R.cv.height) renderer.setSize(R.cv.width, R.cv.height, false);
    const k = sceneKey(g, R);
    if (k !== lastKey) { disposeGroup(group); group = rebuild(g, R); lastKey = k; }
    overlays.forEach(function (o) { o.mesh.visible = o.used === R.frame; });
    try { renderer.render(scene, camera); }
    catch (e) { failed = true; cv.style.display = 'none'; console.warn('三维渲染失败，退回 2.5D/2D：', e); }
  };

  V.debug = function () {
    return {
      usable: V.usable(), active: V.active(), scene: !!(scene && group),
      stats: lastStats, render: renderer ? { calls: renderer.info.render.calls, tris: renderer.info.render.triangles } : null,
      cam: R && R.cam ? { yaw: R.cam.yaw, pitch: R.cam.pitch } : null,
      p3: !!(R && R.p3), key: lastKey, failed: failed,
      facadeCalls: facadeCalls, programs: renderer && renderer.info ? (renderer.info.programs || []).length : 0,
      overlays: overlays.size
    };
  };

  // 拖动（右键或 Shift+拖动）旋转/俯仰，与作者的 orbitBy 一致。
  (function () {
    let drag = false, lx = 0, ly = 0;
    const down = function (e) {
      if (!V.active() || R.cv !== e.currentTarget) return;
      if (e.button !== 2 && !e.shiftKey) return;
      drag = true; lx = e.clientX; ly = e.clientY; e.preventDefault();
    };
    const move = function (e) {
      if (!drag || !V.active()) return;
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX; ly = e.clientY;
      if (R.orbitBy) R.orbitBy(-dx * 0.005, -dy * 0.22);
      e.preventDefault();
    };
    const up = function () { drag = false; };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('contextmenu', function (e) { if (V.active() && R && R.cv === e.target) e.preventDefault(); }, true);
  })();

  // 先让 2D 画布画完叠加层，再提交 WebGL 立体场景。
  (function () {
    const old = CM.Renderer.prototype.render;
    CM.Renderer.prototype.render = function (dt, ui) {
      if (!V.usable()) V.init(this);
      this.overlayOnly = V.active();
      old.call(this, dt, ui);
      this.overlayOnly = false;
      V.frame();
    };
  })();
})(window.CM);
