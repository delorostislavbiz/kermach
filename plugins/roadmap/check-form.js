// @ts-check
// Plugin "Roadmap", window part: the check command of an open card and the consent of the person to it (check-allow.js of
// the main part decides). window.js loads this file, gives it a box in the card and calls refresh() when the board is read again.

/**
 * kit is what window.js lends: esc, the call of the main part, the number of the open card and the box for the form;
 * whole: the form is about the command of the passport, which checks the whole project.
 * @param {any} kit
 */
function roadmapCheckForm(kit) {
  const { esc, api, card, box, whole = false } = kit;
  const I18n = /** @type {any} */ (window).I18n;
  const T = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => I18n.t(`roadmap.${k}`, ru, v);

  /** What is shown: the card, the answer of the main part, what went wrong with the last button. @type {{ id: string, s: any, msg: string }} */
  let now = { id: '', s: null, msg: '' };
  /** The picture on the screen: the same is not drawn again, the person may be typing. */
  let drawn = '';
  let busy = false;

  /** The places of a pattern in the language of the window. */
  const places = () => ({ файлы: `{${T('chk.p.files', 'файлы')}}`, имена: `{${T('chk.p.names', 'имена')}}`, карточка: `{${T('chk.p.card', 'карточка')}}` });
  const shown = (/** @type {string} */ pattern) => Object.entries(places()).reduce((p, [k, v]) => p.split(`{${k}}`).join(v), pattern);

  /** @param {string} code @param {string} [what] */
  const whyText = (code, what = '') => {
    if (code === 'sign') return T('chk.why.sign', 'Знак {what} в команде запрещён: с ним можно запустить что-то ещё.', { what });
    if (code === 'quote') return T('chk.why.quote', 'Кавычки в команде стоят неверно.');
    if (code === 'long') return T('chk.why.long', 'Она слишком длинная.');
    if (code === 'place') return T('chk.why.place', 'Место {what} здесь не подходит.', { what: shown(what) });
    if (code === 'program') return T('chk.why.program', 'Программа в начале образца должна быть названа прямо.');
    if (code === 'absent') return T('chk.why.absent', 'Файла {what} ещё нет, поэтому место {f} его не принимает. Создайте файл или оставьте в образце его имя.', { what, f: places().файлы });
    if (code === 'other') return T('chk.why.other', 'Образец не подходит к этой команде.');
    if (code === 'empty') return T('chk.why.empty', 'Образец пустой.');
    if (code === 'moved') return T('chk.why.moved', 'Команда уже другая. Прочитайте её ещё раз.');
    if (code === 'many') return T('chk.why.many', 'В проекте уже {what} образцов, больше нельзя. Отзовите лишние.', { what });
    if (code === 'gone') return T('chk.why.gone', 'Карта не читается.');
    if (code === 'again') return T('chk.why.again', 'Повторить сейчас нельзя: карта уже в другом состоянии.');
    return T('chk.why.unsaved', 'Не записано: {what}', { what });
  };

  /** A line of its own for how the check went: the sign tells the states apart without the colour. @param {string} tone @param {string} sign @param {string} text */
  const res = (tone, sign, text) => `<div class="res ${tone}">${esc(`${sign} ${text}`)}</div>`;
  /** How the check goes or went. @param {any} s */
  const outcome = (s) => {
    if (s.going === 'turn') return res('quiet', '◉', T('chk.res.turn', 'Проверка ждёт: на этом компьютере идёт другая.'));
    if (s.going === 'load') return res('warn', '◉', T('chk.res.load', 'Проверка тяжёлая и ждёт: стоит флаг нагрузки.'));
    if (s.going) return res('quiet', '◉', T('chk.res.run', 'Идёт проверка.'));
    const r = s.result;
    if (!r) return '';
    if (r.st === 'passed') return res('good', '✓', T('chk.res.passed', 'Проверка прошла.'));
    if (r.st === 'timeout') return res('bad', '✕', T('chk.res.timeout', 'Проверка шла дольше {n} мин, программа её остановила.', { n: r.min }));
    if (r.st === 'failed') {
      return res('bad', '✕', r.why === 'noFile' ? T('chk.res.noFile', 'Проверка не прошла: нет файла, который называет команда.')
        : T('chk.res.failed', 'Проверка не прошла, код {code}.', { code: r.code }));
    }
    return res('warn', '(!)', r.why === 'program' ? T('chk.res.program', 'Проверка не запустилась: на компьютере нет программы из команды. Это не ошибка работы.')
      : r.why === 'helper' ? T('chk.res.helper', 'Проверку не запускали: не ответил PowerShell, а без него программа не закрыла бы всё, что команда запустит. Это не ошибка работы.')
      : T('chk.res.lost', 'Проверка не запустилась или оборвалась. Это не ошибка работы.'));
  };
  /** Who checks a card that has no command: the words of the board. @param {string} by */
  const byWord = (by) => (by === 'программа' ? T('chk.by.program', 'программа') : by === 'проверяющий' ? T('chk.by.grader', 'проверяющий') : by === 'человек' ? T('chk.by.person', 'человек') : '');

  /** @param {any} s @param {string} msg */
  const html = (s, msg) => {
    const changed = s.st === 'changed';
    const person = s.person ? res('quiet', '○', T('chk.res.person', 'Карту закрыл человек без проверки — {at}.', { at: s.person })) : '';
    const row = (/** @type {string} */ name, /** @type {string} */ text, /** @type {string} */ cls = '') => `<div class="k">${esc(name)}</div><pre${cls ? ` class="${cls}"` : ''}>${text ? esc(text) : '—'}</pre>`;
    const cap = `<div class="cap">${esc(whole ? T('chk.all.cap', 'Команда общей проверки проекта') : T('chk.cap', 'Команда проверки'))}</div>`;
    // A card without a command: nothing to approve and nothing to run.
    if (s.st === 'none') {
      const who = byWord(s.by);
      // Words, not a command or a path: they are set in the font of the window.
      const rows = `${who ? row(T('chk.by', 'Проверяет'), who, 'txt') : ''}${s.byWhy ? row(T('chk.reason', 'Причина'), s.byWhy, 'txt') : ''}`;
      return `${cap}${person}${s.noCheck ? res('quiet', '○', T('chk.res.none', 'Программа эту карту не проверяет: команды проверки в ней нет.')) : ''}${rows ? `<div class="rows">${rows}</div>` : ''}`;
    }
    // An approved pattern only waits for a file here. The word may be no file at all, but a part of a name for a test runner, so the command may be approved as it is.
    const later = !!s.later && !changed;
    // The check goes, so there is nothing to ask: the pattern was enough for it.
    const goes = later && !!s.going;
    const says = goes ? '' : later ? T('chk.st.absent', 'Программа не запустит команду: файла {what} ещё нет. Когда он появится, подойдёт образец, который вы уже утвердили. Если это не файл, утвердите команду как есть.', { what: s.absent }) : s.st === 'ok' ? T('chk.st.ok', 'Команда утверждена на этом компьютере.')
      : s.st === 'broken' ? T('chk.st.broken', 'Программа не запустит команду: файл утверждений не читается. Удалите его и утвердите команды заново: {what}', { what: s.what })
      : changed && !s.line && whole ? T('chk.all.erased', 'Команду убрали из паспорта. Без неё программа не проверит проект в конце фазы.')
      : changed && !s.line ? T('chk.st.erased', 'Раньше под этим номером была команда, теперь её нет. Без неё программа не проверит карту сама.')
      // The consent does not help here, whoever has changed the command.
      : s.why ? T('chk.st.bad', 'Программа никогда не запустит такую команду.')
      : changed && whole ? T('chk.all.changed', 'Команду в паспорте изменили. Программа не запустит её без вашего согласия.')
      : changed ? T('chk.st.changed', 'Команда не та, что была раньше под этим номером: её изменили или доску составили заново. Программа не запустит её без вашего согласия.')
      : T('chk.st.new', 'Программа не запустит команду, пока вы её не утвердите.');
    const ask = !goes && !s.why && (changed || s.st === 'new');
    let out = `${cap}${person}${outcome(s)}${says ? `<div class="says${s.st === 'ok' ? ' good' : ''}">${esc(says)}${s.why ? ` ${esc(whyText(s.why, s.what))}` : ''}</div>` : ''}`;
    out += `<div class="rows">${changed ? row(T('chk.was', 'Было'), s.was) : ''}${row(changed ? T('chk.now', 'Стало') : T('chk.line', 'Команда'), s.line)}${row(T('chk.folder', 'Папка'), s.folder)}`;
    if (s.st === 'ok') out += row(T('chk.pattern', 'Образец'), shown(s.pattern));
    if (s.result) out += `${row(T('chk.when', 'Когда'), s.result.at)}${s.result.out ? row(T('chk.all.out', 'Конец вывода'), s.result.out, 'out') : ''}`;
    out += '</div>';
    if (ask && s.line) {
      const p = places();
      out += `<div class="risk">${esc(T('chk.warn', 'Команда выполнит код этого проекта.'))}</div>`
        + `<label>${esc(T('chk.pattern', 'Образец'))}<input type="text" class="pat" spellcheck="false" value="${esc(shown(s.pattern))}"></label>`
        + `<div class="tx">${esc(T('chk.hint', 'Вы утверждаете образец для всех карт проекта. Меняться в команде смогут только эти места: {f} — файлы проекта, {n} — имена проверок, {c} — номер карты.', { f: p.файлы, n: p.имена, c: p.карточка }))}</div>`;
    }
    if (msg) out += `<div class="err">${esc(msg)}</div>`;
    if (ask) out += `<div class="acts"><button type="button" class="btn pri" data-act="chkOk">${esc(s.line ? T('chk.ok', 'Утвердить') : T('chk.okErased', 'Согласен, без команды'))}</button></div>`;
    const again = s.again ? `<button type="button" class="btn pri" data-act="chkAgain" title="${esc(T('chk.againTitle', 'Запустить команду ещё раз. Если она пройдёт, карта станет готовой'))}">${esc(T('chk.again', 'Повторить'))}</button>` : '';
    const drop = s.st === 'ok' ? `<button type="button" class="btn" data-act="chkDrop">${esc(T('chk.drop', 'Отозвать'))}</button>` : '';
    if (drop || again) out += `<div class="acts">${drop}${again}</div>`;
    return out;
  };

  const paint = () => {
    const el = box();
    if (!el) return;
    const { s, msg } = now;
    const empty = !s || !s.st || (s.st === 'none' && !s.noCheck && !s.person);
    el.hidden = empty;
    const next = empty ? '' : html(s, msg);
    if (next === drawn && el.innerHTML) return;
    el.innerHTML = next;
    drawn = next;
  };

  const refresh = async () => {
    const id = card();
    if (!id) return;
    if (now.id !== id) { now = { id, s: null, msg: '' }; drawn = ''; paint(); }
    const s = await api('checkState', id);
    // Another card is open, or a button has got a newer answer.
    if (card() !== id || now.id !== id || busy) return;
    if (s && s.st && JSON.stringify(s) !== JSON.stringify(now.s)) now = { id, s, msg: '' };
    paint();
  };

  /** @param {string} act */
  const click = async (act) => {
    const { id, s } = now;
    const el = box();
    if (busy || !s || !el || card() !== id) return;
    const field = el.querySelector('.pat');
    const pattern = field ? String(field.value) : '';
    busy = true;
    let r;
    try {
      r = act === 'chkOk' ? await api('checkAllow', id, { line: s.line, pattern }) : await api(act === 'chkAgain' ? 'checkAgain' : 'checkForget', id);
    } catch (e) { r = { error: 'unsaved', what: String(e) }; } finally { busy = false; }
    if (now.id !== id || card() !== id) return;
    if (r && r.st) { now = { id, s: r, msg: '' }; paint(); return; }
    const msg = whyText(r ? r.error : '', r ? r.what : '');
    const fresh = r && r.error === 'moved' ? await api('checkState', id) : null;
    if (now.id !== id || card() !== id) return;
    now = { id, s: fresh && fresh.st ? fresh : s, msg };
    paint();
    // The same command: what the person has typed is still his answer to it.
    const again = el.querySelector('.pat');
    if (again && field && now.s.line === s.line) again.value = pattern;
  };

  return { refresh, click };
}

