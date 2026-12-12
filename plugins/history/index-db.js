// @ts-check
// The "History" plugin (t769), the database: the conversation list and a full-text index of their text, in SQLite FTS5 (node:sqlite).
// It works only in the scan.js thread: one database connection, and writes and searches go in turn in one thread.
// FTS5 exists in the Electron SQLite (44.5.1: SQLite 3.53.4) and is absent in system Node 22 (t767, spikes\t767-vault\fts5-probe.txt).
// As in Orca (ref\orca-out\main\session-scanner-service-entry.js): a files table with an offset, so a journal is read on from where it stopped, not anew.
// Unlike Orca, only the person's and the agent's text goes into the index. Tool output is not indexed, since it is large and holds secrets (the t767 decision).
// Tables:
//   sessions: a conversation, key = 'claude:<id>' | 'codex:<id>', with the record fields from the contract (the Russian-named history plan .md, section 3) without live, hit, projectId;
//             turn and turn_why say how the journal ends (scan.js, turnOf), and main.js derives the conversation state from them (t1115).
//   files:    a conversation's journal: the size and time that show it changed; offset is how far it has been read; done means read to the end.
//   msgs:     a message: whose, when, and of which conversation; msg_fts is its text with the same rowid (used to delete a conversation's messages).
const fs = require('fs');
const path = require('path');

/** The schema version: if the file has another one, the database is created anew (the index is restored from the journals). 2 adds turn and turn_why (t1115). */
const SCHEMA = 2;

const SQL = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS sessions (
  key TEXT PRIMARY KEY, agent TEXT, id TEXT, file TEXT, cwd TEXT, branch TEXT, model TEXT, agent_name TEXT,
  created TEXT, updated TEXT, messages INTEGER DEFAULT 0, first_prompt TEXT, custom_title TEXT, ai_title TEXT, agent_title TEXT,
  parent TEXT, subagents INTEGER DEFAULT 0, bytes INTEGER DEFAULT 0, turn TEXT, turn_why TEXT);
