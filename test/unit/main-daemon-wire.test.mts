// The wire client of main (main/daemon-wire.ts, Migration 04 S7, docs/main-design.md §6.2) against daemon/client.js,
// on the same scripted socket: the frozen wire v1 is spoken the same way by both. And test 8 of §6.6: attach's
// snapshot comes before the live output, which comes once, when both arrive in one chunk.
import './test-names.ts';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { Effect, Exit } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { ANSWER_MS } from '../../main/daemon-link-core.ts';
import { DaemonClient, opened } from '../../main/daemon-wire.ts';

const load = createRequire(import.meta.url);
const legacy = load('../../daemon/client.js');

/** A socket that records what the client writes and delivers what the test gives it. */
class FakeSocket extends EventEmitter {
  destroyed = false;
  ended = false;
  encoding = '';
  readonly written: string[] = [];
  setEncoding(enc: string): this {
    this.encoding = enc;
    return this;
  }
  write(data: string): boolean {
    this.written.push(data);
    return true;
  }
  end(): this {
    this.ended = true;
    return this;
  }
  destroy(): this {
    this.destroyed = true;
    return this;
  }
  /** The daemon sends a chunk. */
  feed(chunk: string): void {
    this.emit('data', chunk);
  }
  /** The channel closes. */
  hangUp(): void {
    this.emit('close');
  }
}

const CLIENTS = {
  'main/daemon-wire.ts': (s: FakeSocket) => new DaemonClient(s as any),
  'daemon/client.js': (s: FakeSocket) => new legacy.DaemonClient(s as any),
};

const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

describe.each(Object.entries(CLIENTS))('the wire client %s', (_name, make) => {
  it('8. attach: the snapshot first, then the live output once, when both come in one chunk', async () => {
    const s = new FakeSocket();
    const c = make(s);
    const got: string[] = [];
    const a = c.attach('t1', { cols: 80, rows: 24 }, (d: string) => got.push(d));
    expect(s.written).toEqual(['{"id":1,"cmd":"attach","sid":"t1","cols":80,"rows":24}\n']);
    // The daemon sent output before its answer (already in the snapshot) and after it, all in one chunk.
    s.feed(
      '{"ev":"data","sid":"t1","data":"before"}\n{"id":1,"ok":true,"snapshot":"SNAP","cols":80,"rows":24}\n' +
        '{"ev":"data","sid":"t1","data":"after"}\n{"ev":"data","sid":"t2","data":"other"}\n',
    );
    expect(got).toEqual(['SNAP', 'after']);
    const r = await a;
    expect([r.cols, r.rows]).toEqual([80, 24]);
    r.detach();
    s.feed('{"ev":"data","sid":"t1","data":"late"}\n');
    expect(got).toEqual(['SNAP', 'after']);
    expect(s.written.at(-1)).toBe('{"cmd":"detach","sid":"t1"}\n');
  });

  it('speaks frames of one line: ids from 1, send without an id, strings from the socket', async () => {
    const s = new FakeSocket();
    const c = make(s);
    expect(s.encoding).toBe('utf8');
    const one = c.request('list');
    c.send('input', { sid: 'a', data: 'x' });
    const two = c.request('write', { sid: 'a', text: 'y' });
    expect(s.written).toEqual([
      '{"id":1,"cmd":"list"}\n',
      '{"cmd":"input","sid":"a","data":"x"}\n',
      '{"id":2,"cmd":"write","sid":"a","text":"y"}\n',
    ]);
    // A broken line is skipped; an answer split over two chunks is joined.
    s.feed('not json\n{"id":2,"ok":fa');
    s.feed('lse,"error":"нет терминала a"}\n{"id":1,"ok":true,"tabs":[]}\n');
    await expect(one).resolves.toMatchObject({ ok: true, tabs: [] });
    const e = await two.catch((x: unknown) => x);
    expect(String(e)).toBe('Error: нет терминала a');
    expect((e as any).reply).toEqual({ id: 2, ok: false, error: 'нет терминала a' });
  });

  it('events by name', () => {
    const s = new FakeSocket();
    const c = make(s);
    const seen: unknown[] = [];
    c.on('state', (m: unknown) => seen.push(m));
    s.feed('{"ev":"state","sid":"a","state":"done"}\n');
    expect(seen).toEqual([{ ev: 'state', sid: 'a', state: 'done' }]);
  });

  it('on close every pending request fails with «канал к демону закрыт», and later ones at once', async () => {
    const s = new FakeSocket();
    const c = make(s);
    let closed = 0;
    c.on('close', () => closed++);
    const p = c.request('list');
    s.hangUp();
    await expect(p).rejects.toThrow(/^канал к демону закрыт$/);
    await expect(c.request('list')).rejects.toThrow(/^канал к демону закрыт$/);
    expect(closed).toBe(1);
    expect(s.written).toHaveLength(1);
  });

  it('a limit: «демон не ответил за N с», code timeout; a late answer is dropped', async () => {
    const s = new FakeSocket();
    const c = make(s);
    const p = c.request('readTab', { sid: 'a' }, undefined, 20);
    const e = await p.catch((x: unknown) => x);
    expect(String(e)).toBe('Error: демон не ответил за 0 с');
    expect((e as any).code).toBe('timeout');
    expect((e as any).cmd).toBe('readTab');
    s.feed('{"id":1,"ok":true}\n');
    await flush();
    expect(c.pending.size).toBe(0);
  });

  it('close is a soft end', () => {
    const s = new FakeSocket();
    const c = make(s);
    c.close();
    expect([s.ended, s.destroyed, c.closed]).toEqual([true, false, true]);
  });
});

