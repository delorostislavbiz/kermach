// What the menu of a tab does (docs/renderer-inventory.md P17, P18, P21, P32), from renderer/project-page.js `tabMenu`,
// `closeTab`, `renameTab`, `update` and `ctxAsk`. One instance is one menu of a tab, or one press of its cross, until
// it ends: it holds the menu, the dialog and the calls, and tells the root what came of them.
// - "Colour and icon" and "Rename" send `term:update`; the name only when it changed, so that the topic Claude gives
//   the tab is not frozen into a name of the person (t668). Main's answer is put on the tab at once: `term:changed` may
//   come before it. A refusal is written in the tab.
// - "Close terminal" and the cross: close.ts.
// - "Cache warm-up", "Hide to background": their call; a refusal is a line of the journal.
// - "Context window…": the dialog (shared/ctx-win.ts), `term:ctxWin`, and with "Save and restart" `term:restart`, with a
//   question first while the agent is at work. The size of the restart is the one a terminal has in the area of the panes
//   (the root's measure), not the size of the tab's own terminal as on the legacy page.
// - "Main tab" calls `mainSet` of the plugin "Roadmap" (a refusal is a line of the journal); "Hand over" fires the DOM event
//   `kermach:handoff` (companions.ts). The menu has them while the plugins are on (tab-menu.ts).
// - A page tab: its close goes to its plugin (`PageClose`), which may keep it (t220); main is not asked. "Colour and icon"
//   is there when the plugin gives `look`: the choice is drawn and goes to the plugin (`PageLook`), which stores it itself.
// After the menu or a dialog the terminal on the screen gets the focus back, as the legacy `refocus`; after the cross
// it does not, as on the legacy page.
import { Effect, Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import {
  Journal,
  TermClose,
  TermCtxDefault,
  TermCtxWin,
  TermHide,
  TermRestart,
  TermUpdate,
  TermWarm,
} from '../adapter/terminals.ts';
import { PluginCall } from '../adapter/plugins.ts';
import { ColorIcon } from '../shared/color-icon.ts';
import { Confirm } from '../shared/confirm.ts';
import { ctxShort, CtxWin } from '../shared/ctx-win.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { safeColor } from '../shared/icons.ts';
import { isMac } from '../shared/keys.ts';
import { Look } from '../shared/look.ts';
import { Menu } from '../shared/menu.ts';
import { Rename } from '../shared/rename.ts';
import { stateColor, stateWord } from '../shared/states.ts';
import { asks, closeQuestion, onlyHere } from './close.ts';
import { HandOver, mainSidOf, ROADMAP } from './companions.ts';
import { tabMenuItems } from './tab-menu.ts';
import { stateOf } from './tabrow.ts';
import { sizeOf } from '../terminal/buffer.ts';
import { Pane } from './tabs.ts';

const Stage = Schema.TaggedUnion({
  /** The menu of the tab is open. */
  Menu: {},
  Look: {},
  Rename: {},
  /** The question before the close. */
  Close: {},
  /** "Context window…": `now` is the window of all in short, '' unknown. */
  Ctx: { now: Schema.String },
  /** The agent is at work: a restart would break its reply. */
  Busy: { value: Schema.String },
  /** Main refused: its words, under this title. */
  Failed: { title: Schema.String, text: Schema.String },
  /** A call is on its way. */
  Waiting: {},
});
const Fields = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String),
});
const CtxAnswer = Schema.Struct({ value: Schema.String, restart: Schema.Boolean });
const Msg = UiSchema.TaggedEnum({
  Chose: { id: Schema.NullOr(Schema.String) },
  Looked: { fields: Schema.NullOr(Schema.Struct({ color: Schema.String, icon: Schema.String })) },
  Named: { name: Schema.NullOr(Schema.String) },
  Updated: { fields: Fields },
  /** Main refused `term:update`: its words go in the tab. */
  Worded: { text: Schema.String },
  Answered: { yes: Schema.Boolean },
  Closed: {},
  CloseRefused: { text: Schema.String },
  /** Main refused a call: the line of the journal. */
  Refused: { text: Schema.String },
  Warmed: { on: Schema.Boolean },
  /** "Roadmap" answered `mainSet`: the main tab now (the sid it gave, '' none). */
  Mained: { sid: Schema.String },
  KnowsCtx: { now: Schema.String },
  ChoseCtx: { answer: Schema.NullOr(CtxAnswer) },
  CtxSaved: { value: Schema.String, restart: Schema.Boolean },
  CtxRefused: { text: Schema.String },
  AnsweredBusy: { yes: Schema.Boolean },
  /** The size to restart at: the tab's terminal, else the one of the area. */
  Sized: { cols: Schema.Finite, rows: Schema.Finite, value: Schema.String },
  Restarted: { value: Schema.String },
  RestartRefused: { text: Schema.String },
  /** All is done: the instance may go. */
  Seen: {},
  Done: {},
});
/**
 * What came of it, for the root. `Ended`: the instance may go; with `focus` the terminal gets it back. `Closing` and
 * `Kept` are the time of `term:close`: the root keeps the sid out of the lists and out of the ends meanwhile.
 */
