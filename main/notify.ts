// A Windows notification "the agent finished, is waiting for an answer, or broke off" (t151). The trigger and the decision whether to show it are in sound.js:
// only from the agent (hook, osc9 or loud), with the project window not in focus. Here are the text, the display and the click.
// As in Orca (ref\orca-out\main\index.js, Ufi and Jfi): an Electron Notification, and a click brings the project window and its tab to the screen.
// Differences from Orca: the text has no last reply of the agent (the daemon does not send it); there is no 5 s pause between a project's notifications:
// a new notification of the same tab replaces the old one, and different tabs have their own, so it is visible which one finished.
// The notification has no sound (silent): the sound is played by sound.js under its own setting.
// KERMACH_TOAST=0 is the off switch for probes: a line with the title and text is written to the journal, and no notification is shown.
// A data folder of its own (KERMACH_DATA) also keeps silent unless KERMACH_TOAST=1 (t681): only probes set it (daemon\protocol.js),
// and a probe started by hand without the gate would otherwise put a notification on the screen.
// The notifications setting (settings.js) is read on every event: if it is off, nothing is shown, while flashing and sound live by their own settings.
// Windows shows a notification only if the program's ID is registered (t712): register() at launch, toast-reg.js.
// The first notification waits for the key to be written (t1201, d241): otherwise Windows would show it without a name and an icon.
// The key and the CLSID are written only by a built program (app.isPackaged, d71): running electron.exe from node_modules does not overwrite the keys of Kermach.exe.
// And only by the key's owner (whoOwns, t1857): a built probe from Mac\ or spikes\ does not overwrite the working copy's key and shows no notifications.

import path from 'path';
import { TARGETS } from './paths.ts';
import * as i18n from './i18n.ts';
import * as toastReg from './toast-reg.ts';
/** A program variable: KERMACH_<name>, if absent TERMINALUS_<name> as before t1307 (platform.envOf). */
const ENV = (n: string) => require('../daemon/platform').envOf(process.env, n);

/** A notification on the screen (Electron's Notification). */
export interface Toast {
  on(ev: 'click', fn: () => void): unknown;
  on(ev: 'failed', fn: (e: unknown, why: string) => void): unknown;
  show(): void;
  close(): void;
}
/**
 * What the notifications take from Electron (Migration 04 part B, item 14): the app's name and whether it is built, the
 * activator CLSID, and Notification. The live one is adapters/electron/signals.ts; a probe gives a fake.
 */
export interface Toasts {
  /** app.getName(). */
  appName(): string;
  /** app.isPackaged. */
  packaged(): boolean;
  /** app.setToastActivatorCLSID. */
  setActivator(clsid: string): void;
  /** Notification is there and the system supports it (Notification.isSupported). */
  supported(): boolean;
  /** new Notification(o). */
  create(o: { title: string; body: string; silent: boolean }): Toast;
}
/**
 * What the key owner check takes from the file system (item 22 of Migration 04): whether a file is there. The live one is
 * adapters/node/files.ts, loaded at the first use; a probe gives `dep.exists` to whoOwns.
 */
export interface KeyFiles {
  /** fs.existsSync. */
  exists(file: string): boolean;
}
const keyFiles = (): KeyFiles => (require('./adapters/node/files') as typeof import('./adapters/node/files.ts')).files;
/** The live notifications, loaded at the first use, as Electron was. */
let live: Toasts | null = null;
const toasts = (): Toasts =>
  (live ??= (require('./adapters/electron/signals') as typeof import('./adapters/electron/signals.ts')).toasts);

/**
 * A permanent CLSID of the "activator", the COM object through which Windows hands the program a click from the notification centre.
 * Without app.setToastActivatorCLSID Electron takes a random one on every launch and writes a new key every time,
 * HKCU\Software\Classes\CLSID\{…} (windows_toast_activator.cc, EnsureCLSIDRegistry), so the keys pile up.
 */
