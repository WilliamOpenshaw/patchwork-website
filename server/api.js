// JSON API used by the forum pages.
const express = require('express');
const { db } = require('./db');
const TAGS = require('./tags');
const auth = require('./auth');
const content = require('./content');
const activity = require('./activity');
const { createUpdater } = require('./update');
const { upload, postUpload, checkPostFiles, saveImages, saveFile, deleteImage, MAX_MB, MAX_FILE_MB } = require('./uploads');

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
      if (!req.baseUrl.startsWith('/api')) {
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

const USERNAME_RULE = /^[A-Za-z0-9_.-]{3,24}$/;
// Names nobody can sign up with or change to. legacy-posts holds the posts
// brought over from the old Softr site (scripts/import-softr.js).
const RESERVED_NAMES = new Set(['legacy-posts']);
const reservedName = (name) => RESERVED_NAMES.has(String(name).toLowerCase());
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

// Post uploads: up to 4 pictures and 1 audio/PDF file.
function withPostUpload(req, res, next) {
  postUpload(req, res, (err) => {
    if (!err) return next();
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Files must be under ${MAX_FILE_MB} MB (pictures under ${MAX_MB} MB).`
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'You can attach up to 4 images and 1 audio or PDF file.'
          : 'Upload failed.';
    res.status(400).json({ error: msg });
  });
}

const canModify = (user, ownerId) => !!user && (auth.isAdmin(user) || user.id === ownerId);

// ---- accounts ------------------------------------------------------------

router.get('/me', (req, res) => res.json({ user: req.user }));

// Shared by the JSON API below and the plain HTML form fallback in index.js.
// Each returns null on success (session cookie set) or { status, error }.
function signup(req, res) {
  const username = clean(req.body.username, 40);
  const password = String(req.body.password || '');
  if (!USERNAME_RULE.test(username)) {
    return { status: 400, error: 'Usernames are 3–24 characters: letters, numbers, _ . or -' };
  }
  if (password.length < 8) return { status: 400, error: 'Passwords need at least 8 characters.' };
  if (reservedName(username) || db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
    return { status: 409, error: 'That username is taken.' };
  }
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
    .run(username, auth.hashPassword(password));
  const id = Number(lastInsertRowid);
  auth.createSession(res, req, id);
  activity.record('account', 'signup', `@${username} created an account.`, { user: { id, username } });
  return null;
}

function login(req, res) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(clean(req.body.username, 40));
  if (!user || !auth.checkPassword(String(req.body.password || ''), user.password_hash)) {
    loginFailed(user);
    return { status: 401, error: 'Wrong username or password.' };
  }
  if (user.banned) {
    activity.record('account', 'login.blocked', `@${user.username} tried to log in, but their account is suspended.`, { user });
    return { status: 403, error: 'This account has been suspended.' };
  }
  auth.createSession(res, req, user.id);
  activity.record('account', 'login', `@${user.username} logged in.`, { user });
  return null;
}

// Failed logins are logged without what was typed (people sometimes type a
// password into the username box). Five failures for one account within
// 15 minutes also adds a warning, in case someone is guessing passwords.
function loginFailed(user) {
  if (!user) {
    activity.record('account', 'login.failed', "Someone tried to log in with a username that doesn't exist.");
    return;
  }
  activity.record('account', 'login.failed', `Wrong password for @${user.username}.`, { user });
  const { n } = db
    .prepare(
      "SELECT COUNT(*) AS n FROM activity WHERE action = 'login.failed' AND user_id = ? AND at >= datetime('now', '-15 minutes')"
    )
    .get(user.id);
  if (n === 5) {
    activity.record('account', 'login.many-failed', `5 wrong passwords for @${user.username} in 15 minutes. If that wasn't them, someone may be guessing.`, {
      user,
      level: 'warning',
    });
  }
}

