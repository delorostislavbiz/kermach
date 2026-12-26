// divergence: D-065, D-068
// The first picture of a new page, the project window's or the projects window's (SMOKE_WINDOW): what a person sees when
// main shows the window, at `ready-to-show`, and what they see when the page is ready and main has not told it the project
// or the list yet. The answers are held on purpose, so the check does not depend on how fast the computer is.
// Runner: run-first-picture.cjs.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const lines = [];
const done = (ok) => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(String(process.env.SMOKE_OUT), `${lines.join('\n')}\n`);
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});
process.on('unhandledRejection', (e) => {
  lines.push(`unhandled: ${(e && e.stack) || e}`);
  done(false);
});
electron.dialog.showErrorBox = () => {};

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'first-picture');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, ipcMain } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [WAS, MODE, OFF] = String(process.env.SMOKE_LOOK).split('-');
/** The theme the window must be in: the ones that went open as Light and Dark (D-090). */
const UI = WAS === 'termius' ? WAS : 'kermach';
const LIST = process.env.SMOKE_WINDOW === 'projects';
/** The background of the window in these themes (main/ui-themes.ts), as the page computes it. */
const GROUND = {
  'kermach-light': 'rgb(242, 242, 244)',
  'kermach-dark': 'rgb(30, 30, 32)',
  'termius-dark': 'rgb(20, 23, 41)',
};
/** What the window's data is: main tells it last. */
const TOLD = LIST ? 'projects:list' : 'project:info';
/** The boxes the frame must have; the column of the sections is only in the newer looks. */
const BOXES = LIST
  ? { title: true, list: true, secs: UI === 'kermach' || UI === 'termius' }
  : { title: true, center: true, bottom: true, side: !OFF };

const gate = () => {
  let open = () => {};
  const passed = new Promise((r) => (open = () => r(undefined)));
  return { passed, open };
};
/** The first read waits until the window is shown; what tells of the project, until the page is ready. */
const firstRead = gate();
const data = gate();
const DATA = new Set([
  ...['project:info', 'projects:list', 'projects:rail', 'term:list', 'layout:get', 'plugins:list'],
  // The counts in the header of the projects window.
  ...(LIST ? ['plugin:call'] : []),
]);
const held = new Set();
const isPage = (url) => url.includes(LIST ? '/dist/projects.html' : '/dist/project.html');
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, f) =>
  handle(channel, async (e, ...a) => {
    if (isPage(e.sender.getURL())) {
      if (channel === 'settings:first') await firstRead.passed;
      else if (DATA.has(channel)) {
        held.add(channel);
        await data.passed;
      }
    }
    return f(e, ...a);
  });

/** What the page shows now: the boxes of the frame, every "0", and a place of the name that is left empty. */
const LOOK = `(() => {
  const el = document.documentElement;
  const seen = (e) => {
    const s = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    return s.visibility === 'visible' && s.display !== 'none' && r.width > 0 && r.height > 0;
  };
  const of = (id) => {
    const e = [...document.querySelectorAll('#' + id)].find(seen);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { bg: getComputedStyle(e).backgroundColor, box: [r.x, r.y, r.width, r.height].map(Math.round).join(' ') };
  };
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
  // The head of the panel is a tile and a name; the title of the other looks is a name and "— Kermach".
  const nameless = [...document.querySelectorAll('#sideHead, #title .name')].filter((e) => {
    const name = e.querySelector('#sideName, #pName');
    return name && !name.textContent && [...e.querySelectorAll('.tile, .muted, #pColor')].some(seen);
  });
  return {
    ready: el.hasAttribute('data-ready'),
    look: [el.dataset.ui, el.dataset.mode].join('-'),
    body: getComputedStyle(document.body).backgroundColor,
    frame: Object.fromEntries(${JSON.stringify(Object.keys(BOXES))}.map((id) => [id, of(id)])),
    first: !!document.getElementById('first'),
    zeros: [...document.querySelectorAll('body *')].filter((e) => own(e).split(' ').includes('0') && seen(e)).map((e) => e.id || e.className),
    nameless: nameless.map((e) => e.id || e.className),
  };
})()`;

