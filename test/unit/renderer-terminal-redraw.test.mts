// The letter texture, the time of a switch, the shared widths (docs/renderer-inventory.md X3, the second half: t1225, t1687,
// t2132) and «Redraw terminal» (X12: t1225, t1230) of the new project page. The steps run on the new modules and on the
// legacy renderer/terminal.js, whole, in the same made-up window (terminal-web.mts). That the real xterm draws each line
// once when it is redrawn while it prints is checked in a hidden window (test/smoke/term-next.cjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { isRedraw } from '../../renderer/next/src/terminal/redraw.ts';
import { makeSwitchTime } from '../../renderer/next/src/terminal/switch-time.ts';
import { SHOW_CLEAR_MS, SHOW_WAIT_MS } from '../../renderer/next/src/terminal/texture.ts';
import { forgetWidths, shareWidths } from '../../renderer/next/src/terminal/widths.ts';
import { alive, fire, frame, startWeb, state } from './terminal-web.mts';
import { newWindow, oldWindow, pass, showOnly, type Window } from './terminal-window.mts';

vi.mock('@xterm/xterm', async () => ({ Terminal: (await import('./terminal-web.mts')).web.Term }));
vi.mock('@xterm/addon-webgl', async () => ({ WebglAddon: (await import('./terminal-web.mts')).web.Webgl }));

