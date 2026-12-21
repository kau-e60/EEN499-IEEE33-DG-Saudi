/* App shell: shared state, actions, controls, panels. Every number shown comes from ENGINE (live) or ENGINE.REPORT (tagged). */
(function () {
  'use strict';
  var ENGINE_SRC = document.getElementById('engine-src').textContent;
  var ENGINE = new Function(ENGINE_SRC + '\nreturn ENGINE;')();
  var $ = function (id) { return document.getElementById(id); };
  var PV_NOTE = ENGINE.SOURCES.pv;

  // ------------------------------------------------------------------ state
  var S = {
    view: '2d', day: 'SWE', hour: 16, nominal: false, playing: false,
    slots: [null, null],               // {bus, type: 'gas'|'pv', P}
    pf: 0.95, soiling: 0, vLow: 0.95,
    sel: null,                          // selected bus (popover open)
    now: null, run: null, base: null, baseNow: null, calcMs: 0,
    bounds: [null, null],               // slider guard per slot: {key, res}
    lock: false,
    heat: null                          // {bus: colour} when the Planning Engine heat map is shown
  };
  var listeners = [];

  function opts() { return { pf: S.pf, soiling: S.soiling / 100, vLow: S.vLow }; }
  function activeDGs() { return S.slots.filter(Boolean); }
  function snap(P) { return Math.round(P * 20) / 20; }
  function maxFor(k) {
    var other = S.slots[1 - k] ? S.slots[1 - k].P : 0;
    return Math.min(ENGINE.SIZE.max, Math.floor((ENGINE.SIZE.totalMax - other) * 20 + 1e-9) / 20);
  }

  function recompute() {
    var t0 = performance.now(), o = opts(), d = activeDGs();
    S.run = ENGINE.runAll(d, o);
    S.base = ENGINE.baseRun(o);
    var lam = S.nominal ? 1 : null;
    S.now = ENGINE.point(d, o, S.day, S.hour, lam);
    S.baseNow = ENGINE.point([], o, S.day, S.hour, lam);
    S.calcMs = performance.now() - t0;
    listeners.forEach(function (fn) { fn(S); });
  }
  var pending = false;
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; recompute(); }); }

  // ------------------------------------------------------------------ actions (hooks for Batch 2 story mode)
  var A = {
    state: S, engine: ENGINE, on: function (fn) { listeners.push(fn); },
    setDay: function (d) { if (ENGINE.DAY_IDX[d] == null) return; S.day = d; schedule(); },
    setHour: function (h) { S.hour = Math.max(1, Math.min(24, h | 0)); schedule(); },
    setNominal: function (b) { S.nominal = !!b; schedule(); },
    togglePlay: function () { S.playing ? stopPlay() : startPlay(); },
    placeDG: function (slot, bus, type, P) {
      if (bus < 2 || bus > 33) return;
      var other = S.slots[1 - slot];
      if (other && other.bus === bus) return;                  // one DG per bus
      var prev = S.slots[slot];
      S.slots[slot] = { bus: bus, type: type || (prev ? prev.type : 'gas'), P: 0.1 };
      S.slots[slot].P = Math.min(maxFor(slot), Math.max(ENGINE.SIZE.min, snap(P != null ? P : (prev ? prev.P : 0.5))));
      schedule();
    },
    updateDG: function (slot, patch) {
      var g = S.slots[slot]; if (!g) return;
      if (patch.type) g.type = patch.type;
      if (patch.P != null) g.P = Math.min(maxFor(slot), Math.max(ENGINE.SIZE.min, snap(patch.P)));
      if (patch.bus != null) { A.placeDG(slot, patch.bus, g.type, g.P); return; }
      schedule();
    },
    removeDG: function (slot) { S.slots[slot] = null; schedule(); },
    applyPreset: function (id) {
      var p = ENGINE.PRESETS[id]; if (!p) return;
      S.slots = [null, null];
      p.dgs.forEach(function (g, i) { S.slots[i] = { bus: g.bus, type: g.type, P: g.P }; });
      if (p.pf) S.pf = p.pf;
      if (id === 'clear') { S.pf = 0.95; S.soiling = 0; S.vLow = 0.95; S.day = 'SWE'; S.hour = 16; S.nominal = false; stopPlay(); if (view2d) view2d.fit(); if (view3d) view3d.reset(); }
      S.sel = null; hidePop();
      schedule();
    },
    setView: function (v) {
      S.view = v === '3d' ? '3d' : '2d';
      $('view2d').classList.toggle('hidden', S.view !== '2d');
      $('view3d').classList.toggle('hidden', S.view !== '3d');
      Array.prototype.forEach.call($('view-seg').children, function (b) { b.classList.toggle('on', b.getAttribute('data-view') === S.view); });
      $('top-view').disabled = S.view !== '3d';
      $('view-title').textContent = S.view === '3d' ? 'Illustrative district (3D)' : 'Single-line diagram';
      $('view-hint').textContent = S.view === '3d'
        ? 'Click a building or its transformer to place or edit a DG; hover a bus, building or line for readings; drag to orbit, right-drag to pan; zoom with Ctrl + scroll, pinch, the + and - buttons, or scroll after a click on the view.'
        : 'Click a bus (2 to 33) to place or edit a DG; hover a bus or a line for readings; drag to pan; zoom with Ctrl + scroll, pinch, the + and - buttons, or scroll after a click on the view.';
      $('lite-btn').classList.toggle('hidden', S.view !== '3d');
      hidePop(); showTip(null);
      if (S.view === '3d') ensure3D();
      if (view3d) view3d.setActive(S.view === '3d');
      if (S.view === '2d' && view2d) view2d.fit();
      schedule();
    },
    flyTo: function (bus) { if (S.view === '2d' && view2d) view2d.flyTo(bus); else if (view3d) view3d.flyTo(bus); },
    setPF: function (pf) { S.pf = +pf; schedule(); },
    setSoiling: function (pct) { S.soiling = Math.max(0, Math.min(50, +pct)); schedule(); },
    setVLow: function (v) { S.vLow = +v; schedule(); }
  };
  window.APP = A;

  var playTimer = null;
  function startPlay() { S.playing = true; playTimer = setInterval(function () { S.hour = S.hour % 24 + 1; schedule(); }, 900); schedule(); }
  function stopPlay() { S.playing = false; if (playTimer) clearInterval(playTimer); playTimer = null; }

  // ------------------------------------------------------------------ formatting
  function f(x, d) { return (x == null || !isFinite(x)) ? 'n/a' : x.toFixed(d); }
  function hl(h) { return ENGINE.hourLabel(h); }
  function dayName(id) { return ENGINE.DAYS[ENGINE.DAY_IDX[id]].name; }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function typeName(t) { return t === 'pv' ? 'Solar PV' : 'Gas engine'; }

  // ------------------------------------------------------------------ 2D view
  var tip = $('tip'), pop = $('dg-pop'), vp = $('vwrap');
  var view2d = window.View2D.create($('sld'), {
    lines: ENGINE.LINES,
    onBusClick: function (bus, pt) { openPop(bus, pt); },
    onBackground: function () { hidePop(); },
    onHover: function (h) { showTip(h); }
  });

  // ------------------------------------------------------------------ 3D view (created on first use; same state S)
  var view3d = null, view3dError = null;
  function ensure3D() {
    if (view3d || view3dError) return;
    try {
      var loads = {};
      ENGINE.LINES.forEach(function (L) { loads[L[1]] = [L[4], L[5]]; });
      view3d = window.View3D.create($('view3d'), {
        lines: ENGINE.LINES, loads: loads,
        onBusClick: function (bus, pt) { if (bus === 1) { showTip({ kind: 'bus', id: 1, x: pt.x, y: pt.y }); return; } openPop(bus, pt); },
        onBackground: function () { hidePop(); },
        onHover: function (h) { showTip(h); },
        onLite: function (on, why, fps) {
          $('lite-btn').classList.toggle('on', on); $('lite-btn').setAttribute('aria-pressed', on ? 'true' : 'false');
          if (why === 'auto') {
            var t = $('toast3d'); t.textContent = 'Switched to Lite 3D: ' + fps.toFixed(0) + ' fps measured (below 30). Press Lite 3D to return.';
            t.classList.remove('hidden'); setTimeout(function () { t.classList.add('hidden'); }, 5000);
          }
        }
      });
    } catch (err) {
      view3dError = err;
      $('view3d').insertAdjacentHTML('afterbegin', '<div class="placeholder">3D view unavailable in this browser (WebGL): ' + esc(err.message) + '. The 2D view shows the same results.</div>');
    }
  }

  function busTip(b) {
    var B = S.now.buses[b - 1], o = '<b>Bus ' + b + (b === 1 ? ' (substation, slack)' : '') + '</b><br>';
    o += '<span class="k">V</span> ' + f(B.V, 4) + ' p.u. <span class="k">angle</span> ' + f(B.angle_deg, 2) + '&deg;<br>';
    if (b === 1) {
      o += '<span class="k">P_sub</span> ' + f(S.now.psub_MW, 3) + ' MW, <span class="k">Q_sub</span> ' + f(S.now.qsub_MVAr, 3) + ' MVAr';
      if (S.now.psub_MW < 0) o += '<br><span style="color:#C62828">Reverse flow to the grid</span>';
      return o;
    }
    o += '<span class="k">Load</span> ' + f(B.P_kW, 1) + ' kW, ' + f(B.Q_kVAr, 1) + ' kVAr';
    B.dg.forEach(function (g) {
      o += '<br><span class="k">DG</span> ' + typeName(g.type) + ' ' + f(g.rated_MW, 2) + ' MW rated; now ' + f(g.P_MW, 3) + ' MW, ' + f(g.Q_MVAr, 3) + ' MVAr';
      if (g.type === 'pv') o += '<br><span class="assumed">PV: ' + PV_NOTE + '</span>';
    });
    if (!B.dg.length) o += '<br><span class="k">Click to place a DG</span>';
    return o;
  }
  function lineTip(i) {
    var L = S.now.lines && S.now.lines[i];
    if (!L) return '<b>Line</b><br>Power flow did not converge';
    var o = '<b>Line ' + L.from + '-' + L.to + '</b> (branch ' + L.line + ')<br>';
    o += '<span class="k">P</span> ' + f(L.P_MW, 3) + ' MW <span class="k">Q</span> ' + f(L.Q_MVAr, 3) + ' MVAr<br>';
    o += '<span class="k">I</span> ' + f(L.I_A, 1) + ' A <span class="k">S</span> ' + f(L.S_MVA, 3) + ' MVA<br>';
    o += '<span class="k">Loss</span> ' + f(L.loss_kW, 2) + ' kW, ' + f(L.lossQ_kVAr, 2) + ' kVAr';
    if (L.P_MW < -1e-6) o += '<br><span style="color:#C62828">Reverse: power flows toward the substation</span>';
    o += '<br><span class="k">Thermal loading: not evaluated (RATE_A = 0)</span>';
    return o;
  }
  var lastHover = null;
  function showTip(h) {
    lastHover = h;
    if (!h || !S.now) { tip.classList.add('hidden'); return; }
    tip.innerHTML = h.kind === 'bus' ? busTip(h.id) : lineTip(h.id);
    tip.classList.remove('hidden');
    var W = vp.clientWidth, H = vp.clientHeight, tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = h.x + 14, y = h.y + 14;
    if (x + tw > W - 4) x = h.x - tw - 14;
    if (y + th > H - 4) y = h.y - th - 14;
    tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px';
  }

  // ------------------------------------------------------------------ DG popover
  function slotAt(bus) { for (var k = 0; k < 2; k++) if (S.slots[k] && S.slots[k].bus === bus) return k; return -1; }
  function openPop(bus, pt) {
    S.sel = bus; showTip(null);
    renderPop();
    pop.classList.remove('hidden');
    var W = vp.clientWidth, H = vp.clientHeight, pw = pop.offsetWidth, ph = pop.offsetHeight;
    var x = pt.x + 18, y = pt.y - 20;
    if (x + pw > W - 6) x = pt.x - pw - 18;
    if (y + ph > H - 6) y = H - ph - 6;
    pop.style.left = Math.max(6, x) + 'px'; pop.style.top = Math.max(6, y) + 'px';
    schedule();
  }
  function hidePop() { pop.classList.add('hidden'); if (S.sel != null) { S.sel = null; schedule(); } }
  function renderPop() {
    var bus = S.sel; if (bus == null) return;
    var k = slotAt(bus), B = S.now ? S.now.buses[bus - 1] : null, h = '<button class="x" data-act="close" aria-label="Close">&times;</button>';
    h += '<h3>Bus ' + bus + '</h3>';
    if (B) h += '<div class="src">V ' + f(B.V, 4) + ' p.u. &middot; load ' + f(B.P_kW, 1) + ' kW / ' + f(B.Q_kVAr, 1) + ' kVAr <span class="tag">live</span></div>';
    if (bus === 1) {
      h += '<div class="note">Bus 1 is the substation (slack, 1.0 p.u.). DGs go on buses 2 to 33.</div>';
    } else if (k >= 0) {
      var g = S.slots[k];
      h += '<div class="row"><b>DG' + (k + 1) + '</b><div class="seg" data-slot="' + k + '"><button data-type="gas" class="' + (g.type === 'gas' ? 'on' : '') + '">Gas engine</button><button data-type="pv" class="' + (g.type === 'pv' ? 'on' : '') + '">Solar PV</button></div></div>';
      h += '<div class="row"><input type="range" min="0.10" max="3.00" step="0.05" value="' + g.P + '" data-size="' + k + '" style="flex:1"><b class="mw" data-mw="' + k + '">' + g.P.toFixed(2) + ' MW</b></div>';
      h += '<div class="note">Max for this slot now: ' + maxFor(k).toFixed(2) + ' MW (total 3.715 MW).</div>';
      if (g.type === 'pv') h += '<div class="row"><span class="assumed">PV: ' + PV_NOTE + '</span></div>';
      h += '<div class="row"><button class="btn small" data-act="remove" data-slot="' + k + '">Remove DG' + (k + 1) + '</button></div>';
    } else {
      [0, 1].forEach(function (s) {
        var cur = S.slots[s];
        h += '<div class="row"><button class="btn small' + (s === 0 ? ' primary' : '') + '" data-act="place" data-slot="' + s + '">' +
          (cur ? 'Move DG' + (s + 1) + ' here (now bus ' + cur.bus + ')' : 'Place DG' + (s + 1) + ' here') + '</button></div>';
      });
    }
    pop.innerHTML = h;
  }
  pop.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    var act = t.getAttribute('data-act'), slot = +(t.getAttribute('data-slot') || (t.parentNode.getAttribute && t.parentNode.getAttribute('data-slot')));
    if (act === 'close') { hidePop(); return; }
    if (act === 'remove') { A.removeDG(slot); requestAnimationFrame(renderPop); return; }
    if (act === 'place') { A.placeDG(slot, S.sel, null, null); requestAnimationFrame(renderPop); return; }
    var ty = t.getAttribute('data-type');
    if (ty) { A.updateDG(+t.parentNode.getAttribute('data-slot'), { type: ty }); requestAnimationFrame(renderPop); }
  });
  pop.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-size'); if (k == null) return;
    A.updateDG(+k, { P: +e.target.value });
    var g = S.slots[+k]; if (g) { e.target.value = g.P; pop.querySelector('[data-mw="' + k + '"]').textContent = g.P.toFixed(2) + ' MW'; }
  });
  pop.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hidePop(); });

  // ------------------------------------------------------------------ DG slot cards
  function renderSlots() {
    var box = $('dg-slots'), h = '';
    [0, 1].forEach(function (k) {
      var g = S.slots[k], busOpts = '';
      for (var b = 2; b <= 33; b++) busOpts += '<option value="' + b + '"' + (g && g.bus === b ? ' selected' : '') + '>Bus ' + b + '</option>';
      if (!g) {
        h += '<div class="slot empty"><div class="hd"><b>DG' + (k + 1) + '</b><span>empty</span></div>' +
          '<div class="note">Click a bus in the view, or pick one: <select data-addbus="' + k + '"><option value="">bus</option>' + busOpts + '</select></div></div>';
        return;
      }
      var out = S.now ? S.now.buses[g.bus - 1].dg[0] : null;
      h += '<div class="slot"><div class="hd"><b>DG' + (k + 1) + '</b><select data-bus="' + k + '">' + busOpts + '</select>' +
        '<div class="seg" data-slot="' + k + '"><button data-type="gas" class="' + (g.type === 'gas' ? 'on' : '') + '">Gas</button><button data-type="pv" class="' + (g.type === 'pv' ? 'on' : '') + '">PV</button></div>' +
        '<button class="btn small" data-locate="' + g.bus + '" title="Show this bus in the view">Find</button>' +
        '<button class="btn small" data-remove="' + k + '" title="Remove">&times;</button></div>' +
        '<div class="size"><div class="trk"><div class="band pending" data-band="' + k + '"></div><input type="range" min="0.10" max="3.00" step="0.05" value="' + g.P + '" data-size="' + k + '" aria-label="DG' + (k + 1) + ' size (MW)"></div><span class="mw">' + g.P.toFixed(2) + ' MW</span></div>' +
        '<div class="bandinfo" data-bandinfo="' + k + '">Checking limits over 96 h...</div>' +
        '<div class="out">' + typeName(g.type) + '; output now ' + (out ? f(out.P_MW, 3) + ' MW, ' + f(out.Q_MVAr, 3) + ' MVAr' : 'n/a') + ' (PF ' + S.pf.toFixed(2) + '); SADC class ' + ENGINE.sadcClass(g.P) + '</div>' +
        (g.type === 'pv' ? '<div class="out"><span class="assumed">PV: ' + PV_NOTE + '; soiling ' + S.soiling + ' %</span></div>' : '') +
        '</div>';
    });
    if (box.getAttribute('data-sig') !== sigSlots()) { box.innerHTML = h; box.setAttribute('data-sig', sigSlots()); paintBands(); }
    else {   // update only values (keeps the slider being dragged)
      [0, 1].forEach(function (k) {
        var g = S.slots[k]; if (!g) return;
        var mw = box.querySelector('[data-size="' + k + '"]');
        if (mw && document.activeElement !== mw) mw.value = g.P;
        if (mw) mw.parentNode.nextElementSibling.textContent = g.P.toFixed(2) + ' MW';
        var outs = box.querySelectorAll('.slot')[k].querySelectorAll('.out');
        var tmp = document.createElement('div'); tmp.innerHTML = h;
        var nOuts = tmp.querySelectorAll('.slot')[k].querySelectorAll('.out');
        for (var i = 0; i < outs.length; i++) if (nOuts[i]) outs[i].innerHTML = nOuts[i].innerHTML;
      });
    }
  }
  function sigSlots() { return JSON.stringify(S.slots.map(function (g) { return g ? [g.bus, g.type] : null; })) + S.soiling + S.pf; }
  var slotsBox = $('dg-slots');
  slotsBox.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-size');
    if (k != null) {
      var v = +e.target.value, B = freshBounds(+k);
      if (S.lock && B && B.feasible) { v = Math.max(B.pMin, Math.min(B.pMax, v)); e.target.value = v; }
      A.updateDG(+k, { P: v });
    }
  });
  slotsBox.addEventListener('change', function (e) {
    var t = e.target;
    if (t.hasAttribute('data-bus')) A.updateDG(+t.getAttribute('data-bus'), { bus: +t.value });
    if (t.hasAttribute('data-addbus') && t.value) A.placeDG(+t.getAttribute('data-addbus'), +t.value, 'gas', 0.5);
    if (t.hasAttribute('data-size')) { var g = S.slots[+t.getAttribute('data-size')]; if (g) t.value = g.P; }
  });
  slotsBox.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-remove')) A.removeDG(+t.getAttribute('data-remove'));
    else if (t.hasAttribute('data-locate')) A.flyTo(+t.getAttribute('data-locate'));
    else if (t.hasAttribute('data-snap')) { var B = freshBounds(+t.getAttribute('data-snap')); if (B && B.pMin != null) A.updateDG(+t.getAttribute('data-snap'), { P: B.pMin }); }
    else if (t.getAttribute('data-type')) A.updateDG(+t.parentNode.getAttribute('data-slot'), { type: t.getAttribute('data-type') });
  });

  // ------------------------------------------------------------------ controls
  $('day-seg').addEventListener('click', function (e) { var d = e.target.getAttribute('data-day'); if (d) A.setDay(d); });
  $('hour').addEventListener('input', function (e) { A.setHour(+e.target.value); });
  $('play').addEventListener('click', function () { A.togglePlay(); });
  $('nominal').addEventListener('click', function () { A.setNominal(!S.nominal); });
  document.querySelectorAll('[data-preset]').forEach(function (b) { b.addEventListener('click', function () { A.applyPreset(b.getAttribute('data-preset')); }); });
  $('view-seg').addEventListener('click', function (e) { var v = e.target.getAttribute('data-view'); if (v) A.setView(v); });
  function cur() { return S.view === '3d' && view3d ? view3d : view2d; }
  $('zoom-in').addEventListener('click', function () { cur().zoom(1.3); });
  $('zoom-out').addEventListener('click', function () { cur().zoom(1 / 1.3); });
  $('reset-view').addEventListener('click', function () { if (S.view === '3d' && view3d) view3d.reset(); else view2d.fit(); });
  $('top-view').addEventListener('click', function () { if (view3d) view3d.top(); });
  $('pf-seg').addEventListener('click', function (e) { var p = e.target.getAttribute('data-pf'); if (p) A.setPF(p); });
  $('vlow-seg').addEventListener('click', function (e) { var v = e.target.getAttribute('data-vlow'); if (v) A.setVLow(v); });
  $('soiling').addEventListener('input', function (e) { A.setSoiling(e.target.value); });

  function segOn(id, attr, val) {
    Array.prototype.forEach.call($(id).children, function (b) { b.classList.toggle('on', String(b.getAttribute(attr)) === String(val)); });
  }

  // ------------------------------------------------------------------ panels
  function renderControls() {
    segOn('day-seg', 'data-day', S.day);
    segOn('pf-seg', 'data-pf', S.pf === 1 ? '1' : '0.95');
    segOn('vlow-seg', 'data-vlow', S.vLow.toFixed(2));
    $('hour').value = S.hour;
    var lam = S.nominal ? 1 : ENGINE.lambda(S.day, S.hour);
    $('hour-val').textContent = hl(S.hour) + '  \u03BB = ' + lam.toFixed(4);
    $('hour').disabled = false;
    $('play').textContent = S.playing ? 'Pause' : 'Play';
    $('nominal').classList.toggle('on', S.nominal);
    $('soiling').value = S.soiling; $('soiling-val').textContent = S.soiling + ' %';
    $('view-title').textContent = (S.view === '2d' ? 'Single-line diagram' : '3D district view') + ', ' + dayName(S.day) + ' ' + hl(S.hour) +
      (S.nominal ? ' (nominal IEEE load, \u03BB = 1)' : '');
  }

  function renderLegend() {
    var C = window.View2D.COLORS;
    $('legend').innerHTML =
      '<span><span class="sw" style="background:var(--v-under, ' + C.under + ')"></span>V &lt; ' + S.vLow.toFixed(2) + '</span>' +
      (S.vLow < 0.97 ? '<span><span class="sw" style="background:var(--v-low, ' + C.low + ')"></span>' + S.vLow.toFixed(2) + ' to 0.97</span>' : '') +
      '<span><span class="sw" style="background:var(--v-ok, ' + C.ok + ')"></span>0.97 to 1.03</span>' +
      '<span><span class="sw" style="background:var(--v-high, ' + C.high + ')"></span>1.03 to 1.05</span>' +
      '<span><span class="sw" style="background:var(--v-over, ' + C.over + ')"></span>&gt; 1.05</span>' +
      '<span><span class="ln"></span>real power flow (width and speed by current)</span>' +
      '<span><span class="ln rev"></span>reverse flow toward substation</span>';
  }

  function renderNow() {
    var n = S.now, m = S.run.metrics;
    var w = [];
    if (!n.conv) w.push('Power flow did not converge at this hour: this design is rejected (' + dayName(S.day) + ' ' + hl(S.hour) + ').');
    if (!m.converged) w.push('Non-converged points over 96 h: ' + m.nonconv.map(function (p) { return p.day + ' ' + hl(p.h); }).join(', ') + '. Design rejected.');
    $('warn').innerHTML = w.map(esc).join('<br>');
    $('warn').classList.toggle('hidden', !w.length);
  }

  A.on(function () {
    renderControls(); renderLegend(); renderSlots(); renderNow();
    guardTick(); paintBands(); renderPlanner();
    view2d.render(S);
    if (view3d && S.view === '3d') view3d.render(S);
    if (!pop.classList.contains('hidden') && S.sel != null && !pop.contains(document.activeElement)) renderPop();
    if (lastHover) showTip(lastHover);
  });

  // ------------------------------------------------------------------ C4: slider guard (worker, 150 ms debounce)
  function boundsKey(k) {
    var g = S.slots[k], o = S.slots[1 - k];
    if (!g) return null;
    return JSON.stringify([g.bus, g.type, o ? [o.bus, o.type, o.P] : null, S.pf, S.soiling, S.vLow]);
  }
  function freshBounds(k) { var B = S.bounds[k]; return B && B.res && B.key === boundsKey(k) && !B.res.error ? B.res : null; }
  var guardTimer = null;
  function guardTick() {
    var need = [0, 1].filter(function (k) { var key = boundsKey(k); return key && (!S.bounds[k] || S.bounds[k].key !== key); });
    if (!need.length) return;
    need.forEach(function (k) { S.bounds[k] = { key: boundsKey(k), res: null }; });
    clearTimeout(guardTimer);
    guardTimer = setTimeout(function () {
      [0, 1].forEach(function (k) {
        var key = boundsKey(k); if (!key || (S.bounds[k] && S.bounds[k].res)) return;
        var g = S.slots[k], o = S.slots[1 - k], dgs = [g].concat(o ? [o] : []);
        window.PLANNER.bounds(dgs, 0, opts(), function (res) {
          if (boundsKey(k) !== key) return;                 // stale
          S.bounds[k] = { key: key, res: res };
          if (S.lock && res && res.feasible && S.slots[k] && (S.slots[k].P < res.pMin || S.slots[k].P > res.pMax))
            A.updateDG(k, { P: Math.max(res.pMin, Math.min(res.pMax, S.slots[k].P)) });
          paintBands();
        });
      });
    }, 150);
  }
  function pct(P) { return Math.max(0, Math.min(100, (P - ENGINE.SIZE.min) / (ENGINE.SIZE.max - ENGINE.SIZE.min) * 100)); }
  function seg(cls, a, b) { return b > a ? '<i class="' + cls + '" style="left:' + pct(a).toFixed(2) + '%;width:' + (pct(b) - pct(a)).toFixed(2) + '%"></i>' : ''; }
  function wherePt(w) { return 'bus ' + w.bus + ', ' + dayName(w.day) + ' ' + hl(w.h) + ' (V = ' + f(w.v, 4) + ' p.u.)'; }
  function paintBands() {
    [0, 1].forEach(function (k) {
      var g = S.slots[k], band = slotsBox.querySelector('[data-band="' + k + '"]'), info = slotsBox.querySelector('[data-bandinfo="' + k + '"]');
      if (!g || !band || !info) return;
      var mw = band.parentNode.parentNode.querySelector('.mw');
      var B = S.bounds[k], r = B && B.key === boundsKey(k) ? B.res : null;
      mw.className = 'mw';
      if (!r) { band.classList.add('pending'); info.innerHTML = 'Checking limits over 96 h...'; return; }
      band.classList.remove('pending');
      if (r.error) { band.innerHTML = ''; info.innerHTML = '<span class="bad">Limit check failed: ' + esc(r.error) + '</span>'; return; }
      var lo = ENGINE.SIZE.min - 0.025, top = r.gridMax + 0.025, end = ENGINE.SIZE.max + 0.025, h = '', st;
      if (r.fail && r.fail.kind === 'total') {
        band.innerHTML = seg('b-grey', lo, end);
        info.innerHTML = '<span class="bad">' + esc(r.fail.msg) + '</span>'; return;
      }
      if (r.feasible) {
        h = seg('b-red', lo, r.pMin - 0.025) + seg('b-green', r.pMin - 0.025, r.pMax + 0.025) + seg('b-purple', r.pMax + 0.025, top) + seg('b-grey', top, end);
        st = g.P < r.pMin - 1e-9 ? 'red' : (g.P > r.pMax + 1e-9 ? 'purple' : 'green');
        mw.classList.add('st-' + st);
        info.innerHTML = 'Band <b>' + r.pMin.toFixed(2) + ' to ' + r.pMax.toFixed(2) + ' MW</b>: ' +
          (st === 'green' ? 'size inside' : (st === 'red' ? '<span class="bad">below P_min</span>' : '<span class="bad">above P_max</span>')) +
          ' <span class="tag">computed</span> <button class="ibtn" data-xp="xp-band-' + k + '" aria-label="Explain: feasible band of DG' + (k + 1) + '">i</button>' +
          '<span class="xp" id="xp-band-' + k + '" data-title="Feasible band, DG' + (k + 1) + ' at bus ' + g.bus + '">P_min ' + r.pMin.toFixed(2) + ' MW to P_max ' + r.pMax.toFixed(2) + ' MW: every bus stays at or above ' + S.vLow.toFixed(2) + ' p.u. and none goes above 1.05 p.u. in all 96 h, with the other DG fixed as set. Below P_min the lower limit is missed in some hour; above P_max a bus rises above 1.05 p.u.</span>' +
          '<br><button class="btn small" data-snap="' + k + '"' + (Math.abs(g.P - r.pMin) < 1e-9 ? ' disabled' : '') + '>Snap to minimum (' + r.pMin.toFixed(2) + ' MW)</button>';
      } else {
        var w = r.worst || r.fail;
        if (r.fail && r.fail.kind === 'over') h = seg('b-red', lo, r.pMin != null ? r.pMin - 0.025 : lo) + seg('b-purple', r.pMin != null ? r.pMin - 0.025 : lo, top);
        else h = seg('b-red', lo, top);
        h += seg('b-grey', top, end);
        mw.classList.add('st-red');
        info.innerHTML = '<span class="bad">No feasible size at this bus</span> (with the other DG as set, up to ' + r.gridMax.toFixed(2) + ' MW). ' +
          (r.fail && r.fail.kind === 'nonconv' ? 'Power flow does not converge at ' + dayName(r.fail.day) + ' ' + hl(r.fail.h) + '.'
            : (r.fail && r.fail.kind === 'over' ? 'Before the lower limit is met everywhere, a bus rises above 1.05 p.u.: worst ' : 'Even at ' + f(r.failAt, 2) + ' MW the lower limit is missed: worst ') + wherePt(w) + '.') +
          ' <span class="tag">computed</span>';
      }
      band.innerHTML = h;
    });
  }
  $('lock').addEventListener('change', function (e) {
    S.lock = e.target.checked;
    if (S.lock) [0, 1].forEach(function (k) { var B = freshBounds(k), g = S.slots[k]; if (g && B && B.feasible) A.updateDG(k, { P: Math.max(B.pMin, Math.min(B.pMax, g.P)) }); });
  });

  // ------------------------------------------------------------------ C4: Planning Engine (Suggest)
  var PL = { t: ['gas', 'gas'], running: false, p: 0, stage: '', res: null, key: null, heat: false, heatWanted: true, compare: false, sig: '' };
  var STUDY = ENGINE.PRESETS.study2;
  function plKey() { return JSON.stringify([PL.t[0], PL.t[1], S.pf, S.soiling, S.vLow]); }
  function plFresh() { return PL.res && PL.key === plKey(); }
  var STAGE = { A: 'Stage A: critical-hour screen of all bus pairs', B: 'Stage B: 96-hour verification', C: 'Stage C: refinement and per-bus heat map', done: 'Finishing', 'main thread': 'Running on the main thread' };
  function setProgress(p, stage) {
    PL.p = p; PL.stage = stage;
    $('pl-bar').style.width = (100 * p).toFixed(1) + '%';
    $('pl-stage').textContent = (STAGE[stage] || stage) + ', ' + Math.round(100 * p) + ' %';
  }
  function runSuggest() {
    if (PL.running) return;
    PL.running = true; PL.res = null; PL.err = null; PL.compare = false; setHeat(false);
    var o = opts(); o.type1 = PL.t[0]; o.type2 = PL.t[1];
    var key = plKey(), t0 = performance.now();
    $('pl-prog').classList.remove('hidden'); setProgress(0, 'A');
    window.PLANNER.suggest(o, setProgress, function (res) {
      PL.running = false; $('pl-prog').classList.add('hidden');
      if (res && res.error) { PL.err = res.error; }
      else { PL.res = res; PL.key = key; PL.wall = performance.now() - t0; if (res.feasible && PL.heatWanted) setHeat(true); }
      renderPlanner(true); schedule();
    });
    renderPlanner(true);
  }
  function cancelSuggest() { if (window.PLANNER.cancel()) { PL.running = false; PL.err = 'Cancelled.'; $('pl-prog').classList.add('hidden'); renderPlanner(true); } }

  // heat map: each bus coloured by the smallest total of any feasible design that uses it
  var HEAT = ['#1C5327', '#4F7A2A', '#749805', '#A9C25E', '#DCE6B8'], HEAT_NONE = '#B8BDB5';
  function heatScale(perBus) {
    var vals = [];
    for (var b = 2; b <= 33; b++) if (perBus[b] && perBus[b].total != null && vals.indexOf(perBus[b].total) < 0) vals.push(perBus[b].total);
    vals.sort(function (a, b) { return a - b; });
    var bins = [];
    if (vals.length <= HEAT.length) bins = vals.map(function (v) { return [v, v]; });
    else for (var i = 0; i < HEAT.length; i++) {
      var a = vals[Math.floor(i * vals.length / HEAT.length)], z = vals[Math.floor((i + 1) * vals.length / HEAT.length) - 1];
      bins.push([a, z]);
    }
    function col(v) { if (v == null) return HEAT_NONE; for (var i = 0; i < bins.length; i++) if (v <= bins[i][1] + 1e-9) return HEAT[i]; return HEAT[HEAT.length - 1]; }
    return { bins: bins, col: col };
  }
  function setHeat(on) {
    PL.heat = !!on && plFresh() && PL.res.feasible;
    if (!PL.heat) { S.heat = null; $('heat-legend').classList.add('hidden'); schedule(); return; }
    var sc = heatScale(PL.res.perBus), map = {};
    for (var b = 2; b <= 33; b++) map[b] = sc.col(PL.res.perBus[b].total);
    S.heat = map;
    var hl2 = '<span><b>Heat map</b> (Planning Engine, ' + PL.t.map(typeName).join(' + ') + '): smallest feasible total using the bus</span>';
    sc.bins.forEach(function (bn, i) { hl2 += '<span><span class="heat-sw" style="background:' + HEAT[i] + '"></span>' + (bn[0] === bn[1] ? bn[0].toFixed(2) : bn[0].toFixed(2) + ' to ' + bn[1].toFixed(2)) + ' MW</span>'; });
    hl2 += '<span><span class="heat-sw" style="background:' + HEAT_NONE + '"></span>no feasible design</span>';
    $('heat-legend').innerHTML = hl2; $('heat-legend').classList.remove('hidden');
    schedule();
  }

  function msg(cls, html) { return '<div class="pl-msg ' + cls + '">' + html + '</div>'; }
  function designText(d) { return d.buses.map(function (b, i) { return 'bus ' + b + ' ' + (d.types[i] === 'pv' ? 'PV' : 'gas') + ' ' + d.sizes[i].toFixed(2) + ' MW'; }).join(' + '); }
  function dgsDesign(list) { return { buses: list.map(function (g) { return g.bus; }), types: list.map(function (g) { return g.type; }), sizes: list.map(function (g) { return g.P; }) }; }
  function dgsTotal(list) { return list.reduce(function (a, g) { return a + g.P; }, 0); }
  function plMessages() {
    var m = S.run && S.run.metrics, base = S.base && S.base.metrics, d = activeDGs(), out = '';
    if (!m) return '';
    var tot = d.reduce(function (a, g) { return a + g.P; }, 0);
    if (!m.converged) out += msg('bad', 'Current design: power flow does not converge in ' + m.nonconv.length + ' of 96 points. Rejected.');
    else if (m.band) out += msg('ok', 'Current design ' + (d.length ? '(' + tot.toFixed(2) + ' MW total)' : '(no DG)') + ' keeps every bus between ' + S.vLow.toFixed(2) + ' and 1.05 p.u. in all 96 h. Worst V_min ' + f(m.worstVmin.v, 4) + ' p.u. at bus ' + m.worstVmin.bus + ', ' + dayName(m.worstVmin.day) + ' ' + hl(m.worstVmin.h) + '.');
    else {
      var t = 'Current design ' + (d.length ? '(' + tot.toFixed(2) + ' MW total)' : '(no DG)') + ' fails the hard filter: ';
      if (m.uvbh > 0) t += m.uvbh + ' bus-hours below ' + S.vLow.toFixed(2) + ' p.u.; worst V_min ' + f(m.worstVmin.v, 4) + ' at bus ' + m.worstVmin.bus + ', ' + dayName(m.worstVmin.day) + ' ' + hl(m.worstVmin.h) + '. ';
      if (m.obh > 0) t += m.obh + ' bus-hours above 1.05 p.u.; worst ' + f(m.worstVmax.v, 4) + ' at bus ' + m.worstVmax.bus + ', ' + dayName(m.worstVmax.day) + ' ' + hl(m.worstVmax.h) + '.';
      out += msg('bad', t);
    }
    if (d.length && base) out += msg('', 'Losses: J_P ' + f(m.J_P, 4) + ' MWh/day vs ' + f(base.J_P, 4) + ' with no DG (R_P ' + f((base.J_P - m.J_P) / base.J_P * 100, 2) + ' %).');
    if (m.reverseFlow) out += msg('flag', 'Flag: reverse flow at the substation, min P_sub ' + f(m.minPsub.v, 3) + ' MW at ' + dayName(m.minPsub.day) + ' ' + hl(m.minPsub.h) + '.');
    d.forEach(function (g, i) { if (ENGINE.sadcClass(g.P) === 'A2') out += msg('flag', 'Flag: the DG at bus ' + g.bus + ' (' + g.P.toFixed(2) + ' MW) is SADC class A2 (2 to 10 MW).'); });
    if (plFresh() && PL.res.feasible && d.length) {
      var best = PL.res.top[0], gap = tot - best.total;
      out += msg(gap > 1e-9 ? 'flag' : 'ok', Math.abs(gap) < 1e-9 ? 'Current total equals the Suggest #1 minimum (' + best.total.toFixed(2) + ' MW).'
        : (gap > 0 ? 'Current total is ' + gap.toFixed(2) + ' MW above the Suggest #1 minimum of ' + best.total.toFixed(2) + ' MW.' : 'Current total is ' + (-gap).toFixed(2) + ' MW below the Suggest #1 minimum of ' + best.total.toFixed(2) + ' MW, so it cannot pass the hard filter with these types and settings.'));
    }
    return out;
  }
  function compareTable() {
    var d1 = PL.res.top[0], st = ENGINE.runAll(STUDY.dgs, opts()).metrics, cur = S.run.metrics, base = S.base.metrics;
    function rp(m) { return f((base.J_P - m.J_P) / base.J_P * 100, 2) + ' %'; }
    function vm(m) { return f(m.worstVmin.v, 4) + ' (bus ' + m.worstVmin.bus + ', ' + m.worstVmin.day + ' ' + hl(m.worstVmin.h) + ')'; }
    function ps(m) { return f(m.minPsub.v, 3) + ' (' + m.minPsub.day + ' ' + hl(m.minPsub.h) + ')'; }
    var curTot = activeDGs().reduce(function (a, g) { return a + g.P; }, 0);
    var rows = [
      ['Design', designText(dgsDesign(STUDY.dgs)), designText(d1), activeDGs().length ? designText(dgsDesign(activeDGs())) : 'no DG'],
      ['Total (MW)', dgsTotal(STUDY.dgs).toFixed(2), d1.total.toFixed(2), curTot.toFixed(2)],
      ['J_P (MWh/day)', f(st.J_P, 4), f(d1.J_P, 4), f(cur.J_P, 4)],
      ['R_P vs No DG', rp(st), f(d1.R_P, 2) + ' %', rp(cur)],
      ['Weighted VD (p.u.)', f(st.VD, 4), f(d1.VD, 4), f(cur.VD, 4)],
      ['Worst V_min (p.u.)', vm(st), vm(d1.metrics), vm(cur)],
      ['Band in all 96 h', st.band ? 'PASS' : 'FAIL', 'PASS', cur.band ? 'PASS' : 'FAIL'],
      ['Min P_sub (MW)', ps(st), ps(d1.metrics), ps(cur)]
    ];
    return '<div class="pl-wrap"><table class="pl-table"><thead><tr><th>Metric</th><th>Study: 2 DGs (report Table 18)</th><th>Suggest #1</th><th>Current design</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td class="num">' + r[1] + '</td><td class="num">' + r[2] + '</td><td class="num">' + r[3] + '</td></tr>'; }).join('') +
      '</tbody></table></div><div class="note">All three columns computed live with the current settings (PF ' + S.pf.toFixed(2) + ', lower limit ' + S.vLow.toFixed(2) + ' p.u.). <span class="tag">computed</span></div>';
  }
  function renderPlanner(force) {
    $('pl-set').textContent = 'Uses Settings: PF ' + (S.pf >= 1 ? '1.00' : S.pf.toFixed(2) + ' lagging') + ', PV soiling ' + S.soiling + ' %, lower limit ' + S.vLow.toFixed(2) + ' p.u.';
    $('pl-run').disabled = PL.running;
    $('pl-cancel').classList.toggle('hidden', !PL.running);
    ['pl-t1', 'pl-t2'].forEach(function (id, i) { Array.prototype.forEach.call($(id).children, function (b) { b.classList.toggle('on', b.getAttribute('data-t') === PL.t[i]); }); });
    $('pl-mode').textContent = window.PLANNER.mode() === 'worker' ? 'Web Worker' : 'main thread (worker unavailable)';
    $('pl-msgs').innerHTML = plMessages();
    if (PL.heat && !plFresh()) setHeat(false);
    else if (!PL.heat && PL.heatWanted && plFresh() && PL.res.feasible) setHeat(true);
    var sig = [PL.running, PL.key, plFresh(), PL.err, PL.heat, PL.compare, PL.compare ? JSON.stringify(S.slots) + S.vLow + S.pf : ''].join('|');
    if (!force && sig === PL.sig) return;
    PL.sig = sig;
    var h = '';
    if (PL.err) h += msg('bad', esc(PL.err));
    if (PL.res && !plFresh()) h += msg('flag', 'Settings or DG types changed after this search. The results below are for the earlier settings; press Suggest to search again.');
    var r = PL.res;
    if (r && !r.cancelled) {
      if (!r.feasible) {
        var dg = r.diagnostic;
        h += msg('bad', 'No feasible ' + PL.t.map(typeName).join(' + ') + ' design within 3.715 MW total and 3.00 MW per unit. ' +
          (dg ? 'Closest attempt: ' + dg.buses.map(function (b, i) { return 'bus ' + b + ' ' + dg.sizes[i].toFixed(2) + ' MW'; }).join(' + ') + '; the voltage limit breaks at ' + wherePt(dg.worstVmin) + '.' : '') + (PL.t.indexOf('pv') >= 0 ? ' <span class="assumed">PV: ' + PV_NOTE + '</span>' : ''));
      } else {
        h += '<div class="pl-wrap"><table class="pl-table"><thead><tr><th>#</th><th>Design</th><th>Total MW</th><th>J_P (MWh/day)</th><th>R_P</th><th>Worst V_min (bus, day, hour)</th><th>Min P_sub (MW)</th><th>SADC class</th><th>Gap vs Study 2 DGs</th><th></th></tr></thead><tbody>';
        r.top.forEach(function (d, i) {
          h += '<tr><td>' + (i + 1) + '</td><td>' + designText(d) + '</td><td class="num">' + d.total.toFixed(2) + '</td><td class="num">' + f(d.J_P, 4) + '</td><td class="num">' + f(d.R_P, 2) + ' %</td>' +
            '<td class="num">' + f(d.worstVmin.v, 4) + ' (' + d.worstVmin.bus + ', ' + d.worstVmin.day + ', ' + hl(d.worstVmin.h) + ')</td>' +
            '<td class="num">' + f(d.minPsub.v, 3) + (d.reverseFlow ? ' <span class="bad">reverse</span>' : '') + ' (' + d.minPsub.day + ' ' + hl(d.minPsub.h) + ')</td>' +
            '<td>' + d.sadc.join(' / ') + '</td><td class="num">' + (d.gapVsStudy_MW >= 0 ? '+' : '') + d.gapVsStudy_MW.toFixed(2) + ' MW, J_P ' + (d.gapVsStudy_JP >= 0 ? '+' : '') + f(d.gapVsStudy_JP, 4) + '</td>' +
            '<td><button class="btn small" data-apply="' + i + '"' + (plFresh() ? '' : ' disabled') + '>Apply #' + (i + 1) + '</button></td></tr>';
        });
        h += '</tbody></table></div>';
        var stt = r.stats;
        h += '<div class="pl-foot"><span>' + (r.certified ? 'Minimum total certified: no unverified candidate can be smaller (Stage A lower bound ' + r.lowerBound_MW.toFixed(2) + ' MW).' : 'Not certified: the search stopped before every smaller candidate was verified.') + '</span>' +
          '<span>' + stt.pairs + ' pairs, ' + stt.stageA + ' Stage A candidates, ' + stt.verified + ' verified, ' + stt.feasible + ' feasible, ' + stt.powerFlows.toLocaleString('en') + ' power flows, ' + (stt.ms / 1000).toFixed(1) + ' s</span>' +
          '<label class="lock"><input type="checkbox" id="pl-heat"' + (PL.heat ? ' checked' : '') + (plFresh() ? '' : ' disabled') + '> Heat map on the feeder view</label>' +
          '<button class="btn small" id="pl-compare"' + (plFresh() ? '' : ' disabled') + '>' + (PL.compare ? 'Hide comparison' : 'Compare with study design') + '</button></div>';
        if (PL.compare && plFresh()) h += compareTable();
        h += '<div class="note oneline">Gap vs Study 2 DGs = total minus ' + dgsTotal(STUDY.dgs).toFixed(2) + ' MW. <span class="tag">computed</span> <button class="ibtn" data-xp="xp-pltab" aria-label="Explain: Suggest table">i</button></div>' +
          '<div class="xp" id="xp-pltab" data-title="Suggest table">J_P: weighted daily loss energy; R_P: loss reduction relative to No DG; gap vs Study 2 DGs = total minus ' + dgsTotal(STUDY.dgs).toFixed(2) + ' MW (report Table 18). SADC class per unit: A4 below 0.2 MW, A3 0.2 to 2 MW, A2 2 to 10 MW. Heat map: each bus coloured by the smallest feasible total of any design that uses it; grey means no feasible design uses the bus.' + (PL.t.indexOf('pv') >= 0 ? ' PV: ' + PV_NOTE + '.' : '') + '</div>';
        if (PL.t.indexOf('pv') >= 0) h += '<div class="note"><span class="assumed">PV: ' + PV_NOTE + '</span></div>';
      }
    }
    $('pl-out').innerHTML = h;
    renderTrade();
  }
  // I) live trade-off: Suggest #1 vs Study 2 DGs under the current settings
  var tradeCache = { key: null, st: null };
  function renderTrade() {
    var box = $('pl-trade');
    if (!plFresh() || !PL.res.feasible) { box.innerHTML = ''; return; }
    var key = JSON.stringify([S.pf, S.soiling, S.vLow]);
    if (tradeCache.key !== key) tradeCache = { key: key, st: ENGINE.runAll(STUDY.dgs, opts()).metrics };
    var d1 = PL.res.top[0], st = tradeCache.st, base = S.base.metrics, sTot = dgsTotal(STUDY.dgs);
    var rS = (base.J_P - st.J_P) / base.J_P * 100, mS = st.worstVmin.v - S.vLow, m1 = d1.worstVmin.v - S.vLow;
    function sg(x, dd) { return (x > 0 ? '+' : '') + x.toFixed(dd); }
    box.innerHTML = '<div class="trade"><b>Trade-off, Suggest #1 vs Study: 2 DGs</b> ' +
      '<span>total <b>' + d1.total.toFixed(2) + '</b> vs ' + sTot.toFixed(2) + ' MW (' + sg(d1.total - sTot, 2) + ')</span>' +
      '<span>J_P <b>' + f(d1.J_P, 4) + '</b> vs ' + f(st.J_P, 4) + ' MWh/day</span>' +
      '<span>R_P <b>' + f(d1.R_P, 2) + '</b> vs ' + f(rS, 2) + ' %</span>' +
      '<span>worst V_min margin above ' + S.vLow.toFixed(2) + ': <b>' + sg(m1, 4) + '</b> vs ' + sg(mS, 4) + ' p.u.</span>' +
      '<span class="tag">computed</span>' +
      (S.vLow < 0.96 ? ' <button class="btn small" id="pl-rerun96" title="Set the lower limit to 0.96 p.u. and run Suggest again">Rerun with 0.96 margin</button>' : '') + '</div>';
  }
  $('pl-trade').addEventListener('click', function (e) {
    if (e.target.id === 'pl-rerun96' && !PL.running) { S.vLow = 0.96; recompute(); runSuggest(); }
  });
  $('pl-run').addEventListener('click', runSuggest);
  $('pl-cancel').addEventListener('click', cancelSuggest);
  ['pl-t1', 'pl-t2'].forEach(function (id, i) {
    $(id).addEventListener('click', function (e) { var t = e.target.getAttribute('data-t'); if (t && !PL.running) { PL.t[i] = t; renderPlanner(true); } });
  });
  $('pl-out').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-apply') && plFresh()) {
      var d = PL.res.top[+t.getAttribute('data-apply')];
      S.slots = [{ bus: d.buses[0], type: d.types[0], P: d.sizes[0] }, { bus: d.buses[1], type: d.types[1], P: d.sizes[1] }];
      S.sel = null; hidePop(); schedule();
    } else if (t.id === 'pl-compare') { PL.compare = !PL.compare; renderPlanner(true); }
  });
  $('pl-out').addEventListener('change', function (e) { if (e.target.id === 'pl-heat') { PL.heatWanted = e.target.checked; setHeat(e.target.checked); renderPlanner(true); } });
  A.suggest = runSuggest; A.cancelSuggest = cancelSuggest; A.planner = PL;
  A.plFresh = plFresh; A.view3d = function () { return view3d; }; A.view2d = view2d; A.schedule = schedule; A.typeName = typeName;

  // ------------------------------------------------------------------ model check badge
  (function () {
    var t0 = performance.now(), res = ENGINE.runAcceptance(), ms = performance.now() - t0;
    var t1 = performance.now(), xc = window.REFDATA ? ENGINE.crossCheckRows(window.REFDATA) : null, ms2 = performance.now() - t1;
    if (xc) { res.rows = res.rows.concat(xc.rows); res.pass = res.pass && xc.x.pass; }
    else { res.rows.push({ test: 'CSV cross-check', qty: 'js/refdata.js', expected: 'loaded', got: 'missing', tol: 'exact', pass: false, src: 'tools/build-refdata.mjs' }); res.pass = false; }
    A.modelCheck = { rows: res.rows, pass: res.pass, ms: ms, msXC: ms2, xc: xc && xc.x };
    var tb = document.querySelector('#mc-table tbody');
    function fmt(x) { return typeof x === 'number' ? (Math.abs(x) < 1e-4 && x !== 0 ? x.toExponential(2) : (Number.isInteger(x) ? String(x) : x.toFixed(4))) : String(x); }
    res.rows.forEach(function (r) {
      var tr = document.createElement('tr');
      [r.test, r.qty, String(r.expected), fmt(r.got), r.tol].forEach(function (v, i) {
        var td = document.createElement('td'); td.textContent = v; if (i === 2 || i === 3) td.className = 'num'; tr.appendChild(td);
      });
      var tdR = document.createElement('td'); tdR.textContent = r.pass ? 'PASS' : 'FAIL'; tdR.className = r.pass ? 'res-pass' : 'res-fail'; tr.appendChild(tdR);
      var tdS = document.createElement('td'); tdS.textContent = r.src; tdS.className = 'src'; tr.appendChild(tdS);
      tb.appendChild(tr);
    });
    var nPass = res.rows.filter(function (r) { return r.pass; }).length, badge = $('mc-badge');
    badge.textContent = 'Model check: ' + (res.pass ? 'PASS' : 'FAIL') + ' (' + nPass + '/' + res.rows.length + ')';
    badge.className = 'badge ' + (res.pass ? 'pass' : 'fail');
    $('mc-time').textContent = 'Acceptance run ' + ms.toFixed(0) + ' ms, CSV cross-check (' + (xc ? xc.x.nV + ' voltages + ' + xc.x.nL + ' hourly losses' : 'not run') + ') ' + ms2.toFixed(0) + ' ms in this browser.';
    badge.addEventListener('click', function () {
      var sec = $('model-check'); sec.classList.toggle('hidden');
      if (!sec.classList.contains('hidden')) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  })();

  A.setView('2d');
  recompute();
})();
