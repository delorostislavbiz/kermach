// The page's bridge (docs/main-design.md §1.7, Migration 04 S6): the table contract/bridge.ts against the contract and
// against the built preload, dist/main/preload.cjs. The types say each member's arguments and answer; this test says
// the member really calls the channel of its row, by the row's kind, with its arguments in the row's order, and that
// the built file runs sandboxed: it requires nothing but `electron`.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { BRIDGE, type Entry } from '../../contract/bridge.ts';
import { events, operations } from '../../contract/index.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const BUILT = path.join(ROOT, 'dist', 'main', 'preload.cjs');

type Call = { how: 'invoke' | 'send' | 'sendSync' | 'on' | 'removeListener'; ch: string; args: unknown[] };

/** Run the built preload in a context of its own, with a recording ipcRenderer; what it exposed, and the calls. */
function load(): { exposed: Record<string, any>; calls: Call[]; required: string[] } {
  const calls: Call[] = [];
  const required: string[] = [];
  const exposed: Record<string, any> = {};
  const ipcRenderer = {
    invoke: (ch: string, ...args: unknown[]) => {
      calls.push({ how: 'invoke', ch, args });
      return Promise.resolve('answer');
    },
    send: (ch: string, ...args: unknown[]) => void calls.push({ how: 'send', ch, args }),
    sendSync: (ch: string, ...args: unknown[]) => {
      calls.push({ how: 'sendSync', ch, args });
      return ch === 'storage:legacy' ? null : 'value';
    },
    on: (ch: string, f: unknown) => void calls.push({ how: 'on', ch, args: [f] }),
    removeListener: (ch: string, f: unknown) => void calls.push({ how: 'removeListener', ch, args: [f] }),
  };
  const electron = {
    ipcRenderer,
    contextBridge: { exposeInMainWorld: (k: string, v: unknown) => void (exposed[k] = v) },
    webUtils: { getPathForFile: (f: { p: string }) => `path of ${f.p}` },
  };
  const sandbox = {
    require: (id: string) => {
      required.push(id);
      if (id !== 'electron') throw new Error(`a sandboxed preload cannot require ${id}`);
      return electron;
    },
    module: { exports: {} },
    exports: {},
    console,
    location: { protocol: 'kermach-app:' },
    localStorage: { getItem: () => null, setItem: () => {} },
  };
  vm.runInNewContext(fs.readFileSync(BUILT, 'utf8'), sandbox, { filename: BUILT });
  return { exposed, calls, required };
}

const kindOf = new Map(operations().map((o) => [o.tag, o.kind]));
const rows = (): Array<[string, Entry]> =>
  Object.entries(BRIDGE).flatMap(([k, v]) =>
    'kind' in v ? [[k, v as Entry]] : Object.entries(v).map(([m, e]) => [`${k}.${m}`, e as Entry] as [string, Entry]),
  );
const memberOf = (bridge: Record<string, any>, name: string) =>
  name.split('.').reduce((o: any, k) => (o == null ? undefined : o[k]), bridge);

