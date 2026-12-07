// @ts-check
// [kermach-next] D-012 (docs/divergence-register.md). The channel a starter passes to the daemon on its command
// line: `--channel next` or `--channel stable`. In the environment it would reach every tab the daemon opens; on the
// command line it reaches nothing (docs/answers-03-r30.md §3).
//
// Only the next daemon takes it: the first import of its entry (daemon/next/infra/channel-first.ts) calls `take`
// before daemon/protocol.js works out the pipe and the data folder. Nobody else calls `take`, so the window, the CLI
// and the legacy daemon read no channel from a command line.

/** @typedef {'' | 'next' | 'stable'} ChannelArg '' — the command line names no channel */

/** @type {ChannelArg} */
let taken = '';

/**
 * The channel named on a command line. A value other than `next` and `stable` is an error, not stable: a wrong word
 * must not send a daemon to the pipe of the other app.
 * @param {readonly string[]} argv @returns {ChannelArg}
 */
function parse(argv) {
  const i = argv.indexOf('--channel');
  if (i < 0) return '';
  const v = argv[i + 1];
  if (v === 'next' || v === 'stable') return v;
  throw Object.assign(new Error(`the command line names an unknown channel: ${String(v)}`), { code: 'channel' });
}

/** Reads the command line of this process and keeps the answer for `channelOf`. @param {readonly string[]} argv */
function take(argv) {
  taken = parse(argv);
  return taken;
}

/** What `take` kept; '' when nobody took a command line. @returns {ChannelArg} */
function get() {
  return taken;
}

module.exports = { parse, take, get };
