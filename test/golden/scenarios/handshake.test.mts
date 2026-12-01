// Golden scenarios (plan 6.3): handshake on a raw socket — what the daemon answers before and at `hello`.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { connect, DATA, IMPL, PIPE, startDaemon, teardown, waitFor, type DaemonHandle } from '../harness.ts';

/** A raw connection: send lines, collect parsed replies. */
function raw(): Promise<{ send: (line: string) => void; replies: any[]; closed: () => boolean; end: () => void }> {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PIPE);
    const replies: any[] = [];
    let buf = '';
    let closed = false;
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line) replies.push(JSON.parse(line));
      }
    });
    sock.on('close', () => (closed = true));
    sock.once('error', reject);
    sock.once('connect', () =>
      resolve({ send: (line) => sock.write(line + '\n'), replies, closed: () => closed, end: () => sock.destroy() }),
    );
  });
}
const key = (): string => fs.readFileSync(path.join(DATA, 'daemon.key'), 'utf8').trim();
const reply = async (r: { replies: any[] }, id: number): Promise<any> => {
  await waitFor(() => r.replies.some((m) => m.id === id), 5000, 20);
  return r.replies.find((m) => m.id === id);
};

describe(`handshake (${IMPL})`, { timeout: 40000 }, () => {
  let daemon: DaemonHandle;
  let version = 0;

  beforeAll(async () => {
    daemon = startDaemon();
    const c = await connect();
    c.close();
    version = (await import('../../../daemon/protocol.js')).default.PROTOCOL_VERSION;
  });
  afterAll(async () => {
    const c = await connect().catch(() => null);
    if (c) {
      await c.request('shutdown', {}).catch(() => {});
      c.close();
    }
    await teardown();
  });

  it('refuses a command sent before hello', async () => {
    const r = await raw();
    r.send(JSON.stringify({ id: 1, cmd: 'list' }));
    const m = await reply(r, 1);
    expect(m.ok).toBe(false);
    expect(String(m.error)).toMatch(/hello/);
    r.end();
  });

  it('refuses another protocol version and tells its own', async () => {
    const r = await raw();
    r.send(JSON.stringify({ id: 1, cmd: 'hello', v: version + 1000, role: 'client', key: key() }));
    const m = await reply(r, 1);
    expect(m).toMatchObject({ ok: false, error: 'version', v: version });
    r.end();
  });

  it('refuses a wrong channel key and a missing one', async () => {
    for (const k of ['not-the-key', undefined]) {
      const r = await raw();
      r.send(JSON.stringify({ id: 1, cmd: 'hello', v: version, role: 'client', key: k }));
      const m = await reply(r, 1);
      expect(m).toMatchObject({ ok: false, error: 'key' });
      r.end();
    }
  });

  it('ignores a malformed line and still answers the next one', async () => {
    const r = await raw();
    r.send('{ this is not json');
    r.send(JSON.stringify({ id: 2, cmd: 'hello', v: version, role: 'client', key: key() }));
    const m = await reply(r, 2);
    expect(m.ok).toBe(true);
    expect(m.pid).toBe(daemon.pid);
    r.end();
  });

  it('accepts role tray and then serves commands', async () => {
    const r = await raw();
    r.send(JSON.stringify({ id: 1, cmd: 'hello', v: version, role: 'tray', name: 'golden', key: key() }));
    expect((await reply(r, 1)).ok).toBe(true);
    r.send(JSON.stringify({ id: 2, cmd: 'list' }));
    const m = await reply(r, 2);
    expect(m.ok).toBe(true);
    expect(Array.isArray(m.sessions)).toBe(true);
    r.end();
  });
});
