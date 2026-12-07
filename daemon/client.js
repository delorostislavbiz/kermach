// @ts-check
// Клиент демона терминалов — для главного процесса, окон и плагинов.
// ensureDaemon() находит живого демона или запускает нового (отдельно от себя, без окна) и подключается.
// События демона приходят как события клиента: 'data', 'created', 'updated', 'exit', 'hook' (событие хука вкладки), 'close'.

const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { PROTOCOL_VERSION, PIPE, LEGACY_PIPE, KEY_FILE, lineReader, frame } = require('./protocol');

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Срок ответа на короткий вопрос плагина (t1999): readTab, writeTab и terminals в src/main/terminals.js.
 * Демон жив, но завис — канал не закрывается, и без срока вызов ждал бы вечно: сверка «Роадмапа» и опрос вставших карт вставали молча.
 * Тот же срок (t2022): hello в connectTo — ошибка с code 'timeout' и текстом «демон не ответил за 15 с»; list для окна «Проекты»
 * (числа вкладок и пометка «идёт во вкладке» в src/main/projects-window.js).
 */
const ANSWER_MS = 15000;

/** Ключ канала из файла демона (t275); нет файла — пусто: старый демон ключа не пишет и не спрашивает. */
function readKey() {
  try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; }
}

class DaemonClient extends EventEmitter {
  /** @param {net.Socket} sock */
  constructor(sock) {
    super();
    this.sock = sock;
    this.daemonPid = 0;
    /** Файл настроек для claude --settings (хуки на приёмник демона). Пусто — демон старый, claude без хуков. */
    this.hooksSettings = '';
    /** Флаги -c хука SessionStart для codex (t777). Пусто — демон старый, codex без хука. @type {string[]} */
    this.codexHookArgs = [];
    /** Как запущен демон, если его запустил этот клиент: 'rundll32' или 'напрямую'. @type {string} */
    this.spawnedVia = '';
    this.nextId = 1;
    /** timer — срок ответа (t1999), если его задал вызывающий. @type {Map<number, { resolve: Function, reject: Function, sync?: (msg: any) => void, timer?: NodeJS.Timeout }>} */
    this.pending = new Map();
    /** Канал закрыт: запросы сразу получают отказ (t191). Иначе запись в закрытый сокет глушится, 'close' уже был — ответа не будет никогда. */
    this.closed = false;
    // Строки, а не Buffer (t2099): иначе буква UTF-8 на стыке кусков 64 КБ превращается в «�».
    sock.setEncoding('utf8');
    sock.on('data', lineReader((msg) => this.onMessage(msg)));
    sock.on('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('канал к демону закрыт')); }
      this.pending.clear();
      this.emit('close');
    });
    sock.on('error', () => {});
  }

  /** @param {any} msg */
  onMessage(msg) {
    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      // Нет записи — ответ опоздал: срок вышел, вызывающий уже получил отказ (t1999).
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      // sync срабатывает сразу, до разбора следующих кадров, — нужен attach, чтобы снимок лёг раньше живого вывода.
      if (p.sync) p.sync(msg);
      if (msg.ok) p.resolve(msg);
      else p.reject(Object.assign(new Error(msg.error), { reply: msg }));
    } else if (msg.ev) {
      this.emit(msg.ev, msg);
    }
  }

  /**
   * Запрос с ответом.
   * ms — срок ответа (t1999); без него ждём, пока демон ответит или канал закроется. Срок вышел — отказ с code 'timeout'
   * и текстом «демон не ответил за N с», запрос забыт: поздний ответ демона пропускается. Сам запрос не повторяется:
   * команда могла уже дойти до демона (write — во вкладку), решает вызывающий.
   * @param {string} cmd @param {Record<string, any>} [fields] @param {(msg: any) => void} [sync] @param {number} [ms]
   * @returns {Promise<any>}
   */
  request(cmd, fields = {}, sync, ms) {
    // Тот же текст, что у запросов, ждавших ответа при обрыве: для connectSettled (t198) он значит «демон выходит» только у hello —
    // первого запроса свежего канала, где closed ещё false.
    if (this.closed || this.sock.destroyed) return Promise.reject(new Error('канал к демону закрыт'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      /** @type {{ resolve: Function, reject: Function, sync?: (msg: any) => void, timer?: NodeJS.Timeout }} */
      const p = { resolve, reject, sync };
      if (ms && ms > 0) {
        p.timer = setTimeout(() => {
          if (this.pending.get(id) !== p) return;
          this.pending.delete(id);
          reject(Object.assign(new Error(`демон не ответил за ${Math.round(ms / 1000)} с`), { code: 'timeout', cmd }));
        }, ms);
      }
      this.pending.set(id, p);
      this.sock.write(frame({ id, cmd, ...fields }));
    });
  }

  /** Запрос без ответа — для нажатий клавиш и смены размера. @param {string} cmd @param {Record<string, any>} [fields] */
  send(cmd, fields = {}) {
    this.sock.write(frame({ cmd, ...fields }));
  }

  /**
   * Подключиться к выводу терминала. onData получает сначала снимок экрана, потом живой вывод —
   * без пропусков и повторов: всё, что демон прислал до ответа, уже есть в снимке.
   * @param {string} sid @param {{ cols?: number, rows?: number }} size @param {(data: string) => void} onData
   */
  async attach(sid, size, onData) {
    let live = false;
    const handler = (/** @type {any} */ m) => { if (live && m.sid === sid) onData(m.data); };
    this.on('data', handler);
    try {
      const r = await this.request('attach', { sid, ...size }, (msg) => {
        if (msg.ok) { onData(msg.snapshot); live = true; }
      });
      return {
        cols: r.cols,
        rows: r.rows,
        detach: () => { this.off('data', handler); this.send('detach', { sid }); },
      };
    } catch (e) {
      this.off('data', handler);
      throw e;
    }
  }

  close() {
    this.closed = true;
    this.sock.end();
  }
}

