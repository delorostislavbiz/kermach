// The options, the size and the life of a terminal of the new project page (docs/renderer-inventory.md X1 and the terminal's
// part of S14). The options of renderer/next/src/terminal/options.ts are compared with those of the legacy page
// (renderer/terminal.js, run whole) on every look main can answer. The island (terminal/island.ts) runs on a made-up
// terminal; the real one, with the private fields the sums read, needs a window.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FitAddon } from '@xterm/addon-fit';
import { sizeOf, fit, measureTerminal } from '../../renderer/next/src/terminal/fit.ts';
import { Effect, Exit, Scope } from 'effect';
import { Mount } from 'effect/ui';
import { Surface } from '../../renderer/next/src/shared/surface.ts';
import { openIsland } from '../../renderer/next/src/terminal/island.ts';
import type { Gl } from '../../renderer/next/src/terminal/webgl.ts';
import { contrastOf, fontPx, termOptions, THEME, themeOf } from '../../renderer/next/src/terminal/options.ts';
import { legacyPage, LOOKS, plain, ROOT } from './legacy-page.mts';
import { recordedCases } from './legacy-record.mts';

/** renderer/terminal.js on a page of nothing, with the look of `page`. */
const legacyTerminal = (page: ReturnType<typeof legacyPage>) => {
  const none = { addEventListener: () => {} };
  const context: Record<string, any> = vm.createContext({
    ...none,
    Theme: page.Theme,
    document: { ...none, fonts: { ...none } },
    navigator: { platform: 'Win32' },
    matchMedia: () => none,
    performance,
  });
  context.window = context;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', 'terminal.js'), 'utf8'), context);
  return vm.runInContext('({ termOptions, contrastOf, THEME })', context);
};

// The options of the legacy page. The lines with `legacy` go with the legacy pages (S10), and the comparisons with `old` too.
const record = recordedCases('terminal-options');
/** The theme of the look itself is not kept, so a change of a colour in a theme does not move the record. */
const told = (options: any, look: any) => {
  const { theme, ...rest } = plain(options) as any;
  const own = look?.terminal && JSON.stringify(theme) === JSON.stringify(plain(look.terminal));
  return { ...rest, theme: own ? 'the one of the look' : theme };
};

describe('the xterm options (X1)', () => {
  it('X1: are those of the legacy page in every look', () => {
    const page = legacyPage();
    const old = legacyTerminal(page);
    const light: string[] = [];
    for (const [name, look] of LOOKS) {
      page.set({ look });
      const now = termOptions(themeOf(look), 17);
      record.legacy(name, told(old.termOptions(17), look));
      record.now(name, told(now, look));
      expect(plain(now), name).toEqual(plain(old.termOptions(17)));
      if (now.minimumContrastRatio !== 1) light.push(name);
    }
    // Both kinds are among the looks, so the comparison above says something of each.
    expect(light).toContain('kermach light');
    expect(light).not.toContain('kermach dark');
  });

  it('X1: without a theme the terminal is Termius Dark, on its own background', () => {
    const old = legacyTerminal(legacyPage());
    expect(themeOf(null)).toEqual(plain(old.THEME));
    expect(THEME['background']).toBe('#11142A');
  });

  it('X1: a light background asks for the contrast 4.5, a dark one for 1; no colour is dark', () => {
    const old = legacyTerminal(legacyPage());
    for (const [background, ratio] of [
      ['#ffffff', 4.5],
      ['#FAFAFA', 4.5],
      ['#767676', 4.5],
      ['#757575', 1],
      ['#11142A', 1],
      ['white', 1],
      ['', 1],
    ] as const) {
      expect(contrastOf({ background }), background).toBe(ratio);
      expect(old.contrastOf({ background }), background).toBe(ratio);
    }
    expect(contrastOf({})).toBe(1);
  });

  it('S14: the font of the terminal is divided by the zoom of the window (t181)', () => {
    expect(fontPx(null)).toBe(17);
    expect(fontPx({ termFont: 17, uiZoom: 100 })).toBe(17);
    expect(fontPx({ termFont: 20, uiZoom: 125 })).toBe(16);
    expect(fontPx({ termFont: 18, uiZoom: 90 })).toBe(20);
  });
});

