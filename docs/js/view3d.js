/* 3D illustrative district on the IEEE 33-bus topology (three.js r128).
   Same shared state and colour / flow rules as the 2D view. Electrical values come only from the engine via st.now.
   The layout is illustrative: no real place, landmark, brand or name. Textures are drawn in code (no photos).
   Sun position: simple solar geometry for latitude 22.8 N (Rabigh), solstice declination per season; illustrative only. */
(function () {
  'use strict';
  var U3 = 14, H_COND = 7.6, SAG = 0.32, SPAN = 7;
  var ROAD_HALF = 4.35, LANE = 3.0, MED = 0.45;               // half road width (sidewalk outer edge), carriageway, half median
  var COL = { under: 0xC62828, low: 0xE0A100, ok: 0x1F5D2B, high: 0x6E9EC2, over: 0x7B3FA0 };
  var FLOW = { fwd: new THREE.Color(0x1C5327), rev: new THREE.Color(0xC62828) };
  var I_REF = 220, PARTS = 6;
  var LAT = 22.8 * Math.PI / 180, DEC = 23.44 * Math.PI / 180;
  var TINTS = [0xEDE3D0, 0xE6D8BE, 0xF1EADC, 0xDECBAA, 0xE9DDC6, 0xE2D2B4];

  function pos(b) {
    if (b <= 18) return { x: (b - 1) * U3, z: 0 };
    if (b <= 22) return { x: (b - 18) * U3, z: 2 * U3 };
    if (b <= 25) return { x: (b - 21) * U3, z: -2 * U3 };
    return { x: (b - 21) * U3, z: 4 * U3 };
  }
  function sideOf(b) { return pos(b).z > 0 ? 1 : -1; }      // lower rows build south (+z), others north (-z)
  function bType(b) {
    if (b === 24 || b === 25) return 'commercial';
    if (b === 30) return 'hvac';
    if (b === 7) return 'school';
    if (b === 8) return 'mosque';
    return 'villa';
  }
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  // ------------------------------------------------------------------ procedural textures (canvas, no photos)
  function cnv(w, h, draw) { var c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
  function tx(c, rx, ry, srgb) {
    var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx || 1, ry || 1); t.anisotropy = 8;
    if (srgb !== false) t.encoding = THREE.sRGBEncoding; return t;
  }
  function noise(g, w, h, n, cols, a0, a1, R) {
    for (var i = 0; i < n; i++) { g.globalAlpha = a0 + R() * (a1 - a0); g.fillStyle = cols[(R() * cols.length) | 0]; var s = 1 + R() * 2.2; g.fillRect(R() * w, R() * h, s, s); }
    g.globalAlpha = 1;
  }
  function sandCanvas() {
    var R = rng(11);
    return cnv(512, 512, function (g, w, h) {
      g.fillStyle = '#d8c39b'; g.fillRect(0, 0, w, h);
      noise(g, w, h, 9000, ['#ccb68c', '#e3d2ae', '#c2aa80', '#eadbb9'], 0.25, 0.7, R);
      g.strokeStyle = 'rgba(160,130,90,0.10)'; g.lineWidth = 2;
      for (var k = 0; k < 26; k++) { var y0 = R() * h; g.beginPath(); for (var x = 0; x <= w; x += 8) g.lineTo(x, y0 + Math.sin(x / 37 + k) * 5); g.stroke(); }
    });
  }
  function asphaltCanvas() {
    var R = rng(23);
    return cnv(256, 256, function (g, w, h) { g.fillStyle = '#4a4d4c'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, ['#3d403f', '#5a5d5b', '#62645f', '#2f3231'], 0.3, 0.8, R); });
  }
  function pavingCanvas() {
    var R = rng(31);
    return cnv(256, 256, function (g, w, h) {
      g.fillStyle = '#cfc7b6'; g.fillRect(0, 0, w, h); noise(g, w, h, 2500, ['#c2baa8', '#dad3c4'], 0.3, 0.7, R);
      g.strokeStyle = '#b3ab99'; g.lineWidth = 2;
      for (var y = 0; y <= h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (var x = (y / 32) % 2 ? 0 : 32; x <= w; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } }
    });
  }
  function gravelCanvas() {
    var R = rng(41);
    return cnv(256, 256, function (g, w, h) { g.fillStyle = '#a9a69d'; g.fillRect(0, 0, w, h); noise(g, w, h, 7000, ['#8f8c84', '#c4c1b8', '#77746d', '#b7b3a9'], 0.4, 0.9, R); });
  }
  function concreteCanvas() {
    var R = rng(53);
    return cnv(256, 256, function (g, w, h) { g.fillStyle = '#d6d2c8'; g.fillRect(0, 0, w, h); noise(g, w, h, 3500, ['#cbc6bb', '#e1ddd4', '#bfbab0'], 0.25, 0.6, R); });
  }
  // facade: 2 bays x 2 floors (8 x 6.4 units); plaster base is light grey so the material colour tints it
  function facadeCanvas(kind, lit) {
    var R = rng(kind.length * 97 + 7);
    return cnv(512, 512, function (g, w, h) {
      g.fillStyle = lit ? '#000' : '#f3f1ec'; g.fillRect(0, 0, w, h);
      if (!lit) { noise(g, w, h, 7000, ['#e6e3dc', '#fbfaf7', '#dcd8cf'], 0.2, 0.55, R); g.fillStyle = '#d8d3c9'; for (var f = 0; f < 2; f++) g.fillRect(0, f * 256 + 238, w, 10); }
      for (var bx = 0; bx < 2; bx++) for (var fy = 0; fy < 2; fy++) {
        var x0 = bx * 256, y0 = fy * 256, on = lit && lit[bx + 2 * fy];
        if (kind === 'shop') {
          if (fy === 1) {                                              // ground floor: glazed shopfront, blank sign band above
            if (!lit) { g.fillStyle = '#56685f'; g.fillRect(x0, y0 + 6, 256, 34); }
            g.fillStyle = lit ? (on ? '#ffd58a' : '#000') : '#33434a'; g.fillRect(x0 + 10, y0 + 54, 236, 196);
            if (!lit) { g.fillStyle = '#e9edef'; for (var m = 0; m < 5; m++) g.fillRect(x0 + 10 + m * 58, y0 + 54, 5, 196); g.fillRect(x0 + 10, y0 + 150, 236, 4); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x0 + 20, y0 + 60, 40, 180); }
          } else drawWindow(g, x0 + 70, y0 + 60, 116, 120, lit, on, true);
        } else if (kind === 'school') {
          drawWindow(g, x0 + 18, y0 + 70, 220, 100, lit, on, false);
        } else if (kind === 'mosque') {
          drawArch(g, x0 + 84, y0 + 48, 88, 170, lit, on);
        } else {
          drawWindow(g, x0 + 74, y0 + 58, 108, 132, lit, on, true);
          if (!lit && fy === 1 && bx === 0) { g.fillStyle = '#7b5a3c'; g.fillRect(x0 + 196, y0 + 100, 44, 150); g.fillStyle = '#5e4430'; g.fillRect(x0 + 200, y0 + 104, 36, 142); }
        }
      }
    });
  }
  function drawWindow(g, x, y, w, h, lit, on, grille) {
    if (lit) { g.fillStyle = on ? '#ffcf7a' : '#000'; g.fillRect(x + 6, y + 6, w - 12, h - 12); return; }
    g.fillStyle = '#c9c2b3'; g.fillRect(x - 6, y - 6, w + 12, h + 16);          // stone surround
    g.fillStyle = '#2f3d44'; g.fillRect(x, y, w, h);                             // glass
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x + 6, y + 6, w * 0.3, h - 12);
    g.fillStyle = '#ece7dc'; g.fillRect(x, y + h / 2 - 2, w, 4); g.fillRect(x + w / 2 - 2, y, 4, h);
    if (grille) { g.fillStyle = '#f4f1ea'; for (var i = 1; i < 6; i++) g.fillRect(x + i * w / 6 - 1.5, y, 3, h); g.fillRect(x, y + h * 0.25, w, 3); g.fillRect(x, y + h * 0.75, w, 3); }
    g.fillStyle = '#b8b09f'; g.fillRect(x - 10, y + h + 6, w + 20, 8);           // sill
  }
  function drawArch(g, x, y, w, h, lit, on) {
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath();
    if (lit) { g.fillStyle = on ? '#ffd88f' : '#000'; g.fill(); return; }
    g.fillStyle = '#2f3d44'; g.fill(); g.strokeStyle = '#d9d2c2'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#efe9dc'; g.fillRect(x + w / 2 - 2, y + w / 2, 4, h - w / 2);
  }
  function glowCanvas() {
    return cnv(128, 128, function (g, w) { var r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,214,140,0.9)'); r.addColorStop(1, 'rgba(255,214,140,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  }
  function libTex(name, o) { var t = new THREE.CanvasTexture(window.TEXTURES.toCanvas(name, o || { scale: 2 })); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; }

  // merge simple geometries into one (for instanced palm crowns, insulators)
  function merge(parts) {
    var P = [], N = [], UV = [];
    parts.forEach(function (pt) {
      var g = pt.g.index ? pt.g.toNonIndexed() : pt.g; g.applyMatrix4(pt.m);
      var p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv ? g.attributes.uv.array : null;
      for (var i = 0; i < p.length; i++) { P.push(p[i]); N.push(n[i]); }
      for (var j = 0; j < p.length / 3; j++) { UV.push(u ? u[2 * j] : 0, u ? u[2 * j + 1] : 0); }
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); out.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    return out;
  }
  function M4(x, y, z, rx, ry, rz, sx, sy, sz) { var o = new THREE.Object3D(); o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, rz || 0); o.scale.set(sx || 1, sy || 1, sz || 1); o.updateMatrix(); return o.matrix; }

  function create(container, opts) {
    var W = container.clientWidth || 800, Hh = container.clientHeight || 470;
    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    var DPR = Math.min(1.5, window.devicePixelRatio || 1);   // F18: cap at 1.5 (DPR 2 doubled the fill cost for little gain)
    renderer.setPixelRatio(DPR); renderer.setSize(W, Hh);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.56;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;   // F18: redrawn only when the sun, the design or Lite changes
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
    var labelR = new THREE.CSS2DRenderer();
    labelR.setSize(W, Hh);
    labelR.domElement.style.position = 'absolute'; labelR.domElement.style.top = '0'; labelR.domElement.style.left = '0';
    labelR.domElement.style.pointerEvents = 'none';
    container.appendChild(labelR.domElement);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(40, W / Hh, 0.5, 6000);
    // feeder bounding box (substation yard to the last lot)
    var BB = { x0: -28, x1: 17 * U3 + U3 - 1, z0: -2 * U3 - 18, z1: 4 * U3 + 18 };
    var CENTER = new THREE.Vector3((BB.x0 + BB.x1) / 2, 0, (BB.z0 + BB.z1) / 2);
    var HOME_DIR = new THREE.Vector3(-0.05, 1, 0.66).normalize();
    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.1; controls.screenSpacePanning = true;
    controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI * 0.44; controls.minDistance = 14;
    controls.target.copy(CENTER);
    controls.addEventListener('change', function () {             // keep the feeder in frame: target stays on the district
      var t = controls.target, cx = clamp(t.x, BB.x0, BB.x1), cz = clamp(t.z, BB.z0, BB.z1), cy = clamp(t.y, 0, 12);
      if (cx !== t.x || cz !== t.z || cy !== t.y) { var d = new THREE.Vector3(cx - t.x, cy - t.y, cz - t.z); t.add(d); camera.position.add(d); }
    });

    // ------------------------------------------------------------------ light and sky
    var hemi = new THREE.HemisphereLight(0xdfeaf5, 0xc9ad7f, 0.7); scene.add(hemi);
    var amb = new THREE.AmbientLight(0xffffff, 0.08); scene.add(amb);
    var sun = new THREE.DirectionalLight(0xfff3df, 2.1);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    var sc = sun.shadow.camera; sc.left = -150; sc.right = 150; sc.top = 110; sc.bottom = -110; sc.near = 10; sc.far = 900;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3;
    scene.add(sun); scene.add(sun.target); sun.target.position.copy(CENTER);
    var sky = null;
    if (THREE.Sky) {
      sky = new THREE.Sky(); sky.scale.setScalar(4500);
      var su = sky.material.uniforms; su.turbidity.value = 9; su.rayleigh.value = 1.4; su.mieCoefficient.value = 0.008; su.mieDirectionalG.value = 0.82;
      scene.add(sky);
    }
    var HAZE_DAY = new THREE.Color(0xd9cfbb), HAZE_NIGHT = new THREE.Color(0x111823), BG_LITE = new THREE.Color(0xCFE0EC);
    scene.fog = new THREE.Fog(HAZE_DAY.getHex(), 400, 1500);
    scene.background = HAZE_DAY.clone();

    // ------------------------------------------------------------------ materials
    var T = {
      sand: tx(sandCanvas(), 120, 120), asphalt: tx(asphaltCanvas()), paving: tx(pavingCanvas()), gravel: tx(gravelCanvas(), 6, 5),
      concrete: tx(concreteCanvas()), glow: tx(glowCanvas()),
      fence: libTex('fence_substation'), ac: libTex('ac_top'), trafo: libTex('transformer_padmount'), pv: libTex('pv_panel'), genset: libTex('genset_container')
    };
    var LIT = [[1, 0, 0, 1], [0, 1, 1, 1], [1, 1, 0, 0], [0, 0, 1, 1]];
    var FAC = {}, FAC_LIT = {};
    ['villa', 'school', 'mosque', 'shop'].forEach(function (k) { FAC[k] = facadeCanvas(k, null); FAC_LIT[k] = LIT.map(function (l) { return facadeCanvas(k, l); }); });
    function std(o) { var m = new THREE.MeshStandardMaterial(o); if (m.roughness === 1 && o.roughness == null) m.roughness = 0.9; m.metalness = o.metalness || 0; return m; }
    var MAT = {
      sand: std({ map: T.sand, roughness: 1 }), asphalt: std({ map: T.asphalt, roughness: 0.95 }), paving: std({ map: T.paving, roughness: 0.95 }),
      curb: std({ color: 0xdedbd2, roughness: 0.9 }), median: std({ color: 0xcfc9b8, roughness: 0.95 }), gravel: std({ map: T.gravel, roughness: 1 }),
      roof: std({ map: T.concrete, color: 0xe8e3d8, roughness: 0.95 }), wall: std({ map: T.concrete, color: 0xeadfca, roughness: 0.95 }),
      concrete: std({ map: T.concrete, color: 0xc9c5bc, roughness: 0.9 }), steel: std({ color: 0x8d9590, roughness: 0.5, metalness: 0.6 }),
      darksteel: std({ color: 0x4d5450, roughness: 0.55, metalness: 0.5 }), porcelain: std({ color: 0x8a5a3e, roughness: 0.35 }),
      white: std({ color: 0xf2f2ef, roughness: 0.6 }), tank: std({ color: 0xe9ecec, roughness: 0.5, metalness: 0.1 }),
      trafoGreen: std({ color: 0x55705c, roughness: 0.6, metalness: 0.2 }), trafoGrey: std({ color: 0x7f8a86, roughness: 0.55, metalness: 0.35 }),
      ac: std({ map: T.ac, roughness: 0.6, transparent: true, alphaTest: 0.3 }), padTrafo: std({ map: T.trafo, roughness: 0.6 }),
      genset: std({ map: T.genset, roughness: 0.6 }), gensetTop: std({ color: 0x5E7C04, roughness: 0.6 }), radiator: std({ color: 0x3e4441, roughness: 0.6, metalness: 0.3 }),
      trunk: std({ color: 0x7d6143, roughness: 1 }), frond: std({ color: 0x5b8a33, roughness: 0.85, side: THREE.DoubleSide }),
      lampHead: new THREE.MeshStandardMaterial({ color: 0xf2efe6, emissive: 0xffc970, emissiveIntensity: 0 }),
      pool: new THREE.MeshBasicMaterial({ map: T.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }),
      marking: new THREE.MeshBasicMaterial({ color: 0xf3f1ea }), yellow: new THREE.MeshBasicMaterial({ color: 0xe4b84a }),
      glass: std({ color: 0x324148, roughness: 0.2, metalness: 0.3 })
    };
    MAT.pool.toneMapped = false;
    var nightMats = [], facadeMats = {};
    function facadeMat(kind, tint, variant) {
      var key = kind + tint + '_' + variant;
      if (facadeMats[key]) return facadeMats[key];
      var m = new THREE.MeshStandardMaterial({ map: tx(FAC[kind]), color: tint, roughness: 0.92, emissive: 0xffc57a, emissiveMap: tx(FAC_LIT[kind][variant]), emissiveIntensity: 0 });
      facadeMats[key] = m; nightMats.push(m); return m;
    }

    var dummy = new THREE.Object3D();
    var decor = new THREE.Group(); scene.add(decor);                  // hidden in Lite 3D
    var lite = false, buildings = [], pickables = [], footprints = [];

    // ------------------------------------------------------------------ ground and horizon
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), MAT.sand);
    ground.rotation.x = -Math.PI / 2; ground.position.set(CENTER.x, 0, CENTER.z); ground.receiveShadow = true; scene.add(ground);
    (function dunes() {
      var R = rng(77), geo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
      for (var i = 0; i < 16; i++) {
        var a = R() * Math.PI * 2, d = 700 + R() * 700, m = new THREE.Mesh(geo, MAT.sand);
        m.scale.set(140 + R() * 200, 14 + R() * 26, 90 + R() * 120); m.position.set(CENTER.x + Math.cos(a) * d, -2, CENTER.z + Math.sin(a) * d); m.rotation.y = R() * 3;
        decor.add(m);
      }
    })();

    // ------------------------------------------------------------------ streets: carriageways, median, sidewalks, markings
    var segs = opts.lines.map(function (L, i) {
      var a = pos(L[0]), b = pos(L[1]), dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      return { i: i, from: L[0], to: L[1], a: a, b: b, len: len, ang: Math.atan2(dz, dx), ux: dx / len, uz: dz / len, vert: Math.abs(dz) > Math.abs(dx) };
    });
    var deg = {}; segs.forEach(function (s) { deg[s.from] = (deg[s.from] || 0) + 1; deg[s.to] = (deg[s.to] || 0) + 1; });
    var roadRects = [];
    function addBox(geoW, geoH, geoD, mat, x, y, z, rotY, parent, cast, recv) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(geoW, geoH, geoD), mat); m.position.set(x, y, z); m.rotation.y = rotY || 0;
      m.castShadow = !!cast; m.receiveShadow = recv !== false; (parent || scene).add(m); return m;
    }
    function uvLen(geo, len, wid) { var uv = geo.attributes.uv; for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 4, uv.getY(i) * wid / 4); uv.needsUpdate = true; return geo; }
    var dashPts = [];
    segs.forEach(function (s, k) {
      var mx = (s.a.x + s.b.x) / 2, mz = (s.a.z + s.b.z) / 2, ext = ROAD_HALF, L = s.len + 2 * ext;
      var y0 = 0.02 + (k % 3) * 0.002;
      var asp = new THREE.Mesh(uvLen(new THREE.PlaneGeometry(L, 2 * (MED + LANE)), L, 2 * (MED + LANE)), MAT.asphalt);
      asp.rotation.x = -Math.PI / 2; asp.rotation.z = -s.ang; asp.position.set(mx, y0, mz); asp.receiveShadow = true; scene.add(asp);
      // end treatment per side: a sidewalk stops at the edge of a road that leaves the node toward that side
      function others(node) { return segs.filter(function (o) { return o !== s && (o.from === node || o.to === node); }); }
      function away(o, node) { return o.from === node ? [o.ux, o.uz] : [-o.ux, -o.uz]; }
      function cutAt(node, sd) {
        var sv = [-s.uz * sd, s.ux * sd];
        return others(node).some(function (o) { var d = away(o, node); return d[0] * sv[0] + d[1] * sv[1] > 0.5; });
      }
      function branchAt(node) { return cutAt(node, 1) && cutAt(node, -1); }
      var mA = branchAt(s.from) ? MED + LANE : -MED, mB = branchAt(s.to) ? MED + LANE : -MED, ml = s.len - mA - mB;
      addBox(ml, 0.16, 2 * MED, MAT.median, s.a.x + s.ux * (mA + ml / 2), 0.08, s.a.z + s.uz * (mA + ml / 2), -s.ang);
      [-1, 1].forEach(function (sd) {
        var off = MED + LANE + (ROAD_HALF - MED - LANE) / 2, px = -s.uz * off * sd, pz = s.ux * off * sd;
        var a0 = cutAt(s.from, sd) ? ROAD_HALF : (others(s.from).length ? -ext : 0), a1 = s.len - (cutAt(s.to, sd) ? ROAD_HALF : (others(s.to).length ? -ext : 0));
        if (!others(s.from).length) a0 = -ext; if (!others(s.to).length) a1 = s.len + ext;
        var sl = a1 - a0; if (sl <= 0.5) return;
        var sx2 = s.a.x + s.ux * (a0 + sl / 2) + px, sz2 = s.a.z + s.uz * (a0 + sl / 2) + pz;
        var gw = ROAD_HALF - MED - LANE, geo = new THREE.BoxGeometry(sl, 0.15, gw);
        var sw = new THREE.Mesh(geo, [MAT.curb, MAT.curb, MAT.paving, MAT.curb, MAT.curb, MAT.curb]);
        var uv = geo.attributes.uv; for (var q = 8; q < 12; q++) uv.setXY(q, uv.getX(q) * sl / 3, uv.getY(q) * gw / 3); uv.needsUpdate = true;
        sw.position.set(sx2, 0.075 + (k % 2) * 0.003, sz2); sw.rotation.y = -s.ang; sw.receiveShadow = true; scene.add(sw);
      });
      // dashed lane line on each carriageway
      [-1, 1].forEach(function (sd) {
        var off = MED + LANE / 2;
        for (var t = 1.2; t < s.len - 1; t += 4) dashPts.push({ x: s.a.x + s.ux * t - s.uz * off * sd, z: s.a.z + s.uz * t + s.ux * off * sd, ang: s.ang });
      });
      var rx0 = Math.min(s.a.x, s.b.x) - ROAD_HALF, rx1 = Math.max(s.a.x, s.b.x) + ROAD_HALF, rz0 = Math.min(s.a.z, s.b.z) - ROAD_HALF, rz1 = Math.max(s.a.z, s.b.z) + ROAD_HALF;
      roadRects.push({ x0: rx0, x1: rx1, z0: rz0, z1: rz1, vert: s.vert });
    });
    var dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.8, 0.14), MAT.marking, dashPts.length);
    dashPts.forEach(function (d, i) { dummy.position.set(d.x, 0.035, d.z); dummy.rotation.set(-Math.PI / 2, 0, -d.ang); dummy.updateMatrix(); dashes.setMatrixAt(i, dummy.matrix); });
    scene.add(dashes);

    // ------------------------------------------------------------------ poles, crossarms, insulators, conductors with sag, particles
    var poleKeys = {}, polePts = [], spans = [];
    segs.forEach(function (s) {
      var n = Math.max(1, Math.round(s.len / SPAN)); s.n = n;
      for (var k = 0; k <= n; k++) {
        var x = s.a.x + (s.b.x - s.a.x) * k / n, z = s.a.z + (s.b.z - s.a.z) * k / n, key = Math.round(x * 10) + ',' + Math.round(z * 10);
        if (poleKeys[key]) continue; poleKeys[key] = 1; polePts.push({ x: x, z: z, ang: s.ang });
      }
    });
    var poleGeo = new THREE.CylinderGeometry(0.12, 0.2, H_COND + 0.6, 8); poleGeo.translate(0, (H_COND + 0.6) / 2, 0);
    var poleMesh = new THREE.InstancedMesh(poleGeo, MAT.concrete, polePts.length);
    var armMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.14, 2.3), MAT.darksteel, polePts.length);
    var insGeo = merge([{ g: new THREE.CylinderGeometry(0.05, 0.05, 0.36, 6), m: M4(0, 0.18, 0) },
      { g: new THREE.CylinderGeometry(0.13, 0.13, 0.05, 10), m: M4(0, 0.12, 0) }, { g: new THREE.CylinderGeometry(0.11, 0.11, 0.05, 10), m: M4(0, 0.26, 0) }]);
    var insMesh = new THREE.InstancedMesh(insGeo, MAT.porcelain, polePts.length * 3);
    var PH = [-0.85, 0, 0.85];
    polePts.forEach(function (p, i) {
      dummy.position.set(p.x, 0, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); poleMesh.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, H_COND - 0.42, p.z); dummy.rotation.set(0, -p.ang, 0); dummy.updateMatrix(); armMesh.setMatrixAt(i, dummy.matrix);
      PH.forEach(function (o, j) {
        dummy.position.set(p.x - Math.sin(-p.ang) * 0 + Math.sin(p.ang) * o * -1, H_COND - 0.35, p.z + Math.cos(p.ang) * o);
        dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); insMesh.setMatrixAt(i * 3 + j, dummy.matrix);
      });
    });
    poleMesh.castShadow = armMesh.castShadow = true; scene.add(poleMesh); scene.add(armMesh); decor.add(insMesh);
    var cond = [];
    segs.forEach(function (s) {
      PH.forEach(function (o) {
        var px = -s.uz * o, pz = s.ux * o, steps = s.n * 8;
        for (var k = 0; k < steps; k++) {
          var u0 = k / steps, u1 = (k + 1) / steps;
          cond.push(s.a.x + (s.b.x - s.a.x) * u0 + px, H_COND - SAG * sagF(u0, s.n), s.a.z + (s.b.z - s.a.z) * u0 + pz,
            s.a.x + (s.b.x - s.a.x) * u1 + px, H_COND - SAG * sagF(u1, s.n), s.a.z + (s.b.z - s.a.z) * u1 + pz);
        }
      });
    });
    function sagF(u, n) { var t = (u * n) % 1; if (u >= 1) t = 0; return 4 * t * (1 - t); }
    var condGeo = new THREE.BufferGeometry(); condGeo.setAttribute('position', new THREE.Float32BufferAttribute(cond, 3));
    scene.add(new THREE.LineSegments(condGeo, new THREE.LineBasicMaterial({ color: 0x2b2f2c })));

    var hitMat = new THREE.MeshBasicMaterial({ visible: false });
    segs.forEach(function (s) {
      var h = new THREE.Mesh(new THREE.BoxGeometry(s.len * 0.8, 1.8, 2.6), hitMat);
      h.position.set((s.a.x + s.b.x) / 2, H_COND - 0.2, (s.a.z + s.b.z) / 2); h.rotation.y = -s.ang; h.userData.line = s.i;
      scene.add(h); pickables.push(h);
    });
    var partMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), segs.length * PARTS);
    var flow = segs.map(function () { return { u: 0, speed: 0, dir: 1, scale: 1, rev: false }; });
    for (var q = 0; q < segs.length * PARTS; q++) partMesh.setColorAt(q, FLOW.fwd);
    scene.add(partMesh);

    // ------------------------------------------------------------------ substation (bus 1): power transformer, gantry, busbars, fence, control room
    var sub = new THREE.Group(); scene.add(sub);
    var yard = new THREE.Mesh(new THREE.BoxGeometry(22, 0.12, 18), MAT.gravel); yard.position.set(-13, 0.06, 0); yard.receiveShadow = true; sub.add(yard);
    [[-13, -9, 22, 0], [-13, 9, 22, 0], [-24, 0, 18, Math.PI / 2], [-2, -5.2, 7.6, Math.PI / 2], [-2, 5.2, 7.6, Math.PI / 2]].forEach(function (f) {
      var tex = T.fence.clone(); tex.needsUpdate = true; tex.repeat.set(f[2] / 4, 1);
      var m = new THREE.Mesh(new THREE.PlaneGeometry(f[2], 2.6), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 }));
      m.position.set(f[0], 1.3, f[1]); m.rotation.y = f[3]; sub.add(m);
    });
    function powerTransformer(x, z) {
      var g = new THREE.Group();
      addBox(3.4, 0.3, 2.8, MAT.concrete, 0, 0.15, 0, 0, g, false);
      addBox(3.0, 2.6, 2.2, MAT.trafoGrey, 0, 1.6, 0, 0, g, true);
      for (var i = 0; i < 7; i++) { addBox(0.08, 2.1, 0.9, MAT.trafoGrey, -1.2 + i * 0.4, 1.5, 1.6, 0, g, true); addBox(0.08, 2.1, 0.9, MAT.trafoGrey, -1.2 + i * 0.4, 1.5, -1.6, 0, g, true); }
      var cons = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 2.4, 14), MAT.trafoGrey); cons.rotation.z = Math.PI / 2; cons.position.set(0, 3.35, -0.75); cons.castShadow = true; g.add(cons);
      for (var j = 0; j < 3; j++) {
        var bsh = new THREE.Mesh(merge([{ g: new THREE.CylinderGeometry(0.1, 0.14, 1.3, 8), m: M4(0, 0.65, 0) }, { g: new THREE.CylinderGeometry(0.22, 0.22, 0.06, 10), m: M4(0, 0.4, 0) },
          { g: new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10), m: M4(0, 0.7, 0) }, { g: new THREE.CylinderGeometry(0.18, 0.18, 0.06, 10), m: M4(0, 1.0, 0) }]), MAT.porcelain);
        bsh.position.set(-0.8 + j * 0.8, 2.9, 0.5); bsh.castShadow = true; g.add(bsh);
      }
      g.position.set(x, 0, z); return g;
    }
    var pt1 = powerTransformer(-15, -3.5), pt2 = powerTransformer(-15, 3.5); sub.add(pt1); sub.add(pt2);
    // busbar gantry
    [-6.5, 6.5].forEach(function (z) { [-8.5, -4.5].forEach(function (x) { addBox(0.3, 7.4, 0.3, MAT.steel, x, 3.7, z, 0, sub, true); }); });
    addBox(4.6, 0.32, 0.32, MAT.steel, -6.5, 7.3, -6.5, 0, sub, true); addBox(4.6, 0.32, 0.32, MAT.steel, -6.5, 7.3, 6.5, 0, sub, true);
    [-8.5, -4.5].forEach(function (x) { addBox(0.28, 0.28, 13.3, MAT.steel, x, 7.3, 0, 0, sub, true); });
    PH.forEach(function (o) { var bb = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 13, 8), MAT.white); bb.rotation.x = Math.PI / 2; bb.position.set(-6.5 + o * 1.4, 6.85, 0); sub.add(bb); });
    var ctrl = addBox(6, 3.4, 4.2, facadeMat('villa', 0xe6e3dc, 1), -19.5, 1.7, -6.2, 0, sub, true);
    addBox(6.4, 0.35, 4.6, MAT.roof, -19.5, 3.55, -6.2, 0, sub, true);
    ctrl.userData.bus = 1; pickables.push(ctrl);
    [pt1, pt2].forEach(function (g) { g.traverse(function (o) { if (o.isMesh) { o.userData.bus = 1; pickables.push(o); } }); });

    // ------------------------------------------------------------------ lots: walls, pad-mount transformers, buildings, roofs, AC, tanks
    var loads = opts.loads;   // {bus: [P_kW, Q_kVAr]} nominal
    var lots = {}, nodeMats = {}, ringMats = {}, labels = {}, dgLabels = {}, heatPads = {};
    var trafoInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 1.3, 1.2), MAT.padTrafo, 32);
    var padInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.0, 0.18, 1.7), MAT.concrete, 32);
    var wallBoxes = [], parapets = [], tanks = [], acSlots = [], acByBus = {};
    function cutByRoads(L0, L1, zA, zB) {
      roadRects.forEach(function (r) {
        if (!r.vert) return;
        if (r.x1 <= L0 || r.x0 >= L1 || r.z1 <= Math.min(zA, zB) || r.z0 >= Math.max(zA, zB)) return;
        if ((r.x0 + r.x1) / 2 < (L0 + L1) / 2) L0 = r.x1 + 0.4; else L1 = r.x0 - 0.4;
      });
      return [L0, L1];
    }
    function wallRect(x0, x1, z0, z1, gateX) {             // boundary wall with a gate gap on the street side (z0 side)
      var hgt = 1.8, th = 0.22;
      if (gateX != null) { wallBoxes.push([x0, gateX - 1.3, z0, z0, hgt, th]); wallBoxes.push([gateX + 1.3, x1, z0, z0, hgt, th]); }
      else wallBoxes.push([x0, x1, z0, z0, hgt, th]);
      wallBoxes.push([x0, x1, z1, z1, hgt, th]); wallBoxes.push([x0, x0, z0, z1, hgt, th]); wallBoxes.push([x1, x1, z0, z1, hgt, th]);
    }
    var R = rng(4999);
    for (var b = 1; b <= 33; b++) {
      var p = pos(b), s = sideOf(b);
      nodeMats[b] = new THREE.MeshBasicMaterial({ color: COL.ok, toneMapped: false });
      var node = new THREE.Mesh(new THREE.SphereGeometry(b === 1 ? 0.75 : 0.5, 14, 10), nodeMats[b]);
      node.position.set(p.x, H_COND + 0.2, p.z); node.userData.bus = b; scene.add(node); pickables.push(node);
      var div = document.createElement('div'); div.className = 'lbl3d'; div.textContent = b;
      var lab = new THREE.CSS2DObject(div); lab.position.set(p.x, H_COND + 1.6, p.z); scene.add(lab); labels[b] = lab;
      var dd = document.createElement('div'); dd.className = 'lbl3d dg hidden';
      var dl = new THREE.CSS2DObject(dd); dl.position.set(p.x, H_COND + 3.2, p.z); scene.add(dl); dgLabels[b] = dl;
      if (b === 1) continue;
      var P = loads[b][0], Q = loads[b][1], ty = bType(b);
      var F = p.z + s * (ROAD_HALF + 0.5), D = 15;                   // lot front edge (behind the sidewalk) and depth
      var LR = cutByRoads(p.x + 0.6, p.x + U3 - 0.6, F, F + s * D), L0 = LR[0], L1 = LR[1];
      // pad-mount transformer + voltage ring at the lot front, left; DG strip behind it
      var tX = L0 + 1.6, tZ = F + s * 1.3;
      dummy.position.set(tX, 0.09, tZ); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); padInst.setMatrixAt(b - 2, dummy.matrix);
      dummy.position.set(tX, 0.83, tZ); dummy.rotation.set(0, s > 0 ? Math.PI : 0, 0); dummy.updateMatrix(); trafoInst.setMatrixAt(b - 2, dummy.matrix);
      ringMats[b] = new THREE.MeshBasicMaterial({ color: COL.ok, side: THREE.DoubleSide, toneMapped: false });
      var ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.75, 32), ringMats[b]);
      ring.rotation.x = -Math.PI / 2; ring.position.set(tX, 0.2, tZ); ring.userData.bus = b; scene.add(ring); pickables.push(ring);
      // building envelope by type and load
      var floors, w, d, setback = 3.2, bx0 = L0 + 4.4, maxW = L1 - 0.8 - bx0;
      if (ty === 'villa') { floors = P >= 150 ? 3 : 2; w = clamp(4 + P / 45, 4.5, maxW); d = clamp(5 + P / 40, 6, 9.5); }
      else if (ty === 'commercial') { floors = 2; bx0 = L0 + 3.6; w = L1 - 0.2 - bx0; d = 7; setback = 6.2; }
      else if (ty === 'hvac') { floors = 4; w = maxW; d = 10; }
      else if (ty === 'school') { floors = 2; w = maxW; d = 9.5; }
      else { floors = 2; w = clamp(maxW, 5, 7); d = 8; }
      w = Math.max(3.5, Math.min(w, maxW + (ty === 'commercial' ? 0.6 : 0)));
      var h = floors * 3.2, cx = bx0 + w / 2, cz = F + s * (setback + d / 2);
      var kind = ty === 'commercial' ? 'shop' : (ty === 'school' || ty === 'hvac' ? 'school' : (ty === 'mosque' ? 'mosque' : 'villa'));
      var tint = ty === 'mosque' ? 0xF4F0E6 : (ty === 'hvac' ? 0xE4DED2 : TINTS[b % TINTS.length]);
      var geo = new THREE.BoxGeometry(w, h, d);
      var uv = geo.attributes.uv;
      for (var f2 = 0; f2 < 6; f2++) { var su2 = (f2 === 0 || f2 === 1) ? d / 8 : w / 8; for (var kk = 0; kk < 4; kk++) { var ii = f2 * 4 + kk; uv.setXY(ii, uv.getX(ii) * su2, uv.getY(ii) * floors / 2); } }
      uv.needsUpdate = true;
      geo.clearGroups(); geo.addGroup(0, 12, 0); geo.addGroup(12, 12, 1); geo.addGroup(24, 12, 0);
      var bld = new THREE.Mesh(geo, [facadeMat(kind, tint, b % 4), MAT.roof]);
      bld.position.set(cx, h / 2, cz); bld.castShadow = true; bld.receiveShadow = true; bld.userData.bus = b;
      scene.add(bld); pickables.push(bld); buildings.push(bld);
      parapets.push({ x: cx, z: cz, w: w, d: d, y: h, tint: tint });
      if (ty !== 'commercial') tanks.push({ x: cx + w / 2 - 1.0, z: cz - s * (d / 2 - 1.0), y: h });
      if (ty === 'villa' && w > 5.4) tanks.push({ x: cx + w / 2 - 2.2, z: cz - s * (d / 2 - 1.0), y: h });
      if (ty !== 'commercial') wallRect(L0 + 3.6, L1, F + s * 0.4, F + s * (setback + d + 1.4), cx);
      if (ty === 'commercial') {          // shade canopy and parking bays
        var can = addBox(w, 0.16, 2.2, MAT.white, cx, 3.0, F + s * (setback - 1.1), 0, scene, true); can.rotation.x = 0.06 * s;
        for (var pk = 0; pk <= Math.floor(w / 2.6); pk++) addBox(0.12, 0.02, 4.6, MAT.marking, bx0 + pk * 2.6, 0.03, F + s * 3.0, 0, scene, false);
      }
      if (ty === 'mosque') {               // generic dome and slim tower, no real building referenced
        var dome = new THREE.Mesh(new THREE.SphereGeometry(2.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), MAT.white);
        dome.position.set(cx, h + 0.4, cz); dome.castShadow = true; dome.userData.bus = b; scene.add(dome); pickables.push(dome);
        addBox(2.6, 0.4, 2.6, MAT.wall, cx, h + 0.2, cz, 0, scene, true);
        var tw = addBox(1.2, h + 6, 1.2, facadeMat('mosque', 0xF4F0E6, 2), cx + w / 2 - 0.6, (h + 6) / 2, cz + s * (d / 2 - 0.6), 0, scene, true); tw.userData.bus = b; pickables.push(tw); buildings.push(tw);
        var tcap = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.6, 8), MAT.white); tcap.position.set(cx + w / 2 - 0.6, h + 6.8, cz + s * (d / 2 - 0.6)); tcap.castShadow = true; scene.add(tcap);
      }
      footprints.push({ x0: L0 - 0.5, x1: L1 + 0.5, z0: Math.min(F, F + s * (setback + d + 2)) - 0.5, z1: Math.max(F, F + s * (setback + d + 2)) + 0.5 });
      // heat-map pad covering the lot (hidden unless the Planning Engine heat map is on)
      var hpad = new THREE.Mesh(new THREE.PlaneGeometry(L1 - L0, D), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false }));
      hpad.rotation.x = -Math.PI / 2; hpad.position.set((L0 + L1) / 2, 0.06, F + s * D / 2); hpad.visible = false; hpad.renderOrder = 1; hpad.userData.bus = b;
      scene.add(hpad); heatPads[b] = hpad;
      // rooftop AC slots: nominal count = round(Q / 20 kVAr), at least 1; visible count follows lambda
      var nNom = Math.max(1, Math.round(Q / 20)), slots = [], cols = Math.max(1, Math.floor((w - 1.6) / 1.25)), rows = Math.max(1, Math.floor((d - 2.6) / 1.25));
      for (var k2 = 0; k2 < nNom && k2 < cols * rows; k2++) {
        var ci = k2 % cols, ri = Math.floor(k2 / cols);
        slots.push({ x: cx - (cols - 1) * 0.625 + ci * 1.25 - 0.3, y: h + 0.3, z: cz + s * (d / 2 - 1.6) - s * ri * 1.25 });
      }
      acByBus[b] = { start: acSlots.length, n: slots.length, Q: Q };
      acSlots = acSlots.concat(slots);
      lots[b] = { L0: L0, L1: L1, F: F, side: s, tx: tX, tz: tZ, cx: cx, cz: cz, h: h };
    }
    trafoInst.castShadow = true; scene.add(trafoInst); scene.add(padInst); pickables.push(trafoInst);
    // walls (instanced), parapets (instanced, tinted), water tanks
    var wallInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), MAT.wall, wallBoxes.length);
    wallBoxes.forEach(function (wb, i) {
      var lx = Math.abs(wb[1] - wb[0]) || wb[5], lz = Math.abs(wb[3] - wb[2]) || wb[5];
      dummy.position.set((wb[0] + wb[1]) / 2, wb[4] / 2, (wb[2] + wb[3]) / 2); dummy.rotation.set(0, 0, 0); dummy.scale.set(lx + wb[5], wb[4], lz + wb[5]); dummy.updateMatrix(); wallInst.setMatrixAt(i, dummy.matrix);
    });
    dummy.scale.set(1, 1, 1);
    wallInst.castShadow = true; wallInst.receiveShadow = true; decor.add(wallInst);
    var parInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), std({ map: T.concrete, roughness: 0.95 }), parapets.length * 4), pc = new THREE.Color(), pi = 0;
    parapets.forEach(function (pp) {
      [[0, -pp.d / 2, pp.w + 0.3, 0.3], [0, pp.d / 2, pp.w + 0.3, 0.3], [-pp.w / 2, 0, 0.3, pp.d], [pp.w / 2, 0, 0.3, pp.d]].forEach(function (e) {
        dummy.position.set(pp.x + e[0], pp.y + 0.45, pp.z + e[1]); dummy.scale.set(e[2], 0.9, e[3]); dummy.updateMatrix(); parInst.setMatrixAt(pi, dummy.matrix);
        parInst.setColorAt(pi, pc.setHex(pp.tint)); pi++;
      });
    });
    dummy.scale.set(1, 1, 1);
    parInst.castShadow = true; scene.add(parInst);
    var tankInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.55, 1.2, 14), MAT.tank, tanks.length);
    tanks.forEach(function (t, i) { dummy.position.set(t.x, t.y + 0.75, t.z); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); tankInst.setMatrixAt(i, dummy.matrix); });
    tankInst.castShadow = true; decor.add(tankInst);
    var acMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95, 0.55, 0.95), MAT.ac, acSlots.length);
    acMesh.castShadow = true; scene.add(acMesh);
    function setAC(lambda) {
      for (var bb in acByBus) {
        var A = acByBus[bb], show = Math.max(1, Math.min(A.n, Math.round(lambda * A.Q / 20)));
        for (var k = 0; k < A.n; k++) {
          var sl = acSlots[A.start + k], on = k < show;
          dummy.position.set(sl.x, sl.y, sl.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(on ? 1 : 0.0001); dummy.updateMatrix();
          acMesh.setMatrixAt(A.start + k, dummy.matrix);
        }
      }
      dummy.scale.setScalar(1);
      acMesh.instanceMatrix.needsUpdate = true;
    }

    // ------------------------------------------------------------------ street lights (with night light pools) and palms
    var lampPts = [];
    segs.forEach(function (s) {
      for (var t = SPAN / 2; t < s.len; t += 2 * SPAN) {
        var o = ROAD_HALF - 0.4; lampPts.push({ x: s.a.x + s.ux * t - s.uz * o, z: s.a.z + s.uz * t + s.ux * o, ang: s.ang, nx: s.uz, nz: -s.ux });
      }
    });
    var lampGeo = merge([{ g: new THREE.CylinderGeometry(0.06, 0.09, 6, 6), m: M4(0, 3, 0) }, { g: new THREE.BoxGeometry(0.08, 0.08, 1.6), m: M4(0, 5.95, -0.75) }]);
    var lampPole = new THREE.InstancedMesh(lampGeo, MAT.steel, lampPts.length);
    var lampHead = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.14, 0.7), MAT.lampHead, lampPts.length);
    var pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9), MAT.pool, lampPts.length);
    lampPts.forEach(function (lp, i) {
      var yaw = Math.atan2(-lp.nx, -lp.nz);
      dummy.position.set(lp.x, 0, lp.z); dummy.rotation.set(0, yaw, 0); dummy.updateMatrix(); lampPole.setMatrixAt(i, dummy.matrix);
      var hx = lp.x + lp.nx * 1.5, hz = lp.z + lp.nz * 1.5;
      dummy.position.set(hx, 5.9, hz); dummy.updateMatrix(); lampHead.setMatrixAt(i, dummy.matrix);
      dummy.position.set(hx, 0.05, hz); dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.updateMatrix(); pools.setMatrixAt(i, dummy.matrix);
    });
    lampPole.castShadow = true; scene.add(lampPole); scene.add(lampHead); pools.renderOrder = 2; scene.add(pools);
    function nearRoad(x, z, m) { for (var i = 0; i < roadRects.length; i++) { var r = roadRects[i]; if (x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m) return true; } return false; }
    function inFoot(x, z) { for (var i = 0; i < footprints.length; i++) { var f = footprints[i]; if (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1) return true; } return x > -26 && x < 0 && z > -11 && z < 11; }
    var palms = [];
    for (var tries = 0; tries < 8000 && palms.length < 120; tries++) {
      var x = BB.x0 - 12 + R() * (BB.x1 - BB.x0 + 24), z = BB.z0 - 10 + R() * (BB.z1 - BB.z0 + 20);
      if (nearRoad(x, z, 0.6) || inFoot(x, z)) continue;
      if (!nearRoad(x, z, 2.4) && R() > 0.35) continue;            // most palms line the streets
      palms.push({ x: x, z: z, h: 4.2 + R() * 2.6, r: R() * 6.28, lean: (R() - 0.5) * 0.12 });
    }
    var trunkGeo = new THREE.CylinderGeometry(0.17, 0.27, 1, 7); trunkGeo.translate(0, 0.5, 0);
    var frondParts = [];
    for (var fi = 0; fi < 12; fi++) {
      var fg = new THREE.PlaneGeometry(1.05, 3.4, 1, 4); fg.translate(0, 1.7, 0);
      var pa = fg.attributes.position; for (var vi = 0; vi < pa.count; vi++) { var yy = pa.getY(vi); pa.setZ(vi, -0.09 * yy * yy); pa.setX(vi, pa.getX(vi) * (1 - yy / 3.6)); }
      fg.computeVertexNormals();
      frondParts.push({ g: fg, m: M4(0, 0, 0, 0.8 + (fi % 3) * 0.28, fi * 2 * Math.PI / 12, 0) });
    }
    var crownGeo = merge(frondParts);
    var trunk = new THREE.InstancedMesh(trunkGeo, MAT.trunk, palms.length), crown = new THREE.InstancedMesh(crownGeo, MAT.frond, palms.length);
    palms.forEach(function (pl, i) {
      dummy.position.set(pl.x, 0, pl.z); dummy.rotation.set(pl.lean, 0, pl.lean); dummy.scale.set(1, pl.h, 1); dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
      dummy.scale.set(1, 1, 1); dummy.position.set(pl.x + pl.lean * pl.h, pl.h, pl.z - pl.lean * pl.h); dummy.rotation.set(0, pl.r, 0); dummy.updateMatrix(); crown.setMatrixAt(i, dummy.matrix);
    });
    trunk.castShadow = crown.castShadow = true; decor.add(trunk); decor.add(crown);

    // ------------------------------------------------------------------ DG models (gas genset container, ground-mounted PV arrays)
    var dgGroup = new THREE.Group(); scene.add(dgGroup);
    var dgSig = '', pvMats = [];
    function buildDG(slots) {
      while (dgGroup.children.length) dgGroup.remove(dgGroup.children[0]);
      pvMats = [];
      for (var i = pickables.length - 1; i >= 0; i--) if (pickables[i].userData.dg) pickables.splice(i, 1);
      for (var bb in dgLabels) { dgLabels[bb].element.textContent = ''; dgLabels[bb].userData = {}; }
      slots.forEach(function (g, k) {
        if (!g) return;
        var L = lots[g.bus], s = L.side, x0 = L.L0 + 1.7, z0 = L.F + s * 6.6, grp = new THREE.Group();
        if (g.type === 'gas') {
          addBox(2.6, 0.2, 5.8, MAT.concrete, 0, 0.1, 0, 0, grp, false);
          var c = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.1, 4.4), [MAT.genset, MAT.genset, MAT.gensetTop, MAT.gensetTop, MAT.genset, MAT.genset]);
          c.position.set(0, 1.25, -0.3 * s); c.castShadow = true; grp.add(c);
          addBox(2.0, 1.9, 0.9, MAT.radiator, 0, 1.15, s * 2.45, 0, grp, true);           // radiator at the street end
          for (var r = 0; r < 6; r++) addBox(1.7, 0.06, 0.02, MAT.steel, 0, 0.45 + r * 0.28, s * 2.91, 0, grp, false);
          var st = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.4, 10), MAT.darksteel); st.position.set(0.55, 3.4, -1.4 * s); st.castShadow = true; grp.add(st);
          var cap = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.18, 10), MAT.darksteel); cap.position.set(0.55, 4.65, -1.4 * s); grp.add(cap);
        } else {
          var pm = new THREE.MeshStandardMaterial({ map: T.pv, roughness: 0.3, metalness: 0.4, emissive: 0x6E9EC2, emissiveIntensity: 0, side: THREE.DoubleSide });
          pvMats.push(pm);
          var nrow = clamp(Math.round(g.P / 0.3) + 1, 2, 5);
          for (var r2 = 0; r2 < nrow; r2++) {
            var rz = -s * 2.6 + s * r2 * 1.75;
            var pn = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.05, 1.3), [MAT.steel, MAT.steel, pm, MAT.steel, MAT.steel, MAT.steel]);
            pn.position.set(0, 1.05, rz); pn.rotation.x = 0.42; pn.castShadow = true; grp.add(pn);       // tilted toward the south (+z)
            [-1.3, 1.3].forEach(function (lx) { addBox(0.07, 0.8, 0.07, MAT.steel, lx, 0.5, rz + 0.35, 0, grp, true); addBox(0.07, 1.35, 0.07, MAT.steel, lx, 0.7, rz - 0.35, 0, grp, true); });
          }
        }
        grp.position.set(x0, 0, z0);
        grp.traverse(function (o) { if (o.isMesh) { o.userData.bus = g.bus; o.userData.dg = true; pickables.push(o); } });
        dgGroup.add(grp);
        var el = dgLabels[g.bus].element;
        el.textContent = 'DG' + (k + 1) + ' ' + (g.type === 'pv' ? 'PV ' : 'Gas ') + g.P.toFixed(2) + ' MW';
        dgLabels[g.bus].userData = { dg: true };
      });
    }

    // ------------------------------------------------------------------ sun position (Rabigh 22.8 N), sky, night lights
    var sunDir = new THREE.Vector3(), lastNight = 0;
    function solar(day, hour) {
      var dec = (day === 'SWD' || day === 'SWE') ? DEC : -DEC, H = (hour % 24 - 12) * 15 * Math.PI / 180;
      var sinA = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H), alt = Math.asin(sinA);
      var cosAz = (Math.sin(dec) - sinA * Math.sin(LAT)) / (Math.cos(alt) * Math.cos(LAT)), az = Math.acos(clamp(cosAz, -1, 1));
      if (H > 0) az = 2 * Math.PI - az;                                   // azimuth from north, clockwise
      return { alt: alt, az: az };
    }
    function setTime(day, hour) {
      var so = solar(day, hour), alt = so.alt;
      sunDir.set(Math.cos(alt) * Math.sin(so.az), Math.sin(alt), -Math.cos(alt) * Math.cos(so.az));   // north = -z, east = +x
      var deg = alt * 180 / Math.PI, day01 = clamp((deg + 2) / 14, 0, 1), night = 1 - clamp((deg + 4) / 8, 0, 1);
      var warm = clamp(1 - deg / 25, 0, 1);
      if (deg > -1) {
        sun.position.copy(CENTER).add(sunDir.clone().multiplyScalar(500));
        sun.color.setRGB(1, 0.93 - 0.18 * warm, 0.84 - 0.34 * warm);
        sun.intensity = 2.1 * day01;
      } else {                                                    // after sunset: faint cool moonlight, no shadows
        sun.position.copy(CENTER).add(new THREE.Vector3(0.35, 0.8, -0.45).multiplyScalar(500));
        sun.color.setHex(0x9fb2d6); sun.intensity = 0.32;   // castShadow stays constant: toggling it recompiles every shader
      }
      hemi.intensity = 0.06 + 0.66 * day01; amb.intensity = 0.03 + 0.03 * night;
      hemi.color.setRGB(0.42 + 0.45 * day01, 0.5 + 0.42 * day01, 0.72 + 0.24 * day01);
      hemi.groundColor.setRGB(0.25 + 0.54 * day01, 0.22 + 0.46 * day01, 0.2 + 0.3 * day01);
      if (sky) { sky.material.uniforms.sunPosition.value.copy(sunDir); sky.visible = !lite; }
      var haze = HAZE_NIGHT.clone().lerp(HAZE_DAY, day01);
      if (warm > 0 && day01 > 0 && day01 < 1) haze.lerp(new THREE.Color(0xe2b98a), 0.35 * (1 - Math.abs(day01 - 0.5) * 2));
      scene.fog.color.copy(haze);
      scene.background = lite ? (night > 0.5 ? HAZE_NIGHT.clone() : BG_LITE.clone().lerp(HAZE_NIGHT, night)) : (night > 0.98 ? HAZE_NIGHT.clone() : null);
      if (!lite && sky) sky.visible = night < 0.98;
      renderer.toneMappingExposure = 0.52 + 0.12 * night;
      nightMats.forEach(function (m) { m.emissiveIntensity = 1.6 * night; });
      MAT.lampHead.emissiveIntensity = 3 * night; MAT.pool.opacity = 0.55 * night; pools.visible = night > 0.02;
      lastNight = night;
      renderer.shadowMap.needsUpdate = true;
      return night;
    }

    // ------------------------------------------------------------------ render from state
    var st = null, hoverBus = null;
    function vColor(v, vLow) { return COL[window.View2D.vClass(v, vLow)]; }
    function render(state) {
      st = state;
      var now = state.now;
      now.buses.forEach(function (B) {
        var c = vColor(B.V, state.vLow);
        if (B.bus === 1) { nodeMats[1].color.setHex(0x1C5327); return; }
        nodeMats[B.bus].color.setHex(c); ringMats[B.bus].color.setHex(c);
      });
      segs.forEach(function (s, i) {
        var f = now.lines && now.lines[i], F = flow[i];
        if (!f || Math.abs(f.P_MW) < 1e-3) { F.speed = 0; F.scale = 0.0001; return; }
        var ratio = Math.min(1, f.I_A / I_REF);
        F.dir = f.P_MW < 0 ? -1 : 1; F.rev = f.P_MW < 0;
        F.speed = (3 + 14 * ratio) / s.len; F.scale = 0.6 + 1.3 * ratio;
        for (var k = 0; k < PARTS; k++) partMesh.setColorAt(i * PARTS + k, F.rev ? FLOW.rev : FLOW.fwd);
      });
      if (partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;
      var sig = JSON.stringify(state.slots);
      if (sig !== dgSig) { dgSig = sig; buildDG(state.slots); renderer.shadowMap.needsUpdate = true; }
      setTime(state.day, state.hour);
      var frac = window.APP ? window.APP.engine.pvShape(state.hour) * (1 - state.soiling / 100) : 0;
      pvMats.forEach(function (m) { m.emissiveIntensity = 0.9 * frac; });
      setAC(now.lambda);
      for (var hb in heatPads) {
        var on = !!(state.heat && state.heat[hb]);
        heatPads[hb].visible = on;
        if (on) heatPads[hb].material.color.set(state.heat[hb]);
      }
      if (!raf && active) raf = requestAnimationFrame(loop);
    }

    // ------------------------------------------------------------------ labels: bus numbers by default, DG tag on hover or select; fade with distance; hidden behind buildings
    var ray2 = new THREE.Raycaster(), tmpV = new THREE.Vector3(), frame = 0, fitDist = 300;
    function updateLabels() {
      var near = fitDist * 0.7, far = fitDist * 1.75, occl = frame % 6 === 0;
      for (var b in labels) {
        var L = labels[b], el = L.element, dgl = dgLabels[b], show = (st && (st.sel === +b)) || hoverBus === +b;
        var dist = camera.position.distanceTo(L.position), op = clamp((far - dist) / (far - near), 0, 1);
        if (show && dgl.userData.dg) op = 1;
        if (occl) {
          tmpV.copy(L.position).sub(camera.position).normalize(); ray2.set(camera.position, tmpV); ray2.far = dist - 0.5;
          L.userData.hidden = ray2.intersectObjects(buildings, false).length > 0;
        }
        var vis = op > 0.05 && !L.userData.hidden;
        el.style.opacity = op.toFixed(2); el.style.visibility = vis ? 'visible' : 'hidden';
        var dvis = !!(dgl.userData.dg && show);
        dgl.element.classList.toggle('hidden', !dvis);
      }
    }

    // ------------------------------------------------------------------ animation loop, fps monitor, Lite 3D
    var cpuMs = 0, active = false, raf = 0, last = 0, fpsT0 = 0, fpsN = 0, fpsNow = 0, lowCount = 0, autoDone = false, warm = 0;
    function loop(t) {
      raf = 0;
      if (!active || document.hidden || !onScreen) return;     // F18: no frames when the tab is hidden or the view is scrolled away
      raf = requestAnimationFrame(loop);
      var c0 = performance.now(), dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t; frame++;
      controls.update();
      for (var i = 0; i < segs.length; i++) {
        var s = segs[i], F = flow[i];
        F.u = ((F.u + F.dir * F.speed * dt) % 1 + 1) % 1;
        for (var k = 0; k < PARTS; k++) {
          var u = (F.u + k / PARTS) % 1;
          dummy.position.set(s.a.x + (s.b.x - s.a.x) * u, H_COND - SAG * sagF(u, s.n) + 0.02, s.a.z + (s.b.z - s.a.z) * u);
          dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(F.scale); dummy.updateMatrix();
          partMesh.setMatrixAt(i * PARTS + k, dummy.matrix);
        }
      }
      dummy.scale.setScalar(1);
      partMesh.instanceMatrix.needsUpdate = true;
      // F18: while the camera moves, label fading and occlusion run every 4th frame and the CSS label layer every 2nd
      if (frame % (moving ? 4 : 3) === 0) updateLabels();
      renderer.render(scene, camera);
      if (!moving || (frame & 1) === 0) labelR.render(scene, camera);
      cpuMs = cpuMs ? cpuMs * 0.95 + (performance.now() - c0) * 0.05 : performance.now() - c0;
      // fps over 2 s windows; switch to Lite 3D automatically below 30 fps (twice in a row, after warm-up)
      if (!fpsT0) fpsT0 = t; fpsN++;
      if (t - fpsT0 >= 2000) {
        fpsNow = fpsN * 1000 / (t - fpsT0); fpsT0 = t; fpsN = 0; warm++;
        if (!lite && !autoDone && warm > 1) { lowCount = fpsNow < 30 ? lowCount + 1 : 0; if (lowCount >= 2) { autoDone = true; setLite(true, 'auto'); } }
      }
    }
    document.addEventListener('visibilitychange', function () { last = 0; fpsT0 = 0; fpsN = 0; if (!document.hidden && active && !raf) raf = requestAnimationFrame(loop); });
    var onScreen = true, moving = false, movingT = 0;
    controls.addEventListener('start', function () { moving = true; clearTimeout(movingT); });
    controls.addEventListener('end', function () { clearTimeout(movingT); movingT = setTimeout(function () { moving = false; }, 120); });
    renderer.domElement.addEventListener('wheel', function () { moving = true; clearTimeout(movingT); movingT = setTimeout(function () { moving = false; }, 200); }, { passive: true });
    if (window.IntersectionObserver) new IntersectionObserver(function (es) {
      onScreen = es[es.length - 1].isIntersecting; last = 0; fpsT0 = 0; fpsN = 0;
      if (onScreen && active && !raf) raf = requestAnimationFrame(loop);
    }).observe(renderer.domElement);
    // F18: compile every program once, with the parts that only appear later (night pools, sky, heat pads) visible,
    // so the first sunset, sunrise or heat map does not stall a frame
    var warmed = false;
    function prewarm() {
      if (warmed) return; warmed = true;
      var hid = [];
      [sky, pools, decor].concat(Object.keys(heatPads).map(function (k) { return heatPads[k]; })).forEach(function (o) { if (o && !o.visible) { o.visible = true; hid.push(o); } });
      try { renderer.compile(scene, camera); } catch (e) { /* compile is an optimisation only */ }
      hid.forEach(function (o) { o.visible = false; });
    }
    function setActive(on) {
      active = !!on; last = 0; fpsT0 = 0; fpsN = 0;
      if (active) prewarm();
      if (active) { resize(); if (!raf) raf = requestAnimationFrame(loop); }
    }
    function setLite(on, why) {
      lite = !!on;
      renderer.setPixelRatio(lite ? 1 : DPR); resize();
      renderer.shadowMap.enabled = !lite; sun.castShadow = !lite; renderer.shadowMap.needsUpdate = true;
      decor.visible = !lite;
      scene.traverse(function (o) { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.needsUpdate = true; }); });
      if (st) setTime(st.day, st.hour);
      if (opts.onLite) opts.onLite(lite, why || 'manual', fpsNow);
      fpsT0 = 0; fpsN = 0;
    }

    // ------------------------------------------------------------------ picking (hover and click)
    var ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), down = null, hoverPending = null;
    function pick(e) {
      var r = renderer.domElement.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mouse, camera);
      var hits = ray.intersectObjects(pickables, false);
      for (var i = 0; i < hits.length; i++) {
        var o = hits[i].object, ud = o.userData;
        if (o === trafoInst && hits[i].instanceId != null) return { kind: 'bus', id: hits[i].instanceId + 2 };
        if (ud.bus) return { kind: 'bus', id: ud.bus };
        if (ud.line != null) return { kind: 'line', id: ud.line };
      }
      return null;
    }
    function local(e) { var r = renderer.domElement.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    renderer.domElement.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY }; opts.onHover(null); });
    renderer.domElement.addEventListener('pointerup', function (e) {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
        var h = pick(e), p = local(e);
        if (h && h.kind === 'bus') opts.onBusClick(h.id, p); else opts.onBackground();
      }
      down = null;
    });
    renderer.domElement.addEventListener('pointermove', function (e) {
      if (e.buttons) return;
      if (hoverPending) { hoverPending = e; return; }
      hoverPending = e;
      requestAnimationFrame(function () {
        var ev = hoverPending; hoverPending = null;
        var h = pick(ev), p = local(ev);
        hoverBus = h && h.kind === 'bus' ? h.id : null;
        opts.onHover(h ? { kind: h.kind, id: h.id, x: p.x, y: p.y } : null);
      });
    });
    renderer.domElement.addEventListener('pointerleave', function () { hoverBus = null; opts.onHover(null); });

    // ------------------------------------------------------------------ camera: fit the feeder box to the frame
    function fitDistance(dir) {
      var cam = camera.clone(), lo = 20, hi = 3000, v = new THREE.Vector3();
      var pts = []; [BB.x0, BB.x1].forEach(function (x) { [0, 4].forEach(function (y) { [BB.z0, BB.z1].forEach(function (z) { pts.push(new THREE.Vector3(x, y, z)); }); }); });
      for (var it = 0; it < 40; it++) {
        var mid = (lo + hi) / 2; cam.position.copy(CENTER).add(dir.clone().multiplyScalar(mid)); cam.lookAt(CENTER); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        var ok = pts.every(function (p) { v.copy(p).project(cam); return Math.abs(v.x) <= 0.985 && Math.abs(v.y) <= 0.95 && v.z < 1; });
        if (ok) hi = mid; else lo = mid;
      }
      return hi;
    }
    function homePos() { fitDist = fitDistance(HOME_DIR); controls.maxDistance = fitDist * 1.3; scene.fog.near = fitDist * 1.3; scene.fog.far = fitDist * 5; return CENTER.clone().add(HOME_DIR.clone().multiplyScalar(fitDist)); }
    camera.position.copy(homePos()); camera.lookAt(CENTER); controls.update();
    function tween(toPos, toTarget, ms) {
      var fp = camera.position.clone(), ft = controls.target.clone(), t0 = performance.now();
      (function step(t) {
        var u = Math.min(1, (t - t0) / (ms || 600)), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        camera.position.lerpVectors(fp, toPos, e); controls.target.lerpVectors(ft, toTarget, e); controls.update();
        if (u < 1) requestAnimationFrame(step);
      })(t0);
    }
    function reset() { tween(homePos(), CENTER.clone()); }
    function top() { var d = fitDistance(new THREE.Vector3(0, 1, 0.0001)); tween(new THREE.Vector3(CENTER.x, Math.min(d, controls.maxDistance * 0.99), CENTER.z + 0.01), CENTER.clone()); }
    function flyTo(b) {
      var p = pos(b), tgt = new THREE.Vector3(p.x + 4, 2, p.z + (b === 1 ? 0 : sideOf(b) * 6));
      tween(new THREE.Vector3(tgt.x + 16, 24, tgt.z + 32), tgt, 700);
    }
    function zoom(f) {
      var v = camera.position.clone().sub(controls.target).multiplyScalar(1 / f), L = clamp(v.length(), controls.minDistance, controls.maxDistance);
      v.setLength(L); camera.position.copy(controls.target.clone().add(v)); controls.update();
    }
    function resize() {
      var w = container.clientWidth, h = container.clientHeight; if (!w || !h) return;
      renderer.setSize(w, h); labelR.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
      var d = fitDistance(HOME_DIR); fitDist = d; controls.maxDistance = d * 1.3;
    }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(container);

    return { render: render, setActive: setActive, reset: reset, top: top, flyTo: flyTo, zoom: zoom, setLite: setLite,
      isLite: function () { return lite; }, fps: function () { return fpsNow; },
      info: function () { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, palms: palms.length, poles: polePts.length, acUnits: acSlots.length, lamps: lampPts.length, fps: fpsNow, cpuMs: cpuMs, lite: lite, fitDist: fitDist, camDist: camera.position.distanceTo(controls.target), night: lastNight }; },
      _debug: { camera: camera, controls: controls, solar: solar, scene: scene } };
  }

  window.View3D = { create: create };
})();
