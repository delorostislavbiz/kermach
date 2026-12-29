// The Ukrainian dictionary of the session `settings` (step language-uk) without Electron: the recorded answer of
// settings:dict with the entries of divergences.json is plugins/translate/uk.json, key by key, in its order. A text that is
// added, taken out or changed in uk.json is red here in a second; the replay would say the same after a run of the app.
// How to declare it: node test/transcripts/declare-texts.cjs D-0xx (the header of that file).
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { adjusted } = req('../transcripts/replay.cjs');
const { TIME, WIN_PATH } = req('../transcripts/normalize.cjs');
// Asked for in each test: without the file the comparison below still says which keys are not declared.
const declare = () => req('../transcripts/declare-texts.cjs');
type Text = string | string[];
type Dict = Record<string, Text>;
type Entry = { id: string; insert?: { keys: Dict }; change?: { keys: object } };

const RECORDS = req('node:fs')
  .readFileSync(new URL('../transcripts/main/settings.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l: string) => JSON.parse(l));
const ENTRIES: Entry[] = req('../transcripts/divergences.json');
/** The dictionary of today, its texts as normalize.cjs writes them. */
const UK: Dict = JSON.parse(JSON.stringify(req('../../plugins/translate/uk.json')), (_k, v) =>
  typeof v === 'string' ? v.replace(TIME, '<time>').replace(WIN_PATH, '<path>') : v,
);

describe('transcripts: the Ukrainian dictionary', () => {
  const answered = adjusted('settings', RECORDS).filter(
    (r: any) => r.ch === 'settings:dict' && r.answer?.lang === 'uk',
  );
  it('is recorded once', () => {
    expect(answered.length).toBe(1);
  });
  it('is uk.json: every new, gone and changed text is in divergences.json', () => {
    const declared: Dict = answered[0].answer.dict;
    const same = (k: string) => JSON.stringify(declared[k]) === JSON.stringify(UK[k]);
    const how = 'run: node test/transcripts/declare-texts.cjs <the open id of docs/divergence-register.md>';
    expect(
      {
        added: Object.keys(UK).filter((k) => !(k in declared)),
        gone: Object.keys(declared).filter((k) => !(k in UK)),
        changed: Object.keys(UK).filter((k) => k in declared && !same(k)),
      },
      how,
    ).toEqual({ added: [], gone: [], changed: [] });
    // The replay compares the order of the keys too.
    expect(Object.keys(declared).join() === Object.keys(UK).join(), `the order of the keys; ${how}`).toBe(true);
  });
  it('the row of the register names every declared key, or its family as `a.b.*`', () => {
    const { unnamed } = declare();
    const ids = [...new Set(ENTRIES.filter((d) => d.insert || d.change).map((d) => d.id))];
    expect(ids).toContain('D-039');
    for (const id of ids) expect(unnamed(id), id).toEqual([]);
  });
});

describe('transcripts: the entries declare-texts.cjs writes', () => {
  const old: Dict = { a: '1', b: '2', c: ['x', 'y', 'z'], d: '4' };
  const on = (now: Dict) => {
    const entries = declare().entriesOf('D-099', old, now);
    const at = [
      { k: 'launch', index: 0, code: 0 },
      { k: 'step', name: 'language-uk' },
      { k: 'ipc', win: 'projects', ch: 'settings:dict', kind: 'sync', args: [], answer: { lang: 'uk', dict: old } },
    ];
    return { entries, dict: adjusted('settings', at, [], entries)[2].answer.dict };
  };
  it('make the old dictionary the new one, whatever changed, in the order of the new one', () => {
    for (const now of [
      { a: '1', n: '3', m: ['q', 'r', 's'], b: '2', c: ['x', 'y', 'z'], d: '4', z: '9' },
      { b: '2', c: ['x', 'y', 'w'], d: '5' },
      { a: '1', n: '3', c: ['x', 'y', 'z'], o: 'O' },
    ] as Dict[])
      expect(JSON.stringify(on(now).dict)).toBe(JSON.stringify(now));
  });
  it('are none for the same dictionary, and one insert for keys that stand together', () => {
    expect(on(old).entries).toEqual([]);
    const { entries } = on({ a: '1', n: '3', m: '4', b: '2', c: ['x', 'y', 'z'], d: '4' });
    expect(entries.map((e: any) => e.insert)).toEqual([{ field: 'dict', after: 'a', keys: { n: '3', m: '4' } }]);
  });
  it('refuse what they cannot say: a new key before every other, keys in another order', () => {
    expect(() => on({ n: '0', ...old })).toThrow(/the first key/);
    expect(() => on({ b: '2', a: '1', c: ['x', 'y', 'z'], d: '4' })).toThrow(/another order/);
  });
  it('replace the entries of that id and of that call only, at the end of the file, as they are formatted', () => {
    const { rewritten } = declare();
    const text = (entries: object[]) => `${JSON.stringify(entries, null, 2)}\n`;
    const other = { id: 'D-001', session: 's', step: 'x', add: { k: 'log' } };
    const same = { ...other, id: 'D-099' };
    const [mine] = on({ a: '1', n: '3', b: '2', c: ['x', 'y', 'z'], d: '4' }).entries;
    const [next] = on({ a: '1', b: '2', c: ['x', 'y', 'z'], d: '4', m: '5' }).entries;
    expect(rewritten(text([other, mine, same]), 'D-099', [next])).toBe(text([other, same, next]));
    expect(rewritten(text([other, mine]), 'D-099', [])).toBe(text([other]));
  });
  it('are laid out as the formatter does it: a list on one line of up to 120 signs, whatever its texts have in them', () => {
    // The expected lines are the output of `vp check --fix`.
    const fits = 'я'.repeat(120 - '        "n": ["{n}", ""],'.length);
    const entries = [
      { id: 'D-099', insert: { keys: { n: ['{n}', fits], m: ['{n}', `${fits}я`], o: ['[a]', '{b}', 'c "q"'] } } },
      { id: 'D-099', change: { keys: { p: { from: ['{n} a', '{n} b', '{n} c'], to: null } } } },
    ];
    const out: string = declare().rewritten('[]\n', 'D-099', entries);
    expect(JSON.parse(out)).toEqual(entries);
    expect(out.split('\n').filter((l) => /^ {8}/.test(l))).toEqual([
      `        "n": ["{n}", "${fits}"],`,
      '        "m": [',
      '          "{n}",',
      `          "${fits}я"`,
      '        ],',
      String.raw`        "o": ["[a]", "{b}", "c \"q\""]`,
      '        "p": {',
      '          "from": ["{n} a", "{n} b", "{n} c"],',
      '          "to": null',
      '        }',
    ]);
  });
  // The entries of the tests below stand on the recorded dictionary alone, not on what divergences.json declares today.
  const at = { session: 'settings', launch: 0, step: 'language-uk', win: 'projects', ch: 'settings:dict' };
  const recorded: Dict = RECORDS.find((r: any) => r.ch === at.ch && r.answer?.lang === 'uk').answer.dict;
  const [first, last] = [Object.keys(recorded)[0]!, Object.keys(recorded).at(-1)!];
  const put = (id: string, after: string, keys: Dict) => ({ id, ...at, insert: { field: 'dict', after, keys } });
  it('of an id on whose keys another id stands are not written: the error names the id to run it with', () => {
    const { declaredBy, entriesOf } = declare();
    const under = put('D-998', last, { 'zed.a': 'а' });
    for (const over of [
      put('D-999', 'zed.a', { 'zed.b': 'б' }),
      { id: 'D-999', ...at, change: { field: 'dict', keys: { 'zed.a': { from: 'а', to: 'б' } } } },
    ]) {
      const all = [under, over];
      expect(() => declaredBy('D-998', all)).toThrow(/zed\.a.*run it with D-999/);
      // The advice holds: the later id takes the next new key.
      const old = declaredBy('D-999', all);
      expect(old).toEqual({ ...recorded, 'zed.a': 'а' });
      expect(entriesOf('D-999', old, { ...old, 'zed.c': 'в' })).toEqual([put('D-999', 'zed.a', { 'zed.c': 'в' })]);
    }
  });
  it('stay where they are if the file says the same already, and go to its end if it does not', () => {
    const { declaring } = declare();
    const text = (entries: object[]) => `${JSON.stringify(entries, null, 2)}\n`;
    const { [first]: head, ...rest } = recorded;
    const now: Dict = { [first]: head!, 'zed.0': '0', ...rest, 'zed.a': 'а' };
    const [a, b] = [put('D-998', first, { 'zed.0': '0' }), put('D-999', last, { 'zed.a': 'а' })];
    for (const id of ['D-998', 'D-999']) expect(declaring(text([a, b]), id, now).text, id).toBe(text([a, b]));
    // Before the entry it stands on, as a merge may leave it, it has no place.
    const [under, over] = [put('D-998', last, { 'zed.a': 'а' }), put('D-999', 'zed.a', { 'zed.b': 'б' })];
    const both: Dict = { ...recorded, 'zed.a': 'а', 'zed.b': 'б' };
    expect(declaring(text([over, under]), 'D-999', both).text).toBe(text([under, over]));
    // Laid out in another way, it is written again.
    const loose = text([a, b]).replace('"zed.0": "0"', '"zed.0":  "0"');
    expect(declaring(loose, 'D-998', now).text).toBe(text([b, a]));
  });
});