const STABLE_CLSID = '{602C9370-B98D-4766-9DF6-39345CD61D2F}';
// Channel "next" (plan 5.3) has its own CLSID: Electron writes HKCU\Software\Classes\CLSID\{…}\LocalServer32 with the exe path,
// so one CLSID for two installed builds would send clicks on the stable app's notifications to whichever build started last.
const NEXT_CLSID = '{DD7D7231-F943-49EA-A79D-DC0E29B5A8B1}';
/** Activator CLSID of a channel. */
const clsidOf = (channel: string): string => (channel === 'next' ? NEXT_CLSID : STABLE_CLSID);
const TOAST_CLSID = clsidOf(require('../daemon/protocol').CHANNEL);

/**
 * The notification ID is the one Electron 44 takes by itself: "electron.app.<ProductName from the exe properties>" (shell\common\application_info_win.cc).
 * Electron sets it on the process at the first notification; we do not call app.setAppUserModelId: an ID from the first window would change the taskbar button
 * of the Projects window and unpin it (t396). The exe's ProductName and the productName of package.json are both "Kermach".
 * Under electron.exe from node_modules (probes) Electron takes "electron.app.Electron", where notifications stay silent (testing).
 */
const toastId = () => `electron.app.${toasts().appName()}`;

/**
 * Program launch, Windows only: the permanent CLSID and the notification ID key with a name and an icon. Before the first notification.
 * In probes the key is not written, only a journal line. owns says who owns the key (by default whoOwns, which reads the registry);
 * a probe substitutes its own, so as not to depend on the machine's registry.
 */
function register({
  log,
  owns = whoOwns,
}: {
  log: (msg: string) => void;
  owns?: (id: string, execDir: string) => Promise<{ owner: boolean; why: string }>;
}) {
  if (process.platform !== 'win32') return;
  if (!toasts().packaged()) {
    log('уведомления: запуск не из собранной программы — ключи в реестре не пишу');
    return;
  }
  const id = toastId();
  if (testing()) {
    log(`уведомления: ID ${id}, ключ не пишу — проверка`);
    return;
  }
  // The key's owner is decided before the first notification (t1857): show and remind wait for keyWrite.
  keyWrite = owns(id, path.dirname(process.execPath))
    // If the registry could not be read, it writes, as before t1857: a working program without notifications is worse than a rare takeover of the key by a probe.
    .catch((e) => ({ owner: true, why: `владелец не выяснен, пишу: ${e instanceof Error ? e.message : String(e)}` }))
    .then(async (r) => {
      owner = r.owner;
      if (!r.owner) {
        log(`уведомления: ID ${id}, ключ и CLSID не трогаю — ${r.why}; уведомления этой копии не показываются`);
        return;
      }
      try {
        toasts().setActivator(TOAST_CLSID);
      } catch (e) {
        log(`уведомления: CLSID не задан: ${e instanceof Error ? e.message : String(e)}`);
      }
      const icon = path.join(TARGETS.icons, 'tray@2x.png');
      const why = await toastReg
        .add(id, { DisplayName: toasts().appName(), IconUri: icon, CustomActivator: TOAST_CLSID })
        .catch((e) => `сбой: ${e instanceof Error ? e.message : String(e)}`);
      log(
        `уведомления: ID ${id}, владелец ключа — ${r.why}; ключ ${toastReg.keyOf(id)} ${why ? `не записан: ${why}` : 'записан'}`,
      );
    })
    .then(() => {
      keyWrite = null;
    });
}

/**
 * Who owns the notification ID key and the CLSID (t1857, d396). A click on a Windows notification goes to the copy that wrote the key
 * last, so a built probe from Mac\ or spikes\ must not overwrite the working program's key.
 * In order:
 * 1) a copy from the installation folder (the Uninstall entry of the publisher Kermach, update.installLocations) is the owner and takes the key;
 * 2) the copy's folder is already in the key (IconUri = <folder>\resources\app\icons\…): the owner;
 * 3) the key holds another folder and its exe is in place: not the owner, a live copy is displaced neither by a probe nor by a foreign Uninstall entry
 * (installer test builds write one too, under their own name, update.js installLocations);
 * 4) there is no key, or the exe from the key is gone: the owner if there is no live installation (the exe in the installation folder is in place); if there is one, the key waits for it.
 * dep: for probes
 */
