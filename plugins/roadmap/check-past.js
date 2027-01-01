// @ts-check
'use strict';
/**
 * A "done" that was accepted (ok in the records of check-close.js) and is no longer in the file of the card. Git may have taken it away: another
 * branch, a stash; it comes back with the same text, and the decision about it still holds. Or somebody has taken the card back into work, and
 * then the next "done" is another one, even with the old "closed". The record keeps such decisions in the lists past and back, the older first.
 * What tells the two apart is the text the file got instead. Its names as git names a text (blobs) are kept at once, and sure() asks git for them:
 * a text git has in store was put there by git. A text it does not know was written by a hand, perhaps into the card of another branch, before
 * the program saw that one. Then the last commit tells: if the "done" is not in it, but git has it elsewhere, git has taken it away (moved).
 * A card taken back into work on one branch is still done on the others. Such a decision goes into the list back and does not count. When the
 * card is "done" with the same "closed" again, git is asked where that has come from (home): the decision counts again if HEAD was at another
 * text of the card since then and is at the old "done" now.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fullGit, gitNear, isUntrusted } = require('../../dist/main/find-program');
const board = require('./board.js');

/** So many decisions of one card are kept in a list: one for a branch. */
const MAX = 20;
/** The file may have changed while git was asked. */
const ROUNDS = 3;
/** Git goes through all of its commits: in a very big project it is not waited for longer, ms. */
const HISTORY_MS = 10000;
/** So many last moves of HEAD are looked at. */
const MOVES = 1000;
/** Git writes the files first and moves HEAD after them: it is asked so many times, ms apart, and up to HOLDS times while it holds its index. */
const TIMES = 5, HOLDS = 100;
const pauseMs = () => Number(process.env.KERMACH_GIT_READY_MS) || 300;
/** So many texts or folders go in one question. */
const PART = 200;
/** The folder of the board as git writes it. */
const DIR = board.DIR.split(path.sep).join('/');

/**
 * @typedef {{ by: string, line: string, closed: string, at: string }} Ok
 * @typedef {Ok & { blobs?: string[] }} Past blobs: git has not been asked yet, and the decision does not count until then
 * @typedef {Ok & { left: number, head?: string, moves?: number, here?: boolean }} Back left: when the card was last seen in work with the same "closed", ms; head: the commit git was at then, '' if there is none; moves: how many moves of HEAD git knew of; here: a "done" with the same "closed" is in the file, and git is to be asked
 * @typedef {{ ok?: Ok, past?: Past[], back?: Back[] }} Kept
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

/** @param {string} project @param {string} id @param {{ file: string, lang: string }} [at] from a board that was just read: without it the whole folder is looked through for the file of the card @returns {Now} */
function nowOf(project, id, at) {
  try {
    if (at) {
      const full = path.join(board.root(project), at.file);
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      if (st && st.isFile() && st.size <= board.MAX_SIZE) {
        const text = fs.readFileSync(full);
        return { card: board.cardOf(at.file, text.toString('utf8'), at.lang), blobs: namesOf(text) };
      }
    }
    const { file } = board.oneCard(project, id) || {};
    if (!file) return { card: null, blobs: [] };
    // The card is read after its text: a "done" that has come back meanwhile is seen.
    const blobs = namesOf(fs.readFileSync(path.join(board.root(project), file)));
    return { card: board.oneCard(project, id), blobs };
  } catch { return { card: null, blobs: [] }; }
}

/** The files of the cards by their numbers: the number in a name may have zeros before it. The folder is looked through once for all of them. @param {string} project @returns {(id: string) => string} */
function filesOf(project) {
  /** @type {Map<string, string>} */
  const files = new Map();
  try { for (const n of fs.readdirSync(board.root(project))) { const m = /^t(\d+)\.md$/.exec(n); if (m) files.set(`t${Number(m[1])}`, n); } } catch { /* no board */ }
  return (id) => files.get(id) || `${id}.md`;
}

/** The same for many cards at once. @param {string} project @returns {(id: string) => Now} */
function reader(project) {
  const fileOf = filesOf(project), lang = board.boardLang(project);
  return (id) => nowOf(project, id, { file: fileOf(id), lang });
}

