// The temporary folder of this run of the tests (test/own-temp.cjs), the first of the global setups: the workers, which start
// after it, and the other setups get it. It is removed when this process ends, not in the teardown: Vitest calls that while
// the workers may still hold files, and skips it when the teardown of another setup throws.
//
// A folder of a golden scenario that stays goes away with the folder of the run, and scripts/leftover-guard.cjs, which looks
// after the run, would not see it any more. So the run itself fails for it, by the same rule.
import { createRequire } from 'node:module';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { ownTemp } = require('./own-temp.cjs');
const { inChildren } = require('./silent.cjs');
const { goldenFolders, newFolders } = require('../scripts/leftover-guard.cjs');

export default function setup(): () => void {
  ownTemp();
  // No notification of a test comes to the person, also from a command that is started without the variables of Kermach.
  inChildren(process.env);
  const before = goldenFolders(os.tmpdir());
  return () => {
    const stayed: string[] = newFolders(goldenFolders(os.tmpdir()), before);
    if (stayed.length)
      throw new Error(`${stayed.length} folder(s) of the golden scenarios stayed: ${stayed.slice(0, 20).join(', ')}`);
  };
}