/**
 * The check of the whole project in the view of a phase (check-phase-watch.js of the main part tells how it stands).
 * @param {any} kit esc of window.js
 */
function roadmapPhaseCheck(kit) {
  const { esc } = kit;
  const I18n = /** @type {any} */ (window).I18n;
  const T = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => I18n.t(`roadmap.${k}`, ru, v);

  /** How it stands, in one sentence. @param {any} s */
  const words = (s) => {
    if (s.st === 'run') return T('chk.all.run', 'Идёт общая проверка проекта.');
    if (s.st === 'turn') return T('chk.all.turn', 'Общая проверка проекта ждёт: на этом компьютере идёт другая.');
    if (s.st === 'load') return T('chk.all.load', 'Общая проверка проекта ждёт: стоит флаг нагрузки.');
    if (s.st === 'busy') return T('chk.all.busy', 'Общая проверка проекта начнётся, когда остановятся агенты: {ids}.', { ids: s.ids.join(', ') });
    if (s.st === 'blind') return T('chk.all.blind', 'Общая проверка проекта ждёт: программа не узнала, работают ли сейчас агенты. Она спросит ещё раз сама.');
    if (s.st === 'failed') return T('chk.all.failed', 'Общая проверка проекта не прошла, код {code}.', { code: s.code });
    if (s.st === 'timeout') return T('chk.all.timeout', 'Общая проверка проекта шла слишком долго, программа её остановила.');
    if (s.st === 'start' && s.why === 'program') return T('chk.all.program', 'Общая проверка проекта не запустилась: на компьютере нет программы, которую называет команда.');
    if (s.st === 'start' && s.why === 'helper') return T('chk.all.helper', 'Общую проверку проекта не запускали: не ответил PowerShell, а без него программа не закрыла бы всё, что команда запустит.');
    if (s.st === 'start') return T('chk.all.start', 'Общая проверка проекта не запустилась или оборвалась.');
    if (s.st === 'ask' && s.bad) return T('chk.all.bad', 'Общей проверки проекта ещё не было: такую команду программа никогда не запустит. Перепишите её в паспорте, причина названа там.');
    if (s.st === 'ask') return T('chk.all.ask', 'Общая проверка проекта ждёт вас: прочитайте её команду в паспорте и утвердите.');
    if (s.st === 'passed') return T('chk.all.passed', 'Общая проверка проекта прошла.');
    return T('chk.all.due', 'Общей проверки проекта ещё не было.');
  };
  const button = (/** @type {string} */ act, /** @type {string} */ text, /** @type {string} */ title = '') => `<button type="button" class="btn" data-zact="${act}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</button>`;

  return {
    /** The row under the name of a phase on the board; '' if there is nothing to say. @param {any} s */
    row: (s) => (s && s.st !== 'passed' ? `<div class="wnote">${esc(words(s))}</div>` : ''),
    /** The box of acceptance while the check has not passed. more: the text for the main session, if the person accepts without it. @param {any} s @param {string} more */
    box: (s, more) => {
      let h = `<div class="box cbox acc chk"><div class="cap">${esc(T('chk.all.wait', 'Все карты готовы, но принимать фазу рано'))}</div><div class="says">${esc(words(s))}</div>`;
      if (s.line) h += `<div class="rows"><div class="k">${esc(T('chk.line', 'Команда'))}</div><pre>${esc(s.line)}</pre>${s.out ? `<div class="k">${esc(T('chk.all.out', 'Конец вывода'))}</div><pre class="out">${esc(s.out)}</pre>` : ''}</div>`;
      h += '<div class="acts">';
      if (s.st === 'ask') h += button('passport', T('chk.all.open', 'Открыть паспорт'));
      if (['failed', 'timeout', 'start'].includes(s.st)) h += button('check', T('chk.all.again', 'Проверить ещё раз'));
      h += button('without', T('chk.all.without', 'Принять без проверки'), T('chk.all.withoutTitle', 'Ваше решение важнее проверки. В файле фазы останется отметка, что её приняли без проверки'));
      return `${h}</div>${more}</div>`;
    },
  };
}

