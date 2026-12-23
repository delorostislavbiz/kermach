// The new pages in the app (Migration 05 S4, docs/renderer-design.md §4, §8): started with `--pages=next`, both windows
// load their page of renderer/dist/ from the scheme. Runs the tree's main (dist/main/main.js) inside Electron with its
// own data dir and daemon pipe; no window is ever shown.
// Usage: electron test/smoke/pages-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_PHASE, SMOKE_SLOW)
// SMOKE_PHASE (docs/answers-05-s4.md §2, D-036): `next` (the default, the checks above), `mixed` (a clean data folder
// with --pages=projects:next,project:legacy: the four keys written on the legacy project page, the new projects page
// opened, and nothing imported; then kermach.rightWidth changed on the legacy page), `after` (the same data folder
// with --pages=next: the project page imports the changed value).
// The carry-over of t1409 (main/legacy-storage.ts) gives up after 3 s, then leaves no mark kermach.legacy and tries again
// at the next start. Without the mark no page imports. SMOKE_SLOW=1 makes that start here: its hidden page never loads.
// SMOKE_SLOW=page: only the first hidden page never loads. The project page then has no mark, and the projects page,
// opened later in the same start, carries the store over and writes legacy-storage.done (run 49921212204).
// SMOKE_CUT=1: the program is ended as by the task manager, so what is only in its memory is lost. Such an end has no
// exit code of its own: the line `cut <code>` of the result has it.
// A phase that failed in such a start exits with 3, not 1: run-pages.cjs starts it once more, as a person would.
// Checked for each window: the address, the production CSP of its <meta>, no CSP violation in its console, the legacy
// CSS (../theme.css) applied, the root mounted and `data-ready` set, and a call of the bridge answered (the sender check
// of D-033). And for the run: main.log has no «схема: не отдан» and no refusal of a new page.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const OUT = process.env.SMOKE_OUT;
const lines = [];
const logText = () => {
  try {
    return fs.readFileSync(path.join(String(process.env.KERMACH_DATA), 'logs', 'main.log'), 'utf8');
  } catch {
    return '';
  }
};
/** main.log as the starts before this one on the same data folder left it. */
let logBefore = '';
/** What this start wrote about the carry-over: a snapshot not taken explains a missing import. */
const carryOver = () =>
  logText()
    .slice(logBefore.length)
    .split(/\r?\n/)
    .filter((l) => /перенос localStorage/.test(l));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The files of Chromium's localStorage (LevelDB) of this data folder hold these bytes. */
const inStore = (bytes) => {
  const dir = path.join(String(process.env.KERMACH_DATA), 'chromium', 'Local Storage', 'leveldb');
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => /\.(log|ldb)$/.test(f))
      .some((f) => fs.readFileSync(path.join(dir, f)).includes(bytes));
  } catch {
    return false;
  }
};
/**
 * For a red "after" (#280): what the files of the store hold, as the start found them. Names, sizes and ages in
 * seconds; whether the changed width and the mark of the carry-over are in the files.
 */
const storeNote = () => {
  const dir = path.join(String(process.env.KERMACH_DATA), 'chromium', 'Local Storage', 'leveldb');
  try {
    const now = Date.now();
    const files = fs
      .readdirSync(dir)
      .map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return `${f}:${st.size}b:${Math.round((now - st.mtimeMs) / 100) / 10}s`;
      })
      .join(' ');
    return `${files} | width in files: ${inStore('\u0001433')}, mark in files: ${inStore('kermach.legacy')}`;
  } catch (e) {
    return `no store folder: ${e.message}`;
  }
};
/** The last lines of the LOG file of the store (Chromium writes there what it did when it opened the database). */
const storeLog = () => {
  const dir = path.join(String(process.env.KERMACH_DATA), 'chromium', 'Local Storage', 'leveldb');
  try {
    return fs.readFileSync(path.join(dir, 'LOG'), 'utf8').split(/\r?\n/).filter(Boolean).slice(-12).join(' // ');
  } catch (e) {
    return `no LOG: ${e.message}`;
  }
};
/**
 * #280: the write batches of the store's LevelDB log (*.log), oldest first: the sequence number, then each put or delete
 * by its key (the origin and the key, as Chromium writes them). Records torn at the end of the file are left out.
 */
