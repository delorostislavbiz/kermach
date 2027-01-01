// @ts-check
// kermach credits (t1517): credit jobs directly in the .kermach\credits files, without the Kermach window, like kermach tasks. Called by bin\lib\kermach.js.
// The folder is the first one going up from the current folder that has .kermach; the Roadmap is not needed. The storage is main.js.
'use strict';
const path = require('path');
const fs = require('fs');
const store = require('./main');
const request = require('./request');
const origin = require('./origin.js');
const { cardAgent, autoRun, agent } = require('./caller.js');
const { isUntrusted } = require('../../dist/main/find-program');

const HELP = `kermach credits — задания на кредитах API: файлы .kermach\\credits\\cN.md, одно задание на файл. Окно Kermach и «Роадмап» не нужны.
Папка проекта — первая от текущей папки вверх, где есть .kermach. Чужие проекты команда не видит.

  kermach credits list [--all]         задания в очереди и идущие: номер, вид, модель, состояние, цена, название;
                                       --all — вместе с законченными (прошло, не прошло)
  kermach credits add "Что сделать" [--text "подробно"] [--kind агент|запрос] [--model имя] [--effort низкое|среднее|высокое]
                      [--batch] [--files a.js,b.js] [--check "команда проверки"] [--allow "команда"]…
                                       --batch — «запрос» пакетом (Batch API): вдвое дешевле, ответ в течение суток
                                       новое задание. Печатает номер, вид и путь к файлу.
                                       Вид без --kind предлагает программа: тексты и переводы — запрос (один запрос к модели),
                                       остальное — агент (работа по шагам в копии проекта). --kind — выбор человека.
                                       Модель по умолчанию: запрос — haiku, агент — sonnet (проба t1516).
                                       --allow можно повторять: одна команда — один флаг. В разрешённые программа сама кладёт
                                       --check и kermach credits done
  kermach credits done c3 --result "итог" [--failed] [--cost 0.42]
                                       итог задания: прошло (--failed — не прошло), текст итога, цена в долларах
  kermach credits show c3              задание целиком: поля и текст
  kermach credits edit c3 [--kind …] [--model …] [--effort …] [--title …] [--files …] [--check …] [--allow "команда"]…
                                       поправить поля; --allow заменяет список разрешённых команд целиком; пустое значение ("") очищает поле
  kermach credits run c3               запустить задание вида «агент»: копия проекта (своя ветка), урезанный агент на кредитах,
                                       команды — только из разрешённых (остальные отклоняются). Потом программа сама запускает
                                       «Как проверить» и пишет итог: прошло, «не прошло: причина» (например, нужно разрешение X) или
                                       «не проверено: причина». Проверка идёт не дольше 10 минут, на компьютере — по одной.
                                       Команда проверки из карты «Роадмапа» идёт только с согласия человека: его дают в окне карты,
                                       без него агент не запускается. Журнал — cN.log рядом
  kermach credits run c3 [--wait]      задание вида «запрос»: один запрос к модели ключом «Кредиты API», без агента и инструментов;
                                       текст задания и файлы из --files — в запрос. Ответ — файл cN.answer.md рядом с заданием,
                                       цена — в журнале расходов. Пакетом: run отправляет пакет; --wait — ждать ответ здесь
  kermach credits run                  очередь: задания «в очереди» по одному сверху вниз, пока не кончатся. Перед каждым —
                                       флаг СТОП-НАГРУЗКА.txt в корне проекта: есть — очередь встаёт.
                                       Сами идут только задания, которые поставил человек на этом компьютере. Пришло с папкой
                                       или поставил агент — задание ждёт, пока человек запустит его по номеру
  Из вкладки агента карты и из прогона автоматизации run, topup, retry и redo отказывают с кодом 5
  kermach credits topup [--days 5] [--reserve 5]
                                       «Добрать остаток» сейчас: в последние N дней (--days, по умолчанию 5) перед тем, как сгорит
                                       ближайшее начисление, задания очереди идут по одному, пока его остаток выше запаса
                                       (--reserve, по умолчанию $5). Без флагов — числа из настроек. Флаг нагрузки — стоп
  kermach credits grants               начисления: сумма, с какого дня, когда сгорает, потрачено и остаток по журналу расходов;
                                       тратится сначала то, что сгорает раньше. Ниже — следующее, которое предлагает программа
  kermach credits grants add 200 2026-12-02 [--from 2026-10-29]
                                       новое начисление: сумма в долларах и дата, когда сгорает (--from — дата начисления,
                                       по умолчанию сегодня). grants add --next — добавить то, что предлагает программа
  kermach credits grants remove 2026-12-02
                                       убрать начисление по дате, когда сгорает
  kermach credits fetch [c3]           забрать готовые ответы пакетов (всех отправленных или одного задания)
  kermach credits diff c3 [--stat]    правки копии задания против проекта (--stat — только файлы и строки)
  kermach credits accept c3            «Принять»: перенести правки копии в проект и удалить копию (только у «прошло»)
  kermach credits reject c3            «Отклонить»: удалить копию вместе с правками
  kermach credits retry c3             «Разрешить и повторить»: команды из «нужно разрешение» — в разрешённые, запуск заново в той же копии
  kermach credits redo c3 "замечания"  «Доработать»: замечания к готовому заданию — агенту в тот же разговор, в той же копии.
                                       Замечания, итог и цена дописываются в задание блоком «## Доработка N». Без текста —
                                       запустить доработку, замечания которой уже записаны (так её запускает панель)
  kermach credits --help              эта справка

Панель «Кредиты» в окне проекта: те же задания, кнопки и флажок «Добрать остаток» (он же запускает задания сам, пока окно проекта открыто).`;

