// A switch on the kit of Effect, for the check boxes of "Settings" (shared/settings/general.ts, plugins.ts, agents.ts), the
// window "Agents" and "New project". No page uses it yet.
//   h.label.class('chk').children(
//     KitSwitch(h, { props: { checked, attrs: { 'data-testid': testid } }, onEmit: { Changed: ({ checked }) => Msg.Took({ checked }) } }),
//     h.span('The words'))
// - The kit gives the role, the space bar and the press; the value is the page's, and is never kept here.
// - The style sheets paint a check box (`.k-switch`, `.dlg .chk input`) and have nothing for a button: the button is bare, and
//   the check box in it is a picture. `inert`: no press, no focus and no screen reader comes to it.
// - Enter is not for the switch, as today: it is the "yes" of the dialog around it (`Enter`).
import { Effect, Schema } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Switch } from 'effect/ui/kit';

/** Nothing of a button is seen but the outline of the focus, in the colour that a check box has. */
const BARE =
  'display:flex;flex:none;width:auto;height:auto;margin:0;padding:0;border:0;border-radius:10px;background:none;box-shadow:none;outline-color:var(--accent);outline-width:2px;outline-offset:3px';

/**
 * Enter presses a button, and a dialog (`Surface`) leaves it to the button. It is taken before both and goes on from the check
 * box in the button: the dialog, and whoever listens around, get it as they do today.
 */
const Enter = Mount.make('Enter', {}, (node: HTMLElement) =>
  Effect.gen(function* () {
    const signal = yield* Effect.abortSignal;
    const key = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Enter' || ev.target !== node) return;
      ev.preventDefault();
      ev.stopPropagation();
      node.querySelector('input')?.dispatchEvent(new KeyboardEvent(ev.type, ev));
    };
    node.ownerDocument.defaultView?.addEventListener('keydown', key, { capture: true, signal });
    return Component.noop;
  }),
);

const KitSwitchMessage = UiSchema.TaggedEnum({ Toggled: { checked: Schema.Boolean } });
export const KitSwitchEvents = UiSchema.TaggedEnum({ Changed: { checked: Schema.Boolean } });

export const KitSwitch = Html.component({
  name: 'KitSwitch',
  props: Schema.Struct({
    checked: Schema.Boolean,
    disabled: Schema.optionalKey(Schema.Boolean),
    /** The classes of the check box for the CSS: k-switch, snd, git. */
    kind: Schema.optionalKey(Schema.String),
    /** What else the check box has today: data-testid, data-id, title. */
    attrs: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  }),
  model: Schema.Null,
  message: KitSwitchMessage,
  events: KitSwitchEvents,
}).make({
  init: () => null,
  update: ($, { checked }) => $.emit(KitSwitchEvents.Changed({ checked })),
  view: (h) => {
    const { checked, disabled = false, kind, attrs = {} } = h.props;
    return Switch(h, {
      props: { checked, disabled },
      onToggle: (event) => KitSwitchMessage.Toggled(event),
      view: ({ root }) =>
        root(h.button)
          .attrs({ ...attrs, style: `${BARE};cursor:${disabled ? 'default' : 'pointer'}` })
          .onMount(Enter())
          .children(h.input.class(kind).attrs({ type: 'checkbox', inert: '' }).checked(checked).disabled(disabled)),
    });
  },
});
