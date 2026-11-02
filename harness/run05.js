/* Checks for 0.5.0 (the rename from Cuebar to Commandry, now Helm), and the manifest rules the Obsidian directory states.
 * Run:  node harness/run05.js   (Playwright and Chromium must be installed)
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const root = path.join(__dirname, '..');
const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: ok ? '' : JSON.stringify(detail === undefined ? '' : detail) });
const OLD = /cuebar|ultrasearch/i;

(async () => {
  /* manifest rules, read from the files that ship */
  const m = JSON.parse(fs.readFileSync(path.join(root, 'plugin/manifest.json'), 'utf8'));
  const mRoot = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const vers = JSON.parse(fs.readFileSync(path.join(root, 'versions.json'), 'utf8'));
  check('manifest: id is only lowercase letters and hyphens', /^[a-z-]+$/.test(m.id), m.id);
  check('manifest: id does not end in plugin and has no obsidian in it', !/plugin$/.test(m.id) && !/obsidian/.test(m.id), m.id);
  check('manifest: name is Helm, with no Plugin, Obsidian or Obsi- in it', m.name === 'Helm' && !/plugin|obsidian|obsi-|-sidian/i.test(m.name), m.name);
  check('manifest: name uses only Basic Latin letters', /^[A-Za-z0-9 ()+-]+$/.test(m.name), m.name);
  check('manifest: version is x.y.z', /^\d+\.\d+\.\d+$/.test(m.version), m.version);
  check('manifest: root manifest.json, package.json and versions.json agree on the version', mRoot.version === m.version && pkg.version === m.version && vers[m.version] === m.minAppVersion, { m: m.version, root: mRoot.version, pkg: pkg.version, vers });
  check('manifest: the two manifest.json files are identical', JSON.stringify(m) === JSON.stringify(mRoot));
  check('manifest: author, minAppVersion, description and isDesktopOnly are present', m.author && m.minAppVersion && m.description && typeof m.isDesktopOnly === 'boolean', m);
  check('manifest: nothing in either manifest names an old plugin', !OLD.test(JSON.stringify(m) + JSON.stringify(mRoot)));
  const src = fs.readFileSync(path.join(root, 'plugin/main.js'), 'utf8');
  const stripped = src.replace(/\(\?:helm\|commandry\|cuebar\|ultrasearch\)-learning/g, '').replace(/\/\* legacy:[^*]*\*\//g, '');
  const oldHits = (stripped.match(/cuebar|ultrasearch/gi) || []);
  check('source: main.js names no old plugin outside the legacy learning-block pattern', oldHits.length === 0, oldHits.slice(0, 5));

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const logs = [];
  page.on('console', (mm) => { if (['error', 'warning'].includes(mm.type())) logs.push(mm.type() + ': ' + mm.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, 'index.html'));
  await page.evaluate(() => window.__ready);
  const settle = (ms) => page.waitForTimeout(ms || 150);
  check('boot: no page errors', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, logs);

  const names = await page.evaluate(() => ({ id: window.__plugin.manifest.id, name: window.__plugin.manifest.name, cmds: window.__plugin.commands.map((c) => c.name), ribbon: window.__plugin.ribbon && window.__plugin.ribbon.title }));
  check('name: id and name are helm and Helm', names.id === 'helm' && names.name === 'Helm', names);
  check('name: every command and the ribbon title are free of Cuebar and UltraSearch', !names.cmds.concat([names.ribbon]).some((t) => OLD.test(t)), names);
  check('name: the first command reads Open Helm', names.cmds[0] === 'Open Helm', names.cmds[0]);

  await page.evaluate(() => window.__plugin.openLauncher(''));
  await settle(200);
  const launcherText = await page.evaluate(() => document.querySelector('.us-root').innerText);
  check('name: the launcher window never says Cuebar or UltraSearch', !OLD.test(launcherText), launcherText.slice(0, 200));
  await page.screenshot({ path: path.join(out, '05-launcher.png') });
  await page.keyboard.press('Escape');
  await settle(150);

  for (const tabId of ['general', 'appearance', 'types', 'learning', 'features', 'web', 'snippets', 'actions', 'data']) {
    const t = await page.evaluate((id) => {
      const tab = window.__plugin.settingTab; tab.tab = id; tab.display();
      return tab.containerEl.innerText;
    }, tabId);
    check('name: settings tab "' + tabId + '" never says Cuebar or UltraSearch', !OLD.test(t), t.match(/.{0,30}(cuebar|ultrasearch).{0,30}/i));
    if (tabId === 'general' || tabId === 'learning') {
      await page.evaluate(() => {
        const old = document.getElementById('settings-holder'); if (old) old.remove();
        const tab = window.__plugin.settingTab;
        const holder = document.createElement('div'); holder.id = 'settings-holder';
        holder.style.cssText = 'position:fixed;top:0;left:0;bottom:0;width:900px;overflow:auto;background:#1e1e1e;color:#dcddde;padding:24px 40px;z-index:60;font-size:14px;--background-primary:#1e1e1e;--background-modifier-border:#3a3a3a;--background-secondary:#262626;--text-muted:#999;--text-normal:#dcddde;--interactive-accent:#7b6cd9';
        holder.appendChild(tab.containerEl); document.body.appendChild(holder);
      });
      await settle(200);
      await page.screenshot({ path: path.join(out, '05-settings-' + tabId + '.png') });
      await page.evaluate(() => { const h = document.getElementById('settings-holder'); if (h) h.remove(); });
    }
  }

  const learn = await page.evaluate(() => {
    const p = window.__plugin;
    const blk = (tag) => '```' + tag + '\n{"version":1,"items":{"file:a.md":{"n":3,"t":5}},"queries":{}}\n```';
    const now = p.buildLearningNote();
    return {
      fromCuebar: p.parseLearningNote(blk('cuebar-learning')),
      fromUltra: p.parseLearningNote(blk('ultrasearch-learning')),
      fromNew: p.parseLearningNote(now),
      freshFence: /```helm-learning/.test(now),
      defaultPath: p.settings.learning.notePath,
    };
  });
  check('learning: a note written by Cuebar is still read', learn.fromCuebar && learn.fromCuebar.items['file:a.md'] && learn.fromCuebar.items['file:a.md'].n === 3, learn);
  check('learning: a note written by UltraSearch is still read', learn.fromUltra && learn.fromUltra.items['file:a.md'] && learn.fromUltra.items['file:a.md'].n === 3, learn);
  check('learning: new notes use the helm-learning block and the Helm default path', learn.fromNew && learn.freshFence && learn.defaultPath === 'Helm/Helm Learning.md', learn);

  check('end: no page errors or warnings during the whole run', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, { logs, errors: await page.evaluate(() => window.__errors) });
  await browser.close();
  const bad = checks.filter((c) => !c.ok);
  checks.forEach((c) => console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : '  -> ' + c.detail)));
  console.log('\n' + (checks.length - bad.length) + ' of ' + checks.length + ' checks passed');
  process.exit(bad.length ? 1 : 0);
})();
