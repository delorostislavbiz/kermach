// The four preferences of the shell's windows, kept by main (Migration 05, docs/renderer-design.md §3, answers §3.5):
// the right panel's width, the left panel hidden per project, the section «Projects» of the left panel, and the
// collapsed groups of the tab list. The legacy pages keep them in their localStorage (renderer/project-page.js,
// renderer/right-resize.js); the new pages read them from here (settings:first, prefs:get), change them by prefs:set,
// and import them once from their own localStorage (prefs:import). The plugins' keys stay in localStorage.
// The file is window-prefs.json in the data folder, written the way settings.json is: the whole file to .tmp, then a
// rename. It is read at the first call, not at main's start. The file is reached through the port `PrefsFile`
// (rule 1 of docs/main-architecture.md §3); its live adapter is main/adapters/node/prefs-file.ts.
import path from 'path';

/** The file edge: read a whole file (null when it is not there), write one whole by a temporary file and a rename. */
export interface PrefsFile {
  read(file: string): string | null;
  write(file: string, text: string): void;
}

export type Rail = { show: string; height: string; px: number; order: string; back: string };
export type Prefs = {
  imported: boolean;
  rightWidth?: number;
  sideOff: Record<string, boolean>;
  rail?: Rail;
  grpOff: Record<string, boolean>;
};
/** What a new page found in its localStorage (contract/ipc/settings.ts PrefsFound): the stored texts, as they are. */
export type Found = {
  rightWidth?: string;
  sideOff?: Record<string, string>;
  rail?: string;
  railOff?: string;
  grpOff?: string;
};

const FILE = 'window-prefs.json';
const KEYS = ['rightWidth', 'sideOff', 'rail', 'grpOff'] as const;
type Key = (typeof KEYS)[number];
let dir = '';
let log: (m: string) => void = () => {};
let cur: Prefs | null = null;
/**
 * The top-level keys prefs:set wrote before the import, a reset to the default too (#190, docs/answers-05-s5.md §3): the
 * import leaves them alone. Kept in the file as `kept` until the import, which empties it.
 */
let kept: Key[] = [];
let port: PrefsFile | null = null;
/** The live file edge, loaded at the first read or write. */
const files = (): PrefsFile =>
  (port ??= (require('./adapters/node/prefs-file') as typeof import('./adapters/node/prefs-file.ts')).prefsFile);

/**
 * The data folder and the journal (main/settings.ts register); `file` a stand-in edge for a probe. Reading waits for the
 * first call.
 */
export function init(c: { dataDir: string; log: (m: string) => void }, file?: PrefsFile): void {
  if (file) port = file;
  if (dir === c.dataDir) return;
  dir = c.dataDir;
  log = c.log;
  cur = null;
  kept = [];
}

