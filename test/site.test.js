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
// A throwaway git project with its own pretend "GitHub" (a bare repo in a temp
// folder), so the site-update checks never touch this project's real code.
const UPDATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'patchwork-update-'));
const UPDATE_REPO = path.join(UPDATE_DIR, 'site');
const gitIn = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=Patchwork Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const PNG = fs.readFileSync(path.join(ROOT, 'public', 'images', 'tags', 'artwork.png'));
let server;

before(async () => {
  gitIn(UPDATE_DIR, 'init', '--quiet', '--bare', '--initial-branch=main', 'origin.git');
  gitIn(UPDATE_DIR, 'clone', '--quiet', 'origin.git', 'site');
  // Keep line endings as written (Windows git may turn \n into \r\n).
  gitIn(UPDATE_REPO, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(UPDATE_REPO, 'readme.txt'), 'version 1\n');
  gitIn(UPDATE_REPO, 'switch', '--quiet', '-c', 'main');
  gitIn(UPDATE_REPO, 'add', 'readme.txt');
  gitIn(UPDATE_REPO, 'commit', '--quiet', '-m', 'First version');
  gitIn(UPDATE_REPO, 'push', '--quiet', '-u', 'origin', 'main');

  server = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR,
      NODE_ENV: 'production',
      BACKUP_DIR: path.join(DATA_DIR, 'backups'),
      PATCHWORK_UPDATE_REPO: UPDATE_REPO,
      PATCHWORK_AUTOSTART: '',
      XPC_SERVICE_NAME: '', // as if not started by the Mac LaunchAgent, even when the update runs these tests
    },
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
  fs.rmSync(UPDATE_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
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

let admin, member, superUser;

// ---- pages -----------------------------------------------------------------
test('every page loads', async () => {
  for (const url of ['/', '/our-team', '/patchy-s-story', '/form', '/terminology', '/neurodivergent-conditions',
    '/community-guidelines', '/how-to-make-a-zine', '/tag/artwork', '/login', '/signup', '/admin', '/admin/content', '/admin/activity', '/admin/update']) {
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
  const guidelines = (await get('/community-guidelines')).text;
  assert.equal(guidelines.match(/class="condition card"/g).length, 8, 'guideline sections');
  assert.equal(guidelines.match(/class="btn-listen"/g).length, 8, 'a Listen button per guideline section');
  assert.equal((await get('/how-to-make-a-zine')).text.match(/class="condition card"/g).length, 3, 'zine how-to sections');
  for (const url of ['/community-guidelines', '/how-to-make-a-zine']) {
    assert.doesNotMatch((await get(url)).text, /\{\{/, `no unfilled placeholders on ${url}`);
  }
  assert.match(home, /<a href="https:\/\/www\.instagram\.com\/patchwork\.community\/" rel="noopener">Our Instagram<\/a>/, 'Instagram link');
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
  const guidelines = await get('/communityguidelines');
  assert.equal(guidelines.status, 301);
  assert.equal(guidelines.headers.get('location'), '/community-guidelines');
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

test('posts can be in up to 3 tags, with a subtitle', async () => {
  const form = (fields, tags) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    for (const t of tags) f.append('tags', t);
    return f;
  };
  const post = (tags, fields = {}) =>
    call('POST', '/api/posts', { cookie: member, form: form({ title: 'Rainy day poem', body: 'Words', ...fields }, tags) });

  assert.equal((await post([])).status, 400, 'no tags');
  assert.equal((await post(['writing', 'audio', 'advocacy', 'artwork'])).status, 400, 'too many tags');
  assert.equal((await post(['writing', 'not-a-tag'])).status, 400, 'unknown tag');

  const made = await post(['writing', 'audio'], { subtitle: 'A short <b>one</b>' });
  assert.equal(made.status, 200, made.text);
  const read = (await get(`/api/posts/${made.json.id}`)).json.post;
  assert.equal(read.subtitle, 'A short <b>one</b>', 'stored as typed; the page shows it with textContent');
  assert.deepEqual(read.tags.map((t) => t.slug), ['writing', 'audio']);
  for (const tag of ['writing', 'audio']) {
    assert.ok((await get(`/api/tags/${tag}/posts`)).json.posts.some((p) => p.id === made.json.id), `listed in ${tag}`);
  }
  assert.ok(!(await get('/api/tags/advocacy/posts')).json.posts.some((p) => p.id === made.json.id));

  // The older tag-page address still works, and its tag is always included.
  const old = await call('POST', '/api/tags/artwork/posts', { cookie: member, form: form({ title: 'Collage', body: 'x' }, ['writing']) });
  assert.deepEqual((await get(`/api/posts/${old.json.id}`)).json.post.tags.map((t) => t.slug), ['artwork', 'writing']);

  const summaries = (await get('/api/admin/activity', { cookie: admin })).json.events.map((e) => e.summary).join('\n');
  assert.match(summaries, /posted “Rainy day poem” in Writing and Audio/);
});

test('Patch Gallery search, tag filter and My patches', async () => {
  const other = admin; // has no posts yet (another sign-up here would hit the sign-up limit)
  const f = new FormData();
  f.append('title', 'Sensory toolkit');
  f.append('subtitle', 'Things that help 100%');
  f.append('body', 'Headphones');
  f.append('tags', 'sensory-and-accessibility');
  // "Date made": a real day, not in the future. (Leap day 2024 is real.)
  for (const bad of ['2023-02-30', '3000-01-01', '1850-06-01', 'yesterday']) {
    f.set('made_on', bad);
    assert.equal((await call('POST', '/api/posts', { cookie: other, form: f })).status, 400, `Date made ${bad}`);
  }
  f.set('made_on', '2024-02-29');
  const mine = await call('POST', '/api/posts', { cookie: other, form: f });
  assert.equal(mine.status, 200, mine.text);
  assert.equal((await get(`/api/posts/${mine.json.id}`)).json.post.made_on, '2024-02-29');
  assert.equal((await get('/api/posts?q=toolkit')).json.posts[0].made_on, '2024-02-29', 'lists include it too');

  const ids = async (url, opts) => (await get(url, opts)).json.posts.map((p) => p.id);
  assert.ok((await ids('/api/posts')).includes(mine.json.id), 'gallery shows every post');
  assert.deepEqual(await ids('/api/posts?q=toolkit'), [mine.json.id], 'search by title');
  assert.deepEqual(await ids('/api/posts?q=help%20100%25'), [mine.json.id], 'search by subtitle, % is plain text');
  assert.deepEqual(await ids('/api/posts?q=%25'), [mine.json.id], 'a lone % does not match everything');
  assert.deepEqual(await ids('/api/posts?q=toolkit&tag=writing'), [], 'tag filter');
  assert.equal((await get('/api/posts?tag=nope')).status, 404);

  assert.equal((await get('/api/posts?mine=1')).status, 401, 'My patches needs a log in');
  assert.deepEqual(await ids('/api/posts?mine=1', { cookie: other }), [mine.json.id], 'only your own posts');

  for (const url of ['/patch-gallery', '/share', '/my-patches']) {
    const page = await get(url);
    assert.equal(page.status, 200, url);
    assert.doesNotMatch(page.text, /\{\{/, `no unfilled placeholders on ${url}`);
  }
  assert.equal((await get('/share')).text.match(/name="tags"/g).length, 12, 'a box for every tag');
  assert.match((await get('/share')).text, /<label for="post-made">Date made/, 'Date made box has a label');
  assert.match((await get('/tag/audio')).text, /value="audio" checked/, 'tag page ticks its own tag');
  for (const [from, to] of [['/creatingzine', '/share'], ['/your-projects', '/my-patches']]) {
    const res = await get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), to);
  }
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

test('posts can have an audio recording or a PDF', async () => {
  // Just the first bytes of each kind of file: enough for the content check.
  const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200, 1)]);
  const PDF = Buffer.from('%PDF-1.7\n% test document\n');
  const send = (name, bytes, extra = {}) => {
    const f = new FormData();
    f.append('title', extra.title || 'Recording');
    f.append('tags', 'audio');
    f.append('file', new Blob([bytes]), name);
    if (extra.image) f.append('images', new Blob([PNG], { type: 'image/png' }), 'cover.png');
    return call('POST', '/api/posts', { cookie: extra.cookie || member, form: f });
  };
  // Members can post 10 times every 10 minutes, so most of these use the admin account.

  const song = await send('My song\t <b>.mp3', MP3, { image: true });
  assert.equal(song.status, 200, song.text);
  const read = (await get(`/api/posts/${song.json.id}`)).json.post;
  assert.equal(read.files.length, 1);
  assert.equal(read.files[0].kind, 'audio');
  assert.equal(read.files[0].label, 'My song <b>.mp3', 'control characters removed; the page shows it with textContent');
  assert.match(read.files[0].url, /^\/uploads\/[a-f0-9]{32}\.mp3$/);
  assert.equal(read.images.length, 1, 'pictures and a file together');
  const served = await get(read.files[0].url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'audio/mpeg');
  assert.ok((await get('/api/tags/audio/posts')).json.posts.find((p) => p.id === song.json.id).files.length, 'lists show files too');

  const doc = await send('Zine.pdf', PDF, { title: 'My zine', cookie: admin });
  assert.equal(doc.status, 200, doc.text);
  const pdf = (await get(`/api/posts/${doc.json.id}`)).json.post.files[0];
  assert.equal(pdf.kind, 'pdf');
  assert.equal((await get(pdf.url)).headers.get('content-type'), 'application/pdf');

  // Only real audio and PDFs, and only one file.
  assert.equal((await send('song.mp3', Buffer.from('<html><script>alert(1)</script></html>'), { cookie: admin })).status, 400, 'a web page named .mp3');
  assert.equal((await send('cover.png', PNG, { cookie: admin })).status, 400, 'pictures go in the images box');
  const two = new FormData();
  two.append('title', 'Two files');
  two.append('tags', 'audio');
  two.append('file', new Blob([MP3]), 'a.mp3');
  two.append('file', new Blob([PDF]), 'b.pdf');
  assert.equal((await call('POST', '/api/posts', { cookie: admin, form: two })).status, 400, 'only one file');

  // Deleting the post deletes its file.
  assert.equal((await call('DELETE', `/api/posts/${song.json.id}`, { cookie: member })).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await get(read.files[0].url)).status, 404);
});

test('Zine Creator drafts are private, checked, and tidied up', async () => {
  for (const url of ['/zine-creator', '/zine-creator/1']) assert.equal((await get(url)).status, 200, url);
  const old = await get('/zine-cuilder');
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('location'), '/zine-creator');
  assert.equal((await get('/api/zines')).status, 401, 'needs a log in');

  // The sticker library: every picture is really there.
  const lib = (await get('/api/zines/library', { cookie: member })).json;
  const srcs = lib.groups.flatMap((g) => g.items.map((i) => i.src));
  assert.equal(srcs.length, 48);
  for (const src of srcs) assert.equal((await get(src)).status, 200, src);

  const made = await call('POST', '/api/zines', { cookie: member, body: { title: 'My first zine' } });
  assert.equal(made.status, 200, made.text);
  const url = `/api/zines/${made.json.id}`;
  assert.equal((await get(url, { cookie: member })).json.data.pages.length, 1, 'starts with one empty page');

  // A picture uploaded into this draft can be used in it.
  const up = await call('POST', `${url}/images`, { cookie: member, form: imageForm('image') });
  assert.equal(up.status, 200, up.text);

  const data = {
    pages: [
      {
        background: 'red; background-image: url(x)',
        elements: [
          { id: 't1', type: 'text', text: '<script>alert(1)</script>', size: 99999, font: 'Comic Sans', x: 'NaN', textColor: 'blue' },
          { id: 's1', type: 'shape', kind: 'heart', color: '#ABCDEF', w: 120, h: 120 },
          { id: 'i1', type: 'image', src: srcs[0], alt: 'A flower', crop: [10, 0, 80, '5'] },
          { id: 'i2', type: 'image', src: up.json.url, crop: [0, 0, 0, 0] },
          { id: 'bad1', type: 'image', src: 'javascript:alert(1)' },
          { id: 'bad2', type: 'image', src: 'https://evil.example/x.png' },
          { id: 'bad3', type: 'iframe', src: '/' },
        ],
      },
    ],
  };
  const saved = await call('PUT', url, { cookie: member, body: { title: 'Renamed', data } });
  assert.equal(saved.status, 200, saved.text);
  const back = (await get(url, { cookie: member })).json;
  assert.equal(back.title, 'Renamed');
  const [page] = back.data.pages;
  assert.equal(page.background, '#fff9f5', 'only plain colours');
  assert.deepEqual(page.elements.map((e) => e.id), ['t1', 's1', 'i1', 'i2'], 'unknown things and outside pictures are dropped');
  const t = page.elements[0];
  assert.equal(t.text, '<script>alert(1)</script>', 'kept as plain text; the editor shows it with textContent');
  assert.equal(t.size, 200);
  assert.equal(t.font, 'dm-sans');
  assert.equal(t.x, 100);
  assert.equal(t.textColor, '#2d502a');
  assert.equal(page.elements[1].color, '#abcdef');
  assert.deepEqual(page.elements[2].crop, [10, 0, 45, 5], 'crop is at most 45% a side');
  assert.equal(page.elements[3].crop, undefined, 'no crop stored when nothing is trimmed');

  // Too many pages.
  const big = { pages: Array.from({ length: 13 }, () => ({ elements: [] })) };
  assert.equal((await call('PUT', url, { cookie: member, body: { title: 'x', data: big } })).status, 400);

  // Someone else can't see, change, use or delete it, or use its pictures.
  assert.equal((await get(url, { cookie: admin })).status, 404);
  assert.equal((await call('PUT', url, { cookie: admin, body: { title: 'x', data } })).status, 404);
  assert.equal((await call('DELETE', url, { cookie: admin })).status, 404);
  assert.equal((await call('POST', `${url}/images`, { cookie: admin, form: imageForm('image') })).status, 404);
  const theirs = await call('POST', '/api/zines', { cookie: admin, body: { title: 'Admin zine' } });
  await call('PUT', `/api/zines/${theirs.json.id}`, { cookie: admin, body: { title: 'x', data: { pages: [{ elements: [{ type: 'image', src: up.json.url }] }] } } });
  assert.equal((await get(`/api/zines/${theirs.json.id}`, { cookie: admin })).json.data.pages[0].elements.length, 0, "another draft's upload is refused");
  assert.deepEqual((await get('/api/zines', { cookie: admin })).json.drafts.map((d) => d.title), ['x']);

  // Saving needs the site header, like every change.
  assert.equal((await call('PUT', url, { cookie: member, body: { title: 'x', data }, noHeader: true })).status, 403);

  // Deleting the draft deletes its uploaded pictures.
  assert.equal((await call('DELETE', url, { cookie: member })).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await get(up.json.url)).status, 404);
  assert.equal((await get(url, { cookie: member })).status, 404);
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

// ---- languages ---------------------------------------------------------------
const zhPage = (url) => get(url, { cookie: 'pw-lang=zh' }).then((r) => r.text);
const bothPage = (url) => get(url, { cookie: 'pw-lang=both' }).then((r) => r.text);

test('pages are English unless another language is picked', async () => {
  for (const cookie of [undefined, 'pw-lang=fr', 'pw-lang=zh%22%3E']) {
    const home = (await get('/', { cookie })).text;
    assert.match(home, /<html lang="en" data-lang="en">/, String(cookie));
    assert.match(home, /<h1 class="banner-title">Hello!<\/h1>/);
    assert.doesNotMatch(home, /class="tr"/);
  }
  // The language picker is on every page, labelled in both languages.
  assert.match((await get('/our-team')).text, /<label class="a11y-label" for="pref-lang">Language · 語言<\/label>/);
});

test('中文: the site in Traditional Chinese, with English where there is no translation yet', async () => {
  const home = await zhPage('/');
  assert.match(home, /<html lang="zh-Hant-TW" data-lang="zh">/);
  assert.match(home, /<h1 class="banner-title">你好！<\/h1>/);
  assert.match(home, /<h2>我們的標籤<\/h2>/);
  assert.match(home, /<h3>藝術作品<\/h3>/);
  assert.match(home, /data-nav="home" aria-current="page">[\s\S]*?<\/svg>首頁<\/a>/, 'menu');
  assert.match(home, /<option value="normal">一般<\/option>/, 'preferences bar');
  assert.match(home, /<p>不同的布塊，一起美麗。<\/p>/, 'footer tagline');
  // Searching tags works in either language.
  assert.match(home, /data-search="artwork [^"]*藝術作品/);
  assert.match(await zhPage('/neurodivergent-conditions'), /<title>神經多樣狀況 · Patchwork<\/title>/);
  assert.match(await zhPage('/tag/artwork'), /<h1>藝術作品<\/h1>/);
  // Not translated yet: shown in English, marked as English for screen readers.
  const team = await zhPage('/our-team');
  assert.match(team, /<span lang="en">Meet our team!<\/span>/);
  assert.match(await zhPage('/neurodivergent-conditions'), /<article class="condition card" id="card-1" lang="en">/);
  for (const url of ['/', '/our-team', '/terminology', '/neurodivergent-conditions', '/patchy-s-story', '/tag/artwork', '/share']) {
    assert.doesNotMatch(await zhPage(url), /\{\{/, `no unfilled placeholders on ${url}`);
  }
});

test('English + 中文: Chinese shown under the English', async () => {
  const home = await bothPage('/');
  assert.match(home, /<html lang="en" data-lang="both">/);
  assert.match(home, /<h1 class="banner-title">Hello!<span lang="zh-Hant-TW" class="tr">你好！<\/span><\/h1>/);
  assert.match(home, /<\/svg>Home<span lang="zh-Hant-TW" class="tr">首頁<\/span><\/a>/);
  assert.match(home, /<div id="mission" class="mission"><p>Patchwork is[^<]*<\/p><div lang="zh-Hant-TW" class="tr"><p>Patchwork 是一個/);
  assert.match(home, /<option value="bold">Bold · 粗體<\/option>/);
  assert.match(await bothPage('/neurodivergent-conditions'), /<title>Neurodivergent Conditions · 神經多樣狀況 · Patchwork<\/title>/);
  // No Chinese yet: just the English, once.
  assert.equal((await bothPage('/our-team')).match(/Meet our team!/g).length, 1);
  assert.doesNotMatch(await bothPage('/our-team'), /<h1>[^<]*<span/);
});

test('admins can write and change the Chinese in the content editor', async () => {
  const fields = (await get('/api/admin/content', { cookie: admin })).json.fields;
  const i = fields.findIndex((f) => f.key === 'team.title');
  assert.equal(fields[i + 1].key, 'zh:team.title', 'the Chinese box comes right after the English one');
  assert.equal(fields[i + 1].lang, 'zh-Hant-TW');
  assert.equal(fields.find((f) => f.key === 'zh:home.banner_title').default, '你好！');
  assert.ok(!fields.some((f) => f.key === 'zh:home.banner_image' || f.key === 'zh:team.members'), 'pictures and names have no Chinese box');

  const key = '/api/admin/content/zh%3Ateam.title';
  assert.equal((await call('PUT', key, { cookie: admin, body: { value: '認識<b>我們</b>的團隊！' } })).status, 200);
  assert.match(await zhPage('/our-team'), /<h1[^>]*>認識&lt;b&gt;我們&lt;\/b&gt;的團隊！<\/h1>/);
  assert.match(await bothPage('/our-team'), /Meet our team!<span lang="zh-Hant-TW" class="tr">認識&lt;b&gt;我們/);
  // Empty means "show the English".
  await call('PUT', key, { cookie: admin, body: { value: '' } });
  assert.match(await zhPage('/our-team'), /<span lang="en">Meet our team!<\/span>/);
  await call('DELETE', key, { cookie: admin });
  assert.equal((await call('PUT', key, { cookie: member, body: { value: 'x' } })).status, 403);
});

test('every fixed word in the pages has a Chinese version', () => {
  const { UI } = require('../server/i18n');
  const views = [path.join(ROOT, 'views', 'layout.html'), ...fs.readdirSync(path.join(ROOT, 'views', 'pages')).map((f) => path.join(ROOT, 'views', 'pages', f))];
  const used = new Set();
  for (const file of views) for (const m of fs.readFileSync(file, 'utf8').matchAll(/\{\{ta?:([^{}]+?)\}\}/g)) used.add(m[1]);
  assert.ok(used.size > 20);
  for (const word of used) assert.ok(UI[word], `server/i18n.js has Chinese for “${word}”`);
});

test('pages ask for scripts and styles with a version mark, so visitors get new ones after an update', async () => {
  const home = (await get('/')).text;
  const marks = [...home.matchAll(/(?:src|href)="\/(?:js|css)\/[\w.-]+\?v=(\w+)"/g)].map((m) => m[1]);
  assert.ok(marks.length >= 3, 'style.css, prefs.js and site.js');
  assert.equal(new Set(marks).size, 1, 'one version mark for the whole site');
  assert.doesNotMatch(home, /(?:src|href)="\/(?:js|css)\/[\w.-]+"/, 'no script or style without the mark');
  assert.match((await get('/our-team')).text, new RegExp(`src="/js/site\\.js\\?v=${marks[0]}"`));
  const css = await get(`/css/style.css?v=${marks[0]}`);
  assert.equal(css.status, 200);
  assert.match(css.text, /--tone-line/);
});

test('phones at 2x: preferences, buttons, tag choices and the formatting help fit the screen', async () => {
  const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
  // Preferences bar: columns sized in text units (one column at 1.5x and 2x), one column for OpenDyslexic.
  assert.match(css, /\.a11y-inner \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 9rem\), 1fr\)\)/);
  assert.match(css, /html\[data-font='dyslexic'\] \.a11y-inner \{ grid-template-columns: 1fr; \}/);
  // Short font names, so they fit a phone at 2x.
  const home = (await get('/')).text;
  assert.match(home, /<option value="standard">Standard<\/option>/);
  assert.match(home, /<option value="atkinson">Atkinson<\/option>/);
  assert.match(await bothPage('/'), /<option value="standard">Standard · 標準字體<\/option>/);
  // English + 中文 inside buttons: Chinese on its own line, never squeezed beside the English.
  assert.match(css, /\.btn-pink > \.tr, \.btn-primary > \.tr, \.btn-secondary > \.tr \{ flex-basis: 100%;/);
  assert.match(await bothPage('/'), /<a class="btn-pink" href="\/terminology">Our Terminology<span lang="zh-Hant-TW" class="tr">我們的用語說明<\/span><\/a>/);
  // Tag choices: the name (both languages) is one piece of text beside the checkbox.
  assert.match(await bothPage('/share'), /<input type="checkbox" name="tags" value="artwork"> <span>Artwork<span lang="zh-Hant-TW" class="tr">藝術作品<\/span><\/span><\/label>/);
  // Formatting help stacks on phones.
  assert.match(css, /\.format-help tr, \.format-help td \{ display: block; \}/);
});

test('the menu bar folds up instead of squashing the logo', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
  assert.match(css, /^\.brand, \.site-nav > a, \.nav-dropdown, \.account \{ flex-shrink: 0; \}$/m);
  assert.match(css, /^\.nav-collapsed \.brand \{ flex-shrink: 1; min-width: 0; \}$/m);
});

test('Neurodivergent Conditions keeps the original site’s colors', async () => {
  assert.match((await get('/neurodivergent-conditions')).text, /<section class="page page-narrow conditions-page">/);
  const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
  for (let n = 2; n <= 8; n++) assert.match(css, new RegExp(`\\.conditions-page \\.condition:nth-of-type\\(8n \\+ ${n}\\) \\{ --tone-line`));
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
    ['site.instagram', 'https://evil.example/patchwork.neuro/'],
    ['site.instagram', 'javascript:alert(1)'],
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
      dataset: { lang: 'en' },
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

// ---- activity log ------------------------------------------------------------
const actions = async (query = '') =>
  (await get(`/api/admin/activity${query}`, { cookie: admin })).json.events.map((e) => e.action);

test('only admins can see the activity log', async () => {
  for (const url of ['/api/admin/activity', '/api/admin/status']) {
    assert.equal((await get(url)).status, 403, url);
    assert.equal((await get(url, { cookie: member })).status, 403, url);
    assert.equal((await get(url, { cookie: admin })).status, 200, url);
  }
});

test('activity log records accounts, posts, moderation and admin changes', async () => {
  const logged = await actions();
  assert.ok(logged.includes('start'), 'site start');
  assert.ok(logged.includes('signup'), 'sign-up');
  assert.ok(logged.includes('post.create'), 'new post');
  assert.ok(logged.includes('admin.add'), 'made admin in Terminal');
  assert.ok(logged.includes('content.edit'), 'content edit');

  // A wrong password is logged without what was typed; five in a row adds a warning.
  for (let i = 0; i < 5; i++) {
    await call('POST', '/api/login', { body: { username: 'testmember', password: `wrong-guess-${i}` } });
  }
  await call('POST', '/api/login', { body: { username: 'nobody-here', password: 'x' } });
  const { events } = (await get('/api/admin/activity?category=account', { cookie: admin })).json;
  assert.ok(events.some((e) => e.action === 'login.many-failed' && e.level === 'warning'));
  assert.ok(events.some((e) => e.summary === "Someone tried to log in with a username that doesn't exist."));
  assert.ok(!JSON.stringify(events).includes('wrong-guess'), 'typed passwords are never stored');
  assert.ok(!JSON.stringify(events).includes('nobody-here'), 'unknown usernames are not stored');

  // Moderation: an admin removing a member's post, and suspending them.
  const post = await call('POST', '/api/tags/writing/posts', {
    cookie: member,
    form: imageForm('images', { title: 'To be removed', body: 'text' }),
  });
  await call('DELETE', `/api/posts/${post.json.id}`, { cookie: admin });
  const victim = await signup('suspendme');
  const id = (await get('/api/me', { cookie: victim })).json.user.id;
  await call('POST', `/api/admin/users/${id}/ban`, { cookie: admin, body: { banned: true } });
  const mod = (await get('/api/admin/activity?category=moderation', { cookie: admin })).json.events;
  assert.ok(mod.some((e) => e.action === 'post.remove' && e.summary.includes("@testmember's post")));
  assert.ok(mod.some((e) => e.action === 'suspend' && e.summary.includes('@suspendme')));
  assert.ok(mod.every((e) => e.category === 'moderation'), 'category filter');

  const warnings = (await get('/api/admin/activity?warnings=1', { cookie: admin })).json.events;
  assert.ok(warnings.length && warnings.every((e) => e.level === 'warning'), 'warnings filter');
});

test('activity log text is escaped on the page', async () => {
  // Summaries are shown with textContent in public/js/activity.js, never innerHTML.
  const js = fs.readFileSync(path.join(ROOT, 'public', 'js', 'activity.js'), 'utf8');
  assert.doesNotMatch(js, /innerHTML/);
  assert.match(js, /el\('p', \{ text: e\.summary \}\)/);
});

test('visits are counted per day, without storing IP addresses', async () => {
  await get('/our-team');
  await fetch(BASE + '/our-team', { headers: { 'User-Agent': 'Googlebot/2.1' } });
  await get('/no-such-page-at-all');
  const { visits } = (await get('/api/admin/status', { cookie: admin })).json;
  const today = visits.days[visits.days.length - 1];
  assert.ok(today.views >= 3, 'page views');
  assert.ok(today.visitors >= 1, 'visitors');
  assert.ok(today.bots >= 1, 'robots counted separately');
  const pages = visits.topPages.map((p) => p.page);
  assert.ok(pages.includes('/our-team'));
  assert.ok(pages.includes('(page not found)'), 'missing pages are grouped');
  assert.ok(!pages.some((p) => p.startsWith('/admin')), 'admin pages are not counted');

  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(path.join(DATA_DIR, 'patchwork.db'), { readOnly: true });
  const dump = JSON.stringify([
    copy.prepare('SELECT * FROM visits_daily').all(),
    copy.prepare('SELECT * FROM visitors_daily').all(),
    copy.prepare('SELECT * FROM activity').all(),
  ]);
  copy.close();
  assert.doesNotMatch(dump, /127\.0\.0\.1|::1|::ffff/, 'no IP addresses');
});

test('starts, clean stops and sudden stops are recorded', async () => {
  // Run a second copy of the site on the same database and stop it two ways.
  const port = PORT + 1;
  const start = () =>
    new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR, NODE_ENV: 'production' },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      p.on('exit', (code) => reject(new Error(`exited early (${code})`)));
      p.stdout.on('data', (d) => d.toString().includes('running') && resolve(p));
    });
  const stop = (p, signal) =>
    new Promise((resolve) => {
      p.removeAllListeners('exit');
      p.once('exit', resolve);
      p.kill(signal);
    });

  await stop(await start(), 'SIGTERM'); // like launchctl stopping it
  await stop(await start(), 'SIGKILL'); // like a power cut
  await stop(await start(), 'SIGTERM'); // the next start notices the sudden stop

  const { runs } = (await get('/api/admin/status', { cookie: admin })).json;
  const how = runs.map((r) => r.how_stopped);
  const logged = await actions('?category=site');
  assert.ok(how.includes('unexpected'));
  assert.ok(logged.includes('unexpected-stop'));
  // Windows has no "please stop" signal (kill always ends a program at once),
  // so there every stop looks sudden. On a Mac or Linux it's recorded cleanly.
  if (process.platform !== 'win32') {
    assert.ok(how.includes('stopped'));
    assert.ok(logged.includes('stop'));
  }
});

test('backups are recorded and `npm run log` shows the log in Terminal', async () => {
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patchwork-backup-'));
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'backup.js')], {
      env: { ...process.env, DATA_DIR, BACKUP_DIR: backupDir },
    });
  } finally {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
  const { status } = (await get('/api/admin/status', { cookie: admin })).json;
  assert.match(status.lastBackup.summary, /^Backup saved/);
  assert.ok(status.uptime && 'day' in status.uptime);

  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'log.js')], {
    env: { ...process.env, DATA_DIR },
  }).toString();
  assert.match(out, /Patchwork status/);
  assert.match(out, /Backup saved/);
  assert.match(out, /@testmember/);
  const warnOnly = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'log.js'), '--warnings'], {
    env: { ...process.env, DATA_DIR },
  }).toString();
  assert.match(warnOnly, /Recent warnings/);
  assert.doesNotMatch(warnOnly, /logged in\./);
});

