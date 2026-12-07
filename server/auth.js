// Accounts and login sessions.
const crypto = require('node:crypto');
const { db } = require('./db');

const COOKIE = 'pw_session';
const SESSION_DAYS = 30;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

function checkPassword(password, stored) {
  const [scheme, saltHex, keyHex] = String(stored).split('$');
  if (scheme !== 'scrypt') return false;
  const key = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(keyHex, 'hex');
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createSession(res, req, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    sha256(token),
    userId,
    expires
  );
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: SESSION_DAYS * 864e5,
    path: '/',
  });
}

function destroySession(req, res) {
  const token = readCookie(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

// Sets a new password and logs the account out everywhere, so anyone using
// the old password loses access. Any reset links for the account stop working.
function setPassword(userId, password) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(userId);
}

// Password reset links: an admin makes one, sends it to the member however
// they already talk, and the member chooses a new password. A link works
// once, for 24 hours. Making a new one cancels the old one.
const RESET_HOURS = 24;
function makeResetToken(userId, adminId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(userId);
  db.prepare('INSERT INTO password_resets (token_hash, user_id, made_by, expires_at) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    userId,
    adminId,
    Date.now() + RESET_HOURS * 36e5
  );
  return token;
}

// The account (and who made the link) for a reset token that still works, or null.
function findReset(token) {
  if (typeof token !== 'string' || !/^[\w-]{20,100}$/.test(token)) return null;
  return (
    db
      .prepare(
        `SELECT u.id, u.username, u.banned, r.made_by, a.username AS made_by_name
           FROM password_resets r JOIN users u ON u.id = r.user_id
           LEFT JOIN users a ON a.id = r.made_by
          WHERE r.token_hash = ? AND r.expires_at > ?`
      )
      .get(sha256(token), Date.now()) || null
  );
}

// Middleware: attaches req.user (or null).
function loadUser(req, _res, next) {
  req.user = null;
  const token = readCookie(req);
  if (token) {
    const row = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.banned, s.expires_at
           FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ?`
      )
      .get(sha256(token));
    if (row && row.expires_at > Date.now()) {
      req.user = { id: row.id, username: row.username, role: row.role, banned: !!row.banned };
    }
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
  if (req.user.banned) return res.status(403).json({ error: 'Your account has been suspended.' });
  next();
}

// Roles: 'member', 'admin' (moderation and content), and 'super' (super user:
// everything an admin can do, plus making other accounts admins or super users).
const ROLES = ['member', 'admin', 'super'];
const isAdmin = (user) => !!user && (user.role === 'admin' || user.role === 'super');
const isSuper = (user) => !!user && user.role === 'super';

function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  next();
}

function requireSuper(req, res, next) {
  if (!isSuper(req.user)) return res.status(403).json({ error: 'Super users only.' });
  next();
}

// Clean up expired sessions once an hour.
setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('DELETE FROM password_resets WHERE expires_at < ?').run(Date.now());
}, 36e5).unref();

module.exports = {
  hashPassword,
  checkPassword,
  createSession,
  destroySession,
  setPassword,
  makeResetToken,
  findReset,
  RESET_HOURS,
  loadUser,
  requireUser,
  requireAdmin,
  requireSuper,
  ROLES,
  isAdmin,
  isSuper,
};
