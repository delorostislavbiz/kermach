// Golden scenario: an agent draws on the whole screen of a real terminal, and another program prints into the same
// console. The screen is moved by it, and the agent does not know. The daemon makes the agent draw again: the foreign text is
// gone and the input line is at the bottom. The rules, with stand-in terminals: test/unit/core/redraw.test.mts.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import { connect, DATA, IMPL, ROOT, startDaemon, teardown, waitFor } from '../harness.ts';

const require = createRequire(import.meta.url);
const { Terminal } = require('@xterm/headless');

const COLS = 80;
const ROWS = 14;
/** What a window of the same size shows after this output. */
const shown = (output: string): Promise<string[]> =>
  new Promise((done) => {
    const t = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
    t.write(output, () => {
      const b = t.buffer.active;
      done(
        Array.from({ length: ROWS }, (_, y) =>
          b
            .getLine(b.baseY + y)
            .translateToString(true)
            .trimEnd(),
        ),
      );
      t.dispose();
    });
  });
/** The frame of the agent with this text in the input line, and nothing else on the screen. */
const frame = (typed: string): string[] => [
  ...Array.from({ length: ROWS - 4 }, (_, i) => `history ${i}`),
  '─'.repeat(COLS),
  `> ${typed}`.trimEnd(),
  '─'.repeat(COLS),
  '  ready',
];

describe(`foreign text on the screen of an agent (${IMPL})`, { timeout: 60000 }, () => {
  afterAll(async () => {
    await teardown();
  });

  it('it is wiped, and the input line stays at the bottom', async () => {
    startDaemon();
    const c = await connect();
    const program = path.join(ROOT, 'test', 'golden', 'full-screen-agent.cjs');
    const tab = { file: process.execPath, args: [program], cwd: DATA, cols: COLS, rows: ROWS, title: 'golden' };
    const { sid } = (await c.request('create', { ...tab, meta: { kind: 'claude' } })).session;
    let live = '';
    c.on('data', (m: any) => {
      if (m.sid === sid) live += m.data;
    });
    const { snapshot } = await c.request('attach', { sid });
    const shows = async (typed: string): Promise<void> => {
      let rows: string[] = [];
      await waitFor(async () => (rows = await shown(snapshot + live)).join('\n') === frame(typed).join('\n'));
      expect(rows).toEqual(frame(typed));
    };

    await shows('');
    await c.request('write', { sid, data: 'abc' });
    await shows('abc');
    await c.request('write', { sid, data: '!' });
    expect(await waitFor(() => live.includes('bytes written'))).toBe(true);
    await shows('abc');
    await c.request('write', { sid, data: 'def' });
    await shows('abcdef');
    c.close();
  });
});
