// @ts-check
'use strict';
/**
 * The check of the whole project at the end of a phase: the command check_all of the passport. It goes when all cards of a
 * phase are done and no agent is at work, and until it has passed the phase is not given to acceptance. Two places ask here:
 * the window (check-phase-watch.js) and kermach roadmap accept, which works with the window closed too.
 * The command came with the board, so it needs the consent of the person (check-allow.js, under the name of the passport).
 * Results lie with those of the cards (check-close.js); check_result in the file of the phase is a copy for reading.
 */
const path = require('path');
const board = require('./board.js');
const checkAllow = require('./check-allow.js');
const rule = require('./check-close.js');
const checkRun = require('./check-run.js');
const projectKey = require('./project-key.js');
const { isUntrusted } = require('../../dist/main/find-program');

/** The name of the command for check-allow.js, and of the form in the window. */
const ID = 'passport';
const OUT_KEEP = 3000;
/** The results that say something of the files; the others say that there was no check. */
const DONE = ['passed', 'failed', 'timeout'];

/**
 * @typedef {import('./check-close.js').PhaseRec} PhaseRec
 * @typedef {{ st: 'passed' | 'failed' | 'timeout', line: string, code: number, out: string, at: string }
 *   | { st: 'start', line: string, why: string, at: string } | { st: 'ask', v: import('./check-allow.js').Verdict } | { st: 'due', line: string }} View
 * How the check of a phase stands. start: the command did not start; ask: the person has not approved it; due: it is still to be made.
 * @typedef {{ st: 'none' } | { st: 'ask', v: import('./check-allow.js').Verdict, ids: string[] } | { st: 'busy', ids: string[] } | { st: 'blind' } | { st: 'stopped' }
 *   | { st: 'passed' | 'failed' | 'timeout' | 'start', ids: string[], view: View, same: boolean }} Outcome
 */

