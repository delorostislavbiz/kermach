// A person's own plugin on the new project page (docs/renderer-inventory.md H1, H2; the five journal lines of P40): the
// loader of the page against the real renderer/plugin-worker.js. The Worker runs here in a `vm` context of its own, joined
// to the loader by messages that are copied both ways as `postMessage` does; `importScripts` runs the code of the plugin.
// What only a live window shows (the policy of the window, the look of the lines, the scheme that gives out the code) is
// test/smoke/user-plugin.cjs.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vite-plus/test';
import type { Raw } from '../../renderer/next/src/adapter/raw.ts';
import type { HostPage } from '../../renderer/next/src/plugins/host.ts';
import { startPlugins } from '../../renderer/next/src/plugins/loader.ts';
import { ROOT } from './legacy-page.mts';

const WORKER = fs.readFileSync(path.join(ROOT, 'renderer/plugin-worker.js'), 'utf8');
const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const URL_OF = (id: string) => `kermach-app://app/own/${id}/window.js`;
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

/** An element as far as the loader uses one. Markup put in by `innerHTML` would be red: there is no such member. */
class El {
  hidden = false;
  textContent = '';
  onclick: (() => void) | null = null;
  parentElement: El | null = null;
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly children: El[] = [];
  appendChild(c: El) {
    c.remove();
    c.parentElement = this;
    this.children.push(c);
  }
  remove() {
    const list = this.parentElement?.children;
    if (list) list.splice(list.indexOf(this), 1);
    this.parentElement = null;
  }
  set innerHTML(_v: string) {
    throw new Error('markup of a plugin');
  }
}

type Listed = { id: string; url: string; own: true; enabled?: boolean };
type Settings = { plugins?: Record<string, unknown> } | null;
type Message = Record<string, unknown>;
type FakeWorker = {
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: object) => void) | null;
  postMessage: (m: unknown) => void;
  terminate: () => void;
};

/**
 * The page with these plugins of the person: id -> its code; the ids in `off` are off in the settings. The Workers whose
 * numbers are in `refused`, from 1 on, cannot be made.
 */
