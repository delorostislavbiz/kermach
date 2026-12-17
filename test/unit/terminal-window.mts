// Terminals in the made-up browser of terminal-web.mts, with the new modules (renderer/next/src/terminal/) or with the
// legacy renderer/terminal.js, whole, so the same steps can be compared (docs/renderer-inventory.md X3, X12).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { vi } from 'vite-plus/test';
import { fit } from '../../renderer/next/src/terminal/fit.ts';
import { redraw } from '../../renderer/next/src/terminal/redraw.ts';
import { makeSwitchTime } from '../../renderer/next/src/terminal/switch-time.ts';
import { makeTexture } from '../../renderer/next/src/terminal/texture.ts';
import { makeGl, type GlOfTab } from '../../renderer/next/src/terminal/webgl.ts';
import { ROOT } from './legacy-page.mts';
import { browser, getComputedStyle, on, state, web } from './terminal-web.mts';

export const paneOf = (name: string): any => ({
  name,
  style: { width: '800px', height: '400px' },
  clientWidth: 800,
  clientHeight: 400,
  isConnected: true,
  addEventListener: () => {},
  remove() {
    this.isConnected = false;
  },
});
type TabOfWindow = {
  readonly term: any;
  readonly pane: any;
  readonly show: (on: boolean) => void;
  readonly renderer: () => string;
  readonly close: () => void;
  /** Ctrl+Shift+R, as far as the window goes: the page is told to attach («<name> attach»). */
  readonly redraw: () => void;
  readonly setFont: (px: number) => void;
};
export type Tab = TabOfWindow;
export type Window = { readonly open: (name: string, on: boolean, font?: number) => Tab; readonly time: () => any };

/** The window of the new page: what the island does with the modules. */
export const newWindow = (): Window => {
  const time = makeSwitchTime();
  const texture = makeTexture(time.step);
  const gl = makeGl({ texture, step: time.step });
  texture.watch();
  return {
    time: time.last,
    open: (name, on, font = 16) => {
      const pane = paneOf(name);
      const term: any = new web.Term({ fontSize: font });
      term.onResize(({ cols, rows }: any) => state.told.push(`${name} ${cols}x${rows}`));
      term.open(pane);
      let own: GlOfTab | null = null;
      const refit = () => fit(term, own?.cell);
      own = gl.of(term, { on, log: (line) => state.told.push(line), refit });
      refit();
      const tab = own;
      const { renderer, show, closed } = tab;
      term.onRender(time.drawn);
      return {
        term,
        pane,
        renderer,
        show: (next) => {
          if (next && !pane.on) time.begin((line) => state.told.push(line));
          pane.on = next;
          show(next);
        },
        redraw: () => redraw(tab, texture, () => state.told.push(`${name} attach`)),
        setFont: (px) => {
          term.options.fontSize = px;
          refit();
          texture.clearAll();
        },
        close: () => {
          term.dispose();
          closed();
          pane.remove();
        },
      };
    },
  };
};

/** The legacy window: createTerminal of renderer/terminal.js. The class `on` of a pane is watched as the browser does. */
export const oldWindow = (): Window => {
  const watched = new Map<any, () => void>();
  /** What createTerminal asks of xterm besides the above: keys, links, the mouse. None of it is X3. */
  const rest = () => ({ dispose: () => {} });
  class Terminal extends web.Term {
    constructor(options: any) {
      super(options);
      for (const name of ['onData', 'onScroll', 'onSelectionChange', 'registerLinkProvider'])
        (this as any)[name] = rest;
      (this as any).attachCustomKeyEventHandler = rest;
    }
  }
  const context: Record<string, any> = vm.createContext({
    ...on,
    Terminal,
    WebglAddon: { WebglAddon: web.Webgl },
    Unicode11Addon: { Unicode11Addon: class {} },
    MutationObserver: class {
      private readonly cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
      }
      observe(pane: any) {
        watched.set(pane, this.cb);
      }
    },
    document: browser.document,
    navigator: { platform: 'Win32' },
    matchMedia: browser.window.matchMedia,
    performance: { now: () => performance.now() },
    getComputedStyle,
    queueMicrotask,
    setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
    clearTimeout: (id: any) => clearTimeout(id),
    requestAnimationFrame: browser.frame,
  });
  context.window = context;
  Object.defineProperty(context, 'devicePixelRatio', { get: () => state.dpr });
  context.KermachKeys = {};
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', 'terminal.js'), 'utf8'), context);
  const create = vm.runInContext('createTerminal', context);
  return {
    time: () => context.KermachSwitch.last,
    open: (name, on, font = 16) => {
      const pane = paneOf(name);
      pane.on = on;
      pane.classList = { contains: (c: string) => c === 'on' && pane.on };
      const io = {
        resize: (cols: number, rows: number) => state.told.push(`${name} ${cols}x${rows}`),
        log: (line: string) => state.told.push(line),
        reattach: () => state.told.push(`${name} attach`),
      };
      const x = create(pane, io, font);
      return {
        term: x.term,
        pane,
        renderer: () => x.renderer,
        show: (next) => {
          if (pane.on === next) return;
          if (next) {
            context.KermachSwitch.setLog((line: string) => state.told.push(line));
            context.KermachSwitch.begin();
          }
          pane.on = next;
          // The browser tells an observer of the class in a microtask.
          queueMicrotask(() => watched.get(pane)?.());
        },
        close: () => {
          x.term.dispose();
          pane.remove();
        },
        redraw: () => x.redraw(),
        setFont: (px) => x.setFont(px),
      };
    },
  };
};

/** Lets the microtasks and the timers of `ms` run. */
export const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** Only `at` is on the screen. */
export const showOnly = (tabs: readonly Tab[], at: number) => tabs.forEach((t, i) => t.show(i === at));
