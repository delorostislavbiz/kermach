// kermach-transcript: the recorder of the transcript oracle of main (docs/main-design.md §7.2).
// An Electron main script that runs BEFORE the app's main, as test/smoke/app-smoke.cjs does: it wraps only what stays
// external after S4 (electron, fs, child_process, net, http), never the app's own modules, then requires
// <app root>/main/main.js and drives one launch of a scripted session by clicking the page's own elements.
//
// Started only by test/transcripts/session.cjs with TRANSCRIPT_CTX = a JSON file of the run:
//   { session, file (of its steps), launch, appRoot, out, p1, p2, data, tmp, home, projects: [dirs], record }
// `record` is for the small record (test/record/): the program is in English, each file it writes is told once (k: 'write'),
// a .json that does not parse is marked, and an empty kermach-* folder left at the exit is in the last look at the files.
// Every record goes to `out` as one JSON line, raw (real paths, pids, sids); test/transcripts/normalize.cjs makes them
// comparable. The recorder writes with the fs functions it took before main loaded: hang-watch wraps the sync ones
// (main/main.js:15) and would count the recorder's own writes as stalls of main.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { pageName: nameOfPage } = require('./page-name.cjs');
const { quietPages } = require('./quiet.cjs');
const { BROKEN, installWrites } = require('../record/lines.cjs');

const CTX = JSON.parse(fs.readFileSync(String(process.env.TRANSCRIPT_CTX), 'utf8'));
const OUT = CTX.out;
const DIAG = `${OUT}.diag.txt`;
// The originals, before anything else can wrap them.
const F = {
  appendFileSync: fs.appendFileSync,
  readFileSync: fs.readFileSync,
  existsSync: fs.existsSync,
  statSync: fs.statSync,
  promises: { readdir: fs.promises.readdir, readFile: fs.promises.readFile, stat: fs.promises.stat },
  readdirSync: fs.readdirSync,
};
const diag = (msg) => {
  try {
    F.appendFileSync(DIAG, `${msg}\n`);
  } catch {
    // the diagnostics file is only for a human
  }
};
let ended = false;
process.on('uncaughtException', (e) => {
  diag(`uncaught: ${(e && e.stack) || e}`);
  try {
    F.appendFileSync(
      OUT,
      `${JSON.stringify({ k: 'error', where: 'uncaught', message: String((e && e.message) || e) })}\n`,
    );
  } catch {
    // nothing more can be done
  }
  ended = true;
  electron.app.exit(1);
});

// ---- isolation (test/guard.cjs): the app talks only to the proxy pipe the runner made, the proxy only to P1 ----
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'transcript');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
guard.adopt(String(CTX.p1));
if (process.env.KERMACH_PIPE !== CTX.p2) throw new Error('transcript: KERMACH_PIPE is not the proxy pipe of this run');
if (process.env.KERMACH_CHANNEL !== 'next') throw new Error('transcript: a run names channel next');

// ---- the records ----
let seq = 0;
let lastAt = Date.now();
/** The number of a record: the order of the calls, not of their answers. */
const nextN = () => ++seq;
/**
 * The waits of a step for a record (drive.cjs `nextRecord`): each is told of every record written after it began.
 * @type {Set<(r: any) => void>}
 */
const watchers = new Set();
/** Main stands still while a record is written; a write this slow is told in the run's output (replay.cjs). */
const SLOW_WRITE_MS = 300;
const write = (r) => {
  lastAt = Date.now();
  F.appendFileSync(OUT, `${JSON.stringify(r)}\n`);
  const ms = Date.now() - lastAt;
  if (ms > SLOW_WRITE_MS) diag(`slow write: a record (${r.k}) took ${ms} ms to write`);
  // A wait that is met takes itself out of the set; a Set's own iteration allows that.
  for (const w of watchers) w(r);
};
const rec = (r) => write({ n: nextN(), ...r });
/** The first record written from now on that `pred` accepts. @param {(r: any) => boolean} pred */
const nextRecord = (pred) =>
  new Promise((resolve) => {
    const w = (r) => {
      let ok = false;
      try {
        ok = !!pred(r);
      } catch {
        ok = false;
      }
      if (!ok) return;
      watchers.delete(w);
      resolve(r);
    };
    watchers.add(w);
  });
/** The invokes waiting for their answer, by `win channel` (drive.cjs `callsDone`). @type {Map<string, number>} */
const inFlight = new Map();

/** A copy that is plain JSON: Buffers as their hash, functions and windows dropped, cycles cut. */
function clone(v) {
  const seen = new WeakSet();
  const walk = (x, depth) => {
    if (x === undefined) return null;
    if (x === null || typeof x === 'boolean' || typeof x === 'string') return x;
    if (typeof x === 'number') return Number.isFinite(x) ? x : String(x);
    if (typeof x === 'bigint') return String(x);
    if (typeof x === 'function' || typeof x === 'symbol') return null;
    if (depth > 40) return '<deep>';
    if (Buffer.isBuffer(x) || x instanceof Uint8Array)
      return `sha256:${require('crypto').createHash('sha256').update(x).digest('hex')}`;
    if (x instanceof Error) return { error: String(x.message) };
    if (x instanceof Date) return Number.isNaN(x.getTime()) ? 'Invalid Date' : x.toISOString();
    if (typeof x === 'object') {
      if (seen.has(x)) return '<circular>';
      seen.add(x);
      if (x instanceof Map) return { map: [...x.entries()].map(([k, y]) => [walk(k, depth + 1), walk(y, depth + 1)]) };
      if (x instanceof Set) return { set: [...x].map((y) => walk(y, depth + 1)) };
      if (Array.isArray(x)) return x.map((y) => walk(y, depth + 1));
      const ctor = x.constructor && x.constructor.name;
      if (ctor === 'BrowserWindow' || ctor === 'WebContents') return `<${ctor}>`;
      const o = {};
      for (const k of Object.keys(x)) {
        const y = x[k];
        if (y === undefined || typeof y === 'function') continue;
        o[k] = walk(y, depth + 1);
      }
      return o;
    }
    return String(x);
  };
  return walk(v, 0);
}
const text = (e) => String((e && e.message) || e);