export const TabActEvents = UiSchema.TaggedEnum({
  Ended: { focus: Schema.Boolean },
  Looked: { sid: Schema.String, fields: Fields },
  Worded: { sid: Schema.String, text: Schema.String },
  Closing: { sid: Schema.String },
  Kept: { sid: Schema.String, text: Schema.String },
  Dropped: { sid: Schema.String },
  /** The close of a page tab, for its plugin; with `back` the focus comes back when the plugin has answered. */
  PageClose: { sid: Schema.String, back: Schema.Boolean },
  /** The colour and the icon chosen for a page tab, for the page and then its plugin. */
  PageLook: { sid: Schema.String, color: Schema.String, icon: Schema.String },
  Warmed: { sid: Schema.String, on: Schema.Boolean },
  /** The main tab changed by this menu. */
  Mained: { sid: Schema.String },
  CtxSet: { sid: Schema.String, value: Schema.String },
  Connecting: { sid: Schema.String, on: Schema.Boolean },
});
const Say = TabActEvents;
const say = (line: string) => Journal.make({ line });
const textOf = (error: Parameters<typeof errorText>[0]): string => errorText(error) || error.message || String(error);
/** A menu, the cross, and the keys: F2 renames at once, Ctrl+Shift+W closes (with its question) and gives the focus back. */
const Start = Schema.Literals(['menu', 'close', 'rename', 'shut']);
const waiting = { stage: Stage.cases.Waiting.make({}) };

/**
 * The close after its question, or without one: the "Error" tab only leaves the page, any other goes to main. A page tab
 * may ask its own question (a document with unsaved changes), and that has the focus: only the close by Ctrl+Shift+W gives
 * it back, after the answer (project-page.js:1207, :1220).
 */
const closing = (tab: Pane, start: typeof Start.Type) =>
  tab.page
    ? { events: [Say.PageClose({ sid: tab.sid, back: start === 'shut' }), Say.Ended({ focus: false })], commands: [] }
    : onlyHere(tab.sid)
      ? { events: [Say.Dropped({ sid: tab.sid }), Say.Ended({ focus: start !== 'close' })], commands: [] }
      : {
          events: [Say.Closing({ sid: tab.sid })],
          commands: [
            TermClose.make({ sid: tab.sid }).pipe(
              Command.match({
                onSuccess: () => Msg.Closed(),
                onFailure: (error) => Msg.CloseRefused({ text: textOf(error) }),
              }),
            ),
          ],
        };
/** The tab as its menu sees it. */
const menuTab = (tab: Pane) => {
  const { page, ...rest } = tab;
  return page ? { ...rest, page: { look: !!page.look } } : rest;
};
/** `term:update` with these fields: the ones main took come back. */
const updating = (sid: string, fields: typeof Fields.Type) =>
  TermUpdate.make({ sid, fields }).pipe(
    Command.match({
      onSuccess: (answer) => {
        const got = answer.fields as Record<string, unknown>;
        const pick = (k: 'title' | 'color' | 'icon') =>
          typeof got[k] === 'string' && got[k] ? { [k]: got[k] as string } : {};
        return Msg.Updated({ fields: { ...pick('title'), ...pick('color'), ...pick('icon') } });
      },
      onFailure: (error) => Msg.Worded({ text: textOf(error) }),
    }),
  );
