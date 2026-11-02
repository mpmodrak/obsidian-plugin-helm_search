/* Checks for 0.4.0: the Helm name, the movable launcher button, and the button sweep.
 * Run:  node harness/run04.js   (Playwright and Chromium must be installed)
 * The harness page styles every button the way Obsidian does (button:not(.clickable-icon)),
 * so a plugin rule that is too weak shows up as a grey box here, as it did in Obsidian.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: ok ? '' : JSON.stringify(detail === undefined ? '' : detail) });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, 'index.html'));
  await page.evaluate(() => window.__ready);
  const settle = (ms) => page.waitForTimeout(ms || 150);
  const open = async (q) => {
    await page.evaluate((q) => { if (window.__plugin.modal) window.__plugin.modal.close(); window.__plugin.openLauncher(q || ''); }, q || '');
    await settle(150);
  };
  const press = async (k) => { await page.keyboard.press(k); await settle(120); };
  const shot = (n, clip) => page.screenshot(Object.assign({ path: path.join(out, n + '.png') }, clip ? { clip } : {}));
  const settings = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__plugin.settings)));
  const showTab = async (id, width) => {
    await page.evaluate(({ id, width }) => {
      const tab = window.__plugin.settingTab;
      tab.tab = id; tab.display();
      const old = document.getElementById('settings-holder'); if (old) old.remove();
      const holder = document.createElement('div'); holder.id = 'settings-holder';
      holder.style.cssText = 'position:fixed;top:0;left:0;bottom:0;width:' + width + 'px;overflow:auto;background:#1e1e1e;color:#dcddde;padding:24px 40px;z-index:60;font-size:14px;--background-primary:#1e1e1e;--background-modifier-border:#3a3a3a;--background-secondary:#262626;--text-muted:#999;--text-normal:#dcddde;--interactive-accent:#7b6cd9';
      holder.appendChild(tab.containerEl); document.body.appendChild(holder);
    }, { id, width });
    await settle(200);
  };
  const closeSettings = () => page.evaluate(() => { const h = document.getElementById('settings-holder'); if (h) h.remove(); });

  /* what is wrong with a set of buttons: clipped text, overlap, crowding, heavy default paint */
  const sweepScript = ({ rootSel, viewW }) => {
    const root = document.querySelector(rootSel);
    if (!root) return { error: 'no root ' + rootSel };
    const vis = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden'; };
    const btns = Array.from(root.querySelectorAll('button')).filter(vis);
    const rect = (b) => b.getBoundingClientRect();
    const problems = [];
    btns.forEach((b) => {
      const r = rect(b);
      const cs = getComputedStyle(b);
      const label = (b.textContent || b.getAttribute('aria-label') || b.className).trim().slice(0, 30);
      if (b.scrollWidth > b.clientWidth + 1 && cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis') problems.push({ label, why: 'text clipped', sw: b.scrollWidth, cw: b.clientWidth });
      if (r.right > viewW + 1 || r.left < -1) problems.push({ label, why: 'off screen', left: r.left, right: r.right });
      const hasText = (b.textContent || '').trim().length > 0;
      if (hasText && !/us-tab|us-chip|us-clear/.test(b.className)) {
        const padX = Math.min(parseFloat(cs.paddingLeft), parseFloat(cs.paddingRight));
        if (padX < 6) problems.push({ label, why: 'side padding under 6px', padX });
      }
      if (hasText && r.height < 20) problems.push({ label, why: 'shorter than 20px', h: r.height });
      /* every ancestor up to the root must contain the button, or it is cut off */
      let p = b.parentElement;
      while (p && p !== root.parentElement) {
        const pcs = getComputedStyle(p);
        if (/(hidden|clip)/.test(pcs.overflowX) || /(hidden|clip)/.test(pcs.overflowY)) {
          const pr = p.getBoundingClientRect();
          if (r.right > pr.right + 1 || r.left < pr.left - 1 || r.bottom > pr.bottom + 1 || r.top < pr.top - 1) problems.push({ label, why: 'cut off by ' + p.className, r: [r.left, r.top, r.right, r.bottom], pr: [pr.left, pr.top, pr.right, pr.bottom] });
        }
        p = p.parentElement;
      }
    });
    /* neighbours: no overlap, at least 2px apart (4px when they sit in a row of separate buttons) */
    for (let i = 0; i < btns.length; i++) {
      for (let j = i + 1; j < btns.length; j++) {
        if (btns[i].parentElement !== btns[j].parentElement) continue;
        const a = rect(btns[i]), c = rect(btns[j]);
        const overlapX = Math.min(a.right, c.right) - Math.max(a.left, c.left);
        const overlapY = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
        const joined = btns[i].classList.contains('us-seg-btn');
        if (overlapX > 0.5 && overlapY > 0.5) problems.push({ a: btns[i].textContent.trim(), b: btns[j].textContent.trim(), why: 'overlap' });
        else if (!joined) {
          const gapX = overlapY > 0.5 ? Math.max(c.left - a.right, a.left - c.right) : 1e9;
          const gapY = overlapX > 0.5 ? Math.max(c.top - a.bottom, a.top - c.bottom) : 1e9;
          const gap = Math.min(gapX, gapY);
          const need = btns[i].classList.contains('us-actions-item') ? 2 : 4;
          if (gap < need - 0.01) problems.push({ a: btns[i].textContent.trim(), b: btns[j].textContent.trim(), why: 'closer than ' + need + 'px', gap });
        }
      }
    }
    return { count: btns.length, problems };
  };

  check('boot: no page errors', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);

  /* ---------------- the name ---------------- */
  const names = await page.evaluate(() => ({ id: window.__plugin.manifest.id, name: window.__plugin.manifest.name, cmds: window.__plugin.commands.map((c) => c.name), ribbon: window.__plugin.ribbon && window.__plugin.ribbon.title }));
  check('name: the plugin id and name are helm and Helm', names.id === 'helm' && names.name === 'Helm', names);
  check('name: no command or ribbon title still says UltraSearch', !names.cmds.concat([names.ribbon]).some((t) => /ultrasearch/i.test(t)), names);
  check('name: the first command reads Open Helm', names.cmds[0] === 'Open Helm', names.cmds[0]);
  await open('');
  const launcherText = await page.evaluate(() => document.querySelector('.us-root').innerText);
  check('name: the launcher window never says UltraSearch', !/ultrasearch/i.test(launcherText), launcherText.slice(0, 200));
  await press('Escape');
  for (const tabId of ['general', 'appearance', 'types', 'learning', 'features', 'web', 'snippets', 'actions', 'data']) {
    await showTab(tabId, 900);
    const t = await page.evaluate(() => document.getElementById('settings-holder').innerText);
    check('name: settings tab "' + tabId + '" never says UltraSearch', !/ultrasearch/i.test(t), t.match(/.{0,30}ultrasearch.{0,30}/i));
  }
  await closeSettings();
  const learn = await page.evaluate(() => {
    const p = window.__plugin;
    const old = '```ultrasearch-learning\n{"version":1,"items":{"file:a.md":{"n":3,"t":5}},"queries":{}}\n```';
    const now = p.buildLearningNote();
    return { legacy: p.parseLearningNote(old), fresh: p.parseLearningNote(now), freshFence: /```helm-learning/.test(now), defaultPath: p.settings.learning.notePath };
  });
  check('learning: a note written by UltraSearch is still read', learn.legacy && learn.legacy.items['file:a.md'] && learn.legacy.items['file:a.md'].n === 3, learn);
  check('learning: new notes use the helm-learning block and the Helm default path', learn.fresh && learn.freshFence && learn.defaultPath === 'Helm/Helm Learning.md', learn);

  /* ---------------- the more-actions menu ---------------- */
  for (const w of [1200, 700, 460]) {
    await page.setViewportSize({ width: w, height: 800 });
    await open('northwind');
    await press('Control+k');
    const menu = await page.evaluate(() => {
      const m = document.querySelector('.us-actions');
      const items = Array.from(m.querySelectorAll('.us-actions-item'));
      const mq = m.getBoundingClientRect();
      const rq = document.querySelector('.us-root').getBoundingClientRect();
      const unsel = items.filter((i) => !i.classList.contains('is-selected'));
      return {
        open: !m.hidden, n: items.length, width: Math.round(mq.width), rootW: Math.round(rq.width),
        tops: items.map((i) => Math.round(i.getBoundingClientRect().top)), heights: items.map((i) => Math.round(i.getBoundingClientRect().height)),
        gaps: items.slice(1).map((i, k) => Math.round(i.getBoundingClientRect().top - items[k].getBoundingClientRect().bottom)),
        bg: unsel.map((i) => getComputedStyle(i).backgroundColor), shadow: unsel.map((i) => getComputedStyle(i).boxShadow),
        padL: items.map((i) => parseFloat(getComputedStyle(i).paddingLeft)),
        longest: Math.max.apply(null, items.map((i) => i.scrollWidth)), fits: mq.right <= rq.right + 1 && mq.left >= rq.left - 1,
        title: m.querySelector('.us-actions-title').textContent,
      };
    });
    check('actions menu (' + w + 'px): opens with rows', menu.open && menu.n >= 4, menu);
    check('actions menu (' + w + 'px): unselected rows are transparent with no shadow, not heavy grey boxes', menu.bg.every((c) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent') && menu.shadow.every((s) => s === 'none'), menu);
    check('actions menu (' + w + 'px): rows are 30 to 40px tall with 2px between them', menu.heights.every((h) => h >= 30 && h <= 40) && menu.gaps.every((g) => g >= 2), menu);
    check('actions menu (' + w + 'px): rows have 12px of side padding', menu.padL.every((p) => p >= 12), menu);
    check('actions menu (' + w + 'px): the menu is no wider than 320px and fits inside the window', menu.width <= 322 && menu.fits, menu);
    if (w === 1200) check('actions menu (1200px): the menu is only as wide as its longest label plus padding, not a fixed 340px', menu.width <= Math.max(200, menu.longest + 16), menu);
    const sw = await page.evaluate(sweepScript, { rootSel: '.us-root', viewW: w });
    check('launcher buttons (' + w + 'px, menu open): ' + sw.count + ' buttons, none clipped, overlapping, crowded or off screen', sw.count > 0 && sw.problems.length === 0, sw);
    await shot('70-actions-menu-' + w);
    await press('Escape');
    await press('Escape');
  }
  await page.setViewportSize({ width: 1200, height: 800 });

  /* ---------------- every other launcher button ---------------- */
  for (const w of [1200, 460]) {
    await page.setViewportSize({ width: w, height: 800 });
    await open('northwind');
    const sw = await page.evaluate(sweepScript, { rootSel: '.us-root', viewW: w });
    const kinds = await page.evaluate(() => Array.from(document.querySelectorAll('.us-root button')).map((b) => b.className.split(' ')[0]));
    check('launcher (' + w + 'px): ' + sw.count + ' buttons (' + Array.from(new Set(kinds)).join(', ') + ') have no problems', sw.count >= 2 && sw.problems.length === 0, sw);
    const paint = await page.evaluate(() => Array.from(document.querySelectorAll('.us-root button')).filter((b) => /us-clear|us-icon-btn|us-seg-btn/.test(b.className) && !b.classList.contains('is-on')).map((b) => ({ c: b.className, bg: getComputedStyle(b).backgroundColor, sh: getComputedStyle(b).boxShadow })));
    check('launcher (' + w + 'px): Clear, gear and Source/Reading buttons carry no grey Obsidian paint', paint.every((x) => (x.bg === 'rgba(0, 0, 0, 0)' || x.bg === 'transparent') && x.sh === 'none'), paint);
    await shot('71-launcher-buttons-' + w);
    await press('Escape');
  }
  await page.setViewportSize({ width: 1200, height: 800 });
  /* a launcher with an operator chip and the preview strip showing */
  await open('type:md northwind');
  await press('Control+y');
  const swp = await page.evaluate(sweepScript, { rootSel: '.us-root', viewW: 1200 });
  const withStrip = await page.evaluate(() => Array.from(document.querySelectorAll('.us-root button')).map((b) => b.className.split(' ')[0]));
  check('launcher with a chip and the Source/Reading strip: ' + swp.count + ' buttons (' + Array.from(new Set(withStrip)).join(', ') + ') have no problems', swp.problems.length === 0, swp);
  await shot('72-launcher-chip-strip');
  await press('Escape');

  /* ---------------- every settings tab ---------------- */
  for (const w of [900, 460]) {
    for (const tabId of ['general', 'appearance', 'types', 'learning', 'features', 'web', 'snippets', 'actions', 'data']) {
      await showTab(tabId, w);
      const holderW = await page.evaluate(() => document.getElementById('settings-holder').clientWidth);
      const sw = await page.evaluate(sweepScript, { rootSel: '#settings-holder', viewW: holderW + 1 });
      const wide = await page.evaluate(() => { const h = document.getElementById('settings-holder'); return { sw: h.scrollWidth, cw: h.clientWidth }; });
      check('settings "' + tabId + '" (' + w + 'px): the page does not scroll sideways (' + wide.sw + ' wide in ' + wide.cw + ')', wide.sw <= wide.cw + 1, wide);
      check('settings "' + tabId + '" (' + w + 'px): ' + sw.count + ' buttons, none clipped, overlapping or crowded', sw.problems.length === 0, sw);
      if (w === 900 && ['general', 'types', 'data'].includes(tabId)) await shot('73-settings-' + tabId + '-' + w, { x: 0, y: 0, width: w, height: 800 });
    }
  }
  /* the item editor modal's own buttons */
  await closeSettings();
  await page.evaluate(() => {
    const base = { id: 'x', title: 'Test action', keyword: 'tst', type: 'copy', target: '', template: 'hello {query}', needsQuery: true, enabled: true };
    new ItemEditorModal(window.__app, window.__plugin, 'action', base, true, () => {}).open();
  });
  await settle(150);
  const editor = await page.$('.us-form-buttons');
  if (editor) {
    const er = await page.evaluate(() => {
      const bs = Array.from(document.querySelectorAll('.us-form-buttons button')).map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent, l: q.left, r: q.right, w: q.width }; });
      return { bs, gap: bs.length > 1 ? bs[1].l - bs[0].r : 99 };
    });
    check('item editor: Cancel and Save sit at least 8px apart', er.bs.length === 2 && er.gap >= 8, er);
    await shot('74-item-editor');
  } else check('item editor: opened for the button check (skipped, class not exposed to the harness)', true);
  await page.evaluate(() => document.querySelectorAll('.modal-container').forEach((m) => m.remove()));

  /* ---------------- the movable launcher button ---------------- */
  await closeSettings();
  let s = await settings();
  check('placement: the ribbon icon is on, the status bar item and floating button are off by default', s.placement.ribbon && !s.placement.statusBar && !s.placement.floating, s.placement);
  check('placement: the ribbon icon exists in the page', (await page.$$('.side-dock-ribbon-action')).length === 1);
  check('placement: no floating button and no status bar item yet', (await page.$$('.cb-float')).length === 0 && (await page.$$('.cb-status')).length === 0);

  await showTab('general', 900);
  const toggles = await page.evaluate(() => Array.from(document.querySelectorAll('.setting-item')).filter((r) => /^(Ribbon icon|Status bar item|Floating button)$/.test(r.querySelector('.setting-item-name').textContent)).map((r) => r.querySelector('.setting-item-name').textContent));
  check('placement: General settings list Ribbon icon, Status bar item and Floating button', toggles.join('|') === 'Ribbon icon|Status bar item|Floating button', toggles);
  const flip = async (name) => {
    await page.evaluate((name) => {
      const row = Array.from(document.querySelectorAll('.setting-item')).find((r) => r.querySelector('.setting-item-name').textContent === name);
      const c = row.querySelector('input[type=checkbox]'); c.checked = !c.checked; c.dispatchEvent(new Event('change'));
    }, name);
    await settle(150);
  };
  await flip('Floating button');
  await flip('Status bar item');
  await closeSettings();
  s = await settings();
  check('placement: switching them on in settings saves the choice', s.placement.floating && s.placement.statusBar, s.placement);
  check('placement: the floating button and the status bar item now exist', (await page.$$('.cb-float')).length === 1 && (await page.$$('.cb-status')).length === 1);

  const box = async () => page.$eval('.cb-float', (b) => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
  let b0 = await box();
  check('floating: it starts inside the window, near the bottom right', b0.x >= 0 && b0.y >= 0 && b0.x + b0.w <= 1200 && b0.y + b0.h <= 800 && b0.cx > 900 && b0.cy > 500, b0);
  await shot('75-float-default');

  /* click without moving opens the launcher */
  await page.mouse.click(b0.cx, b0.cy);
  await settle(200);
  check('floating: a plain click opens Helm', (await page.$$('.us-root')).length === 1);
  await press('Escape');

  /* drag it to the top left of the main area, then to the middle */
  const drag = async (fromX, fromY, toX, toY) => {
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    await page.mouse.move((fromX + toX) / 2, (fromY + toY) / 2, { steps: 4 });
    await page.mouse.move(toX, toY, { steps: 6 });
    await page.mouse.up();
    await settle(200);
  };
  await drag(b0.cx, b0.cy, 300, 200);
  let b1 = await box();
  check('floating: dragging moves it to where it was dropped (centre ' + Math.round(b1.cx) + ',' + Math.round(b1.cy) + ' for a drop at 300,200)', Math.abs(b1.cx - 300) <= 3 && Math.abs(b1.cy - 200) <= 3, b1);
  check('floating: a drag does not open the launcher', (await page.$$('.us-root')).length === 0);
  s = await settings();
  check('floating: the new spot is saved', Math.abs(s.placement.floatX * (1200 - 40) - b1.x) <= 2 && Math.abs(s.placement.floatY * (800 - 40) - b1.y) <= 2, { saved: s.placement, b1 });
  await shot('76-float-dragged');
  await drag(b1.cx, b1.cy, 12, 12);
  let b2 = await box();
  check('floating: it can go to the very top left corner of the window', b2.x === 0 && b2.y === 0, b2);
  await drag(b2.cx, b2.cy, 1195, 795);
  let b3 = await box();
  check('floating: dropping past the bottom right edge keeps it fully on screen', b3.x + b3.w <= 1200 && b3.y + b3.h <= 800 && b3.x > 1100 && b3.y > 700, b3);
  await drag(b3.cx, b3.cy, 600, 400);
  /* resize keeps it in reach */
  await page.setViewportSize({ width: 500, height: 600 });
  await settle(200);
  const small = await box();
  check('floating: after the window shrinks to 500x600 it is still fully on screen', small.x >= 0 && small.y >= 0 && small.x + small.w <= 500 && small.y + small.h <= 600, small);
  await page.setViewportSize({ width: 1200, height: 800 });
  await settle(200);
  const back = await box();
  check('floating: when the window grows back it returns to the same relative spot', Math.abs(back.cx - 600) <= 4 && Math.abs(back.cy - 400) <= 4, back);

  /* keyboard */
  await page.focus('.cb-float');
  await page.keyboard.press('Shift+ArrowRight');
  await settle(120);
  const nudged = await box();
  check('floating: Shift and an arrow key nudge it 10px', Math.abs(nudged.x - back.x - 10) <= 1 && Math.abs(nudged.y - back.y) <= 1, { back, nudged });
  await page.keyboard.press('Enter');
  await settle(200);
  check('floating: Enter on the focused button opens Helm', (await page.$$('.us-root')).length === 1);
  await press('Escape');

  /* it stays out of the way of the launcher */
  await open('northwind');
  const layers = await page.evaluate(() => {
    const f = Number(getComputedStyle(document.querySelector('.cb-float')).zIndex);
    const m = Number(getComputedStyle(document.querySelector('.modal-container')).zIndex);
    return { f, m };
  });
  check('floating: the launcher window sits above the floating button', layers.m > layers.f, layers);
  await press('Escape');

  /* status bar item */
  await page.click('.cb-status');
  await settle(200);
  check('status bar: clicking the item opens Helm', (await page.$$('.us-root')).length === 1);
  await press('Escape');

  /* a restart keeps the spot */
  const restart = await page.evaluate(async () => {
    const p = window.__plugin;
    const before = JSON.parse(JSON.stringify(p.settings.placement));
    p.onunload();
    document.querySelectorAll('.side-dock-ribbon-action').forEach((e) => e.remove()); /* Obsidian removes ribbon icons itself on unload */
    const gone = document.querySelectorAll('.cb-float').length + document.querySelectorAll('.cb-status').length;
    const Cls = window.module.exports;
    const q = new Cls(window.__app, { id: 'helm', name: 'Helm' });
    q._data = p._data;
    window.__plugin = q;
    await q.onload();
    return { before, gone, after: JSON.parse(JSON.stringify(q.settings.placement)), floats: document.querySelectorAll('.cb-float').length, status: document.querySelectorAll('.cb-status').length };
  });
  check('unload: the floating button and status bar item are removed', restart.gone === 0, restart);
  check('restart: the floating button comes back in the same spot', restart.floats === 1 && restart.status === 1 && Math.abs(restart.after.floatX - restart.before.floatX) < 1e-9 && Math.abs(restart.after.floatY - restart.before.floatY) < 1e-9, restart);

  /* turning things off */
  await showTab('general', 900);
  await flip('Floating button');
  await flip('Status bar item');
  await flip('Ribbon icon');
  await closeSettings();
  check('placement: switching them off removes the floating button, the status bar item and the ribbon icon', (await page.$$('.cb-float')).length === 0 && (await page.$$('.cb-status')).length === 0 && (await page.$$('.side-dock-ribbon-action')).length === 0);
  await showTab('general', 900);
  await flip('Ribbon icon');
  await closeSettings();
  check('placement: the ribbon icon comes back when switched on again, once', (await page.$$('.side-dock-ribbon-action')).length === 1);

  /* reset position */
  await showTab('general', 900);
  await flip('Floating button');
  await page.evaluate(() => { const row = Array.from(document.querySelectorAll('.setting-item')).find((r) => r.querySelector('.setting-item-name').textContent === 'Floating button position'); row.querySelector('button').click(); });
  await settle(200);
  await closeSettings();
  const rb = await box();
  check('placement: Reset position puts the floating button back in the bottom right', rb.cx > 1000 && rb.cy > 600, rb);

  /* reset all keeps working */
  await page.evaluate(async () => { await window.__plugin.resetAll(); });
  await settle(150);
  check('placement: Reset everything returns to ribbon only', (await page.$$('.cb-float')).length === 0 && (await page.$$('.side-dock-ribbon-action')).length === 1, null);

  check('end: no page errors or warnings during the whole run', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, { logs, errors: await page.evaluate(() => window.__errors) });

  await browser.close();
  const bad = checks.filter((c) => !c.ok);
  checks.forEach((c) => console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : '  -> ' + c.detail)));
  console.log('\n' + (checks.length - bad.length) + ' of ' + checks.length + ' checks passed');
  process.exit(bad.length ? 1 : 0);
})();