// ---- the clock of main: a fixed start plus the real time since the start (§7.2 "The clock") ----
// Worker threads get the same clock (see the Worker wrapper below): hang-watch compares a beat that main writes with
// the time of its worker, and two clocks would read as a stall of 16 days.
/** @param {number} START @param {number} T0 */
function installClock(START, T0) {
  const RealDate = Date;
  const now = () => START + (RealDate.now() - T0);
  function ShiftedDate(...a) {
    if (!new.target) return new RealDate(now()).toString();
    return a.length ? new RealDate(...a) : new RealDate(now());
  }
  ShiftedDate.prototype = RealDate.prototype;
  ShiftedDate.now = now;
  ShiftedDate.parse = RealDate.parse;
  ShiftedDate.UTC = RealDate.UTC;
  Object.defineProperty(ShiftedDate, Symbol.hasInstance, { value: (x) => x instanceof RealDate });
  globalThis.Date = ShiftedDate;
}
const CLOCK = { start: new Date(2026, 10, 27, 12, 0, 0, 0).getTime(), t0: Date.now() };
installClock(CLOCK.start, CLOCK.t0);
const clockCode = `(${installClock.toString()})(${CLOCK.start}, ${CLOCK.t0});\n`;

// ---- processes (§7.2 "Processes"): recorded; schtasks, reg, the registry reads of powershell and rundll32 doubled ----
// The function is self-contained: its text runs in every worker thread too (the Worker wrapper below), since a thread
// has a child_process module of its own (main/exec-worker.js starts git and schtasks from one).
/**
 * @param {(r: any) => void} rec @param {(v: any) => any} clone
 * @param {boolean} [strict] part 4 of S3, for the sessions that reach the automations (a session's `strictProcesses`):
 *   every powershell with `-EncodedCommand` or with its script on stdin (`-Command -`) is doubled too, whatever the
 *   script; recorded with the decoded script, and what is written to its stdin as `stdin` records.
 */
function installProcesses(rec, clone, strict) {
  const path = require('path');
  const cp = require('child_process');
  const base = (f) =>
    path
      .basename(String(f || ''))
      .toLowerCase()
      .replace(/\.exe$/, '');
  /** The app's own program: this process's executable, or an electron / Kermach executable. @param {string} file */
  const self = (file) => {
    const b = base(file);
    return (
      b === 'electron' ||
      b === 'kermach' ||
      b === 'kermach-next' ||
      path.resolve(String(file || '')).toLowerCase() === path.resolve(process.execPath).toLowerCase()
    );
  };
  /** A detached run of the app without windows and without these doubles (part 4 of S3). @param {string[]} args */
  const childRun = (args) => args.some((a) => String(a).startsWith('--automation') || String(a) === '--browser-login');
  /** -EncodedCommand (and its short forms) of powershell. @param {string[]} args */
  const encodedAt = (args) =>
    args.findIndex((a) =>
      /^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)$/i.test(
        String(a),
      ),
    );
  /** `-Command -`: the script comes on stdin. @param {string[]} args */
  const stdinScript = (args) => args.some((a, i) => /^-(c|command)$/i.test(String(a)) && String(args[i + 1]) === '-');
  /** Does this start get a double instead of running. @param {string} file @param {string[]} args */
  function doubled(file, args) {
    const b = base(file);
    if (b === 'schtasks' || b === 'reg' || b === 'rundll32') return true;
    if (self(file) && childRun(args)) return true;
    if (b === 'powershell' || b === 'pwsh') {
      if (strict && (encodedAt(args) >= 0 || stdinScript(args))) return true;
      return /HKCU:|HKLM:|HKEY_|Registry::|Get-ItemProperty/i.test(args.join(' '));
    }
    return false;
  }
  /** The decoded script of -EncodedCommand (UTF-16LE in base64), for the record. @param {string[]} args */
  const scriptOf = (args) => {
    const i = encodedAt(args);
    if (i < 0 || typeof args[i + 1] !== 'string') return undefined;
    try {
      return Buffer.from(args[i + 1], 'base64').toString('utf16le');
    } catch {
      return undefined;
    }
  };
  /** `exec` takes one command line: its first word is the program. @param {string} cmd */
  const cmdFile = (cmd) => {
    const m = /^\s*(?:"([^"]+)"|(\S+))/.exec(String(cmd));
    return m ? m[1] || m[2] : '';
  };
  const { EventEmitter } = require('events');
  const { PassThrough } = require('stream');
  /** A child process that ran and exited with 0, with nothing on its outputs. */
  function fakeChild(file) {
    const c = new EventEmitter();
    c.stdout = new PassThrough();
    c.stderr = new PassThrough();
    c.stdin = new PassThrough();
    c.stdio = [c.stdin, c.stdout, c.stderr];
    // What the program writes to a doubled child's stdin (a powershell script on stdin, part 4 of S3).
    c.stdin.on('data', (b) => rec({ k: 'edge', what: 'stdin', file: String(file || ''), text: String(b) }));
    c.pid = undefined;
    c.exitCode = null;
    c.killed = false;
    c.kill = () => true;
    c.unref = () => c;
    c.ref = () => c;
    setImmediate(() => {
      c.emit('spawn');
      c.stdout.end();
      c.stderr.end();
      c.exitCode = 0;
      c.emit('exit', 0, null);
      c.emit('close', 0, null);
    });
    return c;
  }
  const optsOf = (a) => a.find((x) => x && typeof x === 'object' && !Array.isArray(x)) || {};
  const emptyOut = (o) => (o.encoding && o.encoding !== 'buffer' ? '' : Buffer.alloc(0));
  /** @param {string} what @param {string} file @param {string[]} args @param {boolean} double */
  const edgeProc = (what, file, args, double, cwd) => {
    const script = double ? scriptOf(args) : undefined;
    rec({
      k: 'edge',
      what,
      file: String(file),
      args: clone(args),
      ...(cwd ? { cwd: String(cwd) } : {}),
      double,
      ...(script !== undefined ? { script } : {}),
    });
  };
  {
    const o = { ...cp };
    cp.spawn = function (file, args, opts) {
      const a = Array.isArray(args) ? args : [];
      const op = Array.isArray(args) ? opts || {} : args || {};
      const d = doubled(file, a);
      edgeProc('spawn', file, a, d, op.cwd);
      return d ? fakeChild(file) : o.spawn.apply(this, arguments);
    };
    cp.spawnSync = function (file, args, opts) {
      const a = Array.isArray(args) ? args : [];
      const op = Array.isArray(args) ? opts || {} : args || {};
      const d = doubled(file, a);
      edgeProc('spawnSync', file, a, d, op.cwd);
      if (!d) return o.spawnSync.apply(this, arguments);
      const out = emptyOut(op);
      return { pid: 0, status: 0, signal: null, stdout: out, stderr: out, output: [null, out, out] };
    };
    cp.execFile = function (file, ...rest) {
      const a = Array.isArray(rest[0]) ? rest[0] : [];
      const cb = rest.find((x) => typeof x === 'function');
      const op = optsOf(rest.filter((x) => !Array.isArray(x)));
      const d = doubled(file, a);
      edgeProc('execFile', file, a, d, op.cwd);
      if (!d) return o.execFile.call(this, file, ...rest);
      const c = fakeChild(file);
      if (cb) setImmediate(() => cb(null, emptyOut(op), emptyOut(op)));
      return c;
    };
    cp.execFileSync = function (file, args, opts) {
      const a = Array.isArray(args) ? args : [];
      const op = Array.isArray(args) ? opts || {} : args || {};
      const d = doubled(file, a);
      edgeProc('execFileSync', file, a, d, op.cwd);
      return d ? emptyOut(op) : o.execFileSync.apply(this, arguments);
    };
    cp.exec = function (cmd, ...rest) {
      const cb = rest.find((x) => typeof x === 'function');
      const op = optsOf(rest);
      const d = doubled(cmdFile(cmd), String(cmd).split(/\s+/));
      edgeProc('exec', cmdFile(cmd), [String(cmd)], d, op.cwd);
      if (!d) return o.exec.call(this, cmd, ...rest);
      const c = fakeChild(cmdFile(cmd));
      if (cb) setImmediate(() => cb(null, emptyOut(op), emptyOut(op)));
      return c;
    };
    cp.execSync = function (cmd, opts) {
      const op = opts || {};
      const d = doubled(cmdFile(cmd), String(cmd).split(/\s+/));
      edgeProc('execSync', cmdFile(cmd), [String(cmd)], d, op.cwd);
      return d ? emptyOut(op) : o.execSync.apply(this, arguments);
    };
    cp.fork = function (file, args) {
      const a = Array.isArray(args) ? args : [];
      const d = childRun(a);
      edgeProc('fork', file, a, d);
      return d ? fakeChild(file) : o.fork.apply(this, arguments);
    };
  }
}
installProcesses(rec, clone, !!CTX.strict);
// Worker threads have module instances of their own. Each one gets, before its own code, the shifted clock and the
// same process wrappers; what a thread records reaches main through a BroadcastChannel and is written here, in the
// order main receives it (one numbering of records, §7.4).
const THREAD_CHANNEL = `kermach-transcript-${process.pid}`;
{
  const bc = new (require('worker_threads').BroadcastChannel)(THREAD_CHANNEL);
  bc.onmessage = (e) => (e.data.k === 'write' ? wrote(e.data.path) : rec({ ...e.data, thread: true }));
  if (bc.unref) bc.unref();
}
/** The paths told already, by main and by the threads. */
const written = new Set([OUT, DIAG].map((p) => path.resolve(p)));
/**
 * A path that the program writes. Not by `write`: a step waits for a time without records (`lastAt`), and a file that a timer
 * writes would hold it. The recorder's own two files are not told: Node's appendFileSync calls fs.writeFileSync.
 * @param {string} p
 */
