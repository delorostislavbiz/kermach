// The area of the terminals before the first tab (docs/renderer-inventory.md P37), from renderer/terminal.js
// `loadTerminalFont` and renderer/project-page.js `size`: its size for the first list. The font comes first: xterm
// measures a letter once, when it opens. The size is measured after the plugins' code, at most 500 ms of it (t277): their
// rows and panels take room ("Limits" shows the bottom line at once).
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { settled } from '../plugins/loader.ts';
import { measureTerminal } from './fit.ts';
import { termOptions } from './options.ts';

/** The font file has one face; the weight and the size are those of the letters of a tab. */
const FONT = '100 17px "Kermach Mono"';
/** The signs come with it: a letter of WebGL is drawn once and kept, so a font that comes later would not be seen. */
const SIGNS = '100 17px "Kermach Signs"';
const loadFont = Effect.promise(async () => {
  // Without the signs the terminal works as before: the system has them. So they don't say whether the font is there.
  const signs = document.fonts.load(SIGNS).catch(() => []);
  const own = await document.fonts.load(FONT).then(
    () => document.fonts.check(FONT),
    () => false,
  );
  await signs;
  return own;
});

/** The font is loaded (or it is not there: the program works with another one), and the size of a terminal in the area. */
export const Measured = Schema.Struct({ font: Schema.Boolean, cols: Schema.Finite, rows: Schema.Finite });
export type Measured = typeof Measured.Type;

/** The work of #panes: one `Measured`, when the font is there and `ready` says that the settings are read. */
export const TermArea = Mount.makeStream(
  'TermArea',
  {
    args: { ready: Schema.Boolean, font: Schema.Finite, theme: Schema.Record(Schema.String, Schema.String) },
  },
  (panes: HTMLElement, first, changes) =>
    Stream.callback<Measured>((queue: Queue.Queue<Measured, Cause.Done>) =>
      Effect.gen(function* () {
        let now = first;
        let loaded: boolean | null = null;
        let told = false;
        const tell = (): void => {
          if (told || loaded === null || !now.ready) return;
          told = true;
          const size = measureTerminal(panes, termOptions(now.theme, now.font)) ?? { cols: 80, rows: 24 };
          Queue.offerUnsafe(queue, { font: loaded, ...size });
        };
        yield* changes.pipe(
          Stream.runForEach((args) =>
            Effect.sync(() => {
              now = args;
              tell();
            }),
          ),
          Effect.forkScoped,
        );
        const font = yield* loadFont;
        yield* Effect.promise(settled);
        loaded = font;
        tell();
      }),
    ),
);
