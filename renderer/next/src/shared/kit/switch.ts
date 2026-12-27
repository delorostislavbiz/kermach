// A switch on the kit of Effect, for the check boxes of "Settings" (shared/settings/general.ts, plugins.ts, agents.ts), the
// window "Agents" and "New project". No page uses it yet.
//   h.label.class('chk').children(
//     KitSwitch(h, { props: { checked, attrs: { 'data-testid': testid } }, onEmit: { Changed: ({ checked }) => Msg.Took({ checked }) } }),
//     h.span('The words'))
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Switch } from 'effect/ui/kit';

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
    const { checked, disabled, kind, attrs = {} } = h.props;
    return Switch(h, {
      props: { checked, disabled },
      onToggle: (event) => KitSwitchMessage.Toggled(event),
      view: ({ root }) => root(h.button.class(kind)).attrs(attrs),
    });
  },
});
