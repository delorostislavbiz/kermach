// The browser's window part on the new project page (docs/renderer-design.md §6.4), request 16б of S7: the loader puts
// in the tag of plugins/browser/window.js first, and starts `KermachBrowser` with the host of the legacy page
// (renderer/project-page.js:2745-2788) once the settings came; a "Browser" turned off opens no site tab, not even for a
// moment (t188). The browser's own behaviour (B1–B13) is its code, checked in S8. The loader runs over a fake document
// and bridge, as in renderer-plugin-host.test.mts: the test plays the tag's code by defining `KermachBrowser`.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Raw } from '../../renderer/next/src/adapter/raw.ts';
import type { HostPage } from '../../renderer/next/src/plugins/host.ts';
import { startPlugins } from '../../renderer/next/src/plugins/loader.ts';
import { makePages } from '../../renderer/next/src/plugins/pages.ts';
import { ROOT } from './legacy-page.mts';
import { LEGACY_SIDE } from './legacy-record.mts';

const LEGACY = fs.readFileSync(path.join(ROOT, 'renderer/project-page.js'), 'utf8');
const URL = 'kermach-app://app/plugins/browser/window.js';
const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const sorted = (list: readonly string[]) => [...list].sort((a, b) => a.localeCompare(b));

/** The members of the legacy host of the browser: its own, and those of `pageApi` in place of `...pageApi`. */
const legacyMembers = () => {
  const from = LEGACY.indexOf("plugins.set('browser', { stop: null, on: false, setup: () => w.KermachBrowser({");
  const to = LEGACY.indexOf('    }) });', from);
  const own = [...LEGACY.slice(from, to).matchAll(/^ {8}(\.\.\.)?(\w+)[,:]/gm)].map((m) => [m[1] ?? '', m[2] ?? '']);
  const api = LEGACY.slice(
    LEGACY.indexOf('  const pageApi = {'),
    LEGACY.indexOf('\n  };', LEGACY.indexOf('  const pageApi = {')),
  );
  const pageApi = [...api.matchAll(/^ {4}(\w+): /gm)].map((m) => m[1] ?? '');
  return own.flatMap(([spread, name]) => (spread && name === 'pageApi' ? pageApi : [name]));
};

/** The same members by name: what plugins/browser/window.js may take from the page. */
const MEMBERS = [
  'addButton',
  'addTab',
  'agents',
  'agentTarget',
  'call',
  'caps',
  'icons',
  'isActive',
  'log',
  'newAgent',
  'on',
  'onChange',
  'pastePath',
  'pasteText',
  'removeButton',
  'removeTab',
  'setTab',
  'show',
  'tabKey',
];

type Script = {
  src: string;
  async: boolean;
  dataset: Record<string, string>;
  onload: (() => void) | null;
  onerror: (() => void) | null;
};
type Settings = { plugins?: Record<string, unknown> } | null;
type Host = Record<string, (...a: any[]) => any> & { caps: any; icons: unknown };

const tab = (sid: string, alive = true) => ({ sid, kind: 'claude', title: sid, color: '', icon: '', alive, state: '' });

