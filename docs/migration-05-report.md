# Migration 05 — report

The executor's report on `docs/plan-migration-05.md`, a section per step. A Ukrainian copy is `migration-05-report.uk.md`.

## The definition of done (plan §7), as a checklist

Ticked only when checked, with the step that did it. State on 26.12.2026, at the close of S9: 1.3.0 is published, and
both windows open on their new pages in stable too (see «S9»). The parts ticked are held by a test on every push that changes
code. In channel `next` the new projects window is the default since S5, the new project window since #406.

- [ ] **Both windows run on Effect UI** from `renderer/dist/`, in stable and in `next`. The legacy pages and their
      scripts are gone; `renderer/plugin-worker.js` stays.
- [x] **The adapter:**
  - [x] only `src/adapter/` reads `window.kermach` (S4, #149: `test/unit/renderer-adapter-only.test.mts`);
  - [x] the lift is one helper with its type test (S4, #149: `adapter/lift.ts`, `lift.typecheck.ts`);
  - [x] no write is retried (S4, #149: `test/unit/renderer-adapter.test.mts`);
  - [x] `renderer/next/` makes no `sendSync`, apart from those of §2.4, if the numbers kept them (S4, #149: none at all;
    the adapter-only test).
  - `term:data` and `raw.ts`, which were still to come, are in: `adapter/term-stream.ts` since S6, `adapter/raw.ts` since S7.
    The item as a whole was to be ticked with what comes in S6–S8; S8 is closed, and nothing of it is left.
  - Done before: the bridge's members without fields no longer take `never[]`; `contract/bridge.test-d.ts` pins it (#131).
- [ ] **The preferences:** the four are in main, imported once, followed across windows. The plugins' `localStorage` is
      untouched.
  - Done: the four are in main, and only the project page imports them, once (S4, #149, #151, #155). The new project page
    follows all four when another window writes them: the hidden left panel and the folded groups (`P3`, `P13` in
    `renderer-project-prefs.test.mts`), the section «Projects» (`P7` in `renderer-project-rail.test.mts`) and the width of the
    right panel (`L7` in `renderer-project-rows.test.mts`). That the plugins' `localStorage` is untouched has no test named here.
- [ ] **Parity:**
  - [ ] every row of both windows' lists is done with a test named by its id, or dropped by Rostyslav in the
        Ukrainian report;
  - [ ] the inventory's `Test` column is filled in.
  - Done before: the inventory of the two windows is `docs/renderer-inventory.md` (#120).
  - S5: the rows W1–W20 and S1–S26 have tests with their numbers; the rest of W18 is main's handler, which 05 does not change
    (the owners, 17.12.2026).
  - S6 and S7: every row of the terminal and of the project window has a test with its number (`S6_NOT_DONE` and
    `S7_NOT_DONE` are empty). The second search of 23.12.2026 found nine parts of rows that the new page did not
    have; all of them are built (#393, #394, #397, #398) but one of B5, which is D-060. A `Case` of each row is not asked for any
    more (the owners, 23.12.2026: `docs/answers-05-s8.md` §2.2).
  - S8: H1–H3, B1–B13, K15 and N14 are proven (#383 the last of them). S8 is closed (see «S8»).
- [x] **The island:**
  - [x] the attach test (red first) is green (S6, #201: `renderer-term-stream.test.mts`, «the attach order»);
  - [x] hidden tabs stream (S6: `test/smoke/term-next.cjs`, «a tab not on the screen gets its output before it is shown»);
  - [x] WebGL is used only on screen (S6, #209: `renderer-terminal-webgl.test.mts`);
  - [x] the X rows are kept (S6: `S6_NOT_DONE` is empty).
- [x] **Plugins:** every built-in window part, the pre-04 fixture and user plugins in the Worker work; the v1 host is
      unchanged.
  - The new project page loads the built-in window parts since S7 (requests 16 and 16b). In S8 the user plugins run in the
    Worker (#352) and the pre-04 fixture has its twin (#353).
  - The built-in window parts: they load with no error of a plugin (`project-next.cjs`), the twin of the session `plugins`
    switches those of its list off and on (#373), and `plugin-parts.cjs` checks Stream scene, Limits, Credits, Git and the bottom
    line on both pages (#401). `themes` has no window code of its own.
  - The pre-04 fixture: `run-plugins-pre04.cjs` is green on both kinds of pages (#353).
  - User plugins in the Worker: `user-plugin.cjs` is green: the host of a user plugin and no more; network, page, bridge, `eval` and `import()` are out of reach (#352).
  - The v1 host is unchanged: from `194ee57` (the first commit of the plan) to `01e694c`, `renderer/` without `renderer/next`, `contract/plugin.ts`, `contract/ipc/plugins.ts`, `docs/plugins-api.md`, `main/plugins.ts` and `main/plugin-windows.ts` have no difference; `main/plugin-bridge.ts` has one line, the English default of one error text (#140).
- [ ] **Security:**
  - [x] the sender list accepts exactly the app's pages (S4, #143: `test/main-domain/sender-check.test.mts`; the legacy
    two leave it in S10);
  - [x] every staged page carries its production CSP (S4, #141: `test/unit/renderer-build.test.mts`);
  - [x] no devtools code is in a build (S4, #141 and #156: the same test);
  - [ ] the projects window is off `file://`.
  - Done before: the sender check answered only the two legacy pages, `index.html` and `projects.html` (D-032, #129).
    The two new pages came in S4 (D-033, #143). The new projects page loads from the scheme; the legacy one,
    no longer the default since 1.3.0, stays on `file://` until it is removed.
- [ ] **Text:** the source language is English, `ru.json` exists, and the i18n keys test covers `renderer/next/`.
  - Done: `ru.json` (S3; the texts of the projects window in #161, of the project window in #310), the keys test (#161).
- [ ] **The gates of §3 are green,** the second driver and the window checks' twins among them. No transcript baseline
      was re-recorded.
  - Held so far: no file of `test/transcripts/main` changed since 15.12, the start of 05. `ci` on `main` e950344 is green
    (51225399860).
- [ ] **Perf:**
  - [x] on the stable flip build, no row of the pages A/B or of the terminal A/B is more than 50 % worse than the legacy
    page; the rows from +10 % to +50 % are in one issue with the label `after-05`, with both numbers
    (`docs/answers-05-s9.md` §3.2, §3.3). S9: no row is over +10 %, so there is no issue
    (`docs/migration-05-measure-desktop.md` §12);
  - [ ] the main-start rule held on every pull request that touched the start;
    - **S4: met on 16.12, with the warm row accepted** (docs/answers-05-gate.md §1,
      docs/migration-05-measure-desktop.md). The owners ran it on their desktop. The laptop sittings of 16.12 on
      `5e6d0fe` do not count.
    - **From then on, answers-05-gate §2:** every gate row within +3 % of 1.2.0, measured by the owners on their
      desktop (`scripts/perf-gate.cjs`). Every PR that touches main's start carries a trace in its description: the
      modules loaded before the first window against 1.2.0's, with their own time (the method of the S4 trace).
      No timing sittings run on the laptop.
    - **Since 23.12, answers-05-s9 §3.5:** main's start stays within +3 % of 1.2.0 and is measured on the flip build only; a
      pull request that touches it still carries the trace.
    - **The PRs that touched main's start, with their trace:** #152 (`window-prefs.ts` at the first call), #162 (`contract/`),
      #161 (`ru.json`, read under Russian for the first window's title, grew),
      S6 the attach mark (`main/terminals/dispatch.ts`, 214 bytes more) and the Russian texts of the terminal (`ru.json`,
      1,199 bytes more), S7 #252 (`main/pages.ts`) and #310 (`ru.json`). Without a trace: #170 (`ru.json`, 311 bytes more).
    - **For 1.3.0 the start of main was not timed:** the trace in #417 stands for it (`docs/answers-05-s10.md` §6.4).
  - [ ] the stable flip build's numbers against 1.1.1 are reported. **Not done:** the short measurement of 1.3.0 had no 1.1.1
    side (`docs/answers-05-s10.md` §6), and the comparison with 1.1.1 ends (§2.2);
  - [x] the memory hour passed: the end within +10 % of minute 10, listeners and timers back to their start
    (`docs/answers-05-s9.md` §3.5). S9: https://github.com/delorostislavbiz/kermach/pull/417#issuecomment-8078376612.
  - Done before: the terminal measure on the legacy page and its first numbers (S1, #130; below). The A/B of the terminal
    is within +10 % (#243), on the minimal page. The project window passed on
    25.12.2026 (`docs/migration-05-measure-desktop.md` §12). Channel `next` has no speed
    gate; both windows are measured on the stable flip build (`docs/answers-05-s9.md` §3.1, §3.2).
- [x] **Releases:** the stable flip of both windows is published, and the removals are published.
  - Done: the stable flip is published, 1.3.0 (26.12.2026). The removals (S10) are published with 1.4.0 (28.12.2026).
- [ ] **Docs:** the report (English and Ukrainian), ADR 0009, `architecture.md`, the register, the inventory and
      `for-context.md`.
  - Done: this report and its Ukrainian copy, the register (D-032 to D-070), the inventory (#120); `for-context.md`
    pulled on 15.12 (#119). ADR 0009 (accepted 24.12) and the new pages in `architecture.md`
    (section 16) are written.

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

## S4. The build and the frame (15.12–16.12.2026, #139, #141, #143, #147, #149, #151, #152, #155, #156)

Plan S4 and `docs/renderer-design.md`. The parts so far, each green on its own. The proof is in
`D:\AI-PROJECTS\Kermach\s4-frame-proof\`: `pr2\` (#141), `pr3\` (#143), `pr4\` and `pr4\fix\` (#149), the files
`pr6-*` and the folder `pr6-crooked\` (#151), `pr8-*` (#155), `pr5\` (#156, the workbench), `trace\` (#152),
`measure\` (the sittings).

**#139, the dependencies.** `@effect/platform-node` 4.2.1 and `@effect/ui-devtools` 4.2.1 as dev dependencies, at
`effect`'s version. `@effect/platform-node` declares `redis` as a peer; `pnpm-workspace.yaml` marks it optional, and
the lockfile has no `redis` package.

**#141, the build.**
- `renderer/next/` with its `tsconfig.json` (in `scripts/typecheck.cjs`, 0 errors; the unstable and experimental API
  diagnostics are off there, every other is on) and the lint carve-out in `vite.config.ts`.
- The Vite build of the two pages into `renderer/dist/` (`pnpm run build:renderer`). `build`, `build:daemon`,
  `build:dev`, `pnpm start` and `build/stage.mts` call it.
- `renderer/next` is in `SOURCE_DIRS`, so its sources are not shipped. `staleRenderer` (`build/stale-build.cjs`) fails
  the staging and the test entry on an old `renderer/dist/`. Main's own start does not check it: a tree without the
  pages' build still starts on the legacy pages (design note §8.4).
- The Build check, `build/renderer-check.cjs`: one list for the unit test on the staged layout and for the install
  smoke. Exactly the two pages, each with its production CSP once; no source map, no `renderer/next/`, no devtools
  text, no dev address, no `fetch(`, no `eval(`. It went red on a changed CSP and on an import of `@effect/ui-devtools`.
- `../theme.css` stays a link the build does not touch (`vite-ignore`). The scheme serves the legacy CSS from
  `renderer/` (design note §8.2; §11.3 is answered by this).

**#143, the pages, the setting and the sender list** (D-033, D-034).
- Two pages, `renderer/dist/project.html` and `projects.html`, loaded from the scheme. The legacy projects page stays
  on `file://`.
- The setting `pages: { projects, project }` and the switch `--pages`, with the defaults in `main/pages.ts`: `legacy`
  for both windows in both channels. The key is absent by default, cleaned when read, and dropped from a
  `settings:set` patch.
- The sender list answers the two new pages from the scheme only.
- `test/smoke/pages-next.cjs`, in `pnpm test:smoke`: the app with `--pages=next`, both windows, hidden.

**#147, the answers the new pages read** (the S2 answers, by another helper; recorded in «The owners' answers» above).
For S4 it matters in one point: `link:has` moved from `start()` of `main/app.ts` into `main/ipc/links.ts`, line for
line, so main's start has one more module. The main-start measure covers it.

**#149, the adapter, the first read and the preferences** (D-036).
- Main: `settings:first`, `prefs:get`, `prefs:set`, `prefs:import` and the event `prefs:changed`.
  `main/window-prefs.ts` keeps `window-prefs.json`. The contract, the channel table, the bridge and the preload have
  the new members.
- **An exception in two contract tests, named here.** The four channels are new in 05, so the baselines of 1.1.1 do not
  have them. `test/unit/new-in-05.ts` lists them for the two tests that hold the contract to the baselines. The list
  only shrinks: a name that the baselines record, or that the contract does not have, fails the test. No baseline was
  re-recorded.
- `main/window-prefs.ts` reaches its file through a port. The file edge is a new file,
  `main/adapters/node/prefs-file.ts`, so the layer test of main needs no new entry in its debt list.
- The adapter, `renderer/next/src/adapter/`: the bridge; `call.ts` (the member of each tag from `BRIDGE`, the retry
  of reads, the count of calls not answered yet); the lift with its type test over every tag; `Denied` and
  `IpcError`; the six flat clients; the query `prefs:get` and the command `prefs:set`; the EventHub; the fake bridge;
  the import from `localStorage`. The pages run the first read and the import, then mount.
- The common chunk of the pages is 230 kB (79 kB gzip) now; the empty frame of #143 was 176 kB (61 kB).
- `scripts/perf-baseline.cjs --pages v` starts the app with the switch and notes when the page sets `data-ready`.
- **Under legacy the four channels answer the refusal** (the owner Rostyslav's decision of 16.12.2026, variant (b)).
  `crooked-ipc` calls every bridge member and every channel from the legacy pages. CI on the branch was red twice, in
  `transcripts (2)` and in `checks` (which fails when a part fails):
  - at `1211f86` (run 49670176922): the first crooked `prefs.import(7)` from the projects window counted as the
    import, `window-prefs.json` appeared, and `prefs:changed` reached the window `plugin:automations`;
  - at `770750c` (run 49676447689), with the event sent only to the new pages: the first difference was
    `prefs:get #1` of the projects window. The four channels answered the legacy pages at all, so every sweep added
    records, the file and the import line.

  Variant (b) was chosen so that under legacy there is no file, no import and no event, and the added records fit
  the existing form of `divergences.json` without a change of `replay.cjs`. Now `main/sender.ts` `allowedNext` answers the four channels only on the two new pages; a legacy
  page gets the same refusal as a foreign one. `prefs:changed` goes only to the windows on a new page. `importFound` of a
  value that is not an object imports nothing and leaves the mark off. The refusals are 58 added records of D-036 in
  `test/transcripts/divergences.json`; no baseline was recorded again. Each fix has its test red first.

**#151, only the project page imports, and the new-page check before the payload check** (docs/answers-05-s4.md §2,
§3; D-036).
- **Only the project page imports the four preferences.** The keys are the project window's alone, and the projects
  window flips first (plan S5). If the projects page imported, the mark would be set while the legacy project page goes
  on writing `localStorage`, and the changes until the project window flips would be lost. Now the projects page asks
  `settings:first` without the part `prefs` and never calls `prefs:import` (`renderer/next/src/first-read.ts`).
- Its tests, red first:
  - `test/unit/renderer-entries.test.mts` runs each entry's start on the fake bridge, with the carry-over mark and one
    key in the storage. Red before the fix: the projects page called `prefs:import`.
  - `test/smoke/pages-next.cjs` has a mixed case on a second data folder. With `--pages=projects:next,project:legacy`,
    the four keys are written on the legacy project page after its carry-over mark, and the new projects page opens.
    Then `kermach.rightWidth` is changed to 433 and the store is flushed. A second start on the same folder uses
    `--pages=next`. Red before the fix: the first start imported (4 keys), and the second found the mark and kept 410.
    Green after: no import in the first start; the project page imports 433 in the second.
  - The check of the `next` launch is now «imported once, by the project page».
- **The new-page check comes before the payload check.** The four channels have the access rule `next`
  (`contract/annotations.ts`, `contract/ipc/settings.ts`, `main/ipc/channels.ts`). `main/ipc/adapter.ts` checks them
  with `sender.allowedNext` before the payload; the handlers dropped their own checks. A crooked call from a legacy page
  now writes one line, the refusal. Before, it first wrote «данные не по договору … обработан как пришёл», which was
  false. The test in `test/unit/ipc-adapter.test.mts` was red first. The six D-036 journal records of `crooked-ipc` were
  recorded again and lost only their data-check lines (24 lines). The 52 ipc records and the other 191 entries are byte
  for byte the same; no baseline was recorded again.
- The stale words «every program window hears `prefs:changed`» are fixed in `main/settings.ts` and renderer-design
  §3.2.
- **Real data folders.** No `--pages=next` run so far used a real data folder:
  - `test/smoke/run-pages.cjs` makes its folders with `mkdtemp` in `%TEMP%`;
  - `scripts/perf-baseline.cjs` (the sittings with `--pages`) makes them with `mkdtemp` too and checks them with
    `guard.assertIsolated`;
  - the install smoke (`test/smoke/installed-pages.cjs`) runs on `pages-data` in its own temporary folder;
  - the workbench runs over the fake bridge.

  Looked at on 16.12: neither `%APPDATA%\Kermach` nor `%APPDATA%\Kermach-Next` has a `window-prefs.json`.

**#156, the workbench** (plan §2.10). `pnpm run workbench` (`vp dev -c renderer/next/vite.dev.config.ts`) serves
`renderer/next/` on `127.0.0.1:5174` with a strict port: DevToolsVite with the overlay, hot reload, the MCP server on
`127.0.0.1:4774`, `dispatch: false` and the `Case`s of `src/**/*.cases.ts`. `workbench.html` has the project page's
production CSP, with only the loopback sockets of the two servers in `connect-src`.
- The frame of the two pages moved to `renderer/next/src/frame.ts`, with its `Case`s in `frame.cases.ts`. `start` in
  `mount.ts` takes the bridge as an argument, the page's by default, so `workbench.ts` starts the projects page over
  the fake bridge with fixture data. It never reads `window.kermach`, a data folder or a secret.
- It is never built: the build has the same two pages and no devtools. The Build check and
  `test/unit/workbench-config.test.mts` hold that, and that the pages import neither the workbench nor the fake.
- Main's start is not touched (the change is in `renderer/next/` and `package.json` only), so the PR has no trace.
- **The probe** (`pr5\workbench-probe.cjs`, the result in `pr5\workbench-2.json`): the dev server and the MCP server
  listened on 127.0.0.1 only. Hidden windows opened `workbench.html` (`data-ready`, one root, the dev CSP, no
  `window.kermach`) and the `Case` `/__workbench/Projects/empty` (one root). The MCP server listed the instance
  `Projects` and refused `dispatch` («Dispatch is off»). After the probe both ports were free; it killed its own
  processes by PID tree.
- **Main's ci run on the merge:** 49831266399 on `58d323e`, red in attempt 1 (`ported (legacy)`), green in attempt 2
  after the one re-run of the failed jobs. The check and its lines are in «CI on `main`»; the issue is #157.

**The Build tests of plan §3: they are in, nothing was left to write.** They came with the build itself (#141) and the
workbench (#156), so they get no pull request of their own:

| Plan §3, «Build» | Where it is held |
|---|---|
| every staged page carries its production CSP | `rendererProblems` of `build/renderer-check.cjs`, each page's CSP once and word for word |
| the staged app has `renderer/dist/` and not `renderer/next/` | the same, and «stages renderer/dist/ with both pages and without renderer/next/» |
| no `ui-devtools`, `@effect-ui`, `4774` in `renderer/dist/` | the same (`FORBIDDEN`); `test/unit/workbench-config.test.mts` keeps the workbench out of the build |
| every push that builds | `test/unit/renderer-build.test.mts` in `static`: 8 of 8 in run 49831266399 on `58d323e` |
| the install smoke | `build/smoke-install.cjs` runs the same check on the installed app |

The check was seen red on a changed CSP and on an import of `@effect/ui-devtools` (#141), and the test «the Build check
names each problem» keeps that for the sources, the CSPs, the devtools, `fetch(`, `eval(` and a source map.

**The trace of one warm start** (the owners' word of 16.12, item 1; the method of `docs/migration-04-measure.md`:
`perf-fix-proof\trace3-main.cjs` times every module's compile and run and every file resolution up to the first
`ready-to-show`; the driver, the notes and `moddiff.cjs` are in `s4-frame-proof\trace\`). One warm start of 1.2.0
(`46f748a`) and one of main at `95cecaa` (#151), the staged builds, the setting at `legacy`:

| | 1.2.0 | main `95cecaa` |
|---|---|---|
| modules before the first window | 120 | 122 |
| their own time, all together | 135.4 ms | 133.5 ms |
| file resolution | 39.9 ms in 375 calls | 39.5 ms in 394 calls |

- **Only in main:** `dist/main/ipc/links.js` (1.02 ms, #147), `dist/main/window-prefs.js` (0.27 ms, #149) and
  `dist/main/pages.js` (0.19 ms, #143). These are the three modules the owners named, and no other.
- **Only in 1.2.0:** `plugins/automations/lang.js` (0.15 ms). S3 (#142) no longer loads it before the first window.
- The 119 modules both builds load take 3.2 ms less of their own time on main. One start a side cannot tell a
  difference of a few milliseconds from noise; the gate below measures the time.
- **`window-prefs.ts` was on that path, so it now loads at the first call** (#152): `main/settings.ts` requires it at the
  first `settings:first` with the part `prefs`, or the first `prefs:*`. `test/main-domain/window-prefs-lazy.test.mts`
  was red first. A trace of the staged build of that branch has 121 modules before the first window, and only
  `pages.js` and `ipc/links.js` are not in 1.2.0.

**The measures** (the method of answers-05-s2 §3: two sittings, the blocks of the two sides alternated A B A B A B, a
quiet wait of 20 s before each block, 3 blocks of 3 rounds a side a sitting, 18 a side pooled; `scripts/perf-baseline.cjs`
on staged builds, offscreen windows; the driver and the raw rows in `D:\AI-PROJECTS\Kermach\s4-frame-proof\measure\`).
The fresh 1.1.1 is `v111-tree` (tag `v1.1.1`), staged on 14.12.

*Main's start, an interim measure for #143: not passed on three rows; the machine was loaded (the processor at 69 %)* (the build of the PR 4 branch over `64593e0`, with S3 and #138, the
setting at `legacy`; the owners named the gate measure for after PR 4, below). Pooled medians, 1.1.1 → S4:

| Row | Sitting 1 (1.1.1 first) | Sitting 2 (S4 first) | Pooled | |
|---|---|---|---|---|
| cold, first window | 606 → 676 ms, +11.6 % | 608 → 654 ms, +7.6 % | 607 → 665 ms, **+9.6 %** | within |
| warm, first window | 573 → 626 ms, +9.2 % | 572 → 614 ms, +7.3 % | 572.5 → 614.5 ms, **+7.3 %** | within |
| three tabs, the window | 698 → 822 ms, +17.8 % | 770 → 790 ms, +2.6 % | 703.5 → 806 ms, **+14.6 %** | over |
| three tabs, the third attached | 1200 → 1505 ms, +25.4 % | 1240 → 1605 ms, +29.4 % | 1217 → 1544 ms, **+26.9 %** | over |
| warm, connected to the daemon | 343 → 389 ms, +13.4 % | 338 → 387 ms, +14.5 % | 340.5 → 388.5 ms, **+14.1 %** | over |
| memory (working set, private; cold and tabs) | | | −1.2 % … +0.9 % | within |

No row had an error; the three tabs attached in all 36 starts of that row. The load of the machine was not under my
control (the owner's Kermach and other agents ran; the processor at 69 % before the first block). These numbers do not
tell which step added the time: the build has S3 and #138 too, and S4's part of main's start is the choice of the page
and four more handlers registered (the preferences' file is read at the first call).

*Q4, the new pages: legacy `ready-to-show` against new `data-ready`* (the same build with `--pages legacy` and
`--pages next`, the same method; not a gate). Pooled medians, n = 18 a side:

| Window (row) | legacy, ready-to-show | next, ready-to-show | next, data-ready | next, ready-to-show → data-ready |
|---|---|---|---|---|
| Projects (cold) | 666 ms | 555.5 ms | 550 ms | −4.5 ms (sittings −5, −4) |
| Projects (warm) | 626 ms | 544 ms | 501.5 ms | −37 ms (−44, −37) |
| Project (three tabs) | 1032.5 ms | 542 ms | 501.5 ms | −36 ms (−35, −37) |

The gap is negative: the page sets `data-ready` before the window's `ready-to-show`, so it is under 100 ms on both
windows. The new pages are empty frames: they attach no tab, and their time and memory (−35 % working set) say nothing
about the A/B of S5–S8 yet.

*Main's start on `5e6d0fe` (main with #149), 16.12.2026 01:13–02:18: does not count* (docs/answers-05-gate.md
§1.5; it was not passed on three rows). The owners named it interim: it ran before §3.1 of answers-05-s4, which touches registration. The same method, a fresh 1.1.1
against main, the setting at `legacy`. No row had an error, and the three tabs attached in all 36 starts of that row.
The owner's Kermach ran all the time (12 processes). The load at the start of each sitting:

| Sitting | Free memory | Processor |
|---|---|---|
| final1 (1.1.1 first) | 7888 MB | 18 % |
| final2 (S4 first) | 6822 MB | 38 % |
| diag | 8425 MB | 68 % |

Medians, 1.1.1 → main:

| Row | Sitting 1 (1.1.1 first) | Sitting 2 (main first) | Pooled, n = 18 a side | |
|---|---|---|---|---|
| cold, first window | 650 → 710 ms, +9.2 % | 719 → 751 ms, +4.5 % | 682 → 730.5 ms, **+7.1 %** | within |
| warm, first window | 577 → 705 ms, +22.2 % | 629 → 741 ms, +17.8 % | 620 → 707.5 ms, **+14.1 %** | over |
| three tabs, the window | 752 → 875 ms, +16.4 % | 853 → 902 ms, +5.7 % | 770.5 → 885 ms, **+14.9 %** | over |
| three tabs, the third attached | 1244 → 1406 ms, +13.0 % | 1328 → 1407 ms, +5.9 % | 1288 → 1406.5 ms, **+9.2 %** | within |
| cold, connected to the daemon | 653 → 721 ms, +10.4 % | 783 → 844 ms, +7.8 % | 747.5 → 788.5 ms, **+5.5 %** | within |
| warm, connected to the daemon | 340 → 443 ms, +30.3 % | 367 → 446 ms, +21.5 % | 366 → 444.5 ms, **+21.4 %** | over |
| memory, working set, cold | +4.9 % | +6.5 % | **+7.0 %** | within |
| memory, the other three rows | | | −0.6 % … +1.3 % | within |

*A diagnostic sitting, not a gate* (the same night, one sitting, 9 starts a build, the builds in turn). Its aim was to
see which step added the time. Medians, with the difference from 1.1.1:

| Row | 1.1.1 | 1.2.0 (`46f748a`) | #138 (`3176c26`) | S3 (`1ccc9eb`) | main (`5e6d0fe`) |
|---|---|---|---|---|---|
| cold, first window | 676 ms | 683 (+1.0 %) | 731 (+8.1 %) | 748 (+10.7 %) | 702 (+3.8 %) |
| warm, first window | 621 ms | 680 (+9.5 %) | 689 (+11.0 %) | 645 (+3.9 %) | 662 (+6.6 %) |
| three tabs, the window | 740 ms | 822 (+11.1 %) | 889 (+20.1 %) | 816 (+10.3 %) | 828 (+11.9 %) |
| three tabs, the third attached | 1272 ms | 1335 (+5.0 %) | 1417 (+11.4 %) | 1318 (+3.6 %) | 1321 (+3.9 %) |
| cold, connected to the daemon | 693 ms | 689 (−0.6 %) | 862 (+24.4 %) | 878 (+26.7 %) | 761 (+9.8 %) |
| warm, connected to the daemon | 377 ms | 415 (+10.1 %) | 438 (+16.2 %) | 401 (+6.4 %) | 415 (+10.1 %) |
| memory (four rows) | | −2.7 … +1.8 % | −4.4 … +0.8 % | −1.8 … +3.0 % | −1.0 … +1.7 % |

The warm start and the window of three tabs are higher already on 1.2.0. The column «#138» is the build at `3176c26`:
it holds everything from 1.2.0 up to #138, about 20 merges (#119–#138), while #138 itself changes only types in main.
Main at `5e6d0fe` holds all of that code and more, and in the same sitting it is faster on all six time rows (the
window of three tabs 828 against 889 ms, the cold connect 761 against 862 ms). Code cannot make a build slower than a
build that contains it, so a difference of up to about 100 ms a row within this sitting is noise. That is the
measure of this sitting's noise, and it names no step as a cause. The raw rows are in `measure\final1-5e6d0fe\`,
`measure\final2-5e6d0fe\` and `measure\diag-5e6d0fe\`.

*The main-start gate of S4: met on 16.12, with the warm row accepted, measured by the owners on their desktop*
(docs/answers-05-gate.md, docs/migration-05-measure-desktop.md). No timing sittings run on this laptop from then on.

**Put off or left out of what the owners asked, and why.**
- **The main-start gate was not run on the laptop.** The owners ran it on their desktop (answers-05-gate).
- **#139, #141 and #143 were merged by squash.** The owners' word on `--merge` (plan §1 (1)) came after them; from
  PR 4 on the merge is `--merge --delete-branch`, with the red-first commit kept apart from the fix.
- **The page's start does steps 2, 6 and 8 of design note §2.3 only** (the first read, the import, the mount and
  `data-ready`). The look, the dictionary, the own icons, `shared/moved.ts` and the page surface (steps 3–5, 7) come
  with the screens that need them, S5–S8. So the window check of t257 and t258 (§2.6) is not written yet: there is no
  look or text on the frame to check.
- **The EventHub has the coarse events and six streams.** `term:data` (the TermStream, S6), `term:lost` (a plain
  listener) and `plugin:event` (the plugin host, S7–S8) are not in it. `raw.ts` (S7–S8) is not written.
- **Query and Command services exist for the preferences only** (`prefs:get`, `prefs:set`); the screens add theirs.
- **The channel counts of `docs/main-design.md` §1.1 and §1.3** (89 and 15) are the inventory of 04 and were not
  updated; the contract's comments and the tests have the counts of 05 (97 channels, 16 events).

**Seen on the way (not fixed).** In `main/settings.ts` the handlers of `settings:get`, `settings:set`,
`settings:pickDir` and `settings:dir` call `sender.allowed` themselves, on top of the adapter's check: a double check,
harmless, left as it is.

**What was not checked.**
- The `Case` page of the workbench (`/__workbench/<Component>/<key>`) is served by DevToolsVite itself and has no CSP;
  Electron warns about it in the probe. It exists only under `vp dev`, never in the build. `workbench.html` has the
  dev CSP.
- The installed app with `--pages=next` was not started by me: a separate helper added that run to the install smoke
  (#146), and it ran on real installers (the section «Install smoke with --pages=next» below).
- `main/app.ts` keeps `--pages` across a restart of the program by its argument filter. This was checked by reading it
  and by a unit test of the same filter; `app.ts` is outside the fence and was not changed.

## S5. The projects window (from 16.12.2026)

### The close of S5 (PR 16)

**The result.** The projects window has a new page, and in the checks it does what the old one does. The old page stays the default.
Since #252 (18.12) that holds in channel stable only: in channel next the projects window opens the new page when no `--pages` is given.
Every row W1–W20 and
S1–S26 of the inventory has a test with its number in the name, but for what is moved to S6–S7. `test/unit/renderer-inventory.test.mts` holds that.
The code of S5 is closed. The owners measured the A/B on their desktop at `e21189c` (#243); its verdict is the next paragraph.

**The first-window key of a new page, changed on 18.12.2026** (`docs/answers-05-pages-ab.md` §2 and §4). The window is shown at
`ready-to-show`, and the new page's body stays hidden until `data-ready`, so `data_ms` alone is a moment nobody sees.
`perf-gate.cjs sum --ab pages` now takes, for a new page, the later of `window_ms` and `data_ms` in each start, and the median
of those; a legacy page stays `window_ms`. The table prints both of the new page's numbers beside the key. The gap line stays.
By this key the S5 A/B of `e21189c` does not pass on cold and warm (§2.3 of the answers); the owners sum it again on their files.
#245 «m05: the first-window mark of a new page is the later of window_ms and data_ms»: merge `e1f4126`, main's ci run on it:
50248669929, green in attempt 1, repeats 0, of the sessions 0.

**The projects window defaults to the new page in channel next** (PR 17, `docs/answers-05-pages-ab.md` §3.1).
#252 «m05: S5 the projects window defaults to the new page in channel next»: merge `cf11706`, main's ci run on it: 50254548329,
green in attempt 1, repeats 0, of the sessions 0. `DEFAULTS.next.projects` in `main/pages.ts` is `next`; channel stable stays
legacy until S9 (§3.2). A shared check changed: the page check of the smoke (`app-smoke.cjs`, `listeners.cjs`) without
`--pages` expected the legacy page in every channel and now expects the channel's default. The transcripts keep `--pages=legacy`.
The trace of one warm start against 1.2.0: 118 modules against 120; only `pages.js` and `ipc/links.js` are not in 1.2.0, the two
of S4; none is new.
The trace of a cold start of the new page that §3.3 asks for (where the time between `data-ready` and `ready-to-show` goes) is issue #251: a report only, nothing is tuned in S7.

**The pull requests of S5, in the order of the merges.** Every run is attempt 1.

| PR | Part | What | Merge | Main’s ci run |
| --- | --- | --- | --- | --- |
| #162 | PR 1 | the contract and the adapter | `e3db4ee` | 49849717585, green |
| #163 | PR 5 | the second driver | `6ebc109` | 49851957652, green |
| #161 | PR 2 | the Russian texts | `0e3d6ec` | 49854731477, green |
| #165 | PR 15 | perf-gate compares the pages | `1ccb5ed` | 49859658175, green |
| #166 | — | the check of the pages: a late snapshot | `169d8d9` | 49860717850, green |
| #167 | PR 3 | the shared layer | `f80fd72` | 49867582847, green |
| #171 | — | the check of the pages waits for the store | `29c7487` | 49880024333, green |
| #169 | PR 6 | the frame and the list | `745bb6b` | 49882479527, green |
| #168 | PR 15 | perf-gate: one new page, one legacy | `2040831` | 49884151651, green |
| #170 | PR 4 | the menu and the dialogs | `4b852f3` | 49885596390, green |
| #173 | PR 8 | search and keys | `5a45b45` | 49897688014, green |
| #174 | PR 7 | the header, the twin `start` | `1df23fc` | 49900861154, green |
| #176 | — | the transcripts wait for History | `211aea8` | 49912916865, green |
| #177 | PR 9 | sections and groups | `9cc0c9d` | 49914422238, green |
| #175 | PR 11 | «Settings», part 1 | `7cd5e16` | 49920644163, green |
| #180 | — | two races of the checks | `8956fa6` | 49930918660, **red**: 504 at the download of Electron; the arrow of a group. Mended by #182 |
| #178 | PR 10 | the menu of a project, adding one | `e8127da` | 49932506036, green |
| #182 | — | the arrow of a group | `44001d6` | 49937257284, green |
| #181 | PR 12 | «Settings», part 2 | `64c8cec` | 49941592517, green |
| #185 | PR 13 | «Settings», part 3 | `531468b` | 49954022155, **red**: `crooked-ipc`; 504. Mended by #186 and #187 |
| #184 | — | two races of the transcripts | `ba6311f` | 49957742772, green |
| #186 | — | a plugin window that asks for its look again | `a7728a1` | 49959527477, cancelled by the queue of GitHub; its code ran in the next one |
| #187 | — | the cache of Electron in CI | `6db1bb1` | 49959663019, **red**: `t1316-legacy`, issue #188 |
| #183 | PR 14 | the twin `projects-window` | `75c607c` | 49962952203, green |
| #189 | PR 13b | the twin `settings` | `3056b14` | 49969581238, green, repeats 0 |
| #191 | PR 16 | the report, the inventory and its test | `2eee0b1` | 49980771239, **red**: a number of the dictionary taken for a pid. Mended by #192 |
| #192 | — | a number in the dictionary is not a pid | `ce8a813` | 49986779543, **red**: a pid under 100 not taken for one. Mended by #193 |
| #193 | — | a pid under 100 is named in the transcripts | `44cfb68` | 49992320233, green, repeats 0 |

**What touched main's start.** #162 and #161 carry the trace of the modules in their descriptions. #170 added three texts to each of the four
dictionaries of `plugins/translate/`; main reads the one of its language before the first window (`ru.json`: 116,028 → 116,339 bytes; the others grew by 240 to 330). Its description says that the start did not change, and it has no trace. No other
pull request of S5 changes what main loads at its start (read from the diffs).

**What differs on purpose**, each with its record in `divergence-register.md` and a test:

| Record | What |
| --- | --- |
| D-037 | the first read brings the Russian dictionary |
| D-038 | three differences of the shared layer: a failed repeat of the first read, `<html lang>`, the colour of «needs an answer» |
| D-039 | a picture that is not taken says why |
| D-040 | the placeholder of the search follows the look at once |
| D-041 | the header says why a button did not work |
| D-042 | a field of «Settings» shows a number changed in another window |
| D-043 | the plus of «New project» follows the look at once |
| D-044 | the column of the sections is empty under an older look |
| D-045 | the header is measured with the dot of «…» |
| D-046 | a copy opens with the first list that has it |

**Moved out of S5.** S26 (paste cleanup) to S6. S12 («Context window») to S7. The keys of the tabs and of the terminal (S6) and the font of the terminal (S14) to
S6–S7. The table with the reasons is in the part of PR 9.

**Found and mended while closing.** The cursor is in a field of «Settings», a text is typed, and the person goes to another program by Alt+Tab. If main answered then, the new window
took the typed text away: the browser sends `blur` to the field though the cursor is still in it. The old window keeps the text. Now the new one does too
(`onLeave` in `shared/settings/section.ts`; red first in `settings-next.cjs`). It was so in the command and the sum of «API credits» and in the minutes of «Telegram».

**The pictures of the projects window, taken again.** Some pairs of PR 6–8 were taken before the first picture of a hidden window was made right. Now 251 pairs, the old page and the new one,
were compared point by point: the list, the search, the header, the sections, the menus and the dialogs. 205 are equal in every point. In the other 46 there is nothing a person would call a difference of the page:
the folders of the two runs have different names, the cursor of a field blinks, the plus of «New project» is D-043, and the rest is the smoothing of edges: 1 to 6 steps of 255, and in one picture up to
75 at 15 points of a small icon. Why the smoothing differs is not known. The pictures are in `D:\AI-PROJECTS\Kermach\s5-proof\pr16\`.

**The comments that named D-047.** There is no such record. Enter in the fields of the key, the command and the token saves nothing in either window, and closing «Settings» sends
`update:cancel` once in both. So the number is gone and the comments stay.

**Not checked.**
- The speed of the new page and the start of main: no measure was run in S5.
- macOS, and the theme Glass, which main offers there only.
- `tilePNG`, the picture for the taskbar (part of S4). Only the project window calls it, so S7 has to bring its test.
  *Later (18.12):* the test came with #261 (request 6); the line above stays as it was written.
- «Stop all» with the real question of the system and a real stop, pressed on the new page (part of W18). The owners accept it as it is: both are main's handler, the same for both pages,
  and 05 does not change it.
- The system's own windows for a file, a folder and a colour; the real services behind the key, Telegram and the update.
- The window in front of a person: every check uses a hidden window.

**Open issues.** #144 (the listeners of the Tasks window), #172 («shell tab answers»; since #197 a failure says what it read), #179 (the carry-over of the old localStorage is lost if the program ends right after
it; no fix in 05, the label `after-05`, `answers-05-s5.md` §2), #188 (`t1316-legacy` compares the start times of two daemons), #190 (`prefs:import` puts old values over newer preferences; decided, `answers-05-s5.md` §3: the import leaves alone what `prefs:set` wrote, in S7, before a new page calls `prefs:set`). #97 is open since before S5.

**Decided in S5 by the lead, all five accepted by the owners on 17.12.2026** (`answers-05-s5.md` §1).
1. The functions of the project window go from S5 to S6–S7: S26, S12, a part of S6 and of S14.
2. Two new forms of an entry in `divergences.json`: `unlog` (takes away one named line of the journal) and `steps` (one entry for several steps).
3. A session of the transcripts is started again, three starts at most, for one named reason only: main did not get the snapshot of the old localStorage in time (#184).
4. CI keeps the archive of Electron in a cache and tries its download three times (#187).
5. The order of the questions that «Settings» asks at its opening is not held by any check across channels.

With them the owners accepted the form `insert` (D-039) and the rule for a plugin's own window that asks again (#186), and left the limit of three starts as it is:
if main's runs show a repeat twice within one step, we look for what stops main.

**The steps of the owners, after the merge, on their desktop.** Node 24. The rule of a quiet machine is in the script: the processor under 15 % for a minute and more
than 9000 MB free.

1. Build main in a worktree of its own. The program is then in `out/stage/app`. `pnpm run build` also builds the new pages; `vp pack` alone does not.

```
pnpm install --frozen-lockfile
pnpm run build
node -e "require('electron')"
node build/stage.mts --channel next --stage-only
```

2. Compare the pages. The old side is `legacy`, the new one `projects:next,project:legacy`; the script takes it by itself. Every row counts, so `--leave-out` is not
   used. The limit is +10 % a row. If it prints `QUESTION FOR THE OWNERS`, the new page is shown more than 100 ms before its data.
   The last line of `sum` is the verdict: `the A/B PASSES` (exit code 0) or `the A/B does NOT pass` (exit code 1). It does not pass also when the gap is over 100 ms or when values are missing.

```
node scripts/perf-gate.cjs run --ab pages --dir <folder A> --sitting 0 --app <out/stage/app>
node scripts/perf-gate.cjs run --ab pages --dir <folder A> --sitting 1 --app <out/stage/app>
node scripts/perf-gate.cjs run --ab pages --dir <folder A> --sitting 2 --app <out/stage/app>
node scripts/perf-gate.cjs sum --ab pages --dir <folder A>
```

3. Check the start of main against 1.2.0 (`answers-05-gate.md` §2), in another folder. The builds of 1.1.1 and 1.2.0 are those of `migration-05-measure-desktop.md` §2.

```
node scripts/perf-gate.cjs run --dir <folder B> --sitting 0 --v111 <app 1.1.1> --v120 <app 1.2.0> --main <out/stage/app>
node scripts/perf-gate.cjs run --dir <folder B> --sitting 1 --v111 <app 1.1.1> --v120 <app 1.2.0> --main <out/stage/app>
node scripts/perf-gate.cjs run --dir <folder B> --sitting 2 --v111 <app 1.1.1> --v120 <app 1.2.0> --main <out/stage/app>
node scripts/perf-gate.cjs sum --dir <folder B>
```

   **The first lines of `sum` are the verdict:** main against 1.2.0, every gate row within +3 %, the two sittings pooled. It says `the gate PASSES` (exit code 0) or
   `the gate does NOT pass` with the rows that are over (exit code 1). The lines about 1.1.1 at the end are a report. A folder measured before this change can be summed again
   (`migration-05-measure-desktop.md` §9).

4. PR 17, the new page by default in the channel `next`, is made only after these two measures and your word.
   Made as #252 after the owners' word of 18.12 (answers-05-pages-ab §3.1).

### The contract, the adapter and the second driver (PR 1, #162; PR 5, #163)

**#162, the contract and the adapter.** What the new window needs before its first view. No page uses it yet, main's
answers do not change, and the default pages stay `legacy`. The proofs are in `D:\AI-PROJECTS\Kermach\s5-proof\pr1\`.

- **The contract.** A `Project` names `image`, `pinned` and `bypass`. They are optional keys: `setLook` of
  `main/projects.ts` deletes them and never writes undefined. The five maps of `projects:list` were open; now `counts`,
  `agents` and `bg` are numbers by project, `kinds` and `states` numbers by project and name, as `counts()` of
  `main/projects-window.ts` builds them. The baselines hold only empty maps, so no baseline moved.
- **`plugin:call`** had no member in `call.ts`, so the adapter rejected every call of it. Now it reaches `plugin.call`.
- **`plugin:event`** is a stream of the EventHub per plugin and event, `plugin(id, event)`. Its listener is removed when
  the stream ends. The fake bridge took the first argument of `plugin.on` for the callback; now it picks the listeners
  by plugin and event, as the preload does.
- **The queries:** the list (`projects:list`, the key `projects`), "waiting for you", the counters of Tasks and
  Automations. The answers of the plugins are not in the contract, so their shapes are in `adapter/summaries.ts`, taken
  from the plugins' code. `{ error }` is a failure, `{ off: true }` is a value.
- **The commands:** one for each channel of `BRIDGE.projects` but `projects:window`, which a project window calls; a
  test holds the list complete. What a menu or a dialog asks when it opens is a command too: 1.3.0 asks it every time.
- **Found by the tests:** the type of a lifted operation (`adapter/lift.ts`) asked for an `unknown` service. The layer of
  a UiRpc query, the one of S4 among them, could not be provided to a page. `lift.typecheck.ts` now checks this for
  every operation; it was red first.
- **`image: null`.** `main/projects.ts` leaves a null picture of a file edited by hand as it is, and the contract does
  not name it. The query still gives the whole list: the cache does not check an answer by its schema. A test holds it.

**Rows of the inventory:** none is closed whole; it is the base of W2, W11, W16 and W17.

**Main's ci run on the merge of #162:** 49849717585 on `e3db4ee`, green in attempt 1.

**Main's start.** `contract/` is loaded by main, so one warm start of the staged build was traced (the method of «The
trace of one warm start» above): 121 modules before the first window, the same set as main had after #152, none new.
Their own time is 174.9 ms against 135.4 ms of 1.2.0, and 795 ms against 584 ms to the first window. Other agents were
working on the machine, and the 119 modules both builds load were slower too (37.8 ms), so this is not a measure of the
start.

**Left for later.**
- How often the plugins are asked (a pause of 1.5 s and the flag `fresh` for History, 30 s and the focus for Tasks) is
  the window's rule, so it comes with the window. The queries have no interval, and the hub publishes no key for a
  plugin's event.
- `projects:collapse`, `projects:mode` and `projects:section` do not touch the cache. Main sends no event after them, and
  a command of Effect 4.2.1 can write a whole entry or make it read again, which would add a `projects:list` that 1.3.0
  does not send. The window applies the answer, as the legacy page does.

**#163, the second driver: the device, without sessions** (design note §7). One row of the inventory, §7.5 (element ids). The proof is in
`D:\AI-PROJECTS\Kermach\s5-proof\pr5\`.
- `replay.cjs --pages=projects:next,project:legacy` runs the twins of `test/transcripts/next/` against the same baselines.
  Without `--pages` it runs the legacy sessions as before and gives each launch `--pages=legacy`. `--pages=next` is
  refused: two steps of `projects-window` open a project window, and its new page is an empty frame until S7.
- The new windows have the names of the legacy ones in the records (`page-name.cjs`).
- `folded.json`: five sync reads of the legacy page, each with its field in `settings:first`. The fold compares the value
  exactly, in the same step and window. A read that the new page does not ask again is red. The folded field is written
  `<folded>` in the record of `settings:first`, so its entry in `divergences.json` does not repeat the dictionary.
- An entry of `divergences.json` may say `"pages": "next"` or `"legacy"`. None does yet.
- `settings:get` and `prefs:get` asked twice in a step count once, as §7.3 says, only in a window on its new page.
- `renderer/next/src/shared/testids.ts`: the table of testids, with the two roots. `test/unit/renderer-testids.test.mts`
  holds it: a testid is written nowhere else, and each entry is rendered. The driver's helpers (`h.next` in `drive.cjs`)
  use five testids of the menu and the dialogs that nothing renders yet. The test lists them by name and demands that
  they leave the list when they come.
- CI: a second step of the job `transcripts` runs the twins of the group. The check of the groups moved from `ci.yml` to
  `test/transcripts/groups.cjs`, and a twin of no group fails every group. There is no twin yet, so the step does not run.
- `ported.cjs` has a column for `--pages`, for the twins of T1 and T2. No row uses it yet.
- **Red first:** a new page was named `page:projects.html`, and an entry for the new pages was applied to a legacy run.
- **The comparison of the legacy sessions did not change.** The meaning of all eight adjusted baselines is the same byte
  for byte before and after. All eight are green with `--pages=legacy` (a local run, and CI).
- **The device was tried on the real new page** with a throwaway twin of `start`, not committed. The window was named
  `projects`, its first read was recorded, and the run was red at the first call that the empty frame does not make
  (`auto:summary`), as it should be.
- **Seen in that run, for the first twin:** the new projects page asks `storage:legacy`, gets `{}`, and then sends
  `storage:legacy-done`.
- **Put off:** the twins of `start`, `settings` and `projects-window` come with the screens they drive; the rows of T1 and
  T2 in `ported.cjs` too.

### The Russian texts and the dictionary of the first read (#161)

The new pages carry English texts, so under Russian they need `ru.json`. It had 6 of the 407 keys the collector sees on
the legacy projects window.

- **`plugins/translate/ru.json`:** 404 keys of `projects.html`, `projects-page.js`, `dialogs.js`, `states.js` and
  `icons.js`, 773 → 1177 keys, additions only. A script copied the texts out of the parsed code; none was rewritten.
  Three of the 404 the collector did not see: `dialogs.secTg`, `dialogs.codexHook`, `projects.menuProject`.
- **`settings:first` gives `ru.json` under Russian** (`main/i18n.ts` `firstDict`, D-037). `settings:dict` stays `null`
  until S10 (the owners' answer of 15.12), so no baseline moves.
- **The keys test covers `renderer/next/`** (a key beside its English text, whatever the call is named) and leaves the
  build in `renderer/dist/` out.
- **Tests, red first:** `i18n-ru.test.mts` (each text of the five files equals `ru.json`; the pages are parsed by
  `test/unit/page-texts.mts`, and a key without a readable text fails), `page-answers.test.mts` and `pages-next.cjs`
  (the first read in Russian and in Ukrainian, in node and in the app), `i18n-keys.test.mts`.
- **Five texts have no Cyrillic** and are listed by key: «Telegram», «Codex», «Termius Dark», «Wi-Fi», «Git».

**The trace of one warm start** (staged builds, Russian, the setting at `legacy`; the method of S4 above). The column
«main» is the staged build of #152's branch, with `ru.json` as on main:

| | 1.2.0 | main | #161 |
|---|---|---|---|
| modules before the first window | 120 | 121 | 121 |
| their own time, all together | 141.9 ms | 136.6 ms | 134.8 ms |
| file resolution | 44.0 ms in 375 calls | 41.1 ms in 392 | 41.2 ms in 392 |
| `ru.json`, read and parsed | not there | 0.89 + 0.68 ms (87,692 bytes) | 1.12 + 0.80 ms (116,028 bytes) |

- Only in #161 against 1.2.0: `dist/main/ipc/links.js` (0.99 ms) and `dist/main/pages.js` (0.26 ms), both of S4. Only
  in 1.2.0: `plugins/automations/lang.js` (0.20 ms). Against main: the same modules.
- Main reads `ru.json` before the first window for its title, under Russian only. That file is what grew.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr2\`: the table «key, the text in the page, `ru.json`» (`table-ru.tsv`, 410
rows, all equal), the red runs, `trace\`.

**Deferred:** the texts of the project window (`project-page.js`, `index.html`, `terminal.js`) come with its own steps.

**Main's ci run on the merge of #161:** 49854731477 on `0e3d6ec`, green in attempt 1.

**Main's ci run on the merge of #163:** 49851957652 on `6ebc109`, green in attempt 1.

### The shared layer: look, language, icons, states, keys (PR 3, #167)

What every new page has around its screen. The pages are still empty frames and the default stays `legacy`. Nothing that main
runs at its start changed (`contract/shapes.ts`: two comments), so there is no trace.

- **`shared/shell.ts`** runs before the mount: the copy of the old keys, the first read, the look, the language, the own icons,
  the names for the plugins. After `settings:changed` it asks `settings:first` once with `parts: ['look', 'dict']`; the calls go
  one after another, so the last answer stays. An answer equal to the one before changes nothing.
- **S1 `look.ts`, S5 `states.ts`.** The same `<html>` as `theme.js` on every look of main and every change from one to another.
- **S2 `moved.ts`.** T7 runs the old block and the new function on the same 300 key sets.
- **S3 `i18n.ts`.** `t`, `n` and `msg`, the key always a literal. Under Russian the page uses `ru.json`; `window.I18n` still
  answers the plugins as before (`lang()` is '', the text of the call). The title of the projects window is translated.
- **S4 `icons.ts`, `icons-data.ts`, `svg.ts`.** Effect's `Html` takes no markup, so the drawings are read into elements. The data
  was taken out of `icons.js` by a script. A broken picture of a project gives way to its icon in the component `ProjectArt`.
- **S6 `keys.ts`:** `isMac`, `mod`, `zoom`. **S13, S14 `settings.ts`:** the settings of the page, `changeSettings`, the steps of
  the window's zoom. `media.ts`: a width of the window, looked at on `resize` too (a hidden window gets the event of
  `matchMedia` only with a frame, t2171).
- **`globals.ts`** (§6.3): `window.I18n`, `Theme`, `Icons`. `projects.html` loads `ui.css` and has the class `projwin`.
- **The keys test is narrower and not weaker.** In `renderer/next/` a key is the literal first argument of `t(`, `n(`, `msg(`; before,
  any dotted string beside a text. A new test finds what would slip past: a key that is no literal, a renamed function, a key
  outside such a call. A key without a translation, put in a call and in a table for a try, was red.
- **`renderer-adapter-only.test.mts`:** the quoted name `'kermach.moved'` no longer counts as a read of the bridge;
  `${kermach.x}` still does.

**Red first:** `pages-look.cjs` on the empty pages (no colours, no language, no names for the plugins) and T7 without `moved.ts`.
One expectation of the first commit was wrong and is corrected: a window that was never shown may call itself visible, so
`k-hidden` is compared with `document.hidden`, and the change is played. The unit tests came with the code: they run the legacy
file and the new module on the same input. `renderer-shell.test.mts` (the calls at the start and after each event, what a component
then draws) was red on five faults put into `shell.ts` one at a time, and the `k-hidden` check on the page without its listener.

**Departures from the design note.**
- The settings are an atom, not a query (§1.2): the event brings the whole object, and a query would add a `settings:get`.
- If the repeated `settings:first` fails, the page keeps its look and language; the legacy page would drop both.
- `<html lang>` is always set (`en` without a dictionary, `ru` under Russian); `i18n.js` takes it off in both cases.
- A theme without `warn` gives the base colour of «needs an answer»; `theme.js` left the colour of the theme before.

**Not proven:** `tilePNG` (the picture for the taskbar) has no test; no page calls it yet. `mediaAtom` has only a unit test with a played `resize`. The twins
of the transcripts with the new page start with PR 6.

*Later (18.12):* `tilePNG` has its test since #261 (request 6); the paragraph above stays as it was written.

**Put off to S6–S7 (decided on 16.12.2026, see PR 9):** the rest of S6 (`tab`, `clip`, `tabCmd`, `project`) and the part of S14
about the terminal font. The projects window does not use them. The zoom keys of the window come with its keys (PR 8).

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Main's ci run on the merge of #167:** 49867582847 on `f80fd72`, green in attempt 1.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr3\`.

### The menu and the dialogs (PR 4, #170)

The menu, the frame of a dialog, «Color and icon», «Rename» and the question «Are you sure?» (inventory S7–S11) as components
in `renderer/next/src/shared/`. No page draws them yet: the screens of PR 7, 9 and 10 do. The default stays `legacy`, and
nothing that main runs at its start changed, so there is no trace.

- **How a screen calls them.** It keeps what is open in its own model, draws the component while it is open, and closes it on the
  event `Closed`: `menu.ts` (`{ id }`), `rename.ts` (`{ name }`), `confirm.ts` (`{ yes }`), `color-icon.ts` (`{ look }`). Cancelled is
  `null` (`false` for the question). A dialog of its own fills the slots of `modal.ts`. The first lines of each file show the call.
- **A screen draws them at its root, not in a header or a row.** They are in the top layer of the page, so the place does not cut
  or cover them, but the size and the spacing of letters still come from the parent, and the themes set those on `<body>`.
- **`surface.ts`** holds what they share: Esc and Enter are heard before the page and do not reach it, one is open at a time, the
  first focus. The shortcuts of the page see `modal: true` meanwhile.
- **The CSS** is two verbatim copies in `shared/css/` (§8.2, Q6): of `dialogs.js` and of the «New project» dialog (a third one, of
  `projects.html`, was taken out by PR 7). `renderer-css.test.mts` compares each with its legacy text. The dialogs take only `dialogs.css`; they lean on a
  few rules of the `<style>` of `projects.html` (`box-sizing`, `.bbtn`, `[hidden]`), which the page of a screen has to have.
  The projects window takes them from its own `projects/page.css` (#169).
- **An own icon** goes to main through two commands that `ColorIcon` brings itself (`own-icons.ts`). The answer of `tabIcons:add` has a
  field `id` that the contract does not name; the command reads it with a check, and the contract stays as it is.
- **D-038** records the three differences of PR 3 named above. **D-039:** a picture file that is not taken says why.
- **A new key of a dictionary turns the transcripts red.** The baseline of the session `settings` holds the whole Ukrainian
  dictionary, so the three new keys made `transcripts (2)` red in the first ci run of #170 (49876735632). No baseline was recorded
  again. `divergences.json` has a new form of entry, `insert`: it names each new key with its text and its place, and any other
  difference stays red. A later PR that adds keys needs an entry of its own.
- **The testids** `menu.item`, `dialog.root`, `dialog.field`, `dialog.ok`, `dialog.cancel`: the list of those not drawn yet is empty.

**Red first:** the unit tests, the CSS test and the testids test, in the first commit.

**Checked in a hidden window:** `test/smoke/dialogs-next.cjs`, a new phase of `run-pages.cjs`, on a page of its own that is built for the
run and never staged: the place of the menu, real presses of Esc and Enter, the focus, a dialog opened by an item of a menu, a png
and an svg read and shrunk. Once by hand the four were laid beside the legacy ones at 900x700 in the five looks (none, kermach, termius,
deck, glass): the same elements, the same places, the same 19 properties of each. That comparison is not in the repository.

**Not proven:** the system's window for a file and the system's colour picker were not opened (the check answers for them). The
own icon went through the fake bridge here; `pages-look.cjs` adds one through main, without the dialog. `window.Dialogs` for the plugins
is not there: the design note has it in S7 (§9).

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Main's ci run on the merge of #170:** 49885596390 on `4b852f3`, green in attempt 1, 0 repeats.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr4\`.

### The frame of the window and the list of projects (PR 6, #169)

Inventory rows W1, W2, W3, W5, W10, W14, W15, W20. The default stays `legacy`. Nothing that main runs at its start changed, so
there is no trace.

- **`projects/frame.ts`** is the root: the window's buttons, the counts, the error bar, the list. `feed.ts` has the numbers and the
  blocks, `list.ts`, `row.ts`, `tile.ts` draw them: the table and the tiles of the new looks, the row of two lines and the older
  tile of the other themes.
- **W2.** A burst of `projects:changed` is one question and one redraw; the pause of 250 ms is the rule of the EventHub.
- **W3.** Main sends no event after `projects:mode`, so the window keeps the answer until the next list.
- **W10, `order.ts`.** The order is taken again half a second after the window came to the front, if the mouse was not pressed, and
  at once when the window is hidden.
- **The styles.** `projects/page.css` has the rules of the `<style>` of `projects.html`, in the same place between the two sheets. A
  test holds the two together. `ui-studio.css` has rules for a child of `<body>`; the page repeats them for the list.
- **The build check** looked for the text `fetch(` and met `prefetch(`, a method of every effect/ui query. It now looks for a call
  named exactly `fetch`; a test holds both sides.

**Red first:** a project's picture in its row, and the burst. The assertion of the burst counted every commit of the renderer. One of
them only marks the query as waiting and changes nothing on the page, so the test now names the changes of each redraw.

**The new window against the old one:** `pages-list.cjs`, two new phases of `run-pages.cjs`. Both pages get the same made-up list in a
hidden window: 6 looks, 2 widths, 4 states, 48 in all. Each element is compared: classes, text, tooltip, place, attributes, 33 computed styles.
It was red on a real fault: 8 px of padding in the list instead of 16, because a style sheet knows this window by `#barTools`.

**`mediaAtom` in a real hidden window:** the width crossed 900 px three times and the page followed each time, before any picture was
taken. The change event of `matchMedia` came all three times too, so the run does not show that `resize` alone is enough; the unit
test does.

**The places of the next parts:** the header in `#bar` and `#barTools` (PR 7), the search in `#bar` and its count in `#total` (PR 8),
the sections in `#secs` (PR 9), the menu on the row and the tile (PR 10). `LATER` in `pages-list.cjs` lists what is taken out of the
legacy page for the comparison; each part takes its own line out. The twins of the transcripts start with PR 7, not here.

**Not proven:** the theme Glass: main offers it on macOS only, and CI runs this check on Windows only; the native buttons of macOS (only the mark on `<html>`).

**Put off:** collapsing a group and its tooltip (PR 9); the colour dialog, the highlight and the scroll after "Add folder" (PR 10). The
saved section is not applied until PR 9: the window shows all projects.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Main's ci run on the merge of #169:** 49882479527 on `745bb6b`, green in attempt 1.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr6\`, with pictures of the old and the new window side by side.

### The header of the projects window and the first twin, `start` (PR 7)

Inventory rows W16, W17, W18 and the checks T4 and T5. The default stays `legacy`. Nothing that main runs at its start changed, so
there is no trace.

- **`projects/header.ts`** is a component of its own in `#barTools`: the sections, the counters, the menu «...», «Stop all». It tells the
  window two things about a press, `Pressed` and `Failed`; the bar of errors stays the window's.
- **What does not fit** (`fit.ts`). `foldOf` is a pure function: the shortest beginning of the steps with which the header fits. The steps
  are taken on the real elements in one go, as `fit()` of the legacy page does, on a timer, because a hidden window has no frames. The
  same measuring says whether the hint «Ctrl K» has room; PR 8 measured it apart, and both widths depend on each other.
- **When the plugins are asked** (`asks.ts`), by the rules of the legacy page. «Waiting for you»: at once, then one call per 1.5 s, and the
  first event of a pause decides how: a change of the projects asks for a fresh look, any other event takes what the plugin has.
  «Tasks»: on the plugin's event, on focus, and every 30 s in a window that is seen. «Automations»: on the plugin's event and on
  `settings:changed`. A plugin that is off has no button.
- **D-041:** an error of «Automations» and «Dashboard» is shown, not swallowed. «Stop all» is on again after a call that got no answer.
- **One copy of the styles.** `projects/page.css` stays, with its test against `projects.html`; `shared/css/projects.css`, which no page
  used, is gone.

**The first twin.** `test/transcripts/next/start.cjs` runs the recorded session `start` with the projects window on the new page
(`--pages=projects:next,project:legacy`). The baseline is not touched, and `folded.json` got nothing: its pairs were there. Seven
entries of `divergences.json`, all with `"pages": "next"`:

| Entry | What differs | Why |
| --- | --- | --- |
| D-034, 1 | the call `storage:legacy`, answered `{}` | the page of `kermach-app://` has a localStorage of its own, so the preload asks for the old one (t1409) |
| D-034, 2 | the message `storage:legacy-done` | the same carry-over, done |
| D-034, 3 | two lines «перенос localStorage» in main.log | the same |
| D-034, 4 and 5 | the file `legacy-storage.done` in the data folder, steps `open` and `quit` | the mark of the carry-over. The entry holds the whole list of the folder; a test holds it to the baseline plus this one file |
| D-036 | `settings:first` in the place of the single reads | the first read is one call |
| D-037 | the Russian dictionary, `null` in the baseline | the new page has English texts in its code |

The entry of D-037 held the whole of `ru.json` until #195. Now it names the file, so a PR that adds or changes a Russian text writes nothing there.

**Red first, as the owners asked.** The twin was committed red before the header. With the header and the entries of D-034 and D-036 it
was red on `settings:dict` alone (`twin-red-2-D-037-dictionary.txt`); the entry of D-037 is the next commit. The unit tests of the header
were red before its code.

**T4 and T5** have a second run in `test:smoke`, with `--pages=projects:next,project:legacy`, and check which page the projects window
loaded. §7.4 of the design says `--pages=next` for them; the new project page is empty until S7, so they get the pages that S5 ships.

**The new window against the old one:** `pages-list.cjs` has the header in three looks and six widths (1000 to 480 px) and the open menu
«...», 122 states in all, equal to the legacy page. The same sections go into the menu in the same order. With two steps swapped in
`fit.ts` on purpose it is red. `LATER` now has only «+ Project», its menu and the sections.

**Changes to shared checks.**
- `pages-list.cjs`: a change of the width waits for the page's own `resize`; without pictures the legacy page could be read before it had
  fitted its header. The plugins' answers come from the check, and the windows of the buttons are not opened.
- `renderer-css.test.mts`: the comparison of `shared/css/projects.css` left with the file. It was letter by letter; the test of `page.css`
  compares the rules without comments.
- `renderer-projects.test.mts`: the tests of the query `HistoryWaits` are tests of the function `historyWaits` now. The window asks with a
  pause and with `fresh`, which a query cannot carry. The case «a fresh answer goes into the cache» left with the cache.
- `app-smoke.cjs`, `listeners.cjs`, `run.cjs`: the key `--pages`. Nothing they checked before is gone.

**Not proven:** «Stop all» with the system's question and a real stop. In the check main's answer is replaced by «no». The native buttons of
macOS beside the header.

**Put off:** the button «Settings» does nothing yet, its dialog is PR 11. «+ Project» is PR 10.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Main's ci run on the merge of #174:** 49900861154 on `1df23fc`, green in attempt 1; repeats («start 2 of 3»): 0.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr7\`: the red and the green output of the twin, and pictures of the old and the new window side by
side, wide and narrow, with the menu.

### Search, keys, opening and zoom of the projects window (PR 8)

Inventory rows W4, W9, W19 and the keys of §7.1 (Ctrl K, Esc in the search, the arrows, Enter, Ctrl with plus, minus, 0). The default stays
`legacy`. Nothing that main runs at its start changed, so there is no trace.

- **The field** (`projects/search.ts`) is the label `#search` with the magnifier, `#q` and the hint `#qKbd` in `#bar`, before `#barTools`.
  The text is in the model; `Typed` clears the chosen project, Esc in the field clears both. The focus goes to the field from code, not by
  `autofocus` (t897). The hint hides under 240 px of the field; since PR 7 the header measures it (`fit.ts`).
- **What it finds** (`feed.ts` `found`, `blocksOf` with a query): the name or the path, in any case, trimmed. `#total` says «N of M found»,
  the agents and those who wait are not counted, the section name is empty, a collapsed group shows what was found, empty groups are gone. A
  search with no result is the phrase and «Clear search» in the new looks, the phrase only in the others.
- **The second click of a double click** (`open.ts`) opens nothing (t2168). The click of effect/ui carries no `detail`, so a listener of the
  window, in the capture phase, keeps the place of the click in its series, and the row's handler reads it when the click comes. The red test is the first commit.
- **Arrows, Enter, Ctrl K** (`keyboard.ts`): one listener of the document. The keys belong to a dialog or a menu while one is open
  (`.dlg, .dlg-menu`); the arrows and Enter go to the list when the focus is on the page, in the field or in the list, not on a button of
  the bar. In the table the next row is the next in the order of the page; in the tiles up and down ask the page where the tiles stand
  (one command, `ReadBoxes`), and `nextOf` picks the nearest row and, in it, the tile nearest by its middle. Left and right are for the
  tiles with a project chosen. The chosen project is an id, so a new list keeps it. `Reveal` scrolls it into view and gives the focus back to the field.
- **Zoom** (W19): a listener of the document in the capture phase; `zoom` and `zoomPatch` of the shared layer; a change of the setting goes
  at once, so a second press steps again before main answers. The old page took the key only after it had read its settings; the new one
  asks for them after it is mounted, and takes the key at once. So before they are read, or after a read that failed, the new page takes the key and the old one does not.
  In both the zoom does not change, and the window has no menu that could act on the key, so a person sees no difference (read from the code, not run).
- **D-040:** the placeholder follows the look from the first paint; the legacy page can keep the older text after a start in a new look.
- **The tests of the list** now give the page the fake sources of document and window events and the host: the page listens through them.

**Red first:** W9 (the second click opens nothing) in the first commit; the twin of T1 in the second, red on «окно проекта открылось»
(`s5-proof/pr8/t1-red.txt`), because a click on a row did nothing on the new page yet.

**The twins.** `rowOf(id)` (`test/golden/ported/_lib/projects-row.js`) finds a row by `data-testid` under `--pages=next` or `projects:next`, by the old class
otherwise. `run-ui.js` hands `--pages` on to the check; `ported.cjs` has a row for the twin of T1 (`t1315-moved`) and of T2 (`t-warm-tab`),
both on `projects:next,project:legacy`. The assertions of T1 and T2 are not changed. T2 is skipped on GitHub's runners (the screen is narrow)
and was run here.

**The new window against the old one:** `pages-list.cjs` has four more states per look and width, 8 in all: a query that finds projects in three
blocks (one of them a collapsed group), a project chosen by the arrows in the table and in the tiles (the second arrow in the tiles needs the places), and nothing found.
6 looks, 2 widths, 8 states, 96 in all, equal to the legacy page. `LATER` lost the line for the search (`#bar > *` is now `#bar > :not(#search)`);
the compared set grew, none of it is compared less. The page's `input` has its `value` in the comparison. The look is changed once before the first comparison (D-040).

**Not proven:** the focus of a hidden window (it follows no real key), the key of a real keyboard layout (the tests use `code`).
A dialog or a menu keeps the arrows from the list through the class names only; the dialogs of the page come with PR 10.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Main's ci run on the merge of #173:** 49897688014 on `5a45b45`, green in attempt 1; repeats («start 2 of 3»): 0.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr8\`, with pictures of the old and the new window side by side (the search open, a project chosen).

### The sections, the groups and the drag of the projects window (PR 9)

Inventory rows W6, W7, W8, the group menu of §7.2 and the keys of the column (§7.1). The default stays `legacy`. Nothing that main runs at
its start changed, so there is no trace.

- **The column** (`projects/sections.ts`) is in `#secs`, for the new looks. Under 900 px it waits behind `#secBtn` and opens over the list; a
  choice, Esc, a press outside and a wide window close it. The rows are told apart by `data-sec`, as before. The saved section opens with
  the window; a saved group that is gone is «All projects».
- **The groups** (`projects/groups.ts`): the menu of a group, «New group», «Collapse unpinned». What is open over the page is one value,
  `Popup`: a menu, a name, a question. The menu and the dialogs of a project (PR 10) are its next cases.
- **Collapsing.** Main sends no event after `projects:collapse`, so the window keeps its answer till it closes. A list that came late could
  otherwise shut a group that was just opened. Main of today sends no such list: it reads what is collapsed right before it answers. So nothing
  differs from the legacy page here.
- **The drag** (`projects/drag.ts`) is one stream over the listeners of the window: effect/ui gives no `mousemove` of the document and no
  `buttons`. The stream tells the window three things: what is held, what is under it when that changes, and the end. The ghost follows
  the mouse by itself. While something is held, the view draws the list as it was at the start, and the drop looks in the newest one.
- **The arrows and Enter** wait while a project is held, as in the legacy page.
- **The name dialog** (`shared/rename.ts`, from PR 4): its button «Done» was off from the start when the name was empty. The legacy
  dialog turns it off only after something is typed. «New group» starts with no name, so the comparison of the two windows found it; it
  is now as it was.

**Red first:** two tests of W8 in the first commit, red on their assertions: a new list was drawn during a drag, and nothing was dragged at
all, so there was nothing for Esc to cancel (`s5-proof/pr9/red-W8.txt`).

**The new window against the old one:** two new phases of `run-pages.cjs`, `side-old` and `side-new`. Both pages get the same clicks, keys
and mouse events in a hidden window, 83 states: the sections in two looks and two widths, the open column, its keys, collapsing, the menu
from its three places, the dialogs, a project dropped on a group, on a row of the column, outside and on its own block, the order of the
groups, Esc, and a button released outside the window. After each step the check compares what is painted, the focus, and, with their
arguments, the calls about the groups, the sections and the projects, and `projects:open`. `projects:list` is not compared. `LATER` now has only «+ Project» and its menu.

**Changes to shared checks.**
- `pages-list.cjs`, «the place of the sections follows the width» (and its unit test), looks at where `#newGroup` stands, not at whether
  `nav#secs` exists. The new page always has an empty `nav`, or the column would have nowhere to open in a narrow window. The fault of
  t2171, for which the check was written, was «New group» in the wrong place, so it still catches that.
- `pages-list.cjs`: of a part that is hidden only the part itself is compared, without what is inside. The legacy page leaves old rows in a
  column that an older look has hidden (D-044). What a hidden column holds is no longer compared.
- `pages-list.cjs`: `data-focus`, a name that only the new page has, and the attribute `value` are left out of the attributes. What a field
  holds is compared on its own, as before.
- In the phases `side-*` the mouse leaves the page before a comparison, except while something is dragged. A hidden window lights what
  comes under a mouse that stands still at a time of its own. How a row looks under the mouse is compared only in a drag.

**Moved from S5 to S6–S7, decided on 16.12.2026.** The old project window works with all of them as before.

| Row | Goes to | Why |
| --- | --- | --- |
| S26, paste cleanup | S6 | `projects.html` does not load `paste-safe.js`. The terminal and the browser use it |
| S12, «Context window» | S7 | it is in the menu of a Claude tab, and the projects window has no tabs |
| the rest of S6 (`tab`, `clip`, `tabCmd`, `project`) and of S14 (the terminal font) | S6 and S7 | the projects window has no tabs and no terminal |

**Not proven:** a drag by a person's hand in a visible window; the events came from the check. macOS: the code has no branch of its own for it.

**Put off to PR 10:** the menu of a project with «New group…» in it, and the return to «All projects» after «Add folder».

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr9\`: the red output, and pictures of the old and the new window side by side: the column in a wide
window, the open column in a narrow one, a project and a group being dragged.

**Main's ci run on the merge of #177:** 49914422238 on `9cc0c9d`, green in attempt 1; repeats («start 2 of 3»): 0.

### The menu of a project, «Add folder» and «New project» (PR 10)

Inventory rows W11, W12, W13, the menu of a project and the menu «+ Project» of §7.2. The default stays `legacy`. Nothing that main runs at
its start changed, so there is no trace.

- **The menu of a project** (`projects/project-menu.ts`) opens by a right click on a row or a tile. Main is asked three questions one after
  another, as before: can it be copied, is it a copy, can its history be turned on. The menu opens with the last answer.
- **One right click or one press of a button is one task** of the window. It lives until main's last answer. So a copy that takes a minute
  still opens when another menu was opened meanwhile, and what went wrong is still told. PR 9 expected the menu to be one more case of its
  `Popup`; that holds one thing at a time, and a new menu would have dropped the answer.
- **«Delete copy»** asks again when main names unsaved files: 20 names and how many more. Only «Delete anyway» sends the second call, with `force`.
- **«Add folder»** (`projects/add-project.ts`): the window goes to «All projects», the search is cleared, a collapsed block is opened, and then
  the list scrolls to the project. For a new folder «Color, icon and name» opens. It replaces the simple one of PR 6.
- **«New project»** (`projects/new-project.ts`): the folder follows the name until it is changed by hand, the variant sets the history. Enter
  creates from a field and from the check box, and from nowhere else, as before.
- **A new copy stays last in its block**, as before. 1.3.0 reads the list between the making and the opening. Here the next list can come after the
  opening, with the new time, so the window takes the place from main's answer (a test was red first).
- **The list does not anchor its scroll.** 1.3.0 draws the rows anew, so the list stays as far as it was scrolled when a block above opens. Here the rows
  live on and the browser would move the list. `overflow-anchor: none` keeps it as it was.

**D-043, a difference a person can see.** The plus on the button «New project» of the older looks takes the colour of a new look at once. In 1.3.0 it keeps
the old colour until the language changes or the window is opened again.

**Red first:** deleting a copy with unsaved files asks a second question and names them (W11), in the first commit (`s5-proof/pr10/red-w11.txt`).

**The new window against the old one:** two new phases of `run-pages.cjs`, `menu-old` and `menu-new`, with `test/smoke/pages-menu.cjs`. Both pages get the same
clicks and keys in a hidden window, 59 steps in three looks. Main is the real one: projects are added, made, copied and deleted, with git, in the folder of the
run. The window of the system that asks for a folder is replaced. Each step compares what is painted, the calls that change something and those for the folder and the variants,
with their arguments, the focus, the text of the error, and, where files change, the disk. `projects:list` and the three questions before the menu
(`canCopy`, `isCopy`, `canHistory`) are not compared as calls; the items of the menu that follow from them are. This also proves what PR 8 left open: under an open menu or dialog the arrows, Enter and Esc go to it,
not to the list.

**Changes to shared checks.**
- `pages-list.cjs`: `LATER` is gone. Nothing is taken out of the legacy page any more, so the comparison grew by «+ Project», «New project» and «Add folder».
- `pages-list.cjs`: on the legacy page the drawing of the plus of «New project» is replaced by the one beside it, because of D-043. A wrong drawing or colour of
  that one plus is no longer caught there. The unit test of D-043 holds its colour, and that it is the same as that of «Add folder».
- `painted.cjs` is the comparison of PR 9, moved to a file for the two probes. The attributes `checked` and `type` are left out of the attributes; for an `input` both
  are compared on their own. The `type` of a button is no longer compared, in the phases `list-*` and `side-*` too.
- `renderer-projects-header.test.mts`: the expected order of the buttons has the three new ones.

**A fault of PR 7 and PR 8 found on the way.** With unseen runs the button «…» gets a dot when «Automations» goes into it, and the dot is 12 px wide. The page
added it after the measuring, so in a window of 760 px the hint «Ctrl K» could stay where 1.3.0 hides it, until the next `resize`. `fit.ts` now measures with
the dot. 1.3.0 does so only when an earlier measuring has left the dot there. So a window that opens narrow with unseen runs can differ by one section or by the hint until its size changes: D-045. `pages-list.cjs` was red on it at 760 px (`s5-proof/pr10/list-merged.txt`) and is green. Whether the check saw it depended on
the timing of the `resize` events, so earlier runs could be green with the fault. The unit test of D-045 holds it without `resize`.

**Not proven:** the system's own window that asks for a folder (the check answers for it); macOS.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr10\`: the red output, the output of the probes, and in `pairs\` the old and the new window side by side: the menu of a
project, the menu «+ Project», «New project», the second question of «Delete copy».

**CI.** Run 49921212204 of #178 was red in attempts 1 and 2 (`static` and `transcripts (1)`) and green in attempt 3; frappe64 started it again. Both reds were
races of the checks, and #180 fixes them. Main's ci run on the merge of #178: 49932506036 on `e8127da`, green in attempt 1.

### The window «Settings», part 1: look, general, plugins (PR 11)

Inventory rows S15–S18: the frame of the window and the sections «Appearance», «General», «Plugins», in
`renderer/next/src/shared/settings/`. No page opens it yet: the button «Settings» of the
header (PR 7) is to be connected to it by the next part. The default stays `legacy`, and nothing that
main runs at its start changed, so there is no trace.

- **How a screen opens it:** `model.settings && SettingsWindow(h, { onEmit: { Closed: () => Msg.ClosedSettings() } })`, at the root of
  the screen, like the dialogs of PR 4.
- **The pattern of a section**, for PR 12 and 13 (the same is at the top of `dialog.ts`):
  - *A section* is a file with one component of `SectionProps` whose root is `pane(h, id, shown, …cards)`, and one line in `SECTIONS`.
  - *It reads* the settings by `reads: { settings: Settings }`. The props carry only what several sections need and the window asks once:
    the plugins and the colour schemes. What one section needs it asks itself, in its `init`: all sections are made when the window
    opens, so a typed text stays when the person goes to another one.
  - *It writes* with `SettingsChange.make({ patch })`, the changed keys only. The page has the new value before main answers, so the model
    holds no copy of the settings, only a text that is being typed (`null`: the field shows the settings).
  - *Its questions to main* are commands in `adapter/settings.ts`.
  - *Its texts* are `t('dialogs.…', 'English')` with the keys of the legacy window. *Its testids* are `settings.<thing>`; the element of a
    list has its id in `data-id` or `data-plugin`.
  - *Its `Case`s* are in `settings.cases.ts`: the layer is `settingsPage({ …changed settings })`. The unit test mounts each of them.
- **Not there yet, and not shown as empty:** «Browser» and «Agents» (PR 12); «API credits», «Telegram» and the bottom of the window with the
  version, the update and «Stop everything» (PR 13). `LATER` and `LATER_CALLS` in `settings-next.cjs` name them; each part takes its own
  lines out.
- **D-042, the one difference a person can see.** The cursor is in the field of a number, nothing is typed, and another window changes that
  number: the new field shows the new number. The legacy one keeps the old number, and Enter writes it back over the change.
- **Kept as it was: Enter in the field of a folder** does not write the folder. The frame of the window hears the key first and sends the
  font size of the terminal; the folder is written when the field is left. The legacy code has a handler of its own for that Enter, and it
  is never reached.
- **The calls.** The same in the same order, but for the question `term:sleepState`, which changes nothing. PR 13 meets it in the twin of
  the session `settings`:

  | What happens | Legacy | New |
  |---|---|---|
  | The window opens | once before `plugins:list`, once after it, once after `agents:list` | three times after `plugins:list` (twice until the twin of `settings`) |
  | A change made here | once before `settings:set`, once after | twice after |
  | A write of the value that is already there (Tab after Enter in the font, Enter in a folder) | 2 | 1 |
  | A change of another window | 1 | 2 |
  | «Browser» refused | 1 | 0 |

**Red first:** S15, a change goes at once in one `settings:set` and there is no «Apply».

**The new window against the old one:** `test/smoke/settings-next.cjs`, a new phase of `run-pages.cjs`. Two pages are built for the run and never
staged: one loads the legacy `dialogs.js` with its neighbours, the other the new window. Both have the same made-up main, with the
program's own looks, dictionaries, plugins and schemes. First 49 steps with real presses (every field, Enter, Tab, Esc, a wrong folder,
a change of another window, «Browser» refused and agreed, four languages), then 14 looks of each section, at 980x700 and at 980x480, at
the top and scrolled to the end. After each step the classes, texts, tooltips, places, fields, focus, scroll and 30 computed styles are
equal, and the calls. It was red on a real fault: the class of the text «Never» was not the one of the style sheet.
Pictures of the pairs, by hand, are equal point by point, but for the blinking cursor of a field and the theme Glass: there up to 50
points of a picture differ by up to 4 of 255, the same in each run. Why is not known.

**What this check does not judge:** the attributes `data-z`, `data-w`, `data-bad` and `data-ids`, which the legacy code keeps for itself and
the new window does not have; `lang` of `<html>` in Russian (the legacy page has none, the new one says `ru`); the number and the place of
`term:sleepState` (only that it comes after a write); what `LATER` and `LATER_CALLS` name.

**Not proven:** the list of a `<select>` and the window for a folder belong to the system; the check answers for them. Whether the look
of the page behind the window changes with the theme is the matter of `pages-look.cjs`, not of this check.

**For the owners:** the contract of `plugins:list` does not name the fields `own` and `hasMain`, which main sends for a person's own plugin.
The section reads them with a check, and the contract stays as it is.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr11\`, with pictures of the old and the new window side by side.

**Main's ci run on the merge of #175 (PR 11):** 49920644163 on `7cd5e16`, green in attempt 1, repeats 0.

### The window «Settings», part 2: «Browser», «Agents», and the window of the agents (PR 12)

Inventory rows S19, S20, S21. Files: `shared/settings/browser.ts`, `shared/settings/agents.ts`, `shared/agents-dialog.ts`; the commands in
`adapter/settings.ts` (`BrowserViews`, `BrowserViewsSet`, `AgentsList`, `CodexHookStatus`, `CodexHookRecheck`, `ClipWrite`, `LinkOpen`). The default stays
`legacy` and nothing that main runs at its start changed, so there is no trace.

- **«Browser» (S19).** The sizes of «Mobile» and «Tablet», the own sizes (name, width by height, delete, «Add»; no more than 8 with the two,
  the button is off at eight), a number from 200 to 4000. A wrong number or an empty name is not sent: the field goes red for 3 s and has the old
  text. The write is `plugin.call('browser', 'browser:views-set', …)`: a part of the views for «Mobile» and «Tablet», the whole list for
  the own sizes (counted from the list that was sent, not from the last answer, t1226). The fields take what main answers. While the plugin is off, the
  section says so. **«Reset» is not part of this section:** in the legacy code (`dialogs.js:688-806`) the section has no «Reset»; the
  «Reset» of the window does not touch the sizes (they are not in `DEFAULTS`). Nothing was added for it.
- **«Agents» (S20).** The found agents are rows: the built-in ones are fixed, the others have a switch that writes `settings.agents`.
  «Manage…» and «Connect an agent…» do not open anything themselves: the window tells its host with the event `OpenAgents { focus }`
  (`focus` is the id of the row, or `new`), as `openAgents` of the legacy window, which closes «Settings» and opens the agents. The
  button «Settings» of the header is connected to the window by PR 13; until then only `settings.probe.ts` hosts it. The hook line of Codex
  shows `codexHook.status`; «Check again» is off while it asks and shows the answer or the text of a refusal.
- **The window of the agents (S21).** The whole catalogue, the installed first. For one that is not installed: the line for PowerShell, or for macOS
  and Linux, the page of the agent. The table `INSTALL` is copied from `dialogs.js` and a test holds the two equal. «Copy» sends the command to
  `clipWrite` (the button says «Copied» for 1.5 s); a page is opened with `openLink` only when its address is in the table. The row the window was
  opened for is marked and shown after the first frame, as in the legacy window.

**Red first:** S19, after a refusal of main the field has the old number again (`s5-proof/pr12/red-run.txt`). The first commit is only this test.

**The new window against the old one:** `settings-next.cjs` has 27 new steps (now 77): the sizes (typed, wrong, refused by main, taken again), an own size
added, named, sized, five more, deleted; «Agents»: a switch, the hook not made yet, «Check again» and its answer, «Manage…», copy, the page of an agent, «Add an
agent…». «Browser» and «Agents» are no longer in `LATER`, and `LATER_CALLS` has only the credits, Telegram, the update, the key and the version.
The made-up main (`settings-probe-main.ts`) answers as `plugins/browser/main.js` does (200–4000, six own sizes at most, the old views back for a
refused size) and can refuse a size or hold the answer of the hook. Pairs of pictures: `s5-proof/pr12/shots/` (`step-52`, `step-64`, others), the same point by point by eye.
Calls: `browser:views-set` is compared with its arguments (the id of an own size, made of the time, is cut out); the others by name.

**Changes to shared checks** (what they caught and no longer catch):
- `settings-next.cjs`, the questions at the opening of the window are compared in any order. Before, the order was held. The sections ask for what they show
  by themselves (the new one: plugins, the views, the agents, the hook; the legacy one: plugins, the agents, the hook, the views). It no longer catches a change of
  that order at the opening; every other step is still compared in order.
- `settings-next.cjs`, the `MARKUP` of the settling has the scroll of the body of the dialog; the steps «Manage…» and «Add an agent…» wait until the mark and the scroll are there (up to 5 s): in either window they
  come a frame after the window is laid out, later than the page settles (it failed on CI the other way round than on a laptop: the new window was the later one).
- `LATER_CALLS` lost `agents:list`, `codexHook:` and `plugin:call browser:views`: these calls are compared now.
- `renderer-settings.test.mts`: the count of the sections 3 became 5; the test «Browser» does not wait for exactly two `plugin:call` but for two of `browser:disable`
  (the section asks `browser:views` as well); the helper `settings` answers the three new reads by default. What these tests caught is kept.

**What a person sees, against the legacy window:** nothing differs in the steps above; no new entry in `divergence-register.md`. Differences that are not seen:
(1) the order of the questions at the opening (above); (2) a rejected `agents:list` or `codexHook:status` is asked up to three times (the adapter repeats a read), the
legacy window once; (3) the list of the own sizes is drawn anew at each answer of main, as in the legacy window, so a focus in a row is lost there too.
The inventory named «Reset» for S19: that was inexact and is corrected (the only `.reset` is the one of the whole window, `dialogs.js:1565`).

**Not proven:** the real clipboard and the real opening of a page (the made-up `clipWrite` and `openLink`); real agents (the list is made up); the
window opened by the button «Settings» (PR 13); the real `plugins/browser/main.js` behind `browser:views-set` (the made-up main copies its rules).

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr12\`.

**Main's ci run on the merge of #181 (PR 12):** 49941592517 on `64c8cec`, green in attempt 1, repeats 0.

### The window «Settings», part 3: «API credits», «Telegram» and the bottom of the window (PR 13)

Inventory rows S22, S23, S24, S25 and the button «Settings» of the header. Files: `shared/settings/credits.ts`, `shared/settings/telegram.ts`,
`shared/settings/footer.ts`; the commands in `adapter/settings.ts` (`ApiKeyGet`, `ApiKeySave`, `ApiKeyCheck`, `CreditGrants`, `TelegramOp`) and in `adapter/app.ts`
(`UpdateCheck`, `UpdateDownload`, `UpdateCancel`, `UpdateInstall`, `UpdateOpen`). The default stays `legacy`; nothing that main runs at its start changed, so there is no trace.

- **«API credits» (S22).** The key (saved, shown only masked, deleted), the command that gives the key, «Check» with its answer, the budget, the model, the
  grants (amount, from which day, expiry; added and deleted through `plugin.call('credits', 'credits:grants', …)`). Without the plugin `credits` the section says so.
- **«Telegram» (S23).** The token (masked after saving), the found chat and owner, the code for the group while there is no group, «New code», the minutes, «Check», «Delete».
- **The bottom (S24, S25).** The version (it comes with `settings:first`), «Check for updates» only on a click, the download with a bar and «Cancel», the question
  before the install, the page of the release, the error of the update; «Stop everything». Closing «Settings» sends `update:cancel` once, whatever the way (as the legacy window does at every
  close); whether an install is running is decided by main (t1648).
- **A key and a token are secret.** After the save they are only masked: the full value is neither in the markup nor in the model of the window nor in a call. A typed value
  lives in the model until main answers and is wiped on success; on an error the text stays (as in the legacy window). The tests use made-up values only.
- **The button «Settings» of the header** opens the window on the new page (`projects/frame.ts`); «Manage…» and «Connect an agent…» close it and open the window of the agents.

**Red first:** S24 (`renderer-settings.test.mts`, «Check for updates» asks main only on a click; `s5-proof/pr13/red-s24.txt`). The first commit is only this test.

**The new window against the old one:** `settings-next.cjs` has 37 new steps: the key typed, Enter, «Save», the command, «Check» (it works and it does not), the budget, the model,
a refusal of the save, the grants, «Telegram» (token, minutes, «New code», «Check», «Delete»), «Check for updates» (the latest, a new version, no connection), the download
with progress and «Cancel», the question, «Stop everything» (no, refused, done). `LATER` and `LATER_CALLS` are empty. The states for the pictures: no key, a key, a failed check,
a download running and done, an error of the update, Telegram without a group and with one, no plugin `credits`. The header button is a new step of `pages-menu.cjs` (window opened, Esc closed it, the focus is
on `body.projwin` in both pages).

**Changes to shared checks** (what they caught and no longer catch):
- `settings-next.cjs`: the walk over what is painted passes through an element with `display:contents` (the bottom of the new window is one such element); it caught a different
  nesting of the bottom, and now compares the boxes a person sees. `settings:version` is a question at the opening, so it moved from the later calls into the compared ones.
  Calls `settings:set {telegramOp}` do not ask the daemon for the sleep afterwards in either window, and are not counted among the settings that do.
- `painted.cjs`: the same pass through `display:contents`, and the hooks `data-id`, `data-plugin`, `data-z`, `data-w`, `data-bad`, `data-ids` are not compared inside `.dlg.set` (the new window has them, the legacy one does not; nobody sees them).
  It no longer catches a change of these attributes there.
- `renderer-settings.test.mts`: the buttons `.btns` are 3 (was 2: «Check for updates» is added), the sections are 7 (was 5), `settings:first` asks for `['schemes','version']`. What these tests caught is kept.

**What a person sees, against the legacy window:** nothing differs in the steps above; no new entry in `divergence-register.md`. Differences that are not seen: the hooks above;
a rejected read is asked up to three times (the adapter repeats a read), the legacy window once.

**The question of Enter (answered):** the suspicion is right. Enter in `.akey`, `.acmd`, `.tkey` (`dialogs.js:1398, 1400, 1451`) does not save, as in the folder field (`:338`, `:1329`):
`modal()` (`dialogs.js:337-338`) takes Enter on the document in the capture phase and stops it for anything but a button, so the handlers of the fields never run. The smoke steps «the key: Enter», «the command: Enter» and «the token: Enter» show it by a real key: neither window sends
`apikey:save` or `telegramOp`. The new window behaves the same; nothing was fixed.

**Not proven:** the real services (the API, Telegram, the download of the update, GitHub; main is made up); the model of the child components is not reached by a test (a test sees the markup, the model of the window,
the events and the calls); what the real plugin `credits` returns.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr13\`.

### The twin of the session `settings` (PR 13b)

Inventory rows S15, S16, S17, S22 and the button «Settings» of the header. The default stays `legacy`. Nothing that main runs at its start changed, so there is no trace.

`test/transcripts/next/settings.cjs` makes all 11 steps of the recorded session on the new page: the window opened by the button of the header, the language there and back, the zoom, the font,
the theme, the sound, the folder of new projects, the API key, «Close», the end. The baseline is not touched, and `folded.json` got nothing.

**A fault of the new page, found by the twin and mended.** At the opening 1.3.0 asks `term:sleepState` three times: when the window is drawn, when the plugins have come and when the agents have
come (`dialogs.js:1141`, `:1202`, `:1279`). The new page asked twice: the table of PR 11 did not know the third. Now «General» asks at each of the three, also when two of them come at once.
A person sees no difference: main answers from its memory, and the answer is the same.

**What differs on purpose**, all with `"pages": "next"`:

| Entry | Step | What differs | Why |
| --- | --- | --- | --- |
| D-034 | `open` | `storage:legacy` answered `{}`, `storage:legacy-done`, two lines in main.log | the carry-over of localStorage, as in `start` |
| D-034 | all 11 | the file `legacy-storage.done` | the mark is there from the first step. The test holds each list to the baseline plus this one file |
| D-036 | `open` | `settings:first` twice: at the start, and with `schemes` and `version` when «Settings» opens | in the place of the single reads |
| D-036 | `language-uk` to `projects-folder` | `settings:first` with `look` and `dict` | the page reads them again after `settings:changed`; the values are compared with the baseline's own reads |
| D-037 | `open`, `language-back` to `projects-folder` | the Russian dictionary | as in `start`. One entry serves the seven steps: it names them in `steps` |

There is no new entry in `divergence-register.md`: nothing that a person or a plugin sees differs.

**The order of the questions when «Settings» opens.** No check holds it. The replay compares the order within one channel, not across channels (`renderer-design.md` §7.3), and
`settings-next.cjs` compares the questions of the opening in any order. Read by hand from the records of the twin's local runs, the same in each:

- 1.3.0 (the baseline): `settings:schemes`, `term:sleepState`, `plugins:list`, `agents:list`, `codexHook:status`, `apikey:get`, `credits:grants`, `settings:set` (Telegram),
  `settings:version`, `browser:views`, `term:sleepState` twice.
- The new page: `settings:first` (`schemes`, `version`), `plugins:list`, `term:sleepState`, `agents:list`, `codexHook:status`, `apikey:get`, `credits:grants`, `settings:set` (Telegram),
  `term:sleepState`, `browser:views`, `term:sleepState`.
- So three things moved: the version is asked first, with the schemes, not after Telegram; the first `term:sleepState` comes after `plugins:list`, not before it; the second one comes before
  `browser:views`, not after it. The other questions go in the order of 1.3.0.

**Red first:** the twin, red only on the third `term:sleepState`, and the unit test of the three questions, in a commit before the fix.

**Changes to shared checks.**
- `replay.cjs`: an entry of `divergences.json` with a new answer may say `steps`, a list, in the place of `step`. The answer is compared as exactly as before; a step that is not named stays
  as the baseline has it. An empty list, `steps` beside `step`, and `steps` in an entry of another form are refused. Without it the dictionary would stand in the file seven times for this
  session alone.
- `transcripts-second-driver.test.mts`: a test of `steps`; the tests of D-034 and D-037 cover this twin too.
- `renderer-settings.test.mts`: the old test held two questions `term:sleepState` at the opening, now three. Two was the fault.

CI needed no change: `groups.cjs` gives the twin to the group 2, with its session.

**Not proven:** the sections «Plugins», «Browser», «Agents» and «Telegram» beyond their opening: of these four the session opens only «Plugins» and presses nothing there. The list of the language
is in «General», and the session changes it while that section is hidden. What is in the sections is tried by `settings-next.cjs`, with a made-up main.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Merged as `3056b14` (#189);** main's ci run on it: 49969581238, green in attempt 1, repeats («start N of 3») 0.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr13b\`.

### The twin of the session `projects-window` (PR 14)

Inventory rows W1, W2, W3, W6, W7, W8, W11, W12, W13. The default stays `legacy`. Nothing that main runs at its start changed, so there is no trace.

`test/transcripts/next/projects-window.cjs` makes all 17 steps of the recorded session on the new page of the projects window. The project windows that two
steps open are the legacy page. The baseline is not touched, and `folded.json` got nothing.

**Two faults of the new page, found by the twin and mended:**
- **A copy opened before the list was read.** 1.3.0 reads the list and then opens the copy. The new page opened it at once, so it was a matter of chance whether the
  list already had the time of the opening. Now a copy opens after the first list that has it. With `projects:open` made late by 150 ms the difference was gone, which
  shows the cause. This takes the place of «the window takes the place from main's answer» of PR 10.
- **The keys of `projects:create`** go in the order of 1.3.0. Main does not care; the comparison does.

**What differs on purpose**, all with `"pages": "next"`:

| Entry | Step | What differs | Why |
| --- | --- | --- | --- |
| D-034 | `open` | `storage:legacy` answered `{}`, `storage:legacy-done`, two lines in main.log | the carry-over of localStorage, as in `start` |
| D-034 | `open`, `add-folder-1`, `add-folder-2` | the file `legacy-storage.done` | the mark is there from the first step. A test holds each list to the baseline plus this one file |
| D-034 | `create` | the project window does not call `storage:legacy` and `storage:legacy-done` | the carry-over is made once, and the projects window has made it |
| D-034 | `create` | two lines «перенос localStorage» are gone from main.log | the same. The form `unlog` of `divergences.json` is new: it takes away one named line of one step and is refused if it takes away nothing |
| D-036 | `open` | `settings:first` in the place of the single reads | as in `start` |
| D-037 | `open` | the Russian dictionary | as in `start`. Since #195 each entry names the file `ru.json` |

**Not in the comparison, but seen:** the new page reads `projects:list` 15 times in the session, the legacy page 28 times. 1.3.0 reads it after each command of its own
and again on `projects:changed`; the new page reads it on the event. The comparison does not show it: by the rule `ASK_AGAIN` of `meaning.cjs` repeated reads with the same
arguments and the same answer count once in a step and window, because their number follows the timing of the events. `history.waits` is asked 13 times by both.

**D-046, differences a person can see:**
- If the list could not be read after a copy was made, 1.3.0 does not open the copy. The new page tries the reading twice more, 100 ms apart, and opens the copy;
  if all three fail, it opens it with the next list that has it (a unit test).
- If the list was read less than 250 ms before, the copy opens up to 250 ms later (concluded from the code).

**Red first:** the twin, and two unit tests of the faults, each in a commit before the fix.

**Changes to shared checks.**
- `renderer-projects-menu.test.mts`: two older tests of a copy now put the copy into the list and send `projects:changed`, as main does. They no longer hold that a copy opens without
  a list; that was the fault. The place of a new copy is still held.
- `transcripts-second-driver.test.mts`: the tests of D-034 and D-037 cover both twins, and fail for a twin that is not in them.
- `renderer-testids.test.mts` also holds the testids of the new helpers of `drive.cjs`.

CI needed no change: the job `transcripts` runs the twin in the group of its session.

Nothing here is for Rostyslav to do: both windows still open the old pages.

**Merged as `75c607c` (#183);** main's ci run on it: 49962952203, green in attempt 1, repeats («start N of 3») 0.

**Proof:** `D:\AI-PROJECTS\Kermach\s5-proof\pr14\`.

### The measure of the new pages (PR 15, #165, #168), not run

**PR 15 (#165), `perf-gate.cjs` for the A/B of the pages.** A second mode: one build, the sides `--pages legacy` and `--pages next`
(`--ab pages`; `docs/migration-05-measure-desktop.md` §8). The order is A B A B A B, reversed in sitting 2, 18 values a side, the
quiet rule of the three-build mode. The first window compares the legacy `window_ms` with the new `data_ms`; +10 % a row; the
`gap_ms` of the new page is a table of its own, and a median over 100 ms prints `QUESTION FOR THE OWNERS`. The key
`--leave-out three-tabs` keeps the two three-tab rows out of the verdict and the output names them; without it every row counts.
Whether S5's A/B counts them was left to the owners; they decided on 16.12.2026, see the next entry.
- **Not run.** No measurement was started: neither `perf-gate run` nor `perf-baseline`. It is proven by
  `test/unit/perf-gate.test.mts` (red first: the sides, the order, the verdict on made-up rows; the old mode's `sum` output and
  block order frozen) and by `sum` on made-up files (`D:\AI-PROJECTS\Kermach\s5-proof\pr15\`). The three-build mode is unchanged.

**Main's ci run on the merge of #165 (PR 15):** 49859658175 on `1ccb5ed`, green in attempt 1.

**The mixed pages of S5 (the owners' decision of 16.12.2026, this PR, after #165).** The owners: «measure what S5 ships, not
all-next». The S5 sides are `--pages legacy` against `--pages projects:next,project:legacy`. `perf-gate.cjs --ab pages` takes the
next side's pages as `--next-pages` (default `projects:next,project:legacy` until S7; `next` stays for S8; anything else is
refused). Each first-window row takes its key from the page that window loads on that side: cold and warm open the projects window
(new: `data_ms` against the legacy `window_ms`), tabs opens the project window (legacy on both sides: `window_ms` against
`window_ms`). The third tab and the memory rows are as they were. The `gap_ms` table applies to cold and warm only. Every row is in
the verdict; `--leave-out` stays in the script and S5 does not use it. `run` writes the value to `s<sitting>/pages.json`, and
`sum` refuses a run with another value or with no record.
- **Read in `perf-baseline.cjs` and `perf-baseline-main.cjs`:** `--pages` goes to the app as `--pages=<value>`, which
  `main/pages.ts` parses per window. The `data-ready` note is written only by a page that sets the attribute; a legacy page writes
  none, and the loop of `start` waits for `ready-to-show` only, so a legacy project window gives no `data_ms` and no error.
  This was read, not run.
- **Red first:** `test/unit/perf-gate.test.mts` on made-up rows (10 failed on the old code), then the change (30 of 30).
- **Not run.** No `perf-gate run` and no `perf-baseline`; the owners run it at the end of S5.
- **Main's ci run on the merge of #168:** 49884151651 on `2040831`, green in attempt 1.

### The checks of the pages and of the transcripts (#166, #171, #176), tests only

**#166, the check of the new pages, tests only.** Run 49854322447 on #165 failed in `static`: the mixed case of `pages-next.cjs`
found no mark `kermach.legacy`.
- **The cause.** `main/legacy-storage.ts` (t1409) gives its hidden window 3 s to read the old localStorage. If that is not
  enough, it sets no mark and tries again at the next start, and the new page puts the import of the preferences off too. The
  program means it so; the check did not know.
- **The change.** A phase that failed is started again on the same data folder only if main.log says «перенос localStorage:
  не снят», three starts at most. Any other failure is final.
- **Proven:** a snapshot that never comes is red, also after three starts; one that fails at the first start is green at the
  second; the ordinary run is green without a repeat. A slow snapshot gave the same three lines as the CI run. That the CI
  machine was slow is concluded from this: the main.log of that run was not kept.
- **The red run 49850215264 in #161** (`static`, App smoke test) gave the same lines as 49854322447 in #165: «FAIL mixed: the
  project window loads the legacy page, with the carry-over mark» and «FAIL after: the store has the value changed on the legacy
  page — null». The next phase in it is green. The program's journal of those runs was not kept, so the shared cause is a
  conclusion from the matching lines and from the local reproduction in #166.
- **Main's ci run on the merge of #166:** 49860717850 on `169d8d9`, green in attempt 1.
- **Repeats of the check («start 2 of 3») on main:** 0 in runs 49860717850 and 49867582847.

**#171, the pages check waits for the localStorage of the start before it, tests only.** Run 49875505521 on #168 failed in `static`
(App smoke test): the mixed case was green, its second start (`after`) was red: «the store has the value changed on the legacy
page — null» and «the project page imports once, the changed width». This is not the failure of #166: the snapshot of t1409 was
taken, and main.log has no line about it in that start.
- **The cause.** `after` starts on the data folder of `mixed` as soon as that program has exited. If the storage process of the
  first program still holds the LevelDB of localStorage, the new window gets an empty store.
- **Reproduced:** with the store held by another process the second start gives exactly these two lines; the values are on the disk
  all the time. **Ruled out:** without the check's own wait for the disk it stays green. **Not proven:** that the store was held in
  the CI run; the run kept no trace of it. From now on a failed phase says whether the store was held at its start.
- **The change.** Before a start on a data folder the check waits until the store is free, 30 s at most, and prints the wait; a
  store that stays held is still red. No assertion is changed, nothing is repeated, the program is not changed. Locally: held 20 s,
  before the change: red with the two lines; held 8 s, after: waited 8.1 s, green; held 60 s: red after the wait; ordinary run: green.
- **Main's ci run after #171:** 49880024333 on `29c7487`, green in attempt 1; repeats («start 2 of 3»): 0.

**#176, a step of the transcripts waits for the last line of the History thread, tests only.** Run 49903922595 on #175 (PR 11) failed in
`transcripts (1)`: in the twin of `start`, step `open`, two lines of main.log of the baseline were missing, «плагин history: слежение за …
не включилось: ENOENT» for the Claude folder and for the Codex folder. The window «Settings» of #175 is not the cause: no page opens it.
- **The cause.** A step is over when no record came for 1.2 s, and a line of main.log is not a record. The thread of the History
  plugin writes these two lines after its first walk; the step ended before them. The legacy page has the same race.
- **Reproduced:** with the two lines held back for 6 s (`TRANSCRIPT_SLOW_HISTORY`, by hand only) `start` is red on the new page and on
  the legacy one, with the difference of the CI run.
- **The change.** A step that started this thread also waits for its last line, 15 s at most (`test/transcripts/record.cjs`). If the line
  does not come, the comparison is red as before: held 6 s is green on both pages, held 40 s is red. No baseline, divergence or
  comparison is changed, nothing is repeated.
- **Another matter in the same PR.** Its first run, 49909116218, was red in `static`: the test «stages renderer/dist/ with both pages and
  without renderer/next/» of `renderer-build.test.mts` copies the whole app code, and that took 10.7 s, over the default limit of 5 s.
  The test has a limit of its own now, 60 s; its assertions are the same. That the disk of the CI machine was slow is a guess.
- **Main's ci run on the merge of #176:** 49912916865 on `211aea8`, green in attempt 1; repeats («start 2 of 3»): 0.

### Three races of the checks (#180, #182), tests only

- **#180, the store of the new pages** (`pages-next.cjs`, `run-pages.cjs`): a start ends only when what it wrote is in the files of the store, for at most 15 s.
- **#180, the end of a step** (`record.cjs`): a step of a session is over after 2.2 s without a record, not 1.2 s. The page asks «waiting for you» 1.5 s after a change.
- **Main's ci run on the merge of #180:** 49930918660 on `8956fa6`, RED in attempt 1, for two other reasons. `ported (legacy)`: GitHub answered 504 to the
  download of Electron, so the tests did not begin. `static`: the comparison of the pages read the arrow of a group in the middle of its turn.
- **#182** (`painted.cjs`): the turn of the arrow is ended before the page is read. Whether it is still turning at that moment is not seen any more. Merged as `44001d6`;
  main's ci run on it: 49937257284, green in attempt 1, repeats («start N of 3») 0. It closes the red main after #180.
- **#179 is open and waits for the owners.** The carry-over of the old localStorage is lost if the program is cut off within seconds after it: `legacy-storage.done` is
  written before Chromium has written the store. The fix touches main's start.

### Two races of the transcripts (#184), tests only

Both reds were in attempt 1, and neither run was started again.

- **Run 49942358728 of #183, red: `transcripts (0)`, session `plugins`.** `history.waitCount` of the step `open` came in the next step. The page stood still, and a step ended by
  silence alone. Now every open window is asked each 100 ms, and a step ends only when all answered and the quiet time is over (`quiet.cjs`). After a stop longer than 300 ms the
  quiet is counted again. A window that does not answer within the longest time of the step is named in the output; it is not red by itself.
- **Run 49950671797 of #184, red: `transcripts (2)`, session `agents`.** `storage:legacy` answered `null` in the place of a snapshot. Main had not answered for 2 s, and its limit of 3 s for the
  snapshot of the old localStorage was over. Now the session begins again in a new data folder, at most three starts, only for that line of main.log with that reason
  (`starts.cjs`, the order of `run-pages.cjs`). The output says `start 2 of 3`. The limit in main is not changed.
- **What the checks stop catching:** a page that stands still for less than the longest time of a step, and a single snapshot later than 3 s. The second is now a line of the output.
- **Proved:** a page, and main, made to stand still by hand give the same first lines as the two runs; with the fixes the same sessions are green. Three late snapshots one after another stay red.
- **Not proved:** why the page and main stood still on the runners. A write of one record longer than 300 ms is now told in the output, so the next such run shows whether the recorder itself stops main.
- **Merged as `ba6311f`;** main's ci run on it: 49957742772, green in attempt 1, no session was started again. Its output names two slow writes of records in the session `start`, 313 and 936 ms: on a runner the recorder does stop main for up to about a second. That it caused the two reds is not shown.

### Main's ci after #185, #186, #187, #191, #192 and #193

- **#185** (the window «Settings», part 3), merged as `531468b`. Main's run 49954022155 was red for two reasons, neither in its code. `transcripts (2)`, session `crooked-ipc`:
  the window of the plugin Automations asked `pluginWin:look` a second time, where the baseline asks once. `ported (effect)`: GitHub answered 504 to the download of Electron.
- **#186**, merged as `a7728a1`, mends the first: a plugin's own window that asks again after `settings:changed` counts once. It has no finished run of main of its own: 49959527477 was
  cancelled by the queue of GitHub. Its code is in the run of #187.
- **#187**, merged as `6db1bb1`, is for the second: the archive of Electron is kept in a cache and its download is tried three times. Main's run 49959663019 was red in `ported (legacy)`, the
  check `t1316-legacy`: it compares the start times of two frozen daemons, and their medians were 613 and 230 ms on a slow runner. That is issue #188. The sessions of `transcripts` in this
  run are green, repeats 0.
- **#191** (the close of S5), merged as `2eee0b1`. Main's run 49980771239 was red in `transcripts (2)`, the twin `settings`, and not from its code. The only difference was in the text
  `auto.compose.long`: «up to 4000 characters» had become «up to `<pid>` characters». `normalize.cjs` writes `<pid>` in the place of every number that equals a process of the run, so a process had
  the number 4000 (concluded from the rule and the record; the raw number is not kept). Now the words of the dictionary are left out of that rule
  (`test/unit/transcripts-normalize.test.mts`, red first). In other texts of the records such a coincidence is still possible.
- **#192**, merged as `ce8a813`. Main's run 49986779543 was red in `transcripts (1)`, the twin `projects-window`, by the opposite case of the same rule, older than #192: the daemon was process 8,
  and only numbers from 100 up became `<pid>`. Now a smaller pid does too, where the text names a process («pid 8»). The record of the red run is green with that one change; repeats 0.

- **#193**, merged as `44cfb68`, is that change. Main's run 49992320233 is green in attempt 1; repeats of the pages 0, of the sessions 0.

### After the close of S5: the small items of the owners (#195, #196, #197)

The owners' answers of 17.12.2026 are `answers-05-s5.md`. Each item is a pull request of its own, with its red test in the first commit. None touches what the program loads.

| PR | What | Merge | Main’s ci run | Repeats: pages, sessions |
| --- | --- | --- | --- | --- |
| #195 | an answer of `divergences.json` may name a file of the repository (§5) | `89326a6` | 50026927499, green in attempt 1 | 0, 0 |
| #196 | `perf-gate.cjs sum` gives its verdict against 1.2.0 first (§4) | `d7aa439` | 50030279661, green in attempt 1 | 0, 0 |
| #197 | «shell tab answers» says what it read (§6.1) | `d4f8205` | 50033432023, green in attempt 1 | 0, 0 |

- **#195.** `{ "$file": "plugins/translate/ru.json" }` in the place of a value is the content of that file, with a time and a Windows path written as the normalizer writes them. The answer is
  compared exactly with all of it, the order of the keys too. A name that is no file, a path out of the repository, a file that is not JSON and a key beside `$file` are refused in every run.
  The three entries of D-037 name `ru.json`; a script compared them with the old ones: the expanded answers are equal as text, and so is the adjusted baseline of every session on both kinds of pages.
  `divergences.json` went from 594 KB to 220 KB. A forgotten copy of a new text is no longer red, because there is no copy.
- **#196.** The verdict comes first: main against 1.2.0, +3 % on every gate row, pooled. Exit code 0 or 1; before it was 0 whatever the verdict. The lines of 1.1.1 are a report.
  Checked on made-up rows, among them a case that only the old rule passes and one that only the new rule passes. Nothing was measured.
- **#197** (issue #172). A failure prints the time waited, how many times the marker was there, and the screen. The condition and the wait are the same. The cause of #172 is not known; the issue stays open.
- **W18** in `test/unit/renderer-inventory.test.mts` and in the inventory is now "main's side, unchanged (owners, 17.12.2026)", and S10 of the plan has the lint list of §6.3.
- **#200**, the owners' answers in the plan, the inventory and these reports, merged as `c3903e1`. Main's run 50046950125 is green in attempt 1; repeats of the pages 0, of the sessions 0.
- **#203, `perf-gate.cjs sum --ab pages` fails with a code,** merged as `ba702f9`. Main's run 50058765826 is green in attempt 1; repeats of the pages 0, of the sessions 0. The exit code was 0 also under «does NOT pass»; now it is 1. A gap of the new page over 100 ms is not a pass (answers §7), nor is a gap with
  fewer than 18 values, which said nothing before. Red first on made-up rows, by the code of the process. Two old cases changed: one asked for a pass with a gap of 250 ms, the other for code 0 on rows with no `data_ms` for the three tabs. Nothing was measured.
  With it, §4 of the plan has the rule of main's start in force: +3 % against 1.2.0.

## S6. The terminal island (from 17.12.2026)

The breakdown of S6 into requests is the lead's (`S6-РАЗБОР.md`, outside the repository). The owners accepted three decisions of the lead as written (17.12): the screen
is cleared by writing `ESC c` through the terminal's queue, not by `term.reset()` on the new page; of the CLI functions S6 makes only `KermachTermBuffer`,
`KermachTermTabs` and `KermachTermClose` are S7; the verdict of the S6 measure is +10 % on the minimal page, and S8 repeats it on the full window.

### Request 3: the rows of the terminal in the inventory test

`test/unit/renderer-inventory.test.mts` had `X` only as a count («12 rows»), so the rule «the request that builds a row takes it out of the list» had nothing to hold it by. Now it has
`S6_NOT_DONE`: X1–X12 and the three parts moved from S5 (S26, S6, S14), each with the request that takes it. An X row that is not in the list needs a unit test with its number in the name; an X row that is in the list
must not have one; an S row is in the list exactly while `MOVED` or `LEFT` leaves it to S6. Red first: the list without X1 and the test names X1 as a row with no test (record: `s6-proof/p3/red.txt`, outside the repository).
Test only, nothing else changed. W18 is not touched (another helper).

The first run of the pull request (50025790142) was red in `static`: `test/unit/renderer-projects-menu.test.mts`, W11, «Test timed out in 5000ms» (the whole unit set took 160 s on the runner). The change is a test file of the inventory and two reports,
so it is not from this code; the run is not restarted, a new commit makes the next one.

### Request 17: the Russian texts of the terminal

Fifteen texts of the legacy terminal are in `plugins/translate/ru.json` now, word for word: the 13 of `renderer/terminal.js` (the menus of a link and of a folder, the hint on a link, the paste of several
lines, the picture) and two lines that `project-page.js` writes into a terminal (the daemon is lost, the program exited). The legacy page shows the texts of its own code, as before; no new page uses these yet.

- **The test, red first** (`test/unit/i18n-ru.test.mts`): all 15 were missing. The texts were put in by a script from the same collector that the test uses, not typed. The old entries are the same, in the same order.
- **Main does not use these keys,** so nothing it says changes. D-037 names the file, so no entry of `divergences.json` is written again.
- **The rest of `project-page.js`,** with `page.oshibka`, is S7.

**The trace of one warm start** (a staged build, Russian, the setting at `legacy`; the method of S4 above). The column «main» is the same build with main's `ru.json`:

| | 1.2.0 | main | these texts |
|---|---|---|---|
| modules before the first window | 120 | 121 | 121 |
| their own time, all together | 132.9 ms | 135.6 ms | 132.3 ms |
| file resolution | 38.7 ms in 375 calls | 39.3 ms in 393 | 38.2 ms in 393 |
| `ru.json`, read and parsed | not there | 1.21 + 0.83 ms (116,339 bytes) | 1.19 + 0.83 ms (117,538 bytes) |

- Against main: the same 121 modules; `ru.json` is 1,199 bytes longer (1.0 %). Against 1.2.0 the list differs as in the trace of the attach mark.
- One start a side: a difference of a few milliseconds is noise.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/s5-tail/`: `B-red.txt`, `B-trace/`.

**Merged:** #204, `7ec4874`. Main's run 50078482471 is green in attempt 1; repeats of the pages 0, of the sessions 0.

### The attach mark

The first part of S6. No page changes: the legacy pages stay the default, and no new page listens to the mark yet.

- **The gap** (design note §5.1, fact 8): after a redraw of a tab, output of the old subscription can still be on its way to
  the page. Nothing tells it from the new snapshot, which holds it too, so the lines come twice.
- **The mark:** `attachTo` (`main/terminals/dispatch.ts`) sends `term:attached { sid }` right after it drops the window's old
  subscription, before the line «new conversation» and the snapshot. The bridge has `term.onAttached`. D-047.
- **Only a window on a new page gets it.** All output of a tab goes out of `attachTo`, so nothing passes by the mark.
- **Tests, red first:** `test/main-domain/attach-mark.test.mts` (the order of the old subscription, the mark, the line and the
  snapshot; an attach that the daemon refuses; a window that is gone; no mark for five other addresses) and
  `preload-bridge.test.mts`. The stand-in window of `window-scope.test.mts` got an address, its checks are the same.
- **Not checked yet:** the mark in a real window. The minimal project page of S6 attaches the first tab there.

**The trace of one warm start** (staged builds, Russian, the setting at `legacy`; the method of S4 above; the column «main» is
`ea72f71`):

| | 1.2.0 | main | the mark |
|---|---|---|---|
| modules before the first window | 120 | 121 | 121 |
| their own time, all together | 137.4 ms | 140.1 ms | 131.6 ms |
| file resolution | 39.3 ms in 375 calls | 39.3 ms in 392 | 39.7 ms in 393 |
| `dist/main/terminals/dispatch.js` | 0.55 ms (4,258 characters) | 0.50 ms (4,258) | 0.52 ms (4,472) |

- Against main: the same 121 modules. One more file resolution: `dispatch.ts` asks for `sender.ts`, which main has loaded
  long before.
- Only here against 1.2.0: `dist/main/ipc/links.js` (0.99 ms) and `dist/main/pages.js` (0.19 ms), both of S4. Only in 1.2.0:
  `plugins/automations/lang.js` (0.15 ms).
- One start a side: a difference of a few milliseconds in the sums is noise.
- The preload runs in the page, so the trace does not see it: 7,686 → 7,755 bytes, and it requires nothing but `electron`.

**Merged:** #199, `506a1ae`. Main's run 50036599645 is green; no page phase and no session of the transcripts was started again.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/mark/`: the red run, `trace/`.

### Request 3 is merged

#198 «m05: S6 the rows of the terminal in the inventory test»: merge `d458b8b`, main's ci run on it: 50040985384, 50040985384 (green, attempt 1), repeats 0 («start N of 3» in `static`), of the sessions 0.
The first run of the pull request (50025790142) was red in `static` (W11 of the projects menu, timed out at 5000 ms); it was not restarted and the limit is not changed.

### Request 7: the cursor and size rules of the terminal

`renderer/next/src/terminal/keep-cursor.ts`, `makeKeepCursor(log, win)`: the copy of the **window** (`renderer/terminal.js`: `rowCells`, `keepCursor`, `keepCursorNow`, `keepBottom`),
not of the daemon. The new page does not see the daemon's copy; this one is the one that runs in front of the person. X2 is out of the list of S6.

All the differences of the two copies (the window's and the daemon's `daemon/next/infra/keep-cursor.ts`):

- **The platform** is a parameter `win` of the module. The window takes it from `navigator.platform` once; the daemon from `process.platform`.
- **`to`** (the target of the resize) is an object or `null` in the window; the daemon also takes a number.
- **The callback of the empty write** has its own `try/catch` in the new module and in the daemon (t2059); the window's copy had none. This is the one
  intended difference of the module: D-048. In the window an exception there stopped the output of the tab; now one line goes to the log
  (`терминал: сбой при смене размера (...)`) and the output goes on. The daemon's line is «копия экрана: ...».
- **No `attempt` of `safe.ts`:** a plain `try/catch`, the module is the only place with a `term.write` callback.

**Tests, red first** (`s6-proof/p7/red.txt`: the module is not there): `test/unit/infra/keep-cursor.test.mts`, a second `describe`: the window's copy as
text against the new module on 15 screens (the same cases as for the daemon: wrapped rows, cursor at the bottom, resize both ways, a wide letter); the run
«does not run idle» (at least 5 of the cases differ from a bare terminal). Four mutations of the module are caught. The case of the callback is marked `divergence: D-048`.

### The terminal stream and the attach order

No page uses it yet, so nobody sees a change. The island and the minimal project page come next.

- **`adapter/term-stream.ts`, `TermStream`** (design note §5.2): one listener on `term:data`; an inbox for a tab that no island
  holds; a claim, after which each chunk is written inside the listener; the mark `term:attached`; plain calls for the keys and
  the sizes; a plain listener for `term:lost`, which never asks main for anything.
- **The screen is reset by writing `ESC c`, not by `term.reset()`.** `reset()` works at once and leaves xterm's queue alone, so
  output that is written and not parsed yet is drawn after it, and the snapshot repeats it. The design note §5 is amended:
  the queue, the reset, the case of a page loaded again. A decision of the lead; the owners have not answered it yet.
- **The test of the order** (`test/unit/renderer-term-stream.test.mts`, D-047): eight cases, with a terminal that parses later.
  Six wrong ways stand beside the stream, and each must leave its own wrong screen: an inbox that begins at the claim; a
  snapshot held for the reply; a direct reset; no mark; an inbox that the mark does not clear; the order of the legacy page.
- **On the real `@xterm/headless` 6.0.0:** a direct `reset()` draws A and B twice; the written one draws them once, also
  when the old output was cut inside a control sequence.
- **Not checked yet:** the same in the full xterm in a window (the redraw of S6 checks it there).
- **Merged:** #201, `a4ec089`. Main's run 50043882015 is green; phases of the pages started again: 0, sessions of the
  transcripts: 0.

### Requests 4, 5 and 6 are merged

#206 «m05: S6 the paste, the keys and the links of the terminal»: merge `01da940`, main's ci run on it: 50066252408, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.
The pull request was `clean` with every check passed before auto-merge could be switched on (`gh` refuses it then), so an empty commit made the checks run again; the queue script stops at that refusal.

### Request 16a: the A/B of the terminal measure (scripts and a test, nothing measured)

`scripts/perf-term-ab.cjs`, `perf-term.cjs --ab pages` and the verdict of `perf-term-sum.cjs --ab pages --dir` (`docs/migration-05-measure-desktop.md` §10).
Sides are one build, `legacy` and `next`; the order is that of §8 (A B A B A B, the reverse in sitting 2, 18 starts a side and a kind); the quiet wait has the same
numbers as `perf-gate.cjs` (15 %, 9000 MB, 12 samples 5 s apart, 900 s; the test pins them, the script of the gate is not changed).
The verdict: the pooled median of the new side within +10 % on the echo «key → drawn» and on MB/s of one and of three tabs; no verdict, with the reason, for another
terminal size, another way of drawing, a key not drawn, a pour not parsed whole, fewer than 18 starts, an error row or a missing block. The processor time is printed, with no verdict.
The new side is refused until request 16b (the window of the new page): the run stops before it makes a folder or waits.
Test `test/unit/perf-term.test.mts` (28 cases, made-up rows), red first (`s6-proof/p16/red.txt`); a mutation of the +10 % border turns two of them red.
**Nothing was measured.** The measure is for the owners, on their desktop, on the made-up strings of the first page; S8 repeats it on the full window.

### Request 7 is merged

#202 «m05: S6 the cursor and size rules of the terminal»: merge `a00d837`, main's ci run on it: 50055144642, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0. D-048 is in the register.

### Requests 4, 5 and 6 in one pull request: the paste, the keys and the links

The three share no file; one pull request, because every run of main takes more than half an hour. The red commits stay apart.
Each new function is run against the old one on the same inputs; the old files are not changed.

- **Request 4, the cleanup of a paste and the text of the paths (S26, X7):** `renderer/next/src/terminal/paste.ts` (`cleanPasteText`) and `drop.ts`
  (`dropText`). Verbatim from `renderer/paste-safe.js` and `terminal.js`. Test `test/unit/renderer-terminal-paste.test.mts`: every character of C0, DEL and C1,
  line breaks, values that are no strings, and lists of paths (plain, with a space, with shell characters, images, names with `\x00`, `\x1f`, `\x7f`); the old
  `cleanPasteText` is required from its file, the old `dropText` is cut out of `terminal.js` as text. Mutations are caught. X7 stays open for the event of the drop (request 12).
- **Request 5, the keys of the tabs and of the clipboard (S6):** `tab`, `clip`, `tabCmd` in `renderer/next/src/shared/keys.ts`, with the type `KeyLetter`.
  Test in `test/unit/renderer-shared.test.mts`: every modifier, both systems, a Russian layout, against `keys.js`, and the table of the keys (X4).
  `project` (the project by number) stays with S7.
- **Request 6, finding links in a screen row (X8):** `renderer/next/src/terminal/links.ts` (`linkFinder(mac)`, `findImages`, `rowsOf`, `oscAt`, `docExists`, `pathExists`).
  Test `test/unit/renderer-terminal-links.test.mts` (49 tests): 18 screens × 2 systems × 4 settings of the Markdown plugin and the folder question × 40 rows, old against new;
  «and/or» and «10/21» (candidates, left out only by `pathExists`), an address of 20 rows, OSC 8 in every cell, t1232 (reading an empty shared cell must not spoil the
  cells that were empty: the test sees the old defect), the cache of 3 s and the limit of 200 names (a boundary script; mutations are caught). X11 stays (request 14).
  **Differences from the old code:** the system and the questions to main are parameters (the old ones read `navigator.platform`, `window.kermach.linkHas` and
  `KermachMarkdownHas`); the cache is made for each question, not one for the module. In `links.ts` two reads of a cell by index are guarded for the strict type check; a cell is never missing in a real join.
- **Tests, red first:** `s6-proof/p4/red.txt`, `p5/red.txt`, `p6/red.txt`. The inventory test: S26, S6 (`project: none`, step S7) and X8 left the lists of S6.
- **Checked:** the full unit set (`test/unit`, 119 files, 1825 tests, `s6-proof/p6/unit-full.txt`): two tests failed once under load (`cli.test.mts` through `bin/kermach.cmd`, and
  `electron-ports.test.mts` the language of the label) and passed at once when run alone (22 of 22); `vpr typecheck`, `vp check`.
- **Not checked:** the functions in a real window; they are used by request 12.

### Request 8: the island

An xterm of the bundle in the pane of a tab (`renderer/next/src/terminal/`). The project page is still an empty frame: the
minimal page puts the panes in. Nobody sees a change.

- **`options.ts`** (X1, a part of S14): the options, the theme, the contrast, the font divided by the zoom of the window.
- **`fit.ts`** (X1): the columns and rows that fit a pane, and the measuring of the place before the first tab. Both take the
  cell of the DOM renderer. The legacy page takes the WebGL cell; here it comes with X3.
- **`island.ts`**, `Xterm`, a mount per pane: the terminal, its first size, the claim of the output, then `opened`. The page asks
  for the attach on `opened`, so the claim is there before the snapshot. A new font or theme changes the open terminal.
- **`project.html`** has the four sheets in the order of the legacy page. `src/project/page.css` has the legacy rules that the
  terminals need; only the address of the font is another. The build says that this address "didn't resolve at build time":
  expected, the scheme serves the font.
- **`window.Terminal`** is there at `dom-ready`, for the measure of the terminal. `start` takes the root of its page from the
  entry, so xterm is not in the code of the projects page.
- **Size:** `project-*.js` 0.1 → 331 kB (82 kB gzip), `project.html` 0.8 → 6.0 kB.
- **Tests, red first:** `renderer-terminal-options.test.mts` (X1, S14), `renderer-project-css.test.mts`, a case of
  `renderer-build.test.mts`.
- **By hand in a hidden window** (outside the repository): the font is loaded, the size is the one of addon-fit, the private
  fields of xterm that the port reads are all in the bundle, old output that is not parsed yet is not drawn twice after the
  mark, a new font and theme keep the terminal and its text.
- **Not checked yet:** the island with a real daemon (the minimal project page).

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/stream/`, `D:/AI-PROJECTS/Kermach/s6-proof/island/`.

### Request 8 is merged

#205 «m05: S6 the island»: merge `c13c552`, main's ci run on it: 50070275226, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 9: the minimal project page

The new project window shows the terminals of its tabs: a pane for each tab, one of them on the screen. The strip of the tabs,
creating and closing come in S7. The legacy page stays the default, so a person sees a change only with `--pages=next`.

- **The start:** the page waits for the font and the settings, measures the place once, and sends the first `term:list` with
  `open: true` and that size (`project-page.js:2803`). The later lists have no `open`. A project without tabs asks no second list
  until `term:changed`, as the legacy page. `open` twice would start again a Claude that the person has ended.
- **Files:** `adapter/terminals.ts` (the first list as a command, the list as a query, the attach), `project/tabs.ts` (which
  tabs have a pane, which one is shown: a pure function), `project/frame.ts` (the page), `terminal/area.ts` (the font and the
  size). A pane is never moved or made again when the order of the tabs changes.
- **The attach:** each tab, also one off the screen, is attached when its terminal is open and has claimed the output. A tab
  without a live terminal is not attached; main's reason is written in it. `term:show` shows a tab and gives it the focus.
- **A page loaded again** is a new life of the page: it sends `open: true` once more, as the legacy page does, and main runs its
  revive again for the tabs of the file without a live terminal. So a tab the person has ended can start again. Kept as it is.
- **The phase `term`** of `test/smoke/run-pages.cjs` (`term-next.cjs`): a hidden window, a live daemon, two shell tabs that print
  numbered lines while the window opens. Each line is in the buffer of xterm once and in order, also in the tab off the screen.
  It counts the calls in main. It also asks xterm of the build for the private fields that the port reads, looks where the
  font comes from, and checks that `window.Terminal` is there at `dom-ready`: an update of xterm cannot break them unseen.
- **Tests, red first:** the phase `term` and `renderer-project-page.test.mts` on the empty frame. Two expectations of the red
  phase were wrong and are corrected: the preload sends `{}` for a list without arguments, and the resource timing has no entry
  for a font of the scheme, so its address is read from the rule. New with the code: `renderer-project-tabs.test.mts` and two
  cases of `renderer-terminal-options.test.mts`. The phase `next` is not changed.
- **Not closed:** no row of the inventory; this is the base of P25, P37 and P38.
- **Not checked yet:** a second attach of an open tab (a lost link) and the text after the page is loaded again: request 10.
- `docs/main-design.md`: main has 17 event channels, not 15 (`term:attached`, `prefs:changed`).

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/min-page/`.

### Request 16a is merged

#207 «m05: S6 the A/B of the terminal measure (scripts and a test)»: merge `55f015b`, main's ci run on it: 50074132644, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 11a: WebGL only on the screen

The first half of X3 (t1074, t1214, t1687, t1732). The legacy page is as it was; the new one stays off by default.

- **`terminal/webgl.ts`,** ported from `terminal.js` (`glOn`, `glOff`, `glSync`, `glLose`, `glCell`): a tab has a context of WebGL while it is on the screen and gives it back
  300 ms after it left; back before that, nothing is made again. A new tab takes one at once while there are fewer than 8, and gives it back in the same tick if it is not shown.
  A lost context writes the same line («webgl потерян, перешёл на DOM») and the DOM renderer draws the screen; the next show tries WebGL again.
- **The size is counted by the cell of WebGL,** on the screen and off it (`terminal/fit.ts`), and so is the place before the first tab. Until now the new page counted by the cell of
  the DOM renderer: 146 columns instead of 150 in the window of the check.
- **The signal «on the screen»** is the argument `on` of the island. The legacy page watches the class of the pane; in S7 the parts of a layout set the same argument.
- **D-049:** a closed tab gives its context back at once. The legacy page leaves it to the garbage.
- **Tests, red first:** `test/unit/renderer-terminal-webgl.test.mts` runs the same eleven cases on the new module and on the whole legacy `terminal.js`, with made-up contexts (26 tests with those
  of the new page alone). Thirteen mutations of the module and of the size turn it red.
- **In a hidden window** (`test/smoke/term-next.cjs`, the phase `term`), with the real WebGL: one context alive, the one of the shown tab; three made by the opening (the measuring and the two tabs);
  a switch tells main no new size; a context taken away gives the line in `main.log`, the DOM renderer and the same text. Two mutations turn it red there: the size by the own cell, and
  another name of the addon's private field `_renderer._gl`, by which the context is reached.
- **Changed in the check of the page:** the first line of the journal says «отрисовка: webgl», it was «dom»; the private table of widths is asked only of the terminal that the DOM
  renderer draws, because the one drawn by WebGL has none.
- **Not here:** the reset of the shared letter texture (also after a new theme or font), the shared widths and the time of a switch. They are the second half, request 11b, so X3 stays in the list of what is not done.
- **On the way:** the path of the test of the cursor rules in the design note §5.5 and in the head of `daemon/next/infra/keep-cursor.ts` (a comment).
- **Not checked:** many tabs in a real window; only the unit test has twenty.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/webgl/`: `red.txt`, `mutations.txt`, `term-2.txt`, `term-mut-cell.txt`, `term-mut-gl.txt`.

### Request 12a: the keys, the paste and the mouse (modules)

What a person does in a terminal besides typing, as modules with unit tests. **The island does not call them yet**, so nobody
sees a change, and X4–X7 and S14 stay in the list "not done" until request 12b.

- **`terminal/input.ts`**, `openInput(pane, term, deps)`: puts the parts below on one pane and returns their end.
- **`terminal/keys.ts`** (X4): the keys the program does not get. **`terminal/mouse.ts`** (X5, X6): the right button, and the copy
  of a selection made by the mouse. **`terminal/paste.ts`** (X5): the clipboard, the question before several lines, the paste
  event of the page. **`terminal/drop.ts`** (X7): the event of the drop.
- **`shared/zoom-keys.ts`** and `termFontPatch` in `shared/settings.ts` (S14): the zoom keys. A listener of its own on `window`:
  `HtmlSubscription` cannot stop the event, and the legacy code stops it. `FONT` moved there from `shared/settings/look.ts`.
- **`adapter/system.ts`**: the clipboard, the path of a file, the journal. Checked by the types only.
- **The question before a paste has a number**, so a late answer to the first does not paste the text of the second. A new
  question answers the one before with no.
- **Tests, red first:** `renderer-terminal-keys.test.mts`, `renderer-terminal-selection.test.mts` and new groups in
  `renderer-terminal-paste.test.mts`. The whole `renderer/terminal.js` runs in `node:vm` beside the new code, both get the same
  events, and their journals are equal line by line (`terminal-input.mts`). 16 mutations of the modules, all caught.
- **No difference** from the legacy page.
- **Not checked yet:** a real window with a real xterm, that is the capture before xterm, the focus, the paste brackets and the
  dialog of the question: request 12b.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/input/`.

### Request 11a is merged

#209 «m05: S6 WebGL only on the screen»: merge `b81143b`, main's ci run on it: 50090036221, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 11b: the letter texture, the widths and the redraw

The second half of X3 (t1225, t1687, t2132) and X12 (t1225, t1230). Both rows are closed.

- **`terminal/texture.ts`,** ported from `glClears`, `glClearAll`, `glClearAfterShow` and `watchDpr`: the addon has one texture of letters for all the terminals of the window, so a reset is always for
  all of them, once in a tick. It is reset when the window comes back, on a change of the DPI, after a new theme or font, after a redraw, and 350 ms after a tab is shown, but then not more often than once a minute.
- **`terminal/widths.ts`:** the widths of letters of the DOM renderer are shared by the terminals (`_measure` of xterm's private table is replaced, once). A change of the DPI and a new font empty them.
- **`terminal/switch-time.ts`:** a switch longer than 300 ms writes the same line with its steps to the journal («переключение вкладки: N мс (…)»). On the new page it is counted from the moment the event
  `term:show` came. The way from there to the island is the step «показ панели»; the steps of the legacy strip and lists come with them in S7.
- **`terminal/redraw.ts`,** Ctrl+Shift+R (on macOS Cmd+Shift+R): the WebGL of the tab is made anew, the texture is reset in all the tabs, and the page asks main for the attach. Nothing is cleared by the page:
  the mark `term:attached` brings the reset, and it goes through the queue of xterm (D-047). The legacy page calls `term.reset()` first. The other keys are request 12.
- **With no link to the daemon** there is no mark, so after a redraw the old text stays above the line with the reason; the legacy page wipes it. A part of D-047.
- **Tests, red first:** `test/unit/renderer-terminal-redraw.test.mts` runs the same eight cases on the new modules and on the whole legacy `terminal.js`; the made-up browser and its windows are now
  in `terminal-web.mts` and `terminal-window.mts`, and the test of request 11a uses them too. Thirty-two mutations turn the tests red, and so do the thirteen of request 11a, run again on the new files.
- **In a hidden window,** with the real xterm and a live daemon (`test/smoke/term-next.cjs`): the tab prints four lines every 10 ms, the keys are pressed five times, and after each the buffer is looked at.
  Every line is there once and in order. Without the new modules this line is green, because nothing is redrawn: its proof is the mutation. With a direct `term.reset()` instead of the mark's reset, lines come twice after each of the five. Until now this order was only shown on the xterm without a screen.
- **Changed in the check of the page:** the private table of widths is asked for its font, its size and its measuring elements too, because the key of the shared table is made of them, and the shared
  table must be under it. A tab takes the word `go`.
- **Not checked:** the picture itself. That a broken texture is drawn right after a reset is taken from the legacy page; a hidden window draws about once a second, and nothing here looks at it. The time of a switch is not
  measured in a real window either: only the sums are tested.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/webgl/`: `red-b.txt`, `red-b-window.txt`, `mutations-all.txt`, `term-b6.txt`, `term-b-mut-reset3.txt`.

### Requests 9 and 11b are merged

#211 «m05: S6 the letter texture, the widths and the redraw»: merge `737ad8d`, main's ci run on it: 50101649653, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

#208 «m05: S6 the minimal project page»: merge `31adbf3`, main's ci run on it: 50085714697, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 10: the background, a lost link, a reload

The new project page goes on as the legacy one when the link to the daemon breaks, a tab goes to the background or a program
ends. The legacy page is the default as before.

- **A lost link (P22, t150):** each live tab says «connection to the terminal daemon lost …». Main connects again by itself and
  sends `term:changed`; with that list each tab is attached again, with the size its terminal has then. A tab that is not in the
  list has ended. The page never asks for the link, and the old text is cleared by the mark of the stream, not by the page.
- **The background (P23, d307):** a hidden tab loses its pane, and the one open before it is shown, else its neighbour. A list
  that was on its way does not bring it back. When it returns, it is a first attach with the whole history.
- **The end of a program (P38, t281)** is written in its tab, with its name and the code.
- **A failed call of `term:attach`** (left after #211): main's answer `{ error }` ends the tab, as before. When the call itself fails, the reason is
  written, the tab lives on and Ctrl+Shift+R asks again, as on the legacy page. After the first attach and a lost link the legacy page leaves an
  empty tab without a word and drops the tabs after it; the new one does not (D-052).
- **Found by the tests:** while the list is asked again, the query still holds the list before. The page took it for a new one,
  and after a lost link attached tabs that the daemon does not have. Such a result is no list now.
- **The contract had a defect, main did not:** a tab of `term:list` and `term:create` has fields that `Session` did not name
  (`connecting`, `failed`, `notice` and eleven more), and a tab without a live terminal has no `pid`. The baselines hold only live tabs, as JSON, so
  they did not show it. A strict decode of a real answer failed. The adapter does not decode a good answer, so no field was lost
  on the page. `contract/shapes.ts` now has what main sends; main, the legacy pages and the transcripts are not changed.
- **In a hidden window, with a live daemon** (the phase `term`): the tabs print all the time, and each line must be in the buffer
  once and in order. (1) Main's end of the pipe to the daemon is destroyed: the daemon keeps its pid and the tabs print on.
  (2) A tab goes to the background and back. (3) The page is loaded again. (4) Both programs end. (5) The window opens on saved tabs
  without a live terminal: one starts under a new sid, the other is refused and says why.
- **Tests, red first:** `test/main-domain/tab-answers.test.mts`, eight cases of `renderer-project-page.test.mts` and
  `renderer-project-tabs.test.mts`, eight checks of the phase `term`. The page loaded again and the saved tabs were green at
  once: request 9 already does them, now there is a check.
- **Main's start:** 121 modules before the first window, the same as main; the file of the contract is not among them.

**Stays for S7:** the closing of P22 and P23 (the state in the strip, the button «in the background: N») and P26: when the first list
fails, the legacy page shows a tab «Error» with the reason. The new page has no strip for it, so it writes a line in the journal.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/lost/`.

### Request 10 is merged

#212 «m05: S6 background, a lost link and a reload»: merge `199ff31`, main's ci run on it: 50120944885, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 15: the read of a tab's buffer

`kermach tab buffer` (t1231) works with the new project page: it compares the rows on the screen of a tab with the text of the daemon.
Main asks the window for them by `window.KermachTermBuffer(sid)`; the new page did not have it, and the command said that the window was not ready.

- **`terminal/buffer.ts`:** the rows on the screen as text and as cells (the column, the characters, the code, the width), after all that waits in the
  queue of the terminal is parsed. The answer and the refusals (code 4: in the background, no such tab) are those of the legacy page, word for word.
- **The page** gives it the kind, the title and the state of each tab, and the tabs in the background.
- **Tests, red first:** `test/unit/renderer-terminal-buffer.test.mts` runs the legacy function, cut out of `project-page.js`, and the new one on the same real
  terminal without a screen: wide characters, an emoji, a wrapped row, a screen scrolled up, a full-screen program, the refusals. Three mutations turn it red.
- **In a hidden window** (the phase `term`): the command itself, `bin/kermach.cmd tab buffer`, over the channel of the run. All rows are those of the daemon, wide
  characters too; a tab in the background and one that is not there are refused with code 4.
- **Not closed:** no row of the inventory. `KermachTermTabs` and `KermachTermClose` (`kermach tab list` and `tab close`) are S7.
- **Not checked:** the command on a tab whose program prints all the time: the two reads are a moment apart, as with the legacy page.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/buffer/`.

### Request 12a is merged

#210 «m05: S6 the keys, the paste and the mouse of the terminal (modules)»: merge `6772eac`, main's ci run on it: 50094632008, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 15 and the menu smoke are merged

#217 «m05: the menu smoke waits for a settled list»: merge `3744bc9`, main's ci run on it: 50127186654, **red in attempt 1**, not by its change: `ported (legacy)`, the check `t141-own` passed all its points, then its process did not end in 300 s (issue #219). The cause of #216 is not proven, the issue is open again.
#218 «m05: S6 the read of a tab's buffer»: merge `0157385`, main's ci run on it: 50144441958, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### The projects window does not take the list before for a new one

Found next to request 10. While `projects:list` is asked again, the atom shows the answer before with `waiting`. The projects page took it for a new list.
Someone who had just switched the view to tiles saw the old view again until main answered: `projects:mode` sends no event, the choice lives on the page until the next list.

- **The fix:** one condition in `renderer/next/src/projects/frame.ts`: only an answer that is not `waiting` is a new list.
- **The legacy page** does not do this: it changes its state when the answer has come (`renderer/projects-page.js`, `refresh`).
- **Test, red first:** `test/unit/renderer-projects-list.test.mts` holds the second answer back and looks at the view meanwhile. Without the fix: `tbl` instead of `tl`.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/projects-waiting/`.

### Request 13: opening a link (modules)

A click on a link of the terminal and its hint, as a module with unit tests. **The island does not call it yet**, so nobody sees
a change, and X9 and X10 stay in the list "not done" until it is connected, after request 12b.

- **`terminal/open-link.ts`**, `openLinks(pane, term, deps)`: the click, Ctrl+click (Cmd on macOS), what opens the link, the hint,
  the reports of the mouse held during a click. `data` takes all that xterm has for the program.
- **The menus** are the one of the program (`shared/menu.ts`); `linkMenu` gives their items, `linkHint` the hints. The page shows
  the menu and brings the answer.
- **The plugins** are asked for at each use: the browser may be turned off while the menu is open.
- **`adapter/system.ts`** has the four calls of the links, and now a test of its own on the fake bridge (`renderer-system.test.mts`).
- **Tests, red first:** `renderer-terminal-open.test.mts`. The whole `renderer/terminal.js` and the new code get the same events on
  the same screen of `@xterm/headless`; 30 cases of "target, keys, what is on: which call", the labels of the menus in Russian, the
  hints, t892. 26 mutations of the module: two passed at first, two cases were added, and now all are caught.
- **No difference** that a person sees. The answers of main about a path are kept for 3 s in each terminal, not once in the window.
- **Not checked yet:** a real window with a real xterm.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/links/`.

### Request 16b: the new page in the terminal measure

`scripts/perf-term-side.cjs` and the changes of `perf-term.cjs` and `perf-term-main.cjs`; `docs/migration-05-measure-desktop.md` §10.
- **The sides, one build:** `--ui legacy` starts the app with `--pages=legacy`, `--ui next` with `--pages=projects:legacy,project:next`. The block of the new side in `--ab pages` is no longer refused.
- **The window** is found by its address: `index.html` (old) or `project.html` (new), not `projects.html`. The marks wrap the `Terminal` that the new page puts on `window` at `dom-ready` (request 8).
- **The same size:** after the tabs are on the page the script sets the content size of the window by the cell of the screen until the visible terminal is 120 x 30 (up to 8 steps); not reached is an error row and no verdict. The verdict already compares the size of every tab and the way of drawing (WebGL or DOM), and refuses to count when they differ.
- **Test, red first** (`s6-proof/p16b/red.txt`): the switch of each side, the address of the window, the step of the window, the block of the next side; the 16a cases about the refusal of the new side were changed to the new rule.
- **Run (not a measure):** one start of the old and one of the new side (echo of 4 keys and a pour of 1 MB, hidden offscreen windows, an own data folder and pipe): both open, both at 120x30, both drawn by WebGL, both give rows, no error row. The numbers are not written here.
- **Not measured:** the timings of the sides; the owners run the A/B on their desktop.

### Request 16b is merged; the menu smoke (#216)

#214 «m05: S6 the new page in the terminal measure»: merge `4a37f80`, main's ci run on it: 50114292968, **red in attempt 1**, not by its change: `static`, the phase `menu-old` of the pages smoke, «waited in vain: the menu of notes», the first menu of the run (issue #216). The next phase failed only for want of the file of the first.

- **The cause is not proven.** The log did not say what was under the mouse. Each guess was forced in a local run:
  - the list is drawn again between reading the place and the press: the press lands on another row and the menu of `shop` opens. The legacy phase stays **green**, so this is not the failure of #216, but the check was blind to it. The row of `notes` is the last one and the list is scrolled to its end, so the header «No group» is not near the press;
  - the page takes the size of the window (1000x600) after the place was read: the press lands under the page, main is asked nothing, and the failure has the same words. The check never waited for the size;
  - `canHistory` does not answer, or the menu closes at once: the same words too, but nothing that would do it was found. For a folder without git the answer needs no process.
- **The check now tells them apart:** when a menu does not come it writes what is under the place, where the row is, both sizes, what the page heard, what main was asked and answered, and whether a menu was opened and closed.
- **A press waits for a sign, not for a time:** the page has the size of the window, main has answered a `projects:list` asked after its last `projects:changed`, and the element itself is under the place. The limit is the one of the other waits (60 looks). No press is repeated.
- **Stricter:** a menu of another row is a failure now; before, the legacy phase wrote it down as right.
- **Held against the same forced delays:** a late size and a late list failed or opened the menu of `shop` before, and open the menu of `notes` now.

### Request 13 is merged

#213 «m05: S6 opening a link (modules)»: merge `19e7fe6`, main's ci run on it: 50106299623, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### Request 12b: the keys, the paste, the mouse and the drop in the island

The modules of request 12a work in the terminals of the new page. X4 to X7 and the part of S14 asked of S6 are done and left its list "not done".
S7 keeps of S14 the keys over a page of a plugin in a tab: the new page has no such tab yet.

- **`terminal/island.ts`** calls `openInput` in place of its own handler of keys: xterm takes one. Ctrl+Shift+R is described once, by `isRedraw`.
- **What only the page can do** the island tells it: a key of the tabs (`tab`) and the question about several lines (`ask`). The
  answer comes back with the arguments of the island. The page hears the keys of the tabs and does nothing with them: S7.
- **The question** is the `Confirm` of the shared layer, one for the window. The questions are numbered for the whole page, so a late answer fits no other one.
- **The zoom (S14):** in a terminal Ctrl with plus, minus and 0 change `termFont`, elsewhere `uiZoom`, by `settings:set`. Until the settings are read the key is not the page's, as before.
- **D-050**, a difference: two pastes of several lines at once. On the legacy page the focus goes under the open question, and Enter
  runs the typed line. Seen in a hidden window (`paste/old.txt`). On the new page the focus stays in the question.
  Without the change the new page did the same when the second read of the clipboard ended after the first question was open.
- **Tests, red first:** 12 cases in `renderer-terminal-paste`, `renderer-terminal-options` and `renderer-project-page`. 21 mutations, all caught.
- **In a hidden window** (`term-next.cjs`, a live program): 9 new checks of what the program gets on `term:write`. The clipboard is made up in main; a call of the real one fails the run.
- **Not checked:** in a window the old page was compared only on the second paste; for the rest the unit tests run the old code beside the new.
  Nor real presses of the keyboard and the mouse. The events are made in the page, so the paste that the browser itself does after Ctrl+V is seen only as cancelled, in the unit tests.
- **For S7:** a tab that goes to the background while its question is open. The question stays, as on the legacy page, but «Paste» then sends
  nothing: the terminal is gone. The legacy page sends the text to the hidden program. Found by reading; not reachable now: only this
  window hides its tabs, and the question covers it. The lead decided (17.12): the new page is right, nothing is sent to a program the person
  does not see. S7 writes the entry of the register when it can be reached.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/input-island/`, `D:/AI-PROJECTS/Kermach/s6-proof/paste/`.

### Request 14, part 1: the card of a picture (module)

`terminal/image-card.ts` is X11 as a module: the hover (250 ms) and the click show the card under the row of `[Image #N]`, above it when there
is no room, never past the edge of the pane; `Esc` closes the card of a click and does not reach the program; scrolling, the wheel, a new
size and the leaving of the pane take it off. A rejected call, `{ missing }` and `{ error }` give "picture not found". `System.image` is
`term:image` in the adapter. Not changed: `island.ts` (part 2: the island and the presses of open-link.ts call `at` and `show`).

- **Tests, red first** (`renderer-terminal-image`, 15 cases): the legacy terminal, run whole, and the module on the same events and the
  same screen; the journal of the card (its text, place and picture) is compared word for word. The stand `terminal-input.mts` has the
  made-up elements of the card; the click on the new side is made by a few lines of the stand until part 2.
- **No difference** from the legacy code, nothing in the register. The text of the card and its limits are verbatim.
- **Also:** the comment of `sizeTerminal` in `perf-term-main.cjs` said the verdict does not compare sizes; `perf-term-sum.cjs` does.
- **Not checked:** the card in a hidden window with a live agent (part 2); the card of a picture that main really sends.

### Request 12b is merged

#215 «m05: S6 keys, paste, selection and file drop»: merge `9ebe76c`, main's ci run on it: 50131307595, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

### A question keeps the focus when another tab is shown

Main can show a tab by itself: a click on a notification, the Dashboard, a program that opens a tab. With the question about a paste open, the
terminal of that tab took the focus, and the Enter meant for the question ran the line typed there. The legacy page does the same.

- **`whenFree`** (`shared/surface.ts`) does a work when no menu and no dialog is open. The island asks for the focus only by it: when its tab is
  shown, when it opens for the first time, and when its tab is back from the background. A tab that has left the screen or is closed gets nothing.
- **D-053**, a difference: the focus stays in the question, then the tab on the screen gets it.
- **Tests, red first:** 4 unit cases and one check of the hidden window (the program got the Enter). 7 mutations, all caught.
- `terminal/keep-cursor.ts`: the warning of the lint is gone, the line of the journal is the same.
- **Left to S7:** a question that gives way to a menu or another dialog is answered «no», and its paste then takes the focus (`shared/surface.ts`);
  the keys of S14 over a page of a plugin in a tab; the tab in the background, above.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/question-focus/`.

### Request 13: opening a link (the island)

The modules of request 13 are connected: a click on a link in a terminal of the new page opens it (X9), and it has its hint (X10).

- **The island** gives `open-link.ts` all that xterm has for the program, so the reports of the mouse are held there (t892). The page shows the menu
  (`shared/menu.ts`); the choice comes back with the arguments of the island, with its number, as the answer about a paste does (`question.ts`).
- **D-051**, a difference: the menu of a link that gives way to a question does not take the focus from it. On the legacy page the Enter meant for the question ran the typed line.
  The same rule now holds for a question about a paste that gives way to the menu of a link or to another dialog, so that point of the list for S7 above is done.
  Left to S7 there: the question that has given way is answered «no» without a word to the person.
- **The plugins.** `openers.ts` reads `KermachBrowserOpen` and `KermachMarkdown*` from the window, as the legacy terminal. The new pages have no plugins until S8,
  so an address goes to the system browser and a document to its program, as on the legacy page with the plugins off. The hidden window puts stand-ins there.
- **Tests, red first:** 12 unit cases and 5 checks of the hidden window; then one more for D-051 and one for the plugins. 14 mutations, all caught. The calls `link:*` of main are replaced
  and written down: no browser, no file manager and no terminal is opened.
- X9 and X10 have left the list «not done» of the inventory; X11 stays (request 14).
- **For S7, as on the legacy page, not changed now:**
  - a menu does not take the focus, so a key pressed while it is open, but Esc, goes to the program of the terminal: an Enter runs the line typed there;
  - main shows another tab while the question is open, and the person presses «Paste»: the text goes to the tab where Ctrl+V was pressed, which is not on the
    screen. To be decided together with the tab in the background, above.
- **Not checked:** real presses of the mouse; the real browser, file manager and «Open in terminal» behind the calls of main; macOS.

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/links-island/`.

### The requests merged after 12b

- #220 «m05: S6 the card of a picture (module)»: merge `0848cea`, main's ci run on it: 50140351326, red in attempt 1, not because of it. In the transcript `project-three-tabs` the start of
  PowerShell from `main/agents.ts:616` comes by a timer, and it fell into the step `tab-3` instead of `echo-1`: issue #223. Repeats of the pages and of the sessions in the checks of the request itself: 0.
- #224 «m05: the projects page does not take the list before for a new one»: merge `4418d56`, main's ci run on it: 50157006708, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.
- #225 «m05: the transcripts name a path before a duration»: merge `5a4b9c4`, main's ci run on it: 50153364799, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.
  The first run of #221 (50144899384) was red in `transcripts (2)`, session `schedule`: the random name of the temporary folder ended like a duration, so `<home>` became `<path><ms>\home`.
  The folders of the run are now named before the durations (`test/transcripts/normalize.cjs`, docs/main-design.md §7.5); no baseline is changed.
- #221 «m05: S6 a question keeps the focus when another tab is shown»: merge `e0d17f9`, main's ci run on it: 50160615551, green in attempt 1, repeats («start N of 3» in `static`) 0, of the sessions 0.

- #222 «m05: S6 opening a link (island)»: merge `2ac6ad8`, main's ci run on the request: 50164164164, red in attempt 1 because of #172, attempt 2 started by the lead after the analysis. Main's run 50169958196 is red, not because of it: issue #230.
- #226 CI: the app smoke left `static` and runs in four parallel legs, job `smoke` (#226, `ca57bdf`, main 50166134396 green). The job `updater` is folded into leg 0: 12 jobs became 15. `test/smoke/legs.cjs` holds the legs and checks, in every leg, that they are exactly the scripts of `test:smoke`, the run in channel next, the updater and the phases of `run-pages.cjs`, each once; `test/unit/smoke-legs.test.mts` holds them and the gate `checks`. Wall time 1099 s before, 409 s on the pull request, 618 s on main (a job queued 304 s beside another pull request's run). Found: the run "in channel next" runs in stable, because `guard.scrub` drops `KERMACH_CHANNEL` (since 88c2465), before and after this change (#227).
- Seen beside: the folder `bin` in the temporary folder of a run has no name in `normalize.cjs` (`session.cjs:123`); the error of #225 may come back, no such line was seen in the logs.

### Request 14, part 2: the card of a picture (the island)

A click and a hover on «[Image #N]» in a terminal of the new page show the card (X11). X11 has left the list «not done» of the inventory; the list is empty.

- **`open-link.ts`** takes `images` (`at`, `show` of `image-card.ts`): a plain click on a number is a press like the one on a link, so in mouse mode the reports are held and dropped when the card is shown. The island opens the card with `System.image` and `now.hints`.
- **The words of the card** («picture…», «picture not found») are in `Hints`, in the language of the page, as the hints of a link. Their English texts are those of `en.json`.
- **Tests, red first:** the cases of `renderer-terminal-image` (the click now goes through `open-link.ts`); the mock of xterm of `renderer-terminal-options` has `onScroll`, and counts the second link provider. One check of the hidden window (`term-next.cjs`, `term:image` made up in main and written down): a hover shows the picture of its number, going away takes the card off, a click shows «not found», Esc closes the card of a click and the program gets nothing.
- **Not checked:** a real picture of a live Claude Code; the Esc of a hover card in the hidden window (the program got an Esc that cancelled the line of another check; it is in the unit test).

**Proof:** `D:/AI-PROJECTS/Kermach/s6-proof/image/` (`red2.txt`, `smoke-term.txt`).

### The close of S6 (17.12.2026)

S6, the terminal island, is done: the list «not done» of the inventory (`S6_NOT_DONE`) is empty, X1 to X12, S26 and the parts of S6 and S14 asked of this step have each a test of their number.
The new project page shows terminals that attach, print, take keys, paste, mouse, drop, links and the card of a picture. It is still not the default page.

**The numbers below are from `gh pr list` and `gh run list --branch main` (run id = the run of `main` on the merge commit).** «Repeats» are the pages («start N of 3» in the smoke legs) and the sessions of the transcripts started again in that run.

#### All requests of S6

| Request | What it did | PR | Merge commit | Main run | Colour, repeats |
|---|---|---|---|---|---|
| 3 | the rows of the terminal in the inventory test | #198 | `d458b8b` | 50040985384 | green, attempt 1; 0 and 0 |
| 1 | the attach mark (D-047) | #199 | `506a1ae` | 50036599645 | green; 0 and 0 |
| 2 | the terminal stream and the attach order | #201 | `a4ec089` | 50043882015 | green; 0 and 0 |
| 7 | the cursor and size rules (D-048) | #202 | `a00d837` | 50055144642 | green, attempt 1; 0 and 0 |
| 17 | the Russian texts of the terminal | #204 | `7ec4874` | 50078482471 | green, attempt 1; 0 and 0 |
| 8 | the island | #205 | `c13c552` | 50070275226 | green, attempt 1; 0 and 0 |
| 4, 5, 6 | the paste, the keys and the links of the terminal | #206 | `01da940` | 50066252408 | green, attempt 1; 0 and 0 |
| 16a | the A/B of the terminal measure (scripts and a test) | #207 | `55f015b` | 50074132644 | green, attempt 1; 0 and 0 |
| 9 | the minimal project page | #208 | `31adbf3` | 50085714697 | green, attempt 1; 0 and 0 |
| 11a | WebGL only on the screen (D-049) | #209 | `b81143b` | 50090036221 | green, attempt 1; 0 and 0 |
| 12a | the keys, the paste and the mouse (modules) | #210 | `6772eac` | 50094632008 | green, attempt 1; 0 and 0 |
| 11b | the letter texture, the widths and the redraw | #211 | `737ad8d` | 50101649653 | green, attempt 1; 0 and 0 |
| 10 | the background, a lost link, a reload (D-052) | #212 | `199ff31` | 50120944885 | green, attempt 1; 0 and 0 |
| 13 | opening a link (modules) | #213 | `19e7fe6` | 50106299623 | green, attempt 1; 0 and 0 |
| 16b | the new page in the terminal measure | #214 | `4a37f80` | 50114292968 | **red**, not by it: issue #216 (the menu smoke, old page) |
| 12b | the keys, the paste, the selection and the drop in the island (D-050) | #215 | `9ebe76c` | 50131307595 | green, attempt 1; 0 and 0 |
| 15 | the read of a tab's buffer | #218 | `0157385` | 50144441958 | green, attempt 1; 0 and 0 |
| 14, part 1 | the card of a picture (module) | #220 | `0848cea` | 50140351326 | **red**, not by it: issue #223 (the transcript `project-three-tabs`) |
| (found in 13) | a question keeps the focus when another tab is shown (D-053) | #221 | `e0d17f9` | 50160615551 | green, attempt 1; 0 and 0 |
| 13, island | opening a link (D-051) | #222 | `2ac6ad8` | 50169958196 | **red**, not by it: issue #230. The run of the request, 50164164164, was red in attempt 1 because of #172; the lead started attempt 2 after the analysis |
| 14, part 2 | the card of a picture (the island); X11 leaves the list «not done» | #232 | `e21189c` | 50175034759 | green, attempt 1; 0 and 0 |

Red runs of `main` seen during S6, with their issue: after #214, #216 (the menu smoke of the legacy Projects page, `pages-menu.cjs`); after #217, #219 (`t141-own`, ported legacy: every item passed, the process did not end within 300 s); after #220, #223; after #222, #230.
Beside the requests, in the same days: #217 (`3744bc9`, run 50127186654, **red**, #219), #226 (`ca57bdf`, run 50166134396, green: the app smoke in four parallel legs, 12 jobs became 15; 1099 s before, 409 s on the pull request, 618 s on main), #228 (`acfb12b`, run 50172031094, green, fixes #227: the run in channel next now runs in next, the channel is set by the argument `--channel=next` after the scrub, each start has the line of its channel; red test first: `e89a58b`), #229 (`4b71e09`, run 50173382314, green: the check «shell tab answers» types its command after the size from the page, #172; the failure was repeated on purpose on a real daemon, 6 times of 50; no bytes are lost, ConPTY sends output for the old width; the effect itself is issue #231) #234 (`110835d`, run 50176754100, green: the size check of the Projects window says what it saw when it fails, the first step of #230), #235 (`7fda418`, run 50178319630, green, fixes #223 with the OK of the owners of 17.12: the start of PowerShell for the table of processes, `psRows` of `main/agents.ts`, is compared as a set within a launch and is known by its whole command line; no baseline is rewritten; red test first: `6f1a6b1`) and #233 (`c26f530`, run 50179599665, green: the Usage of `run-plugins-pre04.cjs` says it runs in stable only, and a `KERMACH_CHANNEL` set from outside is an error).

#### The differences of S6 (`docs/divergence-register.md`)

| No. | The difference, in a line | PR |
|---|---|---|
| D-047 | a new event `term:attached`: a redraw drops what came before the snapshot; only a window on a new page gets it | #199 |
| D-048 | a failing resize in the callback of the empty write is caught: the output of the tab goes on | #202 |
| D-049 | a closed tab gives its WebGL context back at once | #209 |
| D-050 | a question about a paste that gives way to another one does not take the focus | #215 |
| D-051 | the menu of a link that gives way to a question or a dialog does not take the focus | #222 |
| D-052 | a failed `term:attach` says why in the tab, and the other tabs are opened and attached | #212 |
| D-053 | a tab shown by main while a question or a menu is open does not take the focus | #221 |

D-054 is not taken. In `divergences.json` S6 wrote nothing.

#### The decisions of the lead

- The owners accepted three of them as written (17.12), and the head of the section S6 says so: the screen is cleared by writing `ESC c` through the queue of xterm, not by `term.reset()`; of the CLI functions S6 makes only `KermachTermBuffer`, `KermachTermTabs` and `KermachTermClose` are S7; the verdict of the S6 measure is +10 % on the minimal page, and S8 repeats it on the full window.
- A tab that goes to the background while its question about a paste is open: the new page sends nothing to the program, and that is the lead's decision (17.12). The person does not see that tab, so nothing is pasted into it. The legacy page sends the text to the hidden program. Not reachable now; its entry in the register is made in S7, when it is.

#### What goes to S7, in one list

1. `KermachTermTabs` and `KermachTermClose` (the CLI functions).
2. Issue #190: `prefs:import` puts the old values over preferences changed before the import; before the first `prefs:set` of the new pages.
3. A question that gives way to another one, a menu or a dialog is answered «no» without a word to the person (`shared/surface.ts`).
4. With a menu open, the keys but Esc go to the program of the terminal (the legacy window does the same).
5. «Paste» while another tab is shown sends the text to the tab where Ctrl+V was pressed, which is not on the screen (the legacy window does the same).
6. A tab in the background with its question open: the entry in the register (see «The decisions of the lead»).
7. The keys of S14 over a page of a plugin in a tab.
8. «No link» in the strip, the button «in the background: N», and the tab «Error» when the first list is refused (P22, P23, P26).

In the inventory the cells of S6 (`project`) and S14 (the keys over a page of a plugin in a tab) already say S7; `LEFT` in `renderer-inventory.test.mts` holds it.

#### What was not checked

- **No timings.** The owners make them on their own computer: the verdict is +10 % on the minimal page, and S8 repeats it on the full window. The scripts and the A/B are in; nothing was measured on the laptop.
- Nobody has looked at the picture of a terminal with eyes: the hidden windows read the text of the buffer.
- Real presses of the keyboard and the mouse, macOS, and a real picture of a live Claude Code.
- The Esc over the card of a hover is proved by a unit test only: in the hidden window the program got an Esc that cancelled the line of another check.

#### Open issues near S6 (state on GitHub, 17.12)

- #172 (flaky «shell tab answers») is **closed**, fixed by #229.
- #227 («in channel next» ran in stable) is **closed**, fixed by #228.
- #223 (the process table of plain terminals starts a step earlier on a slow runner, `project-three-tabs`): **closed**, fixed by #235.
- #230 (the hidden window of the legacy Projects page does not take a new width, `pages-list.cjs size`): open on 17.12; closed by #308 on 18.12.
- #231 (a width that changes while a program writes can lay the screen out wrong): open, after 05.
- #216 and #219 (red runs after #214 and #217): open.
- #190 (see S7, item 2): open.

The helpers wrote down two suspicions in their journals and nobody has examined them: `attach.test.mts` and `crooked-hooks.test.mts` each failed once on a laptop in a full run.

## S7. The project window (from 18.12.2026)

The breakdown of S7 into requests is the lead's (`S7-РАЗБОР.md`, outside the repository). The owners accepted #208–#232 in chat, so S7 started;
S6 closed when the owners' A/B of the terminal was in (#243, within +10 %).

### The decisions of S7 (18.12)

- **The IDs K, N and L are the lead's decision.** Request 1 gives the rows of `docs/renderer-inventory.md` §7.1 (keys), §7.2 (menus) and §7.3 (storage keys)
  the numbers K1–K16, N1–N14 and L1–L9. The words of the cells are not changed.
- **T4 and T5 are S7.** The twins of `app-smoke` and `listeners` with `--pages=next` are request 22. T6 stays in S8.
- **Items 3, 4 and 5 of the close of S6 stay as in the legacy window:** a question that gives way to another one is answered «no» without a word; with a menu open
  the keys but Esc go to the program; «Paste» goes to the tab where Ctrl+V was pressed. Request 10 holds them with tests. Mending them is a separate issue after 05,
  and only with the owners' word.
- **D-055 is the lead's decision of 17.12:** the new page pastes nothing into a tab that went to the background with its question about a paste open. Request 12
  writes it into the register.
- **Request 18b is allowed:** the Russian texts of the project window in `plugins/translate/ru.json`, the words of the legacy page as they are, with a trace
  (main reads the dictionaries at its start), as request 17 did in S6.
- **The lead's proposal, accepted by the owners on 18.12 (answers-05-s7 §1.4): `makeCaps`, `kermachPluginCore` and the start of the browser with its host move from S8 to S7.** The first two are request 16,
  the start of `KermachBrowser` with its host is request 16b; the code of the browser does not change. The twins 19–21 stay in S7. In S8 stay B1–B13, the Worker
  (H1–H3), the twins `plugins` and T6, and the measure of the window.
- **P8 is the lead's departure (answers-05-fcp §5.4).** The new header writes a failed `projects:window` call into the journal
  (`окно «Проекты» не открыто: …`); the legacy page swallows it. #283.
- **#302 is the lead's departure.** The project window asks the plugin "Roadmap" (`mainGet`, `companions`) once, when the first list of
  the tabs is there, not when the window loads as the legacy page does.

### The requests merged (17.12–18.12, UTC)

The numbers are from `gh pr view` and `gh run list --branch main` (the run of `main` on the merge commit). «Repeats» are the pages («start N of 3» in the
smoke legs) and the sessions of the transcripts started again in that run, counted in its log.

| Request | What it did | PR | Merge commit | Main run | Colour, repeats |
|---|---|---|---|---|---|
| 0 | the import leaves alone what `prefs:set` wrote (fixes #190, D-036) | #240 | `11c0fa1` | 50185982123 | green, attempt 1; 0 and 0 |
| 2 | the commands of the project window in the adapter | #242 | `bb9d5a0` | 50189809078 | green, attempt 1; 0 and 0 |
| 3 | the tab model: order, recent, close and walk | #246 | `e1c85c8` | 50247557435 | green, attempt 1; 0 and 0 |
| — | smoke X11 says what was asked and when, and waits for the draw (fixes #244) | #247 | `7f06886` | 50249767054 | green, attempt 1; 0 and 0 |
| 4 | the testids of the project window and the twin helpers | #250 | `8f3a7d8` | 50251973364 | green, attempt 1; 0 and 0 |
| 1 | the rows of the project window in the inventory test | #241 | `cd70200` | 50253055755 | green, attempt 1; 0 and 0 |
| — | the hook-files test names the check that left a fake app-server alive (refs #248) | #253 | `362a83d` | 50255868352 | **red**, not by it: W11, issue #256 |
| — | W11 says on which step it is stuck (refs #256) | #257 | `1c5a91f` | 50259620449 | green, attempt 1; 0 and 0 |
| 5 | the frame of the project window | #254 | `dd59284` | 50260819697 | green, attempt 1; 0 and 0 |
| 11 (part 1) | the layouts: the model | #258 | `28d4771` | 50264829128 | green, attempt 1; 0 and 0 |
| 9 | the "+" menu, the empty window and a new tab | #259 | `35a4039` | 50271157007 | green, attempt 1; 0 and 0 |
| 6 | the tab list and the strip | #261 | `6393504` | 50274364178 | green, attempt 1; 0 and 0 |
| 11 (part 2) | the layouts: the dividers, the "Layout" menu and "Files" | #260 | `723b1ca` | 50277913552 | **red**, not by it: X11, issue #244 reopened; 0 and 0 |
| — | smoke X11 names what redraws the page of the terminal (refs #244) | #264 | `1501028` | 50280556052 | green, attempt 1; 0 and 0 |
| 16 (part 1) | the plugin places and caps | #263 | `abd5160` | 50283573769 | green, attempt 1; 0 and 0 |
| 13 | hiding the left panel and folding the groups | #266 | `c96b7e4` | 50285273800 | green, attempt 1; 0 and 0 |
| 7 | closing a tab and the tab menu | #265 | `4ba154f` | 50289341126 | green, attempt 1; 0 and 0 |
| — | X4 waits for the start reads, not for a time | #268 | `91d5313` | 50290447611 | green, attempt 1; 0 and 0 |
| 16 (part 2a) | the page tabs and the plugin items of "+" | #271 | `c369bb9` | 50296852495 | green, attempt 1; 0 and 0 |
| 10 | the keys of the project window | #272 | `3a606fa` | 50300059673 | green, attempt 1; 0 and 0 |
| 8 | dragging tabs | #273 | `615f6e4` | 50301118981 | **red**: #272 and #273 together, fixed by #277; 0 and 0 |
| — | the drag test's document answers `querySelector` (main run 50301118981) | #277 | `b76dddf` | 50309569855 | green, attempt 1; 0 and 0 |
| 16 (part 2b, first) | the bottom line of the project window (P12) | #276 | `378bb1c` | 50313326326 | green, attempt 1; 0 and 0 |
| — | the fallback of the roots and the parts (#262, answers-05-s7 §4) | #275 | `11a6059` | 50314641909 | **red**, not by it: `transcripts (1)`, issue #284; 0 and 0 |
| — | the smoke checks again that the program does not get Ctrl+Shift+W | #282 | `7fa707d` | 50316772713 | green, attempt 1; 0 and 0 |
| — | X11 waits for the first draw of the written line (fixes #244) | #278 | `c8f6d18` | 50323660671 | green, attempt 1; 0 and 0 |
| 16 (part 2b, second) | the header sections of the project window (P8) | #283 | `2889a1a` | 50325886059 | **red**, not by it: `ported (effect)`, issue #288; 0 and 0 |
| — | the step "open" of the session start waits for the start calls by name (#284) | #285 | `062434f` | 50327633380 | green, attempt 1; 0 and 0 |
| — | t82-clear: the wrapper is fast by its own limits (fixes #288) | #289 | `b672629` | 50332059334 | green, attempt 1; 0 and 0 |
| — | the cleanup query of the page smoke leaves out its own process (fixes #267) | #287 | `dcfe5a6` | 50333684990 | green, attempt 1; 0 and 0 |
| — | the case "after" of the page smoke says what the store held (refs #280) | #290 | `c577cea` | 50335493602 | green, attempt 1; 0 and 0 |
| — | the workbench draws with the sheets of the built pages | #295 | `45cdfce` | 50338757770 | green, attempt 1; 0 and 0 |
| 12 | the tabs in the background and the "looked at" mark | #293 | `a10795f` | 50340186272 | green, attempt 1; 0 and 0 |
| — | golden: `connect` waits for «слушаю» of the daemon it started (fixes #291) | #296 | `7a397b3` | 50341720395 | green, attempt 1; 0 and 0 |
| 15 | the right panel and its width | #297 | `7ba5989` | 50348109056 | green, attempt 1; 0 and 0 |
| — | the first-window key and the windows shown in the pages A/B (answers-05-s7 §5, answers-05-fcp §2, §3) | #286 | `7362bc1` | 50354677481 | green, attempt 1; 0 and 0 |
| — | t82-clear runs the shipped status-line wrapper (fixes #292) | #298 | `c4d63c0` | 50356156517 | green, attempt 1; 0 and 0 |
| 18 | the main tab, the companions and the hand-over | #302 | `028ac96` | 50358175483 | green, attempt 1; 0 and 0 |
| — | X11 counts a render only once the line is in the buffer (answers-05-fcp §5.3) | #299 | `e14a48c` | 50359371120 | green, attempt 1; 0 and 0 |
| — | the journal lines of the project window against the legacy texts (P40) | #303 | `b5395a7` | 50360820407 | **red**, by it: a conflict in meaning with #302, fixed by #304; 0 and 0 |
| — | the journal lines after request 18 (main run 50360820407) | #304 | `4b1b01f` | 50363336767 | green, attempt 1; 0 and 0 |

The rows from #265 are in the order of the merges. The numbers of the requests are those of `S7-РАЗБОР.md`. In each run the repeats were counted in
the log of `static` («start N of 3») and in the logs of the `transcripts` jobs.

**#282.** #272 had taken Ctrl+Shift+W out of the key list of X4 in `test/smoke/term-next.cjs`, because the key closed the only tab and the later
points ran without a terminal. That made the check «the program does not get the keys of the tabs» weaker. #282 brings it back as a point of its
own at the end of the run: the program gets no byte, `term:close` is asked for that tab, no pane is left.

**Request 0, #240.** Before, `importFound` put what a new page found in its localStorage over what main already had, so a width or a folded group set by
`prefs:set` before the import came back old at the next open. Now `prefs:set` keeps in `window-prefs.json` the list of the top-level keys it wrote before the
import (`kept`), the import leaves those keys alone and fills in the rest, and the list is dropped. The trade, as the owners wrote: `sideOff` and `grpOff` are whole
maps, so an old entry of a map the person changed first is not brought in. A shared check changed: «a write is the whole file, with v: 1» expects `kept` in the file
before the import, and still compares the whole file. Main's start is not touched: `window-prefs.ts` is loaded at the first `prefs:*` call
(`window-prefs-lazy.test.mts`).

**Request 1, #241.** The inventory test gets `S7_NOT_DONE` with the rule of `S6_NOT_DONE`: P1–P40, S12, S4, S6, S14, K1–K6, N1–N8 and L3–L7 stand in it with the
request that takes each; the rows that are not S7's are named in `NOT_S7` with whose they are. After #246, P19, P24 and P37 are out of the list. The first run of
the pull request (50185397555) was red in `smoke (3)`: the check X11 of `term-next.cjs`, not #230; issue #244, not restarted. One unit file failed once in the
helper's first full run; it could not be found (the output of that run was not kept), and the next two runs were green.

**Request 2, #242.** The commands and queries of the adapter over the members of `contract/bridge.ts` that the project window uses, each with a made-up answer
in `adapter/fake.ts` (`PROJECT_WINDOW_ANSWERS`, bound to the contract's answer types). Main's `{ error }` is an `IpcError`, a refusal is `Denied`, a rejected
invoke is not retried. No row is done whole, so `S7_NOT_DONE` does not change.

**Request 3, #246.** The tab model of the new project page (`renderer/next/src/project/tabs.ts`) does what the legacy page does with its tabs, without a screen:
the close (P19), the walk over the recent tabs and the step to a neighbour (P36), one new order for `term:reorder` (P20), the «looked at» mark (P24). The test cuts the
legacy functions out of `project-page.js` and runs them and the model on the same steps (fixed cases and 40 drawn runs). P37, the pause of 250 ms, is compared
with the legacy `syncSoon` under a fake clock. The page does not call the model yet: requests 7, 8, 10, 11, 12 and 16 do.

**#247, the check X11 (fixes #244).** On one hover the page asked `term:image` twice and showed no picture; locally it failed 1 run in 4. The legacy page has the
same hides of the card, so it is not a difference of the new page. **The cause is not proved:** the reading is that a late draw made the link of xterm leave and
come again, and the run that failed logged no draws. Only the check changed: a red X11 prints the asks with their times and the events of the page, and the
pointer moves when nothing has been drawn for 300 ms. Locally 6 of 6 green after the change; that is little evidence for a flake of 1 in 4.

**Request 4, #250.** The table has eleven `project.*` testids for the steps of `project-three-tabs`, `agents` and `crooked-ipc`; `AWAITING` in
`renderer-testids.test.mts` names the request of S7 that renders each (5, 6, 9, 12), by the rule of `S6_NOT_DONE`. `drive.cjs` has `PROJECT_IDS` and
`next.sids`, `next.tabMenu`, `next.drag`, tested on a window that records its scripts and on a made-up document. `READY` is unchanged.

**#253, the check of hook-files (refs #248).** When `afterAll` finds a fake app-server alive, the test now names the check that started it and whether a stop
reached it. The cause of #248 is not proved; the next red will carry these names. Main's run on its merge, 50255868352, is red, but not by it: see below.

**#257, W11 (refs #256).** Diagnostics only, in `renderer-projects-menu.test.mts`: the case writes each step with its time, and a watchdog at 4800 ms fails
it with `W11 is stuck after N ms; the steps so far: …`. The limit is not raised and no check is changed. The reading: the case waits for no outside event, so the
7.5 s of the red run is a stall of the runner; the failed run did not log steps, so this is not proved. Six runs of the file beside 24 busy node processes were
green. The issue stays open.

**Request 5, #254.** The new project page draws the frame of `renderer/index.html` with its ids, classes and order (`#side`, `#center`, `#tabrow`, `#adds`, `#panes`,
`#empty`, `#rightGrip`, `#right`, `#bottom`, `#rtabs`, `#title`): the window buttons (P1), the project's colour, icon, name and path with the window icon sent by
`win:icon` (P2), "Settings" (P5), the line of the open tab (P11), every pane in `#panes` (P25) and the words in another language (P39). `frame.ts` keeps the root; the
parts are `header.ts`, `side.ts`, `tabrow.ts` and `plus.ts` (markup only), so requests 6–18 work in their own files. A new phase `project` in `test/smoke/project-next.cjs`
compares the ids of the page in the app with those of `index.html`. No `prefs:set`, `ru.json` and the legacy pages untouched.

**Request 11, part 1, #258.** The model of the layouts only, not yet in the frame: `layout.ts` has the geometry of `renderer/layout.js` and the pure functions of
`project-page.js` for the parts and the focus. `renderer-project-layout.test.mts` (red first) runs the old functions, cut out as text, and the model on the same steps
(fixed cases and seeds): the layout, the tab on the screen, the recent tabs, the waiting keys, the focus, what `layout:set` is given and the log lines are equal after
each step. The preset "Files" is left to part 2.

**Request 9, #259.** The "+" menu as a component (`plus.ts`), the empty window (`empty.ts`) and a new tab (`create.ts`, the only place that builds `human: true`
and `bypass`; `bypass` comes only from "Claude without permission prompts", t851). A tab that main refuses gets the page's own "Error" tab, shown, with the words
in red, and the journal says so. The agents are read at the start, at each opening and on `settings:changed`, one read at a time. P6, P26, P27, P28, P29, N2 and N3 leave
`S7_NOT_DONE`; the testids `project.plus*` leave `AWAITING`. **Found here:** an exception in a view takes the whole window down (`tabrow.ts:28`, `tabColor` on a tab
without `color`); the legacy expression is the same, so it is no divergence of the port. Issue #262, open, not fixed in #259.

**Request 6, #261.** The tab list on the left (P13, without folding) and the strip (P15): the row and the tab of the strip as the legacy `render` draws them (P14, with the
tile in the tab colour, the state drawing and word, the reason of a tab that did not start, the lightning, the warm-up sign), a click shows the tab and a click on the
cross does not (P16), "no connection" is drawn in the list and in the strip (P22), `data-sid` on each (P38). **The cross does not close yet:** it sends `AskedClose`,
which does nothing; the close and its question for a live agent are request 7. `tilePNG` has its test now (S4).

**Request 11, part 2, #260.** The dividers (`Grip`, a drag is the fraction the divider came to; the write of the layout 300 ms after a change and at once on
`beforeunload`; 5 s of pause after a failed write), the "Layout" menu with the five layouts, the presets, "Save" and "Delete", the empty parts and "Files" (its
width is `rightWidth` of main's preferences, read and written by `prefs:get` and `prefs:set`; opening the panel is request 15). P34, P35, N4 and P19 leave
`S7_NOT_DONE`. The live check of the divider is in `project-next.cjs` (a drag to 70 %, `layout:get` says 0.7003). Red first, and a test that fails without the
`beforeunload` listener. Main's run on the merge, 50277913552, is red, not by this request: see below.

**#264, the check X11 (refs #244).** The check writes the rows of each render and what can make xterm draw all rows again: the focus and the blur of the window, the
visibility, a font that came, `focusin` and `focusout`, a lost webgl context and a new box of the pane. **The cause of #244 is still not proved.** What is known from
run 50277913552: the page asked `term:image` for the number 7 twice (at 559 and 826 ms); a render at 574 ms took the card off (a render over the row of a link makes xterm
let the link go and ask again; the card goes away on `leave`); the made-up main of the check has one answer, so the second ask got «image not found». It is not
#260: the term page does not use the frame, and the same sign was red in run 50185397555, before #260. What drew the rows at 574 ms, 570 ms after the write, is
not known; locally a render of rows 0–28 and a new box of the pane came in the same millisecond, and the guess is that on CI the pane changes its size late.

**Request 16, part 1, #263.** The new project page loads the built-in plugins: their tags in the order of `plugins:list`, `kermachPlugin`, `terminalusPlugin`,
`kermachPluginCore`, the host, `makeCaps` of the legacy page and the places `#bottom`, `#right` and `#sideFoot` (`plugins/loader.ts`, `caps.ts`, `host.ts`,
`places.ts`, `adapter/raw.ts`). `openTab` refuses `human` and `bypass` (t851); a press on a plugin row works on the new page. Part 2 is the page tabs, the plugin
items of "+", the bottom line (P12), the header sections (P8), the zoom keys over a page tab (S14) and the conversation ids; P8, P12 and S14 stay in `S7_NOT_DONE`.
The first PR run of #263, 50280498401, was red on `i18n-keys` and was fixed in `15d5c70`. Its change to `plugins/frame/window.js` does the same on the legacy page (the parent of `#title` there is `<body>`, and a missing title still appends, as before), so it ships on the legacy page and in stable too (answers-05-s7 §1.5).

**Request 13, #266.** Hiding the left panel (P3) and folding the groups of the list (P13): the first `prefs:set` of the new page. «Hide sidebar» writes
`{ sideOff: { <folder>: true } }`, «Show sidebar» the same with `false`, and the head of a group writes `grpOff` whole; the class `side-off` of `<html>` follows at once and
at the start. `prefs:changed` is a stream of the hub as well as a key now, so a change from another window hides the panel and folds the group here too.
No D-054: going back to the legacy page shows the values it had before, `docs/renderer-design.md` §3.4. In the same days the check X4 of `renderer-project-page.test.mts`
waited 300 ms for the reads of the start; the cause of the late calls is that the stand had no answer for `prefs:get` and `call.ts` asks a refused read again every
100 ms (#268).

**Decision of the lead (18.12), kept until request 17:** the plugin History has two clicks, "…" by the search (`plugins/history/window.js:693`) and the menu of a row (`:768`). Both call `w.Dialogs.menu` without a check, and on the new page they fail with a TypeError. They stay as they are until request 17, which brings `Dialogs.menu`; the new project window opens only by the flag for now. Request 17 brings a test of these two clicks.

**Red runs of `main` in these days:**
- 50243782541, the scheduled run of 06:54 UTC on `4f51f08` (the merge of #243, only `.md` files, so the code is that of #242): `test/unit/infra/hook-files.test.mts`,
  `afterAll`, a fake codex app-server left alive. Issue #248, open.
- 50255868352, the run on `362a83d` (the merge of #253), job `static`: `test/unit/renderer-projects-menu.test.mts`, W11 (deleting a copy with unsaved files,
  t1071), «Test timed out in 5000ms». It is the second time of this test (the first: 50025790142, a run of #198). Issue #256, open. A unit check cannot be put in quarantine (`test/quarantine.json` lists only scenarios and ported checks), so a second red means: fix it now, the cause or the check (ADR 0006, answers-05-s7 §3); for W11 the owners' word of 17.12 was «open an issue». The next red carries the step names of #257: a step that waits for something that never comes is a bug; if every step moves and only the sum passes 5 s, W11 gets its own timeout with the reason beside it.
- 50277913552, the run on `723b1ca` (the merge of #260), job `smoke (3)`, `SMOKE_ONLY=settings,side,term`: the check X11 of `term-next.cjs`
  («a hover shows the card with the picture of its number …»), `"hovered":{"asked":"[7,7]","picture":false}`, `"clicked":{"asked":"[7]","words":"image not found"}`,
  a render at 574 ms and «card removed at 575 ms». Not a file of #260. Issue #244 is open again; this is the first red run of `main` for it, so no quarantine. The reading of the comment of 10:46 on #244 («main had no picture for 7») is wrong (answers-05-s7 §2): `term:image` is a fake of the check with one answer, its first ask took it, the second ask found the queue empty. The cause is in the check: its quiet of 300 ms began when the observers were put on the page and passed at 304 ms, before the written line was drawn once; the first draw came at 574 ms. The fix is #278 (Fixes #244). Run of #278: X11 passed in 20 of 21 local runs of `SMOKE_ONLY=term`; one run gave no result file (the probe did not start). If it happens again, it is a task of its own.
  Repeats 0, of the sessions 0.
- 50301118981, the run on `615f6e4` (the merge of #273), job `static` (and `checks`, which collects the jobs): three unhandled errors
  `TypeError: document.querySelector is not a function` at `renderer/next/src/project/keys.ts:95`, from
  `test/unit/renderer-project-drag.test.mts:182`. #272 and #273 were each green on their own. The keys of #272 ask the document for an open
  tab switcher on Esc; the drag test of #273 sends Esc to the window through a made-up document without `querySelector`. Fixed by #277: the
  made-up documents of the drag test and of the zoom keys answer `querySelector: () => null`; no check is weakened.
- 50314641909, the run on `11a6059` (the merge of #275), job `transcripts (1)` (and `checks`): session `start` on the new projects page,
  «first difference: session start, step 0:open, window projects plugin:call history.history:waits #1», now `(none)`. Not a file of #275: the
  step "open" waited for 2.2 s of quiet, and under load the answer of `history:waits` came after the step. Issue #284, fixed by #285 (the step
  waits for the start calls by name).
- 50325886059, the run on `2889a1a` (the merge of #283), job `ported (effect)` (and `golden`, which collects it):
  `FAIL t82-clear/check.js`, «демона нет (порт закрыт): строка «USER-LINE ✓», выход за 2596 мс», against a limit of 2500 ms. Not a file of
  #283. Issue #288, fixed by #289 (accepted in answers-05-fcp §5.1).
- 50360820407, the run on `b5395a7` (the merge of #303), job `static` (and `checks`): `test/unit/renderer-project-page.test.mts`, «the tables
  hold no entry that the code has left behind», `AssertionError: on the new page now, take it out of the list: пометка «Главная» не поставлена`.
  By #303: a conflict in meaning with #302, merged 14 minutes before. #302 brought two of the lines that #303 listed as not yet on the new
  page. Fixed by #304.

All four are in the list of known red runs. Repeats 0, of the sessions 0, in each.

**Restarts.** No run of `main` was restarted. Two runs of pull requests were restarted by hand, once each, after an issue was filed:
- #277, run 50303768453: attempt 1 red in `smoke (0)`, the case "after" of `test/smoke/pages-next.cjs` read null from localStorage
  (issue #280; #277 changes two unit tests only). Attempt 2 green.
- #289, run 50328780719: attempt 1 red in `scenarios (legacy)` (`persist.test.mts`, a foreign channel key, issue #291), and `smoke (2)`
  stopped at the job's 10-minute cap (its setup took 7.5 min, answers-05-fcp §5.2). Attempt 2 green. The first comment in #289 named only
  the scenarios; a second comment names both.

### The first-window key: the stop and the answer

#286 began as a draft by answers-05-s7 §5. A window that is never shown has no paint entries, so `fcp_ms` cannot be measured in
`scripts/perf-baseline-main.cjs`, which stubs `show`. The executor stopped, as §5.3 asked, until the owners answered. The answer is
`docs/answers-05-fcp.md` (#294): option 1, the windows shown on the owners' desktop (§2), and the three-build mode passes `--pages=legacy` to
main's side only (§3). #286 merged with both. The field proof is the owners' next sitting (sitting 0, answers-05-fcp §2.5 and §6).

answers-05-s7 §8.1 is dropped (answers-05-fcp §5.6). #274, the fonts of the projects page (answers-05-s7 §6), stays a draft until the owners'
measure (answers-05-fcp §6.2).

### Open issue: #280

The case "after" of `test/smoke/pages-next.cjs` once read null from the localStorage that the legacy page had written (run 50303768453,
attempt 1, of #277). The cause is not found. Two readings are ruled out in the comments of #280:
- the hidden window of the carry-over (`main/legacy-storage.ts`, `snapshot()`): it loads another origin, and in "after" it is not opened;
- a kill before the write: a hard kill gives null only before the bytes are on disk, and in the red run they were on disk 207 ms after
  the write.

#290 adds four `info after:` lines, so the next red run shows the store files, Chromium's own log of the store and the page's keys.

### The requests merged after #304, up to #315 (18.12 and 21.12, UTC)

| Request | What it did | PR | Merge commit | Main run | Colour, repeats |
|---|---|---|---|---|---|
| — | the P20 click after a drag does not depend on the load of the machine | #300 | `975ba03` | 50364714101 | green, attempt 1; 0 and 0 |
| 17 | the page surface and the functions of the command line | #305 | `cd3fd63` | 50368657370 | **red**: the second red of #230, fixed by #308; 0 and 0 |
| — | the report entries for #265–#304 | #306 | `4342b77` | none, only `.md` files | — |
| 14 | the section Projects in the left panel | #301 | `dd9883d` | 50374506793 | green, attempt 1; 0 and 0 |
| — | the plugin menu and the closing tabs as on the legacy page (D-054) | #307 | `7a00afd` | 50379441733 | green, attempt 1; 0 and 0 |
| — | the hidden Projects window of the page smoke keeps drawing (fixes #230) | #308 | `0a8fcce` | 50381404702 | green, attempt 1; 0 and 0 |
| 18b | the Russian texts of the project window | #310 | `3d854d6` | 50383250694 | green, attempt 1; 0 and 0 |
| — | the page smoke counts a failed width in its ready check | #313 | `9722836` | 50384969430 | green, attempt 1; 0 and 0 |
| 16b | starting the browser's window part | #311 | `9be2583` | 50387837766 | green, attempt 1; 0 and 0 |
| 22, part 1 | the twins of the window checks T1 and T2 on both new pages | #314 | `a82b07f` | 50389724448 | green, attempt 1; 0 and 0 |
| — | diagnostics for the case "after" of the page smoke (refs #280) | #315 | `70f5f91` | 50897335580 | green, attempt 1; 0 and 0 |

The rows are in the order of the merges. #300 and #301 are not in the table above, so they are here.

- **D-054 (#307), a decision of the lead.** A menu that a plugin asks for through `Dialogs.menu` is drawn by the new page a little after the call, so a search in the DOM right after
  the call finds no item. `title` and `disabled` travel as fields of the item.
- **D-039 is extended (#310)** with two new keys, `page.failed` and `page.partFailed`: the growth of the Ukrainian dictionary is the second `insert` entry under D-039.
- **The module trace of #310** (one warm start against 1.2.0): 118 modules before the first window, as on `main`, none new; 120 in 1.2.0. Their own time is
  121.6 ms (`main` 119.2, 1.2.0 121.0); one start a side, so a few ms are noise. `ru.json` grows from 117,538 to 125,944 bytes.
- **A mistake of the breakdown.** `S7-РАЗБОР.md` (request 17) says that `KermachTermClose` of a live agent answers with a question. The legacy page asks no
  question: without `force: true` it refuses with code 4. #305 ports what the code does.
- **The tests of the History clicks and of the plugin tag that comes after the start (MutationObserver) in #305 were not red first on their own:** they came with the
  code, in `3e8fd67`; the red commit `43906c3` does not hold them.

**Red runs of `main`.** One: 50368657370, the run on `cd3fd63` (the merge of #305), jobs `smoke (3)` and `checks`: the hidden window of the legacy Projects
page did not take a new width. It is the second red of #230 (the first: 50169958196). Fixed by #308. No run of `main` was restarted.

**Restarts by hand.** The lead restarted runs of pull requests:
- #307, run 50372665815, attempt 1: `ported (legacy)` (`t85-daemon`, issue #309) and `golden`. Restarted once, after the issue was filed. Attempt 2 was cancelled by the next push.
- #307, run 50376741590, attempt 1: `changes`, `static`, `transcripts (2)`, `ported (effect)`, `golden`, `checks`: the runners could not reach github.com at
  `actions/checkout`. Attempt 2: `scenarios (legacy)` and `checks`, the same. Restarted twice; attempt 3 green.
- #310, run 50378341017, attempt 1: `changes`, `static`, `scenarios (legacy)`, `scenarios (electron)`, `ported (effect)`, `ported (legacy)`, `smoke (2)`,
  `smoke (3)`, `transcripts (0)`, `transcripts (1)`, `golden`, `checks`: the network at `actions/checkout`. In the same attempt `transcripts (2)` was red
  by the request itself (the Ukrainian dictionary). Restarted once; attempt 2 is below.
- #311, run 50378416737, attempt 1: `changes`, `static`, `transcripts (1)`, `transcripts (2)`, `scenarios (electron)`, `ported (effect)`, `smoke (0)`,
  `smoke (3)`, `golden`, `checks`: the network at `actions/checkout`. Restarted once; attempt 2 was cancelled by the next push.
- #311, run 50382024513, attempt 1: `smoke (0)` (issue #280) and `checks`. Restarted once; attempt 2 green.

**Red runs of pull requests that were not restarted** (mended by a new commit):
- #305, run 50364259595: `static` and `checks`, the test of the journal lines (P40).
- #310, run 50378341017, attempt 2: `static` (two unit tests over 5000 ms, issue #312), `transcripts (2)` (the dictionary) and `checks`.
- #311, run 50380644442: `smoke (3)` (X9 of `term-next.cjs`: with the browser on the page a click on an address opens a menu) and `checks`.

The run 50381819178 of #310 (`c65156d`) was cancelled by the next push. In a cancelled run GitHub shows `golden` and `checks` as failed.

**#280 after that.** The case "after" was red again in run 50382024513: the page saw only `kermach.moved`, while the files held the width and the mark. #315
adds diagnostics to the next red: the processes, the page's session, a second reader of the same origin and the write batches of the store's log. No check
changes. The cause is not found.

Open: #309, #312, #280.

### The requests merged after #315 (21.12, UTC)

| Request | What it did | PR | Merge commit | Main run | Colour, repeats |
|---|---|---|---|---|---|
| 19, part 1 | the new project page asks main as the legacy page does | #316 | `22326c7` | 50899071906 | green, attempt 1; 0 and 0 |
| 22, part 2 | the window checks T4 and T5 on the new project page | #317 | `d7302d4` | 50900512091 | **red**: issue #319, fixed by #321; 0 and 0 |
| — | the report entries for #305–#315 | #318 | `d8e5887` | none, only `.md` files | — |
| — | T4 and T5 wait out the daemon's first key refusal (fixes #319) | #321 | `aec5975` | 50904934648 | green, attempt 1; 0 and 0 |
| — | the normalizer of the golden transcript hides the hashes first (fixes #323) | #324 | `2c34421` | 50908312992 | green, attempt 1; 0 and 0 |
| 19, part 2 | the twin of `project-three-tabs` | #322 | `3c40fac` | 50910214072 | green, attempt 1; 0 and 0 |
| 20 | the twin of `agents` | #325 | `03278d6` | 50912400548 | green, attempt 1; 0 and 0 |
| — | the normalizer names the ids of the tabs before the port (refs #323) | #327 | `97602a8` | 50915445929 | green, attempt 1; 0 and 0 |
| — | the watchers of the plugins hear of new icons, a lost link and a carried tab; a tab a plugin opens is being made (a list on its way does not bring it before its answer) | #326 | `c200447` | 50916729032 | green, attempt 1; 0 and 0 |
| — | the owners' dependency PR 1: the toolchain | #328 | `6b0d3ec` | 50919671679 | attempt 1 **red** (#329, fixed by #330), attempt 2 green; 0 and 0 |
| — | `t141-own` counts the launches of PowerShell (fixes #329) | #330 | `c15b312` | 50925042446 | green, attempt 1; 0 and 0 |
| — | the owners' dependency PR 2: `electron` 45.8.2 | #331 | `46bc5c1` | 50927806938 | green, attempt 1; 0 and 0 |

The rows are in the order of the merges. #317 changed `package.json`, so its merge also ran `release-win` (50900512044) and `release-stable` (50900512106), both green.

**Red runs of `main`.** Two. The first: 50900512091 on `d7302d4` (the merge of #317), jobs `smoke (4)` and `checks`. T4 met the daemon between taking the pipe and writing `daemon.key`
(D-013) and took the refusal for a failure; the product waits it out, the check did not. The loop that did not wait is older than #317; the run that failed is the new leg
of #317. #321 makes T4 and T5 wait. The run was not restarted.

The second: 50919671679 on `6b0d3ec` (the merge of #328), jobs `ported (legacy)` and `golden`. One check of 22: `t141-own` meant "ten checks are one PowerShell launch" and
measured a time (ten: 1432 ms, one: 280 ms, the limit 860 ms). By the code there was one launch; why it was slow is not known. At 23:15 UTC one of the owners (frappe64)
started it again; attempt 2 is green. So the same commit `6b0d3ec` passed: the check does not fail every time. That speaks against a link with the update, but does not
say why the launch was slow. #330 counts the launches. The lead decided to replace the comparison of times with the
count; one slow launch is no longer caught. The old comparison did not catch a launch for every check either: with that mutation it stayed green on a laptop. One local run
of the new probe was red with all its points passed; the exit code was not saved and the cause is not established.

**Red runs of pull requests.** One: 50904890886 (#322, `9c79163`), jobs `scenarios (electron)` and `checks`: the digits of the hook port stood inside a sha256, and the
normalizer replaced the port first (#323). #322 touches neither the daemon nor `test/golden`. The run was not restarted: `main` with #324 came into the branch.
The lead and his helpers restarted no run of 21.12 or 22.12 by hand (as of 22.12, 12:33 UTC); the one restart of these two days is the attempt 2 of 50919671679 above.

- **Changes to CI and to shared checks.**
  - #317: a fifth leg of the smoke in `ci.yml`; 10 minutes on the step «App smoke test, the scripts of this leg» and 20 on the job `smoke` (answers-05-fcp §5.2);
    `run.cjs` checks `--pages` itself. The new check of T4 (the window is on the page asked for) was not red first: a mutation proves it.
  - #321: the loops of T4 and T5 no longer catch a daemon that refuses the key and then accepts it. One that keeps refusing is still red, after 30 s.
  - #322: a second step of the job `transcripts` for the twins of the new project page (`groups.cjs` splits the twins by their pages). The twin found a fault of
    the page, mended there: `term:list` now waits while a `term:create` is out. One local run of this twin was red (the terminal did not stop within 5 s,
    the machine was short of memory at that time, a link between the two is not proven);
    the three runs after it were green.
- **A rule of the twins' comparison is changed (#322). The lead decided it; the owners have not seen it yet.** `test/transcripts/meaning.cjs` compares `term:write` of a
  window on its new page per terminal. The legacy page attaches the tabs one after another, the new one all at once, so two terminals that write by themselves have no order
  between them: they came in the other order in 5 of 12 recorded runs. The check no longer catches the order of `term:write` between two tabs of one window on the new page.
  A missing or an extra write, other data, another order within one terminal and a write to the wrong terminal are still red. `docs/renderer-design.md` §7.3 says so.
- **The entries of the twins** (only `"pages": "next"`; no baseline is changed): 30 for `project-three-tabs` (D-036, D-037, D-047), 12 for `agents` (the same three).
- **#316** brings five things of the new page to the legacy one, each with a red test first. No new divergence.
- **#326: still silent on the new page**, found by reading, not by a run: a change of the language; a change of the look that keeps the terminal's colours; the marks "Main"
  and companion; "keep the cache warm", the context window and "connecting…"; a folded group and a changed list of the background; a list that brings nothing new;
  a layout that keeps the tab on the screen when no page tab is open. Read afterwards: only the changed list of the background is to be mended, in its own request after this report.
- **Red on the author's machine of #322, cause not established:** `tray.test.mts` (2) and `output-order.test.mts` (1) in one full run; `renderer-terminal-keys` X4,
  `renderer-projects-drag` W8 and `test/main-domain/limits-poll` in two others (the EPERM of its cleanup is #320; its `rmSync` now retries). Alone each file passed, and the later full unit runs are green.

### The owners' answer of 22.12 (`docs/answers-05-s7-parts.md`, on #316–#334)

- **The rule of the twins' comparison (#322) is the owners' decision now** (§1.3): «**The comparison rule of #322: yes.**
  `term:write` of a window on its new page is compared per terminal.» It is in renderer-design §7.3, main-design §7.5 and
  the head of `test/transcripts/meaning.cjs`.
- **#330 is accepted** (§1.4): «**#330.** The check meant one launch, and now it counts launches.»
- **P40 closes** (§1.6): «**#334: P40 closes.** The five lines of a user plugin wait for S8, held by the test that names
  them.»
- **Two wanted differences got their rows** (§4): D-056 and D-057.

### The dependencies (the owners' word of 21.12)

The owners' message of 21.12 (not in the repository): «Update the dependencies in two PRs, one after the other, between S7
requests; the owners allow the Electron change.» What they expect of PR 1: «0 type errors, vp check with 0 errors and the same warning count as main, and dist/
(main and daemon) byte-identical before and after; if any of these differs, say so in the PR.» The same message asks for the change of D-055: «correct D-055 in the
register: it cites answers-05-s7 §3, the right place is §1.3.»

**PR 1, #328** (pnpm 12.30.1; `@effect/tsgo` 0.79.0, `typescript` 7.1.2, `vite-plus` 1.11.1), merge `6b0d3ec`. After the merge: `ci` 50919671679 (above),
`release-win` 50919671837 and `release-stable` 50919671721, both green in attempt 1. As expected: 0 type errors, `vp check` with 0 errors and the same number of warnings
as `main` (1270), `dist/` of main and the daemon byte-identical. Beside the expectation, both said in the PR: `renderer/dist/` differs (`mount-*.js` and `project-*.js`
in content; the meaning of the minified code was not compared), and the unit output has a new line of vite-plus about a direct `vitest` import in
`test/unit/renderer-inventory.test.mts`. The test is not changed: the owners asked to change nothing else.

**PR 2, #331** (`electron` 45.7.0 → 45.8.2, alone), merge `46bc5c1`. Inside Electron, Node goes from 24.23.0 to 24.24.0 and Chromium from 156.0.8078.129 to
156.0.8078.159. One package moved in the lockfile. After the merge: `ci` 50927806938, `release-win` 50927806921 and `release-stable` 50927806937, all green in attempt 1;
the scheduled `ci` 51002967941 on the same commit is green too. Before the merge, on a real Electron 45.8.2: `node-pty` loads and spawns without a rebuild, the twin of
`start` and the smoke were green. No speed was measured.

### The requests merged after #332 (22.12, UTC)

| Request | What it did | PR | Merge commit | Main run | Colour, repeats |
|---|---|---|---|---|---|
| — | the report entries for #316–#331 | #332 | `fd49b46` | none, only `.md` files | — |
| — | a changed background list tells the plugins | #333 | `943d78b` | 51061877952 | green, attempt 1; 0 and 0 |
| — | the owners' answer `docs/answers-05-s7-parts.md` (theirs) | #336 | `1efdbe9` | none, only `.md` files | — |
| — | P40 has its test, `S7_NOT_DONE` is empty | #334 | `512c05f` | 51071883345 | green, attempt 1; 0 and 0 |
| — | a `Case` and a Play for P6, P9 and P18; the strip is measured again after a font and a theme; the eight parts go into `S7_PARTS_NOT_DONE` | #337 | `13f285f` | 51078215860 | **red**, #339; 0 and 0 |
| — | the small items of the owners' answer (§5, 1–4), D-056, D-057 | #338 | `b7097aa` | 51081169261 | green, attempt 1; 0 and 0 |
| part 2 | the styles of the browser's bar and view and of a dragged divider | #340 | `d7ecbdd` | 51088380402 | green, attempt 1; 0 and 0 |
| part 3 | a new tab in a layout starts with the size of the focused part | #341 | `0e0d0a2` | 51094663602 | green, attempt 1; 0 and 0 |
| parts 1, 5, 7 | the keyboard goes to the chosen part; P17 «Colour and icon»; presets keep «Files»; `.vis` | #342 | `a88b534` | 51097451436 | green, attempt 1; 0 and 0 |
| — | a `Case` and a Play for P10, L7, P12, P39, N7; a real drag of the panel's edge | #344 | `bc93661` | 51103372439 | green, attempt 1; 0 and 0 |
| parts 4, 6, 8 | the last parts of the layouts and three faults of the plugins' pages | #343 | `3c9c319` | 51105692277 | green, attempt 1; 0 and 0 |
| 21 | the twin of `crooked-ipc` | #345 | `1a5e6ef` | 51109069580 | green, attempt 1; 0 and 0 |
| — | the P34 smoke finds a wrapped text; one stale comment | #346 | `54f59a7` | 51111074153 | green, attempt 1; 0 and 0 |
| — | live checks of a site tab, an agent beside it, a throwing plugin, a refused first list | #347 | `2d58d0c` | 51113990090 | green, attempt 1; 0 and 0 |

The rows are in the order of the merges.

**Red run of `main`.** One: 51078215860 on `13f285f` (the merge of #337), jobs `transcripts (0)` and, as its result,
`checks`. It is the session `plugins` of the **legacy** pages: the window measured its place before the plugins had started
(70x21 against 69x20). #337 does not touch the legacy page. Issue #339. The run was not restarted.
- For the **new** page it is proven that a wait for the plugins that ends before they have started gives a red replay: with
  the wait at 0 ms the twin `project-three-tabs` is red; with 500 ms `agents` and `project-three-tabs` were red on a laptop,
  and with 8000 ms (a change that is not in any branch) both were green.
- For the **legacy** page, which is the red run of the issue, the cause is only read from the code: it waits 500 ms at most
  and then measures (`renderer/project-page.js`, `PLUGINS_WAIT_MS`). It was not reproduced.

No run was restarted by hand after 22.12, 12:33 UTC, and no run of a pull request was red from 12:30 to 2d58d0c.

**Red on a laptop.** The twin `project-three-tabs` once in 5 runs (#341's description): its first difference was the same as
in #339, no `plugin:call roadmap.sync`. That the wait for the plugins caused that one run is not proven. Cause not
established: golden `attach` once (#335), golden `inbox` once (#340's description), `term-next.cjs:427` once (#341's
description).

### The close of S7 (22.12.2026)

S7, the project window, is built: `S7_NOT_DONE` and `S7_PARTS_NOT_DONE` are empty, and no Test cell of the inventory promises
a request of S7. The request numbers that stay in the cells say where a test comes from. The page is still not the default.
One condition of the plan is not met: see «`Case` for each row».

**Added on 23.12.2026.** The second search for lost parts (`docs/answers-05-s8.md` §4.1) went from the code of the legacy page
and not from the rows. It found nine parts that the new page did not have: in P14, P19, P24, P34, P35, P36, K4, N7 and B5. Those of P24, P35, N7
and B5 were seen in the real window too. A part is in `S7_PARTS_NOT_DONE` (B5: in `S8_PARTS_NOT_DONE`) and in the cell of
its row until it is built, and all are built before the close of S8.

#### The nine parts of `docs/answers-05-s7-parts.md`

| Part | PR | How it is proven |
|---|---|---|
| 1. A press or the focus in a page tab focuses its part | #342 | `renderer-plugin-pages.test.mts`; in a hidden window `project-next.cjs` (Ctrl+Shift+W closes the document, not the terminal), red on the old code |
| 2. The styles of the browser's bar and view and of a dragged divider | #340 | `renderer-project-css.test.mts`, every rule of `index.html`, red first; `project-next.cjs`: the computed styles of a site tab |
| 3. A new tab starts with the size of the focused part | #341 | `renderer-project-plus.test.mts`, red first; `project-next.cjs`: created 58x26, before 85x26 |
| 4. An agent's tab that a plugin shows goes beside the page | #343 | `renderer-project-layout-view.test.mts`, red first; `live-next.cjs`: a script agent stands beside a real site (#347) |
| 5. A preset keeps «Files» open or closed | #342 | `renderer-project-layout-view.test.mts`; `project-next.cjs` with the plugin |
| 6. The header of each terminal in a layout | #343 | `renderer-project-tabs-view.test.mts` against `project-page.js`, red first; `project-next.cjs` |
| 7. The weaker mark `.vis` | #342 | `renderer-project-css.test.mts`, no exception any more |
| 8. The icons on the buttons of an empty part | #343 | `renderer-project-tabs-view.test.mts` against `project-page.js`, red first |
| «Colour and icon» of a page tab (P17, named by #334) | #342 | `renderer-plugin-pages.test.mts`; `project-next.cjs` with the plugin Markdown |

**Faults that were not in the owners' list,** found while the parts were built, all mended:
- in a layout a tab went into its part only with the next list (#342);
- a throw in the action of a plugin's item of «+» stopped the word to every plugin (#343);
- in a layout the «Error» tab of a refused first list was not in view (#343);
- `setTab` did not change the tab object a plugin keeps, and `addTab` gave it a colour that is not one (#343).

#### Decisions the owners have seen

`docs/answers-05-s7-parts.md` §1: «**The comparison rule of #322: yes.** `term:write` of a window on its new page is compared
per terminal.» and «**#334: P40 closes.** The five lines of a user plugin wait for S8, held by the test that names them.»

#### Decisions of the lead, confirmed by the owners on 23.12

The owners' words are in «S8» below (`docs/answers-05-s8.md` §2.3 and §2.4). A replaced part of a line stays for a number or an
address, not for words.

**Three changes of the comparison (#345):**

| Change | What the check no longer catches |
|---|---|
| Sync reads that the run makes itself (the sweep of the bridge) pair with as many equal reads of the baseline; only the rest is folded | Which of two equal reads of the baseline is the page's own and which the sweep's: they are paired by value and count within a step and a window, not by who asked |
| A `relog` with `"part": true` replaces a plain substring in every line of that launch and step | The entry no longer names the whole line it changes: a line that got the new substring without being meant to is accepted |
| `{"$file"}` is allowed in the `answer` of an added ipc record too (`answers-05-s5.md` §5 spoke of `answer`) | A change of the text of `plugins/translate/ru.json` itself: the expected answer and the run change together |

The run's own reads are never folded or dropped, and a relog or a file that replaces nothing or names no file is refused.

**What proves a row in S8.** A live check in a `.cjs` file will count only for the rows B1–B13, K15 and N14: the number of
the row is in the name of the check, and `legs.cjs` runs the file. Every other row still needs a `.test.mts` test. The reason:
the browser's screen is drawn by a real `webview`. The first request of S8 changes the rule.

#### Tests that were not red first

- T4 of #317 had no honest red: the new check (the window is on the page asked for) is proven by a mutation.
- The test of D-056 (#338) was green from the start, as the owners' §4 said; proven by a mutation since: with the second
  `term:attach` asked only after the first is answered, that test alone is red.

#### `Case` for each row: not met, and taken back by the owners on 23.12

The owners took the condition back (`docs/answers-05-s8.md` §2.2), and the list `S7_NO_CASE` is gone. This is the count at the
close of S7.

`docs/answers-05-spikes.md` §3: «Every row of the inventory gets a `Case` with a Play on the new page, named by its row id,
in the step that builds that row.» Counted on `3c9c319`:

| Step | Rows | With a `Case` of their number | Without |
|---|---|---|---|
| S5 (S1–S26, W1–W20) | 46 | 0 | 46 |
| S6 (X1–X12, S26, S6, S14) | 15 | 0 | 15 |
| S7 (P, K, N, L and the parts moved from S5) | 63 | 8: P6, P9, P10, P12, P18, P39, L7, N7 | 55 |

Five rows are counted in two or three steps: S4, S6, S12, S14 and S26. S5 has `Case` values, but they are named by screens,
not by rows. The terminal of S6 has no `Case` at all.
On 22.12 the rows of S7 without a `Case` stood in `S7_NO_CASE`; S5 and S6 had no such list, and no answer had taken the
condition back yet. For the browser rows (B1–B13) the screen is not drawn by a component of ours, so there is nothing to write
a `Case` from.

#### Changes to CI and to shared checks since #332

- #337 and #344 add the list `S7_NO_CASE` and new checks of `term-next.cjs`.
- #345 changes three rules of the comparison (above).
- #346: the P34 check takes the line ends out of the text of a shell before the search.
- #347 adds two starts of the page smoke, `live-site` and `live-refused`.

#### What was not checked in a window

The live checks of #347 (`test/smoke/live-next.cjs`, hidden windows, in CI) cover a site tab with a real `webview` (opened in
the focused part, carried in the strip, closed by its cross), an agent's tab beside the site, a throw in an item of «+», the
«Error» tab of a refused first list, the icons of an empty part and the header of an agent. They found no fault in the page.
What is left:
- A real press inside a site moving the focus of the layout, in one chain. In a hidden window the page gets `focus` on the
  `webview` but no `focusin`, the legacy page too, so the press and `focusin` are checked apart. The steps for a window on the
  screen are in #347.
- A really lost daemon (the check sends `term:lost` itself) and a real agent (a script of the kind `claude`).
- The header of a terminal in the looks of the window other than the usual one.
- `setTab` and the colour of `addTab`: the object the plugin keeps (unit tests only).
- The size through `host.openTab` (a unit test only).
- A real mouse inside a site while a divider is held (the computed style was checked).
- Real presses on a desktop, macOS, a live Claude Code. No timings on the laptop.

#### Two questions for the owners (answered on 23.12: `docs/answers-05-s8.md` §2.1 and §2.2, see «S8»)

**First.**

**How should the replay treat a launch in which the 500 ms ended before the plugins had started (#339)?** One way is the rule
of `starts.cjs`: a launch whose journal says so begins again, three starts at most, and each start is printed. The page would
have to write such a line, which it does not do today. No limit is raised and no divergence is added meanwhile.

**Second. What becomes of the `Case` condition?** It is not met for S5, S6 and S7 (the table above), and for the browser rows
of S8 a `Case` cannot be written.

#### Open issues and pull requests (GitHub, 22.12)

- #339 (the red run above), #335 (golden `attach`), #320 (`limits-poll`, EPERM) and #312 (two unit tests over 5000 ms): #338
  changed the tests of #320 and #312, the issues are still open.
- Other flaky checks: #309, #280, #256, #248, #219, #216, #188, #97.
- #251 (the new Projects page: the time from data-ready to ready-to-show), #231 (a width that changes while a program writes),
  #179 (the carry-over of `localStorage` when the program ends at once).
- #274 is a draft that waits for the owners' measure.

## S8. The plugin host (from 22.12.2026)

**S8 is closed** on 23.12.2026, on `01e694c`. #383, #397, #398, #399, #400 and #401 are merged, and so are the answers to §3.1 (#339;
#386, #396), §3.2 (#391) and §3.3 (#390) of `docs/answers-05-s8.md`.

The new project window is the default in channel `next` since #406, with no speed gate (`docs/answers-05-s9.md` §3.1). In stable it is
still `legacy`, until S9.

### What S8 has done

| Part of S8 | PR | How it is proven |
|---|---|---|
| The list of what S8 has not done, held by the inventory test | #350 | `renderer-inventory.test.mts`, red first |
| A plugin of the person runs in its Worker (H1, H2, the five lines of P40) | #352 | `renderer-user-plugin.test.mts`, 17 tests with the real `plugin-worker.js`, red first; `user-plugin.cjs`: the same steps on both pages in three looks |
| The twin of T6, plugins from before 04 | #353 | `run-plugins-pre04.cjs` on both pages: 14 checks and the same journal lines |
| The browser: tabs, links, keys, on and off (B1, B2, B11, B12) | #355 | `browser-next.cjs`, both pages |
| The browser: views, panel, screenshot, element, downloads (B3, B4, B5, B10, B13) | #357 | `browser-views.cjs`, both pages |
| The browser: permissions and the agent at work (B8, B9, a part of N14) | #360 | `browser-agent.cjs`, both pages, with the real command `kermach browser` |
| The twin of the session `plugins` | #373 | `test/transcripts/next/plugins.cjs`: 45 steps, the built-in plugins of its list off and on (`stream` and `themes` are not in it) |
| The browser: marks and bookmarks (B6, B7, K15, the rest of N14) | #383 | `browser-marks.cjs`, both pages |

### The requests merged from #348 to #384 (22.12–23.12, UTC)

| PR | What it did | Merge commit | Main run | Colour |
|---|---|---|---|---|
| #348 | the close of S7 in both reports | `54be2e8` | none, only `.md` files | — |
| #349 | the commands for the owners' measure of the project window | `2fc531d` | none, only `.md` files | — |
| #350 | the rows of the plugin host and the browser in the inventory test | `649d146` | 51121420991 | green |
| #352 | a plugin of the person in its Worker | `1a32384` | 51125505705 | green |
| #353 | the twin of T6 | `bd62c8e` | 51128722214 | green |
| #355 | the browser, live; the button «Browser» is shown | `61ef7f0` | 51134900038 | green |
| #356 | the test guard closes the pipe of the command `kermach` and drops its variables | `2c013ad` | 51138504614 | green |
| #357 | the browser's views, screenshot, element and downloads, live | `a98773b` | 51148639092 | **red** |
| #358 | a failed size of the Projects window says whether frames came | `474e958` | 51154638510 | **red** |
| #359 | a menu wait in vain says what the hidden window did | `aa57f47` | 51165610732 | **red** |
| #360 | the agent in the browser, live | `62ec2b7` | 51173155629 | green |
| #364 | the removal of a download's temporary folder is repeated | `46d9fed` | 51178272856 | green |
| #365 | t85 sees the writes of `sessions.json` by a watch of the folder | `a2443ab` | 51186468046 | green |
| #367 | the smoke says where the frames of a hidden window stop | `f4c0c9a` | 51189588611 | green |
| #368 | a broken download is cancelled after its event | `e817bc7` | 51191255165 | **red** |
| #370 | a plugin that is switched on is told of the tabs | `386b9ff` | 51194228576 | green |
| #369 | a smoke phase killed at its limit is red | `547144d` | 51196365498 | **red** |
| #373 | the twin of the session `plugins` | `e5f9a3a` | 51200006276 | green |
| #375 | a red B10 check says what is left of the temporary folder | `c76de82` | 51201764832 | green |
| #376 | the comparison rules, the inventory, when the project window flips | `b9f641e` | 51203965446 | green |
| #377 | the numbers of the normalization are kept from the pid rule | `af1f1bc` | 51205647922 | green |
| #378 | the scenarios that read the hook variables of a tab wait for all of them | `d4da8db` | 51207823905 | green |
| #379 | the browser phases say which script failed | `d31165a` | 51215228321 | green |
| #380 | the walk of the tabs is cancelled when the person leaves the window from a site | `8c54aa7` | 51216847159 | green |
| #381 | the owners' answer `docs/answers-05-s8.md` (theirs) | `a845000` | none, only `.md` files | — |
| #384 | the folder of a cancelled download is removed again when it comes back; D-059 | `e950344` | 51225399860 | green |

The rows are in the order of the merges. These are 23 runs: 18 green, 5 red. Every run is attempt 1: none was started again.
Inside the runs no replay needed a second start and there was no wait for the store.

### The five red runs of `main`

| Run | What failed | State |
|---|---|---|
| 51148639092 | `list-old`: the size of a hidden window did not come (#230) | the cause is not found; #358 prints more |
| 51154638510 | `menu-old`: a press was not heard (#216) | the cause is not found; #359 and #367 print more |
| 51165610732 | `menu-old` (#216) and a temporary folder that stayed (#362) | #216: the window had 0 frames, why is not found. #362: the cause is found (below) |
| 51191255165 | the length 2000 taken for a pid (#371); `agent-old` stopped with an error of a script (#372) | #371 is mended by #377; the cause of #372 is not found, #379 prints more |
| 51196365498 | `views-old`, B10: a temporary folder that stayed (#362) | probably the same cause as below; the run did not print when the folder was made. The record the owners asked for (§3.4) is in #362 |

### Faults the checks found

| Fault | Where | Mended |
|---|---|---|
| The button «Browser» of the strip was always hidden | the new page | #355 |
| The Roadmap switched on in «Settings» did not start its main part: a card «in work» whose tab was gone stayed so (#366) | the new page | #370 |
| The walk of Ctrl+Tab was not cancelled when the person left the window from a site (#374) | the new page | #380 |
| A broken download was cancelled from inside its own event (#363) | the browser plugin, both pages | #368 |
| The temporary folder of a download was removed once and the error was ignored (#362) | the browser plugin, both pages | #364 repeats the removal, which was not enough. The cause: the cancel comes before Chromium has moved the file into our folder, and Chromium makes the removed folder again. #384 looks for the folder of a cancelled download for 10 s and removes it again: in experiments 112 of 600 cancels, and 54 of 200 under load, left an empty folder without it and none with it. A program that ends within those 10 s can leave the folder |
| A temporary folder stayed after another program had held its file (run 51188110007 of #369) | the browser plugin | no. The cause above does not explain it; issue #382 |
| The new page began the 500 ms of the first terminals before it asked for the plugins (#339) | new page | #396 |
| Marks sent to an agent whose tab is being closed are lost without a word (#385) | the browser plugin, both pages | no: after 05 (the owners, `docs/answers-05-s8-close.md` §1) |
| A smoke phase killed at its limit counted as green | the runner | #369. It hid nothing in the 17 finished runs of main that were looked at |

### The owners' answers of 23.12 (`docs/answers-05-s8.md`)

They accept the close of S7 (§1.1) and S8 so far (§1.2). Their words on what we had asked or decided ourselves:

- **#339, plugins later than 500 ms** (§2.1): «begin the launch again, and read the reason from the record», «No new journal
  line, and no change to either page.» How to do it is in their §3.1. Done: #386. «no change to either page» was replaced by `docs/answers-05-s8-close.md` §3 (#396).
- **A `Case` for each row** (§2.2): «we take the condition back», «What proves a row is a test with its number. That stays, with
  no exception.» Also: «The report counts 116 rows without one, and nobody will add them now.» So `S7_NO_CASE` and its test are gone,
  and the plan's §5 does not ask for a `Case` any more.
- **A live check as the proof of B1–B13, K15 and N14** (#350, §2.3): «yes, on the terms you wrote: the number is in the name of the
  check, and CI runs the script.»
- **The three comparison changes of #345** (§2.4): «yes. A `relog` with `"part": true` stays for a number or an address inside a
  line, not for words.»
- **The two comparison rules of #373** (§2.5): «yes.» and «Both rules are for one session on the new page only.» What they no longer
  catch is in the table below.
- **The added part of D-057, and D-058** (§2.6): «yes.» The owners looked for a second #366 among the watchers of the plugins and
  add: «This is read in the code, not seen in a window.»
- **#280 and the flip** (§2.7): «#280 does not hold the flip any more», «The issue stays open for its cause.» The flip itself (§4.3):
  «When the A/B passes and S8 is closed, a pull request sets `DEFAULTS.next.project` to `next`. It does not wait for us. If a row is
  over +10 %, the flip stops and we decide.» Replaced by `docs/answers-05-s9.md` §3: channel `next` has no speed gate, and a
  row stops a stable flip only when the new page is more than 50 % worse.
- **After 05** (§2.8): #354 (the rename in the daemon), #351 (a user plugin whose `setup` throws) and #361 («Mobile» is 980 px wide).
  «All three are in 1.2.0 too.»
- **A hidden window with no frame** (§3.3): a phase may begin again, «only when `stuck.cjs` has measured it». Done: #390. What it
  can hide, in their words: «a page that stops drawing in one start of three. The printed starts are counted in the report.»

| Rule of #373, only for the twin of `plugins` | What the check no longer catches |
|---|---|
| The `list` of the plugin Limits is not compared in a step where the clock brought it (a timer of 30 s, `plugins/limits/window.js`) | In a step with a `limits get`, an empty `list` too many or missing |
| An entry of D-057 that drops a call takes the one empty `list` of that call with it (`lists: 1`) | In those steps, that one empty `list` missing for another reason |

### The differences (`docs/divergence-register.md`)

- **D-058, new:** the open «Settings» ask `term:sleepState` twice when main itself switches «Browser» off. A person sees nothing.
- **D-057 is extended:** the plugins are not told of the tabs after a change of the settings that touches neither the language nor
  the look; a plugin that is switched on is told at its start and once more.
- **D-059, new** (#364, #368, #384; the owners' §3.5): the browser's downloads on both pages differ from 1.2.0. The temporary folder
  is removed with repeats and once more when it comes back, a folder that stayed gets a line in the journal, and a broken download
  is cancelled after its event.

### The requests merged after #384 (23.12, UTC)

| PR | What it did | Merge commit | Main run | Colour |
|---|---|---|---|---|
| #388 | the S8 section of both reports, the words that follow from the owners' answers | `fa76aeb` | 51229291060 | green |
| #387 | t333 counts the writes of `sessions.json` without holding the file (#309) | `903738d` | 51230863222 | green |
| #390 | a phase whose window draws nothing starts again, three starts at most (§3.3) | `e117f78` | 51232281047 | green |
| #389 | a live check of the browser knows its own tab by the number and the start time | `ab08c74` | 51233711719 | green |
| #391 | the phase `after` starts once more when its page read null and nothing was imported (§3.2) | `99f7237` | 51235863149 | green |
| #392 | the three functions of Markdown for the links of a terminal, live on both pages | `d84f720` | 51237431778 | green |
| #393 | a new list keeps the parts of the layout (P34, P35); the nine parts go on the list | `ef72fb8` | 51241502498 | green |
| #395 | the owners' answer `docs/answers-05-s8-close.md` (theirs) | `6659007` | none, only `.md` files | — |
| #394 | a tab in the background, the steps in the new frame, F2 on a site tab (P19, P36, K4) | `84a5037` | 51245987899 | green |
| #396 | the first terminals wait for the plugins as long as on the legacy page (#339) | `18b369f` | 51250507004 | green |
| #386 | a replay whose plugins started late begins again (#339) | `7121c88` | 51253779929 | green |
| #383 | the marks and bookmarks of the browser, live (B6, B7, K15, the rest of N14) | `513e0eb` | 51255688765 | green |
| #397 | looked at, the reason of an error, the focus after Esc (P14, P24, N7, P18); D-060 | `75125ca` | 51257833033 | green |
| #398 | the five parts left: the layout after a move, a tab that is asked for before it is there (P24, P34, P35) | `e0a0d74` | 51261716692 | green |
| #399 | the live and terminal checks know their own tabs by the number and the start time (tests only) | `6399832` | 51265582058 | green |
| #400 | the script of the memory hour: preparation of S9 | `10ceebc` | 51267680275 | green |
| #401 | the bottom line of the project window (P12) in the order of the legacy page, and a live check of the plugin parts | `01e694c` | 51317996235 | green |
| #402 | the close of S8 in both reports | `f99b729` | none, only `.md` files | — |
| #403 | the owners' answers on the close of S8 and lighter speed rules (theirs) | `9588a4d` | none, only `.md` files | — |
| #404 | only a row more than 50 % worse stops a flip | `e78ceea` | 51358919152 | green |
| #405 | D-061, D-062 and the plain terminal of D-060, with the test of D-061 | `232d885` | 51361035744 | green |
| #406 | the project window opens the new page by default in channel next | `7a352cb` | 51369344701 | green |
| #407 | the list of parity for the person, in Ukrainian | `ca0b0b2` | none, only `.md` files | — |
| #409 | docs after the flip of the project window in next | `0bfab99` | none, only `.md` files | — |
| #410 | the new project window is the default in channel next | `bff9e11` | none, only `.md` files | — |
| #413 | smoke: the hover of a link after a dialog | `15cd42f` | 51405239439 | green |
| #414 | the shared layer in the parity list, the merges from #402 | `9cff697` | none, only `.md` files | — |
| #415 | ADR 0009, the new pages in `architecture.md`, one release for the stable flip | `8c512ad` | none, only `.md` files | — |
| #416 | a window without `ready-to-show` says why in `main.log` (#408, D-063) | `bbbd3da` | 51445039492 | green |
| #418 | the record of a hung start names the state of a document with no root element yet (D-063) | `f8df892` | 51457646985 | green |
| #419 | the page process of a window that opens has the normal priority (D-064) | `bf3a3a7` | 51576228899 | green |
| #420 | the project window is never shown without its frame (D-065) | `a26e7d3` | 51600683138 | green |
| #421 | the start asks the system for no fallback font: the signs are icons (D-066) | `05a45b2` | 51607699049 | green |
| #423 | the measure's gap is the first paint, not the texts | `363e654` | 51641976764 | green |
| #424 | a `settings.json` with a byte order mark is read (D-067) | `790267b` | 51642005720 | green |

The rows are in the order of the merges. These are 27 more runs of `main`, all green in attempt 1. From #348 to #424 that is
50 runs: 45 green, 5 red. One run is counted for each merge that started a run; the daily runs by the schedule are not counted.

**A red run on a tag, not on `main`** (so it is not in that count): 51397685880, the tag `next-v1.3.0-1` on `bff9e11`,
attempt 1. `smoke (1)` failed in its phase `browser-old`, and `checks` with it. The cause was in the probe, not in the
program (#411): the two mouse moves of a hover went together after a dialog. #413 mends the probe.

### The second search for lost parts (§4.1)

It went from the code of the legacy project page and not from the rows of the inventory, and found **nine parts** that the new page
did not have: seven by reading the code, two more when the doubtful places were tried in the real window (#393). The owners:
«We had compared names, ids, texts, listeners and styles, and those cannot show what the page does.» (`docs/answers-05-s8-close.md` §2).

**Why the inventory did not show them.** A row has one test with its number, and that test did not have to reach every part of the
row. P36 named the order of the list on the left for Ctrl+Tab only; P19 did not try a tab that goes to the background; in the test of
P24 a tab never changed its state while open; K4 said nothing of a site tab. The test of the tabs compared the functions one by one,
without a layout and without page tabs.

| Parts | State |
|---|---|
| P34, P35 | built, #393 |
| P19, P36, K4 | built, #394 |
| P14, P24, N7 | built, #397 |
| P24, P34, P35: the five parts left after #397 | built, #398 |
| B5 | not built: D-060 |

**What the finding rests on.** The tables that set the legacy page against the new one were checked by reading the code. Of the table
of the focus after a menu, only the menu «⋯», the close of a page tab and a press outside the menu of a terminal tab were run on both
pages; its other lines were read in the code only.

**Small differences that stay, none of which a person sees:** nobody asks for `window.RTabsNeed`; the keys of the tabs and F2 on the
new page also stop the event; the programs' own plugins do not use `KermachSwitch`, `Layout`, `States`, `Keys`, `AgentLogos` and the
other windows of `Dialogs` on `window`, and a plugin of the person runs in a Worker and does not see `window`.

**The drawn test** (`renderer-project-list-legacy.test.mts`: the legacy functions run beside the new page) found more. Nine small
differences came with its first form, all fixed in #393. With the stubs taken out and the missing steps added (§4.3) it found
differences that #397 fixed; one of them: when main sends no state for an ended program, the new page wiped the state, the legacy
page keeps the one before. #397 also mends the focus of the question of an unsaved document (P18).

It left five parts, of P24, P34 and P35; #398 builds them, and `S7_PARTS_NOT_DONE` is empty. With the steps of #398, 8000 runs
found one more difference (700140: main asks for a tab while another part waits), fixed there. After that 16000 runs found nothing:
2000 from each of eight seeds. These runs were on a laptop, in a copy of the test that is not in the repository (the description of
#398). 200 drawn runs of 60 steps are in the test.

**The window parts of the plugins.** The twin of the session `plugins` says «Every built-in plugin», and its list has no `stream`
and no `themes`. Both are off by default, so on the new page they were loaded and never switched on. `themes` has no window code of
its own. This was found when the four parts of the item «Plugins» of the checklist were proven one by one.

The live check of #401 (`plugin-parts.cjs`, the same steps on both pages) found Stream scene, Credits, Limits with the window
«continue after reset», Git and their words in four languages the same on both, and one difference, mended there: the bottom
line (P12). The counter of the terminals stood between Git and Limits in the looks without an `order` for it, and the label of
the cache after Git in every look measured. The unit test of the wait for the plugins made up that wait itself and could not
see it lost; it runs the real `terminal/area.ts` now. The first run of the request (51278617619) was red in `smoke (1)`: the
probe shared its project folder with the phases `project` and `browser`, and the panel of Git showed their files; mended in
`74b1ae3`, the program was not at fault.

**The layout after a move, in the real window, before the mend of #398:** the legacy page wrote the file of the layout again, the new
one did not. After the daemon began again the tabs stood in their own parts on both pages: no harm to a saved layout was seen.

### #339: the first terminals and the plugins

- **The cause.** The new page began its 500 ms before it asked `plugins:list`; the legacy page begins them after. The owners read
  this in the code (§3: «This is read in the code, not measured.»). On a laptop: the new page began 9–13 ms before the question;
  with `project:info` delayed by 600 ms it was red 3 of 3, the legacy page green 3 of 3.
- **The mend.** #396: the clock begins when `plugins:list` is asked, the settings are read and the browser's tag has run or failed.
  #386: a replay whose plugins started late begins again, three starts at most.
- **The count, on a laptop** (not in GitHub CI), session `project-three-tabs`, five runs of each page:

| | legacy, by first start | next/next, by first start | next/next, by launches |
|---|---|---|---|
| before #396 | 0 of 5 | 1 of 5 | 3 of 7 |
| after #396 | 0 of 5 | 0 of 5 | 0 of 5 |

- **What the proof stands on:** the test of #396, red first (6 of 7 on the old code), and the experiment with the delay. Five runs
  alone are few. The red run of CI that opened the issue (51078215860) was on the legacy page; what took more than 500 ms there is
  not known.

### D-060

In the register since #397. The owners (`docs/answers-05-s8-close.md` §4.2): «On the legacy page an agent that a cancelled Ctrl+Tab only passed gets the next screenshot. The new page gives it to the agent the person chose last, and that is what they expect.»

### The printed repeat starts

**GitHub.** All runs of the workflow `ci` created on 23.12 from 02:00 UTC to 51317996235 (the run of the merge of #401), on `main` and on pull requests; the log of each
(`gh run view <id> --log`) searched by a script for the printed lines of the four repeats: a window that drew nothing, the phase
`after`, the snapshot of `localStorage`, a replay that begins again. 45 runs, 44 with a log; 51227915682 was cancelled and has
none. The daily run by the schedule of 23.12 (51276948287) is not among them; it printed none.
The rule of §3.3 was in the code of 35 of these runs, that of §3.2 in 32, that of #339 in 19.

**One printed start:** run 51237431778 (`main`, the merge of #392), `smoke (3)`, 03:30 UTC, the phase of the sections, the groups and
the drags of the legacy projects window: the window drew nothing, the second start passed, the run is green. Why it drew nothing:
cause not found. No other repeat was printed.

**Laptop**, from the records we kept (not every run leaves one; the probes with a deliberate fault are not counted):

| When (UTC) | Session | Reason | End |
|---|---|---|---|
| 23.12, about 02:36 | `project-three-tabs`, next/next, the branch of #386 | the window measured its place before the plugins had started: starts 2 and 3 | red |
| 23.12, about 04:33 | `project-three-tabs`, next/next | the snapshot of `localStorage` was not taken in 3 s: start 2 | green |

### Causes that are not found

- #372, `agent-old` stops with «Script failed to execute» and does not say which script: cause not found.
- #216, the menu of a project does not open once on the legacy projects page: cause not found.
- #230, the hidden window of the legacy projects page does not take a new width: cause not found.
- #280, the phase `after` read null from a `localStorage` that the legacy page had written: cause not found.

### Questions for the owners

1. **A refused `settings:get`.** The new project page still asks for its terminals; the legacy page does not. There is no row in the
   register. May it stay as it is? Our advice: yes.
   **The owners' answer** (`docs/answers-05-s9.md` §2): «A refused `settings:get`: it stays as it is. The window has its terminals, and the legacy one has none.» D-061.
2. **Ctrl released on a plain terminal** (from the description of #397). You wrote about a *cancelled* Ctrl+Tab only. The same holds
   when Ctrl is released on a plain terminal: the legacy page gives the screenshot to an agent passed on the way, the new page to the
   one chosen before. Is that right too? Our advice, not your decision: yes, keep the new behaviour, for the same reason as in
   D-060: the person gets the agent they chose.
   **The owners' answer** (`docs/answers-05-s9.md` §2): «Ctrl released on a plain terminal: yes, the new behaviour. Add the case to the row of D-060.» D-060.
3. **The measure scripts and the home folder.** `scripts/perf-baseline.cjs` (run by `perf-gate.cjs`) and `scripts/perf-term.cjs`
   do not replace the home folder; this is seen in the code: `guard.scrub(process.env)` (`perf-baseline.cjs:79`, `perf-term.cjs:85`)
   drops only some `KERMACH_` and `TERMINALUS_` variables, and by default the plugin History reads the agents' folders under `os.homedir()`
   (`plugins/history/main.js:120-125`). That the plugin did read journals in these runs was not measured separately. Both pages
   run in the same conditions, but live journals can add noise. We have not changed the scripts. Should they replace the home folder, or stay as they are so that
   the numbers compare with 1.2.0? Our advice: do not change them before your measures.
   **The owners' answer** (`docs/answers-05-s9.md` §2): «The measure scripts and the home folder: no change. The numbers must compare with 1.2.0. We close our own agents for the
   sittings.»
4. **The browser's tag that never answers** (#396). On the legacy page it is a plain `<script>` that holds the parser, so the window has
   no terminals at all. The new page waits for the tag at most 500 ms after the list of plugins and the settings, so the first
   `term:list` goes 1 s after the list at the latest. There is no row in the register. Our advice: keep the new behaviour.
   **The owners' answer** (`docs/answers-05-s9.md` §2): «The browser's tag that never answers: it stays as it is.» D-062.

### The commit that closes S8

`01e694c`, the merge of #401, the last request with code (main run 51317996235, green). The owners look at the speed of the project
window on it or on a later commit when convenient, and nothing waits for that (`docs/answers-05-s9.md` §4.1).

### What the checks do not see

- **B4:** the developer panel is not opened. Its three functions are replaced and the calls are counted.
- **B5:** drawing in the screenshot editor is not checked.
- **B7:** a project has one window, so what the windows of one project share is not checked by two windows; a drag is begun by
  the mouse and its drop events are sent from the probe.
- **The plugin parts (#401):** the network is closed in the main process only, not in the page; «continue after reset» was not
  turned on; the look Glass, which is there on macOS only.
- **B10:** the five minutes without an answer to «Save the file?» were not run.
- **#374:** the window of the probe is hidden, so the probe emits its `blur` itself. Nobody really left a window.
- **#370:** a card whose agent is alive, a wave and the checker were not tried.
- **Calls of `window.kermach`:** the real path of a dropped file (`filePath`); what the page does when main refuses `term.ctxWin`,
  `term.ctxDefault` or `term.restart`.
- A real agent (scripts stand in for it), the clipboard of the system, a person at the keyboard, macOS. No timings on the laptop.
- The owners' measure of the project window (`docs/migration-05-measure-desktop.md` §11) has no result in the repository yet.

## S9. The flips (closed on 26.12.2026)

**1.3.0 is published.** Channel stable opens both windows on their new pages, in one release. The legacy pages are still in
1.3.0, as the way back.

### The conditions (plan §5, S9)

- [x] The parity list of both windows is green, but for the rows the owners have settled (S8).
- [x] The A/B is within the limit: no row is over +10 %, and every wait of a person is 43 to 51 % shorter on the new pages. The empty
      window is 77, 75 and 68 ms by the median, under the 100 ms (`docs/migration-05-measure-desktop.md` §12).
- [x] The memory hour: 147.6 MB at minute 10, 138.3 MB at the end, listeners and timers back to their start. It was the fourth
      start; the first three stopped by themselves while other builds held the processor
      (https://github.com/delorostislavbiz/kermach/pull/417#issuecomment-8078376612).
- [x] Rostyslav's answers to the 25 points of `docs/migration-05-parity.uk.md`: all yes, 25.12.2026 (#430).
- [x] One planned hour on an installed `next-v1.3.0-3` (`b9c8410`), in place of the days of use (#431). The owners, 26.12.2026: «the
      owner's planned hour on next-v1.3.0-3 passed with clean logs».

### The release

| | |
|---|---|
| Tag | `v1.3.0` on `36b5b71`, the merge of #417 |
| Published | 26.12.2026, 13:29 UTC |
| `release-stable` on the tag | 51951044770, green in attempt 1 |
| `ci` on the tag | 51951044587, green in attempt 1 |
| `Kermach-Setup.exe` | sha256 `bd3a63827e2900d926c4aa71d15f620c1de27bcffd652ba309bbc981b92a2aed` |

The install smoke of the next release updates from 1.3.0 too: `release-stable.yml` pins it by this sha256.

### What did not go by the plan

- **Rostyslav's couple of hours on the draft of 1.3.0 did not happen before the publishing,** though the plan asks for them.
- **`effect` 4.2.2 was not raised before the tag,** though the plan asks for that; it was published on 23.12.2026.
  1.3.0 ships with 4.2.1. The owners have now
  agreed to the upgrade: it comes after S10, in a pull request of its own.
- **The build was not measured against a fresh 1.1.1.** The short measurement has no such side (`docs/answers-05-s10.md` §6).

### The requests merged after #424 (24.12–28.12, UTC)

| Request | What | Merge | Run of `main` | |
|---|---|---|---|---|
| #426 | the projects window is never shown without its frame (D-068) | `689c49c` | 51672724173 | green |
| #429 | the owners' answers on S10 (theirs) | `341b09e` | none, only `.md` files | — |
| #430 | Rostyslav's answers to the list of parity | `b9c8410` | none, only `.md` files | — |
| #431 | one planned hour replaces the days of use | `cad374a` | none by the merge, only `.md` files; the daily run on this commit is 51916029212 | green |
| #417 | channel stable opens both windows on their new pages | `36b5b71` | 51951027996 | green |
| #433 | 1.3.0 is published: the release pin, 1.4.0, S9 closed | `e188899` | 51987499171 | green |
| #434 | the packages of the terminal page are dev dependencies | `eb40d04` | 51992669093 | green |
| #435 | `perf-memory`: longer waits, and what a tab holds when its output does not end | `416b431` | 51994291157 | green |
| #438 | the owners' answers on 1.4.0 and the new look (theirs) | `e2ef4f9` | none, only `.md` files | — |
| #437 | Effect 4.2.2 for every effect package | `cf8ab4d` | 52012300701 | green |
| #436 | three themes: Termius Dark, Light and Dark (D-090) | `4f24e5b` | 52013963777 | green |
| #439 | tools: vite-plus 1.12.0 with @effect/tsgo 0.80.0, pnpm 12.31.0 | `e643350` | 52014585840 | green |
| #441 | `dev.mjs`: the app's windows on Vite, with Effect UI's devtools | `8585df1` | 52023034906 | green |
| #440 | the texts of the plugins' window parts are English in the code (D-093) | `ba79cd2` | 52113960323 | green |
| #442 | 1.4.0: the new look of the windows | `13ee23f` | 52117756155 | green |
| #444 | the installer smoke: no old key before a round of an old build, and the end of `daemon.log` when it fails (issue #443, closed) | `5c9478d` | 52130154432 | green |
| #445 | settings files outside git do not get into the history of a project through a copy (D-091) | `184daff` | 52179431234 | green |
| #446 | the notes of 1.4.0, the missing lines; the couple of hours move to the draft | `43ac27a` | none, only `.md` files | — |
| #447 | credits and card checks: what is kept on this computer (D-097) | `7e5e166` | 52372727773 | green |

## S10. The removal of the legacy pages (26.12.2026)

**`main` has no legacy pages any more.** Each window always opens its new page. It is
published with 1.4.0 (28.12.2026, tag `v1.4.0` on `7e5e166`; the runs on the tag, 52376308085 and 52376308315, are green). The way back to the old
windows is 1.3.0. A fix of 1.3.x is made on `release/1.3.x` from the tag `v1.3.0` and cherry-picked to `main` (plan §5).

- **Part A, #427** (merge `13610d8`): what the legacy pages answered and painted is recorded as data, in
  `test/fixtures/legacy-pages/` and `test/fixtures/legacy-smoke/`, and the new pages are held to it. No file of the app changed.
- **Part B, #428:** 12 files of the legacy pages are gone, 7744 lines. What each removed check held, and what holds it now, is in
  the description of the request.

What a person can notice:
- The key `pages` in `settings.json` and the switch `--pages` do nothing, and one line in `main.log` says so (D-069).
- Five synchronous channels that only the legacy pages called are gone (D-070). A person's own plugin never had them.
- The preferences of 1.2.0 are still carried over at the first start.

**The start of main:** S10 is not timed (`docs/answers-05-s10.md` §2.2). Its list of modules is the one of 1.3.0: 124 modules for
the projects window, 122 for the project window, no difference.

**Held by nothing now:** the places, sizes and fonts of the projects window, its menus, «Settings» and the lines of a person's
plugin. Only the comparison with the living legacy page saw them.

After S10, each in its own request: the packages `@xterm/*` leave `dependencies`, the texts of the plugins' window parts become
English in the code, the longer waits of `perf-memory`, and `effect` 4.2.2.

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
- **The rule from 16.12 on (the owners).** After every merge to main, wait for main's ci run on the merge commit and
  write its run id and result in that PR's entry. A red run on main stops new work until it has a log excerpt and
  either an issue or a fix.
- **16.12, a flake of `t1013-race` in the legacy suite.** The merge of #156 (`58d323e`, run 49831266399) failed
  `golden`: its part `ported (legacy)` (job 153539743209) was red in «Ported checks on the frozen legacy daemon», 1
  check of 20. The failing check is `t1013-race/run.js`, mode `gate-sd-1970` (the artifact `golden-reports-legacy`,
  `t1013-race/result-red.txt`):

  ```
  НЕТ  gate-sd-1970 (8.0 с)
       НЕТ  после выхода демона его детей нет; живы: 7536, 2412
  ```

  («after the daemon exited it has no children; alive: 7536, 2412».) The other seven modes passed. It is not the hang
  of #97: the check finished in 56 s. #156 changed no daemon file and not this check. The failed jobs were re-run once:
  attempt 2 is green, 20 of 20. What the two processes were is unknown, because the check prints only their numbers.
  Not quarantined. Issue: https://github.com/delorostislavbiz/kermach/issues/157.
- **16.12, #160, the fix of #157, tests only.** Main's ci run on the merge: 49845861909 on `95a817b`, green in attempt 1
  (`ported (legacy)` 20 of 20, `ported (effect)` 10 of 10). #157 is closed.
  - The final sweep of `t1013-race` no longer counts a process that started before the daemon: Windows keeps an orphan's
    parent number and reuses process numbers. `test/unit/t1013-kids.test.mts` was red first.
  - A failure names each surviving process with its start time and command line, next to the daemon's start time, and
    `race-*.txt` is in the artifact.
  - The new mode `gate-planted` leaves a real child of the daemon alive, and the check must find it.
  - Not proven: that this was the cause in run 49831266399, which printed only the numbers. Not covered: the daemon's
    number reused after its exit, because a child of the new process is younger than the daemon.
- **A merge that changes documents only has no ci run on main:** `ci.yml` leaves out `docs/**` and the root `*.md` on a
  push. Such a merge is named here without a run id. #158 (the lines above; `fa73fa9`) is the first; the pull request
  with the ticks of S4 is the second.

## Smoke flakes (not quarantined)

- **#144, the Tasks window's listeners check** (`test/smoke/listeners.cjs`): «nothing grows with the window closed —
  MainRuntime fibers live 0 → 1», twice in local runs during S4 (the branches of #141 and #143), green in the next four
  runs. Not seen in CI yet. Not quarantined, as the owners said (15.12).

## For the owners' decision

1. **Answered (15.12): (a), split in two.**
   - The plugins' window parts that run in the app's pages: in S10, with the new pages' i18n.
     Done after the removal, as a request of its own (`docs/answers-05-s10.md` §2.6): the row D-093 of the register.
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

2. **Answered (16.12): (a), done in #155.** A `prefs:set` patch that changes nothing answers the current values,
   writes nothing and sends no `prefs:changed` (`main/window-prefs.ts` `change`, compared whatever the order of the map
   keys). The tests were red first: `test/main-domain/window-prefs.test.mts` (no file appears) and
   `test/smoke/pages-next.cjs` (no file and no event on the project page).

   The question as it was asked:

   **`prefs:set` with a patch that is not an object, or with no valid field, writes the file and sends `prefs:changed`.**
   The adapter of main is lenient on purpose (main-design §1.3): the call is logged «данные не по договору … обработан
   как пришёл» and goes on. `main/window-prefs.ts` `set` cleans the fields, so the values stay right; but such a call
   still creates or rewrites `window-prefs.json` with the same values and tells every new page. Since variant (b) only
   the two new pages reach it.
   - (a) **Recommended:** a patch that changes nothing answers the current values, writes nothing and sends no event. A
     test red first; the lenient adapter stays as it is.
   - (b) Keep it: the write is harmless, the values do not change.
