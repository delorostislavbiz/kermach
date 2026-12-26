// A page with the parts on the kit over the fake bridge, for test/smoke/kit-menu.cjs: never part of the app
// (run-kit.cjs). A field of the model says what is open, as a screen does it. The check opens a part with the event
// `probe-open`, or by a right click; each answer is in `data-answers`. #term stands for the terminal: it writes down every
// key and press it gets. #other is another field of the page.
import { Effect, Layer, Schema } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Component, Mount, UiSchema } from 'effect/ui';
import { BrowserHost, Html, HtmlSubscription } from 'effect/ui/html';
import { makeFake } from './adapter/fake.ts';
import { pageLayer } from './mount.ts';
import { Confirm } from './shared/confirm.ts';
import { KitMenu } from './shared/kit/menu.ts';
import { lookAtom, lookWriter, type LookValue } from './shared/look.ts';
import { Menu, type MenuEntry } from './shared/menu.ts';
import { whenFree } from './shared/surface.ts';
// The rules of projects.html that the parts lean on (box-sizing, .bbtn, [hidden]).
import './projects/page.css';

const ITEMS: Record<'plain' | 'german' | 'field' | 'twins', readonly MenuEntry[]> = {
  plain: [
    { id: 'open', label: 'Open', icon: 'folder', kbd: 'Enter' },
    { id: 'confirm', label: 'Remove', icon: 'trash', danger: true },
    '-',
    { head: 'Group' },
    { id: 'off', label: 'Not now', icon: 'clock', disabled: true, title: 'Not in this look' },
    { id: 'color', label: 'Color', sub: true },
    { id: 'copy', label: 'Copy the path' },
  ],
  german: [
    {
      id: 'open',
      label: 'In einem neuen Fenster als eigenständiges Projekt öffnen',
      icon: 'folder',
      kbd: 'Strg+Umschalt+O',
    },
    { head: 'Zuletzt geöffnete Terminals im Hintergrund' },
    { id: 'keep', label: 'Terminal im Hintergrund weiterlaufen lassen', icon: 'clock', disabled: true },
    '-',
    { id: 'remove', label: 'Verknüpfung aus der Projektübersicht entfernen', icon: 'trash', danger: true },
  ],
  /** The page answers it with a field of its own, which takes the focus. */
  field: [{ id: 'field', label: 'Write a name' }],
  /** An item of a plugin that gave it no id has '' (shared/dialogs-host.ts). */
  twins: [
    { id: '', label: 'One', disabled: true },
    { id: '', label: 'Two' },
    { id: 'same', label: 'Three' },
    { id: 'same', label: 'Four' },
    { id: 'last', label: 'Last' },
  ],
};

const TakeFocus = Mount.make('TakeFocus', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.focus();
    return Component.noop;
  }),
);

const At = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  items: Schema.Literals(['plain', 'german', 'field', 'twins']),
});
const Asked = Schema.Struct({ part: Schema.Literals(['kit', 'second', 'old', 'confirm']), ...At.fields });
const Msg = UiSchema.TaggedEnum({
  Opened: Asked.fields,
  Answered: {
    part: Asked.fields.part,
    answer: Schema.String,
    next: Schema.NullOr(Schema.Literals(['confirm', 'field'])),
  },
  Pressed: { modal: Schema.Boolean },
  Reached: {},
  Ignored: {},
});
const Slot = Schema.NullOr(At);

