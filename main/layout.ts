// The project window's layout (t397): tabs\<project id>.layout.json in the data folder: which layout, the part proportions, which tab is in which part,
// and which part has focus. The window reads it on opening and writes it after every change (with a 300 ms pause, renderer/next/src/project/layout-view.ts).
// A tab in a part is stored as a key: a site tab has a permanent sid (from the plugin file), a Markdown tab has the file path (url), and a terminal's sid
// is new on every window opening, so for it the key is the kind and its number among terminals of that kind in the strip (n).
// Layout presets are shared by all projects, in settings.json (layoutPresets, settings.js).
import fs from 'fs';
import path from 'path';
import type { WebContents } from 'electron';
import { part } from './ipc/adapter.ts';
import { allowed, refused } from './sender.ts';

// The layout channels (group projects, contract/ipc/projects.ts) go through main's IPC adapter (Migration 04 S6).
const serveProjects = part('projects');

const KINDS = ['one', 'cols2', 'cols3', 'one2', 'grid4'];

const fileOf = (dataDir: string, id: string): string => path.join(dataDir, 'tabs', `${id}.layout.json`);

type Key = { sid?: string; kind?: string; url?: string; n?: number };

/** The key of a tab in a part, or null for an empty part. Extra fields and wrong values are dropped. */
function cleanKey(k: any): Key | null {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  const out: Key = {};
  if (typeof k.sid === 'string' && k.sid.length <= 80) out.sid = k.sid;
  if (typeof k.kind === 'string' && /^[\w:.-]{1,64}$/.test(k.kind)) out.kind = k.kind;
  if (typeof k.url === 'string' && k.url.length <= 2048) out.url = k.url;
  if (Number.isInteger(k.n) && k.n >= 0 && k.n < 100) out.n = k.n;
  return out.kind ? out : null;
}

/** A layout from the file or from the window; a wrong one gives null (the window opens in the single-part layout). */
export function clean(
  raw: any,
): { v: 1; kind: 'one' } | { v: 1; kind: string; fr: number[]; parts: Array<Key | null>; focus: number } | null {
  if (!raw || typeof raw !== 'object' || !KINDS.includes(raw.kind)) return null;
  if (raw.kind === 'one') return { v: 1, kind: 'one' };
  const fr: number[] = Array.isArray(raw.fr)
    ? raw.fr.filter((v: unknown) => typeof v === 'number' && v >= 0.15 && v <= 0.85).slice(0, 2)
    : [];
  const parts: Array<Key | null> = Array.isArray(raw.parts) ? raw.parts.slice(0, 4).map(cleanKey) : [];
  const focus: number = Number.isInteger(raw.focus) && raw.focus >= 0 && raw.focus < 4 ? raw.focus : 0;
  return { v: 1, kind: raw.kind, fr, parts, focus };
}

let registered = false;

/** Once per process (from settings.register). */
export function register(c: { dataDir: string; log: (m: string) => void }): void {
  if (registered) return;
  registered = true;
  // The window's project is determined by the window, not by a word from the page: a window cannot read or overwrite another project.
  const projectOf = (wc: WebContents) =>
    (require('./project-window') as typeof import('./project-window.ts')).projectOf(wc);
  serveProjects('layout:get', (e) => {
    if (!allowed(e, 'layout:get')) return refused();
    const p = projectOf(e.sender);
    if (!p) return null;
    const file = fileOf(c.dataDir, p.id);
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
    try {
      return clean(JSON.parse(text));
    } catch (err) {
      c.log(`раскладка ${p.id}: файл не читается (${String(err)}) — окно откроется в «Одна»`);
      return null;
    }
  });
  serveProjects('layout:set', (e, data) => {
    if (!allowed(e, 'layout:set')) return refused();
    const p = projectOf(e.sender);
    const d = clean(data);
    if (!p || !d) return { error: 'раскладка не записана: нет проекта или неверные данные' };
    const file = fileOf(c.dataDir, p.id);
    // Through a temporary file: an interrupted write does not leave half a JSON.
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(d, null, 2));
      fs.renameSync(tmp, file);
      return { ok: true };
    } catch (err) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // the temporary file may not be there
      }
      c.log(`раскладка ${p.id}: не сохранена: ${String(err)}`);
      return { error: String(err) };
    }
  });
}
