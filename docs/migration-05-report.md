# Migration 05 — report

The executor's report on `docs/plan-migration-05.md`, a section per step. A Ukrainian copy is `migration-05-report.uk.md`.

## The definition of done (plan §7), as a checklist

Ticked only when checked, with the step that did it. State on 15.12.2026, after S0 and the work before it (#119–#131). No
item is done yet: the pages of 05 are not built. What already exists is written under the item.

- [ ] **Both windows run on Effect UI** from `renderer/dist/`, in stable and in `next`. The legacy pages and their
      scripts are gone; `renderer/plugin-worker.js` stays.
- [ ] **The adapter:**
  - [ ] only `src/adapter/` reads `window.kermach` (a test);
  - [ ] the lift is one helper with its type test;
  - [ ] no write is retried;
  - [ ] `renderer/next/` makes no `sendSync`, apart from those of §2.4, if the numbers kept them.
  - Done before: the bridge's members without fields no longer take `never[]`; `contract/bridge.test-d.ts` pins it (#131).
- [ ] **The preferences:** the four are in main, imported once, followed across windows. The plugins' `localStorage` is
      untouched.
- [ ] **Parity:**
  - [ ] every row of both windows' lists is done with a test named by its id, or dropped by Rostyslav in the
        Ukrainian report;
  - [ ] the inventory's `Test` column is filled in.
  - Done before: the inventory of the two windows is `docs/renderer-inventory.md` (#120).
- [ ] **The island:**
  - [ ] the attach test (red first) is green;
  - [ ] hidden tabs stream;
  - [ ] WebGL is used only on screen;
  - [ ] the X rows are kept.
- [ ] **Plugins:** every built-in window part, the pre-04 fixture and user plugins in the Worker work; the v1 host is
      unchanged.
- [ ] **Security:**
  - [ ] the sender list accepts exactly the app's pages;
  - [ ] every staged page carries its production CSP;
  - [ ] no devtools code is in a build;
  - [ ] the projects window is off `file://`.
  - Done before: the sender check answers only the two legacy pages, `index.html` and `projects.html` (D-032, #129). The
    two new pages are added in the step that brings them.
- [ ] **Text:** the source language is English, `ru.json` exists, and the i18n keys test covers `renderer/next/`.
- [ ] **The gates of §3 are green,** the second driver and the window checks' twins among them. No transcript baseline
      was re-recorded.
  - Held so far: #129 did not re-record a baseline (no line of a transcript changed).
- [ ] **Perf:**
  - [ ] the A/B is within +10 % for both windows on every row;
  - [ ] the main-start rule held on every pull request that touched the start;
    - **Pending, due before S5:** the main-start measure against a fresh 1.1.1, the setting at `legacy`, with the D-031
      method (two sittings, alternated blocks, a quiet wait, 18 a side, pooled). It covers #143 (the page choice and the
      new handlers), the move of `link:has` into `main/ipc/links.ts` (#147, one more module at the start) and the first
      read's handler (S4 part 4). It runs once S4 part 4 is merged. The interim sittings on #143 are in the S4 section.
  - [ ] the flip builds' numbers against 1.1.1 are reported;
  - [ ] the memory hour passed.
  - Done before: the terminal measure on the legacy page and its first numbers (S1, #130; below). The A/B waits for S4.
- [ ] **Releases:** both flips are published, and the removals are published.
- [ ] **Docs:** the report (English and Ukrainian), ADR 0009, `architecture.md`, the register, the inventory and
      `for-context.md`.
  - Done: this report and its Ukrainian copy, the register opened at D-032 (S0); the inventory (#120); `for-context.md`
    pulled on 15.12 (#119). Missing: ADR 0009 and `architecture.md`.

## Before S0 (15.12.2026)

The work that the plan's §0 and the «Before S0» list of §5 name. All of it is on `main`.

- **#119, `docs/for-context.md` pulled on 15.12** (answers-05-outline §6 (1)). `effect` 7e44af16a1 → a6b739c299,
  `@effect/tsgo` 99d3616e → ec086cd0, website 9e7f3901 → 152716fb. `docs-effect` and `effectcn` are unchanged, and
  `opencode` stays at 0038c6b861. The lockfile bundles effect 4.2.1.
- **#120, the inventory of the renderer** (`docs/renderer-inventory.md`): the two windows, read-only, a snapshot of main
  at 9d5852f. It is the source of the parity lists. No code changed.
- **#121, #122, #124, #125, the spikes** (`docs/migration-05-spikes.md`): the CSP and adapter spike (#121), what its first
  version left out (#122), the spike's commit (#124) and the workbench of answers-05 §3.13 (#125). The code of the
  spikes is on the branch `m05/spike-csp-adapter`, commit `b376ed1`. The branch is **not merged** and must not be: it
  is a probe, not a product.
- **#128, the `@effect/tsgo` exclude is gone** (answers-05-spikes §4 (3)). The owners allowed it after 14.12, 13:00 UTC.
  `@effect/tsgo` 0.78.0 is older than the minimum release age now, and `pnpm install --lockfile-only --frozen-lockfile`
  passes the supply-chain policies without the block. The lockfile is unchanged.
- **#129, the sender check is narrowed (D-032)** (answers-05-spikes §1.1). `main/sender.ts` `allowed` answers the main
  frame of only `renderer/index.html` and `renderer/projects.html`. Any other file of `renderer/` is refused. The row is
  in `docs/divergence-register.md`. The test is `test/main-domain/sender-check.test.mts`, red first on `origin/main`.
- **#131, the bridge's `never[]`** (answers-05-spikes §2, §4 item 2).
  - Cause: the table of `contract/bridge.ts` ends with `satisfies Record<string, Entry | …>`. That expected type reached
    the calls `invoke`, `send` and `on`, and TypeScript took `F` from it: `fields?: ReadonlyArray<string>`. So a member
    without `fields` got `readonly string[]`, `ArgsOf` took the `FieldArgs` branch, and the member became
    `(...a: never[])`. `satisfies KermachBridge` in `main/preload.ts` then accepted any argument list for such members.
  - Fix: the helpers take `F` from their argument only, as `FieldsOf<NoInfer<F>>`. The bodies are unchanged.
  - Test: `contract/bridge.test-d.ts`, in the contract project of `pnpm typecheck`: six `@ts-expect-error` and five exact
    parameter checks. On `main` before the fix: 6 × TS2578 and 5 × TS2345. After: 0.
  - No behaviour change: `vp pack` before and after gave the same 111 built files, `dist/main/preload.cjs` included.

## S0. Housekeeping (15.12.2026)

- **`package.json` 1.3.0.** The version is read from `package.json` alone: nothing else in the repository holds the
  number `1.2.0` as the program's version (the other hits are `node-pty` 1.2.0-beta.19 and the comments of
  `scripts/perf-reboot.cjs`, which names the 04 build it measures). The release check compares the tag with
  `package.json`. 1.3.0 also ships items 21–22 (plan §6).
- **The register is open for 05 at D-032** (`docs/divergence-register.md`): a section «Migration 05» with D-032 as its
  first row. D-032 was written by #129; the next entry of 05 is D-033. From here "legacy" for the renderer and for the
  sender check is the program of 1.2.0.
- **This report** and its Ukrainian copy, with §7 of the plan as the checklist.
- **`effect` on npm:** `npm view effect version` gives **4.2.1** on 15.12.2026, the version of the lockfile. No upgrade
  is asked for. If 4.2.2 or later is published, it goes to the owners as a question (answers §5.3).

## S1. The terminal measure, on the legacy page (15.12.2026, #130)

A script that measures the terminal in the built app's project window, so S6 and S9 can run it as an A/B. No product code
changed. Scripts: `scripts/perf-term.cjs` (the driver; `--ui legacy|next`, `next` is refused until S4),
`perf-term-main.cjs` (the Electron entry), `perf-term-pour.cjs` (the test program of a pour tab) and
`perf-term-sum.cjs` (the summary).

First numbers, 15.12.2026, 16:40–16:50, `9d5852f`, the legacy page. The plan was fixed before the run: 2 blocks of 5
rounds, with a quiet wait before each (60 s mean CPU < 15 %, AvailableMBytes > 9000). All 30 starts exited 0, 400 of 400
keys were drawn, and 60 of 60 pours were whole.

| Measure | Median [range] | n |
|---|---|---|
| echo: key → drawn by xterm, median of the start medians | 3.06 ms [2.67..3.90] | 10 starts |
| echo, all keys | 3.22 ms [2.14..20.29] | 400 keys |
| — onData → write of the echo (main → daemon → pty → page) | 1.1 ms | 10 |
| — write → parsed | 0.1 ms | 10 |
| — parsed → drawn | 0.8 ms | 10 |
| one tab, 4 MB: start mark → parsed | 177.5 ms [154.5..337] | 30 |
| — throughput | 22.5 MB/s | 30 |
| — CPU a pour: renderer / main / GPU | 210 / 374 / 89 ms | 30 |
| three tabs, 12 MB together: start mark → all parsed | 504 ms [452.8..864.9] | 30 |
| — throughput, all tabs | 23.8 MB/s | 30 |
| — CPU a pour: renderer / main / GPU | 586.5 / 842.5 / 104.5 ms | 30 |

What these numbers do not say:
- **The two blocks differ by more than 10 %** on some rows: the echo 3.33 and 2.83 ms, three tabs 475 and 541.5 ms. So the
  A/B of S6 and S9 needs more blocks a side, alternated, before the +10 % limit says anything.
- **MB/s measures mostly the pty and the daemon.** The source alone hands 4 MB over in 135 ms, against 177 ms to parsed.
  The cost of the page is nearer the renderer's CPU per MB: 52.5 ms.
- **The windows are offscreen** (60 frames a second). A plain hidden window gives `requestAnimationFrame` at 1 Hz, and
  xterm then draws once a second. So the numbers are not the app on a screen: the device pixel ratio is 1 against 1.104.
  Both sides of a later A/B meet the same conditions.

The machine: HP OMEN 17, i9-11900H, 32 GB, on AC. Node 24.23.0, Electron 45.7.0. The owner's Kermach ran beside it. The raw
rows and the machine log are in `D:\AI-PROJECTS\Kermach\term-measure-proof\sit\`.

## §2 of answers-05-s2: typed answers (15.12.2026)

`Handlers<G>` (`main/ipc/adapter.ts`) now types each handler's return value as `AnswerOf<tag> | Promise<AnswerOf<tag>>`
(`HandlerOf<K>`), and `part()` takes the same type. The arguments stay `any[]`. The type test
`test/main-domain/ipc-answers.test-d.ts` holds four handlers with a wrong answer under `@ts-expect-error`. It sits in
`test/main-domain`, not in `main/`, so the build of `dist/main` does not get one more file.

**The count.** On `275def9` with the new type, `tsc` found **11 errors**: 10 handlers and 1 cast inside the adapter. The
typecheck shows the first mismatch of each call only, so it ran again after the fixes. One more error came up, from my
own edit: the narrower type of `update:download` met the type of `main/update-net.ts` (`main/update.ts:388`), so that
type changed too. No handler showed a second mismatch.

| # | Channel | Where (`275def9`) | What main answers | What the schema said | Verdict | The fix |
|---|---|---|---|---|---|---|
| 1 | `projects:rail` | `main/app.ts:334` (`:337`) | `{ projects: [] }` without `current` before the list is loaded | `current: String`, required | schema wrong: the page reads `r.current \|\| p.id` | `current` optional |
| 2 | `project:info` | `main/project-window.ts:68` (`:71`) | `null` for a window without a project | the object or `{ error }` | schema wrong: the page does `if (!p) return` | `NullOr` |
| 3 | `term:ctxDefault` | `main/ipc/terminals.ts:88` | `{ value }`, a number or a string (`claudeCtxDefault`) | `value: String` | schema wrong: the page waits for a number (`typeof def.value === 'number'`) | `String \| Num` |
| 4 | `agents:list` | `main/ipc/agents.ts:16` | the rows of `agents.list()` | those rows | main's type was wider: `listAsync(): Promise<unknown[]>` | the interface returns `ReturnType<typeof list>` |
| 5 | `term:restart` | `main/ipc/terminals.ts:92` | `{ error: notices.get(id) }` under `notices.has(id)` (`main/terminals/handlers.ts:621`) | `{ error: String }` | main's type was wider: `Map.get` gives `string \| undefined` | `notices.get(id)!` |
| 6 | `term:paste` | `main/ipc/terminals.ts:121` | `true` or `false`, also from the early-input queue | `Boolean` | main's type was wider: `new Promise` without a type | `new Promise<boolean>` |
| 7 | `term:image` | `main/ipc/terminals.ts:125` | `{ url }` or `{ missing: true }` (`main/claude-images.ts`) | the union of the two and `{ error }` | main's type was wider: `Image` had two optional fields | `Image` is a union |
| 8 | `projects:setGroup` | `main/projects-window.ts:616` | `{ error }` or `{ ok: true }` | `orError(Ok)` | main's type was wider: the inferred type of `projects.setGroup` kept `'error' in r` from narrowing | a return type on `setGroup` |
| 9 | `update:download` | `main/update.ts:526` | `{ ok: true }` or `{ error }` | `orError(Ok)` | main's type was wider: `{ ok?, error? }` | `DownloadDone` in `main/update-net.ts` |
| 10 | `update:install` | `main/update.ts:557` | the same | the same | the same | the same |
| 11 | — | `main/ipc/adapter.ts:227` | the cast `{ [tag]: fn } as Handlers<G>` in `part()` | — | the adapter's own | `as unknown as` |

The owners' instruction named two verdicts: "schema wrong" and "looks like a bug". Rows 4–10 are a third kind. The wire
is right and fits the schema, but main declared a wider type than it sends. They were fixed with type-only edits, without
changing the code that runs. No row looks like a bug. Rows 1–3 and `removeCopy` answer the same on the tag `v1.2.0`
(`main/app.ts:337`, `main/project-window.ts:71`, `main/terminals/conversations.ts:70`, `main/projects-window.ts:400`).

**`projects:removeCopy` is not in the count.** Its schema said `dirty: Boolean`, and the handler answers
`{ error, dirty: string[] }`. The typecheck did not see it. TypeScript infers the handler's answer as
`{ error: string } | { ok … }`: the member `{ error, dirty }` is a subtype of `{ error: string }` from `sender.refused()`
and is absorbed into it. So `dirty` became `Schema.Array(Schema.String)` by the owners' word. The unit test
`test/main-domain/remove-copy-answer.test.mts` calls the real handler of the build. It uses a git repository and a
copy in `%TEMP%`, with Electron and `ipcMain` stood in. The answer is `{ error, dirty: ['?? note.txt'] }`, the lines of
`git status` as they are. The test decodes that answer with the contract's schema.

**What the type does not check (not fixed, for the owners):**
- **An error member with more fields** is absorbed the same way when the handler also returns `sender.refused()`. Only a
  test of the answer catches it. Candidates, by the error shapes of main-design §1.3: `projects:create` (`{ field?, error }`), `link:has`,
  `plugin:call` (`{ error, mainOff }`). Recommendation: a unit test of the answer for each, as for `removeCopy`.
- **`any` inside an answer.** A field that comes from the daemon or from `data as any` passes as `any`. The probe below
  found only the answers that are `any` as a whole.
- **10 handlers answer `any`**, so their answer is not checked: `codexHook:status`, `codexHook:recheck`
  (`main/ipc/terminals.ts:98, 101`), `plugin:call` (`main/plugin-bridge.ts:395`), `pluginWin:look`
  (`main/plugin-windows.ts:47`), `projects:enableHistory` (`main/projects-window.ts:453`), `settings:set`,
  `settings:version`, `settings:look`, `settings:schemes`, `settings:dict` (`main/settings.ts:844–894`). A temporary
  probe found them: it refused a handler whose awaited answer is `any`. Recommendation: type them in their own pull
  request; it touches the modules behind them, not the schemas.
- **Extra keys.** `project:info` and the rows of `projects:rail` also carry `image`, and the page reads it
  (`renderer/project-page.js:37`). The schemas have no `image`. A type does not refuse an extra key. Recommendation: add
  `image` as an optional string to both schemas.
- **JavaScript.** `browser:picked` (`plugins/browser/main.js:787`) is registered from JavaScript, so the type does not
  reach it. It is a send, and a send answers nothing.

**The build.** `dist/main/*.js` are byte for byte the same as on `275def9`. Only `dist/contract-main.cjs` changed: the
four schemas. The other edits are types and are erased. One comment would have moved into `dist/main/update.js`, so the
type alias stands above it.

**Proof** (`D:\AI-PROJECTS\Kermach\typed-answers-proof\`):
- `red-on-origin-main.txt`: the type test on `275def9` without the type change. Four unused `@ts-expect-error`, exit 1.
- `errors-full.txt`: the 11 errors with their messages. `any-probe.txt`: the 10 channels that answer `any`.
- `green-typecheck.txt`: `pnpm typecheck` after the fixes, 0 errors in every project.
- `unit-red-old-schema.txt`: the unit test with the contract of `275def9`, red (`Expected boolean at ["dirty"]`).
  `unit-green.txt`: the same test after the fix.
- `unit-related.txt`: 15 test files of the contract, the adapter, the bridge, the transcripts and the build, 110 of 110.
- `unit-guards.txt`: `test/main-domain` and the guards (hygiene, leftovers, layers, runtime, quarantine, i18n keys),
  210 of 210. `unit-all.txt`: `vp test run`, 1829 passed, 9 skipped, 0 failed.
- `dist-before.sha256`, `dist-after.sha256`, `dist-diff.txt`: the build before and after.

The Effect hygiene list (`scripts/check-effect-hygiene.cjs`) keys its exceptions by the text of the line. The line of the
download's promise in `main/update-net.ts` now names `DownloadDone`, so its key names it too. The exception and its
reason are the same.

The replay of the transcripts (`pnpm test:transcripts`) starts Electron, so it was not run here; the job `transcripts`
of `.github/workflows/ci.yml` runs it. The three schemas of rows 1–3 only widen, so an answer that fit before still fits.
`contract-baselines.test.mts` decodes every recorded answer with the new schemas: green.

### The owners' answers to «What the type does not check» (15.12.2026)

The owners answered the four items as recommended, scoped to what 05's pages read. All of it is in one pull request:

1. **Error members with more fields: a unit test of the real answer**, decoded with the contract (unknown keys an
   error).
   - `projects:create`: `{ field: 'name', error }` for an empty name and `{ field: 'dir', error }` for a folder that has
     files (`test/main-domain/page-answers.test.mts`). Both fit the contract as it was.
   - `link:has`: its handler was registered inside `start()` of `main/app.ts`, with `linkPath`, and `start()` starts
     the whole program. So the handler and `linkPath` moved to `main/ipc/links.ts`, line for line, in a commit of their
     own. The only changed line is `const linkPath` → `export const linkPath`. `main/app.ts` registers `link:has` at the
     same place (`serveLinks({ fs })`) and imports `linkPath` for `link:open`, `link:project` and `link:terminal`.
     `links.ts` takes `node:fs` from `main/app.ts`, because a new module takes no `fs` of its own
     (`test/unit/main-node-debt.ts`). No behaviour changes, so there is no D-entry.
     `test/main-domain/link-answers.test.mts` calls the real handler: `{ has, dir }` for a folder, a file and a missing
     path, `{ has: false, error }` for a name that ends with a dot and for a relative path from a window without a
     project. The baselines held only `{ has: false }` and the refusal. Every form fits the contract as it was, so this
     test is green from the start: there was no schema to fix.
   - `plugin:call` stays raw.
2. **The handlers that answered `any` and that the new pages read are typed.** Each edit is a type only:
   - `settings:version`: `require('../package.json')` read as `{ version: string }`.
   - `settings:dict`: `require('./i18n')` read as the module's own type, so the answer is `{ lang, dict } | null`.
   - `settings:schemes`: a return type on `schemes()`.
   - `settings:look`: return types on `look()`, `uiThemes.palette()` and `uiThemes.termius()`. **The schema was wrong:**
     Termius Dark with a Themes scheme answers without `list` (`main/ui-themes.ts`, `termius`; the same on `v1.2.0`), so
     `Look.list` is optional now. No page reads `list`: not `renderer/theme.js`, not `renderer/next/`, not the plugins'
     windows. The last branch of `look()`, the bare scheme without `ui` and `vars`, is not reached, because `cur.ui` is
     always one of `uiThemes.UIS` (`clean()`). That branch is typed with a cast, and the comment of `LookAnswer` says why.
   - `settings:set`: `require('./telegram')` read as the module's own type. The settings and the Telegram state fit.
   - `codexHook:status`, `codexHook:recheck`: `state.codexCheck` is `CodexCheck | null`, a copy in `main/codex-hook.ts`
     of `CodexHookCheck` of `daemon/next/infra/HookFiles.ts`. The value comes from the daemon as `any`, so this type is
     a statement, not a check.
   - `projects:enableHistory`: `require('../plugins/git/enable')` read as the module's type, from its JSDoc.

   A value read from a file (`themes.json`, `settings.json`) or from the daemon is not checked by a type. So
   `page-answers.test.mts` decodes the real answers with the contract: `settings:version`, `settings:dict`,
   `settings:schemes`, `settings:look` (Termius Dark with the built-in scheme `github-dark-default`, a theme of the
   program, Termius Dark without a scheme) and `settings:set` (a patch and a `telegramOp`).
   After the edits the probe finds one handler that answers `any`: `plugin:call`, which stays `Unknown`.
   `pluginWin:look` answers `look()` of the settings, so the same edit types it.
3. **`image`** is an optional string in `project:info` and in the row of `projects:rail`. It is `Schema.optional`, not
   `Schema.optionalKey`: when the project has no picture, the key is there with `undefined`.

The test of `removeCopy` uses the same stand as the new test now, `test/main-domain/projects-window-harness.ts`.

**Open, seen on the way (not fixed):**
- `Project` of `contract/shapes.ts` (the projects of `projects:list` and others) has no `image`, though main sends it, as in
  `project:info` and the rail row. The new pages do not read it yet; when they do, `Project` needs `image` as an
  optional string too.
- The comments of `LangDict` (`contract/shapes.ts:20`) and of `settings:dict` (`contract/ipc/settings.ts:41`) say «null
  for Russian, the source language». The answer is still `null` for Russian, on purpose until S10 (`main/i18n.ts:9`), but
  since S3 the source language is English, so «the source language» is stale.

**After 05.** `pluginWin:look` goes with the plugins' windows (docs/answers-05-outline.md §5). Its answer is typed now
through `look()`; its schema and its readers are looked at again when the plugins' windows are rebuilt.

**The build.** Three files of `dist/` differ from `64593e0`:
- `dist/contract-main.cjs`: `Look` and the two `image` fields;
- `dist/main/app.js` and the new `dist/main/ipc/links.js`: the move of `link:has` and `linkPath`.

Every other file of `dist/main` is byte for byte the same: there only types changed. The bundle of the new pages
(`renderer/dist`) is the same too: it does not import the contract.

**How the commits are kept.** The owners asked to merge with a merge commit, not squash, and to keep the red-first test
in a commit of its own, apart from the fix. In this pull request the move of `link:has` and its test are two separate
commits. The first commit (`b79d448`) was pushed before that word came, and it holds the tests and the fixes of items
2 and 3 together. Splitting it now would need a force push, and force pushes are not used. Its red run is in the proof
instead (`unit-red-old-contract.txt`).

**Proof** (`D:\AI-PROJECTS\Kermach\typed-answers-proof\p2\`):
- `unit-red-old-contract.txt`: `page-answers.test.mts` with the contract of `64593e0`. 3 of 11 are red: the look of
  Termius Dark with a scheme (`list`) and the two `image` tests. `unit-green.txt`: both answer tests after the edits.
- `any-probe-after.txt`: the handlers that still answer `any`, only `plugin:call`.
- `link-green.txt`: `link-answers.test.mts`, 6 of 6.
- `green-typecheck.txt`: `pnpm typecheck`, 0 errors in every project. `unit-all.txt`: `vp test run` after the move,
  1869 passed, 9 skipped, 0 failed.
- `dist-diff-links.txt`: the build of `64593e0` against this branch: `contract-main.cjs`, `main/app.js`, the new
  `main/ipc/links.js`. `renderer-before.sha256`, `renderer-after.sha256`: the bundle of the new pages, the same.
- `dist-before.sha256`, `dist-after.sha256`, `dist-diff.txt`: the build before and after.

## S3. English as the source language (15.12.2026)

Plan S3 and answers §3.11. The code of `main/` and `plugins/` gets English texts; the Russian texts move to
`plugins/translate/ru.json`. Two pull requests: `main/` (#140) first, `plugins/` second.

**What the work found before it changed anything** (inventory in `D:\AI-PROJECTS\Kermach\s3-english-proof\`,
`inventory-before.txt`, one line per file):
- A text of the program reaches a person in two ways: through the dictionary (`i18n.t('key', 'text', {vars})`, the text in
  the call is the fallback), or as a bare string (an error answer, a throw, a journal line).
- **Page-side code cannot be converted in S3.** The pages (`window.js`, `page.js`, `side.js`, `editor.js` of the plugins,
  and the legacy pages) ask `settings:dict` for the dictionary, and the baselines pin that answer as `null` for Russian.
  With English in the page code a Russian user would see English unless `settings:dict` returned `ru.json`, and that moves
  a baseline line. So the page-side files are listed for S10 (2740 of the 3625 dictionary pieces of both folders).
- **`record.cjs` pins one kind of string:** the hash of the code of each `eval` worker. The two of them,
  `WORKER` (`main/hang-watch.ts`) and `EXEC_THREAD` (`main/processes.ts`), are untouched.
- The recorded plugins answer carries `lang` of `plugin.json` (the names «Українська», «Deutsch» are in six baselines).
  So `ru` is **not** added to it; `ru.json` is read by `main/i18n.ts` directly.

**What was changed (`main/`):**
- **218 calls in 20 files** now carry the English text: the Russian text of the call is replaced by the text of `en.json`
  for the same key (one of the calls is a plural form, `tray.status`). The 194 keys and today's Russian texts are in
  `plugins/translate/ru.json`, byte for byte.
- **`main/i18n.ts`:** `t(key, en, vars)` and `n(key, n, en, vars)`. Russian (an empty `lang`, or `ru`) reads `ru.json` of the
  translate plugin directly, once, whether or not the translate plugin is switched on: Russian does not depend on a
  plugin, as before. `dict()`, the answer of `settings:dict`, stays `null` for Russian.
- **One journal line:** «язык: словарь … не прочитан (…), тексты по-русски» now ends «тексты из кода» (the texts of the
  code are English). No test or baseline holds it.
- **Tests:** `test/unit/i18n-ru.test.mts` is new (ru.json against en.json: keys, shape, placeholders; no process-side call
  keeps a Russian text; the Russian reading of `i18n.ts`). Three unit tests had a double of `i18n.t` that returned the
  call's text, which was Russian; the double now reads `ru.json` through `test/unit/ru-texts.mts`. No expectation changed.

**What was changed (`plugins/`, the second pull request):**
- **647 calls in 16 files** of the plugins' main side (automations, browser, credits, git, history, limits, markdown, roadmap,
  tasks) carry the English text. 581 new keys in `ru.json`; with `main/` it holds 773 keys (two keys are used on both sides
  with the same text). One call is a plural form (`browser.off.detail`): its three forms are English now and the Russian
  forms are in `ru.json`.
- **`plugins/automations/lang.js`,** the second engine, used by the CLI and by the `--automation` child that the Task
  Scheduler starts: an empty language is Russian and reads `ru.json` like any other dictionary. The store's Russian
  translator (`RU` in `store.js`) reads it at its first text, not at load.
- Together with `main/`: **865 calls, 773 keys.**

**The proof that nothing moves under `--lang ru`:**
- `D:\AI-PROJECTS\Kermach\s3-english-proof\verify-table-all.tsv`: one row per converted call, with the check «the old literal is
  `ru.json[key]`, the new literal is `en.json[key]`». Every row is OK (two rows are flagged by the script only because `en.json` itself holds the file name
  `задание.md`; both were read by eye).
- The transcripts (`node test/transcripts/replay.cjs`): all eight sessions green, no baseline re-recorded.
- The ported golden checks (`node test/golden/ported.cjs`): 21 of 21.
- The unit suite (`vp test run`), the keys test (`i18n-keys.test.mts`), the typecheck.

**What stays (not converted), with the reason:**
- **Page-side texts stay Russian: about 1400 dictionary calls in 16 files** (`plugins/*/window.js`, `page.js`, `side.js`,
  `editor.js`; 1376 of them counted with a dotted key, the legacy pages of `renderer/` come on top). They run in the
  page, which gets its dictionary from `settings:dict`, and the baselines pin that answer as `null` under `--lang ru`.
  With English in the code they would show English to a Russian user. Converting them needs `settings:dict` to answer
  with `ru.json`, which moves a baseline line. See «For the owners' decision», item 1.
- **Journal lines** (703 in `main/`, 1275 in `plugins/`): the journals stay Russian through 05 (answers-04-s3 §3), and the
  oracle matches them.
- **Bare strings in `main/`, by reason** (list, one line per piece: `D:\AI-PROJECTS\Kermach\s3-english-proof\raw-strings-main.tsv`):
  703 journal lines; 45 throws; 211 pieces whose text a test or a baseline holds; 338 fragments and answers with no
  text in `en.json` that nothing pins; 1 eval worker (`WORKER`). `plugins/` has 3615 and 433 more by the same kinds.
- **Bare strings with no text in `en.json`:** error
  answers like «нет связи с демоном», texts for agents, file names. Each needs an English text and a Ukrainian one, and
  many are matched by golden checks or by the transcripts. They are the next scripted pass if the owners want it, not part of this one.
- **`WORKER` and `EXEC_THREAD`** (pinned by hash).


## Install smoke with --pages=next (15.12.2026)

The owners' word: the install smoke starts the installed app with `--pages=next` and checks that both pages load, before S5 flips
the default in channel next. Step 3c2 of `build/smoke-install.cjs` runs `test/smoke/installed-pages.cjs` on the installed
`Kermach.exe` (own data folder and pipe, no window shown, the app stopped by its PID tree and everything left under the install
folder). The exe is not patched: it is started with `--inspect-brk`, and the probe runs a preamble in main (hidden windows, console
lines kept) and then asks both pages what `test/smoke/pages-next.cjs` asks of the tree (address, production CSP once, no CSP
violation, `theme.css`, `data-ready`, a bridge call answered, a clean `main.log`).

- **Proven locally, not on a runner.** The installer cannot be built here (no NSIS) and the full smoke writes the user's
  uninstall record and shortcuts, so it was not run. The probe was run on the staged layout (`node build/stage.mts --stage-only`,
  copied into a temp folder as the installer lays it out, with `Kermach.exe`): 19 ok on the complete layout; red on a layout
  without `renderer/dist` (9 FAIL) and on a page with a changed CSP (1 FAIL).
- **Proven on real installers.** #146 touched `build/`, so its merge `a6c28a5` ran `release-win` (run 49664750645,
  channel next) and `release-stable` (run 49664750668, stable), both green with «INSTALL SMOKE: ok». Step 3c2 in both,
  from the log of 49664750645 (the stable run prints the same rows):
  ```
  ok   the new pages: built, each with its CSP, no sources, no devtools
      ok   the installed exe opens the inspector of main (--inspect-brk)
      ok   the project window loads dist/project.html from the scheme — kermach-app://app/renderer/dist/project.html
      ok   the projects window loads dist/projects.html from the scheme — kermach-app://app/renderer/dist/projects.html, kermach-app://app/renderer/dist/project.html
      ok   project.html: mounted, data-ready set, the body visible
      ok   project.html: the bridge answers (the sender check, D-033)
      ok   project.html: no CSP violation in its console
      ok   projects.html: mounted, data-ready set, the body visible
      ok   projects.html: the bridge answers (the sender check, D-033)
      ok   projects.html: no CSP violation in its console
      ok   no window is visible
      ok   no error dialogs
      ok   main.log: no «схема: не отдан», no refusal of a new page
      ok   installed --pages=next: both new pages load (projects window, project window) — exit 0
  ok   installed --pages=next: no process of the install left
  ```
  No `workflow_dispatch` was needed.

- **#135, #137–#143 were squash-merged.** Plan §1 (1) asks for `--merge --delete-branch`; the executor's briefs said
  `--squash` by mistake. The content on `main` is the same; what is lost is the separate red-first commit in the history
  of #138 and #141–#143 (their branches still hold it until deleted). From the owners' word of 15.12 on, every pull
  request is merged with `--merge --delete-branch`, and the red-first commit stays apart from the fix.

## CI on `main`

- **15.12, the hang of #97 in the legacy suite.** The merge of #131 (`3e13882`, run 49609386464) failed `golden`: its
  part `ported (legacy)` (job 152774523936) hit the 20-minute job cap in «Ported checks on the frozen legacy daemon».
  The 15-minute step limit did not fire. The job log was not uploaded (`BlobNotFound`), so the check the watcher names
  is unknown. #131 changed types only, and the next push (#132, `8087674`) is green on every job. Comment on #97:
  https://github.com/delorostislavbiz/kermach/issues/97#issuecomment-7746043492.

## Smoke flakes (not quarantined)

- **#144, the Tasks window's listeners check** (`test/smoke/listeners.cjs`): «nothing grows with the window closed —
  MainRuntime fibers live 0 → 1», twice in local runs during S4 (the branches of #141 and #143), green in the next four
  runs. Not seen in CI yet. Not quarantined, as the owners said (15.12).

## For the owners' decision

1. **Answered (15.12): (a), split in two.**
   - The plugins' window parts that run in the app's pages: in S10, with the new pages' i18n.
   - The plugins' own windows (`page.js`, `side.js`, `editor.js` of automations, tasks, dashboard and the snapshot
     editor): after 05, with those windows (plan §8).
   - The journal line that S3 changed in `main/i18n.ts` («тексты по-русски» → «тексты из кода») is D-035.

   The question as it was asked:

   **The page-side texts of the plugins (S3 left them Russian): when to turn them into English?**
   - (a) **Recommended: in S10, with `renderer/i18n.js`.** One change then makes `settings:dict` answer with `ru.json`, the
     pages carry English, and the baseline line moves once, as a D-entry with a test red first. Until then nothing breaks:
     the plugins' own windows are not in 05,; the first new pages (S5) do not need them.
   - (b) Earlier, when the new pages start to load plugin windows (S7–S8). Then `settings:dict` changes in the middle of
     05, and every transcript and golden that reads it moves with the pages that are still legacy.
   - It takes the owners' word because it is a baseline change either way.
