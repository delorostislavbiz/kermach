// t2101: общий текст пробы и нарезка байтов кусками, которые режут буквы посреди.
const TEXT = ('Съешь ещё этих мягких французских булок, да выпей же чаю. Їжак ґанок є! ').repeat(40).slice(0, 2900);
/** Куски по 777 байт: у двухбайтной кириллицы нечётная граница падает посреди буквы. @param {Buffer} b */
function pieces(b) {
  const out = [];
  for (let i = 0; i < b.length; i += 777) out.push(b.subarray(i, i + 777));
  return out;
}
/** Сколько из границ кусков приходится посреди буквы. @param {Buffer} b */
function midCuts(b) {
  let n = 0;
  for (let i = 777; i < b.length; i += 777) if ((b[i] & 0xc0) === 0x80) n++;
  return n;
}
const bads = (s) => (String(s).match(/�/g) || []).length;
module.exports = { TEXT, pieces, midCuts, bads };
