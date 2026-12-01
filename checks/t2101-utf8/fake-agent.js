// t2101: подставной claude для прогона автоматизации (KERMACH_CLAUDE) и для обёртки кредитов (KERMACH_CREDITS_CLAUDE).
// Пишет stream-json и stderr с кириллицей кусками по 777 байт с паузой — многобайтные буквы режутся посреди.
// T2101_MODE=ok — текст агента и итог success (код 0); err — итога нет, только stderr, код 1; plain — текст в stdout и stderr, код 0.
const { TEXT, pieces } = require('./text.js');
process.stdin.on('data', () => {});
process.stdin.on('error', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function put(stream, s) {
  for (const p of pieces(Buffer.from(s))) { stream.write(p); await sleep(40); }
}
(async () => {
  const mode = process.env.T2101_MODE || 'ok';
  // stderr обёртка кредитов режет до 300 знаков — короткий текст кусками по 7 байт, чтобы стыки посреди буквы попали в начало.
  const e = Buffer.from(`stderr: ${TEXT.slice(0, 200)}\n`);
  for (let i = 0; i < e.length; i += 7) { process.stderr.write(e.subarray(i, i + 7)); await sleep(3); }
  if (mode === 'ok') {
    const ev = [
      { type: 'system', subtype: 'init', session_id: 't2101' },
      { type: 'assistant', message: { content: [{ type: 'text', text: TEXT }] } },
      { type: 'result', subtype: 'success', is_error: false, result: TEXT, total_cost_usd: 0.001, num_turns: 1 },
    ];
    await put(process.stdout, ev.map((m) => JSON.stringify(m)).join('\n') + '\n');
  } else if (mode === 'plain') await put(process.stdout, `stdout: ${TEXT}\n`);
  await sleep(200);
  process.exit(mode === 'ok' ? 0 : 1);
})();
