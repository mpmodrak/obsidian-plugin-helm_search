'use strict';
/*
 * Helm 0.3 - an omni search launcher for Obsidian with an Alfred style
 * customization layer. Plain CommonJS, no build step for the user: main.js is
 * the concatenation of the files in src/ (see build.sh in the repo).
 *
 * Tested against a mock of the Obsidian API in headless Chromium. See README.md.
 */
const obsidian = require('obsidian');
const { Plugin, PluginSettingTab, Setting, Notice, Modal, Platform, TFile, TFolder } = obsidian;
const MarkdownView = obsidian.MarkdownView;

const SVG_NS = 'http://www.w3.org/2000/svg';
const CONTENT_CAP_CHARS = 20000;
const CONTENT_TOTAL_CAP = 24 * 1024 * 1024;
const RECENT_LIMIT = 8;

/* ====================================================================== */
/* Themes. Each is a set of CSS variables the launcher reads.             */
/* ====================================================================== */

const THEMES = {
  midnight: {
    name: 'Midnight (dark, Alfred-like)',
    vars: { bg: 'rgba(28,28,31,0.97)', fg: '#ececef', muted: '#9b9ba4', border: 'rgba(255,255,255,0.11)', sel: 'rgba(255,255,255,0.10)', selfg: '#ffffff', accent: '#7c8cff', chip: 'rgba(255,255,255,0.08)', hl: 'rgba(124,140,255,0.30)', shadow: '0 28px 80px rgba(0,0,0,0.6)', backdrop: 'rgba(0,0,0,0.42)', input: 'transparent' },
  },
  paper: {
    name: 'Paper (light, Slack-like)',
    vars: { bg: 'rgba(255,255,255,0.99)', fg: '#1d1c1d', muted: '#696969', border: 'rgba(29,28,29,0.13)', sel: 'rgba(18,100,163,0.10)', selfg: '#1d1c1d', accent: '#1264a3', chip: 'rgba(29,28,29,0.06)', hl: 'rgba(249,206,60,0.45)', shadow: '0 18px 60px rgba(0,0,0,0.28)', backdrop: 'rgba(0,0,0,0.30)', input: 'transparent' },
  },
  slate: {
    name: 'Slate (cool dark)',
    vars: { bg: 'rgba(30,38,48,0.97)', fg: '#e6edf3', muted: '#8b98a6', border: 'rgba(160,190,220,0.18)', sel: 'rgba(80,140,220,0.22)', selfg: '#ffffff', accent: '#58a6ff', chip: 'rgba(160,190,220,0.12)', hl: 'rgba(88,166,255,0.32)', shadow: '0 28px 80px rgba(0,0,0,0.55)', backdrop: 'rgba(5,10,20,0.45)', input: 'transparent' },
  },
  sepia: {
    name: 'Sepia (warm light)',
    vars: { bg: 'rgba(250,244,230,0.99)', fg: '#3b2f22', muted: '#85735c', border: 'rgba(80,60,30,0.18)', sel: 'rgba(190,120,40,0.16)', selfg: '#2a2016', accent: '#b4690e', chip: 'rgba(80,60,30,0.08)', hl: 'rgba(230,170,60,0.40)', shadow: '0 18px 60px rgba(60,40,10,0.30)', backdrop: 'rgba(40,25,5,0.30)', input: 'transparent' },
  },
  contrast: {
    name: 'High contrast',
    vars: { bg: '#000000', fg: '#ffffff', muted: '#c8c8c8', border: '#ffffff', sel: '#1a1a1a', selfg: '#ffe600', accent: '#ffe600', chip: '#262626', hl: '#ffe600', shadow: '0 0 0 2px #ffffff', backdrop: 'rgba(0,0,0,0.7)', input: 'transparent' },
  },
  native: {
    name: 'Match my Obsidian theme',
    vars: { bg: 'var(--background-primary)', fg: 'var(--text-normal)', muted: 'var(--text-muted)', border: 'var(--background-modifier-border)', sel: 'var(--background-modifier-hover)', selfg: 'var(--text-normal)', accent: 'var(--interactive-accent)', chip: 'var(--background-secondary)', hl: 'var(--text-highlight-bg)', shadow: '0 24px 70px rgba(0,0,0,0.4)', backdrop: 'rgba(0,0,0,0.35)', input: 'transparent' },
  },
};
const ACCENTS = [
  ['', 'Theme default'],
  ['#7c8cff', 'Indigo'],
  ['#34c38f', 'Green'],
  ['#f5a524', 'Amber'],
  ['#ef5b5b', 'Red'],
  ['#c77dff', 'Violet'],
  ['#2fb8e6', 'Cyan'],
];
const DENSITY = { compact: { rowPad: 6, gap: 8 }, comfortable: { rowPad: 9, gap: 10 }, spacious: { rowPad: 13, gap: 12 } };

/* ====================================================================== */
/* Result types: the little bubble on each result. Every type has a        */
/* default label and color, and the user can rename and recolor any of     */
/* them, or add types of their own for file extensions.                    */
/* ====================================================================== */

