// A session of the transcripts begins again for two named reasons only (test/transcripts/starts.cjs): the snapshot of
// localStorage was not taken in 3 s, and plugins that started after the window had measured its place (#339).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const { NO_SNAPSHOT, noSnapshot, pluginsLate, inStarts } = req('../transcripts/starts.cjs');

const log = (line: string, file = 'main.log') => ({ k: 'log', file, lines: ['[<pid>] язык', `[<pid>] ${line}`] });
const TAKEN = [log('перенос localStorage: снято ключей 0')];
const LATE = [log(NO_SNAPSHOT)];

/** The starts of a session whose runs give these records, one after another. */
const go = async (...runs: unknown[][]) => {
  const told: number[] = [];
  const started: number[] = [];
  const last = await inStarts(
    async (n: number) => {
      started.push(n);
      return runs[n - 1];
    },
    (r: unknown[]) => noSnapshot(TAKEN, r),
    (n: number) => told.push(n),
  );
  return { last, started, told };
};

describe('transcripts: the starts of a session', () => {
  it('begins again after that line, and takes the run that has the snapshot', async () => {
    expect(await go(LATE, TAKEN)).toEqual({ last: TAKEN, started: [1, 2], told: [2] });
  });
  it('is one start without the line, whatever else differs', async () => {
    const other = [log('перенос localStorage: снято ключей 3'), { k: 'ipc', ch: 'storage:legacy', answer: null }];
    expect(await go(other)).toEqual({ last: other, started: [1], told: [] });
  });
  it('ends after three starts: the line of the third stays a difference', async () => {
    expect(await go(LATE, LATE, LATE)).toEqual({ last: LATE, started: [1, 2, 3], told: [2, 3] });
  });
  it('another reason, another file and a baseline that says the same are not it', () => {
    expect(noSnapshot(TAKEN, [log('перенос localStorage: не снят (окно закрыто)')])).toBe(false);
    expect(noSnapshot(TAKEN, [log('перенос localStorage: не снят (загрузка: -6 )')])).toBe(false);
    expect(noSnapshot(TAKEN, [log(`окно: ${NO_SNAPSHOT}`)])).toBe(false);
    expect(noSnapshot(TAKEN, [log(NO_SNAPSHOT, 'daemon.log')])).toBe(false);
    expect(noSnapshot(LATE, LATE)).toBe(false);
  });
  it('the line is the one main writes', () => {
    const src = readFileSync(new URL('../../main/legacy-storage.ts', import.meta.url), 'utf8');
    expect(src).toContain('`перенос localStorage: не снят (${why})`');
    expect(src).toContain("finish(null, 'нет ответа за 3 с'), 3000");
  });
});

const launch = { k: 'launch', index: 0, code: 0 };
const ipc = (ch: string, args: unknown[], win = 'project:<p1>') => ({ k: 'ipc', win, ch, args });
const call = (plugin: string, method: string, win?: string) => ipc('plugin:call', [plugin, method, []], win);
const list = (win?: string) => ipc('term:list', [{ open: true, cols: 69, rows: 20 }], win);

describe('transcripts: plugins that started after the window measured its place (#339)', () => {
  const BASE = [launch, call('git', 'status'), call('tasks', 'summary'), list(), call('git', 'log')];

  it('the first open term:list before a call that is before it in the baseline is late', () => {
    expect(pluginsLate(BASE, [launch, call('git', 'status'), list(), call('tasks', 'summary')])).toBe(true);
  });
  it('the order of the baseline is not, whatever else differs', () => {
    const other = [launch, call('tasks', 'summary'), call('git', 'status'), list(), call('git', 'diff')];
    expect(pluginsLate(BASE, BASE)).toBe(false);
    expect(pluginsLate(BASE, other)).toBe(false);
  });
  it('a call that the run never makes is another failure', () => {
    expect(pluginsLate(BASE, [launch, call('git', 'status'), list()])).toBe(false);
  });
  it('counts each call, each window and each launch by itself', () => {
    const two = [launch, call('git', 'status'), call('git', 'status'), list()];
    expect(pluginsLate(two, [launch, call('git', 'status'), list(), call('git', 'status')])).toBe(true);
    const b = 'project:<p2>';
    expect(pluginsLate(BASE, [...BASE, list(b), call('tasks', 'summary', b)])).toBe(false);
    const again = [launch, call('git', 'status'), list()];
    expect(pluginsLate([...BASE, ...again], [...BASE, launch, list(), call('git', 'status')])).toBe(true);
    expect(pluginsLate([...BASE, ...again], [...BASE, ...again])).toBe(false);
  });
});
