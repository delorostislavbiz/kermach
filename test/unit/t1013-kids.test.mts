// The final sweep of the ported check t1013-race (issue #157): Windows keeps an orphan's parent number and reuses
// process numbers, so a process can name the daemon's pid as its parent and be older than the daemon. Such a process is
// not the daemon's child. Everything else still counts, so the check is not weaker. That a real child is found in a real
// run is the mode gate-planted of test/golden/ported/t1013-race/run.js.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

type Row = { pid: number; start: string; name: string; cmd: string };
const { splitKids } = createRequire(import.meta.url)('../golden/ported/t1013-race/kids.js') as {
  splitKids: (rows: Row[], daemonStart: string) => { kids: Row[]; older: Row[] };
};

const DAEMON = '2026-12-16T15:22:33.1234560+00:00';
const row = (pid: number, start: string): Row => ({ pid, start, name: 'x.exe', cmd: '' });
const pids = (rows: Row[]) => rows.map((r) => r.pid);

describe('t1013-race: the children of the daemon (#157)', () => {
  it('a process that started before the daemon is not counted, and is named apart', () => {
    const rows = [row(1, '2026-12-16T15:20:01.0000000+00:00'), row(2, '2026-12-16T15:22:33.0000000+00:00')];
    const r = splitKids(rows, DAEMON);
    expect(pids(r.kids)).toEqual([]);
    expect(pids(r.older)).toEqual([1, 2]);
  });

  it('a process that started with the daemon or after it is counted', () => {
    const r = splitKids([row(3, DAEMON), row(4, '2026-12-16T15:22:33.2000000+00:00')], DAEMON);
    expect(pids(r.kids)).toEqual([3, 4]);
    expect(r.older).toEqual([]);
  });

  it('the instants are compared, not the texts: another offset of the same clock', () => {
    const rows = [row(5, '2026-12-16T16:22:32.0000000+01:00'), row(6, '2026-12-16T14:22:34.0000000-01:00')];
    const r = splitKids(rows, DAEMON);
    expect(pids(r.kids)).toEqual([6]);
    expect(pids(r.older)).toEqual([5]);
  });

  it('a start that is not known counts: the process, or the daemon', () => {
    expect(pids(splitKids([row(7, '')], DAEMON).kids)).toEqual([7]);
    expect(pids(splitKids([row(8, '2020-01-01T00:00:00.0000000+00:00')], '').kids)).toEqual([8]);
  });
});
