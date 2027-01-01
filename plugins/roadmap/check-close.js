// @ts-check
'use strict';
/**
 * A card with a check command (check_run) is "done" only after the command has passed. Two places ask here: the command
 * kermach roadmap close before it writes "done", and the window for a "done" that has come in any other way (check-watch.js).
 * What a check has said is kept in the data folder of the program and not in the card: an agent writes the cards. The key
 * check_result of a card is a copy for reading, nothing here reads it.
 *   check-results/<name of the project path>.json: { project, since, cards: { t1: Rec }, phases, whole }
 * phases and whole are of the check of the whole project (check-phase.js); here they are only kept.
 * shown is how the last run of the command of a card went, for the window (check-show.js): nothing is judged by it.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fullGit, gitNear, isUntrusted } = require('../../dist/main/find-program');
const board = require('./board.js');
const checkAllow = require('./check-allow.js');
const checkPast = require('./check-past.js');
const projectKey = require('./project-key.js');
const checkRun = require('./check-run.js');

const DIR = 'check-results';
/** The approvals as one look at the board has read them (once of check-allow.js). @typedef {() => import('./check-allow.js').Store} Kept */
/** So many red checks in a row, and the card goes to the person, as with the checker agent. */
const TRIES = 3;
/** The end of the output that is kept with a result. */
const OUT_KEEP = 3000;
/** Of a green run a person needs less, and a board has thousands of done cards. */
const OUT_PASSED = 600;
/** More files than this among those git does not follow, or more bytes in the changed ones, and the files have no print. */
const TRACE_MAX = 5000, BYTES_MAX = 20 * 1024 * 1024;
/** The folders of .kermach the program itself writes to while an agent works. All else there is as any other file: an agent keeps its proofs in .kermach, and scripts of checks among them. */
const OURS = ['roadmap', 'reports', 'grades', 'runs', 'prompts', 'waves', 'codemap', 'credits'];
const OURS_AT = new RegExp(`(?:^|/)\\.kermach/+(?:${OURS.join('|')})(?:/|$)`);
/** Many cards are asked about in one go: the file is looked at once. */
const FRESH_MS = 20;

/**
 * @typedef {{ line: string, print: string, st: 'passed' | 'failed', code: number, out: string, at: string }} Last
 * @typedef {{ open?: string, since?: number, fails?: number, red?: string, near?: string, last?: Last, ok?: import('./check-past.js').Ok, past?: import('./check-past.js').Past[], back?: import('./check-past.js').Back[], stop?: { at: number, text: string, by: string }, consent?: boolean, root?: string, go?: string, mine?: boolean }} Rec
 * open: the card was seen here not done, with this command (the last one it had since it left the queue), so its "done" is for us to judge; since: the launch of the agent that fails belongs to;
 * red: the "done" that was counted and still stands in the file, the card has not been returned yet; near: the "done" whose red check had a neighbour at work and was not counted, "+" once the card has left it; last: the last answer of the command and the files it was about;
 * ok: which "done" is accepted, and by whom ("program", "none": there is no command, "person"); past: the "done" that were accepted and are not in the file now, back: the ones whose card was taken back into work (check-past.js); stop: close has given the card to the person;
 * go: the "done" (keyOf) a person has let the command run for here, or has asked for again: a "done" from elsewhere waits for that;
 * consent: the card waits only because nobody has approved the command; root: the "done" is to be judged in this copy of the project: close was called there, or the person repeats the check that went there.
 * @typedef {{ key: string, st: string, at: string, code?: number, out?: string, why?: string, skip?: string, go?: string }} PhaseRec
 * The check of the whole project for a phase: key is the command and the "done" it was about; st: passed, failed, timeout, start (the command did not start) or wait (there was none yet); skip: the person accepts these "done" without it; go: the key a person has let the command run for.
 * @typedef {{ last?: { line: string, print: string, st: string, code: number, out: string, at: string }, told?: string }} Whole
 * last: the last answer of that command and the files it was about; told: which news of it was told last.
 * @typedef {{ st: 'passed' | 'failed' | 'timeout' | 'start', why: '' | 'noFile' | 'program' | 'helper' | 'lost', line: string, code: number, out: string, at: string, root?: string, asks?: boolean, job?: string }} Shown
 * st start: the command did not start, which says nothing of the work; root: the copy of the project it ran in; asks: the card waits for the person because of this answer;
 * job: the job on credits that has made the work in root and did not pass because of this answer.
 * @typedef {{ project: string, since: number, cards: Record<string, Rec>, shown?: Record<string, Shown>, phases?: Record<string, PhaseRec>, whole?: Whole, here?: Record<string, string>, judge?: Record<string, string> }} Store
 * here: the "done" (hereOf) that was written on this computer: by kermach roadmap close, by the person or by the program after a job of this computer.
 * judge: the "done" (hereOf) the person has given to the checker agent. mine: the card waits for the person after work that was done here.
 * @typedef {{ id: string, status: string, closed: string, check_run: string, check_heavy: boolean }} Card
 * @typedef {{ st: 'green', by: string, line: string, head: string, same: boolean } | { st: 'red', why: '' | 'timeout' | 'noFile', line: string, code: number, out: string, head: string, n: number, last: boolean, same: boolean, near: string[] }
 *   | { st: 'wait', why: string, text: string, head: string } | { st: 'stopped' }} Outcome
 */