function wrote(p) {
  if (written.has(p)) return;
  written.add(p);
  F.appendFileSync(OUT, `${JSON.stringify({ n: nextN(), k: 'write', path: p })}\n`);
}
if (CTX.record) installWrites(fs, wrote);
const threadCode =
  clockCode +
  `{ const bc = new (require('worker_threads').BroadcastChannel)(${JSON.stringify(THREAD_CHANNEL)}); if (bc.unref) bc.unref();\n` +
  `(${installProcesses.toString()})((r) => bc.postMessage(r), ${clone.toString()}, ${JSON.stringify(!!CTX.strict)});\n` +
  (CTX.record
    ? `(${installWrites.toString()})(require('fs'), (path) => bc.postMessage({ k: 'write', path }));\n`
    : '') +
  '}\n';
// The thread of the History plugin. It says in main.log that the watch of the Codex folder is not on: the home of a run
// has no such folder, so each start of the thread writes that line once, after its first walk.
const isHistory = (file) => /[\\/]history[\\/]scan\.js$/.test(file);
// By hand only, to see what a slow runner gives: TRANSCRIPT_SLOW_HISTORY=<ms> holds the thread's lines about the watch back.
const SLOW_HISTORY = Number(process.env.TRANSCRIPT_SLOW_HISTORY || 0);
/**
 * The programs that the threads run now, by thread, and when one of them began or ended last. A thread says it to main itself
 * (main/exec-worker.ts: `kid`, `kidDone`). A thread that is stopped while its program runs makes main ask for the list of
 * processes, so a step that stops one waits for the end first (drive.cjs `threadsIdle`).
 * @type {Map<object, Set<number>>}
 */
