// The kermach command (t381, named so since t396). It is started by the wrappers in bin/: kermach.cmd (Windows) and kermach (sh: Git Bash, where Claude runs commands, and Mac).
// The old wrappers terminalus and terminalus.cmd are shims until 1.0 (t1307): they call kermach, and agents remember them from conversations before the rename.
// Migration 04 S9: this file was bin/lib/kermach.js. The build bundles it into dist/bin/kermach.cjs (build/pack-scripts.mjs), two folders below
// the app root as before, so the paths made from __dirname and '..', '..' still reach plugins/, daemon/ and package.json. Plugin code,
// dist/main/, daemon/protocol.js and daemon/client.js are loaded from disk at run time; daemon/src/platform.ts and secrets.ts are inlined.
// The script is not in bin/ (t388): the folder is in PATH and .JS is in PATHEXT, so "kermach.js" in cmd would open Windows Script Host.
// The wrappers take the program from KERMACH_NODE (Kermach.exe itself in Node mode, ELECTRON_RUN_AS_NODE=1): the user may have no Node.
// The pipe and the project signature are in the environment of the program's terminal (plugins\browser\cli.js, envFor). Here are only the argument parsing, one request
// and the printing of the answer; the main process checks access. Reading — any tab of the own project's site; acting (t382) — only in tabs handed to the agent.
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { envOf, UNNAMED } from '../../daemon/src/platform.ts';
import { hideSecrets } from '../../daemon/src/secrets.ts';
/** A program variable: KERMACH_<name>, else TERMINALUS_<name> from before t1307 (platform.envOf). */
const ENV = (n: string) => envOf(process.env, n);

/**
 * The channel refusal of daemon/protocol.js (D-012, decision 19 of docs/answers-04-s2.md): a working tree that named no
 * channel. protocol.js itself leaves with its one line and code 1 when require.main lies under daemon/, bin/ or plugins/
 * of the app. This script is dist/bin/kermach.cjs, so until protocol.js learns dist/bin/ the error comes back here, and
 * the command leaves the same way: no `try` of a caller may swallow it and go on. Other errors are not touched.
 */
function refuseUnnamed(e: unknown): void {
  const x = e as { code?: unknown; message?: unknown } | null;
  if (x && x.code === 'channel' && x.message === UNNAMED) {
    process.stderr.write(`${UNNAMED}\n`);
    process.exit(1);
  }
}
/** daemon/protocol.js of this app, from disk (the app's one copy); its channel refusal goes through refuseUnnamed. */
function protocol(): any {
  try {
    return require(path.join(__dirname, '..', '..', 'daemon', 'protocol.js'));
  } catch (e) {
    refuseUnnamed(e);
    throw e;
  }
}
/**
 * The Roadmap plugin data folder for plugins/roadmap/accept.js. Its own dataDirOf loads protocol.js inside a `try` and
 * takes '' on any error: in the old bin/lib/kermach.js the channel refusal ended the process there, from dist/bin/ it
 * would be swallowed and accept/check would go on without the window records. So the CLI passes the folder itself:
 * the same path as dataDirOf, the refusal through refuseUnnamed, any other error '' as there.
 */
function roadmapDataDir(): string {
  try {
    return path.join(protocol().DATA_DIR, 'plugins-data', 'roadmap');
  } catch {
    return '';
  }
}
/** daemon/client.js of this app, from disk; it loads protocol.js, so the same refusal. */
function daemonClient(): any {
  try {
    return require(path.join(__dirname, '..', '..', 'daemon', 'client.js'));
  } catch (e) {
    refuseUnnamed(e);
    throw e;
  }
}

/** Exit codes: 1 — wrong arguments, 2 — no access, 3 — the program, window or tab is unavailable, 4 — the page did not answer, 5 — the tab was not handed to the agent. */
// t2107: the first line of the general help says how an agent creates an automation from a chat.
const AUTO_LINE =
  'Автоматизацию просят создать из чата — сначала прочитайте kermach auto guide: какие вопросы задать человеку и что решить самому.';
const HELP = `kermach browser — встроенный браузер Kermach: агент читает вкладки сайта своего проекта и действует в них.
Работает только в терминале Kermach и только с вкладками окна этого проекта.
Читать можно любую вкладку. Действовать — только во вкладке, которую человек отдал агенту: переключатель «Агенту» на вкладке.
Не отдана — попросите человека включить «Агенту» на нужной вкладке. Или откройте вкладку сами: kermach browser open, если человек это разрешил.

Чтение:

  kermach browser tabs                 вкладки браузера проекта: номер, заголовок, адрес; * — активная
  kermach browser marks                закладки проекта: имя — адрес (адрес админки, сайта); в папке — «Папка / имя»; пустые папки
  kermach browser info   [--tab N]    адрес и заголовок вкладки, идёт ли загрузка
  kermach browser text    [--tab N] [--max ЗНАКОВ]
                                       видимый текст страницы (document.body.innerText), по умолчанию до 20000 знаков,
                                       больше — до 200000; длиннее — обрезается с пометкой «обрезано»
  kermach browser console [--tab N] [--level error|warning|all]
                                       сообщения консоли разработчика с загрузки страницы: console.log, предупреждения,
                                       ошибки, необработанные исключения; последние 200
  kermach browser shot    [--tab N]    снимок видимой части страницы в PNG во временной папке; печатает путь к файлу
  kermach browser shot --full [--tab N]  снимок всей страницы по высоте; до 16000 точек, длиннее — верх страницы и пометка «обрезано».
                                       Прокручивает страницу — только во вкладке «Агенту», как scroll
  kermach browser --help               эта справка
Без --tab — активная вкладка: последняя вкладка браузера, которую открывал человек.
Проверить страницу целиком: kermach browser text, затем kermach browser console --level error.

Действия (только во вкладке с «Агенту»; без --tab — единственная отданная, отданы несколько — укажите --tab N):
  kermach browser snapshot [--tab N]   кнопки, ссылки и поля страницы со ссылками e1, e2… для click и fill
  kermach browser click e3             нажать элемент; вместо e3 можно --css СЕЛЕКТОР
  kermach browser fill e2 ТЕКСТ        заполнить поле (текст с пробелами — в кавычках); у списка select — вариант
  kermach browser keypress КЛАВИША     Enter, Tab, Escape, Backspace, Delete, Space, ArrowUp/Down/Left/Right,
                                       Home, End, PageUp, PageDown или одна буква — в элемент с фокусом
  kermach browser goto АДРЕС           открыть адрес http:// или https://
  kermach browser back | reload        назад | обновить страницу
  kermach browser scroll [up|down] [--px N] | scroll e5
                                       прокрутить страницу (по умолчанию вниз на 600) или до элемента
  kermach browser wait --text ТЕКСТ | --css СЕЛЕКТОР [--ms N]
                                       дождаться текста или элемента, до 10 с (--ms — до 15000); wait --ms N — пауза
  kermach browser eval КОД             выполнить JavaScript на странице; печатает результат (объект — JSON)
  kermach browser upload e5 ПУТЬ       подставить файл в поле выбора файла (input type=file), окно выбора не открывается;
                                       путь — в кавычках. Файл только из папки проекта или снимок kermach browser shot,
                                       до 20 МБ; иначе отказ. Поле скрыто (нет в snapshot) — upload --css "input[type=file]" ПУТЬ
Порядок: snapshot → click или fill по ссылке → snapshot заново. После перехода на новую страницу старые ссылки не действуют.

Закладки проекта (без отметки «Агенту»; окно проекта может быть закрыто, открытое показывает перемену сразу):
  kermach browser marks add ИМЯ АДРЕС [--folder ПАПКА]
                                       добавить закладку в конец; папки нет — создаётся. Адрес уже в закладках — отказ
  kermach browser marks edit ЗАКЛАДКА [--name ИМЯ] [--url АДРЕС]
                                       переименовать закладку или сменить адрес. ЗАКЛАДКА — адрес целиком или имя из marks.
                                       Прежний адрес не теряется: остаётся в закладке, виден в marks, вернуть — edit --url ПРЕЖНИЙ.
                                       Прежних уже 10 — смена адреса даёт отказ: добавьте новую закладку
  kermach browser marks edit --folder ПАПКА --name ИМЯ
                                       переименовать папку
  kermach browser marks move ЗАКЛАДКА --folder ПАПКА | --no-folder [--before ДРУГАЯ]
                                       переложить в папку (нет — создаётся) или вынести из папки; --before — поставить перед другой
  Удалить закладку или папку может только человек: marks delete и подобные дают отказ с кодом 5.

Открыть вкладку самому (только если человек разрешил в проекте: меню «⋯» на панели вкладки браузера → «Агент может сам открывать вкладки»):
  kermach browser open АДРЕС           новая вкладка сайта сразу с «Агенту» и «Все сайты»: действовать можно и на других сайтах.
                                       --any прежних подсказок принимается и ничего не меняет.
                                       Печатает номер вкладки — его в --tab N. Не разрешено — отказ с кодом 5.
  kermach browser close [--tab N]      закрыть вкладку, которую агент открыл сам командой open (в tabs — «открыл агент»).
                                       Без --tab — единственная такая. Вкладку человека закрыть нельзя — отказ с кодом 5.
                                       Закрывайте свои вкладки, когда работа в них кончилась.

Коды выхода: 0 — готово, 1 — не те аргументы, 2 — нет доступа (не терминал Kermach этого проекта),
3 — Kermach не запущен, окно проекта закрыто или вкладок нет, 4 — страница не ответила или действие не удалось,
5 — вкладка не отдана агенту, человек не разрешил kermach browser open или close — вкладка не агента,
    upload — файл не из папки проекта и не снимок shot,
    удалить закладку или папку может только человек.`;

/** kermach diag (t1431): a measurement of the main process, for when the human sees a delay. */
const DIAG_HELP = `kermach diag cpu [секунд] — профиль процессора главного процесса Kermach (по умолчанию 30 с, до 50).
Только в терминале Kermach, окно проекта открыто. Программа не перезапускается; профилировщик работает только на время замера.
Пишет в папку данных программы diag\\cpu-<время>.cpuprofile (открыть: DevTools → Performance) и сводку .txt —
топ функций по своему времени с файлом:строкой. Путь печатает.`;

/** kermach tab (t1052): the terminal tabs of a project window — the orchestrator closes the tabs of agents that have finished. */
const TAB_HELP = `kermach tab — вкладки терминалов окна проекта Kermach. Только в терминале Kermach этого проекта, окно проекта открыто.

  kermach tab list                     вкладки окна: номер (sid), вид, жив ли терминал, заголовок; «агент» — Claude или Codex ещё работает
  kermach tab close НОМЕР [--force]    закрыть вкладку-терминал, как кнопка «Закрыть терминал», без вопроса.
                                       Claude или Codex в ней ещё работает — отказ; с --force — остановить и закрыть
  kermach tab buffer [НОМЕР] [--json]  экран вкладки в окне против текста у демона (t1231): ряды, где они расходятся,
                                       и клетки окна — знак, код, ширина. Без номера — вкладка, где запущена команда
  kermach tab --help                   эта справка
Номер вкладки печатают kermach tab list и kermach roadmap run. Вкладки сайтов и плагинов закрывает человек.

Коды выхода: 0 — готово, 1 — не те аргументы, 2 — не терминал Kermach этого проекта,
3 — Kermach не отвечает или окно проекта закрыто, 4 — отказ: нет такой вкладки, агент ещё работает, вкладка не терминал.`;

function tabArgs(rest: string[]) {
  if (!rest.length || rest.includes('--help') || rest.includes('-h') || rest[0] === 'help') return { help: true };
  if (rest[0] === 'list') {
    if (rest.length > 1) die(`tab list: лишний аргумент ${rest[1]}. Справка — kermach tab --help`, 1);
    return { cmd: 'tab-list' };
  }
  if (rest[0] === 'buffer') {
    const json = rest.includes('--json');
    const pos = rest.slice(1).filter((a) => a !== '--json');
    const bad = pos.find((a) => a.startsWith('--'));
    if (bad) die(`не понял аргумент ${bad}. Справка — kermach tab --help`, 1);
    const sid = pos.length ? pos[0] : String(ENV('TAB_KEY') || '');
    if (pos.length > 1 || !/^[\w.:-]{1,80}$/.test(sid))
      die('tab buffer: нужен один номер вкладки из kermach tab list; без номера — только в терминале Kermach', 1);
    return { cmd: 'tab-buffer', sid, json };
  }
  if (rest[0] !== 'close')
    die(`нет такой команды: tab ${rest[0]}. Есть list, close и buffer, справка — kermach tab --help`, 1);
  const force = rest.includes('--force');
  const pos = rest.slice(1).filter((a) => a !== '--force');
  const bad = pos.find((a) => a.startsWith('--'));
  if (bad) die(`не понял аргумент ${bad}. Справка — kermach tab --help`, 1);
  if (pos.length !== 1 || !/^[\w.:-]{1,80}$/.test(pos[0]))
    die('tab close: нужен один номер вкладки из kermach tab list, например kermach tab close 12', 1);
  return { cmd: 'tab-close', sid: pos[0], force };
}

/**
 * kermach tab list / close (t1052): over the same pipe and with the same signature as kermach browser and roadmap run.
 */
async function tabCmd(t: { cmd: string; sid?: string; force?: boolean }) {
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH')) {
    die(
      'нет доступа: kermach tab работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.',
      2,
    );
  }
  const { json, ...q } = t as any;
  const r = await ask({ v: 1, auth: ENV('BROWSER_AUTH'), ...q });
  if (!r || !r.ok) die(r && r.error ? r.error : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  if (t.cmd === 'tab-buffer') {
    if (json) {
      process.stdout.write(`${JSON.stringify(r, null, 2).replace(CONTROL, '').replace(BIDI, '')}\n`);
      return;
    }
    const out = [
      `вкладка ${r.sid} (${r.kind}${r.state ? `, ${r.state}` : ''}) «${r.title}»: окно ${r.cols}×${r.rows}, буфер ${r.type}, рядов ${r.length}, baseY ${r.baseY}, viewportY ${r.viewportY}, курсор ${(r.cursor || []).join(',')}`,
      `демон: строк ${r.daemonLines}; экран окна приложен к строке ${r.offset + 1}, совпало рядов ${r.same} из ${r.rows}`,
    ];
    if (r.state === 'working')
      out.push('вкладка работает — расхождение может быть сдвигом по времени между двумя чтениями; повторите');
    if (!r.diff.length) out.push('расхождений нет');
    for (const x of r.diff) {
      out.push('', `ряд ${x.y + 1}:`, `  окно:  |${x.win.replace(/\s+$/, '')}|`, `  демон: |${x.daemon}|`);
      if (x.cells.length)
        out.push(
          `  клетки окна (колонка «знак» код, /wN — ширина): ${x.cells.map((c: any[]) => `${c[0] + 1}«${c[1]}»${c[2]}${c[3] !== 1 ? `/w${c[3]}` : ''}`).join(' ')}`,
        );
    }
    process.stdout.write(`${clean(out.join('\n'))}\n`);
    return;
  }
  if (t.cmd === 'tab-close') {
    process.stdout.write(`${clean(`закрыта: ${r.sid} «${r.title}»`)}\n`);
    return;
  }
  const l = Array.isArray(r.tabs) ? r.tabs : [];
  const out = l.map(
    (x: any) =>
      `${x.sid}\t${x.kind}\t${x.page ? 'страница' : x.alive ? (x.agent ? 'агент' : 'жив') : 'вышел'}${x.hidden ? ', скрыта' : ''}\t${x.title}`,
  );
  process.stdout.write(`${clean(out.length ? out.join('\n') : 'вкладок нет')}\n`);
}

/** The Roadmap board (t684, t804): the program hands out the number, not the agent — two agents at once cannot take the same number. */
const ROADMAP_HELP = `kermach roadmap — доска «Роадмапа» проекта: завести карту или запись с номером от программы, найти старые записи по тексту ошибки.
Доска — папка .kermach\\roadmap в папке проекта; ищется от текущей папки вверх. Окно Kermach для этого не нужно.

  kermach roadmap new t "Заголовок" [--phase fN] [--files a,b] [--text "что сделать"] [--why "зачем"] [--check "как проверить"]
                                 [--check-run "команда"] [--check-by кто] [--check-heavy] [--bug-phase fM --bug-by кто]
                                 [--priority важность] [--priority-why "причина"]
                                 [--complexity сложность --complexity-why "причина"] [--goal c1,c3]
                                       новая карта: без --phase — во «Входящие»; печатает номер и путь файла.
                                       --why — поле «Зачем», --check — «Как проверить»: проверку пишите сюда, а не в --text.
                                       Карта в фазе без --check — замечание в выводе: волна фазы не стартует, пока поле пусто.
                                       --check-run — команда проверки одной строкой; --check-by — кто решает, что работа верна:
                                       программа, проверяющий или человек, после тире — причина; --check-heavy — проверка
                                       нагружает компьютер. Команду прогоняет агент карты, сама программа её пока не запускает.
                                       Карта на кредитах — исключение: там программа запускает команду сама, после агента,
                                       если в команде нет знаков &, ;, <, >, %, ^, $, обратной кавычки и вертикальной черты
                                       --priority — высокая, обычная или низкая; --complexity — простая или сложная;
                                       --priority-why и --complexity-why — причина одной строкой. --complexity без
                                       --complexity-why и неверное слово — отказ, код 1
                                       --goal — номера условий действующей цели, которые карта придвигает, через запятую.
                                       Условия, которого в цели нет, или действующей цели нет — отказ, код 1
                                       --bug-phase и --bug-by — карта чинит уже принятое: в какой фазе ошибка была принята
                                       и кто нашёл: человек, живой прогон или ревью. Фаза не ясна — только --bug-by.
                                       Неверное значение, фаза, которой нет на доске, --bug-phase без --bug-by — отказ, код 1
  kermach roadmap new d "Заголовок" [--card tN] [--type заметка] [--files a,b] [--how проверено] [--agent claude]
                                 [--error "дословный симптом"] [--text "суть"] [--stack woodmart,php] [--global]
                                       новая запись d<N> к карте tN: решение, тупик, договорённость, паттерн
                                       или заметка; с флагами файл готов сразу; печатает номер и путь файла
                                       --text-file путь вместо --text (у t и d): длинный текст из файла в UTF-8,
                                       «-» — со стандартного ввода. Текст не идёт командной строкой: Защитник Windows
                                       обрывает команду, в которой видит перечень сетевых команд (t2041)
  kermach roadmap new t ["Заголовок"] --from-note d1,d2 [--phase fN] [--text "что сделать"] [--why "зачем"] [--check "как проверить"]
                                       карта из заметок: их номер получают в taken сразу. Заголовок и текст берутся из заметок;
                                       --text дописывается перед ними. Уже взята в эту карту — новой карты нет
  kermach roadmap note [list] [--all | --new]  новые заметки, новые сверху, до 40 строк. --all — все, с состоянием: новая, взята, снята. --new — все новые без обрезки
  kermach roadmap note take d1 [d2 ...] [--title "заголовок"] [--phase fN]
                                       взять заметки в одну карту: как кнопка «в карту», без окна. Без --phase — во «Входящие»
  kermach roadmap note drop d1 --why "причина"
                                       снять заметку с причиной: как кнопка «снять». Файл остаётся: cancelled и строка «Снята (дата): причина»
  kermach roadmap note restore d1     вернуть снятую по ошибке заметку: cancelled и строка «Снята (дата): …» убираются, заметка снова новая
                                       take, drop, restore и new t --from-note — дело главной: из вкладки агента карты (KERMACH_CARD) отказ, код 5,
                                       кроме карты, которой главная разрешила работу с заметками
  kermach roadmap note allow tN [--off]  разрешить карте tN работу с заметками: notes: да в шапке и отпечаток в папке данных Kermach.
                                       Только главная сессия; отметку, вписанную в карту руками, программа не признаёт. --off — снять
  kermach roadmap close tN --done "что сделано" --proof "файл с доказательством" --tested "вид" [--used "помогла: d12 — чем помогла"]
                                       закрыть карту: status: готово, closed: по часам, разделы и отзыв used:
                                       в --used — только записи, которые помогли, и чем: «помогла: dN — чем», «чем» —
                                       не меньше двух слов, несколько — через «;», например
                                       --used "помогла: d12 — нашёл ту же причину; помогла: d40 — взял команду пробы";
                                       не помогшие не перечислять, ни одна не помогла — без --used;
                                       без «чем», «нет» и отзыв без вердикта — отказ, код 1.
                                       --proof называет файл: путь от папки проекта или абсолютный, можно «файл:строка», с пробелами
                                       и кириллицей. Файла нет или он старше начала работы карты — отказ, код 4. Начало — последний запуск
                                       карты; нет записи запуска — created; карту вернули из «готово» — новый круг, нужен файл новее него.
                                       «Как проверить» с --only — среди файлов нужен свежий only-result.txt,
                                       и в нём нет проваленных проверок (строки «НЕТ  имя») и обрыва гейта (самый новый итог «ИТОГ: НЕТ»,
                                       даже без имён): есть — отказ, код 4, с их именами.
                                       По каждой проверке решает самый новый итог: починили и прогнали в only-result-2.txt — проходит.
                                       Ревью и разведка: файл должен быть, свежесть не нужна.
                                       Файл-список .kermach/proofs/tN/checklist.md обязателен: строка «- пункт — файл[:строка]» на каждый пункт
                                       «Что сделать» и «Как проверить», несколько файлов — через «;». Каждый файл из него есть, и хотя бы один
                                       не старше начала работы карты: пункты, которые в этом круге не дорабатывали, ссылаются на старые файлы.
                                       Нет списка, пункта без файла, файла из списка или все файлы старые — отказ, код 4.
                                       Ревью и разведка без списка — как раньше; список есть — его файлы должны быть.
                                       Ссылки «файл:строка» в --done и в файле-списке («a.js:12», «src/a.js:10-20»; путь с пробелом — в обратных кавычках) сверяются:
                                       файла нет или в нём меньше строк — отказ, код 4, с самой ссылкой. Путь — от папки проекта,
                                       папок из «Файлы» или папки доказательств; голое имя или неполный путь, которых там нет, не сверяются.
                                       Не сверяются (t1830): ссылка в цитате «…» или "…" вместе с другими словами, после слов «Текст ошибки:»,
                                       «проверяющий:», «пишет», «удалил», «убрал», «было» в той же фразе, и абсолютный путь вне папки проекта,
                                       которого нет на диске (стек чужой машины). Отказ называет, где ссылка: в --done или в checklist.md.
                                       Цифры не сверяются.
                                       --tested — вид проверки, на чём проверена работа: настоящая (то, с чем будет работать человек:
                                       настоящий агент, окно, установщик, сайт или сервер), подставная (подставной агент, заглушка,
                                       пробная доска), только человек; несколько — через запятую. Обязателен, кроме ревью и разведки:
                                       нет или неверное значение — отказ, код 1. Подставная проба — нормально, скрывать её нельзя
  kermach roadmap close tN --done-file итог.txt --proof "файл с доказательством" --tested "вид"
                                       то же, итог из файла в UTF-8 (с BOM и без; UTF-16 с меткой), «-» — со стандартного ввода.
                                       Текст итога не идёт командной строкой процесса: Защитник Windows обрывал close,
                                       когда в --done был перечень сетевых команд (t2041). --done и --done-file вместе — отказ, код 1;
                                       файла нет, пустой или не в UTF-8 — отказ, код 1. Путь — от текущей папки или от папки проекта.
                                       Поле «Что сделано» — как у --done: пустые строки и пробелы по краям строк доска убирает;
                                       в файле обычный текст: строка, которая начинается с «#» или с названия поля карты
                                       («Файлы:», «Доказательство:»), или незакрытый блок \`\`\` — отказ, код 4
  kermach roadmap close tN --done "что сделано" --no-file "причина" --tested "только человек"
                                       закрыть без файла: отменена, сделано в другой карте, работу сделал человек. Причина — в поле «Доказательство».
                                       --tested обязателен и здесь: проверить такую карту программа не может, поэтому «только человек».
                                       Только главная сессия: из вкладки агента карты — отказ, код 5.
                                       Человек принял работу словами — сперва kermach roadmap answer tN "его слова", потом close --no-file:
                                       без answer проверяющий его слов не увидит и вернёт карту. Отмене карты answer не нужен
  kermach roadmap run tN [--bg]       запустить карту, как кнопка «Запустить»: вкладка агента в окне проекта, status: в работе;
                                       печатает номер, вкладку, агента и модель. Только в терминале Kermach этого проекта,
                                       окно проекта открыто. --bg — в фоне: вкладка скрыта, у карты кнопка «Показать»,
                                       на «готово» закрывается сама, экран — в .kermach/runs/tN-<время>.log
  kermach roadmap run tN --credits [--bg]
                                       то же на API-кредитах: вкладка «Claude Agent · кредиты», нужен ключ
                                       в «Настройки» → «Кредиты API»; модель и потолок — оттуда, только агент claude
  kermach roadmap run t1 t2 t3 --one [--bg]
  kermach roadmap run --phase fN --one [--bg]
                                       пачка одним агентом: один промпт и одна вкладка на до 5 карт «в очереди» по порядку фазы;
                                       --phase — карты фазы, как волна «все». Карта, которую агент не взял, после закрытия
                                       вкладки возвращается «в очередь»
  kermach roadmap notes "текст ошибки"
                                       до 5 старых решений и тупиков доски по словам ошибки: сначала совпадение
                                       с куском текста, потом слова в названии, потом в тексте записи
  <вывод пробы> | kermach roadmap notes -
                                       то же, текст ошибки со стандартного ввода (UTF-8): удобно для многострочного
  kermach roadmap notes --wrong        записи, которые агент отметил «неверна»: агентам не подаются, ждут человека
  kermach roadmap find "слова"         найти карты по словам в названии, задаче, итоге и файлах, и закрытые тоже: до 10
                                       строк — номер, состояние, дата, название — и «показано N из M». Поиск по словам, не по смыслу
  kermach roadmap goal [gN]            цель проекта из .kermach\\goals: результат, чем нельзя жертвовать, чего не делаем и условия
                                       с состоянием и проверкой; «снято» в счёт не идёт. Без номера — действующая. Только читает.
                                       Цели нет — так и сказано, код 0; действующих две или файл с ошибкой — код 4;
                                       нет ни доски, ни папки целей — код 3. Берётся ближайший проект: текущая папка
                                       или первая выше, где есть доска или цели
  kermach roadmap status [fN]          короткий итог доски, до 40 строк: по фазам сколько карт готово, карты «ждёт ответа»
                                       с первой строкой вопроса, «в работе», находки карты-ревью. fN — одна фаза
  kermach roadmap accept fN            «Прими фазу» для главной сессии: признаки фазы, ревью, записи, не начатые карты
                                       других фаз и инструкция — проверить признаки, сверить черновики, спросить «да»
  kermach roadmap human [--all]        что проверить человеку: открытые части строк «Не проверено человеком» из файлов фаз,
                                       по всем фазам. --all — и закрытые, с отметкой. Только главная и сопутствующая:
                                       из вкладки агента карты — отказ, код 5
  kermach roadmap human fN.K --done    отметить часть «проверил»: в ту же строку файла фазы дописывается отметка с датой
  kermach roadmap human fN.K --skip "причина"
                                       отметить часть «не нужно», причина обязательна. Строка не удаляется; ошибка — код 4
  kermach roadmap check [fN]           проверка роадмапа без ИИ, та же, что перед волной: карта без «Как проверить» или «Файлы»
                                       (черновик и «готово» не в счёт), при «checks: да» в паспорте — карта без команды (check_run)
                                       и без причины (check_by), ревью без признаков фазы в «Как проверить», фаза без
                                       карты-ревью или признаков готовности, depends на карту, которой нет, кольцо depends.
                                       Без fN — незаконченные фазы. Ошибки есть — код 4: волна фазы не стартует, пока человек
                                       не нажмёт «запускать всё равно» в панели «Роадмапа». Ниже — замечания доски всего проекта
                                       и строка о сломанном проверяющем, с фазами и без; на код выхода они не влияют
                                       Ключи goal карт сверяются с действующей целью: ссылка на условие, которого в ней нет,
                                       и непрочитанная карта — ошибки, код 4, но волну они не останавливают. Карта снятого условия
                                       и, без fN, открытое условие без карт — замечания, на код выхода не влияют. Готовая карта
                                       прежней цели условие действующей не закрывает
  kermach roadmap stats [fN]           таблица итогов по готовым картам (t1503): вид карты, агент, модель и усилие — сколько
                                       карт, сколько закрыто с первой попытки (tries: 1 и проверяющий не возвращал), сколько
                                       вернул проверяющий. Без fN — вся доска. Главная читает её раз в фазу.
                                       Вторая таблица (t1637): ошибки в уже принятом, по фазе, где ошибка была принята, — сколько
                                       и кем найдено. fN здесь — фаза ошибки, а не фаза самой карты
  kermach roadmap answer tN "текст"   ответ человека на вопрос карты: раздел «## Ответ человека (ДД.ММ ЧЧ:ММ)» в конце карты
  kermach roadmap answer tN -          и отпечаток в папке данных Kermach. Проверяющий карты верит только таким ответам —
                                       строку «Ответ …», вписанную в карту руками или агентом, он не видит. «-» — текст со
                                       стандартного ввода. Только главная сессия: из вкладки агента карты — отказ, код 5.
                                       Карта «ждёт ответа» и вкладка её агента жива — текст уходит агенту, как из поля
                                       «Ответить» панели, статус → «в работе»; иначе строка «агенту не отправлено: …».
                                       Вкладка не подтвердила запись вовремя — «дошёл ли до агента, неизвестно: …»:
                                       посмотрите вкладку, а не отправляйте снова
  kermach roadmap answer tN --from session "текст"
                                       ответ главной сессии, а не человека: раздел «## Ответ главной сессии (ДД.ММ ЧЧ:ММ)»,
                                       агенту — «по слову главной сессии», а не «по слову человека»
  kermach roadmap answer tN [--from session] --text-file ответ.md
                                       то же, текст ответа из файла в UTF-8: длинный текст не идёт командной строкой (t2041)
  kermach roadmap answer tN --to-human передать вопрос карты человеку (t2019). Пока главная сессия жива, вопрос карты идёт
                                       только ей: человеку ни уведомления, ни Telegram, в панели — «ждёт главную сессию».
                                       Эта команда сразу отдаёт вопрос человеку: уведомление Windows, Telegram, оранжевая
                                       пометка. Сама программа отдаёт его, если главной нет или она молчит 30 мин.
                                       Только главная сессия и только в терминале Kermach: агенту карты — отказ, код 5
  kermach roadmap grade tN             проверить закрытую карту («готово») заново: проверяющий (claude -p, только чтение)
                                       в папке проекта, следующий круг. Итог — в .kermach/grades/tN-K.md и строкой checked:
                                       карты, статус не меняется; ответ не по образцу — сырой ответ в tN-K-raw.txt. Берёт и
                                       карту «ждёт ответа», которой проверяющий не дал итога («не проверена: …» в checked:) —
                                       вариант «1) проверить ещё раз»; принять её или вернуть агенту решает человек. Изменения
                                       для проверяющего — от created: карты. Ждёт ответа claude, до 30 мин. Только главная
                                       сессия: из вкладки агента карты — отказ, код 5.
  kermach roadmap new f "Название" --goal "цель"
                                       новая фаза f<N> с целью; признаки готовности допишите в файл фазы. Печатает номер и путь.
                                       Из вкладки агента карты — отказ, код 5: фазу заводит главная сессия после «да» человека
  kermach roadmap start [--summary "итог"]
  kermach roadmap start --summary -    вкладка «Главная сессия» в окне проекта: claude, opus, среднее усилие, первое сообщение —
                                       задание из orchestrator.md. С итогом сверки построителя — раздел «После построителя»:
                                       сессия проверит фазу и сама запустит волну. Без итога — «Новая сессия»: журнал, доска,
                                       где мы и что дальше. Вкладка уже открыта — вторую не открывает, печатает её номер.
                                       Итог — до 4000 знаков, «-» — со стандартного ввода. Только в терминале Kermach этого
                                       проекта, окно проекта открыто; из вкладки агента карты tN — отказ, код 5.
                                       С итогом — печатает и проверку роадмапа (как roadmap check)
  kermach roadmap wave fN              волна фазы, как кнопка «волна» в режиме «все»: карты «в очереди» идут по зависимостям,
                                       «нужен человек» и черновики пропускаются. Печатает букву волны, карты, пропущенные
                                       и прерванные волны этой фазы. Запускать нечего или проверка роадмапа нашла ошибки —
                                       код 4, волны нет; карта ждёт, пока карта с общим файлом не закрыта. Только в терминале Kermach
                                       этого проекта, окно проекта открыто; из вкладки агента карты — отказ, код 5
  kermach roadmap solo fN              режим «сама» (t1500): только по слову человека. Главная сессия делает карты фазы сама,
                                       одну за другой, программа агентов на эту фазу не запускает (волна, «Запустить», пачка —
                                       отказ), а каждую карту «готово» отдаёт проверяющему, замечания — во вкладку главной.
                                       Пишет solo: да в шапку фазы и печатает задание режима (раздел «Сама, без агентов»
                                       orchestrator.md) и порядок карт со следующей. Режим уже включён — печатает то же:
                                       так главная продолжает после сжатия контекста. Из вкладки агента карты — отказ, код 5
  kermach roadmap solo fN --off        выключить режим (тоже по слову человека): строка solo: да в шапке фазы меняется на solo-off: время;
                                       карты, закрытые до выключения, проверяющий всё равно проверит (t1530)
  kermach roadmap mode                 режим проекта (t2182): название, строка о нём и список режимов
  kermach roadmap mode ИМЯ             сменить режим проекта: вкладки, сама, конвейер (проба). Только после слова человека в этом разговоре: главная сессия или построитель роадмапа
                                       Пишет mode: и mode-since: в шапку паспорта доски. Карты «в работе» с вкладкой агента —
                                       отказ «Сначала дождитесь или остановите: t12, t14», код 4; незнакомое имя — список режимов, код 4.
                                       В режиме без вкладок проверяющий берёт только карты, ставшие «готово» после смены режима.
                                       Из вкладки агента карты — отказ, код 5
  kermach roadmap prompt tN            полный промпт карты — тот же текст, что получает вкладка агента. Первая строка — агент,
                                       модель и усилие; карту уже возвращал проверяющий — ступенью выше. Ничего не запускает.
                                       Для помощника главной в режиме «Конвейер». Из вкладки агента карты — отказ, код 5
  kermach roadmap --help              эта справка
Номер следующий после самого большого на доске; счётчик counter.json программа ведёт сама. Номер занят — берётся следующий, чужой файл не затирается.
У новой карты с похожим заголовком печатаются до трёх таких карт, «похоже на tNN», с состоянием и итогом (на языке доски) — проверьте, не дубль ли.
Остальное — что сделать, файлы, проверку — допишите в созданный файл.

Коды выхода: 0 — готово, 1 — не те аргументы, 2 — run не из терминала Kermach этого проекта, 3 — доски нет в этой папке и выше
(у run — окно проекта закрыто или Kermach не отвечает), 4 — файл не создан, у run — отказ запуска (карты нет, уже запущена, готова),
у grade — карта не «готово» или проверка не дала итога, у close — файла из --proof нет, он старый, нет only-result.txt, в нём проваленная проверка, нет файла-списка checklist.md или его файла, или неверная ссылка файл:строка,
5 — answer из вкладки агента карты: ответ человека агент сам не пишет;
grade оттуда же — тоже 5: проверку заново агент сам не запускает; close --no-file оттуда же — тоже 5. У check 4 — проверка нашла ошибки.`;

