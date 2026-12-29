// The wire of main to the daemon (Migration 04 S7, docs/main-design.md §6.1-6.2): the plain wire client, and the live
// ports of DaemonLink (main/daemon-link-core.ts) over it.
// The client is DaemonClient of daemon/client.js, line for line: the frames, the ids from 1 for each connection, send
// without an id, attach's `sync` inside the frame parser, the refusal of every pending request on close. It stays plain:
// the object is handed to plain code (sound, git auto-points, automations events, terminals).
// daemon/client.js itself stays, unchanged, for the code outside main that loads it by path: the tray holder, the CLI,
// plugins, stop-all.js, and the update-stop.js of every later installer, which loads it from the installed app
// (decision 13). test/unit/main-daemon-wire.test.mts runs both clients on the same scripted socket.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type SpawnOptions } from 'node:child_process';
import { Effect, Layer } from 'effect';
import protocol from '../daemon/protocol.js';
import platform from '../daemon/platform.js';
import client from '../daemon/client.js';
import {
  DaemonStarter,
  DaemonWire,
  NoDaemonFile,
  StartFailed,
  type HelloFailure,
  type Opened,
} from './daemon-link-core.ts';

const { PIPE, LEGACY_PIPE, KEY_FILE, lineReader, frame } = protocol;

// The client's socket is typed net.Socket, as in client.js: the JSDoc types of main name
// import('../daemon/client').DaemonClient, and this class must stay assignable to it. The tests script a socket.

interface Pending {
  resolve: (msg: any) => void;
  reject: (e: unknown) => void;
  sync?: ((msg: any) => void) | undefined;
  timer?: NodeJS.Timeout | undefined;
}

/** The channel key from the daemon's file (t275); no file — empty: an old daemon neither writes nor asks for a key. */
export function readKey(): string {
  try {
    return fs.readFileSync(KEY_FILE, 'utf8').trim();
  } catch {
    return '';
  }
}

export class DaemonClient extends EventEmitter {
  sock: net.Socket;
  daemonPid = 0;
  /** The settings file for claude --settings (hooks to the daemon's receiver). Empty — the daemon is old. */
  hooksSettings = '';
  /** The -c flags of the SessionStart hook for codex (t777). Empty — the daemon is old. */
  codexHookArgs: string[] = [];
  /** How the daemon was started, if this client started it: 'rundll32' or «напрямую». */
  spawnedVia = '';
  nextId = 1;
  /** timer — the answer time limit (t1999), if the caller set one. */
  pending = new Map<number, Pending>();
  /**
   * The tabs this program has told to end and that have not ended yet: the daemon counts them as alive for about a second,
   * and a text put into one is lost (#385).
   */
  ending = new Set<string>();
  /** The channel is closed: requests are refused at once (t191). */
  closed = false;

  constructor(sock: net.Socket) {
    super();
    this.sock = sock;
    // Strings, not Buffer (t2099): otherwise a UTF-8 letter on the join of 64 KB chunks turns into the replacement character.
    sock.setEncoding('utf8');
    sock.on(
      'data',
      lineReader((msg: any) => this.onMessage(msg)),
    );
    sock.on('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('канал к демону закрыт'));
      }
      this.pending.clear();
      this.emit('close');
    });
    sock.on('error', () => {});
  }

  onMessage(msg: any): void {
    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      // No entry means the answer came late: the limit passed and the caller has already been refused (t1999).
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      // sync runs at once, before the next frames are parsed: attach needs the snapshot before the live output.
      if (p.sync) p.sync(msg);
      if (msg.ok) p.resolve(msg);
      else p.reject(Object.assign(new Error(msg.error), { reply: msg }));
    } else if (msg.ev) {
      if (msg.ev === 'exit') this.ending.delete(msg.sid);
      this.emit(msg.ev, msg);
    }
  }

  /**
   * A request with an answer. ms is the answer time limit (t1999); without it the request waits until the daemon
   * answers or the channel closes. On the limit it is refused with code 'timeout' and forgotten.
   */
  request(cmd: string, fields: Record<string, any> = {}, sync?: (msg: any) => void, ms?: number): Promise<any> {
    if (this.closed || this.sock.destroyed) return Promise.reject(new Error('канал к демону закрыт'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const p: Pending = { resolve, reject, sync };
      if (ms && ms > 0) {
        p.timer = setTimeout(() => {
          if (this.pending.get(id) !== p) return;
          this.pending.delete(id);
          reject(Object.assign(new Error(`демон не ответил за ${Math.round(ms / 1000)} с`), { code: 'timeout', cmd }));
        }, ms);
      }
      this.pending.set(id, p);
      if (cmd === 'kill') {
        const sid = String(fields.sid);
        this.ending.add(sid);
        // Refused: the tab lives on.
        p.reject = (e) => {
          this.ending.delete(sid);
          reject(e);
        };
      }
      this.sock.write(frame({ id, cmd, ...fields }));
    });
  }

  /** A request without an answer: key presses and resizes. */
  send(cmd: string, fields: Record<string, any> = {}): void {
    this.sock.write(frame({ cmd, ...fields }));
  }

  /** A terminal's output: the screen snapshot first, then the live output, with no gaps and no repeats. */
  async attach(
    sid: string,
    size: { cols?: number; rows?: number },
    onData: (data: string) => void,
  ): Promise<{ cols: any; rows: any; detach: () => void }> {
    let live = false;
    const handler = (m: any): void => {
      if (live && m.sid === sid) onData(m.data);
    };
    this.on('data', handler);
    try {
      const r = await this.request('attach', { sid, ...size }, (msg) => {
        if (msg.ok) {
          onData(msg.snapshot);
          live = true;
        }
      });
      return {
        cols: r.cols,
        rows: r.rows,
        detach: () => {
          this.off('data', handler);
          this.send('detach', { sid });
        },
      };
    } catch (e) {
      this.off('data', handler);
      throw e;
    }
  }

  close(): void {
    this.closed = true;
    this.sock.end();
  }
}

