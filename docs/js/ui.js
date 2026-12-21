/* Shared UI behaviour: Explain toggle and "i" popovers (progressive disclosure), wheel gating on the views,
   sticky-header offset, Lite 3D button, footer QR code. No electrical values are computed here. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var APP = window.APP;
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }

  // ------------------------------------------------------------------ C8/C9: explanations
  var pop = $('xp-pop'), popBody = pop.querySelector('.xp-body'), popT = $('xp-pop-t'), opener = null;
  function setExplain(on) {
    document.body.classList.toggle('explain', !!on);
    $('explain-btn').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('explain-btn').classList.toggle('on', !!on);
    store('een499.explain', on ? '1' : '0');
    if (on) closePop();
  }
  $('explain-btn').addEventListener('click', function () { setExplain(!document.body.classList.contains('explain')); });
  setExplain(store('een499.explain') === '1');

  function openPop(btn) {
    var src = document.getElementById(btn.getAttribute('data-xp')); if (!src) return;
    if (opener === btn && !pop.classList.contains('hidden')) { closePop(); return; }
    closePop();
    opener = btn; btn.setAttribute('aria-expanded', 'true');
    popT.textContent = src.getAttribute('data-title') || 'Explanation';
    popBody.innerHTML = src.innerHTML;
    pop.classList.remove('hidden');
    var r = btn.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, vw = document.documentElement.clientWidth;
    var x = Math.min(vw - pw - 8, Math.max(8, r.left + r.width / 2 - pw / 2)), y = r.bottom + 8;
    if (y + ph > window.innerHeight - 8 && r.top - ph - 8 > 0) y = r.top - ph - 8;
    pop.style.left = (x + window.scrollX) + 'px'; pop.style.top = (y + window.scrollY) + 'px';
    pop.focus({ preventScroll: true });
  }
  function closePop() {
    if (pop.classList.contains('hidden')) return;
    pop.classList.add('hidden');
    if (opener) { opener.setAttribute('aria-expanded', 'false'); var o = opener; opener = null; if (document.activeElement === pop || pop.contains(document.activeElement)) o.focus({ preventScroll: true }); }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.ibtn');
    if (b) { e.preventDefault(); e.stopPropagation(); openPop(b); return; }
    if (!pop.contains(e.target)) closePop();
  }, true);
  pop.querySelector('.x').addEventListener('click', closePop);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
  window.addEventListener('resize', closePop);
  // buttons rendered later (slot bands, Suggest table) get aria attributes on the fly
  new MutationObserver(function () {
    Array.prototype.forEach.call(document.querySelectorAll('.ibtn:not([aria-haspopup])'), function (b) {
      b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('type', 'button');
      if (!b.getAttribute('title')) b.setAttribute('title', 'Explain');
    });
  }).observe(document.body, { childList: true, subtree: true });
  Array.prototype.forEach.call(document.querySelectorAll('.ibtn'), function (b) { b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('type', 'button'); b.setAttribute('title', 'Explain'); });

  // ------------------------------------------------------------------ B7: the wheel scrolls the page unless zoom is asked for
  var vw = $('vwrap'), hint = $('zoom-hint'), armed = false, hintTimer = null, hintDone = store('een499.zoomhint') === '1';
  function showHint() {
    if (hintDone) return;
    hint.classList.remove('hidden');
    clearTimeout(hintTimer); hintTimer = setTimeout(function () { hint.classList.add('hidden'); }, 1600);
  }
  function hintUsed() { if (!hintDone) { hintDone = true; store('een499.zoomhint', '1'); } hint.classList.add('hidden'); }
  vw.addEventListener('wheel', function (e) {
    if (e.ctrlKey || armed) { hintUsed(); return; }      // let the view zoom (pinch on a trackpad arrives as Ctrl + wheel)
    e.stopPropagation();                                  // the SVG and OrbitControls never see it: the page scrolls
    showHint();
  }, { capture: true, passive: true });
  vw.addEventListener('pointerdown', function () { armed = true; vw.classList.add('armed'); });
  document.addEventListener('pointerdown', function (e) { if (!vw.contains(e.target)) { armed = false; vw.classList.remove('armed'); } }, true);
  ['zoom-in', 'zoom-out'].forEach(function (id) { $(id).addEventListener('click', hintUsed); });
  APP.wheelArmed = function () { return armed; };

  // ------------------------------------------------------------------ B4: sticky offset under the header
  function hdr() { document.documentElement.style.setProperty('--hdr-h', $('top').offsetHeight + 'px'); }
  hdr(); window.addEventListener('resize', hdr);
  if (window.ResizeObserver) new ResizeObserver(hdr).observe($('top'));

  // ------------------------------------------------------------------ G22: Lite 3D button
  $('lite-btn').addEventListener('click', function () { var v = APP.view3d(); if (v) v.setLite(!v.isLite(), 'manual'); });

  // ------------------------------------------------------------------ H27: QR code (generated here, offline)
  var q = $('gh-qr');
  if (window.QRGEN && window.qrcode) q.innerHTML = window.QRGEN.svg(window.QRGEN.matrix(window.qrcode, q.getAttribute('data-qr')), 128);
  else q.textContent = 'QR library missing';

  APP.ui = { setExplain: setExplain, openPop: openPop, closePop: closePop };
})();
