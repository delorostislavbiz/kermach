// The size of a terminal in the transcripts (test/transcripts/page-size.cjs). divergence: D-094.
// The layout of the page gives it, so a run may have another one than the baseline; all the rest is compared as before.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const { adjusted, firstDifference } = req('../transcripts/replay.cjs');
const { meaning, MAIN_CONN } = req('../transcripts/meaning.cjs');
const { withoutSizes } = req('../transcripts/page-size.cjs');
const { isNext } = req('../transcripts/next-pages.cjs');

type Entry = { id: string; session: string; size?: string[] };
const ENTRIES = (req('../transcripts/divergences.json') as Entry[]).filter((d) => d.size);
const SESSIONS = ['agents', 'crooked-ipc', 'plugins', 'project-three-tabs', 'projects-window'];

const compare = (session: string, base: unknown[], now: unknown[], entries: unknown[]) => {
  const sides = withoutSizes(session, base, now, entries);
  return firstDifference(session, meaning(sides.base, isNext), meaning(sides.now, isNext));
};

describe('transcripts: the size of a terminal in the baselines', () => {
  /** The baseline as a page with a wider and higher place for the terminal would have made it. */
  const read = (session: string) =>
    readFileSync(new URL(`../transcripts/main/${session}.jsonl`, import.meta.url), 'utf8');
  const lines = (text: string) =>
    text
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const wider = (text: string) =>
    lines(text.replaceAll('"cols":69,"rows":20', '"cols":101,"rows":31').replaceAll('69×20', '101×31'));
  it('every session with a project window has its entry, and no other has', () => {
    expect(ENTRIES.map((d) => `${d.id} ${d.session}`).sort()).toEqual(SESSIONS.map((s) => `D-094 ${s}`));
  });
  it.each(SESSIONS)('%s: another size is green with the entry, and red at the first list without it', (session) => {
    const text = read(session);
    expect(compare(session, lines(text), wider(text), ENTRIES)).toBeNull();
    expect(compare(session, lines(text), wider(text), [])).toMatchObject({ channel: 'term:list' });
  });
});

describe('transcripts: what a size does not hide', () => {
  const page = (ch: string, args: Record<string, unknown>, win = 'project:<p1>') => ({
    k: 'ipc',
    win,
    ch,
    kind: 'invoke',
    args: [args],
    answer: { ok: true },
  });
  const daemon = (dir: string, msg: Record<string, unknown>) => ({ k: 'daemon', conn: MAIN_CONN, dir, msg });
  const said = (size: string) => ({ k: 'log', file: 'main.log', lines: [`[<pid>] отрисовка: webgl; размер ${size}`] });
  type Make = { page?: Record<string, unknown>; main?: number; has?: number; line?: string; win?: string };
  /** A run that opens a tab: the page gives a size, main hands it to the daemon, the daemon answers with it. */
  const run = (cols: number, { page: more = {}, main = cols, has = cols, line = `${cols}×20`, win }: Make = {}) => [
    { k: 'launch', index: 0, code: 0 },
    { k: 'step', name: 'open' },
    page('term:create', { kind: 'shell', cols, rows: 20, ...more }, win),
    daemon('c2d', { id: 1, cmd: 'create', kind: 'shell', cols: main, rows: 20 }),
    daemon('d2c', { id: 1, session: { sid: '<sid1>', cols: has, rows: 20 } }),
    daemon('c2d', { id: 2, cmd: 'list' }),
    daemon('d2c', { id: 2, sessions: [{ sid: '<sid1>', cols: has, rows: 20 }] }),
    said(line),
  ];
  const entry = { id: 'D-094', session: 's', size: ['term:create', 'term:log'] };
  const diff = (now: unknown[], entries: unknown[] = [entry]) => compare('s', run(69), now, entries);

  it('a run with one other size everywhere is green', () => {
    expect(diff(run(72))).toBeNull();
    expect(diff(run(72), [])).toMatchObject({ channel: 'term:create' });
  });
  it('a size that main or the daemon makes itself is red', () => {
    for (const make of [{ main: 69 }, { main: 80 }, { has: 69 }, { has: 80 }, { line: '69×20' }, { line: '80×20' }])
      expect(diff(run(72, make)), JSON.stringify(make)).not.toBeNull();
  });
  it('a call without a size, with no number for it, or with another argument is red', () => {
    for (const more of [
      { cols: undefined },
      { rows: null },
      { cols: '72' },
      { cols: 72.5 },
      { cols: 0 },
      { kind: 'claude' },
      { more: 1 },
    ])
      expect(diff(run(72, { page: more })), JSON.stringify(more)).not.toBeNull();
  });
  it('the call of a window that is not of a project, a call more and a call less are red', () => {
    expect(diff(run(72, { win: 'projects' }))).not.toBeNull();
    const now = run(72);
    expect(diff([...now, now[2]])).not.toBeNull();
    expect(diff(now.filter((_, i) => i !== 2))).not.toBeNull();
  });
  it('the records themselves stay as they were', () => {
    const [base, now] = [run(69), run(72)];
    withoutSizes('s', base, now, [entry]);
    expect([base, now]).toEqual([run(69), run(72)]);
  });
  it('an entry with no calls, with a step, with a wrong call, or that finds no size is refused', () => {
    const on = (d: object) => () => adjusted('s', run(69), [], [{ ...entry, ...d }]);
    expect(on({})).not.toThrow();
    for (const d of [{ size: [] }, { size: 'term:create' }, { step: 'open' }, { size: ['settings:get'] }, { win: 'w' }])
      expect(on(d), JSON.stringify(d)).toThrow(/a size without its calls/);
    expect(on({ session: undefined })).toThrow(/an entry without/);
    expect(() => diff(run(72), [{ ...entry, size: ['term:create', 'term:resize'] }])).toThrow(/term:resize/);
  });
});
