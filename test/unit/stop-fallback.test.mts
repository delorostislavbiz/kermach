// divergence: D-019 (docs/main-design.md §6.7, Fix 1): the full stop when no client of the daemon is had finds the daemon by this
// data folder's own journal and kills it by pid and start time. ownDaemon is pure; stopAll runs with its edges
// replaced (Electron, the wire client, the process snapshot, process.kill) and a journal in a folder of its own.
import './test-names.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ruT } from './ru-texts.mts';
import * as fallback from '../../main/stop-fallback.ts';
import { lastListening, ownDaemon, readTail } from '../../main/stop-fallback.ts';
import { removeFolder } from '../remove-folder.ts';

const ENTRY = 'C:\\Kermach\\resources\\app\\dist\\daemon-next.cjs';
const AT = Date.parse('2026-12-13T10:00:05.000Z');
const line = (pid: number, iso = '2026-12-13T10:00:05.000Z') =>
  `${iso} [${pid}] слушаю \\\\.\\pipe\\kermach-x, версия договора 1; next\n`;
const daemonProc = (pid: number, started = AT - 500) => ({
  pid,
  ppid: 1,
  started,
  cmd: `"C:\\Kermach\\Kermach.exe" "${ENTRY}" --channel stable`,
});

describe('lastListening', () => {
  it('takes the last «слушаю» line and its time', () => {
    const tail = `${line(10, '2026-12-13T09:00:00.000Z')}2026-12-13T09:30:00.000Z [10] выхожу\n${line(20)}`;
    expect(lastListening(tail)).toEqual({ pid: 20, at: AT });
  });
  it('a cut first line and other lines do not count', () => {
    expect(lastListening(`] слушаю x\n2026-12-13T10:00:05.000Z [7] подключился\n`)).toBe(null);
  });
});

describe('ownDaemon', () => {
  it('ours: the pid of the journal, this entry, started before the line', () => {
    const r = ownDaemon(line(20), [daemonProc(20), daemonProc(21)], ENTRY, 'win32');
    expect(r).toEqual({ proc: daemonProc(20) });
  });
  it('the entry is compared without case on Windows', () => {
    expect('proc' in ownDaemon(line(20), [daemonProc(20)], ENTRY.toUpperCase(), 'win32')).toBe(true);
  });
  it('no line in the journal', () => {
    expect(ownDaemon('', [daemonProc(20)], ENTRY, 'win32')).toEqual({ why: 'в журнале демона нет строки «слушаю»' });
  });
  it('another data folder: its daemon has another pid, the journal pid is gone', () => {
    expect(ownDaemon(line(20), [daemonProc(21)], ENTRY, 'win32')).toEqual({
      why: 'процесса 20 нет в снимке процессов',
    });
  });
  it('a reused pid: a younger process', () => {
    expect(ownDaemon(line(20), [daemonProc(20, AT + 1)], ENTRY, 'win32')).toEqual({
      why: 'процесс 20 запущен позже строки журнала — номер занят другим',
    });
  });
  it('a reused pid: another program', () => {
    const other = { ...daemonProc(20), cmd: 'C:\\Windows\\notepad.exe' };
    expect(ownDaemon(line(20), [other], ENTRY, 'win32')).toEqual({ why: 'процесс 20 — не демон этой программы' });
  });
  it('another install of the same program: another entry', () => {
    const other = {
      ...daemonProc(20),
      cmd: '"D:\\Other\\Kermach.exe" "D:\\Other\\resources\\app\\dist\\daemon-next.cjs"',
    };
    expect(ownDaemon(line(20), [other], ENTRY, 'win32')).toEqual({ why: 'процесс 20 — не демон этой программы' });
  });
  it('no daemon file: nothing is ours', () => {
    expect(ownDaemon(line(20), [daemonProc(20)], '', 'win32')).toEqual({ why: 'процесс 20 — не демон этой программы' });
  });
});

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-test-unit-stopfb-'));
afterAll(() => removeFolder(DATA));

describe('readTail', () => {
  it('reads only the end of a large journal', () => {
    const f = path.join(DATA, 'big.log');
    fs.writeFileSync(f, 'x'.repeat(100 * 1024) + '\n' + line(30));
    const t = readTail(f);
    // 64 KB of bytes; the line has Cyrillic letters, so fewer characters.
    expect(t.length).toBeGreaterThan(60 * 1024);
    expect(t.length).toBeLessThanOrEqual(64 * 1024);
    expect(lastListening(t)?.pid).toBe(30);
    expect(readTail(path.join(DATA, 'none.log'))).toBe('');
  });
});

