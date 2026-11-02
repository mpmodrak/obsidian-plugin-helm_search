
/* ====================================================================== */
/* The plugin                                                              */
/* ====================================================================== */

class HelmPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.engine = new Engine(this);
    this.index = this.engine.index;
    this.itemCommands = new Set();

    this.addCommand({
      id: 'open',
      name: 'Open Helm',
      hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'k' }],
      callback: () => this.openLauncher(this.startQuery()),
    });
    this.addCommand({
      id: 'repeat-last',
      name: 'Open Helm with the last search',
      callback: () => this.openLauncher(this.settings.lastQuery || ''),
    });
    this.addCommand({
      id: 'preferences',
      name: 'Open Helm preferences',
      callback: () => this.openSettings(),
    });
    this.addCommand({
      id: 'cycle-theme',
      name: 'Switch Helm theme',
      callback: async () => {
        const keys = Object.keys(THEMES);
        const at = keys.indexOf(this.settings.appearance.theme);
        const next = keys[(at + 1) % keys.length];
        await this.setPref('appearance.theme', next);
        new Notice('Helm theme: ' + THEMES[next].name);
      },
    });
    FEATURES.forEach((f) => {
      this.addCommand({
        id: 'scope-' + f.id,
        name: 'Search: ' + f.name,
        callback: () => {
          const fs = featureSettings(this.settings, f.id);
          const kw = fs.keyword || '';
          this.openLauncher(kw + (kw && /^[a-z0-9]/i.test(kw) ? ' ' : ''));
        },
      });
    });
    this.registerItemCommands();
    this.addSettingTab(new HelmSettingTab(this.app, this));
    this.applyPlacement();

    this.app.workspace.onLayoutReady(() => {
      if (this.needsIndex()) this.index.build();
      this.initLearning();
    });
    this.registerEvent(this.app.vault.on('modify', (f) => {
      if (this.learningInNote() && f.path === this.learningPath()) {
        this.noteLearningEdited();
        return;
      }
      if (this.needsIndex()) this.index.add(f);
    }));
    this.registerEvent(this.app.vault.on('create', (f) => {
      if (this.needsIndex()) this.index.add(f);
    }));
    this.registerEvent(this.app.vault.on('delete', (f) => this.index.remove(f.path)));
    this.registerEvent(this.app.vault.on('rename', (f, oldPath) => {
      this.index.remove(oldPath);
      if (this.needsIndex()) this.index.add(f);
    }));
  }

  onunload() {
    this.removeFloat();
    if (this.statusEl) {
      this.statusEl.remove();
      this.statusEl = null;
    }
    if (this._learnTimer) {
      clearTimeout(this._learnTimer);
      this._learnTimer = null;
      /* a pending write is flushed rather than lost */
      this.writeLearningNote();
    }
    if (this.modal) {
      try {
        this.modal.close();
      } catch (e) {
        /* already closed */
      }
    }
  }

  needsIndex() {
    return !!this.settings.search.content || featureSettings(this.settings, 'tasks').enabled;
  }

  /* ----- settings ----- */

  async loadSettings() {
    let raw = await this.loadData();
    if (raw && raw.schema === undefined) raw = this.migrateV1(raw);
    this.settings = deepMerge(DEFAULTS, raw || {});
    if (!Array.isArray(this.settings.search.excludeFolders)) this.settings.search.excludeFolders = [];
    if (!Array.isArray(this.settings.search.excludeExt)) this.settings.search.excludeExt = [];
    if (!this.settings.usage || typeof this.settings.usage !== 'object') this.settings.usage = { items: {}, queries: {} };
    if (!this.settings.usage.items || typeof this.settings.usage.items !== 'object') this.settings.usage.items = {};
    if (!this.settings.usage.queries || typeof this.settings.usage.queries !== 'object') this.settings.usage.queries = {};
    if (!Array.isArray(this.settings.extTypes)) this.settings.extTypes = [];
    if (!this.settings.types || typeof this.settings.types !== 'object' || Array.isArray(this.settings.types)) this.settings.types = {};
    if (!this.settings.learning || typeof this.settings.learning !== 'object') this.settings.learning = clone(DEFAULTS.learning);
    if (this.settings.learning.store !== 'note') this.settings.learning.store = 'data';
    if (!this.settings.learning.notePath) this.settings.learning.notePath = DEFAULTS.learning.notePath;
    const pl = this.settings.placement;
    if (!pl || typeof pl !== 'object' || Array.isArray(pl)) this.settings.placement = clone(DEFAULTS.placement);
    this.settings.placement.floatX = clampRatio(this.settings.placement.floatX, DEFAULTS.placement.floatX);
    this.settings.placement.floatY = clampRatio(this.settings.placement.floatY, DEFAULTS.placement.floatY);
    this.learningOk = false;
    this.learningBlocked = false;
  }
  migrateV1(old) {
    /* 0.1.0 kept style, maxResults, searchContent, showPreview and recentQueries */
    return {
      schema: 2,
      appearance: { theme: old.style === 'slack' ? 'paper' : 'midnight', preview: old.showPreview ? 'side' : 'auto' },
      general: { maxResults: Number(old.maxResults) || 9 },
      search: { content: old.searchContent !== false },
      recentQueries: Array.isArray(old.recentQueries) ? old.recentQueries : [],
    };
  }
  async saveSettings() {
    const data = clone(this.settings);
    /* once the learning note holds the usage, data.json no longer does */
    if (this.learningInNote() && this.learningOk) delete data.usage;
    await this.saveData(data);
  }
  repaintLauncher() {
    if (this.modal && this.modal.containerEl && this.modal.containerEl.isConnected) {
      this.modal.refresh(false);
      this.modal.updatePreview();
    }
  }
  async setPref(key, value) {
    writePref(this.settings, key, value);
    /* choosing a Row spacing preset hands padding and gap back to the preset */
    if (key === 'appearance.density') {
      this.settings.appearance.rowPad = null;
      this.settings.appearance.rowGap = null;
    }
    await this.saveSettings();
    if (key.startsWith('appearance.') && this.modal && this.modal.containerEl && this.modal.containerEl.isConnected) {
      applyVars(this.modal.containerEl, themeVars(this.settings.appearance));
      this.modal.layout();
    }
    if ((key === 'search.content' || key === 'features.tasks.enabled') && value && this.index && !this.index.ready && !this.index.building) this.index.build();
    if (this.modal && this.modal.containerEl && this.modal.containerEl.isConnected) {
      this.modal.renderFooter();
    }
  }
  exportConfig() {
    const out = clone(this.settings);
    delete out.usage;
    delete out.recentQueries;
    delete out.lastQuery;
    return JSON.stringify(out, null, 2);
  }
  async importConfig(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('that is not valid JSON');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('that does not look like Helm settings');
    const keep = { usage: this.settings.usage, recentQueries: this.settings.recentQueries, lastQuery: this.settings.lastQuery, learning: this.settings.learning };
    this.settings = deepMerge(DEFAULTS, Object.assign({}, data, keep));
    await this.saveSettings();
    this.registerItemCommands();
    this.applyPlacement();
  }
  async resetAll() {
    this.settings = clone(DEFAULTS);
    this.learningOk = false;
    this.learningBlocked = false;
    await this.saveSettings();
    this.applyPlacement();
  }

  startQuery() {
    const s = this.settings;
    if (s.general.rememberQuery && s.lastQuery) return s.lastQuery;
    const scope = s.general.defaultScope;
    if (scope && scope !== 'all' && FEATURE_BY_ID[scope]) {
      const kw = featureSettings(s, scope).keyword;
      if (kw) return kw + (/^[a-z0-9]/i.test(kw) ? ' ' : '');
    }
    return '';
  }

  openLauncher(initial) {
    if (this.modal) {
      try {
        this.modal.close();
      } catch (e) {
        /* ignore */
      }
    }
    this.modal = new HelmModal(this.app, this, initial);
    this.modal.open();
  }

  /* ----- commands for every custom item, so each can get a hotkey ----- */

  registerItemCommands() {
    const make = (id, name, cb) => {
      if (this.itemCommands.has(id)) return;
      this.itemCommands.add(id);
      this.addCommand({ id, name, callback: cb });
    };
    const find = (list, id) => (this.settings[list] || []).find((x) => x.id === id);
    (this.settings.actions || []).forEach((a) => make('action-' + a.id, 'Action: ' + a.title, () => {
      const cur = find('actions', a.id);
      if (!cur) {
        new Notice('That Helm action was deleted');
        return;
      }
      if (cur.needsQuery) this.openLauncher((cur.keyword || '') + ' ');
      else this.runAction(cur, '');
    }));
    (this.settings.snippets || []).forEach((sn) => make('snippet-' + sn.id, 'Snippet: ' + sn.title, () => {
      const cur = find('snippets', sn.id);
      if (!cur) {
        new Notice('That Helm snippet was deleted');
        return;
      }
      if (/\{query\}/.test(cur.text) && cur.keyword) this.openLauncher(cur.keyword + ' ');
      else this.runSnippet(cur, '');
    }));
    (this.settings.webSearches || []).forEach((w) => make('web-' + w.id, 'Web search: ' + w.title, () => {
      const cur = find('webSearches', w.id);
      this.openLauncher(cur && cur.keyword ? cur.keyword + ' ' : '? ');
    }));
  }


  /* ------------------------------------------------------------------ */
  /* Where the launcher button lives.                                    */
  /* The ribbon icon stays where Obsidian puts ribbon icons. Two more    */
  /* places are optional: an item in the status bar, and a floating      */
  /* button the user can drag to any spot in the window.                 */
  /* ------------------------------------------------------------------ */

  applyPlacement() {
    const pl = this.settings.placement;
    if (pl.ribbon) {
      if (!this.ribbonEl) {
        this.ribbonEl = this.addRibbonIcon('search', 'Helm', () => this.openLauncher(this.startQuery())) || null;
      }
    } else if (this.ribbonEl) {
      this.ribbonEl.remove();
      this.ribbonEl = null;
    }
    if (pl.statusBar) {
      if (!this.statusEl && this.addStatusBarItem) {
        const item = this.addStatusBarItem();
        if (item) {
          item.classList.add('cb-status');
          item.setAttribute('role', 'button');
          item.setAttribute('aria-label', 'Open Helm');
          item.title = 'Open Helm';
          item.appendChild(icon('search', 14));
          item.addEventListener('click', () => this.openLauncher(this.startQuery()));
          this.statusEl = item;
        }
      }
    } else if (this.statusEl) {
      this.statusEl.remove();
      this.statusEl = null;
    }
    if (pl.floating) this.showFloat();
    else this.removeFloat();
  }

  showFloat() {
    if (this.floatEl && this.floatEl.isConnected) {
      this.placeFloat();
      return;
    }
    const b = document.createElement('div');
    b.className = 'cb-float';
    b.setAttribute('role', 'button');
    b.tabIndex = 0;
    b.setAttribute('aria-label', 'Open Helm. Drag to move this button.');
    b.title = 'Open Helm. Drag to move this button.';
    b.appendChild(icon('search', 20));
    let drag = null;
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const r = b.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, sx: e.clientX, sy: e.clientY, moved: false };
      try {
        b.setPointerCapture(e.pointerId);
      } catch (err) {
        /* capture is a convenience */
      }
    });
    b.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.moved = true;
      b.classList.add('is-dragging');
      this.placeFloat(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    const finish = async (e, cancelled) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      b.classList.remove('is-dragging');
      try {
        b.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* already released */
      }
      if (d.moved) await this.saveSettings();
      else if (!cancelled) this.openLauncher(this.startQuery());
    };
    b.addEventListener('pointerup', (e) => finish(e, false));
    b.addEventListener('pointercancel', (e) => finish(e, true));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.openLauncher(this.startQuery());
        return;
      }
      const step = e.shiftKey ? 10 : 0;
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (step && dir) {
        e.preventDefault();
        const r = b.getBoundingClientRect();
        this.placeFloat(r.left + dir[0] * step, r.top + dir[1] * step);
        this.saveSettings();
      }
    });
    this.floatEl = b;
    this.floatResize = () => this.placeFloat();
    window.addEventListener('resize', this.floatResize);
    document.body.appendChild(b);
    this.placeFloat();
  }
  /* With x and y, moves the button there and remembers the spot as a fraction of the window,
   * so it stays in reach when the window changes size. Without them, repaints from the saved spot. */
  placeFloat(x, y) {
    const b = this.floatEl;
    if (!b) return;
    const w = b.offsetWidth || 40;
    const h = b.offsetHeight || 40;
    const maxX = Math.max(window.innerWidth - w, 1);
    const maxY = Math.max(window.innerHeight - h, 1);
    const pl = this.settings.placement;
    if (typeof x === 'number' && typeof y === 'number') {
      pl.floatX = clampRatio(x / maxX, pl.floatX);
      pl.floatY = clampRatio(y / maxY, pl.floatY);
    }
    b.style.left = Math.round(pl.floatX * maxX) + 'px';
    b.style.top = Math.round(pl.floatY * maxY) + 'px';
  }
  removeFloat() {
    if (this.floatResize) {
      window.removeEventListener('resize', this.floatResize);
      this.floatResize = null;
    }
    if (this.floatEl) {
      this.floatEl.remove();
      this.floatEl = null;
    }
  }
  async resetFloat() {
    this.settings.placement.floatX = DEFAULTS.placement.floatX;
    this.settings.placement.floatY = DEFAULTS.placement.floatY;
    await this.saveSettings();
    this.placeFloat();
  }

  /* ----- usage learning ----- */

  recordUse(item, text) {
    if (!item || !item.usageKey || !this.settings.search.learning) return;
    const u = this.settings.usage;
    const cur = u.items[item.usageKey] || { n: 0, t: 0 };
    cur.n += 1;
    cur.t = Date.now();
    u.items[item.usageKey] = cur;
    const q = (text || '').toLowerCase().trim();
    if (q) {
      const m = u.queries[q] || {};
      m[item.usageKey] = (m[item.usageKey] || 0) + 1;
      u.queries[q] = m;
      const keys = Object.keys(u.queries);
      if (keys.length > 300) delete u.queries[keys[0]];
    }
    const ik = Object.keys(u.items);
    if (ik.length > 2000) {
      ik.sort((a, b) => u.items[a].t - u.items[b].t).slice(0, ik.length - 2000).forEach((k) => delete u.items[k]);
    }
    this.saveSettings();
    if (this.learningInNote()) this.scheduleLearningWrite();
  }

  /* ------------------------------------------------------------------ */
  /* Where the learning lives.                                           */
  /* By default usage counts sit in this plugin's data.json, inside      */
  /* <vault>/.obsidian/plugins/helm/. The user can move them into */
  /* an ordinary note instead, where they can be read, edited, synced    */
  /* and searched like any other note.                                   */
  /* ------------------------------------------------------------------ */

  learningInNote() {
    return !!(this.settings && this.settings.learning && this.settings.learning.store === 'note');
  }
  learningPath() {
    let p = String((this.settings.learning && this.settings.learning.notePath) || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!p) p = DEFAULTS.learning.notePath;
    if (!/\.md$/i.test(p)) p += '.md';
    return p;
  }
  learningPathError(path) {
    const p = String(path || '');
    if (!p.trim()) return 'Give the note a path, for example Helm/Helm Learning.md';
    if (p.split('/').some((seg) => seg === '..' || seg === '.')) return 'The note path cannot contain . or .. segments';
    if (/^\.obsidian(\/|$)/i.test(p)) return 'The note cannot live inside .obsidian, where Obsidian keeps its own files';
    if (/[:*?"<>|#^\[\]]/.test(p.replace(/\.md$/i, ''))) return 'The note path cannot contain : * ? " < > | # ^ [ ]';
    return '';
  }
  usageLabel(key) {
    const i = key.indexOf(':');
    const kind = key.slice(0, i);
    const rest = key.slice(i + 1);
    const listFor = { web: 'webSearches', snippet: 'snippets', action: 'actions' }[kind];
    if (listFor) {
      const hit = (this.settings[listFor] || []).find((x) => x.id === rest);
      return { web: 'Web search', snippet: 'Snippet', action: 'Action' }[kind] + ': ' + (hit ? hit.title : rest);
    }
    const names = { file: 'Note or file', heading: 'Heading', cmd: 'Command', setting: 'Settings page' };
    return (names[kind] || kind) + ': ' + rest;
  }
  buildLearningNote() {
    const u = this.settings.usage;
    const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
    const items = Object.keys(u.items).map((k) => ({ k, n: u.items[k].n || 0, t: u.items[k].t || 0 })).sort((a, b) => b.n - a.n || b.t - a.t).slice(0, 30);
    const queries = Object.keys(u.queries).map((q) => {
      const picks = u.queries[q];
      const total = Object.keys(picks).reduce((n, k) => n + picks[k], 0);
      const best = Object.keys(picks).sort((a, b) => picks[b] - picks[a])[0];
      return { q, total, best };
    }).sort((a, b) => b.total - a.total).slice(0, 30);
    const out = [];
    out.push('---');
    out.push('helm: learning');
    out.push('updated: ' + new Date().toISOString());
    out.push('---');
    out.push('> [!abstract] About this note');
    out.push('> Helm keeps what it has learned from your searches here, because you chose to store it in a note. It is used to put the notes, commands and actions you open most nearer the top of your results.');
    out.push('> The block at the bottom, headed Learning data, is the real record. Delete entries from it to make Helm forget them, then save the note. The tables are only a readable summary and are rewritten on every update.');
    out.push('> This note is left out of Helm results. To keep it out of other plugins and sync, move it in Helm settings, Learning.');
    out.push('');
    out.push('## Results you open most');
    out.push('');
    if (items.length) {
      out.push('| Result | Times opened | Last opened |');
      out.push('| --- | --- | --- |');
      items.forEach((x) => out.push('| ' + cell(this.usageLabel(x.k)) + ' | ' + x.n + ' | ' + (x.t ? formatDate(x.t) : '') + ' |'));
    } else out.push('Nothing yet. It fills in as you open results.');
    out.push('');
    out.push('## What you typed and what you chose');
    out.push('');
    if (queries.length) {
      out.push('| You typed | Picks | Most picked result |');
      out.push('| --- | --- | --- |');
      queries.forEach((x) => out.push('| ' + cell(x.q) + ' | ' + x.total + ' | ' + cell(this.usageLabel(x.best)) + ' |'));
    } else out.push('Nothing yet.');
    out.push('');
    out.push('## Learning data');
    out.push('');
    out.push('```helm-learning');
    out.push(JSON.stringify({ version: 1, items: u.items, queries: u.queries }, null, 1));
    out.push('```');
    out.push('');
    return out.join('\n');
  }
  parseLearningNote(text) {
    const m = /```(?:helm|commandry|cuebar|ultrasearch)-learning\s*\n([\s\S]*?)\n```/.exec(String(text));
    if (!m) return null;
    let raw;
    try {
      raw = JSON.parse(m[1]);
    } catch (e) {
      return null;
    }
    if (!raw || typeof raw !== 'object') return null;
    const items = {};
    const queries = {};
    Object.keys(raw.items || {}).forEach((k) => {
      const v = raw.items[k];
      if (v && typeof v === 'object' && isFinite(Number(v.n))) items[k] = { n: Math.max(0, Math.round(Number(v.n))), t: Number(v.t) || 0 };
    });
    Object.keys(raw.queries || {}).forEach((q) => {
      const v = raw.queries[q];
      if (!v || typeof v !== 'object') return;
      const picks = {};
      Object.keys(v).forEach((k) => {
        if (isFinite(Number(v[k])) && Number(v[k]) > 0) picks[k] = Math.round(Number(v[k]));
      });
      if (Object.keys(picks).length) queries[q] = picks;
    });
    return { items, queries };
  }
  mergeLearning(a, b) {
    const items = clone(a.items);
    Object.keys(b.items).forEach((k) => {
      const x = items[k];
      const y = b.items[k];
      items[k] = x ? { n: Math.max(x.n, y.n), t: Math.max(x.t, y.t) } : clone(y);
    });
    const queries = clone(a.queries);
    Object.keys(b.queries).forEach((q) => {
      const cur = queries[q] || {};
      Object.keys(b.queries[q]).forEach((k) => {
        cur[k] = Math.max(cur[k] || 0, b.queries[q][k]);
      });
      queries[q] = cur;
    });
    return { items, queries };
  }
  async readLearningNote() {
    const ad = this.app.vault.adapter;
    const path = this.learningPath();
    if (!(await ad.exists(path))) return { exists: false };
    const text = await ad.read(path);
    return { exists: true, text, data: this.parseLearningNote(text) };
  }
  scheduleLearningWrite() {
    if (this._learnTimer) clearTimeout(this._learnTimer);
    this._learnTimer = setTimeout(() => {
      this._learnTimer = null;
      this.writeLearningNote();
    }, 1500);
  }
  async writeLearningNote() {
    if (!this.learningInNote()) return false;
    if (this.learningBlocked) return false;
    const path = this.learningPath();
    const err = this.learningPathError(path);
    if (err) {
      new Notice('Helm could not save its learning: ' + err);
      return false;
    }
    try {
      await this.ensureFolder(path);
      const text = this.buildLearningNote();
      this.lastLearningText = text;
      await this.app.vault.adapter.write(path, text);
      if (!this.learningOk) {
        this.learningOk = true;
        await this.saveSettings();
      }
      return true;
    } catch (e) {
      new Notice('Helm could not write ' + path + ': ' + (e && e.message ? e.message : e));
      return false;
    }
  }
  /* Called once the vault is ready, and after a change of where learning lives. */
  async initLearning() {
    if (!this.learningInNote()) return;
    const path = this.learningPath();
    try {
      const got = await this.readLearningNote();
      if (!got.exists) {
        await this.writeLearningNote();
        return;
      }
      if (!got.data) {
        this.learningBlocked = true;
        new Notice('Helm could not read the Learning data block in ' + path + '. It will not overwrite the note until that block is valid JSON again.');
        return;
      }
      this.lastLearningText = got.text;
      this.settings.usage = got.data;
      this.learningBlocked = false;
      this.learningOk = true;
      await this.saveSettings();
    } catch (e) {
      new Notice('Helm could not open its learning note: ' + (e && e.message ? e.message : e));
    }
  }
  /* The note was edited, by hand or by a sync from another device. The note wins. */
  noteLearningEdited() {
    if (this._learnReload) clearTimeout(this._learnReload);
    this._learnReload = setTimeout(async () => {
      this._learnReload = null;
      try {
        const got = await this.readLearningNote();
        if (!got.exists) return;
        if (got.text === this.lastLearningText && !this.learningBlocked) return;
        if (!got.data) {
          this.learningBlocked = true;
          new Notice('Helm cannot read the Learning data block in ' + this.learningPath() + '. It will not overwrite the note until that block is valid JSON again.');
          return;
        }
        this.lastLearningText = got.text;
        this.settings.usage = got.data;
        this.learningBlocked = false;
        this.learningOk = true;
        await this.saveSettings();
      } catch (e) {
        /* a failed read changes nothing */
      }
    }, 700);
  }
  /* Move the learning into a note, or back into the plugin's own data file. */
  async setLearningStore(store, path) {
    const L = this.settings.learning;
    if (store === 'data') {
      if (this._learnTimer) {
        clearTimeout(this._learnTimer);
        this._learnTimer = null;
        await this.writeLearningNote();
      }
      L.store = 'data';
      this.learningOk = false;
      this.learningBlocked = false;
      await this.saveSettings();
      return { ok: true, message: 'Learning is back in the plugin data file. The note was left where it is, so you can delete it yourself.' };
    }
    const want = String(path || L.notePath || '').trim().replace(/^\/+/, '');
    const err = this.learningPathError(want) || (this.learningPathError(/\.md$/i.test(want) ? want : want + '.md'));
    if (err) return { ok: false, message: err };
    const prev = { store: L.store, notePath: L.notePath };
    L.store = 'note';
    L.notePath = want;
    try {
      const got = await this.readLearningNote();
      if (got.exists && !got.data) {
        L.store = prev.store;
        L.notePath = prev.notePath;
        return { ok: false, message: this.learningPath() + ' already exists and has no Learning data block, so Helm will not overwrite it. Pick another path.' };
      }
      if (got.exists && got.data) this.settings.usage = this.mergeLearning(got.data, this.settings.usage);
      this.learningBlocked = false;
      this.learningOk = false;
      const ok = await this.writeLearningNote();
      if (!ok) {
        L.store = prev.store;
        L.notePath = prev.notePath;
        return { ok: false, message: 'Could not write the note, so learning stays where it was.' };
      }
      return { ok: true, message: 'Learning now lives in ' + this.learningPath() };
    } catch (e) {
      L.store = prev.store;
      L.notePath = prev.notePath;
      return { ok: false, message: 'Could not use that note: ' + (e && e.message ? e.message : e) };
    }
  }
  async forgetLearning() {
    this.settings.usage = { items: {}, queries: {} };
    await this.saveSettings();
    if (this.learningInNote()) await this.writeLearningNote();
  }
  async forgetOne(key) {
    delete this.settings.usage.items[key];
    Object.keys(this.settings.usage.queries).forEach((q) => {
      delete this.settings.usage.queries[q][key];
      if (!Object.keys(this.settings.usage.queries[q]).length) delete this.settings.usage.queries[q];
    });
    await this.saveSettings();
    if (this.learningInNote()) this.scheduleLearningWrite();
  }
  async openLearningNote() {
    const path = this.learningPath();
    if (!(await this.app.vault.adapter.exists(path))) {
      new Notice('The learning note does not exist yet. It is written after the next search you run.');
      return;
    }
    await this.openPath(path.replace(/\.md$/i, ''));
  }

  /* ----- helpers used by items ----- */

  activeTitle() {
    try {
      const f = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
      return f ? f.basename : '';
    } catch (e) {
      return '';
    }
  }
  activeEditor() {
    try {
      const ae = this.app.workspace.activeEditor;
      if (ae && ae.editor) return ae.editor;
      const v = MarkdownView && this.app.workspace.getActiveViewOfType ? this.app.workspace.getActiveViewOfType(MarkdownView) : null;
      return v && v.editor ? v.editor : null;
    } catch (e) {
      return null;
    }
  }
  copyText(text, msg) {
    const done = () => new Notice(msg || 'Copied');
    try {
      navigator.clipboard.writeText(text).then(done, () => new Notice('Could not copy to the clipboard'));
    } catch (e) {
      new Notice('Could not copy to the clipboard');
    }
  }
  webUrl(w, q) {
    return String(w.url || '').replace(/\{query\}/g, encodeURIComponent(q || ''));
  }
  openUrl(url) {
    try {
      const sh = window.require ? window.require('electron').shell : null;
      if (sh && sh.openExternal) {
        sh.openExternal(url);
        return;
      }
    } catch (e) {
      /* fall through to window.open */
    }
    window.open(url, '_blank');
  }

  describeAction(a, arg) {
    const q = arg || 'your text';
    switch (a.type) {
      case 'command': return 'Runs the command ' + (a.target || '(none chosen)');
      case 'open-note': return 'Opens ' + (a.target || '(no note chosen)');
      case 'open-url': return 'Opens ' + String(a.target || '').replace(/\{query\}/g, encodeURIComponent(q));
      case 'new-note': return 'Creates ' + String(a.target || '').replace(/\{query\}/g, q);
      case 'append-note': return 'Adds a line to ' + (a.target || '(no note chosen)');
      case 'copy': return 'Copies "' + String(a.template || '').replace(/\{query\}/g, q).replace(/\s+/g, ' ').slice(0, 50) + '"';
      default: return a.title;
    }
  }

  sanitizeName(name) {
    return String(name || '').replace(/[\\/:*?"<>|#^\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  async ensureFolder(path) {
    const dir = path.indexOf('/') >= 0 ? path.slice(0, path.lastIndexOf('/')) : '';
    if (!dir || this.app.vault.getAbstractFileByPath(dir)) return;
    const parts = dir.split('/');
    let cur = '';
    for (const p of parts) {
      cur = cur ? cur + '/' + p : p;
      if (!this.app.vault.getAbstractFileByPath(cur)) {
        try {
          await this.app.vault.createFolder(cur);
        } catch (e) {
          /* may already exist */
        }
      }
    }
  }
  async openPath(path, where) {
    const f = this.app.vault.getAbstractFileByPath(path) || this.app.vault.getAbstractFileByPath(path + '.md');
    if (!(f instanceof TFile)) {
      new Notice('Helm could not find ' + path);
      return;
    }
    await this.app.workspace.getLeaf(where || false).openFile(f);
  }

  async runAction(a, arg) {
    const title = this.activeTitle();
    try {
      const target = await expandTemplate(a.target || '', { query: a.type === 'open-url' ? '{query}' : this.sanitizeName(arg), title });
      const body = await expandTemplate(a.template || '', { query: arg, title });
      switch (a.type) {
        case 'command':
          if (!this.app.commands.executeCommandById(a.target)) new Notice('That command did not run. Check its id: ' + a.target);
          break;
        case 'open-note':
          await this.openPath(target);
          break;
        case 'open-url':
          this.openUrl(this.webUrl({ url: a.target }, arg));
          break;
        case 'new-note': {
          let path = target.trim();
          if (!/\.[a-z0-9]+$/i.test(path)) path += '.md';
          let f = this.app.vault.getAbstractFileByPath(path);
          if (!(f instanceof TFile)) {
            await this.ensureFolder(path);
            f = await this.app.vault.create(path, body);
          }
          await this.app.workspace.getLeaf(false).openFile(f);
          break;
        }
        case 'append-note': {
          let path = target.trim();
          if (!/\.[a-z0-9]+$/i.test(path)) path += '.md';
          const f = this.app.vault.getAbstractFileByPath(path);
          if (f instanceof TFile) {
            const old = await this.app.vault.read(f);
            await this.app.vault.modify(f, (old === '' || old.endsWith('\n') ? old : old + '\n') + body + '\n');
          } else {
            await this.ensureFolder(path);
            await this.app.vault.create(path, body + '\n');
          }
          new Notice('Added to ' + path);
          break;
        }
        case 'copy':
          this.copyText(body, 'Copied');
          break;
        default:
          break;
      }
    } catch (e) {
      new Notice('Helm could not run "' + a.title + '": ' + (e && e.message ? e.message : e));
    }
  }

  async runSnippet(sn, arg) {
    const text = await expandTemplate(sn.text, { query: arg, title: this.activeTitle() });
    if (sn.mode === 'copy') {
      this.copyText(text, 'Copied "' + sn.title + '"');
      return;
    }
    if (sn.mode === 'append') {
      const f = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
      if (f instanceof TFile) {
        const old = await this.app.vault.read(f);
        await this.app.vault.modify(f, (old === '' || old.endsWith('\n') ? old : old + '\n') + text + '\n');
        new Notice('Added to ' + f.basename);
        return;
      }
      this.copyText(text, 'No note is open, so the snippet was copied');
      return;
    }
    const ed = this.activeEditor();
    if (ed) ed.replaceSelection(text);
    else this.copyText(text, 'No note is open for typing, so the snippet was copied');
  }

  /* ----- notes, search, settings ----- */

  globalSearch(query) {
    try {
      const gs = this.app.internalPlugins && this.app.internalPlugins.getPluginById ? this.app.internalPlugins.getPluginById('global-search') : null;
      if (gs && gs.instance && gs.instance.openGlobalSearch) {
        gs.instance.openGlobalSearch(query);
        return;
      }
    } catch (e) {
      /* fall through */
    }
    new Notice('Turn on the core Search plugin to see full results');
  }
  async createNote(name) {
    const clean = this.sanitizeName(name);
    if (!clean) return;
    try {
      const active = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
      const parent = this.app.fileManager && this.app.fileManager.getNewFileParent ? this.app.fileManager.getNewFileParent(active ? active.path : '') : null;
      const dir = parent && parent.path && parent.path !== '/' ? parent.path + '/' : '';
      const path = dir + clean + '.md';
      const existing = this.app.vault.getAbstractFileByPath(path);
      const file = existing instanceof TFile ? existing : await this.app.vault.create(path, '');
      await this.app.workspace.getLeaf(false).openFile(file);
    } catch (e) {
      new Notice('Helm could not create that note');
    }
  }
  openSettings() {
    try {
      if (this.app.setting) {
        this.app.setting.open();
        this.app.setting.openTabById(this.manifest.id);
      }
    } catch (e) {
      new Notice('Open Settings, then Community plugins, then Helm');
    }
  }
  revealFile(target, ui) {
    try {
      const fe = this.app.internalPlugins && this.app.internalPlugins.getEnabledPluginById ? this.app.internalPlugins.getEnabledPluginById('file-explorer') : null;
      if (fe && fe.revealInFolder) {
        ui.afterClose(() => fe.revealInFolder(target));
        return;
      }
    } catch (e) {
      /* fall through */
    }
    new Notice('Turn on the core File explorer plugin to reveal files');
  }
  async excludeFolder(path) {
    const p = String(path || '').replace(/^\/+|\/+$/g, '');
    if (!p) {
      new Notice('That note is in the vault root, so there is no folder to leave out');
      return;
    }
    const list = this.settings.search.excludeFolders;
    if (!list.includes(p)) list.push(p);
    await this.saveSettings();
    new Notice('Left out of search: ' + p + '. Undo it under Helm preferences, General.');
    if (this.modal && this.modal.containerEl && this.modal.containerEl.isConnected) this.modal.refresh(false);
  }
  newItemFromResult(type, target, title) {
    const base = KIND_INFO.action.fresh();
    base.type = type;
    base.target = target;
    base.title = title;
    new ItemEditorModal(this.app, this, 'action', base, true, () => {
      if (this.modal && this.modal.containerEl && this.modal.containerEl.isConnected) this.modal.refresh(false);
    }).open();
  }

  /* ----- what happens to a note-like result ----- */

  async openTarget(item, where) {
    const f = item.file;
    if (item.kind === 'heading') {
      await this.app.workspace.openLinkText(f.path + '#' + item.heading, '', where || false);
      return;
    }
    const leaf = this.app.workspace.getLeaf(where || false);
    if (item.kind === 'task') await leaf.openFile(f, { eState: { line: item.line } });
    else await leaf.openFile(f);
  }
  linkText(item) {
    const f = item.file;
    const base = f.extension === 'md' ? f.basename : f.name;
    return item.kind === 'heading' ? base + '#' + item.heading : base;
  }
  async fileAction(item, id, ui) {
    const f = item.file;
    const wheres = { open: false, tab: 'tab', split: 'split', window: 'window' };
    if (id in wheres) {
      ui.afterClose(async () => {
        try {
          await this.openTarget(item, wheres[id]);
        } catch (e) {
          new Notice('Helm could not open ' + f.name);
        }
      });
      return;
    }
    switch (id) {
      case 'reveal':
        this.revealFile(f, ui);
        break;
      case 'copy-link':
        this.copyText('[[' + this.linkText(item) + ']]', 'Copied [[' + this.linkText(item) + ']]');
        ui.afterClose(() => {});
        break;
      case 'copy-path':
        this.copyText(f.path, 'Copied ' + f.path);
        ui.afterClose(() => {});
        break;
      case 'copy-url': {
        const vault = this.app.vault.getName ? this.app.vault.getName() : '';
        const p = f.extension === 'md' ? f.path.replace(/\.md$/, '') : f.path;
        this.copyText('obsidian://open?vault=' + encodeURIComponent(vault) + '&file=' + encodeURIComponent(p).replace(/%2F/g, '/'), 'Copied an obsidian:// link');
        ui.afterClose(() => {});
        break;
      }
      case 'insert-link': {
        ui.afterClose(() => {
          const ed = this.activeEditor();
          let link = '[[' + this.linkText(item) + ']]';
          try {
            const active = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
            if (this.app.fileManager && this.app.fileManager.generateMarkdownLink) link = this.app.fileManager.generateMarkdownLink(f, active ? active.path : '', item.kind === 'heading' ? '#' + item.heading : undefined);
          } catch (e) {
            /* keep the wikilink */
          }
          if (ed) ed.replaceSelection(link);
          else this.copyText(link, 'No note is open for typing, so the link was copied');
        });
        break;
      }
      default:
        break;
    }
  }
}

module.exports = HelmPlugin;
module.exports.default = HelmPlugin;