const BADGE_TYPES = [
  { key: 'note', label: 'Note', color: '#6f86ff', desc: 'Markdown notes' },
  { key: 'canvas', label: 'Canvas', color: '#b57bff', desc: 'Canvas files' },
  { key: 'image', label: 'Image', color: '#2fbf8a', desc: 'png, jpg, gif, svg and other images' },
  { key: 'pdf', label: 'PDF', color: '#ef5b5b', desc: 'PDF files' },
  { key: 'file', label: '', color: '#8d99a8', desc: 'Any other file. Left blank, the bubble shows its extension, such as PPTX.' },
  { key: 'heading', label: 'Heading', color: '#2fb8e6', desc: 'A heading inside a note' },
  { key: 'tag', label: 'Tag', color: '#ec6fa6', desc: 'Tags' },
  { key: 'task', label: 'Task', color: '#f5a524', desc: 'Open tasks' },
  { key: 'command', label: 'Command', color: '#20b2aa', desc: 'Obsidian commands' },
  { key: 'setting', label: 'Settings', color: '#8d99a8', desc: 'Obsidian settings pages' },
  { key: 'folder', label: 'Folder', color: '#c8a26b', desc: 'Folders' },
  { key: 'calc', label: 'Calculator', color: '#3cc4c4', desc: 'Calculator answers' },
  { key: 'web', label: 'Web', color: '#4ea1ff', desc: 'Your web searches' },
  { key: 'snippet', label: 'Snippet', color: '#a3d65c', desc: 'Your snippets' },
  { key: 'action', label: 'Action', color: '#ff8a5b', desc: 'Your actions' },
  { key: 'pref', label: 'Preference', color: '#a99cff', desc: 'Helm preferences' },
  { key: 'create', label: 'Create', color: '#62d26f', desc: 'Create a note with that name' },
  { key: 'global', label: 'Search', color: '#8d99a8', desc: 'Search the whole vault' },
  { key: 'recent', label: 'Recent', color: '#7f8794', desc: 'Recently opened notes' },
  { key: 'often', label: 'Often', color: '#f2c14e', desc: 'Notes you open most' },
  { key: 'keyword', label: '', color: '', desc: 'Keyword hints. The bubble shows the keyword itself, so only its color can change.' },
];
const BADGE_BY_KEY = {};
BADGE_TYPES.forEach((b) => { BADGE_BY_KEY[b.key] = b; });
const HEX6 = /^#[0-9a-f]{6}$/i;

function typeKeyOf(item) {
  if (item.badge === 'Recent') return 'recent';
  if (item.badge === 'Often') return 'often';
  switch (item.kind) {
    case 'file': {
      const k = fileKind(item.file).key;
      return k === 'md' ? 'note' : k === 'other' ? 'file' : k;
    }
    case 'heading': case 'tag': case 'task': case 'command': case 'folder': case 'calc': case 'web': case 'snippet': case 'action': case 'pref': case 'create': case 'keyword':
      return item.kind;
    case 'setting': return 'setting';
    case 'global': return 'global';
    default: return '';
  }
}
function typeOverride(settings, key) {
  const t = settings.types && settings.types[key];
  return { label: t && typeof t.label === 'string' ? t.label.trim() : '', color: t && typeof t.color === 'string' && HEX6.test(t.color) ? t.color : '' };
}
/* What the bubble on a result says and what color it is. */
function badgeSpec(settings, item) {
  const key = typeKeyOf(item);
  const base = BADGE_BY_KEY[key];
  if (!base) return { key, text: item.badge || '', color: '' };
  const own = typeOverride(settings, key);
  let text = own.label || base.label;
  let color = own.color || base.color;
  if (key === 'file' || key === 'image' || key === 'pdf' || key === 'canvas' || key === 'note') {
    const ext = item.file ? String(item.file.extension || '').toLowerCase() : '';
    const x = (settings.extTypes || []).find((e) => e && String(e.ext || '').replace(/^\./, '').toLowerCase() === ext && ext);
    if (x) {
      if (typeof x.label === 'string' && x.label.trim()) text = x.label.trim();
      if (typeof x.color === 'string' && HEX6.test(x.color)) color = x.color;
    }
  }
  if (!text) text = key === 'keyword' ? item.badge || '' : item.badge || '';
  if (!settings.appearance.colorBadges) color = '';
  return { key, text, color };
}
function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}
function paintBadge(node, spec) {
  node.textContent = spec.text;
  node.dataset.type = spec.key || '';
  if (spec.color) {
    node.classList.add('is-colored');
    node.style.background = hexToRgba(spec.color, 0.2);
    node.style.color = spec.color;
    node.style.boxShadow = 'inset 0 0 0 1px ' + hexToRgba(spec.color, 0.42);
  }
  return node;
}
function badgeNode(settings, item) {
  return paintBadge(el('span', 'us-badge'), badgeSpec(settings, item));
}
const WEIGHTS = [[0.6, 'Low'], [1, 'Normal'], [1.6, 'High'], [3, 'Top']];

/* ====================================================================== */
/* Features. Each is a search source that can be switched on or off, given */
/* its own keyword, weight and a place (or not) in the default results.    */
/* ====================================================================== */

