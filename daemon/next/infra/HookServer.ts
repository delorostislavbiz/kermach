// Infrastructure (plan 03 S3): the receiver of hook events. The only file that touches `http`.
// Приёмник событий хуков: путь /hook/<откуда>, ключ — заголовок X-Kermach-Token, вкладка — X-Kermach-Tab.
// X-Terminalus-* — те же заголовки до t1307. Ответ — 200 с пустым телом, всегда и сразу: решений за человека приёмник
// не принимает. Только POST, чужой ключ — 403, тело не дольше 5 с. Событие — сигналом в общую очередь.
import crypto from 'node:crypto';
import http from 'node:http';
import type net from 'node:net';
import { Context, Effect } from 'effect';
import type { LogFn } from './Log.ts';

export interface HookServerApi {
  /** Start listening on a free local port. The answer is the port; 0 — no port was given, the daemon works without hooks. */
  readonly listen: (onHook: (source: string, e: unknown, tabKey: string) => void) => Effect.Effect<number>;
  readonly close: () => void;
}

export class HookServer extends Context.Service<HookServer, HookServerApi>()('kermach/HookServer') {}

export function liveHookServer(o: { readonly log: LogFn; readonly token: string }): HookServerApi {
  const { log } = o;
  let server: http.Server | null = null;
  return {
    listen: (onHook) =>
      Effect.promise(
        () =>
          new Promise<number>((resolve) => {
            const hookServer = http.createServer((req, res) => {
              const token = Buffer.from(
                String(req.headers['x-kermach-token'] || req.headers['x-terminalus-token'] || ''),
              );
              const want = Buffer.from(o.token);
              const m = /^\/hook\/([a-z]+)$/.exec(req.url || '');
              if (req.method !== 'POST' || !m) {
                res.writeHead(404);
                res.end();
                return;
              }
              if (token.length !== want.length || !crypto.timingSafeEqual(token, want)) {
                log(`приёмник: отверг запрос ${req.url} — ${token.length ? 'чужой ключ' : 'без ключа'}`);
                res.writeHead(403);
                res.end();
                return;
              }
              req.setTimeout(5000, () => req.destroy());
              let body = '';
              req.setEncoding('utf8');
              req.on('data', (chunk) => {
                if (body.length < 1024 * 1024) body += chunk;
              });
              req.on('end', () => {
                res.writeHead(200);
                res.end();
                let e: unknown;
                try {
                  e = JSON.parse(body);
                } catch {
                  return log(`приёмник: тело не JSON (${body.length} байт)`);
                }
                onHook(m[1] ?? '', e, String(req.headers['x-kermach-tab'] || req.headers['x-terminalus-tab'] || ''));
              });
              req.on('error', () => {});
            });
            server = hookServer;
            // Порт не дали — демон работает без хуков.
            hookServer.once('error', (e) => {
              log(`ошибка приёмника хуков: ${e}`);
              resolve(0);
            });
            hookServer.listen(0, '127.0.0.1', () => resolve((hookServer.address() as net.AddressInfo).port));
          }),
      ).pipe(Effect.tap(() => Effect.sync(() => void server?.on('error', (e) => log(`ошибка приёмника хуков: ${e}`))))),
    close: () => void server?.close(),
  };
}
