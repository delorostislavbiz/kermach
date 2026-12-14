// The updater's network as Effect (Migration 04 S7, the rest; docs/main-design.md §4.2, §4.3: Updater ← ElectronNet,
// Log, Clock; decision 11 of docs/answers-04-s2.md: a service that needs Electron is acquired after ready).
// - ElectronNet: the part of Electron's `net` the updater uses. This file imports no 'electron' (MainRuntime's rule,
//   test/unit/main-runtime.test.mts); main/update.js gives `net.request` as the layer (netLayer).
// - Updater ← ElectronNet, Fibers: the release list request (getText) with its API_WAIT, and the file download with its
//   STALL_WAIT watchdog, its redirect check, its size bound and its checksum, on the runner of the service. In the app
//   process it is built by MainRuntime.afterReady (main-clock.ts readyServiceOf), elsewhere (the update smoke, a probe)
//   on the held module runner, as part 3 had it.
// What stays in main/update.js: the state (the last check, the downloaded file, busy, cancel), the part file's folder,
// its rename or removal and the lines of that, the choice of release, the install.
import { Context, Data, Effect, Layer } from 'effect';
import { Fibers, watchdog, type Runner } from './main-clock.ts';

/** A response of `net`: what the updater reads of it. */
export interface NetResponse {
  readonly statusCode: number;
  readonly headers: Record<string, any>;
  on(event: 'data', f: (c: Buffer) => void): unknown;
  on(event: 'end' | 'aborted', f: () => void): unknown;
  on(event: 'error', f: (e: unknown) => void): unknown;
  pause(): unknown;
  resume(): unknown;
}

/** A request of `net` (Electron's ClientRequest): what the updater uses. */
export interface NetRequest {
  setHeader(name: string, value: string): void;
  on(event: 'response', f: (res: NetResponse) => void): unknown;
  on(event: 'error', f: (e: Error) => void): unknown;
  on(event: 'redirect', f: (status: number, method: string, to: string) => void): unknown;
  followRedirect(): void;
  abort(): void;
  end(): void;
}

/** The options of `net.request` the updater passes. */
export interface NetOptions {
  readonly url: string;
  readonly method: 'GET';
  readonly redirect: 'follow' | 'manual';
  readonly useSessionCookies: false;
  readonly credentials: 'omit';
}

/** Electron's `net`, as a wrapper. */
export class ElectronNet extends Context.Service<ElectronNet, { readonly request: (o: NetOptions) => NetRequest }>()(
  'kermach/main/ElectronNet',
) {}

/** The live layer, from the `net.request` that main/update.js has. */
export const netLayer = (request: (o: NetOptions) => NetRequest): Layer.Layer<ElectronNet> =>
  Layer.succeed(ElectronNet, { request });

/**
 * A failed request of the release list. Its message is the text of 1.1.1's rejection (main/update.js writes
 * «обновление: запрос не прошёл: <message>»): «нет ответа», «слишком большой ответ», or the message of the request's error.
 */
export class NetFailed extends Data.TaggedError('NetFailed')<{ readonly message: string }> {}

const failed = (e: unknown): NetFailed => new NetFailed({ message: e instanceof Error ? e.message : String(e) });

/** The answer to a request of the release list. */
export interface TextReply {
  readonly status: number;
  readonly headers: Record<string, any>;
  readonly body: string;
}

/**
 * GET of a text, with the limits of 1.1.1: no answer within waitMs aborts the request and fails with «нет ответа»; a body
 * over maxBytes aborts and fails with «слишком большой ответ»; an error of the request or the response fails with it.
 */
