# ADR 0001 — pnpm (hoisted), Vite+ and TypeScript 7

Status: accepted (branch `kermach-next`), 01.12.2026.

## Context

The app had npm, no type check, no linter and no test runner. The daemon is to be rewritten, and a rewrite needs a type
check and tests that run on every push. The app is packed by its own script (`build/`), which copies `node_modules` into
the installer as plain folders and files.

## Decision

- **pnpm 11** with `nodeLinker: hoisted` (`pnpm-workspace.yaml`; pnpm 11 reads its settings there, not from `.npmrc`).
  `allowBuilds` names the only two packages that may run install scripts: `electron` and `node-pty`.
- **Vite+ 1.x** (`vite-plus`) as one tool for the linter and formatter (`vp check`), the tests (`vp test`, Vitest) and
  the bundle of the new daemon (`vp pack`, tsdown).
- **TypeScript 7** (`typescript@^7`) for the type check: `scripts/typecheck.cjs` runs it per folder. `daemon/` and
  `daemon/next` must have 0 errors; `main` and `bin` are a recorded baseline that is not enforced.
- Node 24 for development and CI. The app itself runs on the Node of Electron 45.6.1 (44.5.1 when this was written), which is pinned exactly.

## Why hoisted

The default layout of pnpm is symlinks into a store. The installer staging copies `node_modules` as files, and native
modules (`node-pty`) are looked up by plain paths. Hoisted gives the flat layout npm gave, so the staging and the app
did not have to change. The check "real files, no symlinks" runs in CI on every build, not once: a change of the
setting must fail the build, not the installed app.

## Consequences

- A dependency can be imported without being declared (the price of hoisting); nothing in the checks looks for it.
- Vite+ and TypeScript 7 are young. If a tool needs the old TypeScript JS API, `@typescript/typescript6` is added beside
  it; so far it was not needed.
- pnpm 12 (the Rust CLI) is not taken without a separate trial.
- The old JavaScript of `daemon/` is checked through `allowJs` and `checkJs`; errors in files pulled in from other
  folders are counted but do not fail the check.
