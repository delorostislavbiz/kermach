"""Makes fonts/KermachSigns-Light.woff2: the signs that the font of the terminal lacks, cut from JuliaMono Light.

A terminal prints any sign, and a sign that its font lacks makes the system open another font (#422). The file has signs
only: no letters, and no emoji that are drawn in colour. Needs Python with fonttools and brotli. By hand, when one of the two
fonts changes:
    python scripts/make-signs-font.py <JuliaMono-Light.ttf>
JuliaMono v0.64.0 was used: https://github.com/cormullion/juliamono, sha256 of the file f6fbd78ace01bc2d...f4875.
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OWN = os.path.join(ROOT, 'fonts', 'JetBrainsMonoNLNerdFontPropo-ExtraLight.ttf')
OUT = os.path.join(ROOT, 'fonts', 'KermachSigns-Light.woff2')
# JuliaMono is a reserved name of its licence, so a changed copy has a name of its own.
NAMES = {1: 'Kermach Signs', 3: 'Kermach Signs Light', 4: 'Kermach Signs', 6: 'KermachSigns-Light'}

# Blocks of Unicode: punctuation, super- and subscripts, currencies, letterlike, fractions, arrows, mathematics, technical,
# circled, box drawing to dingbats, more mathematics, Braille, more arrows and mathematics.
BLOCKS = [
    (0x2010, 0x205E), (0x2070, 0x209F), (0x20A0, 0x20CF), (0x2100, 0x218F), (0x2190, 0x23FF), (0x2460, 0x27BF),
    (0x27C0, 0x2BFF),
]
# Unicode draws these in colour by default (Emoji_Presentation=Yes, 15.1): they stay with the emoji font of the system.
EMOJI = [
    (0x231A, 0x231B), (0x23E9, 0x23EC), (0x23F0, 0x23F0), (0x23F3, 0x23F3), (0x25FD, 0x25FE), (0x2614, 0x2615),
    (0x2648, 0x2653), (0x267F, 0x267F), (0x2693, 0x2693), (0x26A1, 0x26A1), (0x26AA, 0x26AB), (0x26BD, 0x26BE),
    (0x26C4, 0x26C5), (0x26CE, 0x26CE), (0x26D4, 0x26D4), (0x26EA, 0x26EA), (0x26F2, 0x26F3), (0x26F5, 0x26F5),
    (0x26FA, 0x26FA), (0x26FD, 0x26FD), (0x2705, 0x2705), (0x270A, 0x270B), (0x2728, 0x2728), (0x274C, 0x274C),
    (0x274E, 0x274E), (0x2753, 0x2755), (0x2757, 0x2757), (0x2795, 0x2797), (0x27B0, 0x27B0), (0x27BF, 0x27BF),
    (0x2B1B, 0x2B1C), (0x2B50, 0x2B50), (0x2B55, 0x2B55),
]


def codes(ranges):
    return {c for first, last in ranges for c in range(first, last + 1)}


def main(source):
    have = set(TTFont(source).getBestCmap())
    signs = (codes(BLOCKS) & have) - codes(EMOJI) - set(TTFont(OWN).getBestCmap())
    options = subset.Options(flavor='woff2', layout_features=[], hinting=False, notdef_outline=True)
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.recalc_timestamp = False
    font = subset.load_font(source, options)
    cut = subset.Subsetter(options)
    cut.populate(unicodes=signs)
    cut.subset(font)
    for record in font['name'].names:
        if record.nameID in NAMES:
            record.string = NAMES[record.nameID]
    subset.save_font(font, OUT, options)
    print(f'{len(signs)} signs, {os.path.getsize(OUT)} bytes: {OUT}')


if __name__ == '__main__':
    main(sys.argv[1])
