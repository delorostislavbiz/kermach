// The hygiene of main's Effect modules (docs/answers-04-s10.md §3, part B, item 5): in a TypeScript module of main/ that
// imports Effect, time is Effect's clock, a wait is an effect, and a failure is handled. So such a module has no
//   - timer of the platform (`setTimeout`, `setInterval`),
//   - promise made by hand (`new Promise`, `Promise.withResolvers`),
//   - empty `catch` (a comment inside does not fill it),
//   - empty handler of a promise or an event, on one line: `.catch(() => {})`, `.catch((e) => {})`, `.catch(e => {})`,
//     `.catch(function () {})` and `.on('error', () => {})` (also `function () {}`, either quote, any blanks),
// except at the places of ALLOW, each with its reason: the thin wrappers over a callback of Node or Electron, and the
// one bridge from the fibers to the promises of the plain facades (main-clock.ts promiseOf).
// The rule of the daemon (test/unit/layers.test.mts, "outside infra/") is the same; this is main's.
//   node scripts/check-effect-hygiene.cjs   — prints the count of each module; exit 1 on a hit that is not in ALLOW,
//                                             or on an entry of ALLOW that finds nothing (the list only shrinks)
// test/unit/effect-hygiene.test.mts runs it on main/ and on a fixture of each kind.
'use strict';
const fs = require('fs');
const path = require('path');

const MAIN = path.join(__dirname, '..', 'main');

/** The kinds counted, each with its pattern on a line of code without comments. */
const KINDS = {
  timer: /\bset(Timeout|Interval)\b/g,
  promise: /\bnew\s+Promise\b|\bPromise\.withResolvers\b/g,
  // `.catch(<empty function>)`: a rejection swallowed as an empty `catch` swallows a throw.
  catchfn: /\.catch\(\s*(?:async\s+)?(?:\(\s*\w*\s*\)\s*=>|\w+\s*=>|function\s*\w*\s*\(\s*\w*\s*\))\s*\{\s*\}\s*\)/g,
  // `.on('error', <empty function>)`: an error event swallowed (without a listener it would be thrown).
  onerror:
    /\.on\(\s*(['"])error\1\s*,\s*(?:async\s+)?(?:\(\s*\w*\s*\)\s*=>|\w+\s*=>|function\s*\w*\s*\(\s*\w*\s*\))\s*\{\s*\}\s*\)/g,
};
/** An empty catch, over lines: `catch {}`, `catch (e) {}`, with only blanks (and comments, removed before) inside. */
const EMPTY_CATCH = /(?<!\.\s*)\bcatch\s*(\([^)]*\))?\s*\{\s*\}/g;

/**
 * The code without its comments, line for line (the line numbers stay). A block comment and a line comment are blanked;
 * strings, template strings and regular expressions are kept, so a `//` in a URL is not a comment.
 */
function stripComments(src) {
  let out = '';
  let i = 0;
  /** The last character of code that is not a blank: decides whether a `/` starts a regular expression. */
  let prev = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') {
        out += ' ';
        i++;
      }
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') j++;
        else if (c !== '`' && src[j] === '\n') break;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
      prev = c;
    } else if (c === '/' && (prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev))) {
      // A regular expression literal: up to its closing `/` outside a class.
      let j = i + 1;
      let cls = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') cls = true;
        else if (src[j] === ']') cls = false;
        else if (src[j] === '/' && !cls) break;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
      prev = '/';
    } else {
      out += c;
      if (!/\s/.test(c)) prev = c;
      i++;
    }
  }
  return out;
}

/** Whether a module's code imports Effect (`from 'effect'` or one of its modules). */
const usesEffect = (code) => /\bfrom\s+['"]effect(\/[^'"]*)?['"]/.test(code);

/**
 * The hits of one module: `{ kind, line, at }`, where `at` is the trimmed line of code (for an empty catch: the last
 * line of code before it, the statement whose failure is dropped), the key ALLOW uses.
 */