/** A fake page and bridge: the tags put in, the journal, the calls, the settings, the window's side of the browser. */
const world = (more: { settings?: Settings; fail?: string; refuse?: string } = {}) => {
  const journal: string[] = [];
  const calls: unknown[][] = [];
  const offs: string[] = [];
  const tags: Script[] = [];
  const keys: unknown[][] = [];
  const opened: unknown[][] = [];
  const failed: unknown[][] = [];
  const win: Record<string, unknown> = { addEventListener: () => undefined, removeEventListener: () => undefined };
  const doc = {
    currentScript: null as unknown,
    createElement: () => ({ src: '', async: true, dataset: {}, onload: null, onerror: null }) as Script,
    getElementById: () => ({ hidden: true, children: [] }),
    body: { appendChild: (s: Script) => void tags.push(s) },
  };
  const sub = (name: string) => () => (calls.push([name]), () => void offs.push(name));
  let terminals = [tab('a'), tab('b'), tab('dead', false)];
  let agents = [
    { sid: 'a', title: 'a' },
    { sid: 'b', title: 'b' },
  ];
  let recent: string[] = [];
  let agent = '';
  let active = 'p';
  const raw = {
    log: (line: string) => void journal.push(line),
    plugins: { list: () => Promise.resolve([{ id: 'roadmap', url: 'kermach-app://app/plugins/roadmap/window.js' }]) },
    plugin: {
      call: (...a: unknown[]) => (calls.push(['plugin:call', ...a]), Promise.resolve({ tabs: [] })),
      on: (id: string, event: string) => sub(`plugin.on ${id} ${event}`)(),
    },
    settings: {
      get: () => Promise.resolve({}),
      set: () => Promise.resolve({ ok: true }),
      onChanged: sub('settings.onChanged'),
    },
    win: { onBlur: sub('win.onBlur'), onFocus: sub('win.onFocus') },
    term: {
      create: () => Promise.resolve({ error: 'нет' }),
      close: () => Promise.resolve({ ok: true }),
      paste: (...a: unknown[]) => (calls.push(['term:paste', ...a]), Promise.resolve(true)),
    },
  } as unknown as Raw;
  const pages = makePages({ createElement: () => ({}) as never, getElementById: () => null }, () => undefined, {
    isActive: (sid) => sid === active,
    strip: () => 3,
  });
  const page: HostPage = {
    project: PROJECT,
    place: () => ({}),
    terminals: () => terminals,
    isActive: (sid) => sid === active,
    pages: pages.api,
    tr: () => ({ t: (_key: string, text: string) => text }),
    openTab: (...a) => (
      opened.push(a),
      Promise.resolve(more.refuse ? { error: more.refuse } : { session: { sid: 'n' } })
    ),
    closeSilently: () => Promise.resolve({ ok: true }),
  };
  let now: Settings = more.settings ?? null;
  const subs = new Set<(s: Settings) => void>();
  const failures = new Set<(why: string) => void>();
  const loader = startPlugins(
    raw,
    page,
    { document: doc as never, window: win as never },
    {
      now: () => now,
      subscribe: (cb) => (subs.add(cb), () => void subs.delete(cb)),
      failure: (cb) => {
        if (more.fail) cb(more.fail);
        failures.add(cb);
        return () => void failures.delete(cb);
      },
    },
    {
      agents: () => agents,
      recent: () => recent,
      agent: () => agent,
      active: () => active,
      tabKey: (...a) => void keys.push(a),
      failed: (...a) => void failed.push(a),
      buffer: () => Promise.resolve({ ok: true, lines: [{ text: '> ' }] }),
      icons: () => win['Icons'],
    },
  );
  const hosts: Host[] = [];
  const stops: number[] = [];
  /** How many times the browser was told of a change of the tabs. */
  let told = 0;
  return {
    journal,
    calls,
    offs,
    tags,
    keys,
    opened,
    failed,
    loader,
    hosts,
    stops,
    told: () => told,
    win,
    /** The browser's tag runs: it defines KermachBrowser, which keeps its host; then the tag has loaded. */
    load: () => {
      win['Icons'] = { svg: () => '' };
      win['KermachBrowser'] = (host: Host) => {
        hosts.push(host);
        host.onChange(() => void told++);
        return () => void stops.push(hosts.length);
      };
      tags.find((t) => t.src === URL)?.onload?.();
    },
    settings: (s: Settings) => {
      now = s;
      for (const cb of subs) cb(s);
    },
    fail: (why: string) => {
      for (const cb of failures) cb(why);
    },
    set: (next: {
      terminals?: ReturnType<typeof tab>[];
      agents?: typeof agents;
      recent?: string[];
      active?: string;
    }) => {
      terminals = next.terminals ?? terminals;
      agents = next.agents ?? agents;
      recent = next.recent ?? recent;
      active = next.active ?? active;
    },
  };
};

