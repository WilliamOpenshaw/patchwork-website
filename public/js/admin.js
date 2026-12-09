// Moderation page (admins only).
(function () {
  var el = pw.el;
  var ROLE_LABELS = { member: 'member', admin: 'admin', super: 'super user' };
  var note = document.getElementById('admin-note');
  var body = document.getElementById('admin-body');

  async function load() {
    var user = await pw.ready;
    if (!pw.isAdmin(user)) {
      note.textContent = 'Only admins can see this page.';
      return;
    }
    var isSuper = user.role === 'super';
    note.textContent = isSuper
      ? 'Review reported content and manage members. As a super user, you can also change who is an admin.'
      : 'Review reported content and manage members.';
    body.hidden = false;
    var updateLink = document.getElementById('admin-update-link');
    if (updateLink) updateLink.hidden = !isSuper;

    var r = await pw.api('/api/admin/reports');
    var box = document.getElementById('reports');
    box.replaceChildren();
    if (!r.reports.length) box.appendChild(el('p', { class: 'muted', text: 'No open reports. 🎉' }));
    r.reports.forEach(function (rep) {
      var link = rep.post_id ? '/post/' + rep.post_id + (rep.kind === 'comment' ? '#c' + rep.target_id : '') : null;
      box.appendChild(
        el('div', { class: 'card report' }, [
          el('p', {}, [
            el('strong', { text: rep.kind === 'post' ? 'Post' : 'Reply' }),
            ' reported by @' + (rep.reporter || 'deleted user') + ' · ' + pw.when(rep.created_at),
          ]),
          rep.reason ? el('p', { text: 'Reason: ' + rep.reason }) : null,
          el('blockquote', { text: rep.preview || '(already deleted)' }),
          el('p', { class: 'item-actions' }, [
            link ? el('a', { href: link, target: '_blank', text: 'Open' }) : null,
            el('button', {
              type: 'button',
              class: 'link-btn',
              text: 'Mark as handled',
              onclick: async function () {
                await pw.api('/api/admin/reports/' + rep.id + '/resolve', { method: 'POST' });
                load();
              },
            }),
          ]),
        ])
      );
    });

    var u = await pw.api('/api/admin/users');
    var tbody = document.querySelector('#users tbody');
    tbody.replaceChildren.apply(
      tbody,
      u.users.map(function (m) {
        return el('tr', { class: m.banned ? 'banned' : '' }, [
          el('td', { text: '@' + m.username }),
          el('td', {}, [
            isSuper && m.id !== user.id
              ? roleChooser(m)
              : (ROLE_LABELS[m.role] || m.role) + (m.banned ? ' (suspended)' : ''),
          ]),
          el('td', { text: pw.when(m.created_at) }),
          el('td', { text: String(m.posts) }),
          el('td', { text: String(m.comments) }),
          el('td', { class: 'member-actions' }, [
            el('button', {
              type: 'button',
              class: 'link-btn',
              text: 'Reset link',
              hidden: m.role === 'super' && !isSuper ? 'hidden' : null,
              'aria-label': 'Make a password reset link for @' + m.username,
              onclick: function () {
                makeResetLink(m);
              },
            }),
            m.id === user.id || (m.role === 'super' && !isSuper)
              ? ''
              : el('button', {
                  type: 'button',
                  class: 'link-btn' + (m.banned ? '' : ' danger'),
                  text: m.banned ? 'Unsuspend' : 'Suspend',
                  onclick: async function () {
                    if (!m.banned && !confirm('Suspend @' + m.username + '? They will be logged out and unable to post.')) return;
                    await pw.api('/api/admin/users/' + m.id + '/ban', { method: 'POST', body: { banned: !m.banned } });
                    load();
                  },
                }),
          ]),
        ]);
      })
    );
  }
  // Super users: a role menu and a Save button for each member.
  function roleChooser(m) {
    var id = 'role-' + m.id;
    var select = el(
      'select',
      { id: id },
      ['member', 'admin', 'super'].map(function (r) {
        return el('option', { value: r, text: ROLE_LABELS[r], selected: r === m.role ? 'selected' : null });
      })
    );
    var save = el('button', {
      type: 'button',
      class: 'link-btn',
      text: 'Save',
      'aria-label': 'Save role for @' + m.username,
      onclick: async function () {
        var role = select.value;
        if (role === m.role) return;
        var warn =
          role === 'super'
            ? '\n\nSuper users can do everything an admin can, and can also make or remove admins and super users, including you.'
            : '';
        if (!confirm('Make @' + m.username + ' ' + (role === 'admin' ? 'an admin' : role === 'super' ? 'a super user' : 'a regular member') + '?' + warn)) {
          select.value = m.role;
          return;
        }
        try {
          await pw.api('/api/admin/users/' + m.id + '/role', { method: 'POST', body: { role: role } });
          load();
        } catch (ex) {
          alert(ex.message);
          select.value = m.role;
        }
      },
    });
    return el('span', { class: 'role-chooser' }, [
      el('label', { for: id, class: 'visually-hidden', text: 'Role for @' + m.username }),
      select,
      save,
      m.banned ? el('span', { text: ' (suspended)' }) : null,
    ]);
  }

  // Password reset links for members who are locked out.
  var resetBox = document.getElementById('reset-result');
  var resetUrl = document.getElementById('reset-url');
  var resetCopy = document.getElementById('reset-copy');
  async function makeResetLink(m) {
    var ok = confirm(
      'Make a password reset link for @' + m.username + '?\n\n' +
        'Only do this if you are sure the request really came from them, for example they asked you in person or somewhere you already know is them. ' +
        'Their old password keeps working until they use the link.'
    );
    if (!ok) return;
    try {
      var r = await pw.api('/api/admin/users/' + m.id + '/reset-link', { method: 'POST' });
      document.getElementById('reset-who').textContent = '@' + m.username;
      resetUrl.value = location.origin + r.path;
      resetCopy.textContent = 'Copy link';
      resetBox.hidden = false;
      resetBox.scrollIntoView({ block: 'nearest' });
      resetUrl.focus();
      resetUrl.select();
    } catch (ex) {
      alert(ex.message);
    }
  }
  // (Guarded so the page still works if an older admin.html is cached.)
  if (resetCopy) resetCopy.addEventListener('click', function () {
    resetUrl.select();
    var done = function () {
      resetCopy.textContent = 'Copied';
    };
    if (navigator.clipboard) navigator.clipboard.writeText(resetUrl.value).then(done, function () {});
    else if (document.execCommand('copy')) done();
  });

  load().catch(function (ex) {
    note.textContent = ex.message;
  });
})();