/** @param {string} msg @param {number} code @returns {never} */
function die(msg, code) {
  process.stderr.write(`kermach: ${msg}\n`);
  process.exit(code);
}

/** Command flags to fields; allow may be repeated. @param {string[]} rest @param {string[]} allowed @param {string[]} [bools] */
function flags(rest, allowed, bools = []) {
  /** @type {Record<string, string>} */
  const o = {};
  /** @type {string[]} */
  const allow = [];
  let hasAllow = false;
  /** @type {string[]} */
  const pos = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!/^--\S+$/.test(a)) { pos.push(a); continue; }
    const k = a.slice(2);
    if (bools.includes(k)) { o[k] = 'да'; continue; }
    if (!allowed.includes(k)) die(`не понял аргумент ${a}. Справка — kermach credits --help`, 1);
    if (i + 1 >= rest.length) die(`${a}: нужно значение. Справка — kermach credits --help`, 1);
    if (k === 'allow') { hasAllow = true; if (rest[i + 1].trim()) allow.push(rest[i + 1]); i++; continue; }
    o[k] = rest[++i];
  }
  return { o, pos, allow: hasAllow ? allow : undefined };
}

/** The project folder: going up from the current one to the first that has .kermach. @returns {string} */
function project() {
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    try { if (fs.statSync(path.join(d, '.kermach')).isDirectory()) return d; } catch { /* not here, so go up */ }
    if (path.dirname(d) === d) return '';
  }
}

/** A list row: c3 agent sonnet queued Title. @param {import('./main').Job} j */
function line(j) {
  if (j.error) return `${j.id} ! файл не читается: ${j.error}`;
  const h = j.head;
  const bits = [j.id, h.kind || '?', h.model || '—', h.status || '?'];
  if (h.cost) bits.push(`$${h.cost}`);
  bits.push(h.title || '(без названия)');
  if (h.result) bits.push(`— ${h.result}`);
  return bits.join(' ');
}

/** An amount: $1.25. @param {number} n */
const usd = (n) => `$${(Math.round(n * 100) / 100).toFixed(2).replace('.', ',')}`;

/**
 * One queue job: a "request" job is request.ask (as a batch, only send), an "agent" job is store.run. An error is returned as a string, and the queue goes on.
 * @param {string} dir @param {import('./main').Job} j @param {string} dataDir
 */
