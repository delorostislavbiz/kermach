// The shared layer of the new pages beside the look and the icons: the language (S3), the keys (S6), the settings and the
// window's zoom (S13, S14), the copy of the old keys (S2), a width of the window (t2171), the events with a payload.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Layer, Stream } from 'effect';
import { AtomRegistry, Reactivity } from 'effect/reactivity';
import { ClientsLayer } from '../../renderer/next/src/adapter/clients.ts';
import { EventHub } from '../../renderer/next/src/adapter/events.ts';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { formOf, msg, translator } from '../../renderer/next/src/shared/i18n.ts';
import { clip, isMac, mod, tab, tabCmd, zoom } from '../../renderer/next/src/shared/keys.ts';
import { mediaAtom } from '../../renderer/next/src/shared/media.ts';
import { moveOldKeys } from '../../renderer/next/src/shared/moved.ts';
import * as S from '../../renderer/next/src/shared/settings.ts';
import { langOf, legacyPage } from './legacy-page.mts';
import { LEGACY_SIDE, recorded } from './legacy-record.mts';

describe('renderer/next: the language', () => {
  const FORMS = ['{n} tab', '{n} tabs', '{n} tabs'] as const;
  it('S3: without a dictionary the English of the call, by the English rule', () => {
    const { t, n, lang, say } = translator(null);
    expect(lang).toBe('en');
    expect(t('no.such', 'Open {name} {other}', { name: 'A' })).toBe('Open A {other}');
    expect(say(msg('no.such', 'Open'))).toBe('Open');
    expect([1, 2, 5, 21].map((c) => n('no.such', c, FORMS))).toEqual(['1 tab', '2 tabs', '5 tabs', '21 tabs']);
  });
  it('S3: with one its entry; a missing one stays English, with the English forms', () => {
    const uk = { lang: 'uk', dict: { a: 'Відкрити {x}', f: ['{n} вкладка', '{n} вкладки', '{n} вкладок'] } };
    const { t, n, lang } = translator(uk);
    expect(lang).toBe('uk');
    expect(t('a', 'Open {x}', { x: 1 })).toBe('Відкрити 1');
    expect([1, 2, 5, 21].map((c) => n('f', c, FORMS))).toEqual(['1 вкладка', '2 вкладки', '5 вкладок', '21 вкладка']);
    expect(n('no.such', 2, FORMS)).toBe('2 tabs');
    expect(t('toString', 'x')).toBe('x');
    expect(translator(uk)).toBe(translator(uk));
  });
  it('S3: Russian is ru.json on the new pages (D-037)', () => {
    const ru = langOf('ru');
    expect(translator(ru).t('projects.kermachProekty', 'x')).toBe(ru.dict['projects.kermachProekty']);
  });
  it('S3: a code that is no language has the Russian rule, as before', () => {
    for (const lang of ['xx', '!!']) expect([1, 2, 5].map((c) => formOf(c, lang))).toEqual([0, 1, 2]);
  });
});

