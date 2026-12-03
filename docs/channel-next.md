# Channel `next` (plan §5.3)

The experimental build runs beside the stable app and shares nothing with it.

| | stable | next |
|---|---|---|
| How it is selected | default | `KERMACH_CHANNEL=next` (dev run) or `"channel": "next"` in `package.json` (installer staging) |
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
(`app.getName()`), `ProductName` in the exe version info (`make-exe.js`), and the shortcut AUMID in `kermach-setup.nsi`.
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

- `daemon/platform.js` — `channelOf`, `appName`, `pipeName`, `pickDataDir({ channel })`
- `daemon/protocol.js` — `CHANNEL`, pipe name, no legacy pipe
- `main/update.js` — `check()`
- `main/notify.js` — `clsidOf`
- `main/main.js` — automation events not attached
- `plugins/automations/schedule.js` — `schtasks()`

## Checks

- `test/unit/channel.test.mts` — names, data dir, real `protocol.js` in both channels, scheduler gate, CLSID
- `test/smoke/run-update.cjs` — updater in both channels, inside Electron, offline
- `test/smoke/run.cjs` — the whole app; with `KERMACH_CHANNEL=next` also asserts that automation events are not attached

## Which daemon starts (plan 03 S1)

In channel `next` the app starts the Effect daemon (`dist/daemon-next.cjs`) by default. The user variable
`KERMACH_DAEMON_IMPL=legacy` switches back to `daemon/daemon.js`; a build without the bundle starts the legacy daemon.
In the stable channel nothing changed: legacy by default, `KERMACH_DAEMON_IMPL=next` switches. The rule is in
`daemon/client.js` (`daemonEntry`), unit-tested in `test/unit/daemon-entry.test.mts`; the install smoke test starts the
installed app both ways. A running daemon is not replaced by a change of the variable: stop it first.