describe('stopAll with no client of the daemon', () => {
  const load = Module.createRequire(import.meta.url);
  // The build: main/stop-all.ts requires its neighbours by their built names (Migration 04 S8).
  const STOP_ALL = load.resolve('../../dist/main/stop-all.js');
  const original = (Module as any)._load;
  let lines: string[];
  let killed: number[];
  let snaps: number;
  let quit: number;
  let snapResult: ReturnType<typeof daemonProc>[];
  let alivePids: Set<number>;
  /** The questions shown, and the button the person presses (0 — stop, 1 — cancel). */
  let asked: string[];
  let answer: number;

  /** stop-all.js loaded fresh with its edges replaced (Electron is its adapter, adapters/electron/stop-all-ui.ts). */
  function loadStopAll() {
    const stubs: Record<string, unknown> = {
      './adapters/electron/stop-all-ui.js': {
        app: { quit: () => quit++ },
        dialog: {
          showMessageBox: async (_w: unknown, opts: { message: string; detail: string }) => {
            asked.push(`${opts.message} | ${opts.detail.split('\n')[0]}`);
            return { response: answer };
          },
        },
        BrowserWindow: { getFocusedWindow: () => ({ isDestroyed: () => false }), getAllWindows: () => [] },
      },
      '../../daemon/client.js': {
        // A daemon that refuses this window's key: the hello never gives a client.
        connect: () => Promise.reject(Object.assign(new Error('демон отказал: ключ'), { code: 'key' })),
        daemonEntry: () => ENTRY,
      },
      '../../daemon/protocol.js': { DATA_DIR: DATA },
      './proc-table.js': {
        snapshot: async () => {
          snaps++;
          return snapResult;
        },
      },
      './i18n.js': { t: ruT },
      './stop-fallback.js': fallback,
    };
    (Module as any)._load = function (req: string, parent: any, isMain: boolean) {
      if (parent && parent.filename === STOP_ALL && req in stubs) return stubs[req];
      return original.call(this, req, parent, isMain);
    };
    delete load.cache[STOP_ALL];
    try {
      return load(STOP_ALL);
    } finally {
      (Module as any)._load = original;
    }
  }

  beforeEach(() => {
    lines = [];
    killed = [];
    snaps = 0;
    quit = 0;
    snapResult = [];
    alivePids = new Set();
    asked = [];
    answer = 0;
    fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true });
    fs.rmSync(path.join(DATA, 'logs', 'daemon.log'), { force: true });
    vi.spyOn(process, 'kill').mockImplementation(((pid: number, sig?: unknown) => {
      if (sig === 0) {
        if (alivePids.has(pid)) return true;
        throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
      }
      killed.push(pid);
      return true;
    }) as typeof process.kill);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const run = async () => {
    const { stopAll } = loadStopAll();
    const ok = await stopAll({ log: (m: string) => lines.push(m), link: { current: () => null, stop: () => {} } });
    return ok;
  };

  const QUESTION =
    'Остановить всё? | Демон терминалов не отвечает: что делают агенты, неизвестно. Их работа прервётся.';
  const ourDaemon = () => {
    fs.writeFileSync(path.join(DATA, 'logs', 'daemon.log'), line(4242));
    alivePids.add(4242);
    const tab = { pid: 4300, ppid: 4242, started: AT + 1000, cmd: 'claude.exe' };
    const shared = { pid: 4301, ppid: 4242, started: AT + 1000, cmd: 'codex.exe app-server --managed-daemon' };
    snapResult = [daemonProc(4242), tab, shared, daemonProc(9999)];
  };

  it('a daemon that answers nobody: the question of a daemon with no list, then the kill by its journal pid, with its tree', async () => {
    ourDaemon();
    expect(await run()).toBe(true);
    expect(asked).toEqual([QUESTION]);
    expect(killed).toEqual([4242, 4300]);
    expect(quit).toBe(1);
    expect(lines).toEqual([
      'полная остановка: подтверждена (агенты не известны: демон не отвечает)',
      'полная остановка: демон не на связи, по его журналу это 4242 — гашу по номеру и времени запуска',
      'полная остановка: демон 4242 погашен по номеру и времени запуска; из дерева (3) погашено 2: 4242, 4300',
    ]);
  });

  it('the person refuses: nothing is killed, the program stays', async () => {
    ourDaemon();
    answer = 1;
    expect(await run()).toBe(false);
    expect(asked).toEqual([QUESTION]);
    expect(killed).toEqual([]);
    expect(quit).toBe(0);
    expect(lines).toEqual(['полная остановка: отказ (агенты не известны: демон не отвечает)']);
  });

  it('no daemon (its journal pid is dead): no snapshot, the line of 1.1.1', async () => {
    fs.writeFileSync(path.join(DATA, 'logs', 'daemon.log'), line(4242));
    expect(await run()).toBe(true);
    expect(snaps).toBe(0);
    expect(killed).toEqual([]);
    expect(lines).toEqual(['полная остановка: демона нет']);
  });

  it('no journal at all: the line of 1.1.1', async () => {
    expect(await run()).toBe(true);
    expect(snaps).toBe(0);
    expect(lines).toEqual(['полная остановка: демона нет']);
  });

  it('the journal pid is alive but another process: nothing is killed', async () => {
    fs.writeFileSync(path.join(DATA, 'logs', 'daemon.log'), line(4242));
    alivePids.add(4242);
    snapResult = [daemonProc(4242, AT + 60000)];
    expect(await run()).toBe(true);
    expect(killed).toEqual([]);
    expect(lines).toEqual([
      'полная остановка: демон не на связи, по его журналу pid 4242, но процесс 4242 запущен позже строки журнала — номер занят другим — не гашу',
      'полная остановка: демона нет',
    ]);
  });
});
