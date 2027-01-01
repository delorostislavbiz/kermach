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
  const places = () => ({ файлы: `{${T('chk.p.files', 'files')}}`, имена: `{${T('chk.p.names', 'names')}}`, карточка: `{${T('chk.p.card', 'card')}}` });
  const shown = (/** @type {string} */ pattern) => Object.entries(places()).reduce((p, [k, v]) => p.split(`{${k}}`).join(v), pattern);

  /** @param {string} code @param {string} [what] */
  const whyText = (code, what = '') => {
    if (code === 'sign') return T('chk.why.sign', 'The sign {what} is not allowed in a command: it can start something else.', { what });
    if (code === 'quote') return T('chk.why.quote', 'The quotes in the command are wrong.');
    if (code === 'long') return T('chk.why.long', 'It is too long.');
    if (code === 'place') return T('chk.why.place', 'The place {what} does not fit here.', { what: shown(what) });
    if (code === 'program') return T('chk.why.program', 'The program at the start of the pattern must be named outright.');
    if (code === 'absent') return T('chk.why.absent', 'The file {what} is not there yet, so the place {f} does not take it. Create the file or leave its name in the pattern.', { what, f: places().файлы });
    if (code === 'other') return T('chk.why.other', 'The pattern does not fit this command.');
    if (code === 'empty') return T('chk.why.empty', 'The pattern is empty.');
    if (code === 'moved') return T('chk.why.moved', 'The command is a different one now. Read it again.');
    if (code === 'many') return T('chk.why.many', 'The project already has {what} patterns, no more are allowed. Take back those you do not need.', { what });
    if (code === 'gone') return T('chk.why.gone', 'The card cannot be read.');
    if (code === 'again') return T('chk.why.again', 'It cannot be repeated now: the card is already in another state.');
    return T('chk.why.unsaved', 'Not saved: {what}', { what });
  };

  /** A line of its own for how the check went: the sign (`k-sign`) tells the states apart without the colour. @param {string} tone @param {string} sign @param {string} text */
  const res = (tone, sign, text) => `<div class="res ${tone}">${sign ? `<i class="k-sign" data-k="${sign}"></i> ` : ''}${esc(text)}</div>`;
  /** How the check goes or went. @param {any} s */
  const outcome = (s) => {
    if (s.going === 'turn') return res('quiet', 'queue', T('chk.res.turn', 'The check waits: another one goes on this computer.'));
    if (s.going === 'trust') return res('warn', 'queue', T('chk.res.trust', 'The check waits: this folder is not trusted. It will start by itself when you answer the question about the folder.'));
    if (s.going === 'load') return res('warn', 'queue', T('chk.res.load', 'The check is heavy and waits: the load flag is there.'));
    if (s.going) return res('quiet', 'working', T('chk.res.run', 'The check is running.'));
    if (s.press) return res('warn', 'needs', T('chk.res.press', 'The card came as done: it was finished elsewhere. The program will run its command only when you say so.'));
    const r = s.result;
    if (!r) return '';
    if (r.st === 'passed') return res('good', 'ready', T('chk.res.passed', 'The check has passed.'));
    if (r.st === 'timeout') return res('bad', 'stopped', T('chk.res.timeout', 'The check took longer than {n} min, the program stopped it.', { n: r.min }));
    if (r.st === 'failed') {
      return res('bad', 'stopped', r.why === 'noFile' ? T('chk.res.noFile', 'The check failed: a file the command names is missing.')
        : T('chk.res.failed', 'The check failed, code {code}.', { code: r.code }));
    }
    return res('warn', 'warn', r.why === 'program' ? T('chk.res.program', 'The check did not start: a program the command names is not on this computer. This is not a fault of the work.')
      : r.why === 'helper' ? T('chk.res.helper', 'The check was not started: PowerShell did not answer, and without it the program could not end all that the command starts. This is not a fault of the work.')
      : T('chk.res.lost', 'The check did not start or was cut off. This is not a fault of the work.'));
  };
  /** Who checks a card that has no command: the words of the board. @param {string} by */
  const byWord = (by) => (by === 'программа' ? T('chk.by.program', 'the program') : by === 'проверяющий' ? T('chk.by.grader', 'the checker') : by === 'человек' ? T('chk.by.person', 'a person') : '');

  /** @param {any} s @param {string} msg */
  const html = (s, msg) => {
    const changed = s.st === 'changed';
    const person = s.person ? res('quiet', '', T('chk.res.person', 'A person closed the card without the check — {at}.', { at: s.person })) : '';
    const row = (/** @type {string} */ name, /** @type {string} */ text, /** @type {string} */ cls = '') => `<div class="k">${esc(name)}</div><pre${cls ? ` class="${cls}"` : ''}>${text ? esc(text) : '—'}</pre>`;
    const cap = `<div class="cap">${esc(whole ? T('chk.all.cap', 'The command that checks the whole project') : T('chk.cap', 'Check command'))}</div>`;
    // A card without a command: nothing to approve and nothing to run.
    if (s.st === 'none') {
      const who = byWord(s.by);
      // Words, not a command or a path: they are set in the font of the window.
      const rows = `${who ? row(T('chk.by', 'Checked by'), who, 'txt') : ''}${s.byWhy ? row(T('chk.reason', 'Reason'), s.byWhy, 'txt') : ''}`;
      return `${cap}${person}${s.noCheck ? res('quiet', '', T('chk.res.none', 'The program does not check this card: it has no check command.')) : ''}${rows ? `<div class="rows">${rows}</div>` : ''}`;
    }
    // An approved pattern only waits for a file here. The word may be no file at all, but a part of a name for a test runner, so the command may be approved as it is.
    const later = !!s.later && !changed;
    // The check goes, so there is nothing to ask: the pattern was enough for it.
    const goes = later && !!s.going;
    const says = goes ? '' : later ? T('chk.st.absent', 'The app will not run the command: the file {what} is not there yet. Once it is there, the pattern you have already approved will do. If it is not a file, approve the command as it is.', { what: s.absent }) : s.st === 'ok' ? T('chk.st.ok', 'The command is approved on this computer.')
      : s.st === 'broken' && s.held ? T('chk.st.held', 'The app will not run the command yet: it cannot read the file with the approvals, another program may hold it. The approvals are not lost. Open the card again in a minute; if it stays so, check that you have the rights to the file: {what}', { what: s.what })
      : s.st === 'broken' ? T('chk.st.broken', 'The app will not run the command: the file with the approvals cannot be read. Delete it and approve the commands again: {what}', { what: s.what })
      : changed && !s.line && whole ? T('chk.all.erased', 'The command was removed from the passport. Without it the program will not check the project at the end of a phase.')
      : changed && !s.line ? T('chk.st.erased', 'There was a command under this number before, now there is none. Without it the app will not check the card itself.')
      // The consent does not help here, whoever has changed the command.
      : s.why ? T('chk.st.bad', 'The app never runs such a command.')
      : changed && whole ? T('chk.all.changed', 'The command in the passport has changed. The app will not run it without your consent.')
      : changed ? T('chk.st.changed', 'This is not the command that was under this number before: it was changed, or the board was made anew. The app will not run it without your consent.')
      : T('chk.st.new', 'The app will not run the command until you approve it.');
    const ask = !goes && !s.why && (changed || s.st === 'new');
    let out = `${cap}${person}${outcome(s)}${says ? `<div class="says${s.st === 'ok' ? ' good' : ''}">${esc(says)}${s.why ? ` ${esc(whyText(s.why, s.what))}` : ''}</div>` : ''}`;
    out += `<div class="rows">${changed ? row(T('chk.was', 'Before'), s.was) : ''}${row(changed ? T('chk.now', 'Now') : T('chk.line', 'Command'), s.line)}${row(T('chk.folder', 'Folder'), s.folder)}`;
    if (s.st === 'ok') out += row(T('chk.pattern', 'Pattern'), shown(s.pattern));
    if (s.result) out += `${row(T('chk.when', 'When'), s.result.at)}${s.result.out ? row(T('chk.all.out', 'End of the output'), s.result.out, 'out') : ''}`;
    out += '</div>';
    if (ask && s.line) {
      const p = places();
      out += `<div class="risk">${esc(T('chk.warn', 'The command will run code of this project.'))}</div>`
        + `<label>${esc(T('chk.pattern', 'Pattern'))}<input type="text" class="k-box pat" spellcheck="false" value="${esc(shown(s.pattern))}"></label>`
        + `<div class="tx">${esc(T('chk.hint', 'You approve the pattern for all cards of the project. Only these places of the command may change: {f} — files of the project, {n} — names of checks, {c} — the number of the card.', { f: p.файлы, n: p.имена, c: p.карточка }))}</div>`;
    }
    if (msg) out += `<div class="err">${esc(msg)}</div>`;
    if (ask) out += `<div class="acts"><button type="button" class="btn pri" data-act="chkOk">${esc(s.line ? T('chk.ok', 'Approve') : T('chk.okErased', 'I agree, no command'))}</button></div>`;
    const again = s.again ? `<button type="button" class="btn pri" data-act="chkAgain" title="${esc(T('chk.againTitle', 'Run the command once more. If it passes, the card becomes done'))}">${esc(T('chk.again', 'Repeat'))}</button>` : '';
    const go = s.press ? `<button type="button" class="btn pri" data-act="chkGo" title="${esc(T('chk.goTitle', 'Run the check commands of all cards that wait for this: {ids}', { ids: s.press.map((/** @type {string} */ k) => k.split('|')[0]).join(', ') }))}">${esc(s.press.length > 1 ? T('chk.goAll', 'Check · {n}', { n: s.press.length }) : T('chk.go', 'Check'))}</button>` : '';
    const drop = s.st === 'ok' ? `<button type="button" class="btn" data-act="chkDrop">${esc(T('chk.drop', 'Take back'))}</button>` : '';
    if (drop || again || go) out += `<div class="acts">${drop}${again}${go}</div>`;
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
      r = act === 'chkOk' ? await api('checkAllow', id, { line: s.line, pattern }) : act === 'chkGo' ? await api('checkGo', id, s.press) : await api(act === 'chkAgain' ? 'checkAgain' : 'checkForget', id);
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
    if (s.st === 'run') return T('chk.all.run', 'The whole project is being checked.');
    if (s.st === 'turn') return T('chk.all.turn', 'The check of the whole project waits: another check is running on this computer.');
    if (s.st === 'trust') return T('chk.all.trust', 'The check of the whole project waits: this folder is not trusted. It will start by itself when you answer the question about the folder.');
    if (s.st === 'load') return T('chk.all.load', 'The check of the whole project waits: the load flag is set.');
    if (s.st === 'busy') return T('chk.all.busy', 'The check of the whole project will start when the agents stop: {ids}.', { ids: s.ids.join(', ') });
    if (s.st === 'blind') return T('chk.all.blind', 'The check of the whole project waits: the app could not find out whether agents are at work now. It will ask again by itself.');
    if (s.st === 'failed') return T('chk.all.failed', 'The check of the whole project failed, code {code}.', { code: s.code });
    if (s.st === 'timeout') return T('chk.all.timeout', 'The check of the whole project took too long, the program stopped it.');
    if (s.st === 'start' && s.why === 'program') return T('chk.all.program', 'The check of the whole project did not start: a program the command names is not on this computer.');
    if (s.st === 'start' && s.why === 'helper') return T('chk.all.helper', 'The check of the whole project was not started: PowerShell did not answer, and without it the program could not end all that the command starts.');
    if (s.st === 'start') return T('chk.all.start', 'The check of the whole project did not start or was cut off.');
    if (s.st === 'ask' && s.bad) return T('chk.all.bad', 'The whole project has not been checked yet: the program never runs such a command. Write it anew in the passport, the reason is named there.');
    if (s.st === 'ask') return T('chk.all.ask', 'The check of the whole project waits for you: read its command in the passport and approve it.');
    if (s.st === 'passed') return T('chk.all.passed', 'The check of the whole project has passed.');
    if (s.st === 'press') return T('chk.all.press', 'The whole project has not been checked yet: some cards of the phase were finished elsewhere, so the check starts only when you say so.');
    return T('chk.all.due', 'The whole project has not been checked yet.');
  };
  const button = (/** @type {string} */ act, /** @type {string} */ text, /** @type {string} */ title = '') => `<button type="button" class="btn" data-zact="${act}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</button>`;

  return {
    /** The row under the name of a phase on the board; '' if there is nothing to say. A check that waits for a press has its button here too. @param {any} s @param {string} id */
    row: (s, id) => {
      if (!s || s.st === 'passed') return '';
      const go = s.st === 'press' ? ` <button type="button" class="btn" data-phcheck="${esc(id)}">${esc(T('chk.go', 'Check'))}</button>` : '';
      return `<div class="wnote">${esc(words(s))}${go}</div>`;
    },
    /** The box of acceptance while the check has not passed. more: the text for the main session, if the person accepts without it. @param {any} s @param {string} more */
    box: (s, more) => {
      let h = `<div class="box cbox acc chk"><div class="cap">${esc(T('chk.all.wait', 'All cards are done, but it is too early to accept the phase'))}</div><div class="says">${esc(words(s))}</div>`;
      if (s.line) h += `<div class="rows"><div class="k">${esc(T('chk.line', 'Command'))}</div><pre>${esc(s.line)}</pre>${s.out ? `<div class="k">${esc(T('chk.all.out', 'End of the output'))}</div><pre class="out">${esc(s.out)}</pre>` : ''}</div>`;
      h += '<div class="acts">';
      if (s.st === 'ask') h += button('passport', T('chk.all.open', 'Open the passport'));
      if (s.st === 'press') h += button('check', T('chk.go', 'Check'));
      if (['failed', 'timeout', 'start'].includes(s.st)) h += button('check', T('chk.all.again', 'Check again'));
      h += button('without', T('chk.all.without', 'Accept without the check'), T('chk.all.withoutTitle', 'Your decision is above the check. The file of the phase will say that it was accepted without a check'));
      return `${h}</div>${more}</div>`;
    },
  };
}

