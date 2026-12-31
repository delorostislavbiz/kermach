// Golden scenarios (plan 6.3): the Codex conversation id from the rollout journal when the SessionStart hook did not come
// (t777). The journals live in CODEX_HOME, here a temp folder: the real ~/.codex is neither read nor written.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, daemonLog, IMPL, shellTab, startDaemon, teardown, waitFor, type Client } from '../harness.ts';
import { removeFolder } from '../../remove-folder.ts';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-codex-'));
const DIR_A = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-cwd-a-'));
const DIR_B = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-cwd-b-'));
const DIR_C = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-cwd-c-'));
const ID_A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const ID_OTHER = 'cccccccc-3333-4333-8333-cccccccccccc';
const ID_B1 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbb1';
const ID_B2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbb2';
const ID_C = 'dddddddd-4444-4444-8444-ddddddddddd1';
const ID_C_OLD = 'dddddddd-4444-4444-8444-ddddddddddd2';
const ID_C_NOT = 'dddddddd-4444-4444-8444-ddddddddddd3';

/** A rollout journal of today, as Codex writes it: the first line is session_meta. */
function rollout(id: string, cwd: string, o: { type?: string; changedAgoMs?: number } = {}): void {
  const d = new Date();
  const day = path.join(
    HOME,
    'sessions',
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  );
  fs.mkdirSync(day, { recursive: true });
  const meta = { type: o.type ?? 'session_meta', payload: { id, timestamp: new Date().toISOString(), cwd } };
  const file = path.join(day, `rollout-${id}.jsonl`);
  fs.writeFileSync(file, JSON.stringify(meta) + '\n{"type":"other"}\n');
  if (o.changedAgoMs) {
    const at = new Date(Date.now() - o.changedAgoMs);
    fs.utimesSync(file, at, at);
  }
}

describe(`Codex conversation id from the rollout journal (${IMPL})`, { timeout: 60000 }, () => {
  let c: Client;
  const updated: any[] = [];

  const info = async (sid: string): Promise<any> =>
    (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);
  /** A Codex tab (a shell with the kind of one) in `cwd`. */
  const tab = async (cwd: string): Promise<string> =>
    (await c.request('create', shellTab({ cwd, meta: { kind: 'codex' } }))).session.sid;
  /** The end of a turn as Codex reports it without hooks: the OSC 9 notification with the text of the answer. */
  const endTurn = async (sid: string): Promise<void> => {
    const js = "process.stdout.write('\\x1b]9;answer\\x07')";
    await c.request('write', { sid, data: `"${process.execPath}" -e "${js}"\r` });
    expect(await waitFor(async () => (await info(sid)).state === 'done', 15000)).toBe(true);
  };

  beforeAll(async () => {
    startDaemon({ env: { CODEX_HOME: HOME } });
    c = await connect();
    c.on('updated', (m: any) => updated.push(m));
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
    for (const d of [HOME, DIR_A, DIR_B, DIR_C]) {
      try {
        removeFolder(d);
      } catch {
        // a folder in TEMP; the shell of a tab may hold it for a moment
      }
    }
  });

  it('one journal of this folder written since the tab started: the tab gets its id after the first turn', async () => {
    const sid = await tab(DIR_A);
    rollout(ID_A, DIR_A);
    rollout(ID_OTHER, os.homedir());
    await endTurn(sid);
    expect(await waitFor(async () => (await info(sid)).meta.codexSessionId === ID_A)).toBe(true);
    expect(updated.some((m) => m.session?.sid === sid && m.session.meta.codexSessionId === ID_A)).toBe(true);
    expect(daemonLog()).toContain(
      `вкладка ${sid}: разговор Codex нет → ${ID_A} (SessionStart не пришёл после первого ответа — номер из журнала разговора)`,
    );
  });

  it('two journals fit (two tabs in one folder): no id — a wrong one is worse than none', async () => {
    const sid = await tab(DIR_B);
    rollout(ID_B1, DIR_B);
    rollout(ID_B2, DIR_B);
    await endTurn(sid);
    expect(
      await waitFor(() =>
        new RegExp(`вкладка ${sid}: SessionStart от Codex не пришёл.*: 2 — номер не ставлю`).test(daemonLog()),
      ),
    ).toBe(true);
    expect((await info(sid)).meta.codexSessionId).toBeUndefined();
  });

  it('the only journal belongs to another live tab: no id', async () => {
    const sid = await tab(DIR_A);
    await endTurn(sid);
    expect(
      await waitFor(() =>
        new RegExp(`вкладка ${sid}: SessionStart от Codex не пришёл.*: 0 — номер не ставлю`).test(daemonLog()),
      ),
    ).toBe(true);
    expect((await info(sid)).meta.codexSessionId).toBeUndefined();
  });

  it('a journal that did not change during the turn, and a file whose first line is not session_meta, are not ours; the folder is compared as the system compares folders', async () => {
    const sid = await tab(DIR_C);
    // Windows does not tell the case of letters in a path: Codex may write the folder as the user typed it.
    rollout(ID_C, process.platform === 'win32' ? DIR_C.toUpperCase() : DIR_C);
    // A Codex of another program in the same folder that ended its turn long ago (t1057).
    rollout(ID_C_OLD, DIR_C, { changedAgoMs: 3600000 });
    rollout(ID_C_NOT, DIR_C, { type: 'turn_context' });
    await endTurn(sid);
    expect(await waitFor(async () => (await info(sid)).meta.codexSessionId === ID_C)).toBe(true);
  });
});
