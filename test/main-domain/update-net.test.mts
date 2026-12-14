// The updater's network on Effect (main/update-net.ts, Migration 04 S7, the rest) with a fake ElectronNet on the
// TestClock: the release list's limit of 20 s, its size bound, the download's 60 s stall, the redirect check, the
// checksum and the cancel. Then the service on MainRuntime: none before ready, MainRuntime's after it.
import '../unit/test-names.ts';
import { EventEmitter } from 'node:events';
import { Effect, Layer, ManagedRuntime } from 'effect';
import { TestClock } from 'effect/testing';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { Fibers, readyServiceOf, useHost } from '../../main/main-clock.ts';
import { makeMainRuntime } from '../../main/runtime.ts';
import {
  ElectronNet,
  netLayer,
  Updater,
  UpdaterLayer,
  type DownloadPorts,
  type NetOptions,
} from '../../main/update-net.ts';

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));
const SHA = 'a'.repeat(64);

class FakeRes extends EventEmitter {
  paused = 0;
  constructor(
    readonly statusCode: number,
    readonly headers: Record<string, any> = {},
  ) {
    super();
  }
  pause() {
    this.paused++;
  }
  resume() {}
}

class FakeReq extends EventEmitter {
  aborted = 0;
  ended = 0;
  followed = 0;
  readonly headers: Record<string, string> = {};
  constructor(readonly o: NetOptions) {
    super();
  }
  setHeader(n: string, v: string) {
    this.headers[n] = v;
  }
  abort() {
    this.aborted++;
  }
  end() {
    this.ended++;
  }
  followRedirect() {
    this.followed++;
  }
}

function setup() {
  const reqs: FakeReq[] = [];
  const net = netLayer((o) => {
    const r = new FakeReq(o);
    reqs.push(r);
    return r;
  });
  const rt = ManagedRuntime.make(TestClock.layer());
  // The service's runner is the test runtime itself (its TestClock).
  const fibersRt = ManagedRuntime.make(
    Layer.provide(UpdaterLayer, Layer.merge(net, Layer.succeed(Fibers, { runFork: (e) => rt.runFork(e) }))),
  );
  const upd = fibersRt.runSync(Effect.service(Updater));
  const adjust = async (ms: number) => {
    await rt.runPromise(TestClock.adjust(ms));
    await turn();
  };
  return { reqs, upd, adjust, dispose: () => Promise.all([rt.dispose(), fibersRt.dispose()]) };
}

const textOpts = { userAgent: 'Kermach', accept: 'application/vnd.github+json', waitMs: 20000, maxBytes: 10 };

function file(over: Partial<DownloadPorts> = {}) {
  const lines: string[] = [];
  const ends: { error: string; sha?: string }[] = [];
  const written: Buffer[] = [];
  const out = Object.assign(new EventEmitter(), {
    closed: false,
    write: (c: Buffer) => {
      written.push(c);
      return true;
    },
    end(f: (e?: unknown) => void) {
      out.closed = true;
      f();
    },
    destroy() {
      out.closed = true;
      out.emit('close');
    },
  });
  const ports: DownloadPorts = {
    url: 'https://github.com/x/setup.exe',
    userAgent: 'Kermach',
    stallMs: 60000,
    fileMax: 100,
    digest: `sha256:${SHA}`,
    size: 4,
    out: out as any,
    hash: { update: () => {}, digest: () => SHA },
    urlOk: (to) => to.startsWith('https://objects.'),
    log: (m) => lines.push(m),
    progress: () => {},
    after: (error, sha) => {
      ends.push(sha ? { error, sha } : { error });
      return error ? { error } : { ok: true };
    },
    ...over,
  };
  return { ports, lines, ends, written };
}

afterEach(() => useHost(null));

describe('the release list (getText)', () => {
  it('no answer: «нет ответа» at 20 s, not before, and the request is aborted', async () => {
    const t = setup();
    let err: unknown = null;
    t.upd.getText('http://127.0.0.1:9/releases', textOpts).catch((e) => (err = e));
    await turn();
    expect(t.reqs[0]!.o).toEqual({
      url: 'http://127.0.0.1:9/releases',
      method: 'GET',
      redirect: 'follow',
      useSessionCookies: false,
      credentials: 'omit',
    });
    expect(t.reqs[0]!.headers).toEqual({ 'User-Agent': 'Kermach', Accept: 'application/vnd.github+json' });
    await t.adjust(19999);
    expect(err).toBeNull();
    expect(t.reqs[0]!.aborted).toBe(0);
    await t.adjust(1);
    expect((err as Error).message).toBe('нет ответа');
    expect(t.reqs[0]!.aborted).toBe(1);
    await t.dispose();
  });

  it('an answer gives the status, the headers and the body; a body over the bound is refused', async () => {
    const t = setup();
    const a = t.upd.getText('u', textOpts);
    await turn();
    const res = new FakeRes(200, { x: '1' });
    t.reqs[0]!.emit('response', res);
    res.emit('data', Buffer.from('[1,'));
    res.emit('data', Buffer.from('2]'));
    res.emit('end');
    expect(await a).toEqual({ status: 200, headers: { x: '1' }, body: '[1,2]' });
    let err: unknown = null;
    t.upd.getText('u', textOpts).catch((e) => (err = e));
    await turn();
    const big = new FakeRes(200);
    t.reqs[1]!.emit('response', big);
    big.emit('data', Buffer.alloc(11));
    await turn();
    expect((err as Error).message).toBe('слишком большой ответ');
    expect(t.reqs[1]!.aborted).toBe(1);
    // The limit does not fire later on a request that ended.
    await t.adjust(30000);
    expect(t.reqs[1]!.aborted).toBe(1);
    await t.dispose();
  });

  it('an error of the request fails with it', async () => {
    const t = setup();
    let err: unknown = null;
    t.upd.getText('u', textOpts).catch((e) => (err = e));
    await turn();
    t.reqs[0]!.emit('error', new Error('ECONNREFUSED'));
    await turn();
    expect((err as Error).message).toBe('ECONNREFUSED');
    await t.dispose();
  });
});

