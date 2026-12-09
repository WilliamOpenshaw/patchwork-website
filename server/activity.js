// Activity log for admins: what happened on the site, when it was up, and how
// many people visited. Everything lives in the same SQLite database as the
// rest of the site (so the daily backup covers it) in three tables:
//
//   activity      one row per event: site started/stopped, logins, posts,
//                 moderation, content edits, backups...
//   uptime_hours  minutes the site was running, per hour (local time).
//                 Hours with fewer than 60 minutes = the site was down, or
//                 the computer was asleep or switched off.
//   visits_daily  page views and visitors per day and page (local time).
//
// Privacy: no IP addresses or passwords are stored. Visitors are counted with
// a hash that uses a random secret which changes every day and is only kept
// in memory, so visits can't be linked across days.
//
// Recording must never break the site, so every write is wrapped in try/catch.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR } = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS activity (
  id       INTEGER PRIMARY KEY,
  at       TEXT NOT NULL DEFAULT (datetime('now')),
  category TEXT NOT NULL,              -- site | account | forum | moderation | admin | backup
  action   TEXT NOT NULL,              -- e.g. 'login', 'post.delete'
  level    TEXT NOT NULL DEFAULT 'info', -- info | warning
  user_id  INTEGER,                    -- who did it (kept even if the account is deleted)
  username TEXT,
  summary  TEXT NOT NULL               -- plain-language sentence shown to admins
);
CREATE INDEX IF NOT EXISTS activity_category ON activity(category, id DESC);
CREATE INDEX IF NOT EXISTS activity_level ON activity(level, id DESC);
CREATE TABLE IF NOT EXISTS uptime_hours (
  hour    TEXT PRIMARY KEY,            -- 'YYYY-MM-DD HH', local time
  minutes INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS site_runs (
  id           INTEGER PRIMARY KEY,
  started_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  stopped_at   TEXT,
  how_stopped  TEXT,                   -- stopped | crashed | unexpected (NULL while running)
  version      TEXT
);
CREATE TABLE IF NOT EXISTS visits_daily (
  day        TEXT NOT NULL,            -- 'YYYY-MM-DD', local time
  page       TEXT NOT NULL,
  views      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page)
);
CREATE TABLE IF NOT EXISTS visitors_daily (
  day      TEXT PRIMARY KEY,
  visitors INTEGER NOT NULL DEFAULT 0,  -- different browsers that day
  members  INTEGER NOT NULL DEFAULT 0,  -- different logged-in members that day
  bots     INTEGER NOT NULL DEFAULT 0   -- page views from search engines and other robots
);
`);

const KEEP_ACTIVITY_DAYS = 365;
const KEEP_VISITS_DAYS = 2 * 365;

const pad = (n) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localHour = (d = new Date()) => `${localDay(d)} ${pad(d.getHours())}`;

// ---- events ----------------------------------------------------------------

const insertEvent = db.prepare(
  'INSERT INTO activity (category, action, level, user_id, username, summary) VALUES (?, ?, ?, ?, ?, ?)'
);

// record('account', 'login', '@sam logged in', { user })
function record(category, action, summary, { user = null, level = 'info' } = {}) {
  try {
    insertEvent.run(category, action, level, user?.id ?? null, user?.username ?? null, String(summary).slice(0, 500));
  } catch (err) {
    console.error('activity log:', err.message);
  }
}

const short = (s, n = 80) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

// ---- which version of the code is running ----------------------------------

function codeVersion() {
  try {
    const git = path.join(__dirname, '..', '.git');
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref:')) return head.slice(0, 7);
    const ref = head.slice(5).trim();
    const loose = path.join(git, ref);
    if (fs.existsSync(loose)) return fs.readFileSync(loose, 'utf8').trim().slice(0, 7);
    const packed = fs.readFileSync(path.join(git, 'packed-refs'), 'utf8');
    const line = packed.split('\n').find((l) => l.endsWith(' ' + ref));
    return line ? line.slice(0, 7) : null;
  } catch {
    return null;
  }
}

// ---- starts, stops and uptime ----------------------------------------------

let runId = null;
const addMinute = db.prepare(
  'INSERT INTO uptime_hours (hour, minutes) VALUES (?, 1) ON CONFLICT(hour) DO UPDATE SET minutes = MIN(60, minutes + 1)'
);
const touchRun = db.prepare("UPDATE site_runs SET last_seen_at = datetime('now') WHERE id = ?");

function heartbeat() {
  try {
    const now = new Date();
    const last = db.prepare('SELECT last_seen_at FROM site_runs WHERE id = ?').get(runId);
    // A long gap between heartbeats means the computer was asleep (the site
    // can't answer then, even though it didn't stop).
    if (last) {
      const gapMin = Math.round((now - new Date(last.last_seen_at.replace(' ', 'T') + 'Z')) / 60000);
      if (gapMin >= 5) {
        record('site', 'gap', `The site didn't answer for about ${duration(gapMin)}. The computer was probably asleep.`, {
          level: 'warning',
        });
      }
    }
    addMinute.run(localHour(now));
    touchRun.run(runId);
  } catch (err) {
    console.error('activity log:', err.message);
  }
}