const FEATURES = [
  { id: 'files', name: 'Notes and files', desc: 'Names, paths, aliases and, if enabled, note text.', keyword: 'f', inDefault: true, weight: 1, min: 0 },
  { id: 'headings', name: 'Headings', desc: 'Jump straight to a section inside a note.', keyword: 'h', inDefault: true, weight: 0.8, min: 110 },
  { id: 'tags', name: 'Tags', desc: 'Browse tags, then the notes carrying one.', keyword: 'tag', inDefault: false, weight: 0.9, min: 100 },
  { id: 'tasks', name: 'Open tasks', desc: 'Every unchecked task across the vault.', keyword: 'todo', inDefault: false, weight: 0.8, min: 90 },
  { id: 'commands', name: 'Obsidian commands', desc: 'Run any command from the command palette.', keyword: '>', inDefault: true, weight: 0.7, min: 120 },
  { id: 'settings', name: 'Settings and plugins', desc: 'Open any Obsidian settings page.', keyword: 'set', inDefault: true, weight: 0.6, min: 120 },
  { id: 'folders', name: 'Folders', desc: 'Browse folders with / or ~, or find a folder by name.', keyword: '/', inDefault: true, weight: 0.7, min: 120 },
  { id: 'prefs', name: 'Helm preferences', desc: 'Change how Helm looks and behaves from the search box.', keyword: 'pref', inDefault: true, weight: 0.6, min: 120 },
  { id: 'calc', name: 'Calculator', desc: 'Type an expression, Enter copies the answer.', keyword: '=', inDefault: true, weight: 1, min: 0 },
  { id: 'recent', name: 'Recent and most used', desc: 'What you opened lately and what you open most.', keyword: 'recent', inDefault: true, weight: 1, min: 0 },
  { id: 'web', name: 'Web searches', desc: 'Your own search shortcuts, such as g for Google.', keyword: '?', inDefault: true, weight: 0.8, min: 120 },
  { id: 'snippets', name: 'Snippets', desc: 'Text you insert or copy with a short keyword.', keyword: 'snip', inDefault: true, weight: 1, min: 110 },
  { id: 'actions', name: 'Actions', desc: 'Your own workflows: capture, new note, open a note, run a command.', keyword: 'do', inDefault: true, weight: 1, min: 110 },
];
const FEATURE_BY_ID = {};
FEATURES.forEach((f) => { FEATURE_BY_ID[f.id] = f; });

/* ====================================================================== */
/* Defaults                                                                */
/* ====================================================================== */

const DEFAULTS = {
  schema: 3,
  general: { maxResults: 9, defaultScope: 'all', closeOnRun: true, rememberQuery: false, fallbacks: true },
  search: { fuzzy: true, content: true, attachments: true, learning: true, recency: 1, excludeFolders: [], excludeExt: [] },
  appearance: { theme: 'midnight', accent: '', width: 720, fontSize: 16, density: 'comfortable', rowPad: null, rowGap: null, padX: 12, winPad: 6, radius: 14, top: 12, preview: 'auto', previewMode: 'source', previewFont: 12, colorBadges: true, showPath: true, showSource: true, showHints: true, showIcons: true },
  placement: { ribbon: true, statusBar: false, floating: false, floatX: 0.97, floatY: 0.86 },
  types: {},
  extTypes: [],
  learning: { store: 'data', notePath: 'Helm/Helm Learning.md' },
  keys: { enter: 'open', mod: 'tab', shift: 'split', alt: 'reveal' },
  features: {},
  webSearches: [
    { id: 'ws-google', title: 'Google', keyword: 'g', url: 'https://www.google.com/search?q={query}', enabled: true, fallback: true },
    { id: 'ws-wiki', title: 'Wikipedia', keyword: 'wiki', url: 'https://en.wikipedia.org/w/index.php?search={query}', enabled: true, fallback: false },
    { id: 'ws-yt', title: 'YouTube', keyword: 'yt', url: 'https://www.youtube.com/results?search_query={query}', enabled: true, fallback: false },
    { id: 'ws-gh', title: 'GitHub', keyword: 'gh', url: 'https://github.com/search?q={query}', enabled: true, fallback: false },
    { id: 'ws-maps', title: 'Maps', keyword: 'map', url: 'https://www.google.com/maps/search/{query}', enabled: true, fallback: false },
  ],
  snippets: [
    { id: 'sn-date', title: "Today's date", keyword: 'ds', text: '{date}', mode: 'insert', enabled: true },
    { id: 'sn-stamp', title: 'Date and time stamp', keyword: 'ts', text: '{datetime}', mode: 'insert', enabled: true },
    { id: 'sn-meeting', title: 'Meeting notes block', keyword: 'mtg', text: '## Meeting {date}\n\n**Attendees:** \n\n**Notes:**\n- \n\n**Actions:**\n- [ ] ', mode: 'insert', enabled: true },
    { id: 'sn-task', title: 'Task with today\'s date', keyword: 'tk', text: '- [ ] {query} ({date})', mode: 'insert', enabled: true },
  ],
  actions: [
    { id: 'ac-capture', title: 'Quick capture to Inbox', keyword: 'cap', type: 'append-note', target: 'Inbox.md', template: '- [ ] {query} ({datetime})', needsQuery: true, enabled: true },
    { id: 'ac-newnote', title: 'New note with that title', keyword: 'n', type: 'new-note', target: '{query}.md', template: '---\ncreated: {date}\n---\n', needsQuery: true, enabled: true },
    { id: 'ac-daily', title: "Open today's daily note", keyword: 'daily', type: 'command', target: 'daily-notes', template: '', needsQuery: false, enabled: true },
    { id: 'ac-graph', title: 'Open the graph view', keyword: 'graph', type: 'command', target: 'graph:open', template: '', needsQuery: false, enabled: true },
  ],
  usage: { items: {}, queries: {} },
  recentQueries: [],
  lastQuery: '',
};

