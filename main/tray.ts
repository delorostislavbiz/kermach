// The Kermach tray icon (t2116, a wish of users on 22.11): visible while a program window is open or a daemon with tabs is alive.
// The menu: "Open Kermach", a line "Daemon is running · N agents" (read-only), "Switch off the daemon".
// Who holds the icon. While a window is open, the main process (startMain). When the last window has closed but the daemon has tabs, the main
// process at exit starts a light holder: the same exe with --tray, no windows, a Chromium folder of its own, a channel of its own.
// The main process itself does not stay without windows (decision t176: when the last window closes, the program exits, and the Codex, limits and
// automation polling do not live without a window). The daemon creates no windows or icons: it is a separate node process without Electron.
// The holder connects to the daemon with the role tray (the daemon does not count it for the idle exit, daemon/next/Daemon.ts checkIdle) and exits
// when the link closes (the daemon exited) or when the program opens (it writes "bye" to the holder's channel and draws its own icon).
// "Switch off the daemon" is the standard full stop, stop-all.js (shutdown to the daemon, waiting for the exit, finishing off a hung one by the snapshot),
// always with a question: the number of agents and what will happen to them. From the main process the windows close too: otherwise a project window, asking
// for its tabs, would raise the daemon again (daemon-link ensure).
// The switch: KERMACH_TRAY=0 means no icon; a data folder of its own (KERMACH_DATA, probes) also means none, unless KERMACH_TRAY=1
// (like notifications, notify.js). This way the gate does not draw icons in Rostislav's tray.

import fs from 'fs';
import net from 'net';
import path from 'path';
import { TARGETS } from './paths.ts';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { envOf } from '../daemon/platform.js';

/** The polling of the tab list from the daemon for the status line, ms. list is an answer from the daemon's memory, tens of ms. */
const POLL_MS = 5000;
const ICON16 = path.join(TARGETS.icons, 'kermach-16.png');
const ICON32 = path.join(TARGETS.icons, 'kermach-32.png');

/** Probe stubs: the Tray class and process launch, so no icon is drawn and no holder is started. */
let probe: { Tray?: any; spawn?: (file: string, args: string[]) => void } = {};

const setProbe = (p: typeof probe) => {
  probe = p || {};
};

/** The icon is enabled. */
function enabled(env: NodeJS.ProcessEnv = process.env) {
  const v = envOf(env, 'TRAY');
  if (v === '0') return false;
  if (v === '1') return true;
  return !envOf(env, 'DATA');
}

/** The holder's channel: its own per data folder, as for the single program instance (single-instance.js). */
function holderPipe(dataDir: string) {
  const id = crypto.createHash('sha1').update(path.resolve(dataDir).toLowerCase()).digest('hex').slice(0, 12);
  if (process.platform === 'win32') return `\\\\.\\pipe\\kermach-tray-${id}`;
  return path.join(require('os').tmpdir(), `kermach-tray-${id}.sock`);
}

/** Agents in tabs: everything that is not the Terminal kind (claude, codex, credits, system agents). */
const agentsOf = (sessions: any[]) => sessions.filter((s) => s.meta && s.meta.kind && s.meta.kind !== 'shell').length;

/**
 * The menu items. Three items, with a separator between the second and the third: the switch-off does not stand right next to "Open".
 * o: sessions is null when there is no daemon
 */
function template(o: {
  t: (k: string, ru: string, v?: any) => string;
  n: (k: string, n: number, ru: [string, string, string]) => string;
  sessions: any[] | null;
  open: () => void;
  stop: () => void;
}) {
  const status = o.sessions
    ? o.n('tray.status', agentsOf(o.sessions), [
        'Daemon is running · {n} agent',
        'Daemon is running · {n} agents',
        'Daemon is running · {n} agents',
      ])
    : o.t('tray.noDaemon', 'Daemon is not running');
  return [
    { id: 'open', label: o.t('tray.open', 'Open Kermach'), click: o.open },
    { id: 'status', label: status, enabled: false },
    { type: 'separator' as const },
    { id: 'stop', label: o.t('tray.stop', 'Turn off the daemon…'), enabled: !!o.sessions, click: o.stop },
  ];
}

