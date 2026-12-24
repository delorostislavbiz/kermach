// The plugins of the new project page (docs/renderer-design.md §6.1, §6.2, §6.4; docs/renderer-inventory.md H3), request
// 16 of S7, part 1: the loader of the built-in plugins, their host and caps, `kermachPluginCore`, and the places of the
// window. The loader runs here over a fake document and a fake bridge: no tag runs in a unit test, so the test plays a
// tag's code by setting `document.currentScript` and calling what the plugin calls. The places and the mount of the
// plugins are checked on the page's root component over the fake bridge. The real tags of the built-in plugins in a
// hidden window are test/smoke/project-next.cjs.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import type { BuiltInHost, CoreHook } from '../../contract/plugin.ts';
import { makeFake, PROJECT_WINDOW_ANSWERS, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import type { Raw } from '../../renderer/next/src/adapter/raw.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import type { HostPage } from '../../renderer/next/src/plugins/host.ts';
import { PLUGINS_WAIT_MS, settled, startPlugins } from '../../renderer/next/src/plugins/loader.ts';
import { makePages } from '../../renderer/next/src/plugins/pages.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { tabOf } from '../../renderer/next/src/adapter/terminals.ts';
import { bottomArgs, cacheLabel, paintBottom } from '../../renderer/next/src/project/bottom.ts';
import { navRows } from '../../renderer/next/src/project/nav.ts';
import { listed, NO_TABS } from '../../renderer/next/src/project/tabs.ts';
import { ROOT } from './legacy-page.mts';
import { LEGACY_SIDE, recorded } from './legacy-record.mts';
import { stubPage } from './projects-page.mts';

const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const LEGACY = read('renderer/project-page.js');
const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const session = (sid: string) => ({ sid, kind: 'claude', title: sid, color: '', icon: 'bot', alive: true });
const sorted = (list: readonly string[]) => [...list].sort((a, b) => a.localeCompare(b));

type Script = {
  src: string;
  async: boolean;
  dataset: Record<string, string>;
  onload: (() => void) | null;
  onerror: (() => void) | null;
};
type Place = { hidden: boolean; children: { hidden: boolean }[] };

/** A fake page and bridge for the loader: the journal, the tags put in, the calls, the settings. */
const world = (
  list: unknown[],
  more: { settings?: unknown; call?: (...a: unknown[]) => unknown; start?: typeof startPlugins } = {},
) => {
  const journal: string[] = [];
  const calls: unknown[][] = [];
  const offs: string[] = [];
  const tags: Script[] = [];
  const places: Record<string, Place> = {
    bottom: { hidden: true, children: [] },
    right: { hidden: true, children: [] },
    sideFoot: { hidden: true, children: [] },
  };
  const listeners = new Map<string, (e: unknown) => void>();
  const doc = {
    currentScript: null as unknown,
    createElement: () => ({ src: '', async: true, dataset: {}, onload: null, onerror: null }) as Script,
    getElementById: (id: string) => places[id] ?? null,
    body: { appendChild: (s: Script) => void tags.push(s) },
  };
  const win: Record<string, unknown> = {
    addEventListener: (name: string, fn: (e: unknown) => void) => void listeners.set(name, fn),
    removeEventListener: (name: string) => void listeners.delete(name),
  };
  const sub = (name: string) => (cb: unknown) => {
    calls.push([name, cb]);
    return () => void offs.push(name);
  };
  const raw = {
    log: (line: string) => void journal.push(line),
    plugins: { list: () => Promise.resolve(list) },
    plugin: {
      call: (...a: unknown[]) => (
        calls.push(['plugin:call', ...a]),
        Promise.resolve(more.call ? more.call(...a) : { error: 'нет такой команды' })
      ),
      on: (id: string, event: string) => sub(`plugin.on ${id} ${event}`)(null),
    },
    openLink: (...a: unknown[]) => (calls.push(['link:open', ...a]), Promise.resolve({})),
    linkHas: (...a: unknown[]) => (calls.push(['link:has', ...a]), Promise.resolve({ has: true })),
    clipWrite: (text: string) => void calls.push(['clip:write', text]),
    settings: {
      get: () => (calls.push(['settings:get']), Promise.resolve({ ui: 'kermach' })),
      set: (patch: unknown) => (calls.push(['settings:set', patch]), Promise.resolve({ ok: true })),
      onChanged: sub('settings.onChanged'),
    },
    projects: {
      list: () => (calls.push(['projects:list']), Promise.resolve([PROJECT])),
      open: (id: string) => void calls.push(['projects:open', id]),
      copy: (id: string) => (calls.push(['projects:copy', id]), Promise.resolve({ error: 'не копия' })),
      removeCopy: (id: string) => (calls.push(['projects:removeCopy', id]), Promise.resolve({ ok: true })),
      update: (id: string, patch: unknown) => (
        calls.push(['projects:update', id, patch]),
        Promise.resolve({ ok: true })
      ),
    },
    project: {
      info: () => (calls.push(['project:info']), Promise.resolve(PROJECT)),
      onChanged: sub('project.onChanged'),
    },
    win: { onBlur: sub('win.onBlur'), onFocus: sub('win.onFocus') },
    agents: { list: () => (calls.push(['agents:list']), Promise.resolve([{ name: 'helper' }])) },
    term: {
      create: () => Promise.resolve({ error: 'нет' }),
      close: (sid: string) => (calls.push(['term:close', sid]), Promise.resolve({ ok: true })),
    },
  } as unknown as Raw;
  const opened: unknown[][] = [];
  const page: HostPage = {
    project: PROJECT,
    place: (id) => places[id] as object,
    terminals: () => [{ sid: 'a', kind: 'shell', title: 'a', color: '', icon: '', alive: true, state: '' }],
    isActive: (sid) => sid === 'a',
    // host.pages is checked in renderer-plugin-pages.test.mts; here it only has to be the page's.
    pages: makePages({ createElement: () => ({}) as never, getElementById: () => null }, () => undefined, {
      isActive: (sid) => sid === 'a',
      strip: () => 1,
    }).api,
    tr: () => ({ t: (_key: string, text: string) => text }),
    openTab: (...a) => (opened.push(a), Promise.resolve({ session: { sid: 'n' } })),
    closeSilently: (sid) => raw.term.close(sid) as never,
  };
  let now = (more.settings ?? null) as { plugins?: Record<string, unknown> } | null;
  const settingsSubs = new Set<(s: typeof now) => void>();
  const loader = (more.start ?? startPlugins)(
    raw,
    page,
    { document: doc as never, window: win as never },
    {
      now: () => now,
      subscribe: (cb) => (settingsSubs.add(cb), () => void settingsSubs.delete(cb)),
    },
  );
  return {
    journal,
    calls,
    offs,
    tags,
    places,
    opened,
    loader,
    win,
    /** The tag of plugin `id` runs `code`, and then it has loaded. */
    run: (id: string, code: () => void) => {
      const s = tags.find((t) => t.dataset['plugin'] === id);
      doc.currentScript = s ?? null;
      code();
      doc.currentScript = null;
      s?.onload?.();
    },
    /** A foreign tag with this `data-plugin` runs `code`. */
    foreign: (id: string, code: () => void) => {
      doc.currentScript = { dataset: { plugin: id } };
      code();
      doc.currentScript = null;
    },
    plugin: (setup: (host: BuiltInHost) => unknown) => (win['kermachPlugin'] as (s: typeof setup) => void)(setup),
    core: (setup: (core: CoreHook) => void) => (win['kermachPluginCore'] as (s: typeof setup) => void)(setup),
    settings: (s: typeof now) => {
      now = s;
      for (const cb of settingsSubs) cb(s);
    },
    error: (filename: string, message: string, lineno: number) =>
      listeners.get('error')?.({ filename, message, lineno }),
  };
};

const LIST = [
  { id: 'roadmap', name: 'Roadmap', url: 'kermach-app://app/plugins/roadmap/window.js' },
  { id: 'limits', name: 'Limits', url: 'kermach-app://app/plugins/limits/window.js', enabled: false },
  { id: 'mine', name: 'Mine', url: 'kermach-app://app/own/mine/window.js', own: true, enabled: false },
];

describe('renderer/next: the plugins of the project window, request 16 of S7', () => {
  it('H3: the tags go in the order of the list, not async, with their plugin; a user plugin is not one of them', async () => {
    const w = world(LIST);
    await tick();
    expect(w.tags.map((t) => [t.src, t.async, t.dataset['plugin']])).toEqual([
      ['kermach-app://app/plugins/roadmap/window.js', false, 'roadmap'],
      ['kermach-app://app/plugins/limits/window.js', false, 'limits'],
    ]);
    expect(w.journal).toEqual(['плагин mine: свой, выключен — код не загружен']);
    w.run('roadmap', () => {});
    w.tags[1]?.onerror?.();
    await w.loader.loaded;
    expect(w.journal.slice(1)).toEqual([
      'плагин roadmap: загружен',
      'плагин limits: не загрузился (kermach-app://app/plugins/limits/window.js)',
    ]);
  });

  it('H3, t1671: a tag the window did not put in gets no host, under any data-plugin; nor does a call outside a tag', async () => {
    const w = world(LIST);
    await tick();
    const setup = vi.fn();
    const core = vi.fn();
    w.foreign('roadmap', () => {
      w.plugin(setup);
      w.core(core);
    });
    w.plugin(setup);
    expect(setup).not.toHaveBeenCalled();
    expect(core).not.toHaveBeenCalled();
    expect(w.journal.slice(1)).toEqual([
      'kermachPlugin: тег roadmap вставлен не окном — пропущен',
      'kermachPluginCore: тег roadmap вставлен не окном — пропущен',
      'kermachPlugin вызван не из кода плагина при загрузке — пропущен',
    ]);
    // The old name is the same function (plugin interface v1).
    expect(w.win['terminalusPlugin']).toBe(w.win['kermachPlugin']);
  });

  /** The caps of the legacy page: a group -> its members, in the order of `makeCaps`. */
  const legacyCaps = () => {
    const legacy = LEGACY.slice(LEGACY.indexOf('const makeCaps = '), LEGACY.indexOf('w.kermachPluginCore = '));
    const groups = [...legacy.matchAll(/^ {6}(\w+): \{/gm)].map((m) => m[1]!);
    return Object.fromEntries(
      groups.map((g) => {
        const from = legacy.indexOf(`      ${g}: {`);
        const to = legacy.indexOf('\n      },', from);
        return [g, [...legacy.slice(from, to).matchAll(/^ {8}(\w+): /gm)].map((m) => m[1]!)];
      }),
    );
  };
  it(`${LEGACY_SIDE}: the recorded caps are those of its makeCaps`, () => {
    recorded('plugin-caps').legacy(legacyCaps());
  });
  it('§6.1: a built-in plugin gets the recorded caps, each a function', async () => {
    const w = world(LIST);
    await tick();
    let host: BuiltInHost | null = null;
    w.run('roadmap', () => w.plugin((h) => void (host = h)));
    const caps = Object.entries(host!.caps as unknown as Record<string, Record<string, unknown>>);
    recorded('plugin-caps').sameAll(Object.fromEntries(caps.map(([g, members]) => [g, Object.keys(members)])));
    for (const [g, members] of caps)
      for (const [name, member] of Object.entries(members)) expect(typeof member, `${g}.${name}`).toBe('function');
  });

  it('§6.1: the host has the members of BuiltInHost, and the caps those of the legacy makeCaps', async () => {
    const w = world(LIST);
    await tick();
    let host: BuiltInHost | null = null;
    w.run('roadmap', () => w.plugin((h) => void (host = h)));
    expect(w.journal).toContain('плагин roadmap: включён');
    const contract = read('contract/plugin.ts');
    const block = contract.slice(
      contract.indexOf('export interface BuiltInHost'),
      contract.indexOf('export interface CoreHook'),
    );
    const want = sorted([...block.matchAll(/^ {2}readonly (\w+)/gm)].map((m) => m[1] ?? ''));
    expect(sorted(Object.keys(host ?? {}))).toEqual(want);
    const legacy = LEGACY.slice(LEGACY.indexOf('const makeCaps = '), LEGACY.indexOf('w.kermachPluginCore = '));
    const groups = [...legacy.matchAll(/^ {6}(\w+): \{/gm)].map((m) => m[1]);
    const members = (g: string) => {
      const from = legacy.indexOf(`      ${g}: {`);
      const to = legacy.indexOf('\n      },', from);
      return [...legacy.slice(from, to).matchAll(/^ {8}(\w+): /gm)].map((m) => m[1]);
    };
    const caps = host!.caps as unknown as Record<string, Record<string, unknown>>;
    expect(Object.keys(caps)).toEqual(groups);
    for (const g of groups) expect([g, Object.keys(caps[g] ?? {})]).toEqual([g, members(g)]);
    expect(sorted(Object.keys(host!.pages))).toEqual(
      sorted(['addButton', 'addTab', 'isActive', 'removeButton', 'removeTab', 'setTab', 'show']),
    );
    expect(host!.project).toEqual(PROJECT);
    expect(host!.right).toBe(w.places['right']);
    expect(host!.side).toBe(w.places['sideFoot']);
    expect(host!.terminals()).toEqual([
      { sid: 'a', kind: 'shell', title: 'a', color: '', icon: '', alive: true, state: '' },
    ]);
    expect(host!.pages['isActive']?.('a' as never)).toBe(true);
  });

  it('§6.1: the caps give the raw answers of the bridge, a failure as main gave it, and the plugin its own calls', async () => {
    const w = world(LIST);
    await tick();
    let host: BuiltInHost | null = null;
    w.run('roadmap', () => w.plugin((h) => void (host = h)));
    expect(await host!.caps.projects.copy('p2')).toEqual({ error: 'не копия' });
    host!.caps.clipboard.write('текст');
    expect(await host!.caps.links.has('a.md')).toEqual({ has: true });
    expect(await host!.call('roadmap:list', 1, 'x')).toEqual({ error: 'нет такой команды' });
    expect(await host!.caps.tabs.closeSilently('a')).toEqual({ ok: true });
    host!.log('слово');
    expect(w.calls.filter((c) => typeof c[1] !== 'function')).toEqual([
      ['projects:copy', 'p2'],
      ['clip:write', 'текст'],
      ['link:has', 'a.md'],
      ['plugin:call', 'roadmap', 'roadmap:list', 1, 'x'],
      ['term:close', 'a'],
    ]);
    expect(w.journal).toContain('плагин roadmap: слово');
  });

  it('§6.1: each cap of docs/renderer-inventory.md §8.2 reaches its member of the bridge, with its arguments', async () => {
    const w = world(LIST);
    await tick();
    let host: BuiltInHost | null = null;
    w.run('roadmap', () => w.plugin((h) => void (host = h)));
    const caps = host!.caps;
    await caps.links.open('https://example.com', 'roadmap');
    expect(await caps.settings.get()).toEqual({ ui: 'kermach' });
    expect(await caps.settings.set({ ui: 'termius' } as never)).toEqual({ ok: true });
    expect(await caps.projects.list()).toEqual([PROJECT]);
    caps.projects.open('p2');
    expect(await caps.projects.removeCopy('p3')).toEqual({ ok: true });
    expect(await caps.projects.update('p1', { name: 'B' } as never)).toEqual({ ok: true });
    expect(await caps.agents.list()).toEqual([{ name: 'helper' }]);
    expect(await caps.project.info()).toEqual(PROJECT);
    const subs = [
      caps.settings.onChanged(() => {}),
      caps.project.onChanged(() => {}),
      caps.window.onBlur(() => {}),
      caps.window.onFocus(() => {}),
    ];
    expect(subs.every((off) => typeof off === 'function')).toBe(true);
    expect(w.calls.map((c) => (typeof c[1] === 'function' ? [c[0]] : c))).toEqual([
      ['link:open', 'https://example.com', 'roadmap'],
      ['settings:get'],
      ['settings:set', { ui: 'termius' }],
      ['projects:list'],
      ['projects:open', 'p2'],
      ['projects:removeCopy', 'p3'],
      ['projects:update', 'p1', { name: 'B' }],
      ['agents:list'],
      ['project:info'],
      ['settings.onChanged'],
      ['project.onChanged'],
      ['win.onBlur'],
      ['win.onFocus'],
    ]);
  });

  it('§6.1: kermachPluginCore runs at load while the plugin is off, with its caps and its call', async () => {
    const w = world(LIST);
    await tick();
    let core: CoreHook | null = null;
    const setup = vi.fn();
    w.run('limits', () => {
      w.core((c) => void (core = c));
      w.plugin(setup);
    });
    expect(setup).not.toHaveBeenCalled();
    expect(core!.id).toBe('limits');
    expect(Object.keys(core!.caps)).toEqual([
      'links',
      'settings',
      'clipboard',
      'projects',
      'tabs',
      'agents',
      'project',
      'window',
    ]);
    await core!.call('limits:get');
    expect(w.calls.at(-1)).toEqual(['plugin:call', 'limits', 'limits:get']);
    // Its subscriptions live with the page: a stop of the plugin does not drop them.
    core!.caps.settings.onChanged(() => {});
    w.settings({ plugins: { limits: true } });
    w.settings({ plugins: { limits: false } });
    expect(w.offs).toEqual([]);
  });

  it('t220: the settings start and stop a plugin; its stop, its subscriptions and its watchers go, the empty places hide', async () => {
    const w = world(LIST);
    await tick();
    const stop = vi.fn();
    const watch = vi.fn();
    let starts = 0;
    w.run('limits', () =>
      w.plugin((host) => {
        starts++;
        const row = { hidden: true };
        (host.bottom as Place).children.push(row);
        row.hidden = false;
        (host.bottom as Place).hidden = false;
        host.on('used', () => {});
        host.caps.window.onBlur(() => {});
        host.onTerminals(watch);
        return () => {
          stop();
          row.hidden = true;
        };
      }),
    );
    expect(starts).toBe(0);
    w.settings({ plugins: { limits: true } });
    expect(starts).toBe(1);
    // Switched on in the window: told by that (D-057), and then with each change of the tabs.
    expect(watch).toHaveBeenCalledTimes(1);
    w.loader.told();
    expect(watch).toHaveBeenCalledTimes(2);
    // The same settings from main do not start it twice; they confirm the switch, and it is told once more.
    w.settings({ plugins: { limits: true } });
    expect(starts).toBe(1);
    expect(watch).toHaveBeenCalledTimes(3);
    w.settings({ plugins: { limits: false } });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(sorted(w.offs)).toEqual(['plugin.on limits used', 'win.onBlur']);
    w.loader.told();
    expect(watch).toHaveBeenCalledTimes(3);
    expect(w.places['bottom']?.hidden).toBe(true);
    expect(w.journal.filter((l) => l.startsWith('плагин limits:'))).toEqual([
      'плагин limits: загружен',
      'плагин limits: включён',
      'плагин limits: выключен',
    ]);
    // With no word in the settings, the flag of plugin.json decides.
    w.settings({ plugins: {} });
    expect(starts).toBe(2);
  });

  // divergence: D-057
  it('a plugin switched on in the window is told of the tabs at its start and once more when main confirms the setting; no other plugin is, and none at the load', async () => {
    const w = world(LIST);
    await tick();
    const told: string[] = [];
    const watching = (id: string) => () =>
      w.plugin((host) => {
        told.push(`${id} started`);
        host.onTerminals(() => void told.push(`${id} told`));
      });
    w.run('roadmap', watching('roadmap'));
    w.run('limits', watching('limits'));
    // The first settings come: what is on already, and what stays off, are not told.
    w.settings({ plugins: { roadmap: true, limits: false } });
    expect(told).toEqual(['roadmap started']);
    w.settings({ plugins: { roadmap: true, limits: true } });
    expect(told).toEqual(['roadmap started', 'limits started', 'limits told']);
    // The same settings again, as main sends them to every window after the write; then again for some other change.
    w.settings({ plugins: { roadmap: true, limits: true } });
    expect(told.slice(3)).toEqual(['limits told']);
    w.settings({ plugins: { roadmap: true, limits: true } });
    expect(told).toHaveLength(4);
    w.settings({ plugins: { roadmap: false, limits: true } });
    expect(told).toHaveLength(4);
    w.settings({ plugins: { roadmap: true, limits: true } });
    expect(told.slice(4)).toEqual(['roadmap started', 'roadmap told']);
    // Off again before main answers: nothing is left to tell, neither now nor at the next start.
    w.settings({ plugins: { roadmap: false, limits: true } });
    w.settings({ plugins: { roadmap: false, limits: true } });
    expect(told).toHaveLength(6);
  });

  // divergence: D-057
  it('#366: main writes the switch later than the plugin asks its main part: the first call is refused, the one after the write starts it', async () => {
    let written = false;
    const answers: string[] = [];
    const w = world(LIST, {
      call: (id, cmd) => {
        answers.push(`${String(id)} ${String(cmd)} ${written ? 'done' : 'refused'}`);
        return written ? {} : { error: 'плагин выключен' };
      },
    });
    await tick();
    // As plugins/roadmap/window.js: one `sync` for a batch of calls, 300 ms after the first.
    w.run('roadmap', () =>
      w.plugin((host) => {
        let timer: unknown = null;
        host.onTerminals(() => {
          timer ??= setTimeout(() => {
            timer = null;
            void host.call('sync');
          }, 300);
        });
      }),
    );
    w.settings({ plugins: { roadmap: false } });
    vi.useFakeTimers();
    try {
      w.settings({ plugins: { roadmap: true } });
      vi.advanceTimersByTime(1000);
      expect(answers).toEqual(['roadmap sync refused']);
      written = true;
      w.settings({ plugins: { roadmap: true } });
      vi.advanceTimersByTime(1000);
      expect(answers).toEqual(['roadmap sync refused', 'roadmap sync done']);
      // A quick write: both calls come in one batch, so there is one `sync`.
      w.settings({ plugins: { roadmap: false } });
      w.settings({ plugins: { roadmap: true } });
      vi.advanceTimersByTime(20);
      w.settings({ plugins: { roadmap: true } });
      vi.advanceTimersByTime(1000);
      expect(answers).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a watcher that throws when its plugin is switched on: one line of the journal, the plugin stays on', async () => {
    const w = world(LIST);
    await tick();
    w.run('limits', () =>
      w.plugin((host) =>
        host.onTerminals(() => {
          throw new Error('сломался');
        }),
      ),
    );
    const lines = [
      'плагин limits: загружен',
      'плагин limits: включён',
      'плагин limits: ошибка в onTerminals: Error: сломался (дальше в журнал не пишется)',
    ];
    w.settings({ plugins: { limits: true } });
    expect(w.journal.filter((l) => l.startsWith('плагин limits:'))).toEqual(lines);
    w.loader.told();
    expect(w.journal.filter((l) => l.startsWith('плагин limits:'))).toEqual(lines);
  });

  it('t851: openTab refuses human and bypass and a call without an object; the rest goes to the page, focus apart', async () => {
    const w = world(LIST);
    await tick();
    let host: BuiltInHost | null = null;
    w.run('roadmap', () => w.plugin((h) => void (host = h)));
    const open = host!.openTab as (o: unknown) => Promise<unknown>;
    expect(await open({ kind: 'claude', human: true })).toEqual({
      error: 'Only a person can turn on “no permission prompts” mode: the “+” menu item or the project setting',
    });
    expect(await open({ kind: 'claude', bypass: false })).toMatchObject({ error: expect.any(String) });
    expect(await open('claude')).toEqual({ error: 'openTab: expected an object { kind, ... }' });
    expect(await open({ kind: 'claude', prompt: 'привет', focus: false })).toEqual({ session: { sid: 'n' } });
    await open({ kind: 'shell', cwd: 'src' });
    expect(w.opened).toEqual([
      ['claude', { prompt: 'привет' }, false],
      ['shell', { cwd: 'src' }, true],
    ]);
  });

  it('H3: an error in a plugin code reaches the journal with its name; an error in a watcher is written once', async () => {
    const w = world(LIST);
    await tick();
    w.error('kermach-app://app/plugins/roadmap/window.js', 'Uncaught TypeError: x', 12);
    w.error('kermach-app://app/renderer/dist/project.js', 'not a plugin', 1);
    let calls = 0;
    w.run('roadmap', () =>
      w.plugin((host) =>
        host.onTerminals(() => {
          calls++;
          throw new Error('сломался');
        }),
      ),
    );
    w.loader.told();
    w.loader.told();
    expect(calls).toBe(2);
    expect(w.journal.filter((l) => l.startsWith('плагин roadmap:'))).toEqual([
      'плагин roadmap: ошибка в коде: Uncaught TypeError: x (строка 12)',
      'плагин roadmap: включён',
      'плагин roadmap: ошибка в onTerminals: Error: сломался (дальше в журнал не пишется)',
    ]);
  });

  it('Dialogs.onSettings, which the Frame plugin calls at its load: the settings read, then each new one', async () => {
    const w = world(LIST, { settings: { plugins: {}, uiZoom: 100 } });
    const seen: unknown[] = [];
    (w.win['Dialogs'] as { onSettings: (fn: (s: unknown) => void) => void }).onSettings((s) => seen.push(s));
    w.settings({ plugins: {}, uiZoom: 125 });
    expect(seen).toEqual([
      { plugins: {}, uiZoom: 100 },
      { plugins: {}, uiZoom: 125 },
    ]);
  });

  it('t277: the first terminal request waits for the tags at most 500 ms', async () => {
    // A loader of its own: the one of the file has settled already. The clock begins when the list is asked and the
    // settings are read (#339); no tag of this world ever runs.
    vi.resetModules();
    const fresh = await import('../../renderer/next/src/plugins/loader.ts');
    world(LIST, { settings: { plugins: {} }, start: fresh.startPlugins });
    const at = Date.now();
    await fresh.settled();
    expect(Date.now() - at).toBeLessThan(PLUGINS_WAIT_MS + 200);
  });
});

describe('renderer/next: the places of the plugins in the project window', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(
    handlers: Record<string, FakeHandler>,
    use: (page: {
      readonly byId: (id: string) => TestHost.TestElement | undefined;
      readonly mounts: (name: string) => readonly TestHost.MountRecord[];
      readonly wait: (ms?: number) => Effect.Effect<void>;
      readonly panes: () => readonly (string | undefined)[];
      readonly fake: ReturnType<typeof makeFake>;
      /** A click on the first element of this id; the text of one; how many elements have this test id. */
      readonly fire: (id: string) => void;
      readonly textOf: (id: string) => string;
      readonly count: (testId: string) => number;
    }) => Effect.Effect<A>,
  ) => {
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 16, plugins: {}, pluginSettings: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'project:info': () => PROJECT,
      'apikey:get': () => PROJECT_WINDOW_ANSWERS['apikey:get']?.(),
      'agents:list': () => [],
      'agents:named': () => [],
      // No layout file: the first list is asked once it has answered (P35, #260).
      'layout:get': () => null,
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const page = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait();
      return yield* use({
        byId: (id) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined,
        mounts: (name) => host.mounts().filter((m) => m.mount.name === name),
        wait,
        panes: () =>
          (page.all(Locator.testId('project.pane')) as TestHost.TestElement[]).map((p) => p.attrs['data-sid']),
        fake,
        fire: (id) => {
          for (const el of page.all(Locator.attr('id', id)).slice(0, 1)) Locator.fire(el, 'click', {});
        },
        textOf: (id) => {
          const el = page.all(Locator.attr('id', id))[0];
          return el ? Locator.textOf(el) : '';
        },
        count: (testId) => page.all(Locator.testId(testId)).length,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  it('§6.2: #bottom, #right and #sideFoot are handed to a mount; the view puts no `hidden` back on them', async () => {
    await open({}, (page) =>
      Effect.sync(() => {
        for (const id of ['bottom', 'right', 'sideFoot'])
          expect([id, page.byId(id)?.attrs['hidden']]).toEqual([id, undefined]);
        // #bottom is the mount of the bottom line (P12) and #sideFoot the mount of its rows (P8): both leave the
        // attribute to the plugins.
        expect(page.mounts('PluginPlace')).toHaveLength(1);
        expect(page.mounts('BottomLine')).toHaveLength(1);
        expect(page.mounts('SideRows')).toHaveLength(1);
      }),
    );
  });

  it('§6.1: the mount of the plugins gets the project and the tabs; a tab a plugin opens or closes comes to the page', async () => {
    await open(
      { 'term:list': () => ({ sessions: [{ sid: 'a', kind: 'shell', title: 'a', icon: 'star', alive: true }] }) },
      (page) =>
        Effect.gen(function* () {
          page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
          yield* page.wait();
          const plugins = () => page.mounts('Plugins').at(-1);
          const active = () => (plugins()?.mount.args as { active?: string } | undefined)?.active;
          expect(plugins()?.mount.args).toMatchObject({
            project: PROJECT,
            terminals: [{ sid: 'a', kind: 'shell', title: 'a', icon: 'star', alive: true, state: '' }],
            active: 'a',
          });
          const tab = (sid: string) => ({
            sid,
            kind: 'claude',
            title: sid,
            color: '',
            runs: '',
            icon: '',
            bypass: false,
            warm: false,
            warmLast: null,
            state: '',
            alive: true,
            hidden: false,
            connecting: false,
            failed: false,
            notice: '',
          });
          plugins()?.answer({ what: 'opened', tab: tab('b'), focus: false });
          yield* page.wait();
          expect(page.panes()).toEqual(['a', 'b']);
          expect(active()).toBe('a');
          plugins()?.answer({ what: 'opened', tab: tab('c'), focus: true });
          yield* page.wait();
          expect(active()).toBe('c');
          plugins()?.answer({ what: 'dropped', sid: 'c' });
          yield* page.wait();
          expect(page.panes()).toEqual(['a', 'b']);
        }),
    );
  });
  it('t1211: an agent of the browser that main refused is the "Error" tab, and its line is written once, by the host', async () => {
    await open({ 'term:list': () => ({ sessions: [] }) }, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        page.mounts('Plugins').at(-1)?.answer({ what: 'failed', kind: 'claude', text: 'нет связи' });
        yield* page.wait();
        const panes = page.panes();
        expect(panes).toHaveLength(1);
        expect(String(panes[0])).toMatch(/^-\d+$/);
        // The host wrote «не открыл …» with main's answer (plugins/places.ts); the page does not write it again.
        expect(page.fake.calls.filter((c) => c.ch === 'term:log' && String(c.args[0]).startsWith('не открыл'))).toEqual(
          [],
        );
      }),
    );
  });
  /** The redraws of the legacy page the mount is told of, and the rest of its arguments: a change of either is one `told()`. */
  const drawn = (page: { readonly mounts: (name: string) => readonly TestHost.MountRecord[] }) => {
    const { draws, ...rest } = page.mounts('Plugins').at(-1)?.mount.args as { draws?: number };
    return { draws, rest };
  };
  const measured = (page: { readonly mounts: (name: string) => readonly TestHost.MountRecord[] }) =>
    page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
  it('t2117: the own icons changed: the watchers of the plugins are told once, and the project is asked again (project-page.js:45, :2345)', async () => {
    await open({ 'term:list': () => ({ sessions: [{ sid: 'a', kind: 'shell', title: 'a', alive: true }] }) }, (page) =>
      Effect.gen(function* () {
        measured(page);
        yield* page.wait();
        const was = drawn(page);
        const asked = () => page.fake.calls.filter((c) => c.ch === 'project:info').length;
        const before = asked();
        page.fake.fire('tabIcons:changed', []);
        yield* page.wait();
        expect.soft(asked() - before, 'project:info').toBe(1);
        expect.soft(drawn(page), 'told').not.toEqual(was);
        expect(drawn(page)).toEqual({ draws: (was.draws as number) + 1, rest: was.rest });
      }),
    );
  });
  it('P22: a lost link tells the watchers once, without tabs too (project-page.js:2356-2360)', async () => {
    for (const sessions of [[], [{ sid: 'a', kind: 'shell', title: 'a', alive: true }]])
      await open({ 'term:list': () => ({ sessions }) }, (page) =>
        Effect.gen(function* () {
          measured(page);
          yield* page.wait();
          const was = drawn(page);
          page.fake.fire('term:lost');
          yield* page.wait();
          expect.soft(drawn(page), `told, ${sessions.length} tabs`).not.toEqual(was);
          expect.soft(drawn(page).draws, `once, ${sessions.length} tabs`).toBe((was.draws as number) + 1);
        }),
      );
  });
  const hiddenTab = { sid: 'h', kind: 'claude', title: 'h', alive: true, hidden: true, state: 'working' };
  const shownTab = { sid: 'a', kind: 'shell', title: 'a', alive: true };
  /** Lists of main one after another: what changed, the list, how many redraws the mount is told of, whether its other arguments change. */
  const lists = async (start: object[], steps: readonly (readonly [string, object[], number, boolean])[]) => {
    let sessions = start;
    await open({ 'term:list': () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        measured(page);
        yield* page.wait(300);
        for (const [what, next, more, tabs] of steps) {
          const was = drawn(page);
          sessions = next;
          page.fake.fire('term:changed');
          yield* page.wait(300);
          const now = drawn(page);
          expect.soft((now.draws as number) - (was.draws as number), what).toBe(more);
          if (tabs) expect.soft(now.rest, `${what}: the tabs`).not.toEqual(was.rest);
          else expect.soft(now.rest, `${what}: the tabs`).toEqual(was.rest);
        }
      }),
    );
  };
  it('P23: a tab in the background changed its state, its name or ended: the watchers are told once each time (project-page.js:1952)', async () => {
    const waits = { ...hiddenTab, state: 'waiting' };
    const named = { ...waits, title: 'other' };
    await lists(
      [shownTab, hiddenTab],
      [
        ['the state', [shownTab, waits], 1, false],
        ['the name', [shownTab, named], 1, false],
        ['the end', [shownTab, { ...named, alive: false }], 1, false],
      ],
    );
  });
  // divergence: D-057
  it('P23: a list with the same background tells nobody', async () => {
    await lists([shownTab, hiddenTab], [['the same list', [{ ...shownTab }, { ...hiddenTab }], 0, false]]);
  });
  it('P23: the background and the tabs change in one list: the watchers are told once', async () => {
    await lists(
      [shownTab, hiddenTab],
      [['a tab is shown again', [shownTab, { ...hiddenTab, hidden: false }], 1, true]],
    );
  });
  it('P23: a tab in the background was closed by `kermach tab close`: the watchers are told once, and not again by the list after it (project-page.js:1153)', async () => {
    let sessions: object[] = [shownTab, hiddenTab];
    await open({ 'term:list': () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        measured(page);
        yield* page.wait(300);
        const was = drawn(page);
        page.mounts('TermCli').at(-1)?.answer({ what: 'unbackground', sid: 'h' });
        yield* page.wait();
        expect.soft(drawn(page)).toEqual({ draws: (was.draws as number) + 1, rest: was.rest });
        sessions = [shownTab];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(drawn(page)).toEqual({ draws: (was.draws as number) + 1, rest: was.rest });
      }),
    );
  });
  it('request 17b: a tab a plugin is opening is being made: a list on its way does not bring it before its answer (project-page.js:1617, :2245)', async () => {
    const tabs = (...sids: string[]) => sids.map((sid) => ({ sid, kind: 'shell', title: sid, alive: true }));
    const full = (sid: string) => ({
      sid,
      kind: 'shell',
      title: sid,
      color: '',
      runs: '',
      icon: '',
      bypass: false,
      warm: false,
      warmLast: null,
      state: '',
      alive: true,
      hidden: false,
      connecting: false,
      failed: false,
      notice: '',
    });
    for (const refused of [false, true]) {
      const slow: ((sessions: unknown) => void)[] = [];
      let wait = false;
      const list = () => (wait ? new Promise((r) => slow.push(r)) : { sessions: tabs('a') });
      await open({ 'term:list': list }, (page) =>
        Effect.gen(function* () {
          measured(page);
          yield* page.wait();
          const plugins = () => page.mounts('Plugins').at(-1);
          const lists = () => page.fake.calls.filter((c) => c.ch === 'term:list').length;
          wait = true;
          page.fake.fire('term:changed');
          yield* page.wait(300);
          expect(slow).toHaveLength(1);
          plugins()?.answer({ what: 'making' });
          yield* page.wait();
          // Main has the tab already: its answer to the list was made after the create.
          slow[0]?.({ sessions: tabs('a', 'b') });
          yield* page.wait();
          expect(page.panes(), 'before the answer').toEqual(['a']);
          const asked = lists();
          plugins()?.answer(refused ? { what: 'unmade' } : { what: 'opened', tab: full('b'), focus: false });
          yield* page.wait(300);
          expect(page.panes(), 'after it').toEqual(refused ? ['a'] : ['a', 'b']);
          // Held back and not the one that came: the list is asked again, as the legacy `dirty`.
          expect(lists() - asked, `refused ${refused}`).toBe(refused ? 1 : 0);
        }),
      );
    }
  });
  it('request 17b: the host says that a tab is being made before it asks main, and how it ended', async () => {
    const { openFor } = await import('../../renderer/next/src/plugins/places.ts');
    const session = { sid: 'b', kind: 'shell', title: 'b' };
    for (const [answer, last] of [
      [() => Promise.resolve({ session }), 'opened'],
      [() => Promise.resolve({ error: 'нет' }), 'unmade'],
      [() => Promise.reject(new Error('нет связи')), 'unmade'],
    ] as const) {
      const said: string[] = [];
      const raw = { log: () => undefined, term: { create: () => (said.push('create'), answer()) } };
      await openFor(raw as never, (t) => void said.push(t.what), { cols: 80, rows: 24 }, 'shell', {}, false);
      expect(said).toEqual(['making', 'create', last]);
    }
  });
  it('request 17b, P18: a tab a plugin closes is in `closing` from the call: a list that comes meanwhile does not bring it back', async () => {
    const both = () => ({
      sessions: [
        { sid: 'a', kind: 'shell', title: 'a', alive: true },
        { sid: 'b', kind: 'shell', title: 'b', alive: true },
      ],
    });
    await open({ 'term:list': both }, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        const plugins = () => page.mounts('Plugins').at(-1);
        plugins()?.answer({ what: 'closing', sid: 'b' });
        plugins()?.answer({ what: 'dropped', sid: 'b' });
        yield* page.wait();
        page.fake.fire('term:changed');
        yield* page.wait();
        expect(page.panes()).toEqual(['a']);
      }),
    );
  });
  it('P8, t2108: the header sections are Projects, Dashboard, the rows of Tasks and Automations, and Settings', async () => {
    await open({ 'term:list': () => ({ sessions: [] }) }, (page) =>
      Effect.gen(function* () {
        expect(page.mounts('PluginPlace')).toHaveLength(1);
        const rows = () => page.mounts('SideRows').at(-1);
        expect(rows()?.mount.args).toEqual({ press: { id: '', n: 0 } });
        const nav = () => (page.byId('hdrNav')?.children ?? []) as TestHost.TestElement[];
        const shown = () => nav().map((c) => [c.attrs['id'], c.attrs['hidden'] === undefined]);
        // No row of the plugins yet: no section of theirs.
        expect(shown()).toEqual([
          ['hdrProjects', true],
          ['hdrDash', true],
          ['hdrTasks', false],
          ['hdrAuto', false],
          ['hdrSet', true],
        ]);
        expect([page.textOf('hdrProjects'), page.textOf('hdrDash'), page.textOf('hdrSet')]).toEqual([
          'Projects',
          'Dashboard',
          'Settings',
        ]);
        // The rows came (the mount read #sideFoot): Tasks with its counter and the dot of a new result, no Automations.
        rows()?.answer({ tasks: { text: 'Tasks · 3', dot: true }, automations: null });
        yield* page.wait();
        expect(shown().map(([, on]) => on)).toEqual([true, true, true, false, true]);
        expect(page.textOf('hdrTasks')).toBe('Tasks · 3');
        const dot = page
          .byId('hdrTasks')
          ?.children.find((c) => (c as TestHost.TestElement).attrs?.['class'] === 'dot') as
          | TestHost.TestElement
          | undefined;
        expect(dot?.attrs['title']).toBe('new result');
        // A press on a section of a plugin is a press on its row, by the mount.
        page.fire('hdrTasks');
        yield* page.wait();
        expect(rows()?.mount.args).toEqual({ press: { id: 'plugin-tasks', n: 1 } });
        rows()?.answer({
          tasks: { text: 'Tasks · 3', dot: false },
          automations: { text: 'Automations · 2', dot: false },
        });
        yield* page.wait();
        page.fire('hdrAuto');
        yield* page.wait();
        expect(rows()?.mount.args).toEqual({ press: { id: 'plugin-automations', n: 2 } });
        expect(
          page.byId('hdrTasks')?.children.some((c) => (c as TestHost.TestElement).attrs?.['class'] === 'dot'),
        ).toBe(false);
        // Projects opens the projects window, Dashboard is the command of its plugin, Settings the dialog of the window.
        page.fire('hdrProjects');
        page.fire('hdrDash');
        yield* page.wait();
        expect(page.fake.calls.filter((c) => c.ch === 'projects:window')).toHaveLength(1);
        expect(page.fake.calls.filter((c) => c.ch === 'plugin:call').map((c) => c.args)).toEqual([
          ['dashboard', 'dashboard:open'],
        ]);
        expect(page.count('dialog.root')).toBe(0);
        page.fire('hdrSet');
        yield* page.wait();
        expect(page.count('dialog.root')).toBe(1);
      }),
    );
  });
  it('P8: the projects window that does not open is a line of the journal', async () => {
    await open({ 'term:list': () => ({ sessions: [] }), 'projects:window': () => ({ error: 'no window' }) }, (page) =>
      Effect.gen(function* () {
        page.fire('hdrProjects');
        yield* page.wait();
        expect(page.fake.calls.filter((c) => c.ch === 'term:log').map((c) => String(c.args[0]))).toContain(
          'окно «Проекты» не открыто: no window',
        );
      }),
    );
  });
});

