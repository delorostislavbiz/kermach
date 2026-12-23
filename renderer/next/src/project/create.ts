// A new tab of the project window (docs/renderer-inventory.md P26, P29), from renderer/project-page.js `create` and
// `errorTab`: what each item of the "+" menu starts, the call with the size of the area, and the "Error" tab.
// - A person opened it, so the options always have `human: true`: main takes the project setting "no permission
//   questions" by it (t851). `bypass` comes only from the item "Claude without permission prompts". Both are made here and
//   nowhere else; a plugin's `openTab` (request 16) does not come this way.
// - The size is the one a terminal has in the area of the panes now, measured as the legacy `size` does; the first
//   measure stands in when the area cannot be measured (a hidden page, a test).
// - A tab that main refuses gets its own "Error" tab (t1211, D-158): as a line in the open tab the error got lost in its
//   output. Its sid begins with "-": it is not attached and not in the order main keeps (`reorderOf`); its terminal
//   sends its size, as the legacy one does (project-page.js:437).
import { Effect, Schema } from 'effect';
import { Command } from 'effect/ui';
import { TerminalsClient } from '../adapter/clients.ts';
import { AdapterError } from '../adapter/errors.ts';
import { Tab, tabOf } from '../adapter/terminals.ts';
import { measureTerminal } from '../terminal/fit.ts';
import { termOptions } from '../terminal/options.ts';
import { type Layout, placeIn, rects } from './layout.ts';
import { paneOf, shown, type Tabs } from './tabs.ts';

/** What an item starts: the kind of the tab, a named agent of Claude (t251), and "without permission questions" (t851). */
export const Launch = Schema.Struct({
  kind: Schema.String,
  agent: Schema.optionalKey(Schema.String),
  bypass: Schema.optionalKey(Schema.Boolean),
});
export type Launch = typeof Launch.Type;

/** What the item with this id of the "+" menu starts; null for an item that starts nothing. */
export const launchOf = (id: string): Launch | null => {
  if (id.startsWith('addClaudeAgent-')) return { kind: 'claude', agent: id.slice('addClaudeAgent-'.length) };
  if (id.startsWith('addAgent-')) return { kind: `agent:${id.slice('addAgent-'.length)}` };
  const kinds: Record<string, Launch> = {
    addClaude: { kind: 'claude' },
    addClaudeBypass: { kind: 'claude', bypass: true },
    addCredits: { kind: 'credits' },
    addCodex: { kind: 'codex' },
    addShell: { kind: 'shell' },
  };
  return kinds[id] ?? null;
};

/** The options of `term:create` for a tab a person opened. */
export const optsOf = ({ agent, bypass }: Launch): Record<string, unknown> => ({
  ...(agent !== undefined && { agent }),
  human: true,
  ...(bypass && { bypass: true }),
});

/** The part of a layout a new tab goes into, in shares of the area; null without a layout. */
export const Part = Schema.NullOr(
  Schema.Struct({ x: Schema.Finite, y: Schema.Finite, w: Schema.Finite, h: Schema.Finite }),
);
export type Part = typeof Part.Type;
export const partOf = (lay: Layout | null): Part => (lay && rects(lay.kind, lay.fr)[lay.focus]) || null;

/**
 * The size of a terminal in the area of the panes, or in the focused part of a layout (the legacy `size`); null when it
 * cannot be measured.
 */
export const measureNow = (font: number, theme: Record<string, string>, part: Part = null) => {
  const panes = typeof document.getElementById === 'function' ? document.getElementById('panes') : null;
  if (!panes) return null;
  if (part) {
    const box = document.createElement('div');
    box.className = 'lmeasure';
    Object.assign(box.style, placeIn(part, '0px'));
    panes.append(box);
    try {
      const size = measureTerminal(box, termOptions(theme, font));
      if (size) return size;
    } finally {
      box.remove();
    }
  }
  return measureTerminal(panes, termOptions(theme, font));
};
const sizeNow = (font: number, theme: Record<string, string>, part: Part) =>
  Effect.sync(() => measureNow(font, theme, part));

/** The size for the first list of a window that opens into a layout: its tabs are started for the focused part. */
export class PartSize extends Command.Service<PartSize>()('kermach/PartSize', {
  args: { font: Schema.Finite, theme: Schema.Record(Schema.String, Schema.String), part: Part },
  success: Schema.NullOr(Schema.Struct({ cols: Schema.Finite, rows: Schema.Finite })),
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(({ font, theme, part }) => sizeNow(font, theme, part));
}

/** Opens the tab. `cols` and `rows` are the first measure of the area. */
export class NewTab extends Command.Service<NewTab>()('kermach/NewTab', {
  args: {
    launch: Launch,
    font: Schema.Finite,
    theme: Schema.Record(Schema.String, Schema.String),
    cols: Schema.Finite,
    rows: Schema.Finite,
    part: Part,
  },
  success: Tab,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TerminalsClient,
      (client) =>
        ({ launch, font, theme, cols, rows, part }) =>
          Effect.gen(function* () {
            const size = (yield* sizeNow(font, theme, part)) ?? { cols, rows };
            const { session } = yield* client('term:create', {
              kind: launch.kind,
              cols: size.cols,
              rows: size.rows,
              opts: optsOf(launch),
            });
            return tabOf(session);
          }),
    ),
  );
}

/** The new tab is there and on the screen at once, before a new list has it. */
export const created = (now: Tabs, tab: Tab): Tabs =>
  shown(
    now.panes.some((p) => p.sid === tab.sid)
      ? now
      : { ...now, panes: [...now.panes, paneOf(tab)], order: [...now.order, tab.sid] },
    tab.sid,
  );

/**
 * A tab a plugin opened (`host.openTab`, project-page.js `create` with `fromPlugin`): on the screen, unless the plugin
 * said `focus: false` and a tab is there already (t706).
 */
export const pluginOpened = (now: Tabs, tab: Tab, focus: boolean): Tabs => {
  if (focus || !now.active) return created(now, tab);
  if (now.panes.some((p) => p.sid === tab.sid)) return now;
  return { ...now, panes: [...now.panes, paneOf(tab)], order: [...now.order, tab.sid] };
};

/** The colour of the "Error" tab (project-page.js `errorTab`). */
const ERROR_COLOR = '#F24E50';
/** A new sid of an "Error" tab, made where its failure is heard, not in `update`. */
export const errorSid = (): string => `-${Date.now()}`;

/** The "Error" tab, on the screen: a shell that did not start and has no terminal of main; `why` is the tooltip of its state. */
export const failedTab = (now: Tabs, sid: string, title: string, why: string): Tabs => {
  const pane = {
    ...paneOf({
      sid,
      kind: 'shell',
      title,
      color: ERROR_COLOR,
      runs: '',
      icon: 'terminal',
      bypass: false,
      warm: false,
      warmLast: null,
      ctxWin: '',
      ctxRun: '',
      card: false,
      state: '',
      alive: false,
      hidden: false,
      connecting: false,
      failed: true,
      notice: '',
    }),
    why,
  };
  return shown({ ...now, panes: [...now.panes, pane] }, sid);
};
