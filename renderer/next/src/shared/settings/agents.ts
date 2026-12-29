// "Settings", the section "Agents" (docs/renderer-inventory.md S20, t183, t1150, t797): the agents that were found in the system,
// a row each, with a switch (Claude and Codex are built in and fixed on), and the line of the Codex hook. From
// renderer/dialogs.js `settings`.
// - "Manage…" of a row and "Add an agent…" open the window of the agents (shared/agents-dialog.ts) at that agent, or at the
//   ones that are not installed. This section only says so: its event `Opened` has the `focus`, the window passes it on as its
//   `OpenedAgents`.
// - An agent that is on is in the menu "+" of the project windows; one that is off works as a plain terminal (t183).
// - The hook (t797): through it a Codex tab learns the number of its conversation. The daemon checks it when the first Codex tab
//   opens; "Check again" asks it to do so now.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { AgentsList, CodexHookRecheck, CodexHookStatus } from '../../adapter/settings.ts';
import { Agent, agentsOf } from '../agents-dialog.ts';
import { logoOf, logoView } from '../agents.ts';
import { errorText } from '../error-text.ts';
import { Lang, translator } from '../i18n.ts';
import { Settings, SettingsChange } from '../settings.ts';
import { Switch } from '../switch.ts';
import { TESTID } from '../testids.ts';
import { SectionProps, pane } from './section.ts';

export const AgentsSectionEvents = UiSchema.TaggedEnum({
  Opened: { focus: Schema.String },
  /** Main has answered the list of the agents, or refused it. */
  Listed: {},
});

/** The line of the hook: what was checked, and the reason the daemon gave (the tooltip). */
const Hook = Schema.Struct({
  kind: Schema.Literals(['none', 'notYet', 'ok', 'off', 'error', 'checking']),
  /** The version of Codex of `off`, the text of `error`. */
  text: Schema.String,
  why: Schema.String,
});
const NONE: typeof Hook.Type = { kind: 'none', text: '', why: '' };

/** What the daemon answered of the hook: null and anything that is not a check make the line "not checked yet". */
export const hookOf = (answer: unknown): typeof Hook.Type => {
  const r = answer as { error?: unknown; state?: unknown; version?: unknown; why?: unknown } | null;
  const why = r && r.why ? String(r.why) : '';
  if (r && r.error) return { kind: 'error', text: String(r.error), why };
  if (!r) return { kind: 'notYet', text: '', why };
  if (r.state === 'off') return { kind: 'off', text: String(r.version || '?'), why };
  return { kind: 'ok', text: '', why };
};

const Msg = UiSchema.TaggedEnum({
  Came: { answer: Schema.Unknown },
  CameHook: { hook: Hook },
  Switched: { id: Schema.String, on: Schema.Boolean },
  ClickedRecheck: {},
  Rechecked: { hook: Hook },
  Manage: { focus: Schema.String },
  Done: {},
});
export const AgentsSectionMessage = Msg;

const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };

