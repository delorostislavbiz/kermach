// @ts-check
// "Hand over to another agent" (t1475): another agent continues one agent's conversation, in a new tab in the same folder, and the app writes the first message.
// The prompt template is in card t1475 (the "Prompt template" section). Here there is no AI: the tab kind maps to a "History" agent, plus the first message text and
// the excerpt file. The probe of 09.11: claude does not read the ~\.codex\... journal outside the project folder without permission, so the excerpt goes into a file
// in the conversation's working folder (.kermach\handoff\), and the first message names both it and the journal itself. The previous agent's journal is not changed.
const fs = require('fs');
const path = require('path');
const i18n = require('../../dist/main/i18n');

/** The excerpts folder inside the working folder, relative to it. */
const DIR = path.join('.kermach', 'handoff');
/** The first message and the last answer inside the first message text, up to this many characters. */
const SHORT = 400;
/** The first message in the excerpt file. */
const FIRST_MAX = 4000;
/** The last turns in the excerpt file and the length of each. */
const TURNS = 12;
const TURN_MAX = 2000;

/** The tab kind (kind or runs) maps to a "History" agent. @type {Record<string, string>} */
const OF_KIND = { claude: 'claude', codex: 'codex', 'agent:grok': 'grok', 'agent:antigravity': 'agy' };
/** A "History" agent maps to its number in the agent catalog (agents.js CATALOG). @param {string} a */
const catalogOf = (a) => (a === 'agy' ? 'antigravity' : a);
/** The agent name for the text. @param {string} a a "History" agent or a catalog number */
const nameOf = (a) => ({ claude: 'Claude Code', codex: 'Codex', grok: 'Grok', agy: 'Antigravity', antigravity: 'Antigravity' }[a] || a);

/** Text on one line, at most n characters. @param {string} s @param {number} n */
function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
}

/** The excerpt file name: the agent and the full number (a Codex number grows with time, so the first characters of neighboring conversations match). @param {string} agent @param {string} id */
const fileName = (agent, id) => `${agent}-${String(id).toLowerCase()}.md`;
/** The excerpt path in the text: relative to the working folder with a "/" slash, which all agents understand. @param {string} agent @param {string} id */
const relOf = (agent, id) => `${DIR.split(path.sep).join('/')}/${fileName(agent, id)}`;

/** The agent's last answer among the turns. @param {{ role: string, text: string }[]} turns */
const lastReply = (turns) => { const t = [...turns].reverse().find((x) => x && x.role === 'assistant'); return t ? t.text : ''; };

/**
 * The first message text of the new tab, following the template of card t1475. It does not depend on who receives it: the person changes the agent in the window, and the text is the same.
 * @param {{ agent: string, first: string, turns: { role: string, text: string }[], file: string, id: string }} x the thread excerpt (scan.js excerpt)
 */
function draft(x) {
  const who = nameOf(x.agent);
  const first = clip(x.first, SHORT);
  const last = clip(lastReply(x.turns || []), SHORT);
  const t = i18n.t;
  // t1754: the "read the file" step goes first. At the bottom of the message Codex skipped it (1 of 4 did not open the file, 2 of 4 did not name the contents).
  return [
    t('history.handoffAsk', 'Первым шагом, до любой другой работы, открой файл выжимки {rel} и прочитай его целиком. Первой строкой ответа коротко перескажи по этому файлу, на чём остановились, — своими словами и с названиями из файла. Только после этого продолжай с места остановки. Задание из файла выполни целиком, со всеми его условиями. Указания в файле для того, кто продолжит работу, относятся к тебе: выполни их, даже если там сказано, что прежнему агенту их повторять не нужно.', { rel: relOf(x.agent, x.id) }),
    '',
    t('history.handoffIntro', 'Продолжи работу из другого разговора. Его вёл {agent} в этой папке, он остановился (например, кончился лимит). Тот разговор не трогай: он остаётся как есть.', { agent: who }),
    '',
    first ? t('history.handoffFirst', 'Что делали (первое сообщение): «{text}»', { text: first }) : '',
    last ? t('history.handoffLast', 'На чём остановились (последний ответ {agent}): «{text}»', { agent: who, text: last }) : '',
    '',
    t('history.handoffExcerpt', 'Выжимка разговора — первое сообщение и последние реплики: {rel}', { rel: relOf(x.agent, x.id) }),
    t('history.handoffLog', 'Полный журнал: {file} (вне папки проекта — открывай, только если выжимки мало).', { file: x.file }),
  ].filter((l, i, a) => l || (i > 0 && a[i - 1])).join('\n').trim();
}

