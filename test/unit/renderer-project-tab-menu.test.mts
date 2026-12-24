// The menu of a tab of the new project page (docs/renderer-inventory.md P17, §7.2 N1; m05 S7, request 7) against the
// legacy `tabMenu`: its text is cut out of renderer/project-page.js and run on the same tab, with renderer/i18n.js in
// English; `Dialogs.menu` gives back the items it was asked to show. Each kind of tab, with the plugins "Roadmap" and
// "History" on and off, and the keys of a Mac.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vite-plus/test';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import { ctxShort, type MenuTab, type MenuWhere, tabMenuItems } from '../../renderer/next/src/project/tab-menu.ts';
import { langOf, legacyPage, plain, ROOT } from './legacy-page.mts';
import { LEGACY_SIDE, recorded } from './legacy-record.mts';

const SRC = fs.readFileSync(path.join(ROOT, 'renderer', 'project-page.js'), 'utf8').replaceAll('\r\n', '\n');
/** The text of renderer/project-page.js from `from` up to (not with) `to`, the first one after it. */
function cut(from: string, to: string): string {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`${from} ... ${to} is not where it was in renderer/project-page.js`);
  return SRC.slice(a, b);
}

const LEGACY = [
  cut('  const kbdClose = ', '\n'),
  cut('  async function tabMenu(', '  /** Tokens in short form'),
  cut('  const ctxShort = ', '\n'),
  cut('  const HAND_KINDS = ', '\n'),
  '(async () => { await tabMenu(tab, 1, 2); return [asked, short]; })()',
].join('\n');

/** The items the legacy page asks `Dialogs.menu` to show for `tab`, and its short form of 400000 and 1000000. */
async function legacy(tab: MenuTab, where: MenuWhere) {
  const old = legacyPage(where.mac ? 'MacIntel' : 'Win32');
  old.set({ dict: langOf('en') });
  const context = vm.createContext({
    I18n: old.I18n,
    w: { Keys: old.Keys },
    D: { menu: async (_x: number, _y: number, items: unknown[]) => void (context['asked'] = items) },
    t: { term: { hide: () => {}, warm: () => {}, ctxWin: () => {} } },
    roadmapOn: () => where.roadmap,
    historyOn: () => where.history,
    mainSid: where.main,
    refocus: () => {},
    tab: { ...tab, ...(tab.page && { page: { look: tab.page.look ? () => {} : undefined } }) },
    asked: null,
    short: null,
  });
  const run = LEGACY.replace(
    'return [asked, short];',
    "return [asked, [ctxShort('400000'), ctxShort('1000000'), ctxShort(250000)]];",
  );
  return plain((await vm.runInContext(run, context, { filename: 'project-page.js (tabMenu)' })) as [unknown, unknown]);
}