const AgentsSectionView = Html.component({
  name: 'SettingsAgents',
  props: SectionProps,
  model: Schema.Struct({
    /** null until main answers. */
    list: Schema.NullOr(Schema.Array(Agent)),
    hook: Hook,
    /** "Check again" has been pressed and the answer has not come. */
    checking: Schema.Boolean,
  }),
  message: Msg,
  events: AgentsSectionEvents,
  reads: { lang: Lang, settings: Settings },
}).make({
  // As 1.3.0: the agents and the hook are asked when the window opens.
  init: ($) =>
    $.set({ list: null, hook: NONE, checking: false }).run(
      AgentsList.make().pipe(
        Command.match({ onSuccess: (answer) => Msg.Came({ answer }), onFailure: () => Msg.Came({ answer: [] }) }),
      ),
      CodexHookStatus.make().pipe(
        Command.match({
          onSuccess: (answer) => Msg.CameHook({ hook: hookOf(answer) }),
          // A call that did not reach the daemon: not checked yet. An answer `{ error }` is its text.
          onFailure: (e) =>
            Msg.CameHook({
              hook: e._tag === 'IpcError' && e.reason === 'rejected' ? hookOf(null) : hookOf({ error: errorText(e) }),
            }),
        }),
      ),
    ),
  update: ($, message) => {
    const { model } = $;
    return Msg.match(message, {
      Came: ({ answer }) => $.evolve({ list: agentsOf(answer) }).emit(AgentsSectionEvents.Listed()),
      CameHook: ({ hook }) => $.evolve({ hook }),
      Switched: ({ id, on }) =>
        $.run(SettingsChange.make({ patch: { agents: { [id]: on } } }).pipe(Command.match(done))),
      ClickedRecheck: () =>
        $.evolve({ checking: true, hook: { kind: 'checking', text: '', why: model.hook.why } }).run(
          CodexHookRecheck.make().pipe(
            Command.match({
              onSuccess: (answer) => Msg.Rechecked({ hook: hookOf(answer) }),
              // A refusal of the call is the text of main's `{ error }`; one that did not arrive says why as the browser does.
              onFailure: (e) =>
                Msg.Rechecked({
                  hook: hookOf({
                    error: errorText(e) || (e._tag === 'IpcError' ? e.message.replace(/^Error: /, '') : ''),
                  }),
                }),
            }),
          ),
        ),
      Rechecked: ({ hook }) => ({ ...model, checking: false, hook }),
      Manage: ({ focus }) => $.emit(AgentsSectionEvents.Opened({ focus })),
      Done: () => model,
    });
  },
  view: (h, { list, hook, checking }) => {
    const { shown } = h.props;
    const { lang, settings: s } = h.reads;
    if (!s) return pane(h, 'agt', shown);
    const { t } = translator(lang);
    const found = (list ?? []).filter((a) => a.found);
    const row = (a: Agent) => {
      const on = s.agents[a.id] === true;
      const mark = logoOf(a.id);
      const sub = a.builtin
        ? t('dialogs.agentNaydenVstroen', 'found · built in, always on: marks and sound')
        : on
          ? t('dialogs.agentNaydenVkl', 'found · on: shown in the «+» menu')
          : t('dialogs.agentNaydenVykl', 'found · off: not in the «+» menu');
      const logo = h.i.class('logo').children(...(mark ? logoView(h, mark) : []));
      const text = h.span
        .class('txt')
        .children(
          h.span.class('nm').children(a.title),
          h.span.class('sub').children(sub),
          a.file && h.span.class('sub', 'apath').attr('title', a.file).children(a.file),
        );
      const manage = h.button
        .class('mng')
        .attrs({ 'data-testid': TESTID.settingsAgentManage, 'data-id': a.id })
        .on('click', Msg.Manage({ focus: a.id }))
        .children(t('dialogs.agentyUpravlenie', 'Manage…'));
      return h.div
        .key(a.id)
        .class('arow')
        .attrs({ 'data-id': a.id, 'data-state': a.builtin ? 'builtin' : on ? 'on' : 'off' })
        .children(
          a.builtin
            ? h.span.class('fixed')
            : Switch(h, {
                key: a.id,
                props: {
                  on,
                  kind: 'k-switch',
                  attrs: { 'data-testid': TESTID.settingsAgentSwitch, 'data-id': a.id, title: a.title },
                },
                onEmit: { Changed: (event) => Msg.Switched({ id: a.id, on: event.on }) },
              }),
          logo,
          text,
          manage,
        );
    };
    const line = (): string => {
      switch (hook.kind) {
        case 'none':
          return '';
        case 'notYet':
          return t(
            'dialogs.codexHookNotYet',
            'Codex hook not checked yet: it is checked when the first Codex tab opens',
          );
        case 'checking':
          return t('dialogs.codexHookChecking', 'Checking the Codex hook…');
        case 'error':
          return t('dialogs.codexHookError', 'Codex hook not checked: {err}', { err: hook.text });
        case 'off':
          return t(
            'dialogs.codexHookOff',
            'Codex hook is not working (version {v}): after /clear the tab will continue the previous conversation',
            { v: hook.text },
          );
        case 'ok':
          return t('dialogs.codexHookOk', 'Codex conversation number: from the hook — working');
      }
    };
    return pane(
      h,
      'agt',
      shown,
      h.div.class('sec', 'agt').children(
        h.div.class('cap').children(t('dialogs.agenty', 'Agents')),
        h.div
          .class('list', 'alist')
          .children(
            ...(list === null
              ? [h.span.key('wait').class('sub', 'wait').children(t('dialogs.agentyIshchu', 'Looking for agents…'))]
              : found.length
                ? found.map(row)
                : [
                    h.span
                      .key('none')
                      .class('sub')
                      .children(
                        t('dialogs.agentyNetNaydennyh', 'No installed agents found — add one with the button below.'),
                      ),
                  ]),
          ),
        h.div.class('row').children(
          h.button
            .class('open')
            .attr('data-testid', TESTID.settingsAgentConnect)
            .on('click', Msg.Manage({ focus: 'new' }))
            .children(t('dialogs.agentyPodklyuchit', 'Add an agent…')),
          h.span
            .class('sub', 'hint')
            .children(
              t('dialogs.agentyPodklyuchitHint', 'how to install agents you do not have yet: command and agent page'),
            ),
        ),
      ),
      h.div
        .class('sec', 'cxh')
        .children(
          h.div.class('cap').children(t('dialogs.codexHook', 'Codex')),
          h.div
            .class('row')
            .children(
              h.span
                .class('sub', 'hint', 'st')
                .attrs({ 'data-testid': TESTID.settingsCodexLine, title: hook.why })
                .children(line()),
              h.button
                .class('re')
                .attr('data-testid', TESTID.settingsCodexRecheck)
                .disabled(checking)
                .on('click', Msg.ClickedRecheck())
                .children(t('dialogs.codexHookRecheck', 'Check again')),
            ),
        ),
    );
  },
});

export const AgentsSection = AgentsSectionView.pipe(
  Component.provide(Layer.mergeAll(AgentsList.layer, CodexHookStatus.layer, CodexHookRecheck.layer)),
);
