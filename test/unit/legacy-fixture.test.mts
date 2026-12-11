// The frozen legacy daemon (test/fixtures/legacy-daemon, ADR 0005) is the oracle of "the same as legacy": nobody edits
// it. A red here is an edit; the way out is to take it back, not to write a new hash.
import { describe, expect, it } from 'vite-plus/test';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'legacy-daemon', 'daemon');
const FROZEN: Record<string, string> = {
  'channel-arg.js': '8a43ecadb7d54376928966b2b9b1e2c86e73265e6420f56a2240fedb1d9ddd92',
  'claude-statusline.js': '6faf1118a31b0cd4398490f935db0e63e26debbff5b31763bc6a4dc3708c3dac',
  'codex-hook.js': '2b45f6620473106eea806ed164e00611398811f9c953a055e5f9f182713dd433',
  'daemon.js': '115299294c267d17fa6b447fc6c562496133211b5cf63dbcebf0c5ea5edc75ef',
  'own-root.js': '89350f63fd4c502bf129fc9f632b3dd478f3c3947147f1d6035e45988c5b9380',
  'platform.js': '3e6e7f7b2c46d4b56e2f6ff33f19d7329ec08508a131a770b7b30cd41b4d7c35',
  'protocol.js': '082f7079ec1604f3bce7247d54478d2d335c27bf24bd048377b3487f62936194',
  'secrets.js': 'ddd5a244da875fc21a5d3c3c2e3f1780044cd2287d5dfd09430cbb95b40e34c9',
};

describe('the frozen legacy daemon', () => {
  it('holds exactly the files of the cutover', () => {
    expect(fs.readdirSync(DIR).sort()).toEqual(Object.keys(FROZEN).sort());
  });
  it.each(Object.entries(FROZEN))('%s is byte for byte the file of the cutover', (file, sha) => {
    const text = fs.readFileSync(path.join(DIR, file), 'utf8').replace(/\r\n/g, '\n');
    expect(createHash('sha256').update(text).digest('hex')).toBe(sha);
  });
});
