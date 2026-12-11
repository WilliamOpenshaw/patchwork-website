// Shared behaviour for every page: menu, reading preferences, Listen buttons, account links.
(function () {
  // ---- tiny helpers shared with other scripts ----
  window.pw = {
    // Fetch wrapper for our API. Adds the header the server requires for changes.
    api: async function (url, opts) {
      opts = opts || {};
      var headers = Object.assign({ 'X-Requested-With': 'patchwork' }, opts.headers || {});
      var body = opts.body;
      if (body && !(body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
      }
      var res = await fetch(url, { method: opts.method || 'GET', headers: headers, body: body, credentials: 'same-origin' });
      var data = {};
      try {
        data = await res.json();
      } catch (e) {}
      if (!res.ok) throw new Error(data.error || 'Something went wrong (' + res.status + ').');
      return data;
    },
    // Build DOM elements safely (text is never parsed as HTML).
    el: function (tag, attrs, children) {
      var n = document.createElement(tag);
      for (var k in attrs || {}) {
        if (k === 'text') n.textContent = attrs[k];
        else if (k === 'class') n.className = attrs[k];
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]);
      }
      [].concat(children || []).forEach(function (c) {
        if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
      return n;
    },
    when: function (iso) {
      var d = new Date(iso.replace(' ', 'T') + 'Z');
      var s = (Date.now() - d) / 1000;
      if (s < 60) return 'just now';
      if (s < 3600) return Math.floor(s / 60) + ' min ago';
      if (s < 86400) return Math.floor(s / 3600) + ' h ago';
      if (s < 604800) return Math.floor(s / 86400) + ' d ago';
      return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    },
    // Admins and super users both get the moderation tools.
    isAdmin: function (user) {
      return !!user && (user.role === 'admin' || user.role === 'super');
    },
    me: null,
    ready: null,
  };

  // Who is logged in? Other scripts can `await pw.ready`.
  pw.ready = pw
    .api('/api/me')
    .then(function (d) {
      pw.me = d.user;
      return d.user;
    })
    .catch(function () {
      return null;
    });

  // ---- mobile menu & Resources dropdown ----
  var toggle = document.querySelector('.menu-toggle');
  var nav = document.getElementById('site-nav');
  toggle.addEventListener('click', function () {
    var open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    nav.classList.toggle('open', !open);
  });

  // Fold the menu into the "Menu" button whenever it doesn't fit on one line.
  var headerInner = document.querySelector('.header-inner');
  var rootCls = document.documentElement.classList;
  function fitNav() {
    var wasOpen = nav.classList.contains('open');
    rootCls.remove('nav-collapsed');
    var tooWide = window.innerWidth < 700 || headerInner.scrollWidth > headerInner.clientWidth + 1;
    rootCls.toggle('nav-collapsed', tooWide);
    if (!tooWide && wasOpen) {
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    }
  }
  window.addEventListener('resize', fitNav);
  document.addEventListener('pw:prefs', fitNav);
  if (document.fonts) document.fonts.ready.then(fitNav);
  fitNav();

  // Dropdown menus (My Patches, Resources). Only one is open at a time.
  var dropdowns = Array.prototype.slice.call(document.querySelectorAll('.nav-dropdown'));
  function setDropdown(dd, open) {
    dd.querySelector('button').setAttribute('aria-expanded', String(open));
    dd.classList.toggle('open', open);
  }
  dropdowns.forEach(function (dd) {
    var btn = dd.querySelector('button');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = btn.getAttribute('aria-expanded') !== 'true';
      dropdowns.forEach(function (other) {
        setDropdown(other, other === dd && open);
      });
    });
  });
  document.addEventListener('click', function (e) {
    dropdowns.forEach(function (dd) {
      if (!dd.contains(e.target)) setDropdown(dd, false);
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      dropdowns.forEach(function (dd) {
        setDropdown(dd, false);
      });
    }
  });

  // ---- reading preferences bar ----
  var prefs = PatchworkPrefs.get();
  var sizeBtns = document.querySelectorAll('[data-size]');
  function markSize(v) {
    sizeBtns.forEach(function (b) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.size) === Number(v)));
    });
  }
  markSize(prefs.size || 1);
  sizeBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      PatchworkPrefs.set({ size: Number(b.dataset.size) });
      markSize(b.dataset.size);
    });
  });
  var weight = document.getElementById('pref-weight');
  var font = document.getElementById('pref-font');
  weight.value = prefs.weight || 'normal';
  font.value = prefs.font || 'standard';
  weight.addEventListener('change', function () {
    PatchworkPrefs.set({ weight: weight.value });
  });
  font.addEventListener('change', function () {
    PatchworkPrefs.set({ font: font.value });
  });

  // Language: pages are built in the chosen language on the server, so save
  // it in a cookie and load the page again.
  var langSelect = document.getElementById('pref-lang');
  var pageLang = document.documentElement.dataset.lang || 'en';
  if (langSelect) {
    langSelect.value = pageLang;
    langSelect.addEventListener('change', function () {
      document.cookie =
        'pw-lang=' + encodeURIComponent(langSelect.value) + '; path=/; max-age=31536000; samesite=lax' + (location.protocol === 'https:' ? '; secure' : '');
      location.reload();
    });
  }

  // ---- Listen buttons (read text aloud with the browser's built-in voice) ----
  var speaking = null;
  function resetListen() {
    document.querySelectorAll('.btn-listen.playing').forEach(function (b) {
      b.classList.remove('playing');
      b.lastChild.textContent = b.dataset.label;
    });
    speaking = null;
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-listen]');
    if (!btn) return;
    if (!('speechSynthesis' in window)) {
      alert("Sorry, your browser can't read pages aloud.");
      return;
    }
    var wasThis = speaking === btn;
    speechSynthesis.cancel();
    resetListen();
    if (wasThis) return; // second click = stop
    var target = document.querySelector(btn.dataset.listen);
    if (!target) return;
    // Read <details> content too, even when collapsed.
    // Group the text by language, so English and Chinese are each read in
    // their own voice when both are shown.
    var parts = [];
    Array.from(target.querySelectorAll('h2,h3,p,li,dt,dd,summary ~ *'))
      .filter(function (n) {
        return !n.closest('summary');
      })
      .forEach(function (n) {
        var text = n.textContent.trim();
        if (!text) return;
        var langEl = n.closest('[lang]');
        var lang = langEl ? langEl.getAttribute('lang') : 'en';
        var last = parts[parts.length - 1];
        if (last && last.lang === lang) last.text += '. ' + text;
        else parts.push({ lang: lang, text: text });
      });
    if (!parts.length) parts.push({ lang: document.documentElement.lang, text: target.textContent });
    btn.dataset.label = btn.dataset.label || btn.lastChild.textContent;
    btn.lastChild.textContent = { zh: '停止', both: 'Stop · 停止' }[pageLang] || 'Stop';
    btn.classList.add('playing');
    speaking = btn;
    // Only reset if this button is still the one speaking (cancelling an
    // earlier reading reports an error on its leftover parts).
    var done = function () {
      if (speaking === btn) resetListen();
    };
    parts.forEach(function (p, i) {
      var u = new SpeechSynthesisUtterance(p.text.replace(/\.\s*\./g, '.'));
      u.lang = p.lang;
      u.rate = 0.95;
      u.onerror = done;
      if (i === parts.length - 1) u.onend = done;
      speechSynthesis.speak(u);
    });
  });
  window.addEventListener('pagehide', function () {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  });

  // ---- "Date made" boxes can't pick a day after today ----
  var now = new Date();
  var today = [now.getFullYear(), ('0' + (now.getMonth() + 1)).slice(-2), ('0' + now.getDate()).slice(-2)].join('-');
  document.querySelectorAll('input[type=date][name=made_on]').forEach(function (i) {
    i.max = today;
  });

  // ---- login/signup links remember where you were ----
  document.querySelectorAll('a[data-next]').forEach(function (a) {
    var next = new URLSearchParams(location.search).get('next') || location.pathname;
    if (next !== '/login' && next !== '/signup') a.href += '?next=' + encodeURIComponent(next);
  });

  // ---- account area in the header ----
  var area = document.getElementById('account-area');
  pw.ready.then(function (user) {
    var el = pw.el;
    if (!user) {
      area.append(
        el('a', { href: '/login?next=' + encodeURIComponent(location.pathname), class: 'nav-login', text: 'Log in' }),
        el('a', { href: '/signup?next=' + encodeURIComponent(location.pathname), class: 'nav-signup', text: 'Sign up' })
      );
      return;
    }
    if (pw.isAdmin(user)) area.append(el('a', { href: '/admin', text: 'Moderation' }));
    area.append(
      el('a', { href: '/account', class: 'nav-user', 'aria-label': 'Account settings for @' + user.username, text: '@' + user.username }),
      el('button', {
        type: 'button',
        class: 'nav-logout',
        text: 'Log out',
        onclick: async function () {
          await pw.api('/api/logout', { method: 'POST' });
          location.reload();
        },
      })
    );
  })
    // The account links arrive after the first fitNav(), so check again:
    // at large text sizes they can be what pushes the menu off the screen.
    .then(fitNav);
})();