const fresh = (): Prefs => ({ imported: false, sideOff: {}, grpOff: {} });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const width = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
const flags = (v: unknown): Record<string, boolean> => {
  const out: Record<string, boolean> = {};
  if (isObject(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'boolean') out[k] = x;
  return out;
};

/** The section «Projects», by the rules of the legacy page (renderer/project-page.js loadCfg); `railOff` the old key. */
export function cleanRail(v: unknown, railOff = false): Rail {
  const r = isObject(v) ? v : {};
  const pick = (x: unknown, allowed: readonly string[], d: string) =>
    typeof x === 'string' && allowed.includes(x) ? x : d;
  const px = typeof r.px === 'number' && Number.isFinite(r.px) && r.px > 0 ? Math.round(r.px) : 0;
  const rail: Rail = {
    show: pick(r.show, ['all', 'pinned', 'open'], 'all'),
    height: pick(r.height, ['half', 'full', 'cap', 'px'], railOff ? 'cap' : 'half'),
    px,
    order: pick(r.order, ['wait', 'list'], 'wait'),
    back: pick(r.back, ['half', 'full', 'px'], 'half'),
  };
  if (rail.height === 'px' && !rail.px) rail.height = 'half';
  if (rail.back === 'px' && !rail.px) rail.back = 'half';
  return rail;
}

/** A value read from the file, cleaned: a missing or wrong key is its default. */
function clean(raw: unknown): Prefs {
  const r = isObject(raw) ? raw : {};
  const out: Prefs = { imported: r.imported === true, sideOff: flags(r.sideOff), grpOff: flags(r.grpOff) };
  const w = width(r.rightWidth);
  if (w !== undefined) out.rightWidth = w;
  if (isObject(r.rail)) out.rail = cleanRail(r.rail);
  return out;
}

const copy = (p: Prefs): Prefs => JSON.parse(JSON.stringify(p));
/** The same preferences, whatever the order of the keys (grpOff and sideOff are maps). */
const canon = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? `{${Object.keys(v)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
        .join(',')}}`
    : JSON.stringify(v);

/** The preferences in memory, read from the file at the first call. A missing file is the defaults, silently. */
function now(): Prefs {
  if (cur) return cur;
  cur = fresh();
  kept = [];
  if (!dir) return cur;
  try {
    const text = files().read(path.join(dir, FILE));
    if (text === null) return cur;
    const raw = JSON.parse(text);
    if (!isObject(raw)) throw new Error('не объект');
    cur = clean(raw);
    if (!cur.imported && Array.isArray(raw.kept)) kept = KEYS.filter((k) => (raw.kept as unknown[]).includes(k));
  } catch (e) {
    log(`настройки окна: ${FILE} не прочитан (${e instanceof Error ? e.message : String(e)}), взяты умолчания`);
  }
  return cur;
}

function save(p: Prefs): void {
  if (!dir) return;
  try {
    const list = !p.imported && kept.length ? { kept } : {};
    files().write(path.join(dir, FILE), JSON.stringify({ v: 1, ...p, ...list }, null, 2));
  } catch (e) {
    log(`настройки окна: ${FILE} не записан: ${String(e)}`);
  }
}

/** The preferences now (prefs:get, settings:first). */
export function get(): Prefs {
  return copy(now());
}

/**
 * A change (prefs:set): `rightWidth` a number, or null for the default; `sideOff` merged, `false` removes a path;
 * `rail` and `grpOff` whole. Anything else in the patch is not kept. A patch that changes nothing answers the current
 * values and writes nothing (the owners' answer to report item 2, (a)); `changed` says which it was, for the event.
 */
export function change(patch: unknown): { prefs: Prefs; changed: boolean } {
  const pt = isObject(patch) ? patch : {};
  const next = copy(now());
  if (pt.rightWidth === null) delete next.rightWidth;
  else if (width(pt.rightWidth) !== undefined) next.rightWidth = width(pt.rightWidth) as number;
  for (const [p, off] of Object.entries(flags(pt.sideOff))) {
    if (off) next.sideOff[p] = true;
    else delete next.sideOff[p];
  }
  if (isObject(pt.rail)) next.rail = cleanRail(pt.rail);
  if (pt.grpOff !== undefined) next.grpOff = flags(pt.grpOff);
  if (canon(next) === canon(now())) return { prefs: get(), changed: false };
  const was = now();
  if (!was.imported) kept = KEYS.filter((k) => kept.includes(k) || canon(next[k]) !== canon(was[k]));
  cur = next;
  save(next);
  return { prefs: copy(next), changed: true };
}

/** prefs:set without the flag: the preferences after the patch. */
export const set = (patch: unknown): Prefs => change(patch).prefs;

/** The localStorage values a new page found, as main keeps them; `keys` counts the localStorage keys taken. */
export function fromFound(found: unknown): { prefs: Partial<Prefs>; keys: number } {
  const f = isObject(found) ? found : {};
  const prefs: Partial<Prefs> = {};
  let keys = 0;
  if (typeof f.rightWidth === 'string') {
    keys++;
    const w = width(Number(f.rightWidth));
    if (w !== undefined) prefs.rightWidth = w;
  }
  if (isObject(f.sideOff)) {
    const off: Record<string, boolean> = {};
    for (const [p, v] of Object.entries(f.sideOff)) {
      keys++;
      if (v === '1') off[p] = true;
    }
    prefs.sideOff = off;
  }
  const railOff = f.railOff === '1';
  if (typeof f.railOff === 'string') keys++;
  if (typeof f.rail === 'string') {
    keys++;
    let v: unknown = null;
    try {
      v = JSON.parse(f.rail);
    } catch {
      v = null;
    }
    prefs.rail = cleanRail(v, railOff);
  } else if (railOff) prefs.rail = cleanRail(null, true);
  if (typeof f.grpOff === 'string') {
    keys++;
    let v: unknown = null;
    try {
      v = JSON.parse(f.grpOff);
    } catch {
      v = null;
    }
    prefs.grpOff = flags(v);
  }
  return { prefs, keys };
}

/**
 * The one-time import (prefs:import, docs/renderer-design.md §3.3). The first call writes the values and the mark
 * `imported`; a later one (a second window a moment later, or a later start) finds the mark and changes nothing.
 * Main's handlers run one at a time, so two windows on the first run cannot both import. A top-level key prefs:set
 * wrote before the import is left alone, the rest is filled in (#190); `sideOff` and `grpOff` are whole maps, so an old
 * entry of a map the person changed first is not brought in (the owners' answer, docs/answers-05-s5.md §3.4).
 */
export function importFound(found: unknown): { imported: boolean; prefs: Prefs } {
  if (now().imported) return { imported: false, prefs: get() };
  // Only an object is what a page found in its localStorage (renderer/next/src/adapter/prefs-import.ts): any other
  // value imports nothing and leaves the mark off, so a crooked call cannot spend the one import.
  if (!isObject(found)) return { imported: false, prefs: get() };
  const { prefs, keys } = fromFound(found);
  for (const k of kept) delete prefs[k];
  const next: Prefs = { ...copy(now()), ...prefs, imported: true };
  kept = [];
  cur = next;
  save(next);
  log(`настройки окна: перенесены из localStorage (${keys} ключей)`);
  return { imported: true, prefs: copy(next) };
}
