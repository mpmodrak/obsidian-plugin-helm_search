/* Functional and visual test of Helm 0.2 against the mocked Obsidian API.
 * Run:  NODE_PATH=$(npm root -g) node harness/run.js
 * It prints PASS or FAIL per check, writes screenshots to harness/shots/, and exits 1 on any FAIL.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: ok ? '' : detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail) });
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1480, height: 1000 } });
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, 'index.html'));
  await page.evaluate(() => window.__ready);

  const settle = (ms) => page.waitForTimeout(ms || 120);
  const open = async (q) => {
    await page.evaluate((q) => { if (window.__plugin.modal) window.__plugin.modal.close(); window.__plugin.openLauncher(q || ''); }, q || '');
    await settle(100);
  };
  const type = async (t) => { await page.fill('.us-input', t); await settle(120); };
  const rows = () => page.$$eval('.us-row', (rs) => rs.map((r) => ({ t: r.querySelector('.us-title').textContent, sub: r.querySelector('.us-sub').textContent, badge: (r.querySelector('.us-badge') || {}).textContent || '', sel: r.classList.contains('is-selected'), kind: r.className.replace(/.*kind-(\S+).*/, '$1') })));
  const titles = async () => (await rows()).map((r) => r.t);
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
  const settings = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__plugin.settings)));
  const press = async (k) => { await page.keyboard.press(k); await settle(100); };
  const reset = async () => { await page.evaluate(async () => { await window.__plugin.resetAll(); window.__opened.length = 0; window.__ran = []; window.__urls.length = 0; window.__inserted = []; window.__clip = ''; window.__created = []; window.__modified = []; }); };

  /* ---------------- boot ---------------- */
  const cmdIds = await page.evaluate(() => window.__plugin.commands.map((c) => c.id));
  check('boot: no page errors', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);
  check('boot: scope commands registered for hotkeys', ['open', 'scope-tasks', 'scope-headings', 'action-ac-capture', 'web-ws-google', 'snippet-sn-date', 'cycle-theme', 'preferences'].every((id) => cmdIds.includes(id)), cmdIds);

  /* ---------------- empty state ---------------- */
  await open('');
  await shot('01-empty-state');
  let r = await rows();
  check('empty: recent files shown first', r[0].kind === 'file' && r[0].badge === 'Recent', r.slice(0, 2));
  check('empty: keyword tips offered', r.some((x) => x.kind === 'keyword' && x.t === 'Google'), r.map((x) => x.t));

  /* ---------------- omni blending ---------------- */
  await open('');
  await type('northwind'); await shot('02-omni-notes');
  r = await rows();
  check('omni: notes found by name', r[0].kind === 'file' && /Northwind/.test(r[0].t), r.slice(0, 3));
  await type('toggle');
  r = await rows();
  check('omni: commands appear alongside notes with no prefix', r.some((x) => x.kind === 'command'), r.map((x) => x.t));
  await type('next action'); await shot('03-omni-headings');
  r = await rows();
  check('omni: headings are found', r.some((x) => x.kind === 'heading'), r.map((x) => x.kind + ':' + x.t));
  await type('appearance');
  r = await rows();
  check('omni: settings pages are found', r.some((x) => x.kind === 'setting' && x.t === 'Appearance'), r.map((x) => x.kind + ':' + x.t));
  await type('12*7+3'); await shot('04-omni-calc');
  r = await rows();
  check('calc: 12*7+3 = 87 on top', r[0].kind === 'calc' && r[0].t === '= 87', r.slice(0, 2));
  await type('20% of 450');
  r = await rows();
  check('calc: percent of', r[0].kind === 'calc' && r[0].t === '= 90', r.slice(0, 2));
  await type('(2+3)*4^2');
  r = await rows();
  check('calc: precedence and parens', r[0].kind === 'calc' && r[0].t === '= 80', r.slice(0, 2));
  await type('2026-10-28');
  r = await rows();
  check('calc: a date is not a sum', !r.some((x) => x.kind === 'calc'), r.map((x) => x.t));
  await type('banking');
  r = await rows();
  check('omni: fallbacks offered (create, vault search, web)', r.some((x) => x.kind === 'create') && r.some((x) => x.kind === 'global') && r.some((x) => x.kind === 'web'), r.map((x) => x.kind));
  await type('swap in vendor'); await settle(250);
  r = await rows();
  check('content search with a snippet line', r[0].kind === 'file' && /vendor/i.test(r[0].sub), r.slice(0, 2));

  /* ---------------- operators ---------------- */
  await type('in:"03 Projects/Contoso" ');
  r = await rows();
  const chipText = await page.$$eval('.us-chip', (c) => c.map((x) => x.textContent));
  check('operator: in: filters and shows a chip', r.some((x) => /Contoso/.test(x.t)) && !r.some((x) => /Northwind/.test(x.t)) && chipText.length === 1, { r: r.map((x) => x.t), chipText });
  await shot('05-operator-chip');
  await page.click('.us-chip'); await settle(100);
  check('operator: clicking a chip removes it from the query', (await page.$eval('.us-input', (n) => n.value)).trim() === '' && (await page.$$('.us-chip')).length === 0);
  await type('type:pdf ');
  r = await rows();
  check('operator: type:pdf lists only PDFs', r.length > 0 && r.every((x) => x.kind !== 'file' || /\.pdf|AI Engine Overview/.test(x.t)), r.map((x) => x.t));
  await type('#ops ');
  r = await rows();
  check('operator: #tag filters to tagged notes', r.some((x) => /Operating Instructions/.test(x.t)) && !r.some((x) => /Contoso/.test(x.t)), r.map((x) => x.t));
  await type('college -review');
  r = await rows();
  check('operator: -word excludes', !r.some((x) => /Independent Review/.test(x.t)) && r.some((x) => /Northwind/.test(x.t)), r.map((x) => x.t));
  await type('mod:1d post');
  r = await rows();
  check('operator: mod:1d keeps only recently edited', r.length > 0 && !r.some((x) => /Lead Scoring/.test(x.t)), r.map((x) => x.t));

  /* ---------------- keyword scopes ---------------- */
  await type('todo ');
  r = await rows(); await shot('06-scope-tasks');
  check('scope: todo lists open tasks only', r.length >= 2 && r[0].kind === 'task' && r.some((x) => /Pick the three data sets/.test(x.t)) && !r.some((x) => /Rank the fields/.test(x.t)), r.map((x) => x.t));
  const scopePill = await page.$eval('.us-scope', (n) => n.textContent);
  check('scope: pill shows the active feature', scopePill === 'Open tasks', scopePill);
  await type('todo join');
  r = await rows();
  check('scope: todo narrows by words', r.length >= 1 && r.every((x) => x.kind !== 'task' || /join/i.test(x.t)), r.map((x) => x.t));
  await type('tag ');
  r = await rows(); await shot('07-scope-tags');
  check('scope: tag lists tags', r.length >= 3 && r[0].kind === 'tag', r.map((x) => x.t));
  await type('tag project'); await press('Enter');
  check('scope: Enter on a tag lists its notes', (await page.$eval('.us-input', (n) => n.value)).startsWith('tag:project') && (await rows()).some((x) => x.kind === 'file'), await page.$eval('.us-input', (n) => n.value));
  await type('h next');
  r = await rows();
  check('scope: h jumps to headings', r.length >= 1 && r.every((x) => x.kind === 'heading'), r.map((x) => x.kind));
  await press('Enter');
  check('scope: Enter on a heading opens it at that heading', (await page.evaluate(() => window.__opened.slice(-1)[0])).link.endsWith('#Next action'), await page.evaluate(() => window.__opened.slice(-1)));
  await open('> toggle');
  r = await rows(); await shot('08-scope-commands');
  check('scope: > lists commands', r.length >= 2 && r.every((x) => x.kind === 'command'), r.map((x) => x.kind));
  await press('Enter');
  check('scope: Enter runs the command', (await page.evaluate(() => window.__ran.slice(-1)[0])) === 'editor:toggle-bold' || (await page.evaluate(() => window.__ran.length)) > 0);
  await open('set app');
  r = await rows();
  check('scope: set lists settings pages', r.length >= 1 && r[0].t === 'Appearance', r.map((x) => x.t));
  await press('Enter'); await settle(100);
  check('scope: Enter opens that settings page', (await page.evaluate(() => window.__settingTab)) === 'appearance');
  await open('/03 Projects/Northwind/'); await shot('09-scope-browse');
  r = await rows();
  check('scope: / browses folders', r.length >= 5 && r.some((x) => /Enrichment/.test(x.t)), r.map((x) => x.t));
  await type('/03 Pro');
  r = await rows();
  check('scope: partial path filters', r.some((x) => x.t === '03 Projects'), r.map((x) => x.t));
  await type('~/Library/Mobile Documents/iCloud~md~obsidian/Documents/NotesVault/03 Projects/Northwind/');
  check('scope: absolute iCloud vault path is accepted', (await rows()).length >= 5);
  await open('/03 Projects/'); await press('Tab');
  check('browse: Tab completes into the folder', (await page.$eval('.us-input', (n) => n.value)).startsWith('/03 Projects/'), await page.$eval('.us-input', (n) => n.value));

  /* ---------------- preferences from the search box ---------------- */
  await reset();
  await open('pref ');
  r = await rows(); await shot('10-pref-list');
  check('prefs: pref lists preferences with current values', r.length >= 10 && r.some((x) => /^Theme: Midnight/.test(x.t)), r.map((x) => x.t));
  await type('pref theme');
  r = await rows(); await shot('11-pref-theme-options');
  check('prefs: a clear match drills into its choices', r.length === 6 && r.some((x) => /Slate/.test(x.t)), r.map((x) => x.t));
  const slateIdx = r.findIndex((x) => /Slate/.test(x.t));
  for (let i = 0; i < slateIdx; i++) await page.keyboard.press('ArrowDown');
  await press('Enter'); await settle(150);
  let st = await settings();
  const bgNow = await page.$eval('.us-container', (n) => n.style.getPropertyValue('--us-bg'));
  check('prefs: Enter applies the theme immediately and saves it', st.appearance.theme === 'slate' && /30,38,48/.test(bgNow), { theme: st.appearance.theme, bgNow });
  check('prefs: window stays open after applying a preference', !!(await page.$('.us-root')));
  await shot('12-pref-applied-slate');
  await type('pref slate');
  r = await rows();
  check('prefs: finds a preference by one of its choices', r.some((x) => /^Theme/.test(x.t)), r.map((x) => x.t));
  await type('inside note text');
  r = await rows();
  check('prefs: matching preferences surface in everyday results', r.some((x) => x.kind === 'pref' && /inside note text/.test(x.t)), r.map((x) => x.kind + ':' + x.t));
  const prefRow = r.findIndex((x) => x.kind === 'pref');
  for (let i = 0; i < prefRow; i++) await page.keyboard.press('ArrowDown');
  await press('Enter'); await settle(100);
  st = await settings();
  check('prefs: a toggle flips from the search box', st.search.content === false, st.search.content);
  await reset();

  /* ---------------- web searches ---------------- */
  await open('g cats and dogs');
  r = await rows(); await shot('13-web-search');
  check('web: keyword + text offers that search', r.length === 1 && /Google/.test(r[0].t) && /q=cats%20and%20dogs/.test(r[0].sub), r);
  await press('Enter');
  check('web: Enter opens the URL', (await page.evaluate(() => window.__urls.slice(-1)[0])) === 'https://www.google.com/search?q=cats%20and%20dogs', await page.evaluate(() => window.__urls));
  await open('? vault');
  r = await rows();
  check('web: ? lists every web search', r.length >= 5, r.map((x) => x.t));

  /* ---------------- snippets ---------------- */
  await open('ds');
  r = await rows();
  check('keywords: a bare keyword shows a hint row', r[0].kind === 'keyword', r.slice(0, 2));
  await press('Tab');
  check('keywords: Tab starts the keyword', (await page.$eval('.us-input', (n) => n.value)) === 'ds ');
  await type('tk call vendor'); await shot('14-snippet-with-argument');
  r = await rows();
  check('snippets: keyword with text shows the snippet', r.length === 1 && r[0].kind === 'snippet', r);
  await press('Enter'); await settle(150);
  const ins = await page.evaluate(() => window.__inserted.slice());
  check('snippets: Enter inserts expanded text at the cursor', ins.length === 1 && /^- \[ \] call vendor \(\d{4}-\d{2}-\d{2}\)$/.test(ins[0]), ins);
  await open('mtg '); await press('Enter'); await settle(120);
  check('snippets: multi-line template expands the date', /## Meeting \d{4}-\d{2}-\d{2}\n\n\*\*Attendees/.test((await page.evaluate(() => window.__inserted.slice(-1)[0])) || ''));

  /* ---------------- actions ---------------- */
  await open('cap buy oat milk'); await shot('15-action-capture');
  r = await rows();
  check('actions: capture shows what it will do', r.length === 1 && /Inbox\.md/.test(r[0].sub), r);
  await press('Enter'); await settle(200);
  const created = await page.evaluate(() => window.__created.slice());
  const inbox = await page.evaluate(() => window.__app.vault.getAbstractFileByPath('Inbox.md') && window.__app.vault.getAbstractFileByPath('Inbox.md')._content);
  check('actions: capture creates Inbox.md with a dated task', created.includes('Inbox.md') && /^- \[ \] buy oat milk \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}\)\n$/.test(inbox || ''), { created, inbox });
  await open('cap second thought'); await press('Enter'); await settle(200);
  const inbox2 = await page.evaluate(() => window.__app.vault.getAbstractFileByPath('Inbox.md')._content);
  check('actions: capture appends on the second use', (inbox2.match(/- \[ \]/g) || []).length === 2, inbox2);
  await open('cap'); await type('cap ');
  r = await rows();
  check('actions: keyword without text asks for the text', r.length === 1 && /Type what to use/.test(r[0].sub), r);
  await open('n My New Idea'); await press('Enter'); await settle(200);
  check('actions: new note is created and opened', (await page.evaluate(() => window.__created)).includes('My New Idea.md') && (await page.evaluate(() => window.__opened.slice(-1)[0].path)) === 'My New Idea.md');
  await open('daily'); await press('Tab'); await settle(80);
  r = await rows();
  check('actions: command action is offered after the keyword', r.length === 1 && r[0].kind === 'action', r);
  await press('Enter'); await settle(120);
  check('actions: command action runs the command id', (await page.evaluate(() => window.__ran.slice(-1)[0])) === 'daily-notes');

  /* ---------------- more-actions menu and Enter keys ---------------- */
  await reset();
  await open('northwind'); await press('Control+k'); await shot('16-actions-menu');
  const menu = await page.$$eval('.us-actions-item', (n) => n.map((x) => x.textContent));
  check('menu: Mod+K lists actions for the note', menu.includes('Copy a [[wikilink]]') && menu.includes('Reveal in the file explorer') && menu.some((m) => /alias/.test(m)), menu);
  await press('ArrowDown'); await press('ArrowDown');
  const idx = menu.indexOf('Copy a [[wikilink]]');
  for (let i = 2; i < idx; i++) await page.keyboard.press('ArrowDown');
  await press('Enter'); await settle(120);
  check('menu: choosing an action runs it', /^\[\[Northwind/.test((await page.evaluate(() => window.__clip)) || ''), await page.evaluate(() => window.__clip));
  await open('northwind'); await press('Control+Enter'); await settle(100);
  check('keys: Mod+Enter opens in a new tab by default', (await page.evaluate(() => window.__opened.slice(-1)[0])).where === 'tab');
  await page.evaluate(async () => { await window.__plugin.setPref('keys.enter', 'copy-path'); await window.__plugin.setPref('keys.shift', 'copy-url'); });
  await open('northwind');
  const foot = await page.$eval('.us-footer', (n) => n.textContent);
  check('keys: footer hints follow the customized keys', /Copy the vault path/.test(foot) && /obsidian:\/\/ link/.test(foot), foot);
  await shot('17-custom-keys-footer');
  await press('Enter'); await settle(120);
  check('keys: customized Enter copies the path', /^03 Projects\/Northwind\//.test((await page.evaluate(() => window.__clip)) || ''), await page.evaluate(() => window.__clip));
  await open('northwind'); await press('Shift+Enter'); await settle(120);
  check('keys: customized Shift+Enter copies an obsidian:// link', /^obsidian:\/\/open\?vault=NotesVault&file=03%20Projects\/Northwind%20College\//.test((await page.evaluate(() => window.__clip)) || ''), await page.evaluate(() => window.__clip));
  await reset();

  /* ---------------- learning ---------------- */
  await open('northwind');
  const before = await titles();
  const target = before[3];
  for (let n = 0; n < 3; n++) {
    await open('northwind'); const rs = await titles(); const at = rs.indexOf(target);
    for (let i = 0; i < at; i++) await page.keyboard.press('ArrowDown');
    await press('Enter'); await settle(60);
  }
  await open('northwind');
  const after = await titles();
  check('learning: what you open for a query rises for it', after.indexOf(target) < before.indexOf(target) && after.indexOf(target) <= 1, { before: before.slice(0, 5), after: after.slice(0, 5), target });
  await page.evaluate(async () => { await window.__plugin.setPref('search.learning', false); });
  await open('northwind');
  const noLearn = await titles();
  check('learning: can be turned off', noLearn.join('|') === before.join('|'), { before: before.slice(0, 4), noLearn: noLearn.slice(0, 4) });
  await reset();

  /* ---------------- exclusions ---------------- */
  await open('northwind');
  await page.evaluate(async () => { window.__plugin.settings.search.excludeFolders = ['03 Projects/Northwind']; });
  await type('northwind ');
  r = await rows();
  check('exclude: left-out folders never show', !r.some((x) => x.kind === 'file' && /^Northwind/.test(x.t)) && r.some((x) => x.kind === 'file'), r.map((x) => x.kind + '|' + x.sub + '|' + x.t));
  await reset();

  /* ---------------- features: turn off, rename keyword ---------------- */
  await page.evaluate(async () => { await window.__plugin.setPref('features.commands.enabled', false); });
  await open('toggle');
  r = await rows();
  check('features: a disabled feature leaves everyday results', !r.some((x) => x.kind === 'command'), r.map((x) => x.kind));
  await page.evaluate(async () => { await window.__plugin.setPref('features.tasks.keyword', 'tasks'); });
  await open('tasks ');
  r = await rows();
  check('features: a renamed keyword works', r.length >= 1 && r[0].kind === 'task', r.map((x) => x.kind));
  await page.evaluate(async () => { await window.__plugin.setPref('features.headings.inDefault', false); });
  await open('next action');
  r = await rows();
  check('features: out-of-everyday features stay reachable by keyword only', !r.some((x) => x.kind === 'heading'), r.map((x) => x.kind));
  await reset();

  /* ---------------- appearance ---------------- */
  const themes = ['midnight', 'paper', 'slate', 'sepia', 'contrast', 'native'];
  for (let i = 0; i < themes.length; i++) {
    await page.evaluate(async (t) => { await window.__plugin.setPref('appearance.theme', t); }, themes[i]);
    await open('northwind');
    await shot('20-theme-' + themes[i]);
  }
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.theme', 'paper'); await window.__plugin.setPref('appearance.accent', '#34c38f'); await window.__plugin.setPref('appearance.width', 860); await window.__plugin.setPref('appearance.density', 'spacious'); await window.__plugin.setPref('appearance.preview', 'side'); });
  await open('harborview');
  await shot('21-custom-look');
  const w = await page.$eval('.us-modal', (n) => n.getBoundingClientRect().width);
  check('appearance: width and accent preferences take effect', w > 1000 && (await page.$eval('.us-container', (n) => n.style.getPropertyValue('--us-accent'))) === '#34c38f', w);
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.preview', 'off'); });
  await open('northwind');
  check('appearance: preview can be switched off', (await page.$eval('.us-preview', (n) => n.hidden)) === true);
  await reset();

  /* ---------------- preview ---------------- */
  await open('northwind');
  check('preview: auto shows it for a note', (await page.$eval('.us-preview', (n) => n.hidden)) === false);
  await press('Control+y');
  check('preview: Mod+Y toggles it', (await page.$eval('.us-preview', (n) => n.hidden)) === true);
  await open('Lead Scoring Findings - slide 20'); await settle(200);
  await shot('22-preview-image');
  check('preview: images render', !!(await page.$('.us-preview img.us-img')));
  await open('ds ');
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.preview', 'side'); });
  await open('mtg '); await settle(150);
  check('preview: snippets show their expansion', /## Meeting \d{4}/.test(await page.$eval('.us-pre', (n) => n.textContent)));
  await reset();

  /* ---------------- settings tab ---------------- */
  await page.keyboard.press('Escape'); await settle(150);
  await page.evaluate(() => document.querySelectorAll('.modal-container.us-container').forEach((n) => n.remove()));
  const tabInfo = async (id) => {
    await page.keyboard.press('Escape'); await settle(60);
    await page.evaluate((id) => {
      const tab = window.__plugin.settingTab;
      tab.tab = id; tab.display();
      document.querySelectorAll('.us-settings').forEach((n) => n.remove());
      const holder = document.createElement('div'); holder.id = 'settings-holder'; holder.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;overflow:auto;background:#1e1e1e;color:#dcddde;padding:24px 60px;z-index:60;font-size:14px;--background-modifier-border:#3a3a3a;--background-secondary:#262626;--text-muted:#999;--text-normal:#dcddde;--interactive-accent:#7b6cd9';
      const old = document.getElementById('settings-holder'); if (old) old.remove();
      holder.appendChild(tab.containerEl); document.body.appendChild(holder);
    }, id);
    await settle(100);
  };
  for (const id of ['general', 'appearance', 'features', 'web', 'snippets', 'actions', 'data']) {
    await tabInfo(id);
    await shot('30-settings-' + id);
  }
  const errsAfterTabs = logs.length;
  check('settings: every tab renders without errors', errsAfterTabs === 0, logs);

  await tabInfo('features');
  const frows = await page.$$eval('.us-frow:not(.us-fhead)', (n) => n.length);
  check('settings: features tab lists every feature', frows === 13, frows);
  await page.evaluate(() => { const row = document.querySelectorAll('.us-frow:not(.us-fhead)')[3]; const kw = row.querySelector('.us-fkw'); kw.value = 'g'; kw.dispatchEvent(new Event('change')); });
  await settle(80);
  check('settings: a keyword already used by a web search is refused', (await settings()).features.tasks === undefined || (await settings()).features.tasks.keyword === undefined || (await settings()).features.tasks.keyword === 'todo', (await settings()).features);

  await tabInfo('web');
  await page.click('.us-add'); await settle(100);
  await shot('31-editor-web');
  await page.fill('.us-form .us-field:nth-child(1) input', 'DuckDuckGo');
  await page.fill('.us-form .us-field:nth-child(2) input', 'g');
  await page.fill('.us-form .us-field:nth-child(3) input', 'https://duckduckgo.com/?q={query}');
  await page.click('.us-form-buttons .mod-cta'); await settle(100);
  check('editor: a duplicate keyword is rejected with a message', (await page.$eval('.us-form-error', (n) => !n.hidden && /already used/.test(n.textContent))));
  await page.fill('.us-form .us-field:nth-child(2) input', 'ddg');
  await page.click('.us-form-buttons .mod-cta'); await settle(150);
  check('editor: saving adds it to the list', (await page.$$eval('.us-item-title', (n) => n.map((x) => x.textContent))).includes('DuckDuckGo'));
  await open('ddg ducks');
  r = await rows();
  check('editor: the new web search works in the launcher at once', r.length === 1 && /DuckDuckGo/.test(r[0].t), r);
  const cmdIds2 = await page.evaluate(() => window.__plugin.commands.map((c) => c.id));
  check('editor: a new item also becomes a bindable command', cmdIds2.some((id) => id.startsWith('web-ws-')), cmdIds2.filter((id) => id.startsWith('web-')));
  await tabInfo('snippets');
  await page.click('.us-add'); await settle(100);
  await page.fill('.us-form .us-field:nth-child(1) input', 'Sign off');
  await page.fill('.us-form .us-field:nth-child(2) input', 'so');
  await page.fill('.us-form .us-field:nth-child(3) textarea', 'Thanks,\nExample User {date:MMM D}');
  await page.waitForTimeout(100);
  await shot('32-editor-snippet');
  await page.click('.us-form-buttons .mod-cta'); await settle(150);
  await open('so ');
  r = await rows();
  check('editor: a new snippet works', r.length === 1 && r[0].kind === 'snippet', r);
  await tabInfo('actions');
  await page.click('.us-add'); await settle(100);
  await page.fill('.us-form .us-field:nth-child(1) input', 'Open the rulebook');
  await page.fill('.us-form .us-field:nth-child(2) input', 'rb');
  await page.selectOption('.us-form .us-field:nth-child(3) select', 'open-note');
  await page.fill('.us-form .us-field:nth-child(4) input', '80 Ops Core/Team Operating Instructions.md');
  await page.waitForTimeout(100);
  await shot('33-editor-action');
  await page.click('.us-form-buttons .mod-cta'); await settle(150);
  await open('rb'); await press('Tab'); await press('Enter'); await settle(150);
  check('editor: an open-note alias opens that note', (await page.evaluate(() => window.__opened.slice(-1)[0].path)) === '80 Ops Core/Team Operating Instructions.md', await page.evaluate(() => window.__opened.slice(-1)));
  await tabInfo('actions');
  await shot('34-settings-actions-after');

  /* ---------------- backup ---------------- */
  const exported = await page.evaluate(() => window.__plugin.exportConfig());
  const parsed = JSON.parse(exported);
  check('backup: export has no usage data and includes my items', !parsed.usage && parsed.webSearches.some((w) => w.keyword === 'ddg') && parsed.actions.some((a) => a.keyword === 'rb'));
  await reset();
  check('backup: reset removes custom items', !(await settings()).webSearches.some((w) => w.keyword === 'ddg'));
  await page.evaluate(async (t) => { await window.__plugin.importConfig(t); }, exported);
  check('backup: import restores them', (await settings()).webSearches.some((w) => w.keyword === 'ddg') && (await settings()).actions.some((a) => a.keyword === 'rb'));
  const bad = await page.evaluate(async () => { try { await window.__plugin.importConfig('not json'); return 'accepted'; } catch (e) { return e.message; } });
  check('backup: bad import is refused', /not valid JSON/.test(bad), bad);
  await reset();

  /* ---------------- migration from 0.1.0 ---------------- */
  const mig = await page.evaluate(() => { const p = window.__plugin; return p.migrateV1({ style: 'slack', maxResults: 10, searchContent: false, showPreview: true, recentQueries: ['a'] }); });
  check('migration: 0.1.0 settings carry over', mig.appearance.theme === 'paper' && mig.general.maxResults === 10 && mig.search.content === false && mig.appearance.preview === 'side', mig);
  const merged = await page.evaluate(() => { const p = window.__plugin; return p.settings && 1; });

  /* ---------------- narrow window ---------------- */
  await page.setViewportSize({ width: 520, height: 900 });
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.preview', 'side'); });
  await open('northwind');
  await shot('40-narrow-window');
  const overflow = await page.evaluate(() => document.querySelector('.us-modal').scrollWidth > document.querySelector('.us-modal').clientWidth + 2);
  check('narrow: no horizontal overflow in a narrow window', !overflow);
  await page.setViewportSize({ width: 1480, height: 1000 });
  await reset();

  /* ---------------- final tally ---------------- */
  check('end: no page errors or warnings during the whole run', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);
  let fail = 0;
  checks.forEach((c) => {
    if (!c.ok) fail++;
    console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : '  ->  ' + c.detail.slice(0, 400)));
  });
  console.log('\n' + (checks.length - fail) + ' of ' + checks.length + ' checks passed');
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