/** ru, uk, en, de; {name} are substitutions. */
const TEXT = {
  passed: ['прошла — {at}', 'пройшла — {at}', 'passed — {at}', 'bestanden — {at}'],
  failed: ['не прошла, код {code} — {at}', 'не пройшла, код {code} — {at}', 'failed, code {code} — {at}', 'nicht bestanden, Code {code} — {at}'],
  timeout: ['не уложилась в {n} мин — {at}', 'не вклалася в {n} хв — {at}', 'took longer than {n} min — {at}', 'länger als {n} Min. — {at}'],
  noFile: ['нет файла, который называет команда — {at}', 'немає файлу, який називає команда — {at}', 'a file the command names is missing — {at}', 'eine Datei aus dem Befehl fehlt — {at}'],
  waits: ['не проверено: {why} — {at}', 'не перевірено: {why} — {at}', 'not checked: {why} — {at}', 'nicht geprüft: {why} — {at}'],
  person: ['закрыто человеком без проверки — {at}', 'закрито людиною без перевірки — {at}', 'closed by a person without a check — {at}', 'von einem Menschen ohne Prüfung abgeschlossen — {at}'],
  new: ['команда проверки не утверждена: {line}', 'команду перевірки не затверджено: {line}', 'the check command is not approved: {line}', 'der Prüfbefehl ist nicht genehmigt: {line}'],
  changed: [
    'команда проверки не та, что была раньше под этим номером, было: {was}, стало: {line}', 'команда перевірки не та, що була раніше під цим номером, було: {was}, стало: {line}',
    'the check command is not the one that was under this number earlier, before: {was}, now: {line}', 'der Prüfbefehl ist nicht der, der früher unter dieser Nummer stand, vorher: {was}, jetzt: {line}'],
  gone: [
    'команды проверки в карте нет, а раньше под этим номером была: {was}', 'команди перевірки в картці немає, а раніше під цим номером була: {was}',
    'the card has no check command, but there was one under this number earlier: {was}', 'die Karte hat keinen Prüfbefehl, früher stand unter dieser Nummer einer: {was}'],
  bad: ['такую команду программа не запускает: {line}', 'таку команду програма не запускає: {line}', 'the program never runs such a command: {line}', 'einen solchen Befehl startet das Programm nicht: {line}'],
  broken: ['файл утверждений не читается: {what}', 'файл затверджень не читається: {what}', 'the file of approvals cannot be read: {what}', 'die Datei der Freigaben ist nicht lesbar: {what}'],
  program: [
    'на компьютере нет программы, которую называет команда: {line}', "на комп'ютері немає програми, яку називає команда: {line}",
    'a program the command names is not on this computer: {line}', 'ein Programm aus dem Befehl fehlt auf diesem Computer: {line}'],
  lost: ['команда проверки не запустилась или оборвалась: {line}', 'команда перевірки не запустилася або обірвалася: {line}', 'the check command did not start or was cut off: {line}', 'der Prüfbefehl startete nicht oder brach ab: {line}'],
  helper: [
    'команда проверки не запускалась: не ответил PowerShell, а без него программа не закрыла бы всё, что команда запустит: {line}',
    'команда перевірки не запускалася: не відповів PowerShell, а без нього програма не закрила б усе, що команда запустить: {line}',
    'the check command was not started: PowerShell did not answer, and without it the program could not end all that the command starts: {line}',
    'der Prüfbefehl lief nicht: PowerShell hat nicht geantwortet, und ohne PowerShell könnte das Programm nicht alles beenden, was der Befehl startet: {line}'],
  // What stands for {what} below: why the check is red.
  code: ['код {code}', 'код {code}', 'code {code}', 'Code {code}'],
  late: ['не уложилась в {n} мин и остановлена', 'не вклалася в {n} хв, її зупинено', 'it took longer than {n} min and was stopped', 'sie dauerte länger als {n} Min. und wurde beendet'],
  absent: [
    'нет файла, который называет команда, поэтому её не запускали', 'немає файлу, який називає команда, тому її не запускали',
    'a file the command names is missing, so it was not run', 'eine Datei aus dem Befehl fehlt, daher lief er nicht'],
  limit: [
    'проверка не прошла {n} раза подряд (последний раз — {what}): {line}', 'перевірка не пройшла {n} рази поспіль (останнього разу — {what}): {line}',
    'the check failed {n} times in a row (the last time: {what}): {line}', 'die Prüfung ist {n}-mal hintereinander gescheitert (zuletzt: {what}): {line}'],
  // To the agent, in its terminal and in its tab.
  notClosed: ['карта {id} не закрыта: ', 'картку {id} не закрито: ', 'card {id} is not closed: ', 'Karte {id} ist nicht abgeschlossen: '],
  tab: ['[Роадмап] {id}: карта снова «в работе», ', '[Роадмап] {id}: картка знову «в роботі», ', '[Roadmap] {id}: the card is in work again, ', '[Roadmap] {id}: die Karte ist wieder in Arbeit, '],
  red: [
    'проверка не прошла ({what}), раз {n} из {max}. Исправьте причину и закройте карту ещё раз. Команда: {line}', 'перевірка не пройшла ({what}), раз {n} з {max}. Виправте причину і закрийте картку ще раз. Команда: {line}',
    'the check failed ({what}), {n} of {max}. Remove the cause and close the card again. The command: {line}', 'die Prüfung ist gescheitert ({what}), {n} von {max}. Beheben Sie die Ursache und schließen Sie die Karte erneut ab. Der Befehl: {line}'],
  near: [
    'проверка не прошла ({what}). Рядом работают {ids}: причина может быть в их файлах, поэтому этот раз не считается. Исправьте своё и закройте карту ещё раз. Команда: {line}',
    'перевірка не пройшла ({what}). Поруч працюють {ids}: причина може бути в їхніх файлах, тому цей раз не рахується. Виправте своє і закрийте картку ще раз. Команда: {line}',
    'the check failed ({what}). {ids} work beside you: the cause may be in their files, so this time does not count. Correct what is yours and close the card again. The command: {line}',
    'die Prüfung ist gescheitert ({what}). Nebenan arbeiten {ids}: Die Ursache kann in deren Dateien liegen, daher zählt dieses Mal nicht. Beheben Sie Ihren Teil und schließen Sie die Karte erneut ab. Der Befehl: {line}'],
  same: [
    'Файлы с прошлой проверки не менялись, поэтому ответ прежний, команда второй раз не запускалась.', 'Файли з минулої перевірки не змінювалися, тому відповідь та сама, команда вдруге не запускалася.',
    'The files have not changed since the last check, so the answer is the same and the command was not run again.', 'Die Dateien sind seit der letzten Prüfung unverändert, daher gilt die gleiche Antwort, der Befehl lief nicht noch einmal.'],
  toPerson: [
    'Карта ждёт человека. Остановитесь, сами карту не закрывайте и команду проверки не меняйте.', 'Картка чекає на людину. Зупиніться, самі картку не закривайте і команду перевірки не змінюйте.',
    'The card waits for a person. Stop, do not close the card yourself and do not change the check command.', 'Die Karte wartet auf einen Menschen. Halten Sie an, schließen Sie die Karte nicht selbst ab und ändern Sie den Prüfbefehl nicht.'],
  output: ['Конец вывода:', 'Кінець виводу:', 'The end of the output:', 'Ende der Ausgabe:'],
  whole: ['Весь сохранённый вывод: {file}', 'Увесь збережений вивід: {file}', 'All of the output that is kept: {file}', 'Die ganze gespeicherte Ausgabe: {file}'],
  checking: ['идёт команда проверки', 'іде команда перевірки', 'the check command is running', 'der Prüfbefehl läuft'],
  running: [
    'проверяю карту {id}, это может занять до {n} мин, дождитесь ответа: {line}', 'перевіряю картку {id}, це може тривати до {n} хв, дочекайтеся відповіді: {line}',
    'checking card {id}, it may take up to {n} min, wait for the answer: {line}', 'prüfe Karte {id}, das kann bis zu {n} Min. dauern, warten Sie die Antwort ab: {line}'],
  turn: ['проверка ждёт: на этом компьютере идёт другая', "перевірка чекає: на цьому комп'ютері йде інша", 'the check waits: another one goes on this computer', 'die Prüfung wartet: auf diesem Computer läuft eine andere'],
  load: ['проверка тяжёлая и ждёт: стоит флаг нагрузки {flag}', 'перевірка важка і чекає: стоїть прапорець навантаження {flag}', 'the check is heavy and waits: the load flag {flag} is there', 'die Prüfung ist schwer und wartet: die Lastmarke {flag} ist gesetzt'],
  good: ['проверка прошла: {line}', 'перевірка пройшла: {line}', 'the check has passed: {line}', 'die Prüfung ist bestanden: {line}'],
  none: ['программа карту не проверяла: в ней нет команды check_run', 'програма картку не перевіряла: у ній немає команди check_run', 'the program has not checked the card: it has no check_run command', 'das Programm hat die Karte nicht geprüft: sie hat keinen Befehl check_run'],
  decided: [
    'карту {id} уже закрыл человек, без проверки. Это его решение, команда проверки его не меняет: карта остаётся готовой', 'картку {id} вже закрила людина, без перевірки. Це її рішення, команда перевірки його не змінює: картка лишається готовою',
    'a person has already closed card {id}, without a check. It is their decision, and the check command does not change it: the card stays done', 'ein Mensch hat Karte {id} schon abgeschlossen, ohne Prüfung. Das ist seine Entscheidung, der Prüfbefehl ändert sie nicht: Die Karte bleibt fertig'],
  // To the person.
  askStart: [
    '{why}. Устраните причину, откройте карту в окне «Роадмап» и нажмите «Повторить». Можно и закрыть карту самому, без проверки', '{why}. Усуньте причину, відкрийте картку у вікні «Роадмап» і натисніть «Повторити». Можна й закрити картку самому, без перевірки',
    '{why}. Remove the cause, open the card in the "Roadmap" window and press "Repeat". You may also close the card yourself, without a check', '{why}. Beheben Sie die Ursache, öffnen Sie die Karte im Fenster „Roadmap“ und klicken Sie auf „Wiederholen“. Sie können die Karte auch selbst abschließen, ohne Prüfung'],
  copyGone: [
    'папки с работой задания на кредитах больше нет, проверять негде: {line}', 'папки з роботою завдання на кредитах більше немає, перевіряти ніде: {line}',
    'the folder with the work of the job on credits is gone, there is nothing to check: {line}', 'der Ordner mit der Arbeit des Credits-Auftrags fehlt, es gibt nichts zu prüfen: {line}'],
  askCopy: [
    '{why}. Закройте карту сами, без проверки, или верните её в работу, чтобы сделать заново', '{why}. Закрийте картку самі, без перевірки, або поверніть її в роботу, щоб зробити заново',
    '{why}. Close the card yourself, without a check, or put it back in work to do it anew', '{why}. Schließen Sie die Karte selbst ab, ohne Prüfung, oder geben Sie sie wieder in Arbeit, um neu zu beginnen'],
  askConsent: [
    '{why}. Откройте карту в окне «Роадмап», прочитайте команду и утвердите её или поправьте. Можно и закрыть карту самому, без проверки', '{why}. Відкрийте картку у вікні «Роадмап», прочитайте команду й затвердьте її або виправте. Можна й закрити картку самому, без перевірки',
    '{why}. Open the card in the "Roadmap" window, read the command and approve or correct it. You may also close the card yourself, without a check', '{why}. Öffnen Sie die Karte im Fenster „Roadmap“, lesen Sie den Befehl und genehmigen oder korrigieren Sie ihn. Sie können die Karte auch selbst abschließen, ohne Prüfung'],
  askRed: [
    '{why}. Что делать: ответьте агенту, как исправить, или закройте карту сами, без проверки. {out}', '{why}. Що робити: відповідьте агентові, як виправити, або закрийте картку самі, без перевірки. {out}',
    '{why}. What to do: tell the agent how to correct it, or close the card yourself, without a check. {out}', '{why}. Was tun: Sagen Sie dem Agenten, wie er es behebt, oder schließen Sie die Karte selbst ab, ohne Prüfung. {out}'],
  noAgent: ['проверка не прошла ({what}), а вкладки агента нет: {line}', 'перевірка не пройшла ({what}), а вкладки агента немає: {line}', 'the check failed ({what}), and there is no tab of the agent: {line}', 'die Prüfung ist gescheitert ({what}), und es gibt keinen Tab des Agenten: {line}'],
  noTab: ['проверка не прошла ({what}), а вкладка агента не приняла сообщение: {line}', 'перевірка не пройшла ({what}), а вкладка агента не прийняла повідомлення: {line}', 'the check failed ({what}), and the tab of the agent did not take the message: {line}', 'die Prüfung ist gescheitert ({what}), und der Tab des Agenten nahm die Nachricht nicht an: {line}'],
};
/** @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, string | number>} [vars] */
const say = (key, lang, vars = {}) => TEXT[key][Math.max(0, board.LANGS.indexOf(lang))].replace(/\{(\w+)\}/g, (m, n) => (Object.hasOwn(vars, n) ? String(vars[n]) : m));