describe('the download', () => {
  it('a redirect allowed and the file with its sum: the end with the sum', async () => {
    const t = setup();
    const f = file();
    const d = t.upd.download(f.ports);
    const req = t.reqs[0]!;
    expect(req.o.redirect).toBe('manual');
    expect(req.headers).toEqual({ 'User-Agent': 'Kermach' });
    req.emit('redirect', 302, 'GET', 'https://objects.githubusercontent.com/x');
    expect(req.followed).toBe(1);
    const res = new FakeRes(200, { 'content-length': '4' });
    req.emit('response', res);
    res.emit('data', Buffer.from('abcd'));
    res.emit('end');
    expect(await d.done).toEqual({ ok: true });
    expect(f.ends).toEqual([{ error: '', sha: SHA }]);
    expect(f.lines).toEqual([]);
    await t.dispose();
  });

  it('the stall: 60 s without data ends it with net; each piece starts the 60 s again', async () => {
    const t = setup();
    const f = file({ size: 10 });
    const d = t.upd.download(f.ports);
    const res = new FakeRes(200);
    t.reqs[0]!.emit('response', res);
    await t.adjust(59999);
    res.emit('data', Buffer.from('ab'));
    await t.adjust(59999);
    expect(f.ends).toEqual([]);
    await t.adjust(1);
    expect(await d.done).toEqual({ error: 'net' });
    expect(t.reqs[0]!.aborted).toBe(1);
    await t.dispose();
  });

  it('a redirect elsewhere is url, another sum is digest, cancel is cancel', async () => {
    const t = setup();
    const a = file();
    const da = t.upd.download(a.ports);
    t.reqs[0]!.emit('redirect', 302, 'GET', 'https://evil.example/x');
    expect(await da.done).toEqual({ error: 'url' });
    expect(a.lines).toEqual(['обновление: переход отклонён: https://evil.example/x']);

    const b = file({ hash: { update: () => {}, digest: () => 'b'.repeat(64) } });
    const db = t.upd.download(b.ports);
    const res = new FakeRes(200);
    t.reqs[1]!.emit('response', res);
    res.emit('data', Buffer.from('abcd'));
    res.emit('end');
    expect(await db.done).toEqual({ error: 'digest' });

    const c = file();
    const dc = t.upd.download(c.ports);
    dc.cancel();
    expect(await dc.done).toEqual({ error: 'cancel' });
    // The stall of a cancelled download never fires a second end.
    await t.adjust(120000);
    expect(c.ends).toEqual([{ error: 'cancel' }]);
    await t.dispose();
  });
});

describe('the Updater on MainRuntime', () => {
  it('before ready there is none (the module runner is used), after ready it is MainRuntime’s, built once', () => {
    const mr = makeMainRuntime({ log: () => {}, dataDir: 'mem:/data' });
    useHost(mr);
    const net = netLayer(() => new FakeReq({} as NetOptions));
    expect(mr.readyService(Updater, Layer.provide(UpdaterLayer, net))).toBeNull();
    const before = readyServiceOf(Updater, UpdaterLayer, net, 'held');
    mr.markReady();
    const a = readyServiceOf(Updater, UpdaterLayer, net, 'held');
    expect(a).not.toBe(before);
    expect(readyServiceOf(Updater, UpdaterLayer, net, 'held')).toBe(a);
    mr.dispose();
    expect(mr.readyService(Updater, Layer.provide(UpdaterLayer, net))).toBeNull();
  });

  it('the service uses the ElectronNet it is given', async () => {
    const seen: string[] = [];
    const net = Layer.succeed(ElectronNet, {
      request: (o) => {
        seen.push(o.url);
        return new FakeReq(o);
      },
    });
    const clockRt = ManagedRuntime.make(TestClock.layer());
    const rt = ManagedRuntime.make(
      Layer.provide(UpdaterLayer, Layer.merge(net, Layer.succeed(Fibers, { runFork: (e) => clockRt.runFork(e) }))),
    );
    void rt
      .runSync(Effect.service(Updater))
      .getText('http://x/', textOpts)
      .catch(() => {});
    await turn();
    expect(seen).toEqual(['http://x/']);
    await rt.dispose();
    await clockRt.dispose();
  });
});
