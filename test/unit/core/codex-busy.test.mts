// Unit tests of the pure reading of a Codex screen (plan 7.1): the turn line, the "interrupted" note, the menu before
// a conversation, and the timing of "working" and "done" by the turn line.
import { describe, expect, it } from 'vite-plus/test';
import {
  busyLook,
  busyLineRow,
  busyStep,
  busyStopped,
  menuShown,
  type BusyInput,
  type BusyScreen,
  type LookTab,
} from '../../../daemon/next/core/codex-busy.ts';

/** A screen from rows of text. Marks: `{` … `}` dim, `[` … `]` bold; the marks themselves take no cell. */
function screen(rows: string[], cols = 80): BusyScreen {
  const parsed = rows.map((row) => {
    const cells: { chars: string; dim: boolean; bold: boolean }[] = [];
    let dim = false;
    let bold = false;
    for (const ch of row) {
      if (ch === '{') dim = true;
      else if (ch === '}') dim = false;
      else if (ch === '[') bold = true;
      else if (ch === ']') bold = false;
      else cells.push({ chars: ch, dim, bold });
    }
    return cells;
  });
  return {
    rows: parsed.length,
    cols,
    text: (y) =>
      (parsed[y] || [])
        .map((c) => c.chars)
        .join('')
        .replace(/\s+$/, ''),
    cell: (y, x) => parsed[y]?.[x] ?? null,
  };
}
const LINE = 'Working {(12s • }[esc]{ to interrupt)}';

describe('busyLineRow: the live turn line of Codex', () => {
  it('finds the line: a letter first, the bracket dim, "esc" bold', () => {
    expect(busyLineRow(screen(['some output', LINE, '', '› type here']))).toBe(1);
  });
  it('takes the lowest one', () => {
    expect(busyLineRow(screen([LINE, 'text', LINE, '']))).toBe(2);
  });
  it('the same words printed as plain text are not the line', () => {
    expect(busyLineRow(screen(['Working (12s • esc to interrupt)']))).toBe(-1);
    // dim bracket, but "esc" not bold
    expect(busyLineRow(screen(['Working {(12s • esc to interrupt)}']))).toBe(-1);
    // "esc" bold, the bracket not dim
    expect(busyLineRow(screen(['Working (12s • [esc] to interrupt)']))).toBe(-1);
  });
  it('a line that does not start with a letter or a digit is not the line', () => {
    expect(busyLineRow(screen([`• ${LINE}`]))).toBe(-1);
    expect(busyLineRow(screen([`  ${LINE}`]))).toBe(-1);
  });
  it('"Starting MCP" and "Booting MCP" are not a turn', () => {
    expect(busyLineRow(screen(['Starting MCP servers {(3s • }[esc]{ to interrupt)}']))).toBe(-1);
    expect(busyLineRow(screen(['Booting MCP server {(3s • }[esc]{ to interrupt)}']))).toBe(-1);
  });
  it('a tail cut by the edge of a narrow panel counts only at the edge', () => {
    const cut = 'Working {(12s • }[esc]{ to in…}';
    const width = 'Working (12s • esc to in…'.length;
    expect(busyLineRow(screen([cut], width))).toBe(0);
    // the same text in a wide panel is not cut by the edge: not the line
    expect(busyLineRow(screen([cut], 80))).toBe(-1);
  });
  it('hours, minutes and seconds in the timer', () => {
    expect(busyLineRow(screen(['Thinking {(1h 02m 05s • }[esc]{ to interrupt)}']))).toBe(0);
  });
  it('an empty screen has no line', () => {
    expect(busyLineRow(screen(['', '', '']))).toBe(-1);
  });
});

describe('busyStopped: the turn was interrupted', () => {
  it('the note stands on the row of the turn line', () => {
    expect(busyStopped(screen(['text', '■ Conversation interrupted - tell the model what to do', '']), 1)).toBe(true);
  });
  it('a note wrapped over several rows starts above and reaches the row', () => {
    const s = screen(['text', '■ Conversation interrupted - tell the', 'model what to do', 'differently', '']);
    expect(busyStopped(s, 3)).toBe(true);
  });
  it('an old note far above the row does not count', () => {
    const s = screen(['■ Conversation interrupted - tell the model', '', 'a', 'b', 'c', 'd', 'e', 'f']);
    expect(busyStopped(s, 7)).toBe(false);
  });
  it('a note that ends above the row does not count', () => {
    const s = screen(['■ Conversation interrupted - tell the model', '', '', 'text']);
    expect(busyStopped(s, 3)).toBe(false);
  });
  it('no row of the turn line known: false', () => {
    expect(busyStopped(screen(['■ Conversation interrupted']), -1)).toBe(false);
  });
});

