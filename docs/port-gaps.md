# The pass over `daemon.js`: what the port dropped (06.12.2026)

Asked in `docs/answers-03-r26.md` §5.5 after the network-folder gap of report §25.4: for every branch of the legacy
daemon with an effect outside it — a frame, a journal line, a process, a file — where it is in `daemon/next/` and which
test covers it, or "missing". `daemon/daemon.js` is 2561 lines; the code compared is `daemon/next/` at the commit that
carries this file.

## How it was done, and what this method cannot see

The pass is by indexes, each made by a script from the two sources, then every entry without a pair was read by hand:

1. the journal lines (`log(…)`), 89 templates in `daemon.js`;
2. the kinds of frames (`ev: '…'`) and the commands (`case '…'`);
3. the texts of refusals (`throw new Error(…)`);
4. the environment variables read;
5. the named constants (time limits, sizes) and their values;
6. the keys of the objects sent to a client;
7. every call that writes a file, starts or stops a process, or ends the daemon (`fs.*Sync` writes, `spawn`,
   `execFile`, `taskkill`, `process.kill`, `process.exit`).

**What it cannot see:** a branch that differs only in a condition — the same line, the same frame, the same call, but
taken in other cases. The network-folder gap of §25.4 was of that kind in part (it had its own constant and its own
refusal text, so indexes 3 and 5 would have caught it). The golden scenarios and the recorded transcripts are what
covers conditions; this pass does not replace them.

## What was found

| # | Branch of legacy | In next before | Kind | Now |
|---|---|---|---|---|
| 1 | `retryStaleSocket` (t222), `daemon.js` 1898–1911: outside Windows the pipe is a socket file; after a crash of the daemon the file stays and `listen` answers EADDRINUSE. Legacy connects to it: an answer — a live daemon, exit; a refusal — removes the file and listens again, once | missing: EADDRINUSE was always "the pipe is taken by another daemon", the daemon left with code 0 | **processes**: on macOS and Linux no daemon starts after a crash until the file is removed by hand | fixed, `infra/PipeServer.ts`; `test/unit/infra/pipe-server.test.mts` (4 tests) |
| 2 | `server.on('error')`, `daemon.js` 1888–1895: an error of the pipe other than EADDRINUSE — «ошибка канала: …» and `process.exit(1)` | the line was written, then the daemon ended as if the pipe were busy: code 0 | **processes**: the exit code. Nothing in the app reads it today | fixed, the same file; 1 test |

Both were in the same forty lines. Both are covered by a unit test with a fake `net` and not by a scenario: a socket
file cannot be made on Windows, where the scenarios run. 14 mutations of the two fixes and of D-009, 14 red.

Nothing else is missing by these indexes:

- **Frames:** the same seven kinds on both sides — `created`, `data`, `exit`, `hook`, `seen`, `state`, `updated`.
- **Commands:** the same fourteen — `attach`, `codexHook`, `create`, `detach`, `kill`, `list`, `read`, `resize`, `runs`,
  `seen`, `shutdown`, `sleep`, `update`, `write`.
- **Refusals:** every text of a `throw new Error(…)` of legacy is in next.
- **Environment:** every variable legacy reads is read by next or by a module the two share.
- **Constants:** every named limit has the same value (`SLEEP_EXIT_MS` 15000, `BUSY_ON_MS` 1000, `BUSY_OFF_MS` 3000,
  `BUSY_QUIET_MS` 6000, `SETTLE_MS` 1500, `LOUD_WORK_MS` 1500, `SAVE_MS` 1000, `JOLT_*` 150 / 300 / 1000,
  `TREE_KILL_MS` 5000, `CODEX_STOPPED_ROWS` 4, `CMD_SECRETS_MAX` 64, `CWD_WAIT_MS` 3000). `NEEDS_SESSION` is not a
  constant in next: the rule «нет терминала <sid>» is in `core/line.ts`.
- **Keys sent to a client:** every key of legacy is in next.

## Files, processes, the end of the daemon

