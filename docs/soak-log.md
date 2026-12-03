# Soak log (plan 03 S1)

Daily use of the `next` channel with the Effect daemon. Every real-life problem gets a line here, then a golden
scenario that is green on the legacy daemon first, then the fix. Memory of the daemon is noted once a day or more.

## Findings

| Date | What was done | What was seen | Scenario | Fix |
|---|---|---|---|---|
| — | — | none so far | — | — |

## Memory of the daemon

| Date, time | Uptime | Tabs | Working set | Private | Handles | Build |
|---|---|---|---|---|---|---|
| 03.12.2026 22:17 | 9.5 h | 1 Claude tab | 87.8 MB | 84.2 MB | 264 | source tree at `9c9e051`, `KERMACH_CHANNEL=next`, `KERMACH_DAEMON_IMPL=next` |

## Days

- **03.12.2026.** First informal day, from the source tree (before the soak build): one project, one Claude tab and a
  shell tab; window closed and opened again, resize during output, notifications, tab colour and icon. `daemon.log`
  (66 lines) and `main.log` (155 lines): no error line, no `упал:`. One tab went to sleep and woke on input.
