// The window of the agents (docs/renderer-inventory.md S21, t407, t1150), from renderer/dialogs.js `agents`: the whole catalogue of
// main, the installed agents first, then those that are not, each with how to install it.
//   model.agents && AgentsDialog(h, { props: { focus: 'new' }, onEmit: { Closed: () => Msg.ClosedAgents() } })
// `focus` is the id of the row to show, or 'new' to go to the agents that are not installed; the settings window says which
// (its event `OpenedAgents`). Only one dialog is open at a time: the host takes "Settings" away when it opens this one, and
// the settings do not come back.
// - The program looks for agents when the window opens; nothing is drawn until main answers.
// - An installed agent of the person's has a switch (it writes `settings.agents`); Claude and Codex are built in and have none.
// - An agent that is not installed has the command for this system (PowerShell, or the terminal of macOS and Linux), "Copy"
//   (the clipboard of the system) and a link to its page. The window opens only the addresses of INSTALL below, never one
//   that came from main or from outside.
import { Effect, Layer, Schema } from 'effect';
import { Command, Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { AgentsList, ClipWrite, LinkOpen } from '../adapter/settings.ts';
import { logoOf, logoView } from './agents.ts';
import { Lang, translator } from './i18n.ts';
import { isMac } from './keys.ts';
import { Modal } from './modal.ts';
import { Settings, SettingsChange } from './settings.ts';
import { TESTID } from './testids.ts';

/**
 * How to install an agent (t407): a command for PowerShell (w), for the terminal of macOS and Linux (m), and the page of the
 * agent (url). Empty means there is no command. The key is the id of the catalogue of main/agents.js. The commands come
 * from the official pages (spikes/t407-agents/install-sources.md). The same table as renderer/dialogs.js INSTALL:
 * test/unit/renderer-settings.test.mts holds the two together.
 */
export const INSTALL: Readonly<Record<string, { readonly w: string; readonly m: string; readonly url: string }>> = {
  claude: {
    w: 'irm https://claude.ai/install.ps1 | iex',
    m: 'curl -fsSL https://claude.ai/install.sh | bash',
    url: 'https://code.claude.com/docs/en/setup',
  },
  codex: {
    w: 'npm install -g @openai/codex',
    m: 'npm install -g @openai/codex',
    url: 'https://github.com/openai/codex',
  },
  gemini: {
    w: 'npm install -g @google/gemini-cli',
    m: 'npm install -g @google/gemini-cli',
    url: 'https://github.com/google-gemini/gemini-cli',
  },
  antigravity: {
    w: 'irm https://antigravity.google/cli/install.ps1 | iex',
    m: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    url: 'https://antigravity.google/docs/getting-started?tab=cli',
  },
  amp: { w: '', m: 'curl -fsSL https://ampcode.com/install.sh | bash', url: 'https://ampcode.com/manual#install' },
  opencode: {
    w: 'npm install -g opencode-ai',
    m: 'curl -fsSL https://opencode.ai/install | bash',
    url: 'https://opencode.ai/docs/',
  },
  opencode2: {
    w: 'npm install -g @opencode/cli',
    m: 'curl -fsSL https://opencode.ai/v2/install | bash',
    url: 'https://opencode.ai/v2/docs/',
  },
  'mimo-code': {
    w: 'irm https://mimo.xiaomi.com/install.ps1 | iex',
    m: 'curl -fsSL https://mimo.xiaomi.com/install | bash',
    url: 'https://mimo.xiaomi.com/coder',
  },
  cursor: {
    w: "irm 'https://cursor.com/install?win32=true' | iex",
    m: 'curl https://cursor.com/install -fsS | bash',
    url: 'https://cursor.com/docs/cli/installation',
  },
  pi: {
    w: 'irm https://pi.dev/install.ps1 | iex',
    m: 'curl -fsSL https://pi.dev/install.sh | sh',
    url: 'https://pi.dev',
  },
  omp: {
    w: 'irm https://omp.sh/install.ps1 | iex',
    m: 'curl -fsSL https://omp.sh/install | sh',
    url: 'https://omp.sh',
  },
  'prime-agent': {
    w: 'irm https://app.primeintellect.ai/prime-agent/install.ps1 | iex',
    m: 'curl -fsSL https://app.primeintellect.ai/prime-agent/install.sh | sh',
    url: 'https://github.com/PrimeIntellect-ai/prime-agent',
  },
  droid: {
    w: 'irm https://app.factory.ai/cli/windows | iex',
    m: 'curl -fsSL https://app.factory.ai/cli | sh',
    url: 'https://docs.factory.ai/cli/getting-started/quickstart',
  },
  'command-code': {
    w: 'npm i -g command-code@latest',
    m: 'npm i -g command-code@latest',
    url: 'https://commandcode.ai/docs/quickstart',
  },
  grok: {
    w: 'irm https://x.ai/cli/install.ps1 | iex',
    m: 'curl -fsSL https://x.ai/cli/install.sh | bash',
    url: 'https://x.ai/cli',
  },
  copilot: {
    w: 'winget install GitHub.Copilot',
    m: 'curl -fsSL https://gh.io/copilot-install | bash',
    url: 'https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli',
  },
  hermes: {
    w: 'iex (irm https://hermes-agent.nousresearch.com/install.ps1)',
    m: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash',
    url: 'https://hermes-agent.nousresearch.com/docs/',
  },
  devin: {
    w: 'irm https://static.devin.ai/cli/setup.ps1 | iex',
    m: 'curl -fsSL https://cli.devin.ai/install.sh | bash',
    url: 'https://docs.devin.ai/cli',
  },
  kimi: {
    w: 'irm https://code.kimi.com/kimi-code/install.ps1 | iex',
    m: 'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash',
    url: 'https://www.kimi.com/code/docs/en/kimi-code-cli/getting-started.html',
  },
  muse: {
    w: 'irm https://dev.meta.ai/install.ps1 | iex',
    m: 'curl -fsSL https://dev.meta.ai/install.sh | sh',
    url: 'https://dev.meta.ai/docs/muse-code',
  },
  zcode: { w: '', m: '', url: 'https://zcode.z.ai/en/docs/install' },
};

/** An agent of the catalogue of main/agents.js, and whether it is found in the system. */
export const Agent = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  file: Schema.optionalKey(Schema.String),
  found: Schema.Boolean,
  builtin: Schema.Boolean,
});
export type Agent = typeof Agent.Type;
/** The agents of an answer; main's `{ error }` and anything else is no list. */
export const agentsOf = (answer: unknown): readonly Agent[] =>
  Array.isArray(answer)
    ? (answer as readonly Record<string, unknown>[]).map((a) => ({
        id: String(a['id']),
        title: String(a['title']),
        ...(typeof a['file'] === 'string' && a['file'] ? { file: a['file'] } : {}),
        found: a['found'] === true,
        builtin: a['builtin'] === true,
      }))
    : [];

