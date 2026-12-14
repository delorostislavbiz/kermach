# Answers to Migration 04, the night of 13–14.12 (#54–#79: S4 to S10, S12) — 14.12.2026

From the project owners. Applies to these documents at `0eb36cd`:
- `docs/migration-04-report.md` (S4 to S12, and «For the owners' decision»);
- `docs/migration-04-measure.md`;
- `docs/divergence-register.md` (D-015 to D-027);
- `docs/plan-migration-05-outline.md`.

Twenty-six pull requests landed in one night, and each was merged with green CI. The report says plainly what is not done.
The perf gate is the one thing that stops the release (§1).

**Accepted as done.** Each point was checked, not taken on trust.
- **Every merge was green.** For #54–#79, the head commit of each pull request has `checks` and `golden` green and
  no other check red. So does `main` at `0eb36cd`. Checked in GitHub's check runs.
- **No gate was loosened to get there:**
  - no test file was deleted, and there is no new `.skip` or `.only`;
  - the quarantine is unchanged;
  - the workflows only gained the transcripts matrix (#58). Its guard fails every group when a session sits in no
    group, so no session can drop out.
- **The oracle was not re-recorded.** The baselines in `test/transcripts/main/` were last written in S3, on the runner,
  before S4 changed any code (`a096ef1`, `9ed39c4`). Every change since goes through one of two files:
  - `divergences.json`: 191 entries, each with its D-number (D-025: 105, D-017: 31, D-027: 19, D-016: 17, D-018: 12,
    D-015: 4, D-022: 3);
  - `moved.json`: the renames.

  Each has a register row and a record of the test that was red first.
- **No runtime dependency changed.** The only change in `package.json` and the workspace file is the dev tool
  `@effect/tsgo` 0.78.0 (#53).
- **The steps:**
  - S4: the build, file by file;
  - S5: plugin interface v1, with `host.bridge` gone and `apiVersion` in all 14 `plugin.json`;
  - S6: the contract (93 channels), the adapter, and the typed preload with unsubscribes;
  - S7: `MainRuntime`, `DaemonLink`, D-019, D-020, D-023;
  - S8: all of main in TypeScript but one file;
  - S9: `bin/` and the hook scripts;
  - S12: the report, ADR 0007 and 0008 as Proposed, the register, the outline of 05.
- **S10 as a measurement:** the method, two sittings in both orders, the stop rule fixed before the second sitting,
  and nothing tuned. **The result is not accepted** (§1).
- **The plan §7 checklist in the report,** with what is missing written under each item. That is the right way to
  report it.

**ADR 0007 and ADR 0008 are accepted,** with the changes of §2 (items 7 and 11) written in.

## 1. The perf gate: not met, and not waived

**The numbers:**
- The first window is 13–15 % later than a fresh 1.1.1. The limit is +10 %.
- Main connects to a live daemon 72 ms later (+22 %).

**How the drift went unseen.** S4 was within budget against a fresh 1.1.1. S6 and S8 were each measured against the
main before them, not against 1.1.1 as design §10 asks. So the small steps added up.

**The first suspect.** The comment in `main/hang-watch-first.ts` says the source maps are on "as in 1.1.1". They are
not: `v1.1.1` (`1504980`) has no `setSourceMapsEnabled` anywhere.
- It came in with S4 (`7cb5c27`).
- `pack-main.mjs` writes a map beside each of main's built files.

That makes it the first suspect, not the proven cause: S4 measured within budget with it.

**What the executor does (§3, first):**
1. **Find the time.** Take a CPU profile of main's start, warm, on both builds, from the first line of JavaScript to
   the connect to the daemon. Then test the candidates one by one against a fresh 1.1.1 in the same sitting:
   - the source maps off;
   - the load of `dist/effect-main.cjs`;
   - the number of files main requires before the connect;
   - what `MainRuntime` and `DaemonLink` build before the hello.
2. **Fix each cause in its own pull request,** with the times before and after against a fresh 1.1.1.

   **If the profile shows the source maps cost the time, split the build:**
   - **The default build is the production one.** `vp pack`, what CI tests and what the installer ships, has no maps
     in the app and doesn't call `setSourceMapsEnabled`.
   - **A development build turns the maps on.** `pnpm start`, or a `build:dev` script, builds with maps and enables
     them.
   - **Choose by script, not by an environment variable,** so that CI always tests the build that ships.
   - **The release workflow still makes the maps** and keeps them beside the release, as a workflow artifact or a
     release asset, so a stack from a user's `main.log` can be mapped afterwards. Main is built file by file and not
     minified, so an unmapped stack still names the same file.
   - **The changes that follow:**
     - `build/app-files.mts` stops copying the maps;
     - `build/smoke-install.cjs:189` asserts that `main.js.map` is absent, instead of present;
     - design §3.7 says so.

   **Don't split it on a guess.** S4 measured within budget with the maps on.
3. **Measure again with the S10 method,** both sittings. Within +10 %, the gate is met.
4. **If a cause was found and fixed and the start is still over, stop and report the numbers.** The owners decide then.
   No blind tuning.

**From now on,** every pull request that touches main's start measures against a fresh 1.1.1, never against the main
before it.

**The start after a reboot doesn't stop the tag.**
- After the fix, the executor restages the two apps for `perf-reboot.cjs`.
- Rostyslav runs it after each of his next six restarts. No special session is needed.

That closes the item of plan §7.

## 2. The owners' decisions on the 17 items

1. **«Added in S4», `dist\main` read as `main`:** accepted.
2. **Only the last answer to a coarse event:** accepted for the channels named (`auto:changed`, `tasks:changed` and
   their `plugin:event` forms) and no others. Any other channel needs its own row.
3. **`diag/hang-*` not compared:** accepted.
4. **Effect bundled into `dist/effect-main.cjs`:** accepted. The measurement (514 → 19 ms) decides it. Change design
   §3.4 to say so.
5. **D-019 asks before it kills:** accepted. Losing the open tabs without a word is worse than one question.
6. **The kind `drop` (D-027):** accepted.
7. **`terminalusPlugin`:** it is part of v1, deprecated.
   - It works as long as v1 does, and may go only with `apiVersion` 2.
   - `contract/plugin.ts` gets a type for it, marked `@deprecated`.
   - `docs/plugins-api.md` says "deprecated, works in v1".
8. **D-021:** not in 04.
   - The carry-over has shipped since `v1.0.7`: `main/legacy-storage.js` is in `v1.0.7`, `v1.0.8` and `v1.0.9`. So
     nearly every install has already done it, and only an update from 1.0.6 or older can lose it.
   - The wider finding stays open for 05: under load, a launch's `localStorage` can be cut off from the disk. 05
     decides where the UI keeps its settings. If it is still `localStorage`, the fix comes with it.
   - The outline of 05 says so.
9. **D-025 and the command names:** both accepted. An answer with a refusal line is better than "No handler
   registered" with none.
10. **The line «опрос не запущен: …»:** accepted as worded.
    - **And yes: a throw inside a timer of `main/main-clock.ts` writes a journal line,** in the style of the others.
    - A fiber that ends without a word tells less than 1.1.1 did, where the throw reached the uncaught handler.
    - It is a D-entry, with a test that was red first.
11. **`WorkerToPlugin` and `PluginToWorker`:** rename now, to `WindowToWorker` and `WorkerToWindow`, and keep the old
    names as `@deprecated` aliases. v1 was published hours ago; renaming later costs more.
12. **The `term:log` numbers 2,000 / 60 / one a second:** accepted.
13. **D-017, the line up to 1.5 s late:** accepted. The call itself is not delayed.
14. **Electron in six application modules:** finish it in 04 (§3, part B), not in 05. The plan's decision was
    "boundaries wherever the code is converted", and these modules were converted. It does not stop the tag.
15. **`main/paths.js`:** option 2.
    - `staleBuild` moves to a small JavaScript file under `build/`.
    - The rest becomes `paths.ts`.
    - The baseline project `main` leaves `scripts/typecheck.cjs`.
16. **The copy-poll race:** it is a bug; fix it as a D-entry, so that the poll skips the copies in `copying`. The test
    holds the poll at the moment of the remove instead of waiting for chance.
17. **The kind `relog`:** accepted.

**A note on decision 13.** The S2 answer said that `daemon/client.js` and `protocol.js` stay as *generated* bundles at
their paths. They stay as hand-written JavaScript, which is fine for 04. Building them from TypeScript, and a
self-contained `update-stop.js`, go on the list for after 05.

## 3. For the executor now

**Part A, before the tag `v1.2.0`:**
1. **The perf work of §1,** first.
2. **Item 10:** a journal line for a throw in a `main-clock` timer (a D-entry, red first).
3. **The test that closes and reopens a window and counts the listeners** (design §1.8). Leaks are one of the things
   the soak looks for, so this should be a test, not a hope.
4. **The S10 section in the report** (today it is only in `migration-04-measure.md`), and the checklist brought up to
   date.

**Part B, "04-finish", on `main` before 05 starts. It does not stop the tag.**
1. Item 15: `paths.js`, option 2.
2. Item 14: the six modules behind adapters, so that both lists are empty.
3. `main/ipc/terminals.ts`: split the wire from the handlers.
4. The launch spec behind ports (`findProgram`, the files, `randomUUID`, `env`), pure, with a unit test that names it.
5. **A script that counts, in main's Effect modules:** `setTimeout`, `setInterval`, hand-made `new Promise` and empty
   `catch`.
   - It has an allow list for the thin wrappers, such as `main-clock.ts`.
   - Today it would find `daemon-wire.ts` 3, `processes.ts` 2, `main-clock.ts` 2 and `exec-worker-life.ts` 1.
   - Each one is either moved, or named in the allow list with a reason.
6. TestClock tests for the plugin lifecycles.
7. The limit providers' `fetch` and `https.get` through `Http`, and `ps()` of `telegram.ts` through `Processes`.
8. Items 7, 11 and 16.
9. **Comments:**
   - `main/hang-watch.ts` lines 46–47, 50, 67 and 94: the moved Russian comments, into English;
   - the false «as in 1.1.1» in `hang-watch-first.ts`, fixed in the perf pull request.

10. **`pnpm start` works out of the box.** Today it stops with «из рабочего дерева канал не задан: KERMACH_CHANNEL=next
    или stable». The working-tree rule (D-012) is right, but the script never names a channel.
    - **Make `start` a script (`scripts/start.cjs`) that builds, then starts Electron on a sandbox:**
      - channel `next`, so that there is no update check, no Task Scheduler and no automations run by tab events;
      - its own data folder and pipe, in a folder of the tree that git ignores. Then it touches neither the stable
        app nor an installed Kermach-Next.
    - **Stable from a tree stays possible only by naming it by hand** (`KERMACH_CHANNEL=stable`), as today.
    - **If the source-map split of §1 is made,** `start` is the development build.
    - **Correct the «Development» sections:**
      - `README.md` lines 73–74 and `README-uk.md` lines 72–73 still say that `pnpm start` shares the installed
        Kermach's data «until the separate `next` channel is in place»;
      - `CONTRIBUTING.md` line 29.

Whatever of part B lands before the tag is soaked with it. The rest ships in the next release.

The lint warnings (outline item 4) and D-021 stay for 05, so §3 of the 05 outline keeps only those two.

## 4. For the owners: small things

- **1.1.1 is still a draft.** GitHub's latest published stable release is 1.0.9.
  - Publish 1.1.1 before tagging 1.2.0, so that users get the daemon cutover and the rewritten main as two updates, not
    one.
  - Rostyslav's list for it is unchanged: the update with tabs open, sleep and wake, a day of work, publishing, then
    the update from 1.0.9.
- **Auto-merge is still off.** Run
  `gh repo edit delorostislavbiz/kermach --enable-auto-merge --delete-branch-on-merge`. Until then the executor merges
  by hand on green, as it did tonight.
- **The tag ruleset (`v*`)** is still open.
- **The `minimumReleaseAgeExclude` block for `@effect/tsgo`** can go after 14.12 13:00 UTC, as its own pull request.
- **Housekeeping on GitHub:**
  - `kermach-next` (`92cd838`) can be deleted, now that 1.1.x exists;
  - the five pre-releases without installers (`-2`, `-2.1`, `-3`, `-3.1`, `-4`) still have their release entries.

## 5. Order from here

1. **The executor** starts §3 part A (1), the perf work. At the same time, **Rostyslav** finishes 1.1.1 and publishes
   it.
2. **The executor** does part A (2)–(4), then part B, in pull requests.
3. **Once the perf is within budget and 1.1.1 is published,** the owners tag `v1.2.0`. Its draft goes onto Rostyslav's
   live app (S11), with the once-lines still open from 03.
4. **Rostyslav** does the six reboot runs over his next restarts.
5. **After two or three days,** 1.2.0 is published.
6. **When part B is done,** 05 starts with its two spikes.

As usual, the executor writes Rostyslav's steps (1.1.1, the reboot runs, S11) in the Ukrainian report.
