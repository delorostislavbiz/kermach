// The look of the new pages against renderer/theme.js (docs/renderer-inventory.md S1, S5): on every look of main, and on
// every change from one to another, <html> gets the same variables, attributes and color-scheme.
import fs from 'node:fs';
import path from 'node:path';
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
import { recorded } from './legacy-record.mts';

describe('renderer/next: the look', () => {
  it('S1: the same <html> as theme.js on every look and after every change', () => {
    expect(LOOKS).toHaveLength(3);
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

// <html> as theme.js wrote it for four looks, each kept with its input: a later change of a theme does not touch the record.
describe('renderer/next: the look against the record of theme.js', () => {
  const record = recorded('look');
  const KEPT = ['Termius Dark', 'kermach light'];
  const POOR = {
    'only the input and the raised': { bg: '#000000', input: '#111111', raised: '#222222' },
    'only the menu': { menu: '#333333' },
  };
  const NAMES = [...KEPT, ...Object.keys(POOR)];
  type Shown = ReturnType<ReturnType<typeof fakeRoot>['shown']>;
  it('the record is <html> after theme.js', () => {
    const old = legacyPage();
    const all = LOOKS.filter(([name]) => KEPT.includes(name)).map(([name, look]) => {
      const kept = look && { ...look, list: [], terminal: { foreground: look.terminal.foreground } };
      // From a look with other names of variables: what this one does not set is gone.
      old.set({ look: LOOKS[2]![1] });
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
    record.sameAll(Object.fromEntries(all));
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
  it('S5: the colours by the roles of each theme', () => {
    const themes = Object.entries(record.get<Record<string, { window: any; colors: string[] }>>('colors'));
    expect(themes.map(([name]) => name)).toEqual(LOOKS.map(([name]) => name));
    for (const [name, { window, colors }] of themes)
      expect(
        names.map((s) => stateColor(window && ({ window } as any), s)),
        name,
      ).toEqual(colors);
  });
});

describe('renderer/next: the terminal states', () => {
  it('a state is known by its shape, without the colour; only the ring of "working" turns', () => {
    const shapes = Object.entries(STATES).map(([name, s]) => [name, s.svg] as const);
    // A tab that did not start has the octagon of an error: its words say the difference.
    expect(new Set(shapes.map(([, svg]) => svg)).size).toBe(shapes.length - 1);
    expect(STATES.failed.svg).toBe(STATES.error.svg);
    for (const [name, svg] of shapes) {
      expect(svg, name).toContain('{c}');
      expect(svg, name).not.toMatch(/#[0-9a-f]{3}/i);
      expect(svg.includes('k-turn'), name).toBe(name === 'working');
    }
  });
  it('the ring stands still in a hidden window and with reduced motion', () => {
    const css = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'renderer', 'ui-kermach.css'), 'utf8');
    expect(css).toMatch(/html\.k-hidden :is\([^)]*\.k-turn[^)]*\) \{ animation-play-state: paused; \}/);
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/:is\([^)]*\.k-turn[^)]*\) \{ animation: none; \}/);
  });
  it('S5: the English of the code is the entry of en.json', () => {
    const en = langOf('en').dict;
    for (const s of Object.values(STATES)) for (const w of s.words) expect(w.en, w.key).toBe(en[w.key]);
    expect(isState('waiting') && !isState('toString')).toBe(true);
  });
});

describe('the style sheets', () => {
  // The browser writes the style of a picture drawn by effect/ui with a space ("border-radius: 22%"); a string of icons.js has none.
  it('a rule that looks at the text of a style knows it with a space and without', () => {
    const css = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'renderer', 'ui-kermach.css'), 'utf8');
    const parts = [...css.matchAll(/style\*="([^"]+)"/g)].map((m) => m[1] as string);
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      const tight = part.replace(': ', ':');
      expect(parts, part).toEqual(expect.arrayContaining([tight, tight.replace(':', ': ')]));
    }
  });
});
