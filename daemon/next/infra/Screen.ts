// Infrastructure (plan 7.2, plan 03 S7.8): the copy of a terminal screen. The only file that builds an xterm terminal
// and the only one that reads it: the addons, the title and OSC 9 handlers, the hook on the scroll of the buffer, and
// the operations a tab needs — write, wait until what was written is parsed, resize, the rows as text, the visible
// screen with its cells, the snapshot for a window. All of them are synchronous and answer in the same turn; what the
// rows mean is decided by the rules (core/*). xterm headless is plain JS with no system calls, so unit tests use the
// real one with fake time instead of a fake screen.
import { Context } from 'effect';
import { makeKeepCursor } from './keep-cursor.ts';

export interface ScreenOpts {
  readonly cols: number;
  readonly rows: number;
  readonly scrollback: number;
  /** Программа сменила заголовок (OSC 0/2). */
  readonly onTitle: (title: string) => void;
  /** OSC 9: уведомление агента. Ответ true — последовательность обработана. */
  readonly onOsc9: (data: string) => boolean;
  /** Буфер прокрутился. onScroll xterm срабатывает и при смене буфера, поэтому — сама прокрутка буфера. */
  readonly onScroll: () => void;
  /** The journal of the daemon: a failure while the size is changed. */
  readonly log: (line: string) => void;
}

/** A cell of the visible screen. */
export interface ScreenCell {
  readonly chars: string;
  readonly dim: boolean;
  readonly bold: boolean;
}

/** The visible screen: row 0 is the top one. */
export interface VisibleScreen {
  readonly rows: number;
  readonly cols: number;
  /** Text of the row; the cells that were never written are cut. */
  readonly text: (y: number) => string;
  readonly cell: (y: number, x: number) => ScreenCell | null;
}

export interface ScreenApi {
  /** Терминал xterm headless. For this file and for the harnesses of the tests; a tab uses the operations below. */
  readonly term: any;
  /** Output of the program or of the daemon itself: parsed later, in the order it was written. */
  readonly write: (d: string) => void;
  /** `done` runs when everything written before this call is parsed. */
  readonly after: (done: () => void) => void;
  /** A new size; the cursor keeps its place in a long line (keep-cursor.ts). Applied after what was written before. */
  readonly resize: (cols: number, rows: number) => void;
  /** Every row of the buffer, the scrollback first; the cells of a row that were never written are cut. */
  readonly lines: () => string[];
  /** The visible screen with its cells. */
  readonly visible: () => VisibleScreen;
  /** The alternate screen is shown and the scroll region is the whole screen. */
  readonly altFull: () => boolean;
  /**
   * Снимок экрана с цветами. addon-serialize не сохраняет область прокрутки (DECSTBM) и сохранённый курсор (DECSC): Claude
   * с областью прокрутки после повторного открытия окна прокручивал весь экран, рамка поля ввода уезжала (t465).
   * Дописываем их сами, курсор — обратно на место: DECSTBM уводит его в начало.
   */
  readonly snapshot: () => string;
  /** The tab is over: the copy of the screen is given up. */
  readonly dispose: () => void;
}

export interface ScreensApi {
  readonly make: (o: ScreenOpts) => ScreenApi;
}

export class Screens extends Context.Service<Screens, ScreensApi>()('kermach/Screens') {}

/** Настоящий экран: модули @xterm/headless, addon-unicode11, addon-serialize. */
export function liveScreens(mods: {
  readonly Terminal: any;
  readonly Unicode11Addon: any;
  readonly SerializeAddon: any;
}): ScreensApi {
  return {
    make: (o) => {
      // reflowCursorLine — как у окна (t448).
      const term = new mods.Terminal({
        cols: o.cols,
        rows: o.rows,
        scrollback: o.scrollback,
        allowProposedApi: true,
        reflowCursorLine: true,
      });
      const serializer = new mods.SerializeAddon();
      term.loadAddon(serializer);
      term.loadAddon(new mods.Unicode11Addon());
      term.unicode.activeVersion = '11';
      term.onTitleChange((t: string) => o.onTitle(t));
      term.parser.registerOscHandler(9, (d: string) => o.onOsc9(d));
      const bs = term._core._bufferService;
      const scroll = bs.scroll.bind(bs);
      bs.scroll = (a: any, b: any) => {
        scroll(a, b);
        o.onScroll();
      };
      const keep = makeKeepCursor(o.log);
      // `term.write` and `term.dispose` are looked up at every call: a harness of the tests may wrap them.
      return {
        term,
        write: (d) => term.write(d),
        after: (done) => term.write('', done),
        resize: (cols, rows) =>
          keep.keepCursor(
            term,
            () => term.resize(cols, rows),
            () => ({ cols, rows }),
          ),
        lines: () => {
          const b = term.buffer.active;
          const rows: string[] = [];
          for (let i = 0; i < b.length; i++) rows.push(b.getLine(i)?.translateToString(true) ?? '');
          return rows;
        },
        visible: () => {
          const b = term.buffer.active;
          const cell = b.getNullCell();
          return {
            rows: term.rows,
            cols: term.cols,
            text: (y) => b.getLine(b.baseY + y)?.translateToString(true) || '',
            cell: (y, x) => {
              const c = b.getLine(b.baseY + y)?.getCell(x, cell);
              return c ? { chars: c.getChars(), dim: !!c.isDim(), bold: !!c.isBold() } : null;
            },
          };
        },
        altFull: () => {
          const b = term._core.buffer;
          return term.buffer.active.type === 'alternate' && b.scrollTop === 0 && b.scrollBottom === term.rows - 1;
        },
        snapshot: () => {
          let s: string = serializer.serialize();
          const core = term._core;
          const b = core.buffer;
          const origin = !!core.coreService.decPrivateModes.origin;
          const region = b.scrollTop !== 0 || b.scrollBottom !== term.rows - 1;
          const saved = b.savedX !== 0 || b.savedY !== 0;
          if (!region && !saved) return s;
          // Позиции ниже — от верха экрана: на время добавки режим origin выключен.
          if (origin) s += '\x1b[?6l';
          if (saved) s += `\x1b[${b.savedY + 1};${b.savedX + 1}H\x1b7`;
          if (region) s += `\x1b[${b.scrollTop + 1};${b.scrollBottom + 1}r`;
          // Включение origin тоже уводит курсор — в начало области, и строки дальше считаются от её верха.
          if (origin) s += `\x1b[?6h\x1b[${b.y - b.scrollTop + 1};${b.x + 1}H`;
          else s += `\x1b[${b.y + 1};${b.x + 1}H`;
          return s;
        },
        dispose: () => term.dispose(),
      };
    },
  };
}