const Probe = Html.component({
  name: 'Probe',
  model: Schema.Struct({
    kit: Slot,
    second: Slot,
    old: Slot,
    confirm: Slot,
    /** The field that an item opens. */
    field: Schema.Boolean,
    answers: Schema.Array(Schema.String),
    /** The presses a shortcut of the page would take. */
    keys: Schema.Finite,
    /** What came through a part to the element around it. */
    reached: Schema.Finite,
  }),
  message: Msg,
}).make({
  init: () => ({ kit: null, second: null, old: null, confirm: null, field: false, answers: [], keys: 0, reached: 0 }),
  update: ($, message) =>
    Msg.match(message, {
      Opened: ({ part, x, y, items }) => ({ ...$.model, [part]: { x, y, items } }),
      Answered: ({ part, answer, next }) => ({
        ...$.model,
        [part]: null,
        // An item of a menu opens a dialog or a field in the same update.
        ...(next === 'field' ? { field: true } : {}),
        ...(next === 'confirm' ? { confirm: { x: 0, y: 0, items: 'plain' as const } } : {}),
        answers: [...$.model.answers, `${part} ${answer}`],
      }),
      Pressed: ({ modal }) => (modal ? $.model : { ...$.model, keys: $.model.keys + 1 }),
      Reached: () => ({ ...$.model, reached: $.model.reached + 1 }),
      Ignored: () => $.model,
    }),
  subscriptions: () => [
    HtmlSubscription.onDocument('keydown', ({ modal }) => Msg.Pressed({ modal })),
    HtmlSubscription.onCustomEvent('probe-open', ({ detail }) =>
      Schema.is(Asked)(detail) ? Msg.Opened(detail) : Msg.Ignored(),
    ),
  ],
  view: (h, { kit, second, old, confirm, field, answers, keys, reached }) => {
    const menu = (part: 'kit' | 'second', at: typeof Slot.Type) =>
      at &&
      KitMenu(h, {
        key: part,
        props: { x: at.x, y: at.y, items: ITEMS[at.items] },
        onEmit: {
          Closed: ({ _tag, ...answer }) =>
            Msg.Answered({
              part,
              answer: JSON.stringify(answer),
              next: answer.id === 'confirm' || answer.id === 'field' ? answer.id : null,
            }),
        },
      });
    return h.div
      .attrs({
        id: 'area',
        'data-answers': JSON.stringify(answers),
        'data-keys': String(keys),
        'data-reached': String(reached),
        // The worst place for a part to be drawn in: cut and moved.
        style: 'position:fixed;inset:60px;overflow:hidden;transform:translateX(0)',
      })
      .on('contextmenu', ({ x, y }) => Msg.Opened({ part: 'kit', x, y, items: 'plain' }), { preventDefault: true })
      .on('click', Msg.Reached())
      .children(
        h.textarea.attrs({ id: 'term', style: 'position:absolute;inset:0 0 40px 0;width:100%;resize:none' }),
        h.input.attrs({ id: 'other', style: 'position:absolute;bottom:0;left:0' }),
        field && h.input.attrs({ id: 'opened', style: 'position:absolute;bottom:0;right:0' }).onMount(TakeFocus()),
        menu('kit', kit),
        menu('second', second),
        old &&
          Menu(h, {
            props: { x: old.x, y: old.y, items: ITEMS[old.items] },
            onEmit: {
              Closed: ({ _tag, ...answer }) =>
                Msg.Answered({ part: 'old', answer: JSON.stringify(answer), next: null }),
            },
          }),
        confirm &&
          Confirm(h, {
            props: { title: 'Remove?', text: 'One', note: 'Files stay', ok: 'Remove', danger: true },
            onEmit: { Closed: ({ yes }) => Msg.Answered({ part: 'confirm', answer: String(yes), next: null }) },
          }),
      );
  },
});

const root = document.getElementById('app');
if (root)
  Effect.runFork(
    Layer.launch(
      Layer.effectDiscard(
        Effect.gen(function* () {
          const registry = yield* AtomRegistry.AtomRegistry;
          yield* BrowserHost.mountEffect(Probe, {}, root);
          const write = lookWriter(document.documentElement);
          const got: string[] = [];
          const term = document.getElementById('term');
          for (const type of ['keydown', 'keypress', 'keyup', 'input', 'mousedown', 'mouseup'])
            term?.addEventListener(type, (e) => got.push(e instanceof KeyboardEvent ? `${type} ${e.key}` : type));
          Object.assign(window, {
            probe: {
              /** What #term got. */
              got,
              look: (look: LookValue) => {
                write(look);
                registry.set(lookAtom, look);
              },
              /** What the terminal does when its tab is shown: it asks for the focus. */
              askFocus: () => whenFree(document, () => term?.focus()),
            },
          });
          document.documentElement.setAttribute('data-ready', '');
        }),
      ).pipe(Layer.provide(pageLayer(makeFake({}).layer))),
    ),
  );