const threadKids = new Map();
let threadKidAt = 0;
const watchThreadKids = (thread) => {
  const kids = new Set();
  threadKids.set(thread, kids);
  thread.on('message', (m) => {
    if (!m || typeof m !== 'object') return;
    if ('kid' in m) kids.add(m.kid);
    else if ('kidDone' in m) kids.delete(m.kidDone);
    else return;
    threadKidAt = Date.now();
  });
  thread.once('exit', () => threadKids.delete(thread));
};
/** How many times this launch has started that thread. */
let historyStarts = 0;
const slowCode = `{ const port = require('worker_threads').parentPort; const post = port.postMessage.bind(port);
port.postMessage = (m, t) => (m && /^слежение за/.test(m.log) ? void setTimeout(post, ${SLOW_HISTORY}, m) : post(m, t)); }\n`;
{
  const wt = require('worker_threads');
  const W = wt.Worker;
  wt.Worker = class extends W {
    constructor(file, opts) {
      // A worker from a code string is named by the hash of the code.
      const src =
        opts && opts.eval
          ? `eval:sha256:${require('crypto').createHash('sha256').update(String(file)).digest('hex')}`
          : '';
      rec({ k: 'edge', what: 'worker', file: src || String(file instanceof URL ? file.href : file) });
      // The worker runs the shifted clock and the wrappers first, then its own code: a code string as it is, a file
      // by require.
      if (opts && opts.eval) {
        // A 'use strict' prologue stays the first statement.
        const code = String(file);
        const m = /^\s*(['"])use strict\1;?/.exec(code);
        super(m ? `${m[0]}\n${threadCode}${code.slice(m[0].length)}` : threadCode + code, opts);
      } else {
        const p = file instanceof URL ? require('url').fileURLToPath(file) : path.resolve(String(file));
        if (isHistory(p)) historyStarts++;
        super(`${threadCode}${SLOW_HISTORY && isHistory(p) ? slowCode : ''}require(${JSON.stringify(p)});\n`, {
          ...opts,
          eval: true,
        });
      }
      watchThreadKids(this);
    }
  };
}
{
  const up = electron.utilityProcess;
  const fork = up.fork.bind(up);
  up.fork = (modulePath, args, opts) => {
    rec({ k: 'edge', what: 'utilityProcess.fork', file: String(modulePath), args: clone(args || []) });
    return fork(modulePath, args, opts);
  };
}

// ---- the network (§7.2 "Network"): loopback passes, anything else is recorded and fails ----
const loopback = (host) => /^(localhost|127\.\d+\.\d+\.\d+|::1|\[::1\])$/i.test(String(host || ''));
const netError = () =>
  Object.assign(new Error('getaddrinfo ENOTFOUND (kermach-transcript: no network)'), { code: 'ENOTFOUND' });
{
  const net = require('net');
  const failing = () => {
    const s = new net.Socket();
    process.nextTick(() => s.destroy(netError()));
    return s;
  };
  for (const [mod, proto] of [
    [require('http'), 'http:'],
    [require('https'), 'https:'],
  ]) {
    for (const name of ['request', 'get']) {
      const orig = mod[name];
      mod[name] = function (...a) {
        let url = '';
        let host = '';
        if (typeof a[0] === 'string' || a[0] instanceof URL) {
          const u = new URL(String(a[0]));
          url = u.href;
          host = u.hostname;
        } else {
          const op = a[0] || {};
          host = op.hostname || op.host || 'localhost';
          url = `${op.protocol || proto}//${host}${op.port ? `:${op.port}` : ''}${op.path || '/'}`;
        }
        if (loopback(host)) return orig.apply(this, a);
        rec({ k: 'edge', what: 'http', url, double: true });
        const extra = { createConnection: failing, agent: false };
        if (typeof a[0] === 'string' || a[0] instanceof URL) {
          if (a[1] && typeof a[1] === 'object') a[1] = { ...a[1], ...extra };
          else a.splice(1, 0, extra);
        } else a[0] = { ...a[0], ...extra };
        return orig.apply(this, a);
      };
    }
  }
  /** A URL that does not go out: not a network scheme (file:, data:, the app's own scheme), or a loopback host. */
  const passes = (url) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return true;
    }
    return !/^(https?|wss?|ftp):$/.test(u.protocol) || loopback(u.hostname);
  };
  const fetch0 = globalThis.fetch;
  globalThis.fetch = function (input, init) {
    const url = String((input && input.url) || input);
    if (passes(url)) return fetch0.call(this, input, init);
    rec({ k: 'edge', what: 'fetch', url, double: true });
    return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: netError() }));
  };
  const enet = electron.net;
  const request0 = enet.request.bind(enet);
  enet.request = (o) => {
    const url =
      typeof o === 'string' ? o : o.url || `${o.protocol || 'https:'}//${o.hostname || o.host}${o.path || '/'}`;
    if (passes(url)) return request0(o);
    rec({ k: 'edge', what: 'net.request', url, double: true });
    const r = new EventEmitter();
    r.setHeader = () => {};
    r.write = () => true;
    r.abort = () => {};
    r.end = () => setImmediate(() => r.emit('error', netError()));
    return r;
  };
  const efetch = enet.fetch.bind(enet);
  enet.fetch = (input, init) => {
    const url = String((input && input.url) || input);
    if (passes(url)) return efetch(input, init);
    rec({ k: 'edge', what: 'net.fetch', url, double: true });
    return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: netError() }));
  };
}

