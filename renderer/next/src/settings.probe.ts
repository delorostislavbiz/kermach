// The new window "Settings" on a page of its own, for test/smoke/settings-next.cjs: until the header has its button (S5
// PR 7) no page of the program opens it. It is opened as a screen opens it: one field of the model.
import { Effect, Layer, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { BrowserHost, Html } from 'effect/ui/html';
import { pageLayer } from './mount.ts';
import { fake, ready } from './settings-probe-main.ts';
import { SettingsWindow } from './shared/settings/dialog.ts';
import { startShell } from './shared/shell.ts';

const Msg = UiSchema.TaggedEnum({ Closed: {} });
const Probe = Html.component({
  name: 'Probe',
  model: Schema.Struct({ settings: Schema.Boolean }),
  message: Msg,
}).make({
  init: () => ({ settings: true }),
  update: () => ({ settings: false }),
  view: (h, { settings }) => h.div(settings && SettingsWindow(h, { onEmit: { Closed: () => Msg.Closed() } })),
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
