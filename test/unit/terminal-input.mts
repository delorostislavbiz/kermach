/* eslint-disable no-control-regex */
// The keys, the mouse, the paste and the drop of a terminal (docs/renderer-inventory.md X4–X7) on a made-up pane and a
// made-up xterm: with the new modules (renderer/next/src/terminal/input.ts) or with the legacy renderer/terminal.js, run
// whole. Both write what they do into one journal, in order, so the same events can be compared word for word. What an
// event would have done further on is in the journal too: whether it was stopped on the pane, and whether the browser's
// own action was cancelled. The clipboard is made up; the real one is never read or written.
// With `screen` in the scene there is a screen of @xterm/headless under the mouse, for the links (X9, X10): a cell is 10 x 20
// px, and in mouse mode a press and a release that reach xterm come back as its reports. The functions of the plugins, the
// answers of main and the choice in a menu are made up too.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { vi } from 'vite-plus/test';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import { openImageCard } from '../../renderer/next/src/terminal/image-card.ts';
import { openInput } from '../../renderer/next/src/terminal/input.ts';
import { linkHint, linkMenu, openLinks } from '../../renderer/next/src/terminal/open-link.ts';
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
  /** The terminal of @xterm/headless whose text is under the mouse. */
  readonly screen?: any;
  /** The plugins that are on; `docsOff`: "Markdown" is off and offers its choice. */
  readonly plugins?: ReadonlyArray<'browser' | 'docs' | 'docsOff'>;
  /** What the browser answers to an address, and the documents to a file. */
  readonly tab?: object;
  readonly doc?: 'ok' | 'refused' | 'failed';
  /** What main says of a path, or the failure of the call. */
  readonly has?: object | Error;
  /** What main answers when it opens something. */
  readonly opened?: object | Error;
  /** The item the person takes in the menu; none is Esc. */
  readonly choice?: string;
  /** The browser is turned off while the menu is open. */
  readonly turnsOff?: boolean;
  /** The answer of main to the picture of a tab (X11); a failure of the call. */
  readonly image?: object | Error;
  /** The picture comes but cannot be shown. */
  readonly broken?: boolean;
  /** The size of the pane in px; the screen is 10 x 20 px a cell. */
  readonly pane?: { readonly w: number; readonly h: number };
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
  /** The pointer comes on a cell (1-based): xterm asks for the links of its row and tells the one under it. */
  readonly hover: (x: number, y: number) => Promise<void>;
  /** The pointer leaves that link. */
  readonly leave: () => void;
  /** xterm's word on an address the program has marked up itself (OSC 8); without an address, its end. */
  readonly osc: (uri?: string) => void;
  /** What the terminal has for the program: a typed letter, a report of the mouse. */
  readonly data: (text: string) => void;
  /** The terminal scrolls, or gets a new size. */
  readonly scroll: () => void;
  readonly resize: () => void;
  /** Time passes: the timer of the hover of a picture is 250 ms. */
  readonly wait: (ms: number) => Promise<void>;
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
/** The texts of the pages in Russian, as the legacy code has them. */
const RU = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', 'ru.json'), 'utf8'));
const { t } = translator({ lang: 'ru', dict: RU });
const answerOf = (given: object | undefined): Promise<any> =>
  given instanceof Error ? Promise.reject(given) : Promise.resolve(given ?? {});
const MODS = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
const eventOf = (type: string, props: object): any => {
  const ev = new Seen(type, { cancelable: true, bubbles: true });
  for (const [k, value] of Object.entries({ ...MODS, ...props })) Object.defineProperty(ev, k, { value });
  return ev;
};

/**
 * The elements the card of a picture makes (X11): a card and a picture, which write into the journal what is done to them. The
 * size of a card is known after its text or its picture is in: a text is 60 px and a letter of 1 px, a picture is 80 x 50.
 */
const fakeDom = (scene: Scene, say: (line: string) => void) => {
  const style = (label: string) =>
    Object.defineProperties(
      {},
      Object.fromEntries(
        ['cssText', 'top', 'left'].map((name) => [name, { set: (v: string) => say(`${label} ${name} ${v}`) }]),
      ),
    );
  const element = () => {
    const el: any = { className: '', text: '', picture: false, style: style('card') };
    Object.defineProperties(el, {
      offsetWidth: { get: () => (el.picture ? 80 : 60 + el.text.length) },
      offsetHeight: { get: () => (el.picture ? 50 : 20) },
      textContent: {
        get: () => el.text,
        set: (v: string) => {
          el.text = v;
          say(`card text ${v}`);
        },
      },
    });
    el.replaceChildren = () => {
      el.picture = true;
      say('card picture');
    };
    el.remove = () => say('card removed');
    return el;
  };
  class Picture {
    style = style('picture');
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(v: string) {
      say(`picture src ${v}`);
      queueMicrotask(() => (scene.broken ? this.onerror?.() : this.onload?.()));
    }
  }
  return { document: { createElement: element }, Image: Picture };
};

