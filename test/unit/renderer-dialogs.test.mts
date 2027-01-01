// The menu and the dialogs of the new pages (docs/renderer-inventory.md S7–S11; renderer/next/src/shared/menu.ts,
// modal.ts, rename.ts, confirm.ts, color-icon.ts) on Effect's TestHost, over the fake bridge. The host does not run the
// work of an element (the keys, the focus, the place of the menu): `mounted` gives its result here, the bodies run
// below on nodes of nothing, and the whole runs in a hidden window (test/smoke/dialogs-next.cjs).
import { describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Exit, Layer, Schema, Scope } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { ColorIcon, checkOn } from '../../renderer/next/src/shared/color-icon.ts';
import { Confirm } from '../../renderer/next/src/shared/confirm.ts';
import { CtxWin, ctxValue } from '../../renderer/next/src/shared/ctx-win.ts';
import { langAtom } from '../../renderer/next/src/shared/i18n.ts';
import { BUILTIN, PALETTE, acceptOwn, ownAtom } from '../../renderer/next/src/shared/icons.ts';
import * as cases from '../../renderer/next/src/shared/dialogs.cases.ts';
import { dropRepeats, giveBackTo, rememberPresses } from '../../renderer/next/src/shared/give-back.ts';
import { Menu, Place, placeOf, placeUnder } from '../../renderer/next/src/shared/menu.ts';
import { IMAGE_MAX, readPicture } from '../../renderer/next/src/shared/picture.ts';
import { Modal } from '../../renderer/next/src/shared/modal.ts';
import { Rename } from '../../renderer/next/src/shared/rename.ts';
import { Surface, whenFree } from '../../renderer/next/src/shared/surface.ts';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';
import { langOf } from './legacy-page.mts';

const item = (id: string) => Locator.and(Locator.testId(TESTID.menuItem), Locator.attr('data-id', id));
const ok = Locator.testId(TESTID.dialogOk);
const cancel = Locator.testId(TESTID.dialogCancel);
const field = Locator.testId(TESTID.dialogField);

type Services = Layer.Success<ReturnType<typeof pageLayer>> | TestHost.TestHost | Scope.Scope;
/** Runs `use` with the services of a page, over the fake bridge. */
const page = <A,>(
  use: Effect.Effect<A, unknown, Services>,
  handlers: Record<string, FakeHandler> = {},
): { run: Promise<A>; calls: ReturnType<typeof makeFake>['calls'] } => {
  const fake = makeFake(handlers);
  const layer = pageLayer(fake.layer).pipe(Layer.provideMerge(TestHost.layer()));
  return {
    run: Effect.runPromise(Effect.scoped(use).pipe(Effect.orDie, Effect.provide(layer))),
    calls: fake.calls,
  };
};
const setLang = (lang: string) =>
  AtomRegistry.AtomRegistry.pipe(Effect.map((registry) => registry.set(langAtom, langOf(lang))));