/** ru, uk, en, de; {name} are substitutions. */
const TEXT = {
  // The first words of a refusal; {why} is one of the reasons below.
  early: ['Фазу {id} принимать рано: {why}.', 'Фазу {id} приймати рано: {why}.', 'It is too early to accept phase {id}: {why}.', 'Phase {id} kann noch nicht abgenommen werden: {why}.'],
  red: [
    'общая проверка проекта не прошла ({what}), команда: {line}', 'загальна перевірка проєкту не пройшла ({what}), команда: {line}',
    'the check of the whole project failed ({what}), the command: {line}', 'die Prüfung des ganzen Projekts ist gescheitert ({what}), der Befehl: {line}'],
  busy: [
    'общей проверки проекта ещё не было, она начнётся, когда остановятся агенты: {ids}', 'загальної перевірки проєкту ще не було, вона почнеться, коли зупиняться агенти: {ids}',
    'the whole project has not been checked yet, the check starts when these agents stop: {ids}', 'das ganze Projekt wurde noch nicht geprüft, die Prüfung beginnt, wenn diese Agenten anhalten: {ids}'],
  due: ['общей проверки проекта ещё не было', 'загальної перевірки проєкту ще не було', 'the whole project has not been checked yet', 'das ganze Projekt wurde noch nicht geprüft'],
  start: ['общая проверка проекта не запустилась, {why}', 'загальна перевірка проєкту не запустилася, {why}', 'the check of the whole project did not start, {why}', 'die Prüfung des ganzen Projekts startete nicht, {why}'],
  ask: ['общей проверки проекта ещё не было, {why}', 'загальної перевірки проєкту ще не було, {why}', 'the whole project has not been checked yet, {why}', 'das ganze Projekt wurde noch nicht geprüft, {why}'],
  gone: [
    'её команду убрали из паспорта, была: {was}', 'її команду прибрали з паспорта, була: {was}',
    'its command was taken out of the passport, it was: {was}', 'ihr Befehl wurde aus dem Projektsteckbrief entfernt, er war: {was}'],
  other: [
    'её команду в паспорте изменили, было: {was}, стало: {line}', 'її команду в паспорті змінили, було: {was}, стало: {line}',
    'its command in the passport was changed, before: {was}, now: {line}', 'ihr Befehl im Projektsteckbrief wurde geändert, vorher: {was}, jetzt: {line}'],
  // What to do about it.
  mend: [
    'Исправьте причину сами или заведите в этой фазе карту-исправление. Потом снова выполните kermach roadmap accept {id}: проверка пойдёт заново.',
    'Виправте причину самі або заведіть у цій фазі картку-виправлення. Потім знову виконайте kermach roadmap accept {id}: перевірка піде заново.',
    'Remove the cause yourself or add a card for it to this phase. Then run kermach roadmap accept {id} again: the check will be made anew.',
    'Beheben Sie die Ursache selbst oder legen Sie dafür eine Karte in dieser Phase an. Führen Sie dann kermach roadmap accept {id} erneut aus: Die Prüfung läuft von Neuem.'],
  approve: [
    'Попросите человека открыть паспорт проекта в окне «Роадмап», прочитать команду общей проверки и утвердить её.', 'Попросіть людину відкрити паспорт проєкту у вікні «Роадмап», прочитати команду загальної перевірки й затвердити її.',
    'Ask the person to open the project passport in the "Roadmap" window, read the command of the check and approve it.', 'Bitten Sie den Menschen, den Projektsteckbrief im Fenster „Roadmap“ zu öffnen, den Prüfbefehl zu lesen und freizugeben.'],
  // There is nothing to approve in a command the program never runs.
  rewrite: [
    'Такую команду утвердить нельзя: перепишите ключ check_all в паспорте проекта. Нужна одна команда: без знаков, которые соединяют команды или подставляют значения, без слов в фигурных скобках, с парными кавычками. Несколько проверок соберите в один скрипт, например в package.json. Новую команду утвердит человек, в окне паспорта.',
    'Таку команду затвердити не можна: перепишіть ключ check_all у паспорті проєкту. Потрібна одна команда: без знаків, які з’єднують команди або підставляють значення, без слів у фігурних дужках, з парними лапками. Кілька перевірок зберіть в один скрипт, наприклад у package.json. Нову команду затвердить людина, у вікні паспорта.',
    'Such a command cannot be approved: write the key check_all of the project passport anew. It must be one command: no signs that join commands or put values in, no words in braces, quotes in pairs. Put several checks into one script, for example in package.json. The person approves the new command, in the passport window.',
    'Einen solchen Befehl kann niemand genehmigen: Schreiben Sie den Schlüssel check_all im Projektsteckbrief neu. Es muss ein einzelner Befehl sein: ohne Zeichen, die Befehle verbinden oder Werte einsetzen, ohne Wörter in geschweiften Klammern, mit paarigen Anführungszeichen. Fassen Sie mehrere Prüfungen in einem Skript zusammen, zum Beispiel in package.json. Den neuen Befehl genehmigt der Mensch im Fenster des Steckbriefs.'],
  wait: [
    'Дождитесь их и выполните kermach roadmap accept {id} ещё раз.', 'Дочекайтеся їх і виконайте kermach roadmap accept {id} ще раз.',
    'Wait for them and run kermach roadmap accept {id} again.', 'Warten Sie auf sie und führen Sie kermach roadmap accept {id} erneut aus.'],
  judge: [
    'Карты {ids} ещё не смотрел агент-проверяющий. Его запускает окно проекта: если оно закрыто, откройте его. Дождитесь ответа проверяющего и выполните kermach roadmap accept {id} ещё раз.',
    'Картки {ids} ще не дивився перевіряльник. Його запускає вікно проєкту: якщо воно закрите, відкрийте його. Дочекайтеся відповіді перевіряльника і виконайте kermach roadmap accept {id} ще раз.',
    'The checker agent has not looked at these cards yet: {ids}. The window of the project starts it: if the window is closed, open it. Wait for the answer of the checker and run kermach roadmap accept {id} again.',
    'Diese Karten hat der Prüfer noch nicht angesehen: {ids}. Ihn startet das Projektfenster: Ist es geschlossen, öffnen Sie es. Warten Sie die Antwort des Prüfers ab und führen Sie kermach roadmap accept {id} erneut aus.'],
  blind: [
    'Программа не ответила, работают ли сейчас агенты, поэтому проверка не начиналась. Подождите минуту и выполните kermach roadmap accept {id} ещё раз.',
    'Програма не відповіла, чи працюють зараз агенти, тому перевірка не починалася. Зачекайте хвилину і виконайте kermach roadmap accept {id} ще раз.',
    'The program did not answer whether agents are at work now, so the check was not started. Wait a minute and run kermach roadmap accept {id} again.',
    'Das Programm hat nicht geantwortet, ob gerade Agenten arbeiten, daher wurde die Prüfung nicht gestartet. Warten Sie eine Minute und führen Sie kermach roadmap accept {id} erneut aus.'],
  without: [
    'Принять фазу без проверки может только человек. Если он так решил: kermach roadmap accept {id} --without-check.', 'Прийняти фазу без перевірки може тільки людина. Якщо вона так вирішила: kermach roadmap accept {id} --without-check.',
    'Only a person may accept the phase without the check. If they have decided so: kermach roadmap accept {id} --without-check.', 'Nur ein Mensch darf die Phase ohne Prüfung abnehmen. Hat er so entschieden: kermach roadmap accept {id} --without-check.'],
  same: [
    'Файлы с прошлой проверки не менялись, поэтому ответ прежний, команда второй раз не запускалась. Если причина не в файлах, проверить ещё раз может человек: кнопка у фазы в окне «Роадмап».',
    'Файли з минулої перевірки не змінювалися, тому відповідь та сама, команда вдруге не запускалася. Якщо причина не у файлах, перевірити ще раз може людина: кнопка у фази у вікні «Роадмап».',
    'The files have not changed since the last check, so the answer is the same and the command was not run again. If the cause is not in the files, a person can check once more: the button of the phase in the "Roadmap" window.',
    'Die Dateien sind seit der letzten Prüfung unverändert, daher gilt die gleiche Antwort, der Befehl lief nicht noch einmal. Liegt die Ursache nicht in den Dateien, kann ein Mensch erneut prüfen lassen: mit der Schaltfläche der Phase im Fenster „Roadmap“.'],
  // In the facts of acceptance.
  good: ['Общая проверка проекта прошла {at}: {line}', 'Загальна перевірка проєкту пройшла {at}: {line}', 'The check of the whole project passed {at}: {line}', 'Die Prüfung des ganzen Projekts ist bestanden, {at}: {line}'],
  not: [
    'Общая проверка проекта не пройдена: {why}. Скажи это человеку первой строкой.', 'Загальну перевірку проєкту не пройдено: {why}. Скажи це людині першим рядком.',
    'The check of the whole project has not passed: {why}. Tell the person this in the first line.', 'Die Prüfung des ganzen Projekts ist nicht bestanden: {why}. Sag das dem Menschen in der ersten Zeile.'],
  skipped: ['принято без общей проверки — {at}', 'прийнято без загальної перевірки — {at}', 'accepted without the check of the project — {at}', 'ohne Prüfung des Projekts abgenommen — {at}'],
  running: [
    'проверяю весь проект, это может занять до {n} мин, дождитесь ответа: {line}', 'перевіряю весь проєкт, це може тривати до {n} хв, дочекайтеся відповіді: {line}',
    'checking the whole project, it may take up to {n} min, wait for the answer: {line}', 'prüfe das ganze Projekt, das kann bis zu {n} Min. dauern, warten Sie die Antwort ab: {line}'],
  // To the main session.
  tellGood: [
    '[Роадмап] {ids}: все карты готовы, общая проверка проекта прошла. Можно предложить человеку приёмку', '[Роадмап] {ids}: усі картки готові, загальна перевірка проєкту пройшла. Можна запропонувати людині приймання',
    '[Roadmap] {ids}: all cards are done, the check of the whole project has passed. You may offer the person the acceptance', '[Roadmap] {ids}: alle Karten sind fertig, die Prüfung des ganzen Projekts ist bestanden. Sie können dem Menschen die Abnahme anbieten'],
  tell: ['[Роадмап] {ids}: все карты готовы, но {why}. {todo}', '[Роадмап] {ids}: усі картки готові, але {why}. {todo}', '[Roadmap] {ids}: all cards are done, but {why}. {todo}', '[Roadmap] {ids}: alle Karten sind fertig, aber {why}. {todo}'],
  // To the person, if there is no main session.
  human: [
    '{ids}: все карты готовы, но {why}. Откройте фазу в окне «Роадмап»', '{ids}: усі картки готові, але {why}. Відкрийте фазу у вікні «Роадмап»',
    '{ids}: all cards are done, but {why}. Open the phase in the "Roadmap" window', '{ids}: alle Karten sind fertig, aber {why}. Öffnen Sie die Phase im Fenster „Roadmap“'],
  humanAsk: [
    '{ids}: все карты готовы, но {why}. Откройте паспорт проекта в окне «Роадмап», прочитайте команду и утвердите её', '{ids}: усі картки готові, але {why}. Відкрийте паспорт проєкту у вікні «Роадмап», прочитайте команду й затвердьте її',
    '{ids}: all cards are done, but {why}. Open the project passport in the "Roadmap" window, read the command and approve it', '{ids}: alle Karten sind fertig, aber {why}. Öffnen Sie den Projektsteckbrief im Fenster „Roadmap“, lesen Sie den Befehl und genehmigen Sie ihn'],
  humanBad: [
    '{ids}: все карты готовы, но {why}. Перепишите ключ check_all в паспорте проекта, утвердить такую команду нельзя', '{ids}: усі картки готові, але {why}. Перепишіть ключ check_all у паспорті проєкту, затвердити таку команду не можна',
    '{ids}: all cards are done, but {why}. Write the key check_all of the project passport anew, such a command cannot be approved', '{ids}: alle Karten sind fertig, aber {why}. Schreiben Sie den Schlüssel check_all im Projektsteckbrief neu, ein solcher Befehl kann nicht genehmigt werden'],
  humanGood: ['{ids}: все карты готовы, общая проверка проекта прошла', '{ids}: усі картки готові, загальна перевірка проєкту пройшла', '{ids}: all cards are done, the check of the whole project has passed', '{ids}: alle Karten sind fertig, die Prüfung des ganzen Projekts ist bestanden'],
};
/** @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, string | number>} [vars] */
const say = (key, lang, vars = {}) => TEXT[key][Math.max(0, board.LANGS.indexOf(lang))].replace(/\{(\w+)\}/g, (m, n) => (Object.hasOwn(vars, n) ? String(vars[n]) : m));
const short = (/** @type {string} */ s) => (s.length > 120 ? `${s.slice(0, 119)}…` : s || '—');

