// The kill of the «Проверить» button of the credits tab (main/api-key.ts, item 21 of Migration 04, D-031): the tree of
// claude is ended through Processes.killTree, which takes the child itself and kills only while Node holds it and it has
// not exited (the rule of D-023); legacy ran taskkill /T /F on the bare pid, also after the child had exited, when
// Windows may already have given the pid to another process. The built module (dist/main) is run with a fake host that
// wraps the live Processes and records each kill; claude is a node script of the test. Run `vp pack` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const dist = (m: string) => req(`../../dist/main/${m}`);
type Shapes = typeof import('../../main/processes.ts');

interface Kill {
  readonly pid: number | undefined;
  readonly exited: boolean;
  result: Awaited<ReturnType<Shapes['processesLive']['killTree']>> | 'pending';
}

/** A host whose Processes is the live one, and records every killTree: the child's state at the call and the answer. */
const recordingHost = (): Kill[] => {
  const live = (dist('processes.js') as Shapes).processesLive;
  const kills: Kill[] = [];
  dist('main-clock.js').useHost({
    service: (tag: { key: string }) =>
      tag.key === 'kermach/main/Processes'
        ? {
            ...live,
            killTree: (c: import('node:child_process').ChildProcess) => {
              // Recorded at the call (the answer of a taskkill comes after the check has already answered).
              const k: Kill = { pid: c.pid, exited: c.exitCode !== null || c.signalCode !== null, result: 'pending' };
              kills.push(k);
              return live.killTree(c).then((r) => {
                k.result = r;
                return r;
              });
            },
          }
        : null,
    readyService: () => null,
  });
  return kills;
};
afterEach(() => dist('main-clock.js').useHost(null));

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The temp folder may still be the working folder of a child that is just gone: a refusal is not the test's failure. */
const cleanup = (dir: string): void => {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // the system temp folder cleans itself
  }
};

/** A data folder with the helper command set, and a fake claude: the script's text, run by node. */
const setup = (script: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-apikey-'));
  fs.writeFileSync(path.join(dir, 'api-key.json'), JSON.stringify({ v: 1, mode: 'cmd', cmd: 'echo test' }));
  const js = path.join(dir, 'claude.js');
  fs.writeFileSync(js, script);
  const apiKey = dist('api-key.js');
  apiKey.init(dir, () => {});
  return { dir, apiKey, claude: [process.execPath, [js]] as [string, string[]] };
};

describe.skipIf(process.platform !== 'win32')(
  'the check of the credits tab ends claude through Processes.killTree (D-031)',
  () => {
    it('divergence: D-031 — a child that exited by itself is not killed by its bare pid', async () => {
      const kills = recordingHost();
      const { dir, apiKey, claude } = setup('process.exit(0);');
      try {
        const r = await apiKey.check({ claude, cwd: dir });
        expect(r.ok).toBe(false);
        expect(kills).toHaveLength(1);
        // Processes.killTree saw an exited child and ran no taskkill: null is «not started».
        expect(kills[0]).toMatchObject({ exited: true, result: null });
      } finally {
        cleanup(dir);
      }
    });

    it('a child that answered and is still alive: its tree is killed through Processes, and it ends', async () => {
      const kills = recordingHost();
      const answer = JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0.001, session_id: 's1' });
      const { dir, apiKey, claude } = setup(`console.log(${JSON.stringify(answer)}); setInterval(() => {}, 1000);`);
      try {
        const r = await apiKey.check({ claude, cwd: dir });
        expect(r).toEqual({ ok: true, cost: 0.001, session: 's1' });
        expect(kills).toHaveLength(1);
        const k = kills[0] as Kill;
        expect(k.exited).toBe(false);
        expect(typeof k.pid).toBe('number');
        const pid = k.pid as number;
        for (let i = 0; i < 60 && (isAlive(pid) || k.result === 'pending'); i++)
          await new Promise((res) => setTimeout(res, 100));
        expect(isAlive(pid)).toBe(false);
        // taskkill started (not null) and answered without an error.
        expect(k.result).toMatchObject({ err: null });
      } finally {
        cleanup(dir);
      }
    });
  },
);