const ACTION_TYPES = [
  ['command', 'Run an Obsidian command (target is the command id)'],
  ['open-note', 'Open a note (target is the vault path)'],
  ['open-url', 'Open a URL (target is the URL, {query} is filled in)'],
  ['new-note', 'Create a note (target is the path, template is its content)'],
  ['append-note', 'Append a line to a note (target is the path, template is the line)'],
  ['copy', 'Copy text (template is the text)'],
];
const SNIPPET_MODES = [
  ['insert', 'Insert at the cursor in the open note'],
  ['copy', 'Copy to the clipboard'],
  ['append', 'Append to the end of the open note'],
];
const FILE_ACTIONS = [
  ['open', 'Open'],
  ['tab', 'Open in a new tab'],
  ['split', 'Open to the right'],
  ['window', 'Open in a new window'],
  ['reveal', 'Reveal in the file explorer'],
  ['copy-link', 'Copy a [[wikilink]]'],
  ['copy-path', 'Copy the vault path'],
  ['copy-url', 'Copy an obsidian:// link'],
  ['insert-link', 'Insert a link at the cursor'],
];
const KEY_CHOICES = FILE_ACTIONS;

/* ====================================================================== */
/* Preference schema: one list drives the settings tab AND the in-launcher */
/* "pref" feature, so a change made in either place is the same change.    */
/* ====================================================================== */