// ---- password reset links ----------------------------------------------------
const userId = async (username) =>
  (await get('/api/admin/users', { cookie: admin })).json.users.find((u) => u.username === username).id;
const resetForm = (token, password, password2 = password) => new URLSearchParams({ token, password, password2 });
const tokenOf = (p) => new URL(p, BASE).searchParams.get('token');

test('the log in page says what to do if you forget your password', async () => {
  assert.match((await get('/login')).text, /Ask an admin/);
});

test('admins can make password reset links, which work once', async () => {
  const oldCookie = await signup('forgetful');
  const id = await userId('forgetful');

  // Only admins, and only with the site header.
  assert.equal((await call('POST', `/api/admin/users/${id}/reset-link`)).status, 403);
  assert.equal((await call('POST', `/api/admin/users/${id}/reset-link`, { cookie: member })).status, 403);
  assert.equal((await call('POST', `/api/admin/users/${id}/reset-link`, { cookie: admin, noHeader: true })).status, 403);
  assert.equal((await call('POST', '/api/admin/users/999999/reset-link', { cookie: admin })).status, 404);

  // Making a new link cancels the old one.
  const first = (await call('POST', `/api/admin/users/${id}/reset-link`, { cookie: admin })).json.path;
  const made = await call('POST', `/api/admin/users/${id}/reset-link`, { cookie: admin });
  assert.equal(made.status, 200);
  assert.match(made.json.path, /^\/reset-password\?token=[\w-]{40,}$/);
  assert.equal((await get(first)).status, 410);
  const token = tokenOf(made.json.path);

  const page = await get(made.json.path);
  assert.equal(page.status, 200);
  assert.match(page.text, /@forgetful/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await get('/reset-password?token=made-up-token-that-does-not-exist')).status, 410);

  // Mistakes are explained, and don't use up the link.
  const short = await call('POST', '/reset-password', { form: resetForm(token, 'short') });
  assert.equal(short.status, 400);
  assert.match(short.text, /at least 8/);
  const mismatch = await call('POST', '/reset-password', { form: resetForm(token, 'new-password-1', 'new-password-2') });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.text, /don&#39;t match/);

  // It works: logged in with the new password, logged out everywhere else.
  const done = await call('POST', '/reset-password', { form: resetForm(token, 'brand-new-pass-7') });
  assert.equal(done.status, 303);
  assert.equal(done.headers.get('location'), '/');
  const newCookie = done.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/me', { cookie: newCookie })).json.user.username, 'forgetful');
  assert.equal((await get('/api/me', { cookie: oldCookie })).json.user, null);
  assert.equal((await call('POST', '/api/login', { body: { username: 'forgetful', password: 'correct-horse-9' } })).status, 401);
  assert.equal((await call('POST', '/api/login', { body: { username: 'forgetful', password: 'brand-new-pass-7' } })).status, 200);

  // Only once.
  assert.equal((await get(made.json.path)).status, 410);
  assert.equal((await call('POST', '/reset-password', { form: resetForm(token, 'another-pass-8') })).status, 410);

  // Logged, without the link's secret or the password.
  const events = (await get('/api/admin/activity', { cookie: admin })).json.events;
  const log = JSON.stringify(events);
  assert.ok(events.some((e) => e.action === 'reset.link' && /@testadmin made a password reset link for @forgetful/.test(e.summary)));
  assert.ok(events.some((e) => e.action === 'reset.done' && /@forgetful chose a new password .* from @testadmin/.test(e.summary)));
  assert.ok(!log.includes(token) && !log.includes('brand-new-pass-7'));
});