async function whoOwns(
  id: string,
  execDir: string,
  dep: {
    locations?: () => Promise<string[]>;
    query?: (id: string) => Promise<string>;
    exists?: (f: string) => boolean;
    exe?: string;
  } = {},
): Promise<{ owner: boolean; why: string }> {
  const same = (a: string, b: string) => path.win32.resolve(a).toLowerCase() === path.win32.resolve(b).toLowerCase();
  const exists = dep.exists || keyFiles().exists;
  const exeIn = (dir: string) => path.win32.join(dir, dep.exe || path.basename(process.execPath));
  const locations = await (dep.locations || require('./update').installLocations)();
  if (locations.some((l: string) => same(l, execDir))) return { owner: true, why: 'установленная копия' };
  const icon = (await (dep.query || iconOf)(id)).trim();
  // Not by the place in the lower case: some names have another length there.
  const dir = /^(.+)\\resources\\/is.exec(icon)?.[1] ?? '';
  if (dir && same(dir, execDir)) return { owner: true, why: 'та же копия, что в ключе' };
  if (dir && exists(exeIn(dir))) return { owner: false, why: `ключом владеет ${dir}` };
  const inst = locations.find((l: string) => exists(exeIn(l)));
  if (inst) return { owner: false, why: `ключ ждёт установленную копию ${inst}` };
  return { owner: true, why: dir ? `копии из ключа больше нет (${exeIn(dir)})` : 'ключа ещё нет' };
}

/**
 * The IconUri of the notification ID key; no key gives empty. PowerShell, not reg.exe: reg.exe prints in the OEM encoding,
 * and a folder with Cyrillic letters would not match (as in update.installLocations).
 */