describe('renderer/next: the menu (S7)', () => {
  const ITEMS = [
    { id: 'open', label: 'Open', icon: 'folder', kbd: 'Enter' },
    { head: 'Group' },
    '-',
    { id: 'off', label: 'Not now', disabled: true },
    { id: 'remove', label: 'Remove', danger: true },
  ] as const;
  const menu = HtmlPlay.make(Menu, { x: 10, y: 20, items: ITEMS });

  it('a click on an item answers its id, Esc and a press outside answer null', async () => {
    const closed = (how: (play: Effect.Success<typeof menu>) => Effect.Effect<void, unknown>) =>
      page(
        Effect.gen(function* () {
          const play = yield* menu;
          yield* how(play);
          return play.root.emitted.map(({ _tag, ...answer }) => answer);
        }),
      ).run;
    expect(await closed((p) => p.click(item('open')))).toEqual([{ id: 'open' }]);
    expect(await closed((p) => p.click(item('remove')))).toEqual([{ id: 'remove' }]);
    expect(await closed((p) => p.mounted(Surface, 'esc'))).toEqual([{ id: null, esc: true }]);
    expect(await closed((p) => p.mounted(Surface, 'close'))).toEqual([{ id: null }]);
    const back = Locator.className('dlg-menu-back');
    expect(await closed((p) => p.fire(back, 'mousedown', { button: 0 }))).toEqual([{ id: null }]);
    expect(await closed((p) => p.fire(back, 'contextmenu', { button: 2 }))).toEqual([{ id: null }]);
  });
  it('a group label, a separator and a disabled item neither answer nor close', async () => {
    await page(
      Effect.gen(function* () {
        const play = yield* menu;
        const off = item('off');
        for (const at of [Locator.className('ghead'), Locator.className('sep'), off])
          for (const event of ['mousedown', 'click', 'contextmenu']) {
            yield* play.fire(at, event, { button: 0 });
            expect(play.root.emitted).toEqual([]);
            // The kit hears a press on an item that cannot be chosen too; the menu answers nothing.
            if (at !== off || event === 'contextmenu') yield* play.expectIgnored();
          }
      }),
    ).run;
  });
  it('items with one id, as a plugin gives them without any, are items of their own', async () => {
    const twins = HtmlPlay.make(Menu, {
      x: 10,
      y: 20,
      items: [
        { id: '', label: 'One', disabled: true },
        { id: '', label: 'Two' },
      ],
    });
    await page(
      Effect.gen(function* () {
        const play = yield* twins;
        const drawn = Locator.elements(play.root.get(Locator.className('dlg-menu')))
          .filter((e) => e.attrs?.['data-testid'] === TESTID.menuItem)
          .map((e) => [Locator.textOf(e), e.attrs?.['data-id'], e.attrs?.['aria-disabled']]);
        expect(drawn).toEqual([
          ['One', '', 'true'],
          ['Two', '', undefined],
        ]);
        yield* play.click(Locator.text('One'));
        expect(play.root.emitted).toEqual([]);
        yield* play.click(Locator.text('Two'));
        expect(play.root.emitted.map((e) => e.id)).toEqual(['']);
      }),
    ).run;
  });
  it('where one item has the tick, the others leave the same room; without a tick there is none', async () => {
    const rooms = (icon: string) =>
      page(
        Effect.gen(function* () {
          const items = [
            { id: 'a', label: 'A', icon },
            { id: 'b', label: 'B' },
            { head: 'Group' },
            { id: 'c', label: 'C' },
          ];
          const play = yield* HtmlPlay.make(Menu, { x: 10, y: 20, items });
          return Locator.elements(play.root.get(Locator.className('dlg-menu')))
            .filter((e) => e.attrs?.['data-testid'] === TESTID.menuItem)
            .map((e) => Locator.elements(e).filter((x) => x.attrs?.['class'] === 'noicon').length);
        }),
      ).run;
    expect(await rooms('check')).toEqual([0, 1, 1]);
    expect(await rooms('folder')).toEqual([0, 0, 0]);
  });
  it('the markup the themes, the pages and the plugins find it by', async () => {
    const OWN = 'my-0123abcd';
    const LOOKED_AT = 'class title data-testid data-id data-kbd aria-disabled width stroke data-own viewBox'.split(' ');
    await page(
      Effect.gen(function* () {
        const registry = yield* AtomRegistry.AtomRegistry;
        registry.set(ownAtom, acceptOwn([{ id: OWN, name: 'One', vb: '0 0 10 10', body: '<path d="M1 1h8"/>' }]));
        const play = yield* HtmlPlay.make(Menu, {
          x: 10,
          y: 20,
          items: [
            { id: 'open', label: 'Open', icon: 'folder', kbd: 'Enter' },
            { head: 'Group' },
            '-',
            { id: 'off', label: 'Not now', disabled: true, title: 'Not in this look' },
            { id: 'more', label: 'More', sub: true, icon: OWN },
            { id: 'remove', label: 'Remove', danger: true },
          ],
        });
        const drawn = Locator.elements(play.root.get(Locator.className('dlg-menu'))).map((e) => {
          const attrs = LOOKED_AT.filter((a) => e.attrs?.[a]).map((a) => `${a}=${e.attrs?.[a]}`);
          const text = Locator.textOf(e);
          return [e.tag, ...attrs, ...(text ? [`| ${text}`] : [])].join(' ');
        });
        expect(drawn).toEqual([
          'div class=dlg-menu pop | OpenGroupNot nowMoreRemove',
          'div class=item data-testid=menu.item data-id=open data-kbd=Enter | Open',
          'svg width=14 stroke=#8D91A5 viewBox=0 0 24 24',
          'path',
          'span | Open',
          'div class=ghead | Group',
          'div class=sep',
          'div class=item off title=Not in this look data-testid=menu.item data-id=off aria-disabled=true | Not now',
          'span | Not now',
          'div class=item data-testid=menu.item data-id=more | More',
          'svg width=14 data-own=my-0123abcd viewBox=0 0 10 10',
          'path',
          'span | More',
          'svg width=9 stroke=currentColor viewBox=5 5 14 14',
          'path',
          'div class=item danger data-testid=menu.item data-id=remove | Remove',
          'span | Remove',
        ]);
      }),
    ).run;
  });
  it('the place: at the cursor, to the left and up at the edges, not over the frame of the window', () => {
    const at = (x: number, y: number, edge = 4) => placeOf({ x, y, width: 200, height: 100, vw: 800, vh: 600, edge });
    expect(at(50, 60)).toEqual({ left: 50, top: 60, origin: 'top left' });
    expect(at(700, 60)).toEqual({ left: 500, top: 60, origin: 'top right' });
    expect(at(50, 550)).toEqual({ left: 50, top: 450, origin: 'bottom left' });
    expect(at(799, 599, 8)).toEqual({ left: 592, top: 492, origin: 'bottom right' });
    expect(at(0, 0)).toEqual({ left: 4, top: 4, origin: 'top left' });
    // Taller than the window: the top edge stays in it.
    expect(placeOf({ x: 5, y: 300, width: 200, height: 900, vw: 800, vh: 600, edge: 4 }).top).toBe(4);
  });
  it('the place under a button: below it, above it where only there is more room, and never over it', () => {
    const at = (top: number, height: number) => placeUnder({ top, bottom: top + 40, height, vh: 600, edge: 4 });
    expect(at(12, 300)).toEqual({ top: 58, max: 538 });
    expect(at(12, 900)).toEqual({ top: 58, max: 538 });
    expect(at(500, 300)).toEqual({ bottom: 106, max: 490 });
    expect(at(280, 900)).toEqual({ top: 326, max: 270 });
  });
  it('an item with a menu beside it: a press opens that one, and its item is the answer', async () => {
    const nested = HtmlPlay.make(Menu, {
      x: 10,
      y: 20,
      items: [
        {
          id: 'more',
          label: 'More',
          note: 'Two of them',
          items: [
            { id: 'inner', label: 'Inner' },
            { id: 'more', label: 'Twin' },
          ],
        },
      ],
    });
    await page(
      Effect.gen(function* () {
        const play = yield* nested;
        const beside = () => play.root.get(Locator.attr('aria-haspopup', 'menu')).attrs?.['aria-expanded'];
        expect(beside()).toBe('false');
        // By a program, as a screen reader presses it: a mouse opens it by resting on it (test/smoke/dialogs-next.cjs).
        yield* play.fire(Locator.attr('aria-haspopup', 'menu'), 'click', { pointerType: '' });
        expect(beside()).toBe('true');
        expect(play.root.emitted).toEqual([]);
        yield* play.click(Locator.text('Twin'));
        expect(play.root.emitted.map((e) => e.id)).toEqual(['more']);
      }),
    ).run;
  });
});

