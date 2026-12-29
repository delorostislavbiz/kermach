// The replay runner of the transcripts (docs/main-design.md §7.6): the rename map of S5 and the divergences, the added
// records of D-025 among them. A renamed call is compared exactly, and a record the app adds is green only when an
// entry names it.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { adjusted, firstDifference } = req('../transcripts/replay.cjs');
const { meaning, limitsLists } = req('../transcripts/meaning.cjs');

const launch = (index: number) => ({ k: 'launch', index, code: 0 });
const step = (name: string) => ({ k: 'step', name });
const ipc = (win: string, ch: string, args: unknown[], answer: unknown, kind = 'invoke') => ({
  k: 'ipc',
  win,
  ch,
  kind,
  args,
  answer,
});
const grants = (args: unknown[]) => ipc('projects', 'credits:grants', args, { grants: [] });
const called = (args: unknown[]) => ipc('projects', 'plugin:call', ['credits', 'credits:grants', args], { grants: [] });
const MOVED = [
  { about: 'a note, not a rename' },
  { from: 'credits:grants', kind: 'invoke', to: 'plugin:call', args: ['credits', 'credits:grants', '$args'] },
  {
    from: 'markdown:watch',
    kind: 'send',
    to: 'plugin:call',
    toKind: 'invoke',
    args: ['markdown', 'markdown:watch', '$args'],
  },
];
const added = ipc('projects', 'plugin:call', [7, null, []], { error: 'окно без проекта' });
const ADD = [{ id: 'D-025', session: 's', launch: 0, step: 'b', add: added }];
const diff = (base: unknown[], now: unknown[], moved: unknown[] = MOVED, divs: unknown[] = []) =>
  firstDifference('s', meaning(adjusted('s', base, moved, divs)), meaning(now));

describe('replay: the rename map', () => {
  it('an old channel is compared as its plugin:call, with its own arguments', () => {
    const base = [launch(0), step('a'), grants(['list', null])];
    expect(adjusted('s', base, MOVED, [])[2]).toEqual(called(['list', null]));
    expect(diff(base, [launch(0), step('a'), called(['list', null])])).toBeNull();
  });
  it('other arguments or another answer stay red', () => {
    const base = [launch(0), step('a'), grants(['list', null])];
    expect(diff(base, [launch(0), step('a'), called(['list'])])).not.toBeNull();
    expect(diff(base, [launch(0), step('a'), { ...called(['list', null]), answer: { grants: [1] } }])).not.toBeNull();
    // Without its rename the old channel is red against the new call.
    expect(diff(base, [launch(0), step('a'), called(['list', null])], [])).not.toBeNull();
  });
  it('a send that became an invoke (D-018) takes the new kind', () => {
    const r = adjusted(
      's',
      [launch(0), step('a'), ipc('project:<p1>', 'markdown:watch', ['a.md', true], undefined, 'send')],
      MOVED,
      [],
    )[2];
    expect(r).toMatchObject({
      ch: 'plugin:call',
      kind: 'invoke',
      args: ['markdown', 'markdown:watch', ['a.md', true]],
    });
  });
});

describe('replay: an entry limited to some windows', () => {
  const moved = [
    {
      from: 'auto:changed',
      kind: 'event',
      win: '^(projects|project:.+)$',
      to: 'plugin:event',
      payload: { id: 'automations', event: 'changed', payload: '$payload' },
    },
  ];
  const ev = (win: string) => ({ k: 'event', win, ch: 'auto:changed' });
  it("renames the event of the shared pages and keeps the plugin window's own", () => {
    const r = adjusted(
      's',
      [launch(0), step('a'), ev('projects'), ev('project:<p1>'), ev('plugin:automations')],
      moved,
      [],
    );
    expect(r.slice(2).map((x: any) => [x.win, x.ch])).toEqual([
      ['projects', 'plugin:event'],
      ['project:<p1>', 'plugin:event'],
      ['plugin:automations', 'auto:changed'],
    ]);
    expect(r[2].payload).toEqual({ id: 'automations', event: 'changed' });
  });
});

