// @ts-check
'use strict';
/**
 * A "done" that was accepted (ok in the records of check-close.js) and is no longer in the file of the card. Git may have taken it away: another
 * branch, a stash; it comes back with the same text, and the decision about it still holds. Or somebody has taken the card back into work, and
 * then the next "done" is another one, even with the old "closed". The record keeps such decisions in the list past, the older first.
 * What tells the two apart is the text the file got instead. Its names as git names a text (blobs) are kept at once, and sure() asks git for them:
 * a text git has in store was put there by git. A text it does not know was written by a hand, perhaps into the card of another branch, before
 * the program saw that one. Then the last commit tells: if the "done" is not in it, but git has it elsewhere, git has taken it away (moved).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fullGit } = require('../../dist/main/find-program');
const board = require('./board.js');

/** So many decisions of one card are kept: one for a branch. */
const MAX = 20;
/** The file may have changed while git was asked. */
const ROUNDS = 3;
/** Git goes through all of its commits: in a very big project it is not waited for longer, ms. */
const HISTORY_MS = 10000;

/**
 * @typedef {{ by: string, line: string, closed: string, at: string }} Ok
 * @typedef {Ok & { blobs?: string[] }} Past blobs: git has not been asked yet, and the decision does not count until then
 * @typedef {{ ok?: Ok, past?: Past[] }} Kept
 * @typedef {{ card: any, blobs: string[] }} Now the card as it is on the disk; null if there is none or it cannot be read
 */

/** @param {Ok | undefined} ok @param {{ closed?: string, check_run?: string }} c */
const fits = (ok, c) => !!ok && ok.closed === (c.closed || '') && (ok.by === 'person' || ok.line === (c.check_run || ''));

/** The decision about the "done" that stands in the card. @param {Kept | undefined} r @param {{ closed?: string, check_run?: string }} c @returns {Ok | undefined} */
const okOf = (r, c) => (!r ? undefined : fits(r.ok, c) ? r.ok : (r.past || []).findLast((x) => !x.blobs && fits(x, c)));

