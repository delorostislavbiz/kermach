// Pure core (plan 7.1): the constants of agent states. GENERATED from daemon/daemon.js by cutting the lines out
// verbatim — the patterns hold braille and symbol characters that must not be retyped. Meaning of each: see the
// comments above the same names in daemon/daemon.js.
/* eslint-disable no-control-regex, no-misleading-character-class */

export const CLAUDE_WORK = /^[◐◓◑◒]/;
export const CLAUDE_IDLE = /^✳/;
export const CODEX_WORK = /^[⠁-⣿]/;
export const CODEX_ASK_TITLE = /^\[ ! \] Action Required/;
export const CODEX_ASK = /^(Approval requested|Codex wants to edit |Plan mode prompt: |Question: )/;
export const CODEX_BUSY = /\((\d[\dhms ]*s) • (esc to interrupt\)|(e[a-z ]*)…?$)/;
export const CODEX_BUSY_TAIL = 'esc to interrupt)';
export const CODEX_BUSY_START = /^(?!(?:Starting|Booting) MCP\b)[\p{L}\p{N}]/u;
export const CODEX_STOPPED = /^■ Conversation interrupted/;
export const CODEX_STOPPED_ROWS = 4;
export const BUSY_ON_MS = 1000;
export const BUSY_OFF_MS = 3000;
export const BUSY_QUIET_MS = 6000;
export const BUSY_LOOK_MS = 300;
export const SPIN = /^[⠀-⣿◐-◓]/;
export const ASK_WORDS = /\baction required\b/i;
export const SETTLE_MS = 1500;
export const LOUD_WORK_MS = 1500;
export const JOLT_QUIET_MS = 150;
export const JOLT_STEP_MS = 300;
export const JOLT_CALM_MS = 1000;
export const DA1_QUERIES = ['\x1b[c', '\x1b[0c'];
export const DA1_REPLY = '\x1b[?1;2c';
export const DA1_MS = 10000;
export const WARM_TURN_MS = 180000;
export const WARM_TEXT = '[Kermach: прогрев кеша. Ничего не делай, ответь одним словом: ок]';
export const WARM_MISS_LOG = 3;
export const SLEEP_EXIT_MS = 15000;
export const WAKE_STATUS_MS = 500;
export const WAKE_QUIET_MS = 3000;
export const WAKE_MAX_MS = 30000;
export const WAKE_ENTER_MS = 150;
export const NOT_INPUT =
  /\x1b\[[IO]|\x1b\[<\d+;\d+;\d+[Mm]|\x1b\[M[\s\S]{3}|\x1b\[[?>]?[\d;]*[cnR]|\x1b\[\?[\d;]*\$y|\x1b\][\s\S]*?(?:\x07|\x1b\\)|\x1bP[\s\S]*?\x1b\\/g;
export const BG_TASKS =
  /\b\d+ (?:shells?|background tasks?|monitors?|local agents?|teams?|MCP tasks?|cloud sessions?)\b|background dynamic workflow|ultraplan|dreaming|saving memor|memory import|auto-mode scan/i;
export const LIMIT_LINE =
  /^(?:You've hit your|You've reached your|You're out of usage credits|Your org is out of usage|You're out of extra usage|Your usage allocation has been disabled)|requires usage credits/;

export const TITLE_RULES: Record<string, { ask: RegExp; work: RegExp; idle: RegExp }> = {
  // "⚠ Action Required - ⠙ - …" is a question (it holds a spinner frame, so the question is checked before the spinner); "⠙ - Responding - grok"; "Topic - grok".
  grok: { ask: /^⚠️?\s*Action Required\b/, work: /^[⠀-⣿]/, idle: /grok$/i },
  // ✋ waits, ✦ and ⏲ work, ◇ is done — the icon is at the start.
  gemini: { ask: /^✋/, work: /^[✦⏲]/, idle: /^◇/ },
  // The mark after π: "π !" waits, "π :" works, "π >" is done; the old form is a Braille frame, and "π - session" without a frame is done.
  pi: {
    ask: /(?:^|[\s|])(?:π|Pi|OMP)[ \t]+!(?=\s|$)/u,
    work: /(?:^|[\s|])(?:π|Pi|OMP)[ \t]+:(?=\s|$)|[⠀-⣿]/u,
    idle: /(?:^|[\s|])(?:π|Pi|OMP)[ \t]+>(?=\s|$)|^π/u,
  },
  // A spinner frame at the start means working; "… - action required" means waiting; the agent name without a frame means done.
  opencode: { ask: ASK_WORDS, work: SPIN, idle: /\bOC \||opencode/i },
  cursor: { ask: ASK_WORDS, work: SPIN, idle: /cursor/i },
  droid: { ask: ASK_WORDS, work: SPIN, idle: /droid|⛬/i },
  hermes: { ask: ASK_WORDS, work: SPIN, idle: /hermes/i },
};
TITLE_RULES.omp = TITLE_RULES['prime-agent'] = TITLE_RULES.pi as (typeof TITLE_RULES)[string];
TITLE_RULES.opencode2 = TITLE_RULES.opencode as (typeof TITLE_RULES)[string];

/** onTitle: a braille spinner frame anywhere in the title — an animation frame, not a subject (t333). */
export const TITLE_FRAME = /[⠀-⣿]/;
/** onTitle: "<icon> <subject>"; the icon is not a letter, a digit or an ASCII sign (t86). */
export const TITLE_ICON = /^[^\p{L}\p{N}\s\x00-\x7f]️?\s+(\S.*)$/u;