describe('renderer/next: "Rename" (S10)', () => {
  const closed = (how: (play: HtmlPlay.HtmlPlay<any, any, any, any>) => Effect.Effect<void, unknown>, more = {}) =>
    page(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Rename, { value: 'One', ...more });
        yield* how(play as never);
        return play.root.emitted.map((e) => e.name);
      }),
    ).run;

  it('"Done" and Enter answer the trimmed name; the same name, "Cancel", the cross and Esc answer null', async () => {
    for (const how of [(p: any) => p.click(ok), (p: any) => p.mounted(Surface, 'enter')]) {
      expect(await closed((p) => Effect.andThen(p.type(field, '  Two '), how(p)))).toEqual(['Two']);
      expect(await closed(how)).toEqual([null]);
    }
    expect(await closed((p) => p.click(cancel))).toEqual([null]);
    expect(await closed((p) => p.click(Locator.className('x')))).toEqual([null]);
    expect(await closed((p) => Effect.andThen(p.type(field, 'Two'), p.mounted(Surface, 'close')))).toEqual([null]);
  });
  it('an empty name is not taken', async () => {
    const names = await closed((p) =>
      Effect.gen(function* () {
        yield* p.type(field, '   ');
        yield* p.expect(ok).toBeDisabled();
        yield* p.mounted(Surface, 'enter');
        yield* p.type(field, 'x');
        yield* p.expect(ok).toBeDisabled(false);
      }),
    );
    expect(names).toEqual([]);
  });
  it('a dialog that starts with no name has its button on until something is typed, and a press takes nothing', async () => {
    const names = await closed(
      (p) =>
        Effect.gen(function* () {
          yield* p.expect(ok).toBeDisabled(false);
          yield* p.click(ok);
          yield* p.type(field, ' ');
          yield* p.expect(ok).toBeDisabled();
        }),
      { value: '' },
    );
    expect(names).toEqual([]);
  });
  it('the length, the title, the tile of the icon; nothing of it without an icon', async () => {
    const pic = Locator.className('pic');
    await closed((p) =>
      Effect.gen(function* () {
        yield* p.expect(field).toHaveAttribute('maxlength', '60');
        yield* p.expect(Locator.className('t')).toHaveText('Rename');
        yield* p.expect(pic).toBeAbsent();
      }),
    );
    await closed(
      (p) =>
        Effect.gen(function* () {
          yield* p.expect(field).toHaveAttribute('maxlength', '30');
          yield* p.expect(Locator.className('t')).toHaveText('Size name');
          yield* p.expect(pic).toExist();
          yield* p
            .expect(Locator.className('dlg'))
            .toHaveAttributes({ class: 'dlg rn', style: '--w:400px;--c:#3366cc;--nested-dialogs:0' });
        }),
      { title: 'Size name', max: 30, icon: 'cpu', color: '#3366cc' },
    );
  });
});

describe('renderer/next: "Are you sure?" (S11)', () => {
  it('only the button of consent answers yes; Enter outside a button does nothing', async () => {
    const closed = (how: (play: HtmlPlay.HtmlPlay<any, any, any, any>) => Effect.Effect<void, unknown>, more = {}) =>
      page(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(Confirm, { title: 'Remove?', text: 'One', ok: 'Remove', ...more });
          yield* play.expectMount(Surface({ enter: false }));
          yield* how(play as never);
          return play.root.emitted.map((e) => e.yes);
        }),
      ).run;
    expect(await closed((p) => p.click(ok))).toEqual([true]);
    expect(await closed((p) => p.click(cancel))).toEqual([false]);
    expect(await closed((p) => p.mounted(Surface, 'close'))).toEqual([false]);
    await closed(
      (p) =>
        Effect.gen(function* () {
          yield* p.expect(ok).toHaveAttribute('class', 'danger yes');
          yield* p.expect(Locator.className('muted')).toHaveText('Files stay');
          // The focus starts on "Cancel" (surface.ts).
          yield* p.expect(cancel).toHaveAttribute('data-focus', '');
        }),
      { danger: true, note: 'Files stay' },
    );
  });
});

