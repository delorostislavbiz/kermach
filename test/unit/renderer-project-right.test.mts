// The right panel of the project window (docs/renderer-inventory.md P9, P10; m05 S7, request 15), from
// renderer/project-page.js:2021-2160 (the tab strip `placeR`) and renderer/right-resize.js (the width).
// - The squeeze of the strip is a pure function of the place and the widths of the captions (`fit`); the numbers were
//   those of `placeR`, the 10 is of the look of 1.5.2: the padding of a tab goes from 10 to 4 px, then the captions get an ellipsis, the icons never.
// - The widths are measured with the strip not squeezed, else the squeeze would feed itself (`unsqueezed`).
// - The width of the panel: the drag writes `rightWidth` once, at its end; the default of the look is not written.
import { describe, expect, it } from 'vite-plus/test';
import { prefsOf } from '../../renderer/next/src/project/side-prefs.ts';
import {
  PANEL_MIN,
  TAB_MIN,
  defaultWidth,
  dragEnd,
  dragMove,
  dragStart,
  fit,
  most,
  NO_PANEL,
  NO_RIGHT,
  asked,
  placed,
  shownWidth,
  told,
  unsqueezed,
  withWidth,
  type Right,
} from '../../renderer/next/src/project/right.ts';

describe('renderer/next: the squeeze of the tab strip (P9), the table "room -> step"', () => {
  // Four tabs of 64 px and 144 px of the rest (icons, gaps, padding): the strip needs 400 px without a squeeze.
  const widths = [64, 64, 64, 64];
  const rest = 144;
  // [name, room, the step]
  const table: ReadonlyArray<readonly [string, number, { pad: number; ellipsis: boolean }]> = [
    ['it fits: nothing is squeezed', 416, { pad: 10, ellipsis: false }],
    ['it fits exactly', 400, { pad: 10, ellipsis: false }],
    ['10 px short: the padding goes to 8', 390, { pad: 8, ellipsis: false }],
    ['16 px short: the padding goes to 8, which is enough', 384, { pad: 8, ellipsis: false }],
    ['17 px short: 7 px of padding', 383, { pad: 7, ellipsis: false }],
    ['48 px short: the padding is 4, which is just enough', 352, { pad: 4, ellipsis: false }],
    ['49 px short: 4 px is not enough, the captions get an ellipsis', 351, { pad: 4, ellipsis: true }],
    ['much too narrow: the same step, the padding never goes below 4', 200, { pad: 4, ellipsis: true }],
  ];
  for (const [name, room, step] of table)
    it(`P9 ${name} (room ${room})`, () => expect(fit(room, widths, rest)).toEqual(step));

  it('P9 a strip without tabs is never squeezed', () => expect(fit(10, [], 100)).toEqual({ pad: 10, ellipsis: false }));
  it('P9 the same room and widths give the same step, whatever came before', () => {
    const a = fit(360, widths, rest);
    fit(100, widths, rest);
    expect(fit(360, widths, rest)).toEqual(a);
  });
});

describe('renderer/next: the strip is measured not squeezed (P9)', () => {
  // A fake strip: a tab is 64 px wide at 10 px of padding, 52 at 4; with the class `rt-ell` it is 30.
  const strip = () => {
    const on = new Set<string>();
    const el = {
      classList: {
        add: (c: string) => void on.add(c),
        remove: (c: string) => void on.delete(c),
        contains: (c: string) => on.has(c),
      },
    };
    const read = () => {
      const w = on.has('rt-ell') ? 30 : on.has('rt-pad') ? 52 : 64;
      return { widths: [w, w], rest: 100 };
    };
    return { el, on, read };
  };
  it('P9 the widths are those of the unsqueezed strip, and the classes come back', () => {
    const s = strip();
    s.el.classList.add('rt-pad');
    s.el.classList.add('rt-ell');
    const got = unsqueezed(s.el, s.read);
    expect(got).toEqual({ widths: [64, 64], rest: 100 });
    expect([...s.on].sort()).toEqual(['rt-ell', 'rt-pad']);
  });
  it('P9 a squeezed strip and a not squeezed one give the same measure: the squeeze does not feed itself', () => {
    const a = strip();
    const b = strip();
    b.el.classList.add('rt-pad');
    expect(unsqueezed(b.el, b.read)).toEqual(unsqueezed(a.el, a.read));
  });
});