const alike = (/** @type {Ok} */ a, /** @type {Ok} */ b) => a.closed === b.closed && a.line === b.line && a.by === b.by;
/** @param {Ok} x @returns {Ok} */
const bare = ({ by, line, closed, at }) => ({ by, line, closed, at });
/** @param {Past[]} past @param {Back[]} back @returns {{ past?: Past[], back?: Back[] }} */
const lists = (past, back) => ({ ...(past.length ? { past: past.slice(-MAX) } : {}), ...(back.length ? { back: back.slice(-MAX) } : {}) });

/**
 * The record when what was accepted is not in the card any more. The same "closed" in a card that is not done: it was taken back into work, and
 * the decision does not count. A card that is gone has no text to ask git about, and its file can only come back whole.
 * @template {Kept} R @param {R} r @param {Now} now @returns {R}
 */
function away(r, now) {
  const { ok, past = [], back = [], ...rest } = r;
  const c = now.card, left = Date.now();
  const over = (/** @type {Ok} */ x) => !!c && c.status !== 'готово' && x.closed === (c.closed || '');
  /** @type {Past[]} */
  const all = past.filter((x) => !(ok && alike(x, ok)));
  if (ok) all.push(c ? { ...ok, blobs: now.blobs } : ok);
  const gone = all.filter(over).map((x) => ({ ...bare(x), left }));
  const kept = back.filter((x) => !all.some((y) => alike(x, y))).map((x) => (over(x) ? { ...bare(x), left } : x));
  return /** @type {R} */ ({ ...rest, ...lists(all.filter((x) => !over(x)), [...kept, ...gone]) });
}

/** The card is in work with the "closed" of a decision in back, and that is newer than what is kept of it. @param {Kept} r @param {{ closed?: string }} c @param {number} [at] when its file was written */
const again = (r, c, at = 0) => (r.back || []).some((x) => x.closed === (c.closed || '') && (!!x.here || (at > x.left && at <= Date.now())));

/** The "done" in the card may be one of back, and git has not been asked. @param {Kept | undefined} r @param {{ closed?: string, check_run?: string }} c */
const due = (r, c) => !!r && (r.back || []).some((x) => !x.here && fits(x, c));

/** Git is to be asked about it. @template {Kept} R @param {R} r @param {{ closed?: string, check_run?: string }} c @returns {R} */
const here = (r, c) => ({ ...r, ...(r.back ? { back: r.back.map((x) => (fits(x, c) ? { ...x, here: true } : x)) } : {}) });

/** The record with a decision about the "done" that stands in the card now; the one before it goes into the list. @template {Kept} R @param {R} r @param {Ok} ok @param {() => Now} now @returns {R} */
function put(r, ok, now) {
  const { past = [], back = [], ...rest } = r.ok && r.ok.closed !== ok.closed ? away(r, now()) : r;
  const other = (/** @type {Ok} */ x) => x.closed !== ok.closed;
  return /** @type {R} */ ({ ...rest, ok: bare(ok), ...lists(past.filter(other), back.filter(other)) });
}

/** The record without any decision about this "done". @template {Kept} R @param {R} r @param {string} closed @returns {R} */
function drop(r, closed) {
  const { ok, past = [], back = [], ...rest } = r;
  const other = (/** @type {Ok} */ x) => x.closed !== closed;
  return /** @type {R} */ ({ ...rest, ...(ok && other(ok) ? { ok } : {}), ...lists(past.filter(other), back.filter(other)) });
}

/** What git answers; nothing if there is no git here or no such thing in it, null if it has not answered or was not started: the project is not trusted. @param {string} project @param {string[]} args @param {string[]} lines what it is asked about @param {number} [timeout] @returns {Promise<Buffer | null>} */
async function ask(project, args, lines, timeout = 30000) {
  await gitNear(project);
  try { return await askGit(fullGit('git', args, project), project, lines, timeout); } catch (e) {
    if (!isUntrusted(e)) throw e;
    return null;
  }
}
/** See ask. @param {[string, string[]]} full @param {string} project @param {string[]} lines @param {number} timeout @returns {Promise<Buffer | null>} */
const askGit = ([file, a], project, lines, timeout) => new Promise((resolve) => {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' };
  const c = execFile(file, a, { cwd: project, env, windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' }, (e, so) => {
    if (e) resolve(e.code === 128 || /** @type {any} */ (e).code === 'ENOENT' ? Buffer.alloc(0) : null);
    else resolve(so);
  });
  if (c.stdin) { c.stdin.on('error', () => { /* its end says it */ }); c.stdin.end(lines.map((l) => `${l}\n`).join('')); }
});