function duration(minutes) {
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} min` : ''}`;
  return `${Math.round(h / 24)} days`;
}

function stopRun(how) {
  if (runId === null) return;
  try {
    db.prepare("UPDATE site_runs SET stopped_at = datetime('now'), last_seen_at = datetime('now'), how_stopped = ? WHERE id = ?").run(
      how,
      runId
    );
  } catch {}
  runId = null;
}

// Called once when the server starts listening.
function started({ port }) {
  try {
    const version = codeVersion();
    // A run that never recorded a stop ended unexpectedly: a power cut,
    // a forced restart, or the process being killed.
    const open = db.prepare('SELECT * FROM site_runs WHERE stopped_at IS NULL').all();
    for (const r of open) {
      db.prepare("UPDATE site_runs SET stopped_at = last_seen_at, how_stopped = 'unexpected' WHERE id = ?").run(r.id);
      record('site', 'unexpected-stop', `The site stopped without shutting down properly, around ${r.last_seen_at} UTC (power cut, forced restart, or crash).`, {
        level: 'warning',
      });
    }
    const prev = db.prepare('SELECT version FROM site_runs WHERE version IS NOT NULL ORDER BY id DESC LIMIT 1').get();
    runId = Number(db.prepare('INSERT INTO site_runs (version) VALUES (?)').run(version).lastInsertRowid);
    record('site', 'start', `The site started on port ${port}${version ? ` (version ${version})` : ''}.`);
    if (version && prev && prev.version && prev.version !== version) {
      record('site', 'update', `New code is live: version ${version} (was ${prev.version}).`);
    }
  } catch (err) {
    console.error('activity log:', err.message);
  }
  setInterval(heartbeat, 60 * 1000).unref();
  setInterval(prune, 6 * 60 * 60 * 1000).unref();
  prune();

  // Record a clean stop (launchctl / Task Scheduler / Ctrl+C), then exit.
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.once(sig, () => {
      record('site', 'stop', 'The site was stopped.');
      stopRun('stopped');
      process.exit(0);
    });
  }
  process.once('uncaughtException', (err) => {
    console.error(err);
    record('site', 'crash', `The site crashed: ${short(err && err.message, 200)}. It restarts by itself.`, { level: 'warning' });
    stopRun('crashed');
    process.exit(1);
  });
}

// Called after a site update from the website (server/update.js): records a
// clean stop, then exits so auto-start starts the site again with the new code.
function restartForUpdate() {
  record('site', 'stop', 'The site stopped to restart with the new code.');
  stopRun('stopped');
  process.exit(0);
}

function prune() {
  try {
    db.prepare(`DELETE FROM activity WHERE at < datetime('now', ?)`).run(`-${KEEP_ACTIVITY_DAYS} days`);
    const cutoff = localDay(new Date(Date.now() - KEEP_VISITS_DAYS * 864e5));
    db.prepare('DELETE FROM visits_daily WHERE day < ?').run(cutoff);
    db.prepare('DELETE FROM visitors_daily WHERE day < ?').run(cutoff);
    db.prepare('DELETE FROM uptime_hours WHERE hour < ?').run(cutoff);
    db.prepare(`DELETE FROM site_runs WHERE started_at < datetime('now', ?)`).run(`-${KEEP_ACTIVITY_DAYS} days`);
  } catch (err) {
    console.error('activity log:', err.message);
  }
}

