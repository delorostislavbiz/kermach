// The built-in parts of the project window that no check drew on the new page (Migration 05 S8): "Stream scene" (off by
// default), and what Credits, Limits, Git and the words of Program translation draw. The same steps run on the legacy
// page (`parts-old`) and on the new one (`parts-new`), and each asks for the same: what EXPECTED says is what the legacy
// page draws. They also ask for the order of the bottom line: its own items (the cache mark, the counter of the
// terminals) stand around those of the plugins.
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

const {
  app,
  check,
  info,
  sleep,
  until,
  settled,
  run,
  openWindow,
  OLD,
  DATA,
  PROJECT,
} = require('./browser-common.cjs');

// The kind "claude" is started from the PATH: a stand-in, never the real one.
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
process.env.PATH = `${BIN}${path.delimiter}${process.env.PATH}`;

/** In each page from its "dom-ready": when the first item of a plugin came to the bottom line. */
const HOOK = `(() => {
  // The new page draws #bottom after "dom-ready": the whole document is watched.
  const t = (window.__line = { at: performance.now(), first: null });
  const watch = new MutationObserver(() => look());
  const look = () => {
    if (![...(document.getElementById('bottom')?.children ?? [])].some((c) => c.id.startsWith('plugin-'))) return;
    t.first = performance.now();
    watch.disconnect();
  };
  watch.observe(document.documentElement, { childList: true, subtree: true });
  look();
})()`;
app.on('web-contents-created', (_e, wc) =>
  wc.on('dom-ready', () => {
    wc.executeJavaScript(HOOK).catch(() => {});
  }),
);

/** What main tried to reach outside this computer. */
const outside = [];
const local = (host) => !host || ['127.0.0.1', 'localhost', '::1'].includes(String(host));
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = first && typeof first === 'object' ? first.host : typeof args[1] === 'string' ? args[1] : '';
  if (!local(host)) {
    outside.push(String(host));
    throw new Error(`the check lets nothing out: ${host}`);
  }
  return connect.apply(this, args);
};

// The stream scene has a fixed port, and the Kermach of a person may hold it: one of this run.
const PORT = 40000 + (process.pid % 20000);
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

const ROWS = 'automations credits files history prompts roadmap tasks';
const WITH_SCENE = `${ROWS} stream`;
const SCENE =
  'Сцена стрима Выбор проекта http://N.N.N.N:N/ Копировать У этого проекта пока нет доски, поэтому своего адреса у него нет.';
/** The parts with their words in Russian and nothing opened; a text that ends with `…` is the beginning of the words. */
const PLAIN = {
  stream: null,
  'stream-panel': null,
  credits: 'Кредиты',
  'credits-panel': null,
  limits: 'Claude: нет данных Codex: нет данных',
  'limits-continue': 'Продолжать после сброса: выкл',
  'limits-dlg': null,
  git: 'Ветка: main · изменено файлов: N',
  'git-panel': 'unseen',
  right: '',
  sideFoot: ROWS,
  styles: 0,
};
const on = (over) => ({ ...PLAIN, stream: 'Сцена стрима', sideFoot: WITH_SCENE, styles: 1, ...over });
const open = (over) => on({ 'stream-panel': SCENE, right: 'stream-panel', ...over });
// After the look without rows on the screen the right panel has the panel it had last.
const later = (over) => ({ ...PLAIN, right: 'roadmap-panel', ...over });
const CREDITS =
  'Кредиты · project Запустить очередь Добавить задание Потрачено за месяц $N,N по журналу Kermach, ходов: N…';
const words = (credits, panel, claude, cont, git) =>
  later({
    credits,
    'credits-panel': panel,
    limits: claude,
    'limits-continue': cont,
    git,
  });
