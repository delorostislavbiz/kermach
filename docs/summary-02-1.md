I'll spot-check a few of the report's claims against the branch on your machine before giving a verdict. Read-only, and no `git fetch` this time.

**Verdict: in good shape, no blockers.** The executor's work holds up, and its reporting is unusually honest: it says plainly what wasn't done and why. Before you start the manual soak, there are a few small items to finish and eight questions in the report to answer.

## What I checked on the branch

- **The old daemon's code is unchanged.** The diff of `daemon/daemon.js` since the plan was committed contains only type annotations in comments. Rule 2 was respected.
- **The changes to shared files stay small.** They're the channel setting in `protocol.js`/`platform.js`, plus one-line guards for the updater, automations and the notification ID, all marked `[kermach-next]` or "Channel next". `renderer/` and `plugins/` are untouched apart from one guard in `plugins/automations/schedule.js`.
- **The test-only daemon override can't hijack a real install.** `KERMACH_DAEMON_ENTRY` is ignored when the app runs from `resources\app`.
- **It found a sharing problem I'd missed.** Two installed builds would have shared the notification click handler (CLSID). The executor separated it.
- **Two other separations are done:** automations are off in Next builds, and so is the in-app updater, as the plan asked.
- **Performance is fine.** The new daemon is about 28 ms slower to start, about 4% slower on raw output, and adds about 0.07 ms per typed character. Memory is the same.

## Issues (none blocks the soak)

1. **The report contradicts itself.** §1, §4.2 and §11 say "10 runs in a row" wasn't reached, but §13 says 10 of 10 on both runtimes. §5.1 also predates the work in §12–13. It needs one final pass so it describes only the current state, because Rostyslav will read the Ukrainian copy.
2. **The license notice is now overdue.** The status says the Effect entry in `THIRD-PARTY-NOTICES.txt` waits until the bundle ships. Report §5 says `release-win` has put the bundle in the installer since 02.12. So the entry is due now.
3. **One ported check fails by chance.** `t1315-moved` fails about one run in six because of a real bug in the old `renderer/theme.js`, which can make CI go red at random.
4. **Long-run memory hasn't been measured** (`t1752`). That should happen before the soak.
5. **The new daemon's internal layout differs from the design.** It uses one queue for the whole daemon instead of one per tab, and tabs don't get their own Effect scope. The executor explains this in ADR 0003: one queue keeps the old daemon's strict order of replies and events. I think that's the right call.
6. **Leftover processes.** Seven old daemons from 01.12 test runs were found still alive on your machine. The likely cause is fixed, but not proven. Keep an eye on it.
7. **Upstream sync.** The last merge from `main` was on 01.12. Check for new commits from Rostyslav before building the soak installer.

## My suggested answers to the report's §10 questions

1. **`--lang=ru` for the three window checks:** accept.
2. **Helper scripts read from `daemon/` next to `dist/`, and the new fault injector for `t1013-race`:** accept both. Add an assertion to the install smoke test that both helper files are installed.
3. **`t1315-moved`:** don't touch `renderer/` in this branch. Send the bug to Rostyslav to fix in `main`; the fix is two lines and will arrive with the next sync. Until then, let CI retry that one check once, and write down why.
4. Already answered: structure first, then the soak.
5. **How the soak build starts the new daemon:** make the new daemon the **default in Next builds**, with `KERMACH_DAEMON_IMPL=legacy` to switch back. A soak should test the default setup, and a per-user environment variable is easy to forget. Build it as a new pre-release, `next-v1.0.9-2`; the existing `-1` doesn't contain the new daemon.
6. **The leftover daemons:** accept the fix. Make CI fail if any daemon started by a test is still running after the tests.
7. **Strict input checking:** keep the daemon lenient through the cutover. The protocol contract says unknown fields are ignored, and the app may depend on the old lenient behaviour. Strict checking belongs in protocol v2.
8. **The 22 empty `catch` blocks and the missing per-tab scope:** neither needs to block the cutover. One cheap improvement: replace the empty catches with a named helper (for example `ignoreClosed`) so they're easy to search for, without adding log lines.

## Order of next steps

1. **Give the executor the answers above.** Then it does a sync from `main`, adds the Effect license notice, consolidates the report, sets up the `t1315` retry and the leftover-process check in CI, and runs a memory test over several hours.
2. **Soak build:** tag `next-v1.0.9-2`, with the new daemon as the default in Next builds.
3. **Manual soak (§7.7),** done by you and ideally Rostyslav, using Next for a few days of daily work alongside the stable app. Use the checklist in plan §7.7: real Claude and Codex tabs, reboot and resume, sleep and wake, cache warm, updating over a running daemon, and stopping from the tray.
4. **After a clean soak:** finish the cutover within the branch (§7.8), then hold the "return to `main`" discussion.

Separately, send Rostyslav the `theme.js` bug and the updater change; he hasn't seen the updater one yet.

Want me to write these answers as a short doc for the executor, like the corrected plan, so you can commit it and point the executor at it?