describe('menuShown: the menu of Codex before a conversation', () => {
  it('an item under the cursor, another item and the hint', () => {
    expect(menuShown(screen(['Choose', '› 1. Yes', '  2. No', '', 'Press enter to continue']))).toBe(true);
    expect(menuShown(screen(['› 1. Yes', '  2. No', 'enter to confirm']))).toBe(true);
  });
  it('one of the three is missing: no menu', () => {
    expect(menuShown(screen(['› 1. Yes', '  2. No']))).toBe(false);
    expect(menuShown(screen(['  1. Yes', '  2. No', 'press enter']))).toBe(false);
    expect(menuShown(screen(['› 1. Yes', 'press enter']))).toBe(false);
  });
  it('a numbered list in an answer is not a menu', () => {
    expect(menuShown(screen(['1. first', '2. second', 'then press the button']))).toBe(false);
  });
});

describe('busyStep: "working" and "done" by the turn line', () => {
  const T = 1_000_000;
  const base: BusyInput = {
    state: 'done',
    on: false,
    now: T,
    busyOn: 0,
    busyOff: 0,
    busySeen: false,
    dataAt: 0,
    settleUntil: 0,
    stopped: () => false,
  };
  const step = (o: Partial<BusyInput>) => busyStep({ ...base, ...o });

  it('the line has just appeared: remember since when, look again when a second has passed', () => {
    expect(step({ on: true })).toEqual({ busyOn: T, busyOff: 0, seen: false, set: '', wait: 1000 });
  });
  it('the line is seen for a second: working', () => {
    expect(step({ on: true, busyOn: T - 1000 })).toMatchObject({ set: 'working', wait: -1, busyOn: T - 1000 });
    expect(step({ on: true, busyOn: T - 999 })).toMatchObject({ set: '', wait: 50 });
  });
  it('a tab with no state becomes working the same way', () => {
    expect(step({ state: '', on: true, busyOn: T - 1000 }).set).toBe('working');
  });
  it('the quiet window after an answer or OSC 9 holds "working" back', () => {
    expect(step({ on: true, busyOn: T - 5000, settleUntil: T + 700 })).toMatchObject({ set: '', wait: 700 });
    expect(step({ on: true, busyOn: T - 5000, settleUntil: T }).set).toBe('working');
  });
  it('"waiting" is not changed by the line', () => {
    expect(step({ state: 'waiting', on: true, busyOn: T - 5000 })).toMatchObject({ set: '', wait: -1 });
    expect(step({ state: 'waiting', on: false, busySeen: true, busyOff: T - 9000 })).toMatchObject({
      set: '',
      wait: -1,
    });
  });
  it('working and the line is on: it was seen in this turn', () => {
    expect(step({ state: 'working', on: true, busyOn: T - 10 })).toMatchObject({ seen: true, set: '', wait: -1 });
  });
  it('working, the line was never seen in this turn: its absence means nothing', () => {
    expect(step({ state: 'working', busyOff: T - 60000, dataAt: T - 60000 })).toMatchObject({ set: '', wait: -1 });
  });
  it('working, the line is gone for 3 s and the output is quiet for 6 s: done', () => {
    expect(step({ state: 'working', busySeen: true, busyOff: T - 3000, dataAt: T - 6000 }).set).toBe('done');
  });
  it('the line is gone but the output still comes: wait for the longer of the two', () => {
    expect(step({ state: 'working', busySeen: true, busyOff: T - 3000, dataAt: T - 1000 })).toMatchObject({
      set: '',
      wait: 5000,
    });
    expect(step({ state: 'working', busySeen: true, busyOff: 0, dataAt: T - 6000 })).toMatchObject({
      busyOff: T,
      set: '',
      wait: 3000,
    });
  });
  it('the "interrupted" note: done at once, and it is asked only when the line is gone after being seen', () => {
    let asked = 0;
    const stopped = () => {
      asked++;
      return true;
    };
    expect(step({ state: 'working', busySeen: true, dataAt: T, stopped }).set).toBe('done');
    expect(asked).toBe(1);
    step({ state: 'working', on: true, stopped });
    step({ state: 'working', busySeen: false, stopped });
    step({ state: 'done', on: true, stopped });
    expect(asked).toBe(1);
  });
  it('the line went away: "since when it is on" is forgotten, and the other way round', () => {
    expect(step({ on: false, busyOn: T - 500 })).toMatchObject({ busyOn: 0, busyOff: T });
    expect(step({ on: true, busyOff: T - 500 })).toMatchObject({ busyOn: T, busyOff: 0 });
  });
});

