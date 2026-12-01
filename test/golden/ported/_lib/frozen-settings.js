// t2017: подставной ctx.settings для проб плагинов с теми же свойствами, что у программы (src/main/settings.js + plugin-bridge.js).
// Зачем: пробы давали плагину get: () => bag — сам мешок пробы, изменяемый. Плагин, который пишет в ответ get, в такой пробе
// «записывал» настройки без set и проба оставалась зелёной; в программе ответ get заморожен (t1991) и такая запись пропадает.
//
// Перевод пробы — одна строка, хранилище пробы прежнее:
//   было:  settings: { get: () => bag, set: (v) => { bag = v; } },
//   стало: settings: require('../_lib/frozen-settings.js')(() => bag, (v) => { bag = v; }),
//
// Свойства (как в программе):
// - get: глубоко замороженная копия мешка, одна и та же до следующей перемены мешка (settings.js pluginSettingsOf, t1991).
//   Мешка нет — новый пустой {} на каждый вызов (plugin-bridge.js: `return s ? s : {}`).
// - set(v): в хранилище пробы уходит JSON-копия v, а не сам объект плагина (settings.js кладёт в cur новый объект).
//   Ответ — изменяемая копия мешка после записи (мост: settings.set(...).pluginSettings[id] — копия get()).
//   Признак отказа refused (t1989, неперечисляемый) переносится из ответа сеттера пробы в ответ.
// - Перемена мешка мимо set (проба правит свой мешок на месте или присваивает новый) видна плагину при следующем get —
//   как запись другим писателем в программе. Поэтому сверка с прошлой копией — по тексту JSON, а не по ссылке.
//   Для пробы это дёшево (мешки маленькие); в программе этого не нужно: там мешок меняет только set.
'use strict';

/** Глубокая заморозка — как deepFreeze в src/main/settings.js. @param {any} v */
const deepFreeze = (v) => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) deepFreeze(v[k]); }
  return v;
};
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/**
 * @param {() => any} getter мешок пробы сейчас
 * @param {(v: any) => any} [setter] запись мешка пробой; ответ с неперечисляемым refused — отказ записи
 * @returns {{ get: () => any, set: (v: any) => any }}
 */
module.exports = function frozenSettings(getter, setter) {
  let lastText = null;
  /** @type {any} */
  let frozen = null;
  const get = () => {
    const s = getter();
    if (!s || typeof s !== 'object') { lastText = null; frozen = null; return {}; }
    const text = JSON.stringify(s);
    if (text !== lastText || !frozen) { frozen = deepFreeze(JSON.parse(text)); lastText = text; }
    return frozen;
  };
  const set = (v) => {
    const r = setter ? setter(copy(v)) : undefined;
    const now = getter();
    const out = now && typeof now === 'object' ? copy(now) : {};
    if (r && typeof r === 'object' && r.refused) Object.defineProperty(out, 'refused', { value: r.refused });
    return out;
  };
  return { get, set };
};
