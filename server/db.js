// SQLite database using Node's built-in driver (no native install needed).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'patchwork.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'member',   -- 'member' | 'admin' | 'super' (super user)
  banned        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
-- One-time password reset links that admins make for members who are locked out.
-- Only a hash of the link's secret is stored.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  made_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id         INTEGER PRIMARY KEY,
  tag        TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS posts_tag ON posts(tag, id DESC);
CREATE TABLE IF NOT EXISTS post_images (
  id       INTEGER PRIMARY KEY,
  post_id  INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  sort     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY,
  post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL DEFAULT '',
  image      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, id);
CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL,          -- 'post' | 'comment'
  target_id   INTEGER NOT NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL DEFAULT '',
  resolved    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Added after launch, so older databases get them here. These only add things:
// existing posts keep their tag and words.
if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('posts', 'subtitle')) {
  db.exec("ALTER TABLE posts ADD COLUMN subtitle TEXT NOT NULL DEFAULT ''");
}
// The day the member made their project (YYYY-MM-DD), if they said. Can be
// earlier than the day they shared it.
if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('posts', 'made_on')) {
  db.exec("ALTER TABLE posts ADD COLUMN made_on TEXT NOT NULL DEFAULT ''");
}
// A post can be in more than one tag. posts.tag stays as the post's first
// (main) tag; post_tags lists all of them.
db.exec(`
CREATE TABLE IF NOT EXISTS post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag     TEXT NOT NULL,
  PRIMARY KEY (post_id, tag)
);
CREATE INDEX IF NOT EXISTS post_tags_tag ON post_tags(tag, post_id DESC);
INSERT OR IGNORE INTO post_tags (post_id, tag) SELECT id, tag FROM posts;
-- An audio recording or PDF attached to a post. label is the file's original
-- name, shown to people; filename is the random name it's stored under.
CREATE TABLE IF NOT EXISTS post_files (
  id       INTEGER PRIMARY KEY,
  post_id  INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  kind     TEXT NOT NULL,          -- 'audio' | 'pdf'
  label    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS post_files_post ON post_files(post_id);
-- Posts brought over from the old Softr site by \`npm run import-softr\`.
-- key is a fingerprint of the old post, so running the import again
-- doesn't add the same post twice.
CREATE TABLE IF NOT EXISTS softr_imports (
  key     TEXT PRIMARY KEY,
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL
);
`);

module.exports = { db, DATA_DIR, UPLOAD_DIR };
