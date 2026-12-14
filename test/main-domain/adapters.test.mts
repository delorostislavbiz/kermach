// The Processes and Http adapters of main (main/processes.ts, Migration 04 S7): MainRuntime's in the app process; the
// tree kill takes only our own live child (a node child of the test with a grandchild: both gone after it; an exited
// child is not killed: null); execFile with utf8 output; the request's idle limit with its message, and an answer.
// Local only: a node child of the test, an http server on 127.0.0.1.
import '../unit/test-names.ts';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { useHost } from '../../main/main-clock.ts';
import { Http, httpAdapter, Processes, processes } from '../../main/processes.ts';
import { makeMainRuntime } from '../../main/runtime.ts';

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const waitFor = async (f: () => boolean, ms = 10000): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (f()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return f();
};

afterEach(() => useHost(null));

describe('Processes (main/processes.ts)', () => {
  it('is MainRuntime’s in the app process', () => {
    const mr = makeMainRuntime({ log: () => {}, dataDir: 'mem:/data' });
    useHost(mr);
    expect(processes()).toBe(mr.service(Processes));
    expect(httpAdapter()).toBe(mr.service(Http));
    mr.dispose();
  });

  it('killTree: our live child and its grandchild are gone; an exited child is not killed', async () => {
    const code =
      "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });" +
      'console.log(c.pid); setTimeout(() => {}, 60000);';
    const child = processes().spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
    const grand = await new Promise<number>((r) => child.stdout!.once('data', (d) => r(Number(String(d).trim()))));
    expect(alive(grand)).toBe(true);
    const r = await processes().killTree(child);
    expect(r).not.toBeNull();
    expect(await waitFor(() => child.exitCode !== null || child.signalCode !== null)).toBe(true);
    expect(await waitFor(() => !alive(grand))).toBe(true);
    const done = spawn(process.execPath, ['-e', '0']);
    await new Promise((res) => done.once('exit', res));
    expect(await processes().killTree(done)).toBeNull();
  });

  it('execFile gives the output as text', async () => {
    const out = await new Promise<string>((res, rej) =>
      processes().execFile(process.execPath, ['-e', 'console.log("да")'], {}, (e, o) => (e ? rej(e) : res(o))),
    );
    expect(out.trim()).toBe('да');
  });
});

describe('Http (main/processes.ts)', () => {
  it('an answer gives the code and the body; a server that never answers ends with the idle message', async () => {
    const held: http.ServerResponse[] = [];
    const srv = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200);
        res.end('{"ok":true}');
      } else held.push(res);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as { port: number }).port;
    const o = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      idleMs: 300,
      idleMessage: 'не ответил',
      maxBody: 100,
    };
    expect(await httpAdapter().request(new URL(`http://127.0.0.1:${port}/ok`), o, Buffer.from('{}'))).toEqual({
      status: 200,
      body: '{"ok":true}',
    });
    const t0 = Date.now();
    await expect(httpAdapter().request(new URL(`http://127.0.0.1:${port}/silent`), o)).rejects.toThrow('не ответил');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    for (const h of held) h.destroy();
    await new Promise((r) => srv.close(r));
  });
});
