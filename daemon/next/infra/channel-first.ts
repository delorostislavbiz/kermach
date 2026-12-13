// [kermach-next] D-012 (docs/divergence-register.md, docs/answers-03-r30.md §3, §4). The first import of main.ts:
// it runs before daemon/protocol.js works out the pipe and the data folder.
//
// It takes the channel from the command line (`--channel next|stable`, put there by the starter, daemon/client.js)
// and asks for the channel once. When that fails — the command line and the own package.json of an installed app
// disagree, the word is unknown, or the file cannot be read — the daemon leaves here: the line that the daemon crashed, on stderr, exit
// code 1, before any pipe is opened and before any file of the data folder is written. The journal of the daemon
// lies in the data folder, and the data folder follows from the channel, so there is no journal to write to; only
// when KERMACH_DATA names the folder (tests, a start by hand) the line goes into its journal too.
import fs from 'node:fs';
import path from 'node:path';
import * as channelArg from '../../src/channel-arg.ts';
import * as platform from '../../src/platform.ts';
import { attempt } from './safe.ts';

try {
  channelArg.take(process.argv);
  // The working-tree rule too: asked here, so that the daemon leaves with one line, not with a stack of protocol.js.
  platform.assertChannelNamed(process.env, platform.channelOf(process.env));
} catch (e) {
  const line = `упал: ${String((e as Error | undefined)?.message || e).split('\n')[0]}`;
  process.stderr.write(`${line}\n`);
  const data = platform.envOf(process.env, 'DATA');
  // The journal itself is unavailable: stderr has the line.
  if (data)
    attempt(() => {
      const file = path.join(data, 'logs', 'daemon.log');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${line}\n`);
    });
  process.exit(1);
}
