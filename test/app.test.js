import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { openStore } from '../src/db.js';
import { createBot } from '../src/telegram.js';
import { createApp } from '../src/web.js';
import { loadConfig } from '../src/config.js';

const quiet = { log() {}, error() {} };
const SECRET = 'bi-mat';
const payload = (o = {}) => ({
  id: 92704, gateway: 'Vietcombank', transactionDate: '2024-07-02 11:08:33', accountNumber: '1017588888', subAccount: '', code: null,
  content: 'NGUYEN VAN A <b>chuyển</b> tien', transferType: 'in', description: '', transferAmount: 5000000, accumulated: 105000000, referenceCode: 'FT1', ...o,
});

async function setup(t, over = {}) {
  const sent = [], replies = [];
  const tg = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (!req.url.endsWith('/sendMessage')) return res.end('{"ok":true,"result":[]}');
    const r = replies.shift();
    if (!r) sent.push(JSON.parse(b));
    res.end(JSON.stringify(r || { ok: true, result: {} }));
  }).listen(0, '127.0.0.1');
  await once(tg, 'listening');
  const store = openStore(':memory:');
  const bot = createBot({ token: 'T', store, apiBase: `http://127.0.0.1:${tg.address().port}`, log: quiet });
  const config = { publicUrl: 'https://x.test', host: '127.0.0.1', port: 1, adminPassword: 'mat-khau-rat-dai', webhookSecret: SECRET, apiKey: '', maxSkew: 300, ...over };
  const app = createApp({ config, store, bot, log: quiet }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  t.after(async () => { await bot.stop(); app.close(); app.closeAllConnections(); tg.close(); tg.closeAllConnections(); store.close(); });
  const chat = (id, o = {}) => {
    store.registerChat(id, 'Chat ' + id, 'group');
    store.updateChat(id, { approved: true, direction: 'both', accounts: '', keyword: '', min_amount: 0, show_balance: true, ...o });
  };
  const hook = async (body, { ts = Math.floor(Date.now() / 1000), sig, headers } = {}) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    sig ??= 'sha256=' + createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex');
    const r = await fetch(base + '/webhook/sepay', { method: 'POST', body: raw, headers: headers || { 'content-type': 'application/json', 'x-sepay-timestamp': String(ts), 'x-sepay-signature': sig } });
    await bot.drain();
    return { status: r.status, body: await r.json() };
  };
  const form = (path, data, cookie = '', origin = config.publicUrl) => fetch(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(data), headers: { cookie, origin } });
  const login = async () => (await form('/login', { password: config.adminPassword })).headers.get('set-cookie').split(';')[0];
  return { store, bot, sent, replies, base, chat, hook, form, login };
}

test('webhook hợp lệ: lưu, báo tin, bỏ qua bản trùng', async (t) => {
  const s = await setup(t); s.chat('1');
  assert.deepEqual(await s.hook(payload()), { status: 200, body: { success: true } });
  assert.deepEqual(await s.hook(payload()), { status: 200, body: { success: true } });
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0].text, /\+5\.000\.000 đ/);
  assert.match(s.sent[0].text, /105\.000\.000 đ/);
  assert.match(s.sent[0].text, /&lt;b&gt;chuyển/);
});

test('webhook sai chữ ký, quá hạn, thiếu header, body hỏng đều bị từ chối', async (t) => {
  const s = await setup(t); s.chat('1');
  assert.equal((await s.hook(payload(), { sig: 'sha256=00' })).status, 401);
  assert.equal((await s.hook(payload(), { ts: Math.floor(Date.now() / 1000) - 301 })).status, 401);
  assert.equal((await s.hook(payload(), { headers: {} })).status, 401);
  assert.equal((await s.hook('{hỏng')).status, 400);
  assert.equal((await s.hook(payload({ transferType: 'x' }))).status, 400);
  assert.equal(s.store.summary().count, 0);
  assert.equal(s.sent.length, 0);
});

test('xác thực API Key', async (t) => {
  const s = await setup(t, { webhookSecret: '', apiKey: 'K' });
  assert.equal((await s.hook(payload(), { headers: { authorization: 'Apikey K' } })).status, 200);
  assert.equal((await s.hook(payload(), { headers: { authorization: 'Bearer K' } })).status, 401);
});

test('gửi thử (id 0) báo tin mọi lần nhưng không lưu', async (t) => {
  const s = await setup(t); s.chat('1');
  await s.hook(payload({ id: 0 })); await s.hook(payload({ id: 0 }));
  assert.equal(s.sent.length, 2);
  assert.equal(s.store.summary().count, 0);
});

test('bộ lọc từng chat', async (t) => {
  const s = await setup(t);
  s.chat('out', { direction: 'out' }); s.chat('min', { min_amount: 6000000 }); s.chat('acc', { accounts: '999, 1017588888' });
  s.chat('kw', { keyword: 'nguyen van' }); s.chat('hide', { show_balance: false }); s.chat('off', { approved: false });
  await s.hook(payload());
  assert.deepEqual(s.sent.map((m) => m.chat_id).sort(), ['acc', 'hide', 'kw']);
  assert.doesNotMatch(s.sent.find((m) => m.chat_id === 'hide').text, /Số dư/);
});

