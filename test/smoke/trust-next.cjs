// The question "Do you trust this folder?" (docs/divergence-register.md D-106) in the live windows: the project window, "Open in
// terminal", the Projects window and the window of the automations. Main, its files and the daemon are the real ones; the project
// is one that nobody has answered about, with a tab from an earlier time. "Trust" is pressed with real events of the mouse:
// the button takes no other press, and none in the first second of a question.
// Usage: by test/smoke/run-pages.cjs (SMOKE_ONLY=trust); env as in browser-common.cjs, by hand SMOKE_SHOTS, a folder for the pictures.
// - The agent is a stand-in from the PATH that leaves a line when it is started, the Task Scheduler is a script that does the same.
// - What main writes and refuses is test/main-domain/trust-ask.test.mts; the states a live window cannot be brought to (a silent
//   server, a damaged answer) are in test/unit/renderer-project-trust.test.mts.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  mainLog,
  check,
  info,
  until,
  settled,
  run,
  sleep,
  DATA,
  PROJECT,
  BrowserWindow,
} = require('./browser-common.cjs');
const standIns = require('./stand-in-agents.cjs');

const HOME = path.dirname(PROJECT);
const BIN = path.join(DATA, 'bin');
const STARTED = path.join(BIN, 'started.txt');
const TASKS = path.join(BIN, 'tasks.txt');
const SUB = path.join(HOME, 'outer', 'sub');
const ADDED = path.join(HOME, 'added');
// Its name turns the letters around, and a row of spaces hides its end.
const ODD = path.join(HOME, `a\u202Eb${'\u00a0'.repeat(60)}  end`);
// Two folders whose letters go from right to left: the first one stays the first.
const [OUTER, INNER] = ['\u05d0\u05d1\u05d2', '\u05d3\u05d4\u05d5'];
const TURNED = path.join(HOME, OUTER, INNER);
const AUTO = path.join(HOME, 'auto');
const SCRIPTS = path.join(HOME, 'scripts');
// A second start of this phase has the folders of the first.
fs.rmSync(path.dirname(SUB), { recursive: true, force: true });
for (const dir of [BIN, SUB, ADDED, ODD, TURNED, AUTO, SCRIPTS]) fs.mkdirSync(dir, { recursive: true });
const git = (dir, ...args) =>
  execFileSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.invalid', ...args], {
    cwd: dir,
    stdio: 'pipe',
    windowsHide: true,
  });
git(PROJECT, 'init', '-q', '-b', 'kept-branch');
git(PROJECT, 'commit', '-q', '--allow-empty', '-m', 'first');

const node = String(process.env.SMOKE_NODE);
fs.writeFileSync(
  path.join(BIN, 'agent.js'),
  `require('fs').appendFileSync(${JSON.stringify(STARTED)}, process.argv.slice(2).join(' ') + '\\n'); process.stdin.resume(); console.log('ready');`,
);
for (const n of ['claude', 'codex'])
  fs.writeFileSync(path.join(BIN, `${n}.cmd`), `@"${node}" "%~dp0agent.js" ${n} %*\r\n`);
const AGENTS = ['claude', 'codex'];
Object.assign(process.env, standIns.away(process.env, BIN, path.join(DATA, 'home')));
process.env.CLAUDE_CONFIG_DIR = path.join(DATA, 'claude');
process.env.CODEX_HOME = path.join(DATA, 'codex');
fs.writeFileSync(
  path.join(BIN, 'tasks.js'),
  `require('fs').appendFileSync(${JSON.stringify(TASKS)}, process.argv.slice(2).join(' ') + '\\n');`,
);
process.env.KERMACH_SCHTASKS = path.join(BIN, 'tasks.js');
const linesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);