/**
 * The mark of a card in a row of a list (check-show.js of the main part gives the code). tone: bad is a failed work, warn
 * waits for the person, quiet only says how it is. sign is a drawing (`k-sign`), empty where the words are enough. null for no mark.
 * @param {string} code @returns {{ text: string, words: string, sign: string, tone: 'bad' | 'warn' | 'quiet' } | null}
 */
function roadmapCheckMark(code) {
  const I18n = /** @type {any} */ (window).I18n;
  const T = (/** @type {string} */ k, /** @type {string} */ ru) => I18n.t(`roadmap.${k}`, ru);
  const mark = (/** @type {'bad' | 'warn' | 'quiet'} */ tone, /** @type {string} */ sign, /** @type {string} */ text) => ({ tone, sign, words: text, text });
  if (code === 'press') return mark('warn', 'needs', T('chk.mark.press', 'press “Check”'));
  if (code === 'ask') return mark('warn', 'needs', T('chk.mark.ask', 'consent needed'));
  if (code === 'list') return mark('warn', 'needs', T('chk.mark.list', 'consents: error'));
  if (code === 'bad') return mark('warn', 'needs', T('chk.mark.bad', 'mend the command'));
  if (code === 'failed') return mark('bad', 'stopped', T('chk.mark.failed', 'failed'));
  if (code === 'timeout') return mark('bad', 'stopped', T('chk.mark.timeout', 'timed out'));
  if (code === 'start') return mark('warn', 'warn', T('chk.mark.start', 'did not start'));
  if (code === 'passed') return mark('quiet', 'ready', T('chk.mark.passed', 'checked'));
  if (code === 'person') return mark('quiet', '', T('chk.mark.person', 'no check'));
  if (code === 'none') return mark('quiet', '', T('chk.mark.none', 'no command'));
  return null;
}

