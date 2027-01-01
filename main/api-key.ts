// The Anthropic API key for a credits tab (t1356, the spec of the credits tab): a field of Settings, the "API credits" section.
// Two ways: the key itself, stored encrypted with DPAPI (scope "current user", only this Windows user can decrypt it);
// or "a command that prints the key", for a password manager, stored as is and holding no key.
// The key is never put into the environment or written anywhere in plain text: Claude gets it by itself through apiKeyHelper (helper()).
// The helper command decrypts the file without a Kermach window, so an agent on credits keeps working after the window is closed.
// The file is api-key.json in the data folder, apart from settings.json: settings.json is sent to windows whole, and they have no need to see the ciphertext.
// The per-run ceiling and the default model live there too: the credits tab takes them (t1357) together with the helper.
// Electron appears here only in register: the rest works under plain node (probe spikes\t1356-apikey).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, execFile, type ChildProcess } from 'child_process';
/** t1811: the error text in the program's language; without the main process, Russian. */
const tr = (k: string, ru: string, v?: any) => {
  try {
    return require('./i18n').t(k, ru, v);
  } catch {
    return ru.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m));
  }
};

/** The default ceiling for one run, in $ (the spec). */
const BUDGET_DEF = 5;
const BUDGET_MAX = 1000;
/** The models of the "default model" list: '' means as in an ordinary tab, with no flag of its own. */
const MODELS = ['', 'haiku', 'sonnet', 'opus'];
/** How long to wait for the reply of the check button, ms: with a wrong key Claude retries for minutes, but we catch the 401 at once (scouting t1355). */
const CHECK_WAIT = 90000;
/** The ceiling of the check request, in $: one short Haiku reply costs about $0.005. */
const CHECK_BUDGET = 0.05;

let log: (m: string) => void = () => {};
let file = '';

/**
 * mode - '' means no key; key - enc (DPAPI, base64) and last4 for a label like "••••abcd"; cmd - a command that prints the key.
 */
type Store = { mode: '' | 'key' | 'cmd'; enc: string; last4: string; cmd: string; budget: number; model: string };

const empty = (): Store => ({ mode: '', enc: '', last4: '', cmd: '', budget: BUDGET_DEF, model: '' });

function clean(r: any): Store {
  const o = r && typeof r === 'object' ? r : {};
  const s = empty();
  const b = Number(o.budget);
  s.budget = Number.isFinite(b) && b > 0 && b <= BUDGET_MAX ? Math.round(b * 100) / 100 : BUDGET_DEF;
  s.model = MODELS.includes(o.model) ? o.model : '';
  if (o.mode === 'key' && typeof o.enc === 'string' && /^[A-Za-z0-9+/=]{20,20000}$/.test(o.enc)) {
    s.mode = 'key';
    s.enc = o.enc;
    s.last4 = typeof o.last4 === 'string' && /^[\w-]{0,4}$/.test(o.last4) ? o.last4 : '';
  } else if (o.mode === 'cmd' && typeof o.cmd === 'string' && o.cmd.trim() && o.cmd.length <= 1000) {
    s.mode = 'cmd';
    s.cmd = o.cmd.trim();
  }
  return s;
}

function read(): Store {
  if (!file) return empty();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return empty();
  }
  try {
    return clean(JSON.parse(text));
  } catch (e) {
    log(`кредиты API: api-key.json не прочитан (${e instanceof Error ? e.message : String(e)}), ключа нет`);
    return empty();
  }
}

function write(s: Store) {
  fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...s }, null, 2));
  fs.renameSync(file + '.tmp', file);
}

/** What the window sees: without the ciphertext. */
function info(s: Store = read()) {
  return {
    mode: s.mode,
    has: !!s.mode,
    masked: s.mode === 'key' ? `••••${s.last4}` : '',
    cmd: s.cmd,
    budget: s.budget,
    model: s.model,
    budgetDef: BUDGET_DEF,
    models: MODELS,
    win: process.platform === 'win32',
  };
}

const PS = () =>
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** Text for -EncodedCommand: UTF-16LE in base64, with no quotes, passes the same way through cmd, bash and PowerShell. */
const encoded = (script: string) => Buffer.from(script, 'utf16le').toString('base64');
/** A PowerShell string in single quotes. */
const psq = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Encrypts with DPAPI for the current user. The key goes to PowerShell through stdin, so it is not visible in the process command line. */
function protect(key: string): Promise<string> {
  const script =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd();" +
    " [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser')))";
  return new Promise((res, rej) => {
    const p = execFile(
      PS(),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)],
      { windowsHide: true, timeout: 20000 },
      (err, out) => {
        const b = String(out || '').trim();
        if (err || !/^[A-Za-z0-9+/=]{20,}$/.test(b))
          rej(new Error(err ? String(err.message).split('\n')[0] : 'PowerShell не вернул шифровку'));
        else res(b);
      },
    );
    if (p.stdin) p.stdin.end(key);
  });
}

