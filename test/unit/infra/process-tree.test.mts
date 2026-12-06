// Unit tests of the ProcessTree adapter (plan 7.2) with fakes: the branches of the tree kill that no scenario reaches —
// a foreign number, a free number, PowerShell silent, the root gone during the check, taskkill failing, the group kill
// outside Windows.
import { describe, expect, it } from 'vite-plus/test';
import { makeProcessTree, type TreeTarget, type Verdict } from '../../../daemon/next/infra/ProcessTree.ts';

interface World {
  readonly calls: string[];
  readonly logs: string[];
  exited: boolean;
  /** Signals that still find the group; after that the group is gone. */
  groupAlive: number;
}
const world = (): World => ({ calls: [], logs: [], exited: false, groupAlive: 0 });

const tree = (
  w: World,
  o: {
    platform?: string;
    verdict?: Verdict;
    started?: number;
    checkFails?: boolean;
    exitDuringCheck?: boolean;
    taskkillCode?: number;
    groupKillMs?: number;
  } = {},
) =>
  makeProcessTree({
    log: (m) => w.logs.push(m),
    platform: o.platform ?? 'win32',
    check: async (pid, from, to) => {
      w.calls.push(`check ${pid} ${from} ${to}`);
      if (o.exitDuringCheck) w.exited = true;
      if (o.checkFails) throw new Error('check broke');
      return { verdict: o.verdict ?? 'own', started: o.started };
    },
    taskkill: (pid, done) => {
      w.calls.push(`taskkill ${pid}`);
      done(o.taskkillCode ? { code: o.taskkillCode } : null);
    },
    signalGroup: (pid, sig) => {
      w.calls.push(`signal ${pid} ${sig}`);
      if (sig !== 0) return true;
      return w.groupAlive-- > 0;
    },
    groupKillMs: o.groupKillMs,
  });
const target = (w: World, pid = 4242, close?: () => void): TreeTarget => ({
  sid: 'sid-1',
  pid,
  from: 100,
  to: 200,
  exited: () => w.exited,
  close: close ?? (() => w.calls.push('close')),
});

describe('ProcessTree on Windows', () => {
  it('own number: the check with the spawn window, taskkill of the tree, then the console', async () => {
    const w = world();
    await tree(w).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'taskkill 4242', 'close']);
    expect(w.logs).toEqual([]);
  });

  it('no number yet: only the console, no check and no taskkill', async () => {
    const w = world();
    await tree(w).kill(target(w, 0));
    expect(w.calls).toEqual(['close']);
  });

  it('the root has already exited: only the console', async () => {
    const w = world();
    w.exited = true;
    await tree(w).kill(target(w));
    expect(w.calls).toEqual(['close']);
  });

  it('the number belongs to a foreign process: the tree is not killed, the log names when that process started', async () => {
    const w = world();
    await tree(w, { verdict: 'foreign', started: Date.UTC(2026, 11, 2, 10, 0, 0) }).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'close']);
    expect(w.logs).toEqual([
      'терминал sid-1: номер 4242 занят чужим процессом (запущен 2026-12-02T10:00:00.000Z) — дерево не гашу',
    ]);
  });

  it('a foreign process whose start time cannot be read', async () => {
    const w = world();
    await tree(w, { verdict: 'foreign' }).kill(target(w));
    expect(w.logs).toEqual([
      'терминал sid-1: номер 4242 занят чужим процессом (запущен время не читается) — дерево не гашу',
    ]);
  });

  it('the number is free: the tree is not killed', async () => {
    const w = world();
    await tree(w, { verdict: 'absent' }).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'close']);
    expect(w.logs).toEqual(['терминал sid-1: номер 4242 уже свободен — дерево не гашу']);
  });

  it('PowerShell did not answer: the tree is killed as before, with a log line', async () => {
    const w = world();
    await tree(w, { verdict: 'unknown' }).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'taskkill 4242', 'close']);
    expect(w.logs).toEqual([
      'терминал sid-1: не узнал, свой ли номер 4242 (PowerShell не ответил), гашу дерево как раньше',
    ]);
  });

  it('the root exits while the check runs: no taskkill by a number that may be reused', async () => {
    const w = world();
    await tree(w, { exitDuringCheck: true }).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'close']);
  });

  it('taskkill ends with a code: a log line, the console is still closed', async () => {
    const w = world();
    await tree(w, { taskkillCode: 128 }).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'taskkill 4242', 'close']);
    expect(w.logs).toEqual(['терминал sid-1: taskkill дерева 4242 — код 128']);
  });

  it('the check itself fails: the console is closed, the failure is in the log, kill does not reject', async () => {
    const w = world();
    await tree(w, { checkFails: true }).kill(target(w));
    expect(w.calls).toEqual(['check 4242 100 200', 'close']);
    expect(w.logs.length).toBe(1);
    expect(w.logs[0]).toMatch(/^терминал sid-1: остановка дерева упала — Error: check broke/);
  });

  it('the console refuses to close: a log line, kill does not reject', async () => {
    const w = world();
    await tree(w).kill(
      target(w, 4242, () => {
        throw new Error('already closed');
      }),
    );
    expect(w.calls).toEqual(['check 4242 100 200', 'taskkill 4242']);
    expect(w.logs).toEqual(['терминал sid-1: консоль не закрылась (already closed)']);
  });
});

describe('ProcessTree outside Windows', () => {
  it('SIGHUP to the group, the console, and the group is gone: no SIGKILL', async () => {
    const w = world();
    await tree(w, { platform: 'linux' }).kill(target(w));
    expect(w.calls).toEqual(['signal 4242 SIGHUP', 'close', 'signal 4242 0']);
    expect(w.logs).toEqual([]);
  });

  it('the group does not leave in time: SIGKILL and a log line', async () => {
    const w = world();
    w.groupAlive = 1000;
    await tree(w, { platform: 'linux', groupKillMs: 250 }).kill(target(w));
    expect(w.calls.slice(0, 2)).toEqual(['signal 4242 SIGHUP', 'close']);
    expect(w.calls.at(-1)).toBe('signal 4242 SIGKILL');
    expect(w.logs).toEqual(['терминал sid-1: группа 4242 не вышла по SIGHUP за 250 мс — SIGKILL']);
  });

  it('the console is closed already (close throws): no log line, as in legacy; the group is still watched', async () => {
    const w = world();
    await tree(w, { platform: 'linux' }).kill(
      target(w, 4242, () => {
        w.calls.push('close');
        throw new Error('already closed');
      }),
    );
    expect(w.calls).toEqual(['signal 4242 SIGHUP', 'close', 'signal 4242 0']);
    expect(w.logs).toEqual([]);
  });

  it('no number: only the console; a root that has exited gets no SIGHUP', async () => {
    const w = world();
    await tree(w, { platform: 'linux' }).kill(target(w, 0));
    expect(w.calls).toEqual(['close']);
    const w2 = world();
    w2.exited = true;
    await tree(w2, { platform: 'linux' }).kill(target(w2));
    expect(w2.calls).toEqual(['close', 'signal 4242 0']);
  });
});