/** The padding of a terminal in its pane. */
const PADDING = vi.hoisted(() => ({
  'padding-left': '4px',
  'padding-right': '0px',
  'padding-top': '2px',
  'padding-bottom': '0px',
}));
/** The terminals the code under test made, in order, and what happened, in order. */
const made = vi.hoisted(() => ({
  terms: [] as any[],
  told: [] as string[],
  /** The steps of a switch, by their names in the journal. */
  steps: [] as string[],
  /** The number of the last question about a paste. */
  asked: 0,
  breakOpen: false,
  wide: false,
  /** xterm's table of the widths of letters. */
  Widths: class {
    _measure() {
      return 8;
    }
  },
}));
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    options: any;
    element: any;
    unicode = { activeVersion: '6' };
    modes = { originMode: false, bracketedPasteMode: false, mouseTrackingMode: 'none' };
    selected = '';
    addons: any[] = [];
    resized: any[] = [];
    buffer = { active: { type: 'alternate' } };
    _core: any = {
      _renderService: {
        _renderer: { value: { _widthCache: new made.Widths() } },
        // A letter is as wide as half of its font here, a row is as high as the font.
        dimensions: { css: { cell: {} } },
        clear: () => made.told.push('clear'),
      },
    };
    constructor(options: any) {
      this.options = { ...options };
      const cell = this._core._renderService.dimensions.css.cell;
      Object.defineProperty(cell, 'width', { get: () => this.options.fontSize / 2 });
      Object.defineProperty(cell, 'height', { get: () => this.options.fontSize });
      made.terms.push(this);
    }
    loadAddon(addon: any) {
      this.addons.push(addon);
    }
    onData(cb: any) {
      (this as any).type = cb;
    }
    onRender() {}
    registerLinkProvider() {
      made.told.push('links');
      return { dispose: () => void made.told.push('links off') };
    }
    attachCustomKeyEventHandler(cb: any) {
      (this as any).key = cb;
    }
    onResize(cb: any) {
      this.resized.push(cb);
      return { dispose: () => {} };
    }
    onScroll() {
      return { dispose: () => {} };
    }
    open(pane: any) {
      if (made.breakOpen) throw new Error('no canvas');
      this.element = { parentElement: pane, style: { ...PADDING } };
      made.told.push('open');
    }
    resize(cols: number, rows: number) {
      Object.assign(this, { cols, rows });
      for (const cb of this.resized) cb({ cols, rows });
    }
    write(data: string, cb?: () => void) {
      if (data) made.told.push(`write ${data}`);
      cb?.();
    }
    focus() {
      made.told.push('focus');
    }
    hasSelection() {
      return this.selected !== '';
    }
    getSelection() {
      return this.selected;
    }
    clearSelection() {
      this.selected = '';
    }
    paste(text: string) {
      made.told.push(`paste ${JSON.stringify(text)}`);
    }
    dispose() {
      this.element = undefined;
      this._core._renderService._renderer.value = undefined;
      made.told.push('dispose');
    }
  },
}));
vi.mock('@xterm/addon-unicode11', () => ({ Unicode11Addon: class {} }));

/** A pane of a size: what the sums and the measuring read of an element. */
const paneOf = (width: string, height: string): any =>
  Object.assign(new EventTarget(), {
    style: { width, height },
    clientWidth: parseInt(width, 10) || 0,
    clientHeight: parseInt(height, 10) || 0,
    remove: () => made.told.push('pane removed'),
  });
/** The observers of sizes, as the browser would fire them. */
let observers: { seen: any; cb: () => void }[] = [];

