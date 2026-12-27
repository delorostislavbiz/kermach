// The dialogs on the kit of Effect (renderer/next/src/shared/kit/modal.ts, confirm.ts, rename.ts) on Effect's TestHost,
// beside those of the program (shared/modal.ts, confirm.ts, rename.ts): the same messages and the same markup, so a page may
// take one for the other. The host does not run the work of an element: the keys, the focus and the presses run in a hidden
// window (test/smoke/kit-dialog.cjs).
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Layer, Schema, type Scope } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { Confirm } from '../../renderer/next/src/shared/confirm.ts';
import { KitConfirm } from '../../renderer/next/src/shared/kit/confirm.ts';
import { KitConfirmCases, KitRenameCases } from '../../renderer/next/src/shared/kit/dialogs.cases.ts';
import { KitModal } from '../../renderer/next/src/shared/kit/modal.ts';
import { KitRename } from '../../renderer/next/src/shared/kit/rename.ts';
import { Modal } from '../../renderer/next/src/shared/modal.ts';
import { Rename } from '../../renderer/next/src/shared/rename.ts';
import { Surface } from '../../renderer/next/src/shared/surface.ts';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';

const ok = Locator.testId(TESTID.dialogOk);
const cancel = Locator.testId(TESTID.dialogCancel);
const field = Locator.testId(TESTID.dialogField);
const cross = Locator.className('x');
const box = Locator.className('dlg');

type Services = Layer.Success<ReturnType<typeof pageLayer>> | TestHost.TestHost | Scope.Scope;
type Play = HtmlPlay.HtmlPlay<any, any, any, any>;
type Start = Effect.Effect<Play, unknown, Services>;
/** One type for a dialog of either kind. */
const start = (make: unknown) => make as Start;
/** Runs `use` with the services of a page, over the fake bridge. */
const page = <A,>(use: Effect.Effect<A, unknown, Services>): Promise<A> =>
  Effect.runPromise(
    Effect.scoped(use).pipe(
      Effect.orDie,
      Effect.provide(pageLayer(makeFake({}).layer).pipe(Layer.provideMerge(TestHost.layer()))),
    ),
  );
/** What the dialog that `make` starts answers to `how`. */
const answers = (make: Start, how: (play: Play) => Effect.Effect<unknown, unknown>) =>
  page(
    Effect.gen(function* () {
      const play = yield* make;
      yield* how(play);
      return play.root.emitted.map(({ _tag, ...answer }: Record<string, unknown>) => answer);
    }),
  );
const ASK = { title: 'Remove?', text: 'One', note: 'Files\nstay', ok: 'Remove', danger: true };
const confirm = start(HtmlPlay.make(KitConfirm, ASK));
const NAMED = { value: 'One', title: 'Size name', max: 30, icon: 'cpu', color: '#3366cc' };
const rename = start(HtmlPlay.make(KitRename, NAMED));

/** A frame of either kind with something in its slots, as every dialog has. */
const framed = (kind: 'kit' | 'old', props: typeof KitModal.props.Type) =>
  start(
    HtmlPlay.make(
      Html.component({ name: 'Framed', model: Schema.Null, message: UiSchema.TaggedEnum({ Left: {} }) }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) => {
          const slots = { pic: h.span.class('pic'), body: h.div.class('msg').children('Words') };
          const onEmit = { Cancelled: () => undefined, Entered: () => undefined };
          return kind === 'kit' ? KitModal(h, { props, onEmit, slots }) : Modal(h, { props, onEmit, slots });
        },
      }),
      {},
    ),
  );

