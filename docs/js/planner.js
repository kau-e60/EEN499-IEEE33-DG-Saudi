/* Background compute for C4. The worker runs a Blob of the same engine text as the page
   (<script id="engine-src">), so the slider guard and the Planning Engine use the exact code the
   node tests check. Two workers: one for slider bounds (fast, latest request wins) and one for
   Suggest (long; Cancel terminates and respawns it). If workers are unavailable, the same calls
   run on the main thread and the UI says so. */
(function () {
  'use strict';
  var SRC = document.getElementById('engine-src').textContent;
  var HANDLER = [
    'self.onmessage = function (e) {',
    '  var m = e.data;',
    '  try {',
    '    if (m.kind === "bounds") {',
    '      var r = ENGINE.sliderBounds(m.dgs, m.k, m.opts);',
    '      if (r) { delete r._dgs; delete r._k; delete r._o; }',
    '      self.postMessage({ id: m.id, kind: "bounds", result: r });',
    '    } else if (m.kind === "suggest") {',
    '      var res = ENGINE.suggest(m.opts, { onProgress: function (p, s) { self.postMessage({ id: m.id, kind: "progress", p: p, stage: s }); } });',
    '      self.postMessage({ id: m.id, kind: "done", result: res });',
    '    }',
    '  } catch (err) { self.postMessage({ id: m.id, kind: "error", message: String(err && err.message || err) }); }',
    '};'
  ].join('\n');
  var URL_ = null, mode = 'worker', reason = '';
  try { URL_ = URL.createObjectURL(new Blob([SRC + '\n' + HANDLER], { type: 'text/javascript' })); }
  catch (e) { mode = 'main'; reason = e.message; }

  function spawn(onmsg, onfail) {
    if (mode !== 'worker') return null;
    try {
      var w = new Worker(URL_);
      w.onmessage = function (e) { onmsg(e.data); };
      w.onerror = function (ev) { ev.preventDefault && ev.preventDefault(); mode = 'main'; reason = ev.message || 'worker could not start'; w.terminate(); onfail(); };
      return w;
    } catch (e) { mode = 'main'; reason = e.message; return null; }
  }
  function mainBounds(a, cb) {
    setTimeout(function () {
      var r = window.APP.engine.sliderBounds(a.dgs, a.k, a.opts);
      if (r) { delete r._dgs; delete r._k; delete r._o; }
      cb(r);
    }, 0);
  }

  // ------------------------------------------------------------------ slider bounds (latest wins)
  var bw = null, bSeq = 0, bWait = {};
  function onBounds(m) { var w = bWait[m.id]; delete bWait[m.id]; if (w) w.cb(m.kind === 'error' ? { error: m.message } : m.result); }
  function boundsFail() { bw = null; var p = bWait; bWait = {}; Object.keys(p).forEach(function (id) { mainBounds(p[id].a, p[id].cb); }); }
  function bounds(dgs, k, opts, cb) {
    var id = ++bSeq, a = { dgs: dgs, k: k, opts: opts };
    if (!bw && mode === 'worker') bw = spawn(onBounds, boundsFail);
    if (bw) { bWait[id] = { a: a, cb: cb }; bw.postMessage({ id: id, kind: 'bounds', dgs: dgs, k: k, opts: opts }); return; }
    mainBounds(a, cb);
  }

  // ------------------------------------------------------------------ suggest (cancel = terminate)
  var sw = null, sSeq = 0, sJob = null;
  function onSuggest(m) {
    if (!sJob || (m.id != null && m.id !== sJob.id)) return;
    if (m.kind === 'progress') sJob.onProgress(m.p, m.stage);
    else if (m.kind === 'done') { var j = sJob; sJob = null; j.onDone(m.result); }
    else if (m.kind === 'error') { var j2 = sJob; sJob = null; j2.onDone({ error: m.message }); }
  }
  function suggest(opts, onProgress, onDone) {
    cancel();
    var id = ++sSeq;
    sJob = { id: id, onProgress: onProgress, onDone: onDone, t0: performance.now() };
    if (!sw && mode === 'worker') sw = spawn(onSuggest, function () { sw = null; if (sJob && sJob.id === id) runMain(); });
    if (sw) { sw.postMessage({ id: id, kind: 'suggest', opts: opts }); return id; }
    runMain();
    return id;
    function runMain() {
    onProgress(0, 'main thread');
    setTimeout(function () {
      if (!sJob || sJob.id !== id) return;
      var r = window.APP.engine.suggest(opts, {}); var j = sJob; sJob = null; j.onDone(r);
    }, 30);
    }
  }
  function cancel() {
    if (!sJob) return false;
    sJob = null;
    if (sw) { sw.terminate(); sw = null; }
    return true;
  }
  function busy() { return !!sJob; }

  window.PLANNER = { bounds: bounds, suggest: suggest, cancel: cancel, busy: busy,
    mode: function () { return mode; }, reason: function () { return reason; } };
})();