CREATE INDEX IF NOT EXISTS sessions_parent ON sessions(parent);
CREATE TABLE IF NOT EXISTS files (file TEXT PRIMARY KEY, key TEXT, size INTEGER, mtime REAL, offset INTEGER DEFAULT 0, done INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY, key TEXT, role TEXT, ts TEXT);
CREATE INDEX IF NOT EXISTS msgs_key ON msgs(key);
CREATE VIRTUAL TABLE IF NOT EXISTS msg_fts USING fts5(text, tokenize = "unicode61 tokenchars '_'");
`;

/** The sessions fields the scanner writes. */
const COLS = ['agent', 'id', 'file', 'cwd', 'branch', 'model', 'agent_name', 'created', 'updated', 'messages', 'first_prompt',
  'custom_title', 'ai_title', 'agent_title', 'parent', 'subagents', 'bytes', 'turn', 'turn_why'];

/** Open the database; if the schema differs or the file is corrupted, delete and create anew. @param {string} file @param {(m: string) => void} log */
function open(file, log) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; ; attempt++) {
    /** @type {any} */
    let db = null;
    try {
      db = new DatabaseSync(file);
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
      db.exec(SQL);
      const row = db.prepare("SELECT v FROM meta WHERE k = 'schema'").get();
      if (row && Number(row.v) !== SCHEMA) throw new Error(`схема ${row.v}, нужна ${SCHEMA}`);
      db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('schema', ?)").run(String(SCHEMA));
      return wrap(db);
    } catch (e) {
      try { if (db) db.close(); } catch { /* already closed */ }
      if (attempt) throw e;
      log(`индекс ${file} не открылся (${e instanceof Error ? e.message : e}) — создаю заново`);
      remove(file);
    }
  }
}

/** Delete the database file together with the WAL journals. @param {string} file */
function remove(file) {
  for (const f of [file, file + '-wal', file + '-shm']) { try { fs.rmSync(f, { force: true }); } catch { /* busy, so it opens as it is */ } }
}

/** An FTS5 query from the person's words: each word is a quoted phrase with prefix search, and all words are required. @param {string} q */
function ftsQuery(q) {
  const words = String(q || '').split(/\s+/).map((w) => w.replace(/["*^():]/g, ' ').trim()).filter((w) => /[\p{L}\p{N}_]/u.test(w));
  return words.slice(0, 12).map((w) => `"${w}"*`).join(' ');
}

/** @param {any} db */
function wrap(db) {
  const st = {
    file: db.prepare('SELECT * FROM files WHERE file = ?'),
    files: db.prepare('SELECT file, key, size, mtime, offset, done FROM files'),
    putFile: db.prepare('INSERT OR REPLACE INTO files (file, key, size, mtime, offset, done) VALUES (?, ?, ?, ?, ?, ?)'),
    session: db.prepare('SELECT * FROM sessions WHERE key = ?'),
    putSession: db.prepare(`INSERT OR REPLACE INTO sessions (key, ${COLS.join(', ')}) VALUES (?, ${COLS.map(() => '?').join(', ')})`),
    addMsg: db.prepare('INSERT INTO msgs (key, role, ts) VALUES (?, ?, ?)'),
    addText: db.prepare('INSERT INTO msg_fts (rowid, text) VALUES (?, ?)'),
    dropText: db.prepare('DELETE FROM msg_fts WHERE rowid IN (SELECT id FROM msgs WHERE key = ?)'),
    dropMsgs: db.prepare('DELETE FROM msgs WHERE key = ?'),
    dropSession: db.prepare('DELETE FROM sessions WHERE key = ?'),
    dropFile: db.prepare('DELETE FROM files WHERE file = ?'),
    all: db.prepare('SELECT * FROM sessions'),
    kids: db.prepare('SELECT * FROM sessions WHERE parent = ? ORDER BY updated DESC LIMIT 100'),
    search: db.prepare(`SELECT m.key AS key, m.role AS role, m.ts AS ts, snippet(msg_fts, 0, '[', ']', '…', 16) AS snippet
      FROM msg_fts JOIN msgs m ON m.id = msg_fts.rowid WHERE msg_fts MATCH ? ORDER BY rank LIMIT 3000`),
    counts: db.prepare('SELECT COUNT(*) AS n, SUM(done) AS done FROM files'),
  };
  let inTx = false;
  return {
    /** Run fn in one transaction. @template T @param {() => T} fn @returns {T} */
    tx(fn) {
      if (inTx) return fn();
      db.exec('BEGIN');
      inTx = true;
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { inTx = false; }
    },
    /** @param {string} file */ file: (file) => st.file.get(file) || null,
    files: () => st.files.all(),
    /** @param {{ file: string, key: string, size: number, mtime: number, offset: number, done: number }} f */
    putFile: (f) => st.putFile.run(f.file, f.key, f.size, f.mtime, f.offset, f.done),
    /** @param {string} key */ session: (key) => st.session.get(key) || null,
    /** @param {string} key @param {Record<string, any>} s */
    putSession: (key, s) => st.putSession.run(key, ...COLS.map((c) => (s[c] === undefined ? null : s[c]))),
    /** A message into the index. @param {string} key @param {string} role @param {string} ts @param {string} text */
    addMsg(key, role, ts, text) {
      const r = st.addMsg.run(key, role, ts || null);
      st.addText.run(r.lastInsertRowid, text);
    },
    /** A conversation's messages from the index, when the journal was rewritten or deleted. @param {string} key */
    dropMsgs(key) { st.dropText.run(key); st.dropMsgs.run(key); },
    /** A whole conversation: messages, the record and its files. @param {string} key @param {string} file */
    drop(key, file) { st.dropText.run(key); st.dropMsgs.run(key); st.dropSession.run(key); st.dropFile.run(file); },
    all: () => st.all.all(),
    /** The Codex subagent conversations of this conversation. @param {string} key */ kids: (key) => st.kids.all(key),
    /** Text matches, best first. @param {string} q @returns {{ key: string, role: string, ts: string, snippet: string }[]} */
    search(q) { const m = ftsQuery(q); return m ? st.search.all(m) : []; },
    counts: () => { const r = st.counts.get(); return { total: Number(r.n) || 0, done: Number(r.done) || 0 }; },
    /** The latest messages of a conversation from the index. @param {string} key @param {number} n */
    last(key, n) {
      return db.prepare('SELECT m.role AS role, m.ts AS ts, f.text AS text FROM msgs m JOIN msg_fts f ON f.rowid = m.id WHERE m.key = ? ORDER BY m.id DESC LIMIT ?')
        .all(key, n).reverse();
    },
    /** The amount of text in the index, for the report and for checking that no tool output is there. */
    stats: () => db.prepare('SELECT COUNT(*) AS msgs, SUM(LENGTH(text)) AS chars FROM msg_fts').get(),
    /** @param {string} sql @param {...any} a */ query: (sql, ...a) => db.prepare(sql).all(...a),
    close: () => { try { db.close(); } catch { /* already closed */ } },
  };
}

module.exports = { open, remove, ftsQuery, SCHEMA };