const { t } = translator(langOf('en'));
const tab = (sid: string, more: Partial<MenuTab> = {}): MenuTab => ({
  sid,
  kind: 'shell',
  runs: '',
  alive: true,
  warm: false,
  ctxWin: '',
  card: false,
  ...more,
});
const WIN: MenuWhere = { roadmap: false, history: false, main: '', mac: false };
const TABS: readonly (readonly [name: string, tab: MenuTab, where?: Partial<MenuWhere>])[] = [
  ['a live Claude', tab('c', { kind: 'claude' })],
  ['an exited Claude', tab('c', { kind: 'claude', alive: false })],
  ['a live Claude with its own window of 400K', tab('c', { kind: 'claude', ctxWin: '400000' })],
  ['a live Claude with its own window of 1M', tab('c', { kind: 'claude', ctxWin: '1000000' })],
  ['the live Claude of a card', tab('c', { kind: 'claude', card: true })],
  ['a live Claude with the warm-up on', tab('c', { kind: 'claude', warm: true })],
  ['a live Codex', tab('x', { kind: 'codex' })],
  ['an exited Codex', tab('x', { kind: 'codex', alive: false })],
  ['a live credits tab', tab('k', { kind: 'credits' })],
  ['a live Grok', tab('g', { kind: 'agent:grok' })],
  ['a shell', tab('s')],
  ['an exited shell', tab('s', { alive: false })],
  ['a shell where claude runs by hand', tab('s', { runs: 'claude' })],
  ['an exited shell with the warm-up on', tab('s', { alive: false, warm: true })],
  ['a shell with the warm-up on', tab('s', { warm: true })],
  ['an "Error" tab', tab('-1700000000000', { alive: false })],
  ['a page tab with a look', tab('p', { kind: 'page', page: { look: true } })],
  ['a page tab without a look', tab('p', { kind: 'page', page: { look: false } })],
  ['a live Claude, "Roadmap" on', tab('c', { kind: 'claude' }), { roadmap: true }],
  ['the main tab, "Roadmap" on', tab('c', { kind: 'claude' }), { roadmap: true, main: 'c' }],
  ['a live Codex, "Roadmap" on', tab('x', { kind: 'codex' }), { roadmap: true }],
  ['a live Grok, "Roadmap" on', tab('g', { kind: 'agent:grok' }), { roadmap: true }],
  ['a shell, "Roadmap" on', tab('s'), { roadmap: true }],
  ['an exited Codex, "Roadmap" on', tab('x', { kind: 'codex', alive: false }), { roadmap: true }],
  ['a live Claude, "History" on', tab('c', { kind: 'claude' }), { history: true }],
  ['an exited Codex, "History" on', tab('x', { kind: 'codex', alive: false }), { history: true }],
  ['a Grok, "History" on', tab('g', { kind: 'agent:grok' }), { history: true }],
  ['a credits tab, "History" on', tab('k', { kind: 'credits' }), { history: true }],
  ['a shell where codex runs by hand, "History" on', tab('s', { runs: 'codex' }), { history: true }],
  ['the "Error" tab, both on', tab('-1', { kind: 'claude', alive: false }), { roadmap: true, history: true }],
  ['a live Claude on a Mac', tab('c', { kind: 'claude' }), { mac: true }],
  ['a page tab on a Mac', tab('p', { kind: 'page', page: { look: true } }), { mac: true }],
];

describe('renderer/next: the menu of a tab (P17) against the legacy tabMenu', () => {
  it.each(TABS)('%s: the same items, in the same order', async (_name, one, more) => {
    const where = { ...WIN, ...more };
    const [items] = await legacy(one, where);
    expect(plain(tabMenuItems(t, one, where))).toEqual(items);
  });

  const record = recorded('tab-menu');
  it(`${LEGACY_SIDE}: the recorded menus are those of its tabMenu`, async () => {
    const all: Record<string, unknown> = {};
    for (const [name, one, more] of TABS) all[name] = (await legacy(one, { ...WIN, ...more }))[0];
    record.legacy(all);
  });
  it('P17: the recorded menu for every kind of tab', () => {
    record.sameAll(
      Object.fromEntries(TABS.map(([name, one, more]) => [name, tabMenuItems(t, one, { ...WIN, ...more })])),
    );
  });

  it('the short form of the window of the context: 400K, 1M, and rounded thousands', async () => {
    const [, short] = await legacy(tab('c'), WIN);
    expect([ctxShort(t, '400000'), ctxShort(t, '1000000'), ctxShort(t, 250000)]).toEqual(short);
  });

  /** Tokens, and their short form in English and in Russian: whole millions, else thousands, rounded. */
  const SHORT: readonly (readonly [tokens: string | number, en: string, ru: string])[] = [
    ['400000', '400K', '400 тыс.'],
    ['1000000', '1M', '1 млн'],
    [2000000, '2M', '2 млн'],
    [250000, '250K', '250 тыс.'],
    [1500000, '1500K', '1500 тыс.'],
    [199500, '200K', '200 тыс.'],
    [199499, '199K', '199 тыс.'],
  ];
  it.each(SHORT)('P17: a context window of %s tokens is %s in short, in Russian %s', (tokens, en, ru) => {
    expect([ctxShort(t, tokens), ctxShort(translator(langOf('ru')).t, tokens)]).toEqual([en, ru]);
  });
  it(`${LEGACY_SIDE}: the short forms are those of its ctxShort`, () => {
    for (const [lang, at] of [
      ['en', 1],
      ['ru', 2],
    ] as const) {
      const old = legacyPage();
      old.set({ dict: langOf(lang) });
      const context = vm.createContext({ I18n: old.I18n });
      const short = vm.runInContext(`${cut('  const ctxShort = ', '\n')}\nctxShort;`, context);
      expect(SHORT.map(([tokens]) => short(tokens))).toEqual(SHORT.map((row) => row[at]));
    }
  });
});
