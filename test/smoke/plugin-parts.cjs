// The built-in parts of the project window that no check drew on the new page (Migration 05 S8): "Stream scene" (off by
// default), and what Credits, Limits, Git and the words of Program translation draw. What EXPECTED says is what the legacy
// page of 1.3.0 said, at the places Termius Dark has for it; the words of the bottom line are those of plan 1.5.0 §4.4. They
// also ask how that line works: the order of its parts on the screen, its keys, its hints, and what goes with less room.
// Usage: by test/smoke/run-pages.cjs (SMOKE_ONLY=parts); env as in browser-views.cjs.
'use strict';
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { execFileSync } = require('child_process');

// A home of the run: the plugins read conversations and credentials under it, and with those they would go to the network.
// Its two folders of the user are where Windows looks for them under a profile: else PowerShell writes its cache into the
// current folder, the copy of the repository.
const HOME = path.join(String(process.env.SMOKE_TEMP), 'home');
for (const [name, dir] of Object.entries({
  USERPROFILE: HOME,
  HOME,
  APPDATA: path.join(HOME, 'AppData', 'Roaming'),
  LOCALAPPDATA: path.join(HOME, 'AppData', 'Local'),
})) {
  fs.mkdirSync(dir, { recursive: true });
  process.env[name] = dir;
}
for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'KERMACH_HISTORY_ROOTS']) delete process.env[name];

const { check, sleep, until, settled, run, DATA, PROJECT } = require('./browser-common.cjs');

// The kind "claude" is started from the PATH: a stand-in, never the real one.
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
process.env.PATH = `${BIN}${path.delimiter}${process.env.PATH}`;

/** What main tried to reach outside this computer. */
const outside = [];
const local = (host) => !host || ['127.0.0.1', 'localhost', '::1'].includes(String(host));
const connect = Reflect.get(net.Socket.prototype, 'connect');
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = first && typeof first === 'object' ? first.host : typeof args[1] === 'string' ? args[1] : '';
  if (!local(host)) {
    outside.push(String(host));
    throw new Error(`the check lets nothing out: ${host}`);
  }
  return connect.apply(this, args);
};

// The stream scene has a fixed port, and the Kermach of a person may hold it: a free one that the system gives (never one
// below its range of such ports, 49152 and on).
const PORT = Number(
  execFileSync(
    process.execPath,
    [
      '-e',
      "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})",
    ],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true },
  ),
);
const settingsFile = path.join(DATA, 'settings.json');
fs.writeFileSync(
  settingsFile,
  JSON.stringify({
    ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')),
    pluginSettings: { stream: { port: PORT } },
  }),
);

// The project of the run is a repository with a commit and a change: Git has something to draw.
const repo = (...args) =>
  execFileSync('git', ['-c', 'user.name=check', '-c', 'user.email=check@localhost', ...args], {
    cwd: PROJECT,
    stdio: 'ignore',
    windowsHide: true,
  });
if (!fs.existsSync(path.join(PROJECT, '.git'))) {
  repo('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(PROJECT, 'kept.txt'), 'one\n');
  repo('add', 'kept.txt');
  repo('commit', '-q', '-m', 'the first one');
  fs.writeFileSync(path.join(PROJECT, 'kept.txt'), 'one\ntwo\n');
}

// Git is started only in a folder the person has answered for.
require('../trusted.cjs').trustFolders(DATA, PROJECT);

/** The status of what the address answers, or why it did not. */
const ask = (url) =>
  new Promise((resolve) => {
    const req = http.get(url, { timeout: 3000 }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, html: /<html|<!doctype/i.test(body) }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ error: e.code || e.message }));
  });

/**
 * In the page: of each part, `null` when it is not there, `unseen`, or the words seen in it with `N` for each number; the
 * parts seen at the right and at the bottom left, in their order; how many styles of the scene there are.
 */
