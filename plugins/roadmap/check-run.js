// @ts-check
'use strict';
/**
 * Runs a check command: one at a time on this computer, with a limit of time, and with nothing of it left when it ends.
 * Whether the command may run is not decided here (check-allow.js). The outcome (st):
 *   passed, failed: the command has said it by its code;
 *   notStarted: there was no check, and it says nothing of the work. why: program (a program is missing), refused (may() said no),
 *     stopped (called off), lost (Windows ended the command before its own end), helper (without the helper of Windows the command could leave
 *     processes behind, so it was not begun), fail (the system did not let it start); what says more;
 *   timeout: the time was out.
 */
const cp = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const checkText = require('./check-text.js');

const WIN = process.platform === 'win32';
/** How long a check may run, from the start of the command: neither the queue nor the helper is counted. */
const LIMIT_MS = 10 * 60 * 1000;
/** While this file lies in the folder of the project, a heavy check waits. */
const LOAD_FLAG = 'СТОП-НАГРУЗКА.txt';
const POLL_MS = 5000;
/** The end of the output is kept: what went wrong stands there. */
const OUT_MAX = 200000;
/** The place in the queue, one for all windows, jobs and channels of the program. KERMACH_CHECK_QUEUE names another one: tests do not wait for the checks of others. */
const TURN = 'kermach-check-turn';
/** The place a check has, for the checks it starts itself: they would wait for it forever. */
const TURN_ENV = 'KERMACH_CHECK_TURN';
const HELPER_MS = 20000;
/** On a loaded computer the first helper may be too slow. */
const HELPER_TRIES = 2;
/** The code of the helper that was there to the end and has ended the tree because we asked it to. */
const HELD = 77;
const STOPPED = new Error('stopped');

/**
 * @typedef {{ st: 'passed' | 'failed' | 'notStarted' | 'timeout', code: number, out: string, why: '' | 'program' | 'refused' | 'stopped' | 'lost' | 'helper' | 'fail', what: string, ms: number, untrusted?: import('../../main/find-program').Untrusted }} Result
 * @typedef {{ cmd: string, cwd: string, ms?: number, heavy?: boolean, flag?: string | string[], pollMs?: number, may?: () => string | Promise<string>, signal?: AbortSignal,
 *   onWait?: (what: 'turn' | 'load') => void, done?: (r: Result) => Promise<unknown>, turn?: string, helper?: string }} Opt
 */

/** @param {number} ms @param {AbortSignal} [signal] @returns {Promise<void>} */
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal && signal.aborted) { reject(STOPPED); return; }
  const off = () => { clearTimeout(t); reject(STOPPED); };
  const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', off); resolve(); }, ms);
  if (signal) signal.addEventListener('abort', off, { once: true });
});
/** The promise, or an end of the waiting when the check is called off. @param {Promise<void>} p @param {AbortSignal} [signal] @returns {Promise<void>} */
const orStop = (p, signal) => (signal ? new Promise((resolve, reject) => {
  const off = () => reject(STOPPED);
  if (signal.aborted) { off(); return; }
  signal.addEventListener('abort', off, { once: true });
  p.then(() => { signal.removeEventListener('abort', off); resolve(); });
}) : p);

// ── The place in the queue ── a named pipe (a socket on other systems): the system takes it back when its process ends in any way.

