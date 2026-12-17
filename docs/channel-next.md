# Channel `next` (plan §5.3)

The experimental build runs beside the stable app and shares nothing with it.

| | stable | next |
|---|---|---|
| How it is selected | default | see «How a process learns its channel» below (D-012) |
| Data dir | `%APPDATA%\Kermach` | `%APPDATA%\Kermach-Next` |
| Daemon pipe | `kermach-<user>` | `kermach-next-<user>` |
| Legacy pipe `terminalus-<user>` | used as fallback | never used |
| Old `TERMINALUS` data dir | taken over and moved | ignored |
| In-app update check | on | answers "no release", no network request |
| Task Scheduler (`\Kermach\…`) | read and written | never called, not even to read |
| Automations started by a tab event | on | off |
| Notification ID | `electron.app.Kermach` | `electron.app.<productName>` — staging must set `productName` to `Kermach-Next` |
| Notification activator CLSID | `{602C9370-…}` | `{DD7D7231-…}` |

Anything other than `next` means stable. `KERMACH_DATA` and `KERMACH_PIPE` still win over the channel (tests).

## How a process learns its channel (D-012)

`channelOf` in `daemon/platform.js`, asked once in `daemon/protocol.js`; the register entry is D-012.

1. **The command line of a daemon.** The starter (`daemon/client.js` `daemonArgs`) passes `--channel next` or
   `--channel stable`; never the environment, which the daemon gives to every tab. An unknown word is an error.
2. **In a source tree only: `KERMACH_CHANNEL`.** `next` is next; any other value is stable. An installed app never
   reads the variable: nothing in the environment of the user or of a tab may send it to the other app's pipe and
   folder.
3. **The field `channel` of its own `package.json`**, read from the disk (the installer staging writes `next`). A
   file without the field is the stable app.

The sign of an installed app: its code lies under `resources\app\` (`isInstalled`). In an installed app the command
line and the file must agree.

**A failed read is fatal.** A `package.json` that cannot be read or parsed is an error, not "stable": the window
shows «Kermach cannot start: cannot read package.json: …. Reinstall the app.» and quits; the next daemon writes
«упал: cannot read package.json: …» and leaves with code 1 before any pipe is opened and any file of the data folder
is written. So do a disagreement of argument and file in an installed app, and an unknown word.

**The working-tree rule** (`unnamedStable`, `assertChannelNamed`; D-012 (4)). A working tree of this branch has no
field `channel`, so by the order above it would be the stable app, with the stable pipe and data folder. It is not
allowed to become that by itself: a process of a working tree refuses unless the channel is named in words —
`KERMACH_CHANNEL` is `next` or `stable`, or a daemon's command line carries `--channel` — or it is given **both**
`KERMACH_PIPE` and `KERMACH_DATA`. It writes «из рабочего дерева канал не задан: KERMACH_CHANNEL=next или stable»
and leaves with code 1. Not affected: an installed app, and a tree whose `package.json` names `next`.

Why: from 04.12 to 07.12 the bundled daemon of every prerelease read a `package.json` that the bundler had put
inside it, took itself for the stable app and went to the stable pipe and data folder (report §30.2). A silent
"stable" is the one answer that is never safe. The tests are named in the register.

## Automations

Two gates, because two things are shared between builds of one Windows user:

- the Task Scheduler folder `\Kermach\<id>` — `schtasks()` in `plugins/automations/schedule.js` returns code -1 in `next`;
  the plugin treats it as "the scheduler did not answer" and skips its sync;
- project automations in `<project>\.kermach\automations` — both builds see them when the same project is open, so the
  same tab event would start one automation twice. `main/main.js` does not attach `plugins/automations/events` in `next`.

The plugin itself is still loaded and its window opens; nothing runs from it in `next`. This differs from the first
proposal ("plugin not registered"): two one-line gates turned out to be enough and leave the windows untouched.
To turn automations back on, give `next` its own scheduler folder and decide who owns project automations.

## Notifications

Electron writes `HKCU\Software\Classes\CLSID\{…}\LocalServer32` with the exe path. With one CLSID for both builds, a click
on a stable notification would go to whichever build started last, so `next` has its own (`main/notify.js`, `clsidOf`).
The notification ID has three sources that must agree in a `next` installer: `productName` in the staged `package.json`
(`app.getName()`), `ProductName` in the exe version info (`build/stage.mts`), and the shortcut AUMID in `kermach-setup.nsi`.
The first is covered by code; the other two are Phase 2 work and are asserted in the install smoke test.

## Updater

`main/update.js` `check()` returns `{ state: 'none' }` in `next`. The settings window then shows its existing
"no release for this system" text. A dedicated "updates come as GitHub pre-releases" text is not added: it needs new
strings in four languages in `renderer/`.

## Known and left as is

- Uninstall record: `Publisher` stays `Kermach` for both builds. `update.installLocations()` and `notify.whoOwns()` find
  a build's own install folder by it; the record name (`Kermach` / `Kermach-Next`) keeps the two apart.
- The installer reads the UI language from `%APPDATA%\Kermach\settings.json` (hardcoded in `kermach-setup.nsi`) — Phase 2
  makes it follow `NAME`.

## Where

- `daemon/platform.js` — `channelOf`, `isInstalled`, `unnamedStable`, `assertChannelNamed`, `appName`, `pipeName`,
  `pickDataDir({ channel })`
- `daemon/channel-arg.js` — the `--channel` of a daemon's command line; `daemon/client.js` `daemonArgs` — the starter
- `daemon/protocol.js` — `CHANNEL`, pipe name, no legacy pipe
- `main/update.js` — `check()`
- `main/notify.js` — `clsidOf`
- `main/main.js` — automation events not attached
- `plugins/automations/schedule.js` — `schtasks()`

## Checks

- `test/unit/channel.test.mts` — names, data dir, real `protocol.js` in both channels, scheduler gate, CLSID
- `test/smoke/run-update.cjs` — updater in both channels, inside Electron, offline
- `test/smoke/run.cjs` — the whole app; with `--channel=next` in channel next, and it asserts that automation events are
  not attached. The run fails when the app was not in the channel asked for, and when `KERMACH_CHANNEL` is set: the
  shared guard takes that variable out of the app's environment (`guard.scrub`), so it would not reach the app

## Which daemon starts (ADR 0005)

The app has one daemon in every channel, the Effect daemon (`dist/daemon-next.cjs`). The variable `KERMACH_DAEMON_IMPL`
of the builds up to `next-v1.0.9-6` is gone and changes nothing. Without the bundle no daemon starts, and the window
says which file is missing; in a working tree `pnpm run build:daemon` makes it. The rule is in `daemon/client.js`
(`daemonEntry`), unit-tested in `test/unit/daemon-entry.test.mts`; the install smoke test also updates a build whose
legacy daemon is running.
