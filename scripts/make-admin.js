// Usage:  npm run make-admin -- <username>
// Gives an existing account admin (moderator) powers.
// Add --remove to take admin away:  npm run make-admin -- <username> --remove
const { db } = require('../server/db');
const activity = require('../server/activity');

const username = process.argv[2];
const remove = process.argv.includes('--remove');
if (!username) {
  console.log('Usage: npm run make-admin -- <username> [--remove]');
  process.exit(1);
}
const user = db.prepare('SELECT id, username FROM users WHERE username = ?').get(username);
if (!user) {
  console.log(`No account called "${username}". Sign up on the site first, then run this again.`);
  process.exit(1);
}
db.prepare('UPDATE users SET role = ? WHERE id = ?').run(remove ? 'member' : 'admin', user.id);
activity.record(
  'admin',
  remove ? 'admin.remove' : 'admin.add',
  remove ? `@${user.username} is no longer an admin (changed in Terminal).` : `@${user.username} was made an admin (in Terminal).`
);
console.log(remove ? `@${user.username} is now a regular member.` : `@${user.username} is now an admin. Visit /admin on the site.`);
