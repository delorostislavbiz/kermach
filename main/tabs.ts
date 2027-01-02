// The project window's tabs: tabs\<project id>.json in the data folder holds the order, kind, name, colour, icon, the Claude conversation id,
// the title from the program (autoTitle) and the manual-name flag (titleManual: '1' or no field).
// From the file the tabs return in their old order when the window is opened again.
// The daemon holds the live terminals, so for a live terminal it is the authority: the name, colour and icon are taken from the daemon and rewritten to the file.
// A terminal that is not in the file (opened not from this window, for example by the stage 1 program) is appended to the end.
// An entry without a live terminal stays in its place: the window shows it as finished, and when the window opens
// terminals.js starts it again (Claude with claude --resume) and puts the new terminal's id in place of the old one (replace).
// The daemon gives the terminal id (sid) at random (randomUUID), so an old entry will not match someone else's new terminal.
import fs from 'node:fs';
import path from 'node:path';

export interface TabEntry {
  sid: string;
  kind: string;
  title: string;
  color: string;
  icon: string;
  claudeSessionId?: string;
  codexSessionId?: string;
  createdAt?: string;
  autoTitle?: string;
  titleManual?: string;
  extra?: string;
  agent?: string;
  agentMode?: string;
  bypass?: string;
  hidden?: string;
  logPath?: string;
  warm?: string;
  ctxWin?: string;
}
export interface TabsData {
  v: 1;
  tabs: TabEntry[];
}
/** The log of the tab store. */
type Log = (m: string) => void;

/**
 * The entry's fields, written in this order. All are strings: the titleManual flag is '1', otherwise there is no field ('false' would be read as yes).
 * agent, agentMode - a named Claude agent (t251): the name for --agent and the mode for --permission-mode; revive repeats both.
 * warm - Claude cache warm-up (t1795): '1' or no field; revive turns it on again.
 * ctxWin - the tab's own Claude context window (t2081): a token count as a string or no field; revive starts claude with --autocompact <number>.
 * bypass - Claude without permission questions (t851): '1' or no field; revive repeats the mode the tab was opened with.
 * codexSessionId - a Codex conversation continued by a plugin (t768): revive continues it through codex resume.
 * extra - a tab launch by a plugin (t253): JSON { args, cwd, env }, so that revive repeats it. It holds no first message, and revive does not repeat one.
 */
const FIELDS = [
  'sid',
  'kind',
  'title',
  'autoTitle',
  'titleManual',
  'color',
  'icon',
  'claudeSessionId',
  'codexSessionId',
  'createdAt',
  'extra',
  'agent',
  'agentMode',
  'bypass',
  'hidden',
  'logPath',
  'warm',
  'ctxWin',
] as const;

/** Files already read: project id to tabs. A file is read once, then edited here and written whole. */
const cache = new Map<string, TabsData>();

/**
 * Deferred writes by project id (t106): a change of Claude's topic changes autoTitle up to 20 times a second, and arrange rewrote the file for each one.
 * As with the daemon's sessions.json (t85): the first write is immediate, the following ones within SAVE_MS go as one write at the end of the window.
 * The program's exit finishes the deferred writes (flush in main.js); if the main process is killed, no more than the last second of topic changes is lost.
 */
const pending = new Map<string, { last: number; timer: NodeJS.Timeout | null; dataDir: string; log: Log }>();
const SAVE_MS = 1000;

export const fileOf = (dataDir: string, id: string): string => path.join(dataDir, 'tabs', `${id}.json`);

/** An entry in one shape: fields in order, none empty. */
function entry(t: any): TabEntry {
  const e: any = {};
  for (const k of FIELDS) if (t[k] !== undefined && t[k] !== null && t[k] !== '') e[k] = String(t[k]);
  return e;
}

const same = (a: TabEntry, b: TabEntry): boolean => FIELDS.every((k) => a[k] === b[k]);

/**
 * The project's tabs. If there is no file, empty. A corrupted file is not overwritten: it is set aside next to it as <id>.json.broken-<time>.
 */
