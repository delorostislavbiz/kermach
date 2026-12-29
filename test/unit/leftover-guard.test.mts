// The leftover guard of CI (plan 03 §4): which processes it reports. The process lists are given by the test.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const { leftovers, goldenFolders, newFolders } = createRequire(import.meta.url)('../../scripts/leftover-guard.cjs');

// docs/answers-03-r26.md §6: a run of the scenarios must not leave its folder in the temp dir.
describe('leftover-guard: the folders of the golden scenarios', () => {
  it('a folder that was there before the run is not reported, a new one is', () => {
    expect(newFolders(['kermach-golden-a', 'kermach-golden-b'], ['kermach-golden-a'])).toEqual(['kermach-golden-b']);
    expect(newFolders(['kermach-golden-a'], ['kermach-golden-a', 'kermach-golden-gone'])).toEqual([]);
  });
  it('one in the folder of a run (test/own-temp.cjs) is seen too', () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-guard-test-'));
    for (const d of ['kermach-golden-a', 'kermach-t12/kermach-golden-b', 'kermach-t12/other', 'else/kermach-golden-c'])
      fs.mkdirSync(path.join(temp, d), { recursive: true });
    expect(goldenFolders(temp)).toEqual(['kermach-golden-a', 'kermach-t12/kermach-golden-b']);
  });
});
const o = { root: 'D:\\a\\kermach', temp: 'C:\\Users\\runner\\AppData\\Local\\Temp', self: 50 };
const p = (pid: number, ppid: number, name: string, cmd: string, exe = '') => ({ pid, ppid, name, exe, cmd });

describe('leftover-guard', () => {
  const before = [1, 2, 3];
  it('a new daemon started from the repository is a leftover', () => {
    const now = [p(1, 0, 'System', ''), p(70, 1, 'node.exe', 'node D:\\a\\kermach\\dist\\daemon-next.cjs')];
    expect(leftovers(now, before, o).map((x: any) => x.pid)).toEqual([70]);
  });
  it('found by the program file too: a child of Electron has no path on its command line', () => {
    const now = [
      p(71, 1, 'electron.exe', '--type=gpu-process', 'D:/a/kermach/node_modules/electron/dist/electron.exe'),
    ];
    expect(leftovers(now, before, o).map((x: any) => x.pid)).toEqual([71]);
  });
  it('found by a test folder in the temp dir (a shell of a tab, a fake agent)', () => {
    const now = [p(72, 1, 'cmd.exe', 'cmd /c C:\\Users\\runner\\AppData\\Local\\Temp\\kermach-golden-Ab12\\fake.cmd')];
    expect(leftovers(now, before, o).map((x: any) => x.pid)).toEqual([72]);
  });
  it('found by a test folder in the folder of a run (test/own-temp.cjs)', () => {
    const T = 'C:\\Users\\runner\\AppData\\Local\\Temp';
    const now = [
      p(73, 1, 'cmd.exe', `cmd /c ${T}\\kermach-t4242\\kermach-golden-Ab12\\fake.cmd`),
      p(74, 1, 'electron.exe', `electron.exe --user-data-dir="${T}\\kermach-t4242-1\\kermach-transcript-Ab\\data"`),
      p(75, 1, 'cmd.exe', `cmd /c ${T}\\someone\\kermach-golden-Ab12\\fake.cmd`),
    ];
    expect(leftovers(now, before, o).map((x: any) => x.pid)).toEqual([73, 74]);
    // A transcripts run does not count the transcripts of a neighbour there either.
    expect(leftovers(now, before, { ...o, own: [`${T}\\mine`] }).map((x: any) => x.pid)).toEqual([73]);
  });
  it('a process that existed before the tests is never reported, whatever its name', () => {
    const now = [p(2, 1, 'node.exe', 'node D:\\a\\kermach\\daemon\\daemon.js')];
    expect(leftovers(now, before, o)).toEqual([]);
  });
  it('a process with the same name from another place is not reported: no picking by name', () => {
    const now = [
      p(80, 1, 'Kermach.exe', '"C:\\Program Files\\Kermach\\Kermach.exe"'),
      p(81, 80, 'Kermach.exe', 'C:\\Program Files\\Kermach\\resources\\app\\daemon\\daemon.js'),
      p(82, 1, 'node.exe', 'node C:\\other\\kermach-golden-x\\daemon.js'),
    ];
    expect(leftovers(now, before, o)).toEqual([]);
  });
  describe('a transcripts run that names its own folders (o.own, KERMACH_LEFTOVER_OWN)', () => {
    const T = 'C:\\Users\\runner\\AppData\\Local\\Temp';
    const own = { ...o, own: [`${T}\\kermach-transcript-Mine01`] };
    // A neighbour's live run from another worktree: its record.cjs names its own tree, its Electron children name
    // only their kermach-transcript- folder.
    const neighbour = [
      p(90, 1, 'electron.exe', 'electron.exe D:\\b\\other-tree\\test\\transcripts\\record.cjs'),
      p(
        91,
        90,
        'electron.exe',
        `electron.exe --type=renderer --user-data-dir="${T}\\kermach-transcript-Theirs\\data\\chromium"`,
      ),
      p(
        92,
        90,
        'electron.exe',
        `electron.exe --type=gpu-process --user-data-dir="${T}\\kermach-transcript-Theirs\\data\\chromium"`,
      ),
    ];
    it("a neighbour's live run is not counted", () => {
      expect(leftovers(neighbour, before, own)).toEqual([]);
    });
    it('a leftover of its own run is still caught: by its folder, and as a child of its own tree', () => {
      const now = [
        ...neighbour,
        p(
          93,
          1,
          'electron.exe',
          `electron.exe --type=gpu-process --user-data-dir="${T}\\kermach-transcript-Mine01\\data\\chromium"`,
        ),
        p(94, 1, 'electron.exe', 'electron.exe D:\\a\\kermach\\test\\transcripts\\record.cjs'),
        p(95, 94, 'powershell.exe', 'powershell -NoLogo'),
      ];
      expect(leftovers(now, before, own).map((x: any) => x.pid)).toEqual([93, 94, 95]);
    });
    it('the other test folders keep the rule of the whole machine', () => {
      const now = [p(96, 1, 'cmd.exe', `cmd /c ${T}\\kermach-golden-Ab12\\fake.cmd`)];
      expect(leftovers(now, before, own).map((x: any) => x.pid)).toEqual([96]);
    });
    it('without own folders (the CI steps) every kermach-transcript- process counts, as before', () => {
      expect(leftovers(neighbour, before, o).map((x: any) => x.pid)).toEqual([91, 92]);
    });
  });
  it('the guard itself and the shells that started it are not leftovers', () => {
    const now = [
      p(40, 1, 'pwsh.exe', 'pwsh -File D:\\a\\kermach\\step.ps1'),
      p(50, 40, 'node.exe', 'node D:\\a\\kermach\\scripts\\leftover-guard.cjs after f'),
      p(60, 1, 'node.exe', 'node D:\\a\\kermach\\test\\smoke\\run.cjs'),
    ];
    expect(leftovers(now, before, o).map((x: any) => x.pid)).toEqual([60]);
  });
});
