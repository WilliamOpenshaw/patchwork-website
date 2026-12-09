// For when someone (including you) is locked out of their account.
// Usage:  npm run reset-password                 lists the accounts
//         npm run reset-password -- <username>   makes a one-time reset link
// The link works once, for 24 hours. Open it, choose a new password, and
// you're logged in. Making a new link cancels the old one.
// This only works on the computer the site runs on, so nobody on the internet can use it.
const { db } = require('../server/db');
const auth = require('../server/auth');
const activity = require('../server/activity');

const username = process.argv[2];
const PORT = Number(process.env.PORT || 3000);

if (!username) {
  const users = db.prepare('SELECT username, role, banned, created_at FROM users ORDER BY username COLLATE NOCASE').all();
  if (!users.length) {
    console.log('There are no accounts yet. Sign up on the site first.');
    process.exit(0);
  }
  console.log(`\nAccounts (${users.length}):`);
  for (const u of users) {
    const notes = [u.role === 'admin' ? 'admin' : u.role === 'super' ? 'super user' : '', u.banned ? 'suspended' : ''].filter(Boolean).join(', ');
    console.log(`  ${u.username.padEnd(26)} joined ${u.created_at.slice(0, 10)}${notes ? `  (${notes})` : ''}`);
  }
  console.log('\nTo make a reset link for one of them:  npm run reset-password -- <username>\n');
  process.exit(0);
}

const user = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(username);
if (!user) {
  console.log(`No account called "${username}". Run  npm run reset-password  to see the list.`);
  process.exit(1);
}
if (user.password_hash === 'locked') {
  console.log(`Nobody can log in to @${user.username} (it holds the posts from the old site), so it has no password to reset.`);
  process.exit(1);
}

const token = auth.makeResetToken(user.id, null);
activity.record('admin', 'reset.link', `A password reset link for @${user.username} was made in Terminal.`, { user });
const path = `/reset-password?token=${token}`;
console.log(`
Reset link for @${user.username} (works once, for ${auth.RESET_HOURS} hours):

  On this computer:  http://localhost:${PORT}${path}
  From anywhere:     add this to the end of your site address:
                     ${path}

Open it, choose a new password, and you'll be logged in.
Anyone with this link can set the password, so only send it to @${user.username}.
`);
