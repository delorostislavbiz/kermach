// The surface of the project page that the plugins and the command line read (Migration 05, S7 request 17;
// docs/renderer-design.md §6.3, docs/renderer-inventory.md §7.5). A name the plugins' own window code takes from the
// page must be there before the first tag runs; each answer is the legacy one, cut out of renderer/project-page.js and
// renderer/dialogs.js and run on the same input.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vite-plus/test';
import { startPlugins } from '../../renderer/next/src/plugins/loader.ts';
import { ROOT } from './legacy-page.mts';
import { LEGACY_SIDE, recorded } from './legacy-record.mts';

const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const PLUGINS = fs
  .readdirSync(path.join(ROOT, 'plugins'))
  .filter((d) => fs.existsSync(path.join(ROOT, 'plugins', d, 'window.js')));

/** What the window code of the plugins takes from the page: `Name` -> its members ('' when the name is used whole). */
export const wanted = (): Map<string, Set<string>> => {
  const out = new Map<string, Set<string>>();
  const assigned = new Set<string>();
  for (const id of PLUGINS) {
    const src = read('plugins', id, 'window.js');
    const alias = new Map<string, string>();
    for (const m of src.matchAll(
      /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\/\*\*[^*]*\*\/\s*)?\(?(?:w|window)\)?\.([A-Z][A-Za-z0-9_]*)\s*[;,\n)]/g,
    ))
      alias.set(m[1]!, m[2]!);
    for (const m of src.matchAll(/\b(?:w|window)\.([A-Z][A-Za-z0-9_]*)(?:\.([A-Za-z_][\w]*))?(\s*=[^=])?/g)) {
      if (m[3] && !m[2]) assigned.add(m[1]!);
      else (out.get(m[1]!) ?? out.set(m[1]!, new Set()).get(m[1]!)!).add(m[2] ?? '');
    }
    for (const m of src.matchAll(/\(\s*(?:\/\*\*[^*]*\*\/\s*)?\(?window\)?\)?\.([A-Z][A-Za-z0-9_]*)\b/g)) {
      (out.get(m[1]!) ?? out.set(m[1]!, new Set()).get(m[1]!)!).add('');
    }
    for (const [a, name] of alias)
      for (const m of src.matchAll(new RegExp(`\\b${a.replace('$', '\\$')}\\.([A-Za-z_][\\w]*)`, 'g')))
        (out.get(name) ?? out.set(name, new Set()).get(name)!).add(m[1]!);
  }
  for (const n of assigned) out.delete(n);
  return out;
};

/** Where the new page puts each name (a file of renderer/next/src that assigns it). */
const WHERE: Record<string, string> = {
  I18n: 'shared/globals.ts',
  Icons: 'shared/globals.ts',
  Theme: 'shared/globals.ts',
  Dialogs: 'shared/globals.ts',
  RightResize: 'project/right-mount.ts',
  KermachTermTabs: 'project/cli.ts',
  KermachTermClose: 'project/cli.ts',
  KermachTermBuffer: 'terminal/buffer.ts',
};

