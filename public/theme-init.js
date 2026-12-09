// CSP-safe synchronous FOUC prevention for Chestlist Warm Dark Mode
(function () {
  try {
    var mode = window.localStorage.getItem('chestlist_color_mode');
    if (mode === 'dark' || mode === 'light') {
      document.documentElement.setAttribute('data-mode', mode);
      var meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute('content', mode);
    }
  } catch (e) {
    // Ignore restricted storage environments; defaults to Sand & Terracotta Light
  }
})();