test('hàng đợi: lỗi tạm thời thử lại, 403 dừng, nâng cấp nhóm đổi id', async (t) => {
  const s = await setup(t); s.chat('1');
  s.replies.push({ ok: false, error_code: 500, description: 'lỗi' });
  await s.hook(payload());
  assert.equal(s.store.outboxProblems()[0].status, 'pending');
  s.store.db.exec('UPDATE outbox SET next_at=0');
  await s.bot.drain();
  assert.equal(s.sent.length, 1);
  s.replies.push({ ok: false, error_code: 403, description: 'blocked' });
  await s.hook(payload({ id: 2 }));
  assert.equal(s.store.outboxProblems()[0].status, 'failed');
  s.replies.push({ ok: false, error_code: 400, description: 'upgraded', parameters: { migrate_to_chat_id: -1005 } });
  await s.hook(payload({ id: 3 }));
  assert.equal(s.sent.at(-1).chat_id, '-1005');
  assert.equal(s.store.chat('1'), undefined);
  s.replies.push({ ok: false, error_code: 429, description: 'chậm lại', parameters: { retry_after: 60 } });
  await s.hook(payload({ id: 4 }));
  assert.equal(s.store.due(Date.now()).length, 1);
});

test('lệnh bot: chat lạ không xem được số dư, chat đã duyệt chỉ thấy phần của mình', async (t) => {
  const s = await setup(t);
  await s.hook(payload()); await s.hook(payload({ id: 2, accountNumber: '222', accumulated: 0 }));
  const say = async (id, text) => { const n = s.sent.length; await s.bot.handleUpdate({ message: { text, chat: { id, type: 'private', first_name: 'A' } } }); return s.sent[n]?.text; };
  assert.equal(await say(7, '/sodu'), undefined);
  assert.equal(s.store.chat(7), undefined);
  assert.match(await say(7, '/start'), /cần duyệt/);
  assert.equal(await say(7, '/gd'), undefined);
  s.chat(7, { accounts: '1017588888' });
  assert.match(await say(7, '/sodu'), /105\.000\.000/);
  assert.doesNotMatch(await say(7, '/sodu'), /222/);
  assert.match(await say(7, '/homnay'), /0 GD/);
  s.chat(7, { show_balance: false });
  assert.doesNotMatch(await say(7, '/sodu'), /105/);
  await s.bot.handleUpdate({ my_chat_member: { chat: { id: 7, type: 'private' }, new_chat_member: { status: 'kicked' } } });
  assert.equal(s.store.chat(7).approved, 0);
});

test('website: đăng nhập, CSRF, khóa sau nhiều lần sai, chống XSS và công thức CSV', async (t) => {
  const s = await setup(t);
  await s.hook(payload({ content: '=1+1<script>' }));
  const get = (p, cookie = '') => fetch(s.base + p, { headers: { cookie }, redirect: 'manual' });
  for (const p of ['/', '/chats', '/status', '/export.csv']) assert.equal((await get(p)).headers.get('location'), '/login');
  const c = await s.login();
  const home = await (await get('/', c)).text();
  assert.match(home, /=1\+1&lt;script&gt;/);
  assert.doesNotMatch(home, /<script>/);
  assert.match(await (await get('/export.csv', c)).text(), /"'=1\+1<script>"/);
  assert.match(await (await get('/?type=out&q=%25', c)).text(), /Không có giao dịch khớp/);
  s.store.registerChat('5', 'Nhóm', 'group');
  assert.equal((await s.form('/chats', { id: '5', action: 'save', approved: 'on' }, c, 'https://evil.test')).status, 403);
  assert.equal(s.store.chat('5').approved, 0);
  assert.equal((await s.form('/chats', { id: '5', action: 'save', approved: 'on', min_amount: '10.000' }, c)).status, 303);
  assert.equal(s.store.chat('5').min_amount, 10000);
  for (const p of ['/chats', '/status']) assert.equal((await get(p, c)).status, 200);
  await s.form('/logout', {}, c);
  assert.equal((await get('/', c)).status, 303);
  for (let i = 0; i < 10; i++) assert.equal((await s.form('/login', { password: 'sai' })).status, 401);
  assert.equal((await s.form('/login', { password: 'mat-khau-rat-dai' })).status, 429);
});

test('số dư lấy theo thời gian giao dịch dù webhook đến sai thứ tự', async (t) => {
  const s = await setup(t);
  await s.hook(payload({ id: 11, transactionDate: '2024-07-02 12:00:00', accumulated: 200 }));
  await s.hook(payload({ id: 10, transactionDate: '2024-07-02 11:00:00', accumulated: 100 }));
  assert.equal(s.store.accounts()[0].known.balance, 200);
});

test('cấu hình thiếu bị chặn', () => assert.throws(() => loadConfig({}), /ADMIN_PASSWORD/));
