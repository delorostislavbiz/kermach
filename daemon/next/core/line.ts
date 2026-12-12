// Pure core (plan 03 S6b): what the daemon does with a line of a client — the `hello` gate, the stop in progress,
// "no such terminal", and the 14 commands. `line(client, msg, facts)` returns the client as it is after the line and a
// list of commands; the one who runs the list (Daemon.ts) does them in order and stops at the first that throws, as the
// daemon always did. No socket, no tab, no clock here: what the daemon knows at this turn comes in `facts`.
//
// One message is one step. Where the answer needs a tab as it is *after* its own steps (the description after
// `update`, the kind after `runs`), the list ends with `Next`: the one who runs the list gives that message back to
// `line` at once, in the same turn, and the facts are read anew.
//
// The answers of the long commands — `read`, the snapshot of `attach`, `create` after the folder is checked, the check
// of the Codex hook — are written where they always were, when the work is done; they are commands here, not signals.
import { readCommand } from './command.ts';
import { readHello } from './hello.ts';
import { asleep } from './life.ts';
import { mergeMeta } from './merge-meta.ts';
import type { Tab } from './tab.ts';
import { agentOf, type TabMsg } from './update.ts';

/** What the daemon remembers of a connection. */
export interface Client {
  readonly ready: boolean;
  readonly role: string;
  readonly name: string;
}

/** A tab as the daemon sees it at this turn. */
export interface TabView {
  readonly tab: Tab;
  /** What the windows are told about the tab (`infoOf`). */
  readonly info: () => unknown;
}

/** The facts of the turn. */
export interface LineFacts {
  readonly now: number;
  /** The version of the protocol and the key of the channel: the `hello` gate. */
  readonly version: number;
  readonly key: string;
  readonly pid: number;
  readonly hooksSettings: string;
  readonly codexHookArgs: readonly string[];
  /** The daemon is stopping: only `shutdown` passes (t1027). */
  readonly stopping: boolean;
  /** The sleep threshold of Claude tabs, minutes; `sleepEnv` — the one from the environment, which wins. */
  readonly sleepMin: number;
  readonly sleepEnv: number | null;
  readonly defaultCwd: () => string;
  readonly home: string;
  readonly tab: (sid: unknown) => TabView | undefined;
  /** What `list` answers: the tabs whose number is known (t909). */
  readonly listed: () => readonly unknown[];
}

export type LineMsg =
  /** A line of the client, after JSON.parse. */
  | { readonly _tag: 'Line'; readonly msg: any }
  /** `update`: the fields are in the tab; the kind may have changed. */
  | {
      readonly _tag: 'Described';
      readonly id: unknown;
      readonly sid: unknown;
      readonly was: string;
      readonly titleGiven: boolean;
    }
  /** `update`: the tab is as it will be told. */
  | { readonly _tag: 'Tell'; readonly id: unknown; readonly sid: unknown }
  /** `runs`: the tab has taken the word of the window. */
  | { readonly _tag: 'RunsSet'; readonly id: unknown; readonly sid: unknown };

export type LineCommand =
  /** To the client of the line. */
  | { readonly _tag: 'Reply'; readonly id: unknown; readonly data?: object }
  | { readonly _tag: 'Fail'; readonly id: unknown; readonly error: string }
  | { readonly _tag: 'Send'; readonly msg: unknown }
  /** Close the connection. */
  | { readonly _tag: 'End' }
  | { readonly _tag: 'Log'; readonly line: string }
  /** The role of a client is known now: is the daemon idle. */
  | { readonly _tag: 'CheckIdle' }
  /** A message for a tab (core/update.ts). */
  | { readonly _tag: 'Tab'; readonly sid: unknown; readonly msg: TabMsg }
  /** `create`: look at the folder, off the dispatcher; the tab is made when the answer comes. */
  | { readonly _tag: 'CheckDir'; readonly id: unknown; readonly msg: any }
  /** The long ones: their answers are written when the screen has parsed what was written before. */
  | { readonly _tag: 'Read'; readonly id: unknown; readonly sid: unknown; readonly format: string | undefined }
  | { readonly _tag: 'Attach'; readonly id: unknown; readonly sid: unknown }
  | { readonly _tag: 'Detach'; readonly sid: unknown }
  | { readonly _tag: 'Persist' }
  | { readonly _tag: 'Broadcast'; readonly msg: unknown }
  /** Kill the tree of the tab; its exit ends it. */
  | { readonly _tag: 'Kill'; readonly sid: unknown }
  /** An asleep tab (t1751): there is no process, no exit will come — close it at once. */
  | { readonly _tag: 'EndAsleep'; readonly sid: unknown }
  /** A new sleep threshold: remember it and plan the looks again. */
  | { readonly _tag: 'SleepMin'; readonly min: number }
  | {
      readonly _tag: 'CheckCodexHook';
      readonly id: unknown;
      readonly file: string;
      readonly pre: readonly string[];
      readonly cwd: string;
      readonly again: boolean;
    }
  | { readonly _tag: 'Shutdown' }
  /** A continuation: back to `line` at once, before anything else. */
  | { readonly _tag: 'Next'; readonly msg: LineMsg };

