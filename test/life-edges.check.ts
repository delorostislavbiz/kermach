// The ratchet of the life edges (docs/answers-03-s6.md §3), the comparison: the edges the tests took against the list
// test/unit/core/life-edges.allow.json. Two callers: a run of the whole set (test/life-edges.global.ts) and the parts of
// CI put together (test/suite.mts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { next } from '../daemon/next/core/life.ts';
import { EVENTS, STAGES, edgeName } from './life-edges.ts';

const LIST = path.join(path.dirname(fileURLToPath(import.meta.url)), 'unit', 'core', 'life-edges.allow.json');

/** The list: an edge that no test passes, and the reason. */
export const listed = (): Record<string, string> => JSON.parse(fs.readFileSync(LIST, 'utf8'));

/** One line for the output of the run, and what is wrong, an edge a line. */
export function checkEdges(
  passed: ReadonlySet<string>,
  allow: Record<string, string>,
): { line: string; problems: string[] } {
  const legal = STAGES.flatMap((s) => EVENTS.filter((e) => !next(s, e).illegal).map((e) => edgeName(s, e)));
  const unlisted = legal.filter((e) => !passed.has(e) && !(e in allow));
  const stale = Object.keys(allow).filter((e) => passed.has(e));
  const taken = legal.filter((e) => passed.has(e)).length;
  return {
    line: `checked — ${taken} of ${legal.length} legal edges are passed by a test, ${Object.keys(allow).length} listed`,
    problems: [
      ...unlisted.map((e) => `no test passes the legal edge «${e}», and life-edges.allow.json does not name it`),
      ...stale.map((e) => `«${e}» is in life-edges.allow.json, and a test passes it now: remove its line`),
    ],
  };
}
