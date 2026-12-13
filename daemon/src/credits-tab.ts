// The "Claude Agent · credits" tab (t1357, the task document for the credits tab): a program the daemon starts in the tab's terminal,
// the way it starts claude for a normal tab. It starts claude -p --input-format stream-json --output-format stream-json itself — that is the Agent SDK mode,
// which is paid with API credits (scouting t1355). We do not start ordinary Claude Code with its conversation window on an API key: credits do not cover it.
// The terminal shows a feed (what the agent does, its replies, the price of a turn) and an input line below: Enter sends the next message, Ctrl+C interrupts the turn
// with an interrupt control message (a process with pipes has no signal, scouting t1355 item 2). The tab lives in the daemon and survives the window closing.
// The key goes only through apiKeyHelper (main\api-key.js helper): it does not reach the environment or the arguments. ANTHROPIC_* and CLAUDE* are cut from the tab's environment.
// The conversation id comes from the core (--session-id, main\terminals.js launch); after a daemon restart the core starts the wrapper with --resume.
// The "working / done" marks are the daemon hooks from --settings (they arrive in -p, t1355 item 1). Claude does not send Stop for an interrupted turn or a budget ceiling —
// then the wrapper sends Stop itself to the same hook receiver (KERMACH_HOOK_PORT, the key and the tab number from the daemon's environment).
// Run: <Kermach or node> credits-tab.js --data <data folder> --session <id> [--resume] [--hooks <daemon settings file>] [--bypass] [--card]
// --card (t1553) — a Roadmap card tab: the permission mode comes from the user's settings, not acceptEdits.
// Replacing claude for checks — KERMACH_CREDITS_CLAUDE=<file.js>: it is started with the same node and the same arguments.
// The "agent" job (t1518): --job <file.json> — no input line: a trimmed mode (--system-prompt from plugins\credits\agent.md, a whitelist of
// tools, no subagents, advisor, browser or MCP, no user settings), one message, the result in the out file, then exit.
// The job's commands are checked by the PreToolUse hook — this same program with --gate <file.json>: claude itself lets "safe" commands
// (echo, node --version) past --permission-prompts (probe t1518 probe-perm), and the hook sees every one. The decision is main.js cmdAllowed.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? String(process.argv[i + 1] || '') : '';
};
const has = (name: string) => process.argv.includes(name);

/**
 * The PreToolUse hook of the job (t1518): the input is the JSON of a tool call; a command from the job's list gets the decision allow,
 * anything else gets a refusal with a reason: the agent reads it and ends its answer with a line saying the permission was missing (see the string in `reason`). Broken input is a refusal: better one refusal too many than one command too many.
 * @param file JSON { allow: string[], copy: string }
 */
function gate(file: string) {
  let s = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    s += d;
  });
  process.stdin.on('end', () => {
    let m: any = {};
    let allow: string[] = [];
    try {
      m = JSON.parse(s);
    } catch {}
    let copy = '';
    try {
      const g = JSON.parse(fs.readFileSync(file, 'utf8'));
      allow = g.allow || [];
      copy = String(g.copy || '');
    } catch {}
    const cmd = String((m && m.tool_input && m.tool_input.command) || '');
    // An allowed command gets an explicit allow: a silent exit would leave the decision to claude, and in -p with --permission-prompts none
    // it rejects by itself the commands that need confirmation (t1510; check t1518, round 1).
    if (cmd && require('../../plugins/credits/main').cmdAllowed(cmd, allow, copy)) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'allow',
            permissionDecisionReason: 'команда из списка задания',
          },
        }),
      );
      process.exit(0);
    }
    const reason = `нет разрешения на команду «${cmd}»: её нет в списке задания. Не обходи её. Если без неё задание не сделать — закончи ответ строкой «не хватило разрешения на ${cmd}».`;
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      }),
    );
    process.exit(0);
  });
}
// The hook mode loads nothing else: the rest of the program is one function (it was a top-level `return` in JavaScript).
if (has('--gate')) gate(arg('--gate'));
else tab();

