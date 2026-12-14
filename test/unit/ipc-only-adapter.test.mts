// The static half of the channel-set test (docs/main-design.md §1.8): `ipcMain.handle(` and `ipcMain.on(` (and the
// other ways to listen on ipcMain) appear only in main/ipc/adapter.ts, in main/ and in plugins/. The run-time half,
// every channel of the contract registered once every kind of window is open, is in the app smoke.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');
const ADAPTER = 'main/ipc/adapter.ts';
/**
 * The files that still register on ipcMain themselves while S6 moves main group by group onto the adapter. Each group's
 * commit takes its files off; the list ends empty.
 */
const NOT_MOVED_YET: string[] = [];
const LISTEN = /\bipcMain\s*\.\s*(handle|handleOnce|on|once|addListener)\s*\(/;

const files = (dir: string): string[] =>
  fs
    .readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(c?js|m?ts)$/.test(e.name) && !e.name.endsWith('.d.ts'))
    .map((e) => path.relative(ROOT, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .filter((f) => !f.includes('/node_modules/'));
/** The code of a file without its comment lines. */
const code = (f: string): string =>
  fs
    .readFileSync(path.join(ROOT, f), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');

describe('ipcMain is listened on only by the adapter', () => {
  it('in main/ and plugins/, no file but main/ipc/adapter.ts registers on ipcMain', () => {
    const listening = [...files('main'), ...files('plugins')].filter((f) => f !== ADAPTER && LISTEN.test(code(f)));
    expect(listening.sort()).toEqual([...NOT_MOVED_YET].sort());
  });

  // The events (§1.4): main and the plugins send plugin:event through the adapter's emit, with the payload the contract
  // requires (contract/events.ts), not by a webContents.send of their own (Migration 04 S6).
  it('in main/ and plugins/, no file sends plugin:event but through emit', () => {
    const SEND = /\.send\(\s*['"]plugin:event['"]/;
    const sending = [...files('main'), ...files('plugins')].filter((f) => SEND.test(code(f)));
    expect(sending).toEqual([]);
  });

  it('the adapter does', () => {
    expect(code(ADAPTER)).toMatch(/\.handle\(tag,/);
    expect(code(ADAPTER)).toMatch(/\.on\(tag,/);
  });
});
