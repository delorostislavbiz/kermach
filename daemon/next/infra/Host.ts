// Infrastructure (plan 03 S3): what the daemon takes from its own process and machine — the protocol version and the
// pipe name for the log, its pid, the two secrets made at the start, the key file, a folder check, the default
// folder, the wrapper scripts. One service, so that the daemon program itself names no `process`, `os` or `fs`, and
// a domain test runs it with plain values (test/domain/harness.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from 'effect';
import platform from '../../platform.js';
import type { LogFn } from './Log.ts';

export interface HostApi {
  readonly protocolVersion: number;
  /** The pipe, for the log line only: the pipe itself belongs to PipeServer. */
  readonly pipeName: string;
  readonly pid: number;
  /** The end of the first log line: `режим …, папка …, родитель …`. */
  readonly about: string;
  /** The channel key of this run. Never logged. */
  readonly key: string;
  /** The key of the hook receiver of this run. Never logged. */
  readonly hookToken: string;
  /** Write the channel key for the clients. Called only after the pipe is taken. */
  readonly writeKey: (key: string) => void;
  /** 'ok' — the folder exists; anything else — it does not. Never blocks the daemon (t1301). */
  readonly dirState: (dir: string) => Promise<string>;
  /** The folder of a tab that named none. */
  readonly defaultCwd: () => string;
  readonly home: string;
  /** Full paths of the wrapper scripts (claude-statusline.js, codex-hook.js) that are not on disk. */
  readonly missingScripts: () => readonly string[];
  /** The pipe is taken and the daemon serves: a failure of one command must no longer end the process. */
  readonly serving: () => void;
}

export class Host extends Context.Service<Host, HostApi>()('kermach/Host') {}

export function liveHost(o: {
  readonly protocolVersion: number;
  readonly pipeName: string;
  readonly keyFile: string;
  readonly scripts: string;
  readonly key: string;
  readonly hookToken: string;
  readonly log: LogFn;
  readonly serving: () => void;
}): HostApi {
  const { log } = o;
  return {
    protocolVersion: o.protocolVersion,
    pipeName: o.pipeName,
    pid: process.pid,
    about: `режим ${(process as any).type || 'node'}, папка ${process.cwd()}, родитель ${process.ppid}`,
    key: o.key,
    hookToken: o.hookToken,
    /**
     * Ключ канала — в файл, только когда канал уже наш: лишний демон с EADDRINUSE сюда не доходит и чужой ключ не переписывает.
     * Через временный файл: клиент не прочитает половину. 0o600 — на Mac чужим не читать; на Windows права от папки данных.
     */
    writeKey: (key) => {
      const tmp = `${o.keyFile}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(tmp, key, { mode: 0o600 });
        fs.renameSync(tmp, o.keyFile);
      } catch (e) {
        log(`не записал ключ канала ${o.keyFile}: ${(e as NodeJS.ErrnoException).code || e} — окна не подключатся`);
      }
    },
    /** Папку проверяем без синхронного вызова (t1301): existsSync на выключенном сетевом хосте держал весь демон 21 с. */
    dirState: (dir) =>
      fs.promises.stat(dir).then(
        (st) => (st.isDirectory() ? 'ok' : 'none'),
        () => 'none',
      ),
    defaultCwd: () => platform.defaultCwd({ platform: process.platform, env: process.env, home: os.homedir() }),
    home: os.homedir(),
    missingScripts: () =>
      ['claude-statusline.js', 'codex-hook.js'].map((n) => path.join(o.scripts, n)).filter((f) => !fs.existsSync(f)),
    serving: o.serving,
  };
}
