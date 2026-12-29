// The list to choose from (renderer/next/src/shared/select.ts) on Effect's TestHost: what it says to the page, and its markup.
// The host does not run the work of an element: the keys, the focus, the place and the presses run in a hidden window, in
// "Settings" (test/smoke/settings-next.cjs).
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Layer, type Scope } from 'effect';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { SelectCases } from '../../renderer/next/src/shared/select.cases.ts';
import { Select } from '../../renderer/next/src/shared/select.ts';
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
    { value: '', label: 'Same' },
    { value: 'a', label: 'Alpha' },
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
const list = (value: string) => HtmlPlay.make(Select, { ...PROPS, value });
type Play = Effect.Success<ReturnType<typeof list>>;
/** What the list with this value says after `how`, and what `see` finds then. */
const after = <A,>(value: string, how: (play: Play) => Effect.Effect<unknown, unknown>, see: (play: Play) => A) =>
  page(
    Effect.gen(function* () {
      const play = yield* list(value);
      yield* how(play);
      return [play.root.emitted.map(({ _tag, ...said }) => said), see(play)] as const;
    }),
  );
const words = (play: Play) => Locator.textOf(play.root.get(button));
const isOpen = (play: Play) => play.root.get(button).attrs?.['aria-expanded'];
const chose = (value: string) => (play: Play) => Effect.andThen(play.click(button), play.click(option(value)));

describe('renderer/next: the list to choose from', () => {
  it('an option says its value, once, and the list closes; the chosen one again says nothing', async () => {
    expect(await after('a', chose('b'), isOpen)).toEqual([[{ value: 'b' }], 'false']);
    expect(await after('a', chose('a'), isOpen)).toEqual([[], 'false']);
  });
  it('the empty value is an option like the others; what is shown is the value of the page', async () => {
    const marked = (play: Play) => [words(play), play.root.get(option('')).attrs?.['aria-selected']];
    expect(await after('', (play) => play.click(button), marked)).toEqual([[], ['Same', 'true']]);
    expect(await after('a', chose(''), words)).toEqual([[{ value: '' }], 'Alpha']);
  });
  it('a value that is not there: nothing on the button, no option is marked, each can be chosen', async () => {
    const seen = await after(
      'gone',
      (play) => play.click(button),
      (play) => [words(play), ...PROPS.items.map(({ value }) => play.root.get(option(value)).attrs?.['aria-selected'])],
    );
    expect(seen).toEqual([[], ['', 'false', 'false', 'false']]);
    expect((await after('gone', chose(''), words))[0]).toEqual([{ value: '' }]);
  });
  it('the class and the testid of the button, the classes of the menu, the roles and the name for a screen reader', async () => {
    const attrs = (play: Play, at: Locator.Locator) =>
      ['class', 'role', 'aria-label'].map((name) => play.root.get(at).attrs?.[name]);
    const [, seen] = await after(
      'a',
      (play) => play.click(button),
      (play) => [attrs(play, button), attrs(play, popup)],
    );
    expect(seen).toEqual([
      ['tms', 'combobox', 'A list'],
      ['dlg-menu pop', 'listbox', 'A list'],
    ]);
  });
  it('nothing of a closed list is on the page: a page takes a `.dlg-menu-back` for an open menu', async () => {
    const absent = (play: Play) =>
      Effect.andThen(play.expect(popup).toBeAbsent(), play.expect(Locator.className('dlg-menu-back')).toBeAbsent());
    await after('a', absent, words);
    await after('a', (play) => Effect.andThen(chose('b')(play), absent(play)), words);
  });
  it('each case of the workbench mounts', async () => {
    for (const one of Object.values(SelectCases))
      await page(Effect.flatMap(HtmlPlay.fromCase(one), (p) => p.expect(Locator.attr('role', 'combobox')).toExist()));
  });
});
