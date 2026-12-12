# Migration 04 — an outline, as input for the owners

> **Not a plan.** Written by the executor in S11 of plan 03 (`docs/answers-03-r38-39.md` §2 (4)), 12.12.2026, for the
> owners, who write `plan-migration-04.md` (`docs/notes-migration-04-05.md`, header). Built from the notes §3, the
> carry-overs of plan 03 §7, and what Migration 03 taught. Where it proposes something, it says so.

## 1. Scope (from `notes-migration-04-05.md` §3)

Main process, tray, preload and `bin/` to TypeScript; Effect only where the code has a lifetime, concurrency, retries,
timeouts or cleanup (notes §2.2).

| Part | What the notes ask | Where it stands on 12.12 |
|---|---|---|
| Build | main and preload bundled with `vp pack`, like the daemon; `node-pty`, `electron` and the `main.js` of plugins stay external; one `MainRuntime` after `app.whenReady()`, closed on `will-quit`, never `NodeRuntime.runMain` (§3.1) | main is JavaScript with a recorded type baseline (315 errors in the notes of 04.12; `bin/` 46) |
| Effect modules | the daemon link and its reconnect, the limit pollers, Telegram, the updater, worktrees, `exec-worker`, the hang watch, the lifecycles of plugin main parts (§3.1) | none yet |
| The IPC contract | one module for every channel; `Schema` for control messages, a plain type for `term:data`; preload subscriptions return an unsubscribe function (§3.2) | 97 handlers, untyped; a page cannot unsubscribe today |
| Plugins | published types, `apiVersion` in `plugin.json`, `host.bridge` marked deprecated (§3.3) | unchanged |
| Done when | notes §3.4 (draft): 0 type errors in main, tray, preload, `bin/`; the contract covers every channel; unsubscribes tested; golden and smoke green; installer and soak as in plan 03 | — |

The decisions still open, settled when the plan is written (notes §6, r38-39 §3): `host.bridge`; the plugin
`apiVersion` in 04; hidden terminal tabs in 05 — stream, or pause and replay.

## 2. Carried over from plan 03 (§7, «Not met»)

- **The once-lines of the soak** not ticked by the 1.1.0 draft (real Codex tabs, the window closed and opened, sleep and
  wake, stop of the daemon from the tray, a Windows notification). Whatever they find is work of 04. The notification
  on Electron 45 is named in the notes (§3.1) as well.
- **The daemon files that stay JavaScript** in `daemon/` — `client.js`, `protocol.js`, `platform.js`, `own-root.js`,
  `secrets.js`, `claude-statusline.js`, `codex-hook.js`, `credits-tab.js` (ADR 0005). `client.js` and `protocol.js` are
  the daemon link of main: they belong with the IPC contract and the Effect daemon link.
- **The full stop of the window cannot stop a daemon that answers nobody** (candidate of `divergence-register.md`): it
  should fall back to finding the processes of its install folder by path, as `build/update-stop.js` does.
- **The start time and the bundle size of the daemon:** watch items with tripwires (start +40 ms against legacy, bundle
  1 MB; `answers-03-r26.md` §1). At `688ff5d` (`-6`): the start +18.8 ms in Electron and +29.2 ms in Node, the bundle
  675 526 bytes; not measured again on `main`. To be optimized after plan 03 if wanted.
- **One value for the whole model** (`daemon-core-design.md` §2), not built.
- **The quarantine:** `t1210-hooks/probe.js` and one infrastructure entry, each with its own way out.

## 3. What Migration 03 taught (input, with proposals marked)

1. **An oracle made the rewrite safe.** The daemon had a frozen legacy copy, and every scenario ran on both. Main has
   none. *Proposal:* before main is moved, record what 1.1.0 main does at its edges — the IPC calls of a window, the
   commands it sends the daemon, the files it writes — as transcripts, the way `test/golden/transcripts` recorded the
   daemon, and run the TypeScript main against them.
2. **Isolation is a gate of its own.** On 06.12 a test sent `shutdown` to the owner's live daemon, and five prereleases
   passed every installer check while their daemon took the stable pipe and folder, because the test named both (report
   §30). Main touches more of the user's machine than the daemon: the Task Scheduler, notifications, Telegram,
   the updater. *Proposal:* every test entry point of main goes through `test/guard.cjs`, and
   the install smoke checks on the real names what main writes outside its data folder.
3. **The soak build must be the build that ships.** `-2`…`-4` were void as soak builds; `-7` lacked two pull requests, so
   the draft of 1.1.0 became the soak (r38-39 §1). *Proposal:* the cutover soak of 04 runs on a draft of the stable
   release it ends in, from the start.
4. **Measure before changing.** The echo split by hop (`scripts/perf-hops.cjs`, report §27.4) found the scheduler in one
   step after guesses had failed. *Proposal:* the start of the app and the opening of a window are measured on 1.1.0
   first, as the baseline of 04.
5. **"N runs in a row" measures the runner.** The flake policy of ADR 0006 (fixed or quarantined, one retry) holds for
   04 as written.
6. **A divergence is a decision.** Every intended change got an id, a test marked with it and a commit (D-001…D-013). The
   register goes on at D-014 for main.
7. **One source of the app.** The live app moved to the installer of 1.1.0 (`plan-decision-3.md`, part 2); TERMINALUS is
   an archive. Main changes reach the owner only through a release.
8. **CI costs time.** A documents-only pull request runs no heavy checks (`ci.yml`, job `changes`, since 12.12); the
   full run of `checks` and `golden` takes about 8 minutes.

## 4. Order (a proposal)

The IPC contract first (notes §2.3, §3.2), then the daemon link on Effect (it is where main meets the daemon of 03), then
the pollers and the updater, then the rest of main as plain TypeScript, then `bin/`. The plugin interface is typed and
frozen alongside the contract. Each step green on the gates of ADR 0006, as in plan 03.
