// Golden scenarios before the output path is rebuilt (plan 03 S6; answers-03-s2.md §1): the order in which a window
// gets what a terminal did. Green on the legacy daemon first.
// - an output burst followed at once by the exit of the program: every `data` frame arrives before `exit`;
// - an output chunk that holds a title: its `data` frame arrives before the `state` event the title causes.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, IMPL, shellTab, startDaemon, teardown, waitFor, type Client } from '../harness.ts';
import { removeFolder } from '../../remove-folder.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-order-'));
const LINES = 3000;
const LAST = 'THE-LAST-LINE-OF-THE-BURST';
const MARK = 'TEXT-BEFORE-THE-TITLE';
/** A program that waits for the window to attach, prints a burst and ends at once. */
const BURST = path.join(DIR, 'burst.cjs');
fs.writeFileSync(
  BURST,
  [
    'setTimeout(() => {',
    "  let s = '';",
    `  for (let i = 0; i < ${LINES}; i++) s += 'burst line ' + i + ' ' + 'x'.repeat(60) + '\\r\\n';`,
    `  process.stdout.write(s + '${LAST}\\r\\n', () => process.exit(0));`,
    '}, 1500);',
    '',
  ].join('\n'),
);
/** A program that prints text and a title of a working Claude in one write, then stays. */
const TITLE = path.join(DIR, 'title.cjs');
fs.writeFileSync(
  TITLE,
  [
    'setTimeout(() => {',
    `  process.stdout.write('${MARK}\\x1b]0;\\u25d0 a topic\\x07');`,
    '}, 2500);',
    'setInterval(() => {}, 1000);',
    '',
  ].join('\n'),
);

describe(`the order of output, exit and state for a window (${IMPL})`, { timeout: 90000 }, () => {
  let c: Client;
  /** Everything the window got, in the order it came. */
  const got: { ev: string; sid: string; text: string }[] = [];

  beforeAll(async () => {
    startDaemon();
    c = await connect();
    c.on('data', (m: any) => got.push({ ev: 'data', sid: m.sid, text: String(m.data) }));
    c.on('exit', (m: any) => got.push({ ev: 'exit', sid: m.sid, text: '' }));
    c.on('state', (m: any) => got.push({ ev: 'state', sid: m.sid, text: `${m.state} ${m.by}` }));
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
    try {
      removeFolder(DIR);
    } catch {
      // a folder in TEMP
    }
  });

  it('an output burst followed at once by the exit: every data frame comes before exit, none after, nothing is lost', async () => {
    const made = await c.request('create', shellTab({ file: process.execPath, args: [BURST] }));
    const sid = made.session.sid;
    await c.request('attach', { sid });
    expect(await waitFor(() => got.some((g) => g.sid === sid && g.ev === 'exit'), 30000)).toBe(true);
    // Whatever is still on its way would come now.
    await new Promise((r) => setTimeout(r, 1000));
    const mine = got.filter((g) => g.sid === sid && g.ev !== 'state');
    const exit = mine.findIndex((g) => g.ev === 'exit');
    expect(mine.slice(exit + 1)).toEqual([]);
    const text = mine
      .slice(0, exit)
      .map((g) => g.text)
      .join('');
    expect(text).toContain(LAST);
    expect(text).toContain('burst line 0 ');
    expect(text).toContain(`burst line ${LINES - 1} `);
  });

  it('an output chunk that holds a title: the window gets the data before the state the title causes', async () => {
    const made = await c.request('create', shellTab({ file: process.execPath, args: [TITLE] }));
    const sid = made.session.sid;
    await c.request('attach', { sid });
    // The window tells the daemon that a claude runs in the terminal: its state follows the title.
    expect((await c.request('runs', { sid, runs: 'claude' })).runs).toBe('claude');
    expect(
      await waitFor(() => got.some((g) => g.sid === sid && g.ev === 'state' && g.text === 'working title'), 30000),
    ).toBe(true);
    const mine = got.filter((g) => g.sid === sid);
    const state = mine.findIndex((g) => g.ev === 'state' && g.text === 'working title');
    const before = mine
      .slice(0, state)
      .filter((g) => g.ev === 'data')
      .map((g) => g.text)
      .join('');
    expect(before).toContain(MARK);
    await c.request('kill', { sid });
  });
});
