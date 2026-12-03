I read the plan and both reports, and spot-checked the branch (`kermach-next`, latest commit `9c9e051`). I did not rerun the full suite.

## 1. The state of affairs, in plain language

**Short verdict: technically strong, operationally not finished. The new daemon is a credible replacement for the old one, but the project has not yet earned the right to make it the default.**

A useful way to see it:

- The new `Kermach Next` build exists and installs **side by side** with stable Kermach, with its own data folder, pipe, shortcuts and notification identity.
- The old daemon and the new Effect daemon behave the same in the automated tests we have: the latest report says **78 of 78 scenarios** pass on the new daemon, on both plain Node and Electron-as-Node.
- The new daemon is **not what a normal Next user runs today**. `daemon/client.js` still starts the old `daemon.js` unless `KERMACH_DAEMON_IMPL=next` is set.
- No real multi-day trial has happened yet. That is the biggest missing piece of evidence.

| Phase | Plan goal | What is true now | Verdict |
|---|---|---|---|
| 1. Toolchain | pnpm hoisted, Vite+, TypeScript 7, Electron pinned | Done. `daemon/` typechecks with 0 errors; layout and node-pty checks are in CI. | **Done** |
| 2. Installer and CI/CD | Green CI, unsigned Windows installer, smoke test, side-by-side channel | Done. `release-win` builds `Kermach-Next-Setup.exe`; install, update-over-running-instance and uninstall are smoke-tested. Next has separate data dir, pipe, shortcuts, AUMID, no automations and no in-app updater. The published `next-v1.0.9-1` predates the new daemon bundle. | **Done, but `-1` is not the soak build** |
| 3. Golden tests | Port selected old checks + new scenarios, 10 runs in a row | Mostly. 21 Tier A entry points pass on the old daemon; 78 scenarios exist; only one transcript. Missing warm cases `t2029`/`t2046`; one known flaky check; leftover test daemons were found once. | **Mostly** |
| 4. Daemon on Effect | Behaviour and structure, then soak and cutover | Behaviour is ported and green. Structure is partly built: pure core, `Pty`, `Screen`, one queue; but no per-tab Scope, input is read leniently, 22 empty catches remain. Not default, no soak, no cutover. | **Behaviour done, structure partial, not in production** |
| 5. Docs and handoff | Final report EN+UK, ADRs, architecture | Drafts exist, but sections were written at different times and contradict each other. ADR 0003 is stale. | **Draft** |

### What is genuinely proven

- **The old daemon was not quietly changed.** I checked the diff: `daemon/daemon.js` has only type annotations in comments, no behaviour change.
- **The new daemon matches the old one across the test suite** — protocol, terminals, hooks, attach, sleep/wake, warm, persistence, channel separation, tray, cross-version.
- **The installer pipeline works** — including the fragile “update over a running instance” case.
- **Performance is close** — about 20–30 ms slower start, roughly 4% lower raw output throughput, about 0.07 ms extra per typed character, and essentially the same memory.
- **The Next channel is properly separated** — it should not touch stable Kermach.

### What is not proven, or is messy

- **No real daily-use soak.** Real Claude/Codex tabs, reboot/resume, sleep/wake over hours, updating over a running app, stopping from the tray — these are exactly what §7.7 is for.
- **Memory growth over hours is not measured** (`t1752`). For a daemon that outlives windows, this is the most relevant long-run risk.
- **The test signal is not fully trustworthy yet:**
  - `t1315-moved` fails about one run in six because of a real legacy bug in `renderer/theme.js`. CI can go red by chance.
  - `t-warm-tab` is skipped on CI because the runner window is too narrow; it runs locally only.
  - “10 runs in a row” is claimed in the newest section (§13) but denied in earlier sections (§1, §4.2, §11), and it is not a CI gate. Treat it as a local result, not a reliable gate.
- **The documentation is not one coherent picture.** ADR 0003 still says `Pty`, `Screen` and protocol schemas are not built, while later report sections say they are. The status file says the Effect licence notice is missing; I checked, and `THIRD-PARTY-NOTICES.txt` already contains Effect 4.1.7, and staging copies it. That line is stale.
- **The new daemon's internal shape is not the plan's shape.** It uses one queue for the whole daemon instead of one inbox per tab, and tabs have no Effect `Scope` of their own. ADR 0003 explains why: the old daemon applied commands in a strict order, and one queue preserves that.
- **The macOS group-kill path is written but has never run on a real macOS system.** Only relevant if the macOS branch matters soon.

So the honest summary is: **the “can it replace the old daemon?” question is answered “probably yes” by tests; the “will it survive real life, and can we trust the test signal?” question is still open.**

## 2. Where the plan says to go next

In plan order:

1. **Sync with `main` (§3).** Last merge was `da4fc02` on 01.12, and it brought no daemon changes. Re-fetch before the soak build. If `main` moved in `daemon/`, add/update a scenario, re-record the old baseline, and port the change to the new daemon.

2. **Close the Phase 3 gaps.**
   - Add the missing warm scenarios `t2029` (Claude started by hand) and `t2046`.
   - Add more transcripts: sleep/wake, a Codex tab, two clients at once.
   - Decide what “10 runs in a row” means: local only, or a CI repeat job.
   - Deal with `t1315-moved` so CI does not go red by chance.
   - Add a CI guard that no daemon started by a test is still running afterwards.
   - Measure memory over several hours (`t1752`).

