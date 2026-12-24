import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { checkAuth, parsePayload, safeEqual } from './sepay.js';
import { ACCOUNT_PATTERN, accountList, chatKey } from './db.js';
import { txMessage, vnTime } from './format.js';
import { renderTemplate, templateError, testLabel } from './template.js';
import { createApi, newApiToken } from './api.js';
import { newWebhookSecret, webhookUrlProblem } from './webhooks.js';
import * as views from './views.js';
import { readFileSync } from 'node:fs';

const SESSION_MS = 30 * 86400e3;
// Trình duyệt giới hạn cookie tối đa 400 ngày; mỗi lần mở web phiên ghi nhớ được gia hạn lại từ đầu.
const REMEMBER_MS = 400 * 86400e3;
const PAGE_SIZE = 50;
const LOGIN_WINDOW_MS = 15 * 60e3, LOGIN_MAX = 10;
const clientScript = readFileSync(new URL('./client.js', import.meta.url));
const hash = (s) => createHash('sha256').update(s).digest('hex');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readBody(req, limit) {
  const parts = [];
  let size = 0;
  for await (const p of req) {
    if ((size += p.length) > limit) throw new HttpError(413, 'Dữ liệu quá lớn');
    parts.push(p);
  }
  return Buffer.concat(parts);
}

