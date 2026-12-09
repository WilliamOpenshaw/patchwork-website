// Zine Creator: members' zine drafts, saved on the site.
// A draft is JSON describing pages of 800 × 1000 with elements on them (text,
// shapes, arrows, speech bubbles and pictures). The page draws it in the
// browser, and turns pages into pictures when the member posts the zine.
// Everything saved here is checked and tidied by cleanDraft(), so a draft can
// only ever hold the things the editor knows how to draw.
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const auth = require('./auth');
const { saveImages, deleteImage } = require('./uploads');

db.exec(`
CREATE TABLE IF NOT EXISTS zine_drafts (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS zine_drafts_user ON zine_drafts(user_id, updated_at DESC);
-- Pictures a member uploaded into a draft; deleted with the draft.
CREATE TABLE IF NOT EXISTS zine_images (
  filename TEXT PRIMARY KEY,
  draft_id INTEGER NOT NULL REFERENCES zine_drafts(id) ON DELETE CASCADE
);
`);

// ---- the sticker library (pictures in public/images/zine) -----------------
// Each line: group, id, label. The file is /images/zine/<group>-<id>.png.
const LIBRARY_GROUPS = [
  ['stickers', 'Stickers', 'flower Flower|pink-bow Pink Bow|pink-bow-2 Pink Bow 2|pink-bow-3 Pink Bow 3|white-bow White Bow|white-bow-2 White Bow 2|apple-green Green Apple|apple-red Red Apple|cat Cat|strawberry-cake Strawberry Cake'],
  ['frames', 'Frames', 'bow-border Bow Border'],
  ['tape', 'Washi tape', 'striped Striped|button-washi Button Washi|plaid Plaid|patchy Patchy|blue-plaid Blue Plaid|washi-0924 Washi 1|washi-0925 Washi 2|washi-0926 Washi 3|washi-0927 Washi 4|washi-0928 Washi 5|washi-0929 Washi 6|washi-0930 Washi 7|washi-0931 Washi 8'],
  ['icons', 'Patchy icons', 'patchy-icon Patchy Icon 1|patchy-icon-2 Patchy Icon 2|patchy-icon-3 Patchy Icon 3|patchy-icon-4 Patchy Icon 4'],
  ['buttons', 'Buttons', 'button-b Blue Button|button-g Green Button|button-p Pink Button|button-y Yellow Button|button-2b Blue Button 2|button-2g Green Button 2|button-2p Pink Button 2|button-2y Yellow Button 2|button-plaid-b Blue Plaid Button|button-plaid-g Green Plaid Button|button-plaid-p Pink Plaid Button|button-plaid-y Yellow Plaid Button|button-striped-b Blue Striped Button|button-striped-g Green Striped Button|button-striped-p Pink Striped Button|button-striped-y Yellow Striped Button|button-striped-2b Blue Striped Button 2|button-striped-2g Green Striped Button 2|button-striped-2p Pink Striped Button 2|button-striped-2y Yellow Striped Button 2'],
];
const LIBRARY = LIBRARY_GROUPS.map(([group, label, items]) => ({
  group,
  label,
  items: items.split('|').map((s) => {
    const [id, ...name] = s.split(' ');
    return { label: name.join(' '), src: `/images/zine/${group}-${id}.png` };
  }),
}));
const LIBRARY_SRCS = new Set(LIBRARY.flatMap((g) => g.items.map((i) => i.src)));

// ---- checking drafts ------------------------------------------------------
const PAGE_W = 800;
const PAGE_H = 1000;
const MAX_PAGES = 12;
const MAX_ELEMENTS = 150;
const MAX_DRAFTS = 30;
const KINDS = {
  shape: ['rect', 'circle', 'star', 'heart'],
  arrow: ['right', 'curved', 'double', 'dashed'],
  bubble: ['round', 'cloud', 'thought', 'burst'],
};
const FONTS = ['dm-sans', 'lexend', 'atkinson', 'dyslexic', 'serif', 'mono'];

const num = (v, min, max, def) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 10) / 10)) : def;
};
const color = (v, def) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
const text = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max);
const pick = (v, list, def) => (list.includes(v) ? v : def);

// Pictures: the sticker library, or pictures uploaded into this draft.
function imageSrc(v, draftId) {
  if (LIBRARY_SRCS.has(v)) return v;
  const m = typeof v === 'string' && v.match(/^\/uploads\/([a-f0-9]{32}\.(png|jpg|gif|webp))$/);
  if (m && draftId && db.prepare('SELECT 1 FROM zine_images WHERE filename = ? AND draft_id = ?').get(m[1], draftId)) return v;
  return null;
}

function cleanElement(e, draftId) {
  if (!e || typeof e !== 'object') return null;
  const type = pick(e.type, ['text', 'shape', 'arrow', 'bubble', 'image'], null);
  if (!type) return null;
  const out = {
    id: typeof e.id === 'string' && /^[\w-]{1,40}$/.test(e.id) ? e.id : Math.random().toString(36).slice(2, 12),
    type,
    x: num(e.x, -PAGE_W, PAGE_W * 2, 100),
    y: num(e.y, -PAGE_H, PAGE_H * 2, 100),
    w: num(e.w, 10, PAGE_W * 2, 150),
    h: num(e.h, 10, PAGE_H * 2, 150),
    rot: num(e.rot, -360, 360, 0),
    opacity: num(e.opacity, 0.1, 1, 1),
  };
  if (type === 'text' || type === 'bubble') {
    out.text = text(e.text, 2000);
    out.size = num(e.size, 8, 200, 24);
    out.font = pick(e.font, FONTS, 'dm-sans');
    out.align = pick(e.align, ['left', 'center', 'right'], type === 'bubble' ? 'center' : 'left');
    out.bold = e.bold === true;
    out.italic = e.italic === true;
    out.textColor = color(e.textColor, '#2d502a');
  }
  if (type in KINDS) {
    out.kind = pick(e.kind, KINDS[type], KINDS[type][0]);
    out.color = color(e.color, type === 'bubble' ? '#ffffff' : '#f88ca2');
  }
  if (type === 'image') {
    out.src = imageSrc(e.src, draftId);
    if (!out.src) return null;
    out.alt = text(e.alt, 200);
    // Crop: how much (in %) is trimmed off the left, top, right and bottom.
    if (Array.isArray(e.crop) && e.crop.length === 4) {
      const crop = e.crop.map((v) => Math.round(num(v, 0, 45, 0)));
      if (crop.some(Boolean)) out.crop = crop;
    }
  }
  return out;
}

