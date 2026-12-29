// A page with the menu and the dialogs over the fake bridge, for test/smoke/dialogs-next.cjs: never part of the app
// (vite.probe.config.ts). One field of the model says what is open, as a screen does it. What each one answered is in
// `data-last`; `data-keys` counts the presses a shortcut of the page would take.
import { Effect, Layer, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { BrowserHost, Html, HtmlSubscription } from 'effect/ui/html';
import { makeFake } from './adapter/fake.ts';
import { pageLayer } from './mount.ts';
import { ColorIcon } from './shared/color-icon.ts';
import { Confirm } from './shared/confirm.ts';
import { rememberPresses } from './shared/give-back.ts';
import { Menu } from './shared/menu.ts';
import { Rename } from './shared/rename.ts';
// The rules of projects.html that the dialogs lean on (box-sizing, .bbtn, [hidden]).
import './projects/page.css';

const Msg = UiSchema.TaggedEnum({
  Asked: { x: Schema.Finite, y: Schema.Finite },
  /** The button was pressed, by the pointer or by a key. */
  Under: { byKey: Schema.Boolean },
  Chose: { id: Schema.NullOr(Schema.String) },
  Answered: { last: Schema.String },
  Pressed: { modal: Schema.Boolean },
  Reached: {},
});
const Open = Schema.Literals(['menu', 'under', 'rename', 'confirm', 'long', 'color']);
/** A question that names more files than the window has lines. */
const MANY = Array.from({ length: 200 }, (_, i) => `packages/service-number-${i}/config/.env`).join(', ');

const Probe = Html.component({
  name: 'Probe',
  model: Schema.Struct({
    open: Schema.NullOr(Open),
    x: Schema.Finite,
    y: Schema.Finite,
    byKey: Schema.Boolean,
    last: Schema.String,
    keys: Schema.Finite,
    /** What came through a menu or a dialog to the element around it. */
    reached: Schema.Finite,
  }),
  message: Msg,
}).make({
  init: () => ({ open: null, x: 0, y: 0, byKey: false, last: '', keys: 0, reached: 0 }),
  update: ($, message) =>
    Msg.match(message, {
      Asked: ({ x, y }) => ({ ...$.model, open: 'menu' as const, x, y }),
      Under: ({ byKey }) => ({ ...$.model, open: 'under' as const, byKey }),
      Chose: ({ id }) => ({ ...$.model, open: Schema.is(Open)(id) ? id : null, last: `menu:${id}` }),
      Answered: ({ last }) => ({ ...$.model, open: null, last }),
      Pressed: ({ modal }) => (modal ? $.model : { ...$.model, keys: $.model.keys + 1 }),
      Reached: () => ({ ...$.model, reached: $.model.reached + 1 }),
    }),
  subscriptions: () => [HtmlSubscription.onDocument('keydown', ({ modal }) => Msg.Pressed({ modal }))],
  view: (h, { open, x, y, byKey, last, keys, reached }) =>
    h.div
      .attrs({
        id: 'area',
        'data-last': last,
        'data-keys': String(keys),
        'data-reached': String(reached),
        // The worst place for a dialog to be drawn in: cut and moved.
        style: 'position:fixed;inset:60px;overflow:hidden;transform:translateX(0)',
      })
      .on('contextmenu', ({ x: cx, y: cy }) => Msg.Asked({ x: cx, y: cy }), { preventDefault: true })
      .on('click', Msg.Reached())
      .children(
        h.button
          .attrs({ id: 'ask', type: 'button', style: 'position:absolute;left:0;bottom:0' })
          .on('click', Msg.Chose({ id: 'confirm' }))
          .children('Remove'),
        h.button
          .id('from')
          .on('click', ({ clickCount }) => Msg.Under({ byKey: clickCount === 0 }))
          .on('keydown', ({ key }) => (key === 'ArrowDown' ? Msg.Under({ byKey: true }) : undefined), {
            preventDefault: true,
          })
          .children('Open'),
        open === 'under'
          ? Menu(h, {
              props: {
                under: 'from',
                keys: byKey,
                items: [
                  { id: 'first', label: 'First', note: 'What it does', lucide: 'bot' },
                  {
                    id: 'more',
                    label: 'More',
                    items: [
                      { id: 'inner', label: 'Inner', note: 'Beside the menu', leads: true },
                      { id: 'other', label: 'Other' },
                    ],
                  },
                  { id: 'last', label: 'Last' },
                ],
              },
              onEmit: { Closed: ({ id }) => Msg.Chose({ id }) },
            })
          : null,
        open === 'menu'
          ? Menu(h, {
              props: {
                x,
                y,
                items: [
                  { id: 'rename', label: 'Rename', icon: 'pencil', kbd: 'F2' },
                  { id: 'confirm', label: 'Remove', icon: 'trash', danger: true },
                  '-',
                  { head: 'Group' },
                  { id: 'off', label: 'Not now', disabled: true },
                  { id: 'color', label: 'Color' },
                  { id: 'long', label: 'Copy' },
                ],
              },
              onEmit: { Closed: ({ id }) => Msg.Chose({ id }) },
            })
          : null,
        open === 'rename'
          ? Rename(h, {
              props: { value: 'One', icon: 'cpu', color: '#C87814' },
              onEmit: { Closed: ({ name }) => Msg.Answered({ last: `rename:${name}` }) },
            })
          : null,
        open === 'confirm'
          ? Confirm(h, {
              props: { title: 'Remove?', text: 'One', note: 'Files stay', ok: 'Remove', danger: true },
              onEmit: { Closed: ({ yes }) => Msg.Answered({ last: `confirm:${yes}` }) },
            })
          : null,
        open === 'long'
          ? Confirm(h, {
              props: { title: 'The copy is made', text: MANY, note: 'Files stay', ok: 'Open the copy' },
              onEmit: { Closed: ({ yes }) => Msg.Answered({ last: `long:${yes}` }) },
            })
          : null,
        open === 'color'
          ? ColorIcon(h, {
              props: { name: 'One', sub: 'D:/one', color: '#C87814', icon: 'cpu', image: '' },
              onEmit: { Closed: ({ look }) => Msg.Answered({ last: `color:${JSON.stringify(look)}` }) },
            })
          : null,
      ),
});

const ICON = { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle cx="4" cy="4" r="4"/>' };
const fake = makeFake({
  'tabIcons:add': () => ({ id: ICON.id, list: [ICON] }),
  'tabIcons:remove': () => ({ list: [] }),
});
// As the shell of every page does (shared/shell.ts): a press on the area takes the focus before the menu comes.
rememberPresses(document);
const root = document.getElementById('app');
if (root)
  Effect.runFork(
    Layer.launch(
      Layer.effectDiscard(
        Effect.gen(function* () {
          yield* BrowserHost.mountEffect(Probe, {}, root);
          document.documentElement.setAttribute('data-ready', '');
        }),
      ).pipe(Layer.provide(pageLayer(fake.layer))),
    ),
  );