describe('renderer/next: the frame of a dialog (S8)', () => {
  const ASK = { title: 'Remove?', text: 'One', note: 'Files stay', ok: 'Remove', danger: true };
  const NAMED = { value: 'One', title: 'Size name', max: 30, icon: 'cpu', color: '#3366cc' };
  const WIDE = { title: 'Two', width: 520, kind: 'np', scroll: true, cross: '#8D91A5' };
  /** A frame with something in its slots, as every dialog has. */
  const framed = Html.component({
    name: 'Framed',
    model: Schema.Null,
    message: UiSchema.TaggedEnum({ Left: {} }),
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Modal(h, {
        props: WIDE,
        onEmit: { Cancelled: () => undefined, Entered: () => undefined },
        slots: { pic: h.span.class('pic'), body: h.div.class('msg').children('Words') },
      }),
  });
  const DIALOGS = {
    ask: HtmlPlay.make(Confirm, ASK),
    plain: HtmlPlay.make(Confirm, { title: 'Restart?', text: 'Now?', ok: 'Restart' }),
    named: HtmlPlay.make(Rename, NAMED),
    wide: HtmlPlay.make(framed, {}),
  };
  type Play = HtmlPlay.HtmlPlay<any, any, any, any>;
  const shown = <A,>(id: keyof typeof DIALOGS, use: (play: Play) => Effect.Effect<A, unknown, Services>) =>
    page(Effect.flatMap(DIALOGS[id] as unknown as Effect.Effect<Play, unknown, Services>, use)).run;
  /** The elements of the dialog, its own first. */
  const elements = (play: Play) => Locator.elements(play.root.get(Locator.className('dlg')));

  it('a press beside the dialog answers nothing', async () => {
    for (const event of ['mousedown', 'click', 'contextmenu'])
      for (const id of ['ask', 'named'] as const)
        await shown(id, (play) =>
          Effect.gen(function* () {
            yield* play.fire(Locator.className('dlg-back'), event, { button: 0 });
            yield* play.expectIgnored();
            expect(play.root.emitted, `${id}, ${event}`).toEqual([]);
          }),
        );
  });
  it('a screen reader hears what it is, its name, and the words of a question at once (divergence: D-102)', async () => {
    const said = (id: keyof typeof DIALOGS) =>
      shown(id, (play) =>
        Effect.sync(() => {
          const all = elements(play);
          const own = all[0]?.attrs ?? {};
          const words = (ids: string | undefined) =>
            ids?.split(' ').map((one) => {
              const at = all.find((e) => e.attrs?.['id'] === one);
              return at ? Locator.textOf(at) : 'nothing has this id';
            });
          const input = all.find((e) => e.tag === 'input')?.attrs?.['aria-label'];
          return [own['role'], own['aria-modal'], words(own['aria-labelledby']), words(own['aria-describedby']), input];
        }),
      );
    expect(await said('ask')).toEqual(['alertdialog', 'true', ['Remove?'], ['OneFiles stay'], undefined]);
    expect(await said('named')).toEqual(['dialog', 'true', ['Size name'], undefined, 'Size name']);
    expect(await said('wide')).toEqual(['dialog', 'true', ['Two'], undefined, undefined]);
  });
  it('the markup the themes, the pages and the checks find it by', async () => {
    const LOOKED_AT =
      'class title data-testid data-focus style type value maxlength spellcheck width height viewBox stroke stroke-width d';
    const drawn = (id: keyof typeof DIALOGS) =>
      shown(id, (play) =>
        Effect.sync(() => {
          const back = play.root.get(Locator.className('dlg-back')).attrs;
          return [
            `${back?.['class']} ${back?.['data-testid']}`,
            ...elements(play).map((e) => {
              // The kit adds a variable of its own to the style of the dialog.
              const value = (a: string) => e.attrs?.[a]?.replace(/;?--nested-dialogs:0;?/, '');
              const attrs = LOOKED_AT.split(' ').flatMap((a) => (value(a) === undefined ? [] : [`${a}=${value(a)}`]));
              const text = Locator.textOf(e);
              return [e.tag, ...attrs, ...(text ? [`| ${text}`] : [])].join(' ');
            }),
          ];
        }),
      );
    expect(await drawn('ask')).toEqual([
      'dlg-back dialog.root',
      'div class=dlg q style=--w:420px | Remove?OneFiles stayCancelRemove',
      'div class=dlg-title | Remove?',
      'div class=t | Remove?',
      'div class=x title=Close',
      'svg width=10 height=10 viewBox=0 0 10 10',
      'path stroke=currentColor stroke-width=1 d=M0 0l10 10M10 0L0 10',
      'div class=dlg-body | OneFiles stayCancelRemove',
      'div class=msg | OneFiles stay',
      'div | One',
      'div class=muted | Files stay',
      'div class=btns | CancelRemove',
      'button class=cancel data-testid=dialog.cancel data-focus= | Cancel',
      'button class=danger yes data-testid=dialog.ok | Remove',
    ]);
    expect((await drawn('plain')).slice(-6)).toEqual([
      'div class=dlg-body | Now?CancelRestart',
      'div class=msg | Now?',
      'div | Now?',
      'div class=btns | CancelRestart',
      'button class=cancel data-testid=dialog.cancel data-focus= | Cancel',
      'button class=ok yes data-testid=dialog.ok | Restart',
    ]);
    expect(await drawn('named')).toEqual([
      'dlg-back dialog.root',
      'div class=dlg rn style=--w:400px;--c:#3366cc | Size nameEnter — save, Esc — cancelCancelDone',
      'div class=dlg-title | Size name',
      'span class=pic',
      'svg width=18 height=18 viewBox=0 0 24 24 stroke=#3366cc stroke-width=1.75',
      'rect width=10 height=10',
      'rect width=16 height=16',
      'path d=M10 2v2M14 2v2M10 20v2M14 20v2M2 10h2M2 14h2M20 10h2M20 14h2',
      'div class=t | Size name',
      'div class=x title=Close',
      'svg width=10 height=10 viewBox=0 0 10 10',
      'path stroke=currentColor stroke-width=1 d=M0 0l10 10M10 0L0 10',
      'div class=dlg-body | Enter — save, Esc — cancelCancelDone',
      'input class=field data-testid=dialog.field data-focus= maxlength=30 spellcheck=false',
      'div class=rn-hint | Enter — save, Esc — cancel',
      'div class=btns | CancelDone',
      'button class=cancel data-testid=dialog.cancel | Cancel',
      'button class=ok data-testid=dialog.ok | Done',
    ]);
    expect(await drawn('wide')).toEqual([
      'dlg-back dialog.root',
      'div class=dlg np style=--w:520px | TwoWords',
      'div class=dlg-title | Two',
      'span class=pic',
      'div class=t | Two',
      'div class=x title=Close',
      'svg width=12 height=12 viewBox=0 0 24 24 stroke=#8D91A5 stroke-width=1.75',
      'path d=M6 6l12 12M18 6L6 18',
      'div class=dlg-body scroll | Words',
      'div class=msg | Words',
    ]);
  });
});

