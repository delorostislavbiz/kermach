// A fake agent for check t334: prints the scene titles from scenes.json into the terminal title (argv[2] is the scene name).
// It plays on the "go" command; at the "<ANSWER>" mark it waits for any input - that is the person's answer to the question. At the end it prints "<scene> ready".
// There are no commands in the middle of a scene: the daemon treats Enter in the "waits for an answer" state as the answer (onInput).
const fs = require('fs');
const path = require('path');
const SCENE = process.argv[2];
const titles = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'fixtures', 'agent-scenes', 'scenes.json'), 'utf8'))[SCENE] || [];
// The pause is like the real grok: a frame every 0.2-0.4 s (spikes\t331-states\live-grok.txt).
const GAP = 200;
const title = (t) => process.stdout.write(`\x1b]0;${t}\x07`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let started = false;
/** @type {(() => void) | null} */
let answer = null;
process.stdout.write(`fake-agent ${SCENE} ждёт\r\n`);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  if (!started && d.includes('go')) { started = true; play(); return; }
  if (answer) { const a = answer; answer = null; a(); }
});
async function play() {
  for (const t of titles) {
    if (t === '<ОТВЕТ>') { process.stdout.write('вопрос\r\n'); await new Promise((r) => { answer = r; }); continue; }
    title(t);
    await sleep(GAP);
  }
  process.stdout.write(`${SCENE} готов\r\n`);
}
setInterval(() => {}, 60000);
