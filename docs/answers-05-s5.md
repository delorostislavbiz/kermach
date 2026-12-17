# Owners' answers: the close of S5

17.12.2026. Reviewed on `origin/main` = `44cfb68`: #167–#193, the S5 part of `docs/migration-05-report.md` («The close of
S5», «Decided in S5 by the lead, not by the owners»), and issues #179, #188 and #190.

What was checked: no test file was deleted; no `.skip`, `.only` or quarantine was added; no workflow changed but
`.github/actions/setup/action.yml`; `test/transcripts/main/*.jsonl` and `moved.json` are untouched; `divergences.json` went
from 249 to 293 entries and the 249 old ones are byte-identical. The 44 new ones are D-034 (29), D-036 (11), D-037 (3) and
D-039 (1), all with `"pages": "next"` except D-039. Nothing under `main/` or `daemon/` changed in S5. Main's run on `44cfb68`
(49992320233) is green.

## 1. The five decisions of the lead: all accepted

1. **The rows moved out of S5** (S12 to S7; S26 to S6; the rest of S6 and the terminal font of S14 to S6 and S7; `tilePNG` of
   S4 to S7): accepted. The projects window has no tabs and no terminal. Each row stays named in `MOVED` or `LEFT` of
   `test/unit/renderer-inventory.test.mts` with its step, and the pull request that builds the row takes it out of that list,
   so the row is then required.
   - **W18, «The real question and the real stop»:** accepted as it is. The question and the stop are main's handler of
     `app.stopAll`. Both pages share it, and 05 does not change it. The page's part is tested (D-041). In `LEFT`, write its
     step as "main's side, unchanged (owners, 17.12.2026)" instead of "a gap of S5". It is not a drop, so there is nothing for
     Rostyslav to approve.
2. **The new forms of `divergences.json`, `unlog` and `steps`:** accepted. So is `insert` (D-039), which is new too. Each is
   refused when it changes nothing, and `steps` only carries a new answer. Also accepted: `ASK_AGAIN_PLUGIN` (#186), which
   counts the repeated `pluginWin:look` and `pluginWin:dict` of a plugin's own window once. These are reads, and those
   windows are frozen v1. Note that it applies to the legacy runs too.
3. **A session begins again, at most three starts, for the one line «перенос localStorage: не снят (нет ответа за 3 с)»:**
   accepted. Keep writing the repeats in each main run's entry. If main's runs show a repeat twice within one step, find
   what stops main, for example the recorder's slow writes (313 and 936 ms in run 49957742772). Do not widen the limit.
4. **The cache of Electron in CI and three tries of its download:** accepted.
5. **The order of the questions when «Settings» opens is not checked across channels:** accepted, and no check is needed.
   All of them are reads except `settings:set` (Telegram). That one keeps its place after `credits:grants`, as in 1.3.0.

## 2. #179: no fix in 05

The carry-over of localStorage shipped in 1.0.7 (`main/legacy-storage.js` at `v1.0.7`). Every update the install smoke
covers (from 1.0.9, 1.1.1 and 1.2.0) has already made it and written `legacy-storage.done`. A fresh install has nothing to
carry: the twins show «снято ключей 0». So the only person who can lose anything is one who updates from 1.0.6 or older
and kills the program within seconds of its first start. That person loses the old panel widths and filters, once.

The fix touches main's start, so it would cost a trace and a timing sitting. Leave the issue open, labelled for after 05,
with this paragraph as a comment.

**What it trades away:** that one rare case.

## 3. #190: the import leaves alone what `prefs:set` wrote; settle it in S7

1. Take the issue's fix at the level of the four top-level keys (`rightWidth`, `rail`, `sideOff`, `grpOff`).
   - `prefs:set` records in `window-prefs.json` each key it has written before the import, including a reset to the
     default that removes the key.
   - The import leaves those keys alone and fills in the rest.
2. **Red first:** set the width, then import an older width: the new width stays, and an old `grpOff` still comes in.
3. **When:** in S7, in or before the first pull request in which a new page calls `prefs:set`. If it changes what main loads
   before the first window, it carries the trace.
4. **What it trades away:** `sideOff` and `grpOff` are whole maps. In the rare case (a late snapshot or a failed import, and
   the person changed one of the maps first), the other old entries of that map are lost. A rule per entry is not worth its
   code.

## 4. `perf-gate.cjs sum` prints the rule that holds now

The three-build mode of `sum` still prints the verdict «within +10 % of 1.1.1». Since answers-05-gate §2, the gate is main
against 1.2.0, within +3 % on every gate row, pooled. The report tells us to read the column ourselves. That is a trap at
every later step and at every flip build.

- Make `sum` print the +3 % verdict against 1.2.0 first, and keep the 1.1.1 lines as a report.
- Red first on made-up rows, as in #165.
- Ship it as a small pull request, at any time. `sum` reads the sittings again, so our sittings do not wait for it. We run
  `sum` again after the merge.

## 5. D-037 by reference, before the next twin

Each D-037 entry carries the whole Russian dictionary: three copies of 79 KB. `divergences.json` grew from 139 KB to
594 KB in S5. In S6–S8 the texts of the project window go into `ru.json`, and more sessions get twins. As it stands, every
new text would mean rewriting every D-037 entry.

- An answer entry may name a file of the repository in place of a value, for example
  `"answer": { "lang": "ru", "dict": { "$file": "plugins/translate/ru.json" } }`.
- The answer is compared exactly with that file's content, as now. A name that is not a file is refused.
- Red first in `transcripts-second-driver.test.mts`: an entry by reference against an answer with one key changed.
- Then turn the three D-037 entries into references. Do it before the next twin, or before the next change of `ru.json`,
  whichever comes first.

## 6. Small items

1. **#172 (the shell-tab smoke):** the first step that the issue names is not done yet. On a failure, the check prints what
   it read and how long it waited. Tests only.
2. **#170 had no trace:** accepted. It is 311 bytes more of a file that the trace of #161 timed at 0.35 ms, and the timing
   sitting of §7 covers it.
3. **`renderer/next/src/shared/css/**` in the lint `LEGACY` list:** fine while those files are copies of the legacy CSS.
   In S10, when the legacy CSS goes, they stop being copies: take them out of `LEGACY` then. Add this to S10's list in the
   plan.
4. **#188 (`t1316-legacy`):** leave it open. If it is red on main a second time, quarantine it as ADR 0006 says.

## 7. What comes before PR 17

1. **The owners run the two measures** of the report's steps 1–3 on their desktop, on a build of `44cfb68`. A later merge
   that changes only tests or docs does not change that build.
   - **The pages A/B** (`--ab pages`; the legacy pages against `projects:next,project:legacy`; every row counts): every
     pooled row within +10 %, and the gap of the new page within 100 ms.
   - **Main's start:** main against 1.2.0, within +3 % on every gate row, pooled (§4; answers-05-gate §2).
2. **Then:**
   - if both pass, PR 17 (the projects window's default is `next` in channel next, plan §2.6), with our word in the pull
     request;
   - if an A/B row is over, the flip of that window stops, and we decide (plan §4);
   - if the gap is over 100 ms, answers-05-s2 Q4 (c) comes back.
3. **Nobody has looked at the new window yet:** every check uses a hidden window. The first look is the next-channel build
   after PR 17. That is enough for next, and it is the soak before the stable flip (S9).
4. **The executor starts S6 now.** S6 does not wait for the measures. Any pull request of S6 that touches main's start
   carries its trace.