// The data folder of a program that has been started before: the list was taken over, so a folder in it is asked about.
fs.mkdirSync(path.join(DATA, 'folder-trust'));
fs.writeFileSync(
  path.join(DATA, 'folder-trust', 'list-carried.json'),
  `${JSON.stringify({ at: new Date().toISOString(), projects: 0 })}\n`,
);
const ROOT = path.join(__dirname, '..', '..');
const { findProgram } = require(path.join(ROOT, 'dist', 'main', 'find-program.js'));
// Before the first window: none of the real agents may be started.
const wrong = standIns.wrong(findProgram, process.env, BIN, AGENTS);
if (wrong) {
  fs.writeFileSync(process.env.SMOKE_OUT, `FAIL ${wrong}\n`);
  process.exit(1);
}
const { projectId } = require(path.join(ROOT, 'dist', 'main', 'projects.js'));
const { shownPath } = require(path.join(ROOT, 'dist', 'main', 'shown-path.js'));
const ask = require(path.join(ROOT, 'dist', 'main', 'trust-ask.js'));
const project = (dir) => ({
  id: projectId(dir),
  name: path.basename(dir),
  path: dir,
  color: '#3366cc',
  icon: 'folder',
  group: null,
});
fs.writeFileSync(
  path.join(DATA, 'projects.json'),
  JSON.stringify({
    v: 2,
    last: PROJECT,
    importedFromOrca: { at: '', count: 0 },
    groups: [],
    projects: [PROJECT, AUTO].map(project),
  }),
);
fs.mkdirSync(path.join(DATA, 'tabs'), { recursive: true });
const OLD = 'before';
fs.writeFileSync(
  path.join(DATA, 'tabs', `${projectId(PROJECT)}.json`),
  JSON.stringify({
    v: 1,
    tabs: [
      {
        sid: OLD,
        kind: 'claude',
        title: 'Earlier',
        color: '#3366cc',
        icon: 'claude',
        claudeSessionId: '00000000-0000-4000-8000-000000000001',
        createdAt: new Date().toISOString(),
      },
    ],
  }),
);
const store = require('../../plugins/automations/store.js');
fs.writeFileSync(path.join(SCRIPTS, 'news.js'), '');
const automation = store.create(DATA, {
  project: AUTO,
  cfg: {
    name: 'Morning news',
    model: 'sonnet',
    budget: 1,
    repeat: { kind: 'daily', time: '10:00' },
    notify: false,
    telegram: 'off',
    script: { file: path.join(SCRIPTS, 'news.js') },
  },
  task: 'x',
  on: false,
});
const picks = [ADDED, ODD, TURNED];
electron.dialog.showOpenDialog = async () => {
  const dir = picks.shift();
  return { canceled: !dir, filePaths: dir ? [dir] : [] };
};

const SHOTS = process.env.SMOKE_SHOTS;
/** A picture of a window, with a short name in the place of the folder of this run; 'at once' shows a question in its first second. */
const shot = async (wc, name, at = 'later') => {
  if (!SHOTS) return;
  if (at === 'later')
    await until(() =>
      wc.executeJavaScript('!document.querySelector(\'[data-testid="dialog.ok"]:disabled, #trustYes:disabled\')'),
    );
  const short = path.join(path.parse(HOME).root, 'Projects');
  await wc.executeJavaScript(`(() => {
    const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    window.__texts = [];
    while (all.nextNode()) {
      const { currentNode: node } = all;
      if (!node.data.includes(${JSON.stringify(HOME)})) continue;
      window.__texts.push([node, node.data]);
      node.data = node.data.replaceAll(${JSON.stringify(HOME)}, ${JSON.stringify(short)});
    }
  })()`);
  // The first picture of a hidden window is of the frame before.
  await wc.capturePage(undefined, { stayHidden: true });
  await sleep(400);
  const image = await wc.capturePage(undefined, { stayHidden: true });
  fs.writeFileSync(path.join(SHOTS, `step6-${name}.png`), image.toPNG());
  await wc.executeJavaScript('for (const [node, was] of window.__texts) node.data = was;');
};

// The terminals of the page, as term-next.cjs takes them: what is written in one, and where its rows are.
electron.app.on('web-contents-created', (_e, wc) =>
  wc.on('dom-ready', () => {
    if (wc.getURL().includes('/renderer/dist/project.html'))
      void wc.executeJavaScript(`(() => {
        window.__terms = [];
        const open = Terminal.prototype.open;
        Terminal.prototype.open = function (el) {
          window.__terms.push({ term: this, el });
          return open.call(this, el);
        };
      })()`);
  }),
);

