// @ts-check
// Roadmap (t514): the "agent · model · effort" lists of a card. One for the window (the lists command in main.js) and one for launching a tab (t515).
// The names come from the agent picker window of Orca: ref\orca-out\renderer\assets\agent-paste-draft-EaDCwtp8.js (a one-line file, the number is the character offset):
//   claude is object Fe (5912): fable, opus, sonnet, haiku are aliases for `claude --model`; effort is lists N and P (4893, 4987), flag `--effort`.
//   codex is object Ie (7288): gpt-5.6-sol … gpt-5.2-codex, flag `-m`; effort is list z (6712), flag `-c model_reasoning_effort=…`.
//   Which object belongs to which agent: 11891: `claude:Fe,codex:Ie`.
// Model and effort in the card file are free-form (FORMAT.md): a value not in the list is shown and saved by the window as it is.
// The core lets model and effort through (t536): terminals.js ALLOW_FLAGS has `--model`, `--effort` (claude), `--model`, `-m`, `-c model_reasoning_effort=…` (codex).
// System agents (t576): the list is ctx.agents() (found and enabled), the tab kind is agent:<id>. Model and effort exist only for those whose flags
// are known from Orca (ref\orca-out\main\index.js, object zNn) and allowed in the core ALLOW_FLAGS; for the others the window writes "not passed".
// grok: models and efforts are in ~\.grok\models_cache.json (grok 1.0.50, 13.10); grok-4.5 has no "very high" effort, so grok itself will reject it; not checked.
// gemini and cursor: models are the Orca lists; antigravity and omp: the model is any string, there is no list.

/** Built-in agents: the window knows them even without the core and ctx.agents (before t576). */
const AGENTS = ['claude', 'codex'];
/** The agent models in list order; the window puts "agent default" (an empty value) first. */
const MODELS = {
  claude: ['fable', 'opus', 'sonnet', 'haiku'],
  codex: ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.2-codex'],
  grok: ['grok-4.7', 'grok-4.7-build-fast', 'grok-4.6', 'grok-4.5'],
  gemini: ['gemini-3-pro-preview', 'gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
  cursor: ['auto', 'gpt-5.3-codex', 'claude-opus-4-8'],
  antigravity: [],
  omp: [],
};
/**
 * Model and effort flags per agent; with no agent entry, model and effort are not passed. The flags are the same ones the core lets through (ALLOW_FLAGS).
 * @type {Record<string, { model: string, effort?: (flag: string) => string[] }>}
 */
const FLAGS = {
  claude: { model: '--model', effort: (f) => ['--effort', f] },
  codex: { model: '-m', effort: (f) => ['-c', `model_reasoning_effort=${f}`] },
  grok: { model: '-m', effort: (f) => ['--reasoning-effort', f] },
  gemini: { model: '-m' },
  antigravity: { model: '--model', effort: (f) => ['--effort', f] },
  cursor: { model: '--model' },
  omp: { model: '--model' },
};
/** What the window can choose for an agent: model, effort. Fields by name for the lists command, because IPC does not clone functions (t541). @type {Record<string, { model: boolean, effort: boolean }>} */
const TUNE = Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, { model: true, effort: !!v.effort }]));
/** The core tab kind for a card agent. @param {string} agent */
const kindOf = (agent) => (AGENTS.includes(agent) ? agent : `agent:${agent}`);
/**
 * Effort: the value in the file (in Russian) maps to the agent flag and the label key in the dictionary (roadmap.eff.<key>).
 * @type {Record<string, { flag: string, key: string }>}
 */
const EFFORT = {
  'минимальное': { flag: 'minimal', key: 'minimal' },
  'низкое': { flag: 'low', key: 'low' },
  'среднее': { flag: 'medium', key: 'mid' },
  'высокое': { flag: 'high', key: 'high' },
  'очень высокое': { flag: 'xhigh', key: 'xhigh' },
  'максимальное': { flag: 'max', key: 'max' },
};
/**
 * Which efforts an agent has: claude goes up to max (Haiku 4.5 has no effort, Haiku 5.5 has it, t573), codex goes from low to xhigh, which all models in the list know.
 * codex has no "minimal": the server answers 400 (t536, spikes\t536-effort\minimal-400.txt); it stayed in EFFORT, so a card with the old value gives a line in the journal.
 * @type {Record<string, string[]>}
 */
const EFFORTS = {
  claude: ['низкое', 'среднее', 'высокое', 'очень высокое', 'максимальное'],
  codex: ['низкое', 'среднее', 'высокое', 'очень высокое'],
  grok: ['низкое', 'среднее', 'высокое', 'очень высокое'],
  antigravity: ['низкое', 'среднее', 'высокое'],
};
/** @type {Record<string, string[]>} Models without effort: the effort flag is not passed to them. Matched by substring: haiku-4 catches claude-haiku-4-5; the haiku alias is Haiku 5.5, which has effort (t573). */
const NO_EFFORT = { claude: ['haiku-4'] };