/** The size of the tab's terminal on the page, as the legacy `tab.x.term.cols` and `rows`; null: it has none. */
export class TabSize extends Command.Service<TabSize>()('kermach/TabSize', {
  args: { sid: Schema.String },
  success: Schema.NullOr(Schema.Struct({ cols: Schema.Finite, rows: Schema.Finite })),
}) {
  static readonly layer = this.toLayer(({ sid }) => Effect.promise(() => sizeOf(sid)));
}
/**
 * `term:restart` at the size of the tab's terminal (project-page.js:1291), else of a terminal in the area; the started tab
 * comes under another sid and takes its place (t192).
 */
const restarting = (sid: string, cols: number, rows: number, value: string) =>
  TabSize.make({ sid }).pipe(
    Command.map((size) => Msg.Sized({ cols: size?.cols ?? cols, rows: size?.rows ?? rows, value })),
  );

const TabActNoDeps = Html.component({
  name: 'TabAct',
  props: Schema.Struct({
    /** The tab as the page has it now. */
    tab: Pane,
    /** The menu, or the close of the cross. */
    start: Start,
    x: Schema.Finite,
    y: Schema.Finite,
    /** The size of a terminal in the area of the panes, for a restart. */
    cols: Schema.Finite,
    rows: Schema.Finite,
    /** The plugins "Roadmap" and "History" are on, and the main tab (companions.ts): what the menu has of them. */
    roadmap: Schema.Boolean,
    history: Schema.Boolean,
    main: Schema.String,
  }),
  model: Schema.Struct({ stage: Stage }),
  message: Msg,
  events: TabActEvents,
  reads: { lang: Lang, look: Look },
}).make({
  init: ($) => {
    if ($.props.start === 'menu') return $.set({ stage: Stage.cases.Menu.make({}) });
    if ($.props.start === 'rename') return $.set({ stage: Stage.cases.Rename.make({}) });
    if (!$.props.tab.page && asks($.props.tab)) return $.set({ stage: Stage.cases.Close.make({}) });
    const { events, commands } = closing($.props.tab, $.props.start);
    return $.set(waiting)
      .emit(...events)
      .run(...commands);
  },
  update: {
    Chose: ($, { id }) => {
      const { tab, start } = $.props;
      switch (id) {
        case 'look':
          return $.evolve({ stage: Stage.cases.Look.make({}) });
        case 'rename':
          return $.evolve({ stage: Stage.cases.Rename.make({}) });
        case 'close': {
          if (!tab.page && asks(tab)) return $.evolve({ stage: Stage.cases.Close.make({}) });
          const { events, commands } = closing(tab, start);
          return $.evolve(waiting)
            .emit(...events)
            .run(...commands);
        }
        case 'warm':
          return $.evolve(waiting).run(
            TermWarm.make({ sid: tab.sid, on: !tab.warm }).pipe(
              Command.match({
                onSuccess: () => Msg.Warmed({ on: !tab.warm }),
                onFailure: (error) => Msg.Refused({ text: `прогрев кеша не переключён: ${textOf(error)}` }),
              }),
            ),
          );
        case 'hide':
          // Main says `term:hide` when it is done: the root takes the tab away then.
          return $.evolve(waiting).run(
            TermHide.make({ sid: tab.sid }).pipe(
              Command.match({
                onSuccess: () => Msg.Seen(),
                onFailure: (error) => Msg.Refused({ text: `вкладка не спрятана: ${textOf(error)}` }),
              }),
            ),
          );
        case 'ctx': {
          const { t } = translator($.reads.lang);
          return $.evolve(waiting).run(
            TermCtxDefault.make().pipe(
              Command.match({
                onSuccess: (def) => Msg.KnowsCtx({ now: typeof def.value === 'number' ? ctxShort(t, def.value) : '' }),
                onFailure: () => Msg.KnowsCtx({ now: '' }),
              }),
            ),
          );
        }
        case 'main':
        case 'unmain':
          return $.evolve(waiting).run(
            PluginCall.make({ id: ROADMAP, cmd: 'mainSet', args: [id === 'main' ? tab.sid : ''] }).pipe(
              Command.match({
                onSuccess: (answer) => Msg.Mained({ sid: mainSidOf(answer) }),
                onFailure: (error) => Msg.Refused({ text: `пометка «Главная» не поставлена: ${textOf(error)}` }),
              }),
            ),
          );
        case 'handoff':
          // The tab may have exited: the kind and the ids come from the window, as the legacy page sends them.
          return $.evolve(waiting).run(
            HandOver.make({
              sid: tab.sid,
              kind: tab.kind,
              runs: tab.runs || '',
              claudeSessionId: tab.claudeSessionId,
              codexSessionId: tab.codexSessionId,
            }).pipe(Command.map(() => Msg.Seen())),
          );
        default:
          // Esc, a press outside.
          return $.emit(Say.Ended({ focus: true }));
      }
    },
    Looked: ($, { fields }) => {
      const { sid, page } = $.props.tab;
      if (!fields) return $.emit(Say.Ended({ focus: true }));
      return page
        ? $.emit(Say.PageLook({ sid, ...fields }), Say.Ended({ focus: true }))
        : $.evolve(waiting).run(updating(sid, fields));
    },
    // Rename gives null for a name that did not change: nothing is sent.
    Named: ($, { name }) =>
      name !== null && name !== $.props.tab.title
        ? $.evolve(waiting).run(updating($.props.tab.sid, { title: name }))
        : $.emit(Say.Ended({ focus: true })),
    Updated: ($, { fields }) => $.emit(Say.Looked({ sid: $.props.tab.sid, fields }), Say.Ended({ focus: true })),
    Worded: ($, { text }) => $.emit(Say.Worded({ sid: $.props.tab.sid, text }), Say.Ended({ focus: true })),
    Answered: ($, { yes }) => {
      const { tab, start } = $.props;
      if (!yes) return $.emit(Say.Ended({ focus: start !== 'close' }));
      const { events, commands } = closing(tab, start);
      return $.evolve(waiting)
        .emit(...events)
        .run(...commands);
    },
    Closed: ($) => $.emit(Say.Dropped({ sid: $.props.tab.sid }), Say.Ended({ focus: $.props.start !== 'close' })),
    // Main refused the close: the tab stays, with its words (project-page.js:1115).
    CloseRefused: ($, { text }) =>
      $.emit(Say.Kept({ sid: $.props.tab.sid, text }), Say.Ended({ focus: $.props.start !== 'close' })),
    Refused: ($, { text }) => $.run(say(text).pipe(Command.map(() => Msg.Seen()))),
    Seen: ($) => $.emit(Say.Ended({ focus: true })),
    Mained: ($, { sid }) => $.emit(Say.Mained({ sid }), Say.Ended({ focus: true })),
    Warmed: ($, { on }) => $.emit(Say.Warmed({ sid: $.props.tab.sid, on }), Say.Ended({ focus: true })),
    KnowsCtx: ($, { now }) => $.evolve({ stage: Stage.cases.Ctx.make({ now }) }),
    ChoseCtx: ($, { answer }) => {
      if (!answer) return $.emit(Say.Ended({ focus: true }));
      const { tab, cols, rows } = $.props;
      if (answer.value !== tab.ctxWin)
        return $.evolve(waiting).run(
          TermCtxWin.make({ sid: tab.sid, value: answer.value }).pipe(
            Command.match({
              onSuccess: () => Msg.CtxSaved(answer),
              onFailure: (error) => Msg.CtxRefused({ text: textOf(error) }),
            }),
          ),
        );
      if (!answer.restart) return $.emit(Say.Ended({ focus: true }));
      // In the middle of a reply it asks again: a restart would break the turn of the agent.
      if (stateOf(tab) === 'working') return $.evolve({ stage: Stage.cases.Busy.make({ value: answer.value }) });
      return $.evolve(waiting)
        .emit(Say.Connecting({ sid: tab.sid, on: true }))
        .run(restarting(tab.sid, cols, rows, answer.value));
    },
    CtxSaved: ($, { value, restart }) => {
      const { tab, cols, rows } = $.props;
      const set = Say.CtxSet({ sid: tab.sid, value });
      if (!restart) return $.emit(set, Say.Ended({ focus: true }));
      if (stateOf(tab) === 'working') return $.evolve({ stage: Stage.cases.Busy.make({ value }) }).emit(set);
      return $.evolve(waiting)
        .emit(set, Say.Connecting({ sid: tab.sid, on: true }))
        .run(restarting(tab.sid, cols, rows, value));
    },
    CtxRefused: ($, { text }) => {
      const { t } = translator($.reads.lang);
      return $.evolve({ stage: Stage.cases.Failed.make({ title: t('page.ctxTitle', 'Context window'), text }) }).run(
        say(`окно контекста не сохранено: ${text}`).pipe(Command.map(() => Msg.Done())),
      );
    },
    AnsweredBusy: ($, { yes }) => {
      const { tab, cols, rows } = $.props;
      const stage = $.model.stage;
      if (!yes || stage._tag !== 'Busy') return $.emit(Say.Ended({ focus: true }));
      return $.evolve(waiting)
        .emit(Say.Connecting({ sid: tab.sid, on: true }))
        .run(restarting(tab.sid, cols, rows, stage.value));
    },
    Sized: ($, { cols, rows, value }) =>
      $.run(
        TermRestart.make({ sid: $.props.tab.sid, cols, rows }).pipe(
          Command.match({
            onSuccess: () => Msg.Restarted({ value }),
            onFailure: (error) => Msg.RestartRefused({ text: textOf(error) }),
          }),
        ),
      ),
    Restarted: ($, { value }) =>
      $.run(
        say(`вкладка ${$.props.tab.sid} перезапущена с окном контекста ${value || 'как у всех'}`).pipe(
          Command.map(() => Msg.Seen()),
        ),
      ),
    RestartRefused: ($, { text }) => {
      const { t } = translator($.reads.lang);
      return $.evolve({ stage: Stage.cases.Failed.make({ title: t('page.ctxRestart', 'Restart now'), text }) })
        .emit(Say.Connecting({ sid: $.props.tab.sid, on: false }))
        .run(say(`вкладка не перезапущена: ${text}`).pipe(Command.map(() => Msg.Done())));
    },
    Done: ($) => $.model,
  },
  view: (h, { stage }) => {
    const tr = translator(h.reads.lang);
    const { t } = tr;
    const { tab, x, y } = h.props;
    const color = safeColor(tab.color);
    const what = Stage.match(stage, {
      Menu: () =>
        Menu(h, {
          key: 'menu',
          props: {
            x,
            y,
            items: tabMenuItems(t, menuTab(tab), {
              roadmap: h.props.roadmap,
              history: h.props.history,
              main: h.props.main,
              mac: isMac(),
            }),
          },
          onEmit: { Closed: ({ id }) => Msg.Chose({ id }) },
        }),
      Look: () => {
        const k = stateOf(tab);
        return ColorIcon(h, {
          key: 'look',
          props: {
            name: tab.title,
            sub: k ? `● ${stateWord(tr, k)}` : '',
            subColor: k ? stateColor(h.reads.look, k) : '',
            color,
            icon: tab.icon,
          },
          onEmit: {
            Closed: ({ look }) => Msg.Looked({ fields: look ? { color: look.color, icon: look.icon } : null }),
          },
        });
      },
      Rename: () =>
        Rename(h, {
          key: 'rename',
          props: { value: tab.title, icon: tab.icon, color },
          onEmit: { Closed: ({ name }) => Msg.Named({ name }) },
        }),
      Close: () => {
        const q = closeQuestion(t, tab);
        return q && Confirm(h, { key: 'close', props: q, onEmit: { Closed: ({ yes }) => Msg.Answered({ yes }) } });
      },
      Ctx: ({ now }) =>
        CtxWin(h, {
          key: 'ctx',
          props: { name: tab.title, value: tab.ctxWin, run: tab.ctxRun, now },
          onEmit: { Closed: ({ answer }) => Msg.ChoseCtx({ answer }) },
        }),
      Busy: () =>
        Confirm(h, {
          key: 'busy',
          props: {
            title: t('page.ctxRestart', 'Restart now'),
            text: t(
              'page.ctxRestartBusy',
              'The agent is working now. A restart will interrupt its reply; the conversation continues from the same point.',
            ),
            ok: t('page.ctxRestart', 'Restart now'),
            danger: true,
          },
          onEmit: { Closed: ({ yes }) => Msg.AnsweredBusy({ yes }) },
        }),
      Failed: ({ title, text }) =>
        Confirm(h, { key: 'failed', props: { title, text, ok: 'OK' }, onEmit: { Closed: () => Msg.Seen() } }),
      Waiting: () => null,
    });
    return h.div.style({ display: 'contents' }).children(what);
  },
});

export const TabAct = TabActNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      TermUpdate.layer,
      TermClose.layer,
      TermWarm.layer,
      TermHide.layer,
      TermCtxWin.layer,
      TermCtxDefault.layer,
      TermRestart.layer,
      TabSize.layer,
      PluginCall.layer,
      HandOver.layer,
      Journal.layer,
    ),
  ),
);
