// The rules of the small record (test/record/lines.cjs) on records made by hand: what is red, and what is not. Then its
// command (test/record/run.cjs) with sessions made by hand.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const { BROKEN, PS_COMMAND, linesOf, isTimer, format, parse, merge, report, installWrites } =
  req('../record/lines.cjs');
const { SESSIONS, options, all } = req('../record/run.cjs');

type Rec = { [k: string]: unknown };
type Launch = { lines: string[]; ok: boolean; step: string; why: string };

// As on the GitHub runner: the temporary folder has a short name, and the run is inside a system folder called kermach-….
const SHORT = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kermach-t12\\kermach-transcript-AbCdEf';
const LONG = SHORT.replace('RUNNER~1', 'runneradmin');
const GIT = 'C:\\Program Files\\Git\\cmd\\git.exe';
const PS = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit'];
const KEY = 'sk-a-key-typed-by-the-session';
const ID = (n: number) => `0000000${n}-1111-4222-8333-444444444444`;

const edge = (what: string, more: Rec = {}): Rec => ({ k: 'edge', what, ...more });
const git = (args: string[], more: Rec = {}) => edge('execFile', { file: GIT, args, thread: true, ...more });
const files = (root: string, all: Rec): Rec => ({ k: 'files', root, files: all });
const wrote = (path: string): Rec => ({ k: 'write', path });
const ask = (msg: Rec, conn = 'window:main 60'): Rec => ({ k: 'daemon', dir: 'c2d', conn, msg });
const reply = (msg: Rec, conn = 'window:main 60'): Rec => ({ k: 'daemon', dir: 'd2c', conn, msg });
const create = (id: number, title: string, sid: string, more: Rec = {}) => [
  ask({ id, cmd: 'create', title, cwd: `${SHORT}\\alpha`, cols: 69, rows: 20, ...more }),
  reply({ id, ok: true, session: { sid } }),
];

const launch = (records: Rec[], code = 0) => ({
  code,
  records: [{ k: 'step', name: 'open' }, ...records, files(`${SHORT}\\home-of-nothing`, {})],
});
const raw = (...launches: { code: number; records: Rec[] }[]) => ({
  launches,
  projects: [`${SHORT}\\alpha`],
  dirs: { tmp: SHORT, data: `${SHORT}\\data`, home: `${SHORT}\\home` },
  long: Object.fromEntries(['', '\\alpha', '\\data', '\\home'].map((d) => [SHORT + d, LONG + d])),
  appRoot: 'D:\\a\\kermach',
  exe: 'D:\\a\\kermach\\node_modules\\electron\\dist\\electron.exe',
  daemonFile: 'D:\\a\\built\\dist\\daemon-next.cjs',
  daemonKey: 'the-key-of-the-daemon',
  secrets: [KEY],
  p1: '\\\\.\\pipe\\kermach-test-7-abc',
  p2: '\\\\.\\pipe\\kermach-test-7-abc-1',
});
const run = (...launches: { code: number; records: Rec[] }[]): Launch[] => linesOf(raw(...launches));
const lines = (...records: Rec[]) => run(launch(records))[0]!.lines;
/** What is told when the record is made of `was` and the run has `now`. */
const told = (was: Rec[], now: Rec[]) => report('s', parse(format([lines(...was)])), run(launch(now)));
const both = (minus: string, plus: string) => ['s, launch 0', `  - ${minus}`, `  + ${plus}`];

const STATUS = ['--no-optional-locks', '-C', `${SHORT}\\alpha`, 'status', '--porcelain=v1', '-z', '-b', '-uall'];
const STATUS_LINE = `program git.exe ${SAFE.join(' ')} --no-optional-locks -C <project1> status --porcelain=v1 -z -b -uall`;

