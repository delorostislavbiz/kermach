// Daemon on Effect (plan 7) — entry point, bundled to dist/daemon-next.cjs.
// STATE OF THE PORT: log, pipe (incl. the legacy pipe check), channel key, hello gate, idle exit that ignores `tray`,
// terminals: `create`, `list`, `write`, `read` (text), `kill`, events `created` and `exit`, sessions.json, tab environment,
// `shutdown` that kills the trees. Not done: attach/detach, resize, update, agent states, hook receiver, sleep, warm.
// Every command that is not ported answers `не перенесено: <cmd>` — never a silent success.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { Cause, Deferred, Effect, Exit, Fiber, Queue } from 'effect';
import protocol from '../protocol.js';
import platform from '../platform.js';
import { checkHello } from './core/hello.ts';
import { openLog, type LogFn } from './infra/Log.ts';
import ownRoot from '../own-root.js';
import { Session, type Native, type Peer } from './domain/Session.ts';
import { mergeMeta } from './core/merge-meta.ts';
import { onHook, type HookCtx } from './domain/hooks.ts';
import { makeHookFiles } from './infra/HookFiles.ts';

const { PROTOCOL_VERSION, PIPE, LEGACY_PIPE, DATA_DIR, KEY_FILE, lineReader, frame } = protocol;
const LOG_FILE = path.join(DATA_DIR, 'logs', 'daemon.log');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const IDLE_MS = Number(platform.envOf(process.env, 'IDLE_MS')) || 10000;
// Порог сна вкладок Claude (t1751): KERMACH_SLEEP_MIN в минутах (дробь — для проб), 0 — не усыплять, нет переменной — 60 мин.
// Пункт «Настроек» окно присылает запросом sleep; переменная главнее: ею пользуются пробы.
const SLEEP_ENV = (() => {
  const v = platform.envOf(process.env, 'SLEEP_MIN');
  const n = Number(v);
  return v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? null : n;
})();
// Прогрев кеша (t1826): раз в WARM_MIN минут, предел WARM_MAX_H часов от последнего настоящего хода или ввода.
const numEnv = (k: string, dflt: number): number => {
  const v = platform.envOf(process.env, k);
  const n = Number(v);
  return v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? dflt : n;
};
const WARM_MS = (numEnv('WARM_MIN', 50) || 50) * 60000;
const WARM_MAX_MS = numEnv('WARM_MAX_H', 4) * 3600000;
const WARM_LOOK_MS = Math.min(30000, Math.max(2000, WARM_MS / 10));
// Обёртки строки состояния Claude и хука Codex — отдельные файлы: их запускают Claude и Codex командой node <файл>.
// Лежат в папке daemon рядом с папкой сборки (dist/daemon-next.cjs → daemon/); у прежнего демона — его же папка.
const SCRIPTS = path.resolve(path.dirname(process.argv[1] || ''), '..', 'daemon');
const NEEDS_SESSION = new Set(['attach', 'detach', 'read', 'write', 'resize', 'update', 'kill', 'seen', 'runs']);
// Запись sessions.json: первая — сразу; следующие в пределах SAVE_MS — одной записью в конце окна (как в daemon.js).
const SAVE_MS = 1000;
const TREE_KILL_MS = 5000;

const log: LogFn = openLog(LOG_FILE);

// Необработанная ошибка (t1456) — в журнал: stderr демона никто не читает. Строку «упал: …» окно показывает человеку.
function startFail(err: unknown): never {
  const e = err as { stack?: string; message?: string } | undefined;
  log(`необработанная ошибка: ${(e && e.stack) || err}`);
  log(`упал: ${String((e && e.message) || err).split('\n')[0]}`);
  process.exit(1);
}
process.on('uncaughtException', startFail);

