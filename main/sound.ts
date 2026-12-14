// Sound: the agent finished a reply, asks for permission, or stopped with an error (t15). The main process plays it (decision t12):
// the sound does not depend on which window is open. No windows means the program has exited (t176) and nobody is there to hear it: there is no tray icon any more.
// The source is the daemon event { ev: 'state', sid, state, by }. One event, one sound. The daemon sends it on a state change,
// and for a hook and OSC 9 every time, even if the state is already set (except "working"): otherwise the sound was lost when the title or the input got ahead of the agent (t129).
// Only what the agent itself said sounds: by = hook (Claude) or osc9 (Codex). by = input is the person's reply,
// by = title is a guess from the title; neither gives a sound (t13). The exception is loud: true: an agent without hooks (grok, gemini…),
// for which the title is the only voice; the daemon marks "ready" so only after "working" lasting more than 1.5 s (t338).
// If the agent's project window is in focus, we stay silent: the person is looking anyway (the same in Orca, suppressWhenFocused; t48).
// The same trigger lights the taskbar signal, or the dot on the tray icon (attention.js, t108).
// The sound is a system one (shell.beep: the Windows default sound), with no files, windows or processes.
// KERMACH_SOUND=0 is the off switch for probes: the event is written to the journal but does not sound.
// A data folder of its own (KERMACH_DATA) without KERMACH_SOUND=1 also does not sound, and the "playing" journal line stays (t1770).
// The sound setting (settings.js, t181) is read on every event: if it is off, there is no sound, and the flashing stays.
// The same trigger shows a Windows notification (notify.js, t151), after the flashing and before the sound checks: it has its own setting.

import path from 'node:path';
import { projectId } from './projects.ts';
import { projectOf, windowFor } from './project-window.ts';
import { raise } from './attention.ts';
import { get as settingsNow } from './settings.ts';
import { forget, show } from './notify.ts';
import { shownTitle } from './tab-look.ts';
import type { DaemonClient } from './daemon-wire.ts';
/** A program variable: KERMACH_<name>, if absent TERMINALUS_<name> as before t1307 (platform.envOf). */
const ENV = (n: string): string | undefined => require('../daemon/platform').envOf(process.env, n);

/** What the sound takes from Electron: the system beep (shell.beep). The live one is adapters/electron/signals.ts. */
export interface Beeper {
  beep(): void;
}
/** The live beeper, loaded at the first beep (Migration 04 part B, item 14). */
let beeper: Beeper | null = null;
const beep = (): void =>
  (beeper ??= (require('./adapters/electron/signals') as typeof import('./adapters/electron/signals.ts'))
    .beeper).beep();

/**
 * The states that sound a signal, and their word in main.log. Not working: the agent started work and does not wait for the person.
 * The words avoid "error" and its Russian equivalent: probes count such main.log lines as program errors.
 */
const LOUD_STATES = new Map([
  ['done', 'закончил'],
  ['waiting', 'ждёт ответа'],
  ['error', 'оборвался'],
]);
/** Where an event must come from in order to sound. */
const LOUD_BY = new Set(['hook', 'osc9']);

/**
 * Tabs whose question is now with the main session (t2019): the Roadmap plugin marks a map agent's tab while the map's question goes only to the main session.
 * Such a tab neither sounds, flashes nor shows a notification. The plugin sets and clears the mark (hush); here we only skip.
 */
const hushed = new Set<string>();
/** Mark a tab (on) or clear the mark. */
export function hush(sid: string, on: boolean): void {
  if (!sid || hushed.has(sid) === !!on) return;
  if (on) hushed.add(sid);
  else hushed.delete(sid);
  for (const fn of hushSubs)
    try {
      fn(sid, !!on);
    } catch {
      /* a subscriber failed; we still notify the others */
    }
}
/**
 * Subscribers to a mark change (t2125): the "waiting for an answer" counters (the History badge, the Projects window, the Projects section on the left) are recomputed.
 */
const hushSubs = new Set<(sid: string, on: boolean) => void>();
/** The tab's question is now only with the main session (t2125): the "waiting for an answer" counters do not count it. */
export function isHushed(sid: string): boolean {
  return !!sid && hushed.has(String(sid));
}
/** Subscribe to a mark change; returns the unsubscribe function. */
export function onHush(fn: (sid: string, on: boolean) => void): () => void {
  hushSubs.add(fn);
  return () => {
    hushSubs.delete(fn);
  };
}

