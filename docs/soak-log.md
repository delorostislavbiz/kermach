# Soak log (plan 03 S1)

Daily use of the `next` channel with the Effect daemon. Every real-life problem gets a line here, then a golden
scenario that is green on the legacy daemon first, then the fix. Memory of the daemon is noted once a day or more.

## Checklist of a soak build

The checklist of plan 02 §7.7, and since `docs/answers-03-s7-7.md` §3 one more line:

- After quitting the app: `main.log` shows a clean exit and no `Kermach-Next` process is left.

Since `docs/answers-03-r26.md` §2 and §3, two more:

- Type in a tab while at least three agents work in visible tabs, side by side with stable, and write down here if
  one feels laggier. The probe says next echoes 1.6 times slower there (36 ms against 23 ms, report §27.4) at a load
  far above what an agent prints; this line is what tells how much of it a person feels.
- `daemon.log` has no line «очередь демона: … сигналов ждут разбора — демон не успевает» (D-010). One such line is a
  finding: the daemon fell behind its terminals.

## Findings

| Date | What was done | What was seen | Scenario | Fix |
|---|---|---|---|---|
| 04.12.2026 | an agent was asked to start a roadmap card that lies in the Inbox | refused: «карта во „Входящих“: запускаются только карты фазы» | none needed | **not a difference**: the refusal is a rule of the roadmap plugin (`plugins/roadmap/main.js`, check of `c.phase` / `b.inbox`), the same line is in the stable app. Whether cards of the Inbox should start is a product question for a later migration (plugins) |

## Memory of the daemon

| Date, time | Uptime | Tabs | Working set | Private | Handles | Build |
|---|---|---|---|---|---|---|
| 03.12.2026 22:17 | 9.5 h | 1 Claude tab | 87.8 MB | 84.2 MB | 264 | source tree at `9c9e051`, `KERMACH_CHANNEL=next`, `KERMACH_DAEMON_IMPL=next` |

## Days

- **03.12.2026.** First informal day, from the source tree (before the soak build): one project, one Claude tab and a
  shell tab; window closed and opened again, resize during output, notifications, tab colour and icon. `daemon.log`
  (66 lines) and `main.log` (155 lines): no error line, no `упал:`. One tab went to sleep and woke on input.
- **04.12.2026.** The soak build `next-v1.0.9-2` is published (Effect daemon by default in channel `next`). The tag is on `5fff524` (S1 + Effect 4.2.0), pushed by the owner after green CI; from here on every memory line names the build it was taken on.
