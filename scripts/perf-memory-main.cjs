// The Electron entry of scripts/perf-memory.cjs: a staged app is run as it is, its windows drawn off screen, and its
// project window is loaded with tab churn and output while it is measured from outside. No product code is changed: the
// count of timers (and, with --leak, the leak made on purpose) is a script that the debugger of the window puts into the
// page before the scripts of the page run.
//
//   PM_APP       the staged app folder (its package.json `main` is run)
//   PM_OUT       the result: one JSON line a sample
//   PM_NOTES     the notes: `<ms since epoch> <event>`
//   PM_MINUTES   how long the load goes
//   PM_BASE      the minute whose settled sample the end is compared with
//   PM_SETTLE_MS how long the window rests, with the tabs closed, before a settled sample
//   PM_LEAK      1: the leak made on purpose
//   PM_WHO       1: each timer keeps the line that set it (--who)
//   PM_PROJECT   the folder of the project
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const side = require('./perf-term-side.cjs');
const newTabMenu = require('../test/smoke/new-tab.cjs');

const NOTES = String(process.env.PM_NOTES);
const note = (m) => {
  try {
    fs.appendFileSync(NOTES, `${Date.now()} ${m}\n`);
  } catch {
    // best effort
  }
};
process.on('uncaughtException', (e) => {
  note(`uncaughtException ${String((e && e.stack) || e)}`);
  require('electron').app.exit(1);
});
const electron = require('electron');
const { app, BrowserWindow, dialog } = electron;
dialog.showErrorBox = (_t, m) => note(`showErrorBox ${String(m).split('\n')[0]}`);
dialog.showMessageBox = async () => {
  note('showMessageBox refused');
  return { response: 1, checkboxChecked: false };
};
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize', 'moveTop', 'flashFrame'])
  BrowserWindow.prototype[k] = function () {};
function FakeTray() {
  const self = new Proxy(
    {},
    { get: (_t, k) => (k === 'isDestroyed' ? () => false : k === 'then' ? undefined : () => self) },
  );
  return self;
}
// Off screen rendering, as scripts/perf-term-main.cjs: a window that is only hidden gets about one frame a second.
class OsrWindow extends BrowserWindow {
  constructor(o = {}) {
    super({ ...o, show: false, webPreferences: { ...o.webPreferences, offscreen: true } });
    this.webContents.setFrameRate(30);
  }
}
const wrapped = new Proxy(electron, {
  get: (t, k) => (k === 'Tray' ? FakeTray : k === 'BrowserWindow' ? OsrWindow : t[k]),
});
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? wrapped : load.call(this, request, ...rest);
};

const guard = require('../test/guard.cjs');
const APP = String(process.env.PM_APP);
const OUT = String(process.env.PM_OUT);
const MINUTES = Number(process.env.PM_MINUTES);
const BASE_MINUTE = Number(process.env.PM_BASE);
const SETTLE_MS = Number(process.env.PM_SETTLE_MS);
const LEAK = process.env.PM_LEAK === '1';
const WHO = process.env.PM_WHO === '1';
/** A settled sample reads the timers this many times, a second apart. */
const QUIET_READS = 15;
const PROJECT = String(process.env.PM_PROJECT);
/** The tabs that stand open while the load goes. */
const OPEN = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (row) => fs.appendFileSync(OUT, `${JSON.stringify(row)}\n`);

