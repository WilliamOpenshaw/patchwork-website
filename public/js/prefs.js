// Runs before the page paints: applies the visitor's saved reading preferences.
(function () {
  var FONT_CSS = {
    atkinson: ['atkinson-hyperlegible-next/latin-400.css', 'atkinson-hyperlegible-next/latin-700.css'],
    lexend: ['lexend/latin-400.css', 'lexend/latin-700.css'],
    dyslexic: ['opendyslexic/latin-400.css', 'opendyslexic/latin-700.css'],
  };
  var loaded = {};

  function load() {
    try {
      return JSON.parse(localStorage.getItem('pw-prefs')) || {};
    } catch (e) {
      return {};
    }
  }

  function apply(p) {
    var root = document.documentElement;
    root.style.setProperty('--text-scale', String(p.size || 1));
    root.dataset.weight = p.weight || 'normal';
    root.dataset.font = p.font || 'standard';
    (FONT_CSS[p.font] || []).forEach(function (href) {
      if (loaded[href]) return;
      loaded[href] = true;
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = '/fonts/' + href;
      document.head.appendChild(l);
    });
  }

  window.PatchworkPrefs = {
    get: load,
    set: function (changes) {
      var p = Object.assign(load(), changes);
      try {
        localStorage.setItem('pw-prefs', JSON.stringify(p));
      } catch (e) {}
      apply(p);
      // Let the menu re-check whether it still fits once the new font has loaded.
      setTimeout(function () {
        document.dispatchEvent(new Event('pw:prefs'));
      }, 50);
      if (document.fonts) document.fonts.ready.then(function () {
        document.dispatchEvent(new Event('pw:prefs'));
      });
      return p;
    },
  };
  apply(load());
  // Start with the compact menu on small screens (site.js fine-tunes this).
  if (window.innerWidth < 700) document.documentElement.classList.add('nav-collapsed');
})();
