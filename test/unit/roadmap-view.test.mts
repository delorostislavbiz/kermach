// The board in the window of the roadmap: each card stands in exactly one group, and a card that waits says what for.
// The first part asks the function itself, the second the real main part of the plugin with files of a board.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
/** The data folder of the program, named before its files are loaded: the answers about the folders lie there. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-view-data-'));
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = require('../guard.cjs').mintPipe('test');
afterAll(() => fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }));

const NAMES = ['wait', 'work', 'ready', 'blocked', 'done'] as const;
type Name = (typeof NAMES)[number];
type Row = {
  id: string;
  why?: string;
  ids?: string[];
  gone?: string[];
  check?: string[];
  act?: string;
  since?: number;
};
type Groups = Record<Exclude<Name, 'done'>, Row[]> & { done: string[]; free: string[] };
type View = {
  phases: Record<string, Groups>;
  inbox: Groups;
  current: string;
  totals: { wait: number; work: number };
};
type Card = Record<string, any> & { id: string; status: string };

const card = (id: string, status: string, more: Record<string, unknown> = {}): Card => ({
  id,
  status,
  human: 'без человека',
  depends: [],
  extra: {},
  ...more,
});
const phase = (id: string, cards: Card[], more: Record<string, unknown> = {}) => ({
  id,
  status: 'идёт',
  criteria: [],
  ready: false,
  cards: cards.map((c) => c.id),
  extra: {},
  ...more,
});
const view = (cards: Card[], more: Record<string, unknown> = {}, opt: Record<string, unknown> = {}): View => {
  const { build } = require('../../plugins/roadmap/view.js');
  return build(
    { phases: [phase('f1', cards)], cards, inbox: [], waves: [], grades: [], creditJobs: {}, ...more },
    { depDone: (c: Card) => c.status === 'готово' && !c.grading, ...opt },
  );
};
const idsOf = (g: Groups) => NAMES.flatMap((n) => (n === 'done' ? g.done : g[n].map((r) => r.id)));
/** The group of a card and its row. */
const place = (v: View, id: string, ph = 'f1') => {
  const g = v.phases[ph]!;
  const name = NAMES.find((n) => (n === 'done' ? g.done.includes(id) : g[n].some((r) => r.id === id)));
  return { name, row: name && name !== 'done' ? g[name].find((r) => r.id === id)! : undefined };
};

const STATUSES = [
  'в очереди',
  'в работе',
  'ждёт ответа',
  'на проверке',
  'на ревью',
  'пауза',
  'готово',
  'a word of a later version',
];

