# Migration 02 — status, 01.12.2026

Interim report for `docs/plan-migration-02-corrected.md`. Ukrainian: `migration-02-status-uk.md`.
Branch `kermach-next` at `d888be6`, CI green (`ci` run 46736516500, `release-win` run 46726687940).

## Done

| Phase | State | Proof |
|---|---|---|
| 1. Toolchain | done | CI job `checks`: frozen install, layout, node-pty under Node 24 and Electron 44.5.1, typecheck (daemon 0 errors), fmt/lint, unit tests (24), app smoke in both channels |
| 2. Installer and CI/CD | done | `release-win`: `Kermach-Next-Setup.exe` 117 MB, install smoke green; pre-release `next-v1.0.9-1` published, asset digest equals the build checksum |
| 3. Golden tests | part | Tier A ported: 21 entry points green locally on the legacy daemon; CI job `golden` 18 green + 3 skipped (language) |
| 4. Daemon on Effect | not started | — |
| 5. Docs and handoff | this file, `docs/channel-next.md`, `test/golden/README.md` | — |

Not done in Phase 3: `harness.ts`, new scenarios (§6.3), transcripts (§6.4), Vitest wrappers, 10 green runs in a row.

## Findings that change the plan

1. **`--daemon` fits 8 checks, not 13.** Four checks start the daemon through the app (`daemon/client.js` spawns the
   `daemon.js` next to itself) — they need an override in a shared module. Three (`t1181-resize`, `t2152-field-mark`,
   `t2059-safe/cursor-probe.js`) read the daemon source as text and pull functions out by name — a bundled daemon is
   invisible to them. Table in `test/golden/README.md`. The safety net for Phase 4 is smaller than planned; decide
   before the rewrite: a daemon override in `client.js`, and unit tests of the pure core instead of the three.
2. **Two installed builds shared more than the plan listed** (found by listing everything written outside the data dir):
   the notification activator CLSID (Electron writes `LocalServer32` with the exe path — clicks would go to the build
   started last) and project automations in `<project>\.kermach\automations` (one tab event would start an automation
   twice). `next` has its own CLSID and does not attach automation events. See `docs/channel-next.md`.
3. **Three window checks need a Russian UI language**: they find the window by the title «Kermach — Проекты». The UI
   language of a GitHub runner cannot be switched for a running session. They run locally and are skipped in CI with a
   visible line. Fix on the check side: find the window by something other than the title.
4. **Time limits of §6 are not met** by five ported checks (`t-warm-tab` ~180 s). They are unchanged.

## Deviations from the plan

- Typecheck: `scripts/typecheck.cjs` instead of `tsc -b` — `tsc` follows `require` into `plugins/` and `renderer/` and
  counts their errors as the daemon's; the script counts per folder. Daemon type errors were fixed with JSDoc and casts only.
- Electron 44 downloads its binary on first `require('electron')`, not at install — a separate CI step.
- `build/stage.mts`, not `stage.ts` (Node prints a module-type warning for `.ts` here). It calls `rcedit` directly with
  the same arguments as `make-exe.js`; `make-exe.js` is copied but not run (its shortcut and backup steps are for the
  maintainer's machine).
- `release-win` also runs on pushes to `kermach-next` that touch `build/**`: `workflow_dispatch` is unavailable while the
  workflow is not on the default branch.
- NSIS: the runner has 3.13 (locally 3.04 from the electron-builder cache) — the script compiles with both.
- Install smoke installs the real artifact with `/D=<temp>` instead of a build with a test `NAME`; the runner has no
  stable Kermach, and the test asserts that no stable record, data dir or scheduled task appears.
- Automations in `next`: two one-line gates (Task Scheduler, tab events) instead of "plugin not registered"; the plugin
  window still opens.
- Updater in `next`: `check()` answers "no release". The text "updates come as GitHub pre-releases" is not added — it
  needs new strings in four languages in `renderer/`.
- `daemon-checks` lacked fixtures some checks need (`t1154-lostlines`, `t2152` `screens-gt` / `screens-old` / rules,
  `t1463-input`, `t58-links`, `t127-codex`, `before-t1316`); added from the maintainer's tree with the working folder
  replaced. `dev-data/projects.json` is synthetic. `t82-clear/real.js`, `real2.js` (real Claude) are not ported.
- New in the tree, not in the plan: `test/smoke/` (the whole app, hidden, isolated data dir and pipe, both channels;
  updater per channel) and `test/unit/` (channel identity, installer strings in four languages).

## Observations

- conpty delivers data after the `exit` event (wait ~500 ms before reading the last output).
- After `shutdown` the app starts a new daemon and revives the tab — expected, noted because a test tripped on it.
- `pnpm start` was not run by hand; the app start is covered by `test/smoke/run.cjs`.

## Questions before Phase 4

1. May `daemon/client.js` take the daemon file from an environment variable (tests only), so the four app-driven checks
   can run on the new daemon?
2. The three source-reading checks: rewrite as unit tests of the extracted functions, or keep them for the legacy daemon only?
3. Window checks and language: change the checks to be title-independent, or keep them local-only?