test('`npm run reset-password` lists accounts and makes a reset link in Terminal', async () => {
  const run = (...args) =>
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'reset-password.js'), ...args], {
      env: { ...process.env, DATA_DIR, PORT: String(PORT) },
    }).toString();
  const list = run();
  assert.match(list, /testadmin\s+joined \d{4}-\d\d-\d\d\s+\(admin\)/);
  assert.match(list, /testmember/);
  assert.throws(() => run('nobody-by-this-name'), (e) => e.status === 1 && /No account called/.test(e.stdout));

  const out = run('testmember');
  const link = out.match(/http:\/\/localhost:\d+(\/reset-password\?token=[\w-]+)/);
  assert.ok(link, out);
  const done = await call('POST', '/reset-password', { form: resetForm(tokenOf(link[1]), 'terminal-pass-9') });
  assert.equal(done.status, 303);
  member = done.headers.get('set-cookie').split(';')[0]; // the old one was logged out
  assert.ok((await actions()).includes('reset.done'));
  assert.match(JSON.stringify((await get('/api/admin/activity', { cookie: admin })).json.events), /made in Terminal/);
});

test('super users can change roles on the website, admins cannot', async () => {
  const bossCookie = (superUser = await signup('testsuper'));
  // (Sign-ups are rate limited, so reuse the account from the reset link test.)
  const login = await call('POST', '/api/login', { body: { username: 'forgetful', password: 'brand-new-pass-7' } });
  const helperCookie = login.headers.get('set-cookie').split(';')[0];
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'make-admin.js'), 'testsuper', '--super'], { env: { ...process.env, DATA_DIR } });
  const boss = await userId('testsuper');
  const helper = await userId('forgetful');
  const role = (cookie, id, r, opts = {}) => call('POST', `/api/admin/users/${id}/role`, { cookie, body: { role: r }, ...opts });

  // Super users get the admin tools too.
  assert.equal((await get('/api/me', { cookie: bossCookie })).json.user.role, 'super');
  assert.equal((await get('/api/admin/users', { cookie: bossCookie })).status, 200);
  assert.equal((await get('/admin/guide', { cookie: bossCookie })).status, 200);

  // Only super users, only with the site header, only real roles, never their own.
  assert.equal((await role(member, helper, 'admin')).status, 403);
  assert.equal((await role(admin, helper, 'admin')).status, 403);
  assert.equal((await role(bossCookie, helper, 'admin', { noHeader: true })).status, 403);
  assert.equal((await role(bossCookie, helper, 'owner')).status, 400);
  assert.equal((await role(bossCookie, boss, 'member')).status, 400);
  assert.equal((await role(bossCookie, 999999, 'admin')).status, 404);

  // Make an admin, then a super user, then a member again.
  assert.equal((await role(bossCookie, helper, 'admin')).status, 200);
  assert.equal((await get('/api/admin/users', { cookie: helperCookie })).status, 200);
  assert.equal((await role(helperCookie, boss, 'member')).status, 403);
  assert.equal((await role(bossCookie, helper, 'super')).status, 200);
  assert.equal((await get('/api/me', { cookie: helperCookie })).json.user.role, 'super');
  assert.equal((await role(bossCookie, helper, 'member')).status, 200);
  assert.equal((await get('/api/admin/users', { cookie: helperCookie })).status, 403);

  // Admins can't suspend a super user or make them a reset link (that would hand over their powers).
  assert.equal((await call('POST', `/api/admin/users/${boss}/ban`, { cookie: admin, body: { banned: true } })).status, 403);
  assert.equal((await call('POST', `/api/admin/users/${boss}/reset-link`, { cookie: admin })).status, 403);
  assert.equal((await get('/api/me', { cookie: bossCookie })).json.user.username, 'testsuper');

  const summaries = (await get('/api/admin/activity', { cookie: admin })).json.events.map((e) => e.summary).join('\n');
  assert.match(summaries, /@testsuper was made a super user \(in Terminal\)/);
  assert.match(summaries, /@testsuper made @forgetful an admin \(was a member\)/);
  assert.match(summaries, /@testsuper made @forgetful a member \(was a super user\)/);
});

