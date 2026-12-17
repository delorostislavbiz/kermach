// A made-up browser for the tests of X3 and X12 (docs/renderer-inventory.md): xterm and the WebGL addon as far as the pages
// ask them, the contexts, the frames and the events of the window. It imports none of the modules under test, so it can
// stand in for xterm: vi.mock('@xterm/xterm', async () => ({ Terminal: (await import('./terminal-web.mts')).web.Term })),
// and the same for `WebglAddon` with `web.Webgl`. terminal-window.mts opens terminals in it.
import { vi } from 'vite-plus/test';

/** The terminals and the contexts of the made-up browser. */
export const web = (() => {
  const PX = 16;
  const state = {
    /** Every context made, in order; `tab` is the pane it is in. */
    contexts: [] as { tab: string; lost: boolean; lose: () => void }[],
    broken: false,
    most: 0,
    told: [] as string[],
    /** The panes whose texture was reset, in order. */
    cleared: [] as string[],
    frames: [] as (() => void)[],
    dpr: 1,
    hidden: false,
  };
  const alive = () => state.contexts.filter((c) => !c.lost).map((c) => c.tab);
  /** The DOM cell is narrower than the one of WebGL: 786 px are 98 columns by WebGL and 100 by the DOM renderer. */
  const cell = (webgl: boolean, px: number) => ({ width: (px / PX) * (webgl ? 8 : 7.8), height: px });
  class Term {
    cols = 80;
    rows = 24;
    element: any;
    unicode = { activeVersion: '6' };
    modes = { originMode: false };
    buffer = { active: { type: 'alternate' } };
    options: any;
    addons: any[] = [];
    resized: any[] = [];
    rendered: any[] = [];
    pane: any;
    _core: any;
    constructor(options: any) {
      this.options = { ...options };
      this._core = { _renderService: { _renderer: { value: { webgl: false } }, clear: () => {} } };
      const px = () => this.options.fontSize;
      Object.defineProperty(this._core._renderService, 'dimensions', {
        get(this: any) {
          return { css: { cell: cell(this._renderer.value.webgl, px()) } };
        },
      });
    }
    loadAddon(addon: any) {
      this.addons.push(addon);
      addon.activate?.(this);
    }
    open(pane: any) {
      this.pane = pane;
      this.element = { parentElement: pane, style: {}, querySelector: () => null };
    }
    onResize(cb: any) {
      this.resized.push(cb);
    }
    onRender(cb: any) {
      this.rendered.push(cb);
    }
    resize(cols: number, rows: number) {
      Object.assign(this, { cols, rows });
      for (const cb of this.resized) cb({ cols, rows });
    }
    refresh(a: number, b: number) {
      state.told.push(`${this.pane.name} drawn ${a}-${b}`);
    }
    write(_data: string, cb?: () => void) {
      cb?.();
    }
    dispose() {
      for (const a of this.addons) a.dispose?.();
      this.element = undefined;
      this._core._renderService._renderer.value = undefined;
    }
  }
  class Webgl {
    _renderer: any;
    private term: any;
    private lost: (() => void)[] = [];
    activate(term: any) {
      if (state.broken) throw new Error('WebGL2 not supported null');
      const context = { tab: term.pane.name, lost: false, lose: () => {} };
      // The browser takes the context away: the addon tells it when it did not come back.
      context.lose = () => {
        context.lost = true;
        for (const cb of this.lost) cb();
      };
      state.contexts.push(context);
      state.most = Math.max(state.most, alive().length);
      this.term = term;
      this._renderer = {
        _gl: {
          isContextLost: () => context.lost,
          getExtension: (name: string) =>
            name === 'WEBGL_lose_context' ? { loseContext: () => void (context.lost = true) } : null,
        },
      };
      term._core._renderService._renderer.value = { webgl: true };
    }
    onContextLoss(cb: () => void) {
      this.lost.push(cb);
    }
    clearTextureAtlas() {
      if (this.lostNow()) throw new Error('lost');
      state.cleared.push(this.term.pane.name);
    }
    private lostNow() {
      return this._renderer._gl.isContextLost();
    }
    dispose() {
      if (!this._renderer) return;
      this._renderer = undefined;
      this.lost = [];
      this.term._core._renderService._renderer.value = { webgl: false };
    }
  }
  return { state, alive, Term, Webgl };
})();

export const { state, alive } = web;
/** The listeners of the window, the document, the fonts and the DPI: the name of the event -> the listeners. */
const events = new Map<string, Set<() => void>>();
const listen = (name: string, cb: () => void): void => void events.set(name, (events.get(name) ?? new Set()).add(cb));
/** Fires an event of the browser. A listener of the DPI is asked for once, as both pages do. */
export const fire = (name: 'focus' | 'visibilitychange' | 'loadingdone' | 'dpi'): void => {
  const cbs = [...(events.get(name) ?? [])];
  if (name === 'dpi') events.delete(name);
  for (const cb of cbs) cb();
};
/** Draws a frame: every terminal that is asked to has drawn its rows after the callbacks, as xterm does. */
export const frame = (draw?: { readonly term: any }): void => {
  for (const cb of state.frames.splice(0)) cb();
  if (draw) for (const cb of draw.term.rendered) cb();
};
export const on = { addEventListener: (name: string, cb: () => void) => listen(name, cb) };
export const browser = {
  window: {
    ...on,
    get devicePixelRatio() {
      return state.dpr;
    },
    matchMedia: () => ({ addEventListener: (_name: string, cb: () => void) => listen('dpi', cb) }),
    getComputedStyle: (el: any) => getComputedStyle(el),
  },
  document: {
    ...on,
    get visibilityState() {
      return state.hidden ? 'hidden' : 'visible';
    },
    fonts: on,
  },
  frame: (cb: () => void) => state.frames.push(cb),
};
export const getComputedStyle = (el: any) => ({ getPropertyValue: (name: string) => el.style[name] ?? '' });

/** Puts the made-up browser in place; call it before each test, with fake timers on. */
export const startWeb = (): void => {
  Object.assign(state, {
    contexts: [],
    broken: false,
    most: 0,
    told: [],
    cleared: [],
    frames: [],
    dpr: 1,
    hidden: false,
  });
  events.clear();
  vi.stubGlobal('getComputedStyle', getComputedStyle);
  vi.stubGlobal('window', browser.window);
  vi.stubGlobal('document', browser.document);
  vi.stubGlobal('requestAnimationFrame', browser.frame);
};
