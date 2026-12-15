// The workbench check of docs/answers-05-outline.md §6 (2) and §3.13: `vp dev` serves renderer/next/ with
// DevToolsVite; a hidden window opens the workbench page (fake adapter); the MCP server on 127.0.0.1:4774 answers
// list_instances and get_state. Every process it starts is killed by PID tree at the end. Never by name.
// Usage: node test/spike-csp/workbench.cjs [out-dir]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const outDir = path.resolve(process.argv[2] || path.join(__dirname, 'results'));
fs.mkdirSync(outDir, { recursive: true });
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-workbench-'));
const result = { steps: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = 'http://127.0.0.1:5174/workbench.html';
const MCP = 'http://127.0.0.1:4774/mcp';

const kids = [];
const start = (name, file, args, env) => {
  const log = fs.openSync(path.join(base, `${name}.log`), 'w');
  const p = spawn(file, args, { cwd: ROOT, env, stdio: ['ignore', log, log], windowsHide: true });
  kids.push({ name, pid: p.pid });
  result.steps.push(`started ${name}`);
  return p;
};
/** Who listens on the two ports, as address:port. */
const listening = () => {
  const q =
    'Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 4774,5174 } | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort)" }';
  return execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
    .split(/\r?\n/)
    .filter(Boolean)
    .sort();
};

let session = '';
let id = 0;
/** One JSON-RPC call over Streamable HTTP; the answer may come as JSON or as SSE events. */
async function rpc(method, params, extra = {}) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(session ? { 'mcp-session-id': session, 'mcp-protocol-version': '2025-06-18' } : {}),
    ...extra,
  };
  const note = method.startsWith('notifications/');
  const body = JSON.stringify({ jsonrpc: '2.0', ...(note ? {} : { id: ++id }), method, params });
  const res = await fetch(MCP, { method: 'POST', headers, body });
  const sid = res.headers.get('mcp-session-id');
  if (sid) session = sid;
  const text = await res.text();
  if (!text) return { status: res.status };
  const data = /^\s*[{[]/.test(text)
    ? text
    : text
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5))
        .join('');
  try {
    return { status: res.status, ...JSON.parse(data) };
  } catch {
    return { status: res.status, raw: text.slice(0, 500) };
  }
}
const tool = async (name, args) => {
  const r = await rpc('tools/call', { name, arguments: args });
  const text = r.result && r.result.content ? r.result.content.map((c) => c.text).join('\n') : undefined;
  let value = text;
  try {
    value = JSON.parse(String(text));
  } catch {
    // a text answer
  }
  return { isError: !!(r.result && r.result.isError), value, error: r.error };
};

async function main() {
  result.before = listening();
  if (result.before.length) throw new Error(`ports already in use: ${result.before.join(', ')}`);
  const vp = path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');
  start('vp-dev', process.execPath, [vp, 'dev', '-c', 'renderer/next/vite.dev.config.ts'], process.env);
  let ok = false;
  for (let i = 0; i < 120 && !ok; i++) {
    await sleep(500);
    ok = await fetch(PAGE).then(
      (r) => r.ok,
      () => false,
    );
  }
  result.devServer = ok;
  if (!ok) return;
  const html = await (await fetch(PAGE)).text();
  result.pageMeta = (html.match(/<meta[^>]*>/gi) || []).map((m) => m.slice(0, 300));
  result.pageScripts = (html.match(/<script[^>]*>/gi) || []).map((m) => m.slice(0, 300));
  const env = {
    ...process.env,
    WB_URL: PAGE,
    WB_OUT: path.join(base, 'browser.log'),
    WB_DATA: path.join(base, 'browser-data'),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  start('browser', String(require('electron')), [path.join(__dirname, 'workbench-browser.cjs')], env);

  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'spike-client', version: '0.0.0' },
  });
  result.initialize = { status: init.status, server: init.result && init.result.serverInfo, session: !!session };
  await rpc('notifications/initialized', {});
  const tools = await rpc('tools/list', {});
  result.tools = tools.result ? tools.result.tools.map((t) => t.name) : tools;
  // The page connects after it loads: wait until the screen's instance is listed.
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    result.sessions = await tool('list_sessions', {});
    result.instances = await tool('list_instances', {});
    const connected = JSON.stringify(result.sessions.value || '').includes('"connected":true');
    if (connected && !result.instances.isError && JSON.stringify(result.instances.value).includes('Terms')) break;
  }
  result.steps.push('instances read');
}

void main()
  .catch((e) => result.steps.push(`failed: ${(e && e.stack) || e}`))
  .then(async () => {
    // get_state of every listed instance number found in the answer (the shape is the server's).
    const nums = [
      ...new Set(
        (JSON.stringify(result.instances || {}).match(/"instance"\s*:\s*\d+/g) || []).map((s) =>
          Number(s.replace(/\D/g, '')),
        ),
      ),
    ];
    result.instanceNumbers = nums;
    result.states = [];
    for (const n of nums.slice(0, 5))
      result.states.push({
        instance: n,
        ...(await tool('get_state', { instance: n }).catch((e) => ({ failed: String(e) }))),
      });
    // dispatch is off (§3.13): the tool must refuse.
    result.dispatch = await tool('dispatch', { instance: nums[0] || 0, messages: [{ _tag: 'Nothing' }] }).catch(
      (e) => ({ failed: String(e) }),
    );
    // The control of «/mcp refuses requests with an Origin header».
    result.originStatus = await fetch(MCP, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        origin: 'http://evil.example',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'tools/list', params: {} }),
    }).then(
      (r) => r.status,
      (e) => `failed: ${e}`,
    );
    result.listening = listening();
  })
  .catch((e) => result.steps.push(`failed: ${(e && e.stack) || e}`))
  .finally(async () => {
    for (const k of kids.reverse())
      spawnSync('taskkill', ['/T', '/F', '/PID', String(k.pid)], { stdio: 'ignore', windowsHide: true });
    await sleep(1500);
    result.after = listening();
    for (const f of ['vp-dev.log', 'browser.log']) {
      try {
        result[f] = fs.readFileSync(path.join(base, f), 'utf8').split(/\r?\n/).filter(Boolean).slice(-40);
      } catch {
        result[f] = null;
      }
    }
    // No user paths in what is committed: the temporary folder and the home folder are written as %TEMP% and %USERPROFILE%.
    let text = JSON.stringify(result, null, 2);
    for (const [dir, name] of [
      [os.tmpdir(), '%TEMP%'],
      [os.homedir(), '%USERPROFILE%'],
    ]) {
      text = text.split(dir.replace(/\\/g, '\\\\')).join(name).split(dir).join(name);
    }
    fs.writeFileSync(path.join(outDir, 'workbench.json'), text + '\n');
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      // a file still held; the folder is in the temporary folder
    }
    console.log(
      `workbench: ${path.join(outDir, 'workbench.json')}; listening after: ${result.after.join(', ') || 'none'}`,
    );
  });
