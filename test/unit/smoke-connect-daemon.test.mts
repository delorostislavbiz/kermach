// Issue #319: the daemon takes the pipe first and writes daemon.key after it, so the first connection of a window check can
// be refused with the code `key`. The checks T4 and T5 wait it out (test/smoke/connect-daemon.cjs), and nothing else. The
// real client of daemon/client.js against a stand-in on a pipe of this file, which answers `hello` as the test says.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const guard = require('../guard.cjs') as { mintPipe: (tag: string) => string };
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-connect-'));
const pipe = guard.mintPipe('smoke');
const before = { pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA };

type Client = { connect: (o: object) => Promise<{ close: () => void } | null> };
type Connect = (
  client: Client,
  o?: { tries?: number; ms?: number },
) => Promise<{ c: { close: () => void } | null; refused: string }>;
const { connectDaemon } = require('../smoke/connect-daemon.cjs') as { connectDaemon: Connect };

/** What the stand-in answers to each `hello` in turn; the last one is repeated. */
let answers: object[] = [];
let hellos = 0;
const server = net.createServer((sock) => {
  sock.setEncoding('utf8');
  sock.on('error', () => {});
  sock.on('data', (line: string) => {
    const { id } = JSON.parse(line) as { id: number };
    const answer = answers[Math.min(hellos++, answers.length - 1)];
    sock.write(`${JSON.stringify({ id, ...answer })}\n`);
  });
});
const KEY = { ok: false, error: 'key' };
const YES = { ok: true, pid: 1 };
let client: Client;

beforeAll(async () => {
  process.env.KERMACH_PIPE = pipe;
  process.env.KERMACH_DATA = data;
  client = require(path.join(ROOT, 'daemon', 'client.js')) as Client;
  await new Promise<void>((r) => server.listen(pipe, r));
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  removeFolder(data);
  if (before.pipe === undefined) delete process.env.KERMACH_PIPE;
  else process.env.KERMACH_PIPE = before.pipe;
  if (before.data === undefined) delete process.env.KERMACH_DATA;
  else process.env.KERMACH_DATA = before.data;
});

const ask = (list: object[], tries = 5) => {
  answers = list;
  hellos = 0;
  return connectDaemon(client, { tries, ms: 10 });
};

describe('the first connection of the window checks to the daemon', () => {
  it('waits out a refusal of the key', async () => {
    const { c, refused } = await ask([KEY, KEY, YES]);
    expect(c).not.toBeNull();
    expect(refused).toBe('');
    expect(hellos).toBe(3);
    c?.close();
  });
  it('gives up after its tries when the key never comes, and names the refusal', async () => {
    expect(await ask([KEY])).toEqual({ c: null, refused: 'демон не принял ключ канала' });
    expect(hellos).toBe(5);
  });
  it('does not wait out another refusal: a version of the contract ends it at once', async () => {
    await expect(ask([{ ok: false, error: 'version', v: 99 }, YES])).rejects.toThrow('99');
    expect(hellos).toBe(1);
  });
  it('is what both checks connect with', () => {
    for (const file of ['app-smoke.cjs', 'listeners.cjs']) {
      const text = fs.readFileSync(path.join(ROOT, 'test', 'smoke', file), 'utf8');
      expect(text, file).toContain('connectDaemon(client)');
    }
  });
});
