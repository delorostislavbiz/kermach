// No row of the list of tabs jumps under the hand (renderer/next/src/project/tab-places.ts, plan 1.5.0 §4.3 point 5).
import { describe, expect, it } from 'vite-plus/test';
import { HOLD_MS, type PlacedTab, type Places, settle } from '../../renderer/next/src/project/tab-places.ts';

const tab = (sid: string, state: string, more: Partial<PlacedTab> = {}): PlacedTab => ({ sid, state, ...more });
const at = (now: number, more: { open?: string; stillUntil?: number } = {}) => ({
  now,
  open: '',
  stillUntil: 0,
  ...more,
});
const groups = (p: Places) => Object.fromEntries(Object.entries(p).map(([sid, x]) => [sid, x.group]));

describe('the places of the rows', () => {
  it('a new tab stands at once where it belongs; one that is gone has no place', () => {
    const first = settle({}, [tab('a', 'working'), tab('b', 'waiting'), tab('c', '')], at(0));
    expect(groups(first.places)).toEqual({ a: 'work', b: 'you', c: 'quiet' });
    expect(first.again).toBe(0);
    expect(groups(settle(first.places, [tab('b', 'waiting')], at(1)).places)).toEqual({ b: 'you' });
  });

  it('to "Waiting for you" at once, to another group after the state has held for a second', () => {
    const { places } = settle({}, [tab('a', 'working')], at(0));
    expect(groups(settle(places, [tab('a', 'waiting')], at(1)).places)).toEqual({ a: 'you' });
    const held = settle(places, [tab('a', 'done')], at(100));
    expect(groups(held.places)).toEqual({ a: 'work' });
    expect(held.again).toBe(HOLD_MS);
    const soon = settle(held.places, [tab('a', 'done')], at(700));
    expect([groups(soon.places), soon.again]).toEqual([{ a: 'work' }, 400]);
    expect(groups(settle(soon.places, [tab('a', 'done')], at(1100)).places)).toEqual({ a: 'quiet' });
  });

  it('a state that did not hold moves nothing, and the next one is counted anew', () => {
    const { places } = settle({}, [tab('a', 'working')], at(0));
    const off = settle(places, [tab('a', 'done')], at(100)).places;
    const back = settle(off, [tab('a', 'working')], at(600));
    expect(back).toEqual({ places: { a: { group: 'work', state: 'working' } }, again: 0 });
    expect(settle(back.places, [tab('a', 'done')], at(1200)).again).toBe(HOLD_MS);
  });

  it('while the pointer moves over the list nothing moves, not to "Waiting for you" either', () => {
    const { places } = settle({}, [tab('a', 'working')], at(0));
    const still = settle(places, [tab('a', 'waiting')], at(100, { stillUntil: 1500 }));
    expect([groups(still.places), still.again]).toEqual([{ a: 'work' }, 1400]);
    expect(groups(settle(still.places, [tab('a', 'waiting')], at(1500, { stillUntil: 1500 })).places)).toEqual({
      a: 'you',
    });
  });

  it('the open tab does not move because it was looked at, only when its state changes or another one is opened', () => {
    const asks = tab('a', 'done', { asks: true, unseen: true });
    const { places } = settle({}, [asks], at(0));
    expect(groups(places)).toEqual({ a: 'you' });
    const seen = tab('a', 'done', { asks: true });
    const looked = settle(places, [seen], at(5000, { open: 'a' }));
    expect([groups(looked.places), looked.again]).toEqual([{ a: 'you' }, 0]);
    // Its state changes: after a second it goes.
    const works = settle(looked.places, [tab('a', 'working')], at(6000, { open: 'a' }));
    expect(works.again).toBe(HOLD_MS);
    expect(groups(settle(works.places, [tab('a', 'working')], at(7000, { open: 'a' })).places)).toEqual({ a: 'work' });
    // Another tab is opened: it goes to "Quiet" after a second too.
    const left = settle(looked.places, [seen], at(8000, { open: 'b' }));
    expect(left.again).toBe(HOLD_MS);
    expect(groups(settle(left.places, [seen], at(9000, { open: 'b' })).places)).toEqual({ a: 'quiet' });
    // The person comes back within that second: it stays.
    expect(settle(left.places, [seen], at(8500, { open: 'a' }))).toEqual({ places: looked.places, again: 0 });
  });
});