function themeOptions() {
  return Object.keys(THEMES).map((k) => [k, THEMES[k].name]);
}
const PREFS = [
  { key: 'appearance.theme', group: 'Appearance', label: 'Theme', type: 'enum', options: themeOptions },
  { key: 'appearance.accent', group: 'Appearance', label: 'Accent color', type: 'enum', options: () => ACCENTS },
  { key: 'appearance.width', group: 'Appearance', label: 'Window width', type: 'enum', options: () => [[560, 'Compact'], [720, 'Standard'], [860, 'Wide'], [1000, 'Extra wide']] },
  { key: 'appearance.fontSize', group: 'Appearance', label: 'Text size', type: 'range', min: 10, max: 32, step: 1, unit: 'px', def: 16, desc: 'Size of the text in the search box and results, in pixels.' },
  { key: 'appearance.density', group: 'Appearance', label: 'Row spacing', type: 'enum', options: () => [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']] },
  { key: 'appearance.rowPad', group: 'Appearance', label: 'Row padding', type: 'range', min: 0, max: 30, step: 1, unit: 'px', def: null, defLabel: 'from Row spacing', desc: 'Space above and below each result, in pixels. Picking a Row spacing preset resets it.' },
  { key: 'appearance.rowGap', group: 'Appearance', label: 'Row gap', type: 'range', min: 0, max: 30, step: 1, unit: 'px', def: null, defLabel: 'from Row spacing', desc: 'Space between the icon, the title and the bubble, in pixels.' },
  { key: 'appearance.padX', group: 'Appearance', label: 'Row side padding', type: 'range', min: 0, max: 40, step: 1, unit: 'px', def: 12, desc: 'Space to the left and right inside each result, in pixels.' },
  { key: 'appearance.winPad', group: 'Appearance', label: 'Window padding', type: 'range', min: 0, max: 40, step: 1, unit: 'px', def: 6, desc: 'Space around the list of results and inside the preview, in pixels.' },
  { key: 'appearance.previewFont', group: 'Appearance', label: 'Preview text size', type: 'range', min: 8, max: 24, step: 1, unit: 'px', def: 12, desc: 'Size of the text in the preview pane, in pixels.' },
  { key: 'appearance.radius', group: 'Appearance', label: 'Corner roundness', type: 'enum', options: () => [[4, 'Sharp'], [10, 'Soft'], [14, 'Round'], [22, 'Very round']] },
  { key: 'appearance.top', group: 'Appearance', label: 'Window position', type: 'enum', options: () => [[6, 'Very high'], [12, 'High'], [22, 'Middle-ish'], [32, 'Low']] },
  { key: 'appearance.preview', group: 'Appearance', label: 'Preview pane', type: 'enum', options: () => [['auto', 'Show when useful'], ['side', 'Always show'], ['off', 'Never show']] },
  { key: 'appearance.previewMode', group: 'Appearance', label: 'Preview shows notes as', type: 'enum', options: () => [['source', 'Source (the raw Markdown)'], ['reading', 'Reading (rendered, like Reading view)']] },
  { key: 'appearance.colorBadges', group: 'Appearance', label: 'Color the type bubbles', type: 'bool' },
  { key: 'appearance.showPath', group: 'Appearance', label: 'Show folder path under titles', type: 'bool' },
  { key: 'appearance.showSource', group: 'Appearance', label: 'Show source label on each result', type: 'bool' },
  { key: 'appearance.showHints', group: 'Appearance', label: 'Show number shortcuts', type: 'bool' },
  { key: 'appearance.showIcons', group: 'Appearance', label: 'Show icons', type: 'bool' },
  { key: 'general.maxResults', group: 'Behavior', label: 'Results shown', type: 'enum', options: () => [[5, '5'], [7, '7'], [9, '9'], [12, '12'], [15, '15']] },
  { key: 'general.defaultScope', group: 'Behavior', label: 'Start in', type: 'enum', options: () => [['all', 'Everything']].concat(FEATURES.filter((f) => ['files', 'headings', 'commands', 'tasks', 'tags', 'folders', 'recent'].includes(f.id)).map((f) => [f.id, f.name])) },
  { key: 'general.closeOnRun', group: 'Behavior', label: 'Close the window after running something', type: 'bool' },
  { key: 'general.rememberQuery', group: 'Behavior', label: 'Remember the last search', type: 'bool' },
  { key: 'general.fallbacks', group: 'Behavior', label: 'Offer create note and web search rows', type: 'bool' },
  { key: 'search.fuzzy', group: 'Search', label: 'Forgiving matching (letters in order)', type: 'bool' },
  { key: 'search.content', group: 'Search', label: 'Search inside note text', type: 'bool' },
  { key: 'search.attachments', group: 'Search', label: 'Include attachments (images, PDFs)', type: 'bool' },
  { key: 'search.learning', group: 'Search', label: 'Learn from what I open', type: 'bool' },
  { key: 'search.recency', group: 'Search', label: 'Favor recently edited notes', type: 'enum', options: () => [[0, 'Not at all'], [1, 'A little'], [2, 'Quite a bit'], [3, 'Strongly']] },
  { key: 'keys.enter', group: 'Keys', label: 'Enter does', type: 'enum', options: () => KEY_CHOICES },
  { key: 'keys.mod', group: 'Keys', label: 'Command+Enter does', type: 'enum', options: () => KEY_CHOICES },
  { key: 'keys.shift', group: 'Keys', label: 'Shift+Enter does', type: 'enum', options: () => KEY_CHOICES },
  { key: 'keys.alt', group: 'Keys', label: 'Option+Enter does', type: 'enum', options: () => KEY_CHOICES },
];
FEATURES.forEach((f) => {
  PREFS.push({ key: 'features.' + f.id + '.enabled', group: 'Features', label: 'Feature: ' + f.name, type: 'bool' });
});

/* ====================================================================== */
/* Small helpers                                                           */
/* ====================================================================== */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}
function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}
function svg(inner, size) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size || 20));
  s.setAttribute('height', String(size || 20));
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  const doc = new DOMParser().parseFromString('<svg xmlns="' + SVG_NS + '">' + inner + '</svg>', 'image/svg+xml');
  Array.from(doc.documentElement.childNodes).forEach((c) => s.appendChild(document.importNode(c, true)));
  return s;
}
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><polyline points="14 3 14 8 19 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><polyline points="21 16 15 10 5 20"/>',
  command: '<polyline points="5 8 10 12 5 16"/><line x1="12" y1="17" x2="19" y2="17"/>',
  hash: '<line x1="5" y1="9" x2="19" y2="9"/><line x1="5" y1="15" x2="19" y2="15"/><line x1="10" y1="4" x2="8" y2="20"/><line x1="16" y1="4" x2="14" y2="20"/>',
  heading: '<path d="M6 4v16"/><path d="M18 4v16"/><path d="M6 12h12"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="3"/><polyline points="8 12 11 15 16 9"/>',
  globe: '<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/>',
  bolt: '<polygon points="13 2 4 14 11 14 10 22 20 9 13 9 13 2"/>',
  text: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="14" y2="18"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="13" x2="9" y2="13"/><line x1="12" y1="13" x2="13" y2="13"/><line x1="16" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="9" y2="17"/><line x1="12" y1="17" x2="16" y2="17"/>',
  sliders: '<line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2" fill="currentColor"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  key: '<circle cx="8" cy="15" r="4"/><line x1="11" y1="12" x2="20" y2="4"/><line x1="17" y1="7" x2="19" y2="9"/>',
  enter: '<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
};
function icon(name, size) {
  return svg(ICONS[name] || '', size);
}

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'];
function fileKind(file) {
  const ext = (file.extension || '').toLowerCase();
  if (ext === 'md') return { key: 'md', label: 'MD', icon: 'doc' };
  if (ext === 'canvas') return { key: 'canvas', label: 'CV', icon: 'doc' };
  if (ext === 'pdf') return { key: 'pdf', label: 'PDF', icon: 'doc' };
  if (IMAGE_EXT.includes(ext)) return { key: 'image', label: ext.toUpperCase(), icon: 'image' };
  return { key: 'other', label: (ext || 'FILE').toUpperCase().slice(0, 4), icon: 'doc' };
}
function isSubsequence(needle, hay) {
  if (needle.length < 3 || needle.length > 10) return false;
  let i = 0;
  let first = -1;
  let last = -1;
  for (let j = 0; j < hay.length && i < needle.length; j++) {
    if (hay[j] === needle[i]) {
      if (first < 0) first = j;
      last = j;
      i++;
    }
  }
  return i === needle.length && last - first + 1 <= needle.length * 2;
}
function formatBytes(n) {
  if (n < 1024) return n + ' bytes';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}
