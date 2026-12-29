// The terminals of the new project page in the app (Migration 05 S6, docs/renderer-design.md §5): the attach mark, the
// terminal stream and the island together, with a live daemon of this run. Started as pages-next.cjs,
// on its own data dir and daemon pipe; no window is ever shown.
// Usage: electron test/smoke/term-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_NODE)
// A hidden window draws about once a second, so nothing here looks at the picture: the text is read from xterm's buffer.
// - The project window opens on a project without tabs, then is closed. Two tabs are made through the daemon, and each
//   prints numbered lines all the time. The window is opened again from the Projects window while they print, so a part of
//   the lines comes with the snapshot and the rest live: every line must be in the buffer once and in order.
// - The calls of `term:list` and `term:attach` are counted in main, around its own handlers.
// - The terminals are found by a patch of `Terminal.prototype.open` put on at `dom-ready`: `window.Terminal` is there by
//   then, and it is the class the islands use. A patch that is late or on another class finds no terminal and fails.
// - The private parts of xterm that the port reads are asked of the terminals of the build: an update of xterm that moves
//   one of them fails here, not in front of the person.
// - The keys, the mouse, the paste and the drop (X4-X7, S14) are events made in the page; what the program gets is heard in
//   main on `term:write`. The clipboard is made up: `clip:read` and `clip:write` are taken over in main before the app
//   loads, and the clipboard of Electron is replaced, so the one of the person is neither read nor written.
// - WebGL (X3) is judged by the contexts of the browser, not by the addon: `getContext` is wrapped at `dom-ready`, and a
//   context counts as given back when it says so itself. The port reaches it by a private field of the addon
//   (`_renderer._gl`); if an update of the addon renames it, the contexts stay alive and this fails.
// The processes of the two tabs are ended here and checked by their numbers: nothing else could find them after the run.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const OUT = String(process.env.SMOKE_OUT);
const lines = [];
let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
};
/** Ends the tabs of this run; set when there are any. */
let endTabs = async () => {};
const done = async () => {
  await endTabs().catch((e) => check('the tabs are ended', false, String(e)));
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  ok = false;
  done();
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
const { taken, stillRunning } = require('./tab-ends.cjs');
const { settled } = require('./settled.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'term-next');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { app, BrowserWindow, ipcMain } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};

/** The calls of the pages that this phase counts: the channel, the page, the arguments. */
const calls = [];
/** The sizes that the pages sent for their tabs. */
const resizes = [];
ipcMain.on('term:resize', (e, ...args) => resizes.push({ wc: e.sender.id, args }));
/** What the pages sent to the programs of their tabs. */
const writes = [];
/** The tab each of them was for. */
const wroteTo = [];
ipcMain.on('term:write', (_e, { sid, data }) => {
  writes.push(data);
  wroteTo.push(sid);
});
/** The made-up clipboard: the texts of the next reads, how long a read takes, how many there were, what was written. */
const clip = { next: [], ms: [], reads: 0, written: [] };
/** The calls of the clipboard of Electron: there must be none. */
const realClip = [];
for (const name of ['read', 'readText', 'write', 'writeText', 'clear'])
  electron.clipboard[name] = () => {
    realClip.push(name);
    return Promise.resolve(name === 'read' ? [] : '');
  };
const on = ipcMain.on.bind(ipcMain);
ipcMain.on = (ch, fn) => on(ch, ch === 'clip:write' ? (_e, text) => clip.written.push(text) : fn);
const handle = ipcMain.handle.bind(ipcMain);
const clipRead = async () => {
  clip.reads++;
  const text = clip.next.shift() ?? '';
  await sleep(clip.ms.shift() ?? 0);
  return { text };
};
/** The links: what the pages asked, and how long the next answers on a path take. No browser, no file manager, no tab is opened. */
const links = { asked: [], ms: [] };
const link = (ch, answer) => async (e, target) => {
  links.asked.push([ch, target]);
  await sleep(links.ms.shift() ?? 0);
  return answer(e, target);
};
/** `term:image` is made up: what the pages asked [sid, number], and the answers of the next calls (none: no picture). */
const images = { asked: [], next: [], log: [] };
/** A picture of one pixel. */
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
ipcMain.handle = (ch, fn) =>
  handle(
    ch,
    ch === 'clip:read'
      ? clipRead
      : ch === 'term:image'
        ? async (_e, { sid, n }) => {
            images.asked.push([sid, n]);
            images.log.push(`ask ${n} at ${Date.now() - images.t0} ms`);
            return images.next.shift() ?? { missing: true };
          }
        : ch === 'link:has'
          ? link(ch, fn)
          : ch.startsWith('link:')
            ? link(ch, () => ({}))
            : ch === 'term:list' || ch === 'term:attach' || ch === 'term:close' || ch === 'term:reorder'
              ? async (e, ...args) => {
                  const call = { ch, wc: e.sender.id, args };
                  calls.push(call);
                  // A held close waits for the probe and is refused (P18): main has not closed anything.
                  if (ch === 'term:close' && closeHold.on) {
                    await new Promise((r) => (closeHold.release = r));
                    call.answer = { error: 'held by the probe' };
                  } else call.answer = await fn(e, ...args);
                  return call.answer;
                }
              : fn,
  );

/** `on`: the next `term:close` waits until `release` is called, and main refuses it. */
const closeHold = { on: false, release: () => {} };
const PAGE = {
  project: 'kermach-app://app/renderer/dist/project.html',
  projects: 'kermach-app://app/renderer/dist/projects.html',
};
const PATCH = `(() => {
  if (typeof Terminal !== 'function') return 'no Terminal';
  window.__terms = [];
  window.__contexts = [];
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
    const context = getContext.call(this, kind, ...more);
    if (kind === 'webgl2' && context) window.__contexts.push({ context, canvas: this });
    return context;
  };
  const open = Terminal.prototype.open;
  Terminal.prototype.open = function (el) {
    window.__terms.push({ term: this, el });
    return open.call(this, el);
  };
  return 'patched';
})()`;
/** What the patch said on each load of the project page. */
const patched = [];
const violations = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (ev) => {
    if (/Content Security Policy|CSP/i.test(String(ev.message))) violations.push(String(ev.message));
  });
  wc.on('dom-ready', () => {
    if (wc.getURL().split(/[?#]/)[0] === PAGE.project)
      wc.executeJavaScript(PATCH).then(
        (r) => patched.push(r),
        (e) => patched.push(String(e)),
      );
  });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadedAt = (url) =>
  BrowserWindow.getAllWindows().find(
    (w) => !w.isDestroyed() && w.webContents.getURL().split(/[?#]/)[0] === url && !w.webContents.isLoading(),
  );
/** Asks until the answer is true; the last answer otherwise. */
const until = async (ask, tries = 60, ms = 250) => {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await Promise.resolve()
      .then(ask)
      .catch(() => undefined);
    if (last) return last;
    await sleep(ms);
  }
  return last;
};
/** The loaded page at `url`, mounted. */
const ready = (url) =>
  until(async () => {
    const w = loadedAt(url);
    return w && (await w.webContents.executeJavaScript("document.documentElement.hasAttribute('data-ready')")) && w;
  }, 120);

/**
 * What each tab runs: a numbered line every 25 ms until it is told `stop`, so a slow machine still opens the window while
 * it prints; then `<name>-end`. `go` prints on from the next number, `fast` too, four lines every 10 ms. Not more than
 * 4000 in all: xterm and the daemon keep 5000 rows, and the first line must still be there. `wide` prints wide
 * characters. Every other typed line comes back as `said-<line>`.
 */
const printer = (name) =>
  `let i=0,t;const go=(n,ms)=>{t=setInterval(()=>{for(let k=0;k<n&&i<4000;k++)console.log('${name}-'+ ++i)},ms)};go(1,25);process.stdin.on('data',(d)=>{` +
  `const s=String(d).trim();if(s==='go')return go(1,25);if(s==='fast')return go(4,10);if(s==='wide')return console.log('\\u6f22\\u5b57 |');if(s!=='stop')return console.log('said-'+s);` +
  `clearInterval(t);console.log('${name}-end')})`;

/** The panes of the page with the terminals in them: the text of the whole buffer, the size, what xterm has inside. */
const STATE = `(() => {
  const terms = window.__terms || [];
  // The table of widths, with all that the key of the shared one is made of; the port has put the shared one under it.
  const widthsOf = (w) =>
    /devicePixelRatio/.test(String(w?._measure)) && typeof w._font === 'string' && !!w._font && w._fontSize > 0 &&
    !!w._measureElements?.[0]?.style.fontWeight;
  return [...document.querySelectorAll('#panes > .pane[data-sid]')].map((el) => {
    const t = terms.find((x) => x.el === el)?.term;
    const b = t && t.buffer.active;
    const core = t && t._core;
    const rs = core && core._renderService;
    const cell = rs && rs._renderer && rs._renderer.value && rs.dimensions.css.cell;
    return {
      sid: el.dataset.sid,
      on: el.classList.contains('on'),
      focus: el.contains(document.activeElement),
      terms: terms.filter((x) => x.el === el).length,
      cols: t && t.cols,
      rows: t && t.rows,
      renderer: el.querySelector('.xterm-rows') ? 'dom' : el.querySelector('canvas') ? 'webgl' : '?',
      text: b ? Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true)) : [],
      inside: core && {
        cell: !!cell && cell.width > 0 && cell.height > 0,
        clear: typeof rs?.clear === 'function',
        buffer: core._bufferService?.buffer.lines.length === b.length,
        nullCell: typeof core._bufferService?.buffer.getNullCell === 'function',
        // Only the DOM renderer has them.
        widths: el.querySelector('.xterm-rows') ? widthsOf(rs?._renderer?.value?._widthCache) : null,
      },
    };
  });
})()`;
/** The contexts of WebGL that the page made: how many, and the sids of the panes whose context is alive. */
const CONTEXTS = `(() => {
  const all = window.__contexts || [];
  const live = all.filter((x) => !x.context.isContextLost());
  return { made: all.length, live: live.map((x) => x.canvas.closest('.pane')?.dataset.sid ?? 'no pane') };
})()`;
/** The numbers of the lines `<name>-<n>` in the order of the buffer. */
const numbers = (text, name) =>
  text.map((l) => new RegExp(`^${name}-(\\d+)$`).exec(l.trim())?.[1]).filter((n) => n !== undefined);
/** The numbers are 1, 2, 3 …: none twice, none missing. */
const inOrder = (got) => got.length > 0 && got.every((n, i) => n === String(i + 1));
/** What is wrong with them, for the line of the result. */
const about = (got) => {
  const last = Math.max(0, ...got.map(Number));
  const all = Array.from({ length: last }, (_, i) => String(i + 1));
  const twice = all.filter((n) => got.indexOf(n) !== got.lastIndexOf(n));
  const missing = all.filter((n) => !got.includes(n));
  return JSON.stringify({ lines: got.length, last, twice: twice.slice(0, 10), missing: missing.slice(0, 10) });
};
const mainLog = () => fs.readFileSync(path.join(String(process.env.KERMACH_DATA), 'logs', 'main.log'), 'utf8');

const run = async () => {
  const project = String(process.env.SMOKE_PROJECT);
  const mainDir = require('../app-entry.cjs').appEntry(ROOT).mainDir;
  const listsOf = (wc) => calls.filter((c) => c.ch === 'term:list' && c.wc === wc);
  const opens = (wc) => listsOf(wc).filter((c) => c.args[0] && c.args[0].open);

  // 1. A project without tabs.
  let w = await ready(PAGE.project);
  check('the project window loads its new page', !!w);
  if (!w) return;
  const emptyId = w.webContents.id;
  await until(() => listsOf(emptyId).length, 40);
  await sleep(1000);
  check(
    'no tabs: the list is asked once, with `open` (as the legacy page)',
    listsOf(emptyId).length === 1 && opens(emptyId).length === 1,
    JSON.stringify(listsOf(emptyId).map((c) => c.args)),
  );
  const info = await w.webContents.executeJavaScript('window.kermach.project.info()');

  // 2. The window is closed, two tabs are made through the daemon, the window is opened from the Projects window.
  await w.webContents.executeJavaScript('window.kermach.projects.window()');
  const projects = await ready(PAGE.projects);
  check('the projects window is open', !!projects);
  if (!projects) return;
  w.destroy();
  const client = require(path.join(ROOT, 'daemon', 'client.js'));
  const c = await until(() => client.connect({ log: () => {} }), 60, 500);
  check('the daemon answers on the pipe of this run', !!c);
  if (!c) return;
  guard.guardClient(c, process.env.KERMACH_PIPE);
  const tabs = [];
  endTabs = async () => {
    for (const t of tabs) await c.request('kill', { sid: t.sid }).catch(() => {});
    await until(() => !tabs.some((t) => taken(t.pid)), 40);
    const { alive, others } = await stillRunning(tabs);
    const named = (some) => some.map((t) => `${t.name} pid ${t.pid}`).join(', ');
    if (others.length) lines.push(`info another program has the number of an ended tab: ${named(others)}`);
    check('the processes of the tabs have ended', !alive.length, named(alive.length ? alive : tabs));
  };
  for (const name of ['one', 'two']) {
    const from = Date.now();
    const made = await c.request('create', {
      kind: 'shell',
      file: String(process.env.SMOKE_NODE),
      args: ['-e', printer(name)],
      cwd: project,
      project,
      cols: 100,
      rows: 30,
      title: name,
    });
    tabs.push({ name, sid: made.session.sid, pid: made.session.pid, from, to: Date.now() });
  }
  const sidOf = (name) => tabs.find((t) => t.name === name).sid;
  /** The text the daemon has of a tab, and how many numbered lines are in it. */
  const daemonText = async (name) => String((await c.request('read', { sid: sidOf(name) })).text || '').split(/\r?\n/);
  const printed = async (name) => numbers(await daemonText(name), name).length;
  await until(async () => (await printed('one')) > 20 && (await printed('two')) > 20, 100, 50);
  await projects.webContents.executeJavaScript(`window.kermach.projects.open(${JSON.stringify(info.id)})`);
  w = await ready(PAGE.project);
  check('the project window is open again', !!w);
  if (!w) return;
  const wc = w.webContents;
  const state = async () => (await wc.executeJavaScript(STATE)) || [];
  const paneOf = async (name) => (await state()).find((p) => p.sid === sidOf(name));
  const attaches = () => calls.filter((x) => x.ch === 'term:attach' && x.wc === wc.id);
  await until(async () => (await state()).length === 2, 100, 50);
  const atOpen = { one: await printed('one'), two: await printed('two') };
  const panes = await state();
  check(
    'a pane with data-sid for each tab, in the order of the list; the first one is shown and has the focus',
    JSON.stringify(panes.map((p) => [p.sid, p.on, p.focus])) ===
      JSON.stringify(tabs.map((t, i) => [t.sid, i === 0, i === 0])),
    JSON.stringify(panes.map(({ sid, on, focus }) => ({ sid, on, focus }))),
  );
  // P38, P15 (m05 S7, request 6): the rows of the list and the tabs of the strip have the sid of their tab, in the order
  // of the list. The strip is shown and made narrow for a moment (the looks Kermach and Termius hide it,
  // ui-kermach-project.css): the wheel scrolls it sideways, and its edges fade.
  const strip = await wc.executeJavaScript(`(async () => {
    const sids = (sel) => [...document.querySelectorAll(sel)].map((el) => el.dataset.sid);
    const box = document.getElementById('tabs');
    // A hidden window draws seldom, and the scroll event of a change may come a frame later: the page is asked again,
    // frame by frame, up to about a second.
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const until = async (ok) => {
      for (let i = 0; i < 60 && !ok(); i++) await frame();
    };
    const out = { rows: sids('#list > [data-sid]'), tabs: sids('#tabs .tab[data-sid]') };
    box.style.setProperty('display', 'flex', 'important');
    box.style.maxWidth = '60px';
    await until(() => box.clientWidth <= 60 && box.scrollWidth > box.clientWidth);
    // No frame before the wheel: the page brings the chosen tab into view within the redraw, as the legacy render, and
    // nothing of it waits for a frame to scroll the strip back (the red of PR #261, run 50269471667).
    const was = box.scrollLeft;
    const wheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    box.dispatchEvent(wheel);
    // Read before any frame: what the wheel did, apart from what may come after it.
    const sync = box.scrollLeft;
    await until(() => box.classList.contains('fade-s'));
    Object.assign(out, { was, sync, now: box.scrollLeft, stopped: wheel.defaultPrevented, fades: box.className });
    Object.assign(out, { width: box.clientWidth, inside: box.scrollWidth });
    Object.assign(out, { overflow: getComputedStyle(box).overflowX, ui: document.documentElement.dataset.ui ?? '' });
    box.style.maxWidth = '';
    box.scrollLeft = 0;
    await until(() => !box.classList.contains('fade-s'));
    out.after = box.className;
    out.back = { left: box.scrollLeft, width: box.clientWidth, inside: box.scrollWidth };
    box.style.removeProperty('display');
    return out;
  })()`);
  check(
    'every row of the list and every tab of the strip has data-sid, in the order of the list (P38)',
    JSON.stringify([strip.rows, strip.tabs]) === JSON.stringify([tabs.map((t) => t.sid), tabs.map((t) => t.sid)]),
    JSON.stringify({ rows: strip.rows, tabs: strip.tabs }),
  );
  check(
    'a narrow strip: the wheel scrolls it sideways and its edges fade; back at the start and wide, the start does not fade (P15)',
    // The zoom of the page rounds the step of 40 to its pixels. Wide again, the end fades only if the tabs still do not fit.
    strip.was === 0 &&
      Math.abs(strip.now - 40) < 1 &&
      strip.stopped &&
      /\bfade-s\b/.test(strip.fades) &&
      /\bfade-e\b/.test(strip.fades) &&
      !/\bfade-s\b/.test(strip.after) &&
      /\bfade-e\b/.test(strip.after) === strip.back.inside > strip.back.width + 1,
    JSON.stringify(strip),
  );
  check(
    'window.Terminal is there at dom-ready, and it is the class of the islands: one terminal in a pane',
    patched.join() === 'patched,patched' && panes.length === 2 && panes.every((p) => p.terms === 1),
    JSON.stringify({ patched, terms: panes.map((p) => p.terms) }),
  );

  // 3. The text: the snapshot and the live output, each line once.
  const count = async (name) => numbers((await paneOf(name)).text, name).length;
  const live = {};
  for (const { name } of tabs) live[name] = await until(async () => (await count(name)) > atOpen[name] + 40, 40);
  for (const { name, sid } of tabs) {
    await c.request('write', { sid, data: 'stop\r' });
    const ended = await until(async () => (await paneOf(name)).text.some((l) => l.trim() === `${name}-end`), 40);
    const got = numbers((await paneOf(name))?.text ?? [], name);
    check(
      `the tab «${name}»${name === 'two' ? ', not on the screen' : ''}: each line is in the buffer once, in order, up to the last`,
      !!ended && inOrder(got) && got.length === (await printed(name)),
      about(got),
    );
  }
  check(
    'the window opened while the tabs printed: some lines came with the snapshot, some live',
    Object.values(atOpen).every((n) => n > 20) && Object.values(live).every(Boolean),
    JSON.stringify({ printed: atOpen, live }),
  );

  // 4. The calls: `open` once, with the size the terminals have.
  const lists = listsOf(wc.id);
  const size = { cols: panes[0]?.cols, rows: panes[0]?.rows };
  check(
    'the first list has `open` and the size of the terminals, the later ones have neither',
    JSON.stringify(lists[0]?.args[0]) === JSON.stringify({ open: true, ...size }) &&
      lists.length > 1 &&
      lists.slice(1).every((x) => JSON.stringify(x.args[0]) === '{}'),
    JSON.stringify(lists.map((x) => x.args)),
  );
  // The window is as large as the screen of the machine lets it be, so the numbers are not written here.
  const daemonHas = (await c.request('list')).sessions.filter((x) => tabs.some((t) => t.sid === x.sid));
  const sizes = [...panes, ...daemonHas].map((p) => `${p.cols}x${p.rows}`);
  check(
    'the size is measured: not 80x24, nor the 100x30 the tabs were made with; the same on the screen, off it and in the daemon',
    sizes.length === 4 && new Set(sizes).size === 1 && !['80x24', '100x30'].includes(sizes[0]),
    sizes.join(),
  );
  check(
    'each tab is attached once, with that size',
    JSON.stringify(attaches().map((x) => x.args[0])) === JSON.stringify(tabs.map((t) => ({ sid: t.sid, ...size }))),
    JSON.stringify(attaches().map((x) => x.args)),
  );

  // X3: the tabs open with WebGL, then only the one on the screen keeps it.
  const contexts = () => wc.executeJavaScript(CONTEXTS);
  const onlyLive = (sid) =>
    until(async () => {
      const { live } = await contexts();
      return live.length === 1 && live[0] === sid;
    }, 40);
  const drawnBy = async () => JSON.stringify((await state()).map((p) => p.renderer));
  check(
    'WebGL draws the tab on the screen only: its context is the one alive, those of the measuring and of the other tab are given back',
    !!(await onlyLive(sidOf('one'))) && (await contexts()).made === 3 && (await drawnBy()) === '["webgl","dom"]',
    JSON.stringify({ ...(await contexts()), drawn: await drawnBy() }),
  );
  const sizesOf = () => resizes.filter((x) => x.wc === wc.id);
  check(
    'main heard one size of each tab, the one by the cell of WebGL',
    JSON.stringify(sizesOf().map((x) => x.args)) === JSON.stringify(tabs.map((t) => [{ sid: t.sid, ...size }])),
    JSON.stringify(sizesOf().map((x) => x.args)),
  );

  // 5. A tab off the screen hears its program, and is shown without a new attach.
  await c.request('write', { sid: sidOf('two'), data: 'hidden\r' });
  const heard = async () => (await paneOf('two'))?.text.filter((l) => l.trim() === 'said-hidden').length;
  await until(heard, 40);
  const off = await paneOf('two');
  check('a tab not on the screen gets its output before it is shown', (await heard()) === 1 && !!off && !off.on);
  require(path.join(mainDir, 'project-window.js')).showTab(info.id, sidOf('two'));
  await until(async () => (await paneOf('two'))?.on, 40);
  const shown = await state();
  check(
    'term:show shows the other tab and gives it the focus, without a new attach',
    JSON.stringify(shown.map((p) => [p.on, p.focus])) === '[[false,false],[true,true]]' && attaches().length === 2,
    JSON.stringify({ panes: shown.map((p) => [p.on, p.focus]), attaches: attaches().length }),
  );
  const again = numbers(shown[1]?.text ?? [], 'two');
  check('the text of the shown tab is the same: each line once', inOrder(again), about(again));

  check(
    'after the switch the context of the tab that left is given back, and the shown one has its own',
    !!(await onlyLive(sidOf('two'))) && (await contexts()).made === 4 && (await drawnBy()) === '["dom","webgl"]',
    JSON.stringify({ ...(await contexts()), drawn: await drawnBy() }),
  );
  check(
    'the switch told main no new size',
    sizesOf().length === 2 && (await state()).every((p) => p.cols === size.cols && p.rows === size.rows),
    JSON.stringify(sizesOf().map((x) => x.args)),
  );
  // The browser takes the context away; the addon waits 3 s for it to come back, then tells the island.
  const LOST = 'webgl потерян, перешёл на DOM';
  const saidLost = () =>
    mainLog()
      .split(/\r?\n/)
      .filter((l) => l.endsWith(LOST)).length;
  const silent = saidLost() === 0;
  await wc.executeJavaScript(
    "window.__contexts.find((x) => !x.context.isContextLost()).context.getExtension('WEBGL_lose_context').loseContext()",
  );
  await until(saidLost, 60);
  await until(async () => (await drawnBy()) === '["dom","dom"]', 40);
  const lost = await state();
  check(
    'a lost context: one line in main.log, the DOM renderer, the same text and size',
    silent &&
      saidLost() === 1 &&
      (await drawnBy()) === '["dom","dom"]' &&
      JSON.stringify(lost[1]?.text) === JSON.stringify(shown[1]?.text) &&
      sizesOf().length === 2,
    JSON.stringify({ lines: saidLost(), drawn: await drawnBy(), sizes: sizesOf().length }),
  );
  require(path.join(mainDir, 'project-window.js')).showTab(info.id, sidOf('one'));
  check(
    'the other tab still gets WebGL after a lost context',
    !!(await onlyLive(sidOf('one'))) && (await drawnBy()) === '["webgl","dom"]',
    JSON.stringify({ ...(await contexts()), drawn: await drawnBy() }),
  );

  // X12: Ctrl+Shift+R while the program prints: a line that is in the snapshot and on its way must not be drawn twice.
  const ONE = sidOf('one');
  await c.request('write', { sid: ONE, data: 'fast\r' });
  const stood = await printed('one');
  const madeBefore = (await contexts()).made;
  const asked = attaches().length;
  const PRESSES = 5;
  const mac = process.platform === 'darwin';
  // The next redraw takes the marks of the last one away, so the buffer is looked at after each.
  const bad = [];
  let seen = stood;
  for (let i = 1; i <= PRESSES; i++) {
    await until(async () => (await count('one')) > seen + 10, 80, 20);
    await wc.executeJavaScript(
      `document.querySelector('#panes > .pane.on textarea').dispatchEvent(new KeyboardEvent('keydown', {
        code: 'KeyR', key: 'R', shiftKey: true, ctrlKey: ${!mac}, metaKey: ${mac}, bubbles: true, cancelable: true }))`,
    );
    await until(() => attaches().length === asked + i, 80, 20);
    seen = await printed('one');
    await until(async () => (await count('one')) > seen + 10, 80, 20);
    const got = numbers((await paneOf('one'))?.text ?? [], 'one');
    if (!inOrder(got)) bad.push(`redraw ${i}: ${about(got)}`);
  }
  await c.request('write', { sid: ONE, data: 'stop\r' });
  const ends = async () => (await paneOf('one'))?.text.filter((l) => l.trim() === 'one-end').length;
  await until(async () => (await ends()) === 2, 40);
  await onlyLive(ONE);
  const redrawn = await paneOf('one');
  const after = numbers(redrawn?.text ?? [], 'one');
  check(
    'the redraw while the tab prints, five times: each line is in the buffer once, in order, up to the last',
    !bad.length &&
      stood > 20 &&
      after.length > stood + PRESSES * 10 &&
      (await ends()) === 2 &&
      inOrder(after) &&
      after.length === (await printed('one')),
    `${about(after)}, ends ${await ends()}; wrong after a redraw: ${bad.join('; ') || 'none'}`,
  );
  const redraws = attaches()
    .slice(asked)
    .map((x) => x.args[0]);
  check(
    'each redraw asks for one attach of that tab with its size and makes its WebGL anew; the program gets no key',
    JSON.stringify(redraws) === JSON.stringify(Array.from({ length: PRESSES }, () => ({ sid: ONE, ...size }))) &&
      (await contexts()).made === madeBefore + PRESSES &&
      (await drawnBy()) === '["webgl","dom"]' &&
      !redrawn?.text.some((l) => l.includes('said-')),
    JSON.stringify({ redraws, ...(await contexts()), madeBefore, drawn: await drawnBy() }),
  );

  // 6. What the port reads inside xterm, the font, the journal.
  const inside = (await state()).map((p) => p.inside);
  check(
    'xterm of the build has the private parts the port reads',
    inside.length === 2 &&
      inside.every((has) => has && Object.values(has).every((x) => x !== false)) &&
      inside.filter((has) => has.widths).length === 1,
    JSON.stringify(inside),
  );
  const font = await wc.executeJavaScript(`({
    loaded: document.fonts.check('100 17px "Kermach Mono"'),
    faces: [...document.fonts].filter((f) => f.family.includes('Kermach Mono')).map((f) => f.status),
    from: [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]
      .filter((r) => r instanceof CSSFontFaceRule && r.style.fontFamily.includes('Kermach Mono'))
      .map((r) => new URL(r.style.src.split('"')[1], sheet.href || location.href).href)),
  })`);
  check(
    'the font of the terminals is loaded from fonts/',
    font.loaded &&
      font.faces.join() === 'loaded' &&
      font.from.length === 1 &&
      font.from[0].startsWith('kermach-app://app/fonts/'),
    JSON.stringify(font),
  );
  const said = mainLog()
    .split(/\r?\n/)
    .filter((l) => /шрифт из папки/.test(l));
  check(
    'main.log has one line on the first terminal of the window, in the form of the legacy page',
    said.length === 1 &&
      said[0].endsWith(`шрифт из папки: да; отрисовка: webgl; unicode 11; размер ${size.cols}×${size.rows}`),
    said.join(' | '),
  );

  // 7. X4-X7, S14: what a person does in the terminal on the screen.
  {
    const js = (code) => wc.executeJavaScript(code);
    const INPUT = "document.querySelector('#panes > .pane.on textarea')";
    /** A key pressed where the focus is. */
    const pressed = (code, keyCode, more = {}) =>
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ code, key: code, keyCode, bubbles: true, cancelable: true, ...more })}));`;
    const main = mac ? { metaKey: true } : { ctrlKey: true };
    const ctrlV = pressed('KeyV', 86, { key: 'м', ...main });
    const enter = pressed('Enter', 13);
    /** Where the focus is, and how many dialogs there are. */
    const WHERE = `(() => {
    const at = document.activeElement;
    return (at.closest('.dlg') ? 'question' : at.closest('.pane.on') ? 'terminal' : at.tagName) +
      ' ' + document.querySelectorAll('.dlg').length;
  })()`;
    /** What the program got since the last look, when there is something or the time is up. */
    let from = writes.length;
    const got = async (tries = 8) => {
      await until(() => writes.length > from, tries, 100);
      const data = writes.slice(from);
      from = writes.length;
      return JSON.stringify(data);
    };
    await js(`${INPUT}.focus()`);

    const tabs4 = [
      ['Tab', 9, { ctrlKey: true }],
      ['Tab', 9, { ctrlKey: true, shiftKey: true }],
      ['PageUp', 33, { ctrlKey: true }],
      ['PageDown', 34, { ctrlKey: true }],
      // Ctrl+Shift+W closes the tab since request 10 of S7 (the page does it, as the legacy page); the only tab of this run is needed below.
    ];
    for (const [code, keyCode, more] of tabs4) await js(pressed(code, keyCode, more));
    const noTabKeys = await got();
    await js(pressed('F2', 113));
    await js(pressed('KeyW', 87, { ctrlKey: true }));
    await js(pressed('Enter', 13, { shiftKey: true }));
    await until(() => writes.length >= from + 3, 8, 100);
    const keys = await got();
    check(
      'the program does not get the keys of the tabs; it gets F2, Ctrl+W and the new line of Shift+Enter (X4)',
      noTabKeys === '[]' && keys === JSON.stringify(['\x1bOQ', '\x17', '\x1b\r']),
      JSON.stringify({ noTabKeys, keys }),
    );

    clip.next = ['text\n'];
    await js(ctrlV);
    const bare = await got();
    await js(`window.__terms.find((x) => x.el.classList.contains('on')).term.write('\\x1b[?2004h')`);
    await sleep(300);
    clip.next = ['a\nb'];
    await js(ctrlV);
    const inside2004 = await got();
    await js(`window.__terms.find((x) => x.el.classList.contains('on')).term.write('\\x1b[?2004l')`);
    await sleep(300);
    check(
      'a paste by the physical key: one line without its line break; several lines inside the paste brackets, with no question (X5)',
      bare === JSON.stringify(['text']) &&
        inside2004 === JSON.stringify(['\x1b[200~a\rb\x1b[201~']) &&
        clip.reads === 2,
      JSON.stringify({ bare, inside2004, reads: clip.reads }),
    );

    clip.next = ['one\ntwo', 'a\nb\nc'];
    // Both are pressed in the terminal; the second read ends when the first question is open and has the focus.
    clip.ms = [0, 1500];
    await js(ctrlV + ctrlV);
    const open = () => js("!!document.querySelector('.dlg')");
    const WORDS = "document.querySelector('.dlg .msg')?.textContent ?? ''";
    await until(open, 20, 50);
    const first = { where: await js(WHERE), words: await js(WORDS) };
    await until(async () => (await js(WORDS)) !== first.words, 60, 50);
    await sleep(300);
    const asked2 = await js(WHERE);
    const cancel = await js(`(() => {
    const at = document.activeElement.getBoundingClientRect();
    return document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2) === document.activeElement &&
      document.activeElement.classList.contains('cancel');
  })()`);
    const words = await js(WORDS);
    await js(enter);
    const underIt = await got();
    check(
      'a second paste of several lines while the question of the first is open: one question, the second; the focus stays on its Cancel, and the program gets no Enter (D-050)',
      first.where === 'question 1' &&
        first.words.includes('2') &&
        asked2 === 'question 1' &&
        cancel &&
        words.includes('3') &&
        underIt === '[]' &&
        (await js(WHERE)) === 'question 1',
      JSON.stringify({ first, asked2, cancel, words, underIt, after: await js(WHERE) }),
    );
    await js("document.querySelector('.dlg .yes')?.click()");
    const agreed = await got(20);
    await until(async () => !(await open()), 20, 50);
    const back = await js(WHERE);
    clip.next = ['no\nno'];
    await js(ctrlV);
    await until(open, 40, 50);
    await js(pressed('Escape', 27));
    await until(async () => !(await open()), 20, 50);
    const left = await got();
    check(
      'the question answered: yes pastes the text of the second, Esc pastes nothing; the focus is in the terminal again (X5)',
      agreed === JSON.stringify(['a\rb\rc']) &&
        back === 'terminal 0' &&
        left === '[]' &&
        (await js(WHERE)) === 'terminal 0',
      JSON.stringify({ agreed, back, left, after: await js(WHERE) }),
    );

    // Main shows another tab while the question is open: a click on a notification, the Dashboard, a program that opens a tab.
    clip.next = ['three\nfour'];
    await js(ctrlV);
    await until(open, 40, 50);
    const onNow = () => js("document.querySelector('#panes > .pane.on').dataset.sid");
    wc.send('term:show', { sid: sidOf('two') });
    await until(async () => (await onNow()) === sidOf('two'), 40, 50);
    await sleep(300);
    const under = { shown: (await onNow()) === sidOf('two'), where: await js(WHERE) };
    await js(enter);
    const noEnter = await got();
    await js("document.querySelector('.dlg .cancel')?.click()");
    await until(async () => !(await open()), 20, 50);
    await sleep(300);
    const then = await js(WHERE);
    const late = await got();
    check(
      'main shows another tab while the question is open: the focus stays in the question and no program gets the Enter; then the shown tab has the focus (D-053)',
      under.shown && under.where === 'question 1' && noEnter === '[]' && then === 'terminal 0' && late === '[]',
      JSON.stringify({ under, noEnter, then, late }),
    );
    wc.send('term:show', { sid: sidOf('one') });
    await until(async () => (await onNow()) === sidOf('one') && (await js(WHERE)) === 'terminal 0', 40, 50);

    /** A mouse event on the screen of the terminal, `x` cells to the right of its first cell. */
    const mouse = (type, button, buttons, x, more = {}) => `(() => {
    const el = document.querySelector('#panes > .pane.on .xterm-screen');
    const at = el.getBoundingClientRect();
    const cell = at.width / ${size.cols};
    el.dispatchEvent(new MouseEvent('${type}', { button: ${button}, buttons: ${buttons}, detail: 1, view: window,
      clientX: at.x + cell * ${x} + 2, clientY: at.y + 8, bubbles: true, cancelable: true, ...${JSON.stringify(more)} }));
  })();`;
    const right = mouse('mousedown', 2, 2, 1) + mouse('mouseup', 2, 0, 1) + mouse('contextmenu', 2, 0, 1);
    const SELECTED = "window.__terms.find((x) => x.el.classList.contains('on')).term.getSelection()";
    await js(`window.__terms.find((x) => x.el.classList.contains('on')).term.write('\\x1b[?1000h\\x1b[?1006h')`);
    await sleep(300);
    clip.next = ['once'];
    await js(right);
    const byRight = await got();
    // The terminal in mouse mode reports a left press, so the silence of the right one is ours.
    await js(mouse('mousedown', 0, 1, 1) + mouse('mouseup', 0, 0, 1));
    const reports = await got();
    await js(`window.__terms.find((x) => x.el.classList.contains('on')).term.write('\\x1b[?1000l\\x1b[?1006l')`);
    await sleep(300);
    check(
      'the right button in mouse mode pastes once, and the program does not hear of the button (X5)',
      byRight === JSON.stringify(['once']) && /\[<0;/.test(reports) && clip.written.length === 0,
      JSON.stringify({ byRight, reports, written: clip.written }),
    );

    await js(mouse('mousedown', 0, 1, 0) + mouse('mousemove', 0, 1, 4) + mouse('mouseup', 0, 0, 4));
    await until(() => clip.written.length, 10, 100);
    const selected = await js(SELECTED);
    const byMouse = [...clip.written];
    await js(right);
    await until(() => clip.written.length > 1, 10, 100);
    const cleared = await js(SELECTED);
    check(
      'a selection by the mouse goes to the clipboard at once; the right button copies it, clears it and pastes nothing (X5, X6)',
      selected.length > 0 &&
        JSON.stringify(byMouse) === JSON.stringify([selected]) &&
        JSON.stringify(clip.written) === JSON.stringify([selected, selected]) &&
        cleared === '' &&
        (await got()) === '[]',
      JSON.stringify({ selected, byMouse, written: clip.written, cleared }),
    );

    const url = wc.getURL();
    await js(`(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('application/x-kermach-paths', JSON.stringify(['C:/a b/c.txt']));
    for (const type of ['dragover', 'drop'])
      document.querySelector('#panes > .pane.on .xterm-screen').dispatchEvent(
        new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
  })()`);
    const dropped = await got();
    check(
      'a row of the files dropped on the terminal goes to the program as its path (X7)',
      dropped.includes('C:/a b/c.txt') && JSON.parse(dropped).length === 1 && wc.getURL() === url,
      dropped,
    );

    const FONT = "window.__terms.find((x) => x.el.classList.contains('on')).term.options.fontSize";
    const fonts = [await js(FONT)];
    for (const [code, keyCode, more] of [
      ['Equal', 187, main],
      ['Digit0', 48, main],
      ['Minus', 189, { ...main, shiftKey: true }],
      ['Digit0', 48, main],
    ]) {
      const was = fonts.at(-1);
      await js(pressed(code, keyCode, more));
      await until(async () => (await js(FONT)) !== was, 20, 100);
      fonts.push(await js(FONT));
    }
    const noZoom = await got();
    check(
      'Ctrl with plus, minus and 0 change the font of the terminal, and the program does not get them (S14)',
      JSON.stringify(fonts) === '[17,18,17,16,17]' && noZoom === '[]',
      JSON.stringify({ fonts, noZoom }),
    );
    // X9, X10: the links. They are written past the program, so the daemon does not have them.
    const URL = 'https://example.com/a';
    const TERM = "window.__terms.find((x) => x.el.classList.contains('on')).term";
    const put = (text) => js(`new Promise((done) => ${TERM}.write(${JSON.stringify(text)}, done))`);
    await put(`\r\n${URL}\r\n${project}\r\nplain words\r\n`);
    /**
     * Mouse events on the second cell of the last line that begins with `text`. A line longer than the terminal is wrapped
     * on the rows after it (isWrapped), as the links of the page join them (terminal/links.ts): the path of the project is
     * longer than 70 columns on a small screen, where the frame of the page leaves the terminals less room.
     */
    const onRow = (text, types, more = {}) =>
      js(`(() => {
      const el = document.querySelector('#panes > .pane.on .xterm-screen');
      const buffer = ${TERM}.buffer.active;
      const whole = (row) => {
        let words = buffer.getLine(row).translateToString(false);
        for (let next = row + 1; buffer.getLine(next) && buffer.getLine(next).isWrapped; next++)
          words += buffer.getLine(next).translateToString(false);
        return words;
      };
      let row = buffer.length - 1;
      while (row >= 0 && (buffer.getLine(row).isWrapped || !whole(row).startsWith(${JSON.stringify(text)}))) row--;
      const at = el.getBoundingClientRect();
      const clientX = at.x + (at.width / ${size.cols}) * 1.5;
      const clientY = at.y + (at.height / ${size.rows}) * (row - buffer.viewportY + 0.5);
      for (const type of ${JSON.stringify(types)})
        el.dispatchEvent(new MouseEvent(type, { button: 0, buttons: type === 'mousedown' ? 1 : 0, detail: 1, view: window,
          clientX, clientY, bubbles: true, cancelable: true, ...${JSON.stringify(more)} }));
      return row - buffer.viewportY;
    })()`);
    const CLICK = ['mousedown', 'mouseup'];
    const opened = async (n) => {
      await until(() => links.asked.length >= n, 20, 100);
      await sleep(200);
      return JSON.stringify(links.asked.splice(0));
    };
    const ITEMS = "[...document.querySelectorAll('.dlg-menu .item')].map((x) => x.dataset.id).join()";
    const MENU_WHERE = `(() => {
    const at = document.activeElement;
    return (document.querySelector('.dlg-menu-back') ? 'menu, ' : '') + (at.closest('.pane.on') ? 'terminal' : 'not the terminal');
  })()`;
    const menuOpen = () => until(() => js(ITEMS), 40, 50);
    const menuGone = () => until(async () => !(await js(ITEMS)), 40, 50);
    links.asked.length = 0;

    // With no "Browser" an address goes straight to main (terminal.js:798). Since request 16б the browser's window part
    // is on the page and puts KermachBrowserOpen there: the test sets it aside for this check and gives it back after.
    await js('window.__browserOpen = window.KermachBrowserOpen; delete window.KermachBrowserOpen;');
    await onRow(URL, CLICK);
    const plain = await opened(1);
    await onRow(URL, CLICK, main);
    const withCtrl = await opened(1);
    await onRow('plain words', CLICK);
    const beside = await opened(1);
    const quiet = await got();
    await js(
      'if (window.__browserOpen) window.KermachBrowserOpen = window.__browserOpen; delete window.__browserOpen;',
    );
    check(
      'a click on an address and one with Ctrl ask main to open it, once each; a click beside asks nothing; the program gets nothing (X9)',
      plain === JSON.stringify([['link:open', URL]]) && withCtrl === plain && beside === '[]' && quiet === '[]',
      JSON.stringify({ plain, withCtrl, beside, quiet }),
    );

    // What the plugins put on the window is put here by the test, in place of what the built-in plugins put there since
    // request 16 of S7 (Markdown on, its document check: a document of the test is not on disk); theirs comes back after.
    await js(`(() => { window.__opened = [];
      const keep = {};
      for (const k of ['KermachBrowserOpen', 'KermachMarkdownOpen', 'KermachMarkdownOff', 'KermachMarkdownHas']) { keep[k] = window[k]; delete window[k]; }
      window.__theirs = keep;
      window.KermachBrowserOpen = (url) => { window.__opened.push('browser ' + url); return {}; };
      window.KermachMarkdownOff = (file) => { window.__opened.push('document ' + file); return Promise.resolve({ ok: true }); }; })()`);
    await onRow(URL, CLICK);
    await menuOpen();
    const where = await js(ITEMS);
    await js("document.querySelector('.dlg-menu .item[data-id=tab]')?.click()");
    await menuGone();
    await put('notes/a.md\r\n');
    await onRow('notes/a.md', CLICK);
    await until(async () => (await js('window.__opened.length')) >= 2, 20, 100);
    const byPlugins = await js('window.__opened.join()');
    await js(`(() => { delete window.KermachBrowserOpen; delete window.KermachMarkdownOff;
      for (const [k, v] of Object.entries(window.__theirs)) if (v) window[k] = v; })()`);
    const past = await opened(0);
    check(
      'with the plugins an address asks where to open it, and a document goes to its plugin; main opens neither (X9)',
      where === 'tab,sys' && byPlugins === `browser ${URL},document notes/a.md` && past === '[]',
      JSON.stringify({ where, byPlugins, past }),
    );

    const TITLE = "document.querySelector('#panes > .pane.on .xterm-screen').title";
    await onRow(URL, ['mousemove']);
    await until(() => js(TITLE), 20, 100);
    const hint = await js(TITLE);
    await onRow('plain words', ['mousemove']);
    await until(async () => !(await js(TITLE)), 20, 100);
    check(
      'the hint of an address is there under the mouse, and goes with it (X10)',
      hint.length > 10 && (await js(TITLE)) === '',
      JSON.stringify({ hint }),
    );

    await onRow(project, CLICK);
    await menuOpen();
    const folder = { items: await js(ITEMS), where: await js(MENU_WHERE) };
    const asked = await opened(1);
    await js("document.querySelector('.dlg-menu .item[data-id=terminal]')?.click()");
    const picked = await opened(1);
    await menuGone();
    const afterPick = await js(MENU_WHERE);
    await onRow(project, CLICK, main);
    await menuOpen();
    await js(pressed('Escape', 27));
    await menuGone();
    const leftMenu = await opened(1);
    check(
      'a folder has its menu; «Open in terminal» asks main for that folder, Esc asks nothing more; then the focus is in the terminal (X9)',
      folder.items === 'project,terminal,folder,copy' &&
        // The keys of an open menu are its own (divergence: D-099).
        folder.where === 'menu, not the terminal' &&
        asked === JSON.stringify([['link:has', project]]) &&
        picked === JSON.stringify([['link:terminal', project]]) &&
        leftMenu === asked &&
        afterPick === 'terminal' &&
        (await js(MENU_WHERE)) === 'terminal',
      JSON.stringify({ folder, asked, picked, afterPick, leftMenu, after: await js(MENU_WHERE) }),
    );

    await put('\x1b[?1000h\x1b[?1006h');
    await onRow(project, CLICK);
    await menuOpen();
    // The menu has come under the pointer: the browser says that the mouse left the terminal.
    await js("document.querySelector('#panes > .pane.on').dispatchEvent(new MouseEvent('mouseleave'))");
    const heldBack = await got();
    await js(pressed('Escape', 27));
    await menuGone();
    await onRow('plain words', CLICK);
    const handed = await got();
    await put('\x1b[?1000l\x1b[?1006l');
    links.asked.length = 0;
    check(
      'a program in mouse mode hears nothing of the click on a link, also when the menu comes under the pointer, and all of a click beside it (t892)',
      heldBack === '[]' && JSON.parse(handed).length === 2 && /\[<0;/.test(handed),
      JSON.stringify({ heldBack, handed }),
    );

    // X11: the card of a picture "[Image #N]". `term:image` is made up in main: the numbers it was asked, the answers it gives.
    const CARD = "document.querySelector('#panes > .pane.on .img-card')";
    const cardIs = (want) => until(async () => (await js(`!!${CARD}`)) === want, 40, 50);
    const askedNumbers = () => JSON.stringify(images.asked.splice(0).map((a) => a[1]));
    images.next = [{ url: PICTURE }];
    images.log.length = 0;
    images.t0 = Date.now();
    // What takes the card off besides the pointer (scroll, resize, leaving the pane), with the time: a red run says which one it was.
    await js(`(() => {
      const t0 = ${images.t0};
      const note = (what) => (window.__x11 ||= []).push(what + ' at ' + (Date.now() - t0) + ' ms');
      window.__x11 = [];
      window.__x11last = Date.now();
      window.__x11n = 0;
      // A render is counted only once the buffer holds the line: the cursor blinks, and a blink between this install and
      // the write would end the wait before the line is drawn (answers-05-fcp section 5.3).
      const term = ${TERM};
      const hasLine = () => {
        const b = term.buffer.active;
        for (let i = 0; i < b.length; i++) if (b.getLine(i)?.translateToString(true).includes('[Image #7]')) return true;
        return false;
      };
      term.onRender((e) => {
        if (hasLine()) window.__x11n++;
        window.__x11last = Date.now();
        note('render rows ' + e.start + '-' + e.end);
      });
      // What may make xterm draw all rows again (a render from row 0 clears the link, and the page asks again): a change of
      // focus or visibility, a font that has come, a new device pixel ratio, a lost drawing context, a new size of the pane.
      window.addEventListener('focus', () => note('window focus'));
      window.addEventListener('blur', () => note('window blur'));
      document.addEventListener('visibilitychange', () => note('visibility ' + document.visibilityState));
      document.fonts?.addEventListener('loadingdone', () => note('fonts loaded'));
      document.addEventListener('focusin', (ev) => note('focusin ' + (ev.target?.className || ev.target?.tagName)), true);
      document.addEventListener('focusout', (ev) => note('focusout ' + (ev.target?.className || ev.target?.tagName)), true);
      document.addEventListener('webglcontextlost', () => note('webgl context lost'), true);
      new ResizeObserver(() => note('pane box')).observe(document.querySelector('#panes > .pane.on'));
      ${TERM}.onScroll(() => note('scroll'));
      ${TERM}.onResize(() => note('resize'));
      document.querySelector('#panes > .pane.on').addEventListener('mouseleave', () => note('leave'));
      new MutationObserver((list) => list.forEach((m) => m.removedNodes.forEach((n) => n.classList?.contains('img-card') && note('card removed'))))
        .observe(document.querySelector('#panes > .pane.on'), { childList: true });
    })()`);
    await put('\r\n[Image #7] here\r\n');
    // The terminal draws a moment after the write. A draw that comes after the pointer made the link leave and come again, and
    // the page asked for the picture twice (run 50185397555): the pointer comes when the line has been drawn (a render after the
    // write, answers-05-s7 section 2: a quiet that began before the first draw passed at 304 ms, the draw came at 574 ms), and
    // then nothing has been drawn for 300 ms.
    await until(async () => (await js('window.__x11n')) > 0, 100, 50);
    await until(async () => (await js('Date.now() - window.__x11last')) >= 300, 60, 50);
    await onRow('[Image #7]', ['mousemove']);
    images.log.push(`move at ${Date.now() - images.t0} ms`);
    await cardIs(true);
    await until(() => js(`!!${CARD}?.querySelector('img')`), 40, 50);
    const hovered = { asked: askedNumbers(), picture: await js(`!!${CARD}?.querySelector('img')`) };
    await onRow('plain words', ['mousemove']);
    await cardIs(false);
    images.next = [{ missing: true }];
    await onRow('[Image #7]', CLICK);
    await cardIs(true);
    await until(async () => !!(await js(`${CARD}?.querySelector('img') || !!${CARD}?.textContent`)), 40, 50);
    await sleep(300);
    const clicked = {
      asked: askedNumbers(),
      picture: await js(`!!${CARD}?.querySelector('img')`),
      words: await js(`${CARD}?.textContent`),
    };
    await got();
    await js(pressed('Escape', 27));
    await cardIs(false);
    const afterEsc = await got();
    await onRow('plain words', ['mousemove']);
    askedNumbers();
    check(
      'a hover shows the card with the picture of its number, and going away takes it off; a click shows it at once, and with no picture it says so; Esc closes the card of a click and the program does not get it (X11)',
      hovered.asked === '[7]' &&
        hovered.picture &&
        clicked.asked === '[7]' &&
        !clicked.picture &&
        clicked.words.length > 0 &&
        afterEsc === '[]',
      JSON.stringify({
        hovered,
        clicked,
        afterEsc,
        log: images.log,
        page: await js('window.__x11'),
        now: Date.now() - images.t0,
      }),
    );

    // The question takes the place of the menu. Its Enter is for «Cancel». The paste is asked for before the menu is there: in
    // an open menu Ctrl+V is not for the terminal (divergence: D-099).
    clip.next = ['three\nfour'];
    clip.ms = [1500];
    await js(ctrlV);
    await onRow(project, CLICK);
    const underQuestion = await menuOpen();
    await until(open, 60, 50);
    await sleep(300);
    const over = { menu: await js(ITEMS), where: await js(WHERE) };
    await js(enter);
    const noEnterInQuestion = await got();
    await js(pressed('Escape', 27));
    await until(async () => !(await open()), 40, 50);
    const afterQuestion = await js(WHERE);
    links.asked.length = 0;
    check(
      'a question that takes the place of a menu keeps the focus, and no program gets its Enter; then the focus is in the terminal (D-051)',
      underQuestion === 'project,terminal,folder,copy' &&
        over.menu === '' &&
        over.where === 'question 1' &&
        noEnterInQuestion === '[]' &&
        afterQuestion === 'terminal 0',
      JSON.stringify({ underQuestion, over, noEnterInQuestion, afterQuestion }),
    );

    // Main answers on the folder late: its menu takes the place of a question about a paste.
    links.ms = [1500];
    await onRow(project, CLICK);
    clip.next = ['five\nsix'];
    await js(ctrlV);
    await until(open, 40, 50);
    const question = await js(WHERE);
    await menuOpen();
    await sleep(300);
    const instead = { dialogs: await js("document.querySelectorAll('.dlg').length"), where: await js(MENU_WHERE) };
    await js(enter);
    const noEnterInMenu = await got();
    await js(pressed('Escape', 27));
    await menuGone();
    await sleep(200);
    const atLast = await js(MENU_WHERE);
    links.asked.length = 0;
    check(
      'a menu that comes late takes the place of the question: the paste is not done, the focus does not go under the menu, no program gets the Enter (D-051)',
      question === 'question 1' &&
        instead.dialogs === 0 &&
        instead.where === 'menu, not the terminal' &&
        noEnterInMenu === '[]' &&
        atLast === 'terminal',
      JSON.stringify({ question, instead, noEnterInMenu, atLast }),
    );

    // An open menu has the keys, and gives them back however it goes (divergence: D-099). The keys and the presses are those
    // of the window: from the opening of the menu on, the program of the tab on the screen gets the letter typed after it.
    {
      wc.focus();
      /** A key as a keyboard gives it: with its letter, and `repeats` more while it is held. */
      const real = async (keyCode, repeats = 0, held = []) => {
        const char = keyCode === 'Return' ? '\r' : keyCode === 'Space' ? ' ' : keyCode.length === 1 ? keyCode : '';
        for (let i = 0; i <= repeats; i++) {
          const modifiers = i ? [...held, 'isAutoRepeat'] : held;
          wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
          if (char) wc.sendInputEvent({ type: 'char', keyCode: char, modifiers });
          await sleep(40);
        }
        wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: held });
        await sleep(40);
      };
      /** A press in the middle of the element, or at a point from its corner. */
      const press = async (sel, button = 'left', at = null) => {
        const r = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
        const zoom = wc.getZoomFactor();
        const x = Math.round((r.x + (at ? at[0] : r.width / 2)) * zoom);
        const y = Math.round((r.y + (at ? at[1] : r.height / 2)) * zoom);
        for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button, clickCount: 1 });
      };
      const FOLDER = 'project,terminal,folder,copy';
      const isFolder = async () => (await js(ITEMS)) === FOLDER;
      /** Opens the menu of the folder, closes it by `how`, types a letter: what main was asked, and who got what. */
      const typedAfter = async (how) => {
        // The program writes on the screen too: the path is put there anew.
        await put(`\r\n${project}\r\n`);
        links.asked.length = 0;
        const first = writes.length;
        await onRow(project, CLICK);
        await until(isFolder, 40, 50);
        await sleep(100);
        await how();
        const gone = await menuGone();
        await sleep(200);
        await real('x');
        await sleep(200);
        from = writes.length;
        // A program that asked to hear of the focus hears that it left and came back, as with a dialog: not a key.
        const keys = writes.map((data, i) => ({ data, sid: wroteTo[i] })).slice(first);
        const got = keys.filter(({ data }) => data !== '\x1b[I' && data !== '\x1b[O');
        return {
          gone,
          where: await js(WHERE),
          asked: links.asked.splice(0).filter(([ch]) => ch !== 'link:has'),
          got: got.map(({ data }) => data),
          to: got.map(({ sid }) => tabs.find((t) => t.sid === sid)?.name),
        };
      };
      const same = (name, is, asked = [], to = 'one') =>
        check(
          `${name}, and the next letter goes to the program on the screen, alone (D-099)`,
          JSON.stringify(is) === JSON.stringify({ gone: true, where: 'terminal 0', asked, got: ['x'], to: [to] }),
          JSON.stringify(is),
        );
      const second = async () => {
        await real('Down');
        await real('Down');
      };
      const chosen = [['link:terminal', project]];
      const reads = clip.reads;
      for (const [name, how, asked] of [
        ['Esc closes the menu', () => real('Escape')],
        ['Esc held down closes the menu', () => real('Escape', 3)],
        ['Tab closes the menu', () => real('Tab')],
        ['a press outside closes the menu', () => press('#panes > .pane.on', 'left', [4, 4])],
        ['a press on an item chooses it', () => press('.dlg-menu .item[data-id=terminal]'), chosen],
        ['Enter chooses the item at the arrows', () => second().then(() => real('Return')), chosen],
        ['Enter held down chooses it once', () => second().then(() => real('Return', 3)), chosen],
        ['the space bar chooses it', () => second().then(() => real('Space')), chosen],
        [
          'letters, arrows and Ctrl+V stay in the open menu',
          async () => {
            for (const k of ['z', 'q', 'Down', 'Up', 'End', 'Home']) await real(k);
            // An event of the page: a real press might go on to the clipboard of the person.
            await js(ctrlV);
            await sleep(200);
            await real('Escape');
          },
        ],
      ])
        same(name, await typedAfter(how), asked);
      check(
        'Ctrl+V in an open menu does not read the clipboard (D-099)',
        clip.reads === reads,
        `${clip.reads - reads}`,
      );

      let before = '';
      const replaced = await typedAfter(async () => {
        await real('Escape');
        await menuGone();
        // Main answers on the folder late: its menu takes the place of the menu of a tab.
        links.ms = [1200];
        await onRow(project, CLICK);
        await press(`#list > [data-sid="${sidOf('one')}"]`, 'right');
        before = await menuOpen();
        await until(isFolder, 60, 50);
        await real('Down');
        await real('Escape');
      });
      check('the menu of a tab was open first', !!before && before !== FOLDER, before);
      same('another menu takes the place of the first and is closed', replaced);

      const shownOther = await typedAfter(async () => {
        wc.send('term:show', { sid: sidOf('two') });
        await until(async () => (await onNow()) === sidOf('two'), 40, 50);
        await sleep(200);
        if (await js(ITEMS)) await real('Escape');
      });
      same('main shows another tab while the menu is open', shownOther, [], 'two');
      /** The letter does not stay on the line of the program of the second tab: its next word would be glued to it. */
      const showOne = async () => {
        await c.request('write', { sid: sidOf('two'), data: '\r' });
        wc.send('term:show', { sid: sidOf('one') });
        await until(async () => (await onNow()) === sidOf('one') && (await js(WHERE)) === 'terminal 0', 40, 50);
      };
      await showOne();

      // So does the question about a paste (divergence: D-102). What it lets into the program comes before the letter.
      const answered = async (how) => {
        const first = writes.length;
        clip.next = ['six\nseven'];
        await js(ctrlV);
        await until(open, 40, 50);
        await sleep(100);
        await how();
        const gone = !!(await until(async () => !(await open()), 40, 50));
        await sleep(200);
        await real('x');
        await sleep(200);
        from = writes.length;
        const keys = writes.map((data, i) => ({ data, sid: wroteTo[i] })).slice(first);
        const heard = keys.filter(({ data }) => data !== '\x1b[I' && data !== '\x1b[O');
        return {
          gone,
          where: await js(WHERE),
          got: heard.map(({ data }) => data),
          to: [...new Set(heard.map(({ sid }) => tabs.find((t) => t.sid === sid)?.name))],
        };
      };
      const before2 = clip.reads;
      const PASTED = ['six\rseven', 'x'];
      const WAYS = [
        ['Esc', () => real('Escape')],
        ['Esc held down', () => real('Escape', 3)],
        ['Enter held down on "Cancel"', () => real('Return', 3)],
        ['"Cancel"', () => press('.dlg .cancel')],
        ['the cross', () => press('.dlg .x')],
        ['"Paste"', () => press('.dlg .yes'), PASTED],
        ['Tab, then Enter held down', () => real('Tab').then(() => real('Return', 3)), PASTED],
        [
          'Enter after Ctrl+Tab and Ctrl+Shift+Tab, which leave the question and the tab as they are',
          async () => {
            await real('Tab', 0, ['control']);
            await real('Tab', 2, ['control', 'shift']);
            // The window walks its tabs there and back until Ctrl is let go. It hears that when the list of the walk is drawn.
            const walks = (on) => until(async () => (await js("!!document.querySelector('#tabSwitcher')")) === on, 40);
            const walked = await walks(true);
            wc.sendInputEvent({ type: 'keyUp', keyCode: 'Control' });
            check(
              'Ctrl+Tab over a question: the list of the walk comes, and goes with Ctrl',
              walked && (await walks(false)),
            );
            await real('Return');
          },
        ],
        [
          'Esc after letters and a press beside it',
          async () => {
            await press('#panes > .pane.on', 'left', [4, 4]);
            for (const k of ['z', 'q']) await real(k);
            await real('Escape');
          },
        ],
        [
          'Esc after main has shown another tab',
          async () => {
            wc.send('term:show', { sid: sidOf('two') });
            await until(async () => (await onNow()) === sidOf('two'), 40, 50);
            await sleep(200);
            await real('Escape');
          },
          ['x'],
          'two',
        ],
      ];
      for (const [name, how, got = ['x'], to = 'one'] of WAYS) {
        const is = await answered(how);
        check(
          `the question about a paste closed by ${name}: the next letter goes to the program on the screen (D-102)`,
          JSON.stringify(is) === JSON.stringify({ gone: true, where: 'terminal 0', got, to: [to] }),
          JSON.stringify(is),
        );
      }
      check(
        'an open question lets no paste be asked for: one read of the clipboard for each question',
        clip.reads - before2 === WAYS.length,
        `${clip.reads - before2} for ${WAYS.length}`,
      );
      clip.reads = before2;
      await showOne();
      await c.request('write', { sid: sidOf('one'), data: '\r' });
      await sleep(300);
    }

    check(
      'the clipboard of the person was not touched',
      realClip.length === 0 && clip.reads === 9,
      JSON.stringify({ realClip, reads: clip.reads }),
    );
    // The path is still on the line of the program, and the next word would be glued to it.
    await c.request('write', { sid: sidOf('one'), data: '\r' });
    const heard = async () => (await daemonText('one')).some((l) => /^said-.*c\.txt/.test(l));
    check('the program read the line with the path', !!(await until(heard, 40)));
  }

  /** The tabs print on; both have printed `more` lines more. */
  const printOn = async (more) => {
    const from = { one: await printed('one'), two: await printed('two') };
    for (const { sid } of tabs) await c.request('write', { sid, data: 'go\r' });
    return until(
      async () => (await printed('one')) > from.one + more && (await printed('two')) > from.two + more,
      100,
      50,
    );
  };
  const endsIn = (text, name) => text.filter((l) => l.trim() === `${name}-end`).length;
  /** Stops the tabs; each line of each must be in its buffer once and in order, as many as the daemon has. */
  const eachOnce = async (what) => {
    for (const { name, sid } of tabs) {
      const was = endsIn(await daemonText(name), name);
      await c.request('write', { sid, data: 'stop\r' });
      const stopped = await until(async () => endsIn(await daemonText(name), name) === was + 1, 40);
      const has = await printed(name);
      await until(async () => endsIn((await paneOf(name)).text, name) > was && (await count(name)) >= has, 40);
      const got = numbers((await paneOf(name))?.text ?? [], name);
      check(
        `${what}: each line of «${name}» is in the buffer once, in order`,
        !!stopped && inOrder(got) && got.length === has,
        about(got),
      );
    }
  };
  const attachedFrom = (n) =>
    JSON.stringify(
      attaches()
        .slice(n)
        .map((x) => x.args[0]),
    );
  const bothAttached = JSON.stringify(tabs.map((t) => ({ sid: t.sid, ...size })));

  // 8. The link to the daemon breaks while the tabs print. Main's end of the pipe is destroyed, as a broken pipe looks to
  // it; the daemon and the programs of the tabs live on, and main connects again by itself.
  const link = require(path.join(mainDir, 'terminals', 'state.js')).state;
  await printOn(20);
  const cut = {
    client: link.client,
    pid: link.client.daemonPid,
    attaches: attaches().length,
    one: await printed('one'),
  };
  cut.client.sock.destroy();
  await until(() => attaches().length >= cut.attaches + 2, 120);
  const back = { pid: link.client && link.client.daemonPid, one: await printed('one') };
  await until(async () => (await count('one')) > back.one + 20, 40);
  await eachOnce('after a lost link');
  const still = (await c.request('list')).sessions;
  check(
    'a lost link: each tab is attached once more, with its size; the same daemon and programs, which printed meanwhile',
    attachedFrom(cut.attaches) === bothAttached &&
      link.client !== cut.client &&
      back.pid === cut.pid &&
      tabs.every((t) => still.some((x) => x.sid === t.sid && x.pid === t.pid)) &&
      back.one > cut.one,
    JSON.stringify({
      attached: attachedFrom(cut.attaches),
      cut: cut.one,
      back: back.one,
      daemon: [cut.pid, back.pid],
      pids: still.map((x) => x.pid),
    }),
  );

  // `kermach tab buffer` (t1231): the command itself, as in a terminal of the project, over the channel of this run.
  const cli = require(path.join(ROOT, 'plugins', 'browser', 'cli.js'));
  const kermach = (...args) =>
    new Promise((resolve) => {
      const command = path.join(ROOT, 'bin', process.platform === 'win32' ? 'kermach.cmd' : 'kermach');
      const [file, before] = process.platform === 'win32' ? ['cmd.exe', ['/d', '/c', command]] : [command, []];
      const env = { ...process.env, ...cli.envFor(info) };
      execFile(file, [...before, ...args], { env, windowsHide: true, timeout: 60000 }, (err, stdout, stderr) =>
        resolve({ code: err ? err.code : 0, stdout: String(stdout), stderr: String(stderr).trim() }),
      );
    });
  // An emoji is left to the unit test: the console of an old Windows may pass it on in another way.
  const WIDE = '\u6f22\u5b57 |';
  for (const { name, sid } of tabs) {
    await c.request('write', { sid, data: 'wide\r' });
    await until(async () => (await daemonText(name)).some((l) => l.includes(WIDE)), 40);
    await until(async () => (await paneOf(name)).text.some((l) => l.includes(WIDE)), 40);
    const r = await kermach('tab', 'buffer', sid, '--json');
    let told = null;
    try {
      told = JSON.parse(r.stdout);
    } catch {
      // Not JSON: the check below says what came instead.
    }
    check(
      `kermach tab buffer: the screen of «${name}» in the window is the one the daemon has, wide characters too`,
      r.code === 0 &&
        !!told &&
        told.sid === sid &&
        told.kind === 'shell' &&
        told.title === name &&
        told.cols === size.cols &&
        told.rows === size.rows &&
        told.diff.length === 0 &&
        told.same === told.rows &&
        told.screen.some((l) => l.includes(WIDE)),
      JSON.stringify({
        code: r.code,
        err: r.stderr.slice(0, 300),
        same: told?.same,
        rows: told?.rows,
        diff: told?.diff,
      }),
    );
  }
  const cells = await wc.executeJavaScript(
    `window.KermachTermBuffer?.(${JSON.stringify(sidOf('one'))}).then((r) => r.lines.flatMap((l) => l.cells).filter((x) => x[3] === 2))`,
  );
  check(
    'the window tells a wide character as one cell of two',
    !!cells &&
      cells
        .slice(-2)
        .map((x) => x[1])
        .join('') === '\u6f22\u5b57',
    JSON.stringify(cells),
  );

  // 9. A tab goes to the background and comes back.
  const bridge = (code) => wc.executeJavaScript(`window.kermach.term.${code}`);
  const hidden = { attaches: attaches().length, answer: await bridge(`hide(${JSON.stringify(sidOf('one'))})`) };
  await until(async () => (await state()).length === 1, 40);
  const left = await state();
  check(
    'a tab in the background has no pane; the other one is shown and has the focus',
    JSON.stringify(left.map((p) => [p.sid, p.on, p.focus])) === JSON.stringify([[sidOf('two'), true, true]]),
    JSON.stringify({ answer: hidden.answer, panes: left.map((p) => [p.sid, p.on, p.focus]) }),
  );
  // The page knows of the background by the next list.
  const saidNo = () =>
    wc.executeJavaScript(`window.KermachTermBuffer(${JSON.stringify(sidOf('one'))}).then((r) => r.error)`);
  await until(async () => /скрыта/.test(String(await saidNo())), 40);
  const refusals = [await kermach('tab', 'buffer', sidOf('one')), await kermach('tab', 'buffer', 'no-such-tab')];
  check(
    'kermach tab buffer: a tab in the background and one that is not there are refused with code 4, each with its words',
    refusals.every((r) => r.code === 4) &&
      /вкладка скрыта/.test(refusals[0].stderr) &&
      /нет вкладки/.test(refusals[1].stderr),
    JSON.stringify(refusals),
  );
  await printOn(20);
  // P23, N5 (m05 S7, request 12): "in background: 1" after "Layout" opens its list, and its "show" brings the tab back.
  const bgOf = () =>
    wc.executeJavaScript(`(() => {
      const b = document.getElementById('bgBtn'), l = document.getElementById('bgList');
      return b && l && { text: b.textContent, after: b.previousElementSibling?.id, btn: !b.hidden, list: !l.hidden,
        items: [...l.querySelectorAll('.item button[data-sid]')].map((x) => x.dataset.sid) };
    })()`);
  const bgBefore = await bgOf();
  await wc.executeJavaScript(`document.getElementById('bgBtn')?.click()`);
  await until(async () => (await bgOf())?.list, 20);
  const bgOpen = await bgOf();
  await wc.executeJavaScript(`document.querySelector('#bgList .item button[data-sid]')?.click()`);
  await until(async () => (await paneOf('one'))?.on, 40);
  const bgAfter = await bgOf();
  check(
    'P23: "in background: 1" stands after "Layout"; its list has the tab, and "show" brings it back and closes the list',
    !!bgBefore &&
      bgBefore.text.endsWith(': 1') &&
      bgBefore.after === 'layoutBtn' &&
      bgBefore.btn &&
      !bgBefore.list &&
      JSON.stringify(bgOpen?.items) === JSON.stringify([sidOf('one')]) &&
      !!(await paneOf('one'))?.on &&
      !bgAfter?.list,
    JSON.stringify({ bgBefore, bgOpen, bgAfter }),
  );
  await until(async () => !(await bgOf())?.btn, 40);
  check('P23: with no tab in the background the button is hidden', !(await bgOf())?.btn, JSON.stringify(await bgOf()));
  await eachOnce('after the background');
  check(
    'the tab that came back is shown, and only it is attached again',
    !!(await paneOf('one'))?.on && attachedFrom(hidden.attaches) === JSON.stringify([{ sid: sidOf('one'), ...size }]),
    attachedFrom(hidden.attaches),
  );

  // 10. The page is loaded again while the tabs print: a new life of the page, so `open` is sent once more (as the legacy
  // page). Main still sends the output of the old attach, and the new page gets it before its own.
  const before = { opens: opens(wc.id).length, attaches: attaches().length };
  await printOn(20);
  wc.reload();
  await until(() => attaches().length >= before.attaches + 2, 120);
  await sleep(1000);
  await eachOnce('after the page is loaded again');
  check(
    'a page loaded again asks with `open` once more, and only once; each tab is attached once',
    before.opens === 1 && opens(wc.id).length === 2 && attaches().length === before.attaches + 2,
    JSON.stringify({ before, opens: opens(wc.id).length, attaches: attaches().length }),
  );

  // P16, P17, P18 (m05 S7, requests 6 and 7): real clicks of the page. Two more tabs are made by the page for the crosses:
  // the cross of a tab off the screen and the drawing in it close that tab and show nothing (the click goes up through the
  // tab); a click on a tab and on its row shows it; a click on the tab on the screen gives its terminal the focus back after
  // the focus went to the page. A right click on a row and "…" open the menu of the tab, Esc closes it and gives the focus
  // back. The first tab is shown again at the end, and the window has its two tabs again.
  const clicks = async (sel, type = 'click') => {
    // A drawing has no click(): the event is sent as the mouse sends it, going up.
    const send = `.dispatchEvent(new MouseEvent('${type}', { bubbles: true, cancelable: true, button: ${type === 'click' ? 0 : 2}, clientX: 40, clientY: 60 }))`;
    await wc.executeJavaScript(`document.querySelector(${JSON.stringify(sel)})?${send}`);
    await sleep(300);
    return (await state()).map((p) => [p.sid, p.on, p.focus]);
  };
  const [first, second] = [sidOf('one'), sidOf('two')];
  const onIs = (got, sid) => got.every(([s, on]) => on === (s === sid));
  const more = [];
  for (const title of ['three', 'four']) {
    const made = await wc.executeJavaScript(`window.kermach.term.create('shell', 100, 30, { title: '${title}' })`);
    if (made?.session?.sid) more.push(made.session.sid);
  }
  await until(async () => (await state()).length === 4, 100, 50);
  const madeFour = (await state()).length;
  await clicks(`#tabs .tab[data-sid="${first}"]`);
  // The pane goes when main has answered the close.
  const gone = async (sid) => {
    await until(async () => !(await state()).some((p) => p.sid === sid), 40);
    return (await state()).map((p) => [p.sid, p.on, p.focus]);
  };
  // Right after the click, before main has answered: the closed tab is not shown.
  const atCross = await clicks(`#tabs .tab[data-sid="${more[0]}"] [data-close]`);
  const byCross = await gone(more[0]);
  const atDrawing = await clicks(`#tabs .tab[data-sid="${more[1]}"] [data-close] svg`);
  const byDrawing = await gone(more[1]);
  const closes = calls.filter((x) => x.ch === 'term:close' && x.wc === wc.id).map((x) => x.args[0]);
  const byTab = await clicks(`#tabs .tab[data-sid="${second}"]`);
  const byRow = await clicks(`#list > [data-sid="${first}"]`);
  await wc.executeJavaScript('document.activeElement?.blur()');
  const blurred = (await state()).some((p) => p.focus);
  const refocused = await clicks(`#tabs .tab[data-sid="${first}"]`);
  check(
    'a click on the cross of a tab or on its drawing closes it and does not show it; a click on a tab or a row shows it; a click on the shown tab gives the focus back (P16, P18)',
    madeFour === 4 &&
      more.length === 2 &&
      onIs(atCross, first) &&
      onIs(atDrawing, first) &&
      onIs(byCross, first) &&
      !byCross.some(([s]) => s === more[0]) &&
      onIs(byDrawing, first) &&
      byDrawing.length === 2 &&
      JSON.stringify(closes) === JSON.stringify(more.map((sid) => ({ sid }))) &&
      onIs(byTab, second) &&
      onIs(byRow, first) &&
      !blurred &&
      JSON.stringify(refocused.find(([s]) => s === first)) === JSON.stringify([first, true, true]),
    JSON.stringify({ madeFour, atCross, byCross, atDrawing, byDrawing, closes, byTab, byRow, blurred, refocused }),
  );
  const ITEMS = `[...document.querySelectorAll('[data-testid="menu.item"]')].map((e) => e.dataset.id)`;
  const esc = () =>
    wc.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await clicks(`#list > [data-sid="${second}"]`, 'contextmenu');
  const rowMenu = await wc.executeJavaScript(ITEMS);
  await esc();
  await sleep(300);
  const afterEsc = {
    items: await wc.executeJavaScript(ITEMS),
    panes: (await state()).map((p) => [p.sid, p.on, p.focus]),
  };
  await clicks('#tabMore');
  const moreMenu = {
    items: await wc.executeJavaScript(ITEMS),
    open: await wc.executeJavaScript(`document.querySelector('#tabMore').className`),
  };
  await esc();
  await sleep(300);
  const moreAfter = await wc.executeJavaScript(`document.querySelector('#tabMore').className`);
  const shellItems = JSON.stringify(['look', 'rename', 'hide', 'close']);
  check(
    'a right click on a row and "…" open the menu of the tab; Esc closes it and gives the focus back to the terminal (P17)',
    JSON.stringify(rowMenu) === shellItems &&
      JSON.stringify(afterEsc.items) === '[]' &&
      JSON.stringify(afterEsc.panes.find(([s]) => s === first)) === JSON.stringify([first, true, true]) &&
      JSON.stringify(moreMenu.items) === shellItems &&
      moreMenu.open === 'open' &&
      moreAfter === '',
    JSON.stringify({ rowMenu, afterEsc, moreMenu, moreAfter }),
  );
  // P18: while main has not answered a close, the output of the tab is not written in it (project-page.js:2325); after a
  // refusal the tab stays, and what comes then is written. The close is held in main, and main refuses it.
  const five = (await wc.executeJavaScript(`window.kermach.term.create('shell', 100, 30, { title: 'five' })`))?.session
    ?.sid;
  if (five) more.push(five);
  await until(async () => (await state()).some((p) => p.sid === five), 100, 50);
  closeHold.on = true;
  await clicks(`#tabs .tab[data-sid="${five}"] [data-close]`);
  await until(async () => calls.some((x) => x.ch === 'term:close' && x.args[0]?.sid === five), 40);
  wc.send('term:data', { sid: five, data: '\r\nHELD-OUT-1\r\n' });
  await sleep(300);
  closeHold.on = false;
  closeHold.release();
  await sleep(300);
  wc.send('term:data', { sid: five, data: '\r\nAFTER-OUT-2\r\n' });
  await until(
    async () => (await state()).some((p) => p.sid === five && p.text.some((l) => l.includes('AFTER-OUT-2'))),
    40,
  );
  const heldText = ((await state()).find((p) => p.sid === five)?.text ?? []).filter((l) => /-OUT-/.test(l));
  check(
    'the output of a tab whose close main has not answered is not written in it; refused, the tab stays and writes again (P18)',
    !!five && JSON.stringify(heldText.map((l) => l.trim())) === JSON.stringify(['AFTER-OUT-2']),
    JSON.stringify({ five, heldText }),
  );
  // Now closed for real: the window has its two tabs again.
  await clicks(`#tabs .tab[data-sid="${five}"] [data-close]`);
  await gone(five);
  // A tab the cross did not close does not stay behind.
  for (const sid of more) await c.request('kill', { sid }).catch(() => {});

  // P20: a tab carried with the mouse (real input events, as a hand), by its row in the list: the strip is not on the
  // screen while the list is. «two» before «one» sends one term:reorder, and the strip and the list have the new order;
  // Esc in the middle sends nothing; carried back, the order is the one of the start, which the saved tabs below are
  // checked by.
  {
    const zoom = wc.getZoomFactor();
    const at = (x, y, more = {}) => ({
      x: Math.round(x * zoom),
      y: Math.round(y * zoom),
      button: 'left',
      clickCount: 1,
      ...more,
    });
    const placeOf = (sid) =>
      wc.executeJavaScript(`(() => {
        const r = document.querySelector('#list > [data-sid=${JSON.stringify(sid)}]')?.getBoundingClientRect();
        return r && r.height ? { x: r.left + r.width / 2, top: r.top, height: r.height } : null;
      })()`);
    const order = () =>
      wc.executeJavaScript(`[['#tabs', '.tab'], ['#list', '[data-sid]']].map(([box, sel]) =>
        [...document.querySelectorAll(box + ' > ' + sel)].map((e) => e.dataset.sid))`);
    const carry = async (sid, to, esc = false) => {
      const from = await placeOf(sid);
      const onto = await placeOf(to);
      if (!from || !onto) return null;
      const y0 = from.top + from.height / 2;
      const y1 = onto.top + 4;
      wc.sendInputEvent({ type: 'mouseMove', ...at(from.x, y0) });
      wc.sendInputEvent({ type: 'mouseDown', ...at(from.x, y0) });
      for (const f of [0.25, 0.5, 0.75, 1]) {
        await sleep(60);
        wc.sendInputEvent({ type: 'mouseMove', ...at(from.x, y0 + (y1 - y0) * f, { modifiers: ['leftButtonDown'] }) });
      }
      // A hidden window draws no frames, and Chromium gives the page the moves with the next event that is not one: a
      // press of Shift, which the page and the terminal do nothing with.
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
      await sleep(150);
      const marks = await wc.executeJavaScript(`(() => ({
        src: [...document.querySelectorAll('.drag-src')].map((e) => e.dataset.sid),
        before: [...document.querySelectorAll('#list > .ins-before')].map((e) => e.dataset.sid),
        dragging: document.body.classList.contains('dragging'),
      }))()`);
      if (esc) {
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
        await sleep(150);
      }
      wc.sendInputEvent({ type: 'mouseUp', ...at(from.x, y1) });
      await sleep(400);
      return marks;
    };
    const reorders = () => calls.filter((x) => x.ch === 'term:reorder' && x.wc === wc.id).map((x) => x.args[0]);
    const carried = await carry(second, first);
    const afterCarry = { order: await order(), reorders: reorders() };
    const escMarks = await carry(first, second, true);
    const afterEsc = {
      order: await order(),
      reorders: reorders(),
      dragging: await wc.executeJavaScript(`document.body.classList.contains('dragging')`),
    };
    await carry(first, second);
    const back = { order: await order(), reorders: reorders() };
    const both = (a, b) =>
      JSON.stringify([
        [a, b],
        [a, b],
      ]);
    check(
      'a tab carried with the mouse before another sends one term:reorder and the strip and the list have that order; Esc in the middle sends nothing; carried back, the order is the first one (P20)',
      JSON.stringify(carried) === JSON.stringify({ src: [second, second], before: [first], dragging: true }) &&
        JSON.stringify(afterCarry.order) === both(second, first) &&
        JSON.stringify(afterCarry.reorders) === JSON.stringify([{ sids: [second, first] }]) &&
        !!escMarks?.dragging &&
        JSON.stringify(afterEsc.order) === both(second, first) &&
        afterEsc.reorders.length === 1 &&
        !afterEsc.dragging &&
        JSON.stringify(back.order) === both(first, second) &&
        JSON.stringify(back.reorders) === JSON.stringify([{ sids: [second, first] }, { sids: [first, second] }]),
      JSON.stringify({ carried, afterCarry, escMarks, afterEsc, back }),
    );
  }

  // P10: the edge of the right panel carried with the mouse: the terminals are fitted to the width that is left. To the
  // right, so that a narrow screen does not matter: the panel gets narrower and the terminal wider. Carried back after.
  {
    const zoom = wc.getZoomFactor();
    const at = (x, y, more = {}) => ({
      x: Math.round(x * zoom),
      y: Math.round(y * zoom),
      button: 'left',
      clickCount: 1,
      ...more,
    });
    const grip = () =>
      wc.executeJavaScript(`(() => {
        const g = document.getElementById('rightGrip');
        const r = g && g.getBoundingClientRect();
        const right = document.getElementById('right');
        return r && r.width && right && !right.hidden
          ? { x: r.left + r.width / 2, y: r.top + r.height / 2, panel: right.getBoundingClientRect().width } : null;
      })()`);
    const onScreen = async () => (await state()).find((p) => p.on);
    const daemonCols = async (sid) => (await c.request('list')).sessions.find((x) => x.sid === sid)?.cols;
    const carryEdge = async (by) => {
      const from = await grip();
      wc.sendInputEvent({ type: 'mouseMove', ...at(from.x, from.y) });
      wc.sendInputEvent({ type: 'mouseDown', ...at(from.x, from.y) });
      for (const f of [0.25, 0.5, 0.75, 1]) {
        await sleep(60);
        wc.sendInputEvent({ type: 'mouseMove', ...at(from.x + by * f, from.y, { modifiers: ['leftButtonDown'] }) });
      }
      // The moves of a hidden window come with the next event that is not one (as in P20 above).
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
      await sleep(150);
      wc.sendInputEvent({ type: 'mouseUp', ...at(from.x + by, from.y) });
    };
    // The panel changes at once, the terminal with a frame, and a hidden window draws about once a second. So each step
    // waits for the width it expects, the same in the daemon and twice in a row, read after two frames of the page (a
    // picture of it asks for them). `late`: it did not come in 10 s.
    const read = async () => {
      void wc.capturePage(undefined, { stayHidden: true }).catch(() => {});
      await wc.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))');
      const on = await onScreen();
      return { panel: (await grip())?.panel, cols: on?.cols, daemon: await daemonCols(on?.sid) };
    };
    const widths = async (done) => {
      const got = await settled(read, (w) => w.cols === w.daemon && done(w));
      return got.ok ? got.value : { ...got.value, late: true };
    };
    const closed = !(await grip());
    const before = await widths(() => true);
    if (closed) await clicks('#rightShow');
    const open = await widths((w) => !!w.panel && (!closed || w.cols !== before.cols));
    await carryEdge(100);
    const narrow = await widths((w) => w.cols > open.cols);
    await carryEdge(-100);
    const again = await widths((w) => w.cols === open.cols);
    check(
      'the edge of the right panel dragged 100 px: the panel is narrower and the terminal has more columns, on the screen and in the daemon; dragged back, as before (P10)',
      !open.late &&
        !narrow.late &&
        !again.late &&
        !!open.cols &&
        Math.abs(open.panel - narrow.panel - 100) <= 2 &&
        narrow.cols > open.cols &&
        narrow.daemon === narrow.cols &&
        Math.abs(again.panel - open.panel) <= 2 &&
        again.cols === open.cols,
      JSON.stringify({ before, open, narrow, again }),
    );
    // The panel is as it was before: the checks below read what the shells have, and a narrower part breaks its lines.
    if (closed) {
      await clicks('#rtabs [data-act="close"]');
      check('the panel opened for P10 is closed again', !(await grip()));
    }
  }

  // P34: two terminals in view. The focus of the keyboard is in the tab on the screen, not in the one that came into view
  // last, and goes with a tab chosen in the strip that was in view already (renderer/project-page.js:596).
  {
    const press = (sel) =>
      wc.executeJavaScript(
        `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.click(); return !!el; })()`,
      );
    const at = () =>
      wc.executeJavaScript(`(() => {
        const pane = document.activeElement && document.activeElement.closest('#panes > .pane');
        const on = document.querySelector('#tabs .tab.on');
        return { keys: pane ? pane.dataset.sid : '', shown: on ? on.dataset.sid : '',
          vis: [...document.querySelectorAll('#tabs .tab.vis')].map((e) => e.dataset.sid),
          view: document.querySelectorAll('#panes > .pane.on').length };
      })()`);
    // Asks until the answer is yes, 6 s at most.
    const until = async (ask) => {
      for (let i = 0; i < 40 && !(await ask()); i++) await sleep(150);
    };
    const kind = async (id) => {
      await press('#layoutBtn');
      await until(() => press(`.dlg-menu .item[data-id="k:${id}"]`));
      await until(async () => (await at()).view === (id === 'one' ? 1 : 2));
    };
    // The window once it is as wanted, or as it still is.
    const settled = async (sid) => {
      let s = await at();
      await until(async () => {
        s = await at();
        return s.keys !== '' && s.keys === s.shown && s.vis.length === 1 && (!sid || s.shown === sid);
      });
      return s;
    };
    await kind('cols2');
    const steps = [await settled('')];
    for (const name of ['one', 'two', 'one']) {
      await press(`#tabs .tab[data-sid="${sidOf(name)}"]`);
      steps.push(await settled(sidOf(name)));
    }
    check(
      'P34: with two terminals in view the keys go to the tab on the screen, after each choice in the strip too, and the other one is marked',
      steps.every((s) => s.view === 2 && s.keys !== '' && s.keys === s.shown && s.vis.length === 1) &&
        steps
          .slice(1)
          .map((s) => s.shown)
          .join() === ['one', 'two', 'one'].map(sidOf).join(),
      JSON.stringify(steps),
    );

    // The same with two shells, by what each of them got: a text that goes to the program of the other part is the harm. The
    // mouse and the keys are real input events, and what a shell has is read from the daemon.
    const shells = {};
    for (const name of ['left', 'right']) {
      const made = await wc.executeJavaScript(`window.kermach.term.create('shell', 100, 30, { title: '${name}' })`);
      shells[name] = made?.session?.sid;
    }
    const { left, right } = shells;
    await until(async () => (await state()).filter((p) => p.sid === left || p.sid === right).length === 2);
    const pick = async (sid) => {
      await press(`#tabs .tab[data-sid="${sid}"]`);
      await settled(sid);
    };
    // «left» in the part with the focus, «right» in the other one.
    await pick(left);
    const focusOf = () => wc.executeJavaScript('window.kermach.layout.get()').then((l) => (l ? l.focus : -1));
    const partOf = (sid) =>
      wc.executeJavaScript(
        `(() => { const r = document.querySelector('#panes > .pane[data-sid="${sid}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
      );
    const other = sidOf('two');
    const clickIn = async (sid) => {
      const zoom = wc.getZoomFactor();
      const p = await partOf(sid);
      const ev = { x: Math.round(p.x * zoom), y: Math.round(p.y * zoom), button: 'left', clickCount: 1 };
      wc.sendInputEvent({ type: 'mouseDown', ...ev });
      wc.sendInputEvent({ type: 'mouseUp', ...ev });
      await settled(sid);
    };
    const inView = (sid) =>
      wc.executeJavaScript(`document.querySelector('#panes > .pane[data-sid="${sid}"]').classList.contains('on')`);
    for (const sid of [sidOf('one'), other]) if (await inView(sid)) await clickIn(sid);
    await pick(right);
    const type = (text) => {
      for (const ch of text) {
        const keyCode = ch.toUpperCase();
        wc.sendInputEvent({ type: 'keyDown', keyCode });
        wc.sendInputEvent({ type: 'char', keyCode: ch });
        wc.sendInputEvent({ type: 'keyUp', keyCode });
      }
    };
    // Without the line ends: in a narrow part a typed text is wrapped, and `read` gives each row on its own line.
    const has = async (sid, text) =>
      String((await c.request('read', { sid })).text || '')
        .replace(/\r?\n/g, '')
        .includes(text);
    const got = [];
    const says = async (how, sid, text) => {
      type(text);
      await until(async () => (await has(left, text)) || (await has(right, text)));
      // A letter that goes astray comes at the same time: it is looked for once the text is there.
      await sleep(300);
      got.push({
        how,
        to: sid === left ? 'left' : 'right',
        left: await has(left, text),
        right: await has(right, text),
      });
    };
    const both = [await inView(left), await inView(right)];
    const went = (g) => g.left === (g.to === 'left') && g.right === (g.to === 'right');
    // The first text that goes astray ends the turns: on a broken page each of the others would wait for its limit.
    for (const [how, go, sid, text] of [
      ['a press', clickIn, left, 'qaa'],
      ['a press', clickIn, right, 'qbb'],
      ['the strip', pick, left, 'qcc'],
      ['the strip', pick, right, 'qdd'],
      ['a press', clickIn, left, 'qee'],
    ]) {
      if (!both.every(Boolean) || !got.every(went)) break;
      await go(sid);
      await says(how, sid, text);
    }
    // The file is written 300 ms after the change; then the page is loaded again, and nobody presses anything.
    const saved = await focusOf();
    let again = null;
    if (got.length === 5 && got.every(went)) {
      await sleep(600);
      wc.reload();
      await until(async () => {
        const s = await at().catch(() => null);
        return !!s && s.view === 2 && s.keys !== '' && s.keys === s.shown;
      });
      again = await at();
      await says('the window opened again', left, 'qff');
    }
    check(
      'P34: with two shells in view a typed text goes to the one that was pressed, or chosen in the strip, or had the focus when the window was closed, and never to the other',
      both.every(Boolean) && got.length === 6 && got.every(went) && again?.shown === left,
      JSON.stringify({ both, saved, got, again: again?.shown === left }),
    );
    await kind('one');
    for (const sid of [left, right]) {
      await press(`#tabs .tab[data-sid="${sid}"] [data-close]`);
      await until(async () => !(await state()).some((p) => p.sid === sid));
      await c.request('kill', { sid }).catch(() => {});
    }
  }

  // 11. The programs end: the window says so in their tabs. The tabs stay in the file of the project.
  for (const { sid } of tabs) await c.request('kill', { sid });
  const notices = async () => (await state()).map((p) => p.text.filter((l) => /^\[.+\]$/.test(l.trim())).at(-1) ?? '');
  await until(async () => (await notices()).every(Boolean), 40);
  const ended = await notices();
  check(
    'the end of a program is written in its tab, with the name of the tab',
    ended.length === 2 && ended[0].startsWith('[one ') && ended[1].startsWith('[two '),
    JSON.stringify(ended),
  );

  // 12. The window opens on saved tabs without a live terminal. Main starts them again; «two» cannot start: its folder is
  // not one of the project, so it is refused before anything runs.
  const file = require(path.join(mainDir, 'tabs.js'));
  const data = String(process.env.KERMACH_DATA);
  const entry = file.load(data, info.id, () => {}).tabs.find((t) => t.sid === sidOf('two'));
  file.replace(
    data,
    info.id,
    sidOf('two'),
    { ...entry, extra: JSON.stringify({ cwd: path.join(data, 'nothing') }) },
    () => {},
  );
  w.destroy();
  const startedFrom = Date.now();
  await projects.webContents.executeJavaScript(`window.kermach.projects.open(${JSON.stringify(info.id)})`);
  w = await ready(PAGE.project);
  check('the project window is open on its saved tabs', !!w);
  if (!w) return;
  const savedWc = w.webContents;
  const savedState = async () => (await savedWc.executeJavaScript(STATE)) || [];
  /** What main said in a tab, each in its brackets. A narrow window breaks a long one into rows. */
  const saidIn = (p) => (p ? p.text : []).join('').match(/\[[^\]]+\]/g) ?? [];
  await until(async () => {
    const all = await savedState();
    return (
      all.length === 2 &&
      all.some((p) => p.sid !== sidOf('two') && p.sid !== sidOf('one')) &&
      /nothing/.test(saidIn(all.find((p) => p.sid === sidOf('two'))).at(-1))
    );
  }, 80);
  const started = (await c.request('list')).sessions.filter((x) => !tabs.some((t) => t.sid === x.sid));
  for (const x of started)
    tabs.push({ name: `started ${x.title}`, sid: x.sid, pid: x.pid, from: startedFrom, to: Date.now() });
  const saved = await savedState();
  const firstAnswer = listsOf(savedWc.id)[0]?.answer?.sessions ?? [];
  check(
    'the first list has the saved tabs as ones that wait for their start, without a pid',
    JSON.stringify(firstAnswer.map((x) => [x.sid, x.alive, x.connecting, x.failed, x.pid ?? null])) ===
      JSON.stringify(['one', 'two'].map((name) => [sidOf(name), false, true, false, null])),
    JSON.stringify(firstAnswer.map((x) => [x.sid, x.alive, x.connecting, x.failed, x.pid ?? null])),
  );
  const why = saved.find((p) => p.sid === sidOf('two'));
  check(
    'a saved tab is started again under a new sid and attached; the one that did not start says why',
    started.length === 1 &&
      started[0].title === 'one' &&
      saved.some((p) => p.sid === started[0].sid) &&
      !saved.some((p) => p.sid === sidOf('one')) &&
      calls
        .filter((x) => x.ch === 'term:attach' && x.wc === savedWc.id)
        .map((x) => x.args[0].sid)
        .join() === started[0].sid &&
      // «connecting…» comes first, unless main refused before the page had the tab.
      saidIn(why).length <= 2 &&
      saidIn(why).filter((l) => l.includes('nothing')).length === 1 &&
      saidIn(why).at(-1).includes('nothing'),
    JSON.stringify({ started: started.map((x) => x.title), panes: saved.map((p) => p.sid), two: saidIn(why) }),
  );

  // 13. X4, Ctrl+Shift+W (K5): in a terminal the program does not get it, and the page closes the tab. Last, because the tab goes.
  // (The check was in section 7 with the other keys of the tabs until #272, when the key began to close the tab; it came back here.)
  {
    const live = saved.find((p) => p.sid === started[0].sid);
    const shutKey = JSON.stringify({
      code: 'KeyW',
      key: 'W',
      keyCode: 87,
      ctrlKey: !mac,
      metaKey: mac,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    await savedWc.executeJavaScript("document.querySelector('#panes > .pane.on textarea').focus()");
    const before = writes.length;
    await savedWc.executeJavaScript(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', ${shutKey}))`);
    await until(async () => !(await savedState()).some((p) => p.sid === started[0].sid), 40, 100);
    await sleep(300);
    const after = await savedState();
    const keyBytes = writes.slice(before).filter((d) => d !== '\x1b[O' && d !== '\x1b[I');
    check(
      'Ctrl+Shift+W in a terminal: the program does not get the key, and the tab is closed (X4, K5)',
      !!live &&
        // The terminal that goes away reports the loss of its focus (ESC [ O) to a program that asked for it: that is not the key.
        keyBytes.length === 0 &&
        !after.some((p) => p.sid === started[0].sid) &&
        calls.some((x) => x.ch === 'term:close' && x.wc === savedWc.id && x.args[0].sid === started[0].sid),
      JSON.stringify({ wrote: keyBytes, left: after.map((p) => p.sid) }),
    );
  }

  check('no CSP violation in the consoles', violations.length === 0, violations.join(' | ').slice(0, 300));
  check(
    'no window is visible',
    BrowserWindow.getAllWindows().every((x) => !x.isVisible()),
  );
  check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
};

app.whenReady().then(async () => {
  try {
    await run();
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  await done();
});

process.argv.push('--project', String(process.env.SMOKE_PROJECT));
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
