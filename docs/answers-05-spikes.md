# Answers to the spikes and the renderer inventory (#116–#125) — 15.12.2026

From the project owners. Applies to these documents at `a72fba9`:
- `docs/migration-05-spikes.md`;
- `docs/renderer-inventory.md`;
- the branch `m05/spike-csp-adapter` at `b376ed1`.

**Accepted as done.** Each point was checked, not taken on trust.
- **1.2.0 is published** (15.12, 14:36 UTC).
  - The pin of `v1.2.0` in `release-stable.yml` (#116) equals the published `Kermach-Setup.exe` (`sha256:aeb9244e…`).
  - Its notes name the Mac line correctly (1.0.9.1).
- **The run id is ticked** (#118).
- **`for-context` is pulled** (#119): the table matches the owners' copy (`effect` `a6b739c299`, `tsgo` `ec086cd0`).
- **The spike:**
  - the CSP passes on both windows;
  - the adapter check passes;
  - the workbench answers over MCP;
  - no devtools code is in the build.

  The `MessagePort` spike stays dropped. The claim of spikes §1.3 holds in the code: `main/sender.ts:44-45` accepts
  any file under `renderer/` as a page today.
- **The inventory is enough for the plan.** Its main fact is plain: 216 of 253 rows have no test, and nothing clicks
  through either window.

Only docs and one workflow pin landed on `main`. Nothing of 05's code did, as §6 asked.

## 1. The four questions of spikes §5

1. **The narrowed sender check: now, in its own pull request, before any 05 page.**
   - The list holds only the legacy `index.html` and `projects.html`. The two new pages are added, from the scheme only,
     in the step that brings them.
   - It is a D-entry with a test that is red first: on `main`, a main frame at `kermach-app://app/renderer/plugin-worker.js`
     gets an answer.
   - The new journal line is in the register.
   - The transcript baselines are not re-recorded. If a refusal line in them changes, that goes in `divergences.json`
     under the D-number.
2. **The experimental and unstable warnings: off for `renderer/next/`,** as `contract/tsconfig.json` does for
   `unstableApiUsage`.
   - Using `effect/ui` and `effect/rpc` is a decision the owners took knowingly. Its risk is contained by the pin and the
     setting of §3.2.
   - A comment in the `tsconfig` names this answer.
   - Every other diagnostic stays on. The two `schemaClassMissingBrand` suggestions are followed or answered with a
     reason.
3. **The lift of spikes §2.2: accepted for 05,** as the renderer side of answers §3.4.
   - It is written once, as a helper over a group, not by hand for each operation.
   - A type test proves, for every lifted operation, that the payloads are equal, and that the lifted success plus
     `{ error }` is the contract's answer.
   - It goes when errors move onto the wire.
4. **`redis`: not installed.**
   - Mark the peer optional for pnpm in `pnpm-workspace.yaml`: `packageExtensions` → `'@effect/platform-node@4'` →
     `peerDependenciesMeta: { redis: { optional: true } }`.
   - Check that the lockfile then has no `redis` and no `@redis/*`.
   - If pnpm installs it anyway, accept it as dev-only and say so in the pull request.

## 2. One fix before 05's code: the bridge's `never[]` (spikes §2.3)

`satisfies KermachBridge` (`main/preload.ts:271`) cannot catch wrong arguments on the members typed `(...a: never[])`:
`projects.list`, `projects.add`, `layout.set` and the others declared without `fields` in `BRIDGE`. This is a hole in
04's contract, and 05's adapter would be typed from it.
- **Find the cause** in `ChannelArgs` (`contract/bridge.ts:204`, used at `:216`) and fix it, so every member's
  parameters come from the contract's payload.
- **Red first:** a type test with `@ts-expect-error` on a wrong argument list for one of those members. It fails on
  `main` today, because there is no error to expect.
- **No behaviour change:** the preload's code stays as it is, and the transcripts do not move.

## 3. For the plan (the owners write it; nothing to do now)

- **Parity is tested, not looked at.**
  - Every row of the inventory gets a `Case` with a Play on the new page, named by its row id, in the step that builds
    that row. The rows are S, P, X, W, B and H, and the keys, menus and storage keys.
  - The `Test` column of the inventory fills in as screens land.
  - The flows the second driver runs in Electron (answers §4.2) are chosen from the P and W rows.
- **Lint:** `renderer/next/` comes out of the `LEGACY` pattern of `vite.config.ts` (spikes §1.4).
- **The rail keeps its live sync.** Today `kermach.rail` is read again on the `storage` event, so a change in one
  window shows in the others. The preferences main keeps (answers §3.5) keep that through main's change event.
- **The new projects page's CSP** (`worker-src 'none'`, `connect-src 'none'`) is accepted.
- **The Mac line's per-tab keys** (`kermach.cv.<sid>`, inventory §7.3) go to main the same way when the line merges
  after 05.

## 4. For the executor now

1. §1.1, the sender list, in its own pull request.
2. §2, the bridge type, in its own pull request.
3. Remove the `minimumReleaseAgeExclude` block for `@effect/tsgo` from `pnpm-workspace.yaml`, in its own pull request.
   The owners allowed it after 14.12, 13:00 UTC (`answers-04-s10.md` §4).

Nothing else of 05 until `docs/plan-migration-05.md` is on `main`. The spike branch stays as it is, never merged.

## 5. For the owners

1.2.0 is out, so the tag ruleset (`v*`) is next. Still open:
- auto-merge;
- delete `kermach-next` (`92cd838`);
- the release entries of the five broken pre-releases;
- the six reboot runs.