// Модули с собственным кодом — после журнала (t1456): установщики 1.0.0 и 1.0.1 вышли без node_modules,
// и require('node-pty') ронял демона раньше первой строки журнала. Поэтому не import, а require после openLog.
const load = createRequire(process.argv[1] || path.join(process.cwd(), 'daemon-next.cjs'));
function need<T>(name: string, get: () => T): T {
  try {
    return get();
  } catch (e) {
    log(`упал: модуль ${name} не загрузился — ${String((e as Error)?.message || e).split('\n')[0]}`);
    process.exit(1);
  }
}
const native: Native = {
  pty: need('node-pty', () => load('node-pty')),
  Terminal: need('@xterm/headless', () => load('@xterm/headless')).Terminal,
  Unicode11Addon: need('@xterm/addon-unicode11', () => load('@xterm/addon-unicode11')).Unicode11Addon,
  SerializeAddon: need('@xterm/addon-serialize', () => load('@xterm/addon-serialize')).SerializeAddon,
};

interface Conn {
  readonly sock: net.Socket;
  ready: boolean;
  role: string;
  name: string;
  /** Это же соединение, как его видит терминал (подписка на вывод). */
  peer: Peer;
}
type Signal =
  | { readonly _tag: 'Open'; readonly c: Conn }
  | { readonly _tag: 'Line'; readonly c: Conn; readonly msg: any }
  | { readonly _tag: 'Close'; readonly c: Conn }
  | { readonly _tag: 'Idle' }
  | { readonly _tag: 'Dir'; readonly c: Conn; readonly id: unknown; readonly msg: any; readonly st: string }
  | { readonly _tag: 'PidReady'; readonly c: Conn; readonly id: unknown; readonly s: Session }
  | { readonly _tag: 'PidFail'; readonly c: Conn; readonly id: unknown; readonly s: Session; readonly err: unknown }
  | { readonly _tag: 'Exited'; readonly s: Session; readonly code: number }
  | { readonly _tag: 'Hook'; readonly source: string; readonly e: any; readonly tabKey: string }
  | { readonly _tag: 'Save' }
  | { readonly _tag: 'Look'; readonly what: 'sleep' | 'warm' };

/**
 * Ошибка запуска терминала для человека. Папку node-pty подменили при живом демоне (перенос новой версии): conpty.dll
 * по старому пути нет, новые терминалы не открываются, пока демон не перезапущен (t1216, d276). Остальные — как есть.
 */
const spawnError = (msg: string): string =>
  /Cannot find conpty\.dll/i.test(msg)
    ? `Файлы программы заменены, пока она работала: новый терминал не открыть. Остановите программу полностью («Остановить всё» в окне «Проекты») и откройте снова. (${msg})`
    : msg;

/** Папку проверяем без синхронного вызова (t1301): existsSync на выключенном сетевом хосте держал весь демон 21 с. */
const dirState = (dir: string): Promise<string> =>
  fs.promises.stat(dir).then(
    (st) => (st.isDirectory() ? 'ok' : 'none'),
    () => 'none',
  );

const send = (c: Conn, msg: unknown): void => {
  if (!c.sock.destroyed) c.sock.write(frame(msg));
};
/** Ответ на запрос. Запрос без id (нажатия клавиш) ответа не ждёт. */
const reply = (c: Conn, id: unknown, data: object = {}): void => {
  if (id !== undefined) send(c, { id, ok: true, ...data });
};
const fail = (c: Conn, id: unknown, error: string): void => {
  if (id !== undefined) send(c, { id, ok: false, error });
};

/** What the pipe turned out to be when the daemon tried to take it. */
type Taken = 'listening' | 'busy';

/** A live daemon from before t1307 listens on the legacy pipe (t1316): if it answers, this daemon is not needed. */
const legacyDaemonAlive: Effect.Effect<boolean> = Effect.callback<boolean>((resume) => {
  if (!LEGACY_PIPE) return resume(Effect.succeed(false));
  const probe = net.connect(LEGACY_PIPE);
  const done = (alive: boolean, why: string): void => {
    clearTimeout(timer);
    probe.destroy();
    if (alive) log(why);
    resume(Effect.succeed(alive));
  };
  // Старого канала нет — ENOENT сразу; занятый канал (EBUSY) — тоже живой демон; молчит дольше 1 с — слушаем свой.
  const timer = setTimeout(() => done(false, ''), 1000);
  probe.once('connect', () => done(true, `на старом канале ${LEGACY_PIPE} слушает живой демон, выхожу`));
  probe.once('error', (e: NodeJS.ErrnoException) =>
    done(e.code === 'EBUSY', `старый канал ${LEGACY_PIPE} занят живым демоном, выхожу`),
  );
});

