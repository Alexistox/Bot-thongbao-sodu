import { createHash, randomBytes } from 'node:crypto';
import { accountList } from './db.js';

const MAX_ROWS = 5000;
const CALLS_PER_SECOND = 5;
const hash = (s) => createHash('sha256').update(s).digest('hex');
const decimal = (n) => `${n}.00`;

export const newApiToken = () => {
  const token = 'sodu_' + randomBytes(32).toString('base64url');
  return { token, token_hash: hash(token), hint: `sodu_…${token.slice(-4)}` };
};

/** Giao dịch theo định dạng API của SePay. Không được xem số dư thì số dư là 0, như khi ngân hàng không gửi số dư. */
const apiTransaction = (t, { show_balance: show }) => ({
  id: String(t.seq), bank_brand_name: t.gateway, account_number: t.account, transaction_date: t.date,
  amount_out: decimal(t.type === 'out' ? t.amount : 0), amount_in: decimal(t.type === 'in' ? t.amount : 0), accumulated: decimal(show ? t.balance : 0),
  transaction_content: t.content, reference_number: t.reference, code: t.code || null, sub_account: t.sub_account, bank_account_id: t.account,
});

/** Giao dịch theo định dạng webhook của SePay. description là nguyên văn tin của ngân hàng, có thể chứa số dư. */
export const webhookPayload = (t, { show_balance: show }) => ({
  id: t.seq, gateway: t.gateway, transactionDate: t.date, accountNumber: t.account, subAccount: t.sub_account, code: t.code || null,
  content: t.content, transferType: t.type, description: show ? t.description : '', transferAmount: t.amount,
  accumulated: show ? t.balance : 0, referenceCode: t.reference,
});

class ApiError extends Error {
  constructor(status, message, headers = {}) { super(message); this.status = status; this.headers = headers; }
}

const number = (p, name) => {
  const v = p.get(name);
  if (!v) return null;
  if (!/^\d{1,15}(\.0+)?$/.test(v)) throw new ApiError(400, `Tham số ${name} phải là số`);
  return Number(v);
};
const date = (p, name) => {
  const v = p.get(name);
  if (!v) return '';
  if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d:\d\d)?$/.test(v)) throw new ApiError(400, `Tham số ${name} phải có dạng yyyy-mm-dd hoặc yyyy-mm-dd hh:mm:ss`);
  return v.length === 10 && name.endsWith('_max') ? v + ' 23:59:59' : v;
};
const rows = (p, fallback) => Math.min(MAX_ROWS, number(p, 'limit') || fallback);

/** API chỉ đọc, cùng đường dẫn và định dạng với my.sepay.vn/userapi. Mỗi khóa chỉ thấy phần được cấp. */
export function createApi({ store, log = console }) {
  const calls = new Map(); // id khóa -> { n, reset }

  function authenticate(req) {
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1];
    const access = token && store.apiTokenByHash(hash(token));
    if (!access) throw new ApiError(401, 'API Token không đúng hoặc đã bị xóa', { 'www-authenticate': 'Bearer' });
    const now = Date.now();
    let c = calls.get(access.id);
    if (!c || c.reset <= now) calls.set(access.id, c = { n: 0, reset: now + 1000 });
    if (++c.n > CALLS_PER_SECOND) throw new ApiError(429, 'Gọi quá nhanh, hãy thử lại sau 1 giây', { 'retry-after': '1', 'x-sepay-userapi-retry-after': '1' });
    if (now - access.last_used_at > 60e3) store.touchApiToken(access.id, now);
    return access;
  }

  function bankAccounts(access) {
    const allowed = accountList(access.accounts);
    const recent = new Map(store.accounts().map((a) => [a.account, a]));
    return store.accountDirectory().filter((a) => !a.virtual && (!allowed.length || allowed.includes(a.number))).map((a) => {
      const seen = recent.get(a.number);
      return {
        id: a.number, account_holder_name: a.holder || a.name, account_number: a.number,
        accumulated: decimal(access.show_balance ? seen?.known?.balance ?? a.balance ?? 0 : 0),
        last_transaction: [seen?.last_date, a.last_transaction].filter(Boolean).sort().at(-1) || null,
        label: a.custom_name || a.label || '', active: a.linked && !a.active ? '0' : '1',
        bank_short_name: a.bank, bank_full_name: a.bank_full || a.bank, bank_bin: a.bank_bin || null, bank_code: a.bank_code || null,
      };
    });
  }

  function bankFilter(access, p) {
    const min = date(p, 'last_transaction_date_min'), max = date(p, 'last_transaction_date_max'), short = (p.get('short_name') || '').toLowerCase();
    return bankAccounts(access).filter((a) => (!short || a.bank_short_name.toLowerCase() === short)
      && (!min || (a.last_transaction || '') >= min) && (!max || (a.last_transaction && a.last_transaction <= max)));
  }

  const txFilter = (p) => ({
    account: p.get('account_number') || '', from: date(p, 'transaction_date_min'), to: date(p, 'transaction_date_max'), since: number(p, 'since_id'),
    reference: p.get('reference_number') || '', amountIn: number(p, 'amount_in'), amountOut: number(p, 'amount_out'),
  });

  function answer(path, p, access) {
    const [, group, action, id] = /^\/userapi\/(transactions|bankaccounts)\/(list|count|details)(?:\/([\w.-]{1,40}))?\/?$/.exec(path) || [];
    if (!group || (action === 'details') !== (id !== undefined)) throw new ApiError(404, 'Không có API này');
    if (group === 'transactions') {
      if (action === 'list') return { transactions: store.sharedTransactions(access, txFilter(p), rows(p, MAX_ROWS)).map((t) => apiTransaction(t, access)) };
      if (action === 'count') return { count_transactions: store.sharedCount(access, txFilter(p)) };
      const t = /^\d{1,15}$/.test(id) && store.sharedTransactions(access, { only: Number(id) }, 1)[0];
      if (!t) throw new ApiError(404, 'Không tìm thấy giao dịch');
      return { transaction: apiTransaction(t, access) };
    }
    if (action === 'list') return { bankaccounts: bankFilter(access, p).slice(0, rows(p, 100)) };
    if (action === 'count') return { count_bankaccounts: bankFilter(access, p).length };
    const found = bankAccounts(access).find((a) => a.id === id);
    if (!found) throw new ApiError(404, 'Không tìm thấy tài khoản');
    return { bankaccount: found };
  }

  return function handle(req, res, url) {
    let status = 200, headers = {}, body;
    try {
      const access = authenticate(req);
      if (req.method !== 'GET') throw new ApiError(405, 'API này chỉ nhận GET', { allow: 'GET' });
      body = { status, error: null, messages: { success: true }, ...answer(url.pathname, url.searchParams, access) };
    } catch (e) {
      if (!(e instanceof ApiError)) log.error('[api]', e);
      ({ status = 500, headers = {} } = e instanceof ApiError ? e : {});
      body = { status, error: status === 500 ? 'Có lỗi xảy ra trên máy chủ' : e.message, messages: { success: false } };
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  };
}