export const getText = (
  url: string,
  o: { readonly userAgent: string; readonly accept: string; readonly waitMs: number; readonly maxBytes: number },
): Effect.Effect<TextReply, NetFailed, ElectronNet> =>
  Effect.flatMap(Effect.service(ElectronNet), (net) =>
    Effect.timeoutOrElse(
      Effect.callback<TextReply, NetFailed>((resume) => {
        const req = net.request({
          url,
          method: 'GET',
          redirect: 'follow',
          useSessionCookies: false,
          credentials: 'omit',
        });
        let over = false;
        const done = (e: Effect.Effect<TextReply, NetFailed>) => {
          if (over) return;
          over = true;
          resume(e);
        };
        req.setHeader('User-Agent', o.userAgent);
        req.setHeader('Accept', o.accept);
        req.on('error', (e) => done(Effect.fail(failed(e))));
        req.on('response', (res) => {
          const parts: Buffer[] = [];
          let size = 0;
          res.on('data', (c) => {
            size += c.length;
            if (size > o.maxBytes) {
              req.abort();
              done(Effect.fail(new NetFailed({ message: 'слишком большой ответ' })));
              return;
            }
            parts.push(c);
          });
          res.on('end', () =>
            done(
              Effect.succeed({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(parts).toString('utf8'),
              }),
            ),
          );
          res.on('error', (e) => done(Effect.fail(failed(e))));
        });
        req.end();
        // The limit (or an interrupt): the request is aborted first, as 1.1.1's timer did before its reject.
        return Effect.sync(() => {
          if (over) return;
          over = true;
          req.abort();
        });
      }),
      { duration: o.waitMs, orElse: () => Effect.fail(new NetFailed({ message: 'нет ответа' })) },
    ),
  );

/** What a download needs from main/update.js: the target stream, the checks and the end. */
export interface DownloadPorts {
  readonly url: string;
  readonly userAgent: string;
  readonly stallMs: number;
  readonly fileMax: number;
  /** The asset of the release: its digest (`sha256:<hex>`) and size. */
  readonly digest: string;
  readonly size: number;
  /** The part file, open for writing. */
  readonly out: NodeJS.WritableStream & {
    readonly closed: boolean;
    destroy(): unknown;
    once(event: 'close' | 'drain', f: () => void): unknown;
    on(event: 'error', f: (e: NodeJS.ErrnoException) => void): unknown;
    end(f: (e?: unknown) => void): unknown;
  };
  readonly hash: { update(c: Buffer): unknown; digest(enc: 'hex'): string };
  /** A redirect address is allowed (not the first address). */
  readonly urlOk: (to: string) => boolean;
  readonly log: (m: string) => void;
  readonly progress: (pct: number) => void;
  /**
   * The end, once, after the part file is closed: error '' with the checksum, or the error. update.js renames or
   * removes the part file and gives the answer.
   */
  readonly after: (error: string, sha?: string) => { ok?: boolean; error?: string };
}

/**
 * The download of 1.1.1, line for line: the stall (no data for stallMs) ends it with 'net', every redirect and every
 * piece starts the stall again; a redirect is checked; a code other than 200 is 'http'; a size over fileMax, a short body,
 * an error or an abort of the response is 'net'; no digest is 'nodigest', another sum 'digest'. cancel() ends it with
 * 'cancel'. The watchdog runs on `runner`.
 */
