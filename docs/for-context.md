# The reference sources: `for-context`

Five repositories to read beside this one (`docs/answers-03-r37.md` §4). They lie in `for-context`, **next to** the folder of the
working copy and not inside it: inside, `pnpm`, `tsgo` and `vp` would see their files.

| Folder | Repository | Branch | Read at (11.12.2026) |
|---|---|---|---|
| `docs-effect` | https://github.com/frappe64/docs-effect | `master` | `be82ff0` |
| `effect` | https://github.com/Effect-TS/effect | `main` | `7e44af16a1` |
| `effectcn` | https://github.com/Effect-TS/effectcn | `main` | `d5a89ca` |
| `tsgo` | https://github.com/Effect-TS/tsgo | `main` | `99d3616e` |
| `website` | https://github.com/Effect-TS/website | `main` | `9e7f3901` |

Full clones of the default branch. The five stay siblings: `docs-effect` is built from `../website` and `../effect`.

## Where to start

- `docs-effect/LLMS.md`, then `docs-effect/generated/CATALOG.md`.
- The source and the examples: `effect/packages/effect/src`, `effect/ai-docs`.
- For the interface (Migration 05): `effectcn`.

## Rules

- **The truth is the code of the version Kermach bundles.** `main` of `effect` holds changes that are not released. Look an API up at the
  tag: `git -C ../for-context/effect show effect@4.2.1:packages/effect/src/<file>`. When Kermach moves to another version, read at
  that version's tag.
- **Read only.** Nothing is edited there, and `docs-effect/generated` is not built again: it is read as pulled.
- Nothing in Kermach imports, builds from or links to `for-context`. It is not a dependency and not in the repository.

## Updating

When a task needs newer documentation, or a dependency is upgraded: `git -C ../for-context/<folder> pull --ff-only` for each of the five.
Write the new commits into the table above and into the report.