/**
 * Arguments of an agent tab from a card (t536, for the launch t515): the model as is, the core checks it; the effort is a word from EFFORT turned into the agent flag.
 * If the agent or model has no effort, there is no flag and skipped is a line for the plugin journal; the tab still opens. Empty means the agent default.
 * @param {string} agent @param {string} [model] @param {string} [effort]
 * @returns {{ args: string[], skipped: string }}
 */
function launchArgs(agent, model, effort) {
  /** @type {string[]} */
  const args = [];
  const m = String(model || '').trim();
  const e = String(effort || '').trim();
  const fl = Object.hasOwn(FLAGS, agent) ? FLAGS[agent] : null;
  if (!fl) {
    const what = [m && `модель «${m}»`, e && `усилие «${e}»`].filter(Boolean);
    return { args, skipped: what.length ? `${what.join(' и ')} не ${what.length > 1 ? 'передаются' : 'передаётся'}: флаги агента ${agent} программе неизвестны` : '' };
  }
  if (m) args.push(fl.model, m);
  if (!e) return { args, skipped: '' };
  const how = Object.hasOwn(EFFORT, e) ? EFFORT[e] : null;
  if (!fl.effort) return { args, skipped: `усилие «${e}» не передаётся: у ${agent} флага усилия нет` };
  if (!how || !EFFORTS[agent].includes(e)) return { args, skipped: `усилие «${e}» пропущено: у ${agent} такого нет` };
  if ((NO_EFFORT[agent] || []).some((x) => m.toLowerCase().includes(x))) return { args, skipped: `усилие «${e}» пропущено: у модели ${m} усилия нет` };
  args.push(...fl.effort(how.flag));
  return { args, skipped: '' };
}

/**
 * Tools of the claude card agent (t1750, spikes\t1750-light, the summary file). The descriptions of all built-ins are 38.6k tokens of the 47k at start,
 * with this list the start is 17.7k. The list comes from 550 card sessions since 20.10: everything the agents called, except what the card prompt forbids
 * (Agent, SendMessage, AskUserQuestion) and the rare heavy one (Artifact, 2 sessions). Workflow, ScheduleWakeup, ReportFindings, ListAgents,
 * ReadNotifications, Cron*, EnterWorktree were never called. ToolSearch is required: without it the deferred tools (WebFetch, WebSearch, TaskStop,
 * Monitor, NotebookEdit) load in full, +4k. An unknown name is skipped silently by claude (runs-iv4.jsonl, U), so PowerShell on Mac does no harm.
 * --tools does not cut MCP: those still follow the mcp field of the passport. advisor is server-side and stays.
 */
