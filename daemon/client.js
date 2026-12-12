// @ts-check
// The client of the terminal daemon — for the main process, the windows and the plugins.
// ensureDaemon() finds a live daemon or starts a new one (apart from itself, without a window) and connects.
// Daemon events arrive as client events: 'data', 'created', 'updated', 'exit', 'hook' (a tab's hook event), 'close'.

const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { PROTOCOL_VERSION, PIPE, LEGACY_PIPE, KEY_FILE, lineReader, frame } = require('./protocol');

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The time limit for the answer to a short plugin question (t1999): readTab, writeTab and terminals in src/main/terminals.js.
 * If the daemon is alive but hung, the channel does not close, and without a limit the call would wait for ever: the Roadmap check and the poll of stalled cards would stall silently.
 * The same limit (t2022): hello in connectTo — an error with code 'timeout' and the text "the daemon did not answer in 15 s"; list for the Projects window
 * (the tab counts and the "running in a tab" mark in src/main/projects-window.js).
 */
const ANSWER_MS = 15000;

/** The channel key from the daemon's file (t275); no file — empty: an old daemon neither writes nor asks for a key. */
function readKey() {
  try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; }
}

class DaemonClient extends EventEmitter {
  /** @param {net.Socket} sock */
  constructor(sock) {
    super();
    this.sock = sock;
    this.daemonPid = 0;
    /** The settings file for claude --settings (hooks to the daemon's receiver). Empty — the daemon is old, claude runs without hooks. */
    this.hooksSettings = '';
    /** The -c flags of the SessionStart hook for codex (t777). Empty — the daemon is old, codex runs without the hook. @type {string[]} */
    this.codexHookArgs = [];
    /** How the daemon was started, if this client started it: 'rundll32' or the Russian word for "directly" (see spawnDaemon). @type {string} */
    this.spawnedVia = '';
    this.nextId = 1;
    /** timer — the answer time limit (t1999), if the caller set one. @type {Map<number, { resolve: Function, reject: Function, sync?: (msg: any) => void, timer?: NodeJS.Timeout }>} */
    this.pending = new Map();
    /** The channel is closed: requests are refused at once (t191). Otherwise a write to a closed socket is swallowed, 'close' has already happened, and no answer would ever come. */
    this.closed = false;
    // Strings, not Buffer (t2099): otherwise a UTF-8 letter on the join of 64 KB chunks turns into the replacement character.
    sock.setEncoding('utf8');
    sock.on('data', lineReader((msg) => this.onMessage(msg)));
    sock.on('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('канал к демону закрыт')); }
      this.pending.clear();
      this.emit('close');
    });
    sock.on('error', () => {});
  }

  /** @param {any} msg */
  onMessage(msg) {
    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      // No entry means the answer came late: the limit passed and the caller has already been refused (t1999).
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      // sync runs at once, before the next frames are parsed — attach needs it so that the snapshot lands before the live output.
      if (p.sync) p.sync(msg);
      if (msg.ok) p.resolve(msg);
      else p.reject(Object.assign(new Error(msg.error), { reply: msg }));
    } else if (msg.ev) {
      this.emit(msg.ev, msg);
    }
  }

  /**
   * A request with an answer.
   * ms is the answer time limit (t1999); without it we wait until the daemon answers or the channel closes. When the limit passes, the request is refused with code 'timeout'
   * and the text "the daemon did not answer in N s", and it is forgotten: a late answer from the daemon is skipped. The request itself is not repeated:
   * the command may already have reached the daemon (write — into a tab), so the caller decides.
   * @param {string} cmd @param {Record<string, any>} [fields] @param {(msg: any) => void} [sync] @param {number} [ms]
   * @returns {Promise<any>}
   */
  request(cmd, fields = {}, sync, ms) {
    // The same text as for requests that were waiting for an answer when the channel broke: for connectSettled (t198) it means "the daemon is leaving" only for hello —
    // the first request of a fresh channel, where closed is still false.
    if (this.closed || this.sock.destroyed) return Promise.reject(new Error('канал к демону закрыт'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      /** @type {{ resolve: Function, reject: Function, sync?: (msg: any) => void, timer?: NodeJS.Timeout }} */
      const p = { resolve, reject, sync };
      if (ms && ms > 0) {
        p.timer = setTimeout(() => {
          if (this.pending.get(id) !== p) return;
          this.pending.delete(id);
          reject(Object.assign(new Error(`демон не ответил за ${Math.round(ms / 1000)} с`), { code: 'timeout', cmd }));
        }, ms);
      }
      this.pending.set(id, p);
      this.sock.write(frame({ id, cmd, ...fields }));
    });
  }

  /** A request without an answer — for key presses and resizes. @param {string} cmd @param {Record<string, any>} [fields] */
  send(cmd, fields = {}) {
    this.sock.write(frame({ cmd, ...fields }));
  }

  /**
   * Connects to a terminal's output. onData gets the screen snapshot first, then the live output —
   * with no gaps and no repeats: everything the daemon sent before the answer is already in the snapshot.
   * @param {string} sid @param {{ cols?: number, rows?: number }} size @param {(data: string) => void} onData
   */
  async attach(sid, size, onData) {
    let live = false;
    const handler = (/** @type {any} */ m) => { if (live && m.sid === sid) onData(m.data); };
    this.on('data', handler);
    try {
      const r = await this.request('attach', { sid, ...size }, (msg) => {
        if (msg.ok) { onData(msg.snapshot); live = true; }
      });
      return {
        cols: r.cols,
        rows: r.rows,
        detach: () => { this.off('data', handler); this.send('detach', { sid }); },
      };
    } catch (e) {
      this.off('data', handler);
      throw e;
    }
  }

  close() {
    this.closed = true;
    this.sock.end();
  }
}

