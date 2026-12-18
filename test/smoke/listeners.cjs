// The close-and-reopen test of main's listeners (docs/main-design.md §1.8, step 2; docs/answers-04-s10.md §3 part A 3).
// Runs the real app (dist/main/main.js) inside Electron with its own data dir and daemon pipe; no window is ever shown.
// For each kind of window main opens from its pages, while another window keeps the app alive:
//   the Projects window, the Dashboard, the Tasks window, the Automations window, and the project window (three shell
//   tabs of its own),
// it opens the window and closes it CYCLES times. Two snapshots per cycle, one with the window open and one after it
// closed. Every number must stay at most the baseline (the second cycle: registration is lazy per kind of window):
//   - ipcMain: the listeners per channel, and the invoke handlers;
//   - app, nativeTheme, screen, powerMonitor, process, the default session, the project's site sessions, the window
//     that stays open: the listeners per event (what main adds to long-lived emitters);
//   - the reopened window and its webContents: the listeners per event (the same for each new window);
//   - main's IPC adapter: the channels it registered;
//   - DaemonLink: the onClient subscribers; each live wire client: its listeners per event, and how many attach
//     subscriptions are not detached; the number of live wire clients;
//   - MainRuntime: the root fibers that are still running (runtime.runFork, ended by Fiber.addObserver);
//   - main's per-window tables: main/terminals/state.ts (subs, early, reviveBegun, firstListTimers, stateSubs, …) and
//     the plugin main parts alive (main/plugin-bridge.ts count());
//   - the windows and webContents Electron has.
// A number is the smallest of the reads 300 ms apart, read until SAMPLES reads in a row are the same (at most MAX_READS),
// so a listener or a timer fiber that lives for one request is not taken for a leak; a leak stays in every read. For the
// project window also: one daemon `updated` gives the same number of term:changed to the new window in each cycle (a
// leaked listener per window shows as a double delivery), and each close writes «главная часть остановлена — окно
// проекта закрыто» once per main part it ends.
// Instrumentation is from outside: Module._load wraps main's runtime.js and daemon-link.js exports, the prototype of
// daemon-wire.js DaemonClient is wrapped; main's code is not changed. A wrapper that did not bind fails the run.
// Usage: electron test/smoke/listeners.cjs   (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT; LISTENERS_CYCLES;
// SMOKE_PAGES: the value of the app's switch --pages, for the new pages; without it the app gets no switch)
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { EventEmitter } = require('events');
const OUT = process.env.SMOKE_OUT;
const lines = [];
const done = (ok) => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {
    // the dump is optional: the result file is what counts
  }
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'listeners');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const PAGES = process.env.SMOKE_PAGES || '';
/**
 * The Projects window's page of this run: the new one is /dist/projects.html. Without the switch it is the default of the
 * channel: new in channel next, legacy in stable (main/pages.ts DEFAULTS, docs/answers-05-pages-ab.md §3.1 and §3.2).
 */
const PROJECTS_NEW = PAGES ? /projects:next/.test(PAGES) : process.env.KERMACH_CHANNEL === 'next';
const PROJECTS_PAGE = PROJECTS_NEW ? /\/dist\/projects\.html/ : /renderer\/projects\.html/;
const CYCLES = Math.max(3, Number(process.env.LISTENERS_CYCLES) || 5);
const SAMPLES = 3;
const MAX_READS = 20;
const { app, BrowserWindow, ipcMain } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const { appEntry } = require('../app-entry.cjs');
const MAIN = appEntry(ROOT).mainDir;

// ---- instrumentation, before main loads ----

/** The live root fibers of MainRuntime, and how many it forked in all. */
const fibers = { live: new Set(), forked: 0, bound: false };
/** DaemonLink's onClient subscribers, and whether the wrapper bound. */
const link = { onClient: 0, obj: null };
/** The wire clients main made (DaemonClient of daemon-wire.js), and the attach subscriptions not detached. */
const clients = new Set();
const subs = { live: 0, made: 0 };

/** A copy of a module's exports with some members replaced: getters to the rest, so later reads still see them. */
const withOwn = (real, own) => {
  const o = {};
  for (const k of Object.keys(real))
    if (!(k in own) && k !== '__esModule') Object.defineProperty(o, k, { enumerable: true, get: () => real[k] });
  for (const [k, v] of Object.entries(own)) Object.defineProperty(o, k, { enumerable: true, value: v });
  if (real.__esModule) Object.defineProperty(o, '__esModule', { value: true });
  return o;
};

