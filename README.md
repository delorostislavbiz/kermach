# daemon-checks

Material from the maintainer's private repository for `docs/plan-migration-02-corrected.md` (branch `kermach-next`).
Do not merge this branch. Copy the files you need.

## Layout

- `checks/<name>/` — check scripts as they are in the private repo (`spikes/<name>/`): code, fake agents and the fixtures they read.
  Logs, screenshots and run data are not included.
- `checks/_lib/`, `checks/t909-daemon/`, `checks/t1330-grader/`, `checks/t1154-lostlines/` — helpers and fixtures other checks refer to by `../<name>/`.
- `checks/t-warm-tab/` — the check named `t2039-warm-tab` in the plan (entry `win.js`).
- `build/` — installer scripts: `kermach-setup.nsi`, `make-setup.js`, `update-stop.js`, `make-exe.js` (was `spikes/t396-rename/exe/`), `icon/kermach.ico`.

## What was changed before publishing

- The author's working folder was replaced. A string that was exactly that folder became
  `process.env.KERMACH_CHECK_DIR || <default folder C:/kermach-check>`; the same folder inside comments,
  regular expressions and screen snapshots became the default folder name.
- Three scripts that start the real `claude.exe` from a hard-coded user path were left out
  (`t1181-resize/probe.js`, `t1464-redraw/real.js`, `t1464-redraw/shot.js`).
- Nothing else. Comments are Russian, as in the source.

## Paths

In the private tree a check lives in `spikes/<name>/` and the code in `src/`, so scripts use `../../src/daemon/daemon.js`,
`../../src/node_modules/...` and `path.join(__dirname, '..', '..')` as the repo root. Adjust when porting.

## Entry points

| Check | Run with | Entry |
|---|---|---|
| t85-daemon, t333-title, t334-states, t82-clear, t1316-legacy | node | `check.js` |
| t1210-hooks, t1464-redraw, t2101-utf8 | node | `probe.js` |
| t1013-race, t1469-prompt | node | `run.js` |
| t1216-launch | node | `quit.js`, `pdaemon.js` (two checks) |
| t1315-moved | node | `run-ui.js` |
| t2152-field-mark | node | `unit.js` |
| t1181-resize | node | `gate.js` |
| t2059-safe | node | `settings-probe.js`, `counter-probe.js`, `cursor-probe.js`, `oldsettings-probe.js`, `credclose-probe.js` |
| t1752-memleak | node | `probe.js --snap --tag gate`, `probe.js --snap --self-exit --tag gateself` |
| t141-own | electron | `probe-own.js` |
| t-warm-tab (t2039), t2029-shell-warm, t2046-warm-show, t1133-perm | electron | `win.js` |
| t2099-utf8 | electron | `probe.js` |
| t2116-tray | electron | `check.js` |

Not in the maintainer's daily set (may be stale): `t2032-agent-warm`, `t284-t13`, `t580-codex-done`, `t628-kind`, `t2031-search-warm`.
Each check prints `ИТОГ: …` as its last line.