const EXPECTED = {
  off: PLAIN,
  on: on({ 'stream-panel': 'unseen' }),
  open: open({}),
  closed: on({ 'stream-panel': 'unseen' }),
  'scene then history': open({ right: 'history-panel stream-panel' }),
  'history then scene': open({ right: 'history-panel stream-panel' }),
  'termius, open': open({ stream: 'unseen', credits: 'unseen', sideFoot: '' }),
  'termius, from the menu': open({
    stream: 'unseen',
    credits: 'unseen',
    sideFoot: '',
    right: 'roadmap-panel stream-panel',
  }),
  'termius, closed': on({
    stream: 'unseen',
    credits: 'unseen',
    sideFoot: '',
    'stream-panel': 'unseen',
    right: 'roadmap-panel',
  }),
  'turned off': later({}),
  'on again': later({ stream: 'Сцена стрима', 'stream-panel': 'unseen', sideFoot: WITH_SCENE, styles: 1 }),
  parts: later({}),
  'credits open': later({ 'credits-panel': CREDITS }),
  'git open': later({
    'credits-panel': CREDITS,
    'git-panel': 'Гит ветка main ИЗМЕНЕНИЯ N +N −N M kept.txt +N −N ТОЧКИ ВОЗВРАТА…',
    right: 'roadmap-panel git-panel',
  }),
  'limits pressed': later({ 'credits-panel': CREDITS }),
  'words uk': words(
    'Кредити',
    'Кредити · project Запустити чергу Додати завдання…',
    'Claude: немає даних Codex: немає даних',
    'Продовжувати після скидання: вимк',
    'Гілка: main · змінено файлів: N',
  ),
  'words en': words(
    'Credits',
    'Credits · project Run queue Add job…',
    'Claude: no data Codex: no data',
    'Continue after reset: off',
    'Branch: main · files changed: N',
  ),
  'words de': words(
    'Guthaben',
    'Guthaben · project Warteschlange starten Aufgabe hinzufügen…',
    'Claude: keine Daten Codex: keine Daten',
    'Nach Zurücksetzen fortfahren: aus',
    'Branch: main · geänderte Dateien: N',
  ),
  'words ru': later({ 'credits-panel': CREDITS }),
};