describe('the groups of a phase', () => {
  it('offer no start for a paused card of a phase whose cards the program does not start', () => {
    const cards = [card('t7', 'пауза')];
    expect(place(view(cards, {}, { launches: () => false }), 't7')).toMatchObject({
      name: 'wait',
      row: { act: 'open' },
    });
    expect(place(view(cards, {}, { launches: () => true }), 't7')).toMatchObject({ name: 'wait', row: { act: 'run' } });
  });
  it('have each card exactly once, whatever stands in it', () => {
    const cards: Card[] = [];
    const waves: any[] = [];
    const jobs: Record<string, any> = {};
    const items: any[] = [];
    let n = 0;
    const deps = [[], ['t9001'], ['t9002'], ['t9003'], ['t404']];
    const places = ['', 'slot', 'wait', 'file', 'load', 'trust', 'run', 'closed', 'fail', 'done'];
    for (const status of STATUSES)
      for (const depends of deps)
        for (const human of ['без человека', 'нужен человек'])
          for (const extra of [{}, { draft: 'да' }])
            for (const st of places)
              for (const run of [undefined, { started: 5, gone: false }, { started: 5, gone: true }]) {
                const id = `t${++n}`;
                const more: Record<string, unknown> = { depends, human, extra };
                if (run) more.run = run;
                if (n % 7 === 0) more.askMain = true;
                if (n % 11 === 0 && status === 'готово') more.grading = true;
                if (n % 13 === 0) jobs[id] = { id: 'c1', status: n % 2 ? 'идёт' : 'в очереди' };
                cards.push(card(id, status, more));
                if (st) items.push({ id, st, why: st === 'file' ? 't9002' : '' });
              }
    cards.push(card('t9001', 'готово'), card('t9002', 'в работе'), card('t9003', 'готово', { grading: true }));
    waves.push({ id: 'w1', phase: 'f1', state: 'run', items });
    const v = view(cards, { waves, creditJobs: jobs });
    const got = idsOf(v.phases.f1!);
    const seen = new Map<string, number>();
    for (const id of got) seen.set(id, (seen.get(id) ?? 0) + 1);
    expect(
      cards.filter((c) => !seen.has(c.id)).map((c) => `${c.id} ${c.status}`),
      'lost',
    ).toEqual([]);
    expect(
      [...seen].filter(([, k]) => k !== 1).map(([id]) => id),
      'in two groups',
    ).toEqual([]);
    expect(got.length).toBe(cards.length);
    // Who waits says what for; "after others" names a card.
    const g = v.phases.f1!;
    expect([...g.wait, ...g.blocked].filter((r) => !r.why)).toEqual([]);
    expect(g.blocked.filter((r) => r.why === 'after' && !r.ids?.length)).toEqual([]);
    // Each one that waits for the person can be answered, opened or started from its row.
    expect(g.wait.filter((r) => !['answer', 'go', 'run', 'open'].includes(r.act ?? ''))).toEqual([]);
  });

  const DONE = card('t1', 'готово');
  const WORKS = card('t2', 'в работе');
  const CHECKED = card('t3', 'готово', { grading: true });
  const CASES: [what: string, c: Card, group: Name, row?: Record<string, unknown>][] = [
    ['done', card('t7', 'готово'), 'done'],
    ['done, but the checker is at it', card('t7', 'готово', { grading: true }), 'work', { why: 'check' }],
    ['a question to the person', card('t7', 'ждёт ответа'), 'wait', { why: 'question', act: 'answer' }],
    [
      'a question in the tab of the agent',
      card('t7', 'ждёт ответа', { askScreen: 'Trust this folder?', run: { started: 1, gone: false } }),
      'wait',
      { why: 'question', act: 'go' },
    ],
    ['a question to the main session', card('t7', 'ждёт ответа', { askMain: true }), 'work', { why: 'askmain' }],
    ['a pause', card('t7', 'пауза'), 'wait', { why: 'pause', act: 'run' }],
    ['a card in work', card('t7', 'в работе', { run: { started: 9, gone: false } }), 'work', { since: 9, act: 'go' }],
    ['a check', card('t7', 'на проверке'), 'work', { why: 'check' }],
    ['a review', card('t7', 'на ревью'), 'work', { why: 'review' }],
    ['in the queue with a live tab', card('t7', 'в очереди', { run: { started: 1, gone: false } }), 'work'],
    ['in the queue, nothing holds it', card('t7', 'в очереди', { depends: ['t1'] }), 'ready', { act: 'run' }],
    ['after a card in work', card('t7', 'в очереди', { depends: ['t1', 't2'] }), 'blocked', { ids: ['t2'] }],
    ['after a card at the checker', card('t7', 'в очереди', { depends: ['t3'] }), 'blocked', { check: ['t3'] }],
    ['after a card that is not there', card('t7', 'в очереди', { depends: ['t9'] }), 'blocked', { gone: ['t9'] }],
    ['a draft', card('t7', 'в очереди', { draft: true }), 'blocked', { why: 'draft' }],
    [
      'a card for the person',
      card('t7', 'в очереди', { human: 'нужен человек' }),
      'wait',
      { why: 'human', act: 'open' },
    ],
    [
      'a card for the person after a card in work',
      card('t7', 'в очереди', { human: 'нужен человек', depends: ['t2'] }),
      'blocked',
      { ids: ['t2'] },
    ],
  ];
  it.each(CASES)('%s', (_what, c, group, row) => {
    const { name, row: got } = place(view([DONE, WORKS, CHECKED, c]), 't7');
    expect(name).toBe(group);
    if (row) expect(got).toMatchObject(row);
  });

  it('a card in work without a tab has no tab to go to', () => {
    expect(place(view([card('t7', 'в работе')]), 't7')).toEqual({ name: 'work', row: { id: 't7' } });
  });

  it.each([
    ['slot', 'blocked', 'slot'],
    ['load', 'blocked', 'load'],
    ['trust', 'blocked', 'trust'],
    ['file', 'blocked', 'file'],
    ['fail', 'ready', 'fail'],
  ])('a card of a wave that is %s', (st, group, why) => {
    const c = card('t7', 'в очереди');
    const wave = (state: string) => [{ id: 'w', phase: 'f1', state, items: [{ id: 't7', st, why: 't2' }] }];
    const { name, row } = place(view([WORKS, c], { waves: wave('run') }), 't7');
    expect([name, row?.why]).toEqual([group, why]);
    // The wave is over: nothing holds the card any more, and why it was not started is still said.
    const over = place(view([WORKS, c], { waves: wave('stopped') }), 't7');
    expect([over.name, over.row?.why]).toEqual(['ready', group === 'blocked' ? undefined : 'fail']);
  });

  it.each([
    ['лимит подписки', 'limit'],
    ['запись отклонена', 'refused'],
    ['', 'slot'],
  ])('a card that its wave holds without a place, «%s»', (text, why) => {
    const waves = [{ id: 'w', phase: 'f1', state: 'run', items: [{ id: 't7', st: 'slot', why: text }] }];
    expect(place(view([card('t7', 'в очереди')], { waves }), 't7').row!.why).toBe(why);
  });

  it('a card at work says what its wave knows of it: its tab is closed, a hand started it', () => {
    const wave = (it: Record<string, unknown>, state = 'run') => [
      { id: 'w', phase: 'f1', state, items: [{ id: 't7', why: '', ...it }] },
    ];
    const why = (waves: unknown, gone = false) =>
      place(view([card('t7', 'в работе', { run: { started: 9, gone } })], { waves }), 't7').row!.why;
    expect(why(wave({ st: 'closed' }), true)).toBe('closed');
    expect(why(wave({ st: 'closed' }, 'done'), true)).toBe('closed');
    // Started again since: the new tab is alive.
    expect(why(wave({ st: 'closed' }))).toBeUndefined();
    expect(why(wave({ st: 'run', manual: true }))).toBe('manual');
    expect(why(wave({ st: 'run' }))).toBeUndefined();
    // The running wave is the one that counts, whichever stands later in the list.
    expect(why([...wave({ st: 'run' }), ...wave({ st: 'closed' }, 'stopped')], true)).toBeUndefined();
  });

  it('the wave of the ready ones also takes a card that waits only for a check', () => {
    const after = (more: Record<string, unknown> = {}) => card('t7', 'в очереди', { depends: ['t3'], ...more });
    const free = (c: Card, more = {}, opt = {}) => {
      const v = view([DONE, WORKS, CHECKED, c], more, opt);
      expect(place(v, 't7').name).not.toBe('ready');
      return v.phases.f1!.free;
    };
    expect(free(after())).toEqual(['t7']);
    expect(free(after({ depends: ['t1', 't3'] }))).toEqual(['t7']);
    // What the wave does not take, it does not count.
    expect(free(after({ depends: ['t2', 't3'] }))).toEqual([]);
    expect(free(after({ depends: ['t3', 't404'] }))).toEqual([]);
    expect(free(after({ draft: true }))).toEqual([]);
    expect(free(after({ human: 'нужен человек' }))).toEqual([]);
    expect(free(after(), {}, { launches: () => false })).toEqual([]);
    expect(free(after(), {}, { starting: (id: string) => id === 't7' })).toEqual([]);
    const waves = (st: string) => [{ id: 'w', phase: 'f1', state: 'run', items: [{ id: 't7', st, why: '' }] }];
    expect(free(after(), { waves: waves('wait') })).toEqual([]);
    expect(free(after(), { waves: waves('off') })).toEqual(['t7']);
  });

  it.each(['в работе', 'в очереди'])('cards on credits, «%s»: one goes, one waits for its turn', (status) => {
    const going = { status: 'идёт', running: true };
    const v = view([card('t1', status), card('t2', status), card('t3', status)], {
      creditJobs: { t1: going, t2: { status: 'в очереди' }, t3: { status: 'идёт', running: false } },
    });
    expect(place(v, 't1')).toEqual({ name: 'work', row: { id: 't1', why: 'credits' } });
    expect(place(v, 't2')).toEqual({ name: 'blocked', row: { id: 't2', why: 'credits' } });
    // The runner of this job has died: nobody is at the card.
    expect(place(v, 't3').row!.why).toBeUndefined();
    // The wave does not take a card that credits hold.
    expect(v.phases.f1!.free).toEqual(status === 'в очереди' ? ['t3'] : []);
  });

  it('a card with a tab is at work, whatever its old job on credits says', () => {
    const c = card('t7', 'в работе', { run: { started: 9, gone: false } });
    const v = view([c], { creditJobs: { t7: { status: 'в очереди' } } });
    expect(place(v, 't7')).toEqual({ name: 'work', row: { id: 't7', act: 'go', since: 9 } });
  });

  it('a card made on credits has no tab to go to', () => {
    const run = { started: 9, gone: false, credits: true };
    const row = (status: string, more = {}, job = 'прошло') =>
      place(view([card('t7', status, { run, ...more })], { creditJobs: { t7: { status: job, running: true } } }), 't7')
        .row!;
    expect(row('готово', { grading: true })).toEqual({ id: 't7', why: 'check', since: 9 });
    expect(row('в работе', {}, 'идёт')).toEqual({ id: 't7', why: 'credits' });
  });

  it('a phase whose cards the main session makes has nothing to start', () => {
    const { name, row } = place(view([card('t1', 'в очереди')], {}, { launches: () => false }), 't1');
    expect([name, row!.why]).toEqual(['blocked', 'main']);
  });

  it('an agent that has stopped is marked', () => {
    const v = view(
      [card('t1', 'в работе', { run: { started: 1, gone: false } })],
      {},
      { stalls: { t1: { key: 'quiet', at: 77 } } },
    );
    expect(place(v, 't1')).toMatchObject({ name: 'work', row: { why: 'stuck', since: 77 } });
  });

  it('a record about another status of the card, or about its launch before this one, says nothing of it', () => {
    const row = (status: string, stall: Record<string, unknown>, more: Record<string, unknown> = {}) =>
      place(
        view([card('t1', status, { run: { started: 50, gone: false }, ...more })], {}, { stalls: { t1: stall } }),
        't1',
      ).row!;
    const works = { id: 't1', act: 'go', since: 50 };
    // The card waited in a wave for a card that stood, its tab was closed: it has begun to work since.
    expect(row('в работе', { key: 'dep:t9=пауза', at: 77, st: 'в очереди', run: 0 })).toEqual(works);
    expect(row('в работе', { key: 'gone', at: 77, st: 'пауза', run: 40 })).toEqual(works);
    expect(row('в работе', { key: 'quiet', at: 77, st: 'в работе', run: 40 })).toEqual(works);
    expect(row('в работе', { key: 'quiet', at: 77, st: 'в работе', run: 50 })).toEqual({
      ...works,
      why: 'stuck',
      since: 77,
    });
    // The time of a question is that of the question.
    expect(row('ждёт ответа', { key: 'ask', at: 77, st: 'ждёт ответа', run: 50 }).since).toBe(77);
    expect(row('ждёт ответа', { key: 'quiet', at: 77, st: 'в работе', run: 50 }).since).toBe(50);
  });

  it('a paused card that credits hold is not offered for a start', () => {
    const act = (job?: Record<string, unknown>) =>
      place(view([card('t1', 'пауза')], { creditJobs: job ? { t1: job } : {} }), 't1').row!.act;
    expect(act()).toBe('run');
    expect(act({ status: 'не прошло' })).toBe('run');
    expect(act({ status: 'в очереди' })).toBe('open');
    expect(act({ status: 'идёт', running: true })).toBe('open');
  });
});

