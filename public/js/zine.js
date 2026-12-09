// Zine Creator: the drafts list (/zine-creator) and the editor (/zine-creator/<id>).
// A zine is { pages: [ { background, elements: [...] } ] } on pages of 800 × 1000.
// The page is drawn with ordinary HTML/SVG while editing, and drawn again onto a
// <canvas> to make pictures for posting or downloading. Both use the same shape
// paths and text layout rules (below), so what you see is what gets posted.
(function () {
  var el = pw.el;
  var app = document.getElementById('zine-app');
  if (!app) return;

  var PAGE_W = 800;
  var PAGE_H = 1000;
  var MAX_POST_PAGES = 4;
  var SVG = 'http://www.w3.org/2000/svg';

  // Shapes, arrows and bubbles as SVG path data. Shapes and bubbles use a
  // 100 × 100 box, arrows 100 × 50.
  var PATHS = {
    shape: {
      rect: { label: 'Rectangle', d: 'M8 0H92Q100 0 100 8V92Q100 100 92 100H8Q0 100 0 92V8Q0 0 8 0Z', color: '#f88ca2' },
      circle: { label: 'Circle', d: 'M50 5A45 45 0 1 1 49.99 5Z', color: '#ffd4a3' },
      star: { label: 'Star', d: 'M50 10L61 40L95 40L68 60L79 90L50 70L21 90L32 60L5 40L39 40Z', color: '#b4e7ce' },
      heart: { label: 'Heart', d: 'M50 88C20 65 5 50 5 32C5 18 16 8 29 8C38 8 46 13 50 21C54 13 62 8 71 8C84 8 95 18 95 32C95 50 80 65 50 88Z', color: '#ffb3d9' },
    },
    arrow: {
      right: { label: 'Right arrow', d: 'M10 25L70 25L60 15M70 25L60 35' },
      curved: { label: 'Curved arrow', d: 'M10 40Q50 10 80 25L70 20M80 25L75 35' },
      double: { label: 'Double arrow', d: 'M10 25L70 25L60 15M70 25L60 35M75 25L85 25L75 15M85 25L75 35' },
      dashed: { label: 'Dashed arrow', d: 'M10 25L80 25M80 25L70 15M80 25L70 35', dash: true },
    },
    bubble: {
      round: { label: 'Round bubble', d: 'M50 5C77 5 97 20 97 40C97 60 77 75 50 75C44 75 39 74 34 73L15 92L20 70C9 63 3 52 3 40C3 20 23 5 50 5Z' },
      cloud: { label: 'Cloud bubble', d: 'M25 20C28 8 45 4 54 12C62 3 80 6 83 19C96 21 99 38 90 46C98 56 90 71 76 69C71 80 53 82 46 73C36 81 19 77 18 65C5 64 2 47 11 41C3 32 12 18 25 20ZM16 84A5 5 0 1 0 16.01 84ZM8 95A3 3 0 1 0 8.01 95Z' },
      thought: { label: 'Thought bubble', d: 'M50 6C78 6 96 21 96 39C96 57 78 72 50 72C22 72 4 57 4 39C4 21 22 6 50 6ZM24 80A6 6 0 1 0 24.01 80ZM12 92A4 4 0 1 0 12.01 92Z' },
      burst: { label: 'Burst bubble', d: 'M50 2L60 20L80 8L78 30L98 32L84 48L98 64L77 66L80 90L60 78L50 98L40 78L20 90L23 66L2 64L16 48L2 32L22 30L20 8L40 20Z' },
    },
  };
  var BUBBLE_TEXT_BOX = { round: [0.12, 0.1, 0.76, 0.6], cloud: [0.18, 0.2, 0.64, 0.5], thought: [0.12, 0.12, 0.76, 0.54], burst: [0.25, 0.28, 0.5, 0.44] };

  var FONTS = {
    'dm-sans': { label: 'DM Sans', css: "'DM Sans', sans-serif" },
    lexend: { label: 'Lexend', css: "'Lexend', sans-serif" },
    atkinson: { label: 'Atkinson Hyperlegible', css: "'Atkinson Hyperlegible Next', sans-serif" },
    dyslexic: { label: 'OpenDyslexic', css: "'OpenDyslexic', sans-serif" },
    serif: { label: 'Serif (Georgia)', css: "Georgia, 'Times New Roman', serif" },
    mono: { label: 'Typewriter (Courier)', css: "'Courier New', Courier, monospace" },
  };
  var TEXT_PRESETS = {
    heading: { text: 'Heading', size: 48, bold: true, w: 500, h: 70 },
    paragraph: { text: 'Write your words here.', size: 22, w: 420, h: 120 },
    caption: { text: 'A little caption', size: 16, italic: true, w: 260, h: 30 },
  };
  var LINE_HEIGHT = 1.25;

  function uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }
  function clamp(n, a, b) {
    return Math.min(b, Math.max(a, n));
  }
  function fontCss(e) {
    return (e.italic ? 'italic ' : '') + (e.bold ? '700 ' : '400 ') + e.size + 'px ' + FONTS[e.font || 'dm-sans'].css;
  }

  // Splits text into lines that fit `width`, the same way on screen and on canvas.
  var measureCtx = document.createElement('canvas').getContext('2d');
  function wrapText(text, font, width) {
    measureCtx.font = font;
    var out = [];
    String(text || '')
      .split('\n')
      .forEach(function (para) {
        var line = '';
        para.split(/(\s+)/).forEach(function (word) {
          if (!word) return;
          var test = line + word;
          if (measureCtx.measureText(test).width <= width || !line.trim()) {
            // Break a single word that is wider than the box.
            while (measureCtx.measureText(test).width > width && test.length > 1 && !line.trim()) {
              var cut = test.length - 1;
              while (cut > 1 && measureCtx.measureText(test.slice(0, cut)).width > width) cut--;
              out.push(test.slice(0, cut));
              test = test.slice(cut);
            }
            line = test;
          } else {
            out.push(line.replace(/\s+$/, ''));
            line = word.trim() ? word : '';
          }
        });
        out.push(line.replace(/\s+$/, ''));
      });
    return out;
  }

  function textBox(e) {
    if (e.type !== 'bubble') return { x: 0, y: 0, w: e.w, h: e.h };
    var b = BUBBLE_TEXT_BOX[e.kind] || BUBBLE_TEXT_BOX.round;
    return { x: e.w * b[0], y: e.h * b[1], w: e.w * b[2], h: e.h * b[3] };
  }

  function describe(e) {
    if (e.type === 'text') return 'Text: ' + (e.text || '(empty)').slice(0, 60);
    if (e.type === 'image') return 'Picture: ' + (e.alt || 'no description yet');
    var info = PATHS[e.type] && PATHS[e.type][e.kind];
    var name = info ? info.label : e.type;
    return e.type === 'bubble' && e.text ? name + ': ' + e.text.slice(0, 60) : name;
  }

  // ======================= drawing on screen =======================
  function svgPath(e) {
    var info = PATHS[e.type][e.kind];
    var svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', e.type === 'arrow' ? '0 0 100 50' : '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', info.d);
    if (e.type === 'arrow') {
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', e.color);
      p.setAttribute('stroke-width', '4');
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      p.setAttribute('vector-effect', 'non-scaling-stroke');
      if (info.dash) p.setAttribute('stroke-dasharray', '8 6');
    } else {
      p.setAttribute('fill', e.color);
      if (e.type === 'bubble') {
        p.setAttribute('stroke', '#2c2a26');
        p.setAttribute('stroke-width', '2');
        p.setAttribute('vector-effect', 'non-scaling-stroke');
      }
    }
    svg.appendChild(p);
    return svg;
  }

  function textNode(e) {
    var box = textBox(e);
    var lines = wrapText(e.text, fontCss(e), box.w);
    var div = el('div', { class: 'zine-text', 'aria-hidden': 'true' });
    div.style.left = box.x + 'px';
    div.style.top = box.y + 'px';
    div.style.width = box.w + 'px';
    div.style.height = box.h + 'px';
    div.style.font = fontCss(e);
    div.style.lineHeight = LINE_HEIGHT;
    div.style.color = e.textColor;
    div.style.textAlign = e.align;
    if (e.type === 'bubble') div.style.paddingTop = Math.max(0, (box.h - lines.length * e.size * LINE_HEIGHT) / 2) + 'px';
    lines.forEach(function (l) {
      div.appendChild(el('div', { class: 'zine-line', text: l || ' ' }));
    });
    return div;
  }

  function elementNode(e, selected) {
    var node = el('div', {
      class: 'zine-el zine-' + e.type + (selected ? ' selected' : ''),
      tabindex: '0',
      role: 'button',
      'aria-pressed': selected ? 'true' : 'false',
      'aria-label': describe(e),
      'data-id': e.id,
    });
    node.style.left = e.x + 'px';
    node.style.top = e.y + 'px';
    node.style.width = e.w + 'px';
    node.style.height = e.h + 'px';
    node.style.transform = e.rot ? 'rotate(' + e.rot + 'deg)' : '';
    node.style.opacity = e.opacity;
    if (e.type === 'image') node.appendChild(imageNode(e));
    if (e.type === 'shape' || e.type === 'arrow' || e.type === 'bubble') node.appendChild(svgPath(e));
    if (e.type === 'text' || e.type === 'bubble') node.appendChild(textNode(e));
    if (selected) node.appendChild(el('span', { class: 'zine-handle', 'data-handle': 'resize', 'aria-hidden': 'true' }));
    return node;
  }

  // A picture, with its crop: [left, top, right, bottom], in % trimmed off.
  function cropOf(e) {
    return e.crop || [0, 0, 0, 0];
  }
  function imageNode(e) {
    var c = cropOf(e);
    var img = el('img', { src: e.src, alt: '', draggable: 'false' });
    if (c[0] || c[1] || c[2] || c[3]) {
      var keepW = 100 - c[0] - c[2];
      var keepH = 100 - c[1] - c[3];
      img.className = 'zine-cropped';
      img.style.width = (10000 / keepW) + '%';
      img.style.height = (10000 / keepH) + '%';
      img.style.left = (-100 * c[0]) / keepW + '%';
      img.style.top = (-100 * c[1]) / keepH + '%';
    }
    return el('div', { class: 'zine-img-box' }, img);
  }

  // ======================= drawing onto a canvas =======================
  var imageCache = {};
  function loadImage(src) {
    if (!imageCache[src]) {
      imageCache[src] = new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () {
          resolve(img);
        };
        img.onerror = function () {
          reject(new Error('A picture could not be loaded.'));
        };
        img.src = src;
      });
    }
    return imageCache[src];
  }

  async function drawPage(page) {
    if (document.fonts) {
      await Promise.all(
        Object.keys(FONTS).map(function (k) {
          return document.fonts.load('400 20px ' + FONTS[k].css).catch(function () {});
        })
      );
    }
    var canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = page.background;
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    for (var i = 0; i < page.elements.length; i++) {
      var e = page.elements[i];
      var img = e.type === 'image' ? await loadImage(e.src) : null;
      ctx.save();
      ctx.translate(e.x + e.w / 2, e.y + e.h / 2);
      ctx.rotate((e.rot * Math.PI) / 180);
      ctx.translate(-e.w / 2, -e.h / 2);
      ctx.globalAlpha = e.opacity;
      if (img) {
        var c = cropOf(e);
        var nw = img.naturalWidth;
        var nh = img.naturalHeight;
        ctx.drawImage(img, (nw * c[0]) / 100, (nh * c[1]) / 100, (nw * (100 - c[0] - c[2])) / 100, (nh * (100 - c[1] - c[3])) / 100, 0, 0, e.w, e.h);
      }
      if (PATHS[e.type]) {
        var info = PATHS[e.type][e.kind];
        var path = new Path2D(info.d);
        ctx.save();
        ctx.scale(e.w / 100, e.h / (e.type === 'arrow' ? 50 : 100));
        if (e.type === 'arrow') {
          ctx.restore();
          // Draw the stroke at a steady width, like the on-screen version.
          ctx.save();
          var m = new DOMMatrix().scale(e.w / 100, e.h / 50);
          var scaled = new Path2D();
          scaled.addPath(path, m);
          ctx.strokeStyle = e.color;
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (info.dash) ctx.setLineDash([8, 6]);
          ctx.stroke(scaled);
        } else {
          ctx.fillStyle = e.color;
          ctx.fill(path);
          if (e.type === 'bubble') {
            ctx.restore();
            ctx.save();
            var mb = new DOMMatrix().scale(e.w / 100, e.h / 100);
            var outline = new Path2D();
            outline.addPath(path, mb);
            ctx.strokeStyle = '#2c2a26';
            ctx.lineWidth = 2;
            ctx.stroke(outline);
          }
        }
        ctx.restore();
      }
      if (e.type === 'text' || e.type === 'bubble') {
        var box = textBox(e);
        var font = fontCss(e);
        var lines = wrapText(e.text, font, box.w);
        var lh = e.size * LINE_HEIGHT;
        var top = box.y + (e.type === 'bubble' ? Math.max(0, (box.h - lines.length * lh) / 2) : 0);
        ctx.font = font;
        ctx.fillStyle = e.textColor;
        ctx.textBaseline = 'middle';
        ctx.textAlign = e.align;
        var x = e.align === 'center' ? box.x + box.w / 2 : e.align === 'right' ? box.x + box.w : box.x;
        lines.forEach(function (l, n) {
          ctx.fillText(l, x, top + n * lh + lh / 2);
        });
      }
      ctx.restore();
    }
    return canvas;
  }

  function canvasBlob(canvas) {
    return new Promise(function (resolve) {
      canvas.toBlob(resolve, 'image/png');
    });
  }

  // ======================= drafts list =======================
  var draftId = app.dataset.draft;

  pw.ready.then(function (user) {
    if (!user) {
      document.getElementById('zine-guest').hidden = false;
      return;
    }
    if (draftId) startEditor();
    else showList();
  });

  async function showList() {
    var list = document.getElementById('zine-list');
    var ul = document.getElementById('zine-drafts');
    var errBox = document.getElementById('zine-list-error');
    list.hidden = false;
    try {
      var data = await pw.api('/api/zines');
      ul.replaceChildren.apply(
        ul,
        data.drafts.map(function (d) {
          return el('li', { class: 'card zine-draft' }, [
            el('h3', {}, el('a', { href: '/zine-creator/' + d.id, text: d.title })),
            el('p', { class: 'muted small', text: d.pages + (d.pages === 1 ? ' page' : ' pages') + ' · changed ' + pw.when(d.updated_at) }),
            el('div', { class: 'item-actions' }, [
              el('a', { href: '/zine-creator/' + d.id, class: 'btn-secondary', text: 'Open' }),
              el('button', {
                type: 'button',
                class: 'link-btn danger',
                text: 'Delete',
                'aria-label': 'Delete draft “' + d.title + '”',
                onclick: async function () {
                  if (!confirm('Delete the draft “' + d.title + '”? This cannot be undone.')) return;
                  try {
                    await pw.api('/api/zines/' + d.id, { method: 'DELETE' });
                    showList();
                  } catch (ex) {
                    errBox.textContent = ex.message;
                  }
                },
              }),
            ]),
          ]);
        })
      );
      document.getElementById('zine-no-drafts').hidden = data.drafts.length > 0;
    } catch (ex) {
      errBox.textContent = ex.message;
    }
  }

  document.getElementById('zine-new').addEventListener('click', async function (ev) {
    ev.target.disabled = true;
    try {
      var d = await pw.api('/api/zines', { method: 'POST', body: { title: 'Untitled zine' } });
      location.href = '/zine-creator/' + d.id;
    } catch (ex) {
      document.getElementById('zine-list-error').textContent = ex.message;
      ev.target.disabled = false;
    }
  });

  // ======================= editor =======================
  var zine; // { pages: [...] }
  var title = '';
  var cur = 0; // current page
  var selectedId = null;
  var history = [];
  var future = [];
  var saveTimer = null;
  var saving = false;
  var dirty = false;
  var library = [];

  var canvasEl = document.getElementById('zine-canvas');
  var wrapEl = document.getElementById('zine-stage-wrap');
  var propsEl = document.getElementById('zine-props');
  var statusEl = document.getElementById('zine-status');
  var titleInput = document.getElementById('zine-title');

  function page() {
    return zine.pages[cur];
  }
  function selected() {
    var els = page().elements;
    for (var i = 0; i < els.length; i++) if (els[i].id === selectedId) return els[i];
    return null;
  }

  async function startEditor() {
    try {
      var lib = await pw.api('/api/zines/library');
      library = lib.groups;
      var d = await pw.api('/api/zines/' + draftId);
      zine = d.data;
      title = d.title;
    } catch (ex) {
      app.replaceChildren(el('h1', { text: 'Draft not found' }), el('p', { text: ex.message }), el('p', {}, el('a', { href: '/zine-creator', text: '← Back to drafts' })));
      return;
    }
    document.getElementById('zine-editor').hidden = false;
    titleInput.value = title;
    document.title = title + ' · Zine Creator · Patchwork';
    buildTools();
    render();
    setStatus('All changes saved.');
    window.addEventListener('resize', fitStage);
  }

  // ---- changes, undo, saving ----
  // Call before changing the zine; `merge` groups quick repeated changes (like
  // dragging or typing) into one undo step.
  var lastMergeKey = null;
  function remember(mergeKey) {
    if (mergeKey && mergeKey === lastMergeKey) return;
    lastMergeKey = mergeKey || null;
    history.push(JSON.stringify({ zine: zine, cur: cur }));
    if (history.length > 60) history.shift();
    future = [];
  }
  function changed() {
    dirty = true;
    setStatus('Saving soon…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 900);
    render();
  }
  function restore(snapshot) {
    var s = JSON.parse(snapshot);
    zine = s.zine;
    cur = Math.min(s.cur, zine.pages.length - 1);
    selectedId = null;
    lastMergeKey = null;
    changed();
  }
  function undo() {
    if (!history.length) return;
    future.push(JSON.stringify({ zine: zine, cur: cur }));
    restore(history.pop());
    setStatus('Undone. Saving soon…');
  }
  function redo() {
    if (!future.length) return;
    history.push(JSON.stringify({ zine: zine, cur: cur }));
    restore(future.pop());
  }

  async function save() {
    if (saving) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 500);
      return;
    }
    saving = true;
    dirty = false;
    setStatus('Saving…');
    try {
      await pw.api('/api/zines/' + draftId, { method: 'PUT', body: { title: titleInput.value, data: zine } });
      setStatus(dirty ? 'Saving soon…' : 'All changes saved.');
    } catch (ex) {
      dirty = true;
      setStatus('Couldn’t save: ' + ex.message + ' Trying again soon.');
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 5000);
    }
    saving = false;
  }
  function setStatus(t) {
    statusEl.textContent = t;
  }
  window.addEventListener('beforeunload', function (e) {
    if (dirty || saving) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  titleInput.addEventListener('input', function () {
    document.title = (titleInput.value || 'Untitled zine') + ' · Zine Creator · Patchwork';
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 900);
    setStatus('Saving soon…');
  });

  // ---- adding things ----
  function add(props) {
    remember();
    var e = Object.assign({ id: uid(), x: 150, y: 150, w: 150, h: 150, rot: 0, opacity: 1 }, props);
    // Place new things near the middle of the page, a little apart from each other.
    var n = page().elements.length % 6;
    e.x = Math.round((PAGE_W - e.w) / 2 + (n - 3) * 20);
    e.y = Math.round((PAGE_H - e.h) / 3 + n * 20);
    page().elements.push(e);
    selectedId = e.id;
    changed();
    focusSelected();
  }

  function addText(kind) {
    var p = TEXT_PRESETS[kind];
    add({ type: 'text', text: p.text, size: p.size, bold: !!p.bold, italic: !!p.italic, font: 'dm-sans', align: 'left', textColor: '#2d502a', w: p.w, h: p.h });
  }

  function addImage(src, alt) {
    loadImage(src).then(function (img) {
      var scale = Math.min(1, 260 / Math.max(img.naturalWidth, img.naturalHeight));
      add({ type: 'image', src: src, alt: alt || '', w: Math.round(img.naturalWidth * scale), h: Math.round(img.naturalHeight * scale) });
    });
  }

  function toolButton(label, onclick, picture) {
    return el('button', { type: 'button', class: picture ? 'zine-pic-btn' : '', onclick: onclick, 'aria-label': picture ? 'Add ' + label : null }, [
      picture ? el('img', { src: picture, alt: '', loading: 'lazy' }) : null,
      picture ? el('span', { class: 'visually-hidden', text: label }) : label,
    ]);
  }

  function buildTools() {
    document.querySelectorAll('[data-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        addText(b.dataset.add);
      });
    });
    var shapes = document.getElementById('zine-shapes');
    Object.keys(PATHS.shape).forEach(function (k) {
      shapes.appendChild(
        toolButton(PATHS.shape[k].label, function () {
          add({ type: 'shape', kind: k, color: PATHS.shape[k].color, w: 160, h: 160 });
        })
      );
    });
    var arrows = document.getElementById('zine-arrows');
    Object.keys(PATHS.arrow).forEach(function (k) {
      arrows.appendChild(
        toolButton(PATHS.arrow[k].label, function () {
          add({ type: 'arrow', kind: k, color: '#2d502a', w: 200, h: 100 });
        })
      );
    });
    var bubbles = document.getElementById('zine-bubbles');
    Object.keys(PATHS.bubble).forEach(function (k) {
      bubbles.appendChild(
        toolButton(PATHS.bubble[k].label, function () {
          add({
            type: 'bubble', kind: k, color: '#ffffff', w: 260, h: 220,
            text: 'Hello!', size: 24, font: 'dm-sans', align: 'center', bold: false, italic: false, textColor: '#2c2a26',
          });
        })
      );
    });
    var libBox = document.getElementById('zine-library');
    library.forEach(function (g) {
      libBox.appendChild(
        el('details', {}, [
          el('summary', { text: g.label }),
          el(
            'div',
            { class: 'zine-pic-grid' },
            g.items.map(function (item) {
              return toolButton(item.label, function () {
                addImage(item.src, item.label);
              }, item.src);
            })
          ),
        ])
      );
    });

    var upload = document.getElementById('zine-upload');
    var upErr = document.getElementById('zine-upload-error');
    upload.addEventListener('change', async function () {
      if (!upload.files[0]) return;
      upErr.textContent = 'Uploading…';
      var form = new FormData();
      form.append('image', upload.files[0]);
      try {
        var d = await pw.api('/api/zines/' + draftId + '/images', { method: 'POST', body: form });
        upErr.textContent = '';
        addImage(d.url, '');
      } catch (ex) {
        upErr.textContent = ex.message;
      }
      upload.value = '';
    });

    document.getElementById('zine-undo').addEventListener('click', undo);
    document.getElementById('zine-redo').addEventListener('click', redo);
    document.getElementById('zine-add-page').addEventListener('click', function () {
      if (zine.pages.length >= 12) return alert('A zine can have up to 12 pages.');
      remember();
      zine.pages.splice(cur + 1, 0, { background: page().background, elements: [] });
      cur++;
      selectedId = null;
      changed();
    });
    document.getElementById('zine-delete-page').addEventListener('click', function () {
      if (zine.pages.length === 1) return alert('A zine needs at least one page.');
      if (page().elements.length && !confirm('Delete page ' + (cur + 1) + ' and everything on it? You can press Undo to bring it back.')) return;
      remember();
      zine.pages.splice(cur, 1);
      cur = Math.min(cur, zine.pages.length - 1);
      selectedId = null;
      changed();
    });
    document.getElementById('zine-page-left').addEventListener('click', function () {
      movePage(-1);
    });
    document.getElementById('zine-zoom-in').addEventListener('click', function () {
      setZoom(1);
    });
    document.getElementById('zine-zoom-out').addEventListener('click', function () {
      setZoom(-1);
    });
    document.getElementById('zine-zoom-fit').addEventListener('click', function () {
      zoom = null;
      fitStage();
    });
    document.getElementById('zine-page-right').addEventListener('click', function () {
      movePage(1);
    });
    document.getElementById('zine-download').addEventListener('click', downloadPage);
    document.getElementById('zine-publish').addEventListener('click', openPublish);
  }

  function movePage(dir) {
    var to = cur + dir;
    if (to < 0 || to >= zine.pages.length) return;
    remember();
    var p = zine.pages.splice(cur, 1)[0];
    zine.pages.splice(to, 0, p);
    cur = to;
    changed();
  }

  // ---- drawing the editor ----
  // zoom: null means "fit the page to the space"; otherwise a size, 1 = 100%.
  var ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];
  var zoom = null;
  function fitScale() {
    return Math.min(1, wrapEl.clientWidth / PAGE_W);
  }
  function fitStage() {
    var scale = zoom || fitScale();
    var zoomed = scale > fitScale() + 0.001;
    canvasEl.style.transform = 'scale(' + scale + ')';
    wrapEl.classList.toggle('zoomed', zoomed);
    wrapEl.style.height = zoomed ? '' : PAGE_H * scale + 'px';
    if (zoomed) wrapEl.style.setProperty('--page-h', PAGE_H * scale + 'px');
    canvasEl.dataset.scale = scale;
    document.getElementById('zine-zoom-level').textContent = 'Zoom ' + Math.round(scale * 100) + '%';
    document.getElementById('zine-zoom-out').disabled = scale <= ZOOMS[0];
    document.getElementById('zine-zoom-in').disabled = scale >= ZOOMS[ZOOMS.length - 1];
    document.getElementById('zine-zoom-fit').disabled = !zoom;
  }
  function setZoom(dir) {
    var now = zoom || fitScale();
    var next = dir > 0
      ? ZOOMS.filter(function (z) { return z > now + 0.001; })[0]
      : ZOOMS.filter(function (z) { return z < now - 0.001; }).pop();
    if (!next) return;
    zoom = next;
    fitStage();
  }

  function render() {
    var hadFocus = document.activeElement && document.activeElement.classList.contains('zine-el');
    canvasEl.style.background = page().background;
    canvasEl.setAttribute('aria-label', 'Page ' + (cur + 1) + ' of ' + zine.pages.length);
    canvasEl.replaceChildren.apply(
      canvasEl,
      page().elements.map(function (e) {
        return elementNode(e, e.id === selectedId);
      })
    );
    fitStage();
    renderPages();
    renderProps();
    document.getElementById('zine-undo').disabled = !history.length;
    document.getElementById('zine-redo').disabled = !future.length;
    document.getElementById('zine-page-left').disabled = cur === 0;
    document.getElementById('zine-page-right').disabled = cur === zine.pages.length - 1;
    if (hadFocus) focusSelected();
  }

  function focusSelected() {
    var n = selectedId && canvasEl.querySelector('[data-id="' + selectedId + '"]');
    if (n) n.focus({ preventScroll: false });
  }

  function renderPages() {
    var list = document.getElementById('zine-page-list');
    list.replaceChildren.apply(
      list,
      zine.pages.map(function (p, i) {
        return el(
          'li',
          {},
          el('button', {
            type: 'button',
            class: 'zine-page-btn' + (i === cur ? ' current' : ''),
            'aria-current': i === cur ? 'true' : null,
            text: 'Page ' + (i + 1),
            onclick: function () {
              cur = i;
              selectedId = null;
              lastMergeKey = null;
              render();
            },
          })
        );
      })
    );
  }

  // ---- the properties panel ----
  function field(label, input, id) {
    input.id = id;
    return el('div', { class: 'zine-field' }, [el('label', { for: id, text: label }), input]);
  }
  function numberInput(value, min, max, step, onchange, key) {
    var i = el('input', { type: 'number', value: String(Math.round(value * 10) / 10), min: String(min), max: String(max), step: String(step || 1) });
    i.addEventListener('input', function () {
      var v = Number(i.value);
      if (i.value === '' || isNaN(v)) return;
      remember(key);
      onchange(clamp(v, min, max));
      changed();
    });
    return i;
  }
  function rangeInput(value, min, max, step, onchange, key) {
    var i = el('input', { type: 'range', value: String(value), min: String(min), max: String(max), step: String(step) });
    i.addEventListener('input', function () {
      remember(key);
      onchange(Number(i.value));
      changed();
    });
    return i;
  }
  function colorInput(value, onchange, key) {
    var i = el('input', { type: 'color', value: value });
    i.addEventListener('input', function () {
      remember(key);
      onchange(i.value);
      changed();
    });
    return i;
  }
  function selectInput(options, value, onchange) {
    var s = el(
      'select',
      {},
      Object.keys(options).map(function (k) {
        return el('option', { value: k, text: options[k], selected: k === value ? 'selected' : null });
      })
    );
    s.addEventListener('change', function () {
      remember();
      onchange(s.value);
      changed();
    });
    return s;
  }
  function checkbox(label, value, onchange, id) {
    var i = el('input', { type: 'checkbox', id: id });
    i.checked = !!value;
    i.addEventListener('change', function () {
      remember();
      onchange(i.checked);
      changed();
    });
    return el('label', { class: 'check', for: id }, [i, ' ' + label]);
  }

  // Keeps the panel's inputs in place while the user types in them: only
  // rebuild it when the selection changes.
  var propsFor = null;
  // Trimming one side keeps the rest of the picture where it is on the page,
  // at the same size, so the box shrinks or grows by the part trimmed.
  function setCrop(e, side, value) {
    var c = cropOf(e).slice();
    var horizontal = side === 0 || side === 2;
    var full = horizontal ? (e.w * 100) / (100 - c[0] - c[2]) : (e.h * 100) / (100 - c[1] - c[3]);
    var change = value - c[side];
    c[side] = value;
    if (horizontal) {
      e.w = Math.max(10, Math.round((full * (100 - c[0] - c[2])) / 100));
      if (side === 0) e.x = Math.round(e.x + (full * change) / 100);
    } else {
      e.h = Math.max(10, Math.round((full * (100 - c[1] - c[3])) / 100));
      if (side === 1) e.y = Math.round(e.y + (full * change) / 100);
    }
    if (c.some(Boolean)) e.crop = c;
    else delete e.crop;
  }
  function cropFields(e, k) {
    var c = cropOf(e);
    var names = ['left', 'top', 'right', 'bottom'];
    var order = [1, 3, 0, 2]; // top, bottom, left, right reads more naturally
    var reset = el('button', { type: 'button', class: 'btn-secondary', text: 'Undo crop' });
    reset.disabled = !e.crop;
    reset.addEventListener('click', function () {
      remember();
      [0, 1, 2, 3].forEach(function (side) {
        setCrop(e, side, 0);
      });
      propsFor = null;
      changed();
    });
    return el('fieldset', { class: 'zine-crop' }, [
      el('legend', { text: 'Crop (trim the edges)' }),
      el(
        'div',
        { class: 'zine-grid2' },
        order.map(function (side) {
          return field(
            'Trim ' + names[side] + ' (%)',
            rangeInput(c[side], 0, 45, 1, function (v) {
              setCrop(e, side, v);
            }, k('crop' + side)),
            'zp-crop-' + names[side]
          );
        })
      ),
      reset,
    ]);
  }

  function renderProps() {
    var e = selected();
    var key = (e ? e.id : 'page') + ':' + cur;
    if (propsFor === key && propsEl.contains(document.activeElement)) return;
    propsFor = key;
    var parts = [];
    if (!e) {
      parts.push(el('h2', { class: 'zine-panel-title', text: 'Page ' + (cur + 1) }));
      parts.push(el('p', { class: 'muted small', text: 'Nothing chosen. Click something on the page (or Tab to it) to change it.' }));
      parts.push(
        field('Page colour', colorInput(page().background, function (v) {
          page().background = v;
        }, 'bg'), 'zp-bg')
      );
      propsEl.replaceChildren.apply(propsEl, parts);
      return;
    }
    parts.push(el('h2', { class: 'zine-panel-title', text: describe(e).split(':')[0] }));
    var id = e.id;
    var k = function (n) {
      return n + ':' + id;
    };
    if (e.type === 'text' || e.type === 'bubble') {
      var ta = el('textarea', { rows: '4', maxlength: '2000' });
      ta.value = e.text;
      ta.addEventListener('input', function () {
        remember(k('text'));
        e.text = ta.value;
        changed();
      });
      parts.push(field('Words', ta, 'zp-text'));
      parts.push(field('Font', selectInput(Object.keys(FONTS).reduce(function (o, f) {
        o[f] = FONTS[f].label;
        return o;
      }, {}), e.font, function (v) {
        e.font = v;
      }), 'zp-font'));
      parts.push(field('Text size', numberInput(e.size, 8, 200, 1, function (v) {
        e.size = v;
      }, k('size')), 'zp-size'));
      parts.push(field('Line up text', selectInput({ left: 'Left', center: 'Centre', right: 'Right' }, e.align, function (v) {
        e.align = v;
      }), 'zp-align'));
      parts.push(el('div', { class: 'zine-checks' }, [
        checkbox('Bold', e.bold, function (v) {
          e.bold = v;
        }, 'zp-bold'),
        checkbox('Italic', e.italic, function (v) {
          e.italic = v;
        }, 'zp-italic'),
      ]));
      parts.push(field('Text colour', colorInput(e.textColor, function (v) {
        e.textColor = v;
      }, k('tc')), 'zp-tc'));
    }
    if (e.type === 'shape' || e.type === 'arrow' || e.type === 'bubble') {
      parts.push(field(e.type === 'arrow' ? 'Arrow colour' : 'Fill colour', colorInput(e.color, function (v) {
        e.color = v;
      }, k('c')), 'zp-color'));
    }
    if (e.type === 'image') {
      var alt = el('input', { maxlength: '200' });
      alt.value = e.alt || '';
      alt.addEventListener('input', function () {
        remember(k('alt'));
        e.alt = alt.value;
        changed();
      });
      parts.push(field('Describe this picture', alt, 'zp-alt'));
      parts.push(cropFields(e, k));
    }
    parts.push(el('div', { class: 'zine-grid2' }, [
      field('Width', numberInput(e.w, 10, 1600, 1, function (v) {
        if (e.type === 'image') e.h = Math.round((e.h * v) / e.w);
        e.w = v;
      }, k('w')), 'zp-w'),
      field('Height', numberInput(e.h, 10, 2000, 1, function (v) {
        if (e.type === 'image') e.w = Math.round((e.w * v) / e.h);
        e.h = v;
      }, k('h')), 'zp-h'),
      field('From left', numberInput(e.x, -800, 1600, 1, function (v) {
        e.x = v;
      }, k('x')), 'zp-x'),
      field('From top', numberInput(e.y, -1000, 2000, 1, function (v) {
        e.y = v;
      }, k('y')), 'zp-y'),
    ]));
    parts.push(field('Turn (degrees)', rangeInput(e.rot, -180, 180, 1, function (v) {
      e.rot = v;
    }, k('rot')), 'zp-rot'));
    parts.push(field('See-through', rangeInput(Math.round((1 - e.opacity) * 100), 0, 90, 5, function (v) {
      e.opacity = 1 - v / 100;
    }, k('op')), 'zp-op'));
    parts.push(el('div', { class: 'zine-prop-buttons' }, [
      el('button', { type: 'button', class: 'btn-secondary', text: 'Bring forward', onclick: function () { layer(1); } }),
      el('button', { type: 'button', class: 'btn-secondary', text: 'Send back', onclick: function () { layer(-1); } }),
      el('button', { type: 'button', class: 'btn-secondary', text: 'Copy', onclick: duplicate }),
      el('button', { type: 'button', class: 'link-btn danger', text: 'Delete', onclick: removeSelected }),
    ]));
    propsEl.replaceChildren.apply(propsEl, parts);
  }

  function layer(dir) {
    var els = page().elements;
    var i = els.indexOf(selected());
    var j = i + dir;
    if (i < 0 || j < 0 || j >= els.length) return;
    remember();
    els.splice(j, 0, els.splice(i, 1)[0]);
    propsFor = null;
    changed();
    focusSelected();
  }
  function duplicate() {
    var e = selected();
    if (!e) return;
    remember();
    var c = JSON.parse(JSON.stringify(e));
    c.id = uid();
    c.x += 20;
    c.y += 20;
    page().elements.push(c);
    selectedId = c.id;
    changed();
    focusSelected();
  }
  function removeSelected() {
    var e = selected();
    if (!e) return;
    remember();
    page().elements.splice(page().elements.indexOf(e), 1);
    selectedId = null;
    changed();
    canvasEl.focus();
  }
  canvasEl.tabIndex = -1;

  // ---- choosing, dragging and resizing with a mouse, pen or finger ----
  var drag = null;
  canvasEl.addEventListener('pointerdown', function (ev) {
    var node = ev.target.closest('.zine-el');
    if (!node) {
      if (selectedId) {
        selectedId = null;
        render();
      }
      return;
    }
    var id = node.dataset.id;
    if (selectedId !== id) {
      selectedId = id;
      lastMergeKey = null;
      render();
      node = canvasEl.querySelector('[data-id="' + id + '"]');
    }
    var e = selected();
    var scale = Number(canvasEl.dataset.scale) || 1;
    drag = {
      id: id,
      mode: ev.target.dataset.handle === 'resize' ? 'resize' : 'move',
      startX: ev.clientX,
      startY: ev.clientY,
      x: e.x,
      y: e.y,
      w: e.w,
      h: e.h,
      scale: scale,
      moved: false,
    };
    canvasEl.setPointerCapture(ev.pointerId);
    node.focus({ preventScroll: true });
    ev.preventDefault();
  });
  canvasEl.addEventListener('pointermove', function (ev) {
    if (!drag) return;
    var e = selected();
    if (!e) return;
    var dx = (ev.clientX - drag.startX) / drag.scale;
    var dy = (ev.clientY - drag.startY) / drag.scale;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    if (!drag.moved) remember('drag:' + drag.id + ':' + drag.startX + ':' + drag.startY);
    drag.moved = true;
    if (drag.mode === 'move') {
      e.x = Math.round(drag.x + dx);
      e.y = Math.round(drag.y + dy);
    } else {
      e.w = Math.round(clamp(drag.w + dx, 10, 1600));
      e.h = e.type === 'image' ? Math.round((drag.h * e.w) / drag.w) : Math.round(clamp(drag.h + dy, 10, 2000));
    }
    var node = canvasEl.querySelector('[data-id="' + e.id + '"]');
    // While dragging, move the existing element instead of redrawing everything.
    if (node && drag.mode === 'move') {
      node.style.left = e.x + 'px';
      node.style.top = e.y + 'px';
    } else {
      render();
      var n2 = canvasEl.querySelector('[data-id="' + e.id + '"]');
      if (n2) n2.focus({ preventScroll: true });
    }
  });
  function endDrag() {
    if (drag && drag.moved) {
      propsFor = null;
      changed();
    }
    drag = null;
  }
  canvasEl.addEventListener('pointerup', endDrag);
  canvasEl.addEventListener('pointercancel', endDrag);

  // ---- keyboard ----
  canvasEl.addEventListener('focusin', function (ev) {
    var node = ev.target.closest('.zine-el');
    if (node && node.dataset.id !== selectedId && !drag) {
      selectedId = node.dataset.id;
      lastMergeKey = null;
      render();
    }
  });
  canvasEl.addEventListener('keydown', function (ev) {
    var e = selected();
    if (!e || !ev.target.classList.contains('zine-el')) return;
    var step = ev.shiftKey ? 20 : 5;
    var moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[ev.key]) {
      ev.preventDefault();
      remember('key:' + e.id);
      e.x += moves[ev.key][0];
      e.y += moves[ev.key][1];
      changed();
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      removeSelected();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      var first = propsEl.querySelector('textarea, input, select');
      if (first) first.focus();
    } else if (ev.key === 'Escape') {
      selectedId = null;
      render();
      canvasEl.focus();
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (!zine || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 'z') return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return; // let text boxes undo their own typing
    ev.preventDefault();
    if (ev.shiftKey) redo();
    else undo();
  });

  // ======================= download and post =======================
  function safeName(s) {
    return (s || 'zine').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'zine';
  }

  async function downloadPage() {
    var btn = document.getElementById('zine-download');
    btn.disabled = true;
    setStatus('Making a picture of page ' + (cur + 1) + '…');
    try {
      var blob = await canvasBlob(await drawPage(page()));
      var a = el('a', { href: URL.createObjectURL(blob), download: safeName(titleInput.value) + '-page-' + (cur + 1) + '.png' });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setStatus('Page ' + (cur + 1) + ' downloaded as a picture.');
    } catch (ex) {
      setStatus('Couldn’t make the picture: ' + ex.message);
    }
    btn.disabled = false;
  }

  var dialog = document.getElementById('zine-publish-dialog');
  var pubForm = document.getElementById('zine-publish-form');
  var pubErr = document.getElementById('zine-publish-error');

  // The zine's words, page by page, for people who can't see the pictures.
  function zineWords() {
    return zine.pages
      .map(function (p, i) {
        var words = p.elements
          .slice()
          .sort(function (a, b) {
            return a.y - b.y || a.x - b.x;
          })
          .map(function (e) {
            if (e.type === 'text' || e.type === 'bubble') return (e.text || '').trim();
            if (e.type === 'image' && e.alt && !/^(Blue|Green|Pink|Yellow).*Button|^Washi|^Patchy Icon/.test(e.alt)) return '[Picture: ' + e.alt.trim() + ']';
            return '';
          })
          .filter(Boolean);
        return words.length ? 'Page ' + (i + 1) + ':\n' + words.join('\n') : '';
      })
      .filter(Boolean)
      .join('\n\n');
  }

  function openPublish() {
    if (zine.pages.length > MAX_POST_PAGES) {
      if (!confirm('Posts can show up to ' + MAX_POST_PAGES + ' pages, and this zine has ' + zine.pages.length + '. Only pages 1 to ' + MAX_POST_PAGES + ' will be posted. You can download the other pages as pictures. Carry on?')) return;
    }
    pubErr.textContent = '';
    document.getElementById('zine-post-title').value = titleInput.value || 'My zine';
    document.getElementById('zine-post-body').value = zineWords();
    var n = Math.min(zine.pages.length, MAX_POST_PAGES);
    document.getElementById('zine-publish-pages').textContent =
      'Your zine will be posted as ' + n + (n === 1 ? ' picture' : ' pictures') + ', one for each page. Your draft stays here.';
    var boxes = pubForm.querySelectorAll('input[name=tags]');
    function limitTags() {
      var ticked = pubForm.querySelectorAll('input[name=tags]:checked').length;
      boxes.forEach(function (b) {
        b.disabled = !b.checked && ticked >= 3;
      });
    }
    boxes.forEach(function (b) {
      b.onchange = limitTags;
    });
    limitTags();
    dialog.showModal();
    document.getElementById('zine-post-title').focus();
  }
  document.getElementById('zine-publish-cancel').addEventListener('click', function () {
    dialog.close();
  });

  pubForm.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var go = document.getElementById('zine-publish-go');
    if (!pubForm.querySelector('input[name=tags]:checked')) {
      pubErr.textContent = 'Please pick at least one tag.';
      return;
    }
    go.disabled = true;
    pubErr.textContent = 'Making pictures of your pages…';
    try {
      await save();
      var form = new FormData(pubForm);
      var pages = zine.pages.slice(0, MAX_POST_PAGES);
      for (var i = 0; i < pages.length; i++) {
        var blob = await canvasBlob(await drawPage(pages[i]));
        form.append('images', blob, safeName(titleInput.value) + '-page-' + (i + 1) + '.png');
      }
      pubErr.textContent = 'Posting…';
      var d = await pw.api('/api/posts', { method: 'POST', body: form });
      dirty = false;
      location.href = '/post/' + d.id;
    } catch (ex) {
      pubErr.textContent = ex.message;
      go.disabled = false;
    }
  });
})();
