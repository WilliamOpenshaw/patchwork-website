// Forum: tag boards (list + new post) and single post pages (replies).
(function () {
  var el = pw.el;

  // Turns plain text into paragraphs, keeping line breaks and making links clickable.
  function richText(text) {
    var frag = document.createDocumentFragment();
    String(text || '')
      .split(/\n{2,}/)
      .forEach(function (para) {
        if (!para.trim()) return;
        var p = el('p');
        para.split('\n').forEach(function (line, i) {
          if (i) p.appendChild(el('br'));
          line.split(/(https?:\/\/[^\s<]+)/g).forEach(function (part, j) {
            if (j % 2) p.appendChild(el('a', { href: part, rel: 'noopener nofollow ugc', target: '_blank', text: part }));
            else if (part) p.appendChild(document.createTextNode(part));
          });
        });
        frag.appendChild(p);
      });
    return frag;
  }

  function gallery(urls) {
    if (!urls || !urls.length) return null;
    return el(
      'div',
      { class: 'gallery count-' + Math.min(urls.length, 4) },
      urls.map(function (u) {
        return el('a', { href: u, target: '_blank', rel: 'noopener' }, el('img', { src: u, alt: 'Image shared by the author', loading: 'lazy' }));
      })
    );
  }

  // Audio players and PDF links for a post's files.
  function fileList(files) {
    if (!files || !files.length) return null;
    return el(
      'div',
      { class: 'post-files' },
      files.map(function (f) {
        if (f.kind === 'audio') {
          return el('figure', { class: 'post-audio' }, [
            el('figcaption', {}, [el('span', { 'aria-hidden': 'true', text: '🎧 ' }), f.label]),
            el('audio', { controls: 'controls', preload: 'metadata', src: f.url }),
            el('a', { href: f.url, download: f.label, class: 'small', text: 'Download the recording' }),
          ]);
        }
        return el('p', { class: 'post-pdf' }, [
          el('span', { 'aria-hidden': 'true', text: '📄 ' }),
          el('a', { href: f.url, target: '_blank', rel: 'noopener', text: 'Open ' + f.label }),
          el('span', { class: 'muted small', text: ' (PDF, opens in a new tab)' }),
        ]);
      })
    );
  }

  // made: the "Date made" (YYYY-MM-DD) a member gave their post, if any.
  function byline(username, created, made) {
    return el('p', { class: 'byline' }, [
      el('span', { class: 'avatar small', 'aria-hidden': 'true', text: username[0].toUpperCase() }),
      el('strong', { text: '@' + username }),
      ' · ',
      el('time', { datetime: created, text: pw.when(created) }),
      made ? ' · ' : null,
      made ? el('span', {}, ['made ', el('time', { datetime: made, text: madeText(made) })]) : null,
    ]);
  }

  function madeText(day) {
    var d = new Date(day + 'T12:00:00Z');
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  function actions(kind, id, canDelete, onDeleted) {
    var bar = el('div', { class: 'item-actions' });
    if (pw.me) {
      bar.appendChild(
        el('button', {
          type: 'button',
          class: 'link-btn',
          text: 'Report',
          onclick: async function (e) {
            var reason = prompt('What is wrong with this ' + (kind === 'post' ? 'post' : 'reply') + '? (optional)');
            if (reason === null) return;
            try {
              await pw.api('/api/report', { method: 'POST', body: { kind: kind, id: id, reason: reason } });
              e.target.textContent = 'Reported — thank you';
              e.target.disabled = true;
            } catch (ex) {
              alert(ex.message);
            }
          },
        })
      );
    }
    if (canDelete) {
      bar.appendChild(
        el('button', {
          type: 'button',
          class: 'link-btn danger',
          text: 'Delete',
          onclick: async function () {
            if (!confirm('Delete this ' + (kind === 'post' ? 'post and all its replies' : 'reply') + '? This cannot be undone.')) return;
            try {
              await pw.api('/api/' + (kind === 'post' ? 'posts/' : 'comments/') + id, { method: 'DELETE' });
              onDeleted();
            } catch (ex) {
              alert(ex.message);
            }
          },
        })
      );
    }
    return bar;
  }

  // Show thumbnails of chosen files before posting.
  function previewFiles(input, box, max) {
    input.addEventListener('change', function () {
      box.replaceChildren();
      var files = Array.from(input.files);
      var err = input.form.querySelector('.form-error');
      err.textContent = files.length > max ? 'You can attach up to ' + max + ' images.' : '';
      files.slice(0, max).forEach(function (f) {
        box.appendChild(el('img', { src: URL.createObjectURL(f), alt: 'Preview of ' + f.name }));
      });
    });
  }

  function showComposer(form) {
    var guest = form.parentElement.querySelector('.composer-guest');
    pw.ready.then(function (user) {
      if (user && !user.banned) form.hidden = false;
      else guest.hidden = false;
    });
  }

  async function submitForm(form, url, after) {
    var err = form.querySelector('.form-error');
    var btn = form.querySelector('button[type=submit]');
    err.textContent = '';
    btn.disabled = true;
    btn.dataset.text = btn.dataset.text || btn.textContent;
    btn.textContent = 'Sending…';
    try {
      var data = await pw.api(url, { method: 'POST', body: new FormData(form) });
      form.reset();
      form.querySelectorAll('.previews').forEach(function (p) {
        p.replaceChildren();
      });
      after(data);
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
      btn.textContent = btn.dataset.text;
    }
  }

  // Little tag labels that link to each tag page.
  function tagChips(tags) {
    if (!tags || !tags.length) return null;
    return el(
      'ul',
      { class: 'tag-chips', 'aria-label': 'Tags' },
      tags.map(function (t) {
        return el('li', {}, el('a', { href: '/tag/' + t.slug, text: t.name }));
      })
    );
  }

  // =================== post lists: tag pages, Patch Gallery, My patches ===================
  var browser = document.querySelector('.post-browser');
  if (browser) {
    var list = document.getElementById('post-list');
    var more = document.getElementById('load-more');
    var empty = document.getElementById('no-posts');
    var emptyNormal = empty.cloneNode(true).childNodes;
    var qInput = document.getElementById('filter-q');
    var tagSelect = document.getElementById('filter-tag');
    var fixedTag = browser.dataset.tag || '';
    var mine = browser.dataset.mine === '1';
    var oldest = null;
    var loadId = 0;

    // The gallery remembers its search in the address, so Back and shared links work.
    var params = new URLSearchParams(location.search);
    if (qInput && params.get('q')) qInput.value = params.get('q');
    if (tagSelect && params.get('tag')) tagSelect.value = params.get('tag');

    function postCard(p) {
      var href = '/post/' + p.id;
      var thumb = p.images[0]
        ? el('a', { href: href, class: 'post-thumb', tabindex: '-1', 'aria-hidden': 'true' }, el('img', { src: p.images[0], alt: '', loading: 'lazy' }))
        : null;
      var excerpt = p.excerpt.length >= 280 ? p.excerpt + '…' : p.excerpt;
      return el('article', { class: 'card post-card' }, [
        thumb,
        el('div', { class: 'post-card-body' }, [
          el('h2', {}, el('a', { href: href, text: p.title })),
          p.subtitle ? el('p', { class: 'subtitle', text: p.subtitle }) : null,
          byline(p.username, p.created_at, p.made_on),
          tagChips(p.tags),
          excerpt ? el('p', { class: 'excerpt', text: excerpt }) : null,
          el('p', { class: 'meta' }, [
            el('a', { href: href + '#comments', text: p.comment_count + (p.comment_count === 1 ? ' reply' : ' replies') }),
            p.images.length > 1 ? ' · ' + p.images.length + ' images' : '',
            (p.files || []).some(function (f) { return f.kind === 'audio'; }) ? ' · 🎧 recording' : '',
            (p.files || []).some(function (f) { return f.kind === 'pdf'; }) ? ' · 📄 PDF' : '',
          ]),
        ]),
      ]);
    }

    function query() {
      var q = new URLSearchParams();
      var tag = fixedTag || (tagSelect ? tagSelect.value : '');
      if (tag) q.set('tag', tag);
      if (qInput && qInput.value.trim()) q.set('q', qInput.value.trim());
      if (mine) q.set('mine', '1');
      return q;
    }

    async function loadPosts(fresh) {
      var myLoad = ++loadId;
      var q = query();
      if (!fresh && oldest) q.set('before', oldest);
      more.disabled = true;
      try {
        var data = await pw.api('/api/posts?' + q.toString());
        if (myLoad !== loadId) return; // a newer search started meanwhile
        if (fresh) {
          list.replaceChildren();
          oldest = null;
        }
        data.posts.forEach(function (p) {
          list.appendChild(postCard(p));
          oldest = p.id;
        });
        var searching = !!(q.get('q') || (!fixedTag && q.get('tag')));
        if (searching) empty.textContent = empty.dataset.searching;
        else empty.replaceChildren.apply(empty, Array.prototype.map.call(emptyNormal, function (n) { return n.cloneNode(true); }));
        empty.hidden = list.children.length > 0;
        more.hidden = !data.more;
      } catch (ex) {
        list.replaceChildren(el('p', { class: 'form-error', text: ex.message }));
      }
      more.disabled = false;
    }

    function refresh() {
      if (!fixedTag && !mine) {
        var shown = query();
        shown.delete('mine');
        history.replaceState(null, '', location.pathname + (shown.toString() ? '?' + shown.toString() : ''));
      }
      loadPosts(true);
    }

    var timer;
    if (qInput) {
      qInput.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(refresh, 300);
      });
    }
    if (tagSelect) tagSelect.addEventListener('change', refresh);
    var filterForm = document.getElementById('filter-form');
    if (filterForm) {
      filterForm.addEventListener('submit', function (e) {
        e.preventDefault();
        clearTimeout(timer);
        refresh();
      });
    }
    more.addEventListener('click', function () {
      loadPosts(false);
    });

    if (mine) {
      pw.ready.then(function (user) {
        if (user) {
          document.getElementById('mine-area').hidden = false;
          loadPosts(true);
        } else {
          document.getElementById('mine-guest').hidden = false;
        }
      });
    } else {
      loadPosts(true);
    }
  }

  // =================== posting form: tag pages and /share ===================
  var postForm = document.getElementById('post-form');
  if (postForm) {
    var MAX_TAGS = 3;
    var boxes = postForm.querySelectorAll('input[name=tags]');
    // Once 3 tags are ticked, the others can't be ticked until one is unticked.
    function limitTags() {
      var ticked = postForm.querySelectorAll('input[name=tags]:checked').length;
      boxes.forEach(function (b) {
        b.disabled = !b.checked && ticked >= MAX_TAGS;
      });
    }
    boxes.forEach(function (b) {
      b.addEventListener('change', limitTags);
    });
    limitTags();

    showComposer(postForm);
    previewFiles(document.getElementById('post-images'), document.getElementById('post-previews'), 4);
    postForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!postForm.querySelector('input[name=tags]:checked')) {
        postForm.querySelector('.form-error').textContent = 'Please pick at least one tag.';
        boxes[0].focus();
        return;
      }
      submitForm(postForm, '/api/posts', function (d) {
        location.href = '/post/' + d.id;
      });
    });
  }

  // =========================== single post ===========================
  var thread = document.getElementById('thread');
  if (thread) {
    var id = thread.dataset.post;
    var postBox = document.getElementById('post');
    var commentsBox = document.getElementById('comments');
    var title = document.getElementById('replies-title');

    async function loadThread() {
      try {
        await pw.ready;
        var data = await pw.api('/api/posts/' + id);
        var p = data.post;
        document.title = p.title + ' · Patchwork';
        var back = document.getElementById('back-link');
        back.href = '/tag/' + p.tag;
        back.textContent = '← Back to ' + p.tag_name;
        // Leave out the parts this post doesn't have (no subtitle, no pictures…).
        var parts = [
          el('h1', { text: p.title }),
          p.subtitle ? el('p', { class: 'subtitle', text: p.subtitle }) : null,
          byline(p.username, p.created_at, p.made_on),
          tagChips(p.tags),
          el('div', { class: 'post-body', id: 'post-body' }, richText(p.body)),
          gallery(p.images),
          fileList(p.files),
          el('div', { class: 'post-foot' }, [
            p.body
              ? el('button', { type: 'button', class: 'btn-listen', 'data-listen': '#post-body' }, [
                  el('span', { 'aria-hidden': 'true', text: '🔊 ' }),
                  'Listen',
                ])
              : null,
            actions('post', p.id, p.can_delete, function () {
              location.href = '/tag/' + p.tag;
            }),
          ]),
        ].filter(Boolean);
        postBox.replaceChildren.apply(postBox, parts);
        title.textContent = data.comments.length
          ? data.comments.length + (data.comments.length === 1 ? ' Reply' : ' Replies')
          : 'No replies yet';
        commentsBox.replaceChildren.apply(
          commentsBox,
          data.comments.map(function (c) {
            var node = el('article', { class: 'card comment', id: 'c' + c.id }, [
              byline(c.username, c.created_at),
              el('div', { class: 'comment-body' }, richText(c.body)),
              c.image ? gallery([c.image]) : null,
            ]);
            node.appendChild(
              actions('comment', c.id, c.can_delete, function () {
                loadThread();
              })
            );
            return node;
          })
        );
      } catch (ex) {
        postBox.replaceChildren(el('h1', { text: 'Post not found' }), el('p', { text: ex.message }));
        document.querySelector('.thread .composer').hidden = true;
        title.hidden = true;
      }
    }
    loadThread();

    var cform = document.getElementById('comment-form');
    showComposer(cform);
    previewFiles(document.getElementById('comment-image'), document.getElementById('comment-previews'), 1);
    cform.addEventListener('submit', function (e) {
      e.preventDefault();
      submitForm(cform, '/api/posts/' + id + '/comments', async function () {
        await loadThread();
        var last = commentsBox.lastElementChild;
        if (last) last.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  }
})();
