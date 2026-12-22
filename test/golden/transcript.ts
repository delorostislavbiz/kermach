// Transcripts (plan 6.4): every frame of one scripted conversation with a daemon is recorded as
// {dir: 'c2d' | 'd2c' | 'hook', msg}, volatile values are replaced by placeholders, and the result is compared with a
// baseline recorded from the legacy daemon — not line by line but by meaning: each request with its reply, the events
// of a terminal in their order, the hook posts with their HTTP status.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { DATA, PIPE, ROOT, waitFor } from './harness.ts';

export type Dir = 'c2d' | 'd2c' | 'hook';
export interface Frame {
  dir: Dir;
  msg: any;
}

export const BASELINES = path.join(ROOT, 'test', 'golden', 'transcripts');

/** A recorded connection on the raw pipe: every line sent and received is a frame. */
export interface Recorder {
  frames: Frame[];
  /** Send a request, wait for its reply. */
  request: (cmd: string, fields?: Record<string, unknown>) => Promise<any>;
  /** POST a hook event to the receiver; the frame holds the body and the HTTP status. */
  hook: (o: { port: number; token: string; tab: string }, body: Record<string, unknown>) => Promise<number>;
  closed: () => boolean;
  end: () => void;
}

export function record(): Promise<Recorder> {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PIPE);
    const frames: Frame[] = [];
    let buf = '';
    let closed = false;
    let id = 0;
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line) frames.push({ dir: 'd2c', msg: JSON.parse(line) });
      }
    });
    sock.on('close', () => (closed = true));
    sock.once('error', reject);
    sock.once('connect', () =>
      resolve({
        frames,
        request: async (cmd, fields = {}) => {
          const msg = { id: ++id, cmd, ...fields };
          frames.push({ dir: 'c2d', msg });
          sock.write(JSON.stringify(msg) + '\n');
          const mine = (f: Frame): boolean => f.dir === 'd2c' && f.msg.id === msg.id;
          await waitFor(() => frames.some(mine) || closed, 15000, 10);
          return frames.find(mine)?.msg;
        },
        hook: (o, body) =>
          new Promise<number>((res, rej) => {
            const req = http.request(
              {
                host: '127.0.0.1',
                port: o.port,
                path: '/hook/claude',
                method: 'POST',
                headers: { 'x-kermach-token': o.token, 'x-kermach-tab': o.tab, 'content-type': 'application/json' },
              },
              (r) => {
                r.resume();
                r.on('end', () => {
                  frames.push({ dir: 'hook', msg: { body, status: r.statusCode } });
                  res(r.statusCode ?? 0);
                });
              },
            );
            req.on('error', rej);
            req.end(JSON.stringify(body));
          }),
        closed: () => closed,
        end: () => sock.destroy(),
      }),
    );
  });
}

const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g;
// Any absolute Windows path, with either slash: folders differ from machine to machine (short names, drive, user).
const WIN_PATH = /(?<![A-Za-z])[A-Za-z]:[\\/][^"'\n\r<>|*?]*/g;
const NUMBER_KEYS = /^(pid|port|at|stateAt|createdAt|startedAt|ms|since|idleMs|bytes)$|At$|Pid$/;

/** Placeholders instead of what differs from run to run and from machine to machine. */
export function normalize(frames: Frame[], secrets: Record<string, string>): Frame[] {
  const sids = new Map<string, string>();
  // The longest first: the port is five digits and can stand inside the id of the conversation.
  const named = Object.entries(secrets).sort(([, a], [, b]) => b.length - a.length);
  const text = (s: string): string => {
    // The hashes and the ids of the tabs first: the digits of the port can stand inside one, and a cut value is no longer
    // known (#323). No secret of a run holds the id of a tab: the key and the token are hex, the conversation's id is fixed.
    let out = s.replace(/sha256:[0-9a-f]{64}/g, 'sha256:<hash>');
    for (const [sid, name] of sids) out = out.split(sid).join(name);
    for (const [name, value] of named) if (value) out = out.split(value).join(`<${name}>`);
    return out.replace(TIME, '<time>').replace(WIN_PATH, '<path>');
  };
  const walk = (v: any, key = ''): any => {
    if (typeof v === 'string') return text(v);
    if (typeof v === 'number') return NUMBER_KEYS.test(key) ? `<${key}>` : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  // Terminal ids in the order the daemon names them.
  const see = (v: any): void => {
    if (!v || typeof v !== 'object') return;
    if (typeof v.sid === 'string' && v.sid && !sids.has(v.sid)) sids.set(v.sid, `<sid${sids.size + 1}>`);
    for (const x of Object.values(v)) see(x);
  };
  for (const f of frames) if (f.dir === 'd2c') see(f.msg);
  return frames.map((f) => ({ dir: f.dir, msg: walk(f.msg) }));
}

/** Screen text of `read`: only the lines with the marker; the shell prompt in front of a command is a placeholder. */
export const markerLines = (screenText: string, marker: string): string[] =>
  String(screenText)
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.includes(marker))
    .map((l) => l.replace(/^.*>(?=\S)/, '<prompt>'));

export interface Meaning {
  /** Each request with its reply, in the order of the requests. */
  calls: { cmd: string; request: any; reply: any }[];
  /** Events per terminal in their order; output chunks (`data`) are not compared — the screen is, through `read`. */
  events: Record<string, any[]>;
  /** Events that name no terminal. */
  other: any[];
  hooks: any[];
}

/** What a transcript means (plan 6.4: "per-terminal order and fields"). */
export function meaning(frames: Frame[], marker: string): Meaning {
  const out: Meaning = { calls: [], events: {}, other: [], hooks: [] };
  const strip = (m: any): any => {
    const { id: _id, ...rest } = m;
    // Screen text holds the banner of the shell with the Windows version: only the lines of the script are compared.
    if (typeof rest.text === 'string') rest.text = markerLines(rest.text, marker);
    return rest;
  };
  for (const f of frames) {
    if (f.dir === 'hook') out.hooks.push(f.msg);
    else if (f.dir === 'c2d') {
      const reply = frames.find((x) => x.dir === 'd2c' && x.msg.id === f.msg.id);
      const { cmd, ...request } = strip(f.msg);
      out.calls.push({ cmd, request, reply: reply ? strip(reply.msg) : null });
    } else if (f.msg.id === undefined) {
      if (f.msg.ev === 'data') continue;
      const sid = f.msg.sid ?? f.msg.session?.sid;
      if (typeof sid === 'string') (out.events[sid] ??= []).push(f.msg);
      else out.other.push(f.msg);
    }
  }
  return out;
}

export const readBaseline = (name: string): Frame[] =>
  fs
    .readFileSync(path.join(BASELINES, `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

export function writeBaseline(name: string, frames: Frame[]): void {
  fs.mkdirSync(BASELINES, { recursive: true });
  fs.writeFileSync(path.join(BASELINES, `${name}.jsonl`), frames.map((f) => JSON.stringify(f)).join('\n') + '\n');
}

export const daemonKey = (): string => fs.readFileSync(path.join(DATA, 'daemon.key'), 'utf8').trim();
