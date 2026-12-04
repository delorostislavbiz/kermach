// Infrastructure (plan 03 S3): the pipe the clients connect to. The only file that touches `net`: the legacy pipe
// check, taking the pipe, the sockets. The daemon sees a `ClientPort` per connection and gets its lines through the
// handlers it returns from `onConnect`; a domain test gives it an in-memory server (test/domain/harness.ts).
import net from 'node:net';
import { Context, Effect } from 'effect';
import type { LogFn } from './Log.ts';

/** What the pipe turned out to be when the daemon tried to take it. */
export type Taken = 'listening' | 'busy';

/** One connected client, as the daemon sees it. */
export interface ClientPort {
  /** One frame to the client. A closed connection takes nothing. */
  readonly send: (msg: unknown) => void;
  /** Close the connection from the daemon side. */
  readonly end: () => void;
}

/** What the daemon wants to hear from one connection. */
export interface ClientHandlers {
  readonly line: (msg: any) => void;
  readonly close: () => void;
}

export interface PipeServerApi {
  /** A live daemon from before t1307 listens on the legacy pipe (t1316): if it answers, this daemon is not needed. */
  readonly legacyAlive: Effect.Effect<boolean>;
  /** Take the pipe. `onConnect` runs for every new connection, before any of its lines. */
  readonly listen: (onConnect: (port: ClientPort) => ClientHandlers) => Effect.Effect<Taken>;
  /** Stop taking new connections. */
  readonly close: () => void;
}

export class PipeServer extends Context.Service<PipeServer, PipeServerApi>()('kermach/PipeServer') {}

export function livePipeServer(o: {
  readonly pipe: string;
  readonly legacyPipe: string | null | undefined;
  readonly log: LogFn;
  readonly lineReader: (on: (msg: any) => void) => (chunk: string) => void;
  readonly frame: (msg: unknown) => string;
}): PipeServerApi {
  const { log } = o;
  let server: net.Server | null = null;
  return {
    legacyAlive: Effect.callback<boolean>((resume) => {
      if (!o.legacyPipe) return resume(Effect.succeed(false));
      const probe = net.connect(o.legacyPipe);
      const done = (alive: boolean, why: string): void => {
        clearTimeout(timer);
        probe.destroy();
        if (alive) log(why);
        resume(Effect.succeed(alive));
      };
      // Старого канала нет — ENOENT сразу; занятый канал (EBUSY) — тоже живой демон; молчит дольше 1 с — слушаем свой.
      const timer = setTimeout(() => done(false, ''), 1000);
      probe.once('connect', () => done(true, `на старом канале ${o.legacyPipe} слушает живой демон, выхожу`));
      probe.once('error', (e: NodeJS.ErrnoException) =>
        done(e.code === 'EBUSY', `старый канал ${o.legacyPipe} занят живым демоном, выхожу`),
      );
    }),
    listen: (onConnect) =>
      Effect.callback<Taken>((resume) => {
        // Node callbacks only hand the events over; the daemon puts them into its inbox.
        const srv = net.createServer((sock) => {
          const on = onConnect({
            send: (msg) => {
              if (!sock.destroyed) sock.write(o.frame(msg));
            },
            end: () => void sock.end(),
          });
          // Строки, а не Buffer (t2099): иначе буква UTF-8 на стыке кусков 64 КБ превращается в «�».
          sock.setEncoding('utf8');
          sock.on('data', o.lineReader(on.line));
          sock.on('close', on.close);
          sock.on('error', () => {});
        });
        server = srv;
        srv.once('error', (e: NodeJS.ErrnoException) => {
          // Канал уже занят другим демоном — этот лишний.
          if (e.code === 'EADDRINUSE') log('канал занят другим демоном, выхожу');
          else log(`ошибка канала: ${e}`);
          resume(Effect.succeed('busy'));
        });
        srv.listen(o.pipe, () => resume(Effect.succeed('listening')));
      }),
    close: () => void server?.close(),
  };
}