describe('replay: a new answer of one command (D-018)', () => {
  const watch = (answer?: unknown) => ({
    ...ipc('project:<p1>', 'plugin:call', ['markdown', 'markdown:watch', ['a.md', true]], answer),
    ...(answer === undefined ? { answer: undefined } : {}),
  });
  const base = [
    launch(0),
    step('a'),
    ipc('project:<p1>', 'markdown:watch', ['a.md', true], undefined, 'send'),
    called([]),
  ];
  const divs = [
    {
      id: 'D-018',
      session: 's',
      launch: 0,
      step: 'a',
      ch: 'plugin:call',
      call: 'markdown markdown:watch',
      answer: null,
    },
  ];
  it('sets the answer of that command only, in that launch', () => {
    const r = adjusted('s', base, MOVED, divs);
    expect(r[2]).toMatchObject({ kind: 'invoke', answer: null });
    expect(r[3]).toEqual(called([]));
    expect(adjusted('s', base, MOVED, [{ ...divs[0], launch: 1 }])[2].answer).toBeUndefined();
  });
  it('is red without the entry, green with it', () => {
    const now = [launch(0), step('a'), watch(null), called([])];
    expect(diff(base, now)).not.toBeNull();
    expect(diff(base, now, MOVED, divs)).toBeNull();
  });
});

describe('replay: a call that no longer throws (D-016)', () => {
  const threw = (kind: string) => ({
    k: 'ipc',
    n: 3,
    win: 'foreign',
    ch: 'term:seen',
    kind,
    args: [],
    threw: "Cannot destructure property 'sid' of 'undefined' as it is undefined.",
  });
  const base = [launch(0), step('a'), threw('send')];
  const now = [launch(0), step('a'), { k: 'ipc', n: 3, win: 'foreign', ch: 'term:seen', kind: 'send', args: [] }];
  const div = { id: 'D-016', session: 's', launch: 0, step: 'a', win: 'foreign', ch: 'term:seen', threw: null };
  it('takes the throw away and leaves a send without an answer', () => {
    const r = adjusted('s', base, MOVED, [div]);
    expect(r[2]).not.toHaveProperty('threw');
    expect(r[2]).not.toHaveProperty('answer');
  });
  it('is red without the entry, green with it, and an invoke gets its answer', () => {
    expect(diff(base, now)).not.toBeNull();
    expect(diff(base, now, MOVED, [div])).toBeNull();
    const inv = [launch(0), step('a'), { ...threw('invoke'), ch: 'term:seen' }];
    const r = adjusted('s', inv, MOVED, [{ ...div, answer: { error: 'x' } }]);
    expect(r[2]).toMatchObject({ answer: { error: 'x' } });
    expect(r[2]).not.toHaveProperty('threw');
  });
});

describe('replay: a journal line in another form (D-022)', () => {
  const logOf = (lines: string[]) => ({ k: 'log', file: 'main.log', lines });
  const base = [launch(0), step('a'), logOf(['[<pid>] [окно] <x × 100000>', 'другая'])];
  const now = [launch(0), step('a'), logOf(['[<pid>] [окно] <x × 2000>… (обрезано)', 'другая'])];
  const div = {
    id: 'D-022',
    session: 's',
    launch: 0,
    step: 'a',
    relog: { from: '[<pid>] [окно] <x × 100000>', to: '[<pid>] [окно] <x × 2000>… (обрезано)' },
  };
  it('is red without the entry, green with it', () => {
    expect(diff(base, now)).not.toBeNull();
    expect(diff(base, now, MOVED, [div])).toBeNull();
  });
  it('an entry that replaces nothing, or in another launch, is refused', () => {
    expect(() => adjusted('s', base, MOVED, [{ ...div, launch: 1 }])).toThrow(/replaces nothing/);
    expect(() => adjusted('s', base, MOVED, [{ ...div, relog: { from: 'нет', to: 'x' } }])).toThrow(/replaces nothing/);
  });
});

