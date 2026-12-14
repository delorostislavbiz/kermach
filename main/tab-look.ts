// A tab's kind, its label name, colour and icon (t645). Moved out of terminals.js: the notification needs the same name (sound.js, notify.js).
// agents.js (which pulls in electron and settings) is loaded at the first question about an agent's kind: probes under Node with stubs load sound.js too (t338).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const agents = (): typeof import('./agents.js') => require('./agents');
/** The window channels of the icons: an IPC adapter, loaded by initIcons only (probes under Node load this module too). */
const iconsIpc = (): typeof import('./ipc/tab-icons.ts') => require('./ipc/tab-icons');
/** The icon checks of the window (renderer/icons.js), the same code in the main process. */
const icons = (): any => require('../renderer/icons');

/** An icon of the person's own, as the file keeps it. */
export interface OwnIcon {
  id: string;
  name: string;
  vb: string;
  body: string;
}

/** What a new tab gets. The colours come from the layout palette. */
export const KINDS = {
  claude: { title: 'Claude', color: '#2091F6', icon: 'bot' },
  codex: { title: 'Codex', color: '#ECA855', icon: 'cpu' },
  shell: { title: 'Терминал', color: '#8D91A5', icon: 'terminal' },
  // Claude on API credits (t1357): the name does not contain "Claude Code", as Anthropic's rules for third-party programs require (the spec).
  credits: { title: 'Claude Agent · кредиты', color: '#20A98C', icon: 'bot' },
} as const;

/**
 * A system agent (t183): the kind 'agent:<id>', the id from the catalog main\agents.js, except Claude and Codex. If there is none, empty.
 */
export const agentOf = (kind: unknown): any =>
  typeof kind === 'string' && kind.startsWith('agent:') ? agents().extra(kind.slice(6)) : null;

/** The name, colour and icon of a new tab by kind: our own kinds from KINDS, system agents from the catalog. */
export function lookOf(kind: string): { title: string; color: string; icon: string } {
  const a = agentOf(kind);
  if (a) return { title: a.title, ...agents().LOOK };
  return KINDS[kind as keyof typeof KINDS] || KINDS.shell;
}

/** The tab kind from a daemon terminal. Old terminals without a colour and an icon get them by kind. If the agent is not in the catalog, it is the Terminal kind. */
export function kindOf(s: any): string {
  const k = s.meta && s.meta.kind;
  return k === 'claude' || k === 'codex' || k === 'credits' || agentOf(k) ? k : 'shell';
}

/** The title Claude writes before the first question is not a topic: tabs stay "Claude", "Claude 2". */
export const NO_TOPIC = new Set(['Claude Code']);

/**
 * The tab name on screen. For Claude it is the conversation topic from the terminal title (autoTitle from the daemon), until a name is given by hand.
 * Codex and the Terminal use their own name: their titles were not checked, and PowerShell writes its own there.
 * An old daemon (stage 1) does not know autoTitle, so Claude gets its own name too.
 */
export function shownTitle(s: any): string {
  const own = s.title || lookOf(kindOf(s)).title;
  return kindOf(s) === 'claude' && !s.titleManual && s.autoTitle && !NO_TOPIC.has(s.autoTitle) ? s.autoTitle : own;
}

// ——— Custom tab icons (t2117) ———
// The file <data folder>\tab-icons.json: [{ id, name, vb, body }]. body is already sanitized markup (renderer\icons.js cleanSvg);
// when the file is read and when an icon is added, parsing runs again: the window sends the raw file text and the main process decides what to save.
// Accepted icons go into this process's GRID (setOwn), and projects.checkLook uses it to let a tab's or a project's icon through.

let iconsFile = '';
let iconsLog: (m: string) => void = () => {};

export function readIcons(): OwnIcon[] {
  let raw: any = [];
  try {
    raw = JSON.parse(fs.readFileSync(iconsFile, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') iconsLog(`свои иконки: файл не прочитан: ${e}`);
  }
  return listIcons(Array.isArray(raw) ? raw : []);
}

/** Through the same parsing as in the window: the result holds only what passed. */
function listIcons(raw: any[]): OwnIcon[] {
  const Icons = icons();
  const ids = Icons.setOwn(raw);
  return ids.map((id: string) => {
    const o = Icons.ownOf(id);
    return { id, name: o.name, vb: o.vb, body: o.body };
  });
}

function writeIcons(list: OwnIcon[]): void {
  const tmp = `${iconsFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, iconsFile);
}

/**
 * Add an icon from the text of an .svg file. The reply is { id, list } or { error: 'big' | 'bad' | 'empty' | 'many' }.
 */
export function addIcon(text: unknown, name: unknown): { id: string; list: OwnIcon[] } | { error: string } {
  const Icons = icons();
  if (typeof text !== 'string') return { error: 'bad' };
  if (Buffer.byteLength(text, 'utf8') > Icons.MAX_OWN_FILE) return { error: 'big' };
  const c = Icons.cleanSvg(text);
  if ('error' in c) return { error: c.error };
  const id = `my-${crypto.createHash('sha256').update(`${c.vb}|${c.body}`).digest('hex').slice(0, 12)}`;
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

export function removeIcon(id: unknown): { list: OwnIcon[] } {
  const list = readIcons().filter((o) => o.id !== id);
  const out = listIcons(list);
  writeIcons(out);
  iconsLog(`свои иконки: удалена ${String(id).slice(0, 20)}, всего ${out.length}`);
  return { list: out };
}

/**
 * Window channels: tabIcons:list (synchronous), tabIcons:add, tabIcons:remove; after a change, tabIcons:changed goes to all windows.
 * Electron is used only in their adapter (main/ipc/tab-icons.ts): probes under Node load this module too.
 */
export function initIcons(o: { dataDir: string; log: (m: string) => void }): void {
  // Once per process (t2124): main.js and the register of the Projects and project windows call it. A window with preload.cjs and no handler for
  // tabIcons:list hangs on sendSync after the page reloads, so the window sets the handler itself instead of relying on main.js.
  if (iconsFile) return;
  // Loads Electron, the IPC adapter and the sender check, before the file is read, as before.
  const serve = iconsIpc().serveIcons;
  iconsFile = path.join(o.dataDir, 'tab-icons.json');
  iconsLog = o.log;
  readIcons();
  serve({ readIcons, addIcon, removeIcon, log: (m) => iconsLog(m) });
}
