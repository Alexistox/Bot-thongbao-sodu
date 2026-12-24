import { matches, accountList, chatKey } from './db.js';
import { esc, money, signed, viDate, vnTime } from './format.js';

const MAX_ATTEMPTS = 20;
const sleep = (ms, signal) => new Promise((r) => {
  if (signal?.aborted) return r();
  const t = setTimeout(r, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
});

export function createBot({ token, store, botId, username = '', publicUrl = '', apiBase = 'https://api.telegram.org', log = console, ledger = null }) {
  const stop = new AbortController();
  const state = { username, connected: false, error: '' };
  let pausedUntil = 0, draining = null, polling = null, timer;
  const key = (chatId) => chatKey(botId, chatId);

  async function call(method, body = {}, timeout = 15000) {
    let res, data;
    try {
      res = await fetch(`${apiBase}/bot${token}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]),
      });
      data = await res.json();
    } catch (e) {
      // Không đưa URL vào lỗi vì URL chứa token.
      throw Object.assign(new Error(`Không gọi được Telegram (${e.cause?.code || e.name})`), { code: 0 });
    }
    if (!data.ok) throw Object.assign(new Error(data.description || `HTTP ${res.status}`), { code: data.error_code, params: data.parameters || {} });
    return data.result;
  }
  const send = (chatId, text) => call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });

  /** Tin mẫu của nút kiểm tra: bot kế toán cũng trả lời thử, để thấy hai bot còn nối với nhau. */
  async function sendTest(chatId, text, amount) {
    const sent = await send(chatId, text);
    store.addLedgerJobs(ledger?.jobs({ target: chatId, tx_ref: 'test', tx_amount: amount }, sent) ?? []);
    ledger?.drain();
  }

  async function drainOnce() {
    for (let rows; !stop.signal.aborted && Date.now() >= pausedUntil && (rows = store.due(botId, Date.now())).length;) {
      for (const m of rows) {
        if (stop.signal.aborted) return;
        try {
          const sent = await send(m.target, m.text);
          store.markSent(m.id, ledger?.jobs(m, sent));
          ledger?.drain();
        } catch (e) {
          if (stop.signal.aborted) return;
          if (e.params?.migrate_to_chat_id) {
            store.migrateChat(botId, m.target, e.params.migrate_to_chat_id);
            break; // chat_id trong các dòng đã đọc không còn đúng, đọc lại hàng đợi
          }
          if (e.code === 429) {
            pausedUntil = Date.now() + (e.params.retry_after || 5) * 1000;
            return;
          }
          log.error(`[telegram] gửi tới ${m.target} lỗi: ${e.message}`);
          if (e.code === 400 || e.code === 403 || m.attempts + 1 >= MAX_ATTEMPTS) store.markFailed(m.id, e.message);
          else store.markRetry(m.id, e.message, Date.now() + Math.min(5000 * 2 ** m.attempts, 3600e3));
        }
      }
    }
  }
  const drain = () => (draining ??= drainOnce().catch((e) => log.error('[telegram] hàng đợi lỗi:', e.message)).finally(() => { draining = null; }));

  const HELP = [
    '/sodu - Số dư theo giao dịch gần nhất', '/homnay - Tổng thu chi hôm nay', '/thang - Tổng thu chi tháng này',
    '/gd - 10 giao dịch gần nhất', '/id - Xem Chat ID',
  ].join('\n');

  function report(chat, title, from) {
    let tin = 0, tout = 0, nin = 0, nout = 0;
    for (const t of store.transactions({ from }, -1)) {
      if (!matches(chat, t)) continue;
      if (t.type === 'in') { tin += t.amount; nin++; } else { tout += t.amount; nout++; }
    }
    return `📊 <b>${title}</b>\n🟢 Vào: <b>+${money(tin)}</b> (${nin} GD)\n🔴 Ra: <b>-${money(tout)}</b> (${nout} GD)`;
  }

  function answer(command, chat) {
    if (command === 'start' || command === 'help') return `✅ Chat này đang nhận thông báo biến động số dư.\n\n${HELP}`;
    if (command === 'homnay') return report(chat, `Hôm nay ${viDate(vnTime().slice(0, 10))}`, vnTime().slice(0, 10));
    if (command === 'thang') return report(chat, `Tháng ${vnTime().slice(5, 7)}/${vnTime().slice(0, 4)}`, vnTime().slice(0, 7) + '-01');
    if (command === 'gd') {
      const list = store.transactions({}, 1000).filter((t) => matches(chat, t)).slice(0, 10);
      if (!list.length) return 'Chưa có giao dịch nào.';
      return list.map((t) => `${t.type === 'in' ? '🟢' : '🔴'} <b>${signed(t)}</b> · ${esc(viDate(t.date))}\n${esc(t.content.slice(0, 150))}`).join('\n\n');
    }
    if (command === 'sodu') {
      if (!chat.show_balance) return 'Chat này không được cấp quyền xem số dư.';
      const allowed = accountList(chat.accounts);
      const list = store.accounts().filter((a) => !allowed.length || allowed.includes(a.account));
      if (!list.length) return 'Chưa có dữ liệu số dư.';
      return '💰 <b>Số dư theo giao dịch gần nhất</b>\n\n' + list.map((a) => `🏦 ${esc(a.gateway)} · <code>${esc(a.account)}</code>${a.name ? ` · ${esc(a.name)}` : ''}\n`
        + (a.known ? `<b>${money(a.known.balance)}</b> (lúc ${esc(viDate(a.known.date))})` : a.linked ? `<b>${money(a.linked.balance)}</b> (SePay, cập nhật ${esc(viDate(vnTime(a.linked.synced_at)))})` : 'Ngân hàng không cung cấp số dư')).join('\n\n');
    }
    return null;
  }

  const chatTitle = (c) => c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || String(c.id);

  /** Hỏi Telegram về một chat: bot chỉ đọc được chat mà nó đã tham gia. */
  async function lookup(id) {
    const c = await call('getChat', { chat_id: id });
    return { id: String(c.id), title: chatTitle(c), kind: c.type };
  }

  async function handleUpdate(u) {
    const member = u.my_chat_member;
    const msg = u.message || u.channel_post;
    const c = (member || msg)?.chat;
    if (!c) return;
    const title = chatTitle(c);
    if (member) {
      if (['left', 'kicked'].includes(member.new_chat_member.status)) store.blockChat(key(c.id));
      else if (c.type !== 'private') store.registerChat(botId, c.id, title, c.type);
      return;
    }
    if (msg.migrate_to_chat_id) return store.migrateChat(botId, c.id, msg.migrate_to_chat_id);
    const m = /^\/([a-z]+)(?:@(\w+))?(?:\s|$)/i.exec(msg.text || '');
    if (!m || (m[2] && m[2].toLowerCase() !== state.username.toLowerCase())) return;
    const command = m[1].toLowerCase();
    if (command === 'id') return send(c.id, `Chat ID: <code>${c.id}</code>`);
    const chat = store.chat(key(c.id));
    if (chat?.approved) {
      const text = answer(command, chat);
      return text && send(c.id, text);
    }
    if (command !== 'start') return;
    if (!store.registerChat(botId, c.id, title, c.type)) return;
    return send(c.id, `⏳ Đã ghi nhận chat <code>${c.id}</code>.\nQuản trị viên cần duyệt trên website${publicUrl ? ` (${esc(publicUrl)}/chats)` : ''} thì chat mới nhận được thông báo.`);
  }

  async function poll() {
    let offset = 0;
    while (!stop.signal.aborted) {
      try {
        if (!state.connected) {
          state.username = (await call('getMe')).username;
          store.setBotUsername(botId, state.username);
          state.connected = true;
          await call('setMyCommands', { commands: HELP.split('\n').map((l) => { const [c, d] = l.split(' - '); return { command: c.slice(1), description: d }; }) });
          log.log(`[telegram] bot @${state.username} đã sẵn sàng`);
        }
        const updates = await call('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'channel_post', 'my_chat_member'] }, 40000);
        state.error = '';
        for (const u of updates) {
          if (stop.signal.aborted) return;
          offset = u.update_id + 1;
          try { await handleUpdate(u); } catch (e) { log.error('[telegram] xử lý lệnh lỗi:', e.message); }
        }
      } catch (e) {
        if (stop.signal.aborted) return;
        const reason = e.code === 401 ? 'Token không đúng hoặc đã bị thu hồi.'
          : e.code === 409 ? 'Một chương trình khác đang dùng token này. Mỗi bot chỉ chạy được ở một nơi.' : e.message;
        if (state.error !== reason) log.error(`[telegram] bot ${state.username || botId}:`, reason);
        state.error = reason;
        await sleep((e.params?.retry_after || 5) * 1000, stop.signal);
      }
    }
  }

  return {
    state, drain, handleUpdate, lookup, send, sendTest, call,
    start() {
      polling = poll();
      timer = setInterval(drain, 1000);
    },
    async stop() { clearInterval(timer); stop.abort(); await Promise.all([draining, polling]); },
  };
}
