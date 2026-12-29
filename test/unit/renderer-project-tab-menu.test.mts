// The menu of a tab of the project page (docs/renderer-inventory.md P17, §7.2 N1; m05 S7, request 7) held to the items the
// legacy `tabMenu` showed for the same tab in English (test/fixtures/legacy-pages/tab-menu.json). Each kind of tab, with the
// plugins "Roadmap" and "History" on and off, and the keys of a Mac.
import { describe, expect, it } from 'vite-plus/test';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import { ctxShort, type MenuTab, type MenuWhere, tabMenuItems } from '../../renderer/next/src/project/tab-menu.ts';
import { langOf } from './legacy-page.mts';
import { recorded } from './legacy-record.mts';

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

describe('renderer/next: the menu of a tab (P17) against the menus of the legacy page', () => {
  const record = recorded('tab-menu');
  it('P17: the recorded menu for every kind of tab', () => {
    record.sameAll(
      Object.fromEntries(TABS.map(([name, one, more]) => [name, tabMenuItems(t, one, { ...WIN, ...more })])),
    );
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
});
