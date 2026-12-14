# A user plugin from before Migration 04

Two user plugins as a user's folder `%APPDATA%\Kermach\plugins` holds them (`docs/main-design.md` §8.7).
**Never edited again.** `test/unit/plugins-pre04-fixture.test.mts` compares every file with its sha256 and fails on
any change.

| Folder | What it is |
|---|---|
| `pre04/` | A plugin written for Kermach 1.1.1: `plugin.json` without `apiVersion`, a `window.js` that uses `log`, `call`, `on` and `show` in the Web Worker of a user plugin, and a `main.js` `(ctx) => ({ handle, stop })` that answers `ping` and then sends the event `pong`. It must still load. |
| `pre04-v2/` | The same shape with `"apiVersion": 2`. It must be skipped with the line «плагин pre04-v2 пропущен: apiVersion 2 не поддерживается (нужна 1) (…)», be absent from `plugins:list`, and none of its code may run (D-026). |

`test/smoke/run-plugins-pre04.cjs` copies both into the data folder's `plugins\` of a hidden run of the app, turns
them and their "main part" on in `settings.json`, opens a project window and checks the journal, the DOM and
`plugins:list`. It is part of `pnpm run test:smoke`.
