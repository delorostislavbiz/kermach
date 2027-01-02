// The test files in parts, for CI (the jobs `static` and `tests` of .github/workflows/ci.yml).
//
//   node test/parts.cjs <part>
//       checks that every test file is in exactly one part and runs the files of this one; exit 1 otherwise, in every
//       part: a file that no part runs is never skipped silently. The run leaves test-results/parts/part-<part>.json: the
//       files it ran and the life edges they took (test/life-edges.global.ts). test/suite.mts reads those of all the parts.
// By hand the whole set is `pnpm run test`, as before.
//
// A new test file:
//   - it starts nothing: do nothing, its folder puts it into `quick`;
//   - it starts git, a shell, the `kermach` command or another program: name it in the part of `tests` with the least time.
//     The time of each file is in the log of its part.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');

/**
 * `files` are named one by one; `folders` take every file under them that no part names.
 * @typedef {{ name: string, folders: string[], files: string[] }} Part
 */

// Balanced by the means of six green runs of CI up to 02.01.2027; the times of the files are seconds of theirs. A runner does up to
// three files at once, the largest first, so the parts should take about 280 s each (a calculation), and the setup and the build of a
// job 60 s more. No part is shorter than its longest file.
/** @type {Part[]} */
const PARTS = [
  // The job `static`: about 250 s over the files.
  { name: 'quick', folders: ['test/unit/', 'test/domain/', 'test/main-domain/'], files: [] },
  // The job `tests`, a runner for each. The scenarios keep real time, so what fills the machine, like copy-settings, is not beside
  // them. roadmap-check-close takes 221 s, run-untrusted-goes-on 163, roadmap-first-sight 99.
  {
    name: '1',
    folders: ['test/golden/scenarios/'],
    files: [
      'test/main-domain/copy-tab.test.mts',
      'test/main-domain/tab-trust.test.mts',
      'test/unit/roadmap-check-close.test.mts',
      'test/unit/roadmap-check-fields.test.mts',
      'test/unit/roadmap-first-sight.test.mts',
      'test/unit/run-untrusted-goes-on.test.mts',
    ],
  },
  // credits-origin takes 233 s, run-untrusted 163, roadmap-copy 137 and pilot-copies 119 (copies of a project by real git).
  {
    name: '2',
    folders: [],
    files: [
      'test/main-domain/adapters.test.mts',
      'test/main-domain/copy-answer.test.mts',
      'test/main-domain/exec-worker.test.mts',
      'test/main-domain/main-clock.test.mts',
      'test/main-domain/remove-copy-answer.test.mts',
      'test/main-domain/window-prefs-lazy.test.mts',
      'test/unit/bundle.test.mts',
      'test/unit/channel-entry.test.mts',
      'test/unit/channel.test.mts',
      'test/unit/cli.test.mts',
      'test/unit/colour-uses.test.mts',
      'test/unit/copy-stale.test.mts',
      'test/unit/credits-origin.test.mts',
      'test/unit/credits-settings.test.mts',
      'test/unit/infra/hook-files-branches.test.mts',
      'test/unit/infra/hook-files.test.mts',
      'test/unit/main-build.test.mts',
      'test/unit/main-entry.test.mts',
      'test/unit/perf-gate.test.mts',
      'test/unit/perf-term.test.mts',
      'test/unit/pilot-copies.test.mts',
      'test/unit/point-names.test.mts',
      'test/unit/roadmap-copy.test.mts',
      'test/unit/roadmap-find.test.mts',
      'test/unit/roadmap-order.test.mts',
      'test/unit/roadmap-project-key.test.mts',
      'test/unit/roadmap-stall.test.mts',
      'test/unit/run-untrusted.test.mts',
      'test/unit/smoke-legs.test.mts',
      'test/unit/smoke-tab-ends.test.mts',
      'test/unit/test-parts.test.mts',
      'test/unit/update-stop.test.mts',
    ],
  },
  // copy-settings takes 255 s, the longest file of all; roadmap-check-phase 105, roadmap-goal 61, roadmap-check-run and
  // roadmap-check-show 55 each.
  // The tests of `kermach code` start the command, git and the map process, some of them
  // through test/kermach-code.ts or the host of the map: about 95 s over the four files on a laptop. roadmap-tab-moved takes about 10 s,
  // own-temp and programs-by-full-path a few.
  {
    name: '3',
    folders: [],
    files: [
      'test/unit/automations-untrusted.test.mts',
      'test/unit/claude-statusline.test.mts',
      'test/unit/command-untrusted.test.mts',
      'test/unit/copy-settings.test.mts',
      'test/unit/folder-trust.test.mts',
      'test/unit/foreign-folder.test.mts',
      'test/unit/git-trust.test.mts',
      'test/unit/git-untrusted.test.mts',
      'test/unit/record-lines.test.mts',
      'test/unit/kept-text.test.mts',
      'test/unit/own-files.test.mts',
      'test/unit/own-root.test.mts',
      'test/unit/own-temp.test.mts',
      'test/unit/programs-by-full-path.test.mts',
      'test/unit/roadmap-check-phase.test.mts',
      'test/unit/roadmap-check-run.test.mts',
      'test/unit/roadmap-check-show.test.mts',
      'test/unit/roadmap-docs.test.mts',
      'test/unit/roadmap-first-open.test.mts',
      'test/unit/roadmap-goal.test.mts',
      'test/unit/roadmap-grader-letters.test.mts',
      'test/unit/roadmap-words.test.mts',
      'test/unit/silent.test.mts',
      'test/unit/roadmap-code-cli.test.mts',
      'test/unit/roadmap-codemap-rust.test.mts',
      'test/unit/roadmap-codemap-skip.test.mts',
      'test/unit/roadmap-codemap-slow.test.mts',
      'test/unit/roadmap-codemap-web.test.mts',
      'test/unit/roadmap-tab-moved.test.mts',
      'test/unit/credits-price.test.mts',
      'test/unit/written-inside.test.mts',
    ],
  },
];

