// The menu of a project and the two ways to add one (docs/renderer-inventory.md W11, W12, W13; the menus of §7.2) in the
// projects window. Each step is held to a record (window-record.cjs, menu.json): what a person reads, what main was asked, where
// the focus is and what is on the disk. The mouse and the keys are real events of the window. No window is ever shown.
// Usage: electron test/smoke/pages-menu.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_WORK; by hand
// SMOKE_SHOTS, a folder for a picture of each menu and dialog)
// Main is the real one: projects are added, made, copied and deleted, with git, all under SMOKE_WORK, a folder of this run. The
// window of the system that asks for a folder is replaced, and new projects go into SMOKE_WORK too (projectsBase).
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const OUT = process.env.SMOKE_OUT;
const lines = [];
let ok = true;
const done = () => {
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
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || !extra ? '' : ` — ${extra}`}`);
  if (!cond) ok = false;
};

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'pages-menu');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];
const { watch } = require('./stuck.cjs');
const { opening } = require('./no-window.cjs');
const { trustFolders } = require('../trusted.cjs');
const { recordOf, linesOf, ROOM } = require('./window-record.cjs');
const { version: VERSION } = require('../../package.json');
const SHOTS = process.env.SMOKE_SHOTS;

// Everything this file makes or deletes is in here, and here is a folder of the system's temporary one.
const WORK = fs.realpathSync.native(String(process.env.SMOKE_WORK));
const inside = path.relative(fs.realpathSync.native(os.tmpdir()), WORK);
if (!inside || inside.startsWith('..') || path.isAbsolute(inside))
  throw new Error(`SMOKE_WORK is not temporary: ${WORK}`);
const at = (...p) => path.join(WORK, ...p);
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const git = (dir, ...args) =>
  execFileSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.invalid', ...args], {
    cwd: dir,
    stdio: 'pipe',
    windowsHide: true,
  });
// "shop" is under git and has a copy with 23 unsaved files, where main puts copies (main/worktree.ts): «<project>-копии».
const SHOP = at('projects', 'shop');
const COPY = at('projects', 'shop-копии', 'spare');
const NOTES = at('projects', 'notes');
const LATE = at('projects', 'late');
const MANY = Array.from({ length: 24 }, (_, i) => at('projects', `filler-${String(i + 10)}`));
for (const dir of [NOTES, LATE, ...MANY]) write(path.join(dir, 'readme.txt'), 'a file\n');
write(path.join(SHOP, 'readme.txt'), 'a shop\n');
git(SHOP, 'init', '-q');
git(SHOP, 'add', '.');
git(SHOP, 'commit', '-qm', 'first');
fs.mkdirSync(path.dirname(COPY), { recursive: true });
git(SHOP, 'worktree', 'add', '-q', '-b', 'kermach/spare', COPY);
for (let i = 10; i < 33; i++) write(path.join(COPY, `unsaved-${i}.txt`), 'x\n');
// The person has answered for the two projects where this check has git started; the copy is where main puts copies and is
// trusted with its project.
trustFolders(process.env.KERMACH_DATA, SHOP, MANY[0]);
fs.mkdirSync(at('new'));
// The variants of a new project come from a file of the person's own Claude folder (main/new-project.ts). The words of the dialog
// depend on whether it is there, so the check has one of its own, with the names and descriptions main has without it.
process.env.CLAUDE_CONFIG_DIR = at('claude');
write(
  at('claude', 'agents', 'project-setup.md'),
  [
    ['Сайт', 'сайт для клиента — WordPress или другой движок, от ТЗ до сдачи'],
    ['Интернет-магазин', 'интернет-магазин для клиента — WooCommerce или другой движок, товары, оплата, доставка'],
    ['Исследование', 'исследование вопроса — источники, заметки и итог одним файлом'],
    ['Программа', 'программа или скрипт — код, пробы, план со шагами и проверками'],
  ]
    .map(([name, desc]) => `## Пресет: ${name}\nОписание: ${desc}\nФайл: CLAUDE.md\n~~~~\n# made by the check\n~~~~\n`)
    .join('\n'),
);
fs.writeFileSync(
  path.join(String(process.env.KERMACH_DATA), 'settings.json'),
  JSON.stringify({ lang: 'en', ui: 'termius', appearance: 'dark', projectsBase: at('new') }),
);

const { app, BrowserWindow, ipcMain, dialog } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
/** The folders "the person" picks, in order; none left is "Cancel". */
const picks = [];
dialog.showOpenDialog = async () => {
  const dir = picks.shift();
  return { canceled: !dir, filePaths: dir ? [dir] : [] };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, tries = 100) => {
  for (let i = 0; i < tries; i++) {
    const v = await Promise.resolve()
      .then(fn)
      .catch(() => null);
    if (v) return v;
    await sleep(100);
  }
  return null;
};
/** What a person reads in these parts. */
const readOf = (...parts) => linesOf(parts, { out: ROOM });
/** What the window does when a wait is in vain, in one line (#216). */
const stuck = watch(app);
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const PAGE = '/renderer/dist/projects.html';
const LOOKS = [
  { ui: 'kermach', appearance: 'light' },
  { ui: 'termius', appearance: 'dark' },
];