describe('busyLook: one look at the screen of a Codex tab', () => {
  const NOW = 100_000;
  const MENU = ['Choose', '› 1. Yes', '  2. No', '', 'Press enter to continue'];
  const tabOf = (o: Partial<LookTab> = {}): LookTab => ({
    sid: 'sid-1',
    agent: 'codex',
    stateAgent: 'codex',
    state: '',
    stateBy: '',
    stateAt: '',
    unseen: false,
    workingAt: 0,
    busySeen: false,
    busyOn: 0,
    busyOff: 0,
    settleUntil: 0,
    warmTurn: null,
    menu: false,
    busyRow: -1,
    dataAt: 0,
    ...o,
  });
  const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);
  const states = (s: { actions: readonly any[] }): [string, string][] =>
    s.actions.filter((a) => a._tag === 'Broadcast').map((a) => [a.msg.state, a.msg.by]);

  it('the menu before a conversation: a tab without a state waits, and the look ends there', () => {
    const step = busyLook(tabOf(), screen([...MENU, LINE]), NOW);
    expect(step.patch).toMatchObject({ menu: true, state: 'waiting', stateBy: 'menu' });
    expect(states(step)).toEqual([['waiting', 'menu']]);
    // The turn line under the menu is not read on this look: the row of the line is not taken, no next look.
    expect('busyRow' in step.patch).toBe(false);
    expect(tags(step)).toEqual(['Log', 'Broadcast']);
  });

  it('a menu on the screen of a tab that has a state changes nothing', () => {
    const step = busyLook(tabOf({ state: 'done', stateBy: 'osc9' }), screen(MENU), NOW);
    expect('menu' in step.patch).toBe(false);
    expect(states(step)).toEqual([]);
  });

  it('the menu is gone: the tab that waited by the menu has no state again, and the look goes on to the turn line', () => {
    const step = busyLook(tabOf({ menu: true, state: 'waiting', stateBy: 'menu' }), screen(['', LINE]), NOW);
    expect(step.patch).toMatchObject({ menu: false, state: '', busyRow: 1, busyOn: NOW });
    expect(states(step)).toEqual([['', 'menu']]);
    expect(step.actions.at(-1)).toEqual({ _tag: 'LookBusy', ms: 1000 });
  });

  it('the menu is gone, but the state is no longer "waiting": the state stays', () => {
    const step = busyLook(tabOf({ menu: true, state: 'done', stateBy: 'osc9' }), screen(['text']), NOW);
    expect(step.patch.menu).toBe(false);
    expect(states(step)).toEqual([]);
    expect(step.patch.state).toBeUndefined();
  });

  it('the menu stays on the screen of a waiting tab: nothing is told again', () => {
    const step = busyLook(tabOf({ menu: true, state: 'waiting', stateBy: 'menu' }), screen(MENU), NOW);
    expect(step.actions).toEqual([]);
    expect('menu' in step.patch).toBe(false);
  });

  it('a tab with a state and without a menu does not look for the menu', () => {
    let asked = 0;
    const s = screen(['text']);
    const counted: BusyScreen = { ...s, text: (y) => (asked++, s.text(y)) };
    busyLook(tabOf({ state: 'done' }), counted, NOW);
    const without = asked;
    asked = 0;
    busyLook(tabOf({ state: '' }), counted, NOW);
    expect(asked).toBeGreaterThan(without);
  });

  it('the turn line seen long enough makes "working", and it counts as seen in this turn', () => {
    const step = busyLook(tabOf({ state: 'done', busyOn: NOW - 1000 }), screen(['out', LINE]), NOW);
    expect(states(step)).toEqual([['working', 'screen']]);
    expect(step.patch).toMatchObject({ state: 'working', busySeen: true, busyRow: 1, workingAt: NOW });
  });

  it('a line seen during "working" is remembered; when it is gone long enough and the output is quiet, the turn is done', () => {
    const seen = busyLook(tabOf({ state: 'working', stateBy: 'screen' }), screen([LINE]), NOW);
    expect(seen.patch.busySeen).toBe(true);
    expect(seen.actions).toEqual([]);
    const gone = busyLook(
      tabOf({
        state: 'working',
        stateBy: 'screen',
        busySeen: true,
        busyRow: 0,
        busyOff: NOW - 3000,
        dataAt: NOW - 6000,
      }),
      screen(['done text']),
      NOW,
    );
    expect(states(gone)).toEqual([['done', 'screen']]);
  });

  it('"interrupted" is looked for at the row of the line seen on THIS look', () => {
    // The line was last seen at row 3; the note stands at rows 0–1 only. With the old row it is not "at the line".
    const note = ['■ Conversation interrupted - tell the model what to do differently.', ''];
    const tab = tabOf({
      state: 'working',
      stateBy: 'screen',
      busySeen: true,
      busyRow: 0,
      busyOff: NOW - 10,
      dataAt: NOW,
    });
    expect(states(busyLook(tab, screen(note), NOW))).toEqual([['done', 'screen']]);
    expect(states(busyLook({ ...tab, busyRow: 9 }, screen(note), NOW))).toEqual([]);
  });
});
