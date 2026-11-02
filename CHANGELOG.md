# Changelog

## 0.6.0

- Renamed from Commandry to Helm, everywhere: plugin id `helm`, the name in every window and setting, the commands, the default learning note (`Helm/Helm Learning.md`) and the learning block in it (`helm-learning`). A learning note written by Commandry, Cuebar or UltraSearch is still read. Because the id changed, copy `data.json` across to keep your settings (see README, Moving from Commandry, Cuebar or UltraSearch).
- No other behavior changed.

## 0.5.0

- Renamed from Cuebar to Commandry, everywhere: plugin id `commandry`, the name in every window and setting, the commands, the default learning note (`Commandry/Commandry Learning.md`) and the learning block in it (`commandry-learning`). A learning note written by Cuebar or UltraSearch is still read. Because the id changed, copy `data.json` across to keep your settings (see README, Moving from Cuebar or UltraSearch).
- No other behavior changed.

## 0.4.0

- Renamed from UltraSearch to Cuebar, everywhere: plugin id `cuebar`, the name in every window and setting, the commands, the default learning note (`Cuebar/Cuebar Learning.md`) and the learning block in it (`cuebar-learning`). A learning note written by UltraSearch is still read. Because the id changed, copy `data.json` across to keep your settings (see README, Moving from UltraSearch).
- A floating launcher button you can drag anywhere in the Obsidian window, plus an optional status bar item. The ribbon icon can now be switched off. Settings, General, Where the launcher button lives.
- The More actions menu (Cmd/Ctrl+K) is as wide as its words instead of a fixed width, with rows that no longer touch or show as heavy grey boxes.
- A sweep of every button in the launcher and in every Settings tab: stronger styles so Obsidian's own button paint cannot show through, taller Edit, Copy, Up and Delete buttons with space between them, and rows that wrap on a narrow settings pane instead of running off the edge.
- 103 new checks, including a negative control: with the new button styles removed, the menu checks fail the way the screenshots did.

## 0.3.1

- Settings, Backup: Export, Copy to clipboard and Import now have space between them instead of touching.
- Settings, Appearance and Types: the live preview now stays pinned at the top of the settings window while you scroll, so you can watch it change as you move a slider further down the page. On a short window it is capped at 45% of the height and scrolls inside itself.
- Sample data used by the test harness and the built-in preview is now fictional, so screenshots and tests carry no real vault names.
- Added the files needed to publish: LICENSE, root manifest.json, versions.json, package.json, a release workflow (in `docs/`) and PUBLISHING.md.

## 0.3.0

- Preview pane can render a note as Source (raw Markdown) or Reading (rendered), remembered between sessions.
- Colored, renamable type bubbles, including your own for any file extension.
- Pixel sliders with a number box for text size, row padding, row gap, row side padding, window padding and preview text size.
- Choose where UltraSearch keeps what it learns, including a note in your own vault.

## 0.2.0

- One omni search box with an Alfred-style customization layer: your own keywords, web searches, snippets, actions, hotkeys and themes.

## 0.1.0

- First prototype with two look-alike launcher windows.