// ---- admin guide (docs/admin-guide.md) -----------------------------------------
const guide = require('../server/guide');
const GUIDE_MD = fs.readFileSync(guide.FILE, 'utf8');

test('the admin guide is on the site, for admins only', async () => {
  assert.equal((await get('/admin/guide')).status, 403);
  assert.equal((await get('/admin/guide', { cookie: member })).status, 403);
  const page = await get('/admin/guide', { cookie: admin });
  assert.equal(page.status, 200);
  assert.match(page.text, /<h1>Patchwork admin guide<\/h1>/);
  assert.match(page.text, /On this page/);
  assert.match(page.text, /<h2 id="faq">FAQ<\/h2>/);
  assert.match((await get('/admin')).text, /href="\/admin\/guide"/);
});

test('the admin guide escapes text, and its links and commands still exist', async () => {
  const html = guide.render('## A <b>title</b>\n\nHi <script>x</script> `<i>` [bad](javascript:alert(1)) [ok](#a-btitleb)');
  assert.doesNotMatch(html, /<script>|<b>|<i>|href="javascript/);
  assert.match(html, /<a href="#a-btitleb">ok<\/a>/);

  // Links to sections within the guide point at real headings.
  const ids = new Set([...GUIDE_MD.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => guide.slug(m[1])));
  for (const [, id] of GUIDE_MD.matchAll(/\]\(#([\w-]+)\)/g)) assert.ok(ids.has(id), `#${id} matches a heading`);

  // Every `npm run …` it mentions is a real command.
  const scripts = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
  for (const [, name] of GUIDE_MD.matchAll(/`npm run ([\w-]+)/g)) assert.ok(scripts[name], `npm run ${name}`);

  // Every site address it mentions works (for an admin), and files it names exist.
  for (const [, url] of GUIDE_MD.matchAll(/`(\/[\w/-]*)`/g)) {
    assert.equal((await get(url, { cookie: admin })).status, 200, url);
  }
  for (const [, file] of GUIDE_MD.matchAll(/`([\w/-]+\.md)`/g)) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
});

test('`npm run import-softr` brings old posts over under @legacy-posts', async () => {
  // Made-up posts in the shape of a Softr export (never real members' posts).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'patchwork-import-'));
  const files = path.join(dir, 'files');
  fs.mkdirSync(files);
  fs.writeFileSync(path.join(files, 'cover.png'), PNG);
  fs.writeFileSync(path.join(files, 'zine.pdf'), '%PDF-1.7\n% test document\n');
  fs.writeFileSync(path.join(files, 'notes.txt'), 'not a picture');
  const csv = path.join(dir, 'posts.csv');
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [
    ['Username/Name', 'Email', 'Project Name', 'Subtitle', 'Description', 'Date', 'Tags', 'Upload file', 'Record ID'],
    ['Test Person A', 'person.a@example.com', 'Imported test zine', 'A "quoted" subtitle', 'First line\nSecond line, with a comma', '03/15/2025', 'Artwork, Lived Experience', 'cover.png, zine.pdf, notes.txt', 'rec1'],
    ['b@example.com', 'b@example.com', 'Imported second test', '', 'Words', '2024-11-02', 'Writing', '', 'rec2'],
    ['Test Person C', '', 'No tag test', '', 'x', '02/30/2025', '', '', 'rec3'],
    ['Test Person D', '', '', '', 'no title', '', 'Audio', '', 'rec4'],
  ];
  fs.writeFileSync(csv, '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n'));
  const run = (...args) =>
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'import-softr.js'), csv, ...args], { env: { ...process.env, DATA_DIR } }).toString();
  const legacy = async () => (await get('/api/admin/users', { cookie: admin })).json.users.find((u) => u.username === 'legacy-posts');

  const preview = run('--files', files);
  assert.match(preview, /Who made it\s+"Username\/Name"/);
  assert.match(preview, /Email \(never saved\)\s+"Email"/);
  assert.match(preview, /4 rows: 2 to bring over, 0 already brought over, 2 skipped/);
  assert.match(preview, /line 4: .*no tag.*couldn.t read the date "02\/30\/2025"/);
  assert.match(preview, /only a preview/);
  assert.equal(await legacy(), undefined, 'the preview changes nothing');

  const out = run('--files', files, '--tag', 'questions-and-advice', '--import');
  assert.match(out, /Done: 3 posts brought over, under @legacy-posts/, out);
  assert.match(out, /notes\.txt \(not a picture, recording or PDF\)/);

  const posts = (await get('/api/posts?q=Imported', {})).json.posts;
  const first = posts.find((p) => p.title === 'Imported test zine');
  assert.equal(first.username, 'legacy-posts');
  assert.equal(first.subtitle, 'A "quoted" subtitle');
  assert.equal(first.created_at, '2025-03-15 12:00:00', 'keeps its original date');
  assert.deepEqual(first.tags.map((t) => t.slug), ['artwork', 'lived-experiences']);
  assert.equal(first.images.length, 1);
  assert.equal(first.files[0].kind, 'pdf');
  const full = (await get(`/api/posts/${first.id}`)).json.post;
  assert.equal(full.body, 'Originally shared by Test Person A on the old Patchwork site.\n\nFirst line\nSecond line, with a comma');
  const second = posts.find((p) => p.title === 'Imported second test');
  assert.match((await get(`/api/posts/${second.id}`)).json.post.body, /^Originally shared by a Patchwork member /, 'an email address is never shown as the name');
  assert.ok(posts.indexOf(first) < posts.indexOf(second), 'newest first by original date');
  const after = (await get(`/api/posts?before=${first.id}`)).json.posts.map((p) => p.id);
  assert.ok(after.includes(second.id) && !after.includes(first.id), '"Load more" carries on from an imported post by date');
  assert.ok((await get('/api/tags/questions-and-advice/posts')).json.posts.some((p) => p.title === 'No tag test'), '--tag for posts with none');
  const all = JSON.stringify((await get('/api/posts')).json);
  assert.ok(!all.includes('example.com'), 'emails are not saved');
  assert.ok((await get('/api/posts')).json.posts.findIndex((p) => p.title === 'Imported test zine') > 0, 'older than posts shared on the new site');

  // Running it again adds nothing.
  assert.match(run('--files', files, '--tag', 'questions-and-advice', '--import'), /0 to bring over, 3 already brought over/);

  // Nobody can log in as, sign up as, rename to, or reset @legacy-posts.
  const acct = await legacy();
  assert.equal((await call('POST', '/api/login', { body: { username: 'legacy-posts', password: 'locked' } })).status, 401);
  assert.equal((await call('POST', '/api/account/username', { cookie: admin, body: { username: 'Legacy-Posts' } })).status, 409);
  assert.equal((await call('POST', `/api/admin/users/${acct.id}/reset-link`, { cookie: admin })).status, 403);
  assert.throws(
    () => execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'reset-password.js'), 'legacy-posts'], { env: { ...process.env, DATA_DIR } }),
    (e) => e.status === 1 && /Nobody can log in/.test(e.stdout)
  );
  const log = JSON.stringify((await get('/api/admin/activity?category=admin', { cookie: admin })).json.events);
  assert.match(log, /3 posts from the old Softr site were brought over in Terminal/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// Last, because it changes the member account's password and name.
test('members can change their username and password on the Account settings page', async () => {
  const page = await get('/account');
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /\{\{/, 'no unfilled placeholders');
  assert.match(page.text, /src="\/js\/account-settings\.js\?v=/);
  assert.match((await get('/login')).text, /src="\/js\/account\.js\?v=/, 'log in page keeps its own script');
  assert.equal((await get('/js/account.js')).text.includes('auth-form'), true, 'log in script is still the log in script');
  assert.equal((await get('/api/account')).status, 401, 'needs a log in');

  const acct = (await get('/api/account', { cookie: member })).json;
  assert.equal(acct.username, 'testmember');
  assert.equal(acct.role, 'Member');
  assert.equal(typeof acct.posts, 'number');

  const rename = (username, cookie = member) => call('POST', '/api/account/username', { cookie, body: { username } });
  assert.equal((await rename('no spaces <b>')).status, 400, 'same rules as signing up');
  assert.equal((await rename('TESTADMIN')).status, 409, 'taken, whatever the capitals');
  assert.equal((await call('POST', '/api/account/username', { cookie: member, body: { username: 'x' }, noHeader: true })).status, 403);
  const renamed = await rename('Tested.Member');
  assert.equal(renamed.status, 200, renamed.text);
  assert.equal((await get('/api/me', { cookie: member })).json.user.username, 'Tested.Member');
  assert.ok((await get('/api/posts?mine=1', { cookie: member })).json.posts.every((p) => p.username === 'Tested.Member'), 'posts move with the account');

  // (The `npm run reset-password` test set this account's password to terminal-pass-9.)
  const change = (body, cookie = member) => call('POST', '/api/account/password', { cookie, body });
  assert.equal((await change({ current: 'wrong-one-123', password: 'new-pass-word-1', password2: 'new-pass-word-1' })).status, 400, 'needs the current password');
  assert.equal((await change({ current: 'terminal-pass-9', password: 'short', password2: 'short' })).status, 400, 'at least 8 characters');
  assert.equal((await change({ current: 'terminal-pass-9', password: 'new-pass-word-1', password2: 'new-pass-word-2' })).status, 400, 'must match');
  const done = await change({ current: 'terminal-pass-9', password: 'new-pass-word-1', password2: 'new-pass-word-1' });
  assert.equal(done.status, 200, done.text);
  const fresh = done.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/me', { cookie: fresh })).json.user.username, 'Tested.Member', 'still logged in here');
  assert.equal((await get('/api/me', { cookie: member })).json.user, null, 'logged out everywhere else');

  const { events } = (await get('/api/admin/activity?category=account', { cookie: admin })).json;
  assert.ok(events.some((e) => e.action === 'username.change' && /@testmember changed their username to @Tested\.Member/.test(e.summary)));
  assert.ok(events.some((e) => e.action === 'password.change' && /@Tested\.Member changed their password/.test(e.summary)));
  assert.ok(events.some((e) => e.action === 'password.failed'));
  const all = JSON.stringify(events);
  for (const secret of ['wrong-one-123', 'new-pass-word-1', 'terminal-pass-9']) assert.ok(!all.includes(secret), 'no passwords in the log');
});

// ---- updating the site from GitHub (super users) ----------------------------
test('only super users can update the site, and only with the site header', async () => {
  const bossCookie = superUser; // @testsuper, made a super user in the roles test above

  for (const cookie of [undefined, member, admin]) {
    assert.equal((await get('/api/admin/update', { cookie })).status, 403);
    assert.equal((await call('POST', '/api/admin/update/check', { cookie })).status, 403);
    assert.equal((await call('POST', '/api/admin/update', { cookie })).status, 403);
  }
  const noHeader = await call('POST', '/api/admin/update', { cookie: bossCookie, noHeader: true });
  assert.equal(noHeader.status, 403);
  assert.match(noHeader.json.error, /Bad request origin/);

  const page = await get('/admin/update', { cookie: bossCookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /src="\/js\/admin-update\.js\?v=/);
  assert.match((await get('/admin')).text, /id="admin-update-link" hidden/, 'the link on /admin starts hidden');

  const s = await get('/api/admin/update', { cookie: bossCookie });
  assert.equal(s.status, 200);
  assert.equal(s.json.version, gitIn(UPDATE_REPO, 'rev-parse', 'HEAD'));
  assert.equal(s.json.canRestart, false, 'the test server was not started by auto-start');
});

test('site update shows waiting changes, and refuses a wrong branch, changed code and a site that cannot restart', async () => {
  const boss = superUser;
  const update = () => call('POST', '/api/admin/update', { cookie: boss });
  const check = () => call('POST', '/api/admin/update/check', { cookie: boss });

  let c = (await check()).json.check;
  assert.equal(c.error, undefined);
  assert.deepEqual(c.commits, [], 'nothing new yet');

  // A pull request is merged on "GitHub".
  const other = path.join(UPDATE_DIR, 'other');
  gitIn(UPDATE_DIR, 'clone', '--quiet', 'origin.git', 'other');
  gitIn(other, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(other, 'readme.txt'), 'version 2\n');
  gitIn(other, 'commit', '--quiet', '-am', 'Add a <b>new</b> thing (#99)');
  gitIn(other, 'push', '--quiet', 'origin', 'main');
  const head = gitIn(UPDATE_REPO, 'rev-parse', 'HEAD');

  c = (await check()).json.check;
  assert.equal(c.commits.length, 1);
  assert.equal(c.commits[0].subject, 'Add a <b>new</b> thing (#99)');
  assert.equal(c.target, gitIn(other, 'rev-parse', 'HEAD'));

  // Wrong branch.
  gitIn(UPDATE_REPO, 'switch', '--quiet', '-c', 'trying-something');
  let res = await update();
  assert.equal(res.status, 409);
  assert.match(res.json.error, /on the branch "trying-something", not "main"/);
  gitIn(UPDATE_REPO, 'switch', '--quiet', 'main');

  // Changed code files.
  fs.writeFileSync(path.join(UPDATE_REPO, 'readme.txt'), 'edited by hand\n');
  res = await update();
  assert.equal(res.status, 409);
  assert.match(res.json.error, /changed code files/);
  gitIn(UPDATE_REPO, 'checkout', '--', 'readme.txt');

  // Clean and on main, but this server can't restart itself.
  res = await update();
  assert.equal(res.status, 409);
  assert.match(res.json.error, /wasn't started by auto-start/);
  assert.equal(res.json.job, null, 'no update started');

  // Nothing was changed by any of that.
  assert.equal(gitIn(UPDATE_REPO, 'rev-parse', 'HEAD'), head);
  assert.equal(fs.readFileSync(path.join(UPDATE_REPO, 'readme.txt'), 'utf8'), 'version 1\n');
  assert.equal(gitIn(UPDATE_REPO, 'status', '--porcelain'), '');
});

// The update steps themselves, with a pretend git and npm: no real update runs.
const { createUpdater } = require('../server/update');
const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
function pretendSite(over = {}) {
  const site = { branch: 'main', dirty: false, head: OLD, target: NEW, ancestor: true, packages: '', backupOk: true, testsOk: true, calls: [], records: [], restarts: 0, ...over };
  const ok = (out = '') => ({ ok: true, code: 0, out });
  const no = (out = 'failed') => ({ ok: false, code: 1, out });
  const run = async (file, args) => {
    site.calls.push([file, ...args]);
    if (file !== 'git') {
      if (args[0] === 'backup.js') return site.backupOk ? ok() : no('disk full');
      if (args.includes('test')) return site.testsOk ? ok() : no('not ok 3 - something broke');
      return ok(); // npm ci
    }
    switch (args[0]) {
      case 'rev-parse':
        return ok(args[1] === '--abbrev-ref' ? site.branch : args[1] === 'origin/main' ? site.target : site.head);
      case 'status':
        return ok(site.dirty ? ' M server/api.js' : '');
      case 'fetch':
        return ok();
      case 'log':
        return ok(site.head === site.target ? '' : `${site.target}\x1fAdd a thing (#15)`);
      case 'merge-base':
        return site.ancestor ? ok() : no();
      case 'diff':
        return ok(site.packages);
      case 'merge':
        site.head = args[3];
        return ok();
      case 'reset':
        site.head = args[2];
        return ok();
    }
    return no(`unexpected git ${args[0]}`);
  };
  site.updater = createUpdater({
    repo: '/nowhere',
    run,
    record: (...a) => site.records.push(a),
    restart: () => site.restarts++,
    canRestart: () => over.canRestart ?? true,
    npmCli: 'npmCli' in over ? over.npmCli : 'npm-cli.js',
    node: 'node',
    backupScript: 'backup.js',
    restartDelay: 0,
  });
  return site;
}
async function finished(site) {
  for (let i = 0; i < 200; i++) {
    const s = await site.updater.status();
    if (s.job && s.job.state !== 'running') {
      await new Promise((r) => setTimeout(r, 5)); // let the restart timer run
      return s.job;
    }
    await new Promise((r) => setImmediate(r));
  }
  throw new Error('the update never finished');
}
const sweeper = { username: 'sweeper"; rm -rf ~' };

test('site update: backs up, fast-forwards, tests, then restarts', async () => {
  const site = pretendSite({ packages: 'package-lock.json' });
  assert.deepEqual(await site.updater.start(sweeper), { started: true });
  const job = await finished(site);
  assert.equal(job.state, 'restarting');
  assert.deepEqual(job.steps.map((s) => s.status), ['done', 'done', 'done', 'done', 'done']);
  assert.equal(site.restarts, 1);
  assert.equal(site.head, NEW);

  const order = site.calls.map((c) => c.slice(0, 3).join(' '));
  const at = (prefix) => order.findIndex((c) => c.startsWith(prefix));
  assert.ok(at('node backup.js') > -1 && at('node backup.js') < at('git merge --ff-only'), 'backup before downloading');
  assert.ok(at('git merge --ff-only') < at('node npm-cli.js ci') && at('node npm-cli.js ci') < at('node npm-cli.js test'), 'install, then test');
  assert.ok(site.calls.some((c) => c.join(' ') === `git merge --ff-only --quiet ${NEW}`), 'fast-forward only');
  for (const c of site.calls) {
    assert.ok(!c.some((a) => /--force|^-f$|push|--hard/.test(a)), `nothing forced: ${c.join(' ')}`);
    assert.ok(!c.some((a) => a.includes('sweeper')), 'no user text in commands');
  }
  assert.deepEqual(site.records.map((r) => r[1]), ['update.start', 'update.done']);
  assert.match(site.records[0][2], /@sweeper"; rm -rf ~ started updating the site to version bbbbbbb \(1 change\)/);
  assert.match((await site.updater.start(sweeper)).error, /restarting/, 'no second update while restarting');
});

test('site update: failed tests put the previous version back, and the site keeps running', async () => {
  const site = pretendSite({ testsOk: false, packages: 'package.json' });
  await site.updater.start(sweeper);
  const job = await finished(site);
  assert.equal(job.state, 'failed');
  assert.match(job.message, /tests failed\. The previous version was put back/);
  assert.match(job.details, /something broke/);
  assert.equal(site.head, OLD);
  assert.ok(site.calls.some((c) => c.join(' ') === `git reset --keep ${OLD}`));
  assert.equal(site.calls.filter((c) => c[2] === 'ci').length, 2, 'old packages installed again');
  assert.equal(site.restarts, 0);
  assert.deepEqual(site.records.map((r) => r[1]), ['update.start', 'update.failed']);
  assert.equal(site.records[1][3].level, 'warning');
});

test('site update: a failed backup changes nothing', async () => {
  const site = pretendSite({ backupOk: false });
  await site.updater.start(sweeper);
  const job = await finished(site);
  assert.equal(job.state, 'failed');
  assert.match(job.message, /backup failed, so nothing was changed/);
  assert.deepEqual(job.steps.map((s) => s.status), ['failed', 'skipped', 'skipped', 'skipped', 'skipped']);
  assert.ok(!site.calls.some((c) => c[1] === 'merge' || c[1] === 'reset'));
  assert.equal(site.restarts, 0);
});

test('site update: refuses before changing anything', async () => {
  const cases = [
    [{ branch: 'trying-something' }, /branch "trying-something"/],
    [{ dirty: true }, /changed code files/],
    [{ canRestart: false }, /wasn't started by auto-start/],
    [{ target: OLD }, /already up to date/],
    [{ ancestor: false }, /can't simply move forward/],
    [{ packages: 'package.json', npmCli: null }, /couldn't find npm/],
  ];
  for (const [over, message] of cases) {
    const site = pretendSite(over);
    const result = await site.updater.start(sweeper);
    assert.match(result.error || '', message, JSON.stringify(over));
    assert.ok(!site.calls.some((c) => ['merge', 'reset'].includes(c[1]) || c[1] === 'backup.js'), 'nothing ran');
    assert.equal((await site.updater.status()).job, null);
    assert.deepEqual(site.records, []);
  }
});

test('the update runs the tests as a normal copy of the site, even on the Mac service', () => {
  const { autoStarted, TEST_ENV, LAUNCHD_LABEL } = require('../server/update');
  const macService = { PATH: '/usr/bin', XPC_SERVICE_NAME: LAUNCHD_LABEL };
  const windowsTask = { PATH: 'C:\\Windows', PATCHWORK_AUTOSTART: '1' };
  assert.equal(autoStarted(macService, 'darwin'), true, 'the live site on the Mac can restart itself');
  assert.equal(autoStarted(windowsTask, 'win32'), true);
  assert.equal(autoStarted({ ...macService, ...TEST_ENV }, 'darwin'), false, 'but the tests it runs cannot');
  assert.equal(autoStarted({ ...windowsTask, ...TEST_ENV }, 'win32'), false);
  assert.equal(autoStarted(macService, 'linux'), false);
});

test("site update: npm's scripts can find Node even when the service's PATH doesn't include it", async () => {
  const { nodeOnPath } = require('../server/update');
  const node = path.join(path.sep, 'home', 'me', '.local', 'node', 'bin', 'node');
  const nodeDir = path.dirname(node);

  // A Mac LaunchAgent's short PATH gets Node's folder put first.
  assert.deepEqual(nodeOnPath(node, { PATH: '/usr/bin:/bin' }), { PATH: [nodeDir, '/usr/bin:/bin'].join(path.delimiter) });
  // Windows spells it "Path"; reuse that so there aren't two PATH variables.
  assert.deepEqual(Object.keys(nodeOnPath(node, { Path: 'C:\\Windows' })), ['Path']);
  // No PATH at all still works; a bare "node" (the tests' pretend one) changes nothing.
  assert.deepEqual(nodeOnPath(node, {}), { PATH: nodeDir });
  assert.deepEqual(nodeOnPath('node', { PATH: '/usr/bin' }), {});

  // The update passes it to npm when installing and testing (not to git).
  const seen = [];
  const updater = createUpdater({
    repo: '/nowhere',
    node,
    npmCli: 'npm-cli.js',
    backupScript: 'backup.js',
    canRestart: () => true,
    restart: () => {},
    restartDelay: 0,
    run: async (file, args, opts = {}) => {
      seen.push({ cmd: [file, ...args].join(' '), env: opts.env || {} });
      if (file !== 'git') return { ok: true, code: 0, out: '' };
      const out = { 'rev-parse': args[1] === '--abbrev-ref' ? 'main' : args[1] === 'origin/main' ? NEW : OLD, diff: 'package.json' }[args[0]];
      return { ok: true, code: 0, out: out ?? '' };
    },
  });
  assert.deepEqual(await updater.start({ username: 'tester' }), { started: true });
  for (let i = 0; i < 200 && (await updater.status()).job.state === 'running'; i++) await new Promise((r) => setImmediate(r));
  assert.equal((await updater.status()).job.state, 'restarting');
  const npmCalls = seen.filter((c) => c.cmd.includes('npm-cli.js'));
  assert.deepEqual(npmCalls.map((c) => c.cmd.split(' ')[2]), ['ci', 'test']);
  for (const c of npmCalls) {
    const key = Object.keys(c.env).find((k) => k.toUpperCase() === 'PATH');
    assert.ok(key && c.env[key].startsWith(nodeDir + path.delimiter), `${c.cmd} gets Node on PATH`);
  }
});

test('auto-start tells the site it can restart itself after an update', () => {
  // Windows: the scheduled task's restart loop sets this for the site.
  const ps1 = fs.readFileSync(path.join(ROOT, 'scripts', 'start-patchwork.ps1'), 'utf8');
  assert.match(ps1, /^\$env:PATCHWORK_AUTOSTART = '1'$/m);
  // Mac: the LaunchAgent's label is how the site recognises it.
  const mac = fs.readFileSync(path.join(ROOT, 'scripts', 'install-autostart-mac.sh'), 'utf8');
  assert.match(mac, /^LABEL=com\.patchwork\.site$/m);
  assert.match(fs.readFileSync(path.join(ROOT, 'server', 'update.js'), 'utf8'), /LAUNCHD_LABEL = 'com\.patchwork\.site'/);
});
