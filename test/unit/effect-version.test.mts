// One version of Effect everywhere. It is bundled into the shipped daemon, main and the pages, and parts of Kermach lean
// on its internals (daemon/next/infra/Scheduler.ts, main/runtime.ts), so an upgrade is one step: the packages, the
// lockfile, the notices that ship with the app, and the tag at which its sources are read (docs/for-context.md).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (f: string): string => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** The packages released together with `effect`, under its version. */
const FAMILY = ['effect', '@effect/platform-node', '@effect/platform-node-shared', '@effect/ui-devtools'];
const versionOf = (name: string): string => JSON.parse(read(`node_modules/${name}/package.json`)).version;
const all = (text: string, re: RegExp): string[] => [...new Set([...text.matchAll(re)].map((m) => m[1]))];

describe('the version of Effect', () => {
  const version = versionOf('effect');

  it('is the same in every package of the family that is installed', () => {
    expect(Object.fromEntries(FAMILY.map((n) => [n, versionOf(n)]))).toEqual(
      Object.fromEntries(FAMILY.map((n) => [n, version])),
    );
  });

  it('is the one package.json asks for', () => {
    const p = JSON.parse(read('package.json'));
    expect(p.dependencies.effect).toBe(`^${version}`);
    expect(p.devDependencies['@effect/platform-node']).toBe(version);
    expect(p.devDependencies['@effect/ui-devtools']).toBe(version);
  });

  it('is the only one in the lockfile', () => {
    const lock = read('pnpm-lock.yaml');
    expect(all(lock, /^ {2}effect@([^:(]+)/gm)).toEqual([version]);
    expect(all(lock, /^ {2}'@effect\/(?:platform-node|platform-node-shared|ui-devtools)@([^'(]+)/gm)).toEqual([
      version,
    ]);
  });

  it('is named in the notices that ship with the app', () => {
    expect(all(read('THIRD-PARTY-NOTICES.txt'), /^Effect (\S+) \(https:/gm)).toEqual([version]);
  });

  it('is the tag at which docs/for-context.md reads the sources', () => {
    const doc = read('docs/for-context.md');
    expect(all(doc, /`effect` (\d+\.\d+\.\d+)/g)).toEqual([version]);
    expect(all(doc, /effect@(\d+\.\d+\.\d+)/g)).toEqual([version]);
  });
});
