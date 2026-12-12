// A fake program for check t85/t86: sets the terminal title from commands on standard input.
// "title <text>" - a single title; "burst" - 40 topic changes in 2 s (a frame every 50 ms, the half-circle marks), and at the end a star with the final topic.
const title = (t) => process.stdout.write(`\x1b]0;${t}\x07`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.stdout.write('fake-title готов\r\n');
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (d) => {
  buf += d;
  const parts = buf.split(/\r\n|\r|\n/);
  buf = parts.pop();
  for (const line of parts) {
    if (line.startsWith('title ')) title(line.slice(6));
    else if (line === 'burst') {
      for (let i = 1; i <= 40; i++) { title(`${i % 2 ? '◐' : '◑'} тема ${i}`); await sleep(50); }
      title('✳ финал');
      process.stdout.write('burst готов\r\n');
    }
  }
});
setInterval(() => {}, 60000);
