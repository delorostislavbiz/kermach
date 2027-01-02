// Golden scenario: a letter that is not Latin takes two bytes or more, and the pipe may bring them in two pieces. Names of tabs
// and the text of a terminal must come whole in both directions: to the real daemon, and to both clients of the app.
// The pieces do not wait for a time: a short message goes with the first one, and its arrival shows that the piece was read.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { connect, DATA, IMPL, PIPE, shellTab, startDaemon, teardown } from '../harness.ts';
import { DaemonClient } from '../../../main/daemon-wire.ts';

const require = createRequire(import.meta.url);
const guard = require('../../guard.cjs');
const { PROTOCOL_VERSION } = require('../../../daemon/protocol.js');
const TITLE = 'Їжак і щука — überall ║ 漢字';
/** The bytes of the message, cut inside the first letter of the title. */
const cut = (message: object): [Buffer, Buffer] => {
  const bytes = Buffer.from(`${JSON.stringify(message)}\n`);
  const at = bytes.indexOf('Ї') + 1;
  return [bytes.subarray(0, at), bytes.subarray(at)];
};
const line = (message: object): Buffer => Buffer.from(`${JSON.stringify(message)}\n`);

describe(`a letter cut in two on the pipe (${IMPL})`, { timeout: 40000 }, () => {
  afterAll(async () => {
    await teardown();
  });

  it('to the daemon: the title of the tab is whole', async () => {
    startDaemon();
    const c = await connect();
    const { sid } = (await c.request('create', shellTab())).session;

    const raw = net.connect(PIPE);
    const answers = new Map<number, (m: any) => void>();
    let text = '';
    raw.setEncoding('utf8');
    raw.on('data', (d) => {
      const lines = (text + String(d)).split('\n');
      text = lines.pop()!;
      for (const m of lines.map((l) => JSON.parse(l))) answers.get(m.id)?.(m);
    });
    const answer = (id: number): Promise<any> => new Promise((done) => answers.set(id, done));
    const key = fs.readFileSync(path.join(DATA, 'daemon.key'), 'utf8').trim();
    const hello = answer(1);
    raw.write(line({ id: 1, cmd: 'hello', v: PROTOCOL_VERSION, role: 'client', name: 'golden', key }));
    expect(await hello).toMatchObject({ ok: true });

    const [first, rest] = cut({ id: 3, cmd: 'update', sid, title: TITLE });
    const listed = answer(2);
    const updated = answer(3);
    raw.write(Buffer.concat([line({ id: 2, cmd: 'list' }), first]));
    await listed;
    raw.write(rest);
    expect(await updated).toMatchObject({ ok: true, session: { title: TITLE } });
    expect((await c.request('list', {})).sessions.map((s: any) => s.title)).toEqual([TITLE]);
    raw.destroy();
    c.close();
  });

  for (const [name, Client] of [
    ['main/daemon-wire.ts', DaemonClient],
    ['daemon/client.js', require('../../../daemon/client.js').DaemonClient as typeof DaemonClient],
  ] as const)
    it(`from the daemon, ${name}: the answer is whole`, async () => {
      const pipe: string = guard.mintPipe('golden');
      const [first, rest] = cut({ id: 1, ok: true, text: TITLE });
      let sendRest = (): void => {};
      const server = net.createServer((sock) => {
        sock.on('error', () => {});
        sock.once('data', () => sock.write(Buffer.concat([line({ ev: 'first' }), first])));
        sendRest = () => void sock.write(rest);
      });
      await new Promise<void>((done) => server.listen(pipe, done));
      const sock = net.connect(pipe);
      await new Promise<void>((done) => sock.once('connect', done));
      const c = new Client(sock);
      c.on('first', () => sendRest());
      expect((await c.request('read', {})).text).toBe(TITLE);
      c.close();
      sock.destroy();
      await new Promise((done) => server.close(done));
    });
});
