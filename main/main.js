// @ts-check
// Главный процесс Kermach: окно «Проекты» и окна проектов — все в одном процессе; в окне проекта вкладки Claude, Codex, «Терминал».
// Терминалы держит демон (daemon\daemon.js): окно закрылось — claude работает дальше; окно открылось — подключается к нему же.
// Связь окон с терминалами — main\terminals.js.
// Проект: --project <папка> — окно проекта (main\project-window.js); без него — окно «Проекты» (main\projects-window.js).
// Второй запуск программы окон не создаёт: передаёт папку первому и выходит.
// Закрыто последнее окно — программа выходит (t176); демон и вкладки в нём живут, следующий запуск подключится к ним же.
// Данные пользователя — в %APPDATA%\Kermach (старая TERMINALUS переезжает сама, t1304) или в папке data рядом с exe (портативный режим).
// Плагины окна проекта — main\plugins.js. Звук, когда агент закончил или ждёт, — main\sound.js.
// Связь с демоном и переподключение после обрыва — main\daemon-link.js.

const { app, ipcMain, dialog, clipboard, session, shell, Menu } = require('electron');
// Обёртки над синхронными вызовами (t1993) — до остальных модулей: взявший функцию fs или child_process при загрузке держал бы исходную.
// Журнал они получат в hang-watch.start; строки до него ждут в очереди.
require('./hang-watch').wrapSync();
const sender = require('./sender');
const appScheme = require('./app-scheme');
const fs = require('fs');
const path = require('path');
// [kermach-next] D-012: the own package.json cannot be read — the channel is unknown, so neither the data folder nor
// the pipe is. The app says so and quits; it does not fall to the stable ones (docs/answers-03-r30.md §4).
/** @type {typeof import('../daemon/protocol')} */
let protocolOfApp;
try {
  protocolOfApp = require('../daemon/protocol');
} catch (e) {
  if (/** @type {any} */ (e).code !== 'channel') throw e;
  // A working tree that nobody told its channel (D-012, docs/answers-03-r30-2.md §2): the line goes to stderr too —
  // a dev run is started from a terminal — and there is nothing to reinstall.
  const unnamed = /** @type {any} */ (e).message === require('../daemon/platform').UNNAMED;
  if (unnamed) process.stderr.write(`${/** @type {any} */ (e).message}\n`);
  dialog.showErrorBox('Kermach', `Kermach cannot start: ${/** @type {any} */ (e).message}${unnamed ? '' : '. Reinstall the app'}.`);
  app.exit(1);
  return;
}
const { DATA_DIR, MOVE_NOTE } = protocolOfApp;
// Автоматизация (t252): Планировщик запускает программу с --automation <номер> — один прогон claude без окон.
// Ветка до app.setPath и requestSingleInstanceLock: прогон не мешает открытой программе, остальное ядро не грузится.
if (process.argv.includes('--automation')) { require('../plugins/automations/run').cli(process.argv, DATA_DIR); return; }
// Забор итогов пачек автоматизаций (t2137): вторая задача Планировщика, тоже короткий процесс без окон.
if (process.argv.includes('--automation-batch')) { require('../plugins/automations/run').batchCli(DATA_DIR); return; }
// Держатель значка у часов (t2116): программа закрыта, демон с вкладками жив. Тоже до одного экземпляра и до папки Chromium программы.
if (process.argv.includes('--tray')) { require('./tray').holder(DATA_DIR); return; }
const daemonLink = require('./daemon-link');
const projects = require('./projects');
const projectsWindow = require('./projects-window');
const dashboardWindow = require('./dashboard-window');
const projectWindow = require('./project-window');
const terminals = require('./terminals');
const plugins = require('./plugins');
const pasteFiles = require('./paste-files');
const codexLimits = require('./codex-limits');
const sound = require('./sound');
const notify = require('./notify');
const settings = require('./settings');
const agents = require('./agents');
const tabs = require('./tabs');
const stop = require('./stop-all');
const osRules = require('./os-rules');
const i18n = require('./i18n');
const singleInstance = require('./single-instance');
const trayIcon = require('./tray');
/** Переменная программы: KERMACH_<имя>, нет — TERMINALUS_<имя> до t1307 (platform.envOf). @param {string} n */
const ENV = (n) => require('../daemon/platform').envOf(process.env, n);

/** Сколько раз ещё ждать демона после «не ответил за 10 с» до ошибки «не запустился» (t1220). */
const DAEMON_RETRIES = 2;

// macOS (t222-Б): PATH из оболочки входа, меню программы, ссылки на пути /…. Ветка Windows этим не задета.
const MAC = process.platform === 'darwin';

// Иначе Chromium сложит кэш и настройки прямо в папку данных, рядом с sessions.json.
app.setPath('userData', path.join(DATA_DIR, 'chromium'));
// Своя схема окна проекта (t1404) — права до готовности программы, обработчик — после (start).
appScheme.privileged();

const LOG_FILE = path.join(DATA_DIR, 'logs', 'main.log');

fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
try {
  if (fs.statSync(LOG_FILE).size > 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE.replace(/\.log$/, '.old.log'));
} catch {}
/** @param {string} msg */
const log = (msg) => {
  try { fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} [${process.pid}] ${msg}\n`); } catch {}
};
if (MOVE_NOTE) log(MOVE_NOTE);

/** @param {string[]} argv */
function argProject(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') return argv[i + 1] || '';
    if (argv[i].startsWith('--project=')) return argv[i].slice('--project='.length);
  }
  return '';
}

// Папка из --project уходит первому запуску полной: у второго запуска своя рабочая папка.
// Отдельным полем, а не в его командной строке: в ней Chromium может переставить ключи и значения.
const asked = argProject(process.argv);
// Свой канал, а не app.requestSingleInstanceLock: Chromium гасит первую программу, если её главный поток стоит дольше ~20 с (t1261, d427, d428).
singleInstance.acquire({ dataDir: DATA_DIR, project: asked ? path.resolve(asked) : '', log }).then((first) => {
  // Программа уже открыта — окно откроет она (onSecond), этот запуск выходит.
  if (first) start(asked); else app.quit();
});

/** @param {string} asked папка из --project; пусто — окно «Проекты» */
function start(asked) {
  const t0 = Date.now();
  // Ловушка зависаний (t1585, постоянная с t1862): строка в main.log при подвисании от 300 мс, профиль в diag — от 2 с.
  require('./hang-watch').start({ dataDir: DATA_DIR, log });
  // macOS: из Dock или Finder программа получает короткий PATH, без Homebrew и ~/.local/bin — claude не нашёлся бы.
  // До демона: он и вкладки наследуют окружение программы.
  if (MAC) {
    const r = osRules.loginPath({
      shell: process.env.SHELL || '/bin/zsh', env: process.env, home: require('os').homedir(),
      run: (file, args, ms) => require('child_process').execFileSync(file, args, { encoding: 'utf8', timeout: ms, stdio: ['ignore', 'pipe', 'ignore'] }),
    });
    process.env.PATH = r.path;
    log(`PATH ${r.from === 'shell' ? 'из оболочки входа' : 'не прочитан из оболочки — как был плюс Homebrew и ~/.local/bin'}; от запуска ${Date.now() - t0} мс`);
  }
  // Список проектов — один на процесс: его меняют и окно «Проекты», и запуск с --project.
  /** @type {import('./projects').ProjectsData | null} */
  let data = null;
  try { data = projects.load(DATA_DIR, { log }); } catch (e) { log(`список проектов не прочитан: ${e}`); }
  // Сетевые проекты — проверка в фоне сразу (t1300): иначе дела, автоматизации и агенты живого сетевого проекта скрыты до первого ответа.
  if (data) require('./dir-alive').warm(data.projects.map((p) => p.path));

  // Настройки (шрифты, звук; t181): до окон и звука, чтобы первое окно сразу взяло масштаб.
  settings.register({ dataDir: DATA_DIR, log });
  // Свои svg-иконки вкладок (t2117): до окон — первое окно берёт список синхронно.
  require('./tab-look').initIcons({ dataDir: DATA_DIR, log });
  // Ключ API для вкладки на кредитах (t1356): раздел «Кредиты API» в «Настройках».
  require('./api-key').register({ dataDir: DATA_DIR, log });
  // Начисления кредитов API (t1521): тот же раздел «Кредиты API»; хранилище и расчёт остатка — plugins\credits\main.js.
  // op: list — { grants, nearest, uncovered, suggest }; add — { amount, expires, from? }; remove — дата, когда сгорает. Ошибка — { error }.
  ipcMain.handle('credits:grants', (e, op, arg) => {
    if (!sender.allowed(e, 'credits:grants')) return sender.refused();
    try {
      const cr = require('../plugins/credits/main');
      if (op === 'add') cr.addGrant(DATA_DIR, arg || {});
      else if (op === 'remove') cr.removeGrant(DATA_DIR, String(arg || ''));
      else if (op !== 'list') return { error: `нет действия ${op}` };
      return { ...cr.balanceNow(DATA_DIR), suggest: cr.suggestGrant(DATA_DIR) };
    } catch (err) { return { error: err instanceof Error ? err.message : String(err) }; }
  });
  // Windows: ID уведомлений в реестре и постоянный CLSID (t712) — до первого уведомления. ID процесса и окон не меняется.
  notify.register({ log });
  // Агенты из системы (t183): список для настроек и меню «+»; включены ли — по настройкам.
  agents.register({ log });

  // Демон ищется сразу, пока окно грузится, — так окно быстрее готово.
  // Связь оборвалась — link переподключается сам, когда демон появится, и отдаёт нового клиента подписчикам (t125).
  const link = daemonLink.create({ log, name: `main ${process.pid}` });
  const daemonReady = link.ready;
  /** Второй запуск, пришедший во время «Остановить всё» (t216) или обычного выхода (t1216): программа откроется заново после выхода. @type {{ project: string, why: 'stop' | 'quit' } | null} */
  let relaunch = null;
  /** Выход начался (will-quit): окна закрыты, процесс ждёт опрос Codex и потоки до 8 с — окно второго запуска закрылось бы вместе с ним (d129, d194). */
  let quitting = false;
  // Под нагрузкой демон отвечает дольше 10 с, а потом подключается (t1220): это не ошибка, а ожидание.
  // Ещё два ensure (до ~30 с всего, окно зовёт тот же ensure); ошибка — если не подключился совсем или ошибка другая.
  // Второй запуск (ниже) ждёт того же подключения: один ensure — одна строка в журнале.
  /** @type {Promise<void> | null} */
  let waiting = null;
  const ensureLogged = () => {
    if (waiting) return waiting;
    const t = Date.now();
    /** @returns {Promise<void>} */
    const attempt = (left) => link.ensure().then(
      () => { if (left < DAEMON_RETRIES) log(`демон ответил через ${Math.round((Date.now() - t) / 1000)} с`); },
      (e) => {
        if (left > 0 && /не ответил за/.test(String(e && e.message))) {
          if (left === DAEMON_RETRIES) log('демон отвечает дольше 10 с, жду');
          return attempt(left - 1);
        }
        log(`демон не запустился: ${e.stack || e}`);
      });
    waiting = attempt(DAEMON_RETRIES).finally(() => { waiting = null; });
    return waiting;
  };
  ensureLogged();
  daemonReady.catch(() => {}); // в журнал его пишет ensureLogged
  // Звук на «закончил», «просит разрешения», «ошибка» (t15). На каждого нового клиента.
  link.onClient((c) => sound.attach(c, { log }));
  // Точка возврата, когда агент закончил работу (t1169): done и 5 с тишины, только где история включена.
  link.onClient((c) => require('../plugins/git/auto-points').attach(c, { log }));
  // Запуск автоматизаций по событию (t1916): вкладка закончила или ждёт ответа; коммит, слияние и цепочку слежение смотрит само раз в 2 с.
  // Channel "next" (plan 5.3): no event-triggered runs. Project automations live in <project>\.kermach, which both builds see,
  // so the same event would start the same automation twice.
  if (require('../daemon/protocol').CHANNEL !== 'next') link.onClient((c) => require('../plugins/automations/events').attach(c, { dataDir: DATA_DIR, log }));
  terminals.register({ dataDir: DATA_DIR, log, daemon: daemonReady, link, t0 });
  plugins.register({ dataDir: DATA_DIR, log });
  // Обработчик схемы — до открытия окон: этот then стоит раньше открывающего ниже.
  app.whenReady().then(() => appScheme.register({ dataDir: DATA_DIR, log }));
  // Число дел на сегодня на значке в панели задач (t1186).
  require('./tasks-badge').start(log);
  // Лимиты Codex — в codex-rate-limits.json раз в 5 минут. Первое чтение через 5 с: app-server (node и codex.exe)
  // не отнимает время у окна, демона и терминалов, пока они поднимаются. Чтение идёт ~2,5 с.
  // Выключатель — только KERMACH_CODEX_LIMITS=0 (t92): его ставят проверки (spikes\gate\run.js — всем), иначе они запускали бы
  // свой подставной codex или настоящий (t72). Свой канал (KERMACH_PIPE) опрос не выключает: вторая копия программы тоже видит лимиты.
  const codexOn = ENV('CODEX_LIMITS') !== '0';
  /** @type {ReturnType<typeof codexLimits.start> | null} */
  let codexPoll = null;
  const codexStart = codexOn ? setTimeout(() => { codexPoll = codexLimits.start({ dataDir: DATA_DIR, log }); }, 5000) : null;
  // Лимиты других агентов (t1734, main\agent-limits): Grok и следующие поставщики — в <данные>\agent-limits\<агент>.json раз в 5 минут.
  // Выключаются тем же KERMACH_CODEX_LIMITS=0, что ставит гейт всем проверкам, иначе каждая проверка запускала бы настоящий grok;
  // отдельно — KERMACH_AGENT_LIMITS=0. KERMACH_AGENT_LIMITS=1 включает их и при выключенном Codex (проба spikes\t1734-agent-limits).
  const agentsOn = ENV('AGENT_LIMITS') === '1' || (codexOn && ENV('AGENT_LIMITS') !== '0');
  /** @type {ReturnType<typeof import('./agent-limits').start> | null} */
  let agentsPoll = null;
  const agentsStart = agentsOn ? setTimeout(() => { agentsPoll = require('./agent-limits').start({ dataDir: DATA_DIR, log }); }, 7000) : null;
  // Выход ждёт остановки чтения: taskkill дерева codex — ребёнок Electron, и выход программы гасит его раньше,
  // чем он погасит node и codex.exe (t72). Без чтения stop() заканчивается сразу.
  // app.quit — следующим проходом: внутри will-quit Electron ещё считает, что выходит, и повторный вызов пропускает.
  // Так же выход ждёт потоки запуска «Git» и «Файлов» (t463): окна закрыты, stop() плагинов позван, а поток ещё гасит git, sh и sleep
  // или главный процесс гасит их по снимку. Без ожидания чистый выход держался на том, что поток успевал раньше Electron.
  // Остановка опроса Codex — не дольше CODEX_STOP_MS (t480 б): её гашение дерева и снимок процессов своего общего срока не имеют.
  // Меньше 8 с: столько выход ждёт и потоки (SETTLE_MS в exec-worker.js), выход не должен стать дольше.
  const CODEX_STOP_MS = 6000;
  let codexStopped = false;
  let kidsWaited = false;
  app.on('will-quit', (e) => {
    quitting = true;
    if (codexStart) clearTimeout(codexStart);
    if (agentsStart) clearTimeout(agentsStart);
    /** @type {Promise<unknown>[]} */
    const waits = [];
    // Опрос агентов (t1734) — с тем же сроком, что у Codex: идущий grok гасится деревом, выход не ждёт дольше CODEX_STOP_MS.
    if (agentsPoll) {
      const p = agentsPoll;
      agentsPoll = null;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let lateA = null;
      waits.push(Promise.race([
        p.stop().then(() => true, (err) => { log(`лимиты агентов: опрос не остановлен: ${err}`); return true; }),
        new Promise((r) => { lateA = setTimeout(() => r(false), CODEX_STOP_MS); }),
      ]).then((done) => { if (lateA) clearTimeout(lateA); if (!done) log(`лимиты агентов: опрос не остановился за ${CODEX_STOP_MS / 1000} с — выход его не ждёт`); }));
    }
    if (codexPoll && !codexStopped) {
      codexStopped = true;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let late = null;
      waits.push(Promise.race([
        codexPoll.stop().then(() => true, (err) => { log(`лимиты Codex: опрос не остановлен: ${err}`); return true; }),
        new Promise((r) => { late = setTimeout(() => r(false), CODEX_STOP_MS); }),
      ]).then((done) => { if (late) clearTimeout(late); if (!done) log(`лимиты Codex: опрос не остановился за ${CODEX_STOP_MS / 1000} с — выход его не ждёт`); }));
    }
    if (!kidsWaited) {
      kidsWaited = true;
      // Поток запуска schtasks у «Автоматизаций» (t475): остановка гасит schtasks с потомками, settle ниже её ждёт.
      require('../plugins/automations/app').stop();
      const ew = require('./exec-worker');
      const kids = ew.settle();
      if (kids) waits.push(kids);
      // Потоки «Файлов», которые читают диск (t482): каждый либо выходит, либо через END_MS считается застрявшим — тогда на quit процесс гасит себя сам.
      // Живое медленное чтение (сетевая папка, просыпающийся HDD — до 5 с) успевает вернуться, и выход обычный (ревью 1011d).
      const disk = ew.diskSettle();
      if (disk) waits.push(disk);
    }
    if (!waits.length) return;
    e.preventDefault();
    Promise.all(waits).finally(() => setImmediate(() => app.quit()));
  });
  // Картинки вставки старше недели — в фоне, окно не ждёт.
  pasteFiles.sweep({ log });

  /** @type {Parameters<typeof projectsWindow.open>[0]} */
  const ctx = { dataDir: DATA_DIR, log, daemon: daemonReady, link, data: data || undefined, openProject: (p) => projectWindow.open(ctx, p) };
  // «Дашборд» (t1402): окно на все закреплённые проекты, кнопка — в окне «Проекты».
  dashboardWindow.register(ctx);
  rail(ctx);
  // Раздел «Проекты» в шапке окна проекта (t2108): вывести окно «Проекты» вперёд или открыть его.
  ipcMain.handle('projects:window', (e) => {
    if (!sender.allowed(e, 'projects:window')) return sender.refused();
    projectsWindow.open(ctx);
    return { ok: true };
  });

  /**
   * Раздел «Проекты» в левой панели окна проекта (t2073): все проекты, у каждого — есть ли окно и сколько его вкладок ждут ответа и работают.
   * Источник тот же, что у окна «Проекты» (projects-window.js counts): список проектов в памяти (data) и list демона — диск не читается.
   * Свой канал, а не projects:list: тот ставится только с окном «Проекты», а программу запускают и сразу с --project.
   * Окнам проектов — projects:railChanged по событиям демона, открытию и закрытию окон; не чаще раза в RAIL_MS, список страница спросит сама.
   * @param {typeof ctx} c
   */
  function rail(c) {
    const RAIL_MS = 400;
    /** @type {NodeJS.Timeout | null} */
    let timer = null;
    const poke = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        for (const w of require('electron').BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed() && projectWindow.projectOf(w.webContents)) w.webContents.send('projects:railChanged');
        }
      }, RAIL_MS);
    };
    link.onClient((d) => { for (const ev of ['created', 'exit', 'state']) d.on(ev, poke); d.on('close', poke); poke(); });
    app.on('browser-window-created', (_e, w) => { poke(); w.once('closed', poke); });
    sound.onHush(poke);
    ipcMain.handle('projects:rail', async (e) => {
      if (!sender.allowed(e, 'projects:rail')) return sender.refused();
      const d = data;
      if (!d) return { projects: [] };
      const me = projectWindow.projectOf(e.sender);
      // tabs — вкладки проекта в демоне (скрытые не в счёт), для числа справа в строке (t2084).
      /** @type {Record<string, { waiting: number, working: number, tabs: number }>} */
      const st = {};
      const cl = link.current();
      if (cl) {
        try {
          for (const s of (await cl.request('list', {}, undefined, 5000)).sessions) {
            if (!s.project || (s.meta && s.meta.hidden)) continue;
            const id = projects.projectId(s.project);
            const m = st[id] || (st[id] = { waiting: 0, working: 0, tabs: 0 });
            m.tabs++;
            // Вопрос карты сейчас у главной сессии (t2125, hush из «Роадмапа») — не «ждёт ответа» для человека.
            if (s.state === 'waiting') { if (!sound.isHushed(s.sid)) m.waiting++; }
            else if (s.state === 'working') m.working++;
          }
        } catch (err) { log(`проекты слева: список терминалов не получен: ${err}`); }
      }
      return {
        current: me ? me.id : '',
        // pinned и place — для настроек раздела (t2084): «Только закреплённые» и порядок «как в окне „Проекты“» (место в списке проектов).
        projects: d.projects.map((p, place) => ({ id: p.id, name: p.name, color: p.color, icon: p.icon, image: p.image, openedAt: p.openedAt || '',
          open: !!projectWindow.windowFor(p.id), waiting: (st[p.id] || {}).waiting || 0, working: (st[p.id] || {}).working || 0,
          tabs: (st[p.id] || {}).tabs || 0, pinned: !!p.pinned, place })),
      };
    });
    // Щелчок по строке: окно проекта есть — вперёд, нет — открыть, как щелчок в окне «Проекты» (там же проект становится недавним).
    ipcMain.on('projects:railOpen', (e, id) => {
      if (!sender.allowed(e, 'projects:railOpen')) return;
      const p = data && data.projects.find((x) => x.id === id);
      if (!p || !data) return log(`проекты слева: щелчок по ${id} — такого нет в списке`);
      const had = !!projectWindow.windowFor(p.id);
      projects.remember(DATA_DIR, data, p.path);
      projectsWindow.changed();
      projectWindow.open(c, p);
      log(`проекты слева: ${had ? 'окно вперёд' : 'окно открыто'} — ${p.path}`);
      poke();
    });
  }

  /** Окно проекта по папке из --project: нет в списке — проект добавляется в конец, окно «Проекты» его покажет. @param {string} dir */
  function openAsked(dir) {
    const d = /** @type {import('./projects').ProjectsData} */ (data);
    const full = projects.normPath(dir);
    if (!fs.existsSync(full)) {
      log(`нет папки проекта: ${full}`);
      dialog.showErrorBox('Kermach', i18n.t('main.noProjectDir', 'Нет папки проекта:\n{path}', { path: full }));
      return null;
    }
    const p = projects.remember(DATA_DIR, d, full);
    projectsWindow.changed();
    return projectWindow.open(ctx, p);
  }

  singleInstance.onSecond(({ project: want }) => {
    log(`второй запуск${want ? `: проект ${want}` : ''}`);
    // Идёт «Остановить всё» (t216): окно сейчас открылось бы и закрылось вместе с программой. Запуск — после выхода, app.relaunch в quit.
    if (stop.stopping()) {
      relaunch = { project: want, why: 'stop' };
      log('второй запуск во время полной остановки: отложен до конца остановки, программа откроется заново после выхода');
      return;
    }
    // Программа уже выходит (закрыто последнее окно, t1216): так же — запуск после выхода.
    if (quitting) {
      relaunch = { project: want, why: 'quit' };
      log('второй запуск во время выхода: отложен, программа откроется заново после выхода');
      return;
    }
    app.whenReady().then(() => {
      if (!data) return;
      // Демон упал, а окна остались — второй запуск поднимает его заново (раньше это делал пункт «Проекты» значка у часов, t125, t176).
      if (!link.current()) ensureLogged();
      if (want) openAsked(want);
      else projectsWindow.open(ctx);
    });
  });

  // Окна программы не уходят со своей страницы: ссылка, location.href, брошенный на окно файл и window.open отклоняются.
  // Иначе чужая страница в окне получает весь мост window.kermach — проект узнаётся по номеру webContents,
  // а он после перехода тот же (t35, spikes\t35-browser\diag-nav.txt). Как в Орке: пускается только тот же файл.
  // Окно проекта открыто со своей схемы kermach-app (t1404), остальные окна — с file:; схема та же, что у открытого.
  // Гости webview (браузер в окне проекта) ходят по сайтам — их не трогаем.
  /** Тот же файл, что открыт сейчас (hash и параметры не важны). @param {string} from @param {string} to */
  const samePage = (from, to) => {
    try {
      const a = new URL(from), b = new URL(to);
      return (a.protocol === 'file:' || a.protocol === `${appScheme.SCHEME}:`) && a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname;
    } catch { return false; }
  };
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() === 'webview') return;
    /** @param {import('electron').Event} ev @param {string} url */
    const guard = (ev, url) => {
      if (samePage(wc.getURL(), url)) return;
      ev.preventDefault();
      log(`переход запрещён (${wc.getType()} ${wc.id}): ${String(url).slice(0, 300)}`);
    };
    wc.on('will-navigate', (ev) => guard(ev, ev.url));
    wc.on('will-redirect', (ev) => guard(ev, ev.url));
    // Подкадры страницам программы не нужны (t112): iframe с file:// достаёт мост родителя (parent.kermach),
    // а такие вызовы идут из главного кадра — проверка отправителя (sender.js) их не отличит. Гости webview — отдельные webContents.
    wc.on('will-frame-navigate', (ev) => {
      if (ev.isMainFrame) return;
      ev.preventDefault();
      log(`кадр запрещён (${wc.getType()} ${wc.id}): ${String(ev.url).slice(0, 300)}`);
    });
    wc.setWindowOpenHandler(({ url }) => {
      log(`новое окно запрещено (${wc.getType()} ${wc.id}): ${String(url).slice(0, 300)}`);
      return { action: 'deny' };
    });
  });

  // Камера, микрофон, уведомления, геолокация и прочие разрешения — отказ без вопроса, во всех сессиях (t111).
  // Без обработчика Electron разрешает всё: чужая страница в окне или во вкладке сайта получила бы микрофон.
  // Как в Орке (cb(false)). Хранилища вкладок сайта плагин браузера ставит свой такой же запрет — без строки в журнале.
  /** @param {import('electron').Session} s */
  const denyPermissions = (s) => {
    s.setPermissionRequestHandler((wc, perm, cb) => {
      log(`разрешение запрещено (${perm}, ${wc.getType()} ${wc.id}): ${String(wc.getURL()).slice(0, 300)}`);
      cb(false);
    });
    s.setPermissionCheckHandler(() => false);
    s.setDevicePermissionHandler(() => false);
  };
  app.on('session-created', denyPermissions);
  app.whenReady().then(() => denyPermissions(session.defaultSession));

  sender.init(log);
  ipcMain.on('term:log', (e, msg) => {
    if (!sender.allowed(e, 'term:log')) return;
    log(`[окно] ${msg}`);
  });

  // Буфер обмена — здесь, а не в окне: окно работает в песочнице, у него нет доступа к буферу и к файлам.
  // В Electron 44 буфер устроен как в браузере: все вызовы возвращают Promise, readImage больше нет.
  ipcMain.on('clip:write', (e, text) => {
    if (!sender.allowed(e, 'clip:write')) return;
    clipboard.writeText(String(text)).catch((err) => log(`не записал в буфер: ${err}`));
  });
  // Вставка как в Орке: сначала текст; текста нет — картинка во временный PNG, окно вставит путь к нему (Claude Code прикрепит её).
  ipcMain.handle('clip:read', async (e) => {
    if (!sender.allowed(e, 'clip:read')) return sender.refused();
    try {
      const text = await clipboard.readText();
      if (text) return { text };
      const item = (await clipboard.read()).find((it) => it.types.includes('image/png'));
      if (!item) return {};
      const png = Buffer.from(await (await item.getType('image/png')).arrayBuffer());
      // Ширина и высота — из заголовка PNG (блок IHDR), картинку раскодировать не нужно.
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      if (width * height > 32 * 1024 * 1024) return { error: i18n.t('main.imageTooBig', 'картинка слишком большая: {w}×{h}', { w: width, h: height }) };
      const file = pasteFiles.newFile();
      await fs.promises.writeFile(file, png);
      log(`картинка из буфера ${width}×${height} → ${file}`);
      // Окно может жить неделями — старые картинки убираются и после каждой вставки, не только при запуске.
      pasteFiles.sweep({ log });
      return { imagePath: file };
    } catch (err) {
      log(`буфер обмена не прочитан: ${err}`);
      return { error: i18n.t('main.clipboardFail', 'буфер обмена не прочитан: {err}', { err }) };
    }
  });
  // Ссылка из терминала (t58, t162), как в Орке по Ctrl+щелчку: адрес http(s) — в обычном браузере, путь — программой по умолчанию.
  // Больше ничего: текст в терминале печатает любая программа, поэтому чужая схема (javascript:, file:) и программа (.exe, .cmd…)
  // не открываются — openPath запустил бы программу. Путь — полный или от папки проекта окна (за её пределы — нет), только если файл или папка есть.
  // Хвост :строка[:столбец] (src\a.js:120:5) отбрасывается: редактора нет, строку передать некому.
  // Кто открыл (t895) — для журнала: слово окна, главный процесс его не проверяет; не из списка или пусто — терминал (Ctrl+щелчок как раньше).
  const LINK_FROM = { terminal: 'из терминала', browser: 'из браузера', agents: 'из окна «Агенты»', markdown: 'из просмотра markdown' };
  /**
   * Путь из ссылки → полный путь (t58, t162, t1209): хвост :строка[:столбец] отбрасывается; путь полный или от папки проекта окна (за её пределы нет);
   * точка и пробел в конце имени, «:» дальше диска, путь от корня диска или от ~ — отказ. Общее для link:open и link:has.
   * @param {Electron.WebContents} wc @param {string} target @returns {{ path: string, error?: undefined } | { error: string }}
   */
  const linkPath = (wc, target) => {
    const t = target.replace(/(?::\d+){1,2}$/, '');
    const full = MAC ? t.startsWith('/') : /^[a-zA-Z]:[\\/]/.test(t);
    // Точку и пробел в конце имени Windows отбрасывает («run.cmd.» — это run.cmd), «:» дальше диска — поток NTFS: такие пути не открываются.
    // Путь от корня диска (\Windows) и от домашней папки (~\) — тоже нет: это не папка проекта.
    if (/[.\s]$/.test(t) || t.includes(':', full && !MAC ? 2 : 0) || (!full && /^[\\/~]/.test(t))) return { error: i18n.t('link.refuse', 'не открываю: {t}', { t }) };
    if (full) return { path: path.resolve(t) };
    const p = projectWindow.projectOf(wc);
    if (!p) return { error: i18n.t('link.noProject', 'не открываю: {t} — окно без проекта', { t }) };
    const rel = path.relative(p.path, path.resolve(p.path, t));
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return { error: i18n.t('link.outside', 'вне папки проекта: {t}', { t }) };
    return { path: path.resolve(p.path, t) };
  };
  /**
   * Файл скачан из интернета (t2096): лежит в папке «Загрузки» или несёт метку Zone.Identifier с ZoneId 3 (интернет) или 4 (опасные сайты).
   * На macOS метки Zone.Identifier нет — только папка «Загрузки».
   * @param {string} file полный путь @returns {Promise<boolean>}
   */
  const downloaded = async (file) => {
    let dl = '';
    try { dl = app.getPath('downloads'); } catch {}
    if (dl) {
      const rel = path.relative(path.resolve(dl), file);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return true;
    }
    if (MAC) return false;
    const mark = await fs.promises.readFile(`${file}:Zone.Identifier`, 'utf8').catch(() => '');
    return /^\s*ZoneId\s*=\s*[34]\s*$/im.test(mark);
  };
  // Есть ли файл или папка по ссылке (t1209, d128, d161): окно спрашивает, чтобы не подчёркивать «и/или» и не предлагать открыть файл, которого нет.
  // Ничего не открывает; отказ по правилам link:open — тоже «нет».
  ipcMain.handle('link:has', async (e, target) => {
    if (!sender.allowed(e, 'link:has')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024) return { has: false };
    const r = linkPath(e.sender, target);
    if (r.error) return { has: false, error: r.error };
    const st = await fs.promises.stat(r.path).catch(() => null);
    return { has: !!st, dir: !!st && st.isDirectory() };
  });
  ipcMain.handle('link:open', async (e, target, from) => {
    if (!sender.allowed(e, 'link:open')) return sender.refused();
    let t = String(target);
    const by = typeof from === 'string' && Object.hasOwn(LINK_FROM, from) ? LINK_FROM[/** @type {'terminal'} */ (from)] : LINK_FROM.terminal;
    try {
      if (/^https?:\/\//i.test(t)) {
        const u = new URL(t);
        if (!u.hostname) return { error: i18n.t('link.notUrl', 'не адрес: {t}', { t }) };
        await shell.openExternal(u.href);
        log(`ссылка ${by}: ${u.href}`);
        return {};
      }
      const r = linkPath(e.sender, t);
      if (r.error) return { error: r.error };
      t = r.path;
      const isProgram = (MAC ? osRules.MAC_LINK_PROGRAMS : osRules.LINK_PROGRAMS).test(t);
      // Скрипт (.js, .ps1, .cmd…) — текст: открывается на чтение в Блокноте (TextEdit), а не программой по умолчанию, которая его выполнила бы (t1209, d127).
      const asText = isProgram && osRules.LINK_TEXT.test(t);
      if (isProgram && !asText) return { error: i18n.t('link.program', 'программу не запускаю: {t}', { t }) };
      const st = await fs.promises.stat(t).catch(() => { throw new Error(i18n.t('link.noFile', 'нет такого файла: {t}', { t })); });
      if (asText) {
        if (!st.isFile()) return { error: i18n.t('link.program', 'программу не запускаю: {t}', { t }) };
        // Блокнот запускается по имени, путь — одним аргументом без оболочки: имя файла не станет командой.
        const cp = require('child_process');
        const child = MAC ? cp.spawn('open', ['-t', t], { stdio: 'ignore' }) : cp.spawn('notepad.exe', [t], { stdio: 'ignore' });
        child.on('error', (err) => log(`текстовый редактор не запустился: ${err}`));
        child.unref();
        log(`скрипт на чтение ${by}: ${t}`);
        return {};
      }
      if (MAC && st.isFile() && osRules.executable(st.mode)) return { error: i18n.t('link.program', 'программу не запускаю: {t}', { t }) };
      // Скачанный файл (t2096, ревью Antigravity S6+M7): сайт мог положить его в «Загрузки», агент — напечатать путь. По Ctrl+щелчку не открываем:
      // файл в папке «Загрузки» или с меткой Windows «из интернета» (поток Zone.Identifier, ZoneId 3 или 4 — её ставит и наш браузер, и обычный).
      if (st.isFile() && await downloaded(t)) {
        log(`ссылка ${by}: скачанный файл не открываю: ${t}`);
        return { error: i18n.t('link.downloaded', 'файл скачан из интернета — не открываю по ссылке: {t}. Доверяете ему — откройте в Проводнике.', { t }) };
      }
      const err = await shell.openPath(t);
      if (err) return { error: i18n.t('link.failed', 'не открылся: {t} — {err}', { t, err }) };
      log(`файл ${by}: ${t}`);
      return {};
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // «Открыть как проект» (t2167): путь к папке из терминала — в список проектов тем же путём, что «Добавить папку», и окно проекта.
  // Путь проходит те же правила, что link:open (linkPath); не папка — отказ, ничего не добавляется.
  ipcMain.handle('link:project', async (e, target) => {
    if (!sender.allowed(e, 'link:project')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024) return { error: i18n.t('link.refuse', 'не открываю: {t}', { t: String(target).slice(0, 200) }) };
    const r = linkPath(e.sender, target);
    if (r.error) return { error: r.error };
    const st = await fs.promises.stat(r.path).catch(() => null);
    if (!st || !st.isDirectory()) return { error: i18n.t('projects.noDir', 'нет такой папки: {p}', { p: r.path }) };
    const o = await projectsWindow.openFolder(ctx, r.path);
    if (o.error === undefined) log(`папка из терминала открыта как проект${o.added ? ' (добавлена в список)' : ''}: ${r.path}`);
    return o;
  });
  // «Открыть в терминале» (t2188): путь к папке из терминала — новая вкладка «Терминал» в этом окне, рабочая папка — эта папка, название — имя папки.
  // Вкладку открывает openTab с меткой ядра LINK_DIR (terminals.openLinkTerminal → checkExtra → linkCwd): только «Терминал», папка и вне проекта.
  ipcMain.handle('link:terminal', async (e, target) => {
    if (!sender.allowed(e, 'link:terminal')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024) return { error: i18n.t('link.refuse', 'не открываю: {t}', { t: String(target).slice(0, 200) }) };
    const r = linkPath(e.sender, target);
    if (r.error) return { error: r.error };
    const st = await fs.promises.stat(r.path).catch(() => null);
    if (!st || !st.isDirectory()) return { error: i18n.t('projects.noDir', 'нет такой папки: {p}', { p: r.path }) };
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: i18n.t('link.noProject', 'не открываю: {t} — окно без проекта', { t: target }) };
    const o = await terminals.openLinkTerminal(require('./plugin-bridge').projectNow(p), r.path, (path.basename(r.path) || r.path).slice(0, 64));
    if ('error' in o) return { error: o.error };
    log(`папка из терминала открыта во вкладке «Терминал»: ${r.path}`);
    return {};
  });

  app.whenReady().then(() => {
    // macOS: без меню программы с «Правкой» не работают Cmd+C, Cmd+V, Cmd+A. Стандартное меню Electron не берём:
    // в нём Cmd+R перезагружает окно, а Cmd+Alt+I открывает инструменты разработчика.
    if (MAC) Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
    if (!data) {
      dialog.showErrorBox('Kermach', i18n.t('main.projectsUnread', 'Список проектов не прочитан: {file}\nПодробности — в {log}', { file: path.join(DATA_DIR, 'projects.json'), log: LOG_FILE }));
      app.quit();
      return;
    }
    if (!asked) {
      projectsWindow.open(ctx);
      log(`окно «Проекты»; от запуска ${Date.now() - t0} мс`);
      return;
    }
    if (!openAsked(asked)) { app.quit(); return; }
    log(`окно проекта открыто; от запуска ${Date.now() - t0} мс`);
  });

  // Все окна закрыты — программа выходит (t176, решение пользователя; прежде оставался значок у часов, t34).
  // Обработчика window-all-closed нарочно нет: без него Electron сам зовёт app.quit, и выход идёт через will-quit и quit ниже —
  // остановка опроса Codex, отложенная запись темы Claude, закрытие связи. Демон с вкладками живёт: он отдельный процесс.
  // Обработчик, поставленный где угодно в программе, этот выход отменит. Проверки, которые закрывают окна и живут дальше,
  // ставят свою заглушку window-all-closed сами.
  // Полная остановка (t147): демон со всеми вкладками и программа. Кнопкой окна «Проекты».
  const stopAll = () => stop.stopAll({ log, link }).catch((e) => { log(`полная остановка не удалась: ${e.stack || e}`); return false; });
  // Значок у часов (t2116): пока окна открыты — здесь, на выходе — держатель (tray.js). Выключение демона — та же остановка, вопрос всегда.
  /** @type {ReturnType<typeof trayIcon.startMain> | null} */
  let tray = null;
  if (trayIcon.enabled()) {
    app.whenReady().then(() => {
      tray = trayIcon.startMain({ dataDir: DATA_DIR, log, link, open: () => projectsWindow.open(ctx), noHandOff: () => stop.stopping() || !!relaunch,
        stopAll: () => stop.stopAll({ log, link, tray: { windows: true } }).catch((e) => { log(`выключение демона не удалось: ${e.stack || e}`); return false; }) });
    });
  }
  ipcMain.handle('app:stop-all', (e) => {
    if (!sender.allowed(e, 'app:stop-all')) return sender.refused();
    log('полная остановка из окна');
    return stopAll();
  });
  // Пустое окно проекта (t360): само ничего не запускает, а предлагает выбрать. KERMACH_AUTOSTART=claude (codex, shell) —
  // выключатель для проверок и для того, кто хочет как раньше: пустое окно само открывает этот терминал. Гейт ставит его всем проверкам.
  const autostart = /^(claude|codex|shell)$/.test(ENV('AUTOSTART') || '') ? String(ENV('AUTOSTART')) : '';
  if (autostart) log(`KERMACH_AUTOSTART=${autostart}: пустые окна проектов сами открывают ${autostart}`);
  ipcMain.handle('app:autostart', (e) => {
    if (!sender.allowed(e, 'app:autostart')) return sender.refused();
    return autostart;
  });
  app.on('will-quit', () => log('will-quit'));
  app.on('quit', () => {
    log('quit');
    if (tray) tray.handOff();
    // Тема Claude пишется в файл вкладок не чаще раза в секунду (t106) — отложенную запись дописать до выхода.
    tabs.flush();
    link.stop();
    // Отложенный второй запуск (t216): новый процесс стартует, когда этот выйдет (app.relaunch). Замок одного экземпляра
    // отдаём сами, иначе новый запуск может застать его у выходящего процесса и выйти. Демон к этому времени остановлен.
    if (relaunch) {
      const args = [];
      const argv = process.argv.slice(1);
      for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--project') { i++; continue; }
        if (!argv[i].startsWith('--project=')) args.push(argv[i]);
      }
      if (relaunch.project) args.push('--project', relaunch.project);
      app.releaseSingleInstanceLock();
      app.relaunch({ args });
      log(`запускаю программу заново после ${relaunch.why === 'stop' ? 'полной остановки' : 'выхода'}${relaunch.project ? `: проект ${relaunch.project}` : ''}`);
    }
    // Самогашение (t482) — последним, после записи вкладок, связи с демоном и app.relaunch. Поток «Файлов», чей вызов диска не вернулся
    // (зависшая или сетевая папка), terminate не гасит, и Node на выходе ждёт его вечно — программа не закрывалась бы.
    // Сюда доходим после will-quit: опрос Codex и потоки запуска уже остановлены, их дети погашены. Демон — отдельный процесс, живёт дальше.
    // Гасит себя только при застрявшем потоке (ревью 1011d): поток, который вышел, но чей exit ещё не дошёл (terminate → setImmediate), Node дождётся сам.
    const d = require('./exec-worker').diskThreads();
    if (d.stuck) {
      // Застрявшим бывает поток «Файлов» (срок END_MS) и чтение диска в главном процессе (diskRead, срок у каждого свой — t490).
      const why = [];
      if (d.stuck > d.stuckReads) why.push(`поток «Файлов» застрял — вызов диска не вернулся за ${require('./exec-worker').END_MS / 1000} с`);
      if (d.stuckReads) why.push(`чтение диска «Файлов» в главном процессе не вернулось за ${d.readMs / 1000} с`);
      log(`выход: ${why.join('; ')} (застрявших ${d.stuck}, всего ${d.alive}); процесс гасит себя сам`);
      process.kill(process.pid);
    } else if (d.alive) log(`выход: поток или чтение диска «Файлов» ещё не закончились, не застряли (всего ${d.alive}) — обычный выход`);
  });
  process.on('exit', (code) => log(`process exit ${code}`));
}
