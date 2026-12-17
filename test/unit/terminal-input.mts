/* eslint-disable no-control-regex */
// The keys, the mouse, the paste and the drop of a terminal (docs/renderer-inventory.md X4–X7) on a made-up pane and a
// made-up xterm: with the new modules (renderer/next/src/terminal/input.ts) or with the legacy renderer/terminal.js, run
// whole. Both write what they do into one journal, in order, so the same events can be compared word for word. What an
// event would have done further on is in the journal too: whether it was stopped on the pane, and whether the browser's
// own action was cancelled. The clipboard is made up; the real one is never read or written.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { vi } from 'vite-plus/test';
import { openInput } from '../../renderer/next/src/terminal/input.ts';
import { legacyPage, ROOT } from './legacy-page.mts';

type Clip = { text?: string; imagePath?: string; error?: string };
/** What the person and the program have set up before the events. */
export type Scene = {
  readonly platform?: 'Win32' | 'MacIntel';
  /** The text selected in the terminal. */
  readonly selected?: string;
  /** The program has turned the paste brackets on. */
  readonly brackets?: boolean;
  /** The program wants the mouse: `none` is no. */
  readonly mouse?: string;
  readonly clip?: Clip;
  /** The answer of the person to a question about a paste. */
  readonly yes?: boolean;
  /** The setting `copySelect`. */
  readonly copySelect?: boolean;
};

/** A key, as the browser gives it. Without `type` it is pressed. */
export type Press = Partial<
  Pick<KeyboardEvent, 'type' | 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat'>
>;
/** A drop: the paths the bridge gives for its files, the text of the rows of the "Files" panel, the types of the data. */
type Dropped = { readonly files?: readonly string[]; readonly rows?: string; readonly types?: readonly string[] };

export type Side = {
  /** What has happened since the last call, in order. */
  readonly told: () => Promise<readonly string[]>;
  readonly key: (press: Press) => void;
  /** An event on the pane, or only on the window: the button is released outside. */
  readonly fire: (type: string, props?: object, on?: 'pane' | 'window') => void;
  readonly drop: (type: 'dragover' | 'drop', what: Dropped) => void;
};

/** An event that writes down who stopped it. */
class Seen extends Event {
  readonly calls: string[] = [];
  override preventDefault(): void {
    this.calls.push('prevented');
    super.preventDefault();
  }
  override stopPropagation(): void {
    this.calls.push('stopped');
    super.stopPropagation();
  }
}
const MODS = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
const eventOf = (type: string, props: object): any => {
  const ev = new Seen(type, { cancelable: true, bubbles: true });
  for (const [k, value] of Object.entries({ ...MODS, ...props })) Object.defineProperty(ev, k, { value });
  return ev;
};

/** A scene with its journal: the parts both sides share. */
const stage = (scene: Scene) => {
  const journal: string[] = [];
  const say = (line: string): void => void journal.push(line);
  let onKey: (ev: any) => boolean = () => true;
  let selected = scene.selected ?? '';
  const term = {
    modes: { bracketedPasteMode: !!scene.brackets, mouseTrackingMode: scene.mouse ?? 'none' },
    hasSelection: () => selected !== '',
    getSelection: () => selected,
    clearSelection: () => {
      selected = '';
      say('selection cleared');
    },
    paste: (text: string) => say(`paste ${JSON.stringify(text)}`),
    focus: () => say('focus'),
    attachCustomKeyEventHandler: (fn: (ev: any) => boolean) => void (onKey = fn),
  };
  const pane = Object.assign(new EventTarget(), {
    isConnected: true,
    classList: { contains: () => true },
    querySelector: () => null,
  });
  const window = new EventTarget();
  const io = {
    write: (data: string) => say(`program ${JSON.stringify(data)}`),
    clipRead: (): Promise<Clip> => Promise.resolve(scene.clip ?? {}),
    clipWrite: (text: string) => say(`clipboard ${JSON.stringify(text)}`),
    copySelect: () => scene.copySelect !== false,
    tabKey: (key: string, shift: boolean) => say(`tab ${key} ${shift}`),
  };
  const ask = (lines: number): Promise<boolean> => {
    say(`ask ${lines}`);
    return Promise.resolve(scene.yes ?? true);
  };
  const side: Side = {
    told: async () => {
      // The promises of the clipboard and of the question, then the timer of the copy.
      await new Promise((r) => setTimeout(r, 5));
      return journal.splice(0);
    },
    key: (press) => {
      const ev = eventOf(press.type ?? 'keydown', { key: '', code: '', repeat: false, ...press });
      // xterm does nothing with a key when the handler says false; otherwise the program gets it.
      const toProgram = onKey(ev);
      say(['key', ...ev.calls, toProgram ? 'to the program' : 'kept'].join(' '));
    },
    fire: (type, props = {}, on = 'pane') => {
      const ev = eventOf(type, { button: 0, buttons: 0, clientX: 0, clientY: 0, detail: 1, ...props });
      // The window hears an event on its way down, before the pane does.
      window.dispatchEvent(ev);
      if (on === 'pane') pane.dispatchEvent(ev);
      say([type, ...ev.calls].join(' '));
    },
    drop: (type, { files = [], rows = '', types }) => {
      const dataTransfer = {
        files: files.map((name) => ({ name })),
        types: types ?? [files.length ? 'Files' : 'application/x-kermach-paths'],
        getData: (t: string) => (t === 'application/x-kermach-paths' ? rows : ''),
        dropEffect: 'none',
      };
      const ev = eventOf(type, { dataTransfer });
      pane.dispatchEvent(ev);
      say([type, ...ev.calls, dataTransfer.dropEffect].join(' '));
    },
  };
  return { say, term, pane, window, io, ask, side };
};

