# Answers to the executor's note of 07.12 (CI red on the Node types; the bundled daemon in the stable channel) — 07.12.2026

From the project owner. Applies to `kermach-next` at `7197695` (`6f42977`, `bf25228`).

**Item 2 is the most serious finding of the migration so far.** An installed Kermach-Next whose daemon goes to the
stable app's pipe and data folder breaks the one rule this branch has had from the start: the stable Kermach is never
touched. The fix in `bf25228` is right. What follows makes the class of bug impossible, and checks what it already
did.

## 1. The Node types (item 1): back to `@types/node` 24

The runtime is Node 24: Electron 45 has 24.23.0 inside, and CI uses `node-version: 24`. Types of Node 26 describe APIs
Node 24 doesn't have, so the compiler would pass a call that fails at run time. The two TS2345 errors are a symptom; the
mismatch is the problem.

- **Revert:** `@types/node` goes back to `^24.19.4`, in a commit of its own. Do not touch the two wrapper files.
- **The rule:** `@types/node` follows the Node major inside the pinned Electron, and it rises only together with an
  Electron upgrade that brings a new Node major. Write the rule as a comment next to the line in `package.json`, or in
  the section on dependencies in `CONTRIBUTING`.
- **pnpm 12.26.0** stays: `golden` and `release-win` are green with it.
- **effect 4.2.1** stays, under conditions. It is bundled into the shipped daemon, and the scheduler fix leans on
  Effect internals:
  - diff `src/Scheduler.ts`, `src/Queue.ts` and `src/internal/effect.ts` between 4.2.0 and 4.2.1, and say what changed;
  - run the scheduler-sensitive checks on 4.2.1: the inbox scenario, `perf-hops.cjs`, and ABBA of
    `echo-pouring-attached` against a 4.2.0 build;
  - update `THIRD-PARTY-NOTICES.txt`, line 133: Effect 4.2.0 → 4.2.1;
  - `minimumReleaseAgeExclude: effect@4.2.1` bypasses the age guard. 4.2.1 was published 06.12 19:50 UTC and taken
    four hours later. Remove the entry once 4.2.1 is older than the limit. The next soak build is not tagged before
    that.

## 2. The channel (item 2): make it impossible, then check the damage

**Why nothing caught it.** `smoke-install` runs the installed app on an overridden pipe and data folder
(`kermach-inst-<pid>`), and the golden stand does the same. A test that overrides the names derived from the channel
cannot test the channel. And the window and the daemon each work out the channel on their own, from two copies of
`package.json` that disagreed.

### 2.1 Make it impossible: four changes, each with a test

1. **No `package.json` inside a bundle.** After `vp pack`, a test fails when `dist/daemon-next.cjs` contains the
   repository's `package.json`, for example when it finds `"packageManager"` or `"devDependencies"`. Prove the test
   red once by putting `require('../package.json')` back. Also check every other file in `dist/` the same way.
2. **The window tells the daemon its channel.** The client that starts the daemon (`daemon/client.js`,
   `ensureDaemon`) passes the channel it runs in, explicitly, as `KERMACH_CHANNEL`. The daemon's own reading of
   `package.json` stays only for a daemon started without it (by hand, or by tests). Then the two agree by
   construction. Check that the variable survives the `rundll32` start.
3. **No silent fall to stable.** `channelOf` returns stable when the file says so, which means no `channel` field: that
   is the stable app. A read that *fails* is not "stable".
   - For the daemon, a failed read with no `KERMACH_CHANNEL` means «упал» with the reason, and exit code 1, before it
     opens a pipe or writes a file.
   - The `catch { return '' }` stays only where a fallback is safe. Say where that is.
4. **`smoke-install` tests the real names.** Add a step that runs the installed app with **no** pipe or data overrides,
   which is safe on a runner, and checks:
   - the daemon listens on `kermach-next-<user>`, and its journal is in the `Kermach-Next` folder;
   - a `create` and a `write` go through the installed client: a terminal really opens;
   - **with the stable side present:** a stable data folder with marker files and, in a second run, a listener on
     `kermach-<user>`. In both runs nothing in the stable folder changes (hashes before and after), and after the run
     nothing of ours listens on the stable pipe.

These four are in force for the second half of S10 too. After the cutover the same daemon serves both channels, so
"the window tells the daemon its channel" becomes the rule for both.

### 2.2 Check what it did (read only)

**On the owner's machine.** Do this read only, and change nothing in the stable folder without the owner's word.

- **When it could have run on the stable side.** The bundled daemon of an installed next build could take the stable
  pipe and data folder whenever the stable app was closed and a Kermach-Next window started.
- **What to look for in the stable `daemon.log`:**
  - lines written by a next daemon (its «слушаю …» line names its mode and folder: the Kermach-Next install folder);
  - «канал занят» exits at the times Kermach-Next was started.
- **What to compare:** the change times of `sessions.json`, `sessions.previous.json`, the key file and
  `hooks-settings.json` in the stable folder, against those times.
- **Report:** whether the next daemon ever served on the stable pipe; whether it rotated the stable `sessions.json`;
  whether a stable window ever worked on it.

**Which published prereleases carry it.**
- Check the `daemon-next.cjs` inside the installer of `-2`, `-2.1`, `-3`, `-3.1`, `-4`, or build each tag, and look
  for the inlined `package.json`.
- Find the commit that brought it in.
- This decides which soak hours ever ran on the next daemon. Record that in `soak-log.md`.

**The affected prereleases.** The owner of the machine decides; my advice:
- edit their notes now to say "broken: the daemon takes the stable app's pipe and data folder; do not install";
- remove their installers.

Channel `next` has no updater, so nobody gets them by themselves, but the page is public.

### 2.3 The soak

`-4` is void as a soak build: on a machine with stable running it opens no terminal. The next soak build is
`next-v1.0.9-5`, tagged when all of these are in:
- `bf25228`;
- the four changes of §2.1;
- the types reverted;
- the effect checks of §1, with the exclude entry removed;
- green gates.

The soak clock starts at `-5`.

The owner's first check on `-5` is the bug itself, in both orders:
1. install it with stable **running**, and open a terminal;
2. then with stable **closed**, open a terminal;
3. then start stable: it must start its own daemon, and the stable folder must be unchanged.

Add those three lines to the soak checklist.

## 3. Order from here

1. `@types/node` back to 24, in a commit of its own, CI green.
2. §2.2: the damage check on the owner's machine, and the list of affected prereleases. Report both before anything
   else is built.
3. §2.1 (1)–(3): the bundle test, the channel from the client, no silent fall to stable.
4. §2.1 (4): `smoke-install` on the real names, with and without the stable side.
5. The effect 4.2.1 checks; `THIRD-PARTY-NOTICES`; the exclude entry removed once the age allows.
6. The soak checklist lines; `soak-log.md` updated.
7. Report §30. Ask the owner for `next-v1.0.9-5`.