/** The names git may have for the text: it may keep other ends of lines than the file has, and there are two kinds of names. @param {Buffer} text */
function namesOf(text) {
  const lf = Buffer.from(text.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return (lf.length === text.length ? [text] : [text, lf]).flatMap((t) => ['sha1', 'sha256'].map((kind) => crypto.createHash(kind).update(`blob ${t.length}\0`).update(t).digest('hex')));
}

/** @param {string} project @param {string} id @returns {Now} */
function nowOf(project, id) {
  try {
    const { file } = board.oneCard(project, id) || {};
    if (!file) return { card: null, blobs: [] };
    // The card is read after its text: a "done" that has come back meanwhile is seen.
    const blobs = namesOf(fs.readFileSync(path.join(board.root(project), file)));
    return { card: board.oneCard(project, id), blobs };
  } catch { return { card: null, blobs: [] }; }
}

/**
 * The record when what was accepted is not in the card any more. The same "closed" in a card that is not done: it was taken back into work, and
 * the decision is over. A card that is gone has no text to ask git about, and its file can only come back whole.
 * @template {Kept} R @param {R} r @param {Now} now @returns {R}
 */
function away(r, now) {
  const { ok, past, ...rest } = r;
  const c = now.card;
  const over = (/** @type {Ok} */ x) => !!c && c.status !== 'готово' && x.closed === (c.closed || '');
  const list = (past || []).filter((x) => !over(x) && !(ok && x.closed === ok.closed && x.line === ok.line && x.by === ok.by));
  if (ok && !over(ok)) list.push(c ? { ...ok, blobs: now.blobs } : ok);
  return /** @type {R} */ ({ ...rest, ...(list.length ? { past: list.slice(-MAX) } : {}) });
}

/** The record with a decision about the "done" that stands in the card now; the one before it goes into the list. @template {Kept} R @param {R} r @param {Ok} ok @param {() => Now} now @returns {R} */
function put(r, ok, now) {
  const { past, ...rest } = r.ok && r.ok.closed !== ok.closed ? away(r, now()) : r;
  const list = (past || []).filter((x) => x.closed !== ok.closed);
  return /** @type {R} */ ({ ...rest, ok: { by: ok.by, line: ok.line, closed: ok.closed, at: ok.at }, ...(list.length ? { past: list } : {}) });
}

/** The record without any decision about this "done". @template {Kept} R @param {R} r @param {string} closed @returns {R} */
function drop(r, closed) {
  const { ok, past, ...rest } = r;
  const list = (past || []).filter((x) => x.closed !== closed);
  return /** @type {R} */ ({ ...rest, ...(ok && ok.closed !== closed ? { ok } : {}), ...(list.length ? { past: list } : {}) });
}

/** What git answers; nothing if there is no git here or no such thing in it, null if it has not answered. @param {string} project @param {string[]} args @param {string[]} lines what it is asked about @param {number} [timeout] @returns {Promise<Buffer | null>} */
const ask = (project, args, lines, timeout = 30000) => new Promise((resolve) => {
  const [file, a] = fullGit('git', args);
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' };
  const c = execFile(file, a, { cwd: project, env, windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' }, (e, so) => {
    if (e) resolve(e.code === 128 || /** @type {any} */ (e).code === 'ENOENT' ? Buffer.alloc(0) : null);
    else resolve(so);
  });
  if (c.stdin) { c.stdin.on('error', () => { /* its end says it */ }); c.stdin.end(lines.map((l) => `${l}\n`).join('')); }
});

/** Which of the texts git has in store, null if it has not answered. @param {string} project @param {string[]} names @returns {Promise<Set<string> | null>} */
async function known(project, names) {
  const so = await ask(project, ['cat-file', '--batch-check=%(objectname)'], names);
  return so && new Set(String(so).split('\n').map((l) => l.trim()).filter((l) => !l.includes(' ')));
}

/** The time of "closed" in each of the texts git has under these names; null if it has not answered. @param {string} project @param {string[]} names @returns {Promise<string[] | null>} */
async function closedIn(project, names) {
  const so = await ask(project, ['cat-file', '--batch'], names);
  if (!so) return null;
  /** @type {string[]} */
  const out = [];
  for (let at = 0; at < so.length;) {
    const end = so.indexOf(10, at);
    // "<name> blob <size>", the text and an end of line; of what git does not have, "<name> missing".
    const size = / blob (\d+)$/.exec(so.toString('latin1', at, end));
    at = end + 1;
    if (!size) continue;
    const { head } = board.parse(so.toString('utf8', at, at + Number(size[1])));
    out.push(((head || []).find((h) => h.key === 'closed') || { value: '' }).value);
    at += Number(size[1]) + 1;
  }
  return out;
}

/**
 * Git has moved away from this "done": the last commit of the branch is without it, and another commit or a stash has it. A card that was taken back
 * into work by a hand has it in the last commit, or git has never had it. null if git has not answered about the last commit.
 * @param {string} project @param {string} id @param {string} closed @returns {Promise<boolean | null>}
 */
async function moved(project, id, closed) {
  if (!closed) return false;
  let name = `${id}.md`;
  // The number in the name may have zeros before it.
  try { name = (board.oneCard(project, id) || {}).file || name; } catch { /* two files of one number, or no board */ }
  const file = `${board.DIR.replace(/\\/g, '/')}/${name}`;
  const last = await closedIn(project, [`HEAD:./${file}`]);
  if (!last) return null;
  if (last.includes(closed)) return false;
  // -m: a stash is a merge; --reflog: a commit may be on no branch after a reset.
  const all = await ask(project, ['log', '--all', '--reflog', '-m', '--raw', '--no-abbrev', '--no-renames', '--format=', '--', file], [], HISTORY_MS);
  // The last commit is not of this "done", and that is the greater part of the answer.
  if (!all) return true;
  const texts = await closedIn(project, [...new Set([...String(all).matchAll(/^:\d+ \d+ [0-9a-f]+ ([0-9a-f]*[1-9a-f][0-9a-f]*) /gm)].map((m) => m[1]))]);
  return !texts || texts.includes(closed);
}

/** The questions to git that go now. @type {Map<string, Promise<void>>} */
const asking = new Map();

/**
 * Asks git about the decisions that wait for it: the ones it confirms count from now on, the others are over.
 * @param {{ read: () => { cards: Record<string, Kept> }, change: (fn: (cards: Record<string, Kept>) => Record<string, Kept>) => void }} store @param {string} project
 */
function sure(store, project) {
  const waiting = () => Object.entries(store.read().cards).filter(([, r]) => (r.past || []).some((x) => x.blobs));
  const round = async () => {
    for (let left = ROUNDS; left > 0; left--) {
      const names = [...new Set(waiting().flatMap(([, r]) => (r.past || []).flatMap((x) => x.blobs || [])))];
      const has = waiting().length ? await known(project, names) : null;
      if (!has) return;
      const asked = new Set(names);
      /** What git says of the "done" whose card has a text it does not know. @type {Map<string, boolean | null>} */
      const gone = new Map();
      const nameOf = (/** @type {string} */ id, /** @type {Ok} */ x) => `${id} ${x.closed}`;
      for (const [id, r] of waiting()) {
        for (const x of r.past || []) {
          if (!x.blobs || x.blobs.some((b) => has.has(b)) || !x.blobs.every((b) => asked.has(b)) || gone.has(nameOf(id, x))) continue;
          gone.set(nameOf(id, x), await moved(project, id, x.closed));
        }
      }
      store.change((cards) => Object.fromEntries(Object.entries(cards).filter(([, r]) => (r.past || []).some((x) => x.blobs)).map(([id, r]) => {
        const { past = [], ...rest } = r;
        /** @type {Now | undefined} */
        let now;
        const list = past.flatMap((x) => {
          // Written while git was asked: it is for the next round.
          if (!x.blobs || (x.blobs.length && !x.blobs.some((b) => asked.has(b)))) return [x];
          const { blobs, ...ok } = x;
          const byGit = blobs.some((b) => has.has(b)) || gone.get(nameOf(id, x));
          if (byGit) return [ok];
          if (byGit === null) return [x];
          now = now || nowOf(project, id);
          // The file has another text by now: perhaps git was not ready with it, or the "done" is back and git has the text of before only now.
          if (left === 1 || !now.card || now.blobs[0] === blobs[0]) return [];
          return fits(ok, now.card) ? [x] : now.card.status !== 'готово' ? [{ ...ok, blobs: now.blobs }] : [];
        });
        return [id, { ...rest, ...(list.length ? { past: list } : {}) }];
      })));
    }
  };
  const before = asking.get(project);
  if (!before && !waiting().length) return Promise.resolve();
  // The disk may refuse: they wait on.
  const job = (before || Promise.resolve()).then(round).catch(() => {});
  asking.set(project, job);
  void job.then(() => { if (asking.get(project) === job) asking.delete(project); });
  return job;
}

module.exports = { fits, okOf, nowOf, away, put, drop, sure };
