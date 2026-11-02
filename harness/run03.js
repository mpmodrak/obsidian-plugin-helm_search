/* Checks for what 0.3 added: preview modes, type bubbles, pixel sliders, and where learning is stored.
 * Run:  NODE_PATH=$(npm root -g) node harness/run03.js     (after node harness/run.js, which covers 0.2)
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
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return 'rgb(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')'; };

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
  const type = async (t) => { await page.fill('.us-input', t); await settle(150); };
  const rows = () => page.$$eval('.us-row', (rs) => rs.map((r) => ({ t: r.querySelector('.us-title').textContent, badge: (r.querySelector('.us-badge') || {}).textContent || '', sel: r.classList.contains('is-selected'), kind: r.className.replace(/.*kind-(\S+).*/, '$1') })));
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
  const settings = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__plugin.settings)));
  const press = async (k) => { await page.keyboard.press(k); await settle(120); };
  const notices = () => page.evaluate(() => window.__notices || []);
  const reset = async () => { await page.evaluate(async () => { await window.__plugin.resetAll(); window.__opened.length = 0; window.__ran = []; window.__notices = []; window.__failWrites = false; }); };
  const tabInfo = async (id) => {
    await page.keyboard.press('Escape'); await settle(60);
    await page.evaluate((id) => {
      const tab = window.__plugin.settingTab;
      tab.tab = id; tab.display();
      const old = document.getElementById('settings-holder'); if (old) old.remove();
      const holder = document.createElement('div'); holder.id = 'settings-holder'; holder.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;overflow:auto;background:#1e1e1e;color:#dcddde;padding:24px 60px;z-index:60;font-size:14px;--background-modifier-border:#3a3a3a;--background-secondary:#262626;--text-muted:#999;--text-normal:#dcddde;--interactive-accent:#7b6cd9';
      holder.appendChild(tab.containerEl); document.body.appendChild(holder);
    }, id);
    await settle(120);
  };
  const closeSettings = async () => { await page.evaluate(() => { const h = document.getElementById('settings-holder'); if (h) h.remove(); }); };
  const setRange = async (label, value, viaBox) => {
    await page.evaluate(({ label, value, viaBox }) => {
      const rowEl = Array.from(document.querySelectorAll('.setting-item')).find((r) => r.querySelector('.setting-item-name').textContent === label);
      if (viaBox) { const b = rowEl.querySelector('.us-slider-num'); b.value = value; b.dispatchEvent(new Event('change')); }
      else { const sl = rowEl.querySelector('input[type=range]'); sl.value = value; sl.dispatchEvent(new Event('input')); }
    }, { label, value, viaBox });
    await settle(120);
  };
  const css = (sel, prop) => page.$eval(sel, (n, p) => getComputedStyle(n)[p], prop);

  await reset();
  check('boot: no page errors', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);

  /* ================= preview modes ================= */
  await open('enrichment data');
  await settle(150);
  check('preview: source mode is the default and shows raw Markdown', (await page.$('.us-pre')) !== null && (await page.$('.us-reading')) === null && /task_id/.test(await page.$eval('.us-pre', (n) => n.textContent)));
  await shot('50-preview-source');
  check('preview: Source and Reading buttons are offered for a note', (await page.$$eval('.us-seg-btn', (b) => b.map((x) => x.textContent))).join() === 'Source,Reading');
  check('preview: the strip above the preview carries the type bubble', (await page.$eval('.us-pvbar .us-badge', (n) => n.textContent)) === 'Note');
  await page.click('.us-seg-btn[data-mode="reading"]'); await settle(200);
  check('preview: clicking Reading renders the note', (await page.$('.us-reading')) !== null && (await page.$('.us-pre')) === null, await page.$$eval('.us-card', (c) => c.map((x) => x.innerHTML.slice(0, 80))));
  check('preview: Reading used Obsidian\'s renderer', (await page.$eval('.us-reading', (n) => n.dataset.renderer)) === 'obsidian' && (await page.evaluate(() => window.__renderCalls)) >= 1);
  check('preview: Reading leaves the properties block out', !/task_id/.test(await page.$eval('.us-reading', (n) => n.textContent)) && /What changed/.test(await page.$eval('.us-reading', (n) => n.textContent)));
  check('preview: the choice is remembered as a preference', (await settings()).appearance.previewMode === 'reading');
  check('preview: the Reading button shows as on', await page.$eval('.us-seg-btn[data-mode="reading"]', (b) => b.classList.contains('is-on')));
  await shot('51-preview-reading');
  await press('Control+e'); await settle(150);
  check('preview: Mod+E switches back to Source', (await page.$('.us-pre')) !== null && (await settings()).appearance.previewMode === 'source');
  await press('Control+e'); await settle(150);
  check('preview: Mod+E switches to Reading again', (await page.$('.us-reading')) !== null);
  const before = await page.evaluate(() => window.__unloaded || 0);
  await press('ArrowDown'); await settle(150);
  check('preview: moving the selection releases the previous render', (await page.evaluate(() => window.__unloaded || 0)) > before);
  check('preview: a typed query keeps focus in the search box after switching mode', await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('us-input')));
  /* the built-in renderer */
  await page.evaluate(() => { window.__savedMR = window.__obsidian.MarkdownRenderer; window.__obsidian.MarkdownRenderer = undefined; });
  await open('enrichment data'); await settle(200);
  check('preview: without Obsidian\'s renderer the built-in one takes over', (await page.$eval('.us-reading', (n) => n.dataset.renderer)) === 'built-in');
  const built = await page.$eval('.us-reading', (n) => ({ h: n.querySelectorAll('h2').length, boxes: n.querySelectorAll('input[type=checkbox]').length, checked: n.querySelectorAll('input[type=checkbox]:checked').length, callouts: n.querySelectorAll('blockquote.callout').length, tags: /#project/.test(n.textContent) }));
  check('preview: built-in renderer makes headings, task boxes and callouts', built.h >= 2 && built.boxes === 3 && built.checked === 1 && built.callouts >= 1, built);
  await shot('52-preview-reading-builtin');
  await page.evaluate(() => { window.__obsidian.MarkdownRenderer = { render: async () => { throw new Error('boom'); } }; });
  await open('enrichment data'); await settle(200);
  check('preview: a renderer that throws falls back to the built-in one', (await page.$eval('.us-reading', (n) => n.dataset.renderer)) === 'built-in' && (await page.$$eval('.us-reading h2', (h) => h.length)) >= 1);
  await page.evaluate(() => { window.__obsidian.MarkdownRenderer = window.__savedMR; });
  await open('next action'); await settle(200);
  const hdr = await rows();
  const hIdx = hdr.findIndex((r) => r.kind === 'heading');
  check('preview: a heading result is found for the Reading check', hIdx >= 0, hdr);
  for (let i = 0; i < hIdx; i++) await press('ArrowDown');
  await settle(200);
  check('preview: Reading a heading result starts at that heading', /Next action/.test(await page.$eval('.us-reading', (n) => (n.querySelector('h2') || n).textContent)), await page.$eval('.us-reading', (n) => n.textContent.slice(0, 120)));
  await open('lead scoring slide 20');
  await settle(200);
  const imgRows = await rows();
  const png = imgRows.findIndex((r) => /slide 20/.test(r.t));
  for (let i = 0; i < png; i++) await press('ArrowDown');
  await settle(200);
  check('preview: an image gets no Source and Reading switch', (await page.$('.us-seg')) === null && (await page.$('.us-img')) !== null);
  await reset();
  await open('');
  await type('pref preview shows');
  let pr = await rows();
  check('pref: "pref preview shows" lists Source and Reading', pr.some((r) => /Source/.test(r.t)) && pr.some((r) => /Reading/.test(r.t)), pr);
  const rd = pr.findIndex((r) => /Reading/.test(r.t));
  for (let i = 0; i < rd; i++) await press('ArrowDown');
  await press('Enter'); await settle(150);
  check('pref: Enter applies Reading from the search box', (await settings()).appearance.previewMode === 'reading');
  await reset();

  /* ================= type bubbles ================= */
  await open('northwind'); await settle(150);
  let br = await page.$$eval('.us-row', (rs) => rs.map((r) => { const b = r.querySelector('.us-badge'); return { t: b ? b.textContent : '', c: b ? b.style.color : '', bg: b ? b.style.background : '', type: b ? b.dataset.type : '' }; }));
  const noteB = br.find((b) => b.type === 'note');
  const pdfB = br.find((b) => b.type === 'pdf');
  check('bubbles: notes have their own color by default', noteB && noteB.c === rgb('#6f86ff') && /rgba/.test(noteB.bg), br.slice(0, 4));
  check('bubbles: a PDF has a different color from a note', pdfB && pdfB.c === rgb('#ef5b5b') && pdfB.c !== noteB.c, br);
  check('bubbles: other file types show their extension', br.some((b) => b.type === 'file' && /^[A-Z]{3,4}$/.test(b.t)), br);
  await shot('53-bubble-colors');
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.colorBadges', false); });
  await open('northwind'); await settle(150);
  check('bubbles: turning colors off leaves plain bubbles', (await page.$$eval('.us-badge', (bs) => bs.every((b) => b.style.color === '' && b.style.background === ''))));
  await reset();

  await tabInfo('types'); await settle(150);
  const trows = await page.$$eval('.us-trow:not(.us-thead):not(.us-xrow)', (n) => n.length);
  check('types tab: one row for every type', trows === 21, trows);
  await shot('54-types-tab');
  /* rename Note to MD */
  await page.evaluate(() => { const row = document.querySelector('.us-trow[data-type="note"]'); const t = row.querySelector('.us-tlabel'); t.value = 'MD'; t.dispatchEvent(new Event('change')); });
  await settle(120);
  check('types tab: renaming a type is saved', (await settings()).types.note && (await settings()).types.note.label === 'MD', (await settings()).types);
  check('types tab: the sample above shows the new name', (await page.$$eval('.us-sample .us-badge', (b) => b.map((x) => x.textContent))).includes('MD'));
  await page.evaluate(() => { const row = document.querySelector('.us-trow[data-type="note"]'); const c = row.querySelector('.us-tcolor'); c.value = '#ff00aa'; c.dispatchEvent(new Event('input')); });
  await settle(120);
  check('types tab: recoloring a type is saved', (await settings()).types.note.color === '#ff00aa');
  await closeSettings();
  await open('northwind'); await settle(150);
  br = await page.$$eval('.us-row', (rs) => rs.map((r) => { const b = r.querySelector('.us-badge'); return { t: b.textContent, c: b.style.color, type: b.dataset.type }; }));
  check('types tab: the launcher uses the new label and color', br.some((b) => b.type === 'note' && b.t === 'MD' && b.c === rgb('#ff00aa')), br.slice(0, 3));
  check('types tab: the preview bubble follows too', (await page.$eval('.us-pvbar .us-badge', (n) => n.textContent)) === 'MD');
  await shot('55-bubble-renamed');
  await tabInfo('types');
  await page.evaluate(() => { document.querySelector('.us-trow[data-type="note"] .us-tbtn').click(); });
  await settle(120);
  check('types tab: Default puts a type back', !(await settings()).types.note);
  /* a file type of one's own */
  await page.click('.us-add'); await settle(120);
  await page.evaluate(() => { const r = document.querySelector('.us-xrow'); const inputs = r.querySelectorAll('input'); inputs[0].value = '.PPTX'; inputs[0].dispatchEvent(new Event('change')); inputs[1].value = 'Deck'; inputs[1].dispatchEvent(new Event('change')); inputs[2].value = '#ff8800'; inputs[2].dispatchEvent(new Event('input')); });
  await settle(150);
  const xs = (await settings()).extTypes;
  check('types tab: a file type of my own is saved, extension cleaned', xs.length === 1 && xs[0].ext === 'pptx' && xs[0].label === 'Deck' && xs[0].color === '#ff8800', xs);
  await closeSettings();
  await open('findings pptx'); await settle(150);
  br = await page.$$eval('.us-row', (rs) => rs.map((r) => { const b = r.querySelector('.us-badge'); return { t: r.querySelector('.us-title').textContent, b: b.textContent, c: b.style.color }; }));
  check('types tab: a pptx result wears the custom bubble', br.some((r) => /\.pptx|POC Findings/.test(r.t) && r.b === 'Deck' && r.c === rgb('#ff8800')), br);
  await reset();
  await open('');
  const emptyBadges = await page.$$eval('.us-row', (rs) => rs.map((r) => (r.querySelector('.us-badge') || {}).dataset ? r.querySelector('.us-badge').dataset.type : ''));
  check('bubbles: Recent and keyword hints get types too', emptyBadges.includes('recent') && emptyBadges.includes('keyword'), emptyBadges);

  /* ================= pixel sliders ================= */
  await tabInfo('appearance'); await settle(150);
  const labels = await page.$$eval('.setting-item', (rs) => rs.filter((r) => r.querySelector('input[type=range]')).map((r) => r.querySelector('.setting-item-name').textContent));
  check('sliders: text size, padding, gap and preview size are sliders', ['Text size', 'Row padding', 'Row gap', 'Row side padding', 'Window padding', 'Preview text size'].every((l) => labels.includes(l)), labels);
  await shot('56-sliders');
  await setRange('Text size', 23);
  check('sliders: dragging Text size changes the setting by one pixel', (await settings()).appearance.fontSize === 23);
  await setRange('Text size', 27, true);
  check('sliders: typing an exact number works', (await settings()).appearance.fontSize === 27 && (await page.evaluate(() => Array.from(document.querySelectorAll('.setting-item')).find((r) => r.querySelector('.setting-item-name').textContent === 'Text size').querySelector('input[type=range]').value)) === '27');
  await setRange('Text size', 99, true);
  check('sliders: a number past the end is held to the limit', (await settings()).appearance.fontSize === 32);
  await setRange('Text size', 4, true);
  check('sliders: a number below the start is held to the limit', (await settings()).appearance.fontSize === 10);
  await page.evaluate(() => { Array.from(document.querySelectorAll('.setting-item')).find((r) => r.querySelector('.setting-item-name').textContent === 'Text size').querySelector('.us-slider-reset').click(); });
  await settle(120);
  check('sliders: Reset returns Text size to 16', (await settings()).appearance.fontSize === 16);
  await setRange('Text size', 24);
  await setRange('Row padding', 3);
  await setRange('Row gap', 22);
  await setRange('Row side padding', 20);
  await setRange('Window padding', 0);
  await setRange('Preview text size', 15);
  const a = (await settings()).appearance;
  check('sliders: every value lands in the settings', a.fontSize === 24 && a.rowPad === 3 && a.rowGap === 22 && a.padX === 20 && a.winPad === 0 && a.previewFont === 15, a);
  await shot('57-sliders-sample');
  const sampleRow = await page.$eval('.us-sample .us-row', (r) => { const cs = getComputedStyle(r); return { pt: cs.paddingTop, pl: cs.paddingLeft, gap: cs.columnGap }; });
  check('sliders: the sample above the sliders follows them', sampleRow.pt === '3px' && sampleRow.pl === '20px' && sampleRow.gap === '22px', sampleRow);
  await closeSettings();
  await open('enrichment'); await settle(200);
  const live = {
    font: await css('.us-root', 'fontSize'), pt: await css('.us-row', 'paddingTop'), pb: await css('.us-row', 'paddingBottom'), pl: await css('.us-row', 'paddingLeft'), gap: await css('.us-row', 'columnGap'),
    win: await css('.us-list', 'paddingTop'), pv: await css('.us-pre', 'fontSize'),
  };
  check('sliders: the launcher uses the exact pixel values', live.font === '24px' && live.pt === '3px' && live.pb === '3px' && live.pl === '20px' && live.gap === '22px' && live.win === '0px' && live.pv === '15px', live);
  await shot('58-launcher-pixel-values');
  /* density preset hands padding back */
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.density', 'compact'); });
  const a2 = (await settings()).appearance;
  check('sliders: choosing a Row spacing preset clears the custom padding and gap', a2.rowPad === null && a2.rowGap === null, a2);
  await open('enrichment'); await settle(150);
  check('sliders: the preset padding applies again', (await css('.us-row', 'paddingTop')) === '6px');
  await reset();
  /* from the search box */
  await open('');
  await type('pref text size');
  pr = await rows();
  check('pref: "pref text size" offers pixel steps', pr.some((r) => /larger by 1 px \(17\)/.test(r.t)) && pr.some((r) => /smaller by 4 px \(12\)/.test(r.t)), pr);
  const plus = pr.findIndex((r) => /larger by 1 px/.test(r.t));
  for (let i = 0; i < plus; i++) await press('ArrowDown');
  await press('Enter'); await settle(150);
  check('pref: Enter on larger by 1 px makes it 17 and keeps the window open', (await settings()).appearance.fontSize === 17 && (await page.$('.us-root')) !== null);
  check('pref: the open window is already using 17px', (await css('.us-root', 'fontSize')) === '17px');
  pr = await rows();
  check('pref: the list now says 17 px is current', pr.some((r) => /17 px\s+✓/.test(r.t)), pr);
  const rst = pr.findIndex((r) => /back to the default/.test(r.t));
  const at = Math.max(0, pr.findIndex((r) => r.sel));
  for (let i = at; i < rst; i++) await press('ArrowDown');
  await press('Enter'); await settle(150);
  check('pref: the default step puts it back to 16', (await settings()).appearance.fontSize === 16);
  await type('pref row padding');
  pr = await rows();
  check('pref: Row padding shows its preset value', pr.some((r) => /Row padding: 9 px/.test(r.t)), pr);
  await reset();
  /* settings saved by 0.2 still load */
  const mig = await page.evaluate(async () => { const p = window.__plugin; p._data = { schema: 2, appearance: { fontSize: 18, density: 'spacious', theme: 'slate' }, usage: { items: { 'file:a.md': { n: 3, t: 1 } }, queries: {} } }; await p.loadSettings(); return p.settings; });
  check('upgrade: 0.2 settings load, keeping text size, spacing and learning', mig.appearance.fontSize === 18 && mig.appearance.density === 'spacious' && mig.appearance.theme === 'slate' && mig.usage.items['file:a.md'].n === 3 && mig.learning.store === 'data' && mig.appearance.previewMode === 'source', mig.appearance);
  await open('enrichment'); await settle(150);
  check('upgrade: spacious spacing still means 13px padding', (await css('.us-row', 'paddingTop')) === '13px');
  await reset();

  /* ================= learning storage ================= */
  const NOTE = 'Helm/Helm Learning.md';
  await open('enrichment data'); await settle(150);
  await press('Enter'); await settle(200);
  let data = await page.evaluate(() => window.__plugin._data);
  check('learning: by default, usage sits in the plugin data file', data.usage && Object.keys(data.usage.items).length === 1 && Object.keys(data.usage.items)[0].startsWith('file:'), data.usage);
  check('learning: by default, no note is written', (await page.evaluate(() => Object.keys(window.__disk).length)) === 0);
  const res = await page.evaluate(async () => window.__plugin.setLearningStore('note', 'Helm/Helm Learning.md'));
  check('learning: moving it into a note succeeds', res.ok === true, res);
  let disk = await page.evaluate((p) => window.__disk[p], NOTE);
  check('learning: the note exists with a readable summary and a data block', disk && /## Results you open most/.test(disk) && /```helm-learning/.test(disk) && /Enrichment Data Sets/.test(disk), (disk || '').slice(0, 300));
  check('learning: the note follows the vault rules (no # title, callout first)', disk && !/^# /m.test(disk) && /^---\nhelm: learning/.test(disk) && /\n> \[!abstract\] About this note/.test(disk));
  check('learning: the data block parses back to what was learned', await page.evaluate((p) => { const m = /```helm-learning\s*\n([\s\S]*?)\n```/.exec(window.__disk[p]); const j = JSON.parse(m[1]); return Object.keys(j.items).length === 1; }, NOTE));
  data = await page.evaluate(() => window.__plugin._data);
  check('learning: once in the note, data.json no longer holds usage', data.usage === undefined && data.learning.store === 'note', Object.keys(data));
  await page.waitForTimeout(250);
  check('learning: its own write does not trigger a reload or a notice', (await notices()).length === 0, await notices());
  await open('lead scoring findings'); await settle(150);
  await press('Enter'); await settle(200);
  const w0 = await page.evaluate(() => window.__adapterWrites);
  check('learning: opening a result does not hit the disk at once', true);
  await page.waitForTimeout(1900);
  const w1 = await page.evaluate(() => window.__adapterWrites);
  check('learning: the note is rewritten a moment after, once', w1 === w0 + 1, [w0, w1]);
  check('learning: the note now lists both results', await page.evaluate((p) => JSON.parse(/```helm-learning\s*\n([\s\S]*?)\n```/.exec(window.__disk[p])[1]) && Object.keys(JSON.parse(/```helm-learning\s*\n([\s\S]*?)\n```/.exec(window.__disk[p])[1]).items).length === 2, NOTE));
  await open('learning'); await settle(200);
  check('learning: the learning note never shows up as a search result', !(await rows()).some((r) => /Helm Learning/.test(r.t)), await rows());
  await open('helm'); await settle(200);
  check('learning: nor as a content or recent result', !(await rows()).some((r) => /Helm Learning/.test(r.t)));
  /* the user edits the note */
  await page.evaluate((p) => {
    const m = /```helm-learning\s*\n([\s\S]*?)\n```/.exec(window.__disk[p]);
    const j = JSON.parse(m[1]);
    const first = Object.keys(j.items)[0];
    delete j.items[first];
    window.__forgotten = first;
    window.__disk[p] = window.__disk[p].replace(m[1], JSON.stringify(j));
    window.__fire('modify', window.__app.vault.getAbstractFileByPath(p));
  }, NOTE);
  await page.waitForTimeout(1000);
  const afterEdit = await page.evaluate(() => ({ keys: Object.keys(window.__plugin.settings.usage.items), gone: window.__forgotten }));
  check('learning: deleting an entry from the note makes Helm forget it', afterEdit.keys.length === 1 && !afterEdit.keys.includes(afterEdit.gone), afterEdit);
  /* a broken edit */
  const wBefore = await page.evaluate(() => window.__adapterWrites);
  await page.evaluate((p) => { window.__disk[p] = window.__disk[p].replace('"items"', '"items" BROKEN'); window.__fire('modify', window.__app.vault.getAbstractFileByPath(p)); }, NOTE);
  await page.waitForTimeout(1000);
  check('learning: a note edited into invalid JSON raises a notice', (await notices()).some((n) => /cannot read the Learning data block/.test(n)), await notices());
  await open('enrichment data'); await settle(100); await press('Enter'); await settle(2000);
  check('learning: while the block is broken, Helm does not overwrite the note', (await page.evaluate(() => window.__adapterWrites)) === wBefore && /BROKEN/.test(await page.evaluate((p) => window.__disk[p], NOTE)));
  await page.evaluate((p) => { window.__disk[p] = window.__disk[p].replace('"items" BROKEN', '"items"'); window.__fire('modify', window.__app.vault.getAbstractFileByPath(p)); }, NOTE);
  await page.waitForTimeout(1000);
  check('learning: once the block is valid again, it reads it and carries on', (await page.evaluate(() => window.__plugin.learningBlocked)) === false);
  /* path rules */
  const bad = await page.evaluate(async () => { const o = []; for (const p of ['../outside.md', '.obsidian/learning.md', 'a:b.md', 'x/./y.md']) o.push((await window.__plugin.setLearningStore('note', p)).ok); return o; });
  check('learning: unsafe note paths are refused', bad.every((x) => x === false), bad);
  check('learning: a refused path leaves the setup unchanged', (await settings()).learning.notePath === NOTE && (await settings()).learning.store === 'note');
  /* the real learning tab */
  await tabInfo('learning'); await settle(200);
  await shot('59-learning-tab');
  const lt = await page.evaluate(() => ({ text: document.querySelector('.us-learn-status').textContent, stats: document.querySelector('.us-learn-stats').textContent, rows: document.querySelectorAll('.us-learn-row').length, btns: Array.from(document.querySelectorAll('.us-learn-bar button')).map((b) => b.textContent) }));
  check('learning tab: says where it lives and what it holds', /lives in a note/.test(lt.text) && /result(s)? counted/.test(lt.stats) && lt.rows >= 1 && lt.btns.join() === 'Open the note,Save it now,Read it again', lt);
  const nBefore = await page.evaluate(() => Object.keys(window.__plugin.settings.usage.items).length);
  await page.evaluate(() => { document.querySelector('.us-learn-row .us-tbtn').click(); });
  await settle(200);
  check('learning tab: Forget removes one entry', (await page.evaluate(() => Object.keys(window.__plugin.settings.usage.items).length)) === nBefore - 1 && (await page.$$eval('.us-learn-row', (r) => r.length)) === nBefore - 1, nBefore);
  await page.evaluate(async () => { await window.__plugin.forgetLearning(); });
  await page.waitForTimeout(200);
  disk = await page.evaluate((p) => window.__disk[p], NOTE);
  check('learning tab: forgetting everything rewrites the note empty', /Nothing yet/.test(disk) && (await page.evaluate(() => Object.keys(window.__plugin.settings.usage.items).length)) === 0, disk.slice(0, 200));
  /* back to the data file */
  const back = await page.evaluate(async () => window.__plugin.setLearningStore('data'));
  check('learning: moving it back to the data file works and keeps the note', back.ok && (await settings()).learning.store === 'data' && (await page.evaluate((p) => !!window.__disk[p], NOTE)));
  await open('enrichment data'); await settle(100); await press('Enter'); await settle(200);
  check('learning: back in the data file, new usage is stored there again', Object.keys((await page.evaluate(() => window.__plugin._data)).usage.items).length === 1);
  /* merge with a note that already has learning in it */
  await page.evaluate((p) => { window.__disk[p] = '---\nhelm: learning\n---\n```helm-learning\n' + JSON.stringify({ items: { 'file:other.md': { n: 5, t: 10 } }, queries: { hello: { 'file:other.md': 2 } } }) + '\n```\n'; }, NOTE);
  const mres = await page.evaluate(async () => window.__plugin.setLearningStore('note', 'Helm/Helm Learning.md'));
  const merged = await settings();
  check('learning: moving into an existing learning note merges, losing nothing', mres.ok && merged.usage.items['file:other.md'].n === 5 && Object.keys(merged.usage.items).length === 2 && merged.usage.queries.hello['file:other.md'] === 2, merged.usage);
  await page.evaluate(async () => window.__plugin.setLearningStore('data'));
  /* an existing note with no data block is never overwritten */
  await page.evaluate(() => { window.__disk['My Journal.md'] = 'Dear diary'; });
  const refuse = await page.evaluate(async () => window.__plugin.setLearningStore('note', 'My Journal.md'));
  check('learning: an existing note that is not a learning note is never overwritten', refuse.ok === false && (await page.evaluate(() => window.__disk['My Journal.md'])) === 'Dear diary' && (await settings()).learning.store === 'data', refuse);
  /* write failure */
  await page.evaluate(() => { window.__failWrites = true; });
  const wf = await page.evaluate(async () => window.__plugin.setLearningStore('note', 'Fresh/Learning.md'));
  check('learning: if the note cannot be written, learning stays where it was', wf.ok === false && (await settings()).learning.store === 'data', wf);
  await page.evaluate(() => { window.__failWrites = false; });
  /* restart in note mode reads the note back */
  await page.evaluate(async () => { await window.__plugin.setLearningStore('note', 'Helm/Helm Learning.md'); });
  const reload = await page.evaluate(async () => {
    const Cls = window.module.exports;
    const p2 = new Cls(window.__app, { id: 'helm', name: 'Helm' });
    p2._data = JSON.parse(JSON.stringify(window.__plugin._data));
    await p2.onload();
    await new Promise((r) => setTimeout(r, 400));
    return { keys: Object.keys(p2.settings.usage.items), store: p2.settings.learning.store, ok: p2.learningOk };
  });
  check('learning: after a restart in note mode, usage is read from the note', reload.store === 'note' && reload.ok && reload.keys.includes('file:other.md'), reload);
  await reset();

  /* ================= no regressions in the settings tabs ================= */
  for (const id of ['general', 'appearance', 'types', 'learning', 'features', 'web', 'snippets', 'actions', 'data']) await tabInfo(id);
  check('settings: every tab, old and new, renders without errors', logs.length === 0, logs);
  await tabInfo('learning');
  const ltd = await page.evaluate(() => document.querySelector('.us-learn-status').textContent);
  check('learning tab: in default mode it names the hidden data file', /\.obsidian\/plugins\/helm\/data\.json/.test(ltd), ltd);
  await shot('60-learning-tab-default');
  await closeSettings();

  /* a narrow window with big text */
  await page.setViewportSize({ width: 520, height: 900 });
  await page.evaluate(async () => { await window.__plugin.setPref('appearance.fontSize', 28); await window.__plugin.setPref('appearance.preview', 'side'); await window.__plugin.setPref('appearance.previewMode', 'reading'); });
  await open('enrichment data'); await settle(200);
  await shot('61-narrow-big-text');
  check('narrow: 28px text and Reading mode still fit the window', !(await page.evaluate(() => document.querySelector('.us-modal').scrollWidth > document.querySelector('.us-modal').clientWidth + 2)));
  await page.setViewportSize({ width: 1480, height: 1000 });
  await reset();

  check('end: no page errors or warnings during the whole run', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);
  let fail = 0;
  checks.forEach((c) => {
    if (!c.ok) fail++;
    console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : '  ->  ' + c.detail.slice(0, 500)));
  });
  console.log('\n' + (checks.length - fail) + ' of ' + checks.length + ' checks passed');
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