/**
 * The mark of a card in a row of a list (check-show.js of the main part gives the code). tone: bad is a failed work, warn
 * waits for the person, quiet only says how it is. null for no mark.
 * @param {string} code @returns {{ text: string, tone: 'bad' | 'warn' | 'quiet' } | null}
 */
function roadmapCheckMark(code) {
  const I18n = /** @type {any} */ (window).I18n;
  const T = (/** @type {string} */ k, /** @type {string} */ ru) => I18n.t(`roadmap.${k}`, ru);
  const mark = (/** @type {'bad' | 'warn' | 'quiet'} */ tone, /** @type {string} */ sign, /** @type {string} */ text) => ({ tone, sign, words: text, text: `${sign} ${text}` });
  if (code === 'ask') return mark('warn', '●', T('chk.mark.ask', 'нужно согласие'));
  if (code === 'failed') return mark('bad', '✕', T('chk.mark.failed', 'не прошла'));
  if (code === 'timeout') return mark('bad', '✕', T('chk.mark.timeout', 'вышло время'));
  if (code === 'start') return mark('warn', '(!)', T('chk.mark.start', 'не запустилась'));
  if (code === 'passed') return mark('quiet', '✓', T('chk.mark.passed', 'проверена'));
  if (code === 'person') return mark('quiet', '○', T('chk.mark.person', 'без проверки'));
  if (code === 'none') return mark('quiet', '○', T('chk.mark.none', 'без команды'));
  return null;
}

