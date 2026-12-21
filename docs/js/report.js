/* E) Printable A4 lab report and F) Excel export. Both are built from the engine state on screen
   (APP.state, APP.engine); charts are copied as images. No number is typed in here. */
(function () {
  'use strict';
  var APP = window.APP, E = APP.engine, S = APP.state, R = APP.results;
  var $ = function (id) { return document.getElementById(id); };
  function f(x, d) { return (x == null || !isFinite(x)) ? 'n/a' : x.toFixed(d); }
  function hl(h) { return E.hourLabel(h); }
  function dayName(id) { return E.DAYS[E.DAY_IDX[id]].name; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function opts() { return { pf: S.pf, soiling: S.soiling / 100, vLow: S.vLow }; }
  function active() { return S.slots.filter(Boolean); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function stamp(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fileStamp(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()); }

  var SOURCES_IEEE = [
    'M. E. Baran and F. F. Wu, "Network reconfiguration in distribution systems for loss reduction and load balancing," <i>IEEE Trans. Power Del.</i>, vol. 4, no. 2, pp. 1401-1407, 1989.',
    'R. D. Zimmerman, C. E. Murillo-S&aacute;nchez, and R. J. Thomas, "MATPOWER: Steady-state operations, planning, and analysis tools for power systems research and education," <i>IEEE Trans. Power Syst.</i>, vol. 26, no. 1, pp. 12-19, 2011.',
    'Saudi Electricity Regulatory Authority (SERA), <i>Annual Statistical Booklet for Electricity 2024</i>, ch. 2, "Typical Daily Load Curve, Summer Season" (p. 47) and "Typical Daily Load Curve, Winter Season" (p. 48), 2024.',
    'Saudi Electricity Company, <i>The Saudi Arabian Distribution Code</i>, Issue 03, Rev. 02, Oct. 2018 (updated Apr. 2021).',
    'H. Z. Al Garni, "The impact of soiling on PV module performance in Saudi Arabia," <i>Energies</i>, vol. 15, no. 21, art. 8033, 2022, doi: 10.3390/en15218033.',
    'A. Y. Abuhadiya, A. F. Alyousif, and Y. H. Aljifri, "IEEE-33 bus system under Saudi load profiles: 24-hour DG location and size optimization," EEN 499 Senior Project Report, Dept. Elect. Eng., Fac. Eng. Rabigh, King Abdulaziz Univ., Dec. 2026.'
  ];

  // ------------------------------------------------------------------ chart images
  // Each chart is redrawn off screen at a print-sized canvas (w x h CSS px, 3x pixel density) from the same
  // data and options as the screen chart, so the printed text keeps a readable size. Values are not touched.
  function chartImg(ch, alt, w, h) {
    if (!ch) return '';
    var host = document.createElement('div'), cv = document.createElement('canvas'), url = '', tmp = null;
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + w + 'px;height:' + h + 'px;';
    cv.width = w; cv.height = h; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    host.appendChild(cv); document.body.appendChild(host);
    try {
      var cfg = ch.config, data = { labels: (cfg.data.labels || []).slice(), datasets: cfg.data.datasets.map(function (d) { return Object.assign({}, d, { data: d.data.slice() }); }) };
      var o = Object.assign({}, cfg.options, { responsive: false, maintainAspectRatio: false, animation: false, devicePixelRatio: 3 });
      tmp = new Chart(cv, { type: cfg.type, data: data, options: o, plugins: (cfg.plugins || []).slice() });
      url = tmp.toBase64Image('image/png', 1);
    } catch (e) { url = ch.toBase64Image('image/png', 1); }
    if (tmp) tmp.destroy();
    document.body.removeChild(host);
    return '<img class="pr-chart" src="' + url + '" alt="' + esc(alt) + '">';
  }
  function table(head, rows, cls) {
    return '<table class="pr-t ' + (cls || '') + '"><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return (i === 0 ? '<th>' : '<td>') + c + (i === 0 ? '</th>' : '</td>'); }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }
  function dgText(g) { return g ? 'bus ' + g.bus + ', ' + (g.type === 'pv' ? 'Solar PV' : 'Gas engine') + ', ' + g.P.toFixed(2) + ' MW (SADC ' + E.sadcClass(g.P) + ')' : 'none'; }

  // E16) the report always uses the light theme: chart images are made while the light palette is active
  function build() { return window.THEME ? window.THEME.withLight(buildLight) : buildLight(); }
  function buildLight() {
    var now = new Date(), n = S.now, b = S.baseNow, m = S.run.metrics, bm = S.base.metrics, cmp = E.compare(m, bm), mc = APP.modelCheck || { rows: [], pass: false };
    var lam = S.nominal ? 1 : E.lambda(S.day, S.hour), h = '';
    // ---------------- page 1
    h += '<section class="pg"><div class="pr-head"><img src="assets/logo.webp" alt=""><div><h1>IEEE-33 Bus System under Saudi Load Profiles: 24-Hour DG Location and Size Optimization</h1>' +
      '<p>EEN 499 Senior Project, Section E60 &middot; KAU Faculty of Engineering, Rabigh</p>' +
      '<p>Team: Ammar Abuhadiya, Abdullah Alyousif, Yaseen Aljifri &middot; Supervisors: Dr. Abdulrahman Almazroui, Dr. Faisal Albeladi</p>' +
      '<p>Lab report generated ' + stamp(now) + ' (local time) from the interactive demo, engine ' + esc(E.VERSION) + '</p></div></div>';
    h += '<div class="pr-cols"><div class="pr-block"><h2>Inputs</h2>' + table(['Input', 'Value'], [
      ['Day and hour', S.nominal ? 'nominal IEEE load (&lambda; = 1)' : dayName(S.day) + ' ' + hl(S.hour) + ', &lambda; = ' + lam.toFixed(4)],
      ['DG1', dgText(S.slots[0])], ['DG2', dgText(S.slots[1])],
      ['DG power factor', S.pf >= 1 ? '1.00' : S.pf.toFixed(2) + ' lagging'], ['PV soiling', S.soiling + ' %'],
      ['Voltage limits', S.vLow.toFixed(2) + ' to 1.05 p.u.']]) +
      (active().some(function (g) { return g.type === 'pv'; }) ? '<p class="pr-note">PV: ' + esc(E.SOURCES.pv) + '.</p>' : '') + '</div>';
    var xc = mc.xc;
    h += '<div class="pr-block"><h2>Model check: ' + (mc.pass ? 'PASS' : 'FAIL') + ' (' + mc.rows.filter(function (r) { return r.pass; }).length + '/' + mc.rows.length + ')</h2>' +
      table(['Check', 'Result'], [
        ['Acceptance tests (report Tables 12 to 20)', mc.rows.filter(function (r) { return r.test !== 'CSV cross-check'; }).every(function (r) { return r.pass; }) ? 'PASS' : 'FAIL'],
        ['Points compared with MATLAB CSVs', xc ? xc.nV + ' bus voltages + ' + xc.nL + ' hourly losses' : 'not run'],
        ['Max |dV|', xc ? xc.maxDV.v.toExponential(2) + ' p.u. (' + xc.maxDV.c + ' ' + xc.maxDV.day + ' ' + hl(xc.maxDV.h) + ', bus ' + xc.maxDV.bus + ')' : 'n/a'],
        ['Max |dP_loss|', xc ? xc.maxDLoss.v.toExponential(2) + ' kW' : 'n/a'],
        ['Pass rule', 'max |dV| below 1e-4 p.u.']]) + '</div></div>';
    h += '<div class="pr-cols"><div class="pr-block"><h2>KPIs now, ' + (S.nominal ? 'nominal load' : dayName(S.day) + ' ' + hl(S.hour)) + '</h2>' + table(['Quantity', 'No DG', 'Current design'], [
      ['P load (MW)', f(b.pload_MW, 3), f(n.pload_MW, 3)], ['DG output (MW)', f(b.pdg_MW, 3), f(n.pdg_MW, 3)],
      ['P_loss (kW)', f(b.ploss_kW, 1), f(n.ploss_kW, 1)], ['Q_loss (kVAr)', f(b.qloss_kVAr, 1), f(n.qloss_kVAr, 1)],
      ['V_min (p.u., bus)', f(b.vmin, 4) + ' (' + b.vminBus + ')', f(n.vmin, 4) + ' (' + n.vminBus + ')'],
      ['Buses below ' + S.vLow.toFixed(2), String(b.under), String(n.under)], ['P_sub (MW)', f(b.psub_MW, 3), f(n.psub_MW, 3)],
      ['Max branch S (MVA)', f(b.maxS_MVA, 3), f(n.maxS_MVA, 3)]]) + '</div>';
    h += '<div class="pr-block"><h2>KPIs over 96 h</h2>' + table(['Metric', 'No DG', 'Current design'], [
      ['J_P (MWh/day)', f(bm.J_P, 4), f(m.J_P, 4)], ['R_P (%)', '0.00', f(cmp.R_P, 2)], ['J_Q (MVArh/day)', f(bm.J_Q, 4), f(m.J_Q, 4)],
      ['Weighted VD (p.u.)', f(bm.VD, 4), f(m.VD, 4)],
      ['Worst V_min (p.u.)', f(bm.worstVmin.v, 4) + ' (bus ' + bm.worstVmin.bus + ', ' + bm.worstVmin.day + ' ' + hl(bm.worstVmin.h) + ')', f(m.worstVmin.v, 4) + ' (bus ' + m.worstVmin.bus + ', ' + m.worstVmin.day + ' ' + hl(m.worstVmin.h) + ')'],
      ['UVBH (bus-h)', String(bm.uvbh), String(m.uvbh)], ['Band in all 96 h', bm.band ? 'PASS' : 'FAIL', m.band ? 'PASS' : 'FAIL'],
      ['Min P_sub (MW)', f(bm.minPsub.v, 3) + ' (' + bm.minPsub.day + ' ' + hl(bm.minPsub.h) + ')', f(m.minPsub.v, 3) + ' (' + m.minPsub.day + ' ' + hl(m.minPsub.h) + ')'],
      ['Annual saving (MWh/year)', '0.0', f(cmp.annualSaving_MWh, 1)]]) + '</div></div>';
    h += '<div class="pr-block"><h2>Single-line diagram, ' + (S.nominal ? 'nominal load' : dayName(S.day) + ' ' + hl(S.hour)) + '</h2><div class="pr-sld">' + APP.view2d.snapshot() + '</div>' +
      '<p class="pr-note">Bus colour: red below ' + S.vLow.toFixed(2) + ' p.u., amber to 0.97, green 0.97 to 1.03, blue 1.03 to 1.05, purple above 1.05. Data: IEEE 33-bus (Baran and Wu, case33bw); load shape SERA 2024, pp. 47-48.</p></div></section>';
    // ---------------- page 2
    var C = R.charts, rows = R.rows();
    h += '<section class="pg"><div class="pr-block"><h2>Results: before vs after</h2>' + table(['Metric', 'No DG', 'Current design', 'Study: 2 DGs', 'Change vs No DG'],
      rows.map(function (r) { return [r[0] + (r[1] ? ' (' + r[1] + ')' : ''), r[2], r[3], r[4], r[5] || '']; }), 'small') +
      '<p class="pr-note">All columns computed with PF ' + S.pf.toFixed(2) + ', lower limit ' + S.vLow.toFixed(2) + ' p.u.' + (R.reportComparable() ? '; tagged values quote report Tables 18 and 20.' : '.') + '</p></div>';
    h += '<div class="pr-cols3"><div class="pr-block"><h3>' + esc($('ch-cons-t').textContent) + '</h3>' + chartImg(C.cons, 'Consumption chart', 300, 200) + '</div>' +
      '<div class="pr-block"><h3>' + esc($('ch-loss-t').textContent) + '</h3>' + chartImg(C.loss, 'Hourly loss', 300, 200) + '</div>' +
      '<div class="pr-block"><h3>Lowest bus voltage over 96 h</h3>' + chartImg(C.vmin, 'Lowest bus voltage over 96 h', 300, 200) + '</div></div>';
    h += '<div class="pr-block"><h3>Voltage profile at critical hours</h3>' + document.querySelector('.crit-legend').outerHTML + '<div class="pr-grid4">' +
      C.crit.map(function (ch, i) { return chartImg(ch, 'Voltage profile panel ' + (i + 1), 215, 190); }).join('') + '</div></div></section>';
    // ---------------- page 3
    h += '<section class="pg">';
    var PL = APP.planner;
    if (PL && PL.res && PL.res.feasible && APP.plFresh()) {
      var st = PL.res.stats;
      h += '<div class="pr-block"><h2>Planning Engine: Suggest top 3 (' + PL.t.map(APP.typeName).join(' + ') + ')</h2>' + table(['#', 'Design', 'Total MW', 'J_P (MWh/day)', 'R_P (%)', 'Worst V_min', 'Min P_sub (MW)', 'SADC'],
        PL.res.top.map(function (d, i) {
          return [String(i + 1), d.buses.map(function (bb, k) { return 'bus ' + bb + ' ' + d.types[k] + ' ' + d.sizes[k].toFixed(2); }).join(' + '), d.total.toFixed(2), f(d.J_P, 4), f(d.R_P, 2),
            f(d.worstVmin.v, 4) + ' (' + d.worstVmin.bus + ', ' + d.worstVmin.day + ' ' + hl(d.worstVmin.h) + ')', f(d.minPsub.v, 3), d.sadc.join(' / ')];
        }), 'small') +
        '<p class="pr-note">' + (PL.res.certified ? 'Minimum total certified (Stage A lower bound ' + PL.res.lowerBound_MW.toFixed(2) + ' MW). ' : 'Not certified. ') +
        st.pairs + ' pairs, ' + st.verified + ' verified, ' + st.feasible + ' feasible, ' + st.powerFlows.toLocaleString('en') + ' power flows, ' + (st.ms / 1000).toFixed(2) + ' s.</p></div>';
    } else h += '<div class="pr-block"><h2>Planning Engine</h2><p class="pr-note">Suggest was not run with the current settings, so no search result is included.</p></div>';
    var B = R.bench();
    h += '<div class="pr-block"><h2>Benchmark</h2>' + table(['Item', 'Value'], [
      ['One 96-point evaluation, median of 100 runs (this browser)', B.med == null ? 'not measured' : B.med.toFixed(3) + ' ms'],
      ['Last Suggest', PL && PL.res && PL.res.stats ? PL.res.stats.powerFlows.toLocaleString('en') + ' power flows in ' + (PL.res.stats.ms / 1000).toFixed(2) + ' s (' + (PL.res.stats.ms * 1000 / PL.res.stats.powerFlows).toFixed(1) + ' &micro;s each)' : 'not run'],
      ['MATPOWER reference time (team PC)', esc($('bench-mp').value || 'not entered')]], 'compact') +
      '<p class="pr-note">Backward/forward sweep, valid for radial feeders. MATPOWER (Newton-Raphson) remains the reference.</p></div>';
    var xps = Array.prototype.map.call(document.querySelectorAll('main .xp, #feeder .xp'), function (x) { return x; })
      .filter(function (x, i, a) { return a.indexOf(x) === i && x.textContent.trim(); });
    function txt(x) { return x.textContent.replace(/\s+/g, ' ').trim(); }
    var bands = xps.filter(function (x) { return /^xp-band/.test(x.id); }), bandDone = false;
    h += '<div class="pr-block pr-methods"><h2>Assumptions and methods</h2><div class="cols">' + xps.map(function (x) {
      if (/^xp-band/.test(x.id)) {          // the two feasible-band notes share one explanation: print it once
        if (bandDone) return ''; bandDone = true;
        var t0 = txt(bands[0]), k = t0.indexOf(': ');
        return '<p><b>Feasible band.</b> ' + bands.map(function (bx) { var t = txt(bx), j = t.indexOf(': '); return esc((bx.getAttribute('data-title') || '').replace(/^Feasible band, /, '') + ': ' + (j > 0 ? t.slice(0, j) : t)); }).join('; ') +
          '. ' + esc(k > 0 ? t0.slice(k + 2) : '') + '</p>';
      }
      return '<p><b>' + esc(x.getAttribute('data-title') || '') + '.</b> ' + esc(txt(x)) + '</p>';
    }).join('') + '<p><b>Thermal loading.</b> Not evaluated: case33bw has no line ratings (RATE_A = 0); the largest branch apparent power is reported instead.</p></div></div>';
    h += '<div class="pr-block"><h2>Sources</h2><ol class="pr-src">' + SOURCES_IEEE.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol></div>';
    h += '<div class="pr-block pr-foot">' + document.querySelector('#contact .foot-in').outerHTML + '</div>';
    h += '</section>';
    $('print-report').innerHTML = h;
    built = Date.now();
  }
  var built = 0;
  function printReport() {
    build();
    var imgs = Array.prototype.slice.call($('print-report').querySelectorAll('img'));
    Promise.all(imgs.map(function (i) { return i.decode ? i.decode().catch(function () {}) : null; })).then(function () { window.print(); });
  }
  window.addEventListener('beforeprint', function () { if (Date.now() - built > 3000) build(); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); printReport(); }
  });
  $('print-btn').addEventListener('click', printReport);
  $('rep-print').addEventListener('click', printReport);
  $('rep-csv').addEventListener('click', function () { R.exportCSV(); });
  // Test hook for print checks (headless Chrome print-to-PDF): simulator.html#print-preview loads Study 2 DGs,
  // runs Suggest and builds the report, then marks <html data-report-ready>. Normal use never touches this.
  if (location.hash === '#print-preview') {
    setTimeout(function () {
      APP.applyPreset('study2');
      setTimeout(function () {
        var b = Array.prototype.slice.call(document.querySelectorAll('#planner button')).filter(function (x) { return x.textContent.trim() === 'Suggest'; })[0];
        if (b) b.click();
        var n = 0, iv = setInterval(function () {
          if ((APP.plFresh && APP.plFresh()) || ++n > 60) { clearInterval(iv); setTimeout(function () { build(); document.documentElement.setAttribute('data-report-ready', '1'); }, 1200); }
        }, 250);
      }, 800);
    }, 600);
  }

  // ------------------------------------------------------------------ F) Excel
  function loadXLSX(cb) {
    if (window.XLSX) return cb();
    var s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js';
    s.onload = function () { cb(); }; s.onerror = function () { cb(new Error('vendor/xlsx.full.min.js did not load')); };
    document.head.appendChild(s);
  }
  function workbookContent(when) {
    var PL = APP.planner, sg = null;
    if (PL && PL.res && PL.res.feasible && APP.plFresh()) sg = { types: PL.t.slice(), top: PL.res.top, stats: PL.res.stats, certified: PL.res.certified, lowerBound_MW: PL.res.lowerBound_MW };
    return E.reportSheets({ dgs: active(), opts: opts(), day: S.day, hour: S.hour, nominal: S.nominal, generated: stamp(when), suggest: sg });
  }
  function exportExcel(done) {
    loadXLSX(function (err) {
      if (err) { alert(err.message); return; }
      var when = new Date(), content = workbookContent(when), u8 = window.XLSXBUILD.build(window.XLSX, content);
      var name = 'EEN499_E60_DG_Report_' + fileStamp(when) + '.xlsx';
      var blob = new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
      if (done) done({ name: name, bytes: u8.length, sheets: content.order, content: content, u8: u8 });
    });
  }
  $('res-xlsx').addEventListener('click', function () { exportExcel(); });
  $('rep-xlsx').addEventListener('click', function () { exportExcel(); });

  APP.report = { build: build, print: printReport, exportExcel: exportExcel, workbookContent: workbookContent };
})();
