/* Illustrative asset art (flat, vector, project palette). One source, two outputs:
   - CanvasPainter: canvas textures for the 3D view (works offline from file://)
   - SvgPainter:    SVG files in assets/svg/ (tools/export-assets.mjs) for review and reuse
   No real brands, logos, landmarks, names or photographs. */
(function (root) {
  'use strict';
  var PAL = {
    forest: '#1C5327', green: '#1F5D2B', olive: '#749805', lime: '#C8F832', sage: '#BACC82',
    sky: '#6E9EC2', deep: '#2046A5', ink: '#1d2420', muted: '#5b665f', line: '#dfe5d6'
  };
  var LIT = '#F3D27A';    // night window glow

  // ------------------------------------------------------------------ painters
  function CanvasPainter(ctx) {
    function fs(fill, stroke, lw, shape) {
      if (fill && fill !== 'none') { ctx.fillStyle = fill; shape('fill'); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; shape('stroke'); }
    }
    return {
      rect: function (x, y, w, h, fill, stroke, lw) {
        fs(fill, stroke, lw, function (m) { m === 'fill' ? ctx.fillRect(x, y, w, h) : ctx.strokeRect(x, y, w, h); });
      },
      path: function (d, fill, stroke, lw) {
        var p = new Path2D(d);
        fs(fill, stroke, lw, function (m) { m === 'fill' ? ctx.fill(p) : ctx.stroke(p); });
      },
      circle: function (cx, cy, r, fill, stroke, lw) {
        fs(fill, stroke, lw, function (m) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); m === 'fill' ? ctx.fill() : ctx.stroke(); });
      },
      text: function (x, y, s, size, color, weight, anchor) {
        ctx.fillStyle = color; ctx.font = (weight || 400) + ' ' + size + 'px Inter, sans-serif';
        ctx.textAlign = anchor === 'middle' ? 'center' : (anchor === 'end' ? 'right' : 'left'); ctx.fillText(s, x, y);
      }
    };
  }
  function SvgPainter() {
    var out = [];
    function a(fill, stroke, lw) { return ' fill="' + (fill || 'none') + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="' + (lw || 1) + '"' : ''); }
    return {
      out: out,
      rect: function (x, y, w, h, fill, stroke, lw) { out.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"' + a(fill, stroke, lw) + '/>'); },
      path: function (d, fill, stroke, lw) { out.push('<path d="' + d + '"' + a(fill, stroke, lw) + '/>'); },
      circle: function (cx, cy, r, fill, stroke, lw) { out.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '"' + a(fill, stroke, lw) + '/>'); },
      text: function (x, y, s, size, color, weight, anchor) {
        out.push('<text x="' + x + '" y="' + y + '" font-family="Inter, sans-serif" font-size="' + size + '" font-weight="' + (weight || 400) + '" fill="' + color + '"' +
          (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</text>');
      }
    };
  }

  // ------------------------------------------------------------------ art
  function diamonds(x0, y, n, step, r) { var d = ''; for (var k = 0; k < n; k++) { var cx = x0 + k * step; d += 'M' + cx + ' ' + (y - r) + ' L' + (cx + r) + ' ' + y + ' L' + cx + ' ' + (y + r) + ' L' + (cx - r) + ' ' + y + ' Z '; } return d; }

  var ART = {
    facade_villa: { w: 256, h: 256, kind: 'facade', draw: function (p, o) {
      var G = o.lit ? LIT : '#8FB3CF';
      p.rect(0, 0, 256, 256, '#EDE3CC');
      p.rect(0, 0, 256, 22, '#E0D2B0');
      var c = 'M0 22 '; for (var x = 0; x < 256; x += 32) c += 'V8 H' + (x + 16) + ' V22 H' + (x + 32) + ' ';
      p.path(c + 'V22 Z', '#E7DABB');
      p.rect(0, 22, 256, 4, '#CDBE98');
      [36, 148].forEach(function (x) {
        p.path(diamonds(x + 6, 50, 6, 12, 5), 'none', '#BFAE84', 1.6);
        p.rect(x - 6, 58, 84, 10, '#D9CBA8');
        p.rect(x, 72, 72, 104, '#FFFFFF'); p.rect(x + 5, 77, 62, 94, G);
        p.rect(x + 34, 77, 4, 94, '#FFFFFF'); p.rect(x + 5, 120, 62, 4, '#FFFFFF');
        p.rect(x - 6, 176, 84, 8, '#D9CBA8');
      });
      p.rect(0, 236, 256, 20, '#CDBE98');
    } },
    facade_commercial: { w: 256, h: 256, kind: 'facade', draw: function (p, o) {
      var G = o.lit ? LIT : '#9FBFD8';
      p.rect(0, 0, 256, 256, '#E6E9E2'); p.rect(0, 0, 256, 14, '#D5DAD2');
      [16, 100, 184].forEach(function (x) { p.rect(x, 30, 56, 50, '#FFFFFF'); p.rect(x + 4, 34, 48, 42, G); p.rect(x + 26, 34, 4, 42, '#FFFFFF'); });
      p.rect(0, 96, 256, 30, PAL.green);                 // blank sign band: no text, no brand
      p.rect(0, 126, 256, 14, PAL.sage);
      var aw = ''; for (var x = 0; x < 256; x += 16) aw += 'M' + x + ' 140 L' + (x + 8) + ' 148 L' + (x + 16) + ' 140 Z ';
      p.path(aw, PAL.sage);
      p.rect(0, 150, 256, 106, '#2F3B35');
      for (x = 0; x < 256; x += 64) p.rect(x + 4, 154, 56, 98, G);
    } },
    facade_school: { w: 256, h: 256, kind: 'facade', draw: function (p, o) {
      var G = o.lit ? LIT : '#A9C4DA';
      p.rect(0, 0, 256, 256, '#F1EBDD'); p.rect(0, 0, 256, 16, PAL.olive);
      [40, 150].forEach(function (y) {
        p.rect(0, y, 256, 52, '#FFFFFF');
        for (var x = 0; x < 256; x += 32) p.rect(x + 3, y + 4, 26, 44, G);
        p.rect(0, y + 52, 256, 6, '#D8CFBC');
      });
      p.rect(0, 120, 256, 10, PAL.sage); p.rect(0, 240, 256, 16, '#D8CFBC');
    } },
    facade_mosque_block: { w: 256, h: 256, kind: 'facade', draw: function (p, o) {
      var G = o.lit ? LIT : PAL.sky;
      function arch(ox, oy, ww, s, bt) { return 'M' + ox + ' ' + bt + ' V' + s + ' Q' + ox + ' ' + (oy + 10) + ' ' + (ox + ww / 2) + ' ' + oy + ' Q' + (ox + ww) + ' ' + (oy + 10) + ' ' + (ox + ww) + ' ' + s + ' V' + bt + ' Z'; }
      p.rect(0, 0, 256, 256, '#F7F4EC'); p.rect(0, 0, 256, 20, PAL.sage);
      p.path(diamonds(8, 32, 16, 16, 6), PAL.green);
      [44, 148].forEach(function (x) {
        p.path(arch(x - 6, 62, 76, 110, 216), '#E6DFCC');
        p.path(arch(x, 70, 64, 114, 210), G);
        p.rect(x + 30, 96, 4, 114, '#F7F4EC');
      });
      p.rect(0, 226, 256, 30, '#E6DFCC');
    } },
    fence_substation: { w: 256, h: 128, kind: 'alpha', draw: function (p) {
      var d = ''; for (var y = 22; y <= 118; y += 12) for (var x = 6; x <= 250; x += 12) d += 'M' + x + ' ' + (y - 6) + ' L' + (x + 6) + ' ' + y + ' L' + x + ' ' + (y + 6) + ' L' + (x - 6) + ' ' + y + ' Z ';
      p.path(d, 'none', '#7D8A80', 1.4);
      p.rect(0, 12, 256, 5, PAL.muted); p.rect(0, 120, 256, 4, PAL.muted);
      [0, 124, 248].forEach(function (x) { p.rect(x, 0, 8, 128, '#3E4A42'); });
      var w = ''; for (x = 4; x < 256; x += 10) w += 'M' + x + ' 2 L' + (x + 5) + ' 8 M' + (x + 5) + ' 2 L' + x + ' 8 ';
      p.path(w, 'none', PAL.muted, 1.2); p.rect(0, 4, 256, 1.5, PAL.muted);
    } },
    ac_top: { w: 128, h: 128, kind: 'alpha', draw: function (p) {
      p.rect(4, 4, 120, 120, '#D9DDD8', '#9AA39C', 4);
      p.circle(64, 64, 44, PAL.muted); p.circle(64, 64, 40, 'none', '#9AA39C', 2);
      var bl = '';
      for (var k = 0; k < 3; k++) { var a = k * 2.0944, c = Math.cos(a), s = Math.sin(a);
        bl += 'M64 64 L' + (64 + 36 * c - 10 * s).toFixed(1) + ' ' + (64 + 36 * s + 10 * c).toFixed(1) + ' L' + (64 + 36 * c + 10 * s).toFixed(1) + ' ' + (64 + 36 * s - 10 * c).toFixed(1) + ' Z '; }
      p.path(bl, PAL.sage); p.circle(64, 64, 7, '#D9DDD8');
    } },
    ac_side: { w: 128, h: 64, kind: 'alpha', draw: function (p) {
      p.rect(1.5, 1.5, 125, 61, '#D9DDD8', '#9AA39C', 3);
      for (var y = 10; y < 58; y += 7) p.rect(10, y, 108, 3, '#9AA39C');
    } },
    transformer_padmount: { w: 128, h: 128, kind: 'alpha', draw: function (p) {
      p.rect(0, 0, 128, 128, PAL.green);
      for (var y = 10; y < 40; y += 7) p.rect(14, y, 100, 3, '#174A22');
      p.rect(63, 44, 2, 80, '#174A22'); p.rect(4, 4, 120, 120, 'none', '#174A22', 3);
      p.rect(50, 82, 6, 14, PAL.sage); p.rect(72, 82, 6, 14, PAL.sage);
      p.path('M64 52 L80 78 H48 Z', '#E0A100', PAL.ink, 1.5);              // generic hazard triangle
      p.path('M66 57 L59 68 H64 L61 75 L69 64 H64 Z', PAL.ink);
    } },
    pv_panel: { w: 256, h: 128, kind: 'alpha', draw: function (p) {
      p.rect(0, 0, 256, 128, '#C9D1D8'); p.rect(6, 6, 244, 116, PAL.deep);
      var g = ''; for (var x = 6; x <= 251; x += 30.5) g += 'M' + x + ' 6 V122 '; for (var y = 6; y <= 123; y += 29) g += 'M6 ' + y + ' H250 ';
      p.path(g, 'none', PAL.sky, 2);
    } },
    genset_container: { w: 256, h: 128, kind: 'alpha', draw: function (p) {
      p.rect(0, 0, 256, 128, PAL.olive);
      var c = ''; for (var x = 8; x < 256; x += 8) c += 'M' + x + ' 8 V120 ';
      p.path(c, 'none', '#5E7C04', 2);
      p.rect(0, 0, 256, 8, '#5E7C04'); p.rect(0, 120, 256, 8, '#5E7C04');
      p.rect(24, 30, 70, 56, PAL.forest);
      for (var y = 36; y < 82; y += 7) p.rect(28, y, 62, 3, '#5E7C04');
      p.rect(160, 16, 80, 100, 'none', PAL.forest, 3); p.rect(199, 16, 2, 100, PAL.forest);
      p.rect(186, 60, 4, 16, PAL.lime); p.rect(210, 60, 4, 16, PAL.lime);
    } },
    // ---------------------------------------------------------------- icons (64 x 64)
    icon_gas: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.rect(6, 22, 52, 30, PAL.olive, PAL.forest, 2);
      p.path('M14 28 V46 M20 28 V46 M26 28 V46', 'none', '#FFFFFF', 2);
      p.rect(36, 28, 16, 18, 'none', PAL.forest, 2); p.rect(44, 10, 6, 12, PAL.muted);
      p.rect(6, 52, 52, 4, PAL.forest);
    } },
    icon_pv: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.circle(48, 14, 7, PAL.lime, PAL.olive, 2);
      p.path('M8 52 L18 26 H52 L58 52 Z', PAL.deep, '#2B3A70', 2);
      p.path('M13 39 H55 M29 26 L26 52 M40 26 L42 52', 'none', PAL.sky, 2);
      p.rect(30, 52, 4, 6, PAL.muted);
    } },
    icon_substation: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.rect(8, 16, 48, 40, 'none', PAL.forest, 3);
      p.path('M8 26 H56 M8 46 H56', 'none', PAL.forest, 1.5);
      p.rect(18, 30, 12, 12, PAL.green); p.rect(34, 30, 12, 12, PAL.green);
      p.path('M24 30 V16 M40 30 V16 M24 8 V16 M40 8 V16', 'none', PAL.forest, 2);
    } },
    icon_transformer: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.rect(12, 14, 40, 40, PAL.green);
      p.path('M18 20 H46 M18 25 H46', 'none', '#174A22', 2);
      p.path('M32 30 L42 46 H22 Z', '#E0A100', PAL.ink, 1);
      p.path('M33 33 L29 40 H32 L30 44 L35 38 H32 Z', PAL.ink);
    } },
    icon_ac: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.rect(8, 14, 48, 36, '#D9DDD8', '#9AA39C', 2);
      p.circle(32, 32, 13, PAL.muted); p.path('M32 32 L40 24 M32 32 L28 43 M32 32 L21 27', 'none', PAL.sage, 3);
    } },
    icon_flow_fwd: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.path('M6 32 H44', 'none', PAL.forest, 5); p.path('M40 20 L58 32 L40 44 Z', PAL.forest);
    } },
    icon_flow_rev: { w: 64, h: 64, kind: 'icon', draw: function (p) {
      p.path('M20 32 H58', 'none', '#C62828', 5); p.path('M24 20 L6 32 L24 44 Z', '#C62828');
    } },
    // ---------------------------------------------------------------- screen layout frame (wireframe)
    layout_screen: { w: 1440, h: 1140, kind: 'layout', draw: function (p) {
      function box(x, y, w, h, label, sub, fill) {
        p.rect(x, y, w, h, fill || '#FFFFFF', PAL.line, 2);
        p.text(x + 14, y + 26, label, 16, PAL.forest, 600);
        if (sub) p.text(x + 14, y + 48, sub, 12.5, PAL.muted, 400);
      }
      p.rect(0, 0, 1440, 1140, '#FFFFFF');
      p.rect(40, 24, 56, 56, PAL.sage);  p.text(68, 58, 'logo', 12, PAL.forest, 600, 'middle');
      p.text(112, 46, 'IEEE-33 Bus System under Saudi Load Profiles: 24-Hour DG Location and Size Optimization', 18, PAL.forest, 700);
      p.text(112, 68, 'EEN 499 Senior Project, Section E60 | team | KAU Faculty of Engineering, Rabigh', 12.5, PAL.muted);
      p.rect(1220, 36, 180, 32, '#FFFFFF', PAL.green, 2); p.text(1310, 57, 'Model check: PASS', 12.5, PAL.green, 600, 'middle');
      p.rect(40, 92, 1360, 2, PAL.forest);
      box(40, 110, 1360, 70, 'Time controls and presets', 'Day SWD SWE WWD WWE | hour 1..24 | Play | Nominal (lambda = 1) | No DG, Study 1 DG, Study 2 DGs, Clear');
      box(40, 196, 980, 470, 'Feeder view', '3D | 2D toggle, Reset view, Top view; legend; illustrative-layout label', '#FBFCF8');
      p.rect(70, 270, 920, 340, '#F1F4EA'); p.text(530, 445, 'single-line diagram or 3D district (same state)', 14, PAL.muted, 400, 'middle');
      box(1040, 196, 360, 200, 'DG1 / DG2 slots', 'bus, type, constrained size slider (red, green, purple)');
      box(1040, 412, 360, 120, 'Settings', 'PF, soiling (PV), lower voltage limit');
      box(1040, 548, 360, 118, 'Planning Engine', 'Suggest, progress, top 3, messages');
      for (var i = 0; i < 4; i++) box(40 + i * 345, 684, 325, 110, ['Load', 'Losses', 'Shortfall', 'Reverse flow'][i], 'value, unit, change vs No DG, source tag');
      box(40, 810, 670, 170, 'Chart: hourly loss (No DG vs current)', '');
      box(730, 810, 670, 170, 'Chart: bus voltage profile 1..33', 'dashed limits');
      box(40, 996, 1360, 124, 'Results: before vs after', 'table (No DG | current | Study 2 DGs | change), E_P bars, lowest V over 96 h, P_sub over 96 h, Export CSV');
    } }
  };

  function names() { return Object.keys(ART); }
  function toCanvas(name, opt) {
    var A = ART[name], o = opt || {}, s = o.scale || 2, cv = document.createElement('canvas');
    cv.width = A.w * s; cv.height = A.h * s;
    var ctx = cv.getContext('2d'); ctx.scale(s, s);
    A.draw(CanvasPainter(ctx), o);
    return cv;
  }
  function toSVG(name, opt) {
    var A = ART[name], p = SvgPainter();
    A.draw(p, opt || {});
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + A.w + '" height="' + A.h + '" viewBox="0 0 ' + A.w + ' ' + A.h + '">' + p.out.join('') + '</svg>\n';
  }
  root.TEXTURES = { PAL: PAL, ART: ART, names: names, toCanvas: toCanvas, toSVG: toSVG };
})(typeof window !== 'undefined' ? window : globalThis);