export function download(
  net: ElectronNet['Service'],
  runner: Runner,
  o: DownloadPorts,
): { readonly done: Promise<{ ok?: boolean; error?: string }>; readonly cancel: () => void } {
  let cancel: () => void = () => {};
  const done = new Promise<{ ok?: boolean; error?: string }>((resolve) => {
    const req = net.request({
      url: o.url,
      method: 'GET',
      redirect: 'manual',
      useSessionCookies: false,
      credentials: 'omit',
    });
    // The stall: no data for stallMs ends the download with 'net'; every redirect and every piece starts it again.
    const stall = watchdog(runner, o.stallMs, () => finish('net'));
    let over = false;
    /** One end of a download: close the file, then delete or rename it (Windows will not delete an open one). */
    const finish = (error: string, sha?: string) => {
      if (over) return;
      over = true;
      stall.clear();
      if (error) {
        try {
          req.abort();
        } catch {
          // gone already
        }
      }
      const after = () => resolve(o.after(error, sha));
      if (o.out.closed) after();
      else {
        o.out.once('close', after);
        o.out.destroy();
      }
    };
    const wake = () => stall.wake();
    cancel = () => finish('cancel');
    // finish closes the file itself. If a write is still in progress at that moment, the stream reports
    // ERR_STREAM_DESTROYED: this is not a write failure.
    const writeFailed = (e: NodeJS.ErrnoException) => {
      if (over && e.code === 'ERR_STREAM_DESTROYED') return;
      o.log(`обновление: запись файла: ${e}`);
      finish('net');
    };
    o.out.on('error', writeFailed);
    // Every redirect is checked separately: github.com leads to objects.githubusercontent.com.
    req.on('redirect', (_status, _method, to) => {
      if (!o.urlOk(to)) {
        o.log(`обновление: переход отклонён: ${String(to).slice(0, 200)}`);
        finish('url');
        return;
      }
      wake();
      req.followRedirect();
    });
    req.on('error', (e) => {
      o.log(`обновление: сеть: ${e.message}`);
      finish('net');
    });
    req.on('response', (res) => {
      if (res.statusCode !== 200) {
        o.log(`обновление: файл, код ${res.statusCode}`);
        finish('http');
        return;
      }
      const told = Number(res.headers['content-length']) || 0;
      const total = told || Number(o.size) || 0;
      let got = 0;
      let shown = -1;
      const show = (pct: number) => {
        if (pct !== shown) {
          shown = pct;
          try {
            o.progress(pct);
          } catch {
            // a closed window
          }
        }
      };
      wake();
      res.on('data', (c) => {
        if (over) return;
        got += c.length;
        if (got > o.fileMax) {
          finish('net');
          return;
        }
        wake();
        o.hash.update(c);
        if (!o.out.write(c)) {
          res.pause();
          o.out.once('drain', () => res.resume());
        }
        if (total) show(Math.min(99, Math.floor((got / total) * 100)));
      });
      res.on('error', () => finish('net'));
      res.on('aborted', () => finish('net'));
      res.on('end', () => {
        if (over) return;
        stall.clear();
        if (told && got !== told) {
          finish('net');
          return;
        }
        const m = /^sha256:([0-9a-f]{64})$/i.exec(String(o.digest || ''));
        if (!m) {
          finish('nodigest');
          return;
        }
        const sha = o.hash.digest('hex');
        if (sha !== m[1]!.toLowerCase()) {
          finish('digest');
          return;
        }
        show(100);
        o.out.end((e?: unknown) => {
          if (e) writeFailed(e as NodeJS.ErrnoException);
          else finish('', sha);
        });
      });
    });
    wake();
    req.setHeader('User-Agent', o.userAgent);
    req.end();
  });
  return { done, cancel };
}

/** The updater's network as a service, on the runner it is given. */
export class Updater extends Context.Service<
  Updater,
  {
    readonly getText: (url: string, o: Parameters<typeof getText>[1]) => Promise<TextReply>;
    readonly download: (o: DownloadPorts) => ReturnType<typeof download>;
  }
>()('kermach/main/Updater') {}

export const UpdaterLayer: Layer.Layer<Updater, never, ElectronNet | Fibers> = Layer.effect(
  Updater,
  Effect.map(Effect.all([Effect.service(ElectronNet), Effect.service(Fibers)]), ([net, runner]) => ({
    getText: (url: string, o: Parameters<typeof getText>[1]) =>
      new Promise<TextReply>((resolve, reject) => {
        runner.runFork(
          Effect.match(Effect.provideService(getText(url, o), ElectronNet, net), {
            onFailure: reject,
            onSuccess: resolve,
          }),
        );
      }),
    download: (o: DownloadPorts) => download(net, runner, o),
  })),
);