function formatDate(ms) {
  try {
    return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch (e) {
    return String(ms);
  }
}
function isMac() {
  return !!(Platform && Platform.isMacOS);
}
function modLabel() {
  return isMac() ? '⌘' : 'Ctrl+';
}
function altLabel() {
  return isMac() ? '⌥' : 'Alt+';
}
function shiftLabel() {
  return isMac() ? '⇧' : 'Shift+';
}
function uid(prefix) {
  return (prefix || 'x') + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}
function deepMerge(base, extra) {
  /* objects merge key by key, arrays and scalars from `extra` win */
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra === undefined ? clone(base) : clone(extra);
  const out = {};
  Object.keys(base).forEach((k) => {
    out[k] = deepMerge(base[k], extra && typeof extra === 'object' ? extra[k] : undefined);
  });
  if (extra && typeof extra === 'object') {
    Object.keys(extra).forEach((k) => {
      if (!(k in out)) out[k] = clone(extra[k]);
    });
  }
  return out;
}
function featureSettings(settings, id) {
  const base = FEATURE_BY_ID[id];
  const own = (settings.features && settings.features[id]) || {};
  return {
    enabled: own.enabled !== undefined ? own.enabled : true,
    keyword: own.keyword !== undefined ? own.keyword : base.keyword,
    weight: own.weight !== undefined ? own.weight : base.weight,
    inDefault: own.inDefault !== undefined ? own.inDefault : base.inDefault,
  };
}
function readPref(settings, key) {
  const parts = key.split('.');
  if (parts[0] === 'features') return featureSettings(settings, parts[1])[parts[2]];
  const v = parts.reduce((o, k) => (o ? o[k] : undefined), settings);
  /* the row spacing presets supply a padding and gap until the user sets their own */
  if ((key === 'appearance.rowPad' || key === 'appearance.rowGap') && (v === null || v === undefined)) {
    const d = DENSITY[settings.appearance.density] || DENSITY.comfortable;
    return key === 'appearance.rowPad' ? d.rowPad : d.gap;
  }
  return v;
}
function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
/* Like clampNum but keeps fractions: a position stored as a share of the window */
function clampRatio(v, fallback) {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}
function writePref(settings, key, value) {
  const parts = key.split('.');
  if (parts[0] === 'features') {
    if (!settings.features) settings.features = {};
    if (!settings.features[parts[1]]) settings.features[parts[1]] = {};
    settings.features[parts[1]][parts[2]] = value;
    return;
  }
  let o = settings;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!o[parts[i]]) o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = value;
}
function themeVars(appearance) {
  const t = THEMES[appearance.theme] || THEMES.midnight;
  const v = Object.assign({}, t.vars);
  if (appearance.accent) {
    v.accent = appearance.accent;
    if (appearance.theme !== 'contrast') v.hl = appearance.accent + '4d';
  }
  const d = DENSITY[appearance.density] || DENSITY.comfortable;
  const rowPad = clampNum(appearance.rowPad, 0, 30, d.rowPad);
  const rowGap = clampNum(appearance.rowGap, 0, 30, d.gap);
  const out = {};
  Object.keys(v).forEach((k) => { out['--us-' + k] = v[k]; });
  out['--us-width'] = Math.max(480, Number(appearance.width) || 720) + 'px';
  out['--us-font'] = clampNum(appearance.fontSize, 10, 32, 16) + 'px';
  out['--us-pv-font'] = clampNum(appearance.previewFont, 8, 24, 12) + 'px';
  out['--us-padx'] = clampNum(appearance.padX, 0, 40, 12) + 'px';
  out['--us-winpad'] = clampNum(appearance.winPad, 0, 40, 6) + 'px';
  out['--us-radius'] = (Number(appearance.radius) || 0) + 'px';
  out['--us-top'] = (Number(appearance.top) || 12) + 'vh';
  out['--us-row-pad'] = rowPad + 'px';
  out['--us-gap'] = rowGap + 'px';
  return out;
}
function applyVars(node, vars) {
  Object.keys(vars).forEach((k) => node.style.setProperty(k, vars[k]));
}

/* ====================================================================== */
/* Text expansion for snippets and actions: {date} {time} {query} ...      */
/* ====================================================================== */

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}
function formatMoment(d, fmt) {
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return fmt.replace(/YYYY|MMMM|MMM|MM|DD|dddd|ddd|HH|mm|ss/g, (t) => {
    switch (t) {
      case 'YYYY': return String(d.getFullYear());
      case 'MMMM': return MONTHS[d.getMonth()];
      case 'MMM': return MONTHS[d.getMonth()].slice(0, 3);
      case 'MM': return pad2(d.getMonth() + 1);
      case 'DD': return pad2(d.getDate());
      case 'dddd': return DAYS[d.getDay()];
      case 'ddd': return DAYS[d.getDay()].slice(0, 3);
      case 'HH': return pad2(d.getHours());
      case 'mm': return pad2(d.getMinutes());
      case 'ss': return pad2(d.getSeconds());
      default: return t;
    }
  });
}
async function expandTemplate(tpl, ctx) {
  const now = new Date();
  let clip = null;
  const wantsClip = /\{clipboard\}/.test(tpl);
  if (wantsClip) {
    try {
      clip = await navigator.clipboard.readText();
    } catch (e) {
      clip = '';
    }
  }
  return String(tpl || '').replace(/\{([a-zA-Z]+)(?::([^}]*))?\}/g, (whole, name, arg) => {
    switch (name) {
      case 'date': return formatMoment(now, arg || 'YYYY-MM-DD');
      case 'time': return formatMoment(now, arg || 'HH:mm');
      case 'datetime': return formatMoment(now, arg || 'YYYY-MM-DD HH:mm');
      case 'query': return ctx && ctx.query !== undefined ? ctx.query : '';
      case 'title': return ctx && ctx.title ? ctx.title : '';
      case 'clipboard': return clip || '';
      default: return whole;
    }
  });
}

