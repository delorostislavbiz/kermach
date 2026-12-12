// kermach diag cpu (t1431): a CPU profile of the main process on a person's request, without restarting the program.
// The inspector profiler is on only for the duration of the measurement and off afterwards; nothing runs without the command.
// It writes <data folder>\diag\cpu-<time>.cpuprofile (open it in DevTools → Performance) and a .txt summary next to it.
'use strict';

const fs = require('fs');
const path = require('path');

// At most 50 s: the command channel drops the connection after 60 s of idleness (onConn in plugins/browser/cli.js).
const MAX_SEC = 50;
const TOP = 25;
let running = false;

/** The time in the file name: 20261028-153012. */
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

/**
 * The summary: functions by their own time (excluding the functions they call), with file:line. Lines in the profile are zero-based.
 * @param {any} prof @param {number} sec
 */
function summary(prof, sec) {
  /** @type {Map<number, any>} */
  const byId = new Map(prof.nodes.map((/** @type {any} */ n) => [n.id, n]));
  /** @type {Map<string, { ms: number, name: string, where: string }>} */
  const self = new Map();
  // Total time includes the called functions: V8 inlines a hot function into its caller, and its own time goes to the caller.
  /** @type {Map<string, { ms: number, name: string, where: string }>} */
  const full = new Map();
  /** @type {Map<number, number>} */
  const parent = new Map();
  for (const n of prof.nodes) for (const c of n.children || []) parent.set(c, n.id);
  /** @param {any} f */
  const keyOf = (f) => {
    const where = f.url ? `${f.url.replace(/^file:\/\/\/?/, '')}:${f.lineNumber + 1}` : '';
    const name = f.functionName || (f.url ? '(анонимная)' : '(без имени)');
    return { key: `${name}|${where}`, name, where };
  };
  /** @param {Map<string, any>} m @param {{ key: string, name: string, where: string }} k @param {number} ms */
  const add = (m, k, ms) => { const s = m.get(k.key) || { ms: 0, name: k.name, where: k.where }; s.ms += ms; m.set(k.key, s); };
  let total = 0;
  const samples = prof.samples || [];
  const deltas = prof.timeDeltas || [];
  for (let i = 0; i < samples.length; i++) {
    const n = byId.get(samples[i]);
    // Step i is the time up to sample i; for the first one, from the start of the measurement.
    const ms = Math.max(0, (deltas[i] || 0) / 1000);
    total += ms;
    if (!n) continue;
    add(self, keyOf(n.callFrame), ms);
    // Recursion: a function that is on the stack twice is counted once.
    const seen = new Set();
    for (let id = n.id; id !== undefined; id = parent.get(id)) {
      const k = keyOf(/** @type {any} */ (byId.get(id)).callFrame);
      if (k.name === '(root)' || seen.has(k.key)) continue;
      seen.add(k.key);
      add(full, k, ms);
    }
  }
  const list = [...self.values()].sort((a, b) => b.ms - a.ms);
  const idle = list.filter((x) => x.name === '(idle)').reduce((a, x) => a + x.ms, 0);
  const busy = total - idle;
  const pct = (/** @type {number} */ ms) => (total ? (ms / total * 100).toFixed(1) : '0.0');
  const out = [`Профиль главного процесса Kermach за ${sec} с: записано ${(total / 1000).toFixed(1)} с, образцов ${samples.length}.`,
    `Занят ${pct(busy)} % времени, простой (idle) ${pct(idle)} %.`,
    `Топ функций по своему времени (без простоя), % от всего замера:`];
  const line = (/** @type {{ ms: number, name: string, where: string }} */ x) => `${pct(x.ms).padStart(5)} %  ${x.ms.toFixed(0).padStart(6)} мс  ${x.name}${x.where ? `  ${x.where}` : ''}`;
  for (const x of list.filter((y) => y.name !== '(idle)').slice(0, TOP)) out.push(line(x));
  out.push('', 'Топ по полному времени (с вызванными функциями):');
  for (const x of [...full.values()].filter((y) => y.name !== '(idle)').sort((a, b) => b.ms - a.ms).slice(0, TOP)) out.push(line(x));
  return out.join('\n');
}

/**
 * Take the main process profile for sec seconds.
 * @param {number} sec @param {string} dataDir the program's data folder
 * @returns {Promise<{ ok: true, profile: string, summary: string, text: string } | { ok: false, code: number, error: string }>}
 */
async function cpuProfile(sec, dataDir) {
  if (!Number.isInteger(sec) || sec < 1 || sec > MAX_SEC) return { ok: false, code: 1, error: `diag cpu: секунд от 1 до ${MAX_SEC}` };
  if (running) return { ok: false, code: 3, error: 'diag cpu: замер уже идёт — дождитесь его конца' };
  running = true;
  const inspector = require('inspector');
  const s = new inspector.Session();
  /** @type {(m: string, p?: object) => Promise<any>} */
  const post = (m, p) => new Promise((res, rej) => s.post(m, p || {}, (e, r) => (e ? rej(e) : res(r))));
  try {
    s.connect();
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval', { interval: 1000 });
    await post('Profiler.start');
    await new Promise((r) => setTimeout(r, sec * 1000));
    const { profile } = await post('Profiler.stop');
    const dir = path.join(dataDir, 'diag');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `cpu-${stamp()}`);
    const text = summary(profile, sec);
    fs.writeFileSync(`${base}.cpuprofile`, JSON.stringify(profile));
    fs.writeFileSync(`${base}.txt`, `${text}\n`);
    return { ok: true, profile: `${base}.cpuprofile`, summary: `${base}.txt`, text };
  } catch (e) {
    return { ok: false, code: 4, error: `diag cpu: сбой профилировщика: ${/** @type {any} */ (e).message || e}` };
  } finally {
    try { await post('Profiler.disable'); } catch { /* the session is already closed */ }
    try { s.disconnect(); } catch { /* already disconnected */ }
    running = false;
  }
}

/** Whether the profiler is on now, for the probe "nothing is on without the command". */
const isRunning = () => running;

module.exports = { cpuProfile, summary, isRunning, MAX_SEC };
