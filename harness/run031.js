/* Checks for 0.3.1: Backup buttons no longer touch, and the Appearance preview stays in view while you scroll.
 * Run:  NODE_PATH=$(npm root -g) node harness/run031.js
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
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, 'index.html'));
  await page.evaluate(() => window.__ready);
  const settle = (ms) => page.waitForTimeout(ms || 150);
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

  check('boot: no page errors', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);

  /* ---- Backup buttons ---- */
  for (const w of [1000, 420]) {
    await showTab('data', w);
    const r = await page.$$eval('.us-backup-bar button', (bs) => bs.map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent, l: q.left, r: q.right, top: q.top, bottom: q.bottom }; }));
    check('backup (' + w + 'px): three buttons Export, Copy to clipboard, Import', r.map((x) => x.t).join('|') === 'Export|Copy to clipboard|Import', r);
    let minGap = 1e9;
    for (let i = 1; i < r.length; i++) {
      const sameRow = Math.abs(r[i].top - r[i - 1].top) < 4;
      const gap = sameRow ? r[i].l - r[i - 1].r : Math.max(r[i].top - r[i - 1].bottom, 0);
      minGap = Math.min(minGap, gap);
    }
    check('backup (' + w + 'px): at least 8px between neighbouring buttons (smallest gap ' + Math.round(minGap) + 'px)', minGap >= 8, r);
    await page.screenshot({ path: path.join(out, '60-backup-' + w + '.png'), clip: { x: 0, y: 0, width: w, height: 640 } });
  }

  /* ---- Appearance preview stays in view ---- */
  for (const tabId of ['appearance', 'types']) {
    await showTab(tabId, 760);
    const info = await page.evaluate(() => {
      const h = document.getElementById('settings-holder');
      const s = h.querySelector('.us-sample');
      const before = s.getBoundingClientRect().top - h.getBoundingClientRect().top;
      h.scrollTop = h.scrollHeight;
      return { before, scrolled: h.scrollTop, max: h.scrollHeight - h.clientHeight };
    });
    await settle(120);
    const after = await page.evaluate(() => {
      const h = document.getElementById('settings-holder');
      const s = h.querySelector('.us-sample');
      const q = s.getBoundingClientRect(), hq = h.getBoundingClientRect();
      return { top: q.top - hq.top, bottom: q.bottom - hq.top, holderH: hq.height, rows: s.querySelectorAll('.us-row').length, shown: q.height };
    });
    check(tabId + ': the page really scrolls (' + Math.round(info.scrolled) + 'px)', info.scrolled > 200, info);
    check(tabId + ': after scrolling to the bottom the preview is still pinned at the top of the window, inside its 24px padding (top ' + Math.round(after.top) + 'px)', after.top >= -1 && after.top <= 30 && after.bottom <= after.holderH, after);
    check(tabId + ': the preview still shows its rows', after.rows === 4, after);
    await page.screenshot({ path: path.join(out, '61-sticky-' + tabId + '.png') });
    // a control near the bottom is still reachable and changes the preview
    if (tabId === 'appearance') {
      const reach = await page.evaluate(() => {
        const h = document.getElementById('settings-holder');
        const last = Array.from(h.querySelectorAll('.setting-item')).pop();
        const lq = last.getBoundingClientRect(), sq = h.querySelector('.us-sample').getBoundingClientRect();
        return { lastTop: lq.top, sampleBottom: sq.bottom, lastBottom: lq.bottom, holderBottom: h.getBoundingClientRect().bottom };
      });
      check('appearance: the last setting is not hidden behind the preview', reach.lastTop >= reach.sampleBottom - 1 && reach.lastBottom <= reach.holderBottom + 1, reach);
    }
  }

  await browser.close();
  const bad = checks.filter((c) => !c.ok);
  checks.forEach((c) => console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : '  -> ' + c.detail)));
  console.log('\n' + (checks.length - bad.length) + ' of ' + checks.length + ' checks passed');
  process.exit(bad.length ? 1 : 0);
})();