const CARD_TOOLS = ['Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'ToolSearch', 'WebFetch', 'WebSearch', 'TaskStop', 'Monitor', 'NotebookEdit'];

/** The MCP server name: the same as MCP_NAME of the core (terminals.js) and of the passport (board.js); the core accepts no more than 16 names. */
const MCP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MCP_MAX = 16;
/**
 * MCP servers a card asks for (t1753): the header field mcp holds names from the Claude settings separated by commas, for example `mcp: playwright, context7`.
 * The value from the card file (c.extra.mcp) is a string; a [list] in square brackets is understood too. A wrong name is not passed; it goes into bad.
 * @param {unknown} v @returns {{ names: string[], bad: string[] }}
 */
function cardMcp(v) {
  const raw = Array.isArray(v) ? v.map(String) : String(v || '').replace(/^\s*\[|\]\s*$/g, '').split(',');
  const all = [...new Set(raw.map((x) => x.trim()).filter(Boolean))];
  const names = all.filter((n) => MCP_NAME.test(n)).slice(0, MCP_MAX);
  return { names, bad: all.filter((n) => !names.includes(n)) };
}

/**
 * Light start of a card agent (t1322, the process-optimization document §3): claude flags from the project setting (board.cardStart, the passport header).
 * Subagents are always forbidden for a card agent: --disallowedTools=Agent with "=", otherwise claude would take the first message into the list too.
 * MCP "none" is --strict-mcp-config; a list is the mcp field of the tab open, the server file is written by the core (terminals.js mcpConfig).
 * The card checker always runs with --strict-mcp-config (grader.js); a card on credits does not get these flags (ALLOW_FLAGS.credits in terminals.js).
 * Skills "no" is --disable-slash-commands. Other agents have no such flags: a non-default setting becomes a line in skipped.
 * Tools (t1750) are always --tools=CARD_TOOLS, with "=" for the same reason as --disallowedTools; skills "yes" add Skill too: without it
 * the skill list disappears silently (spikes\t1750-light\runs-iv4.jsonl, S; runs-iv5.jsonl, S2).
 * MCP per card (t1753, the memory-growth report item 3): every server is a separate process of 50-70 MB, cards hardly need them.
 * With no card_mcp key it means "none" (board.startOf). Servers the card asks for (the mcp field, cardMcp) are added to the passport list;
 * "all" in the passport is the person's choice, a card does not narrow it. An empty list gives --strict-mcp-config, otherwise the mcp field (the core sets strict mode itself).
 * @param {string} agent @param {{ mcp: 'все' | 'никаких' | string[], mcpSet?: boolean, skills: boolean }} st
 * @param {string[]} [ask] servers the launch cards ask for (cardMcp)
 * @returns {{ args: string[], mcp?: string[], skipped: string }}
 */
function lightArgs(agent, st, ask = []) {
  if (agent !== 'claude') {
    // "none" by default (no key, t1753) is no news for other agents: the line is only about what the passport or the card set.
    const own = st.mcp !== 'все' && st.mcpSet !== false ? (Array.isArray(st.mcp) ? st.mcp : [st.mcp]) : [];
    const mc = [...new Set([...own, ...ask])];
    const what = [mc.length && `MCP «${mc.join(', ')}»`, !st.skills && 'скиллы «нет»'].filter(Boolean);
    return { args: [], skipped: what.length ? `${what.join(' и ')} из паспорта или карты не ${what.length > 1 ? 'передаются' : 'передаётся'}: флаги есть только у claude` : '' };
  }
  const args = ['--disallowedTools=Agent', `--tools=${[...CARD_TOOLS, ...(st.skills ? ['Skill'] : [])].join(',')}`];
  const names = st.mcp === 'все' ? [] : [...new Set([...(Array.isArray(st.mcp) ? st.mcp : []), ...ask])].slice(0, MCP_MAX);
  if (st.mcp !== 'все' && !names.length) args.push('--strict-mcp-config');
  if (!st.skills) args.push('--disable-slash-commands');
  return names.length ? { args, mcp: names, skipped: '' } : { args, skipped: '' };
}

/**
 * The claude retry ladder (t830, by tiers t1046): each next attempt goes one step up, and it does not go above the top.
 * The steps are the size.js tiers: sonnet low (with an advisor before delivery) → opus low → opus medium. Haiku is not in the ladder:
 * only a person sets it (pick: human), and a retry does not raise such a card.
 */
const LADDER = [{ model: 'sonnet', effort: 'низкое' }, { model: 'opus', effort: 'низкое' }, { model: 'opus', effort: 'среднее' }];
/** Case-insensitive, with the Russian letter yo treated as ye. @param {unknown} s */
const low = (s) => String(s || '').trim().toLowerCase().replace(/ё/g, 'е');
/**
 * Model and effort of attempt tries (1 is the first). The step comes from the card model and effort, plus one per retry: there is no step down.
 * A "model effort" pair not from the ladder but with a model that is in it (sonnet medium, opus high) takes the last step with that model:
 * opus high is above the top and does not change; sonnet medium goes to opus low. Empty model and effort: size.js tier fills them in via nextOf (main.js) before the call.
 * Not raised: not claude, the model was named by a person (pick: human), the card model is not in the ladder (haiku, fable, empty).
 * note is a line for the plugin journal; for the first attempt it is empty.
 * over (t1421, V4): the attempt needs a step above the top: it runs on the top one and the person should look at the card (OVER). There is deliberately no step above opus medium (decision V4).
 * @param {string} agent @param {string} model @param {string} effort @param {number} tries @param {unknown} pick
 * @returns {{ model: string, effort: string, note: string, over?: boolean }}
 */
function raise(agent, model, effort, tries, pick) {
  const was = { model: String(model || ''), effort: String(effort || '') };
  if (!(tries > 1)) return { ...was, note: '' };
  const head = `попытка ${tries}`;
  const card = [was.model, was.effort].filter(Boolean).join(' ') || 'по умолчанию';
  if (agent !== 'claude') return { ...was, note: `${head} — модель не повышаю: исполнитель ${agent}` };
  if (low(pick) === 'человек') return { ...was, note: `${head} — модель не повышаю: её назвал человек (pick: человек)` };
  const exact = LADDER.findIndex((s) => s.model === low(was.model) && low(s.effort) === low(was.effort));
  const base = exact >= 0 ? exact : LADDER.map((s) => s.model).lastIndexOf(low(was.model));
  if (base < 0) return { ...was, note: `${head} — модель не повышаю: «${card}» нет в лестнице повторных попыток` };
  const top = Math.min(base + tries - 1, LADDER.length - 1);
  const over = base + tries - 1 > LADDER.length - 1 ? { over: true } : {};
  if (top === base) return { ...was, note: `${head} — ${card}: выше ступени нет${over.over ? `. ${OVER}` : ''}`, ...over };
  return { ...LADDER[top], note: `${head} — ${LADDER[top].model} ${LADDER[top].effort} (в карте ${card})${over.over ? `. ${OVER}` : ''}`, ...over };
}
/** An attempt above the top step (t1421, V4): a line for the journal and the run answer. */
const OVER = 'Ступеней больше нет. Посмотрите карту: возможно, её надо разбить или уточнить';

module.exports = { AGENTS, MODELS, EFFORT, EFFORTS, TUNE, LADDER, OVER, CARD_TOOLS, kindOf, launchArgs, cardMcp, lightArgs, raise };