describe('renderer/next: the keys', () => {
  it('S6: mod and zoom answer as keys.js on every set of modifiers, on both systems', () => {
    const { Keys } = legacyPage();
    const codes = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0', 'Digit1', 'KeyC'];
    for (const mac of [true, false])
      for (let m = 0; m < 16; m++)
        for (const code of codes) {
          const ev = { code, ctrl: !!(m & 1), meta: !!(m & 2), alt: !!(m & 4), shift: !!(m & 8) };
          const dom = { code, key: '', ctrlKey: ev.ctrl, metaKey: ev.meta, altKey: ev.alt, shiftKey: ev.shift };
          expect(mod(ev, mac)).toBe(Keys.mod(dom, mac));
          expect(zoom(ev, mac), JSON.stringify({ ...ev, mac })).toBe(Keys.zoom(dom, mac));
        }
    for (const p of ['MacIntel', 'Win32', '']) expect(isMac(p)).toBe(legacyPage(p).Keys.mac);
  });

  // The keys of the tabs and of the clipboard in the terminal (X4 uses them): the answers of keys.js and of keys.ts on every set of
  // modifiers, on both systems, by the physical key (`code`) and with the letters of a Russian layout in `key`.
  const KEYS = [
    ['Tab', 'Tab'],
    ['PageUp', 'PageUp'],
    ['PageDown', 'PageDown'],
    ['[', 'BracketLeft'],
    ['х', 'BracketLeft'],
    [']', 'BracketRight'],
    ['ъ', 'BracketRight'],
    ['c', 'KeyC'],
    ['с', 'KeyC'],
    ['v', 'KeyV'],
    ['м', 'KeyV'],
    ['w', 'KeyW'],
    ['ц', 'KeyW'],
    ['W', 'KeyW'],
    ['Insert', 'Insert'],
    ['F2', 'F2'],
    ['1', 'Digit1'],
    ['Escape', 'Escape'],
    ['a', 'KeyA'],
  ] as const;
  const each = (run: (ev: any, dom: any, mac: boolean, name: string) => void) => {
    for (const mac of [true, false])
      for (let m = 0; m < 16; m++)
        for (const [key, code] of KEYS) {
          const ev = { key, code, ctrl: !!(m & 1), meta: !!(m & 2), alt: !!(m & 4), shift: !!(m & 8) };
          const dom = { key, code, ctrlKey: ev.ctrl, metaKey: ev.meta, altKey: ev.alt, shiftKey: ev.shift };
          run(ev, dom, mac, JSON.stringify({ ...ev, mac }));
        }
  };
  it('S6: tab, clip and tabCmd answer as keys.js on every set of modifiers, on both systems, with a Russian layout', () => {
    const { Keys } = legacyPage();
    each((ev, dom, mac, name) => {
      expect(tab(ev, mac), name).toBe(Keys.tab(dom, mac));
      expect(tabCmd(ev, mac), name).toBe(Keys.tabCmd(dom, mac));
      for (const selected of [true, false])
        expect(clip(ev, mac, selected), `${name} ${selected}`).toBe(Keys.clip(dom, mac, selected));
    });
  });
  // The record keeps every combination that is an answer, by its name; each one that is not in it is "nothing".
  const record = recorded('keys');
  /** `ask` over both sweeps above: the name of a combination -> its answer, without the empty ones. */
  const answers = (ask: (what: string, ev: any, dom: any, mac: boolean) => unknown) => {
    const out: Record<string, Record<string, unknown>> = {};
    const put = (what: string, ev: any, dom: any, mac: boolean) => {
      const got = ask(what, ev, dom, mac);
      const held = [ev.ctrl && 'Ctrl', ev.meta && 'Meta', ev.alt && 'Alt', ev.shift && 'Shift'].filter(Boolean);
      if (got || got === 0)
        (out[`${what}, ${mac ? 'Mac' : 'Windows'}`] ??= {})[[...held, ev.key || ev.code].join('+')] = got;
    };
    const plus = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0', 'Digit1', 'KeyC'];
    for (const what of ['tab', 'tabCmd', 'clip', 'clip of a selection'])
      each((ev, dom, mac) => put(what, ev, dom, mac));
    for (const what of ['mod', 'zoom'])
      for (const mac of [true, false])
        for (let m = 0; m < 16; m++)
          for (const code of plus) {
            const ev = { key: '', code, ctrl: !!(m & 1), meta: !!(m & 2), alt: !!(m & 4), shift: !!(m & 8) };
            const dom = { key: '', code, ctrlKey: ev.ctrl, metaKey: ev.meta, altKey: ev.alt, shiftKey: ev.shift };
            put(what, ev, dom, mac);
          }
    return out;
  };
  it(`${LEGACY_SIDE}: the recorded keys are those of renderer/keys.js`, () => {
    const { Keys } = legacyPage();
    record.legacy(
      answers((what, _ev, dom, mac) =>
        what.startsWith('clip') ? Keys.clip(dom, mac, what !== 'clip') : Keys[what](dom, mac),
      ),
    );
  });
  it('S6: the recorded answer of mod, zoom, tab, clip and tabCmd on every set of modifiers, on both systems', () => {
    const now = { mod, zoom, tab, tabCmd } as Record<string, (ev: any, mac: boolean) => unknown>;
    record.sameAll(
      answers((what, ev, _dom, mac) =>
        what.startsWith('clip') ? clip(ev, mac, what !== 'clip') : now[what]!(ev, mac),
      ),
    );
    expect(['MacIntel', 'Win32', ''].map(isMac)).toEqual([true, false, false]);
  });
  it('S6: the keys of the table of the inventory (X4): the tabs, the clipboard, F2 and Ctrl+Shift+W', () => {
    const k = (key: string, code: string, on: string) => ({
      key,
      code,
      ctrl: on.includes('c'),
      meta: on.includes('m'),
      alt: on.includes('a'),
      shift: on.includes('s'),
    });
    // [event, mac, answers of tab, clip without a selection, clip with a selection, tabCmd]
    const table: Array<[string, any, boolean, string, string, string, string]> = [
      ['Ctrl+Tab', k('Tab', 'Tab', 'c'), false, 'recent', '', '', ''],
      ['Ctrl+Tab on a Mac', k('Tab', 'Tab', 'c'), true, 'recent', '', '', ''],
      ['Ctrl+Shift+Tab', k('Tab', 'Tab', 'cs'), false, 'recent', '', '', ''],
      ['Ctrl+PageUp', k('PageUp', 'PageUp', 'c'), false, 'prev', '', '', ''],
      ['Ctrl+Shift+PageUp is no tab key', k('PageUp', 'PageUp', 'cs'), false, '', '', '', ''],
      ['Ctrl+PageDown', k('PageDown', 'PageDown', 'c'), false, 'next', '', '', ''],
      ['Cmd+Shift+[ on a Mac, a Russian layout', k('х', 'BracketLeft', 'ms'), true, 'prev', '', '', ''],
      ['Cmd+Shift+] on a Mac, a Russian layout', k('ъ', 'BracketRight', 'ms'), true, 'next', '', '', ''],
      ['Cmd+Shift+[ on Windows is nothing', k('[', 'BracketLeft', 'ms'), false, '', '', '', ''],
      ['Ctrl+C', k('c', 'KeyC', 'c'), false, '', '', 'copy', ''],
      ['Ctrl+Shift+C', k('C', 'KeyC', 'cs'), false, '', 'copy', 'copy', ''],
      ['Ctrl+C on a Mac goes to the program', k('c', 'KeyC', 'c'), true, '', '', '', ''],
      ['Cmd+C on a Mac', k('c', 'KeyC', 'm'), true, '', 'copy', 'copy', ''],
      ['Ctrl+V, a Russian layout', k('м', 'KeyV', 'c'), false, '', 'paste', 'paste', ''],
      ['Cmd+V on a Mac', k('v', 'KeyV', 'm'), true, '', 'paste', 'paste', ''],
      ['Ctrl+V on a Mac goes to the program', k('v', 'KeyV', 'c'), true, '', '', '', ''],
      ['Shift+Insert', k('Insert', 'Insert', 's'), false, '', 'paste', 'paste', ''],
      ['Alt+Ctrl+V is nothing', k('v', 'KeyV', 'ca'), false, '', '', '', ''],
      ['F2', k('F2', 'F2', ''), false, '', '', '', 'rename'],
      ['Shift+F2 is nothing', k('F2', 'F2', 's'), false, '', '', '', ''],
      ['Ctrl+Shift+W, a Russian layout', k('Ц', 'KeyW', 'cs'), false, '', '', '', 'close'],
      ['Cmd+Shift+W on a Mac', k('w', 'KeyW', 'ms'), true, '', '', '', 'close'],
      ['Ctrl+W goes to the program', k('w', 'KeyW', 'c'), false, '', '', '', ''],
    ];
    for (const [name, ev, mac, tabs, clipNo, clipYes, cmd] of table) {
      expect([tab(ev, mac), clip(ev, mac, false), clip(ev, mac, true), tabCmd(ev, mac)], name).toEqual([
        tabs,
        clipNo,
        clipYes,
        cmd,
      ]);
    }
  });
});

