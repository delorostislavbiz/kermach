// @ts-check
// The project window's layout (t397): tabs\<project id>.layout.json in the data folder: which layout, the part proportions, which tab is in which part,
// and which part has focus. The window reads it on opening and writes it after every change (with a 300 ms pause, renderer\project-page.js).
// A tab in a part is stored as a key: a site tab has a permanent sid (from the plugin file), a Markdown tab has the file path (url), and a terminal's sid
// is new on every window opening, so for it the key is the kind and its number among terminals of that kind in the strip (n).
// Layout presets are shared by all projects, in settings.json (layoutPresets, settings.js).
const fs = require('fs');
const path = require('path');
// The layout channels (group projects, contract/ipc/projects.ts) go through main's IPC adapter (Migration 04 S6).
const serveProjects = require('./ipc/adapter').part('projects');
const sender = require('./sender');

const KINDS = ['one', 'cols2', 'cols3', 'one2', 'grid4'];

/** @param {string} dataDir @param {string} id */
const fileOf = (dataDir, id) => path.join(dataDir, 'tabs', `${id}.layout.json`);

/** The key of a tab in a part, or null for an empty part. Extra fields and wrong values are dropped. @param {any} k */
function cleanKey(k) {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  /** @type {any} */
  const out = {};
  if (typeof k.sid === 'string' && k.sid.length <= 80) out.sid = k.sid;
  if (typeof k.kind === 'string' && /^[\w:.-]{1,64}$/.test(k.kind)) out.kind = k.kind;
  if (typeof k.url === 'string' && k.url.length <= 2048) out.url = k.url;
  if (Number.isInteger(k.n) && k.n >= 0 && k.n < 100) out.n = k.n;
  return out.kind ? out : null;
}

/** A layout from the file or from the window; a wrong one gives null (the window opens in the single-part layout). @param {any} raw */
function clean(raw) {
  if (!raw || typeof raw !== 'object' || !KINDS.includes(raw.kind)) return null;
  if (raw.kind === 'one') return { v: 1, kind: 'one' };
  const fr = Array.isArray(raw.fr) ? raw.fr.filter((/** @type {any} */ v) => typeof v === 'number' && v >= 0.15 && v <= 0.85).slice(0, 2) : [];
  const parts = Array.isArray(raw.parts) ? raw.parts.slice(0, 4).map(cleanKey) : [];
  const focus = Number.isInteger(raw.focus) && raw.focus >= 0 && raw.focus < 4 ? raw.focus : 0;
  return { v: 1, kind: raw.kind, fr, parts, focus };
}

let registered = false;

/** Once per process (from settings.register). @param {{ dataDir: string, log: (m: string) => void }} c */
function register(c) {
  if (registered) return;
  registered = true;
  // The window's project is determined by the window, not by a word from the page: a window cannot read or overwrite another project.
  const projectOf = (/** @type {Electron.WebContents} */ wc) => require('./project-window').projectOf(wc);
  serveProjects('layout:get', (e) => {
    if (!sender.allowed(e, 'layout:get')) return sender.refused();
    const p = projectOf(e.sender);
    if (!p) return null;
    const file = fileOf(c.dataDir, p.id);
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
    try { return clean(JSON.parse(text)); } catch (err) { c.log(`раскладка ${p.id}: файл не читается (${err}) — окно откроется в «Одна»`); return null; }
  });
  serveProjects('layout:set', (e, data) => {
    if (!sender.allowed(e, 'layout:set')) return sender.refused();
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
      try { fs.rmSync(tmp, { force: true }); } catch {}
      c.log(`раскладка ${p.id}: не сохранена: ${err}`);
      return { error: String(err) };
    }
  });
}

module.exports = { register, clean };
