// A page with the parts on the kit over the fake bridge, for test/smoke/kit-menu.cjs, kit-dialog.cjs, kit-select.cjs and
// kit-switch.cjs:
// never part of the app (run-kit.cjs). A field of the model says what is open, as a screen does it. The check opens a part with the event
// `probe-open`, or by a right click; each answer is in `data-answers`. #term stands for the terminal: it writes down every
// key and press it gets. #other is another field of the page. A list to choose from is drawn by the event `probe-select`, a
// switch by `probe-switch`.
import { Effect, Layer, Schema, Stream } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Component, Mount, Subscription, UiSchema, type View } from 'effect/ui';
import { BrowserHost, Html, HtmlSubscription } from 'effect/ui/html';
import { makeFake } from './adapter/fake.ts';
import { pageLayer } from './mount.ts';
import { asks, PluginAnswer } from './project/plugin-asks.ts';
import { Confirm } from './shared/confirm.ts';
import { Ask, pageDialogs } from './shared/dialogs-host.ts';
import { KitConfirm } from './shared/kit/confirm.ts';
import { KitMenu } from './shared/kit/menu.ts';
import { KitModal } from './shared/kit/modal.ts';
import { KitRename } from './shared/kit/rename.ts';
import { KitSelect, type SelectEntry } from './shared/kit/select.ts';
import { KitSwitch } from './shared/kit/switch.ts';
import { lookAtom, lookWriter, type LookValue } from './shared/look.ts';
import { Menu, type MenuEntry } from './shared/menu.ts';
import { Modal } from './shared/modal.ts';
import { Rename } from './shared/rename.ts';
import { SELECT } from './shared/settings/section.ts';
import { whenFree } from './shared/surface.ts';
// The rules of projects.html that the parts lean on (box-sizing, .bbtn, [hidden]).
import './projects/page.css';

const ITEMS: Record<'plain' | 'german' | 'field' | 'twins' | 'dialog', readonly MenuEntry[]> = {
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
  /** The page answers it with a dialog on the kit, in the same update. */
  dialog: [{ id: 'kitConfirm', label: 'Remove', icon: 'trash', danger: true }],
};

/** The dialogs of the program and those on the kit. `Plain` and `Later`: a frame with a body of the check's own (`framed`). */
const Dialogs = Schema.Literals([
  'oldConfirm',
  'kitConfirm',
  'oldRename',
  'kitRename',
  'oldPlain',
  'kitPlain',
  'oldLater',
  'kitLater',
]);
type Dialogs = typeof Dialogs.Type;
const CONFIRM = { title: 'Remove?', text: 'One', note: 'Files stay', ok: 'Remove', danger: true };
const RENAME = { value: 'One', icon: 'cpu', color: '#C87814' };

const SELECTS: Record<'plain' | 'long', readonly SelectEntry[]> = {
  plain: [
    // As "Same as a regular tab" of the credits (shared/settings/credits.ts).
    { value: '', label: 'Same as a tab' },
    {
      head: 'Group',
      items: [
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
        { value: 'off', label: 'Not now', disabled: true },
        { value: 'kitConfirm', label: 'Kit question' },
        { value: 'oldConfirm', label: 'Old question' },
      ],
    },
    { value: 'd', label: 'Delta' },
    { value: 'x', label: 'Beta two' },
  ],
  long: Array.from({ length: 80 }, (_, i) => ({
    value: `n${i}`,
    label: i % 10 ? `Number ${i}` : `Number ${i}, Verknüpfung aus der Projektübersicht entfernen und schließen`,
  })),
};
/** Where the list stands: on the page, or in a dialog of either kind, as in "Settings". `native`: the <select> of today. */
const ListAt = Schema.Struct({
  host: Schema.Literals(['page', 'old', 'kit']),
  items: Schema.Literals(['plain', 'long']),
  value: Schema.String,
  native: Schema.optionalKey(Schema.Boolean),
  disabled: Schema.optionalKey(Schema.Boolean),
  /** At the lower right corner of the window. */
  low: Schema.optionalKey(Schema.Boolean),
});
const AskedList = Schema.Struct({ list: Schema.NullOr(ListAt) });
/** A switch, on the page or in a dialog. `native`: the check box of today. */
const SwitchAt = Schema.Struct({
  host: ListAt.fields.host,
  checked: Schema.Boolean,
  native: Schema.optionalKey(Schema.Boolean),
  disabled: Schema.optionalKey(Schema.Boolean),
  /** The page writes the answer down and does not take the value: main has not said yes, or says no. */
  deaf: Schema.optionalKey(Schema.Boolean),
  /** Before its words, among the fields of a row ("Never"), or alone in the row of an agent (shared/settings/agents.ts). */
  row: Schema.Literals(['chk', 'never', 'agent']),
});
const AskedSwitch = Schema.Struct({ toggle: Schema.NullOr(SwitchAt) });