describe('the preload bridge (contract/bridge.ts, dist/main/preload.cjs)', () => {
  it('every row names a channel of the contract by its kind, or an event of the contract', () => {
    const wrong: string[] = [];
    for (const [name, e] of rows()) {
      if (e.kind === 'invoke' || e.kind === 'send' || e.kind === 'sync') {
        if (kindOf.get(e.ch) !== e.kind)
          wrong.push(`${name}: ${e.ch} is ${kindOf.get(e.ch)} in the contract, ${e.kind} here`);
      } else if (e.kind === 'on' && !Object.hasOwn(events, e.ev)) wrong.push(`${name}: no event ${e.ev}`);
    }
    expect(wrong).toEqual([]);
  });

  it('the built preload requires only electron and exposes the same object as kermach and terminalus', () => {
    const { exposed, required, calls } = load();
    expect(required).toEqual(['electron']);
    expect(Object.keys(exposed)).toEqual(['kermach', 'terminalus']);
    expect(exposed.terminalus).toBe(exposed.kermach);
    // The carry-over of localStorage at load (t1409): one sync read, and no snapshot.
    expect(calls).toEqual([{ how: 'sendSync', ch: 'storage:legacy', args: [] }]);
  });

  it('its members are the rows of the table, no more and no fewer', () => {
    const { exposed } = load();
    const have = Object.entries(exposed.kermach as Record<string, unknown>).flatMap(([k, v]) =>
      typeof v === 'function' ? [k] : Object.keys(v as object).map((m) => `${k}.${m}`),
    );
    expect(have.sort()).toEqual(
      rows()
        .map(([n]) => n)
        .sort(),
    );
  });

  it('each member calls its channel by its kind, with the arguments in the order of its row', async () => {
    const wrong: string[] = [];
    for (const [name, e] of rows()) {
      const { exposed, calls } = load();
      calls.length = 0;
      const fn = memberOf(exposed.kermach, name) as (...a: unknown[]) => unknown;
      if (e.kind === 'invoke' || e.kind === 'send' || e.kind === 'sync') {
        const how = e.kind === 'sync' ? 'sendSync' : e.kind;
        const a = ['A', 'B', 'C', 'D'];
        const got = fn(...a);
        const call = calls[0];
        if (calls.length !== 1 || !call || call.how !== how || call.ch !== e.ch) {
          wrong.push(`${name}: ${JSON.stringify(calls)}`);
          continue;
        }
        if (e.kind === 'invoke') expect(await (got as Promise<unknown>)).toBe('answer');
        if (e.kind === 'sync') expect(got).toBe('value');
        if ('fields' in e && e.fields) {
          // One object, its fields in the row's order, from the member's arguments in that order (coercions aside).
          const p = call.args[0] as Record<string, unknown>;
          if (call.args.length !== 1 || JSON.stringify(Object.keys(p)) !== JSON.stringify(e.fields))
            wrong.push(`${name}: payload ${JSON.stringify(call.args)}, fields ${JSON.stringify(e.fields)}`);
        }
      } else if (e.kind === 'on') {
        const off = fn(() => {});
        const sub = calls[0];
        if (typeof off !== 'function' || !sub || sub.how !== 'on' || sub.ch !== e.ev) {
          wrong.push(`${name}: ${JSON.stringify(calls)}`);
          continue;
        }
        (off as () => void)();
        const un = calls[1];
        if (!un || un.how !== 'removeListener' || un.ch !== e.ev || un.args[0] !== sub.args[0])
          wrong.push(`${name}: the unsubscribe removed ${JSON.stringify(un)}`);
      } else if (e.kind === 'claim') {
        // Its own test below.
        continue;
      } else if (e.kind === 'plugin.call') {
        await fn('git', 'status', 1, 2);
        expect(calls).toEqual([{ how: 'invoke', ch: 'plugin:call', args: ['git', 'status', [1, 2]] }]);
      } else if (e.kind === 'plugin.on') {
        const seen: unknown[] = [];
        const off = fn('git', 'changed', (p: unknown) => seen.push(p)) as () => void;
        const sub = calls[0];
        expect(sub && sub.how === 'on' && sub.ch === 'plugin:event').toBe(true);
        const listener = (sub as Call).args[0] as (e: unknown, m: unknown) => void;
        listener({}, { id: 'git', event: 'changed', payload: 7 });
        listener({}, { id: 'git', event: 'other', payload: 8 });
        off();
        listener({}, { id: 'git', event: 'changed', payload: 9 });
        expect(seen).toEqual([7]);
      } else {
        expect(fn({ p: 'x' })).toBe('path of x');
      }
    }
    expect(wrong).toEqual([]);
  });

  // Each panel of a window subscribes. With a listener for each of them Electron warned of a leak after ten.
  it('many subscriptions to the events of plugins are one listener of the window, and each gets its own events', () => {
    const { exposed, calls } = load();
    calls.length = 0;
    const seen: string[] = [];
    const offs = Array.from({ length: 11 }, (_, i) =>
      exposed.kermach.plugin.on(`p${i % 2}`, 'changed', (p: string) => seen.push(`${i} ${p}`)),
    );
    expect(calls.map((c) => `${c.how} ${c.ch}`)).toEqual(['on plugin:event']);
    const tell = calls[0]!.args[0] as (e: unknown, m: unknown) => void;
    tell({}, { id: 'p1', event: 'changed', payload: 'news' });
    expect(seen).toEqual(['1 news', '3 news', '5 news', '7 news', '9 news']);
    offs[3]!();
    seen.length = 0;
    tell({}, { id: 'p1', event: 'changed', payload: 'more' });
    expect(seen).toEqual(['1 more', '5 more', '7 more', '9 more']);
  });

  // divergence: D-106
  it('the calls of the question about a folder are given once: the page takes them, a plugin after it gets none', async () => {
    const { exposed, calls } = load();
    calls.length = 0;
    const mine = exposed.kermach.trust.claim();
    expect(Object.keys(mine)).toEqual(Object.keys(BRIDGE.trust.claim.of));
    for (const later of [exposed.kermach, exposed.terminalus]) expect(later.trust.claim()).toBeNull();
    expect(await mine.look('p1')).toBe('answer');
    expect(await mine.answer('n1', true)).toBe('answer');
    expect(calls).toEqual([
      { how: 'invoke', ch: 'trust:look', args: ['p1'] },
      { how: 'invoke', ch: 'trust:answer', args: ['n1', true] },
    ]);
  });

  // divergence: D-047
  it('term.onAttached hears term:attached and gives the sid, as the other events of a tab do', () => {
    const { exposed, calls } = load();
    calls.length = 0;
    const seen: unknown[][] = [];
    const off = exposed.kermach.term.onAttached((...a: unknown[]) => seen.push(a)) as () => void;
    const sub = calls[0] as Call;
    expect([sub.how, sub.ch]).toEqual(['on', 'term:attached']);
    (sub.args[0] as (e: unknown, m: unknown) => void)({}, { sid: 's1' });
    expect(seen).toEqual([['s1']]);
    off();
    expect(calls[1]).toEqual({ how: 'removeListener', ch: 'term:attached', args: [sub.args[0]] });
  });

  it('the coercions of 1.1.1 stay: !!force, !!on, open || {}, and the arguments the page left out are sent', () => {
    const { exposed, calls } = load();
    calls.length = 0;
    const k = exposed.kermach;
    k.projects.removeCopy('p1');
    k.term.warm('s1', 1);
    k.term.list();
    k.projects.pickFolder();
    k.term.paste('s1', 'text');
    expect(calls.map((c) => [c.ch, c.args])).toEqual([
      ['projects:removeCopy', ['p1', false]],
      ['term:warm', [{ sid: 's1', on: true }]],
      ['term:list', [{}]],
      ['projects:pick', [undefined]],
      ['term:paste', [{ sid: 's1', text: 'text', mode: undefined }]],
    ]);
  });
});
