// The host of the code map (plugins/roadmap/codemap/host.js) for a test that waits for its process.
//
// The process gives way to every other program: worker.js lowers its own priority. On a computer that is busy with other tests
// it may then get no time at all: 0.2 s of the processor in 41 s was seen, and the map itself needs 2 to 4 s. A test that waits
// for the map would fail without anything being wrong. So here the process goes at the pace of the test that waits for it.
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const HOST = path.join(import.meta.dirname, '..', 'plugins', 'roadmap', 'codemap', 'host.js');

/** The same host. Each process it starts gets the ordinary priority as soon as it has said that it is ready. */
export function mapHost(): any {
  const host = createRequire(import.meta.url)(HOST);
  let done = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pace = () => {
    clearTimeout(timer);
    const pid = host.pid();
    if (pid && pid !== done) {
      done = pid;
      try {
        os.setPriority(pid, os.constants.priority.PRIORITY_NORMAL);
      } catch {
        // Linux and macOS let only root raise it: the process stays as it is there.
      }
    }
    // A process that fell is started anew by the host, so this goes on until stop.
    timer = setTimeout(pace, 20);
    timer.unref();
  };
  return {
    ...host,
    watch: (...a: unknown[]) => {
      const off = host.watch(...a);
      pace();
      return off;
    },
    stop: () => {
      clearTimeout(timer);
      return host.stop();
    },
  };
}
