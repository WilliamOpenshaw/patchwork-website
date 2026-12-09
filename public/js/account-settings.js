// Account settings page (/account): see your account, change your username
// or password.
(function () {
  var area = document.getElementById('account-settings');
  var guest = document.getElementById('account-guest');

  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }

  async function load() {
    var a = await pw.api('/api/account');
    document.getElementById('acct-username').textContent = '@' + a.username;
    document.getElementById('acct-role').textContent = a.role;
    var joined = new Date(a.created_at.replace(' ', 'T') + 'Z');
    document.getElementById('acct-joined').textContent = joined.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    document.getElementById('acct-posts').textContent = plural(a.posts, 'patch', 'patches');
    document.getElementById('acct-replies').textContent = plural(a.replies, 'reply', 'replies');
    document.getElementById('new-username').value = a.username;
    document.getElementById('pw-username').value = a.username;
  }

  // Wires up a form: sends its fields as JSON, shows the error or a thank-you.
  function wire(form, url, fields, done) {
    var err = form.querySelector('.form-error');
    var ok = form.querySelector('.form-ok');
    var btn = form.querySelector('button[type=submit]');
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      err.textContent = '';
      ok.textContent = '';
      var body = {};
      fields.forEach(function (f) {
        body[f] = form.elements[f].value;
      });
      btn.disabled = true;
      try {
        var d = await pw.api(url, { method: 'POST', body: body });
        ok.textContent = done(d);
      } catch (ex) {
        err.textContent = ex.message;
      }
      btn.disabled = false;
    });
  }

  pw.ready.then(async function (user) {
    if (!user) {
      guest.hidden = false;
      return;
    }
    area.hidden = false;
    try {
      await load();
    } catch (ex) {
      document.getElementById('acct-username').textContent = ex.message;
    }
    wire(document.getElementById('username-form'), '/api/account/username', ['username'], function (d) {
      document.getElementById('acct-username').textContent = '@' + d.username;
      document.getElementById('pw-username').value = d.username;
      var nav = document.querySelector('.nav-user');
      if (nav) {
        nav.textContent = '@' + d.username;
        nav.setAttribute('aria-label', 'Account settings for @' + d.username);
      }
      return 'Saved. You are now @' + d.username + '.';
    });
    var pwForm = document.getElementById('password-form');
    wire(pwForm, '/api/account/password', ['current', 'password', 'password2'], function () {
      ['current', 'password', 'password2'].forEach(function (f) {
        pwForm.elements[f].value = '';
      });
      return 'Your new password is saved.';
    });
  });
})();
