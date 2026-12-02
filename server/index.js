// Patchwork web server. Start with:  npm start
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { UPLOAD_DIR } = require('./db');
const TAGS = require('./tags');
const auth = require('./auth');
const api = require('./api');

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

app.use(express.json({ limit: '100kb' }));
app.use(auth.loadUser);

// ---- static files --------------------------------------------------------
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

// Fill {{key}} placeholders. Values are inserted as-is, so escape user data first.
const fill = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ''));

function render(res, page, { title, active = '', vars = {}, scripts = [], status = 200 }) {
  const content = fill(view(`pages/${page}.html`), vars);
  const html = fill(view('layout.html'), {
    title: esc(title ? `${title} · Patchwork` : 'Patchwork'),
    content,
    active,
    scripts: scripts.map((s) => `<script src="/js/${s}.js" defer></script>`).join('\n'),
  }).replace(new RegExp(`data-nav="${active}"`, 'g'), `data-nav="${active}" aria-current="page"`);
  res.status(status).type('html').send(html);
}

const tagCards = () =>
  TAGS.map(
    (t) => `
      <a class="tag-card" href="/tag/${t.slug}" data-search="${esc((t.name + ' ' + t.description).toLowerCase())}">
        <img src="/images/tags/${t.slug}.png" alt="" loading="lazy" width="800" height="565">
        <div class="tag-card-body">
          <h3>${esc(t.name)}</h3>
          <p>${esc(t.description)}</p>
        </div>
      </a>`
  ).join('');

app.get('/', (_req, res) => render(res, 'home', { active: 'home', vars: { tagCards: tagCards() }, scripts: ['home'] }));
app.get('/our-team', (_req, res) => render(res, 'our-team', { title: 'Our Team', active: 'team' }));
app.get('/patchy-s-story', (_req, res) => render(res, 'patchy', { title: "Patchy's Story", active: 'team' }));
app.get('/form', (_req, res) => render(res, 'feedback', { title: 'Feedback', active: 'feedback' }));
app.get('/terminology', (_req, res) => render(res, 'terminology', { title: 'Terminology', active: 'resources' }));
app.get('/neurodivergent-conditions', (_req, res) =>
  render(res, 'conditions', { title: 'Neurodivergent Conditions', active: 'resources' })
);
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
app.get('/admin', (_req, res) => render(res, 'admin', { title: 'Moderation', scripts: ['admin'] }));

app.get('/tag/:slug', (req, res, next) => {
  const tag = TAGS.find((t) => t.slug === req.params.slug);
  if (!tag) return next();
  render(res, 'tag', {
    title: tag.name,
    active: 'home',
    vars: { slug: tag.slug, name: esc(tag.name), description: esc(tag.description) },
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

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).send('Something went wrong.');
});

app.listen(PORT, HOST, () => {
  console.log(`Patchwork is running:  http://localhost:${PORT}`);
});