const TakeFocus = Mount.make('TakeFocus', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.focus();
    return Component.noop;
  }),
);

const At = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  items: Schema.Literals(['plain', 'german', 'field', 'twins', 'dialog']),
});
const Asked = Schema.Struct({ part: Schema.Literals(['kit', 'second', 'old', 'confirm']), ...At.fields });
const AskedDialog = Schema.Struct({ part: Dialogs });
const Msg = UiSchema.TaggedEnum({
  Opened: Asked.fields,
  Answered: {
    part: Asked.fields.part,
    answer: Schema.String,
    next: Schema.NullOr(Schema.Literals(['confirm', 'field', 'kitConfirm'])),
  },
  OpenedDialog: AskedDialog.fields,
  AnsweredDialog: { part: Dialogs, answer: Schema.String },
  /** The list to choose from, or none; what was chosen; what the dialog around it says. */
  ShowedList: AskedList.fields,
  Changed: { value: Schema.String },
  /** The switch, or none; what it says. */
  ShowedSwitch: AskedSwitch.fields,
  Toggled: { checked: Schema.Boolean },
  AnsweredHost: { answer: Schema.String },
  /** The tab with the dialogs has gone from the screen: they go with it, unanswered. */
  Dropped: {},
  /** The code of a plugin asks for a menu or a dialog, or its ask has ended. */
  PluginAsked: { ask: Schema.NullOr(Ask) },
  PluginAnswered: { ask: Schema.Finite, value: Schema.NullOr(Schema.String) },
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
    dialogs: Schema.Array(Dialogs),
    ask: Schema.NullOr(Ask),
    list: Schema.NullOr(ListAt),
    toggle: Schema.NullOr(SwitchAt),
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
  init: () => ({
    kit: null,
    second: null,
    old: null,
    confirm: null,
    dialogs: [],
    ask: null,
    list: null,
    toggle: null,
    field: false,
    answers: [],
    keys: 0,
    reached: 0,
  }),
  update: ($, message) =>
    Msg.match(message, {
      Opened: ({ part, x, y, items }) => ({ ...$.model, [part]: { x, y, items } }),
      Answered: ({ part, answer, next }) => ({
        ...$.model,
        [part]: null,
        // An item of a menu opens a dialog or a field in the same update.
        ...(next === 'field' ? { field: true } : {}),
        ...(next === 'confirm' ? { confirm: { x: 0, y: 0, items: 'plain' as const } } : {}),
        ...(next === 'kitConfirm' ? { dialogs: [...$.model.dialogs, next] } : {}),
        answers: [...$.model.answers, `${part} ${answer}`],
      }),
      OpenedDialog: ({ part }) => ({ ...$.model, dialogs: [...$.model.dialogs.filter((d) => d !== part), part] }),
      AnsweredDialog: ({ part, answer }) => ({
        ...$.model,
        dialogs: $.model.dialogs.filter((d) => d !== part),
        answers: [...$.model.answers, `${part} ${answer}`],
      }),
      Dropped: () => ({ ...$.model, dialogs: [], list: null, toggle: null }),
      ShowedList: ({ list }) => ({ ...$.model, list }),
      Changed: ({ value }) => ({
        ...$.model,
        list: $.model.list && { ...$.model.list, value },
        // A choice that is asked about first, in the same update.
        dialogs: Schema.is(Dialogs)(value) ? [...$.model.dialogs, value] : $.model.dialogs,
        answers: [...$.model.answers, `list ${value}`],
      }),
      ShowedSwitch: ({ toggle }) => ({ ...$.model, toggle }),
      Toggled: ({ checked }) => ({
        ...$.model,
        toggle: $.model.toggle && ($.model.toggle.deaf ? $.model.toggle : { ...$.model.toggle, checked }),
        answers: [...$.model.answers, `switch ${checked}`],
      }),
      AnsweredHost: ({ answer }) => ({
        ...$.model,
        list: answer === 'cancelled' ? null : $.model.list,
        toggle: answer === 'cancelled' ? null : $.model.toggle,
        answers: [...$.model.answers, `host ${answer}`],
      }),
      PluginAsked: ({ ask }) => ({ ...$.model, ask }),
      PluginAnswered: (answer) => $.run(PluginAnswer.make(answer)),
      Pressed: ({ modal }) => (modal ? $.model : { ...$.model, keys: $.model.keys + 1 }),
      Reached: () => ({ ...$.model, reached: $.model.reached + 1 }),
      Ignored: () => $.model,
    }),
  subscriptions: () => [
    HtmlSubscription.onDocument('keydown', ({ modal }) => Msg.Pressed({ modal })),
    HtmlSubscription.onCustomEvent('probe-open', ({ detail }) =>
      Schema.is(Asked)(detail)
        ? Msg.Opened(detail)
        : Schema.is(AskedDialog)(detail)
          ? Msg.OpenedDialog(detail)
          : Msg.Ignored(),
    ),
    HtmlSubscription.onCustomEvent('probe-select', ({ detail }) =>
      Schema.is(AskedList)(detail) ? Msg.ShowedList(detail) : Msg.Ignored(),
    ),
    HtmlSubscription.onCustomEvent('probe-switch', ({ detail }) =>
      Schema.is(AskedSwitch)(detail) ? Msg.ShowedSwitch(detail) : Msg.Ignored(),
    ),
    HtmlSubscription.onCustomEvent('probe-drop', () => Msg.Dropped()),
    Subscription.make('asks', asks.pipe(Stream.map((ask) => Msg.PluginAsked({ ask })))),
  ],
  view: (h, { kit, second, old, confirm, dialogs, ask, list, toggle, field, answers, keys, reached }) => {
    const dialog = (part: Dialogs) => {
      const say = (answer: string) => Msg.AnsweredDialog({ part, answer });
      const yes = { Closed: ({ yes: agreed }: { readonly yes: boolean }) => say(String(agreed)) };
      const named = { Closed: ({ name }: { readonly name: string | null }) => say(String(name)) };
      const framed = {
        key: part,
        props: { title: 'A frame', width: 400, enter: true },
        onEmit: { Cancelled: () => say('cancelled'), Entered: () => say('entered') },
        slots: {
          body: [
            h.div.class('btns').children(
              // What removes comes first, and nothing says that it must not have the focus.
              h.button.class('danger').attr('id', 'erase').on('click', say('erased')).children('Erase'),
              h.button.attrs({ id: 'off', disabled: '' }).children('Off'),
              h.button.attrs({ id: 'hidden', hidden: '' }).children('Hidden'),
            ),
            h.input
              .class('field')
              .attrs({ id: 'words', 'data-focus': part.endsWith('Later') ? '' : undefined })
              .value('abcd'),
            h.button.attr('id', 'keep').on('click', say('kept')).children('Keep'),
          ],
        },
      };
      switch (part) {
        case 'oldConfirm':
          return Confirm(h, { key: part, props: CONFIRM, onEmit: yes });
        case 'kitConfirm':
          return KitConfirm(h, { key: part, props: CONFIRM, onEmit: yes });
        case 'oldRename':
          return Rename(h, { key: part, props: RENAME, onEmit: named });
        case 'kitRename':
          return KitRename(h, { key: part, props: RENAME, onEmit: named });
        case 'oldPlain':
        case 'oldLater':
          return Modal(h, framed);
        default:
          return KitModal(h, framed);
      }
    };
    const listed = ({ host, items, value, native, disabled = false, low }: typeof ListAt.Type) => {
      const option = (it: { readonly value: string; readonly label: string; readonly disabled?: boolean }) =>
        h.option.key(it.value).attr('value', it.value).disabled(!!it.disabled).children(it.label);
      const row = (style: string) =>
        h.div
          .class('stepper')
          .attr('style', style)
          .children(
            native &&
              h.select
                .attrs({ id: 'native', style: SELECT })
                .disabled(disabled)
                .value(value)
                .on('change', (event) => Msg.Changed({ value: event.value }))
                .children(
                  ...SELECTS[items].map((it) =>
                    'head' in it ? h.optgroup.attr('label', it.head).children(...it.items.map(option)) : option(it),
                  ),
                ),
            !native &&
              KitSelect(h, {
                key: 'list',
                props: { value, items: SELECTS[items], disabled, label: 'A list', kind: 'tms', testid: 'list' },
                onEmit: { Changed: (event) => Msg.Changed({ value: event.value }) },
              }),
          );
      if (host === 'page')
        return row(`position:absolute;width:260px;display:flex;${low ? 'right:0;bottom:0' : 'left:100px;top:60px'}`);
      return within(host, row('margin:10px 0'));
    };
    const toggled = ({ host, checked, native, disabled = false, row }: typeof SwitchAt.Type) => {
      const kind = host === 'page' || row === 'agent' ? 'k-switch' : 'snd';
      const attrs = { id: 'switch', ...(row === 'agent' ? { title: 'An agent' } : {}) };
      const box = native
        ? h.input
            .class(kind)
            .attrs({ ...attrs, type: 'checkbox' })
            .checked(checked)
            .disabled(disabled)
            .on('change', (event) => Msg.Toggled({ checked: event.checked }))
        : KitSwitch(h, {
            key: 'switch',
            props: { checked, disabled, kind, attrs },
            onEmit: { Changed: (event) => Msg.Toggled({ checked: event.checked }) },
          });
      const words = h.span.attr('id', 'said').children('Words of a switch');
      const drawn =
        row === 'agent'
          ? h.div.class('agt').children(h.div.class('arow').children(box, h.span.class('txt').children('An agent')))
          : row === 'never'
            ? h.div.class('stepper').children(h.input, h.label.class('chk').children(box, words))
            : h.label.class('chk').children(box, words);
      // As a dialog does, it keeps the press from #area: a message of its own there would draw the check box of today with its
      // old value before the browser says the new one.
      if (host === 'page')
        return (
          h.div
            .attr('style', 'position:absolute;left:100px;top:60px')
            .on('click', () => undefined)
            // Enter in "New project" is heard by the page itself (projects/new-project.ts).
            .on('keydown', ({ key }) => (key === 'Enter' ? Msg.AnsweredHost({ answer: 'entered' }) : undefined))
            .children(drawn)
        );
      return within(host, drawn);
    };
    /** In a dialog of either kind, between a field and a button. */
    const within = <R>(host: 'old' | 'kit', drawn: View.Children<typeof Msg.Type, R>[number]) => {
      const framed = {
        key: 'host',
        props: { title: 'A frame', width: 400, enter: true },
        onEmit: {
          Cancelled: () => Msg.AnsweredHost({ answer: 'cancelled' }),
          Entered: () => Msg.AnsweredHost({ answer: 'entered' }),
        },
        slots: {
          body: [
            h.input.class('field').attr('id', 'words'),
            drawn,
            h.button
              .attr('id', 'keep')
              .on('click', Msg.AnsweredHost({ answer: 'kept' }))
              .children('Keep'),
          ],
        },
      };
      return host === 'old' ? Modal(h, framed) : KitModal(h, framed);
    };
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
              next: answer.id === 'confirm' || answer.id === 'field' || answer.id === 'kitConfirm' ? answer.id : null,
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
        list && listed(list),
        toggle && toggled(toggle),
        ...dialogs.map(dialog),
        // As the project window draws what a plugin asks for (project/frame.ts).
        ask?.kind === 'menu' &&
          KitMenu(h, {
            key: `ask ${ask.n}`,
            props: { x: ask.x, y: ask.y, items: ask.items },
            onEmit: { Closed: ({ id }) => Msg.PluginAnswered({ ask: ask.n, value: id }) },
          }),
        ask?.kind === 'rename' &&
          KitRename(h, {
            key: `ask ${ask.n}`,
            props: { value: ask.value, ...(ask.title === undefined ? {} : { title: ask.title }) },
            onEmit: { Closed: ({ name }) => Msg.PluginAnswered({ ask: ask.n, value: name }) },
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
          yield* BrowserHost.mountEffect(Probe.pipe(Component.provide(PluginAnswer.layer)), {}, root);
          const write = lookWriter(document.documentElement);
          const got: string[] = [];
          const term = document.getElementById('term');
          for (const type of ['keydown', 'keypress', 'keyup', 'input', 'mousedown', 'mouseup'])
            term?.addEventListener(type, (e) => got.push(e instanceof KeyboardEvent ? `${type} ${e.key}` : type));
          Object.assign(window, {
            probe: {
              /** What #term got. */
              got,
              /** `Dialogs` for the code of the plugins. */
              dialogs: pageDialogs,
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
