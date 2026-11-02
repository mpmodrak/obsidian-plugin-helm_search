/* Minimal mock of the Obsidian API pieces Helm uses. Test harness only. */
(function () {
  class TAbstractFile { constructor(path, parent) { this.path = path; this.name = path.split('/').pop(); this.parent = parent || null; } }
  class TFile extends TAbstractFile {
    constructor(path, parent, stat, content) {
      super(path, parent);
      const dot = this.name.lastIndexOf('.');
      this.extension = dot >= 0 ? this.name.slice(dot + 1) : '';
      this.basename = dot >= 0 ? this.name.slice(0, dot) : this.name;
      this.stat = stat; this._content = content || '';
    }
  }
  class TFolder extends TAbstractFile { constructor(path, parent) { super(path, parent); this.children = []; } isRoot() { return this.path === '/'; } }

  class Scope {
    constructor(parent) { this.parent = parent; this.keys = []; }
    register(mods, key, func) { const h = { mods: mods || [], key, func }; this.keys.push(h); return h; }
  }
  const isMac = false;
  function matches(evt, h) {
    const want = new Set(h.mods.map((m) => (m === 'Mod' ? (isMac ? 'Meta' : 'Ctrl') : m)));
    const have = new Set();
    if (evt.ctrlKey) have.add('Ctrl'); if (evt.metaKey) have.add('Meta'); if (evt.shiftKey) have.add('Shift'); if (evt.altKey) have.add('Alt');
    if (want.size !== have.size) return false;
    for (const w of want) if (!have.has(w)) return false;
    const k = evt.key.length === 1 ? evt.key.toLowerCase() : evt.key;
    return k === (h.key.length === 1 ? h.key.toLowerCase() : h.key);
  }
  let activeScopes = [];
  document.addEventListener('keydown', (evt) => {
    const sc = activeScopes[activeScopes.length - 1];
    if (!sc) return;
    for (let i = sc.keys.length - 1; i >= 0; i--) {
      const h = sc.keys[i];
      if (matches(evt, h)) { const r = h.func(evt, {}); if (r === false) { evt.preventDefault(); evt.stopPropagation(); return; } }
    }
  }, true);

  class Modal {
    constructor(app) {
      this.app = app;
      this.scope = new Scope(app.scope);
      this.containerEl = document.createElement('div'); this.containerEl.className = 'modal-container mod-dim';
      const bg = document.createElement('div'); bg.className = 'modal-bg';
      this.modalEl = document.createElement('div'); this.modalEl.className = 'modal';
      const closeBtn = document.createElement('div'); closeBtn.className = 'modal-close-button';
      this.titleEl = document.createElement('div'); this.titleEl.className = 'modal-title';
      this.contentEl = document.createElement('div'); this.contentEl.className = 'modal-content';
      this.modalEl.append(closeBtn, this.titleEl, this.contentEl);
      this.containerEl.append(bg, this.modalEl);
      bg.addEventListener('click', () => this.close());
      this.scope.register([], 'Escape', () => { this.close(); return false; });
    }
    open() { document.body.appendChild(this.containerEl); activeScopes.push(this.scope); this.onOpen && this.onOpen(); }
    close() { if (!this.containerEl.isConnected) return; this.onClose && this.onClose(); this.containerEl.remove(); activeScopes = activeScopes.filter((s) => s !== this.scope); }
  }
  class Notice { constructor(msg) { (window.__notices = window.__notices || []).push(String(msg)); } }
  class Plugin {
    constructor(app, manifest) { this.app = app; this.manifest = manifest; this.commands = []; this._data = null; }
    addCommand(c) { this.commands.push(c); return c; }
    addRibbonIcon(icon, title, cb) { const e = document.createElement('div'); e.className = 'side-dock-ribbon-action'; e.title = title; e.addEventListener('click', cb); this.ribbon = { icon, title, cb, el: e }; const rb = document.querySelector('.ribbon'); if (rb) rb.appendChild(e); return e; }
    addStatusBarItem() { const e = document.createElement('div'); e.className = 'status-bar-item'; const sb = document.querySelector('.status-bar'); if (sb) sb.appendChild(e); return e; }
    addSettingTab(t) { this.settingTab = t; }
    registerEvent() {}
    async loadData() { return this._data; }
    async saveData(d) { this._data = JSON.parse(JSON.stringify(d)); }
  }
  class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = document.createElement('div'); } }
  class Setting {
    constructor(el) { this.el = document.createElement('div'); this.el.className = 'setting-item'; this.info = document.createElement('div'); this.ctl = document.createElement('div'); this.ctl.className = 'setting-item-control'; this.controlEl = this.ctl; this.settingEl = this.el; this.nameEl = document.createElement('div'); this.nameEl.className = 'setting-item-name'; this.descEl = document.createElement('div'); this.descEl.className = 'setting-item-description'; this.info.append(this.nameEl, this.descEl); this.el.append(this.info, this.ctl); el.appendChild(this.el); }
    setName(n) { this.nameEl.textContent = n; return this; } setDesc(d) { this.descEl.textContent = d; return this; }
    addDropdown(cb) { const s = document.createElement('select'); const d = { addOption: (v, l) => { const o = document.createElement('option'); o.value = v; o.textContent = l; s.appendChild(o); return d; }, setValue: (v) => { s.value = v; return d; }, onChange: (f) => { s.addEventListener('change', () => f(s.value)); return d; } }; cb(d); this.ctl.appendChild(s); return this; }
    addSlider(cb) { const s = document.createElement('input'); s.type = 'range'; const d = { sliderEl: s, setLimits: (a, b, c) => { s.min = a; s.max = b; s.step = c; return d; }, setValue: (v) => { s.value = v; return d; }, setDynamicTooltip: () => d, onChange: (f) => { s.addEventListener('change', () => f(Number(s.value))); return d; } }; cb(d); this.ctl.appendChild(s); return this; }
    addToggle(cb) { const s = document.createElement('input'); s.type = 'checkbox'; const d = { setValue: (v) => { s.checked = !!v; return d; }, onChange: (f) => { s.addEventListener('change', () => f(s.checked)); return d; } }; cb(d); this.ctl.appendChild(s); return this; }
    addText(cb) { const s = document.createElement('input'); s.type = 'text'; const d = { setValue: (v) => { s.value = v; return d; }, setPlaceholder: (v) => { s.placeholder = v; return d; }, onChange: (f) => { s.addEventListener('change', () => f(s.value)); return d; }, inputEl: s }; cb(d); this.ctl.appendChild(s); return this; }
    addTextArea(cb) { const s = document.createElement('textarea'); const d = { setValue: (v) => { s.value = v; return d; }, setPlaceholder: (v) => { s.placeholder = v; return d; }, onChange: (f) => { s.addEventListener('change', () => f(s.value)); return d; }, inputEl: s }; cb(d); this.ctl.appendChild(s); return this; }
    addButton(cb) { const b = document.createElement('button'); const d = { setButtonText: (t) => { b.textContent = t; return d; }, onClick: (f) => { b.addEventListener('click', f); return d; } }; cb(d); this.ctl.appendChild(b); return this; }
  }
  class MarkdownView {}
  class Component { load() { this.loaded = true; } unload() { this.loaded = false; window.__unloaded = (window.__unloaded || 0) + 1; } }
  /* a stand-in for Obsidian's renderer: headings become h tags, other lines paragraphs, marked so tests can tell it ran */
  const MarkdownRenderer = {
    render: async (app, md, node, path, comp) => {
      node.classList.add('mock-rendered');
      window.__renderCalls = (window.__renderCalls || 0) + 1;
      String(md).split('\n').forEach((ln) => {
        const h = /^(#{1,6})\s+(.*)$/.exec(ln);
        if (h) { const e = document.createElement('h' + h[1].length); e.textContent = h[2]; node.appendChild(e); }
        else if (ln.trim()) { const p = document.createElement('p'); p.textContent = ln; node.appendChild(p); }
      });
    },
  };
  window.__obsidian = { Component, MarkdownRenderer, MarkdownView, Plugin, PluginSettingTab, Setting, Notice, Modal, Platform: { isMacOS: isMac }, TFile, TFolder, TAbstractFile, Scope };
})();
