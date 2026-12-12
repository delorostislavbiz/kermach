// @ts-check
// The five terminal states (daemon codes, t13): colour, icon and words. One table for the project window and the "Projects" window.
// Loaded with a plain <script src="states.js"> tag (windows have no require); puts everything into window.States.
// Icons and colours follow the Kermach layout (t662, was t27): "working" is a green dot with a spreading ring (k-ring), "needs an answer" is an orange pulsing dot (k-breathe),
// "done" and "exited" are an empty grey circle, errors and "no connection" are red. Animations are in renderer\ui-kermach.css; in old themes the dots stand still.
// The words match STATE_WORDS in main\terminals.js, which the page cannot reach. words are the plural forms for a count (1 / 2 / 5 items),
// word is the form for a single terminal. ORDER puts first what waits for the person.
(function () {
  /**
   * @param {string} base @param {string} role — a Theme.color field; "ok|accent" means the first one the theme has (plugin schemes have no ok)
   * @param {() => { words: string[], word: string, svg: string }} o — a function: the words in the current language (t184)
   */
  function state(base, role, o) {
    const T = () => (typeof window !== 'undefined' ? /** @type {any} */ (window).Theme : null);
    const roles = role.split('|');
    return {
      base, role, get words() { return o().words; }, get word() { return o().word; },
      get color() { const th = T(); for (const r of roles) { const c = th && th.color(r); if (c) return c; } return base; },
      get g() { return o().svg.split('{c}').join(this.color); },
    };
  }
  // The state colour is a colour role of the "Themes" plugin scheme (t185): role is a Theme.color field, base is the colour without a theme (Termius dark).
  // color and g are read on every render: after a scheme change the next render uses its colours. In g the colour replaces {c}.
  /** @type {Record<string, { base: string, role: string, color: string, words: string[], word: string, g: string }>} */
  const STATES = {
    waiting: state('#ECA855', 'warn', () => ({ words: [I18n.t('states.trebuetOtveta', 'требует ответа'), I18n.t('states.trebuyutOtveta', 'требуют ответа'), I18n.t('states.trebuyutOtveta', 'требуют ответа')], word: I18n.t('states.trebuetOtveta', 'требует ответа'),
      svg: '<circle class="k-breathe" cx="6" cy="6" r="3" fill="{c}"/>' })),
    error: state('#F24E50', 'danger', () => ({ words: [I18n.t('states.oshibka', 'ошибка'), I18n.t('states.oshibki', 'ошибки'), I18n.t('states.oshibok', 'ошибок')], word: I18n.t('states.oshibka', 'ошибка'),
      svg: '<path d="M3 3l6 6M9 3l-6 6" stroke="{c}" stroke-width="1.8" stroke-linecap="round"/>' })),
    working: state('#41D68A', 'ok|accent', () => ({ words: [I18n.t('states.rabotaet', 'работает'), I18n.t('states.rabotayut', 'работают'), I18n.t('states.rabotayut', 'работают')], word: I18n.t('states.rabotaet', 'работает'),
      svg: '<circle class="k-ring" cx="6" cy="6" r="3" fill="{c}"/><circle cx="6" cy="6" r="3" fill="{c}"/>' })),
    done: state('#8D91A5', 'muted', () => ({ words: [I18n.t('states.gotov', 'готов'), I18n.t('states.gotovy', 'готовы'), I18n.t('states.gotovy', 'готовы')], word: I18n.t('states.gotov', 'готов'),
      svg: '<circle cx="6" cy="6" r="2.5" fill="none" stroke="{c}" stroke-width="1"/>' })),
    exited: state('#8D91A5', 'muted', () => ({ words: [I18n.t('states.zavershen', 'завершён'), I18n.t('states.zaversheny', 'завершены'), I18n.t('states.zaversheny', 'завершены')], word: I18n.t('states.zavershen', 'завершён'),
      svg: '<circle cx="6" cy="6" r="2.5" fill="none" stroke="{c}" stroke-width="1"/>' })),
    // Not a terminal state but a tab state: the terminal did not start, because the daemon refused, the program is missing or the folder is missing (t349). The reason is in the tooltip.
    // Separate from "error": that one means the agent started and exited with a non-zero code. Not counted in the project totals, so ORDER leaves it out.
    failed: state('#F24E50', 'danger', () => ({ words: [I18n.t('states.neZapustilsya', 'не запустился'), I18n.t('states.neZapustilis', 'не запустились'), I18n.t('states.neZapustilis', 'не запустились')], word: I18n.t('states.neZapustilsya', 'не запустился'),
      svg: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="{c}" stroke-width="1.4"/><path d="M6 3.4v3.2" stroke="{c}" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="8.6" r=".9" fill="{c}"/>' })),
    // Not a terminal state but a window state: the connection to the daemon is lost, the terminals may still be alive (t107). Not counted in the project totals, so ORDER leaves it out.
    lost: state('#F24E50', 'danger', () => ({ words: [I18n.t('states.netSvyazi', 'нет связи'), I18n.t('states.netSvyazi', 'нет связи'), I18n.t('states.netSvyazi', 'нет связи')], word: I18n.t('states.netSvyazi', 'нет связи'),
      svg: '<path d="M2.5 6h2M7.5 6h2M5 3.5L7 8.5" fill="none" stroke="{c}" stroke-width="1.6" stroke-linecap="round"/>' })),
  };
  const ORDER = Object.keys(STATES).filter((k) => k !== 'lost' && k !== 'failed');
  // The orange "needs an answer" for page CSS: var(--need) and rgba(var(--need-rgb), .1). The colour lives only in this table (t149).
  if (typeof document !== 'undefined') {
    // With a theme, theme.js has already set --need (its warn); color returns the same colour, without a theme it is base.
    const hex = STATES.waiting.color;
    const st = document.documentElement.style;
    st.setProperty('--need', hex);
    st.setProperty('--need-rgb', [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(','));
  }
  const api = { STATES, ORDER };
  if (typeof window !== 'undefined') /** @type {any} */ (window).States = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