/**
 * Подключиться к живому демону. null — демона нет.
 * Демон другой версии договора — ошибка с code 'version'.
 * @param {{ role?: string, name?: string, version?: number }} [o]
 * @returns {Promise<DaemonClient | null>}
 */
async function connect(o = {}) {
  const c = await connectTo(PIPE, o);
  // Канал до t1307: живой старый демон переходит на новое имя только со своего перезапуска.
  return c || !LEGACY_PIPE ? c : connectTo(LEGACY_PIPE, o);
}

/** connect к одному каналу. @param {string} pipe @param {{ role?: string, name?: string, version?: number }} o @returns {Promise<DaemonClient | null>} */
function connectTo(pipe, { role = 'client', name = '', version = PROTOCOL_VERSION }) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(pipe);
    const noDaemon = () => resolve(null);
    sock.once('error', noDaemon);
    sock.once('connect', async () => {
      sock.off('error', noDaemon);
      const c = new DaemonClient(sock);
      try {
        // Файл читается при каждом подключении: у нового демона новый ключ.
        // Срок ANSWER_MS (t2022): демон принял подключение и завис — без срока ждали бы вечно connect, ensureDaemon и все, кто ждёт связь.
        const r = await c.request('hello', { v: version, role, name, key: readKey() }, undefined, ANSWER_MS);
        c.daemonPid = r.pid;
        c.hooksSettings = String(r.hooksSettings || '');
        c.codexHookArgs = Array.isArray(r.codexHookArgs) ? r.codexHookArgs.map(String) : [];
        resolve(c);
      } catch (e) {
        c.close();
        // Срок вышел: зависший демон канал не читает, мягкое закрытие (end) до него не дойдёт — сокет висел бы открытым. Рвём сами (t2022).
        if (/** @type {any} */ (e).code === 'timeout') sock.destroy();
        const reply = /** @type {any} */ (e).reply;
        if (reply && reply.error === 'version') {
          reject(Object.assign(new Error(`у демона версия договора ${reply.v}, у клиента ${version}`), { code: 'version' }));
        } else if (reply && reply.error === 'key') {
          reject(Object.assign(new Error('демон не принял ключ канала'), { code: 'key' }));
        } else {
          reject(e);
        }
      }
    });
  });
}

/**
 * Найти живого демона или запустить нового и подключиться к нему.
 * Два окна запустились одновременно — второй демон увидит занятый канал и выйдет, оба окна попадут к первому.
 * @param {{ role?: string, name?: string }} [o]
 */
async function ensureDaemon(o = {}) {
  let c = await connectSettled(o);
  if (c) return c;
  let via = spawnDaemon();
  // [kermach-next] D-002 (docs/divergence-register.md). The started daemon may have left with code 0: the pipe of a
  // daemon that was just killed was not released yet. Then nobody will ever listen, and the frozen `main` answered
  // «демон не ответил за 10 с». The daemon is started again while nobody listens — RESTART_AT after the first start,
  // within the same wait. The client cannot see that the process has left (rundll32 starts it, there is no handle),
  // so it goes by time: a start takes 0.35–0.5 s (measured 05.12, both daemons). A start that is only slow gets a
  // second daemon beside it, which finds the pipe taken and leaves — as with two windows started at once.
  const startedAt = Date.now();
  let restarts = 0;
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    c = await connectSettled(o);
    if (c) { c.spawnedVia = via; return c; }
    if (restarts < RESTART_AT.length && Date.now() - startedAt >= RESTART_AT[restarts]) {
      restarts++;
      via = spawnDaemon();
    }
  }
  throw new Error('демон не ответил за 10 с');
}

