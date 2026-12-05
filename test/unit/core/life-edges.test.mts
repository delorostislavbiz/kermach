// The list of the legal edges of the life of a tab that no test passes (life-edges.allow.json), for the ratchet of
// test/life-edges.global.ts: it names legal edges only, and every line has a reason.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { next } from '../../../daemon/next/core/life.ts';
import { EVENTS, STAGES, edgeName } from '../../life-edges.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ALLOW: Record<string, string> = JSON.parse(fs.readFileSync(path.join(HERE, 'life-edges.allow.json'), 'utf8'));
const LEGAL = STAGES.flatMap((s) => EVENTS.filter((e) => !next(s, e).illegal).map((e) => edgeName(s, e)));

describe('the list of the legal edges no test passes', () => {
  it('the names of the legal edges are all different', () => {
    expect(new Set(LEGAL).size).toBe(LEGAL.length);
  });

  it('names legal edges only, each with a reason', () => {
    expect(Object.keys(ALLOW).filter((e) => !LEGAL.includes(e))).toEqual([]);
    for (const [edge, why] of Object.entries(ALLOW)) expect(why.length, edge).toBeGreaterThan(10);
  });
});