describe('renderer/next: the model of the strip, no flicker (P9)', () => {
  const measure = (room: number, key = `0,0,${room}|a`) => ({ room, widths: [64, 64, 64, 64], rest: 144, key });
  it('P9 two messages in a row with the same place give one step, the same model', () => {
    const first = placed(NO_RIGHT, measure(360));
    const second = placed(first, measure(360));
    expect(second.step).toEqual(first.step);
    expect(second).toBe(first);
  });
  it('P9 the same room under another key (the markup changed) measures again and gives the same step', () => {
    const first = placed(NO_RIGHT, measure(360, 'a'));
    const second = placed(first, measure(360, 'b'));
    expect(second.step).toEqual(first.step);
    expect(second.placed).toBe('b');
  });
  it('P9 a wider panel takes the squeeze back, a narrower one brings it again', () => {
    const narrow = placed(NO_RIGHT, measure(351));
    expect(narrow.step).toEqual({ pad: 4, ellipsis: true });
    const wide = placed(narrow, measure(420));
    expect(wide.step).toEqual({ pad: 10, ellipsis: false });
    expect(placed(wide, measure(351)).step).toEqual({ pad: 4, ellipsis: true });
  });
  it('P9 the width the strip needs is kept (Git fits the panel to it, request 17)', () => {
    expect(placed(NO_RIGHT, measure(360)).need).toBe(400);
  });
});

describe('renderer/next: the width of the right panel (P10)', () => {
  const base: Right = { ...NO_RIGHT, ui: 'kermach', mainW: 1400, sideW: 252 };
  it('P10 the default belongs to the look: 380 in Kermach and Termius Dark, 350 in the others', () => {
    expect(defaultWidth('kermach')).toBe(380);
    expect(defaultWidth('termius')).toBe(380);
    expect(defaultWidth('orca')).toBe(350);
    expect(defaultWidth('')).toBe(350);
  });
  it('P10 the panel shrinks so that the tab keeps 400 px, but never below 150', () => {
    expect(most(1400, 252)).toBe(1400 - 252 - TAB_MIN);
    expect(most(600, 252)).toBe(PANEL_MIN);
    expect(PANEL_MIN).toBe(150);
    expect(TAB_MIN).toBe(400);
  });
  it('P10 without a chosen width the width of the look is shown', () => {
    expect(shownWidth(base)).toBe(380);
    expect(shownWidth({ ...base, ui: 'orca' })).toBe(350);
  });
  it('P10 a chosen width is shown, cut by the room of the window', () => {
    expect(shownWidth({ ...base, want: 500 })).toBe(500);
    expect(shownWidth({ ...base, want: 900, mainW: 1000 })).toBe(1000 - 252 - TAB_MIN);
  });
  it('P10 a drag by 100 px to the left makes the panel 100 px wider and writes once, at its end', () => {
    const writes: number[] = [];
    let r = dragStart(base, 1000, 380);
    for (const x of [990, 960, 930, 900]) {
      r = dragMove(r, x);
      expect(shownWidth(r)).toBe(380 + (1000 - x));
    }
    expect(writes).toEqual([]);
    const ended = dragEnd(r);
    if (ended.write !== null) writes.push(ended.write);
    expect(writes).toEqual([480]);
    expect(ended.right.drag).toBeNull();
    expect(shownWidth(ended.right)).toBe(480);
  });
  it('P10 a width below PANEL_MIN is cut to it: nothing smaller is shown or written', () => {
    let r = dragStart(base, 1000, 380);
    r = dragMove(r, 1500);
    expect(shownWidth(r)).toBe(PANEL_MIN);
    expect(dragEnd(r).write).toBe(PANEL_MIN);
  });
  it('P10 a click on the edge without a move chooses nothing: the default of the look is not written (t2143)', () => {
    const r = dragStart(base, 1000, 380);
    expect(dragEnd(r).write).toBeNull();
    expect(dragEnd(r).right.want).toBe(0);
  });
  it('P10 a drag cannot make the panel wider than the room of the window', () => {
    let r = dragStart({ ...base, mainW: 1000 }, 1000, 380);
    r = dragMove(r, 0);
    expect(shownWidth(r)).toBe(most(1000, 252));
  });
});