/** Actions in a tab (t382): only in tabs handed to the agent. */
const ACTS = ['snapshot', 'click', 'fill', 'keypress', 'goto', 'back', 'reload', 'scroll', 'wait', 'eval', 'upload'];

const CONTROL = /[\x00-\x08\x0B-\x1F\x7F-\x9F]/g;
/** Text-direction and zero-width characters (t388) — as BIDI in plugins\browser\cli.js. */
const BIDI = /[؜​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
/** A second cleaning before printing: the answer is already clean, but the output goes to the agent's terminal. */
const clean = (s: unknown) =>
  String(s == null ? '' : s)
    .replace(CONTROL, '')
    .replace(BIDI, '');

function die(msg: string, code: number): never {
  process.stderr.write(`kermach: ${clean(msg)}\n`);
  process.exit(code);
}

let closeLangCache: string | undefined;
/** The board language for close refusals (t1697): lang: of the passport — uk, en, de, or '' for Russian; no board — Russian. */
function closeLang() {
  if (closeLangCache !== undefined) return closeLangCache;
  closeLangCache = '';
  try {
    const project = boardProject();
    if (project) closeLangCache = require('../../plugins/roadmap/board.js').boardLang(project) || '';
  } catch {
    /* the board cannot be read — Russian */
  }
  return closeLangCache;
}
/** Russian templates of close refusals mapped to a key of the dictionary translate/LL.json (t1697). The Russian text is in the code, the translations are in the dictionaries. */
const CLOSE_KEYS = {
  'roadmap close: нужен номер карты, например kermach roadmap close t12 --done "…" --proof "…". Справка — kermach roadmap --help':
    'close.needRef',
  'не понял аргумент {a}. Справка — kermach roadmap --help': 'close.badArg',
  'после --no-file нужна причина: почему доказательства-файла нет, например --no-file "отменена: сделано в t12"':
    'close.noFileWhy',
  'после {a} нужно значение': 'close.needValue',
  'roadmap close --no-file: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Закрыть карту без файла может только главная сессия; агент сохраняет вывод проверки файлом и называет его в --proof':
    'close.noFileAgent',
  'roadmap close: --proof и --no-file вместе не бывают: либо файл, либо причина, почему его нет':
    'close.proofAndNoFile',
  'roadmap close: нужны оба — --done "что сделано" и --proof "файл с доказательством"': 'close.needBoth',
  'roadmap close: --tested: неверное значение {bad}. Допустимы: {ok}; несколько — через запятую. Карта не закрыта':
    'close.badTested',
  'roadmap close: --used не разобран: {bad} — в --used только записи, которые помогли, и чем: «помогла: d<номер> — чем помогла», «чем» не меньше двух слов, несколько — через «;», например --used "помогла: d12 — нашёл ту же причину". Не помогшие записи не перечисляйте; ни одна не помогла — закройте без --used. Карта не закрыта':
    'close.badUsed',
  'карта не закрыта: нет доступа — эта вкладка работает над {own}, а закрыть просили {ref}. Агент карты закрывает только свою карту; чужую карту закрывает её агент или главная сессия. Нашли, что {ref} уже сделана, — запишите это заметкой: kermach roadmap new d "…" --type заметка':
    'close.notOwn',
  'карта не закрыта: нужен --tested, на чём проверена работа. Настоящая — то, с чем будет работать человек: настоящий агент, окно, установщик, сайт или сервер. Подставная — подставной агент, заглушка, пробная доска. Только человек — проверить может только он. Несколько — через запятую, например --tested "настоящая, подставная". Подставная проба — нормально, скрывать её нельзя. Справка — kermach roadmap --help':
    'close.needTested',
  '. Нового файла не будет (работу сделал или принял человек, карта отменена) — закрыть без файла может только главная сессия; агент карты ставит status: ждёт ответа и пишет вопрос в карту':
    'close.hintAgent',
  '. Файла и не будет (работу сделал человек, карта отменена) — закройте так: --no-file "причина"; --no-file доступен только главной сессии, не вкладке агента карты. Человек принял работу или ответил словами — сперва kermach roadmap answer {ref} "слова человека", иначе проверяющий его слов не увидит и вернёт карту':
    'close.hintMain',
  'карта не закрыта: {why}': 'close.notClosed',
  '. Справка — kermach roadmap --help': 'close.help',
  'в --proof нет файла, который есть на диске. В --proof написано: «{said}». Искал от папок: {bases}. Что сделать: сохраните вывод проверки или снимок файлом в {dir} и назовите его путь в --proof':
    'close.whyNoFile',
  'все файлы из --proof старше, чем {since}: {list}. Что сделать: прогоните проверку заново, сохраните её вывод свежим файлом в {dir} и назовите его в --proof':
    'close.whyOld',
  '«Как проверить» велит прогнать --only, а only-result.txt старше, чем {since}: {list}. Что сделать: прогоните --only заново, скопируйте итог в only-result.txt и назовите его в --proof':
    'close.whyOnlyOld',
  'в --proof только файлы, которые ничего не доказывают: {list}. Файлы доски, журналы сессии и правленые файлы из поля «Файлы» не доказательство. Что сделать: сохраните вывод проверки или снимок файлом в {dir} и назовите его путь в --proof':
    'close.whyNotProof',
  '«Как проверить» велит прогнать --only, а only-result.txt пустой: {list}. Что сделать: прогоните --only, скопируйте его итог в only-result.txt и назовите его в --proof':
    'close.whyOnlyEmpty',
  '«Как проверить» велит прогнать --only, а в --proof нет файла only-result.txt. Что сделать: прогоните --only, скопируйте итог в {dir}only-result.txt и назовите этот путь в --proof':
    'close.whyNoOnly',
  'доказательства из копии не попали в проект: {err}. Что сделать: устраните причину и закройте карту снова':
    'close.copyProof',
  'в доказательствах карты {n} файлов или больше 1 ГБ — столько из копии в проект не переносится. Что сделать: оставьте в {dir} только доказательства, до {max} файлов, и закройте карту снова':
    'close.copyMany',
  // The refusals of a key of answer are in the language of the board too.
  'не понял аргумент {a}. Ответ пишите одним текстом в кавычках. Справка — kermach roadmap --help': 'answer.badArg',
  'не понял аргумент {a}. Если это и есть ответ, запишите его в файл: «{cmd} --text-file ответ.md», или подайте на вход команды: «{cmd} -». Кавычки вокруг одного слова не помогают. Справка — kermach roadmap --help':
    'answer.badWord',
  'roadmap answer: --text-file ставится сразу после номера карты, без другого текста, например kermach roadmap answer t12 --text-file ответ.md. Справка — kermach roadmap --help':
    'answer.textFilePlace',
} as Record<string, string>;
/** t1682: lines about the load flag — the answers of wave and status, and a close refusal. The dictionary keys are flag.* */
const FLAG_SAY = {
  wave: 'Сейчас стоит флаг нагрузки ({file} в папке проекта): волна принята, но новые карты не запускает, пока файл не уберут. Что делать: флаг ставят, когда ноутбуку не хватает памяти; уберите файл, когда нагрузка спадёт, — волна продолжит сама, без новой команды',
  status:
    'Флаг нагрузки: стоит ({file} в папке проекта) — волны не запускают новые карты, проверяющие ждут. Уберите файл, когда нагрузка спадёт, — всё продолжится само',
  closeAgent:
    '. Сейчас стоит флаг нагрузки ({file} в папке проекта): тяжёлое (--only, проба с Electron, настоящий claude или codex) не запускайте. Проверку прогнать нельзя — запишите в карту, что сделано, и причину «нет доступа: флаг нагрузки», поставьте status: ждёт ответа',
  closeMain:
    '. Сейчас стоит флаг нагрузки ({file} в папке проекта): проверки --only и пробы с Electron не запускаются, пока файл не уберут. Уберите его, когда нагрузка спадёт, и прогоните проверку заново',
} as Record<string, string>;
for (const [k, ru] of Object.entries(FLAG_SAY)) CLOSE_KEYS[ru] = `flag.${k}`;
/**
 * The load-flag line in the board language (t1682), or '' if there is no flag. The flag lies in the main project's folder: from a copy it is looked for there too. One stat per command.
 */
function flagNote(project: string, kind: 'wave' | 'status' | 'closeAgent' | 'closeMain') {
  const FILE = 'СТОП-НАГРУЗКА.txt';
  const home = copyMain(project) || project;
  return fs.existsSync(path.join(home, FILE)) || fs.existsSync(path.join(project, FILE))
    ? closeSay(FLAG_SAY[kind], { file: FILE })
    : '';
}
const closeDict: Record<string, Record<string, string>> = {};
/**
 * A close refusal in the board language (t1697): the Russian template is turned into its translation from translate/LL.json by the CLOSE_KEYS key; no translation — Russian. Substitutions are {name}.
 */
function closeSay(ru: string, vars: Record<string, string> = {}) {
  const lang = closeLang();
  let t = ru;
  if (lang && CLOSE_KEYS[ru]) {
    try {
      if (!closeDict[lang])
        closeDict[lang] = JSON.parse(
          fs.readFileSync(path.join(__dirname, '..', '..', 'plugins', 'translate', `${lang}.json`), 'utf8'),
        );
      t = closeDict[lang][CLOSE_KEYS[ru]] || ru;
    } catch {
      /* no dictionary — Russian */
    }
  }
  return t.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? vars[n] : m));
}
/**
 * The reason for a proofCheck refusal in the board language (t1697): board.js writes it in Russian; for a board in another language the text is built again from the code and the files found.
 */
function closeWhy(
  r: { code: string; why: string; found: { file: string; mtime: number }[] },
  card: any,
  proof: string,
  bases: string[],
) {
  if (!closeLang()) return r.why;
  const p = (n: number) => String(n).padStart(2, '0');
  const when = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const list = (a: { file: string; mtime: number }[]) =>
    a
      .slice(0, 5)
      .map((f) => `${f.file} — ${when(f.mtime)}`)
      .join('; ');
  const dir = `.kermach/proofs/${card.id}/`;
  const m = /старше, чем начало работы карты (\S+ \S+)/.exec(r.why);
  const since = m ? m[1] : '';
  const said = String(proof || '')
    .replace(/\s+/g, ' ')
    .trim();
  const isOnly = (f: { file: string }) => /^(only[-_.]|result-partial).*\.txt$/i.test(path.basename(f.file));
  if (r.code === 'нет файла')
    return closeSay(
      'в --proof нет файла, который есть на диске. В --proof написано: «{said}». Искал от папок: {bases}. Что сделать: сохраните вывод проверки или снимок файлом в {dir} и назовите его путь в --proof',
      { said: said.length > 120 ? `${said.slice(0, 120)}…` : said, bases: bases.join(', '), dir },
    );
  if (r.code === 'старый файл')
    return closeSay(
      'все файлы из --proof старше, чем {since}: {list}. Что сделать: прогоните проверку заново, сохраните её вывод свежим файлом в {dir} и назовите его в --proof',
      { since, list: list(r.found), dir },
    );
  if (r.code === 'не доказательство')
    return closeSay(
      'в --proof только файлы, которые ничего не доказывают: {list}. Файлы доски, журналы сессии и правленые файлы из поля «Файлы» не доказательство. Что сделать: сохраните вывод проверки или снимок файлом в {dir} и назовите его путь в --proof',
      {
        list: r.found
          .slice(0, 5)
          .map((f) => f.file)
          .join('; '),
        dir,
      },
    );
  if (r.code === 'нет only-result') {
    // t1800: an empty only-result.txt has its own reason (t1681), not "older" with an empty time.
    const blank = (f: { file: string }) => {
      try {
        return !fs.readFileSync(f.file, 'utf8').trim();
      } catch {
        return false;
      }
    };
    const empty = /only-result\.txt пустой/.test(r.why) ? r.found.filter((f) => isOnly(f) && blank(f)) : [];
    if (empty.length)
      return closeSay(
        '«Как проверить» велит прогнать --only, а only-result.txt пустой: {list}. Что сделать: прогоните --only, скопируйте его итог в only-result.txt и назовите его в --proof',
        { list: list(empty) },
      );
    const old = r.found.filter(isOnly);
    return old.length
      ? closeSay(
          '«Как проверить» велит прогнать --only, а only-result.txt старше, чем {since}: {list}. Что сделать: прогоните --only заново, скопируйте итог в only-result.txt и назовите его в --proof',
          { since, list: list(old) },
        )
      : closeSay(
          '«Как проверить» велит прогнать --only, а в --proof нет файла only-result.txt. Что сделать: прогоните --only, скопируйте итог в {dir}only-result.txt и назовите этот путь в --proof',
          { dir },
        );
  }
  return r.why;
}

/** The words by which an agent would ask to delete a bookmark or folder (t1960): they are refused with code 5, only the human deletes. */
const MARK_DELETE = ['delete', 'del', 'remove', 'rm', 'rmdir', 'clear', 'unmark'];

/**
 * kermach browser marks add | edit | move (t1960): the agent changes the project's bookmarks one change at a time. Only the human deletes.
 * @param a the words after marks
 */
