// The second driver of the transcripts (docs/renderer-design.md §7): the same sessions on the new pages. Here is the
// device, without Electron: the names of the new windows, the divergences of one kind of page, the fold of the first
// read, the twins, the switch, the testid helpers.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { FirstRead } from '../../contract/ipc/settings.ts';
import { parseSwitch } from '../../main/pages.ts';

const req = createRequire(import.meta.url);
const { pageName } = req('../transcripts/page-name.cjs');
const { SESSIONS, adjusted, firstDifference, twinsOfRun } = req('../transcripts/replay.cjs');
const { meaning } = req('../transcripts/meaning.cjs');
const { fold, pagesOf, twinNames, twinPages, twinProblems } = req('../transcripts/next-pages.cjs');
const { groupOf, outputsOf } = req('../transcripts/groups.cjs');
const { WIN_PATH } = req('../transcripts/normalize.cjs');
const { helpers } = req('../transcripts/drive.cjs');
const TRANSCRIPTS = path.join(import.meta.dirname, '..', 'transcripts');

const ROOT = path.join(TRANSCRIPTS, '..', '..');
const RU_JSON = 'plugins/translate/ru.json';
/** ru.json as a transcript holds it: a path in an example is written as the normalizer writes it. */
const ruDict = (): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(ROOT, RU_JSON), 'utf8'), (_key, value) =>
    typeof value === 'string' ? value.replace(WIN_PATH, '<path>') : value,
  );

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

describe('second driver: the names of the windows', () => {
  const name = (url: string, title = 'alpha — Kermach', type = 'window') =>
    pageName({ type, url, title, projectOf: (t: string) => (t === 'alpha — Kermach' ? 'p1' : '') });
  it('a new page has the name of the legacy page it replaces', () => {
    expect(name('kermach-app://app/renderer/dist/projects.html')).toBe('projects');
    expect(name('kermach-app://app/renderer/dist/project.html')).toBe('project:p1');
    expect(name('kermach-app://app/renderer/dist/project.html', 'no such project')).toBe('blank');
  });
  it('the legacy names stay', () => {
    expect(name('file:///C:/app/renderer/projects.html?a=1')).toBe('projects');
    expect(name('kermach-app://app/renderer/index.html#x')).toBe('project:p1');
    expect(name('')).toBe('project:p1');
    expect(name('', 'Kermach')).toBe('blank');
    expect(name('data:text/html,x')).toBe('foreign');
    expect(name('https://example.invalid/', '', 'webview')).toBe('guest');
    expect(name('file:///C:/app/main/legacy-storage.html')).toBe('legacy-storage');
    expect(name('file:///C:/app/plugins/tasks/page.html')).toBe('plugin:tasks');
    expect(name('file:///C:/app/renderer/other.html')).toBe('page:other.html');
  });
});

describe('second driver: a divergence of one kind of page', () => {
  const base = [launch(0), step('open'), ipc('projects', 'settings:get', [], { a: 1 })];
  const added = ipc('projects', 'settings:first', [], {});
  const on = (entry: object, pages?: string) =>
    adjusted('s', base, [], [{ id: 'D-036', session: 's', launch: 0, step: 'open', ...entry }], pages);
  it('"pages": "next" is not applied to a run on the legacy pages', () => {
    expect(on({ add: added, pages: 'next' })).toEqual(base);
    expect(on({ add: added, pages: 'next' }, 'legacy')).toEqual(base);
    // Nor is it refused there as an entry that does nothing.
    expect(on({ win: 'projects', drop: 'no:such', pages: 'next' })).toEqual(base);
    expect(on({ relog: { from: 'x', to: 'y' }, pages: 'next' })).toEqual(base);
    expect(on({ unlog: 'x', pages: 'next' })).toEqual(base);
    expect(on({ ch: 'settings:get', answer: { a: 2 }, pages: 'next' })).toEqual(base);
  });
  it('"steps" gives one answer to the steps it names and to no other', () => {
    const get = (answer: unknown) => ipc('projects', 'settings:get', [], answer);
    const three = [launch(0), step('a'), get(1), step('b'), get(1), step('c'), get(1)];
    const entry = {
      id: 'D-037',
      session: 's',
      launch: 0,
      steps: ['a', 'c'],
      win: 'projects',
      ch: 'settings:get',
      answer: 2,
    };
    expect(adjusted('s', three, [], [entry], 'next')).toEqual([
      launch(0),
      step('a'),
      get(2),
      step('b'),
      get(1),
      step('c'),
      get(2),
    ]);
    const refused = (more: object) => () => adjusted('s', three, [], [{ ...entry, ...more }], 'next');
    expect(refused({ steps: [] })).toThrow(/without id, session and step/);
    expect(refused({ step: 'b' })).toThrow(/without id, session and step/);
    expect(refused({ drop: 'settings:get' })).toThrow(/without id, session and step/);
  });
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'second-driver-'));
  const TMP_JSON = path.join(TMP, 'outside.json');
  fs.writeFileSync(TMP_JSON, '{}');
  afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));
  it('"$file" in an answer that is not a file of the repository is refused, on any pages and in any session', () => {
    const named = (value: unknown, more: object = {}) => {
      const answer = { lang: 'ru', dict: { $file: value, ...more } };
      return () => on({ session: 'other', ch: 'settings:get', answer, pages: 'next' });
    };
    expect(named(RU_JSON)).not.toThrow();
    for (const bad of ['plugins/translate/no-such.json', 'plugins/translate', '', '.', 7, null])
      expect(named(bad), String(bad)).toThrow(/"\$file" is not a file of the repository/);
    // A path out of the repository, though the file is there; and an absolute one.
    const self = `../${path.basename(ROOT)}/${RU_JSON}`;
    const outside = path.relative(ROOT, fs.realpathSync(TMP_JSON));
    for (const bad of [outside, TMP_JSON, path.join(ROOT, RU_JSON), self])
      expect(named(bad), bad).toThrow(/"\$file" is not a file of the repository/);
    expect(named(RU_JSON, { a: 'b' })).toThrow(/"\$file" stands alone/);
    expect(named('package.json')).not.toThrow();
    expect(named('CONTRIBUTING.md')).toThrow(/"\$file" is not JSON/);
  });
  it('"$file" in the answer of an added call is the content of the file; one changed key is red', () => {
    const add = read('settings:dict', { lang: 'ru', dict: { $file: RU_JSON } });
    const at = [launch(0), step('open')];
    const run = (dict: object) =>
      firstDifference(
        's',
        meaning(adjusted('s', at, [], [{ id: 'D-037', session: 's', launch: 0, step: 'open', add }])),
        meaning([...at, read('settings:dict', { lang: 'ru', dict })]),
      );
    const dict = ruDict();
    expect(run(dict)).toBeNull();
    const [key] = Object.keys(dict);
    expect(run({ ...dict, [key]: `${dict[key]}!` })).not.toBeNull();
  });
  it('"$file" in an added call is refused as in an answer; elsewhere in "add" it is a value like any other', () => {
    const add = read('settings:dict', { $file: 'plugins/translate/no-such.json' });
    expect(() => on({ session: 'other', add, pages: 'next' })).toThrow(/"\$file" is not a file of the repository/);
    const beside = read('settings:dict', { $file: RU_JSON, a: 'b' });
    expect(() => on({ add: beside })).toThrow(/"\$file" stands alone/);
    const value = { $file: RU_JSON };
    const files = { k: 'files', root: '<data>', files: { 'a.json': value } };
    const call = ipc('projects', 'x', [value], null);
    for (const record of [files, call]) expect(on({ add: record })).toEqual([...base, record]);
  });
  it('it is applied to a run on the new pages, and "pages": "legacy" is not', () => {
    expect(on({ add: added, pages: 'next' }, 'next')).toEqual([...base, added]);
    expect(on({ add: added, pages: 'legacy' }, 'next')).toEqual(base);
    expect(on({ add: added, pages: 'legacy' })).toEqual([...base, added]);
    expect(() => on({ win: 'projects', drop: 'no:such', pages: 'next' }, 'next')).toThrow(/takes away nothing/);
    expect(() => on({ unlog: 'x', pages: 'next' }, 'next')).toThrow(/takes away nothing/);
  });
  it('an entry without "pages" is applied to both', () => {
    expect(on({ add: added })).toEqual([...base, added]);
    expect(on({ add: added }, 'next')).toEqual([...base, added]);
  });
  it('another value of "pages" is refused, in any session', () => {
    expect(() => on({ session: 'other', add: added, pages: 'new' })).toThrow(/pages/);
  });
});