/** @param {string} name */
const addressOf = (name) => (WIN ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}-${process.getuid ? process.getuid() : 0}.sock`));

/** Takes the address; null if it is taken. @param {string} at @returns {Promise<(() => Promise<void>) | null>} */
const listen = (at) => new Promise((resolve, reject) => {
  /** @type {Set<import('net').Socket>} */
  const waiting = new Set();
  const srv = net.createServer((s) => {
    waiting.add(s);
    s.on('error', () => {});
    s.on('close', () => waiting.delete(s));
    s.resume();
  });
  srv.once('error', (e) => (/** @type {any} */ (e).code === 'EADDRINUSE' ? resolve(null) : reject(e)));
  srv.listen(at, () => resolve(() => new Promise((done) => {
    srv.close(() => done());
    for (const s of waiting) s.destroy();
  })));
});

/** Waits until the holder of the address lets it go; the answer is the code of the error if it could not be asked. @param {string} at @param {() => void} [held] there is a holder @param {AbortSignal} [signal] @returns {Promise<string>} */
const letGo = (at, held, signal) => new Promise((resolve, reject) => {
  if (signal && signal.aborted) { reject(STOPPED); return; }
  let code = '';
  const s = net.connect(at);
  const off = () => { reject(STOPPED); s.destroy(); };
  if (signal) signal.addEventListener('abort', off, { once: true });
  s.on('connect', () => { if (held) held(); });
  s.on('error', (e) => { code = String(/** @type {any} */ (e).code); });
  s.on('close', () => { if (signal) signal.removeEventListener('abort', off); resolve(code); });
  s.resume();
});

/** A socket stays as a file after a crash. One process at a time takes it away, after it has asked once more. @param {string} at */
async function dropDead(at) {
  const guard = `${at}.drop`;
  try { if (Date.now() - fs.statSync(guard).mtimeMs > 10000) fs.unlinkSync(guard); } catch { /* there is none */ }
  try { fs.closeSync(fs.openSync(guard, 'wx')); } catch { return; }
  try {
    // A socket that is being opened refuses for a moment too.
    await sleep(50);
    if (await letGo(at) === 'ECONNREFUSED') fs.unlinkSync(at);
  } catch { /* another one has done it */ } finally { try { fs.unlinkSync(guard); } catch { /* gone */ } }
}

/** The last one in the queue of this process, by the name of the place: inside a process the order is kept. @type {Map<string, Promise<void>>} */
const last = new Map();

/** The place; the answer gives it back. @param {string} name @param {() => void} waits @param {AbortSignal} [signal] @returns {Promise<() => Promise<void>>} */
async function place(name, waits, signal) {
  const before = last.get(name);
  /** @type {() => void} */
  let next = () => {};
  const mine = /** @type {Promise<void>} */ (new Promise((res) => { next = res; }));
  last.set(name, mine);
  const leave = () => { next(); if (last.get(name) === mine) last.delete(name); };
  try {
    if (before) { waits(); await orStop(before, signal); }
    const at = addressOf(name);
    for (;;) {
      if (signal && signal.aborted) throw STOPPED;
      const free = await listen(at);
      if (free) return async () => { await free(); leave(); };
      const no = await letGo(at, waits, signal);
      if (!no) continue;
      if (!WIN && no === 'ECONNREFUSED') await dropDead(at);
      // It has just been freed, or it is of another person of this computer and cannot be asked.
      else if (no !== 'ENOENT') { waits(); await sleep(500, signal); }
      await sleep(20, signal);
    }
  } catch (e) {
    if (before) before.then(leave); else leave();
    throw e;
  }
}

// ── The tree of the command ──

const system32 = (/** @type {string[]} */ ...p) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...p);

/**
 * The helper of Windows: puts the command into a job, a set of processes the command and all it starts cannot leave, says "ok" and waits.
 * With a line on its input, and when its input closes because our process has ended, everything in the job ends. taskkill /T does
 * not do that: it does not find a process whose parent has already left. When the helper itself goes, Windows ends the job too, and the
 * command in it gets the code 0.
 */
const HELPER = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class KermachCheck {
  [StructLayout(LayoutKind.Sequential)] struct Limits {
    public long T1, T2; public uint Flags; public UIntPtr W1, W2; public uint N; public UIntPtr A; public uint P, S;
    public ulong I1, I2, I3, I4, I5, I6; public UIntPtr M1, M2, M3, M4;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObjectW(IntPtr a, string n);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr j, int c, ref Limits l, int n);
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint acc, bool inh, int pid);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr j, uint code);
  static IntPtr job;
  public static string Take(int pid) {
    job = CreateJobObjectW(IntPtr.Zero, null);
    Limits l = new Limits(); l.Flags = 0x2000;
    if (!SetInformationJobObject(job, 9, ref l, Marshal.SizeOf(typeof(Limits)))) return "limits " + Marshal.GetLastWin32Error();
    if (!AssignProcessToJobObject(job, OpenProcess(0x0101, false, pid))) return "assign " + Marshal.GetLastWin32Error();
    return "ok";
  }
  public static void End() { TerminateJobObject(job, 1); }
}
"@
[KermachCheck]::Take([int]$env:KERMACH_CHECK_ROOT)
$asked = [Console]::In.ReadLine()
[KermachCheck]::End()
if ($asked) { exit ${HELD} }
`;