export interface LineStep {
  readonly client: Client;
  readonly commands: readonly LineCommand[];
}

const reply = (id: unknown, data?: object): LineCommand => (data ? { _tag: 'Reply', id, data } : { _tag: 'Reply', id });
const fail = (id: unknown, error: string): LineCommand => ({ _tag: 'Fail', id, error });
const tabMsg = (sid: unknown, msg: TabMsg): LineCommand => ({ _tag: 'Tab', sid, msg });

/** The first request of a connection. */
function hello(client: Client, msg: any, f: LineFacts): LineStep {
  const id = msg && msg.id;
  const who = readHello(msg, f.version, f.key);
  if ('_tag' in who) {
    switch (who._tag) {
      case 'HelloFirst':
        return { client, commands: [fail(id, 'сначала hello')] };
      case 'VersionMismatch':
        return {
          client,
          commands: [
            { _tag: 'Log', line: `отказал клиенту: версия договора ${who.got}, у демона ${who.own}` },
            { _tag: 'Send', msg: { id, ok: false, error: 'version', v: who.own } },
            { _tag: 'End' },
          ],
        };
      case 'BadKey':
        return {
          client,
          commands: [
            // The key itself is not written to the journal (t33-hooks: 64 hex characters in daemon.log fail the check).
            {
              _tag: 'Log',
              line: `отказал клиенту ${who.role} ${who.name}: ${who.given ? 'чужой ключ канала' : 'без ключа канала'}`,
            },
            { _tag: 'Send', msg: { id, ok: false, error: 'key' } },
            { _tag: 'End' },
          ],
        };
    }
  }
  const answer = reply(id, {
    v: f.version,
    pid: f.pid,
    hooksSettings: f.hooksSettings,
    codexHookArgs: f.codexHookArgs,
  });
  return {
    client: { ready: true, role: who.role, name: who.name },
    // The role is known only here — recount the idle state.
    commands: who.role === 'tray' ? [{ _tag: 'CheckIdle' }, answer] : [answer],
  };
}