describe('renderer/next: what the mount tells the model (P9, N7, L7)', () => {
  const rows = (shown: boolean, more: Array<{ id: string; label: string }> = []) => ({
    shown,
    tabs: [
      { op: 'plugin-roadmap', text: 'Roadmap', on: true },
      { op: 'plugin-git', text: '', on: false },
    ],
    more,
    badge: null,
  });
  it('P9 the rows of the plugins are kept as they come', () => {
    const got = told(NO_PANEL, { what: 'rows', rows: rows(true) });
    expect(got.panel.rows.tabs.map((x) => x.op)).toEqual(['plugin-roadmap', 'plugin-git']);
    expect(got.write).toBeNull();
  });
  it('P9 "Expand" stays while the panel is on the screen, and goes when it is closed', () => {
    const open = told({ ...NO_PANEL, wide: true }, { what: 'rows', rows: rows(true) }).panel;
    expect(open.wide).toBe(true);
    expect(told(open, { what: 'rows', rows: rows(false) }).panel.wide).toBe(false);
  });
  it('P9 a closed panel forgets its measure: the strip is measured again when it opens (t2136)', () => {
    const measured = told(NO_PANEL, { what: 'placed', room: 351, widths: [64, 64, 64, 64], rest: 144, key: 'k' }).panel;
    expect(measured.right.step).toEqual({ pad: 4, ellipsis: true });
    const closed = told(measured, { what: 'rows', rows: rows(false) }).panel;
    expect(closed.right.placed).toBe('');
    expect(closed.right.step).toEqual({ pad: 10, ellipsis: false });
  });
  it('P9 two measures in a row with the same key are one step', () => {
    const m = { what: 'placed', room: 360, widths: [64, 64, 64, 64], rest: 144, key: 'k' } as const;
    const a = told(NO_PANEL, m).panel;
    expect(told(a, m).panel).toBe(a);
  });
  it('P9 a press is an ask with a new number, so the mount does it once', () => {
    const a = asked(NO_PANEL, 'show', 'plugin-files');
    const b = asked(a, 'show', 'plugin-files');
    expect([a.act.n, b.act.n]).toEqual([1, 2]);
    expect(b.act).toEqual({ n: 2, what: 'show', id: 'plugin-files' });
  });
  it('N7 the menu "..." has the plugin rows that are not tabs; its item is an ask to press that row', () => {
    const p = told(NO_PANEL, { what: 'rows', rows: rows(true, [{ id: 'plugin-credits', label: 'Credits' }]) }).panel;
    expect(p.rows.more).toEqual([{ id: 'plugin-credits', label: 'Credits' }]);
    expect(asked({ ...p, more: { x: 1, y: 2 } }, 'row', 'plugin-credits').act).toEqual({
      n: 1,
      what: 'row',
      id: 'plugin-credits',
    });
  });
  it('N7 a closed panel closes its menu "..." too', () => {
    const open = { ...NO_PANEL, more: { x: 1, y: 2 } };
    expect(told(open, { what: 'rows', rows: rows(false) }).panel.more).toBeNull();
  });
  it('N7 the menu "..." closes when its last item goes: a plugin took its line away', () => {
    const open = { ...NO_PANEL, more: { x: 1, y: 2 } };
    expect(told(open, { what: 'rows', rows: rows(true, [{ id: 'a', label: 'A' }]) }).panel.more).toEqual(open.more);
    expect(told(open, { what: 'rows', rows: rows(true) }).panel.more).toBeNull();
  });
  it('L7 the width of the preferences is what the panel has chosen, and a drag in progress is not overwritten', () => {
    expect(prefsOf({ rightWidth: 420 }).rightWidth).toBe(420);
    expect(prefsOf({}).rightWidth).toBeUndefined();
    expect(prefsOf({ rightWidth: 0 }).rightWidth).toBeUndefined();
    expect(prefsOf({ rightWidth: 'x' }).rightWidth).toBeUndefined();
    expect(withWidth(NO_PANEL, 420).right.want).toBe(420);
    const dragging = told(NO_PANEL, { what: 'dragStart', x0: 100, w0: 380 }).panel;
    expect(withWidth(dragging, 500)).toBe(dragging);
  });
  it('L7 a drag writes the width once, at its end; the default of the look is never written', () => {
    let p = told(
      { ...NO_PANEL, right: { ...NO_RIGHT, ui: 'kermach', mainW: 1400, sideW: 252 } },
      {
        what: 'dragStart',
        x0: 1000,
        w0: 380,
      },
    ).panel;
    const writes: Array<number | null> = [];
    for (const x of [990, 950, 900])
      (writes.push(told(p, { what: 'dragMove', x }).write), (p = told(p, { what: 'dragMove', x }).panel));
    expect(writes).toEqual([null, null, null]);
    const end = told(p, { what: 'dragEnd' });
    expect(end.write).toBe(480);
    // A click on the edge only: nothing is chosen, nothing is written.
    const click = told(
      { ...NO_PANEL, right: { ...NO_RIGHT, ui: 'kermach', mainW: 1400, sideW: 252 } },
      { what: 'dragStart', x0: 1000, w0: 380 },
    ).panel;
    expect(told(click, { what: 'dragEnd' }).write).toBeNull();
  });
});
