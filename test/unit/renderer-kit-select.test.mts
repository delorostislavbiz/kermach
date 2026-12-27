// The list to choose from on the kit of Effect (renderer/next/src/shared/kit/select.ts) on Effect's TestHost: what it says
// to the page, and its markup. The host does not run the work of an element: the keys, the focus, the place and the presses
// run in a hidden window (test/smoke/kit-select.cjs), beside the <select> of today.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Layer, type Scope } from 'effect';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { KitSelectCases } from '../../renderer/next/src/shared/kit/select.cases.ts';
import { KitSelect } from '../../renderer/next/src/shared/kit/select.ts';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';

const button = Locator.testId('list');
const option = (value: string) => Locator.and(Locator.testId(TESTID.menuItem), Locator.attr('data-id', value));
const popup = Locator.className('dlg-menu');
const PROPS = {
  value: 'a',
  kind: 'tms',
  testid: 'list',
  label: 'A list',
  items: [
    // As "Same as a regular tab" of the credits.
    { value: '', label: 'Same' },
    {
      head: 'Group',
      items: [
        { value: 'a', label: 'Alpha' },
        { value: 'off', label: 'Not now', disabled: true },
      ],
    },
    { value: 'b', label: 'Beta' },
  ],
};

type Services = Layer.Success<ReturnType<typeof pageLayer>> | TestHost.TestHost | Scope.Scope;
/** Runs `use` with the services of a page, over the fake bridge. */
const page = <A,>(use: Effect.Effect<A, unknown, Services>): Promise<A> =>
  Effect.runPromise(
    Effect.scoped(use).pipe(
      Effect.orDie,
      Effect.provide(pageLayer(makeFake({}).layer).pipe(Layer.provideMerge(TestHost.layer()))),
    ),
  );
const list = (props: Partial<typeof PROPS> & { readonly disabled?: boolean } = {}) =>
  HtmlPlay.make(KitSelect, { ...PROPS, ...props });
type Play = Effect.Success<ReturnType<typeof list>>;
/** What the list says after `how`, and what `see` finds then. */
const after = <A,>(
  props: Parameters<typeof list>[0],
  how: (play: Play) => Effect.Effect<unknown, unknown>,
  see: (play: Play) => A,
) =>
  page(
    Effect.gen(function* () {
      const play = yield* list(props);
      yield* how(play);
      return [play.root.emitted.map(({ _tag, ...said }) => said), see(play)] as const;
    }),
  );
const words = (play: Play) => Locator.textOf(play.root.get(button));
const isOpen = (play: Play) => play.root.get(button).attrs?.['aria-expanded'];
const chose = (value: string) => (play: Play) => Effect.andThen(play.click(button), play.click(option(value)));

describe('renderer/next: the list to choose from on the kit', () => {
  it('an option says its value, once, and the list closes', async () => {
    expect(await after({}, chose('b'), isOpen)).toEqual([[{ value: 'b' }], 'false']);
  });
  it('the chosen option again says nothing, and the list closes', async () => {
    expect(await after({}, chose('a'), isOpen)).toEqual([[], 'false']);
  });
  it('a disabled option says nothing, and the list stays', async () => {
    expect(await after({}, chose('off'), isOpen)).toEqual([[], 'true']);
  });
  it('a disabled list is a disabled button', async () => {
    const seen = await after(
      { disabled: true },
      () => Effect.void,
      (play) => [play.root.get(button).attrs?.['disabled'] !== undefined, isOpen(play)],
    );
    expect(seen).toEqual([[], [true, 'false']]);
  });
  it('the empty value is an option like the others', async () => {
    const seen = await after(
      { value: '' },
      (play) => play.click(button),
      (play) => [
        words(play),
        play.root.get(button).attrs?.['data-placeholder'],
        play.root.get(option('')).attrs?.['aria-selected'],
      ],
    );
    expect(seen).toEqual([[], ['Same', undefined, 'true']]);
    expect(await after({}, chose(''), words)).toEqual([[{ value: '' }], 'Alpha']);
  });
  it('a value that is not there: nothing on the button, no option is marked, each can be chosen', async () => {
    const seen = await after(
      { value: 'gone' },
      (play) => play.click(button),
      (play) => [
        words(play),
        ...['', 'a', 'off', 'b'].map((value) => play.root.get(option(value)).attrs?.['aria-selected']),
      ],
    );
    expect(seen).toEqual([[], ['', 'false', 'false', 'false', 'false']]);
    expect((await after({ value: 'gone' }, chose(''), words))[0]).toEqual([{ value: '' }]);
  });
  it('options with one value are options of their own', async () => {
    const items = [
      { value: 'same', label: 'One' },
      { value: 'same', label: 'Two' },
      { value: 'b', label: 'Beta' },
    ];
    const seen = await after(
      { value: 'b', items },
      (play) => play.click(button),
      (play) =>
        Locator.elements(play.root.get(popup))
          .filter((e) => e.attrs?.['role'] === 'option')
          .map((e) => [Locator.textOf(e), e.attrs?.['data-id'], e.attrs?.['aria-selected']]),
    );
    expect(seen[1]).toEqual([
      ['One', 'same', 'false'],
      ['Two', 'same', 'false'],
      ['Beta', 'b', 'true'],
    ]);
    const said = await after(
      { value: 'b', items },
      (play) => Effect.andThen(play.click(button), play.click(Locator.text('Two'))),
      () => 0,
    );
    expect(said[0]).toEqual([{ value: 'same' }]);
  });
  it('the class and the testid of the list of today, the classes of the menu, a name for a screen reader', async () => {
    const [, seen] = await after(
      {},
      (play) => play.click(button),
      (play) => {
        const drawn = Locator.elements(play.root.get(popup));
        return {
          button: ['class', 'role', 'aria-label'].map((a) => play.root.get(button).attrs?.[a]),
          list: ['class', 'role', 'aria-label'].map((a) => play.root.get(popup).attrs?.[a]),
          head: drawn.filter((e) => e.attrs?.['class'] === 'ghead').map((e) => Locator.textOf(e)),
          off: play.root.get(option('off')).attrs?.['class'],
        };
      },
    );
    expect(seen).toEqual({
      button: ['tms', 'combobox', 'A list'],
      list: ['dlg-menu pop', 'listbox', 'A list'],
      head: ['Group'],
      off: 'item off',
    });
  });
  it('nothing of a closed list is on the page: a page takes a `.dlg-menu-back` for an open menu', async () => {
    const absent = (play: Play) =>
      Effect.andThen(play.expect(popup).toBeAbsent(), play.expect(Locator.className('dlg-menu-back')).toBeAbsent());
    await after({}, absent, () => 0);
    await after(
      {},
      (play) => Effect.andThen(chose('b')(play), absent(play)),
      () => 0,
    );
  });
  it('each case of the workbench mounts', async () => {
    for (const one of Object.values(KitSelectCases))
      await page(Effect.flatMap(HtmlPlay.fromCase(one), (p) => p.expect(Locator.attr('role', 'combobox')).toExist()));
  });
});