describe('the tabs that were told to end (#385)', () => {
  it('from the command to the exit; a refused command leaves the tab as it was', async () => {
    const s = new FakeSocket();
    const c = new DaemonClient(s as any);
    const a = c.request('kill', { sid: 'a' });
    expect([...c.ending]).toEqual(['a']);
    s.feed('{"id":1,"ok":true}\n');
    await a;
    // The answer comes at once, the end about a second later.
    expect([...c.ending]).toEqual(['a']);
    const b = c.request('kill', { sid: 'b' });
    s.feed('{"id":2,"ok":false,"error":"no such tab"}\n');
    await expect(b).rejects.toThrow('no such tab');
    expect([...c.ending]).toEqual(['a']);
    s.feed('{"ev":"exit","sid":"a","code":0}\n');
    expect([...c.ending]).toEqual([]);
  });
});

describe('the link’s hello over the wire client', () => {
  it('the limit is client.js ANSWER_MS', () => {
    expect(ANSWER_MS).toBe(legacy.ANSWER_MS);
  });

  it('sends hello with no timer of its own and gives the answer', async () => {
    const s = new FakeSocket();
    const o = opened(new DaemonClient(s as any));
    const p = Effect.runPromise(o.hello({ v: 1, role: 'window', name: 'main 7', key: 'k' }));
    expect(s.written).toEqual(['{"id":1,"cmd":"hello","v":1,"role":"window","name":"main 7","key":"k"}\n']);
    const c = o.client as DaemonClient;
    expect([...c.pending.values()].every((x) => x.timer === undefined)).toBe(true);
    s.feed('{"id":1,"ok":true,"pid":42,"hooksSettings":"h.json"}\n');
    await expect(p).resolves.toMatchObject({ pid: 42, hooksSettings: 'h.json' });
  });

  it('a refusal is the reply, a close is «closed»; destroy tears the socket down', async () => {
    const s = new FakeSocket();
    const o = opened(new DaemonClient(s as any));
    const p = Effect.runPromiseExit(o.hello({ v: 1, role: 'window', name: 'm', key: '' }));
    s.feed('{"id":1,"ok":false,"error":"version","v":2}\n');
    const exit = await p;
    expect(Exit.isFailure(exit) && JSON.stringify(exit.cause)).toContain('"version"');
    const s2 = new FakeSocket();
    const o2 = opened(new DaemonClient(s2 as any));
    const p2 = Effect.runPromiseExit(o2.hello({ v: 1, role: 'window', name: 'm', key: '' }));
    s2.hangUp();
    expect(JSON.stringify(await p2)).toContain('"closed"');
    o2.destroy();
    expect(s2.destroyed).toBe(true);
  });
});