// ---- notifications, shell, dialogs, clipboard, login items, the screen (§7.2) ----
const { app, BrowserWindow, ipcMain, shell, dialog, clipboard } = electron;
{
  const N = electron.Notification;
  // Recorded, never shown.
  N.prototype.show = function () {
    rec({ k: 'edge', what: 'notification', title: String(this.title || ''), body: String(this.body || '') });
  };
}
for (const [name, ret] of [
  ['openExternal', () => Promise.resolve()],
  ['openPath', () => Promise.resolve('')],
  ['showItemInFolder', () => undefined],
  ['trashItem', () => Promise.resolve()],
  ['beep', () => undefined],
  ['writeShortcutLink', () => true],
]) {
  shell[name] = (...a) => {
    rec({ k: 'edge', what: `shell.${String(name)}`, args: clone(a), double: true });
    return ret();
  };
}
for (const [name, ret] of [
  ['setLoginItemSettings', () => undefined],
  ['getLoginItemSettings', () => ({ openAtLogin: false, openAsHidden: false, executableWillLaunchAtLogin: false })],
  ['setAsDefaultProtocolClient', () => true],
  ['removeAsDefaultProtocolClient', () => true],
  ['setUserTasks', () => true],
  ['setJumpList', () => 'ok'],
  ['addRecentDocument', () => undefined],
  ['clearRecentDocuments', () => undefined],
]) {
  app[name] = (...a) => {
    rec({ k: 'edge', what: `app.${String(name)}`, args: clone(a), double: true });
    return ret();
  };
}
/** What the session's script answers to the next dialog; a dialog nobody scripted is cancelled. */
const dialogAnswers = [];
const dialogOpts = (a) => clone(a.find((x) => x && typeof x === 'object' && x.constructor === Object) || {});
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox', 'showCertificateTrustDialog']) {
  const cancel = (o) =>
    name === 'showOpenDialog'
      ? { canceled: true, filePaths: [] }
      : name === 'showSaveDialog'
        ? { canceled: true, filePath: '' }
        : name === 'showMessageBox'
          ? { response: typeof o.cancelId === 'number' ? o.cancelId : 0, checkboxChecked: false }
          : undefined;
  dialog[name] = (...a) => {
    const o = dialogOpts(a);
    const answer = dialogAnswers.length ? dialogAnswers.shift() : cancel(o);
    rec({ k: 'edge', what: `dialog.${name}`, options: o, answer: clone(answer), double: true });
    return Promise.resolve(answer);
  };
  dialog[`${name}Sync`] = (...a) => {
    const o = dialogOpts(a);
    const answer = dialogAnswers.length ? dialogAnswers.shift() : cancel(o);
    rec({ k: 'edge', what: `dialog.${name}Sync`, options: o, answer: clone(answer), double: true });
    return name === 'showOpenDialog' ? answer.filePaths : name === 'showSaveDialog' ? answer.filePath : answer.response;
  };
}
dialog.showErrorBox = (title, content) => {
  rec({ k: 'edge', what: 'dialog.showErrorBox', title: String(title), body: String(content), double: true });
};
{
  // An in-memory clipboard: the owner's clipboard is never read or written.
  // The API of Electron 44 and later, the one main calls (main/main.js:443 "all calls return a Promise"): has, read,
  // readText, write, writeText (Promises) and clear. The double of part 1 had the old synchronous API, so main's
  // `clipboard.writeText(…).catch` threw, found by crooked-ipc in part 3.
  /** @type {{ type: string, data: string }[]} the items on the board: a mime type and its text */
  let board = [];
  const w = (name, fn) => {
    clipboard[name] = (...a) => {
      rec({ k: 'edge', what: `clipboard.${name}`, args: clone(a) });
      return fn(...a);
    };
  };
  const item = (type, data) => ({
    types: [type],
    getType: async (t) => {
      if (t !== type) throw new Error(`NotFoundError: no ${t}`);
      return new Blob([data], { type });
    },
  });
  clipboard.readText = async () => (board.find((x) => x.type === 'text/plain') || { data: '' }).data;
  clipboard.read = async () => board.map((x) => item(x.type, x.data));
  clipboard.has = async (t) => board.some((x) => x.type === t);
  w('writeText', async (t) => {
    board = [{ type: 'text/plain', data: String(t) }];
  });
  w('write', async (items) => {
    const next = [];
    for (const it of Array.isArray(items) ? items : [])
      for (const t of (it && it.types) || []) {
        const b = await it.getType(t);
        next.push({ type: t, data: typeof b === 'string' ? b : await b.text() });
      }
    board = next;
  });
  w('clear', () => {
    board = [];
  });
}
{
  // The machine's own settings that the app reads, pinned so that every machine records the same transcript:
  //   - the label language: with no `lang` in settings.json the app takes app.getLocale() (main/settings.js sysLang,
  //     "it honours the --lang switch"); ru is the app's own language, the one its texts are written in
  //     (the small record is in English);
  //   - the pixel scale, as a precaution (no difference was seen from it): a terminal's columns and rows are the
  //     window's CSS size over the font's cell, and xterm measures the cell in device pixels.
  app.commandLine.appendSwitch('lang', CTX.record ? 'en' : 'ru');
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
}
{
  // The screen: one display of a fixed size, so the size of a window (window-state.js place) is the same on every
  // machine. The windows are hidden, nothing is drawn on the real screen. Windows still keeps a window within the real
  // screen (a hidden one too): the double is small enough for any machine's screen (the GitHub runner's is
  // 1024 × 768), and a real screen smaller than it is an error of the run, not a different transcript.
  const scr = electron.screen;
  const W = 1024;
  const H = 768;
  const AREA_H = 720;
  const display = {
    id: 1,
    label: 'transcript',
    bounds: { x: 0, y: 0, width: W, height: H },
    workArea: { x: 0, y: 0, width: W, height: AREA_H },
    size: { width: W, height: H },
    workAreaSize: { width: W, height: AREA_H },
    scaleFactor: 1,
    rotation: 0,
    internal: true,
    monochrome: false,
    accelerometerSupport: 'unknown',
    touchSupport: 'unknown',
    colorDepth: 24,
    colorSpace: '',
    depthPerComponent: 8,
    displayFrequency: 60,
    detected: true,
  };
  app.once('ready', () => {
    const real = scr.getPrimaryDisplay().size;
    if (real.width < W || real.height < AREA_H)
      rec({
        k: 'error',
        where: 'screen',
        message: `the real screen ${real.width} × ${real.height} is smaller than the double's window area ${W} × ${AREA_H}: windows would be cut to it`,
      });
    scr.getPrimaryDisplay = () => ({ ...display });
    scr.getAllDisplays = () => [{ ...display }];
    scr.getDisplayMatching = () => ({ ...display });
    scr.getDisplayNearestPoint = () => ({ ...display });
    scr.getCursorScreenPoint = () => ({ x: 0, y: 0 });
  });
}

// ---- windows never show (§7.3); minimize too, as a precaution: crooked-ipc sends win:min (part 3) ----
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize', 'minimize', 'moveTop'])
  BrowserWindow.prototype[k] = function () {};
BrowserWindow.prototype.flashFrame = function (on) {
  rec({ k: 'edge', what: 'flashFrame', args: [!!on], double: true });
};

// ---- the windows' names (§7.4) ----
/** The project id of a window by its title «<name> — Kermach» and the project list of the data folder. */
function projectOfTitle(title) {
  const name = String(title).replace(/ — Kermach$/, '');
  try {
    const d = JSON.parse(String(F.readFileSync(path.join(CTX.data, 'projects.json'), 'utf8')));
    const p = (d.projects || []).find((x) => x.name === name);
    if (p) return p.id;
  } catch {
    // no list yet
  }
  return '';
}
/** The name of each webContents once its page is known; before that a window is `wc:<id>`, and a {k:'window'} record
 * tells the normalizer the name of that id (§7.5 "webContents ids → window names"). */
const named = new Map();
function winName(wc, url0) {
  if (!wc) return 'none';
  let id = -1;
  try {
    id = wc.id;
    if (wc.isDestroyed()) return named.get(id) || `wc:${id}`;
    const n = pageName(wc, url0);
    if (n === 'blank') return named.get(id) || `wc:${id}`;
    if (!named.has(id)) {
      named.set(id, n);
      rec({ k: 'window', id, name: n });
    }
    return n;
  } catch {
    return named.get(id) || `wc:${id}`;
  }
}
function pageName(wc, url0) {
  const type = wc.getType();
  const bw = type === 'webview' ? null : BrowserWindow.fromWebContents(wc);
  return nameOfPage({
    type,
    url: String(url0 || wc.getURL() || ''),
    title: bw && !bw.isDestroyed() ? bw.getTitle() : '',
    projectOf: projectOfTitle,
  });
}