const RUNTIME = path.join(MAIN, 'runtime.js');
const LINK = path.join(MAIN, 'daemon-link.js');
const WIRE = path.join(MAIN, 'daemon-wire.js');
const wrapped = new Map();
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  const real = origLoad.apply(this, arguments);
  if (!/runtime|daemon-link|daemon-wire/.test(String(request))) return real;
  let file = '';
  try {
    file = Module._resolveFilename(request, parent, isMain);
  } catch {
    return real;
  }
  if (wrapped.has(file)) return wrapped.get(file);
  let out = real;
  if (file === RUNTIME) {
    out = withOwn(real, {
      makeMainRuntime: (o) => {
        const mr = real.makeMainRuntime(o);
        const rt = mr.runtime;
        const runFork = rt.runFork;
        rt.runFork = function (...a) {
          const f = runFork.apply(this, a);
          fibers.forked++;
          fibers.live.add(f);
          f.addObserver(() => fibers.live.delete(f));
          return f;
        };
        fibers.bound = rt.runFork !== runFork;
        return mr;
      },
    });
  } else if (file === LINK) {
    out = withOwn(real, {
      create: (o) => {
        const l = real.create(o);
        const onClient = l.onClient;
        l.onClient = (fn) => {
          link.onClient++;
          return onClient(fn);
        };
        if (l.onClient !== onClient) link.obj = l;
        return l;
      },
    });
  } else if (file === WIRE) {
    const P = real.DaemonClient && real.DaemonClient.prototype;
    if (P && !P.__counted) {
      P.__counted = true;
      for (const m of ['on', 'addListener', 'once', 'prependListener']) {
        P[m] = function (...a) {
          clients.add(this);
          return EventEmitter.prototype[m].apply(this, a);
        };
      }
      const attach = P.attach;
      P.attach = async function (...a) {
        const r = await attach.apply(this, a);
        subs.made++;
        subs.live++;
        const detach = r.detach;
        let off = false;
        r.detach = () => {
          if (!off) {
            off = true;
            subs.live--;
          }
          return detach();
        };
        return r;
      };
    }
  }
  wrapped.set(file, out);
  return out;
};

/** The sends of each channel to each webContents: the double delivery of step 2 of §1.8. */
const sends = new Map();
app.on('web-contents-created', (_e, wc) => {
  const send = wc.send.bind(wc);
  const id = wc.id;
  wc.send = function (ch, ...a) {
    const m = sends.get(id) || new Map();
    sends.set(id, m);
    m.set(ch, (m.get(ch) || 0) + 1);
    return send(ch, ...a);
  };
});
/** The windows in the order they were made. */
const made = [];
app.on('browser-window-created', (_e, w) => made.push(w));

// ---- the snapshot ----

const counts = (prefix, em, out) => {
  if (!em || typeof em.eventNames !== 'function') return;
  for (const n of em.eventNames()) out[`${prefix} ${String(n)}`] = em.listenerCount(n);
};

const req = (rel) => require(path.join(MAIN, rel));
const partitions = new Set();

/** One read of every number. anchor: the windows that stay open; fresh: the window of the cycle, or null. */
function read(anchor, fresh) {
  const o = {};
  counts('ipcMain', ipcMain, o);
  if (ipcMain._invokeHandlers) o['ipcMain invoke handlers'] = ipcMain._invokeHandlers.size;
  counts('app', app, o);
  counts('nativeTheme', electron.nativeTheme, o);
  counts('screen', electron.screen, o);
  counts('powerMonitor', electron.powerMonitor, o);
  counts('process', process, o);
  counts('session default', electron.session.defaultSession, o);
  for (const p of partitions) counts(`session ${p}`, electron.session.fromPartition(p), o);
  for (const [i, w] of anchor.entries()) {
    if (w.isDestroyed()) continue;
    counts(`anchor${i} window`, w, o);
    counts(`anchor${i} webContents`, w.webContents, o);
  }
  if (fresh && !fresh.isDestroyed()) {
    counts('fresh window', fresh, o);
    counts('fresh webContents', fresh.webContents, o);
  }
  o['adapter channels'] = req('ipc/adapter.js').registered().size;
  o['link onClient'] = link.onClient;
  const live = [...clients].filter((c) => !c.closed);
  o['wire clients live'] = live.length;
  for (const [i, c] of live.entries()) counts(`wire${i}`, c, o);
  o['wire attach not detached'] = subs.live;
  o['MainRuntime fibers live'] = fibers.live.size;
  const st = req('terminals/state.js');
  for (const [k, v] of Object.entries(st)) {
    if (v instanceof Map || v instanceof Set) o[`terminals/state ${k}`] = v.size;
  }
  let inner = 0;
  for (const m of st.subs.values()) inner += m.size;
  o['terminals/state subs (sids)'] = inner;
  o['plugin-bridge main parts'] = req('plugin-bridge.js').count();
  o['electron windows'] = wins().length;
  o['electron webContents'] = electron.webContents.getAllWebContents().length;
  return o;
}

