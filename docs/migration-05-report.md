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
- **Page-side files** (S10): they need `settings:dict` for Russian.
- **Journal lines** (703 in `main/`, 1275 in `plugins/`): the journals stay Russian through 05 (answers-04-s3 §3), and the
  oracle matches them.
- **Bare strings with no text in `en.json`** (550 pieces in `main/`, 45 in throws; 3615 and 433 in `plugins/`): error
  answers like «нет связи с демоном», texts for agents, file names. Each needs an English text and a Ukrainian one, and
  many are matched by golden checks or by the transcripts. They are the next scripted pass if the owners want it, not part of this one.
- **`WORKER` and `EXEC_THREAD`** (pinned by hash).

## CI on `main`

- **15.12, the hang of #97 in the legacy suite.** The merge of #131 (`3e13882`, run 49609386464) failed `golden`: its
  part `ported (legacy)` (job 152774523936) hit the 20-minute job cap in «Ported checks on the frozen legacy daemon».
  The 15-minute step limit did not fire. The job log was not uploaded (`BlobNotFound`), so the check the watcher names
  is unknown. #131 changed types only, and the next push (#132, `8087674`) is green on every job. Comment on #97:
  https://github.com/delorostislavbiz/kermach/issues/97#issuecomment-7746043492.

## For the owners' decision

Nothing yet. Items will be numbered here from 1 as they appear.
