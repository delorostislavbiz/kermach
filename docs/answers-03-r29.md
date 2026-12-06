# Answers to the report, section 29 (the tag, the warm Enter, logs of failed scenarios) — 06.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §29 at `4f41cb2`. All of `answers-03-r28.md` is in,
except the tag, which §1 changes.

Three things in §29 are worth more than what was asked:

- **The warm diagnosis.** 98 recorded runs on three builds, legacy among them, and 0 warms decided after the mark was
  cleared. That settles it as reading (a), a race of the test, and shows it is not an effect of the scheduler. The new
  assertion, "no warm is decided after the mark is gone", says what the test meant.
- **The `stop` of the save.** Listing why it "does not matter" found the case where it does: a stop that lasts longer
  than the save window would write `sessions.json` without the tabs that already left the list.
- **The guard around `close()`.** It turned out to decide whether any tree is killed at all.

## 1. The tag (§29.9 q1): keep `-4`, it is the soak build; do not push `-3.1`

I am changing the answer of r28, because the facts changed. `next-v1.0.9-4` is already on `e27abd5`, the commit r28
named, and its release run is green: two runs of the scenarios and the installer. A second tag on the same commit would
only add a duplicate prerelease. Removing `-4` would mean deleting a published release. Both are worse than using it.
The ".1" in r28 was cosmetic.

- **`-4` is the cutover soak build.** The soak clock started at 06.12 19:07 (the tag) / 19:12 (the prerelease).
- **`-3.1` is not pushed.** The owner of the machine has its two commands ready, so he needs to know not to run them.
- **The notes of `-3`** get "superseded by `next-v1.0.9-4`", put above the text they have now. The SmartScreen warning
  stays.
- **`soak-log.md`** changes in three places:
  - `-4` becomes the soak build;
  - the line of `-3.1` is removed, or marked "not used: the same commit carries `-4`";
  - the plan's name for S10 is recorded as `-4`.

The branch has moved on since `e27abd5` by one daemon statement (the probe's size, a no-op in the shipped probe), plus
tests and docs. That does not call for a new soak build.

## 2. The Enter of a warm (§29.9 q2): leave it as legacy has it; no D-entry

A warm types `WARM_TEXT` («[Kermach: прогрев кеша. Ничего не делай, ответь одним словом: ок]») into Claude's input,
and sends Enter 300 ms later. If the Enter is dropped because the mark was cleared in those 300 ms, the text stays in
the user's input box. They then either have to delete it, or submit it by accident with their own message.

Clearing the text instead would need a new step. That step could also delete what the user had just started typing.

Sending the Enter costs one small cache-warm request in a 300 ms window that a person rarely hits. That is the smaller
harm. Write the reason next to `warm-enter`, so the next reader doesn't "fix" it.

## 3. Logs of a failed scenario (§29.9 q3): yes

- **When a scenario fails, keep its data folder's journals.** Copy `daemon.log` (and `main.log`, where the scenario
  has one) into the run's output folder, named after the test, before the folder is removed. Use the test's own
  `afterEach` with its result.
- **Upload them in CI** with `actions/upload-artifact`, on failure only, kept for a short time (7 days).
- **These are test daemons**, with throwaway keys and temp folders. Still, check once that nothing from the developer
  machine (a home path, a real token) lands in them before the first upload.
- **The gates script** prints where the copied logs are.

## 4. During the soak

- **No change to `daemon/next` during the soak, except for a soak finding.** That way the soak build stays the code that
  will be cut over. Every finding goes into `soak-log.md` first. A fix comes with a test, and with a new soak tag only if
  it touches the daemon.
- **Allowed meanwhile, as drafts on the branch:**
  - a checklist of the cutover half of S10: which files leave the shipped app, which tests move from "both daemons" to
    "next, plus the frozen legacy fixture", and what the install smoke test checks after;
  - the text of ADR 0005;
  - the parts of S11 that do not depend on the cutover: ADR 0006 (the test gates and the flake policy), and
    `architecture.md` for `daemon/next` as it stands.

  None of it lands in the shipped app until the owner's verdict.

## 5. Summary

| Item | Decision |
|---|---|
| §29.9 q1 the tag | `-4` is the soak build, from 06.12 19:07. `-3.1` is not pushed. The notes of `-3`: "superseded by `-4`". `soak-log.md` updated |
| §29.9 q2 the warm Enter | Leave it as legacy has it: dropping the Enter leaves the warm text in Claude's input. No D-entry; the reason goes next to `warm-enter` |
| §29.9 q3 logs of failed scenarios | Yes: copied into the run's output folder on failure, uploaded by CI on failure, kept 7 days |
| During the soak | `daemon/next` changes only for soak findings; the cutover checklist, ADR 0005, ADR 0006 and `architecture.md` as drafts |

## 6. Order from here

1. The owner of the machine: no `-3.1`; the notes of `-3` say "superseded by `-4`".
2. `soak-log.md`: `-4` is the soak build.
3. The reason next to `warm-enter`.
4. Logs of failed scenarios, locally and in CI.
5. The drafts of §4.
6. Report §30, then wait for the soak verdict.