| `daemon.js` | What | In `daemon/next/` |
|---|---|---|
| 51–57 | the journal: its folder, the turn to `.old.log` above 1 MB, the append | `infra/Log.ts` |
| 65–67 | an unhandled error while starting: two lines, exit 1 | `main.ts` `startFail` |
| 76–77 | a module that does not load: «упал: модуль …», exit 1 | `main.ts` `need` |
| 590 | the terminal is started (`pty.spawn`) | `infra/Pty.ts` |
| 1467, 1502 | the console is closed (`pty.kill`) | `infra/Pty.ts`, `infra/ProcessTree.ts` |
| 1482 | the tree is stopped: `taskkill /PID … /T /F`, limit 5 s, only while the root has not exited (t98) | `infra/ProcessTree.ts` |
| 1500 | outside Windows: a signal to the process group | `infra/ProcessTree.ts` `signalGroup` |
| 1543–1544 | the screen of a closed tab is written to its log | `infra/TabFiles.ts`, from `domain/Tab.ts` |
| 1589–1590 | `sessions.json` through a temporary file | `infra/SessionStore.ts` |
| 1612–1613 | the key of the pipe, mode 0600, through a temporary file | `infra/Host.ts` `writeKey` |
| 1745–1746 | the check of a network folder in a child process, limit 3 s | `infra/Host.ts` `liveDirProbeWith` (§25.4) |
| 1868 | the stop: exit 0.5 s after the trees are stopped | `Daemon.ts`, the end of the program |
| 1892 | the pipe is taken: «канал занят другим демоном, выхожу», exit 0 | `infra/PipeServer.ts` |
| 1894 | another error of the pipe: exit 1 | `infra/PipeServer.ts` — **was missing, #2** |
| 1905–1908 | the stale socket file | `infra/PipeServer.ts` — **was missing, #1** |
| 2328–2329 | `hooks-settings.json` through a temporary file | `infra/HookFiles.ts` |
| 2362 | the short 8.3 name of a path, through `cmd` | `infra/HookFiles.ts` |
| 2417–2430 | the check of the Codex hook: `codex app-server` started and stopped | `infra/HookFiles.ts` `codexAsk` — **differs on purpose, D-009** |
| 2515 | the result of that check saved | `infra/HookFiles.ts` |
| 2534 | `sessions.json` of the last run becomes `.previous.json` | `infra/SessionStore.ts` |
| 2549–2554 | a live daemon on the legacy pipe: exit 0 | `infra/PipeServer.ts` `legacyAlive` |

## The journal lines

The place in next is the line that holds most of the pieces of the template. The test is a file of `test/unit`,
`test/domain`, the golden scenarios or their transcripts that holds the words of the line; the copies of the legacy
daemon inside `test/golden/ported/` are not counted. "—" means: the line is in next, and no test names it. That is
not a gap of the port — the same lines were not named by a test in legacy either — it is the list of what a change
could break silently.

