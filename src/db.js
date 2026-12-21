import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  gateway TEXT NOT NULL, date TEXT NOT NULL, account TEXT NOT NULL, sub_account TEXT NOT NULL,
  code TEXT NOT NULL, content TEXT NOT NULL, type TEXT NOT NULL, description TEXT NOT NULL,
  amount INTEGER NOT NULL, balance INTEGER NOT NULL, reference TEXT NOT NULL,
  raw TEXT NOT NULL, received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tx_date ON transactions(date DESC, id DESC);
CREATE INDEX IF NOT EXISTS tx_account ON transactions(account, date DESC, id DESC);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL, kind TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0,
  direction TEXT NOT NULL DEFAULT 'both',
  accounts TEXT NOT NULL DEFAULT '',
  keyword TEXT NOT NULL DEFAULT '',
  min_amount INTEGER NOT NULL DEFAULT 0,
  show_balance INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(status, next_at);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_accounts (
  number TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', bank TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS linked_accounts (
  number TEXT PRIMARY KEY, holder TEXT NOT NULL, label TEXT NOT NULL, bank TEXT NOT NULL, bank_full TEXT NOT NULL,
  balance INTEGER NOT NULL, last_transaction TEXT NOT NULL, active INTEGER NOT NULL, synced_at INTEGER NOT NULL
);
`;

// Cột thêm sau phiên bản đầu, bổ sung vào cơ sở dữ liệu đã có.
const ADDED_COLUMNS = [
  ['chats', 'name', "TEXT NOT NULL DEFAULT ''"], // tên tự đặt, trống thì dùng tên trên Telegram
  ['chats', 'template', "TEXT NOT NULL DEFAULT ''"], // trống là mẫu mặc định
  ['sessions', 'remember', 'INTEGER NOT NULL DEFAULT 0'],
];
export const ACCOUNT_PATTERN = /^[\w.-]{1,40}$/;

const MAX_PENDING_CHATS = 100;

export const accountList = (s) => s.split(/[\s,;]+/).filter(Boolean);

export function matches(chat, tx) {
  if (chat.direction !== 'both' && chat.direction !== tx.type) return false;
  if (tx.amount < chat.min_amount) return false;
  const accounts = accountList(chat.accounts);
  if (accounts.length && !accounts.includes(tx.account) && !accounts.includes(tx.sub_account)) return false;
  return !chat.keyword || `${tx.content} ${tx.description}`.toLowerCase().includes(chat.keyword.toLowerCase());
}

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  for (const [table, column, type] of ADDED_COLUMNS) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  const cache = new Map();
  const q = (sql) => cache.get(sql) || cache.set(sql, db.prepare(sql)).get(sql);

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const where = ({ q: text, account, type, from, to } = {}) => {
    const c = ['1=1'], a = [];
    if (text) {
      const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      c.push("(content LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR reference LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\')");
      a.push(like, like, like, like);
    }
    if (account) { c.push('account = ?'); a.push(account); }
    if (type === 'in' || type === 'out') { c.push('type = ?'); a.push(type); }
    if (from) { c.push('date >= ?'); a.push(from); }
    if (to) { c.push('date <= ?'); a.push(to + ' 23:59:59'); }
    return [c.join(' AND '), a];
  };

  const store = {
    db,
    enqueue(chatId, text) {
      const now = Date.now();
      q('INSERT INTO outbox (chat_id, text, next_at, created_at) VALUES (?, ?, ?, ?)').run(chatId, text, now, now);
    },
    /** Lưu giao dịch và xếp hàng tin nhắn trong cùng một transaction. Trả về false nếu trùng id. */
    saveTransaction(t, render) {
      return tx(() => {
        const r = q(`INSERT OR IGNORE INTO transactions
          (id, gateway, date, account, sub_account, code, content, type, description, amount, balance, reference, raw, received_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(t.id, t.gateway, t.date, t.account, t.sub_account, t.code, t.content,
          t.type, t.description, t.amount, t.balance, t.reference, t.raw, Date.now());
        if (!r.changes) return false;
        for (const chat of store.approvedChats()) if (matches(chat, t)) store.enqueue(chat.id, render(t, chat));
        return true;
      });
    },
    transactions(filter, limit = 50, offset = 0) {
      const [w, a] = where(filter);
      return q(`SELECT * FROM transactions WHERE ${w} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`).all(...a, limit, offset);
    },
    summary(filter) {
      const [w, a] = where(filter);
      return q(`SELECT COUNT(*) AS count, COALESCE(SUM(CASE WHEN type='in' THEN amount END),0) AS total_in,
        COALESCE(SUM(CASE WHEN type='out' THEN amount END),0) AS total_out FROM transactions WHERE ${w}`).get(...a);
    },
    /** Số dư của mỗi tài khoản theo giao dịch gần nhất có kèm số dư. */
    accounts() {
      return q('SELECT account, MAX(date) AS last_date FROM transactions GROUP BY account ORDER BY account').all().map((a) => ({
        ...a,
        name: store.accountName(a.account),
        gateway: q('SELECT gateway FROM transactions WHERE account=? ORDER BY date DESC, id DESC LIMIT 1').get(a.account).gateway,
        linked: q('SELECT balance, synced_at FROM linked_accounts WHERE number=? AND balance<>0').get(a.account),
        known: q('SELECT balance, date FROM transactions WHERE account=? AND balance<>0 ORDER BY date DESC, id DESC LIMIT 1').get(a.account),
      }));
    },
    /** Tên tự đặt, nếu không có thì tên chủ tài khoản lấy từ SePay. */
    accountName: (number) => q('SELECT name FROM bank_accounts WHERE number=?').get(number)?.name
      || q('SELECT holder FROM linked_accounts WHERE number=?').get(number)?.holder || '',
    replaceLinked(list) {
      tx(() => {
        q('DELETE FROM linked_accounts').run();
        for (const a of list) {
          q('INSERT OR REPLACE INTO linked_accounts VALUES (?,?,?,?,?,?,?,?,?)')
            .run(a.number, a.holder, a.label, a.bank, a.bank_full, a.balance, a.last_transaction, a.active, Date.now());
        }
      });
    },
    /** Mọi tài khoản đã khai báo hoặc từng có giao dịch, kể cả tài khoản ảo. */
    accountDirectory: () => q(`SELECT n.number, MAX(n.virtual) AS virtual, MAX(n.used) AS used, COALESCE(b.name,'') AS custom_name,
        COALESCE(NULLIF(b.name,''), l.holder, '') AS name, COALESCE(NULLIF(b.bank,''), l.bank, MAX(n.gateway), '') AS bank,
        l.number IS NOT NULL AS linked, l.holder, l.label, l.bank_full, l.balance, l.last_transaction, l.active, l.synced_at
      FROM (SELECT account AS number, gateway, 0 AS virtual, 1 AS used FROM transactions
        UNION SELECT sub_account, gateway, 1, 1 FROM transactions WHERE sub_account<>''
        UNION SELECT number, NULL, 0, 0 FROM bank_accounts
        UNION SELECT number, NULL, 0, 0 FROM linked_accounts) n
      LEFT JOIN bank_accounts b ON b.number=n.number LEFT JOIN linked_accounts l ON l.number=n.number GROUP BY n.number ORDER BY MAX(n.virtual), n.number`).all()
      .filter((a) => ACCOUNT_PATTERN.test(a.number)),
    saveAccount: (number, name, bank) => q(`INSERT INTO bank_accounts (number, name, bank) VALUES (?,?,?)
      ON CONFLICT(number) DO UPDATE SET name=excluded.name, bank=excluded.bank`).run(number, name, bank),
    deleteAccount: (number) => q('DELETE FROM bank_accounts WHERE number=?').run(number),
    chats: () => q(`SELECT c.*, (SELECT COUNT(*) FROM outbox o WHERE o.chat_id=c.id AND o.status='failed') AS failed
      FROM chats c ORDER BY approved, created_at DESC`).all(),
    approvedChats: () => q('SELECT * FROM chats WHERE approved=1').all(),
    chat: (id) => q('SELECT * FROM chats WHERE id=?').get(String(id)),
    /** Ghi nhận chat mới ở trạng thái chờ duyệt. */
    registerChat(id, title, kind) {
      const existing = store.chat(id);
      if (existing) {
        if (existing.title !== title) q('UPDATE chats SET title=? WHERE id=?').run(title, String(id));
        return store.chat(id);
      }
      if (q('SELECT COUNT(*) AS n FROM chats WHERE approved=0').get().n >= MAX_PENDING_CHATS) return null;
      q('INSERT INTO chats (id, title, kind, created_at) VALUES (?,?,?,?)').run(String(id), title, kind, Date.now());
      return store.chat(id);
    },
    updateChat(id, c) {
      q('UPDATE chats SET approved=?, direction=?, accounts=?, keyword=?, min_amount=?, show_balance=?, name=?, template=? WHERE id=?')
        .run(c.approved ? 1 : 0, c.direction, c.accounts, c.keyword, c.min_amount, c.show_balance ? 1 : 0, c.name || '', c.template || '', String(id));
    },
    /** Trỏ cài đặt của một chat sang chat Telegram khác. Tin chưa gửi của chat cũ bị bỏ. */
    changeChatId(from, to, title, kind) {
      tx(() => {
        q('DELETE FROM outbox WHERE chat_id=?').run(String(from));
        q('UPDATE chats SET id=?, title=?, kind=? WHERE id=?').run(String(to), title, kind, String(from));
      });
    },
    blockChat: (id) => q('UPDATE chats SET approved=0 WHERE id=?').run(String(id)),
    deleteChat: (id) => q('DELETE FROM chats WHERE id=?').run(String(id)),
    migrateChat(from, to) {
      tx(() => {
        if (store.chat(to)) q('DELETE FROM chats WHERE id=?').run(String(to));
        q('UPDATE chats SET id=? WHERE id=?').run(String(to), String(from));
      });
    },
    due: (now, limit = 20) => q("SELECT * FROM outbox WHERE status='pending' AND next_at<=? ORDER BY id LIMIT ?").all(now, limit),
    markSent: (id) => q("UPDATE outbox SET status='sent', error='' WHERE id=?").run(id),
    markFailed: (id, error) => q("UPDATE outbox SET status='failed', attempts=attempts+1, error=? WHERE id=?").run(error, id),
    markRetry: (id, error, nextAt) => q('UPDATE outbox SET attempts=attempts+1, error=?, next_at=? WHERE id=?').run(error, nextAt, id),
    outboxProblems: () => q(`SELECT o.*, COALESCE(NULLIF(c.name,''), c.title) AS title FROM outbox o JOIN chats c ON c.id=o.chat_id
      WHERE o.status='failed' OR (o.status='pending' AND o.attempts>0) ORDER BY o.id DESC LIMIT 20`).all(),
    retryFailed: () => q("UPDATE outbox SET status='pending', attempts=0, next_at=? WHERE status='failed'").run(Date.now()),
    addSession: (token, expires, remember = false) => q('INSERT INTO sessions (token, expires_at, remember) VALUES (?,?,?)').run(token, expires, remember ? 1 : 0),
    session: (token) => q('SELECT * FROM sessions WHERE token=? AND expires_at>?').get(token, Date.now()),
    renewSession: (token, expires) => q('UPDATE sessions SET expires_at=? WHERE token=?').run(expires, token),
    dropSession: (token) => q('DELETE FROM sessions WHERE token=?').run(token),
    cleanup() {
      q('DELETE FROM sessions WHERE expires_at<=?').run(Date.now());
      q("DELETE FROM outbox WHERE status='sent' AND created_at<?").run(Date.now() - 30 * 86400e3);
    },
    close: () => db.close(),
  };
  return store;
}
