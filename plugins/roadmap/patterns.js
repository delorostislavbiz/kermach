// @ts-check
// Pattern candidates (t1003, plan t845 step 2): 3+ d<N> records about one cause. The program only marks "looks like a pattern",
// the text is written by an agent from the "Collect a pattern" card, a person approves (the person's word 14.10: "I approve a pattern").
// The measure is a "star" around record X: X itself, the cards in its repeats and the records marked "similar to X" (prompt.alikeNotes, t835).
// A chain of marks is not followed: on board t585 it stretches over 10 records and mixes two causes (spikes\t845-patterns\clusters-t585-detail.txt).
// The second sign is one "Error text:" on 3+ records, even without "similar" marks.
// It only reads the board. The approval (t1004, plan t845 section 4) is a sha1 fingerprint of the pattern text in <dataDir>\approved.json, the plugin data folder:
// approved: in the header may be written by an agent too, but the fingerprint is written only by the window button (approve). If the text is edited after approval, the sha1 does not match and the pattern waits again.
// The key is the sha1 itself, without the project path (t1018): renaming a folder does not remove the approval. The file is shared by all projects: the same text is approved in each.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const board = require('./board');

/** How many records about one cause are needed to suggest a pattern (the person's word 14.10; t845, question 3). */
const PATTERN_MIN = 3;
/** The type of a pattern record (t1002 adds it to board.DTYPES). */
const PATTERN = 'паттерн';

/** A list from a header field: after t1002 it is a record field (from is a list, pattern is a string), before that d.extra. @param {any} d @param {string} key @returns {string[]} */
function field(d, key) {
  // An empty record field is not an answer: every record after t1002 has from: [], and the value could have come in extra.
  if (Array.isArray(d[key]) && d[key].length) return d[key];
  if (typeof d[key] === 'string' && d[key].trim()) return [d[key].trim()];
  const v = d.extra && typeof d.extra[key] === 'string' ? d.extra[key].trim() : '';
  const m = /^\[(.*)\]$/.exec(v);
  return (m ? m[1] : v).split(',').map((s) => s.trim()).filter(Boolean);
}

/** Error text without case and extra spaces; shorter than 8 characters is not a sign. @param {string} text */
function errorOf(text) {
  const l = String(text || '').split(/\r?\n/).find((x) => x.startsWith(board.ERROR_LINE));
  const e = l ? l.slice(board.ERROR_LINE.length).trim().toLowerCase().replace(/\s+/g, ' ') : '';
  return e.length >= 8 ? e : '';
}

/**
 * A pattern candidate: id is record X around which the "star" is built (for a shared error, the oldest of the group);
 * members are the other records about this cause; repeats are the cards where cause X was found again; n = 1 + repeats + members;
 * by is how it was found: alike is "similar to X" marks, error is one "Error text:".
 * @typedef {{ id: string, n: number, members: string[], repeats: string[], by: Array<'alike' | 'error'>, error: string }} Candidate
 */

/**
 * Board candidates, larger n first. Not taken: cancelled, "wrong" (wrong), agreements, patterns, records from the from of
 * active patterns. A center whose pattern field is set to "no" (the person pressed "not a pattern") is not suggested.
 * alike is a ready prompt.alikeNotes(b.decisions): the window already counts it (main.js, b.alikeD); if missing, we count it ourselves.
 * @param {import('./board').Board} b @param {Record<string, string>} [alike] @returns {Candidate[]}
 */
