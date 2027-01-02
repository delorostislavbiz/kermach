// Is the process under this number still the one we started (daemon/src/own-root.ts)? Windows gives the number of a process
// that has ended to another one, and a closed tab must not take a program of the person with it. Real processes, and the
// system is really asked. A number that changed hands cannot be made on purpose: the same process with another start time
// stands in for it.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { check } from '../../daemon/src/own-root.ts';

/** Long enough for a busy machine: PowerShell is started for each question. */
const PATIENT = { timeoutMs: 30_000 };
const of = async (pid: number, from: number, to: number, o = PATIENT) => (await check(pid, from, to, o)).verdict;

describe.runIf(process.platform === 'win32')('the process under a number', { timeout: 60_000 }, () => {
  let ours: ChildProcess;
  let from = 0;
  let to = 0;
  beforeAll(async () => {
    from = Date.now();
    ours = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: 'pipe', windowsHide: true });
    await once(ours, 'spawn');
    to = Date.now();
  });
  afterAll(async () => {
    const gone = once(ours, 'exit');
    ours.stdin!.end();
    await gone;
  });

  it('is ours when it started while we were starting it', async () => {
    expect(await of(ours.pid!, from, to)).toBe('own');
  });

  it.each([
    ['later than', -60_000],
    ['before', 60_000],
  ])('is a foreign one when it started %s ours', async (_when, shift) => {
    expect(await of(ours.pid!, from + shift, to + shift)).toBe('foreign');
  });

  it('is never ours when it belongs to the system', async () => {
    expect(['foreign', 'absent']).toContain(await of(4, from, to));
  });

  it('is absent when ours has ended', async () => {
    const start = Date.now();
    const short = spawn(process.execPath, ['-e', '0'], { stdio: 'ignore', windowsHide: true });
    await once(short, 'exit');
    expect(await of(short.pid!, start, Date.now())).toBe('absent');
  });

  it('is unknown when the system does not answer in time', async () => {
    expect(await of(ours.pid!, from, to, { timeoutMs: 1 })).toBe('unknown');
  });
});
