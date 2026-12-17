/* eslint-disable no-control-regex */
// The paste by the person (docs/renderer-inventory.md X5), ported from renderer/terminal.js, and the cleanup before it.
//
// Foreign text before it is pasted into the terminal (docs/renderer-inventory.md S26, t75). Ported from renderer/paste-safe.js.
// Text from a website can carry invisible control characters. ESC[201~ closes the bracketed paste, and a newline after it would be
// taken by the program as Enter, so the command would run by itself. ESC is replaced with a visible ␛, as in Orca, so it shows that
// the character was there. Other C0 controls (except tab and newline), DEL and C1 0x80-0x9F are removed: outside the brackets ^C would
// interrupt the program, ^H would erase what was typed, 0x9B is CSI in one character. Normal text has none of them.
// All line breaks become LF: xterm does not change a lone CR, and it would reach the program as Enter.
// The same cleanup is used for the paste of a page text from the embedded browser (t39).
import { Schema } from 'effect';
import type { Terminal } from '@xterm/xterm';
import type { SystemShape } from '../adapter/system.ts';

/**
 * Text without control characters except tab and LF; ESC as a visible ␛. A value that is no string is made one first, as the old function did.
 */
export function cleanPasteText(text: unknown): string {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\x1b/g, '␛')
    .replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g, '');
}

export type PasteDeps = Pick<SystemShape, 'clipRead'> & {
  /** To the program, as it is. */
  readonly write: (data: string) => void;
  /** Asks the person whether to paste this many lines; null: another question took the place of this one. */
  readonly ask: (lines: number) => Promise<boolean | null>;
  /** A line of the page in the terminal. */
  readonly say: (text: string) => void;
};

/** The paste by the person. xterm puts the paste brackets around the text itself if the program has turned them on. */
export const makePaste = (
  term: Pick<Terminal, 'paste' | 'focus' | 'modes'>,
  { clipRead, write, ask, say }: PasteDeps,
) => {
  /**
   * Without the brackets every line would run at once, so several lines ask first, as in Windows Terminal (t104); Claude
   * and Codex turn the brackets on. The line break at the end of one line (a line copied whole from a site) goes, and the
   * person presses Enter (t2098). Inside the brackets nothing runs, so the text goes as it is.
   */
  const text = async (given: string): Promise<void> => {
    const body = given.replace(/[\r\n]+$/, '');
    const bare = !term.modes.bracketedPasteMode;
    const several = /[\r\n]/.test(body);
    if (bare && several) {
      const yes = await ask(body.split(/\r\n|\r|\n/).length);
      // The focus is in the question that is open now: an Enter in the terminal under it would run what is typed there (D-050).
      if (yes === null) return;
      term.focus();
      if (!yes) return;
    }
    term.paste(cleanPasteText(bare && !several ? body : given));
  };
  /** The clipboard: its text, else the path of its picture, in the brackets always, so that Claude Code attaches it. */
  const clipboard = async (): Promise<void> => {
    const got = await clipRead();
    if ('error' in got) {
      if (got.error) say(got.error);
    } else if (got.text) await text(got.text);
    else if (got.imagePath) write(`\x1b[200~${got.imagePath}\x1b[201~`);
  };
  return { text, clipboard };
};

/**
 * The paste event of the page (on macOS the menu item Edit, Paste): xterm would paste its text as it is, without the cleanup
 * and the question (t222).
 */
export const watchPaste = (pane: HTMLElement, paste: (text: string) => void, signal: AbortSignal): void =>
  pane.addEventListener(
    'paste',
    (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const text = ev.clipboardData?.getData('text/plain');
      if (text) paste(text);
    },
    { capture: true, signal },
  );

export type Question = { readonly id: number; readonly lines: number };
/** `yes` is null when another question took the place of this one. */
export const Answer = Schema.Struct({ id: Schema.Finite, yes: Schema.NullOr(Schema.Boolean) });
export type Answer = typeof Answer.Type;
/** The number of the last question of the page: one row for all terminals, so an old answer fits no new question. */
let last = 0;
/**
 * The question of one terminal: the page shows it and brings the answer later. A new question takes the place of the one
 * before, which is answered with null. An answer has the number of its question, so one that comes late is not taken for
 * the next.
 */
export const oneQuestion = (show: (question: Question) => void) => {
  let id = 0;
  let waits: ((yes: boolean | null) => void) | null = null;
  return {
    ask: (lines: number): Promise<boolean | null> =>
      new Promise((resolve) => {
        waits?.(null);
        waits = resolve;
        id = ++last;
        show({ id, lines });
      }),
    answer: (to: Answer): void => {
      if (to.id !== id) return;
      waits?.(to.yes);
      waits = null;
    },
  };
};
