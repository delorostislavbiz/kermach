// The leftover guard of CI (plan 03 §4): which processes it reports. The process lists are given by the test.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';

const { leftovers, newFolders } = createRequire(import.meta.url)('../../scripts/leftover-guard.cjs');

// docs/answers-03-r26.md §6: a run of the scenarios must not leave its folder in the temp dir.
describe('leftover-guard: the folders of the golden scenarios', () => {
  it('a folder that was there before the run is not reported, a new one is', () => {
    expect(newFolders(['kermach-golden-a', 'kermach-golden-b'], ['kermach-golden-a'])).toEqual(['kermach-golden-b']);
    expect(newFolders(['kermach-golden-a'], ['kermach-golden-a', 'kermach-golden-gone'])).toEqual([]);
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
  it('the guard itself and the shells that started it are not leftovers', () => {
    const now = [
      p(40, 1, 'pwsh.exe', 'pwsh -File D:\\a\\kermach\\step.ps1'),
      p(50, 40, 'node.exe', 'node D:\\a\\kermach\\scripts\\leftover-guard.cjs after f'),
      p(60, 1, 'node.exe', 'node D:\\a\\kermach\\test\\smoke\\run.cjs'),
    ];
    expect(leftovers(now, before, o).map((x: any) => x.pid)).toEqual([60]);
  });
});
