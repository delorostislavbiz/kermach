// Infrastructure (plan 7.2): logs/daemon.log — same file, same line format and rotation as daemon/daemon.js.
// A plain function first: the entry point logs before any Effect runs (the journal line that the daemon crashed, t1456).
import fs from 'node:fs';
import path from 'node:path';
import { Context } from 'effect';
import { attempt } from './safe.ts';

export type LogFn = (msg: string) => void;

export function openLog(file: string): LogFn {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // No log yet: nothing to rotate (as in legacy).
  attempt(() => {
    if (fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, file.replace(/\.log$/, '.old.log'));
  });
  return (msg) => {
    // The log itself is unavailable: there is nowhere to report it (as in legacy).
    attempt(() => fs.appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${msg}\n`));
  };
}

export class Log extends Context.Service<Log, { readonly log: LogFn }>()('kermach/Log') {}
