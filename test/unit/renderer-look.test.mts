// The look of the new pages against renderer/theme.js (docs/renderer-inventory.md S1, S5): on every look of main, and on
// every change from one to another, <html> gets the same variables, attributes and color-scheme.
import { describe, expect, it } from 'vite-plus/test';
import { NEED, lookWriter } from '../../renderer/next/src/shared/look.ts';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import {
  ORDER,
  STATES,
  isState,
  stateColor,
  stateWord,
  type StateName,
} from '../../renderer/next/src/shared/states.ts';
import { LOOKS, fakeRoot, langOf, legacyPage, plain } from './legacy-page.mts';

describe('renderer/next: the look', () => {
  it('S1: the same <html> as theme.js on every look and after every change', () => {
    expect(LOOKS.length).toBeGreaterThan(10);
    const old = legacyPage();
    const root = fakeRoot();
    const write = lookWriter(root.el as unknown as HTMLElement);
    // Each look after each other one: what a look does not set must be gone.
    for (const [from, a] of LOOKS)
      for (const [to, b] of LOOKS) {
        for (const look of [a, b]) {
          old.set({ look });
          write(look);
        }
        expect(root.shown(), `${from} -> ${to}`).toEqual(plain(old.root.shown()));
      }
  });
  it('S1: a look without a colour takes the fallback, or loses the variable', () => {
    const old = legacyPage();
    const root = fakeRoot();
    const write = lookWriter(root.el as unknown as HTMLElement);
    for (const window of [{ bg: '#000000', input: '#111111', raised: '#222222' }, { menu: '#333333' }, {}]) {
      const look: any = { id: 'x', kind: 'dark', ui: 'deck', terminal: {}, vars: {}, window };
      old.set({ look });
      write(look);
      // divergence: D-038 — without `warn` the new page has the base colour of "needs an answer"; theme.js leaves the
      // one it had.
      const want = plain(old.root.shown());
      expect(root.shown()).toEqual({ ...want, vars: { ...want.vars, '--need': NEED, '--need-rgb': '236,168,85' } });
    }
  });
});

describe('renderer/next: the terminal states', () => {
  it('S5: the same states, order, colours, drawings and words as states.js', () => {
    const old = legacyPage();
    expect(Object.keys(STATES)).toEqual(Object.keys(old.States.STATES));
    expect([...ORDER]).toEqual(plain(old.States.ORDER));
    for (const [name, look] of LOOKS) {
      old.set({ look });
      for (const s of Object.keys(STATES) as StateName[]) {
        const was = old.States.STATES[s];
        expect(stateColor(look, s), `${name}, ${s}`).toBe(was.color);
        expect(STATES[s].svg.replaceAll('{c}', stateColor(look, s))).toBe(was.g);
      }
    }
    for (const lang of ['en', 'uk', 'de', 'ru']) {
      const value = langOf(lang);
      old.set({ dict: value });
      const tr = translator(value);
      for (const s of Object.keys(STATES) as StateName[]) {
        const was = old.States.STATES[s];
        expect(stateWord(tr, s), `${lang}, ${s}`).toBe(was.word);
        for (const n of [0, 1, 2, 5, 11, 21, 22])
          expect(stateWord(tr, s, n), `${lang}, ${s}, ${n}`).toBe(was.words[old.I18n.form(n)]);
      }
    }
  });
  it('S5: the English of the code is the entry of en.json', () => {
    const en = langOf('en').dict;
    for (const s of Object.values(STATES)) for (const w of s.words) expect(w.en, w.key).toBe(en[w.key]);
    expect(isState('waiting') && !isState('toString')).toBe(true);
  });
});
