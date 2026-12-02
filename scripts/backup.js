// Usage:  npm run backup                 (keeps the newest 14 backups)
//         npm run backup -- --keep 30    (keep a different number; 0 = keep all)
// Copies the database and all uploaded images into backups/<date-time>/.
// Safe to run while the site is running.
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR, UPLOAD_DIR } = require('../server/db');

const BACKUP_DIR = process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups');
const keepArg = process.argv.indexOf('--keep');
const KEEP = keepArg > -1 ? Number(process.argv[keepArg + 1]) : 14;

// Folder name in local time, e.g. 2026-12-02_21-14-37
const d = new Date();
const pad = (n) => String(n).padStart(2, '0');
const stamp =
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_` +
  `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const dest = path.join(BACKUP_DIR, stamp);
fs.mkdirSync(path.join(dest, 'uploads'), { recursive: true });

// VACUUM INTO makes a clean, consistent copy even while the server is writing.
db.exec(`VACUUM INTO '${path.join(dest, 'patchwork.db').replace(/'/g, "''")}'`);
fs.cpSync(UPLOAD_DIR, path.join(dest, 'uploads'), { recursive: true });

console.log(`[${new Date().toISOString()}] Backup saved to ${dest}`);

// Remove the oldest backups beyond the limit. Only touches folders whose names
// look like backup timestamps, so nothing else in backups/ is ever deleted.
if (KEEP > 0) {
  const old = fs
    .readdirSync(BACKUP_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d{4}-\d\d-\d\d[_T]\d\d-\d\d-\d\d$/.test(e.name))
    .map((e) => e.name)
    .sort()
    .slice(0, -KEEP);
  for (const name of old) {
    fs.rmSync(path.join(BACKUP_DIR, name), { recursive: true, force: true });
    console.log(`Removed old backup ${name}`);
  }
}

console.log(`(Restore by stopping the site and copying these files back into ${DATA_DIR})`);
