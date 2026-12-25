# ADR 0009 — The renderer: Effect UI, one adapter, a setting per window, and the workbench

Status: **Accepted by the owners, 24.12.2026** (proposed 23.12.2026), in Migration 05 (the step S11 of
`docs/plan-migration-05.md` §5). The decisions recorded here are the owners' answers of the files named below. In both
channels both windows are on the new pages; the legacy pages, the way back of 1.3.0, were removed in S10. Details:
`docs/plan-migration-05.md` (the plan),
`docs/renderer-design.md` (the design), `docs/answers-05-*.md`, `docs/migration-05-report.md`.

## Context

After Migration 04 main was TypeScript with a typed IPC contract (ADR 0007), and the renderer was still the legacy
JavaScript, about 8,100 lines (plan §0.1): pages that read `window.kermach` themselves, build the DOM by hand and keep state
in closures, the DOM and `localStorage` (`docs/architecture.md` §6). Of the 253 rows of `docs/renderer-inventory.md`, 216
had no test, and no test clicked through either window (plan §0.1).

The choice of Effect UI is inherited from `docs/plan-migration-04.md` §0.3 and §8. Its reason is one library from the
daemon to the page: «the reason for Effect UI is one library from the daemon to the page» (the owners, 24.12.2026: their
message; no file in `docs/` holds it). There is no written comparison with other UI frameworks;
`docs/fraemwork-discuss.md` is a discussion, not a decision.

## Decision

Here and below, a § with no file name is a section of `docs/answers-05-outline.md`.

### Effect UI, for the app's own two windows

- The project window and the projects window are rebuilt in `renderer/next/` on Effect UI (`effect/ui`), with the same look
  and the same behaviour. «Same look, same behaviour. Not a redesign.» (`docs/answers-05-outline.md` §3.1).
- The preview risk is accepted: «Using `effect/ui` and `effect/rpc` is a decision the owners took knowingly. Its risk is
  contained by the pin and the setting of §3.2.» (`docs/answers-05-spikes.md` §1.2).
- The plugins' own windows are not rebuilt in 05: «**The plugins' own windows are not in 05.**»
  (`docs/answers-05-outline.md` §3.1).
- The look is today's CSS and theme variables: «**No Tailwind.**» (§3.8). The build is Vite through Vite+, into
  `renderer/dist/`, served from `kermach-app://app` (§3.7).

### One adapter over today's IPC

- `renderer/next/src/adapter/` is the only reader of `window.kermach`: «**The adapter is the only reader of
  `window.kermach`.**» (§3.4). It is typed from the `RpcGroup`s of `contract/`, as ADR 0007 expected.
- The transport is not changed: «**The renderer adapter is a `UiRpc` client over `window.kermach`:**» (§3.3).
- The wire keeps the error shape of 1.2.0 through 05. The adapter moves the errors inside the success unions onto the error
  channel with one helper and its type test (§3.4; `docs/answers-05-spikes.md` §1.3).
- A read is retried on a short schedule; `create`, `close` and `write` are never retried (§3.4).
- Main owns the data. The four preferences of the shell move from the page's `localStorage` to main: «**Main keeps these
  four for the new pages,**» (§3.5). One async first read comes before a page mounts, and `renderer/next/` makes no
  `sendSync` (§3.6; `test/unit/renderer-adapter-only.test.mts` holds it, with no exception).

### A setting per window

This was the way from the legacy pages to the new ones. Since S10 there is one page per window, and the setting and the
switch do nothing (D-069).

- A window loads the legacy page or the new one, never a mix (§3.2). The setting is `pages` in `settings.json`, with a value
  per window; the switch `--pages` of a launch comes first, then the setting, then the default of the channel
  (`docs/renderer-design.md` §4; `main/pages.ts`). It is `pages` and not `ui`, because `ui` is already the interface theme
  (the design note, departure 1).
- The channel `next` goes first; stable stays on the legacy page until that window's parity (§3.2). The stable flip also
  waits for the A/B within the limit, the memory hour, Rostyslav's answer to the parity list and the use of the `next-v*`
  build (plan §5, S9; `docs/answers-05-s9.md` §5.6).
- No environment variable selects the page: it would reach every tab and agent (plan §1 (4)).
- There is no control in the interface: «**No control in the interface,** unless Rostyslav asks for one.» (§3.2).
- The stable flip of both windows is one release: «Prepare the stable flip as a draft PR, both windows in one release»
  (the owners, 23.12.2026: their message; no file in `docs/` holds it).

### The terminal stays an island

xterm lives outside the UI's model: terminal bytes never enter it, `term:data` is split by terminal once in the adapter,
there is no fixed batching delay, and hidden tabs keep streaming (§3.9). The plugin host is v1, exactly (ADR 0008; §3.10).

### The workbench

`pnpm run workbench` serves the screens in a browser over a fake bridge and fixture data, with Effect UI's devtools and an
MCP server for the executor's own session. It is development only: not in the Electron window, never in a build
(plan §2.10; `docs/renderer-design.md` §8.3).

## Why not

- **Mount new parts into a region of the legacy page:** «the tab state would live in two places»
  (`docs/answers-05-outline.md` §3.2).
- **A `MessagePort` transport:** `effect/rpc` ships none; it «would mean writing a protocol by hand», would repeat the
  sender check for every port, and «would have to be simpler than a client of a few dozen lines that already works»
  (§3.3).
- **Keep all of the shell's state in `localStorage` and fix D-021 in 05:** «It keeps the cut-off risk for the shell and
  costs more.» (§3.5).
- **Errors on the wire in 05:** the legacy page reads the same channels until it goes (§3.4).
- **A redesign:** the goal is parity (§3.1).
- **The workbench inside Electron:** only if the owners decide it; it would need source-tree runs, a wider sender check and
  its own tests (plan §8).

## Consequences

- Until S10 removed the legacy pages, the app carried two renderers, so a change of a window's behaviour concerned both, and
  the checks that click a window ran against both (§4.2). Every accepted difference is a row of
  `docs/divergence-register.md` with a test that was red first (plan §1).
- Parity is held by the second driver (the transcript sessions clicked through on the new pages), the twins of the window
  checks and the tests named after the inventory rows (plan §3).
- `effect` is pinned; `effect/ui` is a preview, and an upgrade is asked for.
- CSS that lived in JavaScript was copied to the new pages word for word, with an equality test until the legacy pages went.
- Both legacy pages go in one release, after the stable flip is published: «S10 removes both legacy pages in one
  release.» (the owners, 24.12.2026; plan §5, S10). Errors move onto the wire, and the lift goes, after 05.
- A stable flip is measured once on the build that ships: only a row more than 50 % worse than the legacy page stops it
  (`docs/answers-05-s9.md` §3).
