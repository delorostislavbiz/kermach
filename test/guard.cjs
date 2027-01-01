// One guard for every test and script that starts a daemon or connects to a pipe (docs/answers-03-r30.md §2).
//
// Why: on 06.12.2026 an edit of the working tree lost the two lines of test/golden/harness.ts that aim a scenario at its
// own folder and pipe, and two runs sent `shutdown` to the pipe the developer works on: four stops, fifteen tabs with
// agents (report §30.5). The rule here allows, it does not forbid: a pipe is a test pipe only by its name, a data folder
// only by lying in the temporary folder. Anything else is refused before a process is started or a pipe is opened.
//
//   assertIsolated({ pipe, data, appdata })  the environment a daemon or a client is about to get
//   mintPipe(kind)                           a new pipe name of this process; it is "own" from here on
//   adopt(pipe)                              a pipe the parent of this process made for it (checked by the same rule)
//   assertOwn(pipe)                          before `shutdown` or `kill`: only a pipe this process made or was given
//   guardClient(client, pipe)                the same, built into the `request` of a daemon client
//   scrub(env)                               an environment without the variables that aim at a daemon or a running app
//   aims(name)                               is this one of those variables
//   installNetGuard()                        net.connect and server.listen refuse the real pipes of this user
//   childOptions(env)                        the same refusal in every Node child: NODE_OPTIONS --require this file
//   unnamedChild(env, appdata)               the one case with no pipe named: a working tree that must refuse
//
// Loaded with `--require` and KERMACH_GUARD_NET=1 it installs the refusal by itself.
'use strict';
// No notification of a test comes to the person, and nothing goes to Telegram.
require('./silent.cjs');
const os = require('os');
const path = require('path');

const WIN = process.platform === 'win32';
/** The user and the APPDATA of the machine. A check may replace both for its daemon: the parent hands the real ones on. */
const REAL_USER = process.env.KERMACH_GUARD_USER || os.userInfo().username;
const REAL_APPDATA = process.env.KERMACH_GUARD_APPDATA || process.env.APPDATA || '';
const TEMP = path.resolve(os.tmpdir());

/** The kinds of test pipes. A new entry point adds its kind here, not a rule of its own. */
const KINDS = ['golden', 'smoke', 'inst', 'upd', 'perf', 'ported', 'test'];
const PIPE_RE = new RegExp(`^\\\\\\\\\\.\\\\pipe\\\\kermach-(${KINDS.join('|')})-[A-Za-z0-9._-]+$`);

const low = (s) => (WIN ? String(s).toLowerCase() : String(s));
const pipeBase = (p) => low(String(p).replace(/^\\\\\.\\pipe\\/i, ''));
/**
 * The pipes the installed apps of this user listen on: stable, next, and the name before the rename. Each has a second
 * one, `<pipe>-browser`, for the command `kermach` (plugins/browser/cli.js).
 */
const realPipes = (user = REAL_USER) =>
  ['kermach', 'kermach-next', 'terminalus'].flatMap((n) => [low(`${n}-${user}`), low(`${n}-${user}-browser`)]);