const SETTINGS = { uiZoom: 100, plugins: { git: true }, agents: { a: 1 }, sound: true } as unknown as S.SettingsValue;
describe('renderer/next: the settings', () => {
  const run = async (start: S.SettingsValue | null, patch: Record<string, unknown>) => {
    const fake = makeFake({ 'settings:set': () => SETTINGS });
    const registry = AtomRegistry.make();
    registry.set(S.settingsAtom, start);
    const layer = ClientsLayer.pipe(
      Layer.provideMerge(Layer.mergeAll(fake.layer, Layer.succeed(AtomRegistry.AtomRegistry, registry))),
    );
    await Effect.runPromise(S.changeSettings(patch).pipe(Effect.provide(layer)));
    return { calls: fake.calls, now: registry.get(S.settingsAtom) };
  };
  it('S13: a change is shown at once and sent once; plugins and agents are merged', async () => {
    const patch = { sound: false, plugins: { tasks: false } };
    const { calls, now } = await run(SETTINGS, patch);
    expect(now).toMatchObject({ sound: false, plugins: { git: true, tasks: false }, agents: { a: 1 } });
    expect(calls).toEqual([{ ch: 'settings:set', args: [patch] }]);
  });
  it('S13: nothing is sent before the settings are read', async () => {
    expect(await run(null, { sound: false })).toEqual({ calls: [], now: null });
  });
  it('S14: the zoom of the window goes over its steps and stops at the ends', () => {
    const at = (uiZoom: number, dir: 1 | -1 | 0) => S.zoomPatch({ ...SETTINGS, uiZoom }, dir).uiZoom;
    expect(S.ZOOMS.map((z) => at(z, 1))).toEqual([100, 110, 125, 125]);
    expect(S.ZOOMS.map((z) => at(z, -1))).toEqual([90, 90, 100, 110]);
    expect([at(125, 0), at(100, 0), at(97, 1)]).toEqual([100, 100, 100]);
  });
});