const short = (/** @type {string} */ s) => (s.length > 120 ? `${s.slice(0, 119)}…` : s || '—');
/** Without the colours and the signs that move the cursor. @param {string} s */
const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\r\n?/g, '\n').replace(/[^\P{C}\n\t]/gu, '');
/** @param {string} s @param {number} max */
const tail = (s, max) => { const t = plain(s).trim(); return t.length > max ? `…${t.slice(1 - max)}` : t; };

// ── What is kept ──

/** @param {string} dataDir @param {string} project */
const fileOf = (dataDir, project) => path.join(dataDir, DIR, `${projectKey.nameOf(project)}.json`);
/** The last text of a file that was read. @type {Map<string, { at: number, key: string, s: Store }>} */
const cache = new Map();
/** Files that were there and could not be read, and why: for the log. @type {Map<string, string>} */
const damaged = new Map();
/** What the disk has not taken: this process goes on by it. @type {Map<string, Record<string, Rec>>} */
const unsaved = new Map();

/** An antivirus or an indexer holds a file for a moment. @param {string} file */
function textOf(file) {
  return checkAllow.patiently(() => fs.readFileSync(file, 'utf8'));
}

/** The records of one project from two files, b is the later one. What the person has decided stays, whatever was written later. @param {Store} a @param {Store} b @returns {Store} */
function together(a, b) {
  const cards = { ...a.cards, ...b.cards };
  for (const [id, { ok, past, back }] of Object.entries(a.cards)) {
    if (ok && ok.by === 'person' && !cards[id].ok) cards[id] = { ...cards[id], ok };
    if (past && !cards[id].past) cards[id] = { ...cards[id], past };
    if (back && !cards[id].back) cards[id] = { ...cards[id], back };
  }
  const out = { ...a, ...b, project: a.project, since: a.since && b.since ? Math.min(a.since, b.since) : a.since || b.since, cards };
  if (a.shown) out.shown = { ...a.shown, ...b.shown };
  if (a.here) out.here = { ...a.here, ...b.here };
  if (a.judge) out.judge = { ...a.judge, ...b.judge };
  if (a.phases) {
    const phases = out.phases = { ...a.phases, ...b.phases };
    for (const [id, { skip }] of Object.entries(a.phases)) if (skip && !phases[id].skip) phases[id] = { ...phases[id], skip };
  }
  return out;
}

/** @param {string} dataDir @param {string} project @param {boolean} [now] @returns {Store} */
function read(dataDir, project, now = false) {
  const file = fileOf(dataDir, project);
  const had = cache.get(file);
  if (had && !now && Date.now() - had.at < FRESH_MS) return had.s;
  /** The file and those kept under former names of the project, the older first. */
  const files = [...projectKey.formerFiles(path.dirname(file), project), file].flatMap((f) => {
    try { const st = fs.statSync(f); return [{ f, at: st.mtimeMs, size: st.size }]; } catch { return []; /* there is none yet */ }
  }).sort((a, b) => a.at - b.at);
  const key = files.map((x) => `${x.f === file ? '' : x.f}${x.at}:${x.size}`).join('|');
  if (had && had.key === key) { had.at = Date.now(); return had.s; }
  /** @type {Store} */
  let s = { project: projectKey.keyOf(project), since: 0, cards: {} };
  // A file that cannot be read is as none: the results are lost, and so is which cards were seen not done. A "done" written while no window was open is then taken as an old one, unless the program has started its agent.
  for (const { f } of files) try {
    const j = JSON.parse(textOf(f));
    if (!(j && (f !== file || j.project === s.project) && j.cards && typeof j.cards === 'object')) throw new Error('not the results of this project');
    s = together(s, j);
  } catch (e) { damaged.set(file, `${f}: ${/** @type {any} */ (e).message}`); }
  Object.assign(s.cards, unsaved.get(file));
  cache.set(file, { at: Date.now(), key, s });
  return s;
}

/** Why the file of results could not be read, once; '' if it could. @param {string} dataDir @param {string} project */
function damage(dataDir, project) {
  const file = fileOf(dataDir, project);
  const why = damaged.get(file) || '';
  damaged.delete(file);
  return why;
}

/** The records of cards, on a file read anew: the window and close write it at the same time. null removes a record. @param {string} dataDir @param {string} project @param {(s: Store) => Record<string, Rec | null>} fn */
function change(dataDir, project, fn) {
  const file = fileOf(dataDir, project);
  const lock = `${file}.lock`;
  const nap = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  let held = false;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { /* the write below says it */ }
  for (let i = 0; i < 50 && !held; i++) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); held = true; } catch (e) {
      // Windows says EPERM while the lock of another is being removed.
      if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(String(/** @type {any} */ (e).code))) break;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 5000) fs.unlinkSync(lock); else nap(); } catch { nap(); }
    }
  }
  try {
    const former = projectKey.formerFiles(path.dirname(file), project);
    const s = read(dataDir, project, true);
    const ch = fn(s);
    for (const [id, r] of Object.entries(ch)) if (r) s.cards[id] = r; else delete s.cards[id];
    s.since = s.since || Date.now();
    try {
      checkAllow.replace(file, `${JSON.stringify(s)}\n`);
      unsaved.delete(file);
      cache.delete(file);
      try { projectKey.drop(former); } catch { /* they are read with this one until the next write */ }
    } catch (e) {
      unsaved.set(file, { ...unsaved.get(file), .../** @type {Record<string, Rec>} */ (ch) });
      throw e;
    }
  } finally { if (held) try { fs.unlinkSync(lock); } catch { /* it is old in five seconds */ } }
}
/** One record; false if the disk did not take it. @param {string} dataDir @param {string} project @param {string} id @param {(r: Rec) => Rec} fn */
function patch(dataDir, project, id, fn) {
  try { change(dataDir, project, (s) => ({ [id]: fn(s.cards[id] || {}) })); return true; } catch { return false; }
}

