import { createHmac, randomBytes } from 'node:crypto';
import { webhookPayload } from './api.js';
import { matches } from './db.js';
import { vnTime } from './format.js';

// 7 lần đầu theo nhịp của SePay, sau đó thưa dần, tổng cộng khoảng 16 giờ.
const RETRY_MINUTES = [1, 1, 2, 3, 5, 8, 13, 30, 60, 120, 240, 480];
const MAX_REPLY = 65536;

export const newWebhookSecret = () => 'whsec_' + randomBytes(24).toString('base64url');

/** Trả về lý do nếu địa chỉ không dùng được. Chặn gửi về chính website này vì giao dịch sẽ chạy vòng mãi. */
export function webhookUrlProblem(value, { publicUrl, port }) {
  let url;
  try { url = new URL(value); } catch { return 'URL webhook không hợp lệ. Ví dụ: https://ten-mien.com/webhook'; }
  if (!['http:', 'https:'].includes(url.protocol)) return 'URL webhook phải bắt đầu bằng https:// hoặc http://';
  if (url.username || url.password) return 'URL webhook không được chứa tên đăng nhập và mật khẩu.';
  if (value.length > 500) return 'URL webhook quá dài.';
  if (url.hostname === new URL(publicUrl).hostname || (/^(localhost|127\.[\d.]+|\[::1\]|0\.0\.0\.0)$/.test(url.hostname) && Number(url.port) === port)) return 'Không gửi webhook về chính website này được.';
  return null;
}

/** Gửi giao dịch tới các địa chỉ đã khai báo, cùng định dạng và cách ký với webhook của SePay. */
export function createWebhooks({ store, timeout = 20000, log = console }) {
  const stop = new AbortController();
  const draining = new Map();
  let timer;

  async function readReply(res) {
    const parts = [];
    let size = 0;
    for await (const p of res.body || []) {
      if ((size += p.length) > MAX_REPLY) break;
      parts.push(p);
    }
    return Buffer.concat(parts).toString();
  }

  /** Trả về null nếu bên nhận đã nhận, ngược lại là lý do. */
  async function post(hook, payload) {
    const body = JSON.stringify(payload);
    const headers = { 'content-type': 'application/json', 'user-agent': 'Bot-thongbao-sodu' };
    if (hook.auth === 'hmac') {
      const ts = String(Math.floor(Date.now() / 1000));
      headers['x-sepay-timestamp'] = ts;
      headers['x-sepay-signature'] = 'sha256=' + createHmac('sha256', hook.secret).update(`${ts}.${body}`).digest('hex');
    } else if (hook.auth === 'apikey') headers.authorization = `Apikey ${hook.secret}`;
    try {
      const res = await fetch(hook.url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]) });
      if (res.status >= 300 && res.status < 400) { await res.body?.cancel(); return `HTTP ${res.status}: địa chỉ này chuyển hướng sang nơi khác, hãy điền địa chỉ cuối cùng`; }
      const text = await readReply(res);
      if (!res.ok) return `HTTP ${res.status}`;
      let reply;
      try { reply = JSON.parse(text); } catch { /* bên nhận không bắt buộc trả JSON */ }
      return reply?.success === false ? `HTTP ${res.status} nhưng bên nhận trả lời success: false` : null;
    } catch (e) {
      return e.name === 'TimeoutError' ? `Không trả lời trong ${timeout / 1000} giây` : `Không kết nối được (${e.cause?.code || e.name})`;
    }
  }

  async function drainHook(id) {
    for (let job; !stop.signal.aborted && (job = store.nextDelivery(id, Date.now()));) {
      // Đọc cài đặt và giao dịch lúc gửi, để quyền vừa thu hẹp có hiệu lực cả với tin đang chờ gửi lại.
      const hook = store.webhook(id), t = store.transactionBySeq(job.seq);
      if (!hook?.active) return;
      if (!t || !matches(hook, t)) { store.finishDelivery(job.id, 'skipped', 'Webhook không còn được nhận giao dịch này'); continue; }
      const problem = await post(hook, webhookPayload(t, hook));
      if (stop.signal.aborted) return;
      if (!problem) store.finishDelivery(job.id, 'done');
      else if (job.attempts >= RETRY_MINUTES.length) {
        log.error(`[webhook] ${hook.name}: dừng gửi giao dịch ${job.seq}: ${problem}`);
        store.finishDelivery(job.id, 'failed', problem);
      } else store.retryDelivery(job.id, problem, Date.now() + RETRY_MINUTES[job.attempts] * 60e3);
    }
  }
  /** Mỗi webhook một hàng riêng, nơi này đứng thì không làm chậm nơi kia. */
  const drain = () => Promise.all(store.dueWebhooks(Date.now()).map(({ hook_id: id }) => {
    if (!draining.has(id)) {
      draining.set(id, drainHook(id).catch((e) => log.error('[webhook] hàng đợi lỗi:', e.message)).finally(() => draining.delete(id)));
    }
    return draining.get(id);
  }));

  return {
    drain,
    /** Gửi thử dùng id 0 như SePay, để bên nhận phân biệt với giao dịch thật. */
    test: (hook, account) => post(hook, webhookPayload({
      seq: 0, gateway: account?.bank || 'Vietcombank', date: vnTime(), account: account?.number || '0071000888888', sub_account: '', code: '',
      content: 'GIAO DICH THU', type: hook.direction === 'out' ? 'out' : 'in', description: 'Gửi thử', amount: 2000, balance: 0, reference: 'TEST',
    }, hook)),
    start() { timer = setInterval(drain, 1000); },
    async stop() { clearInterval(timer); stop.abort(); await Promise.all(draining.values()); },
  };
}
