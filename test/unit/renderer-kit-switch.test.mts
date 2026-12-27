// The switch on the kit of Effect (renderer/next/src/shared/kit/switch.ts) on Effect's TestHost: what it says to the page, and
// its markup. The host does not run the work of an element: the keys, the presses and the focus run in a hidden window
// (test/smoke/kit-switch.cjs), beside the check box of today.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, type Scope } from 'effect';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { KitSwitchCases } from '../../renderer/next/src/shared/kit/switch.cases.ts';
import { KitSwitch } from '../../renderer/next/src/shared/kit/switch.ts';

const box = Locator.attr('role', 'switch');
const page = <A,>(use: Effect.Effect<A, unknown, TestHost.TestHost | Scope.Scope>): Promise<A> =>
  Effect.runPromise(Effect.scoped(use).pipe(Effect.orDie, Effect.provide(TestHost.layer())));
const PROPS = { checked: false, kind: 'k-switch', attrs: { 'data-testid': 'box', 'data-id': 'one', title: 'One' } };
const make = (props: { readonly checked?: boolean; readonly disabled?: boolean } = {}) =>
  HtmlPlay.make(KitSwitch, { ...PROPS, ...props });
type Play = Effect.Success<ReturnType<typeof make>>;
const said = (play: Play) => play.root.emitted.map(({ _tag, ...what }) => what);

describe('renderer/next: the switch on the kit', () => {
  it('a press says the other value, once, and what is shown is the value of the page', async () => {
    for (const checked of [false, true])
      await page(
        Effect.gen(function* () {
          const play = yield* make({ checked });
          yield* play.click(box);
          expect(said(play)).toEqual([{ checked: !checked }]);
          // The page has not taken it.
          yield* play.expect(box).toBeChecked(checked);
        }),
      );
  });
  it('a page that takes the value gets it shown, and the next press says the first one again', async () => {
    await page(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(KitSwitchCases.off);
        yield* play.expect(box).toBeChecked(false);
        yield* play.click(box);
        yield* play.expect(box).toBeChecked();
        yield* play.click(box);
        yield* play.expect(box).toBeChecked(false);
      }),
    );
  });
  it('a disabled switch is a disabled button that shows its value', async () => {
    await page(
      Effect.gen(function* () {
        const play = yield* make({ checked: true, disabled: true });
        yield* play.expect(box).toBeChecked();
        expect(play.root.get(box).attrs?.['disabled']).toBeDefined();
        expect(said(play)).toEqual([]);
      }),
    );
  });
  it('the attributes of the check box are on it; the check box of the style sheets is a picture', async () => {
    await page(
      Effect.gen(function* () {
        for (const checked of [false, true]) {
          const play = yield* make({ checked, disabled: checked });
          const attrs = play.root.get(box).attrs ?? {};
          expect(['data-testid', 'data-id', 'title', 'aria-checked', 'type'].map((a) => attrs[a])).toEqual([
            'box',
            'one',
            'One',
            String(checked),
            'button',
          ]);
          const picture = Locator.attr('type', 'checkbox');
          yield* play.expect(picture).toHaveCount(1);
          yield* play.expect(picture).toBeChecked(checked);
          const drawn = play.root.get(picture).attrs ?? {};
          expect([drawn['class'], drawn['inert'], drawn['disabled'] !== undefined]).toEqual(['k-switch', '', checked]);
        }
      }),
    );
  });
  it('each case of the workbench mounts', async () => {
    for (const one of Object.values(KitSwitchCases))
      await page(Effect.flatMap(HtmlPlay.fromCase(one), (p) => p.expect(box).toExist()));
  });
});
