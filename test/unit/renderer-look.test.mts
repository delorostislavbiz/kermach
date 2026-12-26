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
import { LEGACY_SIDE, recorded } from './legacy-record.mts';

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

// <html> as theme.js wrote it for five looks, each kept with its input: a later change of a theme does not touch the record.
describe('renderer/next: the look against the record of theme.js', () => {
  const record = recorded('look');
  const KEPT = ['Termius Dark', 'kermach light', 'glass dark', 'scheme termius-dark', 'scheme github-light-default'];
  const POOR = {
    'only the input and the raised': { bg: '#000000', input: '#111111', raised: '#222222' },
    'only the menu': { menu: '#333333' },
  };
  const NAMES = [...KEPT, ...Object.keys(POOR)];
  type Shown = ReturnType<ReturnType<typeof fakeRoot>['shown']>;
  it(`${LEGACY_SIDE}: the record is <html> after theme.js`, () => {
    const old = legacyPage();
    const all = LOOKS.filter(([name]) => KEPT.includes(name)).map(([name, look]) => {
      const kept = look && { ...look, list: [], terminal: { foreground: look.terminal.foreground } };
      // From a look with other names of variables: what this one does not set is gone.
      old.set({ look: LOOKS[1]![1] });
      old.set({ look: kept });
      return [name, { look: kept, html: old.root.shown() }] as const;
    });
    // Two looks with next to no colours. divergence: D-038 — "needs an answer" is then the base colour of the new page.
    for (const [name, window] of Object.entries(POOR)) {
      const look = { id: 'x', kind: 'dark', ui: 'deck', terminal: {}, vars: {}, window };
      old.set({ look: LOOKS[1]![1] });
      old.set({ look });
      const html = plain(old.root.shown());
      all.push([name, { look, html: { ...html, vars: { ...html.vars, '--need': NEED, '--need-rgb': '236,168,85' } } }]);
    }
    record.legacy(Object.fromEntries(all));
  });
  it('S1: the recorded <html> on each recorded look, after each other one', () => {
    expect(record.keys()).toEqual(NAMES);
    const root = fakeRoot();
    const write = lookWriter(root.el as unknown as HTMLElement);
    for (const from of NAMES)
      for (const to of NAMES) {
        for (const name of [from, to]) write(record.get<{ look: any }>(name).look);
        expect(root.shown(), `${from} -> ${to}`).toEqual(record.get<{ html: Shown }>(to).html);
      }
  });
});

describe('renderer/next: the terminal states against the record of states.js', () => {
  const record = recorded('states');
  const COUNTS = [0, 1, 2, 5, 11, 21, 22];
  const LANGS = ['en', 'uk', 'de', 'ru'];
  /** A dictionary whose every text is its own key: the words are held by their keys, not by a translation. */
  const keysOf = (lang: string) => {
    const { dict } = langOf(lang);
    return { lang, dict: Object.fromEntries(Object.keys(dict).map((k) => [k, k])) };
  };
  it(`${LEGACY_SIDE}: the record is the table of states.js`, () => {
    const old = legacyPage();
    const names = Object.keys(old.States.STATES);
    const colors = LOOKS.map(([name, look]) => {
      const roles = ['ok', 'accent', 'warn', 'danger', 'muted'];
      const window = look && Object.fromEntries(roles.map((r) => [r, look.window[r]]));
      old.set({ look: look && { ...look, window } });
      return [name, { window, colors: names.map((s) => old.States.STATES[s].color) }] as const;
    });
    old.set({ look: null, dict: keysOf('en') });
    const words = names.map((s) => [s, old.States.STATES[s].words] as const);
    const drawings = names.map((s) => [s, old.States.STATES[s].g] as const);
    const forms = LANGS.map((lang) => {
      old.set({ dict: langOf(lang) });
      return [lang, COUNTS.map((n) => old.I18n.form(n))] as const;
    });
    record.legacy({
      order: old.States.ORDER,
      words: Object.fromEntries(words),
      forms: Object.fromEntries(forms),
      drawings: Object.fromEntries(drawings),
      colors: Object.fromEntries(colors),
    });
  });
  const names = Object.keys(STATES) as StateName[];
  it('S5: the order, the words of 1, 2 and 5 terminals, and their form for a count in each language', () => {
    record.same('order', ORDER);
    const words = record.get<Record<string, string[]>>('words');
    const forms = record.get<Record<string, number[]>>('forms');
    expect(names).toEqual(Object.keys(words));
    for (const lang of LANGS) {
      const tr = translator(keysOf(lang));
      for (const s of names) {
        expect(stateWord(tr, s), `${lang}, ${s}`).toBe(words[s]![0]);
        COUNTS.forEach((n, i) => expect(stateWord(tr, s, n), `${lang}, ${s}, ${n}`).toBe(words[s]![forms[lang]![i]!]));
      }
    }
  });
  it('S5: the drawings without a theme, and the colours by the roles of each theme', () => {
    const drawn = names.map((s) => [s, STATES[s].svg.replaceAll('{c}', stateColor(null, s))]);
    record.same('drawings', Object.fromEntries(drawn));
    const themes = Object.entries(record.get<Record<string, { window: any; colors: string[] }>>('colors'));
    expect(themes.length).toBeGreaterThan(10);
    for (const [name, { window, colors }] of themes)
      expect(
        names.map((s) => stateColor(window && ({ window } as any), s)),
        name,
      ).toEqual(colors);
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