const FOLDED = req('../transcripts/folded.json');
const isProjects = (win: string) => win === 'projects';
const read = (ch: string, answer: unknown, win = 'projects') => ipc(win, ch, [], answer, 'sync');
const first = (answer: object, win = 'projects') => ipc(win, 'settings:first', [], answer);
const UK = { lang: 'uk', dict: { a: 'б' } };

describe('second driver: the fold of the first read (folded.json)', () => {
  /** The comparison as replay.cjs main makes it: `adds` are the entries of divergences.json for `settings:first`. */
  const diff = (base: unknown[], now: unknown[], adds: { step: string; [entry: string]: unknown }[] = []) => {
    const divs = adds.map((a) => ({ id: 'D-036', session: 's', launch: 0, pages: 'next', ...a }));
    const sides = fold(adjusted('s', base, [], divs, 'next'), now, FOLDED, isProjects);
    return firstDifference('s', meaning(sides.base, isProjects), meaning(sides.now, isProjects));
  };
  const base = [launch(0), step('open'), read('settings:look', null), read('settings:dict', UK)];

  it('each sync read of the projects window in the baselines of S5 has its field in the first read', () => {
    const map = new Map(FOLDED.map((m: any) => [m.ch, m.field]));
    const seen = new Set<string>();
    for (const s of ['start', 'settings', 'projects-window'])
      for (const l of fs.readFileSync(path.join(TRANSCRIPTS, 'main', `${s}.jsonl`), 'utf8').split('\n')) {
        const r = l ? JSON.parse(l) : {};
        if (r.k === 'ipc' && r.kind === 'sync' && r.win === 'projects') seen.add(r.ch);
      }
    expect(new Set(map.keys())).toEqual(seen);
    for (const field of map.values()) expect(Object.keys(FirstRead.fields)).toContain(field);
  });
  it('the same values are green; the call itself is one added record, its folded fields named', () => {
    const now = [launch(0), step('open'), first({ look: null, dict: UK, version: '<version>' })];
    const add = first({ look: '<folded>', dict: '<folded>', version: '<version>' });
    expect(diff(base, now, [{ step: 'open', add }])).toBeNull();
    // A field with no read of the baseline in the step is compared in the added record.
    expect(diff(base, now, [{ step: 'open', add: first({ look: '<folded>', dict: '<folded>' }) }])).not.toBeNull();
    // Without an entry the new call is red.
    expect(diff(base, now)).toMatchObject({ channel: 'settings:first', baseline: '(none)' });
  });
  it('another value is red, and the difference names the old channel with both values', () => {
    const now = [launch(0), step('open'), first({ look: null, dict: null })];
    const add = first({ look: '<folded>', dict: '<folded>' });
    expect(diff(base, now, [{ step: 'open', add }])).toMatchObject({
      channel: 'settings:dict',
      baseline: { answer: UK },
      actual: { answer: null },
    });
  });
  it('an answer changed on purpose is an entry on the old channel: the Russian dictionary, null in the baseline', () => {
    const RU = { lang: 'ru', dict: { a: 'б' } };
    const russian = [launch(0), step('open'), read('settings:look', null), read('settings:dict', null)];
    const now = [launch(0), step('open'), first({ look: null, dict: RU })];
    const add = { step: 'open', add: first({ look: '<folded>', dict: '<folded>' }) };
    expect(diff(russian, now, [add])).toMatchObject({ channel: 'settings:dict', baseline: { answer: null } });
    const entry = { step: 'open', ch: 'settings:dict', win: 'projects' };
    expect(diff(russian, now, [add, { ...entry, answer: RU }])).toBeNull();
    // The entry is compared too: another dictionary in it is red.
    expect(diff(russian, now, [add, { ...entry, answer: UK }])).toMatchObject({ channel: 'settings:dict' });
  });
  it('an answer may name a file of the repository: compared with all of it, one changed key is red and named', () => {
    const russian = [launch(0), step('open'), read('settings:look', null), read('settings:dict', null)];
    const add = { step: 'open', add: first({ look: '<folded>', dict: '<folded>' }) };
    const entry = {
      step: 'open',
      ch: 'settings:dict',
      win: 'projects',
      answer: { lang: 'ru', dict: { $file: RU_JSON } },
    };
    const on = (dict: object) =>
      diff(russian, [launch(0), step('open'), first({ look: null, dict: { lang: 'ru', dict } })], [add, entry]);
    const dict = ruDict();
    expect(on(dict)).toBeNull();
    const [key] = Object.keys(dict);
    const changed = { ...dict, [key]: `${dict[key]}!` };
    // Both sides of the difference are dictionaries: the file's content, not its name.
    expect(on(changed)).toMatchObject({
      channel: 'settings:dict',
      baseline: { answer: { lang: 'ru', dict } },
      actual: { answer: { lang: 'ru', dict: changed } },
    });
    const { [key]: _gone, ...less } = dict;
    expect(on(less)).toMatchObject({ channel: 'settings:dict' });
    expect(on({ ...dict, 'no.such.key': 'x' })).toMatchObject({ channel: 'settings:dict' });
  });
  it('a read of the baseline that the new page did not ask for in that step is red', () => {
    const add = first({ look: '<folded>' });
    expect(diff(base, [launch(0), step('open'), first({ look: null })], [{ step: 'open', add }])).toMatchObject({
      channel: 'settings:dict',
      actual: '(none)',
    });
    // Asked in another step, or in another window, or refused: the same.
    expect(diff(base, [launch(0), step('open'), step('next'), first({ look: null, dict: UK })])).not.toBeNull();
    expect(diff(base, [launch(0), step('open'), first({ look: null, dict: UK }, 'project:<p1>')])).not.toBeNull();
    expect(diff(base, [launch(0), step('open'), first({ error: 'no' })])).toMatchObject({ channel: 'settings:dict' });
  });
  it('repeats of one value count once on both sides; a change of the value in a step does not', () => {
    const parts = { look: null, dict: UK };
    const add = first({ look: '<folded>', dict: '<folded>' });
    const twice = [...base, read('settings:look', null), read('settings:dict', UK)];
    expect(diff(twice, [launch(0), step('open'), first(parts)], [{ step: 'open', add }])).toBeNull();
    const adds = [0, 1].map(() => ({ step: 'open', add }));
    expect(diff(base, [launch(0), step('open'), first(parts), first(parts)], adds)).toBeNull();
    const changed = [...base, read('settings:dict', null)];
    expect(diff(changed, [launch(0), step('open'), first(parts)], [{ step: 'open', add }])).toMatchObject({
      channel: 'settings:dict',
      baseline: { answer: null },
      actual: '(none)',
    });
    expect(diff(changed, [launch(0), step('open'), first(parts), first({ look: null, dict: null })], adds)).toBeNull();
  });
  describe('the sync reads the run makes itself (a sweep of the bridge) are not folded', () => {
    const add = { step: 'open', add: first({ look: '<folded>' }) };
    const look = read('settings:look', null);
    const open = [launch(0), step('open')];
    const swept = [...open, look, look, look, look];

    it('four reads of the sweep and one of the page: green', () => {
      expect(diff([...swept, look], [...swept, first({ look: null })], [add])).toBeNull();
    });
    it('the page read nothing, only the sweep did: the field stays in the first read', () => {
      const kept = { step: 'open', add: first({ look: null }) };
      expect(diff(swept, [...swept, first({ look: null })], [kept])).toBeNull();
    });
    it('a sync read the new page makes besides its first read: red', () => {
      expect(diff([...open, look], [...open, look, first({ look: null })], [add])).not.toBeNull();
    });
    it('another value in the first read: red', () => {
      expect(diff([...swept, look], [...swept, first({ look: { bg: '#000' } })], [add])).not.toBeNull();
    });
  });
  it('a window on its legacy page is not folded', () => {
    const p = 'project:<p1>';
    const sides = fold(
      [launch(0), step('open'), read('settings:look', null, p), read('settings:look', null, p)],
      [launch(0), step('open'), first({ look: null }, p)],
      FOLDED,
      isProjects,
    );
    expect(sides.base).toHaveLength(4);
    expect(sides.now).toEqual([launch(0), step('open'), first({ look: null }, p)]);
  });
  it('settings:get asked twice counts once on a new page only', () => {
    const get = ipc('projects', 'settings:get', [], { a: 1 });
    const one = [launch(0), step('open'), get];
    const two = [...one, get];
    expect(firstDifference('s', meaning(one, isProjects), meaning(two, isProjects))).toBeNull();
    expect(firstDifference('s', meaning(one), meaning(two))).not.toBeNull();
  });
});

