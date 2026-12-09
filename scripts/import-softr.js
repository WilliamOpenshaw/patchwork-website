// Brings the posts from the old Softr site onto this one.
//
// 1. In Softr, open the table that holds the posts and export it as a CSV file.
// 2. Preview (changes nothing):  npm run import-softr -- path/to/posts.csv
// 3. Import:                     npm run import-softr -- path/to/posts.csv --import
//
// Every old post goes under one locked account, @legacy-posts, and its text
// starts with who made it. Email addresses in the export are never saved.
// Pictures, recordings and PDFs are downloaded from the links in the export
// (or found in a folder, with --files), and checked like any upload.
// Running it again skips posts it already brought over.
//
// Options:
//   --import              actually add the posts (without it, only a preview)
//   --files <folder>      where to find attachments the export names but doesn't link
//   --tag <tag>           tag for old posts that have none (for example: artwork)
//   --day-first           dates in the export are day/month/year (default month/day/year)
//   --column <field>=<CSV column name>   when a column has an unusual name, e.g.
//                         --column title="Zine name"   (fields: name, title, subtitle,
//                         description, date, tags, files, email)
//
// This only works on the computer the site runs on.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db } = require('../server/db');
const TAGS = require('../server/tags');
const activity = require('../server/activity');
const { saveImages, saveFile, sniff, sniffFile, MAX_MB, MAX_FILE_MB } = require('../server/uploads');

const ACCOUNT = 'legacy-posts';

// ---- reading the command line ----------------------------------------------

function parseArgs(argv) {
  const opts = { csv: null, import: false, files: null, tag: null, dayFirst: false, columns: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--import') opts.import = true;
    else if (a === '--day-first') opts.dayFirst = true;
    else if (a === '--files') opts.files = argv[++i];
    else if (a === '--tag') opts.tag = argv[++i];
    else if (a === '--column') {
      const m = String(argv[++i] || '').match(/^(\w+)=(.+)$/);
      if (!m || !(m[1] in ALIASES)) fail(`--column needs field=Column name, where field is one of: ${Object.keys(ALIASES).join(', ')}`);
      opts.columns[m[1]] = m[2];
    } else if (a.startsWith('--')) fail(`I don't know the option ${a}.`);
    else if (!opts.csv) opts.csv = a;
    else fail(`Only one CSV file at a time, please (got "${a}" too).`);
  }
  return opts;
}

function fail(message) {
  console.error(`\n${message}\n\nUsage:  npm run import-softr -- path/to/posts.csv [--import]\n(see the top of scripts/import-softr.js for all the options)\n`);
  process.exit(1);
}

// ---- reading the CSV file --------------------------------------------------

// A CSV reader that handles quotes, commas and line breaks inside quotes.
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// The usual names for each column, from the old "Post your patch" form.
const ALIASES = {
  name: ['username/name', 'username', 'name', 'author', 'created by', 'member'],
  email: ['email', 'email address', 'e-mail'],
  title: ['project name', 'title', 'project', 'name of project', 'zine name'],
  subtitle: ['subtitle', 'sub title', 'tagline'],
  description: ['description', 'body', 'text', 'content', 'about'],
  date: ['date', 'date published', 'published', 'created', 'created at', 'record created'],
  tags: ['tags', 'tag', 'category', 'categories', 'topic', 'topics'],
  files: ['upload file', 'file', 'files', 'upload', 'attachment', 'attachments', 'image', 'images', 'picture', 'pictures', 'zine'],
};

const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim();

function findColumns(header, chosen) {
  const cols = {};
  const used = new Set();
  for (const [field, name] of Object.entries(chosen)) {
    const i = header.findIndex((h) => squash(h) === squash(name));
    if (i < 0) fail(`There's no column called "${name}". The columns are: ${header.map((h) => `"${h}"`).join(', ')}`);
    cols[field] = i;
    used.add(i);
  }
  for (const [field, names] of Object.entries(ALIASES)) {
    if (field in cols) continue;
    for (const n of names) {
      const i = header.findIndex((h, j) => !used.has(j) && squash(h) === n);
      if (i >= 0) {
        cols[field] = i;
        used.add(i);
        break;
      }
    }
  }
  return cols;
}