/** Whether the process has ended. @param {import('child_process').ChildProcess} c */
const ended = (c) => c.exitCode !== null || c.signalCode !== null;
/** Waits for the event, but not longer than ms. @param {import('events').EventEmitter} e @param {string} name @param {number} ms @returns {Promise<void>} */
const upTo = (e, name, ms) => new Promise((resolve) => {
  const done = () => { clearTimeout(t); e.off(name, done); resolve(); };
  const t = setTimeout(done, ms);
  e.on(name, done);
});

/** taskkill for our own command that still runs: its number cannot belong to another process. @param {import('child_process').ChildProcess} root @returns {Promise<void>} */
const killTree = (root) => new Promise((resolve) => {
  if (ended(root) || !root.pid) { resolve(); return; }
  cp.execFile(system32('taskkill.exe'), ['/T', '/F', '/PID', String(root.pid)], { windowsHide: true, timeout: 15000 }, () => { root.kill(); resolve(); });
});

/**
 * Takes hold of the tree of the command that waits for its start; null if the helper could not.
 * end() ends all of the tree. It is false when the helper had left before that: the command did not end by itself, and its code says nothing.
 * @param {import('child_process').ChildProcess} root @param {string} exe @returns {Promise<{ end: () => Promise<boolean> } | null>}
 */
async function hold(root, exe) {
  /** @type {import('child_process').ChildProcess} */
  let h;
  try {
    h = cp.spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(HELPER, 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, KERMACH_CHECK_ROOT: String(root.pid) } });
  } catch { return null; }
  const taken = await new Promise((resolve) => {
    let said = '';
    const t = setTimeout(() => resolve(false), HELPER_MS);
    const say = (/** @type {boolean} */ v) => { clearTimeout(t); resolve(v); };
    if (h.stdin) h.stdin.on('error', () => {});
    if (h.stdout) h.stdout.on('data', (d) => { said += d; if (/\n/.test(said)) say(said.trim() === 'ok'); });
    h.on('error', () => say(false));
    h.on('exit', () => say(false));
  });
  const leave = async (/** @type {() => void} */ how) => { if (h.pid && !ended(h)) { const out = upTo(h, 'exit', 10000); how(); await out; } };
  if (!taken) {
    await leave(() => h.kill());
    return null;
  }
  return {
    end: async () => {
      await leave(() => { if (h.stdin) h.stdin.end('end\n'); });
      // One that is still there has only been slow: the job was open when the command ended.
      const held = !ended(h) || h.exitCode === HELD;
      // Without the helper the job is closed, and what is in it ends as well.
      if (!ended(h)) h.kill();
      await killTree(root);
      return held;
    },
  };
}

/** The same without Windows: the command leads a group of its own. A signal that ends our process ends the group first. @param {import('child_process').ChildProcess} root */
function holdGroup(root) {
  const kill = () => { try { process.kill(-Number(root.pid), 'SIGKILL'); } catch { /* nobody is left */ } };
  /** @type {NodeJS.Signals[]} */
  const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'];
  const off = () => { process.off('exit', kill); for (const s of signals) process.off(s, onSignal); };
  const onSignal = (/** @type {NodeJS.Signals} */ s) => { kill(); off(); process.kill(process.pid, s); };
  process.on('exit', kill);
  for (const s of signals) process.on(s, onSignal);
  return { end: async () => { kill(); off(); return true; } };
}

// ── What a code that is not 0 means ──

