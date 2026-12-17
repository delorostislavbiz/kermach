// WebGL of the terminals of the new project page (docs/renderer-inventory.md X3, the first half: t1074, t1214, t1687,
// t1732). One made-up window runs twice: with renderer/next/src/terminal/webgl.ts and with the legacy renderer/terminal.js,
// run whole. The same steps must leave the same contexts, the same lines of the journal and the same sizes.
// What is counted is the contexts of the browser, not the addons: `dispose` of the addon does not end its context, only
// `loseContext()` does. The real addon and its private `_renderer._gl` are checked in a hidden window (test/smoke/term-next.cjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { measureTerminal, sizeOf } from '../../renderer/next/src/terminal/fit.ts';
import { GL_RELEASE_MS, GL_START } from '../../renderer/next/src/terminal/webgl.ts';
import { alive, startWeb, state } from './terminal-web.mts';
import { newWindow, oldWindow, paneOf, pass, showOnly } from './terminal-window.mts';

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

describe.each([
  ['the new page', newWindow],
  ['the legacy page', oldWindow],
])('WebGL only on the screen (X3), %s', (_name, make) => {
  it('X3: twenty tabs at once: no more than 8 contexts, then only the one of the shown tab (t1074)', async () => {
    const window = make();
    const tabs = Array.from({ length: 20 }, (_, i) => window.open(`t${i}`, i === 0));
    expect(alive()).toEqual(tabs.slice(0, GL_START).map((t) => t.pane.name));
    await pass();
    expect(alive()).toEqual(['t0']);
    expect(state.most).toBe(8);
  });

  it('X3: a shown tab that is the ninth gets its context too', async () => {
    const window = make();
    for (let i = 0; i < 12; i++) window.open(`t${i}`, i === 11);
    await pass();
    expect(alive()).toEqual(['t11']);
  });

  it('X3: a new tab says webgl before it is shown: the first line of the journal has it', async () => {
    const tab = make().open('t0', false);
    expect(tab.renderer()).toBe('webgl');
    await pass();
    expect([tab.renderer(), alive()]).toEqual(['dom', []]);
  });

  it('X3: the context goes back 300 ms after the tab left the screen, and to the browser, not to the garbage (t1687, t1732)', async () => {
    const window = make();
    const tabs = [window.open('a', true), window.open('b', false)];
    await pass();
    showOnly(tabs, 1);
    await pass(GL_RELEASE_MS - 1);
    expect(alive()).toEqual(['a', 'b']);
    await pass(1);
    expect(alive()).toEqual(['b']);
    expect(tabs.map((t) => t.renderer())).toEqual(['dom', 'webgl']);
  });

  it('X3: back before 300 ms: the same context, nothing made again; the next leave counts anew', async () => {
    const tab = make().open('a', true);
    await pass();
    for (let i = 0; i < 3; i++) {
      tab.show(false);
      await pass(200);
      tab.show(true);
      await pass(200);
    }
    expect(state.contexts).toHaveLength(1);
    expect(alive()).toEqual(['a']);
    tab.show(false);
    await pass(GL_RELEASE_MS - 1);
    expect(alive()).toEqual(['a']);
    await pass(1);
    expect(alive()).toEqual([]);
  });

  it('X3: going through twenty tabs holds two contexts at a time when each is looked at', async () => {
    const window = make();
    const tabs = Array.from({ length: 20 }, (_, i) => window.open(`t${i}`, i === 0));
    await pass();
    state.most = 0;
    for (let i = 1; i < 20; i++) {
      showOnly(tabs, i);
      await pass(GL_RELEASE_MS);
    }
    expect(state.most).toBe(2);
    expect(alive()).toEqual(['t19']);
  });

  it('X3: tabs that left the screen or were closed make room for a new one', async () => {
    const window = make();
    const gone = Array.from({ length: 8 }, (_, i) => window.open(`gone${i}`, true));
    for (const tab of gone) tab.close();
    expect(window.open('after', false).renderer()).toBe('webgl');
    await pass();
    for (let i = 0; i < 8; i++) window.open(`left${i}`, false);
    await pass();
    expect(window.open('again', false).renderer()).toBe('webgl');
  });

  it('X3: a lost context: a line of the journal, the DOM renderer draws the screen; WebGL again when shown anew (t1214)', async () => {
    const tab = make().open('a', true);
    await pass();
    state.told.length = 0;
    state.contexts[0]?.lose();
    expect(state.told[0]).toBe('webgl потерян, перешёл на DOM');
    expect(state.told).toContain(`a drawn 0-${tab.term.rows - 1}`);
    expect([tab.renderer(), state.contexts.length]).toEqual(['dom', 1]);
    tab.show(true);
    await pass(1000);
    expect(tab.renderer()).toBe('dom');
    tab.show(false);
    await pass(1000);
    tab.show(true);
    await pass();
    expect([tab.renderer(), alive()]).toEqual(['webgl', ['a']]);
    expect(state.told.filter((l) => l.startsWith('webgl'))).toHaveLength(1);
  });

  it('X3: no WebGL at all: one line of the journal for a tab, and the DOM renderer', async () => {
    state.broken = true;
    const tab = make().open('a', true);
    await pass();
    tab.show(false);
    await pass(1000);
    tab.show(true);
    await pass(1000);
    expect(state.told.filter((l) => l.startsWith('webgl'))).toEqual([
      'webgl не загрузился: Error: WebGL2 not supported null',
    ]);
    expect(tab.renderer()).toBe('dom');
  });

  it('X3: the size is the one by the cell of WebGL on the screen and off it; a switch tells the program nothing', async () => {
    const window = make();
    const tabs = Array.from({ length: 12 }, (_, i) => window.open(`t${i}`, i === 0));
    await pass();
    const sizes = () => state.told.filter((l) => /\dx\d/.test(l));
    expect(sizes()).toEqual(tabs.map((t) => `${t.pane.name} 98x25`));
    for (const at of [3, 11, 0]) {
      showOnly(tabs, at);
      await pass(1000);
    }
    expect(sizes()).toHaveLength(12);
  });

  it('X3: without a WebGL cell of that font the size is by the own cell', () => {
    state.broken = true;
    const tab = make().open('a', true);
    expect([tab.term.cols, tab.term.rows]).toEqual([100, 25]);
  });
});

