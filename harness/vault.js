/* Fake vault shaped like a typical NotesVault, so screenshots show realistic rows. */
(function () {
  const { TFile, TFolder } = window.__obsidian;
  const root = new TFolder('/'); root.name = '';
  const folders = { '': root };
  const all = [root];
  const files = [];
  function folderFor(path) {
    if (folders[path] !== undefined) return folders[path];
    const idx = path.lastIndexOf('/');
    const parent = folderFor(idx < 0 ? '' : path.slice(0, idx));
    const f = new TFolder(path, parent); parent.children.push(f); folders[path] = f; all.push(f); return f;
  }
  function add(path, size, mod, content) {
    const idx = path.lastIndexOf('/');
    const parent = folderFor(idx < 0 ? '' : path.slice(0, idx));
    const f = new TFile(path, parent, { size, ctime: mod - 86400000 * 3, mtime: mod }, content);
    parent.children.push(f); files.push(f); all.push(f); return f;
  }
  const now = Date.UTC(2026, 9, 27, 18, 0, 0);
  const fm = (id, title, extra) => '---\ntask_id: "' + id + '"\ntask_type: "note"\noriginal_title: "' + title + '"\nstatus: complete\n' + (extra || '') + 'vault_path: "NotesVault/03 Projects/Northwind"\n---\n> [!abstract] At a glance\n> - Twenty real public data sets, each with a link, a join key and a plain description.\n\n> [!summary] Bottom line\n> Northwind can build the first model on public data now and swap in vendor data later.\n\n## What changed\nThe fields were re-ranked by how many of them join to the student ID.\n\n## Next action\n- [ ] Pick the three data sets to load first\n- [ ] Send the join-key table to the team\n- [x] Rank the fields\n\n## Related\n#project #northwind-college\n';
  const P = '03 Projects/Northwind/';
  add(P + 'Northwind - Enrichment Data Sets for the Analytics Team.md', 131000, now - 3600e3, fm('t-id', 'Using the data, and the context of what we are piloting', 'aliases: [Analytics data, Enrichment sets]\ntags: [project, enrichment]\n'));
  add(P + 'Northwind - Independent Review of the AI Engine.md', 54000, now - 9e6, fm('t-id', 'Independent review'));
  add(P + 'Northwind Lead Scoring Findings.md', 88000, now - 5e7, fm('t-id', 'Lead scoring findings'));
  add(P + 'Northwind POC Findings Deck - Slide Notes.md', 41000, now - 7e7, fm('t-id', 'POC findings deck'));
  add(P + 'Northwind Predictive Platform POC Findings - Acme.pptx', 4200000, now - 9e7, '');
  add(P + 'Untitled.canvas', 2200, now - 1e8, '{}');
  add(P + 'Northwind Lead Scoring Findings - slide 20.png', 310000, now - 5e7, '');
  add(P + 'Northwind Lead Scoring Findings - slide 19.png', 298000, now - 5e7, '');
  add(P + 'Northwind - AI Engine Overview v3.2.pdf', 1800000, now - 8e7, '');
  add('03 Projects/Harbor Health (Example Ventures)/Harbor Health (Example Ventures) - Status and Vision.md', 22000, now - 4e6, fm('t-id', 'Harbor Health status'));
  add('03 Projects/Contoso Foundation/Contoso Community College Systems One-Pager.md', 12000, now - 2e8, fm('t-id', 'Contoso one-pager'));
  add('03 Projects/Voice Assistants White Paper/Voice Assistants White Paper - Draft.md', 64000, now - 3e8, fm('t-id', 'Voice AI'));
  add('02 Research/Example Bank Agent-to-Agent Risk/Example Bank Agent-to-Agent Banking Risk - How a Bank Can Tell Who Is Acting.md', 25063, now - 100000, fm('t-id', 'Example bank agent-to-agent', 'tags: [research, banking]\n'));
  add('02 Research/Model Selection/Model Selection Playbook - Picking the Right Model.md', 47000, now - 6e8, fm('t-id', 'Model selection'));
  add('01 Topics/Team Starter Kit.md', 15000, now - 7e8, fm('t-id', 'Starter kit'));
  add('80 Ops Core/Team Operating Instructions.md', 54702, now - 2e5, fm('rulebook', 'Rulebook', 'tags: [ops]\n'));
  add('80 Ops Core/Ops Index - Every Standing Rule in One Place.md', 9000, now - 3e5, fm('index', 'Index'));
  add('99 Assets/Acme Offerings Taxonomy/Acme Offerings Sankey - 5 Interactive Five-Layer Spine.html', 190000, now - 4e8, '');
  add('99 Assets/Pilot Experiment Deck.pptx', 5100000, now - 5e8, '');
  add('Welcome.md', 600, now - 9e8, '# Welcome\nThis is your new vault.');

  const byPath = {}; all.forEach((f) => { byPath[f.path] = f; });
  const handlers = {};
  const opened = [];
  const metaOf = (f) => {
    const t = f._content || '';
    const headings = []; const tags = []; const fmm = {};
    let body = t;
    const m = /^---\n([\s\S]*?)\n---\n/.exec(t);
    if (m) {
      body = t.slice(m[0].length);
      m[1].split('\n').forEach((ln) => {
        const kv = /^([a-z_]+):\s*(.*)$/i.exec(ln);
        if (!kv) return;
        const v = kv[2].trim();
        fmm[kv[1]] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(',').map((x) => x.trim()) : v.replace(/^"|"$/g, '');
      });
    }
    body.split('\n').forEach((ln, i) => {
      const h = /^(#{1,6})\s+(.*)$/.exec(ln);
      if (h) headings.push({ heading: h[2].trim(), level: h[1].length, position: { start: { line: i } } });
      else (ln.match(/(^|\s)#[A-Za-z][\w\-\/]*/g) || []).forEach((x) => tags.push({ tag: x.trim() }));
    });
    return { headings, tags, frontmatter: Object.keys(fmm).length ? fmm : undefined };
  };
  const app = {
    scope: new window.__obsidian.Scope(null),
    vault: {
      getName: () => 'NotesVault', getRoot: () => root,
      getFiles: () => files.slice(), getMarkdownFiles: () => files.filter((f) => f.extension === 'md'),
      getAllLoadedFiles: () => all.slice(),
      getAbstractFileByPath: (p) => byPath[p] || null,
      createFolder: async (p) => { const f = folderFor(p); byPath[p] = f; return f; },
      modify: async (f, c) => { f._content = c; (window.__modified = window.__modified || []).push(f.path); },
      cachedRead: async (f) => f._content, read: async (f) => f._content,
      create: async (p, c) => { const f = add(p, c.length, Date.now(), c); byPath[p] = f; (window.__created = window.__created || []).push(p); return f; },
      adapter: {
        exists: async (p) => Object.prototype.hasOwnProperty.call(window.__disk, p) || !!byPath[p],
        read: async (p) => { if (Object.prototype.hasOwnProperty.call(window.__disk, p)) return window.__disk[p]; if (byPath[p]) return byPath[p]._content; throw new Error('ENOENT ' + p); },
        write: async (p, data) => {
          if (window.__failWrites) throw new Error('disk is read-only');
          window.__disk[p] = data;
          let f = byPath[p];
          if (!f) { f = add(p, data.length, Date.now(), data); byPath[p] = f; } else { f._content = data; }
          window.__adapterWrites = (window.__adapterWrites || 0) + 1;
          setTimeout(() => (handlers.modify || []).forEach((h) => h(f)), 20);
        },
      },
      getResourcePath: (f) => 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f8f"/><stop offset="1" stop-color="#d9a441"/></linearGradient></defs><rect width="320" height="200" fill="url(#g)"/><text x="160" y="108" font-size="22" text-anchor="middle" fill="#fff" font-family="sans-serif">' + f.name.slice(-22) + '</text></svg>'),
      on: (n, f) => { (handlers[n] = handlers[n] || []).push(f); return { n, f }; },
    },
    workspace: {
      onLayoutReady: (f) => f(),
      getLastOpenFiles: () => ['03 Projects/Northwind/Northwind - Enrichment Data Sets for the Analytics Team.md', '02 Research/Example Bank Agent-to-Agent Risk/Example Bank Agent-to-Agent Banking Risk - How a Bank Can Tell Who Is Acting.md', '80 Ops Core/Team Operating Instructions.md', 'Welcome.md', '03 Projects/Contoso Foundation/Contoso Community College Systems One-Pager.md'],
      getActiveFile: () => byPath['03 Projects/Northwind/Northwind - Enrichment Data Sets for the Analytics Team.md'],
      activeEditor: { editor: { replaceSelection: (t) => { (window.__inserted = window.__inserted || []).push(t); } } },
      openLinkText: async (link, src, where) => { opened.push({ link, where }); },
      getLeaf: (where) => ({ openFile: async (f, state) => { opened.push({ path: f.path, where, state }); } }),
    },
    commands: {
      listCommands: () => [
        { id: 'app:toggle-left-sidebar', name: 'Toggle left sidebar' }, { id: 'editor:toggle-bold', name: 'Toggle bold' },
        { id: 'graph:open', name: 'Graph view: Open graph view' }, { id: 'daily-notes', name: 'Daily notes: Open today\'s daily note' },
        { id: 'helm:toggle-style', name: 'Helm: Switch Helm style (Alfred or Slack)' }, { id: 'workspace:close', name: 'Close current tab' },
      ],
      executeCommandById: (id) => { (window.__ran = window.__ran || []).push(id); return true; },
    },
    metadataCache: { getFileCache: (f) => (f.extension === 'md' ? metaOf(f) : null), getTags: () => { const out = {}; files.forEach((f) => { const m = metaOf(f); m.tags.forEach((x) => { out[x.tag] = (out[x.tag] || 0) + 1; }); (m.frontmatter && m.frontmatter.tags ? [].concat(m.frontmatter.tags) : []).forEach((x) => { out['#' + x] = (out['#' + x] || 0) + 1; }); }); return out; } },
    fileManager: { getNewFileParent: () => root, generateMarkdownLink: (f, src, sub) => '[' + f.basename + (sub || '') + '](' + encodeURI(f.path) + ')' },
    internalPlugins: { getPluginById: (id) => (id === 'global-search' ? { instance: { openGlobalSearch: (q) => { (window.__global = window.__global || []).push(q); } } } : null), getEnabledPluginById: () => null },
    setting: { settingTabs: [{ id: 'editor', name: 'Editor' }, { id: 'file', name: 'Files and links' }, { id: 'appearance', name: 'Appearance' }, { id: 'hotkeys', name: 'Hotkeys' }, { id: 'plugins', name: 'Core plugins' }], pluginTabs: [{ id: 'smart-connections', name: 'Smart Connections' }, { id: 'helm', name: 'Helm' }], open() { window.__settingOpen = true; }, openTabById(id) { window.__settingTab = id; } },
  };
  window.__disk = {};
  window.__fire = (n, f) => (handlers[n] || []).forEach((h) => h(f));
  window.__app = app; window.__opened = opened;
})();