// ---- calls from pages (§7.2 "Calls from pages") ----
{
  const handle0 = ipcMain.handle.bind(ipcMain);
  const handleOnce0 = ipcMain.handleOnce.bind(ipcMain);
  // By hand only, to see what a slow plugin gives (#284): TRANSCRIPT_SLOW_CALL=<name>:<ms> answers the first call of that
  // name (a channel, or the plugin's channel of plugin:call) that much later, once in a launch.
  const slowCall = String(process.env.TRANSCRIPT_SLOW_CALL || '');
  const slowName = slowCall.slice(0, slowCall.lastIndexOf(':'));
  const slowMs = slowCall.slice(slowCall.lastIndexOf(':') + 1);
  let slowLeft = slowName ? 1 : 0;
  const wrapHandle = (ch, fn) =>
    async function (e, ...args) {
      const r = { n: nextN(), k: 'ipc', win: winName(e.sender), ch, kind: 'invoke', args: clone(args) };
      const key = `${r.win} ${ch}`;
      inFlight.set(key, (inFlight.get(key) || 0) + 1);
      const done = () => {
        const left = (inFlight.get(key) || 1) - 1;
        if (left) inFlight.set(key, left);
        else inFlight.delete(key);
      };
      try {
        if (slowLeft && (ch === 'plugin:call' ? String(args[1]) : ch) === slowName) {
          slowLeft = 0;
          diag(`by hand: the answer of ${slowName} comes ${slowMs} ms later`);
          await new Promise((res) => setTimeout(res, Number(slowMs)));
        }
        const answer = await fn.call(this, e, ...args);
        r.answer = clone(answer);
        done();
        write(r);
        return answer;
      } catch (err) {
        r.threw = text(err);
        done();
        write(r);
        throw err;
      }
    };
  ipcMain.handle = (ch, fn) => handle0(ch, wrapHandle(ch, fn));
  ipcMain.handleOnce = (ch, fn) => handleOnce0(ch, wrapHandle(ch, fn));
  const on0 = ipcMain.on.bind(ipcMain);
  const once0 = ipcMain.once.bind(ipcMain);
  const off0 = ipcMain.removeListener.bind(ipcMain);
  /** @type {WeakMap<Function, Map<string, Function>>} */
  const wrapped = new WeakMap();
  /** @type {WeakMap<object, any>} */
  const open = new WeakMap();
  const wrapOn = (ch, fn) => {
    const w = function (e, ...args) {
      let r = open.get(e);
      if (!r) {
        // A sendSync event has `returnValue` as a setter that sends the reply (its getter gives nothing), so the
        // answer is taken where the setter sends it: the event's reply channel.
        // A sendSync event carries a reply channel (Electron 45: `_replyChannel`); the answer is read where the reply
        // is sent, and from `returnValue` after the listeners.
        const reply = e._replyChannel;
        const sync = !!reply;
        r = { n: nextN(), k: 'ipc', win: winName(e.sender), ch, kind: sync ? 'sync' : 'send', args: clone(args) };
        open.set(e, r);
        const mine = r;
        if (reply && typeof reply.sendReply === 'function') {
          const send = reply.sendReply.bind(reply);
          reply.sendReply = (v) => {
            mine.answer = clone(v);
            return send(v);
          };
        }
        // Every listener of the channel runs inside one emit: the record is written after the last of them.
        queueMicrotask(() => {
          if (sync && mine.answer === undefined && e.returnValue !== undefined) mine.answer = clone(e.returnValue);
          if (sync && mine.answer === undefined) diag(`sync ${ch}: no answer seen`);
          // An async listener (main/terminals.js:2343 term:seen) rejects instead of throwing: the record waits for its
          // promise, at most 2 s, so a rejection is its `threw` too (part 3 of S3).
          if (mine.pending) {
            const p = mine.pending;
            delete mine.pending;
            void Promise.race([p, new Promise((r) => setTimeout(r, 2000))]).then(() => write(mine));
          } else write(mine);
        });
      }
      // The `returnValue` of a sendSync event is taken by Electron's native side as it is assigned: a JS accessor or
      // a read after the listeners sees nothing (probed on Electron 45). The listener gets a proxy of the event that
      // notes the assignment and passes it on to the real event; reads and methods go to the real event.
      const rec0 = r;
      const ev =
        rec0.kind === 'sync'
          ? new Proxy(e, {
              set: (t, k, v) => {
                if (k === 'returnValue') rec0.answer = clone(v);
                return Reflect.set(t, k, v);
              },
              get: (t, k) => {
                const v = Reflect.get(t, k);
                return typeof v === 'function' ? v.bind(t) : v;
              },
            })
          : e;
      try {
        const out = fn.call(this, ev, ...args);
        if (out && typeof out.then === 'function')
          r.pending = out.then(
            () => undefined,
            (err) => {
              r.threw = text(err);
            },
          );
        return out;
      } catch (err) {
        // A send or sync listener that throws: in the app it is an uncaught exception of main, and Electron's
        // default handler shows its error box and goes on (the app has no handler of its own). Here the throw is the
        // record's `threw` and the run goes on the same way; rethrown, it would reach this file's handler, which ends
        // the run (part 3 of S3: crooked-ipc sends term:resize with no payload).
        r.threw = text(err);
        return undefined;
      }
    };
    let m = wrapped.get(fn);
    if (!m) wrapped.set(fn, (m = new Map()));
    m.set(ch, w);
    return w;
  };
  ipcMain.on = (ch, fn) => on0(ch, wrapOn(ch, fn));
  ipcMain.addListener = (ch, fn) => ipcMain.on(ch, fn);
  ipcMain.once = (ch, fn) => once0(ch, wrapOn(ch, fn));
  ipcMain.removeListener = (ch, fn) => off0(ch, (wrapped.get(fn) && wrapped.get(fn).get(ch)) || fn);
  ipcMain.off = (ch, fn) => ipcMain.removeListener(ch, fn);
}

// ---- events to pages (§7.2 "Events to pages") and the pages' own messages (diagnostics only) ----
const pageErrors = [];
// By hand only, to see what a slow runner gives: TRANSCRIPT_SLOW_TIMER=<ms> makes the 1.5 s timers of the pages that much
// later (BADGE_MS of plugins/history/window.js, WAITS_MS of renderer/projects-page.js).
const SLOW_TIMER = Number(process.env.TRANSCRIPT_SLOW_TIMER || 0);
const SLOW_PAGE = `{ const set = window.setTimeout; window.setTimeout = (f, ms, ...a) => set(f, ms === 1500 ? ms + ${SLOW_TIMER} : ms, ...a); } 0`;
app.on('web-contents-created', (_e, wc) => {
  if (SLOW_TIMER) wc.on('dom-ready', () => void wc.executeJavaScript(SLOW_PAGE).catch(() => {}));
  const send0 = wc.send.bind(wc);
  wc.send = (ch, ...a) => {
    rec({ k: 'event', win: winName(wc), ch, payload: clone(a.length > 1 ? a : a[0]) });
    return send0(ch, ...a);
  };
  try {
    wc.setBackgroundThrottling(false);
    // The name of the window is told as soon as its page is known.
    for (const ev of ['did-navigate', 'dom-ready', 'did-finish-load']) wc.on(ev, () => winName(wc));
  } catch {
    // a guest that cannot
  }
  wc.on('console-message', (ev, level, message) => {
    const lvl = ev && ev.level !== undefined ? ev.level : level;
    const msg = ev && ev.message !== undefined ? ev.message : message;
    if (lvl === 'warning' || lvl === 'error' || lvl === 2 || lvl === 3) {
      pageErrors.push(`${winName(wc)} ${lvl}: ${msg}`);
      diag(`page ${winName(wc)} ${lvl}: ${msg}`);
    }
  });
});

