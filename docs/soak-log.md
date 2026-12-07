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

Since `docs/answers-03-r28.md` §4, one more:

- `daemon.log` has no two lines «прогрев кеша, …» for the same tab closer together than the warm term (the cache
  warm setting of that tab). Two such lines are a finding: a warm request went to Claude that should not have.

Since the scheduler fix (`docs/answers-03-r27.md` §1) the first of the two lines of r26 reads: next echoes as
legacy there (21.9 ms against 23.75 ms, report §28.5), so a tab that feels laggier than stable is a finding.

Since `docs/answers-03-channel.md` §2.3, the first check of a soak build is the channel itself, in both orders:

- Install it with the stable app **running**, and open a terminal in Kermach-Next.
- Then with the stable app **closed**, open a terminal in Kermach-Next.
- Then start the stable app: it starts a daemon of its own, and nothing in the stable data folder has changed
  (`hooks-settings.json` points into the stable app, `daemon.log` has no line from the minutes Kermach-Next ran).

Since `docs/answers-03-r30-2.md` §3.1, one more:

- `daemon.log` has no daemon that ends without a stop line or an idle line. The last lines of a daemon's pid are a
  stop («остановка по просьбе клиента …»), an idle exit («нет ни терминалов, ни …»), a refusal to start («канал
  занят другим демоном …») or «упал: …». A daemon whose lines just end is a finding (06.12 23:17:37, daemon 27464,
  is the one known case).

## Findings

| Date | What was done | What was seen | Scenario | Fix |
|---|---|---|---|---|
| 04.12.2026 | an agent was asked to start a roadmap card that lies in the Inbox | refused: «карта во „Входящих“: запускаются только карты фазы» | none needed | **not a difference**: the refusal is a rule of the roadmap plugin (`plugins/roadmap/main.js`, check of `c.phase` / `b.inbox`), the same line is in the stable app. Whether cards of the Inbox should start is a product question for a later migration (plugins) |
| 07.12.2026 | a Kermach-Next built from the branch was installed and a tab opened | «Демон терминалов не запустился: демон не ответил за 10 с». The bundled daemon carried the `package.json` of the repository inside, took itself for the stable app and went to the stable pipe and data folder. On 06.12 22:45–23:00 a stable window worked on such a daemon for 15 minutes (report §30.2) | `test/unit/bundle.test.mts` (no `package.json` in a bundle); the check of the real names in `smoke-install` is still to come (answers-03-channel §2.1 (4)) | `bf25228`: `channelOf` reads the file from the disk |

## Memory of the daemon

| Date, time | Uptime | Tabs | Working set | Private | Handles | Build |
|---|---|---|---|---|---|---|
| 03.12.2026 22:17 | 9.5 h | 1 Claude tab | 87.8 MB | 84.2 MB | 264 | source tree at `9c9e051`, `KERMACH_CHANNEL=next`, `KERMACH_DAEMON_IMPL=next` |

## Days

- **03.12.2026.** First informal day, from the source tree (before the soak build): one project, one Claude tab and a
  shell tab; window closed and opened again, resize during output, notifications, tab colour and icon. `daemon.log`
  (66 lines) and `main.log` (155 lines): no error line, no `упал:`. One tab went to sleep and woke on input.
- **04.12.2026.** The soak build `next-v1.0.9-2` is published (Effect daemon by default in channel `next`). The tag is on `5fff524` (S1 + Effect 4.2.0), pushed by the owner after green CI; from here on every memory line names the build it was taken on.
- **06.12.2026, `next-v1.0.9-3`.** Published at 14:13 on `a83d0a6` (answers r26 applied; no scheduler fix: the echo
  is 1.6 times slower than legacy with windows on tabs that pour output). Superseded the same day. Its hours do not
  count toward the soak (`docs/answers-03-r28.md` §1). How many hours it was used, and with what, was not written
  down by anyone: no memory line and no finding exist for this build.
- **06.12.2026, `next-v1.0.9-4` — the cutover soak build** (`docs/answers-03-r29.md` §1). On `e27abd5`, with the
  scheduler fix (`309baba`): the daemon is the code of `9faa627`. **The soak clock starts here:** the tag at 19:07,
  the prerelease at 19:12. This is the build that S10 of the plan names `next-v1.0.9-3`. The branch has moved on
  since by tests, documents and one statement of the daemon that tells the probe a size (nothing in the shipped
  probe): no new soak build for that.
- **06.12.2026, `next-v1.0.9-3.1` — not used.** The same commit carries `-4`. The tag was pushed at 21:13 and its
  prerelease is out since 21:18 (the release run is green): the owner of the machine ran the command asked for by
  `docs/answers-03-r28.md` §1 before the answer r29, which says not to push it, was read. It is the same installer
  as `-4`. Whether the tag and the prerelease stay is a question of report §30. Between 21:15 and the change asked
  for by r29 the notes of `-3` said "superseded by `-3.1`".
- **07.12.2026: `-2`, `-2.1`, `-3`, `-3.1` and `-4` are void as soak builds** (`docs/answers-03-channel.md` §2.3,
  report §30.2). The installer of each carries a `dist/daemon-next.cjs` with the `package.json` of the repository
  inside; its daemon goes to the stable pipe and data folder. On a machine with the stable app running it opens no
  terminal; with the stable app closed it serves on the stable side. **No installed prerelease ever ran the next
  daemon in its own channel.** The hours on the next daemon that exist are from the source tree with
  `KERMACH_CHANNEL=next` in the environment (03.12–04.12, the memory line of 03.12 22:17). The soak clock of 06.12
  19:07 is void. **The soak clock starts at `next-v1.0.9-5`**, which is tagged when `bf25228`, the four changes of
  answers-03-channel §2.1, the reverted types and the effect 4.2.1 checks are in, with the exclude entry removed and
  green gates.
- **07.12.2026, the owner's part before `-5`** (`docs/answers-03-r30-3.md` §4, report §31). The five prereleases
  `-2`, `-2.1`, `-3`, `-3.1`, `-4` have no installer and their notes say "broken: … do not install" (read at 22:41
  local). The stable app was started once at 22:41:47: its own daemon (pid 2732, started by the stable window)
  listens on `kermach-<user>`, and `hooks-settings.json` of 22:41 points at
  `D:/TERMINALUS/app/resources/app/daemon/claude-statusline.js`. Daemon 27464 of 06.12 23:17:37 was ended by the
  owner himself (his answer of 07.12 22:37): explained, not a finding.
- **07.12.2026, `next-v1.0.9-5` — the soak build.** The tag is on `04ff03e`, pushed by the owner of the machine at
  21:50 UTC; `release-win` 47927377693 is green (`installer` and `repeat`), the prerelease is out since 21:57 UTC
  with `Kermach-Next-Setup.exe` (135 441 361 bytes). The daemon is the code of `f7f0d28`; everything after it is
  documents. **Not installed yet: the soak clock starts with the install**, and the three channel lines
  (stable running, stable closed, stable started) are written here before anything else.
- **07.12.2026, a local build of the working tree that became `bf25228`** (`pnpm dist:win` on the owner's machine, installed at
  00:51): the daemon listens on its own pipe, its journal is in the Kermach-Next folder, a tab opened. Not a soak
  build: it has no tag.
