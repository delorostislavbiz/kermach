// The project window (docs/renderer-inventory.md P25, P37, P38, P39): the frame of renderer/index.html and a pane with a
// terminal for each tab, one of them shown. The parts of the frame are in their own files: the title (header.ts), the left
// panel (side.ts) with the list of the tabs (tab-list.ts), the row above the terminals (tabrow.ts) with the strip
// (strip.ts), the menu "+" (plus.ts) and the empty window (empty.ts). What they do comes with the requests of S7; the root
// holds the terminals, the dialogs and what the parts tell it.
// - A new tab (P29, create.ts) is on the screen at once. One that main refuses, and a first list that main refuses, get
//   an "Error" tab of the page (P26). A first list without tabs asks main for KERMACH_AUTOSTART, then the empty window
//   shows (P27).
// - The ids, the classes and the order of the markup are those of the legacy page: its style sheets, the plugins and main
//   (`#bottom`, `#right`, `#sideFoot`, `[data-sid]`) know the window by them. All the panes stay in #panes and are never
//   moved (P25): #empty, which is there too, has a key of its own.
// - The order of the start: the font, the settings, the measured place, the first list with `open` (once), then the list
//   as a query. A project without tabs asks no second list until something changes, as the legacy page.
// - A tab is attached when its terminal is open and has claimed the output (terminal/island.ts), whether it is shown or
//   not. Showing attaches nothing.
// - A lost link: main connects again by itself and then says `term:changed`. Each tab of the new list is attached again;
//   the page does not ask for the link.
// - A tab that goes to the background leaves the page with its terminal. Coming back is a first attach: the snapshot has
//   all its history.
import { type Cause, Effect, Layer, Option, Queue, Schema, Stream } from 'effect';
import { AsyncResult, Atom } from 'effect/reactivity';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { EventHub } from '../adapter/events.ts';
import { System } from '../adapter/system.ts';
import { TermStream } from '../adapter/term-stream.ts';
import { AppAutostart } from '../adapter/app.ts';
import { Journal, Revive, Tab, TermAttach, TermList, TermListAgain } from '../adapter/terminals.ts';
import { AgentsDialog } from '../shared/agents-dialog.ts';
import { Confirm } from '../shared/confirm.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { isMac } from '../shared/keys.ts';
import { OwnIcons } from '../shared/icons.ts';
import { Look } from '../shared/look.ts';
import { Menu } from '../shared/menu.ts';
import { Settings, settingsAtom, SettingsChange, SettingsRead, termFontPatch, zoomPatch } from '../shared/settings.ts';
import { SettingsWindow } from '../shared/settings/dialog.ts';
import { TESTID } from '../shared/testids.ts';
import { zoomKeys } from '../shared/zoom-keys.ts';
import { Measured, TermArea } from '../terminal/area.ts';
import { TermBuffer } from '../terminal/buffer.ts';
import { Claimed, type Told, Xterm } from '../terminal/island.ts';
import { TabKey } from '../terminal/keys.ts';
import { Chosen, LinkMenu, linkHint, linkMenu } from '../terminal/open-link.ts';
import { fontPx, themeOf } from '../terminal/options.ts';
import { Answer } from '../terminal/paste.ts';
import { created, errorSid, failedTab, Launch, launchOf, NewTab } from './create.ts';
import { empty } from './empty.ts';
import { ProjectHeader } from './header.ts';
import { ProjectHistory } from './history.ts';
import { PlusAt, PlusMenu } from './plus.ts';
import { side } from './side.ts';
import { TabAct } from './tab-act.ts';
import { TabMore, tabrow } from './tabrow.ts';
import { frameColor } from './tab-list.ts';
import {
  changed,
  closed,
  closing,
  exited,
  hidden,
  inStrip,
  kept,
  listed,
  lost,
  NO_TABS,
  refused,
  shown,
  Tabs,
  worded,
} from './tabs.ts';

/** What a click on a tab of the strip or a row of the list says. */
const acts = {
  pick: (sid: string) => Msg.ClickedTab({ sid, at: performance.now() }),
  close: (sid: string) => Msg.AskedClose({ sid }),
  menu: (sid: string, x: number, y: number) => Msg.AskedTabMenu({ sid, x, y }),
};