/**
 * The command for Claude's apiKeyHelper: it prints the key to stdout and nowhere else. '' means no key.
 * key - PowerShell decrypts api-key.json (the path is inside -EncodedCommand); no Kermach window is needed for this.
 * cmd - the user's command as it is.
 */
function helper() {
  const s = read();
  if (s.mode === 'cmd') return s.cmd;
  if (s.mode !== 'key') return '';
  const script =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security;" +
    ` $j=Get-Content -Raw -LiteralPath ${psq(file)} | ConvertFrom-Json;` +
    " [Console]::Out.Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($j.enc),$null,'CurrentUser')))";
  // Forward slashes: Claude hands the command to bash (Git Bash), where a backslash in the path would be eaten.
  return `"${PS().replace(/\\/g, '/')}" -NoProfile -NonInteractive -EncodedCommand ${encoded(script)}`;
}

/**
 * Save (t1356). patch: { key } - a new key; { cmd } - a command instead of a key; { budget, model } - without changing the key; { clear: true } - delete the key and the command.
 * The reply is info() or { error } in plain text; on an error the file is not changed.
 */
async function save(patch: any) {
  const pt = patch && typeof patch === 'object' ? patch : {};
  // Encryption takes 1-2 s: the file snapshot is taken after it, otherwise the write would overwrite a ceiling or a model saved in the meantime (t1577).
  let enc = '';
  if (typeof pt.key === 'string' && pt.key.trim()) {
    const key = pt.key.trim();
    if (process.platform !== 'win32') return { error: tr('apiKey.err1', 'Key storage works only on Windows for now') };
    if (key.length > 2000 || /\s/.test(key))
      return { error: tr('apiKey.err2', 'This does not look like a key: it has spaces or is too long') };
    try {
      enc = await protect(key);
    } catch (e) {
      return { error: tr('apiKey.err3', 'Key not encrypted: {v0}', { v0: e instanceof Error ? e.message : e }) };
    }
  }
  const s = read();
  if (pt.clear === true) {
    s.mode = '';
    s.enc = '';
    s.last4 = '';
    s.cmd = '';
  }
  if (enc) {
    const key = (pt.key as string).trim();
    s.enc = enc;
    s.mode = 'key';
    s.last4 = key.slice(-4).replace(/[^\w-]/g, '');
    s.cmd = '';
  } else if (typeof pt.cmd === 'string') {
    const cmd = pt.cmd.trim();
    if (cmd.length > 1000) return { error: tr('apiKey.err4', 'The command is longer than 1000 characters') };
    if (cmd) {
      s.mode = 'cmd';
      s.cmd = cmd;
      s.enc = '';
      s.last4 = '';
    } else if (s.mode === 'cmd') {
      s.mode = '';
      s.cmd = '';
    }
  }
  if (pt.budget !== undefined) {
    const b = Number(pt.budget);
    if (!Number.isFinite(b) || b <= 0 || b > BUDGET_MAX)
      return { error: tr('apiKey.err5', 'The cap — a number above 0 and at most {BUDGET_MAX}', { BUDGET_MAX }) };
    s.budget = Math.round(b * 100) / 100;
  }
  if (pt.model !== undefined) s.model = MODELS.includes(pt.model) ? pt.model : '';
  try {
    write(clean(s));
  } catch (e) {
    return { error: tr('apiKey.err6', 'api-key.json not written: {e}', { e }) };
  }
  log(
    `кредиты API: ${s.mode === 'key' ? 'ключ сохранён (DPAPI)' : s.mode === 'cmd' ? 'команда, которая выдаёт ключ' : 'ключа нет'}, потолок $${s.budget}, модель ${s.model || 'по умолчанию'}`,
  );
  return info();
}

/**
 * The environment of Claude on credits: without the tab's ANTHROPIC_* and CLAUDE* variables, so the key and the login come only through apiKeyHelper.
 * The command that gives the key has it too: Windows looks for a short name there in PATH only, not in the current folder.
 */
function cleanEnv(env: NodeJS.ProcessEnv = process.env) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env))
    if (v !== undefined && !/^(ANTHROPIC|CLAUDE|NoDefaultCurrentDirectoryInExePath$)/i.test(k)) out[k] = v;
  if (process.platform === 'win32') out.NoDefaultCurrentDirectoryInExePath = '1';
  return out;
}

/** Where the command that gives the key works, for "Check" and for a request: never the folder of a project. */
const helperDir = () => os.homedir();

/**
 * Kills the process tree: claude.cmd → node → claude; kill() would kill only the top one. On Windows through Processes.killTree
 * (D-031, the rule of D-023): it takes the child itself and kills only while Node still holds it and it has not exited, so a pid
 * that Windows gave to another process is never killed. Never rejects.
 */
function killTree(c: ChildProcess) {
  if (!c.pid) return;
  if (process.platform === 'win32') {
    void (require('./processes') as typeof import('./processes.ts')).processes().killTree(c);
  } else {
    try {
      process.kill(c.pid);
    } catch {
      // nothing to do, as before
    }
  }
}