describe('renderer/next: the bottom line of the project window (P12), request 16 of S7', () => {
  const MIN = 60000;
  const NOW = Date.parse('2026-12-18T12:00:00.000Z');
  const words = {
    left: 'cache ≈ {n} min',
    gone: 'cache reset',
    liveHint: 'alive',
    goneHint: 'reset',
  };
  const claude = (more: Record<string, unknown> = {}) => ({
    kind: 'claude',
    runs: '',
    alive: true,
    state: 'done',
    stateAt: new Date(NOW - 10 * MIN).toISOString(),
    warmSentAt: 0,
    ...more,
  });

  it('P12, t2131: the cache lives an hour after the last turn, a turn going on is now, the last five minutes warn', () => {
    expect(cacheLabel(claude(), NOW, words)).toEqual({ text: 'cache ≈ 50 min', kind: 'live', tip: 'alive' });
    expect(cacheLabel(claude({ state: 'working', stateAt: '' }), NOW, words).text).toBe('cache ≈ 60 min');
    expect(
      cacheLabel(claude({ state: 'waiting', stateAt: new Date(NOW - 56 * MIN).toISOString() }), NOW, words),
    ).toEqual({ text: 'cache ≈ 4 min', kind: 'warn', tip: 'alive' });
    expect(cacheLabel(claude({ stateAt: new Date(NOW - 61 * MIN).toISOString() }), NOW, words)).toEqual({
      text: 'cache reset',
      kind: 'gone',
      tip: 'reset',
    });
    // The warm-up sent later extends it.
    const warmed = claude({ stateAt: new Date(NOW - 61 * MIN).toISOString(), warmSentAt: NOW - 20 * MIN });
    expect(cacheLabel(warmed, NOW, words).text).toBe('cache ≈ 40 min');
    // A shell that runs claude counts; a shell, an ended tab, a tab with no turn yet, no tab: no label.
    expect(cacheLabel(claude({ kind: 'shell', runs: 'claude' }), NOW, words).text).toBe('cache ≈ 50 min');
    for (const none of [
      claude({ kind: 'shell' }),
      claude({ alive: false }),
      claude({ stateAt: '' }),
      claude({ state: '' }),
      null,
    ])
      expect(cacheLabel(none, NOW, words)).toEqual({ text: '', kind: '', tip: '' });
  });

  it('P12, t2131: the sent time of a warm-up is the latest one, a later warmLast of another kind does not take it away', () => {
    const sent = (at: number) => ({ how: 'sent', why: '', at });
    let now = listed(NO_TABS, [tabOf({ ...session('a'), warmLast: sent(1000), stateAt: 'x' } as never)]);
    expect([now.panes[0]?.warmSentAt, now.panes[0]?.stateAt]).toEqual([1000, 'x']);
    now = listed(now, [
      tabOf({ ...session('a'), warmLast: { how: 'skip', why: 'draft', at: 2000 }, stateAt: 'y' } as never),
    ]);
    expect([now.panes[0]?.warmSentAt, now.panes[0]?.stateAt]).toEqual([1000, 'y']);
    now = listed(now, [tabOf({ ...session('a'), warmLast: sent(3000) } as never)]);
    expect(now.panes[0]?.warmSentAt).toBe(3000);
  });

  type Node = {
    id: string;
    hidden: boolean;
    textContent: string;
    title: string;
    dataset: Record<string, string>;
    style: Record<string, string>;
    children: Node[];
    prepend: (c: Node) => void;
    append: (c: Node) => void;
  };
  const node = (id = ''): Node => {
    const n: Node = {
      id,
      hidden: false,
      textContent: '',
      title: '',
      dataset: {},
      style: {},
      children: [],
      prepend: (c) => void n.children.unshift(c),
      append: (c) => void n.children.push(c),
    };
    return n;
  };
  const doc = () => {
    const body = new Set<string>();
    return {
      body,
      doc: {
        createElement: () => node(),
        body: { classList: { toggle: (c: string, on: boolean) => (on ? body.add(c) : body.delete(c)) } },
      },
    };
  };
  const args = (more: Record<string, unknown> = {}) => ({
    count: '2 terminals',
    terms: 2,
    waiting: false,
    tab: claude(),
    words,
    drawn: true,
    ...more,
  });

  it('P12, d235: the cache label first, the counter last with margin-left auto, the items of the plugins kept between', () => {
    const bottom = node('bottom');
    const limits = node('limits');
    bottom.append(limits);
    const { doc: d, body } = doc();
    paintBottom(bottom as never, d as never, args({ waiting: true }), NOW);
    expect(bottom.children.map((c) => c.id)).toEqual(['cacheLeft', 'limits', 'tabCount']);
    const [cache, , count] = bottom.children;
    expect([cache?.textContent, cache?.dataset['kind'], cache?.title, cache?.hidden]).toEqual([
      'cache ≈ 50 min',
      'live',
      'alive',
      false,
    ]);
    expect([count?.textContent, count?.style['marginLeft'], count?.hidden]).toEqual(['2 terminals', 'auto', false]);
    expect(bottom.hidden).toBe(false);
    expect(body.has('waiting')).toBe(true);
    // A second paint makes nothing again; the warn colour of the last minutes.
    paintBottom(
      bottom as never,
      d as never,
      args({ tab: claude({ stateAt: new Date(NOW - 57 * MIN).toISOString() }) }),
      NOW,
    );
    expect(bottom.children.map((c) => c.id)).toEqual(['cacheLeft', 'limits', 'tabCount']);
    expect([bottom.children[0]?.dataset['kind'], bottom.children[0]?.style['color']]).toEqual(['warn', '#E0A040']);
    expect(body.has('waiting')).toBe(false);
  });

  it('P12, d235: nothing is put in before the first list, so the plugins that came first stand between the two items', () => {
    const bottom = node('bottom');
    bottom.hidden = true;
    const { doc: d, body } = doc();
    paintBottom(bottom as never, d as never, args({ drawn: false, count: '0 terminals', terms: 0, tab: null }), NOW);
    expect([bottom.children.length, bottom.hidden, body.size]).toEqual([0, true, 0]);
    // Git puts its item first, Limits adds its own at the end (plugins/git/window.js, plugins/limits/window.js).
    bottom.append(node('limits'));
    bottom.prepend(node('git'));
    paintBottom(bottom as never, d as never, args(), NOW);
    expect(bottom.children.map((c) => c.id)).toEqual(['cacheLeft', 'git', 'limits', 'tabCount']);
  });

  it('P12, d235: plugins that come after the first list stand around the two items, as on the legacy page', () => {
    const bottom = node('bottom');
    const { doc: d } = doc();
    paintBottom(bottom as never, d as never, args(), NOW);
    bottom.append(node('limits'));
    bottom.prepend(node('git'));
    paintBottom(bottom as never, d as never, args(), NOW);
    expect(bottom.children.map((c) => c.id)).toEqual(['git', 'cacheLeft', 'tabCount', 'limits']);
  });

  it('P12: the line is drawn from the first list on, or from the first terminal when the list was refused', () => {
    const tr = { t: (_k: string, text: string) => text, form: () => 0 } as never;
    const pane = (more: object) => ({ sid: 'a', kind: 'shell', alive: true, state: '', runs: '', ...more });
    const drawn = (strip: object[], ready: boolean) => bottomArgs(strip as never, '', tr, ready).drawn;
    expect([drawn([], false), drawn([], true)]).toEqual([false, true]);
    expect([drawn([pane({ page: { kind: 'browser' } })], false), drawn([pane({})], false)]).toEqual([false, true]);
  });

  it('P12, t1274: no live terminal hides the counter, no label hides the cache, and the line is hidden with no visible child', () => {
    const bottom = node('bottom');
    const limits = node('limits');
    limits.hidden = true;
    bottom.append(limits);
    const { doc: d } = doc();
    paintBottom(bottom as never, d as never, args({ count: '0 terminals', terms: 0, tab: null }), NOW);
    expect(bottom.children.map((c) => [c.id, c.hidden])).toEqual([
      ['cacheLeft', true],
      ['limits', true],
      ['tabCount', true],
    ]);
    expect(bottom.hidden).toBe(true);
    // A plugin shows its item: the next paint shows the line.
    limits.hidden = false;
    paintBottom(bottom as never, d as never, args({ count: '0 terminals', terms: 0, tab: null }), NOW);
    expect(bottom.hidden).toBe(false);
  });
});

describe('renderer/next: the rows of the plugins for the header (P8), request 16 of S7', () => {
  type Row = { id: string; hidden: boolean; textContent: string; dot: boolean };
  const doc = (...rows: Row[]) => ({
    getElementById: (id: string) => {
      const r = rows.find((x) => x.id === id);
      return r
        ? {
            hidden: r.hidden,
            textContent: r.textContent,
            querySelector: (s: string) => (s === '.dot' && r.dot ? {} : null),
          }
        : null;
    },
  });

  it('P8, t2113: a row gives its text on one line and its dot; a hidden row or none gives no section', () => {
    expect(
      navRows(
        doc(
          { id: 'plugin-tasks', hidden: false, textContent: '  Tasks\n   · 3 ', dot: true },
          { id: 'plugin-automations', hidden: true, textContent: 'Automations', dot: false },
        ) as never,
      ),
    ).toEqual({ tasks: { text: 'Tasks · 3', dot: true }, automations: null });
    expect(navRows(doc() as never)).toEqual({ tasks: null, automations: null });
  });
});
