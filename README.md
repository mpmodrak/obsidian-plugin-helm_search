# Helm for Obsidian

One omni search box. Notes, headings, tags, tasks, commands, settings pages, folders, a calculator, your own web searches, snippets and actions all answer from the same box, ranked together and learning from what you open.

Version 0.6.0 renames the plugin from Commandry to Helm and changes nothing else. Version 0.5.0 renamed it from Cuebar to Commandry. Version 0.4.0 renamed it from UltraSearch to Cuebar, added a floating launcher button you can drag anywhere in the window (and an optional status bar item), and fixes the spacing of the More actions menu and every other button. Version 0.3.1 spaces out the Backup buttons and keeps the Appearance preview pinned while you scroll. Version 0.3.0 adds a Reading mode for the preview, colored and editable type bubbles, pixel-level sliders for text size and padding, and a choice of where Helm keeps what it learns, including a note in your own vault. Version 0.2.0 replaced the 0.1 look-alike launcher with an omni search plus a customization layer in the spirit of Alfred.

## Screenshots

![One search box with a Reading preview](docs/screenshots/51-preview-reading.png)

![Type bubbles with their own colors](docs/screenshots/53-bubble-colors.png)

![Pixel sliders for size and padding](docs/screenshots/56-sliders.png)

![Choose where learning is stored](docs/screenshots/59-learning-tab.png)

![The More actions menu, with spaced rows](docs/screenshots/70-actions-menu-1200.png)

![The floating button, dragged to a new spot](docs/screenshots/76-float-dragged.png)

## Install

With BRAT: add this repository as a beta plugin. Manually: copy `plugin/main.js`, `manifest.json` and `plugin/styles.css` into `<vault>/.obsidian/plugins/helm/`, reload Obsidian, and turn Helm on under Community plugins. Upgrading from an earlier name (UltraSearch, Cuebar or Commandry): the plugin is now named Helm and its folder is `helm`, so Obsidian treats it as a new plugin. See Moving from Commandry, Cuebar or UltraSearch below to bring your settings and learning across.

Default hotkey: Cmd/Ctrl+Shift+K. Change it in Settings, Hotkeys.

## Use it

- Just type: notes, headings, commands, settings and folders blend into one ranked list, with a preview pane.
- Keywords narrow it: `todo`, `tag`, `h`, `>` commands, `set`, `/` folders, `~` absolute paths, `=` calculator, `?` web searches, `pref` preferences.
- Operators: `in:folder`, `type:pdf`, `#tag`, `mod:7d`, `-word`, "quoted phrase". They show as removable chips.
- Web searches: `g obsidian plugins`, `wiki`, `yt`, `gh`, `map`, plus your own.
- Snippets: `ds` inserts the date, `mtg` a meeting template, and so on. Placeholders: {date} {time} {datetime} {date:FORMAT} {query} {clipboard} {title}.
- Actions: `cap buy oat milk` appends a task to Inbox.md; `n title` makes a note; open a note; run any command.
- Preferences from the box: `pref theme`, `pref width`, Enter applies it live.
- Ctrl/Cmd+K shows more actions for the selected result.
- Preview: switch between Source (raw Markdown) and Reading (rendered) with the buttons above the preview or Ctrl/Cmd+E. The choice is remembered.
- Type bubbles: every result carries a colored bubble (Note, PDF, Heading, Command and so on). Rename or recolor any of them, or add your own for a file extension, under Settings, Helm, Types.
- Sizes to the pixel: Text size, Row padding, Row gap, Row side padding, Window padding and Preview text size are sliders with a number box, under Appearance. From the search box, `pref text size` steps it by 1 or 4 pixels.

## Where the launcher button lives

Settings, Helm, General, Where the launcher button lives. Three places, each on or off: the ribbon icon (on by default), a small icon in the status bar, and a floating round button. Drag the floating button anywhere in the Obsidian window and it stays there, including after a restart and when the window changes size. Click it to open Helm. With it selected, Shift and the arrow keys nudge it 10 pixels. Reset position puts it back in the bottom right corner.

## Moving from Commandry, Cuebar or UltraSearch

Helm is the same plugin under a new name and a new id, so it does not share a folder with Commandry (0.5), Cuebar (0.4) or UltraSearch (0.1 to 0.3.1). To bring your settings across, copy `data.json` from `<vault>/.obsidian/plugins/commandry/` (or `cuebar/`, or `ultrasearch/`) into `<vault>/.obsidian/plugins/helm/`, then reload. Your keywords, themes, types and usage counts come with it. A learning note written by Commandry, Cuebar or UltraSearch is still read, and the next write uses the new `helm-learning` block. If you had chosen a note path under Settings, Learning, that path stays as you set it. Hotkeys you set yourself were stored against the old id, so set them again under Settings, Hotkeys, Helm. Turn the old plugin off and delete its folder when you are done.

## What it learns, and where it keeps it

Each time you open a result Helm adds one to a count for that result and remembers which result you picked for the words you typed. Results you open often or lately, or picked for the same words before, move up. It stores counts and typed searches, never note contents.

By default this sits in `<vault>/.obsidian/plugins/helm/data.json` beside your preferences. Under Settings, Helm, Learning you can move it into a note in your vault instead (default `Helm/Helm Learning.md`): the note shows what it has learned as tables, and a data block you can edit or sync. Editing the note changes what Helm knows. The note is kept out of search results. Helm will not overwrite a note it cannot read.

## Customize

Settings, Helm: turn each feature on or off, rename its keyword, set its ranking, and decide whether it appears in everyday results. Add your own web searches, snippets and actions (each also becomes an Obsidian command, so it can have a hotkey). Remap Enter, Mod+Enter, Shift+Enter and Alt+Enter. Six themes, accent colour, width, font size, density and preview. Export, import and reset on the Backup tab.

## Develop

Sources are in `src/` (plain CommonJS, no bundler). `./build.sh` concatenates them into `plugin/main.js`. `harness/run.js` runs 91 checks (0.2), `harness/run03.js` 86 more (0.3), `harness/run031.js` 12 more (0.3.1) and `harness/run04.js` 103 more (0.4.0: the movable button and a sweep of every button) `harness/run05.js` the checks for the 0.5.0 rename and the manifest rules, and `harness/run06.js` the checks for the Helm name against a mocked Obsidian API in headless Chromium and writes screenshots to `harness/shots/`.

`npm test` builds and runs all six. They need Playwright and its Chromium (`npm install`, then `npx playwright install chromium`).

## License

MIT. See `LICENSE`.
