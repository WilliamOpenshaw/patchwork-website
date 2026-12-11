// Patchwork web server. Start with:  npm start
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { UPLOAD_DIR } = require('./db');
const { MAX_FILE_MB } = require('./uploads');
const TAGS = require('./tags');
const auth = require('./auth');
const api = require('./api');
const content = require('./content');
const activity = require('./activity');
const guide = require('./guide');
const { inline } = require('./markup');
const i18n = require('./i18n');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, '..');
const VIEWS = path.join(ROOT, 'views');
const DEV = process.env.NODE_ENV !== 'production';

const app = express();
app.disable('x-powered-by');
// Trust the proxy/tunnel running on this computer (e.g. Cloudflare Tunnel),
// so we see visitors' real IPs and know when they're on https.
app.set('trust proxy', 'loopback');

// Security headers on every response.
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self'",
      "script-src 'self'",
      "font-src 'self'",
      'frame-src https://docs.google.com',
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  });
  next();
});

app.use(express.json({ limit: '400kb' }));
app.use(auth.loadUser);

// ---- static files --------------------------------------------------------
// Browsers keep scripts and styles for an hour. So that visitors get the new
// ones straight after an update, pages ask for /js/site.js?v=<fingerprint>,
// where the fingerprint changes whenever any script or style changes.
const ASSET_VERSION = (() => {
  const hash = require('node:crypto').createHash('sha256');
  for (const dir of ['js', 'css']) {
    const full = path.join(ROOT, 'public', dir);
    for (const f of fs.readdirSync(full).sort()) hash.update(f).update(fs.readFileSync(path.join(full, f)));
  }
  return hash.digest('hex').slice(0, 10);
})();
const versionAssets = (html) => html.replace(/(src|href)="(\/(?:js|css)\/[^"?#]+)"/g, `$1="$2?v=${ASSET_VERSION}"`);
app.use(express.static(path.join(ROOT, 'public'), { maxAge: DEV ? 0 : '1h' }));
for (const font of ['dm-sans', 'lexend', 'atkinson-hyperlegible-next', 'opendyslexic']) {
  app.use(`/fonts/${font}`, express.static(path.join(ROOT, 'node_modules', '@fontsource', font), { maxAge: '7d' }));
}
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    maxAge: '30d',
    immutable: true,
    setHeaders: (res) => res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"),
  })
);

app.use('/api', api);

// ---- HTML pages ----------------------------------------------------------
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const cache = new Map();
function view(name) {
  if (DEV || !cache.has(name)) cache.set(name, fs.readFileSync(path.join(VIEWS, name), 'utf8'));
  return cache.get(name);
}

// Fill placeholders in one pass (so inserted text is never re-scanned):
//   {{name}}       a value from `vars` (inserted as-is, so escape user data first)
//   {{c:some.key}} editable site content (see server/content.js)
//   {{t:Words}}    fixed words, translated (see server/i18n.js)
//   {{ta:Words}}   the same as plain text, for attributes and <option>s
const fill = (tpl, vars, lang = 'en') =>
  tpl.replace(/\{\{(c:[\w.-]+|ta?:[^{}]+?|\w+)\}\}/g, (_, k) => {
    if (k.startsWith('c:')) return content.html(k.slice(2), lang);
    if (k.startsWith('t:')) return i18n.t(k.slice(2), lang);
    if (k.startsWith('ta:')) return esc(i18n.ta(k.slice(3), lang));
    return vars[k] ?? '';
  });

function announcement(lang) {
  const text = content.raw('site.announcement').trim();
  if (!text) return '';
  const zh = content.raw('zh:site.announcement').trim();
  return `  <div class="announcement" role="status"><p>${i18n.combine(lang, inline(text), zh ? inline(zh) : null)}</p></div>`;
}

// Pages counted in the visit statistics. Admin pages aren't counted, and every
// missing page is counted together, so the table doesn't fill up with junk
// addresses that robots try.
function countVisit(req, status) {
  if (req.method !== 'GET' || req.path.startsWith('/admin')) return;
  if (status === 200) activity.visit(req, req.path);
  else if (status === 404) activity.visit(req, '(page not found)');
}