describe('the small record: programs', () => {
  it('an unknown program is red, and so is one that is not started any more', () => {
    expect(told([], [edge('spawn', { file: 'C:\\tools\\New.exe', args: ['--x', 'a b'] })])).toEqual([
      's, launch 0',
      '  + program new.exe --x "a b"',
    ]);
    const prune = git([...SAFE, 'worktree', 'prune'], { cwd: `${SHORT}\\alpha` });
    expect(told([prune], [])).toEqual([
      's, launch 0',
      `  - program git.exe ${SAFE.join(' ')} worktree prune | in <project1>`,
    ]);
  });
  it('the git of a timer may be missing, but not have other words or another folder', () => {
    const status = git([...SAFE, ...STATUS]);
    expect(format([lines(status)])).toBe(`== launch 0 ==\n~ ${STATUS_LINE}\n`);
    expect(told([status], [])).toEqual([]);
    const plus = (args: string[]) => told([status], [git(args)]);
    expect(plus(['-c', 'core.fsmonitor=false', ...STATUS])).toEqual([
      's, launch 0',
      '  + program git.exe -c core.fsmonitor=false --no-optional-locks -C <project1> status --porcelain=v1 -z -b -uall',
    ]);
    expect(plus([...SAFE, ...STATUS.with(2, `${SHORT}\\home`)])).toEqual([
      's, launch 0',
      `  + ${STATUS_LINE.replace('<project1>', '<home>')}`,
    ]);
    expect(plus([...SAFE, ...STATUS.with(7, '-unormal')])).toEqual([
      's, launch 0',
      `  + ${STATUS_LINE.replace('-uall', '-unormal')}`,
    ]);
  });
  it('the timers are these six command lines', () => {
    for (const a of [
      'rev-parse --show-prefix --show-toplevel',
      '--no-optional-locks -c core.quotepath=false -C <project1> rev-parse --show-toplevel',
      'worktree list --porcelain | in <project1>',
      'rev-list --count HEAD..kermach/alpha-<time> | in <project1>',
      'status --porcelain | in <tmp>/alpha-copies/alpha-<time>',
    ])
      expect(isTimer(`program git.exe ${SAFE.join(' ')} ${a}`), a).toBe(true);
    for (const a of [
      'program git.exe status --porcelain --ignored | in <project1>',
      'program git.exe worktree prune | in <project1>',
      'program git.exe rev-list --count HEAD..main',
      'program <project1>/git.exe status --porcelain',
      'daemon write "Terminal" "git status --porcelain"',
    ])
      expect(isTimer(a), a).toBe(false);
  });
  it('a git.exe planted in the project is not the git of the machine', () => {
    expect(lines(edge('execFile', { file: `${LONG}\\alpha\\git.exe`, args: ['status', '--porcelain'] }))).toEqual([
      'program <project1>/git.exe status --porcelain',
    ]);
  });
  it('three command lines are left out, each as a whole', () => {
    const ps = (...args: string[]) =>
      edge('execFile', { file: PS, args: ['-NoProfile', '-NonInteractive', '-Command', ...args] });
    const kill = (thread: boolean, ...args: string[]) =>
      edge('execFileSync', { file: 'C:\\Windows\\System32\\taskkill.exe', args, ...(thread ? { thread } : {}) });
    expect(lines(ps('-'), ps(PS_COMMAND), kill(true, '/T', '/F', '/PID', '60'))).toEqual([]);
    expect(lines(ps('Get-Process'), ps('-', 'x'), ps(`${PS_COMMAND} `))).toHaveLength(3);
    expect(lines(edge('execFile', { file: `${SHORT}\\alpha\\powershell.exe`, args: ['-Command', '-'] }))).toHaveLength(
      1,
    );
    expect(lines(kill(false, '/T', '/F', '/PID', '60'), kill(true, '/F', '/PID', '60'))).toEqual([
      'program taskkill.exe /F /PID <n>',
      'program taskkill.exe /T /F /PID <n>',
    ]);
  });
  it('the look at all processes is the command of main/proc-table.ts', () => {
    const src = readFileSync(new URL('../../main/proc-table.ts', import.meta.url), 'utf8');
    expect(src).toContain(`const PS_COMMAND =\n  '${PS_COMMAND}';`);
  });
  it('an encoded script is text, on one line', () => {
    const script = Buffer.from(`Get-Item '${LONG}\\data\\x.json'\n`, 'utf16le').toString('base64');
    expect(lines(edge('spawn', { file: PS, args: ['-EncodedCommand', script] }))).toEqual([
      `program powershell.exe -EncodedCommand "Get-Item '<data>/x.json'\\n"`,
    ]);
  });
});

