// @ts-check
// The "History" plugin (t769), the index thread (worker_threads): it finds the Claude and Codex journals, parses them and maintains the index-db.js database.
// A separate thread, like in "Files" (files\search-worker.js): reading a gigabyte of journals and parsing JSON in the main process would freeze the windows.
// The order of work:
//   1. Walk: top-level <id>.jsonl in <claude>\projects\<folder>\ and rollout-*.jsonl in <codex>\sessions\YYYY\MM\DD\. New and changed files go to the queue.
//   2. The start of new files (Claude 64 KB, Codex up to 1 MB, since its first message is on average 96 KB from the start, t767) goes to sessions at once: the list exists before the index.
//   3. Index: queue files in full as a stream, new first; after that only what was appended, from files.offset. If a file became shorter, it is read again.
//   4. Watching: fs.watch on the roots (an appended journal after 1.5 s) and a full walk once a minute, in case the watcher missed something.
// The main part's requests (main.js) are messages { req, cmd, args }, answered by { req, result } or { req, error }. The events are { event: 'progress' | 'changed' }.
// Requests are answered between index chunks: a file read is an asynchronous stream, and a chunk write is one synchronous transaction.
// Subagents: for Claude, the files <id>\subagents\**\agent-*.jsonl are not part of the walk and are counted and shown in the details.
// For Codex, they are ordinary rollout files with parent_thread_id or source.subagent: a record exists (for the parent's details) but they go neither into the list nor into the text index.
// Antigravity (agy, t1122; the format is in the Russian-named FORMAT .md in spikes\t1119-agy): the text is <agy>\brain\<id>\.system_generated\logs\transcript.jsonl, one line per step;
//   the title and folder are in <agy>\conversation_summaries.db (only title and workspace_uris: status and step_count lag behind there, d330). agy files are only read.
// Grok (t1118; the format is from the copy spikes\t1118-grok\sample): the text is <grok>\sessions\<project folder in URL encoding>\<id>\chat_history.jsonl,
//   the lines have no time; the title, folder and start time are in summary.json next to it (generated_title, info.cwd, created_at). Grok files are only read.
const fs = require('fs');
const path = require('path');
const { isMainThread, parentPort, workerData } = require('worker_threads');

