import { createBot } from './telegram.js';

const TOKEN = /^\d{5,20}:[\w-]{30,60}$/;
export const telegramId = (token) => token.split(':')[0];

/** Quản lý các bot đã khai báo: chạy, thêm, đổi token, xóa khi ứng dụng đang hoạt động. */
export function createBots({ store, tokenPattern = TOKEN, ...options }) {
  const running = new Map();
  let started = false;
  // Các thao tác đổi bot chạy lần lượt để hai yêu cầu cùng lúc không tạo ra hai tiến trình nhận tin cho một bot.
  let queue = Promise.resolve();
  const exclusive = (fn) => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };

  const launch = (row) => {
    const bot = createBot({ ...options, store, botId: row.id, token: row.token, username: row.username });
    running.set(row.id, bot);
    if (started) bot.start();
  };

  async function verify(token, ownId) {
    if (!tokenPattern.test(token)) throw new Error('Token không đúng dạng. Token của @BotFather có dạng 123456789:AAE...');
    if (store.bots().some((b) => b.id !== ownId && telegramId(b.token) === telegramId(token))) throw new Error('Bot này đã có trong danh sách.');
    const probe = createBot({ ...options, store, botId: 0, token });
    try {
      const me = await probe.call('getMe');
      if ((await probe.call('getWebhookInfo')).url) throw new Error(`Bot @${me.username} đang gắn webhook của một chương trình khác nên không dùng chung được. Hãy tạo bot riêng.`);
      return me.username;
    } finally { await probe.stop(); }
  }

  for (const row of store.bots()) launch(row);
  return {
    get: (id) => running.get(Number(id)),
    list: () => store.bots().map(({ token, ...b }) => ({ ...b, hint: `${telegramId(token)}:…${token.slice(-4)}`, ...running.get(b.id)?.state })),
    drain: () => Promise.all([...running.values()].map((b) => b.drain())),
    add: (token) => exclusive(async () => {
      const username = await verify(token);
      launch(store.addBot(token, username));
      return username;
    }),
    replace: (id, token) => exclusive(async () => {
      if (!running.has(id)) throw new Error('Không tìm thấy bot.');
      const username = await verify(token, id);
      await running.get(id).stop();
      store.setBotToken(id, token, username);
      launch(store.bot(id));
      return username;
    }),
    remove: (id) => exclusive(async () => {
      await running.get(id)?.stop();
      running.delete(id);
      store.deleteBot(id);
    }),
    start() { started = true; for (const b of running.values()) b.start(); },
    stop: () => exclusive(() => Promise.all([...running.values()].map((b) => b.stop()))),
  };
}
