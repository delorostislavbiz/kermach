// A switch, on the kit of Effect: on or off, before its words or alone in a row:
//   h.label.class('chk').children(
//     Switch(h, { key, props: { on, attrs: { 'data-testid': testid } }, onEmit: { Changed: ({ on }) => Msg.Took({ on }) } }),
//     h.span('The words'))
// - The kit gives the role, the space bar and the press; the value is the page's, and is never kept here.
// - The style sheets paint a check box (`.k-switch`, `.dlg .chk input`): the button is bare, and the check box in it is a
//   picture. `inert`: no press, no focus and no screen reader comes to it.
// - Enter is not for the switch: it is for the dialog around it (`Enter`).
import { Effect, Schema } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Switch as KitSwitch } from 'effect/ui/kit';

/** Nothing of a button is seen; the outline of the focus is on the picture (ui-kermach.css). */
const BARE =
  'display:flex;flex:none;width:auto;height:auto;margin:0;padding:0;border:0;background:none;box-shadow:none;outline:0;cursor:pointer';

/**
 * Enter presses a button, and a dialog (`Surface`) leaves it to the button. It is taken before both and goes on from the
 * picture in the button: the dialog, and whoever listens around, get it as from a field.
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

const SwitchMessage = UiSchema.TaggedEnum({ Toggled: { on: Schema.Boolean } });
export const SwitchEvents = UiSchema.TaggedEnum({ Changed: { on: Schema.Boolean } });

export const Switch = Html.component({
  name: 'Switch',
  props: Schema.Struct({
    on: Schema.Boolean,
    /** The class of the picture for the CSS: k-switch, snd. */
    kind: Schema.optionalKey(Schema.String),
    /** The attributes of the switch: data-testid, data-id, title. */
    attrs: Schema.Record(Schema.String, Schema.String),
  }),
  model: Schema.Null,
  message: SwitchMessage,
  events: SwitchEvents,
}).make({
  init: () => null,
  update: ($, { on }) => $.emit(SwitchEvents.Changed({ on })),
  view: (h) => {
    const { on, kind, attrs } = h.props;
    return KitSwitch(h, {
      props: { checked: on },
      onToggle: ({ checked }) => SwitchMessage.Toggled({ on: checked }),
      view: ({ root }) =>
        root(h.button)
          .attrs({ ...attrs, style: BARE })
          .onMount(Enter())
          .children(h.input.class(kind).attrs({ type: 'checkbox', inert: '' }).checked(on)),
    });
  },
});