/** A scene with its journal: the parts both sides share. */
const stage = (scene: Scene) => {
  const journal: string[] = [];
  const say = (line: string): void => void journal.push(line);
  let onKey: (ev: any) => boolean = () => true;
  let selected = scene.selected ?? '';
  const scrolled: Array<() => void> = [];
  const resized: Array<(size: object) => void> = [];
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
    onScroll: (fn: () => void) => (scrolled.push(fn), { dispose: () => void 0 }),
    onResize: (fn: (size: object) => void) => (resized.push(fn), { dispose: () => void 0 }),
  };
  const { screen, plugins = [] } = scene;
  if (screen) Object.assign(term, { cols: screen.cols, rows: screen.rows, buffer: screen.buffer, _core: screen._core });
  const screenEl = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: screen.cols * 10, height: screen.rows * 20 }),
    set title(text: string) {
      say(`hint ${text}`);
    },
    removeAttribute: () => say('hint off'),
  };
  const { w: paneW, h: paneH } = scene.pane ?? { w: 400, h: 300 };
  const dom = fakeDom(scene, say);
  const pane = Object.assign(new EventTarget(), {
    dataset: { sid: 's1' },
    appendChild: () => say('card shown'),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: paneW, height: paneH }),
    isConnected: true,
    classList: { contains: () => true },
    querySelector: (q: string) => (screen && q === '.xterm-screen' ? screenEl : null),
  });
  const window = new EventTarget();
  const io = {
    write: (data: string) => say(`program ${JSON.stringify(data)}`),
    clipRead: (): Promise<Clip> => Promise.resolve(scene.clip ?? {}),
    clipWrite: (text: string) => say(`clipboard ${JSON.stringify(text)}`),
    copySelect: () => scene.copySelect !== false,
    tabKey: (key: string, shift: boolean) => say(`tab ${key} ${shift}`),
    resize: () => {},
  };
  const ask = (lines: number): Promise<boolean> => {
    say(`ask ${lines}`);
    return Promise.resolve(scene.yes ?? true);
  };
  /** The parts of xterm the links use: the providers, the handler of OSC 8, the data for the program. */
  const links = {
    options: {} as any,
    providers: [] as any[],
    onData: (_data: string): void => {},
  };
  const openers: Record<string, ((what: string) => any) | undefined> = {
    KermachBrowserOpen: plugins.includes('browser')
      ? (url) => {
          say(`browser ${url}`);
          return scene.tab ?? {};
        }
      : undefined,
    KermachMarkdownHas: plugins.includes('docs') ? (name) => Promise.resolve(name === 'REPORT.md') : undefined,
  };
  const docs = (name: string) => (file: string) => {
    say(`${name} ${file}`);
    return scene.doc === 'failed' ? Promise.reject(new Error('no')) : Promise.resolve({ ok: scene.doc !== 'refused' });
  };
  if (plugins.includes('docs')) openers.KermachMarkdownOpen = docs('document');
  if (plugins.includes('docsOff')) openers.KermachMarkdownOff = docs('document choice');
  const call = (name: string, answer: object | undefined) => (target: string) => {
    say(`${name} ${target}`);
    return answerOf(answer);
  };
  const main = {
    openLink: call('open', scene.opened),
    linkHas: call('has', scene.has),
    linkProject: call('project', scene.opened),
    linkTerminal: call('terminal', scene.opened),
    image: (sid: string, n: number) => {
      say(`image ${sid} ${n}`);
      return answerOf(scene.image ?? { url: 'data:image/png;base64,AAAA' });
    },
  };
  const menu = (x: number, y: number, items: any): Promise<string | null> => {
    say(`menu ${x},${y} ${items.map((i: any) => `${i.id}/${i.icon}/${i.label}`).join('; ')}`);
    if (scene.turnsOff) openers.KermachBrowserOpen = undefined;
    return Promise.resolve(scene.choice ?? null);
  };
  let under: any = null;
  const side: Side = {
    hover: async (x, y) => {
      for (const provider of links.providers) {
        const found = await new Promise<any[] | undefined>((done) => provider.provideLinks(y, done));
        under ??= found?.find(
          ({ range: { start, end } }) => y === start.y && y === end.y && x >= start.x && x <= end.x,
        );
      }
      under?.hover();
    },
    leave: () => {
      under?.leave();
      under = null;
    },
    osc: (uri) => {
      const { hover, leave } = links.options.linkHandler;
      if (uri) hover(null, uri);
      else leave();
    },
    data: (text) => links.onData(text),
    scroll: () => scrolled.forEach((fn) => fn()),
    resize: () => resized.forEach((fn) => fn({ cols: 40, rows: 12 })),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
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
      const report = { mousedown: 'M', mouseup: 'm' }[type];
      if (screen && report && term.modes.mouseTrackingMode !== 'none' && !ev.calls.includes('stopped'))
        links.onData(`\x1b[<${ev.button};1;1${report}`);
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
  return { say, term, pane, window, io, ask, side, links, openers, main, menu, dom };
};