/**
 * The check button (t1356): a short Haiku request through claude -p with apiKeyHelper, the same path as the credits tab.
 * The reply { ok: true, cost } means the key works; { ok: false, error } carries Anthropic's error text from the stream.
 * With a wrong key Claude retries up to 10 times (api_retry 401, scouting t1355); the first 401 is already the answer, and the process is killed.
 * o: claude - [file, arguments before our own] (probe), cwd - Claude's working folder.
 */
async function check(
  o: { claude?: [string, string[]]; cwd?: string } = {},
): Promise<{ ok: boolean; error?: string; cost?: number; session?: string }> {
  const cmd = helper();
  if (!cmd) return { ok: false, error: tr('apiKey.err7', 'Key not set') };
  let prog = o.claude;
  if (!prog) {
    const f = require('./find-program').findProgram('claude');
    if (!f)
      return {
        ok: false,
        error: tr('apiKey.err8', 'Claude Code not found: {v0}', { v0: require('./find-program').notFound(['claude']) }),
      };
    prog = [f.file, f.pre];
  }
  const dir = path.join(path.dirname(file), 'api-check');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // nothing to do, as before
  }
  // The settings file holds only the helper command, with no key in it.
  const conf = path.join(dir, 'settings.json');
  fs.writeFileSync(conf, JSON.stringify({ apiKeyHelper: cmd }));
  const cwd = o.cwd || dir;
  const args = [
    ...prog[1],
    '-p',
    'Reply with one word: ok',
    '--output-format',
    'stream-json',
    '--verbose',
    '--settings',
    conf,
    '--setting-sources',
    '',
    '--model',
    'haiku',
    '--max-budget-usd',
    String(CHECK_BUDGET),
    '--no-session-persistence',
  ];
  return new Promise((res) => {
    let done = false;
    let buf = '';
    const said: string[] = [];
    const c = spawn(prog[0], args, { cwd, env: cleanEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const finish = (r: { ok: boolean; error?: string; cost?: number; session?: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      killTree(c);
      log(`кредиты API: «Проверить» — ${r.ok ? `ключ работает ($${r.cost})` : `ошибка: ${r.error}`}`);
      res(r);
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: tr('apiKey.err9', 'Claude did not answer within {v0} s', { v0: CHECK_WAIT / 1000 }),
        }),
      CHECK_WAIT,
    );
    c.on('error', (e) =>
      finish({ ok: false, error: tr('apiKey.err10', 'Claude did not start: {message}', { message: e.message }) }),
    );
    c.stderr.on('data', (d) => {
      if (said.join('').length < 2000) said.push(String(d));
    });
    c.stdout.on('data', (d) => {
      buf += String(d);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        let m: any;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (!m || typeof m !== 'object') continue;
        if (m.type === 'system' && m.subtype === 'api_retry' && (m.error_status === 401 || m.error_status === 403)) {
          finish({ ok: false, error: `Anthropic: ${m.error_status} ${m.error || ''}`.trim() });
        } else if (m.type === 'assistant' && m.error && m.message && Array.isArray(m.message.content)) {
          const t = m.message.content
            .map((x: any) => (x && typeof x.text === 'string' ? x.text : ''))
            .join(' ')
            .trim();
          if (t) said.push(t);
        } else if (m.type === 'result') {
          if (m.is_error || m.subtype !== 'success')
            finish({
              ok: false,
              error: String(m.result || (m.errors && m.errors.join('; ')) || m.subtype || 'ошибка').slice(0, 500),
            });
          else finish({ ok: true, cost: Number(m.total_cost_usd) || 0, session: String(m.session_id || '') });
        }
      }
    });
    c.on('exit', (code) =>
      setTimeout(
        () => finish({ ok: false, error: (said.join(' ').trim() || `Claude вышел с кодом ${code}`).slice(0, 500) }),
        50,
      ),
    );
  });
}

/** The data folder, for probes without Electron. */
function init(dataDir: string, l?: (m: string) => void) {
  file = path.join(dataDir, 'api-key.json');
  if (l) log = l;
}

let registered = false;

/** The channels of the Settings window. */
function register(c: { dataDir: string; log: (m: string) => void }) {
  if (registered) return;
  registered = true;
  init(c.dataDir, c.log);
  // The apikey channels (group settings, contract/ipc/settings.ts) go through main's IPC adapter (Migration 04 S6).
  const serveSettings = (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('settings');
  const sender = require('./sender') as typeof import('./sender.ts');
  serveSettings('apikey:get', (e) => (sender.allowed(e, 'apikey:get') ? info() : sender.refused()));
  serveSettings('apikey:save', (e, patch) => (sender.allowed(e, 'apikey:save') ? save(patch) : sender.refused()));
  serveSettings('apikey:check', (e) =>
    sender.allowed(e, 'apikey:check') ? check({ cwd: helperDir() }) : sender.refused(),
  );
}

export { register, init, info, save, helper, helperDir, check, cleanEnv, BUDGET_DEF, MODELS };