/** The full name of each of the texts; '' for what git does not have, null if it has not answered. @param {string} project @param {string[]} names @returns {Promise<string[] | null>} */
async function fullNames(project, names) {
  const so = names.length ? await ask(project, ['cat-file', '--batch-check=%(objectname)'], names) : Buffer.alloc(0);
  if (!so) return null;
  // One line for each, "<name> missing" too.
  const lines = String(so).split('\n').map((l) => l.trim());
  return names.map((_, i) => (/^[0-9a-f]{40,}$/.test(lines[i] || '') ? lines[i] : ''));
}

/** Which of the texts git has in store, null if it has not answered. @param {string} project @param {string[]} names @returns {Promise<Set<string> | null>} */
async function known(project, names) {
  const full = await fullNames(project, names);
  return full && new Set(full.filter(Boolean));
}

/** What git has under these names, texts and folders, by the full names; null if it has not answered. @param {string} project @param {string[]} names @returns {Promise<Map<string, Buffer> | null>} */
async function thingsOf(project, names) {
  /** @type {Map<string, Buffer>} */
  const out = new Map();
  for (let i = 0; i < names.length; i += PART) {
    const so = await ask(project, ['cat-file', '--batch'], names.slice(i, i + PART));
    if (!so) return null;
    for (let at = 0; at < so.length;) {
      const end = so.indexOf(10, at);
      // "<name> blob <size>", the text and an end of line; of what git does not have, "<name> missing".
      const m = /^(\S+) (?:blob|tree) (\d+)$/.exec(so.toString('latin1', at, end));
      at = end + 1;
      if (!m) continue;
      out.set(m[1], so.subarray(at, at + Number(m[2])));
      at += Number(m[2]) + 1;
    }
  }
  return out;
}

/** The files of a folder as git keeps it: "<mode> <name>", a zero and the bytes of the name of the text. @param {Buffer} tree @param {number} size of a name, bytes @returns {Map<string, string>} */
function filesIn(tree, size) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (let at = 0; at < tree.length;) {
    const end = tree.indexOf(0, at);
    out.set(tree.toString('utf8', tree.indexOf(32, at) + 1, end), tree.toString('hex', end + 1, end + 1 + size));
    at = end + 1 + size;
  }
  return out;
}

/** The time of "closed" in each of the texts git has under these names; null if it has not answered. @param {string} project @param {string[]} names @returns {Promise<string[] | null>} */
async function closedIn(project, names) {
  const texts = await thingsOf(project, names);
  return texts && [...texts.values()].map((t) => ((board.parse(String(t)).head || []).find((h) => h.key === 'closed') || { value: '' }).value);
}

/**
 * Git has moved away from this "done": the last commit of the branch is without it, and another commit or a stash has it. A card that was taken back
 * into work by a hand has it in the last commit, or git has never had it. null if git has not answered about the last commit.
 * @param {string} project @param {string} id @param {string} closed @returns {Promise<boolean | null>}
 */