describe('replay: a part of the journal lines in another form (relog with "part")', () => {
  const logOf = (lines: string[]) => ({ k: 'log', file: 'main.log', lines });
  const base = [launch(0), step('a'), logOf(['a window 5): x', 'b window 5): x', 'другая'])];
  const now = [launch(0), step('a'), logOf(['a window 6): x', 'b window 6): x', 'другая'])];
  const div = {
    id: 'D-034',
    session: 's',
    launch: 0,
    step: 'a',
    relog: { from: 'window 5)', to: 'window 6)', part: true },
  };
  it('one entry replaces the substring in every line of the step', () => {
    expect(diff(base, now)).not.toBeNull();
    expect(diff(base, now, MOVED, [div])).toBeNull();
  });
  it('the substring is plain text, not a pattern', () => {
    const dot = { ...div, relog: { from: 'window .)', to: 'window 6)', part: true } };
    expect(() => adjusted('s', base, MOVED, [dot])).toThrow(/replaces nothing/);
  });
  it('an entry that replaces nothing, or with an empty substring, is refused', () => {
    expect(() => adjusted('s', base, MOVED, [{ ...div, launch: 1 }])).toThrow(/replaces nothing/);
    const none = { ...div, relog: { from: 'нет', to: 'x', part: true } };
    expect(() => adjusted('s', base, MOVED, [none])).toThrow(/replaces nothing/);
    const empty = { ...div, relog: { from: '', to: 'x', part: true } };
    expect(() => adjusted('s', base, MOVED, [empty])).toThrow(/without the launch, from or to/);
  });
  it('without "part" the line is still named whole', () => {
    const whole = { ...div, relog: { from: 'window 5)', to: 'window 6)' } };
    expect(() => adjusted('s', base, MOVED, [whole])).toThrow(/replaces nothing/);
  });
});

describe('replay: a journal line that is gone (D-034)', () => {
  const logOf = (lines: string[]) => ({ k: 'log', file: 'main.log', lines });
  const base = [launch(0), step('a'), logOf(['ушла', 'другая']), step('b'), logOf(['ушла'])];
  const now = (lines: string[]) => [launch(0), step('a'), logOf(lines), step('b'), logOf(['ушла'])];
  const div = { id: 'D-034', session: 's', launch: 0, step: 'a', unlog: 'ушла' };
  it('is red without the entry, green with it, and only in its step', () => {
    expect(diff(base, now(['другая']))).not.toBeNull();
    expect(diff(base, now(['другая']), MOVED, [div])).toBeNull();
    expect(diff(base, [...now(['другая']).slice(0, 4), logOf([])], MOVED, [div])).not.toBeNull();
  });
  it('a line that is still written, and another line that is gone, stay red', () => {
    expect(diff(base, now(['ушла', 'другая']), MOVED, [div])).not.toBeNull();
    expect(diff(base, now([]), MOVED, [div])).not.toBeNull();
  });
  it('an entry that takes away nothing, or is not whole, is refused', () => {
    const on = (d: object) => () => adjusted('s', base, MOVED, [{ ...div, ...d }]);
    expect(on({ launch: 1 })).toThrow(/takes away nothing/);
    expect(on({ unlog: 'уш' })).toThrow(/takes away nothing/);
    expect(on({ unlog: '' })).toThrow(/an unlog without/);
    expect(on({ launch: undefined })).toThrow(/an unlog without/);
  });
});