describe('second driver: what two terminals write by themselves', () => {
  const write = (sid: string, data: string) => ipc('project:<p1>', 'term:write', [{ sid, data }], undefined, 'send');
  const diff = (a: unknown[], b: unknown[], next = true) => {
    const of = (r: unknown[]) => meaning([launch(0), step('reopen'), ...r], () => next);
    return firstDifference('s', of(a), of(b));
  };
  const both = [write('1', 'x'), write('1', 'y'), write('2', 'x')];
  it('on the new page is compared per terminal: another order of the two is the same', () => {
    expect(diff(both, [write('2', 'x'), write('1', 'x'), write('1', 'y')])).toBeNull();
  });
  it('everything else about them is a difference', () => {
    const [x, y, z] = both;
    for (const [what, now] of [
      ['another order within a terminal', [y, x, z]],
      ['a missing one', [x, y]],
      ['one more', [...both, write('2', 'x')]],
      ['other data', [x, y, write('2', 'z')]],
      ['the wrong terminal', [x, y, write('1', 'x')]],
      ['a terminal that is not there', [x, y, write('3', 'x')]],
    ] as const)
      expect(diff(both, [...now]), what).not.toBeNull();
  });
  it('another channel keeps the order of the window: term:attach', () => {
    const attach = (sid: string) => ipc('project:<p1>', 'term:attach', [{ sid }], { ok: true });
    expect(diff([attach('1'), attach('2')], [attach('2'), attach('1')])).not.toBeNull();
  });
  it('on the legacy page the order of the window stays', () => {
    expect(diff(both, [write('2', 'x'), write('1', 'x'), write('1', 'y')], false)).not.toBeNull();
  });
});