function candidates(b, alike) {
  const al = alike || require('./prompt').alikeNotes(b.decisions);
  /** @type {Set<string>} records already gathered into a pattern */
  const used = new Set();
  for (const d of b.decisions) if (d.type === PATTERN && !d.cancelled) for (const id of field(d, 'from')) used.add(id);
  const ok = new Map(b.decisions.filter((d) => !d.cancelled && !(d.wrong && d.wrong.length) && d.type !== 'договорённость' && d.type !== PATTERN && d.type !== 'заметка' && !board.section(d) && !used.has(d.id))
    .map((d) => [d.id, d]));
  /** @type {Map<string, Set<string>>} center → records */
  const star = new Map();
  for (const [y, x] of Object.entries(al)) {
    if (!ok.has(x) || !ok.has(y)) continue;
    if (!star.has(x)) star.set(x, new Set());
    /** @type {Set<string>} */ (star.get(x)).add(y);
  }
  /** @type {Map<string, Set<'alike' | 'error'>>} */
  const by = new Map([...star.keys()].map((x) => [x, new Set(['alike'])]));
  /** @type {Map<string, string>} */
  const err = new Map();
  /** @type {Map<string, string[]>} error → records by ascending number */
  const byErr = new Map();
  for (const d of [...ok.values()].sort((p, q) => p.num - q.num)) { const e = errorOf(d.text); if (e) byErr.set(e, [...(byErr.get(e) || []), d.id]); }
  for (const [e, ids] of byErr) {
    if (ids.length < PATTERN_MIN) continue;
    // The group touches a "star": take its center (the largest) as the center, otherwise two candidates about one cause appear. If none, the oldest record.
    const hub = ids.map((i) => [...star].find(([x, ys]) => x === i || ys.has(i))).filter((s) => !!s).sort((p, q) => q[1].size - p[1].size)[0];
    const x = hub ? hub[0] : ids[0];
    const rest = ids.filter((i) => i !== x);
    if (!star.has(x)) star.set(x, new Set());
    for (const y of rest) /** @type {Set<string>} */ (star.get(x)).add(y);
    if (!by.has(x)) by.set(x, new Set());
    /** @type {Set<'alike' | 'error'>} */ (by.get(x)).add('error');
    err.set(x, e);
  }
  // A repeat of the same cause is written to repeats of the old record (t933): a record without "similar" marks may also have 3+ findings.
  for (const d of ok.values()) if (d.repeats.length && !star.has(d.id)) star.set(d.id, new Set());
  /** @type {Candidate[]} */
  const out = [];
  for (const [x, ys] of star) {
    const d = /** @type {import('./board').Decision} */ (ok.get(x));
    if (field(d, 'pattern').join(',').toLowerCase() === 'нет') continue;
    const n = 1 + d.repeats.length + ys.size;
    if (n < PATTERN_MIN) continue;
    const members = [...ys].sort((p, q) => Number(p.slice(1)) - Number(q.slice(1)));
    out.push({ id: x, n, members, repeats: [...d.repeats], by: [...(by.get(x) || [])], error: err.get(x) || '' });
  }
  return out.sort((p, q) => q.n - p.n || Number(p.id.slice(1)) - Number(q.id.slice(1)));
}

/** The approvals file in the plugin data folder (next to known\). */
const APPROVED = 'approved.json';
/** If larger, the file is not read: it holds tens of approvals, a megabyte is not our file. */
const APPROVED_MAX = 1024 * 1024;
/** How many approved patterns go into part 6 (plan t845, section 5). */
const PATTERN_LIMIT = 5;
/** @param {string} dataDir */
const approvedFile = (dataDir) => path.join(dataDir, APPROVED);
/** Where it was approved, for the person, not a key: the project path and the number. @param {string} project @param {string} id */
const whereOf = (project, id) => `${path.resolve(project)}|${id}`;
/** The local day YYYY-MM-DD. @param {number} now */
const dayStr = (now) => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** The fingerprint of the approved: title, text, "Portable conclusion" and from. The header is not taken: the button writes approved: into it itself. @param {import('./board').Decision} d */
function sha(d) {
  return crypto.createHash('sha1').update([d.title, d.text, d.portable || '', field(d, 'from').join(',')].join('\n')).digest('hex');
}

/**
 * An approval: at is the day of the first approval, where is where it was approved (whereOf), for the person: the same text in two projects is one record, both places.
 * @typedef {{ at: string, where: string[] }} Approval
 */
/**
 * Approvals: sha1 → Approval. The old form before t1018, "path|dN" → { sha1, at }, is read as the new one, without loss: the file is rewritten only by approve.
 * No file means empty; a broken file is an error. @param {string} dataDir @returns {Record<string, Approval>}
 */
