// t1469 для гейта: команда и начало ответа из хуков — talkOf и lastReply из текста daemon.js, без демона и агентов.
// Секреты скрыты до обрезки 300 знаков, одна строка, Stop без last_assistant_message — последний ответ из хвоста transcript_path (64 КБ).
// Итог — probe-result.txt (пишет run.js).
const fs = require('fs'), os = require('os'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../src/daemon/daemon.js'), 'utf8');
const take = (n) => src.slice(src.indexOf(`function ${n}(`), src.indexOf('\n}\n', src.indexOf(`function ${n}(`)) + 2);
const konst = (n) => (src.match(new RegExp(`const ${n} = [^\\n]+\\n`)) || [''])[0];
const { hideSecrets } = require('../../src/daemon/secrets');
const talkOf = new Function('hideSecrets', 'fs', `${konst('TALK_MAX')}${konst('TRANSCRIPT_TAIL')}${take('hideCmdSecrets')}\n${take('lastReply')}\n${take('askOf')}\n${take('talkOf')}\nreturn talkOf;`)(hideSecrets, fs);

let bad = 0;
const ok = (c, m) => { console.log(`${c ? 'да ' : 'НЕТ'}  ${m}`); if (!c) bad++; };
const p = talkOf('UserPromptSubmit', { prompt: 'Проверь\nсайт\x1b[31m, curl -H "Authorization: Bearer abc123def" https://x.y ' + 'я'.repeat(400) });
ok(p && p.key === 'prompt' && !p.text.includes('abc123def') && /REDACTED/.test(p.text) && p.text.length === 300 && !/[\x00-\x1f]/.test(p.text), `prompt: 300 знаков, одна строка, Bearer скрыт — ${JSON.stringify(p && p.text.slice(0, 80))}`);
const long = talkOf('UserPromptSubmit', { prompt: 'x'.repeat(290) + ' sk-ant-api03-' + 'A'.repeat(120) });
ok(long && !/AAAA/.test(long.text), 'ключ на границе обрезки скрыт до обрезки');
const r = talkOf('Stop', { last_assistant_message: 'Готово. Токен --token zz77zz' });
ok(r && r.key === 'reply' && r.text.startsWith('Готово.') && !r.text.includes('zz77zz'), `reply из last_assistant_message — ${JSON.stringify(r && r.text)}`);

// Журнал Claude: длинная голова (больше 64 КБ), прошлый ответ, команда, ответ из двух строк (tool_use, потом text), хвост без ответа.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't1469-'));
const tr = path.join(dir, 'conv.jsonl');
const row = (o) => JSON.stringify(o) + '\n';
fs.writeFileSync(tr, row({ type: 'user', message: { role: 'user', content: 'старое' } }) + row({ type: 'assistant', message: { content: [{ type: 'text', text: 'z'.repeat(70000) }] } })
  + row({ type: 'assistant', message: { content: [{ type: 'text', text: 'прошлый ответ' }] } })
  + row({ type: 'user', message: { role: 'user', content: 'новая команда' } })
  + row({ type: 'assistant', message: { content: [{ type: 'text', text: 'Сделал, пароль --password=qwe123' }] } })
  + row({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: {} }] } })
  + row({ type: 'system', subtype: 'stop_hook_summary' }));
const t = talkOf('Stop', { transcript_path: tr });
ok(t && t.text.startsWith('Сделал') && !t.text.includes('qwe123'), `reply из хвоста transcript_path — ${JSON.stringify(t && t.text)}`);
fs.writeFileSync(tr, row({ type: 'assistant', message: { content: [{ type: 'text', text: 'прошлый ответ' }] } }) + row({ type: 'user', message: { role: 'user', content: 'новая' } }) + row({ type: 'assistant', message: { content: [{ type: 'tool_use' }] } }));
ok(talkOf('Stop', { transcript_path: tr }) === null, 'ответа на новую команду нет — прошлый не берётся');
fs.writeFileSync(tr, 'z'.repeat(200000));
ok(talkOf('Stop', { transcript_path: tr }) === null, 'журнал без строк JSON — пусто, без сбоя');
ok(talkOf('Stop', { transcript_path: path.join(dir, 'нет.jsonl') }) === null && talkOf('Stop', { transcript_path: 'C:\\Windows\\win.ini' }) === null, 'нет файла или не .jsonl — пусто');
ok(talkOf('PermissionRequest', { prompt: 'x' }) === null && talkOf('UserPromptSubmit', { prompt: '  \n ' }) === null, 'другие события и пустая команда — null');
fs.rmSync(dir, { recursive: true, force: true });

// Поля только в памяти: Session.info отдаёт prompt и reply, а sessions.json пишется из desc.
ok(/prompt: this\.prompt, reply: this\.reply/.test(src), 'info() отдаёт prompt и reply');
ok(!/desc\.(prompt|reply)/.test(src), 'prompt и reply не в desc — в sessions.json не попадают');
console.log(bad ? `ИТОГ: красная, ${bad}` : 'ИТОГ: зелёная');
process.exit(bad ? 1 : 0);