beforeEach(() => {
  vi.useFakeTimers();
  startWeb();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Two parts of a layout on the screen and a tab off it, at rest: the resets of the opening are behind. */
const atRest = async (window: Window) => {
  const tabs = [window.open('a', true), window.open('b', true), window.open('c', false)] as const;
  await pass(SHOW_CLEAR_MS * 2);
  state.cleared.length = 0;
  state.told.length = 0;
  return tabs;
};
const slow = () => state.told.filter((l) => l.startsWith('переключение вкладки'));

describe.each([
  ['the new page', newWindow],
  ['the legacy page', oldWindow],
])('the letter texture (X3), %s', (_name, make) => {
  it('X3: a reset is for every tab with WebGL, once in a tick, whoever asks (t1225)', async () => {
    const [a, b, c] = await atRest(make());
    for (const tab of [a, b, c]) tab.setFont(20);
    expect(state.cleared).toEqual([]);
    await pass();
    expect(state.cleared).toEqual(['a', 'b']);
  });

  it('X3: when the window comes back and when the DPI changes, each time; not when it is minimized', async () => {
    await atRest(make());
    const after = async (name: Parameters<typeof fire>[0]) => {
      state.cleared.length = 0;
      fire(name);
      await pass();
      return state.cleared.join();
    };
    expect([await after('focus'), await after('focus')]).toEqual(['a,b', 'a,b']);
    state.hidden = true;
    expect(await after('visibilitychange')).toBe('');
    state.hidden = false;
    expect(await after('visibilitychange')).toBe('a,b');
    // The window goes to another screen and back: the listener is for one DPI, so it must be set again.
    expect([await after('dpi'), await after('dpi')]).toEqual(['a,b', 'a,b']);
  });

  it('X3: after a tab is shown: 350 ms later, and not more often than once a minute (t1687)', async () => {
    const window = make();
    const tabs = [window.open('a', true), window.open('b', false), window.open('c', false)];
    await pass(SHOW_CLEAR_MS * 2);
    state.cleared.length = 0;
    showOnly(tabs, 1);
    await pass(SHOW_WAIT_MS - 1);
    expect(state.cleared).toEqual([]);
    await pass(1);
    expect(state.cleared).toEqual(['b']);
    for (const at of [2, 0, 1]) {
      showOnly(tabs, at);
      await pass(10000);
    }
    expect(state.cleared).toEqual(['b']);
    await pass(SHOW_CLEAR_MS);
    showOnly(tabs, 0);
    await pass(1000);
    expect(state.cleared).toEqual(['b', 'a']);
  });

  it('X3: a context that is lost does not stop the reset of the others', async () => {
    await atRest(make());
    const first = state.contexts.find((c) => !c.lost);
    if (first) first.lost = true;
    fire('focus');
    await pass();
    expect(state.cleared).toEqual(['b']);
  });

  it('X12: the redraw: its WebGL is made anew, the texture is reset in all the tabs, main is asked for the screen', async () => {
    const [a] = await atRest(make());
    const before = state.contexts.length;
    a.redraw();
    await pass();
    expect(state.contexts).toHaveLength(before + 1);
    expect(alive().toSorted()).toEqual(['a', 'b']);
    expect(state.cleared.toSorted()).toEqual(['a', 'b']);
    expect(state.told).toEqual(['a attach']);
  });

  it('X12: a tab drawn by the DOM renderer is redrawn without WebGL', async () => {
    const [, , c] = await atRest(make());
    const before = state.contexts.length;
    c.redraw();
    await pass();
    expect([state.contexts.length, c.renderer(), state.told]).toEqual([before, 'dom', ['c attach']]);
  });

  it('X3: a slow switch writes its steps to the journal; a quick one only counts (t1687)', async () => {
    const window = make();
    const tabs = [window.open('a', true), window.open('b', false)];
    await pass(1000);
    state.frames.length = 0;
    showOnly(tabs, 1);
    await pass(100);
    frame(tabs[1]);
    await pass(100);
    frame();
    expect(slow()).toEqual([]);
    expect(Math.round(window.time().ms)).toBe(200);
    // The other tab has given its context back by now, so it takes a new one.
    await pass(1000);
    state.frames.length = 0;
    showOnly(tabs, 0);
    await pass(40);
    for (const cb of state.frames.splice(0)) cb();
    await pass(200);
    for (const cb of tabs[0]?.term.rendered ?? []) cb();
    await pass(61);
    frame();
    const [line] = slow();
    expect(line).toMatch(/^переключение вкладки: 301 мс \(.*до кадра 40, отрисовка 200, кадр 61\)$/);
    for (const step of ['webgl создать', 'подгонка']) expect(line).toContain(step);
    expect(slow()).toHaveLength(1);
  });

  it('X3: a minimized window draws no frames, so its switch is not counted', async () => {
    const window = make();
    const tabs = [window.open('a', true), window.open('b', false)];
    await pass(1000);
    state.frames.length = 0;
    state.hidden = true;
    showOnly(tabs, 1);
    expect(state.frames).toEqual([]);
    state.hidden = false;
    showOnly(tabs, 0);
    await pass(5000);
    frame();
    state.hidden = true;
    frame();
    expect([slow(), window.time()]).toEqual([[], null]);
  });
});

describe('the time of a switch (X3)', () => {
  it('X3: it goes from the moment main asked for the tab, with a step of its own for the way to the island', async () => {
    const time = makeSwitchTime();
    await pass(1000);
    time.begin((line) => state.told.push(line), performance.now() - 250);
    await pass(40);
    frame();
    await pass(20);
    frame();
    expect(slow()).toEqual(['переключение вкладки: 310 мс (показ панели 250, до кадра 40, отрисовка 0, кадр 20)']);
  });
});

describe('the shared widths of letters (X3)', () => {
  /** xterm's own table, as far as it is asked: what it measured. */
  const measured: string[] = [];
  class WidthCache {
    _font: string | undefined = 'Kermach Mono';
    _fontSize = 17;
    _measureElements = ['100', '900'].map((fontWeight) => ({ style: { fontWeight, fontStyle: '' } }));
    _measure(text: string, variant: number) {
      measured.push(`${text}${variant}`);
      return text === 'zero' ? 0 : 8;
    }
  }
  const table = () => {
    const one = new WidthCache();
    shareWidths({ _core: { _renderService: { _renderer: { value: { _widthCache: one } } } } } as any);
    return one;
  };

  it('X3: a width measured by one terminal is there for the next; another font, weight or DPI has its own (t2132)', () => {
    forgetWidths();
    const a = table();
    const b = table();
    expect([a._measure('x', 0), b._measure('x', 0), b._measure('x', 1), b._measure('x', 1)]).toEqual([8, 8, 8, 8]);
    expect(measured.splice(0)).toEqual(['x0', 'x1']);
    // It is put on once: a terminal more does not wrap it again.
    const shared = a._measure;
    expect(table()._measure).toBe(shared);
    b._fontSize = 20;
    b._measure('x', 0);
    state.dpr = 2;
    a._measure('x', 0);
    expect(measured.splice(0)).toEqual(['x0', 'x0']);
    forgetWidths();
    a._measure('x', 0);
    expect(measured.splice(0)).toEqual(['x0']);
  });

  it('X3: zero is not kept, and a table without its font measures by itself', () => {
    const a = table();
    a._measure('zero', 0);
    a._measure('zero', 0);
    a._font = undefined;
    a._measure('y', 0);
    a._measure('y', 0);
    expect(measured.splice(0)).toEqual(['zero0', 'zero0', 'y0', 'y0']);
  });

  it('X3: the widths are measured again after a change of the DPI and after a font came', async () => {
    newWindow();
    const a = table();
    for (const name of ['dpi', 'loadingdone'] as const) {
      a._measure('z', 0);
      a._measure('z', 0);
      fire(name);
      a._measure('z', 0);
      expect(measured.splice(0), name).toHaveLength(2);
      forgetWidths();
      await pass();
    }
  });

  it('X3: another xterm without the table measures by itself, with no error', () => {
    for (const core of [{}, { _renderService: { _renderer: {} } }, { _renderService: { _renderer: { value: {} } } }])
      expect(() => shareWidths({ _core: core } as any)).not.toThrow();
  });
});

describe('the key of the redraw (X12)', () => {
  it('X12: Ctrl+Shift+R, on macOS Cmd+Shift+R, by the physical key; nothing else', () => {
    const key = (more: object) => ({
      type: 'keydown',
      code: 'KeyR',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: true,
      ...more,
    });
    const ctrl = { ctrlKey: true };
    const cmd = { metaKey: true };
    expect([isRedraw(key(ctrl), false), isRedraw(key(cmd), true)]).toEqual([true, true]);
    for (const [more, mac] of [
      [cmd, false],
      [{ ...ctrl, ...cmd }, false],
      [ctrl, true],
      [{ ...ctrl, shiftKey: false }, false],
      [{ ...ctrl, altKey: true }, false],
      [{ ...ctrl, type: 'keyup' }, false],
      [{ ...ctrl, code: 'KeyT' }, false],
    ] as const)
      expect(isRedraw(key(more), mac), JSON.stringify([more, mac])).toBe(false);
  });
});
