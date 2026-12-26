// The menu on the kit of Effect (renderer/next/src/shared/kit/menu.ts) on Effect's TestHost, beside the menu of the program
// (shared/menu.ts): the same message and the same markup, so a page may take one for the other. The host does not run the
// work of an element: the keys, the focus, the place and the presses run in a hidden window (test/smoke/kit-menu.cjs).
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Layer, type Scope } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { acceptOwn, ownAtom } from '../../renderer/next/src/shared/icons.ts';
import { KitMenuCases } from '../../renderer/next/src/shared/kit/menu.cases.ts';
import { KitMenu } from '../../renderer/next/src/shared/kit/menu.ts';
import { Menu, type MenuEntry } from '../../renderer/next/src/shared/menu.ts';
import { Surface } from '../../renderer/next/src/shared/surface.ts';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';

const item = (id: string) => Locator.and(Locator.testId(TESTID.menuItem), Locator.attr('data-id', id));
/** An icon of the person's own. */
const OWN = 'my-0123abcd';
const ITEMS: readonly MenuEntry[] = [
  { id: 'open', label: 'Open', icon: 'folder', kbd: 'Enter' },
  { head: 'Group' },
  '-',
  { id: 'off', label: 'Not now', disabled: true, title: 'Not in this look' },
  { id: 'more', label: 'More', sub: true, icon: OWN },
  { id: 'remove', label: 'Remove', danger: true },
];
const PROPS = { x: 10, y: 20, items: ITEMS };
const kit = HtmlPlay.make(KitMenu, PROPS);
const old = HtmlPlay.make(Menu, PROPS);

type Services = Layer.Success<ReturnType<typeof pageLayer>> | TestHost.TestHost | Scope.Scope;
/** Runs `use` with the services of a page, over the fake bridge. */
const page = <A,>(use: Effect.Effect<A, unknown, Services>): Promise<A> =>
  Effect.runPromise(
    Effect.scoped(use).pipe(
      Effect.orDie,
      Effect.provide(pageLayer(makeFake({}).layer).pipe(Layer.provideMerge(TestHost.layer()))),
    ),
  );
/** What the menu answers to `how`. */
const answers = (how: (play: Effect.Success<typeof kit>) => Effect.Effect<void, unknown>) =>
  page(
    Effect.gen(function* () {
      const play = yield* kit;
      yield* how(play);
      return play.root.emitted.map(({ _tag, ...answer }) => answer);
    }),
  );

describe('renderer/next: the menu on the kit', () => {
  it('an item answers its id, once', async () => {
    expect(await answers((p) => p.click(item('open')))).toEqual([{ id: 'open' }]);
    expect(await answers((p) => p.click(item('more')))).toEqual([{ id: 'more' }]);
  });
  it('a disabled item answers nothing', async () => {
    expect(await answers((p) => p.click(item('off')))).toEqual([]);
  });
  it('items with one id, as a plugin gives them without any, are items of their own', async () => {
    const twins = HtmlPlay.make(KitMenu, {
      ...PROPS,
      items: [
        { id: '', label: 'One', disabled: true },
        { id: '', label: 'Two' },
      ],
    });
    const seen = await page(
      Effect.gen(function* () {
        const play = yield* twins;
        const drawn = Locator.elements(play.root.get(Locator.className('dlg-menu')))
          .filter((e) => e.attrs?.['data-testid'] === TESTID.menuItem)
          .map((e) => [Locator.textOf(e), e.attrs?.['data-id'], e.attrs?.['aria-disabled']]);
        yield* play.click(Locator.text('Two'));
        return { drawn, answers: play.root.emitted.map(({ _tag, ...answer }) => answer) };
      }),
    );
    expect(seen).toEqual({
      drawn: [
        ['One', '', 'true'],
        ['Two', '', undefined],
      ],
      answers: [{ id: '' }],
    });
  });
  it('Esc answers null with `esc`; another menu in its place and a press outside, null', async () => {
    expect(await answers((p) => p.mounted(Surface, 'esc'))).toEqual([{ id: null, esc: true }]);
    expect(await answers((p) => p.mounted(Surface, 'close'))).toEqual([{ id: null }]);
    const back = Locator.className('dlg-menu-back');
    expect(await answers((p) => p.fire(back, 'mousedown', { button: 0 }))).toEqual([{ id: null }]);
    expect(await answers((p) => p.fire(back, 'contextmenu', { button: 2 }))).toEqual([{ id: null }]);
  });
  it('the markup the themes, the pages and the plugins find it by is that of the menu of the program', async () => {
    const LOOKED_AT = [
      ...['class', 'title', 'data-testid', 'data-id', 'data-kbd', 'aria-disabled', 'width', 'stroke'],
      ...['data-own', 'viewBox'],
    ];
    const drawn = (which: 'kit' | 'old') =>
      page(
        Effect.gen(function* () {
          const registry = yield* AtomRegistry.AtomRegistry;
          registry.set(ownAtom, acceptOwn([{ id: OWN, name: 'One', vb: '0 0 10 10', body: '<path d="M1 1h8"/>' }]));
          const play = which === 'kit' ? yield* kit : yield* old;
          yield* play.expect(Locator.className('dlg-menu-back')).toExist();
          yield* play.expect(Locator.attr('data-own', OWN)).toExist();
          return Locator.elements(play.root.get(Locator.className('dlg-menu'))).map((e) =>
            [e.tag, ...LOOKED_AT.map((a) => `${a}=${e.attrs?.[a] ?? ''}`), Locator.textOf(e)].join(' '),
          );
        }),
      );
    expect(await drawn('kit')).toEqual(await drawn('old'));
  });
  it('each case of the workbench mounts', async () => {
    for (const one of Object.values(KitMenuCases))
      await page(Effect.flatMap(HtmlPlay.fromCase(one), (p) => p.expect(Locator.className('dlg-menu')).toExist()));
  });
});
