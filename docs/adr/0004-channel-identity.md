# ADR 0004 — Channel identity: `next` shares nothing with the stable app

Status: accepted (agreed with the maintainer 01.12.2026). Details: `docs/channel-next.md`.

## Context

The experimental build has to be installed on the machine where the stable app is used every day, and run beside it. A
build that shares a data folder, a daemon pipe or a notification identity with the stable app can take over its tabs,
answer its notifications or start its automations twice.

## Decision

One value, the **channel**, decides the identity. It is `next` when `KERMACH_CHANNEL=next` (a development run) or when
the staged `package.json` has `"channel": "next"` (the installer). Anything else means stable.

In `next`:

| What | Value |
|---|---|
| Data folder | `%APPDATA%\Kermach-Next` |
| Daemon pipe | `kermach-next-<user>` |
| Legacy pipe `terminalus-<user>` and the old `TERMINALUS` data folder | never used, never moved |
| Install folder, shortcuts, notification ID (AUMID), activator CLSID | its own |
| In-app update check | answers "no release", no network request |
| Task Scheduler folder `\Kermach\…` | never called, not even to read |
| Automations started by a tab event | off |

`KERMACH_DATA` and `KERMACH_PIPE` still win over the channel: tests use them.

## Why not a flag per feature

Each shared thing was found separately (the pipe, the scheduler folder, the CLSID of notifications). A list of
independent flags would let a build be half `next`. One value that every such place reads cannot be half set.

## Consequences

- The automations plugin is loaded and its window opens in `next`, but nothing runs from it. To turn automations on,
  `next` needs its own scheduler folder and a decision on who owns project automations (`<project>\.kermach\automations`
  is seen by both builds).
- The notification ID has three sources that must agree in a `next` installer: `productName` in the staged
  `package.json`, `ProductName` in the exe version info and the shortcut AUMID in the NSIS script (`make-setup.js`
  passes it). The install smoke test of `release-win`, `build/smoke-install.cjs` (step 2), asserts that the
  three agree. (An earlier text of this ADR said no test checks it: the search had looked in `test/smoke` only.)
- The build is not code-signed (as the stable release today); the SmartScreen warning is expected.
- A project folder opened in both builds is still shared: the channel separates the app, not the user's files.