// --- what is put into the page before its scripts -------------------------------------------------------------------
/** Counts the timers that are set and neither fired nor cleared, and keeps what each is: its delay and who set it. */
function countTimers(withWho) {
  const timeouts = new Map();
  const intervals = new Map();
  // The stack line of the one that called setTimeout or setInterval: after the message, `who` and the wrapper.
  const who = (ms) => `${ms ?? 0} ms ${!withWho ? '' : (new Error().stack.split('\n')[3] || '').trim()}`;
  const set = window.setTimeout;
  const repeat = window.setInterval;
  const clear = window.clearTimeout;
  const stop = window.clearInterval;
  window.setTimeout = function (fn, ms, ...args) {
    if (typeof fn !== 'function') return set.call(window, fn, ms, ...args);
    const id = set.call(
      window,
      function () {
        timeouts.delete(id);
        return fn.apply(this, args);
      },
      ms,
    );
    timeouts.set(id, who(ms));
    return id;
  };
  window.setInterval = function (fn, ms, ...args) {
    const id = repeat.call(window, fn, ms, ...args);
    intervals.set(id, who(ms));
    return id;
  };
  // Either call clears either kind.
  window.clearTimeout = function (id) {
    timeouts.delete(id);
    intervals.delete(id);
    return clear.call(window, id);
  };
  window.clearInterval = function (id) {
    timeouts.delete(id);
    intervals.delete(id);
    return stop.call(window, id);
  };
  window.__pmTimers = () => ({
    timeouts: timeouts.size,
    intervals: intervals.size,
    pending: [...timeouts.values(), ...intervals.values()],
  });
}
/** The leak made on purpose: each new tab leaves a listener, a timer and a few megabytes behind. */
function leak() {
  const kept = [];
  const seen = new Set();
  new MutationObserver(() => {
    for (const tab of document.querySelectorAll('#list .term[data-sid]')) {
      if (seen.has(tab.dataset.sid)) continue;
      seen.add(tab.dataset.sid);
      kept.push(Array.from({ length: 1000000 }, () => 0.5));
      addEventListener('resize', () => tab);
      setInterval(() => tab, 3600000);
    }
  }).observe(document, { childList: true, subtree: true });
}

// --- the window ------------------------------------------------------------------------------------------------------
let page = null;
app.on('web-contents-created', (_e, wc) => {
  wc.on('dom-ready', () => {
    if (!page && side.isProjectPage(wc.getURL())) page = wc;
  });
});

const js = (code) => page.executeJavaScript(code);
const until = async (ask, ms = 120000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const got = await Promise.resolve()
      .then(ask)
      .catch(() => null);
    if (got) return got;
    await sleep(100);
  }
  return null;
};
const press = (selector) =>
  js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.click(); return !!el; })()`);
const ready = () => until(() => js("!!window.__pmTimers && document.documentElement.hasAttribute('data-ready')"));
const tabsNow = () => js("[...document.querySelectorAll('#list .term[data-sid]')].map((t) => t.dataset.sid)");

async function sample(minute, phase) {
  const send = (method) => page.debugger.sendCommand(method);
  const metrics = Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const pid = page.getOSProcessId();
  const own = app.getAppMetrics().find((x) => x.pid === pid);
  // A page at rest sets one-shot timers now and then: a settled sample takes the read with the fewest timers, so that
  // such a timer is not taken for growth, and one that stays is in every read. The counts and the list are of one read.
  let timers = await js('window.__pmTimers()');
  for (let i = 1; phase !== 'load' && i < QUIET_READS; i++) {
    await sleep(1000);
    const next = await js('window.__pmTimers()');
    if (next.pending.length < timers.pending.length) timers = next;
  }
  /** @type {Record<string, unknown>} */
  const row = {
    kind: 'sample',
    phase,
    minute,
    working_set_mb: own ? Math.round(own.memory.workingSetSize / 102.4) / 10 : 0,
    js_heap_mb: Math.round(metrics.JSHeapUsedSize / 104857.6) / 10,
    listeners: metrics.JSEventListeners,
    timeouts: timers.timeouts,
    intervals: timers.intervals,
    pending: timers.pending,
    nodes: metrics.Nodes,
    tabs: (await tabsNow()).length,
    active: await js("document.querySelector('#list .term.on')?.dataset.sid || ''"),
  };
  // The run has a home of its own and makes no conversation: the history of a settled sample is empty, or the page read
  // the journals of someone and the numbers are of no use.
  if (phase !== 'load') {
    const got = await js("window.kermach.plugin.call('history', 'list', { scope: 'all', agent: 'all' })");
    if (!got || got.total !== 0)
      throw new Error(`the history of the run is not empty or did not answer: ${JSON.stringify(got).slice(0, 80)}`);
    row.conversations = got.total;
  }
  put(row);
  note(`sample ${phase} ${JSON.stringify(row)}`);
}

let floods = 0;
let opened = 0;
let closed = 0;
/** The tabs of the load, oldest first. */
const mine = [];

async function openTab(client) {
  const before = new Set(await tabsNow());
  await js(newTabMenu.choose('addShell'));
  const sid = await until(async () => (await tabsNow()).find((s) => !before.has(s)));
  if (!sid) throw new Error('a new tab did not come');
  opened++;
  mine.push(sid);
  // The shell prints its prompt first; then the command that pours.
  await until(async () => String((await client.request('read', { sid })).text).trim());
  client.send('write', { sid, data: 'node flood.cjs\r' });
  return sid;
}

async function closeTab(sid) {
  await press(`#list .term[data-sid="${String(sid)}"] [data-close]`);
  if (!(await until(async () => !(await tabsNow()).includes(sid)))) throw new Error('a tab did not close');
  closed++;
}