// ---- understanding each value ----------------------------------------------

const slugify = (s) => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const TAG_LOOKUP = new Map();
for (const t of TAGS) {
  TAG_LOOKUP.set(t.slug, t.slug);
  TAG_LOOKUP.set(slugify(t.name), t.slug);
  for (const old of t.legacy) TAG_LOOKUP.set(slugify(old.replace(/^\/(tag\/)?/, '')), t.slug);
}

function readTags(value) {
  const found = [];
  const unknown = [];
  for (const part of String(value || '').split(/[,;\n]+/)) {
    if (!part.trim()) continue;
    const slug = TAG_LOOKUP.get(slugify(part)) || TAG_LOOKUP.get(slugify(part).replace(/s$/, '')) || TAG_LOOKUP.get(slugify(part) + 's');
    if (slug) {
      if (!found.includes(slug)) found.push(slug);
    } else unknown.push(part.trim());
  }
  return { tags: found.slice(0, 3), unknown };
}

const pad = (n) => String(n).padStart(2, '0');
function isRealDay(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 1990;
}

// Returns 'YYYY-MM-DD' or null.
function readDate(value, dayFirst) {
  const v = String(value || '').trim();
  if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m && isRealDay(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (m) {
    const [mo, d] = dayFirst ? [+m[2], +m[1]] : [+m[1], +m[2]];
    if (isRealDay(+m[3], mo, d)) return `${m[3]}-${pad(mo)}-${pad(d)}`;
    return null;
  }
  const t = new Date(v);
  if (!Number.isNaN(t.getTime()) && t.getFullYear() >= 1990) return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  return null;
}

// A name that is really an email address is not shown.
function readName(value) {
  const v = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return !v || v.includes('@') ? '' : v;
}

// Links (https only) and plain file names from an attachments cell.
function readAttachments(value) {
  const v = String(value || '');
  const urls = [...v.matchAll(/https:\/\/[^\s,()"'<>]+/g)].map((m) => m[0]);
  const rest = v.replace(/https:\/\/[^\s,()"'<>]+/g, ' ').replace(/[()]/g, ' ');
  const names = urls.length ? [] : rest.split(/[,\n]+/).map((s) => s.trim()).filter((s) => /\.[a-z0-9]{2,5}$/i.test(s));
  return { urls, names };
}

const clean = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);

// ---- getting the attachments -------------------------------------------------

async function download(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`the link answered ${res.status}`);
  const limit = MAX_FILE_MB * 1024 * 1024;
  if (Number(res.headers.get('content-length')) > limit) throw new Error(`it's bigger than ${MAX_FILE_MB} MB`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > limit) throw new Error(`it's bigger than ${MAX_FILE_MB} MB`);
  let name = '';
  try {
    name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
  } catch {}
  return { buffer: buf, originalname: name };
}

function fromFolder(folder, name) {
  const file = path.join(folder, path.basename(name));
  if (!fs.existsSync(file)) throw new Error(`there's no file called "${path.basename(name)}" in ${folder}`);
  const buffer = fs.readFileSync(file);
  if (buffer.length > MAX_FILE_MB * 1024 * 1024) throw new Error(`it's bigger than ${MAX_FILE_MB} MB`);
  return { buffer, originalname: path.basename(name) };
}

// Sorts attachments into pictures (up to 4) and one recording or PDF.
function sortAttachments(list) {
  const images = [];
  const files = [];
  const skipped = [];
  for (const f of list) {
    if (sniff(f.buffer)) {
      if (f.buffer.length > MAX_MB * 1024 * 1024) skipped.push(`${f.originalname || 'a picture'} (bigger than ${MAX_MB} MB)`);
      else if (images.length < 4) images.push(f);
      else skipped.push(`${f.originalname || 'a picture'} (a post can have 4 pictures)`);
    } else if (sniffFile(f.buffer)) {
      if (!files.length) files.push(f);
      else skipped.push(`${f.originalname || 'a file'} (a post can have 1 recording or PDF)`);
    } else skipped.push(`${f.originalname || 'a file'} (not a picture, recording or PDF)`);
  }
  return { images, files, skipped };
}

// ---- the import ----------------------------------------------------------------

function legacyAccount(create) {
  let user = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(ACCOUNT);
  if (user && user.password_hash !== 'locked') {
    fail(`There's already a normal account called @${ACCOUNT}, so I won't put the old posts under it. Rename that account first.`);
  }
  if (!user && create) {
    // "locked" is not a real password hash, so nobody can log in to this account.
    const { lastInsertRowid } = db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, 'locked', 'member')").run(ACCOUNT);
    user = { id: Number(lastInsertRowid), username: ACCOUNT };
    activity.record('admin', 'import.account', `The @${ACCOUNT} account was made in Terminal, to hold posts from the old Softr site. Nobody can log in to it.`, { user });
  }
  return user;
}

const fingerprint = (p) => crypto.createHash('sha256').update(JSON.stringify([p.name, p.title, p.date, p.description])).digest('hex');

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.csv) fail('Which CSV file? Export the posts from Softr first.');
  if (!fs.existsSync(opts.csv)) fail(`I can't find the file "${opts.csv}".`);
  if (opts.files && !fs.existsSync(opts.files)) fail(`I can't find the folder "${opts.files}".`);
  if (opts.tag && !TAG_LOOKUP.has(slugify(opts.tag))) fail(`"${opts.tag}" isn't a tag. The tags are: ${TAGS.map((t) => t.slug).join(', ')}`);
  const defaultTag = opts.tag ? TAG_LOOKUP.get(slugify(opts.tag)) : null;

  const [header, ...rows] = parseCsv(fs.readFileSync(opts.csv, 'utf8'));
  if (!header) fail('That CSV file is empty.');
  const cols = findColumns(header, opts.columns);

  console.log(`\nColumns in ${path.basename(opts.csv)}:`);
  for (const [field, label] of [['name', 'Who made it'], ['title', 'Title'], ['subtitle', 'Subtitle'], ['description', 'Description'], ['date', 'Date'], ['tags', 'Tags'], ['files', 'Attachments'], ['email', 'Email (never saved)']]) {
    console.log(`  ${label.padEnd(20)} ${field in cols ? `"${header[cols[field]]}"` : '— not found'}`);
  }
  const ignored = header.filter((_, i) => !Object.values(cols).includes(i));
  if (ignored.length) console.log(`  Not used: ${ignored.map((h) => `"${h}"`).join(', ')}`);
  if (!('title' in cols)) fail('I need a column with each post\'s title (for example "Project Name"). Use --column title="Your column name".');

  const cell = (row, field) => (field in cols ? row[cols[field]] ?? '' : '');
  const posts = rows.map((row, i) => {
    const p = {
      line: i + 2,
      name: readName(cell(row, 'name')),
      title: clean(cell(row, 'title'), 150).replace(/\n+/g, ' '),
      subtitle: clean(cell(row, 'subtitle'), 200).replace(/\n+/g, ' '),
      description: clean(cell(row, 'description'), 9000),
      rawDate: clean(cell(row, 'date'), 40),
      attachments: readAttachments(cell(row, 'files')),
      problems: [],
    };
    p.date = readDate(p.rawDate, opts.dayFirst);
    const t = readTags(cell(row, 'tags'));
    p.tags = t.tags.length ? t.tags : defaultTag ? [defaultTag] : [];
    if (t.unknown.length) p.problems.push(`unknown tag ${t.unknown.map((x) => `"${x}"`).join(', ')}`);
    if (!p.title) p.problems.push('no title, so it will be skipped');
    if (!p.tags.length) p.problems.push('no tag, so it will be skipped (add --tag <tag> to give these one)');
    if (p.rawDate && !p.date) p.problems.push(`couldn't read the date "${p.rawDate}", so it will use today (try --day-first?)`);
    if (p.attachments.names.length && !opts.files) p.problems.push(`names ${p.attachments.names.length} attachment(s) without a link (add --files <folder>)`);
    p.key = fingerprint(p);
    p.done = !!db.prepare('SELECT 1 FROM softr_imports WHERE key = ?').get(p.key);
    p.ok = !!p.title && p.tags.length > 0;
    return p;
  });

  const todo = posts.filter((p) => p.ok && !p.done);
  const already = posts.filter((p) => p.done).length;
  console.log(`\n${rows.length} rows: ${todo.length} to bring over, ${already} already brought over, ${posts.filter((p) => !p.ok).length} skipped.`);
  const withProblems = posts.filter((p) => p.problems.length && !p.done);
  if (withProblems.length) {
    console.log('\nThings to know (by line number in the CSV file):');
    for (const p of withProblems) console.log(`  line ${p.line}: ${p.problems.join('; ')}`);
  }

  if (!opts.import) {
    console.log(`\nThis was only a preview: nothing was changed.\nTo bring the posts over, run the same command with --import at the end.\nTip: run  npm run backup  first.\n`);
    return;
  }
  if (!todo.length) {
    console.log('\nNothing to bring over.\n');
    return;
  }

  const account = legacyAccount(true);
  const today = new Date().toISOString().slice(0, 10);
  let added = 0;
  // Oldest first, so posts from the same day keep their order.
  todo.sort((a, b) => (a.date || today).localeCompare(b.date || today) || a.line - b.line);
  for (const p of todo) {
    const got = [];
    const notes = [];
    for (const url of p.attachments.urls) {
      try {
        got.push(await download(url));
      } catch (e) {
        notes.push(`couldn't download an attachment: ${e.message}`);
      }
    }
    if (opts.files) {
      for (const name of p.attachments.names) {
        try {
          got.push(fromFolder(opts.files, name));
        } catch (e) {
          notes.push(`attachment skipped: ${e.message}`);
        }
      }
    }
    const { images, files, skipped } = sortAttachments(got);
    for (const s of skipped) notes.push(`attachment skipped: ${s}`);

    const by = p.name ? `by ${p.name}` : 'by a Patchwork member';
    const body = `Originally shared ${by} on the old Patchwork site.${p.description ? `\n\n${p.description}` : ''}`;
    if (!p.description && !images.length && !files.length) notes.push('no description and no attachments, so the post only has its title and the "Originally shared" line');

    const names = saveImages(images);
    const saved = files.map(saveFile);
    const created = `${p.date || today} 12:00:00`;
    db.exec('BEGIN');
    try {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO posts (tag, user_id, title, subtitle, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(p.tags[0], account.id, p.title, p.subtitle, body, created);
      const id = Number(lastInsertRowid);
      for (const t of p.tags) db.prepare('INSERT INTO post_tags (post_id, tag) VALUES (?, ?)').run(id, t);
      names.forEach((n, i) => db.prepare('INSERT INTO post_images (post_id, filename, sort) VALUES (?, ?, ?)').run(id, n, i));
      for (const f of saved) db.prepare('INSERT INTO post_files (post_id, filename, kind, label) VALUES (?, ?, ?, ?)').run(id, f.name, f.kind, f.label);
      db.prepare('INSERT INTO softr_imports (key, post_id) VALUES (?, ?)').run(p.key, id);
      db.exec('COMMIT');
      added++;
      const extras = [images.length && `${images.length} picture(s)`, files.length && `1 ${saved[0].kind === 'pdf' ? 'PDF' : 'recording'}`].filter(Boolean).join(', ');
      console.log(`  ✓ line ${p.line} → post ${id}${extras ? ` (${extras})` : ''}${notes.length ? `\n      ${notes.join('\n      ')}` : ''}`);
    } catch (e) {
      db.exec('ROLLBACK');
      console.log(`  ✗ line ${p.line}: ${e.message}`);
    }
  }
  activity.record('admin', 'import.softr', `${added} post${added === 1 ? '' : 's'} from the old Softr site ${added === 1 ? 'was' : 'were'} brought over in Terminal, under @${ACCOUNT}.`, { user: account });
  console.log(`\nDone: ${added} post${added === 1 ? '' : 's'} brought over, under @${ACCOUNT}.\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
