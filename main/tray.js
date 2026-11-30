// @ts-check
// Значок Kermach у часов (t2116, пожелание пользователей 22.11): виден, пока открыто окно программы или жив демон с вкладками.
// Меню: «Открыть Kermach», строка «Демон работает · N агентов» (только чтение), «Выключить демона».
// Кто держит значок. Окно открыто — главный процесс (startMain). Последнее окно закрылось, а у демона есть вкладки, — главный
// процесс на выходе запускает лёгкий держатель (holder): тот же exe с --tray, без окон, своя папка Chromium, свой канал.
// Сам главный процесс без окон не остаётся (решение t176: закрыто последнее окно — программа выходит, опросы Codex, лимитов,
// автоматизаций не живут без окна). Демон окон и значков не создаёт: он отдельный node-процесс без Electron.
// Держатель подключается к демону ролью tray — демон её не считает при выходе по простою (daemon.js checkIdle) — и выходит,
// когда связь закрылась (демон вышел) или когда открылась программа (она пишет в его канал «bye» и рисует свой значок).
// «Выключить демона» — штатная полная остановка stop-all.js (shutdown демону, ожидание выхода, добивание зависшего по снимку)
// с вопросом всегда: число агентов и что с ними будет. Из главного процесса закрываются и окна: иначе окно проекта на просьбу
// о вкладках подняло бы демона заново (daemon-link ensure).
// Выключатель: KERMACH_TRAY=0 — значка нет; своя папка данных (KERMACH_DATA — проверки и пробы) — тоже нет, если не KERMACH_TRAY=1
// (как уведомления, notify.js). Так гейт не рисует значков у часов Ростислава.

const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { envOf } = require('../daemon/platform');

/** Опрос списка вкладок у демона для строки состояния, мс. list — ответ из памяти демона, десятки мс. */
const POLL_MS = 5000;
const ICON16 = path.join(__dirname, '..', 'icons', 'kermach-16.png');
const ICON32 = path.join(__dirname, '..', 'icons', 'kermach-32.png');

/** Подмены пробы: класс Tray и запуск процессов — значок не рисуется, держатель не запускается. @type {{ Tray?: any, spawn?: (file: string, args: string[]) => void }} */
let probe = {};
/** @param {typeof probe} p */
const setProbe = (p) => { probe = p || {}; };

/** Значок включён. @param {NodeJS.ProcessEnv} [env] */
function enabled(env = process.env) {
  const v = envOf(env, 'TRAY');
  if (v === '0') return false;
  if (v === '1') return true;
  return !envOf(env, 'DATA');
}

/** Канал держателя — свой на папку данных, как у одного экземпляра программы (single-instance.js). @param {string} dataDir */
function holderPipe(dataDir) {
  const id = crypto.createHash('sha1').update(path.resolve(dataDir).toLowerCase()).digest('hex').slice(0, 12);
  if (process.platform === 'win32') return `\\\\.\\pipe\\kermach-tray-${id}`;
  return path.join(require('os').tmpdir(), `kermach-tray-${id}.sock`);
}

/** Агентов во вкладках: всё, что не «Терминал» (claude, codex, кредиты, агенты из системы). @param {any[]} sessions */
const agentsOf = (sessions) => sessions.filter((s) => s.meta && s.meta.kind && s.meta.kind !== 'shell').length;

/**
 * Пункты меню. Три пункта, между вторым и третьим черта: выключение не стоит вплотную к «Открыть».
 * @param {{ t: (k: string, ru: string, v?: any) => string, n: (k: string, n: number, ru: [string, string, string]) => string,
 *   sessions: any[] | null, open: () => void, stop: () => void }} o sessions — null, когда демона нет
 */
function template(o) {
  const status = o.sessions
    ? o.n('tray.status', agentsOf(o.sessions), ['Демон работает · {n} агент', 'Демон работает · {n} агента', 'Демон работает · {n} агентов'])
    : o.t('tray.noDaemon', 'Демон не запущен');
  return [
    { id: 'open', label: o.t('tray.open', 'Открыть Kermach'), click: o.open },
    { id: 'status', label: status, enabled: false },
    { type: /** @type {const} */ ('separator') },
    { id: 'stop', label: o.t('tray.stop', 'Выключить демона…'), enabled: !!o.sessions, click: o.stop },
  ];
}

