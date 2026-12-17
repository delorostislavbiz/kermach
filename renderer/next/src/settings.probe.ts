// The new window "Settings" on a page of its own, for test/smoke/settings-next.cjs: until the header has its button (S5
// PR 7) no page of the program opens it. It is opened as a screen opens it: one field of the model. As in the legacy
// window, "Manage…" and "Add an agent…" take "Settings" away and open the window of the agents in its place.
import { Effect, Layer, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { BrowserHost, Html } from 'effect/ui/html';
import { pageLayer } from './mount.ts';
import { fake, ready } from './settings-probe-main.ts';
import { AgentsDialog } from './shared/agents-dialog.ts';
import { SettingsWindow } from './shared/settings/dialog.ts';
import { startShell } from './shared/shell.ts';

const Msg = UiSchema.TaggedEnum({ Closed: {}, OpenedAgents: { focus: Schema.String } });
const Probe = Html.component({
  name: 'Probe',
  /** What is open: the settings, the agents (with the row to show), or none. */
  model: Schema.Struct({ settings: Schema.Boolean, agents: Schema.NullOr(Schema.String) }),
  message: Msg,
}).make({
  init: () => ({ settings: true, agents: null }),
  update: ($, message) =>
    Msg.match(message, {
      Closed: () => ({ settings: false, agents: null }),
      OpenedAgents: ({ focus }) => ({ settings: false, agents: focus }),
    }),
  view: (h, { settings, agents }) =>
    h.div(
      settings &&
        SettingsWindow(h, {
          onEmit: { Closed: () => Msg.Closed(), OpenAgents: ({ focus }) => Msg.OpenedAgents({ focus }) },
        }),
      agents !== null && AgentsDialog(h, { props: { focus: agents }, onEmit: { Closed: () => Msg.Closed() } }),
    ),
});

const root = document.getElementById('app');
if (root)
  Effect.runFork(
    Layer.launch(
      Layer.effectDiscard(
        Effect.gen(function* () {
          yield* startShell('Projects');
          yield* BrowserHost.mountEffect(Probe, {}, root);
          ready();
        }),
      ).pipe(Layer.provide(pageLayer(fake.layer))),
    ),
  );
