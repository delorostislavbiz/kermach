// Taking the pipe (daemon/next/infra/PipeServer.ts `listen`), the ways it fails. Found by the pass over daemon.js
// (docs/port-gaps.md): outside Windows the pipe is a socket file, and after a crash of the daemon the file stays —
// `listen` answers EADDRINUSE though nobody listens (legacy `retryStaleSocket`, t222). `net` here is a fake: a socket
// file cannot be made on Windows.
import { describe, expect, it } from 'vite-plus/test';
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import net from 'node:net';
import { Effect } from 'effect';
import { livePipeServer } from '../../../daemon/next/infra/PipeServer.ts';

const { mintPipe } = createRequire(import.meta.url)('../../guard.cjs') as { mintPipe: (kind: string) => string };
const PIPE = '/tmp/kermach-test.sock';
const err = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`listen ${code}`), { code });

const world = (platform: NodeJS.Platform) => {
  const logs: string[] = [];
  const unlinked: string[] = [];
  const exits: number[] = [];
  const listens: string[] = [];
  const probes: (EventEmitter & { destroyed: boolean })[] = [];
  const srv = Object.assign(new EventEmitter(), {
    listen: (pipe: string, cb?: () => void) => {
      listens.push(pipe);
      // As node does: the callback is a one-time listener of 'listening'; an error does not take it off.
      if (cb) srv.once('listening', cb);
    },
    close: () => {},
  });
  const server = livePipeServer({
    pipe: PIPE,
    legacyPipe: null,
    log: (m) => logs.push(m),
    lineReader: () => () => {},
    frame: () => '',
    platform,
    unlink: (p) => void unlinked.push(p),
    exit: (code) => void exits.push(code),
    net: {
      createServer: () => srv,
      connect: (pipe: string) => {
        expect(pipe).toBe(PIPE);
        const probe = Object.assign(new EventEmitter(), {
          destroyed: false,
          destroy: () => {
            probe.destroyed = true;
          },
        });
        probes.push(probe);
        return probe;
      },
    } as any,
  });
  const taken = Effect.runPromise(server.listen(() => ({ line: () => {}, close: () => {} })));
  return { logs, unlinked, exits, listens, probes, srv, taken };
};

describe('PipeServer.listen', () => {
  it('the pipe is free: listening, nothing in the log', async () => {
    const w = world('linux');
    w.srv.emit('listening');
    expect(await w.taken).toBe('listening');
    expect(w.logs).toEqual([]);
    expect(w.listens).toEqual([PIPE]);
  });

  it('outside Windows, EADDRINUSE and nobody answers on the socket file: the file is removed and the pipe is taken', async () => {
    const w = world('darwin');
    w.srv.emit('error', err('EADDRINUSE'));
    expect(w.probes.length).toBe(1);
    w.probes[0]!.emit('error', err('ECONNREFUSED'));
    expect(w.logs).toEqual([`файл сокета ${PIPE} остался от прошлого демона (ECONNREFUSED) — удаляю и слушаю заново`]);
    expect(w.unlinked).toEqual([PIPE]);
    expect(w.listens).toEqual([PIPE, PIPE]);
    w.srv.emit('listening');
    expect(await w.taken).toBe('listening');
  });

  it('outside Windows, EADDRINUSE and a daemon answers: this one is not needed, the file stays', async () => {
    const w = world('linux');
    w.srv.emit('error', err('EADDRINUSE'));
    w.probes[0]!.emit('connect');
    expect(await w.taken).toBe('busy');
    expect(w.probes[0]!.destroyed).toBe(true);
    expect(w.logs).toHaveLength(1);
    expect(w.logs[0]).toMatch(/^канал занят другим демоном, выхожу; процесс жил \d+ мс$/);
    expect(w.unlinked).toEqual([]);
    expect(w.listens).toEqual([PIPE]);
  });

  it('outside Windows, the file is removed once: a second EADDRINUSE is a busy pipe', async () => {
    const w = world('linux');
    w.srv.emit('error', err('EADDRINUSE'));
    w.probes[0]!.emit('error', err('ECONNREFUSED'));
    w.srv.emit('error', err('EADDRINUSE'));
    expect(await w.taken).toBe('busy');
    expect(w.probes.length).toBe(1);
    expect(w.unlinked).toEqual([PIPE]);
    expect(w.logs.at(-1)).toMatch(/^канал занят другим демоном, выхожу; процесс жил \d+ мс$/);
  });

  it('on Windows EADDRINUSE is a busy pipe at once: no probe, nothing removed', async () => {
    const w = world('win32');
    w.srv.emit('error', err('EADDRINUSE'));
    expect(await w.taken).toBe('busy');
    expect(w.probes).toEqual([]);
    expect(w.unlinked).toEqual([]);
    expect(w.logs).toHaveLength(1);
    expect(w.logs[0]).toMatch(/^канал занят другим демоном, выхожу; процесс жил \d+ мс$/);
    expect(w.exits).toEqual([]);
  });

  it('another error of the pipe: one line and the process ends with code 1, as legacy does', async () => {
    const w = world('win32');
    w.srv.emit('error', err('EACCES'));
    expect(w.logs).toEqual(['ошибка канала: Error: listen EACCES']);
    expect(w.exits).toEqual([1]);
  });
});

// A daemon from before the program was renamed holds the tabs of the person: a second one beside it would not see them.
describe('PipeServer.legacyAlive', () => {
  const ask = (legacyPipe: string, connect: unknown = net.connect): Promise<boolean> =>
    Effect.runPromise(
      livePipeServer({
        pipe: PIPE,
        legacyPipe,
        log: () => {},
        lineReader: () => () => {},
        frame: () => '',
        net: { createServer: net.createServer, connect } as any,
      }).legacyAlive,
    );

  it('a daemon listens on the old pipe: it is alive; it has gone: it is not', async () => {
    const pipe = mintPipe('test');
    const old = net.createServer((s) => void s.on('error', () => {}).resume()).listen(pipe);
    await once(old, 'listening');
    try {
      expect(await ask(pipe)).toBe(true);
    } finally {
      old.close();
    }
    await once(old, 'close');
    expect(await ask(pipe)).toBe(false);
  });

  it.each([
    ['EBUSY', true],
    ['ENOENT', false],
  ])('the old pipe answers %s: a live daemon is %s', async (code, alive) => {
    const probe = Object.assign(new EventEmitter(), { destroy: () => {} });
    const answer = ask(PIPE, () => probe);
    probe.emit('error', err(code));
    expect(await answer).toBe(alive);
  });
});
