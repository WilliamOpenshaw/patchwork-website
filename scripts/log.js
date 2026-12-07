// Shows the activity log in Terminal: a status summary, then recent events.
//   npm run log                       last 30 events
//   npm run log -- 100                last 100 events
//   npm run log -- --warnings         only warnings
//   npm run log -- --category account only one kind: site, account, forum,
//                                     moderation, admin or backup
// The same information is on the website at /admin/activity (admins only).
const activity = require('../server/activity');

const args = process.argv.slice(2);
const count = Number(args.find((a) => /^\d+$/.test(a))) || 30;
const warnings = args.includes('--warnings');
const catIndex = args.indexOf('--category');
const category = catIndex > -1 ? args[catIndex + 1] : undefined;
if (category && !activity.CATEGORIES.includes(category)) {
  console.log(`Unknown category "${category}". Use one of: ${activity.CATEGORIES.join(', ')}`);
  process.exit(1);
}

const color = process.stdout.isTTY;
const red = (s) => (color ? `\x1b[31m${s}\x1b[0m` : s);
const dim = (s) => (color ? `\x1b[2m${s}\x1b[0m` : s);
const bold = (s) => (color ? `\x1b[1m${s}\x1b[0m` : s);
const local = (s) => {
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const pct = (p) => (p === null ? 'not enough data yet' : `${p}%`);

const s = activity.status();
console.log(bold('\nPatchwork status'));
console.log(`  Site:          ${s.runningSince ? `running since ${local(s.runningSince)}` : s.everStarted ? red('not running') : 'no start recorded yet (the log begins when the site next starts)'}${s.version ? `  (version ${s.version})` : ''}`);
console.log(`  Uptime:        last 24 h ${pct(s.uptime.day)} · 7 days ${pct(s.uptime.week)} · 30 days ${pct(s.uptime.month)}`);
const b = s.lastBackup;
const backupOld = b && Date.now() - new Date(b.at.replace(' ', 'T') + 'Z') > 36 * 36e5;
console.log(`  Last backup:   ${b ? (b.level === 'warning' || backupOld ? red(local(b.at) + (b.level === 'warning' ? ' (FAILED)' : ' (over 36 hours ago)')) : local(b.at)) : red('none recorded yet')}`);
console.log(`  Last 24 hours: ${s.warnings24h ? red(`${s.warnings24h} warning(s)`) : '0 warnings'} · ${s.failedLogins24h} failed login(s)`);
console.log(`  Members:       ${s.members}`);
if (s.disk) console.log(`  Storage:       ${s.disk.freeGB} GB free of ${s.disk.totalGB} GB · database ${s.databaseMB} MB`);

const v = activity.visits(7);
const week = v.days.reduce((n, d) => n + d.views, 0);
const today = v.days[v.days.length - 1];
console.log(`  Visits:        today ${today.views} views / ${today.visitors} visitors · last 7 days ${week} views`);

const title = warnings ? 'Recent warnings' : category ? `Recent ${category} events` : 'Recent activity';
console.log(bold(`\n${title}`) + dim('  (newest first)'));
const { events } = activity.events({ category, warnings, limit: count });
if (!events.length) console.log('  Nothing here yet.');
for (const e of events) {
  const line = `  ${local(e.at).padEnd(18)} ${dim(e.category.padEnd(10))} ${e.summary}`;
  console.log(e.level === 'warning' ? red(line) : line);
}
console.log(dim('\nMore detail: open /admin/activity on the site.\n'));
