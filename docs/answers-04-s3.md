# Answers to Migration 04, S3 parts 1–3 (the transcripts) — 13.12.2026

From the project owners. Applies to `docs/migration-04-report.md` S3 parts 1–3 at `main` = `11d7466`.

**Accepted:**
- **The recorder, the replay runner and sessions 1–5 and 7,** with their baselines recorded on the runner on `v1.1.1`.
- **The transcripts job under the `checks` gate.**
- **The two flakes found and fixed:** the attach snapshot that depends on the machine's speed, and the doubles that did not
  reach the worker threads.

The deliberate change that turns the replay red and names the step, window and channel is the proof that matters. Keep it
as a test of the runner.

## 1. For the owners' OK in the report

1. **The new rows of design §7.5** («Added in S3», «in part 2», «in part 3»): **accepted,** including the looser
   comparisons. What the oracle no longer catches (a swap of two different channels in one window, a lost repeat of an
   ask-again call, a timer call moved to another step) is not something a user sees, and each row names its reason. Do not
   loosen any further without a new row and its reason.
2. **Session 6 in channel `next`, not stable:** **accepted.**
   - Through the detached `--automation` child, `reg query HKLM`, the real Task Scheduler and encoded or stdin PowerShell,
     the stable channel can reach the real machine, so it stays out of the oracle.
   - The `KERMACH_SCHTASKS` seam and the doubles in main and every worker are the right path, proved by a probe first.
   - The scheduler on the real names stays with the install smoke.

## 2. Found by `crooked-ipc`, beyond D-015 to D-018

- **`term:log` writes 100 kB into the journal with no limit:** any page that reaches the channel can flood `main.log`. Add
  a cap per line and a rate limit, like the sender check's one line a second, as a D-entry with a red-first case, made in
  S6 with D-015 to D-018.
- **`storage:legacy` asked again in a later launch (4 runs of 50):** the preload's `localStorage` write is sometimes lost.
  Before S4, find out which it is:
  - **the recorder ends the app before Chromium writes its storage to disk:** a harness matter; the normalization row
    stays, with that reason;
  - **the app's own quit loses it:** a real bug, because a user's legacy settings would be migrated again or lost; then a
    D-entry.

  Write which one in the report.

## 3. The language of the UI and of the messages

The owners prefer English as the default, with every other language as a translation.

**Most of that is already true** (`main/settings.js` `sysLang`, t1303):
- On the first launch the label language follows the system: Ukrainian and German get their dictionaries, Russian gets
  the texts of the code, and **every other system gets English.**
- The `translate` plugin is on by default, and `en.json` holds 3,470 keys, as many as `uk.json`.
- The recorder pins `--lang ru` only so that the oracle reads the same texts on every machine. It is not a product choice,
  and it stays.

**What changes, and when:**
- **In 04: no change of behaviour,** so nothing of the oracle or of the golden tests moves. One small, test-only addition
  (now or with S6):
  - a unit test: every literal key used in the code (`t('key', …)`, `tr`, `I18n.t`) exists in `en.json` and in `uk.json`;
  - the missing ones are listed in the report and then added.

  Then "English by default" cannot show a Russian line by accident.
- **In 05: English becomes the language of the source.** The new UI is written with English texts in the code, and Russian
  becomes a dictionary like Ukrainian and German.
  - For the strings left in `main/` and `plugins/`, a scripted pass makes the in-code text English (from `en.json`) and
    writes `ru.json` from today's texts.
  - Under `--lang ru` the texts stay the same, so the transcripts do not change.
  - After 1.2.0, not inside 04.
- **The journals** (`main.log`, `daemon.log`, `update.log`) stay Russian through 04 and 05. Golden scenarios, ported checks
  and transcripts match their lines. English journals are a separate mechanical step after 05, with the oracle recorded
  once more, and the step is registered as its own entry in the register.

## 4. Next

Session 6 (`plugins` and `schedule` in channel `next`), §2 above, then S4.
