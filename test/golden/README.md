# Golden checks of the daemon (plan §6)

`pnpm test:golden` runs `test/golden/ported.cjs`: the maintainer's own check scripts (Tier A of the plan) as child
processes. A check passes when it exits with 0 and its report ends with `ИТОГ:` without a failure.

```
node test/golden/ported.cjs                      # all 21 entry points
node test/golden/ported.cjs t85-daemon t82-clear # some
node test/golden/ported.cjs --daemon <file>      # the 8 checks that can run on another daemon file
node test/golden/ported.cjs --list
```

## What each check needs from a new daemon

| Group | Checks | `--daemon` |
|---|---|---|
| Start the daemon file themselves | `t85-daemon`, `t333-title`, `t334-states`, `t1210-hooks`, `t82-clear`, `t1013-race`, `t1464-redraw`, `t1316-legacy` | yes |
| Start the daemon through the app (`daemon/client.js` spawns `daemon.js` next to itself) | `t1216-launch`, `t1315-moved`, `t-warm-tab` (plan name `t2039-warm-tab`), `t2099-utf8` | no — needs an override in `daemon/client.js`, a shared module |
| Read the daemon **source text** and pull functions out of it by name | `t1181-resize`, `t2152-field-mark`, `t2059-safe/cursor-probe.js` | no — they cannot see a bundled daemon; candidates for unit tests of the pure core (plan §7.1) |
| Test other modules (`daemon/own-root.js`, `main/` settings and stores) | `t141-own`, the rest of `t2059-safe` | not about the daemon file |

`--daemon` was checked both ways: with a file that throws on start the checks fail, with `daemon/daemon.js` all 8 pass.

## Language

`t1216-launch/quit.js`, `t1315-moved` and `t-warm-tab` find the app window by its Russian title, and the app takes its
language from the system. On a machine with another UI language (GitHub runners) they are skipped with a visible line.
`locale-probe.cjs` prints what Electron sees.

## Time

The plan asks for < 30 s per test and < 60 s for Electron checks. Not met by `t-warm-tab` (~180 s), `t1013-race` (~65 s),
`t2059-safe` (~40 s twice) and `t333-title` (~35 s). The checks are unchanged; making them faster means rewriting them.

## Files

- `ported/<name>/` — checks as copied, paths fixed (`src/` is the repo root, `spikes/<x>` is `../<x>`); bytes kept
  (`.gitattributes`), screen snapshots contain CR.
- `ported/.gitignore` ignores everything not committed: checks write reports, logs and data dirs next to themselves,
  with local paths inside. A new file needs `git add -f`.
- Fixtures other checks refer to: `_lib`, `t909-daemon`, `t1330-grader`, `t1154-lostlines`, `t1463-input`, `t58-links`
  (needs `python`), `t127-codex`, `before-t1316`, `dev-data` (a synthetic project list).

## Not done yet

Harness `harness.ts` with frame recording, new scenarios (§6.3), transcripts (§6.4), Vitest wrappers,
10 green runs in a row.