/** Why a command did not start, in the words that are kept. @param {string} why of check-run.js @returns {'program' | 'helper' | 'lost'} */
const startWhy = (why) => (why === 'program' || why === 'helper' ? why : 'lost');

// ── What the window shows ──

/** @param {string} dataDir @param {string} project @param {string} id @returns {Shown | undefined} */
const shownOf = (dataDir, project, id) => (read(dataDir, project).shown || {})[id];

/** @param {string} dataDir @param {string} project @param {(all: Record<string, Shown>) => void} fn */
function reshow(dataDir, project, fn) {
  // The disk may refuse: the window then says nothing of this run, and no card is judged by it.
  try { change(dataDir, project, (s) => { fn(s.shown || (s.shown = {})); return {}; }); } catch { /* see above */ }
}

/** @param {string} dataDir @param {string} project @param {string} id @param {Shown} shown */
const show = (dataDir, project, id, shown) => reshow(dataDir, project, (all) => {
  const { job = '', root = '' } = all[id] || {};
  // The work of the job is judged once more.
  all[id] = { ...(job && projectKey.same(root, shown.root) ? { job } : {}), ...shown };
});

/** The card is given to the person because of the last answer of its command. @param {string} dataDir @param {string} project @param {string} id */
const asked = (dataDir, project, id) => reshow(dataDir, project, (all) => { const x = all[id]; if (x && x.st !== 'passed') all[id] = { ...x, asks: true }; });

/** "Repeat" is for a card that waits for the person because of the last answer, not for a question of its agent. The work of a job is only in its copy. @param {Shown | undefined} shown @param {Card} c @param {string} [line] the command of the card, if the key check_run does not name it */
const repeatable = (shown, c, line = c.check_run) => !!shown && !!shown.asks && c.status === 'ждёт ответа' && shown.line === line && (!shown.job || fs.existsSync(shown.root || ''));

/** A run that was made outside of this file: a job on credits. @param {string} dataDir @param {string} project @param {string} id @param {string} line @param {{ st: string, code: number, out: string, why: string }} got what check-run.js has answered; why may be noFile too @param {{ root: string, job: string }} [from] the copy it ran in and the job @param {string} [at] when it has started */
function ran(dataDir, project, id, line, got, from, at = board.stamp()) {
  const c = board.oneCard(project, id);
  // Without check_run the command is the one of the job, from the words of the card.
  if (got.why === 'refused' || got.why === 'stopped' || !c || (c.check_run ? c.check_run !== line : !from)) return;
  const st = got.st === 'notStarted' ? 'start' : /** @type {Shown['st']} */ (got.st);
  show(dataDir, project, id, { st, why: st !== 'start' ? got.why === 'noFile' ? 'noFile' : '' : startWhy(got.why), line, code: got.code, out: tail(got.out, st === 'passed' ? OUT_PASSED : OUT_KEEP), at,
    ...(from ? { root: from.root, ...(st === 'passed' ? {} : { job: from.job }) } : {}) });
}

/** The job on credits starts anew: it may stop before its check, and the last answer is not why the card waits then. @param {string} dataDir @param {string} project @param {string} id */
function jobStarts(dataDir, project, id) {
  if ((shownOf(dataDir, project, id) || {}).job) reshow(dataDir, project, (all) => { const { job: _j, asks: _a, ...x } = all[id]; all[id] = x; });
}

/** @param {Rec | undefined} r @param {Card} c */
const accepted = (r, c) => !!checkPast.okOf(r, c);

/**
 * What was accepted is an earlier "done" of the card: close is called for it, or its "done" is to be judged. An agent may write only the status later, with the
 * old "closed", and it would be taken for the accepted one. What stands now stays: the person may have closed the card a moment ago; red: only their word does.
 * If it was git that has taken the accepted one away, it is kept for its return (sure).
 * @param {string} dataDir @param {string} project @param {string} id @param {boolean} [red]
 */
function unaccept(dataDir, project, id, red = false) {
  const had = read(dataDir, project, true).cards[id];
  if (!had || !(had.ok || had.past)) return;
  patch(dataDir, project, id, (r) => {
    const now = checkPast.nowOf(project, id);
    const ok = now.card && now.card.status === 'готово' && checkPast.okOf(r, now.card);
    if (!ok) return checkPast.away(r, now);
    return red && ok.by !== 'person' ? checkPast.drop(r, ok.closed) : r;
  });
}

/** Asks git about the accepted "done" that are not in their files any more: whether they are over. @param {string} dataDir @param {string} project */
const sure = (dataDir, project) => checkPast.sure({ read: () => read(dataDir, project), change: (fn) => change(dataDir, project, (s) => fn(s.cards)) }, project);

/** The same, and first whether the "done" that is in the card now is one of before: the card was taken back into work on another branch only. @param {string} dataDir @param {string} project @param {Card | null} c */
function returned(dataDir, project, c) {
  if (c && c.status === 'готово' && checkPast.due(read(dataDir, project, true).cards[c.id], c)) patch(dataDir, project, c.id, (r) => checkPast.here(r, c));
  return sure(dataDir, project);
}

/** The person has closed the card without the check, and it is still done. @param {string} dataDir @param {string} project @param {Card} c */
function byPerson(dataDir, project, c) {
  const ok = c.status === 'готово' && checkPast.okOf(read(dataDir, project, true).cards[c.id], c);
  return !!ok && ok.by === 'person';
}

/** The card is "done" in its file, and its command has not passed yet: nothing may take it as done. @param {string} dataDir @param {string} project @param {Card} c */
function held(dataDir, project, c) {
  if (c.status !== 'готово') return false;
  const r = read(dataDir, project).cards[c.id];
  return !!r && r.open !== undefined && !accepted(r, c);
}

/** There are cards whose "done" is for us to judge: the board is watched for it. One that is accepted counts too: it may be taken back into work and be "done" again. @param {string} dataDir @param {string} project */
const any = (dataDir, project) => Object.values(read(dataDir, project).cards).some((r) => r.open !== undefined);

/**
 * A "done" with a command that has no record here is ours to judge: its agent was started here, or the card was made after this program first saw the board and the person has approved its command.
 * @param {string} dataDir @param {string} project @param {Store} s @param {any} c @param {(id: string) => boolean} launched its agent was started here
 * @param {Kept} [kept]
 */
const ours = (dataDir, project, s, c, launched, kept) => launched(c.id)
  || (s.since > 0 && Date.parse(String(c.created || '').replace(' ', 'T')) >= s.since - 60000 && checkAllow.verdict(dataDir, project, c, project, kept).st === 'ok');

/** The next look will take this "done" for ours: until then nothing may take it as done either. @param {string} dataDir @param {string} project @param {any} c @param {(id: string) => boolean} launched @param {Kept} [kept] */
function coming(dataDir, project, c, launched, kept) {
  if (c.status !== 'готово' || !c.check_run) return false;
  const s = read(dataDir, project);
  const r = s.cards[c.id];
  return !(r && r.open !== undefined) && !checkPast.okOf(r, c) && ours(dataDir, project, s, c, launched, kept);
}

/**
 * A "done" that is not for us to judge by itself (ours) and was not finished here.
 * @param {string} dataDir @param {string} project @param {any} c
 */
function foreign(dataDir, project, c) {
  const r = read(dataDir, project).cards[c.id];
  return c.status === 'готово' && !(r && r.open !== undefined) && !checkPast.okOf(r, c) && !finishedHere(dataDir, project, c);
}
/**
 * What the wave of the person waits for in such a "done" with a command: press, ask or list as in waitsFor, '' for nothing.
 * Only the wave waits: for the reports, the phases and the automations the card is as done as it says. A command that is never run has no button, so the wave goes on and says so (away).
 * @param {string} dataDir @param {string} project @param {any} c @param {Kept} [kept] @returns {'press' | 'ask' | 'list' | ''}
 */
