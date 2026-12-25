// A person's own plugin in the project window (docs/renderer-inventory.md H1, H2), in a live window: its lines in the three
// places, what its code can reach, and the plugin that is off. The same steps on both pages: the legacy page writes what it
// shows to SMOKE_LEGACY (SMOKE_PHASE=own-old), the new one is held against it (own-new). No window is ever shown.
// Both pages are held to the record of the legacy one too (legacy-record.cjs, own.json, S10): own-old and SMOKE_LEGACY go with the
// legacy pages, the record stays.
// Usage: electron test/smoke/user-plugin.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_PHASE,
// SMOKE_LEGACY; by hand SMOKE_SHOTS, a folder for a picture of each look)
// - The plugins are those of test/fixtures/user-plugins, in the `plugins\` folder of this data dir.
// - "The code is not loaded" is what the scheme of the app is asked for: the address of the code is not among it.
// - "The network is closed" is what a server of this process on 127.0.0.1 is asked for: nothing.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { RECORDING, recordOf } = require('./legacy-record.cjs');
const OUT = String(process.env.SMOKE_OUT);
const DATA = String(process.env.SMOKE_DATA);
const LEGACY = String(process.env.SMOKE_LEGACY);
const SHOTS = process.env.SMOKE_SHOTS;
const NEW = process.env.SMOKE_PHASE === 'own-new';
const lines = [];
let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
};
const done = () => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {
    // There is nowhere to write to.
  }
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  ok = false;
  done();
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: DATA }, 'user-plugin');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { app, BrowserWindow, protocol } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
/** Every address the app's scheme was asked for. */
const asked = [];
const handle = protocol.handle.bind(protocol);
protocol.handle = (scheme, fn) =>
  handle(scheme, async (req) => {
    asked.push(req.url);
    // The code of a plugin is given out when it has the port of the server in it.
    if (req.url.includes('/own/')) await serving;
    return fn(req);
  });
const codeOf = (id) => asked.filter((url) => url === `kermach-app://app/own/${id}/window.js`).length;

const IDS = ['own-broken', 'own-late', 'own-probe', 'own-silent'];
const OUTSIDE = path.join(DATA, 'outside.mjs');
fs.writeFileSync(OUTSIDE, 'export default 1;\n');
const codeFile = (id) => path.join(DATA, 'plugins', id, 'window.js');
// The plugins in the data folder, and settings.json that turns on all but own-late; own-probe has its main part too.
for (const id of IDS)
  fs.cpSync(path.join(ROOT, 'test', 'fixtures', 'user-plugins', id), path.dirname(codeFile(id)), { recursive: true });
fs.writeFileSync(
  path.join(DATA, 'settings.json'),
  JSON.stringify({
    lang: 'ru',
    ui: 'studio',
    // The colours are recorded: they must not follow the system's own setting.
    appearance: 'dark',
    plugins: Object.fromEntries(IDS.map((id) => [id, id !== 'own-late'])),
    pluginMain: { 'own-probe': true },
  }),
);
/** What asked the server of this process for anything: nobody may. */
const visits = [];
const server = require('http').createServer((q, res) => {
  visits.push(q.url);
  res.setHeader('content-type', 'text/javascript');
  res.setHeader('access-control-allow-origin', '*');
  res.end('export default 1;');
});
const serving = new Promise((resolve) =>
  server.listen(0, '127.0.0.1', () => {
    const text = fs.readFileSync(codeFile('own-probe'), 'utf8').replace('__PORT__', String(server.address().port));
    fs.writeFileSync(codeFile('own-probe'), text.replace('__FILE__', pathToFileURL(OUTSIDE).href));
    resolve(undefined);
  }),
);