describe('replay: new keys of a dictionary (D-039)', () => {
  const dict = (words: Record<string, string> | null) =>
    ipc('projects', 'settings:dict', [], words && { lang: 'uk', dict: words }, 'sync');
  const base = [launch(0), step('a'), dict({ a: '1', b: '2' }), launch(1), step('a'), dict(null)];
  const now = (words: Record<string, string>) => [launch(0), step('a'), dict(words), launch(1), step('a'), dict(null)];
  const div = {
    id: 'D-039',
    session: 's',
    launch: 0,
    step: 'a',
    win: 'projects',
    ch: 'settings:dict',
    insert: { field: 'dict', after: 'a', keys: { n: '3' } },
  };
  it('a new key is red without the entry and green with it', () => {
    expect(diff(base, now({ a: '1', n: '3', b: '2' }))).not.toBeNull();
    expect(diff(base, now({ a: '1', n: '3', b: '2' }), MOVED, [div])).toBeNull();
  });
  it('another text, a key more, a key less and a changed old text stay red', () => {
    for (const words of [
      { a: '1', n: '4', b: '2' },
      { a: '1', n: '3', m: '4', b: '2' },
      { a: '1', b: '2' },
      { a: '1', n: '3', b: '5' },
    ] as Record<string, string>[])
      expect(diff(base, now(words), MOVED, [div]), JSON.stringify(words)).not.toBeNull();
  });
  it('an entry that inserts nothing, or a key the baseline has, is refused', () => {
    const on = (d: object) => () => adjusted('s', base, MOVED, [{ ...div, ...d }]);
    expect(on({ launch: 1 })).toThrow(/inserts nothing/);
    expect(on({ insert: { ...div.insert, after: 'x' } })).toThrow(/inserts nothing/);
    expect(on({ insert: { ...div.insert, keys: { b: '3' } } })).toThrow(/the baseline has/);
    expect(on({ insert: { ...div.insert, keys: {} } })).toThrow(/an insert without/);
    expect(on({ win: undefined })).toThrow(/an insert without/);
  });
  it('a key that is gone is red without its entry and green with it, and nothing else may differ (D-090)', () => {
    const { insert: _i, ...at } = div;
    const gone = { ...at, id: 'D-090', remove: { field: 'dict', keys: ['a'] } };
    expect(diff(base, now({ b: '2' }))).not.toBeNull();
    expect(diff(base, now({ b: '2' }), MOVED, [gone])).toBeNull();
    for (const words of [{ a: '1', b: '2' }, { b: '3' }, {}] as Record<string, string>[])
      expect(diff(base, now(words), MOVED, [gone]), JSON.stringify(words)).not.toBeNull();
    const on = (d: object) => () => adjusted('s', base, MOVED, [{ ...gone, ...d }]);
    expect(on({ launch: 1 })).toThrow(/removes nothing/);
    expect(on({ remove: { field: 'dict', keys: ['x'] } })).toThrow(/the baseline has not/);
    expect(on({ remove: { field: 'dict', keys: [] } })).toThrow(/a remove without/);
  });
});

describe('replay: old keys of a dictionary, gone or with another text (divergences: D-098, D-100)', () => {
  const dict = (words: Record<string, unknown>) =>
    ipc('projects', 'settings:dict', [], { lang: 'uk', dict: words }, 'sync');
  const base = [launch(0), step('a'), dict({ a: '1', b: ['2', '3', '4'], c: '5' }), launch(1), step('a'), dict({})];
  const now = (words: Record<string, unknown>) => [launch(0), step('a'), dict(words), launch(1), step('a'), dict({})];
  const at = { id: 'D-098', session: 's', launch: 0, step: 'a', win: 'projects', ch: 'settings:dict' };
  const change = {
    field: 'dict',
    keys: { a: { from: '1', to: null }, b: { from: ['2', '3', '4'], to: ['2', '3', '6'] } },
  };
  const div = { ...at, change };
  it('is red without the entry and green with it', () => {
    expect(diff(base, now({ b: ['2', '3', '6'], c: '5' }))).not.toBeNull();
    expect(diff(base, now({ b: ['2', '3', '6'], c: '5' }), MOVED, [div])).toBeNull();
  });
  it('a key that stays, another text and a change that is not named stay red', () => {
    for (const words of [
      { a: '1', b: ['2', '3', '6'], c: '5' },
      { b: ['2', '3', '7'], c: '5' },
      { b: ['2', '3', '6'], c: '8' },
      { b: ['2', '3', '6'] },
    ] as Record<string, unknown>[])
      expect(diff(base, now(words), MOVED, [div]), JSON.stringify(words)).not.toBeNull();
  });
  it('an entry that changes nothing, or whose old text is not the recorded one, is refused', () => {
    const on = (d: object) => () => adjusted('s', base, MOVED, [{ ...div, ...d }]);
    const keys = (k: object) => on({ change: { field: 'dict', keys: k } });
    expect(on({ step: 'b' })).toThrow(/changes nothing/);
    expect(keys({ a: { from: '9', to: '2' } })).toThrow(/not the old text of a/);
    expect(keys({ x: { from: '1', to: '2' } })).toThrow(/not the old text of x/);
    expect(keys({ a: { from: '1', to: '1' } })).toThrow(/a change without/);
    expect(keys({})).toThrow(/a change without/);
    expect(keys({ a: { to: '2' } })).toThrow(/a change without/);
    expect(keys({ a: { from: '1' } })).toThrow(/a change without/);
    expect(on({ launch: undefined })).toThrow(/a change without/);
  });
  it('is applied after the inserts, so a new key may stand after one that is gone', () => {
    const insert = { ...at, insert: { field: 'dict', after: 'a', keys: { n: '0' } } };
    expect(diff(base, now({ n: '0', b: ['2', '3', '6'], c: '5' }), MOVED, [div, insert])).toBeNull();
  });
});

