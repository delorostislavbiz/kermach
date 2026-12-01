// Daemon on Effect (plan 7) — entry point, bundled to dist/daemon-next.cjs.
// STATE OF THE PORT: a walking skeleton. Done: log, pipe (incl. the legacy pipe check), channel key, hello gate,
// `list` (no terminals yet), `shutdown`, idle exit that ignores `tray`. Not done: terminals, hook receiver, sleep, warm.
// Every command that is not ported answers `не перенесено: <cmd>` — never a silent success.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { Cause, Deferred, Effect, Exit, Fiber, Queue } from 'effect';
import protocol from '../protocol.js';
import platform from '../platform.js';
import { checkHello } from './core/hello.ts';
import { openLog, type LogFn } from './infra/Log.ts';

const { PROTOCOL_VERSION, PIPE, LEGACY_PIPE, DATA_DIR, KEY_FILE, lineReader, frame } = protocol;
const LOG_FILE = path.join(DATA_DIR, 'logs', 'daemon.log');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const IDLE_MS = Number(platform.envOf(process.env, 'IDLE_MS')) || 10000;
// Команды договора v1, которые этот демон ещё не умеет.
const NOT_PORTED = new Set([
  'attach',
  'create',
  'detach',
  'kill',
  'read',
  'resize',
  'runs',
  'seen',
  'sleep',
  'update',
  'write',
  'codexHook',
]);

const log: LogFn = openLog(LOG_FILE);

// Необработанная ошибка (t1456) — в журнал: stderr демона никто не читает. Строку «упал: …» окно показывает человеку.
function startFail(err: unknown): never {
  const e = err as { stack?: string; message?: string } | undefined;
  log(`необработанная ошибка: ${(e && e.stack) || err}`);
  log(`упал: ${String((e && e.message) || err).split('\n')[0]}`);
  process.exit(1);
}
process.on('uncaughtException', startFail);

interface Conn {
  readonly sock: net.Socket;
  ready: boolean;
  role: string;
  name: string;
}
type Signal =
  | { readonly _tag: 'Open'; readonly c: Conn }
  | { readonly _tag: 'Line'; readonly c: Conn; readonly msg: any }
  | { readonly _tag: 'Close'; readonly c: Conn }
  | { readonly _tag: 'Idle' };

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
  let shuttingDown = false;
  let idle: Fiber.Fiber<unknown, unknown> | null = null;

  // Node callbacks only put signals into the inbox; one fiber below applies them in order.
  const server = net.createServer((sock) => {
    const c: Conn = { sock, ready: false, role: '', name: '' };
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
  log('приёмника хуков нет — Claude без хуков');
  log('демон next: каркас, терминалы не перенесены');
  // Авария в одной команде не должна закрыть все терминалы с агентами. Обработчик запуска (startFail) больше не нужен.
  process.removeListener('uncaughtException', startFail);
  process.on('uncaughtException', (e) => log(`необработанная ошибка: ${e.stack || e}`));

  /** Клиент значка у часов (t2116) не считается: он только смотрит список и сам выходит вместе с демоном. */
  const checkIdle = Effect.gen(function* () {
    const isIdle = ![...clients].some((c) => c.role !== 'tray');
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
    for (const c of clients) c.sock.end();
    yield* Deferred.succeed(stopped, undefined);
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
              reply(c, id, { v: PROTOCOL_VERSION, pid: process.pid, hooksSettings: '', codexHookArgs: [] });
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
      if (cmd === 'list') return reply(c, id, { sessions: [] });
      if (cmd === 'shutdown') {
        log(`остановка по просьбе клиента ${c.role} ${c.name}`);
        reply(c, id);
        return yield* shutdown;
      }
      if (NOT_PORTED.has(cmd)) return fail(c, id, `не перенесено: ${cmd}`);
      return fail(c, id, `неизвестная команда ${cmd}`);
    });

  const apply = (sig: Signal): Effect.Effect<void> => {
    switch (sig._tag) {
      case 'Open':
        clients.add(sig.c);
        return checkIdle;
      case 'Close':
        clients.delete(sig.c);
        return checkIdle;
      case 'Idle':
        idle = null;
        if ([...clients].some((c) => c.role !== 'tray')) return Effect.void;
        log('нет ни терминалов, ни окон — выхожу');
        return shutdown;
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
