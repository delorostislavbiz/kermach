# Contributing

Before the first build on a machine: `pnpm run check:env` says what is missing and how to get it.

## Dependencies

- **`@types/node` follows the Node major inside the pinned Electron.** Electron 45 has Node 24 inside, and CI runs
  `node-version: 24`, so the types are `^24`. Types of a newer major describe APIs the runtime does not have: the
  compiler would pass a call that fails at run time. The types rise only together with an Electron upgrade that
  brings a new Node major (`docs/answers-03-channel.md` §1).
- A new minor or major of Electron, node-pty, xterm or Effect, and a new major of pnpm or TypeScript, goes in after the
  owner agrees. A patch may go in with green gates.
- A dependency that is bundled into the shipped daemon is listed in `THIRD-PARTY-NOTICES.txt` with its version.

## The working tree and the tests

On 06.12.2026 a one-off script rewrote `test/golden/harness.ts` by text replacement, and the same command ran the
tests. Two lines were lost, the scenarios went to the pipe of the developer's own app and stopped its daemon four
times (`docs/migration-03-report.md` §30.5). The shared guard (`test/guard.cjs`) now refuses such a run, and the
habit stays as well (`docs/answers-03-r30-2.md` §5):

- A change to `test/golden/harness.ts`, `test/guard.cjs` or any runner (`test/golden/ported.cjs`, `test/smoke/*`,
  `scripts/perf-*.cjs`, `scripts/warm-race.cjs`, `scripts/mutate.cjs`, `build/smoke-install.cjs`) is made as a normal
  edit, not by a script that replaces text.
- Read its `git diff` before the first run.
- Never patch a tracked file and run a suite in one command.
- A full run is made on the CI runner. On a machine where the stable app is in use, only the scenario files a change
  touches.
- A dev run of this tree names its channel (D-012). `pnpm start` (`scripts/start.cjs`) names `next` and gives it a
  sandbox: the data folder `.sandbox/data` and a pipe of its own. Stable is named by hand only:
  `KERMACH_CHANNEL=stable pnpm start`, on the stable data folder and pipe. A bare `electron .` names nothing and still
  refuses to start.

### Before a push

The least that is run before every push (`docs/answers-03-r30-3.md` §3). None of it starts a daemon or opens a pipe:

```
pnpm run typecheck
pnpm run check
pnpm exec vp test run test/unit test/domain
```

`vp test run` with no path also runs `test/golden/scenarios`, which start daemons: on a machine where the stable app
is in use that is left to CI. Two red runs of CI on 07.12.2026 came from running `test/unit` alone (report §30.17).

### The parts of the tests in CI

`pnpm run test` runs every test file and checks the life edges. CI runs the same files in parts (`test/parts.cjs`), so
that no job is much longer than the others: the quick ones in the job `static`, the ones that start git, a shell, the
`kermach` command or a daemon in the three jobs `tests`. The job `suite` (`test/suite.mts`) then checks that every file
ran once, and the life edges over all the parts.

- A new test file under `test/unit`, `test/domain` or `test/main-domain` that starts no program needs nothing: it runs
  in `static`. One under `test/golden/scenarios` runs in part 1.
- A new test file that starts a program is named in `test/parts.cjs`, in the part with the least time. CI is red until
  it is. The check sees only a file that loads `child_process` itself: one that starts a program through other code runs in
  `static` until it is named.
- A test file in a new folder is red too, until a part of `test/parts.cjs` takes the folder.
- `node test/parts.cjs <part>` runs one part by hand. Part 1 starts daemons, like `test/golden/scenarios`.

## Pull requests of the executor

A standing rule of the owners, 12.12.2026:

- The executor merges the pull requests it opens and cleans up after them. For each one: wait for the required checks
  (`gh pr checks <n> --watch --required`); when they are green, `gh pr merge <n> --merge --delete-branch`.
- Never `--admin` or any other bypass, never squash or rebase, never a force push. A red check is fixed or reported,
  not merged around.
- Tags, publishing a release, changes of runtime dependencies and the soak target stay the owners'.
- While the draft of a stable release is out (now 1.1.0), only documents and fixes are merged.
- A pull request of someone else (for example the owner's dependency updates) is theirs to merge, not the executor's.

## Comments

A rule of the owners, 12.12.2026. It replaces "existing Russian comments are moved verbatim" (plan 02, the maintainer's
answer §5 of 30.11; plan 03 §1).

- **Every code comment in the repository is English.** Not in scope, decided later with the i18n of the UI: string
  literals (log and journal lines, UI text) and the prompts the app loads (`plugins/**/*.md`). The frozen
  `test/fixtures/legacy-daemon/` stays as it is.
- A comment is read against the code it sits on. True and useful: translated, short. Only restates the code: dropped.
  Out of date or wrong: rewritten to say what the code does now; the code is the truth and is not touched in such a
  change. A mismatch that looks like a bug of the code is listed in the report with file and line, not fixed there.
- Ticket and divergence references (`t1013`, `d427`, `D-0xx`) and dates are kept.
- Not to be changed inside comments: directives (`@ts-check`, `@ts-expect-error`, `@ts-ignore`, `eslint-disable`,
  `oxlint-disable`, `/// <reference>`, `#!` lines) and JSDoc tags with their types (`@param {…} name`, `@returns {…}`,
  `@type {…}`, `@typedef …`); only their prose is translated.
- **The proof of a comment-only pull request:** `node scripts/comment-proof.mjs proof origin/main <area>` — the tokens
  without comments and the list of directives and typed JSDoc tags are the same before and after in every changed file;
  `node scripts/typecheck.cjs` gives the same result per project, the baselines of `main/` and `bin/` included;
  `node scripts/comment-proof.mjs cyrillic <area>` finds no Cyrillic left in the comments of the area; the normal checks
  are green.