/** The codes of a program that Windows could not load. The one of cmd for a command it does not know (9009) is not here: a check may end with it too, so the words of cmd are looked at. */
const NOT_LOADED = new Set([0xC0000135, 0xC0000139, 0xC000007B]);
/** What programs say when what they were to run is not there. Each is a whole line. */
const MISSING = [
  /^npm (?:error|ERR!) (?:Missing script: |could not determine executable to run|npx canceled due to missing packages|code E404$)/,
  /^\W*(?:ERR_PNPM_\w+\]?\s+|error\s+)?(?:Command "[^"]+" not found\.?|Missing script: \S+|None of the packages has a "[^"]+" script)$/,
  /^(?:error: Script not found "[^"]+"|bun: command not found: \S+)$/,
  /python[\d.]*(?:\.exe)?: No module named [\w.]+$/i,
  /^error: no such command: `/,
  /FullyQualifiedErrorId : CommandNotFoundException$/,
];
/** What package managers add after the words of the program they ran. */
const AFTER = /^(?:\s*|npm (?:error|ERR!|warn|WARN|notice)\b.*|.*\[?ELIFECYCLE\b.*|error Command failed with exit code.*|\W*WARN\W+Local package\.json exists, but node_modules missing.*|info Visit https:\/\/yarnpkg.*|error: script "[^"]+" exited with code \d+|\s*help: .*)$/;
/** The shells of other systems have a code for it, but a check may end with this code too: the last line must be of the shell. */
const SHELL_SAYS = /^(?:\S*\/)?(?:ba|da|z|k)?sh(?:\.exe)?: /;

const NAME = 'kermach-no-such-program';
/** What cmd says of a command it does not know, in the language of this Windows, with any name in it. @type {Promise<RegExp | null> | null} */
let unknown = null;
const unknownText = () => {
  unknown ||= new Promise((resolve) => {
    cp.execFile(process.env.ComSpec || system32('cmd.exe'), ['/d', '/c', NAME], { windowsHide: true, timeout: 10000, encoding: 'buffer' }, async (_e, so, se) => {
      const b = Buffer.concat([so, se]);
      // Read as the output of a check is, or the two would differ.
      const t = plain(checkText.decode(b, await checkText.consolePage())).trim();
      if (!t.includes(NAME)) { resolve(null); return; }
      resolve(new RegExp(`(?:^|\\n)${t.split(NAME).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\n]+')}$`));
    });
  });
  return unknown;
};

/** The output as plain lines. @param {string} s */
const plain = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r+\n/g, '\n');

/** The first word of a command, as cmd reads it, names a file by its path, and the file is not there. @param {string} cmd @param {string} cwd */
function noFile(cmd, cwd) {
  const full = cmd.replace(/%([^%:]+)%/g, (as, name) => process.env[name] ?? as);
  // Without quotes a slash ends the word: "cmd/c".
  const w = (/^[\s(@]*(?:"([^"]+)"|([^\s"&|;<>()/]+))/.exec(full) || []).slice(1).find(Boolean) || '';
  // A variable only cmd knows and its sign "^": what the path is in the end is not known here.
  if (!/[/\\]/.test(w) || /[%^]/.test(w)) return false;
  const at = path.resolve(cwd, w);
  return !['', ...String(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';')].some((x) => fs.existsSync(at + x));
}