// `title` and `vars` can be functions of the visitor's language.
function render(res, page, { title, active = '', vars = {}, scripts = [], status = 200 }) {
  countVisit(res.req, status);
  const lang = i18n.langOf(res.req);
  if (typeof title === 'function') title = title(lang);
  if (typeof vars === 'function') vars = vars(lang);
  const body = fill(view(`pages/${page}.html`), vars, lang);
  const html = fill(view('layout.html'), {
    title: esc(title ? `${title} · Patchwork` : 'Patchwork'),
    lang,
    htmlLang: i18n.htmlLang(lang),
    content: body,
    active,
    announcement: announcement(lang),
    scripts: scripts.map((s) => `<script src="/js/${s}.js" defer></script>`).join('\n'),
  }, lang).replace(new RegExp(`data-nav="${active}"`, 'g'), `data-nav="${active}" aria-current="page"`);
  res.status(status).type('html').send(versionAssets(html));
}

// Tag name/description/picture, with any admin edits applied. `name` and
// `description` are plain text in the visitor's language; `nameHtml` and
// `descriptionHtml` are ready for the page (both languages marked up).
const tagInfo = (t, lang = 'en') => {
  const k = (f) => `tag.${t.slug}.${f}`;
  return {
    slug: t.slug,
    name: content.text(k('name'), lang),
    description: content.text(k('description'), lang),
    nameHtml: content.html(k('name'), lang),
    descriptionHtml: content.html(k('description'), lang),
    // Searching finds a tag by its English or Chinese words, whichever is shown.
    search: [k('name'), k('description')].map((f) => content.text(f, 'both')).join(' '),
    image: content.raw(k('image')),
  };
};

const tagCards = (lang) =>
  TAGS.map((t) => tagInfo(t, lang))
    .map(
      (t) => `
      <a class="tag-card" href="/tag/${t.slug}" data-search="${esc(t.search.toLowerCase())}">
        <img src="${esc(t.image)}" alt="" loading="lazy" width="800" height="565">
        <div class="tag-card-body">
          <h3>${t.nameHtml}</h3>
          <p>${t.descriptionHtml}</p>
        </div>
      </a>`
    )
    .join('');

// The tag boxes on the posting form. `checked` is the tag to tick to start with.
const tagChoices = (checked, lang = 'en') =>
  TAGS.map((t) => tagInfo(t, lang))
    .map(
      (t) => `
        <label class="tag-choice"><input type="checkbox" name="tags" value="${t.slug}"${t.slug === checked ? ' checked' : ''}> <span>${t.nameHtml}</span></label>`
    )
    .join('');

const tagOptions = (lang) => TAGS.map((t) => tagInfo(t, lang)).map((t) => `<option value="${t.slug}">${esc(t.name)}</option>`).join('');

// The posting form, used on tag pages and on /share.
const composer = ({ heading, checked = null, lang = 'en' }) => `
  <div class="card composer" id="composer">
    <p class="composer-guest" hidden>Want to share a patch? <a href="/login" data-next>Log in</a> or <a href="/signup" data-next>sign up</a>.</p>
    <form id="post-form" hidden>
      <h2>${esc(heading)}</h2>
      <label for="post-title">Title</label>
      <input id="post-title" name="title" maxlength="150" required>
      <label for="post-subtitle">Subtitle <span class="muted">(optional)</span></label>
      <input id="post-subtitle" name="subtitle" maxlength="200">
      <label for="post-made">Date made <span class="muted">(optional · when you made it, if that was before today)</span></label>
      <input id="post-made" name="made_on" type="date" min="1900-01-01">
      <label for="post-body">Your words <span class="muted">(optional if you add images)</span></label>
      <textarea id="post-body" name="body" rows="5" maxlength="10000"></textarea>
      <fieldset class="tag-choices">
        <legend>Tags <span class="muted">(pick 1 to 3)</span></legend>${tagChoices(checked, lang)}
      </fieldset>
      <label for="post-images">Images <span class="muted">(up to 4 · JPG, PNG, GIF or WebP)</span></label>
      <input id="post-images" name="images" type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple>
      <div class="previews" id="post-previews"></div>
      <label for="post-file">Audio or PDF file <span class="muted">(optional · 1 file up to ${MAX_FILE_MB} MB · MP3, M4A, WAV, OGG, FLAC or PDF)</span></label>
      <input id="post-file" name="file" type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/ogg,audio/flac,.mp3,.m4a,.wav,.ogg,.flac,application/pdf,.pdf" aria-describedby="post-file-tip">
      <p class="muted small" id="post-file-tip">Sharing a recording? If you can, add a transcript or a short summary in “Your words”, so people who can’t listen can still enjoy it.</p>
      <p class="form-error" role="alert"></p>
      <button class="btn-primary" type="submit">Post</button>
    </form>
  </div>`;

// A content field as a page title, in the visitor's language.
const ct = (key) => (lang) => content.text(key, lang);

