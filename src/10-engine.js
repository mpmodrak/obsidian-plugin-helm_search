
/* ====================================================================== */
/* Content index: lowercased note text plus open tasks, built lazily.      */
/* ====================================================================== */

class ContentIndex {
  constructor(app) {
    this.app = app;
    this.map = new Map();
    this.tasks = new Map();
    this.total = 0;
    this.building = false;
    this.ready = false;
  }
  async add(file) {
    if (!(file instanceof TFile) || file.extension !== 'md') return;
    try {
      const text = await this.app.vault.cachedRead(file);
      const lower = text.slice(0, CONTENT_CAP_CHARS).toLowerCase();
      const prev = this.map.get(file.path);
      if (prev !== undefined) this.total -= prev.length;
      if (this.total + lower.length > CONTENT_TOTAL_CAP) return;
      this.map.set(file.path, lower);
      this.total += lower.length;
      const found = [];
      const lines = text.split('\n');
      for (let i = 0; i < lines.length && found.length < 100; i++) {
        const m = /^\s*[-*+]\s+\[ \]\s+(.+)$/.exec(lines[i]);
        if (m) found.push({ line: i, text: m[1].trim() });
      }
      if (found.length) this.tasks.set(file.path, found);
      else this.tasks.delete(file.path);
    } catch (e) {
      /* unreadable file, skip */
    }
  }
  remove(path) {
    const prev = this.map.get(path);
    if (prev !== undefined) this.total -= prev.length;
    this.map.delete(path);
    this.tasks.delete(path);
  }
  async build() {
    if (this.building) return;
    this.building = true;
    this.ready = false;
    this.map.clear();
    this.tasks.clear();
    this.total = 0;
    const files = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < files.length; i++) {
      await this.add(files[i]);
      if (i % 25 === 24) await new Promise((r) => setTimeout(r, 0));
    }
    this.building = false;
    this.ready = true;
  }
  has(path, token) {
    const t = this.map.get(path);
    return t !== undefined && t.indexOf(token) !== -1;
  }
}

/* ====================================================================== */
/* The engine: turns a parsed query into a ranked list of items.           */
/* An item is {id, kind, title, subtitle, badge, score, source, run(ui, o)}*/
/* ====================================================================== */

const STD_SETTING_TABS = [['editor', 'Editor'], ['file', 'Files and links'], ['appearance', 'Appearance'], ['hotkeys', 'Hotkeys'], ['plugins', 'Core plugins'], ['community-plugins', 'Community plugins'], ['about', 'About']];

