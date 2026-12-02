// JSON API used by the forum pages.
const express = require('express');
const { db } = require('./db');
const TAGS = require('./tags');
const auth = require('./auth');
const content = require('./content');
const { upload, saveImages, deleteImage, MAX_MB } = require('./uploads');

const router = express.Router();
const TAG_SLUGS = new Set(TAGS.map((t) => t.slug));
const PAGE_SIZE = 20;

// ---- small helpers -------------------------------------------------------

// Blocks cross-site form posts: browsers won't let other sites add this header.
router.use((req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'patchwork') {
    return res.status(403).json({ error: 'Bad request origin.' });
  }
  next();
});

// Very simple in-memory rate limiter.
const hits = new Map();
function limit(name, max, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${req.user ? 'u' + req.user.id : req.ip}`;
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      // HTML form fallback (not under /api): let the page show the message.
      if (req.baseUrl !== '/api') {
        req.rateLimited = true;
        return next();
      }
      return res.status(429).json({ error: 'Slow down a little! Please try again in a few minutes.' });
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}
setInterval(() => hits.clear(), 60 * 60 * 1000).unref();

const clean = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

function withUpload(field, maxCount) {
  const mw = maxCount === 1 ? upload.single(field) : upload.array(field, maxCount);
  return (req, res, next) =>
    mw(req, res, (err) => {
      if (!err) return next();
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? `Each image must be under ${MAX_MB} MB.`
          : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
            ? `You can attach up to ${maxCount} image${maxCount > 1 ? 's' : ''}.`
            : 'Upload failed.';
      res.status(400).json({ error: msg });
    });
}

const canModify = (user, ownerId) => !!user && (user.role === 'admin' || user.id === ownerId);

// ---- accounts ------------------------------------------------------------

router.get('/me', (req, res) => res.json({ user: req.user }));

// Shared by the JSON API below and the plain HTML form fallback in index.js.
// Each returns null on success (session cookie set) or { status, error }.
function signup(req, res) {
  const username = clean(req.body.username, 40);
  const password = String(req.body.password || '');
  if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) {
    return { status: 400, error: 'Usernames are 3–24 characters: letters, numbers, _ . or -' };
  }
  if (password.length < 8) return { status: 400, error: 'Passwords need at least 8 characters.' };
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
    return { status: 409, error: 'That username is taken.' };
  }
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
    .run(username, auth.hashPassword(password));
  auth.createSession(res, req, Number(lastInsertRowid));
  return null;
}

function login(req, res) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(clean(req.body.username, 40));
  if (!user || !auth.checkPassword(String(req.body.password || ''), user.password_hash)) {
    return { status: 401, error: 'Wrong username or password.' };
  }
  if (user.banned) return { status: 403, error: 'This account has been suspended.' };
  auth.createSession(res, req, user.id);
  return null;
}

const signupLimit = limit('signup', 5, 60 * 60 * 1000);
const loginLimit = limit('login', 10, 10 * 60 * 1000);

const asJson = (fn) => (req, res) => {
  const fail = fn(req, res);
  if (fail) return res.status(fail.status).json({ error: fail.error });
  res.json({ ok: true });
};

router.post('/signup', signupLimit, asJson(signup));
router.post('/login', loginLimit, asJson(login));

router.post('/logout', (req, res) => {
  auth.destroySession(req, res);
  res.json({ ok: true });
});

// ---- posts ---------------------------------------------------------------

function imagesFor(postIds) {
  if (!postIds.length) return {};
  const rows = db
    .prepare(
      `SELECT post_id, filename FROM post_images
        WHERE post_id IN (${postIds.map(() => '?').join(',')}) ORDER BY sort`
    )
    .all(...postIds);
  const out = {};
  for (const r of rows) (out[r.post_id] ||= []).push(`/uploads/${r.filename}`);
  return out;
}

router.get('/tags/:slug/posts', (req, res) => {
  if (!TAG_SLUGS.has(req.params.slug)) return res.status(404).json({ error: 'Unknown tag.' });
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const posts = db
    .prepare(
      `SELECT p.id, p.title, substr(p.body, 1, 280) AS excerpt, p.created_at, u.username,
              (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
         FROM posts p JOIN users u ON u.id = p.user_id
        WHERE p.tag = ? AND p.id < ?
        ORDER BY p.id DESC LIMIT ?`
    )
    .all(req.params.slug, before, PAGE_SIZE + 1);
  const more = posts.length > PAGE_SIZE;
  const page = posts.slice(0, PAGE_SIZE);
  const imgs = imagesFor(page.map((p) => p.id));
  res.json({ posts: page.map((p) => ({ ...p, images: imgs[p.id] || [] })), more });
});

router.post(
  '/tags/:slug/posts',
  auth.requireUser,
  limit('post', 10, 10 * 60 * 1000),
  withUpload('images', 4),
  (req, res) => {
    if (!TAG_SLUGS.has(req.params.slug)) return res.status(404).json({ error: 'Unknown tag.' });
    const title = clean(req.body.title, 150);
    const body = clean(req.body.body, 10000);
    if (!title) return res.status(400).json({ error: 'Please add a title.' });
    if (!body && !(req.files || []).length) {
      return res.status(400).json({ error: 'Write something or attach an image.' });
    }
    const names = saveImages(req.files);
    const { lastInsertRowid } = db
      .prepare('INSERT INTO posts (tag, user_id, title, body) VALUES (?, ?, ?, ?)')
      .run(req.params.slug, req.user.id, title, body);
    const id = Number(lastInsertRowid);
    const ins = db.prepare('INSERT INTO post_images (post_id, filename, sort) VALUES (?, ?, ?)');
    names.forEach((n, i) => ins.run(id, n, i));
    res.json({ id });
  }
);

router.get('/posts/:id', (req, res) => {
  const post = db
    .prepare(
      `SELECT p.id, p.tag, p.title, p.body, p.created_at, p.user_id, u.username
         FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?`
    )
    .get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  post.tag_name = TAG_SLUGS.has(post.tag) ? content.raw(`tag.${post.tag}.name`) : post.tag;
  post.images = imagesFor([post.id])[post.id] || [];
  post.can_delete = canModify(req.user, post.user_id);
  const comments = db
    .prepare(
      `SELECT c.id, c.body, c.image, c.created_at, c.user_id, u.username
         FROM comments c JOIN users u ON u.id = c.user_id
        WHERE c.post_id = ? ORDER BY c.id`
    )
    .all(post.id)
    .map((c) => ({
      ...c,
      image: c.image ? `/uploads/${c.image}` : null,
      can_delete: canModify(req.user, c.user_id),
    }));
  res.json({ post, comments });
});

router.delete('/posts/:id', auth.requireUser, (req, res) => {
  const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (!canModify(req.user, post.user_id)) return res.status(403).json({ error: 'Not allowed.' });
  const files = [
    ...db.prepare('SELECT filename AS f FROM post_images WHERE post_id = ?').all(post.id),
    ...db.prepare('SELECT image AS f FROM comments WHERE post_id = ? AND image IS NOT NULL').all(post.id),
  ];
  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
  files.forEach((r) => deleteImage(r.f));
  res.json({ ok: true });
});

// ---- comments ------------------------------------------------------------

router.post(
  '/posts/:id/comments',
  auth.requireUser,
  limit('comment', 30, 10 * 60 * 1000),
  withUpload('image', 1),
  (req, res) => {
    const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const body = clean(req.body.body, 5000);
    if (!body && !req.file) return res.status(400).json({ error: 'Write a reply or attach an image.' });
    const [image] = saveImages(req.file ? [req.file] : []);
    db.prepare('INSERT INTO comments (post_id, user_id, body, image) VALUES (?, ?, ?, ?)').run(
      post.id,
      req.user.id,
      body,
      image || null
    );
    res.json({ ok: true });
  }
);

router.delete('/comments/:id', auth.requireUser, (req, res) => {
  const c = db.prepare('SELECT id, user_id, image FROM comments WHERE id = ?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Reply not found.' });
  if (!canModify(req.user, c.user_id)) return res.status(403).json({ error: 'Not allowed.' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  deleteImage(c.image);
  res.json({ ok: true });
});

// ---- reports & moderation -------------------------------------------------

router.post('/report', auth.requireUser, limit('report', 20, 60 * 60 * 1000), (req, res) => {
  const kind = req.body.kind === 'comment' ? 'comment' : 'post';
  const targetId = Number(req.body.id);
  if (!targetId) return res.status(400).json({ error: 'Missing id.' });
  db.prepare('INSERT INTO reports (kind, target_id, reporter_id, reason) VALUES (?, ?, ?, ?)').run(
    kind,
    targetId,
    req.user.id,
    clean(req.body.reason, 500)
  );
  res.json({ ok: true });
});

router.get('/admin/reports', auth.requireAdmin, (_req, res) => {
  const reports = db
    .prepare(
      `SELECT r.id, r.kind, r.target_id, r.reason, r.created_at, u.username AS reporter,
              CASE r.kind
                WHEN 'post' THEN (SELECT title || ' — ' || substr(body,1,200) FROM posts WHERE id = r.target_id)
                ELSE (SELECT substr(body,1,200) FROM comments WHERE id = r.target_id) END AS preview,
              CASE r.kind
                WHEN 'post' THEN r.target_id
                ELSE (SELECT post_id FROM comments WHERE id = r.target_id) END AS post_id
         FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
        WHERE r.resolved = 0 ORDER BY r.id DESC`
    )
    .all();
  res.json({ reports });
});

router.post('/admin/reports/:id/resolve', auth.requireAdmin, (req, res) => {
  db.prepare('UPDATE reports SET resolved = 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

router.get('/admin/users', auth.requireAdmin, (_req, res) => {
  const users = db
    .prepare(
      `SELECT u.id, u.username, u.role, u.banned, u.created_at,
              (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS posts,
              (SELECT COUNT(*) FROM comments WHERE user_id = u.id) AS comments
         FROM users u ORDER BY u.id DESC`
    )
    .all();
  res.json({ users });
});

router.post('/admin/users/:id/ban', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: "You can't suspend yourself." });
  const banned = req.body.banned ? 1 : 0;
  db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned, id);
  if (banned) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  res.json({ ok: true });
});

// ---- site content editor (admins) ------------------------------------------

router.get('/admin/content', auth.requireAdmin, (_req, res) => res.json({ fields: content.list() }));

router.put('/admin/content/:key', auth.requireAdmin, (req, res) => {
  const { key } = req.params;
  const value = typeof req.body.value === 'string' ? req.body.value.replace(/\r\n/g, '\n') : req.body.value;
  const err = content.validate(key, value);
  if (err) return res.status(400).json({ error: err });
  content.set(key, value, req.user.id);
  res.json({ ok: true });
});

router.delete('/admin/content/:key', auth.requireAdmin, (req, res) => {
  if (!content.BY_KEY.has(req.params.key)) return res.status(404).json({ error: 'Unknown field.' });
  content.reset(req.params.key, req.user.id);
  res.json({ ok: true, value: content.raw(req.params.key) });
});

router.get('/admin/content/:key/history', auth.requireAdmin, (req, res) => {
  if (!content.BY_KEY.has(req.params.key)) return res.status(404).json({ error: 'Unknown field.' });
  res.json({ history: content.history(req.params.key) });
});

router.post('/admin/content-history/:id/restore', auth.requireAdmin, (req, res) => {
  const h = content.historyEntry(Number(req.params.id));
  if (!h || !content.BY_KEY.has(h.key)) return res.status(404).json({ error: 'Version not found.' });
  if (h.value === null) content.reset(h.key, req.user.id);
  else content.set(h.key, h.value, req.user.id);
  res.json({ ok: true, key: h.key, value: content.raw(h.key) });
});

router.post('/admin/content-preview', auth.requireAdmin, (req, res) => {
  const { key, value } = req.body;
  if (!content.BY_KEY.has(key) || typeof value !== 'string') return res.status(400).json({ error: 'Bad preview.' });
  res.json({ html: content.preview(key, value) });
});

router.post('/admin/content-image', auth.requireAdmin, withUpload('image', 1), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a picture to upload.' });
  const [name] = saveImages([req.file]);
  res.json({ url: `/uploads/${name}` });
});

// Errors thrown inside handlers (e.g. a bad image) become JSON responses.
router.use((err, _req, res, _next) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

module.exports = router;
module.exports.forms = { signup, login, signupLimit, loginLimit };