/* ====================================================================== */
/* A small safe calculator (no eval). + - * / % ^ ( ) and a few functions. */
/* ====================================================================== */

function calculate(src) {
  const text = String(src).replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const toks = [];
  const re = /\s*(\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+|[-+*/^%()])/gy;
  let m;
  let pos = 0;
  while (pos < text.length && (m = re.exec(text)) !== null) {
    toks.push(m[1]);
    pos = re.lastIndex;
  }
  if (pos < text.trim().length && text.slice(pos).trim()) return null;
  let i = 0;
  const FUNCS = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10 };
  const CONSTS = { pi: Math.PI, e: Math.E };
  function peek() { return toks[i]; }
  function expr() {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = toks[i++];
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function term() {
    let v = power();
    for (;;) {
      const t = peek();
      if (t === '*' || t === '/') {
        i++;
        const r = power();
        v = t === '*' ? v * r : v / r;
      } else if (t === '%' && toks[i + 1] !== undefined && /^[\d.(]/.test(toks[i + 1]) ) {
        i++;
        const r = power();
        v = v % r;
      } else {
        return v;
      }
    }
  }
  function power() {
    let v = unary();
    if (peek() === '^') {
      i++;
      v = Math.pow(v, power());
    }
    return v;
  }
  function unary() {
    if (peek() === '-') { i++; return -unary(); }
    if (peek() === '+') { i++; return unary(); }
    return postfix();
  }
  function postfix() {
    let v = atom();
    while (peek() === '%' && !(toks[i + 1] !== undefined && /^[\d.(]/.test(toks[i + 1]))) {
      i++;
      v = v / 100;
    }
    return v;
  }
  function atom() {
    const t = toks[i++];
    if (t === undefined) throw new Error('end');
    if (t === '(') {
      const v = expr();
      if (toks[i++] !== ')') throw new Error('paren');
      return v;
    }
    if (/^[\d.]/.test(t)) return Number(t);
    if (FUNCS[t]) {
      if (toks[i++] !== '(') throw new Error('call');
      const v = expr();
      if (toks[i++] !== ')') throw new Error('paren');
      return FUNCS[t](v);
    }
    if (CONSTS[t] !== undefined) return CONSTS[t];
    throw new Error('token ' + t);
  }
  try {
    if (!toks.length) return null;
    const v = expr();
    if (i < toks.length) return null;
    if (!isFinite(v)) return null;
    return v;
  } catch (e) {
    return null;
  }
}
function formatNumber(v) {
  if (Number.isInteger(v)) return String(v);
  return String(Math.round(v * 1e9) / 1e9);
}

/* ====================================================================== */
/* Scoring and highlighting                                                */
/* ====================================================================== */

function scoreText(tokens, exact, name, path, extra) {
  /* returns {score, via} or null; every token must match somewhere */
  const n = name.toLowerCase();
  const p = (path || '').toLowerCase();
  let total = 0;
  let via = 'name';
  for (const t of tokens) {
    let s = 0;
    const i = n.indexOf(t);
    if (i >= 0) {
      s = 100;
      if (i === 0) s += 60;
      else if (/[\s\-_.\/]/.test(n[i - 1])) s += 35;
      if (n === t) s += 100;
    } else if (extra && extra.alias && extra.alias.indexOf(t) >= 0) {
      s = 85;
      via = 'alias';
    } else if (p && p.indexOf(t) >= 0) {
      s = 45;
      if (via === 'name') via = 'path';
    } else if (!exact && extra && extra.fuzzy && isSubsequence(t, n)) {
      s = 18;
    } else if (extra && extra.content && extra.content(t)) {
      s = 12;
      via = 'content';
    } else {
      return null;
    }
    total += s;
  }
  const asked = tokens.join(' ').length;
  const closeness = 80 * Math.min(1, asked / Math.max(1, name.length));
  return { score: total + closeness - Math.min(name.length, 80) * 0.1, via };
}

function highlightRanges(text, tokens) {
  const lower = text.toLowerCase();
  const marks = new Array(text.length).fill(false);
  for (const t of tokens) {
    if (!t) continue;
    let from = 0;
    for (;;) {
      const i = lower.indexOf(t, from);
      if (i < 0) break;
      for (let k = i; k < i + t.length; k++) marks[k] = true;
      from = i + t.length;
    }
  }
  const parts = [];
  let cur = '';
  let curOn = false;
  for (let k = 0; k < text.length; k++) {
    if (marks[k] !== curOn && cur) {
      parts.push({ text: cur, on: curOn });
      cur = '';
    }
    curOn = marks[k];
    cur += text[k];
  }
  if (cur) parts.push({ text: cur, on: curOn });
  return parts;
}

/* ====================================================================== */
/* Query grammar                                                           */
/*   leading keyword    g cats      todo call      pref theme              */
/*   leading symbol     > cmd   / folders   = 2+2   ' exact                */
/*   operators          in:folder  type:pdf  tag:#x  #x  mod:7d  -word      */
/* ====================================================================== */

function parseDuration(s) {
  const m = /^(\d+)\s*(d|w|m|y|h)?$/i.exec(s || '');
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || 'd').toLowerCase();
  const day = 86400000;
  const mult = { h: day / 24, d: day, w: day * 7, m: day * 30, y: day * 365 }[unit];
  return n * mult;
}
function unquote(s) {
  return s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"' ? s.slice(1, -1) : s;
}
function parseQuery(raw, plugin) {
  const settings = plugin.settings;
  const out = {
    raw,
    scope: null,
    item: null,
    arg: '',
    text: '',
    tokens: [],
    phrases: [],
    ops: { in: [], type: [], tag: [], mod: null, exclude: [] },
    chips: [],
    exact: false,
    browse: null,
    calc: null,
  };
  let q = raw.replace(/^\s+/, '');
  if (!q) return out;

  /* 1. symbol keywords: > / ~ = ? ' */
  const symbolFeatures = FEATURES.filter((f) => /^[^a-z0-9]/i.test(featureSettings(settings, f.id).keyword) && featureSettings(settings, f.id).keyword && featureSettings(settings, f.id).enabled);
  if (q[0] === "'") {
    out.exact = true;
    q = q.slice(1);
    out.chips.push({ label: 'Exact', token: "'" });
  } else if (q[0] === '~' && FEATURE_BY_ID.folders && featureSettings(settings, 'folders').enabled) {
    out.scope = 'folders';
    out.browse = q;
    return out;
  } else {
    for (const f of symbolFeatures) {
      const kw = featureSettings(settings, f.id).keyword;
      if (q.startsWith(kw)) {
        out.scope = f.id;
        if (f.id === 'folders') {
          out.browse = q;
          return out;
        }
        q = q.slice(kw.length).replace(/^\s+/, '');
        out.arg = q;
        out.chips.push({ label: f.name, token: kw });
        break;
      }
    }
  }

  /* 2. word keywords: built in features, then custom items */
  if (!out.scope && !out.exact) {
    const first = q.split(/\s+/)[0] || '';
    const rest = q.slice(first.length).replace(/^\s+/, '');
    const hasSpace = q.length > first.length;
    const lowFirst = first.toLowerCase();
    if (lowFirst && hasSpace) {
      let hit = null;
      for (const f of FEATURES) {
        const fs = featureSettings(settings, f.id);
        if (fs.enabled && fs.keyword && /^[a-z0-9]/i.test(fs.keyword) && fs.keyword.toLowerCase() === lowFirst) {
          hit = { feature: f.id, label: f.name };
          break;
        }
      }
      if (hit) {
        out.scope = hit.feature;
        out.arg = rest;
        out.chips.push({ label: hit.label, token: first });
        q = rest;
      } else {
        const lists = [['web', settings.webSearches], ['snippets', settings.snippets], ['actions', settings.actions]];
        for (const [fid, list] of lists) {
          if (!featureSettings(settings, fid).enabled) continue;
          const it = (list || []).find((x) => x.enabled !== false && x.keyword && x.keyword.toLowerCase() === lowFirst);
          if (it) {
            out.scope = fid;
            out.item = it;
            out.arg = rest;
            out.chips.push({ label: it.title, token: first });
            q = rest;
            break;
          }
        }
      }
    }
  }

  /* 3. operators and free text */
  const parts = q.match(/-?"[^"]*"|[a-z]+:"[^"]*"|\S+/gi) || [];
  const free = [];
  for (const part of parts) {
    let m;
    if (out.scope === 'web' || out.scope === 'snippets' || out.scope === 'actions') {
      if (out.item) {
        free.push(part);
        continue;
      }
    }
    if ((m = /^(in|type|tag|mod|new):(.+)$/i.exec(part))) {
      const key = m[1].toLowerCase();
      const val = unquote(m[2]);
      if (key === 'in') {
        out.ops.in.push(val.toLowerCase().replace(/^\/+|\/+$/g, ''));
        out.chips.push({ label: 'in: ' + val, token: part });
      } else if (key === 'type') {
        out.ops.type.push(val.toLowerCase().replace(/^\./, ''));
        out.chips.push({ label: 'type: ' + val, token: part });
      } else if (key === 'tag') {
        out.ops.tag.push(val.toLowerCase().replace(/^#/, ''));
        out.chips.push({ label: 'tag: #' + val.replace(/^#/, ''), token: part });
      } else {
        const d = parseDuration(val);
        if (d) {
          out.ops.mod = d;
          out.chips.push({ label: 'edited in last ' + val, token: part });
        } else {
          free.push(part);
        }
      }
    } else if (/^#[\w\-\/]+$/.test(part) && out.scope !== 'tags') {
      out.ops.tag.push(part.slice(1).toLowerCase());
      out.chips.push({ label: 'tag: ' + part, token: part });
    } else if (/^-"[^"]+"$/.test(part)) {
      out.ops.exclude.push(part.slice(2, -1).toLowerCase());
      out.chips.push({ label: 'not: ' + part.slice(2, -1), token: part });
    } else if (/^-[^\s-]\S*$/.test(part) && part.length > 1) {
      out.ops.exclude.push(part.slice(1).toLowerCase());
      out.chips.push({ label: 'not: ' + part.slice(1), token: part });
    } else if (/^"[^"]+"$/.test(part)) {
      out.phrases.push(part.slice(1, -1).toLowerCase());
      free.push(part.slice(1, -1));
    } else {
      free.push(part);
    }
  }
  out.text = free.join(' ');
  out.tokens = free.join(' ').toLowerCase().split(/\s+/).filter(Boolean);
  return out;
}