class Engine {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.index = new ContentIndex(this.app);
  }
  get s() {
    return this.plugin.settings;
  }
  feat(id) {
    return featureSettings(this.s, id);
  }

  /* ----- vault metadata ----- */

  cacheOf(file) {
    try {
      return this.app.metadataCache && this.app.metadataCache.getFileCache ? this.app.metadataCache.getFileCache(file) : null;
    } catch (e) {
      return null;
    }
  }
  tagsOf(file) {
    const c = this.cacheOf(file);
    const out = [];
    if (c && c.tags) c.tags.forEach((t) => out.push(String(t.tag).replace(/^#/, '').toLowerCase()));
    if (c && c.frontmatter && c.frontmatter.tags) {
      const fm = c.frontmatter.tags;
      (Array.isArray(fm) ? fm : String(fm).split(/[,\s]+/)).forEach((t) => {
        if (t) out.push(String(t).replace(/^#/, '').toLowerCase());
      });
    }
    return out.filter((t, i) => out.indexOf(t) === i);
  }
  aliasesOf(file) {
    const c = this.cacheOf(file);
    const a = c && c.frontmatter ? c.frontmatter.aliases || c.frontmatter.alias : null;
    if (!a) return '';
    return (Array.isArray(a) ? a : [a]).join(' | ').toLowerCase();
  }
  isExcluded(file) {
    /* the note Helm keeps its learning in is never a result */
    if (this.plugin.learningInNote && this.plugin.learningInNote() && file.path === this.plugin.learningPath()) return true;
    const ex = this.s.search.excludeFolders || [];
    for (const f of ex) {
      const p = String(f).replace(/^\/+|\/+$/g, '');
      if (p && (file.path === p || file.path.startsWith(p + '/'))) return true;
    }
    const ext = (this.s.search.excludeExt || []).map((x) => String(x).replace(/^\./, '').toLowerCase());
    if (ext.includes((file.extension || '').toLowerCase())) return true;
    return false;
  }

  /* ----- entry point ----- */

  hasFilters(p) {
    return !!(p.tokens.length || p.phrases.length || p.ops.in.length || p.ops.type.length || p.ops.tag.length || p.ops.mod || p.ops.exclude.length);
  }

  compute(p) {
    const s = this.s;
    const max = Math.max(3, Number(s.general.maxResults) || 9);
    const raw = p.raw;
    if (!raw.trim()) return this.emptyState(max);

    let items = [];
    let mode = 'blend';
    if (p.browse !== null) {
      mode = 'browse';
      return { mode, items: this.browse(p.browse, max), tokens: this.browseTokens || [] };
    }
    if (p.scope) {
      mode = p.scope;
      items = this.runSource(p.scope, p, true, max);
      items.forEach((it) => this.finish(it, p, true));
      items.sort((a, b) => b.final - a.final);
      const cap = p.scope === 'files' || p.scope === 'commands' || p.scope === 'tags' || p.scope === 'tasks' || p.scope === 'headings' ? Math.max(max, 12) : 30;
      items = items.slice(0, cap);
      if (p.scope === 'files' && s.general.fallbacks) items = items.concat(this.fallbacks(p, items, false));
      return { mode, items, tokens: p.tokens };
    }

    /* default: a keyword hint, then every feature that opted into default results */
    const hint = this.keywordHint(p);
    if (hint) items.push(hint);
    const calc = this.calcItem(p);
    if (calc) items.push(calc);
    FEATURES.forEach((f) => {
      const fs = this.feat(f.id);
      if (!fs.enabled || !fs.inDefault || f.id === 'calc' || f.id === 'recent' || f.id === 'web') return;
      const got = this.runSource(f.id, p, false, max);
      got.forEach((it) => {
        it.source = it.source || f.id;
        this.finish(it, p, false);
        if (it.final >= (f.min || 0)) items.push(it);
      });
    });
    const by = {};
    items.sort((a, b) => b.final - a.final);
    const out = [];
    for (const it of items) {
      const src = it.source;
      by[src] = (by[src] || 0) + 1;
      const cap = src === 'files' ? max : 3;
      if (by[src] > cap) continue;
      out.push(it);
      if (out.length >= max) break;
    }
    const tail = s.general.fallbacks ? this.fallbacks(p, out, true) : [];
    return { mode, items: out.concat(tail), tokens: p.tokens };
  }

  finish(it, p, forced) {
    const weight = it.fixed ? 1 : this.feat(it.source || 'files').weight;
    it.final = ((it.score || 0) + this.boost(it, p)) * weight;
  }

  boost(it, p) {
    const s = this.s;
    let b = 0;
    if (!s.search.learning || !it.usageKey) {
      /* recency of edits still applies to files */
    } else {
      const u = s.usage.items[it.usageKey];
      if (u) {
        b += Math.min(70, Math.log2(1 + u.n) * 16);
        if (Date.now() - u.t < 3 * 86400000) b += 15;
      }
      const qn = (p.text || '').toLowerCase().trim();
      if (qn) {
        const m = s.usage.queries[qn];
        if (m && m[it.usageKey]) b += Math.min(120, 40 * m[it.usageKey]);
      }
    }
    if (it.kind === 'file' && s.search.recency && it.file && it.file.stat) {
      const age = (Date.now() - it.file.stat.mtime) / 86400000;
      b += s.search.recency * 14 * Math.exp(-Math.max(0, age) / 30);
    }
    return b;
  }

  runSource(id, p, forced, max) {
    switch (id) {
      case 'files': return this.srcFiles(p, forced, max);
      case 'headings': return this.srcHeadings(p, forced);
      case 'tags': return this.srcTags(p, forced);
      case 'tasks': return this.srcTasks(p, forced);
      case 'commands': return this.srcCommands(p, forced);
      case 'settings': return this.srcSettings(p, forced);
      case 'folders': return this.srcFolders(p, forced);
      case 'prefs': return this.srcPrefs(p, forced);
      case 'calc': return forced ? [this.calcItem(p, true)].filter(Boolean) : [];
      case 'recent': return this.recentItems(15, true);
      case 'web': return this.srcWeb(p, forced);
      case 'snippets': return this.srcSnippets(p, forced);
      case 'actions': return this.srcActions(p, forced);
      default: return [];
    }
  }

  /* ----- files ----- */

  fileItem(f, score, via) {
    const kind = fileKind(f);
    const parent = f.parent && f.parent.path && f.parent.path !== '/' ? f.parent.path : '/';
    return {
      id: 'file:' + f.path,
      usageKey: 'file:' + f.path,
      kind: 'file',
      source: 'files',
      file: f,
      title: f.extension === 'md' ? f.basename : f.name,
      subtitle: parent,
      badge: kind.key === 'md' ? 'Note' : kind.key === 'canvas' ? 'Canvas' : kind.key === 'image' ? 'Image' : kind.label,
      score: score,
      via: via,
      iconName: kind.icon,
    };
  }

  srcFiles(p, forced, max) {
    const s = this.s;
    const tokens = p.tokens;
    const hasText = tokens.length > 0 || p.phrases.length > 0;
    const out = [];
    const files = this.app.vault.getFiles();
    const now = Date.now();
    const content = s.search.content ? (path, t) => this.index.has(path, t) : null;
    for (const f of files) {
      const ext = (f.extension || '').toLowerCase();
      const isMd = ext === 'md' || ext === 'canvas';
      if (!isMd && !s.search.attachments) continue;
      if (this.isExcluded(f)) continue;
      if (p.ops.type.length && !p.ops.type.some((t) => t === ext || (t === 'note' && ext === 'md') || (t === 'image' && IMAGE_EXT.includes(ext)))) continue;
      if (p.ops.in.length) {
        const dir = (f.parent && f.parent.path ? f.parent.path : '').toLowerCase();
        if (!p.ops.in.every((x) => dir === x || dir.startsWith(x + '/') || dir.indexOf(x) >= 0)) continue;
      }
      if (p.ops.mod && f.stat && now - f.stat.mtime > p.ops.mod) continue;
      if (p.ops.tag.length) {
        const tags = this.tagsOf(f);
        if (!p.ops.tag.every((t) => tags.some((x) => x === t || x.startsWith(t + '/')))) continue;
      }
      const name = f.extension === 'md' ? f.basename : f.name;
      const lowName = name.toLowerCase();
      const lowPath = f.path.toLowerCase();
      if (p.ops.exclude.length && p.ops.exclude.some((x) => lowName.indexOf(x) >= 0 || lowPath.indexOf(x) >= 0 || (content && this.index.has(f.path, x)))) continue;
      if (p.phrases.length && !p.phrases.every((ph) => lowName.indexOf(ph) >= 0 || this.index.has(f.path, ph))) continue;
      if (!hasText) {
        if (!(p.ops.in.length || p.ops.type.length || p.ops.tag.length || p.ops.mod)) continue;
        out.push(this.fileItem(f, 100 + (f.stat ? f.stat.mtime / 1e13 : 0), 'filter'));
        continue;
      }
      const r = scoreText(tokens, p.exact, name, f.path, {
        alias: isMd ? this.aliasesOf(f) : '',
        fuzzy: s.search.fuzzy,
        content: content ? (t) => content(f.path, t) : null,
      });
      if (!r) continue;
      out.push(this.fileItem(f, r.score, r.via));
    }
    out.forEach((it) => this.finish(it, p, forced));
    out.sort((a, b) => b.final - a.final || a.title.localeCompare(b.title));
    return out.slice(0, 60);
  }

  /* ----- headings ----- */

  srcHeadings(p, forced) {
    const tokens = p.tokens;
    if (!tokens.length || (!forced && tokens.join(' ').length < 3)) return [];
    const out = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (this.isExcluded(f)) continue;
      const c = this.cacheOf(f);
      if (!c || !c.headings) continue;
      for (const h of c.headings) {
        const text = String(h.heading || '');
        const r = scoreText(tokens, p.exact, text, '', { fuzzy: false });
        if (!r) continue;
        out.push({
          id: 'heading:' + f.path + '#' + text,
          usageKey: 'heading:' + f.path + '#' + text,
          kind: 'heading',
          source: 'headings',
          file: f,
          heading: text,
          level: h.level || 1,
          title: text,
          subtitle: f.basename + (f.parent && f.parent.path && f.parent.path !== '/' ? '  ·  ' + f.parent.path : ''),
          badge: 'Heading',
          score: r.score - 10,
          iconName: 'heading',
        });
      }
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 40);
  }

  /* ----- tags ----- */

  srcTags(p, forced) {
    if (!forced && !p.tokens.length) return [];
    let tags = {};
    try {
      tags = this.app.metadataCache.getTags ? this.app.metadataCache.getTags() : {};
    } catch (e) {
      tags = {};
    }
    const out = [];
    const q = p.tokens.map((t) => t.replace(/^#/, ''));
    Object.keys(tags).forEach((tag) => {
      const bare = tag.replace(/^#/, '');
      let score = 150;
      if (q.length) {
        const r = scoreText(q, p.exact, bare, '', { fuzzy: this.s.search.fuzzy });
        if (!r) return;
        score = r.score;
      } else {
        score = 100 + Math.min(80, tags[tag]);
      }
      out.push({
        id: 'tag:' + tag,
        kind: 'tag',
        source: 'tags',
        tag: bare,
        title: '#' + bare,
        subtitle: tags[tag] + (tags[tag] === 1 ? ' note' : ' notes') + '. Enter lists them.',
        badge: 'Tag',
        score: score,
        iconName: 'hash',
        run: (ui) => {
          ui.setQuery('tag:' + bare + ' ');
          return 'keep';
        },
      });
    });
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 30);
  }

  /* ----- tasks ----- */

  srcTasks(p, forced) {
    if (!this.s.search.content) {
      return forced ? [{ id: 'hint:tasks-off', kind: 'empty', source: 'tasks', title: 'Task search needs note text search', subtitle: 'Turn on Search inside note text in Helm preferences.', score: 0, fixed: true }] : [];
    }
    const out = [];
    const tokens = p.tokens;
    this.index.tasks.forEach((list, path) => {
      const f = this.app.vault.getAbstractFileByPath(path);
      if (!(f instanceof TFile) || this.isExcluded(f)) return;
      for (const t of list) {
        let score = 100 + (f.stat ? f.stat.mtime / 1e13 : 0);
        if (tokens.length) {
          const r = scoreText(tokens, p.exact, t.text, '', { fuzzy: false });
          if (!r) continue;
          score = r.score;
        } else if (!forced) {
          continue;
        }
        out.push({
          id: 'task:' + path + ':' + t.line,
          kind: 'task',
          source: 'tasks',
          file: f,
          line: t.line,
          title: t.text,
          subtitle: f.basename,
          badge: 'Task',
          score: score,
          iconName: 'check',
        });
      }
    });
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 40);
  }

  /* ----- commands ----- */

  srcCommands(p, forced) {
    let list = [];
    try {
      list = this.app.commands && this.app.commands.listCommands ? this.app.commands.listCommands() : [];
    } catch (e) {
      list = [];
    }
    if (!forced && !p.tokens.length) return [];
    const out = [];
    for (const c of list) {
      let score = 100;
      if (p.tokens.length) {
        const r = scoreText(p.tokens, p.exact, c.name, c.id, { fuzzy: this.s.search.fuzzy });
        if (!r) continue;
        score = r.score;
      }
      out.push({
        id: 'cmd:' + c.id,
        usageKey: 'cmd:' + c.id,
        kind: 'command',
        source: 'commands',
        cmd: c,
        title: c.name,
        subtitle: c.id,
        badge: 'Command',
        score: score,
        iconName: 'command',
        run: (ui) => {
          ui.afterClose(() => {
            try {
              this.app.commands.executeCommandById(c.id);
            } catch (e) {
              new Notice('Helm could not run that command');
            }
          });
        },
      });
    }
    out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return out.slice(0, 40);
  }

  /* ----- settings pages ----- */

  settingTabs() {
    const st = this.app.setting;
    const out = [];
    const add = (t, group) => {
      if (t && t.id && t.name && !out.some((x) => x.id === t.id)) out.push({ id: t.id, name: t.name, group: group });
    };
    try {
      (st && st.settingTabs ? st.settingTabs : []).forEach((t) => add(t, 'Settings'));
      (st && st.pluginTabs ? st.pluginTabs : []).forEach((t) => add(t, 'Plugin options'));
    } catch (e) {
      /* fall back below */
    }
    if (!out.length) STD_SETTING_TABS.forEach(([id, name]) => add({ id, name }, 'Settings'));
    return out;
  }

  srcSettings(p, forced) {
    if (!forced && !p.tokens.length) return [];
    const out = [];
    for (const t of this.settingTabs()) {
      let score = 100;
      if (p.tokens.length) {
        const r = scoreText(p.tokens, p.exact, t.name, t.group, { fuzzy: this.s.search.fuzzy });
        if (!r) continue;
        score = r.score;
      }
      out.push({
        id: 'setting:' + t.id,
        usageKey: 'setting:' + t.id,
        kind: 'setting',
        source: 'settings',
        title: t.name,
        subtitle: 'Open ' + t.group.toLowerCase() + ': ' + t.name,
        badge: 'Settings',
        score: score,
        iconName: 'gear',
        run: (ui) => {
          ui.afterClose(() => {
            try {
              this.app.setting.open();
              this.app.setting.openTabById(t.id);
            } catch (e) {
              new Notice('Open Settings and look for ' + t.name);
            }
          });
        },
      });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 20);
  }

  /* ----- folders ----- */

  srcFolders(p, forced) {
    if (!p.tokens.length) return [];
    const out = [];
    for (const f of this.app.vault.getAllLoadedFiles()) {
      if (!(f instanceof TFolder) || !f.path || f.path === '/') continue;
      const r = scoreText(p.tokens, p.exact, f.name, f.path, { fuzzy: this.s.search.fuzzy });
      if (!r) continue;
      out.push({
        id: 'folder:' + f.path,
        kind: 'folder',
        source: 'folders',
        folder: f,
        title: f.name,
        subtitle: '/' + f.path,
        badge: 'Folder',
        score: r.score,
        iconName: 'folder',
        isDir: 1,
      });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 12);
  }

  stripVaultPrefix(raw) {
    let q = raw.replace(/^~/, '');
    const vaultName = this.app.vault.getName ? this.app.vault.getName() : '';
    if (vaultName) {
      const marker = '/' + vaultName + '/';
      const at = q.indexOf(marker);
      if (at >= 0) q = q.slice(at + marker.length - 1);
      else if (q.endsWith('/' + vaultName)) q = '/';
    }
    return q;
  }

  browse(raw, max) {
    const path = this.stripVaultPrefix(raw);
    const p = path.replace(/^\/+/, '');
    const endsWithSlash = p === '' || p.endsWith('/');
    const segs = p.split('/').filter((x, i, a) => x !== '' || i === a.length - 1);
    let partial = '';
    let folderPath = '';
    if (endsWithSlash) {
      folderPath = p.replace(/\/+$/, '');
    } else {
      partial = segs.pop() || '';
      folderPath = segs.join('/');
    }
    this.browsePath = folderPath;
    const folder = folderPath === '' ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(folderPath);
    if (!(folder instanceof TFolder)) return [{ id: 'empty', kind: 'empty', title: 'No such folder', subtitle: '/' + folderPath }];
    const tokens = partial.toLowerCase().split(/\s+/).filter(Boolean);
    this.browseTokens = tokens;
    const out = [];
    for (const k of folder.children.slice()) {
      const name = k instanceof TFile && k.extension === 'md' ? k.basename : k.name;
      const r = tokens.length ? scoreText(tokens, false, name, k.path, null) : { score: 0 };
      if (!r) continue;
      if (k instanceof TFolder) {
        out.push({ id: 'folder:' + k.path, kind: 'folder', source: 'folders', folder: k, title: k.name, subtitle: '/' + k.path, badge: 'Folder', final: r.score, isDir: 1, iconName: 'folder' });
      } else {
        const it = this.fileItem(k, r.score, 'browse');
        it.title = name;
        it.subtitle = '/' + k.path;
        it.final = r.score;
        it.isDir = 0;
        out.push(it);
      }
    }
    out.sort((a, b) => b.isDir - a.isDir || b.final - a.final || a.title.localeCompare(b.title));
    const res = out.slice(0, 40);
    return res.length ? res : [{ id: 'empty', kind: 'empty', title: 'Nothing here', subtitle: '/' + folderPath }];
  }

  /* ----- recent and most used ----- */

  recentItems(max, forScope) {
    let paths = [];
    try {
      paths = this.app.workspace.getLastOpenFiles ? this.app.workspace.getLastOpenFiles() : [];
    } catch (e) {
      paths = [];
    }
    const seen = new Set();
    const out = [];
    paths.forEach((pth, i) => {
      const f = this.app.vault.getAbstractFileByPath(pth);
      if (f instanceof TFile && !seen.has(pth) && !this.isExcluded(f)) {
        seen.add(pth);
        const it = this.fileItem(f, 300 - i, 'recent');
        it.badge = 'Recent';
        it.source = 'recent';
        out.push(it);
      }
    });
    if (this.s.search.learning) {
      const used = Object.keys(this.s.usage.items)
        .filter((k) => k.startsWith('file:'))
        .map((k) => ({ k, u: this.s.usage.items[k] }))
        .sort((a, b) => b.u.n - a.u.n)
        .slice(0, 6);
      used.forEach((x, i) => {
        const pth = x.k.slice(5);
        const f = this.app.vault.getAbstractFileByPath(pth);
        if (f instanceof TFile && !seen.has(pth) && !this.isExcluded(f)) {
          seen.add(pth);
          const it = this.fileItem(f, 200 - i, 'used');
          it.badge = 'Often';
          it.source = 'recent';
          out.push(it);
        }
      });
    }
    out.forEach((it) => { it.final = it.score; });
    return out.slice(0, max);
  }

  /* ----- calculator ----- */

  calcItem(p, forced) {
    if (!this.feat('calc').enabled) return null;
    const src = forced ? p.arg : p.raw.trim();
    if (!src) return forced ? { id: 'calc:hint', kind: 'empty', title: 'Type a sum, such as 12*7+3 or 20% of 450', subtitle: 'Enter copies the answer', score: 0, fixed: true, final: 0 } : null;
    if (!forced) {
      if (/^\d{4}-\d{1,2}-\d{1,2}/.test(src)) return null;
      if (!/[-+*/^%×÷]|\b(sqrt|abs|round|floor|ceil|sin|cos|tan|ln|log)\b/i.test(src)) return null;
      if (!/^[\d\s.,+\-*/^%()×÷a-z]+$/i.test(src) || !/\d/.test(src)) return null;
    }
    let expr = src.replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/i, '($1/100)*$2');
    const v = calculate(expr);
    if (v === null) return forced ? { id: 'calc:bad', kind: 'empty', title: 'Not a calculation yet', subtitle: src, score: 0, fixed: true, final: 0 } : null;
    const shown = formatNumber(v);
    return {
      id: 'calc:' + src,
      kind: 'calc',
      source: 'calc',
      title: '= ' + shown,
      subtitle: src + '  ·  Enter copies the answer',
      badge: 'Calculator',
      score: 900,
      final: 900,
      fixed: true,
      iconName: 'calc',
      value: shown,
      run: (ui) => {
        this.plugin.copyText(shown, 'Copied ' + shown);
      },
    };
  }

  /* ----- web searches ----- */

  webItem(w, arg) {
    const q = arg || '';
    return {
      id: 'web:' + w.id,
      usageKey: 'web:' + w.id,
      kind: 'web',
      source: 'web',
      web: w,
      title: q ? 'Search ' + w.title + ' for "' + q + '"' : w.title + ' search',
      subtitle: q ? this.plugin.webUrl(w, q) : 'Type what to search for. Keyword: ' + (w.keyword || 'none'),
      badge: 'Web',
      score: 150,
      iconName: 'globe',
      run: (ui) => {
        if (!q) {
          ui.setQuery((w.keyword || '?') + ' ');
          return 'keep';
        }
        this.plugin.openUrl(this.plugin.webUrl(w, q));
      },
    };
  }
  srcWeb(p, forced) {
    if (!forced) return [];
    const list = (this.s.webSearches || []).filter((w) => w.enabled !== false);
    if (p.item) return [this.webItem(p.item, p.arg)];
    return list.map((w) => this.webItem(w, p.arg)).filter(Boolean);
  }

  /* ----- snippets ----- */

  snippetItem(sn, arg, preview) {
    return {
      id: 'snippet:' + sn.id,
      usageKey: 'snippet:' + sn.id,
      kind: 'snippet',
      source: 'snippets',
      snippet: sn,
      arg: arg || '',
      title: sn.title,
      subtitle: (sn.keyword ? sn.keyword + '  ·  ' : '') + (sn.mode === 'copy' ? 'Copies' : sn.mode === 'append' ? 'Appends to the open note' : 'Inserts at the cursor') + ': ' + sn.text.replace(/\s+/g, ' ').slice(0, 60),
      badge: 'Snippet',
      score: 150,
      iconName: 'text',
      run: (ui) => {
        ui.afterClose(() => this.plugin.runSnippet(sn, arg || ''));
      },
    };
  }
  srcSnippets(p, forced) {
    const list = (this.s.snippets || []).filter((x) => x.enabled !== false);
    if (p.item) return [this.snippetItem(p.item, p.arg)];
    const out = [];
    for (const sn of list) {
      let score = 150;
      if (p.tokens.length) {
        const r = scoreText(p.tokens, p.exact, sn.title, sn.keyword || '', { fuzzy: false });
        if (!r) continue;
        score = r.score;
      } else if (!forced) {
        continue;
      }
      const it = this.snippetItem(sn, '');
      it.score = score;
      out.push(it);
    }
    return out;
  }

  /* ----- actions ----- */

  actionItem(a, arg) {
    const needs = a.needsQuery && !arg;
    return {
      id: 'action:' + a.id,
      usageKey: 'action:' + a.id,
      kind: 'action',
      source: 'actions',
      action: a,
      arg: arg || '',
      title: a.title,
      subtitle: needs ? 'Type what to use, then press Enter  ·  ' + (a.keyword || 'no keyword') : this.plugin.describeAction(a, arg),
      badge: 'Action',
      score: 150,
      iconName: 'bolt',
      run: (ui) => {
        if (needs) {
          ui.setQuery((a.keyword || '') + ' ');
          return 'keep';
        }
        ui.afterClose(() => this.plugin.runAction(a, arg || ''));
      },
    };
  }
  srcActions(p, forced) {
    const list = (this.s.actions || []).filter((x) => x.enabled !== false);
    if (p.item) return [this.actionItem(p.item, p.arg)];
    const out = [];
    for (const a of list) {
      let score = 150;
      if (p.tokens.length) {
        const r = scoreText(p.tokens, p.exact, a.title, a.keyword || '', { fuzzy: false });
        if (!r) continue;
        score = r.score;
      } else if (!forced) {
        continue;
      }
      const it = this.actionItem(a, '');
      it.score = score;
      out.push(it);
    }
    return out;
  }

  /* ----- preferences from the search box ----- */

  prefValueLabel(pref) {
    const v = readPref(this.s, pref.key);
    if (pref.type === 'bool') return v ? 'On' : 'Off';
    if (pref.type === 'range') return v + ' ' + pref.unit;
    const hit = (pref.options() || []).find((o) => String(o[0]) === String(v));
    return hit ? hit[1] : String(v);
  }
  prefItem(pref, mode, opt) {
    const plugin = this.plugin;
    if (pref.type === 'bool') {
      const on = !!readPref(this.s, pref.key);
      return {
        id: 'pref:' + pref.key,
        kind: 'pref',
        source: 'prefs',
        title: pref.label + ': ' + (on ? 'On' : 'Off'),
        subtitle: 'Enter turns it ' + (on ? 'off' : 'on') + '  ·  ' + pref.group,
        badge: 'Preference',
        score: 150,
        iconName: 'sliders',
        run: async (ui) => {
          await plugin.setPref(pref.key, !on);
          ui.refresh();
          return 'keep';
        },
      };
    }
    if (mode === 'step') {
      const cur = Number(readPref(this.s, pref.key));
      const isNow = opt.delta === 0 && !opt.reset;
      return {
        id: 'pref:' + pref.key + ':' + opt.id,
        kind: 'pref',
        source: 'prefs',
        title: pref.label + ': ' + opt.label,
        subtitle: isNow ? 'Current setting  ·  ' + pref.desc : opt.reset ? 'Enter goes back to the default' : 'Enter applies it now, the window stays open',
        badge: 'Preference',
        score: isNow ? 140 : 150,
        iconName: 'sliders',
        isCurrent: isNow,
        run: async (ui) => {
          if (isNow) return 'keep';
          const next = opt.reset ? (pref.def === null ? null : pref.def) : Math.min(pref.max, Math.max(pref.min, cur + opt.delta));
          await plugin.setPref(pref.key, next);
          ui.refresh();
          return 'keep';
        },
      };
    }
    if (mode === 'option') {
      const cur = String(readPref(this.s, pref.key)) === String(opt[0]);
      return {
        id: 'pref:' + pref.key + ':' + opt[0],
        kind: 'pref',
        source: 'prefs',
        title: pref.label + ': ' + opt[1] + (cur ? '  ✓' : ''),
        subtitle: cur ? 'Current setting' : 'Enter applies it now',
        badge: 'Preference',
        score: cur ? 140 : 150,
        iconName: 'sliders',
        isCurrent: cur,
        run: async (ui) => {
          await plugin.setPref(pref.key, opt[0]);
          ui.refresh();
          return 'keep';
        },
      };
    }
    return {
      id: 'pref:' + pref.key,
      kind: 'pref',
      source: 'prefs',
      title: pref.label + ': ' + this.prefValueLabel(pref),
      subtitle: 'Enter shows the choices  ·  ' + pref.group,
      badge: 'Preference',
      score: 150,
      iconName: 'sliders',
      run: (ui) => {
        ui.setQuery('pref ' + pref.label.toLowerCase() + ' ');
        return 'keep';
      },
    };
  }
  srcPrefs(p, forced) {
    const tokens = p.tokens;
    if (!forced && !tokens.length) return [];
    const scored = [];
    PREFS.forEach((pref) => {
      let score = 100;
      if (tokens.length) {
        const r = scoreText(tokens, p.exact, pref.label, pref.group, { fuzzy: false });
        if (!r) {
          /* also match a current option name, so "pref slate" finds Theme */
          const opt = pref.type === 'enum' ? (pref.options() || []).find((o) => tokens.every((t) => String(o[1]).toLowerCase().indexOf(t) >= 0)) : null;
          if (!opt) return;
          score = 60;
        } else {
          score = r.score;
        }
      }
      scored.push({ pref, score });
    });
    scored.sort((a, b) => b.score - a.score);
    /* drill into the options when one enum preference is the clear match */
    let labelMatches = scored.filter((x) => tokens.length && scoreText(tokens, p.exact, x.pref.label, '', {}) !== null);
    if (labelMatches.length > 1) {
      /* "text size" also matches "Preview text size", but it names Text size exactly */
      const typed = tokens.join(' ');
      const exact = labelMatches.filter((x) => x.pref.label.toLowerCase() === typed);
      if (exact.length === 1) labelMatches = exact;
    }
    if (forced && labelMatches.length === 1 && labelMatches[0].pref.type === 'enum') {
      const pref = labelMatches[0].pref;
      return (pref.options() || []).map((o) => this.prefItem(pref, 'option', o));
    }
    if (forced && labelMatches.length === 1 && labelMatches[0].pref.type === 'range') {
      const pref = labelMatches[0].pref;
      const cur = Number(readPref(this.s, pref.key));
      const steps = [
        { id: 'now', delta: 0, label: cur + ' ' + pref.unit + '  ✓' },
        { id: 'minus1', delta: -1, label: 'smaller by 1 ' + pref.unit + ' (' + Math.max(pref.min, cur - 1) + ')' },
        { id: 'plus1', delta: 1, label: 'larger by 1 ' + pref.unit + ' (' + Math.min(pref.max, cur + 1) + ')' },
        { id: 'minus4', delta: -4, label: 'smaller by 4 ' + pref.unit + ' (' + Math.max(pref.min, cur - 4) + ')' },
        { id: 'plus4', delta: 4, label: 'larger by 4 ' + pref.unit + ' (' + Math.min(pref.max, cur + 4) + ')' },
        { id: 'reset', delta: 0, reset: true, label: 'back to the default' + (pref.def === null ? ' (' + pref.defLabel + ')' : ' (' + pref.def + ' ' + pref.unit + ')') },
      ];
      return steps.map((o) => this.prefItem(pref, 'step', o));
    }
    const out = scored.slice(0, forced ? 30 : 3).map((x) => {
      const it = this.prefItem(x.pref, 'list');
      it.score = x.score;
      return it;
    });
    if (forced) {
      out.push({
        id: 'pref:open-settings',
        kind: 'pref',
        source: 'prefs',
        title: 'Open all Helm preferences',
        subtitle: 'Features, web searches, snippets, actions and appearance in Obsidian settings',
        badge: 'Preference',
        score: 10,
        iconName: 'gear',
        run: (ui) => {
          ui.afterClose(() => this.plugin.openSettings());
        },
      });
    }
    return out;
  }

  /* ----- keyword hint, fallbacks, empty state ----- */

  allKeywords() {
    const out = [];
    FEATURES.forEach((f) => {
      const fs = this.feat(f.id);
      if (fs.enabled && fs.keyword) out.push({ keyword: fs.keyword, name: f.name, desc: f.desc, symbol: !/^[a-z0-9]/i.test(fs.keyword), source: f.id });
    });
    const lists = [['web', this.s.webSearches, 'Search the web'], ['snippets', this.s.snippets, 'Snippet'], ['actions', this.s.actions, 'Action']];
    lists.forEach(([fid, list, label]) => {
      if (!this.feat(fid).enabled) return;
      (list || []).forEach((x) => {
        if (x.enabled !== false && x.keyword) out.push({ keyword: x.keyword, name: x.title, desc: label, symbol: false, source: fid, custom: true });
      });
    });
    return out;
  }
  keywordHint(p) {
    const raw = p.raw.trim();
    if (!raw || /\s/.test(raw)) return null;
    const low = raw.toLowerCase();
    const hit = this.allKeywords().find((k) => !k.symbol && k.keyword.toLowerCase() === low);
    if (!hit) return null;
    return {
      id: 'kw:' + hit.keyword,
      kind: 'keyword',
      source: 'files',
      title: hit.name,
      subtitle: hit.desc + '  ·  Press Tab or Enter to start',
      badge: hit.keyword,
      score: 800,
      final: 800,
      fixed: true,
      iconName: hit.custom ? 'bolt' : 'search',
      fill: hit.keyword + ' ',
      run: (ui) => {
        ui.setQuery(hit.keyword + ' ');
        return 'keep';
      },
    };
  }
  fallbacks(p, shown, isDefault) {
    const out = [];
    const text = p.text.trim();
    if (!text || p.ops.in.length || p.ops.type.length) return out;
    const plugin = this.plugin;
    const exact = shown.some((it) => it.kind === 'file' && it.title.toLowerCase() === text.toLowerCase());
    if (!exact) {
      out.push({
        id: 'create:' + text,
        kind: 'create',
        source: 'files',
        title: 'Create note "' + text + '"',
        subtitle: 'Makes a new empty note and opens it',
        badge: 'Create',
        final: -1,
        fixed: true,
        iconName: 'plus',
        run: (ui) => {
          ui.afterClose(() => plugin.createNote(text));
        },
      });
    }
    out.push({
      id: 'global:' + text,
      kind: 'global',
      source: 'files',
      title: 'Show results for "' + text + '" in Obsidian search',
      subtitle: 'Hands the search to the core Search pane',
      badge: 'Search',
      final: -2,
      fixed: true,
      iconName: 'search',
      run: (ui) => {
        ui.afterClose(() => plugin.globalSearch(text));
      },
    });
    if (isDefault && this.feat('web').enabled && this.feat('web').inDefault) {
      (this.s.webSearches || []).filter((w) => w.enabled !== false && w.fallback).forEach((w) => {
        const it = this.webItem(w, text);
        it.final = -3;
        it.fixed = true;
        out.push(it);
      });
    }
    return out;
  }

  emptyState(max) {
    const items = [];
    const s = this.s;
    const recent = this.feat('recent').enabled ? this.recentItems(Math.max(3, Math.min(max, 6)), false) : [];
    recent.forEach((it, i) => {
      if (i === 0) it.section = 'Recent and often used';
      items.push(it);
    });
    const kws = this.allKeywords().filter((k) => k.source !== 'recent' && k.source !== 'folders' && k.source !== 'calc');
    const pick = [];
    ['g', 'cap', '>', 'todo', 'tag', 'h', 'pref', 'ds'].forEach((want) => {
      const hit = kws.find((k) => k.keyword === want);
      if (hit) pick.push(hit);
    });
    pick.forEach((k, i) => {
      items.push({
        id: 'tip:' + k.keyword,
        kind: 'keyword',
        source: 'files',
        title: k.name,
        subtitle: 'Type ' + k.keyword + (k.symbol ? '' : ' and a space') + '. ' + k.desc,
        badge: k.keyword,
        iconName: k.custom ? 'bolt' : 'search',
        fill: k.keyword + (k.symbol ? '' : ' '),
        section: i === 0 ? 'Things you can type' : undefined,
        final: 0,
        run: (ui) => {
          ui.setQuery(k.keyword + (k.symbol ? '' : ' '));
          return 'keep';
        },
      });
    });
    items.push({
      id: 'tip:customize',
      kind: 'keyword',
      source: 'files',
      title: 'Customize Helm',
      subtitle: 'Add web searches, snippets and actions, rebind keys, change the look',
      badge: 'Preferences',
      iconName: 'gear',
      final: 0,
      run: (ui) => {
        ui.afterClose(() => this.plugin.openSettings());
      },
    });
    return { mode: 'empty', items, tokens: [] };
  }
}