describe('renderer/next: "Context window" (S12), as renderer/dialogs.js ctxWin', () => {
  const choice = (v: string) => Locator.attr('data-v', v);
  const restart = Locator.className('restart');
  const err = Locator.className('ctx-err');
  const note = Locator.className('ctx-note');
  const closed = (
    how: (play: HtmlPlay.HtmlPlay<any, any, any, any>) => Effect.Effect<void, unknown>,
    more: Record<string, string> = {},
  ) =>
    page(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(CtxWin, { name: 'Fix', value: '', run: '', now: '200K', ...more });
        yield* how(play as never);
        return play.root.emitted.map((e) => e.answer);
      }),
    ).run;

  it('the own number is a whole one from 100 to 1000 thousand tokens', () => {
    expect(['', '400000', '1000000'].map((v) => ctxValue(v, ''))).toEqual(['', '400000', '1000000']);
    expect(['100', '250', ' 1000 ', '99', '1001', '2.5', '12345', 'x', ''].map((k) => ctxValue('own', k))).toEqual([
      '100000',
      '250000',
      '1000000',
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('a choice and "Save", or Enter; "Save and restart"; "Cancel", the cross and Esc answer null', async () => {
    expect(await closed((p) => Effect.andThen(p.click(choice('400000')), p.click(ok)))).toEqual([
      { value: '400000', restart: false },
    ]);
    expect(await closed((p) => Effect.andThen(p.click(choice('')), p.click(restart)), { value: '1000000' })).toEqual([
      { value: '', restart: true },
    ]);
    expect(await closed((p) => p.mounted(Surface, 'enter'), { value: '400000' })).toEqual([
      { value: '400000', restart: false },
    ]);
    expect(await closed((p) => p.click(cancel))).toEqual([null]);
    expect(await closed((p) => p.click(Locator.className('x')))).toEqual([null]);
    expect(await closed((p) => p.mounted(Surface, 'close'))).toEqual([null]);
  });

  it('"Custom…" shows its field; a bad number turns the buttons off and says why; the note names the window to come', async () => {
    const answers = await closed((p) =>
      Effect.gen(function* () {
        yield* p.expect(choice('')).toHaveText('Same as others (200K)');
        yield* p.expect(choice('')).toHaveAttribute('class', 'on');
        yield* p.expect(note).toHaveText('');
        yield* p.expect(Locator.className('ctx-own')).toHaveAttribute('hidden', '');
        yield* p.click(choice('own'));
        yield* p.expect(Locator.className('ctx-own')).toHaveAttribute('hidden', false);
        yield* p.type(field, '50');
        yield* p.expect(err).toHaveText('Enter a whole number from 100 to 1000 (thousand tokens)');
        yield* p.expect(ok).toBeDisabled();
        yield* p.expect(restart).toBeDisabled();
        yield* p.mounted(Surface, 'enter');
        yield* p.type(field, '300');
        yield* p.expect(err).toHaveText('');
        yield* p
          .expect(note)
          .toHaveText('Becomes 300K after the tab restarts. The conversation continues from the same point.');
        yield* p.click(ok);
      }),
    );
    expect(answers).toEqual([{ value: '300000', restart: false }]);
  });

  it('a custom window starts on "Custom…" with its number; the one the tab runs with has no note', async () => {
    await closed(
      (p) =>
        Effect.gen(function* () {
          yield* p.expect(choice('own')).toHaveAttribute('class', 'on');
          yield* p.expect(field).toHaveValue('250');
          yield* p.expect(note).toHaveText('');
          yield* p.click(choice(''));
          yield* p
            .expect(note)
            .toHaveText(
              'Becomes same as others after the tab restarts. The conversation continues from the same point.',
            );
        }),
      { value: '250000', run: '250000' },
    );
  });
});

const ICON = { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4"/>' };
const PNG = `data:image/png;base64,${'A'.repeat(40)}=`;
const svgFile = (text = '<svg viewBox="0 0 9 9"><circle r="4"/></svg>') => new File([text], 'dot.svg');

describe('renderer/next: "Color, icon and name" (S8, S9)', () => {
  const START = { name: 'One', sub: 'D:/one', color: PALETTE[2] as string, icon: 'cpu' };
  const sw = (c: string) => Locator.and(Locator.className('sw'), Locator.attr('data-c', c));
  const cell = (n: string) => Locator.and(Locator.className('g'), Locator.attr('data-n', n));
  const find = Locator.attr('placeholder', 'Search icons');
  const dialog = (
    props: Record<string, unknown>,
    use: (p: HtmlPlay.HtmlPlay<any, any, any, any>) => Effect.Effect<void, unknown, any>,
    handlers: Record<string, FakeHandler> = {},
    own: readonly unknown[] = [],
  ) => {
    const r = page(
      Effect.gen(function* () {
        const registry = yield* AtomRegistry.AtomRegistry;
        registry.set(ownAtom, acceptOwn(own));
        const play = yield* HtmlPlay.make(ColorIcon, { ...START, ...props } as never);
        yield* use(play as never);
        return play.root.emitted.map((e) => e.look);
      }),
      handlers,
    );
    return r.run.then((looks) => ({ looks, calls: r.calls }));
  };

  it('the colour of the palette and the icon of the grid come back; Esc and "Cancel" answer null', async () => {
    const color = PALETTE[5] as string;
    const { looks } = await dialog({}, (p) =>
      Effect.gen(function* () {
        yield* p.expect(Locator.className('sw')).toHaveCount(PALETTE.length);
        yield* p.expect(Locator.inside(sw(START.color), Locator.tag('svg'))).toExist();
        yield* p.click(sw(color));
        yield* p.expect(sw(color)).toHaveAttribute('class', 'sw on');
        yield* p.expect(sw(START.color)).toHaveAttribute('class', 'sw');
        yield* p.click(cell('folder'));
        yield* p.expect(cell('folder')).toHaveAttribute('class', 'g on');
        yield* p.click(ok);
      }),
    );
    expect(looks).toEqual([{ color, icon: 'folder' }]);
    expect((await dialog({}, (p) => p.click(cancel))).looks).toEqual([null]);
    expect((await dialog({}, (p) => p.mounted(Surface, 'close'))).looks).toEqual([null]);
  });
  it("a colour of one's own is marked as such; a wrong colour or icon starts as the default", async () => {
    const own = Locator.className('own');
    const { looks } = await dialog({ color: 'red', icon: 'no-such' }, (p) =>
      Effect.gen(function* () {
        yield* p.expect(own).toHaveAttribute('class', 'own on');
        yield* p.click(sw(PALETTE[0] as string));
        yield* p.expect(own).toHaveAttribute('class', 'own');
        yield* p.type(Locator.attr('type', 'color'), '#123456');
        yield* p.expect(own).toHaveAttribute('class', 'own on');
        yield* p.mounted(Surface, 'enter');
      }),
    );
    expect(looks).toEqual([{ color: '#123456', icon: 'folder' }]);
  });
  it('the check mark is the one of the two colours that is seen better', () => {
    for (const c of ['#5262E0', '#008463', '#A0643C', '#000000']) expect(checkOn(c), c).toBe('#FFFFFF');
    for (const c of ['#FFFFFF', '#ECA855', 'red']) expect(checkOn(c), c).toBe('#141729');
  });
  it('the search finds by the name and by the caption of the language', async () => {
    await page(
      Effect.gen(function* () {
        yield* setLang('uk');
        const play = yield* HtmlPlay.make(ColorIcon, START);
        const search = Locator.attr('placeholder', 'Пошук значка');
        yield* play.type(search, ' CPU ');
        yield* play.expect(cell('cpu')).toExist();
        yield* play.expect(cell('folder')).toBeAbsent();
        yield* play.type(search, 'пап');
        yield* play.expect(cell('folder')).toExist();
        yield* play.type(search, 'немає такого');
        yield* play.expect(Locator.className('none')).toHaveText('Такого значка немає');
        yield* play.type(search, '');
        yield* play.expect(Locator.className('g')).toHaveCount(BUILTIN.length);
      }),
    ).run;
  });
  it('with a name: it is shown at the top at once, an empty one is not taken', async () => {
    const { looks } = await dialog({ rename: true }, (p) =>
      Effect.gen(function* () {
        yield* p.expect(Locator.className('t')).toHaveText('Color, icon and name');
        yield* p.expect(field).toHaveAttribute('data-focus', '');
        yield* p.type(field, '  ');
        yield* p.expect(ok).toBeDisabled();
        yield* p.expect(Locator.className('n')).toHaveText('One');
        yield* p.mounted(Surface, 'enter');
        yield* p.type(field, ' Two ');
        yield* p.expect(Locator.className('n')).toHaveText('Two');
        yield* p.click(ok);
      }),
    );
    expect(looks).toEqual([{ color: START.color, icon: 'cpu', name: 'Two' }]);
    await dialog({}, (p) => p.expect(field).toBeAbsent());
  });
  it('the picture of a project: kept, and taken off by a choice of an icon', async () => {
    expect((await dialog({ image: PNG }, (p) => p.click(ok))).looks).toEqual([
      { color: START.color, icon: 'cpu', image: PNG },
    ]);
    const { looks } = await dialog({ image: PNG }, (p) =>
      Effect.gen(function* () {
        yield* p.expect(cell('cpu')).toHaveAttribute('class', 'g');
        yield* p.click(cell('cpu'));
        yield* p.expect(cell('cpu')).toHaveAttribute('class', 'g on');
        yield* p.click(ok);
      }),
    );
    expect(looks).toEqual([{ color: START.color, icon: 'cpu', image: '' }]);
    await dialog({}, (p) => p.expect(Locator.className('ci-upload')).toBeAbsent());
  });
  it('an own icon: added through main, chosen at once, taken off again', async () => {
    const file = Locator.inside(Locator.className('ci-own'), Locator.tag('input'));
    const { looks, calls } = await dialog(
      {},
      (p) =>
        Effect.gen(function* () {
          yield* p.change(file, { files: [svgFile()] });
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
          yield* p.expect(cell(ICON.id)).toHaveAttribute('class', 'g on');
          yield* p.expect(cell('cpu')).toHaveAttribute('class', 'g');
          yield* p.click(Locator.attr('data-del', ICON.id));
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
          yield* p.expect(cell(ICON.id)).toBeAbsent();
          yield* p.click(ok);
        }),
      { 'tabIcons:add': () => ({ id: ICON.id, list: [ICON] }), 'tabIcons:remove': () => ({ list: [] }) },
    );
    expect(calls).toEqual([
      { ch: 'tabIcons:add', args: ['<svg viewBox="0 0 9 9"><circle r="4"/></svg>', 'dot.svg'] },
      { ch: 'tabIcons:remove', args: [ICON.id] },
    ]);
    // The icon that was chosen is gone: back to the one the dialog was opened with.
    expect(looks).toEqual([{ color: START.color, icon: 'cpu' }]);
  });
  it('an own icon that is not taken says why; the next file clears it', async () => {
    const file = Locator.inside(Locator.className('ci-own'), Locator.tag('input'));
    const err = Locator.className('ci-own-err');
    const answers: unknown[] = [
      { error: 'many' },
      { error: 'empty' },
      { error: 'whatever' },
      { id: ICON.id, list: [ICON] },
    ];
    const { calls } = await dialog(
      {},
      (p) =>
        Effect.gen(function* () {
          const choose = (f: File) =>
            p
              .change(file, { files: [f] })
              .pipe(Effect.andThen(Effect.promise(() => new Promise((r) => setTimeout(r, 30)))));
          yield* choose(svgFile('x'.repeat(21 * 1024)));
          yield* p.expect(err).toHaveText(/larger than 20 KB/);
          for (const text of [/already have 60/, /no shapes/, /cannot be read as svg/, /^$/]) {
            yield* choose(svgFile());
            yield* p.expect(err).toHaveText(text);
          }
        }),
      { 'tabIcons:add': () => answers.shift() },
    );
    // The file that is too large is not sent.
    expect(calls).toHaveLength(4);
  });
});

describe('renderer/next: a picture file (S8, D-039)', () => {
  it('its size is checked before it is read', async () => {
    const file = { size: IMAGE_MAX + 1, name: 'a.png', type: 'image/png' } as File;
    const r = await Effect.runPromise(Effect.flip(readPicture(file)));
    expect(r.reason).toBe('big');
  });
  it('each error has its own text in the four languages (divergence: D-039)', async () => {
    const seen = new Set<string>();
    for (const lang of ['en', 'uk', 'de', 'ru']) {
      const { dict } = langOf(lang);
      for (const key of ['imageBig', 'imageNotSvg', 'imageEmpty', 'kartinkaNeChitaetsya']) {
        const text = dict[`dialogs.${key}`];
        expect(typeof text, `${lang} ${key}`).toBe('string');
        seen.add(text);
      }
    }
    expect(seen.size).toBe(16);
    const file = Locator.inside(Locator.className('ci-image'), Locator.tag('input'));
    await page(
      Effect.gen(function* () {
        yield* setLang('de');
        const play = yield* HtmlPlay.make(ColorIcon, { name: 'a', sub: 'b', color: '#123456', icon: 'cpu', image: '' });
        const big = new File(['x'], 'a.png');
        Object.defineProperty(big, 'size', { value: IMAGE_MAX + 1 });
        yield* play.change(file, { files: [big] });
        yield* play.expect(Locator.className('ci-image-err')).toHaveText(langOf('de').dict['dialogs.imageBig']);
      }),
    ).run;
  });
});

/** A document of nothing, and nodes in it, as far as surface.ts and menu.ts touch them. */
const nodeOf = (doc: EventTarget, focus?: Record<string, unknown>) =>
  ({
    ownerDocument: doc,
    isConnected: true,
    contains: () => false,
    querySelector: (s: string) => (s === '[data-focus]' ? (focus ?? null) : null),
  }) as unknown as HTMLElement;

describe('renderer/next: the keys and the focus of a surface', () => {
  const press = (doc: EventTarget, key: string, tagName = 'INPUT') => {
    const ev = new Event('keydown', { cancelable: true });
    const stop = vi.spyOn(ev, 'stopPropagation');
    Object.defineProperties(ev, { key: { value: key }, target: { value: { tagName } } });
    doc.dispatchEvent(ev);
    return [ev.defaultPrevented, stop.mock.calls.length];
  };
  const open = (doc: EventTarget, enter: boolean, focus?: Record<string, unknown>) =>
    Effect.gen(function* () {
      const told: string[] = [];
      const scope = yield* Scope.make();
      yield* Mount.run(Surface, {
        node: nodeOf(doc, focus),
        args: { enter },
        send: (v) => Effect.sync(() => void told.push(v)),
      }).pipe(Scope.provide(scope), Effect.forkIn(scope));
      yield* Effect.sleep(5);
      return { told, close: Scope.close(scope, Exit.void) };
    });

  it("Esc closes, Enter agrees but on a button; other keys stay the page's", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const doc = new EventTarget();
        const s = yield* open(doc, true);
        expect(press(doc, 'a')).toEqual([false, 0]);
        expect(press(doc, 'Enter', 'BUTTON')).toEqual([false, 0]);
        expect(press(doc, 'Enter')).toEqual([true, 1]);
        expect(press(doc, 'Escape')).toEqual([true, 1]);
        yield* Effect.sleep(5);
        expect(s.told).toEqual(['enter', 'esc']);
        yield* s.close;
        expect(press(doc, 'Escape')).toEqual([false, 0]);
        const menu = yield* open(doc, false);
        expect(press(doc, 'Enter')).toEqual([false, 0]);
        yield* menu.close;
      }),
    );
  });
  it('a new surface closes the one before it; a closed one closes nothing', async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const doc = new EventTarget();
        const a = yield* open(doc, false);
        const b = yield* open(doc, false);
        yield* Effect.sleep(5);
        expect([a.told, b.told]).toEqual([['close'], []]);
        // The first one goes after the second came, as when an item of a menu opens a dialog.
        yield* a.close;
        const c = yield* open(doc, false);
        yield* Effect.sleep(5);
        expect(b.told).toEqual(['close']);
        yield* b.close;
        yield* c.close;
        const d = yield* open(doc, false);
        yield* Effect.sleep(5);
        expect(c.told).toEqual([]);
        yield* d.close;
      }),
    );
  });
  it('work that waits for a free page runs when the last surface has gone, not when one takes the place of another', async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const doc = new EventTarget() as unknown as Document;
        const told: string[] = [];
        whenFree(doc, () => told.push('at once'));
        expect(told).toEqual(['at once']);
        const a = yield* open(doc, false);
        whenFree(doc, () => told.push('waited'));
        const callOff = whenFree(doc, () => told.push('called off'));
        whenFree(new EventTarget() as unknown as Document, () => told.push('another page'));
        const b = yield* open(doc, false);
        yield* a.close;
        callOff();
        expect(told).toEqual(['at once', 'another page']);
        yield* b.close;
        expect(told).toEqual(['at once', 'another page', 'waited']);
        const c = yield* open(doc, false);
        yield* c.close;
        expect(told).toHaveLength(3);
      }),
    );
  });
  it('the focus goes to the marked element, the text of a field is selected', async () => {
    const focus = { tagName: 'INPUT', focus: vi.fn(), select: vi.fn() };
    await Effect.runPromise(
      Effect.gen(function* () {
        const s = yield* open(new EventTarget(), true, focus);
        expect([focus.focus.mock.calls.length, focus.select.mock.calls.length]).toEqual([1, 1]);
        yield* s.close;
      }),
    );
  });
});