const logBatches = () => {
  const dir = path.join(String(process.env.KERMACH_DATA), 'chromium', 'Local Storage', 'leveldb');
  const text = (b) => [...b].map((c) => (c < 32 ? `\\x${c.toString(16)}` : String.fromCharCode(c))).join('');
  const varint = (b, i) => {
    let r = 0;
    for (let s = 0; ; s += 7) {
      const c = b[i++];
      r |= (c & 0x7f) << s;
      if (!(c & 0x80)) return [r, i];
    }
  };
  const batch = (b) => {
    const parts = [];
    let i = 12;
    for (let n = 0; n < b.readUInt32LE(8) && i < b.length; n++) {
      const tag = b[i++];
      let len;
      [len, i] = varint(b, i);
      const key = text(b.subarray(i, i + len));
      i += len;
      if (tag === 1) {
        [len, i] = varint(b, i);
        i += len;
      }
      parts.push(`${tag === 1 ? 'put' : 'del'} ${key}`);
    }
    return `seq ${Number(b.readBigUInt64LE(0))}: ${parts.join(', ')}`;
  };
  const out = [];
  try {
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.log'))) {
      const buf = fs.readFileSync(path.join(dir, f));
      let pos = 0;
      let held = Buffer.alloc(0);
      while (pos + 7 <= buf.length) {
        const left = 32768 - (pos % 32768);
        const len = left < 7 ? 0 : buf.readUInt16LE(pos + 4);
        const type = left < 7 ? 0 : buf[pos + 6];
        if (left < 7 || (type === 0 && len === 0)) {
          pos += left;
          continue;
        }
        const data = buf.subarray(pos + 7, pos + 7 + len);
        pos += 7 + len;
        if (type === 1) out.push(`${f} ${batch(data)}`);
        else if (type === 2) held = Buffer.from(data);
        else if (type === 3) held = Buffer.concat([held, data]);
        else if (type === 4) out.push(`${f} ${batch(Buffer.concat([held, data]))}`);
      }
    }
  } catch (e) {
    out.push(`unreadable: ${e.message}`);
  }
  return out;
};
const STORE_WAIT = 15000;
/**
 * What a page puts in localStorage is in memory first. Chromium writes it seconds later or when the program ends, and a
 * slow machine may end the storage process before that: the next start then finds no mark kermach.legacy, while
 * legacy-storage.done says that the carry-over is over (run 49921212204). So a start waits until it is in the files.
 */