// ── What is to be checked ──

/** The command of the passport as a card of check-allow.js. @param {string} project */
const cardOf = (project) => ({ id: ID, check_run: board.checkAll(project) });

/** A card on credits works in a copy of the project: it is in nobody's way. @param {string} project @returns {Set<string>} */
function onCredits(project) {
  /** The last job of each card. @type {Map<string, any>} */
  const last = new Map();
  try {
    for (const j of require('../credits/main').read(project)) if (!j.error && j.head.card && !((last.get(j.head.card) || {}).num > j.num)) last.set(j.head.card, j);
  } catch { /* there are no jobs */ }
  return new Set([...last].filter(([, j]) => j.head.status === 'в очереди' || j.head.status === 'идёт').map(([id]) => id));
}

/** The checker agent may still return a card that is "done": it is at work, or has not begun yet. @param {any} rec the launch record of the card */
function ungraded(rec) {
  if (!rec || rec.gone) return false;
  const st = rec.grade && rec.grade.st;
  // wait: it starts only when the person says so.
  return st !== 'done' && st !== 'wait' && !(rec.solo && st === 'stop');
}

/** @param {string[]} ids */
const inOrder = (ids) => ids.sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));

/**
 * Who is at work in the folder of the project: cards in work, and agents that have written "done" and still go on in their tabs;
 * judged: the cards that wait only for their checker agent, which the window of the project starts.
 * @param {any} b @param {string} project @param {Record<string, any>} recs the launch records @param {any[]} tabs @returns {{ work: string[], judged: string[] }}
 */
