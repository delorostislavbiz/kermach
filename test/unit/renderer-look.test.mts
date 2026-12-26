// The look of the new pages against renderer/theme.js (docs/renderer-inventory.md S1, S5): on every look of main, and on
// every change from one to another, <html> gets the same variables, attributes and color-scheme.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import * as uiThemes from '../../main/ui-themes.ts';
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
  it('the record is <html> after theme.js', () => {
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
  it('S5: the English of the code is the entry of en.json', () => {
    const en = langOf('en').dict;
    for (const s of Object.values(STATES)) for (const w of s.words) expect(w.en, w.key).toBe(en[w.key]);
    expect(isState('waiting') && !isState('toString')).toBe(true);
  });
});

// The corners of Kermach and Termius Dark are straight by one variable: a radius is written var(--corner, <the round one>),
// so one deleted line brings all of them back. The sizes probe sees only the screens it opens; this reads the sources of
// the windows and of the common parts. The panels, pages and windows of the plugins are not read here.
describe('renderer: the corners of Kermach and Termius Dark', () => {
  const ROOT = path.join(import.meta.dirname, '..', '..');
  const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const SHARED = 'renderer/next/src/shared';
  const PROJECT = 'renderer/next/src/project';
  /** The plain numbers that each file may have, in their order. */
  const PLAIN: Record<string, string[]> = {
    'renderer/ui.css': [],
    // a switch and its knob
    'renderer/ui-kermach.css': ['10px', '8px'],
    // the ring of "working" when nothing may move; the dots of a part and of the current tab
    'renderer/ui-kermach-project.css': ['3px', '4px', '4px'],
    // the dots "new", "waits" and of a state
    'renderer/ui-kermach-projects.css': ['3px', '3px', '3px'],
    'renderer/next/src/projects/page.css': ['3px'],
    'renderer/next/src/projects/parts.ts': ['8px'], // a bubble with a count
    'renderer/next/projects.html': [],
    'renderer/next/workbench.html': [],
    [`${SHARED}/css/dialogs.css`]: [],
    [`${SHARED}/css/new-project.css`]: [],
    [`${SHARED}/settings/section.ts`]: [],
    [`${PROJECT}/page.css`]: [],
    [`${PROJECT}/header.ts`]: ['3px'], // the dot "new"
    [`${PROJECT}/keys.ts`]: [],
    [`${PROJECT}/right-view.ts`]: ['8px'], // a bubble with a count
    [`${PROJECT}/tabrow.ts`]: ['8px'], // a bubble with a count
    'renderer/next/src/terminal/image-card.ts': [],
    // Pictures carry their radius in their own style attribute: a rule of ui-kermach.css overrides these (the next test).
    [`${SHARED}/globals.ts`]: ['22%'],
    [`${SHARED}/icons.ts`]: ['22%'],
    'renderer/icons.js': ['22%'],
    [`${SHARED}/agent-logos-data.ts`]: Array.from({ length: 13 }, () => '2px'),
  };
  const plain = (file: string) => {
    let text = read(file);
    // An attribute selector may name a radius without setting one.
    if (file.endsWith('.css')) text = text.replace(/\[[^\]\n]*\]/g, '[]');
    return [...text.matchAll(/(?:border(?:-[a-z]+)*-radius|borderRadius)\s*:\s*'?([^;'"}`]+)/g)]
      .map((m) => m[1]!.trim())
      .filter((v) => !/^(0(px)?|50%)$|^var\(--(corner, |r-)/.test(v));
  };

  it('every radius of these files reads --corner, but what stays round', () => {
    for (const [file, round] of Object.entries(PLAIN)) expect(plain(file), file).toEqual(round);
  });

  it('a picture with a radius of its own is straight by a rule that reads --corner', () => {
    const css = read('renderer/ui-kermach.css');
    for (const radius of ['22%', '2px'])
      expect(css).toContain(
        `img[style*="border-radius:${radius}"] { border-radius: var(--corner, ${radius}) !important; }`,
      );
  });

  it('--corner is set in one line, and the radii of the themes read it', () => {
    const set = Object.keys(PLAIN)
      .concat('main/ui-themes.ts')
      .flatMap((file) => {
        const code = read(file).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
        return [...code.matchAll(/--corner['"]?\s*:\s*[^;,}]+/g)].map((m) => `${file}: ${m[0].trim()}`);
      });
    expect(set).toEqual(['renderer/ui-kermach.css: --corner: 0px']);
    const css = read('renderer/ui-kermach.css');
    for (const ui of ['kermach', 'termius'])
      for (const name of ['--r-sm', '--r-md', '--r-lg'])
        // Without --corner the sheet gives what the program sets itself.
        expect(css, `${ui} ${name}`).toContain(`${name}: var(--corner, ${uiThemes.shape(ui)[name]}) !important;`);
  });
});
