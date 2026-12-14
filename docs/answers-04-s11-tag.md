# Answers to #105–#108: the updater test, the quiet re-measure, and the way to the tag `v1.2.0` — 14.12.2026

From the project owners. Applies to `docs/migration-04-report.md` (and `.uk.md`), `docs/migration-04-measure.md`,
`docs/divergence-register.md` (D-030) and `docs/plan-migration-05-outline.md` at `03bbc0c`.

**Accepted as done.** Each point was checked, not taken on trust.
- **#105–#108 were merged green.** The new `updater` job ran on #106 and on `main` after its merge. It is part of the
  required `checks` gate.
- **The updater end-to-end test (#106):**
  - **The setup:**
    - the whole app from its build, hidden;
    - a local fake of GitHub's release list, with GitHub's 302 to the storage;
    - a stub installer built from `stub-installer.cs`.
  - **The nine cases:** good, bad-digest, no-digest, no-asset, prerelease, mac, mac-with-exe, refused, silent.
  - **A unit test** for `parseVersion`, `pickRelease`, `downloadAllowed` and `canInstall`.
  - **Red first:** the digest check switched off turned bad-digest red, and `mac-with-exe` was red on the old code. Then
    32 of 32 green.
  - **The seams:**
    - `setProbeApi` is the one 1.1.1 already had, set only by code inside the process;
    - `check({ locations })` cannot be reached from a window;
    - no environment variable is read.
- **D-030.** A `-mac` release carrying `Kermach-Setup.exe` would have been offered on Windows. It is fixed, and has its
  red-first case. This is the kind of gap the test was asked for.
- **The quiet re-measure (#107):** all three start rows are within +10 %.
- **The record of `answers-04-s11.md` §4** is in the 05 outline, with item 19's two cases.
- **Rostyslav's steps** are in the Ukrainian report.

## 1. For the executor, before the tag

**1. The install smoke from 1.1.1.**
- 1.1.1 is published, so it is now a release users update from too. Plan §4 asks for "the update from 1.0.9 and from the
  last 1.1.x".
- Today it falls short in three ways:
  - `release-stable.yml` downloads only `v1.0.9`, pinned by its sha256;
  - `build/smoke-install.cjs` takes one `--from`;
  - its update step assumes a legacy daemon in the old build.
- **The change:**
  - make `--from` repeatable;
  - add `v1.1.1`, pinned by the sha256 of its published `Kermach-Setup.exe`;
  - the old build runs its Effect daemon with tabs and is updated to this build;
  - the tabs come back, and the old program's processes are gone.

It runs on the tag, so a red run stops the draft before anyone installs it. CI green on a pull request (with a hand run
of `release-stable` on the branch, as before), merged.

**2. `docs/release-notes/1.2.0.md`,** in Ukrainian and in English, short, written for users. This one doesn't hold the
tag: the notes replace the draft's first line before publishing.
- **The user-visible changes:**
  - the full stop asks before it ends a daemon that doesn't answer (D-019);
  - the copy list of the Projects window no longer drops a copy that is still being made or removed (D-028);
  - a window can't flood the journal any more (D-022).
- **For plugin authors:**
  - `apiVersion` 1;
  - the published types and `docs/plugins-api.md`;
  - a plugin with another `apiVersion` is skipped (D-026);
  - `terminalusPlugin` still works, and is deprecated.
- **One line on the inside:** the main process was rewritten in TypeScript, with no change of behaviour intended.
- **No internal names otherwise.**

## 2. For the owners: the tag, the draft, publishing

1. **When §1 (1) is merged,** run on your own clone:
   ```
   git fetch origin
   git log -1 --format='%h %s' origin/main
   git tag v1.2.0 origin/main
   git push origin v1.2.0
   ```
   The tag is lightweight, like `v1.1.1`. `release-stable.yml` then:
   - checks that 1.2.0 is above 1.1.1;
   - builds the installer;
   - runs the install smoke, including both updates;
   - keeps the source maps;
   - makes the draft.
2. **Rostyslav: his hours on the draft,** steps 1–4 of «Кроки для Ростислава».
3. **The notes:** the draft's first line is replaced by `docs/release-notes/1.2.0.md`.
4. **Publish:**
   `gh release edit v1.2.0 -R delorostislavbiz/kermach --draft=false --latest`
5. **The tag ruleset for `v*`** (no update, no deletion). It has been open since 1.1.1 was published.

**The way back** (`docs/stable-release.md`):
- **before publishing:** delete the draft, fix it on `main`, and tag again;
- **after publishing:** mark the release as a pre-release, and ship 1.2.1.

## 3. After the tag

Items 18–22 of `answers-04-s11.md` §3, and the reboot runs. Then 04 is closed, and 05 starts with its two spikes.