/**
 * The icon with its menu and polling. list is the tab list or null (no daemon).
 */
function create(o: {
  log: (m: string) => void;
  t: any;
  n: any;
  list: () => Promise<any[] | null>;
  open: () => void;
  stop: () => void;
}) {
  const { Tray, Menu, nativeImage } = require('electron');
  const TrayC = probe.Tray || Tray;
  const img = nativeImage.createFromPath(ICON16);
  if (fs.existsSync(ICON32)) img.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(ICON32) });
  const tray = new TrayC(img);
  let sig = '';
  let last: any[] | null = null;
  let gone = false;

  const draw = (sessions: any[] | null) => {
    last = sessions;
    const items = template({ t: o.t, n: o.n, sessions, open: o.open, stop: o.stop });
    const s = JSON.stringify(items.map((i) => [i.label, i.enabled]));
    if (s === sig || gone) return;
    sig = s;
    tray.setToolTip(`Kermach — ${(items[1] as { label: string }).label}`);
    tray.setContextMenu(Menu.buildFromTemplate(items));
  };
  const poll = () => o.list().then(draw, () => draw(null));
  draw(null);
  void poll();
  const timer = setInterval(poll, POLL_MS);
  timer.unref();
  tray.on('click', () => o.open());
  o.log('значок у часов: показан');
  return {
    tray,
    poll,
    /** How many tabs the daemon has by the last poll; null means no daemon. */
    sessions: () => last,
    destroy() {
      if (gone) return;
      gone = true;
      clearInterval(timer);
      try {
        tray.destroy();
      } catch {
        /* already removed */
      }
    },
  };
}

/** list on the daemon client, with a timeout. */
function listOf(d: any) {
  if (!d) return Promise.resolve(null);
  return Promise.race([
    d.request('list').then((r: any) => (r && Array.isArray(r.sessions) ? r.sessions : null)),
    new Promise((r) => setTimeout(() => r(null), 2000)),
  ]);
}

/**
 * Launch the program or the holder apart from itself. Through rundll32, like the daemon (client.js spawnDaemon): a direct spawn from Electron
 * hands the child Chromium's service channel, and the exiting process waits for the child forever.
 */
