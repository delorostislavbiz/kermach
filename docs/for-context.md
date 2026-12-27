# The reference sources: `for-context`

Six repositories to read beside this one (`docs/answers-03-r37.md` §4). They lie in `for-context`, **next to** the folder of the
working copy and not inside it: inside, `pnpm`, `tsgo` and `vp` would see their files.

| Folder | Repository | Branch | Read at (26.12.2026) |
|---|---|---|---|
| `docs-effect` | https://github.com/frappe64/docs-effect | `master` | `a125036` |
| `effect` | https://github.com/Effect-TS/effect | `main` | `81616e7816` |
| `effectcn` | https://github.com/Effect-TS/effectcn | `main` | `8b7c954` |
| `tsgo` | https://github.com/Effect-TS/tsgo | `main` | `5fa15bcd` |
| `website` | https://github.com/Effect-TS/website | `main` | `b16d7301` |
| `opencode` | https://github.com/anomalyco/opencode | `dev` | `0038c6b861` (13.12.2026) |

Pulled on 15.12.2026 (`docs/answers-05-outline.md` §5.4), before S2 (`docs/answers-05-spikes.md` §5.4) and on 26.12.2026
(`docs/answers-05-new-look.md` §5): `effect` first, `tsgo` second, the others with `--ff-only`;
`opencode` stays at its commit. The lockfile bundles `effect` 4.2.2: look APIs up at the tag `effect@4.2.2` (`git fetch --tags`), not at the commit in the table.

Full clones of the default branch. The six stay siblings: `docs-effect` is built from `../website` and `../effect`.

## Where to start

- `docs-effect/LLMS.md`, then `docs-effect/generated/CATALOG.md`.
- The source and the examples: `effect/packages/effect/src`, `effect/ai-docs`.
- For the interface (Migration 05): `effectcn`.

## `opencode`: prior art for plan 04 §3.1

Its Electron desktop was removed on 13.12.2026 (`3dfd0fbe39`, OpenCode moved to a native "Rune" shell): `packages/desktop`
has 446 files at `3dfd0fbe39^` (`e63e5a4b3f`) and none at `3dfd0fbe39`. Read it at `3dfd0fbe39^`, for example
`git -C ../for-context/opencode show 3dfd0fbe39^:packages/desktop/src/main/ipc.ts`:

- `packages/desktop/src/main/ipc.ts`, `main/ipc-transport.ts`, `main/ipc-machine.ts`;
- `packages/desktop/src/renderer/ipc-client.ts`;
- `packages/desktop/src/preload/index.ts`;
- `packages/desktop/src/shared/ipc-rpc/*` (`app`, `events`, `files`, `menu`, `plugins`, `storage`, `window`).

What it shows for plan 04 §3.1: an `RpcGroup` per domain, ports bound to a `WebContents`, no terminal data over IPC, and one
async bootstrap snapshot instead of `sendSync`. Reference only: nothing is copied from it.

## Rules

- **The truth is the code of the version Kermach bundles.** `main` of `effect` holds changes that are not released. Look an API up at the
  tag: `git -C ../for-context/effect show effect@4.2.2:packages/effect/src/<file>`. When Kermach moves to another version, read at
  that version's tag.
- **Read only.** Nothing is edited there, and `docs-effect/generated` is not built again: it is read as pulled.
- Nothing in Kermach imports, builds from or links to `for-context`. It is not a dependency and not in the repository.

## Updating

When a task needs newer documentation, or a dependency is upgraded: `git -C ../for-context/<folder> pull --ff-only` for each of the six (`opencode` is read at its fixed commit, so its pull is not needed).
Write the new commits into the table above and into the report.