/** The smallest of the reads, per number: read until SAMPLES reads in a row are the same, at most MAX_READS. */
async function snap(anchor, fresh) {
  let best = null;
  let same = 0;
  let last = '';
  for (let i = 0; i < MAX_READS && same < SAMPLES; i++) {
    if (i) await sleep(300);
    const o = read(anchor, fresh);
    const text = JSON.stringify(o);
    same = text === last ? same + 1 : 1;
    last = text;
    if (!best) best = o;
    else {
      for (const k of new Set([...Object.keys(best), ...Object.keys(o)])) best[k] = Math.min(best[k] ?? 0, o[k] ?? 0);
    }
  }
  return best;
}

/** What grew against the baseline: [key, base, now]. */
const grown = (base, now) =>
  Object.keys(now)
    .filter((k) => (now[k] || 0) > (base[k] || 0))
    .map((k) => [k, base[k] || 0, now[k]]);

// ---- the windows ----

const loaded = async (w, ms = 20000) => {
  for (let t = 0; t < ms && !w.isDestroyed(); t += 200) {
    if (!w.webContents.isLoading() && w.webContents.getURL()) return true;
    await sleep(200);
  }
  return false;
};
/** The first window made after `from` (an index into made) whose address matches re. */
const newWindow = async (from, re, ms = 20000) => {
  for (let t = 0; t < ms; t += 200) {
    const w = made.slice(from).find((x) => !x.isDestroyed() && re.test(x.webContents.getURL()));
    if (w) return w;
    await sleep(200);
  }
  return null;
};
const closeWin = (w) =>
  new Promise((resolve) => {
    if (w.isDestroyed()) return resolve('gone');
    const t = setTimeout(() => {
      if (!w.isDestroyed()) w.destroy();
      resolve('destroyed after 10 s');
    }, 10000);
    w.once('closed', () => {
      clearTimeout(t);
      resolve('closed');
    });
    w.close();
  });
const js = (w, code) => w.webContents.executeJavaScript(code);
const mainLog = () => {
  try {
    return fs.readFileSync(path.join(process.env.SMOKE_DATA, 'logs', 'main.log'), 'utf8');
  } catch {
    return '';
  }
};
const STOP_LINE = 'главная часть остановлена — окно проекта закрыто';
/** Every snapshot of the run, by kind of window (env LISTENERS_DUMP: a file to write them to). */
const dump = {};

