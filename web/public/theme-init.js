// Blocking, tiny, same-origin (CSP forbids inline scripts): applies the saved theme before first paint.
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('arcade.settings') || '{}');
    var r = document.documentElement;
    if (s.theme === 'light' || s.theme === 'dark') {
      r.setAttribute('data-theme', s.theme);
      var c = s.theme === 'dark' ? '#14201f' : '#f4f1ea'; // status-bar colour follows the override
      document.getElementById('tc-light').setAttribute('content', c);
      document.getElementById('tc-dark').setAttribute('content', c);
    }
    if (s.palette === 'cb') r.setAttribute('data-palette', 'cb');
  } catch (e) {}
})();
