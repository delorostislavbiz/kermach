# ADR 0002 — Golden tests are the gate for the daemon

Status: accepted (branch `kermach-next`), 01.12.2026.
**Changed on 29.12.2026** (`docs/plan-1.5.0.md` §6.3): in CI the scenarios and the ported checks run on the daemon of the app only.
The switch of the scenarios stays for a run by hand.

## Context

The daemon keeps the terminals of the agents alive; a mistake in it loses the work of every open tab. The legacy daemon
has no specification except its code and a set of probes written for single fixes. The new daemon must behave as the
legacy one, and "behaves the same" has to be a command that anyone can run, not an opinion.

## Decision

The legacy daemon is the reference. Three kinds of tests, all run against **both** daemons by a switch
(`GOLDEN_IMPL=legacy|next`, and `GOLDEN_RUNTIME=electron` for Electron-as-Node):

1. **Scenarios** (`test/golden/scenarios`, Vitest): a real daemon process with its own data folder and pipe, a real
   pty, a client that speaks the pipe protocol. A scenario is written and made green on the legacy daemon **first**;
   only then the behaviour is ported.
2. **Ported legacy checks** (`test/golden/ported`, `node test/golden/ported.cjs [--daemon <file>]`): selected probes of
   the private repository, not all 757 of them. They are published on the branch `daemon-checks` after local paths
   were removed.
3. **Unit tests on two sources** (`test/unit`): a pure function of the new daemon is compared with the same code cut
   out of `daemon/daemon.js` as text, on a table or a grid of inputs. A wrong port is red even if no scenario reaches it.
   (Since 29.12.2026 the answers of the legacy code are kept as data, see ADR 0005.)

A port slice is accepted only when the scenarios, the ported checks and the unit tests are green on `next`, and the
scenarios are still green on legacy.

## Rules that came out of the work

- A test is never weakened to make new code pass. If the two daemons differ, either the port is wrong or the
  difference is written down as a legacy bug with file and line.
- A new test must be seen red once (a mutation of the code or the unported state) before it counts.
- Every run uses its own `KERMACH_DATA` and `KERMACH_PIPE` and leaves no processes; leftovers are looked for by the
  command line, not by the process name.
- Timing-dependent scenarios are run several times in a row before they are committed.

## Consequences

- The tests fix the behaviour of the legacy daemon together with its oddities. A deliberate change of behaviour needs a
  change of a scenario in the same commit, and is visible in review.
- The scenarios need Windows and a real pty; they are slower than unit tests (the full set takes minutes).
- What no scenario reaches is covered only by unit tests with fakes (for example the branches of the process tree kill).
- Not covered: windows and UI, real `claude` and `codex`, plugins. Those stay with the manual soak.