describe('renderer/next: the events with a payload', () => {
  it('settings:changed has one listener, keeps its payload for a later reader, and publishes its key', async () => {
    const fake = makeFake();
    const seen = await Effect.gen(function* () {
      const hub = yield* EventHub;
      const reactivity = yield* Reactivity.Reactivity;
      let keys = 0;
      reactivity.registerUnsafe(['settings'], () => (keys += 1));
      const stream = yield* hub.events('settings:changed');
      expect(fake.listeners('settings:changed')).toBe(1);
      expect(fake.listeners('tabIcons:changed')).toBe(1);
      // Fired before anything reads the stream.
      fake.fire('settings:changed', SETTINGS);
      const got = yield* stream.pipe(Stream.take(1), Stream.runCollect);
      return { got: [...got], keys };
    }).pipe(
      Effect.scoped,
      Effect.provide(EventHub.layer.pipe(Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer)))),
      Effect.runPromise,
    );
    expect(seen).toEqual({ got: [SETTINGS], keys: 1 });
    expect(fake.listeners('settings:changed')).toBe(0);
  });
});

describe('renderer/next: the old keys', () => {
  /** A storage whose keys change their order with every insert, as Chromium's (D-001). */
  const storage = (start: Record<string, string>) => {
    const m = new Map(Object.entries(start));
    const keys = () => {
      const all = [...m.keys()].sort();
      return m.size % 2 ? all : all.reverse();
    };
    const s = {
      get length() {
        return m.size;
      },
      key: (i: number) => keys()[i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    return { s: s as unknown as Storage, all: () => Object.fromEntries(m) };
  };
  it('S2: are copied once, a newer one is not overwritten, the old ones stay', () => {
    const old = { 'terminalus.a': '1', 'terminalus.b': '2', 'terminalus.c': '3', other: 'x' };
    const { s, all } = storage({ ...old, 'kermach.b': 'new' });
    moveOldKeys(s);
    expect(all()).toEqual({ ...old, 'kermach.a': '1', 'kermach.b': 'new', 'kermach.c': '3', 'kermach.moved': '1' });
    const again = storage({ 'terminalus.a': '1', 'kermach.moved': '1' });
    moveOldKeys(again.s);
    expect(again.all()).toEqual({ 'terminalus.a': '1', 'kermach.moved': '1' });
  });
});

describe('renderer/next: a width of the window', () => {
  it('changes on the event of matchMedia and, in a hidden window, on resize (t2171)', () => {
    const mq = Object.assign(new EventTarget(), { matches: false });
    const page = Object.assign(new EventTarget(), { matchMedia: () => mq }) as unknown as Window;
    const registry = AtomRegistry.make();
    const seen: boolean[] = [];
    const off = registry.subscribe(
      mediaAtom('(min-width: 900px)', () => page),
      (v) => void seen.push(v),
      { immediate: true },
    );
    mq.matches = true;
    page.dispatchEvent(new Event('resize'));
    mq.dispatchEvent(new Event('change'));
    mq.matches = false;
    mq.dispatchEvent(new Event('change'));
    expect(seen).toEqual([false, true, false]);
    off();
  });
});