describe('the board as a whole', () => {
  it('counts who waits and who works in all phases and names the current one', () => {
    const [a, b, c, d] = [
      card('t1', 'готово'),
      card('t2', 'ждёт ответа'),
      card('t3', 'в работе'),
      card('t4', 'в очереди'),
    ];
    const all = [a, b, c, d];
    const phases = [
      phase('f1', [a], { status: 'готова' }),
      phase('f2', [d], { status: 'запланирована' }),
      phase('f3', [b, c]),
    ];
    const v = view(all, { phases });
    expect(v.totals).toEqual({ wait: 1, work: 1 });
    expect(v.current).toBe('f3');
    // Nobody works: the first phase that is not done.
    expect(view([a, d], { phases: [phases[0], phases[1]] }).current).toBe('f2');
    // All are done: the last one.
    expect(view([a], { phases: [phases[0]] }).current).toBe('f1');
    expect(view([], { phases: [] }).current).toBe('');
  });

  it('a card of the inbox that waits for the person is not lost', () => {
    const c = card('t1', 'ждёт ответа', { phase: 'f77' });
    const v = view([c], { phases: [phase('f1', [])], inbox: ['t1'] });
    expect(v.inbox.wait.map((r) => r.id)).toEqual(['t1']);
    expect(v.totals.wait).toBe(1);
  });
});