function loose(dataDir, project, c, kept) {
  if (!c.check_run || !foreign(dataDir, project, c)) return '';
  const v = checkAllow.verdict(dataDir, project, c, project, kept);
  if (v.why) return '';
  return v.st === 'broken' ? 'list' : v.st === 'ok' || (v.st === 'new' && v.later) ? 'press' : 'ask';
}
/**
 * Why the wave goes on without waiting for such a "done": done: it has no command and was finished elsewhere, its agent was never started here; bad: its command is never run. '' if neither is so, or it is not known.
 * @param {string} dataDir @param {string} project @param {any} c @param {Kept} [kept] @param {boolean} [came] it was seen to come done from elsewhere: that its command is kept does not say then that it was started here @returns {'done' | 'bad' | ''}
 */
function away(dataDir, project, c, kept, came = false) {
  if (!foreign(dataDir, project, c)) return '';
  const v = checkAllow.verdict(dataDir, project, c, project, kept);
  if (c.check_run) return v.why ? 'bad' : '';
  return v.what || mayJudge(dataDir, project, c) || (!came && checkAllow.keeps(dataDir, project, c.id, kept)) ? '' : 'done';
}

/**
 * Looks at the board: which cards are not done yet, and which "done" is to be judged now. A card that was done before this
 * program has seen it is left alone: a board comes with a project, and nothing here knows how those cards were closed.
 * @param {string} dataDir @param {string} project @param {{ cards: any[], errors: any[] }} b @param {(id: string) => boolean} launched its agent was started here @param {Kept} [kept]
 * @returns {any[]}
 */
function look(dataDir, project, b, launched, kept) {
  const s = read(dataDir, project);
  /** What becomes of a record; null removes it. close may write the same record at this time, so it is applied to what is on the disk then. @type {Record<string, ((r: Rec) => Rec) | null>} */
  const ch = {};
  /** @type {any[]} */
  const out = [];
  const dir = board.root(project), lang = board.boardLang(project);
  const nowOf = (/** @type {any} */ c) => checkPast.nowOf(project, c.id, { file: c.file, lang });
  for (const c of b.cards) {
    const r = s.cards[c.id];
    if (!r && !c.check_run) continue;
    if (c.status !== 'готово') {
      // Until the card is started its command is still being written: without one it is a card without a command.
      const open = c.check_run || (c.status !== 'в очереди' && r && r.open) || '';
      // close writes its record (stop) before the status.
      const waits = c.status === 'ждёт ответа' || !!(r && r.stop);
      // It has left the "done" that was counted: the next one is another one, even with the same "closed".
      if (!r || r.open !== open || r.ok || (r.past || []).some((x) => x.closed === (c.closed || '')) || (r.back && checkPast.again(r, c, board.mtimeOf(path.join(dir, c.file)))) || r.red || (r.near && r.near !== '+') || (!waits && (r.consent || r.mine)) || (!r.consent && r.root) || r.go) {
        ch[c.id] = (x) => {
          const now = x.ok || x.past || x.back || x.go ? nowOf(c) : null;
          // It may be done again by now, and then the next look sees it.
          const { red: _r, near, consent, root, go, mine, ...rest } = now && now.card && !(now.card.status === 'готово' && accepted(x, now.card)) ? checkPast.away(x, now) : x;
          // The board may have been read before the person said so.
          const stays = go && now && now.card && now.card.status === 'готово' && keyOf(now.card) === go;
          return { ...rest, open, ...(stays ? { go } : {}), ...(near ? { near: '+' } : {}), ...(waits && mine ? { mine } : {}), ...(waits && consent ? { consent, ...(root ? { root } : {}) } : {}) };
        };
      }
      continue;
    }
    const ok = checkPast.okOf(r, c);
    if (ok) {
      // It has come back with its branch.
      if (ok !== (r && r.ok)) ch[c.id] = ({ red: _r, near: _n, consent: _c, root: _p, go: _g, ...x }) => checkPast.put({ ...x, open: c.check_run || '' }, ok, () => nowOf(c));
      continue;
    }
    // Perhaps git has brought it back: it is asked before the command runs.
    if (checkPast.due(r, c)) ch[c.id] = (x) => ({ ...checkPast.here(x, c), open: x.open === undefined ? c.check_run || '' : x.open });
    if (r && (r.open !== undefined || ch[c.id])) { out.push(c); continue; }
    // Made while nobody looked at the board: its command is judged if the person has approved it, else it is one of a foreign board.
    if (ours(dataDir, project, s, c, launched, kept)) { ch[c.id] = (x) => ({ ...x, open: c.check_run }); out.push(c); }
  }
  if (!b.errors.length) {
    const ids = new Set(b.cards.map((c) => c.id));
    // Another branch may be without the card: of its record only what was accepted stays, the number may go to a new card.
    for (const [id, r] of Object.entries(s.cards)) if (!ids.has(id)) {
      if (!r.ok && !r.past && !r.back) ch[id] = null;
      else if (Object.keys(r).some((k) => k !== 'past' && k !== 'back')) ch[id] = (x) => { const { past, back } = checkPast.away(x, { card: null, blobs: [] }); return { ...(past ? { past } : {}), ...(back ? { back } : {}) }; };
    }
  }
  notDone(dataDir, project, b.cards.filter((c) => c.status !== 'готово').map((c) => c.id));
  if (Object.keys(ch).length || (!s.since && b.cards.length)) try { change(dataDir, project, (now) => Object.fromEntries(Object.entries(ch).map(([id, fn]) => [id, fn && fn(now.cards[id] || {})]))); } catch { /* kept in memory */ }
  forgetShown(dataDir, project, b);
  return out;
}

/** A card that has left "awaiting answer" waits for its check no more, and of a card that is gone nothing is shown. @param {string} dataDir @param {string} project @param {{ cards: any[], errors: any[] }} b */
function forgetShown(dataDir, project, b) {
  const s = read(dataDir, project);
  const byId = new Map(b.cards.map((c) => [c.id, c]));
  const over = Object.keys(s.shown || {}).filter((id) => {
    const c = byId.get(id);
    // close writes its record (stop) before the status.
    return c ? !!(s.shown || {})[id]?.asks && c.status !== 'ждёт ответа' && !(s.cards[id] || {}).stop : !b.errors.length;
  });
  if (over.length) reshow(dataDir, project, (all) => { for (const id of over) { const x = all[id]; if (x && byId.has(id)) all[id] = { ...x, asks: false }; else delete all[id]; } });
}

/** These cards have left "done", or the work is not accepted: the next "done" is another one, even with the same "closed". @param {string} dataDir @param {string} project @param {string[]} ids @param {boolean} [any] whatever stands in the card */
function notDone(dataDir, project, ids, any = false) {
  const had = read(dataDir, project);
  const out = ids.filter((id) => (had.here || {})[id] || (had.judge || {})[id]);
  if (!out.length) return;
  // The board may have been read before the card was closed.
  const left = (/** @type {string} */ id) => any || (board.oneCard(project, id) || {}).status !== 'готово';
  const gone = out.filter(left);
  // Looked at once more under the lock: close may have written "done" and its mark meanwhile.
  if (gone.length) try { change(dataDir, project, (s) => { for (const id of gone.filter(left)) for (const m of [s.here, s.judge]) if (m) delete m[id]; return {}; }); } catch { /* next time */ }
}

/** Which "done" it is. @param {Card} c */
const markOf = (c) => c.closed || '-';
/** Which "done" with which command. @param {Card} c */
const keyOf = (c) => `${markOf(c)}|${c.check_run || ''}`;

/** The person has let the command run for this "done". @param {string} dataDir @param {string} project @param {Card} c as its work is judged */
const letGo = (dataDir, project, c) => (read(dataDir, project).cards[c.id] || {}).go === keyOf(c);

/**
 * This "done" is not judged by itself: it was finished elsewhere, and nobody here has asked for it. An approved command is then run only when the person says so.
 * @param {string} dataDir @param {string} project @param {Card} c as its work is judged @param {boolean} worked it was finished here (isHere, tabHere)
 */
