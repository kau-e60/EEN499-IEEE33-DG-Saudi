/* QR code for the repository link, generated offline with vendor/qrcode.js (qrcode-generator, Kazuhiko Arase, MIT).
   Shared by the page footer and tests/engine.test.mjs (which decodes it back and compares the string). */
(function (root) {
  'use strict';
  function matrix(lib, text) {
    var q = lib(0, 'M'); q.addData(text, 'Byte'); q.make();
    var n = q.getModuleCount(), m = [];
    for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(q.isDark(r, c)); m.push(row); }
    return m;
  }
  function svg(m, size, color) {
    var n = m.length, quiet = 4, N = n + 2 * quiet, d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (m[r][c]) d += 'M' + (c + quiet) + ' ' + (r + quiet) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + N + ' ' + N + '" width="' + size + '" height="' + size + '" shape-rendering="crispEdges" role="img" aria-label="QR code">' +
      '<rect width="' + N + '" height="' + N + '" fill="#fff"/><path d="' + d + '" fill="' + (color || '#1C5327') + '"/></svg>';
  }
  root.QRGEN = { matrix: matrix, svg: svg };
})(typeof window !== 'undefined' ? window : globalThis);