// ---- the daemon: a recording proxy pipe (§7.2 "The daemon"), P2 -> P1 ----
/** Output of each terminal as the daemon sent it, for the session's waits. @type {Map<string, string>} */
const output = new Map();
const proxyReady = new Promise((resolve, reject) => {
  const net = require('net');
  const { StringDecoder } = require('string_decoder');
  /** Names of the connections open now. */
  const live = new Set();
  const server = net.createServer((down) => {
    const up = net.connect(String(CTX.p1));
    let name = '';
    const lines = (dir) => {
      const dec = new StringDecoder('utf8');
      let buf = '';
      return (chunk) => {
        buf += dec.write(chunk);
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            msg = { raw: line };
          }
          if (!name && dir === 'c2d') {
            const n0 = msg && msg.cmd === 'hello' ? `${msg.role || 'client'}:${msg.name || ''}` : 'unnamed';
            name = n0;
            for (let k = 2; live.has(name); k++) name = `${n0}#${k}`;
            live.add(name);
          }
          if (dir === 'd2c' && msg && msg.ev === 'data' && typeof msg.sid === 'string')
            output.set(msg.sid, (output.get(msg.sid) || '') + String(msg.data || ''));
          rec({ k: 'daemon', conn: name || 'unnamed', dir, msg });
        }
      };
    };
    const c2d = lines('c2d');
    const d2c = lines('d2c');
    down.on('data', (d) => {
      c2d(d);
      up.write(d);
    });
    up.on('data', (d) => {
      d2c(d);
      down.write(d);
    });
    const close = () => {
      if (name) live.delete(name);
      down.destroy();
      up.destroy();
    };
    down.on('close', close);
    up.on('close', close);
    down.on('error', close);
    up.on('error', close);
  });
  server.on('error', reject);
  server.listen(String(CTX.p2), () => resolve(server));
});

