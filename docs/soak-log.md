# Soak log (plan 03 S1)

Daily use of the `next` channel with the Effect daemon. Every real-life problem gets a line here, then a golden
scenario that is green on the legacy daemon first, then the fix. Memory of the daemon is noted once a day or more.

**The first public release is 1.1.1, not 1.1.0** (`docs/answers-03-r43.md` §1): D-014 was merged before 1.1.0 was
published. The days worked on the 1.1.0 draft count for everything but D-014; the once-lines still open are ticked on the
1.1.1 draft, to which the owner's live app moves by running its installer over the running 1.1.0.

## Checklist of a soak build

One list (`docs/answers-03-r31.md` §1, changed by `docs/answers-03-r32.md` §2 and §3). The owner of the machine does what a line says; what the journals show is
read by the executor and written under «Days». The journals: next — `%APPDATA%\Kermach-Next\logs\daemon.log` and
`main.log`; stable — `%APPDATA%\Kermach\logs\`. The pipes: next — `kermach-next-<user>`; stable — `kermach-<user>`.

### 1. At the install, before anything else: the three channel lines

- [x] (11.12, `-7` over `-5`) **Stable running** — once, not on every build (answers r32 §2). With the stable app open, install the build
      over the running Kermach-Next (`-6` over `-5`) and open a terminal in Kermach-Next.
      Look at: the tab opens; the next `daemon.log` has a new daemon that says «слушаю» on `kermach-next-<user>`;
      the stable `daemon.log` has no line of that daemon.
- [x] (08.12, on `-5`) **Stable closed.** Close the stable app and open one more terminal in Kermach-Next.
      Look at: the tab opens; it is served by the same next daemon; no new line in the stable `daemon.log` from
      these minutes, and no new daemon there.
- [x] (08.12, on `-5`) **Stable started.** Start the stable app and open a terminal in it.
      Look at: the stable `main.log` says it connected to a daemon of its own on `kermach-<user>`;
      `hooks-settings.json` of the stable folder points into the stable app
      (`TERMINALUS/app/resources/app/daemon/claude-statusline.js` on the owner's machine); nothing else in the
      stable data folder changed in the minutes Kermach-Next ran alone.

### 2. Every day

- [ ] The memory line of the next daemon in the table below: working set, private, handles, uptime, and the number
      of **live** terminals at that moment, from `list` (not "several", not "opened since"): without it two lines
      cannot be compared (answers r32 §3).
- [ ] The next `daemon.log` has no line «очередь демона: … сигналов ждут разбора — демон не успевает» (D-010).
      One such line is a finding.
- [ ] Since `-6` (D-013): every line «ключ канала записан с <N>-й попытки (<code>)» is written under «Days» (the retry
      was needed and worked); a line «не записал ключ канала … — выхожу» is a finding.
- [ ] No daemon whose journal just ends: the last lines of every daemon pid are a stop, an idle exit, a refusal to
      start or «упал: …» (`answers-03-r30-2.md` §3.1).
- [ ] Typing in a tab while at least three agents work in visible tabs feels like stable. A tab that feels laggier
      is a finding.

### 3. Once during the soak

- [ ] Real Claude tabs and real Codex tabs do a real task.
- [ ] The window is closed and opened again: the tabs are there, the agents went on working.
- [x] (09.12, on `-5`) A reboot of the machine: the tabs come back and the conversations resume.
- [ ] Sleep and wake of the machine: the tabs answer after it.
- [x] (09.12, on `-5`) An hour of cache warm on a Claude tab: no two lines «прогрев кеша, …» for the same tab closer together than
      the warm term of that tab. Two such lines are a finding.
- [x] (11.12, `-5` on the legacy daemon → `-7`) An update over a running daemon: the installer is run over the running app (installing `-5` again counts);
      the tabs return when the app is opened.
- [x] (11.12, on `-5`) Stop All.
- [ ] Stop of the daemon from the tray.
- [x] (11.12, on `-5`) A clean exit: after quitting the app `main.log` shows a clean exit and no `Kermach-Next` process is left.
- [ ] The two apps side by side (answers r32 §2), three things: (1) «stable running» of group 1, done once with the
      install of `-6` over `-5`; (2) the step of `smoke-install` on the real names, which runs on every tag;
      (3) every time a scheduler task of the owner starts the stable app with `--automation` while Kermach-Next
      runs, that moment is read in both journals — the stable daemon starts on `kermach-<user>`, the next daemon
      goes on, nothing crosses — and written under «Days». **(3) does not apply** while the scheduler task is disabled,
      and is not a condition of the verdict (`docs/answers-03-r34.md` §2 (5)). The stable app stays installed and runnable until the
      cutover verdict: it is the way back.
- [ ] A Windows notification of Kermach-Next arrives (Electron 45; report §14: never checked by a test).

### The verdict — 11.12.2026

**Accepted on 11.12.2026, on `next-v1.0.9-5` (47.9 h of one daemon), by the word of the owners** (`docs/answers-03-r37.md` §1). Two
exceptions:

- the full day on `-6` is waived, and `-6` is not installed: what it adds (D-013) is in the cutover;
- the lines of groups 1 and 3 that are not ticked above are carried over to `next-v1.0.9-7` and ticked in ordinary use. They
  gate the release 1.1.0, not the cutover.

**Since 11.12.2026 the open once-lines are ticked on the 1.1.0 draft, on the owner's live app** (`docs/answers-03-r38-39.md`
§1). `-7` lacks pull requests 5 and 6, so it is not the build that ships; the draft of `v1.1.0` is. The owner's live app
moves to the draft's `Kermach-Setup.exe` (part 2 of `plan-decision-3.md`), and two or three days of ordinary work on it are
the soak: the exact file that ships, on the stable names (`%APPDATA%\Kermach\logs\`, pipe `kermach-<user>`), with the
real data. The lines still open in group 3, ticked there:

- real Codex tabs doing a real task;
- the window closed and opened again;
- sleep and wake of the machine;
- stop of the daemon from the tray;
- a Windows notification arrives.

The daily lines of group 2 go on in the same way, read from the stable journals. Kermach-Next stays installed as the bench
for development builds; its lines are not needed any more. Then the draft is published (`docs/stable-release.md`).

What stands below was the rule until then.

### When the soak is over

The verdict is the owner's word, given when all of these hold (`answers-03-r31.md` §2): at least three days of his
normal work in the next app with real Claude and Codex tabs; every line of group 3 ticked at least once; the daily
memory lines show no growth after the first day beyond what legacy shows; no finding open below. He may extend it;
he does not shorten it.

### Where each line came from

Kept as it was written, layer by layer; the list above is what is worked from. The "1.6 times slower" of the r26
layer is the number before the scheduler fix and is corrected two layers below it.

The checklist of plan 02 §7.7 (real Claude and Codex tabs, close/reopen, reboot-resume, sleep/wake, cache warm over
an hour, update over a running daemon, Stop All, stop of the daemon from the tray, side by side with stable), and
since `docs/answers-03-s7-7.md` §3 one more line:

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

Since `docs/answers-03-r32.md` §2 and §3, the line of group 3 that read

- The two apps side by side all along: the stable app is used beside Kermach-Next on the days of the soak.

is replaced by the three things written there now: the owner works only in Kermach-Next, and the working-tree rule,
the guard and `smoke-install` on the real names cover interference. «Stable running» of group 1 is done once, not on
every build. The memory line names the number of live terminals. Since D-013 a refusal to start also reads «не
записал ключ канала … — выхожу» (exit code 1, before serving).

## Findings

| Date | What was done | What was seen | Scenario | Fix |
|---|---|---|---|---|
| 04.12.2026 | an agent was asked to start a roadmap card that lies in the Inbox | refused: «карта во „Входящих“: запускаются только карты фазы» | none needed | **not a difference**: the refusal is a rule of the roadmap plugin (`plugins/roadmap/main.js`, check of `c.phase` / `b.inbox`), the same line is in the stable app. Whether cards of the Inbox should start is a product question for a later migration (plugins) |
| 07.12.2026 | a Kermach-Next built from the branch was installed and a tab opened | «Демон терминалов не запустился: демон не ответил за 10 с». The bundled daemon carried the `package.json` of the repository inside, took itself for the stable app and went to the stable pipe and data folder. On 06.12 22:45–23:00 a stable window worked on such a daemon for 15 minutes (report §30.2) | `test/unit/bundle.test.mts` (no `package.json` in a bundle); the check of the real names in `smoke-install` is still to come (answers-03-channel §2.1 (4)) | `bf25228`: `channelOf` reads the file from the disk |
| 08.12.2026 15:32 | Kermach-Next (`next-v1.0.9-5`) was opened after its daemon had left by idle at 14:41; the stable app was being fully stopped in the same seconds | «Демон терминалов не запустился: Error: демон не принял ключ канала», no tab opens, a second start of the window gives the same. `daemon.log`, first line of the new daemon 39868: «не записал ключ канала …\Kermach-Next\daemon.key: EPERM — окна не подключатся», then «слушаю» on `kermach-next-<user>` and 906 lines «отказал клиенту window main …: чужой ключ канала» in two minutes. In the data folder: `daemon.key` of 07:58 (the key of the daemon before) and `daemon.key.39868.tmp` of 15:32 with another content. The window's «полная остановка» says «демона нет»: the daemon cannot be asked to stop either, it lives on with a key nobody can read. **How it ended, by itself:** at 15:35:53, three minutes after its start, daemon 39868 left by idle («нет ни терминалов, ни окон — выхожу»); the open window started daemon 36224 one second later, that one wrote `daemon.key` (15:35:54), refused the window once (the window had read the old key a moment before) and accepted it 120 ms later. Nobody killed anything; the person saw three minutes of a program that opens no tab. `daemon.key.39868.tmp` is left in the data folder. The channel is right (its own pipe, its own folder; the stable side is untouched) | `test/unit/infra/host-key.test.mts`, `test/domain/daemon.test.mts` (`divergence: D-013`) | **fixed in `fc94aa1` (D-013), ships in `next-v1.0.9-6`; closed when `-6` runs a full day.** The cause, measured with no daemon (`scripts/probe-key-rename.cjs`): one process reading the key in a loop, as the window does, makes 604 of 1000 renames fail with EPERM; with a retry of about 2 s all go through. The fix retries, and a daemon that still cannot write the key leaves before serving. Before the fix: `writeKey` (`daemon/next/infra/Host.ts`) writes a temporary file and renames it over `daemon.key` once; when the rename fails it logs and serves on. `daemon/daemon.js` has the same code and the same line, so legacy behaves the same: not a difference, a defect of both. Why the rename got EPERM is not established (on Windows a rename over a file that another process holds open fails so; the window was reading the key in those milliseconds). `daemon.key.39868.tmp` was removed on 09.12 at 22:10 (its pid is gone) |

## Memory of the daemon

| Date, time | Uptime | Tabs | Working set | Private | Handles | Build |
|---|---|---|---|---|---|---|
| 03.12.2026 22:17 | 9.5 h | 1 Claude tab | 87.8 MB | 84.2 MB | 264 | source tree at `9c9e051`, `KERMACH_CHANNEL=next`, `KERMACH_DAEMON_IMPL=next` |
| 08.12.2026 08:01 | 3 min | 1 Claude tab | 85.6 MB | 77.3 MB | 278 | `next-v1.0.9-5`, installed |
| 09.12.2026 13:34 | 1.3 h | several Claude tabs (16 terminals opened since 08.12 15:35, over two daemons) | 108.3 MB | 135.3 MB | 355 | `next-v1.0.9-5`, installed |
| 09.12.2026 22:09 | 9.9 h | 7 live terminals (`list`), all Claude | 113.4 MB | 204.8 MB | 393 | `next-v1.0.9-5`, installed |
| 10.12.2026 22:47 | 34.5 h | 6 live terminals (`list`), all Claude | 115.1 MB | 205.1 MB | 374 | `next-v1.0.9-5`, installed |
| 11.12.2026 12:10 | 47.9 h | 2 live terminals (`list`, at 12:45), both Claude; the window closed, the machine slept 00:53–11:46 | 81.5 MB | 144.7 MB | 298 | `next-v1.0.9-5`, installed |
| 12.12.2026 22:45 | 0.2 h | 2 terminals by the process tree of the daemon (a shell, Claude; not by `list`: the live daemon is not connected to) | 93.4 MB | 84.8 MB | 298 | **`v1.1.0` draft, installed — the first line of the stable soak** |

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
- **08.12.2026, `next-v1.0.9-5` installed at 07:57–07:58 local. The soak clock starts here.** The owner's word at
  07:59: "installed, the three steps passed". What the journals show (read only, 08:00–08:01):
  - **Stable closed — yes.** The stable app was not running at the install: at 07:54:24 its window made a full stop
    («полная остановка из окна», daemon 2732, one tab). The old next daemon 34796 ended at 07:57:25 with «остановка
    по просьбе клиента». At 07:58:53 a new next daemon 37240 says «слушаю» on `kermach-next-<user>`; its command line
    is `Programs\Kermach-Next\Kermach.exe …\resources\app\dist\daemon-next.cjs --channel next`; at 07:59:12 it
    opened a Claude tab, which worked. The stable `daemon.log` has no line between 07:54:25 and 07:59:41: with
    the stable pipe free, the next daemon did not go there.
  - **Stable started — yes.** At 07:59:41 the stable window started a daemon of its own (49868,
    `D:\TERMINALUS\app\resources\app\daemon\daemon.js`) on `kermach-<user>`. `hooks-settings.json` of the stable
    folder is of 07:59 and points at `TERMINALUS/app/resources/app`. Both pipes exist side by side.
  - **Stable running — not yet in the order of the checklist.** The install was made with the stable app stopped,
    and no tab was opened in Kermach-Next after 07:59:41. What is seen so far with both running: the two daemons and
    the two pipes live side by side. The line is ticked when a terminal is opened in Kermach-Next beside the running
    stable app; an install over the running app with stable open (group 3, "update over a running daemon") gives
    the strict form of it.
- **09.12.2026, day 2 on `next-v1.0.9-5`.** The owner's word at 13:30: "everything works, nothing is slow". Read
  from the journals at 13:34:
  - No line of D-010, no «упал», no «не записал ключ канала» since the finding of 08.12 15:32.
  - Daemon 36224 (started 08.12 15:35) has no stop line: its last line is of 09.12 01:06, and Windows restarted the
    machine at 05:21 (System log, events 1074 and 6006). **Explained by the restart, not a finding** of r30-2 §3.1.
    Daemon 18268 runs since 12:14, started by the window; the window connected at once.
  - The stable app was not open today: its last daemon left by idle on 08.12 at 22:42. So «stable running» of
    group 1 and «side by side all along» of group 3 are still not ticked.
- **09.12.2026 evening, day 2 on `-5`, read at 22:09.** No line of D-010, no «упал», no «не записал ключ канала» today;
  daemon 18268 runs since 12:14 local. The memory line of 22:09 is the first one with the number of live terminals
  (answers r32 §3): 7 Claude terminals. Private memory is 204.8 MB against 135.3 MB at 13:34; the line of 13:34
  has no number of live terminals, so the two cannot be compared yet. The next lines are.
  - **The two apps side by side, informally.** The owner worked in the stable app from 17:18 to 20:11 local (window
    34788; its daemon 17796 started by it on `kermach-<user>` at 17:18:45, a Claude tab and an agy tab in one
    project, a stop by the window at 20:11:16). In the same hours Kermach-Next opened two new terminals at 17:19:30
    and 19:20:26 on its daemon 18268 and went on warming the caches of its tabs. The stable `daemon.log` has no line
    of 18268, the next `daemon.log` none of 17796. This is not the strict form of «stable running» (an install with
    the stable app open): that is the install of `-6`.
  - **`--automation`: no such moment during the soak, and none will come as things are.** The two scheduler tasks
    that start the stable app with `--automation`: `a-51b89b9d` (every 8 hours from 07:00) is **disabled**, its last
    run is 06.12 15:00; `a-c8042108` ran once, on 24.11 at 21:00, and has no next run. The stable
    `logs\automations.log` was last written on 06.12 at 15:00. Whether to enable the first one is the owner's
    choice; nothing was changed in the scheduler.
- **10.12.2026, `next-v1.0.9-6` is published, not installed yet.** The tag is on `a9b9681`; `release-win` 48427695562 is
  green (`installer` and `repeat`); the prerelease is out since 09.12 23:16 UTC. At 22:47 local the installed bundle is
  still the one of 07.12 (672 992 bytes, without the line «ключ канала записан с …»). **The full day on `-6` starts
  with the install.**
- **10.12.2026, day 3 on `-5`, read at 22:47.** Daemon 18268 (since 09.12 12:14): no line of D-010, no «упал», no
  «не записал ключ канала», no refused client. Memory against 09.12 22:09, the first two lines that can be compared:
  private +0.3 MB, working set +1.7 MB, 19 handles fewer, with 6 live terminals instead of 7, 24.6 hours later.
- **Lines of group 3 ticked from the journals of 08.12–09.12** (`docs/answers-03-r34.md` §2):
  - **The reboot** (Windows restarted the machine on 09.12 at 05:21). After the start at 12:14 five tabs of the daemon
    that died with the machine were started again on the same conversations, each with `claude --resume <its
    conversation>`: 12:14:32 and 12:45:25 local, 12:53:53, 13:37:57, 14:05:39 (`main.log`, «запустил заново … вместо
    …»). All five worked after it. Four more tabs of that daemon have no exit line and were not started again in these
    journals; whether the owner wanted them is not known from here.
  - **The hour of cache warm.** Three Claude tabs were warmed 6, 6 and 4 times between 13:17 and 21:24 local on 09.12.
    The shortest gap between two warms of one tab is 50 minutes.
- **11.12.2026, read at 12:10.** The installed bundle is still the one of `-5`; `-6` is not installed. Daemon 18268 goes on
  (47.9 h). Four tabs were closed between 00:33 and 00:53 local and their memory went with them: private 205.1 → 144.7 MB,
  handles 374 → 298. The program was quit at 00:53:22 and `main.log` shows a clean exit («process exit 0»); the daemon
  and the holder of the tray icon stayed, as they must with two tabs alive. The line «a clean exit» waits for a quit
  with no tabs. The machine slept from 00:53:48 to 11:46:51 and the daemon outlived it; no tab was used after it yet, so
  «sleep and wake» is not ticked. In `daemon.log` of 10.12–11.12 there is no line of D-010, no «упал», no
  «не записал ключ канала».
- **11.12.2026 evening, `-5` → `-7` by hand, with the stable app open** (local time; the journals are in UTC, one hour
  less). Four lines of the checklist are ticked by it.
  - **Stop All and a clean exit.** At 18:32:49 the window did «полная остановка»: daemon 18268 with 2 tabs left in 1.3 s,
    «process exit 0». The app opened again at 18:32:54 with no tab and was quit at 18:33:04 with «process exit 0»; its
    daemon 33888 left by idle at 18:33:14. At 18:50:10 the installer found 0 processes in the program folder.
  - **The update.** `-5` was installed again (`/S`, code 0, `daemon/daemon.js` in place) and opened with
    `KERMACH_DAEMON_IMPL=legacy`: daemon 33520 is `resources\app\daemon\daemon.js --channel next`. The owner opened
    in RADIOPULS two Claude tabs and a shell, and wrote to each Claude. `2-Kermach-Next-7.exe /S /CLOSEAPP` at 18:59: the
    daemon was asked to stop and left in 1.2 s; «установлена версия» at 18:59:57; the program was started again and
    the Effect daemon 28744 (`dist/daemon-next.cjs`) says «слушаю» on `kermach-next-<user>` at 18:59:58.
  - **The tabs came back** (the owner's screenshot): Claude, Claude 2 and the shell are in the window, and the first
    Claude shows its conversation. The installer of `-7` killed the three consoles before the shutdown, so the daemon
    saw «вкладок 1» and kept one description of three: §37.4, repaired by pull request 5, not in `-7`. The window
    took the tabs from its own list, `tabs\<project>.json`.
  - **Stable running.** The stable app was open all along: its daemon 25460 listened on `kermach-<user>` from 14:29
    to 20:13, when the owner closed it. The stable `daemon.log` has no line of 33520 or 28744.
  - Still open in group 3: real Codex tabs, the window closed and opened, sleep and wake, stop of the daemon from the
    tray, a Windows notification.
- **10.12.2026, `688ff5d` does not touch the soak** (`docs/answers-03-r34.md` §2 (4)). The installer of `release-win`
  48631748063 (`688ff5d`) was unpacked beside the one of `-6` and compared file by file, 5428 files each.
  `dist/daemon-next.cjs` is **byte for byte the same**, sha256
  `8598d34b763c361067159272d84c8a71e7aa47335bd8348a95ae3fd7b5adfe1c`. Three files differ: `package.json` (the versions
  of the dev tools), `node_modules/.modules.yaml` and `node_modules/.pnpm-workspace-state-v1.json` (the version of
  pnpm and times). The installers themselves differ by 34 710 bytes in size (135 445 829 and 135 411 119); the
  contents of the three files do not explain that much, and the cause in the packing was not looked for.
- **07.12.2026, a local build of the working tree that became `bf25228`** (`pnpm dist:win` on the owner's machine, installed at
  00:51): the daemon listens on its own pipe, its journal is in the Kermach-Next folder, a tab opened. Not a soak
  build: it has no tag.
- **12.12.2026, the move to the 1.1.0 draft** (part 2 of `plan-decision-3.md`). Since 12.12 13:48 the owner had been working in
  Kermach-Next (`-7`); `D:\TERMINALUS\app` was not running. Kermach-Next was stopped by «Остановить всё» (no `Kermach.exe`
  left); task `a-c8042108` disabled; both data folders copied (`%APPDATA%\Kermach`, 17 804 files, 2 057 MB;
  `%APPDATA%\Kermach-Next`, 1 126 files, 351 MB; the copies match). **The stable data stay the data of 1.1.0:** the
  Kermach-Next folder lacks 50 of the 67 projects, Telegram, the automations, the API key and the browser profile; the
  three projects that existed only in Kermach-Next were added by hand. The draft's `Kermach-Setup.exe` (sha256
  `D7EF0516…DE17E8`, checked) installed at 22:34 into `%LOCALAPPDATA%\Programs\Kermach`; the daemon is
  `resources\app\dist\daemon-next.cjs --channel stable` (pid 31084). Checked: «Автоматизации» opened once — both tasks name
  the new path, `a-51b89b9d` stays disabled and `a-c8042108` is enabled again by the app; `hooks-settings.json` (22:34) names
  the new `claude-statusline.js`; `codex-hook.json` still named `D:/TERMINALUS/app/…` until the first Codex tab, rewritten
  at 22:38 to the new `codex-hook.js`; a Codex tab answered and its hook gave the conversation number and «закончил (hook)»;
  a Claude tab resumed its conversation and the status line works; `kermach` answers in a tab; «Перевірити оновлення» says
  the version is the latest (1.0.9 is the latest published). `daemon.log`: no «упал», no «не успевает», no key line.
  The way back is written in `plan-decision-3.md`; the copies are on the owner's machine.
- **12.12.2026, 23:50–00:12, once-lines on the 1.1.0 draft** (read from `%APPDATA%\Kermach\logs\`). **Real Codex tab:**
  a task in `RADIOPULS`; the hook gave the conversation number (22:50:48Z), state working → done (hook) at 22:51:02, the
  sound played. **Window closed and reopened:** the project window attached its three live Claude tabs. **Stop of the
  daemon from the tray:** «Остановить всё» at 23:11:45Z, daemon 31084 left in 1417 ms with 6 tabs, the app exited with
  code 0; started again at 23:12, daemon 11720, the three Claude tabs resumed their conversations (`cbbf3de0`, `c1a04d3a`,
  `0ea24568`) and the Codex tab came back. During the stop two lines of no consequence: «проекты слева: список терминалов
  не получен: канал к демону закрыт» and the roadmap plugin «программа выходит, демон не поднимается». **A Windows
  notification:** the app showed it and Windows refused it («Settings prevent the notification from being delivered»):
  notifications of `electron.app.Kermach` are turned off in the owner's Windows settings (`Enabled=0`), as on 11.12 with
  the old version; not a defect of the app. Still open: sleep/wake, and the notification once the owner turns them on.
- **13.12.2026, 00:47–00:55, the live app updated in place from the 1.1.0 draft to the 1.1.1 draft** (`v1.1.1`, `1504980`,
  `Kermach-Setup.exe` sha256 `70db1417…469d0`, checked). The installer was run over the running app: «остановка по просьбе
  клиента window update» at 23:47:15Z (daemon 11720), the new daemon 30976 at 23:52:36Z with the line of D-014
  «… процесс жил 528 мс», the Projects window 977 ms after the start, no error; `resources\app\package.json` 1.1.1. A new
  Claude tab with an agent ran a turn and its hook came (23:55:27Z). **Not checked yet: tabs coming back after the
  update** — the owner had closed every tab at 00:14–00:16, so the daemon held none when the installer stopped it. To do:
  run the same installer again with tabs open. Still open as well: sleep/wake.
