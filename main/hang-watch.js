// @ts-check
// A trap for hangs of Kermach's main thread (t1585, permanent since t1862): it runs the whole time the program is open.
// Every 200 ms the main thread writes the time into shared memory and measures by how much its own timer was late.
// If it was late by 300 ms or more, a "main thread hang: N ms" line goes to main.log, no more often than once a minute
// (the ones skipped within the minute are reported as a count and the longest in the next line).
// A Worker thread looks at the time every 250 ms. If the main thread does not answer for over 2 s, the worker connects to it through the inspector
// (Session.connectToMainThread), takes a profile until the pause ends, and writes <data folder>\diag\hang-<time>.cpuprofile and a .txt summary
// (like kermach diag cpu, diag-cpu.js). A profile is taken no more often than every 10 minutes; diag\ keeps the 30 newest files.
// Who held the thread (t1993): the profile starts after the pause and does not see a single synchronous call (d932). So wrapSync()
// wraps the main process's synchronous calls: fs.*Sync, child_process (spawnSync, execSync, execFileSync and the synchronous
// start of spawn, fork, exec, execFile), Atomics.wait. A call longer than 500 ms gives a line "synchronous call N ms: name path/command; stack: …".
// If the trap's timer saw a gap over 2 s that no wrapped call explains, a line "pause N ms, no synchronous call" is written
// with the count and time of wrapped calls during the pause, and the CPU and memory of the process and the system.
// KERMACH_HANG_WATCH=0 turns the trap and the wrappers off (to measure their cost).
// A pause for the probe comes only from the variable KERMACH_HANG_TEST (a list of "after ms:length ms"); an ordinary run has none.
'use strict';

const path = require('path');
const os = require('os');
const { performance } = require('perf_hooks');

/** Atomics.wait from before wrapping: the probe's pause (hangTestPause) must stay at the top of the profile by itself, without a wrapper over it. */
const ATOMICS_WAIT = Atomics.wait;

const TICK_MS = 200;
const SHORT_MS = 300;
const SHORT_EVERY_MS = 60000;
const LIMIT_MS = 2000;
const PROFILE_EVERY_MS = 600000;
const DIAG_KEEP = 30;
// A profile no longer than 20 s: Chromium kills a main thread that hangs longer anyway (d427).
const MAX_PROFILE_MS = 20000;

/** The thread's code as a string, so it does not depend on a neighbouring file when packaged. */
const WORKER = `
'use strict';
const { workerData, parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const inspector = require('inspector');
const { summary } = require(workerData.diagCpu);
const beat = new Float64Array(workerData.sab);
const t0 = Date.now();
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
let busy = false;
let last = -Infinity;
// Своё опоздание потока ловушки (t2086): его тик 250 мс опоздал так же, как главный, — стоял весь процесс (сон, система),
// а не только главный поток.
let prevTick = Date.now();
let selfLate = [];
// В папке diag остаются keep самых новых файлов.
function prune(dir) {
  const files = fs.readdirSync(dir).map((f) => { try { return { f, t: fs.statSync(path.join(dir, f)).mtimeMs }; } catch { return null; } })
    .filter((x) => x).sort((a, b) => b.t - a.t);
  for (const x of files.slice(workerData.keep)) { try { fs.rmSync(path.join(dir, x.f), { force: true }); } catch {} }
}
async function profile(lag) {
  busy = true;
  last = Date.now();
  const s = new inspector.Session();
  const post = (m, p) => new Promise((res, rej) => s.post(m, p || {}, (e, r) => (e ? rej(e) : res(r))));
  try {
    s.connectToMainThread();
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval', { interval: 1000 });
    await post('Profiler.start');
    const from = Date.now();
    // До конца паузы: главный поток снова пишет время — значит отпустило.
    while (Date.now() - beat[0] > 1000 && Date.now() - from < workerData.maxMs) await new Promise((r) => setTimeout(r, 100));
    const sec = Math.round((Date.now() - from) / 100) / 10;
    const { profile } = await post('Profiler.stop');
    const dir = path.join(workerData.dataDir, 'diag');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, 'hang-' + stamp());
    const late = selfLate.filter((x) => x.at >= from - lag - 1000).reduce((m, x) => Math.max(m, x.ms), 0);
    const first = firstSample(profile);
    const text = 'Главный поток не отвечал ' + (lag / 1000).toFixed(1) + ' с, через ' + ((Date.now() - t0) / 1000).toFixed(0) + ' с после запуска.\\n'
      + 'Поток ловушки за эту паузу опаздывал до ' + late + ' мс: '
      + (late >= 1000 ? 'стоял весь процесс (сон, система, диск), не только главный поток' : 'поток ловушки работал — стоял только главный поток') + '.\\n'
      + 'Первый образец профиля (' + first.ms + ' мс до него) — ' + first.name + '. Если главный поток стоял в коде JS, это и есть причина;'
      + ' если в нативном вызове или без процессора, профиль начинается после паузы, и это уже работа после неё (t2086).\\n'
      + summary(profile, sec);
    fs.writeFileSync(base + '.cpuprofile', JSON.stringify(profile));
    fs.writeFileSync(base + '.txt', text + '\\n');
    try { prune(dir); } catch {}
    parentPort.postMessage({ hang: base + '.txt', lag });
  } catch (e) {
    parentPort.postMessage({ error: String(e && e.message || e) });
  } finally {
    try { await post('Profiler.disable'); } catch {}
    try { s.disconnect(); } catch {}
    busy = false;
  }
}
// Первый образец профиля: timeDelta — от старта профилировщика до первого шага главного потока, кадр — что выполнилось первым.
function firstSample(p) {
  try {
    const n = p.nodes.find((x) => x.id === p.samples[0]);
    const f = n.callFrame;
    const where = f.url ? f.url.replace('file:///', '') + ':' + (f.lineNumber + 1) : '';
    return { ms: Math.round((p.timeDeltas[0] || 0) / 1000), name: (f.functionName || '(анонимная)') + (where ? ' ' + where : '') };
  } catch { return { ms: 0, name: 'нет образцов' }; }
}
setInterval(() => {
  const nowT = Date.now();
  const selfMs = nowT - prevTick - 250;
  prevTick = nowT;
  if (selfMs > 100) selfLate.push({ at: nowT, ms: selfMs });
  selfLate = selfLate.filter((x) => nowT - x.at < 60000);
  const lag = Date.now() - beat[0];
  if (!busy && lag > workerData.limitMs && Date.now() - last >= workerData.every) profile(lag);
}, 250);
`;

