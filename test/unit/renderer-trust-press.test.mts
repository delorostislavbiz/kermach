// What counts as "Trust" (docs/divergence-register.md D-106), one rule in the two places that draw the question: the windows of
// renderer/next (shared/trust-press.ts) and the window of the automations (plugins/automations/trust-press.js). And the way of the
// answer to main: no code of the page meets it (adapter/call.ts).
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { KermachBridge } from '../../contract/bridge.ts';
import { callRaw, claim } from '../../renderer/next/src/adapter/call.ts';
import { trustPress as ofThePages } from '../../renderer/next/src/shared/trust-press.ts';

const require = createRequire(import.meta.url);
const { trustPress: ofTheAutomations, besidePress } = require('../../plugins/automations/trust-press.js') as {
  trustPress: typeof ofThePages;
  besidePress: typeof ofThePages;
};

type Ev = { type: string; isTrusted: boolean; repeat?: boolean; key?: string; timeStamp: number; target: unknown };

/** The button of a question, or the page beside it, that is shown now. */
const shownIn = (press: typeof ofThePages) => {
  const heard = new Map<string, Set<(ev: Ev) => void>>();
  const hears = {
    addEventListener: (type: string, fn: (ev: Ev) => void) =>
      void heard.set(type, (heard.get(type) ?? new Set()).add(fn)),
    removeEventListener: (type: string, fn: (ev: Ev) => void) => void heard.get(type)?.delete(fn),
  };
  const other = {};
  const inside = {};
  const page = { ...hears, defaultView: hears };
  const node = {
    ...hears,
    ownerDocument: page,
    disabled: false,
    contains: (x: unknown) => x === node || x === inside,
  };
  let said = 0;
  const off = press(node as never, () => said++);
  const does = (type: string, more: Partial<Ev> = {}) => {
    const ev = { type, isTrusted: true, timeStamp: performance.now(), target: node, ...more };
    heard.get(type)?.forEach((fn) => fn(ev));
  };
  return { node, other, inside, does, off, said: () => said, left: () => [...heard.values()].some((s) => s.size) };
};

for (const [where, trustPress] of [
  ['the windows of renderer/next', ofThePages],
  ['the window of the automations', ofTheAutomations],
] as const)
  describe(`"Trust" in ${where}`, () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
    afterEach(() => void vi.useRealTimers());

    const shown = () => shownIn(trustPress);
    const wait = (ms: number) => vi.advanceTimersByTime(ms);

    it('does nothing in the first second, and is seen to do nothing', () => {
      const b = shown();
      expect(b.node.disabled).toBe(true);
      for (const ms of [0, 60, 440, 499]) {
        wait(ms);
        b.does('mousedown');
        b.does('click');
      }
      expect([b.said(), b.node.disabled]).toEqual([0, true]);
      wait(1);
      expect(b.node.disabled).toBe(false);
      b.does('mousedown');
      b.does('click');
      expect(b.said()).toBe(1);
    });

    it('takes a press that has begun on it after the second, by the mouse, Enter and Space', () => {
      for (const [type, more] of [
        ['mousedown', {}],
        ['keydown', { key: 'Enter' }],
        ['keydown', { key: ' ' }],
      ] as const) {
        const b = shown();
        wait(1000);
        b.does(type, more);
        b.does('click');
        expect(b.said()).toBe(1);
      }
    });

    it('does not take a press that has begun earlier, elsewhere, or is a key that is held', () => {
      const b = shown();
      wait(990);
      b.does('mousedown');
      wait(100);
      b.does('click');
      // The page was busy: the press waited in the queue, and its own time is of the first second.
      b.does('mousedown', { timeStamp: performance.now() - 200 });
      b.does('click');
      b.does('mousedown', { target: b.other });
      b.does('click');
      b.does('keydown', { key: 'Enter', target: b.other });
      b.does('click');
      b.does('keydown', { key: 'Enter', repeat: true });
      b.does('click');
      b.does('keydown', { key: 'x' });
      b.does('click');
      expect(b.said()).toBe(0);
      // A press that was let go beside the button is no beginning of the next one.
      b.does('mousedown');
      b.does('keydown', { key: 'Enter', repeat: true });
      b.does('click');
      expect(b.said()).toBe(0);
    });

    it('does not take what a script makes', () => {
      const b = shown();
      wait(1000);
      b.does('click', { isTrusted: false });
      b.does('mousedown', { isTrusted: false });
      b.does('click');
      b.does('mousedown');
      b.does('click', { isTrusted: false });
      expect(b.said()).toBe(0);
    });

    it('the second begins again when the window gets the focus, and without it the button is off', () => {
      const b = shown();
      wait(1500);
      expect(b.node.disabled).toBe(false);
      b.does('blur');
      expect(b.node.disabled).toBe(true);
      wait(3000);
      b.does('mousedown');
      b.does('click');
      // The press that brings the window forward, and what comes in the second after it.
      b.does('focus');
      for (const ms of [0, 400, 599]) {
        wait(ms);
        b.does('mousedown');
        b.does('click');
      }
      expect([b.said(), b.node.disabled]).toEqual([0, true]);
      wait(1);
      expect(b.node.disabled).toBe(false);
      b.does('mousedown');
      b.does('click');
      expect(b.said()).toBe(1);
    });

    it('a press that has begun before the window lost the focus is none', () => {
      const b = shown();
      wait(1000);
      b.does('mousedown');
      b.does('blur');
      b.does('focus');
      b.does('click');
      expect(b.said()).toBe(0);
      b.off();
      wait(2000);
      expect(b.node.disabled).toBe(true);
    });

    it('one press is one answer, and nothing is heard after the question has gone', () => {
      const b = shown();
      wait(1000);
      b.does('mousedown');
      b.does('click');
      b.does('click');
      expect(b.said()).toBe(1);
      b.off();
      expect(b.left()).toBe(false);
      const gone = shown();
      gone.off();
      wait(2000);
      expect(gone.node.disabled).toBe(true);
    });
  });

