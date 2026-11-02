/* Checks for 0.6.0: the rename from Commandry to Helm.
 * Run:  node harness/run06.js   (Playwright and Chromium must be installed)
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const root = path.join(__dirname, '..');
const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: ok ? '' : JSON.stringify(detail === undefined ? '' : detail) });
const OLD = /commandry|cuebar|ultrasearch/i;

(async () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'plugin/manifest.json'), 'utf8'));
  const mRoot = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const vers = JSON.parse(fs.readFileSync(path.join(root, 'versions.json'), 'utf8'));
  check('manifest: id is helm and name is Helm', m.id === 'helm' && m.name === 'Helm', m);
  check('manifest: version is 0.6.0 everywhere', m.version === '0.6.0' && mRoot.version === '0.6.0' && pkg.version === '0.6.0' && vers['0.6.0'] === m.minAppVersion, { m: m.version, root: mRoot.version, pkg: pkg.version, vers });
  check('manifest: the two manifest.json files are identical', JSON.stringify(m) === JSON.stringify(mRoot));
  check('manifest: package name is obsidian-helm', pkg.name === 'obsidian-helm', pkg.name);
  check('manifest: nothing in either manifest or package.json names an old plugin', !OLD.test(JSON.stringify(m) + JSON.stringify(mRoot) + JSON.stringify(pkg)));

  const src = fs.readFileSync(path.join(root, 'plugin/main.js'), 'utf8');
  const stripped = src.replace(/\(\?:helm\|commandry\|cuebar\|ultrasearch\)-learning/g, '').replace(/\/\* legacy:[^*]*\*\//g, '');
  const oldHits = (stripped.match(/commandry|cuebar|ultrasearch/gi) || []);
  check('source: main.js names no old plugin outside the legacy learning-block pattern', oldHits.length === 0, oldHits.slice(0, 5));
  const css = fs.readFileSync(path.join(root, 'plugin/styles.css'), 'utf8');
  check('source: styles.css names no old plugin', !OLD.test(css));
  for (const f of ['README.md', 'PUBLISHING.md', 'docs/release-workflow.yml', 'package.json']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    const hist = /earlier name|Moving from|renam|formerly|legacy|still read|folder with|plugins\/(commandry|cuebar|ultrasearch)|Version 0\./i;
    const hits = t.split('\n').filter((l) => OLD.test(l) && !hist.test(l));
    check('docs: ' + f + ' mentions an old name only as history', hits.length === 0, hits.slice(0, 4));
  }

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
  check('name: every command and the ribbon title are free of old names', !names.cmds.concat([names.ribbon]).some((t) => OLD.test(t)), names);
  check('name: the first command reads Open Helm', names.cmds[0] === 'Open Helm', names.cmds[0]);

  await page.evaluate(() => window.__plugin.openLauncher(''));
  await settle(200);
  const launcherText = await page.evaluate(() => document.querySelector('.us-root').innerText);
  check('name: the launcher window never shows an old name', !OLD.test(launcherText), launcherText.slice(0, 200));
  await page.screenshot({ path: path.join(out, '06-launcher.png') });
  await page.keyboard.press('Escape');
  await settle(150);

  for (const tabId of ['general', 'appearance', 'types', 'learning', 'features', 'web', 'snippets', 'actions', 'data']) {
    const t = await page.evaluate((id) => {
      const tab = window.__plugin.settingTab; tab.tab = id; tab.display();
      return tab.containerEl.innerText;
    }, tabId);
    check('name: settings tab "' + tabId + '" never shows an old name', !OLD.test(t), t.match(/.{0,30}(commandry|cuebar|ultrasearch).{0,30}/i));
  }
  const learn = await page.evaluate(() => {
    const p = window.__plugin;
    const blk = (tag) => '```' + tag + '\n{"version":1,"items":{"file:a.md":{"n":3,"t":5}},"queries":{}}\n```';
    const now = p.buildLearningNote();
    const n3 = (r) => !!(r && r.items && r.items['file:a.md'] && r.items['file:a.md'].n === 3);
    return {
      helm: n3(p.parseLearningNote(blk('helm-learning'))),
      commandry: n3(p.parseLearningNote(blk('commandry-learning'))),
      cuebar: n3(p.parseLearningNote(blk('cuebar-learning'))),
      ultra: n3(p.parseLearningNote(blk('ultrasearch-learning'))),
      freshFence: /```helm-learning/.test(now),
      defaultPath: p.settings.learning.notePath,
    };
  });
  check('learning: notes written under Helm, Commandry, Cuebar and UltraSearch are all read', learn.helm && learn.commandry && learn.cuebar && learn.ultra, learn);
  check('learning: new notes use the helm-learning block and the Helm default path', learn.freshFence && learn.defaultPath === 'Helm/Helm Learning.md', learn);
  check('end: no page errors or warnings during the whole run', logs.length === 0 && (await page.evaluate(() => window.__errors)).length === 0, { logs });
  await browser.close();
  const failed = checks.filter((c) => !c.ok);
  console.log(checks.map((c) => (c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.detail ? '  ' + c.detail : '')).join('\n'));
  console.log('\n' + (checks.length - failed.length) + ' of ' + checks.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();
