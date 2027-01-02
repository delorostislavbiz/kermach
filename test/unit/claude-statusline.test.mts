// The wrapper of the Claude status line (daemon/claude-statusline.js, the build): the person's own line comes out as it is,
// and the daemon learns the number of the conversation from it — after /clear the new one is known before any question.
// Whatever the daemon does, the line comes out. The person's command and the daemon are stand-ins, the wrapper is run by Node.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';

const WRAPPER = path.join(import.meta.dirname, '..', '..', 'daemon', 'claude-statusline.js');
const LINE = 'my line ✓ | 42 %';
const TOKEN = 'k'.repeat(64);
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-statusline-')));

/** The daemon: what it was told, and whether it answers. */
const told: { url: string | undefined; token: unknown; tab: unknown; body: any }[] = [];
let silent = false;
const daemon = http.createServer((q, r) => {
  let text = '';
  q.setEncoding('utf8').on('data', (d) => (text += d));
  q.on('end', () => {
    told.push({
      url: q.url,
      token: q.headers['x-kermach-token'],
      tab: q.headers['x-kermach-tab'],
      body: JSON.parse(text),
    });
    if (!silent) r.end();
  });
});
beforeAll(async () => {
  // The person's line names the conversation too: the command gets what Claude sent.
  const mine = path.join(work, 'mine.js');
  fs.writeFileSync(
    mine,
    `let t = '';
process.stdin.on('data', (d) => (t += d));
process.stdin.on('end', () => process.stdout.write(${JSON.stringify(LINE)} + ' ' + JSON.parse(t).session_id));
`,
  );
  const command = `"${process.execPath}" "${mine}"`;
  fs.writeFileSync(path.join(work, 'settings.json'), JSON.stringify({ statusLine: { type: 'command', command } }));
  await once(daemon.listen(0, '127.0.0.1'), 'listening');
});
beforeEach(() => {
  told.length = 0;
  silent = false;
});
afterAll(() => {
  daemon.close();
  daemon.closeAllConnections();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Claude asks for the status line of the conversation `id`: what is printed. */
const line = async (id: string, tab: Record<string, string>): Promise<string> => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(KERMACH|TERMINALUS)_/i.test(k)));
  const c = spawn(process.execPath, [WRAPPER, path.join(work, 'limits.json')], {
    env: { ...env, CLAUDE_CONFIG_DIR: work, ...tab },
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  let out = '';
  c.stdout.setEncoding('utf8').on('data', (d) => (out += d));
  c.stdin.end(JSON.stringify({ session_id: id }));
  await once(c, 'close');
  return out;
};
const portOf = () => String((daemon.address() as AddressInfo).port);
const aTab = () => ({ KERMACH_HOOK_TOKEN: TOKEN, KERMACH_TAB_KEY: 'tab-1', KERMACH_HOOK_PORT: portOf() });

describe('the status line of Claude in a tab', { timeout: 30_000 }, () => {
  it("prints the person's own line, and the daemon is told the conversation", async () => {
    expect(await line('talk-1', aTab())).toBe(`${LINE} talk-1`);
    expect(told).toEqual([
      {
        url: '/hook/claude',
        token: TOKEN,
        tab: 'tab-1',
        body: { hook_event_name: 'StatusLine', session_id: 'talk-1', startedAt: expect.any(Number) },
      },
    ]);
  });

  it('prints the line when the daemon does not answer', async () => {
    silent = true;
    expect(await line('talk-2', aTab())).toBe(`${LINE} talk-2`);
    expect(told.map((t) => t.body.session_id)).toEqual(['talk-2']);
  });

  it('prints the line when there is no daemon', async () => {
    // A port that was free a moment ago.
    const other = http.createServer();
    await once(other.listen(0, '127.0.0.1'), 'listening');
    const port = String((other.address() as AddressInfo).port);
    await new Promise((r) => other.close(r));
    expect(await line('talk-3', { ...aTab(), KERMACH_HOOK_PORT: port })).toBe(`${LINE} talk-3`);
  });

  it('outside a tab of the program prints the line and tells nothing', async () => {
    const { KERMACH_TAB_KEY: _, ...noTab } = aTab();
    expect(await line('talk-4', noTab)).toBe(`${LINE} talk-4`);
    expect(told).toEqual([]);
  });
});
