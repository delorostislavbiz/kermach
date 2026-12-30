// @ts-check
'use strict';
/**
 * The bytes a command has written, as text. Most programs write UTF-8, but cmd and the old programs of Windows write in the
 * encoding of the console, another one for each language of the system. One output may have both, so each line is read by itself.
 */
const cp = require('child_process');
const path = require('path');

/** The upper half of the encodings of the console TextDecoder does not know, and of 866, which not every build of it does. @type {Record<number, string>} */
const TABLES = {
  437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
  866: 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмноп░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀рстуфхцчшщъыьэюяЁёЄєЇїЎў°∙·√№¤■\u00a0',
};
/** The names TextDecoder has for the others. @type {Record<number, string>} */
const NAMES = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' };

/** The bytes as UTF-8, or null if they are not. @param {Buffer} b */
function utf8(b) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
}

/** @param {Buffer} b @param {number} page */
function old(b, page) {
  const t = TABLES[page];
  if (t) { let s = ''; for (const x of b) s += x < 128 ? String.fromCharCode(x) : t[x - 128]; return s; }
  const name = NAMES[page] || (page >= 1250 && page <= 1258 ? `windows-${page}` : '');
  try { if (name) return new TextDecoder(name).decode(b); } catch { /* not in this build */ }
  return b.toString('utf8');
}

/** @param {Buffer} b @param {number} page the encoding of the console, 0 if it is not known */
function decode(b, page) {
  const whole = utf8(b);
  if (whole !== null) return whole;
  let s = '';
  for (let i = 0; i < b.length;) {
    const n = b.indexOf(10, i);
    const line = b.subarray(i, n < 0 ? b.length : n + 1);
    s += utf8(line) ?? old(line, page);
    i += line.length;
  }
  return s;
}

/** How many bytes at the end are the beginning of a letter of UTF-8 that is not whole. @param {Buffer} b */
function halfLetter(b) {
  for (let n = 1; n <= 3 && n <= b.length; n++) {
    const x = b[b.length - n];
    if (x >= 0xC0) return n < (x >= 0xF0 ? 4 : x >= 0xE0 ? 3 : 2) ? n : 0;
    if (x < 0x80) return 0;
  }
  return 0;
}

/** Collects what comes from the streams of a command in the order it comes, and keeps the end of it. @param {number} max how many signs */
function collect(max) {
  /** @type {{ from: string, b: Buffer }[]} */
  const parts = [];
  /** @type {Map<string, Buffer>} */
  const half = new Map();
  let size = 0;
  return {
    /** @param {string} from the stream @param {Buffer} d */
    add(from, d) {
      const b = Buffer.concat([half.get(from) || Buffer.alloc(0), d]);
      const n = halfLetter(b);
      half.set(from, b.subarray(b.length - n));
      if (b.length === n) return;
      parts.push({ from, b: b.subarray(0, b.length - n) });
      size += b.length - n;
      // A sign takes three bytes at most (one of four bytes is two signs in a string).
      while (size - parts[0].b.length >= max * 3) size -= /** @type {{ b: Buffer }} */ (parts.shift()).b.length;
    },
    /** @param {() => Promise<number>} page asked only when something is not UTF-8 @returns {Promise<string>} */
    async text(page) {
      /** @type {{ from: string, b: Buffer[] }[]} */
      const runs = [];
      for (const { from, b } of [...parts, ...[...half].map(([from, b]) => ({ from, b }))]) {
        const had = runs[runs.length - 1];
        if (had && had.from === from) had.b.push(b); else if (b.length) runs.push({ from, b: [b] });
      }
      const whole = runs.map((r) => Buffer.concat(r.b));
      const p = whole.every((b) => utf8(b) !== null) ? 0 : await page();
      const s = whole.map((b) => decode(b, p)).join('');
      return s.length > max ? s.slice(-max).replace(/^[\uDC00-\uDFFF]/, '') : s;
    },
  };
}

/** @type {Promise<number> | null} */
let asked = null;
/** The encoding of a console without a window, the one a check has; 0 if it is not known. @returns {Promise<number>} */
const consolePage = () => (asked ||= new Promise((resolve) => {
  if (process.platform !== 'win32') { resolve(0); return; }
  cp.execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'chcp.com'), [], { windowsHide: true, timeout: 10000 }, (_e, so) => {
    const page = Number((/(\d{3,5})\D*$/.exec(String(so)) || [])[1]) || 0;
    // An answer that did not come is asked for again the next time.
    if (!page) asked = null;
    resolve(page);
  });
}));

module.exports = { decode, collect, consolePage };
