// The fixture "a user plugin from before 04 still loads" (test/fixtures/plugins-pre04, docs/main-design.md §8.7) is
// frozen like the legacy daemon (ADR 0005, decision 2): it is what a user plugin written for 1.1.1 looks like, so nobody
// edits it. A red here is an edit; the way out is to take it back, not to write a new hash.
import { describe, expect, it } from 'vite-plus/test';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'plugins-pre04');
const FROZEN: Record<string, string> = {
  'pre04/main.js': 'ba752a826f99ca97a5529bb10db3bf392e10cb9942becf44bd65fafbbee1f12b',
  'pre04/plugin.json': '8933343febd0a899ebc28f54d04587704c1aee11faf95cb92946d0d7e12e7285',
  'pre04/window.js': '0b44a12527040bce2763f13a254e66c46ffe79d36ae7dc532c406833c37a14e3',
  'pre04-v2/main.js': '4275c930ae0c1898b400ad8a324e7807966dfc0805ec0c20504189ac467168d0',
  'pre04-v2/plugin.json': '771a6df20e0dc89b7cb6065b7368ec6c31a40780272d65e2970c4e40fcc2040b',
  'pre04-v2/window.js': 'dff18e3ff4f65c6ebef11b4bda45b012e7cbc7a7ec6568ab104d30f4494b0f7f',
};

describe('the frozen pre-04 plugin fixture', () => {
  it('holds exactly the frozen files', () => {
    const files = ['pre04', 'pre04-v2'].flatMap((id) => fs.readdirSync(path.join(DIR, id)).map((f) => `${id}/${f}`));
    expect(files.sort()).toEqual(Object.keys(FROZEN).sort());
  });
  it.each(Object.entries(FROZEN))('%s is byte for byte the frozen file', (file, sha) => {
    const text = fs.readFileSync(path.join(DIR, file), 'utf8').replace(/\r\n/g, '\n');
    expect(createHash('sha256').update(text).digest('hex')).toBe(sha);
  });
  it('the pre-04 plugin has no apiVersion; the second one asks for 2', () => {
    const json = (id: string) => JSON.parse(fs.readFileSync(path.join(DIR, id, 'plugin.json'), 'utf8'));
    expect('apiVersion' in json('pre04')).toBe(false);
    expect(json('pre04-v2').apiVersion).toBe(2);
  });
});