describe("renderer/next: the browser's window part, request 16б of S7", () => {
  it('§6.4: the tag of the browser goes in first, not async, under the scheme of the program, before the list answers', async () => {
    const w = world();
    expect(w.tags.map((t) => [t.src, t.async])).toEqual([[URL, false]]);
    await tick();
    expect(w.tags.map((t) => t.src)).toEqual([URL, 'kermach-app://app/plugins/roadmap/window.js']);
  });

  it('§6.4: KermachBrowser gets a host with every member of the legacy host, once the settings came', async () => {
    const w = world();
    w.load();
    // No settings yet: the browser waits for them (t188).
    expect(w.hosts).toHaveLength(0);
    w.settings({ plugins: {} });
    expect(w.hosts).toHaveLength(1);
    const want = legacyMembers();
    expect(want).toHaveLength(19);
    expect(sorted(Object.keys(w.hosts[0]!))).toEqual(sorted(want));
    expect(w.hosts[0]!.icons).toBe(w.win['Icons']);
    expect(w.journal).toEqual(['плагин browser: включён']);
    // The same settings again do not start it twice.
    w.settings({ plugins: { browser: true } });
    expect(w.hosts).toHaveLength(1);
  });

  it(`${LEGACY_SIDE}: the members of its host of the browser are the ones named here`, () => {
    expect(sorted(legacyMembers())).toEqual(MEMBERS);
  });
  it('§6.4: KermachBrowser gets each of the 19 members the browser is written against', () => {
    const w = world({ settings: { plugins: {} } });
    w.load();
    expect(sorted(Object.keys(w.hosts[0]!))).toEqual(MEMBERS);
  });

  it('t188: with "Browser" off in the settings KermachBrowser does not run, so it opens no site tab even for a moment', async () => {
    const before = world({ settings: { plugins: { browser: false } } });
    before.load();
    expect(before.hosts).toHaveLength(0);
    const after = world();
    after.load();
    after.settings({ plugins: { browser: false } });
    expect(after.hosts).toHaveLength(0);
    // Turned on later, it starts; turned off, it stops, and the caps it kept go with it.
    after.settings({ plugins: { browser: true } });
    expect(after.hosts).toHaveLength(1);
    after.hosts[0]!.caps.window.onBlur(() => undefined);
    after.hosts[0]!.on('views', () => undefined);
    after.settings({ plugins: { browser: false } });
    expect(after.stops).toEqual([1]);
    // `on` is the browser's to remove (t195); the caps are the activation's.
    expect(after.offs).toEqual(['win.onBlur']);
    expect(after.journal).toEqual(['плагин browser: включён', 'плагин browser: выключен']);
  });

  // divergence: D-057
  it('the browser that starts with the first settings is not told of the tabs; switched on in the window, it is, at its start and when main confirms', async () => {
    const w = world();
    w.load();
    w.settings({ plugins: { browser: true } });
    expect([w.hosts.length, w.told()]).toEqual([1, 0]);
    w.settings({ plugins: { browser: false } });
    w.settings({ plugins: { browser: true } });
    expect([w.hosts.length, w.told()]).toEqual([2, 1]);
    w.settings({ plugins: { browser: true } });
    w.settings({ plugins: { browser: true } });
    expect([w.hosts.length, w.told()]).toEqual([2, 2]);
  });

  it('t188: settings read before the tag loaded start the browser at its load', async () => {
    const w = world({ settings: { plugins: {} } });
    expect(w.hosts).toHaveLength(0);
    w.load();
    expect(w.hosts).toHaveLength(1);
  });

  it('a page with no KermachBrowser after its tag starts nothing; settings that did not come are the legacy line', async () => {
    const w = world({ fail: 'Error: нет ответа' });
    w.tags[0]?.onload?.();
    w.settings({ plugins: {} });
    expect(w.hosts).toHaveLength(0);
    const f = world();
    f.load();
    f.fail('Error: нет ответа');
    expect(f.journal).toEqual(['браузер не запустился: настройки не получены (Error: нет ответа)']);
    expect(f.hosts).toHaveLength(0);
  });

  it('the members: call and on reach the browser part of main, log has the prefix of the browser', async () => {
    const w = world({ settings: { plugins: {} } });
    w.load();
    const host = w.hosts[0]!;
    await host.call('browser:list');
    host.on('open', () => undefined);
    host.log('открыл вкладку');
    expect(w.calls.slice(0, 2)).toEqual([['plugin:call', 'browser', 'browser:list'], ['plugin.on browser open']]);
    expect(w.journal.at(-1)).toBe('браузер: открыл вкладку');
  });

  it('t38, t39: agentTarget is the agent on the screen, else the agent shown last, else the first agent of the strip', async () => {
    const w = world({ settings: { plugins: {} } });
    w.load();
    const host = w.hosts[0]!;
    expect(host.agentTarget()).toBe('a');
    w.set({ recent: ['b', 'p'] });
    expect(host.agentTarget()).toBe('b');
    w.set({ active: 'a' });
    expect(host.agentTarget()).toBe('a');
    w.set({ agents: [], active: 'p' });
    expect(host.agentTarget()).toBe('');
    expect(host.agents()).toEqual([]);
  });

  it('tabKey: the keys of a page tab go to the window with the tab that sent them; others are no key', async () => {
    const w = world({ settings: { plugins: {} } });
    w.load();
    const host = w.hosts[0]!;
    host.tabKey('close', false, 's1');
    host.tabKey('recent', true);
    host.tabKey('next', false);
    host.tabKey('up', false);
    host.tabKey('cancel', false);
    host.tabKey('other', false);
    expect(w.keys).toEqual([
      ['close', false, 's1'],
      ['recent', true, ''],
      ['next', false, ''],
      ['up', false, ''],
      ['cancel', false, ''],
    ]);
  });

  it('t1474: pastePath and pasteText go to a live terminal of the window only, with their mode', async () => {
    const w = world({ settings: { plugins: {} } });
    w.load();
    const host = w.hosts[0]!;
    expect(await host.pastePath('a', 'D:/shot.png')).toBe(true);
    expect(await host.pasteText('b', 'the button')).toBe(true);
    expect(await host.pasteText('dead', 'x')).toBe(false);
    expect(await host.pastePath('page', 'x')).toBe(false);
    expect(w.calls.filter((c) => c[0] === 'term:paste')).toEqual([
      ['term:paste', 'a', 'D:/shot.png', 'path'],
      ['term:paste', 'b', 'the button', 'text'],
    ]);
  });

  it('t1474: newAgent opens an agent as the person does and answers its sid once it is ready; another kind is ""', async () => {
    vi.useFakeTimers();
    try {
      const w = world({ settings: { plugins: {} } });
      w.load();
      const host = w.hosts[0]!;
      expect(await host.newAgent('shell')).toBe('');
      const sid = host.newAgent('claude');
      await vi.advanceTimersByTimeAsync(0);
      expect(w.opened).toEqual([['claude', { human: true }, true]]);
      w.set({ terminals: [tab('n')], agents: [{ sid: 'n', title: 'n' }] });
      await vi.advanceTimersByTimeAsync(2500);
      expect(await sid).toBe('n');
    } finally {
      vi.useRealTimers();
    }
  });

  it('t1211: main refusing the agent of newAgent is the "Error" tab of the window, as for the "+" of the person; the answer is ""', async () => {
    const w = world({ settings: { plugins: {} }, refuse: 'нет связи с демоном' });
    w.load();
    expect(await w.hosts[0]!.newAgent('codex')).toBe('');
    expect(w.opened).toEqual([['codex', { human: true }, true]]);
    expect(w.failed).toEqual([['codex', 'нет связи с демоном']]);
  });

  it('onChange: the browser hears each change of the tabs until it is turned off', async () => {
    const w = world({ settings: { plugins: {} } });
    w.load();
    const cb = vi.fn();
    w.hosts[0]!.onChange(cb);
    w.loader.told();
    expect(cb).toHaveBeenCalledTimes(1);
    w.settings({ plugins: { browser: false } });
    w.loader.told();
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