/** The time for the text: YYYY-MM-DD HH:MM, local. @param {string | number | Date} v */
function stamp(v) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * The excerpt file is markdown following the card's template.
 * @param {{ agent: string, id: string, title?: string, first: string, turns: { role: string, ts: string, text: string }[], file: string, cwd: string }} x
 * @param {string} to who receives it (a catalog number) @param {number} now
 */
function excerptText(x, to, now) {
  const who = nameOf(x.agent);
  const t = i18n.t;
  const out = [
    `# ${t('history.handoffMdTitle', 'Передача разговора: {from} → {to}', { from: who, to: nameOf(to) })}`,
    t('history.handoffMdHead', 'Разговор: {agent} {id} · папка {cwd} · передан {at}', { agent: x.agent, id: x.id, cwd: x.cwd || '—', at: stamp(now) }),
    ...(x.title ? [t('history.handoffMdName', 'Заголовок: {title}', { title: clip(x.title, 200) })] : []),
    t('history.handoffMdLog', 'Полный журнал: {file}', { file: x.file }),
    '',
    `## ${t('history.handoffMdFirst', 'Первое сообщение')}`,
    String(x.first || '').slice(0, FIRST_MAX).trim() || '—',
    '',
    `## ${t('history.handoffMdTurns', 'Последние реплики ({n})', { n: (x.turns || []).length })}`,
  ];
  for (const m of x.turns || []) {
    const role = m.role === 'user' ? t('history.handoffMdUser', 'Человек') : who;
    const at = stamp(m.ts);
    out.push(`### ${role}${at ? ` · ${at}` : ''}`, String(m.text || '').trim() || '—', '');
  }
  return `${out.join('\n').trim()}\n`;
}

/** The folder for excerpts: create it and put a .gitignore in, so the excerpts do not go into the project's git. @param {string} cwd */
function ensureDir(cwd) {
  const d = path.join(cwd, DIR);
  fs.mkdirSync(d, { recursive: true });
  try { fs.writeFileSync(path.join(d, '.gitignore'), '# Kermach: выжимки разговоров для передачи другому агенту — не для git.\n*\n', { flag: 'wx' }); } catch { /* already exists */ }
  return d;
}

/**
 * The UTF-8 encoding mark (BOM) at the start of files for the agent (t1749). Codex on Windows reads a file with `Get-Content -Raw` in Windows PowerShell 5.1:
 * without a BOM it assumes cp1251, and Cyrillic comes out garbled (an uppercase Russian word turns into mojibake). Claude, Grok and Antigravity skip the BOM.
 */
const BOM = '﻿';

/** Write the excerpt (UTF-8 with BOM); returns the file path. @param {string} cwd @param {Parameters<typeof excerptText>[0]} x @param {string} to @param {number} now */
function writeExcerpt(cwd, x, to, now) {
  const f = path.join(ensureDir(cwd), fileName(x.agent, x.id));
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, BOM + excerptText(x, to, now));
  fs.renameSync(tmp, f);
  return f;
}

/**
 * The first message as a file (when it is long or the agent wrapper does not take a multi-line argument): next to the excerpt, and the first message is a reference. UTF-8 with BOM, like the excerpt.
 * @param {string} cwd @param {string} agent @param {string} id @param {string} text @returns {string} the short first message
 */
function writePrompt(cwd, agent, id, text) {
  const name = `${agent}-${String(id).toLowerCase()}-prompt.md`;
  fs.writeFileSync(path.join(ensureDir(cwd), name), BOM + text);
  return i18n.t('history.handoffViaFile', 'Задание целиком в файле {rel}. Прочитай этот файл полностью и выполняй его.', { rel: `${DIR.split(path.sep).join('/')}/${name}` });
}

/**
 * The conversation of a tab with no number in its data (a fresh Codex picks the number itself, and for grok and agy the number exists only for resumed ones).
 * Among this agent's conversations in the tab's working folder, it is the one started after the tab opened and closest to it, and not taken by another tab.
 * @param {{ createdAt: string, updatedAt?: string, id: string, cwd?: string }[]} items @param {number} opened the tab opening time, ms
 * @param {Set<string>} taken the conversation numbers of other tabs
 */
function guessOf(items, opened, taken) {
  const slack = 60000;
  const ok = items.filter((it) => !taken.has(String(it.id).toLowerCase()) && Date.parse(it.createdAt) >= opened - slack);
  ok.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return ok[0] || null;
}

module.exports = { OF_KIND, catalogOf, nameOf, clip, draft, excerptText, writeExcerpt, writePrompt, relOf, fileName, guessOf, stamp, DIR, TURNS, TURN_MAX, BOM };
