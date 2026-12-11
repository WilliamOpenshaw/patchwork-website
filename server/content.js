// Editable site content.
// Every piece of text or picture that admins can change is listed in FIELDS,
// with its default (the original wording). Edits are saved in the database
// (tables `content` and `content_history`), so they survive restarts and can
// be undone. Pages use {{c:field.key}} placeholders to show a field.
const { db } = require('./db');
const TAGS = require('./tags');
const { esc, inline, rich, safeImage } = require('./markup');
const i18n = require('./i18n');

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
  rich: { max: 60000, render: (v, o = {}) => rich(v, o) },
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
  instagram: {
    max: 200,
    validate: (v) =>
      /^https:\/\/(www\.)?instagram\.com\/[\w.]+\/?$/.test(v) ? null : 'Use an Instagram profile link like https://www.instagram.com/yourname/',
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
    render: (v, o = {}) =>
      lines(v)
        .map((l) => {
          const i = l.indexOf(':');
          const term = i > 0 ? l.slice(0, i) : l;
          const def = i > 0 ? l.slice(i + 1) : '';
          return `<div${o.attr || ''}><dt>${inline(term.trim())}</dt><dd>${inline(def.trim())}</dd></div>`;
        })
        .join('\n'),
  },
  // "# Title" starts a new card; the rest is rich text.
  cards: {
    max: 100000,
    render: (v, o = {}) => {
      const cards = [];
      let cur = null;
      for (const l of String(v).replace(/\r\n/g, '\n').split('\n')) {
        const m = l.match(/^#\s+(.+)/);
        if (m) cards.push((cur = { title: m[1].trim(), body: [] }));
        else if (cur) cur.body.push(l);
      }
      return cards
        .map((c, i) => {
          const id = `${o.idPrefix || ''}card-${i + 1}`;
          return `<article class="condition card" id="${id}"${o.attr || ''}>
  <header><h2>${inline(c.title)}</h2><button type="button" class="btn-listen" data-listen="#${id} .condition-body">${LISTEN_ICON}${esc(o.listen || 'Listen')}</button></header>
  <div class="condition-body">${rich(c.body.join('\n'), o)}</div>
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
add('Whole site', '/', 'site.instagram', 'Instagram link', 'instagram', 'https://www.instagram.com/patchwork.community/',
  'Shown as “Our Instagram” in the Resources menu and at the bottom of every page.');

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

// Card pages (Community Guidelines, How To Make A Zine) share this help text.
const CARDS_HELP =
  'Start each box with a line like  # Privacy . Inside a box, use ## for sub-headings, + for check-mark items, - for bullet points, and [more] for the “Show more details” part.';

// Community Guidelines
add('Community Guidelines', '/community-guidelines', 'guidelines.title', 'Heading', 'text', 'Community Guidelines');
add('Community Guidelines', '/community-guidelines', 'guidelines.cards', 'Guidelines', 'cards', [
  '# A Respectful and Inclusive Community',
  'Patchwork is built to bring together people with different communication styles, lived experiences, identities, and neurotypes. We expect every user to contribute to an environment where people feel safe expressing themselves without fear.',
  '',
  '# Respectful Communication',
  '## Expected behavior',
  '+ Treat all users with kindness and respect',
  '+ Be open to different communication styles, especially across neurotypes',
  '+ Offer constructive feedback rather than personal criticism',
  '+ Assume good intentions and ask for clarification before making assumptions',
  '## Not allowed',
  '- Harassment, bullying, or intimidation',
  '- Hate speech, slurs, or discriminatory language',
  '- Personal attacks or targeted insults',
  '- Intentionally provoking conflict',
  '',
  '# Privacy and Personal Information',
  'Everyone has the right to control their own personal information. Please respect the privacy of others both on and off the platform.',
  '',
  '# Content Standards',
  'Patchwork welcomes creativity in many forms, including writing, artwork, photography, audio, and mixed media.',
  '## Content should',
  '+ Encourage meaningful discussion',
  '+ Be appropriate for a high school/college community',
  '+ Respect other creators and community members',
  '## Content should not include',
  '- Graphic violence or disturbing imagery',
  '- Sexually explicit material',
  '- Threats or encouragement of violence',
  '- Hate speech or discriminatory content',
  '- Spam or repeated advertisements',
  '',
  'If a post discusses sensitive topics that may not be suitable for everyone, creators should include a content warning before the content begins.',
  '',
  '# Creative Ownership',
  '## To protect your work, you may',
  '+ Add a watermark',
  '+ Include your signature',
  '+ Credit collaborators',
  '## Users may not',
  "- Claim another person's work as their own",
  '- Remove watermarks',
  "- Repost another creator's work without permission",
  '',
  '# Safety and Moderation',
  '## Reporting',
  'Every post, comment, and message includes a visible Report button so users can quickly notify moderators about inappropriate behavior or content.',
  '## Moderation',
  "Reported content will be reviewed by trained human moderators. AI may also assist in finding potentially harmful content, but moderation decisions aren't made just by automated systems.",
  '## Enforcement',
  'Depending on the severity of the violation, moderators may:',
  '- Send an educational reminder',
  '- Send a formal warning',
  '- Remove content',
  '- Temporarily suspend an account',
  '- Permanently ban accounts responsible for acts of violence',
  '',
  "Very serious violations like threats, hate speech, repeated harassment, or sharing another person's private information may lead to an immediate, permanent ban.",
  '## Appeal process',
  'If your content is removed or your account is restricted, you can submit an appeal explaining why you think the decision should be reconsidered, and it will be reviewed by another moderator, so decisions are unbiased.',
  '',
  '# Community Feedback',
  'Patchwork is designed to grow alongside its community.',
  '## Members are encouraged to',
  '+ Submit suggestions for improving the Community Guidelines',
  '+ Recommend new safety features',
  '+ Share ideas for accessibility improvements',
  '+ Report concerns that could help improve the website',
  '',
  'A Community Guidelines Suggestion Box would allow users to contribute feedback that may be considered in future updates.',
  '',
  '# Discovering Creativity',
  'Patchwork loves creativity and connection.',
  '',
  'If a creator shares their work, users can select "See More" to further explore work from that creator or similar posts. It\'s like the browsing collections section on Pinterest.',
].join('\n'), CARDS_HELP);
add('Community Guidelines', '/community-guidelines', 'guidelines.closing', 'Closing text', 'longtext',
  'By following these guidelines, every user helps Patchwork become an open and welcoming space where creativity, understanding, and meaningful bonds and connections can be made.');

// How To Make A Zine
add('How To Make A Zine', '/how-to-make-a-zine', 'zine.title', 'Heading', 'text', 'How to Create a Zine');
add('How To Make A Zine', '/how-to-make-a-zine', 'zine.intro', 'Intro text', 'longtext',
  'There are many easy ways to make zines (and other uploads) to post on Patchwork.');
add('How To Make A Zine', '/how-to-make-a-zine', 'zine.cards', 'Ways to make a zine', 'cards', [
  '# Create a zine by hand',
  '- Use paper, markers, pens, stickers, and anything else you have.',
  '- Make a small booklet.',
  '- Take photos of it and post them on Patchwork in the tag that fits best.',
  '- For ideas: look up tutorials on YouTube and browse Pinterest for inspiration.',
  '',
  '# Create a zine digitally',
  '- We have a [Zine Creator](/zine-creator) on the site, under My Patches. Add words, shapes, stickers and washi tape, then post it straight to Patchwork.',
  '- You can also use tools like Canva, Adobe Express, Procreate, or Pixlr.',
  '- You can also use Pinterest for inspiration and elements.',
  '- Save your zine as a picture, then post it on Patchwork in the tag that fits best.',
  '',
  '# Other art is welcome too',
  "- We accept other things as well, including written and artistic works made in any way you'd like.",
].join('\n'), CARDS_HELP);
add('How To Make A Zine', '/how-to-make-a-zine', 'zine.closing', 'Closing text', 'text', 'Have fun making zines!');

// Patch Gallery, sharing, and My patches
add('Patch Gallery', '/patch-gallery', 'gallery.title', 'Heading', 'text', 'Patch Gallery');
add('Patch Gallery', '/patch-gallery', 'gallery.intro', 'Intro text', 'longtext',
  'Every patch shared on Patchwork, newest first. Search for something, or pick a tag.');
add('Share a patch', '/share', 'share.title', 'Heading', 'text', 'Share your patch!');
add('Share a patch', '/share', 'share.intro', 'Intro text', 'longtext',
  'Add pictures and words, pick up to 3 tags that fit, and post it on Patchwork.');
add('Zine Creator', '/zine-creator', 'zinecreator.title', 'Heading', 'text', 'Zine Creator');
add('Zine Creator', '/zine-creator', 'zinecreator.intro', 'Intro text', 'longtext',
  'Make a digital zine with a playful scrapbook feel: add words, shapes, stickers, washi tape and your own pictures, then post it on Patchwork.');
add('My patches', '/my-patches', 'mine.title', 'Heading', 'text', 'My Patches');
add('My patches', '/my-patches', 'mine.intro', 'Intro text', 'longtext', 'Everything you have shared on Patchwork.');

// Account settings
add('Account settings', '/account', 'account.title', 'Heading', 'text', 'Account settings');
add('Account settings', '/account', 'account.intro', 'Intro text', 'longtext', 'Manage your account.');
add('Account settings', '/account', 'account.help', 'Help note at the bottom', 'longtext',
  'Forgot your password, or something not working? Ask an admin. They can make you a link to choose a new password.');

// Feedback
add('Feedback', '/form', 'feedback.intro', 'Intro text', 'longtext', 'It will mean a lot if you could complete this super quick survey about our website!');
add('Feedback', '/form', 'feedback.form_url', 'Google Form link', 'url',
  'https://docs.google.com/forms/d/e/1FAIpQLScgXznZutwOsnM3G2mWAUJtR3Z_3d3RqbXSWcMZyKUTZtfq-g/viewform',
  'Paste the form’s “Send → link” address. It is embedded on the Feedback page.');

// Chinese (Traditional, Taiwan) versions. Every field with words in it gets a
// twin named "zh:<key>" right after it in the editor. An empty Chinese field
// means "show the English" on the Chinese version of the site.
// How each type sits in a page, which decides how English and Chinese combine:
// inline text goes in a <span>, blocks in a <div>, and lists (glossary terms,
// condition cards) mark each item with its language instead.
const KIND = { text: 'inline', longtext: 'inline', rich: 'block', glossary: 'items', cards: 'items' };
for (let i = FIELDS.length - 1; i >= 0; i--) {
  const f = FIELDS[i];
  if (!KIND[f.type]) continue;
  FIELDS.splice(i + 1, 0, {
    ...f,
    key: `zh:${f.key}`,
    label: `${f.label} · 中文`,
    default: i18n.ZH_CONTENT[f.key] || '',
    lang: i18n.ZH,
    help: `Chinese (Traditional, Taiwan) version, shown when someone picks 中文 at the top of the page. Leave it empty to show the English there.${f.help ? ` ${f.help}` : ''}`,
  });
}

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

// The Chinese wording for a field, or null if there isn't any.
function zhRaw(key) {
  if (!BY_KEY.has(`zh:${key}`)) return null;
  const v = raw(`zh:${key}`);
  return v.trim() ? v : null;
}

// HTML for a field, ready to drop into a page, in the visitor's language
// ('en', 'zh' or 'both'; see server/i18n.js).
function html(key, lang = 'en') {
  const f = BY_KEY.get(key);
  if (!f) return '';
  const T = TYPES[f.type];
  // Words that belong to the page around the field (Listen buttons).
  const opts = { listen: i18n.ta('Listen', lang) };
  const en = T.render(raw(key), opts);
  if (lang === 'en' || !KIND[f.type]) return en;
  const zh = zhRaw(key);
  const zhOpts = { ...opts, more: i18n.UI['Show more details'] };
  if (KIND[f.type] === 'items') {
    if (lang === 'zh') return zh ? T.render(zh, zhOpts) : T.render(raw(key), { ...opts, attr: ' lang="en"' });
    return zh ? `${en}\n${T.render(zh, { ...zhOpts, attr: ` lang="${i18n.ZH}"`, idPrefix: 'zh-' })}` : en;
  }
  return i18n.combine(lang, en, zh ? T.render(zh, zhOpts) : null, KIND[f.type] === 'block');
}

// A field as plain text in the visitor's language (page titles, menus).
const text = (key, lang = 'en') => i18n.plain(lang, raw(key), zhRaw(key));

function validate(key, value) {
  const f = BY_KEY.get(key);
  if (!f) return 'Unknown field.';
  const t = TYPES[f.type];
  if (typeof value !== 'string') return 'Missing value.';
  if (value.length > t.max) return `That’s too long (limit ${t.max.toLocaleString()} characters).`;
  if (t.validate && value !== '') return t.validate(value);
  if ((f.type === 'image' || f.type === 'url' || f.type === 'instagram') && value === '') return 'This can’t be empty. Use “Reset to original” instead.';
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
      lang: f.lang || null,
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

module.exports = { FIELDS, BY_KEY, raw, html, text, validate, set, reset, list, history, historyEntry, preview };