// Google Forms pages only embed properly with ?embedded=true.
function formEmbed() {
  const u = new URL(content.raw('feedback.form_url'));
  u.searchParams.set('embedded', 'true');
  return esc(u.toString());
}

app.get('/', (_req, res) => render(res, 'home', { active: 'home', vars: (lang) => ({ tagCards: tagCards(lang) }), scripts: ['home'] }));
app.get('/our-team', (_req, res) => render(res, 'our-team', { title: (lang) => i18n.ta('Our Team', lang), active: 'team' }));
app.get('/patchy-s-story', (_req, res) => render(res, 'patchy', { title: ct('patchy.title'), active: 'team' }));
app.get('/form', (_req, res) => render(res, 'feedback', { title: (lang) => i18n.ta('Feedback', lang), active: 'feedback', vars: { formEmbed: formEmbed() } }));
app.get('/terminology', (_req, res) => render(res, 'terminology', { title: ct('terms.title'), active: 'resources' }));
app.get('/neurodivergent-conditions', (_req, res) =>
  render(res, 'conditions', { title: ct('conditions.title'), active: 'resources' })
);
app.get('/community-guidelines', (_req, res) =>
  render(res, 'guidelines', { title: ct('guidelines.title'), active: 'resources' })
);
app.get('/communityguidelines', (_req, res) => res.redirect(301, '/community-guidelines')); // old Softr address
app.get('/how-to-make-a-zine', (_req, res) => render(res, 'how-to-zine', { title: ct('zine.title'), active: 'resources' }));
app.get('/patch-gallery', (_req, res) =>
  render(res, 'gallery', { title: ct('gallery.title'), active: 'gallery', vars: (lang) => ({ tagOptions: tagOptions(lang) }), scripts: ['forum'] })
);
app.get('/share', (_req, res) =>
  render(res, 'share', { title: ct('share.title'), active: 'patches', vars: (lang) => ({ composer: composer({ heading: 'Your patch', lang }) }), scripts: ['forum'] })
);
app.get('/account', (_req, res) =>
  render(res, 'account', { title: ct('account.title'), active: 'patches', scripts: ['account-settings'] })
);
app.get('/my-patches', (_req, res) => render(res, 'my-patches', { title: ct('mine.title'), active: 'patches', scripts: ['forum'] }));
// Zine Creator: the drafts list, and one draft open in the editor.
const zineCreator = (draftId) => (_req, res) =>
  render(res, 'zine-creator', {
    title: ct('zinecreator.title'),
    active: 'patches',
    vars: (lang) => ({ draftId, tagChoices: tagChoices(null, lang) }),
    scripts: ['zine'],
  });
app.get('/zine-creator', zineCreator(''));
app.get('/zine-creator/:id', (req, res, next) => (/^\d{1,9}$/.test(req.params.id) ? zineCreator(req.params.id)(req, res) : next()));
app.get('/zine-cuilder', (_req, res) => res.redirect(301, '/zine-creator')); // old Softr address
// Old Softr addresses for these pages.
app.get('/creatingzine', (_req, res) => res.redirect(301, '/share'));
app.get('/your-projects', (_req, res) => res.redirect(301, '/my-patches'));
app.get('/admin/content', (_req, res) => render(res, 'admin-content', { title: 'Edit site content', scripts: ['content-editor'] }));
// Log in / sign up. The pages' script normally sends these through the API,
// but the forms also work as plain HTML POSTs (no JavaScript needed), so a
// password never ends up in the address bar.
const safeNext = (n) => (typeof n === 'string' && /^\/(?![\/\\])/.test(n) && !/^\/(login|signup)\b/.test(n) ? n : '/');

function authPage(page, title) {
  return (req, res, extra = {}) =>
    render(res, page, {
      title,
      scripts: ['account'],
      status: extra.status,
      vars: {
        next: esc(safeNext(req.body?.next ?? req.query.next)),
        username: esc(req.body?.username ?? ''),
        error: esc(extra.error ?? ''),
      },
    });
}
const loginPage = authPage('login', 'Log in');
const signupPage = authPage('signup', 'Sign up');

function formPost(action, limiter, page) {
  return [
    express.urlencoded({ extended: false, limit: '10kb' }),
    limiter,
    (req, res) => {
      if (req.rateLimited) {
        return page(req, res, { status: 429, error: 'Slow down a little! Please try again in a few minutes.' });
      }
      const fail = action(req, res);
      if (fail) return page(req, res, fail);
      res.redirect(303, safeNext(req.body.next));
    },
  ];
}