/** A menu of a tab or a press of its cross, until it ends (tab-act.ts); `n` tells one from the next. */
const Acting = Schema.Struct({
  n: Schema.Finite,
  sid: Schema.String,
  start: Schema.Literals(['menu', 'close']),
  x: Schema.Finite,
  y: Schema.Finite,
  /** It came from "…", which stays pressed until it ends. */
  more: Schema.Boolean,
});
const Fields = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String),
});

/** The menu of a link in the terminal `sid`, at a point of the window. */
const MenuOf = { sid: Schema.String, id: Schema.Finite, menu: LinkMenu, x: Schema.Finite, y: Schema.Finite };

const Msg = UiSchema.TaggedEnum({
  Measured: { measured: Measured },
  /** The first list came: whether it has tabs. A list that failed has none. */
  Revived: { some: Schema.Boolean },
  /** Main says that the tabs changed. */
  Changed: {},
  Listed: {},
  ListFailed: { text: Schema.String },
  /** The first list failed: the window has an "Error" tab with this sid (P26). */
  FirstFailed: { text: Schema.String, sid: Schema.String },
  /** What KERMACH_AUTOSTART opens in a window without tabs; '' nothing. */
  Autostarted: { kind: Schema.String },
  /** "+", "+ New tab" or "More ›" was pressed; the menu "+" is left, with Esc or not. */
  PressedPlus: { at: Schema.Literals(['plus', 'newTab', 'more']) },
  LeftPlus: { esc: Schema.Boolean },
  /** An item of the menu "+", a button of the empty window or of the left panel. */
  Picked: { id: Schema.String },
  /** A new tab came, or main refused it; `first`: the one of KERMACH_AUTOSTART, after which the window is ready. */
  Created: { tab: Tab, first: Schema.Boolean },
  CreateFailed: { kind: Schema.String, text: Schema.String, sid: Schema.String, first: Schema.Boolean },
  /** "Turn on change history" of the menu "+", for this project, and its end. */
  OpenedHistory: { id: Schema.String, name: Schema.String },
  ClosedHistory: {},
  Opened: { sid: Schema.String, told: Claimed },
  /** A key of the tabs, pressed in a terminal. */
  PressedTab: { sid: Schema.String, key: TabKey, shift: Schema.Boolean },
  /** A terminal asks whether to paste this many lines, and the person's answer. */
  Asked: { sid: Schema.String, id: Schema.Finite, lines: Schema.Finite },
  Answered: { yes: Schema.Boolean },
  /** A link was clicked whose menu the page shows, and the person's choice: null when the menu was left. */
  AskedMenu: MenuOf,
  Chose: { id: Schema.Finite, pick: Schema.NullOr(Schema.String) },
  Zoomed: { dir: Schema.Literals([1, -1, 0]), terminal: Schema.Boolean },
  /** Main answered the attach with an error: the tab has no terminal. */
  Refused: { sid: Schema.String, text: Schema.String },
  /** The call of the attach failed, main said nothing: the tab lives on and can be asked for again (D-052). */
  Unheard: { sid: Schema.String, text: Schema.String },
  /** `at`: when main asked (`performance.now()`). */
  Show: { sid: Schema.String, at: Schema.Finite },
  /** The person clicked a tab or a row (P16), at that time; or its cross. */
  ClickedTab: { sid: Schema.String, at: Schema.Finite },
  AskedClose: { sid: Schema.String },
  /** A right click on a tab or a row (P17); "…" was pressed, and where it is. */
  AskedTabMenu: { sid: Schema.String, x: Schema.Finite, y: Schema.Finite },
  PressedMore: {},
  MoreAt: { x: Schema.Finite, y: Schema.Finite },
  /** A menu was left: the terminal on the screen gets the focus back. */
  Refocus: {},
  /** What came of a menu of a tab or of its cross (tab-act.ts `TabActEvents`). */
  ActEnded: { n: Schema.Finite, focus: Schema.Boolean },
  ActLooked: { sid: Schema.String, fields: Fields },
  ActWorded: { sid: Schema.String, text: Schema.String },
  ActClosing: { sid: Schema.String },
  ActKept: { sid: Schema.String, text: Schema.String },
  ActDropped: { sid: Schema.String },
  ActWarmed: { sid: Schema.String, on: Schema.Boolean },
  ActCtxSet: { sid: Schema.String, value: Schema.String },
  ActConnecting: { sid: Schema.String, on: Schema.Boolean },
  Hide: { sid: Schema.String },
  /** The code may be null; it is written as it came, as the legacy page does. */
  Exited: { sid: Schema.String, code: Schema.NullOr(Schema.Finite), state: Schema.String },
  /** The link to the daemon is lost. */
  Lost: {},
  /** "Settings" at the bottom of the left panel (P5), and the window of the agents it leads to. */
  OpenedSettings: {},
  ClosedSettings: {},
  OpenedAgents: { focus: Schema.String },
  ClosedAgents: {},
  Done: {},
});
/** The messages of the root, for the `Case`s (frame.cases.ts). */
export const ProjectMessage = Msg;
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };
/** The text of main's answer; for a call that never reached main, what failed. */
const textOf = (error: Parameters<typeof errorText>[0]): string => errorText(error) || String(error);
/** The keys of the zoom. Until the settings are read they are not the page's, as on the legacy page. */
const zooms = Atom.toStream(settingsAtom).pipe(
  Stream.filter((settings) => settings !== null),
  Stream.take(1),
  Stream.flatMap(() => zoomKeys(isMac())),
);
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
/** What a new tab is made with: the font and the colours of the page, and the first measure of the area. */
const pageOf = ($: {
  readonly reads: { readonly look: Parameters<typeof themeOf>[0]; readonly settings: Parameters<typeof fontPx>[0] };
  readonly model: { readonly measured: Measured | null };
}) => ({ font: fontPx($.reads.settings), theme: themeOf($.reads.look), measured: $.model.measured });
/**
 * A new tab of the kind of `launch`, with the font and the colours of the page and the first measure of the area. The
 * sid of an "Error" tab is made where the refusal is heard.
 */
