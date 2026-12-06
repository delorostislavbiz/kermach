// Golden scenario (plan 7.1, before protocol schemas): what the daemon answers to commands that are wrong — a missing
// or mistyped field, an unknown command, extra fields, a line that is not an object. The legacy daemon is soft here
// (String(x), Number(x), ignored fields); the answers are recorded from it into transcripts/crooked.json
// (GOLDEN_RECORD=1) and every daemon must give the same ones.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { connect, DATA, IMPL, PIPE, ROOT, shellTab, startDaemon, teardown, waitFor, type Client } from '../harness.ts';

const FILE = path.join(ROOT, 'test', 'golden', 'transcripts', 'crooked.json');
const FILE_CREATE = path.join(ROOT, 'test', 'golden', 'transcripts', 'crooked-create.json');
const RECORD = process.env.GOLDEN_RECORD === '1';

interface Raw {
  send: (line: string) => void;
  replies: any[];
  end: () => void;
}
function raw(): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PIPE);
    const replies: any[] = [];
    let buf = '';
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line) replies.push(JSON.parse(line));
      }
    });
    sock.once('error', reject);
    sock.once('connect', () =>
      resolve({ send: (line) => sock.write(line + '\n'), replies, end: () => sock.destroy() }),
    );
  });
}

describe(`wrong commands (${IMPL})`, { timeout: 60000 }, () => {
  let c: Client;
  let r: Raw;
  let sid = '';

  beforeAll(async () => {
    startDaemon();
    c = await connect();
    sid = (await c.request('create', shellTab({ title: 'crooked' }))).session.sid;
    const version = (await import('../../../daemon/protocol.js')).default.PROTOCOL_VERSION;
    const key = fs.readFileSync(path.join(DATA, 'daemon.key'), 'utf8').trim();
    r = await raw();
    r.send(JSON.stringify({ id: 'hello', cmd: 'hello', v: version, role: 'client', key }));
    expect(await waitFor(() => r.replies.some((m) => m.id === 'hello' && m.ok), 5000, 20)).toBe(true);
  });
  afterAll(async () => {
    r.end();
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  // [name, the message as an object or a raw line]. SID stands for the id of the live terminal.
  const CASES: [string, unknown][] = [
    ['unknown command', { cmd: 'no-such-command' }],
    ['no command', { foo: 1 }],
    ['command is a number', { cmd: 7 }],
    ['write: no sid', { cmd: 'write', data: 'x' }],
    ['write: sid is a number', { cmd: 'write', sid: 5, data: 'x' }],
    ['write: unknown sid', { cmd: 'write', sid: 'nope', data: 'x' }],
    ['write: data is a number', { cmd: 'write', sid: 'SID', data: 5 }],
    ['write: extra fields', { cmd: 'write', sid: 'SID', data: '', extra: { a: 1 }, more: [1, 2] }],
    ['resize: strings', { cmd: 'resize', sid: 'SID', cols: '90', rows: '25' }],
    ['resize: nothing', { cmd: 'resize', sid: 'SID' }],
    ['resize: zero and negative', { cmd: 'resize', sid: 'SID', cols: 0, rows: -3 }],
    ['update: meta is a string', { cmd: 'update', sid: 'SID', meta: 'text' }],
    ['update: meta is an array', { cmd: 'update', sid: 'SID', meta: [1] }],
    ['update: title is a number', { cmd: 'update', sid: 'SID', title: 12 }],
    ['runs: unknown kind', { cmd: 'runs', sid: 'SID', runs: 'emacs' }],
    ['runs: a number', { cmd: 'runs', sid: 'SID', runs: 5 }],
    ['runs: no field', { cmd: 'runs', sid: 'SID' }],
    ['runs: claude', { cmd: 'runs', sid: 'SID', runs: 'claude' }],
    ['runs: back to nothing', { cmd: 'runs', sid: 'SID', runs: '' }],
    ['write: no data', { cmd: 'write', sid: 'SID' }],
    ['update: title is null', { cmd: 'update', sid: 'SID', title: null }],
    ['update: unknown fields only', { cmd: 'update', sid: 'SID', nonsense: 1 }],
    ['codexHook: no file', { cmd: 'codexHook' }],
    ['codexHook: pre is not an array', { cmd: 'codexHook', pre: 'x', file: 5 }],
    ['read: unknown format', { cmd: 'read', sid: 'SID', format: 'html' }],
    ['attach: sizes are strings', { cmd: 'attach', sid: 'SID', cols: '91', rows: '26' }],
    ['attach: only cols', { cmd: 'attach', sid: 'SID', cols: 95 }],
    ['attach: zero', { cmd: 'attach', sid: 'SID', cols: 0, rows: 0 }],
    ['resize: back to a known size', { cmd: 'resize', sid: 'SID', cols: 100, rows: 30 }],
    ['attach: no sizes', { cmd: 'attach', sid: 'SID' }],
    ['detach: after attach', { cmd: 'detach', sid: 'SID' }],
    ['seen: no sid', { cmd: 'seen' }],
    ['sleep: text', { cmd: 'sleep', min: 'abc' }],
    ['sleep: negative', { cmd: 'sleep', min: -1 }],
    ['sleep: too large', { cmd: 'sleep', min: 1441 }],
    ['sleep: a string number', { cmd: 'sleep', min: '15' }],
    ['create: no file', { cmd: 'create', cwd: 'C:\\' }],
    ['create: file is a number', { cmd: 'create', file: 5 }],
    ['create: an argument is a number', { cmd: 'create', file: 'cmd.exe', args: [1, 'a'] }],
    ['create: cwd is a number', { cmd: 'create', file: 'cmd.exe', cwd: 5 }],
    ['create: cwd is an array', { cmd: 'create', file: 'cmd.exe', cwd: ['C:\\'] }],
    // The way of a network path (a child process, t1301) without a network: answered at once on any machine.
    [
      'create: cwd of the network kind, not there',
      { cmd: 'create', file: 'cmd.exe', cwd: '\\\\?\\C:\\kermach-no-such-folder' },
    ],
    ['create: cwd of the network kind with NUL', { cmd: 'create', file: 'cmd.exe', cwd: '//x\u0000' }],
    ['kill: unknown sid', { cmd: 'kill', sid: 'nope' }],
    ['detach: not attached', { cmd: 'detach', sid: 'SID' }],
    ['list: extra fields', { cmd: 'list', sid: 'SID', junk: true }],
    ['second hello', { cmd: 'hello', v: 1, role: 'client', key: 'wrong' }],
    ['a line that is a number', '5'],
    ['a line that is null', 'null'],
    ['a line that is an array', '[1,2]'],
    ['a line that is a string', '"write"'],
  ];

  /** What does not depend on the run: ids of terminals, numbers of processes, times, folders. */
  const plain = (v: unknown): unknown => {
    if (typeof v === 'string') return v.split(sid).join('<sid>');
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (k === 'id') continue;
        o[k] = ['pid', 'stateAt', 'createdAt', 'cwd', 'file', 'snapshot', 'sid', 'text'].includes(k)
          ? `<${k}>`
          : plain(x);
      }
      return o;
    }
    return v;
  };

  it('every wrong command gets the recorded answer, or the recorded silence', async () => {
    const got: Record<string, unknown> = {};
    const known: Record<string, unknown> = RECORD ? {} : JSON.parse(fs.readFileSync(FILE, 'utf8'));
    let n = 0;
    for (const [name, msg] of CASES) {
      const id = `q${++n}`;
      const line =
        typeof msg === 'string'
          ? msg
          : JSON.stringify({ id, ...(msg as object) })
              .split('"SID"')
              .join(JSON.stringify(sid));
      const before = r.replies.length;
      r.send(line);
      // A marker after it: its answer means the daemon is past the wrong line, answered or not.
      const mark = `m${n}`;
      r.send(JSON.stringify({ id: mark, cmd: 'list' }));
      expect(
        await waitFor(() => r.replies.some((m) => m.id === mark), 10000, 10),
        `${name}: the daemon went silent`,
      ).toBe(true);
      // read and attach answer when the screen has parsed its queue: later than the marker. Wait for the id a little.
      // An answer that is in the record is waited for longer (the folder check of a network path is a child process:
      // 100–200 ms on a quiet machine, more under load); a recorded silence — a little. A recording waits longer too.
      const patience = RECORD ? 2000 : Array.isArray(known[name]) ? 5000 : 400;
      await waitFor(() => r.replies.some((m) => m.id === id), patience, 10);
      // An answer to a line that is not an object carries no id.
      const answers = r.replies.slice(before).filter((m) => m.id === id || (m.id == null && !m.ev));
      got[name] = answers.length ? answers.map(plain) : 'no answer';
    }
    // The daemon is alive and the terminal is still there.
    const list = await c.request('list', {});
    expect(list.sessions.map((s: any) => s.sid)).toEqual([sid]);
    if (RECORD) {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(got, null, 2) + '\n');
      return;
    }
    const want = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const [name] of CASES) expect(got[name], name).toEqual(want[name]);
    expect(Object.keys(got)).toEqual(Object.keys(want));
  });

  it('create with wrong and unknown fields: the answer and what is kept in sessions.json', async () => {
    const made = await c.request(
      'create',
      shellTab({
        title: 12,
        meta: 'text',
        color: null,
        project: ['p'],
        unknownField: { deep: [1, 2] },
        cols: '90',
        rows: '25',
      }),
    );
    const sid2 = made.session.sid;
    const saved = (): any => {
      try {
        return JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).sessions.find(
          (x: any) => x.sid === sid2,
        );
      } catch {
        return undefined;
      }
    };
    expect(await waitFor(() => saved(), 5000)).toBe(true);
    const mask = (v: unknown): unknown => JSON.parse(JSON.stringify(plain(v)).split(sid2).join('<sid2>'));
    const got = { answer: mask(made.session), saved: mask(saved()) };
    // The whole document (plan 03 S8): the envelope of legacy, and the fields of a tab in its order.
    const whole = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8'));
    expect(Object.keys(whole)).toEqual(['v', 'savedAt', 'sessions']);
    expect(whole.v).toBe(1);
    expect(new Date(whole.savedAt).toISOString()).toBe(whole.savedAt);
    const order = Object.keys(saved());
    await c.request('kill', { sid: sid2 });
    expect(await waitFor(async () => (await c.request('list', {})).sessions.length === 1, 10000)).toBe(true);
    if (RECORD) return fs.writeFileSync(FILE_CREATE, JSON.stringify(got, null, 2) + '\n');
    const want = JSON.parse(fs.readFileSync(FILE_CREATE, 'utf8'));
    expect(got).toEqual(want);
    expect(order).toEqual(Object.keys(want.saved));
  });
});