async function runOne(dir, j, dataDir) {
  const out = (/** @type {string} */ t) => { process.stdout.write(t); };
  process.stdout.write(`\n▸ ${j.id} ${j.head.kind} · ${j.head.title}\n`);
  try {
    const r = j.head.kind === 'запрос' ? await request.ask(store, dir, j.id, { dataDir, wait: false, out }) : await store.run(dir, j.id, { dataDir, out });
    process.stdout.write(`\n${r.id}: ${r.result}${r.cost ? ` · по заданию $${r.cost}` : ''}\n`);
    return r.status;
  } catch (e) {
    // The folder is not trusted: the job stays in the queue.
    if (isUntrusted(e)) throw e;
    const m = e instanceof Error ? e.message : String(e);
    // The job already runs in another process (the "request" lock, t1574): that process maintains its header, so we leave it alone.
    if (/** @type {any} */ (e).code === 'BUSY') { process.stdout.write(`\n${j.id}: не запустилось — ${m}\n`); return 'не прошло'; }
    // The job did not start, so it is marked as failed. If the file cannot be written, the queue still will not take it again (tried in queue, t1574).
    try { store.patchHead(j.file, { status: 'не прошло', result: `не прошло: ${m.replace(/[\r\n]+/g, ' ').slice(0, 300)}`, pid: '', pid_at: '', closed: store.stamp() }); } catch (we) {
      process.stdout.write(`\n${j.id}: итог «не прошло» в файл задания не записан (${we instanceof Error ? we.message : we}) — очередь его пропускает\n`);
    }
    process.stdout.write(`\n${j.id}: не запустилось — ${m}\n`);
    return 'не прошло';
  }
}

/**
 * The queue goes one job at a time from top to bottom. What needs the answer about the folder does not hold the jobs that start no agent: they go
 * past the agents that may not start, and beside the agent of this queue while it waits. Agents left for that reason: code 5 at the end. topup is the "Use up the remainder" mode: before each job store.plan decides by the remaining credit grants.
 * @param {string} dir @param {{ topup?: { days: number, reserve: number } }} o
 */
async function queue(dir, o) {
  const dataDir = require('../../daemon/protocol').DATA_DIR;
  let ran = 0;
  // t1574 (no. 11): each job runs at most once per pass. If the job file cannot be written, the job would stay queued,
  // and the queue would take it again and again without end (for an agent job, with a new project copy on every round).
  /** @type {Set<string>} */
  const tried = new Set();
  // Only what the person has queued on this computer starts by itself. A job that came with the folder, or that an agent has queued, waits.
  const mine = (/** @type {import('./main').Job} */ j) => origin.queued(dir, dataDir, j);
  const waits = (/** @type {import('./main').Job} */ j) => !!origin.waitsFor(dir, dataDir, j);
  /** The agent of this queue is at work or waits. */
  let own = false;
  // t1675: the pid of a crashed runner could have been given to a foreign program, so we compare by start time (pid_at), not by the pid alone.
  const runs = (/** @type {import('./main').Job} */ j) => (j.head.pid === String(process.pid) ? own : !!j.head.pid && store.running(j.head));
  /** Why an agent was not started. @type {Error | null} */
  let refused = null;
  const look = async () => {
    const jobs = store.read(dir).filter((j) => !tried.has(j.id) || j.head.status === 'идёт');
    const no = jobs.some((j) => !j.error && j.head.status === 'в очереди' && j.head.kind === 'агент' && mine(j)) ? await store.runTrust().refused(dir) : null;
    const q = { jobs, mine, waits, runs, shut: no ? no.message : '' };
    const flag = store.loadFlag(dir);
    const p = o.topup ? store.plan({ ...q, nearest: store.balanceNow(dataDir).nearest, days: o.topup.days, reserve: o.topup.reserve, flag }) : null;
    const n = store.next(q);
    return { jobs, no, flag, p, n, job: p ? (p.act === 'run' ? p.job : undefined) : flag ? undefined : n.job };
  };
  /** @param {import('./main').Job} j */
  const go = async (j) => {
    tried.add(j.id);
    try { await runOne(dir, j, dataDir); ran++; } catch (e) {
      if (!isUntrusted(e)) throw e;
      refused = /** @type {Error} */ (e);
    }
  };
  /** An agent; while its work waits for the answer about the folder, the jobs that start no agent have their turn. @param {import('./main').Job} j */
  const goAgent = async (j) => {
    own = true;
    const turn = go(j).finally(() => { own = false; });
    turn.catch(() => {}); // it is awaited below
    while (own) {
      /** @type {NodeJS.Timeout | undefined} */
      let step;
      await Promise.race([turn, new Promise((ok) => { step = setTimeout(ok, Number(process.env.KERMACH_LOAD_POLL_MS) || 5000); })]);
      clearTimeout(step);
      if (!own || !store.read(dir).some((x) => x.id === j.id && !x.error && waits(x))) continue;
      const { job } = await look();
      if (job && job.head.kind !== 'агент') await go(job);
    }
    await turn;
  };
  for (;;) {
    const { jobs, no, flag, p, n, job } = await look();
    if (p) {
      if (!job) {
        process.stdout.write(`«Добрать остаток»: ${p.reason}. Запущено заданий: ${ran}\n`);
        if (refused || (no && p.held && p.held.length)) throw refused || no;
        return;
      }
      process.stdout.write(`«Добрать остаток»: ${p.reason}\n`);
    } else {
      if (n.going) die(`${n.going.id} уже идёт (процесс ${n.going.head.pid}) — очередь идёт по одному`, 3);
      if (flag) { process.stdout.write(`Флаг нагрузки ${store.LOAD_FLAG} — очередь встала. Запущено заданий: ${ran}\n`); return; }
      const inQueue = jobs.filter((x) => !x.error && x.head.status === 'в очереди');
      if (!job) {
        if (ran && (refused || n.held.length)) process.stdout.write(`Запущено заданий: ${ran}\n`);
        if (refused || (no && n.held.length)) throw refused || no;
        if (n.held.length) die(`${n.why} — очередь идёт по одному`, 3);
        for (const x of inQueue) process.stdout.write(`${x.id} не запускаю: оно пришло с папкой проекта, его поставил агент, или файл изменился. Посмотрите его (kermach credits show ${x.id}) и запустите сами: kermach credits run ${x.id}\n`);
        process.stdout.write(`${ran || inQueue.length ? 'Очередь кончилась' : 'Заданий в очереди нет'}. Запущено заданий: ${ran}\n`);
        return;
      }
    }
    await (job.head.kind === 'агент' ? goAgent(job) : go(job));
  }
}

