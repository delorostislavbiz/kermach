# Answers to the report, sections 21–22 (plan 03, S6b, D-004) — 05.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §21–22 and `docs/daemon-core-design.md` at commit
`eb5c966`. S6b is done as asked, `core/` is free of Effect except `Schema`, `pidReady` is a `Deferred`, and the ABBA
correction of the measurements (with a same-build control) is exactly the kind of honesty these reports need.

## 1. §22.3 — the other half at the 15 s: neither (a) nor narrow (b). One limit for every closing tab: D-006

Checked: legacy `terminate()` sets `killed` and kills the tree with no limit on the exit; `core/life.ts` `listed()` counts
a closing tab as listed unless it was closed while starting. So **any** closed tab whose tree doesn't die stays in `list`
for ever and can show up again in a window, not only the `falling` case. Fix the class once:

- **D-006: a closing tab ends at a limit** — the per-tab cap the shutdown already uses (pid wait + pid check + tree kill
  + 1 s). Started on `Kill` (entering `closing`) from any stage. When it is due and the exit hasn't come: kill the tree
  once more (an attempt), close the lifetime outside the dispatcher (as D-003), send `exit` (code 0, state `exited`) to the
  windows, take the tab out of `list` and `sessions.json`, write one journal line that names the pid that may still be
  running, so the user can find it.
- An exit that comes before the limit ends the tab as now. D-003 and D-004 stay as they are; folding their timers into
  this one is allowed only if no trace moves.
- The commit order you described: first a commit without `daemon/next/` that removes the old test and its snapshot with
  the reason, then the fix with new domain tests (`divergence: D-006`) for at least `closing(running)`,
  `closing(waking)` and `closing(falling)` with a tree that doesn't die.

## 2. §21.6 (3) — answers of the long commands stay in their callbacks

Keep `read`, the `attach` snapshot and the Codex hook check answering where they do. For `attach` it's required, not
just convenient: the follower joins at one point of the write queue, so `data` after that point flows through the
interpreter. If the reply with the snapshot went through the inbox, `data` frames queued meanwhile could reach the client
**before** its snapshot, and the window would draw output on top of a screen it hasn't received yet. `read` and the hook
check gain nothing from the inbox.

- Update the design note (§3, §4): remove `SnapshotTaken` and `ReadDone` as signals; say why.
- Conditions: these callbacks run under the same defect guard as a dispatcher step (a throw → `необработанная ошибка: …`,
  the daemon goes on), and they write only to sockets, never to a tab record or the map.

## 3. The single-writer rule — make it checkable

The design rests on one writer: tab records and the map change only in a dispatcher turn. §21.2 and §22.2 show two
exceptions (late steps on the handle's record; at shutdown a fiber sends `Kill` to a tab).

- Add a guard: in test builds, a write to the map or to a tab record outside a turn writes a `ДЕФЕКТ — запись вне хода
  диспетчера: …` line, which fails tests like the life-table defect does.
- Make the shutdown `Kill` go through the inbox if no trace moves; if a trace would move, keep it and list it in the
  design note as the one allowed exception, with the reason.
- The late steps of §21.2: see §4.

## 4. §21.2 — late signals of an ended tab: keep, and pin what they can't do

Keep the behaviour (the handle holds the last record; a late step goes there). Add a domain test: for a tab that is over,
late signals (output, title, OSC 9, pid, exit, a timer) produce **no frame, no write to a process, no persist** — only
journal lines that legacy also writes. If anything visible comes out, report it.

## 5. The green "memory only" mutations — pin them through a probe service

Two mutations stay green because nothing can see them: the record not removed from the map (§21.2), and the wait of a
generation not forgotten (§21.4). For a daemon that runs for days, a slow leak is the main long-run risk, so these
should be visible to tests — without a seam in the shipped code:

- A `DaemonProbe` service: in `DaemonLive` a no-op; in `DaemonTest` it reports the sizes of the internal collections
  (tabs map, handles, per-generation waits, timers of each `FiberMap`, subscribers, clients).
- Domain tests: after 100 open/close cycles and 100 sleep/wake cycles, every size is back to its baseline. Both green
  mutations must turn red.
- S9 gets the real-process counterpart: a scripted run on the built daemon (e.g. 500 open/close, 200 sleep/wake) with the
  working set and handle count before and after.

## 6. Accepted as reported

| Item | Decision |
|---|---|
| §21.6 (1) `pidKnown` as `Deferred` for all three waiters | Accepted |
| §21.6 (2) continuations through `Next` | Accepted |
| §21.6 (4) `line` throws on a non-object line (parity) | Accepted. Making it total belongs to protocol v2 |
| §21.6 (5) `clients`, `sleepMin`, "stopping" stay cells of the program, no full `Model` | Accepted for plan 03. Write it into the design note §2 as "not built" with the reason. They fall under the single-writer guard of §3 |
| §21.4 one test body line changed because the method was removed | Accepted. Rule: a test body may change only when the API it calls is gone and the assertion stays the same, explained in the commit |
| §21.5 ABBA order and a same-build control | Accepted. The control shows a noise floor of about 3 %; S9 measures everything in ABBA with a control |
| §22.2 D-004 kills nothing more (the process is gone) | Accepted |

## 7. Still open from the last answers

- **D-005 is not in the register yet**: the two journal lines on failure paths (`answers-03-s6.md` §4, row 7). Add it
  with the next commit.

## 8. Soak tag

`next-v1.0.9-2.2` isn't pushed yet. Since S6b and D-004 are in, the owner will put it on the latest commit with green CI
(`eb5c966` or later), so the soak runs the code that will be cut over.

## 9. Order from here

D-005 in the register → the single-writer guard and the shutdown `Kill` (§3) → D-006 (§1) → the late-signal test and
the probe (§4, §5) → the life-edge ratchet → S8 → S9 (ABBA, multi-tab echo, the long cycle run) → S10 → S11.