const PAGE = `kermach-app://app/renderer/${NEW ? 'dist/project.html' : 'index.html'}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Asks until the answer is true, 20 s at most; the last answer. */
const until = async (ask) => {
  let last;
  for (let i = 0; i < 200; i++) {
    last = await Promise.resolve()
      .then(ask)
      .catch(() => undefined);
    if (last) return last;
    await sleep(100);
  }
  return last;
};
/** The journal lines of a plugin, without the time and what differs from run to run. */
const journalOf = (id) =>
  fs
    .readFileSync(path.join(DATA, 'logs', 'main.log'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes(`плагин ${id}: `))
    .map((l) =>
      l
        .slice(l.indexOf('плагин '))
        .replaceAll(DATA, '<data>')
        .replace(/127\.0\.0\.1:\d+/, '127.0.0.1'),
    );

/** What a person sees of the lines of the test's plugins, and what the page keeps of each. */
const SEEN = `(() => {
  const one = (el) => {
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      html: el.outerHTML,
      shown: box.width > 0 && box.height > 0,
      height: box.height,
      style: [cs.display, cs.padding, cs.margin, cs.borderTopWidth, cs.color, cs.fontSize, cs.fontWeight, cs.cursor, cs.whiteSpace, cs.backgroundColor, cs.textAlign].join(' | '),
    };
  };
  const place = (id) => {
    const el = document.getElementById(id);
    const box = el.getBoundingClientRect();
    return {
      hidden: el.hidden,
      size: id === 'right' ? [box.width, box.height > 0] : [box.width > 0, box.height],
      lines: [...el.children].filter((c) => String(c.dataset.plugin).startsWith('own-')).map(one),
    };
  };
  const strip = document.getElementById('rtabs');
  // divergence: D-066. The new page draws "more", the legacy one writes its character: the drawing is told as the character.
  const wordOf = (el) => (el.querySelector(':scope > svg[data-sign="more"]') ? '⋯' : el.innerText);
  return {
    bottom: place('bottom'),
    right: place('right'),
    sideFoot: place('sideFoot'),
    strip: strip.offsetWidth ? [...strip.children].map(wordOf).filter(Boolean) : [],
    foreign: document.querySelectorAll('#own-html, [data-key="by-hand"], [data-key="elsewhere"]').length,
    title: document.title === '1',
  };
})()`;

/** Holds what the page showed and what the journal says to the record of the legacy page; the legacy page writes it when asked. */
const holdRecord = (seen, journal) => {
  const record = recordOf('own');
  const writes = RECORDING && !NEW;
  const project = String(process.env.SMOKE_PROJECT);
  /** @type {Record<string, { draw?: unknown[], facts: unknown }>} */
  const now = {};
  // The height of a line and the sizes of the places are those of the fonts and the scale: only whether there are any.
  for (const [name, state] of Object.entries(seen))
    now[name] = {
      draw: ['bottom', 'right', 'sideFoot'].map((id) => {
        const { hidden, size, lines: own } = state[id];
        const line = (l) => ({ s: `${l.html}${l.shown ? '' : ' not shown'}`, c: l.style, kids: [] });
        return {
          s: [id, hidden && 'hidden', !size.every(Boolean) && 'no size'].filter(Boolean).join(' '),
          c: '',
          kids: own.map(line),
        };
      }),
      facts: { strip: state.strip, foreign: state.foreign, title: state.title },
    };
  for (const [id, list] of Object.entries(journal))
    now[`the journal of ${id}`] = {
      facts: [fs.realpathSync.native(project), project].reduce(
        (all, dir) => all.map((l) => l.replaceAll(dir, '<project>')),
        list,
      ),
    };
  if (writes) {
    for (const [name, it] of Object.entries(now)) record.make(name, it);
    record.save();
  }
  for (const [name, it] of Object.entries(now)) {
    const bad = record.differs(name, it);
    check(`${name}: as recorded of the legacy page`, !bad, bad);
  }
  const wanted = Object.keys(record.states());
  check(
    `every state of the record is held (${wanted.length}${writes ? ', written now' : ''})`,
    Object.keys(now).join() === wanted.join(),
  );
};

const run = async () => {
  const w = await until(() =>
    BrowserWindow.getAllWindows().find(
      (one) => !one.isDestroyed() && one.webContents.getURL().split(/[?#]/)[0] === PAGE && !one.webContents.isLoading(),
    ),
  );
  check('the project window is open', !!w);
  if (!w) return;
  const js = (code) => w.webContents.executeJavaScript(code);
  const journal = (id, text) => until(() => journalOf(id).some((l) => l.includes(text)));
  const set = (patch) => js(`window.kermach.settings.set(${JSON.stringify(patch)}).then(() => true)`);
  /** @type {Record<string, unknown>} */
  const seen = {};
  const look = async (name) => {
    // Until two reads a moment apart are the same.
    let before = '';
    await until(async () => {
      const now = JSON.stringify(await js(SEEN));
      if (now === before) return true;
      before = now;
      await sleep(300);
      return false;
    });
    seen[name] = JSON.parse(before);
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await w.webContents.capturePage(undefined, { stayHidden: true });
    await sleep(200);
    const image = await w.webContents.capturePage(undefined, { stayHidden: true });
    fs.writeFileSync(path.join(SHOTS, `${name.replace(/\W+/g, '-')}-${NEW ? 'new' : 'old'}.png`), image.toPNG());
  };

  const on = !!(await journal('own-probe', 'включён'));
  check('own-probe: loaded and on', on, on ? '' : journalOf('own-probe').join(' / '));
  // The steps below would only wait for what never comes.
  if (!on) return;
  check('own-probe: said what it reached', !!(await journal('own-probe', 'reach ')));
  await until(async () => (await js("document.getElementById('bottom').textContent")).includes('event 43'));
  check('own-broken: is not on', !!(await journal('own-broken', 'не включён')));
  check('own-silent: is not started', !!(await journal('own-silent', 'kermachPlugin')));
  await look('studio');

  // What the code of the plugin reached.
  const said = journalOf('own-probe').find((l) => l.includes('reach ')) || '{}';
  const { host = [], reach = {} } = JSON.parse(said.slice(said.indexOf('{')));
  check(
    'the plugin has the host of a user plugin and no more',
    host.join() === 'project,log,terminals,onTerminals,call,on,show',
    host.join(),
  );
  const open = Object.entries(reach).filter(
    ([, v]) => v !== 'undefined' && v !== 'refused' && !String(v).startsWith('refused: '),
  );
  check(
    'the network, the page, the bridge, eval and import() are out of its reach',
    Object.keys(reach).length === 22 && !open.length,
    JSON.stringify(open.length ? open : Object.keys(reach).length),
  );
  check('nobody asked the server for a module', !visits.length, visits.join());
  const all = JSON.stringify(seen['studio']);
  check(
    'a text with tags is a text: no element of it is on the page, and nothing of it ran',
    seen['studio'].foreign === 0 && !seen['studio'].title && all.includes('&lt;b id='),
  );

  // The plugin that is off: its code is not even asked for.
  check('own-late is off: its code was not asked for', codeOf('own-late') === 0 && codeOf('own-probe') === 1);
  await set({ plugins: { 'own-late': true } });
  check('own-late: on', !!(await journal('own-late', 'answer ')));
  check(
    'own-late: its main part has no leave of the person, and does not run',
    !journalOf('own-late').some((l) => l.includes('main part ran')),
  );
  await look('late on');
  check(
    'own-late has 20 lines, not 25',
    seen['late on'].right.lines.filter((l) => l.html.includes('own-late')).length === 20,
  );

  // A press on the button of each place. The left one is pressed by the page: some looks hide the place.
  for (const place of ['bottom', 'right', 'side'])
    await js(`document.querySelector('[data-key="button-${place}"]').click()`);
  await until(async () => (await js('document.body.textContent')).includes('pressed side 3'));
  await look('pressed');
  await set({ ui: 'kermach' });
  await until(() => js("document.documentElement.dataset.ui === 'kermach'"));
  await look('kermach');
  await set({ ui: 'termius' });
  await until(() => js("document.documentElement.dataset.ui === 'termius'"));
  await look('termius');

  await set({ plugins: { 'own-late': false, 'own-probe': false } });
  await journal('own-late', 'выключен');
  await journal('own-probe', 'stopped');
  await look('off');
  check('no line is left of the plugins that are off', !JSON.stringify(seen['off']).includes('data-plugin'));
  await set({ plugins: { 'own-late': true } });
  await until(() => journalOf('own-late').filter((l) => l.includes('answer ')).length === 2);
  await look('late again');
  check('own-late is on again, its code asked for once', codeOf('own-late') === 1, String(codeOf('own-late')));
  check('no error dialogs', !errors.length, errors.join(' | ').slice(0, 300));
  server.close();

  const got = { seen, journal: Object.fromEntries(IDS.map((id) => [id, journalOf(id)])) };
  holdRecord(got.seen, got.journal);
  if (!NEW) {
    fs.writeFileSync(LEGACY, JSON.stringify(got));
    for (const [id, list] of Object.entries(got.journal)) lines.push(`info ${id}: ${list.join(' / ').slice(0, 900)}`);
    return;
  }
  const was = JSON.parse(fs.readFileSync(LEGACY, 'utf8'));
  for (const id of IDS)
    check(
      `the journal of ${id} is that of the legacy page`,
      JSON.stringify(got.journal[id]) === JSON.stringify(was.journal[id]),
      got.journal[id].join() === was.journal[id].join()
        ? `${got.journal[id].length} lines`
        : `${JSON.stringify(got.journal[id])}, not ${JSON.stringify(was.journal[id])}`.slice(0, 1500),
    );
  for (const [name, state] of Object.entries(was.seen))
    for (const part of Object.keys(state)) {
      const [a, b] = [JSON.stringify(got.seen[name]?.[part]), JSON.stringify(state[part])];
      const at = a.split('').findIndex((c, i) => c !== b[i]);
      check(
        `${name}: ${part} as on the legacy page`,
        a === b,
        a === b ? '' : `${a.slice(Math.max(0, at - 200), at + 200)}, not ${b.slice(Math.max(0, at - 200), at + 200)}`,
      );
    }
};

void app
  .whenReady()
  .then(run)
  .catch((e) => {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  })
  .then(() => {
    check(
      'no window is visible',
      BrowserWindow.getAllWindows().every((x) => !x.isVisible()),
    );
    done();
  });
process.argv.push(
  `--pages=projects:next,project:${NEW ? 'next' : 'legacy'}`,
  '--project',
  String(process.env.SMOKE_PROJECT),
);
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