/** kermach credits grants […]. @param {string[]} rest */
function grantsCmd(rest) {
  const dataDir = require('../../daemon/protocol').DATA_DIR;
  const sub = rest[0] && !rest[0].startsWith('--') ? rest[0] : 'list';
  const args = sub === 'list' ? rest : rest.slice(1);
  if (sub === 'add') {
    const { o, pos } = flags(args, ['from'], ['next']);
    const g = o.next ? store.suggestGrant(dataDir) : null;
    if (g && pos.length) die('credits grants add --next: сумма и дата не нужны — программа берёт их сама', 1);
    if (!g && pos.length !== 2) die('credits grants add: нужны сумма и дата, когда сгорает, например kermach credits grants add 200 2026-12-02', 1);
    const r = store.addGrant(dataDir, g || { amount: pos[0], expires: pos[1], from: o.from });
    process.stdout.write(`добавлено начисление ${usd(r.amount)}: с ${r.from}, сгорает ${r.expires}\n`);
  } else if (sub === 'remove') {
    const { pos } = flags(args, []);
    if (pos.length !== 1) die('credits grants remove: нужна дата, когда сгорает, например kermach credits grants remove 2026-12-02', 1);
    store.removeGrant(dataDir, pos[0]);
    process.stdout.write(`начисление, которое сгорает ${pos[0]}, убрано\n`);
  } else if (sub === 'list') {
    const { pos } = flags(args, []);
    if (pos.length) die(`credits grants: не понял «${pos[0]}». Есть grants, grants add, grants remove`, 1);
    const b = store.balanceNow(dataDir);
    const lines = b.grants.map((g) => `${g.from} → ${g.expires}  ${usd(g.amount)}  потрачено ${usd(g.spent)}  остаток ${usd(g.left)}${g.burned ? '  (сгорело)' : ''}`);
    process.stdout.write(lines.length ? `${lines.join('\n')}\n` : 'Начислений нет. Добавить — kermach credits grants add 200 2026-12-02\n');
    if (b.nearest) process.stdout.write(`ближайшее: остаток ${usd(b.nearest.left)}, сгорает ${b.nearest.expires} — через ${b.nearest.days} дн.\n`);
    if (b.uncovered > 0) process.stdout.write(`вне начислений потрачено ${usd(b.uncovered)} (ходы, когда живых начислений не было или они кончились)\n`);
    const s = store.suggestGrant(dataDir);
    process.stdout.write(`следующее предлагаю: ${usd(s.amount)} с ${s.from}, сгорает ${s.expires} — kermach credits grants add --next\n`);
  } else die(`нет такой команды: credits grants ${sub}. Есть grants, grants add, grants remove`, 1);
}

