// The rules of test/transcripts/meaning.cjs added for the S4 flakes (docs/main-design.md §7.5): each leaves out only
// what the clock decides, and a different answer is still a difference.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { meaning } = req('../transcripts/meaning.cjs');
const { firstDifference } = req('../transcripts/replay.cjs');

const step = (name: string) => ({ k: 'step', name });
const ev = (win: string, ch: string) => ({ k: 'event', win, ch, payload: null });
const call = (win: string, ch: string, answer: unknown, args: unknown[] = []) => ({
  k: 'ipc',
  win,
  ch,
  kind: 'invoke',
  args,
  answer,
});
const log = (...lines: string[]) => ({ k: 'log', file: 'main.log', lines });
const diff = (a: unknown[], b: unknown[]) => firstDifference('t', meaning(a), meaning(b));
const W = 'plugin:tasks';

describe('transcript meaning: the S4 flakes', () => {
  it('a page answer to a void event: only the last of the step counts', () => {
    const settled = [step('s'), call(W, 'tasks:list', 'start'), ev(W, 'tasks:changed'), call(W, 'tasks:list', 'end')];
    const midway = [
      step('s'),
      call(W, 'tasks:list', 'start'),
      ev(W, 'tasks:changed'),
      call(W, 'tasks:list', 'midway'),
      ev(W, 'tasks:changed'),
      call(W, 'tasks:list', 'end'),
    ];
    expect(diff(settled, midway)).toBeFalsy();
    // The state the step settled in is still compared.
    expect(diff(settled, [...midway.slice(0, -1), call(W, 'tasks:list', 'other')])).toBeTruthy();
    // The session's own call before any event stays at its place.
    expect(diff(settled, [step('s'), call(W, 'tasks:list', 'changed'), ...settled.slice(2)])).toBeTruthy();
    // No answer at all where the baseline has one is a difference.
    expect(diff(settled, settled.slice(0, 3))).toBeTruthy();
  });

  it('auto:changed is compared as "at least one", with auto:list and auto:summary as its answers', () => {
    const A = 'plugin:automations';
    const one = [step('s'), call(A, 'auto:save', { ok: true }), ev(A, 'auto:changed'), call(A, 'auto:list', 1)];
    const two = [
      step('s'),
      ev(A, 'auto:changed'),
      call(A, 'auto:list', 0),
      call(A, 'auto:save', { ok: true }),
      ev(A, 'auto:changed'),
      call(A, 'auto:list', 1),
    ];
    expect(diff(one, two)).toBeFalsy();
    expect(diff(one, [step('s'), call(A, 'auto:save', { ok: true })])).toBeTruthy();
    const P = 'projects';
    expect(
      diff(
        [step('s'), ev(P, 'auto:changed'), call(P, 'auto:summary', { n: 1 }, [''])],
        [step('s'), ev(P, 'auto:changed'), call(P, 'auto:summary', { n: 2 }, [''])],
      ),
    ).toBeTruthy();
  });

  it('auto:changed moved behind plugin:event (S5): the same rule, with plugin:call auto:summary as its answer', () => {
    const P = 'projects';
    const changed = { k: 'event', win: P, ch: 'plugin:event', payload: { id: 'automations', event: 'changed' } };
    const summary = (n: number) => call(P, 'plugin:call', { n }, ['automations', 'auto:summary', ['']]);
    // The schedule session's steps daily-create and daily-time under load: two events, two answers.
    const one = [step('s'), changed, summary(1)];
    const two = [step('s'), changed, summary(0), changed, summary(1)];
    expect(diff(one, two)).toBeFalsy();
    // The state the step settled in is still compared.
    expect(diff(one, [step('s'), changed, summary(0), changed, summary(2)])).toBeTruthy();
    // No event where the baseline has one is a difference.
    expect(diff(one, [step('s'), summary(1)])).toBeTruthy();
    // Another plugin's event on the same channel is not a void event: its count is still compared.
    const history = { k: 'event', win: P, ch: 'plugin:event', payload: { id: 'history', event: 'changed' } };
    expect(diff([step('s'), history], [step('s'), history, history])).toBeTruthy();
  });

  it('the plugin windows moved behind plugin:event: auto:list and tasks:list behind plugin:call are the answers', () => {
    const pev = (win: string, id: string) => ({
      k: 'event',
      win,
      ch: 'plugin:event',
      payload: { id, event: 'changed' },
    });
    const A = 'plugin:automations';
    const list = (n: number) => call(A, 'plugin:call', n, ['automations', 'auto:list', []]);
    const one = [step('s'), pev(A, 'automations'), list(1)];
    expect(diff(one, [step('s'), pev(A, 'automations'), list(0), pev(A, 'automations'), list(1)])).toBeFalsy();
    expect(diff(one, [step('s'), pev(A, 'automations'), list(0), pev(A, 'automations'), list(2)])).toBeTruthy();
    const T = 'plugin:tasks';
    const tasks = (s: string) => call(T, 'plugin:call', s, ['tasks', 'tasks:list', []]);
    const settled = [step('s'), tasks('start'), pev(T, 'tasks'), tasks('end')];
    const midway = [step('s'), tasks('start'), pev(T, 'tasks'), tasks('midway'), pev(T, 'tasks'), tasks('end')];
    expect(diff(settled, midway)).toBeFalsy();
    expect(diff(settled, [...midway.slice(0, -1), tasks('other')])).toBeTruthy();
    // The session's own call before any event stays at its place.
    expect(diff(settled, [step('s'), tasks('changed'), ...settled.slice(2)])).toBeTruthy();
  });

  it('the hang-watch files of the data folder are not compared, any other new data file is', () => {
    const files = (f: Record<string, string>) => ({ k: 'files', root: '<data>', files: f });
    const base = [step('s'), files({ 'settings.json': '{}' })];
    const hang = { 'diag/hang-20261127-120002.cpuprofile': '{"nodes":[]}', 'diag/hang-20261127-120002.txt': 'пауза' };
    expect(diff(base, [step('s'), files({ 'settings.json': '{}', ...hang })])).toBeFalsy();
    expect(diff(base, [step('s'), files({ 'settings.json': '{}', 'diag/other.txt': 'x' })])).toBeTruthy();
    expect(diff(base, [step('s'), files({ 'settings.json': '{}', 'hang-1.txt': 'x' })])).toBeTruthy();
    // Only in the data folder: the same name in a project folder is still compared.
    const proj = (f: Record<string, string>) => ({ k: 'files', root: '<project1>', files: f });
    expect(diff([step('s'), proj({})], [step('s'), proj(hang)])).toBeTruthy();
  });

  it("the Credits window's own poll is compared per launch as a set", () => {
    const C = 'project:<p1>';
    const list = (answer: unknown) => call(C, 'plugin:call', answer, ['credits', 'list', []]);
    const early = [step('a'), list({ jobs: [] }), step('b')];
    const late = [step('a'), step('b'), list({ jobs: [] }), list({ jobs: [] })];
    expect(diff(early, late)).toBeFalsy();
    expect(diff(early, [step('a'), step('b'), list({ jobs: ['x'] })])).toBeTruthy();
  });

  it('the list of copies on the timer is compared per launch, also behind the first words of git (D-105, D-106)', () => {
    const PRE = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit'];
    const git = (...args: string[]) => ({ k: 'edge', what: 'execFile', file: '<path>', args, cwd: '<project1>' });
    for (const pre of [[], PRE.slice(0, 2), PRE]) {
      const list = git(...pre, 'worktree', 'list', '--porcelain');
      const once = [step('a'), list, step('b'), git(...pre, 'worktree', 'prune')];
      // One more round of the timer, in the same step or in another one.
      expect(diff(once, [step('a'), list, list, step('b'), git(...pre, 'worktree', 'prune'), list])).toBeFalsy();
      // A launch that never lists them is a difference, and so is any other git of a step.
      expect(diff(once, [step('a'), step('b'), git(...pre, 'worktree', 'prune')])).toBeTruthy();
      expect(diff(once, [step('a'), list, step('b')])).toBeTruthy();
    }
    // The words themselves are still compared: a list without them is a difference.
    const bare = git('worktree', 'list', '--porcelain');
    expect(diff([step('a'), git(...PRE, 'worktree', 'list', '--porcelain')], [step('a'), bare])).toBeTruthy();
  });

  it('the git of a tick that ends while its plugin is switched off is not a difference, a killed program is', () => {
    const PS = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { }';
    const look = {
      k: 'edge',
      what: 'execFile',
      file: '<path>',
      args: ['-NoProfile', '-NonInteractive', '-Command', PS],
      double: false,
    };
    const kill = {
      k: 'edge',
      what: 'execFileSync',
      file: '<path>',
      args: ['/T', '/F', '/PID', '9232'],
      double: false,
      thread: true,
    };
    const off = '[<pid>] плагин git: главная часть остановлена';
    const said = (rest: string) =>
      `[<pid>] плагин git: поток запуска вышел, его программы не догашены (9232) — погашены по снимку: ${rest}`;
    const log = (...lines: string[]) => ({ k: 'log', file: 'main.log', lines });
    const none = said('живых уже не было');
    // The same, when the thread was stopped before it said that its program had ended.
    const left =
      '; не гасил 9232: номера нет в снимке, а когда вышла программа, неизвестно — её потомков не отличить от чужих';
    const calm = [step('git-off'), log(off), step('git-on'), log()];
    // The thread killed it, or it had just ended; the line may come a step later than the look.
    expect(diff(calm, [step('git-off'), kill, log(off), step('git-on'), log()])).toBeFalsy();
    expect(diff(calm, [step('git-off'), kill, look, log(off, none), step('git-on'), log()])).toBeFalsy();
    expect(diff(calm, [step('git-off'), kill, look, log(off), step('git-on'), log(none)])).toBeFalsy();
    const late = said(`живых уже не было${left}`);
    expect(diff(calm, [step('git-off'), kill, look, log(off, late), step('git-on'), log()])).toBeFalsy();
    // A look without the line, a second look, a program that was alive and a taskkill that failed stay differences.
    expect(diff(calm, [step('git-off'), look, log(off), step('git-on'), log()])).toBeTruthy();
    expect(diff(calm, [step('git-off'), look, look, log(off, none), step('git-on'), log()])).toBeTruthy();
    const failed = '; taskkill не сработал: 9232';
    for (const rest of ['9232', `9232${left}`, `живых уже не было${failed}`, `живых уже не было${left}${failed}`])
      expect(diff(calm, [step('git-off'), kill, look, log(off, said(rest)), step('git-on'), log()])).toBeTruthy();
  });

  it('the process table of plain terminals is compared per launch, the other starts of PowerShell in their step (#223)', () => {
    // main/agents.ts psRows: the live PowerShell its 10 s timer asks which agent runs in a plain terminal.
    const spawn = (args: string[], file = '<path>') => ({ k: 'edge', what: 'spawn', file, args, double: false });
    const table = spawn(['-NoProfile', '-NonInteractive', '-Command', '-']);
    const launch = (index: number) => ({ k: 'launch', index, code: 0 });
    const early = [launch(0), step('tab-3'), table, step('echo-1')];
    const late = [launch(0), step('tab-3'), step('echo-1'), table];
    expect(diff(late, early)).toBeFalsy();
    // A launch without it, or with it in the other launch, or with another command line, stays a difference.
    expect(diff(late, [launch(0), step('tab-3'), step('echo-1')])).toBeTruthy();
    expect(diff(late, [launch(0), step('tab-3'), step('echo-1'), launch(1), table])).toBeTruthy();
    const other = spawn(['-NoProfile', '-NonInteractive', '-Command', 'Get-Date']);
    expect(diff(late, [launch(0), step('tab-3'), other, step('echo-1')])).toBeTruthy();
    // Another start of PowerShell stays in its step.
    expect(diff([launch(0), step('a'), other, step('b')], [launch(0), step('a'), step('b'), other])).toBeTruthy();
  });

  it("hang-watch's pause line is left out after normalization, other lines stay", () => {
    const base = [step('s'), log('[<pid>] плагин frame: выключен')];
    const loaded = [step('s'), log('[<pid>] плагин frame: выключен', '[<pid>] пауза <ms>, синхронного вызова не было')];
    expect(diff(base, loaded)).toBeFalsy();
    expect(diff(base, [step('s'), log('[<pid>] плагин frame: включён')])).toBeTruthy();
  });
});