let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || !extra ? '' : ` — ${extra}`}`);
  if (!cond) ok = false;
};
/** One moment of the page: its picture on disk, and what is wrong with it. */
const moment = async (w, name) => {
  const [look, image] = await Promise.all([w.webContents.executeJavaScript(LOOK), w.webContents.capturePage()]);
  fs.writeFileSync(`${process.env.SMOKE_OUT}.${name}.png`, image.toPNG());
  lines.push(`${name}: ${JSON.stringify(look)}`);
  const wrong = Object.entries(BOXES).filter(([id, there]) => !!look.frame[id] !== there);
  check(
    `${name}: the frame is there`,
    !wrong.length,
    wrong.map(([id, b]) => `${id} ${b ? 'missing' : 'extra'}`).join(', '),
  );
  const pixels = new Set(new Uint32Array(Uint8Array.from(image.toBitmap()).buffer));
  check(`${name}: the picture is not one colour`, pixels.size > 1, `${pixels.size}`);
  check(`${name}: in the look of the settings`, look.look === `${UI}-${MODE}`, look.look);
  check(`${name}: on the background of that theme`, look.body === GROUND[`${UI}-${MODE}`], look.body);
  check(`${name}: no false "0"`, !look.zeros.length, look.zeros.join(', '));
  check(`${name}: no empty name`, !look.nameless.length, look.nameless.join(', '));
  // The colour of the places that have no text: the edges and the middle of the window.
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  const at = (x, y) => {
    const i = (Math.round(y * (height - 1)) * width + Math.round(x * (width - 1))) * 4;
    return [bitmap[i + 2], bitmap[i + 1], bitmap[i]].join(',');
  };
  const places = {
    title: [0.6, 0.003],
    left: [0.003, 0.5],
    middle: [0.6, 0.6],
    bottom: [0.6, 0.997],
    right: [0.997, 0.5],
  };
  const colours = Object.entries(places).map(([place, [x, y]]) => `${place} ${at(x, y)}`);
  return { ...look, colours };
};

app.on('browser-window-created', (_e, w) => {
  w.once('ready-to-show', async () => {
    if (!isPage(w.webContents.getURL())) return;
    const shown = await moment(w, 'shown');
    check('shown: the first read is still held', !shown.ready);
    firstRead.open();
    for (let i = 0; i < 200; i++) {
      if (await w.webContents.executeJavaScript(`document.documentElement.hasAttribute('data-ready')`)) break;
      await sleep(50);
    }
    // What the page draws right after it is ready.
    await sleep(300);
    const ready = await moment(w, 'ready');
    check(`ready: ${TOLD} is not answered yet`, ready.ready && held.has(TOLD), [...held].join(', '));
    check('ready: the frame of the first picture is gone', !ready.first);
    check('ready: the frame did not move', JSON.stringify(ready.frame) === JSON.stringify(shown.frame));
    const other = ready.colours.filter((c, i) => c !== shown.colours[i]);
    check('ready: the colours are those of the first picture', !other.length, `${other} (were ${shown.colours})`);
    data.open();
    await sleep(1500);
    const name = await w.webContents.executeJavaScript(
      `(document.querySelector('${LIST ? '#list .row .n' : '#sideName'}') || {}).textContent || ''`,
    );
    check('the name comes with the data', name === 'project', name);
    done(ok);
  });
});
setTimeout(() => {
  lines.push(`the ${LIST ? 'projects' : 'project'} window was not done in 40 s`);
  done(false);
}, 40000);
if (!LIST) process.argv.push('--project', String(process.env.SMOKE_PROJECT));
require(require('../app-entry.cjs').appEntry(ROOT).entry);