const listen = (server: net.Server): Effect.Effect<Taken> =>
  Effect.callback<Taken>((resume) => {
    server.once('error', (e: NodeJS.ErrnoException) => {
      // Канал уже занят другим демоном — этот лишний.
      if (e.code === 'EADDRINUSE') log('канал занят другим демоном, выхожу');
      else log(`ошибка канала: ${e}`);
      resume(Effect.succeed('busy'));
    });
    server.listen(PIPE, () => resume(Effect.succeed('listening')));
  });

/**
 * Ключ канала — в файл, только когда канал уже наш: лишний демон с EADDRINUSE сюда не доходит и чужой ключ не переписывает.
 * Через временный файл: клиент не прочитает половину. 0o600 — на Mac чужим не читать; на Windows права от папки данных.
 */
function writeKey(key: string): void {
  const tmp = `${KEY_FILE}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, key, { mode: 0o600 });
    fs.renameSync(tmp, KEY_FILE);
  } catch (e) {
    log(`не записал ключ канала ${KEY_FILE}: ${(e as NodeJS.ErrnoException).code || e} — окна не подключатся`);
  }
}

const daemon = Effect.gen(function* () {
  if (yield* legacyDaemonAlive) return;
  const key = crypto.randomBytes(32).toString('hex');
  const inbox = yield* Queue.unbounded<Signal>();
  const stopped = yield* Deferred.make<void>();
  const clients = new Set<Conn>();
  const sessions = new Map<string, Session>();
  const hookToken = crypto.randomBytes(32).toString('hex');
  const emit = (sig: Signal): void => void Queue.offerUnsafe(inbox, sig);
  const broadcast = (msg: unknown): void => {
    for (const c of clients) if (c.ready) send(c, msg);
  };
  let lastSave = 0;
  let saveTimer: NodeJS.Timeout | null = null;
  const writeSessions = (): void => {
    lastSave = Date.now();
    try {
      const tmp = SESSIONS_FILE + '.tmp';
      const list = [...sessions.values()].map((s) => s.desc);
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, savedAt: new Date().toISOString(), sessions: list }, null, 2));
      fs.renameSync(tmp, SESSIONS_FILE);
    } catch (e) {
      log(`не записал ${SESSIONS_FILE}: ${e}`);
    }
  };
  const saveSessions = (): void => {
    if (saveTimer) return;
    const wait = lastSave + SAVE_MS - Date.now();
    if (wait <= 0) return writeSessions();
    saveTimer = setTimeout(() => emit({ _tag: 'Save' }), wait);
  };
  const flushSessions = (): void => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    writeSessions();
  };
  let shuttingDown = false;
  let idle: Fiber.Fiber<unknown, unknown> | null = null;

  // Node callbacks only put signals into the inbox; one fiber below applies them in order.
  const server = net.createServer((sock) => {
    const c: Conn = { sock, ready: false, role: '', name: '', peer: null as unknown as Peer };
    c.peer = {
      send: (m) => send(c, m),
      reply: (i, extra) => reply(c, i, extra),
      fail: (i, error) => fail(c, i, error),
    };
    Queue.offerUnsafe(inbox, { _tag: 'Open', c });
    // Строки, а не Buffer (t2099): иначе буква UTF-8 на стыке кусков 64 КБ превращается в «�».
    sock.setEncoding('utf8');
    sock.on(
      'data',
      lineReader((msg: any) => Queue.offerUnsafe(inbox, { _tag: 'Line', c, msg })),
    );
    sock.on('close', () => Queue.offerUnsafe(inbox, { _tag: 'Close', c }));
    sock.on('error', () => {});
  });
  if ((yield* listen(server)) === 'busy') return;

  // Приёмник событий хуков: путь /hook/<откуда>, ключ — заголовок X-Kermach-Token, вкладка — X-Kermach-Tab.
  // X-Terminalus-* — те же заголовки до t1307. Ответ — 200 с пустым телом, всегда и сразу: решений за человека приёмник
  // не принимает. Только POST, чужой ключ — 403, тело не дольше 5 с. Событие — сигналом в общую очередь.
  const hookServer = http.createServer((req, res) => {
    const token = Buffer.from(String(req.headers['x-kermach-token'] || req.headers['x-terminalus-token'] || ''));
    const want = Buffer.from(hookToken);
    const m = /^\/hook\/([a-z]+)$/.exec(req.url || '');
    if (req.method !== 'POST' || !m) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (token.length !== want.length || !crypto.timingSafeEqual(token, want)) {
      log(`приёмник: отверг запрос ${req.url} — ${token.length ? 'чужой ключ' : 'без ключа'}`);
      res.writeHead(403);
      res.end();
      return;
    }
    req.setTimeout(5000, () => req.destroy());
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      if (body.length < 1024 * 1024) body += chunk;
    });
    req.on('end', () => {
      res.writeHead(200);
      res.end();
      let e: any;
      try {
        e = JSON.parse(body);
      } catch {
        return log(`приёмник: тело не JSON (${body.length} байт)`);
      }
      emit({
        _tag: 'Hook',
        source: m[1] ?? '',
        e,
        tabKey: String(req.headers['x-kermach-tab'] || req.headers['x-terminalus-tab'] || ''),
      });
    });
    req.on('error', () => {});
  });
  // Порт не дали — демон работает без хуков.
  const hookPort = yield* Effect.promise(
    () =>
      new Promise<number>((resolve) => {
        hookServer.once('error', (e) => {
          log(`ошибка приёмника хуков: ${e}`);
          resolve(0);
        });
        hookServer.listen(0, '127.0.0.1', () => resolve((hookServer.address() as net.AddressInfo).port));
      }),
  );
  hookServer.on('error', (e) => log(`ошибка приёмника хуков: ${e}`));
  const hookCtx: HookCtx = { sessions, log, broadcast, saveSessions, shuttingDown: () => shuttingDown };

  // Описания от прошлого демона (перезагрузка, авария) не затираются: по ним окно предложит вернуть вкладки.
  try {
    if (fs.existsSync(SESSIONS_FILE)) fs.renameSync(SESSIONS_FILE, SESSIONS_FILE.replace(/\.json$/, '.previous.json'));
  } catch (e) {
    log(`не переименовал ${SESSIONS_FILE}: ${e}`);
  }
  writeKey(key);
  log(
    `слушаю ${PIPE}, версия договора ${PROTOCOL_VERSION}; режим ${(process as any).type || 'node'}, папка ${process.cwd()}, родитель ${process.ppid}`,
  );
  // Файл настроек записывает только демон, занявший канал, — лишний демон выходит раньше, не тронув файл рабочего.
  const hookFiles = makeHookFiles({ log, dataDir: DATA_DIR, scripts: SCRIPTS });
  for (const name of ['claude-statusline.js', 'codex-hook.js'])
    if (!fs.existsSync(path.join(SCRIPTS, name)))
      log(`нет файла ${path.join(SCRIPTS, name)} — хуки с ним не заработают`);
  /** Путь для claude --settings и флаги -c хука Codex (t777); отдаются клиентам в ответе на hello. */
  const hooksSettings = hookPort ? hookFiles.writeHooksSettings(hookPort) : '';
  const codexHookArgs = hookPort ? hookFiles.makeCodexHookArgs() : [];
  log(
    hookPort
      ? `приёмник хуков: 127.0.0.1:${hookPort}, файл настроек ${hooksSettings || 'не записан'}`
      : 'приёмника хуков нет — Claude без хуков',
  );
  // Сон и прогрев: таймеры только кладут сигнал в очередь, вкладки смотрит поток очереди.
  let sleepMin = SLEEP_ENV === null ? 60 : SLEEP_ENV;
  let sleepLook: NodeJS.Timeout | null = null;
  /** Как часто смотреть, кого усыпить: четверть порога, от 5 до 30 с. Порог 0 — не смотреть. */
  const planSleep = (): void => {
    if (sleepLook) clearInterval(sleepLook);
    sleepLook = null;
    if (sleepMin > 0)
      sleepLook = setInterval(
        () => emit({ _tag: 'Look', what: 'sleep' }),
        Math.min(30000, Math.max(5000, (sleepMin * 60000) / 4)),
      ).unref();
  };
  planSleep();
  setInterval(() => emit({ _tag: 'Look', what: 'warm' }), WARM_LOOK_MS).unref();
  // Авария в одной команде не должна закрыть все терминалы с агентами. Обработчик запуска (startFail) больше не нужен.
  process.removeListener('uncaughtException', startFail);
  process.on('uncaughtException', (e) => log(`необработанная ошибка: ${e.stack || e}`));

  /** Клиент значка у часов (t2116) не считается: он только смотрит список и сам выходит вместе с демоном. */
  const checkIdle = Effect.gen(function* () {
    const isIdle = sessions.size === 0 && ![...clients].some((c) => c.role !== 'tray');
    if (isIdle && !idle && !shuttingDown) {
      idle = yield* Effect.forkChild(
        Effect.sleep(IDLE_MS).pipe(Effect.andThen(Effect.sync(() => Queue.offerUnsafe(inbox, { _tag: 'Idle' })))),
      );
    } else if (!isIdle && idle) {
      yield* Fiber.interrupt(idle);
      idle = null;
    }
  });

  /** Канал — первым: иначе новое окно, подключившись во время остановки, получит «канал к демону закрыт». */
  const shutdown = Effect.gen(function* () {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close();
    hookServer.close();
    // До kill: после него терминалы уходят из списка, а описания должны остаться для перезагрузки.
    flushSessions();
    // terminate — после pidReady (t1013): без номера он гасит только консоль. Отказ одного не роняет остальных.
    const trees = Promise.all(
      [...sessions.values()].map((s) =>
        s.pidReady
          .catch(() => {})
          .then(() => s.terminate())
          .catch((e) => log(`терминал ${s.sid}: остановка дерева упала — ${(e && e.stack) || e}`)),
      ),
    );
    for (const c of clients) c.sock.end();
    // Выход — только после taskkill: он ребёнок демона и с выходом демона гибнет раньше, чем дойдёт до внуков (t72).
    // Потолок — сумма худших ожиданий одного терминала: номер корня, сверка номера (t141), taskkill.
    const cap = new Promise((r) => setTimeout(r, ownRoot.PID_WAIT_MS + ownRoot.QUERY_MS + TREE_KILL_MS + 1000));
    // Ожидание — не в потоке очереди: сигналы PidReady и Exited применяются и во время остановки, как в прежнем демоне.
    yield* Effect.forkChild(
      Effect.promise(() => Promise.race([trees, cap])).pipe(Effect.andThen(Deferred.succeed(stopped, undefined))),
    );
  });

  /** Сбой в ожидании номера (t1027): без этого запрос остался бы без ответа, а терминал — в sessions. */
  const onPidFail = (c: Conn, id: unknown, s: Session, err: unknown): Effect.Effect<void> =>
    Effect.gen(function* () {
      log(`терминал ${s.sid}: create не закончен — ${(err as Error)?.stack || err}`);
      s.ready = false;
      if (sessions.get(s.sid) === s && !shuttingDown) {
        sessions.delete(s.sid);
        saveSessions();
        void s.terminate();
        yield* checkIdle;
      }
      fail(c, id, 'терминал не запустился: внутренняя ошибка демона, попробуйте открыть вкладку ещё раз');
    });

  /** Терминал открыт: номер корня виден (t909) — журнал, рассылка created и ответ на create. */
  const onPidReady = (c: Conn, id: unknown, s: Session): Effect.Effect<void> =>
    Effect.gen(function* () {
      // Демон останавливается: дерево гасит shutdown, он ждёт тот же pidReady (t1013).
      if (shuttingDown) {
        log(`терминал ${s.sid}: номер ${s.pty.pid || 'не появился'} уже при остановке демона — не открываю`);
        return fail(c, id, 'демон останавливается: терминал не открыт');
      }
      if (!s.pty.pid) {
        log(`терминал ${s.sid} не запустился: ${s.desc.file} в ${s.desc.cwd} — консоль не подключилась`);
        if (sessions.get(s.sid) === s) {
          sessions.delete(s.sid);
          saveSessions();
          void s.terminate();
          yield* checkIdle;
        }
        return fail(c, id, 'терминал не запустился: консоль не подключилась, попробуйте открыть вкладку ещё раз');
      }
      // Номер есть, но терминал уже вышел (Exited снял запись): открывать нечего.
      if (sessions.get(s.sid) !== s) {
        log(
          `терминал ${s.sid} вышел раньше, чем ушёл ответ на create: ${s.desc.file} в ${s.desc.cwd}, pid ${s.pty.pid}`,
        );
        return fail(c, id, 'терминал вышел сразу после запуска');
      }
      s.ready = true;
      log(`открыл терминал ${s.sid}: ${s.desc.file} в ${s.desc.cwd}, pid ${s.pty.pid}`);
      broadcast({ ev: 'created', session: s.info() });
      reply(c, id, { session: s.info() });
    });

  /** Терминал кончился: запись снять, копию экрана закрыть, окнам — exit. */
  const onExited = (s: Session, code: number): Effect.Effect<void> =>
    Effect.gen(function* () {
      log(`терминал ${s.sid} ${s.sleep === 'asleep' ? 'закрыт спящим' : 'вышел'}, код ${code}`);
      sessions.delete(s.sid);
      s.finish();
      // «Ошибка» — только у Claude и Codex (и кредитов) при ненулевом коде, если вкладку не закрывали; иначе «завершён».
      const kind = (s.desc.meta || {}).kind;
      const known = kind === 'claude' || kind === 'codex' || kind === 'credits';
      broadcast({ ev: 'exit', sid: s.sid, code, state: known && code !== 0 && !s.killed ? 'error' : 'exited' });
      // При остановке демона описания остаются: по ним вкладки можно вернуть после перезагрузки.
      if (!shuttingDown) saveSessions();
      yield* checkIdle;
    });

  const onLine = (c: Conn, msg: any): Effect.Effect<void> =>
    Effect.gen(function* () {
      const id = msg && msg.id;
      const cmd = msg && msg.cmd;
      if (!c.ready) {
        yield* checkHello(msg, PROTOCOL_VERSION, key).pipe(
          Effect.andThen((who) =>
            Effect.gen(function* () {
              c.ready = true;
              c.role = who.role;
              c.name = who.name;
              // Роль известна только здесь — пересчитать простой.
              if (c.role === 'tray') yield* checkIdle;
              reply(c, id, { v: PROTOCOL_VERSION, pid: process.pid, hooksSettings, codexHookArgs });
            }),
          ),
          Effect.catchTags({
            HelloFirst: () => Effect.sync(() => fail(c, id, 'сначала hello')),
            VersionMismatch: (e) =>
              Effect.sync(() => {
                log(`отказал клиенту: версия договора ${e.got}, у демона ${e.own}`);
                send(c, { id, ok: false, error: 'version', v: e.own });
                c.sock.end();
              }),
            BadKey: (e) =>
              Effect.sync(() => {
                // Сам ключ в журнал не пишется (t33-hooks: 64 знака hex в daemon.log — провал).
                log(`отказал клиенту ${e.role} ${e.name}: ${e.given ? 'чужой ключ канала' : 'без ключа канала'}`);
                send(c, { id, ok: false, error: 'key' });
                c.sock.end();
              }),
          }),
        );
        return;
      }
      // Демон останавливается: проходит только shutdown (t1027).
      if (shuttingDown && cmd !== 'shutdown') return fail(c, id, 'демон останавливается');
      const s = sessions.get(msg.sid);
      if (NEEDS_SESSION.has(cmd) && !s) return fail(c, id, `нет терминала ${msg.sid}`);
      // Без номера корня терминала в списке нет (t909).
      if (cmd === 'list')
        return reply(c, id, { sessions: [...sessions.values()].filter((x) => x.ready).map((x) => x.info()) });
      if (cmd === 'create') {
        const cwd =
          msg.cwd || platform.defaultCwd({ platform: process.platform, env: process.env, home: os.homedir() });
        // Не в этом потоке: сетевая папка может отвечать секунды, а очередь сигналов одна на все вкладки.
        yield* Effect.forkChild(
          Effect.promise(() => dirState(cwd)).pipe(
            Effect.andThen((st) => Effect.sync(() => emit({ _tag: 'Dir', c, id, msg: { ...msg, cwd }, st }))),
          ),
        );
        return;
      }
      if (s && cmd === 'write') {
        s.input(String(msg.data));
        return reply(c, id);
      }
      if (s && cmd === 'read') {
        void s.read(msg.format).then(
          (text) => reply(c, id, { text }),
          () => fail(c, id, 'вывод не прочитан'),
        );
        return;
      }
      if (s && cmd === 'attach') {
        if (msg.cols && msg.rows) s.resize(msg.cols, msg.rows);
        return s.attach(c.peer, id);
      }
      if (s && cmd === 'detach') {
        s.subs.delete(c.peer);
        return reply(c, id);
      }
      if (s && cmd === 'resize') {
        s.resize(msg.cols, msg.rows);
        return reply(c, id);
      }
      if (s && cmd === 'update') {
        const was = s.agent;
        for (const k of ['title', 'color', 'icon', 'project']) if (k in msg) s.desc[k] = msg[k];
        if (msg.meta && typeof msg.meta === 'object') s.desc.meta = mergeMeta(s.desc.meta || {}, msg.meta);
        if (was !== s.agent) s.agentChanged(was);
        // Имя дали вручную — оно главнее заголовка от программы.
        if ('title' in msg) s.desc.titleManual = true;
        saveSessions();
        broadcast({ ev: 'updated', session: s.info() });
        return reply(c, id, { session: s.info() });
      }
      // Окно узнало агента в простом терминале или его выход (t1858).
      if (s && cmd === 'runs') return reply(c, id, { runs: s.setRuns(msg.runs) });
      if (s && cmd === 'seen') {
        // Окно открыло вкладку на экране (t1470): «не смотрел» снят. Рассылка — только при смене.
        if (s.unseen) {
          s.unseen = false;
          broadcast({ ev: 'seen', sid: s.sid });
        }
        return reply(c, id);
      }
      if (s && cmd === 'kill') {
        // Спящая (t1751): процесса нет, выхода не будет — закрыть сразу.
        if (s.sleep === 'asleep') {
          s.killed = true;
          yield* onExited(s, 0);
        } else void s.terminate();
        return reply(c, id);
      }
      // Порог сна вкладок Claude из «Настроек» (t1771): минуты, 0 — не усыплять. Переменная главнее — ответ называет действующий порог.
      if (cmd === 'sleep') {
        const n = Number(msg.min);
        if (!Number.isFinite(n) || n < 0 || n > 1440)
          return fail(c, id, `порог сна — минуты от 0 до 1440, пришло ${msg.min}`);
        if (SLEEP_ENV === null && n !== sleepMin) {
          log(
            `порог сна вкладок Claude: ${n ? `${n} мин` : 'не усыплять'} (было ${sleepMin ? `${sleepMin} мин` : 'не усыплять'}), клиент ${c.role} ${c.name}`,
          );
          sleepMin = n;
          planSleep();
        }
        return reply(c, id, { min: sleepMin, env: SLEEP_ENV !== null });
      }
      // Флаги хука Codex, проверенные у самого Codex (t797).
      if (cmd === 'codexHook') {
        if (!codexHookArgs.length)
          return reply(c, id, {
            args: [],
            check: { args: [], state: 'off', version: '', why: 'у демона нет хука Codex', at: Date.now() },
          });
        const pre = Array.isArray(msg.pre) ? msg.pre.map(String) : [];
        if (typeof msg.file !== 'string' || !msg.file) return fail(c, id, 'нет программы Codex');
        const dir = typeof msg.cwd === 'string' && msg.cwd ? msg.cwd : os.homedir();
        void hookFiles.codexHookCheck(codexHookArgs, msg.file, pre, dir, msg.again === true).then(
          (r) => reply(c, id, { args: r.args, check: r }),
          (e) => fail(c, id, String(e)),
        );
        return;
      }
      if (cmd === 'shutdown') {
        log(`остановка по просьбе клиента ${c.role} ${c.name}`);
        reply(c, id);
        return yield* shutdown;
      }
      return fail(c, id, `неизвестная команда ${cmd}`);
    });

  const apply = (sig: Signal): Effect.Effect<void> => {
    switch (sig._tag) {
      case 'Open':
        clients.add(sig.c);
        return checkIdle;
      case 'Close':
        clients.delete(sig.c);
        for (const s of sessions.values()) s.subs.delete(sig.c.peer);
        return checkIdle;
      case 'Idle':
        idle = null;
        if (sessions.size > 0 || [...clients].some((c) => c.role !== 'tray')) return Effect.void;
        log('нет ни терминалов, ни окон — выхожу');
        return shutdown;
      case 'Hook':
        return Effect.sync(() => onHook(hookCtx, sig.source, sig.e, sig.tabKey));
      case 'Save':
        saveTimer = null;
        writeSessions();
        return Effect.void;
      case 'Dir': {
        const { c, id, msg, st } = sig;
        if (shuttingDown) return Effect.sync(() => fail(c, id, 'демон останавливается'));
        if (st !== 'ok') return Effect.sync(() => fail(c, id, `нет папки ${msg.cwd}`));
        let s: Session;
        try {
          s = new Session(msg, {
            native,
            log,
            hookToken,
            hookPort: () => (hookPort ? String(hookPort) : ''),
            onExit: (x, code) => emit({ _tag: 'Exited', s: x, code }),
            broadcast,
            saveSessions,
            shuttingDown: () => shuttingDown,
            alive: (x) => sessions.get(x.sid) === x,
            sleepMin: () => sleepMin,
            warmMs: WARM_MS,
            warmMaxMs: WARM_MAX_MS,
            spawnError,
            all: () => sessions.values(),
          });
        } catch (e) {
          return Effect.sync(() => fail(c, id, spawnError(String((e as Error)?.message || e))));
        }
        sessions.set(s.sid, s);
        saveSessions();
        void s.pidReady.then(
          () => emit({ _tag: 'PidReady', c, id, s }),
          (err) => emit({ _tag: 'PidFail', c, id, s, err }),
        );
        return checkIdle;
      }
      case 'PidReady':
        return onPidReady(sig.c, sig.id, sig.s);
      case 'PidFail':
        return onPidFail(sig.c, sig.id, sig.s, sig.err);
      case 'Look':
        return Effect.sync(() => {
          if (shuttingDown) return;
          const now = Date.now();
          for (const x of sessions.values()) {
            try {
              if (sig.what === 'sleep') x.maySleep(now);
              else x.mayWarm(now);
            } catch (e) {
              log(
                `терминал ${x.sid}: проверка ${sig.what === 'sleep' ? 'сна' : 'прогрева'} упала: ${(e as Error)?.stack || e}`,
              );
            }
          }
        });
      case 'Exited':
        return onExited(sig.s, sig.code);
      case 'Line':
        return onLine(sig.c, sig.msg).pipe(
          Effect.catchDefect((e) =>
            Effect.sync(() => {
              log(`ошибка в команде ${sig.msg && sig.msg.cmd}: ${(e as Error)?.stack || e}`);
              fail(sig.c, sig.msg && sig.msg.id, 'ошибка демона');
            }),
          ),
        );
    }
  };

  yield* checkIdle;
  yield* Effect.forkChild(Effect.forever(Queue.take(inbox).pipe(Effect.flatMap(apply))));
  yield* Deferred.await(stopped);
  // Как в прежнем демоне: выход через 0,5 с после остановки, чтобы ответы дошли до клиентов.
  yield* Effect.sleep(500);
});

// One runtime at the entry point (plan 7.4).
Effect.runFork(
  Effect.exit(daemon).pipe(
    Effect.flatMap((exit) =>
      Effect.sync(() => {
        if (Exit.isSuccess(exit)) process.exit(0);
        startFail(new Error(Cause.pretty(exit.cause)));
      }),
    ),
  ),
);