const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
/** The limit of one message's text in the index: a huge log paste does not bloat the database. */
const TEXT_MAX = 50000;
/** Journal lines in one write transaction. */
const BATCH = 2000;
/** A list page. */
const PAGE = 200;
/** Service texts in the person's role are neither the first message nor conversation text. */
const CLAUDE_SKIP = /^(<command-|<local-command-|This session is being continued)/;
const CODEX_SKIP = /^(<|# AGENTS\.md)/;
/** A question at the end of an agent's answer: the last line ends with "?" (only markup characters may follow it), or with a Russian phrase meaning "waiting for an answer" or "write the number" (t1115). */
const ASKS = /[?？][\s*_`)»"]*$|жду (вашего |твоего )?ответа|(напиши|выбери|назови) (номер|вариант)/i;
/** The first message of a Roadmap card agent (t1142): the whole prompt (prompt.md) or a reference to a file (roadmap\main.js longPrompt). A batch "By one agent" is not a card. */
const CARD_RE = /^Промпт карты (t\d+) |Ты работаешь над одной картой роадмапа: (t\d+)\b/;
/** The card number from the first message, or null. @param {string | null | undefined} text */
function cardOf(text) {
  const m = CARD_RE.exec(String(text || ''));
  return m ? m[1] || m[2] : null;
}
/** The tools an agent uses to ask the person and wait for a choice: the name maps to turn_why (t1115). */
const ASK_TOOLS = { AskUserQuestion: 'options', ExitPlanMode: 'plan', request_user_input: 'options', ask_user_question: 'options', exit_plan_mode: 'plan' };
/** A tool answer line: it need not be parsed, only its existence matters, meaning the agent is in the middle of a turn (t1115). */
const TOOL_DONE = Object.freeze({ type: 'tool-done' });

/**
 * How the journal ends (t1115), the fields s.turn and s.turn_why, from which main.js derives the conversation state:
 *   'ask' means the agent asked: a question at the end of the answer (why 'question') or a choice tool without an answer (why 'options' | 'plan');
 *   'done' means the agent finished the turn without a question; 'tool' is the middle of a turn: a tool was called or its answer arrived;
 *   'user' means the person had the last word; 'aborted' means the turn was interrupted (Codex turn_aborted).
 * @param {any} s @param {string} turn @param {string} [why]
 */
function setTurn(s, turn, why) { s.turn = turn; s.turn_why = why || null; }
/** The agent's answer ends with a question. @param {string} text */
function asks(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim()) return ASKS.test(lines[i].trim());
  return false;
}
/** A tool name maps to turn_why for choice tools, otherwise ''. @param {any} name */
const askTool = (name) => (typeof name === 'string' && Object.hasOwn(ASK_TOOLS, name) ? /** @type {any} */ (ASK_TOOLS)[name] : '');

/** The text of message blocks: a string or an array { type: text | input_text | output_text, text }; tool output is not taken. @param {any} c */
function textOf(c) {
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.filter((b) => b && typeof b.text === 'string' && (b.type === 'text' || b.type === 'input_text' || b.type === 'output_text'))
    .map((b) => b.text).join('\n');
}

/** @typedef {'claude' | 'codex' | 'agy' | 'grok'} Agent */
/** A new conversation record. @param {Agent} agent @param {string} id @param {string} file */
const fresh = (agent, id, file) => ({ agent, id, file, cwd: null, branch: null, model: null, agent_name: null, created: null, updated: null,
  messages: 0, first_prompt: null, custom_title: null, ai_title: null, agent_title: null, parent: null, subagents: 0, bytes: 0 });

/**
 * A Claude journal line updates the record fields s; the message for the index is the returned { role, ts, text } or null.
 * @param {any} s @param {any} o
 */
function claudeLine(s, o) {
  if (!o || typeof o !== 'object') return null;
  if (o.timestamp && !s.created) s.created = o.timestamp;
  if (o.cwd && !s.cwd) s.cwd = o.cwd;
  if (o.gitBranch) s.branch = o.gitBranch;
  switch (o.type) {
    case 'custom-title': if (o.customTitle) s.custom_title = String(o.customTitle); return null;
    case 'ai-title': if (o.aiTitle) s.ai_title = String(o.aiTitle); return null;
    case 'agent-name': if (o.agentName) s.agent_title = String(o.agentName); return null;
    case 'agent-setting': if (o.agentSetting) s.agent_name = String(o.agentSetting); return null;
    case 'tool-done': setTurn(s, 'tool'); return null;
    case 'user': case 'assistant': break;
    default: return null;
  }
  if (o.isMeta || o.isSidechain || !o.message) return null;
  const c = o.message.content;
  let tool = false;
  if (Array.isArray(c)) {
    for (const b of c) {
      if (!b) continue;
      if (o.type === 'assistant' && b.type === 'tool_use') { const w = askTool(b.name); setTurn(s, w ? 'ask' : 'tool', w); tool = true; }
      else if (o.type === 'user' && b.type === 'tool_result') { setTurn(s, 'tool'); tool = true; }
    }
  }
  if (o.type === 'assistant' && o.message.model && o.message.model !== '<synthetic>') s.model = o.message.model;
  const text = textOf(o.message.content).trim();
  if (!text || (o.type === 'user' && CLAUDE_SKIP.test(text))) return null;
  if (o.type === 'user' && !s.first_prompt) s.first_prompt = text.slice(0, 2000);
  // Text and a tool call on one line: the call decides the turn, since it comes after the text.
  if (!tool) setTurn(s, o.type === 'user' ? 'user' : asks(text) ? 'ask' : 'done', o.type === 'assistant' && asks(text) ? 'question' : '');
  return { role: o.type, ts: o.timestamp || '', text };
}

/**
 * A Codex journal line updates the record fields s; the message for the index is { role, ts, text } or null.
 * The text is taken from response_item (for the person and the agent); event_msg with the same text is used only for the first message, so it is not counted twice.
 * @param {any} s @param {any} o
 */
function codexLine(s, o) {
  if (o === TOOL_DONE) { setTurn(s, 'tool'); return null; }
  if (!o || typeof o !== 'object' || !o.payload) return null;
  const p = o.payload;
  if (o.type === 'session_meta') {
    if (p.timestamp && !s.created) s.created = p.timestamp;
    if (p.cwd) s.cwd = p.cwd;
    if (p.git && p.git.branch) s.branch = p.git.branch;
    if (p.parent_thread_id) s.parent = String(p.parent_thread_id);
    else if (p.source && typeof p.source === 'object' && p.source.subagent) s.parent = s.parent || '?';
    return null;
  }
  if (o.timestamp && !s.created) s.created = o.timestamp;
  if (o.type === 'turn_context') { if (p.model) s.model = p.model; if (p.cwd && !s.cwd) s.cwd = p.cwd; return null; }
  if (o.type === 'event_msg') {
    if (p.type === 'turn_aborted') setTurn(s, 'aborted');
    else if (p.type === 'task_complete' && s.turn !== 'ask') setTurn(s, 'done');
    if (!s.first_prompt) {
      const t = p.type === 'user_message' ? String(p.message || '')
        : p.type === 'item_completed' && p.item && p.item.type === 'UserMessage' ? textOf(p.item.content) : '';
      if (t.trim() && !CODEX_SKIP.test(t.trim())) s.first_prompt = t.trim().slice(0, 2000);
    }
    return null;
  }
  if (o.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call')) { const w = askTool(p.name); setTurn(s, w ? 'ask' : 'tool', w); return null; }
  if (o.type !== 'response_item' || p.type !== 'message' || (p.role !== 'user' && p.role !== 'assistant')) return null;
  const text = textOf(p.content).trim();
  if (!text || (p.role === 'user' && CODEX_SKIP.test(text))) return null;
  if (p.role === 'user' && !s.first_prompt) s.first_prompt = text.slice(0, 2000);
  if (p.role === 'user') setTurn(s, 'user');
  else setTurn(s, asks(text) ? 'ask' : 'done', asks(text) ? 'question' : '');
  return { role: p.role, ts: o.timestamp || '', text };
}

/**
 * An agy journal line (a step) updates the record fields s; the message for the index is { role, ts, text } or null (t1122).
 * USER_INPUT is the person (the text is inside <USER_REQUEST>); PLANNER_RESPONSE is the model's turn: with tool_calls it is the middle of a turn, and content without them is an answer;
 * thinking does not go into the index. The folder and title come from the summary (agyMeta), not from the journal.
 * @param {any} s @param {any} o
 */
function agyLine(s, o) {
  if (o === TOOL_DONE) { setTurn(s, 'tool'); return null; }
  if (!o || typeof o !== 'object') return null;
  if (o.created_at && !s.created) s.created = o.created_at;
  if (o.type === 'USER_INPUT') {
    const c = String(o.content || '');
    const a = c.indexOf('<USER_REQUEST>');
    const b = c.indexOf('</USER_REQUEST>');
    const text = (a >= 0 && b > a ? c.slice(a + 14, b) : c).trim();
    if (!text) return null;
    if (!s.first_prompt) s.first_prompt = text.slice(0, 2000);
    setTurn(s, 'user');
    return { role: 'user', ts: o.created_at || '', text };
  }
  if (o.type !== 'PLANNER_RESPONSE') return null;
  const tool = Array.isArray(o.tool_calls) && o.tool_calls.length > 0;
  const text = typeof o.content === 'string' ? o.content.trim() : '';
  if (tool) setTurn(s, 'tool');
  else if (text) setTurn(s, asks(text) ? 'ask' : 'done', asks(text) ? 'question' : '');
  return text ? { role: 'assistant', ts: o.created_at || '', text } : null;
}

/** A Grok tool answer "turn interrupted": Ctrl+C or a permission refusal (t1118); the line only marks the end of the turn. */
const GROK_ABORT = Object.freeze({ type: 'grok-abort' });

/**
 * A Grok chat_history.jsonl line updates the record fields s; the message for the index is { role, ts: '', text } or null (t1118).
 * user with prompt_index is the person's request (the text is inside <user_query>); without it the line is a service one (<user_info>, synthetic_reason: system_reminder).
 * assistant: content is a string and tool_calls are calls; system and reasoning are not parsed (parse). The lines have no time.
 * @param {any} s @param {any} o
 */
function grokLine(s, o) {
  if (o === TOOL_DONE) { setTurn(s, 'tool'); return null; }
  if (o === GROK_ABORT) { setTurn(s, 'aborted'); return null; }
  if (!o || typeof o !== 'object') return null;
  if (o.type === 'user') {
    if (o.synthetic_reason || o.prompt_index === undefined) return null;
    const c = textOf(o.content);
    const a = c.indexOf('<user_query>');
    const b = c.lastIndexOf('</user_query>');
    const text = (a >= 0 && b > a ? c.slice(a + 12, b) : c).trim();
    if (!text) return null;
    if (!s.first_prompt) s.first_prompt = text.slice(0, 2000);
    setTurn(s, 'user');
    return { role: 'user', ts: '', text };
  }
  if (o.type !== 'assistant') return null;
  if (o.model_id) s.model = String(o.model_id);
  const calls = Array.isArray(o.tool_calls) ? o.tool_calls : [];
  const text = typeof o.content === 'string' ? o.content.trim() : textOf(o.content).trim();
  if (calls.length) { const w = calls.map((c) => askTool(c && c.name)).find(Boolean) || ''; setTurn(s, w ? 'ask' : 'tool', w); }
  else if (text) setTurn(s, asks(text) ? 'ask' : 'done', asks(text) ? 'question' : '');
  return text ? { role: 'assistant', ts: '', text } : null;
}

/** Parse a journal line by agent. @param {Agent} agent @param {any} s @param {any} o */
const lineOf = (agent, s, o) => (agent === 'claude' ? claudeLine(s, o) : agent === 'codex' ? codexLine(s, o) : agent === 'grok' ? grokLine(s, o) : agyLine(s, o));

/** Lines worth parsing: without these marks a line (tool output, a service line) is skipped without parsing. */
const MARKS = {
  claude: ['"type":"user"', '"type":"assistant"', '"type":"custom-title"', '"type":"ai-title"', '"type":"agent-name"', '"type":"agent-setting"'].map((m) => Buffer.from(m)),
  codex: ['"type":"session_meta"', '"type":"turn_context"', '"type":"message"', '"type":"user_message"', '"UserMessage"',
    '"type":"function_call"', '"type":"custom_tool_call"', '"type":"turn_aborted"', '"type":"task_complete"'].map((m) => Buffer.from(m)),
  agy: ['"type":"USER_INPUT"', '"type":"PLANNER_RESPONSE"'].map((m) => Buffer.from(m)),
  grok: ['"type":"user"', '"type":"assistant"'].map((m) => Buffer.from(m)),
};
/** Grok (t1118): the type is the first key of the line and is looked up in the head, as for agy. A tool answer is not parsed, only "middle of a turn" or "interrupted":
 *  the interruption text is at the start of content, in the first hundreds of bytes. */
const GROK_HEAD = 40;
const GROK_OUT = Buffer.from('"type":"tool_result"');
const GROK_HALT = ['Tool execution was halted by the harness', 'User rejected the execution'].map((m) => Buffer.from(m));
/** An agy tool result (GENERIC): the line only marks the middle of a turn. The step type is at the start of the line and is looked up in the first bytes:
 *  further along the line the tool output may contain any words (t1122). */
const AGY_OUT = Buffer.from('"type":"GENERIC"');
const AGY_HEAD = 160;
/** Codex tool answers: the line only marks the middle of a turn and is not parsed (t1115). */
const CODEX_OUT = ['"type":"function_call_output"', '"type":"custom_tool_call_output"'].map((m) => Buffer.from(m));
const SIDECHAIN = Buffer.from('"isSidechain":true');
const TOOL_RESULT = Buffer.from('"type":"tool_result"');
const TEXT_BLOCK = Buffer.from('"type":"text"');

/** Parse a buffer line if it holds anything needed. @param {Agent} agent @param {Buffer} b */
function parse(agent, b) {
  if (agent === 'codex' && CODEX_OUT.some((m) => b.includes(m))) return TOOL_DONE;
  if (agent === 'grok') {
    const h = b.subarray(0, GROK_HEAD);
    if (h.includes(GROK_OUT)) { const top = b.subarray(0, 400); return GROK_HALT.some((m) => top.includes(m)) ? GROK_ABORT : TOOL_DONE; }
    if (!MARKS.grok.some((m) => h.includes(m))) return null;
    try { return JSON.parse(b.toString('utf8')); } catch { return null; }
  }
  if (agent === 'agy') {
    const h = b.subarray(0, AGY_HEAD);
    if (h.includes(AGY_OUT)) return TOOL_DONE;
    if (!MARKS.agy.some((m) => h.includes(m))) return null;
    try { return JSON.parse(b.toString('utf8')); } catch { return null; }
  }
  if (!MARKS[agent].some((m) => b.includes(m))) return null;
  // A Claude tool answer is a user line with tool_result; it can be tens of megabytes and holds no person's text. It need not be parsed, only the turn is marked (t1115).
  if (agent === 'claude' && b.includes(TOOL_RESULT) && !b.includes(TEXT_BLOCK)) return b.includes(SIDECHAIN) ? null : TOOL_DONE;
  try { return JSON.parse(b.toString('utf8')); } catch { return null; }
}

/**
 * Read a file as a stream from byte from, line by line. An unfinished last line (without \n) is not read: the next pass will finish it.
 * @param {string} file @param {number} from @param {number} to up to which byte (the size at the walk)
 * @param {(line: Buffer, pos: number) => void | boolean} onLine pos is the offset after this line; returning true means enough
 * @returns {Promise<number>} the offset after the last whole line
 */
async function readLines(file, from, to, onLine) {
  if (to <= from) return from;
  const stream = fs.createReadStream(file, { start: from, end: to - 1, highWaterMark: 1 << 20 });
  let pos = from;
  /** @type {Buffer[]} */
  let rest = [];
  try {
    for await (const chunk of stream) {
      let start = 0;
      for (let i = chunk.indexOf(10, start); i !== -1; i = chunk.indexOf(10, start)) {
        const part = chunk.subarray(start, i);
        const line = rest.length ? Buffer.concat([...rest, part]) : part;
        rest = [];
        pos += line.length + 1;
        start = i + 1;
        if (onLine(line, pos) === true) return pos;
      }
      if (start < chunk.length) rest.push(chunk.subarray(start));
    }
  } finally { stream.destroy(); }
  return pos;
}

/** An error as a string. @param {unknown} e */
const why = (e) => String((e && /** @type {any} */ (e).message) || e);
/** A safe readdir. @param {string} d */
const dir = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

/** An agy conversation journal by its folder in brain. @param {string} agyHome @param {string} id */
const agyFile = (agyHome, id) => path.join(agyHome, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
const AGY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The conversation journals in the roots. @param {{ claude: string, codex: string, agy?: string, grok?: string }} roots @returns {{ agent: Agent, id: string, file: string }[]} */
function listFiles(roots) {
  /** @type {{ agent: Agent, id: string, file: string }[]} */
  const out = [];
  if (roots.grok) {
    const sessions = path.join(roots.grok, 'sessions');
    for (const p of dir(sessions)) {
      if (!p.isDirectory()) continue;
      for (const d of dir(path.join(sessions, p.name))) {
        if (!d.isDirectory() || !AGY_ID.test(d.name)) continue;
        const f = path.join(sessions, p.name, d.name, 'chat_history.jsonl');
        if (fs.existsSync(f)) out.push({ agent: 'grok', id: d.name.toLowerCase(), file: f });
      }
    }
  }
  if (roots.agy) {
    for (const d of dir(path.join(roots.agy, 'brain'))) {
      if (!d.isDirectory() || !AGY_ID.test(d.name)) continue;
      const f = agyFile(roots.agy, d.name);
      if (fs.existsSync(f)) out.push({ agent: 'agy', id: d.name.toLowerCase(), file: f });
    }
  }
  const projects = path.join(roots.claude, 'projects');
  for (const d of dir(projects)) {
    if (!d.isDirectory()) continue;
    for (const f of dir(path.join(projects, d.name))) {
      const m = f.isFile() && UUID.exec(f.name);
      if (m && f.name.length === 42) out.push({ agent: 'claude', id: m[1].toLowerCase(), file: path.join(projects, d.name, f.name) });
    }
  }
  /** @param {string} d @param {number} depth */
  const walk = (d, depth) => {
    for (const e of dir(d)) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 4) walk(p, depth + 1);
      else if (e.isFile() && e.name.startsWith('rollout-')) { const m = UUID.exec(e.name); if (m) out.push({ agent: 'codex', id: m[1].toLowerCase(), file: p }); }
    }
  };
  walk(path.join(roots.codex, 'sessions'), 0);
  return out;
}

/** A conversation's Claude subagents: the agent-*.jsonl files in <folder>\<id>\subagents\ and deeper. @param {string} file the conversation journal @param {string} id */
function claudeKids(file, id) {
  /** @type {{ file: string, size: number, mtime: number }[]} */
  const out = [];
  /** @param {string} d @param {number} depth */
  const walk = (d, depth) => {
    for (const e of dir(d)) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && e.name.startsWith('agent-') && e.name.endsWith('.jsonl')) {
        try { const st = fs.statSync(p); out.push({ file: p, size: st.size, mtime: st.mtimeMs }); } catch { /* it vanished */ }
      }
    }
  };
  walk(path.join(path.dirname(file), id, 'subagents'), 0);
  return out;
}

/** Codex titles: ~\.codex\session_index.jsonl, { id, thread_name, updated_at }, where the last line for a number wins. @param {string} file */
function codexTitles(file) {
  /** @type {Map<string, string>} */
  const m = new Map();
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return m; }
  for (const l of text.split('\n')) {
    try { const o = JSON.parse(l); if (o && o.id && o.thread_name) m.set(String(o.id).toLowerCase(), String(o.thread_name)); } catch { /* an unfinished line */ }
  }
  return m;
}

/**
 * The agy summary: conversation_summaries.db maps a number to { title, cwd } (t1122). Read-only; the status and step count are not taken because they lag (d330).
 * workspace_uris is a JSON array of file:///..., and the first folder is the working one. If the file is missing or the schema differs, the map is empty: conversations are visible without a title.
 * @param {string} file
 */
function agyMeta(file) {
  /** @type {Map<string, { title: string, cwd: string }>} */
  const m = new Map();
  if (!fs.existsSync(file)) return m;
  /** @type {any} */
  let db = null;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(file, { readOnly: true });
    const { fileURLToPath } = require('url');
    for (const r of db.prepare('SELECT conversation_id AS id, title, workspace_uris AS ws FROM conversation_summaries').all()) {
      let cwd = '';
      try { const ws = JSON.parse(String(r.ws || '[]')); if (Array.isArray(ws) && typeof ws[0] === 'string') cwd = ws[0].startsWith('file:') ? fileURLToPath(ws[0]) : ws[0]; } catch { /* no folder */ }
      if (r.id) m.set(String(r.id).toLowerCase(), { title: String(r.title || ''), cwd });
    }
  } catch { /* another schema or the file is busy, so no titles */ } finally { try { if (db) db.close(); } catch { /* closed */ } }
  return m;
}

/**
 * The Grok conversation summary: summary.json next to chat_history.jsonl gives { title, cwd, created } (t1118). The title is generated_title, and if it is empty, session_summary.
 * If the file is missing or corrupted, the fields are empty: the conversation is visible with a title from the first request.
 * @param {string} file chat_history.jsonl
 */
function grokMeta(file) {
  /** @type {any} */
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'summary.json'), 'utf8')); } catch { /* missing or being written */ }
  if (!j || typeof j !== 'object') return { title: '', cwd: '', created: '' };
  const str = (/** @type {any} */ v) => (typeof v === 'string' ? v.trim() : '');
  return { title: str(j.generated_title) || str(j.session_summary), cwd: str(j.info && j.info.cwd), created: str(j.created_at) };
}

/** The latest journal turns: the file tail, up to n messages, each up to max characters (the handoff excerpt, t1475, is longer). @param {Agent} agent @param {string} file @param {number} n @param {number} [max] */
function tail(agent, file, n, max = 600) {
  /** @type {{ role: string, ts: string, text: string }[]} */
  let got = [];
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return got; }
  for (let len = 256 << 10; ; len *= 4) {
    const from = Math.max(0, size - len);
    const buf = Buffer.alloc(size - from);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, buf.length, from); } finally { fs.closeSync(fd); }
    const lines = [];
    let start = 0;
    for (let i = buf.indexOf(10); i !== -1; i = buf.indexOf(10, start)) { lines.push(buf.subarray(start, i)); start = i + 1; }
    if (start < buf.length) lines.push(buf.subarray(start));
    if (from > 0) lines.shift();
    const s = fresh(agent, '', file);
    got = [];
    for (const l of lines) {
      const o = parse(agent, l);
      const m = o && lineOf(agent, s, o);
      if (m) got.push({ role: m.role, ts: m.ts, text: m.text.slice(0, max) });
    }
    if (got.length >= n || from === 0 || len >= 16 << 20) return got.slice(-n);
  }
}

/** The path a is inside the folder b or equals it, ignoring case. @param {string} a @param {string} b */
function within(a, b) {
  if (!a || !b) return false;
  const x = path.resolve(a).toLowerCase();
  const y = path.resolve(b).toLowerCase().replace(/[\\/]+$/, '');
  return x === y || x.startsWith(y + path.sep);
}

/** The index thread. @param {{ roots: { claude: string, codex: string, agy?: string, grok?: string }, db: string }} wd */
function run(wd) {
  const port = /** @type {import('worker_threads').MessagePort} */ (parentPort);
  const idx = require('./index-db');
  const log = (/** @type {string} */ m) => port.postMessage({ log: m });
  let db = idx.open(wd.db, log);
  const roots = wd.roots;
  const titlesFile = path.join(roots.codex, 'session_index.jsonl');
  let titles = codexTitles(titlesFile);
  let titlesAt = 0;
  /** The agy summary: re-read during a walk when the database or its -wal changed (t1122). */
  const agyDb = roots.agy ? path.join(roots.agy, 'conversation_summaries.db') : '';
  /** @type {Map<string, { title: string, cwd: string }>} */
  let agyInfo = new Map();
  let agyAt = '';
  const agyStamp = () => [agyDb, `${agyDb}-wal`].map((f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; } }).join('|');
  const agyFresh = () => {
    if (!agyDb) return;
    const t = agyStamp();
    // the first read comes before the records and there is nothing to tell the window: a spurious "changed" means a spurious list load (t790-restore)
    if (t !== agyAt) { const first = !agyAt; agyAt = t; agyInfo = agyMeta(agyDb); if (!first) changed(); }
  };
  /** Grok summaries: the number maps to { at: the summary.json time, title, cwd, created } (t1118). Grok writes the title after the answer, while the journal may not change,
   *  so summaries are checked on every walk, like the agy summary. @type {Map<string, { at: number, title: string, cwd: string, created: string }>} */
  const grokInfo = new Map();
  /** A Grok conversation summary: re-read if summary.json changed; if the title or folder changed, tell the window. @param {{ id: string, file: string }} f */
  const grokOf = (f) => {
    let at = 0;
    try { at = fs.statSync(path.join(path.dirname(f.file), 'summary.json')).mtimeMs; } catch { /* no summary */ }
    const was = grokInfo.get(f.id);
    if (was && was.at === at) return was;
    const g = { at, ...grokMeta(f.file) };
    grokInfo.set(f.id, g);
    if (was && (was.title !== g.title || was.cwd !== g.cwd)) changed();
    return g;
  };
  /** The conversation folder: from the journal, and for agy and Grok from the summary. @param {any} r */
  const cwdOf = (r) => r.cwd || (r.agent === 'agy' ? (agyInfo.get(r.id) || { cwd: '' }).cwd : r.agent === 'grok' ? (grokInfo.get(r.id) || { cwd: '' }).cwd : '') || '';
  /** Put the Grok summary into the record: the folder and start time (journal lines have no time). @param {any} s @param {{ id: string, file: string }} f */
  const grokInto = (s, f) => { const g = grokOf(f); if (!s.cwd && g.cwd) s.cwd = g.cwd; if (!s.created && g.created) s.created = g.created; };
  /** Files to read: the path maps to { agent, id, file }. @type {Map<string, { agent: Agent, id: string, file: string }>} */
  const queue = new Map();
  /** Paths reported by the watcher. @type {Set<string>} */
  const touched = new Set();
  let phase = 'scanning';
  let error = '';
  let stopped = false;
  /** Stop reading in the middle of a file; clear recreates the database. */
  let halt = false;
  let busy = false;
  let again = false;
  /** @type {fs.FSWatcher[]} */
  const watchers = [];
  /** @type {NodeJS.Timeout[]} */
  const timers = [];

  const status = () => { const c = db.counts(); return { phase, done: Math.max(0, c.total - queue.size), total: c.total, ...(error ? { error } : {}) }; };
  let toldAt = 0;
  /** @type {NodeJS.Timeout | null} */
  let toldLater = null;
  // After stop there is no sending and no deferred timer: the database is closed, and status() would crash on it (d733, t1756).
  const progress = (force = false) => {
    if (stopped) return;
    const now = Date.now();
    if (!force && now - toldAt < 500) { if (!toldLater) toldLater = setTimeout(() => { toldLater = null; progress(true); }, 500); return; }
    toldAt = now;
    port.postMessage({ event: 'progress', payload: status() });
  };
  let changedAt = 0;
  /** @type {NodeJS.Timeout | null} */
  let changedLater = null;
  const changed = () => {
    if (changedLater || stopped) return;
    const wait = Math.max(0, 2000 - (Date.now() - changedAt));
    changedLater = setTimeout(() => { changedLater = null; changedAt = Date.now(); port.postMessage({ event: 'changed', payload: {} }); }, wait);
  };

  const keyOf = (/** @type {string} */ agent, /** @type {string} */ id) => `${agent}:${id}`;

  /** The start of a new file becomes a conversation record without text. @param {{ agent: Agent, id: string, file: string }} f @param {fs.Stats} st */
  async function head(f, st) {
    const s = fresh(f.agent, f.id, f.file);
    // Grok (t1118): the system prompt with tool descriptions comes first, so the person's first request is beyond 64 KB, as with Codex.
    const limit = Math.min(st.size, f.agent === 'codex' || f.agent === 'grok' ? 1 << 20 : 64 << 10);
    await readLines(f.file, 0, limit, (b) => {
      const o = parse(f.agent, b);
      if (o) lineOf(f.agent, s, o);
      return f.agent !== 'claude' && !!s.first_prompt;
    });
    s.updated = new Date(st.mtimeMs).toISOString();
    s.bytes = st.size;
    if (f.agent === 'agy' && !s.cwd) s.cwd = cwdOf(s) || null;
    if (f.agent === 'grok') grokInto(s, f);
    if (f.agent === 'claude') s.subagents = claudeKids(f.file, f.id).length;
    db.putSession(keyOf(f.agent, f.id), s);
  }

  /** Read a file into the index from where it stopped. @param {{ agent: Agent, id: string, file: string }} f */
  async function index(f) {
    const key = keyOf(f.agent, f.id);
    let st;
    try { st = fs.statSync(f.file); } catch { const row = db.file(f.file); if (row) db.drop(row.key, f.file); return; }
    const row = db.file(f.file);
    let offset = row ? row.offset : 0;
    /** @type {any} */
    let s = db.session(key);
    if (!row || offset > st.size || !s) {
      // A new or rewritten file: everything anew.
      db.dropMsgs(key);
      offset = 0;
    }
    if (offset === 0) s = fresh(f.agent, f.id, f.file);
    /** @type {{ role: string, ts: string, text: string }[]} */
    let batch = [];
    let lines = 0;
    const flush = (/** @type {number} */ pos) => {
      const msgs = batch;
      batch = [];
      db.tx(() => {
        if (!s.parent) for (const m of msgs) db.addMsg(key, m.role, m.ts, m.text.slice(0, TEXT_MAX));
        s.messages = (s.messages || 0) + msgs.length;
        s.updated = new Date(st.mtimeMs).toISOString();
        s.bytes = st.size;
        if (f.agent === 'agy' && !s.cwd) s.cwd = cwdOf(s) || null;
        if (f.agent === 'grok') grokInto(s, f);
        db.putSession(key, s);
        db.putFile({ file: f.file, key, size: st.size, mtime: st.mtimeMs, offset: pos, done: 0 });
      });
    };
    let pos = offset;
    pos = await readLines(f.file, offset, st.size, (b, at) => {
      const o = parse(f.agent, b);
      const m = o && lineOf(f.agent, s, o);
      if (m) batch.push(m);
      // A chunk is written together with the offset in one transaction: an interrupted read continues from this place without repeats.
      if (++lines % BATCH === 0) flush(at);
      return stopped || halt;
    });
    if (stopped || halt) return;
    if (f.agent === 'claude') s.subagents = claudeKids(f.file, f.id).length;
    flush(pos);
    db.putFile({ file: f.file, key, size: st.size, mtime: st.mtimeMs, offset: pos, done: 1 });
  }

  /** One reported file: if it is gone, remove it; if new, take its start and queue it; if changed, queue it. @param {{ agent: Agent, id: string, file: string }} f */
  async function look(f) {
    let st;
    try { st = fs.statSync(f.file); } catch { const row = db.file(f.file); if (row) { db.drop(row.key, f.file); return true; } return false; }
    const row = db.file(f.file);
    if (row && row.size === st.size && row.mtime === st.mtimeMs && row.done) return false;
    if (!db.session(keyOf(f.agent, f.id))) await head(f, st);
    queue.set(f.file, f);
    return true;
  }

  /** A walk of the roots: new, changed and vanished journals. */
  async function pass() {
    try {
      const st = fs.statSync(titlesFile);
      if (st.mtimeMs !== titlesAt) { titlesAt = st.mtimeMs; titles = codexTitles(titlesFile); changed(); }
    } catch { /* no titles file */ }
    agyFresh();
    const found = listFiles(roots);
    for (const f of found) if (f.agent === 'grok') grokOf(f);
    const seen = new Set(found.map((f) => f.file));
    let any = false;
    for (const r of db.files()) if (!seen.has(r.file)) { db.drop(r.key, r.file); any = true; }
    // New ones get a record first (the list is visible at once), then everything is queued, fresh files first.
    const stats = [];
    for (const f of found) { try { stats.push({ f, st: fs.statSync(f.file) }); } catch { /* it vanished between the walk and stat */ } }
    stats.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
    let heads = 0;
    for (const { f, st } of stats) {
      if (stopped) return;
      const row = db.file(f.file);
      if (row && row.size === st.size && row.mtime === st.mtimeMs && row.done) continue;
      if (!db.session(keyOf(f.agent, f.id))) { await head(f, st); if (++heads % 50 === 0) { progress(); changed(); } }
      queue.set(f.file, f);
      any = true;
    }
    if (any) changed();
  }

  /** The work: a walk (if requested) and the index queue; only one at a time. @param {boolean} full */
  async function work(full) {
    if (busy) { again = again || full; return; }
    busy = true;
    try {
      if (full) { phase = 'scanning'; progress(true); await pass(); }
      for (const p of [...touched]) {
        touched.delete(p);
        const f = fileOf(p);
        if (f && await look(f)) changed();
      }
      phase = queue.size ? 'indexing' : 'current';
      progress(true);
      while (queue.size && !stopped) {
        const [p, f] = queue.entries().next().value;
        try { await index(f); } catch (e) { log(`не прочитал ${p}: ${why(e)}`); }
        queue.delete(p);
        changed();
        progress();
      }
      error = '';
    } catch (e) {
      error = why(e);
      log(`ошибка индекса: ${error}`);
    } finally {
      busy = false;
      if (!stopped) {
        phase = error ? 'error' : 'current';
        progress(true);
        if (again || touched.size) { const full2 = again; again = false; setImmediate(() => work(full2)); }
      }
    }
  }

  /** A watcher path becomes a conversation journal or null (subagents, tool-results, foreign files). @param {string} p */
  function fileOf(p) {
    const a = agyFileOf(p) || grokFileOf(p);
    if (a) return a;
    const m = UUID.exec(p);
    if (!m) return null;
    const projects = path.join(roots.claude, 'projects');
    const rel = path.relative(projects, p);
    if (!rel.startsWith('..') && !path.isAbsolute(rel) && rel.split(/[\\/]/).length === 2) return { agent: /** @type {const} */ ('claude'), id: m[1].toLowerCase(), file: p };
    const relx = path.relative(path.join(roots.codex, 'sessions'), p);
    if (!relx.startsWith('..') && !path.isAbsolute(relx) && path.basename(p).startsWith('rollout-')) return { agent: /** @type {const} */ ('codex'), id: m[1].toLowerCase(), file: p };
    return null;
  }
  /** A path from the agy brain watcher becomes a journal: the number is the folder name, and the file is <id>\.system_generated\logs\transcript.jsonl. @param {string} p */
  function agyFileOf(p) {
    if (!roots.agy) return null;
    const parts = path.relative(path.join(roots.agy, 'brain'), p).split(/[\\/]/);
    if (parts.length !== 4 || parts[0] === '..' || !AGY_ID.test(parts[0]) || parts[3] !== 'transcript.jsonl') return null;
    return { agent: /** @type {const} */ ('agy'), id: parts[0].toLowerCase(), file: agyFile(roots.agy, parts[0]) };
  }
  /** A path from the Grok sessions watcher becomes a journal: <project>\<id>\chat_history.jsonl; events, updates and prompt_history are not a journal (t1118). @param {string} p */
  function grokFileOf(p) {
    if (!roots.grok) return null;
    const sessions = path.join(roots.grok, 'sessions');
    const parts = path.relative(sessions, p).split(/[\\/]/);
    if (parts.length !== 3 || parts[0] === '..' || !AGY_ID.test(parts[1]) || parts[2] !== 'chat_history.jsonl') return null;
    return { agent: /** @type {const} */ ('grok'), id: parts[1].toLowerCase(), file: path.join(sessions, parts[0], parts[1], 'chat_history.jsonl') };
  }

  /** @type {NodeJS.Timeout | null} */
  let soon = null;
  const watch = (/** @type {string} */ root) => {
    try {
      const w = fs.watch(root, { recursive: true }, (_ev, name) => {
        // The Grok title arrives in summary.json after the answer while the journal stays the same: re-read the summary at once without waiting for a walk (t1118)
        if (name && path.basename(String(name)) === 'summary.json') {
          const g = grokFileOf(path.join(root, path.dirname(String(name)), 'chat_history.jsonl'));
          if (g) grokOf(g);
          return;
        }
        if (!name || !String(name).endsWith('.jsonl')) return;
        touched.add(path.join(root, String(name)));
        if (!soon) soon = setTimeout(() => { soon = null; work(false); }, 1500);
      });
      w.on('error', (e) => log(`слежение за ${root} остановилось: ${why(e)} — остаётся обход раз в минуту`));
      watchers.push(w);
    } catch (e) { log(`слежение за ${root} не включилось: ${why(e)} — остаётся обход раз в минуту`); }
  };
  watch(path.join(roots.claude, 'projects'));
  watch(path.join(roots.codex, 'sessions'));
  // Not everyone has agy (macOS, no Antigravity): if there is no folder, do not watch and do not write to the journal that watching did not start.
  if (roots.agy && fs.existsSync(path.join(roots.agy, 'brain'))) watch(path.join(roots.agy, 'brain'));
  if (roots.grok && fs.existsSync(path.join(roots.grok, 'sessions'))) watch(path.join(roots.grok, 'sessions'));
  timers.push(setInterval(() => work(true), 60000));

  // ---- main part requests ----

  /** The record title: its own, then from AI, then the agent name, then Codex session_index, then the first message. @param {any} r */
  function titleOf(r) {
    if (r.custom_title) return { title: r.custom_title, titleFrom: 'custom' };
    if (r.ai_title) return { title: r.ai_title, titleFrom: 'ai' };
    if (r.agent_title) return { title: r.agent_title, titleFrom: 'agent' };
    const t = r.agent === 'codex' ? titles.get(r.id) : r.agent === 'agy' ? (agyInfo.get(r.id) || { title: '' }).title
      : r.agent === 'grok' ? (grokInfo.get(r.id) || { title: '' }).title : '';
    if (t) return { title: t, titleFrom: 'thread' };
    return { title: String(r.first_prompt || '').replace(/\s+/g, ' ').trim().slice(0, 120), titleFrom: 'prompt' };
  }

  /** A sessions row becomes a contract record (without live and projectId, which main.js adds). @param {any} r @param {Map<string, number>} kids */
  const rec = (r, kids) => ({
    agent: r.agent, id: r.id, ...titleOf(r), cwd: cwdOf(r), projectId: null, branch: r.branch || null, model: r.model || null,
    agentName: r.agent_name || null, createdAt: r.created || r.updated || '', updatedAt: r.updated || '', messages: Number(r.messages) || 0,
    subagents: r.agent === 'codex' ? kids.get(r.id) || 0 : Number(r.subagents) || 0, file: r.file, bytes: Number(r.bytes) || 0, live: null, hit: null,
    turn: r.turn || null, turnWhy: r.turn_why || null, card: cardOf(r.first_prompt),
  });

  /** Visible records: not subagents, not empty read ones, within scope and of the agent. @param {{ scopePath?: string, agent?: string }} a */
  function visible(a) {
    const done = new Set(db.files().filter((f) => f.done).map((f) => f.key));
    const rows = db.all();
    /** @type {Map<string, number>} */
    const kids = new Map();
    for (const r of rows) if (r.agent === 'codex' && r.parent && r.parent !== '?') kids.set(r.parent, (kids.get(r.parent) || 0) + 1);
    const scoped = rows.filter((r) => !r.parent && !(done.has(r.key) && !Number(r.messages) && !r.first_prompt) && (!a.scopePath || within(cwdOf(r), a.scopePath)));
    // The window's agent filter (t1149): how many conversations each agent has in scope, before selection by agent and without search.
    /** @type {Record<string, number>} */
    const agents = {};
    for (const r of scoped) agents[r.agent] = (agents[r.agent] || 0) + 1;
    const out = !a.agent || a.agent === 'all' ? scoped : scoped.filter((r) => r.agent === a.agent);
    return { out, kids, agents };
  }

  // The all-projects page (t1699): selection, order and offset are done in SQL, and only the page rows come into the thread.
  // Before, visible() read sessions entirely on every "Show more" (d706). The conditions are the same as in visible() without scope:
  // not a subagent, not an empty read journal; the order is updated descending (null as the string 'null', like String() in list), and ties follow the table order.
  const SHOWN = `(s.parent IS NULL OR s.parent = '') AND NOT (COALESCE(s.messages, 0) = 0 AND COALESCE(s.first_prompt, '') = ''
    AND s.key IN (SELECT key FROM files WHERE done))`;
  /** @param {{ agent?: string, offset?: number }} a */
  function pageAll(a) {
    const o = Math.max(0, Number(a.offset) || 0);
    /** @type {Record<string, number>} */
    const agents = {};
    for (const r of db.query(`SELECT s.agent AS agent, COUNT(*) AS n FROM sessions s WHERE ${SHOWN} GROUP BY s.agent`)) agents[r.agent] = Number(r.n);
    const one = a.agent && a.agent !== 'all' ? String(a.agent) : '';
    const total = one ? agents[one] || 0 : Object.values(agents).reduce((x, y) => x + y, 0);
    const rows = db.query(`SELECT s.* FROM sessions s WHERE ${SHOWN}${one ? ' AND s.agent = ?' : ''}
      ORDER BY COALESCE(s.updated, 'null') DESC, s.rowid LIMIT ? OFFSET ?`, ...(one ? [one] : []), PAGE, o);
    /** @type {Map<string, number>} */
    const kids = new Map();
    const ids = rows.filter((r) => r.agent === 'codex').map((r) => r.id);
    if (ids.length) {
      for (const k of db.query(`SELECT parent, COUNT(*) AS n FROM sessions WHERE agent = 'codex' AND parent IN (${ids.map(() => '?').join(', ')}) GROUP BY parent`, ...ids)) {
        kids.set(k.parent, Number(k.n));
      }
    }
    // rows is how many sessions rows came into the thread; the t1699 probe uses it to see that the table is not read entirely.
    return { items: rows.map((r) => rec(r, kids)), total, offset: o, more: total > o + PAGE, agents, rows: rows.length };
  }

  const page = (/** @type {any[]} */ items, /** @type {number} */ offset) => {
    const o = Math.max(0, Number(offset) || 0);
    return { items: items.slice(o, o + PAGE), total: items.length, offset: o, more: items.length > o + PAGE };
  };

  /** @type {Record<string, (a: any) => any>} */
  const cmds = {
    status: () => status(),
    refresh: () => { work(true); return status(); },
    list(a) {
      if (!a.scopePath) return pageAll(a);
      const { out, kids, agents } = visible(a);
      out.sort((x, y) => String(y.updated).localeCompare(String(x.updated)));
      return { ...page(out.map((r) => rec(r, kids)), a.offset), agents };
    },
    // The whole list in one answer and from one table read (t1686): a page-by-page pass read sessions for every page, 19 times and 217 MB for 3645 conversations.
    listAll(a) {
      const { out, kids } = visible(a);
      out.sort((x, y) => String(y.updated).localeCompare(String(x.updated)));
      return { items: out.map((r) => rec(r, kids)) };
    },
    search(a) {
      const q = String(a.q || '').trim();
      if (!q) return cmds.list(a);
      const { out, kids, agents } = visible(a);
      const byKey = new Map(out.map((r) => [r.key, r]));
      /** @type {any[]} */
      const items = [];
      const used = new Set();
      for (const h of db.search(q)) {
        if (used.has(h.key) || !byKey.has(h.key)) continue;
        used.add(h.key);
        items.push({ ...rec(byKey.get(h.key), kids), hit: { role: h.role, snippet: h.snippet, ts: h.ts || '' } });
      }
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      // The names of renamed tabs (t1506): the main part sends them with the request, so a conversation is found by the tab name too.
      /** @type {Record<string, string>} */
      const names = a.names && typeof a.names === 'object' ? a.names : {};
      const meta = out.filter((r) => !used.has(r.key)).map((r) => rec(r, kids)).filter((x) => {
        const hay = [x.title, names[String(x.id || '').toLowerCase()] || '', x.cwd, x.id, x.branch, x.model, x.agentName].join(' ').toLowerCase();
        return words.every((w) => hay.includes(w));
      }).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)));
      return { ...page(items.concat(meta), a.offset), agents };
    },
    get(a) { const r = db.session(String(a.key)); return r ? { ...r, cwd: cwdOf(r) } : r; },
    details(a) {
      const r = db.session(String(a.key));
      if (!r) return { error: 'разговор не найден' };
      /** @type {any[]} */
      let subagents = [];
      if (r.agent === 'claude') {
        subagents = claudeKids(r.file, r.id).sort((x, y) => y.mtime - x.mtime).slice(0, 100).map((k) => {
          /** @type {any} */
          let m = {};
          try { m = JSON.parse(fs.readFileSync(k.file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { /* no description */ }
          return { id: path.basename(k.file, '.jsonl'), description: String(m.description || m.agentType || ''), agentType: String(m.agentType || ''),
            updatedAt: new Date(k.mtime).toISOString(), bytes: k.size };
        });
      } else {
        subagents = db.kids(r.id).map((/** @type {any} */ k) => ({ id: k.id, description: titleOf(k).title, agentType: 'codex', updatedAt: k.updated || '', bytes: Number(k.bytes) || 0 }));
      }
      // The number and agent name come from the journal on disk: a simple word as it is, otherwise in single quotes, like the window's "Copy command" (t793, t800).
      const word = (/** @type {string} */ s) => (/^\w[\w.:\\/-]*$/.test(s) ? s : `'${String(s).replace(/'/g, "''")}'`);
      const command = r.agent === 'claude' ? `claude --resume ${word(r.id)}${r.agent_name ? ` --agent ${word(r.agent_name)}` : ''}` : r.agent === 'agy' ? `agy --conversation ${word(r.id)}`
        : r.agent === 'grok' ? `grok --resume ${word(r.id)}` : `codex resume ${word(r.id)}`;
      return { first: r.first_prompt || '', turns: tail(r.agent, r.file, 4), subagents, command, cwd: cwdOf(r) };
    },
    // The excerpt for handing over to another agent (t1475): the first message, title and last turns are longer than in the details.
    excerpt(a) {
      const r = db.session(String(a.key));
      if (!r) return { error: 'разговор не найден' };
      const n = Math.min(40, Math.max(1, Number(a.n) || 12));
      const max = Math.min(8000, Math.max(200, Number(a.max) || 2000));
      return { agent: r.agent, id: r.id, title: titleOf(r).title, first: String(r.first_prompt || ''), turns: tail(r.agent, r.file, n, max), file: r.file, cwd: cwdOf(r),
        createdAt: r.created || r.updated || '', updatedAt: r.updated || '' };
    },
    forget(a) { const r = db.session(String(a.key)); if (r) db.drop(r.key, r.file); changed(); return { ok: true }; },
    async clear() {
      halt = true;
      queue.clear();
      touched.clear();
      const until = Date.now() + 5000;
      while (busy && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
      db.close();
      idx.remove(wd.db);
      db = idx.open(wd.db, log);
      halt = false;
      work(true);
      return { ok: true };
    },
    stats: () => db.stats(),
  };

  port.on('message', async (m) => {
    if (!m) return;
    if (m.stop) {
      stopped = true;
      for (const w of watchers) { try { w.close(); } catch { /* closed */ } }
      for (const t of timers) clearInterval(t);
      if (soon) clearTimeout(soon);
      // The deferred progress and "changed" (t1756): otherwise within 500 ms or less a timer reads the closed database, giving "statement has been finalized".
      if (toldLater) { clearTimeout(toldLater); toldLater = null; }
      if (changedLater) { clearTimeout(changedLater); changedLater = null; }
      // Wait for the end of the index chunk: the database cannot be closed in the middle of a write.
      const until = Date.now() + 3000;
      while (busy && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
      db.close();
      port.postMessage({ stopped: true });
      return;
    }
    const fn = cmds[m.cmd];
    try {
      if (!fn) throw new Error(`нет команды ${m.cmd}`);
      port.postMessage({ req: m.req, result: await fn(m.args || {}) });
    } catch (e) { port.postMessage({ req: m.req, error: why(e) }); }
  });
  work(true);
}

if (!isMainThread && workerData && workerData.history) run(workerData.history);

module.exports = { cardOf, claudeLine, codexLine, agyLine, grokLine, grokMeta, agyMeta, parse, asks, TOOL_DONE, readLines, listFiles, claudeKids, codexTitles, tail, within, fresh, textOf };
