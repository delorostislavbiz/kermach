// Поддельный агент для проверки t334: печатает в заголовок терминала заголовки сцены из scenes.json (argv[2] — имя сцены).
// Играет по команде «go»; на «<ОТВЕТ>» ждёт любого ввода — это ответ человека на вопрос. В конце пишет «<сцена> готов».
// Команд посреди сцены нет: Enter при «ждёт ответа» демон считает ответом (onInput).
const fs = require('fs');
const path = require('path');
const SCENE = process.argv[2];
const titles = JSON.parse(fs.readFileSync(path.join(__dirname, 'scenes.json'), 'utf8'))[SCENE] || [];
// Пауза как у настоящего grok: кадр раз в 0,2–0,4 с (spikes\t331-states\live-grok.txt).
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