describe('replay: added records (D-025)', () => {
  const base = [launch(0), step('a'), grants([]), step('b'), grants([7]), launch(1), step('b')];
  const now = (extra: unknown[], at: 'b0' | 'b1' = 'b0') => [
    launch(0),
    step('a'),
    called([]),
    step('b'),
    called([7]),
    ...(at === 'b0' ? extra : []),
    launch(1),
    step('b'),
    ...(at === 'b1' ? extra : []),
  ];
  it('a record the app adds is red without an entry', () => {
    expect(diff(base, now([added]))).not.toBeNull();
  });
  it('the entry puts it at the end of its step of its launch, and then it is green', () => {
    const r = adjusted('s', base, MOVED, ADD);
    expect(r[5]).toEqual(added);
    expect(diff(base, now([added]), MOVED, ADD)).toBeNull();
  });
  it('the same record in another launch or another answer is red', () => {
    expect(diff(base, now([added], 'b1'), MOVED, ADD)).not.toBeNull();
    expect(diff(base, now([{ ...added, answer: { error: 'x' } }]), MOVED, ADD)).not.toBeNull();
  });
  it('an entry whose record the app does not make is red', () => {
    expect(diff(base, now([]), MOVED, ADD)).not.toBeNull();
  });
  it('an added journal line is compared with the lines of its step', () => {
    const line = (l: string) => ({ k: 'log', file: 'main.log', lines: [l] });
    const divs = [{ id: 'D-025', session: 's', launch: 0, step: 'b', add: line('[<pid>] вызов plugin:call отклонён') }];
    expect(diff(base, now([line('[<pid>] вызов plugin:call отклонён')]), MOVED, divs)).toBeNull();
    expect(diff(base, now([line('[<pid>] вызов plugin:call отклонён')]))).not.toBeNull();
  });
  it('an entry without an id, a session or a step is refused', () => {
    expect(() => adjusted('s', base, MOVED, [{ session: 's', step: 'b', add: added }])).toThrow(/divergences.json/);
  });
});

describe('replay: dropped records (D-027)', () => {
  // Two old channels became one: the page that sends every channel sends the new one once where it sent both.
  const merged = [
    { from: 'tasks:look', kind: 'sync', to: 'pluginWin:look' },
    { from: 'dashboard:look', kind: 'sync', to: 'pluginWin:look' },
  ];
  const look = (ch: string) => ipc('foreign', ch, [], null, 'sync');
  const base = [
    launch(0),
    step('a'),
    look('tasks:look'),
    look('dashboard:look'),
    launch(1),
    step('a'),
    look('tasks:look'),
  ];
  const now = [launch(0), step('a'), look('pluginWin:look'), launch(1), step('a'), look('pluginWin:look')];
  const DROP = [{ id: 'D-027', session: 's', launch: 0, step: 'a', win: 'foreign', drop: 'tasks:look' }];
  it('is red without the entry: the baseline has one call more', () => {
    expect(diff(base, now, merged)).not.toBeNull();
  });
  it('takes away the calls of that old channel, in that launch, step and window only', () => {
    const r = adjusted('s', base, merged, DROP);
    expect(r.filter((x: any) => x.k === 'ipc').map((x: any) => x.ch)).toEqual(['pluginWin:look', 'pluginWin:look']);
    expect(diff(base, now, merged, DROP)).toBeNull();
    // In the other launch the call of tasks:look stays: dropping it there too leaves the launch with none.
    const both = [...DROP, { ...DROP[0], launch: 1 }];
    expect(diff(base, now, merged, both)).not.toBeNull();
  });
  it('an entry that takes away nothing, or names no window or launch, is refused', () => {
    expect(() => adjusted('s', base, merged, [{ ...DROP[0], step: 'b' }])).toThrow(/takes away nothing/);
    expect(() => adjusted('s', base, merged, [{ ...DROP[0], drop: 'auto:look' }])).toThrow(/takes away nothing/);
    const { win: _w, ...noWin } = DROP[0];
    expect(() => adjusted('s', base, merged, [noWin])).toThrow(/divergences.json/);
  });
});