// ---- file snapshots at the end of each step (§7.2 "Files") ----
/** Folders of the data folder that are not main's: Chromium's own (app.setPath userData) and the journals (k: 'log'). */
const DATA_SKIP = new Set(['chromium', 'logs']);
async function walk(root, skip, out, rel = '') {
  let names = [];
  try {
    names = await F.promises.readdir(path.join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of names) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (!rel && skip.has(d.name)) continue;
    if (d.isDirectory()) await walk(root, skip, out, r);
    else if (d.isFile()) out[r] = await fileValue(path.join(root, r));
  }
}
async function fileValue(file) {
  let b;
  try {
    b = await F.promises.readFile(file);
  } catch (e) {
    return `<unreadable ${e.code || ''}>`;
  }
  const hash = () => `sha256:${require('crypto').createHash('sha256').update(b).digest('hex')}`;
  if (b.length > 1024 * 1024 || b.includes(0)) return hash();
  const s = b.toString('utf8');
  if (Buffer.from(s, 'utf8').length !== b.length) return hash();
  if (/\.json$/i.test(file)) {
    try {
      return JSON.parse(s.replace(/^﻿/, ''));
    } catch {
      // a JSON file that is not JSON is kept as text
      if (CTX.record) return BROKEN;
    }
  }
  return s.split(/\r?\n/);
}
let logAt = 0;
function logLines() {
  const file = path.join(CTX.data, 'logs', 'main.log');
  let s = '';
  try {
    s = String(F.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  const now = s.slice(logAt);
  logAt = s.length;
  return now.split('\n').filter(Boolean);
}
async function snapshot() {
  const roots = [{ root: CTX.data, skip: DATA_SKIP }, ...CTX.projects.map((p) => ({ root: p, skip: new Set() }))];
  for (const { root, skip } of roots) {
    const files = {};
    await walk(root, skip, files);
    rec({ k: 'files', root, files });
  }
  const tmp = {};
  let names = [];
  try {
    names = await F.promises.readdir(CTX.tmp, { withFileTypes: true });
  } catch {
    names = [];
  }
  for (const d of names) {
    if (!d.name.startsWith('kermach-')) continue;
    if (d.isDirectory()) await walk(CTX.tmp, new Set(), tmp, d.name);
    else tmp[d.name] = await fileValue(path.join(CTX.tmp, d.name));
  }
  rec({ k: 'files', root: CTX.tmp, files: tmp });
  rec({ k: 'log', file: 'main.log', lines: logLines() });
}
/** The same at the exit of the app, synchronously: the last step ends the app. */
function snapshotSync() {
  const walkSync = (root, skip, out, rel = '') => {
    let names = [];
    try {
      names = F.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (!rel && skip.has(d.name)) continue;
      if (d.isDirectory()) walkSync(root, skip, out, r);
      else if (d.isFile()) {
        let b;
        try {
          b = F.readFileSync(path.join(root, r));
        } catch {
          out[r] = '<unreadable>';
          continue;
        }
        const s = b.toString('utf8');
        if (b.length > 1024 * 1024 || b.includes(0) || Buffer.from(s, 'utf8').length !== b.length)
          out[r] = `sha256:${require('crypto').createHash('sha256').update(b).digest('hex')}`;
        else if (/\.json$/i.test(r)) {
          try {
            out[r] = JSON.parse(s.replace(/^﻿/, ''));
          } catch {
            out[r] = CTX.record ? BROKEN : s.split(/\r?\n/);
          }
        } else out[r] = s.split(/\r?\n/);
      }
    }
  };
  for (const { root, skip } of [
    { root: CTX.data, skip: DATA_SKIP },
    ...CTX.projects.map((p) => ({ root: p, skip: new Set() })),
  ]) {
    const files = {};
    walkSync(root, skip, files);
    rec({ k: 'files', root, files });
  }
  const tmp = {};
  let names = [];
  try {
    names = F.readdirSync(CTX.tmp, { withFileTypes: true });
  } catch {
    names = [];
  }
  const kept = names.filter((d) => d.name.startsWith('kermach-'));
  for (const d of kept) walkSync(CTX.tmp, new Set(), tmp, d.isDirectory() ? d.name : '');
  // A folder with no file in it has no name among the files.
  if (CTX.record) for (const d of kept) if (d.isDirectory()) tmp[`${d.name}/`] = '';
  rec({
    k: 'files',
    root: CTX.tmp,
    files: Object.fromEntries(Object.entries(tmp).filter(([k]) => k.startsWith('kermach-'))),
  });
  rec({ k: 'log', file: 'main.log', lines: logLines() });
}

// ---- the session ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// main.log goes on from the launch before this one; the lines of this launch start here.
const logFrom = (() => {
  try {
    return F.statSync(path.join(CTX.data, 'logs', 'main.log')).size;
  } catch {
    return 0;
  }
})();
/** How many threads of the History plugin of this launch have said in main.log that their watch is not on. */
const historySaid = () => {
  let s = '';
  try {
    s = F.readFileSync(path.join(CTX.data, 'logs', 'main.log'))
      .subarray(logFrom)
      .toString('utf8');
  } catch {
    return 0;
  }
  return s.split('\n').filter((x) => x.includes('плагин history: слежение за ') && x.includes('codex')).length;
};
const QUIET = 2200;
// Threads that ended before they said it (the plugin is switched off, the window is closed) are waited for once.
let historyGivenUp = 0;
/**
 * Waits until no record came for `quiet` ms and every page answers (a step is over; quiet.cjs), at most `max` ms.
 * The pages ask main 1.5 s after a change (BADGE_MS of plugins/history/window.js, WAITS_MS of renderer/projects-page.js): QUIET is longer than that, so such a
 * call falls in the step of its change. A line of main.log is no record, so a
 * step that started the thread of the History plugin also waits for the thread's last line; without it the step ends
 * with what it has, and the comparison says what is missing.
 */
async function settle(quiet = QUIET, max = 15000) {
  const t0 = Date.now();
  let waited = 0;
  while (historyStarts - historyGivenUp > historySaid()) {
    if (Date.now() - t0 >= max) {
      diag(`the History thread did not say that its watch is not on within ${max} ms`);
      historyGivenUp = historyStarts - historySaid();
      break;
    }
    await sleep(100);
    waited = Date.now();
  }
  return quietPages({
    quiet,
    max,
    lastAt: () => Math.max(lastAt, waited),
    windows: () => BrowserWindow.getAllWindows(),
    name: (w) => (w.isDestroyed() ? 'a closed window' : winName(w.webContents)),
    sleep,
    diag,
  });
}
const drive = require('./drive.cjs');
const h = drive.helpers({
  BrowserWindow,
  winName,
  output,
  dialogAnswers,
  settle,
  sleep,
  diag,
  nextRecord,
  inFlight: (win, ch) => inFlight.get(`${win} ${ch}`) || 0,
  threadsIdleFor: () => ([...threadKids.values()].some((kids) => kids.size) ? 0 : Date.now() - threadKidAt),
});
let stepOpen = false;
let exitSnapped = false;
app.on('will-quit', () => diag('will-quit'));
process.on('exit', () => {
  if (stepOpen && !exitSnapped && !ended) {
    exitSnapped = true;
    try {
      snapshotSync();
    } catch (e) {
      diag(`exit snapshot: ${text(e)}`);
    }
  }
  diag(`exit; page errors: ${pageErrors.length}`);
});

// By hand only, to see what a slow runner gives: TRANSCRIPT_SLOW_SNAPSHOT=first (the first start of a session) or =always.
// Main stands still for 3.2 s while the old localStorage is read (main/legacy-storage.ts): its limit of 3 s is over, and
// the page gets null.
const SLOW_SNAPSHOT = process.env.TRANSCRIPT_SLOW_SNAPSHOT;
if (SLOW_SNAPSHOT === 'always' || (SLOW_SNAPSHOT === 'first' && CTX.start === 1))
  app.on('browser-window-created', (_e, w) => {
    const load = w.loadFile.bind(w);
    w.loadFile = (file, ...a) => {
      if (/legacy-storage/.test(String(file))) {
        diag('by hand: main stands still for 3200 ms at the snapshot of localStorage');
        const t = Date.now();
        while (Date.now() - t < 3200);
      }
      return load(file, ...a);
    };
  });
const SESSION = require(CTX.file);
const LAUNCH = SESSION.launches[CTX.launch];
// The first step starts before main loads: main's start-up calls and its first daemon connection belong to it.
rec({ k: 'step', name: LAUNCH.steps[0].name });
stepOpen = true;
async function runLaunch() {
  for (const [i, step] of LAUNCH.steps.entries()) {
    if (i) rec({ k: 'step', name: step.name });
    stepOpen = true;
    diag(`step ${step.name}`);
    await step.run(h, CTX);
    if (step.ends) {
      // The step ends the app: its snapshot is written at the exit.
      await sleep(30000);
      throw new Error(`step ${step.name}: the app did not exit within 30 s`);
    }
    await settle(step.quiet || QUIET, step.max || 15000);
    await snapshot();
    stepOpen = false;
  }
  throw new Error('the last step of a launch must end the app (ends: true)');
}

// A launch that does not end in its time is a failure, not a hang.
setTimeout(() => {
  rec({ k: 'error', where: 'timeout', message: 'the launch did not end in 180 s' });
  ended = true;
  app.exit(1);
}, 180000).unref();

void app.whenReady().then(() =>
  proxyReady.then(runLaunch).catch((e) => {
    diag(`session failed: ${(e && e.stack) || e}`);
    rec({ k: 'error', where: 'session', message: text(e) });
    ended = true;
    app.exit(1);
  }),
);

for (const a of CTX.args || []) process.argv.push(a);
// By hand only, to see what a slow runner gives: TRANSCRIPT_STOP_PAGE=<ms> makes the page that asks for the autostart stand
// still for that long, once in a launch: it runs nothing, also what is due. Its next calls (renderer/project-page.js
// mainAsk) and the first waitCount of History come after that.
const STOP_PAGE = Number(process.env.TRANSCRIPT_STOP_PAGE || 0);
if (STOP_PAGE)
  void nextRecord((r) => r.k === 'ipc' && r.ch === 'app:autostart').then((r) => {
    const w = BrowserWindow.getAllWindows().find((x) => winName(x.webContents) === r.win);
    diag(`by hand: the page ${r.win} stands still for ${STOP_PAGE} ms`);
    return w?.webContents.executeJavaScript(`{ const t = Date.now(); while (Date.now() - t < ${STOP_PAGE}); } 0`);
  });
proxyReady.catch((e) => {
  diag(`proxy: ${e}`);
  ended = true;
  app.exit(1);
});
// The tree's own entry (session.cjs): main/main.js on v1.1.1, dist/main/main.js from S4 on.
require(CTX.entry || path.join(CTX.appRoot, 'main', 'main.js'));
