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
/** powershell.exe by full path (t802, D-031): the program's PATH may be trimmed, and a short name runs whatever file of that name the PATH finds first. */
export const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** What shows a text to the person, by its full path: Windows looks for a short name in the folder the program was started from first. */
export const TEXT_VIEW: readonly [string, ...string[]] =
  process.platform === 'darwin' ? ['/usr/bin/open', '-t'] : [path.join(SYSTEM32, 'notepad.exe')];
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
  /**
   * execFile in a worker thread (t1863: the start of powershell.exe — CreateProcess, an antivirus check — is
   * synchronous and held the main thread for 2 s): a hidden window, a 20 s limit, `input` on its stdin; what is passed
   * stays in workerData, off the command line. The outcome as it came: the thread's answer, its failure, or its exit
   * without an answer; rejects only when the thread cannot be made. null — no worker_threads here: the caller runs
   * execFile itself.
   */
  readonly execFileThread: (file: string, args: readonly string[], input: string) => Promise<ThreadRun> | null;
}

/** The outcome of execFileThread. */
export type ThreadRun =
  | { readonly _tag: 'answer'; readonly ok: boolean; readonly out: string }
  | { readonly _tag: 'failed'; readonly error: Error }
  | { readonly _tag: 'gone' };

/** The text of the thread of execFileThread (telegram.ts PS_WORKER of 1.1.1, unchanged): one answer message. */
const EXEC_THREAD = `const { parentPort, workerData: d } = require('worker_threads');
const p = require('child_process').execFile(d.exe, d.args, { windowsHide: true, timeout: 20000 }, (err, out) => {
  parentPort.postMessage(err ? { ok: false, out: String(err.message) } : { ok: true, out: String(out || '') });
});
if (p.stdin) p.stdin.end(d.input);`;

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
  execFileThread: (file, args, input) => {
    // Looked up at each call, as before: the transcripts' recorder wraps the Worker of worker_threads before main.
    let Worker: typeof import('node:worker_threads').Worker | null;
    try {
      ({ Worker } = require('worker_threads') as typeof import('node:worker_threads'));
    } catch {
      Worker = null;
    }
    if (!Worker) return null;
    const W = Worker;
    return new Promise((resolve) => {
      const w = new W(EXEC_THREAD, { eval: true, workerData: { exe: file, args: [...args], input } });
      let done = false;
      w.once('message', (m: { ok: boolean; out: string }) => {
        done = true;
        resolve({ _tag: 'answer', ok: m.ok, out: m.out });
      });
      w.once('error', (e: Error) => {
        if (!done) {
          done = true;
          resolve({ _tag: 'failed', error: e });
        }
      });
      w.once('exit', () => {
        if (!done) {
          done = true;
          resolve({ _tag: 'gone' });
        }
      });
    });
  },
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
  /**
   * The platform's fetch, as the limit providers called it (command-code, droid, gemini, zcode): its redirects, its
   * decoding and its errors stay the platform's. Looked up at each call.
   */
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  /**
   * http.get or https.get by the address's protocol, as copilot.ts getJson called it: the request is returned, for its
   * destroy(). Looked up at each call.
   */
  readonly get: (u: URL, o: http.RequestOptions, cb: (res: http.IncomingMessage) => void) => http.ClientRequest;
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
  // At each call, not taken at load: the transcripts' recorder wraps globalThis.fetch and the modules' get before main.
  fetch: (url, init) => globalThis.fetch(url, init),
  get: (u, o, cb) => (u.protocol === 'http:' ? http : https).get(u, o, cb),
};

export const HttpLayer: Layer.Layer<Http> = Layer.succeed(Http, httpLive);

/** The facade's adapter: MainRuntime's in the app process, else the same live one. */
export const httpAdapter = (): HttpShape => serviceOf(Http, HttpLayer, 'live');