// ── Who held the thread (t1993) ──
const LONG_MS = 500;
/** Lines about long calls: no more than 30 per minute; the skipped ones are reported as a count in the next line. */
const LONG_LINES_PER_MIN = 30;
const CP_NAMES = ['spawnSync', 'execSync', 'execFileSync', 'spawn', 'fork', 'exec', 'execFile'];
/** For these fs calls the second argument is a path too. For the others it is not written: for writeFileSync it is the file content. */
const FS_TWO_PATHS = new Set(['renameSync', 'copyFileSync', 'linkSync', 'symlinkSync', 'cpSync']);
const ARG_MAX = 300;

/** The count of wrapped calls: in total (the wrapper's cost in the probe) and per window of the trap timer (the pause line). */
const sync = {
  installed: false,
  calls: 0,
  winCalls: 0,
  winMs: 0,
  winMax: 0,
  winMaxName: '',
  /** @type {((m: string) => void) | null} */
  log: null,
  /** @type {string[]} lines before start(): the journal of main.js is not connected yet */
  queue: [],
  minuteFrom: 0,
  minuteLines: 0,
  skipped: 0,
  /** @type {Map<string, Function>} the original functions, only for measuring the cost in the probe */
  originals: new Map(),
};
let depth = 0;
let reporting = false;

/** @param {any} a */
function argText(a) {
  if (typeof a === 'string') return a;
  if (typeof a === 'number') return `fd ${a}`;
  if (Buffer.isBuffer(a)) return a.toString();
  if (a instanceof URL) return a.href;
  return '';
}

/** What exactly was called: a path, a command or a wait timeout. It never writes file content, input or env. @param {string} name @param {IArguments} args */
function describe(name, args) {
  let s = '';
  if (name === 'Atomics.wait') s = `срок ${args[3] === undefined ? 'без срока' : `${args[3]} мс`}`;
  else if (name.startsWith('fs.')) {
    s = argText(args[0]);
    if (FS_TWO_PATHS.has(name.slice(3)) && argText(args[1])) s += ` → ${argText(args[1])}`;
  } else {
    s = argText(args[0]);
    if (Array.isArray(args[1])) s += ' ' + args[1].map((x) => (typeof x === 'string' ? x : '')).join(' ');
  }
  s = s.replace(/[\r\n]+/g, ' ');
  return s.length > ARG_MAX ? s.slice(0, ARG_MAX) + '…' : s;
}