export function load(dataDir: string, id: string, log: Log): TabsData {
  const had = cache.get(id);
  if (had) return had;
  const file = fileOf(dataDir, id);
  let data: TabsData = { v: 1, tabs: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1 || !Array.isArray(raw.tabs)) throw new SyntaxError('не тот формат');
    const sids = new Set<string>();
    const read = raw.tabs.filter((t: any) => t && typeof t.sid === 'string' && t.sid).map(entry);
    // 1.5.1 could write one terminal twice (`replace`): its first place is the right one.
    data = { v: 1, tabs: read.filter((t: TabEntry) => !sids.has(t.sid) && sids.add(t.sid)) };
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try {
        fs.renameSync(file, aside);
      } catch {}
      log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, вкладки начинаю заново`);
    } else if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      // The file exists but was not read (busy: EBUSY, no rights: EACCES): we do not put an empty list into the cache, otherwise the very first
      // write would wipe the project's tabs (t1573). The window gets an empty list this time; save without a cache does not write; the next call reads again.
      log(`${file} не прочитан: ${e} — вкладки не меняю, прочитаю в следующий раз`);
      return data;
    }
  }
  cache.set(id, data);
  return data;
}

/** Writes the whole file: first to a temporary file, then by a swap, so an interrupted write does not spoil the tabs. */
function save(dataDir: string, id: string, log: Log): void {
  const file = fileOf(dataDir, id);
  // The file is written whole, so a deferred write of the same project is no longer needed.
  const p = pending.get(id);
  if (p && p.timer) clearTimeout(p.timer);
  pending.set(id, { last: Date.now(), timer: null, dataDir, log });
  const data = cache.get(id);
  // The file was not read (load did not put it into the cache), so there is nothing to write: memory does not hold all the project's tabs (t1573).
  if (!data) {
    log(`вкладки не сохранены в ${file}: файл не прочитан, старый не трогаю`);
    return;
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) {
    log(`вкладки не сохранены в ${file}: ${e}`);
  }
}

/** A write no more often than once per SAVE_MS; within the window, one write at its end. */
function saveSoon(dataDir: string, id: string, log: Log): void {
  const p = pending.get(id);
  if (p && p.timer) return;
  const wait = (p ? p.last : 0) + SAVE_MS - Date.now();
  if (wait <= 0) {
    save(dataDir, id, log);
    return;
  }
  pending.set(id, { last: p ? p.last : 0, timer: setTimeout(() => save(dataDir, id, log), wait), dataDir, log });
}

/** Finish all deferred writes, at the program's exit. */
export function flush(): void {
  for (const [id, p] of pending) if (p.timer) save(p.dataDir, id, p.log);
}

/**
 * The project's live terminals to the tab order. Terminals from the file go in its order, new ones at the end, and the file is extended.
 * Entries without a live terminal keep their place, and their data comes from the file.
 * @param id the project id
 * @param live entries for the project's live terminals, by opening time
 * @returns the tabs in order
 */
export function arrange(dataDir: string, id: string, live: any[], log: Log): { sid: string; live: boolean }[] {
  const data = load(dataDir, id, log);
  const fresh = new Map<string, TabEntry>(live.map((t) => [t.sid, entry(t)]));
  const order: { sid: string; live: boolean }[] = [];
  let changed = false;
  data.tabs.forEach((t, i) => {
    const n = fresh.get(t.sid);
    if (!n) {
      order.push({ sid: t.sid, live: false });
      return;
    }
    if (!same(t, n)) {
      data.tabs[i] = n;
      changed = true;
    }
    order.push({ sid: t.sid, live: true });
    fresh.delete(t.sid);
  });
  for (const n of fresh.values()) {
    data.tabs.push(n);
    order.push({ sid: n.sid, live: true });
    changed = true;
    // The file was not read (not in the cache), so save will not touch it and "appended" would be untrue (t1573).
    if (cache.has(id)) log(`вкладка ${n.title} (терминал ${n.sid}) дописана в ${path.basename(fileOf(dataDir, id))}`);
  }
  // Claude's topic (autoTitle) also changes here, in batches, so the write is deferred. The other edits (add, patch, remove) write at once.
  if (changed) saveSoon(dataDir, id, log);
  return order;
}

/** A new tab goes to the end of the file. */
export function add(dataDir: string, id: string, t: any, log: Log): void {
  const data = load(dataDir, id, log);
  if (data.tabs.some((x) => x.sid === t.sid)) return;
  data.tabs.push(entry(t));
  save(dataDir, id, log);
}

/**
 * A tab was started again: the new terminal's entry takes the old one's place, and the tab order does not change.
 * A list read since the daemon made the terminal has appended it already (`arrange`): that second entry goes.
 * @returns the old entry was found
 */
export function replace(dataDir: string, id: string, oldSid: string, t: any, log: Log): boolean {
  const data = load(dataDir, id, log);
  const i = data.tabs.findIndex((x) => x.sid === oldSid);
  if (i < 0) return false;
  data.tabs[i] = entry(t);
  data.tabs = data.tabs.filter((x, j) => j === i || x.sid !== t.sid);
  save(dataDir, id, log);
  return true;
}

/**
 * A tab's name, colour or icon. If there is no entry, it does nothing.
 * @returns the entry was found
 */
export function patch(
  dataDir: string,
  id: string,
  sid: string,
  fields: { title?: string; color?: string; icon?: string; titleManual?: string },
  log: Log,
): boolean {
  const data = load(dataDir, id, log);
  const i = data.tabs.findIndex((x) => x.sid === sid);
  if (i < 0) return false;
  data.tabs[i] = entry({ ...data.tabs[i], ...fields });
  save(dataDir, id, log);
  return true;
}

/**
 * A tab's entry is removed only by "Close terminal". A terminal's exit does not touch it: the conversation is started again from it at the next window opening.
 * @returns the entry existed
 */
export function remove(dataDir: string, id: string, sid: string, log: Log): boolean {
  const data = load(dataDir, id, log);
  const n = data.tabs.length;
  data.tabs = data.tabs.filter((x) => x.sid !== sid);
  if (data.tabs.length === n) return false;
  save(dataDir, id, log);
  return true;
}

/**
 * The tab order after a mouse drag (t211): the entries with ids from sids take, in this order, the places
 * they occupied in the file; entries that are not in sids stay in their places.
 * @returns the order changed
 */
export function reorder(dataDir: string, id: string, sids: string[], log: Log): boolean {
  const data = load(dataDir, id, log);
  const byId = new Map(data.tabs.map((t) => [t.sid, t]));
  const want = [...new Set(sids)].filter((s) => byId.has(s));
  const slots = data.tabs.map((t, i) => (want.includes(t.sid) ? i : -1)).filter((i) => i >= 0);
  const next = data.tabs.slice();
  slots.forEach((slot, k) => {
    next[slot] = byId.get(want[k]!)!;
  });
  if (next.every((t, i) => t === data.tabs[i])) return false;
  data.tabs = next;
  save(dataDir, id, log);
  return true;
}

/** The names of all the project's tabs from the file, both live and finished. */
export const titles = (dataDir: string, id: string, log: Log): string[] =>
  load(dataDir, id, log).tabs.map((x) => x.title);