describe('WebGL only on the screen (X3), the new page alone', () => {
  it('X3: the place is measured with WebGL, and its context goes back at once (t277, t1732)', () => {
    const pane = paneOf('measure');
    const host: any = { append: () => {}, ownerDocument: { createElement: () => pane } };
    expect(measureTerminal(host, { fontSize: 16 })).toEqual({ cols: 98, rows: 25 });
    expect(state.contexts).toHaveLength(1);
    expect(alive()).toEqual([]);
    state.broken = true;
    expect(measureTerminal(host, { fontSize: 16 })).toEqual({ cols: 100, rows: 25 });
  });

  // divergence: D-049
  it('X3: a closed tab gives its context back at once, shown or just left; its timer does nothing (D-049)', async () => {
    const window = newWindow();
    const tabs = [window.open('a', true), window.open('b', false)];
    await pass();
    showOnly(tabs, 1);
    await pass();
    expect(alive()).toEqual(['a', 'b']);
    tabs[0]?.close();
    expect(alive()).toEqual(['b']);
    tabs[1]?.close();
    expect(alive()).toEqual([]);
    const told = state.told.length;
    await pass(1000);
    expect(state.told).toHaveLength(told);
    expect(sizeOf(tabs[0]?.term)).toBeNull();
  });

  it('X3: the legacy page leaves the context of a closed tab to the garbage (D-049)', async () => {
    const tab = oldWindow().open('a', true);
    await pass();
    tab.close();
    await pass(1000);
    expect(alive()).toEqual(['a']);
  });

  it('X3: another size of the font has its own cell', async () => {
    const window = newWindow();
    window.open('a', true, 16);
    const b = window.open('b', false, 20);
    await pass(1000);
    expect([b.term.cols, b.term.rows]).toEqual([78, 20]);
  });
});
