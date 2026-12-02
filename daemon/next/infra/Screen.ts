// Infrastructure (plan 7.2): the copy of a terminal screen. The only file that builds an xterm terminal: the addons,
// the title and OSC 9 handlers, the hook on the scroll of the buffer. The domain still reads the buffer of `term`
// (rows of text, cursor, alternate screen) and core/keep-cursor.ts and the snapshot use its internals — the rules of
// reading are domain code, the object comes from here. xterm headless is plain JS with no system calls, so unit tests
// use the real one with fake time instead of a fake screen.
import { Context } from 'effect';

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
}

export interface ScreenApi {
  /** Терминал xterm headless. */
  readonly term: any;
  /** Содержимое экрана с цветами (addon-serialize). */
  readonly serialize: () => string;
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
      return { term, serialize: () => serializer.serialize() };
    },
  };
}
