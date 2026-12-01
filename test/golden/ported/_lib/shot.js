// t310: снимок скрытого окна (capturePage) с повтором при UnknownVizError.
// Под полным гейтом снимок скрытого окна иногда падает с UnknownVizError: кадра у окна ещё нет (orch-0348 t07-t09, orch-0438 step3-6),
// повтор той же проверки по одному — зелёный. Поэтому: ошибка UnknownVizError — invalidate, пауза, два кадра requestAnimationFrame, повтор.
// Всего до 3 попыток; другая ошибка или третья неудача — бросается дальше, как без помощника.
// Перед каждым снимком (t1207) — invalidate() и до двух кадров requestAnimationFrame, не дольше 500 мс.
// Повтор виден в итоге: report(lines) пишет строку «снимок повторён N раз».
//
// В проверке:
//   const shot = require(path.join(__dirname, '..', '_lib', 'shot.js'));
//   const img = await shot.capture(wc);          // или shot.capture(wc, rect)
//   в конце, до строки ИТОГ: shot.report(lines);
// T310_FAKE_VIZ=1 — красный способ: первый вызов capturePage в процессе бросает UnknownVizError (проба spikes\t310-viz\).

const TRIES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Повторы: что снимали и какая ошибка. @type {string[]} */
const retried = [];
let fake = process.env.T310_FAKE_VIZ === '1';
/** Окна, у которых пробный снимок уже был (t1263). @type {WeakSet<Electron.WebContents>} */
const warmed = new WeakSet();

/** Два кадра страницы; скрытая страница может не рисовать вовсе — тогда не дольше 2 с. @param {Electron.WebContents} wc */
const frames = (wc) => Promise.race([
  wc.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))').catch(() => false),
  sleep(2000),
]);

/**
 * capturePage с повтором при UnknownVizError.
 * @param {Electron.WebContents} wc @param {Electron.Rectangle} [rect] @param {string} [what] имя снимка для строки итога
 * @returns {Promise<Electron.NativeImage>}
 */
async function capture(wc, rect, what) {
  // t1207: перед каждым снимком — перерисовка и до двух кадров, но не дольше 500 мс. Без этого скрытое окно
  // отдавало прежний кадр после смены вида (d42, d69, d79; t14, t484, t768). На Electron 44.5.1 не повторилось
  // ни разу из 20 (spikes\t1207-checks\shot-result-old.txt), защита оставлена дешёвой.
  try { wc.invalidate(); } catch {}
  await Promise.race([frames(wc), sleep(500)]);
  // t1263: первый снимок окна отдаёт кадр, нарисованный задолго до снимка, даже после invalidate и кадров
  // (t1237: доска вместо открытой карты, spikes\t1263-checks\shots\). Пробный снимок без записи — один раз на окно.
  if (!warmed.has(wc)) {
    warmed.add(wc);
    try { await wc.capturePage(); } catch {}
    try { wc.invalidate(); } catch {}
    await Promise.race([frames(wc), sleep(500)]);
  }
  for (let i = 1; ; i++) {
    try {
      if (fake) { fake = false; throw new Error('UnknownVizError'); }
      return rect ? await wc.capturePage(rect) : await wc.capturePage();
    } catch (e) {
      if (i >= TRIES || !/UnknownVizError/.test(String(e))) throw e;
      retried.push(`${what || wc.getURL().split('/').pop()}: попытка ${i} — ${e}`);
      try { wc.invalidate(); } catch {}
      await sleep(300);
      await frames(wc);
      await sleep(300);
    }
  }
}

/** Строка итога «снимок повторён N раз» и причины повторов. @param {string[]} lines */
function report(lines) {
  lines.push('', `снимок повторён ${retried.length} раз${retried.length ? ':' : ''}`, ...retried.map((x) => `  ${x}`));
}

module.exports = { capture, report, retried: () => retried.length };
