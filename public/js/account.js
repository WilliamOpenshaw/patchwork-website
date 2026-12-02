// Login and signup forms.
(function () {
  var form = document.getElementById('auth-form');
  var err = form.querySelector('.form-error');
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    err.textContent = '';
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await pw.api('/api/' + form.dataset.action, {
        method: 'POST',
        body: { username: form.username.value, password: form.password.value },
      });
      var next = form.next.value || new URLSearchParams(location.search).get('next') || '/';
      // Only allow same-site paths.
      location.href = /^\/(?![\/\\])/.test(next) ? next : '/';
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false;
    }
  });
})();
