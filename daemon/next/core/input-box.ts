// Pure core (plan 7.1): is the empty Claude input field at the bottom of the screen, and if not — why.
// Ported from the Session methods `inputBox()` and `boxWhy()` of daemon/daemon.js: the rules are verbatim, the Russian
// comments and ticket numbers are kept. The only change: the screen comes as an array of rows (one string per buffer
// line, as `getLine(i).translateToString(true)` gives it) instead of `this.term.buffer.active`.
// Unit tests: test/unit/core/input-box.test.mts runs the recorded screens of t2152 on this module and on the legacy text.

export type BoxWhy = 'search' | 'history' | 'menu' | 'none';

/** Rows of an xterm buffer as strings; what the two functions below take. */
export function bufferRows(b: {
  length: number;
  getLine: (i: number) => { translateToString: (trim?: boolean) => string } | undefined;
}): string[] {
  const rows: string[] = [];
  for (let i = 0; i < b.length; i++) rows.push(b.getLine(i)?.translateToString(true) ?? '');
  return rows;
}

/**
 * Внизу экрана пустое поле ввода Claude (t2029): строка «❯» между двумя чертами «────» среди последних непустых строк
 * (spikes\t1483-ask\screen-visible-2.txt). В вопросе и меню выбора «❯ 1. …» стоит без черт вокруг (screen-default.txt), у оболочки поля нет.
 * Поиск по истории Ctrl+R (t2031) рамку не меняет: «❯» между теми же чертами, а под ними строка «search prompts:»
 * или «no matching prompt:» (.kermach\proofs\t2030\screen-4c-search-start.txt:33, :37) — это не пустое поле, Enter отправит найденное.
 * Верхняя черта бывает с подписью в конце (t2032): имя агента у --agent, имя разговора у -n или /rename — «──── seo-agent:seo-lead ─»
 * (.kermach\proofs\t2032\look-result.txt). Подпись «History 100/100» Claude ставит в начало черты («─── History …────»), когда стрелкой вверх
 * в поле подставлена прошлая команда, — это не пустое поле, и такую черту правило не берёт: перед подписью нужно не меньше 10 «─».
 * Знак поля — «❯» или «>» (t2152): Claude 2.1.332 без переменной TERM рисует «>». «>» бывает в цитатах ответа, поэтому решает нижний ряд со знаком
 * без отступа: текст ответа и пункты меню Claude рисует с отступом (spikes\t2152-field-mark\screens-gt).
 */
export function inputBox(rows: readonly string[]): boolean {
  const lines: string[] = [];
  const raw: string[] = [];
  for (let i = Math.max(0, rows.length - 40); i < rows.length; i++) {
    const s = (rows[i] ?? '').trimEnd();
    if (s) {
      raw.push(s);
      lines.push(s.trim());
    }
  }
  const rule = (s: string | undefined): boolean => !!s && /^─{10,}$/.test(s);
  const top = (s: string | undefined): boolean => !!s && /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = lines.length - 2; i >= Math.max(1, lines.length - 10); i--) {
    // После «❯» бывает серая подсказка Claude — поле всё равно пустое (набранное ловит draft). «❯ 1.» — пункт выбора, не поле.
    if (!/^[❯>](\s|$)/.test(raw[i] ?? '')) continue;
    return (
      !/^[❯>]\s*\d+\./.test(lines[i] ?? '') &&
      top(lines[i - 1]) &&
      rule(lines[i + 1]) &&
      !lines.slice(i + 2).some((l) => /^(search prompts|no matching prompt):/.test(l))
    );
  }
  return false;
}

/**
 * Почему inputBox не нашёл пустое поле (t2046) — только для подсказки у значка ♨; решение «греть или нет» за inputBox.
 * Снимки настоящего claude 2.1.326 — .kermach\proofs\t2039\real-new\screen-*-start.txt.
 * 'search' — открыт поиск Ctrl+R (строка «search prompts:» под полем); 'history' — в поле прошлая команда: подпись «History» в начале верхней черты;
 * 'menu' — выбор или окно команды (/model, /rewind, /add-dir, вопрос «разрешить?»): пункт «❯ 1.» или «Esc to cancel» внизу;
 * 'none' — поля не видно: Claude закрыт или другая версия рисует поле иначе.
 */
export function boxWhy(rows: readonly string[]): BoxWhy {
  const lines: string[] = [];
  for (let i = Math.max(0, rows.length - 40); i < rows.length; i++) {
    const s = (rows[i] ?? '').trim();
    if (s) lines.push(s);
  }
  const low = lines.slice(-12);
  if (low.some((l) => /^(search prompts|no matching prompt):/.test(l))) return 'search';
  const top = (s: string): boolean => /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = Math.max(1, lines.length - 10); i < lines.length - 1; i++) {
    const l = lines[i] ?? '';
    const above = lines[i - 1] ?? '';
    if (
      /^[❯>](\s|$)/.test(l) &&
      !/^[❯>]\s*\d+\./.test(l) &&
      /^─+ \S/.test(above) &&
      !top(above) &&
      /^─{10,}$/.test(lines[i + 1] ?? '')
    )
      return 'history';
  }
  if (low.some((l) => /^[❯>]\s*\d+\./.test(l) || /\bEsc to (cancel|exit|close|go back)\b/i.test(l))) return 'menu';
  return 'none';
}