/**
 * Connects to a live daemon. null — there is no daemon.
 * A daemon with another contract version — an error with code 'version'.
 * @param {{ role?: string, name?: string, version?: number }} [o]
 * @returns {Promise<DaemonClient | null>}
 */
async function connect(o = {}) {
  const c = await connectTo(PIPE, o);
  // The pipe from before t1307: a live old daemon moves to the new name only on its own restart.
  return c || !LEGACY_PIPE ? c : connectTo(LEGACY_PIPE, o);
}

/** connect to one pipe. @param {string} pipe @param {{ role?: string, name?: string, version?: number }} o @returns {Promise<DaemonClient | null>} */
function connectTo(pipe, { role = 'client', name = '', version = PROTOCOL_VERSION }) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(pipe);
    const noDaemon = () => resolve(null);
    sock.once('error', noDaemon);
    sock.once('connect', async () => {
      sock.off('error', noDaemon);
      const c = new DaemonClient(sock);
      try {
        // The file is read on every connection: a new daemon has a new key.
        // The ANSWER_MS limit (t2022): the daemon accepted the connection and hung — without a limit connect, ensureDaemon and everyone waiting for the link would wait for ever.
        const r = await c.request('hello', { v: version, role, name, key: readKey() }, undefined, ANSWER_MS);
        c.daemonPid = r.pid;
        c.hooksSettings = String(r.hooksSettings || '');
        c.codexHookArgs = Array.isArray(r.codexHookArgs) ? r.codexHookArgs.map(String) : [];
        resolve(c);
      } catch (e) {
        c.close();
        // The limit passed: a hung daemon does not read the channel, a soft close (end) will not reach it and the socket would stay open. We tear it down ourselves (t2022).
        if (/** @type {any} */ (e).code === 'timeout') sock.destroy();
        const reply = /** @type {any} */ (e).reply;
        if (reply && reply.error === 'version') {
          reject(Object.assign(new Error(`у демона версия договора ${reply.v}, у клиента ${version}`), { code: 'version' }));
        } else if (reply && reply.error === 'key') {
          reject(Object.assign(new Error('демон не принял ключ канала'), { code: 'key' }));
        } else {
          reject(e);
        }
      }
    });
  });
}

/**
 * Finds a live daemon, or starts a new one and connects to it.
 * If two windows start at once, the second daemon sees the pipe taken and leaves, and both windows reach the first.
 * @param {{ role?: string, name?: string }} [o]
 */
async function ensureDaemon(o = {}) {
  let c = await connectSettled(o);
  if (c) return c;
  let via = spawnDaemon();
  // [kermach-next] D-002 (docs/divergence-register.md). The started daemon may have left with code 0: the pipe of a
  // daemon that was just killed was not released yet. Then nobody will ever listen, and the frozen `main` answered
  // "the daemon did not answer in 10 s" (the Russian error text). The daemon is started again while nobody listens — RESTART_AT after the first start,
  // within the same wait. The client cannot see that the process has left (rundll32 starts it, there is no handle),
  // so it goes by time: a start takes 0.35–0.5 s (measured 05.12, both daemons). A start that is only slow gets a
  // second daemon beside it, which finds the pipe taken and leaves — as with two windows started at once.
  // D-014: after the third start the client waits on, with no new start, up to START_WAIT_MS from the first start. The
  // system may hold the started processes before their code runs (run 49008248603, attempt 1: 11.6 s); giving up at
  // 10 s then showed the error in place of the tabs, while the daemon came up a moment later.
  const startedAt = Date.now();
  let restarts = 0;
  while (Date.now() - startedAt < START_WAIT_MS) {
    await sleep(100);
    c = await connectSettled(o);
    if (c) { c.spawnedVia = via; return c; }
    if (restarts < RESTART_AT.length && Date.now() - startedAt >= RESTART_AT[restarts]) {
      restarts++;
      via = spawnDaemon();
    }
  }
  throw new Error(`демон не ответил за ${START_WAIT_MS / 1000} с`);
}

