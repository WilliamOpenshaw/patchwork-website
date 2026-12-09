// Update the site page (super users only): shows what's waiting on GitHub,
// runs the update and follows its progress, including the restart.
(function () {
  var el = pw.el;
  var $ = function (id) {
    return document.getElementById(id);
  };
  var note = $('update-note');
  var body = $('update-body');
  var goBtn = $('update-go');
  var checkBtn = $('update-check');
  var errorBox = $('update-error');
  var STATE_TEXT = { waiting: 'Waiting', running: 'Working on it…', done: 'Done ✓', failed: 'Failed', skipped: 'Skipped' };
  var current = null; // the last status from the server
  var watching = null; // the update we're following through the restart

  var short = function (sha) {
    return sha ? sha.slice(0, 7) : 'unknown';
  };

  function showCheck(s) {
    current = s;
    $('update-version').textContent = 'The site is running version ' + short(s.version) + '.';
    var c = s.check;
    var summary = $('update-summary');
    var commits = $('update-commits');
    var problems = $('update-problems');
    commits.replaceChildren();
    problems.replaceChildren();
    commits.hidden = true;
    problems.hidden = true;
    if (!c) summary.textContent = 'Checking GitHub for new changes…';
    else if (c.error) summary.textContent = c.error;
    else if (!c.commits.length) summary.textContent = 'The site is up to date. There are no new changes on GitHub.';
    else {
      summary.textContent =
        (c.commits.length === 1 ? '1 change is' : c.commits.length + ' changes are') + ' waiting on GitHub, newest first:';
      c.commits.forEach(function (m) {
        commits.appendChild(el('li', {}, [el('code', { text: m.sha }), m.subject]));
      });
      commits.hidden = false;
    }
    if (c && c.problems && c.problems.length) {
      summary.appendChild(document.createTextNode(' The site can’t be updated from here yet:'));
      c.problems.forEach(function (p) {
        problems.appendChild(el('li', { text: p }));
      });
      problems.hidden = false;
    }
    var busy = s.job && (s.job.state === 'running' || s.job.state === 'restarting');
    goBtn.disabled = !c || !!c.error || !c.commits.length || (c.problems && c.problems.length > 0) || !!busy || !!watching;
    if (s.job) showJob(s.job);
  }

  function showJob(job) {
    $('update-progress').hidden = false;
    $('update-steps').replaceChildren.apply(
      $('update-steps'),
      job.steps.map(function (st) {
        return el('li', { class: 'update-step ' + st.status }, [
          el('span', { text: st.label }),
          el('span', { class: 'update-step-state', text: STATE_TEXT[st.status] || st.status }),
        ]);
      })
    );
    var result = $('update-result');
    result.className = 'update-result' + (job.state === 'failed' ? ' bad' : '');
    if (job.state === 'running') result.textContent = 'Updating to version ' + short(job.to) + ', started by @' + job.by + '. Please keep this page open.';
    else result.textContent = job.message;
    $('update-details').textContent = job.details || '';
    $('update-details-box').hidden = !job.details;
  }

  function setResult(text, kind) {
    var result = $('update-result');
    result.className = 'update-result' + (kind ? ' ' + kind : '');
    result.textContent = text;
  }

  var wait = function (ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  };

  async function check() {
    errorBox.textContent = '';
    checkBtn.disabled = true;
    try {
      showCheck(await pw.api('/api/admin/update/check', { method: 'POST' }));
    } catch (ex) {
      errorBox.textContent = ex.message;
    }
    checkBtn.disabled = false;
  }

  // Follow an update until it fails or the site is back with the new code.
  async function follow() {
    while (true) {
      await wait(1500);
      var s;
      try {
        s = await pw.api('/api/admin/update');
      } catch (ex) {
        s = null; // the site is restarting
      }
      if (!watching && s && s.job) {
        if (s.job.state === 'restarting') {
          watching = { to: s.job.to, since: Date.now() };
          showJob(s.job);
        } else {
          showCheck(s);
          if (s.job.state !== 'running') return;
          continue;
        }
      }
      if (!watching) return;
      if (s && s.version === watching.to) {
        var to = watching.to;
        watching = null;
        $('update-steps').lastChild.className = 'update-step done';
        setResult(
          'All done! The site is running version ' + short(to) + '. If a page looks odd, reload it once (Cmd+Shift+R on a Mac, Ctrl+F5 on Windows).',
          'ok'
        );
        current = s;
        await check();
        return;
      }
      if (Date.now() - watching.since > 90 * 1000) {
        watching = null;
        setResult(
          'The site hasn’t come back with the new code after 90 seconds. Please tell the site owner: the log on the home computer (data/server.log) says what happened.',
          'bad'
        );
        return;
      }
      setResult('Restarting… waiting for the site to come back with version ' + short(watching.to) + '.');
    }
  }

  goBtn.addEventListener('click', async function () {
    var n = current && current.check ? current.check.commits.length : 0;
    var ok = confirm(
      'Update the live site with ' + (n === 1 ? '1 change' : n + ' changes') + ' from GitHub?\n\n' +
        'The site backs up first and runs its tests. If they pass, it restarts and is offline for about 10 seconds.'
    );
    if (!ok) return;
    errorBox.textContent = '';
    goBtn.disabled = true;
    checkBtn.disabled = true;
    try {
      showCheck(await pw.api('/api/admin/update', { method: 'POST' }));
      $('update-progress').scrollIntoView({ block: 'nearest' });
      await follow();
    } catch (ex) {
      errorBox.textContent = ex.message;
      await check();
    }
    checkBtn.disabled = false;
  });
  checkBtn.addEventListener('click', check);

  async function load() {
    var user = await pw.ready;
    if (!user || user.role !== 'super') {
      note.textContent = pw.isAdmin(user)
        ? 'Only super users can update the site. If there’s something new on GitHub, ask a super user or the site owner.'
        : 'Only super users can see this page.';
      return;
    }
    note.textContent = 'Super users only. Every update is recorded in the activity log.';
    body.hidden = false;
    var s = await pw.api('/api/admin/update');
    showCheck(s);
    // An update already running (maybe started in another tab): follow it.
    if (s.job && (s.job.state === 'running' || s.job.state === 'restarting')) {
      checkBtn.disabled = true;
      await follow();
      checkBtn.disabled = false;
    } else await check();
  }

  load().catch(function (ex) {
    note.textContent = ex.message;
  });
})();