function readApproved(dataDir) {
  const f = approvedFile(dataDir);
  let st;
  try { st = fs.statSync(f); } catch (e) { if (e && /** @type {any} */ (e).code === 'ENOENT') return {}; throw e; }
  if (!st.isFile()) throw new Error(`${f} — не файл`);
  if (st.size > APPROVED_MAX) throw new Error(`${f} больше ${APPROVED_MAX} байт`);
  const o = JSON.parse(fs.readFileSync(f, 'utf8'));
  const raw = o && o.items && typeof o.items === 'object' && !Array.isArray(o.items) ? o.items : {};
  /** @type {Record<string, Approval>} */
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    const old = typeof v.sha1 === 'string' && k.includes('|');
    const sha1 = old ? v.sha1 : k;
    if (!/^[0-9a-f]{40}$/.test(sha1)) continue;
    const e = out[sha1] || (out[sha1] = { at: typeof v.at === 'string' ? v.at : '', where: [] });
    for (const w of old ? [k] : Array.isArray(v.where) ? v.where.map(String) : []) if (!e.where.includes(w)) e.where.push(w);
  }
  return out;
}

/**
 * "Approve" (the window button, t1005): remember the fingerprint of the text of pattern d. The window sets the approved: header itself, through board.update.
 * Written through a temp file: an interrupted write does not spoil earlier approvals. @param {string} dataDir @param {string} project
 * @param {import('./board').Decision} d @param {number} [now] @returns {{ sha1: string, at: string }}
 */
function approve(dataDir, project, d, now = Date.now()) {
  if (d.type !== PATTERN) throw new Error(`${d.id} — не паттерн`);
  const items = readApproved(dataDir);
  const sha1 = sha(d);
  // The same text is already approved in another project: add the place, leave the first day.
  const e = items[sha1] || (items[sha1] = { at: dayStr(now), where: [] });
  const w = whereOf(project, d.id);
  if (!e.where.includes(w)) e.where.push(w);
  fs.mkdirSync(dataDir, { recursive: true });
  const f = approvedFile(dataDir), tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ items }, null, 1) + '\n', 'utf8');
  fs.renameSync(tmp, f);
  return { sha1, ...e };
}

/**
 * Patterns for the agent task (t1004). Approved: type pattern, not cancelled, without wrong, term not expired, approved is a date, the text sha1 matches approved.json.
 * shown is up to PATTERN_LIMIT approved ones by number, more is how many did not fit. hide is what is not fed to parts 5 and 6 as a record: all patterns
 * (an unapproved one is not fed at all) and the records from the from of approved ones, which the pattern replaces. skipped is why, for "Skipped".
 * If there is no dataDir or approved.json is unreadable, there are no approved ones and error is the cause.
 * @param {string | undefined} dataDir @param {string} project @param {import('./board').Board} b @param {number} [now]
 */
function served(dataDir, project, b, now = Date.now()) {
  const today = dayStr(now);
  /** @type {Record<string, Approval>} */
  let items = {};
  let error = '';
  if (dataDir) { try { items = readApproved(dataDir); } catch (e) { error = e instanceof Error ? e.message : String(e); } }
  /** @type {import('./board').Decision[]} */
  const ok = [];
  /** @type {Map<string, string>} */
  const why = new Map();
  for (const d of b.decisions) {
    if (d.type !== PATTERN) continue;
    const e = items[sha(d)];
    const live = !d.cancelled && !(d.wrong && d.wrong.length) && !(d.until && d.until < today);
    if (live && d.approved && e) ok.push(d);
    // There is no fingerprint but approved: is set: it was edited after approval or an agent wrote it without the button: sha1 cannot tell them apart, so the cause names both.
    else why.set(d.id, !live ? 'паттерн не действует' : !d.approved ? 'паттерн не утверждён человеком' : 'паттерн не утверждён кнопкой или правлен после утверждения — ждёт человека');
  }
  for (const p of ok) for (const id of field(p, 'from')) if (!why.has(id) && !ok.some((x) => x.id === id)) why.set(id, `в паттерне ${p.id}`);
  for (const p of ok) why.set(p.id, 'утверждённый паттерн — строкой «Паттерн» в начале части 6');
  // all is every approved one, without a slice (the shared base t1006 took it, removed in t1685).
  return { all: ok, shown: ok.slice(0, PATTERN_LIMIT), more: Math.max(0, ok.length - PATTERN_LIMIT), hide: new Set(why.keys()),
    skipped: [...why].map(([id, w]) => ({ id, why: w })), error };
}

module.exports = { PATTERN_MIN, PATTERN, PATTERN_LIMIT, APPROVED, candidates, errorOf, sha, approvedFile, approve, served };
