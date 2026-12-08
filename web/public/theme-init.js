// Blocking, tiny, same-origin (CSP forbids inline scripts): applies the saved theme before first paint.
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('arcade.settings') || '{}');
    var r = document.documentElement;
    if (s.theme === 'light' || s.theme === 'dark') r.setAttribute('data-theme', s.theme);
    if (s.palette === 'cb') r.setAttribute('data-palette', 'cb');
  } catch (e) {}
})();