const signupLimit = limit('signup', 5, 60 * 60 * 1000);
const loginLimit = limit('login', 10, 10 * 60 * 1000);
const resetLimit = limit('reset', 10, 10 * 60 * 1000);

const asJson = (fn) => (req, res) => {
  const fail = fn(req, res);
  if (fail) return res.status(fail.status).json({ error: fail.error });
  res.json({ ok: true });
};

router.post('/signup', signupLimit, asJson(signup));
router.post('/login', loginLimit, asJson(login));

router.post('/logout', (req, res) => {
  if (req.user) activity.record('account', 'logout', `@${req.user.username} logged out.`, { user: req.user });
  auth.destroySession(req, res);
  res.json({ ok: true });
});

// ---- account settings (the /account page) ---------------------------------

const ROLE_WORDS = { member: 'Member', admin: 'Admin', super: 'Super user' };

router.get('/account', auth.requireUser, (req, res) => {
  const u = db.prepare('SELECT username, role, created_at FROM users WHERE id = ?').get(req.user.id);
  const posts = db.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id = ?').get(req.user.id).n;
  const replies = db.prepare('SELECT COUNT(*) AS n FROM comments WHERE user_id = ?').get(req.user.id).n;
  res.json({ username: u.username, role: ROLE_WORDS[u.role] || u.role, created_at: u.created_at, posts, replies });
});

// Changing your username. Old posts move with you, since they belong to the
// account, not the name.
router.post('/account/username', auth.requireUser, limit('rename', 5, 24 * 60 * 60 * 1000), (req, res) => {
  const username = clean(req.body.username, 40);
  if (!USERNAME_RULE.test(username)) {
    return res.status(400).json({ error: 'Usernames are 3–24 characters: letters, numbers, _ . or -' });
  }
  if (username === req.user.username) return res.json({ ok: true, username });
  const taken = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (reservedName(username) || (taken && taken.id !== req.user.id)) return res.status(409).json({ error: 'That username is taken.' });
  db.prepare('UPDATE users SET username = ? WHERE id = ?').run(username, req.user.id);
  activity.record('account', 'username.change', `@${req.user.username} changed their username to @${username}.`, {
    user: { id: req.user.id, username },
  });
  res.json({ ok: true, username });
});

// Changing your password: you type your current one first. Afterwards you're
// logged out everywhere else, in case someone else knew the old one.
router.post('/account/password', auth.requireUser, limit('password', 5, 15 * 60 * 1000), (req, res) => {
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!auth.checkPassword(String(req.body.current || ''), user.password_hash)) {
    activity.record('account', 'password.failed', `@${req.user.username} typed the wrong current password while changing their password.`, {
      user: req.user,
    });
    return res.status(400).json({ error: 'Your current password is not right. Please try again.' });
  }
  const password = String(req.body.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'New passwords need at least 8 characters.' });
  if (password !== String(req.body.password2 || '')) {
    return res.status(400).json({ error: "The two new passwords don't match. Please type them again." });
  }
  auth.setPassword(req.user.id, password);
  auth.createSession(res, req, req.user.id);
  activity.record('account', 'password.change', `@${req.user.username} changed their password.`, { user: req.user });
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

const MAX_TAGS = 3;
const tagName = (slug) => (TAG_SLUGS.has(slug) ? content.raw(`tag.${slug}.name`) : slug);

function filesFor(postIds) {
  if (!postIds.length) return {};
  const rows = db
    .prepare(`SELECT post_id, filename, kind, label FROM post_files WHERE post_id IN (${postIds.map(() => '?').join(',')}) ORDER BY id`)
    .all(...postIds);
  const out = {};
  for (const r of rows) (out[r.post_id] ||= []).push({ url: `/uploads/${r.filename}`, kind: r.kind, label: r.label });
  return out;
}