// ---- visits ------------------------------------------------------------------

const BOT = /bot|crawl|spider|slurp|preview|monitor|curl|wget|python|httpclient|headless|lighthouse|facebookexternalhit|embedly/i;
let today = null;
let salt = null;
const seenVisitors = new Set();
const seenMembers = new Set();

const addView = db.prepare(
  'INSERT INTO visits_daily (day, page, views) VALUES (?, ?, 1) ON CONFLICT(day, page) DO UPDATE SET views = views + 1'
);
const ensureDay = db.prepare('INSERT OR IGNORE INTO visitors_daily (day) VALUES (?)');

function newDay(day) {
  today = day;
  salt = crypto.randomBytes(16);
  seenVisitors.clear();
  seenMembers.clear();
  ensureDay.run(day);
}

// Counts one page view. `page` is the path, or a group like '/post/…'.
function visit(req, page) {
  try {
    const day = localDay();
    if (day !== today) newDay(day);
    if (BOT.test(req.get('user-agent') || '')) {
      db.prepare('UPDATE visitors_daily SET bots = bots + 1 WHERE day = ?').run(day);
      return;
    }
    addView.run(day, page);
    const who = crypto.createHash('sha256').update(salt).update(String(req.ip)).update(req.get('user-agent') || '').digest('hex');
    if (!seenVisitors.has(who)) {
      seenVisitors.add(who);
      // MAX() keeps the count from going down if the site restarts during the day.
      db.prepare('UPDATE visitors_daily SET visitors = MAX(visitors, ?) WHERE day = ?').run(seenVisitors.size, day);
    }
    if (req.user && !seenMembers.has(req.user.id)) {
      seenMembers.add(req.user.id);
      db.prepare('UPDATE visitors_daily SET members = MAX(members, ?) WHERE day = ?').run(seenMembers.size, day);
    }
  } catch (err) {
    console.error('activity log:', err.message);
  }
}

// ---- reading (admin page and `npm run log`) ---------------------------------

const CATEGORIES = ['site', 'account', 'forum', 'moderation', 'admin', 'backup'];

function events({ category, warnings, before, limit = 50 } = {}) {
  const where = [];
  const args = [];
  if (CATEGORIES.includes(category)) {
    where.push('category = ?');
    args.push(category);
  }
  if (warnings) where.push("level = 'warning'");
  if (before) {
    where.push('id < ?');
    args.push(Number(before));
  }
  const rows = db
    .prepare(
      `SELECT id, at, category, action, level, username, summary FROM activity
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`
    )
    .all(...args, limit + 1);
  return { events: rows.slice(0, limit), more: rows.length > limit };
}

// Percentage of minutes the site was running over the last `hours` hours
// (not counting the current, unfinished hour).
function uptimePercent(hours) {
  const firstRun = db.prepare('SELECT MIN(started_at) AS t FROM site_runs').get().t;
  if (!firstRun) return null;
  const now = new Date();
  const thisHour = new Date(now);
  thisHour.setMinutes(0, 0, 0);
  // From `hours` ago (or when the log began, if later) to the start of this hour.
  const start = new Date(Math.max(now - hours * 36e5, new Date(firstRun.replace(' ', 'T') + 'Z')));
  const possible = (thisHour - start) / 60000;
  if (possible < 60) return null;
  const up = db
    .prepare('SELECT COALESCE(SUM(minutes), 0) AS m FROM uptime_hours WHERE hour >= ? AND hour < ?')
    .get(localHour(start), localHour(thisHour)).m;
  return Math.min(100, Math.round((up / possible) * 1000) / 10);
}

function lastBackup() {
  return db
    .prepare("SELECT at, level, summary FROM activity WHERE category = 'backup' ORDER BY id DESC LIMIT 1")
    .get() || null;
}

