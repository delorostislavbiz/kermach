// The price of a "request" on credits goes into its job once, on top of the price the job has at that moment. The server is a
// local stand-in, and the command that gives the key prints a word.
import fs from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const credits = require('../../plugins/credits/main.js');
const request = require('../../plugins/credits/request.js');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-price-')));
const DATA = path.join(work, 'data');
/** 1 000 000 tokens in: $0.1 for Haiku, half of it in a batch. */
const MESSAGE = {
  model: 'claude-haiku-5-5',
  content: [{ type: 'text', text: 'answer' }],
  usage: { input_tokens: 1_000_000 },
};
let project = '';
let count = 0;
/** What happens while the server gives the answer. */
let meanwhile = () => {};
const server = createServer((req, res) => {
  const own = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (req.url === '/results') {
    meanwhile();
    res.end(`${JSON.stringify({ custom_id: 'c1', result: { type: 'succeeded', message: MESSAGE } })}\n`);
  } else if (req.url === '/v1/messages') {
    meanwhile();
    res.end(JSON.stringify(MESSAGE));
  } else res.end(JSON.stringify({ id: 'p1', processing_status: 'ended', results_url: `${own}/results` }));
});
beforeAll(async () => {
  fs.mkdirSync(DATA);
  fs.writeFileSync(path.join(DATA, 'api-key.json'), JSON.stringify({ mode: 'cmd', cmd: 'echo word' }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  vi.stubEnv('KERMACH_CREDITS_API', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});
beforeEach(() => {
  project = path.join(work, `p${++count}`);
  fs.mkdirSync(project);
  meanwhile = () => {};
});

const file = () => path.join(project, credits.DIR, 'c1.md');
const head = (ch: Record<string, string>) => credits.patchHead(file(), ch);
const price = () => credits.get(project, 'c1').head.cost;
const journal = () => {
  const f = path.join(DATA, 'credits', 'journal.jsonl');
  if (!fs.existsSync(f)) return [];
  const rows = fs.readFileSync(f, 'utf8').trim().split('\n');
  return rows.map((l) => JSON.parse(l)).filter((r) => r.project === project);
};
const add = (batch: boolean) => {
  credits.add(project, { title: 'job', kind: 'запрос', model: 'haiku' });
  if (batch) head({ batch: 'да', batch_id: 'p1', status: 'идёт' });
};
const opt = { dataDir: DATA };

it.each([
  ['a request', false, '2.1'],
  ['a batch', true, '2.05'],
])(
  '%s: a price that was changed while the server worked stays, and that of the answer is added',
  async (_w, b, sum) => {
    add(b);
    meanwhile = () => head({ cost: '2' });
    expect(await request.ask(credits, project, 'c1', opt)).toMatchObject({ status: 'прошло', cost: sum });
    expect(price()).toBe(sum);
    expect(journal()).toHaveLength(1);
  },
);

it('a price that was changed right before the header is written stays too', () => {
  add(false);
  const late = {
    ...credits,
    patchHead: (at: string, ch: unknown) => {
      head({ cost: '2' });
      return credits.patchHead(at, ch);
    },
  };
  expect(request.finish(late, project, credits.get(project, 'c1'), MESSAGE, DATA, false)).toMatchObject({
    cost: '2.1',
  });
  expect(price()).toBe('2.1');
});

it('a batch whose answer was taken meanwhile: its price is not added a second time', async () => {
  add(true);
  meanwhile = () => head({ status: 'прошло', result: 'theirs', cost: '0.05', batch_id: '' });
  expect(await request.ask(credits, project, 'c1', opt)).toMatchObject({ status: 'прошло', cost: '0.05' });
  expect(price()).toBe('0.05');
  expect(credits.get(project, 'c1').head.result).toBe('theirs');
  expect(journal()).toEqual([]);
});