/** [kermach-next] D-002: when the daemon is started again, ms after the first start, while nobody listens. */
const RESTART_AT = [3000, 6000];
/** [kermach-next] D-014: how long a start is waited for in all, ms after the first start (1.0.9: 10 s, then t1220 of main.js retried twice). */
const START_WAIT_MS = 30000;

/**
 * connect, but a daemon at the moment of leaving (the channel closed during hello) is not an error: we wait until it has left, and then "no daemon".
 * A new one cannot be started at once: the old one may still hold the pipe, and the new one would see it taken and leave (t198).
 * A contract version error stays an error, as before.
 * @param {{ role?: string, name?: string }} o
 */
async function connectSettled(o) {
  let keyError = null;
  for (let i = 0; i < 50; i++) {
    try {
      return await connect(o);
    } catch (e) {
      // A key refusal means the file is still from the previous daemon and the new one writes its own (t275): we wait the same way. If it never comes, it is an error, not "no daemon".
      if (/** @type {any} */ (e).code === 'key') keyError = e;
      else if (/** @type {any} */ (e).code === 'version' || /** @type {any} */ (e).message !== 'канал к демону закрыт') throw e;
      await sleep(100);
    }
  }
  if (keyError) throw keyError;
  return null;
}

/**
 * [kermach-next] The daemon file to start. `KERMACH_DAEMON_ENTRY` replaces it for tests of another daemon build.
 * An installed app ignores the variable: its code lies in `resources\app`, and nothing in the environment of the user
 * or of a tab may point the app, or the CLI of the installed app, at another file.
 * There is one daemon in every channel, the Effect daemon (docs/adr/0005). Without its file nothing can be started,
 * and the error says so: the window shows it under its "the terminal daemon did not start" heading.
 * @param {{ env?: NodeJS.ProcessEnv, dir?: string }} [o] for tests
 */
function daemonEntry(o = {}) {
  const dir = o.dir || __dirname;
  const other = String((o.env || process.env).KERMACH_DAEMON_ENTRY || '');
  const installed = /[\\/]resources[\\/]app[\\/]/i.test(dir + path.sep);
  if (other && !installed && path.isAbsolute(other) && fs.existsSync(other)) return other;
  const entry = path.join(dir, '..', 'dist', 'daemon-next.cjs');
  if (fs.existsSync(entry)) return entry;
  const help = installed ? 'установите программу заново' : 'соберите его: pnpm run build:daemon';
  throw Object.assign(new Error(`нет файла демона ${entry} — ${help}`), { code: 'nodaemon' });
}

/**
 * Starts the daemon apart from itself, without a window. Returns the way it was started.
 * On Windows it goes through rundll32 (ShellExecute): so the daemon does not inherit the handles of our process.
 * A direct spawn from Electron, in the first seconds, hands the daemon an internal channel that Chromium opened for its own process.
 * Then the window waits on exit for that channel to close, that is, as long as the daemon lives — for ever — and keeps the "program is open" lock.
 * Probe: spikes\quit-hang — the direct start hung 7 times out of 7, through rundll32 it exited 6 out of 6.
 */
function spawnDaemon() {
  /** @type {import('child_process').SpawnOptions} */
  const opts = {
    detached: true,
    stdio: 'ignore',
    // Otherwise the daemon holds the folder it was started from, and that folder cannot be deleted or renamed.
    cwd: os.homedir(),
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  };
  // [kermach-next] D-012: the starter names its channel to the daemon on the command line.
  const channel = require('./platform').channelOf(process.env);
  const args = daemonArgs(daemonEntry(), channel);
  const rundll = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe');
  if (process.platform === 'win32' && fs.existsSync(rundll)) {
    spawn(rundll, ['shell32.dll,ShellExec_RunDLL', process.execPath, ...args], opts).unref();
    return 'rundll32';
  }
  spawn(process.execPath, args, opts).unref();
  return 'напрямую';
}

/**
 * [kermach-next] D-012 (docs/divergence-register.md). The command line of a daemon: its file and the channel of the
 * starter, always by a word (`stable`, never an empty string: rundll32 carries one string of arguments). The channel
 * is not put into the environment: the daemon gives its environment to every tab. The next daemon checks the word
 * against its own package.json.
 * @param {string} entry @param {string} channel '' — stable @returns {string[]}
 */
function daemonArgs(entry, channel) {
  return [entry, '--channel', channel === 'next' ? 'next' : 'stable'];
}

module.exports = { connect, ensureDaemon, DaemonClient, ANSWER_MS, daemonEntry, daemonArgs };