const DRAWN = `(() => {
  const seen = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const got = {};
  for (const id of ['stream', 'stream-panel', 'credits', 'credits-panel', 'limits', 'limits-continue', 'limits-dlg', 'git', 'git-panel']) {
    const el = document.getElementById('plugin-' + id);
    got[id] = !el ? null : !seen(el) ? 'unseen' : el.innerText.replace(/\\s+/g, ' ').trim().replace(/\\d+/g, 'N');
  }
  for (const id of ['right', 'sideFoot']) {
    got[id] = [...document.getElementById(id).children].filter(seen).map((c) => c.id.replace('plugin-', '')).join(' ');
  }
  got.styles = [...document.querySelectorAll('style')].filter((s) => s.textContent.includes('#plugin-stream-panel {')).length;
  return got;
})()`;

/** The words of the menu under "..." of the right panel, without the scene. */
const MORE = { ru: 'Кредиты, Промпты', uk: 'Кредити, Промпти', en: 'Credits, Prompts', de: 'Guthaben, Prompts' };
const SCENE =
  'Сцена стрима Выбор проекта http://N.N.N.N:N/ Копировать У этого проекта пока нет доски, поэтому своего адреса у него нет.';
/** The parts with their words in Russian and nothing opened; a text that ends with `…` is the beginning of the words. */
const PLAIN = {
  stream: null,
  'stream-panel': null,
  credits: 'unseen',
  'credits-panel': null,
  limits: 'Claude нет данных',
  'limits-continue': 'unseen',
  'limits-dlg': null,
  git: 'main, N изменённый файл',
  'git-panel': 'unseen',
  right: '',
  sideFoot: '',
  styles: 0,
};
const on = (over) => ({ ...PLAIN, stream: 'unseen', 'stream-panel': 'unseen', styles: 1, ...over });
const open = (over) => on({ 'stream-panel': SCENE, ...over });
// The history was opened last, and its panel stays.
const later = (over) => ({ ...PLAIN, right: 'history-panel', ...over });
const CREDITS =
  'Кредиты · project Запустить очередь Добавить задание Потрачено за месяц $N,N по журналу Kermach, ходов: N…';
const LIMITS_DIALOG =
  'Продолжать после сброса лимита Агент упёрся в лимит подписки — через N секунд после сброса программа сама напишет ему это сообщение, один раз. Работает во вкладках Claude и Codex, пока окно проекта открыто. Ничего не отправит, если агент работает, ждёт ответа или в поле ввода есть текст. Включить Текст сообщения Закрыть';
const wordsOf = (panel, limits, git) => later({ 'credits-panel': panel, limits, git });
const EXPECTED = {
  off: PLAIN,
  on: on({}),
  'the right panel': on({ right: 'roadmap-panel' }),
  open: open({ right: 'roadmap-panel stream-panel' }),
  closed: on({ right: 'roadmap-panel' }),
  'scene then history': open({ right: 'roadmap-panel history-panel stream-panel' }),
  'history alone': on({ right: 'history-panel' }),
  'history then scene': open({ right: 'history-panel stream-panel' }),
  'turned off': later({}),
  'on again': on({ right: 'history-panel' }),
  parts: later({}),
  'credits open': later({ 'credits-panel': CREDITS }),
  'git open': later({
    'credits-panel': CREDITS,
    'git-panel':
      'Ветка main +N −N Изменения · N Коммиты Точки возврата M kept.txt +N −N Щелчок по файлу — вкладка «Изменения: имя»',
    right: 'git-panel history-panel',
  }),
  'limits dialog': later({ 'credits-panel': CREDITS, 'limits-dlg': LIMITS_DIALOG }),
  'limits closed': later({ 'credits-panel': CREDITS }),
  'words uk': wordsOf(
    'Кредити · project Запустити чергу Додати завдання…',
    'Claude немає даних',
    'main, N змінений файл',
  ),
  'words en': wordsOf('Credits · project Run queue Add job…', 'Claude no data', 'main, N changed file'),
  'words de': wordsOf(
    'Guthaben · project Warteschlange starten Aufgabe hinzufügen…',
    'Claude keine Daten',
    'main, N geänderte Datei',
  ),
  'words ru': later({ 'credits-panel': CREDITS }),
};