describe('S7 request 17: the names the plugins take from the page', () => {
  it('the plugins ask for the names this test knows, and the new page assigns each of them', () => {
    const names = [...wanted().keys()].sort();
    expect(names).toEqual(['Dialogs', 'I18n', 'Icons', 'RightResize', 'Theme'].sort());
    for (const n of names) {
      const file = read('renderer', 'next', 'src', WHERE[n]!);
      expect(file, `${n} in ${WHERE[n]}`).toMatch(new RegExp(`\\b${n}\\b`));
    }
  });

  it('the members of Dialogs the plugins call are menu, rename, change and onSettings', () => {
    expect([...(wanted().get('Dialogs') ?? [])].filter(Boolean).sort()).toEqual([
      'change',
      'menu',
      'onSettings',
      'rename',
    ]);
  });

  it('RightResize is read for fit, and the page offers fit, get and set (right-resize.js)', async () => {
    expect([...(wanted().get('RightResize') ?? [])].filter(Boolean)).toEqual(['fit']);
    const { resizeSurface } = await import('../../renderer/next/src/project/right.ts');
    expect(
      Object.keys(
        resizeSurface(
          (): void => undefined,
          () => 380,
        ),
      ).sort(),
    ).toEqual(['fit', 'get', 'set']);
  });

  it('the page offers KermachTermTabs and KermachTermClose to main (plugins/browser/cli.js)', () => {
    const cli = read('plugins', 'browser', 'cli.js');
    expect(cli).toMatch(/KermachTermTabs/);
    expect(cli).toMatch(/KermachTermClose/);
    expect(read('renderer', 'next', 'src', 'project', 'cli.ts')).toMatch(/KermachTermClose/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// KermachTermTabs, KermachTermClose

type Tab = { sid: string; kind: string; title: string; alive: boolean; page: boolean };
const TABS: Tab[] = [
  { sid: 'a', kind: 'shell', title: 'Terminal', alive: true, page: false },
  { sid: 'b', kind: 'claude', title: 'Claude 1', alive: true, page: false },
  { sid: 'c', kind: 'codex', title: 'Codex 1', alive: false, page: false },
  { sid: 'p', kind: 'browser', title: 'Site', alive: true, page: true },
  { sid: '-1', kind: 'shell', title: 'Error', alive: false, page: false },
  { sid: 'd', kind: 'agent:amp', title: 'Amp', alive: true, page: false },
];
const HIDDEN = [
  { sid: 'h1', kind: 'claude', title: 'Claude bg' },
  { sid: 'h2', kind: 'shell', title: 'Shell bg' },
];

/** The legacy functions, cut out and run on a page with TABS in the strip and HIDDEN in the background. */
const legacy = () => {
  const src = read('renderer', 'project-page.js');
  const from = src.indexOf(
    '  /** A live Claude, Codex or plugin agent: the button on it asks a question (closeTab). @param {Tab} x */',
  );
  const to = src.indexOf('\n  /**\n   * kermach tab buffer (t1231)', from);
  if (from < 0 || to < 0) throw new Error('KermachTermTabs is not where it was in renderer/project-page.js');
  const closed: string[] = [];
  const w: Record<string, any> = {};
  const tabs = new Map(TABS.map((x) => [x.sid, { ...x, pos: 0 }]));
  const ctx = vm.createContext({
    w,
    tabs,
    bg: [...HIDDEN],
    ordered: () => [...tabs.values()],
    closeFromPlugin: async (sid: string) => (closed.push(sid), sid === 'b' ? { error: 'не закрылась' } : { ok: true }),
    t: { term: { close: async (sid: string) => (closed.push(sid), sid === 'h2' ? { error: 'нет' } : { ok: true }) } },
    paintBg: () => undefined,
    render: () => undefined,
    String,
  });
  vm.runInContext(src.slice(from, to), ctx);
  return { w, closed };
};

describe('S7 request 17: kermach tab list and kermach tab close', () => {
  const known = { tabs: TABS, hidden: HIDDEN };

  it('KermachTermTabs lists the strip without the Error tab, then the background, as the legacy page does', async () => {
    const { termTabs } = await import('../../renderer/next/src/project/cli.ts');
    const { w } = legacy();
    expect(termTabs(known)).toEqual(JSON.parse(JSON.stringify(w['KermachTermTabs']())));
  });

  const cases: [string, unknown, unknown][] = [
    ['a shell', 'a', undefined],
    ['a live Claude, no force: refused with the words of the command', 'b', undefined],
    ['a live Claude with force: true', 'b', true],
    ['a live Claude with force "yes": not a force', 'b', 'yes'],
    ['a stopped Codex', 'c', undefined],
    ['a live agent of a plugin, no force', 'd', false],
    ['a page tab', 'p', true],
    ['the Error tab', '-1', true],
    ['a sid nobody has', 'zz', true],
    ['a sid that is not a string', 7, true],
    ['a hidden agent, no force', 'h1', undefined],
    ['a hidden agent, force', 'h1', true],
    ['a hidden shell that main refuses to close', 'h2', undefined],
  ];
  const record = recorded('term-tabs-close');
  it(`${LEGACY_SIDE}: the recorded answers are those of its KermachTermTabs and KermachTermClose`, async () => {
    const all: Record<string, unknown> = { tabs: legacy().w['KermachTermTabs']() };
    for (const [name, sid, force] of cases) {
      const old = legacy();
      const answer = await old.w['KermachTermClose'](sid, force);
      all[name] = { answer, closed: old.closed };
    }
    record.legacy(all);
  });
  it('KermachTermTabs and KermachTermClose: the recorded answers, and what main is asked to close', async () => {
    const { closeOf, termTabs } = await import('../../renderer/next/src/project/cli.ts');
    const all: Record<string, unknown> = { tabs: termTabs(known) };
    for (const [name, sid, force] of cases) {
      const closed: string[] = [];
      const fails: Record<string, string> = { b: 'не закрылась', h2: 'нет' };
      const close = async (s: string) => (closed.push(s), fails[s] ? { error: fails[s] } : { ok: true });
      all[name] = { answer: await closeOf(known, { close, left: () => undefined }, sid, force), closed };
    }
    record.sameAll(all);
  });

  for (const [name, sid, force] of cases)
    it(`KermachTermClose(${name}): the answer and the calls are the legacy ones`, async () => {
      const { closeOf } = await import('../../renderer/next/src/project/cli.ts');
      const old = legacy();
      const want = JSON.parse(JSON.stringify(await old.w['KermachTermClose'](sid, force)));
      const closed: string[] = [];
      const left: string[] = [];
      const got = await closeOf(
        known,
        {
          close: async (s: string) => (
            closed.push(s),
            s === 'b' || s === 'h2' ? { error: s === 'b' ? 'не закрылась' : 'нет' } : { ok: true }
          ),
          left: (s: string) => void left.push(s),
        },
        sid,
        force,
      );
      expect(JSON.parse(JSON.stringify(got))).toEqual(want);
      expect(closed).toEqual(old.closed);
      // A hidden tab that main closed leaves the list of the background at once; nothing else is told here.
      expect(left).toEqual(typeof sid === 'string' && sid.startsWith('h') && !('error' in want) ? [sid] : []);
    });
});

// ---------------------------------------------------------------------------------------------------------------------
// Dialogs.change

const legacyChange = () => {
  const src = read('renderer', 'dialogs.js');
  const from = src.indexOf(
    '  /** @type {{ uiZoom: number, termFont: number, sound: boolean, notify: boolean } | null} */\n  let cur = null;',
  );
  const to = src.indexOf('\n  /**\n   * Ctrl+plus / minus / 0', from);
  if (from < 0 || to < 0) throw new Error('change is not where it was in renderer/dialogs.js');
  const out: Record<string, any> = {};
  vm.runInContext(
    `${src.slice(from, to)}\n out.change = change; out.onSettings = onSettings; out.watch = watch;`,
    vm.createContext({ out, Promise }),
  );
  return out;
};

const loaderWith = (first: unknown) => {
  const subs = new Set<(s: any) => void>();
  let now = first as any;
  const win: Record<string, unknown> = { addEventListener: () => undefined, removeEventListener: () => undefined };
  const doc = {
    currentScript: null,
    createElement: () => ({ dataset: {} }),
    getElementById: () => null,
    body: { appendChild: () => undefined },
  };
  const raw = { log: () => undefined, plugins: { list: () => new Promise(() => undefined) } };
  const loader = startPlugins(
    raw as never,
    {} as never,
    { document: doc as never, window: win as never },
    {
      now: () => now,
      subscribe: (cb: (s: any) => void) => (subs.add(cb), () => void subs.delete(cb)),
    },
  );
  return { win, loader, said: (s: any) => ((now = s), subs.forEach((f) => f(s))) };
};

describe('S7 request 17: Dialogs.change (renderer/dialogs.js change)', () => {
  const START = { uiZoom: 100, termFont: 17, plugins: { git: true }, agents: { claude: { on: true } } };

  it('before the settings are read it answers null and does not call set', async () => {
    const { win } = loaderWith(null);
    const sets: unknown[] = [];
    const answer = await (win['Dialogs'] as any).change(
      { settings: { set: (p: unknown) => (sets.push(p), Promise.resolve('x')) } },
      { uiZoom: 125 },
    );
    expect(answer).toBeNull();
    expect(sets).toEqual([]);
  });

  it('merges plugins and agents one level deep, tells the listeners at once, and answers what set answers', async () => {
    const old = legacyChange();
    const seenOld: any[] = [];
    old['watch']({ settings: { onChanged: () => undefined, get: () => Promise.resolve(START) } });
    await Promise.resolve();
    await Promise.resolve();
    old['onSettings']((s: any) => seenOld.push(JSON.parse(JSON.stringify(s))));
    const setsOld: unknown[] = [];
    const patch = { uiZoom: 125, plugins: { files: false }, agents: { codex: { on: false } } };
    const gotOld = await old['change'](
      { settings: { set: (p: unknown) => (setsOld.push(p), Promise.resolve('set-answer')) } },
      patch,
    );
    // The legacy `change` takes the object whose `settings.set` saves (markdown: D.change({ settings: caps.settings }, patch)).
    const { win, said } = loaderWith(START);
    const seen: any[] = [];
    (win['Dialogs'] as any).onSettings((s: any) => seen.push(JSON.parse(JSON.stringify(s))));
    const sets: unknown[] = [];
    const got = await (win['Dialogs'] as any).change(
      { settings: { set: (p: unknown) => (sets.push(p), Promise.resolve('set-answer')) } },
      patch,
    );
    expect(got).toBe('set-answer');
    expect(gotOld).toBe('set-answer');
    expect(sets).toEqual([patch]);
    expect(seen.at(-1)).toEqual({
      uiZoom: 125,
      termFont: 17,
      plugins: { git: true, files: false },
      agents: { claude: { on: true }, codex: { on: false } },
    });
    expect(seenOld.length).toBeGreaterThan(0);
    said(START);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Dialogs.menu, Dialogs.rename: the answer is a promise of the choice, null when nothing was chosen

describe('S7 request 17: Dialogs.menu and Dialogs.rename', () => {
  it("menu and rename ask the page, and the answer is the page's: the id, the new name, or null", async () => {
    const { dialogHost } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    const host = dialogHost();
    const asked: unknown[] = [];
    host.watch((ask) => void asked.push(ask));
    const m = host.menu(10, 20, [{ id: 'a', label: 'A' }, '-', { head: 'G' }]);
    expect(host.now()).toMatchObject({ kind: 'menu', x: 10, y: 20 });
    host.answer(host.now()!.n, 'a');
    expect(await m).toBe('a');
    expect(host.now()).toBeNull();
    const r = host.rename({ value: 'old', title: 'T', max: 100 });
    expect(host.now()).toMatchObject({ kind: 'rename', value: 'old', title: 'T', max: 100 });
    host.answer(host.now()!.n, 'new');
    expect(await r).toBe('new');
  });

  it('a second ask closes the first with null (renderer/dialogs.js closeOpen); a late answer to the first does nothing', async () => {
    const { dialogHost } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    const host = dialogHost();
    const first = host.menu(0, 0, [{ id: 'a', label: 'A' }]);
    const n1 = host.now()!.n;
    const second = host.rename({ value: 'x' });
    expect(await first).toBeNull();
    host.answer(n1, 'late');
    expect(host.now()).toMatchObject({ kind: 'rename' });
    host.answer(host.now()!.n, null);
    expect(await second).toBeNull();
  });

  it('the page may hold the answer: menu never rejects, and an item the plugin made with extra keys is passed whole', async () => {
    const { dialogHost, menuItemsOf } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    const host = dialogHost();
    void host.menu(1, 2, [{ id: 'a', label: 'A', icon: undefined, danger: false, extra: 1 } as never]);
    expect(menuItemsOf(host.now() as never)).toEqual([{ id: 'a', label: 'A', danger: false }]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// RightResize

describe('S7 request 17: RightResize (renderer/right-resize.js)', () => {
  it('fit(px) is dropped after the edge was dragged, until fit(null); get() is the width asked for, rounded', async () => {
    const { NO_RIGHT, fitted, dragStart, defaultWidth, wantedWidth } =
      await import('../../renderer/next/src/project/right.ts');
    let r = { ...NO_RIGHT, ui: 'kermach' };
    expect(wantedWidth(r)).toBe(defaultWidth('kermach'));
    r = fitted(r, 420);
    expect(r.fit).toBe(420);
    // A fit narrower than the least is the least (PANEL_MIN 150), rounded.
    expect(fitted(r, 20.4).fit).toBe(150);
    expect(fitted(r, null).fit).toBeNull();
    const dragged = dragStart(r, 500, 380);
    expect(dragged.fit).toBeNull();
    expect(dragged.manual).toBe(true);
    expect(fitted(dragged, 300)).toBe(dragged);
    expect(fitted(dragged, null).manual).toBe(false);
  });

  it('set(px) is the width chosen: at least 150, rounded, written once', async () => {
    const { NO_PANEL, told } = await import('../../renderer/next/src/project/right.ts');
    const a = told(NO_PANEL, { what: 'set', px: 333.6 } as never);
    expect(a.panel.right.want).toBe(334);
    expect(a.write).toBe(334);
    expect(told(NO_PANEL, { what: 'set', px: 20 } as never).write).toBe(150);
  });

  it('kermach:rtabs is told when the width the strip needs changes, and not when it stays', async () => {
    const { rtabsChanged } = await import('../../renderer/next/src/project/right.ts');
    expect(rtabsChanged(0, 120)).toBe(true);
    expect(rtabsChanged(120, 120)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The two presses of History that went through `Dialogs.menu` (plugins/history/window.js:693 and :768, both `showGroups`)

describe('S7 request 17: the menus of History through Dialogs.menu', () => {
  /** `showGroups` as the plugin has it, cut out and run on the page's `Dialogs`. */
  const showGroups = async () => {
    const src = read('plugins', 'history', 'window.js');
    const from = src.indexOf('  const showGroups = async (at, list, pick) => {');
    const to = src.indexOf('\n  const paintCtx', from);
    if (from < 0 || to < 0) throw new Error('showGroups is not where it was in plugins/history/window.js');
    const { legacyDialogs } = await import('../../renderer/next/src/shared/globals.ts');
    const found: string[] = [];
    const w: Record<string, unknown> = { Dialogs: legacyDialogs() };
    // The page draws the menu a little after the call, so the lookup of the items by `[data-id]` right after it finds none
    // (the plugin guards for that: `e && ...`); the test says only that nothing throws then.
    const document = { querySelector: (q: string) => (found.push(q), null) };
    const out: Record<string, any> = {};
    vm.runInContext(
      `${src.slice(from, to)}\n out.showGroups = showGroups;`,
      vm.createContext({ w, document, closeMenu: () => undefined, stopped: false, out, Promise }),
    );
    return {
      run: out['showGroups'] as (at: unknown, list: unknown[], pick: (id: string) => void) => Promise<void>,
      found,
    };
  };
  const AT = { getBoundingClientRect: () => ({ right: 300, bottom: 40 }) };
  const LIST = [
    { head: 'Actions' },
    { id: 'resume', label: 'Resume', off: true, tip: 'The conversation is running' },
    '-',
    { head: 'Copy' },
    { id: 'copyId', label: 'Copy id' },
    '-',
    { id: 'trash', label: 'Trash', red: true },
  ];

  it('the press draws the menu under the button and gives the chosen id to pick; the plugin looks for its unavailable item', async () => {
    const { pageDialogs } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    const s = await showGroups();
    const picked: string[] = [];
    const done = s.run(AT, LIST, (id) => void picked.push(id));
    const ask = pageDialogs.now();
    expect(ask).toMatchObject({ kind: 'menu', x: 300, y: 42 });
    expect((ask as any).items).toEqual([
      { head: 'Actions' },
      { id: 'resume', label: 'Resume', danger: false, disabled: true, title: 'The conversation is running' },
      '-',
      { head: 'Copy' },
      { id: 'copyId', label: 'Copy id', danger: false, disabled: false },
      '-',
      { id: 'trash', label: 'Trash', danger: true, disabled: false },
    ]);
    expect(s.found).toEqual(['.dlg-menu [data-id="resume"]']);
    // (divergence: D-054) The page draws the menu a little later, so the plugin hands the tooltip over with the item (`title`).
    expect((ask as any).items[1]).toMatchObject({ id: 'resume', title: 'The conversation is running' });
    pageDialogs.answer(ask!.n, 'copyId');
    await done;
    expect(picked).toEqual(['copyId']);
  });

  it('Esc, a press outside or another menu gives null, and pick is not called', async () => {
    const { pageDialogs } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    const s = await showGroups();
    const picked: string[] = [];
    const done = s.run(AT, LIST, (id) => void picked.push(id));
    pageDialogs.answer(pageDialogs.now()!.n, null);
    await done;
    expect(picked).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The tags of the plugins that come after the start (companions.ts `pluginTags`, #302)

describe('S7 request 17: a plugin tag that comes after the start', () => {
  it('the page tells the plugins that are on again when the observer sees a tag put in the body', async () => {
    const { Effect, Stream } = await import('effect');
    const { pluginTags } = await import('../../renderer/next/src/project/companions.ts');
    const tags = new Set<string>();
    let seen: (() => void) | null = null;
    const g = globalThis as any;
    const before = { document: g.document, MutationObserver: g.MutationObserver };
    g.document = { body: {}, querySelector: (q: string) => (tags.has(q) ? {} : null) };
    g.MutationObserver = class {
      constructor(cb: () => void) {
        seen = cb;
      }
      observe() {}
      disconnect() {}
    };
    try {
      let fired = false;
      const told = await Effect.runPromise(
        pluginTags.pipe(
          Stream.take(2),
          Stream.tap(() =>
            Effect.sync(() => {
              if (fired) return;
              fired = true;
              tags.add('[data-plugin="roadmap"]');
              seen?.();
            }),
          ),
          Stream.runCollect,
        ),
      );
      expect(told).toEqual([
        { roadmap: false, history: false },
        { roadmap: true, history: false },
      ]);
    } finally {
      g.document = before.document;
      g.MutationObserver = before.MutationObserver;
    }
  });
});