function marksArgs(a: string[]) {
  const sub = a[0];
  if (MARK_DELETE.includes(sub.toLowerCase()))
    die(
      'удалить закладку или папку может только человек: правый щелчок по закладке или папке на полосе закладок → «Удалить». Агент добавляет, правит и перекладывает: kermach browser marks add | edit | move',
      5,
    );
  if (!['add', 'edit', 'move'].includes(sub))
    die(
      `нет такой команды: browser marks ${sub}. Есть: marks, marks add, marks edit, marks move. Справка — kermach browser --help`,
      1,
    );
  const o: {
    cmd: string;
    json?: boolean;
    name?: string;
    url?: string;
    folder?: string;
    target?: string;
    before?: string;
    root?: boolean;
  } = { cmd: `marks-${sub}` };
  const pos = [];
  for (let i = 1; i < a.length; i++) {
    const x = a[i];
    const val = () => {
      const v = a[++i];
      if (v === undefined) die(`после ${x} нужно значение`, 1);
      return v;
    };
    if (x === '--json') o.json = true;
    else if (x === '--folder') o.folder = val();
    else if (x === '--name' && sub === 'edit') o.name = val();
    else if (x === '--url' && sub === 'edit') o.url = val();
    else if (x === '--no-folder' && sub === 'move') o.root = true;
    else if (x === '--before' && sub === 'move') o.before = val();
    else if (x.startsWith('--') && x.length > 2)
      die(`marks ${sub}: не понял аргумент ${x}. Справка — kermach browser --help`, 1);
    else pos.push(x);
  }
  if (sub === 'add') {
    // The address is the word with http:// or https://, the name is the remaining words: "marks add Site admin https://…" without quotes works too.
    const urls = pos.filter((x) => /^https?:\/\//i.test(x));
    if (urls.length !== 1)
      die(
        'marks add: нужен один адрес http:// или https:// и имя: kermach browser marks add ИМЯ АДРЕС [--folder ПАПКА]',
        1,
      );
    o.url = urls[0];
    o.name = pos.filter((x) => x !== urls[0]).join(' ');
    return o;
  }
  if (sub === 'edit' && !pos.length && o.folder !== undefined) {
    if (o.name === undefined) die('marks edit --folder ПАПКА: нужно новое имя --name ИМЯ', 1);
    return o;
  }
  if (!pos.length) die(`marks ${sub}: нужна закладка — адрес целиком или имя из kermach browser marks`, 1);
  o.target = pos.join(' ');
  if (sub === 'edit' && o.folder !== undefined)
    die(
      'marks edit: --folder — только для переименования папки (без закладки). Переложить закладку в папку — kermach browser marks move',
      1,
    );
  if (sub === 'edit' && o.name === undefined && o.url === undefined)
    die('marks edit: нужно --name ИМЯ или --url АДРЕС', 1);
  if (sub === 'move' && o.folder === undefined && !o.root && o.before === undefined)
    die('marks move: нужно --folder ПАПКА, --no-folder или --before ДРУГАЯ', 1);
  if (sub === 'move' && o.folder !== undefined && o.root) die('marks move: или --folder ПАПКА, или --no-folder', 1);
  return o;
}

/** The parsed command line: each command returns its own keys. */
function parse(argv: string[]): Record<string, any> {
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') return { help: true, all: true };
  if (argv[0] === 'roadmap') return { roadmap: roadmapArgs(argv.slice(1)) };
  if (argv[0] === 'tab') return { tabCmd: tabArgs(argv.slice(1)) };
  if (argv[0] === 'sessions') return { sessions: sessionsArgs(argv.slice(1)) };
  if (argv[0] !== 'browser')
    die(
      `нет такой команды: ${argv[0]}. Есть пятнадцать: kermach browser, kermach roadmap, kermach tasks, kermach tab, kermach agent, kermach sessions, kermach copy, kermach companion, kermach main, kermach code, kermach credits, kermach batch, kermach auto, kermach docs и kermach diag (справка — kermach browser --help, kermach roadmap --help, kermach tasks --help, kermach tab --help, kermach agent --help, kermach sessions --help, kermach copy --help, kermach companion --help, kermach main --help, kermach code --help, kermach credits --help, kermach batch --help, kermach auto --help, kermach docs --help, kermach diag --help)`,
      1,
    );
  const rest = argv.slice(1);
  if (!rest.length || rest.includes('--help') || rest.includes('-h') || rest[0] === 'help') return { help: true };
  const cmd = rest[0];
  if (cmd === 'marks' && rest.length > 1 && !rest[1].startsWith('--')) return marksArgs(rest.slice(1));
  if (!['tabs', 'marks', 'info', 'text', 'console', 'shot', 'open', 'close', ...ACTS].includes(cmd))
    die(`нет такой команды: browser ${cmd}. Справка — kermach browser --help`, 1);
  const o: {
    cmd: string;
    tab?: number;
    max?: number;
    level?: string;
    json?: boolean;
    ref?: number;
    css?: string;
    value?: string;
    key?: string;
    url?: string;
    dir?: string;
    px?: number;
    text?: string;
    ms?: number;
    code?: string;
    any?: boolean;
    file?: string;
    full?: boolean;
  } = { cmd };
  /** The words without a flag, in order (t382): the e3 reference, the fill text, the key, the address, the code. */
  const pos: string[] = [];
  for (let i = 1; i < rest.length; i++) {
    const a = rest[i];
    const val = () => {
      const v = rest[++i];
      if (v === undefined) die(`после ${a} нужно значение`, 1);
      return v;
    };
    if (a === '--tab') {
      const n = Number(val());
      if (!Number.isInteger(n) || n < 1) die('--tab: номер вкладки из kermach browser tabs, с 1', 1);
      o.tab = n;
    } else if (a === '--max' && cmd === 'text') {
      const n = Number(val());
      if (!Number.isInteger(n) || n < 100) die('--max: число знаков, от 100', 1);
      o.max = n;
    } else if (a === '--level' && cmd === 'console') {
      const v = val();
      if (!['error', 'warning', 'all'].includes(v)) die('--level: error, warning или all', 1);
      o.level = v;
    } else if (a === '--json') o.json = true;
    else if (a === '--any' && cmd === 'open') o.any = true;
    else if (a === '--full' && cmd === 'shot') o.full = true;
    else if (a === '--css' && ['click', 'fill', 'scroll', 'wait', 'upload'].includes(cmd)) o.css = val();
    else if (a === '--text' && cmd === 'wait') o.text = val();
    else if (a === '--ms' && cmd === 'wait') {
      const n = Number(val());
      if (!Number.isInteger(n) || n < 0 || n > 15000) die('--ms: миллисекунды, от 0 до 15000', 1);
      o.ms = n;
    } else if (a === '--px' && cmd === 'scroll') {
      const n = Number(val());
      if (!Number.isInteger(n) || n < 1) die('--px: число точек, от 1', 1);
      o.px = n;
    } else if (a.startsWith('--') && a.length > 2 && cmd !== 'eval')
      die(`не понял аргумент ${a}. Справка — kermach browser --help`, 1);
    else if (ACTS.includes(cmd) || cmd === 'open') pos.push(a);
    else die(`не понял аргумент ${a}. Справка — kermach browser --help`, 1);
  }
  const need = (what: string) => {
    if (!pos.length) die(`${cmd}: нужен ${what}. Справка — kermach browser --help`, 1);
    return pos.shift() as string;
  };
  const refOf = (s: string) => {
    const m = /^@?e(\d{1,4})$/.exec(s);
    if (!m)
      die(`${cmd}: ${s} — не ссылка из snapshot (e3): сделайте kermach browser snapshot или укажите --css СЕЛЕКТОР`, 1);
    return Number((m as RegExpExecArray)[1]);
  };
  if (cmd === 'click' && !o.css) o.ref = refOf(need('элемент: ссылка из snapshot (e3) или --css СЕЛЕКТОР'));
  if (cmd === 'fill') {
    if (!o.css) o.ref = refOf(need('элемент: ссылка из snapshot (e3) или --css СЕЛЕКТОР'));
    o.value = pos.splice(0).join(' ');
  }
  // upload (t1962): the field, then the path. The path is made absolute from the command's folder: the window checks it against the project folder and does not know the command's own folder.
  if (cmd === 'upload') {
    if (!o.css) o.ref = refOf(need('элемент: поле файла — ссылка из snapshot (e3) или --css СЕЛЕКТОР'));
    o.file = path.resolve(need('путь к файлу (с пробелами или обратной косой — в кавычках)'));
  }
  if (cmd === 'keypress') o.key = need('клавиша: Enter, Tab, Escape…');
  if (cmd === 'goto' || cmd === 'open') o.url = need('адрес http:// или https://');
  if (cmd === 'open' && o.tab !== undefined)
    die('open: --tab не нужен — команда открывает новую вкладку и печатает её номер', 1);
  if (cmd === 'eval') o.code = pos.splice(0).join(' ') || need('код JavaScript');
  if (cmd === 'scroll') {
    if (pos[0] === 'up' || pos[0] === 'down') o.dir = pos.shift();
    else if (pos.length && !o.css) o.ref = refOf(pos.shift() as string);
  }
  if (cmd === 'wait' && !o.text && !o.css && o.ms === undefined)
    die('wait: нужен --text ТЕКСТ, --css СЕЛЕКТОР или --ms N', 1);
  if (pos.length) die(`${cmd}: лишнее ${pos[0]}. Справка — kermach browser --help`, 1);
  return o;
}

/**
 * All of standard input (t868): UTF-8, with or without a BOM; UTF-16 with a BOM (a file from PowerShell 5.1 Out-File). We do not wait for keyboard input — the result is empty.
 * PowerShell 5.1 re-encodes the pipe between programs (spikes\t868-stdin\ps-noprofile.ps1):
 * - by default ($OutputEncoding ASCII) Cyrillic arrives as "?" characters — it cannot be recovered, and warn prints a hint;
 * - $OutputEncoding UTF-8 with a cp866 console gives box-drawing characters: UTF-8 read as cp866. The reverse re-encoding returns the text.
 */
function stdinText(): { text: string; warn: string } {
  if (process.stdin.isTTY) return { text: '', warn: '' };
  let buf;
  try {
    buf = fs.readFileSync(0);
  } catch (e) {
    if (e && (e as any).code === 'EOF') return { text: '', warn: '' };
    throw e;
  }
  let text = bomText(buf);
  // The second bytes of Cyrillic in cp866 are letters themselves (the cp866 range from capital A to small p), so the sign is the characters ╨ and ╤, and the check is a strict UTF-8 read after the reverse re-encoding.
  if (/[╨╤]/.test(text)) {
    try {
      const dec = new TextDecoder('ibm866');
      const back: Map<string, number> = new Map();
      for (let i = 0x80; i <= 0xff; i++) back.set(dec.decode(Uint8Array.of(i)), i);
      const raw = Buffer.from(
        [...text].map((ch) => (ch.charCodeAt(0) < 0x80 ? ch.charCodeAt(0) : (back.get(ch) ?? 0x3f))),
      );
      const fixed = new TextDecoder('utf-8', { fatal: true }).decode(raw);
      if (/[А-Яа-яЁё]/.test(fixed) && !/[╨╤]/.test(fixed)) text = fixed;
    } catch {
      /* not cp866, or no table — leave it as it came */
    }
  }
  const warn =
    /\?{3,}/.test(text) && !/[^\x00-\x7f]/.test(text)
      ? 'kermach: похоже, PowerShell заменил кириллицу знаками «?». Перед командой: [Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)  или в cmd /c "… | kermach roadmap notes -"'
      : '';
  return { text, warn };
}

/** Bytes to text (t868, t2041): UTF-16 with a BOM (PowerShell 5.1 Out-File) or UTF-8 with or without a BOM. */
function bomText(buf: Buffer) {
  return buf[0] === 0xff && buf[1] === 0xfe
    ? buf.subarray(2).toString('utf16le')
    : buf.toString('utf8').replace(/^﻿/, '');
}

/**
 * Long text from a file (t2041): --done-file of close, --text-file of new and answer. The result text does not go on the process command line:
 * on 17.11 Windows Defender cut off the close of agent t2034 because of a list of network commands in --done. "-" is standard input, as in notes -.
 * A file that is neither UTF-8 nor UTF-16 with a BOM (for example cp1251 from Notepad) is refused, instead of putting garbled text in the card.
 * The path is relative to the current folder; if the file is not there, to the project folder (as with --proof): an agent that did cd into a subfolder names the path from the project root.
 * From a copy with the board of the project (cardCopy) the folder of the copy comes first.
 * @param flag the flag name for the refusal
 */
function fileText(p: string, flag: string) {
  if (p === '-') {
    const r = stdinText();
    if (r.warn) process.stderr.write(`${r.warn}\n`);
    return r.text;
  }
  let full = path.resolve(p);
  if (!path.isAbsolute(p) && !fs.existsSync(full)) {
    const at = cardCopy();
    const home = at && fs.existsSync(path.join(at.copy, p)) ? at.copy : boardProject();
    if (home && fs.existsSync(path.join(home, p))) full = path.join(home, p);
  }
  let buf;
  try {
    buf = fs.readFileSync(full);
  } catch (e) {
    const code = e && (e as any).code;
    return die(
      `${flag}: файл не читается: ${p} (${code === 'ENOENT' ? 'такого файла нет' : code === 'EISDIR' ? 'это папка' : code || e}). Путь — от текущей папки, от папки проекта или абсолютный. Справка — kermach roadmap --help`,
      1,
    );
  }
  if (!(buf[0] === 0xff && buf[1] === 0xfe)) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      return die(
        `${flag}: файл ${p} не в UTF-8. Сохраните его в UTF-8 и повторите. Справка — kermach roadmap --help`,
        1,
      );
    }
  }
  return bomText(buf);
}

/** The parsed arguments of kermach roadmap: each subcommand returns its own keys. */
type RoadmapArgs = Record<string, any>;

/** The arguments of kermach roadmap (t684). */
function roadmapArgs(rest: string[]): RoadmapArgs {
  // t817: help only in the place of a subcommand or kind (roadmap --help, roadmap new --help). Further on, --help and -h are words of a title or the value of a flag:
  // the title "--help" creates a card, and --phase -h is a value error, not help instead of a card.
  const isHelp = (a: string | undefined) => a === '--help' || a === '-h';
  // One word with -- in front that is not help: a flag the command does not know.
  const isFlag = (a: string) => /^--\S+$/.test(a) && a !== '--help';
  if (
    !rest.length ||
    isHelp(rest[0]) ||
    rest[0] === 'help' ||
    ((rest[0] === 'new' ||
      rest[0] === 'notes' ||
      rest[0] === 'close' ||
      rest[0] === 'run' ||
      rest[0] === 'status' ||
      rest[0] === 'accept' ||
      rest[0] === 'answer' ||
      rest[0] === 'grade' ||
      rest[0] === 'check' ||
      rest[0] === 'stats' ||
      rest[0] === 'solo' ||
      rest[0] === 'mode' ||
      rest[0] === 'prompt' ||
      rest[0] === 'find' ||
      rest[0] === 'goal' ||
      rest[0] === 'human') &&
      isHelp(rest[1]))
  )
    return { help: true };
  // t1423: start, wave and new f. Only a card agent tN is refused: the builder (KERMACH_CARD=compose) calls start at the end of step 6.
  const cardAgent = () => /^t\d{1,6}$/.test(String(ENV('CARD') || '').trim());
  if ((rest[0] === 'start' || rest[0] === 'wave') && isHelp(rest[1])) return { help: true };
  if (rest[0] === 'start') {
    if (cardAgent())
      die(
        'roadmap start: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Главную сессию открывает построитель или человек',
        5,
      );
    let summary = '';
    if (rest.length === 3 && rest[1] === '--summary') {
      summary = rest[2];
      if (isFlag(summary)) die(closeSay('после {a} нужно значение', { a: '--summary' }), 1);
      if (summary === '-') {
        const r = stdinText();
        if (r.warn) process.stderr.write(`${r.warn}\n`);
        summary = r.text;
      }
    } else if (rest.length !== 1)
      die(
        'roadmap start: не понял аргументы. Нужно kermach roadmap start или kermach roadmap start --summary "итог сверки". Справка — kermach roadmap --help',
        1,
      );
    return { start: true, summary: summary.trim() };
  }
  // t1500: solo fN [--off] — the "on its own" mode: the main session does the phase's cards without agents. Only the main session turns it on and off, on the human's word.
  if (rest[0] === 'solo') {
    if (cardAgent())
      die(
        'roadmap solo: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Режим «сама» включает главная сессия по слову человека',
        5,
      );
    const off = rest.slice(1).filter((x) => x === '--off').length;
    const pos = rest.slice(1).filter((x) => x !== '--off');
    if (off > 1 || pos.length !== 1 || !/^f\d{1,6}$/.test(pos[0]))
      die(
        'roadmap solo: нужен один номер фазы, например kermach roadmap solo f2 или kermach roadmap solo f2 --off. Справка — kermach roadmap --help',
        1,
      );
    return { solo: pos[0], off: off === 1 };
  }
  // t2182: mode [NAME] — the project mode (the mode: and mode-since: lines of the passport). Changed only by the main session, on the human's word.
  if (rest[0] === 'mode') {
    // t2185: the mode is changed by the main session (no KERMACH_CARD) and by the roadmap builder (KERMACH_CARD=compose), after the human's word; a card agent, a t1,t2 batch and "New card" are refused.
    {
      const c = String(ENV('CARD') || '').trim();
      if (c && c !== 'compose')
        die(
          'roadmap mode: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Режим проекта меняет главная сессия или построитель роадмапа, только после слова человека в этом разговоре',
          5,
        );
    }
    if (rest.length > 2)
      die(
        'roadmap mode: нужно одно имя режима, например kermach roadmap mode конвейер, или без имени — показать режим. Справка — kermach roadmap --help',
        1,
      );
    return { mode: true, name: String(rest[1] || '').trim() };
  }
  // t2182: prompt tN — the full prompt of a card for the main session's helper; it starts nothing.
  if (rest[0] === 'prompt') {
    if (cardAgent())
      die(
        'roadmap prompt: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Промпт карты берёт главная сессия для своего помощника',
        5,
      );
    if (rest.length !== 2 || !/^t\d{1,6}$/.test(rest[1]))
      die(
        'roadmap prompt: нужен один номер карты, например kermach roadmap prompt t12. Справка — kermach roadmap --help',
        1,
      );
    return { prompt: rest[1] };
  }
  if (rest[0] === 'wave') {
    if (cardAgent())
      die(
        'roadmap wave: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Волну запускает главная сессия или человек',
        5,
      );
    if (rest.length !== 2 || !/^f\d{1,6}$/.test(rest[1]))
      die('roadmap wave: нужен один номер фазы, например kermach roadmap wave f2. Справка — kermach roadmap --help', 1);
    return { wave: rest[1] };
  }
  // D3: new f "Title" --goal "goal" — a phase; the main session adds the readiness criteria to the file and shows them to the human.
  if (rest[0] === 'new' && rest[1] === 'f') {
    if (cardAgent())
      die(
        'roadmap new f: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Новую фазу заводит главная сессия после «да» человека',
        5,
      );
    const words = [];
    let goal = '';
    for (let i = 2; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--goal') {
        const v = rest[++i];
        if (v === undefined || !v.trim() || isFlag(v)) die(closeSay('после {a} нужно значение', { a }), 1);
        goal = v.trim();
      } else if (/^--\S+$/.test(a) && a !== '--help')
        die(`не понял аргумент ${a}. Справка — kermach roadmap --help`, 1);
      else words.push(a);
    }
    const title = words.join(' ').trim();
    if (!title) die('roadmap new f: нужно название фазы в кавычках. Справка — kermach roadmap --help', 1);
    if (!goal) die('roadmap new f: нужна цель — --goal "цель фазы". Справка — kermach roadmap --help', 1);
    return { kind: 'f', title, goal };
  }
  // t1445: grade tN — a closed card is checked again; from a card agent's tab it is refused with code 5: an agent does not re-check its own or other cards until it gets the result it wants.
  if (rest[0] === 'grade') {
    if (ENV('CARD'))
      die(
        'roadmap grade: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Проверку заново запускает человек или главная сессия',
        5,
      );
    if (rest.length !== 2 || !/^t\d{1,6}$/.test(rest[1]))
      die(
        'roadmap grade: нужен один номер карты, например kermach roadmap grade t12. Справка — kermach roadmap --help',
        1,
      );
    return { grade: rest[1] };
  }
  // t1354: answer tN "text" | - — the human's answer with a fingerprint; from a card agent's tab (KERMACH_CARD) it is refused with code 5.
  if (rest[0] === 'answer') {
    if (ENV('CARD'))
      die(
        'roadmap answer: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Ответ человека пишет человек: панель «Роадмап» или главная сессия',
        5,
      );
    // t1393: --from session — an answer of the main session; the flag is taken out before the text is joined.
    const fi = rest.indexOf('--from');
    let from = '';
    if (fi >= 2) {
      if (rest[fi + 1] !== 'session')
        die('roadmap answer: --from принимает только session. Справка — kermach roadmap --help', 1);
      from = 'session';
      rest.splice(fi, 2);
    }
    // t2019: --to-human — hand the card's question to the human, with no answer text.
    const hi = rest.indexOf('--to-human');
    if (hi >= 0) {
      if (from || rest.length !== 3 || hi !== 2 || !/^t\d{1,6}$/.test(rest[1] || ''))
        die(
          'roadmap answer: нужно kermach roadmap answer tN --to-human, без текста и без --from. Справка — kermach roadmap --help',
          1,
        );
      return { toHuman: rest[1] };
    }
    const ref = rest[1] || '';
    if (!/^t\d{1,6}$/.test(ref) || rest.length < 3)
      die(
        'roadmap answer: нужен номер карты и текст, например kermach roadmap answer t12 "вариант 1". Справка — kermach roadmap --help',
        1,
      );
    let text = rest.slice(2).join(' ');
    if (rest.length === 3 && rest[2] === '-') {
      const r = stdinText();
      if (r.warn) process.stderr.write(`${r.warn}\n`);
      text = r.text;
    }
    // t2041: answer tN --text-file path — a long answer in a file, not on the command line.
    else if (rest[2] === '--text-file') {
      if (rest.length !== 4 || !String(rest[3] || '').trim() || isFlag(rest[3]))
        die(
          'roadmap answer: после --text-file нужен один путь к файлу, например kermach roadmap answer t12 --text-file ответ.md. Справка — kermach roadmap --help',
          1,
        );
      text = fileText(rest[3], '--text-file');
    } else {
      // An unknown key is not the words of the person; a text with a key in it is written in quotes.
      const key = rest.slice(2).find(isFlag);
      if (key === '--text-file')
        die(
          closeSay(
            'roadmap answer: --text-file ставится сразу после номера карты, без другого текста, например kermach roadmap answer t12 --text-file ответ.md. Справка — kermach roadmap --help',
          ),
          1,
        );
      // The shell takes the quotes off one word, so it does not become an answer by them.
      const alone = rest.slice(2).filter((x) => x !== '--').length === 1;
      if (key)
        die(
          alone
            ? closeSay(
                'не понял аргумент {a}. Если это и есть ответ, запишите его в файл: «{cmd} --text-file ответ.md», или подайте на вход команды: «{cmd} -». Кавычки вокруг одного слова не помогают. Справка — kermach roadmap --help',
                { a: key, cmd: `kermach roadmap answer ${ref}${from ? ` --from ${from}` : ''}` },
              )
            : closeSay(
                'не понял аргумент {a}. Ответ пишите одним текстом в кавычках. Справка — kermach roadmap --help',
                { a: key },
              ),
          1,
        );
    }
    if (!text.trim() || text.trim() === '--')
      die('roadmap answer: текст ответа пустой. Справка — kermach roadmap --help', 1);
    return { answer: ref, text, from };
  }
  // t1327: accept fN — the facts of a phase and the "accept the phase" instruction for the main session (plugins\roadmap\accept.js).
  // t1644: what the human has to check. A card agent is refused, even for the list: the human, or the main session on their word, marks items, and a card agent does not need the list.
  if (rest[0] === 'human') {
    if (ENV('CARD'))
      die(
        'roadmap human: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Список и отметки — у человека, главной и сопутствующей',
        5,
      );
    if (rest.length === 1) return { human: true };
    if (rest.length === 2 && rest[1] === '--all') return { human: true, all: true };
    if (/^f\d{1,6}\.\d{1,4}$/.test(rest[1] || '')) {
      if (rest.length === 3 && rest[2] === '--done') return { human: true, ref: rest[1], mark: 'done' };
      if (rest.length === 4 && rest[2] === '--skip' && rest[3].trim()) {
        if (isFlag(rest[3])) die(closeSay('после {a} нужно значение', { a: '--skip' }), 1);
        return { human: true, ref: rest[1], mark: 'skip', why: rest[3] };
      }
    }
    die(
      'roadmap human: не понял аргументы. Нужно kermach roadmap human [--all], kermach roadmap human fN.K --done или kermach roadmap human fN.K --skip "причина". Справка — kermach roadmap --help',
      1,
    );
  }
  if (rest[0] === 'accept') {
    if (rest.length !== 2 || !/^f\d{1,6}$/.test(rest[1]))
      die(
        'roadmap accept: нужен один номер фазы, например kermach roadmap accept f1. Справка — kermach roadmap --help',
        1,
      );
    return { accept: rest[1] };
  }
  // t1328: status [fN] — a short summary of the board: by phase, cards waiting for an answer, in progress, review findings.
  if (rest[0] === 'status') {
    if (rest.length > 2 || (rest[1] !== undefined && !/^f\d{1,6}$/.test(rest[1])))
      die(
        'roadmap status: нужен не больше чем один номер фазы, например kermach roadmap status f10. Справка — kermach roadmap --help',
        1,
      );
    return { status: true, phase: rest[1] || '' };
  }
  // t1437: check [fN] — the roadmap check without AI, the same as before a wave. A card agent may run it: it only reads the board.
  if (rest[0] === 'check') {
    if (rest.length > 2 || (rest[1] !== undefined && !/^f\d{1,6}$/.test(rest[1])))
      die(
        'roadmap check: нужен не больше чем один номер фазы, например kermach roadmap check f19. Справка — kermach roadmap --help',
        1,
      );
    return { check: true, phase: rest[1] || '' };
  }
  // t1503: stats [fN] — the table of results of finished cards. It only reads the board.
  if (rest[0] === 'stats') {
    if (rest.length > 2 || (rest[1] !== undefined && !/^f\d{1,6}$/.test(rest[1])))
      die(
        'roadmap stats: нужен не больше чем один номер фазы, например kermach roadmap stats f19. Справка — kermach roadmap --help',
        1,
      );
    return { stats: true, phase: rest[1] || '' };
  }
  // t1050: run tN — a card agent's tab in the project window, like the "Run" button; a Kermach terminal of this project is needed.
  if (rest[0] === 'run') {
    // t703: --one — a batch for one agent: card numbers in order, or --phase fN; --bg is accepted here too, anywhere.
    if (rest.includes('--one')) {
      const one = { refs: [] as string[], phase: '' };
      for (let i = 1; i < rest.length; i++) {
        const a = rest[i];
        if (a === '--one' || a === '--bg') continue;
        if (a === '--phase' && /^f\d{1,6}$/.test(rest[i + 1] || '') && !one.phase) {
          one.phase = rest[++i];
          continue;
        }
        if (/^t\d{1,6}$/.test(a) && !one.refs.includes(a)) {
          one.refs.push(a);
          continue;
        }
        die(
          `roadmap run --one: не понял аргумент ${a}. Нужны номера карт или --phase fN, например kermach roadmap run t1 t2 t3 --one [--bg]. Справка — kermach roadmap --help`,
          1,
        );
      }
      if (!one.refs.length === !one.phase)
        die(
          'roadmap run --one: нужны либо номера карт, либо --phase fN — одно из двух. Справка — kermach roadmap --help',
          1,
        );
      return { run: one.refs[0] || one.phase, one, bg: rest.includes('--bg') };
    }
    // t1060: --bg — a hidden tab, like the panel's "in the background" setting; without the flag the setting decides. t1358: --credits — a tab on API credits; the two flags go in any order.
    const fl = rest.slice(2);
    const bg = fl.includes('--bg');
    const credits = fl.includes('--credits');
    if (
      fl.length !== new Set(fl).size ||
      fl.some((a) => a !== '--bg' && a !== '--credits') ||
      !/^t\d{1,6}$/.test(rest[1] || '')
    ) {
      die(
        'roadmap run: нужен один номер карты, например kermach roadmap run t12 [--bg] [--credits]. Справка — kermach roadmap --help',
        1,
      );
    }
    return { run: rest[1], bg, ...(credits ? { credits: true } : {}) };
  }
  // t863: notes — all the words after it are the error text, there are no flags: "--force does not work" is text too.
  if (rest[0] === 'notes') {
    // t836: exactly "notes --wrong" is the "to look at" list; "--wrong something" is still error text.
    if (rest.length === 2 && rest[1] === '--wrong') return { wrong: true };
    // t868: "-" means text from standard input (probe output | kermach roadmap notes -): multi-line text in quotes is awkward in cmd and PowerShell.
    if (rest.length === 2 && rest[1] === '-') {
      const { text: raw, warn } = stdinText();
      const text = raw.trim();
      if (warn) process.stderr.write(`${warn}\n`);
      if (!text)
        die(
          'roadmap notes -: ввод пустой. Текст ошибки подайте на вход: <вывод пробы> | kermach roadmap notes -  или словами: kermach roadmap notes "текст ошибки". Справка — kermach roadmap --help',
          1,
        );
      return { notes: text };
    }
    const text = rest.slice(1).join(' ').trim();
    if (!text) die('roadmap notes: нужен текст ошибки в кавычках. Справка — kermach roadmap --help', 1);
    return { notes: text };
  }
  // t1043: close tN --done … --proof … [--used …] — a card is closed with one command: the status, the clock time, the sections.
  if (rest[0] === 'close') {
    const ref = rest[1] || '';
    if (!/^t\d{1,6}$/.test(ref))
      die(
        closeSay(
          'roadmap close: нужен номер карты, например kermach roadmap close t12 --done "…" --proof "…". Справка — kermach roadmap --help',
        ),
        1,
      );
    const o: { close: string; done?: string; proof?: string; used?: string; nofile?: string; tested?: string } = {
      close: ref,
    };
    let doneFile: string | undefined;
    for (let i = 2; i < rest.length; i++) {
      const a = rest[i];
      const v = rest[++i];
      if (!['--done', '--done-file', '--proof', '--used', '--no-file', '--tested'].includes(a))
        die(closeSay('не понял аргумент {a}. Справка — kermach roadmap --help', { a }), 1);
      if (v === undefined || !v.trim() || isFlag(v))
        die(
          a === '--no-file'
            ? closeSay(
                'после --no-file нужна причина: почему доказательства-файла нет, например --no-file "отменена: сделано в t12"',
              )
            : closeSay('после {a} нужно значение', { a }),
          1,
        );
      if (a === '--no-file') o.nofile = v.trim();
      // t2041: the result in a file — the result text stays off the process command line; it is read after parsing, so that an argument error comes first.
      else if (a === '--done-file') doneFile = v;
      else o[a.slice(2) as 'done' | 'proof' | 'used' | 'tested'] = v.trim();
    }
    if (doneFile !== undefined) {
      if (o.done)
        die(
          'roadmap close: --done и --done-file вместе не бывают: итог либо текстом, либо файлом. Карта не закрыта',
          1,
        );
      o.done = fileText(doneFile, '--done-file').trim();
      if (!o.done) die(`roadmap close: --done-file: файл ${doneFile} пустой. Карта не закрыта`, 1);
    }
    // t1638: closing without a file is for the main session only. ENV('CARD'), as in answer: a batch (KERMACH_CARD=t1,t2) and the builder are refused too.
    if (o.nofile !== undefined && ENV('CARD'))
      die(
        closeSay(
          'roadmap close --no-file: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Закрыть карту без файла может только главная сессия; агент сохраняет вывод проверки файлом и называет его в --proof',
        ),
        5,
      );
    if (o.nofile !== undefined && o.proof)
      die(closeSay('roadmap close: --proof и --no-file вместе не бывают: либо файл, либо причина, почему его нет'), 1);
    if (!o.done || (!o.proof && o.nofile === undefined))
      die(closeSay('roadmap close: нужны оба — --done "что сделано" и --proof "файл с доказательством"'), 1);
    // t1642: a wrong value is refused at once, the card is not needed yet. Whether it is required depends on the card kind: the close handler checks that.
    if (o.tested) {
      const { TESTED, testedWords, say } = require('../../plugins/roadmap/board.js');
      const t = testedWords(o.tested);
      // t1697: the allowed words are in the board language (testedWords accepts them), the Russian ones are the fallback.
      const lang = closeLang();
      const ok = TESTED.map((w: string) => (lang ? `${say(w, lang)} (${w})` : w)).join(', ');
      if (t.bad.length || !t.words.length)
        die(
          closeSay(
            'roadmap close: --tested: неверное значение {bad}. Допустимы: {ok}; несколько — через запятую. Карта не закрыта',
            { bad: t.bad.map((s: string) => `«${s}»`).join(', ') || '«»', ok },
          ),
          1,
        );
      o.tested = t.words.join(', ');
    }
    // t1333: --used goes through the same parser as the board's warnings (board.js usedWarn) — a "no" does not end up in used, it becomes a warning.
    if (o.used) {
      const bad = require('../../plugins/roadmap/board.js').usedWarn(o.used, {});
      if (bad.length)
        die(
          closeSay(
            'roadmap close: --used не разобран: {bad} — в --used только записи, которые помогли, и чем: «помогла: d<номер> — чем помогла», «чем» не меньше двух слов, несколько — через «;», например --used "помогла: d12 — нашёл ту же причину". Не помогшие записи не перечисляйте; ни одна не помогла — закройте без --used. Карта не закрыта',
            { bad: bad.map((s: string) => `«${s}»`).join(', ') },
          ),
          1,
        );
    }
    return o;
  }
  // t1628: sorting through notes without a window — for the main session and for agents: list, take, drop.
  if (rest[0] === 'note') {
    const verb = rest[1] && !rest[1].startsWith('--') ? rest[1] : 'list';
    const args = verb === rest[1] ? rest.slice(2) : rest.slice(1);
    const o: {
      note: string;
      refs: string[];
      all?: boolean;
      fresh?: boolean;
      why?: string;
      title?: string;
      phase?: string;
    } = { note: verb, refs: [] };
    if (!['list', 'take', 'drop', 'restore', 'allow'].includes(verb))
      die(
        `roadmap note: нет такого действия: ${verb}. Есть list, take, drop, restore, allow. Справка — kermach roadmap --help`,
        1,
      );
    // t1694: only the main session grants the permission to a card — ENV('CARD'), as in answer: a batch and the builder are both refused.
    if (verb === 'allow') {
      if (ENV('CARD'))
        die(
          'roadmap note allow: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD). Разрешить карте работу с заметками может только главная сессия',
          5,
        );
      const off = args.length === 2 && args[1] === '--off';
      if (!/^t\d{1,6}$/.test(args[0] || '') || (args.length !== 1 && !off))
        die(
          'roadmap note allow: нужен один номер карты, например kermach roadmap note allow t12 [--off]. Справка — kermach roadmap --help',
          1,
        );
      return { note: 'allow', refs: [], ref: args[0], off };
    }
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const val = () => {
        const v = args[++i];
        if (v === undefined || !v.trim() || isFlag(v)) die(closeSay('после {a} нужно значение', { a }), 1);
        return v.trim();
      };
      if (verb === 'list' && a === '--all') o.all = true;
      else if (verb === 'list' && a === '--new') o.fresh = true;
      else if (verb === 'drop' && a === '--why') o.why = val();
      else if (verb === 'take' && a === '--title') o.title = val();
      else if (verb === 'take' && a === '--phase') {
        const v = val();
        if (!/^f\d{1,6}$/.test(v)) die('--phase: номер фазы, например f2', 1);
        o.phase = v;
      } else if (verb !== 'list' && /^d\d{1,6}(,\s*d\d{1,6})*$/.test(a))
        o.refs.push(...a.split(',').map((s) => s.trim()));
      else die(`не понял аргумент ${a}. Справка — kermach roadmap --help`, 1);
    }
    if (verb !== 'list' && !o.refs.length)
      die(`roadmap note ${verb}: нужен номер заметки, например d12. Справка — kermach roadmap --help`, 1);
    if (verb === 'drop' && o.refs.length > 1) die('roadmap note drop: одна заметка за раз: у каждой своя причина', 1);
    if (verb === 'restore' && o.refs.length > 1) die('roadmap note restore: одна заметка за раз', 1);
    if (verb === 'drop' && !o.why) die('roadmap note drop: нужна причина: --why "почему снята"', 1);
    return o;
  }
  // find "words": the cards by words. It only reads the board, so a card agent may run it; no words is refused in the board language.
  // The refusal of an unknown flag is in the board language, so it is said when the board is read.
  if (rest[0] === 'find') return { find: rest.slice(1).join(' '), badFlag: rest.slice(1).find(isFlag) };
  // goal [gN]: the goal of the project. It only reads, so a card agent may run it; a wrong argument is refused in the board language.
  if (rest[0] === 'goal')
    return {
      goalId: rest[1] || '',
      badArgs: rest.length > 2 || (rest[1] !== undefined && !/^g\d{1,6}$/.test(rest[1])),
    };
  if (rest[0] !== 'new') die(`нет такой команды: roadmap ${rest[0]}. Справка — kermach roadmap --help`, 1);
  const kind = rest[1];
  if (kind !== 't' && kind !== 'd')
    die(
      'roadmap new: нужен вид — t (карта) или d (решение, тупик, договорённость или заметка). Справка — kermach roadmap --help',
      1,
    );
  const o: {
    kind: 't' | 'd';
    from_note?: string[];
    title?: string;
    phase?: string;
    card?: string;
    type?: string;
    files?: string[];
    how?: string;
    agent?: string;
    error?: string;
    text?: string;
    why?: string;
    verify?: string;
    check_run?: string;
    check_by?: string;
    check_heavy?: boolean;
    priority?: string;
    priority_why?: string;
    complexity?: string;
    complexity_why?: string;
    // The value of --goal of a card: numbers of conditions. The --goal of a new phase is its text, o.goal.
    conditions?: string;
    bug_phase?: string;
    bug_by?: string;
    stack?: string[];
    global?: boolean;
  } = { kind };
  const words = [];
  let textFile = false;
  for (let i = 2; i < rest.length; i++) {
    const a = rest[i];
    // The next flag is not a value: it was left out. A sentence that begins like a flag, and -h and --help, are values.
    const val = () => {
      const v = rest[++i];
      if (v === undefined || isFlag(v)) die(closeSay('после {a} нужно значение', { a }), 1);
      return v;
    };
    // A command, a word of a list and a file name do not begin with a dash: the value was left out and this is the next flag.
    const notFlag = (v: string) => {
      if (v.trim().startsWith('-')) die(closeSay('после {a} нужно значение', { a }), 1);
      return v;
    };
    if (a === '--phase' && kind === 't') {
      const v = val();
      if (!/^f\d{1,6}$/.test(v)) die('--phase: номер фазы, например f2', 1);
      o.phase = v;
    } else if (a === '--card' && kind === 'd') {
      const v = val();
      if (!/^t\d{1,6}$/.test(v)) die('--card: номер карты, например t12', 1);
      o.card = v;
    }
    // t1043: a record or card is ready with one command — board.create checks the fields, a wrong value is refused with a message.
    else if (kind === 'd' && (a === '--type' || a === '--how' || a === '--agent' || a === '--error'))
      o[a.slice(2) as 'type' | 'how' | 'agent' | 'error'] = val().trim();
    // t698: --global writes global: yes (the Russian word) into the header. The shared base where such a record went was removed in t1685 — the field is only data now.
    else if (a === '--global' && kind === 'd') o.global = true;
    else if (a === '--stack' && kind === 'd')
      o.stack = val()
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    else if (a === '--files')
      o.files = notFlag(val())
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    else if (a === '--text') {
      if (textFile) die('roadmap new: --text и --text-file вместе не бывают: текст либо словами, либо файлом', 1);
      o.text = val().trim();
    }
    // t2041: --text-file path (or "-" for standard input) — a long text in a file, not on the process command line.
    else if (a === '--text-file') {
      if (o.text !== undefined)
        die('roadmap new: --text и --text-file вместе не бывают: текст либо словами, либо файлом', 1);
      const v = val();
      if (!v.trim()) die(closeSay('после {a} нужно значение', { a }), 1);
      textFile = true;
      o.text = fileText(v, '--text-file').trim();
      if (!o.text) die(`roadmap new: --text-file: файл ${v} пустой`, 1);
    }
    // t1439: the "Why" and "How to check" fields of a card. Not o.check: that is the name of the subcommand roadmap check.
    else if (a === '--why' && kind === 't') o.why = val().trim();
    else if (a === '--check' && kind === 't') o.verify = val().trim();
    // The header keys about the check (plugins/roadmap/head-keys.js); the word of --check-by is checked when the board language is known.
    else if ((a === '--check-run' || a === '--check-by') && kind === 't') {
      const v = notFlag(val()).trim();
      if (!v) die(closeSay('после {a} нужно значение', { a }), 1);
      o[a === '--check-run' ? 'check_run' : 'check_by'] = v;
    } else if (a === '--check-heavy' && kind === 't') o.check_heavy = true;
    // The conditions of the goal (the header key goal); they are checked against the goal when the board is known.
    else if (a === '--goal' && kind === 't') {
      o.conditions = notFlag(val()).trim();
      if (!o.conditions) die(closeSay('после {a} нужно значение', { a }), 1);
    }
    // The header keys about the order of the cards, from the same table; their words too are checked by the board language.
    else if (
      (a === '--priority' || a === '--priority-why' || a === '--complexity' || a === '--complexity-why') &&
      kind === 't'
    ) {
      const v = notFlag(val()).trim();
      if (!v) die(closeSay('после {a} нужно значение', { a }), 1);
      o[a.slice(2).replace('-', '_') as 'priority' | 'priority_why' | 'complexity' | 'complexity_why'] = v;
    }
    // t1628: a card from notes: the notes get its number in taken within the same command. The title and text come from the notes, if not given.
    else if (a === '--from-note' && kind === 't') {
      const v = val()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const bad = v.find((s) => !/^d\d{1,6}$/.test(s));
      if (bad || !v.length) die(`--from-note: номера заметок через запятую, например d12,d14, а не «${bad || ''}»`, 1);
      o.from_note = v;
    }
    // t1637: a card fixes something already accepted — the phase in which the error was accepted and who found it. The word may be in any board language, and in the file it will be in the board language.
    else if (a === '--bug-phase' && kind === 't') {
      const v = val().trim();
      if (!/^f\d{1,6}$/.test(v))
        die(`--bug-phase: номер фазы, в которой ошибка была принята, например f2, а не «${v}»`, 1);
      o.bug_phase = v;
    } else if (a === '--bug-by' && kind === 't') {
      const v = val().trim();
      const { BUG_BY, bugByWord } = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'board.js'));
      o.bug_by = bugByWord(v);
      if (!o.bug_by) die(`--bug-by: кто нашёл ошибку: ${BUG_BY.join(', ')}, а не «${v}»`, 1);
    }
    // A flag is one word with -- in front; a quoted title with a space ("--force does not work") and --help are words of the title.
    else if (isFlag(a)) die(`не понял аргумент ${a}. Справка — kermach roadmap --help`, 1);
    else words.push(a);
  }
  o.title = words.join(' ').trim();
  if (!o.title && !o.from_note)
    die(`roadmap new ${kind}: нужен заголовок в кавычках. Справка — kermach roadmap --help`, 1);
  // "Who found it" without a phase is allowed: the phase is sometimes unclear. A phase without "who" is not: the count by phase could not say who found it.
  if (o.bug_phase && !o.bug_by) die('--bug-phase: нужен и --bug-by — кто нашёл ошибку', 1);
  return o;
}