/** With these npm takes the script of another package than the one of the folder. */
const OTHER_PACKAGE = /\s(?:-w|--?ws|--workspaces?|--prefix|-C)(?=[=\s]|$)/;
/** The command names a script that is not in the package: with --silent npm ends without a word. @param {string} cmd @param {string} cwd */
function noScript(cmd, cwd) {
  const name = (/^\s*npm(?:\.cmd)?\s+(?:(?:-s|--silent)\s+)*run(?:-script)?\s+(?:(?:-s|--silent)\s+)*([^\s"&|;<>()%^-][^\s"&|;<>()%^]*)(?=\s|$)/.exec(cmd) || [])[1];
  if (!name || OTHER_PACKAGE.test(cmd.split(/\s--(?=\s|$)/)[0])) return false;
  try { return !Object.hasOwn(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8')).scripts || {}, name); } catch { return false; }
}

/**
 * Whether the command ended with this code because a program is missing. Only the end of the output counts: a check may speak of
 * missing programs and go on. In doubt it is no.
 * @param {string} cmd @param {string} cwd @param {number} code @param {string} out
 */
async function missing(cmd, cwd, code, out) {
  if (WIN && NOT_LOADED.has(code >>> 0)) return true;
  const lines = plain(out).split('\n').map((l) => l.trimEnd()).slice(-40);
  while (lines.length) {
    const l = lines[lines.length - 1];
    if (MISSING.some((r) => r.test(l))) return true;
    if (!AFTER.test(l)) break;
    lines.pop();
  }
  if (!lines.length) return noScript(cmd, cwd);
  // Of a folder, a disk or a computer that is not there cmd says one line, each time another one, and ends with 1.
  if (WIN && code === 1 && lines.length === 1 && noFile(cmd, cwd)) return true;
  if ((code === 126 || code === 127) && SHELL_SAYS.test(lines[lines.length - 1])) return true;
  const says = WIN ? await unknownText() : null;
  return !!says && says.test(lines.map((l) => l.trim()).join('\n'));
}

/** @param {Opt} o @param {string} name @returns {Promise<Result>} */
async function start(o, name) {
  const ms = o.ms || LIMIT_MS;
  const env = { ...process.env, [TURN_ENV]: name };
  const said = checkText.collect(OUT_MAX);
  const fail = (/** @type {string} */ what) => none('fail', what);
  const open = () => {
    // On Windows the command stands at "set /p" until it is in the job: it reads a line from the fourth stream, its own input stays empty.
    const root = WIN
      ? cp.spawn(process.env.ComSpec || system32('cmd.exe'), ['/d', '/s', '/c', `"set /p KERMACH_CHECK_GO=<&3&set KERMACH_CHECK_GO=&${o.cmd}"`],
        { cwd: o.cwd, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] })
      : cp.spawn('/bin/sh', ['-c', o.cmd], { cwd: o.cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (root.stdout) root.stdout.on('data', (d) => said.add('out', d));
    if (root.stderr) root.stderr.on('data', (d) => said.add('err', d));
    const go = /** @type {import('stream').Writable | null} */ (WIN ? root.stdio[3] : null);
    if (go) go.on('error', () => {});
    /** @type {Promise<{ code: number, error?: string }>} */
    const exit = new Promise((resolve) => {
      root.on('error', (e) => resolve({ code: -1, error: e.message }));
      root.on('exit', (c) => resolve({ code: c === null ? -1 : c }));
    });
    const closed = new Promise((resolve) => { root.on('close', resolve); });
    return { root, go, exit, closed };
  };
  /** @type {ReturnType<typeof open>} */
  let c;
  /** @type {{ end: () => Promise<boolean> } | null} */
  let tree = null;
  for (let left = HELPER_TRIES; ; ) {
    // The answer may be taken back while the start is prepared, or while the last helper was awaited.
    const no = runTrust().refusedNow(o.cwd);
    if (no) return untrusted(no);
    try {
      if (!fs.statSync(o.cwd).isDirectory()) return fail(o.cwd);
      c = open();
    } catch (e) { return fail(/** @type {any} */ (e).message); }
    if (!c.root.pid) return fail((await c.exit).error || '');
    if (!WIN) { tree = holdGroup(c.root); break; }
    tree = await hold(c.root, o.helper || system32('WindowsPowerShell', 'v1.0', 'powershell.exe'));
    if (tree) break;
    // It still stands at its first line and has started nothing. Without the helper it does not go on: what its processes leave behind could not be found when the time is out.
    c.root.kill();
    await c.exit;
    if (o.signal && o.signal.aborted) return none('stopped');
    if (!--left) return none('helper', 'powershell');
  }
  const { root, go, exit, closed } = c;
  // The command has not started yet: it stands at its first line.
  const late = WIN ? runTrust().refusedNow(o.cwd) : null;
  if (late) { await tree.end(); return untrusted(late); }
  const t0 = Date.now();
  if (go) go.end('go\r\n');
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  let onStop = () => {};
  /** @type {Promise<'timeout' | 'stopped'>} */
  const cut = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
    onStop = () => resolve('stopped');
    if (o.signal) { if (o.signal.aborted) onStop(); else o.signal.addEventListener('abort', onStop, { once: true }); }
  });
  const end = await Promise.race([exit, cut]);
  clearTimeout(timer);
  if (o.signal) o.signal.removeEventListener('abort', onStop);
  const took = Date.now() - t0;
  const held = await tree.end();
  // What is left in the streams comes at once: nobody writes to them any more.
  const rest = new AbortController();
  await Promise.race([closed, sleep(2000, rest.signal).catch(() => {})]);
  rest.abort();
  for (const s of [root.stdout, root.stderr]) if (s) s.destroy();
  const out = await said.text(checkText.consolePage);
  if (end === 'stopped') return { ...none('stopped'), out, ms: took };
  if (end === 'timeout') return { st: 'timeout', code: -1, out, why: '', what: '', ms: took };
  if (end.error) return { ...fail(end.error), out, ms: took };
  if (!held) return { ...none('lost'), out, ms: took };
  if (!end.code) return { st: 'passed', code: 0, out, why: '', what: '', ms: took };
  if (await missing(o.cmd, o.cwd, end.code, out)) return { st: 'notStarted', code: end.code, out, why: 'program', what: '', ms: took };
  return { st: 'failed', code: end.code, out, why: '', what: '', ms: took };
}

/** @param {'refused' | 'stopped' | 'lost' | 'helper' | 'fail'} why @param {string} [what] @returns {Result} */
const none = (why, what = '') => ({ st: 'notStarted', code: -1, out: '', why, what, ms: 0 });
/** The folder is not trusted: the caller writes nothing about the check and throws this error on, it has the words for the person. @param {import('../../main/find-program').Untrusted} no @returns {Result} */
const untrusted = (no) => ({ ...none('refused'), untrusted: no });
/** Loaded with the first check. @returns {typeof import('../../main/run-trust')} */
const runTrust = () => require('../../dist/main/run-trust');

/**
 * Runs the check when its turn comes. A heavy one also waits while the file flag is there, and looks again when it has its turn.
 * In a folder that is not trusted nothing is started: it is asked when the turn has come, since it may have waited for hours, and once more at the start.
 * may() is asked right before the start: a reason not to run, or ''. done() gets the result before the next one in the queue has its turn,
 * so that it finds what was written about it. onWait() says once what is waited for. An error is an outcome too.
 * @param {Opt} o @returns {Promise<Result>}
 */
async function run(o) {
  const name = o.turn || process.env.KERMACH_CHECK_QUEUE || TURN;
  const said = new Set();
  const waits = (/** @type {'turn' | 'load'} */ what) => { if (said.has(what)) return; said.add(what); if (o.onWait) o.onWait(what); };
  const held = () => !!o.heavy && [o.flag].flat().some((f) => !!f && fs.existsSync(f));
  try {
    for (;;) {
      while (held()) { waits('load'); await sleep(o.pollMs || Number(process.env.KERMACH_LOAD_POLL_MS) || POLL_MS, o.signal); }
      const free = process.env[TURN_ENV] === name ? null : await place(name, () => waits('turn'), o.signal);
      try {
        if (held()) continue;
        const closed = await runTrust().refused(o.cwd);
        if (closed) return untrusted(closed);
        if (o.signal && o.signal.aborted) return none('stopped');
        const no = o.may ? await o.may() : '';
        if (no) return none('refused', no);
        const r = await start(o, name);
        if (o.done && !r.untrusted) await o.done(r);
        return r;
      } finally { if (free) await free(); }
    }
  } catch (e) {
    return e === STOPPED ? none('stopped') : none('fail', /** @type {any} */ (e).message);
  }
}

module.exports = { run, LIMIT_MS, LOAD_FLAG };