describe('renderer/next: the dialogs on the kit', () => {
  it('"Are you sure?": only the button of consent answers yes', async () => {
    expect(await answers(confirm, (p) => p.click(ok))).toEqual([{ yes: true }]);
    expect(await answers(confirm, (p) => p.click(cancel))).toEqual([{ yes: false }]);
    expect(await answers(confirm, (p) => p.click(cross))).toEqual([{ yes: false }]);
    expect(await answers(confirm, (p) => p.mounted(Surface, 'esc'))).toEqual([{ yes: false }]);
    expect(await answers(confirm, (p) => p.mounted(Surface, 'close'))).toEqual([{ yes: false }]);
    // Enter outside a button is not heard: `enter` is off.
    expect(await answers(confirm, (p) => p.expectMount(Surface({ enter: false })))).toEqual([]);
  });
  it('"Rename": "Done" and Enter answer the trimmed name; the same name and the ways out answer null', async () => {
    const enter = (p: Play) => p.mounted(Surface, 'enter');
    for (const how of [(p: Play) => p.click(ok), enter]) {
      expect(await answers(rename, (p) => Effect.andThen(p.type(field, '  Two '), how(p)))).toEqual([{ name: 'Two' }]);
      expect(await answers(rename, how)).toEqual([{ name: null }]);
    }
    for (const how of [
      (p: Play) => p.click(cancel),
      (p: Play) => p.click(cross),
      (p: Play) => p.mounted(Surface, 'esc'),
      (p: Play) => p.mounted(Surface, 'close'),
    ])
      expect(await answers(rename, (p) => Effect.andThen(p.type(field, 'Two'), how(p)))).toEqual([{ name: null }]);
    // An empty name is not taken.
    expect(
      await answers(rename, (p) =>
        Effect.gen(function* () {
          yield* p.type(field, '   ');
          yield* p.expect(ok).toBeDisabled();
          yield* enter(p);
          yield* p.type(field, 'x');
          yield* p.expect(ok).toBeDisabled(false);
        }),
      ),
    ).toEqual([]);
  });
  it('a press outside does not answer', async () => {
    const back = Locator.className('dlg-back');
    for (const event of ['mousedown', 'click', 'contextmenu'])
      expect(
        await answers(confirm, (p) => Effect.andThen(p.fire(back, event, { button: 0 }), p.expectIgnored())),
        event,
      ).toEqual([]);
  });
  it('the role and the name for a screen reader: a question reads its words at once', async () => {
    const said = (make: Start) =>
      page(
        Effect.gen(function* () {
          const play = yield* make;
          const all = Locator.elements(play.root.get(Locator.className('dlg-back')));
          const attrs = all.find((e) => e.attrs?.['class']?.split(' ').includes('dlg'))?.attrs ?? {};
          const words = (ids: string | undefined) =>
            ids?.split(' ').map((id) => {
              const at = all.find((e) => e.attrs?.['id'] === id);
              return at ? Locator.textOf(at) : 'nothing has this id';
            });
          return [
            attrs['role'],
            attrs['aria-modal'],
            words(attrs['aria-labelledby']),
            words(attrs['aria-describedby']),
          ];
        }),
      );
    expect(await said(confirm)).toEqual(['alertdialog', 'true', ['Remove?'], ['OneFiles\nstay']]);
    expect(await said(rename)).toEqual(['dialog', 'true', ['Size name'], undefined]);
  });
  it('the markup the themes, the pages and the checks find it by is that of the dialogs of the program', async () => {
    const LOOKED_AT = 'class title data-testid data-focus style type value maxlength spellcheck width stroke d'.split(
      ' ',
    );
    const drawn = (make: Start) =>
      page(
        Effect.gen(function* () {
          const play = yield* make;
          return Locator.elements(play.root.get(Locator.className('dlg-back'))).map((e) =>
            [
              e.tag,
              // The kit adds a variable of its own to the style of the dialog.
              // An attribute with no value (data-focus) is not one that is missing.
              ...LOOKED_AT.map((a) => `${a}=${(e.attrs?.[a] ?? 'none').replace(/;?--nested-dialogs:0/, '')}`),
              Locator.textOf(e),
            ].join(' '),
          );
        }),
      );
    expect(await drawn(confirm)).toEqual(await drawn(start(HtmlPlay.make(Confirm, ASK))));
    const plain = { title: 'Restart?', text: 'One', ok: 'Restart' };
    expect(await drawn(start(HtmlPlay.make(KitConfirm, plain)))).toEqual(
      await drawn(start(HtmlPlay.make(Confirm, plain))),
    );
    expect(await drawn(rename)).toEqual(await drawn(start(HtmlPlay.make(Rename, NAMED))));
    expect(await drawn(start(HtmlPlay.make(KitRename, { value: '' })))).toEqual(
      await drawn(start(HtmlPlay.make(Rename, { value: '' }))),
    );
    for (const frame of [
      { title: 'One', width: 520, scroll: true, cross: '#8D91A5' },
      { title: 'Two', width: 780, kind: 'set', color: '#123456', enter: true },
    ])
      expect(await drawn(framed('kit', frame))).toEqual(await drawn(framed('old', frame)));
  });
  it('each case of the workbench mounts', async () => {
    for (const one of [...Object.values(KitConfirmCases), ...Object.values(KitRenameCases)])
      await page(Effect.flatMap(start(HtmlPlay.fromCase(one as never)), (p) => p.expect(box).toExist()));
  });
});