const create = (
  page: { readonly font: number; readonly theme: Record<string, string>; readonly measured: Measured | null },
  launch: Launch,
  first: boolean,
) =>
  NewTab.make({
    launch,
    font: page.font,
    theme: page.theme,
    cols: page.measured?.cols ?? 80,
    rows: page.measured?.rows ?? 24,
  }).pipe(
    Command.match({
      onSuccess: (tab) => Msg.Created({ tab, first }),
      onFailure: (error) => Msg.CreateFailed({ kind: launch.kind, text: textOf(error), sid: errorSid(), first }),
    }),
  );
/** What the terminal of a tab tells the page. */
const heard = (sid: string, told: Told) =>
  told.what === 'tab'
    ? Msg.PressedTab({ sid, key: told.key, shift: told.shift })
    : told.what === 'ask'
      ? Msg.Asked({ sid, id: told.id, lines: told.lines })
      : told.what === 'menu'
        ? Msg.AskedMenu({ sid, id: told.id, menu: told.menu, x: told.x, y: told.y })
        : Msg.Opened({ sid, told });

/** A new menu of a tab or press of its cross. A tab that is not here any more has none. */
const act = (
  $: {
    readonly model: { readonly tabs: Tabs; readonly acting: ReadonlyArray<typeof Acting.Type>; readonly acts: number };
  },
  sid: string,
  start: 'menu' | 'close',
  x: number,
  y: number,
  more: boolean,
) => {
  const { tabs, acting, acts: n } = $.model;
  return tabs.panes.some((p) => p.sid === sid)
    ? { acting: [...acting, { n, sid, start, x, y, more }], acts: n + 1 }
    : null;
};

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
    /** The question about a paste that is on the page: one for the window, as any dialog. */
    asking: Schema.NullOr(Schema.Struct({ sid: Schema.String, id: Schema.Finite, lines: Schema.Finite })),
    /** The last answer to each terminal. */
    answers: Schema.Record(Schema.String, Answer),
    /** The menu of a link that is on the page, and the last choice for each terminal. */
    menu: Schema.NullOr(Schema.Struct(MenuOf)),
    chosen: Schema.Record(Schema.String, Chosen),
    /** The dialog "Settings" is open; the window of the agents is open, with what it shows first. */
    settings: Schema.Boolean,
    agents: Schema.NullOr(Schema.String),
    /** Where the menu "+" is open from, null closed. */
    plus: PlusAt,
    /** The first list and its KERMACH_AUTOSTART are done: a window without tabs shows the empty window then. */
    ready: Schema.Boolean,
    /** The words of each "Error" tab, written in red in its terminal. */
    failures: Schema.Record(Schema.String, Schema.String),
    /** "Turn on change history" is under way. */
    history: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
    /** Another number gives the focus back to the terminal on the screen. */
    focus: Schema.Finite,
    /** The menus of tabs and the closes under way; the number of the next one. */
    acting: Schema.Array(Acting),
    acts: Schema.Finite,
  }),
  message: Msg,
  reads: { lang: Lang, look: Look, settings: Settings, settingsRead: SettingsRead, own: OwnIcons },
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
    asking: null,
    answers: {},
    menu: null,
    chosen: {},
    settings: false,
    agents: null,
    plus: null,
    ready: false,
    failures: {},
    history: null,
    focus: 0,
    acting: [],
    acts: 0,
  }),
  update: {
    Measured: ($, { measured }) =>
      $.model.measured
        ? $.model
        : $.evolve({ measured }).run(
            Revive.make({ cols: measured.cols, rows: measured.rows }).pipe(
              Command.match({
                onSuccess: (tabs) => Msg.Revived({ some: tabs.length > 0 }),
                // Main's answer `{ error }` gets an "Error" tab; a call that failed is told in the journal, as a later
                // list (the legacy page has no `try` there and draws nothing). The sid is made where the failure is
                // heard: `update` makes no time.
                onFailure: (error) =>
                  errorText(error)
                    ? Msg.FirstFailed({ text: errorText(error), sid: errorSid() })
                    : Msg.ListFailed({ text: textOf(error) }),
              }),
            ),
          ),
    Revived: ($, { some }) => {
      // With tabs the window is ready when their list has come (the legacy `await sync()` before `listed`).
      const next = $.evolve({ revived: true, listing: some || $.model.changed });
      // A call that fails opens nothing, as the legacy `.catch(() => '')`.
      return some
        ? next
        : next.run(
            AppAutostart.make().pipe(
              Command.match({
                onSuccess: (kind) => Msg.Autostarted({ kind: typeof kind === 'string' ? kind : '' }),
                onFailure: () => Msg.Autostarted({ kind: '' }),
              }),
            ),
          );
    },
    Autostarted: ($, { kind }) => (kind ? $.run(create(pageOf($), { kind }, true)) : $.evolve({ ready: true })),
    FirstFailed: ($, { text, sid }) => {
      const { t } = translator($.reads.lang);
      return $.evolve({
        revived: true,
        listing: $.model.listing || $.model.changed,
        ready: true,
        tabs: failedTab($.model.tabs, sid, t('page.oshibka', 'Error')),
        failures: { ...$.model.failures, [sid]: text },
      });
    },
    PressedPlus: ($, { at }) => $.evolve({ plus: $.model.plus === at ? null : at }),
    LeftPlus: ($, { esc }) => $.evolve({ plus: null, focus: $.model.focus + (esc ? 1 : 0) }),
    Picked: ($, { id }) => {
      const launch = launchOf(id);
      const closed = $.evolve({ plus: null });
      return launch ? closed.run(create(pageOf($), launch, false)) : closed;
    },
    Created: ($, { tab, first }) =>
      $.evolve({ tabs: created($.model.tabs, tab), asked: 0, ready: $.model.ready || first }),
    CreateFailed: ($, { kind, text, sid, first }) => {
      const { t } = translator($.reads.lang);
      return $.evolve({
        tabs: failedTab($.model.tabs, sid, t('page.oshibka', 'Error')),
        failures: { ...$.model.failures, [sid]: text },
        ready: $.model.ready || first,
      }).run(say(`не открыл ${kind}: ${text}`));
    },
    OpenedHistory: ($, project) => $.evolve({ plus: null, history: project }),
    ClosedHistory: ($) => $.evolve({ history: null, focus: $.model.focus + 1 }),
    Changed: ($) => ($.model.listing ? $.model : $.evolve({ changed: true, listing: $.model.revived })),
    Listed: ($) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list)) return $.model;
      const tabs = listed($.model.tabs, list.value);
      return $.evolve({ tabs, asked: tabs.active === $.model.tabs.active ? $.model.asked : 0, ready: true });
    },
    // A first list that failed leaves the window not ready, as the legacy page; a later one ends the wait of `Revived`.
    ListFailed: ($, { text }) =>
      $.evolve({
        revived: true,
        listing: $.model.listing || $.model.changed,
        ready: $.model.ready || $.model.revived,
      }).run(say(`список терминалов не получен: ${text}`)),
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
    // The page only hears the key: the walk over the tabs and the close with its question come in S7.
    PressedTab: ($) => $.model,
    Asked: ($, asking) => {
      const { asking: before, answers } = $.model;
      // It takes the place of the one before, whose terminal must not wait for good, nor take the focus (D-050).
      return $.evolve({
        asking,
        answers: before ? { ...answers, [before.sid]: { id: before.id, yes: null } } : answers,
      });
    },
    Answered: ($, { yes }) => {
      const { asking, answers } = $.model;
      return asking
        ? $.evolve({ asking: null, answers: { ...answers, [asking.sid]: { id: asking.id, yes } } })
        : $.model;
    },
    AskedMenu: ($, { sid, id, menu, x, y }) => {
      const { menu: before, chosen } = $.model;
      // As a question: the one before is answered, so that its terminal does not wait for good.
      return $.evolve({
        menu: { sid, id, menu, x, y },
        chosen: before ? { ...chosen, [before.sid]: { id: before.id, pick: null } } : chosen,
      });
    },
    Chose: ($, { id, pick }) => {
      const { menu, chosen } = $.model;
      // The one that another menu has put away says so late.
      return menu?.id === id ? $.evolve({ menu: null, chosen: { ...chosen, [menu.sid]: { id, pick } } }) : $.model;
    },
    Zoomed: ($, { dir, terminal }) => {
      const cur = $.reads.settings;
      if (!cur) return $.model;
      const patch = terminal ? termFontPatch(cur, dir) : zoomPatch(cur, dir);
      return $.run(SettingsChange.make({ patch }).pipe(Command.match(done)));
    },
    Refused: ($, { sid, text }) => $.evolve({ tabs: refused($.model.tabs, sid, text) }),
    Unheard: ($, { sid, text }) => $.evolve({ tabs: worded($.model.tabs, sid, text) }),
    Show: ($, { sid, at }) => {
      const tabs = shown($.model.tabs, sid);
      // The one on the screen gets the focus again, as the legacy `show` gives it each time (project-page.js:596).
      if (!tabs.wanted && tabs.active === $.model.tabs.active) return $.evolve({ tabs, focus: $.model.focus + 1 });
      if (!tabs.wanted) return $.evolve({ tabs, asked: at });
      // It is not here yet: the list is asked, now or as soon as the first one has answered.
      return $.model.listing
        ? $.evolve({ tabs }).run(TermListAgain.make())
        : $.evolve({ tabs, changed: true, listing: $.model.revived });
    },
    // A click on the tab on the screen gives its terminal the focus again, as the legacy `show`.
    ClickedTab: ($, { sid, at }) => {
      const tabs = shown($.model.tabs, sid);
      return tabs.active === $.model.tabs.active
        ? $.evolve({ tabs, focus: $.model.focus + 1 })
        : $.evolve({ tabs, asked: at });
    },
    // The cross closes without showing the tab, and does not give the focus back (P18).
    AskedClose: ($, { sid }) => {
      const next = act($, sid, 'close', 0, 0, false);
      return next ? $.evolve(next) : $.model;
    },
    AskedTabMenu: ($, { sid, x, y }) => {
      const next = act($, sid, 'menu', x, y, false);
      return next ? $.evolve(next) : $.model;
    },
    // "…" is the menu of the tab on the screen, under it (project-page.js:2165).
    PressedMore: ($) =>
      $.model.tabs.active
        ? $.run(
            HtmlCommand.measure(TabMore, (rect) =>
              Option.isSome(rect) ? Msg.MoreAt({ x: rect.value.left, y: rect.value.bottom + 4 }) : Msg.Done(),
            ),
          )
        : $.model,
    MoreAt: ($, { x, y }) => {
      const next = act($, $.model.tabs.active, 'menu', x, y, true);
      return next ? $.evolve(next) : $.model;
    },
    Refocus: ($) => $.evolve({ focus: $.model.focus + 1 }),
    ActEnded: ($, { n, focus }) =>
      $.evolve({ acting: $.model.acting.filter((a) => a.n !== n), focus: $.model.focus + (focus ? 1 : 0) }),
    ActLooked: ($, { sid, fields }) => $.evolve({ tabs: changed($.model.tabs, sid, fields) }),
    ActWorded: ($, { sid, text }) => $.evolve({ tabs: worded($.model.tabs, sid, text) }),
    ActClosing: ($, { sid }) => $.evolve({ tabs: closing($.model.tabs, sid) }),
    ActKept: ($, { sid, text }) => $.evolve({ tabs: kept($.model.tabs, sid, text) }),
    ActDropped: ($, { sid }) => {
      const { tabs: before, failures, asking, menu } = $.model;
      const tabs = closed(before, sid);
      const { [sid]: _gone, ...rest } = failures;
      // Nobody asked for the one that takes its place; a question or a menu of the closed terminal goes with it.
      return $.evolve({
        tabs,
        failures: rest,
        asked: tabs.active === before.active ? $.model.asked : 0,
        asking: asking?.sid === sid ? null : asking,
        menu: menu?.sid === sid ? null : menu,
      });
    },
    ActWarmed: ($, { sid, on }) => $.evolve({ tabs: changed($.model.tabs, sid, { warm: on }) }),
    ActCtxSet: ($, { sid, value }) => $.evolve({ tabs: changed($.model.tabs, sid, { ctxWin: value }) }),
    ActConnecting: ($, { sid, on }) => $.evolve({ tabs: changed($.model.tabs, sid, { connecting: on }) }),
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
    // As the legacy dialogs: the window of the agents takes the place of "Settings" (shared/settings/dialog.ts).
    OpenedSettings: ($) => $.evolve({ settings: true }),
    ClosedSettings: ($) => $.evolve({ settings: false }),
    OpenedAgents: ($, { focus }) => $.evolve({ settings: false, agents: focus, plus: null }),
    ClosedAgents: ($) => $.evolve({ agents: null }),
    Done: ($) => $.model,
  },
  subscriptions: () => [
    Subscription.make('zoom', zooms.pipe(Stream.map((key) => Msg.Zoomed(key)))),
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
    const { asking, answers, menu, chosen, settings, agents, plus, failures, history, acting } = model;
    const copySelect = h.reads.settings?.copySelect !== false;
    const tr = translator(h.reads.lang);
    const { t } = tr;
    const hints = linkHint(t, isMac());
    const tabs = panes.map(({ sid, kind, title, state }) => ({ sid, kind, title, state }));
    const look = { tr, look: h.reads.look, own: h.reads.own };
    const drawn = { ...look, panes: inStrip(model.tabs), active, acts };
    return h.div.attr('data-testid', TESTID.projectRoot).children(
      h.div
        .id('main')
        .onMount(TermBuffer({ tabs, hidden: background }))
        .children(
          side(h, {
            tr,
            settings: Msg.OpenedSettings(),
            newTab: Msg.PressedPlus({ at: 'newTab' }),
            newTabOpen: plus === 'newTab',
            add: (id) => Msg.Picked({ id }),
            tabs: drawn,
          }),
          h.div.id('center').children(
            tabrow(h, {
              tr,
              open: panes.find((p) => p.sid === active),
              layout: 'one',
              plus: Msg.PressedPlus({ at: 'plus' }),
              plusOpen: plus === 'plus',
              more: Msg.PressedMore(),
              moreOpen: acting.some((a) => a.more),
              tabs: drawn,
            }),
            PlusMenu(h, {
              key: 'adds',
              props: { at: plus, roadmap: false },
              onEmit: {
                Chose: ({ id }) => Msg.Picked({ id }),
                Left: ({ esc }) => Msg.LeftPlus({ esc }),
                History: (project) => Msg.OpenedHistory(project),
                Agents: () => Msg.OpenedAgents({ focus: '' }),
              },
            }),
            h.div
              .id('panes')
              .onMount(
                TermArea({ ready: h.reads.settingsRead, font, theme }).pipe(
                  Mount.map((measured) => Msg.Measured({ measured })),
                ),
              )
              .children(
                empty(h, {
                  tr,
                  shown: model.ready && panes.length === 0,
                  choose: (id) => Msg.Picked({ id }),
                  more: Msg.PressedPlus({ at: 'more' }),
                }).key('#empty'),
                ...panes.map((pane) => {
                  const { sid, notice, link } = pane;
                  // A frame in the colour of the tab, when it is not the one its kind gives (t1053).
                  const own = frameColor(pane);
                  return h.div
                    .key(sid)
                    .class('pane', sid === active && 'on', own && 'tinted')
                    .attrs({
                      'data-sid': sid,
                      'data-testid': TESTID.projectPane,
                      ...(own && { style: `--tab-c:${own}` }),
                    })
                    .onMount(
                      Xterm({
                        sid,
                        font,
                        theme,
                        on: sid === active,
                        asked: sid === active ? model.asked : 0,
                        notice,
                        copySelect,
                        answer: answers[sid] ?? null,
                        chosen: chosen[sid] ?? null,
                        hints,
                        failure: failures[sid] ?? '',
                        focus: sid === active ? model.focus : 0,
                        link,
                      }).pipe(Mount.map((told) => heard(sid, told))),
                    );
                }),
              ),
          ),
          h.div.id('rightGrip'),
          h.div.id('right').attr('hidden', ''),
        ),
      h.div.id('bottom').attr('hidden', ''),
      // The tabs of the right panel are outside #right: the plugins hide #right by its visible children (t2108).
      h.div.id('rtabs').attr('hidden', ''),
      ProjectHeader(h, {
        key: 'title',
        onEmit: { History: (project) => Msg.OpenedHistory(project), Left: () => Msg.Refocus() },
      }),
      asking &&
        Confirm(h, {
          props: {
            title: t('paste.multiTitle', 'Paste several lines?'),
            text: t(
              'paste.multiText',
              'The text has {n} lines. The program in this terminal is not expecting a paste — each line may run as a command.',
              { n: asking.lines },
            ),
            ok: t('paste.multiOk', 'Paste'),
          },
          onEmit: { Closed: ({ yes }) => Msg.Answered({ yes }) },
        }),
      menu &&
        Menu(h, {
          key: `menu ${menu.id}`,
          props: { x: menu.x, y: menu.y, items: linkMenu(t)[menu.menu] },
          onEmit: { Closed: ({ id }) => Msg.Chose({ id: menu.id, pick: id }) },
        }),
      settings &&
        SettingsWindow(h, {
          key: 'settings',
          onEmit: { Closed: () => Msg.ClosedSettings(), OpenAgents: ({ focus }) => Msg.OpenedAgents({ focus }) },
        }),
      history && ProjectHistory(h, { key: 'history', props: history, onEmit: { Closed: () => Msg.ClosedHistory() } }),
      agents !== null &&
        AgentsDialog(h, { key: 'agents', props: { focus: agents }, onEmit: { Closed: () => Msg.ClosedAgents() } }),
      ...acting.map(({ n, sid, start, x, y }) => {
        const tab = panes.find((p) => p.sid === sid);
        return (
          tab &&
          TabAct(h, {
            key: `act ${n}`,
            props: { tab, start, x, y, cols: model.measured?.cols ?? 80, rows: model.measured?.rows ?? 24 },
            onEmit: {
              Ended: ({ focus }) => Msg.ActEnded({ n, focus }),
              Looked: ({ sid: s, fields }) => Msg.ActLooked({ sid: s, fields }),
              Worded: ({ sid: s, text }) => Msg.ActWorded({ sid: s, text }),
              Closing: ({ sid: s }) => Msg.ActClosing({ sid: s }),
              Kept: ({ sid: s, text }) => Msg.ActKept({ sid: s, text }),
              Dropped: ({ sid: s }) => Msg.ActDropped({ sid: s }),
              Warmed: ({ sid: s, on }) => Msg.ActWarmed({ sid: s, on }),
              CtxSet: ({ sid: s, value }) => Msg.ActCtxSet({ sid: s, value }),
              Connecting: ({ sid: s, on }) => Msg.ActConnecting({ sid: s, on }),
            },
          })
        );
      }),
    );
  },
});

/** The root of the project window. The stream of the terminals lives as long as the page, from before the first list. */
export const ProjectFrame = ProjectNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      Revive.layer,
      TermList.layer,
      TermListAgain.layer,
      TermAttach.layer,
      Journal.layer,
      NewTab.layer,
      AppAutostart.layer,
    ).pipe(Layer.provideMerge(Layer.merge(TermStream.layer, System.layer))),
  ),
);
