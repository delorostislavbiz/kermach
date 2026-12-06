// The receiver of hook events (daemon/next/infra/HookServer.ts) on the real http, on a free local port: what it
// answers and what it hands on for every kind of request, the crooked ones too (plan 03 S8, before the Schema).
import { afterEach, describe, expect, it } from 'vite-plus/test';
import http from 'node:http';
import { Effect } from 'effect';
import { liveHookServer, type HookServerApi } from '../../../daemon/next/infra/HookServer.ts';

// Not a secret: the key of this test only.
const TOKEN = 'test-token-of-hook-server';
const TAB = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
let server: HookServerApi | null = null;
let port = 0;
let logs: string[] = [];
let got: { source: string; e: unknown; tabKey: string }[] = [];
afterEach(() => {
  server?.close();
  server = null;
});

const start = async (): Promise<void> => {
  logs = [];
  got = [];
  server = liveHookServer({ log: (l) => void logs.push(l), token: TOKEN });
  port = await Effect.runPromise(server.listen((source, e, tabKey) => void got.push({ source, e, tabKey })));
  expect(port).toBeGreaterThan(0);
};
const post = (
  path: string,
  body: string,
  headers: Record<string, string> = { 'x-kermach-token': TOKEN, 'x-kermach-tab': TAB },
  method = 'POST',
): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode || 0, body: text }));
    });
    req.on('error', reject);
    req.end(body);
  });

describe('the receiver of hook events', () => {
  it('a JSON body: 200 with an empty body, the event is handed on with where it is from and the key of the tab', async () => {
    await start();
    expect(await post('/hook/claude', '{"hook_event_name":"Stop","extra":[1,{"a":null}]}')).toEqual({
      status: 200,
      body: '',
    });
    expect(got).toEqual([{ source: 'claude', e: { hook_event_name: 'Stop', extra: [1, { a: null }] }, tabKey: TAB }]);
    expect(logs).toEqual([]);
  });

  it.each([
    ['null', 'null', null],
    ['a number', '42', 42],
    ['a string', '"Stop"', 'Stop'],
    ['an array', '[1]', [1]],
  ] as [string, string, unknown][])(
    'a JSON body that is not an object (%s) is handed on as it is',
    async (_name, text, value) => {
      await start();
      expect((await post('/hook/codex', text)).status).toBe(200);
      expect(got).toEqual([{ source: 'codex', e: value, tabKey: TAB }]);
      expect(logs).toEqual([]);
    },
  );

  it.each([
    ['not JSON', '{"hook_event_name":', 19],
    ['empty', '', 0],
    ['text', 'Stop', 4],
  ] as [string, string, number][])(
    'a body that is not JSON (%s): 200, one line in the journal, nothing is handed on',
    async (_name, text, bytes) => {
      await start();
      expect(await post('/hook/claude', text)).toEqual({ status: 200, body: '' });
      expect(got).toEqual([]);
      expect(logs).toEqual([`приёмник: тело не JSON (${bytes} байт)`]);
    },
  );

  it('the old names of the headers (before t1307) are taken; no key of a tab is an empty one', async () => {
    await start();
    expect((await post('/hook/claude', '{}', { 'x-terminalus-token': TOKEN, 'x-terminalus-tab': TAB })).status).toBe(
      200,
    );
    expect((await post('/hook/claude', '{}', { 'x-kermach-token': TOKEN })).status).toBe(200);
    expect(got.map((g) => g.tabKey)).toEqual([TAB, '']);
  });

  it('a wrong key or none: 403, one line in the journal, nothing is handed on', async () => {
    await start();
    expect((await post('/hook/claude', '{}', { 'x-kermach-token': 'x'.repeat(TOKEN.length) })).status).toBe(403);
    expect((await post('/hook/claude', '{}', { 'x-kermach-token': 'short' })).status).toBe(403);
    expect((await post('/hook/claude', '{}', {})).status).toBe(403);
    expect(got).toEqual([]);
    expect(logs).toEqual([
      'приёмник: отверг запрос /hook/claude — чужой ключ',
      'приёмник: отверг запрос /hook/claude — чужой ключ',
      'приёмник: отверг запрос /hook/claude — без ключа',
    ]);
  });

  it('not POST, or another path: 404, nothing in the journal, nothing is handed on', async () => {
    await start();
    expect((await post('/hook/claude', '', undefined, 'GET')).status).toBe(404);
    expect((await post('/hook/', '{}')).status).toBe(404);
    expect((await post('/hook/Claude', '{}')).status).toBe(404);
    expect((await post('/hook/claude/more', '{}')).status).toBe(404);
    expect((await post('/other', '{}')).status).toBe(404);
    expect(got).toEqual([]);
    expect(logs).toEqual([]);
  });
});
