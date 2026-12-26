// The context menu on the kit of Effect: the same props, message and markup as shared/menu.ts, with the keys, the roles
// and the focus of a menu. No page uses it yet. The parent draws it while it is open and closes it on `Closed`:
//   model.menu && KitMenu(h, { props: { x, y, items }, onEmit: { Closed: ({ id }) => Msg.ClosedMenu({ id }) } })
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';
import { OwnIcons, iconView } from '../icons.ts';
import { Look } from '../look.ts';
import { MenuEntry, MenuEvents, Place } from '../menu.ts';
import { sign } from '../sign.ts';
import { backdrop } from '../surface.ts';
import { TESTID } from '../testids.ts';
import { tone } from '../tone.ts';

const KitMenuMessage = UiSchema.TaggedEnum({ Chose: { id: Schema.String }, Left: {} });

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
    }),
  view: (h) => {
    const { x, y, items } = h.props;
    const { look, own } = h.reads;
    return Menu(h, {
      props: {
        open: true,
        openMethod: 'mouse',
        topLayer: false,
        items: items.flatMap((it) => (it === '-' || 'head' in it ? [] : [{ value: it.id, label: it.label }])),
      },
      onEmit: (event) => {
        if (event._tag === 'Picked') return KitMenuMessage.Chose({ id: event.value });
        return event._tag === 'RequestedClose' ? KitMenuMessage.Left() : undefined;
      },
      view: ({ positioner, popup, item }) => {
        const entry = (it: MenuEntry, i: number) => {
          if (it === '-') return h.div.key(`-${i}`).class('sep');
          if ('head' in it) return h.div.key(`-${i}`).class('ghead').children(it.head);
          const color = it.danger ? tone(look, 'dangerHover', '#F46E70') : tone(look, 'muted', '#8D91A5');
          return item({
            value: it.id,
            element: h.div
              .key(it.id)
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
        return backdrop(h, 'dlg-menu-back').children(
          positioner(
            h.div.children(
              popup(
                h.div
                  .class('dlg-menu', 'pop')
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