describe('second driver: the switch', () => {
  it('names both windows, and the app reads the same pages from it', () => {
    for (const value of ['legacy', 'next', 'projects:next,project:legacy', 'projects:next,project:next']) {
      const p = pagesOf(value);
      const app = parseSwitch([`--pages=${value}`]).pages;
      expect([p.isNext('projects'), p.isNext('project:<p1>')]).toEqual([
        app?.projects === 'next',
        app?.project === 'next',
      ]);
      expect(p.value).toBe(value);
    }
    expect(pagesOf('legacy').kind).toBe('legacy');
    expect(pagesOf('projects:next,project:legacy').kind).toBe('next');
    expect(pagesOf('projects:next,project:legacy').isNext('plugin:tasks')).toBe(false);
  });
  it('is refused when it leaves a window out, or is not understood', () => {
    expect(() => pagesOf('projects:next')).toThrow(/"project" is not named/);
    for (const bad of ['', 'new', 'projects:new,project:legacy', 'projects:next,projects:legacy'])
      expect(() => pagesOf(bad), bad).toThrow(/not understood/);
  });
});

describe('second driver: the twins', () => {
  const run = () => {};
  const fixture = () => ({ projects: [] });
  const session = (steps: object[], more: object = {}) => ({
    name: 's',
    fixture,
    launches: [{ args: () => [], steps }],
    ...more,
  });
  const s = session([
    { name: 'open', quiet: 2200, run },
    { name: 'quit', ends: true, run },
  ]);
  it('a twin differs from its session in the steps` `run` only', () => {
    const other = () => 1;
    const good = session([
      { run: other, name: 'open', quiet: 2200 },
      { name: 'quit', run: other, ends: true },
    ]);
    expect(twinProblems(s, good)).toEqual([]);
  });
  it('anything else is named', () => {
    const { steps } = s.launches[0] as { steps: object[] };
    const open = steps[0] as object;
    const quit = steps[1] as object;
    expect(twinProblems(s, session(steps, { name: 't' }))).toHaveLength(1);
    expect(twinProblems(s, session(steps, { fixture: () => ({ projects: [] }) }))).toHaveLength(1);
    expect(twinProblems(s, session(steps, { strictProcesses: true }))).toHaveLength(1);
    expect(twinProblems(s, session(steps, { launches: [] }))).toHaveLength(1);
    expect(twinProblems(s, session(steps, { launches: [{ args: () => ['x'], steps }] }))).toHaveLength(1);
    expect(twinProblems(s, session([quit, open]))[0]).toMatch(/step names/);
    expect(twinProblems(s, session([open]))[0]).toMatch(/step names/);
    expect(twinProblems(s, session([{ ...open, quiet: 1 }, quit]))).toHaveLength(1);
  });
  it('every twin of test/transcripts/next/ is its session, step by step', () => {
    for (const name of twinNames()) {
      expect(SESSIONS).toContain(name);
      const a = req(`../transcripts/sessions/${name}.cjs`);
      expect(twinProblems(a, req(`../transcripts/next/${name}.cjs`)), name).toEqual([]);
    }
  });
});

describe('second driver: the pages of a twin', () => {
  it('every twin runs with both new pages', () => {
    expect(Object.fromEntries(twinNames().map((name: string) => [name, twinPages(name)]))).toEqual(
      Object.fromEntries(twinNames().map((name: string) => [name, 'projects:next,project:next'])),
    );
  });
  it('a run on other pages than the twin drives is refused, and without --session it takes the twins of its pages', () => {
    expect(twinsOfRun('projects:next,project:next')).toEqual(SESSIONS);
    expect(twinsOfRun('projects:next,project:next', ['project-three-tabs'])).toEqual(['project-three-tabs']);
    expect(() => twinsOfRun('projects:next,project:legacy', ['project-three-tabs'])).toThrow(
      /the twin project-three-tabs runs on --pages=projects:next,project:next/,
    );
    expect(() => twinsOfRun('projects:next,project:next', ['no-such'])).toThrow(/no twin of no-such/);
    for (const pages of ['projects:legacy,project:next', 'projects:next,project:legacy'])
      expect(() => twinsOfRun(pages), pages).toThrow(/no twin to run/);
  });
});

