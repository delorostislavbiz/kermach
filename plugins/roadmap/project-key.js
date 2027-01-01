// @ts-check
'use strict';
/**
 * The name under which the program keeps what it knows of a project: launch records, consents, results, answers. One folder can be
 * written in more than one way (a short name on Windows, a junction, a link), and git writes the full path into a copy of
 * the project, so the name is the real path of the folder. Before it was the path as it was written: what is kept under
 * such a name is found here too, and it goes over to the new name with the first write.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WIN = process.platform === 'win32';
/** How long an answer of the disk is good, ms: a name is asked for once per card. */
const FRESH_MS = 5000;
const HEAD_MAX = 4096;

/** The path as it is written, the name a project had before. On Windows without case. @param {string} project */
const asWritten = (project) => (WIN ? path.resolve(project).toLowerCase() : path.resolve(project));

/** @type {Map<string, { until: number, key: string }>} */
const known = new Map();

/** The name of a project. @param {string} project @returns {string} */
function keyOf(project) {
  const as = asWritten(project);
  // A server that is off holds the call for 21 seconds, and with it all the windows.
  if (WIN && as.startsWith('\\\\')) return as;
  const had = known.get(as);
  const from = Date.now();
  if (had && from < had.until) return had.key;
  let key = had ? had.key : as;
  let fresh = 0;
  try {
    // Only the native one gives the long name in place of a short one.
    const real = fs.realpathSync.native(as);
    key = WIN ? real.toLowerCase() : real;
    fresh = FRESH_MS;
  } catch { /* the folder is not there: the last answer stands, or the path as it is written */ }
  const now = Date.now();
  // A disk that answers slowly is asked less often.
  known.set(as, { until: now + Math.max(fresh, (now - from) * 20), key });
  return key;
}

/** Whether both paths are the same folder; an empty one is none. @param {unknown} a @param {unknown} b */
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && !!a && !!b && (asWritten(a) === asWritten(b) || keyOf(a) === keyOf(b));

/**
 * The folder the file .git names, by the one line that git writes there. Whoever needs that folder asks here.
 * @param {string} project @returns {string} '' if it names none; throws if .git is a folder or is not there
 */
function named(project) {
  const m = /^gitdir:\s*(.+?)\s*$/.exec(fs.readFileSync(path.join(project, '.git'), 'utf8'));
  return m ? m[1] : '';
}

/**
 * The main folder of the project, if this one is a copy of it (a work tree): there .git is a file with the line "gitdir: <project>/.git/worktrees/<name>". '' for no copy.
 * @param {string} project @returns {string}
 */
function mainOf(project) {
  try {
    const m = /^(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(named(project));
    return m ? path.resolve(project, m[1]) : '';
  } catch { return ''; /* .git is a folder, or there is none */ }
}

/**
 * Git knows this folder as the copy its file .git says it is. A folder from elsewhere may name any project there, so the consent given for that project needs this too.
 * @param {string} project
 */
function linked(project) {
  try {
    const to = named(project);
    const own = path.resolve(project, to);
    return !!to && same(path.dirname(path.resolve(own, fs.readFileSync(path.join(own, 'gitdir'), 'utf8').trim())), project);
  } catch { return false; }
}

// ── Records by project in one object: { <name>: ... } ──

/** The names in this object under which something of the project is kept, the present name last. @param {unknown} all @param {string} project @returns {string[]} */
function namesIn(all, project) {
  if (!all || typeof all !== 'object') return [];
  const key = keyOf(project);
  const former = Object.keys(all).filter((k) => k !== key && path.isAbsolute(k) && same(k, project));
  return Object.hasOwn(all, key) ? [...former, key] : former;
}

/** When a launch record began, 0 if it does not say. @param {any} v */
const when = (v) => Number(v && (v.started || v.at)) || 0;

/** The records of the project by card, { t1: ... }; of two records of a card the one that began later. @param {any} all @param {string} project @returns {Record<string, any>} */
function recsIn(all, project) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const name of namesIn(all, project)) {
    const mine = all[name];
    if (!mine || typeof mine !== 'object') continue;
    for (const [id, v] of Object.entries(mine)) if (!Object.hasOwn(out, id) || when(v) >= when(out[id])) out[id] = v;
  }
  return out;
}

/**
 * What the window has kept of the project under its former names goes over to the present one; null if there is nothing to move.
 * @param {any} bag @param {string} project @param {{ byCard: string[], single: string[] }} what single: one record or a mark for the project
 * @returns {any}
 */
function moved(bag, project, what) {
  if (!bag || typeof bag !== 'object') return null;
  const key = keyOf(project);
  /** @type {any} */
  const out = { ...bag };
  let any = false;
  for (const name of [...what.byCard, ...what.single]) {
    const names = namesIn(bag[name], project);
    if (!names.some((n) => n !== key)) continue;
    any = true;
    const all = { ...bag[name] };
    for (const n of names) delete all[n];
    all[key] = what.byCard.includes(name) ? recsIn(bag[name], project) : names.map((n) => bag[name][n]).reduce((a, b) => (when(b) >= when(a) ? b : a));
    out[name] = all;
  }
  return any ? out : null;
}

/**
 * The names under which a fingerprint of the project may have been made: the present one and the former ones, as they stand beside the fingerprints.
 * @param {Record<string, { where?: string }>} items where: "<path of the project>|<card>" @param {string} project @returns {string[]}
 */
function namesBeside(items, project) {
  const paths = new Set(Object.values(items).map((x) => String((x && x.where) || '').replace(/[|][^|]*$/, '')));
  return [...new Set([keyOf(project), asWritten(project), ...[...paths].filter((p) => path.isAbsolute(p) && same(p, project)).map(asWritten)])];
}

// ── Files by project in a folder: <the beginning of the sha1 of the name>.json, with the name inside ──

/** @param {string} key */
const hashOf = (key) => crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
/** The name of the files kept for a project. @param {string} project */
const nameOf = (project) => hashOf(keyOf(project));

/** Of which project a file is; a name of a file is of one project for good. @type {Map<string, string>} */
const heads = new Map();
/** @param {string} file */
function headOf(file) {
  const had = heads.get(file);
  if (had) return had;
  let fd = -1;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(HEAD_MAX);
    const m = /"project"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(buf.toString('utf8', 0, fs.readSync(fd, buf, 0, HEAD_MAX, 0)));
    const name = m ? JSON.parse(m[1]) : '';
    if (hashOf(name) !== path.basename(file, '.json')) return '';
    heads.set(file, name);
    return name;
  } catch { return ''; /* it is being replaced, or it is damaged: nobody knows whose it is */ } finally { if (fd >= 0) fs.closeSync(fd); }
}

/** The files of the project in the folder that were kept under its former names. @param {string} dir @param {string} project @returns {string[]} */
function formerFiles(dir, project) {
  /** @type {string[]} */
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const own = `${nameOf(project)}.json`;
  return names.filter((n) => n !== own && /^[0-9a-f]{16}\.json$/.test(n)).map((n) => path.join(dir, n)).filter((f) => same(headOf(f), project));
}

/** What was in these files is in the present one by now. @param {string[]} files */
function drop(files) {
  for (const f of files) fs.rmSync(f, { force: true, recursive: true, maxRetries: 5, retryDelay: 20 });
}

module.exports = { keyOf, asWritten, same, mainOf, linked, when, namesIn, recsIn, moved, namesBeside, hashOf, nameOf, formerFiles, drop };