function whoOf(b, project, recs, tabs) {
  /** @type {Set<string>} */
  const out = new Set();
  const working = b.cards.filter((/** @type {any} */ c) => c.status === 'в работе');
  const live = tabs.filter((t) => t && t.alive !== false && t.state === 'working' && t.kind !== 'shell');
  const judged = board.cardStart(project).check ? b.cards.filter((/** @type {any} */ c) => c.status === 'готово' && ungraded(recs[c.id])) : [];
  if (!working.length && !live.length && !judged.length) return { work: [], judged: [] };
  const credits = onCredits(project);
  const apart = (/** @type {string} */ id) => credits.has(id) || !!(recs[id] && recs[id].copy);
  for (const c of working) if (!apart(c.id)) out.add(c.id);
  for (const t of live) {
    // The record of a card made by the main session names its tab: that one is not an agent of a card.
    const own = Object.keys(recs).filter((id) => recs[id].sid === t.sid && !recs[id].solo);
    const named = /^(t\d{1,6})(?:\s|$)/.exec(String(t.ownTitle || ''));
    const id = own.length ? own.find((x) => !apart(x)) : named && !apart(named[1]) ? named[1] : '';
    if (id) out.add(id);
  }
  return { work: inOrder([...out]), judged: inOrder(judged.map((/** @type {any} */ c) => c.id).filter((/** @type {string} */ id) => !out.has(id))) };
}
/** All of them: the check waits for each. @param {any} b @param {string} project @param {Record<string, any>} recs @param {any[]} tabs @returns {string[]} */
const busyOf = (b, project, recs, tabs) => { const who = whoOf(b, project, recs, tabs); return inOrder([...who.work, ...who.judged]); };

/** @param {any} b @param {any} f */
const cardsOf = (b, f) => { const own = new Set(f.cards); return b.cards.filter((/** @type {any} */ c) => own.has(c.id)); };
/** All cards of a phase that is not accepted yet are done. @param {any} b @param {any} f @param {(c: any) => boolean} held a "done" whose own command has not passed yet */
function over(b, f, held) {
  if (f.status === 'готова' || !f.cards.length) return false;
  const cards = cardsOf(b, f);
  return cards.length === f.cards.length && cards.every((/** @type {any} */ c) => c.status === 'готово' && !held(c));
}
/** What a result is about: the command and which "done" of which cards. @param {any} b @param {any} f @param {string} line */
const keyOf = (b, f, line) => `${line}|${cardsOf(b, f).map((/** @type {any} */ c) => `${c.id}:${c.closed || '-'}`).join(',')}`;
/**
 * main: the main folder, if the project is a copy of it (a work tree). The board and the files are those of the copy;
 * the consent given in the main folder holds there too, and so does its command, if the passport of the copy names none.
 * card: the command; home: the folder under whose name the person is asked about it.
 * @param {string} dataDir @param {string} project @param {string} [main] @returns {{ v: import('./check-allow.js').Verdict, card: { id: string, check_run: string }, home: string }}
 */
function standOf(dataDir, project, main = '') {
  const own = cardOf(project);
  const card = main && !own.check_run ? cardOf(main) : own;
  const v = checkAllow.verdict(dataDir, project, card);
  if (!main || (v.st !== 'new' && v.st !== 'none')) return { v, card, home: project };
  const there = checkAllow.verdict(dataDir, main, card, project);
  return v.st === 'none' || (there.st === 'ok' && projectKey.linked(project)) ? { v: there, card, home: main } : { v, card, home: project };
}
/** @param {string} dataDir @param {string} project @param {string} [main] */
const verdictOf = (dataDir, project, main) => standOf(dataDir, project, main).v;

/** The person approves the command he sees in the passport. It has no launch of its own to be kept from, so it is kept from now on. @param {string} dataDir @param {string} project @param {string} main @param {{ line: string, pattern: string, at: string }} o */
function approve(dataDir, project, main, o) {
  const { card, home } = standOf(dataDir, project, main);
  checkAllow.approve(dataDir, home, card, o, project);
  checkAllow.remember(dataDir, home, [card]);
}
/** The person takes the consent back, the one of the main folder too: it would hold in the copy. @param {string} dataDir @param {string} project @param {string} main */
function forget(dataDir, project, main) {
  const { card } = standOf(dataDir, project, main);
  checkAllow.forget(dataDir, project, card);
  if (main && checkAllow.verdict(dataDir, main, card, project).st === 'ok') checkAllow.forget(dataDir, main, card, project);
}

