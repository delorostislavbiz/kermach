// @ts-check
// Roadmap: what a card says to an agent on credits (the job of the "Credits" plugin). It is another task than the one of a
// card in a tab (prompt.js): the agent works in a copy without the board, nobody answers its questions, and it may run only
// the commands of the job. The texts are in Russian, as the rest of the task of such an agent (plugins/credits/agent.md).
const grader = require('./grader');

/** The signs with which a shell joins a second command, a file or a value to the line: the program starts a check through one. */
const SHELL_SIGN = /[&|;<>%^`$\r\n]/;

/** The lines about the check keys of the header, which the body of a card does not have; none without the keys. @param {any} c a board.js card */
function checkParts(c) {
  const out = [];
  if (c.check_by) out.push(`Кто решает, что работа верна (check_by): ${[c.check_by, c.check_by_why].filter(Boolean).join(' — ')}`);
  if (c.check_run) {
    out.push(`Команда проверки этой карты (check_run): ${c.check_run}\n`
      + 'Прогони ровно эту команду. Не меняй ни её, ни ключи check_run, check_by и check_heavy в шапке файла карты. '
      + 'Команда не запускается или проверяет не то — не правь её и не обходи: остановись и напиши об этом в ответе.');
  }
  return out;
}

/** The task text is a trimmed card (without the board and kermach rules: in the copy the gatekeeper will reject them). @param {any} c */
function body(c) {
  const part = (/** @type {string} */ k, /** @type {string} */ t) => { const v = String(c.fields[k] || '').trim(); return v ? `${t}: ${v}` : ''; };
  return [`Карта «Роадмапа» ${c.id}: ${c.title}.`, part('what', 'Что сделать'), part('why', 'Зачем'), part('files', 'Файлы'), part('check', 'Как проверить'), part('notes', 'Особые указания'), ...checkParts(c)]
    .filter(Boolean).join('\n\n');
}

/**
 * The command of the job: the agent may run it, and the program runs it after the agent. It is check_run; without the key,
 * the first command in backticks in "How to check", as before the key. A line with a sign of the shell is not taken, and no
 * other command takes its place: it would say "passed" about a check that nobody ran.
 * @param {any} c
 */
function command(c) {
  if (c.check_run) return SHELL_SIGN.test(c.check_run) ? '' : c.check_run;
  for (const m of String(c.fields.check || '').matchAll(/`([^`\n]+)`/g)) if (grader.hasCommand(`\`${m[1]}\``)) return m[1].trim();
  return '';
}

module.exports = { body, command };
