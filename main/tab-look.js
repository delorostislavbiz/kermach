// @ts-check
// A tab's kind, its label name, colour and icon (t645). Moved out of terminals.js: the notification needs the same name (sound.js, notify.js).
// agents.js (which pulls in electron and settings) is loaded at the first question about an agent's kind: probes under Node with stubs load sound.js too (t338).

/** @returns {typeof import('./agents')} */
const agents = () => require('./agents');

/** What a new tab gets. The colours come from the layout palette. */
const KINDS = /** @type {const} */ ({
  claude: { title: 'Claude', color: '#2091F6', icon: 'bot' },
  codex: { title: 'Codex', color: '#ECA855', icon: 'cpu' },
  shell: { title: 'Терминал', color: '#8D91A5', icon: 'terminal' },
  // Claude on API credits (t1357): the name does not contain "Claude Code", as Anthropic's rules for third-party programs require (the spec).
  credits: { title: 'Claude Agent · кредиты', color: '#20A98C', icon: 'bot' },
});

/**
 * A system agent (t183): the kind 'agent:<id>', the id from the catalog main\agents.js, except Claude and Codex. If there is none, empty.
 * @param {unknown} kind
 */
const agentOf = (kind) => (typeof kind === 'string' && kind.startsWith('agent:') ? agents().extra(kind.slice(6)) : null);

/** The name, colour and icon of a new tab by kind: our own kinds from KINDS, system agents from the catalog. @param {string} kind */
function lookOf(kind) {
  const a = agentOf(kind);
  if (a) return { title: a.title, ...agents().LOOK };
  return KINDS[/** @type {keyof typeof KINDS} */ (kind)] || KINDS.shell;
}

/** The tab kind from a daemon terminal. Old terminals without a colour and an icon get them by kind. If the agent is not in the catalog, it is the Terminal kind. @param {any} s */
function kindOf(s) {
  const k = s.meta && s.meta.kind;
  return k === 'claude' || k === 'codex' || k === 'credits' || agentOf(k) ? k : 'shell';
}

/** The title Claude writes before the first question is not a topic: tabs stay "Claude", "Claude 2". */
const NO_TOPIC = new Set(['Claude Code']);

/**
 * The tab name on screen. For Claude it is the conversation topic from the terminal title (autoTitle from the daemon), until a name is given by hand.
 * Codex and the Terminal use their own name: their titles were not checked, and PowerShell writes its own there.
 * An old daemon (stage 1) does not know autoTitle, so Claude gets its own name too.
 * @param {any} s
 */
function shownTitle(s) {
  const own = s.title || lookOf(kindOf(s)).title;
  return kindOf(s) === 'claude' && !s.titleManual && s.autoTitle && !NO_TOPIC.has(s.autoTitle) ? s.autoTitle : own;
}

// ——— Custom tab icons (t2117) ———
// The file <data folder>\tab-icons.json: [{ id, name, vb, body }]. body is already sanitized markup (renderer\icons.js cleanSvg);
// when the file is read and when an icon is added, parsing runs again: the window sends the raw file text and the main process decides what to save.
// Accepted icons go into this process's GRID (setOwn), and projects.checkLook uses it to let a tab's or a project's icon through.

/** @type {string} */
let iconsFile = '';
/** @type {(m: string) => void} */
let iconsLog = () => {};

/** @returns {{ id: string, name: string, vb: string, body: string }[]} */
function readIcons() {
  /** @type {any} */
  let raw = [];
  try { raw = JSON.parse(require('fs').readFileSync(iconsFile, 'utf8')); } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') iconsLog(`свои иконки: файл не прочитан: ${e}`); }
  return listIcons(Array.isArray(raw) ? raw : []);
}

/** Through the same parsing as in the window: the result holds only what passed. @param {any[]} raw */
function listIcons(raw) {
  const Icons = require('../renderer/icons');
  const ids = Icons.setOwn(raw);
  return ids.map((/** @type {string} */ id) => { const o = Icons.ownOf(id); return { id, name: o.name, vb: o.vb, body: o.body }; });
}

/** @param {{ id: string, name: string, vb: string, body: string }[]} list */
function writeIcons(list) {
  const fs = require('fs');
  const tmp = `${iconsFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, iconsFile);
}

/**
 * Add an icon from the text of an .svg file. The reply is { id, list } or { error: 'big' | 'bad' | 'empty' | 'many' }.
 * @param {unknown} text @param {unknown} name
 */
function addIcon(text, name) {
  const Icons = require('../renderer/icons');
  if (typeof text !== 'string') return { error: 'bad' };
  if (Buffer.byteLength(text, 'utf8') > Icons.MAX_OWN_FILE) return { error: 'big' };
  const c = Icons.cleanSvg(text);
  if ('error' in c) return { error: c.error };
  const id = `my-${require('crypto').createHash('sha256').update(`${c.vb}|${c.body}`).digest('hex').slice(0, 12)}`;
  const list = readIcons();
  if (!list.some((o) => o.id === id)) {
    if (list.length >= Icons.MAX_OWN) return { error: 'many' };
    list.push({ id, name: Icons.ownName(String(name || '').replace(/\.svg$/i, '')), vb: c.vb, body: c.body });
  }
  const out = listIcons(list);
  writeIcons(out);
  iconsLog(`свои иконки: добавлена ${id}, всего ${out.length}`);
  return { id, list: out };
}

/** @param {unknown} id */
function removeIcon(id) {
  const list = readIcons().filter((o) => o.id !== id);
  const out = listIcons(list);
  writeIcons(out);
  iconsLog(`свои иконки: удалена ${String(id).slice(0, 20)}, всего ${out.length}`);
  return { list: out };
}

/**
 * Window channels: tabIcons:list (synchronous), tabIcons:add, tabIcons:remove; after a change, tabIcons:changed goes to all windows.
 * Electron is used only here: probes under Node load the module too.
 * @param {{ dataDir: string, log: (m: string) => void }} o
 */
function initIcons(o) {
  // Once per process (t2124): main.js and the register of the Projects and project windows call it. A window with preload.cjs and no handler for
  // tabIcons:list hangs on sendSync after the page reloads, so the window sets the handler itself instead of relying on main.js.
  if (iconsFile) return;
  const { BrowserWindow } = require('electron');
  // The tabIcons channels (group settings, contract/ipc/settings.ts) go through main's IPC adapter (Migration 04 S6).
  const serveSettings = require('./ipc/adapter').part('settings');
  const sender = require('./sender');
  iconsFile = require('path').join(o.dataDir, 'tab-icons.json');
  iconsLog = o.log;
  readIcons();
  const tell = (/** @type {unknown} */ list) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) require('./ipc/adapter').emit(w.webContents, 'tabIcons:changed', /** @type {unknown[]} */ (list)); };
  serveSettings('tabIcons:list', () => readIcons());
  serveSettings('tabIcons:add', (e, text, name) => {
    if (!sender.allowed(e, 'tabIcons:add')) return sender.refused();
    try { const r = addIcon(text, name); if ('list' in r) tell(r.list); return r; } catch (err) { iconsLog(`свои иконки: не добавлена: ${err}`); return { error: 'bad' }; }
  });
  serveSettings('tabIcons:remove', (e, id) => {
    if (!sender.allowed(e, 'tabIcons:remove')) return sender.refused();
    try { const r = removeIcon(id); tell(r.list); return r; } catch (err) { iconsLog(`свои иконки: не удалена: ${err}`); return { error: 'bad' }; }
  });
}

module.exports = { KINDS, agentOf, lookOf, kindOf, NO_TOPIC, shownTitle, initIcons, addIcon, removeIcon, readIcons };