export function createApp({ config, store, bots, sources, webhooks, log = console }) {
  const api = createApi({ store, log });
  const secure = config.publicUrl.startsWith('https://');
  const attempts = new Map(); // ip -> { n, reset }

  const html = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...headers,
    });
    res.end(body);
  };
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const redirect = (res, location, headers = {}) => { res.writeHead(303, { location, 'cache-control': 'no-store', ...headers }); res.end(); };
  const cookie = (value, maxAge) => `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  const sid = (req) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  // Ứng dụng chỉ nghe ở loopback, X-Real-IP do nginx ghi đè.
  const clientIp = (req) => req.headers['x-real-ip'] || req.socket.remoteAddress;

  function messageFor(chat, t, test = false) {
    const options = { showBalance: !!chat.show_balance, accountName: store.accountName(t.account) };
    const custom = chat.template && renderTemplate(chat.template, t, options);
    return custom ? (test ? `🧪 <b>${testLabel(chat.template)}</b>\n` : '') + custom : txMessage(t, { ...options, test });
  }

  async function onWebhook(req, res, path) {
    const source = sources.byPath(path);
    if (!source) return json(res, 404, { success: false, message: 'Webhook không tồn tại' });
    const { webhook } = source;
    const reject = (status, reason) => {
      webhook.lastError = { at: Date.now(), reason };
      log.error(`[sepay] ${source.name}: từ chối webhook:`, reason);
      json(res, status, { success: false, message: reason });
    };
    const raw = await readBody(req, 1 << 20);
    const denied = checkAuth(req.headers, raw, { webhookSecret: source.webhook_secret, apiKey: source.api_key, maxSkew: config.maxSkew });
    if (denied) return reject(401, denied);
    let tx;
    try { tx = parsePayload(raw, req.headers['content-type']); } catch (e) { return reject(400, e.message); }

    if (tx.id === 0) {
      // "Gửi thử" của SePay dùng id giả: báo tin nhưng không lưu vào sổ giao dịch.
      for (const c of store.approvedChats()) store.enqueue(c.id, messageFor(c, tx, true), tx, true);
    } else if (!store.saveTransaction({ ...tx, source_id: source.id }, (t, chat) => messageFor(chat, t))) {
      log.log(`[sepay] bỏ qua giao dịch trùng id=${tx.id}`);
    }
    webhook.lastOk = { at: Date.now(), id: tx.id };
    json(res, 200, { success: true });
    bots.drain();
    webhooks.drain();
  }

  async function onLogin(req, res) {
    const ip = clientIp(req), now = Date.now();
    for (const [k, v] of attempts) if (v.reset <= now) attempts.delete(k);
    const a = attempts.get(ip) || { n: 0, reset: now + LOGIN_WINDOW_MS };
    if (a.n >= LOGIN_MAX) return html(res, 429, views.login('Nhập sai quá nhiều lần. Hãy thử lại sau 15 phút.'));
    const form = new URLSearchParams((await readBody(req, 4096)).toString());
    if (!safeEqual(form.get('password') || '', config.adminPassword)) {
      a.n++;
      attempts.set(ip, a);
      return html(res, 401, views.login('Mật khẩu không đúng.'));
    }
    attempts.delete(ip);
    const token = randomBytes(32).toString('base64url');
    // Gắn phiên với mật khẩu để đổi mật khẩu là mọi phiên cũ hết hiệu lực.
    const remember = form.has('remember'), ms = remember ? REMEMBER_MS : SESSION_MS;
    store.addSession(hash(token + config.adminPassword), now + ms, remember);
    redirect(res, '/', { 'set-cookie': cookie(token, ms / 1000) });
  }

  const readFilter = (p) => {
    const date = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') ? v : '');
    return { q: (p.get('q') || '').trim().slice(0, 200), account: p.get('account') || '', type: p.get('type') || '', from: date(p.get('from')), to: date(p.get('to')) };
  };

  function csv(res, filter) {
    // Thêm dấu ' trước ký tự mở đầu công thức để Excel không thực thi nội dung chuyển khoản.
    const cell = (v) => (typeof v === 'number' ? v : `"${String(v).replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`);
    const rows = [['ID', 'Thời gian', 'Ngân hàng', 'Tài khoản', 'Tài khoản ảo', 'Tiền vào', 'Tiền ra', 'Số dư', 'Nội dung', 'Mã thanh toán', 'Mã tham chiếu']];
    for (const t of store.transactions(filter, -1)) {
      rows.push([t.id, t.date, t.gateway, t.account, t.sub_account, t.type === 'in' ? t.amount : 0, t.type === 'out' ? t.amount : 0,
        t.balance || '', t.content, t.code, t.reference]);
    }
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="giao-dich.csv"', 'cache-control': 'no-store' });
    res.end('\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'));
  }

  function transactionsPage(res, status, params, extra = {}) {
    const filter = readFilter(params);
    const summary = store.summary(filter);
    const pages = Math.max(1, Math.ceil(summary.count / PAGE_SIZE));
    const page = Math.min(pages, Math.max(1, Number.parseInt(params.get('page'), 10) || 1));
    html(res, status, views.transactions({
      filter, summary, page, pages, accounts: store.accounts(), rows: store.transactions(filter, PAGE_SIZE, (page - 1) * PAGE_SIZE), ...extra,
    }));
  }

  /** Số nguyên, có thể kèm dấu ngăn hàng nghìn. "1.000,50" bị từ chối thay vì hiểu thành 100050. */
  const readMoney = (s) => {
    const v = s.trim().replace(/\s*đ$/, '');
    return /^-?(\d{1,15}|\d{1,3}([., ]\d{3}){1,4})$/.test(v) ? Number(v.replace(/[., ]/g, '')) : NaN;
  };

  async function onTransactionForm(req, res) {
    const f = await readForm(req), seq = Number(f.get('seq')), action = f.get('action');
    const t = Number.isSafeInteger(seq) && seq > 0 && store.transactionBySeq(seq);
    if (!t) throw new HttpError(404, 'Không tìm thấy giao dịch');
    const back = new URLSearchParams(f.get('back') || '');
    back.delete('done');
    if (action === 'restore') {
      if (t.original) store.editTransaction(seq, JSON.parse(t.original));
    } else if (action === 'save') {
      const get = (k, max) => (f.get(k) ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
      const draft = { seq, type: f.get('type'), amount: get('amount', 40), balance: get('balance', 40), date: get('date', 19).replace('T', ' '), content: get('content', 2000), code: get('code', 200), reference: get('reference', 200) };
      const date = draft.date.length === 16 ? draft.date + ':00' : draft.date;
      const amount = readMoney(draft.amount), balance = draft.balance ? readMoney(draft.balance) : 0;
      const time = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date) ? new Date(date.replace(' ', 'T') + 'Z') : NaN;
      const problem = !['in', 'out'].includes(draft.type) ? 'Hãy chọn tiền vào hoặc tiền ra.'
        : !(amount >= 0) ? 'Số tiền không hợp lệ. Ví dụ: 1.500.000'
          : Number.isNaN(balance) ? 'Số dư không hợp lệ. Ví dụ: 1.500.000, hoặc để trống.'
            : Number.isNaN(+time) || time.toISOString().slice(0, 19).replace('T', ' ') !== date ? 'Thời gian không hợp lệ.' : null;
      if (problem) return transactionsPage(res, 400, back, { draft: { ...draft, problem } });
      // Khoảng trắng đầu cuối trong dữ liệu gốc không tính là thay đổi.
      const text = (k) => (draft[k] === t[k].replace(/\r\n?/g, '\n').trim() ? t[k] : draft[k]);
      store.editTransaction(seq, { type: draft.type, amount, balance, date, content: text('content'), code: text('code'), reference: text('reference') });
    } else throw new HttpError(400, 'Thao tác không hợp lệ');
    back.set('done', action);
    redirect(res, `/?${back}#t${seq}`);
  }

  const readForm = async (req) => new URLSearchParams((await readBody(req, 65536)).toString());

  /** Giao dịch giả để xem trước và gửi thử, dùng tài khoản thật đầu tiên mà chat được nhận. */
  function sampleTx(chat) {
    const allowed = accountList(chat.accounts);
    const a = store.accountDirectory().find((x) => !x.virtual && (!allowed.length || allowed.includes(x.number)));
    return {
      id: 103896, gateway: a?.bank || 'Vietcombank', date: vnTime(), account: a?.number || allowed[0] || '0071000888888', sub_account: '', code: 'HD1029148',
      content: 'TRAN ANH DUONG chuyen tien', type: 'in', description: '', amount: 20735000, balance: 43807917, reference: '171298.050723.020002',
    };
  }
  const preview = (chat) => messageFor(chat, sampleTx(chat));

  function chatsPage(res, status, extra = {}) {
    html(res, status, views.chats({ chats: store.chats(), accounts: store.accountDirectory(), bots: bots.list(), preview, ...extra }));
  }

  /** Hỏi Telegram và đổi lỗi thành câu người dùng hiểu được. */
  async function findChat(botId, id) {
    const bot = bots.get(botId);
    if (!bot) throw new HttpError(400, 'Hãy chọn một bot. Thêm bot ở trang Bot Telegram.');
    if (!/^(-?\d{1,20}|@\w{4,64})$/.test(id)) throw new HttpError(400, 'ID chat không hợp lệ. ID nhóm thường có dạng -100xxxxxxxxxx.');
    try { return await bot.lookup(id); } catch (e) {
      if (e.code === 400 || e.code === 403) throw new HttpError(400, `Bot @${bot.state.username} không thấy chat ${id}. Kiểm tra lại ID và chắc rằng bot đã được thêm vào nhóm. (Telegram: ${e.message})`);
      throw new HttpError(502, e.message);
    }
  }

  function readChatForm(f, chat) {
    const min = (f.get('min_amount') || '0').replace(/[.,\s]/g, '');
    const name = (f.get('name') || '').trim().slice(0, 100);
    const custom = f.get('mode') === 'custom', some = f.get('scope') === 'some';
    const draft = {
      ...chat, new_id: (f.get('new_id') || '').trim(), bot_id: Number(f.get('bot_id')) || chat.bot_id, name: name === chat.title ? '' : name,
      approved: f.has('approved'), show_balance: f.has('show_balance'),
      direction: ['in', 'out'].includes(f.get('direction')) ? f.get('direction') : 'both',
      accounts: some ? f.getAll('account').filter((a) => ACCOUNT_PATTERN.test(a)).join(' ') : '',
      keyword: (f.get('keyword') || '').trim(), min_amount: min,
      template: custom ? (f.get('template') || '').replace(/\r\n?/g, '\n') : '', custom, some,
    };
    let problem = null;
    if (!/^\d{1,15}$/.test(min)) problem = 'Số tiền tối thiểu không hợp lệ.';
    // Danh sách trống nghĩa là "tất cả", nên không được để việc bỏ chọn hết thành mở cho tất cả.
    else if (some && !draft.accounts) problem = 'Hãy chọn ít nhất một tài khoản, hoặc chọn "Tất cả tài khoản".';
    else if (custom) problem = templateError(draft.template);
    if (!problem) draft.min_amount = Number(min);
    return { draft, problem };
  }

  async function onChatForm(req, res) {
    const f = await readForm(req);
    const action = f.get('action');
    if (action === 'add') {
      const id = (f.get('new_id') || '').trim(), botId = Number(f.get('bot_id'));
      try {
        const found = await findChat(botId, id);
        const key = chatKey(botId, found.id);
        if (store.chat(key)) throw new HttpError(400, `Chat ${found.title} đã có trong danh sách.`);
        const chat = store.registerChat(botId, found.id, found.title, found.kind);
        if (!chat) throw new HttpError(400, 'Có quá nhiều chat chờ duyệt. Hãy xóa bớt.');
        const name = (f.get('name') || '').trim().slice(0, 100);
        store.updateChat(key, { ...chat, name: name === found.title ? '' : name });
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        return chatsPage(res, e.status, { notice: { bad: true, text: e.message }, adding: { id, bot_id: botId, name: f.get('name') || '' } });
      }
      return redirect(res, '/chats?done=add');
    }
    const chat = store.chat(f.get('id') || '');
    if (!chat) throw new HttpError(404, 'Không tìm thấy chat');
    if (action === 'delete') {
      store.deleteChat(chat.id);
      return redirect(res, '/chats?done=delete');
    }
    if (action !== 'save' && action !== 'test') throw new HttpError(400, 'Thao tác không hợp lệ');

    const { draft, problem } = readChatForm(f, chat);
    try {
      if (problem) throw new HttpError(400, problem);
      const target = draft.new_id || chat.chat_id;
      const moved = target !== chat.chat_id || draft.bot_id !== chat.bot_id;
      const found = moved || action === 'test' ? await findChat(draft.bot_id, target) : null;
      const key = found ? chatKey(draft.bot_id, found.id) : chat.id;
      const checkKey = () => {
        if (key !== chat.id && store.chat(key)) throw new HttpError(400, `Chat "${found.title}" đã có trong danh sách với bot này.`);
        if (!store.chat(chat.id)) throw new HttpError(404, 'Chat đã bị xóa trong lúc lưu.');
      };
      checkKey();
      if (action === 'test') {
        const sample = sampleTx(draft);
        try { await bots.get(draft.bot_id).sendTest(found.id, messageFor(draft, sample, true), sample.amount); } catch (e) {
          throw new HttpError(400, `Thấy "${found.title}" nhưng không gửi được tin, nên cài đặt chưa được lưu. (Telegram: ${e.message})`);
        }
        checkKey(); // danh sách có thể đã đổi trong lúc chờ Telegram
      }
      store.updateChat(chat.id, draft);
      if (key !== chat.id) store.moveChat(chat.id, draft.bot_id, found.id, found.title, found.kind);
      if (action === 'test') {
        const text = `Đã gửi tin mẫu tới "${found.title}" và đã lưu cài đặt.`;
        return chatsPage(res, 200, { notice: draft.approved ? { chat: key, text }
          : { chat: key, bad: true, text: `${text} Nhưng chat này CHƯA bật "Cho phép nhận thông báo", nên giao dịch thật sẽ không được gửi tới đây.` } });
      }
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      return chatsPage(res, e.status, { draft, notice: { chat: chat.id, bad: true, text: e.message } });
    }
    redirect(res, '/chats?done=save');
  }

  async function onBotForm(req, res) {
    const f = await readForm(req);
    const action = f.get('action'), id = Number(f.get('id')), token = (f.get('token') || '').trim();
    try {
      if (action === 'add') await bots.add(token);
      else if (action === 'replace') await bots.replace(id, token);
      else if (action === 'delete') await bots.remove(id);
      else throw new Error('Thao tác không hợp lệ.');
    } catch (e) {
      // Không đưa token vừa nhập trở lại trang.
      const text = e.code === 401 || e.code === 404 ? 'Telegram không nhận token này. Hãy chép lại từ @BotFather.' : e.message;
      return html(res, 400, views.bots({ bots: bots.list(), error: text }));
    }
    redirect(res, `/bots?done=${action}`);
  }

  async function onSourceForm(req, res) {
    const f = await readForm(req);
    const action = f.get('action'), id = Number(f.get('id')), get = (k) => (f.get(k) || '').trim();
    const old = store.source(id);
    try {
      if (action === 'delete') await sources.remove(id);
      else {
        const hmac = f.get('auth') !== 'apikey', secret = get('secret');
        const wasHmac = !!old?.webhook_secret;
        // Để trống nghĩa là giữ khóa cũ; đổi kiểu xác thực thì bắt buộc nhập khóa mới.
        const kept = old && (wasHmac === hmac) ? (hmac ? old.webhook_secret : old.api_key) : '';
        if (!secret && !kept && old && (old.webhook_secret || old.api_key)) throw new Error('Đổi kiểu xác thực thì cần nhập khóa mới.');
        const value = secret || kept;
        const data = {
          name: get('name').slice(0, 60), webhook_secret: hmac ? value : '', api_key: hmac ? '' : value,
          api_token: f.has('drop_token') ? '' : get('api_token') || old?.api_token || '',
        };
        if (action === 'add') await sources.add({ ...data, api_token: get('api_token') });
        else if (action === 'save') await sources.update(id, data);
        else throw new Error('Thao tác không hợp lệ.');
      }
    } catch (e) {
      // Không đưa khóa vừa nhập trở lại trang.
      return html(res, 400, views.sepay({ sources: sources.list(), publicUrl: config.publicUrl, error: e.message }));
    }
    redirect(res, `/sepay?done=${action}`);
  }

  async function onAccountForm(req, res) {
    const f = await readForm(req);
    if (f.get('action') === 'sync') {
      await sources.syncAll();
      return redirect(res, `/accounts?done=${sources.syncState().error ? '' : 'sync'}`);
    }
    const number = (f.get('number') || '').trim();
    if (!ACCOUNT_PATTERN.test(number)) throw new HttpError(400, 'Số tài khoản chỉ gồm chữ, số, dấu chấm hoặc gạch ngang.');
    if (f.get('action') === 'delete') store.deleteAccount(number);
    else store.saveAccount(number, (f.get('name') || '').trim().slice(0, 100), (f.get('bank') || '').trim().slice(0, 50));
    redirect(res, `/accounts?done=${f.get('action') === 'delete' ? 'delete' : 'save'}`);
  }

  function apiPage(res, status, extra = {}) {
    html(res, status, views.api({
      tokens: store.apiTokens(), webhooks: store.webhooks(), accounts: store.accountDirectory(), deliveries: store.deliveries(),
      stopped: store.stoppedDeliveries(), publicUrl: config.publicUrl, ...extra,
    }));
  }

  /** Quyền chung của khóa API và webhook. Danh sách trống nghĩa là "tất cả" nên không được lưu nhầm. */
  function readAccess(f) {
    const some = f.get('scope') !== 'all';
    return {
      name: (f.get('name') || '').trim().slice(0, 60), some, show_balance: f.has('show_balance') ? 1 : 0,
      direction: ['in', 'out'].includes(f.get('direction')) ? f.get('direction') : 'both',
      accounts: some ? f.getAll('account').filter((a) => ACCOUNT_PATTERN.test(a)).join(' ') : '',
    };
  }
  const accessProblem = (d) => (!d.name ? 'Hãy đặt tên để dễ nhận ra.' : d.some && !d.accounts ? 'Hãy chọn ít nhất một tài khoản, hoặc chọn "Tất cả tài khoản".' : null);

  async function onTokenForm(req, res) {
    const f = await readForm(req), action = f.get('action'), id = Number(f.get('id'));
    if (action !== 'add' && !store.apiToken(id)) throw new HttpError(404, 'Không tìm thấy API Token');
    if (action === 'delete') { store.deleteApiToken(id); return redirect(res, '/api?done=delete'); }
    if (action !== 'add' && action !== 'save') throw new HttpError(400, 'Thao tác không hợp lệ');
    const draft = readAccess(f), problem = accessProblem(draft);
    const key = action === 'add' ? 'token-new' : `token-${id}`;
    if (problem) return apiPage(res, 400, { draft: { ...draft, key }, notice: { key, bad: true, text: problem } });
    if (action === 'save') { store.updateApiToken(id, draft); return redirect(res, '/api?done=save'); }
    const { token, ...rest } = newApiToken();
    store.addApiToken({ ...draft, ...rest });
    apiPage(res, 200, { created: { label: `API Token "${draft.name}"`, value: token } });
  }

  async function onWebhookForm(req, res) {
    const f = await readForm(req), action = f.get('action'), id = Number(f.get('id')), adding = action === 'add';
    const old = adding ? null : store.webhook(id);
    if (!adding && !old) throw new HttpError(404, 'Không tìm thấy webhook');
    if (action === 'delete') { store.deleteWebhook(id); return redirect(res, '/api?done=delete'); }
    if (!['add', 'save', 'test'].includes(action)) throw new HttpError(400, 'Thao tác không hợp lệ');
    const typed = (f.get('secret') || '').trim(), auth = ['apikey', 'none'].includes(f.get('auth')) ? f.get('auth') : 'hmac';
    const draft = { ...readAccess(f), url: (f.get('url') || '').trim(), auth, active: adding || f.has('active') ? 1 : 0 };
    const key = adding ? 'hook-new' : `hook-${id}`;
    let problem = accessProblem(draft) || webhookUrlProblem(draft.url, config);
    if (!problem && typed && !/^[\x21-\x7e]{8,200}$/.test(typed)) problem = 'Khóa phải có từ 8 đến 200 ký tự, không dấu và không có khoảng trắng.';
    // Không đưa khóa vừa nhập trở lại trang.
    if (problem) return apiPage(res, 400, { draft: { ...draft, key }, notice: { key, bad: true, text: problem } });
    const kept = old?.auth === auth ? old.secret : '';
    const generated = auth !== 'none' && !typed && !kept ? newWebhookSecret() : '';
    const saved = { ...draft, secret: auth === 'none' ? '' : typed || kept || generated };
    const hookId = adding ? store.addWebhook(saved) : (store.updateWebhook(id, saved), id);
    const created = generated ? { label: `Khóa của webhook "${draft.name}"`, value: generated } : null;
    if (action !== 'test') return created ? apiPage(res, 200, { created }) : redirect(res, `/api?done=${adding ? 'hook' : 'save'}`);
    const allowed = accountList(draft.accounts);
    const failed = await webhooks.test(saved, store.accountDirectory().find((a) => !a.virtual && (!allowed.length || allowed.includes(a.number))));
    const off = draft.active ? '' : ' Webhook này đang TẮT nên giao dịch thật sẽ không được gửi.';
    apiPage(res, 200, { created, notice: { key: `hook-${hookId}`, bad: !!failed || !!off, text: (failed ? `Đã lưu, nhưng gửi thử không được: ${failed}.` : 'Đã lưu và gửi thử thành công.') + off } });
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/userapi/')) return api(req, res, url);
    const key = `${req.method} ${url.pathname}`;
    const hook = req.method === 'POST' && /^\/webhook\/sepay(?:\/([0-9a-f]{24}))?$/.exec(url.pathname);
    if (hook) return onWebhook(req, res, hook[1] || '');
    if (key === 'GET /healthz') return json(res, 200, { ok: true });
    if (key === 'GET /style.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' });
      return res.end(views.css);
    }
    if (key === 'GET /app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300' });
      return res.end(clientScript);
    }
    // Chống CSRF: form phải được gửi từ chính website này.
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (origin !== config.publicUrl && origin !== `http://${config.host}:${config.port}`) throw new HttpError(403, 'Yêu cầu không đến từ website này. Kiểm tra PUBLIC_URL có đúng địa chỉ đang mở không.');
    }
    if (key === 'POST /login') return onLogin(req, res);
    const token = sid(req);
    const session = token && hash(token + config.adminPassword);
    const current = session && store.session(session);
    if (!current) return key === 'GET /login' ? html(res, 200, views.login()) : redirect(res, '/login');
    if (current.remember && current.expires_at < Date.now() + REMEMBER_MS - 86400e3) {
      store.renewSession(session, Date.now() + REMEMBER_MS);
      res.setHeader('set-cookie', cookie(token, REMEMBER_MS / 1000));
    }
    switch (key) {
      case 'GET /login': return redirect(res, '/');
      case 'POST /logout':
        store.dropSession(session);
        return redirect(res, '/login', { 'set-cookie': cookie('', 0) });
      case 'GET /': return transactionsPage(res, 200, url.searchParams, { done: url.searchParams.get('done') });
      case 'POST /transactions': return onTransactionForm(req, res);
      case 'GET /export.csv': return csv(res, readFilter(url.searchParams));
      case 'GET /chats': return chatsPage(res, 200, { done: url.searchParams.get('done') });
      case 'POST /chats': return onChatForm(req, res);
      case 'POST /preview': {
        const f = await readForm(req);
        const template = f.get('mode') === 'custom' ? f.get('template') || '' : '';
        const problem = f.get('mode') === 'custom' && templateError(template);
        return json(res, 200, problem ? { error: problem } : { html: preview({ template, show_balance: f.has('show_balance'), accounts: f.getAll('account').join(' ') }) });
      }
      case 'GET /bots': return html(res, 200, views.bots({ bots: bots.list(), done: url.searchParams.get('done') }));
      case 'POST /bots': return onBotForm(req, res);
      case 'GET /sepay': return html(res, 200, views.sepay({ sources: sources.list(), publicUrl: config.publicUrl, done: url.searchParams.get('done') }));
      case 'POST /sepay': return onSourceForm(req, res);
      case 'GET /accounts': return html(res, 200, views.accounts({ accounts: store.accountDirectory(), sync: sources.syncState(), done: url.searchParams.get('done') }));
      case 'POST /accounts': return onAccountForm(req, res);
      case 'GET /api': return apiPage(res, 200, { done: url.searchParams.get('done') });
      case 'POST /api/tokens': return onTokenForm(req, res);
      case 'POST /api/webhooks': return onWebhookForm(req, res);
      case 'POST /api/retry':
        store.retryDeliveries();
        webhooks.drain();
        return redirect(res, '/api?done=retry');
      case 'GET /status': return html(res, 200, views.status({ sources: sources.list(), bots: bots.list(), problems: store.outboxProblems() }));
      case 'POST /retry':
        store.retryFailed();
        bots.drain();
        return redirect(res, '/status');
      default: throw new HttpError(404, 'Không tìm thấy trang');
    }
  }

  return createServer((req, res) => {
    route(req, res).catch((e) => {
      const status = e.status || 500;
      if (status === 500) log.error('[web]', e);
      if (res.headersSent) return res.destroy();
      if (req.url.startsWith('/webhook/')) json(res, status, { success: false });
      else html(res, status, views.error(status === 500 ? 'Có lỗi xảy ra trên máy chủ.' : e.message));
    });
  });
}
