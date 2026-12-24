/** Báo giao dịch sang bot kế toán cùng máy, vì Telegram không chuyển tin của bot này cho bot khác. */
const GIVE_UP_MS = 24 * 3600e3;
const GIVE_UP_TEST_MS = 60e3;

export function createLedger({ store, urls = [], secret = '', timeout = 60000, log = console }) {
  const stop = new AbortController();
  const draining = new Map();
  let timer;

  async function deliver(job) {
    try {
      const res = await fetch(job.url, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` }, body: job.payload,
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]),
      });
      const { result } = await res.json();
      // Dữ liệu bị từ chối thì gửi lại cũng vậy
      if (res.status === 400) { log.error(`[ledger] bị từ chối: ${job.payload}`); return store.finishLedgerJob(job.id, 'failed', String(result)); }
      if (!res.ok) throw new Error(`HTTP ${res.status} ${result}`);
      store.finishLedgerJob(job.id, 'done', result);
      if (result !== 'off') log.log(`[ledger] ${job.payload.slice(0, 120)} -> ${result}`);
    } catch (e) {
      if (stop.signal.aborted) return;
      const reason = e.cause?.code || e.message;
      if (Date.now() - job.created_at > (JSON.parse(job.payload).test ? GIVE_UP_TEST_MS : GIVE_UP_MS)) {
        log.error(`[ledger] quá hạn, không gửi lại nữa: ${job.payload} (${reason})`);
        return store.finishLedgerJob(job.id, 'failed', reason);
      }
      if (!job.attempts) log.error(`[ledger] ${job.url} lỗi, sẽ gửi lại: ${reason}`);
      store.retryLedgerJob(job.id, reason, Date.now() + Math.min(3000 * 2 ** job.attempts, 300e3));
    }
  }

  async function drainUrl(url) {
    for (let job; !stop.signal.aborted && (job = store.nextLedgerJob(url, Date.now()));) await deliver(job);
  }
  /** Mỗi bot kế toán một hàng riêng, bot này đứng thì không làm chậm bot kia. */
  const drain = () => Promise.all(urls.map((url) => {
    if (!draining.has(url)) {
      draining.set(url, drainUrl(url).catch((e) => log.error('[ledger] hàng đợi lỗi:', e.message)).finally(() => draining.delete(url)));
    }
    return draining.get(url);
  }));

  return {
    drain,
    /** Việc cần báo cho một tin vừa gửi xong. Tin thử có test: true và ref "test", bot kế toán không bao giờ ghi sổ. */
    jobs: (m, sent) => (m.tx_ref && m.tx_amount && sent?.message_id && sent.from ? urls.map((url) => ({
      url,
      payload: {
        chat_id: String(sent.chat?.id ?? m.target), message_id: sent.message_id, direction: m.tx_amount > 0 ? 'in' : 'out', amount: Math.abs(m.tx_amount),
        ref: m.tx_ref, ...(m.tx_ref === 'test' && { test: true }), from: { id: sent.from.id, is_bot: true, first_name: sent.from.first_name, username: sent.from.username },
      },
    })) : []),
    start() { if (urls.length) timer = setInterval(drain, 1000); },
    async stop() { clearInterval(timer); stop.abort(); await Promise.all(draining.values()); },
  };
}