/** What the bridge says of a file: its path. */
const filePath = (file: any): string => file.name;

/** The terminal of the new page, as the island sets it up. `close` is its end. */
export const newSide = (scene: Scene = {}): Side & { readonly close: () => void } => {
  const { say, term, pane, window, io, ask, side, links, openers, main, menu, dom } = stage(scene);
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', dom.document);
  vi.stubGlobal('Image', dom.Image);
  const mac = scene.platform === 'MacIntel';
  const note = (text: string) => say(`note ${text}`);
  const close = openInput(pane as any, term as any, {
    ...io,
    mac,
    filePath,
    ask,
    say: note,
    redraw: () => say('redraw'),
  });
  if (!scene.screen) return { ...side, close };
  Object.assign(term, {
    options: links.options,
    registerLinkProvider: (provider: any) => {
      links.providers.push(provider);
      return { dispose: () => void links.providers.splice(links.providers.indexOf(provider), 1) };
    },
  });
  const card = openImageCard(pane as any, term as any, { t, image: main.image, sid: () => 's1' });
  const opened = openLinks(
    pane as any,
    term as any,
    {
      ...io,
      ...main,
      mac,
      say: note,
      openers: () => ({
        tab: openers.KermachBrowserOpen,
        doc: openers.KermachMarkdownOpen ?? openers.KermachMarkdownOff,
        hasDoc: openers.KermachMarkdownHas,
      }),
      menu: (what, x, y) => menu(x, y, linkMenu(t)[what]),
      hint: (what) => linkHint(t, mac)[what],
    },
  );
  links.onData = opened.data;
  // The click on a number is the island's work (part 2 of X11, with the presses of open-link.ts): a press on it and a release in
  // place, with nothing selected, show its card.
  let pressed: ReturnType<typeof card.at> = null;
  pane.addEventListener('mousedown', (ev: any) => void (pressed = ev.button === 0 ? card.at(ev) : null));
  pane.addEventListener('mouseup', (ev: any) => {
    const img = pressed;
    pressed = null;
    if (img && ev.button === 0) card.show(img, 'click');
  });
  return {
    ...side,
    close: () => {
      opened.close();
      card.close();
      close();
    },
  };
};

/** A note in the terminal, as both pages write it on the screen. */
const NOTE = /^\r\n\x1b\[38;2;141;145;165m\[([^]*)\]\x1b\[0m\r\n$/;

/** The legacy terminal: createTerminal of renderer/terminal.js with paste-safe.js and keys.js, on the same pane. */
export const oldSide = (scene: Scene = {}): Side => {
  const { say, term, pane, window, io, ask, side, links, openers, main, menu, dom } = stage(scene);
  const { platform = 'Win32', screen } = scene;
  const none = () => {};
  /** What createTerminal asks of xterm besides: the size, WebGL, the links. None of it is X4–X7, X9 or X10. */
  const rest = ['loadAddon', 'onResize', 'onRender', 'onScroll', 'open', 'refresh'];
  class Terminal {
    constructor(options: object) {
      Object.assign(this, Object.fromEntries(rest.map((name) => [name, none])), term, {
        cols: screen?.cols ?? 80,
        rows: screen?.rows ?? 24,
        options: Object.assign(links.options, options),
        unicode: {},
        onData: (heard: (data: string) => void) => void (links.onData = heard),
        registerLinkProvider: (provider: any) => void links.providers.push(provider),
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
    document: { ...on, ...dom.document, visibilityState: 'visible' },
    Image: dom.Image,
    navigator: { platform },
    performance,
    queueMicrotask,
    setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
    clearTimeout: (id: any) => clearTimeout(id),
    matchMedia: () => on,
    addEventListener: window.addEventListener.bind(window),
    // The question says the number of the lines.
    I18n: { t: (key: string, text: string, vars?: any) => (vars?.n === undefined ? t(key, text, vars) : vars.n) },
    Dialogs: { confirm: ({ text }: { text: number }) => ask(text), menu },
    Keys: legacyPage(platform).Keys,
    kermach: { filePath, ...main, term: { image: main.image } },
  });
  context.window = context;
  for (const name of ['BrowserOpen', 'MarkdownOpen', 'MarkdownOff', 'MarkdownHas'])
    Object.defineProperty(context, `Kermach${name}`, { get: () => openers[`Kermach${name}`] });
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
