// The project window (docs/renderer-inventory.md P25, P37, P38), as far as S6 needs it: a pane with a terminal for each tab,
// one of them shown. The strip of the tabs, the menus and the columns come in S7.
// - The order of the start: the font, the settings, the measured place, the first list with `open` (once), then the list
//   as a query. A project without tabs asks no second list until something changes, as the legacy page.
// - A tab is attached when its terminal is open and has claimed the output (terminal/island.ts), whether it is shown or
//   not. Showing attaches nothing.
// - A lost link: main connects again by itself and then says `term:changed`. Each tab of the new list is attached again;
//   the page does not ask for the link.
// - A tab that goes to the background leaves the page with its terminal. Coming back is a first attach: the snapshot has
//   all its history.
import { type Cause, Effect, Layer, Option, Queue, Schema, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { EventHub } from '../adapter/events.ts';
import { TermStream } from '../adapter/term-stream.ts';
import { Journal, Revive, TermAttach, TermList, TermListAgain } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { Look } from '../shared/look.ts';
import { Settings, SettingsRead } from '../shared/settings.ts';
import { TESTID } from '../shared/testids.ts';
import { Measured, TermArea } from '../terminal/area.ts';
import { TermBuffer } from '../terminal/buffer.ts';
import { Told, Xterm } from '../terminal/island.ts';
import { fontPx, themeOf } from '../terminal/options.ts';
import { exited, hidden, listed, lost, NO_TABS, refused, shown, Tabs, worded } from './tabs.ts';

const Msg = UiSchema.TaggedEnum({
  Measured: { measured: Measured },
  /** The first list came: whether it has tabs. A list that failed has none. */
  Revived: { some: Schema.Boolean },
  /** Main says that the tabs changed. */
  Changed: {},
  Listed: {},
  ListFailed: { text: Schema.String },
  Opened: { sid: Schema.String, told: Told },
  /** Main answered the attach with an error: the tab has no terminal. */
  Refused: { sid: Schema.String, text: Schema.String },
  /** The call of the attach failed, main said nothing: the tab lives on and can be asked for again (D-052). */
  Unheard: { sid: Schema.String, text: Schema.String },
  /** `at`: when main asked (`performance.now()`). */
  Show: { sid: Schema.String, at: Schema.Finite },
  Hide: { sid: Schema.String },
  /** The code may be null; it is written as it came, as the legacy page does. */
  Exited: { sid: Schema.String, code: Schema.NullOr(Schema.Finite), state: Schema.String },
  /** The link to the daemon is lost. */
  Lost: {},
  Done: {},
});
/** The text of main's answer; for a call that never reached main, what failed. */
const textOf = (error: Parameters<typeof errorText>[0]): string => errorText(error) || String(error);
/** An attach that did not come about: main answered with a text, or the call itself failed. */
const attachFailed = (sid: string, error: Parameters<typeof errorText>[0]) => {
  const text = errorText(error);
  return text
    ? Msg.Refused({ sid, text })
    : Msg.Unheard({ sid, text: error.message.replace(/^Error: /, '') || String(error) });
};
/** `term:lost`, from the stream of the terminals: a plain listener, never retried. */
const losses = Stream.callback<void, never, TermStream>((queue: Queue.Queue<void, Cause.Done>) =>
  Effect.gen(function* () {
    const stream = yield* TermStream;
    yield* Effect.acquireRelease(
      Effect.sync(() => stream.onLost(() => void Queue.offerUnsafe(queue, undefined))),
      (off) => Effect.sync(off),
    );
  }),
);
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
  reads: { lang: Lang, look: Look, settings: Settings, settingsRead: SettingsRead },
  queries: {
    list: {
      query: TermList,
      args: ($) => ($.model.listing ? {} : undefined),
      onChange: (result) => {
        // While the list is asked again the result is still the one before: no new list, and after a lost link it would
        // attach tabs the daemon does not have.
        if (result.waiting) return undefined;
        if (AsyncResult.isSuccess(result)) return Msg.Listed();
        if (!AsyncResult.isFailure(result)) return undefined;
        return Msg.ListFailed({
          text: Option.match(AsyncResult.error(result), { onNone: () => String(result.cause), onSome: textOf }),
        });
      },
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
      return $.evolve({
        said: true,
        ...(told.what === 'redraw' && pane?.alive && { tabs: worded(tabs, sid, '') }),
      }).run(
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
                  onFailure: (error) => attachFailed(sid, error),
                }),
              ),
            ]
          : []),
      );
    },
    Refused: ($, { sid, text }) => $.evolve({ tabs: refused($.model.tabs, sid, text) }),
    Unheard: ($, { sid, text }) => $.evolve({ tabs: worded($.model.tabs, sid, text) }),
    Show: ($, { sid, at }) => {
      const tabs = shown($.model.tabs, sid);
      if (!tabs.wanted) return $.evolve({ tabs, asked: tabs.active === $.model.tabs.active ? $.model.asked : at });
      // It is not here yet: the list is asked, now or as soon as the first one has answered.
      return $.model.listing
        ? $.evolve({ tabs }).run(TermListAgain.make())
        : $.evolve({ tabs, changed: true, listing: $.model.revived });
    },
    Hide: ($, { sid }) => {
      const tabs = hidden($.model.tabs, sid);
      // Nobody asked for the one that takes its place.
      const asked = tabs.active === $.model.tabs.active ? $.model.asked : 0;
      return tabs === $.model.tabs ? $.model : $.evolve({ tabs, asked }).run(TermListAgain.make());
    },
    Exited: ($, { sid, code, state }) => {
      const { t } = translator($.reads.lang);
      const title = $.model.tabs.panes.find((p) => p.sid === sid)?.title ?? '';
      const notice = t('page.zavershilsyaKod', '{title} exited, code {code}', { title, code: String(code) });
      return $.evolve({ tabs: exited($.model.tabs, sid, notice, state) });
    },
    Lost: ($) => {
      const { t } = translator($.reads.lang);
      const notice = t(
        'page.svyazSDemonomTerminalov',
        'connection to the terminal daemon lost — waiting for it to come back',
      );
      return $.evolve({ tabs: lost($.model.tabs, notice) });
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
    Subscription.make(
      'hide',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('term:hide'))).pipe(
        Stream.map(({ sid }) => Msg.Hide({ sid })),
      ),
    ),
    Subscription.make(
      'exit',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('term:exit'))).pipe(
        Stream.map(({ sid, code, state }) => Msg.Exited({ sid, code, state })),
      ),
    ),
    Subscription.make('lost', losses.pipe(Stream.map(() => Msg.Lost()))),
  ],
  view: (h, model) => {
    const theme = themeOf(h.reads.look);
    const font = fontPx(h.reads.settings);
    const { panes, active, background } = model.tabs;
    const tabs = panes.map(({ sid, kind, title, state }) => ({ sid, kind, title, state }));
    return h.div.attr('data-testid', TESTID.projectRoot).children(
      h.div
        .id('main')
        .onMount(TermBuffer({ tabs, hidden: background }))
        .children(
          h.div.id('center').children(
            h.div
              .id('panes')
              .onMount(
                TermArea({ ready: h.reads.settingsRead, font, theme }).pipe(
                  Mount.map((measured) => Msg.Measured({ measured })),
                ),
              )
              .children(
                ...panes.map(({ sid, notice, link }) =>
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
                        link,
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
