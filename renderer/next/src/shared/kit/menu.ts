// The context menu on the kit of Effect: the same props, message and markup as shared/menu.ts, with the keys, the roles
// and the focus of a menu. No page uses it yet. The parent draws it while it is open and closes it on `Closed`:
//   model.menu && KitMenu(h, { props: { x, y, items }, onEmit: { Closed: ({ id }) => Msg.ClosedMenu({ id }) } })
// - `Menu` of the kit and not its `ContextMenu`: that one opens only by a right press on its own area, and here the parent
//   gives the point and draws the menu open.
// - Kept from the menu of the program: the layer over the window with `Surface` (Esc, one menu or dialog at a time, what
//   waits by `whenFree`), a press outside heard by that layer, so it does not go through to the page, and the place at the
//   cursor. The kit gives the keys, the roles and the item under the pointer or the key.
// - The kit puts the focus into the menu, and gives it back only to a button of its own: `GiveBack` does that here.
import { Effect, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';
import { OwnIcons, iconView } from '../icons.ts';
import { Look } from '../look.ts';
import { MenuEntry, MenuEvents, Place } from '../menu.ts';
import { sign } from '../sign.ts';
import { Surface, backdrop, whenFree } from '../surface.ts';
import { TESTID } from '../testids.ts';
import { tone } from '../tone.ts';

/** Whether the focus is nowhere, or in a menu or a dialog that goes. */
const lost = (doc: Document): boolean =>
  !doc.activeElement || doc.activeElement === doc.body || !!doc.activeElement.closest('.dlg-menu-back, .dlg-back');

/**
 * The repeats of a key that is still down when the menu goes are for nobody: they would go on into the terminal, or answer
 * the dialog that the item opens. The next press ends it.
 */
const dropRepeats = (doc: Document): void => {
  const win = doc.defaultView;
  const key = (ev: KeyboardEvent): void => {
    if (!ev.repeat) return void win?.removeEventListener('keydown', key, { capture: true });
    ev.preventDefault();
    ev.stopPropagation();
  };
  win?.addEventListener('keydown', key, { capture: true });
};

/**
 * What the kit leaves to the page. The focus goes back to what had it before the menu, when no menu and no dialog is open
 * any more (D-051, D-053), and only if nobody has taken it since. A key the menu took stays in it: Enter closes the menu
 * before the page hears the press, and a shortcut of the page would take it for its own.
 * `beforeCommit`: the kit moves the focus after the commit.
 */
export const GiveBack = Mount.makeStream('GiveBack', { beforeCommit: true }, (node: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        // It goes with the element, not before: the press that closes the menu is still on its way then.
        node.addEventListener('keydown', (ev) => {
          if (ev.defaultPrevented) ev.stopPropagation();
        });
        return node.ownerDocument.activeElement;
      }),
      (before) =>
        Effect.sync(() => {
          const doc = node.ownerDocument;
          const back = (): void => {
            if (before instanceof HTMLElement && before.isConnected && lost(doc)) before.focus({ preventScroll: true });
          };
          // After this update: an item of the menu may open a dialog in it, and that one is waited for too.
          queueMicrotask(() => whenFree(doc, back));
          dropRepeats(doc);
        }),
    ),
  ),
);

const KitMenuMessage = UiSchema.TaggedEnum({ Chose: { id: Schema.String }, Left: {}, Escaped: {} });

export const KitMenu = Html.component({
  name: 'KitMenu',
  props: Schema.Struct({ x: Schema.Finite, y: Schema.Finite, items: Schema.Array(MenuEntry) }),
  model: Schema.Null,
  message: KitMenuMessage,
  events: MenuEvents,
  reads: { look: Look, own: OwnIcons },
}).make({
  init: () => null,
  update: ($, message) =>
    KitMenuMessage.match(message, {
      Chose: ({ id }) => $.emit(MenuEvents.Closed({ id })),
      Left: () => $.emit(MenuEvents.Closed({ id: null })),
      Escaped: () => $.emit(MenuEvents.Closed({ id: null, esc: true })),
    }),
  view: (h) => {
    const { x, y, items } = h.props;
    const { look, own } = h.reads;
    // The kit tells the items apart by their values, so a second item with the same id needs another one: a plugin may give
    // no ids, and they are all '' then.
    const ids = new Map<string, string>();
    const values = items.map((it) => {
      if (it === '-' || 'head' in it) return '';
      let value = it.id;
      while (ids.has(value)) value += "'";
      ids.set(value, it.id);
      return value;
    });
    return Menu(h, {
      props: {
        open: true,
        // No item is chosen until a key or the pointer chooses one, and the menu gets no focus ring.
        openMethod: 'mouse',
        // The layer over the window is the backdrop.
        topLayer: false,
        items: items.flatMap((it, i) =>
          it === '-' || 'head' in it ? [] : [{ value: values[i] ?? it.id, label: it.label, disabled: it.disabled }],
        ),
      },
      onEmit: (event) => {
        if (event._tag === 'Picked') return KitMenuMessage.Chose({ id: ids.get(event.value) ?? event.value });
        // Tab, or the focus taken from outside. The others are answered already: a choice by `Picked`, Esc by `Surface`,
        // a press outside by the backdrop.
        return event._tag === 'RequestedClose' && event.reason === 'focus-out' ? KitMenuMessage.Left() : undefined;
      },
      view: ({ positioner, popup, item, separator }) => {
        const entry = (it: MenuEntry, i: number) => {
          if (it === '-') return separator(h.div.key(`-${i}`).class('sep'));
          if ('head' in it) return h.div.key(`-${i}`).class('ghead').children(it.head);
          const color = it.danger ? tone(look, 'dangerHover', '#F46E70') : tone(look, 'muted', '#8D91A5');
          const value = values[i] ?? it.id;
          return item({
            value,
            element: h.div
              .key(value)
              .class('item', it.danger && 'danger', it.disabled && 'off')
              .attrs({ 'data-testid': TESTID.menuItem, 'data-id': it.id })
              .attr('data-kbd', it.kbd || undefined)
              .attr('title', it.title || undefined)
              .children(
                it.icon ? iconView(h, own, it.icon, { color, size: 14 }) : null,
                it.sub ? h.span(it.label, sign(h, 'chevR', 9, ' margin-left: 5px;')) : h.span(it.label),
              ),
          });
        };
        return backdrop(h, 'dlg-menu-back')
          .on('mousedown', KitMenuMessage.Left(), { preventDefault: true })
          .on('contextmenu', KitMenuMessage.Left(), { preventDefault: true })
          .onMount(
            Surface({ enter: false }).pipe(
              Mount.map((say) => (say === 'esc' ? KitMenuMessage.Escaped() : KitMenuMessage.Left())),
            ),
          )
          .children(
            positioner(
              h.div.onMount(GiveBack()).children(
                popup(
                  h.div
                    .class('dlg-menu', 'pop')
                    // The kit lets presses through until its first frames are drawn: a quick one would reach the backdrop
                    // and close the menu.
                    .attr('style', 'pointer-events: auto')
                    .on('mousedown', () => undefined)
                    .on('contextmenu', () => undefined, { preventDefault: 'always' })
                    .on('click', () => undefined)
                    .onMount(Place({ x, y }))
                    .children(...items.map(entry)),
                ),
              ),
            ),
          );
      },
    });
  },
});