/** Connects one pipe and makes the client, before hello. null — nobody listens. */
export const openPipe = (pipe: string): Effect.Effect<DaemonClient | null> =>
  Effect.callback<DaemonClient | null>((resume) => {
    const sock = net.connect(pipe);
    const noDaemon = (): void => resume(Effect.succeed(null));
    sock.once('error', noDaemon);
    sock.once('connect', () => {
      sock.off('error', noDaemon);
      resume(Effect.succeed(new DaemonClient(sock)));
    });
  });

/** The ports of the link over a client: hello with no timer of its own (the link times it on the Effect clock). */
export function opened(c: DaemonClient): Opened {
  return {
    client: c,
    hello: (fields) =>
      Effect.tryPromise({
        try: () => c.request('hello', { ...fields }),
        catch: (e): HelloFailure => {
          const reply = (e as { reply?: Record<string, unknown> } | null)?.reply;
          return reply ? { _tag: 'reply', reply } : { _tag: 'closed' };
        },
      }),
    close: () => c.close(),
    destroy: () => {
      c.sock.destroy();
    },
  };
}

/** The live wire: the pipes of daemon/protocol.js. */
export const liveWire = Layer.succeed(DaemonWire, {
  pipes: LEGACY_PIPE ? [PIPE, LEGACY_PIPE] : [PIPE],
  readKey,
  open: (pipe) => Effect.map(openPipe(pipe), (c) => (c ? opened(c) : null)),
});

/**
 * Starts the daemon apart from this process, without a window (client.js spawnDaemon). On Windows through rundll32
 * (ShellExecute), so the daemon does not inherit the handles of Electron (spikes\quit-hang: a direct start from
 * Electron hung the exit 7 times out of 7).
 */
export function spawnDaemon(): string {
  const opts: SpawnOptions = {
    detached: true,
    stdio: 'ignore',
    // Otherwise the daemon holds the folder it was started from.
    cwd: os.homedir(),
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  };
  // D-012: the starter names its channel to the daemon on the command line. The file and the words: client.js.
  const args = client.daemonArgs(client.daemonEntry(), platform.channelOf(process.env));
  const rundll = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe');
  if (process.platform === 'win32' && fs.existsSync(rundll)) {
    spawn(rundll, ['shell32.dll,ShellExec_RunDLL', process.execPath, ...args], opts).unref();
    return 'rundll32';
  }
  spawn(process.execPath, args, opts).unref();
  return 'напрямую';
}

export const liveStarter = Layer.succeed(DaemonStarter, {
  spawn: Effect.try({
    try: spawnDaemon,
    catch: (e) =>
      (e as { code?: string } | null)?.code === 'nodaemon'
        ? new NoDaemonFile({ text: String((e as Error).message) })
        : new StartFailed({ error: e }),
  }),
});
