// Unit tests of the pure core (plan 7.1, contract "Tab environment"): the environment of a terminal.
// Two providers: legacy — `terminalEnv` and `FOREIGN_ENV` cut out of daemon/daemon.js as text (the reference),
// next — daemon/next/core/tab-env.ts. Legacy reads globals; here they are passed in the same way for both.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tabEnv } from '../../../daemon/next/core/tab-env.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TOKEN = 'token-of-this-daemon';

interface Case {
  readonly env: Record<string, string | undefined>;
  readonly extra?: Record<string, string>;
  readonly platform: string;
  readonly port: string;
}

const legacy = (o: Case, tabKey: string): Record<string, string> => {
  const src = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
  const a = src.indexOf('function terminalEnv(');
  const body = src.slice(a, src.indexOf('\n}\n', a) + 2);
  const rx = /^const FOREIGN_ENV = .*$/m.exec(src);
  if (a < 0 || !rx) throw new Error('terminalEnv or FOREIGN_ENV not found in daemon/daemon.js');
  const hookServer = { listening: o.port !== '', address: () => ({ port: Number(o.port) }) };
  return new Function('process', 'hookServer', 'HOOK_TOKEN', `${rx[0]}\n${body}\nreturn terminalEnv;`)(
    { env: o.env, platform: o.platform },
    hookServer,
    TOKEN,
  )(o.extra, tabKey);
};
const next = (o: Case, tabKey: string): Record<string, string> =>
  tabEnv({ env: o.env, extra: o.extra, platform: o.platform, hookToken: TOKEN, tabKey, hookPort: o.port });

const base = {
  PATH: 'C:\\bin',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDECODE: '1',
  CLAUDE_CONFIG_DIR: 'C:\\cfg',
  ANTHROPIC_API_KEY: 'k',
  MCP_X: '1',
  ORCA_PANE_KEY: 'p',
  ELECTRON_RUN_AS_NODE: '1',
  CCD_X: '1',
  KERMACH_HOOK_TOKEN: 'inherited',
  KERMACH_TAB_KEY: 'inherited',
  KERMACH_HOOK_PORT: '1',
  TERMINALUS_HOOK_TOKEN: 'old',
  terminalus_tab_key: 'old',
  TERMINALUS_OTHER: 'kept',
  grok_config: 'lower',
  UNDEF: undefined,
};
const cases: Array<[string, Case]> = [
  ['windows, no extra', { env: base, platform: 'win32', port: '5000' }],
  [
    'windows, extra replaces a name in another case',
    { env: base, extra: { GROK_CONFIG: 'x', A: '1' }, platform: 'win32', port: '5000' },
  ],
  [
    'linux, extra does not replace another case',
    { env: base, extra: { GROK_CONFIG: 'x' }, platform: 'linux', port: '5000' },
  ],
  ['no hook receiver', { env: base, platform: 'win32', port: '' }],
  [
    'extra cannot set the hook variables',
    { env: {}, extra: { KERMACH_HOOK_TOKEN: 'mine', KERMACH_TAB_KEY: 'mine' }, platform: 'win32', port: '7' },
  ],
];

describe('the reference: what legacy returns', () => {
  it('drops foreign variables, keeps CLAUDE_CONFIG_DIR, sets its own hook variables', () => {
    const e = legacy(cases[0]![1], 'tab-1');
    expect(e).toMatchObject({
      PATH: 'C:\\bin',
      CLAUDE_CONFIG_DIR: 'C:\\cfg',
      COLORTERM: 'truecolor',
      NoDefaultCurrentDirectoryInExePath: '1',
      KERMACH_HOOK_TOKEN: TOKEN,
      KERMACH_TAB_KEY: 'tab-1',
      KERMACH_HOOK_PORT: '5000',
      TERMINALUS_OTHER: 'kept',
    });
    for (const k of [
      'CLAUDECODE',
      'ANTHROPIC_API_KEY',
      'MCP_X',
      'ORCA_PANE_KEY',
      'ELECTRON_RUN_AS_NODE',
      'CCD_X',
      'UNDEF',
    ])
      expect(e).not.toHaveProperty(k);
    expect(e).not.toHaveProperty('TERMINALUS_HOOK_TOKEN');
    expect(e).not.toHaveProperty('terminalus_tab_key');
    expect(legacy(cases[1]![1], 't')).not.toHaveProperty('grok_config');
    expect(legacy(cases[2]![1], 't')).toHaveProperty('grok_config', 'lower');
    expect(legacy(cases[2]![1], 't')).not.toHaveProperty('NoDefaultCurrentDirectoryInExePath');
    expect(legacy(cases[3]![1], 't').KERMACH_HOOK_PORT).toBe('');
    expect(legacy(cases[4]![1], 't').KERMACH_HOOK_TOKEN).toBe(TOKEN);
  });
});

describe('next returns the same as legacy', () => {
  it.each(cases)('%s', (_name, o) => {
    expect(next(o, 'tab-1')).toEqual(legacy(o, 'tab-1'));
  });
});