function hitsOf(src) {
  const code = stripComments(src);
  const lines = code.split('\n');
  const out = [];
  lines.forEach((l, i) => {
    for (const [kind, re] of Object.entries(KINDS)) {
      for (const _ of l.matchAll(re)) out.push({ kind, line: i + 1, at: l.trim() });
    }
  });
  for (const m of code.matchAll(EMPTY_CATCH)) {
    const line = code.slice(0, m.index).split('\n').length;
    // The statement before the catch: the last line of code above the one with `catch`, or the same line's start.
    const head = lines[line - 1]
      .slice(0, lines[line - 1].indexOf('catch'))
      .replace(/[}\s]+$/, '')
      .trim();
    let at = head.replace(/^try\s*\{\s*/, '');
    for (let k = line - 2; !at && k >= 0; k--) at = lines[k].trim().replace(/^try\s*\{\s*/, '');
    out.push({ kind: 'catch', line, at: `${at} } catch {}` });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** Every TypeScript module under `dir` (relative, with `/`), not a .d.ts. */
function modules(dir) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(r);
    }
  };
  walk('');
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The Effect modules of `dir` and their hits: `{ file, hits }` for each module that imports Effect. */
function scan(dir = MAIN) {
  return modules(dir)
    .map((file) => ({ file, src: fs.readFileSync(path.join(dir, file), 'utf8') }))
    .filter((m) => usesEffect(stripComments(m.src)))
    .map((m) => ({ file: m.file, hits: hitsOf(m.src) }));
}

/** The key of a hit in ALLOW. */
const keyOf = (file, h) => `${file} | ${h.kind} | ${h.at}`;

/**
 * The hits that stay, each with its reason. A key is `file | kind | the trimmed line` (for a catch: the statement
 * before it); a line that is there twice is listed twice. A new hit fails the check until its reason is written here,
 * and an entry that finds nothing fails it too.
 */
const ALLOW = [
  [
    'daemon-wire.ts | promise | return new Promise((resolve, reject) => {',
    "DaemonClient.request: the plain wire client, line for line of daemon/client.js; its promise is the API of the plain callers (terminals, sound, git points, automations), settled by the daemon's answer frame",
  ],
  [
    'daemon-wire.ts | timer | p.timer = setTimeout(() => {',
    "DaemonClient.request's own answer limit (t1999), as in daemon/client.js: a request of plain code, outside any runtime; cleared by the answer and by the close",
  ],
  [
    'exec-worker-life.ts | promise | return new Promise((resolve) => {',
    "run(): the promise of the plain facade (plugins/files), settled by the launch thread's answer message (the map `wait` of resolvers), not by a time",
  ],
  [
    "daemon-wire.ts | onerror | sock.on('error', () => {});",
    "DaemonClient: the socket's error is only to have a listener (an 'error' event with none is thrown); it is always followed by 'close', which rejects every pending request with «канал к демону закрыт» and emits close, so the failure is reported there",
  ],
  [
    'exec-worker-life.ts | catchfn | x.terminate().catch(() => {});',
    'end(): terminate of the launch thread after its stop or without one; the thread is dropped already (w = null) and a failed terminate (the thread has exited) leaves nothing to do or to report',
  ],
  [
    'exec-worker-life.ts | catchfn | x.terminate().catch(() => {});',
    "end(): the same terminate, after STOP_MS passed without the thread's answer; the log line just before says it, and a thread that is gone already cannot fail it again",
  ],
  [
    'exec-worker-life.ts | catchfn | x.terminate().catch(() => {});',
    "end(): the same terminate, after the thread's `stopped` answer; the thread has finished by itself, a failed terminate changes nothing",
  ],
  [
    'main-clock.ts | timer | const t = setTimeout(() => resume(Effect.void), Math.max(0, Duration.toMillis(d)));',
    "unrefClock: the sleep of Effect's Clock itself, on an unref'd timer, so a bare-node process is not kept alive (1.1.1's unref'd timers)",
  ],
  [
    'main-clock.ts | promise | new Promise<A>((resolve, reject) => {',
    'promiseOf: the one bridge from a fiber of the runner to the promise a plain caller awaits',
  ],
  [
    'main-clock.ts | catch | process.stderr.write(`Kermach: фоновая задача упала: ${text}\\n`); } catch {}',
    'stderrSaid: a module runner tells a failed fiber on stderr; with no stderr (a closed pipe) there is nobody left to tell',
  ],
  [
    'processes.ts | promise | ? new Promise((resolve) => {',
    "killTree: the adapter over execFile's callback (taskkill /T /F), which never rejects",
  ],
  [
    'processes.ts | promise | new Promise((res, rej) => {',
    "Http.request: the adapter over the events of http(s).request (the answer's end, the idle timeout, the error)",
  ],
  [
    'processes.ts | promise | return new Promise((resolve) => {',
    'execFileThread: the adapter over the events of a worker thread (its one answer message, its failure, its exit)',
  ],
  [
    'update-net.ts | promise | const done = new Promise<{ ok?: boolean; error?: string }>((resolve) => {',
    "download: the events of Electron's net.request (redirect, response, data, end, error) and the file stream, line for line of 1.1.1; its stall is a watchdog on the runner's clock",
  ],
  [
    'update-net.ts | catch | req.abort(); } catch {}',
    'download: the abort of a request that has ended already (Electron throws); the end is decided by `finish` either way',
  ],
  [
    'update-net.ts | catch | o.progress(pct); } catch {}',
    'download: the progress to a window that may have closed; the download goes on, as in 1.1.1',
  ],
  [
    'hang-watcher.ts | catch | void thread.terminate(); } catch {}',
    'the finalizer of the watch thread: the thread is gone already; a finalizer must not fail the close of the scope',
  ],
];

/** The check: the hits that ALLOW does not name, and the entries of ALLOW that name nothing. */
function check(found, allow = ALLOW) {
  const keys = found.flatMap((m) => m.hits.map((h) => keyOf(m.file, h)));
  const left = allow.map(([k]) => k);
  const extra = [];
  for (const k of keys) {
    const i = left.indexOf(k);
    if (i < 0) extra.push(k);
    else left.splice(i, 1);
  }
  return { extra, stale: left };
}

module.exports = { ALLOW, KINDS, check, hitsOf, keyOf, modules, scan, stripComments, usesEffect };

if (require.main === module) {
  const found = scan();
  for (const m of found) {
    const by = { timer: 0, promise: 0, catch: 0, catchfn: 0, onerror: 0 };
    for (const h of m.hits) by[h.kind]++;
    const total = m.hits.length;
    console.log(
      `${m.file.padEnd(28)} ${String(total).padStart(2)}${total ? `  (timer ${by.timer}, promise ${by.promise}, empty catch ${by.catch}, empty .catch() ${by.catchfn}, empty on-error ${by.onerror})` : ''}`,
    );
  }
  const { extra, stale } = check(found);
  for (const k of extra) console.log(`not allowed: ${k}`);
  for (const k of stale) console.log(`allowed, but not found (remove it from ALLOW): ${k}`);
  const all = found.reduce((s, m) => s + m.hits.length, 0);
  console.log(`${found.length} Effect modules, ${all} hits, ${ALLOW.length} allowed`);
  process.exitCode = extra.length || stale.length ? 1 : 0;
}