function tagsFor(postIds) {
  if (!postIds.length) return {};
  const rows = db
    .prepare(`SELECT post_id, tag FROM post_tags WHERE post_id IN (${postIds.map(() => '?').join(',')})`)
    .all(...postIds);
  const out = {};
  for (const r of rows) (out[r.post_id] ||= []).push(r.tag);
  // Same order as the home page, so tags always show up in a familiar order.
  const order = TAGS.map((t) => t.slug);
  for (const id in out) out[id] = out[id].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((slug) => ({ slug, name: tagName(slug) }));
  return out;
}

// Lists posts, newest first. Used by tag pages, the Patch Gallery and My patches.
//   tag     only posts in this tag
//   q       words to search for in the title, subtitle and text
//   mine=1  only the logged-in member's own posts
//   before  for "Load more": the id of the last post already shown
function listPosts(req, res, tag) {
  if (tag && !TAG_SLUGS.has(tag)) return res.status(404).json({ error: 'Unknown tag.' });
  // Newest first by the day each post was shared (imported old posts keep
  // their original date). "Load more" continues after the post with this id.
  const where = [];
  const params = [];
  const cursor = req.query.before ? db.prepare('SELECT id, created_at FROM posts WHERE id = ?').get(Number(req.query.before)) : null;
  if (cursor) {
    where.push('(p.created_at < ? OR (p.created_at = ? AND p.id < ?))');
    params.push(cursor.created_at, cursor.created_at, cursor.id);
  } else if (req.query.before) {
    where.push('p.id < ?'); // that post was deleted meanwhile
    params.push(Number(req.query.before) || 0);
  }
  if (tag) {
    where.push('EXISTS (SELECT 1 FROM post_tags t WHERE t.post_id = p.id AND t.tag = ?)');
    params.push(tag);
  }
  if (req.query.mine) {
    if (!req.user) return res.status(401).json({ error: 'Please log in to see your patches.' });
    where.push('p.user_id = ?');
    params.push(req.user.id);
  }
  // Each word must appear somewhere. % and _ are searched for as themselves.
  const words = clean(req.query.q, 100).split(/\s+/).filter(Boolean).slice(0, 8);
  for (const w of words) {
    where.push("(p.title LIKE ? ESCAPE '\\' OR p.subtitle LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\')");
    const like = `%${w.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    params.push(like, like, like);
  }
  const posts = db
    .prepare(
      `SELECT p.id, p.title, p.subtitle, substr(p.body, 1, 280) AS excerpt, p.created_at, p.made_on, u.username,
              (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
         FROM posts p JOIN users u ON u.id = p.user_id
        WHERE ${where.length ? where.join(' AND ') : '1'}
        ORDER BY p.created_at DESC, p.id DESC LIMIT ?`
    )
    .all(...params, PAGE_SIZE + 1);
  const more = posts.length > PAGE_SIZE;
  const page = posts.slice(0, PAGE_SIZE);
  const ids = page.map((p) => p.id);
  const imgs = imagesFor(ids);
  const tags = tagsFor(ids);
  const files = filesFor(ids);
  res.json({ posts: page.map((p) => ({ ...p, images: imgs[p.id] || [], tags: tags[p.id] || [], files: files[p.id] || [] })), more });
}

router.get('/posts', (req, res) => listPosts(req, res, req.query.tag ? String(req.query.tag) : null));
router.get('/tags/:slug/posts', (req, res) => listPosts(req, res, req.params.slug));

// The chosen tags, from the form's "tags" boxes (one value, or several).
function chosenTags(req, alsoTag) {
  const raw = [].concat(req.body.tags ?? []).map(String);
  if (alsoTag) raw.unshift(alsoTag);
  return [...new Set(raw)];
}

// "Date made" from the form: empty, or a real day between 1900 and tomorrow
// (tomorrow, so members ahead of the server's time zone aren't turned away).
// Returns '' for empty, the date, or null if it isn't a date we accept.
function madeOn(value) {
  const v = clean(value, 20);
  if (!v) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return v >= '1900-01-01' && v <= tomorrow ? v : null;
}

function createPost(req, res, tags) {
  if (!tags.length) return res.status(400).json({ error: 'Please pick at least one tag.' });
  if (tags.length > MAX_TAGS) return res.status(400).json({ error: `Please pick up to ${MAX_TAGS} tags.` });
  if (tags.some((t) => !TAG_SLUGS.has(t))) return res.status(400).json({ error: 'Unknown tag.' });
  const title = clean(req.body.title, 150);
  const subtitle = clean(req.body.subtitle, 200).replace(/\n+/g, ' ');
  const body = clean(req.body.body, 10000);
  if (!title) return res.status(400).json({ error: 'Please add a title.' });
  const made = madeOn(req.body.made_on);
  if (made === null) return res.status(400).json({ error: 'Please pick a real date for “Date made”, not in the future.' });
  const images = req.files?.images || [];
  const files = req.files?.file || [];
  if (!body && !images.length && !files.length) {
    return res.status(400).json({ error: 'Write something or attach an image or file.' });
  }
  checkPostFiles(images, files);
  const names = saveImages(images);
  const saved = files.map(saveFile);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO posts (tag, user_id, title, subtitle, body, made_on) VALUES (?, ?, ?, ?, ?, ?)')
    .run(tags[0], req.user.id, title, subtitle, body, made);
  const id = Number(lastInsertRowid);
  const addTag = db.prepare('INSERT INTO post_tags (post_id, tag) VALUES (?, ?)');
  tags.forEach((t) => addTag.run(id, t));
  const ins = db.prepare('INSERT INTO post_images (post_id, filename, sort) VALUES (?, ?, ?)');
  names.forEach((n, i) => ins.run(id, n, i));
  const addFile = db.prepare('INSERT INTO post_files (post_id, filename, kind, label) VALUES (?, ?, ?, ?)');
  saved.forEach((f) => addFile.run(id, f.name, f.kind, f.label));
  const where = tags.map(tagName);
  const list = where.length > 1 ? `${where.slice(0, -1).join(', ')} and ${where[where.length - 1]}` : where[0];
  activity.record('forum', 'post.create', `@${req.user.username} posted “${activity.short(title)}” in ${list} (post ${id}).`, {
    user: req.user,
  });
  res.json({ id });
}

const postGuards = [auth.requireUser, limit('post', 10, 10 * 60 * 1000), withPostUpload];
router.post('/posts', ...postGuards, (req, res) => createPost(req, res, chosenTags(req)));
// Older address: the tag in the address is always one of the post's tags.
router.post('/tags/:slug/posts', ...postGuards, (req, res) => {
  if (!TAG_SLUGS.has(req.params.slug)) return res.status(404).json({ error: 'Unknown tag.' });
  createPost(req, res, chosenTags(req, req.params.slug));
});

router.get('/posts/:id', (req, res) => {
  const post = db
    .prepare(
      `SELECT p.id, p.tag, p.title, p.subtitle, p.body, p.created_at, p.made_on, p.user_id, u.username
         FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?`
    )
    .get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  post.tag_name = tagName(post.tag);
  post.tags = tagsFor([post.id])[post.id] || [];
  post.images = imagesFor([post.id])[post.id] || [];
  post.files = filesFor([post.id])[post.id] || [];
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
  const post = db
    .prepare('SELECT p.id, p.user_id, p.title, u.username FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?')
    .get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (!canModify(req.user, post.user_id)) return res.status(403).json({ error: 'Not allowed.' });
  if (post.user_id === req.user.id) {
    activity.record('forum', 'post.delete', `@${req.user.username} deleted their post “${activity.short(post.title)}” (post ${post.id}).`, {
      user: req.user,
    });
  } else {
    activity.record(
      'moderation',
      'post.remove',
      `@${req.user.username} removed @${post.username}'s post “${activity.short(post.title)}” (post ${post.id}).`,
      { user: req.user }
    );
  }
  const files = [
    ...db.prepare('SELECT filename AS f FROM post_images WHERE post_id = ?').all(post.id),
    ...db.prepare('SELECT filename AS f FROM post_files WHERE post_id = ?').all(post.id),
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
    activity.record('forum', 'reply.create', `@${req.user.username} replied to post ${post.id}.`, { user: req.user });
    res.json({ ok: true });
  }
);

