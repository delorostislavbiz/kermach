# Answers to the report, section 37 (`update-stop.js`, protection of `main`) — 11.12.2026

From the project owners. Applies to `docs/migration-02-report.md` §37, `plan-decision-3.md` and
`update-test-legacy-to-cutover.md` at `0c37ae3`.

**Accepted as done:**
- **The repair of `update-stop.js`** (`1fb11a0`). It was shown red without the repair and green with it.
- **The two documents.**
- **The reading of the six copies.**

**Checked in the code:**
- **Finding 4 (`OpenConsole`).** `update-stop.js` line 134 kills every process of the program folder except the daemon
  first. `OpenConsole.exe` lies in `node_modules\node-pty\…\conpty\`, so it goes in that first round. `sessions.json` is
  written and never read (`daemon/next/core/protocol.ts:37`).
- **Finding 5 (CI and required checks).** `ci.yml` lines 15–17: `pull_request` has `paths-ignore`.

## 1. The owners' decision: the cutover is today, the remaining checks move to `-7`

No more days of testing before the cutover. This is safe: a merge into `main` reaches nobody.
- Stable users get only a `v*` release.
- `next` is the owner's own install, and it has a way back.

So the remaining hand checks run on the build that ships next, `next-v1.0.9-7`. They gate 1.1.0, not the merge.

This changes r36 §1:
- **`-6` is not installed.** What it adds over `-5` (D-013) is in `cutover-03`. The update from `-6` to the cutover
  build is a case of the CI install test.
- **The update test starts from `-5` and installs `-7`,** not the CI artifact. `-5` still has the switch
  (`daemon/client.js:249`), so steps 3–5 of the test work unchanged. It is the tag build, so the owner tests exactly
  what he will use.
- **The once-lines are ticked on `-7` in ordinary use** over the next days. That is the soak for 1.1.0.
- **The verdict on `-5`:** passed, by the owners' word of 11.12. Two exceptions:
  - the full day on `-6` is waived;
  - the once-lines not yet ticked are carried over to `-7`.

  Finding 4 is not a regression (the same in 1.0.9), so it does not hold the verdict.

## 2. Answers to §37 point 6

- **Point 5 (`paths-ignore`): yes.** `pull_request` in `ci.yml` without `paths-ignore`; `push` keeps it. Ten minutes of CI
  per documents change is cheaper than a pull request that can never be merged.
- **Point 4 (`OpenConsole`): yes, after the cutover, as its own pull request on `main`, before the `v1.1.0` tag.**
  - **Why that deadline:** `update-stop.js` runs from the new installer, so the repair counts once it is in the 1.1.0
    installer. Every stable user then takes the repaired path from 1.0.9.
  - **The change:**
    1. step 1 leaves `OpenConsole.exe` to the daemon;
    2. the final round (line 155) still kills, by tree, any `OpenConsole` left after the daemon has stopped, so no file
       of `node-pty` stays locked.
  - **The test:** an install-test case with three shell tabs, where `sessions.json` keeps all three. The one-tab case
    stays.
- **The protection of `main`:** replace the classic rule with a ruleset:
  - a pull request is required, with **0 approvals**;
  - required checks `checks` and `golden`;
  - no force push, no deletion;
  - the owners may bypass.

  Then delete the classic rule, so the two do not add up. Why 0 approvals: one person develops. With one approval
  required, every change waits for someone else or is merged as admin; the admin merge becomes the habit and the rule is
  decoration. CI is the gate. A ruleset for `archive/**` and the tag `main-v1-final` too: no update, no deletion.
- **The six copies and "an end, not a pause":** for Rostyslav. They are not on the path of the cutover.

## 3. For the executor now

1. **`cutover-03` ready to merge:**
   - merge `kermach-next` into it (a merge, not a rebase: the branch is published);
   - date ADR 0005 11.12;
   - the `ci.yml` change of §2;
   - get CI green.

   Then the pull request text and the `gh pr create` command for the owner. Merge method: a merge commit, not squash.
2. **`update-test-legacy-to-cutover.md`:**
   - start: installed `-5`;
   - installer: the `Kermach-Next-Setup.exe` of the release `next-v1.0.9-7`, with its sha256 from the release, filled in
     when the tag is built;
   - «When»: right after `-7` is published;
   - the way back: the installer of `-5`.
3. **`soak-log.md`:** the verdict line of §1, with the two exceptions.
4. **The reference sources: §4.**
5. **After the merge of `cutover-03`, on `main`, by pull requests:**
   1. the repair of point 4;
   2. `stable-01` brought up to date with `main` (merge) and opened as a pull request.

   `kermach-next` takes no new commits after that.
6. **Report §38.**

## 4. The reference sources: `for-context\`, next to the working copy

Next to the folder of your `kermach` working copy (its sibling, **not inside it**), create `for-context\` with five clones.
The layout is the same as on our machine. Inside the repository, `pnpm`, `tsgo` and `vp` would see these files.

| Folder | Repository | Branch | Ours, 10.12 |
| --- | --- | --- | --- |
| `docs-effect` | https://github.com/frappe64/docs-effect | `master` | `be82ff0` |
| `effect` | https://github.com/Effect-TS/effect | `main` | `0029d511f3` |
| `effectcn` | https://github.com/Effect-TS/effectcn | `main` | `d5a89ca` |
| `tsgo` | https://github.com/Effect-TS/tsgo | `main` | `57acbe58` |
| `website` | https://github.com/Effect-TS/website | `main` | `8587dc3b` |

- **Full clones of the default branch.** `docs-effect` is built from its siblings `../website` and `../effect`, so the
  five folders must stay siblings.
- **Do not regenerate `docs-effect`.** Take its `generated\` as pulled, so both machines read the same files.
- **Where to start reading:**
  - `for-context\docs-effect\LLMS.md`, then `generated\CATALOG.md`;
  - for the source and examples: `effect\packages\effect\src` and `effect\ai-docs`;
  - for the UI later (Migration 05): `effectcn`.
- **Which code is the truth:** the code of the version Kermach bundles. `effect` `main` already holds unreleased changes,
  so check an API at the tag: `git -C ..\for-context\effect show effect@4.2.1:packages/effect/src/<file>`. When Kermach
  moves to a new version, read at that version's tag.
- **Read only.** Nothing is edited there. Nothing in Kermach imports, builds from or links to `for-context`. It is not a
  dependency, and it is not in the repository.
- **Updating:** `git -C <folder> pull --ff-only` for each, when a task needs newer documentation or a dependency is
  upgraded. Write the commits in the report.
- **`docs/for-context.md` in the repository:** this table with your commits, the rules above and the update command. An
  agent who starts from the repository then finds the sources.

## 5. Order, today

1. The user commits these answers to `kermach-next`.
2. Rostyslav, from the owner's account:
   ```
   git fetch origin
   git log --oneline origin/main..origin/kermach-next | wc -l     # many
   git log --oneline origin/kermach-next..origin/main | wc -l     # 0
   git push origin origin/kermach-next:main
   ```
3. The executor: §3 (1)–(4) in parallel.
4. Rostyslav merges the pull request of `cutover-03` when it is green: admin under the classic rule, or approved by the
   user. Then the rulesets of §2, and the classic rule deleted.
5. Rostyslav tags `next-v1.0.9-7` on the merge commit.
6. Rostyslav: the update test from `-5` (20 minutes), then `-7` in daily use.
7. On `main`: the repair of point 4, then `stable-01`. After a few days of `-7` with the once-lines ticked: the `v1.1.0`
   draft, the move of the live app (part 2 of `plan-decision-3.md`), then publish.