/** How long "Copied" stays on the button, in milliseconds. */
const COPIED_MS = 1500;

const Msg = UiSchema.TaggedEnum({
  Came: { answer: Schema.Unknown },
  Switched: { id: Schema.String, on: Schema.Boolean },
  Copied: { id: Schema.String },
  /** The button says "Copy" again. */
  Reset: { id: Schema.String },
  OpenedPage: { url: Schema.String },
  Left: {},
  Done: {},
});
export const AgentsEvents = UiSchema.TaggedEnum({ Closed: {} });

/** A pause, then a message. */
class Wait extends Command.Service<Wait>()('kermach/AgentsWait', {
  args: { ms: Schema.Finite },
  success: Schema.Void,
  // Nothing here fails; the type is for Command.match, which asks for both ways.
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ ms }) => Effect.sleep(ms)));
}

/** Once the dialog is laid out, shows the row it was opened for (before that the rows have no place). */
const Reveal = Mount.make('AgentsReveal', { args: { focus: Schema.String } }, (node: HTMLElement, { focus }) =>
  Effect.sync(() => {
    if (focus)
      requestAnimationFrame(() => {
        const dlg = node.closest('.dlg');
        const at =
          focus === 'new'
            ? dlg?.querySelector('.agn')
            : dlg?.querySelector(`.agt .chk[data-id="${CSS.escape(focus)}"]`);
        // As the legacy window: the mark comes with the scroll, once the dialog is laid out.
        if (focus !== 'new') at?.classList.add('cur');
        at?.scrollIntoView({ block: focus === 'new' ? 'start' : 'center' });
      });
    return Component.noop;
  }),
);