const run = async () => {
  try {
    const first = await until(
      () => wins().find((w) => w.webContents.getURL().split(/[?#]/)[0].endsWith('/dist/project.html')),
      200,
    );
    check('the project window is open', !!first);
    if (!first) return done();
    const open = opening();
    const opened = await until(
      open.ask(() => first.webContents.executeJavaScript('window.kermach.projects.window().then(() => true)')),
    );
    const w = await until(() => wins().find((x) => x.webContents.getURL().split(/[?#]/)[0].endsWith(PAGE)));
    check('the projects window opens its new page', !!opened && !!w, opened && w ? '' : open.say(wins(), PAGE));
    if (!w) return done();
    const wc = w.webContents;
    const js = (code) => wc.executeJavaScript(code);
    const errors = [];
    wc.on('console-message', (e) => {
      if (e.level === 'error') errors.push(e.message);
    });

    /** The id of a project by the name of its folder, and back: the ids are made by main at random. */
    const ids = {};
    let listOfMain = null;
    const learn = async () => {
      // Not through the page: a question of this check must not pass for one of the page (listIsFresh).
      const { projects, groups } = await (await until(() => listOfMain))();
      for (const p of projects) ids[path.basename(p.path)] = p.id;
      for (const g of groups) ids[`group ${g.name}`] = g.id;
    };
    /** A value without what differs from run to run: the ids, the folder of the run and the time. The keys go in one order. */
    const plain = (v) => {
      const sorted = (_k, it) =>
        it && typeof it === 'object' && !Array.isArray(it)
          ? Object.fromEntries(Object.entries(it).sort(([a], [b]) => (a < b ? -1 : 1)))
          : it;
      let s = JSON.stringify(v, sorted);
      for (const [name, id] of Object.entries(ids)) s = s.replaceAll(id, `<${name}>`);
      s = s.replaceAll(JSON.stringify(WORK).slice(1, -1), '<work>').replaceAll(path.basename(WORK), '<work>');
      // Main names the folder of a copy by the time it was made.
      return JSON.parse(s.replace(/shop-[0-9]{4}-[0-9]{4}/g, 'shop-<time>'));
    };
    // Main answers as it does; what it was asked is written down.
    let calls = [];
    const CHANGES = ['pick', 'add', 'update', 'copy', 'removeCopy', 'remove', 'enableHistory', 'create', 'presets'];
    for (const name of [...CHANGES, 'setGroup', 'groupAdd', 'section', 'collapse']) {
      const ch = `projects:${name}`;
      const real = ipcMain._invokeHandlers.get(ch);
      ipcMain.removeHandler(ch);
      ipcMain.handle(ch, (e, ...args) => {
        calls.push([name, ...args]);
        return real(e, ...args);
      });
    }
    ipcMain.prependListener('projects:open', (_e, id) => void calls.push(['open', id]));
    // What the page asks on the way to a menu and when its list changes: for the words of a menu that did not come.
    const began = Date.now();
    const journal = [];
    const note = (text) => void journal.push([Date.now(), text]);
    // One count for both: the page has the list when main has answered a question asked after its last word of a change.
    let turn = 0;
    let changedAt = 0;
    let answeredAt = 0;
    const listIsFresh = () => answeredAt > changedAt;
    /** How long main thinks about a question, ms. */
    const slow = { canCopy: 0 };
    for (const name of ['list', 'canCopy', 'isCopy', 'canHistory']) {
      const ch = `projects:${name}`;
      const real = ipcMain._invokeHandlers.get(ch);
      ipcMain.removeHandler(ch);
      ipcMain.handle(ch, async (e, ...args) => {
        note(`main is asked ${[name, ...args].join(' ')}`);
        const mine = ++turn;
        if (name === 'list') listOfMain = () => real(e);
        if (slow[name]) await sleep(slow[name]);
        try {
          return await real(e, ...args);
        } finally {
          note(`main has answered ${[name, ...args].join(' ')}`);
          if (name === 'list') answeredAt = Math.max(answeredAt, mine);
        }
      });
    }
    const send = wc.send.bind(wc);
    wc.send = (ch, ...args) => {
      if (ch === 'projects:changed') {
        changedAt = ++turn;
        note('main says the list has changed');
      }
      return send(ch, ...args);
    };
    await js(`(() => {
      window.smokeSeen = [];
      const note = (text) => void window.smokeSeen.push([Date.now(), text]);
      window.smokeName = (el) => {
        const it = el?.closest?.('[data-id], [data-key]');
        return el ? [el.localName, ...el.classList].join('.') + (it ? ' of ' + (it.dataset.id || it.dataset.key) : '') : 'nothing';
      };
      for (const type of ['mousedown', 'mouseup', 'contextmenu'])
        document.addEventListener(type, (e) => note('the page hears ' + type + ' at ' + e.clientX + ',' + e.clientY + ' on ' + window.smokeName(e.target)), true);
      window.addEventListener('resize', () => note('the window is ' + innerWidth + 'x' + innerHeight));
      document.addEventListener('contextmenu', (e) => (window.smokeMenuOn = e.target.closest('[data-id]')?.dataset.id), true);
      new MutationObserver((all) => {
        if (all.some((m) => m.target.id === 'list')) note('the list is drawn');
        for (const m of all) {
          for (const el of m.addedNodes) if (el.classList?.contains('dlg-menu-back')) note('a menu is opened');
          for (const el of m.removedNodes) if (el.classList?.contains('dlg-menu-back')) note('a menu is closed');
        }
      }).observe(document.body, { childList: true, subtree: true });
    })()`);

    for (const dir of [...MANY, SHOP, COPY, NOTES]) await js(`window.kermach.projects.add(${JSON.stringify(dir)})`);
    await js(`window.kermach.projects.groupAdd('Clients')`);
    await learn();
    calls = [];
    w.setContentSize(1000, 600);
    await until(() => js(`document.querySelectorAll('#list [data-id]').length >= 27`));
    wc.focus();
    await wc.insertCSS('* { animation: none !important; transition: none !important }');

    /** The steps that were made: those of LOOKS are made in each look, and say the same. */
    const seen = new Set();
    const record = recordOf('menu');
    /** The folder of the run, as the system writes it and as it was given: a project of another phase is in the list by its path. */
    const bases = [path.dirname(WORK), path.dirname(String(process.env.SMOKE_WORK))];
    /** A step without the folder of the run and the version of the program. */
    const lasting = (v) => {
      let s = JSON.stringify(v).replaceAll(`Kermach ${VERSION}`, 'Kermach <version>');
      for (const base of bases) s = s.replaceAll(JSON.stringify(base).slice(1, -1), '<base>');
      return JSON.parse(s);
    };
    /** Holds a step against the same step of the record: what is read, and the facts. `look`: a step that is made in each look. */
    const hold = (name, { lines: read, ...facts }, look = '') => {
      const title = look ? `${look}, ${name}` : name;
      check(`${title}: done once`, !seen.has(title));
      seen.add(title);
      const now = lasting(plain({ lines: read, facts }));
      lines.push(`info ${title}: ${JSON.stringify(now.facts)}`);
      const other = record.differs(name, now);
      check(`${title}: as recorded`, !other, other);
    };
    /** What is read with the mouse out of the page: a hidden window takes what a mouse stood on for hovered at a time of its own. */
    const unlit = async (...parts) => {
      const lit = `document.querySelectorAll('#bar :hover, #secs :hover, #count :hover, #list :hover').length`;
      const dark = await until(async () => {
        wc.sendInputEvent({ type: 'mouseLeave', x: 2, y: 2, modifiers: [] });
        await sleep(100);
        return (await js(lit)) === 0;
      }, 30);
      check('the mouse is out of the page', !!dark);
      return js(readOf(...parts));
    };
    const has = (sel) => until(() => js(`!!document.querySelector(${JSON.stringify(sel)})`), 60);
    const gone = (sel) => until(() => js(`!document.querySelector(${JSON.stringify(sel)})`), 60);
    const need = async (what, promise) => {
      if (await promise) return;
      lines.push(await stuck(w, 'a wait was in vain', { move: true }));
      throw new Error(`waited in vain: ${what}`);
    };
    /**
     * The place of a press, and whether the page is settled: it has the size the window was given (a fractional scale rounds it by a
     * pixel or two), and the element itself is under the place, not what covers it or stood there before.
     */
    const middle = (sel) => {
      const [width, height] = w.getContentSize();
      // The answer to this question comes to the page by the way of the list, after it: the list main has answered is drawn.
      return js(`window.kermach.projects.isCopy('').then(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect(); const x = Math.round(r.x + Math.min(40, r.width / 2)), y = Math.round(r.y + r.height / 2);
        const sized = Math.abs(innerWidth - ${width}) <= 2 && Math.abs(innerHeight - ${height}) <= 2;
        return { place: [x, y], settled: sized && el.contains(document.elementFromPoint(x, y)) }; })`);
    };
    const press = async (sel, button = 'left') => {
      // A press goes to a place, not to an element: the page first takes the size of the window and draws the last list of main.
      let at = null;
      const settled = await until(async () => {
        const fresh = listIsFresh();
        at = await middle(sel);
        return fresh && at.settled;
      }, 60);
      if (!settled && at) await explain(sel, at.place);
      await need(
        `the page is settled for a press of ${sel}${listIsFresh() ? '' : ' (it has not asked for the last list)'}`,
        settled,
      );
      const [x, y] = at.place;
      for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button, clickCount: 1 });
      return [x, y];
    };
    const key = (keyCode, modifiers = []) => {
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers });
    };
    const row = (name) => `#list [data-id="${ids[name]}"]`;
    /** Why a menu did not come: what is under the place of the press, where the row itself is now, and what came before. */
    const explain = async (sel, [x, y]) => {
      const now = await js(`(() => {
        const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect();
        const list = document.getElementById('list');
        return {
          under: window.smokeName(document.elementFromPoint(${x}, ${y})),
          row: r ? [r.x, r.y, r.right, r.bottom].map(Math.round).join() : 'none',
          page: innerWidth + 'x' + innerHeight + ', the list is scrolled by ' + Math.round(list.scrollTop) + ' of ' + (list.scrollHeight - list.clientHeight),
          seen: window.smokeSeen,
        };
      })()`);
      const named = (text) => Object.entries(ids).reduce((t, [n, id]) => t.replaceAll(id, `<${n}>`), text);
      lines.push(
        `info the press at ${x},${y}: under it now is ${named(now.under)}`,
        `info ${named(sel)} is now at ${now.row} (left, top, right, bottom)`,
        `info the window is asked to be ${w.getContentSize().join('x')}, the page is ${now.page}`,
        `info the errors of the page: ${errors.join('; ') || 'none'}`,
        ...[...journal, ...now.seen]
          .sort((a, b) => a[0] - b[0])
          .slice(-30)
          .map(([t, text]) => `info ${t - began} ms: ${named(text)}`),
      );
    };
    /** An item is found by its words, as a person does. */
    const itemAt = async (words) => {
      const i = await js(
        `[...document.querySelectorAll('.dlg-menu .item')].findIndex((x) => x.textContent.trim() === ${JSON.stringify(words)})`,
      );
      if (i < 0) throw new Error(`no item ${words}`);
      return js(
        `(() => { const r = document.querySelectorAll('.dlg-menu .item')[${i}].getBoundingClientRect(); return [Math.round(r.x + 20), Math.round(r.y + r.height / 2)]; })()`,
      );
    };
    const choose = async (words) => {
      const [x, y] = await itemAt(words);
      for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
    };
    const menuOf = async (name) => {
      const place = await press(row(name), 'right');
      const came = await has('.dlg-menu .item');
      if (!came) await explain(row(name), place);
      await need(`the menu of ${name}`, came);
      const on = await js('window.smokeMenuOn');
      if (on !== ids[name]) {
        await explain(row(name), place);
        throw new Error(`the menu is not of ${name} but of ${Object.keys(ids).find((n) => ids[n] === on) || on}`);
      }
    };
    const ask = async (name, words) => {
      await menuOf(name);
      await choose(words);
      await need(`the dialog of ${words}`, has('.dlg'));
      await gone('.dlg-menu');
    };
    const escape = async () => {
      key('Escape');
      await need('Esc closes', gone('.dlg, .dlg-menu'));
    };
    /** What was asked since the last step. */
    const asked = () => calls.splice(0);
    const focus = () =>
      // The kit gives the menu, its items and the dialog ids of its own.
      js(`(() => { const a = document.activeElement, menu = a.closest('.dlg-menu');
        if (menu) return a === menu ? 'the menu' : 'the item ' + a.dataset.id;
        return (!a.matches('.dlg') && a.id) || [a.localName, ...a.classList].join('.'); })()`);
    const shot = async (name) => {
      if (!SHOTS) return;
      // The first picture of a hidden window is of the frame before.
      await wc.capturePage(undefined, { stayHidden: true });
      const image = await wc.capturePage(undefined, { stayHidden: true });
      fs.writeFileSync(path.join(SHOTS, `${name.replace(/[ ,"+]+/g, '-')}.png`), image.toPNG());
    };
    const tell = async (name, sel, facts = {}, look = '') => {
      // The mouse stands over the item or the row that was pressed: it goes out of the way.
      wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });
      await sleep(120);
      hold(name, { lines: await js(readOf(sel)), focus: await focus(), asked: asked(), ...facts }, look);
      await shot(look ? `${look}, ${name}` : name);
    };
    /**
     * What lies over what in the dialog on the screen; nothing is right. The page is 600 high, so a tall
     * dialog has less room than it asks for: only its list may give way. Its buttons are at hand without a scroll.
     */
    const crowded = () =>
      js(`(() => {
        const dialog = document.querySelector('.dlg');
        const body = dialog.querySelector('.dlg-body');
        const box = (el) => el.getBoundingClientRect();
        const called = (el) => el.className || el.localName;
        const rows = (el) => [...el.children].filter((x) => x.getClientRects().length);
        const wrong = [];
        for (const button of dialog.querySelectorAll('.btns button')) {
          const { left, top, width, height } = box(button);
          if (document.elementFromPoint(left + width / 2, top + height / 2) !== button) wrong.push(called(button) + ' is out of reach');
        }
        body.scrollTop = body.scrollHeight;
        for (const part of [body, ...body.querySelectorAll('.sec')]) {
          const all = rows(part);
          all.forEach((el, i) => {
            const over = i + 1 < all.length ? box(el).bottom - box(all[i + 1]).top : box(el).bottom - box(part).bottom;
            if (over > 1) wrong.push(called(el) + ' is ' + Math.round(over) + ' over what is under it');
          });
        }
        body.scrollTop = 0;
        return wrong;
      })()`);
    const type = async (text) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] });
      await js(`document.activeElement.select?.(), 0`);
      await wc.insertText(text);
    };
    const notice = () => js(`document.getElementById('error').textContent`);
    /** Whether the new project is marked, in view, and how far the list is scrolled. */
    const fresh = async () => ({
      marked: await js(`[...document.querySelectorAll('#list .fresh')].map((r) => r.dataset.id)`),
      inView: await js(
        `(() => { const r = document.querySelector('#list .fresh')?.getBoundingClientRect(); const l = document.getElementById('list').getBoundingClientRect(); return !!r && r.top >= l.top - 1 && r.bottom <= l.bottom + 1; })()`,
      ),
      search: await js(`document.getElementById('q').value`),
    });

    // What is said, the same in two looks. Nothing is agreed to: main must be asked for nothing but the variants of a new project.
    for (const look of LOOKS) {
      await js(`window.kermach.settings.set(${JSON.stringify(look)}).then(() => 0)`);
      await need(
        `the look ${look.ui}`,
        until(() => js(`document.documentElement.dataset.ui === '${look.ui}'`), 60),
      );
      await sleep(300);
      const at = `${look.ui} ${look.appearance}`;
      for (const name of ['notes', 'shop', 'spare']) {
        await menuOf(name);
        await tell(`menu of ${name}`, '.dlg-menu', {}, at);
        await escape();
      }
      await menuOf('notes');
      await choose('Move to group');
      await need(
        'the groups',
        until(() => js(`document.querySelector('.dlg-menu').textContent.includes('Clients')`), 60),
      );
      await tell('the groups', '.dlg-menu', {}, at);
      await escape();
      for (const [name, words] of [
        ['notes', 'Color and icon'],
        ['notes', 'Claude without permission prompts'],
        ['notes', 'New group…'],
        ['notes', 'Turn on change history'],
        ['shop', 'Turn on change history'],
        ['spare', 'Delete copy'],
        ['notes', 'Remove from list'],
      ]) {
        await ask(name, words);
        await tell(`${name}, ${words.replace('…', '')}`, '.dlg', {}, at);
        const wrong = await crowded();
        check(`${at}, ${name}, ${words}: nothing lies over another in the dialog`, !wrong.length, wrong.join('; '));
        check(
          `${at}, ${name}, ${words}: what has the focus shows it`,
          await js(`document.activeElement.matches(':focus-visible')`),
        );
        await escape();
      }
      await press('#addMenu');
      await need('the menu "+ Project"', has('.dlg-menu .item'));
      await tell('menu + Project', '.dlg-menu', {}, at);
      await choose('New project');
      await need('the dialog "New project"', has('.dlg.np'));
      await tell('new project', '.dlg', {}, at);
      await escape();
    }

    await js(`window.kermach.settings.set(${JSON.stringify(LOOKS[0])}).then(() => 0)`);
    await need(
      'the first look',
      until(() => js(`document.documentElement.dataset.ui === 'kermach'`), 60),
    );
    await sleep(300);
    // The keys of the page while a menu or a dialog is open (W10): the arrows, Enter and Ctrl K belong to it.
    await press('#q');
    await type('o');
    await need(
      'the search',
      until(() => js(`/ of /.test(document.getElementById('total').textContent)`), 60),
    );
    key('Down');
    const chosen = () => js(`document.querySelector('#list .kb')?.dataset.id || ''`);
    await need('an arrow chooses a project', until(chosen, 60));
    const stood = await chosen();
    const tryKeys = async (name) => {
      for (const k of ['Down', 'Down', 'Up']) key(k);
      key('K', ['control']);
      await sleep(200);
      hold(`the keys under ${name}`, {
        chosenStays: (await chosen()) === stood,
        search: await js(`document.getElementById('q').value`),
        focus: await focus(),
        asked: asked(),
      });
    };
    await menuOf('notes');
    await tryKeys('the menu');
    key('Return');
    await sleep(200);
    hold('Enter under the menu', { menu: await js(`!!document.querySelector('.dlg-menu')`), asked: asked() });
    await need('Enter closes the menu', gone('.dlg-menu'));
    // As it was, for the steps below.
    await menuOf('notes');
    await choose('Unpin');
    await need('the menu goes', gone('.dlg-menu'));
    await sleep(200);
    hold('the same item by the mouse', { asked: asked() });
    await ask('notes', 'Remove from list');
    await tryKeys('a question');
    await escape();
    hold('after Esc', { search: await js(`document.getElementById('q').value`), focus: await focus(), asked: asked() });

    // An open menu has the keys, and gives them back however it goes (divergence: D-099): the next arrow is the list's again.
    /** A key as a keyboard gives it: with its letter, and `repeats` more while it is held. */
    const typed = async (keyCode, repeats = 0) => {
      const char = keyCode === 'Return' ? '\r' : keyCode === 'Space' ? ' ' : keyCode.length === 1 ? keyCode : '';
      for (let i = 0; i <= repeats; i++) {
        const modifiers = i ? ['isAutoRepeat'] : [];
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
        if (char) wc.sendInputEvent({ type: 'char', keyCode: char, modifiers });
        await sleep(40);
      }
      wc.sendInputEvent({ type: 'keyUp', keyCode });
      await sleep(80);
    };
    const same = (name, is, want) =>
      check(name, JSON.stringify(is) === JSON.stringify(want), `${JSON.stringify(is)} ≠ ${JSON.stringify(want)}`);
    const shown = await js(`[...document.querySelectorAll('#list [data-id]')].map((r) => r.dataset.id)`);
    for (const [name, how] of [
      ['Esc', () => typed('Escape')],
      ['Esc held down', () => typed('Escape', 3)],
      ['Tab', () => typed('Tab')],
      [
        'a press outside',
        async () => {
          const [x, y] = await js(
            `(() => { const r = document.querySelector('.dlg-menu').getBoundingClientRect(); return [Math.round(r.right + 30), Math.round(r.y + 5)]; })()`,
          );
          for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
        },
      ],
      [
        'letters and arrows in it, then Esc',
        async () => {
          for (const k of ['z', 'Down', 'q', 'Up']) await typed(k);
          await typed('Escape');
        },
      ],
    ]) {
      await menuOf('notes');
      const from = await chosen();
      await how();
      const closed = !!(await gone('.dlg-menu'));
      const rested = (await chosen()) === from;
      await typed('Down');
      const next = await chosen();
      await typed('Up');
      same(
        `the menu goes by ${name}: main is asked nothing, the next arrow chooses the next project`,
        [closed, rested, shown.indexOf(next) - shown.indexOf(from), (await chosen()) === from, asked()],
        [true, true, 1, true, []],
      );
    }
    await menuOf('notes');
    await typed('Down');
    await typed('Return', 3);
    await until(() => calls.length);
    await sleep(200);
    // On the page Enter opens the chosen project.
    same('Enter held down chooses the item once, and the page does not take it', plain(asked()), [
      ['update', '<notes>', { pinned: true }],
    ]);
    await menuOf('notes');
    await typed('Down');
    await typed('Space');
    await until(() => calls.length);
    await sleep(200);
    same('the space bar chooses the item', plain(asked()), [['update', '<notes>', { pinned: false }]]);

    // The menu comes late, when the person is in the search already: the field gets the focus back with what is selected in it.
    slow.canCopy = 1500;
    const [mx, my] = await press(row('notes'), 'right');
    // The press puts the cursor into the field, so the letter is selected when the page has heard all of it.
    await js(
      `document.addEventListener('click', (e) => (window.smokeClicked = e.target.id), { capture: true, once: true })`,
    );
    await press('#q');
    await need(
      'the press comes to the search',
      until(() => js(`window.smokeClicked === 'q'`), 60),
    );
    await js(`document.getElementById('q').setSelectionRange(0, 1)`);
    await need(`a menu that comes late (${mx},${my})`, has('.dlg-menu .item'));
    slow.canCopy = 0;
    await sleep(100);
    await typed('z');
    const field = () =>
      js(`(() => { const q = document.activeElement; return [q.id, q.value, q.selectionStart, q.selectionEnd]; })()`);
    const under = await js(`document.getElementById('q').value`);
    await typed('Escape');
    await gone('.dlg-menu');
    same(
      'a menu that comes late over the search takes the keys, and gives the field back as it was',
      [under, await field()],
      ['o', ['q', 'o', 0, 1]],
    );
    await typed('o');
    same('… and the next letter goes into the field', await field(), ['q', 'o', 1, 1]);
    // A letter in the search takes the choice off: it is made again, for the steps below.
    await typed('Down');
    check('the same project is chosen again', (await chosen()) === stood);

    // A menu of a button: the press has taken the focus from the search, and the menu gives it back there.
    await press('#addMenu');
    await need('the menu "+ Project"', has('.dlg-menu .item'));
    await typed('Escape');
    await gone('.dlg-menu');
    await typed('x');
    same('the menu of a button closed by Esc: the next letter goes into the search again', await field(), [
      'q',
      'ox',
      2,
      2,
    ]);
    await typed('Backspace');
    await typed('Down');
    check('the same project is chosen once more', (await chosen()) === stood);

    // A dialog has the keys, and gives them back however it goes (divergence: D-102): the next letter goes into the search again.
    const adding = async () => {
      await press('#addMenu');
      await need('the menu "+ Project"', has('.dlg-menu .item'));
      await choose('New project');
      await need('the dialog "New project"', has('.dlg.np'));
    };
    const removing = () => ask('notes', 'Remove from list');
    for (const [name, open, by, how] of [
      ['a question', removing, 'Esc held down', () => typed('Escape', 3)],
      ['a question', removing, '"Cancel"', () => press('.dlg .cancel')],
      ['a question', removing, 'the cross', () => press('.dlg .x')],
      ['a question', removing, 'Enter held down on "Cancel"', () => typed('Return', 3)],
      ['"New project"', adding, 'Esc', () => typed('Escape')],
      ['"New project"', adding, '"Cancel"', () => press('.dlg .cancel')],
      ['"New project"', adding, 'the cross', () => press('.dlg .x')],
      ['the name of a new group', () => ask('notes', 'New group…'), 'Esc held down', () => typed('Escape', 3)],
    ]) {
      await open();
      await how();
      const closed = !!(await gone('.dlg'));
      await sleep(100);
      await typed('x');
      same(
        `${name} closed by ${by}: main is asked to change nothing, the next letter goes into the search`,
        [closed, await field(), asked().filter(([what]) => what !== 'presets')],
        [true, ['q', 'ox', 2, 2], []],
      );
      // As it was, also when the letter went elsewhere.
      await js(`document.getElementById('q').focus(), document.getElementById('q').select()`);
      await typed('o');
    }
    await typed('Down');
    check('the same project is chosen after the dialogs', (await chosen()) === stood);

    // The same menu, all by the keys. Enter that opens the menu does not choose in it, held down or not.
    await js(`document.getElementById('addMenu').focus()`);
    const button = await focus();
    await typed('Return', 3);
    same(
      'Enter on the button opens its menu; held down it chooses nothing',
      [button, !!(await has('.dlg-menu .item')), await focus(), asked()],
      ['addMenu', true, 'the menu', []],
    );
    await typed('Down');
    await typed('Return', 3);
    await need('the dialog "New project"', has('.dlg.np'));
    await sleep(300);
    same('Enter on its item opens the dialog; held down it does not send the dialog', plain(asked()), [['presets']]);
    await escape();

    // "New project". Enter after a click on a variant creates nothing; an empty name, a folder with files, then a project.
    await press('#addMenu');
    await need('the menu "+ Project"', has('.dlg-menu .item'));
    await choose('New project');
    await need('the dialog "New project"', has('.dlg.np'));
    await press('.dlg .tl[data-i="1"]');
    key('Return');
    await sleep(300);
    await tell('new project, a variant is chosen, Enter', '.dlg');
    await press('.dlg .nm');
    key('Return');
    await need(
      'an error at the name',
      until(() => js(`!!document.querySelector('.dlg .e-name').textContent`), 60),
    );
    await tell('new project, no name', '.dlg');
    await type('made');
    await tell('new project, the folder follows the name', '.dlg');
    await press('.dlg .dir');
    await type(NOTES);
    key('Return');
    await need(
      'an error at the folder',
      until(() => js(`!!document.querySelector('.dlg .e-dir').textContent`), 60),
    );
    await tell('new project, the folder has files', '.dlg');
    picks.push(at('new', 'made'));
    await press('.dlg .pick');
    await need(
      'the picked folder',
      until(() => js(`document.querySelector('.dlg .dir').value.endsWith('made')`), 60),
    );
    await press('.dlg .nm');
    key('Return');
    await need('the project is made', gone('.dlg'));
    await need('the project is in the list', has('#list .fresh'));
    await sleep(400);
    await learn();
    hold('new project, made', {
      lines: await unlit('#list'),
      ...(await fresh()),
      notice: await notice(),
      focus: await focus(),
      asked: asked(),
      disk: fs.existsSync(at('new', 'made')),
    });

    // "Add folder": a new one, at the end of the list; then the same folder again.
    await js(`document.getElementById('list').scrollTop = 0`);
    await press('#q');
    await type('fil');
    picks.push(LATE);
    await press('#addMenu');
    await need('the menu "+ Project"', has('.dlg-menu .item'));
    await choose('Add folder');
    // First whether the folder is trusted (divergence: D-106).
    await need('the question about the folder', has('.dlg .fpath'));
    // "Trust" is off for the first second of the question.
    await need('"Trust" can be pressed', has('.dlg [data-testid="dialog.ok"]:not(:disabled)'));
    await press('.dlg [data-testid="dialog.ok"]');
    await need('the dialog of the colour', has('.dlg.ci'));
    await sleep(400);
    await learn();
    await tell('add folder, its colour, icon and name', '.dlg', await fresh());
    await type('Late one');
    key('Return');
    await need('the dialog closes', gone('.dlg'));
    await need(
      'the new name',
      until(() => js(`document.querySelector('#list .fresh .n')?.textContent === 'Late one'`), 60),
    );
    hold('add folder, named', {
      lines: await unlit('#list'),
      ...(await fresh()),
      focus: await focus(),
      asked: asked(),
    });
    await js(`document.getElementById('list').scrollTop = 0`);
    picks.push(LATE);
    await press('#addMenu');
    await need('the menu "+ Project"', has('.dlg-menu .item'));
    await choose('Add folder');
    await until(() => js(`document.getElementById('list').scrollTop > 0`), 20);
    await sleep(300);
    hold('add folder, the same again', {
      ...(await fresh()),
      dialog: await js(`!!document.querySelector('.dlg')`),
      asked: asked(),
    });

    // Its block is collapsed and another section is open: "All projects", the block is opened, then the list is scrolled.
    const collapsed = `!document.querySelector('#list [data-id]')`;
    await js(`document.getElementById('list').scrollTop = 0`);
    await press('#list .group[data-key="_none"]');
    await need(
      'the block is collapsed',
      until(() => js(collapsed), 60),
    );
    await press(`#secs .si[data-sec="g:${ids['group Clients']}"]`);
    await need(
      'the section of the group',
      until(() => js(`!document.querySelector('#list .group[data-key]')`), 60),
    );
    asked();
    picks.push(LATE);
    await press('#addMenu');
    await need('the menu "+ Project"', has('.dlg-menu .item'));
    await choose('Add folder');
    await need('the block is open', has('#list .fresh'));
    await until(() => js(`document.getElementById('list').scrollTop > 0`), 20);
    await sleep(400);
    hold('add folder, its block was collapsed', {
      lines: await unlit('#secs', '#count', '#list'),
      ...(await fresh()),
      scrolled: await js(`document.getElementById('list').scrollTop > 0`),
      asked: asked(),
    });

    // "Delete copy": the second question names the files; "Cancel" leaves the copy, "Delete anyway" deletes it and only it.
    const disk = () => [COPY, SHOP, path.join(SHOP, 'readme.txt'), NOTES].map((f) => fs.existsSync(f));
    const toDirty = async () => {
      await ask('spare', 'Delete copy');
      await press('.dlg .btns button:last-child');
      await need(
        'the second question',
        until(() => js(`document.querySelector('.dlg')?.textContent.includes('unsaved-10.txt')`), 100),
      );
    };
    await toDirty();
    await tell('delete copy, unsaved files', '.dlg', { disk: disk() });
    await press('.dlg .btns button:first-child');
    await need('"Cancel" closes', gone('.dlg'));
    await sleep(300);
    hold('delete copy, cancelled', {
      disk: disk(),
      asked: asked(),
      row: await js(`!!document.querySelector(${JSON.stringify(row('spare'))})`),
    });
    await toDirty();
    await press('.dlg .btns button:last-child');
    await need('the copy leaves the list', gone(row('spare')));
    hold('delete copy, anyway', { disk: disk(), notice: await notice(), asked: asked() });

    // "Create a copy": it is in the list, and its window opens.
    const windows = wins().length;
    await menuOf('shop');
    await choose('Create a copy (git worktree)');
    await need(
      'the window of the copy',
      until(() => wins().length > windows, 150),
    );
    const copies = fs.readdirSync(path.dirname(COPY)).filter((n) => !n.includes('.del-'));
    await learn();
    for (const n of copies) ids['a copy'] = ids[n];
    hold('create a copy', {
      copies: copies.length,
      asked: plain(asked()).map(([name, id]) => [name, copies.some((n) => id === `<${n}>`) ? 'the copy' : id]),
      notice: await notice(),
    });

    // "Remove from list": the folder stays.
    await ask('notes', 'Remove from list');
    await press('.dlg .btns button:last-child');
    await need('the project leaves the list', gone(row('notes')));
    hold('remove from list', { disk: disk(), asked: asked(), notice: await notice() });

    // "Move to group ▸": into a collapsed group, which is opened.
    await js(`document.getElementById('list').scrollTop = 0`);
    const clients = `#list .group[data-key="${ids['group Clients']}"]`;
    await press(clients);
    await need('the group is collapsed', has(`${clients}.shut`));
    asked();
    await menuOf('filler-12');
    await choose('Move to group');
    await need(
      'the groups',
      until(() => js(`document.querySelector('.dlg-menu').textContent.includes('Clients')`), 60),
    );
    await choose('Clients');
    await need('the group is open', has(`${clients}:not(.shut)`));
    await sleep(400);
    hold('move to a collapsed group', { lines: await unlit('#secs', '#list'), asked: asked() });

    // "Turn on change history" and the pin.
    await ask('filler-10', 'Turn on change history');
    await press('.dlg .btns button:last-child');
    await need(
      'its git',
      until(() => fs.existsSync(path.join(MANY[0], '.git')), 150),
    );
    hold('turn on change history', { asked: asked(), notice: await notice() });
    await menuOf('filler-11');
    await choose('Pin');
    await need(
      'it is pinned',
      until(
        () =>
          js(
            `document.querySelector('#list .gcard').contains(document.querySelector(${JSON.stringify(row('filler-11'))}))`,
          ),
        60,
      ),
    );
    hold('pin', { asked: asked(), notice: await notice() });
    await sleep(500);

    // "Settings" of the header (S25, PR 13): the window opens, Esc closes it. The focus was nowhere, so
    // the arrows and Enter are for the list: they are again.
    // Main is the real one over the data folder of this run: no key, no token, no network (the update is asked only by a click).
    await press('#settings');
    await need('the window "Settings"', has('.dlg.set .set-nav'));
    await need('its first section is drawn', has('.dlg.set .set-pane:not([hidden])'));
    await sleep(300);
    await tell('settings: opened by the button of the header', '.dlg');
    await escape();
    await sleep(200);
    hold('settings: closed by Esc', { focus: await focus(), asked: asked() });

    check(`${seen.size} steps are made`, seen.size > 45);
    const left = record.left();
    check('every step of the record is made', !left.length, `not made: ${left.join('; ')}`);
    check('the page wrote no error', !errors.length, errors.join('; '));
    check(
      'no window is visible',
      wins().every((x) => !x.isVisible()),
    );
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done();
};

app.whenReady().then(run);
process.argv.push('--project', String(process.env.SMOKE_PROJECT));
require(require('../app-entry.cjs').appEntry(ROOT).entry);
