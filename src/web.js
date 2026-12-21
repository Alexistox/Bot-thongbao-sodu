import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { checkAuth, parsePayload, safeEqual } from './sepay.js';
import { txMessage } from './format.js';
import * as views from './views.js';

const SESSION_MS = 30 * 86400e3;
const PAGE_SIZE = 50;
const LOGIN_WINDOW_MS = 15 * 60e3, LOGIN_MAX = 10;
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

export function createApp({ config, store, bot, log = console }) {
  const secure = config.publicUrl.startsWith('https://');
  const attempts = new Map(); // ip -> { n, reset }
  const webhook = { lastOk: null, lastError: null };

  const html = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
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

  async function onWebhook(req, res) {
    const reject = (status, reason) => {
      webhook.lastError = { at: Date.now(), reason };
      log.error('[sepay] từ chối webhook:', reason);
      json(res, status, { success: false, message: reason });
    };
    const raw = await readBody(req, 1 << 20);
    const denied = checkAuth(req.headers, raw, config);
    if (denied) return reject(401, denied);
    let tx;
    try { tx = parsePayload(raw, req.headers['content-type']); } catch (e) { return reject(400, e.message); }

    if (tx.id === 0) {
      // "Gửi thử" của SePay dùng id giả: báo tin nhưng không lưu vào sổ giao dịch.
      for (const c of store.approvedChats()) store.enqueue(c.id, txMessage(tx, { showBalance: !!c.show_balance, test: true }));
    } else if (!store.saveTransaction(tx, (t, chat) => txMessage(t, { showBalance: !!chat.show_balance }))) {
      log.log(`[sepay] bỏ qua giao dịch trùng id=${tx.id}`);
    }
    webhook.lastOk = { at: Date.now(), id: tx.id };
    json(res, 200, { success: true });
    bot.drain();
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
    store.addSession(hash(token + config.adminPassword), now + SESSION_MS);
    redirect(res, '/', { 'set-cookie': cookie(token, SESSION_MS / 1000) });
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

  async function onChatForm(req, res) {
    const f = new URLSearchParams((await readBody(req, 65536)).toString());
    const chat = store.chat(f.get('id') || '');
    if (!chat) throw new HttpError(404, 'Không tìm thấy chat');
    const action = f.get('action');
    if (action === 'delete') store.deleteChat(chat.id);
    else if (action === 'test') {
      if (!chat.approved) throw new HttpError(400, 'Hãy duyệt chat trước khi gửi thử');
      store.enqueue(chat.id, '✅ Tin nhắn thử: chat này đã kết nối với bot báo số dư.');
      bot.drain();
    } else if (action === 'save') {
      const min = (f.get('min_amount') || '0').replace(/[.,\s]/g, '');
      if (!/^\d{1,15}$/.test(min)) throw new HttpError(400, 'Số tiền tối thiểu không hợp lệ');
      store.updateChat(chat.id, {
        approved: f.has('approved'), show_balance: f.has('show_balance'),
        direction: ['in', 'out'].includes(f.get('direction')) ? f.get('direction') : 'both',
        accounts: (f.get('accounts') || '').trim(), keyword: (f.get('keyword') || '').trim(), min_amount: Number(min),
      });
    } else throw new HttpError(400, 'Thao tác không hợp lệ');
    redirect(res, `/chats?done=${action}`);
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const key = `${req.method} ${url.pathname}`;
    if (key === 'POST /webhook/sepay') return onWebhook(req, res);
    if (key === 'GET /healthz') return json(res, 200, { ok: true });
    if (key === 'GET /style.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' });
      return res.end(views.css);
    }
    // Chống CSRF: form phải được gửi từ chính website này.
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (origin !== config.publicUrl && origin !== `http://${config.host}:${config.port}`) throw new HttpError(403, 'Yêu cầu không đến từ website này. Kiểm tra PUBLIC_URL có đúng địa chỉ đang mở không.');
    }
    if (key === 'POST /login') return onLogin(req, res);
    const token = sid(req);
    const session = token && hash(token + config.adminPassword);
    if (!session || !store.hasSession(session)) {
      return key === 'GET /login' ? html(res, 200, views.login()) : redirect(res, '/login');
    }
    switch (key) {
      case 'GET /login': return redirect(res, '/');
      case 'POST /logout':
        store.dropSession(session);
        return redirect(res, '/login', { 'set-cookie': cookie('', 0) });
      case 'GET /': {
        const filter = readFilter(url.searchParams);
        const summary = store.summary(filter);
        const pages = Math.max(1, Math.ceil(summary.count / PAGE_SIZE));
        const page = Math.min(pages, Math.max(1, Number.parseInt(url.searchParams.get('page'), 10) || 1));
        return html(res, 200, views.transactions({
          filter, summary, page, pages, accounts: store.accounts(), rows: store.transactions(filter, PAGE_SIZE, (page - 1) * PAGE_SIZE),
        }));
      }
      case 'GET /export.csv': return csv(res, readFilter(url.searchParams));
      case 'GET /chats': return html(res, 200, views.chats({ chats: store.chats(), bot: bot.state, done: url.searchParams.get('done') }));
      case 'POST /chats': return onChatForm(req, res);
      case 'GET /status': return html(res, 200, views.status({ config, webhook, bot: bot.state, problems: store.outboxProblems() }));
      case 'POST /retry':
        store.retryFailed();
        bot.drain();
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
