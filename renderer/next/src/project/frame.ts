// The project window (docs/renderer-inventory.md P25, P37, P38, P39): the frame of renderer/index.html and a pane with a
// terminal for each tab, one of them shown. The parts of the frame are in their own files: the title (header.ts), the left
// panel (side.ts) with the list of the tabs (tab-list.ts), the row above the terminals (tabrow.ts),
// the menu "+" (plus.ts) and the empty window (empty.ts). What they do comes with the requests of S7; the root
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
//   all its history. Its question about a paste goes with it, unanswered: nothing is pasted into a program nobody sees
//   (D-055). "in background: N" and its list are background.ts.
import { type Cause, Effect, Layer, Option, Queue, Schema, Stream } from 'effect';
import { AsyncResult, Atom } from 'effect/reactivity';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { EventHub } from '../adapter/events.ts';
import { System } from '../adapter/system.ts';
import { TermQuiet, TermStream } from '../adapter/term-stream.ts';
import { AppAutostart } from '../adapter/app.ts';
import { PluginCall } from '../adapter/plugins.ts';
import { ProjectInfo, ProjectsRail } from '../adapter/projects.ts';
import { questionIn, TrustAgain, TrustLook, TrustView, type TrustState } from '../adapter/trust.ts';
import {
  Journal,
  Revive,
  Tab,
  TermAttach,
  TermList,
  TermListAgain,
  TermReorder,
  TermSeen,
  TermUnhide,
  TermUpdate,
} from '../adapter/terminals.ts';
import { AgentsDialog } from '../shared/agents-dialog.ts';
import { Confirm } from '../shared/confirm.ts';
import { Rename } from '../shared/rename.ts';
import { errorText } from '../shared/error-text.ts';
import { guarded } from '../shared/failed.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { isMac } from '../shared/keys.ts';
import { OwnIcons } from '../shared/icons.ts';
import { Look } from '../shared/look.ts';
import { Menu } from '../shared/menu.ts';
import { LayoutGet } from '../adapter/layout.ts';
import { Settings, settingsAtom, SettingsChange, SettingsRead, termFontPatch, zoomPatch } from '../shared/settings.ts';
import { SettingsWindow } from '../shared/settings/dialog.ts';
import { TESTID } from '../shared/testids.ts';
import { zoomKeys } from '../shared/zoom-keys.ts';
import { Measured, TermArea } from '../terminal/area.ts';
import { TermBuffer } from '../terminal/buffer.ts';
import { TermCli } from './cli.ts';
import { Ask } from '../shared/dialogs-host.ts';
import { asks, PluginAnswer } from './plugin-asks.ts';
import { TrustAsk, trustQuestions, TrustSaid } from '../shared/trust-host.ts';
import { TrustDialog } from '../shared/trust-lazy.ts';
import { trustBar } from './trust-bar.ts';
import { Claimed, type Told, Xterm } from '../terminal/island.ts';
import { Chosen, LinkMenu, linkHint, linkMenu } from '../terminal/open-link.ts';
import { fontPx, themeOf } from '../terminal/options.ts';
import { Answer } from '../terminal/paste.ts';
import { Plugins, PluginPlace, PluginTold } from '../plugins/places.ts';
import {
  created,
  errorSid,
  failedTab,
  Launch,
  launchOf,
  NewTab,
  type Part,
  partOf,
  PartSize,
  pluginOpened,
} from './create.ts';
import { unhide, unhideRefused } from './background.ts';
import { aimed, Drag, ended, ldrop, marksOf, TabDragSays, tabDrags } from './drag.ts';
import { empty } from './empty.ts';
import { BottomLine, bottomArgs } from './bottom.ts';
import { ProjectHeader } from './header.ts';
import { NO_ROWS, NavRows, SideRows } from './nav.ts';
import {
  asked,
  filesOf,
  NO_PANEL,
  PAD_FULL,
  Panel,
  RightTold,
  shownWidth,
  told as rightTold,
  wantedWidth,
  withFiles,
  withWidth,
} from './right.ts';
import { RightPanel } from './right-mount.ts';
import { RightMore, rightStrip, stripSig } from './right-view.ts';
import { ProjectHistory } from './history.ts';
import { PlusAt, PlusButton, PlusMenu } from './plus.ts';
import { NewTabRef, side } from './side.ts';
import {
  chosen,
  folded,
  Grab,
  NO_RAIL,
  Rail,
  RailAgain,
  type RailCfg,
  RailMore,
  RailOpen,
  RailRow,
  railMenu,
  railRows,
  railView,
} from './rail.ts';
import { TabAct } from './tab-act.ts';
import {
  NO_PREFS,
  PrefsRead,
  PrefsWrite,
  prefsOf,
  SideClass,
  sideHidden,
  WindowPrefs,
  withGroup,
  withSide,
} from './side-prefs.ts';
import { changed, chosenInSlot, dataOf, dragged, dropped, focused } from './layout.ts';
import {
  grips,
  LayoutModel,
  LayoutSpot,
  LayoutUi,
  LayoutWait,
  LayoutWrite,
  layoutMenuItems,
  MAX_PRESETS,
  merged,
  NO_LAYOUT_MODEL,
  NO_LAYOUT_UI,
  paneCorners,
  paneStyle,
  presetOf,
  presetsOf,
  readLayout,
  slot,
  stateOf,
  steppedIn,
  stripOf,
  walkCancelledIn,
  walkedIn,
  walkEndedIn,
  leftIn,
  listedIn,
  settled,
} from './layout-view.ts';
import { projectKeys, switcher } from './keys.ts';
import { Looked, WindowFocused } from './looked.ts';
import { layoutName, stateOf as tabState, TabMore, tabrow } from './tabrow.ts';
import {
  Companion,
  mainSidOf,
  Mate,
  NO_MATE,
  pluginTags,
  ROADMAP,
  withComps,
  withMain,
  withNaming,
  withTags,
} from './companions.ts';
import { frameColor, ListStop, paneHead } from './tab-list.ts';
import { headOf, inGroups, needCount, NO_PLACES, rowBy, Rows, seenRows, sidOf, stopOf, stopsOf } from './tab-places.ts';
import { agentKind, agentOf } from './tab-words.ts';
import {
  closed,
  closing,
  exited,
  hidden,
  inStrip,
  kept,
  finished,
  looked,
  lost,
  moved,
  NO_TABS,
  pageAdded,
  pageChanged,
  refused,
  reorderOf,
  sameBackground,
  shown,
  strip as stripKeys,
  Tabs,
  updated,
  worded,
} from './tabs.ts';

/** What a click on a row of the list says. */
const acts = {
  pick: (sid: string) => Msg.ClickedTab({ sid, at: performance.now() }),
  close: (sid: string) => Msg.AskedClose({ sid }),
  menu: (sid: string, x: number, y: number) => Msg.AskedTabMenu({ sid, x, y }),
};

/** A menu of a tab or a press of its cross, until it ends (tab-act.ts); `n` tells one from the next. */
const Acting = Schema.Struct({
  n: Schema.Finite,
  sid: Schema.String,
  start: Schema.Literals(['menu', 'close', 'rename', 'shut']),
  x: Schema.Finite,
  y: Schema.Finite,
  /** It came from "…", which stays pressed until it ends. */
  more: Schema.Boolean,
  /** It came from a row of the list by a key: the focus goes back to the list. */
  row: Schema.Boolean,
});
const Fields = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String),
});

/** The window's project as the plugins' hosts give it (`host.project`). */
const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  /** For the title (header.ts), which takes the project from here: the legacy page asks main once. */
  image: Schema.optional(Schema.String),
  /** Its new Claude tabs start without permission prompts (t851). */
  bypass: Schema.Boolean,
});
/** The menu of a link in the terminal `sid`, at a point of the window. */
const MenuOf = { sid: Schema.String, id: Schema.Finite, menu: LinkMenu, x: Schema.Finite, y: Schema.Finite };

