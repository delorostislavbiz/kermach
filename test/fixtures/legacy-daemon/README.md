# The frozen legacy daemon

`daemon/daemon.js` as it was when the Effect daemon became the only daemon of the app (`docs/adr/0005`), with the seven
files of `daemon/` it needs. **Never edited again.** `test/unit/legacy-fixture.test.mts` compares every file with its
sha256 and fails on any change.

Copied byte for byte from commit `a8385bd` of `kermach-next`.

| File | Why it is here |
|---|---|
| `daemon/daemon.js` | the daemon |
| `daemon/protocol.js`, `own-root.js`, `platform.js`, `secrets.js` | `daemon.js` requires them |
| `daemon/channel-arg.js` | `platform.js` requires it |
| `daemon/claude-statusline.js`, `daemon/codex-hook.js` | `daemon.js` gives their paths, beside itself, to Claude and Codex |
| `package.json` | `platform.js` reads the channel from the `package.json` one level above `daemon/`. Written for this folder, not copied: no `channel` field, as in a working tree |

The client of the tests is the living `daemon/client.js`, not a copy: a run by hand (`GOLDEN_IMPL=legacy`)
checks an old daemon with today's window. CI does not run it any more.

`node-pty` and `@xterm/*` come from `node_modules` of the repository, so their version is today's.

## What it is for

The oracle of "the same as legacy", and since 29.12.2026 CI runs no suite on it. What still takes it: a run by hand (the
scenarios with `GOLDEN_IMPL=legacy`, `test/golden/ported.cjs --daemon`), one scenario of `scripts/guard-proof.cjs`, the
measurements of `scripts/` and three ported checks. The unit tests do not read it: what its functions answered is kept as data
in `test/fixtures/legacy-daemon-answers/`, or stands in the test itself.
In the comments of `daemon/next` and of the tests, "`daemon/daemon.js`" means this file.
