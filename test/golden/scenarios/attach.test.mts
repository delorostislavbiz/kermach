// Golden scenarios (plan 6.3): a window attaches to a terminal — snapshot, live output, detach, resize, update, read ansi.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import {
  connect,
  IMPL,
  readJson,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';

const require = createRequire(import.meta.url);
const { Terminal } = require('@xterm/headless');

const LINES = 4000;
/** What a window would show: the snapshot and the output after it, parsed by a terminal of the same size. */
const render = (cols: number, rows: number, chunks: string[]): Promise<string[]> =>
  new Promise((resolve) => {
    const t = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true });
    t.write(chunks.join(''), () => {
      const b = t.buffer.active;
      const out: string[] = [];
      for (let i = 0; i < b.length; i++) out.push(b.getLine(i)?.translateToString(true) ?? '');
      t.dispose();
      resolve(out);
    });
  });

describe(`attach, resize, update (${IMPL})`, { timeout: 90000 }, () => {
  let c: Client;
  let w: Client;
  let sid = '';
  const data: string[] = [];
  const updated: any[] = [];
  const info = async (): Promise<any> => (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);

  beforeAll(async () => {
    startDaemon();
    c = await connect();
    w = await connect();
    c.on('updated', (m: any) => updated.push(m));
    w.on('data', (m: any) => {
      if (m.sid === sid) data.push(m.data);
    });
    const made = await c.request('create', shellTab({ meta: { a: 1, b: 2 } }));
    sid = made.session.sid;
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    w.close();
    await teardown();
  });

  it('a client that is not attached gets no output', async () => {
    await c.request('write', { sid, data: 'echo before-attach\r' });
    expect(await waitFor(async () => /^before-attach$/m.test(await screen(c, sid)))).toBe(true);
    expect(data).toEqual([]);
    expect((await info()).attached).toBe(0);
  });

  it('attach in the middle of continuous output: the snapshot and the output after it have no gaps and no repeats', async () => {
    await c.request('write', { sid, data: `for /L %i in (1,1,${LINES}) do @echo line-%i-end\r` });
    expect(await waitFor(async () => /^line-\d{3}-end$/m.test(await screen(c, sid)), 20000, 20)).toBe(true);
    const at = await w.request('attach', { sid });
    expect(at).toMatchObject({ sid, cols: 100, rows: 30 });
    expect(typeof at.snapshot).toBe('string');
    // The attach really came in the middle: the snapshot has the start and does not have the end.
    expect(at.snapshot).toContain('before-attach');
    expect(at.snapshot).not.toContain(`line-${LINES}-end`);
    expect(await waitFor(() => data.join('').includes(`line-${LINES}-end`), 60000, 50)).toBe(true);
    await sleep(300);
    const nums = (await render(at.cols, at.rows, [at.snapshot, ...data]))
      .map((l) => /^line-(\d+)-end$/.exec(l)?.[1])
      .filter(Boolean)
      .map(Number);
    expect(nums.length).toBeGreaterThan(1000);
    expect(nums.at(-1)).toBe(LINES);
    const first = nums[0] ?? 0;
    expect(nums).toEqual(nums.map((_, i) => first + i));
    expect((await info()).attached).toBe(1);
  });

  it('detach stops the output for that client', async () => {
    await w.request('detach', { sid });
    expect((await info()).attached).toBe(0);
    const had = data.length;
    await c.request('write', { sid, data: 'echo after-detach\r' });
    expect(await waitFor(async () => /^after-detach$/m.test(await screen(c, sid)))).toBe(true);
    await sleep(200);
    expect(data.length).toBe(had);
  });

  it('a client that disconnects is no longer attached', async () => {
    const x = await connect();
    await x.request('attach', { sid });
    expect((await info()).attached).toBe(1);
    x.close();
    expect(await waitFor(async () => (await info()).attached === 0)).toBe(true);
  });

  it('attach with a size and resize change the size of the terminal, the program inside sees it', async () => {
    const at = await w.request('attach', { sid, cols: 93, rows: 27 });
    expect(at).toMatchObject({ cols: 93, rows: 27 });
    expect(await info()).toMatchObject({ cols: 93, rows: 27 });
    await c.request('resize', { sid, cols: 87.9, rows: 1 });
    // Floored, not less than 2.
    expect(await info()).toMatchObject({ cols: 87, rows: 2 });
    await c.request('resize', { sid, cols: 87, rows: 25 });
    await c.request('write', { sid, data: 'cls & mode con\r' });
    expect(await waitFor(async () => /:\s+87\s*$/m.test(await screen(c, sid)))).toBe(true);
    await w.request('detach', { sid });
  });

  it('update: fields change, meta merges by field, null removes a field, the title becomes manual, sessions.json follows', async () => {
    const r = await c.request('update', { sid, title: 'renamed', color: '#fff', meta: { a: null, c: 3 } });
    expect(r.session).toMatchObject({ title: 'renamed', color: '#fff', titleManual: true, meta: { b: 2, c: 3 } });
    expect(r.session.meta).not.toHaveProperty('a');
    expect(updated.at(-1)?.session).toMatchObject({ sid, title: 'renamed' });
    expect(
      await waitFor(
        () => readJson('sessions.json')?.sessions?.find((s: any) => s.sid === sid)?.title === 'renamed',
        5000,
      ),
    ).toBe(true);
  });

  it('update does not replace a conversation id while the kind of the tab is the same', async () => {
    const made = await c.request('create', shellTab({ meta: { kind: 'claude', claudeSessionId: 'first' } }));
    const r = await c.request('update', { sid: made.session.sid, meta: { claudeSessionId: 'second', x: 1 } });
    expect(r.session.meta).toMatchObject({ kind: 'claude', claudeSessionId: 'first', x: 1 });
    const r2 = await c.request('update', { sid: made.session.sid, meta: { kind: 'shell' } });
    expect(r2.session.meta).not.toHaveProperty('claudeSessionId');
    await c.request('kill', { sid: made.session.sid });
  });

  it('read with format "ansi" returns the screen with colors', async () => {
    await c.request('write', { sid, data: 'cls & prompt $E[31mREDMARK$E[0m$G\r' });
    expect(await waitFor(async () => /REDMARK>/.test(await screen(c, sid)))).toBe(true);
    const ansi = String((await c.request('read', { sid, format: 'ansi' })).text);
    expect(ansi).toContain('\x1b[31mREDMARK');
    expect(await screen(c, sid)).not.toContain('\x1b');
  });

  it('commands for a terminal that does not exist are refused', async () => {
    for (const cmd of ['attach', 'detach', 'resize', 'update', 'read']) {
      await expect(c.request(cmd, { sid: 'no-such-terminal' })).rejects.toThrow(/нет терминала/);
    }
  });
});
