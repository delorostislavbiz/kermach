// What a new page does around its screen (renderer/next/src/shared/shell.ts): the calls it sends at its start and after
// each event, what it applies, and that a component of the page draws again (docs/renderer-design.md §2.3, §7.3). The
// page is a root element and an EventTarget, the bridge is the fake one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Schema } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Command, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { Lang, translator } from '../../renderer/next/src/shared/i18n.ts';
import { OwnIcons, gridOf } from '../../renderer/next/src/shared/icons.ts';
import { Look, uiOf } from '../../renderer/next/src/shared/look.ts';
import { Settings, SettingsChange } from '../../renderer/next/src/shared/settings.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { LOOKS, fakeRoot, langOf } from './legacy-page.mts';

const Msg = UiSchema.TaggedEnum({ Louder: {}, Done: {} });
/** A component of a page: it shows every value of the shared layer and changes a setting. */
const Screen = Html.component({
  name: 'Screen',
  model: Schema.Null,
  message: Msg,
  reads: { lang: Lang, look: Look, own: OwnIcons, settings: Settings },
}).make({
  init: () => null,
  update: ($, message) =>
    Msg.match(message, {
      Louder: () =>
        $.run(
          SettingsChange.make({ patch: { sound: true } }).pipe(
            Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }),
          ),
        ),
      Done: () => $.model,
    }),
  view: (h) => {
    const { lang, look, own, settings } = h.reads;
    const { t } = translator(lang);
    const title = t('projects.kermachProekty', 'Kermach — Projects');
    return h.p(JSON.stringify([title, uiOf(look), gridOf(own).at(-1), settings ? settings.sound : null]));
  },
});