app.get('/login', (req, res) => loginPage(req, res));
app.get('/signup', (req, res) => signupPage(req, res));
app.post('/login', ...formPost(api.forms.login, api.forms.loginLimit, loginPage));
app.post('/signup', ...formPost(api.forms.signup, api.forms.signupLimit, signupPage));
// Password reset links (made by an admin, or in Terminal with `npm run reset-password`).
// The page is never cached, and doesn't pass its address on to other sites.
function resetPage(req, res, extra = {}) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const token = String(req.body?.token ?? req.query.token ?? '');
  const reset = auth.findReset(token);
  if (!reset) return render(res, 'reset-expired', { title: 'Reset link', status: extra.status === 429 ? 429 : 410 });
  render(res, 'reset-password', {
    title: 'Choose a new password',
    status: extra.status,
    vars: { token: esc(token), username: esc(reset.username), error: esc(extra.error ?? '') },
  });
}
app.get('/reset-password', (req, res) => resetPage(req, res));
app.post('/reset-password', express.urlencoded({ extended: false, limit: '10kb' }), api.forms.resetLimit, (req, res) => {
  if (req.rateLimited) return resetPage(req, res, { status: 429, error: 'Slow down a little! Please try again in a few minutes.' });
  const reset = auth.findReset(String(req.body.token ?? ''));
  if (!reset) return resetPage(req, res);
  const password = String(req.body.password || '');
  if (password.length < 8) return resetPage(req, res, { status: 400, error: 'Passwords need at least 8 characters.' });
  if (password !== String(req.body.password2 || '')) {
    return resetPage(req, res, { status: 400, error: "The two passwords don't match. Please type them again." });
  }
  auth.setPassword(reset.id, password);
  const from = reset.made_by_name ? `from @${reset.made_by_name}` : 'made in Terminal';
  activity.record('account', 'reset.done', `@${reset.username} chose a new password with a reset link ${from}.`, { user: reset });
  if (reset.banned) return res.redirect(303, '/login');
  auth.createSession(res, req, reset.id);
  res.redirect(303, '/');
});
app.get('/admin', (_req, res) => render(res, 'admin', { title: 'Moderation', scripts: ['admin'] }));
// The admin guide (docs/admin-guide.md). Rendered on the server, so it's
// checked here rather than by a page script.
app.get('/admin/guide', (req, res) => {
  if (!auth.isAdmin(req.user)) {
    return render(res, 'admin-guide', {
      title: 'Admin guide',
      status: 403,
      vars: { guide: '<h1>Admin guide</h1><p class="muted">Only admins can see this page. Please log in with an admin account.</p>' },
    });
  }
  render(res, 'admin-guide', { title: 'Admin guide', vars: { guide: guide.html({ fresh: DEV }) } });
});
app.get('/admin/activity', (_req, res) => render(res, 'admin-activity', { title: 'Activity log', scripts: ['activity'] }));
app.get('/admin/update', (_req, res) => render(res, 'admin-update', { title: 'Update the site', scripts: ['admin-update'] }));

app.get('/tag/:slug', (req, res, next) => {
  const found = TAGS.find((t) => t.slug === req.params.slug);
  if (!found) return next();
  const tag = tagInfo(found, i18n.langOf(req));
  render(res, 'tag', {
    title: tag.name,
    active: 'home',
    vars: (lang) => ({
      slug: tag.slug,
      name: tag.nameHtml,
      description: tag.descriptionHtml,
      image: esc(tag.image),
      // The form's heading stays English, like the rest of the form.
      composer: composer({ heading: `Share a patch in ${content.raw(`tag.${tag.slug}.name`)}`, checked: tag.slug, lang }),
    }),
    scripts: ['forum'],
  });
});

app.get('/post/:id', (req, res) =>
  render(res, 'post', { title: 'Post', active: 'home', vars: { id: Number(req.params.id) || 0 }, scripts: ['forum'] })
);

// Old Softr URLs -> new ones.
for (const t of TAGS) {
  for (const old of t.legacy) if (old !== `/tag/${t.slug}`) app.get(old, (_req, res) => res.redirect(301, `/tag/${t.slug}`));
}

app.use((_req, res) => render(res, 'not-found', { title: 'Not found', status: 404 }));

app.use((err, req, res, _next) => {
  console.error(err);
  activity.record('site', 'error', `Error on ${req.method} ${activity.short(req.path, 60)}: ${activity.short(err.message, 150)}`, { level: 'warning' });
  res.status(500).send('Something went wrong.');
});

app.listen(PORT, HOST, () => {
  activity.started({ port: PORT });
  console.log(`Patchwork is running:  http://localhost:${PORT}`);
});
