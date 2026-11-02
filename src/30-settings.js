
/* ====================================================================== */
/* Editor for one web search, snippet or action                            */
/* ====================================================================== */

const KIND_INFO = {
  web: { list: 'webSearches', noun: 'web search', Noun: 'Web search', fresh: () => ({ id: uid('ws'), title: '', keyword: '', url: 'https://example.com/search?q={query}', enabled: true, fallback: false }) },
  snippet: { list: 'snippets', noun: 'snippet', Noun: 'Snippet', fresh: () => ({ id: uid('sn'), title: '', keyword: '', text: '', mode: 'insert', enabled: true }) },
  action: { list: 'actions', noun: 'action', Noun: 'Action', fresh: () => ({ id: uid('ac'), title: '', keyword: '', type: 'command', target: '', template: '', needsQuery: false, enabled: true }) },
};

class ItemEditorModal extends Modal {
  constructor(app, plugin, kind, item, isNew, onDone) {
    super(app);
    this.plugin = plugin;
    this.kind = kind;
    this.item = clone(item);
    this.isNew = isNew;
    this.onDone = onDone;
  }
  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.classList.add('us-editor-modal');
    clear(contentEl);
    const info = KIND_INFO[this.kind];
    this.titleEl.textContent = (this.isNew ? 'New ' : 'Edit ') + info.noun;
    this.form = el('div', 'us-form');
    contentEl.appendChild(this.form);
    const it = this.item;
    this.preview = el('div', 'us-form-preview');

    const field = (label, control, hint) => {
      const row = el('div', 'us-field');
      row.appendChild(el('label', 'us-field-label', label));
      row.appendChild(control);
      if (hint) row.appendChild(el('div', 'us-field-hint', hint));
      this.form.appendChild(row);
      return row;
    };
    const text = (key, ph) => {
      const i = el('input', 'us-field-input');
      i.type = 'text';
      i.value = it[key] || '';
      i.placeholder = ph || '';
      i.spellcheck = false;
      i.addEventListener('input', () => {
        it[key] = i.value;
        this.paintPreview();
      });
      return i;
    };
    const area = (key, ph, rows) => {
      const i = el('textarea', 'us-field-input us-field-area');
      i.value = it[key] || '';
      i.placeholder = ph || '';
      i.rows = rows || 4;
      i.spellcheck = false;
      i.addEventListener('input', () => {
        it[key] = i.value;
        this.paintPreview();
      });
      return i;
    };
    const select = (key, options, after) => {
      const s = el('select', 'us-field-input');
      options.forEach(([v, l]) => {
        const o = el('option', null, l);
        o.value = v;
        s.appendChild(o);
      });
      s.value = it[key];
      s.addEventListener('change', () => {
        it[key] = s.value;
        if (after) after();
        this.paintPreview();
      });
      return s;
    };
    const check = (key, label) => {
      const wrap = el('label', 'us-field-check');
      const c = el('input');
      c.type = 'checkbox';
      c.checked = !!it[key];
      c.addEventListener('change', () => {
        it[key] = c.checked;
        this.paintPreview();
      });
      wrap.appendChild(c);
      wrap.appendChild(el('span', null, label));
      return wrap;
    };

    field('Name', text('title', 'What it is called in the results'));
    field('Keyword', text('keyword', 'A short word, such as g'), 'Type the keyword and a space in Helm to use it. No spaces. Leave empty to find it by name only.');
    if (this.kind === 'web') {
      field('Search URL', text('url', 'https://www.google.com/search?q={query}'), '{query} is replaced with what you type after the keyword.');
      field('', check('fallback', 'Also offer it at the bottom of ordinary results'));
    } else if (this.kind === 'snippet') {
      field('Text', area('text', 'Text to insert', 6), 'Placeholders: {date}  {time}  {datetime}  {date:MMM D}  {query}  {clipboard}  {title}. {query} is what you type after the keyword.');
      field('What it does', select('mode', SNIPPET_MODES));
    } else {
      field('What it does', select('type', ACTION_TYPES, () => this.paintTargetHint()));
      this.targetField = field('Target', text('target', ''), '');
      field('Template', area('template', '', 3), 'Used by Create a note, Append a line and Copy. Placeholders: {date}  {time}  {datetime}  {query}  {clipboard}  {title}.');
      field('', check('needsQuery', 'Ask for text after the keyword, then run (for example: cap buy milk)'));
      this.paintTargetHint();
    }
    field('', check('enabled', 'Turned on'));
    this.form.appendChild(this.preview);
    this.errEl = el('div', 'us-form-error');
    this.errEl.hidden = true;
    this.form.appendChild(this.errEl);