/** Is `child` the folder `parent` or inside it. */
function inside(child, parent) {
  if (!child || !parent) return false;
  const c = low(path.resolve(child));
  const p = low(path.resolve(parent));
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

/**
 * Why this environment is not isolated; '' — it is.
 * @param {{ pipe?: string, data?: string, appdata?: string }} o
 *   pipe — KERMACH_PIPE; data — KERMACH_DATA; appdata — APPDATA of the process, needed only when data is left to the daemon.
 */
function reason(o) {
  const pipe = String(o.pipe || '');
  const data = String(o.data || '');
  const appdata = String(o.appdata || '');
  if (!pipe) return 'no pipe: the daemon would take the real pipe of this user';
  if (realPipes().includes(pipeBase(pipe))) return `the real pipe ${pipe}`;
  if (WIN ? !PIPE_RE.test(pipe) : !inside(pipe, TEMP)) return `not a test pipe: ${pipe}`;
  if (data) {
    if (inside(data, REAL_APPDATA)) return `the data folder is under the real APPDATA: ${data}`;
    if (!inside(data, TEMP)) return `the data folder is not in the temporary folder: ${data}`;
    return '';
  }
  // The data folder is left to the daemon (the scenario channel-next): then only under an APPDATA of the test's own.
  if (!appdata) return 'no data folder and no APPDATA: the daemon would take the real folder';
  if (low(path.resolve(appdata)) === low(path.resolve(REAL_APPDATA || '.')) || inside(appdata, REAL_APPDATA))
    return 'no data folder under the real APPDATA: the daemon would take the real folder';
  if (!inside(appdata, TEMP)) return `no data folder, and APPDATA is not in the temporary folder: ${appdata}`;
  return '';
}

/** Throws unless the environment is isolated. @param {{ pipe?: string, data?: string, appdata?: string }} o @param {string} [who] */
function assertIsolated(o, who = 'guard') {
  const why = reason(o);
  if (why) throw new Error(`${who}: not isolated, refusing to start (${why})`);
}

/** The pipes this process made or was given. */
const own = new Set();
let minted = 0;
/** A new pipe name of this process. @param {string} kind one of KINDS */
function mintPipe(kind) {
  if (!KINDS.includes(kind)) throw new Error(`guard: unknown kind of test pipe: ${kind}`);
  const pipe = WIN
    ? `\\\\.\\pipe\\kermach-${kind}-${process.pid}-${Date.now().toString(36)}${minted ? `-${minted}` : ''}`
    : path.join(TEMP, `kermach-${kind}-${process.pid}-${Date.now().toString(36)}${minted ? `-${minted}` : ''}.sock`);
  minted++;
  own.add(low(pipe));
  return pipe;
}
/** A pipe the parent of this process made for it. @param {string} pipe */
function adopt(pipe) {
  const why = reason({ pipe, data: TEMP });
  if (why) throw new Error(`guard: cannot adopt a pipe (${why})`);
  own.add(low(pipe));
  return pipe;
}
/** Before `shutdown` or `kill`: a test stops only what it started. @param {string} pipe */
function assertOwn(pipe) {
  if (!pipe || !own.has(low(pipe)))
    throw new Error(`guard: refusing to stop on a pipe this process did not create: ${String(pipe)}`);
}
/** The commands that stop a daemon or a tab. */
const STOPS = new Set(['shutdown', 'kill']);
/**
 * Makes `request` of a daemon client refuse `shutdown` and `kill` on a pipe that is not own.
 * @template {{ request: (cmd: string, o?: any) => Promise<any> }} C @param {C} client @param {string} pipe @returns {C}
 */
function guardClient(client, pipe) {
  const request = client.request.bind(client);
  client.request = (cmd, o) => {
    if (STOPS.has(cmd)) {
      try {
        assertOwn(pipe);
      } catch (e) {
        return Promise.reject(e);
      }
    }
    return request(cmd, o);
  };
  return client;
}

/**
 * The variables that aim a process at a daemon, and those that aim the command `kermach` at a running app: its channel,
 * the signature of the project and the program that runs the command. A tab of Kermach has all of them.
 */
const AIM_RE =
  /^(KERMACH|TERMINALUS)_(DATA|PIPE|CARD|CHANNEL|AUTOSTART|SOUND|HOOK_TOKEN|HOOK_PORT|TAB_KEY|DAEMON_ENTRY|BROWSER_PIPE|BROWSER_AUTH|NODE)$/;
/** Is this variable one of them. @param {string} name */
const aims = (name) => AIM_RE.test(name);
/** A copy of the environment without them: a runner of the suites starts them from nothing. @param {NodeJS.ProcessEnv} env */
function scrub(env) {
  const e = { ...env };
  for (const k of Object.keys(e)) if (aims(k)) delete e[k];
  return e;
}

/** Is this the address of a real pipe of this user. @param {unknown} target */
function isRealPipe(target) {
  const p =
    typeof target === 'string' ? target : target && typeof target === 'object' ? /** @type {any} */ (target).path : '';
  if (typeof p !== 'string' || !/^\\\\[.?]\\pipe\\/i.test(p)) return false;
  return realPipes().includes(pipeBase(p.replace(/^\\\\\?\\/, '\\\\.\\')));
}
let netGuarded = false;
/** net.connect, net.createConnection, socket.connect and server.listen refuse the real pipes of this user. */
function installNetGuard() {
  if (netGuarded) return;
  netGuarded = true;
  const net = require('net');
  const refuse = (what, target) => {
    const p = typeof target === 'string' ? target : target.path;
    throw new Error(`guard: a test may not ${what} the real pipe ${p}`);
  };
  // eslint-disable-next-line typescript/unbound-method -- called below with the socket as `this`
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(...a) {
    // The internal form is connect([options, cb]): look inside it too.
    const first = Array.isArray(a[0]) ? a[0][0] : a[0];
    if (isRealPipe(first)) refuse('connect to', first);
    return connect.apply(this, a);
  };
  // eslint-disable-next-line typescript/unbound-method -- called below with the server as `this`
  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function guardedListen(...a) {
    if (isRealPipe(a[0])) refuse('listen on', a[0]);
    return listen.apply(this, a);
  };
}
/**
 * The environment of a child with the refusal in every Node process below it (a check that makes its pipe name itself
 * and reads nothing from the environment is covered too). @param {NodeJS.ProcessEnv} env
 */
function childOptions(env) {
  const self = __filename.replace(/\\/g, '/');
  const had = env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : '';
  return {
    ...env,
    NODE_OPTIONS: `${had}--require "${self}"`,
    KERMACH_GUARD_NET: '1',
    KERMACH_GUARD_USER: REAL_USER,
    KERMACH_GUARD_APPDATA: REAL_APPDATA,
  };
}

/**
 * The one case that starts a process with no pipe and no data folder named: the test that a working tree which nobody
 * told its channel refuses (D-012, docs/answers-03-r30-2.md §2). `assertIsolated` would refuse it — there is no pipe —
 * so the case comes here instead, and gets an environment in which a daemon that did not refuse still cannot reach
 * the real app: no variable that aims at a daemon except the ones in `keep`, an APPDATA of the test's own in the
 * temporary folder, and the refusal of the real pipes in every Node process below.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} appdata the APPDATA of the child; must lie in the temporary folder and not under the real one
 * @param {{ KERMACH_CHANNEL?: 'next' | 'stable' }} [keep] the only variable the case may name
 */
function unnamedChild(env, appdata, keep = {}) {
  if (!inside(appdata, TEMP) || inside(appdata, REAL_APPDATA) || low(path.resolve(appdata)) === low(TEMP))
    throw new Error(
      `guard: not isolated, refusing to start (the APPDATA of an unnamed child is not a test folder: ${appdata})`,
    );
  for (const k of Object.keys(keep))
    if (k !== 'KERMACH_CHANNEL') throw new Error(`guard: an unnamed child may name only KERMACH_CHANNEL, not ${k}`);
  return childOptions({ ...scrub(env), APPDATA: appdata, ...keep });
}

if (process.env.KERMACH_GUARD_NET === '1') installNetGuard();

module.exports = {
  KINDS,
  REAL_USER,
  REAL_APPDATA,
  realPipes,
  reason,
  assertIsolated,
  mintPipe,
  adopt,
  assertOwn,
  guardClient,
  aims,
  scrub,
  isRealPipe,
  installNetGuard,
  childOptions,
  unnamedChild,
};