function iconOf(id: string): Promise<string> {
  const key = `HKCU:\\Software\\Classes\\AppUserModelId\\${id}`.replace(/'/g, "''");
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-ItemProperty -LiteralPath '${key}' -ErrorAction SilentlyContinue).IconUri`;
  return new Promise((resolve, reject) => {
    // Processes (main/processes.ts): a hidden window and utf8 output; powershell.exe by its full System32 path (D-031).
    const { processes, POWERSHELL } = require('./processes') as typeof import('./processes.ts');
    processes().execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { timeout: 15000 },
      (err, out) => (err ? reject(err) : resolve(String(out || ''))),
    );
  });
}

/** This copy owns the key (whoOwns). If not, notifications are not shown: a click would go to another copy. */
let owner = true;

/** The key is being written to the registry (register); until it ends, show and remind wait (t1201). */
let keyWrite: Promise<void> | null = null;

/** State words. They avoid the word "error" and its Russian equivalent: probes count such main.log lines as program errors. */
const BODY = {
  done: ['notify.done', 'Агент закончил ход'],
  waiting: ['notify.waiting', 'Агент ждёт ответа'],
  error: ['notify.stopped', 'Агент остановился, не закончив ход'],
};

/**
 * The notifications shown, by tab id. The reference holds the object: without it the garbage collector takes away the click handler.
 * An entry is removed on a click, a Windows refusal, a replacement and the tab's exit, but not on close (t681): on Windows close arrives when the banner left by timer,
 * while the notification stayed in the notification centre and may still be clicked.
 */
const shown: Map<string, Toast> = new Map();

/**
 * Show a notification. Call it after the sound.js checks: the agent said so itself, and the project window is not in focus.
 * project - the project folder (for the click), name - the project name, tab - the tab name, on - the notifications setting,
 * hidden - the tab is hidden (t1059): a click first brings it onto the strip (t1061)
 * what: for the journal, for example "<sid> finished (hook)"
 */
function show(
  o: { sid: string; state: string; project: string; name: string; tab: string; on: boolean; hidden?: boolean },
  what: string,
  log: (msg: string) => void,
) {
  if (keyWrite) {
    void keyWrite.then(() => show(o, what, log));
    return;
  }
  const b = BODY[o.state as 'done' | 'waiting' | 'error'];
  if (!b) return;
  const title = o.tab ? `${o.name} — ${o.tab}` : o.name;
  const body = i18n.t(b[0] as string, b[1] as string);
  const line = `уведомление: ${what}${o.hidden ? ' (в фоне)' : ''} — «${title}» | «${body}»`;
  if (testing()) {
    log(`${line} — выключено для проверки`);
    return;
  }
  if (!owner) {
    log(`${line} — не показано: ключом уведомлений владеет другая копия программы`);
    return;
  }
  if (!o.on) {
    log(`${line} — выключено настройкой`);
    return;
  }
  if (!toasts().supported()) {
    log(`${line} — система уведомлений не поддерживает`);
    return;
  }
  if (!shown.has(o.sid) && !allow(Date.now())) {
    log(`${line} — не показано: больше ${BURST_MAX} уведомлений за ${BURST_MS / 1000} с, остальные только в журнал`);
    return;
  }
  try {
    const old = shown.get(o.sid);
    if (old) {
      shown.delete(o.sid);
      old.close();
    }
    const n = toasts().create({ title, body, silent: true });
    const drop = () => {
      if (shown.get(o.sid) === n) shown.delete(o.sid);
    };
    n.on('click', () => {
      drop();
      open(o, log);
    });
    n.on('failed', (_e: unknown, why: string) => {
      drop();
      log(`уведомление: ${what} — Windows не показала: ${why}`);
    });
    shown.set(o.sid, n);
    try {
      n.show();
    } catch (e) {
      drop();
      throw e;
    }
    log(`${line} — показано`);
  } catch (e) {
    log(`${line} — не показано: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * A rate limit (t683): no more than BURST_MAX shown notifications per BURST_MS for the whole program.
 * If 20 tabs finish at once, the first five reach the screen and the others only get a journal line.
 */
const recent: number[] = [];
const BURST_MAX = 5;
const BURST_MS = 3000;

/** now: ms. true means show, and the moment is remembered. */
function allow(now: number) {
  while (recent.length && now - (recent[0] as number) >= BURST_MS) recent.shift();
  if (recent.length >= BURST_MAX) return false;
  recent.push(now);
  return true;
}

/**
 * A notification without a tab (t1162): a reminder from the Tasks plugin. A click calls the plugin's click (the Tasks window and the task), not the project window.
 * The same probe off switch, the notifications setting and the rate limit as for show. A new notification with the same key replaces the old one.
 */
function remind(
  o: { key: string; title: string; body: string; on: boolean; click: () => void },
  log: (msg: string) => void,
): 'shown' | 'test' | 'off' | 'no' {
  if (keyWrite) {
    void keyWrite.then(() => remind(o, log));
    return 'shown';
  } // the outcome will show in the journal after the key is written; callers do not read the value
  const line = `уведомление: «${o.title}» | «${o.body}»`;
  if (testing()) {
    log(`${line} — выключено для проверки`);
    return 'test';
  }
  if (!owner) {
    log(`${line} — не показано: ключом уведомлений владеет другая копия программы`);
    return 'no';
  }
  if (!o.on) {
    log(`${line} — выключено настройкой`);
    return 'off';
  }
  if (!toasts().supported()) {
    log(`${line} — система уведомлений не поддерживает`);
    return 'no';
  }
  if (!shown.has(o.key) && !allow(Date.now())) {
    log(`${line} — не показано: больше ${BURST_MAX} уведомлений за ${BURST_MS / 1000} с`);
    return 'no';
  }
  try {
    const old = shown.get(o.key);
    if (old) {
      shown.delete(o.key);
      old.close();
    }
    const n = toasts().create({ title: o.title, body: o.body, silent: true });
    const drop = () => {
      if (shown.get(o.key) === n) shown.delete(o.key);
    };
    n.on('click', () => {
      drop();
      try {
        o.click();
      } catch (e) {
        log(`уведомление: щелчок «${o.title}» — ${e instanceof Error ? e.message : String(e)}`);
      }
    });
    n.on('failed', (_e: unknown, why: string) => {
      drop();
      log(`уведомление: «${o.title}» — Windows не показала: ${why}`);
    });
    shown.set(o.key, n);
    try {
      n.show();
    } catch (e) {
      drop();
      throw e;
    }
    log(`${line} — показано`);
    return 'shown';
  } catch (e) {
    log(`${line} — не показано: ${e instanceof Error ? e.message : String(e)}`);
    return 'no';
  }
}

/** A probe run: KERMACH_TOAST=0, or a data folder of its own without KERMACH_TOAST=1. */
const testing = () => ENV('TOAST') === '0' || (!!ENV('DATA') && ENV('TOAST') !== '1');

/** The tab exited: we no longer hold the reference to its notification. */
function forget(sid: string) {
  shown.delete(sid);
}

/**
 * A click on a notification: the project window and its tab come to the screen. If the window is closed, it opens as from a click in the Projects window (t647).
 * A hidden tab (t1061): the mark is removed first, otherwise the window will not draw it and term:show will hang in wantShow.
 */
function open(o: { sid: string; project: string; hidden?: boolean }, log: (msg: string) => void) {
  if (o.hidden && o.project) {
    const projects = require('./projects');
    require('./terminals')
      .showFromPlugin({ id: projects.projectId(o.project), path: o.project }, o.sid)
      .then((r: any) => {
        if (r && r.error) log(`уведомление: щелчок по ${o.sid} — скрытую вкладку не показал: ${r.error}`);
      })
      .catch((e: any) => log(`уведомление: щелчок по ${o.sid} — скрытую вкладку не показал: ${(e && e.message) || e}`))
      .then(() => open({ sid: o.sid, project: o.project }, log));
    return;
  }
  const projects = require('./projects');
  const projectWindow = require('./project-window');
  const w = o.project ? projectWindow.windowFor(projects.projectId(o.project)) : null;
  if (!w) {
    reopen(o, log);
    return;
  }
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
  require('./ipc/adapter').emit(w.webContents, 'term:show', { sid: o.sid });
  remember(o.project, log);
  log(`уведомление: щелчок по ${o.sid} — окно «${w.getTitle()}», вкладка открыта`);
}

/** The project from a notification becomes the last one in the Projects window (t1201, d233). */
function remember(project: string, log: (msg: string) => void) {
  try {
    if (!require('./projects-window').remember(project))
      log(`уведомление: проект ${project} не отмечен последним — его нет в списке окна «Проекты» или окно не готово`);
  } catch (e) {
    log(`уведомление: проект ${project} не отмечен последним — ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * The project window is closed while the agent lives in the daemon: the window is opened anew, and the tab is shown once the page has loaded
 * (before that nobody can accept its term:show; the tab is not in the list yet, and the page will show it when it arrives, wantShow in project-page.js).
 */
function reopen(o: { sid: string; project: string }, log: (msg: string) => void) {
  const projects = require('./projects');
  const projectWindow = require('./project-window');
  const { DATA_DIR } = require('../daemon/protocol');
  try {
    // The project list is the one held by the Projects window (remember marks a project as last); if the window is not ready, we read the file.
    const p = o.project
      ? require('./projects-window').remember(o.project) ||
        projects.findByPath(projects.load(DATA_DIR, { log }), o.project)
      : null;
    if (!p) {
      log(`уведомление: щелчок по ${o.sid} — проекта ${o.project || '?'} нет в списке, окно не открываю`);
      return;
    }
    const w = projectWindow.open({ dataDir: DATA_DIR, log }, p);
    w.webContents.once('did-finish-load', () => {
      if (!w.isDestroyed()) require('./ipc/adapter').emit(w.webContents, 'term:show', { sid: o.sid });
    });
    log(`уведомление: щелчок по ${o.sid} — окно проекта было закрыто, открываю ${p.path}`);
  } catch (e) {
    log(`уведомление: щелчок по ${o.sid} — окно не открылось: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const shownSize = (): number => shown.size;

export { register, whoOwns, clsidOf, TOAST_CLSID, show, remind, open, forget, shownSize, allow };
