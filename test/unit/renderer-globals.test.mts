// What the plugins see on a new page, against renderer/i18n.js, theme.js and icons.js, which the plugins' own windows load
// (docs/renderer-design.md §6.3): window.I18n, Theme, Icons.
import { describe, expect, it } from 'vite-plus/test';
import { AtomRegistry } from 'effect/reactivity';
import { legacyI18n, legacyIcons, legacyTheme } from '../../renderer/next/src/shared/globals.ts';
import { langAtom } from '../../renderer/next/src/shared/i18n.ts';
import { lookAtom } from '../../renderer/next/src/shared/look.ts';
import { LOOKS, langOf, legacyPage, plain } from './legacy-page.mts';
import { recorded } from './legacy-record.mts';

const FORMS = ['{n} вкладка', '{n} вкладки', '{n} вкладок'];
const FORM_KEY = Object.entries(langOf('uk').dict).find(([, v]) => Array.isArray(v))?.[0] as string;

describe('renderer/next: the page surface of the plugins', () => {
  it('I18n: the same texts, forms, code and notices in the languages that have a dictionary on both', () => {
    const old = legacyPage();
    const registry = AtomRegistry.make();
    const now = legacyI18n(registry);
    const told = { old: 0, now: 0 };
    old.I18n.onChange(() => (told.old += 1));
    now.onChange(() => {
      throw new Error('a plugin of its own');
    });
    const off = now.onChange(() => (told.now += 1));
    // main gives a plugin's own window null for Russian, the new page ru.json (D-037).
    for (const lang of ['uk', 'en', 'ru', 'de', 'uk']) {
      old.set({ dict: lang === 'ru' ? null : langOf(lang) });
      registry.set(langAtom, langOf(lang));
      expect(now.lang(), lang).toBe(old.I18n.lang());
      expect(told.now, lang).toBe(told.old);
      const vars = { n: 1 };
      for (const key of lang === 'ru' ? ['no.such'] : ['projects.kermachProekty', 'no.such', FORM_KEY])
        expect(now.t(key, 'from the call {n} {x}', vars), key).toBe(old.I18n.t(key, 'from the call {n} {x}', vars));
      for (const n of [0, 1, 2, 5, 11, 21, 22, 1.5, -1]) {
        expect(now.form(n)).toBe(old.I18n.form(n));
        if (lang !== 'ru')
          expect(now.n(FORM_KEY, n, FORMS, { name: 'A' }), `${lang} ${n}`).toBe(
            old.I18n.n(FORM_KEY, n, FORMS, { name: 'A' }),
          );
      }
    }
    expect(told.now).toBeGreaterThan(3);
    const was = told.now;
    off();
    registry.set(langAtom, langOf('de'));
    expect(told.now).toBe(was);
  });
  // The texts of the window parts are English in the code, so Russian is a dictionary like the others.
  it('I18n: Russian comes from its dictionary, no dictionary is English (divergence: D-093)', () => {
    const registry = AtomRegistry.make();
    const now = legacyI18n(registry);
    let told = 0;
    now.onChange(() => (told += 1));
    const forms = (key: string) => [1, 2, 5, 21].map((n) => now.n(key, n, ['{n} tab', '{n} tabs (few)', '{n} tabs']));

    registry.set(langAtom, { lang: 'ru', dict: { a: 'слово {n}', f: ['{n} вкладка', '{n} вкладки', '{n} вкладок'] } });
    expect(told).toBe(1);
    // The code stays '' for Russian: the parts hand it to main, for the language of a new board and of the scene.
    expect([now.lang(), now.t('a', 'word {n}', { n: 1 }), now.form(21)]).toEqual(['', 'слово 1', 0]);
    expect(forms('f')).toEqual(['1 вкладка', '2 вкладки', '5 вкладок', '21 вкладка']);
    // A key the dictionary has not: the English of the call, by the English rule.
    expect(now.t('no.such', 'word')).toBe('word');
    expect(forms('no.such')).toEqual(['1 tab', '2 tabs', '5 tabs', '21 tabs']);

    registry.set(langAtom, null);
    expect(told).toBe(2);
    expect([now.lang(), now.t('a', 'word {n}', { n: 1 }), now.form(21)]).toEqual(['en', 'word 1', 2]);
    expect(forms('f')).toEqual(['1 tab', '2 tabs', '5 tabs', '21 tabs']);
  });
  it('Theme: the same answers on every look', () => {
    const old = legacyPage();
    const registry = AtomRegistry.make();
    const now = legacyTheme(registry);
    let told = 0;
    now.onChange(() => (told += 1));
    for (const [name, look] of LOOKS) {
      old.set({ look });
      registry.set(lookAtom, look);
      for (const f of ['terminal', 'ui', 'mode', 'id'] as const)
        expect(plain<unknown>(now[f]()), `${name} ${f}`).toEqual(plain(old.Theme[f]()));
      for (const c of ['bg', 'muted', 'ok', 'no-such']) expect(now.color(c), `${name} ${c}`).toBe(old.Theme.color(c));
    }
    expect(told).toBe(LOOKS.length - 1);
  });
  it('Icons: every name of the legacy object, the same markup', () => {
    const old = legacyPage().Icons;
    const now = legacyIcons(AtomRegistry.make());
    expect(Object.keys(now).sort()).toEqual(Object.keys(old).sort());
    const list = [{ id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4" fill="red"/>' }];
    expect(now.setOwn(list)).toEqual(plain(old.setOwn(list)));
    expect(now.ownList()).toEqual(plain(old.ownList()));
    expect(now.GRID).toEqual(plain(old.GRID));
    const projects = [
      { icon: 'cpu' },
      { icon: 'a"b', image: 'data:image/png;base64,AAAA' },
      { icon: 'my-0bac85e62bad' },
    ];
    for (const p of projects)
      for (const a of [[], ['#FF8C00', 30], ['red']] as [string?, number?][])
        expect(now.projectArt(p, ...a)).toBe(old.projectArt(p, ...a));
    expect(now.svg('cpu')).toBe(old.svg('cpu'));
  });
});

// The same surface against the record of the legacy one. The dictionary and the look are the test's own, so that a
// translation or a theme can change without the record.
describe('renderer/next: the page surface of the plugins against its record', () => {
  const record = recorded('page-globals');
  const dict = { a: 'слово {n} и {x}', f: ['{n} одна', '{n} две', '{n} много'], list: ['x'] };
  const LANGS = ['', 'ru', 'uk', 'en', 'de'];
  const LOOK = {
    id: 'x',
    ui: 'deck',
    kind: 'light',
    window: { bg: '#010203', muted: '#040506' },
    terminal: { foreground: '#070809' },
    vars: {},
  } as any;
  const words = (I18n: any) => ({
    lang: I18n.lang(),
    texts: ['a', 'f', 'no.such', 'toString'].map((k) => I18n.t(k, 'из {n} вызова {x}', { n: 1 })),
    forms: [0, 1, 2, 5, 11, 21, 22, 1.5, -1].map((n) => [
      I18n.form(n),
      I18n.n('f', n, FORMS, { name: 'A' }),
      I18n.n('no.such', n, FORMS),
    ]),
  });
  const look = (Theme: any) => ({
    ...Object.fromEntries(['terminal', 'ui', 'mode', 'id'].map((k) => [k, Theme[k]()])),
    colors: ['bg', 'muted', 'ok', 'no-such'].map((c) => Theme.color(c)),
  });
  const icons = (Icons: any) => {
    const own = [{ id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4" fill="red"/>' }];
    const projects = [{ icon: 'cpu' }, { icon: 'a"b', image: 'data:image/png;base64,AAAA' }, { icon: own[0]!.id }];
    return {
      names: Object.keys(Icons).toSorted(),
      accepted: Icons.setOwn(own),
      own: Icons.ownList(),
      art: projects.flatMap((p) => [[], ['#FF8C00', 30], ['red']].map((a) => Icons.projectArt(p, ...a))),
    };
  };
  /** The cases of the record that both sides answer alike, and those of I18n, where they part (divergence: D-093). */
  const BOTH = ['Theme, no theme', 'Theme', 'Icons'];
  const hold = (all: Record<string, unknown>, i18n: string): void => {
    const mine = LANGS.map((lang) => `${i18n} ${lang}`);
    expect(Object.keys(all)).toEqual([...mine, ...BOTH]);
    for (const [key, now] of Object.entries(all)) record.same(key, now);
  };
  it('the record has the cases of both and no other', () => {
    const i18n = ['I18n', 'I18n of an own window'].flatMap((name) => LANGS.map((lang) => `${name} ${lang}`));
    expect(record.keys()).toEqual([...i18n, ...BOTH]);
  });
  it('the record is what i18n.js, theme.js and icons.js answer', () => {
    const old = legacyPage();
    const all: Record<string, unknown> = {};
    for (const lang of LANGS) {
      old.set({ dict: lang === '' || lang === 'ru' ? null : { lang, dict } });
      all[`I18n of an own window ${lang}`] = words(old.I18n);
    }
    all['Theme, no theme'] = look(old.Theme);
    old.set({ look: LOOK });
    all['Theme'] = look(old.Theme);
    all['Icons'] = icons(old.Icons);
    hold(all, 'I18n of an own window');
  });
  it('§6.3: I18n, Theme and Icons answer the plugins as recorded', () => {
    const registry = AtomRegistry.make();
    const all: Record<string, unknown> = {};
    for (const lang of LANGS) {
      registry.set(langAtom, lang === '' ? null : { lang, dict });
      all[`I18n ${lang}`] = words(legacyI18n(registry));
    }
    all['Theme, no theme'] = look(legacyTheme(registry));
    registry.set(lookAtom, LOOK);
    all['Theme'] = look(legacyTheme(registry));
    all['Icons'] = icons(legacyIcons(registry));
    hold(all, 'I18n');
  });
});
