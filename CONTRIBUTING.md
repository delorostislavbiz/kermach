# Contributing

Before the first build on a machine: `pnpm run check:env` says what is missing and how to get it.

## Dependencies

- **`@types/node` follows the Node major inside the pinned Electron.** Electron 45 has Node 24 inside, and CI runs
  `node-version: 24`, so the types are `^24`. Types of a newer major describe APIs the runtime does not have: the
  compiler would pass a call that fails at run time. The types rise only together with an Electron upgrade that
  brings a new Node major (`docs/answers-03-channel.md` §1).
- A new minor or major of Electron, node-pty, xterm or Effect, and a new major of pnpm or TypeScript, goes in after the
  owner agrees. A patch may go in with green gates.
- A dependency that is bundled into the shipped daemon is listed in `THIRD-PARTY-NOTICES.txt` with its version.