function waitsPress(dataDir, project, c, worked) {
  return !worked && waitsFor(dataDir, project, c) === 'press';
}
/**
 * The verdict on the command of a card (check-allow.js), and whether the card had one when it was seen at work: without it the person is asked too.
 * If the program has started its agent, the command kept from then is what counts.
 * @param {string} dataDir @param {string} project @param {Card} c @param {string} root @param {Kept} [kept] @returns {import('./check-allow.js').Verdict}
 */
function verdictOf(dataDir, project, c, root, kept) {
  const v = checkAllow.verdict(dataDir, project, c, root, kept);
  const { open } = v.st === 'none' ? read(dataDir, project, true).cards[c.id] || {} : {};
  if (open && v.what) return { ...v, st: 'broken' };
  return open && !checkAllow.keeps(dataDir, project, c.id, kept) ? { ...v, st: 'changed', was: open } : v;
}
/**
 * What a "done" that was finished elsewhere waits for: press: the person starts its check; ask: nobody here has approved its command;
 * list: the approvals cannot be read; bad: such a command is never run, so it has to be mended in the file of the card. Its file stays as it is meanwhile.
 * '' for nothing. @param {string} dataDir @param {string} project @param {Card} c as its work is judged @param {string} [root] the folder of the work, if it is known @param {Kept} [kept] @returns {'press' | 'ask' | 'list' | 'bad' | ''}
 */
function waitsFor(dataDir, project, c, root = '', kept) {
  if (!held(dataDir, project, c)) return '';
  const v = verdictOf(dataDir, project, c, root || (read(dataDir, project).cards[c.id] || {}).root || project, kept);
  if (v.st === 'none') return '';
  if (v.st === 'broken') return 'list';
  if (v.why) return 'bad';
  if (v.st !== 'ok' && !v.later) return 'ask';
  return letGo(dataDir, project, c) ? '' : 'press';
}

/** Which "done" with which command, and without a time also with which report. @param {Card & { fields?: Record<string, string> }} c the card as the board has it */
const hereOf = (c) => (c.closed ? keyOf(c) : `${keyOf(c)}|${crypto.createHash('sha1').update(String((c.fields || {}).done || '').trim()).digest('hex')}`);
/** The disk may refuse to keep it: the card then waits for the person. @param {'here' | 'judge'} what */
const marker = (what) => (/** @type {string} */ dataDir, /** @type {string} */ project, /** @type {Card} */ c) => {
  try { change(dataDir, project, (s) => { s[what] = { ...s[what], [c.id]: hereOf(c) }; return {}; }); } catch { /* see above */ }
};
/** The "done" that stands in the card was written on this computer, about work that was done here. */
const closedHere = marker('here');
/** The person gives this "done" to the checker agent. */
const letJudge = marker('judge');
/** Something holds in the project; what holds in it holds in its copy too. @param {string} project @param {(home: string) => boolean} fn */
const inHomes = (project, fn) => fn(project) || (projectKey.linked(project) && fn(projectKey.mainOf(project)));
/** This "done" was written on this computer. @param {string} dataDir @param {string} project @param {Card} c */
const isHere = (dataDir, project, c) => inHomes(project, (p) => {
  const says = (/** @type {Store} */ s) => (s.here || {})[c.id] === hereOf(c);
  // close is another process: it may have written the mark a moment ago.
  return says(read(dataDir, p)) || says(read(dataDir, p, true));
});
/** The same, or its command has passed here. @param {string} dataDir @param {string} project @param {Card} c */
const finishedHere = (dataDir, project, c) => isHere(dataDir, project, c) || inHomes(project, (p) => { const ok = checkPast.okOf(read(dataDir, p).cards[c.id], c); return !!ok && ok.by !== 'none'; });
/** The checker agent may start for this "done" by itself. @param {string} dataDir @param {string} project @param {Card} c */
const mayJudge = (dataDir, project, c) => isHere(dataDir, project, c) || (read(dataDir, project).judge || {})[c.id] === hereOf(c);

/** What the daemon has told of the tabs (ctx.terminals), and when it was asked. @typedef {{ tabs?: any[], waiting?: any[], moved?: any, error?: string }} Tabs @typedef {{ list: Tabs, asked: number }} Told */
/**
 * The tab of the agent of this card is alive now. null: it is not known yet, since the daemon has not told the tabs, still brings this one back, or was asked before the launch.
 * A record of the main session (solo) names no agent of the card: it is made from the status in the file.
 * @param {Record<string, any>} recs the launch records @param {string} id @param {Told | null} [told] @returns {boolean | null}
 */
function tabHere(recs, id, told) {
  const r = recs[id];
  if (!r || r.gone || r.solo || !r.sid) return false;
  // The tab was given to another card later; the cards of one batch share theirs.
  if (Object.keys(recs).some((o) => { const x = recs[o]; return o !== id && x && x.sid === r.sid && !x.gone && !x.solo && x.started > r.started && !(Array.isArray(x.batch) && x.batch.includes(id)); })) return false;
  const list = told && told.list;
  if (!told || !list || !Array.isArray(list.tabs) || r.started >= told.asked) return null;
  const sid = list.moved && typeof list.moved === 'object' && Object.hasOwn(list.moved, r.sid) ? String(list.moved[r.sid]) : r.sid;
  const t = list.tabs.find((x) => x.sid === sid) || (r.title ? list.tabs.find((x) => x.kind === r.kind && x.ownTitle === r.title) : undefined);
  if (t) return t.alive !== false;
  return (list.waiting || []).map(String).includes(sid) ? null : false;
}

/** This "done" is accepted. @param {string} dataDir @param {string} project @param {{ id: string, check_run?: string }} c @param {string} closed @param {string} by */
const accept = (dataDir, project, c, closed, by) => (!c.check_run && !read(dataDir, project, true).cards[c.id]) || patch(dataDir, project, c.id, ({ last, open, since, ok, past, back }) => checkPast.put({
  open: open === undefined ? c.check_run || '' : open, ...(since ? { since } : {}), ...(last && last.st === 'passed' ? { last } : {}), ...(ok ? { ok } : {}), ...(past ? { past } : {}), ...(back ? { back } : {}),
}, { by, line: c.check_run || '', closed: closed || '', at: board.stamp() }, () => checkPast.nowOf(project, c.id)));

/**
 * The cards at work beside this one in the same folder: their files may be the cause of a red check. A card on credits has a copy of its own.
 * @param {Record<string, any>} recs the launch records @param {string} id @param {(id: string) => any} cardOf @returns {string[]}
 */
function nearOf(recs, id, cardOf) {
  const me = recs[id] || {};
  if (me.copy) return [];
  return Object.keys(recs).filter((o) => {
    const r = recs[o];
    return o !== id && !r.gone && !r.solo && !r.copy && !(me.sid && r.sid === me.sid) && (cardOf(o) || {}).status === 'в работе';
  });
}

// ── The files a result is about ──

/**
 * The answer of git, or null. Throws if the folder is not trusted (isUntrusted), in the words for the person.
 * @param {string} cwd @param {string[]} args @param {string} [of] the folder that is asked about, when git runs in the top of its repository @returns {Promise<string | null>}
 */
const git = async (cwd, args, of = cwd) => {
  await gitNear(of);
  /** @type {[string, string[]]} */
  let full;
  try { full = fullGit('git', ['-c', 'core.quotepath=off', ...args], of); } catch (e) { throw require('../../dist/main/worktree').inWords(e); }
  return new Promise((resolve) => {
    // Without the lock of the index: an agent may be at work with git in the same folder.
    execFile(...full, { cwd, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true, timeout: 30000, maxBuffer: 64 * 1024 * 1024 }, (e, so) => resolve(e ? null : String(so)));
  });
};

/**
 * One line for the state of all files of the folder: the commit, the text of every changed file, and the size and time of what git does not follow,
 * since a check may have failed for want of a build. What the program writes into .kermach is left out (OURS): the board changes with every "done".
 * '' if it cannot be told (no git, a folder that is not trusted, too much to look at): then every check is made.
 * @param {string} root @returns {Promise<string>}
 */