/**
 * How the check stands of a phase whose cards are all done; null: there is nothing to check (no command, the phase is not over or is accepted).
 * @param {string} dataDir @param {string} project @param {any} b @param {any} f @param {(c: any) => boolean} held @param {import('./check-allow.js').Verdict} [known] the verdict on the command, if it was asked for already @returns {View | null}
 */
function viewOf(dataDir, project, b, f, held, known) {
  if ((known && known.st === 'none') || !over(b, f, held)) return null;
  const v = known || verdictOf(dataDir, project);
  if (v.st === 'none') return null;
  const r = (rule.read(dataDir, project).phases || {})[f.id];
  if (r && r.key === keyOf(b, f, v.line)) {
    if (r.st === 'start') return { st: 'start', line: v.line, why: r.why || '', at: r.at };
    if (DONE.includes(r.st)) return { st: /** @type {'passed'} */ (r.st), line: v.line, code: r.code || 0, out: r.out || '', at: r.at };
  }
  return v.st === 'ok' ? { st: 'due', line: v.line } : { st: 'ask', v };
}

/**
 * The check of such a phase starts by itself: every card of it was finished on this computer, or a person here has let it run. Else it waits for the person.
 * null: it is not known yet.
 * @param {string} dataDir @param {string} project @param {any} b @param {any} f @param {string} line @param {(id: string) => boolean | null} tabHere the tab of the agent of the card is alive @returns {boolean | null}
 */
function starts(dataDir, project, b, f, line, tabHere) {
  if (((rule.read(dataDir, project).phases || {})[f.id] || {}).go === keyOf(b, f, line)) return true;
  /** @type {boolean | null} */
  let out = true;
  for (const c of cardsOf(b, f)) {
    if (rule.finishedHere(dataDir, project, c)) continue;
    const one = tabHere(c.id);
    if (one === false) return false;
    if (one === null) out = null;
  }
  return out;
}
/** A person lets the check run for these phases. @param {string} dataDir @param {string} project @param {any} b @param {any[]} phases @param {string} line */
const letRun = (dataDir, project, b, phases, line) => change(dataDir, project, (all) => Object.fromEntries(phases.map((f) => [f.id, { ...(all[f.id] || { key: '', st: 'wait', at: board.stamp() }), go: keyOf(b, f, line) }])));

/** The records of phases, on a file read anew; null removes one. @param {string} dataDir @param {string} project @param {(phases: Record<string, PhaseRec>) => Record<string, PhaseRec | null>} fn @param {import('./check-close.js').Whole} [whole] */
function change(dataDir, project, fn, whole) {
  try {
    rule.change(dataDir, project, (s) => {
      const phases = { ...s.phases };
      for (const [id, r] of Object.entries(fn(phases))) if (r) phases[id] = r; else delete phases[id];
      s.phases = phases;
      if (whole) s.whole = { ...s.whole, ...whole };
      return {};
    });
  } catch { /* the store goes on from memory */ }
}

/**
 * Looks at the board: a phase that is over gets a record, so that its acceptance without a check is seen later; a phase with an open card
 * loses it, since its next end is another one. The answer: which phases were accepted now without a check that passed, by the word given here.
 * @param {string} dataDir @param {string} project @param {any} b @param {(c: any) => boolean} held @param {string} line @returns {string[]}
 */
function mark(dataDir, project, b, held, line) {
  const phases = rule.read(dataDir, project).phases || {};
  /** @type {Record<string, PhaseRec | null>} */
  const ch = {};
  /** @type {string[]} */
  const without = [];
  for (const f of b.phases) {
    const r = phases[f.id];
    if (f.status === 'готова') {
      if (!r) continue;
      ch[f.id] = null;
      // Only the word given here is written: the phase may have been accepted elsewhere, and other people have its file too.
      if ((r.st !== 'passed' || r.key !== keyOf(b, f, line)) && r.skip === keyOf(b, f, '')) without.push(f.id);
    } else if (!over(b, f, held)) { if (r) ch[f.id] = null; } else if (!r) ch[f.id] = { key: '', st: 'wait', at: board.stamp() };
  }
  if (Object.keys(ch).length) change(dataDir, project, () => ch);
  return without;
}

/** The person has decided to accept the phase without the check, and no card of it was reopened since. @param {string} dataDir @param {string} project @param {any} b @param {any} f */
const isSkipped = (dataDir, project, b, f) => ((rule.read(dataDir, project).phases || {})[f.id] || {}).skip === keyOf(b, f, '');
/** @param {string} dataDir @param {string} project @param {any} b @param {any} f */
const skip = (dataDir, project, b, f) => change(dataDir, project, (phases) => ({ [f.id]: { ...(phases[f.id] || { key: '', st: 'wait', at: board.stamp() }), skip: keyOf(b, f, '') } }));

// ── One check ──

