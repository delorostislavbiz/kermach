// The check «the programs of the tabs have ended» of the live browser phases, asked of real processes. Windows gives the
// number of an ended program to a new one of anybody, so a number that is taken is not yet a tab that lives.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vite-plus/test';

type Tab = { sid: string; pid: number; from: number; to: number };
type Starts = (pids: number[]) => Promise<Map<number, number> | null>;
const { stillRunning } = createRequire(import.meta.url)('../smoke/tab-ends.cjs') as {
  stillRunning: (tabs: Tab[], starts?: Starts) => Promise<{ alive: Tab[]; others: Tab[] }>;
};

const HOUR = 3_600_000;
const children: ChildProcess[] = [];
/** A real program and the time in which it was started. */
const program = async (): Promise<Tab> => {
  const from = Date.now();
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  children.push(child);
  await once(child, 'spawn');
  return { sid: 'a', pid: Number(child.pid), from, to: Date.now() };
};
const end = async (child: ChildProcess) => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = once(child, 'exit');
  child.kill();
  await gone;
};
afterEach(async () => {
  for (const c of children.splice(0)) await end(c);
});

describe('live checks: the programs of the tabs have ended', () => {
  it('finds the program of a tab that still runs', async () => {
    const tab = await program();
    expect(await stillRunning([tab])).toEqual({ alive: [tab], others: [] });
  });

  it('finds nothing when the program has ended', async () => {
    const tab = await program();
    await end(children[0]);
    expect(await stillRunning([tab])).toEqual({ alive: [], others: [] });
  });

  it.runIf(process.platform === 'win32')(
    'does not take a program that got the number later for the program of the tab',
    async () => {
      const now = await program();
      const tab = { ...now, from: now.from - HOUR, to: now.to - HOUR };
      expect(await stillRunning([tab])).toEqual({ alive: [], others: [tab] });
    },
  );

  it.runIf(process.platform === 'win32')(
    'counts a tab as running when the start of its number is not known',
    async () => {
      const tab = await program();
      expect(await stillRunning([tab], async () => null)).toEqual({ alive: [tab], others: [] });
      expect(await stillRunning([tab], async () => new Map([[tab.pid, Number.NaN]]))).toEqual({
        alive: [tab],
        others: [],
      });
    },
  );
});