/**
 * Значок с меню и опросом. list — список вкладок или null (демона нет).
 * @param {{ log: (m: string) => void, t: any, n: any, list: () => Promise<any[] | null>, open: () => void, stop: () => void }} o
 */
function create(o) {
  const { Tray, Menu, nativeImage } = require('electron');
  const TrayC = probe.Tray || Tray;
  const img = nativeImage.createFromPath(ICON16);
  if (fs.existsSync(ICON32)) img.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(ICON32) });
  const tray = new TrayC(img);
  let sig = '';
  /** @type {any[] | null} */
  let last = null;
  let gone = false;
  /** @param {any[] | null} sessions */
  const draw = (sessions) => {
    last = sessions;
    const items = template({ t: o.t, n: o.n, sessions, open: o.open, stop: o.stop });
    const s = JSON.stringify(items.map((i) => [i.label, i.enabled]));
    if (s === sig || gone) return;
    sig = s;
    tray.setToolTip(`Kermach — ${items[1].label}`);
    tray.setContextMenu(Menu.buildFromTemplate(items));
  };
  const poll = () => o.list().then(draw, () => draw(null));
  draw(null);
  poll();
  const timer = setInterval(poll, POLL_MS);
  timer.unref();
  tray.on('click', () => o.open());
  o.log('значок у часов: показан');
  return {
    tray,
    poll,
    /** Сколько вкладок у демона по последнему опросу; null — демона нет. */
    sessions: () => last,
    destroy() {
      if (gone) return;
      gone = true;
      clearInterval(timer);
      try { tray.destroy(); } catch { /* уже убран */ }
    },
  };
}

/** list у клиента демона со сроком. @param {any} d */
function listOf(d) {
  if (!d) return Promise.resolve(null);
  return Promise.race([
    d.request('list').then((/** @type {any} */ r) => (r && Array.isArray(r.sessions) ? r.sessions : null)),
    new Promise((r) => setTimeout(() => r(null), 2000)),
  ]);
}

/**
 * Запуск программы или держателя отдельно от себя. Через rundll32, как демон (client.js spawnDaemon): прямой spawn из Electron
 * отдаёт ребёнку служебный канал Chromium, и выходящий процесс ждёт ребёнка вечно.
 * @param {string[]} args
 */
function launch(args) {
  const { app } = require('electron');
  const full = [...(process.defaultApp ? [app.getAppPath()] : []), ...args];
  if (probe.spawn) { probe.spawn(process.execPath, full); return; }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  /** @type {import('child_process').SpawnOptions} */
  const opts = { detached: true, stdio: 'ignore', cwd: require('os').homedir(), windowsHide: true, env };
  const rundll = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe');
  if (process.platform === 'win32' && fs.existsSync(rundll)) spawn(rundll, ['shell32.dll,ShellExec_RunDLL', process.execPath, ...full], opts).unref();
  else spawn(process.execPath, full, opts).unref();
}

/** Сказать держателю «bye»: программа открылась и рисует свой значок. @param {string} dataDir */
function byeHolder(dataDir) {
  return new Promise((resolve) => {
    const s = net.connect(holderPipe(dataDir));
    s.on('connect', () => { s.end('bye\n'); resolve(true); });
    s.on('error', () => resolve(false));
  });
}

/**
 * Значок главного процесса. Возвращает handOff — звать на quit: запускает держателя, если демон жив и у него есть вкладки.
 * @param {{ dataDir: string, log: (m: string) => void, link: { current: () => any }, open: () => void, stopAll: () => Promise<unknown>,
 *   noHandOff: () => boolean }} c noHandOff — выход без держателя: полная остановка, перезапуск
 */