const printOf = (root) => printIn(root).catch((e) => {
  if (!isUntrusted(e)) throw e;
  return '';
});

/** See printOf. @param {string} root @returns {Promise<string>} */
async function printIn(root) {
  const top = await git(root, ['rev-parse', '--show-toplevel']);
  if (top === null) return '';
  const base = path.resolve(top.trim());
  const head = await git(root, ['rev-parse', '--verify', '-q', 'HEAD']);
  const list = await git(base, ['status', '--porcelain', '-z', '-uall', '--ignored=matching', '--no-renames', '--', ':/', ...OURS.map((n) => `:(top,exclude,glob)**/.kermach/${n}/**`)], root);
  if (list === null) return '';
  const h = crypto.createHash('sha1').update(head || '');
  let left = TRACE_MAX, bytes = BYTES_MAX;
  /** The size and time of a file, or of all files of a folder. @param {string} full @param {string} name @returns {Promise<void>} */
  const trace = async (full, name) => {
    // The whole of .kermach may be one line of git, if the project does not keep it.
    if (OURS_AT.test(name)) return;
    if (left-- <= 0) throw new Error('too many');
    const st = await fs.promises.lstat(full);
    if (!st.isDirectory()) { h.update(`${name}|${st.size}|${st.mtimeMs}\n`); return; }
    if (path.basename(full) === 'node_modules') {
      h.update(`${name}|${st.mtimeMs}\n`);
      for (const f of ['.modules.yaml', '.package-lock.json', '.yarn-state.yml']) try { h.update(`${f}|${(await fs.promises.stat(path.join(full, f))).mtimeMs}\n`); } catch { /* another package manager */ }
      return;
    }
    for (const n of (await fs.promises.readdir(full)).sort()) await trace(path.join(full, n), `${name}/${n}`);
  };
  try {
    for (const row of list.split('\0')) {
      if (!row) continue;
      const code = row.slice(0, 2), name = row.slice(3);
      const full = path.join(base, name);
      h.update(`${code} ${name}\n`);
      if (code === '!!') { await trace(full, name); continue; }
      /** @type {import('fs').Stats} */
      let st;
      try { st = await fs.promises.lstat(full); } catch { continue; /* it was deleted, the code says it */ }
      if (!st.isFile() || (bytes -= st.size) < 0) await trace(full, name);
      else h.update(await fs.promises.readFile(full));
    }
  } catch { return ''; }
  return h.digest('hex');
}

/** The command has passed on these files: a job on credits checks its own copy, where nobody else is at work. @param {string} dataDir @param {string} project @param {string} id @param {string} line @param {string} print of the files after the run */
const passed = (dataDir, project, id, line, print) => !!print && (board.oneCard(project, id) || {}).check_run === line && patch(dataDir, project, id, (r) => ({ ...r, last: { line, print, st: 'passed', code: 0, out: '', at: board.stamp() } }));

// ── One check ──

/** Loaded with the first check. @param {string} root */
const needTrust = (root) => require('../../dist/main/run-trust').need(root);

/** @param {import('./check-allow.js').Verdict} v @param {string} lang @returns {Outcome} */
function waiting(v, lang) {
  const key = /** @type {keyof typeof TEXT} */ (v.st === 'changed' && !v.line ? 'gone' : v.st);
  const text = say(key, lang, { line: short(v.line), was: short(v.was || ''), what: v.what || '' });
  return { st: 'wait', why: 'consent', text, head: say('waits', lang, { why: text, at: board.stamp() }) };
}

/**
 * The answer about the work on this card: by the command, or by its last answer if the files are the same. The red ones are
 * counted here; what becomes of the card is for the caller. near: which cards are at work beside this one in the same folder.
 * @param {{ dataDir: string, project: string, card: Card & { words?: boolean }, root?: string, launched?: number, lang?: string, now?: () => Card, near?: () => string[], signal?: AbortSignal,
 *   onRun?: (line: string) => void, onStart?: () => void, onWait?: (what: 'turn' | 'load') => void }} o root: where the files are, if in a copy of the project; now: the card as it is on the disk by then
 * onStart: the wait is over and the command starts.
 * Throws if the command would go but its folder is not trusted (isUntrusted): nothing is written about the card then.
 * @returns {Promise<Outcome>}
 */
async function settle(o) {
  const { dataDir, project, card, root = project, launched = 0, lang = '' } = o;
  await returned(dataDir, project, card);
  // close may have accepted it a moment ago.
  if (card.status === 'готово' && accepted(read(dataDir, project, true).cards[card.id], card)) return { st: 'green', by: 'kept', line: card.check_run, head: '', same: true };
  const v = verdictOf(dataDir, project, card, root);
  if (v.st === 'none') return { st: 'green', by: 'none', line: '', head: '', same: false };
  if (v.st === 'ok') await needTrust(root);
  const { open } = read(dataDir, project, true).cards[card.id] || {};
  unaccept(dataDir, project, card.id);
  await sure(dataDir, project);
  // Perhaps no window has seen this card yet: from now on its "done" is for us to judge.
  if (open === undefined) patch(dataDir, project, card.id, (r) => ({ open: card.words ? '' : card.check_run, ...r }));
  const absent = v.st === 'new' && !!v.later;
  if (v.st !== 'ok' && !absent) return waiting(v, lang);
  let at = board.stamp();
  const copy = projectKey.same(root, project) ? {} : { root };
  if (absent) show(dataDir, project, card.id, { st: 'failed', why: 'noFile', line: v.line, code: -1, out: '', at, ...copy });
  let code = -1, out = '', same = false, head = say('noFile', lang, { at });
  /** @type {'' | 'timeout' | 'noFile'} */
  let why = 'noFile';
  if (!absent) {
    const print = await printOf(root);
    const { last, near } = read(dataDir, project, true).cards[card.id] || {};
    // After the neighbour the command is run once more, whatever the files are.
    same = !!(print && last && !near && last.print === print && last.line === v.line);
    /** @type {{ st: string, code: number, out: string, at: string }} */
    let r;
    if (same && last) r = last;
    else {
      if (o.onRun) o.onRun(v.line);
      const now = () => checkAllow.verdict(dataDir, project, o.now ? o.now() : card, root);
      const got = await checkRun.run({
        cmd: v.line, cwd: root, heavy: !!card.check_heavy, flag: path.join(project, checkRun.LOAD_FLAG), signal: o.signal, onWait: o.onWait,
        // It may have waited for hours: the line and the consent are looked at again.
        may: () => {
          const w = now();
          if (w.st !== 'ok' || w.line !== v.line) return 'moved';
          at = board.stamp();
          if (o.onStart) o.onStart();
          return '';
        },
      });
      if (got.untrusted) throw got.untrusted;
      if (got.st === 'notStarted') {
        if (got.why === 'stopped') return { st: 'stopped' };
        if (got.why === 'refused') { const w = now(); return w.st === 'ok' || w.st === 'none' ? { st: 'stopped' } : waiting(w, lang); }
        show(dataDir, project, card.id, { st: 'start', why: startWhy(got.why), line: v.line, code: got.code, out: tail(got.out, OUT_KEEP), at, ...copy });
        const text = say(startWhy(got.why), lang, { line: short(v.line) });
        return { st: 'wait', why: 'start', text, head: say('waits', lang, { why: text, at }) };
      }
      r = { st: got.st, code: got.code, out: tail(got.out, OUT_KEEP), at };
      // Files that have changed meanwhile, by a hand or by the check itself: what the answer is about is not known.
      const keep = got.st !== 'timeout' && print && print === await printOf(root);
      patch(dataDir, project, card.id, ({ last: _l, ...rest }) => (keep ? { ...rest, last: { line: v.line, print, st: /** @type {'passed'} */ (r.st), code: r.code, out: r.st === 'passed' ? '' : r.out, at: r.at } } : rest));
      show(dataDir, project, card.id, { st: /** @type {Shown['st']} */ (r.st), why: '', line: v.line, code: r.code, out: r.st === 'passed' ? tail(r.out, OUT_PASSED) : r.out, at: r.at, ...copy });
    }
    // The same answer for the same files: what is shown stays, unless there is nothing of it.
    const had = same ? shownOf(dataDir, project, card.id) : undefined;
    if (same && !(had && had.line === v.line && had.st === r.st)) show(dataDir, project, card.id, { st: /** @type {Shown['st']} */ (r.st), why: '', line: v.line, code: r.code, out: r.out, at: r.at, ...copy });
    if (r.st === 'passed') return { st: 'green', by: 'program', line: v.line, head: say('passed', lang, { at: r.at }), same };
    ({ code, out } = r);
    why = r.st === 'timeout' ? 'timeout' : '';
    head = r.st === 'timeout' ? say('timeout', lang, { n: checkRun.LIMIT_MS / 60000, at: r.at }) : say('failed', lang, { code, at: r.at });
  }
  const had = read(dataDir, project, true).cards[card.id] || {};
  // A new launch of the agent counts from the beginning.
  const mine = !launched || had.since === launched ? had : {};
  const ids = !mine.near && o.near ? o.near() : [];
  // The window may have closed before the card was returned: one "done" is counted once.
  const done = card.status === 'готово';
  const told = done && mine.red === markOf(card);
  const n = (mine.fails || 0) + (ids.length || told ? 0 : 1);
  patch(dataDir, project, card.id, ({ near: _n, red: _r, ...r }) => ({
    ...r, ...(launched ? { since: launched } : {}), fails: n, ...(ids.length ? { near: done ? markOf(card) : '+' } : done ? { red: markOf(card) } : {}),
  }));
  return { st: 'red', why, line: v.line, code, out, head, n, last: n >= TRIES && !ids.length, same, near: ids };
}

