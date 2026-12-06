// infra/HookServer.ts: the receiver of hooks gets no port (docs/port-gaps.md, docs/answers-03-r27.md §3; `daemon.js`
// 1946). The daemon goes on without hooks: the port is 0 and there is one line in the journal.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import net from 'node:net';
import { Effect } from 'effect';
import { liveHookServer } from '../../../daemon/next/infra/HookServer.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the receiver of hook events gets no port', () => {
  it('the port is 0 and the journal has the line; a later error of the server is a line too', async () => {
    const logs: string[] = [];
    const listen = vi.spyOn(net.Server.prototype, 'listen').mockImplementationOnce(function (this: net.Server) {
      setImmediate(() => this.emit('error', new Error('listen EACCES: permission denied 127.0.0.1')));
      return this;
    });
    const server = liveHookServer({ log: (l) => void logs.push(l), token: 't' });
    const port = await Effect.runPromise(server.listen(() => {}));
    expect(port).toBe(0);
    expect(logs).toEqual(['ошибка приёмника хуков: Error: listen EACCES: permission denied 127.0.0.1']);
    (listen.mock.contexts[0] as net.Server).emit('error', new Error('later'));
    expect(logs[1]).toBe('ошибка приёмника хуков: Error: later');
    server.close();
  });
});