const MAX_LINES = 40;
const cut = (s: string, n: number) => {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

/**
 * The notes for sorting without a window (t1628): new ones first, up to 40 lines; --all — all of them with their state; --new (t1683) — all new ones without cutting, which the acceptance refers to.
 */
function noteLines(board: any, b: any, all: boolean, whole: boolean = false): string[] {
  const notes = b.decisions
    .filter((d: any) => d.type === 'заметка')
    .sort((x: any, y: any) => (y.date || '').localeCompare(x.date || '') || y.num - x.num);
  const fresh = notes.filter((d: any) => board.noteState(d) === 'новая');
  const mark = (d: any) =>
    d.cancelled
      ? `снята ${d.cancelled}: ${cut(d.dropWhy, 60) || 'причины нет'}`
      : d.taken
        ? `взята в ${d.taken}`
        : 'новая';
  const show = all ? notes : whole ? fresh : fresh.slice(0, MAX_LINES);
  const out = [`Заметок: новых ${fresh.length}, всего ${notes.length}`];
  for (const d of show)
    out.push(`${d.id}${all ? ` [${mark(d)}]` : ''} ${cut(d.title, 90)}${d.card ? ` (${d.card})` : ''}`);
  // t1702: only the list of new notes is cut — the hint points to all new ones (--new), not to all notes including taken and dropped ones (--all).
  if (show.length < (all ? notes : fresh).length)
    out.push(`и ещё ${fresh.length - show.length} новых: kermach roadmap note --new`);
  return out;
}

/** The first line of the question of a card that is waiting for an answer: the line starting with the Russian word for "Question" in the text, else the first non-empty line of the "Done" field, else the title. */
function question(c: any) {
  const line = String(c.body || '')
    .split('\n')
    .find((l) => /^Вопрос/.test(l));
  return cut((line || c.fields.done || c.title).replace(/^Вопрос[^:]*:\s*/, ''), 110);
}

/** The findings of a phase review: the last card by number with kind: review (the Russian word); its "Done" field holds the findings. */
function review(b: any, f: any) {
  const rv = f.cards
    .map((id: string) => b.cards.find((c: any) => c.id === id))
    .filter((c: any) => c && c.kind === 'ревью')
    .sort((x: any, y: any) => x.num - y.num)
    .pop();
  if (!rv) return '';
  return rv.status === 'готово'
    ? `  ревью ${rv.id}: ${cut(rv.fields.done, 120) || '—'}`
    : `  ревью ${rv.id}: ${rv.status}`;
}

/** t1328: a short summary of the board. @param b the result of board.read @param [only] fN — one phase, without folding
 */
function statusLines(b: any, only?: string): string[] {
  const cards = b.cards;
  const count = (s: string) => cards.filter((c: any) => c.status === s).length;
  const phases = only ? b.phases.filter((f: any) => f.id === only) : b.phases;
  if (only && !phases.length) return [`фазы ${only} на доске нет`];
  const scope = new Set(phases.flatMap((f: any) => f.cards));
  const mine = cards.filter((c: any) => scope.has(c.id));
  const out = [];
  const stat = (list: any[]) =>
    ['готово', 'в работе', 'ждёт ответа', 'на проверке', 'на ревью', 'пауза', 'в очереди']
      .map((s) => [s, list.filter((c) => c.status === s).length])
      .filter((x) => x[1])
      .map((x) => `${x[0]} ${x[1]}`)
      .join(', ');
  out.push(
    only
      ? `Фаза ${only}: ${stat(mine)}`
      : `Доска: фаз ${phases.length}, карт ${cards.length} (${stat(cards)}); во «Входящих» ${b.inbox.length}`,
  );

  const done = (f: any) =>
    f.cards.length > 0 &&
    f.cards.every((id: string) => (cards.find((c: any) => c.id === id) || {}).status === 'готово');
  const closed = only ? [] : phases.filter((f: any) => done(f) && f.status === 'готова');
  for (const f of phases.filter((x: any) => !closed.includes(x))) {
    const own = f.cards.map((id: string) => cards.find((c: any) => c.id === id)).filter(Boolean);
    out.push(
      `${f.id} ${cut(f.title, 40)} [${f.status}]: ${own.filter((c: any) => c.status === 'готово').length}/${own.length} готово`,
    );
    const rv = review(b, f);
    if (rv && (only || !done(f))) out.push(rv);
  }
  if (closed.length) out.push(`Закрыты полностью: ${closed.map((f: any) => `${f.id} (${f.cards.length})`).join(', ')}`);

  const waits = mine.filter((c: any) => c.status === 'ждёт ответа');
  out.push(waits.length ? 'Ждут ответа:' : 'Ждут ответа: нет');
  for (const c of waits) out.push(`  ${c.id} ${cut(c.title, 50)} — ${question(c)}`);
  const work = mine.filter((c: any) => c.status === 'в работе');
  out.push(work.length ? 'В работе:' : 'В работе: нет');
  for (const c of work) out.push(`  ${c.id} ${cut(c.title, 70)}`);

  if (out.length > MAX_LINES) {
    const extra = out.length - (MAX_LINES - 1);
    out.length = MAX_LINES - 1;
    out.push(`… ещё ${extra} строк — kermach roadmap status fN`);
  }
  return out;
}

let cardCopyCache: { home: string; copy: string } | null | undefined;
/**
 * The command is called from a copy of the project whose board KERMACH_BOARD names: the core gives it to the tab of a card, in a copy too (terminals/service.ts
 * openCardInCopy). The board is then the one of the project, and the files are the ones of the copy. null: as without the variable; so it is
 * in the project itself, in a copy of another project and under a nearer board. A board that is not there is a refusal in a copy: a card done only there is lost.
 */
function cardCopy(): { home: string; copy: string } | null {
  if (cardCopyCache !== undefined) return cardCopyCache;
  cardCopyCache = null;
  const named = String(ENV('BOARD') || '').trim();
  const home =
    /[\\/]\.kermach[\\/]roadmap[\\/]?$/.test(named) && path.isAbsolute(named) ? path.resolve(named, '..', '..') : '';
  if (!home) return null;
  const isDir = (d: string) => fs.statSync(d, { throwIfNoEntry: false })?.isDirectory() === true;
  const real = (d: string) => {
    try {
      return fs.realpathSync.native(d);
    } catch {
      return d;
    }
  };
  for (let d = process.cwd(); path.dirname(d) !== d; d = path.dirname(d)) {
    let git = '';
    try {
      git = fs.readFileSync(path.join(d, '.git'), 'utf8');
    } catch {
      /* .git is a folder, or there is none: not a copy */
    }
    if (/^gitdir:.*[\\/]worktrees[\\/][^\\/]+\s*$/m.test(git)) {
      if (!isDir(named))
        die(
          `доски «Роадмапа» нет: KERMACH_BOARD ведёт в ${named}, а такой папки нет. Команду вызвали из копии проекта: запись только в копию человек не увидит, поэтому ничего не записано`,
          3,
        );
      const { copyAt } = require(path.join(__dirname, '..', '..', 'dist', 'main', 'worktree.js'));
      // The system may give the current folder by its real path, while the project is known by a link.
      const copy = copyAt(home, d) || copyAt(real(home), real(d));
      if (copy) return (cardCopyCache = { home, copy });
    }
    if (isDir(path.join(d, '.kermach', 'roadmap'))) return null;
  }
  return null;
}

/**
 * The project folder with the board: from the current folder upward to the first one that has .kermach\roadmap, or one of other folders there.
 * From a copy, in the tab of a card, the project itself (cardCopy).
 */
function boardProject(folders = ['roadmap']): string {
  const at = cardCopy();
  if (at) return at.home;
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    for (const folder of folders)
      try {
        if (fs.statSync(path.join(d, '.kermach', folder)).isDirectory()) return d;
      } catch {
        /* not here — go up */
      }
    if (path.dirname(d) === d) return '';
  }
}

/**
 * Files of a copy whose freshness proves nothing (t1669, d688): they are tracked by git and have not changed since the copy was made.
 * Git wrote them into the copy at the moment of creation, so the file time is the time of the copy, not of the work. The base is the snapshot
 * commit of the project's unsaved edits (the first commit of the branch after the common base with the project) or the common base itself.
 * If git does not answer, the check is empty (nothing counts as stale), as it was before t1669.
 * @param copy the copy folder @param main the main project folder
 */
