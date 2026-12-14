// The network of the limit providers and the PowerShell of Telegram through the adapters of main/processes.ts
// (docs/answers-04-s10.md §3, part B, item 7): the fetch of command-code, droid, gemini and zcode and the get of copilot
// (and opencode, which takes copilot's getJson) are Http's; ps() of telegram.ts is Processes'. A fake host gives fake
// adapters to the built modules (dist/main: their lazy require of '../processes' is the build's), so the test sees
// every call; the live adapters are run on a local server and a node child of the test. Run `vp pack` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const dist = (m: string) => req(`../../dist/main/${m}`);
type Shapes = typeof import('../../main/processes.ts');
const built = (): Shapes => dist('processes.js');

/** A host of the built modules that has only the given services, by their keys. */
const fakeHost = (services: Record<string, unknown>) => {
  dist('main-clock.js').useHost({
    service: (tag: { key: string }) => services[tag.key] ?? null,
    readyService: () => null,
  });
};
afterEach(() => dist('main-clock.js').useHost(null));

/** A server on 127.0.0.1 that answers each path with its JSON. */
const serve = async (answers: Record<string, unknown>) => {
  const srv = http.createServer((rq, rs) => {
    const a = answers[String(rq.url)];
    rs.writeHead(a === undefined ? 404 : 200, { 'Content-Type': 'application/json' });
    rs.end(a === undefined ? '' : JSON.stringify(a));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${(srv.address() as { port: number }).port}`, close: () => srv.close() };
};

describe('the live Http: fetch and get of the platform', () => {
  it('fetch and get reach a local server; get gives the request', async () => {
    const s = await serve({ '/a': { a: 1 } });
    try {
      const r = await built().httpLive.fetch(`${s.base}/a`, { headers: { Accept: 'application/json' } });
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ a: 1 });
      const body = await new Promise<string>((res, rej) => {
        const rq = built().httpLive.get(new URL(`${s.base}/a`), { headers: {} }, (rs) => {
          let b = '';
          rs.setEncoding('utf8');
          rs.on('data', (d: string) => (b += d));
          rs.on('end', () => res(b));
        });
        expect(rq).toBeInstanceOf(http.ClientRequest);
        rq.on('error', rej);
      });
      expect(JSON.parse(body)).toEqual({ a: 1 });
    } finally {
      s.close();
    }
  });

  it('fetch is the global fetch of the moment of the call (the recorder of the transcripts wraps it)', async () => {
    const was = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (u: string) => {
      seen.push(u);
      return new Response('{}');
    }) as typeof fetch;
    try {
      await built().httpLive.fetch('https://example.invalid/x', {});
    } finally {
      globalThis.fetch = was;
    }
    expect(seen).toEqual(['https://example.invalid/x']);
  });
});

describe('the providers go through Http', () => {
  it('copilot getJson (and opencode with it): the get of the adapter, with the answer, the timeout and the stop as before', async () => {
    const s = await serve({ '/u': { ok: true } });
    const calls: string[] = [];
    const live = built().httpLive;
    fakeHost({
      'kermach/main/Http': {
        ...live,
        get: (u: URL, o: http.RequestOptions, cb: (r: http.IncomingMessage) => void) => {
          calls.push(`${u.pathname} ${JSON.stringify(o.headers)}`);
          return live.get(u, o, cb);
        },
      },
    });
    try {
      const { getJson } = dist('agent-limits/copilot.js');
      expect(await getJson(`${s.base}/u`, { Authorization: 'token t' })).toEqual({
        status: 200,
        json: { ok: true },
        message: '',
      });
      expect(calls).toEqual(['/u {"Authorization":"token t"}']);
      const c = new AbortController();
      c.abort();
      expect(await getJson(`${s.base}/u`, {}, { signal: c.signal })).toEqual({
        status: 0,
        error: 'stopped',
        message: 'чтение прервано',
      });
    } finally {
      s.close();
    }
  });

  it('no provider calls the platform itself: fetch and http(s).get are the adapter’s (antigravity’s local request is its own port)', () => {
    const dir = path.join(import.meta.dirname, '..', '..', 'main', 'agent-limits');
    const own = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) =>
        fs
          .readFileSync(path.join(dir, f), 'utf8')
          .split('\n')
          .filter((l) => !/^\s*(\/\/|\*)/.test(l))
          .filter((l) =>
            /(?<![.\w])fetch\(|(?<!httpAdapter\(\))\.get\(\s*u\b|require\(['"](node:)?https?['"]\)/.test(l),
          )
          .map((l) => `${f}: ${l.trim()}`),
      );
    expect(own).toEqual([]);
    const via = fs
      .readdirSync(dir)
      .filter((f) => /httpAdapter\(\)\.(fetch|get)\(/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    expect(via.sort()).toEqual(['command-code.ts', 'copilot.ts', 'droid.ts', 'gemini.ts', 'zcode.ts']);
  });

  it('command-code and droid: the fetch of the adapter (gemini and zcode make the same call)', async () => {
    const urls: string[] = [];
    fakeHost({
      'kermach/main/Http': {
        ...built().httpLive,
        fetch: async (u: string) => {
          urls.push(u);
          return new Response('{}', { status: 401 });
        },
      },
    });
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-limits-http-'));
    try {
      for (const p of ['command-code', 'droid', 'gemini', 'zcode'])
        fs.writeFileSync(path.join(bin, `${p}.cmd`), '@echo off\n');
      const env = {
        PATH: bin,
        PATHEXT: '.CMD;.EXE',
        COMMAND_CODE_API_KEY: 'k',
        FACTORY_API_KEY: 'k',
        Z_AI_API_KEY: 'k',
        ZAI_API_KEY: 'k',
        USERPROFILE: bin,
        HOME: bin,
      };
      const cc = await dist('agent-limits/command-code.js').read({ env, home: bin });
      expect(cc.reason).toBe('unauthorized');
      const droid = await dist('agent-limits/droid.js').read({ env, home: bin });
      expect(urls.length, JSON.stringify(droid)).toBe(2);
      expect(urls[0]).toMatch(/^https:\/\/api\.commandcode\.ai\/alpha\/billing\/credits$/);
      expect(urls[1]).toMatch(/^https:\/\/api\.factory\.ai\//);
    } finally {
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });
});

describe('ps() of telegram.ts goes through Processes', () => {
  it('the thread of the adapter: the program, its arguments and its input; the answer trimmed, a failure by its first line', async () => {
    const runs: string[] = [];
    let answer: unknown = { _tag: 'answer', ok: true, out: '  дешифровано \r\n' };
    fakeHost({
      'kermach/main/Processes': {
        ...built().processesLive,
        execFileThread: (file: string, args: readonly string[], input: string) => {
          runs.push(`${path.basename(file)} ${args.slice(0, 3).join(' ')} ${input}`);
          return Promise.resolve(answer);
        },
      },
    });
    const { _ps } = dist('telegram.js');
    expect(await _ps('script', 'вход')).toBe('дешифровано');
    expect(runs).toEqual(['powershell.exe -NoProfile -NonInteractive -EncodedCommand вход']);
    answer = { _tag: 'answer', ok: false, out: 'Command failed\nстрока 2' };
    await expect(_ps('script', 'x')).rejects.toThrow(/^Command failed$/);
    answer = { _tag: 'failed', error: new Error('поток упал\nстек') };
    await expect(_ps('script', 'x')).rejects.toThrow(/^поток упал$/);
    answer = { _tag: 'gone' };
    await expect(_ps('script', 'x')).rejects.toThrow('рабочий поток PowerShell закрылся без ответа');
  });

  it('with no thread, the execFile of the adapter, with the 20 s limit and the input on stdin', async () => {
    const seen: string[] = [];
    const live = built().processesLive;
    fakeHost({
      'kermach/main/Processes': {
        ...live,
        execFileThread: () => null,
        execFile: (file: string, args: readonly string[], o: { timeout?: number }, cb: never) => {
          seen.push(`${path.basename(file)} ${o.timeout}`);
          return live.execFile(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {}, cb);
        },
      },
    });
    expect(await dist('telegram.js')._ps('script', ' эхо ')).toBe('эхо');
    expect(seen).toEqual(['powershell.exe 20000']);
  });

  it('the live thread runs the program with its input, and gives its answer as it came', async () => {
    const live = built().processesLive;
    const ok = await live.execFileThread(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], 'привет\n');
    expect(ok).toEqual({ _tag: 'answer', ok: true, out: 'привет\n' });
    const bad = await live.execFileThread(process.execPath, ['-e', 'process.exit(3)'], '');
    expect(bad && bad._tag === 'answer' && bad.ok).toBe(false);
  });
});