describe('renderer/next: where the focus goes after a menu or a dialog (divergence: D-099, D-102)', () => {
  type Spot = { readonly tagName: string; readonly closest: () => unknown };
  const spot = (tagName: string, pane: unknown = null): Spot => ({ tagName, closest: () => pane });
  const paneOf = (...inside: readonly Spot[]) => ({ contains: (el: Spot) => inside.includes(el) });
  const TERMINAL = spot('TEXTAREA');
  const BODY = spot('BODY');
  const PANEL = spot('DIV');
  const tell = (doc: EventTarget, type: string, target: Spot) =>
    doc.dispatchEvent(Object.defineProperty(new Event(type), 'target', { value: target }));
  /** A page with the focus at `from`; each step is a key or a press on `on` that takes the focus to `to`. */
  const after = (from: Spot, ...steps: readonly ('key' | { readonly on: Spot; readonly to: Spot })[]) => {
    const doc = Object.assign(new EventTarget(), { activeElement: from, body: BODY });
    rememberPresses(doc as unknown as Document);
    for (const step of steps) {
      if (step === 'key') tell(doc, 'keydown', doc.activeElement);
      else {
        tell(doc, 'pointerdown', step.on);
        doc.activeElement = step.to;
      }
    }
    return giveBackTo(doc as unknown as Document);
  };
  it('the press that opens the menu took it from a terminal or a field: back there first', () => {
    expect(after(TERMINAL, { on: PANEL, to: BODY })).toEqual([TERMINAL, BODY]);
    expect(after(TERMINAL, { on: PANEL, to: PANEL })).toEqual([TERMINAL, PANEL]);
    const site = spot('WEBVIEW');
    expect(after(site, { on: spot('BUTTON', paneOf(site)), to: spot('BUTTON') })[0]).toBe(site);
  });
  it('with no letters before the press, what has the focus now comes first', () => {
    const button = spot('BUTTON');
    expect(after(PANEL, { on: button, to: button })).toEqual([button, PANEL]);
    expect(after(PANEL, { on: spot('DIV'), to: BODY })).toEqual([BODY, PANEL]);
  });
  it('with the focus nowhere the arrows and Enter are for the page: a button that was pressed does not keep them', () => {
    const button = spot('BUTTON');
    expect(after(BODY, { on: button, to: button })).toEqual([]);
    // Who has come to the button by the keys is on it again.
    expect(after(BODY, { on: button, to: button }, 'key')).toEqual([button]);
  });
  it('the page of a site: only the window tells that it has the focus, and it has lost it before the press is told', () => {
    const site = spot('WEBVIEW');
    const field = spot('INPUT');
    /** What the page hears: the site takes the keys, a press that finds the focus nowhere, a key, a field that takes the focus. */
    const page = (...steps: readonly ('site' | 'press' | 'key' | 'field')[]) => {
      const win = new EventTarget();
      const doc = Object.assign(new EventTarget(), { activeElement: BODY, body: BODY, defaultView: win });
      rememberPresses(doc as unknown as Document);
      for (const step of steps) {
        doc.activeElement = step === 'site' ? site : BODY;
        // Its own `focus` does not come every time, and its `blur` may come at any moment.
        if (step === 'site') {
          win.dispatchEvent(new Event('blur'));
          tell(doc, 'blur', site);
        } else if (step === 'press') tell(doc, 'pointerdown', PANEL);
        else if (step === 'key') tell(doc, 'keydown', BODY);
        else tell(doc, 'focus', field);
      }
      return giveBackTo(doc as unknown as Document);
    };
    expect(page('site', 'press')).toEqual([site, BODY]);
    // The menu has given it back, and the next one does too.
    expect(page('site', 'press', 'site', 'press')).toEqual([site, BODY]);
    // Only the first press was made from the site, and only while nobody else has had the focus or a key.
    expect(page('site', 'press', 'press')).toEqual([BODY, BODY]);
    expect(page('site', 'field', 'press')).toEqual([BODY, BODY]);
    expect(page('site', 'key', 'press')).toEqual([BODY, BODY]);
  });
  it('a press into a field is a choice of the person', () => {
    const search = spot('INPUT');
    expect(after(TERMINAL, { on: search, to: search })).toEqual([search]);
  });
  it('only the last press counts, and what a key opens gives the focus back to where it was', () => {
    expect(after(TERMINAL, { on: PANEL, to: BODY }, { on: PANEL, to: PANEL })).toEqual([PANEL, BODY]);
    const button = spot('BUTTON');
    expect(after(TERMINAL, { on: button, to: button }, 'key')).toEqual([button]);
    expect(after(TERMINAL)).toEqual([TERMINAL]);
  });
  it('a press in another part of a layout does not bring the first one back', () => {
    const other = spot('DIV', paneOf());
    expect(after(TERMINAL, { on: other, to: BODY })).toEqual([BODY]);
  });
});

