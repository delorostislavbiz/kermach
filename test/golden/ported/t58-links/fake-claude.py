# Stand-in for Claude Code in the t58 check: prints lines with links and paths at known rows, then waits for keys.
# argv: <dir> <file with lines, utf-8, one per line>. Rows: line N of the file -> screen row N (1-based), from column 1.
# Key 'm' turns on mouse mode like Claude Code (ESC[?1000h ESC[?1006h), key 'n' turns it off. Every key goes to <dir>/input-<pid>.log.
import ctypes, json, os, sys
from ctypes import wintypes

k32 = ctypes.WinDLL('kernel32', use_last_error=True)
h_in = k32.GetStdHandle(-10)
mode = wintypes.DWORD()
k32.GetConsoleMode(h_in, ctypes.byref(mode))
k32.SetConsoleMode(h_in, (mode.value & ~0x7) | 0x200)
k32.SetConsoleOutputCP(65001)

def out(s):
    os.write(1, s.encode('utf-8'))

pid = os.getpid()
input_log = os.path.join(sys.argv[1], f'input-{pid}.log')
open(input_log, 'w').close()
lines = open(sys.argv[2], encoding='utf-8').read().split('\n')
size = os.get_terminal_size()
out('\x1b[2J\x1b[H')
for i, l in enumerate(lines):
    out(f'\x1b[{i + 1};1H{l}')
out(f'\x1b[{len(lines) + 2};1Hfake claude ready pid {pid} cols {size.columns} rows {size.lines}')

wbuf = ctypes.create_unicode_buffer(4096)
n = wintypes.DWORD()
while k32.ReadConsoleW(h_in, wbuf, 4096, ctypes.byref(n), None):
    s = wbuf[:n.value]
    if not s:
        continue
    with open(input_log, 'a', encoding='utf-8', newline='') as f:
        f.write(json.dumps(s) + '\n')
    if 'm' in s:
        out('\x1b[?1000h\x1b[?1006h')
    if 'n' in s:
        out('\x1b[?1000l\x1b[?1006l')
