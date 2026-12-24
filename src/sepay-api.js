const URL_LIST = 'https://my.sepay.vn/userapi/bankaccounts/list';
const EVERY_MS = 30 * 60e3;

/** Đồng bộ danh sách tài khoản đang liên kết (tên chủ, trạng thái, số dư) từ SePay. */
export function createAccountSync({ token, store, sourceId, url = URL_LIST, log = console }) {
  const state = { enabled: !!token, at: null, error: '' };
  let running = null, timer;

  async function load() {
    let res, data;
    try {
      res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000), redirect: 'error' });
      data = await res.json().catch(() => null);
    } catch (e) {
      throw new Error(`Không gọi được SePay (${e.cause?.code || e.name})`);
    }
    if (res.status === 401 || res.status === 403) throw new Error('SePay từ chối API Token. Kiểm tra token đã chép đủ và đang hoạt động trên SePay.');
    if (!res.ok || !Array.isArray(data?.bankaccounts)) throw new Error(`SePay trả lời không như mong đợi (HTTP ${res.status})`);
    return data.bankaccounts.filter((a) => a?.account_number).map((a) => ({
      number: String(a.account_number), holder: String(a.account_holder_name || ''), label: String(a.label || ''),
      bank: String(a.bank_short_name || ''), bank_full: String(a.bank_full_name || ''), bank_bin: String(a.bank_bin || ''), bank_code: String(a.bank_code || ''),
      balance: Math.round(Number(a.accumulated)) || 0, last_transaction: String(a.last_transaction || ''), active: String(a.active) === '1' ? 1 : 0,
    }));
  }

  const sync = () => {
    if (!token) return Promise.resolve();
    return (running ??= load().then((list) => {
      store.replaceLinked(sourceId, list);
      state.at = Date.now();
      state.error = '';
    }).catch((e) => {
      state.error = e.message;
      log.error('[sepay-api]', e.message);
    }).finally(() => { running = null; }));
  };
  return {
    state, sync,
    start() { if (token) { sync(); timer = setInterval(sync, EVERY_MS); } },
    async stop() { clearInterval(timer); await running; },
  };
}
