# Divergence register

Every place where this branch behaves differently from the frozen `main` on purpose (plan 03 §1.2, §3.2): a fix of a
legacy bug or an intended change of behaviour. A change that is not listed here is a regression. The scenario or check
that covers an entry carries the mark `divergence: <id>`.

| Id | Date | What differs from legacy | Why | Covered by | Commit |
|---|---|---|---|---|---|
| D-001 | 03.12.2026 | `renderer/theme.js`: the one-time copy of `localStorage` keys `terminalus.*` → `kermach.*` collects the old keys first and then copies them. Legacy called `setItem` while walking `localStorage.key(i)`. | An insert changes the order of the keys, so legacy skipped some and set the mark `kermach.moved` anyway: after the rename a part of the window settings did not move. In a hidden window 111 of 300 random key sets lost a key. It also made the ported check `t1315-moved` red about once in six runs. | `test/smoke/theme-moved.cjs` (red on the legacy loop, green after the fix; runs in `pnpm run test:smoke`); the ported check `t1315-moved` | `migration-03: S0 D-001` |

## Candidates (not changed, recorded so that they are not forgotten)

- **The number of the Codex conversation from the rollout journals** (`core/codex-rollout.ts`, legacy `codexRollout`):
  the journals are read in the same turn as the OSC 9 that ends the turn, through `look`. Moving the reading into an
  asynchronous file adapter would set the number one turn later than the state — a visible change with no benefit
  for the user now (`docs/answers-03-s7.md` §1). Kept as legacy does it.

## What is not a divergence

- The lenient reading of commands, the answers to wrong commands and the texts of errors are the legacy behaviour,
  recorded in `test/golden/transcripts/crooked.json` and `crooked-create.json`.
- The internal order in which the next daemon applies signals (one queue, ADR 0003) is not visible to a client in any
  test; it is described in the ADR, not here.
