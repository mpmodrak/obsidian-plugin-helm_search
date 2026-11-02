
/* ====================================================================== */
/* The launcher window                                                     */
/* ====================================================================== */

const FILE_LIKE = ['file', 'heading', 'task'];

/* A small Markdown-to-DOM renderer, used for Reading mode only when Obsidian's
 * own renderer is not available or fails. It covers what a preview needs:
 * headings, lists, task boxes, quotes and callouts, code, rules, bold, italic,
 * inline code, highlights, links and wikilinks. No HTML is ever inserted. */
function miniInline(parent, text) {
  const re = /(\*\*[^*]+\*\*|__[^_]+__|==[^=]+==|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_|!?\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    const t = m[0];
    if (t.startsWith('**') || t.startsWith('__')) parent.appendChild(el('strong', null, t.slice(2, -2)));
    else if (t.startsWith('==')) parent.appendChild(el('mark', null, t.slice(2, -2)));
    else if (t.startsWith('`')) parent.appendChild(el('code', null, t.slice(1, -1)));
    else if (t.startsWith('![[') || t.startsWith('[[')) {
      const inner = t.replace(/^!?\[\[|\]\]$/g, '');
      const bar = inner.indexOf('|');
      parent.appendChild(el('a', 'internal-link', bar >= 0 ? inner.slice(bar + 1) : inner));
    } else if (t.startsWith('[')) {
      const close = t.indexOf('](');
      parent.appendChild(el('a', 'external-link', t.slice(1, close)));
    } else parent.appendChild(el('em', null, t.slice(1, -1)));
    last = m.index + t.length;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}
function miniMarkdown(text) {
  const root = document.createElement('div');
  const lines = String(text).split('\n');
  let i = 0;
  let list = null;
  let listType = '';
  const endList = () => { list = null; listType = ''; };
  while (i < lines.length) {
    const ln = lines[i];
    if (/^```/.test(ln)) {
      const code = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
      i++;
      const pre = el('pre');
      pre.appendChild(el('code', null, code.join('\n')));
      root.appendChild(pre);
      endList();
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(ln);
    if (h) {
      const n = el('h' + h[1].length);
      miniInline(n, h[2]);
      root.appendChild(n);
      endList();
      i++;
      continue;
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(ln)) {
      root.appendChild(el('hr'));
      endList();
      i++;
      continue;
    }
    if (/^>/.test(ln)) {
      const q = el('blockquote');
      while (i < lines.length && /^>/.test(lines[i])) {
        const body = lines[i].replace(/^>\s?/, '');
        const call = /^\[!([a-z]+)\]\s*(.*)$/i.exec(body);
        const p = el('div');
        if (call) {
          q.classList.add('callout');
          p.className = 'callout-title';
          p.textContent = call[2] || call[1];
        } else {
          const bullet = /^[-*+]\s+(.*)$/.exec(body);
          if (bullet) {
            p.appendChild(document.createTextNode('• '));
            miniInline(p, bullet[1]);
          } else miniInline(p, body);
        }
        q.appendChild(p);
        i++;
      }
      root.appendChild(q);
      endList();
      continue;
    }
    const li = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(ln);
    if (li) {
      const type = /\d/.test(li[2]) ? 'ol' : 'ul';
      if (!list || listType !== type) {
        list = el(type);
        listType = type;
        root.appendChild(list);
      }
      const item = el('li');
      const task = /^\[([ xX])\]\s+(.*)$/.exec(li[3]);
      if (task) {
        const box = el('input');
        box.type = 'checkbox';
        box.disabled = true;
        box.checked = task[1] !== ' ';
        item.appendChild(box);
        item.appendChild(document.createTextNode(' '));
        miniInline(item, task[2]);
      } else miniInline(item, li[3]);
      list.appendChild(item);
      i++;
      continue;
    }
    endList();
    if (ln.trim()) {
      const para = el('p');
      miniInline(para, ln);
      root.appendChild(para);
    }
    i++;
  }
  return root;
}
function stripFrontmatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text);
  return m ? text.slice(m[0].length) : text;
}

class HelmModal extends Modal {
  constructor(app, plugin, initialQuery) {
    super(app);
    this.plugin = plugin;
    this.engine = plugin.engine;
    this.initialQuery = initialQuery || '';
    this.items = [];
    this.selected = 0;
    this.parsed = null;
    this.mode = 'empty';
    this.tokens = [];
    this.previewForce = null;
    this.previewSeq = 0;
    this.snippetSeq = 0;
    this.menuOpen = false;
    this.menuItems = [];
    this.menuSel = 0;
  }

  get st() {
    return this.plugin.settings;
  }

  onOpen() {
    const { contentEl, modalEl, containerEl } = this;
    containerEl.classList.add('us-container');
    modalEl.classList.add('us-modal');
    applyVars(containerEl, themeVars(this.st.appearance));
    clear(contentEl);
    contentEl.classList.add('us-content');

    this.rootEl = el('div', 'us-root');
    contentEl.appendChild(this.rootEl);

    this.headerEl = el('div', 'us-header');
    const mag = el('span', 'us-search-icon');
    mag.appendChild(icon('search', 22));
    this.scopeEl = el('span', 'us-scope');
    this.scopeEl.hidden = true;
    this.inputEl = el('input', 'us-input');
    this.inputEl.type = 'text';
    this.inputEl.spellcheck = false;
    this.inputEl.autocomplete = 'off';
    this.inputEl.setAttribute('aria-label', 'Helm');
    this.inputEl.placeholder = 'Search notes, run commands, or type a keyword';
    this.inputEl.value = this.initialQuery;
    this.clearBtn = el('button', 'us-clear', 'Clear');
    this.clearBtn.type = 'button';
    this.headerEl.append(mag, this.scopeEl, this.inputEl, this.clearBtn);

    this.chipsEl = el('div', 'us-chips');
    this.chipsEl.hidden = true;

    this.bodyEl = el('div', 'us-body');
    this.listEl = el('div', 'us-list');
    this.listEl.setAttribute('role', 'listbox');
    this.previewEl = el('div', 'us-preview');
    this.bodyEl.append(this.listEl, this.previewEl);

    this.menuEl = el('div', 'us-actions');
    this.menuEl.hidden = true;

    this.footerEl = el('div', 'us-footer');

    this.rootEl.append(this.headerEl, this.chipsEl, this.bodyEl, this.footerEl, this.menuEl);

    this.inputEl.addEventListener('input', () => {
      this.closeMenu();
      this.refresh(true);
    });
    this.clearBtn.addEventListener('click', () => {
      this.setQuery('');
    });
    this.listEl.addEventListener('mousemove', (e) => {
      const row = e.target.closest ? e.target.closest('.us-row') : null;
      if (!row) return;
      const idx = Number(row.dataset.index);
      if (idx !== this.selected && !this._ignoreMouse) {
        this.selected = idx;
        this.paintSelection(false);
      }
    });
    this.listEl.addEventListener('click', (e) => {
      const row = e.target.closest ? e.target.closest('.us-row') : null;
      if (!row) return;
      this.selected = Number(row.dataset.index);
      this.activate({ mod: e.metaKey || e.ctrlKey, shift: e.shiftKey, alt: e.altKey });
    });

    this.registerKeys();
    this.refresh(true);
    setTimeout(() => {
      this.inputEl.focus();
      this.inputEl.setSelectionRange(this.inputEl.value.length, this.inputEl.value.length);
    }, 0);
  }

  onClose() {
    this.disposeRender();
    this.previewSeq++;
    this.snippetSeq++;
    if (this.st.general.rememberQuery && this.inputEl) {
      this.st.lastQuery = this.inputEl.value;
      this.plugin.saveSettings();
    }
    clear(this.contentEl);
  }

  /* ----- the object handed to an item's run() ----- */

  get ui() {
    if (!this._ui) {
      this._ui = {
        close: () => this.close(),
        setQuery: (q) => this.setQuery(q),
        refresh: () => this.refresh(false),
        afterClose: (fn) => {
          if (this.st.general.closeOnRun) this.close();
          setTimeout(fn, 30);
        },
      };
    }
    return this._ui;
  }

  setQuery(q) {
    this.inputEl.value = q;
    this.closeMenu();
    this.refresh(true);
    this.inputEl.focus();
    this.inputEl.setSelectionRange(q.length, q.length);
  }

  registerKeys() {
    const s = this.scope;
    const on = (mods, key, fn) => s.register(mods, key, (evt) => {
      fn(evt);
      return false;
    });
    on([], 'ArrowDown', () => this.move(1));
    on([], 'ArrowUp', () => this.move(-1));
    on(['Ctrl'], 'n', () => this.move(1));
    on(['Ctrl'], 'p', () => this.move(-1));
    on([], 'Enter', () => this.activate({}));
    on(['Mod'], 'Enter', () => this.activate({ mod: true }));
    on(['Shift'], 'Enter', () => this.activate({ shift: true }));
    on(['Alt'], 'Enter', () => this.activate({ alt: true }));
    on([], 'Tab', () => this.complete());
    on(['Mod'], 'y', () => this.togglePreview());
    on(['Mod'], 'e', () => this.togglePreviewMode());
    on(['Mod'], 'k', () => this.toggleMenu());
    on(['Mod'], ',', () => {
      this.close();
      this.plugin.openSettings();
    });
    for (let d = 1; d <= 9; d++) {
      on(['Mod'], String(d), () => {
        if (this.rows[d - 1] !== undefined && this.items[this.rows[d - 1]]) {
          this.selected = this.rows[d - 1];
          this.activate({});
        }
      });
    }
  }

  /* ----- selection ----- */

  move(delta) {
    if (this.menuOpen) {
      if (!this.menuItems.length) return;
      this.menuSel = (this.menuSel + delta + this.menuItems.length) % this.menuItems.length;
      this.paintMenu();
      return;
    }
    const sel = this.items.map((it, i) => (it.kind === 'empty' ? -1 : i)).filter((i) => i >= 0);
    if (!sel.length) return;
    let pos = sel.indexOf(this.selected);
    pos = (pos + delta + sel.length) % sel.length;
    this.selected = sel[pos];
    this._ignoreMouse = true;
    clearTimeout(this._mouseTimer);
    this._mouseTimer = setTimeout(() => {
      this._ignoreMouse = false;
    }, 120);
    this.paintSelection(true);
  }

  selectedItem() {
    return this.items[this.selected];
  }

  /* ----- preview toggle ----- */

  previewWanted(item) {
    if (this.previewForce !== null) return this.previewForce && !!item;
    const mode = this.st.appearance.preview;
    if (mode === 'off' || !item) return false;
    if (mode === 'side') return item.kind !== 'empty';
    return ['file', 'folder', 'heading', 'task', 'snippet'].includes(item.kind);
  }
  togglePreview() {
    const cur = this.previewWanted(this.selectedItem());
    this.previewForce = !cur;
    this.layout();
    this.updatePreview();
  }

  /* ----- compute and render ----- */

  refresh(resetSelection) {
    const raw = this.inputEl.value;
    this.parsed = parseQuery(raw, this.plugin);
    const res = this.engine.compute(this.parsed);
    this.items = res.items;
    this.mode = res.mode;
    this.tokens = res.tokens || [];
    if (resetSelection) this.selected = 0;
    if (this.selected >= this.items.length) this.selected = Math.max(0, this.items.length - 1);
    if (this.items[this.selected] && this.items[this.selected].kind === 'empty') {
      const first = this.items.findIndex((i) => i.kind !== 'empty');
      this.selected = first >= 0 ? first : 0;
    }
    this.renderChips();
    this.renderList();
    this.renderFooter();
    this.layout();
    this.updatePreview();
    this.fillSnippets();
    this.clearBtn.hidden = !raw;
  }

  renderChips() {
    clear(this.chipsEl);
    const p = this.parsed;
    const chips = p ? p.chips.slice() : [];
    /* the scope chip sits in the header; operator chips sit below */
    let scopeChip = null;
    if (p && p.scope && chips.length && p.chips[0] && p.chips[0].label !== 'Exact') scopeChip = chips.shift();
    this.scopeEl.hidden = !scopeChip;
    clear(this.scopeEl);
    if (scopeChip) {
      this.scopeEl.textContent = scopeChip.label;
      this.scopeEl.title = 'Scope. Delete the keyword to search everything again.';
    }
    this.chipsEl.hidden = !chips.length;
    chips.forEach((c) => {
      const b = el('button', 'us-chip');
      b.type = 'button';
      b.appendChild(el('span', 'us-chip-label', c.label));
      const x = el('span', 'us-chip-x', '×');
      b.appendChild(x);
      b.setAttribute('aria-label', 'Remove ' + c.label);
      b.addEventListener('click', () => {
        const v = this.inputEl.value;
        const at = v.indexOf(c.token);
        if (at >= 0) this.setQuery((v.slice(0, at) + v.slice(at + c.token.length)).replace(/\s{2,}/g, ' ').replace(/^\s+/, ''));
      });
      this.chipsEl.appendChild(b);
    });
  }

  layout() {
    const item = this.selectedItem();
    const want = this.previewWanted(item);
    this.bodyEl.classList.toggle('has-preview', !!want);
    this.modalEl.classList.toggle('has-preview', !!want);
    this.previewEl.hidden = !want;
    this.rootEl.classList.toggle('is-empty-query', !this.inputEl.value);
  }

  renderList() {
    clear(this.listEl);
    this.rows = [];
    if (!this.items.length) {
      const e = el('div', 'us-empty');
      e.appendChild(el('div', 'us-empty-title', 'No results'));
      e.appendChild(el('div', 'us-empty-sub', 'Try fewer words, or turn on Search inside note text in preferences.'));
      this.listEl.appendChild(e);
      return;
    }
    const tokens = this.tokens;
    let numbered = 0;
    this.items.forEach((item, index) => {
      if (item.section) this.listEl.appendChild(el('div', 'us-section', item.section));
      if (item.kind === 'empty') {
        const e = el('div', 'us-empty');
        e.appendChild(el('div', 'us-empty-title', item.title));
        if (item.subtitle) e.appendChild(el('div', 'us-empty-sub', item.subtitle));
        this.listEl.appendChild(e);
        return;
      }
      const row = el('div', 'us-row kind-' + item.kind);
      row.dataset.index = String(index);
      row.setAttribute('role', 'option');
      if (this.st.appearance.showIcons) {
        const ic = el('span', 'us-icon');
        ic.appendChild(icon(item.iconName || 'doc', 20));
        row.appendChild(ic);
      }
      const text = el('div', 'us-text');
      const title = el('div', 'us-title');
      this.fillHighlighted(title, item.title, tokens, item);
      text.appendChild(title);
      const showSub = item.subtitle && (item.kind !== 'file' || this.st.appearance.showPath || this.mode === 'browse');
      const sub = el('div', 'us-sub', showSub ? item.subtitle : '');
      sub.dataset.role = 'sub';
      sub.hidden = !showSub;
      text.appendChild(sub);
      row.appendChild(text);
      if (this.st.appearance.showSource && item.badge && this.mode !== 'browse') row.appendChild(badgeNode(this.st, item));
      const hint = el('span', 'us-hint');
      if (this.st.appearance.showHints && numbered < 9 && item.kind !== 'keyword' && item.final !== undefined && item.final > -1) {
        hint.textContent = modLabel() + (numbered + 1);
        this.rows[numbered] = index;
        numbered++;
      }
      row.appendChild(hint);
      this.listEl.appendChild(row);
    });
    this.paintSelection(false);
  }

  fillHighlighted(node, text, tokens, item) {
    if (!tokens.length || ['calc', 'keyword', 'create', 'global', 'web'].includes(item.kind)) {
      node.textContent = text;
      return;
    }
    highlightRanges(text, tokens).forEach((part) => {
      if (part.on) node.appendChild(el('mark', 'us-hl', part.text));
      else node.appendChild(document.createTextNode(part.text));
    });
  }

  paintSelection(scroll) {
    const rows = this.listEl.querySelectorAll('.us-row');
    rows.forEach((r) => {
      const on = Number(r.dataset.index) === this.selected;
      r.classList.toggle('is-selected', on);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
      const hint = r.querySelector('.us-hint');
      const item = this.items[Number(r.dataset.index)];
      if (hint && item) {
        const slot = this.rows.indexOf(Number(r.dataset.index));
        hint.textContent = on ? '↵' : slot >= 0 && this.st.appearance.showHints ? modLabel() + (slot + 1) : '';
      }
      if (on && scroll && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
    });
    this.renderFooter();
    this.layout();
    this.updatePreview();
  }

  /* ----- footer: hints follow the keys the user chose ----- */

  keyLabel(actionId) {
    const hit = FILE_ACTIONS.find((a) => a[0] === actionId);
    return hit ? hit[1].replace(/^Open to the right$/, 'Open to the right') : actionId;
  }

  renderFooter() {
    clear(this.footerEl);
    const item = this.selectedItem();
    const left = el('div', 'us-foot-keys');
    const add = (k, label) => {
      const g = el('span', 'us-foot-key');
      g.appendChild(el('span', 'us-kbd', k));
      g.appendChild(el('span', 'us-foot-text', label));
      left.appendChild(g);
    };
    if (item && item.kind !== 'empty') {
      const keys = this.st.keys;
      if (FILE_LIKE.includes(item.kind)) {
        add('↵', this.keyLabel(keys.enter));
        if (keys.mod !== keys.enter) add(modLabel() + '↵', this.keyLabel(keys.mod));
        if (keys.shift !== keys.enter) add(shiftLabel() + '↵', this.keyLabel(keys.shift));
        if (keys.alt !== keys.enter) add(altLabel() + '↵', this.keyLabel(keys.alt));
      } else if (item.kind === 'folder') {
        add('↵', 'Go into folder');
      } else {
        add('↵', item.kind === 'pref' ? 'Apply' : item.kind === 'keyword' ? 'Start' : 'Run');
      }
      if (item.fill || ['folder', 'file', 'command', 'tag'].includes(item.kind)) add('Tab', 'Complete');
      add(modLabel() + 'K', 'More actions');
    } else {
      add('Esc', 'Close');
    }
    this.footerEl.appendChild(left);
    const gear = el('button', 'us-icon-btn us-gear');
    gear.type = 'button';
    gear.setAttribute('aria-label', 'Helm preferences');
    gear.title = 'Preferences (' + modLabel() + ',)';
    gear.appendChild(icon('gear', 18));
    gear.addEventListener('click', () => {
      this.close();
      this.plugin.openSettings();
    });
    this.footerEl.appendChild(gear);
  }

  /* ----- preview ----- */

  async updatePreview() {
    const seq = ++this.previewSeq;
    const item = this.selectedItem();
    this.disposeRender();
    if (this.previewEl.hidden || !item) return;
    clear(this.previewEl);
    const isNoteLike = FILE_LIKE.includes(item.kind) && fileKind(item.file).key === 'md';
    this.previewEl.appendChild(this.previewBar(item, isNoteLike));
    const card = el('div', 'us-card');
    this.previewEl.appendChild(card);
    const meta = el('div', 'us-meta');
    this.previewEl.appendChild(meta);
    const addMeta = (k, v) => {
      const r = el('div', 'us-meta-row');
      r.appendChild(el('span', 'us-meta-k', k));
      r.appendChild(el('span', 'us-meta-v', v));
      meta.appendChild(r);
    };
    const note = (text) => {
      const pre = el('pre', 'us-pre');
      pre.textContent = text;
      card.appendChild(pre);
    };
    if (item.kind === 'folder') {
      const n = item.folder.children ? item.folder.children.length : 0;
      card.classList.add('is-folder');
      card.appendChild(icon('folder', 64));
      addMeta('Contains:', n + (n === 1 ? ' item' : ' items'));
      addMeta('Path:', '/' + item.folder.path);
      return;
    }
    if (FILE_LIKE.includes(item.kind)) {
      const f = item.file;
      const kind = fileKind(f);
      if (kind.key === 'image') {
        card.classList.add('is-image');
        try {
          const img = el('img', 'us-img');
          img.src = this.app.vault.getResourcePath(f);
          img.alt = f.name;
          card.appendChild(img);
        } catch (e) {
          card.appendChild(icon('image', 48));
        }
      } else if (kind.key === 'md') {
        let text = '';
        try {
          text = await this.app.vault.cachedRead(f);
        } catch (e) {
          text = '(could not read this file)';
        }
        if (seq !== this.previewSeq) return;
        const reading = this.st.appearance.previewMode === 'reading';
        if (reading) text = stripFrontmatter(text);
        let lines = text.split('\n');
        if (item.kind === 'heading') {
          const at = lines.findIndex((l) => l.replace(/^#+\s*/, '').trim() === item.heading && /^#+\s/.test(l));
          if (at >= 0) lines = lines.slice(at);
        } else if (item.kind === 'task' && item.line > 2) {
          lines = lines.slice(Math.max(0, item.line - 2));
        }
        if (reading) {
          card.classList.add('is-reading');
          await this.renderReading(card, lines.slice(0, 140).join('\n').slice(0, 7000), f.path, seq);
        } else {
          note(lines.slice(0, 60).join('\n').slice(0, 2400));
        }
      } else {
        card.classList.add('is-generic');
        card.appendChild(icon('doc', 48));
        card.appendChild(el('div', 'us-card-ext', kind.label));
      }
      if (f.stat) {
        addMeta('Size:', formatBytes(f.stat.size));
        addMeta('Modified:', formatDate(f.stat.mtime));
      }
      addMeta('Path:', '/' + f.path);
      if (item.kind === 'file') {
        const tags = this.engine.tagsOf(f);
        if (tags.length) addMeta('Tags:', tags.slice(0, 6).map((t) => '#' + t).join(' '));
      }
      return;
    }
    card.classList.add('is-generic');
    if (item.kind === 'snippet') {
      const text = await expandTemplate(item.snippet.text, { query: item.arg, title: this.plugin.activeTitle() });
      if (seq !== this.previewSeq) return;
      note(text);
      addMeta('Keyword:', item.snippet.keyword || 'none');
      addMeta('Does:', SNIPPET_MODES.find((m) => m[0] === item.snippet.mode)[1]);
      return;
    }
    card.appendChild(icon(item.iconName || 'doc', 48));
    card.appendChild(el('div', 'us-card-ext', item.title.slice(0, 60)));
    if (item.kind === 'command') addMeta('Command id:', item.cmd.id);
    else if (item.kind === 'web') {
      addMeta('Opens:', this.plugin.webUrl(item.web, item.arg || 'your search'));
      addMeta('Keyword:', item.web.keyword || 'none');
    } else if (item.kind === 'action') {
      addMeta('Type:', ACTION_TYPES.find((t) => t[0] === item.action.type)[1]);
      addMeta('Target:', item.action.target || 'none');
      addMeta('Keyword:', item.action.keyword || 'none');
    } else if (item.kind === 'calc') addMeta('Answer:', item.value);
    else if (item.subtitle) addMeta('Details:', item.subtitle);
  }

  /* The strip above the preview: the type bubble, and for notes a switch between
   * Source and Reading. The switch is remembered as a preference. */
  previewBar(item, isNote) {
    const bar = el('div', 'us-pvbar');
    if (item.badge) bar.appendChild(badgeNode(this.st, item));
    bar.appendChild(el('span', 'us-pvbar-fill'));
    if (isNote) {
      const seg = el('div', 'us-seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'How the preview shows this note');
      const cur = this.st.appearance.previewMode === 'reading' ? 'reading' : 'source';
      [['source', 'Source'], ['reading', 'Reading']].forEach(([id, label]) => {
        const b = el('button', 'us-seg-btn' + (cur === id ? ' is-on' : ''), label);
        b.type = 'button';
        b.dataset.mode = id;
        b.title = label + ' mode (' + modLabel() + 'E switches)';
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => this.setPreviewMode(id));
        seg.appendChild(b);
      });
      bar.appendChild(seg);
    }
    return bar;
  }
  async setPreviewMode(mode) {
    await this.plugin.setPref('appearance.previewMode', mode);
    this.updatePreview();
    this.inputEl.focus();
  }
  togglePreviewMode() {
    if (this.previewEl.hidden) return;
    this.setPreviewMode(this.st.appearance.previewMode === 'reading' ? 'source' : 'reading');
  }
  disposeRender() {
    if (this.renderComp) {
      try {
        this.renderComp.unload();
      } catch (e) {
        /* already gone */
      }
      this.renderComp = null;
    }
  }
  async renderReading(card, text, sourcePath, seq) {
    const box = el('div', 'us-reading markdown-preview-view markdown-rendered');
    card.appendChild(box);
    box.addEventListener('click', (e) => {
      /* links in a preview are for looking at, not for following */
      e.preventDefault();
      e.stopPropagation();
    });
    let used = 'obsidian';
    try {
      const MR = obsidian.MarkdownRenderer;
      const Comp = obsidian.Component;
      const comp = Comp ? new Comp() : this.plugin;
      if (Comp) comp.load();
      this.renderComp = Comp ? comp : null;
      if (MR && MR.render) await MR.render(this.app, text, box, sourcePath, comp);
      else if (MR && MR.renderMarkdown) await MR.renderMarkdown(text, box, sourcePath, comp);
      else throw new Error('no renderer');
    } catch (e) {
      clear(box);
      box.appendChild(miniMarkdown(text));
      used = 'built-in';
    }
    box.dataset.renderer = used;
    if (seq !== this.previewSeq) box.remove();
  }

  /* ----- content snippets under results that matched on note text ----- */

  async fillSnippets() {
    const seq = ++this.snippetSeq;
    const tokens = this.tokens;
    if (!tokens.length) return;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (item.kind !== 'file' || item.via !== 'content') continue;
      let text = '';
      try {
        text = await this.app.vault.cachedRead(item.file);
      } catch (e) {
        continue;
      }
      if (seq !== this.snippetSeq) return;
      const lower = text.toLowerCase();
      let at = -1;
      for (const t of tokens) {
        at = lower.indexOf(t);
        if (at >= 0) break;
      }
      if (at < 0) continue;
      const start = Math.max(0, at - 30);
      const snip = (start > 0 ? '…' : '') + text.slice(start, at + 70).replace(/\s+/g, ' ').trim();
      item.subtitle = snip;
      const row = this.listEl.querySelector('.us-row[data-index="' + i + '"] [data-role="sub"]');
      if (row) {
        row.textContent = snip;
        row.hidden = false;
      }
    }
  }

  /* ----- activation ----- */

  complete() {
    if (this.menuOpen) return;
    const item = this.selectedItem();
    if (!item || item.kind === 'empty') return;
    if (item.fill) {
      this.setQuery(item.fill);
    } else if (item.kind === 'folder') {
      this.setQuery('/' + item.folder.path + '/');
    } else if (item.kind === 'file') {
      const base = this.mode === 'browse' ? '/' + (item.file.parent && item.file.parent.path && item.file.parent.path !== '/' ? item.file.parent.path + '/' : '') : '';
      this.setQuery(base + item.title);
    } else if (item.kind === 'command') {
      this.setQuery(featureSettings(this.st, 'commands').keyword + (/^[a-z0-9]/i.test(featureSettings(this.st, 'commands').keyword) ? ' ' : '') + item.title);
    } else if (item.kind === 'tag') {
      this.setQuery('tag:' + item.tag + ' ');
    }
  }

  async activate(o) {
    const opts = o || {};
    if (this.menuOpen) {
      const m = this.menuItems[this.menuSel];
      this.closeMenu();
      if (m) await m.run();
      return;
    }
    const item = this.selectedItem();
    if (!item || item.kind === 'empty') return;
    const slot = opts.alt ? 'alt' : opts.shift ? 'shift' : opts.mod ? 'mod' : 'enter';
    this.plugin.recordUse(item, this.parsed ? this.parsed.text : '');
    if (FILE_LIKE.includes(item.kind)) {
      await this.plugin.fileAction(item, this.st.keys[slot] || 'open', this.ui);
      return;
    }
    if (item.kind === 'folder') {
      if (opts.alt) {
        this.plugin.revealFile(item.folder, this.ui);
        return;
      }
      this.setQuery('/' + item.folder.path + '/');
      return;
    }
    if (typeof item.run === 'function') {
      let res;
      try {
        res = await item.run(this.ui, opts);
      } catch (e) {
        new Notice('Helm could not do that: ' + (e && e.message ? e.message : e));
        return;
      }
      if (res === 'keep') return;
      if (this.st.general.closeOnRun && this.containerEl.isConnected) this.close();
    }
  }

  /* ----- the "more actions" menu ----- */

  actionsFor(item) {
    const plugin = this.plugin;
    const out = [];
    if (FILE_LIKE.includes(item.kind)) {
      FILE_ACTIONS.forEach(([id, label]) => out.push({ label, run: () => plugin.fileAction(item, id, this.ui) }));
      out.push({ label: 'Create an alias for this note...', run: () => plugin.newItemFromResult('open-note', item.file.path, item.title) });
      out.push({ label: 'Leave this note\'s folder out of search', run: () => plugin.excludeFolder(item.file.parent ? item.file.parent.path : '') });
    } else if (item.kind === 'folder') {
      out.push({ label: 'Go into folder', run: () => this.setQuery('/' + item.folder.path + '/') });
      out.push({ label: 'Search only in this folder', run: () => this.setQuery('in:"' + item.folder.path + '" ') });
      out.push({ label: 'Reveal in the file explorer', run: () => plugin.revealFile(item.folder, this.ui) });
      out.push({ label: 'Leave this folder out of search', run: () => plugin.excludeFolder(item.folder.path) });
    } else if (item.kind === 'command') {
      out.push({ label: 'Run the command', run: () => item.run(this.ui) });
      out.push({ label: 'Copy the command id', run: () => plugin.copyText(item.cmd.id, 'Copied ' + item.cmd.id) });
      out.push({ label: 'Create an action for this command...', run: () => plugin.newItemFromResult('command', item.cmd.id, item.title) });
    } else if (item.kind === 'tag') {
      out.push({ label: 'List the notes with this tag', run: () => this.setQuery('tag:' + item.tag + ' ') });
      out.push({ label: 'Show it in Obsidian search', run: () => this.ui.afterClose(() => plugin.globalSearch('tag:#' + item.tag)) });
    } else if (typeof item.run === 'function') {
      out.push({ label: item.kind === 'keyword' ? 'Start' : 'Run', run: () => item.run(this.ui) });
    }
    out.push({ label: 'Open Helm preferences', run: () => this.ui.afterClose(() => plugin.openSettings()) });
    return out;
  }
  toggleMenu() {
    if (this.menuOpen) {
      this.closeMenu();
      return;
    }
    const item = this.selectedItem();
    if (!item || item.kind === 'empty') return;
    this.menuItems = this.actionsFor(item);
    this.menuSel = 0;
    this.menuOpen = true;
    this.paintMenu();
  }
  closeMenu() {
    this.menuOpen = false;
    if (this.menuEl) {
      this.menuEl.hidden = true;
      clear(this.menuEl);
    }
  }
  paintMenu() {
    clear(this.menuEl);
    this.menuEl.hidden = !this.menuOpen;
    if (!this.menuOpen) return;
    const item = this.selectedItem();
    this.menuEl.appendChild(el('div', 'us-actions-title', 'Actions for ' + (item ? item.title.slice(0, 50) : '')));
    this.menuItems.forEach((m, i) => {
      const b = el('button', 'us-actions-item' + (i === this.menuSel ? ' is-selected' : ''), m.label);
      b.type = 'button';
      b.addEventListener('click', async () => {
        this.closeMenu();
        await m.run();
      });
      b.addEventListener('mousemove', () => {
        if (this.menuSel !== i) {
          this.menuSel = i;
          this.menuEl.querySelectorAll('.us-actions-item').forEach((n, k) => n.classList.toggle('is-selected', k === i));
        }
      });
      this.menuEl.appendChild(b);
    });
  }
}