const world = async (codes: Record<string, string>, off: string[] = [], refused: number[] = []) => {
  const journal: string[] = [];
  const calls: unknown[][] = [];
  const loadedCode: string[] = [];
  const workers: { sent: Message[]; global: Record<string, unknown>; worker: FakeWorker; ended: boolean }[] = [];
  const events = new Map<string, (payload: unknown) => void>();
  const places: Record<string, El> = { bottom: new El(), right: new El(), sideFoot: new El() };
  for (const el of Object.values(places)) el.hidden = true;
  let terminals = [{ sid: 'a', kind: 'shell', title: 'a', color: '', icon: '', alive: true, state: '' }];
  const raw = {
    log: (line: string) => void journal.push(line),
    plugins: {
      list: () =>
        Promise.resolve(
          Object.keys(codes).map((id): Listed => ({ id, url: URL_OF(id), own: true, enabled: !off.includes(id) })),
        ),
    },
    plugin: {
      call: (...a: unknown[]) => (calls.push(a), Promise.resolve({ n: 42 })),
      on: (id: string, event: string, cb: (payload: unknown) => void) => {
        events.set(`${id} ${event}`, cb);
        return () => void events.delete(`${id} ${event}`);
      },
    },
  } as unknown as Raw;
  const page = {
    project: PROJECT,
    place: (id: string) => places[id],
    terminals: () => terminals,
    isActive: () => false,
    pages: {},
    tr: () => ({ t: (_key: string, text: string) => text }),
    openTab: (...a: unknown[]) => (calls.push(['openTab', ...a]), Promise.resolve({})),
    closeSilently: () => Promise.resolve({}),
  } as unknown as HostPage;
  /** The real Worker code over a global of its own; the messages are copied, and come a moment later. */
  let made = 0;
  const makeWorker = () => {
    made += 1;
    if (refused.includes(made)) throw new Error(`no Worker for ${made}`);
    const listeners: ((ev: object) => void)[] = [];
    const sent: Message[] = [];
    const global: Record<string, unknown> = {
      postMessage: (m: unknown) => {
        const data = structuredClone(m);
        setTimeout(() => worker.onmessage?.({ data }), 0);
      },
      addEventListener: (type: string, cb: (ev: object) => void) => {
        if (type === 'message') listeners.push(cb);
      },
      importScripts: (url: string) => {
        loadedCode.push(url);
        const id = Object.keys(codes).find((one) => URL_OF(one) === url)!;
        vm.runInContext(codes[id]!, context);
      },
      fetch: () => undefined,
      WebSocket: () => undefined,
      XMLHttpRequest: () => undefined,
      Worker: () => undefined,
      setTimeout,
    };
    global['self'] = global;
    const context = vm.createContext(global);
    vm.runInContext(WORKER, context);
    const worker: FakeWorker = {
      onmessage: null,
      onerror: null,
      postMessage: (m) => {
        const data = structuredClone(m) as Message;
        sent.push(data);
        setTimeout(() => {
          for (const cb of listeners) cb({ isTrusted: true, data });
        }, 0);
      },
      terminate: () => void (entry.ended = true),
    };
    const entry = { sent, global, worker, ended: false };
    workers.push(entry);
    return worker;
  };
  let now: Settings = null;
  const subs = new Set<(s: Settings) => void>();
  const tags: unknown[] = [];
  const loader = startPlugins(
    raw,
    page,
    {
      document: {
        currentScript: null,
        createElement: () => new El(),
        getElementById: (id: string) => places[id] ?? null,
        body: { appendChild: (s: unknown) => void tags.push(s) },
      } as never,
      window: { addEventListener: () => undefined, removeEventListener: () => undefined } as never,
      worker: makeWorker as never,
    },
    { now: () => now, subscribe: (cb) => (subs.add(cb), () => void subs.delete(cb)) },
  );
  await settle();
  return {
    journal,
    calls,
    loadedCode,
    workers,
    events,
    places,
    tags,
    loader,
    rows: (id: string) => places[id]!.children.map((c) => c.textContent),
    /** A message the plugin posts by hand, past the host it was given. */
    byHand: async (m: unknown, n = 0) => {
      (workers[n]!.global['postMessage'] as (m: unknown) => void)(m);
      await settle();
    },
    settings: async (plugins: Record<string, boolean>) => {
      now = { plugins };
      for (const cb of subs) cb(now);
      await settle();
    },
    tabs: async (sid: string) => {
      terminals = [{ ...terminals[0]!, sid }];
      loader.told();
      await settle();
    },
  };
};
const ID = 'mine';
const one = (code: string, off: string[] = []) => world({ [ID]: code }, off);
/** A plugin whose setup is this code. */
const setup = (code: string) => `kermachPlugin((host) => { ${code} });`;