/** Closes every tab of the load, lets the window rest, collects the garbage and takes a sample. */
async function settled(minute, phase) {
  while (mine.length) await closeTab(mine.shift());
  await sleep(SETTLE_MS);
  await page.debugger.sendCommand('HeapProfiler.collectGarbage');
  await sleep(1000);
  await sample(minute, phase);
}

async function cycle(client) {
  const sid = await openTab(client);
  const poured = await until(async () => String((await client.request('read', { sid })).text).includes('FLOOD-END'));
  if (!poured) {
    // Only on this way out: what the tab holds now, and whether its output ends later.
    const text = async () => String((await client.request('read', { sid })).text);
    note(`floods ${floods}, opened ${opened}, ${sid} at the limit: ${JSON.stringify((await text()).slice(-600))}`);
    const from = Date.now();
    const late = await until(async () => (await text()).includes('FLOOD-END'), 90000);
    note(
      `late: ${late ? `ended after ${Date.now() - from} ms more` : 'never in 90 s'}: ${JSON.stringify((await text()).slice(-600))}`,
    );
    throw new Error('the output of a tab did not end');
  }
  floods++;
  // A switch to the oldest tab and back: hidden terminals are shown again.
  await press(`#list .term[data-sid="${mine[0]}"]`);
  await sleep(500);
  await press(`#list .term[data-sid="${String(sid)}"]`);
  await sleep(1500);
  while (mine.length > OPEN) await closeTab(mine.shift());
}

async function measure() {
  if (!(await until(() => page, 60000))) throw new Error('no project page');
  page.setBackgroundThrottling(false);
  page.debugger.attach('1.3');
  const send = (method, params) => page.debugger.sendCommand(method, params);
  await send('Page.enable');
  const before = LEAK ? [countTimers, leak] : [countTimers];
  for (const fn of before)
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${fn.toString()})(${WHO})` });
  await send('Performance.enable');
  // The script runs before the scripts of the page only in a document that is loaded after it was added.
  const loaded = new Promise((r) => page.once('dom-ready', r));
  page.reload();
  await loaded;
  if (!(await ready())) throw new Error('the page did not get ready with the count of timers in it');

  guard.assertIsolated(
    { pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA, appdata: process.env.APPDATA },
    'perf-memory-main',
  );
  const daemon = require(path.join(APP, 'daemon', 'client.js'));
  const client = await until(() => daemon.connect({ role: 'client', name: 'perf-memory' }));
  if (!client) throw new Error('no daemon');

  // One tab of each kind the load opens (a shell) is opened and closed before the start: what the page makes on its
  // first tab stays for good and is no leak.
  await openTab(client);
  await sleep(2000);
  await settled(0, 'start');

  const from = Date.now();
  let minute = 1;
  let based = false;
  while (minute <= MINUTES) {
    if (process.env.KERMACH_PERF_STOP && fs.existsSync(process.env.KERMACH_PERF_STOP)) {
      throw new Error(`stopped: ${process.env.KERMACH_PERF_STOP} exists`);
    }
    await cycle(client);
    if (Date.now() - from < minute * 60000) continue;
    if (!based && minute >= BASE_MINUTE) {
      based = true;
      await settled(minute, 'base');
    } else if (minute < MINUTES) await sample(minute, 'load');
    minute = Math.floor((Date.now() - from) / 60000) + 1;
  }
  await settled(MINUTES, 'end');
  put({ kind: 'load', opened, closed, floods, project: PROJECT });
  client.close();
}

let first = false;
app.on('browser-window-created', (_e, w) => {
  if (first) return;
  first = true;
  w.once('ready-to-show', () => {
    note('ready-to-show');
    measure().then(
      () => {
        note('measured, quit');
        app.quit();
      },
      (e) => {
        note(`measure failed ${String((e && e.stack) || e)}`);
        put({ kind: 'error', error: String((e && e.message) || e) });
        app.exit(1);
      },
    );
  });
});
{
  const entry = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).main || 'main/main.js';
  require(path.join(APP, entry));
}