const stored = async (bytes, what) => {
  const from = Date.now();
  while (!inStore(bytes) && Date.now() - from < STORE_WAIT) {
    for (const w of wins()) w.webContents.session.flushStorageData();
    await sleep(200);
  }
  lines.push(`info ${what} in the files of the store: ${inStore(bytes)}, after ${Date.now() - from} ms`);
};
const done = async (ok) => {
  if (carryOver().some((l) => /метка записана/.test(l))) await stored('kermach.legacy', 'the mark of the carry-over');
  if (!ok) lines.push(...carryOver().map((l) => `info main.log: ${l}`));
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  const code = ok ? 0 : carryOver().some((l) => /не снят/.test(l)) ? 3 : 1;
  if (process.env.SMOKE_CUT === '1') {
    fs.appendFileSync(String(OUT), `cut ${code}\n`);
    process.kill(process.pid, 'SIGKILL');
  }
  electron.app.exit(code);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
logBefore = logText();
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'pages-next');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { CSP } = require('../../build/renderer-check.cjs');
const { EMPTY } = require('./after-start.cjs');
const { app, BrowserWindow, session } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const SLOW = process.env.SMOKE_SLOW;
if (SLOW) {
  const loadFile = BrowserWindow.prototype.loadFile;
  let asked = 0;
  BrowserWindow.prototype.loadFile = function (file, ...rest) {
    const never = String(file).endsWith('legacy-storage.html') && (++asked === 1 || SLOW === '1');
    return never ? new Promise(() => {}) : loadFile.call(this, file, ...rest);
  };
}
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
/** The console lines of every page, by its address: a CSP violation is reported there. */
const consoleOf = new Map();
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (ev) => {
    const url = wc.getURL();
    consoleOf.set(url, [...(consoleOf.get(url) || []), String(ev.message)]);
  });
});
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const PAGE = {
  project: 'kermach-app://app/renderer/dist/project.html',
  projects: 'kermach-app://app/renderer/dist/projects.html',
};
/** The window whose page is `url`, loaded. */
const loadedAt = (url) =>
  wins().find((w) => w.webContents.getURL().split(/[?#]/)[0] === url && !w.webContents.isLoading());

/** What a page says about itself. */
const PAGE_STATE = `(async () => {
  const cs = getComputedStyle(document.documentElement);
  const answer = await window.kermach.projects.list().catch((e) => ({ error: 'rejected: ' + e }));
  return {
    ready: document.documentElement.hasAttribute('data-ready'),
    visible: getComputedStyle(document.body).visibility,
    root: document.querySelectorAll('[data-testid$=".root"]').length,
    csp: [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((m) => m.content),
    theme: [...document.styleSheets].some((s) => /\\/renderer\\/theme\\.css$/.test(s.href || '')),
    bg: cs.getPropertyValue('--bg').trim(),
    answered: !(answer && typeof answer === 'object' && 'error' in answer),
    error: answer && answer.error,
  };
})()`;

/**
 * The first read (settings:first, D-036) against the sync reads of the legacy page: each part the same value, but the
 * dictionary under Russian: ru.json for the new page, null for the legacy one (D-037). The test
 * calls the sync members itself, from the test; the new pages never do (docs/renderer-design.md §1.7).
 */
const FIRST_STATE = `(async () => {
  const k = window.kermach;
  const all = await k.settings.first();
  const two = await k.settings.first({ parts: ['schemes', 'version'] });
  const sync = {
    look: k.settings.look(),
    dict: k.settings.dict(),
    schemes: k.settings.schemes(),
    version: k.settings.version(),
    tabIcons: k.tabIcons.list(),
  };
  const prefs = await k.prefs.get();
  return { all, two, sync, prefs };
})()`;

const RU = {
  lang: 'ru',
  dict: JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', 'ru.json'), 'utf8')),
};

const nextRun = async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  try {
    let project = null;
    for (let i = 0; i < 60 && !project; i++) {
      await sleep(500);
      project = loadedAt(PAGE.project) || null;
    }
    const urls = () =>
      wins()
        .map((w) => w.webContents.getURL())
        .join(', ');
    check('the project window loads dist/project.html from the scheme', !!project, urls());
    if (!project) return done(false);
    // The Projects window, opened from the project page as its header button does.
    await project.webContents.executeJavaScript('window.kermach.projects.window()').catch(() => {});
    let projects = null;
    for (let i = 0; i < 40 && !projects; i++) {
      await sleep(500);
      projects = loadedAt(PAGE.projects) || null;
    }
    check('the projects window loads dist/projects.html from the scheme', !!projects, urls());
    for (const [name, w] of [
      ['project.html', project],
      ['projects.html', projects],
    ]) {
      if (!w) continue;
      let s = null;
      for (let i = 0; i < 20 && !(s && s.ready); i++) {
        s = await w.webContents.executeJavaScript(PAGE_STATE).catch((e) => ({ failed: String(e) }));
        if (!s.ready) await sleep(250);
      }
      check(
        `${name}: mounted, data-ready set, the body visible`,
        s.ready && s.root === 1 && s.visible === 'visible',
        JSON.stringify(s),
      );
      check(
        `${name}: its production CSP, once`,
        JSON.stringify(s.csp) === JSON.stringify([CSP[name]]),
        JSON.stringify(s.csp),
      );
      check(`${name}: ../theme.css applied`, s.theme && s.bg !== '', `--bg ${s.bg}`);
      check(`${name}: the bridge answers (the sender check, D-033)`, s.answered, String(s.error || ''));
      let f = {};
      for (const lang of ['uk', '']) {
        f = await w.webContents
          .executeJavaScript(`window.kermach.settings.set({ lang: '${lang}' }).then(() => ${FIRST_STATE})`)
          .catch((e) => ({ failed: String(e) }));
        const want = f.sync ? { ...f.sync, ...(lang ? {} : { dict: RU }) } : {};
        const differ = f.all
          ? Object.keys(want).filter((p) => JSON.stringify(f.all[p] ?? null) !== JSON.stringify(want[p] ?? null))
          : ['no answer'];
        check(
          lang
            ? `${name}: each part of settings:first equals its sync read, in Ukrainian`
            : `${name}: in Russian too, but the dictionary is ru.json and settings:dict is null`,
          differ.length === 0 && !!f.sync && (lang ? f.sync.dict?.lang === lang : f.sync.dict === null),
          `differ: ${differ.join(',')}`,
        );
      }
      const keys = f.all ? Object.keys(f.all).sort().join(',') : '';
      check(
        `${name}: settings:first without parts answers all seven parts`,
        keys === 'dict,look,pages,prefs,schemes,tabIcons,version',
        f.failed || keys,
      );
      check(
        `${name}: settings:first with parts answers only those`,
        f.two && Object.keys(f.two).sort().join(',') === 'schemes,version',
        JSON.stringify(f.two && Object.keys(f.two)),
      );
      check(
        `${name}: settings:first gives the pages and the preferences main has`,
        f.all &&
          JSON.stringify(f.all.pages) === JSON.stringify({ projects: 'next', project: 'next' }) &&
          JSON.stringify(f.all.prefs) === JSON.stringify(f.prefs),
        JSON.stringify({ pages: f.all && f.all.pages, prefs: f.all && f.all.prefs }),
      );
      const csp = (consoleOf.get(w.webContents.getURL()) || []).filter((l) => /Content Security Policy|CSP/i.test(l));
      check(`${name}: no CSP violation in its console`, csp.length === 0, csp.join(' | ').slice(0, 300));
    }
    // A foreign page with the program's preload (a data: address): the four channels of 05 refuse it, write nothing,
    // and tell no window (D-036). The project page counts the prefs:changed it hears.
    await project.webContents.executeJavaScript(
      'window.__prefsSeen = 0; window.kermach.prefs.onChanged(() => { window.__prefsSeen++; }); 0',
    );
    const before = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'), 'utf8');
    const foreign = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(ROOT, 'dist', 'main', 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        partition: 'pages-next-foreign',
      },
    });
    await foreign.loadURL('data:text/html,<p>foreign</p>');
    const refused = await foreign.webContents
      .executeJavaScript(
        `Promise.all([
          window.kermach.settings.first(),
          window.kermach.prefs.get(),
          window.kermach.prefs.set({ rightWidth: 999 }),
          window.kermach.prefs.import({ rightWidth: '999' }),
        ])`,
      )
      .catch((e) => [{ failed: String(e) }]);
    // The foreign window stays open and listens: a window not on a new page gets no prefs:changed (D-036), not even
    // after the project page's own write below.
    await foreign.webContents.executeJavaScript(
      'window.__prefsSeen = 0; window.kermach.prefs.onChanged(() => { window.__prefsSeen++; }); 0',
    );
    await sleep(300);
    const after = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'), 'utf8');
    const seen = await project.webContents.executeJavaScript('window.__prefsSeen');
    const REFUSAL = JSON.stringify({ error: 'вызов не из окна программы' });
    check(
      'a foreign page: settings:first and prefs:* answer the refusal, window-prefs.json unchanged, no prefs:changed',
      refused.length === 4 && refused.every((r) => JSON.stringify(r) === REFUSAL) && before === after && seen === 0,
      JSON.stringify({ refused, same: before === after, seen }).slice(0, 300),
    );
    // And the project page itself may write: the file changes and the event comes back to it too.
    const wrote = await project.webContents.executeJavaScript('window.kermach.prefs.set({ rightWidth: 420 })');
    await sleep(300);
    const disk = JSON.parse(fs.readFileSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'), 'utf8'));
    const seen2 = await project.webContents.executeJavaScript('window.__prefsSeen');
    check(
      'the project page: prefs:set writes window-prefs.json and prefs:changed comes back',
      wrote.rightWidth === 420 && disk.rightWidth === 420 && disk.v === 1 && seen2 === 1,
      JSON.stringify({ wrote, disk, seen2 }).slice(0, 300),
    );
    // A patch that changes nothing (the owners, report item 2 (a)): the current values, no write, no prefs:changed. The
    // file is taken away first, so a write would bring it back.
    fs.rmSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'));
    const noop = await project.webContents.executeJavaScript(
      'Promise.all([window.kermach.prefs.set({}), window.kermach.prefs.set({ rightWidth: 420 }), window.kermach.prefs.set({ rightWidth: "x" })])',
    );
    await sleep(300);
    const seen3 = await project.webContents.executeJavaScript('window.__prefsSeen');
    const rewritten = fs.existsSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'));
    check(
      'the project page: a prefs:set that changes nothing answers the current values, writes nothing, sends no prefs:changed',
      noop.every((p) => p && p.rightWidth === 420) && !rewritten && seen3 === 1,
      JSON.stringify({ noop, rewritten, seen3 }).slice(0, 300),
    );
    const seenForeign = await foreign.webContents.executeJavaScript('window.__prefsSeen');
    foreign.destroy();
    check(
      'a window not on a new page: no prefs:changed after the project page wrote',
      seenForeign === 0,
      JSON.stringify({ seenForeign }),
    );
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    await sleep(500);
    const log = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'logs', 'main.log'), 'utf8');
    const bad = log.split(/\r?\n/).filter((l) => /схема: не отдан|отклонён.*renderer\/dist/.test(l));
    check('main.log: no «схема: не отдан», no refusal of a new page', bad.length === 0, bad.join(' | ').slice(0, 300));
    // Two new pages on a clean data folder: one import, by the project page (docs/renderer-design.md §3.3, D-036). Here
    // the project window opens first, so this count cannot tell the pages apart; the phase `mixed` below does (a new
    // projects page with a legacy project page imports nothing), and test/unit/renderer-entries.test.mts.
    const imported = log.split(/\r?\n/).filter((l) => /настройки окна: перенесены из localStorage/.test(l));
    check('main.log: the preferences imported once, by the project page', imported.length === 1, imported.join(' | '));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
};