describe('renderer/next: the repeats of a key that is still down when a menu or a dialog comes or goes', () => {
  const window = () => {
    const win = new EventTarget();
    const live = new Set<unknown>();
    const doc = {
      defaultView: {
        addEventListener: (type: string, fn: EventListener, at: object) => {
          live.add(fn);
          win.addEventListener(type, fn, at);
        },
        removeEventListener: (type: string, fn: EventListener, at: object) => {
          live.delete(fn);
          win.removeEventListener(type, fn, at);
        },
      },
    } as unknown as Document;
    /** Whether the page hears the key. */
    const heard = (repeat: boolean): boolean =>
      win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { repeat }));
    return { doc, live, heard };
  };

  it('they are for nobody, until the next press', () => {
    const { doc, heard } = window();
    expect(heard(true)).toBe(true);
    dropRepeats(doc);
    expect([heard(true), heard(true), heard(false), heard(true)]).toEqual([false, false, true, true]);
  });
  it('menus that come and go by the mouse alone, with no key pressed, leave one listener and not one each', () => {
    const { doc, live, heard } = window();
    for (let i = 0; i < 20; i++) dropRepeats(doc);
    expect(live.size).toBe(1);
    expect(heard(true)).toBe(false);
    heard(false);
    expect(live.size).toBe(0);
    dropRepeats(doc);
    expect([live.size, heard(true)]).toEqual([1, false]);
  });
});