/** The bottom line as the page has it, and what of it is seen from the left to the right. */
const LINE = `(() => {
  const kids = [...document.getElementById('bottom').children];
  const name = (c) => c.id.replace('plugin-', '');
  const x = (c) => c.getBoundingClientRect().left;
  const t = window.__line;
  return {
    page: kids.map(name).join(' '),
    screen: kids.filter((c) => c.getClientRects().length).sort((a, z) => x(a) - x(z)).map(name).join(' '),
    after: t && t.first !== null ? Math.round(t.first - t.at) : null,
  };
})()`;
/** The order of the line, in the page and on the screen: the items that are not seen are only left out of the second. */
const ORDER = ['cacheLeft', 'git', 'limits', 'limits-continue', 'tabCount'];
// Both pages give the plugins this long before they draw the window; later than that even the legacy page draws its
// counter before their items.
const PLUGINS_WAIT = 500;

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

  /**
   * The five items stand in their order, and those that must be seen are. A wrong order with plugins that came in time
   * is red at once; with late ones the window is opened again, three openings at the most.
   */
  const order = async (name, own, again) => {
    const want = ORDER.filter((id) => !['cacheLeft', 'tabCount'].includes(id) || own.includes(id)).join(' ');
    const right = (x) => x.page === ORDER.join(' ') && x.screen === want;
    let got;
    for (let i = 1; i <= 3; i++) {
      got = await settled(() => js(LINE), right);
      if (right(got)) break;
      info(`bottom line ${name}, opening ${i}: ${JSON.stringify(got)}`);
      if (i === 3 || (got.after !== null && got.after <= PLUGINS_WAIT)) break;
      wc.reload();
      await sleep(400);
      await openWindow();
      await sleep(1500);
      await again?.();
    }
    check(`the order of the bottom line: ${name}`, right(got), JSON.stringify(got));
  };
  const look = async (ui) => {
    await set({ ui });
    await until(() => js(`document.documentElement.dataset.ui === ${JSON.stringify(ui)}`));
    await sleep(500);
  };
  // The two looks differ in the rule of the counter: ui-kermach-project.css:202 gives it `order: 9` in "termius" and
  // "kermach" alike, so "kermach" is not run apart.
  const inBothLooks = async (name, own, again) => {
    for (const ui of ['studio', 'termius']) {
      await look(ui);
      await order(`${name}, ${ui}`, own, again);
    }
    await look('studio');
  };

  await sleep(1500);
  await inBothLooks('a window with no tab', []);

  // ---- the scene ----
  await drawn('off');
  check('off: nothing answers on the port', !!(await ask(`http://127.0.0.1:${PORT}/`)).error);

  await set({ plugins: { stream: true } });
  await drawn('on');
  check('a press on the row', await hit('#plugin-stream'));
  await drawn('open');
  const url = await address();
  check('the panel has the address of the port of the run', url === `http://127.0.0.1:${PORT}/`, url);
  const answered = await ask(url);
  check('the server answers at the address', answered.status === 200 && answered.html, JSON.stringify(answered));

  check('a press on the cross', await hit('#plugin-stream-panel .sx'));
  await drawn('closed');

  // The order of the panels at the right with another one open: the history, first after the scene, then before it.
  await hit('#plugin-stream');
  await until(panelSeen);
  await p.press('#plugin-history');
  await drawn('scene then history');
  await p.press('#plugin-history');
  await sleep(500);
  await hit('#plugin-stream-panel .sx');
  await until(async () => !(await panelSeen()));
  await p.press('#plugin-history');
  await sleep(1000);
  await hit('#plugin-stream');
  await drawn('history then scene');
  await p.press('#plugin-history');
  await sleep(500);

  // The default look: the rows of the column are not on the screen, the scene is under the "..." of the right panel.
  await set({ ui: 'termius' });
  await until(() => js("document.documentElement.dataset.ui === 'termius'"));
  await drawn('termius, open');
  await hit('#plugin-stream-panel .sx');
  await until(async () => !(await panelSeen()));
  // The "..." is there only while a panel is open.
  await p.press('#rightShow');
  await until(() => js("!!document.querySelector('#rtabs [data-act=more]')?.offsetParent"));
  await sleep(500);
  check('termius: a press of the mouse on "..." of the right panel', await hit('#rtabs [data-act=more]'));
  const item = `[...document.querySelectorAll('.dlg-menu .item')].find((e) => e.textContent.includes('Сцена стрима'))`;
  await until(() => js(`!!(${item})`));
  const menu = await js(
    "[...document.querySelectorAll('.dlg-menu .item')].map((e) => e.textContent.trim()).join(', ')",
  );
  check('termius: the menu under "..."', menu === 'Кредиты, Промпты, Сцена стрима', menu);
  await js(`(${item})?.setAttribute('data-check', 'scene')`);
  check('termius: a press of the mouse on the scene in the menu', await hit('.dlg-menu .item[data-check=scene]'));
  await drawn('termius, from the menu');
  check('termius: a press of the mouse on the cross', await hit('#plugin-stream-panel .sx'));
  await drawn('termius, closed');
  await set({ ui: 'studio' });
  await until(() => js("document.documentElement.dataset.ui === 'studio'"));
  await sleep(1000);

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
  check('a press on Credits', await hit('#plugin-credits'));
  await drawn('credits open');
  await hit('#plugin-credits');
  await sleep(500);
  check('a press on Git', await hit('#plugin-git'));
  await drawn('git open');
  await hit('#plugin-git');
  await sleep(500);
  check('a press on Limits', await hit('#plugin-limits'));
  await sleep(1500);
  await drawn('limits pressed');
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await sleep(500);

  // ---- the words of Program translation ----
  for (const lang of ['uk', 'en', 'de', 'ru']) {
    await set({ lang });
    await drawn(`words ${lang}`);
    // D-038 (2): the new pages always name the language of the page; the legacy one takes the attribute off under Russian.
    const named = await js('document.documentElement.lang');
    check(
      `the language of the page under ${lang}`,
      named === (OLD && lang === 'ru' ? '' : lang),
      JSON.stringify(named),
    );
  }

  // ---- the bottom line with tabs ----
  for (const name of ['one', 'two']) await d.tab(name, 'shell');
  await sleep(2000);
  await inBothLooks('two terminals', ['tabCount']);
  // Enter makes the title of the stand-in say "works", the letter `d` "done", as Claude: the cache mark is for those.
  const sid = await d.tab('agent', 'claude', {
    args: [
      '-e',
      "process.stdin.setRawMode(true);process.stdin.on('data',(x)=>{if(String(x).includes('\\r'))process.stdout.write('\\x1b]0;\\u25d0 agent\\x07');if(String(x)==='d')process.stdout.write('\\x1b]0;\\u2733 agent\\x07')});console.log('ready')",
    ],
  });
  const front = async () => {
    await until(() => p.press(`#tabs .tab[data-sid="${sid}"]`));
    await until(() => js("!!document.getElementById('cacheLeft')?.getClientRects().length"));
  };
  await until(() => p.press(`#tabs .tab[data-sid="${sid}"]`));
  await sleep(1000);
  d.c.send('write', { sid, data: '\r' });
  await sleep(1500);
  d.c.send('write', { sid, data: 'd' });
  await front();
  await inBothLooks('a tab of Claude with the cache mark', ['cacheLeft', 'tabCount'], front);

  check('nothing went outside this computer', !outside.length, outside.join(' '));
};

run(steps);