// Returns a tidy copy of a draft's data, or throws a 400 error.
function cleanDraft(data, draftId) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.pages)) {
    throw Object.assign(new Error('That zine could not be saved (bad data).'), { status: 400 });
  }
  if (data.pages.length > MAX_PAGES) throw Object.assign(new Error(`A zine can have up to ${MAX_PAGES} pages.`), { status: 400 });
  const pages = data.pages.map((p) => {
    const els = Array.isArray(p?.elements) ? p.elements : [];
    if (els.length > MAX_ELEMENTS) throw Object.assign(new Error(`A page can hold up to ${MAX_ELEMENTS} things.`), { status: 400 });
    return { background: color(p?.background, '#fff9f5'), elements: els.map((e) => cleanElement(e, draftId)).filter(Boolean) };
  });
  if (!pages.length) pages.push({ background: '#fff9f5', elements: [] });
  return { pages };
}

const emptyDraft = () => ({ pages: [{ background: '#fff9f5', elements: [] }] });

// ---- routes (mounted at /api/zines, behind the API's site-header check) -----
module.exports = function zineRoutes({ limit, withUpload, clean }) {
  const router = express.Router();
  router.use(auth.requireUser);

  const own = (req) =>
    db.prepare('SELECT id, title, data, created_at, updated_at FROM zine_drafts WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);

  router.get('/library', (_req, res) => res.json({ groups: LIBRARY, page: { width: PAGE_W, height: PAGE_H }, maxPages: MAX_PAGES }));

  router.get('/', (req, res) => {
    const drafts = db
      .prepare('SELECT id, title, created_at, updated_at, data FROM zine_drafts WHERE user_id = ? ORDER BY updated_at DESC, id DESC')
      .all(req.user.id)
      .map(({ data, ...d }) => ({ ...d, pages: JSON.parse(data).pages.length }));
    res.json({ drafts, max: MAX_DRAFTS });
  });

  router.post('/', limit('zine-new', 20, 60 * 60 * 1000), (req, res) => {
    const count = db.prepare('SELECT COUNT(*) AS n FROM zine_drafts WHERE user_id = ?').get(req.user.id).n;
    if (count >= MAX_DRAFTS) {
      return res.status(400).json({ error: `You can keep up to ${MAX_DRAFTS} drafts. Delete one you don't need, then try again.` });
    }
    const title = clean(req.body?.title, 100) || 'Untitled zine';
    const { lastInsertRowid } = db
      .prepare('INSERT INTO zine_drafts (user_id, title, data) VALUES (?, ?, ?)')
      .run(req.user.id, title, JSON.stringify(emptyDraft()));
    res.json({ id: Number(lastInsertRowid) });
  });

  router.get('/:id', (req, res) => {
    const d = own(req);
    if (!d) return res.status(404).json({ error: 'Draft not found.' });
    res.json({ id: d.id, title: d.title, data: JSON.parse(d.data), updated_at: d.updated_at });
  });

  // Saves happen automatically while someone edits, so the limit is generous.
  router.put('/:id', limit('zine-save', 300, 10 * 60 * 1000), (req, res) => {
    const d = own(req);
    if (!d) return res.status(404).json({ error: 'Draft not found.' });
    const title = clean(req.body?.title, 100) || 'Untitled zine';
    const data = cleanDraft(req.body?.data, d.id);
    db.prepare("UPDATE zine_drafts SET title = ?, data = ?, updated_at = datetime('now') WHERE id = ?").run(title, JSON.stringify(data), d.id);
    res.json({ ok: true, data });
  });

  router.delete('/:id', (req, res) => {
    const d = own(req);
    if (!d) return res.status(404).json({ error: 'Draft not found.' });
    const files = db.prepare('SELECT filename FROM zine_images WHERE draft_id = ?').all(d.id);
    db.prepare('DELETE FROM zine_drafts WHERE id = ?').run(d.id);
    files.forEach((f) => deleteImage(f.filename));
    res.json({ ok: true });
  });

  // A picture for this draft. It goes through the same checks as post pictures.
  router.post('/:id/images', limit('zine-image', 40, 60 * 60 * 1000), withUpload('image', 1), (req, res) => {
    const d = own(req);
    if (!d) return res.status(404).json({ error: 'Draft not found.' });
    if (!req.file) return res.status(400).json({ error: 'Choose a picture to upload.' });
    const [name] = saveImages([req.file]);
    db.prepare('INSERT INTO zine_images (filename, draft_id) VALUES (?, ?)').run(name, d.id);
    res.json({ url: `/uploads/${name}` });
  });

  return router;
};

module.exports.cleanDraft = cleanDraft;
module.exports.LIBRARY = LIBRARY;

// Every library picture must exist (checked once at start-up, so a missing file is noticed).
for (const src of LIBRARY_SRCS) {
  if (!fs.existsSync(path.join(__dirname, '..', 'public', src))) console.warn(`Zine Creator: missing picture ${src}`);
}
