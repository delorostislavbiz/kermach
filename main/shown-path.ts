// The path of a folder as a person sees it who decides about the folder: in the question "Do you trust this folder?", in every
// window, and in the reasons of a refusal. What is not seen in a name or changes the order of its letters is shown by its code:
// the control and format signs, those without a meaning or an own look, every space but the plain one, and the letters that are
// drawn as nothing (U+2800 is the empty one of Braille).

const codeOf = (sign: string): string =>
  sign === ' ' ? sign : `<U+${(sign.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, '0')}>`;

/** The letters and digits that go from right to left: the places Unicode keeps for them, the ones not given out yet too. */
const TURNED = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * For the eyes only: no folder is found by it. "<" cannot be in a name on Windows; elsewhere one that would begin such a code is
 * itself shown by its code. A part with letters that go from right to left stands between U+2066 and U+2069, which are not drawn:
 * for a text that is what `unicode-bidi: isolate` from left to right is for an element, so the folders keep their order also in a
 * sentence and in a message without markup. The ones in the name itself are shown by their codes, so they open and close nothing.
 */
export const shownPath = (dir: string): string =>
  dir
    .replace(/<(?=U\+)|[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu, codeOf)
    .replace(/[^\\/]+/g, (part) => (TURNED.test(part) ? `\u2066${part}\u2069` : part));
