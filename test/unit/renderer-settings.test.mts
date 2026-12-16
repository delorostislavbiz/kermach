// The window "Settings" of the new pages (docs/renderer-inventory.md S15–S18; renderer/next/src/shared/settings/) on
// Effect's TestHost, over the fake bridge. The whole runs beside the legacy window, with real presses, in a hidden
// window (test/smoke/settings-next.cjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Scope } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { settingsAtom } from '../../renderer/next/src/shared/settings.ts';
import { SettingsWindow } from '../../renderer/next/src/shared/settings/dialog.ts';
import { PLUGINS, SETTINGS } from '../../renderer/next/src/shared/settings/fixtures.ts';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';

type Play = HtmlPlay.HtmlPlay<any, any, any, any>;
type Services = Layer.Success<ReturnType<typeof pageLayer>> | TestHost.TestHost | Scope.Scope;
const settled = Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
const at = (id: string, name: string, value: string) => Locator.and(Locator.testId(id), Locator.attr(name, value));

/** Opens "Settings" over the fake bridge, with the settings read, and waits until it is drawn. */
const settings = async (
  use: (play: Play, fake: Fake) => Effect.Effect<void, unknown, Services>,
  more: Record<string, unknown> = {},
  handlers: Record<string, FakeHandler> = {},
) => {
  const start = { ...SETTINGS, ...more };
  const fake = makeFake({
    'settings:first': () => ({ schemes: [{ id: 'night', name: 'Night' }] }),
    'settings:set': (patch: object) => ({ ...start, ...patch }),
    'plugins:list': () => PLUGINS,
    'term:sleepState': () => ({ refused: false }),
    ...handlers,
  });
  const layer = pageLayer(fake.layer).pipe(Layer.provideMerge(TestHost.layer()));
  const emitted = await Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry;
    registry.set(settingsAtom, start as never);
    const play = yield* HtmlPlay.make(SettingsWindow, {});
    yield* settled;
    yield* use(play as never, fake);
    return play.root.emitted;
  }).pipe(Effect.scoped, Effect.orDie, Effect.provide(layer), Effect.runPromise);
  return { emitted, sent: (ch: string) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args) };
};

beforeEach(() => {
  const query = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => query }));
});
afterEach(() => void vi.unstubAllGlobals());

describe('renderer/next: "Settings", the frame (S15)', () => {
  it('a change goes at once in one settings:set; there is no button "Apply"', async () => {
    const { emitted, sent } = await settings((p) =>
      Effect.gen(function* () {
        yield* p.click(at(TESTID.settingsZoom, 'data-id', '110'));
        yield* settled;
        yield* p.expect(at(TESTID.settingsZoom, 'data-id', '110')).toHaveAttribute('class', 'on');
        const buttons = Locator.inside(Locator.className('btns'), Locator.tag('button'));
        yield* p.expect(buttons).toHaveCount(2);
        yield* p.expect(Locator.testId(TESTID.settingsReset)).toHaveText('Reset');
        yield* p.expect(Locator.testId(TESTID.dialogCancel)).toHaveText('Close');
      }),
    );
    expect(sent('settings:set')).toEqual([[{ uiZoom: 110 }]]);
    expect(emitted).toEqual([]);
  });
});