function launch(args: string[]) {
  const { app } = require('electron');
  const full = [...(process.defaultApp ? [app.getAppPath()] : []), ...args];
  if (probe.spawn) {
    probe.spawn(process.execPath, full);
    return;
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const opts: import('child_process').SpawnOptions = {
    detached: true,
    stdio: 'ignore',
    cwd: require('os').homedir(),
    windowsHide: true,
    env,
  };
  const rundll = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe');
  if (process.platform === 'win32' && fs.existsSync(rundll))
    spawn(rundll, ['shell32.dll,ShellExec_RunDLL', process.execPath, ...full], opts).unref();
  else spawn(process.execPath, full, opts).unref();
}

/** Tell the holder "bye": the program has opened and draws its own icon. */
function byeHolder(dataDir: string) {
  return new Promise((resolve) => {
    const s = net.connect(holderPipe(dataDir));
    s.on('connect', () => {
      s.end('bye\n');
      resolve(true);
    });
    s.on('error', () => resolve(false));
  });
}

/**
 * The main process's icon. It returns handOff, to be called on quit: it starts the holder if the daemon is alive and has tabs.
 * c: noHandOff means an exit without a holder: a full stop, a restart
 */
function startMain(c: {
  dataDir: string;
  log: (m: string) => void;
  link: { current: () => any };
  open: () => void;
  stopAll: () => Promise<unknown>;
  noHandOff: () => boolean;
}) {
  const i18n = require('./i18n');
  void byeHolder(c.dataDir).then((was) => {
    if (was) c.log('значок у часов: держатель закрыт — значок держит программа');
  });
  const t = create({
    log: c.log,
    t: i18n.t,
    n: i18n.n,
    list: () => listOf(c.link.current()),
    open: c.open,
    stop: () => {
      void c.stopAll();
    },
  });
  return {
    ...t,
    handOff() {
      const s = t.sessions();
      t.destroy();
      if (c.noHandOff()) return;
      if (!s || !s.length || !c.link.current()) {
        c.log('значок у часов: на выходе держатель не нужен — у демона нет вкладок или демона нет');
        return;
      }
      launch(['--tray']);
      c.log(`значок у часов: на выходе запущен держатель (вкладок у демона ${s.length})`);
    },
  };
}

/**
 * The icon holder: a process without windows. A branch of main.js before the single instance and before the program's Chromium folder.
 */
function holder(dataDir: string) {
  const { app } = require('electron');
  const logFile = path.join(dataDir, 'logs', 'tray.log');

  const log = (m: string) => {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${m}\n`);
    } catch {
      /* the journal is optional */
    }
  };
  process.on('uncaughtException', (e) => {
    log(`ошибка: ${(e && e.stack) || e}`);
    app.exit(1);
  });
  require('electron').dialog.showErrorBox = (title: string, text: string) =>
    log(`окно ошибки не показано: ${title}: ${text}`);
  app.setPath('userData', path.join(dataDir, 'chromium-tray'));
  // There are no windows, so the GPU process is not needed: the holder is lighter without it (measured in spikes\t2116-tray\result.txt).
  app.disableHardwareAcceleration();
  // There are no windows; the question's hidden parent window (stop-all parentWindow) closes, and the exit does not follow it.
  app.on('window-all-closed', () => {});
  if (!enabled()) {
    log('значок выключен (KERMACH_TRAY=0 или своя папка данных) — выхожу');
    app.exit(0);
    return;
  }
  // A probe (spikes\t2116-tray): the Tray class is replaced by a module from KERMACH_TRAY_PROBE, only with a data folder of its own, which the person does not have.
  const probeFile = envOf(process.env, 'TRAY_PROBE');
  if (probeFile && envOf(process.env, 'DATA')) setProbe(require(probeFile));
  const settings = require('./settings');
  settings.load(dataDir);
  require('./i18n').init({ dataDir, log });
  const i18n = require('./i18n');
  const stop = require('./stop-all');
  const { connect } = require('../daemon/client');
  let t: ReturnType<typeof create> | null = null;
  const quit = (why: string) => {
    log(`выхожу: ${why}`);
    if (t) t.destroy();
    app.quit();
  };
  const server = net.createServer((sock) => {
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      if (String(d).includes('bye')) quit('открылась программа');
    });
    sock.on('error', () => {});
  });
  server.on('error', (e) => {
    log(`канал держателя занят (${(e as any).code}) — держатель уже есть`);
    app.exit(0);
  });
  server.listen(holderPipe(dataDir), () => {
    app.whenReady().then(async () => {
      let d: any = null;
      try {
        d = await Promise.race([
          connect({ role: 'tray', name: `tray ${process.pid}` }),
          new Promise((_r, j) => setTimeout(() => j(new Error('срок 3 с')), 3000)),
        ]);
      } catch (e) {
        d = null;
        log(`демон не ответил: ${String(e)}`);
      }
      if (!d) {
        quit('демона нет');
        return;
      }
      d.on('close', () => {
        if (!stop.stopping()) quit('демон вышел');
      });
      const link = { current: () => d, stop: () => {} };
      t = create({
        log,
        t: i18n.t,
        n: i18n.n,
        list: () => listOf(d),
        open: () => {
          log('открываю программу');
          launch([]);
        },
        stop: () => {
          stop
            .stopAll({ log, link, tray: { windows: false } })
            .catch((e: any) => log(`выключение не удалось: ${(e && e.stack) || e}`));
        },
      });
      log(`держатель значка: демон ${d.daemonPid}`);
    });
  });
}

export { enabled, holderPipe, template, agentsOf, create, startMain, holder, setProbe, launch, POLL_MS };