/** @type {any} */ (roadmapCheckForm).mark = roadmapCheckMark;
/** @type {any} */ (roadmapCheckForm).phase = roadmapPhaseCheck;
/** @type {any} */ (roadmapCheckForm).css = `
  #plugin-roadmap-panel .chk .says { color: var(--rm-warn); line-height: 17px; }
  #plugin-roadmap-panel .chk .says.good { color: var(--text); }
  #plugin-roadmap-panel .chk .res { font-weight: 600; line-height: 17px; }
  #plugin-roadmap-panel .chk .res.bad { color: var(--rm-bad); }
  #plugin-roadmap-panel .chk .res.warn { color: var(--rm-warn); }
  #plugin-roadmap-panel .chk .res.quiet { color: var(--muted); }
  #plugin-roadmap-panel .chk .rows { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 10px; align-items: baseline; }
  #plugin-roadmap-panel .chk .k, #plugin-roadmap-panel .chk .tx { color: var(--muted); font-size: 11.5px; line-height: 16px; }
  #plugin-roadmap-panel .chk pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; }
  #plugin-roadmap-panel .chk pre.out { max-height: 14em; overflow: auto; padding: 4px 6px; border: 1px solid var(--line, rgba(141,145,165,.2)); }
  #plugin-roadmap-panel .chk pre.txt { font-family: inherit; }
  #plugin-roadmap-panel .chk .risk { font-weight: 600; }
  #plugin-roadmap-panel .chk label { display: flex; flex-direction: column; gap: 3px; color: var(--muted); font-size: 11.5px; }
  #plugin-roadmap-panel .chk .pat { width: 100%; box-sizing: border-box; height: 26px; padding: 0 6px; background: var(--bg); color: var(--text); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 0; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; }
  #plugin-roadmap-panel .chk .err { color: var(--rm-bad); font-size: 11.5px; }
  #plugin-roadmap-panel .chk .acts { display: flex; gap: 8px; }
`;

/** @type {any} */ (window).kermachCheckForm = roadmapCheckForm;
