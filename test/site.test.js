// End-to-end checks: starts a throwaway copy of the site (empty database in a
// temp folder) and checks the pages, the forum, and the safety rules.
// Run with:  npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'patchwork-test-'));
const PORT = 3100 + Math.floor(Math.random() * 800);
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = fs.readFileSync(path.join(ROOT, 'public', 'images', 'tags', 'artwork.png'));
let server;

before(async () => {
  server = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.on('exit', (code) => reject(new Error(`server exited early (code ${code})`)));
    server.stdout.on('data', (d) => d.toString().includes('running') && resolve());
  });
});

after(async () => {
  if (server && server.exitCode === null) {
    server.removeAllListeners('exit');
    const stopped = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await stopped;
  }
  // Windows can hold the database file for a moment after the server stops.
  fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// ---- helpers ---------------------------------------------------------------
async function call(method, url, { cookie, body, form, noHeader } = {}) {
  const headers = {};
  if (!noHeader) headers['X-Requested-With'] = 'patchwork';
  if (cookie) headers.Cookie = cookie;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + url, { method, headers, body: payload, redirect: 'manual' });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json, headers: res.headers };
}
const get = (url, opts) => call('GET', url, opts);

async function signup(username) {
  const res = await call('POST', '/api/signup', { body: { username, password: 'correct-horse-9' } });
  assert.equal(res.status, 200, res.text);
  return res.headers.get('set-cookie').split(';')[0];
}

function makeAdmin(username) {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'make-admin.js'), username], {
    env: { ...process.env, DATA_DIR },
  });
}

function imageForm(field, fields = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append(field, new Blob([PNG], { type: 'image/png' }), 'picture.png');
  return form;
}

let admin, member;

// ---- pages -----------------------------------------------------------------
test('every page loads', async () => {
  for (const url of ['/', '/our-team', '/patchy-s-story', '/form', '/terminology', '/neurodivergent-conditions',
    '/tag/artwork', '/login', '/signup', '/admin', '/admin/content']) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.match(res.text, /<title>/, url);
  }
  assert.equal((await get('/no-such-page')).status, 404);
});

