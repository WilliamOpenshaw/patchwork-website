// Admin content editor: lists every editable field, grouped by page.
(function () {
  var el = pw.el;
  var note = document.getElementById('editor-note');
  var body = document.getElementById('editor-body');
  var nav = document.getElementById('editor-nav');
  var list = document.getElementById('editor-fields');
  var dirty = new Set();

  var BIG = { rich: 14, cards: 30, glossary: 14, lines: 10, longtext: 3 };
  var PREVIEWABLE = { rich: 1, cards: 1, glossary: 1, lines: 1 };

  window.addEventListener('beforeunload', function (e) {
    if (dirty.size) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function statusText(f) {
    return f.edited ? 'Edited' + (f.updated_by ? ' by @' + f.updated_by : '') + ' · ' + pw.when(f.updated_at) : 'Original wording';
  }

  function uploadPicture() {
    return new Promise(function (resolve, reject) {
      var input = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/gif,image/webp' });
      input.addEventListener('change', async function () {
        if (!input.files[0]) return;
        var fd = new FormData();
        fd.append('image', input.files[0]);
        try {
          resolve(await pw.api('/api/admin/content-image', { method: 'POST', body: fd }));
        } catch (ex) {
          reject(ex);
        }
      });
      input.click();
    });
  }

  function fieldCard(f) {
    var isImage = f.type === 'image';
    var input;
    if (BIG[f.type]) {
      input = el('textarea', { id: 'f-' + f.key, rows: String(BIG[f.type]), maxlength: String(f.max), spellcheck: 'true' });
    } else {
      input = el('input', { id: 'f-' + f.key, maxlength: String(f.max), type: isImage || f.type === 'url' || f.type === 'instagram' ? 'url' : 'text' });
      if (isImage) input.type = 'text';
    }
    input.value = f.value;
    if (f.lang) input.lang = f.lang;

    var status = el('p', { class: 'field-status muted', text: statusText(f) });
    var msg = el('p', { class: 'form-error', role: 'status' });
    var preview = el('div', { class: 'field-preview', hidden: true });
    var historyBox = el('div', { class: 'field-history', hidden: true });
    var img = isImage ? el('img', { class: 'field-image', src: f.value, alt: 'Current picture' }) : null;

    var saveBtn = el('button', { type: 'button', class: 'btn-primary', text: 'Save', disabled: true });
    var resetBtn = el('button', { type: 'button', class: 'btn-secondary', text: 'Reset to original', hidden: !f.edited });

    function markDirty() {
      var changed = input.value !== f.value;
      saveBtn.disabled = !changed;
      card.classList.toggle('is-dirty', changed);
      if (changed) dirty.add(f.key);
      else dirty.delete(f.key);
    }
    input.addEventListener('input', markDirty);

    function applySaved(value, edited) {
      f.value = value;
      f.edited = edited;
      f.updated_by = edited && pw.me ? pw.me.username : null;
      f.updated_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      input.value = value;
      if (img) img.src = value;
      status.textContent = statusText(f);
      resetBtn.hidden = !edited;
      markDirty();
      if (!historyBox.hidden) loadHistory();
    }

    async function save() {
      msg.textContent = '';
      saveBtn.disabled = true;
      try {
        await pw.api('/api/admin/content/' + encodeURIComponent(f.key), { method: 'PUT', body: { value: input.value } });
        applySaved(input.value, input.value !== f.default);
        flash(msg, 'Saved ✓');
      } catch (ex) {
        msg.textContent = ex.message;
        markDirty();
      }
    }
    saveBtn.addEventListener('click', save);

    resetBtn.addEventListener('click', async function () {
      if (!confirm('Put back the original wording for “' + f.label + '”? You can still find your version in History.')) return;
      try {
        var d = await pw.api('/api/admin/content/' + encodeURIComponent(f.key), { method: 'DELETE' });
        applySaved(d.value, false);
        flash(msg, 'Reset to original ✓');
      } catch (ex) {
        msg.textContent = ex.message;
      }
    });

    async function loadHistory() {
      historyBox.replaceChildren(el('p', { class: 'muted', text: 'Loading…' }));
      try {
        var d = await pw.api('/api/admin/content/' + encodeURIComponent(f.key) + '/history');
        historyBox.replaceChildren();
        if (!d.history.length) historyBox.appendChild(el('p', { class: 'muted', text: 'No changes yet. This is still the original wording.' }));
        d.history.forEach(function (h, i) {
          var text = h.value === null ? '(reset to original)' : h.value;
          historyBox.appendChild(
            el('div', { class: 'history-item' }, [
              el('p', { class: 'muted' }, [
                (i === 0 ? 'Current · ' : '') + pw.when(h.edited_at) + (h.username ? ' by @' + h.username : ''),
              ]),
              el('pre', { text: text.length > 400 ? text.slice(0, 400) + '…' : text }),
              i === 0
                ? null
                : el('button', {
                    type: 'button',
                    class: 'link-btn',
                    text: 'Restore this version',
                    onclick: async function () {
                      try {
                        var r = await pw.api('/api/admin/content-history/' + h.id + '/restore', { method: 'POST' });
                        applySaved(r.value, h.value !== null && r.value !== f.default);
                        flash(msg, 'Restored ✓');
                      } catch (ex) {
                        msg.textContent = ex.message;
                      }
                    },
                  }),
            ])
          );
        });
      } catch (ex) {
        historyBox.replaceChildren(el('p', { class: 'form-error', text: ex.message }));
      }
    }

    var buttons = [saveBtn];
    if (PREVIEWABLE[f.type]) {
      buttons.push(
        el('button', {
          type: 'button',
          class: 'btn-secondary',
          text: 'Preview',
          onclick: async function () {
            try {
              var d = await pw.api('/api/admin/content-preview', { method: 'POST', body: { key: f.key, value: input.value } });
              // The server builds this HTML from the text with everything escaped.
              var wrap = f.type === 'lines' ? '<ul class="team-grid">' + d.html + '</ul>' : f.type === 'glossary' ? '<dl class="glossary">' + d.html + '</dl>' : d.html;
              preview.innerHTML = '<p class="preview-label">Preview (not saved yet)</p>' + wrap;
              preview.hidden = false;
            } catch (ex) {
              msg.textContent = ex.message;
            }
          },
        })
      );
    }
    if (f.type === 'rich' || f.type === 'cards') {
      buttons.push(
        el('button', {
          type: 'button',
          class: 'btn-secondary',
          text: 'Insert picture',
          onclick: async function () {
            try {
              var d = await uploadPicture();
              var desc = prompt('Describe the picture in a few words (read aloud to people who can’t see it):', '') || 'Picture';
              var tag = '\n![' + desc.replace(/[\[\]]/g, '') + '](' + d.url + ')\n';
              var pos = input.selectionStart || input.value.length;
              input.value = input.value.slice(0, pos) + tag + input.value.slice(pos);
              markDirty();
              flash(msg, 'Picture added. Click Save to publish it.');
            } catch (ex) {
              msg.textContent = ex.message;
            }
          },
        })
      );
    }
    if (isImage) {
      buttons.push(
        el('button', {
          type: 'button',
          class: 'btn-secondary',
          text: 'Upload new picture',
          onclick: async function () {
            try {
              var d = await uploadPicture();
              input.value = d.url;
              img.src = d.url;
              markDirty();
              await save();
            } catch (ex) {
              msg.textContent = ex.message;
            }
          },
        })
      );
    }
    buttons.push(
      resetBtn,
      el('button', {
        type: 'button',
        class: 'link-btn',
        text: 'History',
        onclick: function () {
          historyBox.hidden = !historyBox.hidden;
          if (!historyBox.hidden) loadHistory();
        },
      })
    );

    var card = el('div', { class: 'card field', id: 'field-' + slug(f.key) }, [
      el('label', { for: 'f-' + f.key, class: 'field-label', text: f.label }),
      f.help ? el('p', { class: 'field-help muted', text: f.help }) : null,
      status,
      img,
      isImage ? el('details', { class: 'field-advanced' }, [el('summary', { text: 'Picture address' }), input]) : input,
      el('div', { class: 'field-actions' }, buttons),
      msg,
      preview,
      historyBox,
    ]);
    return card;
  }

  function flash(node, text) {
    node.classList.add('ok');
    node.textContent = text;
    setTimeout(function () {
      if (node.textContent === text) {
        node.textContent = '';
        node.classList.remove('ok');
      }
    }, 4000);
  }

  async function load() {
    var user = await pw.ready;
    if (!pw.isAdmin(user)) {
      note.textContent = 'Only admins can edit site content.';
      return;
    }
    var data = await pw.api('/api/admin/content');
    note.textContent = 'Signed in as @' + user.username + '.';
    body.hidden = false;

    var groups = [];
    var byGroup = {};
    data.fields.forEach(function (f) {
      if (!byGroup[f.group]) {
        byGroup[f.group] = { name: f.group, page: f.page, fields: [] };
        groups.push(byGroup[f.group]);
      }
      byGroup[f.group].fields.push(f);
    });

    groups.forEach(function (g) {
      var id = 'group-' + slug(g.name);
      var edited = g.fields.filter(function (f) {
        return f.edited;
      }).length;
      nav.appendChild(el('a', { href: '#' + id }, [g.name, edited ? el('span', { class: 'badge', text: String(edited) }) : null]));
      list.appendChild(
        el('section', { class: 'field-group', id: id }, [
          el('div', { class: 'group-head' }, [
            el('h2', { text: g.name }),
            el('a', { href: g.page, target: '_blank', rel: 'noopener', text: 'View page ↗' }),
          ]),
        ].concat(g.fields.map(fieldCard)))
      );
    });
  }

  load().catch(function (ex) {
    note.textContent = ex.message;
  });
})();
