// Infrastructure (plan 7.2, plan 03 S7.8): the copy of a terminal screen. The only file that builds an xterm terminal
// and the only one that reads it: the addons, the title and OSC 9 handlers, the hook on the scroll of the buffer, and
// the operations a tab needs — write, wait until what was written is parsed, resize, the rows as text, the visible
// screen with its cells, the snapshot for a window, and the two that are tied to the order of the writes: `subscribe`
// (a snapshot, then everything written after it) and `read`. All of them are synchronous and answer in the same turn; what the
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

/** Who follows the output of a screen: a window that shows the tab. */
export interface ScreenFollower {
  /** The screen as it is at one point of the order of the writes; what was written after it comes through `data`. */
  readonly snapshot: (snapshot: string) => void;
  readonly data: (d: string) => void;
  /** The subscription was dropped or replaced before its snapshot was taken. */
  readonly cancelled: () => void;
  /** The snapshot was not taken or not handed over. `taken` — the follower has the snapshot and stays subscribed. */
  readonly failed: (e: unknown, taken: boolean) => void;
}

/** The rows without the empty ones at the end. */
export const withoutEmptyTail = (rows: string[]): string[] => {
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  return rows;
};

export interface ScreenApi {
  /** Терминал xterm headless. For this file and for the harnesses of the tests; a tab uses the operations below. */
  readonly term: any;
  /** Output of the program: parsed later, in the order it was written; the followers get it now. */
  readonly write: (d: string) => void;
  /**
   * Подписать: снимок экрана, следом — всё, что пришло после снимка. Копия экрана разбирает вывод не сразу, поэтому
   * снимок снимается в колбэке пустой записи: к этому моменту разобран ровно весь вывод, пришедший до подписки, а
   * более поздний придержан. No chunk is in both, none is lost. `key` — who subscribes: a second subscription of
   * the same key replaces the first.
   */
  readonly subscribe: (key: unknown, follower: ScreenFollower) => void;
  readonly unsubscribe: (key: unknown) => void;
  /** Nobody follows the screen any more. A subscription whose snapshot was not taken yet is told `cancelled`. */
  readonly unsubscribeAll: () => void;
  readonly followers: () => number;
  /**
   * The screen when everything written before this call is parsed: 'ansi' — with colours (the snapshot), otherwise
   * plain text without the empty rows at the end.
   */
  readonly read: (format: string | undefined, done: (text: string) => void, failed: (e: unknown) => void) => void;
  /** `done` runs when everything written before this call is parsed. */
  readonly after: (done: () => void) => void;
  /** A new size; the cursor keeps its place in a long line (keep-cursor.ts). Applied after what was written before. */
  readonly resize: (cols: number, rows: number) => void;
  /**
   * The rows of the buffer, the scrollback first; the cells of a row that were never written are cut. `last` — only
   * that many rows from the bottom of the buffer (all of them when the buffer is shorter).
   */
  readonly lines: (last?: number) => string[];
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
      const after = (done: () => void): void => term.write('', done);
      const lines = (last?: number): string[] => {
        const b = term.buffer.active;
        const rows: string[] = [];
        for (let i = last === undefined ? 0 : Math.max(0, b.length - last); i < b.length; i++)
          rows.push(b.getLine(i)?.translateToString(true) ?? '');
        return rows;
      };
      const snapshot = (): string => {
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
      };
      /** Подписчики на вывод. held — придержанный вывод, пока готовится снимок; null — вывод идёт сразу. */
      const subs = new Map<unknown, { held: string[] | null; id: number; follower: ScreenFollower }>();
      let seq = 0;
      /** Снимок подписчику — вторым проходом очереди. */
      const hand = (key: unknown, id: number, follower: ScreenFollower): void => {
        const sub = subs.get(key);
        if (!sub || sub.id !== id) return follower.cancelled();
        let taken = false;
        // Бросок здесь остановил бы копию экрана вкладки навсегда (t633): что случилось, узнаёт подписчик.
        try {
          follower.snapshot(snapshot());
          taken = true;
          for (const data of sub.held || []) follower.data(data);
        } catch (e) {
          if (!taken) subs.delete(key);
          follower.failed(e, taken);
        }
        sub.held = null;
      };
      // `term.write` and `term.dispose` are looked up at every call: a harness of the tests may wrap them.
      return {
        term,
        write: (d) => {
          term.write(d);
          for (const sub of subs.values()) {
            if (sub.held) sub.held.push(d);
            else sub.follower.data(d);
          }
        },
        subscribe: (key, follower) => {
          const id = ++seq;
          subs.set(key, { held: [], id, follower });
          // Два прохода очереди (t465): подписка с новым размером зовёт resize, keepCursor ставит курсор записью ESC в
          // term, и эта запись встаёт в очередь после первого прохода. Придержанное до первого прохода разобрано к
          // снимку — в снимок оно попадёт, повторять его нельзя.
          after(() => {
            const first = subs.get(key);
            if (first && first.id === id) first.held = [];
            after(() => hand(key, id, follower));
          });
        },
        unsubscribe: (key) => void subs.delete(key),
        unsubscribeAll: () => subs.clear(),
        followers: () => subs.size,
        read: (format, done, failed) =>
          after(() => {
            // Бросок здесь остановил бы копию экрана вкладки навсегда (t633).
            let text: string;
            try {
              text = format === 'ansi' ? snapshot() : withoutEmptyTail(lines()).join('\n');
            } catch (e) {
              return failed(e);
            }
            done(text);
          }),
        after,
        resize: (cols, rows) =>
          keep.keepCursor(
            term,
            () => term.resize(cols, rows),
            () => ({ cols, rows }),
          ),
        lines,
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
        snapshot,
        dispose: () => term.dispose(),
      };
    },
  };
}