void app.whenReady().then(async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  const client = require(path.join(ROOT, 'daemon', 'client.js'));
  let c = null;
  try {
    // The project window of --project, loaded.
    let project = null;
    for (let i = 0; i < 60 && !project; i++) {
      await sleep(500);
      project = wins().find((w) => /index\.html/.test(w.webContents.getURL()) && !w.webContents.isLoading());
    }
    check('the project window loaded', !!project);
    if (!project) return done(false);
    check('the wrappers bound: MainRuntime.runFork, DaemonLink.onClient', fibers.bound && !!link.obj);
    for (let i = 0; i < 60 && !c; i++) {
      c = await client.connect({ log: () => {} });
      if (c) guard.guardClient(c, process.env.KERMACH_PIPE);
      else await sleep(500);
    }
    check('daemon pipe is there within 30 s', !!c);
    if (!c) return done(false);
    const info = await js(project, 'window.kermach.project.info()');
    check('the project window knows its project', !!(info && info.id), info ? info.id : 'null');
    if (!info) return done(false);
    try {
      partitions.add(require(path.join(ROOT, 'plugins', 'browser', 'main.js')).partitionOf(info.id));
    } catch {
      // no Browser plugin: no site session to count
    }
    // Three shell tabs of the project, from its page as a click on «+» makes them: the reopened window attaches them.
    for (let i = 0; i < 3; i++) await js(project, "window.kermach.term.create('shell', 100, 30)");
    await sleep(1500);

    // The Projects window is opened from the project page as its header button does; after its own cycles it is opened
    // once more and stays: the anchor of the other kinds.
    let from = 0;
    let projects = null;

    /**
     * One kind: open → snapshot → close → snapshot, CYCLES times. open(): starts the opening; re: the window's address;
     * anchor: the windows that stay open. extra(w, i): more checks of one cycle, returns numbers to compare.
     */
    const kind = async (name, anchor, open, re, extra) => {
      const rows = [];
      let failedOpen = '';
      for (let i = 0; i < CYCLES; i++) {
        const at = made.length;
        await open();
        const w = await newWindow(at, re);
        if (!w || !(await loaded(w))) {
          failedOpen = `cycle ${i + 1}: no window`;
          break;
        }
        await sleep((extra && extra.settle) || 1500);
        const opened = await snap(anchor(), w);
        const more = extra ? await extra.open(w, i) : {};
        const before = extra && extra.beforeClose ? extra.beforeClose(w) : null;
        const how = await closeWin(w);
        await sleep(1500);
        const closed = await snap(anchor(), null);
        Object.assign(closed, extra && extra.closed ? extra.closed(before) : {});
        rows.push({ opened, more, closed, how });
      }
      check(
        `${name}: opened and closed ${CYCLES} times`,
        !failedOpen && rows.every((r) => r.how === 'closed'),
        failedOpen || rows.map((r) => r.how).join(', '),
      );
      if (rows.length < 3) return rows;
      const base = rows[1];
      for (const state of ['opened', 'closed']) {
        const up = [];
        for (let i = 2; i < rows.length; i++)
          for (const g of grown(base[state], rows[i][state])) up.push(`cycle ${i + 1}: ${g[0]} ${g[1]} → ${g[2]}`);
        check(
          `${name}: nothing grows with the window ${state}, cycles 3..${rows.length} against cycle 2`,
          !up.length,
          up.slice(0, 12).join('; '),
        );
      }
      const last = rows[rows.length - 1];
      lines.push(
        `info ${name}: ${Object.keys(last.closed).length} numbers per closed snapshot; ipcMain ${sum(last.closed, 'ipcMain ')}, app ${sum(last.closed, 'app ')}, ` +
          `wire ${sum(last.closed, 'wire0 ')}, fibers ${last.closed['MainRuntime fibers live']}, attach ${last.closed['wire attach not detached']} (open: ${last.opened['wire attach not detached']}), ` +
          `fresh window ${sum(last.opened, 'fresh window ')}, fresh webContents ${sum(last.opened, 'fresh webContents ')}`,
      );
      dump[name] = rows;
      return rows;
    };
    const sum = (o, p) => Object.entries(o).reduce((a, [k, v]) => (k.startsWith(p) ? a + v : a), 0);

    const callFrom = (w, code) => () => js(w, code).catch((e) => lines.push(`info call failed: ${e.message}`));
    const both = () => [project, projects];

    await kind(
      'the Projects window',
      () => [project],
      callFrom(project, 'window.kermach.projects.window()'),
      PROJECTS_PAGE,
    );
    from = made.length;
    await js(project, 'window.kermach.projects.window()');
    projects = await newWindow(from, PROJECTS_PAGE);
    if (!projects || !(await loaded(projects))) {
      check('the Projects window opened again', false);
      return done(false);
    }
    await sleep(1000);
    await kind(
      'the Dashboard',
      both,
      callFrom(projects, "window.kermach.plugin.call('dashboard', 'dashboard:open')"),
      /dashboard[\\/]window\.html/,
    );
    await kind(
      'the Tasks window',
      both,
      callFrom(projects, "window.kermach.plugin.call('tasks', 'tasks:open')"),
      /tasks[\\/]window\.html/,
    );
    await kind(
      'the Automations window',
      both,
      callFrom(projects, "window.kermach.plugin.call('automations', 'auto:open', { project: '' })"),
      /automations[\\/]window\.html/,
    );

    // The project window, opened from the Projects window as a click on the project does; the Projects window stays.
    await closeWin(project);
    await sleep(1500);
    const rows = await kind(
      'the project window',
      () => [projects],
      callFrom(projects, `window.kermach.projects.open(${JSON.stringify(info.id)})`),
      /index\.html/,
      {
        // The page asks the plugins' main parts while it loads: their instances are made by then.
        settle: 4000,
        // One daemon event: another client renames one of the project's tabs (`updated`), and the sends to the new window
        // are counted. The project keeps the same three tabs in each cycle.
        open: async (w, i) => {
          const id = w.webContents.id;
          const tab = (await c.request('list', {})).sessions.find((x) => x.project === process.env.SMOKE_PROJECT);
          sends.set(id, new Map());
          if (tab) await c.request('update', { sid: tab.sid, title: `listeners ${i}` });
          await sleep(1500);
          const o = { tabs: (await c.request('list', {})).sessions.length };
          for (const [ch, n] of sends.get(id) || []) o[ch] = n;
          return o;
        },
        beforeClose: () => ({ parts: req('plugin-bridge.js').count(), log: mainLog() }),
        // The stop lines this close wrote, and the main parts it ended.
        closed: (b) => {
          const added = mainLog()
            .slice(b.log.length)
            .split('\n')
            .filter((l) => l.includes(STOP_LINE));
          const ids = added.map((l) => (/плагин (\S+):/.exec(l) || [])[1]);
          return {
            'main parts ended by the close': b.parts - req('plugin-bridge.js').count(),
            'stop lines': added.length,
            'stop lines of one part twice': ids.length - new Set(ids).size,
          };
        },
      },
    );
    if (rows.length >= 3) {
      const b = rows[1];
      check(
        'the project window attaches its three tabs and has main parts (the counts are not empty)',
        b.opened['wire attach not detached'] >= 3 && b.opened['plugin-bridge main parts'] > 0 && b.more.tabs === 3,
        `attach ${b.opened['wire attach not detached']}, main parts ${b.opened['plugin-bridge main parts']}, daemon tabs ${b.more.tabs}`,
      );
      // term:changed is what `updated` sends to the window. The other channels also carry output and the plugins' own
      // events, which differ from cycle to cycle by themselves: they are written as info.
      check(
        'one daemon event reaches the new project window as term:changed',
        (b.more['term:changed'] || 0) > 0,
        `term:changed ${b.more['term:changed'] || 0}`,
      );
      const diff = [];
      for (let i = 2; i < rows.length; i++)
        if ((rows[i].more['term:changed'] || 0) !== b.more['term:changed'] || rows[i].more.tabs !== 3)
          diff.push(
            `cycle ${i + 1}: term:changed ${b.more['term:changed']} → ${rows[i].more['term:changed'] || 0}, tabs ${rows[i].more.tabs}`,
          );
      check(
        'the same term:changed for one daemon event in each cycle (no double delivery), the same three tabs',
        !diff.length,
        diff.join('; '),
      );
      lines.push(
        `info the project window, sends on one daemon event, cycle 2: ${Object.entries(b.more)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')}`,
      );
      check(
        'each close writes «главная часть остановлена — окно проекта закрыто» once per main part it ends, the same in each cycle',
        rows
          .slice(1)
          .every(
            (r) =>
              r.closed['stop lines'] > 0 &&
              r.closed['stop lines of one part twice'] === 0 &&
              r.closed['stop lines'] === b.closed['stop lines'] &&
              r.closed['stop lines'] <= r.closed['main parts ended by the close'],
          ),
        `lines/parts ended: ${rows.map((r) => `${r.closed['stop lines']}/${r.closed['main parts ended by the close']}`).join(', ')}`,
      );
    }
    check('MainRuntime forked fibers (the fiber count is not empty)', fibers.forked > 0, `forked ${fibers.forked}`);
    check('DaemonLink has onClient subscribers', link.onClient > 0, String(link.onClient));
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  if (c) c.close();
  if (process.env.LISTENERS_DUMP) {
    try {
      fs.writeFileSync(process.env.LISTENERS_DUMP, JSON.stringify(dump, null, 1));
    } catch {
      // the dump is optional: the result file is what counts
    }
  }
  done(ok);
});

process.argv.push('--project', process.env.SMOKE_PROJECT);
if (PAGES) process.argv.push(`--pages=${PAGES}`);
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(appEntry(ROOT).entry);
