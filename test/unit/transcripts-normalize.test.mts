// The normalization of the transcripts (docs/main-design.md §7.5): a pid of the run becomes <pid>, but a number in the
// words of the dictionary is not a pid, even when a process of the run has the same number (main's run 49980771239).
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { normalize } = req('../transcripts/normalize.cjs');

const PID = 4000;
const WORDS = { 'auto.compose.long': 'Слишком длинно: до 4000 знаков.' };
const ipc = (n: number, ch: string, answer: unknown) => ({
  n,
  k: 'ipc',
  win: 'projects',
  ch,
  kind: 'sync',
  args: [],
  answer,
});
const normalized = (records: unknown[], pid = PID) => {
  const run = {
    name: 'no-such-session',
    dirs: { data: 'C:/r/data', tmp: 'C:/r/tmp', home: 'C:/r/home' },
    projects: [],
    appRoot: 'C:/r/app',
    daemonFile: 'C:/r/app/dist/daemon.cjs',
    exe: 'C:/r/electron.exe',
    pids: [pid],
    launches: [{ pid: 1234, code: 0, records }],
    versions: [],
  };
  return normalize(run).filter((r: { k: string }) => r.k === 'ipc');
};
const answers = (records: unknown[], pid = PID) => normalized(records, pid).map((r: { answer: unknown }) => r.answer);
const argsOf = (records: unknown[], pid: number) => normalized(records, pid).map((r: { args: unknown }) => r.args);

describe("normalize: a pid under 100 (main's run 49986779543: the daemon was process 8)", () => {
  const one = (text: string) => answers([ipc(1, 'term:text', text)], 8)[0];
  it('becomes <pid> where the text names a process', () => {
    expect(one('[8] подключился к демону, pid 8; хуки Claude')).toBe(
      '[<pid>] подключился к демону, pid <pid>; хуки Claude',
    );
    expect(one('старый демон 8 вышел')).toBe('старый демон <pid> вышел');
    expect(one('main 8')).toBe('main <pid>');
    expect(one('window:main 8')).toBe('window:main <pid>');
  });
  it('any other small number stays: it is a count far more often than a process', () => {
    for (const s of ['проектов 8', 'a [8] b', 'pid 80', 'pid 8.5', 'the main 8 of them', '8']) expect(one(s)).toBe(s);
  });
});

describe('normalize: a percentage is never a pid (the run 53179881662: a process 100)', () => {
  const one = (text: string) => answers([ipc(1, 'term:text', text)], 100)[0];
  it('stays, with a space before the sign and without it', () => {
    for (const s of ['шрифт окон 100 %, шрифт терминала 17', 'width: 100%']) expect(one(s)).toBe(s);
  });
  it('the same number as a process is still a pid', () => {
    expect(one('[100] масштаб 100 %, pid 100')).toBe('[<pid>] масштаб 100 %, pid <pid>');
  });
});

describe('normalize: a pid and the words of the dictionary', () => {
  it('a number in the dictionary stays, whichever channel brings it', () => {
    const dict = { lang: 'ru', dict: WORDS };
    const first = { look: null, dict };
    expect(
      answers([ipc(1, 'settings:dict', dict), ipc(2, 'pluginWin:dict', dict), ipc(3, 'settings:first', first)]),
    ).toEqual([dict, dict, first]);
  });
  it("a plugin's own dictionary keeps its numbers too: the run 52463515616 had a process 4000 (credits.pkMax)", () => {
    const call = (n: number, args: unknown[], answer: unknown) => ({ ...ipc(n, 'plugin:call', answer), args });
    const own = { dict: { 'credits.pkMax': 'Длина ответа, токенов (4000)' } };
    const other = { dict: { a: 'pid 4000' } };
    expect(answers([call(1, ['credits', 'i18n', ['ru']], own), call(2, ['credits', 'list', []], other)])).toEqual([
      own,
      { dict: { a: 'pid <pid>' } },
    ]);
  });
  it('a pid elsewhere is still <pid>: a text, another field of the answer, a `dict` of another channel', () => {
    const empty = { lang: 'ru', dict: {} };
    expect(answers([ipc(1, 'term:text', 'process 4000 ended')])).toEqual(['process <pid> ended']);
    expect(answers([ipc(1, 'settings:first', { note: 'pid 4000', dict: empty })])).toEqual([
      { note: 'pid <pid>', dict: empty },
    ]);
    expect(answers([ipc(1, 'term:text', { dict: { a: 'pid 4000' } })])).toEqual([{ dict: { a: 'pid <pid>' } }]);
  });
});

