// Infrastructure (plan 03 S3): the pipe the clients connect to. The only file that touches `net`: the legacy pipe
// check, taking the pipe, the sockets. The daemon sees a `ClientPort` per connection and gets its lines through the
// handlers it returns from `onConnect`; a domain test gives it an in-memory server (test/domain/harness.ts).
import fs from 'node:fs';
import nodeNet from 'node:net';
import { Context, Effect } from 'effect';
import type { LogFn } from './Log.ts';
import { quiet } from './safe.ts';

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
  /** The four below are for the tests; the daemon takes the platform, `node:net`, `fs.unlinkSync` and `process.exit`. */
  readonly platform?: NodeJS.Platform;
  readonly net?: Pick<typeof nodeNet, 'connect' | 'createServer'>;
  readonly unlink?: (file: string) => void;
  readonly exit?: (code: number) => void;
}): PipeServerApi {
  const { log } = o;
  const net = o.net ?? nodeNet;
  const platform = o.platform ?? process.platform;
  const unlink = o.unlink ?? ((file: string): void => fs.unlinkSync(file));
  const exit = o.exit ?? ((code: number): void => void process.exit(code));
  let server: nodeNet.Server | null = null;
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
      // No old pipe — ENOENT at once; a busy pipe (EBUSY) is also a live daemon; silent for more than 1 s — listen on our own.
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
          // Strings, not Buffer (t2099): otherwise a UTF-8 letter at the joint of two 64 KB chunks turns into a replacement character.
          sock.setEncoding('utf8');
          sock.on('data', o.lineReader(on.line));
          sock.on('close', on.close);
          sock.on('error', () => {});
        });
        server = srv;
        const busy = (): void => {
          // The pipe is already taken by another daemon — this one is surplus.
          log(`канал занят другим демоном, выхожу; процесс жил ${Math.round(process.uptime() * 1000)} мс`);
          resume(Effect.succeed('busy'));
        };
        let staleTried = false;
        /**
         * The socket file exists, but is it in use? If we connect — a live daemon, this one is surplus. A refusal (ECONNREFUSED) — the file is from
         * a crashed daemon: delete it and listen again. Only once: a second EADDRINUSE means the pipe is busy (t222).
         */
        const retryStaleSocket = (): void => {
          staleTried = true;
          const probe = net.connect(o.pipe);
          probe.once('connect', () => {
            probe.destroy();
            busy();
          });
          probe.once('error', (err: NodeJS.ErrnoException) => {
            log(`файл сокета ${o.pipe} остался от прошлого демона (${err.code}) — удаляю и слушаю заново`);
            quiet(() => unlink(o.pipe));
            // Without a callback: the first listen left its subscription to 'listening' — EADDRINUSE does not remove it.
            srv.listen(o.pipe);
          });
        };
        srv.on('error', (e: NodeJS.ErrnoException) => {
          // Outside Windows the pipe is a socket file: after a daemon crash it stays, and listen answers EADDRINUSE although
          // nobody listens.
          if (e.code === 'EADDRINUSE' && platform !== 'win32' && !staleTried) return retryStaleSocket();
          if (e.code === 'EADDRINUSE') return busy();
          log(`ошибка канала: ${e}`);
          exit(1);
        });
        srv.listen(o.pipe, () => resume(Effect.succeed('listening')));
      }),
    close: () => void server?.close(),
  };
}
