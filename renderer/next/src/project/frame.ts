// The project window (docs/renderer-inventory.md P25, P37, P38), as far as S6 needs it: a pane with a terminal for each tab,
// one of them shown. The strip of the tabs, the menus and the columns come in S7.
// - The order of the start: the font, the settings, the measured place, the first list with `open` (once), then the list
//   as a query. A project without tabs asks no second list until something changes, as the legacy page.
// - A tab is attached when its terminal is open and has claimed the output (terminal/island.ts), whether it is shown or
//   not. Showing attaches nothing.
import { Layer, Option, Schema, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { EventHub } from '../adapter/events.ts';
import { TermStream } from '../adapter/term-stream.ts';
import { Journal, Revive, TermAttach, TermList, TermListAgain } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';
import { Look } from '../shared/look.ts';
import { Settings, SettingsRead } from '../shared/settings.ts';
import { TESTID } from '../shared/testids.ts';
import { Measured, TermArea } from '../terminal/area.ts';
import { Told, Xterm } from '../terminal/island.ts';
import { fontPx, themeOf } from '../terminal/options.ts';
import { listed, NO_TABS, refused, shown, Tabs } from './tabs.ts';

const Msg = UiSchema.TaggedEnum({
  Measured: { measured: Measured },
  /** The first list came: whether it has tabs. A list that failed has none. */
  Revived: { some: Schema.Boolean },
  /** Main says that the tabs changed. */
  Changed: {},
  Listed: {},
  ListFailed: { text: Schema.String },
  Opened: { sid: Schema.String, told: Told },
  Refused: { sid: Schema.String, text: Schema.String },
  /** `at`: when main asked (`performance.now()`). */
  Show: { sid: Schema.String, at: Schema.Finite },
  Done: {},
});
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };
/** The text of main's answer; for a call that never reached main, what failed. */
const textOf = (error: Parameters<typeof errorText>[0]): string => errorText(error) || String(error);
const say = (line: string) => Journal.make({ line });

const ProjectNoDeps = Html.component({
  name: 'Project',
  model: Schema.Struct({
    tabs: Tabs,
    /** When the page was asked for the tab on the screen; 0: it came there by itself. For the time of a switch (X3). */
    asked: Schema.Finite,
    /** The measured place; null until then. The first list is asked when it comes, so once. */
    measured: Schema.NullOr(Measured),
    /** The first list has answered; something changed since the page began; the query of the list is on. */
    revived: Schema.Boolean,
    changed: Schema.Boolean,
    listing: Schema.Boolean,
    /** The journal has the line on the first terminal. */
    said: Schema.Boolean,
  }),
  message: Msg,
  reads: { look: Look, settings: Settings, settingsRead: SettingsRead },
  queries: {
    list: {
      query: TermList,
      args: ($) => ($.model.listing ? {} : undefined),
      onChange: (result) =>
        AsyncResult.isFailure(result)
          ? Msg.ListFailed({
              text: Option.match(AsyncResult.error(result), { onNone: () => String(result.cause), onSome: textOf }),
            })
          : AsyncResult.isSuccess(result)
            ? Msg.Listed()
            : undefined,
    },
  },
}).make({
  init: () => ({
    tabs: NO_TABS,
    asked: 0,
    measured: null,
    revived: false,
    changed: false,
    listing: false,
    said: false,
  }),
  update: {
    Measured: ($, { measured }) =>
      $.model.measured
        ? $.model
        : $.evolve({ measured }).run(
            Revive.make({ cols: measured.cols, rows: measured.rows }).pipe(
              Command.match({
                onSuccess: (tabs) => Msg.Revived({ some: tabs.length > 0 }),
                onFailure: (error) => Msg.ListFailed({ text: textOf(error) }),
              }),
            ),
          ),
    Revived: ($, { some }) => $.evolve({ revived: true, listing: some || $.model.changed }),
    Changed: ($) => ($.model.listing ? $.model : $.evolve({ changed: true, listing: $.model.revived })),
    Listed: ($) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list)) return $.model;
      const tabs = listed($.model.tabs, list.value);
      return $.evolve({ tabs, asked: tabs.active === $.model.tabs.active ? $.model.asked : 0 });
    },
    ListFailed: ($, { text }) =>
      $.evolve({ revived: true, listing: $.model.listing || $.model.changed }).run(
        say(`список терминалов не получен: ${text}`),
      ),
    Opened: ($, { sid, told }) => {
      const { tabs, measured, said } = $.model;
      const { cols, rows } = told;
      const font = measured?.font ? 'да' : 'НЕТ';
      const pane = tabs.panes.find((p) => p.sid === sid);
      return $.evolve({ said: true }).run(
        ...(said
          ? []
          : [
              say(
                `шрифт из папки: ${font}; отрисовка: ${told.renderer}; unicode ${told.unicode}; размер ${cols}×${rows}`,
              ),
            ]),
        // A redraw (X12) is another attach, but not of a tab that waits for its start.
        ...(pane?.alive && !(told.what === 'redraw' && pane.connecting)
          ? [
              TermAttach.make({ sid, cols, rows }).pipe(
                Command.match({
                  onSuccess: () => Msg.Done(),
                  onFailure: (error) => Msg.Refused({ sid, text: textOf(error) }),
                }),
              ),
            ]
          : []),
      );
    },
    Refused: ($, { sid, text }) => $.evolve({ tabs: refused($.model.tabs, sid, text) }),
    Show: ($, { sid, at }) => {
      const tabs = shown($.model.tabs, sid);
      if (!tabs.wanted) return $.evolve({ tabs, asked: tabs.active === $.model.tabs.active ? $.model.asked : at });
      // It is not here yet: the list is asked, now or as soon as the first one has answered.
      return $.model.listing
        ? $.evolve({ tabs }).run(TermListAgain.make())
        : $.evolve({ tabs, changed: true, listing: $.model.revived });
    },
    Done: ($) => $.model,
  },
  subscriptions: () => [
    Subscription.make(
      'changed',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('term:changed'))).pipe(Stream.map(() => Msg.Changed())),
    ),
    Subscription.make(
      'show',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('term:show'))).pipe(
        Stream.map(({ sid }) => Msg.Show({ sid, at: performance.now() })),
      ),
    ),
  ],
  view: (h, model) => {
    const theme = themeOf(h.reads.look);
    const font = fontPx(h.reads.settings);
    const { panes, active } = model.tabs;
    return h.div.attr('data-testid', TESTID.projectRoot).children(
      h.div.id('main').children(
        h.div.id('center').children(
          h.div
            .id('panes')
            .onMount(
              TermArea({ ready: h.reads.settingsRead, font, theme }).pipe(
                Mount.map((measured) => Msg.Measured({ measured })),
              ),
            )
            .children(
              ...panes.map(({ sid, notice }) =>
                h.div
                  .key(sid)
                  .class('pane', sid === active && 'on')
                  .attrs({ 'data-sid': sid, 'data-testid': TESTID.projectPane })
                  .onMount(
                    Xterm({
                      sid,
                      font,
                      theme,
                      on: sid === active,
                      asked: sid === active ? model.asked : 0,
                      notice,
                    }).pipe(Mount.map((told) => Msg.Opened({ sid, told }))),
                  ),
              ),
            ),
        ),
      ),
    );
  },
});

/** The root of the project window. The stream of the terminals lives as long as the page, from before the first list. */
export const ProjectFrame = ProjectNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(Revive.layer, TermList.layer, TermListAgain.layer, TermAttach.layer, Journal.layer).pipe(
      Layer.provideMerge(TermStream.layer),
    ),
  ),
);
