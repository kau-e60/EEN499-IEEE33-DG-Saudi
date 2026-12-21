/* 2D single-line view of the IEEE 33-bus feeder (SVG, pan/zoom, flow animation).
   Reads only the shared state passed to render(); never computes electrical values itself. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var U = 64;                                     // px per layout unit
  var COL = { under: '#C62828', low: '#E0A100', ok: '#1F5D2B', high: '#6E9EC2', over: '#7B3FA0' };
  var FLOW = { fwd: '#1C5327', rev: '#C62828' };
  var I_REF = 220;                                // A, scale for width/speed (line 1-2 at lambda = 1 carries about 210 A)

  function vClass(v, vLow) {
    if (v < vLow - 1e-9) return 'under';
    if (v < 0.97) return 'low';
    if (v <= 1.03) return 'ok';
    if (v <= 1.05 + 1e-9) return 'high';
    return 'over';
  }

  // Classic layout: main feeder 1..18 left to right; laterals 2-19..22 and 6-26..33 below, 3-23..25 above.
  function layout() {
    var p = {};
    for (var b = 1; b <= 18; b++) p[b] = { x: (b - 1) * U, y: 0 };
    for (b = 19; b <= 22; b++) p[b] = { x: (b - 18) * U, y: 2 * U };
    for (b = 23; b <= 25; b++) p[b] = { x: (b - 21) * U, y: -2 * U };
    for (b = 26; b <= 33; b++) p[b] = { x: (b - 21) * U, y: 4 * U };
    return p;
  }

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function create(svg, opts) {
    var POS = layout();
    var world = el('g', {}, svg);
    var gBase = el('g', {}, world), gFlow = el('g', {}, world), gHit = el('g', {}, world);
    var gBus = el('g', {}, world), gDG = el('g', {}, world), gLbl = el('g', {}, world), gHeat = el('g', {}, world);
    world.insertBefore(gHeat, gBus);                 // heat halos sit behind the bus symbols
    var lines = [], buses = {}, selRing, pulse;

    opts.lines.forEach(function (L, i) {
      var a = POS[L[0]], b = POS[L[1]];
      var d = (a.y === b.y || a.x === b.x) ? 'M' + a.x + ' ' + a.y + ' L' + b.x + ' ' + b.y
        : 'M' + a.x + ' ' + a.y + ' L' + a.x + ' ' + b.y + ' L' + b.x + ' ' + b.y;
      var base = el('path', { d: d, 'class': 's2-base', stroke: '#d3dbc8', 'stroke-width': 7, fill: 'none', 'stroke-linecap': 'round' }, gBase);
      var flow = el('path', { d: d, 'class': 's2-flow', stroke: FLOW.fwd, 'stroke-width': 3, fill: 'none', 'stroke-dasharray': '7 9', 'stroke-linecap': 'round' }, gFlow);
      var hit = el('path', { d: d, stroke: 'transparent', 'stroke-width': 16, fill: 'none', 'class': 'line-hit', 'data-line': i }, gHit);
      lines.push({ base: base, flow: flow, hit: hit, off: 0, speed: 0, dir: 1 });
    });

    for (var b = 1; b <= 33; b++) {
      var p = POS[b], g = el('g', { 'class': 'bus-hit', 'data-bus': b, transform: 'translate(' + p.x + ',' + p.y + ')' }, gBus);
      var shape = b === 1
        ? el('rect', { x: -12, y: -12, width: 24, height: 24, rx: 3, 'class': 's2-slack', fill: '#1C5327', stroke: '#fff', 'stroke-width': 2 }, g)
        : el('circle', { r: 9.5, 'class': 's2-bus', fill: COL.ok, stroke: '#fff', 'stroke-width': 2.2 }, g);
      el('circle', { r: 15, fill: 'transparent' }, g);   // larger hit area
      var above = p.y <= 0;
      var side = b === 3;   // bus 3 has the upward lateral: put its number at the left
      var t = el('text', { x: p.x + (side ? -16 : 0), y: p.y + (side ? -9 : (above ? -17 : 26)), 'text-anchor': side ? 'end' : 'middle', 'class': 'bus-label' }, gLbl);
      t.textContent = b;
      buses[b] = { g: g, shape: shape, label: t };
    }
    selRing = el('circle', { r: 15, fill: 'none', stroke: '#2046A5', 'stroke-width': 2.5, visibility: 'hidden' }, world);
    pulse = el('circle', { r: 15, fill: 'none', stroke: '#C8F832', 'stroke-width': 5, visibility: 'hidden' }, world);

    // ------------------------------------------------------------ render
    function render(st) {
      var now = st.now, vLow = st.vLow;
      now.buses.forEach(function (B) {
        if (B.bus === 1) return;
        var vc = vClass(B.V, vLow);
        buses[B.bus].shape.setAttribute('fill', COL[vc]);
        buses[B.bus].shape.style.fill = 'var(--v-' + vc + ', ' + COL[vc] + ')';   // theme-aware, light colour as fallback
      });
      lines.forEach(function (Ln, i) {
        var f = now.lines && now.lines[i];
        if (!f) { Ln.speed = 0; Ln.flow.setAttribute('visibility', 'hidden'); return; }
        var rev = f.P_MW < -1e-6, ratio = Math.min(1, f.I_A / I_REF);
        Ln.dir = rev ? -1 : 1;
        Ln.speed = Math.abs(f.P_MW) < 1e-3 ? 0 : 12 + 70 * ratio;
        Ln.flow.setAttribute('visibility', Math.abs(f.P_MW) < 1e-3 ? 'hidden' : 'visible');
        Ln.flow.setAttribute('stroke', rev ? FLOW.rev : FLOW.fwd); Ln.flow.classList.toggle('rev', rev);
        Ln.flow.setAttribute('stroke-width', (1.6 + 5 * ratio).toFixed(2));
      });
      // DG markers
      while (gDG.firstChild) gDG.removeChild(gDG.firstChild);
      st.slots.forEach(function (dg, k) {
        if (!dg) return;
        var p = POS[dg.bus], below = p.y <= 0;   // lower rows have their labels below: put the badge above
        var g = el('g', { transform: 'translate(' + (p.x + 10) + ',' + (p.y + (below ? 12 : -38)) + ')', 'class': 'bus-hit', 'data-bus': dg.bus }, gDG);
        el('rect', { x: 0, y: 0, width: 104, height: 26, rx: 5, 'class': 's2-dgbox', fill: '#fff', stroke: '#2046A5', 'stroke-width': 1.5 }, g);
        if (dg.type === 'pv') {
          el('rect', { x: 4, y: 4, width: 20, height: 18, fill: '#6E9EC2', stroke: '#2046A5', 'stroke-width': 1 }, g);
          el('path', { d: 'M4 13 H24 M10.7 4 V22 M17.3 4 V22', stroke: '#fff', 'stroke-width': 1 }, g);
        } else {
          el('rect', { x: 4, y: 6, width: 20, height: 14, fill: '#749805', stroke: '#1C5327', 'stroke-width': 1 }, g);
          el('path', { d: 'M8.5 9 V17 M12.5 9 V17 M16.5 9 V17 M20 9 V17', stroke: '#fff', 'stroke-width': 1.1 }, g);
        }
        var t = el('text', { x: 29, y: 17.5, 'class': 'dg-label' }, g);
        t.textContent = 'DG' + (k + 1) + ' ' + dg.P.toFixed(2) + ' MW';
      });
      // heat map (C4): st.heat = {bus: colour}, a rounded square halo behind each bus
      while (gHeat.firstChild) gHeat.removeChild(gHeat.firstChild);
      if (st.heat) for (var hb in st.heat) {
        var hp = POS[hb];
        el('rect', { x: hp.x - 17, y: hp.y - 17, width: 34, height: 34, rx: 8, 'class': 's2-heat', fill: st.heat[hb], stroke: '#fff', 'stroke-width': 1.5 }, gHeat);
      }
      if (st.sel && POS[st.sel]) {
        selRing.setAttribute('cx', POS[st.sel].x); selRing.setAttribute('cy', POS[st.sel].y);
        selRing.setAttribute('visibility', 'visible');
      } else selRing.setAttribute('visibility', 'hidden');
    }

    // ------------------------------------------------------------ animation (pauses with the tab, rAF)
    var last = 0, running = true;
    function tick(t) {
      if (running) {
        var dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
        last = t;
        if (!svg.closest('.hidden') && !reduced) {
          for (var i = 0; i < lines.length; i++) {
            var Ln = lines[i];
            if (!Ln.speed) continue;
            Ln.off = (Ln.off - Ln.dir * Ln.speed * dt) % 1600;
            Ln.flow.setAttribute('stroke-dashoffset', Ln.off.toFixed(1));
          }
        }
      }
      requestAnimationFrame(tick);
    }
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', function () { running = !document.hidden; last = 0; });

    // ------------------------------------------------------------ pan / zoom (mouse + touch)
    var V = { k: 1, tx: 0, ty: 0 }, fitK = 1;
    function apply() { world.setAttribute('transform', 'translate(' + V.tx.toFixed(1) + ',' + V.ty.toFixed(1) + ') scale(' + V.k.toFixed(4) + ')'); }
    function bbox() { return { x: -40, y: -2 * U - 40, w: 17 * U + 120, h: 6 * U + 90 }; }
    function fit() {
      var r = svg.getBoundingClientRect(); if (!r.width) return;
      var B = bbox();
      fitK = Math.min(r.width / B.w, r.height / B.h);
      V.k = r.width < 600 ? Math.max(fitK, 0.5) : fitK;      // phone: keep labels readable, start at bus 1, pan for the rest
      V.tx = V.k > fitK ? 8 - B.x * V.k : (r.width - B.w * V.k) / 2 - B.x * V.k;
      V.ty = (r.height - B.h * V.k) / 2 - B.y * V.k;
      apply();
    }
    function zoomAt(px, py, f) {
      var k2 = Math.max(fitK * 0.5, Math.min(fitK * 8, V.k * f));
      V.tx = px - (px - V.tx) * (k2 / V.k); V.ty = py - (py - V.ty) * (k2 / V.k); V.k = k2; apply();
    }
    function local(e) { var r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    svg.addEventListener('wheel', function (e) {
      e.preventDefault(); var p = local(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });

    var ptrs = new Map(), downInfo = null, pinch = null;
    svg.addEventListener('pointerdown', function (e) {
      svg.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, local(e));
      if (ptrs.size === 1) {
        var tb = e.target.closest && e.target.closest('[data-bus]');
        downInfo = { p: local(e), moved: false, bus: tb ? +tb.getAttribute('data-bus') : null };
      } else if (ptrs.size === 2) {
        var a = Array.from(ptrs.values());
        pinch = { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
        if (downInfo) downInfo.moved = true;
      }
    });
    svg.addEventListener('pointermove', function (e) {
      var p = local(e);
      if (!ptrs.has(e.pointerId)) { hover(e); return; }
      var prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
      if (ptrs.size === 2 && pinch) {
        var a = Array.from(ptrs.values());
        var d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        var mx = (a[0].x + a[1].x) / 2, my = (a[0].y + a[1].y) / 2;
        zoomAt(mx, my, d / pinch.d); pinch.d = d;
        return;
      }
      if (downInfo && Math.hypot(p.x - downInfo.p.x, p.y - downInfo.p.y) > 4) { downInfo.moved = true; svg.classList.add('panning'); opts.onHover(null); }
      if (downInfo && downInfo.moved) { V.tx += p.x - prev.x; V.ty += p.y - prev.y; apply(); }
    });
    function up(e) {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (ptrs.size === 0) {
        svg.classList.remove('panning');
        if (downInfo && !downInfo.moved) {
          if (downInfo.bus) { var r = svg.getBoundingClientRect(); opts.onBusClick(downInfo.bus, busScreen(downInfo.bus)); }
          else opts.onBackground();
        }
        downInfo = null;
      }
    }
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('pointerleave', function () { if (!ptrs.size) opts.onHover(null); });

    function hover(e) {
      var t = e.target.closest && e.target.closest('[data-bus],[data-line]');
      if (!t) { opts.onHover(null); return; }
      var p = local(e);
      if (t.hasAttribute('data-bus')) opts.onHover({ kind: 'bus', id: +t.getAttribute('data-bus'), x: p.x, y: p.y });
      else opts.onHover({ kind: 'line', id: +t.getAttribute('data-line'), x: p.x, y: p.y });
    }

    function busScreen(b) { return { x: V.tx + POS[b].x * V.k, y: V.ty + POS[b].y * V.k }; }

    function flyTo(b) {
      if (!POS[b]) return;
      var r = svg.getBoundingClientRect();
      var k1 = Math.max(V.k, fitK * 2), from = { k: V.k, tx: V.tx, ty: V.ty };
      var to = { k: k1, tx: r.width / 2 - POS[b].x * k1, ty: r.height / 2 - POS[b].y * k1 };
      var t0 = performance.now();
      (function step(t) {
        var u = Math.min(1, (t - t0) / 450), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        V.k = from.k + (to.k - from.k) * e; V.tx = from.tx + (to.tx - from.tx) * e; V.ty = from.ty + (to.ty - from.ty) * e; apply();
        if (u < 1) requestAnimationFrame(step);
      })(t0);
      pulse.setAttribute('cx', POS[b].x); pulse.setAttribute('cy', POS[b].y); pulse.setAttribute('visibility', 'visible');
      setTimeout(function () { pulse.setAttribute('visibility', 'hidden'); }, 1400);
    }

    if (window.ResizeObserver) new ResizeObserver(function () { fit(); }).observe(svg);
    fit();

    return {
      render: render, fit: fit, flyTo: flyTo, busScreen: busScreen,
      // static copy fitted to the whole feeder (printed report)
      snapshot: function () {
        var c = svg.cloneNode(true), B = bbox(), i = Array.prototype.indexOf.call(svg.children, world);
        c.removeAttribute('id'); c.setAttribute('viewBox', B.x + ' ' + B.y + ' ' + B.w + ' ' + B.h);
        c.setAttribute('preserveAspectRatio', 'xMidYMid meet'); c.setAttribute('class', 'sld-print');
        if (c.children[i]) c.children[i].removeAttribute('transform');
        var wc = c.children[i], hi = Array.prototype.indexOf.call(world.children, gHeat);
        if (wc && wc.children[hi]) wc.children[hi].innerHTML = '';     // the Planning Engine heat map is a screen aid, not printed
        Array.prototype.forEach.call(c.querySelectorAll('[visibility="visible"]'), function (n) { n.setAttribute('visibility', 'hidden'); });
        return c.outerHTML;
      },
      zoom: function (f) { var r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, f); },
      colors: COL, vClass: vClass
    };
  }

  window.View2D = { create: create, vClass: vClass, COLORS: COL };
})();
