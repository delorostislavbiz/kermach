// A stand-in claude -p for probe t2099: an answer with Cyrillic, cut in the middle of a letter by two writes with a pause.
// T2099_MODE=ok - stdout: claude JSON with a verdict and 300 KB of remarks; fail - stdout is empty, stderr holds Cyrillic letters and the exit code is 1.
const BIG = ('Съешь ещё этих мягких французских булок, да выпей же чаю. ║═╗ ').repeat(3000).slice(0, 150000);
function cutMid(buf, at) {
  let i = at;
  while (i < buf.length && (buf[i] & 0xc0) !== 0x80) i++;
  return [buf.subarray(0, i), buf.subarray(i)];
}
process.stdin.on('data', () => {});
process.stdin.on('end', () => {
  if (process.env.T2099_MODE === 'fail') {
    const bytes = Buffer.from(`сбой: ${'ж'.repeat(300)}\n`);
    const [a, b] = cutMid(bytes, bytes.length - 101);
    process.stderr.write(a);
    setTimeout(() => process.stderr.write(b, () => process.exit(1)), 300);
    return;
  }
  const v = { verdict: 'выполнено', items: [{ criterion: 'к', ok: true, proof: 'п' }], remarks: BIG };
  const bytes = Buffer.from(JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(v) }]));
  const [a, b] = cutMid(bytes, 65536);
  process.stdout.write(a);
  setTimeout(() => process.stdout.write(b, () => process.exit(0)), 300);
});
