// @ts-check
// Plugin "Roadmap", window part: the check command of an open card and the consent of the person to it (check-allow.js of
// the main part decides). window.js loads this file, gives it a box in the card and calls refresh() when the board is read again.

/**
 * kit is what window.js lends: esc, the call of the main part, the number of the open card and the box for the form.
 * @param {any} kit
 */
function roadmapCheckForm(kit) {
  const { esc, api, card, box } = kit;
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
    if (code === 'other') return T('chk.why.other', 'Образец не подходит к этой команде.');
    if (code === 'empty') return T('chk.why.empty', 'Образец пустой.');
    if (code === 'moved') return T('chk.why.moved', 'Команда уже другая. Прочитайте её ещё раз.');
    if (code === 'many') return T('chk.why.many', 'В проекте уже {what} образцов, больше нельзя. Отзовите лишние.', { what });
    if (code === 'gone') return T('chk.why.gone', 'Карта не читается.');
    return T('chk.why.unsaved', 'Не записано: {what}', { what });
  };

  /** @param {any} s @param {string} msg */
  const html = (s, msg) => {
    const changed = s.st === 'changed';
    const row = (/** @type {string} */ name, /** @type {string} */ text) => `<div class="k">${esc(name)}</div><pre>${text ? esc(text) : '—'}</pre>`;
    const says = s.st === 'ok' ? T('chk.st.ok', 'Команда утверждена на этом компьютере.')
      : s.st === 'broken' ? T('chk.st.broken', 'Программа не запустит команду: файл утверждений не читается. Удалите его и утвердите команды заново: {what}', { what: s.what })
      : changed && !s.line ? T('chk.st.erased', 'Команду убрали после запуска агента. Без неё программа не проверит карту сама.')
      : changed ? T('chk.st.changed', 'Команда изменилась после запуска агента. Программа не запустит её без вашего согласия.')
      : s.st === 'bad' ? T('chk.st.bad', 'Программа никогда не запустит такую команду.')
      : T('chk.st.new', 'Программа не запустит команду, пока вы её не утвердите.');
    const ask = !s.why && (changed || s.st === 'new');
    let out = `<div class="cap">${esc(T('chk.cap', 'Команда проверки'))}</div><div class="says${s.st === 'ok' ? ' good' : ''}">${esc(says)}${s.why ? ` ${esc(whyText(s.why, s.what))}` : ''}</div>`;
    out += `<div class="rows">${changed ? row(T('chk.was', 'Было'), s.was) : ''}${row(changed ? T('chk.now', 'Стало') : T('chk.line', 'Команда'), s.line)}${row(T('chk.folder', 'Папка'), s.folder)}`;
    if (s.st === 'ok') out += row(T('chk.pattern', 'Образец'), shown(s.pattern));
    out += '</div>';
    if (ask && s.line) {
      const p = places();
      out += `<div class="warn">${esc(T('chk.warn', 'Команда выполнит код этого проекта.'))}</div>`
        + `<label>${esc(T('chk.pattern', 'Образец'))}<input type="text" class="pat" spellcheck="false" value="${esc(shown(s.pattern))}"></label>`
        + `<div class="tx">${esc(T('chk.hint', 'Вы утверждаете образец для всех карт проекта. Меняться в команде смогут только эти места: {f} — файлы проекта, {n} — имена проверок, {c} — номер карты.', { f: p.файлы, n: p.имена, c: p.карточка }))}</div>`;
    }
    if (msg) out += `<div class="err">${esc(msg)}</div>`;
    if (ask) out += `<div class="acts"><button type="button" class="btn pri" data-act="chkOk">${esc(s.line ? T('chk.ok', 'Утвердить') : T('chk.okErased', 'Согласен, без команды'))}</button></div>`;
    if (s.st === 'ok') out += `<div class="acts"><button type="button" class="btn" data-act="chkDrop">${esc(T('chk.drop', 'Отозвать'))}</button></div>`;
    return out;
  };

  const paint = () => {
    const el = box();
    if (!el) return;
    const { s, msg } = now;
    const empty = !s || !s.st || s.st === 'none';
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
      r = act === 'chkOk' ? await api('checkAllow', id, { line: s.line, pattern }) : await api('checkForget', id);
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

/** @type {any} */ (roadmapCheckForm).css = `
  #plugin-roadmap-panel .chk .says { color: var(--rm-warn); line-height: 17px; }
  #plugin-roadmap-panel .chk .says.good { color: var(--text); }
  #plugin-roadmap-panel .chk .rows { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 10px; align-items: baseline; }
  #plugin-roadmap-panel .chk .k, #plugin-roadmap-panel .chk .tx { color: var(--muted); font-size: 11.5px; line-height: 16px; }
  #plugin-roadmap-panel .chk pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; }
  #plugin-roadmap-panel .chk .warn { font-weight: 600; }
  #plugin-roadmap-panel .chk label { display: flex; flex-direction: column; gap: 3px; color: var(--muted); font-size: 11.5px; }
  #plugin-roadmap-panel .chk .pat { width: 100%; box-sizing: border-box; height: 26px; padding: 0 6px; background: var(--bg); color: var(--text); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 4px; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; }
  #plugin-roadmap-panel .chk .err { color: var(--rm-bad); font-size: 11.5px; }
  #plugin-roadmap-panel .chk .acts { display: flex; gap: 8px; }
`;

/** @type {any} */ (window).kermachCheckForm = roadmapCheckForm;
