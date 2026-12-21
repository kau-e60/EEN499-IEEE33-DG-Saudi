/* Workbook writer shared by the page (Export Excel) and tests/engine.test.mjs.
   build(XLSX, content) -> Uint8Array (.xlsx). content = ENGINE.reportSheets(...): values only, one header row per sheet.
   SheetJS Community Edition does not write frozen panes, so the header row is frozen by editing each sheet's
   <sheetView> in the zip (XLSX.CFB, bundled with SheetJS). */
(function (root) {
  'use strict';
  var FREEZE = '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>';
  function colWidths(aoa) {
    var w = [];
    aoa.forEach(function (r) { r.forEach(function (v, i) { var n = v == null ? 0 : (typeof v === 'number' ? 12 : String(v).length + 2); w[i] = Math.min(60, Math.max(w[i] || 8, n)); }); });
    return w.map(function (x) { return { wch: x }; });
  }
  function build(XLSX, content) {
    var wb = XLSX.utils.book_new();
    content.order.forEach(function (name) {
      var aoa = content.sheets[name], ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = colWidths(aoa);
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    var u8 = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true }));
    var cfb = XLSX.CFB.read(u8, { type: 'array' }), dec = new TextDecoder(), enc = new TextEncoder();
    content.order.forEach(function (name, i) {
      var e = XLSX.CFB.find(cfb, '/xl/worksheets/sheet' + (i + 1) + '.xml'); if (!e) return;
      var xml = dec.decode(e.content);
      xml = xml.replace(/<sheetView workbookViewId="0"\s*\/>/, FREEZE);
      e.content = enc.encode(xml); e.size = e.content.length;
    });
    return new Uint8Array(XLSX.CFB.write(cfb, { fileType: 'zip', type: 'array', compression: true }));
  }
  root.XLSXBUILD = { build: build, FREEZE: FREEZE };
})(typeof window !== 'undefined' ? window : globalThis);