router.delete('/comments/:id', auth.requireUser, (req, res) => {
  const c = db
    .prepare('SELECT c.id, c.user_id, c.image, c.post_id, u.username FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?')
    .get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Reply not found.' });
  if (!canModify(req.user, c.user_id)) return res.status(403).json({ error: 'Not allowed.' });
  if (c.user_id === req.user.id) {
    activity.record('forum', 'reply.delete', `@${req.user.username} deleted their reply on post ${c.post_id}.`, { user: req.user });
  } else {
    activity.record('moderation', 'reply.remove', `@${req.user.username} removed @${c.username}'s reply on post ${c.post_id}.`, {
      user: req.user,
    });
  }
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  deleteImage(c.image);
  res.json({ ok: true });
});

// ---- Zine Creator drafts (server/zines.js) ----------------------------------

router.use('/zines', require('./zines')({ limit, withUpload, clean }));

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
  activity.record('moderation', 'report', `@${req.user.username} reported a ${kind === 'post' ? 'post' : 'reply'} (${kind} ${targetId}).`, {
    user: req.user,
  });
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
  const { changes } = db.prepare('UPDATE reports SET resolved = 1 WHERE id = ? AND resolved = 0').run(Number(req.params.id));
  if (changes) {
    activity.record('moderation', 'report.resolve', `@${req.user.username} marked report ${Number(req.params.id)} as handled.`, {
      user: req.user,
    });
  }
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
  const target = db.prepare('SELECT username, role FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Member not found.' });
  if (auth.isSuper(target) && !auth.isSuper(req.user)) {
    return res.status(403).json({ error: 'Only a super user can suspend a super user.' });
  }
  db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned, id);
  if (banned) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  activity.record(
    'moderation',
    banned ? 'suspend' : 'unsuspend',
    `@${req.user.username} ${banned ? 'suspended' : 'unsuspended'} @${target.username}.`,
    { user: req.user }
  );
  res.json({ ok: true });
});