/**
 * Makes the check if a phase waits for it. One run answers for all phases that are over by then: the command is about the whole project.
 * So a phase that has passed earlier and is not accepted yet gets the new answer too.
 * starts: whether the check of a phase that is over may start by itself, null: nobody knows, so it waits; without it somebody here has asked for it.
 * again: the phase whose red check is to be made once more; the same files give the same answer without a run, unless the person wants one (force).
 * busy: who is at work; null: nobody knows, so the check waits as if somebody were. met: an agent has been seen at work since the start of the command. main: the main folder of a copy, for its consent and its load flag.
 * @param {{ dataDir: string, project: string, main?: string, read: () => any, held: (c: any) => boolean, busy: (b: any) => string[] | null | Promise<string[] | null>, again?: string, force?: boolean, starts?: (b: any, f: any, line: string) => Promise<boolean | null>, met?: () => boolean, signal?: AbortSignal,
 *   onRun?: (line: string) => void, onWait?: (what: 'turn' | 'load') => void, log?: (m: string) => void }} o
 * @returns {Promise<Outcome>} none: no phase waits for it; stopped: it was called off, or the board has changed meanwhile; ids: the phases for which the answer is news
 */
async function settle(o) {
  const { dataDir, project } = o;
  const recOf = (/** @type {string} */ id) => (rule.read(dataDir, project, true).phases || {})[id];
  const was = o.again ? JSON.stringify(recOf(o.again)) : '';
  /** What is to be done at this moment. @returns {Promise<Extract<Outcome, { st: 'none' | 'ask' | 'busy' | 'blind' | 'stopped' }> | { st: 'go', line: string, due: { id: string, key: string }[] }>} */
  const look = async () => {
    const b = await o.read();
    // It is looked at again: the server of the project may have fallen silent.
    if (b && !b.exists) return { st: 'stopped' };
    if (!b || b.errors.some((/** @type {any} */ e) => e.file === board.DIR)) return { st: 'none' };
    const v = verdictOf(dataDir, project, o.main);
    if (v.st === 'none') return { st: 'none' };
    const due = b.phases.filter((/** @type {any} */ f) => over(b, f, o.held)).map((/** @type {any} */ f) => ({ id: f.id, key: keyOf(b, f, v.line) })).filter((/** @type {any} */ x) => {
      const r = recOf(x.id);
      // Another process may have made the check while this one waited.
      return !r || r.key !== x.key || (x.id === o.again && r.st !== 'passed' && JSON.stringify(r) === was);
    });
    if (!due.length) return { st: 'none' };
    if (v.st !== 'ok') return { st: 'ask', v, ids: due.map((/** @type {any} */ x) => x.id) };
    // One run answers for all of them, so one that may start is enough.
    if (o.starts && !due.some((/** @type {any} */ x) => x.id === o.again)) {
      const may = [];
      for (const x of due) may.push(await o.starts(b, b.phases.find((/** @type {any} */ f) => f.id === x.id), v.line));
      if (!may.includes(true)) return { st: may.includes(null) ? 'blind' : 'none' };
    }
    const ids = await o.busy(b);
    if (!ids) return { st: 'blind' };
    return ids.length ? { st: 'busy', ids } : { st: 'go', line: v.line, due };
  };
  let at = await look();
  if (at.st !== 'go') return at;
  const { line } = at;
  await require('../../dist/main/run-trust').need(project);
  /** A command taken out of the passport later is seen by this, also if no agent was ever launched. */
  const keep = () => {
    const home = [project, o.main || ''].find((d) => d && cardOf(d).check_run === line);
    if (home) try { checkAllow.remember(dataDir, home, [{ id: ID, check_run: line }]); } catch (e) { if (o.log) o.log(`команда общей проверки не запомнена: ${/** @type {any} */ (e).message}`); }
  };
  let print = await rule.printOf(project);
  /** The last answer, if it was about the same files. */
  const known = () => { const { last } = rule.read(dataDir, project, true).whole || {}; return print && last && !o.force && last.print === print && last.line === line ? last : null; };
  /** Writes down what the command has said, for all phases it is about. @param {import('./check-run.js').Result | null} got null: the last answer holds @param {{ st: string, code: number, out: string, at: string, why?: string }} [r] @returns {Promise<Outcome>} */
  const put = async (got, r = { st: '', code: 0, out: '', at: '' }) => {
    if (got) {
      if (got.why === 'stopped') return { st: 'stopped' };
      if (got.st === 'notStarted') r = { st: 'start', code: got.code, out: '', at: board.stamp(), why: rule.startWhy(got.why) };
      else {
        // Files an agent has changed meanwhile: a red answer may be about its half of the work, a green one says nothing of it.
        const still = !!print && print === await rule.printOf(project);
        if (!still) {
          const ids = await o.busy(await o.read());
          if (!ids) return { st: 'blind' };
          if (ids.length || (o.met && o.met())) return ids.length ? { st: 'busy', ids } : { st: 'stopped' };
        }
        r = { st: got.st, code: got.code, out: got.st === 'passed' ? '' : rule.tail(got.out, OUT_KEEP), at: board.stamp() };
        if (still && got.st !== 'timeout') change(dataDir, project, () => ({}), { last: { line, print, ...r } });
      }
    }
    const b = await o.read();
    const due = at.st === 'go' ? at.due : [];
    /** @type {{ id: string, key: string }[]} */
    const ends = b.phases.filter((/** @type {any} */ f) => over(b, f, o.held)).map((/** @type {any} */ f) => ({ id: f.id, key: keyOf(b, f, line) }));
    // A phase whose card was taken back into work meanwhile waits for its next end.
    const mine = ends.filter((x) => due.some((y) => y.id === x.id && y.key === x.key));
    if (!mine.length) return { st: 'stopped' };
    // The phases that were checked earlier; a command that was not run now says nothing of them.
    const also = !got || !DONE.includes(r.st) ? [] : ends.filter((x) => !mine.includes(x) && (recOf(x.id) || {}).key === x.key);
    const turned = also.filter((x) => (recOf(x.id) || {}).st !== r.st);
    const ids = ends.filter((x) => mine.includes(x) || turned.includes(x)).map((x) => x.id);
    change(dataDir, project, (phases) => Object.fromEntries([...mine, ...also].map((x) => [x.id, { ...((phases[x.id] || {}).skip ? { skip: phases[x.id].skip } : {}), key: x.key, st: r.st, code: r.code, out: r.out, at: r.at, ...(r.why ? { why: r.why } : {}) }])));
    const lang = board.boardLang(project);
    const head = r.st === 'passed' ? rule.say('passed', lang, { at: r.at }) : r.st === 'failed' ? rule.say('failed', lang, { code: r.code, at: r.at })
      : r.st === 'timeout' ? rule.say('timeout', lang, { n: checkRun.LIMIT_MS / 60000, at: r.at }) : rule.say('waits', lang, { why: startWhy(r.why || '', line, lang), at: r.at });
    for (const x of [...mine, ...also]) note(project, x.id, head, o.log);
    const view = /** @type {View} */ (r.st === 'start' ? { st: 'start', line, why: r.why || '', at: r.at } : { st: r.st, line, code: r.code, out: r.out, at: r.at });
    return { st: /** @type {'passed'} */ (r.st), ids, view, same: !got };
  };
  const had = known();
  if (had) { keep(); return put(null, had); }
  /** @type {ReturnType<typeof known>} */
  let now = null;
  /** @type {Promise<Outcome> | null} */
  let end = null;
  const got = await checkRun.run({
    cmd: line, cwd: project, heavy: true, flag: [project, ...(o.main ? [o.main] : [])].map((d) => path.join(d, checkRun.LOAD_FLAG)), signal: o.signal, onWait: o.onWait,
    // It may have waited for hours: the cards, the agents, the line and the consent are looked at again.
    may: async () => {
      print = await rule.printOf(project);
      at = await look();
      if (at.st !== 'go' || at.line !== line) return 'moved';
      now = known();
      if (now) return 'known';
      keep();
      if (o.onRun) o.onRun(line);
      return '';
    },
    // The next one in the queue may be another process that wants the same check: it must find this answer.
    done: (r) => { end = put(r); return end.catch(() => {}); },
  });
  if (got.untrusted) throw got.untrusted;
  if (now) { keep(); return put(null, now); }
  if (got.why === 'refused') return at.st === 'go' ? { st: 'stopped' } : at;
  return end || put(got);
}

