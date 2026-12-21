import { randomBytes } from 'node:crypto';
import { createAccountSync } from './sepay-api.js';

/** Quản lý các tài khoản SePay: mỗi tài khoản có đường dẫn webhook, khóa xác thực và API Token riêng. */
export function createSources({ store, ...options }) {
  const running = new Map(); // id -> { sync, webhook }
  let started = false;
  let queue = Promise.resolve();
  const exclusive = (fn) => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };
  const launch = (row, webhook = { lastOk: null, lastError: null }) => {
    const sync = createAccountSync({ ...options, store, sourceId: row.id, token: row.api_token });
    running.set(row.id, { sync, webhook });
    if (started) sync.start();
  };
  const check = (f) => {
    if (!f.name) throw new Error('Hãy đặt tên cho tài khoản SePay.');
    for (const v of [f.webhook_secret, f.api_key, f.api_token]) if (/\s/.test(v)) throw new Error('Khóa và token không được chứa khoảng trắng.');
  };

  for (const row of store.sources()) launch(row);
  const list = () => store.sources().map(({ webhook_secret: secret, api_key: key, api_token: token, ...s }) => ({
    ...s, auth: secret ? 'hmac' : key ? 'apikey' : '', has_token: !!token, webhook: running.get(s.id).webhook, sync: running.get(s.id).sync.state,
  }));
  return {
    list,
    /** Tài khoản đầu tiên giữ đường dẫn cũ /webhook/sepay, có path trống. */
    byPath: (path) => {
      const row = store.sourceByPath(path);
      return row && { ...row, webhook: running.get(row.id).webhook };
    },
    add: (f) => exclusive(async () => {
      check(f);
      const row = store.addSource({ ...f, path: randomBytes(12).toString('hex') });
      launch(row);
      return row.id;
    }),
    update: (id, f) => exclusive(async () => {
      const old = running.get(id);
      if (!old) throw new Error('Không tìm thấy tài khoản SePay.');
      check(f);
      const before = store.source(id);
      store.updateSource(id, f);
      if (before.api_token === f.api_token) return;
      await old.sync.stop();
      if (!f.api_token) store.replaceLinked(id, []);
      launch(store.source(id), old.webhook);
      if (f.api_token) await running.get(id).sync.sync();
    }),
    remove: (id) => exclusive(async () => {
      await running.get(id)?.sync.stop();
      running.delete(id);
      store.deleteSource(id);
    }),
    syncAll: () => Promise.all([...running.values()].map((r) => r.sync.sync())),
    syncState() {
      const enabled = list().filter((s) => s.has_token);
      return {
        enabled: enabled.length > 0, at: Math.max(0, ...enabled.map((s) => s.sync.at || 0)) || null,
        error: enabled.filter((s) => s.sync.error).map((s) => `${s.name}: ${s.sync.error}`).join(' '),
      };
    },
    start() { started = true; for (const r of running.values()) r.sync.start(); },
    stop: () => exclusive(() => Promise.all([...running.values()].map((r) => r.sync.stop()))),
  };
}