/** The parts of the bottom line that are seen, from the left to the right. */
const LINE = `(() => {
  const x = (c) => c.getBoundingClientRect().left;
  return [...document.getElementById('bottom').children].filter((c) => c.getClientRects().length).sort((a, z) => x(a) - x(z)).map((c) => c.id).join(' ');
})()`;
/** The order of all of them, whoever came first: the page, Git or Limits (the page waits 500 ms for its plugins, t277). */
const ORDER = ['needYou', 'plugin-git', 'plugin-limits-continue', 'cacheLeft', 'plugin-limits'];
/** What the line is doing: the part of the keyboard, the parts Tab stops at, the hint, the step of less room. */
const AT_WORK = `(() => {
  const line = document.getElementById('bottom');
  const tip = document.getElementById('bottomTip');
  const here = document.activeElement;
  const box = line.getBoundingClientRect();
  const of = (e) => e.id || e.dataset.key || e.className;
  return {
    here: line.contains(here) ? of(here) : '',
    stops: [...line.querySelectorAll('[tabindex="0"]')].map(of).join(' '),
    named: line.contains(here) && here.getAttribute('aria-label') === here.dataset.tip,
    tip: tip.hidden ? '' : tip.textContent,
    over: tip.hidden || (tip.getBoundingClientRect().bottom <= box.top && tip.getBoundingClientRect().right <= box.right),
    room: line.dataset.room,
    bars: [...line.querySelectorAll('.lbar')].filter((b) => b.getClientRects().length).length,
    names: [...line.querySelectorAll('.who')].filter((b) => b.getClientRects().length).map((b) => b.textContent).join(' '),
    icons: [...line.querySelectorAll('.pic')].filter((b) => b.getClientRects().length).length,
    cut: (() => { const w = document.querySelector('#plugin-git span'); return w.scrollWidth > w.clientWidth; })(),
    fits: [...line.children].every((c) => !c.getClientRects().length || c.getBoundingClientRect().right <= box.right),
  };
})()`;

const LIMITS_MENU = 'Агент этой вкладки, Все агенты, Продолжать после сброса лимита…';

/** The parts of `got` that are not as `want` says. */
const differ = (got, want) =>
  Object.keys(want).filter((k) => {
    const w = want[k];
    if (typeof w === 'string' && w.endsWith('…')) return !String(got[k]).startsWith(w.slice(0, -1));
    return got[k] !== w;
  });

