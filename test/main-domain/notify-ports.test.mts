// The key owner check of main/notify.ts behind ports (item 22 of Migration 04, D-031): its PowerShell goes through
// Processes by the full System32 path, its file check through the file port (adapters/node/files.ts). The built module
// (dist/main) is run with a fake host whose Processes records the call and answers with a registry value. Run `vp pack` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const dist = (m: string) => req(`../../dist/main/${m}`);
const src = (m: string): string => fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'main', m), 'utf8');

afterEach(() => dist('main-clock.js').useHost(null));

describe('whoOwns of notify.ts', () => {
  it('the folder of the key is read right when a name in it grows in lower case', async () => {
    const dir = 'C:\\İİİ\\Kermach';
    const r = await dist('notify.js').whoOwns('Kermach.Test', 'C:\\x', {
      locations: async () => [],
      query: async () => `${dir}\\resources\\app\\icons\\k.png`,
      exists: () => true,
    });
    expect(r).toEqual({ owner: false, why: `ключом владеет ${dir}` });
  });

  it('divergence: D-031 — reads the key through Processes, PowerShell by its full System32 path; the live file port finds the exe', async () => {
    const calls: { file: string; args: readonly string[]; timeout?: number }[] = [];
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-notify-'));
    const own = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-notify-own-'));
    try {
      fs.writeFileSync(path.join(other, path.basename(process.execPath)), '');
      dist('main-clock.js').useHost({
        service: (tag: { key: string }) =>
          tag.key === 'kermach/main/Processes'
            ? {
                execFile: (
                  file: string,
                  args: readonly string[],
                  o: { timeout?: number },
                  cb: (e: null, out: string, err: string) => void,
                ) => {
                  calls.push({ file, args, timeout: o.timeout });
                  cb(null, `${other}\\resources\\app\\icons\\k.png\r\n`, '');
                  return {} as never;
                },
              }
            : null,
        readyService: () => null,
      });
      const r = await dist('notify.js').whoOwns('Kermach.Test', own, { locations: async () => [] });
      // The key holds another folder whose exe is in place (checked by the live file port): not the owner.
      expect(r).toEqual({ owner: false, why: `ключом владеет ${other}` });
      expect(calls).toHaveLength(1);
      const sys32 = path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      );
      const c = calls[0] as (typeof calls)[number];
      expect(c.file).toBe(sys32);
      expect(c.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command']);
      expect(c.timeout).toBe(15000);
    } finally {
      for (const d of [other, own]) {
        try {
          fs.rmSync(d, { recursive: true, force: true });
        } catch {
          // the system temp folder cleans itself
        }
      }
    }
  });

  it('an error of the registry read rejects, as before', async () => {
    dist('main-clock.js').useHost({
      service: (tag: { key: string }) =>
        tag.key === 'kermach/main/Processes'
          ? {
              execFile: (
                _f: string,
                _a: readonly string[],
                _o: unknown,
                cb: (e: Error, out: string, err: string) => void,
              ) => {
                cb(new Error('нет доступа'), '', '');
                return {} as never;
              },
            }
          : null,
      readyService: () => null,
    });
    await expect(dist('notify.js').whoOwns('Kermach.Test', 'C:\\x', { locations: async () => [] })).rejects.toThrow(
      'нет доступа',
    );
  });
});

describe('PowerShell by its full path (D-031)', () => {
  it('main/notify.ts and main/update.ts name no bare powershell.exe: Processes.POWERSHELL is the path', () => {
    for (const f of ['notify.ts', 'update.ts']) {
      expect(src(f), f).not.toMatch(/['"]powershell\.exe['"]/);
      expect(src(f), f).toContain('POWERSHELL');
    }
    const live = dist('processes.js').POWERSHELL as string;
    expect(live.toLowerCase().endsWith(path.join('system32', 'windowspowershell', 'v1.0', 'powershell.exe'))).toBe(
      true,
    );
  });
});
