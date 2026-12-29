// The context menu, the one of the program (docs/renderer-inventory.md S7: t666, t2081, t2143), on the kit of Effect. The
// parent draws it while it is open and closes it on `Closed`:
//   model.menu && Menu(h, { props: { x, y, items }, onEmit: { Closed: ({ id }) => Msg.ClosedMenu({ id }) } })
// `id` is the chosen item, or null: Esc (then `esc` too), a press outside, Tab, or another menu or dialog took its place.
// - The kit gives the keys, the roles and the item under the pointer or the key (D-099). It is its `Menu` and not its
//   `ContextMenu`: that one opens only by a right press on its own area, and here the parent gives the point.
// - Not of the kit: the layer over the window with `Surface` (Esc, one menu or dialog at a time, what waits by `whenFree`), a
//   press outside heard by that layer, so it does not go through to the page, and the place at the cursor.
// - The kit puts the focus into the menu, and gives it back only to a button of its own: `GiveBack` does that here.
import { Effect, Schema } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Menu as KitMenu } from 'effect/ui/kit';
import { GiveBack } from './give-back.ts';
import { OwnIcons, iconView } from './icons.ts';
import { Look } from './look.ts';
import { sign } from './sign.ts';
import { Surface, backdrop } from './surface.ts';
import { TESTID } from './testids.ts';
import { tone } from './tone.ts';

const MenuItem = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  icon: Schema.optionalKey(Schema.String),
  danger: Schema.optionalKey(Schema.Boolean),
  /** The hint of a key on the right ("F2"). */
  kbd: Schema.optionalKey(Schema.String),
  /** Grey, cannot be chosen (t2081). */
  disabled: Schema.optionalKey(Schema.Boolean),
  /** The tooltip of the item: a plugin says why an item is not available (History). */
  title: Schema.optionalKey(Schema.String),
  /** Another menu comes after it: the sign of that after the label. */
  sub: Schema.optionalKey(Schema.Boolean),
});
/** An item, the label of a group (t2143), or a line between items. */
export const MenuEntry = Schema.Union([MenuItem, Schema.Struct({ head: Schema.String }), Schema.Literal('-')]);
export type MenuEntry = typeof MenuEntry.Type;

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
/**
 * Where the menu stands: at the cursor; with no room on the right it opens to the left, with no room below upwards, as in
 * Windows; never nearer to the edge than `edge`. `origin` is its corner at the cursor: it grows from there.
 */
export const placeOf = (o: Box & { readonly vw: number; readonly vh: number; readonly edge: number }) => {
  const toLeft = o.x + o.width + 4 > o.vw;
  const up = o.y + o.height + 4 > o.vh;
  return {
    left: Math.max(o.edge, Math.min(toLeft ? o.x - o.width : o.x, o.vw - o.width - o.edge)),
    top: Math.max(o.edge, Math.min(up ? o.y - o.height : o.y, o.vh - o.height - o.edge)),
    origin: `${up ? 'bottom' : 'top'} ${toLeft ? 'right' : 'left'}`,
  };
};

/** Puts the menu at its point, before its first frame. */
export const Place = Mount.make('Place', { args: { x: Schema.Finite, y: Schema.Finite } }, (node: HTMLElement, at) =>
  Effect.sync(() => {
    // The padding of <body> is the frame of the project's colour (d196): the menu does not go under it.
    const edge = Math.max(4, parseFloat(getComputedStyle(document.body).paddingRight) || 0);
    const size = { width: node.offsetWidth, height: node.offsetHeight };
    const { left, top, origin } = placeOf({ ...at, ...size, vw: innerWidth, vh: innerHeight, edge });
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.transformOrigin = origin;
    return Component.noop;
  }),
);

const MenuMessage = UiSchema.TaggedEnum({ Chose: { id: Schema.String }, Left: {}, Escaped: {} });
export const MenuEvents = UiSchema.TaggedEnum({
  Closed: { id: Schema.NullOr(Schema.String), esc: Schema.optionalKey(Schema.Boolean) },
});

export const Menu = Html.component({
  name: 'Menu',
  props: Schema.Struct({ x: Schema.Finite, y: Schema.Finite, items: Schema.Array(MenuEntry) }),
  model: Schema.Null,
  message: MenuMessage,
  events: MenuEvents,
  reads: { look: Look, own: OwnIcons },
}).make({
  init: () => null,
  update: ($, message) =>
    MenuMessage.match(message, {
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
    // Where one item has the tick, the others leave the same room, so that the words line up.
    const ticks = items.some((it) => it !== '-' && 'icon' in it && it.icon === 'check');
    return KitMenu(h, {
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
        if (event._tag === 'Picked') return MenuMessage.Chose({ id: ids.get(event.value) ?? event.value });
        // Tab, or the focus taken from outside. The others are answered already: a choice by `Picked`, Esc by `Surface`,
        // a press outside by the backdrop.
        return event._tag === 'RequestedClose' && event.reason === 'focus-out' ? MenuMessage.Left() : undefined;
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
                it.icon
                  ? iconView(h, own, it.icon, { color, size: 14 })
                  : ticks
                    ? h.span.class('noicon').attr('aria-hidden', 'true')
                    : null,
                it.sub ? h.span(it.label, sign(h, 'chevR', 9, ' margin-left: 5px;')) : h.span(it.label),
              ),
          });
        };
        return backdrop(h, 'dlg-menu-back')
          .on('mousedown', MenuMessage.Left(), { preventDefault: true })
          .on('contextmenu', MenuMessage.Left(), { preventDefault: true })
          .onMount(
            Surface({ enter: false }).pipe(
              Mount.map((say) => (say === 'esc' ? MenuMessage.Escaped() : MenuMessage.Left())),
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