describe('a press beside the question of the automations, which means "Not now"', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => void vi.useRealTimers());
  const wait = (ms: number) => vi.advanceTimersByTime(ms);

  it('counts when it has begun there after the first second', () => {
    const b = shownIn(besidePress);
    // The second half of a double click on what was there before.
    wait(150);
    b.does('mousedown');
    b.does('click');
    wait(849);
    b.does('mousedown');
    wait(100);
    b.does('click');
    expect(b.said()).toBe(0);
    b.does('mousedown');
    b.does('click');
    expect(b.said()).toBe(1);
  });

  it('does not count when it has begun in the question or ends there, or is a key', () => {
    const b = shownIn(besidePress);
    wait(1000);
    b.does('mousedown', { target: b.inside });
    b.does('click');
    b.does('mousedown');
    b.does('click', { target: b.inside });
    b.does('keydown', { key: 'Enter' });
    b.does('click');
    b.does('keydown', { key: 'Enter', target: b.inside });
    b.does('click', { target: b.inside });
    expect(b.said()).toBe(0);
    b.off();
    expect(b.left()).toBe(false);
  });

  it('the second begins again with the focus of the window', () => {
    const b = shownIn(besidePress);
    wait(2000);
    b.does('blur');
    b.does('focus');
    b.does('mousedown');
    b.does('click');
    expect(b.said()).toBe(0);
    wait(1000);
    b.does('mousedown');
    b.does('click');
    expect(b.said()).toBe(1);
  });
});

describe('the way of the answer to main', () => {
  it('what the page has put in the place of the built-in methods does not get the function', async () => {
    const said: unknown[][] = [];
    const answer = async (...a: unknown[]) => (said.push(a), { st: 'yes', project: 'C:\\x', top: '' });
    const own = { look: async () => ({ st: 'ask', project: 'C:\\x', top: '' }), answer };
    const bridge = { trust: { claim: () => own } } as unknown as KermachBridge;
    claim(bridge);
    const met: string[] = [];
    const isIt = (x: unknown): boolean =>
      x === answer || x === own || (typeof x === 'object' && x !== null && 'trust' in x && x !== bridge);
    const backs: (() => void)[] = [];
    const put = (of: object, name: PropertyKey) => {
      const had = Object.getOwnPropertyDescriptor(of, name)!;
      const real = had.value as (...a: unknown[]) => unknown;
      const apply = Reflect.apply;
      let busy = false;
      Object.defineProperty(of, name, {
        ...had,
        value(this: unknown, ...a: unknown[]) {
          const r = apply(real, this, a);
          if (!busy) {
            busy = true;
            if (isIt(this) || isIt(r)) met[met.length] = String(name);
            for (let i = 0; i < a.length; i++) if (isIt(a[i])) met[met.length] = String(name);
            busy = false;
          }
          return r;
        },
      });
      backs.push(() => Object.defineProperty(of, name, had));
    };
    let done: Promise<unknown>;
    try {
      for (const name of ['get', 'has', 'set']) put(WeakMap.prototype, name);
      for (const name of ['get', 'has', 'set']) put(Map.prototype, name);
      for (const name of ['slice', 'map', 'at', Symbol.iterator]) put(Array.prototype, name);
      for (const name of ['call', 'apply', 'bind']) put(Function.prototype, name);
      done = callRaw(bridge, 'trust:answer', ['q1', true]);
    } finally {
      for (const back of backs.reverse()) back();
    }
    expect(await done).toMatchObject({ st: 'yes' });
    expect(said).toEqual([['q1', true]]);
    expect(met).toEqual([]);
  });
});