describe('second driver: the entries of the twins (divergences.json)', () => {
  const entriesOf = (session: string) =>
    req('../transcripts/divergences.json').filter((d: any) => d.session === session && d.pages === 'next');
  /** The steps whose files have no mark of the carry-over in the baseline: the new page carries over at its start. */
  const NO_MARK: Record<string, string[]> = {
    start: ['open', 'quit'],
    'projects-window': ['open', 'add-folder-1', 'add-folder-2'],
    settings: req('../transcripts/sessions/settings.cjs').launches[0].steps.map((s: any) => s.name),
    // No project window opens, so nothing carries over in the baseline.
    schedule: req('../transcripts/sessions/schedule.cjs').launches[0].steps.map((s: any) => s.name),
    // The legacy project page carries over at its start as well.
    'project-three-tabs': [],
    agents: [],
    // Its two launches have a check of their own below.
    plugins: [],
    // Its two launches and two numbers of files entries have a check of their own below.
    'crooked-ipc': [],
  };
  it('every twin is in the checks below', () => {
    expect(new Set(Object.keys(NO_MARK))).toEqual(new Set(twinNames()));
  });
  it('the Russian dictionary of D-037 is ru.json: each twin names the file, and is compared with all of it', () => {
    const dict = ruDict();
    for (const session of Object.keys(NO_MARK)) {
      const entry = entriesOf(session).find((d: any) => d.id === 'D-037');
      expect(entry.answer, session).toEqual({ lang: 'ru', dict: { $file: RU_JSON } });
      const at = entry.steps?.[0] ?? entry.step;
      const asked = [launch(entry.launch ?? 0), step(at), read('settings:dict', null, entry.win)];
      const [, , r] = adjusted(session, asked, [], [entry], 'next');
      // As text: the order of the keys is compared by the replay as well.
      expect(JSON.stringify(r.answer), session).toBe(JSON.stringify({ lang: 'ru', dict }));
    }
  });
  /** The files of the data folder in the baseline, by step. */
  const filesOf = (session: string) => {
    const files: Record<string, any> = {};
    let at = '';
    for (const l of fs.readFileSync(path.join(TRANSCRIPTS, 'main', `${session}.jsonl`), 'utf8').split('\n')) {
      const r = l ? JSON.parse(l) : {};
      if (r.k === 'step') at = r.name;
      if (r.k === 'files' && r.root === '<data>') files[at] = r.files;
    }
    return files;
  };
  it('the files of D-034 are those of the baseline and the mark of the carry-over, nothing else', () => {
    for (const [session, steps] of Object.entries(NO_MARK)) {
      if (session === 'crooked-ipc' || session === 'plugins') continue;
      const files = filesOf(session);
      const without = Object.keys(files).filter((name) => !('legacy-storage.done' in files[name]));
      expect(without, session).toEqual(steps);
      const mine = entriesOf(session).filter((d: any) => d.id === 'D-034' && d.add?.k === 'files');
      expect(mine.map((d: any) => d.step)).toEqual(steps);
      for (const d of mine) expect(d.add.files).toEqual({ ...files[d.step], 'legacy-storage.done': ['<time>'] });
    }
  });
  it('the files of D-036 are those of the baseline and window-prefs.json, in every step of the project window', () => {
    const files = filesOf('project-three-tabs');
    const mine = entriesOf('project-three-tabs').filter((d: any) => d.add?.k === 'files');
    expect(mine.map((d: any) => [d.id, d.step])).toEqual(Object.keys(files).map((step) => ['D-036', step]));
    const prefs = { v: 1, imported: true, sideOff: {}, grpOff: {} };
    for (const d of mine) expect(d.add.files, d.step).toEqual({ ...files[d.step], 'window-prefs.json': prefs });
  });
  it('agents has the files of D-036 in every step, and differs by D-036, D-037 and the event of D-047', () => {
    const files = filesOf('agents');
    const mine = entriesOf('agents');
    const prefs = { v: 1, imported: true, sideOff: {}, grpOff: {} };
    const written = mine.filter((d: any) => d.add?.k === 'files');
    expect(written.map((d: any) => [d.id, d.step])).toEqual(Object.keys(files).map((step) => ['D-036', step]));
    for (const d of written) expect(d.add.files, d.step).toEqual({ ...files[d.step], 'window-prefs.json': prefs });
    const said = mine
      .filter((d: any) => d.add?.k !== 'files')
      .map((d: any) => [d.id, d.step ?? d.steps.join(), d.add ? (d.add.ch ?? d.add.lines.join()) : d.ch].join(' '));
    const carried = '[<pid>] настройки окна: перенесены из localStorage (0 ключей)';
    expect(said.sort()).toEqual(
      [
        ...['settings:first', 'prefs:get', 'prefs:import', 'prefs:changed', carried].map((c) => `D-036 open ${c}`),
        'D-037 open settings:dict',
        ...['claude', 'codex'].map((step) => `D-047 ${step} term:attached`),
      ].sort(),
    );
  });
  it("the files of crooked-ipc are the baseline's, the mark of D-034, and window-prefs.json where the number is D-036", () => {
    const files: Record<string, any> = {};
    let launchNow = 0;
    let at = '';
    for (const l of fs.readFileSync(path.join(TRANSCRIPTS, 'main', 'crooked-ipc.jsonl'), 'utf8').split('\n')) {
      const r = l ? JSON.parse(l) : {};
      if (r.k === 'launch') launchNow = r.index;
      if (r.k === 'step') at = r.name;
      if (r.k === 'files' && r.root === '<data>') files[`${launchNow} ${at}`] = r.files;
    }
    const mine = entriesOf('crooked-ipc').filter((d: any) => d.add?.k === 'files');
    expect(mine.map((d: any) => `${d.launch} ${d.step}`)).toEqual(Object.keys(files));
    const prefs = { v: 1, imported: true, sideOff: {}, grpOff: {} };
    for (const d of mine) {
      const added: Record<string, unknown> = d.id === 'D-036' ? { 'window-prefs.json': prefs } : {};
      const was = files[`${d.launch} ${d.step}`];
      expect(['D-034', 'D-036'], d.step).toContain(d.id);
      expect(d.add.files, d.step).toEqual({ ...was, ...added, 'legacy-storage.done': ['<time>'] });
    }
  });
  it('plugins differs by D-036, D-037, D-057 and D-058, by nothing else', () => {
    const mine = entriesOf('plugins');
    const files: Record<string, any> = {};
    /** The commands of the two plugins in the baseline: each made one `list`. */
    const asked: string[] = [];
    let at = '';
    for (const l of fs.readFileSync(path.join(TRANSCRIPTS, 'main', 'plugins.jsonl'), 'utf8').split('\n')) {
      const r = l ? JSON.parse(l) : {};
      if (r.k === 'launch') at = `${r.index} `;
      if (r.k === 'step') at = `${at.split(' ')[0]} ${r.name}`;
      if (r.k === 'files' && r.root === '<data>') files[at] = r.files;
      const call = r.k === 'ipc' && r.ch === 'plugin:call' ? `${r.args[0]} ${r.args[1]}` : '';
      if (['roadmap sync', 'history waitCount'].includes(call)) asked.push(`${at} ${call}`);
    }
    const prefs = { v: 1, imported: true, sideOff: {}, grpOff: {} };
    const written = mine.filter((d: any) => d.add?.k === 'files');
    expect(written.map((d: any) => [d.id, `${d.launch} ${d.step}`])).toEqual(
      Object.keys(files).map((s) => ['D-036', s]),
    );
    for (const d of written)
      expect(d.add.files, d.step).toEqual({ ...files[`${d.launch} ${d.step}`], 'window-prefs.json': prefs });
    // D-057: only commands that the baseline has, only in the steps of the checkboxes, each with its one `list`.
    const gone = mine.filter((d: any) => d.id === 'D-057');
    for (const d of gone) {
      expect(asked).toContain(`${d.launch} ${d.step} ${d.call}`);
      expect(d.step).toMatch(/^[a-z]+-(on|off)$/);
      expect([d.drop, d.lists]).toEqual(['plugin:call', 1]);
    }
    expect(gone).toHaveLength(48);
    // The Roadmap switched on in the window still asks for its `sync` (#366).
    expect(gone.map((d: any) => `${d.step} ${d.call}`)).not.toContain('roadmap-on roadmap sync');
    const said = mine
      .filter((d: any) => d.add?.k !== 'files' && d.id !== 'D-057' && d.add?.ch !== 'settings:first')
      .map((d: any) => [d.id, d.launch, d.step ?? d.steps.length, d.add ? (d.add.ch ?? d.add.lines.join()) : d.ch]);
    const carried = '[<pid>] настройки окна: перенесены из localStorage (0 ключей)';
    expect(said.map((x: any) => x.join(' ')).sort()).toEqual(
      [
        ...['prefs:get', 'prefs:import', 'prefs:changed', carried].map((c) => `D-036 0 open ${c}`),
        `D-036 1 open ${carried}`,
        'D-037 0 27 settings:dict',
        'D-037 1 1 settings:dict',
        'D-058 0 browser-off term:sleepState',
      ].sort(),
    );
    const first = mine.filter((d: any) => d.add?.ch === 'settings:first');
    expect(new Set(first.map((d: any) => d.id))).toEqual(new Set(['D-036']));
  });
  it('schedule differs by D-034, D-036 and D-037 at its start, by nothing else', () => {
    // The files are compared with the baseline above: the calls to the Task Scheduler in them are those of 1.1.1.
    const said = entriesOf('schedule')
      .filter((d: any) => d.add?.k !== 'files')
      .map((d: any) => [d.id, d.step, d.add ? (d.add.ch ?? d.add.lines.length) : d.ch].join(' '));
    expect(said.sort()).toEqual([
      'D-034 open 2',
      'D-034 open storage:legacy',
      'D-034 open storage:legacy-done',
      'D-036 open settings:first',
      'D-037 open settings:dict',
    ]);
  });
  it('projects-window differs by D-034, D-036 and D-037, by nothing else', () => {
    const files = filesOf('projects-window');
    const mine = entriesOf('projects-window');
    // From `create`, the first project window, the files have window-prefs.json.
    const steps = Object.keys(files);
    const prefs = { v: 1, imported: true, sideOff: {}, grpOff: {} };
    const written = mine.filter((d: any) => d.id === 'D-036' && d.add?.k === 'files');
    expect(written.map((d: any) => d.step)).toEqual(steps.slice(steps.indexOf('create')));
    for (const d of written) expect(d.add.files, d.step).toEqual({ ...files[d.step], 'window-prefs.json': prefs });
    const said = mine
      .filter((d: any) => d.add?.k !== 'files')
      .map((d: any) =>
        [d.id, d.step, d.add?.win ?? d.win ?? '-', d.add?.ch ?? d.add?.lines.join() ?? d.ch ?? d.drop ?? d.unlog].join(
          ' ',
        ),
      );
    const said034 = ['снято ключей 0', 'применён, метка записана'].map((s) => `[<pid>] перенос localStorage: ${s}`);
    expect(said.sort()).toEqual(
      [
        ...['storage:legacy', 'storage:legacy-done'].flatMap((c) => [
          `D-034 open projects ${c}`,
          `D-034 create project:<p3> ${c}`,
        ]),
        `D-034 open - ${said034.join()}`,
        ...['снято ключей 1', 'применён, метка записана'].map(
          (s) => `D-034 create - [<pid>] перенос localStorage: ${s}`,
        ),
        'D-036 open projects settings:first',
        ...['settings:first', 'prefs:get', 'prefs:import', 'prefs:changed'].map(
          (c) => `D-036 create project:<p3> ${c}`,
        ),
        'D-036 create projects prefs:changed',
        'D-036 create - [<pid>] настройки окна: перенесены из localStorage (0 ключей)',
        ...['settings:first', 'prefs:get'].map((c) => `D-036 copy project:<p4> ${c}`),
        'D-037 open projects settings:dict',
        'D-037 create project:<p3> settings:dict',
        'D-037 copy project:<p4> settings:dict',
      ].sort(),
    );
  });
  it('project-three-tabs differs by D-036, D-037 and the event of D-047, by nothing else', () => {
    const said = entriesOf('project-three-tabs')
      .filter((d: any) => d.add?.k !== 'files')
      .map((d: any) => [d.id, d.step ?? d.steps.join(), d.add ? (d.add.ch ?? d.add.lines.join()) : d.ch].join(' '));
    const carried = '[<pid>] настройки окна: перенесены из localStorage (0 ключей)';
    expect(said.sort()).toEqual(
      [
        ...['settings:first', 'prefs:get', 'prefs:import', 'prefs:changed', carried].map((c) => `D-036 open ${c}`),
        ...['settings:first', 'prefs:get', carried].map((c) => `D-036 reopen ${c}`),
        'D-037 open,reopen settings:dict',
        ...['tab-1', 'tab-2', 'tab-3', 'show', 'reopen', 'reopen'].map((step) => `D-047 ${step} term:attached`),
      ].sort(),
    );
  });
});