describe('renderer/next: the plugins of a person run in a Worker (S8)', () => {
  it('H1: the code runs in a Worker and not in a tag of the page; "loaded" and "on" come once its setup has run', async () => {
    const w = await one(setup("host.log('setup')"));
    expect(w.tags).toEqual([]);
    expect(w.workers.length).toBe(1);
    expect(w.workers[0]!.sent[0]).toEqual({ t: 'load', url: URL_OF(ID), project: PROJECT });
    expect(w.journal).toEqual(['плагин mine: setup', 'плагин mine: загружен', 'плагин mine: включён']);
    await expect(w.loader.loaded).resolves.toBeUndefined();
  });

  it('H1: the Worker is made of one line that takes plugin-worker.js of the app, by its full address', async () => {
    const { workerCode } = await import('../../renderer/next/src/plugins/own.ts');
    expect(workerCode('kermach-app://app/renderer/dist/project.html?project=p1#x')).toBe(
      'importScripts("kermach-app://app/renderer/plugin-worker.js");',
    );
    expect(fs.existsSync(path.join(ROOT, 'renderer/plugin-worker.js'))).toBe(true);
  });

  it('H1: the plugin has the host of the contract, and neither the network, nor a Worker, nor the page', async () => {
    const w = await one(
      setup(
        "host.log(Object.keys(host).join()); host.log(['fetch', 'WebSocket', 'XMLHttpRequest', 'Worker', 'importScripts', 'document', 'kermach'].map((n) => typeof self[n]).join())",
      ),
    );
    expect(w.journal[0]).toBe('плагин mine: project,log,terminals,onTerminals,call,on,show');
    expect(w.journal[1]).toBe(`плагин mine: ${Array(7).fill('undefined').join()}`);
  });

  it('H1: `show` puts a text into a place, and never markup; a button is told of its press', async () => {
    const w = await one(
      setup(
        "host.show('bottom', 'a', '<b>x</b>'); host.show('right', 'b', 'right'); host.show('side', 'c', 'go', () => host.show('side', 'c', 'gone'))",
      ),
    );
    expect(w.rows('bottom')).toEqual(['<b>x</b>']);
    const row = w.places['bottom']!.children[0]!;
    expect([row.dataset, row.style, row.onclick]).toEqual([
      { plugin: ID, key: 'a' },
      { padding: '2px 8px', cursor: '' },
      null,
    ]);
    expect(Object.values(w.places).map((p) => p.hidden)).toEqual([false, false, false]);
    const button = w.places['sideFoot']!.children[0]!;
    expect(button.style['cursor']).toBe('pointer');
    button.onclick!();
    await settle();
    // The same element with the new text, which is no button any more.
    expect(w.places['sideFoot']!.children).toEqual([button]);
    expect([button.textContent, button.onclick, button.style['cursor']]).toEqual(['gone', null, '']);
  });

  it('H1: a line moves to another place under its key, goes with an empty text, and an empty place is hidden', async () => {
    const w = await one(
      setup(
        "host.show('bottom', 'a', 'one'); host.show('right', 'a', 'two'); host.show('side', 'b', 'x'); host.show('side', 'b', '')",
      ),
    );
    expect([w.rows('bottom'), w.rows('right'), w.rows('sideFoot')]).toEqual([[], ['two'], []]);
    expect(Object.values(w.places).map((p) => p.hidden)).toEqual([true, false, true]);
  });

  it('H1: 20 lines at most, and one line in the journal; 500 characters of a text, 64 of a key in the page', async () => {
    const w = await one(
      setup(
        "for (let i = 1; i <= 25; i++) host.show('right', 'k' + i, 'line ' + i); host.show('right', 'k1', 'x'.repeat(900))",
      ),
    );
    expect(w.rows('right').length).toBe(20);
    expect(w.rows('right')[0]).toBe('x'.repeat(500));
    expect(w.journal.filter((l) => l.includes('строк в окне'))).toEqual([
      'плагин mine: больше 20 строк в окне — новые не показаны',
    ]);
    const long = await one(setup("host.show('right', 'k'.repeat(100), 'x')"));
    expect(long.places['right']!.children[0]!.dataset['key']).toBe('k'.repeat(64));
  });

  it('H1: `call`, `on` and `onTerminals` go to its own main part under its own id, and the answers come back', async () => {
    const w = await one(
      setup(
        "host.on('pong', (p) => host.log('event ' + p.n)); host.onTerminals(() => host.log('tabs ' + host.terminals().map((t) => t.sid))); host.call('ping', 41, 'x').then((a) => host.log('answer ' + a.n))",
      ),
    );
    expect(w.calls).toEqual([[ID, 'ping', 41, 'x']]);
    expect(w.journal).toContain('плагин mine: answer 42');
    expect(w.journal).toContain('плагин mine: tabs a');
    w.events.get('mine pong')!({ n: 43 });
    await w.tabs('b');
    expect(w.journal.slice(-2)).toEqual(['плагин mine: event 43', 'плагин mine: tabs b']);
  });

  it('H1: a message made by hand reaches nothing: another place, a key that is no text, a command that is none', async () => {
    const w = await one(setup(''));
    const before = [...w.journal];
    for (const m of [
      { t: 'openTab', kind: 'shell' },
      { t: 'write', sid: 'a', data: 'x' },
      { t: 'show', place: 'panes', key: 'a', text: 'x' },
      { t: 'show', place: '__proto__', key: 'a', text: 'x' },
      { t: 'show', place: 'sideFoot', key: 'a', text: 'x' },
      { t: 'show', place: 'bottom', key: { a: 1 }, text: 'x' },
      { t: 'call', n: 1, cmd: 'ping', args: 'x' },
      { t: 'call', n: 1, cmd: 5, args: [] },
      { t: 'on', event: 5 },
      null,
      'show',
      5,
    ])
      await w.byHand(m);
    expect(w.calls).toEqual([]);
    expect([...w.events.keys()]).toEqual([]);
    expect(Object.values(w.places).flatMap((p) => p.children)).toEqual([]);
    expect(w.journal).toEqual(before);
    await w.byHand({ t: 'log', m: 'x'.repeat(5000) });
    expect(w.journal.at(-1)).toBe(`плагин mine: ${'x'.repeat(2000)}`);
  });

  it('H1: a "ready" made by hand does not start the plugin again, nor one that is off', async () => {
    const w = await one(setup("host.on('pong', () => {})"));
    await w.byHand({ t: 'ready', setup: true });
    expect(w.workers[0]!.sent.filter((m) => m['t'] === 'start').length).toBe(1);
    await w.settings({ [ID]: false });
    await w.byHand({ t: 'ready', setup: true });
    await w.byHand({ t: 'show', place: 'bottom', key: 'a', text: 'x' });
    expect(w.workers[0]!.sent.filter((m) => m['t'] === 'start').length).toBe(1);
    expect(w.rows('bottom')).toEqual([]);
  });

  it('H2, t855: a plugin that is off is not loaded at all: no Worker, no code; it is when the person turns it on', async () => {
    const w = await one(setup("host.log('setup')"), [ID]);
    expect([w.workers.length, w.loadedCode]).toEqual([0, []]);
    expect(w.journal).toEqual(['плагин mine: свой, выключен — код не загружен']);
    // Settings that say nothing of it, or not yes, do not load it.
    await w.settings({});
    await w.settings({ [ID]: false });
    expect(w.workers.length).toBe(0);
    await w.settings({ [ID]: true });
    expect(w.loadedCode).toEqual([URL_OF(ID)]);
    expect(w.journal.slice(1)).toEqual(['плагин mine: setup', 'плагин mine: загружен', 'плагин mine: включён']);
    await w.settings({ [ID]: true });
    expect(w.workers.length).toBe(1);
  });

  it('H2: off takes its lines and its subscriptions, and what it asks then is refused; on again starts the same Worker', async () => {
    const w = await one(
      setup("host.show('bottom', 'a', 'x'); host.on('pong', () => {}); return () => host.log('stopped')"),
    );
    await w.settings({ [ID]: false });
    expect([w.rows('bottom'), w.places['bottom']!.hidden, [...w.events.keys()]]).toEqual([[], true, []]);
    expect(w.journal.slice(-2)).toEqual(['плагин mine: выключен', 'плагин mine: stopped']);
    await w.byHand({ t: 'show', place: 'bottom', key: 'a', text: 'x' });
    await w.byHand({ t: 'on', event: 'pong' });
    await w.byHand({ t: 'call', n: 7, cmd: 'ping', args: [] });
    expect([w.rows('bottom'), [...w.events.keys()], w.calls]).toEqual([[], [], []]);
    expect(w.workers[0]!.sent.at(-1)).toEqual({ t: 'reply', n: 7, value: { error: 'The plugin is off' } });
    await w.settings({ [ID]: true });
    expect([w.workers.length, w.loadedCode.length, w.rows('bottom')]).toEqual([1, 1, ['x']]);
    // "Loaded" is said once.
    expect(w.journal.slice(-1)).toEqual(['плагин mine: включён']);
    expect(w.journal.filter((l) => l.endsWith('загружен')).length).toBe(1);
  });

  // divergence: D-057
  it('H2: a plugin that is switched on, the first time and again, gets the list of the tabs once for each start', async () => {
    const w = await one(setup('host.onTerminals(() => host.log(`told ${host.terminals().length}`))'), [ID]);
    const lists = () => w.workers[0]!.sent.filter((m) => m['t'] === 'terms').length;
    await w.settings({ [ID]: true });
    expect(lists()).toBe(1);
    await w.settings({ [ID]: false });
    await w.settings({ [ID]: true });
    expect(lists()).toBe(2);
    expect(w.journal.filter((l) => l.endsWith('told 1'))).toHaveLength(2);
  });

  it('H1: a setup that throws, code that throws and code without kermachPlugin are named, and are not on', async () => {
    const w = await world({
      thrown: setup("throw new Error('on purpose')"),
      broken: "throw new Error('at load')",
      silent: 'self.silent = 1;',
    });
    const of = (id: string) =>
      w.journal.filter((l) => l.startsWith(`плагин ${id}: `)).map((l) => l.split('\n')[0]!.slice(9 + id.length));
    expect(of('thrown')).toEqual(['ошибка при запуске: Error: on purpose', 'не включён — ошибка при запуске']);
    expect(of('broken')).toEqual([expect.stringMatching(/^ошибка в коде: /), 'не загрузился']);
    expect(of('silent')).toEqual(['загружен', 'kermachPlugin не вызван — не запущен']);
    await expect(w.loader.loaded).resolves.toBeUndefined();
    await w.byHand({ t: 'show', place: 'bottom', key: 'a', text: 'x' });
    expect(w.rows('bottom')).toEqual([]);
  });

  it('H1: an error of the Worker is in the journal with its line, and does not go to the page', async () => {
    const w = await one(setup(''));
    let prevented = false;
    w.workers[0]!.worker.onerror!({ message: 'late', lineno: 7, preventDefault: () => void (prevented = true) });
    expect([prevented, w.journal.at(-1)]).toEqual([true, 'плагин mine: ошибка в коде: late (строка 7)']);
  });

  it('H1: an event that cannot be copied to the Worker is a line in the journal, and not a failure of the page', async () => {
    const w = await one(setup("host.on('pong', () => {})"));
    w.events.get('mine pong')!(() => undefined);
    expect(w.journal.at(-1)).toMatch(/^плагин mine: не отправлено в Worker: DataCloneError/);
  });

  it('H1: a Worker that cannot be made stops its own plugin only; the line is that of the legacy page', async () => {
    const w = await world({ a: setup(''), b: setup('') }, [], [1]);
    expect(w.journal).toEqual([
      'список плагинов не получен: Error: no Worker for 1',
      'плагин b: загружен',
      'плагин b: включён',
    ]);
    await expect(w.loader.loaded).resolves.toBeUndefined();
  });

  it('H1: the same when it is turned on: the other plugins follow the settings, and the journal has no line of it', async () => {
    // The legacy page leaves the refusal of the promise to the console. The runner would take it for a failure of the test.
    const kept = process.listeners('unhandledRejection');
    const refusals: string[] = [];
    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', (e) => void refusals.push(String(e)));
    try {
      const w = await world({ a: setup(''), late: setup('') }, ['late'], [2]);
      const from = w.journal.length;
      await w.settings({ a: false, late: true });
      expect(w.journal.slice(from)).toEqual(['плагин a: выключен']);
      expect(refusals).toEqual(['Error: no Worker for 2']);
      // It is not tried again until the page is opened anew.
      await w.settings({ a: false, late: false });
      await w.settings({ a: false, late: true });
      expect([w.journal.length, w.workers.length]).toEqual([from + 1, 1]);
    } finally {
      process.removeAllListeners('unhandledRejection');
      for (const cb of kept) process.on('unhandledRejection', cb);
    }
  });

  it('H1: the Workers end with the page', async () => {
    const w = await world({ a: setup(''), b: setup('') });
    w.loader.dispose();
    expect(w.workers.map((x) => x.ended)).toEqual([true, true]);
  });
});
