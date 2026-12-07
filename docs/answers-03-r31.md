# Answers to the report, sections 30.18–31 (ready for the soak) — 08.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §30.18–31 and `docs/soak-log.md` at `5902462`.

Everything asked before the soak build is in:

- the effect exclude entry is gone, and the lockfile passes the supply-chain check;
- the owner's live app counts as installed by the rule's sign, so the merge needs nothing for it;
- the pre-push minimum is written down, and the Ukrainian copy of §30 is in;
- the owner's part is done and checked: the five prereleases are empty and marked broken, `hooks-settings.json`
  points at the stable app again, and the stop at 23:17 is explained.

`next-v1.0.9-5` is on `04ff03e`. Its `release-win` is green, `repeat` included. **It is the soak build, and the clock
starts at the install.**

No question in these sections needs an answer. What follows is what to do during the soak.

## 1. Before the owner installs: one clean checklist

The checklist in `soak-log.md` has grown in layers ("since r26 two more…", "since r28 one more…"), and one line still
quotes the 1.6× of the time before the fix. The owner works from it, so turn it into one ordered list, each line
something he can tick, in three groups:

1. **At the install, before anything else:** the three channel lines (stable running, stable closed, then stable
   started), each with what to look at (which pipe the journal names, that the stable folder is unchanged).
2. **Every day:** the memory line of the daemon (working set, private, handles, uptime, tabs); no line of D-010; no
   daemon whose journal just ends (r30-2 §3.1); typing next to three working agents feels like stable.
3. **Once during the soak:** the rest of plan 02 §7.7 and the lines added since, with one line each:
   - real Claude and Codex tabs;
   - closing and reopening the window;
   - a reboot with the tabs resumed;
   - sleep and wake;
   - an hour of warm;
   - an update over a running daemon (installing `-5` again over the running app counts);
   - Stop All, and stop from the tray;
   - a clean exit with no `Kermach-Next` process left;
   - the two apps side by side all along;
   - Windows notifications on Electron 45 (§14 of the report: never checked by a test).

Keep the history of where each line came from below the list, not inside it.

## 2. When the soak is over: the verdict

"A few days" needs a definition, so the verdict is not a feeling. It is the owner's word, given when all of these hold:

- at least three days of the owner's normal work in the next app, with real Claude and Codex tabs;
- every line of group 3 ticked at least once;
- the daily memory lines show no growth after the first day beyond what legacy shows (the handles of §26.4 grow in
  both);
- no finding open in `soak-log.md`.

The owner may extend it; he does not shorten it.

## 3. During the soak: documents only

- **"Current state" at the top of the report** is dated 03.12, and it still says the legacy daemon starts by default.
  It is the part readers are told to read first. Bring it to today, in both languages:
  - D-001…D-012;
  - the test counts and the gates (including `guard-proof`);
  - the measurements of §28.5 against legacy;
  - the channel defect and its fix, in five lines;
  - the soak status;
  - the plan step.
- **`docs/channel-next.md`.** It should say how a process learns its channel after D-012: the argument, then a
  source tree's `KERMACH_CHANNEL`, then its own `package.json`; a failed read is fatal; the working-tree rule; the sign
  of an installed app. If it says less, add it.
- **The drafts for the cutover and S11** (`cutover-checklist.md`, ADR 0005, ADR 0006, `architecture.md` §14) may be
  brought up to date with what §30 changed. They still do not touch the shipped app.
- **A soak finding** goes, as before:
  1. a line in `soak-log.md`;
  2. a golden scenario, green on legacy first where legacy behaves the same;
  3. the fix;
  4. a new soak tag only if the fix touches the daemon. The clock restarts then, unless the owner decides otherwise
     for a fix that cannot affect what was already soaked.
- **No change to `daemon/next`** and no dependency change during the soak, except for a finding.

## 4. Order from here

1. §1, the clean checklist, today, before the install.
2. The owner installs `-5`; the three channel lines go into the log first.
3. §3, the documents, while the soak runs.
4. Daily: the memory line and whatever the owner reports. Findings go by §3.
5. The verdict by §2. Then the cutover half of S10 (`cutover-checklist.md`), then S11.