    const bar = el('div', 'us-form-buttons');
    const cancel = el('button', null, 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => this.close());
    const save = el('button', 'mod-cta', this.isNew ? 'Add' : 'Save');
    save.type = 'button';
    save.addEventListener('click', () => this.save());
    bar.append(cancel, save);
    this.form.appendChild(bar);
    this.paintPreview();
  }

  paintTargetHint() {
    if (!this.targetField) return;
    const hints = { command: 'A command id, such as daily-notes or editor:toggle-bold. Find ids with the > keyword in Helm.', 'open-note': 'A vault path, such as 80 Ops Core/Index.md. {date} works.', 'open-url': 'A URL. {query} is filled in.', 'new-note': 'The new note\'s path, such as Inbox/{query}.md.', 'append-note': 'The note to add to, such as Inbox.md. It is created if it does not exist.', copy: 'Not used. Put the text in Template.' };
    const h = this.targetField.querySelector('.us-field-hint') || this.targetField.appendChild(el('div', 'us-field-hint'));
    h.textContent = hints[this.item.type] || '';
  }

  async paintPreview() {
    if (!this.preview) return;
    const it = this.item;
    let line = '';
    if (this.kind === 'web') {
      line = 'Typing "' + (it.keyword || '?') + ' cats" opens ' + this.plugin.webUrl(it, 'cats');
    } else if (this.kind === 'snippet') {
      const out = await expandTemplate(it.text, { query: 'example', title: this.plugin.activeTitle() });
      line = 'Result: ' + out.replace(/\n/g, ' / ').slice(0, 120);
    } else {
      line = this.plugin.describeAction(it, 'example');
    }
    this.preview.textContent = line;
  }

  allKeywords(except) {
    const s = this.plugin.settings;
    const out = [];
    FEATURES.forEach((f) => {
      const k = featureSettings(s, f.id).keyword;
      if (k) out.push(k.toLowerCase());
    });
    ['webSearches', 'snippets', 'actions'].forEach((l) => (s[l] || []).forEach((x) => {
      if (x.id !== except && x.keyword) out.push(x.keyword.toLowerCase());
    }));
    return out;
  }

  async save() {
    const it = this.item;
    it.title = (it.title || '').trim();
    it.keyword = (it.keyword || '').trim();
    const fail = (m) => {
      this.errEl.textContent = m;
      this.errEl.hidden = false;
    };
    if (!it.title) return fail('Give it a name.');
    if (/\s/.test(it.keyword)) return fail('A keyword cannot contain spaces.');
    if (it.keyword && this.allKeywords(it.id).includes(it.keyword.toLowerCase())) return fail('That keyword is already used. Pick another.');
    if (this.kind === 'web' && it.url.indexOf('{query}') < 0) return fail('The search URL needs {query} in it.');
    if (this.kind === 'snippet' && !it.text) return fail('The snippet needs some text.');
    if (this.kind === 'action') {
      if (['command', 'open-note', 'open-url', 'new-note', 'append-note'].includes(it.type) && !(it.target || '').trim()) return fail('This kind of action needs a target.');
      if (it.type === 'copy' && !(it.template || '').trim()) return fail('Copy needs a template.');
    }
    const list = this.plugin.settings[KIND_INFO[this.kind].list];
    const at = list.findIndex((x) => x.id === it.id);
    if (at >= 0) list[at] = it;
    else list.push(it);
    await this.plugin.saveSettings();
    this.plugin.registerItemCommands();
    this.close();
    if (this.onDone) this.onDone();
  }

  onClose() {
    clear(this.contentEl);
  }
}

/* ====================================================================== */
/* Settings tab                                                            */
/* ====================================================================== */

const SETTINGS_TABS = [
  ['general', 'General'],
  ['appearance', 'Appearance'],
  ['types', 'Types'],
  ['learning', 'Learning'],
  ['features', 'Features'],
  ['web', 'Web searches'],
  ['snippets', 'Snippets'],
  ['actions', 'Actions'],
  ['data', 'Backup'],
];

class HelmSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.tab = 'general';
  }

  get s() {
    return this.plugin.settings;
  }

  display() {
    const root = this.containerEl;
    clear(root);
    root.classList.add('us-settings');
    const nav = el('div', 'us-tabs');
    SETTINGS_TABS.forEach(([id, label]) => {
      const b = el('button', 'us-tab' + (id === this.tab ? ' is-active' : ''), label);
      b.type = 'button';
      b.addEventListener('click', () => {
        this.tab = id;
        this.display();
      });
      nav.appendChild(b);
    });
    root.appendChild(nav);
    const body = el('div', 'us-tab-body');
    root.appendChild(body);
    this.body = body;
    switch (this.tab) {
      case 'appearance': this.renderAppearance(body); break;
      case 'types': this.renderTypes(body); break;
      case 'learning': this.renderLearning(body); break;
      case 'features': this.renderFeatures(body); break;
      case 'web': this.renderItems(body, 'web'); break;
      case 'snippets': this.renderItems(body, 'snippet'); break;
      case 'actions': this.renderItems(body, 'action'); break;
      case 'data': this.renderData(body); break;
      default: this.renderGeneral(body);
    }
  }

  heading(parent, text, desc) {
    const h = el('div', 'us-set-heading');
    h.appendChild(el('div', 'us-set-title', text));
    if (desc) h.appendChild(el('div', 'us-set-desc', desc));
    parent.appendChild(h);
  }

  /* one Setting row per preference in the shared schema */
  prefSetting(parent, pref) {
    const plugin = this.plugin;
    const setting = new Setting(parent).setName(pref.label.replace(/^Feature: /, ''));
    const cur = readPref(this.s, pref.key);
    if (pref.type === 'range') return this.sliderSetting(parent, setting, pref);
    if (pref.type === 'bool') {
      setting.addToggle((t) => t.setValue(!!cur).onChange(async (v) => {
        await plugin.setPref(pref.key, v);
        this.afterChange(pref);
      }));
    } else {
      const options = pref.options().slice();
      if (!options.some((o) => String(o[0]) === String(cur))) options.push([cur, String(cur)]);
      setting.addDropdown((d) => {
        options.forEach((o) => d.addOption(String(o[0]), o[1]));
        d.setValue(String(cur));
        d.onChange(async (v) => {
          const hit = options.find((o) => String(o[0]) === v);
          await plugin.setPref(pref.key, hit ? hit[0] : v);
          this.afterChange(pref);
        });
      });
    }
    return setting;
  }
  /* A slider that moves one pixel at a time, with a box to type an exact number.
   * Both change the real setting at once, and the sample above shows the result. */
  sliderSetting(parent, setting, pref) {
    const plugin = this.plugin;
    setting.setDesc(pref.desc || '');
    let slider = null;
    let box = null;
    let readout = null;
    const current = () => Number(readPref(this.s, pref.key));
    const apply = async (v, fromBox) => {
      const n = clampNum(v, pref.min, pref.max, current());
      await plugin.setPref(pref.key, n);
      if (slider) slider.value = String(n);
      if (box && (!fromBox || String(box.value) !== String(n))) box.value = String(n);
      this.afterChange(pref);
    };
    setting.addSlider((sl) => {
      sl.setLimits(pref.min, pref.max, pref.step || 1);
      sl.setValue(current());
      if (sl.setDynamicTooltip) sl.setDynamicTooltip();
      sl.onChange((v) => apply(v, false));
      slider = sl.sliderEl || null;
    });
    if (!slider) slider = setting.controlEl.querySelector('input[type=range]');
    if (slider) {
      slider.classList.add('us-slider');
      slider.setAttribute('aria-label', pref.label);
      /* move while dragging, not only when released */
      slider.addEventListener('input', () => apply(slider.value, false));
    }
    box = el('input', 'us-slider-num');
    box.type = 'number';
    box.min = String(pref.min);
    box.max = String(pref.max);
    box.step = String(pref.step || 1);
    box.value = String(current());
    box.setAttribute('aria-label', pref.label + ' in pixels');
    box.addEventListener('change', () => apply(box.value, true));
    readout = el('span', 'us-slider-unit', pref.unit);
    setting.controlEl.appendChild(box);
    setting.controlEl.appendChild(readout);
    const reset = el('button', 'us-slider-reset', 'Reset');
    reset.type = 'button';
    reset.title = 'Back to ' + (pref.def === null ? pref.defLabel : pref.def + ' ' + pref.unit);
    reset.addEventListener('click', async () => {
      await plugin.setPref(pref.key, pref.def);
      const v = current();
      if (slider) slider.value = String(v);
      box.value = String(v);
      this.afterChange(pref);
    });
    setting.controlEl.appendChild(reset);
    return setting;
  }
  afterChange(pref) {
    if (pref.key.startsWith('appearance.')) {
      if (this.sample) this.paintSample();
      if ((pref.key === 'appearance.density' && this.tab === 'appearance') || (pref.key === 'appearance.colorBadges' && this.tab === 'types')) this.display();
    }
  }

  renderGeneral(body) {
    this.heading(body, 'Opening it', 'The hotkey is set in Obsidian under Settings, Hotkeys. Search for Helm. Every web search, snippet and action you add there also becomes its own command you can bind.');
    PREFS.filter((p) => ['Behavior'].includes(p.group)).forEach((p) => this.prefSetting(body, p));
    this.heading(body, 'Where the launcher button lives', 'Choose where to click to open Helm. The floating button can sit anywhere in the Obsidian window: drag it to the spot you want and it stays there.');
    const place = (key, name, desc) => new Setting(body).setName(name).setDesc(desc).addToggle((t) => t.setValue(!!this.s.placement[key]).onChange(async (v) => {
      this.s.placement[key] = v;
      await this.plugin.saveSettings();
      this.plugin.applyPlacement();
    }));
    place('ribbon', 'Ribbon icon', 'The search icon in the ribbon, where Obsidian keeps its own icons.');
    place('statusBar', 'Status bar item', 'A small search icon at the bottom of the window.');
    place('floating', 'Floating button', 'A round button you can drag anywhere. Click it to open Helm. With the button selected, Shift and the arrow keys nudge it.');
    new Setting(body).setName('Floating button position').setDesc('Put the floating button back in the bottom right corner.').addButton((b) => b.setButtonText('Reset position').onClick(async () => {
      await this.plugin.resetFloat();
    }));
    this.heading(body, 'What it searches');
    PREFS.filter((p) => p.group === 'Search').forEach((p) => this.prefSetting(body, p));
    new Setting(body).setName('Leave these folders out').setDesc('One folder path per line, for example 00 Archive. Notes inside are never shown.').addTextArea((t) => {
      t.setValue((this.s.search.excludeFolders || []).join('\n'));
      t.onChange(async (v) => {
        this.s.search.excludeFolders = v.split('\n').map((x) => x.trim()).filter(Boolean);
        await this.plugin.saveSettings();
      });
    });
    new Setting(body).setName('Leave these file types out').setDesc('File extensions separated by commas, for example png, pdf.').addText((t) => {
      t.setValue((this.s.search.excludeExt || []).join(', '));
      t.onChange(async (v) => {
        this.s.search.excludeExt = v.split(',').map((x) => x.trim().replace(/^\./, '')).filter(Boolean);
        await this.plugin.saveSettings();
      });
    });
    this.heading(body, 'What the Enter keys do', 'Pick what Enter and its modifiers do to a note. The hints at the bottom of the window follow your choices.');
    PREFS.filter((p) => p.group === 'Keys').forEach((p) => this.prefSetting(body, p));
    this.heading(body, 'Keyword cheat sheet', 'Type any of these in Helm. Change them under Features, Web searches, Snippets and Actions.');
    const table = el('div', 'us-cheat');
    this.plugin.engine.allKeywords().forEach((k) => {
      const r = el('div', 'us-cheat-row');
      r.appendChild(el('code', 'us-cheat-kw', k.keyword));
      r.appendChild(el('span', 'us-cheat-name', k.name));
      r.appendChild(el('span', 'us-cheat-desc', k.desc));
      table.appendChild(r);
    });
    body.appendChild(table);
    this.heading(body, 'Operators you can type anywhere', 'in:folder  type:pdf  tag:#project  #project  mod:7d  -word  "exact phrase"  \' at the start for exact matching');
  }

  renderAppearance(body) {
    this.sample = el('div', 'us-sample');
    body.appendChild(this.sample);
    this.paintSample();
    PREFS.filter((p) => p.group === 'Appearance').forEach((p) => this.prefSetting(body, p));
    new Setting(body).setName('Custom accent color').setDesc('Pick any color. It overrides the Accent color choice above.').addButton((b) => b.setButtonText('Choose...').onClick(() => {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = /^#[0-9a-f]{6}$/i.test(this.s.appearance.accent) ? this.s.appearance.accent : '#7c8cff';
      input.addEventListener('change', async () => {
        await this.plugin.setPref('appearance.accent', input.value);
        this.display();
      });
      input.click();
    }));
  }

  paintSample() {
    const box = this.sample;
    clear(box);
    applyVars(box, themeVars(this.s.appearance));
    const root = el('div', 'us-root us-sample-root');
    const header = el('div', 'us-header');
    const mag = el('span', 'us-search-icon');
    mag.appendChild(icon('search', 22));
    const input = el('div', 'us-input us-sample-input', 'northwind');
    header.append(mag, input);
    root.appendChild(header);
    const list = el('div', 'us-list');
    const rows = [
      ['doc', 'Northwind - Enrichment Data Sets', '03 Projects/Northwind', { kind: 'file', badge: 'Note', file: { extension: 'md' } }],
      ['heading', 'Next action', 'Northwind POC Findings', { kind: 'heading', badge: 'Heading' }],
      ['doc', 'Northwind - AI Engine Overview.pdf', '03 Projects/Northwind', { kind: 'file', badge: 'PDF', file: { extension: 'pdf' } }],
      ['command', 'Toggle left sidebar', 'app:toggle-left-sidebar', { kind: 'command', badge: 'Command' }],
    ];
    rows.forEach((r, i) => {
      const row = el('div', 'us-row' + (i === 0 ? ' is-selected' : ''));
      if (this.s.appearance.showIcons) {
        const ic = el('span', 'us-icon');
        ic.appendChild(icon(r[0], 20));
        row.appendChild(ic);
      }
      const t = el('div', 'us-text');
      t.appendChild(el('div', 'us-title', r[1]));
      if (this.s.appearance.showPath) t.appendChild(el('div', 'us-sub', r[2]));
      row.appendChild(t);
      if (this.s.appearance.showSource) row.appendChild(badgeNode(this.s, r[3]));
      row.appendChild(el('span', 'us-hint', i === 0 ? '↵' : this.s.appearance.showHints ? modLabel() + (i + 1) : ''));
      list.appendChild(row);
    });
    root.appendChild(list);
    box.appendChild(root);
  }

  /* ----- Types: rename and recolor the bubble on each result ----- */

  renderTypes(body) {
    this.heading(body, 'Type bubbles', 'Every result carries a bubble that says what it is. Rename any type, give it a color, or add your own for a file extension. Changes show at once.');
    this.sample = el('div', 'us-sample');
    body.appendChild(this.sample);
    this.paintSample();
    const repaint = () => {
      this.paintSample();
      this.plugin.repaintLauncher();
    };
    const colorOn = PREFS.find((p) => p.key === 'appearance.colorBadges');
    this.prefSetting(body, colorOn);
    const table = el('div', 'us-types');
    const head = el('div', 'us-trow us-thead');
    ['Bubble', 'Label shown', 'Color', ''].forEach((h) => head.appendChild(el('span', null, h)));
    table.appendChild(head);
    BADGE_TYPES.forEach((bt) => {
      const row = el('div', 'us-trow');
      row.dataset.type = bt.key;
      const bubble = el('span', 'us-tbubble');
      const text = el('input', 'us-tlabel');
      text.type = 'text';
      text.spellcheck = false;
      text.placeholder = bt.label || (bt.key === 'keyword' ? 'the keyword' : 'the extension');
      const color = el('input', 'us-tcolor');
      color.type = 'color';
      const reset = el('button', 'us-tbtn', 'Default');
      reset.type = 'button';
      const descr = el('div', 'us-tdesc', bt.desc);
      const paint = () => {
        const own = typeOverride(this.s, bt.key);
        const fake = { kind: bt.key === 'note' || bt.key === 'canvas' || bt.key === 'image' || bt.key === 'pdf' || bt.key === 'file' ? 'file' : bt.key === 'setting' ? 'setting' : bt.key === 'global' ? 'global' : bt.key, badge: bt.key === 'recent' ? 'Recent' : bt.key === 'often' ? 'Often' : bt.label || (bt.key === 'keyword' ? 'ds' : 'PPTX'), file: { extension: { note: 'md', canvas: 'canvas', image: 'png', pdf: 'pdf', file: 'zip' }[bt.key] || 'md' } };
        const spec = badgeSpec(this.s, fake);
        const b = paintBadge(el('span', 'us-badge'), spec);
        clear(bubble);
        bubble.appendChild(b);
        color.value = own.color || bt.color || '#888888';
        text.value = own.label;
        reset.hidden = !own.label && !own.color;
      };
      const save = async (patch) => {
        const cur = Object.assign({ label: '', color: '' }, this.s.types[bt.key] || {}, patch);
        if (!cur.label && !cur.color) delete this.s.types[bt.key];
        else this.s.types[bt.key] = cur;
        await this.plugin.saveSettings();
        paint();
        repaint();
      };
      text.addEventListener('change', () => save({ label: text.value.trim() }));
      color.addEventListener('input', () => save({ color: color.value }));
      reset.addEventListener('click', async () => {
        delete this.s.types[bt.key];
        await this.plugin.saveSettings();
        paint();
        repaint();
      });
      paint();
      const mid = el('div', 'us-tmid');
      mid.appendChild(text);
      mid.appendChild(descr);
      if (bt.key === 'keyword') text.disabled = true;
      row.append(bubble, mid, color, reset);
      table.appendChild(row);
    });
    body.appendChild(table);

    this.heading(body, 'Your own file types', 'A type for one file extension, for example pptx labeled Deck in orange. It takes priority over the types above. Leave the label blank to keep the extension.');
    const list = el('div', 'us-xtypes');
    const draw = () => {
      clear(list);
      (this.s.extTypes || []).forEach((x, i) => {
        const row = el('div', 'us-trow us-xrow');
        const ext = el('input', 'us-tlabel us-xext');
        ext.type = 'text';
        ext.placeholder = 'extension, such as pptx';
        ext.value = x.ext || '';
        ext.spellcheck = false;
        const label = el('input', 'us-tlabel');
        label.type = 'text';
        label.placeholder = 'label, such as Deck';
        label.value = x.label || '';
        const color = el('input', 'us-tcolor');
        color.type = 'color';
        color.value = HEX6.test(x.color || '') ? x.color : '#f5a524';
        const del = el('button', 'us-tbtn mod-warning', 'Delete');
        del.type = 'button';
        const commit = async () => {
          x.ext = ext.value.trim().replace(/^\./, '').toLowerCase();
          x.label = label.value.trim();
          x.color = color.value;
          await this.plugin.saveSettings();
          repaint();
        };
        ext.addEventListener('change', commit);
        label.addEventListener('change', commit);
        color.addEventListener('input', commit);
        del.addEventListener('click', async () => {
          this.s.extTypes.splice(i, 1);
          await this.plugin.saveSettings();
          draw();
          repaint();
        });
        row.append(ext, label, color, del);
        list.appendChild(row);
      });
      if (!(this.s.extTypes || []).length) list.appendChild(el('div', 'us-items-empty', 'No file types of your own yet.'));
    };
    draw();
    body.appendChild(list);
    const add = el('button', 'mod-cta us-add', 'Add a file type');
    add.type = 'button';
    add.addEventListener('click', async () => {
      this.s.extTypes.push({ ext: '', label: '', color: '#f5a524' });
      await this.plugin.saveSettings();
      draw();
    });
    body.appendChild(add);
  }

  /* ----- Learning: what it remembers, and where it keeps that ----- */

  renderLearning(body) {
    const plugin = this.plugin;
    const s = this.s;
    this.heading(body, 'What Helm learns', 'Each time you open a result it adds one to a count for that result, and remembers which result you picked for the words you typed. Results you open often, or recently, or that you picked for the same words before, move up. It keeps counts and your typed searches, never note contents.');
    PREFS.filter((p) => p.key === 'search.learning').forEach((p) => this.prefSetting(body, p));

    this.heading(body, 'Where it keeps it');
    const where = el('div', 'us-learn-where');
    body.appendChild(where);
    const status = el('div', 'us-learn-status');
    const stats = el('div', 'us-learn-stats');
    const drawWhere = () => {
      clear(where);
      const inNote = plugin.learningInNote();
      const vaultName = plugin.app.vault.getName ? plugin.app.vault.getName() : 'your vault';
      status.textContent = inNote
        ? 'Right now it lives in a note: ' + plugin.learningPath() + '. Your preferences and snippets stay in the plugin data file.'
        : 'Right now it lives in the plugin data file: ' + vaultName + '/.obsidian/plugins/' + plugin.manifest.id + '/data.json, together with your preferences. That folder is hidden in Obsidian.';
      where.appendChild(status);
      new Setting(where).setName('Store what it learns in').setDesc('A note is easy to read, edit, back up and sync like any other note. The note is rewritten a moment after you open a result.').addDropdown((d) => {
        d.addOption('data', 'The plugin data file (default)');
        d.addOption('note', 'A note in my vault');
        d.setValue(inNote ? 'note' : 'data');
        d.onChange(async (v) => {
          const res = await plugin.setLearningStore(v, notePath.value);
          new Notice(res.message);
          this.display();
        });
      });
      const row = new Setting(where).setName('Note path').setDesc('Where the note lives, from the top of the vault. Folders are created for you. It ends in .md.');
      let notePath = null;
      row.addText((t) => {
        t.setValue(s.learning.notePath);
        t.setPlaceholder('Helm/Helm Learning.md');
        notePath = t.inputEl;
        notePath.classList.add('us-learn-path');
        t.onChange(async (v) => {
          const clean = v.trim();
          if (plugin.learningInNote()) {
            const res = await plugin.setLearningStore('note', clean);
            new Notice(res.message);
            if (res.ok) this.display();
          } else {
            s.learning.notePath = clean || DEFAULTS.learning.notePath;
            await plugin.saveSettings();
          }
        });
      });
      const bar = el('div', 'us-form-buttons us-learn-bar');
      const mk = (label, fn, cls) => {
        const b = el('button', cls || null, label);
        b.type = 'button';
        b.addEventListener('click', fn);
        bar.appendChild(b);
      };
      if (inNote) {
        mk('Open the note', () => plugin.openLearningNote());
        mk('Save it now', async () => {
          const ok = await plugin.writeLearningNote();
          if (ok) new Notice('Saved ' + plugin.learningPath());
        });
        mk('Read it again', async () => {
          await plugin.noteLearningEdited();
          new Notice('Reading ' + plugin.learningPath() + ' again');
        });
      }
      where.appendChild(bar);
    };
    drawWhere();

    this.heading(body, 'What it has learned so far');
    body.appendChild(stats);
    const listBox = el('div', 'us-learn-list');
    body.appendChild(listBox);
    const drawStats = () => {
      const u = s.usage;
      const items = Object.keys(u.items);
      const queries = Object.keys(u.queries);
      stats.textContent = items.length + (items.length === 1 ? ' result counted' : ' results counted') + ', ' + queries.length + (queries.length === 1 ? ' search remembered' : ' searches remembered') + '.';
      clear(listBox);
      const top = items.map((k) => ({ k, n: u.items[k].n, t: u.items[k].t })).sort((a, b) => b.n - a.n || b.t - a.t).slice(0, 12);
      if (!top.length) {
        listBox.appendChild(el('div', 'us-items-empty', 'Nothing yet. It fills in as you open results.'));
        return;
      }
      top.forEach((x) => {
        const row = el('div', 'us-learn-row');
        row.appendChild(el('span', 'us-learn-name', plugin.usageLabel(x.k)));
        row.appendChild(el('span', 'us-learn-n', x.n + (x.n === 1 ? ' time' : ' times')));
        const b = el('button', 'us-tbtn', 'Forget');
        b.type = 'button';
        b.addEventListener('click', async () => {
          await plugin.forgetOne(x.k);
          drawStats();
        });
        row.appendChild(b);
        listBox.appendChild(row);
      });
    };
    drawStats();
    new Setting(body).setName('Forget everything it has learned').setDesc('Clears every count and every remembered search. If learning lives in a note, the note is rewritten empty.').addButton((b) => b.setButtonText('Forget all').onClick(async () => {
      await plugin.forgetLearning();
      new Notice('Helm forgot what it had learned');
      drawStats();
    }));
  }

  renderFeatures(body) {
    this.heading(body, 'Features', 'Each feature is a source of results. Turn it off, give it its own keyword, make it rank higher or lower, or keep it out of the ordinary results and reach it by keyword only.');
    const table = el('div', 'us-ftable');
    const head = el('div', 'us-frow us-fhead');
    ['On', 'Feature', 'Keyword', 'Ranking', 'In everyday results'].forEach((h) => head.appendChild(el('span', null, h)));
    table.appendChild(head);
    FEATURES.forEach((f) => {
      const fs = featureSettings(this.s, f.id);
      const row = el('div', 'us-frow');
      const on = el('input');
      on.type = 'checkbox';
      on.checked = fs.enabled;
      on.addEventListener('change', () => this.plugin.setPref('features.' + f.id + '.enabled', on.checked));
      const name = el('div', 'us-fname');
      name.appendChild(el('div', 'us-fname-title', f.name));
      name.appendChild(el('div', 'us-fname-desc', f.desc));
      const kw = el('input', 'us-fkw');
      kw.type = 'text';
      kw.value = fs.keyword;
      kw.spellcheck = false;
      kw.addEventListener('change', async () => {
        const v = kw.value.trim();
        const taken = this.plugin.engine.allKeywords().some((k) => k.keyword.toLowerCase() === v.toLowerCase() && k.source !== f.id) || [].concat(this.s.webSearches, this.s.snippets, this.s.actions).some((x) => x.keyword && x.keyword.toLowerCase() === v.toLowerCase());
        if (/\s/.test(v) || taken) {
          new Notice(taken ? 'That keyword is already used.' : 'A keyword cannot contain spaces.');
          kw.value = featureSettings(this.s, f.id).keyword;
          return;
        }
        await this.plugin.setPref('features.' + f.id + '.keyword', v);
      });
      const wt = el('select', 'us-fweight');
      WEIGHTS.forEach(([v, l]) => {
        const o = el('option', null, l);
        o.value = String(v);
        wt.appendChild(o);
      });
      const nearest = WEIGHTS.reduce((a, b) => (Math.abs(b[0] - fs.weight) < Math.abs(a[0] - fs.weight) ? b : a));
      wt.value = String(nearest[0]);
      wt.addEventListener('change', () => this.plugin.setPref('features.' + f.id + '.weight', Number(wt.value)));
      const inDef = el('input');
      inDef.type = 'checkbox';
      inDef.checked = fs.inDefault;
      inDef.addEventListener('change', () => this.plugin.setPref('features.' + f.id + '.inDefault', inDef.checked));
      row.append(on, name, kw, wt, inDef);
      table.appendChild(row);
    });
    body.appendChild(table);
  }

  renderItems(body, kind) {
    const info = KIND_INFO[kind];
    const intro = {
      web: 'Search shortcuts. Type the keyword, a space, then what to look for: g cats opens a Google search for cats.',
      snippet: 'Text you reuse. Type the keyword and press Enter to insert it at your cursor, copy it, or append it to the open note.',
      action: 'Your own workflows. Capture a thought, make a note, open a note, run a command, or copy text, each with a keyword.',
    }[kind];
    this.heading(body, info.Noun + 's', intro);
    const add = el('button', 'mod-cta us-add', '+ Add ' + info.noun);
    add.type = 'button';
    add.addEventListener('click', () => new ItemEditorModal(this.app, this.plugin, kind, info.fresh(), true, () => this.display()).open());
    body.appendChild(add);
    const list = this.s[info.list];
    const wrap = el('div', 'us-items');
    if (!list.length) wrap.appendChild(el('div', 'us-items-empty', 'Nothing here yet.'));
    list.forEach((it, i) => {
      const row = el('div', 'us-item' + (it.enabled === false ? ' is-off' : ''));
      const on = el('input');
      on.type = 'checkbox';
      on.checked = it.enabled !== false;
      on.addEventListener('change', async () => {
        it.enabled = on.checked;
        await this.plugin.saveSettings();
        row.classList.toggle('is-off', !on.checked);
      });
      const main = el('div', 'us-item-main');
      main.appendChild(el('div', 'us-item-title', it.title));
      let sum = '';
      if (kind === 'web') sum = it.url;
      else if (kind === 'snippet') sum = it.text.replace(/\s+/g, ' ').slice(0, 80);
      else sum = this.plugin.describeAction(it, 'example');
      main.appendChild(el('div', 'us-item-sum', sum));
      const kw = el('code', 'us-item-kw', it.keyword || 'no keyword');
      const btns = el('div', 'us-item-btns');
      const mk = (label, fn, cls) => {
        const b = el('button', cls || null, label);
        b.type = 'button';
        b.addEventListener('click', fn);
        btns.appendChild(b);
      };
      mk('Edit', () => new ItemEditorModal(this.app, this.plugin, kind, it, false, () => this.display()).open());
      mk('Copy', async () => {
        const c = clone(it);
        c.id = uid(kind.slice(0, 2));
        c.title = it.title + ' copy';
        c.keyword = '';
        list.splice(i + 1, 0, c);
        await this.plugin.saveSettings();
        this.plugin.registerItemCommands();
        this.display();
      });
      mk('Up', async () => {
        if (i === 0) return;
        list.splice(i - 1, 0, list.splice(i, 1)[0]);
        await this.plugin.saveSettings();
        this.display();
      });
      mk('Delete', async () => {
        list.splice(i, 1);
        await this.plugin.saveSettings();
        this.display();
      }, 'mod-warning');
      row.append(on, main, kw, btns);
      wrap.appendChild(row);
    });
    body.appendChild(wrap);
  }

  renderData(body) {
    this.heading(body, 'Back up or move your setup', 'Export copies your features, web searches, snippets, actions and look as text. Import applies text exported from another vault. Learned usage is not included.');
    const area = el('textarea', 'us-backup');
    area.rows = 10;
    area.spellcheck = false;
    area.placeholder = 'Paste exported settings here, then press Import';
    body.appendChild(area);
    const bar = el('div', 'us-form-buttons us-backup-bar');
    const mk = (label, fn, cls) => {
      const b = el('button', cls || null, label);
      b.type = 'button';
      b.addEventListener('click', fn);
      bar.appendChild(b);
    };
    mk('Export', () => {
      area.value = this.plugin.exportConfig();
      new Notice('Settings exported below. Copy the text to keep it.');
    });
    mk('Copy to clipboard', () => {
      if (!area.value) area.value = this.plugin.exportConfig();
      this.plugin.copyText(area.value, 'Settings copied');
    });
    mk('Import', async () => {
      try {
        await this.plugin.importConfig(area.value);
        new Notice('Settings imported');
        this.display();
      } catch (e) {
        new Notice('Could not import: ' + e.message);
      }
    }, 'mod-cta');
    body.appendChild(bar);
    this.heading(body, 'Learning and reset');
    new Setting(body).setName('Forget what Helm has learned').setDesc('Clears the counts of what you opened, which boost results you use often. Where it is stored is set on the Learning tab.').addButton((b) => b.setButtonText('Forget').onClick(async () => {
      await this.plugin.forgetLearning();
      new Notice('Helm forgot its usage history');
    }));
    let armed = false;
    new Setting(body).setName('Reset everything to the defaults').setDesc('Removes your web searches, snippets, actions and every preference. Press twice to confirm.').addButton((b) => b.setButtonText('Reset').onClick(async () => {
      if (!armed) {
        armed = true;
        b.setButtonText('Press again to confirm');
        return;
      }
      await this.plugin.resetAll();
      new Notice('Helm is back to its defaults');
      this.display();
    }));
  }
}