describe('the small record: names', () => {
  it('a folder is known in both spellings, with either separator, in any case, and only as a whole', () => {
    const at = (p: string) => lines(edge('shell.openPath', { args: [p] }))[0];
    for (const p of [SHORT, LONG, SHORT.toLowerCase(), LONG.replaceAll('\\', '/')])
      expect(at(`${p}\\alpha\\a b\\c.md`)).toBe('shell.openPath ["<project1>/a b/c.md"]');
    expect(at(`${SHORT}\\alpha-copies\\alpha-1127-1200`)).toBe('shell.openPath ["<tmp>/alpha-copies/alpha-<time>"]');
    expect(at(`cd "${LONG.toLowerCase()}\\alpha" && x ${SHORT}\\alpha.bak\\y`)).toBe(
      'shell.openPath ["cd \\"<project1>\\" && x <tmp>/alpha.bak/y"]',
    );
  });
  it('an id is known by its form, a number only by its place, a secret by its value', () => {
    const at = (...args: string[]) => lines(edge('shell.x', { args }))[0];
    expect(at(ID(1), 'a-0123abcd', '0123456789ab', 'f'.repeat(40), '60')).toBe(
      'shell.x ["<id>","<id>","<id>","<sha>","60"]',
    );
    // The name of a file about a folder is made of its path, and each run has its own folders.
    expect(at('folder-trust/0123456789abcdef.json', '0123456789abcde')).toBe(
      'shell.x ["folder-trust/<id>.json","0123456789abcde"]',
    );
    expect(at(`${SHORT}\\kermach-a-0123abcd-60.xml`, 'x.del-60', KEY)).toBe(
      'shell.x ["<tmp>/kermach-<id>-<n>.xml","x.del-<n>","<secret>"]',
    );
  });
  it('the other acts: an address without its query, a dialog by its name, a thread not at all', () => {
    expect(
      lines(
        edge('fetch', { url: 'https://example.invalid/a?b=c' }),
        edge('dialog.showOpenDialog', { options: { title: 'words' } }),
        edge('worker', { file: 'D:\\a\\kermach\\dist\\main\\exec-worker.js' }),
        edge('utilityProcess.fork', { file: 'D:\\a\\kermach\\plugins\\roadmap\\codemap\\child.js', args: [] }),
      ),
    ).toEqual([
      'dialog.showOpenDialog',
      'network https://example.invalid/a',
      'program <app>/plugins/roadmap/codemap/child.js',
    ]);
  });
});

