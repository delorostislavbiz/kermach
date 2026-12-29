// The parts of the tests (test/parts.cjs) put together again: the job `suite` of .github/workflows/ci.yml.
//
//   node test/suite.mts <folder>
//       reads part-<part>.json of every part, from the folder and the folders in it, and exits 1 when
//         - a part left none, or one is of no part;
//         - a test file of the tree was run by no part, or by two;
//         - the life edges of all the parts together do not fit test/unit/core/life-edges.allow.json.
// It needs no install: the tree and Node are enough.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { checkEdges, listed } from './life-edges.check.ts';

const { PARTS, testFiles } = createRequire(import.meta.url)('./parts.cjs') as {
  PARTS: { name: string }[];
  testFiles: () => string[];
};

export interface PartData {
  readonly part: string;
  readonly files: readonly string[];
  readonly edges: readonly string[];
}

/** What is wrong with the parts together, and the line about the life edges. The edges of some of the parts say nothing. */
export function checkSuite(
  parts: readonly string[],
  files: readonly string[],
  data: readonly PartData[],
  allow: Record<string, string>,
): { line: string; problems: string[] } {
  const problems: string[] = [];
  for (const p of parts) {
    const n = data.filter((d) => d.part === p).length;
    if (n === 0) problems.push(`the part ${p} left no data`);
    if (n > 1) problems.push(`the part ${p} left data ${n} times`);
  }
  for (const d of data) if (!parts.includes(d.part)) problems.push(`data of a part that is not there: ${d.part}`);
  for (const f of files) {
    const by = data.filter((d) => d.files.includes(f)).map((d) => d.part);
    if (!by.length) problems.push(`run by no part: ${f}`);
    if (by.length > 1) problems.push(`run by the parts ${by.join(' and ')}: ${f}`);
  }
  for (const f of new Set(data.flatMap((d) => d.files)))
    if (!files.includes(f)) problems.push(`run, and not a test file of the tree: ${f}`);
  if (problems.length) return { line: 'not checked — the parts are not the whole set', problems };
  return checkEdges(new Set(data.flatMap((d) => d.edges)), allow);
}

/** The data of the parts in a folder and in the folders in it. */
export const readParts = (dir: string): PartData[] =>
  fs
    .globSync('**/part-*.json', { cwd: dir })
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as PartData);

if (import.meta.main) {
  const files = testFiles();
  const data = readParts(path.resolve(process.argv[2] ?? 'test-results/parts'));
  const { line, problems } = checkSuite(
    PARTS.map((p) => p.name),
    files,
    data,
    listed(),
  );
  for (const d of data) console.log(`part ${d.part}: ${d.files.length} test files, ${d.edges.length} life edges`);
  console.log(`life edges: ${line}`);
  if (problems.length) {
    console.log(`the parts of the tests together (test/suite.mts):\n${problems.map((p) => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`suite: ok — ${files.length} test files, each run once`);
}