3. **Finish the Phase 4 structure to the level you actually require.** You already answered “structure first, then the soak.” The remaining items are: protocol schemas for input, a decision on per-tab Scope versus the current one queue, and the 22 empty catches. The code behaviour is already green; these are maintainability decisions.

4. **Build the real soak artifact.** The current pre-release `next-v1.0.9-1` does **not** contain the new daemon. Build a new pre-release (`next-v1.0.9-2` or later) from the current code, with the bundle inside. For the soak, it should start the new daemon **by default**, with `KERMACH_DAEMON_IMPL=legacy` as the escape hatch. Otherwise you are soaking an opt-in configuration that normal users will never run. Add an install-smoke assertion that `daemon/claude-statusline.js` and `daemon/codex-hook.js` are present, because the bundled daemon reads them from `daemon/` beside `dist/`.

5. **Run the manual soak (§7.7).** Real Claude and Codex tabs, close/reopen, reboot-resume, sleep/wake, cache warm over an hour, update over a running daemon, Stop All, stop daemon from the tray, side by side with stable Kermach.

6. **Then cut over in the branch (§7.8)** and finish the report EN+UK, ADRs, architecture and sync log. Returning to `main` is explicitly out of scope until you get separate instructions.

## 3. The questions the reports ask you — my suggested answers

| # | Question | My answer |
|---|---|---|
| 1 | `--lang=ru` for the three window checks | **Accept.** The checks assert Russian UI text; the locale probe skips them if Russian is unavailable. It is a workaround, not a language requirement. |
| 2 | Helper scripts read from `daemon/` beside `dist`, and the new `t1013-race` fault injector | **Accept both.** Add an install-smoke assertion that both helper files ship. Document the injector difference: it still exercises the same `PidFail` path. |
| 3 | `t1315-moved`: fix `renderer/theme.js` here, or exclude the check from “10 in a row”? | **Do not touch `renderer/` in this branch.** Send the two-line bug to the maintainer for `main`; in this branch quarantine or retry the check with a written reason. A random red CI is worse than an explicitly known flake. |
| 4 | Structure before the soak? | You already answered “structure first.” My honest suggestion: define “structure enough” rather than full §7.1–7.4. See my opinion below. |
| 5 | Soak switch: user env var or default? | **Default in the soak build**, with `legacy` as the escape hatch. A soak of a non-default configuration tests the wrong thing. |
| 6 | Seven leftover test daemons | **Accept the cleanup fix, but prove it.** Add a CI check that fails if any daemon started by the test run is still alive. |
| 7 | Strict input validation | **Keep the daemon lenient through the cutover.** The recorded behaviour shows the app may depend on soft parsing; strict validation belongs in protocol v2. |
| 8 | 22 empty `catch` blocks and no per-tab Scope | **Neither should block the cutover.** If you want a cheap improvement, replace the catches with a named helper such as `ignoreClosed` so they are searchable, without adding log lines. Per-tab Scope is an architectural ideal, not a user-visible defect. |

## 4. My personal opinion — where I would deviate from the plan

**1. I would not finish every structural item before the soak.**  
The remaining gaps — per-tab Scope, strict input schemas, the empty catches — are maintainability issues, not evidence that the daemon is unsafe. The current one-queue design is arguably closer to the old daemon's strict ordering than a per-tab actor design would be, and ADR 0003 explains it well. I would document that as an accepted deviation, freeze behaviour, run the soak, and refactor afterwards under the green test net. This differs from the plan's “structure first” if that means completing §7.1–7.4 in full.

**2. I would make the soak build default-next, even though §7.8 says cutover comes after the soak.**  
A trial where the tester must remember an environment variable is not a trial of the product. Build the soak artifact with the new daemon as the default, keep `legacy` as a switch, and treat that as the rehearsal for §7.8. The final source-level cutover can still happen after the soak.

**3. I would replace “10 runs in a row” with a flake policy.**  
A one-time local marathon is a weak gate. A scheduled repeat job plus an explicit quarantine list for known legacy flakes gives you more reliable information. The current `t1315` situation shows why: one old renderer bug can randomly turn CI red, and people start ignoring red.

**4. I would freeze `daemon/daemon.js` during the soak, except for critical fixes.**  
You now have two implementations. Every behaviour fix in the old daemon has to be ported to the new one with a scenario. If `main` keeps moving quickly, the soak becomes a moving target. A short freeze, or a rule that only critical daemon fixes are merged until cutover, would make the trial much easier to interpret.

**5. I would not fix `renderer/theme.js` in this branch.**  
It is a genuine legacy bug, and the executor is right that the fix is two lines. But it is outside this branch's scope fence, and changing `renderer/` here adds a second reason for the branch to diverge. Send it upstream and let it arrive through the normal sync.

**6. I would treat the documentation as part of the deliverable, not as notes.**  
The reports are candid and detailed, which is good, but they are layered snapshots: §1 says one thing, §13 says another, ADR 0003 is older than the code, and the status file has stale claims. Before handing this to Rostyslav, make one dated “current state” section the source of truth and mark older sections as historical. This is the cheapest way to prevent wrong decisions later.

If I had to choose a one-week sequence: **sync `main`, clean the docs, quarantine `t1315`, add the CI leftover-process guard, run the memory test, build `next-v1.0.9-2` with next as default, then start the soak.** The structural purity work can follow the soak unless you expect someone to actively develop the daemon during it.