const open: { stop: () => void; dir: string }[] = [];
afterEach(() => {
  for (const o of open.splice(0)) {
    o.stop();
    fs.rmSync(o.dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-view-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});

/** The main part of the plugin on a board of these files; no agent is started. */
function plugin(
  files: Record<string, string>,
  saved: (key: string) => Record<string, unknown> = () => ({}),
  o: { refused?: string } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-view-'));
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  trustFolders(DATA, project);
  const key = require('../../plugins/roadmap/project-key.js').keyOf(project);
  let bag: any = { maxRuns: 1, ...saved(key) };
  const tabs: any[] = [];
  const api = require('../../plugins/roadmap/main.js')({
    id: 'roadmap',
    project: { id: 'p1', name: 'shop', path: project },
    dataDir: data,
    log: () => {},
    settings: {
      get: () => structuredClone(bag),
      set: (v: any) => (o.refused ? { refused: o.refused } : (bag = structuredClone(v))),
    },
    send: () => true,
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ ok: true }),
    terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
    onState: () => () => {},
    openTab: async (o: any) => {
      const tab = {
        sid: `s${tabs.length + 1}`,
        kind: o.kind,
        state: 'working',
        alive: true,
        pid: 4,
        ownTitle: o.title,
      };
      tabs.push(tab);
      return { session: structuredClone(tab) };
    },
    showTab: async () => ({ ok: true }),
    notify: () => {},
  });
  open.push({ stop: () => api.stop('test'), dir });
  return {
    api,
    root,
    tabs,
    hash: () =>
      Object.fromEntries(
        fs
          .readdirSync(root)
          .sort()
          .map((f) => [
            f,
            crypto
              .createHash('sha256')
              .update(fs.readFileSync(path.join(root, f)))
              .digest('hex'),
          ]),
      ),
  };
}
const cardFile = (id: string, status: string, more = '', ph = 'f1') =>
  `---\nid: ${id}\nphase: ${ph}\nstatus: ${status}\nkind: сделать\nagent: claude\nmodel: sonnet\n${more || 'depends: []'}\nhuman: без человека\ncreated: 2026-12-01 09:00\n---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: \`type ${id}.txt\`.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;
const PHASE =
  '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase of the test.\nПризнаки готовности:\n- [x] one\n- [ ] two\n';

describe('the main part of the plugin', () => {
  it('gives the groups with the board and does not change the files', async () => {
    const p = plugin({
      'f1.md': PHASE,
      't1.md': cardFile('t1', 'готово'),
      't2.md': cardFile('t2', 'ждёт ответа'),
      't3.md': cardFile('t3', 'в очереди', 'depends: [t1]'),
      't4.md': cardFile('t4', 'в очереди', 'depends: [t2, t99]'),
      't5.md': cardFile('t5', 'в очереди', 'depends: []', 'f9'),
      't6.md': cardFile('t6', 'в очереди', 'depends: []\ndraft: да'),
    });
    const before = p.hash();
    const b = await p.api.handle('board');
    const g = b.view.phases.f1;
    expect(g.done).toEqual(['t1']);
    expect(g.wait.map((r: Row) => r.id)).toEqual(['t2']);
    expect(g.ready.map((r: Row) => r.id)).toEqual(['t3']);
    expect(g.blocked).toMatchObject([
      { id: 't4', why: 'after', ids: ['t2', 't99'], gone: ['t99'] },
      { id: 't6', why: 'draft' },
    ]);
    // The phase of this card has no file: it stands in the inbox.
    expect(b.view.inbox.ready.map((r: Row) => r.id)).toEqual(['t5']);
    const all = [...idsOf(g), ...idsOf(b.view.inbox)].sort();
    expect(all).toEqual(b.cards.map((c: Card) => c.id).sort());
    expect(p.hash()).toEqual(before);
  });

  it.each([
    ['uk', 'чекає відповіді', 'в черзі', 'готово'],
    ['en', 'awaiting answer', 'queued', 'done'],
    ['de', 'wartet auf Antwort', 'in Warteschlange', 'fertig'],
  ])('reads a board in %s the same way', async (lang, ask, queue, done) => {
    const p = plugin({
      'passport.md': `---\nlang: ${lang}\n---\n# Passport\n`,
      'f1.md': PHASE,
      't1.md': cardFile('t1', done),
      't2.md': cardFile('t2', ask),
      't3.md': cardFile('t3', queue, 'depends: [t1]'),
      't4.md': cardFile('t4', queue, 'depends: [t2]'),
    });
    const g = (await p.api.handle('board')).view.phases.f1;
    expect([g.done, g.wait, g.ready, g.blocked].map((x) => x.map((r: any) => r.id ?? r))).toEqual([
      ['t1'],
      ['t2'],
      ['t3'],
      ['t4'],
    ]);
  });

  it('tells the groups what it knows itself: a check, a phase without tabs, a card that stands', async () => {
    const p = plugin(
      {
        'f1.md': PHASE,
        // The checker has sent this card back: "done" in the file is not yet done for those that wait for it.
        't1.md': cardFile('t1', 'готово', 'depends: []\nchecked: нужна доработка, круг 1'),
        't2.md': cardFile('t2', 'в очереди', 'depends: [t1]'),
        't3.md': cardFile('t3', 'в работе'),
        'f2.md': PHASE.replace('id: f1', 'id: f2\nsolo: да'),
        't4.md': cardFile('t4', 'в очереди', 'depends: []', 'f2'),
      },
      (key) => ({ stalls: { [key]: { t3: { key: 'quiet', why: 'silent', at: 77 } } } }),
    );
    const { f1, f2 } = (await p.api.handle('board')).view.phases;
    expect(f1.blocked).toEqual([{ id: 't2', why: 'after', ids: ['t1'], check: ['t1'] }]);
    expect(f1.work).toMatchObject([{ id: 't3', why: 'stuck', since: 77 }]);
    expect(f2.blocked).toEqual([{ id: 't4', why: 'main' }]);
    expect([f1.free, f2.free]).toEqual([['t2'], []]);
  });

  it('the number on the button is what the wave of the ready ones takes', async () => {
    const p = plugin({
      'f1.md': PHASE,
      't1.md': cardFile('t1', 'готово'),
      't2.md': cardFile('t2', 'в очереди', 'depends: [t1]'),
      't3.md': cardFile('t3', 'в очереди', 'depends: [t2]'),
      't4.md': cardFile('t4', 'в очереди', 'depends: []\ndraft: да'),
      't5.md': cardFile('t5', 'в очереди'),
      't6.md': cardFile('t6', 'пауза'),
      't7.md': `${cardFile('t7', 'в очереди')}`.replace('без человека', 'нужен человек'),
      // After a card that is done but not through its check: these wait in the wave and start by themselves.
      't8.md': cardFile('t8', 'готово', 'depends: []\nchecked: нужна доработка, круг 1'),
      't9.md': cardFile('t9', 'в очереди', 'depends: [t1, t8]'),
      't10.md': cardFile('t10', 'в очереди', 'depends: [t6, t8]'),
      't11.md': cardFile('t11', 'в очереди', 'depends: [t8, t404]'),
      't12.md': cardFile('t12', 'в очереди', 'depends: [t8]\ndraft: да'),
      't13.md': `${cardFile('t13', 'в очереди', 'depends: [t8]')}`.replace('без человека', 'нужен человек'),
    });
    const g0 = (await p.api.handle('board')).view.phases.f1;
    expect(g0.ready.map((r: Row) => r.id)).toEqual(['t2', 't5']);
    expect(g0.free).toEqual(['t2', 't5', 't9']);
    // The board of the test has no review card: the check of the roadmap asks first, the person starts anyway.
    const w = await p.api.handle('wave', 'f1', 'free', []);
    if (w.error) expect((await p.api.handle('waveForce', 'f1')).error).toBeUndefined();
    const b = await p.api.handle('board');
    expect(b.waves[0].items.map((x: any) => x.id)).toEqual(g0.free);
    // One place: one card is in work, the other says that it waits for a place.
    const g = b.view.phases.f1;
    expect([g.ready, g.free]).toEqual([[], []]);
    expect(g.blocked.find((x: Row) => x.why === 'slot')).toBeTruthy();
  });

  it('a card sent to credits waits there for its turn, nobody works at it', async () => {
    const p = plugin({ 'f1.md': PHASE, 't1.md': cardFile('t1', 'в очереди'), 't2.md': cardFile('t2', 'в очереди') });
    const pick = (id: string) => ({ id, model: 'sonnet', effort: 'низкое', budget: '3' });
    const sent = await p.api.handle('creditsPhase', 'f1', [pick('t1'), pick('t2')]);
    expect(sent.sent.map((x: any) => x.card)).toEqual(['t1', 't2']);
    const b = await p.api.handle('board');
    expect(b.cards.map((c: Card) => [c.status, b.creditJobs[c.id].status])).toEqual([
      ['в работе', 'в очереди'],
      ['в работе', 'в очереди'],
    ]);
    const g = b.view.phases.f1;
    expect(g.work).toEqual([]);
    expect(g.blocked).toEqual([
      { id: 't1', why: 'credits' },
      { id: 't2', why: 'credits' },
    ]);
    expect(b.view.totals).toEqual({ wait: 0, work: 0 });
  });

  it.each(['free', 'all', 'sel'])('the wave, mode %s, does not take a card that waits on credits', async (mode) => {
    const p = plugin({ 'f1.md': PHASE, 't1.md': cardFile('t1', 'в очереди'), 't2.md': cardFile('t2', 'в очереди') });
    expect((await p.api.handle('creditsSend', 't1')).error).toBeUndefined();
    // The person has put the card back into the queue, its job is still there.
    fs.writeFileSync(path.join(p.root, 't1.md'), cardFile('t1', 'в очереди'));
    const g = (await p.api.handle('board')).view.phases.f1;
    expect([g.free, g.blocked]).toEqual([['t2'], [{ id: 't1', why: 'credits' }]]);
    let w = await p.api.handle('wave', 'f1', mode, ['t1', 't2']);
    if (w.error) w = await p.api.handle('waveForce', 'f1');
    expect(w.error).toBeUndefined();
    expect(w.wave.items.map((x: any) => x.id)).toEqual(['t2']);
    expect(w.wave.skipped).toEqual([{ id: 't1', why: 'credits' }]);
  });

  it('a wave that stands because the state is not saved says so', async () => {
    const files = { 'f1.md': PHASE, 't1.md': cardFile('t1', 'в очереди'), 't2.md': cardFile('t2', 'в очереди') };
    const p = plugin(files, undefined, { refused: 'too big' });
    const w = await p.api.handle('wave', 'f1', 'free', []);
    if (w.error) await p.api.handle('waveForce', 'f1');
    // The refusal comes with the first look at the board, so no card is started.
    await expect
      .poll(async () => (await p.api.handle('board')).view.phases.f1.blocked, { timeout: 3000 })
      .toEqual([
        { id: 't1', why: 'refused' },
        { id: 't2', why: 'refused' },
      ]);
    expect(p.tabs).toEqual([]);
  });
});
