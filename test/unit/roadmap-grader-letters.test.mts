// What the checker of a card says reaches the person whole (plugins/roadmap/grader.js): its output comes in pieces, and a
// piece may end in the middle of a letter. The checker is a stand-in that stops there and then goes on.
import './test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
const grader = require('../../plugins/roadmap/grader.js');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-grader-letters-')));
const project = path.join(work, 'project');
const WORDS = 'Съешь ещё этих мягких французских булок, да выпей же чаю';
const ANSWER = JSON.stringify({
  type: 'result',
  result: JSON.stringify({
    verdict: 'нужна доработка',
    items: [{ criterion: 'x', ok: false, proof: 'a.txt:1' }],
    remarks: WORDS,
  }),
});

beforeAll(() => {
  fs.mkdirSync(project);
  // The first piece ends in the middle of the letter "щ", which is two bytes. The second goes when the first has been read.
  fs.writeFileSync(
    path.join(work, 'checker.js'),
    `const fails = process.env.KERMACH_TEST_CHECKER === 'fails';
const out = fails ? process.stderr : process.stdout;
const text = Buffer.from(fails ? ${JSON.stringify(WORDS)} : ${JSON.stringify(ANSWER)});
const at = text.indexOf('щ') + 1;
process.stdin.resume().on('end', () => {
  out.write(text.subarray(0, at));
  setTimeout(() => out.write(text.subarray(at), () => process.exit(fails ? 1 : 0)), 300);
});
`,
  );
  vi.stubEnv('KERMACH_GRADER', path.join(work, 'checker.js'));
  trustFolders(process.env.KERMACH_DATA, project);
});
afterAll(() => {
  vi.unstubAllEnvs();
  for (const d of [work, process.env.KERMACH_DATA!])
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

it('the remarks are whole', { timeout: 30_000 }, async () => {
  const r = await grader.grade(project, 'a card');
  expect({ error: r.error ?? '', remarks: r.remarks }).toEqual({ error: '', remarks: WORDS });
});

it('the words of a checker that failed are whole', { timeout: 30_000 }, async () => {
  vi.stubEnv('KERMACH_TEST_CHECKER', 'fails');
  expect((await grader.grade(project, 'a card')).error).toContain(WORDS);
});