describe('second driver: the groups of CI', () => {
  it('a group runs its sessions, and the twins of them', () => {
    expect(groupOf('a;b,c', 1, ['a', 'b', 'c'], ['a', 'c'])).toEqual({ mine: ['b', 'c'], twins: ['c'], problems: [] });
    expect(groupOf('a;b,c', 0, ['a', 'b', 'c'], [])).toEqual({ mine: ['a'], twins: [], problems: [] });
  });
  it('a session or a twin outside the groups fails every group', () => {
    const problems = (spec: string, i: number, sessions: string[], twins: string[]) =>
      groupOf(spec, i, sessions, twins).problems;
    for (const i of [0, 1]) {
      expect(problems('a;b', i, ['a', 'b', 'c'], [])).toEqual(['not in a group: c']);
      expect(problems('a;b', i, ['a', 'b'], ['d'])).toEqual(['a twin of no session of the groups: d']);
      expect(problems('a;a,b', i, ['a', 'b'], [])).toEqual(['twice: a']);
      expect(problems('a;b', i, ['a'], [])).toEqual(['not a session: b']);
    }
    expect(problems('a;b', 2, ['a', 'b'], [])).toEqual(['the group 2 is empty']);
  });
  it('the groups of ci.yml hold every session and every twin', () => {
    const yml = fs.readFileSync(path.join(TRANSCRIPTS, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    const spec = /TRANSCRIPT_GROUPS: (\S+)/.exec(yml)?.[1] ?? '';
    const matrix = /group: \[([\d, ]+)\]/.exec(yml)?.[1]?.split(',').map(Number) ?? [];
    expect(matrix).toHaveLength(spec.split(';').length);
    const groups = matrix.map((i) => groupOf(spec, i, SESSIONS, twinNames()));
    expect(groups.flatMap((g) => g.problems)).toEqual([]);
    expect(new Set(groups.flatMap((g) => g.twins))).toEqual(new Set(twinNames()));
  });
  it('the twins of a group are split by the pages they drive', () => {
    const pages: Record<string, string> = { a: 'projects:next,project:legacy', b: 'projects:next,project:next' };
    const of = (name: string) => pages[name];
    expect(outputsOf(['a', 'b'], of)).toEqual({ twins: 'a', 'twins-project': 'b' });
    expect(outputsOf([], of)).toEqual({ twins: '', 'twins-project': '' });
    expect(() => outputsOf(['a', 'c'], (name: string) => pages[name] ?? 'next')).toThrow(
      /no step of CI for the twin c, --pages=next/,
    );
  });
  it('ci.yml has a step for the twins of each pages, and it runs with those pages', () => {
    const yml = fs.readFileSync(path.join(TRANSCRIPTS, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    const steps = [
      ...yml.matchAll(
        /if: \$\{\{ !cancelled\(\) && steps\.groups\.outputs\.(\S+) != '' && steps\.build\.outcome == 'success' \}\}\n +run: node test\/transcripts\/replay\.cjs --pages=(\S+) --session "\$\{\{ steps\.groups\.outputs\.(\S+) \}\}" --out "\$\{\{ runner\.temp \}\}\/transcripts-now\/(\S+)"/g,
      ),
    ].map((m) => m.slice(1));
    expect(steps).toEqual([
      ['twins', 'projects:next,project:legacy', 'twins', 'next'],
      ['twins-project', 'projects:next,project:next', 'twins-project', 'next-project'],
    ]);
    for (const [out, pages] of steps)
      for (const name of twinNames().filter((n: string) => twinPages(n) === pages))
        expect(outputsOf([name], twinPages)[out as string], name).toBe(name);
  });
});

describe('second driver: the helpers by testid (drive.cjs)', () => {
  /** A window whose page has the elements of `els` by selector; a click runs the element's `click`. */
  const page = (els: Record<string, any>) => {
    const document = { querySelector: (sel: string) => els[sel] ?? null };
    class Ev {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    }
    return {
      webContents: {
        executeJavaScript: async (code: string) => vm.runInNewContext(code, { document, Event: Ev, MouseEvent: Ev }),
      },
    };
  };
  const h = helpers({ sleep: async () => {} });
  const id = (s: string) => `[data-testid="${s}"]`;
  const box = { getBoundingClientRect: () => ({ left: 0, top: 0 }) };

  it('menuOf: a right click on the element, then the item of the menu', async () => {
    const did: string[] = [];
    const els: Record<string, any> = {};
    els[`${id('projects.row')}[data-id="p1"]`] = {
      ...box,
      dispatchEvent: (e: any) => {
        did.push(e.type);
        els[`${id('menu.item')}[data-id="copy"]`] = { click: () => did.push('copy') };
      },
    };
    await h.next.menuOf(page(els), 'projects.row', '[data-id="p1"]', 'copy');
    expect(did).toEqual(['contextmenu', 'copy']);
    await expect(h.next.menuOf(page({}), 'projects.row', '', 'copy')).rejects.toThrow(/no element/);
  });
  it('fillDialog and dialogButton: the value, the button, and the dialog is gone', async () => {
    const did: string[] = [];
    const root = id('dialog.root');
    const dialog = () => {
      const els: Record<string, any> = { [root]: {} };
      const close = (what: string) => () => {
        did.push(what);
        for (const k of Object.keys(els)) delete els[k];
      };
      const field = { value: '', dispatchEvent: (e: any) => did.push(`${e.type} ${field.value}`) };
      els[`${root} ${id('dialog.field')}`] = field;
      els[`${root} ${id('dialog.ok')}`] = { click: close('ok') };
      els[`${root} ${id('dialog.cancel')}`] = { click: close('cancel') };
      return page(els);
    };
    await h.next.fillDialog(dialog(), 'a "name"');
    await h.next.dialogButton(dialog(), 'cancel');
    expect(did).toEqual(['input a "name"', 'ok', 'cancel']);
  });
  it('projectId and groups: the row with the text, the groups in their order', async () => {
    const at = (sel: string, els: object[]) => ({
      webContents: {
        executeJavaScript: async (code: string) =>
          vm.runInNewContext(code, { document: { querySelectorAll: (q: string) => (q === sel ? els : []) } }),
      },
    });
    const rows = [
      { dataset: { id: 'p1' }, textContent: 'alpha' },
      { dataset: { id: 'p4' }, textContent: 'alpha — copy' },
    ];
    expect(await h.next.projectId(at(id('projects.row'), rows), 'copy')).toBe('p4');
    expect(await h.next.projectId(at(id('projects.row'), rows), 'beta')).toBe('');
    const items = ['g2', 'g1'].map((gid) => ({ dataset: { gid }, querySelector: () => ({ textContent: `n ${gid}` }) }));
    const groups = await h.next.groups(at(`${id('projects.side-item')}[data-gid]`, items));
    expect(JSON.parse(JSON.stringify(groups))).toEqual([
      ['g2', 'n g2'],
      ['g1', 'n g1'],
    ]);
  });
  it('fillNewProject: the name, the folder, no history, then the button', async () => {
    const did: string[] = [];
    const root = id('dialog.root');
    const els: Record<string, any> = { [root]: {} };
    const field = (name: string) => {
      const f = { value: '', dispatchEvent: () => did.push(`${name} ${f.value}`) };
      return f;
    };
    els[`${root} ${id('projects.new-name')}`] = field('name');
    els[`${root} ${id('projects.new-folder')}`] = field('folder');
    els[`${root} ${id('projects.new-git')}`] = { checked: true, click: () => did.push('git') };
    els[`${root} ${id('dialog.ok')}`] = {
      click: () => {
        did.push('ok');
        delete els[root];
      },
    };
    await h.next.fillNewProject(page(els), { name: 'gamma', dir: 'D:/gamma' });
    expect(did).toEqual(['name gamma', 'folder D:/gamma', 'git', 'ok']);
  });
});

describe('the step "open" of start waits for the start calls by name (#284)', () => {
  const START = req('../transcripts/sessions/start.cjs');
  it('START_CALLS are the invokes of the projects window in the step "open" of the baseline', () => {
    const lines = fs
      .readFileSync(path.join(TRANSCRIPTS, 'main', 'start.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    const open = lines.slice(
      0,
      lines.findIndex((r) => r.k === 'step' && r.name === 'quit'),
    );
    const invokes = open.filter((r) => r.k === 'ipc' && r.win === 'projects' && r.kind === 'invoke').map((r) => r.ch);
    expect([...START.START_CALLS].sort()).toEqual([...invokes].sort());
    expect(invokes).toContain('history:waits');
  });
  it('answered: done once every name has its answer, a plugin:call by the plugin channel; else it says what it waited for', async () => {
    const watchers = new Set<(r: any) => void>();
    const nextRecord = (pred: (r: any) => boolean) =>
      new Promise((resolve) => {
        const w = (r: any) => pred(r) && (watchers.delete(w), resolve(r));
        watchers.add(w);
      });
    const write = (r: object) => {
      for (const w of watchers) w(r);
    };
    const h = helpers({ sleep: async () => {}, nextRecord });
    let done = false;
    const calls = h.answered('projects', ['projects:list', 'history:waits']).then(() => (done = true));
    write(ipc('projects', 'projects:list', [], {}));
    write(ipc('project', 'plugin:call', ['history', 'history:waits', [false]], {}));
    write(ipc('projects', 'plugin:call', ['tasks', 'tasks:summary', []], {}));
    await Promise.resolve();
    expect(done).toBe(false);
    write(ipc('projects', 'plugin:call', ['history', 'history:waits', [false]], { counts: {} }));
    await calls;
    expect(done).toBe(true);
    await expect(h.answered('projects', ['history:waits'], 20)).rejects.toThrow(/history:waits in projects/);
  });
});

/**
 * A `relog` with `"part": true` stays for a number or an address inside a line, not for words (the owners, 23.12.2026:
 * docs/answers-05-s8.md §2.4). Only the numbers differ, or both sides are one whole address.
 */
const numberOrAddress = ({ from, to }: { from: string; to: string }): boolean => {
  const bare = (s: string) => s.replace(/\d+/g, '0');
  const address = (s: string) => /^(<app>\/|[a-z][a-z-]*:\/\/)\S+$/.test(s);
  return bare(from) === bare(to) || (address(from) && address(to));
};

describe('divergences.json: a replaced part of a journal line', () => {
  it('is a number or an address, never words', () => {
    expect(numberOrAddress({ from: 'window 5): data', to: 'window 6): data' })).toBe(true);
    expect(numberOrAddress({ from: '<app>/renderer/a.html', to: 'kermach-app://app/a.html' })).toBe(true);
    expect(numberOrAddress({ from: 'refused', to: 'allowed' })).toBe(false);
    expect(numberOrAddress({ from: 'window 5) refused', to: 'window 6) allowed' })).toBe(false);
    expect(numberOrAddress({ from: '<app>/a.html refused', to: '<app>/b.html allowed' })).toBe(false);
  });
  it('holds for every entry of the list', () => {
    const parts = req('../transcripts/divergences.json').filter((d: any) => d.relog?.part);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.filter((d: any) => !numberOrAddress(d.relog))).toEqual([]);
  });
});
