// Usage:  npm run backup
// Copies the database and all uploaded images into backups/<date-time>/.
// Safe to run while the site is running.
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR, UPLOAD_DIR } = require('../server/db');

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const dest = path.join(__dirname, '..', 'backups', stamp);
fs.mkdirSync(path.join(dest, 'uploads'), { recursive: true });

// VACUUM INTO makes a clean, consistent copy even while the server is writing.
db.exec(`VACUUM INTO '${path.join(dest, 'patchwork.db').replace(/'/g, "''")}'`);
fs.cpSync(UPLOAD_DIR, path.join(dest, 'uploads'), { recursive: true });

console.log(`Backup saved to ${dest}`);
console.log(`(Restore by stopping the site and copying these files back into ${DATA_DIR})`);