describe('the small record: files', () => {
  const DATA = `${SHORT}\\data`;
  it('a lost key is red, another value is not', () => {
    const settings = (v: Rec) => files(DATA, { 'settings.json': v });
    expect(told([settings({ theme: 'a', tabs: [{ id: 1 }] })], [settings({ theme: 'b', tabs: [{ id: 2 }] })])).toEqual(
      [],
    );
    expect(told([settings({ tabs: [{ id: 1, color: 'a' }] })], [settings({ tabs: [{ id: 1 }] })])).toEqual([
      's, launch 0',
      '  - file <data>/settings.json .tabs[].color',
    ]);
    expect(told([settings({ theme: 'a', v: 1 })], [settings({ v: 1 })])).toEqual([
      's, launch 0',
      '  - file <data>/settings.json .theme',
    ]);
  });
  it('a tab or a project that stands twice is red, with the same keys; no other list is counted', () => {
    const tabs = (...sids: string[]) =>
      files(DATA, { [`tabs\\${ID(1)}.json`]: { v: 1, tabs: sids.map((sid) => ({ sid })) } });
    expect(told([tabs('t1', 't2')], [tabs('t1', 't1', 't2')])).toEqual(
      both('file <data>/tabs/<id>.json .tabs (2)', 'file <data>/tabs/<id>.json .tabs (3)'),
    );
    const projects = (...names: string[]) =>
      files(DATA, { 'projects.json': { v: 2, projects: names.map((name) => ({ name })), groups: names } });
    expect(told([projects('a', 'b')], [projects('a')])).toEqual(
      both('file <data>/projects.json .projects (2)', 'file <data>/projects.json .projects (1)'),
    );
    // An empty list has no keys of its entries, only its length.
    expect(lines(tabs())).toContain('file <data>/tabs/<id>.json .tabs (0)');
  });
  it('a deleted file is red, and so is one that stays', () => {
    const before = files(`${SHORT}\\alpha`, { 'k1.md': ['x'], 'k2.md': ['x'] });
    const after = files(`${SHORT}\\alpha`, { 'k1.md': ['x'] });
    expect(lines(before, after)).toEqual(['file <project1>/k1.md', 'gone <project1>/k2.md']);
    expect(told([before, after], [before, before])).toEqual(both('gone <project1>/k2.md', 'file <project1>/k2.md'));
    expect(told([before, before], [before, after])).toEqual(both('file <project1>/k2.md', 'gone <project1>/k2.md'));
  });
  it('a file that could not be read at the exit is as it was before; a broken JSON and an empty text are told', () => {
    for (const no of ['<unreadable>', '<unreadable EBUSY>'])
      expect(lines(files(DATA, { 'a.json': { b: 1 } }), files(DATA, { 'a.json': no }))).toEqual([
        'file <data>/a.json',
        'file <data>/a.json .b',
      ]);
    expect(lines(files(DATA, { 'a.json': BROKEN, 'b.md': [''], 'c.json': ['text'] }))).toEqual([
      'file <data>/a.json (broken JSON)',
      'file <data>/b.md (empty)',
      'file <data>/c.json',
    ]);
  });
  it('the inside of .git, the moments of a write and the files of Chromium are not read; what stays in <tmp> is', () => {
    expect(
      lines(
        files(DATA, { 'x.json.tmp': ['x'], 'a.sqlite-wal': ['x'], 'chromium/a': ['x'], 'diag/hang-1.txt': ['x'] }),
        files(`${SHORT}\\alpha`, { '.git/HEAD': ['x'], '.git/objects/ab/cd': ['x'] }),
        files(SHORT, { 'kermach-wt-aB3dE6/index': ['x'], 'kermach-wt-aB3dE6/b': ['x'] }),
      ),
    ).toEqual(['file <project1>/.git/', 'left <tmp>/kermach-wt-<id>']);
  });
  it('a file written in the home of the run is red, also when the run is inside a folder called kermach-…', () => {
    const own = [`${SHORT}\\data\\a`, `${LONG}\\alpha\\b`, `${SHORT}\\kermach-ps-aB3dE6\\c`].map(wrote);
    expect(told([], [...own, wrote(`${LONG}\\home\\kermach-settings.json`)])).toEqual([
      's, launch 0',
      '  + file <home>/kermach-settings.json',
    ]);
    expect(
      lines(wrote('C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\kermach-t12\\x'), wrote(`${SHORT}\\y`)),
    ).toHaveLength(2);
  });
  it('another hour of a task is red', () => {
    const task = (time: string) => {
      const xml = `<Task>\n  <Triggers>T${time}:00</Triggers>\n</Task>\n`;
      return files(DATA, {
        'fake-schtasks/calls.jsonl': [JSON.stringify({ args: ['/Create', '/TN', 'Kermach\\a-0123abcd'], xml }), ''],
      });
    };
    const line = (time: string) => `task /Create /TN Kermach\\<id> <Task><Triggers>T${time}:00</Triggers></Task>`;
    expect(told([task('09:00')], [task('18:30')])).toEqual(both(line('09:00'), line('18:30')));
  });
});

