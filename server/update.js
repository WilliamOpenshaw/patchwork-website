// Updating the live site from the website (super users only, at /admin/update).
// Does the same as scripts/update-site-mac.sh and scripts/update-site.ps1:
//   1. checks this folder is on `main` with no changed code files,
//   2. backs up the site's data (npm run backup),
//   3. fast-forwards `main` to GitHub's `main` (never a merge, never forced),
//   4. installs packages if they changed, and runs the tests,
//   5. stops the site so auto-start starts it again with the new code.
// If anything fails after step 3, the previous version is put back and the
// site keeps running as it was.
//
// git and node are run with execFile and fixed arguments (no shell). The only
// values that go into the arguments are commit ids read back from git itself,
// and those are checked to look like commit ids first.
//
// This file loads nothing from the database, so the tests can load it with a
// pretend `run` function (see createUpdater).
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SHA = /^[0-9a-f]{40}$/;
const MINUTE = 60 * 1000;
const LAUNCHD_LABEL = 'com.patchwork.site';

// Runs a program without a shell. Never throws: resolves { ok, code, out }.
function execRunner(cwd) {
  return (file, args, { timeout = 2 * MINUTE, env = {} } = {}) =>
    new Promise((resolve) => {
      execFile(
        file,
        args,
        {
          cwd,
          timeout,
          maxBuffer: 20 * 1024 * 1024,
          windowsHide: true,
          // Never wait for someone to type a GitHub password.
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
        },
        (err, stdout, stderr) => {
          const out = `${stdout || ''}${stderr || ''}`.trim();
          if (!err) return resolve({ ok: true, code: 0, out });
          const code = typeof err.code === 'number' ? err.code : -1;
          resolve({ ok: false, code, out: out || err.message });
        }
      );
    });
}

// npm is a .cmd file on Windows, which can't be run without a shell, so we
// run npm's own script with this copy of Node instead.
function findNpmCli() {
  const dir = path.dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((p) => p && /npm-cli\.js$/.test(p) && fs.existsSync(p)) || null;
}

// The site can only restart itself if something starts it again when it
// stops: the Mac LaunchAgent (KeepAlive) or the Windows "Patchwork" task's
// restart loop (scripts/start-patchwork.ps1 sets PATCHWORK_AUTOSTART=1). Never under `npm run dev`, which restarts as files change.
function autoStarted(env = process.env, platform = process.platform) {
  if (process.execArgv.some((a) => /^--watch(-path)?(=|$)/.test(a))) return false; // not --watch-kill-signal etc.
  if (env.PATCHWORK_AUTOSTART === '1') return true;
  return platform === 'darwin' && env.XPC_SERVICE_NAME === LAUNCHD_LABEL;
}

// How the update runs the tests: like they would run in Terminal. Not on the
// live port, and without the markers that say "this is the auto-start
// service" (macOS gives XPC_SERVICE_NAME to everything the LaunchAgent
// starts), or the tests' own copy of the site would think it can restart.
const TEST_ENV = { PORT: '', HOST: '', NODE_ENV: '', PATCHWORK_AUTOSTART: '', XPC_SERVICE_NAME: '' };

// npm runs package scripts such as "node --test" through a shell, which looks
// for `node` on PATH. Background services (the Mac LaunchAgent) start with a
// short PATH that may not include where Node is installed (~/.local/node/bin),
// so put the folder of the Node running this site first. Windows spells the
// variable "Path", so reuse whatever spelling is already there.
function nodeOnPath(node, env = process.env) {
  if (!path.isAbsolute(node)) return {};
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  return { [key]: [path.dirname(node), env[key]].filter(Boolean).join(path.delimiter) };
}

const lastLines = (text, n = 15) => String(text || '').trim().split(/\r?\n/).slice(-n).join('\n');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const STEPS = [
  ['backup', 'Back up members, posts and pictures'],
  ['download', 'Download the new code from GitHub'],
  ['packages', 'Install packages (only if they changed)'],
  ['tests', 'Run the tests'],
  ['restart', 'Restart the site'],
];