const IMPORTED = /настройки окна: перенесены из localStorage/;
const LEGACY_PROJECT = 'kermach-app://app/renderer/index.html';
const prefsFile = () => path.join(process.env.KERMACH_DATA, 'window-prefs.json');
const readPrefs = () => {
  try {
    return JSON.parse(fs.readFileSync(prefsFile(), 'utf8'));
  } catch {
    return null;
  }
};
const mainLog = () => {
  try {
    return fs.readFileSync(path.join(process.env.KERMACH_DATA, 'logs', 'main.log'), 'utf8').split(/\r?\n/);
  } catch {
    return [];
  }
};
/** Waits for the window at `url` and for `cond` (a script) to be true on its page. */
const waitPage = async (url, cond, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    const w = loadedAt(url);
    if (w && (await w.webContents.executeJavaScript(cond).catch(() => false))) return w;
    await sleep(500);
  }
  return null;
};

/** The first launch of the mixed case: the projects window on its new page, the project window on its legacy page. */
const mixedRun = async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  try {
    // The legacy project page: its preload sets the carry-over mark (kermach.legacy) before the page runs, so the
    // import is due from here on (adapter/prefs-import.ts); without the mark no code would import and the check
    // below would be green for nothing.
    const project = await waitPage(
      LEGACY_PROJECT,
      "!!window.kermach && localStorage.getItem('kermach.legacy') !== null",
    );
    check('mixed: the project window loads the legacy page, with the carry-over mark', !!project);
    if (!project) return done(false);
    const SIDE = `kermach.sideOff:${String(process.env.SMOKE_PROJECT)}`;
    await project.webContents.executeJavaScript(
      `localStorage.setItem('kermach.rightWidth', '410');
       localStorage.setItem(${JSON.stringify(SIDE)}, '1');
       localStorage.setItem('kermach.rail', JSON.stringify({ show: 'pinned', height: 'half', px: 0, order: 'wait', back: 'half' }));
       localStorage.setItem('kermach.grpOff', JSON.stringify({ g: true }));
       0`,
    );
    await project.webContents.executeJavaScript('window.kermach.projects.window()').catch(() => {});
    const projects = await waitPage(PAGE.projects, "document.documentElement.hasAttribute('data-ready')");
    check('mixed: the projects window loads its new page and sets data-ready', !!projects);
    await sleep(1500);
    const imported = mainLog().filter((l) => IMPORTED.test(l));
    const file = readPrefs();
    check(
      'mixed: the new projects page imports nothing (no import line, no mark in window-prefs.json)',
      imported.length === 0 && !(file && file.imported),
      JSON.stringify({ imported, file }).slice(0, 300),
    );
    // A change on the legacy project page between the two flips: the project page must import this value later.
    await project.webContents.executeJavaScript("localStorage.setItem('kermach.rightWidth', '433'); 0");
    // As it stands in the files: a byte for the kind of the text, then the text.
    await stored('\u0001433', 'the changed width');
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
};

