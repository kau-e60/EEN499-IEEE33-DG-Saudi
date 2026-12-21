/* Light / dark theme, shared by index.html and simulator.html. Loaded in <head> so the first paint already
   has the right theme. Default: the system setting (prefers-color-scheme). A choice made with the toggle is
   kept in localStorage (inside try/catch: storage may be blocked). Print and Excel always use light:
   the dark variables apply to screen media only, and THEME.withLight() is used while chart images are made. */
(function () {
  'use strict';
  var KEY = 'een499.theme', root = document.documentElement;
  function stored() { try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch (e) { return null; } }
  function system() { return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
  function get() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function paintButtons(t) {
    var bs = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < bs.length; i++) {
      bs[i].setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
      bs[i].setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      var l = bs[i].querySelector('.tl'); if (l) l.textContent = t === 'dark' ? 'Light' : 'Dark';
    }
  }
  function apply(t, save, quiet) {
    root.setAttribute('data-theme', t);
    root.style.colorScheme = t;
    if (save) { try { localStorage.setItem(KEY, t); } catch (e) { /* storage blocked: the choice lasts for this page only */ } }
    paintButtons(t);
    if (!quiet) { try { document.dispatchEvent(new CustomEvent('themechange', { detail: { theme: t } })); } catch (e) { /* very old browser */ } }
  }
  apply(stored() || system(), false, true);
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)'), onSys = function () { if (!stored()) apply(system(), false); };
    if (mq.addEventListener) mq.addEventListener('change', onSys); else if (mq.addListener) mq.addListener(onSys);
  }
  window.THEME = {
    KEY: KEY, get: get,
    set: function (t) { apply(t === 'dark' ? 'dark' : 'light', true); },
    toggle: function () { apply(get() === 'dark' ? 'light' : 'dark', true); },
    // run fn with the light palette (chart images for print), then restore; no repaint happens in between
    withLight: function (fn) {
      var t = get(); if (t === 'light') return fn();
      apply('light', false); try { return fn(); } finally { apply(t, false); }
    }
  };
  document.addEventListener('DOMContentLoaded', function () {
    paintButtons(get());
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
      if (b) { e.preventDefault(); window.THEME.toggle(); }
    });
  });
})();