/** Why it is red. @param {Extract<Outcome, { st: 'red' }>} r @param {string} lang */
const whatOf = (r, lang) => (r.why === 'noFile' ? say('absent', lang) : r.why === 'timeout' ? say('late', lang, { n: checkRun.LIMIT_MS / 60000 }) : say('code', lang, { code: r.code }));

/** What the agent reads of a red check; it says "stop" after the last one. @param {Extract<Outcome, { st: 'red' }>} r @param {string} lang */
function redText(r, lang) {
  const vars = { what: whatOf(r, lang), n: r.n, max: TRIES, line: short(r.line), ids: r.near.join(', ') };
  const text = r.last ? `${say('limit', lang, vars)}. ${say('toPerson', lang)}` : say(r.near.length ? 'near' : 'red', lang, vars);
  return r.same ? `${text} ${say('same', lang)}` : text;
}

/**
 * kermach roadmap close: ok, or what to print and the status the card gets. The window may be closed, so what it must know of
 * a card given to the person is kept here too (stop). keep: the report of the agent goes into the card though it is not done, since the agent
 * stops here, and after the consent of the person or "Repeat" the window goes on without it. closed: the person has closed the card, and this time stays.
 * @param {{ dataDir: string, project: string, root: string, card: Card, launched: number, lang: string, print: (s: string) => void }} o
 * @returns {Promise<{ ok: true, note: string, head: string, by: string, closed?: string } | { ok: false, text: string, head: string, status: string, keep?: boolean }>}
 */
async function close(o) {
  const { dataDir, project, card, lang } = o;
  /** The word of the person is above the command, whether it came before the check or while it went on. @returns {{ ok: true, note: string, head: string, by: string, closed: string } | null} */
  const decided = () => {
    const c = board.oneCard(project, card.id);
    return c && byPerson(dataDir, project, c) ? { ok: true, note: say('decided', lang, { id: card.id }), head: '', by: 'person', closed: c.closed } : null;
  };
  await returned(dataDir, project, board.oneCard(project, card.id));
  const before = decided();
  if (before) return before;
  const copy = projectKey.same(o.root, project) ? '' : o.root;
  // The check asks it too, but what was accepted in the copy must not be lost before that.
  if (copy && verdictOf(dataDir, project, card, copy).st === 'ok') await needTrust(copy);
  if (copy) { unaccept(dataDir, copy, card.id); await sure(dataDir, copy); }
  const near = () => (!copy ? nearOf(require('./accept.js').recsOf(project, dataDir), card.id, (id) => board.oneCard(project, id)) : []);
  const r = await settle({
    dataDir, project, root: o.root, card: { ...card, status: 'в работе' }, launched: o.launched, lang, near,
    now: () => board.oneCard(project, card.id) || card,
    onRun: (line) => o.print(say('running', lang, { id: card.id, n: checkRun.LIMIT_MS / 60000, line: short(line) })),
    onWait: (what) => o.print(say(what, lang, { flag: checkRun.LOAD_FLAG })),
  });
  if (r.st === 'green') return { ok: true, note: r.line ? say('good', lang, { line: short(r.line) }) : say('none', lang), head: r.head, by: r.by };
  const after = decided();
  if (after) return after;
  const no = say('notClosed', lang, { id: card.id });
  // A card that was done all the time: what was accepted is not true any more.
  if (r.st !== 'stopped') for (const p of copy ? [project, copy] : [project]) { unaccept(dataDir, p, card.id, true); notDone(dataDir, p, [card.id], true); }
  if (r.st === 'stopped') return { ok: false, text: `${no}${say('lost', lang, { line: short(card.check_run) })}`, head: '', status: '' };
  if (r.st === 'red') {
    const out = r.out ? `\n${say('output', lang)}\n${r.out}` : '';
    if (r.last) stopped(dataDir, project, card.id, question(r, lang), 'red');
    return { ok: false, text: `${no}${redText(r, lang)}${out}`, head: r.head, status: r.last ? 'ждёт ответа' : card.status === 'готово' ? 'в работе' : '', keep: r.last };
  }
  stopped(dataDir, project, card.id, question(r, lang), r.why, copy);
  return { ok: false, text: `${no}${r.text}. ${say('toPerson', lang)}`, head: r.head, status: 'ждёт ответа', keep: true };
}
/** Close gives the card to the person, and the red checks are counted anew. @param {string} dataDir @param {string} project @param {string} id @param {string} text @param {string} by @param {string} [root] the copy of the project it was called in */
const stopped = (dataDir, project, id, text, by, root = '') => {
  patch(dataDir, project, id, ({ consent: _c, root: _r, ...r }) => ({
    ...r, fails: 0, mine: true, stop: { at: Date.now(), text, by }, ...(by === 'consent' ? { consent: true, ...(root ? { root } : {}) } : {}),
  }));
  if (by !== 'consent') asked(dataDir, project, id);
};

/** What the person is asked. @param {Extract<Outcome, { st: 'red' | 'wait' }>} r @param {string} lang @param {'limit' | 'noAgent' | 'noTab'} [why] */
function question(r, lang, why = 'limit') {
  if (r.st === 'wait') return say(r.why === 'start' ? 'askStart' : r.why === 'copy' ? 'askCopy' : 'askConsent', lang, { why: r.text });
  const out = r.out ? `${say('output', lang)} ${tail(r.out, 200).replace(/\s+/g, ' ')}` : '';
  return say('askRed', lang, { why: say(why, lang, { n: TRIES, what: whatOf(r, lang), line: short(r.line) }), out }).trim();
}

/** Whether the folder is a copy of the project (a work tree of the same repository). Throws if one of them is not trusted: that is not "no". @param {string} project @param {string} dir */
async function isCopy(project, dir) {
  const [a, b] = await Promise.all([project, dir].map((d) => git(d, ['rev-parse', '--path-format=absolute', '--git-common-dir'])));
  return !!a && !!b && projectKey.same(a.trim(), b.trim());
}

module.exports = { change, held, coming, loose, away, damage, byPerson, any, look, sure, accept, accepted, okOf: checkPast.okOf, nearOf, markOf, keyOf, hereOf, letGo, waitsPress, waitsFor, verdictOf, closedHere, letJudge, isHere, finishedHere, mayJudge, tabHere, settle, close, passed, printOf, isCopy, question, startWhy, redText, whatOf, say, tail, patch, read, shownOf, asked, repeatable, ran, jobStarts };