/** The copy of the result in the file of the phase. @param {string} project @param {string} id @param {string} head @param {(m: string) => void} [log] */
function note(project, id, head, log) {
  try { board.update(project, id, { check_result: head }); } catch (e) { if (log) log(`${id}: итог общей проверки в файл фазы не записан: ${/** @type {any} */ (e).message}`); }
}

// ── Words ──

/** @param {string} why @param {string} line @param {string} lang */
const startWhy = (why, line, lang) => rule.say(rule.startWhy(why), lang, { line: short(line) });

/** The command is one the program never runs (why): it is not for the consent, also when it has taken the place of an approved one and st is "changed". @param {View} w */
const isBad = (w) => w.st === 'ask' && !!w.v.why;

/** Why a phase is not given to acceptance. @param {View} w @param {string} lang @param {string[]} [busy] who is at work */
function whyOf(w, lang, busy = []) {
  if (w.st === 'failed' || w.st === 'timeout') return say('red', lang, { what: w.st === 'timeout' ? rule.say('late', lang, { n: checkRun.LIMIT_MS / 60000 }) : rule.say('code', lang, { code: w.code }), line: short(w.line) });
  if (w.st === 'start') return say('start', lang, { why: startWhy(w.why, w.line, lang) });
  if (w.st === 'ask') {
    const { v } = w;
    const vars = { line: short(v.line), was: short(v.was || ''), what: v.what || '' };
    return say('ask', lang, { why: v.st === 'changed' ? say(v.line ? 'other' : 'gone', lang, vars) : rule.say(/** @type {'new'} */ (v.st), lang, vars) });
  }
  return busy.length ? say('busy', lang, { ids: busy.join(', ') }) : say('due', lang);
}
/** The end of the output of a red check. @param {View} w @param {string} lang @param {number} max */
const outOf = (w, lang, max) => ((w.st === 'failed' || w.st === 'timeout') && w.out ? `${rule.say('output', lang)}\n${rule.tail(w.out, max)}` : '');

/**
 * The answer of kermach roadmap accept in place of the steps of acceptance.
 * @param {View} w @param {string} id @param {string} lang
 * @param {{ busy: string[], judged: string[], same: boolean, blind: boolean, agent: boolean }} o same: the command was not run again; blind: it is not known who is at work; agent: an agent asks, the way without the check is not for it
 */
