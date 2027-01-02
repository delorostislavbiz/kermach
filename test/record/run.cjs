// The small record: seven scripted sessions (test/transcripts/next/) against what they did when the record was made.
//
//   node test/record/run.cjs [--session a,b] [--app-root <tree>] [--out <dir>]
//       compares with test/record/expected/<session>.txt and prints the lines that differ. Exit 1 on any difference, on a
//       session that did not end as it should, and on a process it left alive. There is no second start and no list of
//       exceptions: a line of a timer (`~`, lines.cjs TIMERS) may be missing, and nothing else.
//   node test/record/run.cjs --write [--session a,b] [--app-root <tree>]
//       runs each session three times and writes the files anew. Refused in CI. Read the printed difference before a commit:
//       it is what the program does differently.
//
// `--out` puts the lines of this run into a folder, in the form of the record. What a line is: lines.cjs.
'use strict';
const fs = require('fs');
const path = require('path');
const { linesOf, format, parse, merge, report } = require('./lines.cjs');

const WORKTREE = path.join(__dirname, '..', '..');
const TWINS = path.join(__dirname, '..', 'transcripts', 'next');
const SESSIONS = ['start', 'project-three-tabs', 'agents', 'settings', 'projects-window', 'plugins', 'schedule'];
/** What the journal of a launch says of a slow machine: told in every run, as in replay.cjs. */
const TOLD = /^(no answer of|slow write:) .*$/gm;
/** How many runs a record is made of: a timer that is late in one of them is there in another. */
const RUNS = 3;

/**
 * @typedef {{ write: boolean, sessions: string[], appRoot: string, out: string, expected: string }} Options
 * @typedef {(name: string, o: any) => Promise<any>} Start session.cjs runSession
 */
/** @param {string[]} argv @param {NodeJS.ProcessEnv} env @returns {Options} */
function options(argv, env) {
  const o = {
    write: false,
    sessions: SESSIONS,
    appRoot: WORKTREE,
    out: '',
    expected: path.join(__dirname, 'expected'),
  };
  const left = [...argv];
  /** @param {string} name */
  const value = (name) => {
    const v = left.shift();
    if (!v || v.startsWith('--')) throw new Error(`${name} needs a value`);
    return v;
  };
  while (left.length) {
    const a = left.shift();
    if (a === '--write') o.write = true;
    else if (a === '--session') o.sessions = value(a).split(',').filter(Boolean);
    else if (a === '--app-root') o.appRoot = path.resolve(value(a));
    else if (a === '--out') o.out = path.resolve(value(a));
    else throw new Error(`unknown argument ${a}`);
  }
  for (const s of o.sessions) if (!SESSIONS.includes(s)) throw new Error(`no session ${s}`);
  if (!o.sessions.length) throw new Error('no session to run');
  // A record that CI writes would agree with any program.
  if (o.write && (env.CI || env.GITHUB_ACTIONS))
    throw new Error('--write is refused in CI: a person writes the record');
  return o;
}

/**
 * One run of a session, as lines. `bad`: it says nothing of the program's work, so no record may be made of it.
 * @param {string} name @param {Options} o @param {Start} start @param {(s: string) => void} log @param {string} [tail] of the file in `out`
 */
async function once(name, o, start, log, tail = '') {
  const run = await start(name, {
    appRoot: o.appRoot,
    twin: true,
    record: true,
    log: (/** @type {string} */ s) => log(`  ${name}: ${s}`),
  });
  // The key that the session itself types.
  const lines = linesOf({ ...run, driver: WORKTREE, secrets: [require(path.join(TWINS, `${name}.cjs`)).KEY] });
  if (o.out) {
    fs.mkdirSync(o.out, { recursive: true });
    fs.writeFileSync(path.join(o.out, `${name}${tail}.txt`), format(lines.map((l) => l.lines)));
  }
  const alive = run.leftovers.length ? [`${name}: processes left alive (killed): ${run.leftovers.join(', ')}`] : [];
  // Of a launch that failed, the end of its journal: what the program did last.
  const journal = lines.flatMap((l, i) =>
    l.ok
      ? (run.launches[i].diag.match(TOLD) || []).map((/** @type {string} */ s) => `${name}: ${s}`)
      : [`${name}: the journal of launch ${i}:`, ...String(run.launches[i].diag).trim().split('\n').slice(-12)],
  );
  return { lines, alive, journal, bad: !lines.length || lines.some((l) => !l.ok) || alive.length > 0 };
}