| `daemon.js` | The line (cut at 110 characters) | In `daemon/next/` | A test that names it |
|---|---|---|---|
| 65 | необработанная ошибка: ${err && err.stack \|\| err} | Daemon.ts:185 | domain/commands.test.mts, domain/daemon.test.mts (+3) |
| 66 | упал: ${String(err && err.message \|\| err).split('\n')[0]} | main.ts:41 | — |
| 76 | упал: модуль ${name} не загрузился — ${String(/** @type {any} */ (e) && /** @type {any} */ (e).message \|\| e).s… | main.ts:53 | — |
| 296 | копия экрана: сбой при смене размера (${e instanceof Error ? e.message : e}) — курсор не выровнен, разбор выво… | infra/keep-cursor.ts:60 | unit/infra/keep-cursor.test.mts, unit/infra/screen.test.mts |
| 431 | терминал ${sid}: поток вывода node-pty не закрыт — ${/** @type {any} */ (e).message \|\| e} | infra/Pty.ts:54 | — |
| 433 | терминал ${sid}: сокет ввода node-pty не закрыт — ${/** @type {any} */ (e).message \|\| e} | infra/Pty.ts:60 | — |
| 603 | терминал ${this.sid}: ввод не дошёл (${e.code \|\| e.message}) | infra/Pty.ts:86 | — |
| 671 | терминал ${this.sid}: прогрев — вышел предел ${WARM_MAX_MS / 3600000} ч, больше не грею | core/sleep.ts:91 | unit/core/sleep.test.mts, unit/core/warm.test.mts |
| 674 | терминал ${this.sid}: «готово» дольше ${sleepMin} мин, но не усыпляю — ${why} | core/sleep.ts:97 | unit/core/sleep.test.mts |
| 717 | терминал ${this.sid}: ход прогрева идёт дольше ${WARM_TURN_MS / 1000} с — больше не прячу его | core/warm.ts:111 | unit/core/warm.test.mts |
| 732 | терминал ${this.sid}: прогрев — вышел предел ${WARM_MAX_MS / 3600000} ч, больше не грею | core/sleep.ts:91 | unit/core/sleep.test.mts, unit/core/warm.test.mts |
| 739 | терминал ${this.sid}: прогрев пропущен — ${why} | core/warm.ts:151 | unit/core/warm.test.mts |
| 750 | терминал ${this.sid}: прогрев кеша, ${by === 'hand' ? 'claude запущен руками в терминале' :  | core/warm.ts:176 | — |
| 838 | терминал ${this.sid}: прогрев — поле ввода Claude не найдено ${WARM_MISS_LOG} раза подряд; Claude ${v \|\| '(вер… | core/warm.ts:164 | golden/scenarios/warm-hand.test.mts |
| 873 | терминал ${this.sid}: «готово» дольше ${sleepMin} мин — усыпляю claude: дерево pid ${p.pid}, разговор ${(this.… | core/sleep.ts:109 | unit/core/sleep.test.mts |
| 875 | терминал ${this.sid}: усыпление — taskkill упал: ${e && e.stack \|\| e} | domain/Tab.ts:313 | unit/domain/tab.test.mts |
| 882 | терминал ${this.sid}: claude вышел, а события выхода нет ${SLEEP_EXIT_MS} мс — считаю уснувшим | core/sleep.ts:137 | unit/core/sleep.test.mts |
| 883 | терминал ${this.sid}: claude не вышел за ${SLEEP_EXIT_MS} мс — сон отменён, вкладка работает как была | core/sleep.ts:148 | unit/core/sleep.test.mts |
| 894 | терминал ${this.sid}: claude уснул (код ${code}), экран оставлен, разбудит ввод | core/sleep.ts:168 | unit/core/sleep.test.mts |
| 919 | терминал ${this.sid}: ввод — бужу claude --resume ${i >= 0 ? args[i + 1] : '?'} | core/wake.ts:90 | unit/core/wake.test.mts |
| 926 | терминал ${this.sid}: claude не поднялся: ${msg} | core/wake.ts:105 | unit/core/wake.test.mts, unit/domain/tab.test.mts |
| 935 | терминал ${this.sid}: claude поднялся, pid ${p.pid \|\| 'не появился'} | core/wake.ts:121 | unit/core/wake.test.mts |
| 946 | терминал ${this.sid}: claude готов к вводу через ${now - t0} мс (${status ? 'строка состояния' : quiet ? 'выво… | core/wake.ts:142 | unit/core/wake.test.mts |
| 998 | терминал ${this.sid}: агент во вкладке ${this.runs \|\| 'нет'} → ${runs \|\| 'нет'}${k && !runs ?  | core/agent-state.ts:115 | unit/core/agent-state.test.mts |
| 1024 | терминал ${this.sid}: прогрев кеша — ход закончен (заголовок) | core/agent-state.ts:149 | unit/core/agent-state.test.mts |
| 1032 | терминал ${this.sid}: прогрев кеша — ход закончен | core/agent-state.ts:149 | unit/core/agent-state.test.mts |
| 1044 | терминал ${this.sid}: состояние ${this.state \|\| 'нет'} → ${state} (${by})${loud ? ' звук' : ''} | core/agent-state.ts:182 | unit/core/agent-state.test.mts, golden/ported/t334-states/check.js |
| 1126 | терминал ${this.sid}: строка хода не разобрана: ${/** @type {any} */ (e).stack \|\| e} | core/update.ts:433 | unit/core/update.test.mts |
| 1153 | терминал ${this.sid}: вид ${was \|\| 'нет'} → ${this.agent \|\| 'нет'}, состояние ${this.state} → нет (kind) | core/agent-state.ts:129 | unit/core/agent-state.test.mts, golden/ported/t-warm-tab/win.js |
| 1353 | терминал ${this.sid}: снимок для подписки не отправлен: ${/** @type {any} */ (e).stack \|\| e} | domain/TabShell.ts:156 | unit/domain/tab-shell.test.mts |
| 1396 | терминал ${this.sid}: вывод не прочитан: ${/** @type {any} */ (e).stack \|\| e} | domain/TabShell.ts:167 | unit/domain/tab-shell.test.mts |
| 1417 | терминал ${this.sid}: альтернативный экран сдвинут не программой — перерисовка | core/redraw.ts:55 | unit/core/redraw.test.mts |
| 1431 | терминал ${this.sid}: размер ${this.cols}x${this.rows} → ${cols}x${rows} | core/redraw.ts:34 | unit/core/redraw.test.mts |
| 1438 | терминал ${this.sid}: resize не прошёл: ${/** @type {any} */ (e).message \|\| e} | domain/Tab.ts:330 | — |
| 1474 | терминал ${this.sid}: номер ${pid} ${verdict === 'absent' ? 'уже свободен' :  | infra/ProcessTree.ts:107 | unit/infra/process-tree.test.mts, golden/ported/t1013-race/run.js |
| 1478 | терминал ${this.sid}: не узнал, свой ли номер ${pid} (PowerShell не ответил), гашу дерево как раньше | infra/ProcessTree.ts:112 | unit/infra/process-tree.test.mts |
| 1484 | терминал ${this.sid}: taskkill дерева ${pid} — код ${/** @type {any} */ (err).code} | infra/ProcessTree.ts:118 | unit/infra/process-tree.test.mts |
| 1509 | терминал ${this.sid}: группа ${pid} не вышла по SIGHUP за ${GROUP_KILL_MS} мс — SIGKILL | infra/ProcessTree.ts:73 | unit/infra/process-tree.test.mts |
| 1531 | терминал ${this.sid} ${this.sleep === 'asleep' ? 'закрыт спящим' : 'вышел'}, код ${code} | Daemon.ts:412 | domain/daemon.test.mts, domain/life.test.mts (+1) |
| 1545 | терминал ${this.sid}: экран записан в ${logPath} (${lines.length} строк) | domain/Tab.ts:284 | — |
| 1546 | терминал ${this.sid}: экран не записан в ${logPath}: ${/** @type {any} */ (e).message \|\| e} | domain/Tab.ts:286 | unit/domain/tab.test.mts |
| 1592 | не записал ${SESSIONS_FILE}: ${e} | infra/SessionStore.ts:80 | unit/infra/session-store.test.mts, golden/scenarios/persist.test.mts |
| 1615 | не записал ключ канала ${KEY_FILE}: ${/** @type {any} */ (e).code \|\| e} — окна не подключатся | infra/Host.ts:123 | — |
| 1625 | отказал клиенту: версия договора ${msg.v}, у демона ${PROTOCOL_VERSION} | core/line.ts:129 | unit/core/line.test.mts |
| 1632 | отказал клиенту ${String(msg.role \|\| '')} ${String(msg.name \|\| '')}: ${msg.key ? 'чужой ключ канала' : 'без кл… | core/line.ts:129 | unit/core/line.test.mts, domain/daemon.test.mts |
| 1719 | порог сна вкладок Claude: ${n ?  | core/line.ts:195 | unit/core/line.test.mts, domain/commands.test.mts (+1) |
| 1726 | остановка по просьбе клиента ${c.role} ${c.name} | core/line.ts:182 | unit/core/line.test.mts, domain/daemon.test.mts |
| 1767 | терминал ${ns.sid}: номер ${ns.pty.pid \|\| 'не появился'} уже при остановке демона — не открываю | Daemon.ts:326 | unit/infra/process-tree.test.mts, domain/life.test.mts (+1) |
| 1772 | терминал ${ns.sid} не запустился: ${ns.desc.file} в ${ns.desc.cwd} — консоль не подключилась | Daemon.ts:330 | unit/core/update.test.mts, unit/core/wake.test.mts (+4) |
| 1784 | терминал ${ns.sid} вышел раньше, чем ушёл ответ на create: ${ns.desc.file} в ${ns.desc.cwd}, pid ${ns.pty.pid} | Daemon.ts:344 | domain/late-signals.test.mts |
| 1788 | открыл терминал ${ns.sid}: ${ns.desc.file} в ${ns.desc.cwd}, pid ${ns.pty.pid} | Daemon.ts:349 | domain/daemon.test.mts, golden/ported/t1013-race/race.js |
| 1793 | терминал ${ns.sid}: create не закончен — ${/** @type {any} */ (e) && /** @type {any} */ (e).stack \|\| e} | Daemon.ts:308 | — |
| 1821 | терминал ${s.sid}: проверка сна упала: ${/** @type {any} */ (e).stack \|\| e} | core/codex-busy.ts:231 | golden/ported/t1013-race/race.js, golden/ported/t1216-launch/app-new/daemon/credits-tab.js (+4) |
| 1831 | терминал ${s.sid}: проверка прогрева упала: ${/** @type {any} */ (e).stack \|\| e} | core/codex-busy.ts:231 | golden/ported/t1013-race/race.js, golden/ported/t1216-launch/app-new/daemon/credits-tab.js (+4) |
| 1842 | нет ни терминалов, ни окон — выхожу | Daemon.ts:586 | domain/daemon.test.mts, golden/scenarios/channel-next.test.mts |
| 1861 | терминал ${s.sid}: остановка дерева упала — ${e && e.stack \|\| e} | Daemon.ts:277 | unit/infra/process-tree.test.mts, domain/commands.test.mts |
| 1878 | ошибка в команде ${msg && msg.cmd}: ${/** @type {any} */ (e).stack \|\| e} | Daemon.ts:685 | golden/ported/t333-title/check.js, golden/ported/t334-states/check.js (+1) |
| 1892 | канал занят другим демоном, выхожу | infra/PipeServer.ts:92 | unit/infra/pipe-server.test.mts |
| 1893 | ошибка канала: ${e} | infra/PipeServer.ts:119 | unit/infra/pipe-server.test.mts |
| 1905 | канал занят другим демоном, выхожу | infra/PipeServer.ts:92 | unit/infra/pipe-server.test.mts |
| 1907 | файл сокета ${PIPE} остался от прошлого демона (${/** @type {any} */ (err).code}) — удаляю и слушаю заново | infra/PipeServer.ts:108 | unit/infra/pipe-server.test.mts |
| 1927 | приёмник: отверг запрос ${req.url} — ${token.length ? 'чужой ключ' : 'без ключа'} | infra/HookServer.ts:39 | unit/infra/hook-server.test.mts |
| 1940 | приёмник: тело не JSON (${body.length} байт) | infra/HookServer.ts:57 | unit/infra/hook-server.test.mts, golden/transcripts/crooked-hooks.json |
| 1946 | ошибка приёмника хуков: ${e} | infra/HookServer.ts:66 | — |
| 2123 | приёмник: ${source} ${event} от вкладки ${tabKey}, которой нет, — отброшено; session_id ${sessionId \|\| 'нет'} | domain/hooks.ts:40 | — |
| 2124 | приёмник: ${source} ${event} — session_id ${sessionId} у вкладки ${bySession.sid}, ключ у ${s.sid}; верю ключу | domain/hooks.ts:44 | golden/transcripts/crooked-hooks.json |
| 2126 | приёмник: ${source} ${event} без вкладки, session_id ${sessionId \|\| 'нет'} | domain/hooks.ts:47 | golden/transcripts/crooked-hooks.json |
| 2138 | приёмник: codex ${event} — чужой номер разговора ${sessionId}, у вкладки ${s.sid} ${meta.codexSessionId}, сост… | core/hook-step.ts:110 | golden/transcripts/crooked-hooks.json |
| 2151 | приёмник: строка состояния — чужой номер разговора ${sessionId}, у вкладки ${s.sid} ${meta.claudeSessionId}, с… | core/hook-step.ts:110 | domain/hooks.test.mts, golden/transcripts/crooked-hooks.json |
| 2164 | приёмник: claude ${event} — чужой номер разговора ${sessionId}${e.agent_id ?  | core/hook-step.ts:153 | golden/transcripts/crooked-hooks.json |
| 2219 | вкладка ${s.sid}: разговор Claude ${meta.claudeSessionId \|\| 'нет'} → ${sessionId} (${why}) | core/codex-rollout.ts:93 | unit/core/codex-rollout.test.mts, golden/scenarios/codex-rollout.test.mts (+1) |
| 2232 | вкладка ${s.sid}: разговор Codex ${meta.codexSessionId \|\| 'нет'} → ${sessionId} (${why}) | core/codex-rollout.ts:93 | unit/core/codex-rollout.test.mts, golden/scenarios/codex-rollout.test.mts |
| 2279 | вкладка ${s.sid}: SessionStart от Codex не пришёл после первого ответа; журналов разговора в ${s.desc.cwd} с е… | core/codex-rollout.ts:84 | unit/core/codex-rollout.test.mts |
| 2301 | не прочитал ${file}: ${e} — crossSessionInbound: accept | infra/HookFiles.ts:96 | — |
| 2326 | crossSessionInbound: ${JSON.stringify(own)} из settings.json человека — accept во вкладки не кладу | infra/HookFiles.ts:128 | — |
| 2332 | не записал ${HOOKS_SETTINGS}: ${e} — Claude будет без хуков | infra/HookFiles.ts:134 | — |
| 2364 | короткое имя ${full} не узнал: ${e} | infra/HookFiles.ts:162 | — |
| 2366 | у ${full} нет короткого имени 8.3 — хук Codex через «& "путь"», он сработает только в PowerShell | infra/HookFiles.ts:165 | — |
| 2383 | node.exe в PATH не найден — Codex будет без хуков, номер найдёт codexRollout | infra/HookFiles.ts:185 | — |
| 2427 | codex app-server ${p.pid}: taskkill дерева — код ${/** @type {any} */ (err).code} | infra/HookFiles.ts:248 | — |
| 2485 | хук Codex: итог прошлой проверки из ${CODEX_HOOK_FILE} — ${saved.check.state} | infra/HookFiles.ts:348 | unit/infra/hook-files.test.mts |
| 2506 | Codex ${second.version \|\| '?'} сменил формулу хэша хука: был ${was}, хэш взят у Codex | infra/HookFiles.ts:377 | — |
| 2512 | хук Codex${r.version ? ' ' + r.version : ''}: ${r.state === 'off' ?  | infra/HookFiles.ts:165 | unit/infra/hook-files.test.mts, golden/ported/t1210-hooks/probe.js |
| 2515 | не записал ${CODEX_HOOK_FILE}: ${e} | infra/HookFiles.ts:391 | unit/infra/hook-files.test.mts |
| 2539 | слушаю ${PIPE}, версия договора ${PROTOCOL_VERSION}; режим ${/** @type {any} */ (process).type \|\| 'node'}, пап… | core/line.ts:129 | unit/core/line.test.mts, domain/daemon.test.mts (+1) |
| 2540 | приёмник хуков: 127.0.0.1:${port}, файл настроек ${hooksSettings \|\| 'не записан'} | Daemon.ts:219 | domain/daemon.test.mts |
| 2549 | на старом канале ${LEGACY_PIPE} слушает живой демон, выхожу | infra/PipeServer.ts:68 | golden/ported/t1316-legacy/check.js |
| 2553 | старый канал ${LEGACY_PIPE} занят живым демоном, выхожу | infra/PipeServer.ts:70 | golden/ported/t1316-legacy/check.js |
| 2559 | необработанная ошибка: ${e.stack \|\| e} | Daemon.ts:185 | domain/commands.test.mts, domain/daemon.test.mts (+3) |

89 lines; 0 missing in next; 20 named by no test.

## The 20 lines, triaged (06.12.2026)

Asked in `docs/answers-03-r27.md` §3. The table above is as it was made; this section says what became of its 20
lines with "—". The numbers are lines of `daemon.js`.

**Named by a test after all — 5.** The index looked for all the words of a template; these tests name a part of
the line:

| `daemon.js` | The line | The test |
|---|---|---|
| 750 | прогрев кеша, claude запущен руками в терминале / разговор … | `unit/core/warm.test.mts`, `domain/warm.test.mts` |
| 1438 | resize не прошёл | `unit/domain/tab.test.mts` |
| 1545 | экран записан в … | `unit/domain/tab.test.mts`, `domain/tab.test.mts` |
| 1793 | create не закончен | `domain/life.test.mts` |
| 2123 | от вкладки …, которой нет, — отброшено | `domain/hooks.test.mts` |

**The branch does more than write the line — 10, each has a test now.**

| `daemon.js` | The line | What the branch does besides | The test |
|---|---|---|---|
| 66 | упал: … | the daemon leaves with code 1 | `golden/scenarios/start-fail.test.mts`, both daemons |
| 76 | упал: модуль … не загрузился | the daemon leaves with code 1 | the same |
| 1946 | ошибка приёмника хуков | the port is 0: the daemon runs without hooks | `unit/infra/hook-server-listen.test.mts` |
| 2301 | не прочитал …settings.json — crossSessionInbound: accept | `accept` is written to `hooks-settings.json` | `unit/infra/hook-files-branches.test.mts` |
| 2326 | crossSessionInbound: … из settings.json человека | `accept` is NOT written over the choice of the user | the same |
| 2332 | не записал …hooks-settings.json — Claude будет без хуков | an empty path is answered in `hello` | the same |
| 2366 | нет короткого имени 8.3 | the command of the Codex hook starts with `& "path"` | the same — see below |
| 2364 | короткое имя … не узнал | goes on to the branch of 2366 | the same — see below |
| 2383 | node.exe в PATH не найден | no flags of the hook: Codex runs without hooks | the same |
| 2506 | Codex … сменил формулу хэша хука | the check answers `fixed`, the flags carry the hash of Codex | the same |

The test of 66 found a gap of the port, fixed with it: for an error inside the program of the daemon the next
daemon gave `startFail` a new error made of the printed cause, so the journal said «необработанная ошибка: Error:
Error: …» and «упал: Error: …». The window shows the line «упал: …» to the user. It gives the error itself now
(`Cause.squash`), and the two lines are those of legacy.

The test of 66 also showed a difference that is left as it is and is a question to the owner (report §28): legacy
swaps the handler of the start («упал», exit 1) for the one that only writes a line at the end of its file, before
it listens; next swaps it when the pipe is taken. An error thrown from a callback between the two is a line and a
daemon that goes on in legacy, and «упал» with exit 1 in next.

The first test of 2366 pins a branch only on a volume that keeps no 8.3 names; where the temp folder has them it
pins the other branch (the short name is the start of the command), and it prints which one ran. CI and the
machine of the executor both keep 8.3 names, so since `docs/answers-03-r28.md` §6 a second test reaches the branch
on every machine: the shell that is asked for the short name is not there (`ComSpec` names a missing file). It
pins the line of 2364 too.
The `ok` state of the check of the Codex hook had no test either (only `off` had); it has one now.

**Journal only — 5, not pinned** (6 until the test of 2364). The branch catches a failure, writes the line and goes on; nothing else differs.

| `daemon.js` | The line | In `daemon/next/` |
|---|---|---|
| 431 | поток вывода node-pty не закрыт | `infra/Pty.ts` `releasePty` |
| 433 | сокет ввода node-pty не закрыт | `infra/Pty.ts` `releasePty` |
| 603 | ввод не дошёл (…) | `infra/Pty.ts`, the `error` listener of the input socket |
| 1615 | не записал ключ канала … — окна не подключатся | `infra/Host.ts` `writeKey` |
| 2427 | codex app-server …: taskkill дерева — код … | `infra/HookFiles.ts` `codexAsk` |

**Found by mutations and not by this index** (`docs/migration-02-report.md` §28), **pinned since**
`docs/answers-03-r28.md` §5 (report §29):

- the guard around `close()` of a tab at shutdown — its line «остановка дерева упала» was named only by a test of
  another branch with the same text. `test/domain/commands.test.mts` «the stop with a tab whose close throws»: the
  line, the other tab closed, both trees killed, the daemon ends. Without the guard no tree is killed at all.
- the cancel of a named loop of the daemon (`stop`). A new fork under the same name ends the old loop anyway, so
  a `stop` that does nothing is seen in two places, and each has a test now:
  - a threshold of sleep set to 0 would leave the look for sleep waking for nothing every 5–30 s —
    `test/domain/leaks.test.mts` «the sleep threshold set to 0 leaves no look for sleep», through the probe (the
    size `looks`);
  - the save that waits for its term when the daemon is stopped. The stop writes `sessions.json` and cancels that
    save; in a stop that lasts longer than the window of a second (a tab whose number is not known, a tree that is
    slow to die) the save would come after the other tabs have left the list and write the file without them —
    the next daemon would not offer those tabs back. `test/domain/daemon.test.mts` «a stop that lasts longer than
    the save window».
