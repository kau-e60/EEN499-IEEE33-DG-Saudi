/* C5: readings grid, live charts, "Results: before vs after" with CSV export.
   Every value comes from the shared engine run in APP.state (tag "live"), or from ENGINE.REPORT
   (tag names the report table). Charts use Chart.js 4.4.1 from vendor/. */
(function () {
  'use strict';
  var APP = window.APP, E = APP.engine, S = APP.state;
  var $ = function (id) { return document.getElementById(id); };
  var C = { forest: '#1C5327', green: '#1F5D2B', olive: '#749805', sage: '#BACC82', sky: '#6E9EC2', deep: '#2046A5', red: '#C62828', purple: '#7B3FA0', muted: '#5b665f', line: '#dfe5d6' };
  var STUDY = E.PRESETS.study2;

  function f(x, d) { return (x == null || !isFinite(x)) ? 'n/a' : x.toFixed(d); }
  function sg(x, d) { return (x == null || !isFinite(x)) ? 'n/a' : (x > 0 ? '+' : '') + x.toFixed(d); }
  function hl(h) { return E.hourLabel(h); }
  function dayName(id) { return E.DAYS[E.DAY_IDX[id]].name; }
  function opts() { return { pf: S.pf, soiling: S.soiling / 100, vLow: S.vLow }; }
  function active() { return S.slots.filter(Boolean); }
  function lineName(i) { var L = E.LINES[i - 1]; return L ? L[0] + '-' + L[1] : '?'; }
  function tag(s) { return '<span class="tag">' + s + '</span>'; }
  var T_LIVE = 'live', T_EQ7 = 'Eq. (7)', T_EQ27 = 'Eq. (27)';

  // study design run under the current settings (cached by settings)
  var studyCache = { key: null, run: null };
  function studyRun() {
    var key = JSON.stringify(opts());
    if (studyCache.key !== key) { studyCache = { key: key, run: E.runAll(STUDY.dgs, opts()) }; }
    return studyCache.run;
  }
  // report values are quoted only when the settings match the study (PF 0.95, lower limit 0.95)
  function reportComparable() { return Math.abs(S.pf - 0.95) < 1e-9 && Math.abs(S.vLow - 0.95) < 1e-9; }
  function weightedEnergy(m) { var e = 0; m.perDay.forEach(function (d, i) { e += E.DAYS[i].w * d.energy_MWh; }); return e; }

  // ------------------------------------------------------------------ readings grid
  // tile: [label, value, unit, delta html, tag, cls]
  function tile(t) {
    return '<div class="rd-tile' + (t[5] ? ' ' + t[5] : '') + '"><div class="rd-lbl">' + t[0] + '</div>' +
      '<div class="rd-val">' + t[1] + (t[2] ? ' <span class="rd-unit">' + t[2] + '</span>' : '') + '</div>' +
      '<div class="rd-meta">' + (t[3] || '') + tag(t[4]) + '</div></div>';
  }
  // better: +1 when higher is better, -1 when lower is better, 0 neutral
  function delta(cur, base, d, unit, better) {
    if (cur == null || base == null || !isFinite(cur) || !isFinite(base)) return '';
    var x = cur - base;
    if (Math.abs(x) < 0.5 * Math.pow(10, -d)) return '<span class="dz">same as No DG</span>';
    var cls = better === 0 ? 'd-neu' : ((x > 0) === (better > 0) ? 'd-good' : 'd-bad');
    return '<span class="' + cls + '">' + sg(x, d) + (unit ? ' ' + unit : '') + ' vs No DG</span>';
  }
  function renderReadings() {
    var n = S.now, b = S.baseNow, m = S.run.metrics, bm = S.base.metrics;
    var cmp = E.compare(m, bm), eNow = weightedEnergy(m);
    var when = S.nominal ? 'nominal IEEE load (&lambda; = 1)' : dayName(S.day) + ' ' + hl(S.hour);
    $('rd-when').innerHTML = 'Now = ' + when + '. 96 h = 4 typical days &times; 24 h, weighted 5/14, 2/14, 5/14, 2/14.';
    var G = {
      load: [
        ['P load now', f(n.pload_MW, 3), 'MW', delta(n.pload_MW, b.pload_MW, 3, 'MW', 0), T_LIVE],
        ['Q load now', f(n.qload_MVAr, 3), 'MVAr', delta(n.qload_MVAr, b.qload_MVAr, 3, 'MVAr', 0), T_LIVE],
        ['Daily load energy (weighted)', f(eNow, 2), 'MWh/day', delta(eNow, weightedEnergy(bm), 2, 'MWh/day', 0), T_LIVE],
        ['DG output now', f(n.pdg_MW, 3), 'MW', delta(n.pdg_MW, b.pdg_MW, 3, 'MW', 0), T_LIVE]
      ],
      loss: [
        ['P_loss now', f(n.ploss_kW, 1), 'kW', delta(n.ploss_kW, b.ploss_kW, 1, 'kW', -1), T_LIVE],
        ['Q_loss now', f(n.qloss_kVAr, 1), 'kVAr', delta(n.qloss_kVAr, b.qloss_kVAr, 1, 'kVAr', -1), T_LIVE],
        ['J_P, weighted daily loss energy', f(m.J_P, 4), 'MWh/day', delta(m.J_P, bm.J_P, 4, 'MWh/day', -1), T_LIVE],
        ['R_P, loss reduction', f(cmp.R_P, 2), '%', '<span class="dz">relative to No DG</span>', T_LIVE]
      ],
      short: [
        ['V_min now', f(n.vmin, 4), 'p.u. at bus ' + n.vminBus, delta(n.vmin, b.vmin, 4, 'p.u.', 1), T_LIVE, n.vmin < S.vLow - 1e-9 ? 'bad' : ''],
        ['Buses below ' + S.vLow.toFixed(2) + ' now', String(n.under), 'of 32', delta(n.under, b.under, 0, '', -1), T_LIVE, n.under ? 'bad' : ''],
        ['UVBH, bus-hours below limit (4 days)', String(m.uvbh), 'bus-h', delta(m.uvbh, bm.uvbh, 0, '', -1), T_LIVE, m.uvbh ? 'bad' : ''],
        ['Worst V_min over 96 h', f(m.worstVmin.v, 4), 'p.u., bus ' + m.worstVmin.bus + ', ' + m.worstVmin.day + ' ' + hl(m.worstVmin.h), delta(m.worstVmin.v, bm.worstVmin.v, 4, 'p.u.', 1), T_LIVE, m.worstVmin.v < S.vLow - 1e-9 ? 'bad' : '']
      ],
      rev: [
        ['P_sub now', f(n.psub_MW, 3), 'MW', (n.psub_MW < 0 ? '<span class="pill fail">reverse flow</span> ' : '') + delta(n.psub_MW, b.psub_MW, 3, 'MW', 0), T_EQ27, n.psub_MW < 0 ? 'bad' : ''],
        ['Min P_sub over 96 h', f(m.minPsub.v, 3), 'MW, ' + m.minPsub.day + ' ' + hl(m.minPsub.h), (m.reverseFlow ? '<span class="pill fail">reverse flow</span> ' : '') + delta(m.minPsub.v, bm.minPsub.v, 3, 'MW', 0), T_EQ27, m.reverseFlow ? 'bad' : ''],
        ['Q_sub now', f(n.qsub_MVAr, 3), 'MVAr', delta(n.qsub_MVAr, b.qsub_MVAr, 3, 'MVAr', 0), T_LIVE],
        ['Max branch S now', f(n.maxS_MVA, 3), 'MVA, line ' + lineName(n.maxSLine), delta(n.maxS_MVA, b.maxS_MVA, 3, 'MVA', 0) + ' <span class="dz">thermal loading not evaluated</span>', T_LIVE]
      ]
    };
    ['load', 'loss', 'short', 'rev'].forEach(function (k) { $('rd-' + k).innerHTML = G[k].map(tile).join(''); });
    // summary strip
    $('rd-sum').innerHTML =
      '<div class="rd-tile sum"><div class="rd-lbl">Annual energy saving vs No DG</div><div class="rd-val">' + f(cmp.annualSaving_MWh, 1) + ' <span class="rd-unit">MWh/year</span></div>' +
        '<div class="rd-meta"><span class="dz">(J_P,base - J_P) &times; 365</span>' + tag(T_EQ7) + '</div></div>' +
      '<div class="rd-tile sum' + (m.band ? '' : ' bad') + '"><div class="rd-lbl">Voltage band in all 96 h</div><div class="rd-val"><span class="pill big ' + (m.band ? 'pass">PASS' : 'fail">FAIL') + '</span></div>' +
        '<div class="rd-meta"><span class="dz">every bus ' + S.vLow.toFixed(2) + ' to 1.05 p.u., power flow converged</span>' + tag(T_LIVE) + '</div></div>';
  }

  // ------------------------------------------------------------------ charts
  var CH = {};
  var HOURS = []; for (var h = 1; h <= 24; h++) HOURS.push(hl(h));
  var BUSES = []; for (var b = 1; b <= 33; b++) BUSES.push(String(b));
  var PTS = []; E.DAYS.forEach(function (d) { for (var h2 = 1; h2 <= 24; h2++) PTS.push(d.id + ' ' + hl(h2)); });
  // E15) theme: every series has a role; its colour is read from the CSS variable --c-<role> of the active theme
  var ROLE = {}; ROLE[C.sky] = 'base'; ROLE[C.forest] = 'cur'; ROLE[C.olive] = 'study'; ROLE[C.red] = 'red'; ROLE[C.purple] = 'purple'; ROLE[C.deep] = 'deep'; ROLE['#9aa39c'] = 'zero';
  function cssv(name, fb) { var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fb; }
  function tc(role, fb) { return cssv('--c-' + role, fb); }
  function flat(v, n) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  // vertical marker at the selected hour / dashed reference lines are datasets or this plugin
  var marker = {
    id: 'marker',
    afterDatasetsDraw: function (chart, args, o) {
      if (o == null || o.x == null) return;
      var x = chart.scales.x.getPixelForValue(o.x), a = chart.chartArea, ctx = chart.ctx;
      ctx.save(); ctx.strokeStyle = tc('deep', C.deep); ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, a.top); ctx.lineTo(x, a.bottom); ctx.stroke(); ctx.restore();
    }
  };
  function daySep() {
    return {
      id: 'daysep',
      beforeDatasetsDraw: function (chart) {
        var a = chart.chartArea, ctx = chart.ctx; ctx.save(); ctx.strokeStyle = cssv('--line', C.line); ctx.lineWidth = 1;
        for (var d = 1; d < 4; d++) { var x = chart.scales.x.getPixelForValue(d * 24 - 0.5); ctx.beginPath(); ctx.moveTo(x, a.top); ctx.lineTo(x, a.bottom); ctx.stroke(); }
        ctx.restore();
      }
    };
  }
  function ds(label, data, color, o) {
    var role = ROLE[color], col = role ? tc(role, color) : color;
    var d = { label: label, data: data, borderColor: col, backgroundColor: col, pointRadius: 0, pointHoverRadius: 3, borderWidth: 2, tension: 0, _role: role };
    for (var k in (o || {})) d[k] = o[k];
    if (d.fill && typeof d.fill === 'object' && d.fill.below) d.fill.below = tc('below', d.fill.below);
    return d;
  }
  function limitDs(label, v, n, color) { return ds(label, flat(v, n), color, { borderDash: [6, 4], borderWidth: 1.5, pointHoverRadius: 0 }); }
  function baseOpts(yTitle, xTitle) {
    return {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { boxWidth: 14, boxHeight: 3 } }, tooltip: { callbacks: {} } },
      scales: { x: { title: { display: !!xTitle, text: xTitle }, grid: { color: '#eef1ea' } }, y: { title: { display: true, text: yTitle }, grid: { color: '#eef1ea' } } }
    };
  }
  function initCharts() {
    if (!window.Chart) return false;
    Chart.defaults.font.family = 'Inter, sans-serif'; Chart.defaults.font.size = 11.5; Chart.defaults.color = C.muted;
    var o1 = baseOpts('Real power loss (kW)', 'Hour'); o1.plugins.marker = {};
    CH.loss = new Chart($('ch-loss'), { type: 'line', data: { labels: HOURS, datasets: [ds('No DG', [], C.sky), ds('Current design', [], C.forest)] }, options: o1, plugins: [marker] });
    var o2 = baseOpts('Voltage (p.u.)', 'Bus');
    // buses 18-19, 22-23, 25-26 are not adjacent on the feeder (laterals start at buses 2, 3, 6): no line between them
    var BREAK = [17, 21, 24];
    var SEG = { borderColor: function (c) { return BREAK.indexOf(c.p0DataIndex) >= 0 ? 'transparent' : undefined; } };
    CH.prof = new Chart($('ch-prof'), { type: 'line', data: { labels: BUSES, datasets: [ds('No DG', [], C.sky, { pointRadius: 2, segment: SEG }), ds('Current design', [], C.forest, { pointRadius: 2, segment: SEG }), limitDs('Lower limit', 0.95, 33, C.red), limitDs('Upper limit 1.05', 1.05, 33, C.purple)] }, options: o2 });
    var o3 = baseOpts('E_P, daily loss energy (MWh)', 'Typical day'); o3.interaction = { mode: 'index', intersect: false };
    CH.ep = new Chart($('ch-ep'), { type: 'bar', data: { labels: E.DAYS.map(function (d) { return d.name; }), datasets: [ds('No DG', [], C.sky), ds('Current design', [], C.forest), ds('Study: 2 DGs', [], C.olive)] }, options: o3 });
    function ptsOpts(y) {
      var o = baseOpts(y, '96 hours (4 typical days)');
      o.scales.x.ticks = { autoSkip: false, maxRotation: 0, callback: function (v, i) { return i % 24 === 0 ? E.DAYS[i / 24].id : (i % 24 === 11 ? '' : null); } };
      o.scales.x.grid = { display: false };
      return o;
    }
    var o5 = baseOpts('Power (MW)', 'Hour'); o5.plugins.marker = {};
    CH.cons = new Chart($('ch-cons'), { type: 'line', data: { labels: HOURS, datasets: [] }, options: o5, plugins: [marker] });
    CH.crit = E.CRIT_PROFILE.map(function (c, i) {
      var o = baseOpts('V (p.u.)', 'Bus'); o.plugins.title = { display: true, text: dayName(c[0]) + ' ' + hl(c[1]), color: C.forest, font: { family: 'Poppins', weight: '500', size: 12.5 } };
      o.plugins.legend.display = false; o.scales.y.suggestedMin = 0.9; o.scales.y.suggestedMax = 1.06; o.scales.y.ticks = Object.assign({}, o.scales.y.ticks, { stepSize: 0.04 });   // same axis on all four panels; shared HTML legend above
      return new Chart($('ch-crit-' + i), { type: 'line', data: { labels: BUSES, datasets: [
        ds('Base', [], C.sky, { pointRadius: 1.5, segment: SEG }), ds('Current design', [], C.forest, { pointRadius: 1.5, segment: SEG }), ds('Study: 2 DGs', [], C.olive, { pointRadius: 1.5, segment: SEG, borderDash: [] }),
        limitDs('0.95', 0.95, 33, C.red), limitDs('1.05', 1.05, 33, C.purple)] }, options: o });
    });
    CH.vmin = new Chart($('ch-vmin'), { type: 'line', data: { labels: PTS, datasets: [ds('No DG', [], C.sky), ds('Current design', [], C.forest), ds('Study: 2 DGs', [], C.olive), limitDs('Lower limit', 0.95, 96, C.red), limitDs('Upper limit 1.05', 1.05, 96, C.purple)] }, options: ptsOpts('Lowest bus voltage (p.u.)'), plugins: [daySep()] });
    setTimeout(applyTheme, 0);
    CH.psub = new Chart($('ch-psub'), { type: 'line', data: { labels: PTS, datasets: [ds('No DG', [], C.sky), ds('Current design', [], C.forest), ds('Study: 2 DGs', [], C.olive), ds('Zero: below = reverse flow', flat(0, 96), C.red, { borderWidth: 2.5, pointHoverRadius: 0 })] }, options: ptsOpts('Substation power P_sub (MW)'), plugins: [daySep()] });
    return true;
  }
  function allCharts() { return [CH.loss, CH.prof, CH.ep, CH.cons, CH.vmin, CH.psub].concat(CH.crit || []).filter(Boolean); }
  function applyTheme() {
    if (!CH.loss) return;
    var muted = cssv('--muted', C.muted), grid = tc('grid', '#eef1ea'), head = cssv('--forest', C.forest);
    Chart.defaults.color = muted;
    allCharts().forEach(function (ch) {
      var o = ch.options;
      ['x', 'y'].forEach(function (k) {
        var sc = o.scales && o.scales[k]; if (!sc) return;
        // set leaf values only: re-assigning Chart.js option proxies to themselves recurses
        if (sc.ticks) sc.ticks.color = muted;
        if (sc.title) sc.title.color = muted;
        if (sc.grid && sc.grid.display !== false) sc.grid.color = grid;
      });
      if (o.plugins) {
        if (o.plugins.legend && o.plugins.legend.labels) o.plugins.legend.labels.color = muted;
        if (o.plugins.title && o.plugins.title.display) o.plugins.title.color = head;
      }
      ch.data.datasets.forEach(function (d) {
        if (d._role) { d.borderColor = d.backgroundColor = tc(d._role, d.borderColor); }
        if (d.fill && typeof d.fill === 'object' && d.fill.below) d.fill.below = tc('below', d.fill.below);
      });
      ch.update('none');
    });
  }
  document.addEventListener('themechange', applyTheme);
  var sigLive = '', sigRes = '';
  function renderLiveCharts() {
    if (!CH.loss) return;
    var di = E.DAY_IDX[S.day], sig = [di, S.hour, S.nominal, S.vLow, JSON.stringify(S.slots), S.pf, S.soiling].join('|');
    if (sig === sigLive) return; sigLive = sig;
    var cur = S.run.points, base = S.base.points, a = [], bb = [];
    for (var h = 1; h <= 24; h++) { a.push(base[di * 24 + h - 1].ploss_kW); bb.push(cur[di * 24 + h - 1].ploss_kW); }
    CH.loss.data.datasets[0].data = a; CH.loss.data.datasets[1].data = bb;
    CH.loss.options.plugins.marker = { x: S.nominal ? null : S.hour - 1 };
    $('ch-loss-t').textContent = 'Hourly real power loss, ' + dayName(S.day);
    CH.loss.update('none');
    CH.prof.data.datasets[0].data = S.baseNow.buses.map(function (x) { return x.V; });
    CH.prof.data.datasets[1].data = S.now.buses.map(function (x) { return x.V; });
    CH.prof.data.datasets[2] = limitDs('Lower limit ' + S.vLow.toFixed(2), S.vLow, 33, C.red);
    $('ch-prof-t').textContent = 'Bus voltage profile, ' + (S.nominal ? 'nominal IEEE load (\u03bb = 1)' : dayName(S.day) + ' ' + hl(S.hour));
    CH.prof.update('none');
    renderCons();
  }
  // D11: consumption chart (selected day) or the four SERA curves
  var sigCons = '';
  function renderCons() {
    if (!CH.cons) return;
    var all = $('cons-all').checked, sig = [all, S.day, S.hour, S.nominal, JSON.stringify(S.slots), S.pf, S.soiling, S.vLow].join('|');
    if (sig === sigCons) return; sigCons = sig;
    if (all) {
      var cols = [C.forest, C.olive, C.sky, C.deep];
      CH.cons.data.datasets = E.series.loadShapes().map(function (L, i) { return ds(L.name + ' load', L.data, cols[i], { borderDash: i % 2 ? [5, 3] : [] }); });
      $('ch-cons-t').textContent = 'Feeder load, four SERA typical days';
      CH.cons.options.plugins.marker = { x: null };
    } else {
      var c = E.series.consumption(S.run, S.day);
      CH.cons.data.datasets = [ds('Feeder load P', c.pload, C.sky), ds('DG output P', c.pdg, C.olive),
        ds('Substation import P_sub', c.psub, C.forest, { fill: { target: 'origin', above: 'rgba(0,0,0,0)', below: 'rgba(198,40,40,0.28)' } }),
        ds('Zero', flat(0, 24), '#9aa39c', { borderWidth: 1, pointHoverRadius: 0 })];
      $('ch-cons-t').textContent = 'Consumption, ' + dayName(S.day);
      CH.cons.options.plugins.marker = { x: S.nominal ? null : S.hour - 1 };
    }
    CH.cons.update('none');
  }
  $('cons-all').addEventListener('change', function () { renderCons(); });

  // ------------------------------------------------------------------ results table
  function designText(list) { return list.length ? list.map(function (g) { return 'bus ' + g.bus + ' ' + (g.type === 'pv' ? 'PV' : 'gas') + ' ' + g.P.toFixed(2) + ' MW'; }).join(' + ') : 'none'; }
  function tot(list) { return list.reduce(function (a, g) { return a + g.P; }, 0); }
  function rows() {
    var bm = S.base.metrics, cm = S.run.metrics, st = studyRun(), sm = st.metrics, cur = active();
    var cB = E.compare(bm, bm), cC = E.compare(cm, bm), cS = E.compare(sm, bm);
    var R = E.REPORT, rep = reportComparable();
    function rv(v, d, t) { return rep ? ' ' + tag((t || 'Table 18') + ': ' + f(v, d)) : ''; }
    function wv(m) { return f(m.worstVmin.v, 4) + ' (bus ' + m.worstVmin.bus + ', ' + m.worstVmin.day + ' ' + hl(m.worstVmin.h) + ')'; }
    function ps(m) { return f(m.minPsub.v, 3) + ' (' + m.minPsub.day + ' ' + hl(m.minPsub.h) + ')'; }
    function ms(m) { return f(m.maxS.v, 3) + ' (line ' + lineName(m.maxS.line) + ', ' + m.maxS.day + ' ' + hl(m.maxS.h) + ')'; }
    function band(m) { return m.band ? 'PASS' : 'FAIL'; }
    function sadc(list) { return list.length ? list.map(function (g) { return g.bus + ': ' + E.sadcClass(g.P); }).join(', ') : 'n/a'; }
    // [metric, unit, noDG text, cur text, study text, change text, csv raw values..., source]
    return [
      ['DG buses and MW', '', 'none', designText(cur), designText(STUDY.dgs), '', T_LIVE],
      ['Total DG capacity', 'MW', '0.00', f(tot(cur), 2), f(tot(STUDY.dgs), 2), sg(tot(cur), 2), T_LIVE],
      ['J_P, weighted daily loss energy', 'MWh/day', f(bm.J_P, 4) + rv(R.base.J_P, 3), f(cm.J_P, 4), f(sm.J_P, 4) + rv(R.two.J_P, 3), sg(cm.J_P - bm.J_P, 4), T_LIVE],
      ['R_P, loss reduction', '%', f(cB.R_P, 2), f(cC.R_P, 2), f(cS.R_P, 2) + rv(R.two.R_P, 2), sg(cC.R_P, 2), T_LIVE],
      ['J_Q, weighted daily reactive loss', 'MVArh/day', f(bm.J_Q, 4) + rv(R.base.J_Q, 3), f(cm.J_Q, 4), f(sm.J_Q, 4) + rv(R.two.J_Q, 3), sg(cm.J_Q - bm.J_Q, 4), T_LIVE],
      ['Weighted VD (daily mean of sum |V - 1|)', 'p.u.', f(bm.VD, 4) + rv(R.base.VD, 3), f(cm.VD, 4), f(sm.VD, 4) + rv(R.two.VD, 3), sg(cm.VD - bm.VD, 4), T_LIVE],
      ['Worst V_min (bus, day, hour)', 'p.u.', wv(bm) + rv(R.base.vmin, 4), wv(cm), wv(sm) + rv(R.two.vmin, 4), sg(cm.worstVmin.v - bm.worstVmin.v, 4), T_LIVE],
      ['UVBH, bus-hours below ' + S.vLow.toFixed(2) + ' (4 days)', 'bus-h', String(bm.uvbh) + rv(R.base.uvbh, 0), String(cm.uvbh), String(sm.uvbh) + rv(R.two.uvbh, 0), sg(cm.uvbh - bm.uvbh, 0), T_LIVE],
      ['Voltage band in all 96 h', '', band(bm), band(cm), band(sm), '', T_LIVE],
      ['Min P_sub (day, hour)', 'MW', ps(bm), ps(cm), ps(sm) + rv(R.two.minPsub, 3, 'Table 20'), sg(cm.minPsub.v - bm.minPsub.v, 3), T_EQ27],
      ['Max branch S (line, day, hour)', 'MVA', ms(bm) + rv(R.base.maxS, 3), ms(cm), ms(sm) + rv(R.two.maxS, 3), sg(cm.maxS.v - bm.maxS.v, 3), T_LIVE],
      ['Annual energy saving', 'MWh/year', f(cB.annualSaving_MWh, 1), f(cC.annualSaving_MWh, 1), f(cS.annualSaving_MWh, 1), sg(cC.annualSaving_MWh, 1), T_EQ7],
      ['SADC class per unit', '', 'n/a', sadc(cur), sadc(STUDY.dgs), '', 'SADC']
    ];
  }
  function renderResults() {
    var sig = [JSON.stringify(S.slots), S.pf, S.soiling, S.vLow].join('|');
    if (sig === sigRes) return; sigRes = sig;
    var R = rows();
    $('res-body').innerHTML = R.map(function (r) {
      var bad = r[0].indexOf('band') >= 0;
      function cell(v) { return bad ? '<span class="pill ' + (v === 'PASS' ? 'pass' : 'fail') + '">' + v + '</span>' : v; }
      return '<tr><th scope="row">' + r[0] + (r[1] ? ' <span class="rd-unit">(' + r[1] + ')</span>' : '') + ' ' + tag(r[6]) + '</th><td>' + cell(r[2]) + '</td><td class="cur">' + cell(r[3]) + '</td><td>' + cell(r[4]) + '</td><td class="num">' + (r[5] || '') + '</td></tr>';
    }).join('');
    $('res-short').innerHTML = 'Computed live (PF ' + S.pf.toFixed(2) + ', lower limit ' + S.vLow.toFixed(2) + ' p.u.).' + (reportComparable() ? ' Grey tags: report Tables 18 and 20.' : ' Report tags hidden: settings differ from the study.') +
      ' <button class="ibtn" data-xp="xp-res" aria-label="Explain: results table">i</button>';
    $('res-note').innerHTML = 'All columns computed live with PF ' + S.pf.toFixed(2) + ', lower limit ' + S.vLow.toFixed(2) + ' p.u.' + (S.soiling ? ', PV soiling ' + S.soiling + ' %' : '') + '. ' +
      (reportComparable() ? 'Grey tags quote the report (Table 18 final comparison, Table 20 lowest P_sub) for checking.' : 'Report values are hidden because the settings differ from the study (PF 0.95, lower limit 0.95).') +
      ' Change vs No DG = current design minus No DG. Thermal loading: not evaluated (case33bw RATE_A = 0); max branch S shown instead.';
    if (!CH.ep) return;
    var bm = S.base.metrics, cm = S.run.metrics, sm = studyRun().metrics;
    CH.ep.data.datasets[0].data = bm.perDay.map(function (d) { return d.E_P; });
    CH.ep.data.datasets[1].data = cm.perDay.map(function (d) { return d.E_P; });
    CH.ep.data.datasets[2].data = sm.perDay.map(function (d) { return d.E_P; });
    CH.ep.update('none');
    [['vmin', 'vmin'], ['psub', 'psub_MW']].forEach(function (p) {
      var ch = CH[p[0]];
      ch.data.datasets[0].data = S.base.points.map(function (x) { return x[p[1]]; });
      ch.data.datasets[1].data = S.run.points.map(function (x) { return x[p[1]]; });
      ch.data.datasets[2].data = studyRun().points.map(function (x) { return x[p[1]]; });
    });
    CH.vmin.data.datasets[3] = limitDs('Lower limit ' + S.vLow.toFixed(2), S.vLow, 96, C.red);
    CH.vmin.update('none'); CH.psub.update('none');
    // D12: critical-hour profiles
    var st = studyRun();
    E.CRIT_PROFILE.forEach(function (c, i) {
      var ch = CH.crit[i];
      ch.data.datasets[0].data = E.series.profile(S.base, c[0], c[1]);
      ch.data.datasets[1].data = E.series.profile(S.run, c[0], c[1]);
      ch.data.datasets[2].data = E.series.profile(st, c[0], c[1]);
      ch.update('none');
    });
  }

  // ------------------------------------------------------------------ A2: benchmark card
  var BENCH = { med: null, n: 0, at: null };
  function runBench() {
    var t = [], d = active(), o = opts();
    // browsers round performance.now() to 0.1 ms, so each of the 100 samples times a block of 10 evaluations and divides by 10
    for (var i = 0; i < 100; i++) { var a = performance.now(); for (var j = 0; j < 10; j++) E.runAll(d, o); t.push((performance.now() - a) / 10); }
    t.sort(function (x, y) { return x - y; });
    BENCH = { med: (t[49] + t[50]) / 2, min: t[0], max: t[99], n: 100, design: d.length ? d.length + ' DG' : 'no DG' };
    renderBench();
  }
  function renderBench() {
    var PL = APP.planner, st = PL && PL.res && PL.res.stats, n = S.now;
    function row(k, v, t2) { return '<span>' + k + (t2 ? ' <span class="tag">' + t2 + '</span>' : '') + '</span><span class="v">' + v + '</span>'; }
    var h = row('One 96-point evaluation, median of ' + (BENCH.n || 100), BENCH.med == null ? 'measuring...' : BENCH.med.toFixed(3) + ' ms', 'this browser') +
      row('Range of the 100 samples (10 runs each)', BENCH.med == null ? '' : BENCH.min.toFixed(3) + ' to ' + BENCH.max.toFixed(3) + ' ms') +
      row('Now: power flow', n ? (n.conv ? 'converged, ' + n.iter + ' iterations' : 'NOT converged') : '');
    if (st) h += row('Last Suggest: power flows', st.powerFlows.toLocaleString('en')) + row('Last Suggest: total time', (st.ms / 1000).toFixed(2) + ' s') +
      row('Time per power flow', (st.ms * 1000 / st.powerFlows).toFixed(1) + ' &micro;s');
    else h += row('Last Suggest', 'not run yet');
    $('bench-kv').innerHTML = h;
  }
  $('bench-run').addEventListener('click', function () { $('bench-kv').innerHTML = row0('measuring...'); setTimeout(runBench, 30); });
  function row0(v) { return '<span>One 96-point evaluation, median of 100</span><span class="v">' + v + '</span>'; }
  try { var mpv = localStorage.getItem('een499.mpref'); if (mpv) $('bench-mp').value = mpv; } catch (e) { /* storage blocked */ }
  $('bench-mp').addEventListener('input', function (e) { try { localStorage.setItem('een499.mpref', e.target.value); } catch (er) { /* storage blocked */ } });
  setTimeout(runBench, 800);

  // ------------------------------------------------------------------ CSV export
  function csvCell(s) { s = String(s).replace(/<[^>]+>/g, '').replace(/&times;/g, 'x').replace(/&lambda;/g, 'lambda').replace(/&amp;/g, '&'); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function exportCSV() {
    var R = rows(), L = [];
    L.push(['EEN 499 E60 demo export', 'IEEE-33 Bus System under Saudi Load Profiles: 24-Hour DG Location and Size Optimization'].map(csvCell).join(','));
    L.push(['Settings', 'PF ' + S.pf.toFixed(2) + '; lower limit ' + S.vLow.toFixed(2) + ' p.u.; upper limit 1.05 p.u.; PV soiling ' + S.soiling + ' %'].map(csvCell).join(','));
    L.push(['Sources', E.SOURCES.network + '; load shape ' + E.SOURCES.load + '; values computed by this engine (backward/forward sweep, tol 1e-8)'].map(csvCell).join(','));
    if (active().some(function (g) { return g.type === 'pv'; })) L.push(['PV note', E.SOURCES.pv].map(csvCell).join(','));
    L.push('');
    L.push(['Metric', 'Unit', 'No DG', 'Current design', 'Study: 2 DGs', 'Change vs No DG', 'Source', 'Report check, No DG', 'Report check, Study: 2 DGs'].map(csvCell).join(','));
    function split(html) { var i = html.indexOf('<span class="tag">'); return i < 0 ? [html, ''] : [html.slice(0, i).trim(), html.slice(i)]; }
    R.forEach(function (r) {
      var b0 = split(r[2]), s0 = split(r[4]);
      L.push([r[0], r[1], b0[0], r[3], s0[0], r[5], r[6] === T_LIVE ? 'computed (live)' : r[6], b0[1], s0[1]].map(csvCell).join(','));
    });
    L.push('');
    L.push(['Day', 'Hour', 'lambda', 'P_loss No DG (kW)', 'P_loss current (kW)', 'P_loss study (kW)', 'V_min No DG (p.u.)', 'V_min current (p.u.)', 'V_min study (p.u.)', 'P_sub No DG (MW)', 'P_sub current (MW)', 'P_sub study (MW)'].map(csvCell).join(','));
    var st = studyRun().points;
    S.run.points.forEach(function (p, i) {
      var b0 = S.base.points[i], s0 = st[i];
      L.push([p.d != null ? E.DAYS[p.d].id : '', hl(p.h), p.lambda.toFixed(6), b0.ploss_kW.toFixed(4), p.ploss_kW.toFixed(4), s0.ploss_kW.toFixed(4),
        b0.vmin.toFixed(6), p.vmin.toFixed(6), s0.vmin.toFixed(6), b0.psub_MW.toFixed(6), p.psub_MW.toFixed(6), s0.psub_MW.toFixed(6)].join(','));
    });
    var blob = new Blob(['\ufeff' + L.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'een499_results_' + (active().map(function (g) { return g.bus + '-' + g.P.toFixed(2); }).join('_') || 'noDG') + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ------------------------------------------------------------------ wire up
  var chartsOK = initCharts();
  if (!chartsOK) document.querySelectorAll('.chart-box').forEach(function (el) { el.innerHTML = '<div class="note">Chart.js did not load (vendor/chart.umd.js).</div>'; });
  $('res-csv').addEventListener('click', exportCSV);
  function all() { if (!S.run) return; renderReadings(); renderLiveCharts(); renderResults(); renderBench(); }
  APP.on(all);
  all();
  APP.results = { applyTheme: applyTheme, allCharts: allCharts, rows: rows, exportCSV: exportCSV, charts: CH, bench: function () { return BENCH; }, runBench: runBench, studyRun: studyRun, reportComparable: reportComparable };
})();