describe('the small record: the daemon', () => {
  const claude = (other: string) =>
    create(1, 'Claude', 'sid-1', {
      meta: { claudeSessionId: ID(1) },
      wake: { args: ['--resume', other], env: { PATH: 'D:\\a\\kermach\\bin;C:\\x' } },
    });
  it('a sleeping agent that would resume another conversation is red', () => {
    expect(told(claude(ID(1)), claude(ID(2)))).toEqual(
      both(
        'daemon create "Claude" wake.args=["--resume","<id1>"]',
        'daemon create "Claude" wake.args=["--resume","<id2>"]',
      ),
    );
  });
  it('one line for each value; the size, the number of the request and the folders of the machine are not read', () => {
    const env = {
      KERMACH_AGENT_HINT: 'words',
      KERMACH_BROWSER_AUTH: 'a-long-secret',
      KERMACH_BROWSER_PIPE: '\\\\.\\pipe\\kermach-test-7-abc-1-browser',
      Path: 'D:\\a\\built\\bin;C:\\Windows',
    };
    expect(
      lines(
        ask({ id: 1, cmd: 'hello', name: 'main 60', key: 'the-key' }),
        ...create(2, 'Terminal', 'sid-1', { file: PS, env }),
        ask({ cmd: 'resize', sid: 'sid-1', cols: 1, rows: 1 }),
        ask({ id: 3, cmd: 'sleep', min: 60 }),
        ask({ id: 4, cmd: 'update', sid: 'sid-1', meta: { hidden: null } }),
        ask({ id: 5, cmd: 'kill', sid: 'sid-1' }),
        ask({ id: 6, cmd: 'kill', sid: 'nobody' }),
      ),
    ).toEqual([
      'daemon create "Terminal" cwd=<project1>',
      'daemon create "Terminal" env.KERMACH_AGENT_HINT',
      'daemon create "Terminal" env.KERMACH_BROWSER_AUTH=<secret>',
      'daemon create "Terminal" env.KERMACH_BROWSER_PIPE="\\\\\\\\.\\\\pipe\\\\<pipe>-browser"',
      'daemon create "Terminal" env.Path=<app>/bin',
      'daemon create "Terminal" file="powershell.exe"',
      'daemon hello key=<secret>',
      'daemon hello name="main <n>"',
      'daemon kill "?"',
      'daemon kill "Terminal"',
      'daemon sleep min=60',
      'daemon update "Terminal" meta.hidden=null',
    ]);
  });
  it('what is typed is one line, in a tab of an earlier launch too; what the terminal says by itself is not read', () => {
    const type = (...data: string[]) => data.map((d) => ask({ cmd: 'write', sid: 'sid-1', data: d }));
    const [, second] = run(
      launch(create(1, 'Terminal', 'sid-1')),
      launch(type('l', 's', '\x1b[O', '\r', '\x1b[200~a\nb')),
    );
    expect(second!.lines).toEqual(['daemon write "Terminal" "ls\\r\\u001b[200~a\\nb"']);
  });
});

describe('the small record: a run against the record', () => {
  const openPath = (x: string) => edge('shell.openPath', { args: [x] });
  it('a launch that stopped early tells its step and only its new lines', () => {
    const was = parse(format([lines(openPath('a')), lines(openPath('b'))]));
    const stopped = launch([openPath('c'), { k: 'error', message: `waited for\n${SHORT}\\alpha` }], 1);
    expect(report('s', was, run(stopped))).toEqual([
      's: ended at step open, launch 0 (waited for <project1>; exit code 1)',
      's, launch 0',
      '  + shell.openPath ["c"]',
    ]);
    expect(report('s', was, run(launch([openPath('a')])))).toEqual([
      's: launch 1 did not start',
      's, launch 1',
      '  - shell.openPath ["b"]',
    ]);
  });
  it('a launch is red without a difference too: an error, another code, no look at the files at the exit', () => {
    const red = (l: ReturnType<typeof launch>) => report('s', [[]], run(l));
    expect(red(launch([]))).toEqual([]);
    expect(red(launch([{ k: 'error', message: 'x' }]))).toEqual(['s: ended at step open, launch 0 (x)']);
    expect(red(launch([], 3))).toEqual(['s: ended at step open, launch 0 (exit code 3)']);
    const late = launch([]);
    late.records.push({ k: 'step', name: 'quit' });
    expect(red(late)).toEqual(['s: ended at step quit, launch 0 (no look at the files at the exit)']);
  });
  it('the record of three runs has every line of a timer, and refuses another line that one run missed', () => {
    const status = git([...SAFE, ...STATUS]);
    const runs = (...all: Rec[][]) => merge(all.map((r) => run(launch(r))));
    expect(runs([openPath('a')], [openPath('a'), status], [openPath('a')])).toEqual({
      launches: [[STATUS_LINE, 'shell.openPath ["a"]']],
      unstable: [],
    });
    expect(runs([openPath('a')], [], [openPath('a')]).unstable).toEqual([
      { launch: 0, line: 'shell.openPath ["a"]', times: 2 },
    ]);
  });
  it('a mark put by hand is refused, and the line ends of Windows are not', () => {
    const text = format([lines(openPath('a'))]);
    expect(parse(text.replaceAll('\n', '\r\n'))).toEqual([['shell.openPath ["a"]']]);
    expect(() => parse(text.replace('  shell', '~ shell'))).toThrow('--write');
  });
});

