# Answers to the report, sections 14–16 (plan 03, S7) — 05.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §14–16 at commit `70f0deb`.
Good work: the rules of a tab are pure, no trace snapshot moved, and the reports say plainly what was and wasn't proven.

## 1. The two questions of §15.4

**Question 1 — the intermediate form: approved** (and §16 shows it held). Pure functions per group returning
`{ patch, actions }` with **one ordered list of actions** is the right shape; keep it. Continue with the structural
slices, each its own commit, mutations, scenarios, CI, and **no trace snapshot change** (a change = stop and explain):

| Slice | What | Done when |
|---|---|---|
| S7.6 | The fields of `Session` become an immutable `Tab` record; a patch produces a new record (no `Object.assign` on a class) | `Session` holds one `Tab` value and runs actions |
| S7.7 | `life: 'starting' \| 'running' \| 'asleep' \| 'waking' \| 'exited'` replaces `ready` / `sleep` / `ptyExited` / `killed`; transitions by one pure function with a table test of every legal transition; an illegal one is logged as a defect (§B) | no boolean lifecycle flags left |
| S7.8 | The shell moves out of `Session`: process and generations, subscribers and snapshots, timers → `TabRuntime`; reads of the screen → operations of the `Screen` service (synchronous, same turn); files (`~/.codex/sessions`, the log of a tab, the version of Claude, the tail of the transcript) → a `TabFiles` service with a fake for domain tests; the `PidFail` cap (§3) | no `fs` and no xterm calls outside `infra/` |
| S7.9 | `TabAction` becomes `Command`, run by one interpreter; `SpawnWake` is the command whose outcome returns as a signal; **`Session` is deleted** | DoD of plan 03 §7 lines 1–2 |

Rules for these slices:
- What must stay imperative (node-pty, xterm, sockets, the file system) lives in `infra/` adapters or `TabRuntime`.
  The goal is no mutable domain class, not zero imperative code.
- `codexRollout` stays read in the same turn through `look` (no change of order). Moving it to an async adapter would set
  the conversation number one turn later than the state — a visible change with no user benefit now. Record it in
  `docs/divergence-register.md` under "candidates", not as a change.
- Timebox: if S7.6–S7.9 together take more than twice the time of S7 (5), stop and report.

**Question 2 — `onLine` into `update`: its own step, after S6, before S8.** It doesn't depend on `Session`, and S6 doesn't
depend on it. Name it **S6b**. It's needed before the cutover (S10).

**Order from here:** S7.6 → S7.7 → S7.8 → S7.9 → the two ordering scenarios of `answers-03-s2.md` §1 (green on legacy first)
→ S6 → S6b → S8 → S9 → S10 → S11.

## 2. §14.1 — the restart race in `ensureDaemon()`: fix it here

Yes. `main` is frozen and this branch replaces it; the fix is small. Do it as **D-002** in `docs/divergence-register.md`:
`daemon/client.js` `ensureDaemon()` starts the daemon a second time when the started process has exited (code 0 because
the pipe was still taken), within the existing 10 s wait. A scenario first: kill a daemon, start a client at once → it
gets a working daemon, not «демон не ответил за 10 с»; red on the unfixed client, green after. `daemon/client.js` is in
scope for this.

## 3. §14.2 — known and left

- **`PidFail` lifetime:** a tab whose pid never came closes its Scope only when the process exits — if it never does, the
  Scope, the pty sockets and the process stay. Add a cap in S7.8: no exit within the same limit as the pid wait plus the
  own-root check → release the Scope (dispose the pty, kill what can be killed), log one line. Domain test. If any frame,
  file or log line differs from legacy, register it as **D-003**.
- **Files read by `Session` directly:** into `TabFiles` in S7.8 (above).
- **Time once per turn:** done in S7 (4). ✓

## 4. Test stability (§14, §16.3)

- **Quarantine, `cross-version`:** its own note says it leaves when a failure shows the cause and the cause is fixed.
  §14 shows both (the pipe not yet released; the scenarios wait for `pipeGone()`). **Remove the entry.**
- **`t1210-hooks` on the legacy daemon, failed once:** add it to `test/quarantine.json` with that reason. Look at it once,
  briefly: if it's a timing race inside the check, fix the check (not the daemon) and remove the entry.
- **The vitest worker that exited with code 1, no test failed:** add diagnostics first (worker exit code, signal, the tail
  of its stderr) to the job output. Until then it's a known infrastructure flake, listed in the quarantine file with a note.
- **The updater channel check of the app smoke test (Electron doesn't exit with 0, 2 of 3 runs on CI):** **treat as real
  until shown otherwise**, and look at it before the next soak tag. It appeared after the Electron 45 upgrade. Record the
  exit code; run the same check on Electron 44.5.1 in CI once to see whether it's a regression of the upgrade. If it is,
  report it before going further.
- **Domain tests and large clock steps:** turn the fix of `tab.test.mts` into a harness rule. A helper that advances the
  `TestClock` in steps and lets forked fibers run before each step, used instead of raw large adjusts everywhere, so a save
  inside a large step can't make another test load-dependent.

## 5. Dependencies

The upgrades of 04.12 (Electron 44.5.1 → 45.6.1, node-pty beta.15 → beta.19, vite-plus 1.8 → 1.9, Effect 4.2.0) are
accepted, each was its own commit with tests. From now on:
- **Runtime upgrades need the owner's OK first:** Electron, node-pty, xterm, Effect minor or major, pnpm or TypeScript
  majors. Patch releases are fine without asking.
- **Windows notifications on Electron 45** (`main/notify.js` relies on the id Electron gives): a line in the manual check of
  the next soak build.
- Update ADR 0001's version line and `docs/channel-next.md` if they name Electron 44.

## 6. Soak

Keep using `next-v1.0.9-2.1`. The next soak tag, `next-v1.0.9-2.2`, comes after S7.9, D-002 and the smoke exit-code check;
the owner pushes it. `next-v1.0.9-3` stays reserved for the cutover soak (S10). Keep the daily memory lines in
`docs/soak-log.md` with the build tag.
