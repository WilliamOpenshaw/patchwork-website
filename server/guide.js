// The admin guide: docs/admin-guide.md, shown on the site at /admin/guide.
// Keeping one Markdown file means the guide in the project (which GitHub
// shows nicely) and the page on the site are always the same.
//
// This renders the small part of Markdown the guide uses:
//   # / ## / ### headings      paragraphs (lines joined until a blank line)
//   - bullets, 1. numbered     (indent "   - " under a numbered item to nest)
//   **bold**  `code`  [text](#heading-id | /path | https://…)
// Everything is escaped first, so the file can't add scripts to the page.
const fs = require('node:fs');
const path = require('node:path');
const { esc } = require('./markup');

const FILE = path.join(__dirname, '..', 'docs', 'admin-guide.md');

// Same ids GitHub gives headings, so #links work in both places.
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s/g, '-');

function inline(text) {
  const codes = [];
  let s = esc(text).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const href = url.replace(/&amp;/g, '&');
    if (/^#[\w-]+$/.test(href) || /^\/(?![\/\\])[^\s"'<>]*$/.test(href)) return `<a href="${esc(href)}">${label}</a>`;
    if (/^https:\/\/[^\s"'<>]+$/i.test(href)) return `<a href="${esc(href)}" rel="noopener" target="_blank">${label}</a>`;
    return m;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

function render(md) {
  const out = [];
  const toc = [];
  let para = [];
  let list = null; // { tag, items: [{ text, sub: [] }] }

  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((it) => {
      const sub = it.sub.length ? `<ul>${it.sub.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>` : '';
      return `<li>${inline(it.text)}${sub}</li>`;
    });
    out.push(`<${list.tag}>${items.join('')}</${list.tag}>`);
    list = null;
  };

  for (const raw of md.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) {
      flushPara();
      continue;
    }
    if ((m = line.match(/^(#{1,3})\s+(.+)/))) {
      flushPara();
      flushList();
      const level = m[1].length;
      const id = slug(m[2]);
      if (level === 2) toc.push({ id, text: m[2] });
      out.push(level === 1 ? `<h1>${inline(m[2])}</h1>` : `<h${level} id="${id}">${inline(m[2])}</h${level}>`);
    } else if (list && (m = line.match(/^\s{2,}-\s+(.+)/))) {
      list.items[list.items.length - 1].sub.push(m[1]);
    } else if ((m = line.match(/^(-|\d+\.)\s+(.+)/))) {
      flushPara();
      const tag = m[1] === '-' ? 'ul' : 'ol';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push({ text: m[2], sub: [] });
    } else if (list && /^\s{2,}\S/.test(line)) {
      // A wrapped line belongs to the item (or sub-item) above it.
      const it = list.items[list.items.length - 1];
      if (it.sub.length) it.sub[it.sub.length - 1] += ' ' + line.trim();
      else it.text += ' ' + line.trim();
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();

  // "On this page" links, placed before the first section.
  const nav = `<nav class="guide-toc card" aria-labelledby="guide-toc-title"><h2 id="guide-toc-title">On this page</h2><ul>${toc
    .map((t) => `<li><a href="#${t.id}">${inline(t.text)}</a></li>`)
    .join('')}</ul></nav>`;
  const first = out.findIndex((h) => h.startsWith('<h2'));
  if (first > -1) out.splice(first, 0, nav);
  return out.join('\n');
}

let cached = null;
function html({ fresh = false } = {}) {
  if (fresh || !cached) cached = render(fs.readFileSync(FILE, 'utf8'));
  return cached;
}

module.exports = { html, render, slug, FILE };