/** What vitest takes for a test file when the config names nothing (`configDefaults.include`). */
const PATTERN = '**/*.{test,spec}.?(c|m)[jt]s?(x)';

/** Every test file of the tree, from its root, with `/`. @param {string} [root] */
const testFiles = (root = ROOT) =>
  fs
    .globSync(PATTERN, { cwd: root, exclude: (p) => ['node_modules', '.git'].includes(path.basename(p)) })
    .map((f) => f.split(path.sep).join('/'))
    .sort();

// A load of its own at the start of a line: not a type, not the text of a program that a test writes.
const STARTS =
  /^(?:import (?!type\b)[^;]*?from |(?:const|let) [^;=]*= (?:require\(|await import\())['"](?:node:)?child_process['"]/m;

/** Does the text of a test file start programs itself. @param {string} text */
const startsPrograms = (text) => STARTS.test(text);

/** The files of a part. @param {Part} part @param {string[]} files @param {Part[]} parts */
function filesOf(part, files, parts) {
  const named = new Set(parts.flatMap((p) => p.files));
  return files.filter((f) => (named.has(f) ? part.files.includes(f) : part.folders.some((d) => f.startsWith(d))));
}

/**
 * What is wrong with the parts; nothing: each test file runs once.
 * @param {Part[]} parts @param {string[]} files every test file @param {string[]} starting those that start programs
 * @returns {string[]}
 */
function problemsOf(parts, files, starting) {
  const problems = [];
  const held = parts.map((p) => ({ name: p.name, files: filesOf(p, files, parts) }));
  for (const p of held) if (!p.files.length) problems.push(`the part ${p.name} is empty`);
  for (const f of files) {
    const names = held.filter((p) => p.files.includes(f)).map((p) => p.name);
    if (!names.length) problems.push(`in no part: ${f}`);
    if (names.length > 1) problems.push(`in the parts ${names.join(' and ')}: ${f}`);
    if (names.includes('quick') && starting.includes(f))
      problems.push(`starts a program, so name it in a part of the job tests: ${f}`);
  }
  for (const p of parts)
    for (const [i, f] of p.files.entries()) {
      if (!files.includes(f)) problems.push(`the part ${p.name} names a file that is not there: ${f}`);
      if (p.files.indexOf(f) !== i) problems.push(`the part ${p.name} names it twice: ${f}`);
    }
  return problems;
}

module.exports = { PARTS, PATTERN, testFiles, startsPrograms, filesOf, problemsOf };

if (require.main === module) {
  const name = process.argv[2] || '';
  const files = testFiles();
  const starting = files.filter((f) => startsPrograms(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  const problems = problemsOf(PARTS, files, starting);
  const part = PARTS.find((p) => p.name === name);
  if (!part) problems.push(`no part ${name || '(none is named)'}`);
  if (!part || problems.length) {
    console.log(`the parts of the tests (test/parts.cjs) do not match:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  const mine = filesOf(part, files, PARTS);
  console.log(`part ${name}: ${mine.length} of ${files.length} test files`);
  const data = path.join(ROOT, 'test-results', 'parts', `part-${name}.json`);
  fs.rmSync(data, { force: true });
  const from = Date.now();
  const vp = path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');
  const child = spawn(process.execPath, [vp, 'test', 'run', ...mine], {
    cwd: ROOT,
    env: { ...process.env, KERMACH_TEST_PART: name, KERMACH_TEST_PART_DATA: data },
    stdio: 'inherit',
    windowsHide: true,
  });
  child.on('error', (e) => {
    console.error(e);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    const how = code === 0 ? 'ok' : `FAILED (${code ?? signal})`;
    const total = `PART ${name}: ${how}, ${Math.round((Date.now() - from) / 1000)} s, ${mine.length} test files`;
    console.log(total);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${total}\n`);
    process.exit(code === 0 ? 0 : 1);
  });
}