/** @type {any} */ (roadmapCheckForm).mark = roadmapCheckMark;
/** @type {any} */ (roadmapCheckForm).phase = roadmapPhaseCheck;
/** @type {any} */ (roadmapCheckForm).css = `
  #plugin-roadmap-panel .chk .says { color: var(--rm-say-warn); }
  #plugin-roadmap-panel .chk .says.good { color: var(--text); }
  #plugin-roadmap-panel .chk .res { font-weight: 600; }
  #plugin-roadmap-panel .chk .res.bad { color: var(--text); }
  #plugin-roadmap-panel .chk .res.warn { color: var(--rm-say-warn); }
  #plugin-roadmap-panel .chk .res.quiet { color: var(--muted); }
  #plugin-roadmap-panel .chk .res.good .k-sign { color: var(--rm-ok); }
  #plugin-roadmap-panel .chk .rows { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 10px; align-items: baseline; }
  @container rmp (max-width: 239px) { #plugin-roadmap-panel .chk .rows { grid-template-columns: minmax(0, 1fr); } }
  #plugin-roadmap-panel .chk .k, #plugin-roadmap-panel .chk .tx { color: var(--muted); font-size: 0.8125rem; line-height: 1.25rem; }
  #plugin-roadmap-panel .chk pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 0.8125rem; }
  #plugin-roadmap-panel .chk pre.out { max-height: 14em; overflow: auto; padding: 8px 12px; border: 1px solid var(--line-strong); border-radius: var(--corner, 8px); background: var(--bg); }
  #plugin-roadmap-panel .chk pre.txt { font-family: inherit; }
  #plugin-roadmap-panel .chk .risk { font-weight: 600; }
  #plugin-roadmap-panel .chk label { display: flex; flex-direction: column; gap: 6px; color: var(--muted); font-size: 0.8125rem; }
  #plugin-roadmap-panel .chk .pat { width: 100%; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 0.8125rem; }
  #plugin-roadmap-panel .chk .acts { display: flex; flex-wrap: wrap; gap: 8px; }
`;

/** @type {any} */ (window).kermachCheckForm = roadmapCheckForm;