/** @param {string} line */
function syncLog(line) {
  if (sync.log) sync.log(line);
  else if (sync.queue.length < 20) sync.queue.push(line);
}

/** A line about a long call. An error here must not interfere with the call itself. @param {string} name @param {number} ms @param {IArguments} args @param {Function} w */
function longCall(name, ms, args, w) {
  if (reporting) return;
  reporting = true;
  try {
    const now = Date.now();
    if (now - sync.minuteFrom >= 60000) { sync.minuteFrom = now; sync.minuteLines = 0; }
    if (sync.minuteLines >= LONG_LINES_PER_MIN) { sync.skipped++; return; }
    sync.minuteLines++;
    const o = { stack: '' };
    Error.captureStackTrace(o, w);
    const stack = String(o.stack).split('\n').slice(1, 9).map((l) => l.trim().replace(/^at /, '')).join(' ← ');
    const more = sync.skipped ? ` (до неё не записано строк о вызовах: ${sync.skipped})` : '';
    sync.skipped = 0;
    syncLog(`синхронный вызов ${Math.round(ms)} мс: ${name} ${describe(name, args)}; стек: ${stack || '—'}${more}`);
  } catch {} finally { reporting = false; }
}

/** The wrapper: times the call; longer than 500 ms gives a line. A nested wrapped call is measured by the outer one. @param {string} name @param {Function} f */
function wrap(name, f) {
  /** @this {any} */
  const w = function () {
    if (depth) return f.apply(this, arguments);
    depth = 1;
    const t = performance.now();
    try {
      return f.apply(this, arguments);
    } finally {
      depth = 0;
      const ms = performance.now() - t;
      sync.calls++;
      sync.winCalls++;
      sync.winMs += ms;
      if (ms > sync.winMax) { sync.winMax = ms; sync.winMaxName = name; }
      if (ms > LONG_MS) longCall(name, ms, arguments, w);
    }
  };
  // Properties of the original function are copied to the wrapper: realpathSync.native, util.promisify.custom of exec and execFile (non-enumerable).
  for (const k of Reflect.ownKeys(f)) {
    if (k === 'prototype' || k === 'arguments' || k === 'caller') continue;
    const d = Object.getOwnPropertyDescriptor(f, k);
    if (d) try { Object.defineProperty(w, k, d); } catch {}
  }
  sync.originals.set(name, f);
  return w;
}

/**
 * Wrap the main process's synchronous calls (t1993). Call it as early as possible: a module that took a function
 * by destructuring before the wrap (exec-worker.js, execFileSync) keeps the original. A repeated call does nothing.
 * @param {NodeJS.ProcessEnv} [env]
 */
function wrapSync(env = process.env) {
  if (sync.installed || env.KERMACH_HANG_WATCH === '0') return;
  sync.installed = true;
  const fs = require('fs');
  const cp = require('child_process');
  /** @param {any} obj @param {string} key @param {string} name */
  const put = (obj, key, name) => {
    try { if (typeof obj[key] === 'function') obj[key] = wrap(name, obj[key]); } catch {}
  };
  for (const k of Object.keys(fs)) if (k.endsWith('Sync')) put(fs, k, `fs.${k}`);
  for (const k of CP_NAMES) put(cp, k, `child_process.${k}`);
  put(Atomics, 'wait', 'Atomics.wait');
}

/** The timer window: wrapped calls since the previous tick; the count is reset. */
function takeWindow() {
  const w = { calls: sync.winCalls, ms: sync.winMs, max: sync.winMax, name: sync.winMaxName };
  sync.winCalls = 0;
  sync.winMs = 0;
  sync.winMax = 0;
  sync.winMaxName = '';
  return w;
}

/** The pause line for a pause that no wrapped call explains (more than 500 ms of pause beyond the longest call).
 * @param {number} late @param {{ calls: number, ms: number, max: number, name: string }} w @param {number} cpuMs @param {(m: string) => void} log */
