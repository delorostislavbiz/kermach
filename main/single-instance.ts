// A single program instance (t1261, d428). A channel of our own instead of app.requestSingleInstanceLock: on Windows Chromium kills the first program
// if its main thread does not respond for ~20 s (d427). Here a second launch only writes to the channel and exits: the kernel accepts the connection
// even without the main thread, and the first program reads the request when it is free.
// The channel is separate for each data folder: probes with another folder do not disturb the person's program.

import net from 'net';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

/** How long we wait for the first program's confirmation, ms: if it does not come, the request still lies in the channel. */
const ACK_MS = 3000;
/** How long we wait for the connection itself, ms. */
const CONNECT_MS = 10000;
const MAX_BYTES = 64 * 1024;

type Second = { project: string };

/** name: a prefix; 'terminalus' is the channel from before t1307 */
export function channelPath(dataDir: string, platform: string = process.platform, name = 'kermach'): string {
  const id = crypto.createHash('sha1').update(path.resolve(dataDir).toLowerCase()).digest('hex').slice(0, 12);
  if (platform === 'win32') return `\\\\.\\pipe\\${name}-main-${id}`;
  const p = path.posix.join(dataDir, 'main.sock');
  return Buffer.byteLength(p) <= 103 ? p : path.posix.join(os.tmpdir(), `${name}-main-${id}.sock`);
}

/** Tries to pass a request to the first program. */
function send(chan: string, msg: object): Promise<'sent' | 'none'> {
  return new Promise((resolve) => {
    const s = net.connect(chan);
    let done = false;
    const end = (r: 'sent' | 'none'): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      s.destroy();
      resolve(r);
    };
    // The confirmation timer starts only after the connection: while the channel is busy with other requests, the connection waits, and the request must not be lost.
    let timer = setTimeout(() => end('none'), CONNECT_MS);
    s.on('error', () => end('none'));
    s.on('connect', () => {
      clearTimeout(timer);
      timer = setTimeout(() => end('sent'), ACK_MS);
      s.write(JSON.stringify(msg) + '\n');
    });
    s.on('data', () => end('sent'));
    s.on('close', () => end('sent'));
  });
}

/**
 * The first launch gives true: the channel is open, and requests of second launches go to onSecond. Otherwise the request was passed to the first one and the result is false.
 */
export async function acquire({
  dataDir,
  project,
  log,
}: {
  dataDir: string;
  project: string;
  log: (m: string) => void;
}): Promise<boolean> {
  const chan = channelPath(dataDir);
  // A program from before t1307 listens on the channel with the old prefix: if it is open, the request goes to it and a second instance is not needed. If there is no channel, the answer comes at once.
  const old = channelPath(dataDir, process.platform, 'terminalus');
  if (old !== chan && (await send(old, { project })) === 'sent') return false;
  for (let i = 0; i < 5; i++) {
    if ((await send(chan, { project })) === 'sent') return false;
    // Nobody is listening. A socket file left by a crashed program prevents listening, so we remove it (on Windows the channel disappears by itself).
    if (process.platform !== 'win32') {
      try {
        fs.unlinkSync(chan);
      } catch {
        // no socket file
      }
    }
    const ok = await new Promise<boolean>((resolve) => {
      const srv = net.createServer(onConnection);
      srv.once('error', () => resolve(false));
      srv.listen(chan, () => {
        srv.removeAllListeners('error');
        srv.on('error', (e) => log(`канал одного экземпляра: ${String(e)}`));
        resolve(true);
      });
    });
    if (ok) return true;
    // Taken: another launch got there first, so we pass the request to it.
  }
  // Two programs on one data folder are worse than a launch that did not happen, so we exit.
  log('канал одного экземпляра не открылся и не принимает запросы — запуск отменён');
  return false;
}

let handler: ((m: Second) => void) | null = null;
const pending: Second[] = [];

function deliver(m: Second): void {
  if (handler) handler(m);
  else pending.push(m);
}

function onConnection(sock: net.Socket): void {
  let buf = '';
  sock.setEncoding('utf8');
  sock.on('error', () => {});
  sock.on('data', (chunk: string) => {
    buf += chunk;
    if (buf.length > MAX_BYTES) {
      sock.destroy();
      return;
    }
    const nl = buf.indexOf('\n');
    if (nl < 0) return;
    try {
      const m = JSON.parse(buf.slice(0, nl));
      deliver({ project: m && typeof m.project === 'string' ? m.project : '' });
    } catch {
      // not a request: answered all the same
    }
    sock.end('ok\n');
  });
}

/** A subscription to requests of second launches; those that came earlier are delivered at once. */
export function onSecond(fn: (m: Second) => void): void {
  handler = fn;
  while (pending.length) fn(pending.shift() as Second);
}
