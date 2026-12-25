// The picture of the board (plugins/roadmap/board-view.js) drawn without a window: the groups come from the real view.js,
// what window.js lends is as plain as it can be. Asked is only what a person would miss: a card, a button, a word.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { build } = require('../../plugins/roadmap/view.js');
const FILE = path.join(import.meta.dirname, '..', '..', 'plugins', 'roadmap', 'board-view.js');

type Card = Record<string, any> & { id: string; status: string };
const card = (id: string, status: string, more: Record<string, unknown> = {}): Card => ({
  id,
  title: `Card ${id}`,
  status,
  human: 'без человека',
  agent: 'claude',
  model: 'sonnet',
  depends: [],
  extra: {},
  ...more,
});

const fill = (text: string, v: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (all, k) => (k in v ? String(v[k]) : all));
const page: any = {
  I18n: {
    t: (_key: string, ru: string, v?: Record<string, unknown>) => fill(ru, v),
    n: (_key: string, n: number, forms: string[]) => fill(forms[2]!, { n }),
  },
};
vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), { window: page, setTimeout, Map, Set });

/** The board drawn in a panel of this width. */
function draw(
  cards: Card[],
  o: { width?: number; hideDone?: boolean; board?: Record<string, unknown>; phase?: object; phases?: any[] } = {},
) {
  const phases = o.phases ?? [
    { id: 'f1', num: 1, title: 'Phase', status: 'идёт', criteria: [], cards: cards.map((c) => c.id), ...o.phase },
  ];
  const b: any = { phases, cards, inbox: [], waves: [], grades: [], creditJobs: {}, errors: [], ...o.board };
  b.view = build(b, { depDone: (c: Card) => c.status === 'готово' && !c.grading });
  const none = () => '';
  const body = {
    innerHTML: '',
    classList: { add: none, remove: none, toggle: none },
    querySelector: () => null,
  };
  const st = {
    board: b,
    sel: { phase: '', ids: new Set() },
    folds: new Map(),
    wItems: new Map(b.waves.flatMap((w: any) => w.items.map((it: any) => [it.id, it]))),
    hideDone: !!o.hideDone,
  };
  const view = page.kermachRoadmapView({
    body,
    esc: String,
    got: (x: any, k: string) => x?.[k],
    chevron: none,
    lasted: () => '5 мин',
    when: none,
    crBadge: none,
    cardRow: (c: Card) => `<div class="card" data-id="${c.id}"></div>`,
    phDone: (f: any) => f.status === 'готова',
    phStatus: (f: any) => f.status,
    phaseWord: String,
    statusWord: String,
    HEALTH: {},
    healthWord: none,
    waveLine: none,
    cutLine: none,
    checkLine: none,
    warnings: none,
    useRows: none,
    materials: () => ({ inbox: 0, notes: null, human: null, passEmpty: 0, decs: 0, wrong: 0 }),
    draw: () => view.paint(b),
    st: () => st,
  });
  view.size(o.width ?? 1000);
  view.paint(b);
  return {
    html: () => body.innerHTML,
    /** The buttons with this attribute. */
    buttons: (attr: string) =>
      [...body.innerHTML.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]).filter((x) => x.includes(attr)),
    /** A press on the arrow beside the main button. */
    openMenu: () => {
      const arrow = { dataset: { ph: 'f1', menu: 'go' } };
      view.click({ target: { closest: (s: string) => (s === '[data-menu]' ? arrow : null) } });
    },
  };
}
const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const off = (button: string) => / disabled[ >]/.test(button);

describe('the picture of the board', () => {
  it.each([1000, 360])('has every card of the phase once, %i px', (width) => {
    const cards = [
      card('t1', 'готово'),
      card('t2', 'ждёт ответа'),
      card('t3', 'в работе'),
      card('t4', 'в очереди'),
      card('t5', 'в очереди', { depends: ['t3'] }),
      card('t6', 'в очереди', { extra: { draft: 'да' } }),
      card('t7', 'пауза'),
      card('t8', 'a word of a later version'),
    ];
    const html = draw(cards, { width }).html();
    const rows = [...html.matchAll(/<div class="card[^>]* data-id="(\w+)"/g)].map((m) => m[1]!);
    // The done ones are one row with their numbers.
    const done = /<span class="ids">([^<]*)<\/span>/.exec(html)![1]!.split(', ');
    expect([...rows, ...done].sort()).toEqual(cards.map((c) => c.id));
  });

  it('starts the cards that wait only for a check when no card is ready', () => {
    const d = draw([card('t1', 'готово', { grading: true }), card('t2', 'в очереди', { depends: ['t1'] })]);
    const [main] = d.buttons('data-wave="free"');
    expect(off(main!)).toBe(false);
    expect(words(main!)).toBe('Запустить после проверки · 1');
    d.openMenu();
    const item = d.buttons('data-wave="free"')[1]!;
    expect(off(item)).toBe(false);
    expect(words(item)).toContain('t2');
  });

  it('says on the button how many the wave takes', () => {
    const checked = card('t1', 'готово', { grading: true });
    const after = card('t2', 'в очереди', { depends: ['t1'] });
    const main = (cards: Card[]) => draw(cards).buttons('data-wave="free"')[0]!;
    expect(words(main([checked, after, card('t3', 'в очереди'), card('t4', 'в очереди')]))).toBe(
      'Запустить готовые · 2 + 1',
    );
    expect(words(main([card('t3', 'в очереди')]))).toBe('Запустить готовые · 1');
    // Nothing for the wave to take: the only case of a grey button.
    const grey = main([card('t1', 'в работе'), after]);
    expect([words(grey), off(grey)]).toEqual(['Запустить готовые · 0', true]);
  });

  it('marks in the row a card whose tab is closed and a card started by hand', () => {
    const row = (it: Record<string, unknown>) => {
      const waves = [{ id: 'w', phase: 'f1', state: 'run', items: [{ id: 't1', why: '', ...it }] }];
      const c = card('t1', 'в работе', { run: { started: 9, gone: it.st === 'closed' } });
      return /<span class="why2[^>]*>.*?<\/span><span class="act">/.exec(draw([c], { board: { waves } }).html())![0];
    };
    expect(row({ st: 'closed' })).toMatch(/class="why2 bad">вкладка закрыта/);
    expect(row({ st: 'run', manual: true })).toMatch(/class="why2">вручную/);
    expect(row({ st: 'run' })).not.toMatch(/закрыта|вручную/);
  });

  it.each([1000, 360])('says why it is empty when all is done and hidden, %i px', (width) => {
    const shown = (hideDone: boolean) =>
      words(draw([card('t1', 'готово')], { width, hideDone, phase: { status: 'готова' } }).html());
    expect(shown(true)).toContain('Все фазы готовы');
    expect(shown(false)).not.toContain('Все фазы готовы');
    expect(words(draw([], { width, phases: [] }).html())).toContain('Фаз пока нет');
  });
});