function status() {
  // Read from the database (not this process) so `npm run log` sees the running site too.
  const run = db.prepare('SELECT started_at, version FROM site_runs WHERE stopped_at IS NULL ORDER BY id DESC LIMIT 1').get();
  let disk = null;
  try {
    const s = fs.statfsSync(DATA_DIR);
    disk = { freeGB: Math.round((s.bavail * s.bsize) / 1e8) / 10, totalGB: Math.round((s.blocks * s.bsize) / 1e8) / 10 };
  } catch {}
  let dbMB = null;
  try {
    const f = path.join(DATA_DIR, 'patchwork.db');
    const size = ['', '-wal'].reduce((n, x) => n + (fs.existsSync(f + x) ? fs.statSync(f + x).size : 0), 0);
    dbMB = Math.round(size / 1e5) / 10;
  } catch {}
  const since = (sql) => db.prepare(sql).get().n;
  return {
    runningSince: run?.started_at ?? null,
    everStarted: !!db.prepare('SELECT 1 FROM site_runs LIMIT 1').get(),
    version: run?.version ?? codeVersion(),
    node: process.version,
    uptime: { day: uptimePercent(24), week: uptimePercent(24 * 7), month: uptimePercent(24 * 30) },
    lastBackup: lastBackup(),
    disk,
    databaseMB: dbMB,
    members: since('SELECT COUNT(*) AS n FROM users'),
    warnings24h: since("SELECT COUNT(*) AS n FROM activity WHERE level = 'warning' AND at >= datetime('now', '-1 day')"),
    failedLogins24h: since(
      "SELECT COUNT(*) AS n FROM activity WHERE action = 'login.failed' AND at >= datetime('now', '-1 day')"
    ),
  };
}

function visits(days = 30) {
  const from = localDay(new Date(Date.now() - (days - 1) * 864e5));
  const perDay = db
    .prepare(
      `SELECT d.day, d.visitors, d.members, d.bots, COALESCE(SUM(v.views), 0) AS views
         FROM visitors_daily d LEFT JOIN visits_daily v ON v.day = d.day
        WHERE d.day >= ? GROUP BY d.day ORDER BY d.day`
    )
    .all(from);
  const byDay = new Map(perDay.map((r) => [r.day, r]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = localDay(new Date(Date.now() - i * 864e5));
    const r = byDay.get(day);
    out.push({ day, views: r?.views ?? 0, visitors: r?.visitors ?? 0, members: r?.members ?? 0, bots: r?.bots ?? 0 });
  }
  const weekFrom = localDay(new Date(Date.now() - 6 * 864e5));
  const topPages = db
    .prepare('SELECT page, SUM(views) AS views FROM visits_daily WHERE day >= ? GROUP BY page ORDER BY views DESC LIMIT 10')
    .all(weekFrom);
  return { days: out, topPages };
}

function uptimeDays(days = 30) {
  const from = localDay(new Date(Date.now() - (days - 1) * 864e5));
  const rows = db
    .prepare("SELECT substr(hour, 1, 10) AS day, SUM(minutes) AS minutes FROM uptime_hours WHERE hour >= ? GROUP BY day")
    .all(from);
  const byDay = new Map(rows.map((r) => [r.day, r.minutes]));
  // Days before the log existed have no data (rather than 0% uptime).
  const firstRun = db.prepare('SELECT MIN(started_at) AS t FROM site_runs').get().t;
  const first = firstRun ? new Date(firstRun.replace(' ', 'T') + 'Z') : null;
  const firstDay = first ? localDay(first) : null;
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const now = new Date(Date.now() - i * 864e5);
    const day = localDay(now);
    if (!first || day < firstDay) {
      out.push({ day, upMinutes: 0, percent: null });
      continue;
    }
    // Count from midnight, or from when logging began on its first day;
    // up to the end of the day, or up to now for today.
    const fromMin = day === firstDay ? first.getHours() * 60 + first.getMinutes() : 0;
    const toMin = i === 0 ? now.getHours() * 60 + now.getMinutes() : 24 * 60;
    const possible = toMin - fromMin;
    const up = byDay.get(day) ?? 0;
    out.push({ day, upMinutes: up, percent: possible >= 30 ? Math.min(100, Math.round((up / possible) * 1000) / 10) : null });
  }
  return out;
}

function runs(limit = 20) {
  return db
    .prepare('SELECT id, started_at, last_seen_at, stopped_at, how_stopped, version FROM site_runs ORDER BY id DESC LIMIT ?')
    .all(limit);
}

module.exports = { record, short, started, restartForUpdate, visit, events, status, visits, uptimeDays, runs, CATEGORIES, localDay };
