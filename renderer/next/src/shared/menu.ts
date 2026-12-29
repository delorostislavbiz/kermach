// The context menu, the one of the program (docs/renderer-inventory.md S7: t666, t2081, t2143), on the kit of Effect. The
// parent draws it while it is open and closes it on `Closed`:
//   model.menu && Menu(h, { props: { x, y, items }, onEmit: { Closed: ({ id }) => Msg.ClosedMenu({ id }) } })
// `id` is the chosen item, or null: Esc (then `esc` too), a press outside, Tab, or another menu or dialog took its place.
// - The kit gives the keys, the roles and the item under the pointer or the key (D-099). It is its `Menu` and not its
//   `ContextMenu`: that one opens only by a right press on its own area, and here the parent gives the point.
// - Not of the kit: the layer over the window with `Surface` (Esc, one menu or dialog at a time, what waits by `whenFree`), a
//   press outside heard by that layer, so it does not go through to the page, and the place at the cursor.
// - An item with `items` opens another menu beside it: by the pointer, by a press, Enter or →, and ← closes it. That menu
//   is of the kit too, in the top layer, so a menu that scrolls does not cut it. `Closed` says the item chosen in it.
// - With a `note` at one of the items the menu is a wide one, of a name and a line under it (docs/design/README.md, "Menu").
// - The kit puts the focus into the menu, and gives it back only to a button of its own: `GiveBack` does that here. The kit
//   takes the repeats of a held key for new presses; `GiveBack` keeps them from choosing an item.
import { Effect, Schema } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Menu as KitMenu } from 'effect/ui/kit';
import { GiveBack } from './give-back.ts';
import { logoOf, logoView } from './agents.ts';
import { LUCIDE } from './icons-data.ts';
import { OwnIcons, iconView, lucide } from './icons.ts';
import { Look } from './look.ts';
import { sign } from './sign.ts';
import { Surface, backdrop } from './surface.ts';
import { TESTID } from './testids.ts';
import { tone } from './tone.ts';

/** A drawing of Lucide the pages have (icons-data.ts). */
export const Lucide = Schema.Literals(Object.keys(LUCIDE) as (keyof typeof LUCIDE)[]);
const itemFields = {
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
  /** What it does, in a short line under its name. */
  note: Schema.optionalKey(Schema.String),
  /** Its icon as a drawing of Lucide, or the mark of an agent by the kind of its tab: they come before `icon`. */
  lucide: Schema.optionalKey(Lucide),
  agent: Schema.optionalKey(Schema.String),
  /** The icon and the note say a warning. */
  warn: Schema.optionalKey(Schema.Boolean),
  /** What it opens takes the focus itself, a while after the choice: until then the letters go nowhere. */
  leads: Schema.optionalKey(Schema.Boolean),
  testid: Schema.optionalKey(Schema.String),
};
const Head = Schema.Struct({ head: Schema.String });
const Line = Schema.Literal('-');
/** What stands in the menu beside an item. */
const SideEntry = Schema.Union([Schema.Struct(itemFields), Head, Line]);
const MenuItem = Schema.Struct({ ...itemFields, items: Schema.optionalKey(Schema.Array(SideEntry)) });
/** An item, the label of a group (t2143), or a line between items. */
export const MenuEntry = Schema.Union([MenuItem, Head, Line]);
export type MenuEntry = typeof MenuEntry.Type;
type Item = typeof MenuItem.Type;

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

/** The padding of <body> is the frame of the project's colour (d196): a menu does not go under it. */
const edgeNow = (): number => Math.max(4, parseFloat(getComputedStyle(document.body).paddingRight) || 0);
/** Between a menu and what it is open from. */
const GAP = 6;

/**
 * Where a menu under a button stands, from the top or from the bottom of the window: below it, or above it when only there
 * is room for all of it, or more of it. It is no higher than `max` and scrolls: it never covers its button.
 */
export const placeUnder = (o: { top: number; bottom: number; height: number; vh: number; edge: number }) => {
  const below = o.vh - o.edge - o.bottom - GAP;
  const above = o.top - GAP - o.edge;
  return o.height <= below || below >= above
    ? { top: o.bottom + GAP, max: below }
    : { bottom: o.vh - o.top + GAP, max: above };
};

