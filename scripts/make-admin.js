// Usage:  npm run make-admin -- <username>
// Gives an existing account admin (moderator) powers.
// Add --super to make them a super user (an admin who can also make or remove
// admins and super users on the website):  npm run make-admin -- <username> --super
// Add --remove to make them a regular member again:  npm run make-admin -- <username> --remove
const { db } = require('../server/db');
const activity = require('../server/activity');

const username = process.argv.slice(2).find((a) => !a.startsWith('--'));
const remove = process.argv.includes('--remove');
const superUser = process.argv.includes('--super');
if (!username || (remove && superUser)) {
  console.log('Usage: npm run make-admin -- <username> [--super | --remove]');
  process.exit(1);
}
const user = db.prepare('SELECT id, username FROM users WHERE username = ?').get(username);
if (!user) {
  console.log(`No account called "${username}". Sign up on the site first, then run this again.`);
  process.exit(1);
}
const role = remove ? 'member' : superUser ? 'super' : 'admin';
const words = { member: 'a regular member', admin: 'an admin', super: 'a super user' }[role];
db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
activity.record(
  'admin',
  remove ? 'admin.remove' : superUser ? 'super.add' : 'admin.add',
  `@${user.username} was made ${words} (in Terminal).`
);
console.log(remove ? `@${user.username} is now a regular member.` : `@${user.username} is now ${words}. Visit /admin on the site.`);