/** The tab: everything below runs only when the program is not the hook (--gate). */
function tab(): void {
  /** The "agent" job (t1518): { id, prompt, system, allow, model, effort, out, gate }. */
  let JOB: any = null;
  if (has('--job')) {
    try {
      JOB = JSON.parse(fs.readFileSync(arg('--job'), 'utf8'));
    } catch (e) {
      process.stdout.write(`credits-tab: файл задания не прочитан: ${e instanceof Error ? e.message : e}\n`);
      process.exit(2);
    }
  }

  const DATA = arg('--data');
  const SESSION = arg('--session');
  const HOOKS = arg('--hooks');
  const BYPASS = has('--bypass');
  // The card flags from the plugin (t1478, ALLOW_FLAGS.credits in main\terminals.js, the core has already checked them): the card's model beats the model
  // from the "API credits" settings; the effort and the subagent ban (--disallowedTools=Agent, only with "=") are taken as they are.
  // A permission question to the human (t1510): an ordinary tab without --bypass. claude -p with --permission-prompts host --permission-prompt-tool stdio
  // sends a control_request can_use_tool for whatever would ask "may I?" (mkdir … && {…}, kermach roadmap close — probe spikes\t1510-perm\probe-ask.txt),
  // the tab shows it in the feed and waits for an answer. A job (JOB) still has no questions: the list is held by the gatekeeper hook (d618).
  const ASK = !JOB && !BYPASS;
  // A Roadmap card (t1553, the core sets the --card flag, main\terminals.js launchWith): the permission mode comes from the user's settings, with no --permission-mode,
  // as for a card on a subscription. With acceptEdits claude -p asked about compound commands (cd …; ls | head; git log), in auto mode it did not
  // (live probe spikes\t1553-mode\raw-*-hard.txt). The questions an ordinary claude would ask still go to the feed (ASK).
  const CARD = !JOB && !BYPASS && has('--card');
  const CARD_MODEL = (JOB && JOB.model) || arg('--model');
  const CARD_EFFORT = (JOB && JOB.effort) || arg('--effort');
  const NO_AGENT = !!JOB || has('--disallowedTools=Agent');
  /** The trimmed mode of a job (probe t1516): only these tools; the forbidden ones are also listed, as in the task document (item 2). */
  const JOB_TOOLS = 'Bash,Read,Edit,Write,Glob,Grep';
  const JOB_DENY = ['Agent', 'Task', 'Workflow', 'advisor', 'WebFetch', 'WebSearch', 'mcp__*'];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const ak = require('../../dist/main/api-key');
  const { findProgram } = require('../../dist/main/find-program');

  // The feed colours are the 16 terminal colours: the window theme recolours them, no RGB of our own is needed.
  const C = {
    dim: '\x1b[2m',
    bold: '\x1b[1m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    cyan: '\x1b[36m',
    off: '\x1b[0m',
  };
  const out = (s: string) => process.stdout.write(s);

  /** claude's permission questions waiting for the human's answer (t1510): one at a time, in order. */
  const asks: { id: string; tool: string; input: any }[] = [];
  /** The input line: what has been typed and whether the prompt is shown. */
  let line = '';
  let promptShown = false;
  /** Shows the input line at the bottom. */
  function prompt() {
    out(
      `\r\x1b[2K${asks.length ? `${C.yellow}${C.bold}Разрешить? Enter или «д» — да, «н» — нет: ${C.off}` : `${C.bold}> ${C.off}`}${line}`,
    );
    promptShown = true;
  }
  /** A feed line: erase the input line, print, put the input line back. Line breaks are \r\n: a terminal in raw mode does not add them. */
  function say(s: string) {
    if (JOB) {
      out(s.replace(/\r?\n/g, '\r\n') + '\r\n');
      return;
    }
    if (promptShown) out('\r\x1b[2K');
    out(s.replace(/\r?\n/g, '\r\n') + '\r\n');
    prompt();
  }

  /** An amount in dollars: 0.42 becomes "$0,42" (decimal comma), small sums go to 4 decimal places. */
  const usd = (n: number) =>
    `$${(n >= 0.1 ? n.toFixed(2) : n >= 0.001 ? n.toFixed(3) : n.toFixed(4)).replace('.', ',')}`;
  /** The duration of a turn: minutes and seconds ("3 min 10 s") or seconds only, in Russian. */
  const dur = (ms: number) => {
    const s = Math.round(ms / 1000);
    return s >= 60 ? `${Math.floor(s / 60)} мин ${s % 60} с` : `${s} с`;
  };

  // The tab's total survives a restart of claude and of the daemon: total_cost_usd in result counts from the start of this claude run, not of the whole tab (t1355 item 2).
  const totalFile = DATA && UUID.test(SESSION) ? path.join(DATA, 'credits', `${SESSION}.json`) : '';
  let tabTotal = 0;
  try {
    tabTotal = Number(JSON.parse(fs.readFileSync(totalFile, 'utf8')).total) || 0;
  } catch {}
  /** The model of the claude run — for the spending journal. */
  let runModel = '';
  /**
   * The spending journal (t1358): one JSON line per turn in <data>/credits/journal.jsonl — "Limits" sums it for the month.
   * Claude reports $0 for an interrupted turn (t1355 item 2): it is written with unpriced, so that the zero does not look like a free turn.
   * @param kind success | budget | interrupted | error
   */
  function journal(cost: number, kind: string) {
    if (!DATA || !UUID.test(SESSION)) return;
    const row = {
      at: Date.now(),
      project: (JOB && JOB.project) || process.cwd(),
      session: SESSION,
      model: runModel,
      cost: Math.round(cost * 1e8) / 1e8,
      kind,
      ...(JOB ? { job: String(JOB.id || '') } : {}),
      ...(kind === 'interrupted' && cost === 0 ? { unpriced: true } : {}),
    };
    try {
      fs.mkdirSync(path.join(DATA, 'credits'), { recursive: true });
      fs.appendFileSync(path.join(DATA, 'credits', 'journal.jsonl'), `${JSON.stringify(row)}\n`);
    } catch {}
  }
  function saveTotal() {
    if (!totalFile) return;
    try {
      fs.mkdirSync(path.dirname(totalFile), { recursive: true });
      fs.writeFileSync(totalFile, JSON.stringify({ total: Math.round(tabTotal * 1e8) / 1e8 }));
    } catch {}
  }

  /**
   * An event to the daemon's hook receiver, as if from a Claude hook. Stop — Claude does not send it after an interrupt or a budget ceiling;
   * PermissionRequest with tool_name and tool_input — a permission question (t1510): the tab is "waiting for an answer", and the dashboard says that permission is asked for;
   * UserPromptSubmit without text — the answer is given, "working" again (there is no spinner here by which the daemon sees work in an ordinary tab).
   */
  function hook(event: string, extra?: object) {
    const port = Number(process.env.KERMACH_HOOK_PORT);
    if (!port) return;
    const body = JSON.stringify({ hook_event_name: event, session_id: SESSION, from: 'credits-tab', ...(extra || {}) });
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: '/hook/claude',
      method: 'POST',
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json',
        'X-Kermach-Token': process.env.KERMACH_HOOK_TOKEN || '',
        'X-Kermach-Tab': process.env.KERMACH_TAB_KEY || '',
      },
    });
    req.on('error', () => {});
    req.on('timeout', () => req.destroy());
    req.end(body);
  }

  /**
   * The --settings file for claude: the daemon hooks and apiKeyHelper. Claude takes one --settings, so both go into one file in the data folder.
   * The key is not in the file: the helper is a command that hands it out. The status line is not drawn in -p, so we drop it.
   */
  function settingsFile(helper: string) {
    let base: any = {};
    if (HOOKS) {
      try {
        base = JSON.parse(fs.readFileSync(HOOKS, 'utf8'));
      } catch {}
    }
    delete base.statusLine;
    if (JOB && JOB.gate) {
      // The gatekeeper of the job's commands: this same program with --gate. Forward slashes — Claude passes the hook command to bash (Git Bash).
      const q = (p: string) => `"${p.replace(/\\/g, '/')}"`;
      const pre = Array.isArray(base.hooks && base.hooks.PreToolUse) ? base.hooks.PreToolUse : [];
      base.hooks = {
        ...(base.hooks || {}),
        PreToolUse: [
          ...pre,
          {
            matcher: 'Bash|PowerShell',
            hooks: [{ type: 'command', command: `${q(process.execPath)} ${q(__filename)} --gate ${q(JOB.gate)}` }],
          },
        ],
      };
    }
    const f = path.join(DATA, 'credits', `${SESSION}.settings.json`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ ...base, apiKeyHelper: helper }, null, 2));
    return f;
  }

  /** A short line on what a tool does: "Read src/x.js", "Bash: node --check …". */
  function toolLine(name: string, inp: any) {
    const i = inp && typeof inp === 'object' ? inp : {};
    const what = i.command || i.file_path || i.path || i.pattern || i.url || i.description || i.query || '';
    const s = String(what)
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return `${C.cyan}▸ ${name}${s ? (i.command ? ': ' : ' ') + (s.length > 160 ? s.slice(0, 157) + '…' : s) : ''}${C.off}`;
  }

  let child: import('child_process').ChildProcess | null = null;
  /** claude has been started at least once in this wrapper: the next start is --resume. After a daemon restart the core passes --resume at once. */
  let started = has('--resume');
  let working = false;
  /** The turn was interrupted with Ctrl+C — its result will arrive as error_during_execution. */
  let interrupted = false;
  let turnAt = 0;
  /** total_cost_usd of the previous result of this claude run: the price of a turn is the difference. */
  let runCost = 0;
  /** The budget ceiling of this run — for the message. */
  let budget = 0;
  /** What to say when claude is not running: why, and what Enter does. */
  let stopped = '';
  /** The feed has already said why claude was stopped (the ceiling): claude's exit stays silent. */
  let told = false;
  let reqNo = 0;

  /** Starts claude. A start error is one line in the feed, and the next Enter tries again. */
  function start(): boolean {
    ak.init(DATA);
    const info = ak.info();
    const helper = ak.helper();
    if (!helper) {
      stopped = 'Ключ API не задан: «Настройки» → «Кредиты API».';
      say(`${C.red}✗ ${stopped}${C.off}`);
      return false;
    }
    const fake = process.env.KERMACH_CREDITS_CLAUDE || '';
    const found = fake ? { file: process.execPath, pre: [fake] } : findProgram('claude');
    if (!found) {
      stopped = 'Claude Code не найден.';
      say(`${C.red}✗ ${stopped}${C.off}`);
      return false;
    }
    let conf;
    try {
      conf = settingsFile(helper);
    } catch (e) {
      stopped = `Файл настроек не записан: ${e instanceof Error ? e.message : e}`;
      say(`${C.red}✗ ${stopped}${C.off}`);
      return false;
    }
    // The ceiling from the job (t1522: the "On credits" buttons ask the human for it) beats the general one from the settings.
    const jb = JOB ? Number(JOB.budget) : NaN;
    budget = Number.isFinite(jb) && jb > 0 ? jb : info.budget;
    const model = CARD_MODEL || info.model || '';
    runModel = model;
    // File edits in the project folder go without a question. Anything else that needs a question: in an ordinary tab, a question to the human in the feed (t1510),
    // in a job, a refusal (nobody to ask, the list is held by the gatekeeper hook). A card tab (CARD, t1553) takes the mode from the user's settings.
    const mode = BYPASS && !JOB ? ['--dangerously-skip-permissions'] : CARD ? [] : ['--permission-mode', 'acceptEdits'];
    const prompts = ASK
      ? ['--permission-prompts', 'host', '--permission-prompt-tool', 'stdio']
      : ['--permission-prompts', 'none'];
    // A job runs without the user's settings (--setting-sources ''): the permission rules in ~/.claude would let commands past the job's list;
    // the gatekeeper hook and apiKeyHelper are in the --settings file, which is read anyway (probe t1518 probe-gate).
    const lean = JOB
      ? [
          '--system-prompt',
          String(JOB.system || ''),
          '--setting-sources',
          '',
          '--tools',
          JOB_TOOLS,
          '--disallowedTools',
          ...JOB_DENY,
          '--strict-mcp-config',
        ]
      : NO_AGENT
        ? ['--disallowedTools=Agent']
        : [];
    const args = [
      ...found.pre,
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--settings',
      conf,
      ...mode,
      ...prompts,
      '--max-budget-usd',
      String(budget),
      ...(model ? ['--model', model] : []),
      ...(CARD_EFFORT ? ['--effort', CARD_EFFORT] : []),
      ...lean,
      ...(started ? ['--resume', SESSION] : ['--session-id', SESSION]),
    ];
    const env = ak.cleanEnv();
    // The daemon starts the wrapper with its own binary as node; claude need not know that.
    delete env.ELECTRON_RUN_AS_NODE;
    // The gatekeeper hook is this same binary: Kermach.exe without ELECTRON_RUN_AS_NODE would open the program window.
    if (fake || (JOB && process.versions.electron)) env.ELECTRON_RUN_AS_NODE = '1';
    let c;
    try {
      c = spawn(found.file, args, { cwd: process.cwd(), env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      stopped = `Claude не запустился: ${e instanceof Error ? e.message : e}`;
      say(`${C.red}✗ ${stopped}${C.off}`);
      return false;
    }
    child = c;
    told = false;
    runCost = 0;
    stopped = '';
    say(
      `${C.dim}${started ? 'продолжаю разговор' : 'новый разговор'} ${SESSION} · ${model || 'модель по умолчанию'}${CARD_EFFORT ? ` · усилие ${CARD_EFFORT}` : ''}${NO_AGENT ? ' · без субагентов' : ''} · потолок запуска ${usd(budget)}${BYPASS ? ' · без вопросов о разрешениях' : CARD ? ' · разрешения — из настроек Claude' : ''}${C.off}`,
    );
    started = true;
    let buf = '';
    const err: string[] = [];
    // Text, not bytes (t2101): a letter split between chunks would otherwise become the replacement character.
    if (c.stdout) c.stdout.setEncoding('utf8');
    if (c.stderr) c.stderr.setEncoding('utf8');
    c.stdout &&
      c.stdout.on('data', (d) => {
        buf += String(d);
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const l = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          let m: any;
          try {
            m = JSON.parse(l);
          } catch {
            continue;
          }
          if (m && typeof m === 'object' && child === c) onEvent(m, c);
        }
      });
    c.stderr &&
      c.stderr.on('data', (d) => {
        if (err.join('').length < 2000) err.push(String(d));
      });
    c.stdin && c.stdin.on('error', () => {});
    c.on('error', (e) => {
      if (child === c) say(`${C.red}✗ Claude не запустился: ${e.message}${C.off}`);
    });
    c.on('exit', (code) => {
      if (child !== c) return;
      child = null;
      // Nobody is left to answer the questions of a claude that has exited.
      if (asks.length) {
        asks.length = 0;
        line = '';
      }
      const was = working;
      working = false;
      if (JOB) {
        jobEnd(
          stopped ||
            `Claude вышел${code ? ` с кодом ${code}` : ''}${err.length ? `: ${err.join('').trim().slice(0, 300)}` : ''}`,
        );
        return;
      }
      if (told) {
        told = false;
        if (was) hook('Stop');
        return;
      }
      if (!stopped)
        stopped = `Claude вышел${code ? ` с кодом ${code}` : ''}${err.length ? `: ${err.join('').trim().slice(0, 300)}` : ''}.`;
      say(`${C.yellow}■ ${stopped} Enter — продолжить разговор.${C.off}`);
      if (was) hook('Stop');
    });
    return true;
  }

  /** An answer to a claude control request. */
  function control(c: import('child_process').ChildProcess, id: string, response: any) {
    try {
      c.stdin &&
        c.stdin.write(
          JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } }) +
            '\n',
        );
    } catch {}
  }

  /**
   * Shows the first question of the queue and tells the daemon "waiting for an answer". With the daemon hooks (--hooks) claude also sends PermissionRequest itself,
   * and Notification permission_prompt after ~6 s, only if there is no answer yet (spikes\t1510-perm\probe-live-hooks*.txt): a duplicate is harmless,
   * and without --hooks this is the only way the daemon sees the question.
   */
  function showAsk() {
    const a = asks[0];
    if (!a) return;
    say(`${C.yellow}${C.bold}? Агент просит разрешение:${C.off} ${toolLine(a.tool, a.input)}`);
    hook('PermissionRequest', { tool_name: a.tool, tool_input: a.input });
  }

  /**
   * The human's answer to the first question of the queue (t1510). allow carries the same input, deny carries a reason: the agent reads it.
   */
  function answer(ok: boolean, why?: string) {
    const a = asks.shift();
    if (!a || !child) return;
    control(
      child,
      a.id,
      ok
        ? { behavior: 'allow', updatedInput: a.input }
        : {
            behavior: 'deny',
            message:
              why ||
              'Человек отклонил это действие. Не обходи его другим способом; если без него не сделать — скажи об этом в ответе.',
          },
    );
    say(ok ? `${C.green}  ✓ разрешено${C.off}` : `${C.yellow}  ✗ отклонено${C.off}`);
    if (asks.length) showAsk();
    else if (working) hook('UserPromptSubmit');
  }

  /** An event of the claude stream. */
  function onEvent(m: any, c: import('child_process').ChildProcess) {
    if (m.type === 'control_request' && m.request && typeof m.request === 'object') {
      const id = String(m.request_id || '');
      if (m.request.subtype !== 'can_use_tool') {
        // The tab does not serve any other request: it answers with an error so that claude does not wait for it for ever.
        try {
          c.stdin &&
            c.stdin.write(
              JSON.stringify({
                type: 'control_response',
                response: {
                  subtype: 'error',
                  request_id: id,
                  error: `вкладка на кредитах не обслуживает ${m.request.subtype}`,
                },
              }) + '\n',
            );
        } catch {}
        return;
      }
      const tool = String(m.request.tool_name || '?');
      const input = m.request.input && typeof m.request.input === 'object' ? m.request.input : {};
      if (tool === 'AskUserQuestion') {
        // The feed has no window for choosing an answer: the question goes as text at the end of the reply, and the human answers with the next message.
        control(c, id, {
          behavior: 'deny',
          message:
            'Окна вопросов здесь нет. Задай вопрос текстом в конце ответа — человек ответит следующим сообщением.',
        });
        return;
      }
      asks.push({ id, tool, input });
      if (asks.length === 1) showAsk();
      return;
    }
    if (m.type === 'control_cancel_request') {
      // claude withdrew its question (the turn was interrupted) — remove it from the queue.
      const i = asks.findIndex((a) => a.id === String(m.request_id || ''));
      if (i >= 0) {
        asks.splice(i, 1);
        if (i === 0) {
          line = '';
          if (asks.length) showAsk();
          else prompt();
        }
      }
      return;
    }
    if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
      for (const x of m.message.content) {
        if (!x || typeof x !== 'object') continue;
        if (x.type === 'text' && String(x.text || '').trim()) say(`${C.bold}Агент:${C.off} ${String(x.text).trim()}`);
        else if (x.type === 'tool_use') say(toolLine(String(x.name || '?'), x.input));
      }
    } else if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
      // A permission refusal and a tool error go on one line: the agent learns of them by itself, the human sees what it was.
      for (const x of m.message.content) {
        if (x && x.type === 'tool_result' && x.is_error) {
          const t = (
            Array.isArray(x.content)
              ? x.content.map((y: any) => (y && y.text) || '').join(' ')
              : String(x.content || '')
          )
            .replace(/\s+/g, ' ')
            .trim();
          say(`${C.yellow}  ✗ ${t.length > 200 ? t.slice(0, 197) + '…' : t}${C.off}`);
        }
      }
    } else if (m.type === 'system' && m.subtype === 'api_retry' && (m.error_status === 401 || m.error_status === 403)) {
      // With a wrong key Claude retries the request for minutes (t1355 item 3): the very first 401 is the answer.
      stopped = `Ключ не работает: Anthropic ${m.error_status} ${m.error || ''}`.trim() + '.';
      working = false;
      killTree(c.pid);
      hook('Stop');
    } else if (m.type === 'result') {
      const total = Number(m.total_cost_usd) || 0;
      const cost = Math.max(0, total - runCost);
      runCost = Math.max(runCost, total);
      tabTotal += cost;
      saveTotal();
      const was = working;
      working = false;
      const tail = `${usd(cost)} · ${dur(Date.now() - turnAt)} · всего за вкладку ${usd(tabTotal)}`;
      journal(
        cost,
        m.subtype === 'success' && !m.is_error
          ? 'success'
          : m.subtype === 'error_max_budget_usd'
            ? 'budget'
            : interrupted || m.subtype === 'error_during_execution'
              ? 'interrupted'
              : 'error',
      );
      if (m.subtype === 'success' && !m.is_error) say(`${C.green}✓ ход завершён · ${tail}${C.off}`);
      else if (m.subtype === 'error_max_budget_usd') {
        // Claude is alive, but every next message of this run at once gets the same refusal (probe t1357 probe-budget): a new run with --resume is needed.
        stopped = `Потолок ${usd(budget)} на запуск достигнут.`;
        told = true;
        killTree(c.pid);
        say(
          `${C.yellow}■ потолок ${usd(budget)} на запуск достигнут · ${tail}. Enter — продолжить с новым потолком (меняется в «Настройки» → «Кредиты API»).${C.off}`,
        );
        if (was) hook('Stop');
      } else if (interrupted || m.subtype === 'error_during_execution') {
        // An interrupted turn is reported as $0 although the model had time to work (t1355 item 2): the real spending is in the Console.
        say(
          `${C.yellow}■ ход прерван · ${tail}${cost === 0 ? ' (за прерванный ход Claude цену не сообщает)' : ''}${C.off}`,
        );
        if (was) hook('Stop');
      } else {
        say(
          `${C.red}✗ ход с ошибкой (${m.subtype}): ${String(m.result || (Array.isArray(m.errors) && m.errors.join('; ')) || '').slice(0, 300)} · ${tail}${C.off}`,
        );
        if (was) hook('Stop');
      }
      interrupted = false;
      if (JOB) {
        // A job is one turn: we remember the result and close claude by closing its input; claude's exit writes the result file (jobEnd).
        const denials = Array.isArray(m.permission_denials) ? m.permission_denials : [];
        jobResult = {
          subtype: String(m.subtype || ''),
          ok: m.subtype === 'success' && !m.is_error,
          cost,
          session: SESSION,
          text: String(m.result || '').slice(0, 4000),
          turns: Number(m.num_turns) || 0,
          denied: denials.map((d: any) => ({
            tool: String((d && d.tool_name) || ''),
            command: String((d && d.tool_input && (d.tool_input.command || d.tool_input.file_path)) || ''),
          })),
        };
        try {
          if (c.stdin) c.stdin.end();
        } catch {}
      }
    }
  }

  /** The result of the job of this claude run (t1518); null — there was no result. */
  let jobResult: any = null;
  /** The job is over: the result file for the runner (main.js run), then exit. @param reason why claude exited, if there is no result */
  function jobEnd(reason: string) {
    const res = jobResult || {
      subtype: 'no_result',
      ok: false,
      cost: 0,
      session: SESSION,
      text: '',
      turns: 0,
      denied: [],
      error: reason,
    };
    try {
      fs.writeFileSync(String(JOB.out), JSON.stringify(res));
    } catch (e) {
      out(`credits-tab: файл итога не записан: ${e instanceof Error ? e.message : e}\r\n`);
      process.exit(3);
    }
    process.exit(jobResult ? 0 : 1);
  }

  /** Kills the tree of claude: claude.cmd, node, claude. */
  function killTree(pid: number | undefined) {
    if (!pid) return;
    if (process.platform === 'win32') {
      spawn(
        path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/T', '/F', '/PID', String(pid)],
        { windowsHide: true, stdio: 'ignore' },
      ).on('error', () => {});
    } else {
      try {
        process.kill(pid);
      } catch {}
    }
  }

  /** Sends what was typed to the agent. */
  function send(text: string) {
    const t = text.trim();
    if (asks.length) {
      // A permission question is waiting: claude would not read a new message now, so Enter is the answer.
      const w = t.toLowerCase();
      if (!w || /^(д|да|y|yes)$/.test(w)) answer(true);
      else if (/^(н|нет|n|no)$/.test(w)) answer(false);
      else say(`${C.dim}Сначала ответьте на вопрос о разрешении: Enter или «д» — разрешить, «н» — отклонить.${C.off}`);
      return;
    }
    if (!t) {
      if (!child && stopped) {
        if (!start()) return;
      }
      prompt();
      return;
    }
    if (!child && !start()) return;
    const c = child as import('child_process').ChildProcess;
    say(`${C.bold}Вы:${C.off} ${t}`);
    if (!working) {
      working = true;
      turnAt = Date.now();
    }
    c.stdin && c.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: t } }) + '\n');
  }

  /** Ctrl+C: a turn is running — interrupt it; otherwise a hint, and the tab does not close. */
  function ctrlC() {
    if (child && working && !interrupted) {
      interrupted = true;
      // Waiting questions are refused, otherwise claude may wait for their answers and not notice the interrupt.
      while (asks.length) answer(false, 'Человек прервал ход.');
      line = '';
      say(`${C.yellow}… прерываю ход${C.off}`);
      child.stdin &&
        child.stdin.write(
          JSON.stringify({ type: 'control_request', request_id: `irq${++reqNo}`, request: { subtype: 'interrupt' } }) +
            '\n',
        );
    } else if (line) {
      line = '';
      prompt();
    } else say(`${C.dim}Ctrl+C прерывает ход агента. Закрыть вкладку — крестиком на ярлыке.${C.off}`);
  }

  /** Keyboard input: the terminal is in raw mode, Enter is \r, Ctrl+C is \x03. Arrows and other ESC sequences are not handled. */
  function onKeys(d: string) {
    const s = d.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[O\]][^\x07\x1b]*(\x07|\x1b\\)?|\x1b./g, '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i] as string;
      if (ch === '\x03') ctrlC();
      else if (ch === '\r' || ch === '\n') {
        // A paste with line breaks: a \r that is not the last one is a line break inside the message, not a send.
        if (i < s.length - 1 && d.length > 1 && !asks.length) {
          line += '\n';
          continue;
        }
        const t = line;
        line = '';
        send(t);
      } else if (ch === '\x7f' || ch === '\b') {
        line = Array.from(line).slice(0, -1).join('');
        prompt();
      } else if (ch === '\x15') {
        line = '';
        prompt();
      } else if (ch >= ' ' || ch === '\t') {
        line += ch;
        out(ch);
      }
    }
  }

  function main() {
    if (!DATA || !UUID.test(SESSION)) {
      out(`credits-tab: нужны --data и --session <номер разговора>\r\n`);
      process.exit(2);
    }
    if (JOB) {
      // A job: no input, one message. Ctrl+C of the runner kills the whole group; claude is not left an orphan (the exit handler below).
      process.on('exit', () => {
        if (child && child.pid) killTree(child.pid);
      });
      out(`${C.bold}Задание ${JOB.id} · кредиты${C.off}\r\n`);
      if (!start()) jobEnd(stopped);
      else send(String(JOB.prompt || ''));
      return;
    }
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => onKeys(String(d)));
    // The tab's terminal was closed — claude is not left an orphan (the daemon kills the tree with taskkill; this is the fallback).
    process.stdin.on('end', () => {
      // The daemon sees only "exited, code 0" — the reason goes to the tab's journal next to the total.
      try {
        fs.appendFileSync(
          path.join(DATA, 'credits', `${SESSION}.log`),
          `${new Date().toISOString()} ввод закрыт (isTTY ${!!process.stdin.isTTY}), выход\n`,
        );
      } catch {}
      if (child) killTree(child.pid);
      process.exit(0);
    });
    process.on('exit', () => {
      if (child && child.pid) {
        try {
          process.kill(child.pid);
        } catch {}
      }
    });
    out(
      `\x1b]0;Claude Agent · кредиты\x07${C.bold}Claude Agent · кредиты${C.off} ${C.dim}— Enter отправляет сообщение, Ctrl+C прерывает ход${C.off}\r\n`,
    );
    if (tabTotal) out(`${C.dim}за вкладку уже потрачено ${usd(tabTotal)}${C.off}\r\n`);
    // After a daemon restart it continues at once, so that the conversation is alive; a new tab starts claude with the first message.
    if (started) start();
    else prompt();
  }

  main();
}