function refusal(w, id, lang, { busy, judged, same, blind, agent }) {
  const todo = blind ? [say('blind', lang, { id })] : w.st === 'ask' ? [say(isBad(w) ? 'rewrite' : 'approve', lang)] : w.st !== 'due' ? [say('mend', lang, { id })]
    : [(busy.length || !judged.length) && say('wait', lang, { id }), judged.length && say('judge', lang, { id, ids: judged.join(', ') })];
  return [say('early', lang, { id, why: whyOf(w, lang, busy) }), outOf(w, lang, OUT_KEEP), same && say('same', lang), ...todo, !agent && say('without', lang, { id })].filter(Boolean).join('\n');
}

/** The line in the facts of acceptance. @param {View} w @param {string} lang @param {string[]} [busy] */
const factOf = (w, lang, busy) => (w.st === 'passed' ? say('good', lang, { at: w.at, line: short(w.line) }) : say('not', lang, { why: whyOf(w, lang, busy) }));

/** The message about a result: to the main session, and to the person if there is none. @param {View} w @param {string[]} ids @param {string} lang @returns {{ text: string, human: string }} */
function message(w, ids, lang) {
  const all = ids.join(', '), id = ids[0];
  if (w.st === 'passed') return { text: say('tellGood', lang, { ids: all }), human: say('humanGood', lang, { ids: all }) };
  const why = whyOf(w, lang);
  const out = outOf(w, lang, 600);
  const todo = [w.st === 'ask' ? say(isBad(w) ? 'rewrite' : 'approve', lang) : say('mend', lang, { id }), out].filter(Boolean).join(' ');
  return { text: say('tell', lang, { ids: all, why, todo }).replace(/\s+/g, ' ').trim(), human: say(isBad(w) ? 'humanBad' : w.st === 'ask' ? 'humanAsk' : 'human', lang, { ids: all, why }) };
}

/** What the file of a phase says that was accepted without the check. @param {string} lang */
const skippedHead = (lang) => say('skipped', lang, { at: board.stamp() });

/** How the check of a phase stands, for a command. @param {string} dataDir @param {string} project @param {string} main the main folder, if the project is a copy of it, else '' @param {any} b @param {string} id @returns {View | null} */
function standing(dataDir, project, main, b, id) {
  const f = b.phases.find((/** @type {any} */ x) => x.id === id);
  return f ? viewOf(dataDir, project, b, f, (c) => rule.held(dataDir, project, c), verdictOf(dataDir, project, main)) : null;
}

/**
 * kermach roadmap accept, before its answer: makes the check if it is due or was red, and tells how it stands. Who is at work is known
 * from the board and the launch records, and from the tabs if the daemon runs.
 * @param {{ dataDir: string, project: string, main: string, id: string, without: boolean, tabs: () => Promise<any[] | null>, print: (s: string) => void }} o
 *   main: the main folder, if the project is a copy of it, else ''; tabs: null, if the daemon runs and has not told them
 * @returns {Promise<{ view: View | null, busy: string[], judged: string[], same: boolean, blind: boolean, untrusted: string }>} busy: who is at work; judged: the cards that wait only for their checker agent;
 *   blind: it is not known who is at work, so the check was not made; untrusted: why nothing was started, the folder is not trusted
 */
async function forAccept(o) {
  const { dataDir, project, main, id } = o;
  const held = (/** @type {any} */ c) => rule.held(dataDir, project, c);
  const read = () => board.read(project);
  const lang = board.boardLang(project);
  let who = /** @type {{ work: string[], judged: string[] }} */ ({ work: [], judged: [] });
  let same = false, blind = false, untrusted = '';
  const find = (/** @type {any} */ b) => b.phases.find((/** @type {any} */ x) => x.id === id);
  const now = () => standing(dataDir, project, main, read(), id);
  const first = now();
  if (first && first.st !== 'passed' && o.without) { const b = read(); skip(dataDir, project, b, find(b)); }
  else if (first && first.st !== 'passed') {
    const r = /** @type {Outcome} */ (await settle({
      dataDir, project, main, read, held, again: id,
      busy: async (b) => {
        const tabs = await o.tabs();
        who = whoOf(b, project, require('./accept.js').recsOf(project, dataDir), tabs || []);
        const ids = [...who.work, ...who.judged];
        return tabs || ids.length ? ids : null;
      },
      onRun: (line) => o.print(say('running', lang, { n: checkRun.LIMIT_MS / 60000, line: short(line) })),
      onWait: (what) => o.print(rule.say(what, lang, { flag: checkRun.LOAD_FLAG })),
    }).catch((e) => {
      if (!isUntrusted(e)) throw e;
      untrusted = e.message;
      return { st: 'stopped' };
    }));
    if (r.st !== 'busy') who = { work: [], judged: [] };
    blind = r.st === 'blind';
    same = 'same' in r && r.same;
  }
  return { view: now(), busy: who.work, judged: who.judged, same, blind, untrusted };
}

module.exports = { ID, cardOf, standOf, verdictOf, approve, forget, isBad, busyOf, viewOf, starts, letRun, standing, mark, skip, isSkipped, skippedHead, settle, note, say, whyOf, refusal, factOf, message, forAccept, change };