function command(client: Client, msg: any, f: LineFacts): readonly LineCommand[] {
  const id = msg && msg.id;
  const cmd = msg && msg.cmd;
  // The daemon is stopping: only shutdown passes (t1027).
  if (f.stopping && cmd !== 'shutdown') return [fail(id, 'демон останавливается')];
  const sid = msg.sid;
  const s = f.tab(sid);
  // The fields of a command are read in one place (core/command.ts) — leniently, as the previous daemon did.
  const q = readCommand(msg);
  switch (q.cmd) {
    case 'error':
      return [fail(id, q.error)];
    // A terminal without the number of its root is not in the list (t909).
    case 'list':
      return [reply(id, { sessions: f.listed() })];
    case 'create':
      // Not in this turn: a network folder may answer for seconds, and the signal queue is one for all tabs.
      return [{ _tag: 'CheckDir', id, msg: { ...msg, cwd: msg.cwd || f.defaultCwd() } }];
    case 'shutdown':
      return [
        { _tag: 'Log', line: `остановка по просьбе клиента ${client.role} ${client.name}` },
        reply(id),
        { _tag: 'Shutdown' },
      ];
    // The sleep threshold of Claude tabs from the settings (t1771): minutes, 0 — do not put to sleep. The environment variable wins — the reply says whose number it is.
    case 'sleep': {
      const words = (n: number): string => (n ? `${n} мин` : 'не усыплять');
      const changes = f.sleepEnv === null && q.min !== f.sleepMin;
      const answer = reply(id, { min: changes ? q.min : f.sleepMin, env: f.sleepEnv !== null });
      return changes
        ? [
            {
              _tag: 'Log',
              line: `порог сна вкладок Claude: ${words(q.min)} (было ${words(f.sleepMin)}), клиент ${client.role} ${client.name}`,
            },
            { _tag: 'SleepMin', min: q.min },
            answer,
          ]
        : [answer];
    }
    // The flags of the Codex hook, checked against Codex itself (t797).
    case 'codexHook':
      if (!f.codexHookArgs.length)
        return [
          reply(id, {
            args: [],
            check: { args: [], state: 'off', version: '', why: 'у демона нет хука Codex', at: f.now },
          }),
        ];
      if (!q.file) return [fail(id, 'нет программы Codex')];
      return [{ _tag: 'CheckCodexHook', id, file: q.file, pre: q.pre, cwd: q.cwd || f.home, again: q.again }];
    case 'unknown':
      return [fail(id, `неизвестная команда ${cmd}`)];
  }
  // The rest are commands of a tab (attach, detach, read, write, resize, update, kill, seen, runs).
  if (!s) return [fail(id, `нет терминала ${sid}`)];
  switch (q.cmd) {
    case 'write':
      return [tabMsg(sid, { _tag: 'Input', data: q.data }), reply(id)];
    case 'read':
      return [{ _tag: 'Read', id, sid, format: q.format as string | undefined }];
    case 'attach':
      return [
        ...(q.size ? [tabMsg(sid, { _tag: 'Resize', cols: q.size.cols, rows: q.size.rows })] : []),
        { _tag: 'Attach', id, sid },
      ];
    case 'detach':
      return [{ _tag: 'Detach', sid }, reply(id)];
    case 'resize':
      return [tabMsg(sid, { _tag: 'Resize', cols: q.cols, rows: q.rows }), reply(id)];
    case 'update':
      return [
        ...q.fields.map(([k, v]) => tabMsg(sid, { _tag: 'Desc', fields: { [k]: v } })),
        // The fields above do not touch `meta`: what is merged is the meta the tab has now.
        ...(q.meta ? [tabMsg(sid, { _tag: 'Desc', fields: { meta: mergeMeta(s.tab.desc.meta || {}, q.meta) } })] : []),
        { _tag: 'Next', msg: { _tag: 'Described', id, sid, was: agentOf(s.tab), titleGiven: q.titleGiven } },
      ];
    // The window recognized an agent in a plain terminal, or its exit (t1858).
    case 'runs':
      return [tabMsg(sid, { _tag: 'SetRuns', kind: q.runs }), { _tag: 'Next', msg: { _tag: 'RunsSet', id, sid } }];
    // The window opened the tab on the screen (t1470): the "unseen" mark is cleared. Broadcast only on a change.
    case 'seen':
      return s.tab.unseen
        ? [tabMsg(sid, { _tag: 'Seen' }), { _tag: 'Broadcast', msg: { ev: 'seen', sid: s.tab.sid } }, reply(id)]
        : [reply(id)];
    case 'kill':
      return [asleep(s.tab.life) ? { _tag: 'EndAsleep', sid } : { _tag: 'Kill', sid }, reply(id)];
  }
}

/** One step of the daemon for one client. May throw on a line that is not an object: the caller answers with the "daemon error" reply. */
export function line(client: Client, m: LineMsg, f: LineFacts): LineStep {
  switch (m._tag) {
    case 'Line':
      return client.ready ? { client, commands: command(client, m.msg, f) } : hello(client, m.msg, f);
    case 'Described': {
      const s = f.tab(m.sid);
      if (!s) return { client, commands: [] };
      return {
        client,
        commands: [
          ...(m.was !== agentOf(s.tab) ? [tabMsg(m.sid, { _tag: 'KindChanged', was: m.was })] : []),
          // A name given by hand outweighs the title set by the program.
          ...(m.titleGiven ? [tabMsg(m.sid, { _tag: 'Desc', fields: { titleManual: true } })] : []),
          { _tag: 'Persist' },
          { _tag: 'Next', msg: { _tag: 'Tell', id: m.id, sid: m.sid } },
        ],
      };
    }
    case 'Tell': {
      const s = f.tab(m.sid);
      if (!s) return { client, commands: [] };
      const session = s.info();
      return { client, commands: [{ _tag: 'Broadcast', msg: { ev: 'updated', session } }, reply(m.id, { session })] };
    }
    case 'RunsSet': {
      const s = f.tab(m.sid);
      if (!s) return { client, commands: [] };
      return { client, commands: [reply(m.id, { runs: s.tab.runs })] };
    }
  }
}
