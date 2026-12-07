# Answers to the report, section 30 so far (the channel: questions A and B; the isolation of the tests) — 07.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §30.1–30.4 at `5e4e5ec`.

§30.2 is the forensic work this needed: read only, every claim tied to a log line or a file time, and one expectation of
mine corrected (the «слушаю» line names the working folder, not the install folder). It confirms two incidents, not
one:

1. **A next daemon served the stable window.** For 15 minutes on 06.12 (22:45–23:00), the stable app worked on a next
   daemon: four Claude tabs in the owner's project.
2. **Test runs stopped the daemon the owner works in.** The comment of `assertIsolated` says a run did it three times
   on 06.12. One of those was 23:00:11, and the four tabs died with it.

The second is as serious as the first. The executor works on the same machine as the owner's live agents, and the tests
must never be able to reach them.

## 1. For the owner of the machine, now

- **The five prereleases.** `-2`, `-2.1`, `-3`, `-3.1`, `-4`: edit the notes to say "broken: the daemon takes the stable
  app's pipe and data folder; do not install", and remove the installers. §30.2 proves all five carry the defect. This
  also settles the question of `-3.1`: it is one of the five.
- **The two files a next daemon left in the stable folder.** Start the stable app once. Its daemon rewrites
  `daemon.key` and `hooks-settings.json` at its start. Then the executor checks, read only, that `hooks-settings.json`
  points at the stable install, not at `Programs/Kermach-Next`.
- **The tabs that died.** Their Claude conversations are on the disk and can be resumed. The executor lists, read only,
  the conversation ids of the tabs that died at each stop of 06.12, from the stable `main.log` and the transcripts, so
  the owner can `claude --resume` them.
- **User-level settings were not changed.** I checked `infra/HookFiles.ts`: the daemon only *reads* `~/.claude/settings.json`
  (`crossSessionInbound`) and `~/.codex` (trust goes by `-c` flags). So no residue is expected there.

## 2. The isolation of the tests (§30.4, "what else belongs to §30"): a full account, then a guard on every entry point

`assertIsolated` (`7197695`, `0b0845a`) is the right shape: it fails closed, before any connection, and requires the
`kermach-golden-*` pipe. Three things are still needed.

1. **The account in §30.x.**
   - Which commit lost the isolation lines of `harness.ts`.
   - Every run since then that reached a real pipe. For each stop: which daemon (stable or next), what was running in it,
     and which run caused it. The stable `daemon.log` shows the stops and the client names.
2. **One guard for every entry point.** Every test and script that starts a daemon or connects to a pipe goes through
   one shared guard module. That is: the golden harness, `test/smoke`, the ported checks, `perf-abba`, `perf-hops`,
   `perf-start`, `warm-race`, `mutate.cjs` (it runs the suites), and `smoke-install` (except its new real-names step on
   the runner, §5).
   - A unit test proves the guard refuses an unset pipe, `kermach-<user>`, `kermach-next-<user>` and the real
     `%APPDATA%` folders.
3. **A test stops only what it started.** It stops by the pid it spawned, or by a pipe it created itself. It never
   sends `shutdown` or `kill` to a pipe it did not create.

**Until 2 and 3 are in, no full run on the owner's machine.** Single unit files that start no daemon are fine.

## 3. Question A (the channel to the daemon, without reaching the tabs): option 1's first half, plus option 2

- **An installed app takes its channel from its own `package.json` only.** The window, the CLI and any other installed
  entry point ignore `KERMACH_CHANNEL`, as they already ignore `KERMACH_DAEMON_ENTRY`. A source tree keeps today's
  rule: the variable wins.
- **The starter passes the channel to the next daemon on its command line** (for example `--channel next`), not in the
  environment.
  - So nothing new reaches the tabs, and the frozen contract "Tab environment" is untouched.
  - `rundll32` carries one argument string; that is enough.
- **The next daemon decides in this order:**
  1. the argument;
  2. in a source tree only, `KERMACH_CHANNEL`;
  3. its own `package.json`, read from the disk.

  If the argument and the file are both there and disagree, that is «упал» before any pipe or file. This check would
  have caught `-2`…`-4` at the first start.
- **The legacy daemon file stays as it is.** It reads its `package.json` from the disk, it is not bundled, and it was
  never affected. It ignores the argument.

**Why not option 1 alone.** The variable would sit in every tab of both channels. The source-tree builds the owner and
the executor start from those tabs honour it. A dev build started from a stable tab would then be pinned to stable: the
same class of defect, next to the owner's live daemon. §30.2 shows what that costs.

**Why not option 3.** It changes a frozen contract that the legacy file cannot follow.

**One thing to find first:** what started a daemon every 30 s on the stable pipe from 00:41 to 00:48, with no window
line. Every component that can start a daemon (the window, the CLI in `bin/`, the tray, anything else) must go through
the one starter and pass the argument. If one of them works out its own channel, it is in scope.

## 4. Question B (a channel that cannot be read): your reading, confirmed

- **`channelOf` throws on a failed read, for every caller.** A missing `channel` field is still stable: that is the
  stable app. A file that cannot be read or parsed is an error. The unit case "is stable when package.json cannot be
  read" becomes "throws".
- **The window** shows the error ("cannot read package.json: …; reinstall") and quits.
- **The daemon** writes «упал: …» to stderr, and also to the journal of `KERMACH_DATA` when that is given (tests), and
  exits with code 1, before any pipe or file. A daemon started by the window always gets the argument (§3), so it never
  reaches this branch. The branch is for hand and test starts, where stderr is read.
- **Register it as one D-entry, with tests.** Three things against legacy: a failed read is fatal, an installed app
  ignores `KERMACH_CHANNEL`, and the daemon takes the argument.

## 5. The rest of §2.1 and §1 of the channel answers

- **`smoke-install` on the real names** (§2.1 (4)), as written. Its step without overrides is the one place that runs on
  the real names: on the runner, after the guard of §2 is in.
- **Effect 4.2.1: reading instead of long runs.**
  - Your diff shows that `Queue.ts` is identical, the Node branch of `Scheduler.ts` is untouched, and `internal/effect.ts`
    changed only by an export.
  - Finish it with one command: the list of every file under `effect/src` that changed between 4.2.0 and 4.2.1.
  - If nothing the bundle uses changed beyond these three, the scheduler-sensitive long runs are **not** needed. The
    normal suite on 4.2.1 is enough, and it already includes the inbox scenario. That spares the owner's machine.
  - If something on the path did change, run them.
- **The exclude entry** goes after 07.12 19:50 UTC, as you wrote. `-5` is not asked for before that.

## 6. Order from here

1. Now, the owner of the machine: the five prereleases marked broken and their installers removed; the stable app
   started once.
2. Read only: `hooks-settings.json` checked; the conversation ids of the dead tabs listed.
3. §2: the isolation account, the shared guard on every entry point, "stop only what you started". No full run on the
   owner's machine before this.
4. The 30-second starter of 00:41–00:48, found.
5. §3 and §4: the channel argument, an installed app ignoring the variable, the agreement check, `channelOf` throwing;
   one D-entry.
6. §5: `smoke-install` on the real names; the full `effect/src` diff list; the exclude entry removed after its age.
7. Report §30 complete (the Ukrainian copy once, at the end). Then ask for `next-v1.0.9-5`. The owner's first check is
   the three lines of the soak checklist.
