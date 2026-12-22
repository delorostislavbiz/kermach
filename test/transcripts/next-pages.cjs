// kermach-transcript: the second driver (docs/renderer-design.md §7): the same sessions on the new pages, against the same
// baselines. Here: which pages a run opens (the value of the app's switch `--pages`), the twins of the sessions
// (test/transcripts/next/), and the fold of the first read (folded.json). Run by replay.cjs; the twins of a CI group are
// checked by groups.cjs.
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const TWINS = path.join(HERE, 'next');

/**
 * The pages of a run, from the value of replay.cjs `--pages`. It goes to the app as it is (main/pages.ts parseSwitch), and
 * it names both windows: one that is left out would follow the channel's default, which S5 and S8 change.
 * @param {string} value 'legacy', or per window: 'projects:next,project:legacy'
 * @returns {{ value: string, kind: 'legacy' | 'next', isNext: (win: string) => boolean }} `kind` is 'next' when any window
 *   is on its new page; `isNext` takes a window's name in the records
 */
function pagesOf(value) {
  /** @type {Record<string, string>} */
  const kinds = {};
  if (value === 'legacy' || value === 'next') Object.assign(kinds, { projects: value, project: value });
  else
    for (const part of value.split(',')) {
      const m = /^(projects|project):(legacy|next)$/.exec(part);
      if (!m || kinds[m[1]]) throw new Error(`--pages=${value}: not understood`);
      kinds[m[1]] = m[2];
    }
  for (const w of ['projects', 'project']) {
    if (!kinds[w]) throw new Error(`--pages=${value}: the window "${w}" is not named`);
  }
  return {
    value,
    kind: Object.values(kinds).includes('next') ? 'next' : 'legacy',
    isNext: (win) => kinds[String(win).startsWith('project:') ? 'project' : String(win)] === 'next',
  };
}

/** The sessions that have a twin: every .cjs of test/transcripts/next/. @param {string} [dir] */
const twinNames = (dir = TWINS) =>
  fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.cjs'))
    .map((f) => f.slice(0, -'.cjs'.length))
    .sort((a, b) => (a < b ? -1 : 1));

/** The pages of a twin that names none: the project windows its steps open are the legacy ones. */
const MOST = 'projects:next,project:legacy';
/**
 * The value of `--pages` a twin runs with, its `pages`: which page of a project window its steps drive. `create` and
 * `copy` of projects-window close the legacy one; project-three-tabs works in the new one.
 * @param {string} name @returns {string}
 */
const twinPages = (name) => require(path.join(TWINS, `${name}.cjs`)).pages || MOST;

/**
 * What a twin differs in from its session besides the `run` of its steps, which is all it may differ in (§7.2; `pages` says
 * where it runs, not what it does); empty when
 * nothing does. The fixture is the session's own function, not a copy.
 * @param {any} session test/transcripts/sessions/<name>.cjs @param {any} twin test/transcripts/next/<name>.cjs
 * @returns {string[]}
 */
