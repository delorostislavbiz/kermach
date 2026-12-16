// What the plugins see on a new page, against the legacy files (docs/renderer-design.md §6.3): window.I18n, Theme, Icons.
import { describe, expect, it } from 'vite-plus/test';
import { AtomRegistry } from 'effect/reactivity';
import { legacyI18n, legacyIcons, legacyTheme } from '../../renderer/next/src/shared/globals.ts';
import { langAtom } from '../../renderer/next/src/shared/i18n.ts';
import { lookAtom } from '../../renderer/next/src/shared/look.ts';
import { LOOKS, langOf, legacyPage, plain } from './legacy-page.mts';

const FORMS = ['{n} вкладка', '{n} вкладки', '{n} вкладок'];
const FORM_KEY = Object.entries(langOf('uk').dict).find(([, v]) => Array.isArray(v))?.[0] as string;

describe('renderer/next: the page surface of the plugins', () => {
  it('I18n: the same texts, forms, code and notices, Russian as no dictionary', () => {
    const old = legacyPage();
    const registry = AtomRegistry.make();
    const now = legacyI18n(registry);
    const told = { old: 0, now: 0 };
    old.I18n.onChange(() => void told.old++);
    now.onChange(() => {
      throw new Error('a plugin of its own');
    });
    const off = now.onChange(() => void told.now++);
    // main gives the legacy page null for Russian, the new one ru.json (D-037).
    for (const lang of ['', 'ru', 'uk', 'en', 'ru', 'de', '', 'uk']) {
      old.set({ dict: lang === '' || lang === 'ru' ? null : langOf(lang) });
      registry.set(langAtom, lang === '' ? null : langOf(lang));
      expect(now.lang(), lang).toBe(old.I18n.lang());
      expect(told.now, lang).toBe(told.old);
      const vars = { n: 1 };
      for (const key of ['projects.kermachProekty', 'no.such', FORM_KEY])
        expect(now.t(key, 'из {n} вызова {x}', vars), key).toBe(old.I18n.t(key, 'из {n} вызова {x}', vars));
      for (const n of [0, 1, 2, 5, 11, 21, 22, 1.5, -1]) {
        expect(now.form(n)).toBe(old.I18n.form(n));
        for (const key of [FORM_KEY, 'no.such', 'projects.kermachProekty'])
          expect(now.n(key, n, FORMS, { name: 'A' }), `${lang} ${key} ${n}`).toBe(
            old.I18n.n(key, n, FORMS, { name: 'A' }),
          );
      }
    }
    expect(told.now).toBeGreaterThan(3);
    const was = told.now;
    off();
    registry.set(langAtom, langOf('de'));
    expect(told.now).toBe(was);
  });
  it('Theme: the same answers on every look', () => {
    const old = legacyPage();
    const registry = AtomRegistry.make();
    const now = legacyTheme(registry);
    let told = 0;
    now.onChange(() => void told++);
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