/** A `list` of main over its connection, with the answer. */
const list = (id: number, sessions: unknown[] = [], conn = 'window:main <pid>') => [
  { k: 'daemon', conn, dir: 'c2d', msg: { id, cmd: 'list' } },
  { k: 'daemon', conn, dir: 'd2c', msg: { id, ok: true, sessions } },
];
const plugin = (id: string, cmd: string, win = 'project:<p1>') => ipc(win, 'plugin:call', [id, cmd, []], {});

// divergence: D-057
describe('replay: a dropped command of a plugin and its `list` (D-057)', () => {
  const base = [launch(0), step('a'), plugin('roadmap', 'sync'), ...list(1), plugin('git', 'status2'), step('b')];
  const now = [launch(0), step('a'), plugin('git', 'status2'), step('b')];
  const DROP = {
    id: 'D-057',
    session: 's',
    launch: 0,
    step: 'a',
    win: 'project:<p1>',
    drop: 'plugin:call',
    call: 'roadmap sync',
    lists: 1,
  };
  it('takes away that command and its `list`, and no other command', () => {
    expect(diff(base, now)).not.toBeNull();
    expect(diff(base, now, [], [DROP])).toBeNull();
    // The other command stays compared.
    expect(diff(base, [launch(0), step('a'), step('b')], [], [DROP])).not.toBeNull();
  });
  it('a drop of plugin:call without its command is refused: it would take away the calls of every plugin', () => {
    const { call: _c, ...all } = DROP;
    expect(() => adjusted('s', base, [], [all])).toThrow(/a drop of plugin:call without "call"/);
    expect(() => adjusted('s', base, [], [{ ...DROP, call: 'roadmap lists' }])).toThrow(/takes away nothing/);
  });
  it('a `list` that the command does not account for stays; one that is not there, or has a session, is refused', () => {
    const { lists: _l, ...bare } = DROP;
    expect(diff(base, now, [], [bare])).toMatchObject({ channel: 'list' });
    expect(diff([...base.slice(0, 5), ...list(2), ...base.slice(5)], now, [], [DROP])).toMatchObject({
      channel: 'list',
    });
    expect(() => adjusted('s', base, [], [{ ...DROP, lists: 2 }])).toThrow(/fewer "list"/);
    const held = [launch(0), step('a'), plugin('roadmap', 'sync'), ...list(1, [{ sid: 'x' }]), step('b')];
    expect(() => adjusted('s', held, [], [DROP])).toThrow(/fewer "list"/);
    expect(() => adjusted('s', base, [], [{ ...DROP, lists: 0 }])).toThrow(/"lists"/);
  });
});

describe('replay: a drop of one journal line of a page', () => {
  const said = (line: string) => ({ k: 'ipc', win: 'project:<p1>', ch: 'term:log', kind: 'send', args: [line] });
  const base = [launch(0), step('a'), said('one'), said('two'), step('b')];
  const now = [launch(0), step('a'), said('two'), step('b')];
  const DROP = { id: 'D-090', session: 's', launch: 0, step: 'a', win: 'project:<p1>', drop: 'term:log', line: 'one' };
  it('takes away that line and no other', () => {
    expect(diff(base, now)).not.toBeNull();
    expect(diff(base, now, [], [DROP])).toBeNull();
    expect(diff(base, [launch(0), step('a'), step('b')], [], [DROP])).not.toBeNull();
  });
  it('is refused without the line, with a line nobody wrote, and with a line of another channel', () => {
    const { line: _l, ...all } = DROP;
    expect(() => adjusted('s', base, [], [all])).toThrow(/a drop of term:log without "line"/);
    expect(() => adjusted('s', base, [], [{ ...DROP, line: 'on' }])).toThrow(/takes away nothing/);
    expect(() => adjusted('s', base, [], [{ ...DROP, drop: 'auto:look' }])).toThrow(/of another channel/);
  });
});