/** @param {string} file @returns {string[][] | null} null: there is no such record */
const read = (file) => (fs.existsSync(file) ? parse(fs.readFileSync(file, 'utf8')) : null);

/** Compares a session with its record. @param {string} name @param {Options} o @param {Start} start @param {(s: string) => void} log */
async function compare(name, o, start, log) {
  const record = read(path.join(o.expected, `${name}.txt`));
  if (!record) {
    log(`${name}: RED, there is no record of it (--write)`);
    return false;
  }
  const r = await once(name, o, start, log);
  const red = [...report(name, record, r.lines), ...r.alive];
  for (const l of [...red, ...r.journal]) log(l);
  const ok = !red.length && !r.bad;
  log(`${name}: ${ok ? 'green' : 'RED'}`);
  return ok;
}

/** Writes the record of a session. @param {string} name @param {Options} o @param {Start} start @param {(s: string) => void} log */
async function write(name, o, start, log) {
  const runs = [];
  for (let i = 1; i <= RUNS; i++) {
    const r = await once(name, o, start, log, `-${i}`);
    if (r.bad) {
      for (const l of [...report(name, [], r.lines).filter((x) => !x.startsWith(' ')), ...r.alive, ...r.journal])
        log(l);
      log(`${name}: RED, run ${i} did not end as it should: not written`);
      return false;
    }
    runs.push(r.lines);
  }
  const { launches, unstable } = merge(runs);
  if (unstable.length) {
    for (const u of unstable) log(`${name}, launch ${u.launch}: in ${u.times} of ${RUNS} runs: ${u.line}`);
    log(`${name}: RED, the runs differ: not written`);
    return false;
  }
  // A folder that has no name here is this machine's: every other machine would be red, and the record is public.
  const own = launches.flat().filter((l) => /(?<![A-Za-z])[A-Za-z]:[\\/]/.test(l));
  if (own.length) {
    for (const l of own) log(`${name}: ${l}`);
    log(`${name}: RED, a path of this machine: not written`);
    return false;
  }
  const file = path.join(o.expected, `${name}.txt`);
  let was = null;
  try {
    was = read(file);
  } catch (e) {
    log(`${name}: ${String(e)}`);
  }
  const now = launches.map((lines) => ({ lines, ok: true, step: '', why: '' }));
  if (was) for (const l of report(name, was, now, true)) log(l);
  fs.mkdirSync(o.expected, { recursive: true });
  fs.writeFileSync(file, format(launches));
  log(`${name}: ${was ? 'written' : 'written for the first time'}, ${launches.flat().length} lines`);
  return true;
}

/** Every session, also after a red one. @param {Options} o @param {Start} start @param {(s: string) => void} log */
async function all(o, start, log) {
  let ok = true;
  for (const name of o.sessions)
    try {
      ok = (await (o.write ? write : compare)(name, o, start, log)) && ok;
    } catch (e) {
      log(`${name}: RED, ${e instanceof Error ? e.stack : String(e)}`);
      ok = false;
    }
  log(`RECORD: ${ok ? 'green' : 'RED'}`);
  return ok;
}

module.exports = { SESSIONS, options, all };

if (require.main === module) {
  const log = (/** @type {string} */ s) => void process.stdout.write(`${s}\n`);
  try {
    const o = options(process.argv.slice(2), process.env);
    void all(o, require('../transcripts/session.cjs').runSession, log).then((ok) => process.exit(ok ? 0 : 1));
  } catch (e) {
    log(`RECORD: RED, ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}