// A one-time link the member uses to choose a new password (see auth.makeResetToken).
router.post('/admin/users/:id/reset-link', auth.requireAdmin, limit('reset-link', 20, 60 * 60 * 1000), (req, res) => {
  const target = db.prepare('SELECT id, username, role, password_hash FROM users WHERE id = ?').get(Number(req.params.id));
  if (!target) return res.status(404).json({ error: 'Member not found.' });
  // Locked accounts (like @legacy-posts, which holds the old site's posts) stay locked.
  if (target.password_hash === 'locked') return res.status(403).json({ error: 'Nobody can log in to this account, so it has no password to reset.' });
  // Otherwise an admin could take over a super user's account and get their powers.
  if (auth.isSuper(target) && !auth.isSuper(req.user)) {
    return res.status(403).json({ error: 'Only a super user can make a reset link for a super user.' });
  }
  const token = auth.makeResetToken(target.id, req.user.id);
  activity.record('admin', 'reset.link', `@${req.user.username} made a password reset link for @${target.username}.`, { user: req.user });
  res.json({ path: `/reset-password?token=${token}`, hours: auth.RESET_HOURS });
});

// Super users can make other accounts members, admins or super users.
const ROLE_NAMES = { member: 'a member', admin: 'an admin', super: 'a super user' };
router.post('/admin/users/:id/role', auth.requireSuper, limit('role', 30, 60 * 60 * 1000), (req, res) => {
  const id = Number(req.params.id);
  const role = req.body.role;
  if (!auth.ROLES.includes(role)) return res.status(400).json({ error: 'Choose member, admin or super user.' });
  if (id === req.user.id) return res.status(400).json({ error: "You can't change your own role. Ask another super user." });
  const target = db.prepare('SELECT username, role FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Member not found.' });
  if (target.role !== role) {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    activity.record('admin', 'role.change', `@${req.user.username} made @${target.username} ${ROLE_NAMES[role]} (was ${ROLE_NAMES[target.role] || target.role}).`, {
      user: req.user,
    });
  }
  res.json({ ok: true, role });
});

