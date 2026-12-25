// The classic scripts that the plugins' own windows still load, theme.js, i18n.js and icons.js, run on a page of nothing:
// the document's root element, storage and the bridge's look and dictionary. The tests of the shared layer
// (renderer/next/src/shared/) run the script and the new module on the same input and compare the answers. The scripts of
// the legacy pages alone went with them (S10); what they answered is in test/fixtures/legacy-pages/ (legacy-record.mts).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as uiThemes from '../../main/ui-themes.ts';

export const ROOT = path.join(import.meta.dirname, '..', '..');
const json = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^﻿/, ''));

/** <html> as far as the look writes on it. */
export const fakeRoot = () => {
  const vars = new Map<string, string>();
  const style = {
    colorScheme: '',
    setProperty: (k: string, v: string) => void vars.set(k, v),
    removeProperty: (k: string) => void vars.delete(k),
  };
  const dataset: Record<string, string> = {};
  const classes = new Set<string>();
  const el = {
    style,
    dataset,
    lang: '',
    removeAttribute: (name: string) => {
      if (name === 'lang') el.lang = '';
      if (name === 'style') {
        vars.clear();
        style.colorScheme = '';
      }
    },
    classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
  };
  return {
    el,
    /** Whether the element has a class. */
    has: (c: string) => classes.has(c),
    /** What is on the element now. */
    shown: () => ({ vars: Object.fromEntries([...vars].sort()), data: { ...dataset }, scheme: style.colorScheme }),
  };
};

/** The page with theme.js, i18n.js and icons.js, and what a window's settings give it. */
export const legacyPage = (platform = 'Win32') => {
  const root = fakeRoot();
  const given = { look: null as unknown, dict: null as unknown };
  const changed = new Set<() => void>();
  const context: Record<string, any> = vm.createContext({
    document: { documentElement: root.el, hidden: false, addEventListener: () => {}, querySelectorAll: () => [] },
    navigator: { platform },
    localStorage: { length: 0, key: () => null, getItem: () => '1', setItem: () => {} },
    kermach: {
      settings: {
        look: () => given.look,
        dict: () => given.dict,
        onChanged: (cb: () => void) => void changed.add(cb),
      },
    },
  });
  context.window = context;
  // theme.js asks the page for the base colour of "needs an answer". A plugin's own window has none; the legacy pages gave it
  // in states.js, and the record of <html> and the new look have it.
  context.States = { STATES: { waiting: { base: '#ECA855' } } };
  for (const f of ['theme.js', 'i18n.js', 'icons.js'])
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', f), 'utf8'), context, { filename: f });
  return {
    root,
    /** Another look or dictionary of main, then the event. */
    set: (next: Partial<typeof given>) => {
      Object.assign(given, next);
      for (const cb of changed) cb();
    },
    Theme: context.Theme,
    I18n: context.I18n,
    Icons: context.Icons,
    /** The globals of the page: a test may put what the scripts look for at the time of a call (a canvas). */
    globals: context,
  };
};

/** A value that came out of the other realm, with this one's prototypes. */
export const plain = <A,>(v: A): A => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Every look main can answer: each interface theme in both modes, Termius Dark without a scheme and with each one. */
export const LOOKS: readonly (readonly [name: string, look: any])[] = [
  ['Termius Dark', null],
  ...uiThemes.UIS.filter((ui) => ui !== 'termius').flatMap((ui) =>
    ['light', 'dark'].map(
      (appearance) => [`${ui} ${appearance}`, uiThemes.look({ ui, appearance, systemDark: false })] as const,
    ),
  ),
  ...(json('plugins/themes/themes.json').themes as any[]).map(
    (scheme) => [`scheme ${scheme.id}`, uiThemes.termius(scheme)] as const,
  ),
];
/** The dictionary of a language, as settings:first gives it. */
export const langOf = (lang: string) => ({ lang, dict: json(`plugins/translate/${lang}.json`) as Record<string, any> });