function twinProblems(session, twin) {
  const bad = [];
  const same = (what, a, b) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${what}: ${JSON.stringify(b)}, not ${JSON.stringify(a)}`);
  };
  same('name', session.name, twin.name);
  if (twin.fixture !== session.fixture) bad.push("fixture: not the session's own function");
  same('strictProcesses', !!session.strictProcesses, !!twin.strictProcesses);
  same('launches', session.launches.length, twin.launches.length);
  const ctx = { projects: ['<project1>', '<project2>', '<project3>', '<project4>'] };
  const still = ({ run: _run, ...rest }) =>
    Object.fromEntries(Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const [i, a] of session.launches.entries()) {
    const b = twin.launches[i];
    if (!b) break;
    same(`launch ${i}, arguments`, a.args(ctx), b.args(ctx));
    same(
      `launch ${i}, step names`,
      a.steps.map((s) => s.name),
      b.steps.map((s) => s.name),
    );
    // A step's quiet time, its limit and `ends` are the session's too.
    for (const [j, s] of a.steps.entries())
      if (b.steps[j] && b.steps[j].name === s.name) same(`launch ${i}, step ${s.name}`, still(s), still(b.steps[j]));
  }
  return bad;
}

/** A value of the first read that the fold compared with the baseline's own read: written once, as that read. */
const FOLDED = '<folded>';

/**
 * The fold of the first read (§7.3): the legacy page reads its look, dictionary, icons, schemes and version by sync calls,
 * the new page by fields of `settings:first`. In a window on its new page the baseline's read is compared with the same
 * field answered in the same step: the value exactly, the repeats of one value in a row as one.
 *   - The field of the run becomes a read of the baseline's channel, and its place in `settings:first` says `<folded>`.
 *   - A field with no read of the baseline in that step stays in `settings:first`, which is an added record
 *     (divergences.json), so it is compared there.
 *   - A read of the baseline with no field answered in that step stays, and is red: the new page did not ask again.
 *   - Sync reads in the run itself (a sweep of the bridge) pair with the same number of the baseline's reads of that
 *     value, which stay as they are; the run's own reads are never folded.
 * @param {any[]} base the baseline's records after `adjusted` @param {any[]} now the run's records
 * @param {Array<{ ch: string, field: string }>} map folded.json @param {(win: string) => boolean} isNext
 * @returns {{ base: any[], now: any[] }}
 */
function fold(base, now, map, isNext) {
  const fieldOf = new Map(map.map((m) => [m.ch, m.field]));
  /** Calls `f` with each record and the key of a channel in the record's launch, step and window. */
  const walk = (records, f) => {
    let launch = 0;
    let step = '';
    return records.flatMap((r) => {
      if (r.k === 'launch') {
        launch = r.index;
        step = '';
      } else if (r.k === 'step') step = r.name;
      return f(r, (ch) => JSON.stringify([launch, step, r.win, ch]));
    });
  };
  const isRead = (r) =>
    r.k === 'ipc' && r.kind === 'sync' && fieldOf.has(r.ch) && isNext(r.win) && !('threw' in r) && !r.args.length;
  const isFirst = (r) =>
    r.k === 'ipc' && r.ch === 'settings:first' && isNext(r.win) && !!r.answer && typeof r.answer === 'object';
  // The sync reads the run makes itself (the session's sweep of the bridge): as many reads of the baseline with the same
  // value stay as they are, only the rest is folded. The run's own reads are neither folded nor left out, so a new page
  // that reads by a sync channel again is seen.
  const own = new Map();
  walk(now, (r, key) => {
    if (!isRead(r)) return [];
    const k = key(r.ch) + JSON.stringify(r.answer ?? null);
    own.set(k, (own.get(k) || 0) + 1);
    return [];
  });
  /** True for a read of the baseline that pairs with one of the run's own reads; each of those pairs once. */
  const paired = (k) => {
    const left = own.get(k) || 0;
    if (left) own.set(k, left - 1);
    return left > 0;
  };
  /** The baseline's reads that pair with the run's own, and the keys that have a read left to fold with. */
  const pairs = new Set();
  const read = new Set();
  walk(base, (r, key) => {
    if (!isRead(r)) return [];
    if (paired(key(r.ch) + JSON.stringify(r.answer ?? null))) pairs.add(r);
    else read.add(key(r.ch));
    return [];
  });
  const both = new Set();
  walk(now, (r, key) => {
    if (isFirst(r)) for (const [ch, field] of fieldOf) if (field in r.answer && read.has(key(ch))) both.add(key(ch));
    return [];
  });
  /** One side's filter: false for a value that repeats the last one of its key. */
  const changes = () => {
    const last = new Map();
    return (key, value) => {
      const v = JSON.stringify(value);
      if (last.get(key) === v) return false;
      last.set(key, v);
      return true;
    };
  };
  const newInBase = changes();
  const newInNow = changes();
  return {
    base: walk(base, (r, key) => {
      if (!isRead(r) || !both.has(key(r.ch)) || pairs.has(r)) return [r];
      return newInBase(key(r.ch), r.answer ?? null) ? [r] : [];
    }),
    now: walk(now, (r, key) => {
      if (!isFirst(r)) return [r];
      const answer = { ...r.answer };
      const reads = [];
      for (const [ch, field] of fieldOf) {
        if (!(field in answer) || !both.has(key(ch))) continue;
        if (newInNow(key(ch), answer[field] ?? null))
          reads.push({ k: 'ipc', win: r.win, ch, kind: 'sync', args: [], answer: answer[field] });
        answer[field] = FOLDED;
      }
      return [{ ...r, answer }, ...reads];
    }),
  };
}

module.exports = { pagesOf, twinNames, twinPages, twinProblems, fold, TWINS };