function pauseLine(late, w, cpuMs, log) {
  if (w.max >= late - LONG_MS) return;
  try {
    const mb = (/** @type {number} */ x) => Math.round(x / 1048576);
    const m = process.memoryUsage();
    const head = w.max > LONG_MS
      ? `пауза ${late} мс, синхронный вызов объясняет только ${Math.round(w.max)} мс (${w.name})`
      : `пауза ${late} мс, синхронного вызова не было`;
    const calls = w.calls ? `обёрнутых вызовов за паузу ${w.calls} на ${Math.round(w.ms)} мс, самый долгий ${Math.round(w.max)} мс (${w.name})` : 'обёрнутых вызовов за паузу нет';
    log(`${head}; ${calls}; процессор процесса за паузу ${cpuMs} мс; память процесса: rss ${mb(m.rss)} МБ, куча ${mb(m.heapUsed)} из ${mb(m.heapTotal)} МБ, `
      + `вне кучи ${mb(m.external)} МБ; свободно в системе ${mb(os.freemem())} из ${mb(os.totalmem())} МБ`);
  } catch {}
}

/**
 * Start the trap. A thread start error gives a journal line, and the program keeps working.
 * @param {{ dataDir: string, log: (m: string) => void, env?: NodeJS.ProcessEnv }} o
 */
function start({ dataDir, log, env = process.env }) {
  testPauses(env.KERMACH_HANG_TEST, log);
  if (env.KERMACH_HANG_WATCH === '0') { log('ловушка зависания выключена: KERMACH_HANG_WATCH=0'); return; }
  wrapSync(env);
  sync.log = log;
  for (const line of sync.queue.splice(0)) log(line);
  try {
    const { Worker } = require('worker_threads');
    const sab = new SharedArrayBuffer(8);
    const beat = new Float64Array(sab);
    beat[0] = Date.now();
    let lastLine = -Infinity;
    let skipped = 0;
    let skippedMax = 0;
    let cpu = process.cpuUsage();
    takeWindow();
    const tick = setInterval(() => {
      const now = Date.now();
      const late = now - beat[0] - TICK_MS;
      beat[0] = now;
      const win = takeWindow();
      const c = process.cpuUsage();
      const cpuMs = Math.round((c.user - cpu.user + c.system - cpu.system) / 1000);
      cpu = c;
      // The gap between ticks is late + TICK_MS; the threshold is the same as the trap thread's: otherwise a 2.0 s pause gives a snapshot without a line (t2086).
      if (late + TICK_MS > LIMIT_MS) pauseLine(late, win, cpuMs, log);
      if (late < SHORT_MS) return;
      if (now - lastLine < SHORT_EVERY_MS) { skipped++; skippedMax = Math.max(skippedMax, late); return; }
      const more = skipped ? `; за прошлую минуту ещё ${skipped}, самое долгое ${skippedMax} мс` : '';
      log(`подвисание главного потока: ${late} мс${more}`);
      lastLine = now;
      skipped = 0;
      skippedMax = 0;
    }, TICK_MS);
    tick.unref();
    const w = new Worker(WORKER, {
      eval: true,
      workerData: { sab, dataDir, diagCpu: path.join(__dirname, 'diag-cpu.js'), limitMs: LIMIT_MS, maxMs: MAX_PROFILE_MS, every: PROFILE_EVERY_MS, keep: DIAG_KEEP },
    });
    w.unref();
    w.on('message', (m) => {
      if (m.hang) log(`ловушка зависания: главный поток не отвечал ${(m.lag / 1000).toFixed(1)} с, профиль: ${m.hang}`);
      else if (m.error) log(`ловушка зависания: профиль не снят: ${m.error}`);
    });
    w.on('error', (e) => { clearInterval(tick); log(`ловушка зависания: поток упал: ${e && e.message || e}`); });
  } catch (e) {
    log(`ловушка зависания не запущена: ${/** @type {any} */ (e).message || e}`);
  }
}

/** A synchronous pause that the probe must find at the top of the profile. A wait, not a loop: like the real synchronous fork and fs at startup,
 * and V8 does not inline the function into its caller (a hot loop was inlined, and listOnTimeout was at the top).
 * @param {number} ms @param {(m: string) => void} log */
function hangTestPause(ms, log) {
  log(`проба: пауза главного потока ${ms} мс`);
  ATOMICS_WAIT(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** For the probe only: KERMACH_HANG_TEST="15000:6000,130000:6000". @param {string | undefined} spec @param {(m: string) => void} log */
function testPauses(spec, log) {
  if (!spec) return;
  for (const part of spec.split(',')) {
    const [at, ms] = part.split(':').map(Number);
    if (!(at >= 0 && ms > 0)) continue;
    setTimeout(hangTestPause, at, ms, log);
  }
}

module.exports = { start, wrapSync, sync, TICK_MS, SHORT_MS, LIMIT_MS, LONG_MS, PROFILE_EVERY_MS, DIAG_KEEP };
