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
| Windows notification ID | `electron.app.Kermach` | `electron.app.<productName>` — set `productName` to `Kermach-Next` in staging |

Anything other than `next` means stable. `KERMACH_DATA` and `KERMACH_PIPE` still win over the channel (tests).

## What "automations off" means here

Only the Task Scheduler is gated (`plugins/automations/schedule.js`, `schtasks()`): the scheduler folder is one per
Windows user, so two builds would rewrite each other's tasks. The plugin itself is still loaded: its window opens, and
automations started by a tab event run inside the build's own data dir. Scheduled runs do not exist in `next`.
To turn scheduling back on, give `next` its own scheduler folder and remove the gate.

## Where

- `daemon/platform.js` — `channelOf`, `appName`, `pipeName`, `pickDataDir({ channel })`
- `daemon/protocol.js` — `CHANNEL`, pipe name, no legacy pipe
- `main/update.js` — `check()` returns `{ state: 'none' }`
- `plugins/automations/schedule.js` — `schtasks()` returns code -1

## Checks

- `test/unit/channel.test.mts` — names, data dir, real `protocol.js` in both channels, scheduler gate
- `test/smoke/run-update.cjs` — updater in both channels, inside Electron, offline
- `KERMACH_CHANNEL=next node test/smoke/run.cjs` — the whole app in channel next