/** [kermach-next] D-002: when the daemon is started again, ms after the first start, while nobody listens. */
const RESTART_AT = [3000, 6000];

/**
 * connect, но демон в момент выхода (канал закрылся во время hello) — не ошибка: ждём, пока он выйдет, и тогда «демона нет».
 * Сразу запускать нового нельзя: старый может ещё держать канал, новый увидит его занятым и выйдет (t198).
 * Ошибка версии договора — как раньше.
 * @param {{ role?: string, name?: string }} o
 */
async function connectSettled(o) {
  let keyError = null;
  for (let i = 0; i < 50; i++) {
    try {
      return await connect(o);
    } catch (e) {
      // Отказ по ключу — файл ещё от прошлого демона, новый пишет свой (t275): ждём так же. Не дождались — это ошибка, а не «демона нет».
      if (/** @type {any} */ (e).code === 'key') keyError = e;
      else if (/** @type {any} */ (e).code === 'version' || /** @type {any} */ (e).message !== 'канал к демону закрыт') throw e;
      await sleep(100);
    }
  }
  if (keyError) throw keyError;
  return null;
}

/**
 * [kermach-next] The daemon file to start. `KERMACH_DAEMON_ENTRY` replaces it for tests of another daemon build.
 * An installed app ignores the variable: its code lies in `resources\app`, and nothing in the environment of the user
 * or of a tab may point the app, or the CLI of the installed app, at another file.
 * @param {{ env?: NodeJS.ProcessEnv, dir?: string, channel?: string }} [o] for tests
 */
function daemonEntry(o = {}) {
  const dir = o.dir || __dirname;
  const other = String((o.env || process.env).KERMACH_DAEMON_ENTRY || '');
  const installed = /[\\/]resources[\\/]app[\\/]/i.test(dir + path.sep);
  if (other && !installed && path.isAbsolute(other) && fs.existsSync(other)) return other;
  // The switch (plan 03 S1). Channel `next`: the Effect daemon is the default, KERMACH_DAEMON_IMPL=legacy switches back.
  // Stable channel: the legacy daemon is the default, KERMACH_DAEMON_IMPL=next switches. Without the bundle — legacy.
  const next = path.join(dir, '..', 'dist', 'daemon-next.cjs');
  const platform = require('./platform');
  const impl = platform.envOf(o.env || process.env, 'DAEMON_IMPL');
  const channel = o.channel !== undefined ? o.channel : platform.channelOf(o.env || process.env);
  const wantNext = impl === 'next' || (channel === 'next' && impl !== 'legacy');
  if (wantNext && fs.existsSync(next)) return next;
  return path.join(dir, 'daemon.js');
}

/**
 * Запустить демона отдельно от себя, без окна. Возвращает, каким способом запущен.
 * На Windows — через rundll32 (ShellExecute): так демон не получает по наследству дескрипторы нашего процесса.
 * Прямой spawn из Electron в первые секунды отдаёт демону служебный канал, который Chromium открыл для своего процесса.
 * Тогда окно при выходе ждёт закрытия этого канала, то есть пока жив демон, — вечно, и держит блокировку «программа открыта».
 * Проба: spikes\quit-hang — прямой запуск завис 7 раз из 7, через rundll32 вышел 6 из 6.
 */
function spawnDaemon() {
  /** @type {import('child_process').SpawnOptions} */
  const opts = {
    detached: true,
    stdio: 'ignore',
    // Иначе демон держит папку, из которой его запустили, и её нельзя удалить или переименовать.
    cwd: os.homedir(),
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  };
  // [kermach-next] D-012: the starter names its channel to the daemon on the command line.
  const channel = require('./platform').channelOf(process.env);
  const args = daemonArgs(daemonEntry({ channel }), channel);
  const rundll = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe');
  if (process.platform === 'win32' && fs.existsSync(rundll)) {
    spawn(rundll, ['shell32.dll,ShellExec_RunDLL', process.execPath, ...args], opts).unref();
    return 'rundll32';
  }
  spawn(process.execPath, args, opts).unref();
  return 'напрямую';
}

/**
 * [kermach-next] D-012 (docs/divergence-register.md). The command line of a daemon: its file and the channel of the
 * starter, always by a word (`stable`, never an empty string: rundll32 carries one string of arguments). The channel
 * is not put into the environment: the daemon gives its environment to every tab. The next daemon checks the word
 * against its own package.json; the legacy daemon reads no command line.
 * @param {string} entry @param {string} channel '' — stable @returns {string[]}
 */
function daemonArgs(entry, channel) {
  return [entry, '--channel', channel === 'next' ? 'next' : 'stable'];
}

module.exports = { connect, ensureDaemon, DaemonClient, ANSWER_MS, daemonEntry, daemonArgs };
