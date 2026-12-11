// Turns the simple formatting admins type in the content editor into HTML.
// Everything is escaped first, so nothing typed here can inject scripts or
// arbitrary HTML into the site.
//
// Formatting rules (also shown in the editor):
//   blank line            new paragraph
//   ## Heading            a sub-heading
//   - item                bullet list
//   + item                check-mark list (✓)
//   > text                highlighted line
//   ![description](/images/x.jpg)   picture on its own line
//   [more]                everything after this is hidden behind "Show more details"
//   **bold**   [link text](https://…)   bare https://… links are clickable too

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Only our own images and https links are allowed.
const safeImage = (u) => (/^\/(images|uploads)\/[\w./-]+$/.test(u) && !u.includes('..') ? u : null);
const safeHref = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(u) || /^\/(?![\/\\])[^\s"'<>]*$/.test(u) ? u : null);

function inline(text) {
  let s = esc(text);
  // [text](url)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const href = safeHref(url.replace(/&amp;/g, '&'));
    if (!href) return m;
    const ext = href.startsWith('http');
    return `<a href="${esc(href)}"${ext ? ' rel="noopener" target="_blank"' : ''}>${label}</a>`;
  });
  // bare links (not already inside an <a>)
  s = s.replace(/(^|[\s(])(https:\/\/[^\s<]+[^\s<.,;:!?)])/g, (m, pre, url) => {
    const href = safeHref(url.replace(/&amp;/g, '&'));
    return href ? `${pre}<a href="${esc(href)}" rel="noopener" target="_blank">${url}</a>` : m;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s;
}

// Rich text: paragraphs, headings, lists, pictures, highlights, "show more".
function rich(src, { more = 'Show more details' } = {}) {
  const lines = String(src ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let para = [];
  let list = null; // { tag, cls, items }
  let inMore = false;

  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}${list.cls ? ` class="${list.cls}"` : ''}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    list = null;
  };
  const flush = () => {
    flushPara();
    flushList();
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const t = line.trim();
    let m;
    if (!t) {
      flush();
    } else if (t === '[more]') {
      flush();
      if (!inMore) {
        out.push(`<details><summary>${esc(more)}</summary>`);
        inMore = true;
      }
    } else if ((m = t.match(/^##\s+(.+)/))) {
      flush();
      out.push(`<h3>${inline(m[1])}</h3>`);
    } else if ((m = t.match(/^([-+])\s+(.+)/))) {
      flushPara();
      const kind = m[1] === '+' ? 'checks' : '';
      if (!list || list.cls !== kind) {
        flushList();
        list = { tag: 'ul', cls: kind, items: [] };
      }
      list.items.push(m[2]);
    } else if ((m = t.match(/^>\s*(.+)/))) {
      flush();
      out.push(`<p class="highlight">${inline(m[1])}</p>`);
    } else if ((m = t.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/))) {
      flush();
      const src = safeImage(m[2]);
      if (src) out.push(`<figure><img src="${esc(src)}" alt="${esc(m[1])}" loading="lazy"></figure>`);
    } else {
      flushList();
      para.push(t);
    }
  }
  flush();
  if (inMore) out.push('</details>');
  return out.join('\n');
}

module.exports = { esc, inline, rich, safeImage, safeHref };