// ---- updating the site from GitHub (super users) ----------------------------
// See server/update.js. PATCHWORK_UPDATE_REPO lets the tests point this at a
// throwaway git folder instead of the site's own code.
const updater = createUpdater({
  repo: process.env.PATCHWORK_UPDATE_REPO || undefined,
  record: activity.record,
  restart: activity.restartForUpdate,
});

router.get('/admin/update', auth.requireSuper, async (_req, res) => {
  res.json(await updater.status());
});

router.post('/admin/update/check', auth.requireSuper, limit('update-check', 30, 60 * 60 * 1000), async (_req, res) => {
  await updater.refresh();
  res.json(await updater.status());
});

router.post('/admin/update', auth.requireSuper, limit('update', 5, 60 * 60 * 1000), async (req, res) => {
  const result = await updater.start(req.user);
  if (result.error) return res.status(409).json({ error: result.error, ...(await updater.status()) });
  res.json(await updater.status());
});

// ---- site content editor (admins) ------------------------------------------

router.get('/admin/content', auth.requireAdmin, (_req, res) => res.json({ fields: content.list() }));

router.put('/admin/content/:key', auth.requireAdmin, (req, res) => {
  const { key } = req.params;
  const value = typeof req.body.value === 'string' ? req.body.value.replace(/\r\n/g, '\n') : req.body.value;
  const err = content.validate(key, value);
  if (err) return res.status(400).json({ error: err });
  content.set(key, value, req.user.id);
  activity.record('admin', 'content.edit', `@${req.user.username} changed “${content.BY_KEY.get(key).label}”.`, { user: req.user });
  res.json({ ok: true });
});

router.delete('/admin/content/:key', auth.requireAdmin, (req, res) => {
  if (!content.BY_KEY.has(req.params.key)) return res.status(404).json({ error: 'Unknown field.' });
  content.reset(req.params.key, req.user.id);
  activity.record('admin', 'content.reset', `@${req.user.username} put “${content.BY_KEY.get(req.params.key).label}” back to the original.`, {
    user: req.user,
  });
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
  activity.record('admin', 'content.restore', `@${req.user.username} restored an earlier version of “${content.BY_KEY.get(h.key).label}”.`, {
    user: req.user,
  });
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
  activity.record('admin', 'content.picture', `@${req.user.username} uploaded a picture for the site content.`, { user: req.user });
  res.json({ url: `/uploads/${name}` });
});

// ---- activity log (admins) ---------------------------------------------------

router.get('/admin/activity', auth.requireAdmin, (req, res) => {
  res.json(
    activity.events({
      category: req.query.category,
      warnings: req.query.warnings === '1',
      before: req.query.before,
      limit: 50,
    })
  );
});

router.get('/admin/status', auth.requireAdmin, (_req, res) => {
  res.json({
    status: activity.status(),
    visits: activity.visits(30),
    uptime: activity.uptimeDays(30),
    runs: activity.runs(15),
  });
});

// Errors thrown inside handlers (e.g. a bad image) become JSON responses.
router.use((err, req, res, _next) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  console.error(err);
  activity.record('site', 'error', `Error on ${req.method} /api${activity.short(req.path, 60)}: ${activity.short(err.message, 150)}`, {
    level: 'warning',
  });
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

module.exports = router;
module.exports.forms = { signup, login, signupLimit, loginLimit, resetLimit };
