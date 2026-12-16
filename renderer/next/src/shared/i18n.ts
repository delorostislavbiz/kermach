// The language of a new page (docs/renderer-inventory.md S3, t258). The texts of the code are English; the dictionary
// comes with the first read, and again after `settings:changed` (shell.ts). Under Russian it is ru.json (D-037).
//
// How a component writes a text, the only way (test/unit/i18n-keys.collect.mts finds the keys by these three names):
//   reads: { lang: Lang }, and in the view  const { t, n } = translator(h.reads.lang);
//   t('common.close', 'Close')                              a text; {name} in it is filled from the third argument
//   n('projects.tabs', 3, ['{n} tab', '{n} tabs', '{n} tabs'])   a text with a number
//   msg('states.gotov', 'done'), later say(thatText)        a text of a table, written outside a view
// The key is always a literal, and the three names are not renamed. `Text` cannot be made without msg().
import { Atom } from 'effect/reactivity';
import { UiAtom } from 'effect/ui';
import { LangDict } from '../../../../contract/shapes.ts';

/** The language and its dictionary, or null: no dictionary, the English texts of the code. */
export type LangValue = typeof LangDict.Type;
export type Vars = Readonly<Record<string, string | number>>;
/** The forms of a text with a number, by the rule of the language: one, few, many. English uses the first and the last. */
export type Forms = readonly [one: string, few: string, many: string];

export const langAtom = Atom.make<LangValue>(null).pipe(Atom.keepAlive);
/** The key a component lists in `reads`; it draws again when the language changes. */
export const Lang = UiAtom.share(langAtom, { name: 'Lang', schema: LangDict });

declare const isText: unique symbol;
/** A text written outside a view: its key and its English. */
export type Text = { readonly key: string; readonly en: string; readonly [isText]: true };
export const msg = (key: string, en: string): Text => ({ key, en }) as Text;

const rules = new Map<string, Intl.PluralRules>();
/** The index of the form for `n`: 0 one, 1 few, 2 the rest. A code Intl does not know has the Russian rule (t328). */
export const formOf = (n: number, lang: string): 0 | 1 | 2 => {
  let r = rules.get(lang);
  if (!r) {
    let known = false;
    try {
      known = Intl.PluralRules.supportedLocalesOf(lang).length > 0;
    } catch {
      // not a language tag: the Russian rule
    }
    r = new Intl.PluralRules(known ? lang : 'ru');
    rules.set(lang, r);
  }
  const c = r.select(Math.abs(n));
  return c === 'one' ? 0 : c === 'few' ? 1 : 2;
};
/** {name} becomes its value; an unknown name stays as it is. */
export const fill = (s: string, vars?: Vars): string =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : s;
const entry = (lang: LangValue, key: string): string | readonly string[] | undefined =>
  lang && Object.hasOwn(lang.dict, key) ? lang.dict[key] : undefined;

export type Translator = {
  /** The code of the language of the texts: `en` without a dictionary. */
  readonly lang: string;
  readonly t: (key: string, en: string, vars?: Vars) => string;
  readonly n: (key: string, count: number, en: Forms, vars?: Vars) => string;
  readonly say: (text: Text, vars?: Vars) => string;
  /**
   * The name of a plugin by its id, else the one of its plugin.json: the one key that is not a literal, since the plugins
   * are those main finds.
   */
  readonly plugin: (id: string, name: string) => string;
  /** The index of the form for a count: for a table with its own three words (states.ts). */
  readonly form: (count: number) => 0 | 1 | 2;
};
const make = (lang: LangValue): Translator => {
  const text = (key: string, en: string, vars?: Vars): string => {
    const v = entry(lang, key);
    return fill(typeof v === 'string' ? v : en, vars);
  };
  const code = lang ? lang.lang : 'en';
  return {
    lang: code,
    t: text,
    // The forms of the dictionary follow its language, the English ones of the call the English rule, as main/i18n.ts.
    n: (key, count, en, vars) => {
      const v = entry(lang, key);
      const own = Array.isArray(v);
      const forms: readonly string[] = own ? v : en;
      return fill(forms[formOf(count, own ? code : 'en')] ?? '', { n: count, ...vars });
    },
    say: (x, vars) => text(x.key, x.en, vars),
    plugin: (id, name) => text(`plugin.${id}`, name),
    form: (count) => formOf(count, code),
  };
};
const english = make(null);
const made = new WeakMap<object, Translator>();
/** The translator of a language; one per dictionary, so a view may ask on each render. */
export const translator = (lang: LangValue): Translator => {
  if (!lang) return english;
  let tr = made.get(lang);
  if (!tr) made.set(lang, (tr = make(lang)));
  return tr;
};
