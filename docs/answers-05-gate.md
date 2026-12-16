# Owners' answers: the main-start gate after #151

16.12.2026. Reviewed:
- #152 (`80c7abd`): `window-prefs.ts` loads at the first call, and the report has the trace;
- #153 (`2d0aac9`): `scripts/perf-gate.cjs` and `docs/migration-05-measure-desktop.md`.

## 1. The gate after #151: met, with the warm row accepted as it was for 1.2.0

1. **By the rule, the gate does not pass.** The rule was fixed before the first counted block: `scripts/perf-gate.cjs` was
   committed at `628fa17` (12:57), and the first block started at 13:16. The desktop counts under it, and main's warm first
   window is +13.1 % against 1.1.1.
2. **The whole gap is 1.2.0's.** In the same sittings 1.2.0 is +12.9 % on that row, and main is within ±0.6 % of 1.2.0 on
   every gate row, pooled.
   - On the laptop, the same 1.2.0 code was +9.8 %, within the limit by 1 ms (`docs/migration-04-measure.md`, «The quiet
     re-measure before v1.2.0»). The release sat on the line.
   - The desktop starts in half the time, so main's fixed extra cost is a larger share of the start there. In time, the
     warm gap is 35.5 ms on the desktop against 54.5 ms on the laptop.
3. **The cause is known, and it was accepted for 1.2.0.** `docs/migration-04-measure.md` («What is still over 1.1.1») names
   the Effect link and the split of main into files. Plan §4 says that optimizing is not a goal of 05.
4. **S4's own cost is small.** After #152, the trace in the 05 report shows only two modules before the first window that
   1.2.0 does not load: `pages.js` (0.19 ms) and `ipc/links.js` (1.02 ms).
5. **So the owners accept the warm row, as they accepted it in 1.2.0, and S4's main-start gate is met.** The laptop
   sittings of 16.12 on `5e6d0fe` do not count. #152 only defers a `require`, so this verdict covers it. S5 may start
   once the rest of S4 is merged.

## 2. The main-start rule for the rest of 05

This replaces «Main's start» in plan §4 and the standing rule "measured against a fresh 1.1.1, within +10 %".

1. **The reference is 1.2.0, the release users run.**
   - **Gated:** every gate row of `docs/main-design.md` §10, pooled, must be within +3 % of 1.2.0. These are the three
     first-window rows, the third tab attached, and the six memory rows.
   - **Why +3 %:** on the desktop, main against 1.2.0 stayed within ±0.6 % on every gate row. +3 % is about 9 ms on the
     warm row: above that noise, and small enough to catch a real addition.
   - **Reported, not gated:** the 1.1.1 column, the connect rows and the first line of JavaScript.
2. **The method** is that of `docs/migration-05-measure-desktop.md`: `scripts/perf-gate.cjs` with three sides, two
   sittings in reversed order, the quiet rule and n = 18 a side. It runs on the owners' desktop, with the setting at
   `legacy`. Each new measure adds a section to that doc.
3. **When:**
   - **A PR that touches main's start** carries a trace in its description. This covers anything on main's path to the
     first window: the modules loaded before it, the handlers registered at start, and the page choice. The trace is a
     list of the modules loaded before the first window against 1.2.0's, with their own time (the method of the S4
     trace in the 05 report). The executor runs it; it needs no quiet machine. The trace is the per-PR check.
   - **The timing gate** runs on the desktop at the end of each step that merged such a PR, and on each flip build
     before its tag. The executor names those PRs in the report, and the owners run the gate. A row over +3 % stops the
     next step until the owners decide.
4. **The flip build** is also reported against 1.1.1 (plan §4), as a column of the same run.
5. **Winning back the 1.1.1 line** comes after 05, with Main Architecture Evolution. That work starts from «If more margin
   is wanted» in `docs/migration-04-measure.md`, where the V8 compile cache needs the owners' word.

## 3. The new pages' A/B (plan §4)

The limit and the rows are unchanged: within +10 % of the legacy page on the same build. It also runs on the desktop under
the quiet rule, so that its numbers come from the same machine as this gate. Before the A/B at the end of S5, the executor
extends `scripts/perf-gate.cjs` to sides that are one build with `--pages legacy` and `--pages next`. The owners run it.

## 4. The report

- **The pending gate line in the definition of done** becomes: met on 16.12, with the warm row accepted (this doc,
  `docs/migration-05-measure-desktop.md`).
- **The laptop's interim sittings** on `5e6d0fe` are marked as not counting.
- **The standing rule** "every PR that touches main's start measures against a fresh 1.1.1" is replaced by §2.
