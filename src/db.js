import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Mã giao dịch chỉ chắc chắn không trùng trong cùng một tài khoản SePay.
const TRANSACTIONS = `CREATE TABLE IF NOT EXISTS transactions (
  source_id INTEGER NOT NULL DEFAULT 1, id INTEGER NOT NULL,
  gateway TEXT NOT NULL, date TEXT NOT NULL, account TEXT NOT NULL, sub_account TEXT NOT NULL,
  code TEXT NOT NULL, content TEXT NOT NULL, type TEXT NOT NULL, description TEXT NOT NULL,
  amount INTEGER NOT NULL, balance INTEGER NOT NULL, reference TEXT NOT NULL,
  raw TEXT NOT NULL, received_at INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  original TEXT NOT NULL DEFAULT '', edited_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source_id, id)
);
CREATE INDEX IF NOT EXISTS tx_date ON transactions(date DESC, id DESC);
CREATE INDEX IF NOT EXISTS tx_account ON transactions(account, date DESC, id DESC);`;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
${TRANSACTIONS}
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
CREATE TABLE IF NOT EXISTS ledger_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL,
  error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_due ON ledger_jobs(status, url, next_at);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bank_accounts (
  number TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', bank TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS bots (
  id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL, username TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
  webhook_secret TEXT NOT NULL DEFAULT '', api_key TEXT NOT NULL DEFAULT '', api_token TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
  accounts TEXT NOT NULL, direction TEXT NOT NULL, show_balance INTEGER NOT NULL, created_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL, auth TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL,
  accounts TEXT NOT NULL, direction TEXT NOT NULL, show_balance INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, hook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL,
  error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(status, hook_id, next_at);
CREATE TABLE IF NOT EXISTS linked_accounts (
  number TEXT PRIMARY KEY, holder TEXT NOT NULL, label TEXT NOT NULL, bank TEXT NOT NULL, bank_full TEXT NOT NULL,
  balance INTEGER NOT NULL, last_transaction TEXT NOT NULL, active INTEGER NOT NULL, synced_at INTEGER NOT NULL
);
`;

// Cột thêm sau phiên bản đầu, bổ sung vào cơ sở dữ liệu đã có.
const ADDED_COLUMNS = [
  ['transactions', 'seq', 'INTEGER NOT NULL DEFAULT 0'], // số thứ tự nhận, làm id trong API và webhook vì mã SePay có thể trùng giữa hai tài khoản SePay
  ['transactions', 'original', "TEXT NOT NULL DEFAULT ''"], // JSON số liệu SePay gửi, chỉ có khi giao dịch đã bị sửa trên web
  ['transactions', 'edited_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['chats', 'name', "TEXT NOT NULL DEFAULT ''"], // tên tự đặt, trống thì dùng tên trên Telegram
  ['chats', 'template', "TEXT NOT NULL DEFAULT ''"], // trống là mẫu mặc định
  ['chats', 'bot_id', 'INTEGER NOT NULL DEFAULT 1'],
  ['chats', 'chat_id', "TEXT NOT NULL DEFAULT ''"],
  ['outbox', 'tx_ref', "TEXT NOT NULL DEFAULT ''"], // "nguồn:mã giao dịch", hoặc "test" với tin thử
  ['outbox', 'tx_amount', 'INTEGER NOT NULL DEFAULT 0'], // âm là tiền ra
  ['linked_accounts', 'source_id', 'INTEGER NOT NULL DEFAULT 1'],
  ['linked_accounts', 'bank_bin', "TEXT NOT NULL DEFAULT ''"],
  ['linked_accounts', 'bank_code', "TEXT NOT NULL DEFAULT ''"],
  ['sessions', 'remember', 'INTEGER NOT NULL DEFAULT 0'],
];
/** Một chat Telegram có thể dùng nhiều bot, nên chats.id gồm cả bot lẫn ID chat. */
export const chatKey = (botId, chatId) => `${botId}:${chatId}`;
export const ACCOUNT_PATTERN = /^[\w.-]{1,40}$/;

export const EDITABLE = ['type', 'amount', 'balance', 'date', 'content', 'code', 'reference'];
const MAX_PENDING_CHATS = 100;

export const accountList = (s) => s.split(/[\s,;]+/).filter(Boolean);

export function matches(chat, tx) {
  if (chat.direction !== 'both' && chat.direction !== tx.type) return false;
  if (tx.amount < chat.min_amount) return false;
  const accounts = accountList(chat.accounts);
  if (accounts.length && !accounts.includes(tx.account) && !accounts.includes(tx.sub_account)) return false;
  return !chat.keyword || `${tx.content} ${tx.description}`.toLowerCase().includes(chat.keyword.toLowerCase());
}

/** seed: bot và tài khoản SePay đầu tiên lấy từ .env, chỉ dùng khi cơ sở dữ liệu chưa có phần này. */
export function openStore(path, seed = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  for (const [table, column, type] of ADDED_COLUMNS) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  // Bản cũ chỉ có một bot và dùng thẳng ID chat làm khóa. outbox đổi theo nhờ ON UPDATE CASCADE.
  db.exec("UPDATE chats SET chat_id=id, id=bot_id||':'||id WHERE chat_id=''");
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version < 2) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (version < 1 && seed.botToken) db.prepare('INSERT INTO bots (token, created_at) VALUES (?,?)').run(seed.botToken, Date.now());
      if (seed.webhookSecret || seed.apiKey || seed.apiToken) {
        db.prepare("INSERT INTO sources (name, path, webhook_secret, api_key, api_token, created_at) VALUES ('SePay chính','',?,?,?,?)")
          .run(seed.webhookSecret || '', seed.apiKey || '', seed.apiToken || '', Date.now());
      }
      if (!db.prepare('PRAGMA table_info(transactions)').all().some((c) => c.name === 'source_id')) {
        const columns = 'id, gateway, date, account, sub_account, code, content, type, description, amount, balance, reference, raw, received_at';
        db.exec(`ALTER TABLE transactions RENAME TO transactions_old; DROP INDEX IF EXISTS tx_date; DROP INDEX IF EXISTS tx_account; ${TRANSACTIONS}
          INSERT INTO transactions (source_id, ${columns}) SELECT 1, ${columns} FROM transactions_old; DROP TABLE transactions_old;`);
      }
      db.exec('PRAGMA user_version=2; COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  db.exec(`CREATE INDEX IF NOT EXISTS tx_seq ON transactions(seq);
    UPDATE transactions SET seq = n.seq FROM (SELECT source_id, id, (SELECT MAX(seq) FROM transactions) + ROW_NUMBER() OVER (ORDER BY received_at, id) AS seq
      FROM transactions WHERE seq=0) n WHERE transactions.source_id=n.source_id AND transactions.id=n.id`);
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

  /** Phần giao dịch mà một khóa API được thấy. Phải cùng quy tắc với matches(). */
  const sharedWhere = (access, { only, account, from, to, since, reference, amountIn, amountOut } = {}) => {
    const c = ['1=1'], a = [], allowed = accountList(access.accounts);
    const add = (sql, ...v) => { c.push(sql); a.push(...v); };
    if (allowed.length) {
      const marks = allowed.map(() => '?').join(',');
      add(`(account IN (${marks}) OR sub_account IN (${marks}))`, ...allowed, ...allowed);
    }
    if (access.direction !== 'both') add('type = ?', access.direction);
    if (only != null) add('seq = ?', only);
    if (account) add('account = ?', account);
    if (from) add('date >= ?', from);
    if (to) add('date <= ?', to);
    if (since != null) add('seq >= ?', since);
    if (reference) add('reference = ?', reference);
    if (amountIn != null) add("type = 'in' AND amount = ?", amountIn);
    if (amountOut != null) add("type = 'out' AND amount = ?", amountOut);
    return [c.join(' AND '), a];
  };

  const store = {
    db,
    /** t: giao dịch của tin này. test: bot kế toán chỉ trả lời, không ghi sổ. */
    enqueue(chatId, text, t = null, test = false) {
      const now = Date.now();
      q('INSERT INTO outbox (chat_id, text, next_at, created_at, tx_ref, tx_amount) VALUES (?, ?, ?, ?, ?, ?)')
        .run(chatId, text, now, now, t ? (test ? 'test' : `${t.source_id ?? 1}:${t.id}`) : '', t ? (t.type === 'in' ? t.amount : -t.amount) : 0);
    },
    /** Lưu giao dịch và xếp hàng tin nhắn trong cùng một transaction. Trả về false nếu trùng id. */
    saveTransaction(t, render) {
      return tx(() => {
        const r = q(`INSERT OR IGNORE INTO transactions
          (source_id, id, gateway, date, account, sub_account, code, content, type, description, amount, balance, reference, raw, received_at, seq)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(seq),0)+1 FROM transactions))`).run(t.source_id ?? 1, t.id, t.gateway, t.date, t.account, t.sub_account, t.code, t.content,
          t.type, t.description, t.amount, t.balance, t.reference, t.raw, Date.now());
        if (!r.changes) return false;
        for (const chat of store.approvedChats()) if (matches(chat, t)) store.enqueue(chat.id, render(t, chat), t);
        const { seq } = q('SELECT seq FROM transactions WHERE source_id=? AND id=?').get(t.source_id ?? 1, t.id), now = Date.now();
        for (const h of store.webhooks()) if (h.active && matches(h, t)) q('INSERT INTO deliveries (hook_id, seq, next_at, created_at) VALUES (?,?,?,?)').run(h.id, seq, now, now);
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
    replaceLinked(sourceId, list) {
      tx(() => {
        q('DELETE FROM linked_accounts WHERE source_id=?').run(sourceId);
        for (const a of list) {
          q(`INSERT OR REPLACE INTO linked_accounts (number, holder, label, bank, bank_full, balance, last_transaction, active, synced_at, source_id, bank_bin, bank_code)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(a.number, a.holder, a.label, a.bank, a.bank_full, a.balance, a.last_transaction, a.active, Date.now(), sourceId, a.bank_bin || '', a.bank_code || '');
        }
      });
    },
    /** Mọi tài khoản đã khai báo hoặc từng có giao dịch, kể cả tài khoản ảo. */
    accountDirectory: () => q(`SELECT n.number, MAX(n.virtual) AS virtual, MAX(n.used) AS used, COALESCE(b.name,'') AS custom_name,
        COALESCE(NULLIF(b.name,''), l.holder, '') AS name, COALESCE(NULLIF(b.bank,''), l.bank, MAX(n.gateway), '') AS bank,
        l.number IS NOT NULL AS linked, l.holder, l.label, l.bank_full, l.bank_bin, l.bank_code, l.balance, l.last_transaction, l.active, l.synced_at,
        (SELECT name FROM sources s WHERE s.id=l.source_id) AS source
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
    registerChat(botId, chatId, title, kind) {
      const id = chatKey(botId, chatId);
      const existing = store.chat(id);
      if (existing) {
        if (existing.title !== title) q('UPDATE chats SET title=? WHERE id=?').run(title, id);
        return store.chat(id);
      }
      if (q('SELECT COUNT(*) AS n FROM chats WHERE approved=0').get().n >= MAX_PENDING_CHATS) return null;
      q('INSERT INTO chats (id, bot_id, chat_id, title, kind, created_at) VALUES (?,?,?,?,?,?)').run(id, botId, String(chatId), title, kind, Date.now());
      return store.chat(id);
    },
    updateChat(id, c) {
      q('UPDATE chats SET approved=?, direction=?, accounts=?, keyword=?, min_amount=?, show_balance=?, name=?, template=? WHERE id=?')
        .run(c.approved ? 1 : 0, c.direction, c.accounts, c.keyword, c.min_amount, c.show_balance ? 1 : 0, c.name || '', c.template || '', String(id));
    },
    /** Trỏ cài đặt của một chat sang bot hoặc chat Telegram khác. Tin chưa gửi của chat cũ bị bỏ. */
    moveChat(from, botId, chatId, title, kind) {
      tx(() => {
        q('DELETE FROM outbox WHERE chat_id=?').run(String(from));
        q('UPDATE chats SET id=?, bot_id=?, chat_id=?, title=?, kind=? WHERE id=?').run(chatKey(botId, chatId), botId, String(chatId), title, kind, from);
      });
    },
    blockChat: (id) => q('UPDATE chats SET approved=0 WHERE id=?').run(String(id)),
    deleteChat: (id) => q('DELETE FROM chats WHERE id=?').run(String(id)),
    migrateChat(botId, oldId, newId) {
      const from = chatKey(botId, oldId), to = chatKey(botId, newId);
      tx(() => {
        if (store.chat(to)) q('DELETE FROM chats WHERE id=?').run(to);
        q('UPDATE chats SET id=?, chat_id=? WHERE id=?').run(to, String(newId), from);
      });
    },
    due: (botId, now, limit = 20) => q(`SELECT o.*, c.chat_id AS target FROM outbox o JOIN chats c ON c.id=o.chat_id
      WHERE c.bot_id=? AND o.status='pending' AND o.next_at<=? ORDER BY o.id LIMIT ?`).all(botId, now, limit),
    sources: () => q('SELECT * FROM sources ORDER BY id').all(),
    source: (id) => q('SELECT * FROM sources WHERE id=?').get(id),
    sourceByPath: (p) => q('SELECT * FROM sources WHERE path=?').get(p),
    addSource(f) {
      const r = q('INSERT INTO sources (name, path, webhook_secret, api_key, api_token, created_at) VALUES (?,?,?,?,?,?)')
        .run(f.name, f.path, f.webhook_secret, f.api_key, f.api_token, Date.now());
      return store.source(Number(r.lastInsertRowid));
    },
    updateSource: (id, f) => q('UPDATE sources SET name=?, webhook_secret=?, api_key=?, api_token=? WHERE id=?').run(f.name, f.webhook_secret, f.api_key, f.api_token, id),
    /** Giao dịch đã nhận được giữ lại. */
    deleteSource(id) {
      tx(() => {
        q('DELETE FROM linked_accounts WHERE source_id=?').run(id);
        q('DELETE FROM sources WHERE id=?').run(id);
      });
    },
    bots: () => q('SELECT b.*, (SELECT COUNT(*) FROM chats c WHERE c.bot_id=b.id) AS chats FROM bots b ORDER BY id').all(),
    bot: (id) => q('SELECT * FROM bots WHERE id=?').get(id),
    addBot(token, username) {
      const r = q('INSERT INTO bots (token, username, created_at) VALUES (?,?,?)').run(token, username, Date.now());
      return store.bot(Number(r.lastInsertRowid));
    },
    setBotToken: (id, token, username) => q('UPDATE bots SET token=?, username=? WHERE id=?').run(token, username, id),
    setBotUsername: (id, username) => q('UPDATE bots SET username=? WHERE id=?').run(username, id),
    deleteBot(id) {
      tx(() => {
        q('DELETE FROM chats WHERE bot_id=?').run(id);
        q('DELETE FROM bots WHERE id=?').run(id);
      });
    },
    /** Đánh dấu đã gửi và xếp hàng báo sang bot kế toán trong cùng một transaction. */
    markSent(id, jobs = []) {
      tx(() => {
        q("UPDATE outbox SET status='sent', error='' WHERE id=?").run(id);
        store.addLedgerJobs(jobs);
      });
    },
    addLedgerJobs(jobs) {
      const now = Date.now();
      for (const j of jobs) {
        q('INSERT INTO ledger_jobs (url, payload, next_at, created_at) VALUES (?,?,?,?)').run(j.url, JSON.stringify(j.payload), now, now);
      }
    },
    nextLedgerJob: (url, now) => q("SELECT * FROM ledger_jobs WHERE url=? AND status='pending' AND next_at<=? ORDER BY id LIMIT 1").get(url, now),
    finishLedgerJob: (id, status, error = '') => q('UPDATE ledger_jobs SET status=?, attempts=attempts+1, error=? WHERE id=?').run(status, error, id),
    retryLedgerJob: (id, error, nextAt) => q('UPDATE ledger_jobs SET attempts=attempts+1, error=?, next_at=? WHERE id=?').run(error, nextAt, id),
    markFailed: (id, error) => q("UPDATE outbox SET status='failed', attempts=attempts+1, error=? WHERE id=?").run(error, id),
    markRetry: (id, error, nextAt) => q('UPDATE outbox SET attempts=attempts+1, error=?, next_at=? WHERE id=?').run(error, nextAt, id),
    outboxProblems: () => q(`SELECT o.*, COALESCE(NULLIF(c.name,''), c.title) AS title FROM outbox o JOIN chats c ON c.id=o.chat_id
      WHERE o.status='failed' OR (o.status='pending' AND o.attempts>0) ORDER BY o.id DESC LIMIT 20`).all(),
    retryFailed: () => q("UPDATE outbox SET status='pending', attempts=0, next_at=? WHERE status='failed'").run(Date.now()),
    addSession: (token, expires, remember = false) => q('INSERT INTO sessions (token, expires_at, remember) VALUES (?,?,?)').run(token, expires, remember ? 1 : 0),
    session: (token) => q('SELECT * FROM sessions WHERE token=? AND expires_at>?').get(token, Date.now()),
    renewSession: (token, expires) => q('UPDATE sessions SET expires_at=? WHERE token=?').run(expires, token),
    dropSession: (token) => q('DELETE FROM sessions WHERE token=?').run(token),
    apiTokens: () => q('SELECT * FROM api_tokens ORDER BY id').all(),
    apiToken: (id) => q('SELECT * FROM api_tokens WHERE id=?').get(id),
    apiTokenByHash: (h) => q('SELECT * FROM api_tokens WHERE token_hash=?').get(h),
    addApiToken: (f) => Number(q('INSERT INTO api_tokens (name, token_hash, hint, accounts, direction, show_balance, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(f.name, f.token_hash, f.hint, f.accounts, f.direction, f.show_balance, Date.now()).lastInsertRowid),
    updateApiToken: (id, f) => q('UPDATE api_tokens SET name=?, accounts=?, direction=?, show_balance=? WHERE id=?').run(f.name, f.accounts, f.direction, f.show_balance, id),
    touchApiToken: (id, at) => q('UPDATE api_tokens SET last_used_at=? WHERE id=?').run(at, id),
    deleteApiToken: (id) => q('DELETE FROM api_tokens WHERE id=?').run(id),
    sharedTransactions(access, filter, limit) {
      const [w, a] = sharedWhere(access, filter);
      return q(`SELECT * FROM transactions WHERE ${w} ORDER BY seq DESC LIMIT ?`).all(...a, limit);
    },
    sharedCount(access, filter) {
      const [w, a] = sharedWhere(access, filter);
      return q(`SELECT COUNT(*) AS n FROM transactions WHERE ${w}`).get(...a).n;
    },
    /** Sửa số liệu của một giao dịch. Bản gốc giữ từ lần sửa đầu; sửa về đúng bản gốc thì thôi đánh dấu. */
    editTransaction(seq, values) {
      return tx(() => {
        const t = store.transactionBySeq(seq);
        if (!t) return false;
        const next = Object.fromEntries(EDITABLE.map((k) => [k, values[k] ?? t[k]]));
        if (EDITABLE.every((k) => next[k] === t[k])) return true;
        const original = t.original ? JSON.parse(t.original) : Object.fromEntries(EDITABLE.map((k) => [k, t[k]]));
        const same = EDITABLE.every((k) => next[k] === original[k]);
        q(`UPDATE transactions SET ${EDITABLE.map((k) => k + '=?').join(', ')}, original=?, edited_at=? WHERE seq=?`)
          .run(...EDITABLE.map((k) => next[k]), same ? '' : JSON.stringify(original), same ? 0 : Date.now(), seq);
        return true;
      });
    },
    transactionBySeq: (seq) => q('SELECT * FROM transactions WHERE seq=?').get(seq),
    webhooks: () => q('SELECT * FROM webhooks ORDER BY id').all(),
    webhook: (id) => q('SELECT * FROM webhooks WHERE id=?').get(id),
    addWebhook: (f) => Number(q('INSERT INTO webhooks (name, url, auth, secret, active, accounts, direction, show_balance, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(f.name, f.url, f.auth, f.secret, f.active, f.accounts, f.direction, f.show_balance, Date.now()).lastInsertRowid),
    updateWebhook(id, f) {
      tx(() => {
        q('UPDATE webhooks SET name=?, url=?, auth=?, secret=?, active=?, accounts=?, direction=?, show_balance=? WHERE id=?')
          .run(f.name, f.url, f.auth, f.secret, f.active, f.accounts, f.direction, f.show_balance, id);
        if (!f.active) q("UPDATE deliveries SET status='failed', error='Webhook đã tắt' WHERE hook_id=? AND status='pending'").run(id);
      });
    },
    deleteWebhook: (id) => q('DELETE FROM webhooks WHERE id=?').run(id),
    dueWebhooks: (now) => q("SELECT DISTINCT hook_id FROM deliveries WHERE status='pending' AND next_at<=?").all(now),
    nextDelivery: (hookId, now) => q("SELECT * FROM deliveries WHERE hook_id=? AND status='pending' AND next_at<=? ORDER BY id LIMIT 1").get(hookId, now),
    finishDelivery: (id, status, error = '') => q('UPDATE deliveries SET status=?, attempts=attempts+1, error=? WHERE id=?').run(status, error, id),
    retryDelivery: (id, error, nextAt) => q("UPDATE deliveries SET attempts=attempts+1, error=?, next_at=? WHERE id=? AND status='pending'").run(error, nextAt, id),
    deliveries: () => q(`SELECT d.*, w.name AS hook, t.type, t.amount, t.account FROM deliveries d JOIN webhooks w ON w.id=d.hook_id
      JOIN transactions t ON t.seq=d.seq ORDER BY d.id DESC LIMIT 30`).all(),
    stoppedDeliveries: () => q("SELECT COUNT(*) AS n FROM deliveries d JOIN webhooks w ON w.id=d.hook_id WHERE d.status='failed' AND w.active=1").get().n,
    retryDeliveries: () => q(`UPDATE deliveries SET status='pending', attempts=0, next_at=? WHERE status='failed'
      AND hook_id IN (SELECT id FROM webhooks WHERE active=1)`).run(Date.now()),
    cleanup() {
      q("DELETE FROM deliveries WHERE status<>'pending' AND created_at<?").run(Date.now() - 30 * 86400e3);
      q('DELETE FROM sessions WHERE expires_at<=?').run(Date.now());
      q("DELETE FROM outbox WHERE status='sent' AND created_at<?").run(Date.now() - 30 * 86400e3);
      q("DELETE FROM ledger_jobs WHERE status<>'pending' AND created_at<?").run(Date.now() - 30 * 86400e3);
    },
    close: () => db.close(),
  };
  return store;
}
