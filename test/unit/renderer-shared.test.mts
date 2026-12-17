// The shared layer of the new pages beside the look and the icons: the language (S3), the keys (S6), the settings and the
// window's zoom (S13, S14), the copy of the old keys (S2), a width of the window (t2171), the events with a payload.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Layer, Stream } from 'effect';
import { AtomRegistry, Reactivity } from 'effect/reactivity';
import { ClientsLayer } from '../../renderer/next/src/adapter/clients.ts';
import { EventHub } from '../../renderer/next/src/adapter/events.ts';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { formOf, msg, translator } from '../../renderer/next/src/shared/i18n.ts';
import { isMac, mod, zoom } from '../../renderer/next/src/shared/keys.ts';
import { mediaAtom } from '../../renderer/next/src/shared/media.ts';
import { moveOldKeys } from '../../renderer/next/src/shared/moved.ts';
import * as S from '../../renderer/next/src/shared/settings.ts';
import { langOf, legacyPage } from './legacy-page.mts';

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
