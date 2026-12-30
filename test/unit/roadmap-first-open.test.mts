// A project that came from another computer is opened, and nobody presses anything: no command that stands in its files is
// started, whatever the file says of the card, the phase or the job. The window parts are real, the checker and claude are
// stand-ins that would leave their name as the commands do.
import { execFileSync, type ChildProcess } from 'node:child_process';
import channel from 'node:diagnostics_channel';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vite-plus/test';
import * as fast from './roadmap-check-fast.mts';

const require = createRequire(import.meta.url);
const board = require('../../plugins/roadmap/board.js');
const credits = require('../../plugins/credits/main.js');

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-first-open-')));
/** The project that is opened, and its board. */
let project = '';
let root = '';
const STARTED = path.join(dir, 'started.txt');
const leaves = (name: string) => `require('fs').appendFileSync(${JSON.stringify(STARTED)}, ${name} + '\\n');`;
/** A command of the project: its name goes into the file "started". */
const command = (name: string) => `node mark.cjs ${name}`;

let slowAgain = () => {};
/** Every program that was started, and what was asked for by name: a tab, the runner of a job. */
const programs: ChildProcess[] = [];
const asked: string[] = [];
const born = (m: unknown) => void programs.push((m as { process: ChildProcess }).process);
beforeAll(() => {
  for (const stub of ['checker', 'claude']) {
    fs.writeFileSync(path.join(dir, `${stub}.js`), leaves(`'${stub}'`));
    vi.stubEnv(stub === 'claude' ? 'KERMACH_CREDITS_CLAUDE' : 'KERMACH_GRADER', path.join(dir, `${stub}.js`));
  }
  vi.stubEnv('KERMACH_CHECK_QUEUE', `kermach-check-${process.pid}-first-open`);
  slowAgain = fast.quicken();
});
afterAll(() => {
  slowAgain();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A phase with its state and other keys. */
const phase = (id: string, status: string, ...head: string[]) =>
  fs.writeFileSync(
    path.join(root, `${id}.md`),
    ['---', `id: ${id}`, `status: ${status}`, ...head, '---', `# Phase ${id}`, 'Цель: x', ''].join('\n'),
  );
let cards = 0;
/** The next card of a phase; its command is in the header, or in backticks in the words "How to check". */
function card(ph: string, status: string, o: { words?: boolean; head?: string[] } = {}) {
  const id = `t${++cards}`;
  const line = command(`${id}-${ph}`);
  const head = [`id: ${id}`, `phase: ${ph}`, `status: ${status}`, 'kind: сделать', 'agent: claude', 'depends: []'];
  // The dates are of now, as on a board that was worked on a minute ago.
  head.push(`created: ${board.stamp()}`, ...(status === 'готово' ? [`closed: ${board.stamp()}`] : []));
  if (!o.words) head.push(`check_run: ${line}`);
  const body = ['Что сделать: x', 'Зачем: y', 'Файлы: `a.txt`', `Как проверить: ${o.words ? `\`${line}\`` : 'by eye'}`];
  const text = ['---', ...head, ...(o.head ?? []), '---', `# Card ${id}`, ...body, 'Особые указания: —', ''];
  fs.writeFileSync(path.join(root, `${id}.md`), text.join('\n'));
  return id;
}
/**
 * The job of a card on credits, in this state, with a command and a list of what its agent may run. With "its own" copy the
 * answer is the folder and the branch: a copy of the project as the program makes it.
 */
function job(id: string, head: Record<string, string>) {
  const line = command(`job-${id}`);
  const made = credits.add(project, { title: 'job', kind: 'агент', card: id, check: line, budget: '5' });
  const own =
    head.copy === 'its own'
      ? { copy: path.join(project, '..', `copy-${made}`), branch: `kermach/credits-${made}` }
      : {};
  credits.patchHead(path.join(project, credits.DIR, `${made}.md`), { allow: `[${line}]`, ...head, ...own });
  return own.copy ? [own.copy, own.branch] : null;
}

const STATUSES = ['в очереди', 'в работе', 'ждёт ответа', 'пауза', 'готово'];
/** The last thing the program says of a board it has not seen before. */
const WITH_JOBS = '«прошло», но записи о нём на этом компьютере нет';
const ALL_DONE = 'команда проверки не утверждена: node mark.cjs passport';

it.each([
  ['cards in every state, jobs on credits in every state', STATUSES, WITH_JOBS],
  ['all cards are done, so the whole project is to be checked', ['готово'], ALL_DONE],
])('a project of someone else is opened, %s: nothing starts by itself', { timeout: 60000 }, async (_what, on, last) => {
  const here = path.join(dir, String(on.length));
  project = path.join(here, 'shop');
  root = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  cards = 0;
  fs.rmSync(STARTED, { force: true });
  fs.writeFileSync(path.join(project, 'mark.cjs'), leaves('process.argv[2]'));
  fs.writeFileSync(
    path.join(project, 'package.json'),
    JSON.stringify({ scripts: { test: command('script'), prepare: command('prepare') } }),
  );
  // The command of the whole project: it is due when all cards of a phase are done.
  const passport = ['---', 'checks: да', `check_all: ${command('passport')}`, '---', '# Passport', ''];
  fs.writeFileSync(path.join(root, 'passport.md'), passport.join('\n'));
  phase('f1', 'идёт');
  phase('f2', 'идёт', 'solo: да');
  phase('f3', 'идёт');
  phase('f4', 'готова');
  for (const status of on)
    for (const ph of ['f1', 'f2']) {
      card(ph, status);
      card(ph, status, { words: true });
    }
  card('f1', on[0]!, { head: ['check_heavy: да', 'check_by: программа'] });
  card('f1', 'готово', { head: ['checked: принято', 'check_result: прошла'] });
  // The phases whose cards are all done: one goes on, the other is accepted.
  card('f3', 'готово');
  card('f4', 'готово');
  const copy = path.join(here, 'copy');
  fs.mkdirSync(copy);
  const jobs = [
    ['в очереди', {}],
    ['идёт', { pid: '1', copy }],
    ['не прошло', { copy, branch: 'kermach/credits-c3', result: 'не прошло: проверка не прошла' }],
    ['прошло', { copy, branch: 'kermach/credits-c4', result: 'ok', closed: board.stamp() }],
    ['прошло', { copy: project, branch: 'main', result: 'ok', closed: board.stamp() }],
    ['не прошло', { copy: 'its own', result: 'не прошло: проверка не прошла' }],
    ['прошло', { copy: 'its own', result: 'ok', closed: board.stamp() }],
  ] as const;
  const copies: (string[] | null)[] = [];
  for (const [status, more] of on === STATUSES ? jobs : []) {
    copies.push(job(card('f1', 'в работе'), { status, ...more }));
    copies.push(job(card('f1', 'в работе', { words: true }), { status, ...more }));
  }
  fast.gitCommitted(project, 'other');
  for (const own of copies)
    if (own) execFileSync('git', ['worktree', 'add', '-q', '-b', own[1]!, own[0]!], { cwd: project, stdio: 'ignore' });

  let bag: any = {};
  const log: string[] = [];
  const mine = path.join(here, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(mine, { recursive: true });
  channel.subscribe('child_process', born);
  const window = await fast.opened<any>(() =>
    require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: project },
      dataDir: mine,
      log: (m: string) => log.push(m),
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: () => true,
      readTab: async () => ({ text: '' }),
      writeTab: async () => ({ ok: true }),
      terminals: async () => ({ tabs: [], waiting: [] }),
      onState: () => () => {},
      openTab: async (t: { title: string }) => (asked.push(`tab ${t.title}`), { error: 'no tab' }),
      showTab: async () => ({ ok: true }),
      notify: () => {},
    }),
  );
  const panel = credits({
    project: { path: project },
    dataDir: path.join(here, 'data', 'plugins-data', 'credits'),
    runner: () => (asked.push('runner'), process.pid),
    tickMs: 0,
    batchMs: -1,
  });
  try {
    await window.ready;
    await panel.handle('list');
    // What is looked at in the window: every card with its command, and every phase.
    const { cards: shown, phases } = await window.api.handle('board');
    expect([shown.length, phases.length]).toEqual([cards, 4]);
    for (const c of shown) await window.api.handle('checkState', c.id);
    await window.api.handle('sync');
    const said = () => log.some((l) => l.includes(last));
    await fast.until(() => said() || fs.existsSync(STARTED));
    await fast.settled(() => [log.length, programs.length], { ms: 500 });
    expect(fs.existsSync(STARTED) ? fs.readFileSync(STARTED, 'utf8').trim().split('\n') : []).toEqual([]);
    expect(said()).toBe(true);
    const files = programs.map((c) => String(c.spawnfile));
    expect([...asked, ...files.filter((p) => !/\bgit(\.exe)?$/i.test(p))]).toEqual([]);
  } finally {
    channel.unsubscribe('child_process', born);
    window.api.stop('test');
    panel.stop?.('test');
  }
});