// Options (all optional, for the tests):
//   repo        folder to update (default: this project)
//   run         (file, args, opts) => Promise<{ ok, code, out }>
//   record      activity.record
//   restart     stops the process so auto-start starts it again
//   canRestart  () => boolean
//   npmCli      path to npm-cli.js, or null
//   node        path to node
//   backupScript
//   restartDelay  ms to wait before restarting, so the browser sees "done"
function createUpdater(opts = {}) {
  const repo = opts.repo || ROOT;
  const run = opts.run || execRunner(repo);
  const record = opts.record || (() => {});
  const restart = opts.restart || (() => process.exit(0));
  const canRestart = opts.canRestart || autoStarted;
  const npmCli = 'npmCli' in opts ? opts.npmCli : findNpmCli();
  const node = opts.node || process.execPath;
  const backupScript = opts.backupScript || path.join(ROOT, 'scripts', 'backup.js');
  const restartDelay = opts.restartDelay ?? 2000;

  let running = null; // the version this process is running, read once
  let check = null; // the last check of GitHub
  let job = null; // the update in progress, or the last one

  const git = (...args) => run('git', args);
  const npm = (args, timeout) =>
    run(node, npmCli ? [npmCli, ...args] : args, {
      timeout,
      // Run the tests like they would run in Terminal (TEST_ENV), and make
      // sure npm's scripts ("node --test") find this same Node.
      env: { ...TEST_ENV, ...nodeOnPath(node) },
    });

  async function runningVersion() {
    if (running === null) {
      const r = await git('rev-parse', 'HEAD');
      running = r.ok && SHA.test(r.out) ? r.out : '';
    }
    return running;
  }

  // What's here right now: branch, changed files, current commit.
  async function local() {
    const branch = await git('rev-parse', '--abbrev-ref', 'HEAD');
    if (!branch.ok) return { error: "Couldn't read this folder's code with git. Is git installed on the home computer?" };
    const status = await git('status', '--porcelain', '--untracked-files=no');
    const head = await git('rev-parse', 'HEAD');
    if (!status.ok || !head.ok || !SHA.test(head.out)) return { error: "Couldn't read this folder's code with git." };
    return { branch: branch.out, clean: status.out === '', head: head.out };
  }

  // Reasons not to update, in the order someone would fix them.
  function problems(here, { needRestart = true } = {}) {
    const list = [];
    if (here.error) return [here.error];
    if (here.branch !== 'main') {
      list.push(`The site's folder is on the branch "${here.branch}", not "main". The owner needs to run "git switch main" on the home computer first.`);
    }
    if (!here.clean) {
      list.push("Someone changed code files on the home computer, and those changes aren't saved in GitHub. The owner needs to commit or undo them first (git status shows them).");
    }
    if (needRestart && !canRestart()) {
      list.push(
        "This copy of the site wasn't started by auto-start, so it can't restart itself with the new code. The owner can update it with the update script on the home computer instead."
      );
    }
    return list;
  }

  // Ask GitHub what's new. Never changes any files except git's own record
  // of what's on GitHub.
  async function refresh() {
    const here = await local();
    const result = { checkedAt: new Date().toISOString(), branch: here.branch || null, clean: !!here.clean, head: here.head || null };
    result.problems = problems(here);
    if (here.error) return (check = { ...result, error: here.error, commits: [] });
    const fetched = await git('fetch', '--quiet', 'origin', 'main');
    if (!fetched.ok) return (check = { ...result, error: "Couldn't reach GitHub to check for changes. Try again in a few minutes.", commits: [] });
    const target = await git('rev-parse', 'origin/main');
    if (!target.ok || !SHA.test(target.out)) return (check = { ...result, error: "Couldn't read GitHub's main branch.", commits: [] });
    result.target = target.out;
    const log = await git('log', '--format=%H%x1f%s', `${here.head}..${target.out}`);
    result.commits = log.ok
      ? log.out
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [sha, subject] = line.split('\x1f');
            return { sha: sha.slice(0, 7), subject: subject || '' };
          })
      : [];
    // Fast-forward only: GitHub's main must already contain everything here.
    const ancestor = await git('merge-base', '--is-ancestor', here.head, target.out);
    if (!ancestor.ok) {
      result.problems.push(
        "The code on the home computer has changes that aren't on GitHub's main branch, so it can't simply move forward. The owner needs to sort this out on the home computer."
      );
    }
    return (check = result);
  }

  async function status() {
    return { version: await runningVersion(), check, job: job && { ...job, steps: job.steps.map((s) => ({ ...s })) }, canRestart: canRestart() };
  }

  // Starts an update. Resolves { error } if it can't start, or { started: true }
  // once the checks have passed. The rest happens in the background: watch it with status().
  async function start(user) {
    if (job && job.state === 'running') return { error: 'An update is already running. Its progress is shown on this page.' };
    if (job && job.state === 'restarting') return { error: 'The site is restarting with the new code. Please wait a moment.' };
    const c = await refresh();
    if (c.error) return { error: c.error };
    if (c.problems.length) return { error: c.problems[0] };
    if (c.head === c.target) return { error: 'The site is already up to date. Nothing to update.' };
    const packagesChanged = await git('diff', '--name-only', c.head, c.target, '--', 'package.json', 'package-lock.json');
    if (!packagesChanged.ok) return { error: "Couldn't compare the new code with the old." };
    const needsInstall = packagesChanged.out !== '';
    if (needsInstall && !npmCli) {
      return { error: "This update adds or changes packages, and the site couldn't find npm to install them. The owner can run the update script on the home computer instead." };
    }

    job = {
      state: 'running',
      by: user.username,
      from: c.head,
      to: c.target,
      changes: c.commits.length,
      startedAt: new Date().toISOString(),
      message: '',
      details: '',
      steps: STEPS.map(([key, label]) => ({ key, label, status: 'waiting' })),
    };
    record('site', 'update.start', `@${user.username} started updating the site to version ${c.target.slice(0, 7)} (${plural(c.commits.length, 'change')}).`, {
      user,
    });
    work(job, { needsInstall }).catch((err) => finish(job, false, `The update stopped unexpectedly: ${err.message}`, ''));
    return { started: true };
  }

  const step = (j, key) => j.steps.find((s) => s.key === key);
  function finish(j, ok, message, details) {
    j.state = ok ? 'restarting' : 'failed';
    j.message = message;
    j.details = lastLines(details);
    j.finishedAt = new Date().toISOString();
    for (const s of j.steps) if (s.status === 'running') s.status = ok ? 'done' : 'failed';
    if (!ok) {
      for (const s of j.steps) if (s.status === 'waiting') s.status = 'skipped';
      record('site', 'update.failed', `The site update by @${j.by} didn't finish: ${message}`, { level: 'warning' });
    }
  }

  async function work(j, { needsInstall }) {
    const begin = (key) => (step(j, key).status = 'running');
    const done = (key, status = 'done') => (step(j, key).status = status);

    // 1. Backup. Nothing has changed yet if this fails.
    begin('backup');
    const backup = await run(node, [backupScript], { timeout: 10 * MINUTE });
    if (!backup.ok) return finish(j, false, 'The backup failed, so nothing was changed. The site is still running as before.', backup.out);
    done('backup');

    // 2. Fast-forward main. Check again that nobody changed anything meanwhile.
    begin('download');
    const here = await local();
    if (here.error || problems(here).length || here.head !== j.from) {
      return finish(j, false, 'The code on the home computer changed while updating, so nothing was changed. Check this page again.', '');
    }
    const merged = await git('merge', '--ff-only', '--quiet', j.to);
    if (!merged.ok) return finish(j, false, "Downloading the new code didn't work, so nothing was changed. The site is still running as before.", merged.out);
    done('download');

    // Put the previous version back (only ever moves main back to where it was).
    async function putBack(why, out) {
      const reset = await git('reset', '--keep', j.from);
      let extra = '';
      if (needsInstall) {
        const reinstall = await npm(['ci', '--no-audit', '--no-fund'], 10 * MINUTE);
        if (!reinstall.ok) extra = ' Putting the old packages back also failed, so the owner should run "npm ci" on the home computer.';
      }
      if (!reset.ok) {
        return finish(j, false, `${why} Putting the previous version back also failed. The site is still running the old code, but the owner should check the home computer before it restarts.`, `${out}\n${reset.out}`);
      }
      finish(j, false, `${why} The previous version was put back, and the site is still running as before.${extra}`, out);
    }

    // 3. Packages.
    if (needsInstall) {
      begin('packages');
      const install = await npm(['ci', '--no-audit', '--no-fund'], 10 * MINUTE);
      if (!install.ok) return putBack('Installing packages failed.', install.out);
      done('packages');
    } else {
      done('packages', 'skipped');
    }

    // 4. Tests, on a throwaway copy of the site (never the live data).
    begin('tests');
    const tests = await npm(npmCli ? ['test', '--silent'] : ['--test'], 10 * MINUTE);
    if (!tests.ok) return putBack('The tests failed.', tests.out);
    done('tests');

    // 5. Restart. Auto-start brings the site back a few seconds later.
    begin('restart');
    record('site', 'update.done', `@${j.by} updated the site to version ${j.to.slice(0, 7)}. Restarting with the new code.`);
    finish(j, true, 'The new code passed its tests. The site is restarting now, which takes about 10 seconds.', '');
    setTimeout(restart, restartDelay).unref?.();
  }

  return { status, refresh, start, STEPS };
}

module.exports = { createUpdater, autoStarted, findNpmCli, execRunner, nodeOnPath, TEST_ENV, LAUNCHD_LABEL, SHA };