/** @param {string[]} argv */
async function main(argv) {
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help' || argv[1] === '--help') { process.stdout.write(`${HELP}\n`); return; }
  const CMDS = ['list', 'add', 'done', 'show', 'edit', 'run', 'fetch', 'diff', 'accept', 'reject', 'retry', 'redo', 'topup', 'grants'];
  if (!CMDS.includes(cmd)) die(`нет такой команды: credits ${cmd}. Есть ${CMDS.join(', ')}. Справка — kermach credits --help`, 1);
  // As in kermach batch: an agent does not spend money itself, refused before any reading of the project and the key.
  if (['run', 'topup', 'retry', 'redo'].includes(cmd)) {
    const who = autoRun() ? 'прогон автоматизации (KERMACH_AUTOMATION)' : cardAgent() ? 'агент карты (вкладка с KERMACH_CARD)' : '';
    if (who) die(`credits ${cmd}: нет доступа — команду вызвал ${who}. Задания на кредитах запускает человек или главная сессия`, 5);
  }
  const dir = project();
  if (!dir) die(`проекта нет: ни в ${process.cwd()}, ни выше нет папки .kermach. Задания ведутся в папке проекта Kermach; для нового проекта создайте в его папке пустую папку .kermach`, 3);
  const rest = argv.slice(1);
  const ref = (/** @type {string[]} */ pos) => {
    if (pos.length !== 1 || !/^c\d{1,6}$/.test(pos[0])) die(`credits ${cmd}: нужен один номер задания, например kermach credits ${cmd} c3. Справка — kermach credits --help`, 1);
    return pos[0];
  };
  try {
    if (cmd === 'grants') { grantsCmd(rest); return; }
    if (cmd === 'run' && !rest.length) { await queue(dir, {}); return; }
    if (cmd === 'topup') {
      const { o, pos } = flags(rest, ['days', 'reserve']);
      if (pos.length) die(`credits topup: лишнее «${pos[0]}». Справка — kermach credits --help`, 1);
      const st = store.settings(dir, require('../../daemon/protocol').DATA_DIR);
      const num = (/** @type {string|undefined} */ v, /** @type {number} */ d, /** @type {string} */ k) => {
        if (v === undefined) return d;
        const n = Number(String(v).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0) die(`credits topup --${k}: нужно число не меньше нуля`, 1);
        return n;
      };
      await queue(dir, { topup: { days: num(o.days, st.days, 'days'), reserve: num(o.reserve, st.reserve, 'reserve') } });
      return;
    }
    if (cmd === 'add') {
      const { o, pos, allow } = flags(rest, ['text', 'kind', 'model', 'effort', 'files', 'check', 'allow'], ['batch']);
      if (pos.length !== 1 || !pos[0].trim()) die('credits add: нужно, что сделать, в кавычках, например kermach credits add "Перевести README на английский"', 1);
      const id = store.add(dir, { title: pos[0], body: o.text || '', kind: o.kind, model: o.model, effort: o.effort, batch: !!o.batch, files: o.files, check: o.check, allow: allow || [] });
      const j = store.get(dir, id);
      if (!agent()) {
        try { origin.send(dir, require('../../daemon/protocol').DATA_DIR, j); } catch (e) { process.stderr.write(`kermach: ${id}: запись о задании не сохранена, очередь его не запустит: ${e instanceof Error ? e.message : e}\n`); }
      }
      process.stdout.write(`${id} ${j.head.kind}${j.head.batch === 'да' ? ' пакетом' : ''} (вид выбрал${j.head.kind_by === 'человек' ? ' человек' : 'а программа'}) ${j.file}\n`);
    } else if (cmd === 'list') {
      const { o, pos } = flags(rest, [], ['all']);
      if (pos.length) die(`credits list: лишнее «${pos[0]}». Справка — kermach credits --help`, 1);
      const all = store.read(dir);
      const shown = o.all ? all : all.filter((j) => j.error || !['прошло', 'не прошло'].includes(j.head.status));
      process.stdout.write(shown.length ? `${shown.map(line).join('\n')}\n` : `${all.length ? 'Заданий в очереди нет. Законченные — kermach credits list --all' : 'Заданий нет.'}\n`);
    } else if (cmd === 'show') {
      const { pos } = flags(rest, []);
      const j = store.get(dir, ref(pos));
      const out = [`${j.id} ${j.head.title}`, `файл: ${j.file}`];
      for (const [k, v] of Object.entries(j.head)) if (v && !['id', 'title'].includes(k)) out.push(`${k}: ${v}`);
      const body = j.body.replace(/^# [^\n]*\n?/, '').trim();
      if (body) out.push('', body);
      process.stdout.write(`${out.join('\n')}\n`);
    } else if (cmd === 'done') {
      const { o, pos } = flags(rest, ['result', 'cost'], ['failed']);
      const id = ref(pos);
      if (!o.result || !o.result.trim()) die(`credits done: нужен итог, например kermach credits done ${id} --result "проверка прошла"`, 1);
      const dataDir = require('../../daemon/protocol').DATA_DIR;
      let lost = '';
      // It did not run here, so the spending journal does not know it: that it is done is said here, and this is kept.
      if (o.failed || origin.has(dir, dataDir, id)) lost = origin.ran(dir, dataDir, id, { ok: !o.failed, turn: null });
      else {
        const j = store.get(dir, id);
        try { origin.accept(dir, dataDir, j, store.redoLeft(j).spent); } catch (e) { lost = `запись о задании не сохранена: ${e instanceof Error ? e.message : e}`; }
      }
      if (lost) process.stderr.write(`kermach: ${id}: ${lost}\n`);
      /** @type {{ id: string, status: string }} */
      let r;
      try { r = store.done(dir, id, { result: o.result, failed: !!o.failed, cost: o.cost }); } catch (e) { origin.ran(dir, dataDir, id, { ok: false }); throw e; }
      process.stdout.write(`${r.id}: ${r.status}\n`);
    } else if (cmd === 'edit') {
      const { o, pos, allow } = flags(rest, [...store.EDITABLE]);
      const id = ref(pos);
      if (!Object.keys(o).length && !allow) die(`credits edit: что поменять? Например kermach credits edit ${id} --kind запрос. Справка — kermach credits --help`, 1);
      const dataDir = require('../../daemon/protocol').DATA_DIR;
      // What an agent changes, the person has not seen: the job waits.
      const was = store.get(dir, id);
      const same = !agent() && origin.asKept(dir, dataDir, was) && !origin.changed(dir, dataDir, was);
      const ch = store.edit(dir, id, o, allow);
      if (same) origin.renew(dir, dataDir, store.get(dir, id));
      process.stdout.write(ch.length ? `${id}: поменял ${ch.join(', ')}\n` : `${id}: всё уже так, файл не трогал\n`);
    } else if (cmd === 'fetch') {
      // t1519: fetch the batch answers (Batch API) of one job or of all sent ones.
      const { pos } = flags(rest, []);
      const dataDir = require('../../daemon/protocol').DATA_DIR;
      const rs = pos.length ? [await request.fetchOne(store, dir, ref(pos), { dataDir })] : await request.fetchAll(store, dir, { dataDir });
      process.stdout.write(rs.length ? `${rs.map((r) => `${r.id}: ${r.status} — ${r.result}${r.runCost !== undefined ? ` · $${r.runCost}${r.priced ? '' : ' (цены модели нет в таблице)'}` : ''}`).join('\n')}\n` : 'Отправленных пакетов нет.\n');
    } else if (cmd === 'run' && store.get(dir, ref(flags(rest, [], ['wait']).pos)).head.kind === 'запрос') {
      // t1519: a "request" is one request to the model without an agent; as a batch it is sent or its answer fetched.
      const { o, pos } = flags(rest, [], ['wait']);
      const id = ref(pos);
      const dataDir = require('../../daemon/protocol').DATA_DIR;
      const r = await request.ask(store, dir, id, { dataDir, wait: !!o.wait, out: (/** @type {string} */ s) => { process.stdout.write(s); } });
      if (r.pending) process.stdout.write(`${r.id}: ${r.result}. Забрать — kermach credits fetch ${id} (или run ${id} --wait — ждать здесь)\n`);
      else process.stdout.write(`${r.id}: ${r.result}\nцена запроса: $${r.runCost}${r.priced ? '' : ' (цены модели нет в таблице)'} · всего по заданию $${r.cost} · ${r.model}\nфайл ответа: ${r.answer || '—'}\n`);
      if (r.status === 'не прошло') process.exitCode = 4;
    } else if (cmd === 'run' || cmd === 'retry' || cmd === 'redo') {
      const { pos } = flags(rest, []);
      // redo (t1560): the id and the remarks as one quoted string; without remarks, the rework that is waiting (the panel wrote it).
      const id = ref(cmd === 'redo' ? pos.slice(0, 1) : pos);
      if (cmd === 'redo' && pos.length > 2) die(`credits redo: замечания — одной строкой в кавычках, например kermach credits redo ${id} "сделай кнопку синей"`, 1);
      if (cmd === 'redo') {
        const j = store.get(dir, id);
        // The window has written the job as running with this process: run() waits for the answer about the folder and ends the job itself.
        if (pos.length === 2 || j.head.status !== 'идёт' || j.head.pid !== String(process.pid)) {
          await store.needTrust(dir, j);
          await store.ownCopy(dir, j);
        }
      }
      if (cmd === 'redo' && pos.length === 2) { const a = store.redoAdd(dir, id, pos[1], { dataDir: require('../../daemon/protocol').DATA_DIR }); process.stdout.write(`${id}: замечания записаны — доработка ${a.n}\n`); }
      // The Kermach data folder: the API key (apiKeyHelper) and the spending journal credits\journal.jsonl are the same as for a tab on credits.
      const dataDir = require('../../daemon/protocol').DATA_DIR;
      const opt = { dataDir, out: (/** @type {string} */ s) => { process.stdout.write(s); } };
      const r = cmd === 'retry' ? await store.retry(dir, id, opt) : await store.run(dir, id, cmd === 'redo' ? { ...opt, redo: true } : opt);
      if ('added' in r && /** @type {any} */ (r).added.length) process.stdout.write(`\nразрешил: ${/** @type {any} */ (r).added.join(' ; ')}\n`);
      process.stdout.write(`\n${r.id}: ${r.result}\nцена по заданию: $${r.cost} · копия: ${r.copy}\n`);
      if (r.status === 'прошло') process.stdout.write(`правки — kermach credits diff ${id}; принять — kermach credits accept ${id}; доработать — kermach credits redo ${id} "замечания"; отклонить — kermach credits reject ${id}\n`);
      else if (r.need.length) process.stdout.write(`разрешить и повторить — kermach credits retry ${id}; отклонить — kermach credits reject ${id}\n`);
      if (r.status !== 'прошло') process.exitCode = 4;
    } else if (cmd === 'diff') {
      const { o, pos } = flags(rest, [], ['stat']);
      const r = await store.diff(dir, ref(pos), { stat: !!o.stat });
      if ('patch' in r) process.stdout.write(r.patch || 'правок нет\n');
      else if ('files' in r) process.stdout.write(r.files.length ? `${r.files.map((f) => `${f.binary ? 'двоичный' : `+${f.add} -${f.del}`}\t${f.path}`).join('\n')}\nвсего +${r.add} -${r.del}\n` : 'правок нет\n');
    } else if (cmd === 'accept') {
      const { pos } = flags(rest, []);
      const r = await store.accept(dir, ref(pos), require('../../daemon/protocol').DATA_DIR);
      process.stdout.write(`${r.id}: принято${r.commit ? `, коммит ${r.commit.slice(0, 8)}` : ''}; файлы: ${r.merged.join(', ') || '—'}\n`);
      process.stdout.write(r.removed ? 'копия удалена\n' : `копия не удалена: ${r.removeError}\n`);
    } else if (cmd === 'reject') {
      const { pos } = flags(rest, []);
      const r = await store.reject(dir, ref(pos), require('../../daemon/protocol').DATA_DIR);
      process.stdout.write(`${r.id}: отклонено, копия удалена (${r.removed})${r.branchDeleted ? '' : `; ветка ${r.branch} оставлена`}\n`);
    }
  } catch (e) {
    die(e instanceof Error ? e.message : String(e), isUntrusted(e) ? 5 : 3);
  }
}

module.exports = { main, HELP };