/** What the bridge says of a file: its path. */
const filePath = (file: any): string => file.name;

/** The terminal of the new page, as the island sets it up. `close` is its end. */
export const newSide = (scene: Scene = {}): Side & { readonly close: () => void } => {
  const { say, term, pane, window, io, ask, side } = stage(scene);
  vi.stubGlobal('window', window);
  const close = openInput(pane as any, term as any, {
    ...io,
    mac: scene.platform === 'MacIntel',
    filePath,
    ask,
    say: (text) => say(`note ${text}`),
    redraw: () => say('redraw'),
  });
  return { ...side, close };
};

/** A note in the terminal, as both pages write it on the screen. */
const NOTE = /^\r\n\x1b\[38;2;141;145;165m\[([^]*)\]\x1b\[0m\r\n$/;

/** The legacy terminal: createTerminal of renderer/terminal.js with paste-safe.js and keys.js, on the same pane. */
export const oldSide = (scene: Scene = {}): Side => {
  const { say, term, pane, window, io, ask, side } = stage(scene);
  const platform = scene.platform ?? 'Win32';
  const none = () => {};
  /** What createTerminal asks of xterm besides: the size, WebGL, the links. None of it is X4–X7. */
  const rest = ['loadAddon', 'onData', 'onResize', 'onRender', 'onScroll', 'open', 'registerLinkProvider', 'refresh'];
  class Terminal {
    constructor(options: object) {
      Object.assign(this, Object.fromEntries(rest.map((name) => [name, none])), term, {
        cols: 80,
        rows: 24,
        options,
        unicode: {},
        _core: {},
        // The empty write keeps the cursor at a resize (X2).
        write: (text: string) => {
          if (text) say(`note ${NOTE.exec(text)?.[1] ?? `?? ${text}`}`);
        },
      });
    }
  }
  const on = { addEventListener: none };
  const context: Record<string, any> = vm.createContext({
    Terminal,
    Unicode11Addon: { Unicode11Addon: class {} },
    // No WebGL: the module does with the DOM renderer.
    WebglAddon: {},
    MutationObserver: class {
      observe() {}
    },
    document: { ...on, visibilityState: 'visible' },
    navigator: { platform },
    performance,
    queueMicrotask,
    setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
    clearTimeout: (id: any) => clearTimeout(id),
    matchMedia: () => on,
    addEventListener: window.addEventListener.bind(window),
    // The question says the number of the lines.
    I18n: { t: (_key: string, _text: string, vars?: { n: number }) => vars?.n },
    Dialogs: { confirm: ({ text }: { text: number }) => ask(text) },
    Keys: legacyPage(platform).Keys,
    kermach: { filePath },
  });
  context.window = context;
  for (const f of ['paste-safe.js', 'terminal.js'])
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', f), 'utf8'), context, { filename: f });
  vm.runInContext('createTerminal', context)(pane, { ...io, log: none, reattach: () => say('redraw') });
  return side;
};

/** The same steps on the legacy terminal and on the new one: what each has done. */
export const both = async (scene: Scene, steps: (side: Side) => unknown) => {
  const run = async (side: Side) => {
    await steps(side);
    return side.told();
  };
  return { old: await run(oldSide(scene)), now: await run(newSide(scene)) };
};