async function moved(project, id, closed) {
  if (!closed) return false;
  const file = `${DIR}/${filesOf(project)(id)}`;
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

/** Where HEAD or the stash was, the last first; at: the second it moved there. @param {string} project @param {string} ref @returns {Promise<{ name: string, at: number }[] | null>} */
async function movesOf(project, ref) {
  const so = await ask(project, ['log', '-g', '--date=unix', '--format=%H %gd', ref, '--'], [], HISTORY_MS);
  return so && [...String(so).matchAll(/^([0-9a-f]{40,}) .*@\{(\d+)\}$/gm)].map((m) => ({ name: m[1], at: Number(m[2]) }));
}

/**
 * The stashes of this folder. Git keeps one list for all copies of the project (work trees), but each has its own list of the moves of its HEAD:
 * a stash is made on the commit HEAD is at, so it is of this folder if HEAD was at its first parent when it was made. Git counts whole seconds,
 * so every place HEAD had in that second will do. null: git has not answered.
 * @param {string} project @param {{ name: string, at: number }[]} head all moves of HEAD, the last first @param {{ name: string, at: number }[]} stash
 */
async function ownStashes(project, head, stash) {
  const parents = await fullNames(project, stash.map((s) => `${s.name}^1`));
  return parents && stash.filter((s, n) => head.some((m, i) => m.name === parents[n] && m.at <= s.at && (i === 0 || head[i - 1].at >= s.at)));
}

/**
 * Whether git has brought each of these "done" back. HEAD is at it now; since the card was seen without it, HEAD was at another text of the card or
 * a stash of this folder has taken that text; and no commit has touched the card between the "done" of before and the one of now. A hand that writes "done" moves
 * no HEAD, and what it commits touches the card. null: git has not answered; 'other': the last commit does not have this "done".
 * @param {string} project @param {{ id: string, x: Back }[]} list @returns {Promise<(boolean | 'other' | null)[]>}
 */
async function homeNow(project, list) {
  const none = list.map(() => null);
  const [all, stashes] = await Promise.all([movesOf(project, 'HEAD'), movesOf(project, 'refs/stash')]);
  const stash = all && stashes && await ownStashes(project, all, stashes);
  if (!all || !stash) return none;
  const head = all.slice(0, MOVES);
  const fileOf = filesOf(project);
  const files = list.map(({ id }) => fileOf(id));
  // The board of each commit, and what texts the cards have there.
  const commits = [...new Set([...head, ...stash].map((m) => m.name))];
  const trees = await fullNames(project, commits.map((c) => `${c}:./${DIR}`));
  const boards = trees && await thingsOf(project, [...new Set(trees.filter(Boolean))]);
  if (!trees || !boards) return none;
  const cardsOf = new Map([...boards].map(([name, tree]) => [name, filesIn(tree, name.length / 2)]));
  const at = new Map(commits.map((c, i) => [c, cardsOf.get(trees[i])]));
  const texts = await thingsOf(project, [...new Set(files.flatMap((f) => [...cardsOf.values()].map((b) => b.get(f) || '')).filter(Boolean))]);
  if (!texts) return none;
  const lang = board.boardLang(project);
  /** The files of the board that are in the commits between such a commit and the one of now. @type {Map<string, Set<string> | null>} */
  const touched = new Map();
  /** @type {(boolean | 'other' | null)[]} */
  const out = [];
  for (const [n, { x }] of list.entries()) {
    /** @type {Map<string, boolean>} */
    const seen = new Map();
    const isDone = (/** @type {{ name: string }} */ m) => {
      const blob = (at.get(m.name) || new Map()).get(files[n]) || '';
      if (!seen.has(blob)) {
        const c = blob ? board.cardOf(files[n], String(texts.get(blob) || ''), lang) : null;
        seen.set(blob, !!c && c.status === 'готово' && fits(x, c));
      }
      return !!seen.get(blob);
    };
    const inHead = head.map(isDone);
    if (!inHead[0]) { out.push('other'); continue; }
    /** Where HEAD was when the card was seen in work. Git forgets old moves, so there may be more after it than the numbers say. */
    const then = head.findIndex((m, i) => i >= all.length - (x.moves || 0) && m.name === x.head);
    // Without it the time tells. Git counts whole seconds: a move of that very second may be before or after.
    const since = Math.floor(x.left / 1000);
    const after = (/** @type {{ at: number }} */ m) => m.at >= since;
    const last = then >= 0 ? then : head.filter(after).length;
    /** The last move to the "done" that is not later than that. @param {number} from */
    const before = (from) => head.findIndex((m, i) => i >= from && (then >= 0 ? i >= then : m.at <= since) && inHead[i]);
    const elsewhere = head.findIndex((_, i) => i <= last && !inHead[i] && before(i + 1) >= 0);
    const from = elsewhere >= 0 ? before(elsewhere + 1) : stash.some((m) => after(m) && !isDone(m)) ? before(0) : -1;
    if (from < 0) { out.push(false); continue; }
    const was = head[from].name;
    if (!touched.has(was)) {
      const l = await ask(project, ['log', '--format=', '--name-only', '--no-renames', '--relative', head[0].name, `^${was}`, '--', DIR], [], HISTORY_MS);
      touched.set(was, l && new Set(String(l).split('\n')));
    }
    const t = touched.get(was);
    out.push(t ? !t.has(`${DIR}/${files[n]}`) : null);
  }
  return out;
}

/** The answer when git is ready with its files. @param {string} project @param {{ id: string, x: Back }[]} list @returns {Promise<(boolean | null)[]>} */
async function home(project, list) {
  for (let i = 1; ; i++) {
    const got = await homeNow(project, list);
    const others = list.filter((_, n) => got[n] === 'other');
    // The "done" is in the file and not in the last commit. A text git does not know was written by a hand, else git may be on its way there.
    const read = reader(project);
    const has = others.length && i < HOLDS ? await known(project, others.flatMap(({ id }) => read(id).blobs)) : null;
    let wait = !!has && has.size > 0;
    if (wait && i >= TIMES) {
      const lock = String(await ask(project, ['rev-parse', '--git-path', 'index.lock'], []) || '').trim();
      wait = !!lock && fs.existsSync(path.resolve(project, lock));
    }
    if (!wait) return got.map((g) => (g === 'other' ? false : g));
    await new Promise((ok) => { setTimeout(ok, pauseMs()); });
  }
}

/** The questions to git that go now. @type {Map<string, Promise<void>>} */
const asking = new Map();

/**
 * Asks git about the decisions that wait for it: the ones it confirms count from now on. The others do not: they go into back, and out of there
 * when a hand has written their "done".
 * @param {{ read: () => { cards: Record<string, Kept> }, change: (fn: (cards: Record<string, Kept>) => Record<string, Kept>) => void }} store @param {string} project
 */
function sure(store, project) {
  const asks = (/** @type {Kept} */ r) => (r.past || []).some((x) => x.blobs) || (r.back || []).some((x) => x.here || x.head === undefined);
  const waiting = () => Object.entries(store.read().cards).filter(([, r]) => asks(r));
  const round = async () => {
    for (let left = ROUNDS; left > 0; left--) {
      const list = waiting();
      if (!list.length) return;
      const start = Date.now();
      const at = list.some(([, r]) => (r.back || []).some((x) => x.head === undefined)) ? await movesOf(project, 'HEAD') : null;
      const names = [...new Set(list.flatMap(([, r]) => (r.past || []).flatMap((x) => x.blobs || [])))];
      const has = await known(project, names);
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
      const homes = waiting().flatMap(([id, r]) => (r.back || []).filter((x) => x.here).map((x) => ({ id, x })));
      const came = homes.length ? await home(project, homes) : [];
      /** @param {string} id @param {Back} x @returns {boolean | null | undefined} */
      const cameOf = (id, x) => (x.here ? came[homes.findIndex((h) => h.id === id && h.x.left === x.left && alike(h.x, x))] : null);
      const readNow = reader(project);
      store.change((cards) => Object.fromEntries(Object.entries(cards).filter(([, r]) => asks(r)).map(([id, r]) => {
        const { past = [], back = [], ...rest } = r;
        /** @type {Now | undefined} */
        let read;
        const now = () => read || (read = readNow(id));
        /** @type {Back[]} */
        const over = [];
        const list = past.flatMap((x) => {
          // Written while git was asked: it is for the next round.
          if (!x.blobs || (x.blobs.length && !x.blobs.some((b) => asked.has(b)))) return [x];
          const { blobs, ...ok } = x;
          const byGit = blobs.some((b) => has.has(b)) || gone.get(nameOf(id, x));
          if (byGit) return [ok];
          if (byGit === null) return [x];
          const { card, blobs: text } = now();
          // The file has another text by now: perhaps git was not ready with it, or the "done" is back and git has the text of before only now.
          if (left > 1 && card && text[0] !== blobs[0]) {
            if (fits(ok, card)) return [x];
            if (card.status !== 'готово') return [{ ...ok, blobs: text }];
          }
          over.push({ ...ok, left: Date.now() });
          return [];
        });
        const others = back.flatMap((x) => {
          const yes = cameOf(id, x);
          if (yes === null || yes === undefined) return [at && x.head === undefined && x.left <= start ? { ...x, head: at.length ? at[0].name : '', moves: at.length } : x];
          if (yes) { list.push(bare(x)); return []; }
          const { card } = now();
          // If the card has left it once more while git was asked, that was not about this "done".
          return card && card.status === 'готово' && fits(x, card) ? [] : [{ ...bare(x), left: x.left, head: x.head || '', moves: x.moves || 0 }];
        });
        return [id, { ...rest, ...lists(list, [...others, ...over]) }];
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

module.exports = { fits, okOf, nowOf, away, again, due, here, put, drop, sure };
