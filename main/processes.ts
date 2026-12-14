// The Processes and Http adapters of main (Migration 04 S7; docs/main-design.md §4.2): child processes with a hidden
// window and the tree kill by full path, for the limits polls and worktree's git; an HTTP request with its idle limit,
// for Telegram. Plain functions behind a service each, so a domain test gives fakes; no 'electron'.
// The kill rule of the project (kill by pid only while it is the process that was found, D-023): killTree takes the
// ChildProcess, never a bare pid, and runs taskkill /T only while Node still holds its handle and it has not exited.
// While the handle is open Windows does not give that pid to another process, so the pid is the process we started
// (the guarantee that a snapshot's pid and start time give). What outlived an exited root is killed from a snapshot
// by pid and start time (codex-limits.js killOrphans, exec-worker.js watchKids), as before.
import { execFile, spawn, type ChildProcess, type ExecFileOptions, type SpawnOptions } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { Context, Layer } from 'effect';
import { serviceOf } from './main-clock.ts';

const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
/** taskkill by full path (t802): the PATH of the program may be trimmed. */
export const TASKKILL = path.join(SYSTEM32, 'taskkill.exe');
/** The bound of one taskkill, as before (t480 b): a hung taskkill must not hold the stop of a poll or the exit. */
export const TASKKILL_MS = 10000;

/** An error of child_process. */
export type ProcError = Error & { code?: unknown; killed?: boolean };

/** The answer of a tree kill: null — not started (no pid, or the root exited); else taskkill's error, if any. */
export type KillResult = null | { readonly err: ProcError | null };

export interface ProcessesShape {
  /** spawn with windowsHide. */
  readonly spawn: (file: string, args: readonly string[], o: SpawnOptions) => ChildProcess;
  /** execFile with windowsHide and utf8 output; the callback of child_process. */
  readonly execFile: (
    file: string,
    args: readonly string[],
    o: ExecFileOptions,
    cb: (err: ProcError | null, out: string, errOut: string) => void,
  ) => ChildProcess;
  /** taskkill /T /F of our own live child, with the 10 s bound. Never rejects. */
  readonly killTree: (child: ChildProcess) => Promise<KillResult>;
}

export class Processes extends Context.Service<Processes, ProcessesShape>()('kermach/main/Processes') {}

const alive = (c: ChildProcess): boolean => !!c.pid && c.exitCode === null && c.signalCode === null;

export const processesLive: ProcessesShape = {
  spawn: (file, args, o) => spawn(file, [...args], { ...o, windowsHide: true }),
  execFile: (file, args, o, cb) =>
    execFile(file, [...args], { ...o, encoding: 'utf8', windowsHide: true }, (e, out, err) =>
      cb(e, String(out), String(err)),
    ),
  killTree: (child) =>
    alive(child)
      ? new Promise((resolve) => {
          execFile(
            TASKKILL,
            ['/T', '/F', '/PID', String(child.pid)],
            { windowsHide: true, timeout: TASKKILL_MS },
            (err) => resolve({ err }),
          );
        })
      : Promise.resolve(null),
};

export const ProcessesLayer: Layer.Layer<Processes> = Layer.succeed(Processes, processesLive);

/** The facade's adapter: MainRuntime's in the app process, else the same live one. */
export const processes = (): ProcessesShape => serviceOf(Processes, ProcessesLayer, 'held');

/** The answer of a request: the code and the body (cut near maxBody characters). */
export interface HttpReply {
  readonly status: number;
  readonly body: string;
}

export interface HttpShape {
  /**
   * One request. idleMs is the request's own `timeout` (no socket activity for that long), as before: the request is
   * destroyed with Error(idleMessage). Rejects with the request's error.
   */
  readonly request: (
    u: URL,
    o: {
      readonly method: string;
      readonly headers: Record<string, string | number>;
      readonly idleMs: number;
      readonly idleMessage: string;
      readonly maxBody: number;
    },
    data?: Buffer,
  ) => Promise<HttpReply>;
}

export class Http extends Context.Service<Http, HttpShape>()('kermach/main/Http') {}

export const httpLive: HttpShape = {
  request: (u, o, data) =>
    new Promise((res, rej) => {
      const mod = u.protocol === 'http:' ? http : https;
      const rq = mod.request(u, { method: o.method, headers: o.headers, timeout: o.idleMs }, (rs) => {
        let buf = '';
        rs.setEncoding('utf8');
        rs.on('data', (d: string) => {
          if (buf.length < o.maxBody) buf += d;
        });
        rs.on('end', () => res({ status: rs.statusCode || 0, body: buf }));
      });
      rq.on('timeout', () => rq.destroy(new Error(o.idleMessage)));
      rq.on('error', rej);
      rq.end(data);
    }),
};

export const HttpLayer: Layer.Layer<Http> = Layer.succeed(Http, httpLive);

/** The facade's adapter: MainRuntime's in the app process, else the same live one. */
export const httpAdapter = (): HttpShape => serviceOf(Http, HttpLayer, 'live');