/** Puts the menu under the button with this id, before its first frame. */
const PlaceUnder = Mount.make('PlaceUnder', { args: { id: Schema.String } }, (node: HTMLElement, { id }) =>
  Effect.sync(() => {
    const from = document.getElementById(id)?.getBoundingClientRect();
    if (!from) return Component.noop;
    const edge = edgeNow();
    const at = placeUnder({ top: from.top, bottom: from.bottom, height: node.offsetHeight, vh: innerHeight, edge });
    node.style.left = `${Math.max(edge, Math.min(from.left, innerWidth - node.offsetWidth - edge))}px`;
    node.style.maxHeight = `${at.max}px`;
    if (at.top !== undefined) node.style.top = `${at.top}px`;
    else node.style.bottom = `${at.bottom}px`;
    node.style.transformOrigin = at.top !== undefined ? 'top left' : 'bottom left';
    return Component.noop;
  }),
);

/** Puts the menu at its point, before its first frame. */
export const Place = Mount.make('Place', { args: { x: Schema.Finite, y: Schema.Finite } }, (node: HTMLElement, at) =>
  Effect.sync(() => {
    const edge = edgeNow();
    const size = { width: node.offsetWidth, height: node.offsetHeight };
    const { left, top, origin } = placeOf({ ...at, ...size, vw: innerWidth, vh: innerHeight, edge });
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.transformOrigin = origin;
    return Component.noop;
  }),
);

const MenuMessage = UiSchema.TaggedEnum({
  Chose: { id: Schema.String },
  Left: {},
  Escaped: {},
  /** The menu beside the item with this value opens or closes. */
  OpenedSide: { value: Schema.String },
  ClosedSide: { value: Schema.String },
});
export const MenuEvents = UiSchema.TaggedEnum({
  Closed: { id: Schema.NullOr(Schema.String), esc: Schema.optionalKey(Schema.Boolean) },
});

/**
 * The kit tells the items apart by their values, so a second item with the same id needs another one: a plugin may give
 * no ids, and they are all '' then.
 */
const valuesOf = (items: readonly MenuEntry[]) => {
  const ids = new Map<string, string>();
  const values = items.map((it) => {
    if (it === '-' || 'head' in it) return '';
    let value = it.id;
    while (ids.has(value)) value += "'";
    ids.set(value, it.id);
    return value;
  });
  const kit = items.flatMap((it, i) =>
    it === '-' || 'head' in it ? [] : [{ value: values[i] ?? it.id, label: it.label, disabled: it.disabled }],
  );
  return { ids, values, kit };
};

