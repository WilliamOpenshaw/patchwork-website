// Activity log page (admins only): status, events, visits, uptime, starts and stops.
(function () {
  var el = pw.el;
  var note = document.getElementById('activity-note');
  var body = document.getElementById('activity-body');
  var list = document.getElementById('activity-list');
  var more = document.getElementById('activity-more');
  var category = document.getElementById('activity-category');
  var warningsOnly = document.getElementById('activity-warnings');
  var oldest = null;

  var CATEGORY_NAMES = {
    site: 'Site',
    account: 'Account',
    forum: 'Forum',
    moderation: 'Moderation',
    admin: 'Admin',
    backup: 'Backup',
  };
  var HOW_STOPPED = {
    stopped: 'Stopped normally',
    crashed: 'Crashed',
    unexpected: 'Stopped suddenly (power cut, forced restart or crash)',
  };

  // The database stores times in UTC as 'YYYY-MM-DD HH:MM:SS'.
  function toDate(s) {
    return new Date(String(s).replace(' ', 'T') + 'Z');
  }
  function when(s) {
    return toDate(s).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
  function timeEl(s) {
    var d = toDate(s);
    return el('time', { datetime: d.toISOString(), title: d.toLocaleString(), text: when(s) });
  }
  function span(from, to) {
    var min = Math.max(0, Math.round((toDate(to) - toDate(from)) / 60000));
    if (min < 60) return min + ' min';
    var h = Math.floor(min / 60);
    if (h < 48) return h + ' h ' + (min % 60) + ' min';
    return Math.round(h / 24) + ' days';
  }
  function percent(p) {
    return p === null || p === undefined ? 'not enough data yet' : p + '%';
  }
  function dayName(day) {
    var parts = day.split('-');
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function statusItem(label, value, extra, warn) {
    return el('div', { class: 'status-item' + (warn ? ' warn' : '') }, [
      el('dt', { text: label }),
      el('dd', {}, [el('strong', { text: value }), extra ? el('span', { class: 'muted', text: extra }) : null]),
    ]);
  }

  function renderStatus(s) {
    var box = document.getElementById('status');
    var backup = s.lastBackup;
    var backupAge = backup ? (Date.now() - toDate(backup.at)) / 36e5 : null;
    var backupWarn = !backup || backup.level === 'warning' || backupAge > 36;
    box.replaceChildren(
      statusItem('Site', s.runningSince ? 'Running since ' + when(s.runningSince) : 'Running', s.version ? 'Version ' + s.version + ' · Node ' + s.node : 'Node ' + s.node),
      statusItem(
        'Uptime, last 24 hours',
        s.uptime.day === null ? 'Not enough data yet' : s.uptime.day + '%',
        s.uptime.day === null
          ? 'Shows after the site has run for an hour or two'
          : 'Last 7 days: ' + percent(s.uptime.week) + ' · 30 days: ' + percent(s.uptime.month),
        s.uptime.day !== null && s.uptime.day < 95
      ),
      statusItem(
        'Last backup',
        backup ? when(backup.at) : 'None recorded yet',
        backup ? (backup.level === 'warning' ? 'It failed: see the Backups list below' : backupAge > 36 ? 'More than a day and a half ago' : 'OK') : 'Backups show here after the next one runs',
        backupWarn
      ),
      statusItem('Warnings', String(s.warnings24h), 'In the last 24 hours', s.warnings24h > 0),
      statusItem('Failed logins', String(s.failedLogins24h), 'In the last 24 hours', s.failedLogins24h >= 10),
      statusItem('Members', String(s.members)),
      statusItem(
        'Storage',
        s.disk ? s.disk.freeGB + ' GB free' : 'Unknown',
        (s.disk ? 'of ' + s.disk.totalGB + ' GB · ' : '') + (s.databaseMB !== null ? 'Database ' + s.databaseMB + ' MB' : ''),
        s.disk && s.disk.freeGB < 5
      )
    );
  }

  function renderDays(visits, uptime) {
    var up = {};
    uptime.forEach(function (u) {
      up[u.day] = u.percent;
    });
    var maxViews = Math.max.apply(null, visits.days.map(function (d) { return d.views; }).concat([1]));
    var tbody = document.querySelector('#days tbody');
    tbody.replaceChildren.apply(
      tbody,
      visits.days
        .slice()
        .reverse()
        .map(function (d) {
          var p = up[d.day];
          // Set through .style (not a style="" attribute, which the site's security policy blocks).
          var bar = el('span', { class: 'bar', 'aria-hidden': 'true' });
          bar.style.width = Math.round((d.views / maxViews) * 100) + '%';
          return el('tr', { class: p !== null && p !== undefined && p < 95 ? 'low-uptime' : '' }, [
            el('th', { scope: 'row', text: dayName(d.day) }),
            el('td', { text: p === null || p === undefined ? '–' : p + '%' }),
            el('td', { class: 'bar-cell' }, [bar, el('span', { class: 'bar-num', text: String(d.views) })]),
            el('td', { text: String(d.visitors) }),
            el('td', { text: String(d.members) }),
          ]);
        })
    );
    var top = document.getElementById('top-pages');
    top.replaceChildren();
    if (!visits.topPages.length) top.appendChild(el('li', { class: 'muted', text: 'No visits recorded yet.' }));
    visits.topPages.forEach(function (p) {
      var name = p.page.charAt(0) === '/' ? el('a', { href: p.page, text: p.page }) : el('span', { text: p.page });
      top.appendChild(el('li', {}, [name, ' · ' + p.views + ' view' + (p.views === 1 ? '' : 's')]));
    });
  }

  function renderRuns(runs) {
    var tbody = document.querySelector('#runs tbody');
    tbody.replaceChildren.apply(
      tbody,
      runs.map(function (r) {
        var end = r.stopped_at || r.last_seen_at;
        return el('tr', { class: r.how_stopped && r.how_stopped !== 'stopped' ? 'warn-row' : '' }, [
          el('td', {}, timeEl(r.started_at)),
          el('td', {}, r.stopped_at ? timeEl(r.stopped_at) : el('strong', { text: 'Still running' })),
          el('td', { text: span(r.started_at, end) }),
          el('td', { text: r.how_stopped ? HOW_STOPPED[r.how_stopped] || r.how_stopped : '' }),
          el('td', { text: r.version || '' }),
        ]);
      })
    );
  }

  function eventItem(e) {
    return el('li', { class: 'event' + (e.level === 'warning' ? ' warning' : '') }, [
      el('div', { class: 'event-meta' }, [
        timeEl(e.at),
        el('span', { class: 'chip chip-' + e.category, text: CATEGORY_NAMES[e.category] || e.category }),
        e.level === 'warning' ? el('span', { class: 'chip chip-warning', text: 'Warning' }) : null,
      ]),
      el('p', { text: e.summary }),
    ]);
  }

  // Each new request makes older, still-loading ones irrelevant (for example
  // when someone changes both filters quickly), so their answers are ignored.
  var latest = 0;
  async function loadEvents(reset) {
    var mine = ++latest;
    var q = '?category=' + encodeURIComponent(category.value) + (warningsOnly.checked ? '&warnings=1' : '') + (!reset && oldest ? '&before=' + oldest : '');
    var r = await pw.api('/api/admin/activity' + q);
    if (mine !== latest) return;
    if (reset) {
      oldest = null;
      list.replaceChildren();
    }
    if (reset && !r.events.length) list.appendChild(el('li', { class: 'muted', text: 'Nothing here yet.' }));
    r.events.forEach(function (e) {
      list.appendChild(eventItem(e));
      oldest = e.id;
    });
    more.hidden = !r.more;
  }

  async function load() {
    var user = await pw.ready;
    if (!user || user.role !== 'admin') {
      note.textContent = 'Only admins can see this page.';
      return;
    }
    note.textContent = 'What has happened on the site: when it was running, who visited, and what members and admins did. Entries are kept for a year.';
    body.hidden = false;
    var s = await pw.api('/api/admin/status');
    renderStatus(s.status);
    renderDays(s.visits, s.uptime);
    renderRuns(s.runs);
    await loadEvents(true);
  }

  category.addEventListener('change', function () {
    loadEvents(true);
  });
  warningsOnly.addEventListener('change', function () {
    loadEvents(true);
  });
  document.getElementById('activity-filters').addEventListener('submit', function (e) {
    e.preventDefault();
  });
  more.addEventListener('click', function () {
    loadEvents(false);
  });

  load().catch(function (ex) {
    note.textContent = ex.message;
  });
})();