/** The second launch of the mixed case, on the same data folder: both windows on their new pages. */
const afterRun = async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  try {
    const atStart = storeNote();
    const project = await waitPage(PAGE.project, "document.documentElement.hasAttribute('data-ready')");
    check('after: the project window loads its new page and sets data-ready', !!project);
    if (!project) return done(false);
    // What the first launch left in the scheme's store reached the disk (else the check below says nothing).
    const width = await project.webContents.executeJavaScript("localStorage.getItem('kermach.rightWidth')");
    if (width !== '433' || process.env.SMOKE_DIAG === '1') {
      const seen = await project.webContents
        .executeJavaScript(
          'JSON.stringify({ origin: location.origin, length: localStorage.length, keys: Object.keys(localStorage) })',
        )
        .catch((e) => String(e));
      lines.push(
        `info after: the page read ${JSON.stringify(width)} under the key kermach.rightWidth; the page: ${seen}`,
      );
      lines.push(
        `info after: processes: main ${process.pid}, the page's renderer ${project.webContents.getOSProcessId()}`,
      );
      lines.push(`info after: the store at the start of this launch: ${atStart}`);
      lines.push(`info after: the store when the value was read: ${storeNote()}`);
      lines.push(`info after: the LOG of the store: ${storeLog()}`);
      // The hidden window of the carry-over (main/legacy-storage.ts) opens only while legacy-storage.done is missing.
      const marked = fs.existsSync(path.join(String(process.env.KERMACH_DATA), 'legacy-storage.done'));
      lines.push(
        `info after: legacy-storage.done exists: ${marked}; carry-over lines of this launch: ${carryOver().length}`,
      );
      // #280: is the page's store the one on disk? Its session's folder, a second reader of the same origin in another
      // renderer, and what reaches the files once the page's own write (kermach.moved) is flushed.
      const ses = project.webContents.session;
      lines.push(
        `info after: the page's session: ${ses.getStoragePath()}; the default one: ${ses === session.defaultSession}`,
      );
      // A hidden window of its own, with no preload and no page code: an address the scheme does not serve (404) still
      // has the origin kermach-app://app, and it runs in another renderer than the project page.
      const reader = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
      const second = await reader
        .loadURL('kermach-app://app/renderer/no-such-page-280.html')
        .catch(() => {})
        .then(() =>
          reader.webContents.executeJavaScript(
            "JSON.stringify({ origin: location.origin, width: localStorage.getItem('kermach.rightWidth'), keys: Object.keys(localStorage) })",
          ),
        )
        .catch((e) => String(e));
      const readerPid = reader.webContents.getOSProcessId();
      reader.destroy();
      lines.push(`info after: a second reader of the origin, in another renderer (pid ${readerPid}): ${second}`);
      const from = Date.now();
      const before = logBatches().length;
      while (logBatches().length === before && Date.now() - from < 5000) {
        for (const w of wins()) w.webContents.session.flushStorageData();
        await sleep(200);
      }
      lines.push(
        `info after: the log of the store after a flush (${Date.now() - from} ms): ${logBatches().join(' | ')}`,
      );
    }
    check('after: the store has the value changed on the legacy page', width === '433', JSON.stringify(width));
    await sleep(1000);
    const imported = mainLog().filter((l) => IMPORTED.test(l));
    const file = readPrefs();
    // The one case in which run-pages.cjs makes this start once more (#280).
    if (width === null && !imported.length && !file?.imported) lines.push(EMPTY);
    check(
      'after: the project page imports once, the changed width',
      imported.length === 1 && !!file && file.imported === true && file.rightWidth === 433,
      JSON.stringify({ imported, file }).slice(0, 300),
    );
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
};

const PHASE = process.env.SMOKE_PHASE || 'next';
app.whenReady().then(PHASE === 'mixed' ? mixedRun : PHASE === 'after' ? afterRun : nextRun);

process.argv.push(
  PHASE === 'mixed' ? '--pages=projects:next,project:legacy' : '--pages=next',
  '--project',
  String(process.env.SMOKE_PROJECT),
);
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