describe('the small record: the wrap of fs', () => {
  it('tells each written path once, the target of a rename, and nothing that is only read', () => {
    const calls: string[] = [];
    const names = ['writeFile', 'appendFile', 'copyFile', 'cp', 'link', 'rename', 'open'];
    const some = (end: string) =>
      Object.fromEntries(names.map((n) => [n + end, () => void calls.push(n + end)])) as Record<
        string,
        (...a: unknown[]) => unknown
      >;
    const fs = { ...some('Sync'), ...some(''), createWriteStream: () => 'stream', promises: some('') } as any;
    const paths: string[] = [];
    installWrites(fs, (p: string) => paths.push(p.replace(/^.*[\\/]/, '')));
    fs.writeFileSync('/r/1', '');
    fs.appendFileSync('/r/1', '');
    fs.renameSync('/r/no', '/r/2');
    fs.copyFileSync('/r/no', '/r/3');
    fs.cpSync('/r/no', '/r/4');
    fs.linkSync('/r/no', '/r/5');
    fs.openSync('/r/no');
    fs.openSync('/r/no', 'r');
    fs.openSync('/r/no', 0);
    fs.openSync('/r/6', 'a');
    fs.openSync('/r/7', 0x101);
    fs.open('/r/no', () => {});
    fs.writeFileSync(7, '');
    fs.writeFile(Buffer.from('/r/8'), '', () => {});
    fs.promises.writeFile(new URL('file:///C:/r/9'), '');
    fs.promises.rename('/r/no', '/r/10');
    expect(fs.createWriteStream('/r/11')).toBe('stream');
    expect(paths).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
    expect(calls).toHaveLength(16);
  });
});

