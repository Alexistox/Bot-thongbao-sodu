import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const digest = (s) => createHash('sha256').update(String(s)).digest();
export const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

/** Trả về null nếu hợp lệ, ngược lại là lý do từ chối. */
export function checkAuth(headers, rawBody, config, now = Date.now()) {
  if (config.webhookSecret) {
    const ts = headers['x-sepay-timestamp'];
    const sig = headers['x-sepay-signature'];
    if (!ts || !sig) return 'Thiếu header chữ ký HMAC';
    if (!/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > config.maxSkew) return 'Timestamp chữ ký quá hạn';
    const expected = 'sha256=' + createHmac('sha256', config.webhookSecret).update(ts + '.').update(rawBody).digest('hex');
    return safeEqual(expected, sig) ? null : 'Chữ ký HMAC không đúng';
  }
  if (config.apiKey) return safeEqual('Apikey ' + config.apiKey, headers.authorization || '') ? null : 'API Key không đúng';
  return 'Máy chủ chưa cấu hình xác thực';
}

export function parsePayload(rawBody, contentType = '') {
  const text = rawBody.toString('utf8');
  let p;
  if (contentType.startsWith('application/x-www-form-urlencoded')) p = Object.fromEntries(new URLSearchParams(text));
  else {
    try { p = JSON.parse(text); } catch { throw new Error('Body không phải JSON hợp lệ'); }
  }
  if (!p || typeof p !== 'object') throw new Error('Body không hợp lệ');
  const int = (name, v) => {
    const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
    if (v === null || !Number.isSafeInteger(n)) throw new Error(`Trường ${name} không hợp lệ`);
    return n;
  };
  const str = (v) => (v == null ? '' : String(v));
  const tx = {
    id: int('id', p.id),
    gateway: str(p.gateway),
    date: str(p.transactionDate),
    account: str(p.accountNumber),
    sub_account: str(p.subAccount),
    code: str(p.code),
    content: str(p.content),
    type: str(p.transferType),
    description: str(p.description),
    amount: int('transferAmount', p.transferAmount),
    balance: int('accumulated', p.accumulated || 0),
    reference: str(p.referenceCode),
    raw: text,
  };
  if (tx.id < 0) throw new Error('Trường id không hợp lệ');
  if (tx.amount < 0) throw new Error('Trường transferAmount không hợp lệ');
  if (!['in', 'out'].includes(tx.type)) throw new Error('Trường transferType không hợp lệ');
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(tx.date)) throw new Error('Trường transactionDate không hợp lệ');
  if (!tx.account) throw new Error('Thiếu accountNumber');
  return tx;
}