test('pages show the original content', async () => {
  const home = (await get('/')).text;
  assert.equal(home.match(/class="tag-card"/g).length, 12, 'tag cards');
  assert.equal((await get('/our-team')).text.match(/<li><span class="avatar/g).length, 9, 'team members');
  assert.equal((await get('/terminology')).text.match(/<dt>/g).length, 10, 'glossary terms');
  assert.equal((await get('/neurodivergent-conditions')).text.match(/class="condition card"/g).length, 8, 'conditions');
  assert.equal((await get('/patchy-s-story')).text.match(/<figure>/g).length, 5, 'story pictures');
  assert.doesNotMatch(home, /\{\{/, 'no unfilled placeholders');
});

test('security headers are set', async () => {
  const res = await get('/');
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('old Softr links redirect', async () => {
  const res = await get('/lived-experience');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/tag/lived-experiences');
});

// ---- accounts and forum ----------------------------------------------------
test('sign up and post with a picture', async () => {
  member = await signup('testmember');
  admin = await signup('testadmin');
  makeAdmin('testadmin');

  const me = await get('/api/me', { cookie: member });
  assert.equal(me.json.user.username, 'testmember');

  const post = await call('POST', '/api/tags/artwork/posts', {
    cookie: member,
    form: imageForm('images', { title: 'My drawing', body: 'Hello <script>x</script>' }),
  });
  assert.equal(post.status, 200, post.text);

  const read = await get(`/api/posts/${post.json.id}`);
  assert.equal(read.json.post.title, 'My drawing');
  assert.equal(read.json.post.images.length, 1);
  assert.equal((await get(read.json.post.images[0])).status, 200, 'uploaded picture is served');

  const list = await get('/api/tags/artwork/posts');
  assert.equal(list.json.posts.length, 1);
});

test('requests without the site header are refused (CSRF protection)', async () => {
  const res = await call('POST', '/api/tags/artwork/posts', { cookie: member, body: { title: 'x', body: 'y' }, noHeader: true });
  assert.equal(res.status, 403);
});

test('logged-out visitors cannot post', async () => {
  const res = await call('POST', '/api/tags/artwork/posts', { body: { title: 'x', body: 'y' } });
  assert.equal(res.status, 401);
});

test('files that are not real pictures are rejected', async () => {
  const form = new FormData();
  form.append('title', 'Sneaky');
  form.append('images', new Blob(['<html>not a picture</html>'], { type: 'image/png' }), 'fake.png');
  const res = await call('POST', '/api/tags/artwork/posts', { cookie: member, form });
  assert.equal(res.status, 400);
});

// ---- admin -----------------------------------------------------------------
test('only admins can use moderation and the content editor', async () => {
  assert.equal((await get('/api/admin/users', { cookie: member })).status, 403);
  assert.equal((await get('/api/admin/content', { cookie: member })).status, 403);
  assert.equal((await get('/api/admin/users', { cookie: admin })).status, 200);
  const fields = (await get('/api/admin/content', { cookie: admin })).json.fields;
  assert.ok(fields.length > 50);
});

test('content edits show on the site, are escaped, and can be undone', async () => {
  const key = '/api/admin/content/home.banner_title';
  const put = await call('PUT', key, { cookie: admin, body: { value: 'Hi <script>alert(1)</script>' } });
  assert.equal(put.status, 200, put.text);
  const home = (await get('/')).text;
  assert.match(home, /Hi &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(home, /<script>alert/);

  const reset = await call('DELETE', key, { cookie: admin });
  assert.equal(reset.json.value, 'Hello!');
  const history = await get(`${key}/history`, { cookie: admin });
  assert.equal(history.json.history.length, 2);
});

test('announcement bar formats text and drops unsafe links', async () => {
  const key = '/api/admin/content/site.announcement';
  await call('PUT', key, { cookie: admin, body: { value: '**Meetup** [info](https://example.com) [bad](javascript:alert(1))' } });
  const page = (await get('/our-team')).text;
  assert.match(page, /class="announcement"/);
  assert.match(page, /<strong>Meetup<\/strong>/);
  assert.doesNotMatch(page, /href="javascript:/);
  await call('PUT', key, { cookie: admin, body: { value: '' } });
  assert.doesNotMatch((await get('/our-team')).text, /class="announcement"/);
});

test('content editor rejects bad values', async () => {
  const bad = [
    ['home.hero_image', 'https://evil.example/x.png'],
    ['feedback.form_url', 'https://evil.example/form'],
    ['home.banner_title', 'x'.repeat(1000)],
  ];
  for (const [key, value] of bad) {
    const res = await call('PUT', `/api/admin/content/${key}`, { cookie: admin, body: { value } });
    assert.equal(res.status, 400, key);
  }
  assert.equal((await call('PUT', '/api/admin/content/no.such.key', { cookie: admin, body: { value: 'x' } })).status, 400);
});

test('admins can upload pictures for the content editor', async () => {
  const res = await call('POST', '/api/admin/content-image', { cookie: admin, form: imageForm('image') });
  assert.equal(res.status, 200, res.text);
  assert.match(res.json.url, /^\/uploads\/[0-9a-f]+\.png$/);
  const put = await call('PUT', '/api/admin/content/home.hero_image', { cookie: admin, body: { value: res.json.url } });
  assert.equal(put.status, 200);
});

test('menu folds up when the account links make the header too wide (2x text)', async () => {
  // Runs public/js/site.js against a tiny fake page. The header only overflows
  // once the Log in / Sign up links are added, which happens after the script
  // has asked the server who is logged in.
  const vm = require('node:vm');
  const node = (extra) => ({
    children: [],
    classList: { set: new Set(), add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => 'false', addEventListener() {},
    querySelector: () => node(), querySelectorAll: () => [],
    append(...kids) { this.children.push(...kids); },
    ...extra,
  });
  const rootClasses = new Set();
  const account = node();
  const header = node({ clientWidth: 900 });
  Object.defineProperty(header, 'scrollWidth', { get: () => (account.children.length ? 1200 : 900) });
  const byId = { 'site-nav': node(), 'account-area': account, 'pref-weight': node(), 'pref-font': node() };
  const bySelector = { '.menu-toggle': node(), '.header-inner': header, '.nav-dropdown': node() };
  const document = {
    documentElement: {
      classList: {
        remove: (c) => rootClasses.delete(c),
        toggle: (c, on) => (on ? rootClasses.add(c) : rootClasses.delete(c)),
      },
    },
    querySelector: (s) => bySelector[s] || null,
    querySelectorAll: () => [],
    getElementById: (id) => byId[id] || null,
    createElement: () => node(),
    createTextNode: (t) => t,
    addEventListener() {},
  };
  const context = vm.createContext({
    document, innerWidth: 1024, addEventListener() {},
    location: { pathname: '/tag/artwork', search: '' }, URLSearchParams,
    PatchworkPrefs: { get: () => ({ size: 2 }), set() {} },
    fetch: async () => ({ ok: true, json: async () => ({ user: null }) }),
  });
  context.window = context; // site.js sets window.pw and then uses the global pw
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'js', 'site.js'), 'utf8'), context);

  assert.equal(rootClasses.has('nav-collapsed'), false, 'header fits before the account links arrive');
  await context.pw.ready;
  await new Promise((r) => setImmediate(r));
  assert.equal(account.children.length, 2, 'Log in and Sign up links were added');
  assert.equal(rootClasses.has('nav-collapsed'), true, 'menu folded into the Menu button');
});
