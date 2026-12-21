/* Home page: footer QR (local generator, no network), LinkedIn guard and the bio More toggle. */
(function () {
  'use strict';
  var q = document.getElementById('gh-qr');
  if (q && window.QRGEN && window.qrcode) q.innerHTML = window.QRGEN.svg(window.QRGEN.matrix(window.qrcode, q.getAttribute('data-qr')), 128);
  // a LinkedIn button is shown only with a valid profile URL
  var LI = /^https:\/\/www\.linkedin\.com\/in\/[A-Za-z0-9_-]+\/?$/;
  Array.prototype.forEach.call(document.querySelectorAll('a.li'), function (a) { if (!LI.test(a.getAttribute('href') || '')) a.hidden = true; });
  // bios: clamped to 5 lines so the three cards keep the same height; "More" shows the rest
  Array.prototype.forEach.call(document.querySelectorAll('.bio-more'), function (b) {
    var p = document.getElementById(b.getAttribute('aria-controls'));
    if (!p) return;
    function check() { if (b.getAttribute('aria-expanded') === 'false') b.hidden = p.scrollHeight <= p.clientHeight + 1; }
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', open ? 'true' : 'false'); b.textContent = open ? 'Less' : 'More';
      p.classList.toggle('open', open);
    });
    check(); window.addEventListener('resize', check);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(check);
  });
})();
