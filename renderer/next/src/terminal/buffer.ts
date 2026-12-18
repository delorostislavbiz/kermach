// The read of a tab's buffer for `kermach tab buffer` (t1231), from renderer/project-page.js `KermachTermBuffer`: the rows
// on the screen of its terminal, as text and as cells. Main calls the function of the window through executeJavaScript and
// compares the rows with the text of the daemon (plugins/browser/cli.js `termBuffer`).
// - The terminals are known here by the sid of their tab; an island adds its own and takes it away.
// - What the window knows of its tabs comes from the page, as the arguments of the mount that offers the function.
// - The refusals are the words of the command, in one language, as on the legacy page and in cli.js.
import { Effect, Schema, Stream } from 'effect';
import { Component, Mount } from 'effect/ui';
import type { Terminal } from '@xterm/xterm';

/** A cell: its column, the characters, the code, the width. The second half of a wide character is not told. */
type Cell = readonly [col: number, chars: string, code: number, width: number];
export type Screen = {
  readonly cols: number;
  readonly rows: number;
  readonly type: string;
  readonly baseY: number;
  readonly viewportY: number;
  readonly length: number;
  readonly cursor: readonly [x: number, y: number];
  readonly lines: readonly { readonly text: string; readonly wrapped: boolean; readonly cells: readonly Cell[] }[];
};

/** The rows on the screen. An empty write comes first: the terminal parses all it was given before it answers. */
export const readScreen = (term: Pick<Terminal, 'write' | 'buffer' | 'cols' | 'rows'>): Promise<Screen> =>
  new Promise((resolve) => {
    term.write('', () => {
      const b = term.buffer.active;
      const cell = b.getNullCell();
      const lines = [];
      for (let y = b.viewportY; y < b.viewportY + term.rows; y++) {
        const line = b.getLine(y);
        const cells: Cell[] = [];
        for (let c = 0; line && c < term.cols; c++) {
          if (!line.getCell(c, cell) || cell.getWidth() === 0) continue;
          cells.push([c, cell.getChars(), cell.getCode(), cell.getWidth()]);
        }
        lines.push({ text: line?.translateToString(false) ?? '', wrapped: !!line?.isWrapped, cells });
      }
      resolve({
        cols: term.cols,
        rows: term.rows,
        type: b.type,
        baseY: b.baseY,
        viewportY: b.viewportY,
        length: b.length,
        cursor: [b.cursorX, b.cursorY],
        lines,
      });
    });
  });

const Known = Schema.Struct({
  /** The tabs with a pane. */
  tabs: Schema.Array(
    Schema.Struct({ sid: Schema.String, kind: Schema.String, title: Schema.String, state: Schema.String }),
  ),
  /** The sids of the tabs in the background. */
  hidden: Schema.Array(Schema.String),
});
export type Known = typeof Known.Type;
type Screens = ReadonlyMap<string, () => Promise<Screen>>;
type Answer =
  | ({ readonly ok: true; readonly kind: string; readonly title: string; readonly state: string } & Screen)
  | { readonly error: string; readonly code: 4 };

/** The answer to main. `sid` is what the command was given, so it may be anything. */
export const answerOf = async (known: Known, screens: Screens, sid: unknown): Promise<Answer> => {
  const tab = known.tabs.find((t) => t.sid === sid);
  const read = tab && screens.get(tab.sid);
  if (tab && read) return { ok: true, kind: tab.kind, title: tab.title, state: tab.state, ...(await read()) };
  const error = known.hidden.some((s) => s === sid)
    ? 'вкладка скрыта: окно её не рисует, буфера в окне нет — сначала «Показать»'
    : `нет вкладки ${String(sid).slice(0, 40)} в окне проекта — номера печатает kermach tab list`;
  return { error, code: 4 };
};

/** The terminals of the page. */
const screens = new Map<string, () => Promise<Screen>>();
/** The size of the tab's terminal on the page; null when it has none (a tab not drawn yet). */
export const sizeOf = async (sid: string): Promise<{ readonly cols: number; readonly rows: number } | null> => {
  const read = screens.get(sid);
  if (!read) return null;
  const { cols, rows } = await read();
  return { cols, rows };
};
/** The terminal of a tab is open; the returned function takes it away. */
export const offerScreen = (sid: string, read: () => Promise<Screen>): (() => void) => {
  screens.set(sid, read);
  return () => {
    if (screens.get(sid) === read) screens.delete(sid);
  };
};

/** The function in the window, as long as the page lives. */
export const TermBuffer = Mount.make('TermBuffer', { args: Known.fields }, (_node: HTMLElement, first, changes) =>
  Effect.gen(function* () {
    let now: Known = first;
    const w = window as Window & { KermachTermBuffer?: (sid: unknown) => Promise<Answer> };
    const call = (sid: unknown) => answerOf(now, screens, sid);
    yield* Effect.acquireRelease(
      Effect.sync(() => void (w.KermachTermBuffer = call)),
      () =>
        Effect.sync(() => {
          if (w.KermachTermBuffer === call) delete w.KermachTermBuffer;
        }),
    );
    yield* changes.pipe(Stream.runForEach((next) => Effect.sync(() => void (now = next))));
    return Component.noop;
  }),
);
