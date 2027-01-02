// The picture of the board (plugins/roadmap/board-view.js) drawn without a window: the groups come from the real view.js,
// what window.js lends is as plain as it can be. Asked is only what a person would miss: a card, a button, a word.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { I18n } from './ru-words.mts';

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

const page: any = { I18n };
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
  b.view = build(b, { depDone: (c: Card) => c.status === 'готово' && !c.grading && !c.stand });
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
    crBadge: (c: Card) => (b.creditJobs[c.id] ? '<span data-crb="c1">credits</span>' : ''),
    cardRow: (c: Card) => `<div class="card" data-id="${c.id}"></div>`,
    standText: (ids: string[], byId: Map<string, Card>) => ({
      text: ids
        .filter((id) => byId.get(id)?.stand)
        .map((id) => `press in ${id}`)
        .join(', '),
      rest: ids.filter((id) => !byId.get(id)?.stand),
    }),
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
    openInbox: none,
    st: () => st,
  });
  const press = (on: string, dataset: Record<string, string>): boolean => {
    const el = { dataset, getAttribute: (a: string) => dataset[a.replace('data-', '')] };
    return view.click({ target: { closest: (s: string) => (s === on ? el : null) } });
  };
  const opened = () => [...body.innerHTML.matchAll(/<div class="phase on" data-phase="(\w+)"/g)].map((m) => m[1]!);
  view.size(o.width ?? 1000);
  view.paint(b);
  return {
    html: () => body.innerHTML,
    /** The buttons with this attribute. */
    buttons: (attr: string) =>
      [...body.innerHTML.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]).filter((x) => x.includes(attr)),
    /** A press on the arrow beside the main button. */
    openMenu: () => press('[data-menu]', { ph: 'f1', menu: 'go' }),
    /** A press on the mark at the top of the narrow board: "Waiting for you 1". */
    jump: (group: string) => press('[data-jump]', { jump: group }),
    /** A press on the name of a phase in one column; what is left to window.js is done as it does it. */
    fold: (id: string) => {
      const was = opened().includes(id);
      if (!press('.ph.fold', { fold: id })) st.folds.set(id, !was);
      view.paint(b);
    },
    /** The phases that are expanded in one column. */
    opened,
    /** The row of a card. */
    row: (id: string) =>
      new RegExp(`<div class="card grow-row[^>]* data-id="${id}".*?</span></div>`, 's').exec(body.innerHTML)?.[0] ?? '',
  };
}
/** The words, and a sign as its name: [play]. */
const words = (html: string) =>
  html
    .replace(/<i class="k-sign[^>]* data-k="(\w+)"><\/i>/g, ' [$1] ')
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
      card('t6', 'в очереди', { draft: true }),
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
    expect(row({ st: 'closed' })).toMatch(/class="why2 bad"[^>]*>вкладка закрыта/);
    expect(row({ st: 'run', manual: true })).toMatch(/class="why2"[^>]*>вручную · /);
    expect(row({ st: 'run' })).not.toMatch(/закрыта|вручную/);
  });

  it.each([1000, 360])('says why it is empty when all is done and hidden, %i px', (width) => {
    const shown = (hideDone: boolean) =>
      words(draw([card('t1', 'готово')], { width, hideDone, phase: { status: 'готова' } }).html());
    expect(shown(true)).toContain('Все фазы готовы');
    expect(shown(false)).not.toContain('Все фазы готовы');
    expect(words(draw([], { width, phases: [] }).html())).toContain('Фаз пока нет');
  });

  const waves = (st: string, why = '') => [{ id: 'w', phase: 'f1', state: 'run', items: [{ id: 't7', st, why }] }];
  const ROWS: [string, Card, string, string | null, Record<string, unknown>?][] = [
    ['a question', card('t7', 'ждёт ответа'), 'вопрос', 'answer Ответить'],
    ['a pause', card('t7', 'пауза'), 'пауза', 'run [play] Запустить'],
    ['a card for the person', card('t7', 'в очереди', { human: 'нужен человек' }), 'делаете вы', 'open Открыть'],
    ['an agent', card('t7', 'в работе', { run: { started: 9, gone: false } }), '5 мин', 'go [go] Перейти'],
    ['a check', card('t7', 'на проверке'), 'проверка', null],
    ['nothing holds it', card('t7', 'в очереди'), '', 'run [play] Запустить'],
    ['after a card', card('t7', 'в очереди', { depends: ['t2'] }), 'после t2', null],
    ['after a check', card('t7', 'в очереди', { depends: ['t3'] }), 'после проверки t3', null],
    [
      'after a card that waits for a press',
      card('t7', 'в очереди', { depends: ['t4', 't2'] }),
      'press in t4 · после t2',
      null,
    ],
    ['no such card', card('t7', 'в очереди', { depends: ['t9'] }), 'нет карты t9', null],
    ['a draft', card('t7', 'в очереди', { draft: true }), 'черновик', null],
    ['no place', card('t7', 'в очереди'), 'ждёт места', null, { waves: waves('slot') }],
    ['a file', card('t7', 'в очереди'), 'ждёт файл: t2', null, { waves: waves('file', 't2') }],
    ['the limit', card('t7', 'в очереди'), 'лимит подписки', null, { waves: waves('slot', 'лимит подписки') }],
    [
      'the state is not saved',
      card('t7', 'в очереди'),
      'состояние не сохраняется',
      null,
      { waves: waves('slot', 'запись отклонена') },
    ],
  ];
  it.each(ROWS)('says in the row why the card stands and what to press: %s', (_what, c, why, act, board) => {
    const pressed = card('t4', 'готово', { stand: 'press' });
    const d = draw([card('t2', 'в работе'), card('t3', 'готово', { grading: true }), pressed, c], { board });
    const html = d.row('t7');
    expect(words(/<span class="why2[^>]*>.*?(?=<span class="act">)/.exec(html)![0])).toBe(why);
    // The column is narrow: what is cut on the screen is whole in the hint.
    expect(/<span class="why2[^>]* title="([^"]*)"/.exec(html)?.[1] ?? '').toBe(why.replace('5 мин', ''));
    const button = /<button[^>]* data-ract="(\w+)".*?<\/button>/.exec(html);
    expect(button && `${button[1]} ${words(button[0])}`).toBe(act);
  });

  it('keeps the time beside "Answer" when the narrow board leaves out the word "question"', () => {
    const c = card('t7', 'ждёт ответа', { run: { started: 9, gone: false } });
    const why = /<span class="why2[^>]*>.*?(?=<span class="act">)/.exec(draw([c]).row('t7'))![0];
    // What stands in `aw` is not shown in the narrow board.
    expect(why).toMatch(/<span class="aw">вопрос/);
    expect(words(why.replace(/<span class="aw">[^<]*<\/span>/, ''))).toBe('5 мин');
    expect(words(why)).toContain('вопрос');
  });

  it('has one mark of credits in the row of a card that waits there', () => {
    const d = draw([card('t7', 'в работе')], { board: { creditJobs: { t7: { status: 'в очереди' } } } });
    expect(words(d.html())).toContain('Ждут других, 1');
    expect(words(d.html())).not.toContain('Работают');
    expect(words(d.row('t7'))).toBe('t7 Card t7 credits sonnet');
  });

  it.each(['wait', 'work'])('leads from the mark at the top to a card of a finished phase, group %s', (group) => {
    const cards = [card('t1', group === 'wait' ? 'ждёт ответа' : 'в работе'), card('t2', 'в очереди')];
    const phases = [
      { id: 'f1', num: 1, title: 'One', status: 'готова', criteria: [], cards: ['t1'] },
      { id: 'f2', num: 2, title: 'Two', status: 'идёт', criteria: [], cards: ['t2'] },
    ];
    const d = draw(cards, { width: 360, hideDone: true, phases });
    expect(d.buttons(`data-jump="${group}"`).length).toBe(1);
    d.jump(group);
    expect(d.opened()).toContain('f1');
    expect(d.row('t1')).not.toBe('');
  });

  it('keeps the button of the phase beside its facts when nothing can be started', () => {
    // The buttons to start have a line of their own; without them that line held one small button.
    expect(draw([card('t1', 'готово'), card('t2', 'пауза')], { width: 400 }).html()).toContain('class="ph sub one"');
    expect(draw([card('t1', 'готово'), card('t2', 'в очереди')], { width: 400 }).html()).toContain('class="ph sub"');
  });

  it('opens a phase in one column and leaves the others as they are', () => {
    const cards = ['t1', 't2', 't3'].map((id) => card(id, 'в очереди'));
    const phases = cards.map((c, i) => ({
      id: `f${i + 1}`,
      num: i + 1,
      title: c.id,
      status: 'идёт',
      criteria: [],
      cards: [c.id],
    }));
    const d = draw(cards, { width: 360, phases });
    expect(d.opened()).toEqual(['f1']);
    d.fold('f2');
    expect(d.opened()).toEqual(['f1', 'f2']);
    d.fold('f1');
    expect(d.opened()).toEqual(['f2']);
    d.fold('f3');
    expect(d.opened()).toEqual(['f2', 'f3']);
  });
});