describe('replay: the `list` that the plugin Limits asks for on its timer of 30 s (plugins/limits/window.js)', () => {
  const isNext = (win: string) => win.startsWith('project:');
  const limits = plugin('limits', 'get');
  const quiet = [launch(0), step('a'), limits, step('b')];
  const compare = (a: unknown[], b: unknown[], session = 'plugins', next = isNext) => {
    const [x, y] = [meaning(a, next), meaning(b, next)];
    limitsLists(session, x, y, next);
    return firstDifference(session, x, y);
  };
  it('is not compared in the step of `limits get`, on either side, and no longer holds the step it falls into', () => {
    const early = [launch(0), step('a'), limits, ...list(1), ...list(2), step('b')];
    const late = [launch(0), step('a'), step('b'), limits, ...list(1), ...list(2)];
    expect(compare(early, late)).toBeNull();
    expect(compare(late, early)).toBeNull();
    expect(firstDifference('plugins', meaning(early, isNext), meaning(late, isNext))).toMatchObject({
      channel: 'list',
    });
  });
  it('a `list` in a step without `limits get` is red', () => {
    expect(compare(quiet, [...quiet, ...list(1)])).toMatchObject({ channel: 'list' });
    // A `limits get` of the other side does not count.
    expect(compare([launch(0), step('a'), limits], [launch(0), step('a'), ...list(1)])).toMatchObject({
      channel: 'list',
    });
  });
  it('a `list` with a session, another command of the daemon and another connection are red', () => {
    const at = (...r: unknown[]) => [launch(0), step('a'), limits, ...r, step('b')];
    expect(compare(quiet, at(...list(1, [{ sid: 'x' }])))).toMatchObject({ channel: 'list' });
    expect(compare(quiet, at(...list(1, [{ sid: 'x' }]), ...list(2)))).toMatchObject({ channel: 'list' });
    const other = { k: 'daemon', conn: 'window:main <pid>', dir: 'c2d', msg: { id: 1, cmd: 'create' } };
    expect(compare(quiet, at(other))).toMatchObject({ channel: 'create' });
    expect(compare(quiet, at(...list(1, [], 'cli <pid>')))).toMatchObject({ channel: 'list' });
  });
  it('both sides ask in that step: compared as before, and so are the other sessions and the windows that are not new pages', () => {
    const at = (...r: unknown[]) => [launch(0), step('a'), limits, ...r, step('b')];
    expect(compare(at(...list(1)), at(...list(1)))).toBeNull();
    expect(compare(at(...list(1, [{ sid: 'x' }])), at(...list(1)))).toMatchObject({ channel: 'list' });
    expect(compare(quiet, at(...list(1)), 'agents')).toMatchObject({ channel: 'list' });
    expect(compare(quiet, at(...list(1)), 'plugins', () => false)).toMatchObject({ channel: 'list' });
  });
});

describe('replay: a plugin window that asks for its look again after settings:changed (run 49954022155)', () => {
  const win = 'plugin:automations';
  const look = (answer: unknown = null) => ipc(win, 'pluginWin:look', [], answer, 'sync');
  const dict = () => ipc(win, 'pluginWin:dict', [], null, 'sync');
  const base = [launch(0), step('a'), look(), dict()];
  it('the same question with the same answer counts once', () => {
    expect(diff(base, [launch(0), step('a'), look(), look(), dict(), dict()])).toBeNull();
  });
  it('another answer, no question, and a repeat of another call stay red', () => {
    const list = ipc(win, 'plugin:call', ['automations', 'auto:list', []], { items: [] });
    expect(diff(base, [launch(0), step('a'), look(), look({ kind: 'light' }), dict()])).not.toBeNull();
    expect(diff(base, [launch(0), step('a'), dict()])).not.toBeNull();
    expect(diff([...base, list], [...base, list, list])).not.toBeNull();
    // Another page that asks twice is counted.
    const page = ipc('projects', 'pluginWin:look', [], null, 'sync');
    expect(diff([...base, page], [...base, page, page])).not.toBeNull();
  });
});
