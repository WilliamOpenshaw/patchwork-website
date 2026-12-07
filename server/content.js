// Editable site content.
// Every piece of text or picture that admins can change is listed in FIELDS,
// with its default (the original wording). Edits are saved in the database
// (tables `content` and `content_history`), so they survive restarts and can
// be undone. Pages use {{c:field.key}} placeholders to show a field.
const { db } = require('./db');
const TAGS = require('./tags');
const { esc, inline, rich, safeImage } = require('./markup');

db.exec(`
CREATE TABLE IF NOT EXISTS content (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS content_history (
  id        INTEGER PRIMARY KEY,
  key       TEXT NOT NULL,
  value     TEXT,                 -- NULL means "reset to the original"
  edited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  edited_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS content_history_key ON content_history(key, id DESC);
`);

const LISTEN_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4zM16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/></svg>';

// ---------------------------------------------------------------------------
// Field types: how each is validated and turned into HTML.
// ---------------------------------------------------------------------------
const TYPES = {
  text: { max: 300, render: (v) => esc(v) },
  longtext: { max: 1000, render: (v) => esc(v) },
  rich: { max: 60000, render: (v) => rich(v) },
  image: {
    max: 300,
    validate: (v) => (safeImage(v) ? null : 'Pictures must be uploaded here or come from the site’s own images.'),
    render: (v) => esc(v),
  },
  url: {
    max: 500,
    validate: (v) =>
      /^https:\/\/docs\.google\.com\/forms\/[\w\-./?=&%]+$/.test(v) ? null : 'Use a Google Forms link that starts with https://docs.google.com/forms/',
    render: (v) => esc(v),
  },
  // One team member per line.
  lines: {
    max: 3000,
    render: (v) =>
      lines(v)
        .map((name, i) => `<li><span class="avatar c${(i % 4) + 1}" aria-hidden="true">${esc([...name][0].toUpperCase())}</span>${esc(name)}</li>`)
        .join('\n'),
  },
  // "Term: definition", one per line.
  glossary: {
    max: 20000,
    render: (v) =>
      lines(v)
        .map((l) => {
          const i = l.indexOf(':');
          const term = i > 0 ? l.slice(0, i) : l;
          const def = i > 0 ? l.slice(i + 1) : '';
          return `<div><dt>${inline(term.trim())}</dt><dd>${inline(def.trim())}</dd></div>`;
        })
        .join('\n'),
  },
  // "# Title" starts a new card; the rest is rich text.
  cards: {
    max: 100000,
    render: (v) => {
      const cards = [];
      let cur = null;
      for (const l of String(v).replace(/\r\n/g, '\n').split('\n')) {
        const m = l.match(/^#\s+(.+)/);
        if (m) cards.push((cur = { title: m[1].trim(), body: [] }));
        else if (cur) cur.body.push(l);
      }
      return cards
        .map((c, i) => {
          const id = `card-${i + 1}`;
          return `<article class="condition card" id="${id}">
  <header><h2>${inline(c.title)}</h2><button type="button" class="btn-listen" data-listen="#${id} .condition-body">${LISTEN_ICON}Listen</button></header>
  <div class="condition-body">${rich(c.body.join('\n'))}</div>
</article>`;
        })
        .join('\n');
    },
  },
};

const lines = (v) =>
  String(v ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

// ---------------------------------------------------------------------------
// The fields. `group` is the section heading in the editor; `page` is where
// to see it on the site.
// ---------------------------------------------------------------------------
const FIELDS = [];
const add = (group, page, key, label, type, def, help) => FIELDS.push({ group, page, key, label, type, default: def, help });

// Whole site
add('Whole site', '/', 'site.announcement', 'Announcement bar', 'longtext', '',
  'Shown at the top of every page. Leave empty to hide it. Good for events or maintenance notices.');
add('Whole site', '/', 'site.tagline', 'Footer tagline', 'text', 'Different Patches, Beautiful together.');

// Log in
add('Log in', '/login', 'login.forgot', 'Forgotten password note', 'text',
  'Forgot your username or password? Ask an admin, and they can send you a link to choose a new one.',
  'Shown on the log in page, and when a password reset link has expired.');

// Home
const H = (k, l, t, d, h) => add('Home page', '/', `home.${k}`, l, t, d, h);
H('banner_image', 'Banner picture', 'image', '/images/banner.png');
H('banner_title', 'Banner heading', 'text', 'Hello!');
H('banner_sub', 'Banner subheading', 'text', 'Search your tag here!');
H('hero_image', 'Intro picture', 'image', '/images/hero.png');
H('intro_title', 'Intro heading', 'text', 'Different Patches, Beautiful together');
H('mission', 'Mission text', 'rich',
  'Patchwork is a neurodivergent-friendly community where people can share their interests, stories, experiences, advice, and any questions in whatever form feels most comfortable to them. Our mission is to bring people together with different communication styles, lived experiences, identities, and neurotypes to build genuine connections in a space where everyone feels safe, respected, and can express themselves freely without judgment.');
[
  ['A Safe Space', 'A safe, friendly area for all to share'],
  ['Creative Expression', 'Patches that help you express your true self'],
  ['Embracing Neurodiversity', 'Celebrating all types of human beings'],
  ['Inclusion For All', 'Building a world where everyone belongs.'],
].forEach(([t, d], i) => {
  const color = ['green', 'pink', 'yellow', 'blue'][i];
  H(`pillar${i + 1}_title`, `Colored box ${i + 1} (${color}): heading`, 'text', t);
  H(`pillar${i + 1}_text`, `Colored box ${i + 1} (${color}): text`, 'text', d);
});
H('learn_title', '“Learn more” heading', 'text', 'Learn more!');
H('learn_sub', '“Learn more” text', 'text', 'Click on the buttons to learn more!');
H('tags_title', 'Tags heading', 'text', 'Our Tags');

// Tags
for (const t of TAGS) {
  const g = `Tag: ${t.name}`;
  add(g, `/tag/${t.slug}`, `tag.${t.slug}.name`, 'Name', 'text', t.name);
  add(g, `/tag/${t.slug}`, `tag.${t.slug}.description`, 'Description', 'longtext', t.description);
  add(g, `/tag/${t.slug}`, `tag.${t.slug}.image`, 'Picture', 'image', `/images/tags/${t.slug}.png`);
}

// Our Team
const T = (k, l, t, d, h) => add('Our Team', '/our-team', `team.${k}`, l, t, d, h);
T('title', 'Heading', 'text', 'Meet our team!');
T('lead', 'Intro line', 'text', 'Meet the team that makes the magic happen!');
T('members', 'Team members', 'lines', ['Saanvi', 'Chiara', 'Kinzie', 'Abiya', 'Stella', 'Riya', 'Teresa', 'Srishti', 'Otis'].join('\n'),
  'One name per line.');
T('mascot_title', 'Mascot heading', 'text', 'Our mascot: Patchy');
T('mascot_image', 'Mascot picture', 'image', '/images/patchy.png');
T('mascot_button', 'Mascot button', 'text', "Click here to learn about Patchy's story");

// Patchy's Story
add("Patchy's Story", '/patchy-s-story', 'patchy.title', 'Heading', 'text', "Patchy's Story");
add("Patchy's Story", '/patchy-s-story', 'patchy.story', 'Story', 'rich', [
  'Patchy was born on a peaceful little farm.',
  '',
  'Unlike the other piglets, Patchy was born with patchwork-shaped birthmarks across its body—which is how it got its name.',
  '',
  '![Patchy on the farm](/images/story-1.jpg)',
  '',
  'As Patchy grew up, it began to realize it was a little different.',
  '',
  'It loved looking around, was endlessly curious about the world, and often chased new ideas the moment they appeared. It noticed tiny details others overlooked, sometimes became so absorbed that it lost track of time, and sometimes changed direction simply because something new caught its attention.',
  '',
  "Patchy couldn't help but wonder why its mind seemed to work differently from everyone else's.",
  '',
  "![Patchy's patchwork birthmarks](/images/story-2.jpg)",
  '',
  'So one day, it left the farm in search of an answer.',
  '',
  '![Patchy leaving the farm](/images/story-3.jpg)',
  '',
  'Along the way, Patchy met an old quiltmaker.',
  '',
  'Looking at the colorful pieces of fabric spread across the workbench, Patchy asked,',
  '',
  '"Why do all these pieces fit together when they\'re so different?"',
  '',
  'The quiltmaker smiled and replied,',
  '',
  '"Because they were never meant to be the same. Their differences are what make them beautiful."',
  '',
  "![Quiltmaker's workshop](/images/story-4.jpg)",
  '',
  'In that moment, Patchy stopped searching for the reason it was different.',
  '',
  'Instead, it discovered something far more meaningful.',
  '',
  'The goal was never to think like everyone else.',
  '',
  'It was to appreciate that every mind has its own way of seeing the world.',
  '',
  'Later, Patchy created Patchwork—a place where people can share their stories, creativity, and experiences, and where differences are met with curiosity, understanding, and belonging.',
  '',
  '![Patchwork community](/images/story-5.jpg)',
  '',
  '> Every mind has its own pattern. And every pattern belongs.',
].join('\n'));

// Terminology
add('Terminology', '/terminology', 'terms.title', 'Heading', 'text', 'Our Terminology');
add('Terminology', '/terminology', 'terms.glossary', 'Glossary', 'glossary', [
  'Mini zine: A small zine, often made from a single sheet of paper folded into multiple pages',
  'Zine: A self-published, small booklet, to share ideas, stories, art, or personal experiences',
  "Patch: A single post, story, artwork, audio piece, question, or resource that's shared by a community member. Every contribution will become part of the larger Patchwork Community",
  'Collection: A group of related patches organized around a topic, event, or theme',
  'Tags: Labels that help organize Patches by topic, format, or interest, making it easier to discover and find content',
  'Cross Connection: Conversations, collaborations, or discussions that encourage understanding and friendships between neurotypes',
  "Sensory Profile: A description of someone's sensory preference, like lighting, noise levels, textures, or environments where they feel comfortable and free",
  'Neurodiversity: The difference in how people think, learn, communicate, and experience the world is a natural form of human diversity',
  'Neurodivergent: A person whose brain works differently from what is considered typical, such as people with autism, ADHD, dyslexia, dysgraphia, and other neurotypes',
  'Neurotypical: A person whose thinking, learning, and communication is aligned with societal expectations of normal.',
].join('\n'), 'One term per line, written as  Term: what it means');

// Neurodivergent Conditions
add('Neurodivergent Conditions', '/neurodivergent-conditions', 'conditions.title', 'Heading', 'text', 'Neurodivergent Conditions');
add('Neurodivergent Conditions', '/neurodivergent-conditions', 'conditions.cards', 'Conditions', 'cards', require('./content-conditions'),
  'Start each condition with a line like  # ADHD . Inside a condition, use ## for sub-headings, + for check-mark items, - for bullet points, and [more] for the “Show more details” part.');

// Feedback
add('Feedback', '/form', 'feedback.intro', 'Intro text', 'longtext', 'It will mean a lot if you could complete this super quick survey about our website!');
add('Feedback', '/form', 'feedback.form_url', 'Google Form link', 'url',
  'https://docs.google.com/forms/d/e/1FAIpQLScgXznZutwOsnM3G2mWAUJtR3Z_3d3RqbXSWcMZyKUTZtfq-g/viewform',
  'Paste the form’s “Send → link” address. It is embedded on the Feedback page.');

const BY_KEY = new Map(FIELDS.map((f) => [f.key, f]));

// ---------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------
const getStmt = db.prepare('SELECT value FROM content WHERE key = ?');

function raw(key) {
  const f = BY_KEY.get(key);
  if (!f) throw new Error(`Unknown content field: ${key}`);
  const row = getStmt.get(key);
  return row ? row.value : f.default;
}

// HTML for a field, ready to drop into a page.
function html(key) {
  const f = BY_KEY.get(key);
  if (!f) return '';
  return TYPES[f.type].render(raw(key));
}

function validate(key, value) {
  const f = BY_KEY.get(key);
  if (!f) return 'Unknown field.';
  const t = TYPES[f.type];
  if (typeof value !== 'string') return 'Missing value.';
  if (value.length > t.max) return `That’s too long (limit ${t.max.toLocaleString()} characters).`;
  if (t.validate && value !== '') return t.validate(value);
  if ((f.type === 'image' || f.type === 'url') && value === '') return 'This can’t be empty. Use “Reset to original” instead.';
  return null;
}

const save = db.prepare(
  `INSERT INTO content (key, value, updated_at, updated_by) VALUES (?, ?, datetime('now'), ?)
   ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
);
const logEdit = db.prepare('INSERT INTO content_history (key, value, edited_by) VALUES (?, ?, ?)');

function set(key, value, userId) {
  const clean = String(value).replace(/\r\n/g, '\n');
  save.run(key, clean, userId);
  logEdit.run(key, clean, userId);
}

function reset(key, userId) {
  db.prepare('DELETE FROM content WHERE key = ?').run(key);
  logEdit.run(key, null, userId);
}

function list() {
  const rows = new Map(
    db
      .prepare('SELECT c.key, c.value, c.updated_at, u.username FROM content c LEFT JOIN users u ON u.id = c.updated_by')
      .all()
      .map((r) => [r.key, r])
  );
  return FIELDS.map((f) => {
    const r = rows.get(f.key);
    return {
      key: f.key,
      group: f.group,
      page: f.page,
      label: f.label,
      type: f.type,
      help: f.help || '',
      max: TYPES[f.type].max,
      value: r ? r.value : f.default,
      default: f.default,
      edited: !!r,
      updated_at: r ? r.updated_at : null,
      updated_by: r ? r.username : null,
    };
  });
}

function history(key) {
  return db
    .prepare(
      `SELECT h.id, h.value, h.edited_at, u.username FROM content_history h
         LEFT JOIN users u ON u.id = h.edited_by WHERE h.key = ? ORDER BY h.id DESC LIMIT 30`
    )
    .all(key);
}

function historyEntry(id) {
  return db.prepare('SELECT key, value FROM content_history WHERE id = ?').get(id);
}

// Preview any value for a field without saving it.
function preview(key, value) {
  const f = BY_KEY.get(key);
  return f ? TYPES[f.type].render(value) : '';
}

module.exports = { FIELDS, BY_KEY, raw, html, validate, set, reset, list, history, historyEntry, preview };