describe('normalize: a path and a duration in a journal line (the run 50144899384: a temporary folder with `<digit>ms` at its end)', () => {
  /** The line as main.log has it, and as a page sends it (`term:log`). */
  const both = (line: string) => {
    const base = 'C:/r/kermach-transcript-aBcd7ms';
    const out = normalize({
      name: 'no-such-session',
      dirs: { data: `${base}/data`, tmp: `${base}/tmp`, home: `${base}/home` },
      projects: [`${base}/project`],
      appRoot: 'C:/r/app',
      daemonFile: 'C:/r/app/dist/daemon.cjs',
      exe: 'C:/r/electron.exe',
      pids: [PID],
      launches: [
        {
          pid: 1234,
          code: 0,
          records: [
            { n: 1, k: 'log', file: 'main.log', lines: [`2026-12-17T10:00:00.000Z ${line}`] },
            { ...ipc(2, 'term:log', null), args: [line] },
          ],
        },
      ],
      versions: [],
    });
    return [
      out.find((r: { k: string }) => r.k === 'log').lines[0],
      out.find((r: { k: string }) => r.k === 'ipc').args[0],
    ];
  };
  const twice = (line: string) => [line, line];

  it('a folder of the run is named whole, also when its name ends like a duration', () => {
    expect(both('[4000] Claude C:/r/kermach-transcript-aBcd7ms/home/.claude, за 35 мс')).toEqual(
      twice('[<pid>] Claude <home>/.claude, за <ms>'),
    );
    expect(both('проект C:/r/kermach-transcript-aBcd7ms/project: 7 ms')).toEqual(twice('проект <project1>: <ms>'));
  });
  // It guards the order: with the pids before the durations this one would be «за <pid> мс».
  it('a duration equal to a pid of the run is a duration', () => {
    expect(both('[4000] готово за 4000 мс')).toEqual(twice('[<pid>] готово за <ms>'));
  });
});

describe("normalize: a number the normalization writes itself is not a pid (main's run 51191255165: a process 2000)", () => {
  it('the length of a folded string stays when a process has that number', () => {
    const said = (n: number) => answers([ipc(1, 'term:text', `[${n}] ${'x'.repeat(2000)} end`)], n)[0];
    expect(said(2000)).toBe('[<pid>] <x × 2000> end');
  });
  it('the size of a folded picture stays when a process has that number', () => {
    const png = Buffer.alloc(24);
    png.write('IHDR', 12, 'latin1');
    png.writeUInt32BE(256, 16);
    png.writeUInt32BE(256, 20);
    const icon = {
      n: 1,
      k: 'ipc',
      win: 'projects',
      ch: 'win:icon',
      kind: 'send',
      args: [`data:image/png;base64,${png.toString('base64')}`],
    };
    expect(answers([ipc(2, 'term:text', 'pid 256')], 256)).toEqual(['pid <pid>']);
    expect(argsOf([icon], 256)).toEqual([['<png 256×256>']]);
  });
});

describe('normalize: a folded string after a path', () => {
  it('a path of no known folder ends before the folded string', () => {
    expect(answers([ipc(1, 'term:text', `C:\\nowhere\\${'x'.repeat(2000)}`)])).toEqual(['<path><x × 2000>']);
  });
});
