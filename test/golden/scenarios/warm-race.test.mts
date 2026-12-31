// A diagnosis, not a check (docs/answers-03-r28.md §4, report §29.3; run by scripts/warm-race.cjs, skipped without
// WARM_RACE_OUT): the first case of warm-hand.test.mts with its old timing. In place of the last assertion it writes
// down when every warm was decided (the journal line) against when the daemon answered `runs ''`.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  connect,
  daemonLog,
  IMPL,
  ROOT,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';
import { removeFolder } from '../../remove-folder.ts';

const ID_HAND = '44444444-5555-4666-8777-888888888888';
const FAKE = path.join(ROOT, 'test', 'golden', 'ported', 't-warm-tab', 'fake-claude.js');
// Made when the case runs: a skipped case must leave no folder behind (the leftover guard of CI counts them).
let LOGS = '';
const OUT = process.env.WARM_RACE_OUT || '';

describe.skipIf(!OUT)(`warm-hand race (${IMPL})`, { timeout: 180000 }, () => {
  let c: Client;
  const info = async (sid: string): Promise<any> =>
    (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);
  const read = (): string => {
    try {
      return fs.readFileSync(path.join(LOGS, 'claude.txt'), 'utf8');
    } catch {
      return '';
    }
  };
  const warmed = (): number => (read().match(/^LINE \S+ \[Kermach/gm) || []).length;
  const decided = (): string[] =>
    daemonLog()
      .split('\n')
      .filter((l) => l.includes('прогрев кеша, claude запущен руками'))
      .map((l) => l.slice(0, 24));

  beforeAll(async () => {
    LOGS = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-warmrace-'));
    startDaemon({ env: { KERMACH_WARM_MIN: '0.05', KERMACH_SLEEP_MIN: '0' } });
    c = await connect();
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
    try {
      removeFolder(LOGS);
    } catch {
      // a folder in TEMP
    }
  });

  it('writes down the times', async () => {
    const row: Record<string, unknown> = { impl: IMPL, file: process.env.GOLDEN_DAEMON_FILE || '', stage: 'start' };
    try {
      const made = await c.request(
        'create',
        shellTab({
          file: process.execPath,
          args: [FAKE, '--session-id', ID_HAND],
          env: { T_WARM_TAB_LOGS: LOGS },
          meta: { kind: 'shell', warm: '1' },
        }),
      );
      const sid = made.session.sid;
      expect(await waitFor(async () => /fake claude/.test(await screen(c, sid)), 60000)).toBe(true);
      await c.request('runs', { sid, runs: 'claude' });
      await c.request('write', { sid, data: 'hello\r' });
      expect(await waitFor(async () => (await info(sid)).state === 'done', 60000)).toBe(true);
      row.stage = 'done';
      expect(await waitFor(() => warmed() >= 1, 60000, 200)).toBe(true);
      expect(await waitFor(() => daemonLog().includes('прогрев кеша — ход закончен'), 60000, 200)).toBe(true);
      await sleep(500);
      await info(sid);
      row.stage = 'runs';
      // 'race': the mark is cleared right after the daemon has decided the second warm (its text is typed, its Enter
      // is 300 ms away). A number: that many ms more before the mark is cleared, as a starved machine would give.
      const mode = process.env.WARM_RACE_DELAY || '';
      row.mode = mode;
      if (mode === 'race') expect(await waitFor(() => decided().length >= 2, 30000, 10)).toBe(true);
      else if (mode) await sleep(Number(mode));
      const sent = new Date().toISOString();
      await c.request('runs', { sid, runs: '' });
      const replied = new Date().toISOString();
      const n = warmed();
      const decidedAtRead = decided();
      await sleep(6000);
      const after = warmed();
      const all = decided();
      Object.assign(row, {
        stage: 'end',
        sent,
        replied,
        n,
        after,
        decidedAtRead: decidedAtRead.length,
        decided: all,
        // A warm decided after the daemon answered `runs ''` is reading (b); an extra line whose decision is older
        // than the answer is reading (a).
        late: all.filter((t) => t > replied).length,
        extra: after - n,
      });
      await c.request('kill', { sid });
    } finally {
      if (OUT) fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
    }
  });
});