const steps = async (p, d) => {
  const { js, hit, wc } = p;
  const set = (patch) => js(`window.kermach.settings.set(${JSON.stringify(patch)}).then(() => true)`);
  /** What is drawn is what EXPECTED has under this name, once the page is done with the step. */
  const drawn = async (name) => {
    const want = EXPECTED[name];
    const got = await settled(
      () => js(DRAWN),
      (x) => !differ(x, want).length,
    );
    const wrong = differ(got, want);
    check(
      `drawn: ${name}`,
      !wrong.length,
      wrong.map((k) => `${k} is ${JSON.stringify(got[k])}, not ${JSON.stringify(want[k])}`).join('; '),
    );
  };
  const panelSeen = () => js("!!document.getElementById('plugin-stream-panel')?.getClientRects().length");
  const address = () => js("document.querySelector('#plugin-stream-panel .su')?.textContent || ''");

  /** Git and the limits are always there, `own` names the parts of the page that must be seen beside them. */
  const order = async (name, own) => {
    const want = ORDER.filter((id) => ['plugin-git', 'plugin-limits', ...own].includes(id)).join(' ');
    const got = await settled(
      () => js(LINE),
      (x) => x === want,
    );
    check(`the order of the bottom line: ${name}`, got === want, `on the screen: ${got}`);
  };
  const look = async (ui) => {
    await set({ ui });
    await until(() => js(`document.documentElement.dataset.ui === ${JSON.stringify(ui)}`));
    await sleep(500);
  };
  const inBothLooks = async (name, own) => {
    for (const ui of ['kermach', 'termius']) {
      await look(ui);
      await order(`${name}, ${ui}`, own);
    }
  };

  const ITEMS = "[...document.querySelectorAll('.dlg-menu .item')]";
  const words = () => js(`${ITEMS}.map((e) => e.textContent.trim()).join(', ')`);
  /** The menu under the "..." of the right panel, opened with the mouse: its words. */
  const more = async () => {
    await until(() => js("!!document.querySelector('#rtabs [data-act=more]')?.offsetParent"));
    await sleep(500);
    if (!(await hit('#rtabs [data-act=more]'))) return '';
    await until(() => js(`${ITEMS}.length > 0`));
    return words();
  };
  /** A press of the mouse on an item of that menu. */
  const pick = async (text) => {
    await js(`${ITEMS}.find((e) => e.textContent.includes(${JSON.stringify(text)}))?.setAttribute('data-check', 'it')`);
    return hit('.dlg-menu .item[data-check=it]');
  };

  await sleep(1500);
  await inBothLooks('a window with no tab', []);

  // ---- the scene ----
  await drawn('off');
  check('off: nothing answers on the port', !!(await ask(`http://127.0.0.1:${PORT}/`)).error);

  await set({ plugins: { stream: true } });
  await drawn('on');
  // The rows of the column are not on the screen: the scene is under the "..." of the right panel, which is there only while
  // a panel is open.
  await p.press('#rightShow');
  await drawn('the right panel');
  check('the menu under "..."', (await more()) === `${MORE.ru}, Сцена стрима`, await words());
  check('a press of the mouse on the scene in the menu', await pick('Сцена стрима'));
  await drawn('open');
  const url = await address();
  check('the panel has the address of the port of the run', url === `http://127.0.0.1:${PORT}/`, url);
  const answered = await ask(url);
  check('the server answers at the address', answered.status === 200 && answered.html, JSON.stringify(answered));

  check('a press of the mouse on the cross', await hit('#plugin-stream-panel .sx'));
  await drawn('closed');

  // The order of the panels at the right with another one open: the history, first after the scene, then before it.
  await more();
  await pick('Сцена стрима');
  await until(panelSeen);
  await p.press('#plugin-history');
  await drawn('scene then history');
  check('a press of the mouse on the tab "History"', await hit('#rtabs [data-op=plugin-history]'));
  await drawn('history alone');
  await sleep(1000);
  await more();
  await pick('Сцена стрима');
  await drawn('history then scene');

  await set({ plugins: { stream: false } });
  await drawn('turned off');
  const refused = await until(async () => (await ask(url)).error);
  check('turned off with the panel open: the server is closed', !!refused, String(refused));
  await set({ plugins: { stream: true } });
  await drawn('on again');
  const back = await ask(url);
  check('on again: the server answers at the same address', back.status === 200, JSON.stringify(back));
  await set({ plugins: { stream: false } });
  await until(async () => (await ask(url)).error);

  // ---- Credits, Limits, Git ----
  await sleep(1000);
  await drawn('parts');
  await more();
  check('a press of the mouse on Credits in the menu', await pick('Кредиты'));
  await drawn('credits open');
  check('a press on Git', await hit('#plugin-git'));
  await drawn('git open');
  await hit('#plugin-git');
  await sleep(500);
  // The window of the limits is opened from the menu of the limits. Nothing is turned on.
  const key = (keyCode) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode });
    wc.sendInputEvent({ type: 'keyUp', keyCode });
  };
  const outsideOfIt = () => {
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 8, y: 8, button: 'left', clickCount: 1 });
  };
  for (const [how, close] of [
    ['Esc', () => key('Escape')],
    ['its button', () => hit('#limitsContinueClose')],
    ['a press outside of it', outsideOfIt],
  ]) {
    check(`a press on the limits, to close by ${String(how)}`, await hit('#plugin-limits .lpart'));
    await until(() => js(`${ITEMS}.length > 0`));
    check('the menu of the limits', (await words()) === LIMITS_MENU, await words());
    check('a press on "Continue after the limit resets…"', await pick('Продолжать после сброса'));
    await drawn('limits dialog');
    const turnedOn = await js("document.getElementById('limitsContinueOn')?.checked");
    check(`the continuing is off in the window, to close by ${String(how)}`, turnedOn === false, String(turnedOn));
    await close();
    await drawn('limits closed');
  }

  // ---- the words of Program translation ----
  for (const lang of ['uk', 'en', 'de', 'ru']) {
    await set({ lang });
    await drawn(`words ${lang}`);
    const told = await more();
    check(`the words of the menu under "..." in ${lang}`, told === MORE[lang], told);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await until(() => js(`${ITEMS}.length === 0`));
    // D-038 (2): the page always names its language, Russian too.
    const named = await js('document.documentElement.lang');
    check(`the language of the page under ${lang}`, named === lang, JSON.stringify(named));
  }

  // ---- the bottom line with tabs ----
  for (const name of ['one', 'two']) await d.tab(name, 'shell');
  await sleep(2000);
  await inBothLooks('two terminals', []);
  // Enter makes the title of the stand-in say "works", the letter `d` "done", as Claude: the cache mark is for those.
  const sid = await d.tab('agent', 'claude', {
    args: [
      '-e',
      "process.stdin.setRawMode(true);process.stdin.on('data',(x)=>{if(String(x).includes('\\r'))process.stdout.write('\\x1b]0;\\u25d0 agent\\x07');if(String(x)==='d')process.stdout.write('\\x1b]0;\\u2733 agent\\x07')});console.log('ready')",
    ],
  });
  await until(() => p.press(`#list .term[data-sid="${sid}"]`));
  await sleep(1000);
  d.c.send('write', { sid, data: '\r' });
  await sleep(1500);
  d.c.send('write', { sid, data: 'd' });
  await until(() => js("!!document.getElementById('cacheLeft')?.getClientRects().length"));
  await inBothLooks('a tab of Claude with the cache mark', ['cacheLeft']);

  // ---- how the line works: the keys, the hints, all agents, less room ----
  const work = (name, want) =>
    settled(
      () => js(AT_WORK),
      (x) => !differ(x, want).length,
    ).then((got) => check(`the bottom line: ${name}`, !differ(got, want).length, JSON.stringify(got)));
  // The focus comes to the line from the end of the page, as with Shift+Tab.
  await js('document.querySelector(\'#bottom [tabindex="0"]\').focus({ focusVisible: true })');
  // The line remembers the part it was left on, the limits pressed above: Home goes to the first one.
  key('Home');
  await work('one stop of Tab, and the hint of the part with the keys', {
    here: 'plugin-git',
    stops: 'plugin-git',
    named: true,
    tip: 'У ветки main нет удалённой ветки\n1 изменённый файл\nНажатие показывает или скрывает изменения',
    over: true,
  });
  key('Right');
  await work('→ goes to the next part on the screen', { here: 'cacheLeft', stops: 'cacheLeft', over: true });
  key('End');
  await work('End goes to the last part', { here: 'claude', stops: 'claude', named: true, over: true });
  key('Right');
  await work('→ goes around', { here: 'plugin-git' });
  key('Left');
  key('Escape');
  await work('Esc closes the hint and leaves the focus', { here: 'claude', tip: '' });
  key('Escape');
  await work('the next Esc leaves the line', { here: '', stops: 'claude' });
  const over = await js(
    "(() => { const r = document.querySelector('#plugin-git').getBoundingClientRect(); return { x: Math.round(r.left + 8), y: Math.round(r.top + r.height / 2) }; })()",
  );
  wc.sendInputEvent({ type: 'mouseMove', ...over });
  await until(() => js("!document.getElementById('bottomTip').hidden"));
  check('the bottom line: the hint under the pointer', (await js(AT_WORK)).tip.startsWith('У ветки main'));
  wc.sendInputEvent({ type: 'mouseMove', x: over.x, y: 60 });
  await work('the pointer is gone, and so is the hint', { tip: '' });

  // Figures for two agents, as main gives them. The choice is kept by main and holds after a new load of the page.
  const soon = Math.round(Date.now() / 1000) + 6000;
  const figures = (five, week) => ({
    status: 'ok',
    ts: Date.now(),
    rate_limits: {
      five_hour: { used_percentage: five, resets_at: soon },
      seven_day: { used_percentage: week, resets_at: soon + 3e5 },
    },
  });
  fs.writeFileSync(path.join(DATA, 'claude-rate-limits.json'), JSON.stringify(figures(72, 38)));
  fs.writeFileSync(path.join(DATA, 'codex-rate-limits.json'), JSON.stringify(figures(24, 11)));
  // Turned off and on in the settings, the plugin reads them at once, and not at its next poll.
  await set({ plugins: { limits: false } });
  await until(() => js("!document.getElementById('plugin-limits')"));
  await set({ plugins: { limits: true } });
  await work('the figures of the agent of the open tab', { names: 'Claude', bars: 1, room: '0' });
  check('a press on the limits for all agents', await hit('#plugin-limits .lpart'));
  await until(() => js(`${ITEMS}.length > 0`));
  await pick('Все агенты');
  // The line is given its width here: the window is as wide as the screen of the computer lets it be.
  const wide = (width) =>
    js(`void Object.assign(document.getElementById('bottom').style, { width: '${width}px', minWidth: '${width}px' })`);
  const ALL = 1600;
  await wide(ALL);
  await work('all agents, by the choice in the menu', { names: 'Claude Codex', bars: 2, icons: 0, room: '0' });
  // Less room, step by step: what is seen at each of them.
  const STEPS = {
    0: { bars: 2, names: 'Claude Codex', icons: 0, cut: false, fits: true },
    1: { bars: 0, names: 'Claude Codex', icons: 0, cut: false, fits: true },
    2: { bars: 0, names: '', icons: 2, cut: false, fits: true },
    3: { bars: 0, names: '', icons: 2, cut: true, fits: true },
  };
  const met = [];
  for (let width = ALL; width > 300 && !met.includes('3'); width -= 20) {
    await wide(width);
    // The width is measured with the next picture, and a window that is not shown makes them slowly.
    await sleep(60);
    const got = await settled(
      () => js(AT_WORK),
      (x) => !differ(x, STEPS[x.room]).length,
    );
    const wrong = differ(got, STEPS[got.room]);
    if (met.at(-1) === got.room && !wrong.length) continue;
    met.push(got.room);
    check(`the bottom line ${width} px wide, step ${got.room}`, !wrong.length, JSON.stringify(got));
  }
  check('the steps of less room, each in its turn', met.join(' ') === '0 1 2 3', met.join(' '));
  await wide(ALL);
  await work('all of the room again', STEPS[0]);
  // The second row makes the line higher and the work above it lower. When this is done while the browser tells of the sizes,
  // it says so in the console: "ResizeObserver loop completed with undelivered notifications". Only the width of the line
  // changes here, so its observer is the first to know, each time.
  await js(`void (window.smokeLoops = 0, window.addEventListener('error', (e) => {
    if (String(e.message).includes('ResizeObserver')) window.smokeLoops += 1;
  }))`);
  const height = () => js("document.getElementById('bottom').offsetHeight");
  const row = await height();
  const rows = [];
  for (let i = 0; i < 3; i++)
    for (const [width, room] of [
      [300, '4'],
      [ALL, '0'],
    ]) {
      await wide(width);
      const got = await settled(
        () => js(AT_WORK),
        (x) => x.room === room,
      );
      // The sizes after it are told with the next pictures.
      await sleep(150);
      rows.push(`${got.room}${(await height()) > row ? ' higher' : ''}`);
    }
  check('a second row comes and goes', rows.join() === '4 higher,0,4 higher,0,4 higher,0', rows.join());
  const loops = await js('window.smokeLoops');
  check('the second row changes no size while the sizes are told', loops === 0, `${loops} times`);
  // The edge of the window is dragged: the row is there before the next picture, so nothing is seen cut off.
  const dragged = (width) =>
    js(`(() => {
      const line = document.getElementById('bottom');
      Object.assign(line.style, { width: '${width}px', minWidth: '${width}px' });
      window.dispatchEvent(new Event('resize'));
      return line.dataset.room;
    })()`);
  const atOnce = [await dragged(300), await dragged(ALL)].join();
  check('the second row comes and goes with the size of the window', atOnce === '4,0', atOnce);
  await work('all of the room once more', STEPS[0]);

  check('nothing went outside this computer', !outside.length, outside.join(' '));
};

run(steps);