const SETTINGS = { uiZoom: 100, plugins: {}, agents: {}, sound: false };
const ICON = { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4"/>' };
const TITLE = (lang: string) => langOf(lang).dict['projects.kermachProekty'] as string;
const sleep = (ms: number) => Effect.promise(() => new Promise((r) => setTimeout(r, ms)));

describe('renderer/next: the shell of a page', () => {
  let root: ReturnType<typeof fakeRoot>;
  let doc: EventTarget & { title: string; hidden: boolean };
  let win: EventTarget & { I18n?: { lang: () => string } };
  beforeEach(() => {
    root = fakeRoot();
    // As in projects.html: without a dictionary nothing is written over it.
    root.el.lang = 'en';
    doc = Object.assign(new EventTarget(), { documentElement: root.el, title: 'file', hidden: true });
    win = new EventTarget() as typeof win;
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);
  });
  afterEach(() => void vi.unstubAllGlobals());

  /** Opens the projects page on the fake bridge with the screen above. */
  const open = <A,>(
    handlers: Record<string, FakeHandler>,
    use: (page: { fake: Fake; shown: () => unknown; send: () => void; wait: Effect.Effect<void> }) => Effect.Effect<A>,
  ) => {
    const fake = makeFake({ 'settings:get': () => SETTINGS, 'settings:set': () => SETTINGS, ...handlers });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer());
    const program = Effect.gen(function* () {
      yield* startShell('Projects');
      const page = yield* TestHost.mount(Screen, {});
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = Effect.gen(function* () {
        yield* sleep(30);
        yield* TestHost.settle;
      }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait;
      return yield* use({
        fake,
        shown: () => JSON.parse(page.text()) as unknown,
        send: () => page.send(Msg.Louder()),
        wait,
      });
    });
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const asked = (fake: Fake) => fake.calls.map((c) => c.ch);

  it('the start: one first read, one read of the settings; everything is applied', async () => {
    const look = LOOKS[1]?.[1];
    await open({ 'settings:first': () => ({ look, dict: langOf('uk'), tabIcons: [ICON] }) }, ({ fake, shown }) =>
      Effect.sync(() => {
        expect(asked(fake)).toEqual(['settings:first', 'settings:get']);
        expect(shown()).toEqual([TITLE('uk'), look.ui, ICON.id, false]);
        expect([root.el.lang, doc.title, root.el.dataset['ui']]).toEqual(['uk', TITLE('uk'), look.ui]);
        expect(win.I18n?.lang()).toBe('uk');
      }),
    );
  });

  it('a change of the settings: one call of the two parts, and the component draws again', async () => {
    let now: Record<string, unknown> = { look: null, dict: langOf('uk'), tabIcons: [] };
    await open({ 'settings:first': () => now }, ({ fake, shown, wait }) =>
      Effect.gen(function* () {
        const look = LOOKS[2]?.[1];
        now = { look, dict: langOf('de') };
        fake.fire('settings:changed', { ...SETTINGS, sound: true });
        yield* wait;
        expect(asked(fake)).toEqual(['settings:first', 'settings:get', 'settings:first']);
        expect(fake.calls[2]?.args).toEqual([{ parts: ['look', 'dict'] }]);
        expect((shown() as unknown[]).filter((_, i) => i !== 2)).toEqual([TITLE('de'), look.ui, true]);
        expect([root.el.lang, doc.title]).toEqual(['de', TITLE('de')]);

        let events = 0;
        win.addEventListener('kermach-icons', () => void events++);
        fake.fire('tabIcons:changed', [ICON]);
        yield* wait;
        expect((shown() as unknown[])[2]).toBe(ICON.id);
        expect(events).toBe(1);
        expect(asked(fake)).toHaveLength(3);
      }),
    );
  });

  it('two changes in a row: the calls go one after another, the last answer stays', async () => {
    const langs = ['uk', 'de', 'en'];
    await open(
      {
        // The second answer is slow: it must not come over the third.
        'settings:first': async () => {
          const lang = langs.shift() as string;
          if (lang === 'de') await new Promise((r) => setTimeout(r, 20));
          return { look: null, dict: langOf(lang) };
        },
      },
      ({ fake, wait }) =>
        Effect.gen(function* () {
          fake.fire('settings:changed', SETTINGS);
          fake.fire('settings:changed', SETTINGS);
          yield* wait;
          yield* wait;
          expect(asked(fake).filter((c) => c === 'settings:first')).toHaveLength(3);
          expect(root.el.lang).toBe('en');
        }),
    );
  });

  it('a failed first read gives the defaults; a failed repeat leaves the page as it is', async () => {
    let fail = true;
    const look = LOOKS.find(([, l]) => l?.kind === 'light')?.[1];
    const first = () => (fail ? { error: 'refused' } : { look, dict: langOf('uk') });
    await open({ 'settings:first': first }, ({ fake, shown, wait }) =>
      Effect.gen(function* () {
        expect((shown() as unknown[]).slice(0, 2)).toEqual(['Kermach — Projects', 'termius']);
        expect([root.el.lang, root.el.dataset['mode']]).toEqual(['en', 'dark']);
        // divergence: D-038 — the legacy page would drop both the look and the language.
        for (const f of [false, true]) {
          fail = f;
          fake.fire('settings:changed', SETTINGS);
          yield* wait;
          expect([root.el.lang, root.el.dataset['theme'], root.el.dataset['mode']]).toEqual(['uk', look.id, 'light']);
          expect((shown() as unknown[]).slice(0, 2)).toEqual([TITLE('uk'), look.ui]);
        }
      }),
    );
  });

  // divergence: D-038 — i18n.js takes the attribute off in both cases.
  it('<html lang> is always there: en without a dictionary, ru under Russian', async () => {
    let dict: unknown = langOf('ru');
    await open({ 'settings:first': () => ({ look: null, dict }) }, ({ fake, wait }) =>
      Effect.gen(function* () {
        expect(root.el.lang).toBe('ru');
        dict = null;
        fake.fire('settings:changed', SETTINGS);
        yield* wait;
        expect(root.el.lang).toBe('en');
      }),
    );
  });

  it('SettingsChange shows the new value at once and sends the patch once', async () => {
    await open({ 'settings:first': () => ({ look: null, dict: null }) }, ({ fake, shown, send, wait }) =>
      Effect.gen(function* () {
        send();
        yield* wait;
        expect((shown() as unknown[])[3]).toBe(true);
        expect(fake.calls.filter((c) => c.ch === 'settings:set').map((c) => c.args)).toEqual([[{ sound: true }]]);
      }),
    );
  });

  it('the registry of a page is its own', async () => {
    const registries = new Set<unknown>();
    for (let i = 0; i < 2; i++)
      await Effect.runPromise(
        AtomRegistry.AtomRegistry.pipe(
          Effect.map((r) => registries.add(r)),
          Effect.provide(pageLayer(makeFake().layer)),
        ),
      );
    expect(registries.size).toBe(2);
  });
});