const AgentsView = Html.component({
  name: 'AgentsDialog',
  props: Schema.Struct({ focus: Schema.String }),
  model: Schema.Struct({
    /** null until main answers. */
    list: Schema.NullOr(Schema.Array(Agent)),
    /** The agents whose button says "Copied" now. */
    copied: Schema.Array(Schema.String),
  }),
  message: Msg,
  events: AgentsEvents,
  reads: { lang: Lang, settings: Settings },
}).make({
  init: ($) =>
    $.set({ list: null, copied: [] }).run(
      AgentsList.make().pipe(
        Command.match({ onSuccess: (answer) => Msg.Came({ answer }), onFailure: () => Msg.Came({ answer: [] }) }),
      ),
    ),
  update: ($, message) => {
    const { model } = $;
    return Msg.match(message, {
      Came: ({ answer }) => $.evolve({ list: agentsOf(answer) }),
      Switched: ({ id, on }) =>
        $.run(
          SettingsChange.make({ patch: { agents: { [id]: on } } }).pipe(
            Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }),
          ),
        ),
      // The command is the one of the table for the agent, never a text of the page.
      Copied: ({ id }) => {
        const it = INSTALL[id];
        const cmd = isMac() ? it?.m : it?.w;
        if (!cmd) return model;
        return $.evolve({ copied: [...model.copied, id] }).run(
          ClipWrite.make({ payload: cmd }).pipe(
            Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }),
          ),
          Wait.make({ ms: COPIED_MS }).pipe(
            Command.match({ onSuccess: () => Msg.Reset({ id }), onFailure: () => Msg.Done() }),
          ),
        );
      },
      Reset: ({ id }) => {
        const at = model.copied.indexOf(id);
        return at < 0 ? model : { ...model, copied: model.copied.filter((_, i) => i !== at) };
      },
      OpenedPage: ({ url }) =>
        // Only an address of the table is opened.
        Object.values(INSTALL).some((it) => it.url === url)
          ? $.run(
              LinkOpen.make({ url }).pipe(Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() })),
            )
          : model,
      Left: () => $.emit(AgentsEvents.Closed()),
      Done: () => model,
    });
  },
  view: (h, { list, copied }) => {
    const { focus } = h.props;
    const { lang, settings: s } = h.reads;
    if (!list || !s) return h.div.attr('hidden', '');
    const { t } = translator(lang);
    const found = list.filter((a) => a.found);
    const missing = list.filter((a) => !a.found);
    const mac = isMac();
    const logo = (id: string) => {
      const mark = logoOf(id);
      return h.i.class('logo').children(...(mark ? logoView(h, mark) : []));
    };
    /** The command and the link of an agent that is not installed. */
    const how = (id: string) => {
      const it = INSTALL[id] ?? { w: '', m: '', url: '' };
      const cmd = mac ? it.m : it.w;
      return h.span.class('how').children(
        cmd
          ? [
              h.span
                .key('what')
                .class('sub')
                .children(
                  mac
                    ? t('dialogs.komandaTerminal', 'Terminal command:')
                    : t('dialogs.komandaPowerShell', 'PowerShell command:'),
                ),
              h.span
                .key('line')
                .class('line')
                .children(
                  h.code(cmd),
                  h.button
                    .class('copy')
                    .attrs({ 'data-testid': TESTID.agentsCopy, 'data-id': id })
                    .on('click', Msg.Copied({ id }))
                    .children(
                      copied.includes(id) ? t('dialogs.skopirovano', 'Copied') : t('dialogs.kopirovat', 'Copy'),
                    ),
                ),
            ]
          : h.span
              .class('sub')
              .children(t('dialogs.komandyNet', 'no command — how to install is written on the agent’s page')),
        it.url &&
          h.button
            .key('link')
            .class('link')
            .attrs({ 'data-testid': TESTID.agentsPage, 'data-id': id, title: it.url })
            .on('click', Msg.OpenedPage({ url: it.url }))
            .children(t('dialogs.stranicaAgenta', 'Agent page')),
      );
    };
    const row = (a: Agent) => {
      const sub = !a.found
        ? t('dialogs.neUstanovlen', 'not installed')
        : a.builtin
          ? t('dialogs.vstroennyyVsegdaVklyuchenMetki', 'built in, always on: labels and sound')
          : t('dialogs.rabotaetKakTerminalBez', 'works as a terminal: no labels or sound');
      const text = h.span.children(
        h.span.class('nm').children(a.title),
        h.span.class('sub').children(sub),
        !a.found && how(a.id),
      );
      if (a.found && !a.builtin)
        return h.label
          .key(a.id)
          .class('chk')
          .attrs({ 'data-testid': TESTID.agentsRow, 'data-id': a.id })
          .children(
            h.input
              .attrs({ 'data-id': a.id, type: 'checkbox' })
              .checked(s.agents[a.id] === true)
              .on('change', ({ checked }) => Msg.Switched({ id: a.id, on: checked })),
            logo(a.id),
            text,
          );
      return (a.found ? h.label : h.div)
        .key(a.id)
        .class('chk', !a.found && 'na')
        .attrs({ 'data-testid': TESTID.agentsRow, 'data-id': a.id })
        .children(h.span.class('fixed'), logo(a.id), text);
    };
    return Modal(h, {
      props: { title: t('dialogs.agenty', 'Agents'), width: 520, scroll: true },
      onEmit: { Cancelled: () => Msg.Left(), Entered: () => Msg.Left() },
      slots: {
        body: [
          h.div
            .class('msg')
            .onMount(Reveal({ focus }))
            .children(
              h.div
                .class('muted')
                .children(
                  t(
                    'dialogs.agentyVvod',
                    'The program looks for agents every time this window opens. Installed a new one? Close the window and open it again.',
                  ),
                ),
            ),
          h.div
            .class('sec', 'agt')
            .children(
              h.div
                .class('cap')
                .children(
                  t('dialogs.agentyUstanovleno', 'Installed: {n} of {all}', { n: found.length, all: list.length }),
                ),
              h.div.class('list').children(...found.map(row)),
            ),
          missing.length > 0 &&
            h.div
              .class('sec', 'agt', 'agn')
              .children(
                h.div.class('cap').children(t('dialogs.agentyNeUstanovleny', 'Not installed — how to install')),
                h.div.class('list').children(...missing.map(row)),
              ),
          h.div
            .class('btns')
            .children(
              h.button
                .class('cancel', 'ok')
                .attr('data-testid', TESTID.dialogCancel)
                .on('click', Msg.Left())
                .children(t('common.close', 'Close')),
            ),
        ],
      },
    });
  },
});

export const AgentsDialog = AgentsView.pipe(
  Component.provide(Layer.mergeAll(AgentsList.layer, ClipWrite.layer, LinkOpen.layer, Wait.layer)),
);