describe('renderer/next: the cases of the workbench', () => {
  it('each of them mounts', async () => {
    const { ColorIconCases, ConfirmCases, MenuCases, RenameCases } = cases;
    const cover = Locator.and(Locator.attr('popover', 'manual'), Locator.tag('div'));
    const mounts = [
      ...Object.values(MenuCases).map((c) => HtmlPlay.fromCase(c)),
      ...Object.values(RenameCases).map((c) => HtmlPlay.fromCase(c)),
      ...Object.values(ConfirmCases).map((c) => HtmlPlay.fromCase(c)),
      ...Object.values(ColorIconCases).map((c) => HtmlPlay.fromCase(c)),
    ];
    expect(mounts).toHaveLength(9);
    for (const mount of mounts)
      await page(Effect.scoped(Effect.flatMap(mount, (play) => play.expect(cover).toExist()))).run;
  });
});

describe('renderer/next: an item of a menu that opens a dialog', () => {
  it('the dialog stays when the menu goes, with one field of the model for both', async () => {
    const Msg = UiSchema.TaggedEnum({
      Closed: { id: Schema.NullOr(Schema.String) },
      Named: { name: Schema.NullOr(Schema.String) },
    });
    const Open = Schema.NullOr(Schema.Literals(['menu', 'rename']));
    const Screen = Html.component({ name: 'Screen', model: Open, message: Msg }).make({
      init: () => 'menu' as const,
      update: ($, message) =>
        Msg.match(message, { Closed: ({ id }) => (id ? ('rename' as const) : null), Named: () => null }),
      view: (h, model) =>
        h.div(
          model === 'menu' &&
            Menu(h, {
              props: { x: 1, y: 1, items: [{ id: 'rename', label: 'Rename' }] },
              onEmit: { Closed: ({ id }) => Msg.Closed({ id }) },
            }),
          model === 'rename' &&
            Rename(h, { props: { value: 'One' }, onEmit: { Closed: ({ name }) => Msg.Named({ name }) } }),
        ),
    });
    await page(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Screen, {});
        yield* play.expectMount(Place({ x: 1, y: 1 }));
        yield* play.click(item('rename'));
        yield* play.expect(Locator.className('dlg-menu')).toBeAbsent();
        yield* play.expect(field).toHaveValue('One');
        yield* play.click(ok);
        yield* play.expect(Locator.testId(TESTID.dialogRoot)).toBeAbsent();
      }),
    ).run;
  });
});