export const Menu = Html.component({
  name: 'Menu',
  props: Schema.Struct({
    /** The point it stands at, or the id of the button it stands under. */
    x: Schema.optionalKey(Schema.Finite),
    y: Schema.optionalKey(Schema.Finite),
    under: Schema.optionalKey(Schema.String),
    items: Schema.Array(MenuEntry),
    /** Opened by a key: its first item is chosen at once. */
    keys: Schema.optionalKey(Schema.Boolean),
    testid: Schema.optionalKey(Schema.String),
  }),
  /** The item whose menu beside it is open. */
  model: Schema.Struct({ side: Schema.NullOr(Schema.String) }),
  message: MenuMessage,
  events: MenuEvents,
  reads: { look: Look, own: OwnIcons },
}).make({
  init: () => ({ side: null }),
  update: ($, message) =>
    MenuMessage.match(message, {
      Chose: ({ id }) => $.emit(MenuEvents.Closed({ id })),
      Left: () => $.emit(MenuEvents.Closed({ id: null })),
      Escaped: () => $.emit(MenuEvents.Closed({ id: null, esc: true })),
      OpenedSide: ({ value }) => $.evolve({ side: value }),
      ClosedSide: ({ value }) => ($.model.side === value ? $.evolve({ side: null }) : $.model),
    }),
  view: (h, model) => {
    const { x = 0, y = 0, under, items, keys, testid } = h.props;
    const { look, own } = h.reads;
    const { ids, values, kit } = valuesOf(items);
    const isItem = (it: MenuEntry): it is Item => it !== '-' && !('head' in it);
    const rich = items.some((it) => isItem(it) && it.note !== undefined);
    const iconOf = (it: Item) => {
      const logo = it.agent === undefined ? undefined : logoOf(it.agent);
      if (logo)
        return h.span
          .class('logo')
          .attr('aria-hidden', 'true')
          .children(...logoView(h, logo));
      if (it.lucide) return lucide(h, it.lucide);
      if (!it.icon) return null;
      const color = it.danger ? tone(look, 'dangerHover', '#F46E70') : tone(look, 'muted', '#8D91A5');
      return iconView(h, own, it.icon, { color, size: rich ? 20 : 14 });
    };
    /** An item as it is drawn. `icons`: the words of an item without an icon stand after its place too. */
    const face = (it: Item, value: string, icons: boolean) => {
      const name = it.sub ? h.span(it.label, sign(h, 'chevR', 9, ' margin-left: 5px;')) : h.span(it.label);
      return h.div
        .key(value)
        .class('item', it.danger && 'danger', it.disabled && 'off', it.warn && 'warn')
        .attrs({ 'data-testid': it.testid ?? TESTID.menuItem, 'data-id': it.id })
        .attr('data-kbd', it.kbd || undefined)
        .attr('data-leads', it.leads ? '' : undefined)
        .attr('title', it.title || undefined)
        .children(
          iconOf(it) ?? (icons ? h.span.class('noicon').attr('aria-hidden', 'true') : null),
          rich ? h.span.class('words').children(name, it.note ? h.span.class('note').children(it.note) : null) : name,
          it.items ? lucide(h, 'chevron-right', 'ic to') : null,
        );
    };
    const hasIcon = (it: MenuEntry): boolean => isItem(it) && !!(it.icon || it.lucide || it.agent);
    /** The entries of a menu, with the items and the lines as the kit makes them for it. */
    const entries = <E>(
      list: readonly MenuEntry[],
      given: readonly string[],
      row: (it: Item, value: string, el: ReturnType<typeof face>) => E,
      line: (el: ReturnType<typeof face>) => E,
    ) => {
      // Where one item has the tick, the others leave the same room, so that the words line up; so do all with notes.
      const icons = list.some((it) => (rich ? hasIcon(it) : isItem(it) && it.icon === 'check'));
      return list.map((it, i) => {
        if (it === '-') return line(h.div.key(`-${i}`).class('sep'));
        if (!isItem(it)) return h.div.key(`-${i}`).class('ghead').children(it.head);
        const value = given[i] ?? it.id;
        return row(it, value, face(it, value, icons));
      });
    };
    return KitMenu(h, {
      props: {
        open: true,
        // No item is chosen until a key or the pointer chooses one, and the menu gets no focus ring.
        openMethod: keys ? 'keyboard' : 'mouse',
        // The layer over the window is the backdrop.
        topLayer: false,
        items: kit,
      },
      onEmit: (event) => {
        if (event._tag === 'Picked') return MenuMessage.Chose({ id: ids.get(event.value) ?? event.value });
        // Tab, or the focus taken from outside. The others are answered already: a choice by `Picked`, Esc by `Surface`,
        // a press outside by the backdrop.
        return event._tag === 'RequestedClose' && event.reason === 'focus-out' ? MenuMessage.Left() : undefined;
      },
      view: ({ positioner, popup, item, separator }) => {
        /** An item with the menu beside it. */
        const withSide = (value: string, element: ReturnType<typeof face>, list: readonly MenuEntry[]) => {
          const side = valuesOf(list);
          return KitMenu(h, {
            key: `side ${value}`,
            props: {
              open: model.side === value,
              items: side.kit,
              parentItem: value,
              topLayer: true,
              sideOffset: GAP + 7,
              alignOffset: -7,
              collisionPadding: 8,
              // No room on either side of the item in a narrow window: over the menu, and not past the edge.
              sticky: true,
            },
            onEmit: (event) =>
              event._tag === 'Picked'
                ? MenuMessage.Chose({ id: side.ids.get(event.value) ?? event.value })
                : event._tag === 'RequestedOpen'
                  ? MenuMessage.OpenedSide({ value })
                  : event._tag === 'RequestedClose'
                    ? MenuMessage.ClosedSide({ value })
                    : undefined,
            view: (kitSide) =>
              h.div
                .class('with-side')
                .children(
                  item({ value, element: kitSide.submenuTrigger(element) }),
                  kitSide
                    .positioner(h.div.class('dlg-menu-side'))
                    .children(
                      kitSide
                        .popup(h.div.class('dlg-menu', rich && 'rich').attr('style', 'pointer-events: auto'))
                        .children(
                          ...entries(
                            list,
                            side.values,
                            (_, v, el) => kitSide.item({ value: v, element: el }),
                            kitSide.separator,
                          ),
                        ),
                    ),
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
                    .class('dlg-menu', 'pop', rich && 'rich')
                    .attr('data-testid', testid)
                    // The kit lets presses through until its first frames are drawn: a quick one would reach the backdrop
                    // and close the menu.
                    .attr('style', 'pointer-events: auto')
                    .on('mousedown', () => undefined)
                    .on('contextmenu', () => undefined, { preventDefault: 'always' })
                    .on('click', () => undefined)
                    .onMount(under === undefined ? Place({ x, y }) : PlaceUnder({ id: under }))
                    .children(
                      ...entries(
                        items,
                        values,
                        (it, value, el) => (it.items ? withSide(value, el, it.items) : item({ value, element: el })),
                        separator,
                      ),
                    ),
                ),
              ),
            ),
          );
      },
    });
  },
});