/** Clients the sound is already attached to: a repeated attach of the same client does not double the sound. */
const attached = new WeakSet<object>();

/**
 * The project window is in view and in focus. Minimized, unfocused or absent gives false.
 * @param project the project folder from the daemon's terminal
 */
function projectFocused(project: string): boolean {
  const w = project ? windowFor(projectId(project)) : null;
  return !!w && !w.isMinimized() && w.isFocused();
}

/**
 * Names for a notification: the project as in the project window (the name from the Projects window), the folder name if there is no window; the tab as on its label.
 * @param s a terminal from the daemon's list; none means the project is unknown
 */
function names(s: any): { project: string; name: string; tab: string } {
  if (!s) return { project: '', name: 'Kermach', tab: '' };
  const w = s.project ? windowFor(projectId(s.project)) : null;
  const p = w ? projectOf(w.webContents) : null;
  // The tab name is the same as on its label (tab-look.js, t645).
  return {
    project: s.project || '',
    name: (p && p.name) || path.basename(s.project || '') || 'Kermach',
    tab: shownTitle(s),
  };
}

/**
 * Attach the sound to the daemon's events. It may be called for every new client, for example after a reconnection (t125).
 */
export function attach(client: DaemonClient, c: { log: (msg: string) => void }): void {
  if (attached.has(client)) return;
  attached.add(client);
  const off = ENV('SOUND') === '0';
  // A probe with a data folder of its own and no explicit KERMACH_SOUND=1 does not call shell.beep, and the journal is written as usual (t1770):
  // probes removed the switch and loaded the real main.js, and Rostislav heard their signals. The rule is the same as for notifications (notify.js testing()).
  const quiet = !off && !!ENV('DATA') && ENV('SOUND') !== '1';
  if (off) c.log('звук: выключен переменной KERMACH_SOUND=0');
  client.on('exit', (m: any) => {
    if (m && m.sid) {
      forget(m.sid);
      hush(m.sid, false);
    }
  });
  client.on('state', (m: any) => {
    if (!LOUD_STATES.has(m.state)) return;
    const what = `${m.sid} ${LOUD_STATES.get(m.state)} (${m.by})`;
    if (!LOUD_BY.has(m.by) && !m.loud) {
      c.log(`звук: ${what} — не звучит, не от агента`);
      return;
    }
    if (hushed.has(m.sid)) {
      c.log(`звук: ${what} — молчу, вопрос карты у главной сессии`);
      return;
    }
    // The terminal's project comes from the daemon's list: the state event holds only the terminal id.
    client
      .request('list')
      .then((r: any) => {
        const s = (r.sessions || []).find((x: any) => x.sid === m.sid);
        // A hidden tab (t1059) that waits for an answer or crashed is not visible in the window, so the window's focus does not mute it (t1061).
        const hidden = !!(s && s.meta && s.meta.hidden) && m.state !== 'done';
        if (s && !hidden && projectFocused(s.project)) {
          c.log(`звук: ${what} — молчу, окно проекта в фокусе`);
          return;
        }
        // The taskbar flashing or the tray dot (t108) works also when the sound is off: it is another channel.
        raise(s ? s.project : '', what, c.log);
        // A throw in the notification (names, dictionary, Electron) does not mute the sound (t681).
        try {
          show({ sid: m.sid, state: m.state, ...names(s), hidden, on: settingsNow().notify !== false }, what, c.log);
        } catch (e) {
          c.log(`уведомление: ${what} — не показано: ${e instanceof Error ? e.message : e}`);
        }
        if (off) {
          c.log(`звук: ${what} — выключен для проверки`);
          return;
        }
        if (!settingsNow().sound) {
          c.log(`звук: ${what} — выключен настройкой`);
          return;
        }
        if (!quiet) beep();
        c.log(`звук: ${what} — играю`);
      })
      .catch((e: any) => c.log(`звук: ${what} — проект не узнан, звук пропущен: ${e}`));
  });
}

/** A test sound, for checking by ear. */
export function test(): void {
  beep();
}