describe('the small record: the command', () => {
  const COMMAND = fileURLToPath(new URL('../record/run.cjs', import.meta.url));
  const openPath = (x: string) => edge('shell.openPath', { args: [x] });
  /** Runs the command on a record of its own; each start of a session gives the next of `runs`. */
  const command = async (o: { record?: string; write?: boolean; runs: (Rec[] | Error)[]; more?: Rec }) => {
    const expected = mkdtempSync(join(tmpdir(), 'kermach-record-'));
    try {
      const file = join(expected, 'settings.txt');
      if (o.record !== undefined) writeFileSync(file, o.record);
      const said: string[] = [];
      const asked: Rec[] = [];
      const start = async (_name: string, how: Rec) => {
        asked.push(how);
        const now = o.runs[asked.length - 1]!;
        if (now instanceof Error) throw now;
        const code = now.some((r) => r.k === 'error') ? 1 : 0;
        return { ...raw({ ...launch(now, code), diag: 'the last words' } as any), leftovers: [], ...o.more };
      };
      const ok = await all(
        { write: !!o.write, sessions: ['settings'], appRoot: 'x', out: '', expected },
        start,
        (s: string) => said.push(s),
      );
      return { ok, said, asked, file: existsSync(file) ? readFileSync(file, 'utf8') : '' };
    } finally {
      rmSync(expected, { recursive: true, force: true });
    }
  };
  const RECORD = format([lines(openPath('a'))]);

  it('compares: green as the record says, red with the lines that differ, and red without a record', async () => {
    const green = await command({ record: RECORD, runs: [[openPath('a')]] });
    expect([green.ok, green.said]).toEqual([true, ['settings: green', 'RECORD: green']]);
    expect(green.asked).toEqual([expect.objectContaining({ twin: true, record: true, appRoot: 'x' })]);
    const slow = await command({
      record: RECORD,
      runs: [[openPath('a')]],
      more: { launches: [{ ...launch([openPath('a')]), diag: 'step open\nno answer of projects in 5 s\n' }] },
    });
    expect([slow.ok, slow.said[0]]).toEqual([true, 'settings: no answer of projects in 5 s']);
    const red = await command({ record: RECORD, runs: [[openPath('b')]] });
    expect([red.ok, red.said]).toEqual([
      false,
      [
        ...both('shell.openPath ["a"]', 'shell.openPath ["b"]').with(0, 'settings, launch 0'),
        'settings: RED',
        'RECORD: RED',
      ],
    ]);
    expect(red.file).toBe(RECORD);
    const none = await command({ runs: [] });
    expect([none.ok, none.asked.length]).toEqual([false, 0]);
  });
  it('a run that failed, one that did not start and one that left a process are red', async () => {
    const failed = await command({ record: RECORD, runs: [[{ k: 'error', message: 'x' }]] });
    expect([failed.ok, failed.said]).toEqual([
      false,
      [
        'settings: ended at step open, launch 0 (x; exit code 1)',
        'settings: the journal of launch 0:',
        'the last words',
        'settings: RED',
        'RECORD: RED',
      ],
    ]);
    expect((await command({ record: RECORD, runs: [new Error('no build')] })).ok).toBe(false);
    const more = { leftovers: ['7 node.exe'] };
    expect((await command({ record: RECORD, runs: [[openPath('a')]], more })).ok).toBe(false);
    expect((await command({ write: true, runs: Array(3).fill([openPath('a')]), more })).file).toBe('');
  });
  it('goes on after a red session, and stays red', async () => {
    const expected = mkdtempSync(join(tmpdir(), 'kermach-record-'));
    try {
      for (const s of ['settings', 'start']) writeFileSync(join(expected, `${s}.txt`), RECORD);
      const said: string[] = [];
      const start = async (name: string) => ({
        ...raw({ ...launch([openPath(name === 'settings' ? 'b' : 'a')]), diag: '' } as any),
        leftovers: [],
      });
      const o = { write: false, sessions: ['settings', 'start'], appRoot: 'x', out: '', expected };
      expect(await all(o, start, (s: string) => said.push(s))).toBe(false);
      expect(said.slice(-3)).toEqual(['settings: RED', 'start: green', 'RECORD: RED']);
    } finally {
      rmSync(expected, { recursive: true, force: true });
    }
  });
  it('writes after three runs that agree, tells what changed, and writes nothing otherwise', async () => {
    const same = [[openPath('a')], [openPath('a')], [openPath('a')]];
    const first = await command({ write: true, runs: same });
    expect([first.ok, first.asked.length, first.file]).toEqual([true, 3, RECORD]);
    const changed = await command({ write: true, record: format([lines(openPath('b'))]), runs: same });
    expect(changed.said).toEqual(expect.arrayContaining(['  - shell.openPath ["b"]', '  + shell.openPath ["a"]']));
    expect(changed.file).toBe(RECORD);
    const differ = await command({ write: true, runs: [[openPath('a')], [], [openPath('a')]] });
    expect([differ.ok, differ.file]).toEqual([false, '']);
    expect(differ.said[0]).toBe('settings, launch 0: in 2 of 3 runs: shell.openPath ["a"]');
    const failed = await command({ write: true, runs: [[openPath('a')], [{ k: 'error', message: 'x' }]] });
    expect([failed.ok, failed.asked.length, failed.file]).toEqual([false, 2, '']);
  });
  it('the tree of the sessions is named like the program, and a path of this machine is not written', async () => {
    const three = (x: string) => [[openPath(x)], [openPath(x)], [openPath(x)]];
    const own = await command({
      write: true,
      runs: three(fileURLToPath(new URL('../transcripts/record.cjs', import.meta.url))),
    });
    expect([own.ok, own.file]).toEqual([true, format([['shell.openPath ["<app>/test/transcripts/record.cjs"]']])]);
    const other = await command({ write: true, runs: three('Q:\\somewhere\\else.txt') });
    expect([other.ok, other.file]).toEqual([false, '']);
    expect(other.said).toContain('settings: RED, a path of this machine: not written');
  });
  it('refuses to write in CI before anything starts, and no workflow asks for it', () => {
    for (const env of [{ CI: '1' }, { GITHUB_ACTIONS: 'true' }]) {
      expect(() => options(['--write'], env)).toThrow('refused in CI');
      expect(options([], env).sessions).toEqual(SESSIONS);
    }
    expect(options(['--write'], {}).write).toBe(true);
    // A tree that is not there: without the refusal the command would stop at it, with other words.
    const r = spawnSync(process.execPath, [COMMAND, '--write', '--app-root', join(tmpdir(), 'kermach-no-tree')], {
      encoding: 'utf8',
      env: { ...process.env, CI: '1' },
    });
    expect([r.status, r.stdout.trim()]).toEqual([
      1,
      'RECORD: RED, --write is refused in CI: a person writes the record',
    ]);
    const dir = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
    const files = readdirSync(dir);
    expect(files).toContain('ci.yml');
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8');
      expect(/record\/run\.cjs|test:record/.test(text) && text.includes('--write'), f).toBe(false);
    }
  });
  it('an argument it does not know is refused', () => {
    for (const a of [['--writ'], ['--session', 'crooked-ipc'], ['--session', ','], ['--session'], ['--out', '--write']])
      expect(() => options(a, {}), a.join(' ')).toThrow();
  });
});