const Msg = UiSchema.TaggedEnum({
  Measured: { measured: Measured },
  /** The first list came: whether it has tabs. A list that failed has none. */
  Revived: { some: Schema.Boolean },
  FirstSized: { size: Schema.Struct({ cols: Schema.Finite, rows: Schema.Finite }) },
  /** Main says that the tabs changed. */
  Changed: {},
  Listed: {},
  ListFailed: { text: Schema.String },
  /** The first list failed: the window has an "Error" tab with this sid (P26). */
  FirstFailed: { text: Schema.String, sid: Schema.String },
  /** What KERMACH_AUTOSTART opens in a window without tabs; '' nothing. */
  Autostarted: { kind: Schema.String },
  /** "+", "+ New tab" or "More ›" was pressed; the menu "+" is left, with Esc or not. */
  PressedPlus: { at: Schema.Literals(['newTab', 'more']), keys: Schema.Boolean },
  LeftPlus: { esc: Schema.Boolean },
  /** An item of the menu "+", a button of the empty window or of the left panel. */
  Picked: { id: Schema.String },
  /** A new tab came, or main refused it; `first`: the one of KERMACH_AUTOSTART, after which the window is ready. */
  Created: { tab: Tab, first: Schema.Boolean },
  CreateFailed: {
    kind: Schema.String,
    text: Schema.String,
    sid: Schema.String,
    first: Schema.Boolean,
    /** The line «не открыл …» is written already (the browser's newAgent: the host's openTab writes it). */
    said: Schema.optional(Schema.Boolean),
  },
  /** Main has not opened the tab, and an answer of the person about the folder changes that. */
  CreateHeld: { launch: Launch, text: Schema.String, trust: TrustView, first: Schema.Boolean },
  /** Main told whether the folder of the project is trusted; the button of the line above the terminals. */
  TrustTold: { trust: TrustView },
  PressedTrust: {},
  /** A link to a folder, or the browser, waits for an answer about a folder; null: it does not any more. */
  TrustAsked: { ask: Schema.NullOr(TrustAsk) },
  /** The question is closed: about the folder of the project, or the one of the ask `n`. */
  TrustClosed: { trust: Schema.NullOr(TrustView), yes: Schema.Boolean },
  TrustAnswered: { n: Schema.Finite, yes: Schema.Boolean },
  /** "Turn on change history" of the menu "+", for this project, and its end. */
  /** `git`: main's answer the menu already has (the head of the panel); without it the dialog asks main. */
  OpenedHistory: { id: Schema.String, name: Schema.String, git: Schema.optionalKey(Schema.Boolean) },
  ClosedHistory: {},
  Opened: { sid: Schema.String, told: Claimed },
  /** A key of the tabs, pressed in a terminal. */
  PressedTab: { sid: Schema.String, key: Schema.Literals(['recent', 'prev', 'next', 'close']), shift: Schema.Boolean },
  /** The keys of the window (keys.ts): a step of the walk of Ctrl+Tab, its end by Ctrl or its cancel, a neighbour by PgUp and PgDn. */
  Walked: { dir: Schema.Literals([1, -1]) },
  WalkEnded: {},
  WalkCancelled: {},
  Stepped: { dir: Schema.Literals([1, -1]) },
  /** F2 and Ctrl+Shift+W, on the tab on the screen. */
  /** `row`: the row of the list the key was pressed on, '' the tab on the screen. */
  KeyedTab: { start: Schema.Literals(['rename', 'shut']), row: Schema.String },
  /** Ctrl+1...9: the row of "Projects" with this number (P7, rail.ts). */
  PressedProject: { n: Schema.Finite },
  /** The section "Projects" (P7, rail.ts): main's list; the heading, "..." and its place, its menu, a row, the handle. */
  RailListed: { current: Schema.String, projects: Schema.Array(RailRow) },
  PressedRailCap: {},
  PressedRailMore: {},
  RailMoreAt: { x: Schema.Finite, y: Schema.Finite },
  ChoseRail: { id: Schema.NullOr(Schema.String) },
  PressedRailRow: { id: Schema.String },
  RailGripped: { grab: Grab },
  /** The window got the focus: the section is asked again. */
  RailFocused: {},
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
  Show: { sid: Schema.String, at: Schema.Finite, plugin: Schema.optionalKey(Schema.Literal(true)) },
  /** The person clicked a tab or a row (P16), at that time; or its cross. */
  ClickedTab: { sid: Schema.String, at: Schema.Finite },
  AskedClose: { sid: Schema.String },
  /** A right click on a tab or a row (P17); "…" was pressed, and where it is. */
  AskedTabMenu: { sid: Schema.String, x: Schema.Finite, y: Schema.Finite },
  /** The keys of the list: an arrow, Home or End on a row; the menu at a row; Esc; the key that leads to the list. */
  RowWalked: { from: Schema.String, key: Schema.String },
  RowFolded: { g: Schema.String, off: Schema.Boolean, sid: Schema.String },
  AskedRowMenu: { sid: Schema.String },
  RowMenuAt: { sid: Schema.String, x: Schema.Finite, y: Schema.Finite },
  LeftList: {},
  ToList: {},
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
  /** The close of a page tab: its plugin decides (t220). */
  ActPageClose: { sid: Schema.String, back: Schema.Boolean },
  ActPageLook: { sid: Schema.String, color: Schema.String, icon: Schema.String },
  ActWarmed: { sid: Schema.String, on: Schema.Boolean },
  ActCtxSet: { sid: Schema.String, value: Schema.String },
  ActConnecting: { sid: Schema.String, on: Schema.Boolean },
  Hide: { sid: Schema.String },
  /** The code may be null; it is written as it came, as the legacy page does. */
  Exited: { sid: Schema.String, code: Schema.NullOr(Schema.Finite), state: Schema.String },
  /** The link to the daemon is lost. */
  Lost: {},
  /** The own icons changed (t2117), and `window.Icons` has them. */
  IconsChanged: {},
  /** "Settings" at the bottom of the left panel (P5), and the window of the agents it leads to. */
  OpenedSettings: {},
  /** The rows of the plugins for the header came (P8, nav.ts); a section of a plugin was pressed (the id of its row). */
  NavRowsGot: NavRows.fields,
  NavPressed: { id: Schema.String },
  /** The right panel (P9, P10, right.ts): what its mount told; a tab, "Expand", "Close", the button "Panel", the icon "N waiting" were pressed; "..." and its item. */
  Righted: { told: RightTold },
  PressedRtab: { op: Schema.String },
  PressedRight: { what: Schema.Literals(['wide', 'close', 'last', 'badge']) },
  PressedRightMore: {},
  AskedRightMore: { x: Schema.Finite, y: Schema.Finite },
  ChoseRightMore: { id: Schema.NullOr(Schema.String), esc: Schema.Boolean },
  ClosedSettings: {},
  OpenedAgents: { focus: Schema.String },
  ClosedAgents: {},
  /** The layout of the file (P35): what `layout:get` gave, null when there is none. Then the first list is asked. */
  LayoutRead: { saved: Schema.Unknown },
  /** 5 s after the first list, or after the loss of a tab in a part: one that comes later does not go into the part. */
  Late: { wait: Schema.Finite },
  /** The button "Layout" (N4), and the place under it. */
  OpenedLayout: {},
  LayoutAt: { x: Schema.Finite, y: Schema.Finite },
  ChoseLayout: { id: Schema.NullOr(Schema.String) },
  /** The name of a new preset (null: not given). */
  Named: { name: Schema.NullOr(Schema.String) },
  ClosedFull: {},
  ChoseDelete: { id: Schema.NullOr(Schema.String) },
  AnsweredDelete: { yes: Schema.Boolean },
  /** A part was chosen with the mouse; a tab was chosen in an empty part. */
  FocusedPart: { j: Schema.Finite },
  PickedIn: { j: Schema.Finite, sid: Schema.String },
  /** A tab is carried with the mouse (drag.ts, P20); main answered the new order: `text` says why it is not kept. */
  Dragged: { says: TabDragSays },
  Reordered: { text: Schema.String },
  /** A click on a row of a tab in the background (P23), and main's answer: `text` says why it is not shown. */
  Unhid: { sid: Schema.String },
  Unhidden: { sid: Schema.String, text: Schema.String },
  /** The tab on the screen changed, or the window got the focus (P24, looked.ts). */
  Glanced: { focused: Schema.Boolean, refocus: Schema.Boolean },
  /** The window has the focus: this tab is looked at, though the tab on the screen did not change. */
  Saw: { sid: Schema.String },
  /** A divider moves, and `end`: it was let go. */
  Gripped: { i: Schema.Finite, v: Schema.Finite, end: Schema.Boolean },
  /** The file was written, or not (`text` says why). */
  Written: { sig: Schema.String, ok: Schema.Boolean, text: Schema.String },
  /** The first read of the folder and the preferences (P3, P7, P13); and what `prefs:changed` brings from a window. */
  PrefsLoaded: { prefs: WindowPrefs },
  PrefsChanged: { prefs: WindowPrefs },
  /** "Hide sidebar", "Show sidebar" (P3); the head of a group (P13). */
  HidSide: { off: Schema.Boolean },
  FoldedGroup: { g: Schema.String },
  /** The groups of the rows of the list and the time of their words (tab-places.ts). */
  RowsTold: { rows: Rows },
  /** The window's own project, for the hosts of the plugins; a plugin opened or closed a tab (request 16). */
  GotProject: { project: Project },
  /** Which plugins are on (companions.ts); what "Roadmap" told: the main tab, the companions (its answer or its event). */
  MateTags: { roadmap: Schema.Boolean, history: Schema.Boolean },
  MateMain: { payload: Schema.Unknown },
  MateComps: { payload: Schema.Unknown },
  /** A companion got its topic as its name; the plugin is told next. Then the naming is over. */
  MateTitled: { sid: Schema.String, title: Schema.String },
  MateNamed: { sid: Schema.String },
  /** The menu of a tab changed the main tab. */
  ActMained: { sid: Schema.String },
  /** "Companion session…" of the menu "+": the place under the button; the end of its dialog. */
  CompanionAt: { x: Schema.Finite, y: Schema.Finite },
  ClosedCompanion: {},
  PluginTold: { told: PluginTold },
  /** A plugin asks for a menu or a dialog (`Dialogs.menu`, `Dialogs.rename`); null: the ask ended. */
  PluginAsked: { ask: Schema.NullOr(Ask) },
  /** The menu or the dialog of a plugin closed: the id chosen, the new name, or null. */
  PluginAnswered: { ask: Schema.Finite, value: Schema.NullOr(Schema.String) },
  /** A part of the window failed (#262): its fallback is in its place. */
  PartFailed: { part: Schema.String, text: Schema.String },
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
/** The event the shell sends once `window.Icons` has the new list (shared/shell.ts), so a watcher that draws finds it there. */
const iconChanges = Stream.callback<void>((queue: Queue.Queue<void, Cause.Done>) =>
  Effect.gen(function* () {
    const signal = yield* Effect.abortSignal;
    window.addEventListener('kermach-icons', () => void Queue.offerUnsafe(queue, undefined), { signal });
  }),
);
const say = (line: string) => Journal.make({ line });
/** The settings of the section "Projects" to main, whole (P7, D-036); `prefs:changed` answers with the same. */
const writeRail = (rail: RailCfg) => PrefsWrite.make({ patch: { rail } }).pipe(Command.match(done));
/** The first list of the window, with the size its tabs will have. */
const revive = ({ cols, rows }: { readonly cols: number; readonly rows: number }) =>
  Revive.make({ cols, rows }).pipe(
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
  );
/** What a new tab is made with: the font and the colours of the page, and the first measure of the area. */
const pageOf = ($: {
  readonly reads: { readonly look: Parameters<typeof themeOf>[0]; readonly settings: Parameters<typeof fontPx>[0] };
  readonly model: { readonly measured: Measured | null; readonly layout: LayoutModel };
}) => ({
  font: fontPx($.reads.settings),
  theme: themeOf($.reads.look),
  measured: $.model.measured,
  part: partOf($.model.layout.lay),
});
/**
 * A new tab of the kind of `launch`, with the font and the colours of the page and the first measure of the area. The
 * sid of an "Error" tab is made where the refusal is heard.
 */
const create = (
  page: {
    readonly font: number;
    readonly theme: Record<string, string>;
    readonly measured: Measured | null;
    readonly part: Part;
  },
  launch: Launch,
  first: boolean,
) =>
  NewTab.make({
    launch,
    font: page.font,
    theme: page.theme,
    cols: page.measured?.cols ?? 80,
    rows: page.measured?.rows ?? 24,
    part: page.part,
  }).pipe(
    Command.match({
      onSuccess: (tab) => Msg.Created({ tab, first }),
      onFailure: (error) => {
        const text = textOf(error);
        const trust = error._tag === 'IpcError' ? questionIn(error.detail) : null;
        return trust
          ? Msg.CreateHeld({ launch, text, trust, first })
          : Msg.CreateFailed({ kind: launch.kind, text, sid: errorSid(), first });
      },
    }),
  );
/**
 * The terminals of the page as the plugins' hosts give them (`host.terminals()`), with the conversations of their agents;
 * not the "Error" tabs and not the page tabs of the plugins.
 */
const pluginTabs = (panes: Tabs['panes']) =>
  panes
    .filter((p) => !p.sid.startsWith('-') && !p.page)
    .map((p) => ({
      sid: p.sid,
      kind: p.kind,
      title: p.title,
      color: p.color,
      icon: p.icon,
      alive: p.alive,
      state: tabState(p),
      ...(p.claudeSessionId && { claudeSessionId: p.claudeSessionId }),
      ...(p.codexSessionId && { codexSessionId: p.codexSessionId }),
    }));
/** The agent the bottom line speaks of: of the tab on the screen, or of the one that was open last (plan 1.5.0 §4.4, point 2). */
const openAgent = ({ panes, recent }: Tabs): { readonly kind: string; readonly name: string } => {
  for (const sid of [...recent].reverse()) {
    const p = panes.find((x) => x.sid === sid && !x.page);
    if (p && agentKind(p)) return { kind: agentKind(p), name: agentOf(p) };
  }
  return { kind: '', name: '' };
};
/**
 * `draws` after a change of the background: the plugins do not see its tabs in `terminals()`, but the legacy page draws
 * again when its list changed (project-page.js:1952), and the plugins ask main then. The same list is no redraw.
 */
const redrawn = (draws: number, before: Tabs['background'], after: Tabs['background']): number =>
  sameBackground(before, after) ? draws : draws + 1;
/**
 * A tab leaves the page (hidden, or closed by a plugin): in a layout the tab that takes its place is one that is not in
 * view in another part (P19), and the file is written when its keys changed.
 */
const leaving = (before: Tabs, out: Tabs, sid: string, lm: LayoutModel, revived: boolean) => {
  const next = leftIn(before, out, sid, lm, revived);
  const w = writing(next.tabs, next.layout, revived, false);
  return { tabs: next.tabs, layout: w.layout, cmds: w.cmds };
};
/**
 * The tabs changed and none was asked for: in a layout a part that waits for its tab may find it now, and the file is
 * written when its keys changed, as the legacy `render` does each time (project-page.js:853-855, P35).
 */
const redrawnIn = (tabs: Tabs, lm: LayoutModel, revived: boolean) => {
  const next = settled(tabs, lm, revived);
  const w = writing(next.tabs, next.layout, revived, false);
  return { fields: { tabs: next.tabs, layout: w.layout }, cmds: w.cmds };
};
/** A tab closed, by main or by its plugin: what the model takes, and the write of the layout. */
const gone = <
  M extends {
    readonly tabs: Tabs;
    readonly layout: LayoutModel;
    readonly revived: boolean;
    readonly asked: number;
    readonly failures: { readonly [sid: string]: unknown };
    readonly asking: { readonly sid: string } | null;
    readonly menu: { readonly sid: string } | null;
  },
>(
  model: M,
  sid: string,
) => {
  const { tabs: before, failures, asking, menu } = model;
  // In a layout the closed tab leaves its part; in the focused part a tab not in view takes its place (P19).
  const next = leaving(before, closed(before, sid), sid, model.layout, model.revived);
  const { [sid]: _gone, ...rest } = failures;
  // Nobody asked for the one that takes its place; a question or a menu of the closed tab goes with it.
  return {
    fields: {
      tabs: next.tabs,
      layout: next.layout,
      failures: rest as M['failures'],
      asked: next.tabs.active === before.active ? model.asked : 0,
      asking: (asking?.sid === sid ? null : asking) as M['asking'],
      menu: (menu?.sid === sid ? null : menu) as M['menu'],
    },
    cmds: next.cmds,
  };
};
/** Part `j` was chosen (`focusPart`): the focus of the layout goes to it, and that is written. -1 is no part. */
const partFocused = (
  { tabs, layout, revived }: { readonly tabs: Tabs; readonly layout: LayoutModel; readonly revived: boolean },
  j: number,
) => {
  if (!layout.lay || j < 0 || j === layout.lay.focus) return { tabs, layout, cmds: [] };
  const out = merged(tabs, layout, focused(stateOf(tabs, layout), j));
  const next = settled(out.tabs, out.layout, revived);
  const w = writing(next.tabs, next.layout, revived, true);
  return { tabs: next.tabs, layout: w.layout, cmds: w.cmds };
};
/** What the plugins told: a tab they show is shown as one main asks to show. */
const toldOf = (told: PluginTold) =>
  told.what === 'show'
    ? Msg.Show({ sid: told.sid, at: performance.now(), plugin: true })
    : told.what === 'key'
      ? keyOf(told)
      : told.what === 'failed'
        ? Msg.CreateFailed({ kind: told.kind, text: told.text, sid: errorSid(), first: false, said: true })
        : told.what === 'closing'
          ? Msg.ActClosing({ sid: told.sid })
          : told.what === 'kept'
            ? Msg.ActKept({ sid: told.sid, text: told.text })
            : told.what === 'refocus'
              ? Msg.Refocus()
              : Msg.PluginTold({ told });
/**
 * A key of a page tab of the browser (`host.tabKey`, project-page.js:2758): its close is of the tab that sent it, else of
 * the one on the screen; Ctrl+Tab walks, its release and Esc end the walk, Ctrl+PgUp and PgDn step.
 */
const keyOf = (told: Extract<PluginTold, { what: 'key' }>) =>
  told.kind === 'up'
    ? Msg.WalkEnded()
    : told.kind === 'cancel'
      ? Msg.WalkCancelled()
      : Msg.PressedTab({ sid: told.sid, key: told.kind, shift: told.shift });
/** What the terminal of a tab tells the page. */
const heard = (sid: string, told: Told) =>
  told.what === 'tab'
    ? told.key === 'list'
      ? Msg.ToList()
      : Msg.PressedTab({ sid, key: told.key, shift: told.shift })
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
  start: 'menu' | 'close' | 'rename' | 'shut',
  x: number,
  y: number,
  more: boolean,
  row = false,
) => {
  const { tabs, acting, acts: n } = $.model;
  return tabs.panes.some((p) => p.sid === sid)
    ? { acting: [...acting, { n, sid, start, x, y, more, row }], acts: n + 1 }
    : null;
};

/** What the list is drawn from; the rows a person sees and the places of the arrows are counted from it (tab-places.ts). */
type Listed = { readonly tabs: Tabs; readonly rows: Rows; readonly prefs: WindowPrefs };
const listed = (m: Listed) => [inStrip(m.tabs), m.tabs.background, m.rows, m.prefs.grpOff, m.tabs.active] as const;
const stopsNow = (m: Listed) => stopsOf(...listed(m));
/** The tabs Ctrl+PgUp and Ctrl+PgDn go through. A row in the background is not one: a step does not bring a tab back. */
const stepRows = (m: Listed): readonly string[] =>
  seenRows(...listed(m)).flatMap((r) => ('pane' in r ? [r.pane.sid] : []));
/** The panel hidden or shown: the class of the page, and the file. */
const sideCmds = (path: string, off: boolean) => [
  SideClass.make({ off }).pipe(Command.match(done)),
  PrefsWrite.make({ patch: { sideOff: { [path]: off } } }).pipe(Command.match(done)),
];
/** The arrows are at this row while the tab on the screen is the one of now; or at none. */
const rowAt = ({ tabs }: { readonly tabs: Tabs }, sid: string) => ({ sid, open: tabs.active });
const NO_ROW = { sid: '', open: '' };
/** The focus goes to the row Tab goes to; to the terminal when the list has none. */
const focusList = () => HtmlCommand.focus(ListStop, ({ found }) => (found ? Msg.Done() : Msg.Refocus()));

/** The plugin "Roadmap" is asked once, when the first read of the tabs is done, whatever its end (project-page.js `mainAsk`). */
const mateAsk = (mate: Mate) =>
  mate.asked
    ? { mate, cmds: [] }
    : {
        mate: { ...mate, asked: true },
        cmds: [
          PluginCall.make({ id: ROADMAP, cmd: 'mainGet', args: [] }).pipe(
            Command.match({ onSuccess: (payload) => Msg.MateMain({ payload }), onFailure: () => Msg.Done() }),
          ),
          PluginCall.make({ id: ROADMAP, cmd: 'companions', args: [] }).pipe(
            Command.match({ onSuccess: (payload) => Msg.MateComps({ payload }), onFailure: () => Msg.Done() }),
          ),
        ],
      };

/** One `term:create` of the page or of a plugin has answered: after the last one the list is asked again for the tabs it had held back. */
const madeOne = (before: number, had: readonly string[], sid: string) => {
  const making = Math.max(0, before - 1);
  const held = had.filter((s) => s !== sid);
  return making > 0 || held.length === 0
    ? { making, held, cmds: [] }
    : { making, held: [], cmds: [TermListAgain.make()] };
};

/** The keys of the parts wait for their tabs 5 s (`restoreUntil`). */
const lateAfter = (wait: number) =>
  LayoutWait.make({ ms: 5000 }).pipe(
    Command.match({ onSuccess: () => Msg.Late({ wait }), onFailure: () => Msg.Late({ wait }) }),
  );
/** The call that writes the layout: the file, 300 ms after the change (P35). */
const write = (data: unknown, sig: string) =>
  LayoutWrite.make({ data }).pipe(
    Command.match({
      onSuccess: ({ ok, text }) => Msg.Written({ sig, ok, text }),
      onFailure: (error) => Msg.Written({ sig, ok: false, text: textOf(error) }),
    }),
  );
/**
 * The file is written when it is asked for (`force`: a change of the layout, a part, a divider), and in a layout, after the
 * first list, when the keys of its tabs are not what the file has: a tab was closed, moved, or the daemon replaced one.
 */
const writing = (tabs: Tabs, lm: LayoutModel, revived: boolean, force: boolean) => {
  const data = dataOf(stateOf(tabs, lm), stripOf(tabs));
  const sig = JSON.stringify(data);
  if (sig === lm.written || !(force || (lm.lay && revived)))
    return { layout: lm, cmds: [] as ReturnType<typeof write>[] };
  return { layout: { ...lm, written: sig }, cmds: [write(data, sig)] };
};
/** The folder is trusted: the question goes, and the tab that waited for it is made. */
const opens = (
  { trusting, making }: { readonly trusting: { readonly launch: Launch | null } | null; readonly making: number },
  page: Parameters<typeof create>[0],
  trust: TrustState,
) => {
  const launch = trusting?.launch ?? null;
  return {
    fields: { trust, trusting: null, making: making + (launch ? 1 : 0) },
    cmds: launch ? [create(page, launch, false)] : [],
  };
};

/**
 * What a key of the tabs made (`walkedIn` and the others of layout-view.ts), as the fields the page changes: the layout is
 * written when its keys changed, and the terminal on the screen has the focus, as the legacy `show` gives it. Nothing changed:
 * null.
 */
const keyed = (
  model: { readonly tabs: Tabs; readonly layout: LayoutModel; readonly revived: boolean; readonly focus: number },
  out: { readonly tabs: Tabs; readonly layout: LayoutModel },
) => {
  if (out.tabs === model.tabs && out.layout === model.layout) return null;
  const next = settled(out.tabs, out.layout, model.revived);
  const w = writing(next.tabs, next.layout, model.revived, false);
  return { fields: { tabs: next.tabs, layout: w.layout, focus: model.focus + 1 }, cmds: w.cmds };
};

/**
 * A tab is on the screen, by a click or by main: in a layout the focus goes to its part, or it takes the focused one
 * (`place`). The tab that was on the screen already gets the focus again, as the legacy `show` gives it each time
 * (project-page.js:596). With `beside` it does not take the part of a page (t398).
 */
const put = (
  model: {
    readonly tabs: Tabs;
    readonly layout: LayoutModel;
    readonly revived: boolean;
    readonly focus: number;
    readonly asked: number;
  },
  tabs: Tabs,
  at: number,
  beside = false,
) => {
  const next = settled(tabs, model.layout, model.revived, beside);
  const w = writing(next.tabs, next.layout, model.revived, false);
  const same = next.tabs.active === model.tabs.active;
  const fields = {
    tabs: next.tabs,
    layout: w.layout,
    focus: model.focus + (same ? 1 : 0),
    asked: same ? model.asked : at,
  };
  return { fields, cmds: w.cmds };
};

const ProjectNoDeps = Html.component({
  name: 'Project',
  model: Schema.Struct({
    tabs: Tabs,
    /** Tabs main attached to this window at `term:create`: their first claim asks for no attach (design §5.2 item 5). */
    made: Schema.Array(Schema.String),
    /** How many `term:create` calls wait for their answer: a list meanwhile adds no new tab (the legacy `creating`). */
    making: Schema.Finite,
    /** The new tabs the last list had meanwhile: one that is not of a `term:create` comes with a list asked after it. */
    held: Schema.Array(Schema.String),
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
    /** The layout of the window (P34, P35) and its menu and dialogs (N4). */
    layout: LayoutModel,
    layoutUi: LayoutUi,
    /** Where the menu "+" is open from, null closed. */
    plus: PlusAt,
    /** It was opened by a key. */
    plusKeys: Schema.Boolean,
    /** The list of "in background: N" is open (P23). */
    /** The items of the plugins in "+" (`host.pages.addButton`), and the one pressed last with the count of presses. */
    buttons: Schema.Array(PlusButton),
    pressed: Schema.Struct({ id: Schema.String, n: Schema.Finite }),
    /** The page tab whose close went to its plugin last, with the count of them. */
    closing: Schema.Struct({ sid: Schema.String, n: Schema.Finite, back: Schema.Boolean }),
    /** The look chosen last for a page tab, for its plugin (P17), and how many there were. */
    looking: Schema.Struct({ sid: Schema.String, color: Schema.String, icon: Schema.String, n: Schema.Finite }),
    /** The rows of the plugins for the sections of the header, and the row pressed last with how many presses (P8). */
    nav: NavRows,
    navPress: Schema.Struct({ id: Schema.String, n: Schema.Finite }),
    /** The right panel: its tabs, its width and the squeeze of its strip (right.ts). */
    panel: Panel,
    /** The main tab, the companions and the plugins "Roadmap" and "History" on the page (P30, companions.ts). */
    mate: Mate,
    /** "Companion session…" is being asked: the place of its menu. */
    companion: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
    /** The menu or the dialog a plugin asked for, null none (plugin-asks.ts). */
    ask: Schema.NullOr(Ask),
    /** Whether the folder of the project is trusted; null until main has told it. */
    trust: Schema.NullOr(TrustView),
    /** The question about it on the page, with the tab that waits for the answer; it has come by itself once. */
    trusting: Schema.NullOr(Schema.Struct({ trust: TrustView, launch: Schema.NullOr(Launch) })),
    trustShown: Schema.Boolean,
    /** The question about another folder, which a link waits for. */
    trustAsk: Schema.NullOr(TrustAsk),
    /** The first list and its KERMACH_AUTOSTART are done: a window without tabs shows the empty window then. */
    ready: Schema.Boolean,
    /** The words of each "Error" tab, written in red in its terminal. */
    failures: Schema.Record(Schema.String, Schema.String),
    /** "Turn on change history" is under way. */
    history: Schema.NullOr(
      Schema.Struct({ id: Schema.String, name: Schema.String, git: Schema.optionalKey(Schema.Boolean) }),
    ),
    /** Another number gives the focus back to the terminal on the screen. */
    focus: Schema.Finite,
    /**
     * The redraws of the legacy page that may change nothing the plugins see: another number tells their watchers
     * (`host.onTerminals`), as its `render()` does. In one update with a change of the tabs it is told once.
     */
    draws: Schema.Finite,
    /** The menus of tabs and the closes under way; the number of the next one. */
    acting: Schema.Array(Acting),
    acts: Schema.Finite,
    /** The folder of the project, and the panel hidden for it and the groups folded, as main keeps them. */
    path: Schema.String,
    prefs: WindowPrefs,
    /** The window's project; null until main has told it. The plugins load when it is there. */
    project: Schema.NullOr(Project),
    /** The tab carried with the mouse (P20), null none. */
    drag: Schema.NullOr(Drag),
    rows: Rows,
    /** The row of the list the arrows were at last, for as long as the tab that was on the screen then is there. */
    row: Schema.Struct({ sid: Schema.String, open: Schema.String }),
    /** The section "Projects" (P7): main's list, where its menu is open, the handle held. */
    rail: Rail,
    railMenu: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
    railDrag: Schema.Boolean,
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
    info: {
      query: ProjectInfo,
      args: () => ({}),
      onChange: (result) => {
        if (result.waiting || !AsyncResult.isSuccess(result)) return undefined;
        const p = result.value;
        return p && !('error' in p)
          ? Msg.GotProject({
              project: {
                id: p.id,
                name: p.name,
                path: p.path,
                color: p.color,
                icon: p.icon,
                image: p.image,
                bypass: p.bypass === true,
              },
            })
          : undefined;
      },
    },
    // The question about the folder does not hold the start: main is asked when the window is ready.
    trust: {
      query: TrustLook,
      args: ($) => ($.model.ready ? {} : undefined),
      onChange: (result) =>
        result.waiting || !AsyncResult.isSuccess(result) ? undefined : Msg.TrustTold({ trust: result.value }),
    },
    // The list of the section "Projects" (P7): asked again on `projects:railChanged` and on the focus of the window.
    rail: {
      query: ProjectsRail,
      args: () => ({}),
      onChange: (result) => {
        if (result.waiting || !AsyncResult.isSuccess(result)) return undefined;
        const r = result.value;
        return r && !('error' in r) && Array.isArray(r.projects)
          ? Msg.RailListed({ current: r.current ?? '', projects: r.projects })
          : undefined;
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
    layout: NO_LAYOUT_MODEL,
    layoutUi: NO_LAYOUT_UI,
    plus: null,
    plusKeys: false,
    buttons: [],
    pressed: { id: '', n: 0 },
    closing: { sid: '', n: 0, back: false },
    looking: { sid: '', color: '', icon: '', n: 0 },
    made: [],
    making: 0,
    held: [],
    nav: NO_ROWS,
    navPress: { id: '', n: 0 },
    panel: NO_PANEL,
    mate: NO_MATE,
    companion: null,
    ask: null,
    trust: null,
    trusting: null,
    trustShown: false,
    trustAsk: null,
    ready: false,
    failures: {},
    history: null,
    focus: 0,
    draws: 0,
    acting: [],
    acts: 0,
    path: '',
    prefs: NO_PREFS,
    project: null,
    drag: null,
    rail: NO_RAIL,
    railMenu: null,
    railDrag: false,
    rows: NO_PLACES,
    row: NO_ROW,
  }),
  update: {
    // The layout of the file is read before the first tabs (P35): they take their parts at once, not across the whole window.
    Measured: ($, { measured }) =>
      $.model.measured
        ? $.model
        : $.evolve({ measured }).run(
            LayoutGet.make().pipe(
              Command.match({
                onSuccess: (saved) => Msg.LayoutRead({ saved }),
                onFailure: () => Msg.LayoutRead({ saved: null }),
              }),
            ),
            PrefsRead.make().pipe(
              Command.match({
                onSuccess: ({ prefs }) => Msg.PrefsLoaded({ prefs }),
                onFailure: () => Msg.Done(),
              }),
            ),
          ),
    LayoutRead: ($, { saved }) => {
      const { measured } = $.model;
      const layout = readLayout(saved);
      const next = $.evolve({ layout });
      if (!measured) return next;
      // In a layout the tabs of the first list are started with the size of its focused part (P29).
      const part = partOf(layout.lay);
      return part
        ? next.run(
            PartSize.make({ font: fontPx($.reads.settings), theme: themeOf($.reads.look), part }).pipe(
              Command.match({
                onSuccess: (size) => Msg.FirstSized({ size: size ?? measured }),
                onFailure: () => Msg.FirstSized({ size: measured }),
              }),
            ),
          )
        : next.run(revive(measured));
    },
    FirstSized: ($, { size }) => $.evolve({}).run(revive(size)),
    // Tabs of the file that never came do not hold their parts, but their keys are still written (t398).
    Late: ($, { wait }) => {
      const { layout } = $.model;
      return wait === layout.wait ? $.evolve({ layout: { ...layout, late: true } }) : $.model;
    },
    Revived: ($, { some }) => {
      // With tabs the window is ready when their list has come (the legacy `await sync()` before `listed`).
      const next = $.evolve({ revived: true, listing: some || $.model.changed });
      const wait = lateAfter($.model.layout.wait);
      // A call that fails opens nothing, as the legacy `.catch(() => '')`.
      return some
        ? next.run(wait)
        : next.run(
            wait,
            AppAutostart.make().pipe(
              Command.match({
                onSuccess: (kind) => Msg.Autostarted({ kind: typeof kind === 'string' ? kind : '' }),
                onFailure: () => Msg.Autostarted({ kind: '' }),
              }),
            ),
          );
    },
    Autostarted: ($, { kind }) => {
      if (kind) return $.evolve({ making: $.model.making + 1 }).run(create(pageOf($), { kind }, true));
      const ask = mateAsk($.model.mate);
      return $.evolve({ ready: true, mate: ask.mate }).run(...ask.cmds);
    },
    FirstFailed: ($, { text, sid }) => {
      const { t } = translator($.reads.lang);
      const ask = mateAsk($.model.mate);
      // It is shown as any other tab (`errorTab`): in a layout it takes the focused part, and that is written.
      const { fields, cmds } = put(
        { ...$.model, revived: true },
        failedTab($.model.tabs, sid, t('page.oshibka', 'Error'), text),
        0,
      );
      return $.evolve({
        ...fields,
        revived: true,
        listing: $.model.listing || $.model.changed,
        ready: true,
        failures: { ...$.model.failures, [sid]: text },
        mate: ask.mate,
      }).run(...cmds, ...ask.cmds);
    },
    PressedPlus: ($, { at, keys }) => $.evolve({ plus: $.model.plus === at ? null : at, plusKeys: keys }),
    LeftPlus: ($, { esc }) => $.evolve({ plus: null, focus: $.model.focus + (esc ? 1 : 0) }),
    Picked: ($, { id }) => {
      if ($.model.buttons.some((b) => b.id === id))
        return $.evolve({ plus: null, pressed: { id, n: $.model.pressed.n + 1 } });
      const closed = $.evolve({ plus: null });
      if (id === 'addCompanion')
        return closed.run(
          HtmlCommand.measure(NewTabRef, (rect) =>
            Option.isSome(rect) ? Msg.CompanionAt({ x: rect.value.left, y: rect.value.bottom + 4 }) : Msg.Done(),
          ),
        );
      const launch = launchOf(id);
      return launch ? closed.evolve({ making: $.model.making + 1 }).run(create(pageOf($), launch, false)) : closed;
    },
    Created: ($, { tab, first }) => {
      const ask = first ? mateAsk($.model.mate) : { mate: $.model.mate, cmds: [] };
      const made = madeOne($.model.making, $.model.held, tab.sid);
      const { fields, cmds } = put($.model, created($.model.tabs, tab), 0);
      return $.evolve({
        ...fields,
        made: [...$.model.made, tab.sid],
        making: made.making,
        held: made.held,
        asked: 0,
        ready: $.model.ready || first,
        mate: ask.mate,
      }).run(...cmds, ...ask.cmds, ...made.cmds);
    },
    CreateFailed: ($, { kind, text, sid, first, said }) => {
      const { t } = translator($.reads.lang);
      const ask = first ? mateAsk($.model.mate) : { mate: $.model.mate, cmds: [] };
      // The refused agent of the browser (`said`) was asked by the plugins' host, which has taken it out of `making` itself.
      const { making, held, cmds } = said
        ? { making: $.model.making, held: $.model.held, cmds: [] }
        : madeOne($.model.making, $.model.held, '');
      const at = put($.model, failedTab($.model.tabs, sid, t('page.oshibka', 'Error'), text), 0);
      const next = $.evolve({
        ...at.fields,
        failures: { ...$.model.failures, [sid]: text },
        making,
        held,
        ready: $.model.ready || first,
        mate: ask.mate,
      });
      return said ? next.run(...ask.cmds) : next.run(say(`не открыл ${kind}: ${text}`), ...ask.cmds, ...cmds);
    },
    // Not an "Error" tab: the person is asked, and the tab opens after "Trust". Meanwhile nothing is being made, so the list adds
    // the tabs of others.
    CreateHeld: ($, { launch, text, trust, first }) => {
      const ask = first ? mateAsk($.model.mate) : { mate: $.model.mate, cmds: [] };
      const { making, held, cmds } = madeOne($.model.making, $.model.held, '');
      return $.evolve({
        trusting: { trust, launch },
        trustShown: true,
        making,
        held,
        ready: $.model.ready || first,
        mate: ask.mate,
      }).run(say(`не открыл ${launch.kind}: ${text}`), ...ask.cmds, ...cmds);
    },
    // The question comes by itself once for a window, and not after "Not now", which main has written.
    TrustTold: ($, { trust }) => {
      const { trusting, trustShown } = $.model;
      if (trust.st === 'yes') {
        const { fields, cmds } = opens($.model, pageOf($), trust);
        return $.evolve({ ...fields, focus: $.model.focus + (trusting ? 1 : 0) }).run(...cmds);
      }
      const comes = !trustShown && !!trust.ask && trust.st !== 'no';
      // "Not now" in another window: the question of this one goes too, but not the one a new tab waits for.
      const gone = trust.st === 'no' && trusting?.launch === null;
      return $.evolve({
        trust,
        trustShown: trustShown || comes,
        trusting: comes ? { trust, launch: null } : gone ? null : trusting,
      });
    },
    PressedTrust: ($) => {
      const { trust } = $.model;
      return trust?.ask ? $.evolve({ trusting: { trust, launch: null } }) : $.run(TrustAgain.make());
    },
    TrustAsked: ($, { ask }) => $.evolve({ trustAsk: ask }),
    TrustClosed: ($, { trust, yes }) => {
      const now = trust ?? $.model.trust;
      const { fields, cmds } =
        yes && now ? opens($.model, pageOf($), now) : { fields: { trust: now, trusting: null }, cmds: [] };
      return $.evolve({ ...fields, focus: $.model.focus + 1 }).run(...cmds);
    },
    TrustAnswered: ($, { n, yes }) =>
      $.evolve({ trustAsk: null, focus: $.model.focus + 1 }).run(TrustSaid.make({ n, yes })),
    OpenedHistory: ($, project) => $.evolve({ history: project }),
    ClosedHistory: ($) => $.evolve({ history: null, focus: $.model.focus + 1 }),
    // The folder of the project tells whether the left panel is hidden for it (the preferences key by the folder).
    GotProject: ($, { project }) =>
      project.path === $.model.path
        ? $.evolve({ project })
        : $.evolve({ project, path: project.path }).run(
            SideClass.make({ off: sideHidden($.model.prefs, project.path) }).pipe(Command.match(done)),
          ),
    MateTags: ($, on) => {
      const mate = withTags($.model.mate, on);
      return mate === $.model.mate ? $.model : $.evolve({ mate });
    },
    MateMain: ($, { payload }) => {
      const mate = withMain($.model.mate, mainSidOf(payload));
      return mate === $.model.mate ? $.model : $.evolve({ mate });
    },
    // The topic of a companion without a name of its own becomes the name of its tab, once; then the plugin is told.
    MateComps: ($, { payload }) => {
      const got = withComps($.model.mate, payload);
      const todo = got.todo.filter((c) => {
        const tab = $.model.tabs.panes.find((p) => p.sid === c.sid);
        return tab !== undefined && !tab.page;
      });
      const mate = todo.reduce((m, c) => withNaming(m, c.sid, true), got.mate);
      const next = mate === $.model.mate ? $.model : { ...$.model, mate };
      return todo.length === 0
        ? next === $.model
          ? $.model
          : $.evolve({ mate })
        : $.evolve({ mate }).run(
            ...todo.map((c) =>
              TermUpdate.make({ sid: c.sid, fields: { title: c.topic } }).pipe(
                Command.match({
                  onSuccess: () => Msg.MateTitled({ sid: c.sid, title: c.topic }),
                  onFailure: () => Msg.MateNamed({ sid: c.sid }),
                }),
              ),
            ),
          );
    },
    MateTitled: ($, { sid, title }) =>
      $.evolve({ tabs: updated($.model.tabs, sid, { title }) }).run(
        PluginCall.make({ id: ROADMAP, cmd: 'companionNamed', args: [sid] }).pipe(
          Command.match({ onSuccess: () => Msg.MateNamed({ sid }), onFailure: () => Msg.MateNamed({ sid }) }),
        ),
      ),
    MateNamed: ($, { sid }) => $.evolve({ mate: withNaming($.model.mate, sid, false) }),
    ActMained: ($, { sid }) => $.evolve({ mate: withMain($.model.mate, sid) }),
    CompanionAt: ($, { x, y }) => $.evolve({ companion: { x, y } }),
    ClosedCompanion: ($) => $.evolve({ companion: null, focus: $.model.focus + 1 }),
    PluginAsked: ($, { ask }) => ($.model.ask === ask ? $.model : $.evolve({ ask })),
    PluginAnswered: ($, { ask, value }) =>
      $.model.ask?.n === ask
        ? $.evolve({ ask: null }).run(PluginAnswer.make({ ask, value }))
        : $.run(PluginAnswer.make({ ask, value })),
    PluginTold: ($, { told }) => {
      const { tabs, buttons } = $.model;
      switch (told.what) {
        case 'making':
          return $.evolve({ making: $.model.making + 1 });
        case 'unmade': {
          const { cmds, ...rest } = madeOne($.model.making, $.model.held, '');
          return $.evolve(rest).run(...cmds);
        }
        case 'opened': {
          const { cmds, ...rest } = madeOne($.model.making, $.model.held, told.tab.sid);
          const next = pluginOpened(tabs, told.tab, told.focus);
          // Not shown (`focus: false`): the keys stay where they are, and it goes only into a part that waits for it.
          const at =
            next.active === told.tab.sid ? put($.model, next, 0) : redrawnIn(next, $.model.layout, $.model.revived);
          return $.evolve({
            ...rest,
            ...at.fields,
            made: [...$.model.made, told.tab.sid],
            asked: 0,
          }).run(...at.cmds, ...cmds);
        }
        case 'page':
        case 'pageSet': {
          // The page of the file goes into its part when it comes, and a new address of one in a part is written (`render`).
          const page = told.what === 'page' ? pageAdded(tabs, told, told.pos) : pageChanged(tabs, told.sid, told);
          const next = settled(page, $.model.layout, $.model.revived);
          const w = writing(next.tabs, next.layout, $.model.revived, false);
          const asked = next.tabs.active === tabs.active ? $.model.asked : 0;
          return $.evolve({ tabs: next.tabs, layout: w.layout, asked }).run(...w.cmds);
        }
        case 'focused': {
          const { cmds, ...rest } = partFocused($.model, $.model.layout.lay?.parts.indexOf(told.sid) ?? -1);
          return $.evolve(rest).run(...cmds);
        }
        case 'button': {
          const { what: _, ...b } = told;
          // The same id again keeps its place (t304).
          return $.evolve({
            buttons: buttons.some((x) => x.id === b.id) ? buttons.map((x) => (x.id === b.id ? b : x)) : [...buttons, b],
          });
        }
        case 'unbutton':
          return $.evolve({ buttons: buttons.filter((x) => x.id !== told.id) });
        // The show, the keys and the refused agent of the browser come as their own messages (toldOf).
        case 'show':
        case 'key':
        case 'failed':
        case 'refocus':
          return $.model;
        case 'unbackground': {
          const background = tabs.background.filter((b) => b.sid !== told.sid);
          return $.evolve({
            tabs: { ...tabs, background },
            draws: redrawn($.model.draws, tabs.background, background),
          });
        }
        default: {
          if (closed(tabs, told.sid) === tabs) return $.model;
          const { fields, cmds } = gone($.model, told.sid);
          return $.evolve(fields).run(...cmds);
        }
      }
    },
    Changed: ($) => ($.model.listing ? $.model : $.evolve({ changed: true, listing: $.model.revived })),
    Listed: ($) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list)) return $.model;
      // While a tab is being made the list does not add it: its answer brings it (project-page.js `creating`).
      const held =
        $.model.making > 0
          ? list.value.filter((t) => !t.hidden && !$.model.tabs.panes.some((p) => p.sid === t.sid)).map((t) => t.sid)
          : [];
      const known = list.value.filter((t) => !held.includes(t.sid));
      const next = listedIn($.model.tabs, $.model.layout, known, !$.model.ready, held.length > 0);
      const { tabs } = next;
      const w = writing(tabs, next.layout, true, false);
      const ask = mateAsk($.model.mate);
      // The tabs told as looked at beside the one that `Glanced` tells (P24).
      const saw = [finished($.model.tabs, known), ...next.passed]
        .filter((sid) => tabs.panes.some((p) => p.sid === sid && !p.page))
        .map((sid) =>
          WindowFocused.make().pipe(
            Command.match({
              onSuccess: (on) => (on ? Msg.Saw({ sid }) : Msg.Done()),
              onFailure: () => Msg.Done(),
            }),
          ),
        );
      return $.evolve({
        tabs,
        layout: w.layout,
        held,
        draws: redrawn($.model.draws, $.model.tabs.background, tabs.background),
        asked: tabs.active === $.model.tabs.active ? $.model.asked : 0,
        ready: true,
        mate: ask.mate,
      }).run(...saw, ...w.cmds, ...(next.waits ? [lateAfter(w.layout.wait)] : []), ...ask.cmds);
    },
    // A first list that failed leaves the window not ready, as the legacy page; a later one ends the wait of `Revived`.
    ListFailed: ($, { text }) =>
      $.evolve({
        revived: true,
        listing: $.model.listing || $.model.changed,
        ready: $.model.ready || $.model.revived,
      }).run(say(`список терминалов не получен: ${text}`)),
    Opened: ($, { sid, told }) => {
      const { tabs, measured, said, made } = $.model;
      // Main attached the window to a tab it made at `term:create`; only a redraw asks again.
      const byCreate = told.what === 'opened' && made.includes(sid);
      const { cols, rows } = told;
      const font = measured?.font ? 'да' : 'НЕТ';
      const pane = tabs.panes.find((p) => p.sid === sid);
      return $.evolve({
        said: true,
        ...(byCreate && { made: made.filter((m) => m !== sid) }),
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
        ...(pane?.alive && !byCreate && !(told.what === 'redraw' && pane.connecting)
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
    // A key of a terminal does what the same key does outside it (keys.ts); its close is of the tab that sent it. A page
    // tab of the browser that names none closes the one on the screen (project-page.js:2758).
    PressedTab: ($, { sid: from, key, shift }) => {
      if (key === 'close') {
        const sid = from || $.model.tabs.active;
        const next = $.model.tabs.panes.some((p) => p.sid === sid) ? act($, sid, 'shut', 0, 0, false) : null;
        return next ? $.evolve(next) : $.model;
      }
      const m = $.model;
      const k = keyed(
        m,
        key === 'recent'
          ? walkedIn(m.tabs, m.layout, shift ? -1 : 1)
          : steppedIn(m.tabs, m.layout, key === 'next' ? 1 : -1, stepRows(m)),
      );
      return k ? $.evolve(k.fields).run(...k.cmds) : m;
    },
    Walked: ($, { dir }) => {
      const k = keyed($.model, walkedIn($.model.tabs, $.model.layout, dir));
      return k ? $.evolve(k.fields).run(...k.cmds) : $.model;
    },
    WalkEnded: ($) => {
      const k = keyed($.model, walkEndedIn($.model.tabs, $.model.layout));
      return k ? $.evolve(k.fields).run(...k.cmds) : $.model;
    },
    WalkCancelled: ($) => {
      const k = keyed($.model, walkCancelledIn($.model.tabs, $.model.layout));
      return k ? $.evolve(k.fields).run(...k.cmds) : $.model;
    },
    Stepped: ($, { dir }) => {
      const k = keyed($.model, steppedIn($.model.tabs, $.model.layout, dir, stepRows($.model)));
      return k ? $.evolve(k.fields).run(...k.cmds) : $.model;
    },
    // For a rename neither an "Error" tab nor a page tab: they have no terminal to name (`tabCommand`).
    KeyedTab: ($, { start, row }) => {
      const sid = row || $.model.tabs.active;
      const page = $.model.tabs.panes.some((p) => p.sid === sid && p.page);
      if (!sid || (start === 'rename' && (page || sid.startsWith('-')))) return $.model;
      const next = act($, sid, start, 0, 0, false, row !== '');
      return next ? $.evolve({ ...next, ...(row && { row: rowAt($.model, row) }) }) : $.model;
    },
    PressedProject: ($, { n }) => {
      const r = railRows($.model.rail, $.model.prefs.rail)[n - 1];
      return r && r.id !== $.model.rail.me ? $.run(RailOpen.make({ id: r.id }).pipe(Command.match(done))) : $.model;
    },
    // Before the list has a `current`, this window's project is the one main told (the legacy `r.current || p.id`).
    RailListed: ($, { current, projects }) =>
      $.evolve({ rail: { all: projects, me: current || ($.model.project?.id ?? '') } }),
    PressedRailRow: ($, { id }) =>
      id === $.model.rail.me ? $.model : $.run(RailOpen.make({ id }).pipe(Command.match(done))),
    PressedRailCap: ($) => {
      const cfg = folded($.model.prefs.rail);
      return $.evolve({ prefs: { ...$.model.prefs, rail: cfg } }).run(writeRail(cfg));
    },
    PressedRailMore: ($) =>
      $.run(
        HtmlCommand.measure(RailMore, (rect) =>
          Option.isSome(rect) ? Msg.RailMoreAt({ x: rect.value.left, y: rect.value.bottom }) : Msg.Done(),
        ),
      ),
    RailMoreAt: ($, at) => $.evolve({ railMenu: at }),
    // The menu left or chosen: the terminal on the screen gets the focus back, as the legacy `refocus()`.
    ChoseRail: ($, { id }) => {
      const next = id === null ? null : chosen($.model.prefs.rail, id);
      const closed = { railMenu: null, focus: $.model.focus + 1 };
      return next
        ? $.evolve({ ...closed, prefs: { ...$.model.prefs, rail: next } }).run(writeRail(next))
        : $.evolve(closed);
    },
    // The height is drawn while the handle moves and written to main once, when it is let go.
    RailGripped: ($, { grab }) => {
      const { prefs } = $.model;
      if (grab.phase === 'down') return $.evolve({ railDrag: true });
      if (grab.phase === 'move')
        return $.evolve({ prefs: { ...prefs, rail: { ...prefs.rail, height: 'px', px: grab.px } } });
      return prefs.rail.height === 'px'
        ? $.evolve({ railDrag: false }).run(writeRail(prefs.rail))
        : $.evolve({ railDrag: false });
    },
    RailFocused: ($) => $.run(RailAgain.make()),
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
    Show: ($, { sid, at, plugin }) => {
      const tabs = shown($.model.tabs, sid);
      if (tabs.panes.some((p) => p.sid === sid)) {
        // An agent that a plugin shows after a snapshot goes beside its page, which stays in view (t398, project-page.js:2390).
        const beside = plugin === true && tabs.panes.some((p) => p.sid === sid && p.pics);
        const { fields, cmds } = put($.model, tabs, at, beside);
        return $.evolve(fields).run(...cmds);
      }
      // A plugin shows only what is on the page (`host.pages.show`, project-page.js:2390).
      if (plugin) return $.model;
      // It is not here yet: the list is asked, now or as soon as the first one has answered.
      return $.model.listing
        ? $.evolve({ tabs }).run(TermListAgain.make())
        : $.evolve({ tabs, changed: true, listing: $.model.revived });
    },
    // A click on the tab on the screen gives its terminal the focus again, as the legacy `show`.
    ClickedTab: ($, { sid, at }) => {
      const { fields, cmds } = put($.model, shown($.model.tabs, sid), at);
      return $.evolve(fields).run(...cmds);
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
    ActEnded: ($, { n, focus }) => {
      const acting = $.model.acting.filter((a) => a.n !== n);
      const row = $.model.acting.some((a) => a.n === n && a.row);
      return focus && row
        ? $.evolve({ acting }).run(focusList())
        : $.evolve({ acting, focus: $.model.focus + (focus ? 1 : 0) });
    },
    RowWalked: ($, { from, key }) => {
      const row = rowBy(stopsNow($.model), from, key);
      return row ? $.evolve({ row: rowAt($.model, row) }).run(focusList()) : $.model;
    },
    // The focus goes to the head of the group it folded, and to a row of the one it opened.
    RowFolded: ($, { g, off, sid }) => {
      const { prefs, tabs, rows } = $.model;
      const first = inGroups(inStrip(tabs), tabs.background, rows).find((x) => x.g === g)?.rows[0];
      const row = rowAt($.model, off ? headOf(g) : sid || (first ? sidOf(first) : ''));
      if ((prefs.grpOff[g] === true) === off) return $.evolve({ row }).run(focusList());
      const next = withGroup(prefs, g);
      return $.evolve({ row, prefs: next }).run(
        PrefsWrite.make({ patch: { grpOff: next.grpOff } }).pipe(Command.match(done)),
        focusList(),
      );
    },
    AskedRowMenu: ($, { sid }) =>
      $.evolve({ row: rowAt($.model, sid) }).run(
        HtmlCommand.measure(ListStop, (rect) =>
          Option.isSome(rect) ? Msg.RowMenuAt({ sid, x: rect.value.left + 16, y: rect.value.bottom }) : Msg.Done(),
        ),
      ),
    RowMenuAt: ($, { sid, x, y }) => {
      const next = act($, sid, 'menu', x, y, false, true);
      return next ? $.evolve(next) : $.model;
    },
    LeftList: ($) => $.evolve({ row: NO_ROW, focus: $.model.focus + 1 }),
    // A hidden panel is shown first.
    ToList: ($) => {
      const { path, prefs } = $.model;
      if (!sideHidden(prefs, path)) return $.evolve({ row: NO_ROW }).run(focusList());
      return $.evolve({ row: NO_ROW, prefs: withSide(prefs, path, false) }).run(...sideCmds(path, false), focusList());
    },
    ActLooked: ($, { sid, fields }) => $.evolve({ tabs: updated($.model.tabs, sid, fields) }),
    ActWorded: ($, { sid, text }) => $.evolve({ tabs: worded($.model.tabs, sid, text) }),
    // Its output is dropped meanwhile, as the legacy `onData` drops it (project-page.js:2325).
    ActClosing: ($, { sid }) => $.evolve({ tabs: closing($.model.tabs, sid) }).run(TermQuiet.make({ sid, on: true })),
    ActKept: ($, { sid, text }) =>
      $.evolve({ tabs: kept($.model.tabs, sid, text) }).run(TermQuiet.make({ sid, on: false })),
    ActDropped: ($, { sid }) => {
      const { fields, cmds } = gone($.model, sid);
      return $.evolve(fields).run(...cmds);
    },
    ActPageClose: ($, { sid, back }) => $.evolve({ closing: { sid, n: $.model.closing.n + 1, back } }),
    ActPageLook: ($, { sid, color, icon }) =>
      $.evolve({
        tabs: updated($.model.tabs, sid, { color, icon }),
        looking: { sid, color, icon, n: $.model.looking.n + 1 },
      }),
    ActWarmed: ($, { sid, on }) => $.evolve({ tabs: updated($.model.tabs, sid, { warm: on }) }),
    ActCtxSet: ($, { sid, value }) => $.evolve({ tabs: updated($.model.tabs, sid, { ctxWin: value }) }),
    ActConnecting: ($, { sid, on }) => $.evolve({ tabs: updated($.model.tabs, sid, { connecting: on }) }),
    Hide: ($, { sid }) => {
      const before = $.model.tabs;
      const out = hidden(before, sid);
      if (out === before) return $.model;
      const next = leaving(before, out, sid, $.model.layout, $.model.revived);
      // Nobody asked for the one that takes its place.
      const asked = next.tabs.active === before.active ? $.model.asked : 0;
      // Its question about a paste goes with its terminal, and nothing is pasted (D-055); its menu of a link too.
      const { asking, menu } = $.model;
      return $.evolve({
        tabs: next.tabs,
        layout: next.layout,
        asked,
        asking: asking?.sid === sid ? null : asking,
        menu: menu?.sid === sid ? null : menu,
      }).run(TermListAgain.make(), ...next.cmds);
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
      return $.evolve({ tabs: lost($.model.tabs, notice), draws: $.model.draws + 1 });
    },
    IconsChanged: ($) => $.evolve({ draws: $.model.draws + 1 }),
    // As the legacy dialogs: the window of the agents takes the place of "Settings" (shared/settings/dialog.ts).
    OpenedSettings: ($) => $.evolve({ settings: true }),
    NavRowsGot: ($, nav) => $.evolve({ nav: { tasks: nav.tasks, automations: nav.automations } }),
    NavPressed: ($, { id }) => $.evolve({ navPress: { id, n: $.model.navPress.n + 1 } }),
    // The width is written once, when the drag ends; the preferences keep it, and the other windows hear it (P10).
    Righted: ($, { told }) => {
      const { panel, write } = rightTold($.model.panel, told);
      const next = $.evolve({
        panel,
        ...(write === null ? {} : { prefs: { ...$.model.prefs, rightWidth: write } }),
      });
      return write === null
        ? next
        : next.run(PrefsWrite.make({ patch: { rightWidth: write } }).pipe(Command.match(done)));
    },
    PressedRtab: ($, { op }) => $.evolve({ panel: asked($.model.panel, 'show', op) }),
    PressedRight: ($, { what }) => {
      const p = $.model.panel;
      if (what === 'wide') return $.evolve({ panel: { ...p, wide: !p.wide } });
      return $.evolve({ panel: { ...asked(p, what), wide: what === 'close' ? false : p.wide } });
    },
    PressedRightMore: ($) =>
      $.run(
        HtmlCommand.measure(RightMore, (rect) =>
          Option.isSome(rect) ? Msg.AskedRightMore({ x: rect.value.left, y: rect.value.bottom + 4 }) : Msg.Done(),
        ),
      ),
    AskedRightMore: ($, { x, y }) =>
      $.model.panel.rows.more.length ? $.evolve({ panel: { ...$.model.panel, more: { x, y } } }) : $.model,
    // Esc asks the terminal to take the focus (project-page.js:2145); after a press outside the menu itself gives it back.
    ChoseRightMore: ($, { id, esc }) => {
      const p = { ...$.model.panel, more: null };
      return $.evolve({ panel: id ? asked(p, 'row', id) : p, focus: $.model.focus + (esc ? 1 : 0) });
    },
    ClosedSettings: ($) => $.evolve({ settings: false }),
    OpenedAgents: ($, { focus }) => $.evolve({ settings: false, agents: focus, plus: null }),
    ClosedAgents: ($) => $.evolve({ agents: null }),
    OpenedLayout: ($) =>
      $.run(
        LayoutSpot.make().pipe(
          Command.match({
            onSuccess: ({ x, y }) => Msg.LayoutAt({ x, y }),
            onFailure: () => Msg.LayoutAt({ x: 0, y: 0 }),
          }),
        ),
      ),
    LayoutAt: ($, { x, y }) => $.evolve({ layoutUi: { ...$.model.layoutUi, menu: { x, y } } }),
    ChoseLayout: ($, { id }) => {
      const { tabs, layout, layoutUi } = $.model;
      const at = layoutUi.menu;
      const closedMenu = { ...layoutUi, menu: null };
      // The tab on the screen gets the focus back, unless a dialog comes next (project-page.js:843, :1898-1928).
      const focus = $.model.focus + 1;
      if (!id) return $.evolve({ layoutUi: closedMenu, focus });
      const strip = stripOf(tabs);
      const apply = (kind: string, fr?: readonly number[], kinds?: readonly string[]) => {
        const st = changed(stateOf(tabs, layout), strip, kind, fr, kinds);
        const next = merged(tabs, layout, st);
        const w = writing(next.tabs, next.layout, $.model.revived, true);
        return { next, w };
      };
      if (id.startsWith('k:')) {
        const { next, w } = apply(id.slice(2));
        return $.evolve({ tabs: next.tabs, layout: w.layout, layoutUi: closedMenu, focus }).run(...w.cmds);
      }
      const presets = presetsOf($.reads.settings?.layoutPresets);
      if (id.startsWith('p:')) {
        const x = presets[Number(id.slice(2))];
        if (!x) return $.evolve({ layoutUi: closedMenu, focus });
        const { next, w } = apply(x.kind, x.fr, x.parts);
        const { panel, write } = withFiles($.model.panel, x.files);
        return $.evolve({
          tabs: next.tabs,
          layout: w.layout,
          layoutUi: closedMenu,
          focus,
          panel,
          ...(write === null ? {} : { prefs: { ...$.model.prefs, rightWidth: write } }),
        }).run(
          ...(write === null ? [] : [PrefsWrite.make({ patch: { rightWidth: write } }).pipe(Command.match(done))]),
          ...w.cmds,
        );
      }
      if (id === 'save' && layout.lay) return $.evolve({ layoutUi: { ...closedMenu, naming: true } });
      if (id === 'del' && at) return $.evolve({ layoutUi: { ...closedMenu, deleting: at } });
      return $.evolve({ layoutUi: closedMenu, focus });
    },
    Named: ($, { name }) => {
      const ui = { ...$.model.layoutUi, naming: false };
      const focus = $.model.focus + 1;
      const { lay } = $.model.layout;
      if (!name || !lay) return $.evolve({ layoutUi: ui, focus });
      const presets = presetsOf($.reads.settings?.layoutPresets);
      if (presets.length >= MAX_PRESETS && !presets.some((p) => p.name === name))
        return $.evolve({ layoutUi: { ...ui, full: true } });
      const preset = presetOf(name, lay, stripOf($.model.tabs), filesOf($.model.panel));
      return $.evolve({ layoutUi: ui, focus }).run(
        SettingsChange.make({ patch: { layoutPresets: [...presets.filter((p) => p.name !== name), preset] } }).pipe(
          Command.match(done),
        ),
        say(`раскладка: пресет «${name}» сохранён (${lay.kind})`),
      );
    },
    ClosedFull: ($) => $.evolve({ layoutUi: { ...$.model.layoutUi, full: false }, focus: $.model.focus + 1 }),
    ChoseDelete: ($, { id }) => {
      const name = id === null ? undefined : presetsOf($.reads.settings?.layoutPresets)[Number(id)]?.name;
      const layoutUi = { ...$.model.layoutUi, deleting: null, deleteAsk: name ?? null };
      return $.evolve({ layoutUi, focus: $.model.focus + (name === undefined ? 1 : 0) });
    },
    AnsweredDelete: ($, { yes }) => {
      const name = $.model.layoutUi.deleteAsk;
      const ui = { ...$.model.layoutUi, deleteAsk: null };
      const focus = $.model.focus + 1;
      if (!yes || name === null) return $.evolve({ layoutUi: ui, focus });
      const presets = presetsOf($.reads.settings?.layoutPresets);
      return $.evolve({ layoutUi: ui, focus }).run(
        SettingsChange.make({ patch: { layoutPresets: presets.filter((p) => p.name !== name) } }).pipe(
          Command.match(done),
        ),
        say(`раскладка: пресет «${name}» удалён`),
      );
    },
    FocusedPart: ($, { j }) => {
      const { cmds, ...rest } = partFocused($.model, j);
      return $.evolve(rest).run(...cmds);
    },
    PickedIn: ($, { j, sid }) => {
      const { tabs, layout } = $.model;
      if (!layout.lay) return $.model;
      const out = merged(tabs, layout, chosenInSlot(stateOf(tabs, layout), stripOf(tabs), j, sid));
      const next = settled(out.tabs, out.layout, $.model.revived);
      const w = writing(next.tabs, next.layout, $.model.revived, true);
      return $.evolve({ tabs: next.tabs, layout: w.layout }).run(...w.cmds);
    },
    Dragged: ($, { says }) => {
      const { tabs, layout, drag } = $.model;
      const keys = stripKeys(tabs);
      if (says._tag === 'Began')
        return keys.includes(says.sid)
          ? $.evolve({ drag: { sid: says.sid, at: -1, place: { before: null, after: null }, part: -1, parted: false } })
          : $.model;
      if (!drag) return $.model;
      if (says._tag === 'Aimed') {
        const next = aimed(drag, says.spot, keys, layout.lay);
        const same =
          next.at === drag.at &&
          next.place.before === drag.place.before &&
          next.part === drag.part &&
          next.parted === drag.parted;
        return same ? $.model : $.evolve({ drag: next });
      }
      const drop = says.spot && ended(drag, says.spot, keys, layout.lay);
      if (!drop) return $.evolve({ drag: null });
      if (drop.drop === 'part') {
        const d = dropped(stateOf(tabs, layout), stripOf(tabs), drag.sid, drop.j);
        const out = merged(tabs, layout, d.state);
        const next = settled(out.tabs, out.layout, $.model.revived);
        const w = writing(next.tabs, next.layout, $.model.revived, true);
        return $.evolve({ drag: null, tabs: next.tabs, layout: w.layout }).run(
          ...w.cmds,
          ...(d.line ? [say(d.line)] : []),
        );
      }
      const order = moved(tabs, drag.sid, drop.at);
      if (order === tabs) return $.evolve({ drag: null });
      const at = redrawnIn(order, layout, $.model.revived);
      return $.evolve({ drag: null, ...at.fields, draws: $.model.draws + 1 }).run(
        ...at.cmds,
        TermReorder.make({ sids: reorderOf(order) }).pipe(
          Command.match({
            onSuccess: () => Msg.Reordered({ text: '' }),
            onFailure: (e) => Msg.Reordered({ text: textOf(e) }),
          }),
        ),
      );
    },
    Reordered: ($, { text }) => (text ? $.run(say(`порядок вкладок не сохранён: ${text}`)) : $.model),
    Glanced: ($, { focused, refocus }) => {
      const { tabs } = $.model;
      // The window's focus tells the open tab whether or not it was told before (project-page.js:87).
      const out = refocus ? { tabs, tell: tabs.active } : looked(tabs, focused);
      const p = out.tell ? tabs.panes.find((x) => x.sid === out.tell) : undefined;
      const tell = p && !p.page ? [TermSeen.make({ sid: p.sid }).pipe(Command.match(done))] : [];
      if (out.tabs !== tabs) return $.evolve({ tabs: out.tabs }).run(...tell);
      return tell.length ? $.run(...tell) : $.model;
    },
    Saw: ($, { sid }) => $.run(TermSeen.make({ sid }).pipe(Command.match(done))),
    Unhid: ($, { sid }) => $.run(unhide(sid, (text) => Msg.Unhidden({ sid, text }))),
    Unhidden: ($, { sid, text }) => (text ? $.run(say(unhideRefused(sid, text))) : $.model),
    Gripped: ($, { i, v, end }) => {
      const { tabs, layout } = $.model;
      const { lay } = layout;
      if (!lay) return $.model;
      const next = { ...layout, lay: { ...lay, fr: dragged(lay.kind, lay.fr, i, v) } };
      // The shares go to the file when the divider is let go, not while it moves.
      const w = end ? writing(tabs, next, $.model.revived, true) : { layout: next, cmds: [] };
      return $.evolve({ layout: w.layout }).run(...w.cmds);
    },
    Written: ($, { sig, ok, text }) => {
      const { layout } = $.model;
      if (ok) return $.model;
      // The pause is over: the next change writes again (t399).
      return $.evolve({ layout: layout.written === sig ? { ...layout, written: '' } : layout }).run(
        say(`раскладка не сохранена: ${text}`),
      );
    },
    PrefsLoaded: ($, { prefs }) =>
      $.evolve({ prefs, panel: withWidth($.model.panel, prefs.rightWidth ?? 0) }).run(
        SideClass.make({ off: sideHidden(prefs, $.model.path) }).pipe(Command.match(done)),
      ),
    PrefsChanged: ($, { prefs }) =>
      $.evolve({ prefs, panel: withWidth($.model.panel, prefs.rightWidth ?? 0) }).run(
        SideClass.make({ off: sideHidden(prefs, $.model.path) }).pipe(Command.match(done)),
      ),
    // The class and the screen change at once; main answers with `prefs:changed`, which says the same (P3).
    HidSide: ($, { off }) => {
      const { path } = $.model;
      if (path === '') return $.model;
      return $.evolve({ prefs: withSide($.model.prefs, path, off) }).run(...sideCmds(path, off));
    },
    RowsTold: ($, { rows }) => $.evolve({ rows }),
    FoldedGroup: ($, { g }) => {
      const prefs = withGroup($.model.prefs, g);
      return $.evolve({ prefs }).run(PrefsWrite.make({ patch: { grpOff: prefs.grpOff } }).pipe(Command.match(done)));
    },
    PartFailed: ($, { part, text }) => $.run(say(`часть окна ${part} не нарисована: ${text}`)),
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
    Subscription.make(
      'focus',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('win:focus'))).pipe(Stream.map(() => Msg.RailFocused())),
    ),
    Subscription.make(
      'prefs',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('prefs:changed'))).pipe(
        Stream.map((prefs) => Msg.PrefsChanged({ prefs: prefsOf(prefs) })),
      ),
    ),
    Subscription.make(
      'keys',
      projectKeys.pipe(
        Stream.map((press) => {
          switch (press.what) {
            case 'walk':
              return Msg.Walked({ dir: press.dir });
            case 'step':
              return Msg.Stepped({ dir: press.dir });
            case 'commit':
              return Msg.WalkEnded();
            case 'cancel':
              return Msg.WalkCancelled();
            case 'project':
              return Msg.PressedProject({ n: press.n });
            case 'list':
              return Msg.ToList();
            default:
              return Msg.KeyedTab({ start: press.what, row: press.what === 'rename' ? press.row : '' });
          }
        }),
      ),
    ),
    Subscription.make('pluginTags', pluginTags.pipe(Stream.map((on) => Msg.MateTags(on)))),
    Subscription.make(
      'mateMain',
      Stream.unwrap(EventHub.useSync((hub) => hub.plugin(ROADMAP, 'main'))).pipe(
        Stream.map((payload) => Msg.MateMain({ payload })),
      ),
    ),
    Subscription.make(
      'mateComps',
      Stream.unwrap(EventHub.useSync((hub) => hub.plugin(ROADMAP, 'companions'))).pipe(
        Stream.map((payload) => Msg.MateComps({ payload })),
      ),
    ),
    Subscription.make('pluginAsks', asks.pipe(Stream.map((ask) => Msg.PluginAsked({ ask })))),
    Subscription.make('trustAsks', trustQuestions.pipe(Stream.map((ask) => Msg.TrustAsked({ ask })))),
    Subscription.make('lost', losses.pipe(Stream.map(() => Msg.Lost()))),
    Subscription.make('icons', iconChanges.pipe(Stream.map(() => Msg.IconsChanged()))),
    Subscription.make('tabDrag', tabDrags.pipe(Stream.map((says) => Msg.Dragged({ says })))),
  ],
  view: (h, model) => {
    const theme = themeOf(h.reads.look);
    const font = fontPx(h.reads.settings);
    const { panes, active, background } = model.tabs;
    const { asking, answers, menu, chosen, settings, agents, layout, layoutUi, plus, failures, history, acting } =
      model;
    const lay = layout.lay;
    const presets = presetsOf(h.reads.settings?.layoutPresets);
    const copySelect = h.reads.settings?.copySelect !== false;
    const tr = translator(h.reads.lang);
    const { t } = tr;
    const hints = linkHint(t, isMac());
    // A failed part shows a text in its place and tells the journal (#262, shared/failed.ts); the rest of the window stays.
    const guard = (part: string) => guarded(h, tr, (text) => Msg.PartFailed({ part, text }));
    // The page tabs of the plugins have no terminal: no buffer, no xterm (plugins/pages.ts draws them).
    const terms = panes.filter((p) => !p.page);
    const tabs = terms.map(({ sid, kind, title, state }) => ({ sid, kind, title, state }));
    const strip = inStrip(model.tabs);
    const look = { tr, look: h.reads.look, own: h.reads.own, mate: model.mate };
    const drawn = {
      ...look,
      panes: strip,
      active,
      parts: lay?.parts ?? [],
      acts,
      marks: marksOf(model.drag),
    };
    const plugins = Plugins({
      project: model.project,
      // In the order of the strip (the legacy `moveTab` puts its table in that order): a carried tab changes them, so the
      // watchers of the plugins are told, as after the legacy render.
      terminals: pluginTabs(strip),
      active,
      agents: strip.flatMap((p) => (!p.page && p.alive && p.pics ? [{ sid: p.sid, title: p.title }] : [])),
      recent: model.tabs.recent,
      agent: model.tabs.agent,
      openAgent: openAgent(model.tabs),
      pages: panes.flatMap((p) => {
        if (!p.page) return [];
        const j = lay ? lay.parts.indexOf(p.sid) : -1;
        return [
          {
            sid: p.sid,
            pos: p.page.pos,
            on: lay ? j >= 0 : p.sid === active,
            focus: !!lay && j >= 0 && j === lay.focus,
            style: paneStyle(lay, p.sid, '0px'),
          },
        ];
      }),
      strip: strip.length,
      focus: model.focus,
      draws: model.draws,
      pressed: model.pressed,
      closing: model.closing,
      looking: model.looking,
      font,
      theme,
      cols: model.measured?.cols ?? 80,
      rows: model.measured?.rows ?? 24,
      part: partOf(lay),
    }).pipe(Mount.map(toldOf));
    return h.div
      .attr('data-testid', TESTID.projectRoot)
      .onMount(
        TermCli({
          tabs: strip.map((p) => ({ sid: p.sid, kind: p.kind, title: p.title, alive: p.alive, page: !!p.page })),
          hidden: background.map((b) => ({ sid: b.sid, kind: b.kind, title: b.title })),
        }).pipe(Mount.map(toldOf)),
      )
      .children(
        h.div
          .id('main')
          .onMount(TermBuffer({ tabs, hidden: background.map((b) => b.sid) }))
          .children(
            side(h, {
              tr,
              newTab: (keys) => Msg.PressedPlus({ at: 'newTab', keys }),
              newTabOpen: plus === 'newTab',
              hide: Msg.HidSide({ off: true }),
              tabs: {
                ...drawn,
                folded: model.prefs.grpOff,
                fold: (g) => Msg.FoldedGroup({ g }),
                rows: model.rows,
                told: (rows) => Msg.RowsTold({ rows }),
                bg: background,
                unhide: (sid) => Msg.Unhid({ sid }),
                keys: {
                  stop: stopOf(stopsNow(model), model.row.open === active ? model.row.sid : '', active),
                  walk: (from, key) => Msg.RowWalked({ from, key }),
                  fold: (g, off, sid) => Msg.RowFolded({ g, off, sid }),
                  menu: (sid) => Msg.AskedRowMenu({ sid }),
                  leave: Msg.LeftList(),
                },
              },
              foot: SideRows({ press: model.navPress }).pipe(Mount.map((rows) => Msg.NavRowsGot(rows))),
              projects: railView(h, {
                tr,
                rail: model.rail,
                cfg: model.prefs.rail,
                dragging: model.railDrag,
                mac: isMac(),
                fold: Msg.PressedRailCap(),
                more: Msg.PressedRailMore(),
                open: (id) => Msg.PressedRailRow({ id }),
                grip: (grab) => Msg.RailGripped({ grab }),
              }),
            }),
            // One mount for an element: #main has the buffer, #center says the moments of "looked at" (P24).
            h.div
              .id('center')
              .onMount(Looked({ active }).pipe(Mount.map((look) => Msg.Glanced(look))))
              .children(
                tabrow(h, {
                  tr,
                  look: h.reads.look,
                  own: h.reads.own,
                  open: panes.find((p) => p.sid === active),
                  now: model.rows.now,
                  layout: lay?.kind ?? 'one',
                  onLayout: Msg.OpenedLayout(),
                  layoutOpen: layoutUi.menu !== null,
                  more: Msg.PressedMore(),
                  moreOpen: acting.some((a) => a.more),
                  showSide: Msg.HidSide({ off: false }),
                  // The button does what the item of the plugin in "+" does (project-page.js:1756, :2415).
                  browser: model.buttons.some((b) => b.id === 'addBrowser')
                    ? Msg.Picked({ id: 'addBrowser' })
                    : undefined,
                  rightShow: model.panel.rows.tabs.length > 0 && !model.panel.rows.shown,
                  rightBadge: model.panel.rows.badge,
                  onRightShow: Msg.PressedRight({ what: 'last' }),
                  onBadge: Msg.PressedRight({ what: 'badge' }),
                }),
                model.trust && model.trust.st !== 'yes' && trustBar(h, tr, model.trust, Msg.PressedTrust()),
                PlusMenu(h, {
                  key: 'adds',
                  ...guard('adds'),
                  props: {
                    at: plus,
                    keys: model.plusKeys,
                    roadmap: model.mate.roadmap,
                    bypass: model.project?.bypass === true,
                    buttons: model.buttons,
                  },
                  onEmit: {
                    Chose: ({ id }) => Msg.Picked({ id }),
                    Left: ({ esc }) => Msg.LeftPlus({ esc }),
                    Agents: () => Msg.OpenedAgents({ focus: '' }),
                  },
                }),
                h.div
                  .id('panes')
                  .class(lay && 'split')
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
                      more: (keys) => Msg.PressedPlus({ at: 'more', keys }),
                      open: plus === 'more',
                    }).key('#empty'),
                    ...terms.map((pane) => {
                      const { sid, notice, link } = pane;
                      // In a layout every tab in a part is shown, in its place; the one in the focused part has the line (P34).
                      const j = lay ? lay.parts.indexOf(sid) : -1;
                      const shownNow = lay ? j >= 0 : sid === active;
                      // A frame in the colour of the tab, when it is not the one its kind gives (t1053).
                      const own = frameColor(pane);
                      const pn = h.div
                        .key(sid)
                        .class('pane', shownNow && 'on', lay && j >= 0 && j === lay.focus && 'focus', own && 'tinted')
                        .attrs({ 'data-sid': sid, 'data-testid': TESTID.projectPane })
                        .style({ ...paneStyle(lay, sid), ...(own && { '--tab-c': own, ...paneCorners(lay, j) }) })
                        .onMount(
                          Xterm({
                            sid,
                            font,
                            theme,
                            on: shownNow,
                            asked: sid === active ? model.asked : 0,
                            notice,
                            copySelect,
                            answer: answers[sid] ?? null,
                            chosen: chosen[sid] ?? null,
                            hints,
                            failure: failures[sid] ?? '',
                            // 0: not the tab on the screen, no focus for it (island.ts).
                            focus: sid === active ? model.focus + 1 : 0,
                            link,
                          }).pipe(Mount.map((told) => heard(sid, told))),
                        )
                        // Always there, and before what xterm puts in: the style sheets show it only in a layout.
                        .children(paneHead(h, tr, pane));
                      if (j < 0) return pn;
                      const toPart = Msg.FocusedPart({ j });
                      // The focus that comes into another part chooses it too (project-page.js:724). The focused part does
                      // not say it: the page itself gives its terminal the focus.
                      const pressed = pn.on('mousedown', toPart);
                      return j === lay?.focus ? pressed : pressed.on('focusin', toPart);
                    }),
                    ...(lay
                      ? lay.parts.flatMap((sid, j) =>
                          sid || !panes.length
                            ? []
                            : [
                                slot(h, { tr, own: h.reads.own }, lay, j, panes, stripOf(model.tabs), {
                                  pick: (at, pick) => Msg.PickedIn({ j: at, sid: pick }),
                                  focus: (at) => Msg.FocusedPart({ j: at }),
                                }),
                              ],
                        )
                      : []),
                    ...(lay ? grips(h, lay, ({ i, v, end }) => Msg.Gripped({ i, v, end })) : []),
                    ...ldrop(h, lay, model.drag),
                  ),
              ),
            h.div.id('rightGrip').onMount(
              RightPanel({
                width: shownWidth(model.panel.right),
                wanted: wantedWidth(model.panel.right),
                wide: model.panel.wide,
                sig: stripSig(tr, model.panel.rows, model.panel.wide),
                act: model.panel.act,
              }).pipe(Mount.map((told) => Msg.Righted({ told }))),
            ),
            h.div.id('right').onMount(PluginPlace()),
          ),
        // The bottom line (P12): a place of the plugins, and two parts of its own put in by its mount (bottom.ts).
        h.div
          .id('bottom')
          .attrs({ role: 'toolbar', 'aria-label': t('page.bottomLine', 'State of the project') })
          .onMount(
            BottomLine(
              bottomArgs(
                strip,
                active,
                tr,
                model.ready,
                sideHidden(model.prefs, model.path) ? needCount(strip, background, model.rows) : 0,
              ),
            ).pipe(Mount.map((told) => (told === 'list' ? Msg.ToList() : Msg.LeftList()))),
          ),
        // The tabs of the right panel are outside #right: the plugins hide #right by its visible children (t2108).
        // The work of the plugins lives with the page; its element is any one that stays (#rtabs is never made again).
        h.div
          .id('rtabs')
          .attr('hidden', model.panel.rows.shown && model.panel.rows.tabs.length ? undefined : '')
          .class(model.panel.right.step.pad < PAD_FULL && 'rt-pad', model.panel.right.step.ellipsis && 'rt-ell')
          .style({ '--rt-pad': `${model.panel.right.step.pad}px` })
          .onMount(plugins)
          .children(
            ...rightStrip(h, {
              tr,
              rows: model.panel.rows,
              wide: model.panel.wide,
              step: model.panel.right.step,
              tab: (op) => Msg.PressedRtab({ op }),
              more: Msg.PressedRightMore(),
              toggle: Msg.PressedRight({ what: 'wide' }),
              close: Msg.PressedRight({ what: 'close' }),
              badge: Msg.PressedRight({ what: 'badge' }),
            }),
          ),
        model.panel.more &&
          Menu(h, {
            key: 'right more',
            ...guard('right more'),
            props: {
              x: model.panel.more.x,
              y: model.panel.more.y,
              items: model.panel.rows.more.map((r) => ({ id: r.id, label: r.label, icon: 'grid' })),
            },
            onEmit: { Closed: ({ id, esc }) => Msg.ChoseRightMore({ id, esc: !!esc }) },
          }),
        switcher(h, h.reads.own, model.tabs.walk, panes),
        ProjectHeader(h, {
          key: 'title',
          ...guard('title'),
          props: { nav: model.nav, project: model.project },
          onEmit: {
            History: (project) => Msg.OpenedHistory(project),
            Left: () => Msg.Refocus(),
            Settings: () => Msg.OpenedSettings(),
            Row: ({ id }) => Msg.NavPressed({ id }),
          },
        }),
        asking &&
          Confirm(h, {
            ...guard('paste'),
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
            ...guard(`menu ${menu.id}`),
            props: { x: menu.x, y: menu.y, items: linkMenu(t)[menu.menu] },
            onEmit: { Closed: ({ id }) => Msg.Chose({ id: menu.id, pick: id }) },
          }),
        model.railMenu &&
          Menu(h, {
            key: 'rail menu',
            ...guard('rail menu'),
            props: { x: model.railMenu.x, y: model.railMenu.y, items: railMenu(tr, model.prefs.rail) },
            onEmit: { Closed: ({ id }) => Msg.ChoseRail({ id }) },
          }),
        layoutUi.menu &&
          Menu(h, {
            key: 'layout menu',
            ...guard('layout menu'),
            props: {
              x: layoutUi.menu.x,
              y: layoutUi.menu.y,
              items: layoutMenuItems((k) => layoutName(tr, k), tr, lay, presets),
            },
            onEmit: { Closed: ({ id }) => Msg.ChoseLayout({ id }) },
          }),
        layoutUi.deleting &&
          Menu(h, {
            key: 'layout delete menu',
            ...guard('layout delete menu'),
            props: {
              x: layoutUi.deleting.x,
              y: layoutUi.deleting.y,
              items: presets.map((p, i) => ({ id: String(i), label: p.name, icon: 'trash', danger: true })),
            },
            onEmit: { Closed: ({ id }) => Msg.ChoseDelete({ id }) },
          }),
        layoutUi.naming &&
          Rename(h, {
            key: 'layout name',
            ...guard('layout name'),
            props: { value: '', title: t('layout.name', 'Preset name') },
            onEmit: { Closed: ({ name }) => Msg.Named({ name }) },
          }),
        layoutUi.full &&
          Confirm(h, {
            key: 'layout full',
            ...guard('layout full'),
            props: {
              title: t('layout.name', 'Preset name'),
              text: t('layout.full', 'There are already 20 presets. Delete one you do not need and save again.'),
              ok: t('layout.fullOk', 'OK'),
            },
            onEmit: { Closed: () => Msg.ClosedFull() },
          }),
        layoutUi.deleteAsk !== null &&
          Confirm(h, {
            key: 'layout delete ask',
            ...guard('layout delete ask'),
            props: {
              title: t('layout.delTitle', 'Delete preset'),
              text: t('layout.delAsk', 'Delete preset “{name}”?', { name: layoutUi.deleteAsk }),
              ok: t('layout.delOk', 'Delete'),
              danger: true,
            },
            onEmit: { Closed: ({ yes }) => Msg.AnsweredDelete({ yes }) },
          }),
        settings &&
          SettingsWindow(h, {
            key: 'settings',
            ...guard('settings'),
            onEmit: { Closed: () => Msg.ClosedSettings(), OpenAgents: ({ focus }) => Msg.OpenedAgents({ focus }) },
          }),
        history &&
          ProjectHistory(h, {
            key: 'history',
            ...guard('history'),
            props: history,
            onEmit: { Closed: () => Msg.ClosedHistory() },
          }),
        agents !== null &&
          AgentsDialog(h, {
            key: 'agents',
            ...guard('agents'),
            props: { focus: agents },
            onEmit: { Closed: () => Msg.ClosedAgents() },
          }),
        model.trusting &&
          TrustDialog(h, {
            key: 'trust question',
            ...guard('trust question'),
            props: { trust: model.trusting.trust },
            onEmit: { Closed: ({ trust, yes }) => Msg.TrustClosed({ trust, yes }) },
          }),
        model.trustAsk &&
          TrustDialog(h, {
            key: `trust ask ${model.trustAsk.n}`,
            ...guard('trust ask'),
            props: { trust: model.trustAsk.trust },
            onEmit: { Closed: ({ yes }) => Msg.TrustAnswered({ n: model.trustAsk?.n ?? 0, yes }) },
          }),
        model.ask?.kind === 'menu' &&
          Menu(h, {
            key: `ask ${model.ask.n}`,
            ...guard('plugin menu'),
            props: { x: model.ask.x, y: model.ask.y, items: model.ask.items },
            onEmit: { Closed: ({ id }) => Msg.PluginAnswered({ ask: model.ask?.n ?? 0, value: id }) },
          }),
        model.ask?.kind === 'rename' &&
          Rename(h, {
            key: `ask ${model.ask.n}`,
            ...guard('plugin rename'),
            props: {
              value: model.ask.value,
              ...(model.ask.title === undefined ? {} : { title: model.ask.title }),
              ...(model.ask.max === undefined ? {} : { max: model.ask.max }),
              ...(model.ask.icon === undefined ? {} : { icon: model.ask.icon }),
              ...(model.ask.color === undefined ? {} : { color: model.ask.color }),
            },
            onEmit: { Closed: ({ name }) => Msg.PluginAnswered({ ask: model.ask?.n ?? 0, value: name }) },
          }),
        model.companion &&
          Companion(h, {
            key: 'companion',
            ...guard('companion'),
            props: { x: model.companion.x, y: model.companion.y },
            onEmit: { Ended: () => Msg.ClosedCompanion() },
          }),
        ...acting.map(({ n, sid, start, x, y }) => {
          const tab = panes.find((p) => p.sid === sid);
          return (
            tab &&
            TabAct(h, {
              key: `act ${n}`,
              ...guard(`act ${n}`),
              props: {
                tab,
                start,
                x,
                y,
                cols: model.measured?.cols ?? 80,
                rows: model.measured?.rows ?? 24,
                roadmap: model.mate.roadmap,
                history: model.mate.history,
                main: model.mate.main,
              },
              onEmit: {
                Ended: ({ focus }) => Msg.ActEnded({ n, focus }),
                Looked: ({ sid: s, fields }) => Msg.ActLooked({ sid: s, fields }),
                Worded: ({ sid: s, text }) => Msg.ActWorded({ sid: s, text }),
                Closing: ({ sid: s }) => Msg.ActClosing({ sid: s }),
                Kept: ({ sid: s, text }) => Msg.ActKept({ sid: s, text }),
                Dropped: ({ sid: s }) => Msg.ActDropped({ sid: s }),
                PageClose: ({ sid: s, back }) => Msg.ActPageClose({ sid: s, back }),
                PageLook: ({ sid: s, color, icon }) => Msg.ActPageLook({ sid: s, color, icon }),
                Warmed: ({ sid: s, on }) => Msg.ActWarmed({ sid: s, on }),
                Mained: ({ sid: s }) => Msg.ActMained({ sid: s }),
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
      TermQuiet.layer,
      TermAttach.layer,
      TermReorder.layer,
      TermUnhide.layer,
      TermSeen.layer,
      Journal.layer,
      PluginAnswer.layer,
      PluginCall.layer,
      TermUpdate.layer,
      LayoutGet.layer,
      LayoutWrite.layer,
      LayoutWait.layer,
      LayoutSpot.layer,
      WindowFocused.layer,
      NewTab.layer,
      PartSize.layer,
      PrefsRead.layer,
      PrefsWrite.layer,
      SideClass.layer,
      AppAutostart.layer,
      ProjectInfo.layer,
      TrustLook.layer,
      TrustAgain.layer,
      TrustSaid.layer,
      ProjectsRail.layer,
      RailOpen.layer,
      RailAgain.layer,
    ).pipe(Layer.provideMerge(Layer.merge(TermStream.layer, System.layer))),
  ),
);