function copyStale(copy: string, main: string): (file: string) => boolean {
  const none = () => false;
  try {
    const { gitExe } = require(path.join(__dirname, '..', '..', 'dist', 'main', 'find-program.js'));
    const g = gitExe();
    const run = (cwd: string, a: string[]) => {
      const r = cp.spawnSync(g.file, [...g.pre, '-c', 'core.quotePath=false', ...a], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
        timeout: 30000,
      });
      if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr || r.error}`);
      return String(r.stdout || '');
    };
    const mainHead = run(main, ['rev-parse', 'HEAD']).trim();
    const fork = run(copy, ['merge-base', 'HEAD', mainHead]).trim();
    let base = fork;
    const first = (run(copy, ['rev-list', '--first-parent', '--reverse', `${fork}..HEAD`]).split('\n')[0] || '').trim();
    if (first) {
      // git log converts the message by the settings and the locale, so one that is not known in UTF-8 is read from the commit itself
      // (snapshotsOf in main/worktree.ts).
      const ask = ['log', '-1', '--no-show-signature', '--encoding=UTF-8', '--format=%P%n%ae%n%s', first];
      const [par = '', mail = '', subj = ''] = run(copy, ask).split('\n');
      const isSnapshot = (text: string) => text.startsWith('Kermach: несохранённые правки проекта перед копией');
      const raw = () => {
        const text = run(copy, ['cat-file', 'commit', first]);
        return text.slice(text.indexOf('\n\n') + 2);
      };
      if (par.trim() === fork && mail.trim() === 'copy@kermach.local' && (isSnapshot(subj) || isSnapshot(raw())))
        base = first;
    }
    const z = (out: string) => out.split('\0').filter(Boolean);
    const changed = new Set(z(run(copy, ['diff', '--name-only', '-z', base])));
    const tracked = new Set(z(run(copy, ['ls-files', '-z'])));
    const key = (f: string) => (process.platform === 'win32' ? f.toLowerCase() : f);
    const root = key(path.resolve(copy));
    return (file) => {
      const abs = path.resolve(file);
      if (!key(abs).startsWith(root + path.sep)) return false;
      const rel = abs
        .slice(root.length + 1)
        .split(path.sep)
        .join('/');
      return tracked.has(rel) && !changed.has(rel);
    };
  } catch {
    return none;
  }
}

/**
 * The main project folder, when the command is called from a copy (t1638): the copy's .git is a file with the line "gitdir: <project>/.git/worktrees/<name>".
 * The launch record and the reviewer's grades lie under the main project, a copy has none. Not a copy: ''.
 * In the tab of a card in a copy (cardCopy) it is the project of its board, which may be a linked working folder itself.
 */
function copyMain(project: string) {
  const at = cardCopy();
  if (at) return project === at.copy ? at.home : '';
  try {
    const m = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/m.exec(
      fs.readFileSync(path.join(project, '.git'), 'utf8'),
    );
    return m ? path.resolve(project, m[1]) : '';
  } catch {
    return ''; /* .git is a folder, or there is none: not a copy */
  }
}

/**
 * The permission for a card to work with notes (t1694): the key notes: yes (the Russian word) in the card header and a fingerprint in notes-allow.json in the plugin's data folder.
 * Only kermach roadmap note allow from the main session writes the fingerprint: an agent that writes notes: yes into its own card gets no fingerprint.
 * As with answers.json, this guards against an agent's mistake, not against deceit: the same Windows user can write the file by hand.
 */
const NOTES_ALLOW = 'notes-allow.json';
function notesAllowSha(project: string, ref: string) {
  const key = process.platform === 'win32' ? path.resolve(project).toLowerCase() : path.resolve(project);
  return crypto.createHash('sha1').update(`${key}|${ref}|notes: да`).digest('hex');
}
function notesAllowFile(): string {
  const { DATA_DIR } = protocol();
  return path.join(DATA_DIR, 'plugins-data', 'roadmap', NOTES_ALLOW);
}
function notesAllowRead(): Record<string, { at: string; where: string }> {
  try {
    const f = notesAllowFile();
    if (fs.statSync(f).size > 1024 * 1024) return {};
    const o = JSON.parse(fs.readFileSync(f, 'utf8'));
    return o && o.items && typeof o.items === 'object' && !Array.isArray(o.items) ? o.items : {};
  } catch {
    return {}; /* no file or a broken one — no permissions */
  }
}
/** The value of notes in the card header, from the file text: '' — there is no key. */
function notesHead(text: string) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const h = m && /^notes:[ \t]*(.*?)[ \t]*$/m.exec(m[1]);
  return h ? h[1].toLowerCase() : '';
}
/**
 * A refusal for a card agent in take, drop, restore and new t --from-note (t1694). Without KERMACH_CARD it is the main session and passes as before.
 * With it, it passes only if every card of the tab (for a t1,t2 batch, all of them) is a tN with notes: yes and the main session's fingerprint.
 */
function notesGuard(project: string, what: string) {
  const raw = String(ENV('CARD') || '').trim();
  if (!raw) return;
  const own = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const home = copyMain(project) || project;
  const items = notesAllowRead();
  const ok =
    own.length > 0 &&
    own.every((ref) => {
      if (!/^t\d{1,6}$/.test(ref)) return false;
      let text = '';
      try {
        text = fs.readFileSync(path.join(home, '.kermach', 'roadmap', `${ref}.md`), 'utf8');
      } catch {
        return false;
      }
      return notesHead(text) === 'да' && Object.hasOwn(items, notesAllowSha(home, ref));
    });
  if (!ok)
    die(
      `roadmap ${what}: нет доступа — команду вызвал агент карты (вкладка с KERMACH_CARD=${raw}). Брать и снимать заметки и заводить карту из заметки — дело главной сессии. Нашли, что заметка уже сделана или не нужна, — напишите это в «Что сделано» своей карты. Карте, которой это поручено, главная ставит разрешение: kermach roadmap note allow tN`,
      5,
    );
}
/**
 * A card is closed from a copy: its proofs go to the project, and the words of the card name them there (plugins/roadmap/copy-proofs.js).
 * Not brought: a refusal, the card stays as it was. The answer is the project, whose board gets the card.
 */
function proofsHome(at: { home: string; copy: string }, board: any, o: any): string {
  const card = board.oneCard(at.home, o.close);
  if (!card) return at.home;
  const proofs = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'copy-proofs.js'));
  const no = (ru: string, vars: Record<string, string>) =>
    die(closeSay('карта не закрыта: {why}', { why: closeSay(ru, vars) }), 4);
  let r: any;
  try {
    const words = { done: o.done, proof: o.proof, used: o.used };
    r = proofs.closeWords({ ...at, card, cwd: process.cwd(), stale: copyStale(at.copy, at.home), words });
  } catch (e) {
    return no(
      'доказательства из копии не попали в проект: {err}. Что сделать: устраните причину и закройте карту снова',
      {
        err: String(e instanceof Error ? e.message : e),
      },
    );
  }
  if ('many' in r)
    return no(
      'в доказательствах карты {n} файлов или больше 1 ГБ — столько из копии в проект не переносится. Что сделать: оставьте в {dir} только доказательства, до {max} файлов, и закройте карту снова',
      { n: String(r.many), dir: `.kermach/proofs/${card.id}/`, max: String(proofs.MAX_FILES) },
    );
  Object.assign(o, r.words);
  return at.home;
}

/** note allow tN [--off] (t1694): notes: yes in the card header and a fingerprint; --off removes both. */
function notesAllow(project: string, ref: string, off: boolean) {
  const file = path.join(project, '.kermach', 'roadmap', `${ref}.md`);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return die(`roadmap note allow: карты ${ref} на доске нет: ${file}`, 4);
  }
  const m = /^---(\r?\n)([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return die(`roadmap note allow: у карты ${ref} нет шапки между строками ---`, 4);
  const eol = m[1];
  const head = m[2].split(/\r?\n/).filter((l) => !/^notes:/.test(l));
  if (!off) head.push('notes: да');
  const next = `---${eol}${head.join(eol)}${eol}---${text.slice(m[0].length)}`;
  const f = notesAllowFile();
  const items = notesAllowRead();
  const sha = notesAllowSha(project, ref);
  if (off) delete items[sha];
  else items[sha] = { at: new Date().toISOString(), where: `${project}|${ref}` };
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const ftmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(ftmp, JSON.stringify({ items }, null, 1) + '\n', 'utf8');
  fs.renameSync(ftmp, f);
  if (next !== text) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, next, 'utf8');
    fs.renameSync(tmp, file);
  }
  process.stdout.write(
    `${clean(off ? `${ref}: разрешение на работу с заметками снято` : `${ref}: работа с заметками разрешена — notes: да в шапке, отпечаток в ${f}`)}\n`,
  );
}

/**
 * The start of a card's last run (t1638): close may have no window, so the record comes from the data folder, from the Roadmap plugin's bag
 * (run-state.json, and settings.json for older programs — see below): runs and solo under the project key, as key in main.js. No record, or an unreadable file: 0, and the rule falls back to created.
 */
function runStarted(project: string, id: string) {
  try {
    const { DATA_DIR } = protocol();
    // t1870: the launch records are in plugins-data\roadmap\run-state.json; the program before t1870 and the probes keep them in settings.json. The latest start is taken.
    const bagOf = (f: string, pick: (j: any) => any) => {
      try {
        return pick(JSON.parse(fs.readFileSync(f, 'utf8'))) || {};
      } catch {
        return {};
      }
    };
    const bags = [
      bagOf(path.join(DATA_DIR, 'plugins-data', 'roadmap', 'run-state.json'), (j) => j),
      bagOf(path.join(DATA_DIR, 'settings.json'), (j) => j.pluginSettings.roadmap),
    ];
    const key = process.platform === 'win32' ? path.resolve(project).toLowerCase() : path.resolve(project);
    return Math.max(
      0,
      ...bags.flatMap((bag) =>
        ['runs', 'solo'].map((n) => Number(bag[n] && bag[n][key] && bag[n][key][id] && bag[n][key][id].started) || 0),
      ),
    );
  } catch {
    return 0;
  }
}

/** The time of the last reviewer grade file .kermach/grades/tN-K.md (t1638): if the card was sent back, a new round starts from it. None — 0. */
function lastGrade(project: string, id: string) {
  const dir = path.join(project, '.kermach', 'grades');
  let at = 0;
  try {
    for (const n of fs.readdirSync(dir)) {
      if (new RegExp(`^${id}-\\d+\\.md$`).test(n)) at = Math.max(at, fs.statSync(path.join(dir, n)).mtimeMs);
    }
  } catch {
    /* no grades */
  }
  return at;
}

/**
 * The lines of the roadmap check (t1437): the errors one by one and the total as the last line; no errors — a single line.
 * @param board the module board.js @param b the board
 */
function checkLines(board: any, b: any, phase: string = '') {
  const found = board.checkBoard(b, phase ? { phase } : {});
  const lang = (b && b.lang) || '';
  // t1818: on a uk, en or de board the lines come from the board dictionary (keys roadmap.check.*, the same as the panel's window.js checkWhy); a Russian board uses reason from board.js.
  const say = (key: string, ru: string, v: Record<string, string | number> = {}) => {
    let t = ru;
    if (lang) {
      try {
        if (!closeDict[lang])
          closeDict[lang] = JSON.parse(
            fs.readFileSync(path.join(__dirname, '..', '..', 'plugins', 'translate', `${lang}.json`), 'utf8'),
          );
        t = closeDict[lang][`roadmap.check.${key}`] || ru;
      } catch {
        /* no dictionary — Russian */
      }
    }
    return t.replace(/\{(\w+)\}/g, (m, n) => (n in v ? String(v[n]) : m));
  };
  const why = (x: any) => {
    if (!lang) return x.reason;
    const v = {
      phase: x.phase,
      id: x.id,
      dep: x.dep || '',
      ring: Array.isArray(x.ring) ? [...x.ring, x.ring[0]].join(' → ') : '',
      n: x.n || 0,
      all: x.all || 0,
    };
    return say(x.code, x.reason, v);
  };
  const where = phase ? say('cliPhase', 'фаза {phase}', { phase }) : say('cliOpen', 'незаконченные фазы');
  if (!found.length) return [say('cliNone', 'Проверка роадмапа ({where}): ошибок нет.', { where })];
  return [
    ...found.map((x: any) => `- ${why(x)}`),
    say(
      'cliSum',
      'Проверка роадмапа ({where}): ошибок {n}. Волна фазы с ошибками не стартует, пока человек не нажмёт «запускать всё равно» в панели «Роадмапа».',
      { where, n: found.length },
    ),
  ];
}

/**
 * The lines of the roadmap check and what follows them about the keys goal of the cards (goal.js). ok is false when there are
 * errors of either kind; the errors of the keys alone do not stand under the line "no errors".
 */
function goalCheck(board: any, project: string, b: any, phase: string = ''): { lines: string[]; ok: boolean } {
  const goal = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'goal.js'));
  const links = goal.links(b, goal.read(project), phase);
  const lines = checkLines(board, b, phase);
  const ok = lines.length === 1;
  return { lines: [...(ok && !links.ok ? [links.first] : lines), ...links.lines], ok: ok && links.ok };
}

/**
 * A card's row for the results table (t1503). The board itself collects the data: agent, model, effort, kind, tries: (t1440) and checked: (t1330) in the header of a finished card.
 * For claude the model and effort are empty — the size.js tier from the card text as it is now (as in the accept.js summary), marked "size.js": at the time of the run it may have been different.
 * Sent back by the reviewer means checked: round 2 or higher, or the Russian "needs rework" verdict. From the first attempt means tries: 1 and the reviewer did not send it back.
 * @param c the card @param size the module size.js
 */
function statsRow(
  c: any,
  size: any,
): { kind: string; agent: string; pick: string; tries: number; back: boolean; first: boolean } {
  const agent =
    String(c.agent || 'claude')
      .trim()
      .toLowerCase() || 'claude';
  const model = String(c.model || '').trim(),
    effort = String(c.effort || '').trim();
  const human =
    String((c.extra && c.extra.pick) || '')
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е') === 'человек';
  let pick = [model, effort].filter(Boolean).join(' ');
  if (!pick) {
    const st = size.stepOf(c);
    pick = st ? `${st.model} ${st.effort} (size.js)` : 'по умолчанию';
  }
  if (human) pick += ' (человек)';
  const n = Number(String((c.extra && c.extra.tries) || '').trim());
  const tries = Number.isInteger(n) && n >= 1 ? n : 0;
  const ch = String((c.extra && c.extra.checked) || '');
  const round = Number((/круг (\d+)/.exec(ch) || [])[1] || 0);
  const back = round > 1 || /^нужна доработка/.test(ch.trim());
  return { kind: String(c.kind || '').trim() || 'сделать', agent, pick, tries, back, first: tries === 1 && !back };
}

/**
 * The second table of kermach roadmap stats (t1637): errors in what was already accepted — by the phase where the error was accepted, how many and who found them.
 * It counts cards with a bug_phase or bug_by mark in any status: the error is already found even if the card is still queued.
 * @param b the board @param kinds who found it, board.BUG_BY
 */
function bugLines(b: any, kinds: string[], phase: string = ''): string[] {
  const where = phase ? `фаза ${phase}` : 'вся доска';
  const marked = b.cards.filter((c: any) => (phase ? c.bug_phase === phase : c.bug_phase || c.bug_by));
  const out = [];
  if (!marked.length) out.push(`Ошибки в принятом (${where}): отмеченных карт нет.`);
  else {
    const NONE = 'фаза не ясна';
    const by: Map<string, any[]> = new Map();
    for (const c of marked) {
      const k = c.bug_phase || NONE;
      by.set(k, [...(by.get(k) || []), c]);
    }
    const order = [...by.keys()].sort((x, y) =>
      x === NONE ? 1 : y === NONE ? -1 : Number(x.slice(1)) - Number(y.slice(1)),
    );
    const head = ['фаза', 'ошибок', ...kinds, 'кто не указан'];
    const table = [
      head,
      ...order.map((k) => {
        const list = by.get(k) || [];
        return [
          k,
          list.length,
          ...kinds.map((w) => list.filter((c) => c.bug_by === w).length),
          list.filter((c) => !c.bug_by).length,
        ].map(String);
      }),
    ];
    const w = head.map((_, i) => Math.max(...table.map((r) => r[i].length)));
    out.push(`Ошибки в принятом (${where}): отмеченных карт ${marked.length}.`);
    for (const r of table)
      out.push(
        r
          .map((x, i) => (i ? x.padStart(w[i]) : x.padEnd(w[i])))
          .join('  ')
          .trimEnd(),
      );
    out.push('Фаза — где ошибка была принята, а не фаза самой карты. Считаются карты в любом статусе.');
    if (by.has(NONE)) out.push(`Фаза не ясна: ${(by.get(NONE) || []).map((c) => c.id).join(', ')}.`);
  }
  // A typo in a mark hides a card from the count: it gives a warning instead of an error. Without this line the number would just be smaller.
  for (const x of b.warnings.filter((y: any) => /^bug_(phase|by):/.test(y.reason)))
    out.push(`замечание: ${x.file}: ${x.reason}`);
  return out;
}

/**
 * kermach roadmap stats [fN] (t1503): finished cards by kind, agent, model and effort — cards, from the 1st attempt, from the 2nd and later, sent back by the reviewer, without tries:.
 * @param b the board @param size the module size.js
 */
function statsLines(b: any, size: any, phase: string = ''): string[] {
  const done = b.cards.filter((c: any) => c.status === 'готово' && (!phase || c.phase === phase));
  const where = phase ? `фаза ${phase}` : 'вся доска';
  if (!done.length) return [`Таблица итогов (${where}): готовых карт нет — считать нечего.`];
  const by: Map<
    string,
    { kind: string; agent: string; pick: string; all: number; first: number; later: number; back: number; none: number }
  > = new Map();
  for (const c of done) {
    const r = statsRow(c, size);
    const key = `${r.kind}\u0000${r.agent}\u0000${r.pick}`;
    const g = by.get(key) || {
      kind: r.kind,
      agent: r.agent,
      pick: r.pick,
      all: 0,
      first: 0,
      later: 0,
      back: 0,
      none: 0,
    };
    g.all++;
    if (r.first) g.first++;
    if (r.tries > 1) g.later++;
    if (!r.tries) g.none++;
    if (r.back) g.back++;
    by.set(key, g);
  }
  const rows = [...by.values()].sort(
    (x, y) =>
      x.kind.localeCompare(y.kind) || y.all - x.all || x.agent.localeCompare(y.agent) || x.pick.localeCompare(y.pick),
  );
  const head = [
    'вид',
    'агент',
    'модель и усилие',
    'карт',
    'с 1-й попытки',
    'со 2-й и выше',
    'вернул проверяющий',
    'без tries',
  ];
  const table = [
    head,
    ...rows.map((g) => [g.kind, g.agent, g.pick, g.all, g.first, g.later, g.back, g.none].map(String)),
  ];
  const w = head.map((_, i) => Math.max(...table.map((r) => r[i].length)));
  const out = [`Таблица итогов (${where}): готовых карт ${done.length}.`];
  for (const r of table)
    out.push(
      r
        .map((x, i) => (i >= 3 ? x.padStart(w[i]) : x.padEnd(w[i])))
        .join('  ')
        .trimEnd(),
    );
  out.push(
    'С 1-й попытки — tries: 1 и проверяющий не возвращал. Вернул проверяющий — в checked: круг 2 и выше или «нужна доработка».',
  );
  out.push(
    '«(size.js)» — модели в карте нет, ярус посчитан по тексту карты сейчас. Без tries — карту запускали до t1440 или не программой.',
  );
  return out;
}

/**
 * The "for the human to check" list (t1644): the source is the lines in the phase files, parsed by board.js. It is not cut: a hidden tail would again become a forgotten debt.
 * @param b the board @param all closed ones too
 */
function humanLines(b: any, all: boolean): string[] {
  const parts = b.phases.flatMap((f: any) => f.human || []);
  const open = parts.filter((h: any) => h.state === 'open').length;
  const lines = [
    open
      ? `Проверить человеку: открыто ${open}, закрыто ${parts.length - open}`
      : `Проверить человеку: открытых нет, закрыто ${parts.length}`,
  ];
  for (const f of b.phases) {
    const rows = (f.human || []).filter((h: any) => all || h.state === 'open');
    if (!rows.length) continue;
    lines.push('', `${f.id} ${f.title}`);
    for (const h of rows)
      lines.push(
        `  ${h.id}  ${h.text}${h.state === 'done' ? ` — проверил ${h.date}` : h.state === 'skip' ? ` — не нужно ${h.date}: ${h.why}` : ''}`,
      );
  }
  if (open)
    lines.push('', 'Отметить: kermach roadmap human fN.K --done или kermach roadmap human fN.K --skip "причина"');
  return lines;
}

/**
 * The remark about a new card of a phase on a board that asks for checks, or '': made without a command and a reason,
 * the card would hold the wave back.
 */
function uncheckedNote(board: any, b: any, id: string): string {
  const made = b.cards.find((c: any) => c.id === id);
  const why = made ? board.lacksCheck(b, made) : '';
  return why && `замечание: ${why}`;
}

/** kermach roadmap new (t684, t804): board.create hands out the number, the same as the button in the window; it prints the number, the path and the "looks like" hint. */
async function roadmap(o: any) {
  // The goals lie beside the board, not in it: they are read without a board too. The nearest project counts: one inside another may have
  // goals of its own and no board.
  let project = boardProject(o.goalId === undefined ? undefined : ['roadmap', 'goals']);
  if (!project)
    die(
      `доски «Роадмапа» нет: ни в ${process.cwd()}, ни выше нет папки .kermach\\roadmap. Откройте в Kermach окно проекта → «Роадмап» → «Составить роадмап»`,
      3,
    );
  // The script lies in bin\lib and the board in plugins\roadmap of the same tree: in src and in the built program alike.
  const board = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'board.js'));
  // t1423: start and wave go through the project window, over the same pipe as run.
  if (o.start) return roadmapWindow('start', project, o);
  if (o.wave) return roadmapWindow('wave', project, o);
  if (o.status) {
    const lines = statusLines(board.read(project), o.phase);
    // t1682: the load flag goes on the second line so that it is not lost when the output is folded to MAX_LINES: without it the "in progress: none" line explains nothing while the flag is up.
    const flag = flagNote(project, 'status');
    if (flag) lines.splice(1, 0, flag);
    process.stdout.write(`${clean(lines.join('\n'))}\n`);
    return;
  }
  if (o.check) {
    const b = board.read(project);
    if (o.phase && !b.phases.some((f: any) => f.id === o.phase))
      return die(`roadmap check: фазы ${o.phase} на доске нет`, 4);
    // t1695: the remarks and a broken reviewer are shown on any board. They do not affect the exit code: it is only about errors.
    const remarks = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'accept.js')).boardRemarks(
      b,
      project,
      roadmapDataDir(),
    );
    const { lines, ok } = goalCheck(board, project, b, o.phase);
    process.stdout.write(`${clean([...lines, ...(remarks.length ? ['', ...remarks] : [])].join('\n'))}\n`);
    if (!ok) process.exitCode = 4;
    return;
  }
  if (o.stats) {
    const b = board.read(project);
    if (o.phase && !b.phases.some((f: any) => f.id === o.phase))
      return die(`roadmap stats: фазы ${o.phase} на доске нет`, 4);
    const size = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'size.js'));
    process.stdout.write(
      `${clean([...statsLines(b, size, o.phase), '', ...bugLines(b, board.BUG_BY, o.phase)].join('\n'))}\n`,
    );
    return;
  }
  if (o.solo) return roadmapSolo(board, project, o.solo, !!o.off);
  if (o.mode) return roadmapMode(board, project, o.name);
  if (o.prompt) return roadmapPrompt(board, project, o.prompt);
  if (o.note) {
    if (o.note === 'allow') return notesAllow(project, o.ref, !!o.off);
    if (o.note === 'take' || o.note === 'drop' || o.note === 'restore') notesGuard(project, `note ${o.note}`);
    try {
      if (o.note === 'restore') {
        const r = board.noteRestore(project, o.refs[0]);
        process.stdout.write(
          `${clean(`${r.id} возвращена: снята была ${r.was}, теперь снова новая. Файл ${r.file}`)}\n`,
        );
      } else if (o.note === 'drop') {
        const r = board.noteDrop(project, o.refs[0], o.why);
        process.stdout.write(`${clean(`${r.id} снята ${r.date}: ${r.why}. Запись остаётся в ${r.file}`)}\n`);
      } else if (o.note === 'take') {
        const r = board.noteCard(project, o.refs, {
          ...(o.title ? { title: o.title } : {}),
          ...(o.phase ? { phase: o.phase } : {}),
        });
        const unchecked = o.phase && !r.again ? uncheckedNote(board, board.read(project), r.card) : '';
        process.stdout.write(
          `${clean(r.again ? `${r.notes.join(', ')} уже взята в ${r.card}: новая карта не заведена` : `заведена ${r.card}: ${path.join(board.root(project), `${r.card}.md`)}\n${r.notes.join(', ')}: taken: ${r.card}${unchecked && `\n${unchecked}`}`)}\n`,
        );
      } else process.stdout.write(`${clean(noteLines(board, board.read(project), !!o.all, !!o.fresh).join('\n'))}\n`);
    } catch (e) {
      return die(`roadmap note ${o.note}: ${String((e && (e as any).message) || e)}`, 4);
    }
    return;
  }
  if (o.human) {
    if (o.ref) {
      try {
        const r = board.humanMark(project, o.ref, o.mark, o.why || '');
        process.stdout.write(
          `${clean(`${r.id} отмечена: ${r.state === 'skip' ? `не нужно (${r.why})` : 'проверил'} ${r.date}. ${r.text}. Запись в ${r.file}`)}\n`,
        );
      } catch (e) {
        return die(`roadmap human: ${String((e && (e as any).message) || e)}`, 4);
      }
      return;
    }
    process.stdout.write(`${clean(humanLines(board.read(project), !!o.all).join('\n'))}\n`);
    return;
  }
  if (o.accept) {
    const b = board.read(project);
    // accept.js reads the data folder only for a phase that is on the board: without one its error comes first, as before.
    const r = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'accept.js')).accept(
      b,
      o.accept,
      project,
      {
        dataDir: b.phases.some((f: any) => f.id === o.accept) ? roadmapDataDir() : '',
      },
    );
    if ('error' in r) return die(`roadmap accept: ${r.error}`, 4);
    process.stdout.write(clean(r.text));
    return;
  }
  if (o.find !== undefined) {
    const search = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'find.js'));
    const b = board.read(project);
    if (o.badFlag) return die(search.text('badFlag', b.lang, { flag: o.badFlag }), 1);
    const out = search.lines(b, o.find);
    if (!out) return die(search.text('noWords', b.lang), 1);
    process.stdout.write(`${clean(out.join('\n'))}\n`);
    return;
  }
  if (o.goalId !== undefined) {
    const goal = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'goal.js'));
    if (o.badArgs) return die(goal.text('badArgs', board.boardLang(project)), 1);
    const out = goal.lines(goal.read(project), o.goalId);
    process.stdout.write(`${clean(out.lines.join('\n'))}\n`);
    if (!out.ok) process.exitCode = 4;
    return;
  }
  if (o.wrong) {
    const prompt = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'prompt.js'));
    const out = prompt.wrongNotes(board.read(project));
    process.stdout.write(`${clean(out.length ? out.join('\n') : 'Записей с отметкой «неверна» нет.')}\n`);
    return;
  }
  if (o.notes) {
    // t863: up to 5 records d<N> by the error text — the same selection as in part 6 of the card prompt, "Notes for the task".
    const prompt = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'prompt.js'));
    const r = prompt.search(board.read(project), o.notes);
    const out = r.shown.map((x: any) => prompt.noteLine(x.d));
    if (!out.length)
      out.push(
        r.total
          ? `Ничего не нашлось: по словам ошибки записей нет (действующих записей ${r.total}). Ищите по папке доски: ${board.root(project)}`
          : 'Записей на доске нет.',
      );
    else if (out.length < r.total)
      out.push(`Показано ${out.length} записей из ${r.total}. Целиком — файлы d<номер>.md в ${board.root(project)}`);
    process.stdout.write(`${clean(out.join('\n'))}\n`);
    return;
  }
  if (o.toHuman) {
    // t2019: the state of the question lives in the project window — without a window there is nobody to hand it to.
    if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH'))
      return die(
        'roadmap answer --to-human: нет доступа — работает только в терминале Kermach с открытым окном проекта',
        3,
      );
    const a: any = await ask({
      v: 1,
      auth: ENV('BROWSER_AUTH'),
      cmd: 'roadmap-cli',
      sub: 'to-human',
      board: project,
      a: { ref: o.toHuman },
      ...(ENV('TAB_KEY') ? { from: ENV('TAB_KEY') } : {}),
    }).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    if (!a || !a.ok)
      return die(
        `roadmap answer --to-human: ${(a && a.error) || 'нет ответа'}`,
        a && Number.isInteger(a.code) ? a.code : 3,
      );
    process.stdout.write(
      `${clean(a.already ? `${o.toHuman}: вопрос уже у человека` : `${o.toHuman}: вопрос передан человеку — уведомление Windows, Telegram (если настроен), оранжевая пометка в панели`)}\n`,
    );
    return;
  }
  if (o.answer) {
    // The plugin's data folder is the same as ctx.dataDir of the window (plugin-bridge.js): <Kermach data folder>\plugins-data\roadmap.
    const { DATA_DIR } = protocol();
    let r: any;
    try {
      r = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'grader.js')).answer(
        path.join(DATA_DIR, 'plugins-data', 'roadmap'),
        project,
        o.answer,
        o.text,
        new Date(),
        o.from,
      );
    } catch (e) {
      return die(`ответ не записан: ${e instanceof Error ? e.message : e}`, 4);
    }
    process.stdout.write(
      `${clean(`записан ответ в ${o.answer}: раздел «${r.head}», отпечаток ${r.sha1.slice(0, 12)}`)}\n`,
    );
    // t1393: a card agent waiting for an answer in a live tab gets the text from the project window by the same route as the panel's "Reply" field.
    // The answer is already written: a delivery failure is a line of output, not a command error.
    let sent = 'агенту не отправлено: вкладки нет (терминал не Kermach — окна проекта не достать)';
    if (ENV('BROWSER_PIPE') && ENV('BROWSER_AUTH')) {
      const a: any = await ask({
        v: 1,
        auth: ENV('BROWSER_AUTH'),
        cmd: 'roadmap-answer',
        ref: o.answer,
        text: o.text,
        head: r.head,
        sha1: r.sha1,
        board: project,
        ...(o.from ? { from: o.from } : {}),
      }).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
      if (a && a.ok && a.sent)
        sent = `агенту отправлено: вкладка ${a.sid}${a.wasAsk ? ', статус ждёт ответа → в работе' : ' (агент в работе, строка встанет в очередь вкладки), статус не менялся'}`;
      else if (a && a.ok && a.waiting) sent = `агенту отправится позже: ${a.why || 'вкладка агента занята'}`; // t1664: a permission request can be what waits, not only the input field
      // t2021: the daemon did not confirm the write in time — the answer may have arrived. It is not reported as "not sent": the main session would send it a second time.
      else if (a && a.ok && a.unsure)
        sent = `дошёл ли до агента, неизвестно: вкладка ${a.sid || 'агента'} не подтвердила запись вовремя. Посмотрите вкладку, прежде чем отправлять снова: ответ мог уже дойти; стоит в поле ввода без отправки — нажмите там Enter`;
      else if (a && a.ok) sent = `агенту не отправлено: ${a.why || 'вкладки нет'}`;
      else sent = `агенту не отправлено: вкладки нет (окно проекта: ${(a && a.error) || 'нет ответа'})`;
    }
    process.stdout.write(`${clean(sent)}\n`);
    return;
  }
  if (o.grade) {
    // t1445: the same plugin data folder as for answer: the grader.md template and the fingerprints of the human's answers.
    const { DATA_DIR } = protocol();
    const grader = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'grader.js'));
    // Ctrl+C: exit through process.exit — the handler in grader.js kills the claude -p tree, so it is not left an orphan.
    process.on('SIGINT', () => process.exit(130));
    let r: any;
    try {
      r = await grader.regrade(project, o.grade, {
        dataDir: path.join(DATA_DIR, 'plugins-data', 'roadmap'),
        say: (m: string) => process.stdout.write(`${clean(m)}\n`),
      });
    } catch (e) {
      return die(`roadmap grade: ${e instanceof Error ? e.message : e}`, 4);
    }
    if ('error' in r) return die(`roadmap grade ${o.grade}: ${r.error}`, 4);
    const out = [`${o.grade}: ${r.line}`, `разбор — ${r.file}`];
    if (r.r.reminded)
      out.push(`со второго раза — после напоминания «только JSON»; первый ответ — ${r.raws.join(', ')}`);
    for (const x of r.r.items) out.push(`- ${x.ok ? 'да' : 'нет'} — ${x.criterion}`);
    if (String(r.r.remarks || '').trim()) out.push(`Замечания: ${String(r.r.remarks).trim()}`);
    // t1889 (d567): a card "waiting for an answer" after a "not checked" result — the command does not change the status: a "done" set past the panel would make the window check it once more.
    if (r.status === 'ждёт ответа')
      out.push(
        'статус не менялся: ждёт ответа. Дальше решает человек: принять карту — «готово» в панели (проверяющий её больше не запускает) — или вернуть агенту',
      );
    process.stdout.write(`${clean(out.join('\n'))}\n`);
    return;
  }
  if (o.close) {
    let c: any;
    // From a copy with the board of the project: the work and its proofs are checked in the copy, the card is that of the project.
    const at = cardCopy();
    if (at) project = at.copy;
    // t1697: a card's tab closes only its own cards: KERMACH_CARD=t12, or a batch t12,t13. The main session (no KERMACH_CARD) closes any.
    const own = String(ENV('CARD') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (own.length && !own.includes(o.close))
      return die(
        closeSay(
          'карта не закрыта: нет доступа — эта вкладка работает над {own}, а закрыть просили {ref}. Агент карты закрывает только свою карту; чужую карту закрывает её агент или главная сессия. Нашли, что {ref} уже сделана, — запишите это заметкой: kermach roadmap new d "…" --type заметка',
          { own: own.join(', '), ref: o.close },
        ),
        5,
      );
    // t1642: the kind of check is required for an ordinary card, with a file or without. The rule is only here, as for the file: the window and the reviewer set "done" past it.
    if (!o.tested) {
      const main = copyMain(project);
      const card = (main && board.oneCard(main, o.close)) || board.oneCard(project, o.close);
      if (card && card.kind === 'сделать')
        return die(
          closeSay(
            'карта не закрыта: нужен --tested, на чём проверена работа. Настоящая — то, с чем будет работать человек: настоящий агент, окно, установщик, сайт или сервер. Подставная — подставной агент, заглушка, пробная доска. Только человек — проверить может только он. Несколько — через запятую, например --tested "настоящая, подставная". Подставная проба — нормально, скрывать её нельзя. Справка — kermach roadmap --help',
          ),
          1,
        );
    }
    // t1638: the file from --proof exists and is newer than the start of the work. The rule is only here: the window and the reviewer set "done" through board.update, past it.
    if (o.nofile === undefined) {
      const main = copyMain(project);
      const card = (main && board.oneCard(main, o.close)) || board.oneCard(project, o.close);
      if (card) {
        const home = main || project;
        const bases = [...new Set([project, ...(main ? [main] : []), process.cwd()])];
        // t1831: the new refusals (the checklist file, a red check, links) are templates in board.CLOSE_SAY, and their translation is in the board dictionary.
        for (const [k, ru] of Object.entries(board.CLOSE_SAY as Record<string, string>)) CLOSE_KEYS[ru] = k;
        const start = board.proofStart(card, runStarted(home, o.close), lastGrade(home, o.close));
        // t1669 (d688): in a copy git gives the tracked files the copy's creation time — an old file looked fresh.
        if (main) start.stale = copyStale(project, main);
        const r = board.proofCheck(card, o.proof, bases, start, { say: closeSay });
        // The --no-file hint goes to the main session: a card agent is refused this command with code 5. t1697: it also applies to an "old file" — the human accepted the work and no new file will come;
        // the agent is told that closing without a file exists only for the main session, so that it asks instead of guessing.
        const hint =
          r.code === 'нет файла' || r.code === 'старый файл'
            ? ENV('CARD')
              ? closeSay(
                  '. Нового файла не будет (работу сделал или принял человек, карта отменена) — закрыть без файла может только главная сессия; агент карты ставит status: ждёт ответа и пишет вопрос в карту',
                )
              : closeSay(
                  '. Файла и не будет (работу сделал человек, карта отменена) — закройте так: --no-file "причина"; --no-file доступен только главной сессии, не вкладке агента карты. Человек принял работу или ответил словами — сперва kermach roadmap answer {ref} "слова человека", иначе проверяющий его слов не увидит и вернёт карту',
                  { ref: card.id },
                )
            : // t1831: a red check while the human said to close — the main session is told how: answer, then --no-file.
              r.code === 'красная проверка' && !ENV('CARD')
              ? closeSay(board.CLOSE_SAY['close.redMain'], { ref: card.id })
              : '';
        if (!r.ok)
          return die(
            `${closeSay('карта не закрыта: {why}', { why: closeWhy(r, card, o.proof, bases) })}${hint}${flagNote(project, ENV('CARD') ? 'closeAgent' : 'closeMain')}${closeSay('. Справка — kermach roadmap --help')}`,
            4,
          );
        // t1804: the "file:line" links in --done must point to a file that exists and to a line that exists in it.
        // t1802: the checklist file "item — proof file": every named file exists and is fresh.
        const list = board.proofChecklist(card, bases, start, closeSay);
        if (!list.ok)
          return die(
            `${closeSay('карта не закрыта: {why}', { why: list.why })}${closeSay('. Справка — kermach roadmap --help')}`,
            4,
          );
        // t1830: --done and the checklist file are checked separately — the refusal names where the wrong link is.
        const C = board.CLOSE_SAY;
        const said = (a: any[]) =>
          a
            .slice(0, 8)
            .map(
              (l) => `«${l.ref}»: ${closeSay(l.why === 'нет файла' ? C['close.linkNoFile'] : C['close.linkNoLine'])}`,
            )
            .join('; ');
        const inDone = board.proofLinks(String(o.done), bases, card);
        const inList = board.proofLinks(list.text, bases, card);
        if (inDone.length || inList.length) {
          const where = [
            inDone.length ? closeSay(C['close.linksDone'], { list: said(inDone) }) : '',
            inList.length
              ? closeSay(C['close.linksList'], {
                  rel: `.kermach/proofs/${card.id}/${board.CHECKLIST}`,
                  list: said(inList),
                })
              : '',
          ]
            .filter(Boolean)
            .join('; ');
          return die(
            `${closeSay('карта не закрыта: {why}', { why: closeSay(C['close.links'], { where }) })}${closeSay('. Справка — kermach roadmap --help')}`,
            4,
          );
        }
      }
    }
    if (at) project = proofsHome(at, board, o);
    try {
      const fields = {
        status: 'готово',
        closed: board.stamp(),
        done: o.done,
        proof: o.nofile === undefined ? o.proof : `Без файла, причина: ${o.nofile}`,
        ...(o.tested ? { tested: o.tested } : {}),
        ...(o.used ? { used: o.used } : {}),
      };
      // t1669 (d687): from a copy the card is also closed on the main project's board: the window, the wave and the reviewer see that one. The same record on the copy's board
      // equals the main project's file on a merge and does not trigger the "unsaved edits" refusal.
      const main = copyMain(project);
      if (main && board.oneCard(main, o.close)) c = board.update(main, o.close, fields);
      if (board.oneCard(project, o.close) || !c) c = board.update(project, o.close, fields);
    } catch (e) {
      return die(closeSay('карта не закрыта: {why}', { why: String(e instanceof Error ? e.message : e) }), 4);
    }
    process.stdout.write(`${clean(`закрыта ${o.close}: status: ${c.status}, closed: ${c.closed}`)}\n`);
    return;
  }
  if (o.kind === 'f') {
    let fid: string;
    try {
      fid = board.create(project, 'phase', { title: o.title, goal: o.goal });
    } catch (e) {
      return die(`файл фазы не создан: ${e instanceof Error ? e.message : e}`, 4);
    }
    const file = path.join(board.root(project), `${fid}.md`);
    const out = [
      `заведена ${fid}: ${file}`,
      'Допишите признаки готовности под строкой «Признаки готовности:», покажите человеку цель и признаки и ждите «да».',
    ];
    for (const w of board.read(project).warnings.filter((x: any) => x.file === `${fid}.md`))
      out.push(`замечание: ${w.reason}`);
    process.stdout.write(`${clean(out.join('\n'))}\n`);
    return;
  }
  // t1637: the mark is counted by phase — a phase number that does not exist would add a stray row to the table.
  if (o.bug_phase && !board.read(project).phases.some((f: any) => f.id === o.bug_phase))
    return die(`--bug-phase: фазы ${o.bug_phase} на доске нет`, 1);
  // A wrong word of a header key and a missing reason are refused before the card gets a number; a key is named by its flag.
  const flagOf = (key: string) => `--${key.replace('_', '-')}`;
  const lang = board.boardLang(project);
  for (const key of ['check_by', 'priority', 'complexity'] as const) {
    const bad = o[key] ? board.badHeadKey(key, o[key], lang) : '';
    if (bad) return die(bad.replace(key, flagOf(key)), 1);
  }
  const noWhy = board.noHeadReason(o, lang, flagOf);
  if (noWhy.length) return die(noWhy.join('\n'), 1);
  const keyFlags = ['check_run', 'check_by', 'check_heavy', 'priority', 'priority_why', 'complexity', 'complexity_why'];
  const headKeys: Record<string, unknown> = Object.fromEntries(keyFlags.filter((k) => o[k]).map((k) => [k, o[k]]));
  // Like a missing phase of --bug-phase: a condition that the goal does not hold is refused before the card gets a number.
  if (o.conditions) {
    const bad = board.badHeadKey('goal', o.conditions, lang);
    if (bad) return die(bad.replace('goal', '--goal'), 1);
    const ids = board.headList('goal', o.conditions);
    // Only commas or a dash: a file may have such a key, but a flag without a number is a mistake.
    if (!ids.length)
      return die(board.warnSay('{key}: «{v}» — нужно {p}<номер>', lang, { key: '--goal', v: o.conditions, p: 'c' }), 1);
    const goal = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'goal.js'));
    const unknown: string = goal.unknownIds(goal.read(project), ids);
    if (unknown) return die(unknown.startsWith('goal:') ? `--${unknown}` : `--goal: ${unknown}`, 1);
    headKeys.goal = ids;
  }
  let id: string;
  try {
    const files = o.files ? { files: o.files } : {};
    if (o.kind === 't' && o.from_note) {
      notesGuard(project, 'new t --from-note');
      const r = board.noteCard(project, o.from_note, {
        ...(o.title ? { title: o.title } : {}),
        ...(o.phase ? { phase: o.phase } : {}),
        ...(o.bug_phase ? { bug_phase: o.bug_phase } : {}),
        ...(o.bug_by ? { bug_by: o.bug_by } : {}),
        ...(o.files ? { files: o.files.map((x: string) => '`' + x + '`').join(', ') } : {}),
        ...(o.text ? { what: o.text } : {}),
        ...(o.why ? { why: o.why } : {}),
        ...(o.verify ? { check: o.verify } : {}),
        ...headKeys,
      });
      if (r.again) {
        process.stdout.write(`${clean(`${r.notes.join(', ')} уже взята в ${r.card}: новая карта не заведена`)}\n`);
        return;
      }
      id = r.card;
    } else if (o.kind === 't')
      id = board.create(project, 'card', {
        title: o.title,
        ...(o.phase ? { phase: o.phase } : {}),
        ...(o.bug_phase ? { bug_phase: o.bug_phase } : {}),
        ...(o.bug_by ? { bug_by: o.bug_by } : {}),
        ...(o.files ? { files: o.files.map((x: string) => '`' + x + '`').join(', ') } : {}),
        ...(o.text ? { what: o.text } : {}),
        ...(o.why ? { why: o.why } : {}),
        ...(o.verify ? { check: o.verify } : {}),
        ...headKeys,
      });
    else {
      const err = `${board.ERROR_LINE} ${o.error || '—'}`;
      const own = Object.fromEntries(['type', 'how', 'agent'].filter((k) => o[k]).map((k) => [k, o[k]]));
      const glob = { ...(o.stack ? { stack: o.stack } : {}), ...(o.global ? { global: 'да' } : {}) };
      id = board.create(project, 'decision', {
        title: o.title,
        ...(o.card ? { card: o.card } : {}),
        ...files,
        ...own,
        ...glob,
        ...(o.error || o.text ? { text: o.text ? `${err}\n\n${o.text}` : err } : {}),
      });
    }
  } catch (e) {
    return die(`файл не создан: ${e instanceof Error ? e.message : e}`, 4);
  }
  const b = board.read(project);
  const file = path.join(board.root(project), `${id}.md`);
  const out = [`заведена ${id}: ${file}`];
  if (o.kind === 't')
    out.push(...require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'find.js')).likeNew(b, id));
  for (const w of b.warnings.filter((x: any) => x.file === `${id}.md`)) out.push(`замечание: ${w.reason}`);
  const unchecked = o.kind === 't' && o.phase ? uncheckedNote(board, b, id) : '';
  if (unchecked) out.push(unchecked);
  if (o.global)
    out.push(
      'замечание: --global только пишет global: да в шапку — общей базы записей нет (d648, убрана в t1685), в другие проекты запись не уйдёт',
    );
  // t1439: without --check the check text used to go into "What to do" (t1433–t1435) and "How to check" stayed empty — the roadmap check holds the phase wave back.
  const bare = o.kind === 't' && o.phase && !o.verify;
  if (bare)
    out.push(
      `замечание: карта в фазе ${o.phase} без --check — «Как проверить» пусто. Допишите его в файл (или заведите карту заново с --check "как проверить"): иначе проверка роадмапа не даст запустить волну фазы`,
    );
  out.push(o.text && !bare ? 'Файл готов; поправить можно в нём.' : 'Остальное допишите в этот файл.');
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/** One request to the program. */
// The answer time limit is 70 s: longer than the idle time (60 s) after which the main process itself drops the connection, and that is longer than the worst action
// (~55 s: a click or keypress on a page that is loading). So the agent does not get a timeout error for an action that has already been done.
function ask(q: object, ms = 70000): Promise<any> {
  const pipe = ENV('BROWSER_PIPE');
  return new Promise((resolve) => {
    const sock = net.createConnection(String(pipe));
    let buf = '';
    const timer = setTimeout(() => {
      sock.destroy();
      resolve({ ok: false, code: 3, error: `Kermach не ответил за ${ms / 1000} с` });
    }, ms);
    sock.setEncoding('utf8');
    sock.on('connect', () => sock.write(`${JSON.stringify(q)}\n`));
    sock.on('data', (d) => {
      buf += d;
    });
    sock.on('error', (e: any) => {
      clearTimeout(timer);
      // ECONNRESET and EPIPE mean the program dropped an extra connection (t388, maxConnections): it is busy, not closed.
      resolve({
        ok: false,
        code: 3,
        error:
          e.code === 'ENOENT' || e.code === 'ECONNREFUSED'
            ? 'Kermach не запущен — откройте программу и окно проекта'
            : e.code === 'ECONNRESET' || e.code === 'EPIPE'
              ? 'Kermach занят: слишком много команд kermach сразу — повторите через несколько секунд'
              : `нет связи с Kermach: ${e.message}`,
      });
    });
    sock.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(buf.split('\n')[0]));
      } catch {
        resolve({ ok: false, code: 3, error: 'Kermach закрыл канал без ответа' });
      }
    });
  });
}

const tabLine = (t: any) => `вкладка ${t.n}: ${t.title || '(без заголовка)'} — ${t.url || '(пустая вкладка)'}`;

/** The console messages at or above a level: error — errors only, warning — errors and warnings, all — everything. */
const byLevel = (list: any[], level?: string) =>
  list.filter(
    (m) => !level || level === 'all' || m.level === 'error' || (level === 'warning' && m.level === 'warning'),
  );

function print(o: any, r: any) {
  const out = [];
  if (o.cmd === 'tabs') {
    if (!r.tabs.length) out.push(`Во встроенном браузере проекта «${r.project}» вкладок нет.`);
    else {
      out.push(`Вкладки браузера проекта «${r.project}» (* — активная):`);
      // A mark (t1954): the agent opened this tab with the open command — it may close it.
      const tags = (t: any) => (t.byAgent ? `  [открыл агент — закрыть: kermach browser close --tab ${t.n}]` : '');
      for (const t of r.tabs)
        out.push(
          t.human
            ? `${t.active ? '*' : ' '} ${t.n}  (только для меня — агенту недоступна)`
            : `${t.active ? '*' : ' '} ${t.n}  ${t.title || '(без заголовка)'} — ${t.url || '(пустая вкладка, адрес не открыт)'}${tags(t)}`,
        );
    }
  } else if (o.cmd === 'marks' || /^marks-/.test(o.cmd)) {
    // If the project window is closed there is no project name (cli.js knows it only from the window), but the bookmarks are there.
    // add | edit | move (t1960) print what was done, then the whole list, as marks does.
    if (r.say) out.push(`готово: ${r.say}`);
    const of = r.project ? ` «${r.project}»` : '';
    if (!r.marks.length)
      out.push(`У проекта${of} закладок нет: их добавляет человек звёздочкой в адресной строке браузера.`);
    else {
      out.push(`Закладки проекта${of}:`);
      // The previous addresses (t1974) go under the bookmark, with the command to go back.
      for (const m of r.marks) {
        out.push(`${m.title} — ${m.url}`);
        for (const o of Array.isArray(m.old) ? m.old : [])
          out.push(
            `    прежний адрес${o.at ? ` (сменён ${o.at})` : ''}: ${o.url} — вернуть: kermach browser marks edit ${m.url} --url ${o.url}`,
          );
      }
    }
    // Empty folders (t1960): they are not visible in the list of bookmarks, but a bookmark can be put into them — marks move TARGET --folder FOLDER.
    const empty = (Array.isArray(r.folders) ? r.folders : [])
      .filter((f: any) => !f.count)
      .map((f: any) => `«${f.name}»`);
    if (empty.length) out.push(`Пустые папки: ${empty.join(', ')}`);
  } else if (o.cmd === 'info') {
    out.push(
      `вкладка: ${r.tab.n} из ${r.count}${r.tab.active ? ' (активная)' : ''}`,
      `адрес: ${r.tab.url}`,
      `заголовок: ${r.tab.title}`,
      `загружается: ${r.loading ? 'да' : 'нет'}`,
    );
  } else if (o.cmd === 'text') {
    out.push(tabLine(r.tab), '--- текст страницы ---', r.text);
    if (r.total > r.text.length)
      out.push(
        `--- обрезано: показано ${r.text.length} из ${r.total} знаков; больше — kermach browser text --max ${Math.min(r.total, 200000)} ---`,
      );
    else out.push('--- конец текста ---');
  } else if (o.cmd === 'console') {
    const list = byLevel(r.list, o.level);
    const lv = o.level || 'all';
    const n = (k: string) => r.list.filter((m: any) => m.level === k).length;
    out.push(
      tabLine(r.tab),
      `консоль с загрузки страницы: сообщений ${r.list.length + r.dropped}, ошибок ${n('error')}, предупреждений ${n('warning')}${r.dropped ? `; первые ${r.dropped} не сохранены` : ''}`,
    );
    const shown = list.slice(-200);
    if (list.length > shown.length) out.push(`(показаны последние ${shown.length} из ${list.length})`);
    for (const m of shown) out.push(`[${m.level}] ${m.text}${m.src && m.src !== ':0' ? `  (${m.src})` : ''}`);
    if (!list.length) out.push(lv === 'all' ? '(сообщений нет)' : '(таких сообщений нет)');
  } else if (o.cmd === 'shot') {
    if (r.full) {
      out.push(tabLine(r.tab), `снимок всей страницы ${r.width}×${r.height}: ${r.path}`);
      if (r.cut)
        out.push(
          `обрезано: страница высотой ${r.pageHeight} px, в снимке верхние ${r.shotHeight} px (предел ${r.maxPx} точек картинки)`,
        );
    } else out.push(tabLine(r.tab), `снимок ${r.width}×${r.height}: ${r.path}`);
  } else if (o.cmd === 'snapshot') {
    out.push(
      tabLine(r.tab),
      `элементы страницы: ${r.list.length}${r.total > r.list.length ? ` из ${r.total} (показаны первые)` : ''}; ссылки eN — для click и fill`,
    );
    for (const x of r.list) {
      const extra = [
        x.field && `name=${x.field}`,
        x.id && `id=${x.id}`,
        x.value !== undefined && `value=«${x.value}»`,
        x.placeholder && `placeholder=«${x.placeholder}»`,
        x.checked !== undefined && (x.checked ? 'отмечен' : 'не отмечен'),
        x.disabled && 'выключен',
        x.href && `→ ${x.href}`,
        x.in && `в ${x.in}`,
      ]
        .filter(Boolean)
        .join(' ');
      out.push(`e${x.ref} ${x.role} «${x.name}»${extra ? ` ${extra}` : ''}`);
    }
    if (!r.list.length) out.push('(на странице нет видимых кнопок, ссылок и полей)');
  } else if (o.cmd === 'open') {
    out.push(
      `открыта вкладка ${r.tab.n}: «Агенту»${r.tab.any ? ' и «Все сайты»' : `, только сайт ${r.tab.site}`} — ${r.tab.url}`,
      `действия в ней: kermach browser snapshot --tab ${r.tab.n}`,
      `работа кончилась — закройте её: kermach browser close --tab ${r.tab.n}`,
    );
  } else if (o.cmd === 'close') {
    out.push(
      `закрыта вкладка ${r.tab.n}${r.tab.url ? ` — ${r.tab.url}` : ''}; вкладок осталось ${r.count}. Номера вкладок правее сдвинулись — список: kermach browser tabs`,
    );
  } else if (o.cmd === 'eval') {
    out.push(r.result);
    if (r.total > r.result.length) out.push(`--- обрезано: показано ${r.result.length} из ${r.total} знаков ---`);
  } else if (ACTS.includes(o.cmd)) {
    out.push(`готово: ${r.say}`, tabLine(r.tab));
    if (r.navigated) out.push('страница сменилась — ссылки старого snapshot больше не действуют');
    if (o.cmd === 'scroll') out.push(`прокрутка: ${r.y} из ${r.height}`);
  }
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/**
 * kermach roadmap run tN (t1050): a request over the same pipe as kermach browser; it starts run of the Roadmap plugin in the main process.
 * The board is searched from our own folder: the main process will check it against the project in the terminal's signature.
 */
async function roadmapRun(ref: string, bg: boolean, one: any, credits: boolean) {
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH')) {
    die(
      'нет доступа: roadmap run работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.',
      2,
    );
  }
  const board = boardProject();
  if (!board)
    die(
      `нет доступа: ни в ${process.cwd()}, ни выше нет доски .kermach\\roadmap — roadmap run запускают из папки проекта`,
      2,
    );
  // t703: a batch is the same request with refs or phase and one: true; the answer lists the batch cards and the skipped ones.
  // from (t1126) is the tab the command was called from (the daemon's KERMACH_TAB_KEY): the program writes "waiting for an answer" and "done" to it.
  const from = ENV('TAB_KEY') || '';
  const r = await ask({
    v: 1,
    auth: ENV('BROWSER_AUTH'),
    cmd: 'roadmap-run',
    ref,
    board,
    ...(bg ? { bg: true } : {}),
    ...(credits ? { credits: true } : {}),
    ...(from ? { from } : {}),
    ...(one ? { one: true, refs: one.refs, phase: one.phase } : {}),
  });
  if (!r || !r.ok)
    die(r && r.error ? `${ref}: ${r.error}` : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  const out = [
    one ? `карты: ${r.ref}` : `карта: ${r.ref}`,
    `вкладка: ${r.sid}`,
    `агент: ${r.agent}`,
    `модель: ${r.model || '(по умолчанию агента)'}${r.effort ? `, усилие ${r.effort}` : ''}`,
  ];
  if (r.hidden) out.push(`в фоне: вкладка скрыта, журнал ${r.log || '—'}`);
  if (r.skipped) out.push(`пропущено: ${r.skipped}`);
  if (r.warn) out.push(`внимание: статус «в работе» не записан: ${r.warn}`);
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/**
 * The cards of a phase in order: dependencies inside the phase first, then by number (t1500).
 * @param b the board @param f the phase
 */
function soloOrder(b: any, f: any): any[] {
  const cards = f.cards.map((id: string) => b.cards.find((c: any) => c.id === id)).filter(Boolean);
  const inPhase = new Set(cards.map((c: any) => c.id));
  const out: any[] = [];
  const done = new Set();
  while (out.length < cards.length) {
    // A ring of dependencies: the lowest number is taken so that the order still ends (roadmap check names the ring).
    const next =
      cards.find((c: any) => !done.has(c.id) && c.depends.every((d: string) => !inPhase.has(d) || done.has(d))) ||
      cards.find((c: any) => !done.has(c.id));
    out.push(next);
    done.add(next.id);
  }
  return out;
}
/**
 * kermach roadmap solo fN [--off] (t1500): the line solo: yes (the Russian word) in the phase header; the mode task and the order of cards go to the main session's output.
 * The window sees the line by watching the board: the wave, "Run" and a batch of this phase are refused, and "done" goes to the reviewer.
 * @param board the module board.js
 */
function roadmapSolo(board: any, project: string, ph: string, off: boolean) {
  const b = board.read(project);
  const f = b.phases.find((x: any) => x.id === ph);
  if (!f) return die(`roadmap solo: фазы ${ph} на доске нет`, 4);
  const file = path.join(board.root(project), f.file);
  const text = fs.readFileSync(file, 'utf8');
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const m = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---)/.exec(text);
  if (!m) return die(`roadmap solo: у ${f.file} нет шапки --- … ---`, 4);
  // t1530: --off leaves solo-off: time — cards closed before the switch-off are still given to the reviewer by the window (the main session switches the mode off in the same move in which it closed the last card).
  const lines = m[2].split(/\r?\n/).filter((l) => !/^solo(-off)?:/.test(l));
  lines.push(off ? `solo-off: ${board.stamp()}` : 'solo: да');
  const next = m[1] + lines.join(nl) + m[3] + text.slice(m[0].length);
  const was = board.phaseSolo(f);
  if (next !== text && (was || !off)) fs.writeFileSync(file, next);
  const order = soloOrder(b, f);
  const busy = order.filter((c) => c.status === 'в работе' || c.status === 'ждёт ответа');
  if (off) {
    process.stdout.write(
      `${clean(
        [
          was
            ? `режим «сама» для ${ph} выключен: строка solo: убрана из ${f.file}.`
            : `режим «сама» для ${ph} и так выключен.`,
          // t2182 (d1099): a project mode without tabs is not switched off by --off; the phase stays in the project mode.
          ...(board.noTabWorker(board.projectMode(project))
            ? [
                `Фаза остаётся в режиме проекта «${board.projectMode(project).head.title || board.projectMode(project).id}»: агентов на её карты программа не запускает. Сменить режим проекта — kermach roadmap mode ${String(board.modeDefault().head.title || board.modeDefault().id).toLowerCase()} (по слову человека).`,
              ]
            : [
                'Программа снова запускает агентов на карты фазы: волна — kermach roadmap wave ' +
                  ph +
                  ' (по слову человека).',
              ]),
          ...(busy.length
            ? [
                `Карты, которые главная оставила «в работе» или «ждёт ответа»: ${busy.map((c) => `${c.id} (${c.status})`).join(', ')}. Агенту их отдаст волна, когда статус станет «в очереди».`,
              ]
            : []),
        ].join('\n'),
      )}\n`,
    );
    return;
  }
  const { DATA_DIR } = protocol();
  const main = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'main.js'));
  const r = main.orchestrate(project, {
    dataDir: path.join(DATA_DIR, 'plugins-data', 'roadmap'),
    mode: board.phaseSoloMode(),
    phaseTask: true,
    phase: ph,
  });
  // t2174: a phase with solo: yes runs in the compatibility mode (board.phaseSoloMode); its task is the task-phase section.
  if ('error' in r) return die(`roadmap solo: ${r.error}`, 4);
  const byId = new Map<string, any>(b.cards.map((c: any) => [c.id, c]));
  const ready = (c: any) =>
    c.depends.every((d: string) => {
      const x = byId.get(d);
      return x && x.status === 'готово';
    });
  // The next one: first a card already started (in progress — that is where we stopped), then the first queued card whose dependencies are done.
  const cur = order.find((c) => c.status === 'в работе') || order.find((c) => c.status === 'в очереди' && ready(c));
  const out = [
    was
      ? `режим «сама» для ${ph} уже включён (solo: да в ${f.file}) — задание и порядок ниже, продолжай со следующей карты.`
      : `режим «сама» для ${ph} включён: solo: да в ${f.file}. Агентов на эту фазу программа не запускает.`,
    ...r.warnings.map((w: string) => `внимание: ${w}`),
    '',
    r.text.trimEnd(),
    '',
    `Карты ${ph} по порядку:`,
    ...order.map(
      (c, i) =>
        `${i + 1}. ${c.id} — ${c.status}${c.depends.length ? `, зависит от ${c.depends.join(', ')}` : ''}${c.human === 'нужен человек' ? ', нужен человек' : ''} — ${c.title}`,
    ),
    cur
      ? `Следующая: ${cur.id}${cur.status === 'в работе' ? ' (уже «в работе» — продолжай её)' : ''}.`
      : order.every((c) => c.status === 'готово')
        ? 'Все карты фазы готовы: предложи человеку принять фазу (kermach roadmap accept ' + ph + ').'
        : 'Начать нечего: оставшиеся карты ждут ответа человека или зависимостей — напиши человеку, что от него нужно.',
  ];
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/**
 * t2182: which section of orchestrator.md the main session got at start — the task-after or task-new line of the project mode (for the "Pipeline" mode, the "Pipeline" section).
 * If the mode cannot be read, the result is empty and the output keeps the earlier names.
 */
function startTask(project: string, summary: string) {
  try {
    const bd = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'board.js'));
    return String(bd.projectMode(project).head[summary ? 'task-after' : 'task-new'] || '').trim();
  } catch {
    return '';
  }
}

/**
 * t2182: the Roadmap window's bags for a project, from the data folder (as runStarted): runs — cards in tabs, solo — cards without tabs.
 */
function roadmapBags(project: string): { runs: Record<string, any>; solo: Record<string, any> } {
  const out: { runs: Record<string, any>; solo: Record<string, any> } = { runs: {}, solo: {} };
  try {
    const { DATA_DIR } = protocol();
    const bagOf = (f: string, pick: (j: any) => any) => {
      try {
        return pick(JSON.parse(fs.readFileSync(f, 'utf8'))) || {};
      } catch {
        return {};
      }
    };
    // The old settings.json goes first: run-state.json (t1870) takes precedence.
    const bags = [
      bagOf(path.join(DATA_DIR, 'settings.json'), (j) => j.pluginSettings.roadmap),
      bagOf(path.join(DATA_DIR, 'plugins-data', 'roadmap', 'run-state.json'), (j) => j),
    ];
    const key = process.platform === 'win32' ? path.resolve(project).toLowerCase() : path.resolve(project);
    for (const bag of bags)
      for (const n of ['runs', 'solo'] as const) Object.assign(out[n], (bag[n] && bag[n][key]) || {});
  } catch {
    /* no data folder — the bags are empty */
  }
  return out;
}

/** A time as YYYY-MM-DD HH:MM by the local clock. */
const localStamp = (ms: number) => {
  const d = new Date(ms);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
};

/**
 * kermach roadmap mode [NAME] (t2182): without a name — the project mode and the list of modes; with a name — it writes mode: and mode-since: into the passport header.
 * Refusals: an unknown name (code 4, the list of modes); cards in progress with an agent tab, by the window's records (code 4, the "wait or stop them first" message).
 * @param board the module board.js
 */
function roadmapMode(board: any, project: string, name: string) {
  const lang = board.boardLang(project);
  const line = (m: any) => {
    const t = board.modeSay(m, lang);
    return `${t.title} (${m.id}) — ${t.about}`;
  };
  const list = board.modes().map((m: any) => `  ${line(m)}`);
  const cur = board.projectMode(project);
  if (!name) {
    const since = board.modeSince(project);
    process.stdout.write(
      `${clean(
        [
          `режим проекта: ${line(cur)}`,
          ...(since ? [`включён: ${localStamp(since)} (mode-since: в паспорте)`] : []),
          '',
          'Режимы:',
          ...list,
          '',
          'Сменить — kermach roadmap mode ИМЯ, только после слова человека в этом разговоре. Фазы с solo: да остаются в режиме «Сама» (kermach roadmap solo fN --off).',
        ].join('\n'),
      )}\n`,
    );
    return;
  }
  const m = board.modeByName(name);
  if (!m) return die(`roadmap mode: режима «${name}» нет. Режимы:\n${list.join('\n')}`, 4);
  const b = board.read(project);
  const byId = new Map<string, any>(b.cards.map((c: any) => [c.id, c]));
  const { runs } = roadmapBags(project);
  // A live tab is a launch record of the window without gone (the window sets gone when the daemon has no such tab).
  const busy = Object.keys(runs)
    .filter((id) => runs[id] && !runs[id].gone && runs[id].sid && (byId.get(id) || {}).status === 'в работе')
    .sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
  if (busy.length) return die(`roadmap mode: режим не сменён. Сначала дождитесь или остановите: ${busy.join(', ')}`, 4);
  const same = cur.id === m.id && board.modeSince(project) > 0;
  const at = board.stamp();
  if (!same) {
    try {
      board.update(project, 'passport', { mode: m.id, 'mode-since': at });
    } catch (e) {
      return die(`roadmap mode: паспорт не записан: ${String((e && (e as any).message) || e)}`, 4);
    }
  }
  const solo = b.phases.filter((f: any) => board.phaseSolo(f)).map((f: any) => f.id);
  const out = [
    same
      ? `режим проекта уже «${board.modeSay(m, lang).title}» — паспорт не менял.`
      : `режим проекта: ${line(m)}\nВ шапке паспорта: mode: ${m.id}, mode-since: ${at}.`,
    ...(board.noTabWorker(m)
      ? [
          `Агентов на карты программа не запускает: волна, «Запустить» и пачка получают отказ. Проверяющий берёт карты, ставшие «готово» после mode-since:, — не больше ${Number(m.head['max-parallel']) || 1} сразу.`,
        ]
      : []),
    ...(solo.length ? [`Фазы с solo: да остаются в режиме «Сама»: ${solo.join(', ')}.`] : []),
    // t2185: the builder retells the "Next:" line to the human. It goes by the mode switches, without mode names.
    board.noTabWorker(m)
      ? `Дальше: карты поведёт главная сессия — kermach roadmap start откроет её с заданием «${m.head['task-after'] || m.head['task-new'] || ''}»; вкладок агентов на карты программа не открывает.`
      : 'Дальше: kermach roadmap start откроет главную сессию; карты фаз она запускает волной, каждую — в своей вкладке агента.',
  ];
  const d = board.modeDefault();
  if (String(m.head['task-new'] || '') !== String(d.head['task-new'] || '')) {
    const { DATA_DIR } = protocol();
    const main = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'main.js'));
    const r = main.orchestrate(project, { dataDir: path.join(DATA_DIR, 'plugins-data', 'roadmap'), mode: m });
    if ('error' in r) out.push(`задание главной не собрано: ${r.error}`);
    else
      out.push(
        ...r.warnings.map((w: string) => `внимание: ${w}`),
        '',
        `Задание главной в этом режиме (раздел «${m.head['task-new']}»):`,
        '',
        r.text.trimEnd(),
      );
  }
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/**
 * kermach roadmap prompt tN (t2182): the first line is the agent, model and effort of the attempt (a step of the ladder by the card's record in the solo bag);
 * then comes the card prompt byte for byte, the same prompt.build as for an agent tab. It starts and writes nothing. Warnings go to stderr.
 * @param board the module board.js
 */
function roadmapPrompt(board: any, project: string, ref: string) {
  const { DATA_DIR } = protocol();
  const main = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'main.js'));
  const b = board.read(project);
  const r = main.cardPrompt(project, ref, {
    dataDir: path.join(DATA_DIR, 'plugins-data', 'roadmap'),
    rec: roadmapBags(project).solo[ref],
    board: b,
  });
  if ('error' in r) return die(`roadmap prompt: ${r.error}`, 4);
  for (const w of r.warnings) process.stderr.write(`внимание: ${clean(w)}\n`);
  if (r.status === 'готово') process.stderr.write(`внимание: карта ${ref} уже «готово»\n`);
  const head = `модель: ${r.model || 'по умолчанию'}, усилие: ${r.effort || 'по умолчанию'}, агент: ${r.agent}, попытка ${r.tries}${r.note ? ` (${r.note})` : ''}`;
  process.stdout.write(`${clean(head)}\n${r.text}`);
}

/** The builder's check summary for start (t1423): the main session's task takes the same amount (ORCH_SUMMARY_MAX in main.js). */
const SUMMARY_MAX = 4000;
/**
 * kermach roadmap start and wave fN (t1423): the same pipe and the same board check as run.
 * start opens the "Main session" tab (A2, D8); if the tab is already open that is not an error: code 0 and its number. wave is a phase wave in the "all" mode (E, 2.1).
 * @param board the project folder with the board
 */
async function roadmapWindow(cmd: 'start' | 'wave', board: string, o: any) {
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH')) {
    die(
      `нет доступа: roadmap ${cmd} работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.`,
      2,
    );
  }
  const out = [];
  let summary = '';
  if (cmd === 'start') {
    summary = String(o.summary || '');
    if (summary.length > SUMMARY_MAX) {
      out.push(`итог сверки ${summary.length} знаков — обрезан до ${SUMMARY_MAX}`);
      summary = summary.slice(0, SUMMARY_MAX);
    }
  }
  const r = await ask({
    v: 1,
    auth: ENV('BROWSER_AUTH'),
    cmd: `roadmap-${cmd}`,
    board,
    ...(cmd === 'start' ? { summary } : { phase: o.wave }),
  });
  if (!r || !r.ok)
    die(r && r.error ? `roadmap ${cmd}: ${r.error}` : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  if (cmd === 'start') {
    if (r.already) out.push(`вкладка «Главная сессия» уже открыта: ${r.sid} — вторую не открываю`);
    else
      out.push(
        `вкладка: ${r.sid} «${r.title || 'Главная сессия'}»`,
        `агент: ${r.agent || 'claude'}`,
        `модель: ${r.model || '(по умолчанию агента)'}${r.effort ? `, усилие ${r.effort}` : ''}`,
        `задание: «${startTask(board, summary) || (summary ? 'После построителя' : 'Новая сессия')}»${summary ? `, итог сверки ${summary.length} знаков` : ''}`,
      );
    // t1437: the builder has written the cards — the roadmap check runs here and goes into its output; the main session got it in its task.
    if (summary && !r.already) {
      const bd = require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'board.js'));
      try {
        out.push(...goalCheck(bd, board, bd.read(board)).lines);
      } catch (e) {
        out.push(`проверка роадмапа не прошла: ${(e && (e as any).message) || e}`);
      }
    }
  } else {
    out.push(`волна ${r.letter} (${o.wave}, все): ${r.ids}`);
    if (r.skipped) out.push(`пропущены: ${r.skipped}`);
    if (r.cut)
      out.push(
        `прерванные волны этой фазы: ${r.cut} — их карты «в очереди» взяла новая волна; старую строку уберите кнопкой «убрать» в панели «Роадмапа»`,
      );
    const flag = flagNote(board, 'wave');
    if (flag) out.push(flag);
  }
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/** kermach companion (t1486): a companion session — an agent tab with a topic, next to the main session. */
const COMPANION_HELP = `kermach companion — сопутствующая сессия: вкладка агента рядом с главной сессией, обсуждает одну тему.
  kermach companion "тема" [--agent claude|codex|имя]
      открыть вкладку: заголовок — тема, первое сообщение — правила сопутствующей сессии (companion.md, на языке доски).
      Без --agent — агент главной сессии (настройка «главная:» в панели «Роадмапа»). Вкладка помнит, что она сопутствующая,
      и после перезапуска окна. Команда работает в терминале Kermach любого проекта, доска .kermach\\roadmap не нужна и не создаётся.
      Без доски правила не говорят о картах и о kermach main tell. Доска другого проекта в текущей папке — отказ.
  kermach companion list
      открытые сопутствующие: вкладка, агент, тема, когда писала в главную последний раз. Список хранит программа.
  kermach companion ask <вкладка> "вопрос"
      вопрос в сопутствующую: ждёт, пока там допечатают, и не вставляется в середину набранного.
      Подпись ставит программа по вкладке отправителя: «[главная сессия, вкладка <номер>, агент]», «[вкладка <номер>, агент, «имя»]»,
      «[сопутствующая „тема“, вкладка <номер>, агент]», «[человек, вкладка <номер>]» — терминал без агента, «[вкладка <номер>, терминал, «имя»]» — агент в терминале не проверен, «[без вкладки]» — вкладка не подтверждена по таблице процессов: команда не из вкладки или таблица не прочиталась.
Агент карты эти команды не зовёт: вопрос и итог он пишет в карту.
Коды выхода: 0 — да, 1 — нет темы, агента или такой сопутствующей, 2 — нет доступа, 3 — окно проекта закрыто, 4 — вкладка не открылась или демон не ответил.`;
/** Parses and runs kermach companion "topic" [--agent name] (t1486). */
async function companionCmd(a: string[]) {
  if (!a.length || a[0] === '--help' || a[0] === '-h' || a[0] === 'help') {
    process.stdout.write(`${COMPANION_HELP}\n`);
    return;
  }
  if ((a[0] === 'list' && a.length === 1) || a[0] === 'ask') return companionSub(a);
  const words: string[] = [];
  let agent = '';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--agent') {
      agent = a[++i] || '';
      if (!agent) die('companion: после --agent нужно имя агента, например --agent codex', 1);
      continue;
    }
    words.push(a[i]);
  }
  const topic = words.join(' ').trim();
  if (!topic) die('companion: нужна тема — kermach companion "тема" [--agent codex]', 1);
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH'))
    die(
      'нет доступа: kermach companion работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.',
      2,
    );
  // t1619: there may be no board — the project is taken from the terminal's signature; the program checks a board that was found against the project.
  const board = boardProject();
  const from = ENV('TAB_KEY') || '';
  const r = await ask({
    v: 1,
    auth: ENV('BROWSER_AUTH'),
    cmd: 'roadmap-cli',
    sub: 'companion',
    board,
    cwd: process.cwd(),
    a: { topic, ...(agent ? { agent } : {}) },
    ...(from ? { from } : {}),
  });
  if (!r || !r.ok)
    die(r && r.error ? `companion: ${r.error}` : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  process.stdout.write(
    `${clean([`вкладка: ${r.sid} «${r.title || topic}»`, `агент: ${r.agent}`, `тема: ${r.topic}`, ...(r.rules ? [`правила: ${r.rules}`] : [])].join('\n'))}\n`,
  );
}
/** kermach companion list and kermach companion ask <tab> "question" (t1488). */
async function companionSub(a: string[]) {
  const ask1 = a[0] === 'ask';
  const sid = ask1 ? String(a[1] || '').trim() : '';
  const text = ask1 ? a.slice(2).join(' ').trim() : '';
  if (ask1 && (!sid || !text))
    die(
      'companion ask: нужны вкладка и вопрос — kermach companion ask <вкладка> "вопрос"; вкладки — kermach companion list',
      1,
    );
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH'))
    die(
      'нет доступа: kermach companion работает только в терминале Kermach. Терминал открыт до обновления Kermach — откройте вкладку заново',
      2,
    );
  const board = boardProject();
  const from = ENV('TAB_KEY') || '';
  const r = await ask({
    v: 1,
    auth: ENV('BROWSER_AUTH'),
    cmd: 'roadmap-cli',
    sub: ask1 ? 'companion-ask' : 'companion-list',
    board,
    cwd: process.cwd(),
    a: ask1 ? { sid, text, pid: String(process.pid) } : { pid: String(process.pid) },
    ...(from ? { from } : {}),
  });
  if (!r || !r.ok)
    die(
      r && r.error ? `companion ${a[0]}: ${r.error}` : 'ответ не той формы',
      r && Number.isInteger(r.code) ? r.code : 3,
    );
  if (ask1) {
    process.stdout.write(
      `${clean(`вопрос — в очереди сопутствующей ${r.sid} «${r.topic}» (${r.agent}): дойдёт, когда там ничего не набрано и нет открытого запроса разрешения или вопроса с вариантами`)}\n`,
    );
    return;
  }
  const list = Array.isArray(r.list) ? r.list : [];
  if (!list.length) {
    process.stdout.write('сопутствующих сессий нет — открыть: kermach companion "тема"\n');
    return;
  }
  const at = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'нет';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  process.stdout.write(
    `${clean(list.map((c: any) => `${c.sid}  ${c.agent}  «${c.topic}»  писала в главную: ${c.told ? at(c.told) : 'нет'}`).join('\n'))}\n`,
  );
}

/** kermach agent (t1611): a tab of any installed agent with a task, without a board and without plugins. */
const AGENT_HELP = `kermach agent — другие агенты программы: вкладка агента с заданием в окне этого проекта. Доска «Роадмапа» не нужна.
  kermach agent list
      агенты программы (claude, codex, остальные из каталога): установлен ли, включён ли, открыта ли уже его вкладка этой командой.
  kermach agent open <имя> "задание"
      задание агенту. Эта команда уже открыла вкладку этого агента и она жива — задание вводится в неё, разговор с агентом продолжается.
      Такой вкладки нет — новая вкладка, задание — её первое сообщение. Печатает номер вкладки, дальше работает kermach tab list.
  kermach agent open <имя> --new "задание"
      всегда новая вкладка, даже если вкладка этого агента уже открыта.
  kermach agent open <имя> [--new] -
      задание из потока ввода: для длинного текста и текста с кавычками и переводами строк.
Разрешения у вкладки те же, что у вкладки из меню «+». Задание передаётся как есть, правил от программы к нему не добавляется.
Задание длиннее 16000 знаков ложится файлом в .kermach\\prompts проекта, первое сообщение — ссылка на файл. Предел команды — 60000 байт.
Агент не берёт сообщение при запуске (amp, hermes, devin, kimi, muse, zcode) — задание вводится во вкладку после старта, вывод об этом говорит.
В открытую вкладку задание идёт так же, как ввод после старта: многострочное и длиннее 1000 знаков — файлом и ссылкой.
Вкладки из меню «+», агентов карт, главной сессии и вкладку, из которой позвали, команда не трогает. После перезапуска демона терминалов прежние вкладки она не узнаёт.
Открытая вкладка ждёт ответа на запрос разрешения или в её поле набран текст — команда ждёт до 40 с, потом отказ с кодом 5.
Коды выхода: 0 — да, 1 — нет задания, такого агента или он не установлен или выключен, 2 — нет доступа, 3 — окно проекта закрыто, 4 — вкладка не открылась
или задание в неё не ушло, 5 — открытая вкладка агента занята, задание не отправлено.`;
/** The program's request limit is 64 KiB (cli.js LIMIT.req): checked up front, with a clear message. */
const AGENT_REQ_MAX = 60000;
/** Parses and runs kermach agent (t1611). */
async function agentCmd(a: string[]) {
  if (!a.length || a[0] === '--help' || a[0] === '-h' || a[0] === 'help') {
    process.stdout.write(`${AGENT_HELP}\n`);
    return;
  }
  if (a[0] !== 'list' && a[0] !== 'open')
    die(`нет такой команды: agent ${a[0]}. Есть list и open, справка — kermach agent --help`, 1);
  if (a[0] === 'list' && a.length > 1) die(`agent list: лишний аргумент ${a[1]}`, 1);
  const q: any = { v: 1, auth: ENV('BROWSER_AUTH'), cmd: `agent-${a[0]}`, cwd: process.cwd() };
  // t1760: our own tab is sent along so that the task does not go into the tab itself and list does not show it as an open agent tab.
  const from = ENV('TAB_KEY') || '';
  if (from) q.from = from;
  if (a[0] === 'open') {
    const name = String(a[1] || '').trim();
    if (!name) die('agent open: нужно имя агента — kermach agent open <имя> "задание"; имена — kermach agent list', 1);
    // t1760: --new counts only as a separate word right after the name; a task passed as one argument starting with "--new" stays a task.
    const fresh = a[2] === '--new';
    const rest = a.slice(fresh ? 3 : 2);
    const piped = rest[0] === '-' && rest.length === 1;
    const text = piped ? stdinText().text : rest.join(' ');
    if (!text.trim()) die(`agent open: нужно задание — kermach agent open ${name} "задание"; вкладка не открыта`, 1);
    q.name = name;
    q.text = text;
    if (fresh) q.fresh = true;
    if (Buffer.byteLength(JSON.stringify(q)) > AGENT_REQ_MAX)
      die(
        `agent open: задание больше предела команды (${AGENT_REQ_MAX} байт); вкладка не открыта. Положите текст файлом в папку проекта и попросите агента прочитать этот файл`,
        1,
      );
  }
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH'))
    die(
      'нет доступа: kermach agent работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.',
      2,
    );
  const r = await ask(q);
  if (!r || !r.ok)
    die(r && r.error ? `agent ${a[0]}: ${r.error}` : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  if (a[0] === 'list') {
    process.stdout.write(
      `${clean((r.agents || []).map((x: any) => `${x.id}  ${x.title}  ${!x.found ? 'не установлен' : x.enabled ? 'установлен' : 'установлен, выключен в «Настройках» → «Агенты»'}${x.found && !x.prompt ? '  (задание вводится после старта)' : ''}${x.tab ? `  открыта вкладка ${x.tab}: задание пойдёт в неё` : ''}`).join('\n'))}\n`,
    );
    return;
  }
  process.stdout.write(
    `${clean([`вкладка: ${r.sid} «${r.title}»${r.reused ? ' — уже открыта, новая не открывалась' : ''}`, `агент: ${r.agent}`, `задание: ${r.how}`, ...(r.unseen ? ['на экране задания не видно: посмотрите вкладку; если агент его не получил, напишите ему сами'] : []), ...(r.unlisted ? ['окно ещё не показало вкладку: kermach tab list увидит её чуть позже'] : [])].join('\n'))}\n`,
  );
}

const MAIN_HELP = `kermach main — главная сессия окна проекта: вкладка с пометкой «Главная», куда приходят сообщения о картах.
  kermach main                 кто главная (вкладка, агент), первые строки SESSION-now.md проекта, карты «ждёт ответа»
  kermach main tell "текст"    строка в главную с меткой «[сопутствующая „тема“, вкладка <номер>, агент]» — только из вкладки сопутствующей сессии.
                               Строка ждёт, пока человек допечатает в главной, и не вставляется в середину набранного.
Агент карты эти команды не зовёт: вопрос и итог он пишет в карту.
Коды выхода: 0 — да, 1 — не та вкладка или нет текста, 2 — нет доступа, 3 — главной нет или окно проекта закрыто, 4 — демон не ответил.`;
/** kermach main [tell "text"] (t1487). */
async function mainCmd(a: string[]) {
  if (a[0] === '--help' || a[0] === '-h' || a[0] === 'help') {
    process.stdout.write(`${MAIN_HELP}\n`);
    return;
  }
  const tell = a[0] === 'tell';
  if (a.length && !tell) die(`main: нет такой подкоманды: ${a[0]} — kermach main или kermach main tell "текст"`, 1);
  const text = tell ? a.slice(1).join(' ').trim() : '';
  if (tell && !text) die('main: нужен текст — kermach main tell "текст"', 1);
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH'))
    die(
      'нет доступа: kermach main работает только в терминале Kermach. Терминал открыт до обновления Kermach — откройте вкладку заново',
      2,
    );
  const board = boardProject();
  if (!board)
    die(
      `нет доступа: ни в ${process.cwd()}, ни выше нет доски .kermach\\roadmap — kermach main запускают из папки проекта`,
      2,
    );
  const from = ENV('TAB_KEY') || '';
  const r = await ask({
    v: 1,
    auth: ENV('BROWSER_AUTH'),
    cmd: 'roadmap-cli',
    sub: tell ? 'main-tell' : 'main',
    board,
    a: tell ? { text, pid: String(process.pid) } : { pid: String(process.pid) },
    ...(from ? { from } : {}),
  });
  if (!r || !r.ok)
    die(r && r.error ? `main: ${r.error}` : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  if (tell) {
    process.stdout.write(
      `${clean(`строка — в очереди главной ${r.sid} (${r.agent}): дойдёт, когда там ничего не набрано и нет открытого запроса разрешения или вопроса с вариантами`)}\n`,
    );
    return;
  }
  const out = [`главная: ${r.sid} «${r.title || ''}»${r.self ? ' — это эта вкладка' : ''}`, `агент: ${r.agent}`];
  out.push(
    Array.isArray(r.now) && r.now.length
      ? `над чем работает (SESSION-now.md):\n${r.now.map((l: string) => `  ${l}`).join('\n')}`
      : 'над чем работает: SESSION-now.md в проекте нет',
  );
  out.push(
    Array.isArray(r.waiting) && r.waiting.length
      ? `ждут ответа (${r.waiting.length}):\n${r.waiting.map((l: string) => `  ${l}`).join('\n')}`
      : 'ждут ответа: нет',
  );
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

/** kermach copy (t1172, the git design document, section (v)): project copies for an agent. The core is src\main\worktree.js; no Kermach window is needed. */
const COPY_HELP = `kermach copy — копии проекта под git для работы агента: своя папка «<Проект>-копии\\<имя>» и своя ветка kermach/<имя>.
Работает из папки проекта или из папки копии. Окно Kermach не нужно.

  kermach copy new [имя]               новая копия; без имени — <проект>-ММДД-ЧЧММ. Несохранённые правки проекта
                                       (изменённые и новые файлы) попадают в копию; коммит в проекте для этого не нужен.
                                       Файлы настроек вне git (.env и подобные) копируются, но в историю проекта не попадают.
                                       Печатает путь копии и ветку; дальше работайте в копии: cd <путь>
  kermach copy list                    копии проекта: имя, ветка, коммитов сверх проекта, файлов с несохранёнными правками, путь
  kermach copy diff [имя] [--stat]     что изменено в копии против проекта, от общей основы, с несохранёнными правками копии;
                                       --stat — файлы и «+N −M», без него — сам дифф
  kermach copy merge [имя]             влить копию в проект: коммит слияния в текущую ветку проекта. Сначала проверка без касания
                                       папок; конфликт — ничего не меняется, печатаются файлы и строки, код 2. Несохранённые
                                       правки в копии — отказ: закоммитьте их в копии. Несохранённые правки человека в проекте
                                       в тех же файлах, отличные от итога, — отказ со списком; совпадающие с итогом не мешают.
                                       Файл настроек проекта (.env и подобные) попал бы в историю — отказ: внесите его
                                       в .gitignore и закоммитьте .gitignore
  kermach copy remove [имя] [--force]  удалить копию: папку и ветку kermach/<имя>, если она влита. Несохранённые правки
                                       в копии — отказ со списком файлов; --force — удалить и с ними. Из папки копии не удаляется:
                                       сначала cd в папку проекта
  kermach copy --help                  эта справка
Без имени — копия, в папке которой вы стоите; в папке проекта — единственная копия, их несколько — назовите имя из list.
Отчёт агента: имя копии и ветка, вывод kermach copy diff --stat, итог kermach copy merge дословно, удалена ли копия.

Коды выхода: 0 — готово, 1 — не те аргументы или копия не названа, 2 — конфликт слияния, ничего не изменено,
3 — не проект под git или копии нет, 4 — отказ или сбой git: несохранённые правки, папка занята, имя занято.`;

function copyArgs(rest: string[]) {
  if (!rest.length || rest.includes('--help') || rest.includes('-h') || rest[0] === 'help') return { help: true };
  const sub = rest[0];
  const flags = ({ list: [], new: [], diff: ['--stat'], merge: [], remove: ['--force'] } as Record<string, string[]>)[
    sub
  ];
  if (!flags)
    die(`нет такой команды: copy ${sub}. Есть new, list, diff, merge и remove, справка — kermach copy --help`, 1);
  const args = rest.slice(1);
  const bad = args.find((a) => a.startsWith('-') && !flags.includes(a));
  if (bad) die(`copy ${sub}: не понял аргумент ${bad}. Справка — kermach copy --help`, 1);
  const pos = args.filter((a) => !a.startsWith('-'));
  if (pos.length > (sub === 'list' ? 0 : 1))
    die(`copy ${sub}: лишний аргумент ${pos[sub === 'list' ? 0 : 1]}. Справка — kermach copy --help`, 1);
  return { sub, name: pos[0] || '', stat: args.includes('--stat'), force: args.includes('--force') };
}

async function copyCmd(o: { sub: string; name: string; stat: boolean; force: boolean }) {
  const worktree = require(path.join(__dirname, '..', '..', 'dist', 'main', 'worktree.js'));
  // The command speaks Russian, so its refusals come from ru.json; the language of the settings is not asked, settings.js needs electron.
  const i18n = require(path.join(__dirname, '..', '..', 'dist', 'main', 'i18n.js'));
  const ruFile = () => path.join(__dirname, '..', '..', 'plugins', 'translate', 'ru.json');
  worktree.useText(i18n.make({ lang: () => '', plugins: () => [], pluginOn: () => false, log: () => {}, ruFile }).t);
  const at = await worktree.placeOf(process.cwd());
  // t1669 (d447): when Git is missing, the refusal names Git instead of saying "not a project under git".
  if (!at && !(await worktree.hasGit(process.cwd()))) die(`kermach copy: ${worktree.noGitText()}`, 3);
  if (!at) die('не проект под git: kermach copy работает в папке проекта с git или в папке его копии', 3);
  if (o.sub === 'new') {
    if (at.copy) die(`вы в копии ${at.copy}. Новую копию делайте из папки проекта: cd "${at.main}"`, 1);
    if (o.name && !/^[\p{L}\p{N}._-]{1,60}$/u.test(o.name))
      die('copy new: имя — буквы, цифры, точка, дефис, подчёркивание, до 60 знаков', 1);
    const r = await worktree.create(at.main, { name: o.name || undefined });
    if ('error' in r) die(`копия не создана: ${r.error}`, 4);
    process.stdout.write(
      `${clean(
        [
          `копия: ${r.path}`,
          `ветка: ${r.branch}`,
          r.changed
            ? `несохранённые правки проекта в копии: файлов ${r.changed}`
            : 'от последнего коммита: несохранённых правок в проекте нет',
          ...(r.copied.length ? [`файлы настроек вне git скопированы: ${r.copied.join(', ')}`] : []),
          ...(r.exposed.length
            ? [
                `git в копии видит ${r.exposed.join(', ')} — в git не добавляйте: внесите в .gitignore и закоммитьте .gitignore, иначе копия не вольётся`,
              ]
            : []),
          ...(r.nested.length
            ? [`пропущены вложенные git без коммитов (в копию не попадают): ${r.nested.join(', ')}`]
            : []),
          // t1669 (d632): with more than 100 untracked files the snapshot is taken without them (t1561); the agent must know about it.
          ...(r.untracked
            ? [`неотслеженных файлов ${r.untracked} — в копию не попадают; нужные — git add в проекте до копии`]
            : []),
          `перейди: cd "${r.path}"`,
        ].join('\n'),
      )}\n`,
    );
    return;
  }
  const all = await worktree.copies(at.main);
  if (!all) die('git не ответил: git worktree list', 4);
  if (o.sub === 'list') {
    const out = all.map(
      (c: any) =>
        `${c.name}\t${c.branch}\tкоммитов ${c.ahead}\tнесохранённых файлов ${c.dirty}\t${c.missing ? '(папки нет) ' : ''}${c.path}`,
    );
    process.stdout.write(`${clean(out.length ? out.join('\n') : 'копий нет. Новая — kermach copy new [имя]')}\n`);
    return;
  }
  const names = all.map((c: any) => c.name).join(', ') || 'копий нет';
  const key = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const c = o.name
    ? all.find((x: any) => x.name === o.name || x.branch === o.name || x.branch === `kermach/${o.name}`)
    : at.copy
      ? all.find((x: any) => key(x.path) === key(at.copy as string))
      : all.length === 1
        ? all[0]
        : undefined;
  if (!c)
    die(
      o.name || at.copy ? `нет копии ${o.name || at.copy}. Копии: ${names}` : `назовите копию: ${names}`,
      o.name || at.copy ? 3 : 1,
    );
  if (o.sub === 'merge') {
    const r = await worktree.mergeCopy(at.main, c);
    if ('nothing' in r) {
      process.stdout.write(`нечего вливать: в ${c.branch} нет коммитов сверх проекта\n`);
      return;
    }
    if ('conflict' in r) {
      const out = r.conflict.map((x: any) => `  ${x.file}${x.lines ? `:${x.lines}` : ''}`);
      process.stderr.write(`${clean(`конфликт, ничего не изменено:\n${out.join('\n')}`)}\n`);
      process.exit(2);
    }
    if ('error' in r) {
      const list = r.copyDirty || r.humanDirty;
      die(`не влито: ${r.error}${list ? `\n${list.map((f: string) => `  ${f}`).join('\n')}` : ''}`, 4);
    }
    process.stdout.write(
      `${clean(`влито: ${r.merged} файлов из ${c.branch}, коммит ${r.commit.slice(0, 8)}\n${r.files.map((f: any) => `  ${f}`).join('\n')}`)}\n`,
    );
    return;
  }
  if (o.sub === 'diff') {
    const r = await worktree.diffCopy(at.main, c, { stat: o.stat });
    if ('error' in r) die(r.error, 4);
    if ('patch' in r) {
      process.stdout.write(r.patch ? clean(r.patch).replace(/\n?$/, '\n') : 'отличий нет\n');
      return;
    }
    const out = r.files.map((f: any) => `${f.path}\t${f.binary ? 'двоичный' : `+${f.add} −${f.del}`}`);
    out.push(r.files.length ? `файлов ${r.files.length}, +${r.add} −${r.del}` : 'отличий нет');
    process.stdout.write(`${clean(out.join('\n'))}\n`);
    return;
  }
  const cwd = key(process.cwd());
  if (cwd === key(c.path) || cwd.startsWith(key(c.path) + path.sep))
    die(`вы в папке копии — её нельзя удалить отсюда. Сначала: cd "${at.main}"`, 4);
  const r = await worktree.remove(c.path, { force: o.force });
  if ('error' in r) {
    const more = r.dirty
      ? `\n${r.dirty.map((f: string) => `  ${f}`).join('\n')}\nудалить и с ними — kermach copy remove ${c.name} --force`
      : '';
    die(
      `копия не удалена: ${r.error}${r.busy ? '. Папку держит другая программа или вкладка Kermach в копии — закройте её' : ''}${more}`,
      4,
    );
  }
  process.stdout.write(
    `${clean(`удалено: ${c.path}\nветка ${r.branch} ${r.branchDeleted ? 'удалена (влита в проект)' : 'осталась: в проект не влита'}`)}\n`,
  );
}

/** kermach sessions (t809): the tabs of all projects straight from the daemon — for the orchestrator that watches agents in different windows. */
const SESSIONS_HELP = `kermach sessions — все вкладки-терминалы всех проектов Kermach: что открыто, кто работает, где журнал разговора.
Спрашивает демон терминалов напрямую: окно проекта не нужно, запускать можно из любой папки. Демон не запущен — код 3.

  kermach sessions                     по строке на вкладку: номер (sid), проект, вид, состояние, когда сообщено,
                                       номер разговора Claude или Codex, путь к журналу разговора
  kermach sessions --tail N            то же и последние N строк экрана каждой вкладки (до 200), секреты скрыты
  kermach sessions --json              то же в JSON (с --tail — поле tail)
  kermach sessions --help              эта справка
Состояние: working — работает, waiting — ждёт ответа человека, done — ход закончен, error — ошибка, exited — вышел; «—» — состояния нет.
Журнал разговора читается целиком только по слову человека: для присмотра хватает состояния и --tail.

Коды выхода: 0 — готово, 1 — не те аргументы, 3 — демон не запущен или не ответил.`;

function sessionsArgs(rest: string[]) {
  if (rest.includes('--help') || rest.includes('-h') || rest[0] === 'help') return { help: true };
  const o: { tail?: number; json?: boolean } = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--json') o.json = true;
    else if (a === '--tail') {
      const n = Number(rest[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 200) die('--tail: число строк, от 1 до 200', 1);
      o.tail = n;
    } else die(`не понял аргумент ${a}. Справка — kermach sessions --help`, 1);
  }
  return o;
}

// Secrets in the screen tail (t809): a module shared with the daemon (t1135).

/**
 * The path to the conversation log, as hasConversation in main\terminals.js does it: for Claude, <id>.jsonl in any subfolder of projects in CLAUDE_CONFIG_DIR (else ~\.claude),
 * for Codex, sessions\YYYY\MM\DD\rollout-…-<id>.jsonl in CODEX_HOME. If it is not found — ''.
 */
function conversationFile(id: string, kind: 'claude' | 'codex') {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return '';
  const subdirs = (d: string) => {
    try {
      return fs
        .readdirSync(d, { withFileTypes: true })
        .filter((x) => x.isDirectory())
        .map((x) => path.join(d, x.name));
    } catch {
      return [];
    }
  };
  if (kind === 'codex') {
    const tail = `-${id.toLowerCase()}.jsonl`;
    // Newest days first: a tab's conversation is usually today's.
    const days = subdirs(path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions'))
      .flatMap(subdirs)
      .flatMap(subdirs)
      .sort()
      .reverse();
    for (const day of days) {
      try {
        const f = fs.readdirSync(day).find((x) => x.toLowerCase().endsWith(tail));
        if (f) return path.join(day, f);
      } catch {}
    }
    return '';
  }
  const claudeHome = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
  for (const d of subdirs(path.join(claudeHome, 'projects')))
    if (fs.existsSync(path.join(d, `${id}.jsonl`))) return path.join(d, `${id}.jsonl`);
  return '';
}

/** Project names by path, from projects.json in the daemon's data folder; if there is no file or no such project, the folder name. */
function projectNames() {
  const { DATA_DIR } = protocol();
  const m: Map<string, string> = new Map();
  try {
    for (const p of JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'projects.json'), 'utf8')).projects || [])
      if (p && p.path) m.set(pathKey(p.path), String(p.name || ''));
  } catch {}
  return (dir: string) => m.get(pathKey(dir)) || path.basename(String(dir || '')) || '—';
}
const pathKey = (p: string) => {
  const r = path.resolve(String(p || ''));
  return process.platform === 'win32' ? r.toLowerCase() : r;
};

/**
 * kermach sessions (t809): list from the daemon; for each tab the conversation id and log, and with --tail also read and the last lines.
 * It does not start the daemon: if there is none, exit code 3.
 */
async function sessionsCmd(o: { tail?: number; json?: boolean }) {
  const { connect } = daemonClient();
  const ms = 15000;
  let c: any = null;
  const timer = setTimeout(() => {
    if (c) c.close();
    die(`демон терминалов не ответил за ${ms / 1000} с`, 3);
  }, ms);
  try {
    c = await connect({ role: 'cli', name: 'kermach sessions' });
  } catch (e) {
    die(`демон терминалов не принял подключение: ${(e as any).message || e}`, 3);
  }
  if (!c) die('демон терминалов не запущен: откройте Kermach', 3);
  const r = await c.request('list').catch((e: any) => die(`список вкладок не получен: ${e.message || e}`, 3));
  const name = projectNames();
  const list = [];
  for (const s of r.sessions || []) {
    const meta = s.meta || {};
    const kind = String(meta.kind || 'shell');
    const conv = String((kind === 'codex' ? meta.codexSessionId : meta.claudeSessionId) || '');
    const x: any = {
      sid: s.sid,
      project: name(s.project),
      projectPath: s.project || '',
      kind,
      state: s.state || '',
      stateAt: s.stateAt || '',
      title: s.autoTitle || s.title || '',
      conversation: conv,
      journal: conv && (kind === 'claude' || kind === 'codex') ? conversationFile(conv, kind) : '',
    };
    if (meta.logPath) x.screenLog = String(meta.logPath);
    if (o.tail) {
      const text = await c.request('read', { sid: s.sid, format: 'text' }).then(
        (t: any) => String(t.text || ''),
        () => null,
      );
      x.tail =
        text === null
          ? null
          : hideSecrets(
              text
                .split('\n')
                .map((l: string) => l.replace(/\s+$/, ''))
                .filter(Boolean)
                .slice(-o.tail)
                .join('\n'),
            );
    }
    list.push(x);
  }
  clearTimeout(timer);
  c.close();
  if (o.json) {
    process.stdout.write(`${JSON.stringify(list, null, 2).replace(CONTROL, '').replace(BIDI, '')}\n`);
    return;
  }
  if (!list.length) {
    process.stdout.write('вкладок нет\n');
    return;
  }
  const out = [];
  for (const x of list) {
    out.push(
      `${x.sid}\t${x.project}\t${x.kind}\t${x.state || '—'}\t${x.stateAt || '—'}\t${x.conversation || '—'}\t${x.journal || '—'}`,
    );
    if (o.tail) {
      out.push(
        x.tail === null
          ? '  (экран не прочитан)'
          : x.tail
            ? x.tail
                .split('\n')
                .map((l: string) => `  | ${l}`)
                .join('\n')
            : '  (экран пуст)',
      );
    }
  }
  process.stdout.write(`${clean(out.join('\n'))}\n`);
}

async function main() {
  // t841: kermach code is a search over the code map, without a window; parsing and help are in plugins\roadmap\codemap\cli.js.
  // t1264: kermach --version prints the number from src\package.json, the same as in Settings.
  if (process.argv[2] === '--version' || process.argv[2] === '-v') {
    process.stdout.write(`${require(path.join(__dirname, '..', '..', 'package.json')).version}\n`);
    return;
  }
  if (process.argv[2] === 'code')
    return require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'codemap', 'cli.js')).main(
      process.argv.slice(3),
    );
  // kermach docs keeps the list of the project's documents in .kermach\documents.jsonl, without a window; parsing and help are in plugins\roadmap\docs.js.
  if (process.argv[2] === 'docs')
    return require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'docs.js')).main(process.argv.slice(3));
  // t1157: kermach tasks handles the project's tasks in the files of .kermach\tasks, without a window; parsing and help are in plugins\tasks\cli.js.
  if (process.argv[2] === 'tasks')
    return require(path.join(__dirname, '..', '..', 'plugins', 'tasks', 'cli.js')).main(process.argv.slice(3));
  // t1369: kermach batch runs batches of requests (Message Batches API) without a window, over the Credits bridge; parsing and help are in plugins/credits/batch-cli.js.
  if (process.argv[2] === 'batch')
    return require(path.join(__dirname, '..', '..', 'plugins', 'credits', 'batch-cli.js')).main(process.argv.slice(3));
  // t1517: kermach credits handles credit jobs in the files of .kermach\credits, without a window and without Roadmap; parsing and help are in plugins\credits\cli.js.
  if (process.argv[2] === 'credits')
    return require(path.join(__dirname, '..', '..', 'plugins', 'credits', 'cli.js')).main(process.argv.slice(3));
  // t1915: kermach auto lets an agent create and edit the project's automations; only a human in the window turns them on or deletes them. Parsing and help are in plugins\automations\cli.js.
  if (process.argv[2] === 'auto')
    return require(path.join(__dirname, '..', '..', 'plugins', 'automations', 'cli.js')).main(process.argv.slice(3));
  // t1172: kermach copy handles project copies, without a window; the core is main\worktree.js.
  // t1431: kermach diag cpu [seconds] takes a CPU profile of the program's main process, over the same pipe as kermach tab.
  if (process.argv[2] === 'diag') {
    const a = process.argv.slice(3);
    if (!a.length || a[0] === '--help' || a[0] === '-h' || a[0] === 'help') {
      process.stdout.write(`${DIAG_HELP}\n`);
      return;
    }
    if (a[0] !== 'cpu') die(`нет такой команды: diag ${a[0]}. Есть cpu, справка — kermach diag --help`, 1);
    if (a.length > 2) die(`diag cpu: лишний аргумент ${a[2]}`, 1);
    const sec = a[1] === undefined ? 30 : Number(a[1]);
    if (!Number.isInteger(sec) || sec < 1 || sec > 50) die('diag cpu: секунд — целое от 1 до 50', 1);
    if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH'))
      die(
        'нет доступа: kermach diag работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.',
        2,
      );
    process.stderr.write(`снимаю профиль главного процесса ${sec} с…\n`);
    const r = await ask({ v: 1, auth: ENV('BROWSER_AUTH'), cmd: 'diag-cpu', sec }, sec * 1000 + 20000);
    if (!r || !r.ok) die(r && r.error ? r.error : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
    process.stdout.write(`${clean(`${r.text}\n\nпрофиль: ${r.profile}\nсводка: ${r.summary}`)}\n`);
    return;
  }
  if (process.argv[2] === 'agent') return agentCmd(process.argv.slice(3));
  if (process.argv[2] === 'companion') return companionCmd(process.argv.slice(3));
  if (process.argv[2] === 'main') return mainCmd(process.argv.slice(3));
  if (process.argv[2] === 'copy') {
    const x = copyArgs(process.argv.slice(3));
    if ('help' in x) process.stdout.write(`${COPY_HELP}\n`);
    else await copyCmd(x as any);
    return;
  }
  const o = parse(process.argv.slice(2));
  if ('roadmap' in o) {
    const r = (o as any).roadmap;
    if (r.help) process.stdout.write(`${ROADMAP_HELP}\n`);
    else if (r.run) await roadmapRun(r.run, !!r.bg, r.one, !!r.credits);
    else await roadmap(r);
    return;
  }
  // The key is tabCmd, not tab: o.tab of kermach browser is the tab number (--tab N), t1062.
  if ('tabCmd' in o) {
    const t = (o as any).tabCmd;
    if (t.help) process.stdout.write(`${TAB_HELP}\n`);
    else await tabCmd(t);
    return;
  }
  // kermach sessions (t809): asks the daemon directly, without the window's pipe — works from any folder.
  if ('sessions' in o) {
    const x = (o as any).sessions;
    if (x.help) process.stdout.write(`${SESSIONS_HELP}\n`);
    else await sessionsCmd(x);
    return;
  }
  // The general help lists all commands (t931, kermach tab t1052, kermach sessions t809); the help of kermach code comes from its cli.js, which loads only fs, path and its own skip.js.
  if ('help' in o) {
    process.stdout.write(
      `${'all' in o ? `${AUTO_LINE}\n\n${HELP}\n\n${ROADMAP_HELP}\n\n${require(path.join(__dirname, '..', '..', 'plugins', 'tasks', 'cli.js')).HELP}\n\n${require(path.join(__dirname, '..', '..', 'plugins', 'credits', 'cli.js')).HELP}\n\n${require(path.join(__dirname, '..', '..', 'plugins', 'credits', 'batch-cli.js')).HELP}\n\n${require(path.join(__dirname, '..', '..', 'plugins', 'automations', 'cli.js')).HELP}\n\n${TAB_HELP}\n\n${SESSIONS_HELP}\n\n${COPY_HELP}\n\n${COMPANION_HELP}\n\n${AGENT_HELP}\n\n${require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'codemap', 'cli.js')).HELP}\n\n${require(path.join(__dirname, '..', '..', 'plugins', 'roadmap', 'docs.js')).HELP}` : HELP}\n`,
    );
    return;
  }
  if (!ENV('BROWSER_PIPE') || !ENV('BROWSER_AUTH')) {
    die(
      'нет доступа: команда работает только в терминале Kermach. Терминал открыт до обновления программы — откройте новую вкладку.',
      2,
    );
  }
  const { json: _j, level: _l, ...q } = o;
  const r = await ask({ v: 1, auth: ENV('BROWSER_AUTH'), ...q });
  if (!r || !r.ok) die(r && r.error ? r.error : 'ответ не той формы', r && Number.isInteger(r.code) ? r.code : 3);
  if (o.json) {
    // --level applies in --json too (t388): the list is the same as in the normal output; the dropped counters and the other answer fields stay as they came.
    const out = o.cmd === 'console' && Array.isArray(r.list) ? { ...r, list: byLevel(r.list, o.level) } : r;
    process.stdout.write(`${JSON.stringify(out, null, 2).replace(CONTROL, '').replace(BIDI, '')}\n`);
    return;
  }
  print(o, r);
}

// The channel refusal from plugin code the commands load (it requires protocol.js itself): the same line and code
// instead of «сбой команды» and a stack (refuseUnnamed).
main().catch((e) => {
  refuseUnnamed(e);
  die(`сбой команды: ${(e && e.stack) || e}`, 4);
});