beforeEach(() => {
  made.terms.length = 0;
  made.steps.length = 0;
  made.told.length = 0;
  made.breakOpen = false;
  made.wide = false;
  observers = [];
  const getComputedStyle = (el: any) => ({ getPropertyValue: (name: string) => el.style[name] ?? '' });
  vi.stubGlobal('getComputedStyle', getComputedStyle);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { getComputedStyle }));
  vi.stubGlobal('navigator', { platform: 'Win32' });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      own: any;
      constructor(cb: () => void) {
        this.own = { seen: null, cb };
      }
      observe(el: any) {
        this.own.seen = el;
        observers.push(this.own);
      }
      disconnect() {
        observers = observers.filter((o) => o !== this.own);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

/** A dialog over the page (shared/surface.ts); returns its end. */
const dialog = async (doc: EventTarget) => {
  const scope = Effect.runSync(Scope.make());
  const node: any = { ownerDocument: doc, isConnected: true, contains: () => false, querySelector: () => null };
  await Effect.runPromise(
    Mount.run(Surface, { node, args: { enter: false }, send: () => Effect.void }).pipe(
      Scope.provide(scope),
      Effect.forkIn(scope),
      Effect.andThen(Effect.sleep(5)),
    ),
  );
  return () => Effect.runPromise(Scope.close(scope, Exit.void));
};

/** An island in a pane of 800x400, and what it sent to main. */
const open = (
  given: Parameters<typeof openIsland>[2] = { font: 16, theme: THEME },
  clip: object = {},
  doc: EventTarget = new EventTarget(),
  openers: object = {},
) => {
  /** The element of xterm that has the hint of a link. */
  const screen = { title: '', removeAttribute: () => void (screen.title = ''), getBoundingClientRect: () => null };
  const pane = Object.assign(paneOf('800px', '400px'), { ownerDocument: doc, querySelector: () => screen });
  const stream = {
    claim: (sid: string, writer: { write: (data: string) => void }) => {
      made.told.push(`claim ${sid}`);
      writer.write('waited');
      return () => void made.told.push('release');
    },
    input: (sid: string) => ({
      write: (data: string) => void made.told.push(`key ${sid} ${data}`),
      resize: (cols: number, rows: number) => void made.told.push(`size ${sid} ${cols}x${rows}`),
    }),
  };
  // WebGL has its own test (renderer-terminal-webgl.test.mts); here is only what the island asks of it, and when.
  const webgl: Gl = {
    of: (_term, tab) => {
      made.told.push(`webgl ${tab.on}`);
      return {
        renderer: () => 'webgl',
        // A cell of WebGL is twice as wide as the one of the DOM renderer here.
        cell: (own) => (made.wide ? { width: own.width * 2, height: own.height } : own),
        show: (on) => {
          if (on !== tab.on) made.told.push(`webgl shown ${on}`);
        },
        again: () => void made.told.push('webgl again'),
        closed: () => void made.told.push('webgl closed'),
      };
    },
  };
  const island = openIsland(pane, 's1', given, {
    stream,
    webgl,
    texture: { clearAll: () => void made.told.push('texture') },
    time: {
      begin: (_log, asked) => void made.told.push(`count ${asked}`),
      step: (name, run) => {
        made.steps.push(name);
        return run();
      },
      drawn: () => {},
    },
    onRedraw: () => void made.told.push('redraw'),
    onTabKey: (key, shift) => void made.told.push(`tab ${key} ${shift}`),
    onAsk: ({ id, lines }) => {
      made.asked = id;
      made.told.push(`ask ${lines}`);
    },
    onMenu: ({ id, menu, x, y }) => {
      made.asked = id;
      made.told.push(`menu ${menu} ${x},${y}`);
    },
    openers: () => openers,
    system: {
      openLink: (target) => {
        made.told.push(`open ${target}`);
        return Promise.resolve({});
      },
      linkHas: () => Promise.resolve({ has: true, dir: true }),
      linkProject: () => Promise.resolve({}),
      linkTerminal: () => Promise.resolve({}),
      image: () => Promise.resolve({ missing: true }),
      clipRead: () => Promise.resolve(clip),
      clipWrite: (text) => void made.told.push(`clipboard ${text}`),
      filePath: (file) => `/d/${file.name}`,
    },
    log: (line) => void made.told.push(`log ${line}`),
  });
  return { pane, island, term: made.terms.at(-1), screen };
};

describe('the size of a terminal (X1)', () => {
  it('X1: is the one of addon-fit, with any padding, scroll bar and place', () => {
    const { term, pane } = open();
    const addon = new FitAddon();
    addon.activate(term);
    for (const [width, height] of [
      ['800px', '400px'],
      ['801.7px', '399.9px'],
      ['10px', '5px'],
      ['0px', '0px'],
    ])
      for (const more of [{}, { scrollback: 0 }, { scrollback: 1, overviewRuler: { width: 20 } }]) {
        Object.assign(pane.style, { width, height });
        Object.assign(term.options, { scrollback: 5000, overviewRuler: undefined }, more);
        expect(sizeOf(term), `${width} ${JSON.stringify(more)}`).toEqual(addon.proposeDimensions());
      }
  });

  it('X1: there is none in a place that has no size (display: none), nor for a closed terminal', () => {
    const { term, pane } = open();
    pane.style.width = 'auto';
    expect(sizeOf(term)).toBeNull();
    fit(term);
    expect(term.cols).toBe(97);
    pane.style.width = '800px';
    term.dispose();
    expect(sizeOf(term)).toBeNull();
  });

  it('X1: the measuring gives the size an island takes there, and leaves nothing (t277)', () => {
    const { term } = open();
    const pane = paneOf('800px', '400px');
    const host: any = { append: () => {}, ownerDocument: { createElement: () => pane } };
    made.told.length = 0;
    expect(measureTerminal(host, termOptions(THEME, 16))).toEqual({ cols: term.cols, rows: term.rows });
    expect(pane.className).toBe('pane');
    expect(made.told).toEqual(['open', 'dispose', 'pane removed']);
    made.told.length = 0;
    made.breakOpen = true;
    expect(measureTerminal(host, termOptions(THEME, 16))).toBeNull();
    expect(made.told).toEqual(['dispose', 'pane removed']);
    made.told.length = 0;
    pane.clientWidth = 0;
    expect(measureTerminal(host, termOptions(THEME, 16))).toBeNull();
    expect(made.told).toEqual(['pane removed']);
  });
});

describe('the island (X1)', () => {
  it('X1: main hears the size before the tab is claimed; keys go to main; widths are by Unicode 11', () => {
    const { term } = open();
    expect(made.told).toEqual([
      'open',
      'webgl false',
      'clear',
      'size s1 97x24',
      'links',
      'links',
      'claim s1',
      'write waited',
    ]);
    expect(term.unicode.activeVersion).toBe('11');
    term.type('a');
    expect(made.told.at(-1)).toBe('key s1 a');
  });

  it('X1: a new font and theme change the open terminal, no other is made (t181, t257)', () => {
    const { island, term } = open();
    const light = { ...THEME, background: '#ffffff' };
    const dark = term.options.theme;
    made.told.length = 0;
    island.change({ font: 16, theme: { ...THEME } });
    expect(made.told).toEqual([]);
    expect(term.options.theme).toBe(dark);
    island.change({ font: 20, theme: light });
    expect(term.options).toMatchObject({ fontSize: 20, theme: light, minimumContrastRatio: 4.5 });
    expect(island.size()).toEqual({ cols: 78, rows: 19 });
    // The letters of the old theme and font are thrown away (X3).
    expect(made.told).toEqual(['texture', 'clear', 'size s1 78x19', 'texture']);
    island.change({ font: 20, theme: THEME });
    expect(term.options.minimumContrastRatio).toBe(1);
    expect(made.terms).toHaveLength(1);
  });

  it('X1: follows the size of its pane, and tells main only a new one', () => {
    const { pane } = open();
    made.told.length = 0;
    expect(observers.map((o) => o.seen)).toEqual([pane]);
    observers[0]?.cb();
    expect(made.told).toEqual([]);
    pane.style.width = '400px';
    observers[0]?.cb();
    expect(made.told).toEqual(['clear', 'size s1 47x24']);
  });

  it('P38: a tab that is shown takes its size and the focus, once; nothing is claimed again', () => {
    const { island, pane } = open();
    const given = { font: 16, theme: THEME };
    made.told.length = 0;
    pane.style.width = '400px';
    island.change({ ...given, on: true });
    const told = () => made.told.filter((l) => !/^(webgl|count)/.test(l));
    expect(told()).toEqual(['clear', 'size s1 47x24', 'focus']);
    island.change({ ...given, on: true });
    island.change({ ...given, on: false });
    expect(told()).toHaveLength(3);
    made.told.length = 0;
    open({ ...given, on: true });
    expect(made.told.at(-1)).toBe('focus');
  });

  it('P34: in a layout a terminal in view that is not the tab on the screen (`focus` 0) takes no focus, at its opening, when it comes and later', () => {
    const given = { font: 16, theme: THEME };
    const focused = () => made.told.filter((l) => l === 'focus').length;
    const { island } = open({ ...given, on: true, focus: 0 });
    const other = open({ ...given, on: false, focus: 0 }).island;
    other.change({ ...given, on: true, focus: 0 });
    expect(focused()).toBe(0);
    // Chosen while it was in view already: the focus comes with it (project-page.js:596), and the one left does not take it.
    other.change({ ...given, on: true, focus: 3 });
    expect(focused()).toBe(1);
    island.change({ ...given, on: true, focus: 4 });
    other.change({ ...given, on: true, focus: 0 });
    expect(focused()).toBe(2);
  });

  it('P34: a terminal in view that is chosen in the strip is a switch with its fit and its focus; one chosen by a press takes neither, the press gave the focus (project-page.js:584, :702)', () => {
    const given = { font: 16, theme: THEME };
    const beside = { ...given, on: true, focus: 0 };
    const { island, pane } = open(beside);
    const since = () => {
      const got = [made.told.filter((l) => /^(count|focus)/.test(l)), [...made.steps]];
      made.told.length = 0;
      made.steps.length = 0;
      return got;
    };
    // Beside the tab on the screen: no switch is counted for it.
    expect(since()).toEqual([[], []]);
    island.change({ ...given, on: true, focus: 1, asked: 7 });
    expect(since()).toEqual([
      ['count 7', 'focus'],
      ['подгонка', 'фокус'],
    ]);
    for (const type of ['mousedown', 'focusin']) {
      island.change(beside);
      pane.dispatchEvent(Object.assign(new Event(type), { button: 0 }));
      island.change({ ...given, on: true, focus: 1 });
      expect(since(), type).toEqual([[], []]);
      // The press is spent: the next choice in the strip is a switch again, and a later "give it back" works.
      island.change({ ...given, on: true, focus: 2 });
      expect(since(), type).toEqual([['focus'], []]);
      island.change(beside);
      island.change({ ...given, on: true, focus: 2, asked: 8 });
      expect(since(), type).toEqual([
        ['count 8', 'focus'],
        ['подгонка', 'фокус'],
      ]);
      // A press in the terminal that has the focus already is no choice of a part.
      pane.dispatchEvent(Object.assign(new Event(type), { button: 0 }));
      island.change(beside);
      island.change({ ...given, on: true, focus: 2, asked: 9 });
      expect(since(), type).toEqual([
        ['count 9', 'focus'],
        ['подгонка', 'фокус'],
      ]);
    }
  });

  // divergence: D-053
  describe('while a question or a menu is open', () => {
    const given = { font: 16, theme: THEME };
    const focused = () => made.told.filter((l) => l === 'focus').length;

    it('P38: a tab that main shows does not take the focus; it gets it once when the question has gone', async () => {
      const doc = new EventTarget();
      const { island } = open(given, {}, doc);
      const end = await dialog(doc);
      island.change({ ...given, on: true });
      expect(focused()).toBe(0);
      await end();
      expect(focused()).toBe(1);
      const again = await dialog(doc);
      await again();
      expect(focused()).toBe(1);
    });

    it('P38: the same for a terminal that opens on the screen: the first one, or one back from the background', async () => {
      const doc = new EventTarget();
      const end = await dialog(doc);
      open({ ...given, on: true }, {}, doc);
      expect(focused()).toBe(0);
      await end();
      expect(focused()).toBe(1);
    });

    it('P38: a tab that has left the screen meanwhile, or is closed, does not get it', async () => {
      const doc = new EventTarget();
      const end = await dialog(doc);
      const left = open({ ...given, on: true }, {}, doc);
      const closed = open({ ...given, on: true }, {}, doc);
      const shown = open(given, {}, doc);
      left.island.change({ ...given, on: false });
      closed.island.close();
      shown.island.change({ ...given, on: true });
      await end();
      expect(focused()).toBe(1);
    });
  });

  it('P25: the notice of main is written once, and again when it is another one', () => {
    const given = { font: 16, theme: THEME };
    const { island } = open({ ...given, notice: 'waits' });
    const said = () => made.told.filter((l) => l.includes('141;145;165')).map((l) => /m\[(.*)\]/.exec(l)?.[1]);
    expect(said()).toEqual(['waits']);
    island.change({ ...given, notice: 'waits' });
    island.change({ ...given, notice: 'did not start' });
    island.change({ ...given, notice: '' });
    expect(said()).toEqual(['waits', 'did not start']);
  });

  it('X3: the size is by the cell of WebGL from the first one on; WebGL hears of the show before the focus', () => {
    made.wide = true;
    const { island, pane } = open();
    expect(island.renderer).toBe('webgl');
    expect(island.size()).toEqual({ cols: 48, rows: 24 });
    pane.style.width = '400px';
    observers[0]?.cb();
    expect(island.size()).toEqual({ cols: 23, rows: 24 });
    made.told.length = 0;
    island.change({ font: 16, theme: THEME, on: true, asked: 5 });
    expect(made.told).toEqual(['count 5', 'webgl shown true', 'focus']);
  });

  it('X3: the widths of letters are shared from the first terminal on', () => {
    const { Widths } = made;
    made.Widths = class {
      _measure() {
        return 8;
      }
    };
    const own = made.Widths.prototype._measure;
    open();
    expect(made.Widths.prototype._measure).not.toBe(own);
    made.Widths = Widths;
  });

  // divergence: D-047
  it('X12: Ctrl+Shift+R is not for the program: WebGL again, the texture, the page asks for the attach; nothing is cleared', () => {
    const { term } = open();
    made.told.length = 0;
    let stopped = 0;
    const press = (more = {}) =>
      term.key({
        type: 'keydown',
        code: 'KeyR',
        ctrlKey: true,
        shiftKey: true,
        altKey: false,
        metaKey: false,
        repeat: false,
        preventDefault: () => void stopped++,
        ...more,
      });
    expect(press()).toBe(false);
    expect(made.told).toEqual(['webgl again', 'texture', 'redraw']);
    // Held down, it is not repeated, and the program does not get it either.
    expect([press({ repeat: true }), made.told.length, stopped]).toEqual([false, 3, 2]);
    expect([press({ code: 'KeyT' }), stopped]).toEqual([true, 2]);
  });

  const press = (term: any, code: string, more: object = {}) =>
    term.key({ type: 'keydown', code, key: code, shiftKey: false, preventDefault: () => {}, ...more });
  const turn = () => new Promise((r) => setTimeout(r, 0));
  const event = (type: string, props: object): any => {
    const ev = new Event(type, { cancelable: true });
    for (const [k, value] of Object.entries(props)) Object.defineProperty(ev, k, { value });
    return ev;
  };
  const given = { font: 16, theme: THEME };

  it('X4: the keys of the tabs go to the page, not to the program; F2 and Ctrl+W go to the program', () => {
    const { term } = open();
    made.told.length = 0;
    const ctrlKey = true;
    const shiftKey = true;
    const kept = [
      press(term, 'Tab', { ctrlKey }),
      press(term, 'Tab', { ctrlKey, shiftKey }),
      press(term, 'PageUp', { ctrlKey }),
      press(term, 'PageDown', { ctrlKey }),
      press(term, 'KeyW', { ctrlKey, shiftKey }),
    ];
    expect(kept).toEqual([false, false, false, false, false]);
    expect(made.told).toEqual([
      'tab recent false',
      'tab recent true',
      'tab prev false',
      'tab next false',
      'tab close false',
    ]);
    expect([press(term, 'F2'), press(term, 'KeyW', { ctrlKey })]).toEqual([true, true]);
    press(term, 'Enter', { shiftKey });
    expect(made.told.slice(5)).toEqual(['key s1 \x1b\r']);
  });

  it('X5: several lines are asked of the page; the answer comes back with what the island is given', async () => {
    for (const yes of [true, false]) {
      made.terms.length = 0;
      const { term, island } = open({ ...given, on: true }, { text: 'a\nb' });
      made.told.length = 0;
      expect(press(term, 'KeyV', { ctrlKey: true })).toBe(false);
      await turn();
      expect(made.told).toEqual(['ask 2']);
      const answer = { id: made.asked, yes };
      island.change({ ...given, on: true, answer: { ...answer, id: answer.id - 1 } });
      await turn();
      expect(made.told).toEqual(['ask 2']);
      island.change({ ...given, on: true, answer });
      await turn();
      const after = ['ask 2', 'focus', ...(yes ? ['paste "a\\nb"'] : [])];
      expect(made.told).toEqual(after);
      // Given again with something else, it is not a second answer.
      island.change({ ...given, on: true, answer, copySelect: false });
      await turn();
      expect(made.told).toEqual(after);
    }
  });

  it('X5: a clipboard that was not read says why in the terminal', async () => {
    const { term } = open(given, { error: 'not read' });
    made.told.length = 0;
    press(term, 'KeyV', { ctrlKey: true });
    await turn();
    expect(made.told).toHaveLength(1);
    expect(made.told[0]).toContain('[not read]');
  });

  it('X6: a selection by the mouse goes to the clipboard while the setting is on', async () => {
    const { term, pane, island } = open();
    term.selected = 'ab';
    const drag = async () => {
      made.told.length = 0;
      pane.dispatchEvent(event('mousedown', { button: 0, clientX: 0, clientY: 0, detail: 1 }));
      window.dispatchEvent(event('mouseup', { button: 0, clientX: 50, clientY: 0 }));
      await turn();
      return made.told.filter((l) => l.startsWith('clipboard'));
    };
    expect(await drag()).toEqual(['clipboard ab']);
    island.change({ ...given, copySelect: false });
    expect(await drag()).toEqual([]);
    island.change({ ...given, copySelect: true });
    expect(await drag()).toEqual(['clipboard ab']);
  });

  describe('a link (X9, X10)', () => {
    const URL = 'https://example.com/a';
    const tab = { tab: (url: string) => void made.told.push(`browser ${url}`) };
    const at = { button: 0, clientX: 30, clientY: 8 };
    /** xterm tells of the link under the mouse, and it is clicked. */
    const click = async ({ pane, term }: any, reports = false) => {
      term.options.linkHandler.hover(null, URL);
      made.told.length = 0;
      pane.dispatchEvent(event('mousedown', at));
      if (reports) term.type('\x1b[<0;1;1M');
      pane.dispatchEvent(event('mouseup', at));
      if (reports) term.type('\x1b[<0;1;1m');
      await turn();
      return [...made.told];
    };

    it('X9: a click asks main to open it; the keys go to the program as before', async () => {
      const opened = open();
      expect(await click(opened)).toEqual([`open ${URL}`]);
      opened.term.type('a');
      expect(made.told.at(-1)).toBe('key s1 a');
    });

    it('X9: where to open it is asked of the page; the choice comes back with what the island is given', async () => {
      const opened = open(given, {}, undefined, tab);
      expect(await click(opened)).toEqual(['menu address 30,8']);
      const id = made.asked;
      for (const chosen of [{ id: id - 1, pick: 'tab' }, null]) opened.island.change({ ...given, chosen });
      await turn();
      expect(made.told).toHaveLength(1);
      opened.island.change({ ...given, on: true, chosen: { id, pick: 'tab' } });
      await turn();
      expect(made.told.slice(-2)).toEqual(['focus', `browser ${URL}`]);
    });

    it('X9: a program in mouse mode hears nothing of the click that opened a link (t892)', async () => {
      const opened = open();
      opened.term.modes.mouseTrackingMode = 'vt200';
      expect(await click(opened, true)).toEqual([`open ${URL}`]);
      opened.term.type('\x1b[<0;9;9M');
      expect(made.told.at(-1)).toBe('key s1 \x1b[<0;9;9M');
    });

    it('X10: the hint is the one the page gives, in its language', () => {
      const hints = { address: 'open it', path: 'open the path' };
      const { term, screen, island } = open({ ...given, hints });
      term.options.linkHandler.hover(null, URL);
      expect(screen.title).toBe('open it');
      island.change({ ...given, hints: { ...hints, address: 'відкрити' } });
      term.options.linkHandler.hover(null, URL);
      expect(screen.title).toBe('відкрити');
      term.options.linkHandler.leave();
      expect(screen.title).toBe('');
    });

    it('X9: a closed island opens nothing more', async () => {
      const opened = open();
      opened.island.close();
      expect(made.told).toContain('links off');
      expect(await click(opened)).toEqual([]);
    });

    // divergence: D-051
    it('X9: a menu or a question that has given way to another one does not take the focus from it', async () => {
      const doc = new EventTarget();
      const shown = { ...given, on: true };
      const opened = open(shown, { text: 'a\nb' }, doc, tab);
      const end = await dialog(doc);
      expect(await click(opened)).toEqual(['menu address 30,8']);
      opened.island.change({ ...shown, chosen: { id: made.asked, pick: null } });
      await turn();
      press(opened.term, 'KeyV', { ctrlKey: true });
      await turn();
      opened.island.change({ ...shown, answer: { id: made.asked, yes: false } });
      await turn();
      expect(made.told.filter((l) => l === 'focus')).toEqual([]);
      await end();
      expect(made.told.filter((l) => l === 'focus')).toEqual(['focus']);
    });

    // divergence: D-051
    it('X9: a tab that is not on the screen does not take the focus after its menu', async () => {
      const opened = open(given, {}, undefined, tab);
      await click(opened);
      opened.island.change({ ...given, chosen: { id: made.asked, pick: 'tab' } });
      await turn();
      expect(made.told).toEqual(['menu address 30,8', `browser ${URL}`]);
    });
  });

  it('X7: a dropped file goes to the program as its path; a closed island hears nothing more', () => {
    const { pane, island } = open();
    const drop = () => {
      made.told.length = 0;
      const dataTransfer = { types: ['Files'], files: [{ name: 'a.txt' }], getData: () => '' };
      pane.dispatchEvent(event('drop', { dataTransfer }));
      return [...made.told];
    };
    expect(drop()).toEqual(['key s1 /d/a.txt ', 'focus']);
    island.close();
    expect(drop()).toEqual([]);
  });

  it('X1: its end gives the tab back first, then closes the terminal and stops watching the pane', () => {
    const { island } = open();
    made.told.length = 0;
    island.close();
    expect(made.told).toEqual(['release', 'links off', 'links off', 'dispose', 'webgl closed']);
    expect(observers).toEqual([]);
  });
});
