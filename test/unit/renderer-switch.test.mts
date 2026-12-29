// The switch (renderer/next/src/shared/switch.ts) on Effect's TestHost: what it says to the page, and its markup. The host does
// not run the work of an element: the keys, the presses and the focus run in a hidden window, in "Settings"
// (test/smoke/settings-next.cjs).
import { describe, expect, it } from 'vite-plus/test';
import { Effect, type Scope } from 'effect';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { SwitchCases } from '../../renderer/next/src/shared/switch.cases.ts';
import { Switch } from '../../renderer/next/src/shared/switch.ts';

const box = Locator.attr('role', 'switch');
const page = <A,>(use: Effect.Effect<A, unknown, TestHost.TestHost | Scope.Scope>): Promise<A> =>
  Effect.runPromise(Effect.scoped(use).pipe(Effect.orDie, Effect.provide(TestHost.layer())));
const make = (on: boolean) =>
  HtmlPlay.make(Switch, { on, kind: 'k-switch', attrs: { 'data-testid': 'box', 'data-id': 'one', title: 'One' } });

describe('renderer/next: the switch', () => {
  it('a press says the other value, once, and what is shown is the value of the page', async () => {
    for (const on of [false, true])
      await page(
        Effect.gen(function* () {
          const play = yield* make(on);
          yield* play.click(box);
          expect(play.root.emitted.map(({ _tag, ...said }) => said)).toEqual([{ on: !on }]);
          // The page has not taken it.
          yield* play.expect(box).toBeChecked(on);
        }),
      );
  });
  it('a page that takes the value gets it shown', async () => {
    await page(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(SwitchCases.off);
        for (const on of [false, true, false]) {
          yield* play.expect(box).toBeChecked(on);
          yield* play.click(box);
        }
      }),
    );
  });
  it('its attributes are on the button; the check box of the style sheets is a picture', async () => {
    for (const on of [false, true])
      await page(
        Effect.gen(function* () {
          const play = yield* make(on);
          const attrs = play.root.get(box).attrs ?? {};
          expect(['data-testid', 'data-id', 'title', 'aria-checked', 'type'].map((a) => attrs[a])).toEqual([
            'box',
            'one',
            'One',
            String(on),
            'button',
          ]);
          const picture = Locator.attr('type', 'checkbox');
          yield* play.expect(picture).toHaveCount(1);
          yield* play.expect(picture).toBeChecked(on);
          const drawn = play.root.get(picture).attrs ?? {};
          expect([drawn['class'], drawn['inert']]).toEqual(['k-switch', '']);
        }),
      );
  });
  it('each case of the workbench mounts', async () => {
    for (const one of Object.values(SwitchCases))
      await page(Effect.flatMap(HtmlPlay.fromCase(one), (p) => p.expect(box).toExist()));
  });
});