function startMain(c) {
  const i18n = require('./i18n');
  byeHolder(c.dataDir).then((was) => { if (was) c.log('значок у часов: держатель закрыт — значок держит программа'); });
  const t = create({ log: c.log, t: i18n.t, n: i18n.n, list: () => listOf(c.link.current()), open: c.open, stop: () => { c.stopAll(); } });
  return {
    ...t,
    handOff() {
      const s = t.sessions();
      t.destroy();
      if (c.noHandOff()) return;
      if (!s || !s.length || !c.link.current()) { c.log('значок у часов: на выходе держатель не нужен — у демона нет вкладок или демона нет'); return; }
      launch(['--tray']);
      c.log(`значок у часов: на выходе запущен держатель (вкладок у демона ${s.length})`);
    },
  };
}

/**
 * Держатель значка: процесс без окон. Ветка main.js до одного экземпляра и до папки Chromium программы.
 * @param {string} dataDir
 */
function holder(dataDir) {
  const { app } = require('electron');
  const logFile = path.join(dataDir, 'logs', 'tray.log');
  /** @param {string} m */
  const log = (m) => { try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); fs.appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${m}\n`); } catch { /* журнал не обязателен */ } };
  process.on('uncaughtException', (e) => { log(`ошибка: ${e && e.stack || e}`); app.exit(1); });
  require('electron').dialog.showErrorBox = (title, text) => log(`окно ошибки не показано: ${title}: ${text}`);
  app.setPath('userData', path.join(dataDir, 'chromium-tray'));
  // Окон нет — процесс видеокарты не нужен: без него держатель легче (замер — spikes\t2116-tray\result.txt).
  app.disableHardwareAcceleration();
  // Окон нет; скрытое окно-родитель вопроса (stop-all parentWindow) закрывается — выход не по нему.
  app.on('window-all-closed', () => {});
  if (!enabled()) { log('значок выключен (KERMACH_TRAY=0 или своя папка данных) — выхожу'); app.exit(0); return; }
  // Проба (spikes\t2116-tray): подмена класса Tray модулем из KERMACH_TRAY_PROBE — только со своей папкой данных, у человека её нет.
  const probeFile = envOf(process.env, 'TRAY_PROBE');
  if (probeFile && envOf(process.env, 'DATA')) setProbe(require(probeFile));
  const settings = require('./settings');
  settings.load(dataDir);
  require('./i18n').init({ dataDir, log });
  const i18n = require('./i18n');
  const stop = require('./stop-all');
  const { connect } = require('../daemon/client');
  /** @type {ReturnType<typeof create> | null} */
  let t = null;
  const quit = (/** @type {string} */ why) => { log(`выхожу: ${why}`); if (t) t.destroy(); app.quit(); };
  const server = net.createServer((sock) => {
    sock.setEncoding('utf8');
    sock.on('data', (d) => { if (String(d).includes('bye')) quit('открылась программа'); });
    sock.on('error', () => {});
  });
  server.on('error', (e) => { log(`канал держателя занят (${/** @type {any} */ (e).code}) — держатель уже есть`); app.exit(0); });
  server.listen(holderPipe(dataDir), () => {
    app.whenReady().then(async () => {
      /** @type {any} */
      let d = null;
      try { d = await Promise.race([connect({ role: 'tray', name: `tray ${process.pid}` }), new Promise((_r, j) => setTimeout(() => j(new Error('срок 3 с')), 3000))]); } catch (e) { d = null; log(`демон не ответил: ${e}`); }
      if (!d) { quit('демона нет'); return; }
      d.on('close', () => { if (!stop.stopping()) quit('демон вышел'); });
      const link = { current: () => d, stop: () => {} };
      t = create({
        log, t: i18n.t, n: i18n.n, list: () => listOf(d),
        open: () => { log('открываю программу'); launch([]); },
        stop: () => { stop.stopAll({ log, link, tray: { windows: false } }).catch((e) => log(`выключение не удалось: ${e && e.stack || e}`)); },
      });
      log(`держатель значка: демон ${d.daemonPid}`);
    });
  });
}

module.exports = { enabled, holderPipe, template, agentsOf, create, startMain, holder, setProbe, launch, POLL_MS };