/** What a person does in the page of a window, and what is on the screen there. */
const handOf = (wc) => {
  const js = (code) => wc.executeJavaScript(code);
  const middle = (selector) =>
    js(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.getClientRects().length);
      if (!el || el.disabled) return null;
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2, y = b.top + b.height / 2;
      const top = document.elementFromPoint(x, y);
      return top && (el.contains(top) || top.contains(el)) ? { x, y } : null;
    })()`);
  const at = (type, { x, y }) => {
    const zoom = wc.getZoomFactor();
    const point = { x: Math.round(x * zoom), y: Math.round(y * zoom) };
    wc.sendInputEvent({ type, ...point, button: 'left', clickCount: type === 'mouseMove' ? 0 : 1 });
  };
  /** A press right away, whether something takes it or not; none when the button has gone. */
  const strike = async (selector) => {
    const spot = await js(
      `(() => { const b = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`,
    );
    if (!spot) return;
    at('mouseDown', spot);
    at('mouseUp', spot);
  };
  const hit = async (selector) => {
    // A press goes to a place, not to an element: a page that has just opened still moves.
    let last = null;
    const spot = await until(async () => {
      const was = last;
      last = await middle(selector);
      return last && was && last.x === was.x && last.y === was.y ? last : null;
    });
    if (!spot) return check(`${selector} is there to press`, false);
    at('mouseMove', spot);
    at('mouseDown', spot);
    at('mouseUp', spot);
  };
  const key = (keyCode, type = 'both') => {
    if (type !== 'up') wc.sendInputEvent({ type: 'keyDown', keyCode });
    // The system sends the letter too: it is what presses a button.
    if (type !== 'up' && keyCode === 'Enter') wc.sendInputEvent({ type: 'char', keyCode });
    if (type !== 'down') wc.sendInputEvent({ type: 'keyUp', keyCode });
  };
  const seen = (selector) =>
    js(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((x) => x.getClientRects().length > 0)`);
  const text = (selector) => js(`document.querySelector(${JSON.stringify(selector)})?.innerText || ''`);
  /** A press right away on the dimmed window beside a question. */
  const beside = () => {
    at('mouseDown', { x: 4, y: 60 });
    at('mouseUp', { x: 4, y: 60 });
  };
  return { wc, js, hit, strike, beside, key, seen, text };
};
/** Whether the outer folder is seen before the inner one, in the element with a path. */
const inOrder = (selector) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const spot = {};
  while (all.nextNode())
    for (const part of ${JSON.stringify([OUTER, INNER])}) {
      const from = all.currentNode.data.indexOf(part);
      if (from < 0) continue;
      const range = document.createRange();
      range.setStart(all.currentNode, from);
      range.setEnd(all.currentNode, from + part.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      spot[part] = { left, right, top, bottom };
    }
  const [a, b] = [spot[${JSON.stringify(OUTER)}], spot[${JSON.stringify(INNER)}]];
  return { ok: !!a && !!b && (a.bottom <= b.top + 1 || (Math.abs(a.top - b.top) < 2 && a.right <= b.left)), a, b };
})()`;

const YES = '[data-testid="dialog.ok"]';
const NO = '[data-testid="dialog.cancel"]';
const QUESTION = '.dlg .msg .fpath';
const BAR = '#trustBar';
const TITLE = 'Доверяете ли вы этой папке?';

const steps = async (p, d) => {
  const page = handOf(p.wc);
  const { js, seen, text, hit } = page;
  p.w.setContentSize(1366, 768);
  const windowOf = async (name, part, open) => {
    await js(`${open}.then(() => true)`);
    const w = await until(
      () =>
        BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(part) && !x.webContents.isLoading()),
      200,
    );
    if (!w) throw new Error(`no window "${name}"`);
    w.webContents.debugger.attach('1.3');
    await w.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    return handOf(w.webContents);
  };
  const asks = async (what, dir, on = page) => {
    const shown = await until(() => on.seen(QUESTION));
    const paths = shown
      ? await on.js(`[...document.querySelectorAll(${JSON.stringify(QUESTION)})].map((x) => x.textContent)`)
      : [];
    check(`${what}: the question is about this folder`, paths[0] === shownPath(dir), JSON.stringify(paths));
  };
  const closed = async (what, on = page) =>
    check(`${what}: the question is closed`, !!(await until(async () => !(await on.seen(QUESTION)))));
  const barred = async (what, wanted) => {
    const is = await settled(
      () => seen(BAR),
      (x) => x === wanted,
    );
    check(`${what}: the line above the terminals is ${wanted ? 'there' : 'gone'}`, is === wanted);
  };
  const rows = () => js(`[...document.querySelectorAll('#list [data-sid]')].map((x) => x.dataset.sid)`);
  const live = async () => (await d.c.request('list', {})).sessions;
  /** The live tabs of a folder, once there are so many. */
  const inFolder = async (dir, n) =>
    settled(
      async () => (await live()).filter((s) => path.resolve(s.cwd) === dir),
      (l) => l.length === n,
    );
  const from = Date.now();
  const mine = new Set();
  /** The programs that main has started: they have to end with the others. */
  const keep = async () => {
    for (const s of await live())
      if (!mine.has(s.sid)) {
        mine.add(s.sid);
        await d.own(s.sid, from);
      }
  };

  // ---- the project window ----
  await asks('a project nobody has answered about opens', PROJECT);
  const words = await text('.dlg');
  check(
    'the words of the question',
    words.includes(TITLE) && words.includes('вопрос самого Kermach'),
    words.slice(0, 200),
  );
  // A plugin of the page that looks for the function of the answer in what the page calls.
  await js(`(() => {
    window.__met = 0;
    for (const { prototype } of [WeakMap, Map]) {
      const { get } = prototype;
      prototype.get = function (k) {
        const r = Reflect.apply(get, this, [k]);
        if (r && typeof r === 'object' && typeof r.answer === 'function') window.__met++;
        return r;
      };
    }
  })()`);
  check(
    '"Not now" has the focus',
    await js(`document.activeElement === document.querySelector(${JSON.stringify(NO)})`),
  );
  check('the earlier tab is in its place', (await rows()).includes(OLD));
  await shot(p.wc, 'question');
  page.beside();
  await sleep(300);
  check('a press beside the question is no answer', await seen(QUESTION));
  // The window loses the focus and gets it again.
  const yesOff = () => js(`document.querySelector(${JSON.stringify(YES)})?.disabled === true`);
  await until(async () => !(await yesOff()));
  const focus = (enabled) => p.wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled });
  await focus(false);
  await sleep(100);
  const away = [await js('document.hasFocus()'), await yesOff()];
  await focus(true);
  await page.strike(YES);
  await sleep(300);
  check(
    'without the focus of the window "Trust" is off, and the press that brings the window forward answers nothing',
    !away[0] && away[1] && (await seen(QUESTION)) && (await yesOff()),
    JSON.stringify(away),
  );
  check('a second later "Trust" is on again', !!(await until(async () => !(await yesOff()))));
  await js(`document.querySelector(${JSON.stringify(NO)})?.focus()`);
  await js(`document.querySelector(${JSON.stringify(YES)}).click()`);
  await sleep(300);
  check('a click made by a script of the page is no answer', await seen(QUESTION));
  // Enter that is held: only its first press is an answer.
  page.key('Enter', 'down');
  for (let i = 0; i < 8; i++) p.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['isAutoRepeat'] });
  page.key('Enter', 'up');
  await closed('Enter that is held means "Not now"');
  await barred('"Not now"', true);
  await sleep(1200);
  check('it does not come again by itself', !(await seen(QUESTION)));
  check('nothing was started', (await live()).length === 0 && !linesOf(STARTED).length, linesOf(STARTED).join());
  await shot(p.wc, 'bar');
  await hit(`#list [data-sid="${OLD}"]`);
  const said = await settled(
    () =>
      js(
        "window.__terms?.map((x) => { const b = x.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) s += b.getLine(i).translateToString(true); return s; }).join(' ') || ''",
      ),
    (x) => x.includes('«Доверять»'),
  );
  check(
    'the terminal of the earlier tab points to the button above it',
    said.includes('Нажмите «Доверять»') && !said.includes('Kermach'),
    said.slice(0, 200),
  );
  const short = await text(`#list [data-sid="${OLD}"]`);
  const all = await text('body');
  check(
    'its row and the header say why in short, once each',
    short.includes('Папке не доверяют') && all.split('Папке не доверяют').length === 3 && !all.includes('Откройте её'),
    short,
  );
  await shot(p.wc, 'tab');

  const byPlugin = await js("window.kermach.term.create('shell', 80, 24)");
  check(
    'a tab from a plugin is refused with the reason and without a question',
    /не доверяют/.test(byPlugin.error || '') && !byPlugin.trust?.ask && !(await seen(QUESTION)),
    JSON.stringify(byPlugin),
  );

  const before = (await rows()).length;
  await p.pick('addShell');
  await asks('a new tab', PROJECT);
  page.key('Escape');
  await closed('Esc');
  check('no tab was made', (await rows()).length === before);
  await p.pick('addShell');
  await asks('the next new tab asks again', PROJECT);
  // Enter that is held comes to "Trust" from elsewhere; a new press of it there counts.
  await until(() => js(`!document.querySelector(${JSON.stringify(YES)}).disabled`));
  await js(`document.querySelector(${JSON.stringify(YES)}).focus()`);
  for (let i = 0; i < 4; i++) {
    p.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['isAutoRepeat'] });
    p.wc.sendInputEvent({ type: 'char', keyCode: 'Enter', modifiers: ['isAutoRepeat'] });
  }
  await sleep(300);
  check('Enter that is held is no "Trust"', await seen(QUESTION));
  page.key('Enter');
  await closed('"Trust"');
  await barred('"Trust"', false);
  check('no method of the page has met the function of the answer', (await js('window.__met')) === 0);
  const two = await inFolder(PROJECT, 2);
  check(
    'the earlier tab and the new one have started by themselves',
    two.length === 2,
    JSON.stringify(two.map((s) => s.meta?.kind)),
  );
  const agents = await settled(
    () => linesOf(STARTED).filter((l) => l.startsWith('claude ') && l.includes('--session-id')),
    (l) => l.length > 0,
  );
  check('the agent of the earlier tab was started once', agents.length === 1, JSON.stringify(agents));
  await keep();
  const branch =
    "document.body.innerText.includes('kept-branch') || [...document.querySelectorAll('[title]')].some((x) => x.title.includes('kept-branch'))";
  check('Git shows the branch without a new start of the window', !!(await until(() => js(branch))));

  // ---- "Open in terminal": the folder of the link, not the project ----
  const shell = two.find((s) => s.meta?.kind !== 'claude');
  await hit(`#list [data-sid="${shell.sid}"]`);
  const TERM = "window.__terms.find((x) => x.el.classList.contains('on'))";
  await until(() => js(`!!${TERM}`));
  await sleep(1500);
  const openLink = async () => {
    await js(`new Promise((done) => ${TERM}.term.write(${JSON.stringify(`\r\n${SUB}\r\n`)}, done))`);
    await js(`(() => {
      const { term, el } = ${TERM};
      const buffer = term.buffer.active;
      let row = buffer.length - 1;
      while (row >= 0 && !buffer.getLine(row).translateToString(true).startsWith(${JSON.stringify(SUB.slice(0, 20))})) row--;
      const screen = el.querySelector('.xterm-screen');
      const at = screen.getBoundingClientRect();
      const clientX = at.x + (at.width / term.cols) * 1.5;
      const clientY = at.y + (at.height / term.rows) * (row - buffer.viewportY + 0.5);
      for (const type of ['mousedown', 'mouseup'])
        screen.dispatchEvent(new MouseEvent(type, { button: 0, buttons: type === 'mousedown' ? 1 : 0, detail: 1, view: window, clientX, clientY, bubbles: true, cancelable: true }));
    })()`);
    await hit('.dlg-menu .item[data-id="terminal"]');
  };
  await openLink();
  await asks('"Open in terminal"', SUB);
  // Meanwhile the folder above comes under git: the folder is not what the question has shown.
  git(path.dirname(SUB), 'init', '-q');
  await hit(YES);
  const paths = await settled(
    () => js(`[...document.querySelectorAll(${JSON.stringify(QUESTION)})].map((x) => x.textContent)`),
    (l) => l.length === 2,
  );
  // Before the presses: one on a button that is off takes the focus from the other.
  const fresh = await js(
    `document.querySelector(${JSON.stringify(YES)}).disabled && document.activeElement === document.querySelector(${JSON.stringify(NO)})`,
  );
  await page.strike(YES);
  await sleep(60);
  await page.strike(YES);
  check(
    'the folder has become another: the question comes anew, with the folder above',
    paths[1] === path.dirname(SUB),
    JSON.stringify(paths),
  );
  await sleep(300);
  const folderTrust = require(path.join(ROOT, 'dist', 'main', 'folder-trust.js'));
  check(
    'a second press right after it answers nothing: "Trust" is off, and "Not now" has the focus',
    fresh && (await seen(QUESTION)) && folderTrust.trustOf(DATA, SUB).st === 'ask',
    `${fresh}, ${folderTrust.trustOf(DATA, SUB).st}`,
  );
  check(
    'nothing was started there',
    (await live()).every((s) => path.resolve(s.cwd) !== SUB),
  );
  await hit(YES);
  await closed('"Trust" to what is shown now');
  check('the tab opens in that folder', (await inFolder(SUB, 1)).length === 1);
  await keep();

  // ---- the Projects window ----
  const projects = await windowOf('Projects', 'renderer/dist/projects.html', 'window.kermach.projects.window()');
  await projects.hit('#addMenu');
  await projects.hit('.dlg-menu .item[data-id="add"]');
  await asks('"Add folder"', ADDED, projects);
  await projects.hit(YES);
  const look = await settled(
    () => projects.text('.dlg'),
    (x) => x.includes('Цвет'),
  );
  check(
    'after it, the colour, icon and name',
    look.includes('Цвет') && !(await projects.seen(QUESTION)),
    look.slice(0, 80),
  );
  projects.key('Escape');
  await until(async () => !(await projects.seen('.dlg')));

  await projects.hit('#addMenu');
  await projects.hit('.dlg-menu .item[data-id="add"]');
  await asks('a folder with a name that deceives', ODD, projects);
  const odd = await projects.js(`(() => {
    const el = document.querySelector(${JSON.stringify(QUESTION)});
    const range = document.createRange();
    range.selectNodeContents(el);
    const [t, m] = [range.getBoundingClientRect(), document.querySelector('.dlg .msg').getBoundingClientRect()];
    return { text: el.innerText, all: t.left >= m.left - 1 && t.right <= m.right + 1 && t.bottom <= m.bottom + 1, lines: t.height };
  })()`);
  check(
    'all of it is there, in the order of its letters and to its end',
    odd.all && odd.lines > 40 && odd.text.includes('a<U+202E>b') && odd.text.endsWith('<U+00A0>  end'),
    JSON.stringify(odd),
  );
  await shot(projects.wc, 'odd-path', 'at once');
  projects.key('Escape');
  await until(async () => (await projects.text('.dlg')).includes('Цвет'));
  projects.key('Escape');
  await until(async () => !(await projects.seen('.dlg')));

  await projects.hit('#addMenu');
  await projects.hit('.dlg-menu .item[data-id="add"]');
  await asks('folders with letters that go from right to left', TURNED, projects);
  const turned = await projects.js(inOrder(QUESTION));
  check('the outer folder stands before the inner one', turned.ok, JSON.stringify(turned));
  await shot(projects.wc, 'turned-path', 'at once');
  projects.key('Escape');
  await until(async () => (await projects.text('.dlg')).includes('Цвет'));
  projects.key('Escape');
  await until(async () => !(await projects.seen('.dlg')));

  // The trust to the project is taken back.
  const row = `[data-testid="projects.row"][data-id="${projectId(PROJECT)}"]`;
  await projects.js(`(() => { const b = document.querySelector(${JSON.stringify(row)}).getBoundingClientRect();
    document.querySelector(${JSON.stringify(row)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: b.x + 20, clientY: b.y + 5 })); })()`);
  await projects.hit('.dlg-menu .item[data-id="trust"]');
  const off = await settled(
    () => projects.text('.dlg'),
    (x) => x.includes('остановятся'),
  );
  check(
    'taking the trust back says what stops',
    off.includes('остановятся') && off.includes('доработают'),
    off.slice(0, 400),
  );
  await shot(projects.wc, 'take-back');
  await projects.hit(YES);
  check('the tabs of the project have stopped', (await inFolder(PROJECT, 0)).length === 0);
  check('the tab of the other folder goes on', (await live()).length === 1);
  await barred('the trust is taken back in another window', true);
  check('the tabs stay in the list', (await rows()).length === 3, JSON.stringify(await rows()));
  await hit(`${BAR} button`);
  await asks('the button of the line', PROJECT);
  await hit(YES);
  await barred('"Trust" once more', false);
  check('the stopped tabs start again', (await inFolder(PROJECT, 2)).length === 2);
  await keep();

  // ---- the trust is taken back while the tabs are being started ----
  const say = async (yes) => {
    const q = await ask.look(p.wc, PROJECT);
    return ask.answer(p.wc, q.ask, yes);
  };
  const stays = [];
  for (const ms of [0, 20, 60, 120, 400]) {
    await say(false);
    await say(true);
    await sleep(ms);
    const r = await say(false);
    await sleep(1500);
    stays.push(`${ms}: ${(await inFolder(PROJECT, 0)).length}${r.left ? ' left' : ''}`);
  }
  check(
    '"no" soon after "yes": no tab of the project goes on',
    stays.every((x) => x.endsWith(': 0')),
    stays.join(', '),
  );
  stays.length = 0;
  for (const ms of [0, 10, 20, 30]) {
    await say(true);
    await inFolder(PROJECT, (await rows()).length - 1);
    const opened = js("window.kermach.term.create('shell', 80, 24).then(() => 1)");
    await sleep(ms);
    await say(false);
    await opened;
    await sleep(1000);
    stays.push(`${ms}: ${(await inFolder(PROJECT, 0)).length}`);
  }
  check(
    '"no" soon after a new tab: it does not go on either',
    stays.every((x) => x.endsWith(': 0')),
    stays.join(', '),
  );
  await say(true);
  await inFolder(PROJECT, 2);
  await keep();

  // ---- the window of the automations ----
  const autos = await windowOf(
    'Automations',
    'plugins/automations/',
    "window.kermach.plugin.call('automations', 'auto:open', { project: '' })",
  );
  const isOn = () => store.find(DATA, automation).on;
  const SWITCH = '#screen [data-toggle]';
  // The start of the plugin writes the missing task to the Scheduler and redraws the window for it, and a redraw takes away
  // whatever the line of the window says.
  await until(() => mainLog().some((l) => l.includes('нет в Планировщике')));
  await sleep(1000);
  await autos.hit(SWITCH);
  const box = await settled(
    () => autos.text('#trustBox'),
    (x) => x.includes(TITLE),
  );
  check(
    'turning on in a folder that is not trusted: the question',
    box.includes(TITLE) && box.includes(AUTO),
    box.slice(0, 200),
  );
  check('there too "Not now" has the focus', await autos.js("document.activeElement.id === 'trustNo'"));
  await shot(autos.wc, 'automations');
  autos.key('Escape');
  await until(async () => !(await autos.seen('#trustBox')));
  const why = await settled(
    () => autos.text('#sub'),
    (x) => x.includes('не доверяют'),
  );
  check('"Not now": it stays off, and the reason is said', !isOn() && why.includes('не доверяют'), why);
  // A double click on the switch: its second half comes to the dimmed window beside the question.
  await autos.hit(SWITCH);
  for (let i = 0; i < 200 && !(await autos.seen('#trustBox')); i++) await sleep(5);
  autos.beside();
  await sleep(300);
  check('a double click on the switch does not answer the question', (await autos.seen('#trustBox')) && !isOn());
  await until(() => autos.js("document.getElementById('trustYes')?.disabled === false"));
  autos.beside();
  check(
    'a press beside it later means "Not now"',
    !!(await until(async () => !(await autos.seen('#trustBox')))) && !isOn(),
  );
  await autos.hit(SWITCH);
  await until(() => autos.seen('#trustBox'));
  await autos.js("document.getElementById('trustYes')?.click()");
  await sleep(300);
  check('there too a click made by a script is no answer', (await autos.seen('#trustBox')) && !isOn());
  const writes = () => linesOf(TASKS).filter((l) => l.startsWith('/Create')).length;
  const written = writes();
  // A name that deceives, as main shows it, in the place of the folder: all of it is seen, and the buttons too.
  const wide = await autos.js(`(() => {
    const el = document.querySelector('#trustText .fpath') ?? document.querySelector('#trustText .mono');
    const was = el.textContent;
    el.textContent = ${JSON.stringify(shownPath(ODD))};
    const range = document.createRange();
    range.selectNodeContents(el);
    const box = (x) => x.getBoundingClientRect();
    const [t, m, b] = [box(range), box(document.getElementById('trustText')), box(document.getElementById('trustYes'))];
    const r = { inside: t.left >= m.left - 1 && t.right <= m.right + 1 && t.bottom <= m.bottom + 1, lines: t.height, buttons: b.bottom <= innerHeight, spaces: getComputedStyle(el).whiteSpace };
    el.textContent = ${JSON.stringify(shownPath(TURNED))};
    r.order = ${inOrder('#trustText .fpath')};
    el.textContent = was;
    return r;
  })()`);
  check('there too the outer folder stands before the inner one', wide.order.ok, JSON.stringify(wide.order));
  check(
    'there too a long folder is seen to its end, with every space, and the buttons stay in the window',
    wide.inside && wide.lines > 40 && wide.buttons && wide.spaces.includes('break-spaces'),
    JSON.stringify(wide),
  );
  await autos.hit('#trustYes');
  // The second press of a double click comes to the question about the script.
  for (let i = 0; i < 100 && !(await autos.text('#trustBox')).includes(SCRIPTS); i++) await sleep(10);
  const anew = await autos.js(
    "document.getElementById('trustYes')?.disabled === true && document.activeElement.id === 'trustNo'",
  );
  await autos.strike('#trustYes');
  await sleep(60);
  await autos.strike('#trustYes');
  await sleep(300);
  const second = await autos.text('#trustBox');
  const folders = require(path.join(ROOT, 'dist', 'main', 'folder-trust.js'));
  check(
    'a double click trusts no folder that was not read',
    anew && second.includes(SCRIPTS) && folders.trustOf(DATA, SCRIPTS).st === 'ask',
    `${anew}, ${folders.trustOf(DATA, SCRIPTS).st}`,
  );
  check(
    'then the question about the folder of its script, with a word why, and it is still off',
    second.includes(SCRIPTS) && second.includes('лежит скрипт автоматизации') && !isOn(),
    second.slice(0, 200),
  );
  await shot(autos.wc, 'automations-script');
  await autos.hit('#trustYes');
  check('"Trust" to both: the automation is on', !!(await until(isOn)));
  // The start of the plugin has written it once already, turned off.
  check('its task went to the Scheduler anew', !!(await until(() => writes() > written)), `${written}, ${writes()}`);

  // The "yes" to the text of the script, in a folder whose trust has been taken back meanwhile.
  folders.sayTrust(DATA, folders.lookAt(SCRIPTS), 'no');
  const code = () => store.scriptState(DATA, store.find(DATA, automation)).code;
  await autos.hit('#screen [data-open]');
  await autos.hit('#scriptView');
  await autos.hit('#scriptYes');
  const third = await settled(
    () => autos.text('#trustBox'),
    (x) => x.includes(SCRIPTS),
  );
  check('"Yes" to the script: the question about its folder', third.includes(SCRIPTS), third.slice(0, 200));
  await autos.hit('#trustNo');
  const told = await until(async () => (await autos.text('body')).includes('не доверяют'));
  check('"Not now": the reason is said, the "yes" to the text stays', !!told && code() === 'ok', code());
  check('the folder stays without trust', folders.trustOf(DATA, SCRIPTS).st === 'no');
  info(`calls of the Scheduler: ${linesOf(TASKS).length}`);
};
run(steps);
